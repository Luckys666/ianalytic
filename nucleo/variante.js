/* ============================================================
   nucleo/variante.js — QUAL opção do fornecedor é o produto

   POR QUE ISTO EXISTE
   A conferência por foto julga o FORNECEDOR: abre a foto principal dele e
   responde se é o mesmo produto. Só que o fornecedor vende várias opções
   (variantes) na mesma página, com a mesma foto de capa, e o custo que entra
   na conta é o de UMA delas. Quem escolhia essa uma era só o preço: derrubava
   as que custam menos da metade da mediana e ficava com a mais barata do
   resto (escolhas-da-funcao.js, regra de 21/07/2026).

   Em 11/11/2026, numa busca por foto de uma escova elétrica de churrasqueira,
   o fornecedor em destaque tinha quatro opções:

       luvas                                    R$   5,54
       esponja avulsa                           R$  18,33
       escova de aço avulsa                     R$  18,33
       o aparelho (caixa colorida)              R$ 106,00

   A mediana é R$ 18,33, o piso R$ 9,17, e a "mais barata acima do piso" é a
   esponja avulsa. O card saiu com custo de R$ 18,33, margem de 38,3% em verde
   e o selo "foto conferida" — a foto era mesmo a do aparelho; o preço era o
   de um refil. Ninguém tinha lido o NOME da opção.

   A regra da medida (01/10/2026, scripts/medida-parser.js) não pega este caso
   porque ela só age quando o título do anúncio declara uma medida (115 mm,
   500 ml). Aqui o que separa as opções é o que elas SÃO, não o tamanho.

   O QUE ESTE MÓDULO FAZ
   Monta a pergunta e lê a resposta de uma conferência só de texto: dados a
   ficha do produto e a lista de opções de cada fornecedor que a foto aprovou
   (nome + preço), quais opções são o produto, quais não são e quais o nome
   não deixa decidir. E decide, a partir disso, o que a esteira faz:

     · há opção confirmada   → a conta usa a mais barata ENTRE AS CONFIRMADAS;
     · nenhuma confirmada    → o fornecedor sai da conta ("na dúvida, não
                               entra") e desce para a lista dos que não
                               servem, com o motivo escrito;
     · ninguém conferiu      → vale a regra de preço de antes, e o card diz
                               que a opção está a confirmar em vez de pintar
                               a margem de verde.

   Nomes de opção chegam em inglês ou traduzidos do chinês, e o anúncio é em
   português: por isso a leitura é do modelo, e não de uma lista de palavras
   ("pad", "head", "refil"…) que nunca fecha. O resto — a escolha, o corte, a
   contagem — é script.
   ============================================================ */

"use strict";

/* Uma opção só entra na pergunta se tiver nome e preço: sem nome não há o que
   ler, e sem preço ela não pode virar custo de qualquer jeito. */
function opcoesLegiveis(variantes) {
  return (variantes || []).filter(function (v) {
    return v && v.variantId && typeof v.nome === "string" && v.nome.trim() &&
      typeof v.preco === "number" && isFinite(v.preco) && v.preco > 0;
  }).slice().sort(function (a, b) { return a.preco - b.preco; });
}

function dinheiro(n) {
  return "R$ " + n.toFixed(2).replace(".", ",");
}

/* candidatos: [{ indice, titulo, opcoes: [variante...] }] — as opções já
   passadas por opcoesLegiveis, na ordem em que serão numeradas. */
