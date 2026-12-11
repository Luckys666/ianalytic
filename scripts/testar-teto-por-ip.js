/* ============================================================
   testar-teto-por-ip.js — TRAVA: o rodízio não se deixa lotar por uma origem

       node scripts/testar-teto-por-ip.js

   POR QUE ESTA TRAVA EXISTE
   O `/r/:destino` do servidor da Vercel é onde a comissão é atribuída, e a
   promessa dele é uma só: a cada N cliques, cada um dos N parceiros levou
   exatamente um. Um robô — ou o retry de alguém preso num laço — dispara
   milhares de cliques da MESMA origem, come voltas inteiras e transforma o
   rateio num número que não corresponde a trabalho de ninguém. A aritmética
   continua "uniforme"; o extrato deixa de ser auditável.

   A resposta é o teto por IP, em `servidor/lib/teto.js` — projeto Vercel
   separado, que não acompanha o pacote. Ele tem quatro jeitos de nascer
   errado, e os quatro são silenciosos:

     1. contar pelo `req.socket.remoteAddress` — na Vercel isso é o PROXY, e o
        teto vira um balde só para o mundo inteiro: no primeiro minuto
        movimentado ninguém mais é creditado;
     2. barrar e AINDA ASSIM andar o rodízio — o parceiro da vez perde o turno
        dele para o robô, que é o desequilíbrio que o teto existe para evitar;
     3. barrar em silêncio, deixando quem clicou sem resposta;
     4. confiar num cabeçalho que quem chega consegue forjar.

   Esta trava exercita o HANDLER DE VERDADE por HTTP, e não as funções soltas:
   o que conta é a resposta que sai, porque é ela que o navegador de quem
   clicou recebe.

   O QUE ELA NÃO PROVA
   O cofre roda em modo MEMÓRIA aqui (não há Redis no CI), então isto mede a
   lógica do teto num processo só. Que a contagem seja compartilhada entre as
   instâncias da Vercel é a mesma dependência de Redis que o `servidor/README.md`
   — que não acompanha o pacote — já declara obrigatória, e quem a confere contra
   o banco de verdade é o `servidor/testar-cofre.js`, que também fica no
   repositório interno.

   NUMA CÓPIA DE CLIENTE ELA NÃO TEM O QUE MEDIR, E DIZ ISSO
   O redirect é um projeto Vercel separado, cortado do empacotamento. Numa
   cópia de quem baixou, esta trava sai limpa avisando que não se aplica —
   estourar com MODULE_NOT_FOUND no primeiro `npm test` de quem instalou seria
   acusar o produto de estar quebrado quando não está.
   ============================================================ */

var http = require("http");
var path = require("path");
var fs = require("fs");

/* ------------------------------------------------ tem o que medir aqui? */

/* Esta pergunta vem ANTES de qualquer require do redirect. Ele é um projeto
   Vercel separado e é cortado do empacotamento: numa cópia de cliente os
   arquivos não existem, e um `require` deles derrubaria o `npm test` inteiro
   com MODULE_NOT_FOUND — no primeiro minuto de quem acabou de instalar, que é
   o pior lugar possível para um erro que não é dele.

   O caminho é montado por path.join de propósito: escrito como texto ele
   viraria uma citação a um arquivo que a release não leva, e a trava dos
   links do pacote reprovaria com razão. */
var RAIZ = path.join(__dirname, "..");
var ROTA = path.join(RAIZ, "servidor", "api", "r", "[destino].js");

if (!fs.existsSync(ROTA)) {
  console.log("trava do teto por IP — não se aplica a esta cópia.");
  console.log("");
  console.log("O redirect de parceria é um projeto Vercel separado, que não acompanha o");
  console.log("pacote: ele roda no nosso domínio, não na sua máquina. Nada a conferir aqui.");
  process.exit(0);
}

/* ------------------------------------------------ o ambiente do teste */

/* Antes de requerer o handler: ele lê env em tempo de execução, mas a lista de
   parceiros e o teto precisam existir desde a primeira requisição. */
process.env.PARCEIROS = JSON.stringify([
  { id: "p-um", joompro: "utm_source=Um", joompulse: "utm_source=Um" },
  { id: "p-dois", joompro: "utm_source=Dois", joompulse: "utm_source=Dois" },
  { id: "p-tres", joompro: "utm_source=Tres", joompulse: "utm_source=Tres" }
]);

var TETO = 5;              /* pequeno de propósito: o teste mede o comportamento, não o número */
process.env.TETO_CLIQUES = String(TETO);

