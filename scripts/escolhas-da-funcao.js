/* ============================================================
   escolhas-da-funcao.js — gera fila/escolhas.json a partir da CONFERÊNCIA
   FUNCIONAL, sem a conferência dupla de agentes.

   Para cada produto de fila/meli.json: lê calculado/<id>.json (candidatos
   com preço/variante, já sem os c.cortado) + resultados/<id>.json (funcao do
   léxico + visaoMatch do refino de VISÃO Fable). Ordena os sobreviventes pela
   VISÃO (quem o Fable aprovou primeiro; ver o sort abaixo) e, dentro disso,
   por rankVisual (semelhança visual da JoomPro). Pega os 3 como fornecedores.

       node scripts/escolhas-da-funcao.js

   Substitui o montar-escolhas.js (legado, do workflow de 22 agentes).
   ============================================================ */

var fs = require("fs");
var path = require("path");
var RAIZ = path.join(__dirname, "..");
function lerJson(p) { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }

var meli = lerJson(path.join(RAIZ, "dados", "fila", "meli.json"));

var Kit = require("./kit-parser.js");
var Lexico = require("./funcao-lexico.js");
var Regras = require("../nucleo/regras.js");

/* Quantos fornecedores vão para o card. Era `slice(0, 3)` cravado aqui, o que
   deixava a regra "Fornecedores por card" da aba Regras sem efeito nenhum:
   o cliente punha 10, salvava, e continuava vendo 3 — o corte real acontecia
   antes de qualquer um ler o config. */
var MAX_FORN = Regras.numero("JOOM_MAX_FORNECEDORES", "maxFornecedoresPorCard", 3);

