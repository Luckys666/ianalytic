/* ============================================================
   avaliacoes-pulse.js — avaliações quando a API do ML fecha a porta

       node scripts/avaliacoes-pulse.js

   POR QUE ESTE ARQUIVO EXISTE

   O `avaliacoes.js` lê `GET /reviews/item/{id}` na API oficial. Em 08/08/2026
   esse endpoint passou a responder **403 para todos os anúncios** com o mesmo
   token que continua lendo visitas normalmente — é restrição de aplicação não
   certificada, não credencial vencida. Testado no mesmo minuto:

       /visits/items?ids=...   200
       /reviews/item/<id>      403
       /reviews/search         404   (não existe)
       /items/<id>/reviews     404   (não existe)

   Sem alternativa na API oficial, a contagem vem do cubo da JoomPulse, que
   registra review por anúncio. É dado real (contagem, não estimativa de
   venda), mas é OUTRA FONTE — e por isso o arquivo sai marcado com
   `fonte: "joompulse"`. Quem lê o painel precisa saber de onde veio o número.

   O QUE MUDA EM RELAÇÃO À API OFICIAL
   Não há distribuição por estrela (o cubo não guarda quantas de 1, 2, 3…), e
   por isso `estrelas` vem zerado e a média vem pronta em `media`. A série
   mensal é derivada do acumulado diário: `reviewsCount` é CUMULATIVO, então o
   mês é a diferença entre o fim e o começo dele — somar os dias daria um
   número dezenas de vezes maior, e sem erro nenhum na tela.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var Demanda = require("../nucleo/demanda.js");
var FILA = process.env.JOOM_DEMANDA_DIR || path.join(RAIZ, "dados", "fila");
var ARQ_MELI = path.join(FILA, "meli.json");
var SAIDA = path.join(FILA, "avaliacoes.json");

function lerJson(p) { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }

/* 6 meses: o suficiente para o gráfico mensal do card ter forma sem puxar
   série demais para 36 anúncios de uma vez. */
var MESES = 6;

function inicioDaJanela() {
  var d = new Date();
  d.setUTCMonth(d.getUTCMonth() - MESES);
  return d.toISOString().slice(0, 10);
}