function prompt(ficha, candidatos) {
  var exigencias = (ficha.obrigatorias || []).map(function (o, i) {
    return "  " + (i + 1) + ". " + o.item + " — precisa ser: " + o.precisa;
  }).join("\n");
  var blocos = candidatos.map(function (c) {
    return "#" + c.indice + " — " + (c.titulo || "(fornecedor sem título)") + "\n" +
      c.opcoes.map(function (v, i) {
        return "   " + (i + 1) + ") " + String(v.nome).replace(/\s+/g, " ").trim().slice(0, 160) +
          " — " + dinheiro(v.preco);
      }).join("\n");
  }).join("\n\n");

  return "Um lojista vende este produto no Mercado Livre:\n" +
    "  " + ficha.nome + "\n" +
    "  em resumo: " + (ficha.oQueE || "—") + "\n" +
    (exigencias ? "  o que ele precisa ser:\n" + exigencias + "\n" : "") + "\n" +
    "Cada fornecedor abaixo já teve a FOTO aprovada como sendo esse produto. Falta saber QUAL " +
    "OPÇÃO DE COMPRA dele é o produto: na mesma página o fornecedor vende o produto e também " +
    "peças avulsas, refis e acessórios, cada um com um nome e um preço. O custo que entra na " +
    "conta do lojista é o de uma opção só — se for o de um refil, a margem é de um refil.\n\n" +
    "Para CADA fornecedor responda uma linha, exatamente neste formato, sem mais nada:\n" +
    "#<indice> SAO=[números das opções que SÃO o produto completo descrito acima] " +
    "NAO=[números das que são outra coisa] DUVIDA=[números que o nome não permite decidir]\n\n" +
    "Como decidir:\n" +
    " • SAO: o nome descreve o produto inteiro, pronto para vender como no anúncio — inclusive " +
    "quando vem com brindes ou acessórios a mais.\n" +
    " • SAO também quando o nome só diz cor, embalagem, voltagem ou um código de modelo e o " +
    "título do fornecedor descreve o produto: é o mesmo produto em outro acabamento.\n" +
    " • NAO: peça avulsa, refil, cabeçote, acessório, brinde, embalagem vazia, serviço de " +
    "personalização, ou outro modelo/medida que não cumpre o que o produto precisa ser.\n" +
    " • O preço ajuda a confirmar, não decide sozinho: opção com nome de peça e preço muito " +
    "abaixo das demais é NAO.\n" +
    " • Sem base para decidir, DUVIDA. Não adivinhe.\n" +
    "Todo número de opção tem de aparecer em uma das três listas.\n\n" +
    "Fornecedores:\n" + blocos;
}

