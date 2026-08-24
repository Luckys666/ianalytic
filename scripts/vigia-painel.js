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
   de outra sessão — ele NÃO sobe outro, só vigia. Ver CLAUDE.md,
   "Várias sessões de agente na MESMA máquina".
   ============================================================ */

var http = require("http");
var path = require("path");
var { spawn } = require("child_process");

var RAIZ = path.join(__dirname, "..");
var PORTA = parseInt(process.env.PORT, 10) || 8777;
var INTERVALO = parseInt(process.env.VIGIA_INTERVALO, 10) || 5000;

var filho = null;
var quedas = 0;
var encerrando = false;

function log(m) {
  console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m);
}

/* responde? — timeout curto: painel travado conta como caído */
function noAr() {
  return new Promise(function (ok) {
    var req = http.get({ host: "127.0.0.1", port: PORTA, path: "/", timeout: 2500 },
      function (res) { res.resume(); ok(res.statusCode > 0); });
    req.on("error", function () { ok(false); });
    req.on("timeout", function () { req.destroy(); ok(false); });
  });
}

function subir() {
  filho = spawn(process.execPath, [path.join(RAIZ, "server.js")], {
    cwd: RAIZ,
    stdio: ["ignore", "inherit", "inherit"]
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
  var vivo = await noAr();

  if (vivo) {
    if (!filho) {
      /* no ar mas não foi este vigia que subiu: é de outra sessão.
         Não mexer — a porta tem um dono só. */
      log("painel de OUTRA sessão respondendo na " + PORTA + " · só vigiando");
    }
    return;
  }

  quedas++;
  log("painel fora do ar (queda " + quedas + ") · subindo…");
  subir();

  /* dar tempo de abrir a porta antes do próximo teste */
  await new Promise(function (r) { setTimeout(r, 1500); });
  if (await noAr()) log("de volta em http://localhost:" + PORTA);
  else log("ainda não respondeu — tentando no próximo ciclo");
}

(async function () {
  log("vigia na porta " + PORTA + " · checando a cada " + (INTERVALO / 1000) + " s");

  if (await noAr()) {
    log("já havia painel no ar — não subi outro, só vigiando");
  } else {
    log("nada na porta · subindo o painel");
    subir();
    await new Promise(function (r) { setTimeout(r, 1500); });
    if (await noAr()) log("no ar em http://localhost:" + PORTA);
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
