/* ============================================================
   montar-meli-foto.js — monta a fila da VENDA do MODO FOTO

   No modo palavra-chave, montar-meli-do-mcp.js agrupa os anúncios do
   MCP POR IMAGEM (cada productImage = um produto). No modo FOTO é
   diferente: a FOTO do usuário JÁ É o produto, e todos os anúncios que o
   byImage (busca-imagem.js) casou são REFERÊNCIAS do MESMO produto —
   logo entram num ÚNICO grupo, e a coleta busca na JoomPro pela FOTO DO
   USUÁRIO, não pela imagem de um anúncio.

   O objetivo é gravar a fila no MESMO FORMATO do keyword, pra reusar a
   esteira inteira (coleta→calcular→escolhas→montar-data) SEM alterar
   nada dela — inclusive os filtros do painel (lucro/visitas).

   Entra: <meli-bruto-foto.json> — retorno do cubo (columns/data) para os
          productId que o byImage casou. Quem consulta é o `modo-foto.js`, por
          script, pela ponte `scripts/mercado-joompulse.js` — até 20/08/2026
          esse passo era um agente colando o retorno do MCP à mão, e este
          cabeçalho ainda dizia isso. Não diz mais.
          O filtro é o `productId` CRU (MLB-<id> não-catálogo / MLB<id>
          catálogo) — ver fila/foto-candidatos.json.
   Lê:    pedidos/ULTIMO.json  (id do pedido + fotos do usuário)
   Grava:
     fila/meli.json         1 produto (alvo = maior demanda) + venda
     fila/referencias.json  { <alvo>: [todos os anúncios casados] }
     fila/jobs.json         1 job · FOTOS DO USUÁRIO → coleta na JoomPro
     fila/meli-bruto.json   o bruto verbatim, carimbado com ESTE pedido

   Rodar solto é o caminho de conserto (bruto na mão, refazer a fila sem
   repetir o byImage). O caminho normal é `node scripts/modo-foto.js`, que
   chama este script e segue para a esteira sozinho.

       node scripts/montar-meli-foto.js [fila/meli-bruto-foto.json]
   ============================================================ */

var fs = require("fs");
var path = require("path");
var FotosDaBusca = require("../nucleo/fotos-da-busca.js");

var RAIZ = path.join(__dirname, "..");

/* Quem sabe ler o pedido é o nucleo/pedido.js (e com ele vem o
   JOOM_PEDIDOS_DIR, que a trava usa para não encostar em dados/pedidos/).
   A fila também sai por variável, pelo mesmo motivo: `npm run testar` não
   pode passar por cima da fila de quem está rodando uma busca de verdade. */
var Pedido = require("../nucleo/pedido.js");
var FILA = process.env.JOOM_FILA_DIR || path.join(RAIZ, "dados", "fila");

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

var arqBruto = process.argv[2] || path.join(FILA, "meli-bruto-foto.json");
var bruto = lerJson(path.resolve(RAIZ, arqBruto));
if (!bruto.columns || !bruto.data) {
  console.error("bruto sem 'columns'/'data' — não é retorno do cubo.");
  console.error("Rode o caminho inteiro: node scripts/modo-foto.js");
  process.exit(1);
}

var ultimo = Pedido.ultimo();
if (!ultimo) {
  console.error("não existe pedido aberto (dados/pedidos/ULTIMO.json).");
  console.error("Abra o painel e envie a foto: node server.js → http://localhost:8777");
  process.exit(1);
}
var pasta = path.join(RAIZ, ultimo.pasta || ("dados/pedidos/" + ultimo.id));

/* fotos do usuário (mesma lógica do modo-foto.js): o servidor grava
   foto-1.jpg, foto-2.png … na pasta do pedido */
var fotos = [];
if (Array.isArray(ultimo.fotos) && ultimo.fotos.length) {
  ultimo.fotos.forEach(function (f) {
    var nome = typeof f === "string" ? f : (f && f.arquivo);
    if (nome) fotos.push(path.join(pasta, nome));
  });
}
if (!fotos.length && fs.existsSync(pasta)) {
  fs.readdirSync(pasta).filter(function (n) { return /^foto-/i.test(n); })
    .forEach(function (n) { fotos.push(path.join(pasta, n)); });
}
if (!fotos.length) {
  console.error("pedido " + ultimo.id + " não tem foto — isto é MODO PALAVRA-CHAVE.");
  console.error("Rode: node scripts/buscar.js \"" +
    (ultimo.palavraChave || "<palavra-chave>") + "\"");
  process.exit(1);
}

