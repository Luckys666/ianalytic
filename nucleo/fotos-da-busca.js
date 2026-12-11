/* nucleo/fotos-da-busca.js — QUANTAS fotos vão buscar fornecedor, e quais
 *
 * POR QUE ISTO EXISTE
 * O roteiro que o painel gravava em cada pedido até 01/10/2026 (campo
 * `instrucoes`; hoje ele guarda só um registro) mandava, no item 6:
 *
 *     "Rodar de 3 a 4 fotos DIFERENTES do mesmo produto, PARA CADA PRODUTO —
 *      cada foto devolve um conjunto distinto de fornecedores, e é isso que
 *      aumenta a chance de achar preço melhor. Não cortar."
 *
 * Até 27/08/2026 a esteira rodava UMA. O `coleta.js` sempre soube fazer várias
 * (`for f < job.fotos.length`), mas quem montava a fila punha uma só: no modo
 * palavra, `fotos: [alvo.imagem]`; no modo foto, o que o usuário tivesse
 * enviado. Ninguém enchia o array, e o item 6 do roteiro ficava por escrever.
 *
 * O custo disso não aparece como erro: aparece como fornecedor que existe na
 * JoomPro e não está no painel. O índice visual devolve conjuntos diferentes
 * para fotos diferentes DO MESMO produto — ângulo, fundo e recorte mudam a
 * vizinhança. Uma foto só é uma amostra de um catálogo que tem mais.
 *
 * POR QUE 3, E NÃO 4
 * Cada foto a mais é um upload e uma consulta por produto. Numa busca por
 * palavra com 60 produtos, ir de 1 para 4 fotos é sair de 60 para 240
 * requisições — e o cabeçalho do coleta.js registra 24% de 403 quando a busca
 * "ferramenta" saturou. 3 é o piso do que o roteiro pede e triplica a amostra;
 * quem quiser as 4 põe JOOM_FOTOS_POR_PRODUTO=4 e paga o tempo.
 *
 * A ORDEM IMPORTA
 * A primeira foto da lista é a que o resto da esteira trata como principal, e
 * ela nunca muda: no modo foto é a do usuário (é o que ele pediu), no modo
 * palavra é a do anúncio alvo. As demais entram como reforço — se a busca
 * inteira falhasse por causa delas, teríamos trocado um resultado por nenhum.
 */

var TETO_PADRAO = 3;

/* Um teto negativo ou zero desligaria a busca inteira; um teto absurdo faria a
   esteira derrubar a si mesma em 403. O piso é 1 (o comportamento antigo). */
function teto() {
  var n = parseInt(process.env.JOOM_FOTOS_POR_PRODUTO, 10);
  if (!isFinite(n) || n < 1) return TETO_PADRAO;
  return Math.min(n, 8);
}

/* Junta as listas na ordem em que chegam, tira vazio e repetido, corta no teto.
   Repetido é comum e não é inofensivo: o alvo costuma ser o primeiro dos
   irmãos, e sem deduplicar a mesma foto seria enviada duas vezes — uma consulta
   paga para receber a mesma vizinhança. */
function escolher(/* ...listas */) {
  var vistas = Object.create(null);
  var saida = [];
  var limite = teto();

  for (var i = 0; i < arguments.length; i++) {
    var lista = arguments[i] || [];
    for (var k = 0; k < lista.length; k++) {
      var foto = lista[k];
      if (!foto || typeof foto !== "string") continue;
      foto = foto.trim();
      if (!foto || vistas[foto]) continue;
      vistas[foto] = true;
      saida.push(foto);
      if (saida.length >= limite) return saida;
    }
  }
  return saida;
}

/* Para o log da esteira dizer o que fez — "1 foto" e "3 fotos" produzem painéis
   diferentes, e quem depura precisa saber qual dos dois rodou.

   A FRASE ANTIGA MENTIA COM BOA-FÉ. Ela dizia "(o produto não tinha mais)"
   sempre que a lista vinha abaixo do teto — inclusive quando o chamador nunca
   teve uma segunda fonte para oferecer, que é o caso da busca por PALAVRA:
   ali os produtos são agrupados POR IMAGEM, então todo anúncio do grupo tem a
   mesma foto, e o cubo da Joom Pulse só expõe `productImage` (uma) e
   `numImages` (a contagem, sem as URLs). Quem lia o log concluía que o anúncio
   tinha uma foto só; o que faltava era de onde tirar a segunda.

   Agora quem chama diz quantas fontes tinha, e a frase só fala do produto
   quando havia mesmo mais de uma para escolher. */
function resumo(fotos, fontesOferecidas) {
  var n = (fotos || []).length;
  var base = n + " foto" + (n === 1 ? "" : "s") + " por produto na JoomPro";
  if (n >= teto()) return base;
  if (fontesOferecidas != null && fontesOferecidas <= n) {
    return base + " (era tudo que havia para esta busca)";
  }
  return base + " (o produto não tinha mais)";
}

module.exports = {
  escolher: escolher,
  teto: teto,
  resumo: resumo,
  TETO_PADRAO: TETO_PADRAO
};
