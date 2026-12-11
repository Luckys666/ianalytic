/* ============================================================
   testar-pedido.js — TRAVA: o pedido identifica a busca, e a identidade não
   pode ser compartilhada nem herdar o estado da anterior

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   O id do pedido viaja para o `data.js`, para o título do relatório e para o
   `produtos.jsonl`, que é append-only. Dois defeitos achados na revisão de
   16/08/2026, os dois sem sintoma:

     · O id tem resolução de SEGUNDO e também é o nome da pasta, e o `mkdir` era
       `recursive`, que não reclama de pasta existente. Duas buscas abertas no
       mesmo segundo dividiam a pasta: o segundo pedido sobrescrevia o
       pedido.json, o progresso.json e as fotos do primeiro. No arquivo é pior,
       porque o banco usa o id como chave.
     · Reaproveitar o pedido (mesma palavra-chave, o caso de quem repete o
       comando depois de um erro de rede) devolvia o pedido antigo sem zerar
       nada. A busca nova herdava `progresso.json` com tudo "feito" e
       `estado.json` "concluido", e o painel mostrava 100% com os cards da
       busca ANTERIOR enquanto a nova rodava.

   Os pedidos deste teste nascem numa pasta descartável (JOOM_PEDIDOS_DIR).

       node scripts/testar-pedido.js
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-pedido-"));
process.env.JOOM_PEDIDOS_DIR = path.join(tmp, "pedidos");   /* ANTES do require */

