/* ============================================================
   testar-pulse-cubo.js — TRAVA: a segunda porta do cubo devolve o mesmo formato

       node scripts/testar-pulse-cubo.js

   POR QUE ESTA TRAVA EXISTE
   A esteira inteira consome a resposta do cubo no formato COLUNAR do MCP
   (`columns` / `data` / `dimensionCount`). O dashboard da Joom Pulse responde
   no formato NATIVO do CubeJS (`results[0].data` como array de OBJETOS).

   Trocar a fonte sem traduzir entregaria um objeto de forma diferente para quem
   espera o de sempre — e o sintoma não seria uma exceção, seria produto sem
   preço e anúncio sem demanda, com a busca terminando verde. É o tipo de
   defeito que este projeto já pagou caro: dado que existe e não chega na tela.

   Nada aqui toca a rede. A tradução é função pura, e é ela que erra caro; a
   ida ao servidor é conferida pelo `conectar-joompulse.js --testar`.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var Cubo = require("../nucleo/pulse-cubo.js");   /* reatribuído abaixo quando não há sessão */

var erros = 0;
var casos = 0;
/* declarada aqui em cima: o fecharTrava() pode ser chamado antes da linha dele */
var esperaTestada = null;

function conferir(rotulo, obtido, esperado) {
  casos++;
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) {
    console.log("  ok   " + rotulo); return;
  }
  console.log("  ERRO " + rotulo + "  → " + JSON.stringify(obtido) +
    ", esperado " + JSON.stringify(esperado));
  erros++;
}

console.log("a resposta do dashboard vira o formato que a esteira já lê");

/* uma resposta do CubeJS como o dashboard devolve */
var bruta = {
  queryType: "regularQuery",
  results: [{
    query: {
      dimensions: ["MlbProductsWithFilters.id", "MlbProductsWithFilters.title"],
      measures: ["MlbProductsWithFilters.orderCount1m"]
    },
    data: [
      { "MlbProductsWithFilters.id": "MLB1", "MlbProductsWithFilters.title": "Bico", "MlbProductsWithFilters.orderCount1m": 7 },
      { "MlbProductsWithFilters.id": "MLB2", "MlbProductsWithFilters.title": "Registro", "MlbProductsWithFilters.orderCount1m": 3 }
    ],
    lastRefreshTime: "2026-08-27T00:00:00.000Z"
  }]
};

var c = Cubo.emColunar(bruta);

conferir("as dimensões vêm antes das medidas, sem o prefixo do cubo",
  c.columns, ["id", "title", "orderCount1m"]);
conferir("dimensionCount conta só as dimensões", c.dimensionCount, 2);
conferir("os dados viram array de arrays, na ordem das colunas",
  c.data, [["MLB1", "Bico", 7], ["MLB2", "Registro", 3]]);
conferir("totalRows é o que veio nesta resposta", c.totalRows, 2);
conferir("lastRefreshTime é repassado", c.lastRefreshTime, "2026-08-27T00:00:00.000Z");

/* MAIS DE UM CUBO NA MESMA QUERY: aí o prefixo NÃO pode cair, senão duas
   colunas de cubos diferentes com o mesmo nome final viram uma só. É a mesma
   regra que o MCP documenta ("on a single-cube result the cube prefix is
   removed"). */
var doisCubos = { results: [{
  query: { dimensions: ["A.id", "B.id"], measures: [] },
  data: [{ "A.id": 1, "B.id": 2 }]
}] };
conferir("com dois cubos, o prefixo fica",
  Cubo.emColunar(doisCubos).columns, ["A.id", "B.id"]);

/* Resposta vazia não pode virar exceção: cubo sem linha é resultado legítimo
   ("nenhum anúncio casou"), e quem chama já sabe tratar data.length === 0. */
var semLinhas = { results: [{ query: { dimensions: ["A.id"], measures: [] }, data: [] }] };
conferir("resposta sem linhas devolve data vazio", Cubo.emColunar(semLinhas).data, []);
conferir("e columns continua descrevendo a query",
  Cubo.emColunar(semLinhas).columns, ["id"]);

