/* nucleo/loja-pulse.js — uma loja do Mercado Livre vista pela Joom Pulse
 *
 * POR QUE ISTO EXISTE
 * A busca parte de uma palavra ou de uma foto. A análise de loja parte de um
 * VENDEDOR: um concorrente que você quer estudar, ou a sua própria loja. Este
 * módulo responde três perguntas, e só elas:
 *
 *   1. que loja é esta?                    → resolverLoja(entrada)
 *   2. qual é a loja conectada na conta?   → lojasConectadas()
 *   3. quais são os anúncios da loja?      → anunciosDaLoja(sellerId)
 *
 * A ENTRADA PODE SER o número do vendedor, o link ou o código de um anúncio,
 * o link do perfil ou o nome da loja. Tudo se resolve pela Joom Pulse, e NOME
 * AMBÍGUO NÃO É CHUTADO: quando mais de uma loja casa, a resposta é a lista
 * das opções, e quem escolhe é a pessoa. Analisar a loja errada devolve um
 * relatório inteiro, bem formatado, sobre outro vendedor.
 *
 * A LOJA CONECTADA NÃO SAI DO CUBO, e este é o erro que este arquivo existe
 * para não repetir. `MlbListingsScores` é descrito como "exige loja
 * conectada", e uma consulta sem filtro devolve 100 anúncios de UMA loja só —
 * parece a lista da conta. Não é: o cubo é global. Medido em 12/11/2026,
 * agrupado por loja ele devolve pelo menos 100 lojas, e os 100 primeiros
 * anúncios eram de uma loja de 850 anúncios que não tinha nada a ver com quem
 * estava logado. A loja de quem estava logado tinha 5.
 *
 * Quem sabe qual é a loja conectada é a rota que o próprio dashboard consulta
 * antes de filtrar os cubos. Os anúncios saem do cubo de produtos filtrado
 * pelo vendedor — o mesmo esquema que a busca por palavra já consome, com
 * preço, vendas estimadas, foto e categoria.
 *
 * SEM LOJA NÃO É LISTA VAZIA. "Nenhuma loja conectada", "loja sem anúncio" e
 * "loja não encontrada" são respostas diferentes, e uma resposta em formato
 * desconhecido não é nenhuma delas: é falha, e sai como erro.
 *
 * A PAGINAÇÃO É CONFERIDA, não suposta. O cubo devolve no máximo 100 linhas
 * por consulta; a leitura avança por `offset` e pede `total: true` na primeira
 * página. Medido em 12/11/2026 numa loja de 866 anúncios: páginas de 100 sem
 * nenhum id repetido, e o total informado bate. Três coisas reprovam a
 * leitura em vez de devolver uma lista curta com cara de completa: página que
 * repete id já visto, total que não bate com o que foi lido, e teto de páginas
 * estourado.
 */

var Links = require("./links.js");
var Cubo = require("./pulse-cubo.js");

/* A rota que o dashboard usa para saber a loja de quem está logado. Caminho
   relativo: o host mora no nucleo/links.js, como todo host Joom. */
var ROTA_LOJAS = "/dashboard/backend/shops/connected";

var CUBO_ANUNCIOS = "MlbProductsSortedByShopId";
var CUBO_LOJAS = "MlbSellersSnapshot";

/* As MESMAS colunas que o buscar.js pede ao cubo de mercado, na mesma ordem:
   é o que o montar-meli-do-mcp.js lê para montar a fila. As três do fim são
   da loja (situação do anúncio, tipo e produto de catálogo) e quem monta a
   fila ignora o que não conhece. */
var DIMENSOES = ["id", "productName", "productImage", "merchantName",
  "merchantCategoryL1", "merchantCategoryL2",
  "listingStatus", "listingType", "productId"];
var MEDIDAS = ["priceAmount", "priceAmountHistoricMin", "orderCount1m",
  "reviewsCount", "reviewsRating"];

var PAGINA = 100;
/* 200 páginas = 20 mil anúncios. Acima disso é laço, não loja. */
var TETO_PAGINAS = 200;

/* O TETO DAS OPÇÕES. Um nome curto ("casa") casa com centenas de lojas; a
   consulta traz no máximo isto, e o retorno diz quando bateu no teto — "20
   opções" e "20 ou mais" não são a mesma informação. */
