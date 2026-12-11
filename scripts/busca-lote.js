/* ============================================================
   busca-lote.js — várias palavras-chave, uma fila

   A esteira roda UMA busca por vez: dados/pedidos/ULTIMO.json, dados/fila/ e o
   data.js são estado único da máquina, e duas buscas simultâneas escrevem uma
   por cima da outra. Este script não contorna isso — ele enfileira.

   Você dá uma lista de palavras-chave; ele roda uma por uma, salva cada
   resultado na base do cliente (nucleo/banco.js) e segue para a próxima mesmo
   que uma falhe. No fim, o relatório é da lista inteira.

   AS SUGESTÕES SÃO DO AGENTE, NÃO DE UM SCRIPT
   O caminho normal é você pedir ao agente ("sugira 20 produtos de ferramentas
   manuais para importar"), olhar a lista e aprovar. O agente chama --adicionar.
   Isso é de graça, é revisável e mantém o julgamento humano onde ele importa:
   escolher O QUE procurar. O resto do caminho é script — o `buscar.js` fala com
   o MCP direto, sem agente no meio.
   Existe um --sugerir para quem quer autonomia total, mas ele gasta token da
   conta do cliente e ninguém revisa a lista antes de rodar.

       node scripts/busca-lote.js --adicionar "tesoura, alicate, chave de fenda"
       node scripts/busca-lote.js --sugerir "ferramentas manuais" --quantas 20
       node scripts/busca-lote.js --rodar
       node scripts/busca-lote.js --status
       node scripts/busca-lote.js --qual-busca
       node scripts/busca-lote.js --limpar
   ============================================================ */

var fs = require("fs");
var path = require("path");
var cp = require("child_process");

var RAIZ = path.join(__dirname, "..");
var Banco = require("../nucleo/banco.js");

var PASTA = path.join(RAIZ, "dados", "lote");
var FILA = process.env.JOOM_LOTE_FILA || path.join(PASTA, "fila.json");

/* O comando de busca sai por variavel para o teste poder aponta-lo para um
   espiao e conferir QUE TERMO cada busca recebeu — mesma engenharia do
   JOOM_VISAO_CMD no nucleo/visao.js. */
var BUSCA = process.env.JOOM_LOTE_BUSCA || path.join(__dirname, "buscar.js");

var MODELO = process.env.JOOM_MODELO_SUGESTAO || "claude-sonnet-5";

function log(m) {
  console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m);
}

function lerFila() {
  try { return JSON.parse(fs.readFileSync(FILA, "utf8").replace(/^﻿/, "")); }
  catch (e) { return { lote: null, criadoEm: null, itens: [] }; }
}

function gravarFila(f) {
  fs.mkdirSync(path.dirname(FILA), { recursive: true });
  fs.writeFileSync(FILA, JSON.stringify(f, null, 2), "utf8");
}

function idDoLote() {
  return new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

/* --------------------------------------------------------------- adicionar */

function normalizar(bruto) {
  return String(bruto)
    .split(/[\n,;]+/)
    .map(function (s) { return s.replace(/^\s*[-*\d.)]+\s*/, "").trim(); })
    .filter(function (s) { return s.length >= 2; });
}

function adicionar(termos) {
  var novos = normalizar(termos);
  if (!novos.length) {
    console.error("nenhuma palavra-chave reconhecida no que veio.");
    process.exit(1);
  }
  var f = lerFila();
  if (!f.lote) { f.lote = idDoLote(); f.criadoEm = new Date().toISOString(); }

  var jaTem = {};
  f.itens.forEach(function (i) { jaTem[i.termo.toLowerCase()] = true; });

  var incluidos = 0;
  novos.forEach(function (t) {
    if (jaTem[t.toLowerCase()]) return;   /* repetir termo é gastar busca à toa */
    f.itens.push({ termo: t, estado: "pendente", quando: null, erro: null, publicados: null });
    jaTem[t.toLowerCase()] = true;
    incluidos++;
  });

  gravarFila(f);
  log(incluidos + " palavra(s) na fila do lote " + f.lote +
    " · " + f.itens.filter(function (i) { return i.estado === "pendente"; }).length + " pendente(s)");
  if (incluidos < novos.length) log((novos.length - incluidos) + " já estavam na fila e foram ignoradas");
}

