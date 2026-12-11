/* ============================================================
   modo-foto.js — a busca INTEIRA a partir de uma FOTO

       node scripts/modo-foto.js
       node scripts/modo-foto.js --score 0.9        # afrouxa o casamento
       node scripts/modo-foto.js --so-fila          # para antes da esteira
       node scripts/modo-foto.js --bruto <arquivo>  # reusa um bruto do cubo

   Irmão do `buscar.js`. Lá a busca nasce de uma PALAVRA; aqui nasce de uma
   FOTO — e é a MESMA foto que resolve os dois lados do painel:
     VENDA  → busca-imagem.js (byImage da JoomPulse) → anúncios do MeLi
     CUSTO  → a própria foto vai para o coleta.js (JoomPro), dentro da esteira

   ── O QUE MUDOU (20/08/2026) ──
   Até aqui este script parava no meio e imprimia um roteiro para alguém colar:

       2. [agente] query_cubejs nos productId → fila/meli-bruto.json
       3. node scripts/montar-meli-foto.js …
       4. JOOM_POOL=30 node scripts/esteira.js
       5. node scripts/visitas.js & node scripts/avaliacoes.js

   Era resíduo da época em que o retorno do MCP vinha mesmo de um agente. Não
   vem mais: o `buscar.js` consulta o cubo por script desde 12/08, pela ponte
   `scripts/mercado-joompulse.js` (JSON-RPC direto no MCP, token do cofre local
   do Claude, renovação própria, token nunca impresso). Este script agora usa a
   MESMA ponte — não uma segunda cópia dela.

   O passo manual não era um detalhe de conforto. Enquanto ele existia, quem
   esquecesse de colar o bruto rodava a esteira sobre a fila ANTERIOR sem
   nenhum erro aparecer — a família de acidente que já publicou 24 produtos de
   "semi joias" sob um pedido de "berloque de avião" (11/08/2026). Por isso o
   caminho de falha aqui é SEMPRE sair com erro, nunca seguir para a esteira.

   ── FLUXO, agora todo por script ──
     1. byImage em cada foto do pedido         → fila/foto-candidatos.json
     2. cubo do MeLi nos productId que passaram → fila/meli-bruto-foto.json
     3. montar-meli-foto.js                     → meli.json/referencias.json/jobs.json
     4. demanda do ML (comissão, avaliações, visitas)  → scripts/demanda-ml.js
     5. esteira.js  (coleta→calcular→escolhas→montar-data, +Fable)

   ── REGRA DO MODO FOTO, do roteiro que o painel gravava em cada pedido até
   01/10/2026 (hoje o pedido guarda só um registro — ver nucleo/pedido.js) ──
   "O produto tem que ser EXATAMENTE o da foto. SEM o filtro de 120 dias /
   20 vendas; a identidade manda. Costuma render 1 alvo." Por isso aqui NÃO se
   aplica corte por volume na DESCOBERTA — só por identidade (a visão Fable
   confirma foto do usuário × candidatos da JoomPro).

   Atenção, e está aqui porque é a consequência de automatizar o passo 4: o
   corte por visitas/dia do `montar-data.js` não distingue os dois modos. Com
   as visitas medidas, um alvo de nicho pequeno pode ficar fora do card (ele
   continua no `data.js`, em `abaixoDaDemanda`). Isso é exatamente o que o
   roteiro manual já mandava fazer no passo 5 — automatizar não mudou a regra,
   só parou de depender de alguém lembrar. Quem quiser a régua antiga roda com
   `JOOM_MIN_VISITAS_DIA=0`, e quem já mediu roda com `JOOM_DEMANDA_PULAR=1`.

   ── O FORMATO DO productId, medido em 20/08/2026 ──
   O `byImage` devolve `MLB-<id>` (anúncio fora do catálogo) ou `MLB<id>`
   (produto de catálogo), e o cubo guarda a string EXATA. Consultado com a
   forma sem hífen, um productId `MLB-6675783222` devolve ZERO linhas; com
   hífen devolve a linha certa. Por isso o filtro usa o `productId` cru, nunca
   o `idLimpo` (que existe só para dedupe e para leitura humana). Cubo:
   `MlbProductsSortedByProductId` — mesmo schema dos irmãos, com a chave de
   cluster que casa com esta consulta.

   ── O QUE CONTINUA MANUAL, e por quê ──
   Nada neste caminho. O único pré-requisito que uma pessoa precisa ter feito
   UMA vez é a sessão logada da JoomPulse (`scripts/sessao-pulse.json`), que o
   byImage usa porque o MCP não expõe busca por imagem — só `query_cubejs` e
   `read_resource`. Sem ela o script para no passo 1 e imprime o comando que a
   cria (`node scripts/conectar-joompulse.js --login`), em vez de seguir com
   zero candidatos.

   Até 26/08/2026 esse comando era o `extrair-sessao-pulse.js`, que só sabe ler
   o perfil do MCP do Playwright — pasta que em máquina sem aquele MCP nunca
   existiu. A busca por foto parava mandando rodar algo que não tinha como
   funcionar ali. É o mesmo defeito que a JoomPro corrigiu em 11/08, e a
   JoomPulse só corrigiu quando alguém clicou.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var { execFileSync } = require("child_process");

var RAIZ = path.join(__dirname, "..");

/* Quem sabe ler o pedido é o nucleo/pedido.js — e é dele que sai o
   JOOM_PEDIDOS_DIR que a trava usa para não encostar em dados/pedidos/. */
