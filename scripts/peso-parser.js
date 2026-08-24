/* ============================================================
   peso-parser.js — peso declarado nas páginas da JoomPro

   Compartilhado entre variantes.js (captura o peso NA MESMA
   visita da caça de preços — uma tacada só) e pesos-joompro.js
   (consolida em config/pesos.json e abre página só de quem
   faltou). Formatos reais vistos no pedido "fone de ouvido":

     · spec estruturada  "Peso" → "260", "50g", "0.24KG"
     · descrição livre   "Peso nu: 11g", "Peso do conjunto único 160g"
   ============================================================ */

var CalculoML = require("../nucleo/calculo-ml.js");

/* "50g" → 50 · "0.24KG" → 240 · "260" (sem unidade) → 260 g,
   mas "0.24" sem unidade → kg: número pequeno demais para gramas */
function normalizarGramas(bruto) {
  var s = String(bruto).trim().toLowerCase().replace(",", ".");
  var m = /^([\d.]+)\s*(kg|g)?/.exec(s);
  if (!m) return null;
  var n = parseFloat(m[1]);
  if (!isFinite(n) || n <= 0) return null;

  var gramas;
  if (m[2] === "kg") gramas = n * 1000;
  else if (m[2] === "g") gramas = n;
  else gramas = n < 10 ? n * 1000 : n;

  if (gramas < 1 || gramas > 50000) return null;   // fora disso é lixo
  return Math.round(gramas);
}

function extrairPeso(textoPagina) {
  if (!textoPagina) return null;

  /* 1) spec estruturada: linha "Peso" com o valor na linha seguinte */
  var spec = /(?:^|\n)\s*Peso\s*\n\s*([^\n]{1,30})/i.exec(textoPagina);
  if (spec) {
    var g = normalizarGramas(spec[1]);
    if (g) return { gramas: g, fonte: "spec" };
  }

  /* 2) descrição livre — exige unidade explícita para não confundir
        com nota de avaliação ("Produto 5.0") ou outra medida.
        A descrição mistura o peso da UNIDADE com o da caixa master
        ("Peso do conjunto único 160g ... etiqueta macia é 14,8kg"):
        vale o MENOR peso achado, que é sempre o da unidade. */
  var re = /peso[^\n\d]{0,40}([\d]+(?:[.,]\d+)?)\s*(kg|g)\b/gi;
  var m;
  var menor = null;
  while ((m = re.exec(textoPagina)) !== null) {
    var g2 = normalizarGramas(m[1] + m[2]);
    if (g2 && (menor === null || g2 < menor)) menor = g2;
  }
  if (menor) return { gramas: menor, fonte: "descrição" };
  return null;
}

/* peso do produto → faixa de frete do PACOTE despachado:
   pacote ≈ peso declarado × 1,3 + 50 g de embalagem */
function faixaPacote(gramas) {
  var pacoteKg = (gramas * 1.3 + 50) / 1000;
  var faixas = CalculoML.FAIXAS_PESO;
  for (var i = 0; i < faixas.length; i++) {
    if (pacoteKg <= faixas[i].kg) return faixas[i].kg;
  }
  return faixas[faixas.length - 1].kg;
}

module.exports = {
  normalizarGramas: normalizarGramas,
  extrairPeso: extrairPeso,
  faixaPacote: faixaPacote
};
