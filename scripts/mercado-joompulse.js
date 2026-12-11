/* ============================================================
   mercado-joompulse.js — monta pre-analise/mercado-joompulse.json
   SEM gastar token de agente

   Consulta o cubo pela sessão que o próprio IAnalytic gravou em
   scripts/sessao-pulse.json. Não importa logins de outros programas.

   Uso:
       node scripts/mercado-joompulse.js "<palavra-chave>" \
         --contem "eixo flex,chicote" --contem2 "retifica,dremel,micro"

   --contem/--contem2: grupos de filtro do nome do produto (OR dentro
   do grupo, E entre grupos). Sem --contem, usa a palavra-chave inteira.
   Faz as consultas em lote documentadas em docs/regras/pre-analise.md §7
   (produtos+líderes, keywords, ficha da categoria, série mensal,
   flags dos líderes, top vendedores) e grava o contrato completo.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var SAIDA = path.join(RAIZ, "dados", "pre-analise", "mercado-joompulse.json");

/* Apenas a sessão criada pelo IAnalytic participa da conexão. */
var PulseCubo = require("../nucleo/pulse-cubo.js");
function escolherFonte() { return "sessao"; }
async function conectar() {
  if (!PulseCubo.temSessao()) throw new Error("sem scripts/sessao-pulse.json — rode: node scripts/conectar-joompulse.js --login");
}
async function consultarBruto(query) { return PulseCubo.consultar(query); }

async function consultar(query) {
  var j = await consultarBruto(query);
  /* colunar → array de objetos */
  return (j.data || []).map(function (linha) {
    var o = {};
    j.columns.forEach(function (col, i) { o[col] = linha[i]; });
    return o;
  });
}

/* ---------------- montagem do contrato ---------------- */

