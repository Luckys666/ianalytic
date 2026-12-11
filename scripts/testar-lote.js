/* ============================================================
   testar-lote.js — TRAVA: o lote busca o termo da vez

       node scripts/testar-lote.js
       node scripts/testar-lote.js --mutacao sem-isolar   (a trava com o defeito
                                                           de volta; tem de reprovar)

   POR QUE ESTA TRAVA EXISTE
   O `busca-lote.js --rodar` chamava `esteira.js` uma vez por termo da fila — e
   `esteira.js` NÃO busca nada: ele roda sobre a fila que já está em
   `dados/fila/`. O termo do item nunca era passado para lugar nenhum (aparecia
   só no log e no estado da fila). Resultado: um lote de três palavras rodava a
   mesma fila três vezes, e os termos 2 e 3 publicavam os produtos do termo 1.

   Sem erro na tela. O lote terminava com três linhas "✓ feito", cada uma com
   uma contagem de produtos plausível — e a base do cliente ficava com três
   buscas etiquetadas com palavras diferentes e o mesmo conteúdo.

   É o defeito de 11/08/2026 outra vez ("berloque de aviao" publicando semi
   joias), agora em laço. O comentário do próprio `rodar()` prometia uma trava
   que o código não tinha: dizia que o lote "PARA em cada termo que ainda não
   tem meli-bruto.json do agente", e não havia nenhuma checagem disso.

   O QUE ELA CONFERE
   Que cada termo pendente da fila vira UMA busca com AQUELE termo, que um termo
   que falha não derruba os seguintes, e que o estado final de cada item reflete
   o que aconteceu com ele.

   A TRAVA NÃO DEPENDE DA MÁQUINA (LUC-413, 18/11/2026)
   Até aqui ela isolava a fila e a base, mas não o data.js: o `busca-lote.js` lia
   o `data.js` da raiz de quem rodava. No CI não há data.js e passava; em
   qualquer máquina que já tinha feito uma busca, o data.js era de outro termo e
   mais antigo, o lote marcava os três termos como erro, e a trava reprovava
   ("erro,erro,erro" em vez de "feito,erro,feito") sem haver defeito nenhum.

   Agora o data.js sai por JOOM_LOTE_DATA para a pasta temporária, e o espião o
   escreve como o buscar.js faria. E para provar que o data.js da raiz não
   entra, o lote roda a partir de uma CÓPIA descartável do projeto (busca-lote +
   nucleo), duas vezes: sem data.js na raiz e com um data.js de outra busca na
   raiz. As duas têm de dar o mesmo resultado. A mutação `sem-isolar` tira o
   JOOM_LOTE_DATA (o defeito antigo) e a trava tem de reprovar — ela roda em
   toda execução, porque custa menos de um segundo.

   Nada aqui toca a fila real, a base real ou o data.js real: a fila do lote sai
   por JOOM_LOTE_FILA, a base por JOOM_BASE_DIR, o data.js por JOOM_LOTE_DATA e
   o comando de busca por JOOM_LOTE_BUSCA — que aqui aponta para um espião que
   anota o que recebeu.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var cp = require("child_process");

var RAIZ_REAL = path.join(__dirname, "..");

var argMut = process.argv.indexOf("--mutacao");
var MUTACAO = argMut >= 0 ? process.argv[argMut + 1] : null;
var MUTACOES = { "sem-isolar": "o lote lê o data.js da raiz (sem JOOM_LOTE_DATA)" };
if (MUTACAO && !MUTACOES[MUTACAO]) { console.error("mutação desconhecida: " + MUTACAO); process.exit(2); }

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-lote-"));
var ESPIA = path.join(tmp, "espia.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* Cópia descartável do que o `busca-lote.js` alcança. Ele resolve a raiz pelo
   próprio __dirname, então é nesta cópia que dá para pôr um data.js "da raiz"
   sem encostar no data.js de quem roda. */