/* Resposta que não é do CubeJS (erro HTML, proxy, página de login) tem de
   falhar dizendo o que era. Devolver {data: []} faria a busca seguir achando
   que o cubo não conhece o produto — e publicar o vazio como resposta. */
var explodiu = false;
try { Cubo.emColunar({ nada: true }); }
catch (e) { explodiu = /resposta do cubo/i.test(e.message); }
conferir("resposta ilegível vira erro, não lista vazia", explodiu, true);

console.log("\na fonte só é usada quando há sessão");
conferir("temSessao() responde booleano", typeof Cubo.temSessao(), "boolean");

console.log("\nmedida é número, dimensão é texto");

/* O DASHBOARD RESPONDE MEDIDA COMO TEXTO; O MCP RESPONDIA COMO NÚMERO.
   O fixture do bloco acima usa `orderCount1m: 7` — número — e por isso esta
   trava passou verde enquanto a esteira somava texto. O estrago (auditoria de
   27/08, medido no `dados/fila/meli.json` real): cinco anúncios com 1, 0, 0,
   0 e 0 vendas viraram `"010000"`, que qualquer conta lê como dez mil.

   Fixture de teste que não parece com a resposta real é trava que aprova o
   defeito. Daqui em diante o fixture é string, como o servidor manda. */
var comoOServidorManda = { results: [{
  query: {
    dimensions: ["Mlb.id", "Mlb.title"],
    measures: ["Mlb.price", "Mlb.orderCount1m"]
  },
  data: [
    { "Mlb.id": "MLB1", "Mlb.title": "Bico", "Mlb.price": "59", "Mlb.orderCount1m": "1" },
    { "Mlb.id": "MLB2", "Mlb.title": "Registro", "Mlb.price": "9.9", "Mlb.orderCount1m": "0" }
  ]
}] };

var conv = Cubo.emColunar(comoOServidorManda);

conferir("preço em texto vira número", typeof conv.data[0][2], "number");
conferir("com o valor certo, não o texto", conv.data[0][2], 59);
conferir("decimal em texto também", conv.data[1][2], 9.9);
conferir("zero em texto vira zero de verdade", conv.data[1][3], 0);

/* A SOMA É O CASO QUE MOTIVOU ISTO. Com texto, `s + a` concatena. */
conferir("somar as medidas dá número, não emenda de dígitos",
  conv.data.reduce(function (s, l) { return s + (l[3] || 0); }, 0), 1);

/* Dimensão continua texto: id, título e categoria são texto de verdade, e um
   id que comece com dígito viraria número em silêncio. */
conferir("id continua texto", typeof conv.data[0][0], "string");
conferir("título continua texto", typeof conv.data[0][1], "string");

/* Medida ausente não pode virar zero: "não mediu" e "mediu zero" são coisas
   diferentes numa venda e numa visita. */
var semMedida = Cubo.emColunar({ results: [{
  query: { dimensions: ["Mlb.id"], measures: ["Mlb.price"] },
  data: [{ "Mlb.id": "MLB1" }]
}] });
conferir("medida ausente vira null, não zero", semMedida.data[0][1], null);

/* Texto que não é número fica como veio — trocar por NaN seria perder um dado
   legível por um que nenhuma conta aceita. */
var naoNumerico = Cubo.emColunar({ results: [{
  query: { dimensions: ["Mlb.id"], measures: ["Mlb.rotulo"] },
  data: [{ "Mlb.id": "MLB1", "Mlb.rotulo": "alta" }]
}] });
conferir("texto que não é número fica como veio", naoNumerico.data[0][1], "alta");

console.log("\no cubo explica o próprio erro");

/* O CubeJS responde falha de consulta com HTTP 200 e {"error": "..."} — passa
   pelo res.ok() e pelo JSON.parse. Descartar essa string tornava a entrada
   `cubo-desconhecido` do nucleo/diagnostico.js inalcançável, porque ela
   procura exatamente por "Cube 'X' not found". */
var recusou = false;
var mensagemDoCubo = "";
try { Cubo.emColunar({ error: "Cube 'MlbShopCategory' not found" }); }
catch (e) { recusou = true; mensagemDoCubo = e.message; }
conferir("erro do cubo vira exceção", recusou, true);
conferir("e a mensagem do servidor chega inteira",
  /Cube 'MlbShopCategory' not found/.test(mensagemDoCubo), true);