/* ---------------------------------------------------------------- sugerir */

/* Autônomo: pede sugestões ao modelo pela CLI do Claude, do mesmo jeito que o
   refinar-visao.js faz. Gasta token da conta de quem roda — por isso não é o
   caminho padrão. */
function sugerir(tema, quantas) {
  var prompt =
    "Liste " + quantas + " produtos específicos e concretos do nicho \"" + tema + "\" " +
    "que fazem sentido importar da China para revender no Mercado Livre Brasil.\n" +
    "Regras: um produto por linha, sem numeração, sem explicação, sem marca. " +
    "Use o termo de busca que um comprador digitaria no Mercado Livre " +
    "(ex.: \"alicate amperímetro\", não \"instrumentos de medição elétrica\"). " +
    "Evite produtos com restrição de importação, com certificação obrigatória " +
    "(Anatel/Inmetro) e itens frágeis ou volumosos demais para frete aéreo.";

  log("pedindo " + quantas + " sugestões de \"" + tema + "\" ao " + MODELO + "…");
  var saida;
  try {
    saida = cp.execFileSync("claude", ["-p", "--model", MODELO], {
      input: prompt, encoding: "utf8", shell: true, timeout: 180000
    });
  } catch (e) {
    console.error("não consegui falar com a CLI do Claude: " + String(e.message).slice(0, 120));
    console.error("Alternativa (recomendada): peça as sugestões ao agente na conversa e use --adicionar.");
    process.exit(1);
  }
  var termos = normalizar(saida);
  if (!termos.length) { console.error("o modelo não devolveu nada aproveitável."); process.exit(1); }
  log("sugeridos: " + termos.join(" · "));
  adicionar(termos.join("\n"));
}

/* ------------------------------------------------------------------ rodar */

/* Uma busca por vez, do começo ao fim, antes de começar a próxima. Cada termo
   chama `buscar.js "<termo>"` — a BUSCA INTEIRA, que consulta o cubo do Mercado
   Livre (pela sessão do navegador; o MCP é reserva), abre o pedido, monta a fila
   e só então roda a esteira.

   ATÉ 20/08/2026 ISTO CHAMAVA `esteira.js`, e a esteira não busca nada: ela roda
   sobre a fila que já está em `dados/fila/`. O termo do item nunca era passado
   para lugar nenhum — ficava só no log. Um lote de três palavras rodava a mesma
   fila três vezes, e os termos 2 e 3 publicavam os produtos do termo 1, com três
   linhas "✓ feito" na tela e três buscas na base do cliente com etiquetas
   diferentes e o mesmo conteúdo.

   O comentário que estava aqui dizia que o lote "PARA em cada termo que ainda não
   tem meli-bruto.json do agente". Não parava: não havia checagem nenhuma. Ele foi
   escrito quando o retorno do MCP vinha mesmo do agente, e ficou para trás quando
   o `buscar.js` passou a falar com o MCP por script.

   A trava é `node scripts/testar-lote.js`. */
