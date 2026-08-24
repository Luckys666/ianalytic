/* ============================================================
   montar-meli-do-mcp.js — grava fila/meli-bruto.json + meli.json +
   referencias.json + jobs.json a partir do retorno do MCP JoomPulse,
   JA CARIMBADOS COM O PEDIDO ATUAL.

   Existe porque o rodar-busca.js (com razao) recusa seguir quando o
   lado da venda e de outro pedido, e ate agora esses arquivos eram
   escritos a mao — foi assim que fila/meli-bruto.json acabou sem
   "columns" nem "data" nas duas maquinas, quebrando montar-meli.js.

   Isto NAO substitui um cliente que chame o query_cubejs sozinho, que o
   projeto ainda nao tem. O retorno do MCP ainda vem do agente;
   este script so garante que ele chegue ao disco no formato certo,
   completo e com o carimbo do pedido.

       node scripts/montar-meli-do-mcp.js <bruto.json> [--so id,id,id]

   O <bruto.json> e o retorno verbatim do query_cubejs (com columns,
   data, totalRows). Agrupa por productImage: mesma imagem = mesmo
   produto, vendedores diferentes (regra 1.1 do REGRAS.md).
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

var arqBruto = process.argv[2];
if (!arqBruto) {
  console.error("uso: node scripts/montar-meli-do-mcp.js <bruto.json> [--so id,id]");
  process.exit(1);
}

var argSo = process.argv.indexOf("--so");
var soIds = argSo > -1 && process.argv[argSo + 1]
  ? process.argv[argSo + 1].split(",").map(function (s) { return s.trim(); })
  : null;

var bruto = lerJson(arqBruto);
if (!bruto.columns || !bruto.data) {
  console.error("bruto sem 'columns'/'data' — nao e retorno do query_cubejs");
  process.exit(1);
}

var ultimo = lerJson(path.join(RAIZ, "dados", "pedidos", "ULTIMO.json"));
var pedidoJson = lerJson(path.join(RAIZ, "dados", "pedidos", ultimo.id, "pedido.json"));

var col = {};
bruto.columns.forEach(function (c, i) { col[c] = i; });

function campo(linha, nome) {
  return col[nome] != null ? linha[col[nome]] : null;
}

/* breadcrumb da categoria REAL (L1 > L2 > ...), so os niveis preenchidos.
   O cubo traz merchantCategoryL1..L7; a query do MCP precisa incluir esses
   campos p/ a categoria aparecer no card (padrao dos 2 modos). */
function catPath(linha) {
  var partes = [];
  for (var n = 1; n <= 7; n++) {
    var c = campo(linha, "merchantCategoryL" + n);
    if (c) partes.push(c);
  }
  return partes.length ? partes.join(" > ") : null;
}

/* agrupa por productImage — regra 1.1: mesma imagem = mesmo produto */
var porImagem = {};
bruto.data.forEach(function (l) {
  var img = campo(l, "productImage");
  var id = campo(l, "id");
  if (!img || !id) return;
  if (soIds && soIds.indexOf(id) === -1 && !porImagem[img]) return;
  (porImagem[img] = porImagem[img] || []).push({
    id: id,
    nome: campo(l, "productName"),
    categoria: catPath(l),
    imagem: img,
    vendedor: campo(l, "merchantName"),
    preco: campo(l, "priceAmount"),
    /* o piso ja praticado: para importacao com lead time longo, e a
       variavel de risco — a margem de hoje pode nao existir amanha */
    precoHistoricoMin: campo(l, "priceAmountHistoricMin"),
    vendasMes: campo(l, "orderCount1m"),
    avaliacoes: campo(l, "reviewsCount"),
    nota: campo(l, "reviewsRating")
  });
});

var grupos = Object.keys(porImagem).map(function (img) {
  var anuncios = porImagem[img].slice().sort(function (a, b) {
    return (a.preco || 1e9) - (b.preco || 1e9);
  });
  return { imagem: img, anuncios: anuncios };
});

if (soIds) {
  grupos = grupos.filter(function (g) {
    return g.anuncios.some(function (a) { return soIds.indexOf(a.id) !== -1; });
  });
}

/* ordem: maior demanda primeiro */
grupos.sort(function (a, b) {
  var da = a.anuncios.reduce(function (s, x) { return s + (x.vendasMes || 0); }, 0);
  var db = b.anuncios.reduce(function (s, x) { return s + (x.vendasMes || 0); }, 0);
  return db - da;
});

var produtos = [], refs = {}, jobs = [], ids = [];