conferir("sem culpar página de login",
  /página de login/.test(mensagemDoCubo), false);

/* O elo entre os dois módulos: o texto que sai daqui tem de ser o que o
   diagnóstico sabe classificar. Sem isto, cada um está certo sozinho e a
   dupla não funciona. */
var D = require("../nucleo/diagnostico.js");
conferir("e o diagnóstico reconhece o que o cubo disse",
  D.diagnosticar(mensagemDoCubo).id, "cubo-desconhecido");

console.log("\no mesmo cubo, dois nomes");

/* O MCP e o dashboard expõem o mesmo backend com um punhado de cubos de nome
   trocado. Medido em 27/08/2026: `MlbShopCategory` (que o MCP aceita) é
   `MlbCategoryShop` no dashboard, com as mesmas medidas e dimensões. Sem a
   tradução, o passo "6/6 top vendedores" morre com HTTP 500 e a busca inteira
   cai junto — foi assim que este caso apareceu. */
conferir("o cubo de nome trocado é traduzido no caminho",
  Cubo.comNomesDoDashboard("MlbShopCategory.categoryRevenue1m"),
  "MlbCategoryShop.categoryRevenue1m");
conferir("e só o prefixo muda — o resto do caminho fica",
  Cubo.comNomesDoDashboard("MlbShopCategory.shopName"), "MlbCategoryShop.shopName");
conferir("cubo que não está na tabela passa intacto",
  Cubo.comNomesDoDashboard("MlbCategoriesMonthly.date"), "MlbCategoriesMonthly.date");

/* A query é um objeto com arrays e objetos aninhados (filters, order). A
   tradução tem de alcançar TODOS eles: um filtro esquecido com o nome antigo
   derruba a consulta inteira, não só aquele campo. */
var queryTraduzida = Cubo.comNomesDoDashboard({
  dimensions: ["MlbShopCategory.shopName"],
  measures: ["MlbShopCategory.categoryRevenue1m"],
  filters: [{ member: "MlbShopCategory.categoryId", operator: "equals", values: ["MLB189924"] }],
  order: [["MlbShopCategory.categoryRevenue1m", "desc"]],
  limit: 10
});
conferir("traduz dentro de filters",
  queryTraduzida.filters[0].member, "MlbCategoryShop.categoryId");
conferir("traduz dentro de order",
  queryTraduzida.order[0][0], "MlbCategoryShop.categoryRevenue1m");
conferir("não estraga os valores do filtro",
  queryTraduzida.filters[0].values, ["MLB189924"]);
conferir("não estraga números", queryTraduzida.limit, 10);

console.log("\nqual porta do cubo é usada");

var Mercado = require("../scripts/mercado-joompulse.js");

/* A SESSÃO PRIMEIRO, e não é preferência estética: ela é a credencial que
   este projeto cria sozinho. O MCP depende de OUTRO programa ter guardado um
   token que ele não promete guardar — foi de onde viemos. */
conferir("com sessão em disco, a porta é a da sessão",
  Mercado.escolherFonte({ temSessao: true }), "sessao");
conferir("sem sessão, continua exigindo o login do IAnalytic",
  Mercado.escolherFonte({ temSessao: false }), "sessao");

/* Escape para depurar e para comparar as duas fontes lado a lado. */
conferir("JOOM_CUBO=mcp não importa credenciais externas",
  Mercado.escolherFonte({ temSessao: true, JOOM_CUBO: "mcp" }), "sessao");
conferir("JOOM_CUBO=sessao força a sessão mesmo sem ela (para o erro ser claro)",
  Mercado.escolherFonte({ temSessao: false, JOOM_CUBO: "sessao" }), "sessao");

console.log("\no caminho inteiro, contra um servidor de mentira");

/* POR QUE ISTO EXISTE, E POR QUE OS CASOS ACIMA NÃO BASTAVAM.
   Até 27/08/2026 esta trava exercitava `comNomesDoDashboard()` isolada e
   nunca conferia que o único chamador a aplica. A auditoria do dia provou o
   buraco: removendo a tradução de dentro do `consultar()`, a trava continuava
   verde com 21 casos — e o passo "6/6 top vendedores" voltaria a morrer com
   `Cube not found`, derrubando a busca inteira.

   Função pura testada isoladamente prova que ela funciona, não que ela é
   usada. A diferença é a distância entre um teste e uma trava. */