function rodar() {
  var f = lerFila();
  var pendentes = f.itens.filter(function (i) { return i.estado === "pendente"; });
  if (!pendentes.length) { log("nada pendente na fila."); return; }

  log("lote " + f.lote + " · " + pendentes.length + " termo(s) a processar");

  for (var i = 0; i < f.itens.length; i++) {
    var item = f.itens[i];
    if (item.estado !== "pendente") continue;

    log("── " + item.termo + " (" + (i + 1) + "/" + f.itens.length + ")");
    item.estado = "rodando";
    gravarFila(f);

    try {
      var inicioBusca = Date.now();
      cp.execFileSync(process.execPath, [BUSCA, item.termo], {
        stdio: "inherit", env: process.env
      });

      /* lê o data.js recém-escrito e arquiva na base do cliente */
      var dados = lerDataJs();
      if (dados) {
        var arqData = process.env.JOOM_LOTE_DATA || path.join(RAIZ,"data.js");
        if (fs.statSync(arqData).mtimeMs < inicioBusca || String(dados.consulta || "").trim().toLowerCase() !== String(item.termo).trim().toLowerCase()) {
          throw new Error("O resultado na tela é de outra busca; esta não foi guardada. Refaça o termo pela fila de buscas.");
        }
        Banco.salvarBusca(dados, { modo: "palavra-chave", lote: f.lote });
        item.publicados = (dados.achados || []).length;
      }
      item.estado = "feito";
      item.quando = new Date().toISOString();
      log("✓ " + item.termo + " · " + (item.publicados != null ? item.publicados : "?") + " produto(s)");
    } catch (e) {
      /* Um termo que falha não pode derrubar o lote — quem rodou 20 palavras
         quer as 19 que deram certo, não um stack trace na terceira. */
      item.estado = "erro";
      item.erro = String(e.message).slice(0, 200);
      item.quando = new Date().toISOString();
      log("✗ " + item.termo + " · " + item.erro);
    }
    gravarFila(f);
  }

  status();
}

function lerDataJs() {
  try {
    var src = fs.readFileSync(process.env.JOOM_LOTE_DATA || path.join(RAIZ, "data.js"), "utf8");
    var m = src.match(/window\.JOOM_DATA\s*=\s*([\s\S]*?);?\s*$/);
    if (!m) return null;
    return JSON.parse(m[1].replace(/;\s*$/, ""));
  } catch (e) { return null; }
}

/* ----------------------------------------------------------------- status */

function status() {
  var f = lerFila();
  if (!f.itens.length) { log("fila vazia. Use --adicionar."); return; }

  var por = { pendente: 0, rodando: 0, feito: 0, erro: 0 };
  f.itens.forEach(function (i) { por[i.estado] = (por[i.estado] || 0) + 1; });

  console.log("\nLote " + f.lote + " · " + f.itens.length + " termo(s)");
  console.log("  feito " + por.feito + " · pendente " + por.pendente +
    " · erro " + por.erro + (por.rodando ? " · rodando " + por.rodando : ""));

  f.itens.forEach(function (i) {
    var marca = i.estado === "feito" ? "✓" : i.estado === "erro" ? "✗" : "·";
    console.log("  " + marca + " " + i.termo +
      (i.publicados != null ? "  → " + i.publicados + " produto(s)" : "") +
      (i.erro ? "  (" + i.erro.slice(0, 60) + ")" : ""));
  });

  try {
    var r = Banco.resumo();
    console.log("\nBase do cliente: " + r.buscas + " busca(s) · " +
      r.produtosDistintos + " produto(s) distinto(s) · " + r.onde);
  } catch (e) {
    console.warn("\nBase do cliente: resumo indisponível. " + e.message);
  }
}

/* -------------------------------------------------------------- principal */

var argv = process.argv.slice(2);
function valorDe(flag) {
  var i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : null;
}

if (argv.indexOf("--adicionar") >= 0) {
  adicionar(argv.slice(argv.indexOf("--adicionar") + 1).join(" "));
} else if (argv.indexOf("--sugerir") >= 0) {
  var tema = valorDe("--sugerir");
  if (!tema) { console.error("--sugerir precisa de um tema."); process.exit(1); }
  sugerir(tema, Number(valorDe("--quantas")) || 15);
} else if (argv.indexOf("--qual-busca") >= 0) {
  /* Diz que script uma busca do lote dispara. Existe para a trava conferir o
     PADRAO (e nao so o gancho de teste), e serve de diagnostico rapido para
     quem desconfia do que o lote esta rodando. */
  console.log(BUSCA);
} else if (argv.indexOf("--rodar") >= 0) {
  rodar();
} else if (argv.indexOf("--limpar") >= 0) {
  gravarFila({ lote: null, criadoEm: null, itens: [] });
  log("fila limpa (a base de buscas continua intacta).");
} else {
  status();
}
