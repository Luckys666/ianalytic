/* ============================================================
   testar-kit.js — golden set do kit-parser

   Roda na CI. Sai com código 1 em qualquer divergência.

   Os casos negativos valem mais que os positivos: cada um é um jeito de o
   detector estragar a conta se ficar frouxo. O "M6*25 (24 sets)" está aqui
   porque um filtro de quantidade já engoliu esse "24" de verdade.

       node scripts/testar-kit.js
   ============================================================ */

var Kit = require("./kit-parser.js");

var CASOS = [
  /* kit declarado */
  ["Kit 6 Tesouras de Poda Profissional",            6],
  ["Jogo com 10 Chaves Allen Abaulada",             10],
  ["Conjunto 3 Alicates Bico Meia Cana",             3],
  ["Lixa Massa 125mm 50 peças",                     50],
  ["Ponteira Bits c/ 12 peças Torx",                12],
  ["Par de Luvas de Segurança Nitrilica",            2],
  ["Kit com 4 unidades Rodizio Giratorio",           4],

  /* NÃO é kit — medida, potência ou código com número grudado */
  ["Tesoura de Poda 8 Polegadas Aço Carbono",     null],
  ["Chave Combinada 24mm Aço Cromo Vanádio",      null],
  ["Broca Diamantada 1000W Profissional",         null],
  ["Alicate Amperímetro Digital 600A",            null],
  ["Parafuso M6*25 (24 sets) Inox A2",            null],
  ["Disco de Corte 115mm x 1mm",                  null],
  ["Cabo de Força 3 Metros 10A",                  null],

  /* fora da faixa útil */
  ["Kit 1 unidade Reposição",                     null],
  ["Fita Isolante 3000 peças industrial",         null],

  /* vazio e sujeira */
  ["",                                            null],
  [null,                                          null]
];

var erros = 0;
CASOS.forEach(function (caso) {
  var obtido = Kit.unidadesPorVenda(caso[0]);
  var ok = obtido === caso[1];
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") +
    JSON.stringify(caso[0]) + " → " + obtido +
    (ok ? "" : "  · esperado " + caso[1]));
});

if (erros) {
  console.error("\n" + erros + " de " + CASOS.length + " casos falharam.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + CASOS.length + " casos · o kit-parser nao regrediu.");