async function main(opcoes) {
  opcoes = opcoes || {};
  var pulse = opcoes.pulse || require("./mercado-joompulse.js");
  var meli;
  try { meli = opcoes.fila || lerJson(ARQ_MELI); }
  catch (e) {
    console.error("sem dados/fila/meli.json — rode a esteira antes.");
    process.exit(1);
  }

  var ids = (meli.produtos || []).map(function (p) { return p.id; }).filter(Boolean);
  if (!ids.length) { console.error("meli.json sem produtos."); process.exit(1); }

  console.log("consultando avaliações de " + ids.length + " anúncios na JoomPulse…");
  await pulse.conectar();

  /* Total e média por anúncio. reviewsCount/reviewsRating são catálogo-level:
     todo anúncio do mesmo produto devolve o mesmo valor — é fato do catálogo,
     não diferença entre vendedores. */
  var resumo = await pulse.consultar({
    dimensions: ["MlbProductsSortedByItemId.id"],
    measures: ["MlbProductsSortedByItemId.reviewsCount", "MlbProductsSortedByItemId.reviewsRating"],
    filters: [{ member: "MlbProductsSortedByItemId.id", operator: "equals", values: ids }],
    limit: 100
  });

  var porId = {}, estados = {}, quando = opcoes.quando || new Date().toISOString();
  function estado(valor, motivo) { return Demanda.normalizar({estado: motivo ? "indisponivel" : "medida", motivo: motivo || null, valor: valor, fonte: "joom_pulse", pedido: meli.pedido, quando: quando, escopo: "desconhecido"}); }
  ids.forEach(function(id) { estados[id] = estado(null, "ausente"); });
  resumo.forEach(function (r) {
    estados[r.id] = estado(typeof r.reviewsCount === "number" && isFinite(r.reviewsCount) && r.reviewsCount >= 0 ? Math.round(r.reviewsCount) : null, r.reviewsCount == null ? "ausente" : null);
    estados[r.id].componentes = {serie:estado(null,"ausente")};
    if (estados[r.id].valor === null) return;
    porId[r.id] = {
      total: estados[r.id].valor,
      media: r.reviewsRating != null ? Math.round(r.reviewsRating * 10) / 10 : null,
      estrelas: null,   /* o cubo não guarda a distribuição */
      porMes: {},
      fonte: "joompulse"
    };
  });

  /* ── série mensal ────────────────────────────────────────────────────
     `reviewsCount` é ACUMULADO e o agregador dele é `sum`. Pedir
     `granularity: month` faz o Cube somar o acumulado de cada dia do mês —
     um anúncio com 2.000 avaliações paradas viraria 60.000 "no mês", e o
     gráfico ficaria bonito e falso (é o que a regra AP-7 da JoomPulse avisa).

     Então nada de agregar: lemos MARCOS. Um ponto por virada de mês, e o que
     entra no gráfico é a DIFERENÇA entre marcos consecutivos — que é o número
     de avaliações novas naquele mês.

     A janela de cada marco tem alguns dias porque a série tem buracos: se o
     dia 1 não tiver linha, o dia 2 ou 3 tem. Dentro da janela vale o MAIOR
     valor, porque acumulado só cresce. */
  var comSerie = 0;
  var falhas = 0;
  var incoerentes = 0;
  var hojeIso = new Date().toISOString().slice(0, 10);

  /* `date` é DIMENSÃO aqui, não time-dimension — e sem um `inDateRange`
     explícito o cubo devolve só os últimos 30 dias, o que dava a impressão de
     que não havia histórico. Com o filtro, a série vai até dez/2025. */
  async function serieDe(id) {
    var tudo = [];
    for (var pagina = 0; pagina < 3; pagina++) {
      var linhas = await pulse.consultar({
        dimensions: ["MlbProductReviewsDaily.id", "MlbProductReviewsDaily.date"],
        measures: ["MlbProductReviewsDaily.reviewsCount"],
        filters: [
          { member: "MlbProductReviewsDaily.id", operator: "equals", values: [id] },
          { member: "MlbProductReviewsDaily.date", operator: "inDateRange", values: [inicioDaJanela(), hojeIso] }
        ],
        order: [["MlbProductReviewsDaily.date", "asc"]],
        limit: 100,
        offset: pagina * 100
      });
      tudo = tudo.concat(linhas);
      if (linhas.length < 100) break;
      if (pagina === 2) tudo._parcial = true;
    }
    return tudo;
  }

  for (var i = 0; i < ids.length; i++) {
    var id = ids[i];
    if (!porId[id]) continue;
    var serie;
    try { serie = await serieDe(id); }
    catch (e) { falhas++; estados[id].componentes.serie = estado(null, /timeout|abort/i.test(e.name + " " + e.message) ? "timeout" : "erro_rede"); continue; }
    if (!serie.length) continue;

    /* Último valor de cada mês. A série é ESPARSA (faltam dias), então não dá
       para assumir que o dia 30 existe — o último que existir no mês vale. */
    var fimDoMes = {};
    serie.forEach(function (l) {
      var quando = String(l.date || "").slice(0, 10);
      var mes = quando.slice(0, 7);
      var valor = l.reviewsCount;
      if (!mes || typeof valor !== "number" || !isFinite(valor) || valor < 0) return;
      if (!fimDoMes[mes] || quando >= fimDoMes[mes].quando) fimDoMes[mes] = { quando: quando, valor: valor };
    });

    var meses = Object.keys(fimDoMes).sort();
    estados[id].componentes.serie = estado(null, "ausente");
    var acumuladoCaiu = false;
    for (var k = 1; k < meses.length; k++) {
      var delta = fimDoMes[meses[k]].valor - fimDoMes[meses[k - 1]].valor;
      if (delta < 0) acumuladoCaiu = true;
      /* Delta negativo acontece de verdade: este acumulado já caiu de 364 para
         207 numa virada de ano (avaliação removida, troca de catálogo). Não é
         "menos avaliações naquele mês" — é dado que não dá para interpretar,
         então não vira barra. O primeiro mês também não vira: ele é a base. */
      if (delta > 0) porId[id].porMes[meses[k]] = delta;
    }
    /* TRAVA: a soma dos meses não pode passar o total.
       O acumulado desta fonte NÃO é monotônico — ele cai e volta a subir
       (avaliação removida, troca de catálogo, recontagem). Quando isso
       acontece, o delta positivo seguinte reconta o que já havia sido contado,
       e o gráfico soma mais avaliações do que o produto tem. Medido: 8 de 29
       anúncios, um deles com 82 no gráfico e total 0.

       Não dá para consertar o delta sem inventar critério, então a série
       inteira daquele anúncio é descartada e fica só o total — que é medido e
       não depende dessa aritmética. Gráfico que contradiz o próprio número é
       pior do que gráfico nenhum. */
    var mesesMontados = Object.keys(porId[id].porMes);
    var somaMeses = mesesMontados.reduce(function (s, m) { return s + porId[id].porMes[m]; }, 0);
    if (meses.length >= 2) {
      estados[id].componentes.serie = estado(somaMeses);
      estados[id].componentes.serie.serie = porId[id].porMes;
      if (serie._parcial) {
        estados[id].componentes.serie.estado = "parcial";
        estados[id].componentes.serie.motivo = "paginacao_parcial";
      }
    }
    if (acumuladoCaiu || (mesesMontados.length && somaMeses > porId[id].total)) {
      porId[id].porMes = {};
      porId[id].serieDescartada = acumuladoCaiu ? "acumulado da fonte diminuiu; serie nao interpretavel" :
        "a soma dos meses (" + somaMeses + ") passou o total (" + porId[id].total + ") — acumulado da fonte não é monotônico";
      estados[id].componentes.serie = estado(null,"resposta_invalida");
      incoerentes++;
    } else if (mesesMontados.length) {
      comSerie++;
    }
    await new Promise(function (r) { setTimeout(r, 120); });
  }

  if (falhas) console.log("  " + falhas + " anúncio(s) com falha na série");
  if (incoerentes) console.log("  " + incoerentes + " série(s) descartada(s): somavam mais que o total do anúncio");

  var itens = {};
  ids.forEach(function (id) { if (porId[id]) itens[id] = porId[id]; });

  var saida = {
    _nota: "Avaliações da JoomPulse, NÃO da API oficial do Mercado Livre — o " +
           "endpoint /reviews/item devolve 403 para aplicação não certificada " +
           "(verificado em 08/08/2026). Contagem e nota são dados reais do " +
           "cubo; a distribuição por estrela não existe nessa fonte.",
    fonte: "joompulse",
    quando: quando, pedido: meli.pedido,
    itens: itens, estados: estados, resumoDemanda: Demanda.resumir(Object.values(estados))
  };
  if (!opcoes.semGravar) { fs.mkdirSync(path.dirname(SAIDA), {recursive:true}); fs.writeFileSync(SAIDA,JSON.stringify(saida,null,2),"utf8"); }

  var comNota = Object.keys(itens).filter(function (k) { return itens[k].media != null; }).length;
  console.log("dados/fila/avaliacoes.json escrito · " + Object.keys(itens).length +
    " anúncios · " + comNota + " com nota · " + comSerie + " com série mensal");
  return saida;
}
module.exports = {main:main};
if (require.main === module) main().catch(function (e) {
  console.error("avaliacoes-pulse falhou: " + (e && e.message ? e.message : e));
  process.exit(1);
});
