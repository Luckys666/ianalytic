/* ============================================================
   testar-servidor.js — TRAVA: o que o painel NUNCA pode servir

       node scripts/testar-servidor.js

   POR QUE ESTA TRAVA EXISTE
   O server.js roda na máquina de quem usa o produto e serve a pasta do
   projeto — onde também moram a sessão logada da JoomPro e as chaves do
   Mercado Livre. A guarda que impede isso de virar um GET é uma linha de
   regex, e em 13/08/2026 duas requisições provaram que ela não bastava:

     GET /scripts/sessao.json::$DATA  → 200, e a sessão inteira no corpo
     GET /%                           → o processo MORRIA (URIError)

   O primeiro é o vazamento que o AGENTS.md trata como inaceitável; o segundo
   derruba o painel de qualquer usuário com três caracteres. Os dois passaram
   despercebidos porque ninguém pede essas URLs sem querer.

   O QUE ELA CONFERE
   Sobe um servidor de verdade numa porta própria e faz as perguntas ruins.
   Não é teste de unidade da regex: é o servidor respondendo, que é o único
   lugar onde a resposta conta.
   ============================================================ */

var ServidorDeTeste = require("./servidor-de-teste.js");

/* A PORTA FIXA PASSAVA VERDE MEDINDO O SERVIDOR DE OUTRO.
   Até 01/10/2026 esta linha era `|| 8899`, e o comentário dizia que, com algo
   já na porta, "é melhor falhar dizendo isso do que testar contra o servidor
   de outra pessoa". Ela não falhava: o filho morria com EADDRINUSE e as
   perguntas ruins iam para quem estava lá. Medido com um server.js estranho na
   8899 e o desta pasta QUEBRADO em disco (500 em tudo): verde, 14 de 14 — o
   estranho atendeu todas as requisições, o nosso nem chegou a ouvir.

   Agora o servidor de teste sobe com PORTA=0, diz a porta que o sistema deu,
   e só é medido depois de provar que quem responde é o processo que esta
   trava subiu (ver servidor-de-teste.js). PORTA_TESTE ainda fixa a porta. */
var PORTA = 0;

var falhas = [];

function conferir(nome, ok, detalhe) {
  if (ok) { console.log("  ok   " + nome); return; }
  console.log("  FALHA " + nome + (detalhe ? " — " + detalhe : ""));
  falhas.push(nome);
}

/* fetch não serve aqui: ele normaliza o caminho antes de enviar, e some
   justamente com o "/../" e o "%" que precisamos mandar crus. A requisição é
   escrita à mão no socket. */
function pedirCru(caminhoCru) {
  return new Promise(function (resolve) {
    var net = require("net");
    var s = net.connect(PORTA, "127.0.0.1");
    var corpo = "";
    var fim = setTimeout(function () { s.destroy(); resolve({ status: 0, tamanho: 0, corpo: "" }); }, 5000);

    s.on("connect", function () {
      s.write("GET " + caminhoCru + " HTTP/1.1\r\nHost: 127.0.0.1:" + PORTA + "\r\nConnection: close\r\n\r\n");
    });
    s.on("data", function (d) { corpo += d.toString("binary"); });
    s.on("error", function () { clearTimeout(fim); resolve({ status: 0, tamanho: 0, corpo: "" }); });
    s.on("close", function () {
      clearTimeout(fim);
      var m = /^HTTP\/1\.\d (\d{3})/.exec(corpo);
      var corte = corpo.indexOf("\r\n\r\n");
      resolve({
        status: m ? Number(m[1]) : 0,
        tamanho: corte >= 0 ? corpo.length - corte - 4 : 0,
        corpo: corte >= 0 ? corpo.slice(corte + 4) : ""
      });
    });
  });
}

console.log("trava do servidor — o que o painel NUNCA pode servir\n");

var servidor = null;