var col = {};
bruto.columns.forEach(function (c, i) { col[c] = i; });
function campo(l, n) { return col[n] != null ? l[col[n]] : null; }
/* breadcrumb da categoria REAL (L1 > L2 > ...) — o cubo traz merchantCategoryL1..L7;
   a query do MCP precisa incluir esses campos p/ a categoria aparecer no card. */
function catPath(l) {
  var partes = [];
  for (var n = 1; n <= 7; n++) { var c = campo(l, "merchantCategoryL" + n); if (c) partes.push(c); }
  return partes.length ? partes.join(" > ") : null;
}

/* TODOS os anúncios casados = referências do MESMO produto (a foto).
   Dedup por id, ficando com a primeira ocorrência. */
var porId = {};
bruto.data.forEach(function (l) {
  var id = campo(l, "id");
  if (!id || porId[id]) return;
  porId[id] = {
    id: id,
    nome: campo(l, "productName"),
    categoria: catPath(l),
    imagem: campo(l, "productImage"),
    vendedor: campo(l, "merchantName"),
    preco: campo(l, "priceAmount"),
    precoHistoricoMin: campo(l, "priceAmountHistoricMin"),
    vendasMes: campo(l, "orderCount1m"),
    avaliacoes: campo(l, "reviewsCount"),
    nota: campo(l, "reviewsRating")
  };
});
var todos = Object.keys(porId).map(function (k) { return porId[k]; });
if (!todos.length) {
  console.error("nenhum anúncio no bruto — o byImage não casou nada ou o MCP veio vazio");
  process.exit(1);
}

/* ordena por DEMANDA (orderCount1m) desc, depois PREÇO asc — os vendedores
   mais líquidos e o piso de preço primeiro. alvo = maior demanda: o anúncio
   mais líquido representa o produto, então visitas[alvo] tem sinal real e o
   filtro de demanda do painel funciona (no keyword o alvo é o mais barato do
   grupo de catálogo). */
todos.sort(function (a, b) {
  var d = (b.vendasMes || 0) - (a.vendasMes || 0);
  return d !== 0 ? d : ((a.preco != null ? a.preco : 1e9) - (b.preco != null ? b.preco : 1e9));
});

/* DEDUPE (mesmo vendedor + preço) + CAP no top-N. No modo foto o byImage casa
   TODOS os vendedores do MESMO produto, e o card ficava pesado de referências
   repetidas — bem diferente da limpeza do keyword. Aqui fica ENXUTO igual:
   mantém a faixa (piso→líder) e a demanda dos que ficam. Config: JOOM_FOTO_MAX_REFS
   (default 5). NÃO corta calado — loga quantos ficaram de fora. */
var MAX_REFS = parseInt(process.env.JOOM_FOTO_MAX_REFS, 10) || 5;
var vistos = {};
var unicos = todos.filter(function (a) {
  var chave = (a.vendedor || "") + "·" + (a.preco != null ? a.preco : "");
  if (vistos[chave]) return false;
  vistos[chave] = true;
  return true;
});
var ocultadas = Math.max(0, unicos.length - MAX_REFS);
var anuncios = unicos.slice(0, MAX_REFS);
var alvo = anuncios[0];

var precos = anuncios.map(function (a) { return a.preco; }).filter(function (p) { return p != null; });
var pisos = anuncios.map(function (a) { return a.precoHistoricoMin; }).filter(function (p) { return p != null; });

var produto = {
  id: alvo.id,
  nome: alvo.nome,
  categoria: alvo.categoria || null,
  /* preço = o MENOR entre os anúncios do mesmo produto (regra §3) */
  menorPreco: precos.length ? Math.min.apply(null, precos) : null,
  precoAlvo: alvo.preco,
  precoHistoricoMin: pisos.length ? Math.min.apply(null, pisos) : null,
  irmaos: anuncios.length - 1,
  vendasMes: anuncios.reduce(function (s, a) { return s + (a.vendasMes || 0); }, 0)
};