var Pedido = require("../nucleo/pedido.js");
var Demanda = require("./demanda-ml.js");

/* As três dependências externas saem por variável de ambiente para a trava
   (`scripts/testar-foto.js`) rodar o caminho inteiro sem rede, sem sessão da
   JoomPulse e sem token do MCP. Vazio = o de verdade. Mesmo desenho do
   JOOM_LOTE_BUSCA no testar-lote.js. */
var Pulse = require(process.env.JOOM_PULSE || "./mercado-joompulse.js");
var SCRIPT_IMAGEM = process.env.JOOM_FOTO_IMAGEM || path.join(__dirname, "busca-imagem.js");
var SCRIPT_ESTEIRA = process.env.JOOM_FOTO_ESTEIRA || path.join(__dirname, "esteira.js");
var FILA = process.env.JOOM_FILA_DIR || path.join(RAIZ, "dados", "fila");

var argv = process.argv.slice(2);
function flag(nome) { return argv.indexOf(nome) >= 0; }
function valor(nome, padrao) {
  var i = argv.indexOf(nome);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : padrao;
}

var SO_FILA = flag("--so-fila");
var BRUTO_PRONTO = valor("--bruto", null);

/* 0,85 = casamento de foto REAL do usuário (ângulo/recorte diferem do
   thumbnail do índice, que só a imagem idêntica leva a ~0,98). Medido em
   fotos reais: 0,777 · 0,891 · 0,955. Ajuste com --score. Ver busca-imagem.js. */
var corte = parseFloat(valor("--score", "0.85"));
if (!(corte > 0)) {
  console.error("--score precisa ser um número entre 0 e 1 (ex.: --score 0.9)");
  process.exit(1);
}

/* O cubo devolve no máximo 100 linhas por consulta (limite do servidor, não do
   cliente). O byImage devolve ~50 candidatos, e o lote precisa caber com folga
   mesmo que algum produto de catálogo traga mais de um anúncio.

   O LOTE ERA 40, E 40 NÃO PASSA. Medido em 28/08/2026, com um pedido de 39
   productId: esta consulta — 12 dimensões (id, productId, productName,
   productImage, merchantName e as sete merchantCategoryL) mais 5 medidas —
   passa até 37 valores no filtro e leva 403 de 38 em diante. Determinístico:
   38 e 39 falharam nas quatro tentativas, 36 e 37 passaram na primeira. Não é
   a sessão (o `--testar` responde "sessão VÁLIDA" no mesmo minuto), não é o
   cubo (uma consulta nua nele responde) e não é o `limit` de 100 (39 ids com
   dimensão única devolvem 21 linhas sem reclamar): é a CARGA da consulta,
   filtro × colunas. Foi assim que a busca da manilha morreu antes de publicar
   qualquer coisa — 39 candidatos, um lote só, 403.

   O corte de verdade é do servidor e não está documentado; 25 dá margem para
   ele apertar um pouco sem derrubar a busca de novo. Mexer nas colunas de
   `campos()` mexe neste teto — se acrescentar dimensão, refaça a medida. */
