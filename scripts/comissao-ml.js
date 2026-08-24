/* ============================================================
   comissao-ml.js — a comissão REAL de cada anúncio, não uma média

       node scripts/comissao-ml.js

   POR QUE ISTO EXISTE

   `config/custos.json` tem UM percentual de comissão para todos os produtos.
   A comissão do Mercado Livre não é um número só: ela varia por CATEGORIA e
   por TIPO DE ANÚNCIO. Medido em 08/08/2026 na categoria Pingentes (MLB7017),
   para um item de R$ 113,57:

       Premium  (gold_pro)      19%
       Clássico (gold_special)  14%

   Com o padrão de 16,5% do arquivo, o Premium sai com margem inflada e o
   Clássico com margem espremida — nos dois casos o card mostra um número que
   não existe. E o erro é grande: 2,5 pontos de comissão num produto de R$ 100
   são R$ 2,50 por venda.

   A fonte é a API oficial (`/sites/MLB/listing_prices`), que devolve o valor
   que o ML de fato cobra. Sem estimativa e sem tabela nossa para envelhecer.

   O QUE ELE GRAVA
   `dados/fila/comissoes.json` — {id: {pct, categoria, listingType}}. O
   montar-data.js usa a comissão do produto quando ela existe e cai no valor da
   memória de custos quando não, do mesmo jeito que já faz com o peso.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var meli = require("./meli-auth.js");
var pulse = require("./mercado-joompulse.js");

var RAIZ = path.join(__dirname, "..");
var ARQ_MELI = path.join(RAIZ, "dados", "fila", "meli.json");
var SAIDA = path.join(RAIZ, "dados", "fila", "comissoes.json");

function lerJson(p) { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }

(async function () {
  var meliFila;
  try { meliFila = lerJson(ARQ_MELI); }
  catch (e) { console.error("sem dados/fila/meli.json — rode a esteira antes."); process.exit(1); }

  var produtos = (meliFila.produtos || []).filter(function (p) { return p.id && p.menorPreco; });
  if (!produtos.length) { console.error("meli.json sem produtos com preço."); process.exit(1); }

  /* Categoria e tipo de anúncio são os dois eixos que mudam a comissão, e o
     cubo já os tem por anúncio. Mas eles quase não mudam — categoria e tipo de
     um anúncio publicado são estáveis —, então valem cache: assim uma rodada de
     comissão não fica refém do token da JoomPulse, que expira rápido. */
  var ids = produtos.map(function (p) { return p.id; });
  var meta = {};

  try {
    var cache = lerJson(path.join(RAIZ, "dados", "fila", "meta-anuncios.json")).itens || {};
    ids.forEach(function (id) { if (cache[id]) meta[id] = cache[id]; });
    if (Object.keys(meta).length) {
      console.log("categoria e tipo: " + Object.keys(meta).length + " do cache (meta-anuncios.json)");
    }
  } catch (e) { /* sem cache: busca tudo no cubo */ }

  var faltando = ids.filter(function (id) { return !meta[id]; });
  if (faltando.length) {
    console.log("buscando categoria e tipo de " + faltando.length + " itens na JoomPulse…");
    await pulse.conectar();
    for (var i = 0; i < faltando.length; i += 30) {
      var linhas = await pulse.consultar({
        dimensions: ["MlbProductsSortedByItemId.id", "MlbProductsSortedByItemId.categoryId",
                     "MlbProductsSortedByItemId.listingType"],
        filters: [{ member: "MlbProductsSortedByItemId.id", operator: "equals", values: faltando.slice(i, i + 30) }],
        limit: 100
      });
      linhas.forEach(function (l) { meta[l.id] = { categoria: l.categoryId, tipo: l.listingType }; });
    }
  }

  console.log("consultando a comissão real na API do Mercado Livre…");
  var saida = {};
  var semMeta = 0, erros = 0;

  for (var k = 0; k < produtos.length; k++) {
    var p = produtos[k];
    var m = meta[p.id];
    if (!m || !m.categoria) { semMeta++; continue; }

    try {
      var rota = "/sites/MLB/listing_prices?price=" + p.menorPreco +
        "&category_id=" + encodeURIComponent(m.categoria);
      var res = await meli.chamar(rota);
      if (!res.ok) { erros++; continue; }
      var lista = await res.json();
      if (!Array.isArray(lista)) lista = [lista];

      /* Casa pelo tipo do anúncio. Sem tipo conhecido não se escolhe por
         conta própria: pegar o primeiro da lista devolveria Premium para um
         anúncio Clássico e inflaria a comissão em 5 pontos. */
      var alvo = lista.filter(function (x) { return x.listing_type_id === m.tipo; })[0];
      if (!alvo || alvo.sale_fee_amount == null || !(p.menorPreco > 0)) { semMeta++; continue; }

      saida[p.id] = {
        pct: Math.round((alvo.sale_fee_amount / p.menorPreco) * 10000) / 100,
        valor: alvo.sale_fee_amount,
        precoBase: p.menorPreco,
        categoria: m.categoria,
        listingType: m.tipo,
        fonte: "api-mercadolivre"
      };
    } catch (e) { erros++; }
    await new Promise(function (r) { setTimeout(r, 120); });
  }

  fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
  fs.writeFileSync(SAIDA, JSON.stringify({
    _nota: "Comissão REAL por anúncio, da API oficial do Mercado Livre " +
           "(/sites/MLB/listing_prices). Varia por categoria e tipo de anúncio — " +
           "o percentual único de config/custos.json é só o fallback de quem " +
           "não está aqui. `pct` é sale_fee_amount ÷ preço consultado.",
    quando: new Date().toISOString(),
    itens: saida
  }, null, 2), "utf8");

  var pcts = Object.keys(saida).map(function (id) { return saida[id].pct; });
  var min = Math.min.apply(null, pcts), max = Math.max.apply(null, pcts);
  console.log("dados/fila/comissoes.json escrito · " + pcts.length + " anúncio(s) · " +
    "comissão de " + min.toFixed(1) + "% a " + max.toFixed(1) + "%" +
    (semMeta ? " · " + semMeta + " sem categoria/tipo" : "") +
    (erros ? " · " + erros + " erro(s)" : ""));
})().catch(function (e) {
  console.error("comissao-ml falhou: " + (e && e.message ? e.message : e));
  process.exit(1);
});
