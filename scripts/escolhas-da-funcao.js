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
var Medida = require("./medida-parser.js");
var Variante = require("../nucleo/variante.js");
var Regras = require("../nucleo/regras.js");
var ColetaFornecedor = require("../nucleo/coleta-fornecedor.js");

/* Quantos fornecedores vão para o card. Era `slice(0, 3)` cravado aqui, o que
   deixava a regra "Fornecedores por card" da aba Regras sem efeito nenhum:
   o cliente punha 10, salvava, e continuava vendo 3 — o corte real acontecia
   antes de qualquer um ler o config. */
var MAX_FORN = Regras.numero("JOOM_MAX_FORNECEDORES", "maxFornecedoresPorCard", 3);

/* A faixa de preço de um fornecedor que não listou as opções: { min, max }.
   Só a faixa de UM preço (máximo igual ao mínimo) não tem opção a errar e dá
   null. Sem o máximo, ninguém sabe se há outras opções: { min, max: null },
   e a opção fica a confirmar ("não sei o teto" não é "um preço só"). Com
   lista de opções, null. Ver `opcoesSemLista` abaixo. */
function faixaSemLista(c) {
  if ((c.variantes || []).length) return null;
  var min = c.faixaMin, max = c.faixaMax;
  if (!(typeof min === "number" && isFinite(min) && min > 0)) return null;
  var maxConhecido = typeof max === "number" && isFinite(max) && max > 0;
  if (maxConhecido && max <= min) return null;
  return { min: min, max: maxConhecido ? max : null };
}