var TETO_OPCOES = 20;

async function abrir() {
  if (!Cubo.temSessao()) {
    throw new Error("sem scripts/sessao-pulse.json — rode: node scripts/conectar-joompulse.js --login");
  }
  var request = require("playwright-core").request;
  return request.newContext({
    storageState: Cubo.ARQUIVO_SESSAO,
    baseURL: process.env.JOOM_PULSE_BASE || Links.hostApi("joompulse"),
    extraHTTPHeaders: { "accept-language": "pt-BR,pt;q=0.9" }
  });
}

async function lerJson(res, oque) {
  if (res.status() === 401) {
    throw new Error("a sessão da Joom Pulse caiu (HTTP 401) — " +
      "rode: node scripts/conectar-joompulse.js --login");
  }
  if (!res.ok()) {
    throw new Error(oque + " respondeu HTTP " + res.status() + " — o serviço pode estar fora do ar: " +
      "tente de novo em alguns minutos; se continuar, confira a sessão com: node scripts/conectar-joompulse.js --testar");
  }
  var corpo = await res.text();
  try { return JSON.parse(corpo); }
  catch (e) {
    throw new Error(oque + " não respondeu JSON — página de login ou erro de proxy? Começa com: " +
      corpo.slice(0, 60).replace(/\s+/g, " ") + " — confira a sessão com: node scripts/conectar-joompulse.js --testar");
  }
}

/* Uma página do cubo, com o total quando pedido. O "Continue wait" (o cubo
   ainda calculando) é tratado pelo Cubo.comEspera(), a mesma política do
   consultar() da busca — uma função só, para nenhum dos dois ficar sem ela. */
async function pagina(ctx, query) {
  var j = await Cubo.comEspera(async function () {
    var res = await ctx.get(Links.cuboDaSessao(Cubo.comNomesDoDashboard(query)), { timeout: 120000 });
    if (res.status() === 403) {
      throw new Error("a Joom Pulse recusou a consulta (HTTP 403) — " +
        "confira a sessão com: node scripts/conectar-joompulse.js --testar");
    }
    return lerJson(res, "o cubo da Joom Pulse");
  });
  var colunar = Cubo.emColunar(j);   /* estoura com o motivo se vier erro */
  var total = j.results[0].total;
  if (typeof total === "string" && total !== "" && isFinite(Number(total))) total = Number(total);
  return { colunar: colunar, total: typeof total === "number" && isFinite(total) ? total : null };
}

function indices(colunas) {
  var i = {};
  colunas.forEach(function (nome, k) { i[nome] = k; });
  return i;
}

/* Quem está logado tem loja conectada? Devolve a lista (pode ser vazia, e
   vazia quer dizer "nenhuma loja conectada" — só chega aqui quando o servidor
   respondeu uma lista de verdade). */
async function lojasConectadas() {
  var ctx = await abrir();
  try {
    var j = await lerJson(await ctx.get(ROTA_LOJAS, { timeout: 30000, maxRedirects: 0 }),
      "a consulta da loja conectada");
    var itens = j && j.payload && j.payload.items;
    if (!Array.isArray(itens)) {
      throw new Error("a consulta da loja conectada veio em formato desconhecido — " +
        "não dá para afirmar se há loja conectada. Mire a loja pelo número: " +
        "node scripts/analise-loja.js --listar --loja <número do vendedor>");
    }
    return itens.map(function (i) {
      if (!i || i.sellerId == null || i.sellerId === "") {
        throw new Error("a loja conectada veio sem identificador de vendedor — formato desconhecido. " +
          "Mire a loja pelo número: node scripts/analise-loja.js --listar --loja <número do vendedor>");
      }
      return { sellerId: String(i.sellerId), nome: i.name ? String(i.name) : null,
        nomeDaVitrine: null, anuncios: null, origem: "loja conectada na Joom Pulse" };
    });
  } finally {
    try { await ctx.dispose(); } catch (e) { /* já foi */ }
  }
}