var CUBO = "MlbProductsSortedByProductId";
var LOTE = 25;

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}
function log(m) {
  console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m);
}
function morrer(linhas) {
  console.error("");
  [].concat(linhas).forEach(function (l) { console.error(l); });
  process.exit(1);
}

/* ─── o pedido: no modo foto ele vem SEMPRE do painel ───
   Diferente do buscar.js, que abre pedido a partir do termo digitado: foto só
   entra por upload, e quem grava foto-1.jpg na pasta do pedido é o server.js.
   Então aqui o pedido é lido, nunca criado — e quando não há foto, o erro diz
   qual é o outro caminho. */
var pedido = Pedido.ultimo();
if (!pedido) {
  morrer([
    "Não existe pedido aberto (dados/pedidos/ULTIMO.json não foi encontrado).",
    "Abra o painel e envie a foto:  node server.js  →  http://localhost:8777",
    "Buscando por palavra em vez de foto?  node scripts/buscar.js \"<palavra-chave>\""
  ]);
}

var pasta = Pedido.pastaDe(pedido);

/* as fotos do pedido: o servidor grava foto-1.jpg, foto-2.png … */
var fotos = [];
if (Array.isArray(pedido.fotos) && pedido.fotos.length) {
  pedido.fotos.forEach(function (f) {
    var nome = typeof f === "string" ? f : (f && f.arquivo);
    if (nome) fotos.push(path.join(pasta, nome));
  });
}
if (!fotos.length && fs.existsSync(pasta)) {
  fs.readdirSync(pasta).filter(function (n) { return /^foto-/i.test(n); })
    .forEach(function (n) { fotos.push(path.join(pasta, n)); });
}

if (!fotos.length) {
  morrer([
    "O pedido " + pedido.id + " não tem foto — isto é MODO PALAVRA-CHAVE.",
    "Rode:  node scripts/buscar.js \"" + (pedido.palavraChave || "<palavra-chave>") + "\"",
    "Era para ter foto?  Reenvie pelo painel: node server.js → http://localhost:8777"
  ]);
}

fs.mkdirSync(FILA, { recursive: true });

log("pedido " + pedido.id + " · MODO FOTO · " + fotos.length + " foto(s)");
if (pedido.palavraChave) {
  log("palavra-chave junto: \"" + pedido.palavraChave + "\" — a FOTO manda no casamento");
}

/* ─── 1. VENDA: byImage em cada foto → candidatos do MeLi ─── */
function descobrir() {
  var porId = {};
  var falhas = [];

  fotos.forEach(function (foto, k) {
    log("foto " + (k + 1) + " → JoomPulse byImage …");
    var saida;
    try {
      saida = execFileSync(process.execPath,
        [SCRIPT_IMAGEM, foto, "--score", String(corte)],
        { encoding: "utf8" });
    } catch (e) {
      /* O motivo real do byImage sai no stderr do processo filho (sessão que
         falta, índice fora do ar, foto ilegível). Sem colar esse texto aqui,
         a pessoa via só "FALHOU" e tinha de abrir o código para descobrir o
         que fazer — que é justamente o erro que a regra 4 do framework proíbe. */
      var motivo = String((e && e.stderr) || (e && e.message) || e).trim();
      falhas.push("foto " + (k + 1) + ": " + motivo.split("\n").filter(Boolean).pop());
      log("  FALHOU — " + motivo.split("\n").filter(Boolean).pop());
      return;
    }
    var m = saida.match(/fila[\/\\](imagem-[a-f0-9]+\.json)/);
    if (!m) {
      falhas.push("foto " + (k + 1) + ": o byImage não gravou arquivo de saída");
      log("  sem arquivo de saída do byImage");
      return;
    }
    var r = lerJson(path.join(FILA, m[1]));
    /* junta os candidatos de TODAS as fotos, ficando com o melhor score por id.
       A chave é o productId CRU: `MLB-123` e `MLB123` são produtos DIFERENTES
       no cubo (medido em 20/08 — ver cabeçalho), e o idLimpo, que apaga o
       hífen, fundia os dois num só e descartava um candidato calado. */
    (r.itens || []).forEach(function (x) {
      var atual = porId[x.productId];
      if (!atual || x.score > atual.score) {
        porId[x.productId] = {
          productId: x.productId, idLimpo: x.idLimpo,
          score: x.score, passaCorte: x.passaCorte
        };
      }
    });
    log("  " + r.acimaDoCorte + " de " + r.total + " acima de " + corte);
  });

  if (falhas.length === fotos.length) {
    morrer([
      "Nenhuma das " + fotos.length + " foto(s) chegou ao índice visual da JoomPulse:",
      "  " + falhas.join("\n  "),
      "",
      "A busca por imagem usa a sessão logada da JoomPulse (o MCP não faz byImage).",
      "Crie/renove a sessão:  node scripts/conectar-joompulse.js --login",
      "(ele abre o navegador no perfil do projeto e espera você entrar na conta)"
    ]);
  }

  return Object.keys(porId).map(function (k) { return porId[k]; })
    .sort(function (a, b) { return b.score - a.score; });
}

