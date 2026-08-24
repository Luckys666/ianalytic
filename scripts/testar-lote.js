/* ============================================================
   testar-lote.js — TRAVA: o lote busca o termo da vez

       node scripts/testar-lote.js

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

   Nada aqui toca a fila real, a base real ou o data.js: a fila do lote sai por
   JOOM_LOTE_FILA, a base por JOOM_BASE_DIR e o comando de busca por
   JOOM_LOTE_BUSCA — que aqui aponta para um espião que só anota o que recebeu.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var cp = require("child_process");

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-lote-"));
var FILA = path.join(tmp, "fila.json");
var ESPIA = path.join(tmp, "espia.js");
var CHAMADAS = path.join(tmp, "chamadas.jsonl");
var BASE = path.join(tmp, "base");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* O espião faz o papel do buscar.js: anota os argumentos que recebeu e sai.
   O termo "quebra" sai com erro de propósito — é o caso do termo que falha. */
fs.writeFileSync(ESPIA, [
  'var fs = require("fs");',
  'var args = process.argv.slice(2);',
  'fs.appendFileSync(process.env.JOOM_ESPIA_SAIDA, JSON.stringify(args) + "\\n", "utf8");',
  'if (args.indexOf("quebra") >= 0) { console.error("falhei de proposito"); process.exit(1); }',
  ''
].join("\n"), "utf8");

var TERMOS = ["tesoura de poda", "quebra", "alicate amperimetro"];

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
  JOOM_BASE_DIR: BASE
});

console.log("lote com 3 termos, o do meio falhando de propósito:");

try {
  cp.execFileSync(process.execPath,
    [path.join(__dirname, "busca-lote.js"), "--rodar"],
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
var fila = JSON.parse(fs.readFileSync(FILA, "utf8"));
conferir("estados finais", fila.itens.map(function (i) { return i.estado; }),
  ["feito", "erro", "feito"]);
conferir("o termo que falhou guardou o motivo",
  typeof fila.itens[1].erro === "string" && fila.itens[1].erro.length > 0, true);

/* 5. O PADRAO, sem gancho nenhum. Os casos acima injetam JOOM_LOTE_BUSCA, entao
      passariam iguais se alguem trocasse o padrao de volta para `esteira.js` —
      que e exatamente o defeito. Este caso e o que fecha essa porta. */
var padrao = "";
try {
  padrao = cp.execFileSync(process.execPath,
    [path.join(__dirname, "busca-lote.js"), "--qual-busca"],
    { encoding: "utf8", env: Object.assign({}, process.env, { JOOM_LOTE_BUSCA: "" }) }).trim();
} catch (e) { /* o caso abaixo acusa */ }
conferir("por padrão o lote dispara buscar.js", path.basename(padrao), "buscar.js");

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}

console.log("");
console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
  : "OK: " + casos + " caso(s)");
process.exit(erros ? 1 : 0);
