/* ============================================================
   testar-teto-das-rotas-ml.js — TRAVA: as rotas que guardam credencial
   também têm teto

       node scripts/testar-teto-das-rotas-ml.js

   POR QUE ESTA TRAVA EXISTE
   Achado em 03/09/2026, auditando o servidor da Vercel: o teto por IP existia,
   estava bem feito, tinha trava própria — e protegia a ÚNICA rota que não
   guarda credencial (`/r/:destino`, o redirect do rodízio).

   As quatro rotas do Mercado Livre não tinham limite nenhum:

     /ml/conectar   grava no Redis a cada chamada (10 min de vida cada)
     /ml/callback   fecha a autorização
     /ml/resultado  entrega o access_token, e é lido a cada 2 s pelo painel
     /ml/renovar    dispara refresh no ML — e o refresh_token é de USO ÚNICO

   Nenhuma delas dava erro: elas atendiam. É o formato clássico dos defeitos
   deste projeto — o programa faz o que pedem, sem ninguém perguntar quantas
   vezes.

   O QUE ELA CONFERE
   Que o teto de cada rota barra com 429 e Retry-After; que cada rota tem o
   SEU balde (um laço no polling não pode consumir o teto de quem está
   conectando a conta); que a recusa acontece ANTES de escrever no cofre; que
   IP diferente tem teto próprio; e que sem cabeçalho de origem o pedido passa
   — mesma política do rodízio, pelo mesmo motivo (um incidente nosso não pode
   virar "ninguém consegue conectar").

   O QUE ELA NÃO PROVA
   O cofre roda em memória aqui (não há Redis no CI), então isto mede a lógica
   num processo só — igual à trava do rodízio, e pelo mesmo motivo.
   ============================================================ */

var fs = require("fs");
var http = require("http");
var path = require("path");
var { URL } = require("url");

var RAIZ = path.join(__dirname, "..");
var DIR = path.join(RAIZ, "servidor", "api", "ml");

if (!fs.existsSync(DIR)) {
  console.log("trava do teto das rotas /ml — não se aplica a esta cópia.");
  console.log("");
  console.log("O servidor de conexão do Mercado Livre é um projeto Vercel separado, que");
  console.log("não acompanha o pacote: ele roda no nosso domínio, não na sua máquina.");
  process.exit(0);
}

/* ------------------------------------------------ ambiente do teste */

/* O conectar valida o ambiente antes de redirecionar; sem isto ele responde
   500 e o teste mediria a validação, não o teto. */
process.env.ML_CLIENT_ID = "0000000000000000";
process.env.ML_CLIENT_SECRET = "segredo-de-teste";
process.env.BASE_PUBLICA = "https://exemplo.invalido";

/* Tetos pequenos e janela curta: o teste mede o COMPORTAMENTO, não o número.
   Os números de produção ficam no lib/teto.js do servidor (projeto Vercel
   separado, que não acompanha o pacote), cada um com o motivo. */
var TETO_CONECTAR = 3;
var TETO_RESULTADO = 5;
process.env.TETO_ML_CONECTAR = String(TETO_CONECTAR);
process.env.TETO_ML_RESULTADO = String(TETO_RESULTADO);

/* A JANELA É LONGA DE PROPÓSITO, e isto custou uma reprovação intermitente.

   A primeira versão usava 1 minuto, achando que "curto é melhor para o teste".
   A contagem é por janela FIXA: a chave carrega `floor(agora / janela)`. Se a
   virada do minuto cai no meio das quatro chamadas, o contador zera e a quarta
   passa — 302 onde o teste espera 429. Isolada a trava passava sempre; dentro
   da suíte, que leva uns 35 s, ela reprovou uma vez em duas.

   Uma trava que reprova sozinha de vez em quando é pior que trava nenhuma:
   ela ensina o time a rodar de novo até passar. Dez minutos é mais tempo do
   que qualquer suíte leva, então nenhuma virada acontece durante o teste — e
   a virada, que também precisa ser provada, é medida abaixo sem relógio, com
   o `agoraMs` que o próprio avaliarRota aceita. */
process.env.TETO_ML_JANELA_MIN = "10";

var cofre = require(path.join(RAIZ, "servidor", "lib", "cofre.js"));
var handlers = {
  conectar: require(path.join(DIR, "conectar.js")),
  resultado: require(path.join(DIR, "resultado.js"))
};

var falhas = [];
var casos = 0;
var dizer = console.log.bind(console);

function conferir(nome, ok, detalhe) {
  casos++;
  if (ok) { dizer("  ok   " + nome); return; }
  dizer("  FALHA " + nome + (detalhe ? " — " + detalhe : ""));
  falhas.push(nome);
}

