/* ============================================================
   avaliacoes.js — avaliações dos anúncios no Mercado Livre

   Avaliação é compra confirmada que virou opinião — o contraponto
   perfeito para as visitas (interesse). Para cada anúncio alvo e
   referência confirmada, consulta a API oficial:

     GET /reviews/item/{id}?limit=50&offset=N

   A resposta traz média e distribuição por estrelas do TOTAL de
   avaliações, e as avaliações em si (com data) paginadas — a API
   limita as pagináveis (total_pageable < total nos anúncios
   grandes), então a série mensal é honesta mas parcial; a nota em
   fila/avaliacoes.json registra os dois números.

   Autenticação: scripts/meli-auth.js (tokens da integração MCP).

   Saída: fila/avaliacoes.json — montar-data.js injeta no data.js.

       node scripts/avaliacoes.js
   ============================================================ */

var fs = require("fs");
var path = require("path");
var meli = require("./meli-auth");

var RAIZ = path.join(__dirname, "..");
var POR_PAGINA = 50;
var TETO_PAGINAS = 12; /* 600 avaliações por anúncio já desenham a série */
var PAUSA_MS = 200;

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

function marcarEtapa(chave, detalhe) {
  try {
    require("child_process").execFileSync(process.execPath,
      [path.join(__dirname, "etapa.js"), chave, detalhe], { stdio: "ignore" });
  } catch (e) { /* progresso é cosmético: nunca derruba a esteira */ }
}

async function coletarAnuncio(id) {
  var porMes = {};
  var paginadas = 0;
  var media = null;
  var total = null;
  var estrelas = null;

  for (var pagina = 0; pagina < TETO_PAGINAS; pagina++) {
    var res = await meli.chamar("/reviews/item/" + id +
      "?limit=" + POR_PAGINA + "&offset=" + (pagina * POR_PAGINA));
    if (!res.ok) {
      if (pagina === 0) throw new Error("HTTP " + res.status + " nas avaliações");
      break; /* páginas seguintes falhando não invalidam o que já veio */
    }
    var corpo = await res.json();

    if (pagina === 0) {
      media = corpo.rating_average != null ? corpo.rating_average : null;
      total = (corpo.paging && corpo.paging.total) || 0;
      var rl = corpo.rating_levels || {};
      estrelas = [rl.one_star || 0, rl.two_star || 0, rl.three_star || 0,
        rl.four_star || 0, rl.five_star || 0];
    }

    var lote = corpo.reviews || [];
    lote.forEach(function (r) {
      var mes = String(r.date_created || "").slice(0, 7); /* AAAA-MM */
      if (!mes) return;
      porMes[mes] = (porMes[mes] || 0) + 1;
      paginadas++;
    });

    var teto = (corpo.paging && corpo.paging.total_pageable) || total || 0;
    if (lote.length < POR_PAGINA || (pagina + 1) * POR_PAGINA >= teto) break;
    await meli.dormir(PAUSA_MS);
  }

  return { media: media, total: total, paginadas: paginadas,
    estrelas: estrelas, porMes: porMes };
}

async function main() {
  /* mesma regra do visitas.js: recurso opcional que falta não é erro */
  if (!meli.disponivel()) {
    console.log("conta do Mercado Livre não conectada — pulando as avaliações.");
    console.log("  Para ligar: node scripts/conectar-ml.js");
    return;
  }

  var meliFila = lerJson(path.join(RAIZ, "dados", "fila", "meli.json"));
  var refs = {};
  try { refs = lerJson(path.join(RAIZ, "dados", "fila", "referencias.json")); }
  catch (e) { /* sem referências: mede só os anúncios alvo */ }

  var ids = [];
  meliFila.produtos.forEach(function (p) {
    if (ids.indexOf(p.id) === -1) ids.push(p.id);
  });
  Object.keys(refs).forEach(function (k) {
    if (k.charAt(0) === "_") return;
    (refs[k] || []).forEach(function (r) {
      if (r.id && ids.indexOf(r.id) === -1) ids.push(r.id);
    });
  });

  console.log("avaliações de " + ids.length + " anúncios …");

  var itens = {};
  var erros = {};
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i];
    try {
      var a = await coletarAnuncio(id);
      itens[id] = a;
      console.log("  ✓ " + id + " — " + a.total + " avaliações · média " +
        (a.media != null ? a.media : "—") + " · " + a.paginadas + " com data");
    } catch (e) {
      erros[id] = e.message;
      console.log("  ✗ " + id + " — " + e.message);
    }
    await meli.dormir(PAUSA_MS);
  }

  var saida = {
    pedido: meliFila.pedido,
    geradoEm: new Date().toISOString(),
    _nota: "media/total/estrelas cobrem TODAS as avaliações do anúncio; porMes " +
      "só as pagináveis pela API (paginadas ≤ total) — a série mensal é honesta " +
      "mas parcial nos anúncios com muitas avaliações antigas.",
    itens: itens,
    erros: erros
  };
  fs.writeFileSync(path.join(RAIZ, "dados", "fila", "avaliacoes.json"),
    JSON.stringify(saida, null, 2), "utf8");

  var ok = Object.keys(itens).length;
  marcarEtapa("venda", "avaliações de " + ok + " anúncios coletadas na API do MeLi");
  console.log("dados/fila/avaliacoes.json escrito · " + ok + " anúncios · " +
    Object.keys(erros).length + " erros");
}

main().catch(function (e) {
  console.error("avaliacoes.js falhou: " + e.message);
  process.exit(1);
});