/* Uma linha por fornecedor: #5 SAO=[4] NAO=[1,2,3] DUVIDA=[] */
function lerVeredito(txt) {
  var out = {};
  function ns(s) {
    return String(s).split(",").map(function (x) { return parseInt(x, 10); })
      .filter(function (x) { return !isNaN(x) && x > 0; });
  }
  String(txt || "").split("\n").forEach(function (linha) {
    var m = linha.match(/#\s*(\d+)\s*SAO\s*=\s*\[([0-9,\s]*)\]\s*NAO\s*=\s*\[([0-9,\s]*)\]\s*DUVIDA\s*=\s*\[([0-9,\s]*)\]/i);
    if (!m) return;
    out[parseInt(m[1], 10)] = { sao: ns(m[2]), nao: ns(m[3]), duvida: ns(m[4]) };
  });
  return out;
}

/* Do veredito (posições) para o registro gravado no candidato (ids de
   variante). O id é o que sobrevive: a ordem das opções muda quando a coleta
   roda de novo, e um registro por posição passaria a apontar para outra.

   UMA OPÇÃO EM DUAS LISTAS, OU EM NENHUMA, É DÚVIDA. O modelo às vezes repete
   um número em SAO e NAO, ou esquece um: nos dois casos ninguém afirmou que
   aquela opção é o produto, e é só isso que promove uma opção a custo. */
function registro(opcoes, veredito, modelo, quando) {
  var sao = [], nao = [], duvida = [];
  opcoes.forEach(function (v, i) {
    var n = i + 1;
    var emSao = veredito.sao.indexOf(n) >= 0;
    var emNao = veredito.nao.indexOf(n) >= 0;
    var emDuvida = veredito.duvida.indexOf(n) >= 0;
    if (emSao && !emNao && !emDuvida) sao.push(v.variantId);
    else if (emNao && !emSao && !emDuvida) nao.push(v.variantId);
    else duvida.push(v.variantId);
  });
  return { quando: quando || new Date().toISOString(), modelo: modelo || null,
    sao: sao, nao: nao, duvida: duvida };
}

/* O que a esteira faz com o registro, diante das variantes COM PREÇO de agora.
   Devolve { status, confirmadas, motivo }:
     status "confirmada"  há opção que a conferência disse ser o produto
            "duvida"      a conferência rodou e não afirmou nenhuma; alguma
                          ficou sem decisão
            "nenhuma"     a conferência rodou e disse que NENHUMA é o produto
            null          ninguém conferiu as opções deste fornecedor
   Variante que apareceu depois da conferência (id que o registro não conhece)
   conta como dúvida: ela não foi lida. */
function decidir(variantes, conferidas) {
  if (!conferidas || typeof conferidas !== "object" || !Array.isArray(conferidas.sao)) {
    return { status: null, confirmadas: [], motivo: null };
  }
  var comPreco = (variantes || []).filter(function (v) {
    return v && typeof v.preco === "number" && isFinite(v.preco) && v.preco > 0;
  });
  var confirmadas = comPreco.filter(function (v) { return conferidas.sao.indexOf(v.variantId) >= 0; })
    .sort(function (a, b) { return a.preco - b.preco; });
  if (confirmadas.length) return { status: "confirmada", confirmadas: confirmadas, motivo: null };

  var negadas = comPreco.filter(function (v) { return (conferidas.nao || []).indexOf(v.variantId) >= 0; });
  var todasNegadas = comPreco.length > 0 && negadas.length === comPreco.length;
  var nomes = comPreco.map(function (v) { return v.nome; }).filter(Boolean).slice(0, 4);
  var lidas = nomes.length
    ? " (opções lidas: " + nomes.join(" · ") + (comPreco.length > nomes.length ? " …" : "") + ")"
    : "";
  return {
    status: todasNegadas ? "nenhuma" : "duvida",
    confirmadas: [],
    motivo: (todasNegadas
      ? "nenhuma opção deste fornecedor é o produto do anúncio"
      : "não foi possível confirmar qual opção deste fornecedor é o produto do anúncio") + lidas
  };
}

/* ── A PEÇA AVULSA POR REGRA, ANTES DA IA (corte 3, 13/11/2026) ──
   Na busca "escova churrasqueira" de 13/11 a leitura das opções foram 73
   chamadas ao modelo (~14% do custo da busca). Parte das opções é peça avulsa
   escrita com todas as letras — "Refill", "Replacement head", "Sponge only",
   "Luvas" — e isso não precisa de modelo: é NAO.

   O QUE A REGRA FAZ: só NEGA. Uma opção de nome curto (até 4 palavras) com
   palavra de peça, sem "com/with/kit/+" (que seria o produto COM acessório,
   SAO pelo prompt), sai da pergunta como NAO. Se TODAS as opções do
   fornecedor saem assim, ele está decidido sem modelo ("nenhuma opção é o
   produto", e sai da conta com o motivo). Se sobra alguma, só as que sobraram
   vão ao modelo — pergunta menor, mesma decisão.

   O QUE A REGRA NÃO FAZ: confirmar opção (SAO). A primeira versão confirmava
   "o produto em outra cor" (White, Black, 220V) e foi medida contra os
   vereditos do Fable gravados nas buscas de 12–13/11: em 16 de 67
   fornecedores ela discordou, e na direção perigosa — "White R$ 26,24 /
   Black R$ 137" era a peça branca e o aparelho preto; "Brown / Dark brown"
   num anúncio "Cor Macaco Marrom"; "2000 / 2500" eram modelos diferentes.
   Confirmar errado vira custo errado e margem falsa. Negar errado só tira um
   fornecedor da conta ("na dúvida, não entra"). Por isso só nega.

   E não chama de peça o que o PRÓPRIO anúncio é: se o título diz "refil" ou
   "capa", essas palavras não marcam nada (o refil é o produto). */

function semAcento(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/* Peça, refil, acessório, avulso, serviço — pt, en e es. Raiz no começo da
   palavra, não palavra inteira, para pegar plural ("refis", "sponges"). */
var PECA = [
  "refil", "refis", "refill", "replacement", "repuesto", "reposicao", "spare",
  "esponja", "sponge", "luva", "glove", "cabecote", "brush head", "acessorio", "accessor",
  "avulso", "avulsa", "bateria", "battery", "carregador", "charger", "adaptador", "adapter",
  /* "customized", "personalizado" e "logo" ficam de fora: tanto podem ser o
     serviço quanto o produto personalizado — o nome não decide (modelo) */
  "embalagem vazia", "empty box", "caixa vazia",
  "amostra", "frete", "shipping", "postage", "deposit", "deposito"
];
var COM_ALGO_A_MAIS = /(^|[^a-z])(with|com|w|include|includes|incluso|inclui|plus|kit|set|full|complete|completo)([^a-z]|$)|\+/;

/* O título do anúncio (e o "o que é" da ficha) dizem o que o produto É. */
function textoDoAnuncio(ficha) {
  return " " + semAcento((ficha && ficha.nome || "") + " " + (ficha && ficha.oQueE || ""))
    .replace(/[^a-z0-9]+/g, " ") + " ";
}

/* Esta opção é peça avulsa, pelo nome? */
function ehPecaAvulsa(nome, anuncio) {
  var limpo = semAcento(nome);
  var n = " " + limpo.replace(/[^a-z0-9]+/g, " ").trim() + " ";
  var palavras = n.trim().split(" ").filter(Boolean);
  if (!palavras.length || palavras.length > 4) return false;   /* nome longo descreve o produto */
  if (COM_ALGO_A_MAIS.test(limpo)) return false;                 /* produto + acessório */
  /* O anúncio é DESSA COISA, em qualquer idioma: a regra não nega nada
     (revisão do PR #162, rodada 5 — "Battery 18650" num anúncio de
     "Bateria" é o produto). Os grupos juntam as palavras da mesma coisa. */
  var a = anuncio || " ";
  return PECA.some(function (p) {
    /* no COMEÇO de uma palavra: pega o plural ("spares", "refills"), mas não
       o pedaço de outra palavra — "spare" dentro de "transparent" negava a
       cor (revisão do PR #162, rodada 12) */
    if (n.indexOf(" " + p) < 0) return false;
    var grupo = GRUPOS_DE_PECA.filter(function (g) { return g.indexOf(p) >= 0; })[0] || [p];
    return !grupo.some(function (q) { return a.indexOf(q) >= 0; });
  });
}

/* a mesma coisa em pt, en e es — se o anúncio cita qualquer uma, nenhuma
   delas marca peça avulsa naquele anúncio */
var GRUPOS_DE_PECA = [
  ["refil", "refis", "refill", "replacement", "repuesto", "reposicao", "spare", "recarga"],
  ["esponja", "sponge"],
  ["luva", "glove", "guante"],
  ["cabecote", "brush head", "cabeca", "cabezal"],
  ["acessorio", "accessor", "accesorio"],
  ["avulso", "avulsa"],
  ["bateria", "battery", "pilha"],
  ["carregador", "charger", "cargador"],
  ["adaptador", "adapter"],
  ["embalagem vazia", "empty box", "caixa vazia", "caja vacia"],
  ["amostra", "sample", "muestra"],
  ["frete", "shipping", "postage", "envio"],
  ["deposit", "deposito"]
];

/* ── COR OBRIGATÓRIA E MEDIDA LONGE, TAMBÉM ANTES DA IA (rodada 2, 13/11/2026) ──
   Duas negações a mais, as duas medidas contra os vereditos do Fable gravados
   nas buscas de 12–13/11 (569 fornecedores, 10.676 opções) ANTES de entrar:

     · COR OBRIGATÓRIA. Quando a ficha põe a cor entre as OBRIGATÓRIAS ("Cor:
       pato amarelo…", "prata, não dourado") e a opção diz só outras cores, a
       opção é outra peça: NAO. Negou 40 opções (nome que é só cor), todas NAO para o Fable,
       nenhuma que ele confirmou. A cor que só aparece no TÍTULO não basta: assim
       a regra negava 11 que o Fable confirmou ("[Red]" num anúncio "… Preta",
       quando a cor é desejável e o produto é o mesmo). E a cor dita depois de
       "não" é a proibida, não a exigida ("prata, não dourado").
     · MEDIDA LONGE. O título declara UMA medida (42 cm, 500 ml) e todas as
       medidas da mesma grandeza no nome da opção ficam a mais de 25% dela: outro
       tamanho, NAO. Negou 5, todas NAO para o Fable. Com a tolerância da conta
       (1–2%, medida-parser) negava "18 inch" num anúncio de 42 cm, que o Fable
       confirmou — tamanho nominal arredondado; a escolha da medida exata continua
       no escolhas-da-funcao.js, depois. Medida bem menor (um terço) é espessura
       ou furo e não conta.

   QUANTIDADE não entrou: medida no mesmo conjunto, "kit/pcs" no nome da opção
   contra a quantidade do anúncio não negou nada — e a conta já multiplica
   quando as duas pontas falam (nucleo/conta-do-produto.js).

   Prova: node scripts/testar-cortes-ia.js (seção "rodada 2"). */
var CORES = {
  preto: ["preto", "preta", "black"], branco: ["branco", "branca", "white"],
  prata: ["prata", "prateado", "prateada", "silver"],
  dourado: ["dourado", "dourada", "ouro", "gold", "golden"],
  vermelho: ["vermelho", "vermelha", "red"], azul: ["azul", "blue"], verde: ["verde", "green"],
  rosa: ["rosa", "pink"], amarelo: ["amarelo", "amarela", "yellow"], cinza: ["cinza", "grey", "gray"],
  marrom: ["marrom", "brown"], roxo: ["roxo", "roxa", "purple"], laranja: ["laranja", "orange"],
  bege: ["bege", "beige"], transparente: ["transparente", "transparent", "clear"]
};
function coresDe(texto) {
  var t = " " + semAcento(texto).replace(/[^a-z0-9]+/g, " ") + " ";
  return Object.keys(CORES).filter(function (c) {
    return CORES[c].some(function (w) { return t.indexOf(" " + w + " ") >= 0; });
  });
}
var FALA_DE_COR = /(^|[^a-z])(cor|cores|color|colour|prata|prateado|prateada|dourado|dourada|silver|gold|acabamento)([^a-z]|$)/;
/* A cor que a ficha EXIGE: uma só, nas obrigatórias que falam de cor, antes de
   qualquer "não" — null quando não exige ou quando cita mais de uma */
function corExigida(ficha) {
  var txt = ((ficha && ficha.obrigatorias) || []).map(function (o) {
    return semAcento((o && o.item || "") + ": " + (o && o.precisa || ""));
  }).filter(function (t) { return FALA_DE_COR.test(t); }).join(" ; ");
  if (!txt) return null;
  var antesDoNao = txt.split(/(^|[^a-z])(nao|not|sem)([^a-z]|$)/)[0];
  var cs = coresDe(antesDoNao);
  return cs.length === 1 ? cs[0] : null;
}
/* SÓ NEGA O NOME QUE É SÓ COR (revisão do PR #163, rodada 1). A cor no nome
   da opção pode ser da embalagem ou de um acessório: "White box" numa escova
   que tem de ser preta é a caixa branca, não a escova — e a primeira versão
   tirava o fornecedor da conta por isso. Agora a regra só decide quando,
   tiradas as palavras de cor e de acabamento ("plated", "banhado", "claro"),
   não sobra nada: "Gold plated", "Rose gold", "Prata". Sobrou qualquer outra
   palavra ("box", "pendant", "brush", um número), quem lê é o modelo. */
var SO_ACABAMENTO = ["plated", "plating", "banhado", "banhada", "folheado", "folheada", "color", "colour", "cor",
  "tone", "light", "dark", "claro", "clara", "escuro", "escura", "matte", "fosco", "fosca", "brilhante",
  "metallic", "metalico", "metalica", "rose", "and", "e"];
function soCor(nome) {
  var palavras = semAcento(nome).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  if (!palavras.length) return false;
  var deCor = {};
  Object.keys(CORES).forEach(function (c) { CORES[c].forEach(function (w) { deCor[w] = true; }); });
  return palavras.every(function (p) { return deCor[p] || SO_ACABAMENTO.indexOf(p) >= 0; });
}
function corNegada(exigida, nome) {
  if (!exigida || !soCor(nome)) return false;
  var cs = coresDe(nome);
  return cs.length > 0 && cs.indexOf(exigida) < 0;
}

var Medida = require("../scripts/medida-parser.js");
var MEDIDA_LONGE = 0.25;
function medidaLonge(alvo, nome) {
  if (!alvo || (alvo.dimensoes && alvo.dimensoes.length > 1)) return false;
  var ms = Medida.medidasDe(String(nome || "")).filter(function (m) { return m.dim === alvo.dim; });
  if (!ms.length) return false;
  return ms.every(function (m) {
    return m.valor >= alvo.valor / 3 && Math.abs(m.valor - alvo.valor) / alvo.valor > MEDIDA_LONGE;
  });
}

/* As posições (1..N) que a regra nega, e se isso decide o fornecedor.
   `porque` diz, por posição, qual regra negou (peca, cor, medida). */
function pecasPorRegra(ficha, opcoes) {
  var anuncio = textoDoAnuncio(ficha);
  var cor = corExigida(ficha);
  var alvoMedida = null;
  try { alvoMedida = Medida.doAnuncio(ficha && ficha.nome || ""); } catch (e) { alvoMedida = null; }
  var nao = [], porque = {};
  (opcoes || []).forEach(function (o, i) {
    if (!o) return;
    var m = ehPecaAvulsa(o.nome, anuncio) ? "peca" : corNegada(cor, o.nome) ? "cor"
      : medidaLonge(alvoMedida, o.nome) ? "medida" : null;
    if (m) { nao.push(i + 1); porque[i + 1] = m; }
  });
  return { nao: nao, porque: porque, decide: !!(opcoes && opcoes.length && nao.length === opcoes.length) };
}

/* O que vai para o card, enxuto. */
function resumo(decisao) {
  if (!decisao || !decisao.status) return null;
  return { status: decisao.status, motivo: decisao.motivo || null };
}

module.exports = {
  opcoesLegiveis: opcoesLegiveis,
  prompt: prompt,
  lerVeredito: lerVeredito,
  registro: registro,
  decidir: decidir,
  pecasPorRegra: pecasPorRegra,
  textoDoAnuncio: textoDoAnuncio,
  ehPecaAvulsa: ehPecaAvulsa,
  corExigida: corExigida,
  corNegada: corNegada,
  medidaLonge: medidaLonge,
  resumo: resumo
};
