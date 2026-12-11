/* ============================================================
   vigia-painel.js — mantém o painel no ar

   O server.js cai sozinho de vez em quando (processo morto,
   terminal fechado, exceção não tratada) e a pessoa só descobre
   ao abrir o localhost e ver conexão recusada. Aconteceu duas
   vezes em 19/07/2026.

       node scripts/vigia-painel.js

   Confere a cada 5 s. Se não responder, sobe de novo e avisa.
   Ctrl+C encerra o vigia E o painel.

   RESPEITA A REGRA DO "UM DONO SÓ": antes de subir qualquer
   coisa ele testa a porta. Se já houver painel no ar — inclusive
   de outra sessão — ele NÃO sobe outro, só vigia.

   E PERGUNTA DE QUEM É (01/10/2026). Antes, qualquer resposta na
   porta contava como "painel no ar", e este vigia dizia "só
   vigiando" com o painel de OUTRA pasta na porta — vigiava o que
   não era dele. Agora a pergunta é a de nucleo/painel-na-porta.js,
   a mesma do abrir-painel.js e do subir-painel.js: só o painel
   DESTA pasta conta como vivo; porta de outra pasta ou de outro
   programa não é derrubada nem disputada — ele espera ficar livre.

   A porta vem de PORTA, como no server.js que ele sobe. Até
   01/10 vinha de PORT: com PORTA=8891 ele vigiava a 8777 e o
   painel que subia ia para a 8891. PORT ainda vale, por
   compatibilidade, quando PORTA não estiver definida.
   ============================================================ */

var path = require("path");
var { spawn } = require("child_process");
var PainelNaPorta = require("../nucleo/painel-na-porta.js");

var RAIZ = path.join(__dirname, "..");
var PORTA = parseInt(process.env.PORTA || process.env.PORT, 10) || 8777;
var INTERVALO = parseInt(process.env.VIGIA_INTERVALO, 10) || 5000;

var filho = null;
var quedas = 0;
var encerrando = false;

function log(m) {
  console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m);
}

/* quem está na porta — timeout curto: painel travado ("mudo") conta como caído */
function quem() {
  return new Promise(function (ok) {
    PainelNaPorta.quemAtende({ porta: PORTA, raiz: RAIZ, timeoutMs: 2500 }, ok);
  });
}

/* "outra-pasta" e "alheio": a porta tem dono, e não é este painel */
function deOutro(q) { return q === "outra-pasta" || q === "alheio"; }

function frase(q) {
  return q === "outra-pasta"
    ? "a " + PORTA + " é do painel de OUTRA pasta · não subo outro por cima; espero ela ficar livre"
    : "a " + PORTA + " é de outro programa, que não é o painel · não subo nada; espero ela ficar livre";
}

var ultimoDeOutro = null;

function subir() {
  filho = spawn(process.execPath, [path.join(RAIZ, "server.js")], {
    cwd: RAIZ,
    stdio: ["ignore", "inherit", "inherit"],
    env: Object.assign({}, process.env, { PORTA: String(PORTA) })
  });

  filho.on("exit", function (cod, sinal) {
    if (encerrando) return;
    /* só reporta: quem religa é o laço, depois de confirmar que a
       porta está mesmo livre — evita subir dois se o processo morreu
       mas a porta ainda está presa */
    log("painel saiu (código " + cod + (sinal ? ", sinal " + sinal : "") + ")");
    filho = null;
  });
}

async function ciclo() {
  var q = await quem();

  if (q === "nosso") {
    ultimoDeOutro = null;
    if (!filho) {
      /* no ar mas não foi este vigia que subiu: é o painel desta pasta,
         subido por outra sessão. Não mexer — a porta tem um dono só. */
      log("painel desta pasta, de OUTRA sessão, respondendo na " + PORTA + " · só vigiando");
    }
    return;
  }

  /* a porta tem dono e não é este painel: avisa uma vez por mudança, sem
     repetir a cada ciclo, e não disputa */
  if (deOutro(q)) {
    if (ultimoDeOutro !== q) log(frase(q));
    ultimoDeOutro = q;
    return;
  }
  ultimoDeOutro = null;

  quedas++;
  log("painel fora do ar (queda " + quedas + ") · subindo…");
  subir();

  /* dar tempo de abrir a porta antes do próximo teste */
  await new Promise(function (r) { setTimeout(r, 1500); });
  if ((await quem()) === "nosso") log("de volta em http://localhost:" + PORTA);
  else log("ainda não respondeu — tentando no próximo ciclo");
}

(async function () {
  log("vigia na porta " + PORTA + " · checando a cada " + (INTERVALO / 1000) + " s");

  var q = await quem();
  if (q === "nosso") {
    log("já havia o painel desta pasta no ar — não subi outro, só vigiando");
  } else if (deOutro(q)) {
    log(frase(q));
    ultimoDeOutro = q;
  } else {
    log("nada na porta · subindo o painel");
    subir();
    await new Promise(function (r) { setTimeout(r, 1500); });
    if ((await quem()) === "nosso") log("no ar em http://localhost:" + PORTA);
  }

  setInterval(function () { ciclo().catch(function (e) { log("erro no ciclo: " + e.message); }); },
    INTERVALO);
})();

["SIGINT", "SIGTERM"].forEach(function (s) {
  process.on(s, function () {
    encerrando = true;
    log("encerrando vigia e painel · " + quedas + " queda(s) recuperada(s)");
    if (filho) { try { filho.kill(); } catch (e) {} }
    process.exit(0);
  });
});