var produtos = [], semCusto = [], falhasFornecedor = [];
/* o que a medida do anúncio fez com os fornecedores — vai para o log */
var porMedida = { anuncios: 0, casa: 0, outra: 0, sem: 0, semPreco: 0 };
/* o que a leitura do nome das opções fez com os fornecedores — idem */
var porVariante = { confirmada: 0, duvida: 0, nenhuma: 0, semConferir: 0 };
meli.produtos.forEach(function (p) {
  var calcP = path.join(RAIZ, "dados", "calculado", p.id + ".json");
  var resP = path.join(RAIZ, "dados", "resultados", p.id + ".json");
  var calc = ColetaFornecedor.ler(calcP), res = ColetaFornecedor.ler(resP);
  var coleta = ColetaFornecedor.doResultado(res) || ColetaFornecedor.doResultado(calc);
  if (calc.falhaLeitura) coleta = ColetaFornecedor.doResultado(calc);
  if (coleta) falhasFornecedor.push(Object.assign({ id: p.id, nome: p.nome }, coleta));
  if (coleta && coleta.estado === "falha") calc.candidatos = [];
  /* a medida que o título do anúncio declara (115 mm, 4.1/2", 500 ml), ou null */
  var alvoMedida = Medida.doAnuncio(p.nome);
  if (alvoMedida) porMedida.anuncios++;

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
      conferencia: c.conferencia || null,
      /* quais opções deste fornecedor a conferência disse serem o produto
         (conferir-candidatos.js → nucleo/variante.js); ausente = ninguém leu */
      variantesConferidas: c.variantesConferidas || null,
      /* em quais fotos da busca este fornecedor apareceu (1 = a principal) */
      vistoEm: Array.isArray(c.vistoEm) ? c.vistoEm : null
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
    var vars = (c.variantes || []).filter(function (v) { return typeof v.preco === "number" && isFinite(v.preco) && v.preco > 0; })
      .sort(function (a, b) { return a.preco - b.preco; });
    /* ── A MEDIDA DO ANÚNCIO VEM ANTES DO PREÇO (01/10/2026) ──────────────
       Na busca real "disco de corte", o card de um anúncio de 115 mm usou a
       variante de 107 mm do mesmo fornecedor (107/115/125/180), porque a
       regra acima só olhava preço. Quando o anúncio declara medida, a escolha
       fica entre as variantes DESSA medida. O piso protege contra acessórios;
       uma série uniforme de tamanhos pode usar a opção menor abaixo do piso. Se as
       variantes dizem outra medida e nenhuma diz a do anúncio, o fornecedor
       segue marcado (`medida.status: "outra"`), e o montar-data.js o tira do
       destaque, com o motivo. Ver scripts/medida-parser.js. */
    /* ── O NOME DA OPÇÃO VEM ANTES DO PREÇO (11/11/2026) ──────────────────
       A regra de piso acima adivinha o que é acessório pela distribuição de
       preços, e erra quando os acessórios são a maioria: com luvas a R$ 5,54,
       esponja e escova avulsas a R$ 18,33 e o aparelho a R$ 106, a mediana é
       a da esponja, e foi ela que virou o custo de uma escova elétrica — com
       margem de 38,3% e o selo de foto conferida.

       Quando a conferência leu os nomes (variantesConferidas), a escolha fica
       ENTRE AS OPÇÕES QUE ELA DISSE SEREM O PRODUTO. O piso de preço CONTINUA
       valendo, agora calculado só sobre as confirmadas: é a segunda barreira
       para quando o nome não diz nada ("A", "B", "Style 1") e o modelo
       confirma todas — a viseira de R$ 0,96 ao lado do capacete de R$ 336
       fica abaixo de metade da mediana das confirmadas e não vira custo. Se a conferência rodou e não
       confirmou nenhuma, o fornecedor segue marcado (`varianteConferida`) e o
       montar-data.js o tira da conta, com o motivo — na dúvida, não entra.
       Sem conferência, tudo abaixo é a regra de antes. Ver nucleo/variante.js. */
    var todasAsVariantes = vars;
    var decisaoVariante = Variante.decidir(vars, m.variantesConferidas);
    if (decisaoVariante.status) porVariante[decisaoVariante.status]++;
    else if (m.visaoMatch === true && vars.length > 1) porVariante.semConferir++;
    var opcaoConfirmada = decisaoVariante.status === "confirmada";
    if (opcaoConfirmada) vars = decisaoVariante.confirmadas;
    var medianaGeral = opcaoConfirmada ? vars[Math.floor(vars.length / 2)].preco
      : c.precoMediano != null ? c.precoMediano : vars.length ? vars[Math.floor(vars.length / 2)].preco : null;
    var pisoGeral = medianaGeral * 0.5;
    var semAcessorios = vars.filter(function (v) { return v.preco >= pisoGeral; });
    var medida = Medida.conferir(alvoMedida, vars, c.titulo);
    if (medida && medida.status === "casa" && medida.variantes) {
      function normalizarNomeDeMedidas(nome) {
        return String(nome||"").replace(/(\d(?:\s*(?:mm|cm|ml|l|pol|inch|inches))?)\s*[x×*]\s*(?=\d)/gi,"$1 ").replace(/(?<!\p{L})m(?=\d)/giu,"");
      }
      function assinaturaDaSerie(nome) {
        return normalizarNomeDeMedidas(nome).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\d+(?:[.,]\d+)?/g," ").replace(/\b(?:mm|cm|ml|litros?|polegadas?|inches|inch|pol|l)\b/g, "").replace(/[^a-z ]/g," ").replace(/\s+/g," ").trim();
      }
      var assinaturas = vars.map(function(v){return assinaturaDaSerie(v.nome);});
      var soMedidas = assinaturas.every(function(t){return !t;});
      var cabecaAlvo = assinaturaDaSerie(p.nome).replace(/^(?:kit|jogo|conjunto)\s+(?:de\s+|com\s+)?/,"").split(" ")[0].replace(/s$/,"");
      var cabecaVariante = (assinaturas[0] || "").split(" ")[0].replace(/s$/,"");
      var mesmaSerie = soMedidas || (cabecaAlvo === cabecaVariante && assinaturas[0] && assinaturas.every(function(t){return t === assinaturas[0];}));
      var compativeis = medida.variantes.filter(function (v) {
        return v.preco >= pisoGeral || mesmaSerie;
      });
      if (compativeis.length) medida.variantes = compativeis;
      else medida = {alvo:medida.alvo, status:"sem", por:null, variantes:semAcessorios.filter(function(v){ return Medida.conferir(alvoMedida,[v],null).status === "sem"; })};
    }
    if (medida && medida.status === "sem-preco") porMedida.semPreco++;
    else if (medida) porMedida[medida.status]++;
    var pool = medida && medida.variantes ? medida.variantes : semAcessorios;
    var escolhida = null;
    if (pool.length) {
      var mediana = medianaGeral;
      var piso = medida && medida.status === "casa" ? 0 : pisoGeral;
      var sao = pool.filter(function (v) { return v.preco >= piso; });
      escolhida = sao[0] || (medida && medida.status === "sem" ? null : (pool[Math.floor(pool.length / 2)] || pool[0]));
    }
    if (medida && !escolhida && vars.length) {
      medida = {alvo:medida.alvo, status:"sem-preco", por:null, motivo:"nenhuma variante utilizável com preço para a medida do anúncio"};
      porMedida.semPreco++;
      if (porMedida.sem > 0) porMedida.sem--;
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
    var precos = todasAsVariantes.map(function (v) { return v.preco; })
                     .filter(function (x) { return x != null; });
    var degraus = null;
    if (precos.length > 1) {
      var min = Math.min.apply(null, precos);
      var max = Math.max.apply(null, precos);
      if (max > min) {
        degraus = "R$ " + min.toFixed(2).replace(".", ",") +
                  " a R$ " + max.toFixed(2).replace(".", ",") +
                  " entre as " + todasAsVariantes.length + " variantes";
      }
    }

    return {
      indice: c.indice, funcao: m.funcao, rankVisual: m.rankVisual, visaoMatch: m.visaoMatch, visaoRank: m.visaoRank,
      conferencia: m.conferencia,
      /* material DECLARADO no título do fornecedor (null = não declarou) */
      material: Lexico.materialDe(m.titulo),
      valor: escolhida ? escolhida.preco : (vars.length && alvoMedida ? null : c.precoVarianteBarata != null ? c.precoVarianteBarata : null),
      variante: escolhida ? escolhida.nome : (c.varianteBarata || null),
      variantes: c.variantes || [],
      moqUn: loteReal,
      entradaMin: entrada,
      degraus: degraus,
      alertaAcessorio: !!c.alertaAcessorio,
      /* recuperada = derrubei a variante de piso (não é a mais barata crua).
         Conta dentro das variantes da medida: pular a de 107 mm porque o
         anúncio é de 115 não é heurística de acessório. */
      recuperada: !!(escolhida && vars.length && !opcaoConfirmada && !(medida && medida.status === "casa") && escolhida.preco !== vars[0].preco),
      medida: Medida.resumo(medida),
      /* o que a leitura dos nomes das opções decidiu: "confirmada" (a opção da
         conta é uma das que ela disse serem o produto), "duvida"/"nenhuma" (o
         montar-data.js tira da conta) ou null (ninguém leu) */
      varianteConferida: Variante.resumo(decisaoVariante),
      /* quantas opções com preço o fornecedor tem — com uma só não há escolha
         a errar (ver tierOpcao) */
      opcoesComPreco: todasAsVariantes.length,
      /* SEM LISTA DE OPÇÕES (LUC-508). A JoomPro às vezes devolve só a faixa
         de preço (`variants: []`), e a conta fica com o piso dela. Com preços
         diferentes na faixa, o fornecedor TEM opções — ninguém as viu, e o
         piso pode ser o de uma peça avulsa. É o incidente de 11/11 por um
         caminho irmão: a opção fica a confirmar (ContaDoProduto.opcaoAConfirmar),
         e a margem não fica verde. Faixa de um preço só não tem opção a errar. */
      opcoesSemLista: faixaSemLista(c),
      vistoEm: m.vistoEm
    };
  }).filter(function (c) { return c.valor != null || (c.medida && c.medida.status === "sem-preco"); });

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
  /* O QUE O LÉXICO NÃO RELACIONOU AO ANÚNCIO NÃO GANHA O DESTAQUE POR SER MAIS
     BARATO (01/10/2026). É o irmão do degrau de material logo acima, e pelo
     mesmo motivo: sem a visão, a ordem cai em preço, e o mais barato costuma
     ser justamente quem ninguém relacionou ao produto.

     Medido na busca real "disco de corte": no painel inicial, 10 dos 29
     destaques eram "indefinido" — 7 com um título que não tinha UMA palavra
     em comum com o do anúncio, 3 sem título nenhum. Com o degrau, ficam 4 (os
     3 sem título, de produtos em que a coleta não trouxe título de candidato
     nenhum, e uma "peça de corte multifuncional" plausível).

     Uma lixa de R$ 0,24 representava um kit de 50 discos de corte (margem de
     54%), clips de mola uma guia de corte 45°, e "acessórios de almofada ouro
     18K banhado" um jogo de mini discos diamantados — com candidato "exato"
     (o bigrama "disco corte" no título) logo atrás, mais caro. O léxico tinha
     dito a verdade ("não sei se é o produto"); a ordem é que deixava o "não
     sei" na frente do "é".

     POR QUE AQUI, E NÃO SÓ NO LÉXICO. O léxico ganhou uma regra estreita para
     o caso que ele ERRAVA — a lixa de veludo que saía "exato" para um disco de
     corte (ver discoQueCorta/abreComoAbrasivo no funcao-lexico.js). Mas clips,
     almofada e bateria não são erro dele: o título não tem palavra do anúncio,
     e ele diz "indefinido", que é a resposta certa. Nomear acessório por
     acessório no léxico é lista que não se fecha — o próximo é outra palavra.
     Aqui o conserto vale para a classe.

     Isto NÃO corta ninguém e NÃO separa "exato" de "variacao" — a regra de
     21/07 contra ordenar pela classe do léxico ("exato dá falso-positivo")
     segue valendo entre os dois. O que muda é só que "indefinido" (o léxico
     não achou relação nenhuma) não passa na frente de quem ele achou; quando
     todos são "indefinido", nada aqui interfere, e o destaque continua marcado
     como não conferido. E a visão manda em tudo: quem ela aprovou vem antes,
     seja qual for a classe. */
  function tierRelacao(c) { return (c.funcao === "exato" || c.funcao === "variacao") ? 0 : 1; }
  function tierVisao(c) { return c.visaoMatch === true ? 0 : (c.visaoMatch === false ? 2 : 1); }
  /* OPÇÃO DE COMPRA NÃO LIDA NÃO PASSA NA FRENTE DE UMA LIDA (12/11/2026).
     A leitura dos nomes roda em lotes, e um lote pode ficar sem resposta. Os
     fornecedores desse lote seguem com a opção da regra de preço — que é a
     peça avulsa barata — e, sem este degrau, o desempate por custo os punha
     na frente dos confirmados: o destaque voltava a ser a esponja de R$ 18,33
     numa busca em que os outros 19 fornecedores provam que o aparelho custa
     R$ 71,66 ou mais. É o irmão do degrau de quantidade a confirmar, logo
     abaixo.

     DUAS TRAVAS, as duas da revisão do próprio PR:
       · só existe quando ALGUM fornecedor deste produto teve a opção lida.
         Sem leitura nenhuma (busca conferida antes de 11/11, leitura que
         voltou vazia) o degrau não vale, e a ordem é exatamente a de antes —
         senão quem tem uma opção só passaria na frente de todos por não ter
         o que ler;
       · fica ABAIXO de material, relação e medida. Identidade manda: um
         fornecedor de liga de zinco não passa na frente do de prata 925
         porque um teve a opção lida e o outro não.
     Não corta ninguém. */
  var algumaOpcaoLida = cands.some(function (c) { return !!c.varianteConferida; });
  function tierOpcao(c) {
    if (!algumaOpcaoLida) return 0;
    return c.visaoMatch === true && !c.varianteConferida && (c.opcoesComPreco > 1 || !!c.opcoesSemLista) ? 1 : 0;
  }
  function entregaDe(c) {
    return require("../nucleo/conta-do-produto.js").custoDeEntrega(c.valor,
      Kit.unidadesPorVenda(p.nome) || Kit.indicioDeQuantidade(p.nome), Kit.quantidadeDaVariante(c.variante), Kit.quantidadeAmbigua(p.nome));
  }
  function preco(c) {
    var entrega = entregaDe(c);
    return entrega.custo != null ? entrega.custo : Infinity;
  }
  cands.sort(function (a, b) {
    var d = tierVisao(a) - tierVisao(b);
    if (d !== 0) return d;
    var dm = tierMaterial(a) - tierMaterial(b);
    if (dm !== 0) return dm;
    var dr = tierRelacao(a) - tierRelacao(b);
    if (dr !== 0) return dr;
    var ma = a.medida && a.medida.status === "casa" ? 0 : 1;
    var mb = b.medida && b.medida.status === "casa" ? 0 : 1;
    if (ma !== mb) return ma - mb;
    var dop = tierOpcao(a) - tierOpcao(b);
    if (dop !== 0) return dop;
    var dq = Number(!!entregaDe(a).aConfirmar) - Number(!!entregaDe(b).aConfirmar);
    if (dq !== 0) return dq;
    var pp = preco(a) - preco(b);
    if (pp !== 0) return pp;
    return a.rankVisual - b.rankVisual;
  });

  if (!cands.length) { if (!coleta) semCusto.push(p.id); return; }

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
      /* AS DUAS PONTAS DO KIT, como foram lidas — e nada calculado aqui.
         Até 01/10/2026 este arquivo gravava `entrega: 1, multiplicador: 1`
         fixos, com cara de valor apurado: a quantidade do fornecedor não existia
         no fluxo. A coleta voltou a gravar o nome da variante (PR #127), e é
         nele que o fornecedor diz se vende caixa com preço por peça ("800
         pieces/box") ou conjunto ("9pcs set"). Quem lê a variante (`variante`,
         abaixo) e decide se a conta multiplica é o montar-data.js, pelo
         nucleo/conta-do-produto.js (custoDeEntrega) — o mesmo módulo que dá
         peso e comissão à conta. */
      kitSuspeito: Kit.unidadesPorVenda(p.nome) || Kit.indicioDeQuantidade(p.nome),
      kitAmbiguo: Kit.quantidadeAmbigua(p.nome),
      moqUn: c.moqUn, moqValor: c.entradaMin != null ? c.entradaMin : (c.moqUn && c.valor ? Math.round(c.moqUn * c.valor) : null),
      degraus: c.degraus,
      funcao: c.funcao, varianteRecuperada: c.recuperada, visaoMatch: c.visaoMatch,
      /* o que faltou para este candidato ser o produto — vai inteiro ao card */
      conferencia: c.conferencia || null,
      /* a medida do anúncio contra as variantes deste fornecedor; "outra" sai
         do destaque no montar-data.js (null = o anúncio não declara medida) */
      medida: c.medida,
      varianteConferida: c.varianteConferida || null,
      opcoesSemLista: c.opcoesSemLista || null,
      vistoEm: c.vistoEm || null,
      /* indefinido = Haiku ainda não confirmou; recuperada = pulei a variante
         de piso (acessório) por heurística; naoConferido cai se a VISÃO aprovou */
      naoConferido: c.visaoMatch === true ? false : (c.funcao === "indefinido" || c.recuperada)
    };
  });
  produtos.push({ id: p.id, nome: p.nome, fornecedores: fornecedores, coleta: coleta });
});