/* ------------------------------------------------ o servidor de teste

   O mesmo adaptador da trava do rodízio, e pelo mesmo motivo: a Vercel dá ao
   handler `req.query`, `res.status()`, `res.send()` e `res.json()`. Nada além
   disso — o resto seria medir o adaptador. */
function adaptar(req, res) {
  var u = new URL(req.url, "http://127.0.0.1");
  req.query = {};
  u.searchParams.forEach(function (v, k) { req.query[k] = v; });
  res.status = function (c) { res.statusCode = c; return res; };
  res.send = function (corpo) { res.end(String(corpo === undefined ? "" : corpo)); };
  res.json = function (o) {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(o));
  };
}

var registro = [];
var logOriginal = console.log, warnOriginal = console.warn, errOriginal = console.error;
function capturar() {
  console.log = function () { registro.push(Array.prototype.join.call(arguments, " ")); };
  console.warn = console.log;
  console.error = console.log;
}
function devolver() { console.log = logOriginal; console.warn = warnOriginal; console.error = errOriginal; }

var servidor = http.createServer(function (req, res) {
  adaptar(req, res);
  var qual = /^\/ml\/([a-z]+)/.exec(new URL(req.url, "http://127.0.0.1").pathname);
  var h = qual && handlers[qual[1]];
  if (!h) { res.writeHead(404); res.end("sem handler"); return; }
  Promise.resolve()
    .then(function () { return h(req, res); })
    .catch(function (e) {
      registro.push("ERRO NO HANDLER: " + (e && e.stack || e));
      if (!res.headersSent) res.writeHead(500);
      res.end("erro");
    });
});

/* Era `|| 8909` até 01/10/2026 — a mesma colisão da trava irmã do rodízio
   quando duas suítes rodam juntas. O servidor vive neste processo: pedir a
   porta ao sistema basta. PORTA_TESTE_TETO_ML ainda fixa a porta. */
var PORTA = Number(process.env.PORTA_TESTE_TETO_ML) || 0;

function chamar(caminho, ip) {
  return new Promise(function (resolve, reject) {
    var pedido = http.request({
      host: "127.0.0.1", port: PORTA, path: caminho, method: "GET",
      headers: ip ? { "x-vercel-forwarded-for": ip } : {}
    }, function (res) {
      var corpo = "";
      res.on("data", function (d) { corpo += d; });
      res.on("end", function () {
        resolve({
          status: res.statusCode,
          retryAfter: res.headers["retry-after"] || null,
          tipo: res.headers["content-type"] || "",
          corpo: corpo
        });
      });
    });
    pedido.on("error", reject);
    pedido.end();
  });
}

/* Um pareamento no formato que as rotas aceitam (base64url, 32+). */
function pareamento(n) {
  return ("teste" + n).padEnd(32, "x");
}

