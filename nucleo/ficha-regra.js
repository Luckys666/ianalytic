/* ============================================================
   nucleo/ficha-regra.js — a ficha do produto sem IA (corte 4, 13/11/2026)

   A ficha (scripts/ficha-produto.js) é a lista de 2 ou 3 exigências contra a
   qual a foto de cada fornecedor é medida. Até 13/11 cada uma era uma chamada
   ao Fable 5 com a foto grande do anúncio — ~20% do custo de uma busca — e o
   próprio prompt dela manda montar a ficha com três regras que o título já
   responde:

     · "Sempre inclua o TIPO/FUNÇÃO"                → o título do anúncio;
     · "Inclua QUANTIDADE quando o anúncio vende
        conjunto (par, kit de N)"                    → scripts/kit-parser.js;
     · "Inclua MEDIDA quando o título traz"         → scripts/medida-parser.js.

   Esta é a ficha por regra: as mesmas três colunas, tiradas do título por
   script. O modelo continua julgando a FOTO contra elas (é lá que ele é
   insubstituível); o que deixa de ir ao modelo é escrever a lista.

   QUANDO A REGRA NÃO SERVE
   Título pobre demais para dizer o que o produto é (menos de 3 palavras com
   letras): devolve null, e o ficha-produto.js pede a ficha ao modelo como
   antes.

   SÓ RODA COM JOOM_FICHA_POR_REGRA=1: no conjunto de
   referência de 12–13/11 ela deixou o modelo aprovar o que o Fable reprovava
   em 24 de 118 candidatos — o título não carrega o detalhe que a foto mostra.
   Ver o comentário no scripts/ficha-produto.js.
   ============================================================ */

"use strict";

var path = require("path");
var Kit = require(path.join(__dirname, "..", "scripts", "kit-parser.js"));
var Medida = require(path.join(__dirname, "..", "scripts", "medida-parser.js"));

function palavrasUteis(titulo) {
  return String(titulo || "").split(/\s+/).filter(function (w) {
    return /[A-Za-zÀ-ÿ]{3,}/.test(w);
  });
}

function fichaPorRegra(titulo) {
  var t = String(titulo || "").replace(/\s+/g, " ").trim();
  var uteis = palavrasUteis(t);
  if (uteis.length < 3) return null;

  var obrigatorias = [{
    item: "Mesmo produto",
    precisa: "o mesmo tipo e função do anúncio: " + t,
    porque: "outro tipo de produto faz a margem ser de outro produto"
  }];

  var n = null;
  try { n = Kit.unidadesPorVenda(t); } catch (e) { n = null; }
  if (typeof n === "number" && n > 1) {
    obrigatorias.push({
      item: "Quantidade",
      precisa: "conjunto de " + n + " unidades (kit, par ou pacote), como no anúncio",
      porque: "custo de 1 peça contra anúncio de " + n + " é o erro mais caro"
    });
  }

  var m = null;
  try { m = Medida.doAnuncio(t); } catch (e) { m = null; }
  if (m && m.texto) {
    var dims = Array.isArray(m.dimensoes) && m.dimensoes.length > 1
      ? m.dimensoes.map(function (d) { return d.texto; }).join(" x ")
      : m.texto;
    obrigatorias.push({
      item: "Medida",
      precisa: dims + ", como no título",
      porque: "o mesmo desenho em outro tamanho é outro produto"
    });
  }

  return {
    oQueE: uteis.slice(0, 6).join(" "),
    obrigatorias: obrigatorias.slice(0, 3),
    desejaveis: []
  };
}

module.exports = { fichaPorRegra: fichaPorRegra };