/* ─── 2. o cubo do MeLi nos productId que passaram ───
   Mesma ponte do buscar.js (`Pulse.conectar` + `Pulse.consultarBruto`), mesmo
   formato colunar de saída — é o que o montar-meli-foto.js valida. O que muda
   é a PERGUNTA: lá o filtro é o nome do anúncio, aqui é a lista de productId
   que a foto casou. É a diferença do modo foto, e ela fica de pé. */
function campos() {
  var dim = [CUBO + ".id", CUBO + ".productId", CUBO + ".productName",
    CUBO + ".productImage", CUBO + ".merchantName"];
  /* breadcrumb completo: o montar-meli-foto.js junta merchantCategoryL1..L7 em
     `produto.categoria`, e é isso que aparece no card. */
  for (var n = 1; n <= 7; n++) dim.push(CUBO + ".merchantCategoryL" + n);
  return {
    dimensions: dim,
    measures: [CUBO + ".priceAmount", CUBO + ".priceAmountHistoricMin",
      CUBO + ".orderCount1m", CUBO + ".reviewsCount", CUBO + ".reviewsRating"]
  };
}

async function consultarCubo(ids) {
  log("consultando o cubo do Mercado Livre em " + ids.length + " productId…");
  await Pulse.conectar();

  var base = campos();
  var colunas = null;
  var linhas = [];

  for (var i = 0; i < ids.length; i += LOTE) {
    var lote = ids.slice(i, i + LOTE);
    var r = await Pulse.consultarBruto({
      dimensions: base.dimensions,
      measures: base.measures,
      filters: [{ member: CUBO + ".productId", operator: "equals", values: lote }],
      order: [[CUBO + ".orderCount1m", "desc"]],
      limit: 100
    });
    if (!colunas) colunas = r.columns;
    else if (String(colunas) !== String(r.columns)) {
      /* Duas respostas com colunas diferentes viram linhas desalinhadas lá na
         frente, e desalinhamento de coluna não dá erro: dá preço no lugar de
         nota. Parar aqui é a única forma de isso aparecer. */
      throw new Error("o cubo mudou as colunas no meio da consulta (lote " +
        (i / LOTE + 1) + ") — rode de novo; se repetir, avise o time");
    }
    linhas = linhas.concat(r.data || []);
  }

  return { columns: colunas || [], data: linhas, totalRows: linhas.length };
}