(async function () {
  /* Porta ocupada (só acontece com a porta fixada à mão) vira uma frase, não
     uma pilha do Node. */
  try {
    await new Promise(function (r, falhou) {
      servidor.once("error", falhou);
      servidor.listen(PORTA, "127.0.0.1", r);
    });
  } catch (e) {
    console.error("o servidor de teste não subiu na porta " + PORTA + ": " + e.message);
    console.error("Essa porta veio de PORTA_TESTE_TETO_ML. Sem a variável, o sistema escolhe uma livre.");
    process.exit(1);
  }
  PORTA = servidor.address().port;   /* a que o sistema deu, quando era 0 */
  capturar();

  try {
    /* ---- 1. /ml/conectar barra depois do teto ---- */
    var respostas = [];
    for (var i = 0; i < TETO_CONECTAR + 1; i++) {
      respostas.push(await chamar("/ml/conectar?pareamento=" + pareamento(i), "203.0.113.7"));
    }
    var dentro = respostas.slice(0, TETO_CONECTAR);
    var estourou = respostas[TETO_CONECTAR];

    devolver();
    dizer("teto das rotas /ml — as que guardam credencial\n");
    dizer("/ml/conectar (teto " + TETO_CONECTAR + ")");
    capturar();

    conferir("os " + TETO_CONECTAR + " primeiros seguem para a autorização do ML",
      dentro.every(function (r) { return r.status === 302; }),
      "vieram " + dentro.map(function (r) { return r.status; }).join(", "));
    conferir("o " + (TETO_CONECTAR + 1) + "º leva 429", estourou.status === 429,
      "veio " + estourou.status);
    conferir("com Retry-After dizendo quanto esperar",
      Number(estourou.retryAfter) > 0, "veio " + estourou.retryAfter);
    conferir("e em TEXTO, não em JSON — quem abre isto é o navegador de uma pessoa",
      estourou.tipo.indexOf("json") < 0 && /muitos pedidos/i.test(estourou.corpo),
      "tipo " + estourou.tipo + ", corpo " + JSON.stringify(estourou.corpo.slice(0, 60)));

    /* ---- 2. a recusa vem ANTES de escrever no cofre ----
       O motivo de o teto existir nesta rota é o cofre: cada chamada grava uma
       entrada de 10 minutos. Se ele barrasse DEPOIS da escrita, protegeria a
       resposta e não o armazenamento, que é o que custa. */
    var gravado = await cofre.ler("pareamento", pareamento(TETO_CONECTAR));
    conferir("o pedido barrado não gravou pareamento nenhum no cofre",
      !gravado, "cofre devolveu " + JSON.stringify(gravado));

    /* ---- 3. balde por rota ---- */
    devolver(); dizer(""); dizer("baldes separados"); capturar();

    var polling = await chamar("/ml/resultado?pareamento=" + pareamento(99), "203.0.113.7");
    conferir("com o /ml/conectar estourado, o /ml/resultado do MESMO IP passa",
      polling.status === 202, "veio " + polling.status);

    /* ---- 4. e o resultado tem o teto DELE ---- */
    var ultima;
    for (var j = 0; j < TETO_RESULTADO + 1; j++) {
      ultima = await chamar("/ml/resultado?pareamento=" + pareamento(100 + j), "203.0.113.7");
    }
    conferir("o /ml/resultado barra no teto dele", ultima.status === 429,
      "veio " + ultima.status);
    conferir("e ali a resposta é JSON — quem chama é o painel, não uma pessoa",
      ultima.tipo.indexOf("json") >= 0, "tipo " + ultima.tipo);

    /* ---- 5. outro IP começa do zero ---- */
    devolver(); dizer(""); dizer("a origem é por endereço, e sem endereço não há teto"); capturar();

    var outro = await chamar("/ml/conectar?pareamento=" + pareamento(200), "198.51.100.4");
    conferir("outro IP tem o teto dele", outro.status === 302, "veio " + outro.status);

    /* ---- 6. sem cabeçalho de origem, passa ----
       Mesma política do rodízio: em produção a Vercel sempre põe o cabeçalho;
       quem não o tem é a máquina de quem desenvolve, e travar ali seria travar
       quem está testando. */
    var semIp = await chamar("/ml/conectar?pareamento=" + pareamento(300), null);
    conferir("sem cabeçalho de origem o pedido passa", semIp.status === 302,
      "veio " + semIp.status);

    /* ---- 7. o barrado deixa rastro ---- */
    conferir("o teto escreve no log quando barra",
      registro.some(function (l) { return /\[teto\/conectar\]/.test(l); }),
      "linhas: " + registro.length);
    conferir("sem escrever o endereço de quem chamou",
      !registro.some(function (l) { return l.indexOf("203.0.113.7") >= 0; }));

    /* ---- 8. a janela vira, e o contador começa de novo ----
       Sem relógio: o `avaliarRota` aceita o instante como argumento justamente
       para isto. Testar a virada esperando o minuto passar é o que torna uma
       trava intermitente — foi o que aconteceu com a primeira versão desta. */
    devolver(); dizer(""); dizer("a janela vira sozinha"); capturar();

    var teto = require(path.join(RAIZ, "servidor", "lib", "teto.js"));
    var reqFalso = { headers: { "x-vercel-forwarded-for": "192.0.2.55" } };
    var t0 = Date.now();
    var ultimoNaJanela;
    for (var k = 0; k < TETO_CONECTAR + 1; k++) {
      ultimoNaJanela = await teto.avaliarRota("conectar", reqFalso, t0);
    }
    conferir("dentro da mesma janela, estoura", ultimoNaJanela.passa === false,
      JSON.stringify(ultimoNaJanela));

    /* dez minutos e um segundo à frente: outra janela, contador zerado */
    var depois = await teto.avaliarRota("conectar", reqFalso, t0 + (10 * 60 + 1) * 1000);
    conferir("na janela seguinte, o mesmo IP começa do zero", depois.passa === true,
      JSON.stringify(depois));

  } finally {
    devolver();
    servidor.close();
  }

  dizer("");
  if (falhas.length) {
    console.error(falhas.length + " de " + casos + " casos falharam.");
    console.error("Rota que guarda credencial sem teto atende para sempre, sem erro nenhum.");
    process.exit(1);
  }
  dizer("TUDO VERDE · " + casos + " casos · as rotas de credencial também têm teto.");
  process.exit(0);
})();
