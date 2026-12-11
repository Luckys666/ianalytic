"use strict";
/* Compatibilidade: o cálculo lê o fornecedor escolhido sem gravar pesos automáticos. */
if (process.argv.includes("--teste")) {
  var assert = require("assert");
  var P = require("./peso-parser.js");
  assert.equal(P.normalizarGramas("1 kg"), 1000);
  console.log("Parser de peso: prova offline aprovada.");
} else {
  console.log("O cálculo usa o peso declarado válido do fornecedor escolhido quando compatível com a quantidade da venda; sem isso, usa o padrão com aviso. Para corrigir o peso do pacote, use o seletor do card. Nenhum arquivo foi alterado.");
}