/* A JANELA É LONGA DE PROPÓSITO — era 1 minuto, e isso é uma reprovação
   intermitente esperando acontecer.

   A contagem é por janela FIXA: a chave carrega `floor(agora / janela)`. Esta
   trava faz 19 cliques em sequência; se a virada do minuto cair no meio, o
   contador zera e um clique que devia estar barrado é creditado. Com dez
   minutos, nenhuma suíte chega perto da virada.

   Não é hipótese: a trava irmã (`testar-teto-das-rotas-ml.js`) nasceu com
   janela de 1 minuto em 03/09/2026, passou sempre isolada e reprovou uma vez
   em duas dentro da suíte, que leva uns 35 s. O caso 8 aqui embaixo continua
   usando janela de ~1 s, porque lá a virada é justamente o que se quer medir. */
process.env.TETO_JANELA_MIN = "10";

var Links = require("../nucleo/links.js");
var cofre = require(path.join(RAIZ, "servidor", "lib", "cofre.js"));
var handler = require(ROTA);

/* O domínio NÃO se escreve aqui: a trava do CI reprova endereço da Joom fora
   do nucleo/links.js, e ela está certa — foi assim que a URL se espalhou por
   cinco arquivos antes de 07/08/2026. */
var ALVO = Links.HOST_JOOMPRO + "/pt-br/products/000000000000000000000000";

var falhas = [];
var casos = 0;

/* A saída do TESTE sai por aqui, e não por console.log: o handler tem o console
   sequestrado durante a corrida (ver `capturar`), e sem esta separação as
   linhas "ok" iriam para o mesmo balde das linhas do produto — a trava passava
   e não mostrava o que tinha conferido. */
var dizer = console.log.bind(console);

function conferir(nome, ok, detalhe) {
  casos++;
  if (ok) { dizer("  ok   " + nome); return; }
  dizer("  FALHA " + nome + (detalhe ? " — " + detalhe : ""));
  falhas.push(nome);
}

/* ------------------------------------------------ o servidor de teste

   A Vercel entrega ao handler três coisas que o Node cru não tem: `req.query`
   (com o `[destino]` do nome do arquivo já preenchido), `res.status()` e
   `res.send()`. O resto — setHeader, writeHead, end — é Node puro. Este
   adaptador implementa exatamente essas três, e nada mais: qualquer coisa a
   mais aqui seria um teste medindo o adaptador em vez do produto. */
function adaptar(req, res) {
  var u = new URL(req.url, "http://127.0.0.1");
  req.query = {};
  u.searchParams.forEach(function (v, k) { req.query[k] = v; });
  var m = /^\/r\/([^/?]+)/.exec(u.pathname);
  if (m) req.query.destino = decodeURIComponent(m[1]);

  res.status = function (c) { res.statusCode = c; return res; };
  res.send = function (corpo) { res.end(String(corpo === undefined ? "" : corpo)); };
}

var servidor = http.createServer(function (req, res) {
  adaptar(req, res);
  Promise.resolve()
    .then(function () { return handler(req, res); })
    .catch(function (e) {
      registro.push("ERRO NO HANDLER: " + (e && e.stack || e));
      if (!res.headersSent) res.writeHead(500);
      res.end("erro");
    });
});

/* O handler fala no console a cada clique. Guardamos as linhas em vez de
   deixá-las lavar a saída — e uma delas vira asserção: o clique barrado tem
   que deixar rastro. */
var registro = [];
var logOriginal = console.log, warnOriginal = console.warn, errOriginal = console.error;
function capturar() {
  console.log = function () { registro.push(Array.prototype.join.call(arguments, " ")); };
  console.warn = console.log;
  console.error = console.log;
}
function devolver() { console.log = logOriginal; console.warn = warnOriginal; console.error = errOriginal; }

/* Era `|| 8907` até 01/10/2026: com outra suíte rodando ao mesmo tempo, a
   segunda reprovava com EADDRINUSE sem defeito nenhum no teto. O servidor de
   teste vive neste processo, então pedir a porta ao sistema basta — o listen
   ou é meu ou falha; não existe "responder no lugar". PORTA_TESTE_TETO ainda
   fixa a porta. */
var PORTA = Number(process.env.PORTA_TESTE_TETO) || 0;

/* ------------------------------------------------ o clique */