/* ── QUE LOJA É ESTA? ──
   Classifica o que a pessoa digitou SEM rede. É função pura de propósito: a
   trava exercita cada forma de entrada sem depender de servidor nenhum.

     número                                → vendedor
     ..._CustId_<n>...                     → vendedor (link de listagem da loja)
     .../p/MLB<n>                          → produto de catálogo (vários vendedores)
     MLB<n> · MLB-<n> · link de anúncio    → anúncio
     perfil.../<apelido> · /loja/<apelido> → nome
     outro link                            → desconhecido (não se adivinha)
     qualquer outro texto                  → nome */
function classificarEntrada(entrada) {
  var t = String(entrada == null ? "" : entrada).trim();
  if (!t) return { tipo: "vazio" };
  if (/^\d{3,}$/.test(t)) return { tipo: "vendedor", valor: t };

  var m = /_CustId_(\d+)/i.exec(t);
  if (m) return { tipo: "vendedor", valor: m[1] };

  m = /\/p\/(MLB\d+)/i.exec(t);
  if (m) return { tipo: "catalogo", valor: m[1].toUpperCase() };

  m = /(?:^|[^A-Za-z0-9])MLB-?(\d{6,})(?!\d)/i.exec(t);
  if (m) return { tipo: "anuncio", valor: "MLB" + m[1] };

  var ehLink = /^https?:\/\//i.test(t) || /mercadoli[vb]re\./i.test(t);
  if (ehLink) {
    m = /perfil\.mercadoli[vb]re\.com(?:\.br)?\/([^/?#]+)/i.exec(t) ||
        /mercadoli[vb]re\.com(?:\.br)?\/(?:loja|pagina)\/([^/?#]+)/i.exec(t);
    if (!m) return { tipo: "desconhecido", valor: t };
    var apelido = m[1];
    try { apelido = decodeURIComponent(apelido.replace(/\+/g, " ")); }
    catch (e) { /* sequência de escape inválida: fica como veio */ }
    return { tipo: "nome", valor: apelido.trim() };
  }
  return { tipo: "nome", valor: t };
}

function semAcento(s) {
  return String(s == null ? "" : s).toLowerCase().normalize("NFD")
    .replace(/[̀-ͯ]/g, "").trim();
}

/* Resolve a entrada para UMA loja, ou devolve por que não deu:

     { loja: { sellerId, nome, nomeDaVitrine, anuncios, origem } }
     { opcoes: [...], bateuNoTeto, motivo }     mais de uma loja possível
     { naoEncontrada: true, motivo }

   Nunca escolhe entre opções. */
async function resolverLoja(entrada) {
  var c = classificarEntrada(entrada);
  if (c.tipo === "vazio") return { naoEncontrada: true, motivo: "nenhuma loja foi informada" };
  if (c.tipo === "desconhecido") {
    return { naoEncontrada: true, motivo: "não reconheci este link — informe o número do vendedor, " +
      "o link de um anúncio da loja, o link do perfil ou o nome da loja" };
  }

  var ctx = await abrir();
  try {
    var S = CUBO_LOJAS + ".";
    var dimsLoja = [S + "shopId", S + "shopName", S + "eshopName", S + "listingsCount"];
    function daLinha(l, i) {
      var n = l[i.listingsCount];
      return { sellerId: String(l[i.shopId]), nome: l[i.shopName] || null,
        nomeDaVitrine: l[i.eshopName] || null,
        anuncios: n == null || n === "" || !isFinite(Number(n)) ? null : Number(n) };
    }

    if (c.tipo === "vendedor") {
      var pv = await pagina(ctx, { dimensions: dimsLoja,
        filters: [{ member: S + "shopId", operator: "equals", values: [c.valor] }], limit: 2 });
      var lv = pv.colunar.data[0];
      /* Vendedor que o cadastro de lojas não conhece ainda pode ter anúncio no
         cubo de produtos: o número é aceito, mas sai marcado como NÃO
         CONFIRMADO. Quem lista decide: com anúncio, a loja existe; sem
         anúncio nenhum, o número não foi visto em consulta alguma, e afirmar
         "a loja existe e não tem anúncio" seria inventar. */
      return { loja: lv
        ? Object.assign(daLinha(lv, indices(pv.colunar.columns)), { origem: "número do vendedor", confirmada: true })
        : { sellerId: c.valor, nome: null, nomeDaVitrine: null, anuncios: null, origem: "número do vendedor", confirmada: false } };
    }

    if (c.tipo === "anuncio" || c.tipo === "catalogo") {
      var P = (c.tipo === "anuncio" ? "MlbProductsSortedByItemId" : "MlbProductsSortedByProductId") + ".";
      var campo = c.tipo === "anuncio" ? "id" : "productId";
      var oque = c.tipo === "anuncio" ? "anúncio " : "produto de catálogo ";
      var pa = await pagina(ctx, { dimensions: [P + "shopId", P + "merchantName"],
        measures: [P + "orderCount1m"],
        filters: [{ member: P + campo, operator: "equals", values: [c.valor] }],
        order: [[P + "orderCount1m", "desc"]], limit: TETO_OPCOES });
      var ia = indices(pa.colunar.columns);
      var porLoja = {}, ordem = [];
      pa.colunar.data.forEach(function (l) {
        var id = String(l[ia.shopId]);
        if (porLoja[id]) return;
        porLoja[id] = { sellerId: id, nome: l[ia.merchantName] || null, nomeDaVitrine: null, anuncios: null };
        ordem.push(id);
      });
      if (!ordem.length) {
        return { naoEncontrada: true, consultou: true, motivo: "o " + oque + c.valor + " não está na base da Joom Pulse" };
      }
      if (ordem.length === 1) {
        /* a loja foi achada PORQUE a Joom Pulse mostrou um anúncio dela: quem
           lista sabe que lista vazia, aqui, é contradição */
        return { loja: Object.assign(porLoja[ordem[0]], { origem: oque + c.valor, vistaEmAnuncio: true }) };
      }
      return { opcoes: ordem.map(function (id) { return porLoja[id]; }),
        bateuNoTeto: pa.colunar.data.length >= TETO_OPCOES,
        motivo: "o " + oque + c.valor + " é vendido por mais de uma loja" };
    }

    /* NOME. O filtro `contains` do cubo não distingue maiúscula de minúscula
       (medido em 12/11/2026); a igualdade é conferida aqui, sem acento e sem
       caixa, contra o apelido e contra o nome da vitrine. */
    var pn = await pagina(ctx, { dimensions: dimsLoja,
      filters: [{ or: [
        { member: S + "shopName", operator: "contains", values: [c.valor] },
        { member: S + "eshopName", operator: "contains", values: [c.valor] }
      ] }],
      order: [[S + "listingsCount", "desc"]], limit: TETO_OPCOES });
    var inn = indices(pn.colunar.columns);
    var achadas = pn.colunar.data.map(function (l) { return daLinha(l, inn); });
    if (!achadas.length) {
      return { naoEncontrada: true, consultou: true,
        motivo: "nenhuma loja com \"" + c.valor + "\" no nome na base da Joom Pulse" };
    }
    var alvo = semAcento(c.valor);
    var bateu = achadas.length >= TETO_OPCOES;
    var peloApelido = achadas.filter(function (o) { return semAcento(o.nome) === alvo; });
    var pelaVitrine = achadas.filter(function (o) { return semAcento(o.nomeDaVitrine) === alvo; });
    /* O apelido de vendedor é único no Mercado Livre: igual a ele, é a loja.
       O nome da vitrine não é único, e com o teto batido as 20 linhas que
       vieram não provam que não há outra igual na base — aí vira opção. */
    if (peloApelido.length === 1) {
      return { loja: Object.assign(peloApelido[0], { origem: "nome da loja" }) };
    }
    if (!peloApelido.length && pelaVitrine.length === 1 && !bateu) {
      return { loja: Object.assign(pelaVitrine[0], { origem: "nome da vitrine da loja" }) };
    }
    return { opcoes: achadas, bateuNoTeto: bateu,
      motivo: achadas.length === 1
        ? "achei uma loja parecida, mas o nome não é igual ao informado"
        : "mais de uma loja tem \"" + c.valor + "\" no nome" };
  } finally {
    try { await ctx.dispose(); } catch (e) { /* já foi */ }
  }
}

/* Todos os anúncios da loja, do que mais vende para o que menos vende.
   `limite` corta de propósito (teste em lote pequeno) e isso fica dito no
   retorno: uma lista cortada pelo limite não é uma lista incompleta por falha.

   Devolve { columns, data, total, lidos, cortadoPeloLimite, lastRefreshTime }.
   Leitura que não fecha com o total ESTOURA — quem chama nunca recebe uma
   lista parcial sem saber. */
async function anunciosDaLoja(sellerId, opcoes) {
  opcoes = opcoes || {};
  var limite = opcoes.limite > 0 ? Math.floor(opcoes.limite) : 0;
  var prefixo = CUBO_ANUNCIOS + ".";
  var base = {
    dimensions: DIMENSOES.map(function (d) { return prefixo + d; }),
    measures: MEDIDAS.map(function (m) { return prefixo + m; }),
    filters: [{ member: prefixo + "shopId", operator: "equals", values: [String(sellerId)] }],
    /* o id desempata: sem ordem total, duas páginas podem trocar linhas de
       mesma venda entre si, e um anúncio some enquanto outro vem duas vezes */
    order: [[prefixo + "orderCount1m", "desc"], [prefixo + "id", "asc"]]
  };

  var ctx = await abrir();
  try {
    var columns = null, data = [], vistos = {}, total = null, atualizado = null;
    var iId = -1, offset = 0, paginas = 0, acabou = false;

    while (!acabou) {
      if (++paginas > TETO_PAGINAS) {
        throw new Error("a leitura dos anúncios passou de " + TETO_PAGINAS +
          " páginas sem terminar — parei para não girar em falso. " +
          "Liste uma parte da loja com: node scripts/analise-loja.js --listar --loja " + sellerId + " --limite 500");
      }
      var tamanho = limite ? Math.min(PAGINA, limite - data.length) : PAGINA;
      var q = Object.assign({}, base, { limit: tamanho, offset: offset });
      if (paginas === 1) q.total = true;
      var p = await pagina(ctx, q);

      if (paginas === 1) {
        columns = p.colunar.columns;
        iId = columns.indexOf("id");
        total = p.total;
        atualizado = p.colunar.lastRefreshTime;
        if (iId < 0) throw new Error("o cubo de anúncios respondeu sem a coluna id — " +
          "rode de novo: node scripts/analise-loja.js --listar --loja " + sellerId);
      }

      var linhas = p.colunar.data;
      for (var i = 0; i < linhas.length; i++) {
        var id = linhas[i][iId];
        if (id == null || id === "") continue;   /* sem id: quem lista conta à parte */
        if (vistos[id]) {
          throw new Error("a paginação repetiu um anúncio já lido (posição " + (offset + i) +
            ") — a lista sairia com anúncio faltando; nada foi gravado. " +
            "Rode de novo: node scripts/analise-loja.js --listar --loja " + sellerId);
        }
        vistos[id] = true;
      }
      data = data.concat(linhas);
      offset += linhas.length;
      if (typeof opcoes.aCadaPagina === "function") opcoes.aCadaPagina(data.length, total);

      if (limite && data.length >= limite) acabou = true;
      else if (linhas.length < tamanho) acabou = true;
      else if (total != null && data.length >= total) acabou = true;
    }

    var cortado = !!limite && data.length >= limite && (total == null || data.length < total);
    if (!cortado && total != null && data.length !== total) {
      throw new Error("li " + data.length + " anúncios e a Joom Pulse informa " + total +
        " — leitura parcial; nada foi gravado. Rode de novo: node scripts/analise-loja.js --listar --loja " + sellerId);
    }

    return {
      columns: columns,
      data: data,
      total: total,
      lidos: data.length,
      cortadoPeloLimite: cortado,
      lastRefreshTime: atualizado
    };
  } finally {
    try { await ctx.dispose(); } catch (e) { /* já foi */ }
  }
}

module.exports = {
  ROTA_LOJAS: ROTA_LOJAS,
  CUBO_ANUNCIOS: CUBO_ANUNCIOS,
  CUBO_LOJAS: CUBO_LOJAS,
  DIMENSOES: DIMENSOES,
  MEDIDAS: MEDIDAS,
  PAGINA: PAGINA,
  TETO_OPCOES: TETO_OPCOES,
  classificarEntrada: classificarEntrada,
  resolverLoja: resolverLoja,
  lojasConectadas: lojasConectadas,
  anunciosDaLoja: anunciosDaLoja
};
