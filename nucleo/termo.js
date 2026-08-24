/* ============================================================
   nucleo/termo.js — a palavra-chave virando filtro do cubo

   Duas funções, uma pergunta: quais palavras de um termo discriminam, e de
   que formas elas podem estar escritas no título de um anúncio.

   POR QUE É UM MÓDULO
   O `buscar.js` transforma o termo em filtro; o `modelos.js` faz a MESMA
   pergunta ao mesmo cubo para descobrir que modelos específicos existem
   dentro de um termo genérico. Com uma cópia em cada script, a primeira vez
   que alguém corrigisse a variação de acento num deles, o outro passaria a
   achar um conjunto diferente de anúncios — e ninguém veria, porque os dois
   continuariam devolvendo resultado.
   ============================================================ */

/* "de", "da", "com"… não descrevem produto e só estreitam o filtro à toa. */
var LIGACAO = ["de", "da", "do", "das", "dos", "e", "com", "para", "pra", "em",
  "a", "o", "as", "os", "um", "uma"];

function palavrasDo(termo) {
  return String(termo || "").toLowerCase()
    .split(/[^\wÀ-ÿ]+/)
    .filter(function (p) { return p && p.length > 1 && LIGACAO.indexOf(p) < 0; });
}

/* O filtro do cubo é `contains` LITERAL: "aviao" não acha "avião" e "berloque"
   não acha "berloques". Como `values` é OR, mandamos todas as formas plausíveis
   da mesma palavra: a original, a sem acento, o plural/singular, e cada vogal
   trocada pela versão acentuada — uma de cada vez, que é como o português
   acentua.

   O caminho óbvio (cortar o fim da palavra e usar o radical) foi testado e
   descartado em 11/08/2026: "aviao"→"avi" achava 60 anúncios em vez de 10, mas
   metade era lixo — "avi" casa com "MarAVIlhas", e a busca voltava cheia de
   berloque do Gato de Cheshire. Variação dirigida acha o mesmo sem inventar
   parentesco. */
var ACENTOS = { a: "áàâã", e: "éèê", i: "íî", o: "óòôõ", u: "úû", c: "ç" };

function variantes(p) {
  var vistos = Object.create(null);
  var lista = [];
  function juntar(v) { if (v && v.length > 1 && !vistos[v]) { vistos[v] = 1; lista.push(v); } }

  juntar(p);
  var base = String(p).normalize("NFD").replace(/[̀-ͯ]/g, "");
  juntar(base);

  /* plural e singular — "berloque" x "berloques" */
  juntar(base.slice(-1) === "s" ? base.slice(0, -1) : base + "s");

  /* uma vogal acentuada por vez: cobre avião, zircônia, coração… */
  for (var i = 0; i < base.length; i++) {
    var alt = ACENTOS[base[i]];
    if (!alt) continue;
    for (var k = 0; k < alt.length; k++) {
      juntar(base.slice(0, i) + alt[k] + base.slice(i + 1));
    }
  }
  return lista;
}

/* O filtro pronto para o cubo: cada palavra do termo é um `contains` (E entre
   elas), e cada um aceita todas as variantes daquela palavra (OU dentro). */
function filtroDe(termo, membro) {
  return palavrasDo(termo).map(function (p) {
    return { member: membro, operator: "contains", values: variantes(p) };
  });
}

module.exports = {
  LIGACAO: LIGACAO,
  palavrasDo: palavrasDo,
  variantes: variantes,
  filtroDe: filtroDe
};