function clicar(opcoes) {
  opcoes = opcoes || {};
  var caminho = opcoes.caminho || ("/r/joompro?u=" + encodeURIComponent(opcoes.alvo || ALVO));
  return new Promise(function (resolve, reject) {
    var pedido = http.request({
      host: "127.0.0.1", port: PORTA, path: caminho, method: "GET",
      headers: opcoes.headers || {}
    }, function (res) {
      var corpo = "";
      res.on("data", function (d) { corpo += d; });
      res.on("end", function () {
        resolve({
          status: res.statusCode,
          destino: res.headers.location || null,
          rodizio: res.headers["x-rodizio"] || null,
          corpo: corpo
        });
      });
    });
    pedido.on("error", reject);
    pedido.end();
  });
}

/* Um IP forjado por requisição. Todos os cliques deste teste saem do MESMO
   socket (127.0.0.1) — se o teto contasse pelo socket, TODOS os casos abaixo
   cairiam no mesmo balde e a separação por IP não existiria. */
function de(ip, extra) {
  var h = { "x-forwarded-for": ip };
  if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
  return h;
}

function creditado(r) { return r.status === 302 && r.destino && r.destino !== ALVO; }
function cru(r) { return r.status === 302 && r.destino === ALVO; }
function marcaDe(r) {
  var m = /utm_source=([A-Za-z]+)/.exec(r.destino || "");
  return m ? m[1] : null;
}

function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* ------------------------------------------------ os casos */

