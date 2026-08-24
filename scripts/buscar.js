/* ============================================================
   buscar.js — a busca INTEIRA a partir de uma palavra-chave

       node scripts/buscar.js "berloque de aviao"
       node scripts/buscar.js                  # usa o pedido do painel
       node scripts/buscar.js "..." --so-fila  # para antes da esteira
       node scripts/buscar.js "..." --limite 40

   POR QUE ESTE SCRIPT EXISTE
   O lado da VENDA era o único passo da esteira que dependia de um agente:
   alguém tinha de consultar o MCP da JoomPulse, ler o retorno e transcrever
   fila/meli-bruto.json à mão. Custava 10-15k tokens por busca, variava a cada
   execução e — pior — quando ninguém fazia esse passo, a esteira rodava
   feliz em cima da fila ANTERIOR. Foi o que aconteceu em 11/08/2026: o painel
   publicou 24 produtos de "semi joias" sob um pedido de "berloque de avião",
   sem nenhum erro aparecer.

   Agora é script: consulta o cubo, escreve o bruto no formato que o
   montar-meli-do-mcp.js valida, monta a fila e chama a esteira. Zero decisão
   de modelo neste caminho — o julgamento fica onde ele é insubstituível, que é
   a conferência de identidade das FOTOS, lá na frente.

   O TERMO VIRA FILTRO, e o filtro é literal: cada palavra do termo tem de
   aparecer no nome do anúncio (E entre palavras). "berloque de aviao" exige
   "berloque" E "aviao" — as palavras de ligação saem, e o acento é resolvido
   pedindo as duas formas ao cubo, porque o filtro do lado dele não normaliza.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var { execFileSync } = require("child_process");

var RAIZ = path.join(__dirname, "..");
var Pulse = require("./mercado-joompulse.js");
var Pedido = require("../nucleo/pedido.js");
var Demanda = require("./demanda-ml.js");

var argv = process.argv.slice(2);
function flag(nome) { return argv.indexOf(nome) >= 0; }
function valor(nome, padrao) {
  var i = argv.indexOf(nome);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : padrao;
}

var SO_FILA = flag("--so-fila");
var LIMITE = parseInt(valor("--limite", "60"), 10);
var termoArg = argv.filter(function (a, i) {
  if (a.indexOf("--") === 0) return false;
  if (i > 0 && argv[i - 1] === "--limite") return false;
  return true;
}).join(" ").trim();

function log(m) { console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m); }

function lerJson(p) { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }

/* Sem termo no argumento, vale o que o painel gravou — assim o mesmo script
   serve para o operador no terminal e para o pedido vindo da tela. */
function termoDoPedido() {
  var u = Pedido.ultimo();
  return u ? (u.palavraChave || "").trim() : "";
}

/* O termo virando filtro mora em `nucleo/termo.js`: o `modelos.js` faz a mesma
   pergunta ao mesmo cubo, e duas cópias da variação de acento divergem no
   primeiro dia em que alguém corrige uma e esquece a outra. */
var Termo = require("../nucleo/termo.js");
var palavrasDo = Termo.palavrasDo;
var variantes = Termo.variantes;