var produtos = [], semCusto = [];
meli.produtos.forEach(function (p) {
  var calcP = path.join(RAIZ, "dados", "calculado", p.id + ".json");
  var resP = path.join(RAIZ, "dados", "resultados", p.id + ".json");
  if (!fs.existsSync(calcP) || !fs.existsSync(resP)) { semCusto.push(p.id); return; }
  var calc = lerJson(calcP), res = lerJson(resP);

  /* função + rankVisual + visaoMatch + conferência por índice (do resultado) */
  var meta = {};
  (res.candidatos || []).forEach(function (c) {
    meta[c.indice] = {
      funcao: c.funcao || "indefinido",
      rankVisual: c.rankVisual != null ? c.rankVisual : 999,
      visaoMatch: c.visaoMatch,
      visaoRank: c.visaoRank,
      /* o título vem junto para o desempate por MATERIAL lá embaixo: sem ele o
         script só conhece preço e rank, e não tem como saber que o candidato
         de R$ 0,20 é de liga e o alvo é prata 925. */
      titulo: c.titulo || "",
      /* o que a ficha exigiu e o candidato não tem — é o que o card mostra
         quando explica por que um fornecedor mais barato foi descartado */
      conferencia: c.conferencia || null
    };
  });

  var cands = (calc.candidatos || []).map(function (c) {
    var m = meta[c.indice] || { funcao: "indefinido", rankVisual: 999 };
    /* ── escolha da VARIANTE (BUG de 21/07 corrigido) ─────────────────
       A variante mais barata quase nunca é o produto: num anúncio de
       capacete a de piso costuma ser lente/viseira/gancho/boné avulso
       (deu R$336 → R$0,96 = margem falsa). calcular.js JÁ avisa isso
       ("precoVarianteBarata NÃO é o preço do produto; use precoMediano")
       e a 1ª versão deste script não respeitou.

       Regra auto-contida (NÃO depende do flag alertaAcessorio, que só
       dispara com ≥3 variantes e deixaria passar produto+acessório com 2):
       DERRUBA toda variante de PISO (preço < metade da mediana das
       variantes = acessório avulso) e fica com a mais barata que sobra
       (o produto real mais barato → melhor margem honesta). Universal:
       usa só a distribuição de preços do próprio fornecedor. */
    var vars = (c.variantes || []).filter(function (v) { return v.preco != null; })
      .sort(function (a, b) { return a.preco - b.preco; });
    var escolhida = null;
    if (vars.length) {
      var mediana = c.precoMediano != null ? c.precoMediano : vars[Math.floor(vars.length / 2)].preco;
      var piso = mediana * 0.5;
      var sao = vars.filter(function (v) { return v.preco >= piso; });
      escolhida = sao[0] || vars[Math.floor(vars.length / 2)] || vars[0];
    }
    /* LOTE E ENTRADA SAEM DA VARIANTE ESCOLHIDA, não da mais barata.
       O calcular.js computa loteReal/entradaMinima sobre `barata` (a primeira
       da lista ordenada por preço), mas o `escolhida` acima é OUTRA variante
       sempre que a mais barata for de piso (acessório avulso). Usar os campos
       do calculado direto fazia o card mostrar o PREÇO de uma variante com o
       LOTE e a ENTRADA de outra — números que não fecham entre si, e o tipo de
       erro que ninguém percebe porque cada um, sozinho, parece plausível.
       (Era a regra do montar-escolhas.js, perdida quando ele foi deletado; o
       comentário original dizia "publicar o lote da variante como se fosse a
       entrada já foi erro repetido".) */
    var trava = c.travaDoPedido != null ? c.travaDoPedido : null;
    var loteVar = escolhida && escolhida.minQtd != null ? escolhida.minQtd : null;
    var loteReal = (trava != null && loteVar != null) ? Math.max(trava, loteVar)
                 : (trava != null ? trava : loteVar);
    var entrada = (escolhida && escolhida.preco != null && loteReal != null)
      ? Math.round(escolhida.preco * loteReal * 100) / 100 : null;

    /* Faixa de preço entre as variantes. O card precisa dela porque a regra
       nº 1 do projeto é que o preço publicado é o PISO de uma faixa, não o
       preço — um produto tinha 77 variantes de R$ 0,32 a R$ 2,67 e o card
       dizia R$ 0,56. O app.js já renderiza este campo; ninguém o produzia. */
    var precos = vars.map(function (v) { return v.preco; })
                     .filter(function (x) { return x != null; });
    var degraus = null;
    if (precos.length > 1) {
      var min = Math.min.apply(null, precos);
      var max = Math.max.apply(null, precos);
      if (max > min) {
        degraus = "R$ " + min.toFixed(2).replace(".", ",") +
                  " a R$ " + max.toFixed(2).replace(".", ",") +
                  " entre as " + vars.length + " variantes";
      }
    }

    return {
      indice: c.indice, funcao: m.funcao, rankVisual: m.rankVisual, visaoMatch: m.visaoMatch, visaoRank: m.visaoRank,
      conferencia: m.conferencia,
      /* material DECLARADO no título do fornecedor (null = não declarou) */
      material: Lexico.materialDe(m.titulo),
      valor: escolhida ? escolhida.preco : (c.precoVarianteBarata != null ? c.precoVarianteBarata : null),
      variante: escolhida ? escolhida.nome : (c.varianteBarata || null),
      variantes: c.variantes || [],
      moqUn: loteReal,
      entradaMin: entrada,
      degraus: degraus,
      alertaAcessorio: !!c.alertaAcessorio,
      /* recuperada = derrubei a variante de piso (não é a mais barata crua) */
      recuperada: !!(escolhida && vars.length && escolhida.preco !== vars[0].preco)
    };
  }).filter(function (c) { return c.valor != null; });

  /* FIDELIDADE À FOTO (pedido do cliente, 21/07): o destaque é o fornecedor
     mais PARECIDO com a foto do anúncio. NÃO reordeno por preço (isso
     enterrava o match certo) NEM pela classe do léxico ("exato" dá falso-
     positivo). Ordem:
       1º VISÃO — se o refino de visão já rodou, quem ELA aprovou (visaoMatch
          true) vem primeiro; desconhecido no meio; reprovado (false) por
          último. A visão acerta o DETALHE que o rankVisual erra (tampa lisa
          × grade; cuba × válvula). Ver [[refinar-visao]].
       2º DENTRO dos aprovados, a ORDEM DA VISÃO (visaoRank) — o mais IDÊNTICO
          primeiro. O rankVisual da JoomPro é furado no detalhe fino (pôs
          grade acima de tampa lisa), então NÃO se usa ele p/ ordenar os
          aprovados; usa-se o ranking que a própria visão deu (opção A de
          verdade). Fora dos aprovados, cai em rankVisual.
     Se a visão ainda não rodou (visaoMatch undefined em todos), cai em
     rankVisual puro (comportamento anterior). O léxico já cortou o LIXO; a
     regra de MARGEM no painel descarta quem não compensa. */
  /* PREÇO ENTRA COMO SEGUNDO CRITÉRIO (09/08/2026, a pedido do Lucas).
     A regra de 21/07 — "não reordeno por preço" — continua valendo no que ela
     protegia: preço NÃO promove ninguém de nível. O match segue mandando, e um
     fornecedor que a visão reprovou não passa na frente de um aprovado por ser
     mais barato. O que muda é o desempate DENTRO do mesmo nível: entre dois
     fornecedores que a visão diz ser o MESMO produto, o mais barato é
     objetivamente o melhor, e ordenar por semelhança ali era escolher entre
     idênticos por um critério que não decide nada.
     `rankVisual` fica como último desempate, para a ordem não virar aleatória
     quando dois têm o mesmo preço. */
  /* MATERIAL IGUAL VEM ANTES DE MATERIAL DESCONHECIDO (13/08/2026).
     Numa joia o metal É o produto, e o léxico só corta como lixo quando os
     DOIS lados declaram materiais diferentes — candidato que não declara nada
     vira "indefinido" e segue, porque título incompleto não prova nada. Essa
     regra foi escrita contando com o refino de visão logo atrás para desempatar.

     Sem o refino ligado, porém, a ordenação abaixo cai em PREÇO puro, e o mais
     barato costuma ser justamente o que não declara material. Medido na busca
     "berloque separador": 7 dos 9 fornecedores em destaque eram "indefinido" —
     ninguém tinha julgado, e um alvo de ouro 18k acabou representado por uma
     "Nova Presilha de Cabelo Pequena com Trança".

     Isto NÃO corta ninguém: quem não declara continua na lista, e a regra de
     21/07 ("preço não promove ninguém de nível") segue valendo. O que muda é
     que um fornecedor que DECLARA o mesmo metal do anúncio não perde o posto
     de destaque para um desconhecido mais barato — e é o destaque que define a
     margem que aparece no card. Quando o alvo não declara metal, o tier é 0
     para todos e nada aqui interfere. */
  var matAlvo = Lexico.materialDe(p.nome);
  function tierMaterial(c) {
    if (!matAlvo) return 0;
    if (!c.material) return 1;
    return c.material === matAlvo ? 0 : 2;
  }
  function tierVisao(c) { return c.visaoMatch === true ? 0 : (c.visaoMatch === false ? 2 : 1); }
  function preco(c) { return c.valor != null ? c.valor : Infinity; }
  cands.sort(function (a, b) {
    var d = tierVisao(a) - tierVisao(b);
    if (d !== 0) return d;
    var dm = tierMaterial(a) - tierMaterial(b);
    if (dm !== 0) return dm;
    var pp = preco(a) - preco(b);
    if (pp !== 0) return pp;
    return a.rankVisual - b.rankVisual;
  });

  if (!cands.length) { semCusto.push(p.id); return; }

  /* TODOS vão para o card, não os 3 primeiros.
     O corte aqui era definitivo: os outros 32 candidatos da busca sumiam do
     arquivo e não havia como olhá-los sem rodar tudo de novo. Agora
     `maxFornecedoresPorCard` diz quantos o painel MOSTRA de cara — o resto fica
     atrás do "ver o restante". Guardar é barato; recoletar não é.
     O teto alto existe só para uma busca anômala não gerar um data.js gigante. */
  var TETO = parseInt(process.env.JOOM_TETO_FORNECEDORES, 10) || 60;
  var fornecedores = cands.slice(0, TETO).map(function (c) {
    var pos = c.variantes.findIndex(function (v) { return v.nome === c.variante; });
    return {
      indice: c.indice, valor: c.valor, variante: c.variante,
      variantePos: pos >= 0 ? pos + 1 : null, varianteDe: c.variantes.length || null,
      /* MULTIPLICADOR DE KIT — fica em 1, e isso é uma limitação conhecida, não
         um valor apurado. Ele deveria ser alvoEntrega/entrega: quantas unidades
         UMA venda do anúncio entrega, dividido por quantas ESTE fornecedor
         entrega por peça. No fluxo antigo quem respondia isso era o agente,
         olhando o anúncio e a página do fornecedor; a conferência automática não
         tem essa informação em lugar nenhum, e inventá-la por heurística de
         título já errou antes ("M6*25 (24 sets)" passou por um filtro de "24").
         Consequência real: anúncio de kit contra fornecedor que vende avulso tem
         o custo SUBESTIMADO em N×. Por isso o campo `kitSuspeito` abaixo — em
         vez de fingir que 1 está certo, o card avisa que a conta assume 1:1. */
      entrega: 1, multiplicador: 1, custoEfetivo: c.valor,
      kitSuspeito: Kit.unidadesPorVenda(p.nome),
      moqUn: c.moqUn, moqValor: c.entradaMin != null ? c.entradaMin : (c.moqUn && c.valor ? Math.round(c.moqUn * c.valor) : null),
      degraus: c.degraus,
      funcao: c.funcao, varianteRecuperada: c.recuperada, visaoMatch: c.visaoMatch,
      /* o que faltou para este candidato ser o produto — vai inteiro ao card */
      conferencia: c.conferencia || null,
      /* indefinido = Haiku ainda não confirmou; recuperada = pulei a variante
         de piso (acessório) por heurística; naoConferido cai se a VISÃO aprovou */
      naoConferido: c.visaoMatch === true ? false : (c.funcao === "indefinido" || c.recuperada)
    };
  });
  produtos.push({ id: p.id, nome: p.nome, fornecedores: fornecedores });
});

var escolhas = {
  pedido: meli.pedido, geradoEm: new Date().toISOString(),
  origem: "conferencia-funcional",
  produtos: produtos, semCusto: semCusto, refazer: []
};
fs.writeFileSync(path.join(RAIZ, "dados", "fila", "escolhas.json"), JSON.stringify(escolhas, null, 2), "utf8");
console.log("escolhas.json · " + produtos.length + " produtos com fornecedor · " + semCusto.length + " sem custo");
var porFuncao = { exato: 0, variacao: 0, indefinido: 0 };
produtos.forEach(function (p) { (p.fornecedores[0] && porFuncao[p.fornecedores[0].funcao] != null) && porFuncao[p.fornecedores[0].funcao]++; });
console.log("  fornecedor #1 por função: " + porFuncao.exato + " exato · " + porFuncao.variacao + " variação · " + porFuncao.indefinido + " indefinido(Haiku pendente)");
