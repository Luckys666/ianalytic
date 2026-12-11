/* ============================================================
   testar-diagnostico.js — TRAVA: a tabela de paradas classifica certo

       node scripts/testar-diagnostico.js

   POR QUE ESTA TRAVA EXISTE
   O `nucleo/diagnostico.js` diz QUEM resolve uma parada: a máquina sozinha, a
   pessoa, ou ninguém. Errar essa resposta custa dos dois lados:

     · classificar como "sozinho" o que precisa de credencial faria o
       destravador repetir para sempre um passo que nunca vai passar — e pior,
       daria a impressão de estar tentando quando não há o que tentar;
     · classificar como "pessoa" o que passaria sozinho manda alguém fazer
       login por causa de uma queda de rede de dez segundos.

   Os textos de erro deste arquivo são os REAIS, copiados das paradas que este
   projeto teve. É isso que impede a tabela de virar uma lista de expressões
   regulares que casam com o que o autor imaginou.

   A ORDEM da tabela também é cobrada aqui: "Cube not found" responde HTTP 500,
   e se a entrada genérica de 5xx vier antes, um defeito de código passa a ser
   tratado como instabilidade — e repetido para sempre.
   ============================================================ */

var D = require("../nucleo/diagnostico.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) {
    console.log("  ok   " + rotulo); return;
  }
  console.log("  ERRO " + rotulo + "  → " + JSON.stringify(obtido) +
    ", esperado " + JSON.stringify(esperado));
  erros++;
}

console.log("o que precisa da pessoa (credencial nunca é automático)");

/* texto real, da busca por foto de 26/08 */
var semSessaoPulse = D.diagnosticar(
  "sem scripts/sessao-pulse.json — rode: node scripts/conectar-joompulse.js --login");
conferir("falta da sessão da Pulse é reconhecida", semSessaoPulse.id, "sessao-pulse-ausente");
conferir("e é a pessoa quem resolve", semSessaoPulse.quem, "pessoa");
conferir("com o comando que resolve",
  /conectar-joompulse\.js --login/.test(semSessaoPulse.conserto), true);

/* texto real, medido contra a API da Pulse em 27/08 */
conferir("401 da Pulse é sessão vencida",
  D.diagnosticar('{"type":"auth.no_token_in_header"}').id, "sessao-pulse-caiu");

/* texto real do conectar-joompro --testar */
conferir("a sessão da JoomPro vencida é reconhecida",
  D.diagnosticar("a sessão CAIU · o servidor respondeu 401").id, "sessao-joompro-caiu");

/* texto real das três paradas de 27/08 */
/* A URL do texto real sai por Links, e não literal: a trava do CI proíbe
   endereço da Joom fora do nucleo/links.js, e ela está certa — foi ela que
   pegou este arquivo. O sintoma que importa para a classificação é a frase, e
   ela continua intacta. */
var Links = require("../nucleo/links.js");
var tokenMcp = D.diagnosticar(
  "ERRO: renovação do token falhou em " + Links.hostApi("joompulse") +
  "/noauth/oauth2/token · HTTP 400");
conferir("o token do MCP sem refresh é reconhecido", tokenMcp.id, "token-mcp-sem-renovacao");
conferir("e NÃO é tratado como algo que a máquina resolve", tokenMcp.quem, "pessoa");

console.log("\no que a máquina pode tentar sozinha");

conferir("dependência faltando",
  D.diagnosticar("Error: Cannot find module 'playwright-core'").id, "dependencia-faltando");
conferir("e o conserto é o npm install",
  D.diagnosticar("MODULE_NOT_FOUND").conserto, "npm install");

var limite = D.diagnosticar("getImageEmbedding: 429 apos 4 tentativas");
conferir("429 é limite de taxa", limite.id, "pediu-rapido-demais");
conferir("e vale repetir", limite.quem, "sozinho");
conferir("depois de esperar de verdade", limite.esperaMs > 0, true);

conferir("rede caída vale repetir",
  D.diagnosticar("FetchError: request failed, reason: ECONNRESET").quem, "sozinho");
conferir("timeout também", D.diagnosticar("Error: timeout of 60000ms exceeded").quem, "sozinho");

conferir("processo interrompido: conferir dados parciais antes de repetir",
  D.diagnosticar("Iniciar a busca — ficou pela metade: o processo que a executava").quem, "pessoa");

["HTTP 500", "ECONNRESET", "token expirado"].forEach(function (linha) {
  var erro = { mensagem: "a tarefa foi interrompida ao encerrar o painel", linhas: [linha] };
  conferir("interrupção explícita prevalece sobre log antigo: " + linha,
    D.diagnosticar(erro).id, "interrompido");
  conferir("interrupção com log antigo não recomenda repetir sozinho: " + linha,
    D.daParaTentarSozinho(erro), false);
});

console.log("\no que ninguém resolve repetindo");

/* A ORDEM DA TABELA É O CASO MAIS IMPORTANTE DAQUI.
   O texto real de 27/08 traz "HTTP 500" E "Cube not found" na MESMA mensagem.
   Se a entrada genérica de 5xx vier primeiro, o defeito de código vira
   "instabilidade" e o destravador repete para sempre. */
var cuboErrado = D.diagnosticar(
  "cubo respondeu HTTP 500: {\"error\":\"Error: Cube 'MlbShopCategory' not found for path 'MlbShopCategory.categoryRevenue1m'\"}");