function normalizar(s) {
  return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

async function main() {
  var argv = process.argv.slice(2);
  var palavraChave = argv[0] && argv[0].indexOf("--") !== 0 ? argv[0] : null;
  if (!palavraChave) {
    console.error("Uso: node scripts/mercado-joompulse.js \"<palavra-chave>\" [--contem a,b] [--contem2 c,d] [--pasta dir]");
    process.exit(1);
  }
  function flag(nome) {
    var i = argv.indexOf(nome);
    return i >= 0 && argv[i + 1] ? argv[i + 1].split(",").map(function (s) { return s.trim(); }).filter(Boolean) : null;
  }
  var contem = flag("--contem") || [palavraChave];
  var contem2 = flag("--contem2");
  var posPasta = argv.indexOf("--pasta");
  var arquivoSaida = posPasta >= 0 && argv[posPasta + 1]
    ? path.resolve(RAIZ, argv[posPasta + 1], "mercado-joompulse.json")
    : SAIDA;

  console.log("consultando a Joom Pulse pela sessão do navegador (scripts/sessao-pulse.json)...");
  await conectar();

  /* 1. produtos + líderes numa consulta só (com id e categoria) */
  var filtros = [
    { member: "MercadoProductsWeekly.productName", operator: "contains", values: contem },
    { member: "MercadoProductsWeekly.listingStatus", operator: "equals", values: ["active"] }
  ];
  if (contem2) filtros.splice(1, 0, { member: "MercadoProductsWeekly.productName", operator: "contains", values: contem2 });
  console.log("1/6 produtos do mercado (top 100)...");
  var linhas = await consultar({
    dimensions: ["MercadoProductsWeekly.id", "MercadoProductsWeekly.productName", "MercadoProductsWeekly.categoryId"],
    measures: ["MercadoProductsWeekly.orderCountMax1m", "MercadoProductsWeekly.priceAmountMax"],
    filters: filtros,
    order: [["MercadoProductsWeekly.orderCountMax1m", "desc"]],
    limit: 100
  });
  if (!linhas.length) { console.error("consulta não devolveu produto nenhum — confira os filtros --contem."); process.exit(1); }

  var produtos = linhas.map(function (l) {
    return { nome: l.productName, vendasMes: l.orderCountMax1m, preco: l.priceAmountMax };
  });
  var lideres = linhas.slice(0, 30).map(function (l) {
    return { id: l.id, nome: l.productName, vendasMes: l.orderCountMax1m };
  });

  /* categoria dominante = moda do categoryId nos 30 primeiros */
  var contagem = {};
  linhas.slice(0, 30).forEach(function (l) { if (l.categoryId) contagem[l.categoryId] = (contagem[l.categoryId] || 0) + 1; });
  var categoriaId = Object.keys(contagem).sort(function (a, b) { return contagem[b] - contagem[a]; })[0] || null;
  console.log("   categoria dominante: " + categoriaId);

  /* 2. keywords da categoria */
  console.log("2/6 keywords da categoria...");
  var kw = categoriaId ? await consultar({
    dimensions: ["MlbCategoryKeywords.keyword", "MlbCategoryKeywords.position"],
    measures: ["MlbCategoryKeywords.numProducts"],
    filters: [{ member: "MlbCategoryKeywords.categoryId", operator: "equals", values: [categoriaId] }],
    order: [["MlbCategoryKeywords.position", "asc"]],
    limit: 60
  }) : [];

  /* 3. ficha da categoria */
  console.log("3/6 ficha da categoria...");
  var ficha = categoriaId ? await consultar({
    dimensions: ["MlbCategoriesMonthly.categoryName", "MlbCategoriesMonthly.opportunityLevel",
      "MlbCategoriesMonthly.monopolisationFilter", "MlbCategoriesMonthly.saturationFilter",
      "MlbCategoriesMonthly.seasonality", "MlbCategoriesMonthly.seasonalityHighMonth"],
    measures: ["MlbCategoriesMonthly.orderCount", "MlbCategoriesMonthly.orderGmv",
      "MlbCategoriesMonthly.averageTicket", "MlbCategoriesMonthly.numSellers",
      "MlbCategoriesMonthly.numProducts", "MlbCategoriesMonthly.monopolisation",
      "MlbCategoriesMonthly.percentFullItems", "MlbCategoriesMonthly.currentTrend12m",
      "MlbCategoriesMonthly.currentTrend24m", "MlbCategoriesMonthly.revenuePerSeller1m"],
    filters: [
      { member: "MlbCategoriesMonthly.categoryId", operator: "equals", values: [categoriaId] },
      { member: "MlbCategoriesMonthly.isCurrent", operator: "equals", values: ["true"] }
    ],
    limit: 1
  }) : [];

  /* 4. série mensal (13 meses mais recentes) */
  console.log("4/6 série mensal...");
  var serie = categoriaId ? await consultar({
    dimensions: ["MlbCategoriesMonthly.date"],
    measures: ["MlbCategoriesMonthly.orderCount"],
    filters: [{ member: "MlbCategoriesMonthly.categoryId", operator: "equals", values: [categoriaId] }],
    order: [["MlbCategoriesMonthly.date", "desc"]],
    limit: 13
  }) : [];

  /* 5. flags dos líderes (raio-X) */
  console.log("5/6 flags dos líderes...");
  var ids = lideres.slice(0, 25).map(function (l) { return l.id; });
  var flags = ids.length ? await consultar({
    dimensions: ["MlbProductsSortedByItemId.id", "MlbProductsSortedByItemId.isFull",
      "MlbProductsSortedByItemId.isFreeShipping", "MlbProductsSortedByItemId.catalogProduct",
      "MlbProductsSortedByItemId.sellerMedal", "MlbProductsSortedByItemId.sellerReputation",
      "MlbProductsSortedByItemId.listingType", "MlbProductsSortedByItemId.brand"],
    measures: ["MlbProductsSortedByItemId.numImages", "MlbProductsSortedByItemId.daysInAd",
      "MlbProductsSortedByItemId.priceAmountHistoricMin", "MlbProductsSortedByItemId.priceAmountHistoricMax",
      "MlbProductsSortedByItemId.numBuyBoxSellers"],
    filters: [{ member: "MlbProductsSortedByItemId.id", operator: "equals", values: ids }],
    limit: 40
  }) : [];

  /* 6. top vendedores da categoria */
  console.log("6/6 top vendedores...");
  var vendedores = categoriaId ? await consultar({
    dimensions: ["MlbShopCategory.shopName", "MlbShopCategory.shopMedal", "MlbShopCategory.shopReputation"],
    measures: ["MlbShopCategory.categoryRevenue1m", "MlbShopCategory.categorySales1m",
      "MlbShopCategory.categoryListingsCount", "MlbShopCategory.shopCancelRate"],
    filters: [{ member: "MlbShopCategory.categoryId", operator: "equals", values: [categoriaId] }],
    order: [["MlbShopCategory.categoryRevenue1m", "desc"]],
    limit: 10
  }) : [];

  /* ---------------- gravação no contrato ---------------- */

  var f = ficha[0] || null;
  var categoria = null;
  if (f) {
    categoria = {
      id: categoriaId,
      nome: f.categoryName,
      oportunidadeJoom: f.opportunityLevel,
      monopolizacao: f.monopolisation != null ? Math.round(f.monopolisation * 10000) / 10000 : null,
      monopolizacaoNivel: f.monopolisationFilter,
      saturacao: f.saturationFilter,
      sazonalidade: f.seasonality,
      mesesAlta: (function () { try { return JSON.parse(f.seasonalityHighMonth || "[]"); } catch (e) { return []; } })(),
      pedidosMes: f.orderCount,
      gmvMes: Math.round(f.orderGmv),
      ticketMedio: Math.round(f.averageTicket * 100) / 100,
      vendedores: f.numSellers,
      produtos: f.numProducts,
      receitaPorVendedorMes: Math.round(f.revenuePerSeller1m * 100) / 100,
      pctAnunciosFull: f.percentFullItems != null ? Math.round(f.percentFullItems * 10000) / 10000 : null,
      tendencia12m: f.currentTrend12m,
      tendencia24m: f.currentTrend24m,
      serieMensal: serie.slice().reverse().map(function (m) {
        return { mes: String(m.date).slice(0, 7), pedidos: m.orderCount };
      })
    };
  }

  var lideresDetalhe = {};
  flags.forEach(function (d) {
    lideresDetalhe[d.id] = {
      full: d.isFull, freteGratis: d.isFreeShipping, catalogo: d.catalogProduct,
      medalha: d.sellerMedal, reputacao: d.sellerReputation, tipoAnuncio: d.listingType,
      marca: d.brand, fotos: d.numImages, diasNoAr: d.daysInAd,
      precoMin: d.priceAmountHistoricMin, precoMax: d.priceAmountHistoricMax,
      vendedoresBuyBox: d.numBuyBoxSellers
    };
  });

  var saida = {
    geradoEm: new Date().toISOString(),
    palavraChave: palavraChave,
    categoriaPrincipal: categoriaId,
    /* a porta que de fato respondeu: até 01/10/2026 esta nota dizia "protocolo
       MCP direto" mesmo quando a consulta tinha ido pela sessão */
    _nota: "Gerado por scripts/mercado-joompulse.js (" +
      "sessão do navegador" +
      " — zero token de agente). vendasMes é ESTIMATIVA Joom Pulse. Contrato: docs/regras/pre-analise.md §7.",
    consultas: [
      "MercadoProductsWeekly: nome contém [" + contem.join("|") + "]" + (contem2 ? " E [" + contem2.join("|") + "]" : "") + ", ativo, top 100 com id e categoria",
      "MlbCategoryKeywords + MlbCategoriesMonthly (ficha e série) da categoria " + categoriaId,
      "MlbProductsSortedByItemId: flags dos " + Object.keys(lideresDetalhe).length + " líderes",
      "MlbShopCategory: top vendedores"
    ],
    categoria: categoria,
    lideres: lideres,
    lideresDetalhe: lideresDetalhe,
    topVendedores: vendedores.map(function (v) {
      return { nome: v.shopName, medalha: v.shopMedal, receitaMes: Math.round(v.categoryRevenue1m),
        vendasMes: v.categorySales1m, anunciosNaCategoria: v.categoryListingsCount, cancelamentoPct: v.shopCancelRate };
    }),
    produtos: produtos,
    keywordsCategoria: (function () {
      var o = {};
      if (categoriaId && kw.length) {
        o[categoriaId] = kw.map(function (k) {
          return { keyword: k.keyword, posicao: k.position, numProducts: k.numProducts };
        });
      }
      return o;
    })()
  };

  fs.mkdirSync(path.dirname(arquivoSaida), { recursive: true });
  fs.writeFileSync(arquivoSaida, JSON.stringify(saida, null, 2));
  console.log("gravado: " + path.relative(RAIZ, arquivoSaida).replace(/\\/g, "/") + " — " + produtos.length + " produtos · " +
    lideres.length + " líderes (" + Object.keys(lideresDetalhe).length + " com flags) · " +
    kw.length + " keywords · categoria " + (categoria ? categoria.nome : "?"));
  console.log("agora: node scripts/pre-analise.js --mercado 10");
}

/* Só roda a rotina completa quando chamado pela linha de comando. Sem esta
   guarda, `require("./mercado-joompulse.js")` disparava a pré-análise inteira
   como efeito colateral do import — quem quisesse só a conexão com o MCP
   acabava rodando uma busca. */
if (require.main === module) {
  main().catch(function (e) {
    console.error("mercado-joompulse falhou: " + (e && e.message ? e.message : e));
    process.exit(1);
  });
}

/* Ponte para o cubo usando somente a sessão do IAnalytic. */
module.exports = { escolherFonte: escolherFonte, conectar: conectar,
  consultar: consultar, consultarBruto: consultarBruto };