var Pedido = require("../nucleo/pedido.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* a pasta como o produto a resolve (nucleo/pedido.js) — juntar com a raiz
   aqui quebrava com a raiz num disco e o Temp em outro (LUC-457) */
function pastaDe(p) { return Pedido.pastaDe(p); }
function lerJson(arq) { try { return JSON.parse(fs.readFileSync(arq, "utf8")); } catch (e) { return null; } }

try {
  console.log("\ndois pedidos no mesmo segundo — não podem dividir a pasta");

  var a = Pedido.criar({ palavraChave: "berloque separador" });
  var b = Pedido.criar({ palavraChave: "alicate amperimetro" });

  conferir("ids diferentes", a.id !== b.id, true);
  conferir("pastas diferentes", a.pasta !== b.pasta, true);
  /* O que o defeito destruía: o pedido do primeiro, sobrescrito pelo segundo. */
  conferir("o pedido do primeiro sobreviveu",
    (lerJson(path.join(pastaDe(a), "pedido.json")) || {}).palavraChave, "berloque separador");
  conferir("e o do segundo é o dele",
    (lerJson(path.join(pastaDe(b), "pedido.json")) || {}).palavraChave, "alicate amperimetro");
  conferir("o ULTIMO aponta para o segundo", (Pedido.ultimo() || {}).id, b.id);

  /* Terceiro no mesmo segundo continua funcionando (sufixo -2, -3, …). */
  var c = Pedido.criar({ palavraChave: "broca diamantada" });
  conferir("um terceiro também tem pasta própria",
    c.id !== a.id && c.id !== b.id, true);

  console.log("\nfoto não vaza de um pedido para o outro");

  var pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  var d = Pedido.criar({ palavraChave: "com foto", fotos: [{ dados: pixel, nome: "x.png" }] });
  var e = Pedido.criar({ palavraChave: "sem foto" });
  conferir("o pedido com foto tem a foto", d.fotos.length, 1);
  conferir("a foto está na pasta dele", fs.existsSync(path.join(pastaDe(d), d.fotos[0].arquivo)), true);
  conferir("o pedido sem foto não herdou nada", e.fotos.length, 0);

  console.log("\nbusca INTERROMPIDA — repetir o comando reaproveita e zera o progresso");

  var termo = "berloque coracao";
  var primeiro = Pedido.paraTermo(termo);
  conferir("primeira vez → pedido novo", primeiro.novo, true);

  /* Simula uma rodada que ANDOU e parou no meio — o caso de erro de rede, que é
     a razão de este reuso existir. Sem estado.json: ela não terminou. */
  var pastaP = pastaDe(primeiro.pedido);
  var andado = Pedido.progressoInicial(primeiro.pedido.id);
  andado.etapas.forEach(function (et, i) { if (i < 5) et.estado = "feito"; });
  fs.writeFileSync(path.join(pastaP, "progresso.json"), JSON.stringify(andado), "utf8");

  var segundo = Pedido.paraTermo(termo);
  conferir("mesmo termo, busca inacabada → reaproveita", segundo.novo, false);
  conferir("e é o mesmo id", segundo.pedido.id, primeiro.pedido.id);

  var prog = lerJson(path.join(pastaP, "progresso.json")) || { etapas: [] };
  var feitas = prog.etapas.filter(function (et) { return et.estado === "feito"; }).length;
  /* A primeira etapa nasce "feito" ("aguardando o agente iniciar"): é o estado
     inicial, não resultado da rodada passada. */
  conferir("o progresso voltou ao início", feitas, 1);

  console.log("\nbusca CONCLUÍDA — o mesmo termo é outra medição, com id próprio");

  /* Estado que o `montar-data --final` deixa quando a busca termina. */
  fs.writeFileSync(path.join(pastaP, "estado.json"), JSON.stringify({ fase: "concluido" }), "utf8");

  var terceiro = Pedido.paraTermo(termo);
  conferir("depois de concluída → pedido NOVO", terceiro.novo, true);
  conferir("e id diferente do anterior", terceiro.pedido.id !== primeiro.pedido.id, true);
  /* O que isso protege: o banco aposenta toda busca arquivada com o mesmo
     pedido, entendendo que é remontagem. Com o id reusado um mês depois, a
     medição antiga e os produtos dela sumiam do histórico. */
  conferir("e o pedido antigo continua no disco",
    fs.existsSync(path.join(pastaP, "pedido.json")), true);
  conferir("o estado 'concluido' do antigo não foi mexido",
    (lerJson(path.join(pastaP, "estado.json")) || {}).fase, "concluido");

  console.log("\ntermo diferente — pedido novo, sempre");

  var outro = Pedido.paraTermo("colar de prata");
  conferir("termo novo → novo", outro.novo, true);
  conferir("e id diferente", outro.pedido.id !== primeiro.pedido.id, true);
  conferir("maiúsculas não criam pedido novo", Pedido.paraTermo("COLAR DE PRATA").novo, false);
  conferir("termo vazio não abre pedido", Pedido.paraTermo("   "), null);

  /* O CAMPO `instrucoes` É UM REGISTRO, NÃO UM ROTEIRO (01/10/2026).
     Ele levava ~90 linhas de instrução do tempo em que um agente fazia a busca
     à mão — sem nenhum leitor, e com regras que o código não aplica ("com foto
     e termo, a foto manda"; "filtro obrigatório de 120 dias e 20 vendas").
     Estes casos impedem que volte: o texto nasce do pedido, cita o comando da
     lista fechada e ignora o que o painel mandar. */
  console.log("\no registro do pedido diz o que é verdade, e só isso");

  var PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  var Tarefas = require("../nucleo/tarefas.js");
  function scriptDa(tarefa) {
    return path.relative(path.join(__dirname, ".."), Tarefas.comandoDe(tarefa)[0]).replace(/\\/g, "/");
  }

  var roteiroAntigo = "Buscar produto no fluxo Joom Pulse.\nMODO DA BUSCA — o que veio define o critério";
  var pp = Pedido.criar({ palavraChave: "tesoura de poda", instrucoes: roteiroAntigo });
  var gravado = lerJson(path.join(pastaDe(pp), "pedido.json")) || {};
  conferir("instrucoes continua string", typeof gravado.instrucoes, "string");
  conferir("o que o painel manda em instrucoes é ignorado",
    String(gravado.instrucoes || "").indexOf("fluxo Joom Pulse") < 0, true);
  conferir("o registro traz o termo", /Termo: tesoura de poda/.test(String(gravado.instrucoes || "")), true);
  conferir("o modo é o do nucleo (palavra)", /Modo: palavra-chave/.test(String(gravado.instrucoes || "")), true);
  conferir("e cita o comando da tarefa 'buscar' da lista fechada",
    String(gravado.instrucoes || "").indexOf("node " + scriptDa("buscar")) >= 0, true);
  conferir("e diz que não há passo manual", /Não há passo manual/.test(String(gravado.instrucoes || "")), true);

  var pf = Pedido.criar({ fotos: [{ dados: PNG, nome: "x.png" }] });
  conferir("só foto → o comando é o da tarefa 'buscar-foto'",
    String(pf.instrucoes || "").indexOf("node " + scriptDa("buscar-foto")) >= 0, true);
  conferir("e a tarefa do pedido é a mesma que o registro cita", typeof Pedido.tarefaDe === "function" ? Pedido.tarefaDe(pf) : "(o nucleo não diz)", "buscar-foto");

  var pa = Pedido.criar({ palavraChave: "tesoura de poda", fotos: [{ dados: PNG, nome: "x.png" }] });
  conferir("termo + foto → o registro não promete que a foto manda",
    /foto manda/i.test(String(pa.instrucoes || "")), false);
  conferir("e diz que a busca por palavra não usa a foto",
    /não usa a foto/.test(String(pa.instrucoes || "")), true);

  /* PEDIDOS EM OUTRO DISCO (LUC-457, 18/11/2026). Com a raiz no D: e
     JOOM_PEDIDOS_DIR no C:, não há caminho relativo entre os dois e o pedido
     guarda a pasta ABSOLUTA. Todo leitor fazia path.join(RAIZ, pedido.pasta)
     e montava "D:\…\C:\…": a reabertura falhava em silêncio e uma busca
     concluída era reaproveitada. Para o caso valer em qualquer máquina (e no
     CI, que tem um disco só), a pasta absoluta é gravada no ULTIMO.json do
     jeito que o criar() a grava entre discos. */
  console.log("\npedido com a pasta em OUTRO DISCO (caminho absoluto no registro)");

  var longe = Pedido.paraTermo("mochila termica");
  var pastaLonge = path.join(Pedido.PASTA, longe.pedido.id);
  var registro = lerJson(path.join(Pedido.PASTA, "ULTIMO.json"));
  registro.pasta = path.resolve(pastaLonge).replace(/\\/g, "/");
  fs.writeFileSync(path.join(Pedido.PASTA, "ULTIMO.json"), JSON.stringify(registro), "utf8");

  var resolvida = null;
  try { resolvida = Pedido.pastaDe(registro); } catch (e) { /* o caso abaixo acusa */ }
  conferir("a pasta absoluta resolve para a pasta de verdade",
    resolvida && path.resolve(resolvida) === path.resolve(pastaLonge), true);

  var andadoLonge = Pedido.progressoInicial(longe.pedido.id);
  andadoLonge.etapas.forEach(function (et, i) { if (i < 5) et.estado = "feito"; });
  fs.writeFileSync(path.join(pastaLonge, "progresso.json"), JSON.stringify(andadoLonge), "utf8");
  var deNovo = Pedido.paraTermo("mochila termica");
  conferir("busca inacabada em outro disco → reaproveita", deNovo.novo, false);
  conferir("e o progresso dela volta ao início (na pasta de verdade)",
    ((lerJson(path.join(pastaLonge, "progresso.json")) || { etapas: [] }).etapas
      .filter(function (et) { return et.estado === "feito"; }).length), 1);

  fs.writeFileSync(path.join(pastaLonge, "estado.json"), JSON.stringify({ fase: "concluido" }), "utf8");
  conferir("busca CONCLUÍDA em outro disco → pedido novo, não reaproveita a medição antiga",
    Pedido.paraTermo("mochila termica").novo, true);

  /* Quem MARCA o progresso também acha a pasta: o etapa.js montava
     RAIZ/dados/pedidos/<id> e, com os pedidos em outro lugar, a barra do
     painel ficava parada (ele não achava a pasta e não marcava nada). */
  var marcado = Pedido.paraTermo("garrafa termica");
  var pastaMarcada = Pedido.pastaDe(marcado.pedido);
  try {
    require("child_process").execFileSync(process.execPath,
      [path.join(__dirname, "etapa.js"), "filtro", "marcado pela trava"],
      { env: Object.assign({}, process.env, { JOOM_PEDIDOS_DIR: Pedido.PASTA }), stdio: "pipe" });
  } catch (e) { /* não achou a pasta e saiu com erro: o caso abaixo acusa */ }
  var etapaFiltro = ((lerJson(path.join(pastaMarcada, "progresso.json")) || { etapas: [] }).etapas
    .filter(function (et) { return et.chave === "filtro"; })[0] || {});
  conferir("o etapa.js marca o progresso na pasta do JOOM_PEDIDOS_DIR",
    etapaFiltro.estado + " · " + etapaFiltro.detalhe, "feito · marcado pela trava");

  /* O CUSTO DE IA DA BUSCA É O DO PEDIDO ATIVO. O conferir-ficha chama
     CustoIA.buscaAtual(RAIZ) passando a raiz DESTE projeto; o custo-ia
     tratava isso como "outra instalação", lia RAIZ/dados/pedidos/ULTIMO.json
     e ignorava o JOOM_PEDIDOS_DIR — a IA paga na conferência ia para o
     pedido errado (ou para "sem-busca") e sumia da tela. */
  var CustoIA = require("../nucleo/custo-ia.js");
  var ativo = Pedido.paraTermo("lanterna de cabeca").pedido;
  var antesBusca = process.env.JOOM_BUSCA_ID;
  delete process.env.JOOM_BUSCA_ID;
  conferir("custo de IA com a raiz do projeto passada → pedido ativo do JOOM_PEDIDOS_DIR",
    CustoIA.buscaAtual(path.join(__dirname, "..")), ativo.id);
  conferir("e sem raiz → o mesmo pedido", CustoIA.buscaAtual(), ativo.id);
  if (antesBusca !== undefined) process.env.JOOM_BUSCA_ID = antesBusca;

  /* NINGUÉM MONTA A PASTA DE PEDIDOS À MÃO (LUC-457). etapa.js, esteira.js,
     montar-data.js, custo-ia.js e outros juntavam RAIZ + "dados" + "pedidos"
     por conta própria: ignoravam o JOOM_PEDIDOS_DIR e, com a pasta em outro
     disco, gravavam o progresso onde o painel não lê. Quem diz onde mora o
     pedido é o nucleo/pedido.js (PASTA, ultimo(), ultimoEm(), pastaDe()).
     Fica de fora, com motivo: regras.js (só pergunta se ESTA instalação já
     fez alguma busca, pela pasta que a instalação cria). A varredura pega
     segmentos separados, a string "dados/pedidos" dentro de path.join,
     concatenação e template literal, nos .js da raiz, do nucleo/ e do
     scripts/ (fora as próprias travas). */
  console.log("\na pasta de pedidos só é montada no nucleo/pedido.js");
  var RAIZ_REPO = path.join(__dirname, "..");
  var PODEM = { "nucleo/pedido.js": 1, "nucleo/regras.js": 1 };
  var FORMAS = [
    /["'`]dados["'`]\s*,\s*["'`]pedidos["'`]/,
    /path\.(join|resolve)\([^)]*["'`]dados\/pedidos/,
    /["'`]dados\/pedidos\/?["'`]\s*\+/,
    /`[^`]*dados\/pedidos\/\$\{/
  ];
  function jsDe(pasta, prefixo) {
    return fs.readdirSync(path.join(RAIZ_REPO, pasta)).filter(function (n) { return /\.js$/.test(n) && !/^testar-/.test(n); })
      .map(function (n) { return prefixo + n; });
  }
  var montam = [];
  jsDe(".", "").concat(jsDe("nucleo", "nucleo/"), jsDe("scripts", "scripts/")).forEach(function (rel) {
    if (PODEM[rel]) return;
    fs.readFileSync(path.join(RAIZ_REPO, rel), "utf8").split("\n").forEach(function (linha, i) {
      if (FORMAS.some(function (f) { return f.test(linha); })) montam.push(rel + ":" + (i + 1));
    });
  });
  conferir("ninguém fora do nucleo/pedido.js monta dados/pedidos" + (montam.length ? " (" + montam.join(", ") + ")" : ""), montam.length, 0);
  /* a varredura reconhece cada forma (senão o "0" acima não prova nada) */
  conferir("a varredura reconhece as quatro formas de montar o caminho", [
    'path.join(RAIZ, "dados", "pedidos", id)', 'path.join(RAIZ, "dados/pedidos", id)',
    'RAIZ + "/" + "dados/pedidos/" + id', 'const p = `${RAIZ}/dados/pedidos/${id}`'
  ].every(function (l) { return FORMAS.some(function (f) { return f.test(l); }); }), true);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("O pedido é a identidade da busca — e ela vai para o arquivo append-only.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · cada busca com sua identidade e seu progresso.");
