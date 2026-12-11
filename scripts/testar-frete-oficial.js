/* Valores esperados extraidos do texto oficial preservado, independente do
   objeto FRETES usado em producao. Sem rede. */
"use strict";
var assert = require("assert/strict");
var fs = require("fs");
var C = require("../nucleo/calculo-ml.js");
var txt = fs.readFileSync(require("path").join(__dirname,"fixtures","frete-ml-2026-08-24.txt"),"utf8");
var linhas = txt.split("\n").filter(function(l) { return /^(Até|De|Mais de)/.test(l) && l.split("|").length===9; });
assert.equal(linhas.length,30);
var precos = [18.99,19,49,79,100,120,150,200];
var anterior = 0, total = 0;
linhas.forEach(function(l) {
  var campos = l.split("|");
  var nums = campos[0].match(/[\d,]+/g);
  var max = campos[0].startsWith("Mais") ? 151 : Number(nums.at(-1).replace(",","."));
  var peso = (max + anterior)/2;
  campos.slice(1).forEach(function(s,i) {
    var esperado = Number(s.replace("R$","").trim().replace(",","."));
    for (var p of [precos[i], i === 7 ? 999 : precos[i+1]-0.01]) {
      var teto = p < 19 ? Math.min(esperado,p/2) : esperado;
      assert.equal(C.calcularFrete(p,peso,"default"),teto,l+" · preco "+p); total++;
    }
  });
  anterior=max;
});
assert.equal(C.faixaPeso(9),"weight_9");
assert.equal(C.faixaPeso(9.01),"weight_10");
assert.equal(C.faixaPeso(10),"weight_10");
assert.equal(C.faixaPeso(10.01),"weight_11");
assert.equal(C.calcularFrete(150,9.5,"default"),58.75);
assert.equal(C.calcularFrete(150,10.01,"default"),62.35);
console.log("Frete oficial 24/08/2026: "+total+" comparacoes + fronteiras de 9/10/11 kg OK");