var refs = {};
refs[alvo.id] = anuncios.map(function (a) {
  return {
    id: a.id, imagem: a.imagem, vendedor: a.vendedor, preco: a.preco,
    vendasMes: a.vendasMes, avaliacoes: a.avaliacoes, nota: a.nota
  };
});

/* jobs.json com as FOTOS DO USUÁRIO (caminhos locais) — a coleta.js
   aceita foto local e grava resultados/<alvo.id>.json */
/* AS FOTOS DO USUÁRIO PRIMEIRO — são o que ele pediu, e a primeira da lista é
   a que o resto da esteira trata como principal. Depois vêm as dos anúncios
   que casaram com ela: mesmo produto, outro ângulo, outra vizinhança no índice
   visual da JoomPro. Antes ia só o que o usuário mandou, quase sempre uma. */
var jobs = [{
  id: alvo.id,
  nome: alvo.nome,
  fotos: FotosDaBusca.escolher(
    fotos.map(function (f) { return path.relative(RAIZ, f).replace(/\\/g, "/"); }),
    anuncios.map(function (a) { return a.imagem; }))
}];

function gravar(nome, obj) {
  fs.mkdirSync(FILA, { recursive: true });
  fs.writeFileSync(path.join(FILA, nome), JSON.stringify(obj, null, 2), "utf8");
}

/* O BRUTO VERBATIM, carimbado com ESTE pedido — igual ao montar-meli-do-mcp.js.
   Sem isto, o `fila/meli-bruto.json` que ficava em disco continuava sendo o da
   última busca por PALAVRA, ao lado de um `meli.json` recém-escrito pela foto:
   dois arquivos vizinhos descrevendo buscas diferentes, sem nada dizendo qual
   é qual. Ninguém lê esse arquivo na esteira — quem lê é gente, depurando —, e
   é exatamente aí que dado velho sem etiqueta custa caro neste projeto. */
gravar("meli-bruto.json", Object.assign({}, bruto, {
  _origem: bruto._origem || "MCP joompulse · cubo MlbProductsSortedByProductId (modo foto)",
  _pedido: ultimo.id,
  _palavraChave: ultimo.palavraChave || "",
  _gravadoEm: new Date().toISOString(),
  _aviso: "orderCount1m e reviewsCount são ESTIMATIVAS JoomPulse, não transações reais."
}));

gravar("meli.json", {
  pedido: ultimo.id,
  palavraChave: ultimo.palavraChave || "",
  geradoEm: new Date().toISOString(),
  origem: "modo-foto",
  produtos: [produto]
});
gravar("referencias.json", refs);
gravar("jobs.json", jobs);

console.log("pedido " + ultimo.id + " · MODO FOTO");
console.log(todos.length + " anúncio(s) casado(s) → 1 produto · " + anuncios.length +
  " referência(s) mostrada(s)" +
  (ocultadas ? " (" + ocultadas + " a mais ocultada(s) · JOOM_FOTO_MAX_REFS=" + MAX_REFS + ")" : "") +
  " · alvo " + alvo.id + " (" + (alvo.vendasMes || 0) + "/mês)");
console.log("  venda: menor R$ " + (produto.menorPreco != null ? produto.menorPreco.toFixed(2) : "—") +
  " · " + produto.vendasMes + "/mês somados · " + produto.irmaos + " irmão(s)");
console.log("  jobs.json · " + FotosDaBusca.resumo(jobs[0].fotos) + ":");
jobs[0].fotos.forEach(function (f) { console.log("      " + f); });
/* Aqui morava um roteiro para o operador colar ("próximo: JOOM_POOL=30 node
   scripts/esteira.js  + visitas.js & avaliacoes.js em paralelo"). Não existe
   mais passo para colar: quem chama este script é o `modo-foto.js`, e ele
   segue sozinho para a demanda do ML e para a esteira. A linha abaixo só
   interessa a quem rodou este script solto, para consertar uma fila. */
console.log("");
console.log("fila do modo foto pronta em " + path.relative(RAIZ, FILA).replace(/\\/g, "/") + "/");
console.log("o caminho inteiro (byImage → cubo → fila → demanda → esteira) é: node scripts/modo-foto.js");
