/* ============================================================
   vigia-pedido.js — BLOQUEIA até um NOVO pedido chegar do painel.

   O painel grava o pedido em pedidos/ULTIMO.json ao clicar "Procurar
   produto". O agente (Claude) não observa disco sozinho — sem este
   vigia, o pedido fica parado. Rode em BACKGROUND: quando ULTIMO.json
   mudar (novo id), este processo imprime os dados e SAI, e o harness
   re-notifica o agente, que então roda a busca.

       node scripts/vigia-pedido.js      (rode em background)

   Timeout de segurança: VIGIA_TIMEOUT_MIN (default 30) — sai sozinho
   se nada chegar, pra não ficar preso pra sempre. Relance depois.
   ============================================================ */
var fs = require("fs");
var path = require("path");

var ARQ = path.join(__dirname, "..", "dados", "pedidos", "ULTIMO.json");
function ler() {
  try { return JSON.parse(fs.readFileSync(ARQ, "utf8").replace(/^﻿/, "")); }
  catch (e) { return null; }
}

var base = ler();
var baseId = base ? base.id : null;
var TIMEOUT_MIN = parseInt(process.env.VIGIA_TIMEOUT_MIN, 10) || 30;
var t0 = Date.now();

console.log("[vigia-pedido] observando pedidos/ULTIMO.json (base: " + baseId +
  ") · timeout " + TIMEOUT_MIN + " min · aguardando você clicar 'Procurar produto'…");

var timer = setInterval(function () {
  var u = ler();
  if (u && u.id !== baseId) {
    clearInterval(timer);
    var modo = u.palavraChave ? "PALAVRA-CHAVE" : ((u.fotos && u.fotos.length) ? "FOTO" : "?");
    console.log("NOVO_PEDIDO id=" + u.id +
      " · modo=" + modo +
      " · palavraChave=" + JSON.stringify(u.palavraChave || null) +
      " · fotos=" + (u.fotos ? u.fotos.length : 0) +
      " · pasta=" + u.pasta);
    process.exit(0);
  }
  if (Date.now() - t0 > TIMEOUT_MIN * 60000) {
    clearInterval(timer);
    console.log("[vigia-pedido] timeout sem novo pedido — relance o vigia se ainda for testar.");
    process.exit(0);
  }
}, 1000);