var COPIA = path.join(tmp, "copia");
fs.mkdirSync(path.join(COPIA, "scripts"), { recursive: true });
fs.copyFileSync(path.join(__dirname, "busca-lote.js"), path.join(COPIA, "scripts", "busca-lote.js"));
fs.cpSync(path.join(RAIZ_REAL, "nucleo"), path.join(COPIA, "nucleo"), { recursive: true });
if (fs.existsSync(path.join(RAIZ_REAL, "config"))) {
  fs.cpSync(path.join(RAIZ_REAL, "config"), path.join(COPIA, "config"), { recursive: true });
}

/* O espião faz o papel do buscar.js: anota os argumentos que recebeu, escreve
   o data.js daquele termo (onde JOOM_LOTE_DATA mandar) e sai. O termo "quebra"
   sai com erro de propósito — é o caso do termo que falha. */
fs.writeFileSync(ESPIA, [
  'var fs = require("fs");',
  'var args = process.argv.slice(2);',
  'fs.appendFileSync(process.env.JOOM_ESPIA_SAIDA, JSON.stringify(args) + "\\n", "utf8");',
  'if (args.indexOf("quebra") >= 0) { console.error("falhei de proposito"); process.exit(1); }',
  'var achados = [];',
  'for (var i = 0; i < args[0].length % 3 + 1; i++) achados.push({ id: "MLB" + (1000 + i), titulo: args[0] + " " + i });',
  'fs.writeFileSync(process.env.JOOM_ESPIA_DATA, "window.JOOM_DATA = " + JSON.stringify({ consulta: args[0], achados: achados }) + ";\\n", "utf8");',
  ''
].join("\n"), "utf8");

var TERMOS = ["tesoura de poda", "quebra", "alicate amperimetro"];
var PUBLICADOS = TERMOS.map(function (t) { return t === "quebra" ? null : t.length % 3 + 1; });

/* Roda o lote da cópia e devolve { chamadas, fila }. `dataNaRaiz` põe na raiz
   da cópia um data.js de OUTRA busca, mais antigo — a máquina de quem já
   buscou alguma coisa. */
function rodarLote(rotulo, dataNaRaiz) {
  var pasta = path.join(tmp, rotulo);
  fs.mkdirSync(pasta, { recursive: true });
  var FILA = path.join(pasta, "fila.json");
  var CHAMADAS = path.join(pasta, "chamadas.jsonl");
  var DATA = path.join(pasta, "data.js");
  var raizData = path.join(COPIA, "data.js");

  try { fs.rmSync(raizData, { force: true }); } catch (e) {}
  if (dataNaRaiz) {
    fs.writeFileSync(raizData, "window.JOOM_DATA = " + JSON.stringify({
      consulta: "berloque de aviao", achados: [{ id: "MLB1" }, { id: "MLB2" }, { id: "MLB3" }, { id: "MLB4" }]
    }) + ";\n", "utf8");
    var ontem = new Date(Date.now() - 24 * 3600 * 1000);
    fs.utimesSync(raizData, ontem, ontem);
  }

  fs.writeFileSync(FILA, JSON.stringify({
    lote: "20260820000000",
    criadoEm: new Date().toISOString(),
    itens: TERMOS.map(function (t) {
      return { termo: t, estado: "pendente", quando: null, erro: null, publicados: null };
    })
  }, null, 2), "utf8");

  var env = Object.assign({}, process.env, {
    JOOM_LOTE_FILA: FILA,
    JOOM_LOTE_BUSCA: ESPIA,
    JOOM_ESPIA_SAIDA: CHAMADAS,
    JOOM_LOTE_DATA: DATA,
    JOOM_ESPIA_DATA: DATA,
    JOOM_BASE_DIR: path.join(pasta, "base")
  });
  /* o defeito antigo: a trava não isola o data.js e o lote lê o da raiz.
     O espião segue escrevendo no data.js isolado, que ninguém lê. */
  if (MUTACAO === "sem-isolar") delete env.JOOM_LOTE_DATA;

  try {
    cp.execFileSync(process.execPath,
      [path.join(COPIA, "scripts", "busca-lote.js"), "--rodar"],
      { env: env, encoding: "utf8", stdio: "pipe" });
  } catch (e) {
    /* O lote não deve sair com erro por causa de um termo que falhou — se saiu,
       os casos abaixo acusam. Guardar e seguir. */
    console.log("  (o lote saiu com erro: " + String(e.message).split("\n")[0].slice(0, 80) + ")");
  }

  var chamadas = [];
  try {
    chamadas = fs.readFileSync(CHAMADAS, "utf8").trim().split("\n")
      .filter(function (l) { return l; })
      .map(function (l) { return JSON.parse(l); });
  } catch (e) { /* nenhuma chamada: os casos abaixo acusam */ }

  return { chamadas: chamadas, fila: JSON.parse(fs.readFileSync(FILA, "utf8")) };
}

