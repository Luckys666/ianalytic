/* ============================================================
   kit-parser.js — o anúncio vende mais de uma unidade por venda?

   Só SINALIZA. Nunca altera preço, custo ou margem.

   POR QUE ELE NÃO PODE VIRAR MULTIPLICADOR
   A conta certa do custo de um kit é alvoEntrega/entrega: quantas unidades UMA
   venda do anúncio entrega, dividido por quantas ESTE fornecedor entrega por
   peça. O segundo número não existe em lugar nenhum do fluxo automático — só
   olhando a página do fornecedor.

   Usar só o primeiro, tirado do título, seria pior que não ter nada: casar
   quantidade por texto já errou aqui ("M6*25 (24 sets)" passou por um filtro
   de "24"), e um multiplicador errado não deixa o card estranho — deixa ele
   plausível e falso. Margem inflada em 6× parece uma boa oportunidade.

   Então o papel deste módulo é ficar do lado seguro: quando o título sugere
   kit, o card avisa que a conta assume 1 peça por venda, e quem decide é quem
   compra.

       node scripts/testar-kit.js    # golden set
   ============================================================ */

/* Conservador de propósito: exige a palavra (kit/jogo/conjunto/par/peças/
   unidades) junto do número. Número solto é quase sempre medida disfarçada de
   quantidade — "chave 24", "125mm", "1000W". */
var PADROES = [
  /\b(?:kit|jogo|conjunto)\s+(?:com\s+)?(\d{1,3})\b/,
  /\b(\d{1,3})\s*(?:pe(?:ç|c)as?|pcs?|p(?:ç|c)s|unidades?|un\b)/,
  /\bc\/\s*(\d{1,3})\s*(?:pe(?:ç|c)as?|un)/
];

/* Devolve o número de unidades por venda, ou null quando não dá para afirmar.
   Fora da faixa 2..500 é ruído: 0 e 1 não são kit, e acima de 500 é medida
   (potência, comprimento, código) com uma palavra de quantidade por perto. */
function unidadesPorVenda(titulo) {
  if (!titulo) return null;
  var t = String(titulo).toLowerCase();
  for (var i = 0; i < PADROES.length; i++) {
    var m = t.match(PADROES[i]);
    if (!m) continue;
    var n = parseInt(m[1], 10);
    if (n > 1 && n <= 500) return n;
  }
  if (/\bpar\s+de\b/.test(t)) return 2;
  return null;
}

module.exports = { unidadesPorVenda: unidadesPorVenda };