var http = require("http");

var rotasVistas = [];
/* O QUE O SERVIDOR DE MENTIRA DEVE RESPONDER nesta chamada. As travas de
   diagnóstico precisam de 401 e 403 de verdade, passando pelo caminho inteiro
   — testar a frase de erro isolada diria que a peça funciona, que é o que já
   se sabia. */
var proximoStatus = 200;
/* quantas respostas "Continue wait" o servidor dá antes da resposta boa —
   é o CubeJS dizendo que ainda está calculando (defeito de 10/12/2026) */
var continueWaitPendentes = 0;
var servidor = http.createServer(function (req, res) {
  rotasVistas.push(req.url);
  if (continueWaitPendentes > 0) {
    continueWaitPendentes--;
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "Continue wait" }));
  }
  if (proximoStatus !== 200) {
    res.writeHead(proximoStatus, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "recusado" }));
  }
  /* devolve uma resposta CubeJS válida e mínima, ecoando a query recebida:
     assim o teste confere o que foi PEDIDO, que é o que importa aqui */
  var q = {};
  try {
    q = JSON.parse(decodeURIComponent((req.url.split("query=")[1] || "{}").split("&")[0]));
  } catch (e) {}
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ results: [{ query: q, data: [] }] }));
});

/* Era `|| 8896` até 01/10/2026: com duas suítes ao mesmo tempo, a segunda
   morria aqui com EADDRINUSE e a pilha inteira do Node na tela. O servidor
   de mentira vive neste processo, então a porta é pedida ao sistema e o
   endereço sai dela. PORTA_TESTE_CUBO ainda fixa a porta. */
var PORTA_FALSA = Number(process.env.PORTA_TESTE_CUBO) || 0;

function comServidor(fn) {
  return new Promise(function (ok, falhou) {
    /* porta ocupada (só com a fixada à mão) cai no catch de quem chama, que a
       conta como erro com uma frase — não como exceção sem dono */
    servidor.once("error", falhou);
    servidor.listen(PORTA_FALSA, "127.0.0.1", function () {
      process.env.JOOM_PULSE_BASE = "http://127.0.0.1:" + servidor.address().port;
      Promise.resolve()
        .then(fn)
        .then(function (r) { servidor.close(); ok(r); },
              function (e) { servidor.close(); falhou(e); });
    });
  });
}

/* O `consultar()` exige sessão em disco. Numa máquina sem ela (a CI, por
   exemplo) este bloco não tem o que exercitar — e pular dizendo por quê é
   melhor que reprovar por falta de credencial, que não é o que se testa. */
/* SEM SESSÃO ERA UM MOTIVO RUIM PARA PULAR; SEM DEPENDÊNCIA É UM MOTIVO BOM.
   O bloco abaixo só rodava em máquina com login — nunca no CI —, e por isso os
   casos de diagnóstico do 401/403 quase nasceram sem nunca rodar. A sessão de
   mentira resolveu isso, e criou outro: o caminho real usa o playwright-core
   para falar HTTP, e o job do CI que roda esta trava não instala tudo. A
   primeira versão quebrou lá com "Cannot find module 'playwright-core'".

   A diferença entre os dois motivos é o que importa: sem sessão o teste PODE
   rodar e estava sendo pulado à toa; sem a biblioteca ele não pode, e dizer
   isso em voz alta é melhor que reprovar por algo que não é do produto. */
var temPlaywright = true;
try { require("playwright-core"); }
catch (e) { temPlaywright = false; }

