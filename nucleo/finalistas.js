/* ============================================================
   nucleo/finalistas.js — QUEM vai à IA (corte 1, 13/11/2026)

   POR QUE ISTO EXISTE
   Na busca "escova churrasqueira" de 13/11, 860 candidatos de 60 produtos
   foram à conferência por foto (136 chamadas ao Fable 5, ~55% do custo da
   busca), e o painel publicou 9 produtos. Quase todo esse julgamento era de
   candidato que nunca ia virar card de qualquer jeito: margem que não fecha
   com o preço dele, produto sem a demanda mínima. Os cortes que dizem isso
   já existiam e não usam IA — só rodavam DEPOIS dela (montar-data.js).

   Aqui eles rodam ANTES:
     1. demanda   — o produto que o corte de visitas vai esconder não vai à IA
                    (só quando a visita foi medida e reprovada, e o produto não
                    tem anúncios irmãos que somariam demanda: com qualquer
                    dúvida, ele segue);
     2. léxico    — candidato que o léxico/tema cortou (`cortado`, `funcao:
                    "lixo"`) já não ia; continua não indo;
     3. margem    — com o preço do candidato, a mesma conta do painel
                    (calculo-ml.js via conta-do-produto.js) diz se a margem
                    de contribuição fecha o mínimo das Regras. Usa a opção MAIS
                    BARATA que não é peça avulsa pelo nome — o lado otimista:
                    quem não fecha nem assim não fecha com opção nenhuma;
     4. finalistas — dos que fecham, os mais baratos, em rodadas de 3 FOTOS
                    DIFERENTES (foto repetida é o mesmo julgamento, corte 6).
                    Se a rodada inteira reprovar na foto, vai a seguinte.

   O QUE NÃO MUDA
     · A ordem gravada em resultados/ — esta lista decide só quem a IA olha.
       "Nenhum consumidor a jusante reordena os fornecedores" continua valendo.
     · "Na dúvida, não entra": candidato que não foi à IA fica sem veredito, e
       com `exigirVisaoAprovada` (padrão) ele não vira destaque.
     · Todo corte vira contador: o resultado grava quantos ficaram de fora e
       por quê (`conferenciaFicha.foraDaIA`).

   Sem preço de venda (produto sem preço no meli.json) não há margem para
   medir: ninguém é cortado por margem, e a ordem é a do preço do candidato.
   Sem preço de candidato nenhum no produto (dado antigo, teste), vale a ordem
   da semelhança visual da busca.
   ============================================================ */

"use strict";

var fs = require("fs");
var path = require("path");
var CalculoML = require("./calculo-ml.js");
var ContaDoProduto = require("./conta-do-produto.js");
var Variante = require("./variante.js");
var Regras = require("./regras.js");

function lerJson(p, padrao) {
  try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }
  catch (e) { return padrao; }
}

/* Quantos candidatos por rodada, e quantas rodadas no máximo.
   Até 13/11: 3 por rodada, 3 rodadas (o Fable custava ~US$ 0,05 por foto).
   RODADA 3 DOS CORTES (14/11/2026): 10 por rodada, 2 rodadas. Lucas: "o ponto
   é o custo por tentativa diminuir. com certeza com mais tentativas por
   produto com um custo mais barato vamos achar mais coisa." No Haiku, numa
   folha de contato, cada foto custa ~US$ 0,0002: olhar 10 de uma vez custa
   menos que olhar 3 no Fable, e o produto ganha mais chances de achar
   fornecedor. A segunda rodada só vai quando a primeira não achou nenhum
   fornecedor que serve (conferir-candidatos.js). */
function numeroEnv(nome, padrao, minimo) {
  var n = Regras.comoNumero(process.env[nome]);
  return n !== null && n >= minimo ? Math.floor(n) : padrao;
}
var POR_RODADA = numeroEnv("JOOM_FINALISTAS_POR_RODADA", 10, 1);
var MAX_RODADAS = numeroEnv("JOOM_FINALISTAS_RODADAS", 2, 1);

/* O custo otimista do candidato: a opção mais barata que não é peça avulsa
   pelo nome; sem opção legível, o preço mínimo do fornecedor. */
function custoOtimista(c, ficha) {
  /* o mesmo texto que a regra de peça usa (sem acento, com o "o que é"):
     "Cabeçote" no anúncio é "cabecote" para ela (rodada 8 da revisão) */
  var anuncio = Variante.textoDoAnuncio(ficha);
  var ops = (c.variantes || []).filter(function (v) {
    return v && typeof v.preco === "number" && isFinite(v.preco) && v.preco > 0;
  }).sort(function (a, b) { return a.preco - b.preco; });
  var semPeca = ops.filter(function (v) { return !Variante.ehPecaAvulsa(v.nome, anuncio); });
  if (semPeca.length) return semPeca[0].preco;
  if (ops.length) return ops[0].preco;
  return typeof c.preco === "number" && isFinite(c.preco) && c.preco > 0 ? c.preco : null;
}