async function rodar() {
  dizer("trava do teto por IP — o rodízio não se deixa lotar por uma origem\n");

  /* ---- 1. dentro do teto passa, credita, e o rodízio gira ---- */

  dizer("dentro do teto");
  var marcas = [];
  for (var i = 0; i < TETO; i++) {
    var r = await clicar({ headers: de("203.0.113.10") });
    if (!creditado(r)) {
      conferir("clique " + (i + 1) + " de " + TETO + " credita", false,
        "status " + r.status + " destino " + r.destino);
    }
    marcas.push(marcaDe(r));
  }
  conferir("os " + TETO + " cliques dentro do teto são creditados",
    marcas.every(function (m) { return !!m; }), "marcas: " + JSON.stringify(marcas));
  conferir("e o rodízio girou pelos 3 parceiros",
    new Set(marcas).size === 3, "marcas: " + marcas.join(","));

  /* ---- 2. acima do teto NÃO credita — e quem clicou ainda chega ---- */

  dizer("\nacima do teto");
  registro.length = 0;
  var estourou = await clicar({ headers: de("203.0.113.10") });
  conferir("o clique " + (TETO + 1) + " sai SEM marca de parceiro", cru(estourou),
    "status " + estourou.status + " destino " + estourou.destino);
  conferir("mas ele ainda é um redirect para o destino que a pessoa pediu",
    estourou.status === 302 && estourou.destino === ALVO,
    "status " + estourou.status + " destino " + estourou.destino);
  conferir("a resposta se declara barrada (X-Rodizio: teto)", estourou.rodizio === "teto",
    "veio " + JSON.stringify(estourou.rodizio));
  conferir("e o log guarda a linha do clique barrado",
    registro.some(function (l) { return /"evento":"teto"/.test(l); }),
    "linhas: " + JSON.stringify(registro));
  conferir("sem escrever o endereço de quem clicou no log",
    !registro.some(function (l) { return l.indexOf("203.0.113.10") >= 0; }),
    "linhas: " + JSON.stringify(registro));

  var maisUm = await clicar({ headers: de("203.0.113.10") });
  conferir("e continua barrado no clique seguinte", cru(maisUm), "destino " + maisUm.destino);

  /* ---- 3. o clique barrado NÃO gasta a vez de ninguém ---- */

  /* Depois de 5 cliques creditados (p-um, p-dois, p-tres, p-um, p-dois), a
     próxima vez é do p-tres. Se os cliques barrados tivessem andado o rodízio,
     o próximo creditado — de outra origem — pegaria outro parceiro, e o
     p-tres teria perdido o turno dele para um robô. */
  dizer("\no clique barrado não rouba a vez");
  var proximo = await clicar({ headers: de("198.51.100.20") });
  conferir("a vez continua sendo de quem estava na fila (p-tres)",
    marcaDe(proximo) === "Tres", "veio " + JSON.stringify(marcaDe(proximo)));

  /* ---- 4. IPs diferentes não se atrapalham ---- */

  dizer("\nIPs diferentes");
  var outros = [];
  for (var j = 0; j < TETO - 1; j++) {
    outros.push(await clicar({ headers: de("198.51.100.20") }));
  }
  conferir("o segundo IP usa o teto DELE, com a origem anterior já estourada",
    outros.every(creditado), "algum saiu cru");
  var terceiro = await clicar({ headers: de("198.51.100.77") });
  conferir("e um terceiro IP começa do zero", creditado(terceiro),
    "destino " + terceiro.destino);

  /* ---- 5. o cabeçalho de proxy é respeitado ---- */

  dizer("\ncabeçalho de proxy");

  /* Todos os cliques acima saíram de 127.0.0.1. Se o teto lesse o socket, o
     caso 4 já teria falhado — este é o mesmo fato dito na asserção. */
  conferir("o teto separa por cabeçalho, não pelo socket (todos vieram de 127.0.0.1)",
    outros.every(creditado) && cru(maisUm), "os dois lados do mesmo socket divergiram");

  /* Lista com saltos: o primeiro da lista é quem clicou; os demais são proxies. */
  var comLista = await clicar({ headers: de("203.0.113.10, 10.0.0.1, 10.0.0.2") });
  conferir("x-forwarded-for em lista usa o PRIMEIRO endereço", cru(comLista),
    "creditou um IP que já tinha estourado o teto: " + comLista.destino);

  /* O que a Vercel escreve ganha do que chegou de fora. Um robô que estourou o
     teto e passa a mandar um `x-forwarded-for` novo a cada pedido não pode
     comprar mais cliques com isso. */
  var forjado = await clicar({
    headers: {
      "x-vercel-forwarded-for": "203.0.113.10",
      "x-forwarded-for": "192.0.2.250"
    }
  });
  conferir("x-vercel-forwarded-for ganha do x-forwarded-for forjado", cru(forjado),
    "o cabeçalho de fora escapou do teto: " + forjado.destino);

  var legitimo = await clicar({
    headers: {
      "x-vercel-forwarded-for": "192.0.2.251",
      "x-forwarded-for": "203.0.113.10"
    }
  });
  conferir("e uma origem nova é creditada mesmo com x-forwarded-for estourado",
    creditado(legitimo), "destino " + legitimo.destino);

  /* ---- 6. sem cabeçalho nenhum, o teto se desliga em vez de barrar ---- */

  dizer("\nsem cabeçalho de origem");
  var semIp = [];
  for (var k = 0; k < TETO + 3; k++) semIp.push(await clicar({ headers: {} }));
  conferir("sem identificar a origem, o teto não se aplica (falha para o lado de creditar)",
    semIp.every(creditado), semIp.filter(function (r) { return !creditado(r); }).length + " saíram crus");

  /* ---- 7. contagem indisponível também falha para o lado de creditar ---- */

  dizer("\nquando a contagem falha");
  var contarOriginal = cofre.contar;
  cofre.contar = function () { return Promise.reject(new Error("redis fora do ar")); };
  var comRedisFora = await clicar({ headers: de("203.0.113.10") });
  cofre.contar = contarOriginal;
  conferir("Redis fora do ar credita em vez de parar de creditar todo mundo",
    creditado(comRedisFora), "destino " + comRedisFora.destino);

  /* ---- 8. a janela expira ---- */

  dizer("\na janela expira");
  process.env.TETO_JANELA_MIN = "0.0167";   /* ≈ 1 s: a régua é o comportamento, não a duração */

  /* A JANELA DE 1 s TAMBÉM É FIXA: o teto conta por `floor(agora / 1000)`.
     Começando numa fase qualquer do segundo, os seis cliques atravessavam a
     virada quando a máquina estava cheia, o contador zerava e o sexto saía
     creditado. Medido em 01/10/2026: 1 reprovação em 4 suítes rodando duas a
     duas, nenhuma com a suíte sozinha. Agora a rodada começa logo depois de
     uma virada, e só vale se os seis cliques couberam no mesmo segundo — senão,
     outro IP e outra tentativa. */
  var JANELA_MS = 1000;
  var indiceDaJanela = function () { return Math.floor(Date.now() / JANELA_MS); };
  var curto = null;
  var barrado = null;
  for (var tentativa = 0; tentativa < 3 && !barrado; tentativa++) {
    curto = "192.0.2." + (30 + tentativa);
    await esperar(JANELA_MS - (Date.now() % JANELA_MS) + 20);
    var inicio = indiceDaJanela();
    for (var n = 0; n < TETO; n++) await clicar({ headers: de(curto) });
    var sexto = await clicar({ headers: de(curto) });
    if (indiceDaJanela() === inicio) barrado = sexto;
  }
  conferir("os seis cliques couberam numa janela de 1 s (em até 3 tentativas)", !!barrado,
    "a máquina está lenta demais para medir a virada de 1 s");
  if (barrado) {
    conferir("estourou dentro da janela curta", cru(barrado), "destino " + barrado.destino);
    await esperar(JANELA_MS - (Date.now() % JANELA_MS) + 50);
    var depois = await clicar({ headers: de(curto) });
    conferir("e volta a creditar na janela seguinte", creditado(depois), "destino " + depois.destino);
  }
  process.env.TETO_JANELA_MIN = "10";   /* devolve a janela longa do topo */

  /* ---- 9. teto mal configurado não vira "teto zero" ---- */

  dizer("\nteto mal configurado");
  process.env.TETO_CLIQUES = "0";
  var comZero = await clicar({ headers: de("192.0.2.40") });
  process.env.TETO_CLIQUES = String(TETO);
  conferir("TETO_CLIQUES=0 cai no padrão em vez de barrar tudo", creditado(comZero),
    "destino " + comZero.destino);

  /* ---- 10. o que já era guardado continua de pé ---- */

  dizer("\no que o teto não podia quebrar");
  var desconhecido = await clicar({ caminho: "/r/naoexiste?u=" + encodeURIComponent(ALVO) });
  conferir("destino desconhecido continua 404", desconhecido.status === 404,
    "status " + desconhecido.status);

  /* E 404 não pode consumir teto: quem varre a URL não pode gastar o teto de
     quem está atrás do mesmo IP. */
  for (var q = 0; q < TETO + 5; q++) {
    await clicar({ caminho: "/r/naoexiste", headers: de("192.0.2.60") });
  }
  var depoisDo404 = await clicar({ headers: de("192.0.2.60") });
  conferir("varrer rota inexistente não gasta o teto do IP", creditado(depoisDo404),
    "destino " + depoisDo404.destino);

  var foraDaLista = await clicar({ alvo: "https://exemplo-que-nao-e-nosso.test/x", headers: de("192.0.2.70") });
  conferir("URL fora da lista de hosts continua indo para a home do destino",
    foraDaLista.status === 302 && (foraDaLista.destino || "").indexOf(Links.HOST_JOOMPRO) === 0,
    "destino " + foraDaLista.destino);
  conferir("e esse clique ainda credita alguém", creditado(foraDaLista) || marcaDe(foraDaLista),
    "destino " + foraDaLista.destino);

  /* ---- 11. quem lê o cabeçalho e quem o escreve falam a mesma língua ---- */

  /* O `conferir-parceria.js` mede a distribuição pedindo o /r/ de verdade
     várias vezes seguidas — do mesmo IP. Se ele não souber reconhecer o teto,
     um dia vai reprovar dizendo "a PARCEIROS não está no servidor" e mandar
     alguém mexer numa variável de produção que está certa. */
  var conferidor = fs.readFileSync(path.join(__dirname, "conferir-parceria.js"), "utf8");
  conferir("o conferir-parceria.js reconhece o X-Rodizio: teto",
    /x-rodizio/i.test(conferidor) && /teto/i.test(conferidor),
    "ele não menciona o cabeçalho — vai diagnosticar teto como PARCEIROS ausente");
}