/* ─── ordem do dia ─── */
(async function () {
  var candidatos = descobrir();
  var acima = candidatos.filter(function (c) { return c.passaCorte; });

  fs.writeFileSync(path.join(FILA, "foto-candidatos.json"), JSON.stringify({
    pedido: pedido.id,
    palavraChave: pedido.palavraChave || "",
    corteScore: corte,
    fotos: fotos.map(function (f) { return path.relative(RAIZ, f).replace(/\\/g, "/"); }),
    _nota: "productId no formato do cubo (MLB-<id> não-catálogo · MLB<id> catálogo). " +
      "O filtro do cubo usa esta string CRUA — sem o hífen a consulta volta vazia. " +
      "passaCorte = score >= " + corte + ".",
    total: candidatos.length,
    acimaDoCorte: acima.length,
    candidatos: candidatos
  }, null, 2), "utf8");

  console.log("");
  log("dados/fila/foto-candidatos.json · " + acima.length + " acima do corte · " +
    candidatos.length + " únicos");
  console.log("");
  console.log("os mais parecidos (* = acima do corte):");
  candidatos.slice(0, 12).forEach(function (c) {
    console.log("  " + (c.passaCorte ? "*" : " ") + " " + c.score.toFixed(3) + "  " + c.productId);
  });
  console.log("");

  if (!acima.length) {
    morrer([
      "Nenhum dos " + candidatos.length + " candidatos passou o corte de " + corte + ".",
      "A foto pode estar fora do índice visual, ou o casamento ficou fraco.",
      "Afrouxe o corte:  node scripts/modo-foto.js --score " +
        Math.max(0.75, Math.round((corte - 0.1) * 100) / 100),
      "Ou troque a foto no painel (fundo limpo, produto inteiro, sem colagem).",
      "Abaixo de 0,75 não vale a pena: imagem inventada já pontuou 0,743."
    ]);
  }

  var arqBruto = path.join(FILA, "meli-bruto-foto.json");
  var bruto;

  if (BRUTO_PRONTO) {
    /* Escotilha para quando o MCP estiver fora do ar ou o token não renovar:
       um bruto do cubo já consultado (ou montado à mão, no formato colunar)
       segue o caminho normal daqui em diante. É o passo manual que ESTE script
       tirou do meio — continua possível, deixou de ser obrigatório. */
    bruto = lerJson(path.resolve(RAIZ, BRUTO_PRONTO));
    if (!bruto.columns || !bruto.data) {
      morrer(["--bruto " + BRUTO_PRONTO + " não tem 'columns'/'data' — não é retorno do cubo."]);
    }
    log("--bruto: reusando " + BRUTO_PRONTO + " (" + bruto.data.length + " linhas), sem consultar o cubo");
  } else {
    bruto = await consultarCubo(acima.map(function (c) { return c.productId; }));
  }

  if (!bruto.data.length) {
    morrer([
      "O cubo não devolveu nenhuma linha para os " + acima.length + " productId da foto.",
      "Acontece quando o índice visual conhece o produto e o cubo ainda não — o",
      "scrape é diário (~03:25 UTC) e produto novo demora a aparecer.",
      "",
      "Tente com mais candidatos:  node scripts/modo-foto.js --score " +
        Math.max(0.75, Math.round((corte - 0.1) * 100) / 100),
      "A esteira NÃO foi chamada: sem fila nova ela rodaria sobre a busca anterior."
    ]);
  }

  fs.writeFileSync(arqBruto, JSON.stringify(Object.assign({}, bruto, {
    _origem: "MCP joompulse · cubo " + CUBO + " · filtro productId (modo foto)",
    _pedido: pedido.id,
    _consultadoEm: new Date().toISOString(),
    _aviso: "orderCount1m e reviewsCount são ESTIMATIVAS JoomPulse, não transações reais."
  }), null, 2), "utf8");
  log(bruto.data.length + " anúncio(s) no cubo → " +
    path.relative(RAIZ, arqBruto).replace(/\\/g, "/"));

  /* ─── 3. a fila da venda ───
     O montar-meli-foto.js é quem carimba a fila com o pedido ATUAL e trata
     todos os anúncios casados como referências do MESMO produto (a foto).
     Chamamos ele em vez de repetir a regra aqui — duas cópias divergem. */
  log("montando a fila do modo foto…");
  execFileSync(process.execPath,
    [path.join(__dirname, "montar-meli-foto.js"), arqBruto], { stdio: "inherit" });

  if (SO_FILA) {
    log("fila montada · --so-fila: parei antes da esteira.");
    return;
  }

  /* ─── 4. demanda do ML (comissão, avaliações, visitas) ───
     Mesma lista e mesma ordem do buscar.js, e pelo mesmo motivo: quem injeta
     os três no data.js é o montar-data, no fim da esteira. */
  Demanda.medir(log);

  /* ─── 5. a esteira ─── */
  log("chamando a esteira…");
  execFileSync(process.execPath, [SCRIPT_ESTEIRA], { stdio: "inherit" });

  console.log("");
  console.log("LEMBRE: score alto NÃO dispensa a visão. O corte de " + corte +
    " indica casamento forte;");
  console.log("quem confirma identidade é o Fable (foto do usuário × candidatos da JoomPro).");
})().catch(function (e) {
  console.error("");
  console.error("ERRO: " + (e && e.message ? e.message : e));
  console.error("A esteira NÃO foi chamada — nada foi publicado sobre a busca anterior.");
  process.exit(1);
});