conferir("cubo desconhecido ganha do 5xx genérico", cuboErrado.id, "cubo-desconhecido");
conferir("e não é para repetir", cuboErrado.quem, "ninguem");

/* A trava fazendo o que deve NÃO é uma falha, e o destravador não pode
   atropelá-la repetindo por cima. */
var jaRodando = D.diagnosticar("Já existe uma busca em andamento (esteira, há 3 min).");
conferir("busca concorrente não é falha para destravar", jaRodando.id, "outra-busca-rodando");
conferir("e ninguém deve repetir por cima", jaRodando.quem, "ninguem");

console.log("\nnúmero de log de negócio NÃO é status HTTP");

/* A ENTRADA DESTA FUNÇÃO SÃO AS 12 ÚLTIMAS LINHAS DO LOG, e elas são cheias
   de preço, contagem e id. Com o regex casando número solto, a auditoria de
   27/08 mediu: "venda: menor R$ 429.90" virava limite de taxa, e "403
   produtos na categoria" virava recusa por carga — os dois com
   `quem: "sozinho"`, o que mandaria um destravador repetir para sempre um
   passo que nunca ia passar. */
conferir("preço com 429 não é limite de taxa",
  D.diagnosticar({ linhas: ["venda: menor R$ 429.90 · 18/mês"] }).quem, "ninguem");
conferir("contagem de 403 produtos não é recusa por carga",
  D.diagnosticar({ linhas: ["403 produtos na categoria"] }).quem, "ninguem");
conferir("550 visitas não é servidor instável",
  D.diagnosticar({ linhas: ["MLB123 — 550 visitas/30d"] }).quem, "ninguem");
conferir("503 únicos também não",
  D.diagnosticar({ linhas: ["filtrados · 503 únicos"] }).quem, "ninguem");

/* E os status de verdade continuam reconhecidos — senão o conserto vira o
   defeito oposto: parar de repetir o que passaria repetindo. */
conferir("HTTP 429 de verdade continua sendo limite de taxa",
  D.diagnosticar("getImageEmbedding: HTTP 429 apos 4 tentativas").id, "pediu-rapido-demais");
conferir("HTTP 500 de verdade continua sendo instabilidade",
  D.diagnosticar("cubo respondeu HTTP 500: erro interno").id, "servidor-instavel");
conferir("e 'Too Many Requests' por extenso também",
  D.diagnosticar("429 Too Many Requests").id, "pediu-rapido-demais");

/* As duas formas de retorno divergiam: a casada trazia `esperaMs`, a
   desconhecida não — e `setTimeout(fn, undefined)` dispara na hora. */
conferir("o desconhecido tem a mesma forma do casado",
  Object.keys(D.diagnosticar("nada parecido com isto")).sort().join(","),
  Object.keys(D.diagnosticar("ECONNRESET")).sort().join(","));
conferir("e esperaMs é número, não undefined",
  typeof D.diagnosticar("nada parecido com isto").esperaMs, "number");

console.log("\no que a tabela não conhece, ela admite");

var nova = D.diagnosticar("Erro esquisito que nunca aconteceu neste projeto");
conferir("parada não catalogada vira 'desconhecida'", nova.id, "desconhecida");
conferir("e não é chutada como automática", nova.quem, "ninguem");
conferir("erro vazio também não inventa", D.diagnosticar("").id, "desconhecida");
conferir("nem erro nulo", D.diagnosticar(null).id, "desconhecida");

console.log("\no texto vem de onde o erro estiver");

/* O estado que o vigia grava tem `mensagem` E `linhas`. O sintoma cai ora numa,
   ora noutra — procurar só numa das duas classificaria certo por acidente. */
conferir("acha o sintoma na mensagem",
  D.diagnosticar({ mensagem: "parou: 429", linhas: [] }).id, "pediu-rapido-demais");
conferir("acha o sintoma nas últimas linhas",
  D.diagnosticar({ mensagem: "parou no meio (código 1)", linhas: ["ECONNRESET"] }).id, "rede-caiu");
conferir("e num Error de verdade",
  D.diagnosticar(new Error("Cannot find module 'x'")).id, "dependencia-faltando");

console.log("\ncada entrada da tabela declara de onde veio");

/* Uma tabela de casos imaginados classifica errado com confiança. O campo
   `visto` é o que separa "isto aconteceu" de "isto pode acontecer" — e obrigar
   todas as entradas a tê-lo é o que impede a tabela de crescer por palpite. */
var semProcedencia = D.PARADAS.filter(function (p) { return !p.visto; }).map(function (p) { return p.id; });
conferir("nenhuma entrada sem procedência", semProcedencia, []);

var quemInvalido = D.PARADAS.filter(function (p) {
  return ["sozinho", "pessoa", "ninguem"].indexOf(p.quem) < 0;
}).map(function (p) { return p.id; });
conferir("todo `quem` é um dos três valores", quemInvalido, []);

/* "sozinho" sem conserto descrito é um destravador que não sabe o que fazer. */
var semConserto = D.PARADAS.filter(function (p) { return !p.conserto; }).map(function (p) { return p.id; });
conferir("toda parada diz qual é o conserto", semConserto, []);

conferir("o atalho daParaTentarSozinho concorda com a tabela",
  D.daParaTentarSozinho("ECONNRESET"), true);
conferir("e recusa o que precisa de credencial",
  D.daParaTentarSozinho("sem scripts/sessao-pulse.json"), false);

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("Classificar errado uma parada é repetir para sempre o que não passa, ou pedir login por causa de rede.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · a tabela sabe quem resolve cada parada.");
