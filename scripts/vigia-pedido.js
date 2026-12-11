/* ============================================================
   vigia-pedido.js — BLOQUEIA até um NOVO pedido chegar do painel, e avisa.

   O QUE ELE FOI, E O QUE NÃO É MAIS
   Nasceu quando um agente fazia a busca: o painel gravava o pedido e parava,
   e este processo, em background, imprimia o pedido novo e saía para o
   harness re-notificar o agente. Não é mais assim. Desde 27/08/2026 o clique
   em "Procurar produto" grava o pedido E pede a tarefa da lista fechada
   (nucleo/tarefas.js); quem a executa é o scripts/vigia.js, que sobe junto
   com o painel, e a busca é o `node scripts/buscar.js` (ou o
   `scripts/modo-foto.js`, sem termo), sem modelo no caminho. Nenhum script,
   rota ou atalho sobe este arquivo (conferido em 01/10/2026).

   O que ele ainda faz, igual: observa dados/pedidos/ULTIMO.json, imprime a
   linha NOVO_PEDIDO quando o id muda, e sai. Não dispara nada.

       node scripts/vigia-pedido.js

   Timeout de segurança: VIGIA_TIMEOUT_MIN (default 30) — sai sozinho
   se nada chegar, pra não ficar preso pra sempre.
   ============================================================ */
var fs = require("fs");
var path = require("path");

var ARQ = path.join(require("../nucleo/pedido.js").PASTA, "ULTIMO.json");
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