[
  { rotulo: "sem-data-na-raiz", titulo: "sem data.js na raiz", dataNaRaiz: false },
  { rotulo: "com-data-na-raiz", titulo: "com data.js de outra busca na raiz", dataNaRaiz: true }
].forEach(function (cenario) {
  console.log("lote com 3 termos, o do meio falhando de propósito — " + cenario.titulo + ":");
  var r = rodarLote(cenario.rotulo, cenario.dataNaRaiz);
  var chamadas = r.chamadas;
  var fila = r.fila;

  /* 1. Uma busca por termo pendente — nem a menos (termo pulado), nem a mais. */
  conferir("uma busca por termo", chamadas.length, TERMOS.length);

  /* 2. O CORAÇÃO DA TRAVA: cada busca recebeu o termo dela.
        Com o defeito, `esteira.js` era chamado sem argumento nenhum e as três
        chamadas eram idênticas e vazias. */
  TERMOS.forEach(function (termo, i) {
    var recebido = chamadas[i] || [];
    conferir("busca " + (i + 1) + " recebeu \"" + termo + "\"",
      recebido.indexOf(termo) >= 0, true);
  });

  /* 3. Termos distintos entre si. Este caso é redundante com o 2 de propósito:
        ele é o que pega o dia em que alguém passar um termo fixo para todos. */
  var distintos = {};
  chamadas.forEach(function (c) { distintos[JSON.stringify(c)] = true; });
  conferir("as buscas são distintas entre si", Object.keys(distintos).length, TERMOS.length);

  /* 4. Um termo que falha não derruba os seguintes. */
  conferir("estados finais", fila.itens.map(function (i) { return i.estado; }),
    ["feito", "erro", "feito"]);
  conferir("o termo que falhou guardou o motivo",
    typeof fila.itens[1].erro === "string" && fila.itens[1].erro.length > 0, true);

  /* 5. Cada termo guardou os produtos DELE, lidos do data.js isolado — nunca os
        quatro produtos do "berloque de aviao" que estão na raiz. */
  conferir("cada termo guardou os produtos dele", fila.itens.map(function (i) { return i.publicados; }),
    PUBLICADOS);
});

/* 6. O PADRAO, sem gancho nenhum. Os casos acima injetam JOOM_LOTE_BUSCA, entao
      passariam iguais se alguem trocasse o padrao de volta para `esteira.js` —
      que e exatamente o defeito. Este caso e o que fecha essa porta. */
var padrao = "";
try {
  padrao = cp.execFileSync(process.execPath,
    [path.join(__dirname, "busca-lote.js"), "--qual-busca"],
    { encoding: "utf8", env: Object.assign({}, process.env, { JOOM_LOTE_BUSCA: "" }) }).trim();
} catch (e) { /* o caso abaixo acusa */ }
conferir("por padrão o lote dispara buscar.js", path.basename(padrao), "buscar.js");

/* 7. A mutação. Uma trava só prova que isola o data.js se, com o isolamento
      tirado, ela reprova. Exit 1 = reprovou (bom); 0 = deixou passar; outro =
      quebrou, o que também não é prova. */
if (!MUTACAO) {
  Object.keys(MUTACOES).forEach(function (nome) {
    var saida = cp.spawnSync(process.execPath, [__filename, "--mutacao", nome], { encoding: "utf8" });
    conferir("mutação " + nome + " (" + MUTACOES[nome] + ") é reprovada", saida.status, 1);
  });
}

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}

console.log("");
console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
  : "OK: " + casos + " caso(s)");
if (MUTACAO) console.log("(com a mutação " + MUTACAO + ")");
process.exit(erros ? 1 : 0);