/* Os parâmetros da conta deste produto — peso informado e comissão medida
   quando há; senão os padrões da Memória de custos. É a mesma porta do
   montar-data (ContaDoProduto.parametros). */
/* `candidato` (opcional): os parâmetros DELE — o peso que o fornecedor
   declara e o kit do anúncio, como o painel faz (ContaDoProduto.medidoDo →
   parametros). Revisão do PR #162, rodada 5: sem o peso declarado, a parada
   via 51,55% onde o painel, com o pacote de 11 kg, via 17,95%. */
/* A comissão medida só vale se for DESTA busca — a mesma régua do
   montar-data (medicaoDestaBusca): de outro pedido, ou mais velha que a fila,
   é descartada e vale a da Memória de custos (rodada 9 da revisão). */
function comissoesDestaBusca(raiz) {
  var meta = lerJson(path.join(raiz, "dados", "fila", "comissoes.json"), null);
  if (!meta) return {};
  var meli = lerJson(path.join(raiz, "dados", "fila", "meli.json"), {}) || {};
  var carimbo = meta.geradoEm || meta.quando || null;
  if (meta.pedido && meli.pedido && String(meta.pedido) !== String(meli.pedido)) return {};
  if (carimbo && meli.geradoEm && String(carimbo) < String(meli.geradoEm)) return {};
  return meta.itens || {};
}

function cfgDoProduto(raiz, id, candidato, nomeAnuncio) {
  var Custos = require("./custos.js");
  var custos = Custos.lerCustos();
  var pesos = Custos.lerPesosInformados() || {};
  var comissoes = comissoesDestaBusca(raiz);
  var com = comissoes[id];
  var comissaoPct = com && typeof com.pct === "number" ? com.pct : null;   /* o mesmo campo do montar-data */
  var medido = { pesoKg: pesos[id], comissaoPct: comissaoPct };
  if (candidato) {
    var Kit = require("../scripts/kit-parser.js");
    medido.pesoDeclarado = candidato.pesoDeclarado || null;
    medido.kitSuspeito = Kit.unidadesPorVenda(nomeAnuncio || "") || Kit.indicioDeQuantidade(nomeAnuncio || "");
  }
  return ContaDoProduto.parametros(custos, medido).cfg;
}

/* A demanda deste produto reprova com certeza? Só "sim" quando a visita foi
   medida nesta busca, ficou abaixo do mínimo e o produto não tem irmãos que
   somariam demanda no montar-data. Qualquer outra coisa: segue para a IA. */
function demandaReprovada(raiz, produto, meli) {
  try {
    var Demanda = require("./demanda.js");
    if (produto && produto.irmaos > 0) return false;
    var env = lerJson(path.join(raiz, "dados", "fila", "visitas.json"), null);
    if (!env) return false;
    var min = Regras.numero("JOOM_MIN_VISITAS_DIA", "minVisitasDia", 5) * 30;
    var e = Demanda.doEnvelope(env, produto.id, "visitas30d", { pedido: meli && meli.pedido, geradoEm: meli && meli.geradoEm });
    return Demanda.decidirCorte(e, min).aprovacao === "reprovada";
  } catch (e) {
    return false;
  }
}

/* A fila de quem a IA olha, num produto. Devolve:
     { fila: [candidato...]  na ordem em que irão à IA (rodadas de POR_RODADA),
       fora: { lexico, semMargem, semPreco },
       demandaReprovada: bool, precoVenda, minimoPct } */
