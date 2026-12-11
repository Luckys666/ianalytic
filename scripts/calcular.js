/* ============================================================
   calcular.js — faz TODA a conta antes de qualquer agente olhar

   Medido em 19/07/2026: 84% das refutações gastavam esforço
   confirmando que a aritmética do propositor estava certa, e só
   14% acharam erro de preço de verdade. Isso é trabalho jogado
   fora — e some se o número já chegar pronto e garantido.

       node scripts/calcular.js [fila/jobs.json]

   Entra: resultados/<id>.json (do coleta.js) + fila/meli.json
   Sai:   calculado/<id>.json — mesma ficha, com os números feitos

   Os agentes recebem estes campos como DADO e são instruídos a
   NÃO reverificar. O julgamento deles fica todo na foto, que é
   onde estão 83% dos erros (ver [[filtros-que-funcionam]]).
   ============================================================ */

var fs = require("fs");
var path = require("path");
var ColetaFornecedor = require("../nucleo/coleta-fornecedor.js");

var RAIZ = path.join(__dirname, "..");
var SAIDA = path.join(RAIZ, "dados", "calculado");

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}
function arred(n) {
  return n == null ? null : Math.round(n * 100) / 100;
}

var meli = lerJson(path.join(RAIZ, "dados", "fila", "meli.json"));
var venda = {};
meli.produtos.forEach(function (p) { venda[p.id] = p; });

var jobs = lerJson(path.resolve(RAIZ, process.argv[2] || "dados/fila/jobs.json"));
fs.mkdirSync(SAIDA, { recursive: true });

var resumo = { produtos: 0, candidatos: 0, semCusto: 0, acimaDaVenda: 0, semVariante: 0 };