var escolhas = {
  pedido: meli.pedido, geradoEm: new Date().toISOString(),
  origem: "conferencia-funcional",
  produtos: produtos, semCusto: semCusto, falhasFornecedor: falhasFornecedor, refazer: []
};
fs.writeFileSync(path.join(RAIZ, "dados", "fila", "escolhas.json"), JSON.stringify(escolhas, null, 2), "utf8");
console.log("escolhas.json · " + produtos.length + " produtos com fornecedor · " + semCusto.length + " sem custo");
var porFuncao = { exato: 0, variacao: 0, indefinido: 0 };
produtos.forEach(function (p) { (p.fornecedores[0] && porFuncao[p.fornecedores[0].funcao] != null) && porFuncao[p.fornecedores[0].funcao]++; });
console.log("  fornecedor #1 por função: " + porFuncao.exato + " exato · " + porFuncao.variacao + " variação · " + porFuncao.indefinido + " indefinido(Haiku pendente)");
if (porVariante.confirmada || porVariante.duvida || porVariante.nenhuma || porVariante.semConferir) {
  console.log("  opção de compra pelo nome: " + porVariante.confirmada + " fornecedor(es) com a opção do produto confirmada · " +
    (porVariante.duvida + porVariante.nenhuma) + " sem opção confirmada (saem da conta) · " +
    porVariante.semConferir + " aprovado(s) pela foto com a opção ainda escolhida só pelo preço (a confirmar no card)");
}
if (porMedida.anuncios) {
  console.log("  medida do anúncio: " + porMedida.anuncios + " anúncio(s) declaram · fornecedores: " +
    porMedida.casa + " na medida · " + porMedida.outra + " em outra medida (saem do destaque) · " +
    porMedida.sem + " sem medida na variante · " + porMedida.semPreco + " sem custo utilizável para a medida");
}