(async function () {
  var termo = termoArg || termoDoPedido();
  if (!termo) {
    console.error("uso: node scripts/buscar.js \"<palavra-chave>\"");
    console.error("     (ou faça o pedido no painel primeiro — o script lê o ULTIMO.json)");
    process.exit(1);
  }

  var palavras = palavrasDo(termo);
  if (!palavras.length) {
    console.error("o termo \"" + termo + "\" não tem nenhuma palavra útil para filtrar.");
    process.exit(1);
  }

  log("termo: \"" + termo + "\"  ·  filtro: " + palavras.join(" E "));

  var query = {
    dimensions: [
      "MercadoProductsWeekly.id",
      "MercadoProductsWeekly.productName",
      "MercadoProductsWeekly.productImage",
      "MercadoProductsWeekly.merchantName",
      "MercadoProductsWeekly.merchantCategoryL1",
      "MercadoProductsWeekly.merchantCategoryL2"
    ],
    measures: [
      "MercadoProductsWeekly.priceAmount",
      "MercadoProductsWeekly.priceAmountHistoricMin",
      "MercadoProductsWeekly.orderCount1m",
      "MercadoProductsWeekly.reviewsCount",
      "MercadoProductsWeekly.reviewsRating"
    ],
    filters: palavras.map(function (p) {
      return { member: "MercadoProductsWeekly.productName", operator: "contains", values: variantes(p) };
    }),
    order: [["MercadoProductsWeekly.orderCount1m", "desc"]],
    limit: LIMITE
  };

  log("consultando o cubo do Mercado Livre…");
  await Pulse.conectar();
  var bruto = await Pulse.consultarBruto(query);

  var linhas = (bruto.data || []).length;
  if (!linhas) {
    console.error("");
    console.error("Nenhum anúncio com todas as palavras: " + palavras.join(" E "));
    console.error("Tente um termo mais curto — cada palavra a mais estreita o filtro.");
    process.exit(2);
  }
  log(linhas + " anúncios encontrados");

  /* O PEDIDO É A ETIQUETA DA BUSCA, e ela precisa existir ANTES da fila.
     O montar-meli-do-mcp.js carimba a fila com o `ULTIMO.json`, e daí a
     palavra-chave viaja para o data.js, para o relatório e para a base, que é
     append-only. Quando este script só LIA o pedido, buscar pelo terminal
     gravava tudo sob a palavra da busca anterior: em 12/08/2026, 60 produtos
     de "berloque de aviao" saíram etiquetados como "escapulario", e o
     conferir-tema.js ainda por cima peneirou pela palavra errada.
     Abrir aqui, e não no fim: quem lê o pedido é o próximo passo. */
  var abertura = Pedido.paraTermo(termo);
  log(abertura.novo
    ? "pedido " + abertura.pedido.id + " aberto para \"" + termo + "\""
    : "pedido " + abertura.pedido.id + " reaproveitado (mesma palavra)");

  var destino = path.join(RAIZ, "dados", "fila");
  fs.mkdirSync(destino, { recursive: true });
  var arqBruto = path.join(destino, "meli-bruto-consulta.json");
  fs.writeFileSync(arqBruto, JSON.stringify(bruto, null, 2), "utf8");

  /* O montar-meli-do-mcp.js é quem carimba a fila com o pedido ATUAL e agrupa
     por productImage (mesma imagem = mesmo produto, vendedores diferentes).
     Chamamos ele em vez de repetir a regra aqui — duas cópias divergem. */
  log("montando a fila (agrupando por imagem)…");
  execFileSync(process.execPath,
    [path.join(__dirname, "montar-meli-do-mcp.js"), arqBruto], { stdio: "inherit" });

  if (SO_FILA) {
    log("fila montada · --so-fila: parei antes da esteira.");
    return;
  }

  /* ── DEMANDA DO MERCADO LIVRE ──
     A lista (comissão real → avaliações → visitas), a ordem e o porquê de cada
     uma moram em `scripts/demanda-ml.js`. Estavam aqui dentro até 20/08/2026,
     quando o `modo-foto.js` deixou de imprimir "rode visitas.js & avaliacoes.js
     em paralelo" e passou a rodar tudo sozinho: nesse dia a escolha era ter uma
     segunda cópia da lista ou uma casa só para ela. Cópia já divergiu neste
     projeto (a variação de acento do termo, o `catPath` dos dois montadores). */
  Demanda.medir(log);

  log("chamando a esteira…");
  execFileSync(process.execPath, [path.join(__dirname, "esteira.js")], { stdio: "inherit" });
})().catch(function (e) {
  console.error("ERRO: " + (e && e.message ? e.message : e));
  process.exit(1);
});