jobs.forEach(function (job) {
  var arq = path.join(RAIZ, "dados", "resultados", job.id + ".json");
  var r = ColetaFornecedor.ler(arq);
  var v = venda[job.id] || {};
  var precoVenda = v.menorPreco != null ? v.menorPreco : null;

  /* conferencia funcional (conferir-funcao.js / refinar-funcao.js) marca
     c.cortado nos candidatos de FUNCAO diferente do alvo (caixa de som x
     miniatura de carro; eixo flexivel x cabo). Eles saem da conta de custo
     aqui — e, por tabela, de calculado/, montar-escolhas e do painel. */
  var cands = (r.candidatos || []).filter(function (c) { return !c.cortado; }).map(function (c) {
    var vars = (c.variantes || []).filter(function (x) { return x.preco != null; });

    /* ARMADILHA MEDIDA EM 19/07: a variante mais barata quase nunca e o
       produto. Num fornecedor de parafusadeira, a mais barata era
       "Hand drill case" (maleta VAZIA) a R$26,06, enquanto a ferramenta
       comecava em R$61,76. Ordenar por ela enchia o topo da lista de
       acessorio avulso — maleta, carregador, escova de carvao, disco.

       Nao da para detectar acessorio por palavra-chave sem errar (ja
       reprovei filtro assim hoje). O que da e MEDIR: quando a mais barata
       fica muito abaixo da mediana das variantes, e sinal de acessorio.
       Sinal, nao veredito — quem decide e o agente, olhando a foto. */
    var ordenadas = vars.slice().sort(function (a, b) { return a.preco - b.preco; });
    var barata = ordenadas.length ? ordenadas[0] : null;
    var mediana = ordenadas.length
      ? ordenadas[Math.floor(ordenadas.length / 2)].preco : null;
    var alertaAcessorio = (barata && mediana && ordenadas.length >= 3)
      ? (barata.preco < mediana * 0.5) : false;

    /* a trava do pedido manda quando é maior que o lote da variante.
       Foi a origem de erro repetido: publicar o lote da variante como
       se fosse a entrada. Ver [[armadilhas-de-preco-joompro]]. */
    var loteVariante = barata && barata.minQtd != null ? barata.minQtd : null;
    var trava = c.travaUn != null ? c.travaUn : null;
    var loteReal = (trava != null && loteVariante != null)
      ? Math.max(trava, loteVariante)
      : (trava != null ? trava : loteVariante);

    var precoUn = barata ? barata.preco : (c.preco != null ? c.preco : null);
    var entrada = (precoUn != null && loteReal != null) ? arred(precoUn * loteReal) : null;

    /* margem: quanto sobra do preço de venda depois do custo unitário.
       unidadesPorVenda entra depois, quando o agente disser quantas
       peças formam UMA venda do anúncio (kit de 6 = 6). */
    var baseHonesta = (mediana != null ? mediana : precoUn);
    var margemPct = (baseHonesta != null && precoVenda)
      ? Math.round(((precoVenda - baseHonesta) / precoVenda) * 100) : null;

    return {
      indice: c.indice,
      productId: c.productId,
      url: c.url,
      titulo: c.titulo,
      img: c.img,

      /* ── CONTA FEITA — não reverificar ──
         ATENÇÃO: precoVarianteBarata NÃO é "o preço do produto". É o preço
         da variante mais barata, que pode ser acessório avulso. Quando
         alertaAcessorio=true, quase certamente é. Use precoMediano para ter
         noção do que a ferramenta custa nesse fornecedor. */
      precoVarianteBarata: arred(precoUn),
      precoMediano: arred(mediana),
      alertaAcessorio: alertaAcessorio,
      varianteBarata: barata ? barata.nome : null,
      varianteBarataImg: barata ? barata.img : null,
      loteDaVariante: loteVariante,
      travaDoPedido: trava,
      loteReal: loteReal,
      entradaMinima: entrada,
      margemPct: margemPct,
      /* NAO É CRITÉRIO DE EXCLUSÃO — é informação.
         A regra do cliente é explícita: "não parar por julgamento de margem;
         julgar se a margem compensa é decisão do cliente. Coletar, publicar,
         seguir. INCLUSIVE margem negativa" — o kit de 6 chaves saiu a −13%.
         Cheguei a instruir os agentes a pular esses candidatos e derrubei 48
         no lote de teste. Era regra inventada por mim, não do projeto.
         Ver [[pipeline-joom-pulse]]. */
      custoAcimaDaVenda: (precoUn != null && precoVenda != null && precoUn > precoVenda),

      /* faixa e variantes seguem inteiras para o agente julgar identidade */
      faixaMin: c.preco, faixaMax: c.precoMax,
      variantes: c.variantes || [],
      erro: c.erro || null
    };
  });

  var comCusto = cands.filter(function (c) { return c.precoVarianteBarata != null; });
  var acima = comCusto.filter(function (c) { return c.custoAcimaDaVenda; });

  resumo.produtos++;
  resumo.candidatos += cands.length;
  if (!comCusto.length) resumo.semCusto++;
  resumo.acimaDaVenda += acima.length;
  resumo.semVariante += cands.filter(function (c) { return !(c.variantes || []).length; }).length;

  fs.writeFileSync(path.join(SAIDA, job.id + ".json"), JSON.stringify({
    id: job.id,
    nome: job.nome,
    coleta: ColetaFornecedor.doResultado(r),
    venda: {
      preco: precoVenda,
      vendasMes: v.vendasMes,
      nota: v.nota,
      avaliacoes: v.avaliacoes
    },
    /* já ordenado do mais barato ao mais caro, e com os que não têm
       custo no fim — o agente lê de cima para baixo */
    candidatos: cands.sort(function (a, b) {
      /* ordem pela MEDIANA, nao pela mais barata: mediana representa o que a
         ferramenta custa nesse fornecedor e nao e puxada por acessorio avulso */
      var A = a.precoMediano != null ? a.precoMediano : a.precoVarianteBarata;
      var B = b.precoMediano != null ? b.precoMediano : b.precoVarianteBarata;
      if (A == null) return 1;
      if (B == null) return -1;
      return A - B;
    })
  }, null, 2), "utf8");
});

console.log("dados/calculado/ · " + resumo.produtos + " produtos · " + resumo.candidatos + " candidatos");
console.log("  produtos sem nenhum custo confirmado : " + resumo.semCusto);
console.log("  candidatos com custo acima da venda : " + resumo.acimaDaVenda + "  (margem negativa — PUBLICA-SE, nao exclui)");
console.log("  candidatos sem variante nomeada      : " + resumo.semVariante);

/* o painel lê a % de pedidos/<id>/progresso.json — ver scripts/etapa.js */
try {
  require("child_process").execFileSync(process.execPath,
    [path.join(__dirname, "etapa.js"), "roi",
     resumo.produtos + " produtos · " + resumo.candidatos + " candidatos com a conta pronta"],
    { stdio: "ignore" });
} catch (e) { /* progresso é cosmético: nunca derruba a esteira */ }