if (temPlaywright && !Cubo.temSessao()) {
  try {
    var falsa = path.join(os.tmpdir(), "joom-sessao-falsa-" + process.pid + ".json");
    /* UM cookie de mentira, porque  exige lista não vazia — é a
       diferença entre "o arquivo existe" e "há sessão", e ela é proposital:
       um storageState vazio não é uma sessão. */
    fs.writeFileSync(falsa, JSON.stringify({
      cookies: [{ name: "trava", value: "1", domain: "127.0.0.1", path: "/",
        expires: -1, httpOnly: false, secure: false, sameSite: "Lax" }],
      origins: []
    }), "utf8");
    process.env.JOOM_PULSE_SESSAO = falsa;
    delete require.cache[require.resolve("../nucleo/pulse-cubo.js")];
    Cubo = require("../nucleo/pulse-cubo.js");
  } catch (e) { /* sem tmp: cai no aviso de sempre */ }
}

/* ── A POLÍTICA DE ESPERA, SEM REDE (roda em toda máquina) ──
   O comEspera() é a única cópia do laço do "Continue wait": o consultar() da
   busca e o loja-pulse.js a usam. Aqui ela roda com um relógio de mentira. */
async function testesDaEspera() {
  console.log("\no \"Continue wait\" do cubo é espera, não recusa");
  var dormidas = [];
  function relogio(ms) { dormidas.push(ms); return Promise.resolve(); }

  var respostas = [{ error: "Continue wait" }, { error: "Continue wait" }, { results: [] }];
  var pedidos = 0;
  var r = await Cubo.comEspera(function () { return Promise.resolve(respostas[pedidos++]); },
    { esperar: relogio });
  conferir("pergunta de novo até a resposta boa", pedidos, 3);
  conferir("e devolve a resposta boa", r, { results: [] });
  conferir("com espera crescente entre as tentativas", dormidas, [1500, 2400]);

  pedidos = 0; dormidas = [];
  var erroTeto = null;
  try {
    await Cubo.comEspera(function () { pedidos++; return Promise.resolve({ error: "Continue wait" }); },
      { esperar: relogio });
  } catch (e) { erroTeto = e.message; }
  conferir("tem teto: pergunta " + Cubo.TENTATIVAS_ESPERA + " vezes e desiste", pedidos, Cubo.TENTATIVAS_ESPERA);
  conferir("e não dorme depois da última", dormidas.length, Cubo.TENTATIVAS_ESPERA - 1);
  conferir("e diz que ainda estava calculando, sem chamar de recusa",
    /ainda estava calculando/.test(erroTeto || "") && !/recusou/.test(erroTeto || ""), true);

  pedidos = 0;
  var outro = await Cubo.comEspera(function () { pedidos++; return Promise.resolve({ error: "Cube 'X' not found" }); },
    { esperar: relogio });
  conferir("erro de verdade não é repetido: volta na primeira", pedidos, 1);
  conferir("e chega inteiro a quem traduz (o emColunar diagnostica)", outro, { error: "Cube 'X' not found" });

  var fonteLoja = fs.readFileSync(path.join(__dirname, "..", "nucleo", "loja-pulse.js"), "utf8");
  conferir("o loja-pulse.js usa a mesma função, sem laço próprio",
    /Cubo\.comEspera\(/.test(fonteLoja) &&
    !/continue wait/i.test(fonteLoja.replace(/\/\*[\s\S]*?\*\//g, "")), true);
}

if (!temPlaywright) {
  console.log("  --   sem playwright-core nesta máquina: o caminho inteiro não foi exercitado");
  console.log("       (é a biblioteca que fala HTTP; rode npm install para cobrir também este bloco)");
  fecharTrava();
} else if (!Cubo.temSessao()) {
  console.log("  --   sem sessão da Joom Pulse: o caminho inteiro não foi exercitado");
  console.log("       (rode node scripts/conectar-joompulse.js --login para cobrir também este bloco)");
  fecharTrava();
} else {
  comServidor(async function () {
    await Cubo.consultar({
      dimensions: ["MlbShopCategory.shopName"],
      measures: ["MlbShopCategory.categoryRevenue1m"],
      filters: [{ member: "MlbShopCategory.categoryId", operator: "equals", values: ["MLB1"] }]
    });

    /* ── O DIAGNÓSTICO APONTA A CAUSA CERTA? ──
       Em 27/08/2026 esta mensagem me fez pedir a alguém que refizesse um login
       que estava perfeito: o 403 vinha de uma consulta com 100 valores num
       filtro, e o `--testar` respondia "sessão VÁLIDA" no mesmo minuto. Um
       diagnóstico que aponta a causa errada custa mais que nenhum — manda
       consertar o que não está quebrado e esconde o que está.

       Os dois casos rodam AQUI DENTRO, com o servidor de mentira ainda no ar:
       a primeira versão ficou no `.then` de fora, depois do `servidor.close()`,
       e recebia "conexão recusada" em vez de 401 — três casos verdes por
       motivo errado e dois vermelhos sem culpa do código. */
    proximoStatus = 401;
    var erro401 = null;
    try { await Cubo.consultar({ dimensions: ["MlbCategoryShop.categoryId"] }); }
    catch (e) { erro401 = e.message; }
    conferir("401 diz que a sessão caiu", /sessão da Joom Pulse caiu/.test(erro401 || ""), true);
    conferir("e manda fazer login", /--login/.test(erro401 || ""), true);

    proximoStatus = 403;
    var erro403 = null;
    try {
      await Cubo.consultar({
        dimensions: ["MlbCategoryShop.categoryId"],
        filters: [{ member: "MlbCategoryShop.categoryId", operator: "equals",
          values: Array.from({ length: 100 }, function (_, i) { return "id-" + i; }) }]
      });
    } catch (e) { erro403 = e.message; }
    conferir("403 com filtro grande NÃO culpa a sessão",
      /sessão da Joom Pulse caiu/.test(erro403 || ""), false);
    conferir("e diz quantos valores o filtro tinha", /100 valores/.test(erro403 || ""), true);
    conferir("e manda dividir em lotes", /lotes menores/.test(erro403 || ""), true);
    proximoStatus = 200;

    /* ── "CONTINUE WAIT" NÃO É RECUSA ──
       Em 10/12/2026 a busca de prova "escova churrasqueira" morreu na primeira
       tentativa com "o cubo recusou a consulta: Continue wait". O CubeJS
       responde isso enquanto ainda calcula; o loja-pulse.js já esperava e
       perguntava de novo, o consultar() desistia na hora. */
    continueWaitPendentes = 1;
    var erroEspera = null, respostaEspera = null;
    try {
      respostaEspera = await Cubo.consultar({ dimensions: ["MlbCategoryShop.categoryId"] });
    } catch (e) { erroEspera = e.message; }
    conferir("consultar() espera o \"Continue wait\" e pergunta de novo", erroEspera, null);
    conferir("e devolve a resposta que veio depois", !!(respostaEspera && respostaEspera.columns), true);
    continueWaitPendentes = 0;
  }).then(function () {
    var pedida = rotasVistas.join(" ");

    /* O CASO QUE A AUDITORIA ACHOU: sem a tradução no caminho, a URL sai com
       o nome que o dashboard não conhece — e o servidor real responde 500. */
    conferir("a URL pedida leva o nome do dashboard",
      pedida.indexOf(encodeURIComponent("MlbCategoryShop.shopName")) > 0, true);
    conferir("e NÃO leva o nome que só o MCP conhece",
      pedida.indexOf(encodeURIComponent("MlbShopCategory.shopName")) > 0, false);
    conferir("a tradução alcança o filtro no caminho real",
      pedida.indexOf(encodeURIComponent("MlbCategoryShop.categoryId")) > 0, true);
    conferir("e a rota é a do cubo do dashboard",
      /\/dashboard\/cubejs-api\/v1\/load\?/.test(pedida), true);

    fecharTrava();
  }).catch(function (e) {
    console.log("  ERRO o caminho inteiro estourou: " + e.message);
    erros++; casos++;
    fecharTrava();
  });
}

function fecharTrava() {
  if (!esperaTestada) {
    esperaTestada = testesDaEspera().then(fecharTrava, function (e) {
      console.log("  ERRO a política de espera estourou: " + e.message);
      erros++; casos++;
      fecharTrava();
    });
    return;
  }
  if (erros) {
    console.error("\n" + erros + " de " + casos + " casos falharam.");
    console.error("Trocar a fonte do cubo sem traduzir o formato dá produto sem preço, não erro.");
    process.exit(1);
  }
  console.log("\nTUDO VERDE · " + casos + " casos · a segunda porta do cubo fala a mesma língua.");
}