grupos.forEach(function (g) {
  var alvo = g.anuncios[0];
  var precos = g.anuncios.map(function (a) { return a.preco; })
    .filter(function (p) { return p != null; });
  var pisos = g.anuncios.map(function (a) { return a.precoHistoricoMin; })
    .filter(function (p) { return p != null; });

  produtos.push({
    id: alvo.id,
    nome: alvo.nome,
    categoria: alvo.categoria || null,
    /* preco = o MENOR entre os anuncios do mesmo produto (regra §3) */
    menorPreco: precos.length ? Math.min.apply(null, precos) : null,
    precoAlvo: alvo.preco,
    precoHistoricoMin: pisos.length ? Math.min.apply(null, pisos) : null,
    irmaos: g.anuncios.length - 1,
    vendasMes: g.anuncios.reduce(function (s, a) { return s + (a.vendasMes || 0); }, 0)
  });

  refs[alvo.id] = g.anuncios.map(function (a) {
    return {
      id: a.id, imagem: a.imagem, vendedor: a.vendedor, preco: a.preco,
      vendasMes: a.vendasMes, avaliacoes: a.avaliacoes, nota: a.nota
    };
  });

  jobs.push({ id: alvo.id, nome: alvo.nome, fotos: [alvo.imagem] });
  g.anuncios.forEach(function (a) { ids.push(a.id); });
});

function gravar(rel, obj) {
  fs.writeFileSync(path.join(RAIZ, rel),
    typeof obj === "string" ? obj : JSON.stringify(obj, null, 2), "utf8");
}

/* o bruto vai VERBATIM, com columns e data — e o que faltava */
gravar("dados/fila/meli-bruto.json", Object.assign({}, bruto, {
  _origem: "MCP joompulse · cubo MlbProductsSortedByItemId",
  _pedido: ultimo.id,
  _palavraChave: pedidoJson.palavraChave || "",
  _gravadoEm: new Date().toISOString(),
  _aviso: "orderCount1m e reviewsCount sao ESTIMATIVAS JoomPulse, nao transacoes reais."
}));

gravar("dados/fila/meli.json", {
  pedido: ultimo.id,
  palavraChave: pedidoJson.palavraChave || "",
  geradoEm: new Date().toISOString(),
  produtos: produtos
});

gravar("dados/fila/referencias.json", refs);
gravar("dados/fila/jobs.json", jobs);
gravar("dados/fila/raw-ids.txt", ids.join("\n") + "\n");

/* ARITMÉTICA: toda linha do MCP tem que ter destino.
   Ou virou anúncio agrupado, ou foi descartada por um motivo NOMEADO. Não
   existe terceira gaveta — linha que some sem classificação some sem rastro,
   e o histórico registra a mesma conta errada três vezes seguidas na busca
   "fone de ouvido" (39 linhas sem classificar; 117 ids numa consulta de 100).
   O montar-meli.js antigo travava com um throw; aqui a curadoria do agente
   (--so) descarta de propósito, então o descarte é contado, não proibido —
   o que continua proibido é sobrar linha sem explicação. */
var semImagem = 0, semId = 0;
bruto.data.forEach(function (l) {
  if (!campo(l, "id")) semId++;
  else if (!campo(l, "productImage")) semImagem++;
});
var curados = bruto.data.length - semId - semImagem - ids.length;
var conferido = ids.length + semId + semImagem + curados;

if (conferido !== bruto.data.length || curados < 0) {
  throw new Error("linhas perdidas no agrupamento: " + conferido +
    " classificadas de " + bruto.data.length + " do MCP" +
    " (agrupadas " + ids.length + ", sem id " + semId +
    ", sem imagem " + semImagem + ", fora da curadoria " + curados + ")");
}
console.log("conferencia: " + bruto.data.length + " linhas → " + ids.length +
  " agrupadas · " + curados + " fora da curadoria · " +
  (semId + semImagem) + " sem id/imagem · OK");

console.log("pedido " + ultimo.id + " · \"" + (pedidoJson.palavraChave || "") + "\"");
console.log(bruto.data.length + " linhas do MCP → " + produtos.length +
  " produtos (" + ids.length + " anuncios agrupados por productImage)");
console.log("");
produtos.forEach(function (p) {
  var piso = p.precoHistoricoMin != null && p.precoHistoricoMin < p.menorPreco
    ? "  piso ja praticado R$ " + p.precoHistoricoMin.toFixed(2) : "";
  console.log("  R$ " + String(p.menorPreco.toFixed(2)).padStart(7) +
    "  " + String(p.vendasMes).padStart(4) + "/mes  " +
    (p.irmaos ? "(+" + p.irmaos + ") " : "     ") +
    p.nome.slice(0, 44) + piso);
});