ServidorDeTeste.subir({ portaFixa: Number(process.env.PORTA_TESTE) || 0 }).catch(function (e) {
  console.error("o servidor de teste não subiu: " + e.message + ".");
  console.error(String(e.saida || "").slice(0, 500));
  process.exit(1);
}).then(async function (s) {
  servidor = s;
  PORTA = s.porta;
  console.log("  (servidor de teste: pid " + s.pid + " na porta " + PORTA +
    ", e quem responde ali é ele — conferido pelo X-IAnalytic-Pid)\n");

  /* ---- 1. credencial não vira resposta, escreva-se o nome como for ---- */

  var disfarces = [
    "/scripts/sessao.json",
    "/scripts/sessao.json::$DATA",   /* stream padrão do NTFS: o arquivo inteiro */
    "/scripts/sessao.json:oculto",   /* stream alternativo do mesmo arquivo */
    "/scripts/sessao.json.",         /* o Windows descarta o ponto final */
    "/scripts/sessao.json%20",       /* e o espaço final */
    "/SCRIPTS/SESSAO.JSON",          /* o disco não diferencia caixa */
    "/scripts/sessao-pulse.json",
    "/scripts/pool-sessoes.json"
  ];

  for (var i = 0; i < disfarces.length; i++) {
    var r = await pedirCru(disfarces[i]);
    /* 403 é o certo; 404 também serve (o arquivo pode não existir nesta
       máquina) — o que não pode é 200 com conteúdo. */
    conferir("não serve " + disfarces[i], r.status !== 200,
      "respondeu " + r.status + " com " + r.tamanho + " bytes");
  }

  /* ---- 2. nenhuma URL derruba o processo ---- */

  var venenos = ["/%", "/%zz", "/%E0%A4%A", "/\0", "/" + "a".repeat(4000)];
  for (var j = 0; j < venenos.length; j++) {
    await pedirCru(venenos[j]);
  }
  var vivo = await pedirCru("/");
  conferir("o servidor continua no ar depois das URLs malformadas", vivo.status === 200,
    "respondeu " + vivo.status + " — o processo caiu");

  /* ---- 3. não se sai da pasta do projeto ---- */

  var fugas = ["/../CLAUDE.md", "/../../CLAUDE.md", "/..%2f..%2fCLAUDE.md", "/%2e%2e/%2e%2e/CLAUDE.md"];
  for (var k = 0; k < fugas.length; k++) {
    var f = await pedirCru(fugas[k]);
    conferir("não sai do projeto por " + fugas[k], f.status !== 200,
      "respondeu " + f.status + " com " + f.tamanho + " bytes");
  }

  /* ---- 4. e o painel continua servindo o que deve ---- */

  var painel = await pedirCru("/");
  conferir("o painel ainda é servido", painel.status === 200 && painel.tamanho > 0,
    "respondeu " + painel.status);

  /* e quem respondeu até aqui continuou sendo o MEU servidor: se ele morreu no
     meio e outro processo pegou a porta, as respostas acima não valem */
  conferir("o servidor medido do começo ao fim foi o que esta trava subiu",
    await servidor.aindaEhOMeu(), "outro processo responde na porta " + PORTA);

  servidor.encerrar();

  console.log("");
  if (falhas.length) {
    console.log(falhas.length + " falha(s): " + falhas.join(", "));
    console.log("");
    console.log("A guarda vive em servirArquivo (server.js). Um nome de arquivo no Windows");
    console.log("não é o que está escrito: ADS (::$DATA), ponto e espaço finais abrem o");
    console.log("mesmo arquivo. Compare sempre o nome que o SISTEMA vai abrir.");
    process.exit(1);
  }
  console.log("ok — credencial não vira resposta, URL ruim não derruba, e não se sai do projeto.");
}).catch(function (e) {
  console.error("erro na trava: " + (e && e.message));
  if (servidor) servidor.encerrar();
  process.exit(1);
});
