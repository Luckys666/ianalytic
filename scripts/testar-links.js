/* ============================================================
   testar-links.js — TRAVA: o link de saída tem que ABRIR

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   O link de saída é o que sustenta o projeto inteiro: é por ele que o parceiro
   é creditado, e é a única coisa que a LICENSE proíbe mexer. Um link que não
   abre não credita ninguém — e, ao contrário de um erro de conta, ele não
   aparece em número nenhum do painel.

   Achado na revisão de 16/08/2026 e reproduzido: `joompro(undefined)` devolvia
   o host da JoomPro com a palavra "undefined" grudada no fim, sem barra nenhuma
   — o resultado de concatenar host + undefined. O gêmeo `joompulse()` já se
   defendia com `|| "/"`, este não. E é alcançável: o `montar-data.js` antecipa o
   candidato ausente (`res.candidatos[i] || {}`) e chama daqui sem conferir, de
   modo que o link torto ia para o card, para o `data.js` e para o arquivo
   append-only, de onde não sai mais.

   NENHUM DOMÍNIO É ESCRITO À MÃO AQUI, e não é preciosismo: a trava do CI
   proíbe URL Joom fora do nucleo/links.js — inclusive num teste — e ela
   reprovou a primeira versão deste arquivo. Comparar contra as constantes que o
   próprio módulo exporta é mais forte, aliás: no dia em que o host mudar, o
   teste continua conferindo o que importa, que é o caminho não virar texto
   grudado no host.

       node scripts/testar-links.js
   ============================================================ */

var Links = require("../nucleo/links.js");

var PRO = Links.HOST_JOOMPRO;
var PULSE = Links.HOST_JOOMPULSE;

var erros = 0;
var casos = 0;

function conferir(rotulo, ok, detalhe) {
  casos++;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo + (ok ? "" : "  → " + detalhe));
}

/* O que sai daqui é ou o link direto, ou o link pelo servidor de rodízio
   (`/r/joompro?u=<destino>`). Nos dois casos o DESTINO é o que precisa estar
   inteiro — é ele que abre no navegador do cliente. */
function destinoDe(url) {
  var m = String(url).match(/[?&]u=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : String(url);
}

function conferirLink(rotulo, url, esperado) {
  var d = destinoDe(url);
  conferir(rotulo + " · sem lixo no destino", !/undefined|null|NaN/.test(d), d);
  conferir(rotulo + " · destino esperado", d === esperado, d + "  ≠  " + esperado);
}

var PRODUTO = "/pt-br/products/69b9f672b50d0101dcb72804";

console.log("\njoompro — o link do fornecedor");
conferirLink("caminho normal", Links.joompro(PRODUTO, "MLB123"), PRO + PRODUTO);
/* Sem caminho, o destino é a vitrine: credita e abre. O que não pode é sair
   texto grudado no host. */
conferirLink("caminho undefined", Links.joompro(undefined, "MLB123"), PRO + "/");
conferirLink("caminho null", Links.joompro(null, "MLB123"), PRO + "/");
conferirLink("caminho vazio", Links.joompro("", "MLB123"), PRO + "/");
conferirLink("caminho só com espaços", Links.joompro("   ", "MLB123"), PRO + "/");

console.log("\njoompulse — o link da assinatura");
conferirLink("caminho undefined", Links.joompulse(undefined), PULSE + "/");
conferirLink("caminho normal", Links.joompulse("/fast-track"), PULSE + "/fast-track");

console.log("\nURL absoluta passa inteira");
/* A coleta às vezes devolve a URL completa em vez do caminho. */
conferirLink("absoluta da JoomPro", Links.joompro(PRO + PRODUTO, "MLB123"), PRO + PRODUTO);

console.log("\ntodo link de saída aponta para um host Joom");
function ehHostJoom(d) {
  return d === PRO || d === PULSE ||
         d.indexOf(PRO + "/") === 0 || d.indexOf(PULSE + "/") === 0;
}
[Links.joompro(PRODUTO, "x"), Links.joompro(undefined, "x"), Links.joompulse(undefined)]
  .forEach(function (url, i) {
    var d = destinoDe(url);
    conferir("link #" + (i + 1) + " aponta para host Joom", ehHostJoom(d), d);
  });

/* Passar duas vezes pelo mesmo link não pode mudar o destino. O caso real:
   a aba de conferência monta os candidatos a partir do snapshot da base, onde
   a URL guardada JÁ é o link final, e chamava o joompro() de novo. O resultado
   embrulhado levava o cliente à vitrine — creditando, e por isso em silêncio. */
console.log("\npassar duas vezes pelo mesmo link não muda o destino");

var umaVez = Links.joompro(PRODUTO, "x");
var duasVezes = Links.joompro(umaVez, "x");

conferir("joompro(joompro(x)) === joompro(x)", duasVezes === umaVez, duasVezes);
conferir("e o destino continua sendo o produto",
  destinoDe(duasVezes) === destinoDe(umaVez), destinoDe(duasVezes));
conferir("nenhum /r/ dentro de outro /r/",
  (duasVezes.match(/\/r\//g) || []).length === 1, duasVezes);

var pulseUma = Links.joompulse("/", "x");
conferir("o mesmo vale para o joompulse",
  Links.joompulse(pulseUma, "x") === pulseUma, Links.joompulse(pulseUma, "x"));

/* O CUBO TEM UMA SEGUNDA PORTA, e ela é a que não depende do Claude Code.
   A rota mora no nucleo/links.js pelo mesmo motivo que as outras: montar URL
   da Joom fora dele é o que a trava do CI existe para impedir. */
var cubo = Links.cuboDaSessao({ dimensions: ["MlbCategoriesMonthly.date"] });
conferir("a rota do cubo é relativa (o host vem do hostApi)",
  /^\/dashboard\/cubejs-api\/v1\/load\?/.test(cubo), true);
conferir("a query vai codificada na URL",
  cubo.indexOf(encodeURIComponent('{"dimensions":["MlbCategoriesMonthly.date"]}')) > 0, true);
conferir("e o queryType que o dashboard usa vai junto",
  /[?&]queryType=multi(&|$)/.test(cubo), true);

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("Link que não abre não credita ninguém — e é o que sustenta o projeto.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · todo link de saída abre e credita.");