function filaDoProduto(raiz, res, ficha, opcoes) {
  opcoes = opcoes || {};
  var meli = opcoes.meli || lerJson(path.join(raiz, "dados", "fila", "meli.json"), { produtos: [] });
  var produto = (meli.produtos || []).filter(function (p) { return p.id === res.id; })[0] || { id: res.id };
  var precoVenda = typeof produto.menorPreco === "number" && produto.menorPreco > 0 ? produto.menorPreco : null;
  var minimo = Regras.numero("JOOM_MIN_CONTRIBUICAO_PCT", "minContribuicaoPct", 25);
  var r = { fila: [], fora: { lexico: 0, semMargem: 0, semPreco: 0 },
    demandaReprovada: false, precoVenda: precoVenda, minimoPct: minimo };
  /* a mesma régua para um custo qualquer — a conferência usa com o preço da
     opção CONFIRMADA, para decidir se o fornecedor serve (revisão do PR #162) */
  var cfgFecha = null;
  /* A PARADA: o fornecedor serve, com QUALQUER escolha que o painel faça?
     Em vez de copiar a conta do painel peça por peça (piso, medida, kit,
     quantidade a confirmar, peso declarado ou padrão — cada uma achada numa
     rodada da revisão do PR #162), a margem é medida no PIOR caso: a pior
     opção, o pior extremo de quantidade (custoDeEntrega e a alternativa) e o
     pior dos dois pesos (o padrão e o que o fornecedor declara). Se fecha no
     pior, fecha no painel. Se não, vai mais uma rodada — nunca um produto
     sem fornecedor. */
  r.fechaNoPiorCaso = function (candidato, opcoes) {
    if (precoVenda == null) return true;               /* sem venda não há margem a medir */
    if (!opcoes || !opcoes.length) return false;
    var nome = res.nome || (ficha && ficha.nome) || "";
    var cfgs = [cfgFecha || (cfgFecha = cfgDoProduto(raiz, res.id))];
    if (candidato && candidato.pesoDeclarado) cfgs.push(cfgDoProduto(raiz, res.id, candidato, nome));
    var Kit = require("../scripts/kit-parser.js");
    var pior = Infinity;
    opcoes.forEach(function (o) {
      var e = ContaDoProduto.custoDeEntrega(o.preco, Kit.unidadesPorVenda(nome) || Kit.indicioDeQuantidade(nome),
        Kit.quantidadeDaVariante(o.nome || ""), Kit.quantidadeAmbigua(nome));
      var custos = [e.custo, e.alternativa && e.alternativa.custo].filter(function (x) {
        return typeof x === "number" && isFinite(x) && x > 0;
      });
      if (!custos.length) { pior = -Infinity; return; }
      custos.forEach(function (custo) {
        cfgs.forEach(function (cfg) {
          var m = CalculoML.avaliar(precoVenda, custo, cfg).margemContribuicaoPct;
          pior = Math.min(pior, typeof m === "number" && isFinite(m) ? m : -Infinity);
        });
      });
    });
    /* o mínimo INTEIRO, como o painel (montar-data.js: contrib < mínimo = fora).
       Folga de arredondamento aqui encerrava a rodada com fornecedor que o
       painel descarta (revisão do PR #162, rodada 11). */
    return pior >= minimo;
  };

  if (demandaReprovada(raiz, produto, meli)) { r.demandaReprovada = true; return r; }

  var julgaveis = (opcoes.candidatos || res.candidatos || []).filter(function (c) {
    if (c.cortado || c.funcao === "lixo") { r.fora.lexico++; return false; }
    return true;
  });

  var algumPreco = julgaveis.some(function (c) { return custoOtimista(c, ficha) != null; });
  if (!algumPreco) {
    /* sem preço nenhum: a ordem da semelhança visual da busca */
    r.fila = julgaveis.slice().sort(function (a, b) {
      return (a.rankVisual != null ? a.rankVisual : 1e9) - (b.rankVisual != null ? b.rankVisual : 1e9);
    });
    return r;
  }

  var cfg = precoVenda != null ? cfgDoProduto(raiz, res.id) : null;
  var comCusto = [];
  julgaveis.forEach(function (c) {
    var custo = custoOtimista(c, ficha);
    if (custo == null) { r.fora.semPreco++; return; }
    if (cfg) {
      /* na ENTRADA o lado otimista: a melhor margem entre o peso padrão e o que
         o fornecedor declara (o declarado leve não pode cortar quem fecha) */
      var m = Math.max(CalculoML.avaliar(precoVenda, custo, cfg).margemContribuicaoPct,
        c.pesoDeclarado ? CalculoML.avaliar(precoVenda, custo, cfgDoProduto(raiz, res.id, c, res.nome || (ficha && ficha.nome))).margemContribuicaoPct : -Infinity);
      if (!(typeof m === "number" && isFinite(m)) || m < minimo - 0.01) { r.fora.semMargem++; return; }
    }
    comCusto.push({ c: c, custo: custo });
  });
  r.fila = comCusto.sort(function (a, b) {
    return a.custo - b.custo ||
      ((a.c.rankVisual != null ? a.c.rankVisual : 1e9) - (b.c.rankVisual != null ? b.c.rankVisual : 1e9));
  }).map(function (x) { return x.c; });
  return r;
}

/* Corta a fila em rodadas de POR_RODADA FOTOS DIFERENTES. `chaveDaFoto(c)`
   diz qual é a foto (o hash do arquivo, corte 6); candidatos com a mesma foto
   de um finalista vão junto com ele e herdam o veredito, sem ocupar vaga. */
function rodadas(fila, chaveDaFoto, porRodada, maxRodadas) {
  porRodada = porRodada || POR_RODADA;
  maxRodadas = maxRodadas || MAX_RODADAS;
  var grupos = [], porChave = {};
  fila.forEach(function (c) {
    var k = chaveDaFoto(c);
    if (k != null && porChave[k]) { porChave[k].membros.push(c); return; }
    var g = { rep: c, membros: [c] };
    if (k != null) porChave[k] = g;
    grupos.push(g);
  });
  var out = [];
  for (var i = 0; i < grupos.length && out.length < maxRodadas; i += porRodada) {
    out.push(grupos.slice(i, i + porRodada));
  }
  return { rodadas: out, grupos: grupos.length };
}

module.exports = {
  filaDoProduto: filaDoProduto,
  rodadas: rodadas,
  custoOtimista: custoOtimista,
  demandaReprovada: demandaReprovada,
  POR_RODADA: POR_RODADA,
  MAX_RODADAS: MAX_RODADAS
};