/* ------------------------------------------------ a volta */

servidor.listen(PORTA, "127.0.0.1", function () {
  PORTA = servidor.address().port;   /* a que o sistema deu, quando era 0 */
  capturar();
  rodar().then(function () {
    devolver();
    servidor.close();
    console.log("");
    if (falhas.length) {
      console.log(falhas.length + " de " + casos + " casos falharam: " + falhas.join(", "));
      console.log("");
      console.log("O teto vive em servidor/lib/teto.js (o projeto Vercel: não acompanha o pacote)");
      console.log("e é consultado na rota do redirect ANTES do proximoParceiro — é essa ordem que");
      console.log("impede o clique barrado de gastar a vez de um parceiro. E o IP vem de");
      console.log("cabeçalho, nunca do socket: na Vercel o socket é o proxy da plataforma.");
      process.exit(1);
    }
    console.log("TUDO VERDE · " + casos + " casos · o teto barra sem roubar vez, sem calar e sem confiar no socket.");
  }).catch(function (e) {
    devolver();
    servidor.close();
    console.error("erro na trava: " + (e && e.stack || e));
    process.exit(1);
  });
});

servidor.on("error", function (e) {
  console.error("o servidor de teste não subiu na porta " + PORTA + ": " + (e && e.message));
  if (PORTA) {
    console.error("Essa porta veio de PORTA_TESTE_TETO e está ocupada. Sem a variável, o sistema");
    console.error("escolhe uma livre: node scripts/testar-teto-por-ip.js");
  }
  process.exit(1);
});
