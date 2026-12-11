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
  ["Disco De Corte Inox 115mm Com 50 Unidades", 50],
  ["Kit Disco De Corte Com 50 Unidades", 50],
  ["Parafuso Com 100 Peças", 100],
  ["4 Bocas Fogão Cooktop", null],
  ["4 Portas Armário", null],
  ["2 Lugares Sofá", null],
  ["3 Velocidades Liquidificador", null],
  ["2 Tb Hd Externo", null],
  ["500 Gramas Produto", null],
  ["Kit 4.1/2 polegadas", null],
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
  [null,                                          null],

  /* ── 01/10/2026: o número agora MULTIPLICA o custo (nucleo/conta-do-produto.js),
     então um falso positivo deixa de ser aviso e vira a máquina × 40. Padrões
     medidos nos 60 títulos da busca "disco de corte"; textos parafraseados. ── */

  /* o kit é do ACESSÓRIO, não do produto: a venda entrega UMA máquina */
  ["Esmerilhadeira Angular 780W + Jogo De Chave Catraca 40 Peças",      null],
  ["Esmerilhadeira Angular 750W Com Jogo Soquetes 40 Peças E Discos",   null],
  ["Esmerilhadeira Angular 4.1/2 Com 2 Discos De Corte 220v",            null],
  ["Esmerilhadeira 1200w Com Kit 10 Discos De Corte",                    null],
  /* "kit com N" continua sendo a própria quantidade */
  ["Kit com 10 Discos de Corte Inox",                                    10],

  /* o número que ABRE o título é a quantidade */
  ["5 Discos De Corte Vidro Porcelanato Diamantado",                      5],
  ["3 Disco de Corte Porcelanato Ultrafino",                              3],
  ["10 Discos Corte Aço Inox 4.1/2x115x1,0",                             10],
  ["24x Disco De Corte 4.1/2 Polegadas X 1,0mm",                         24],
  ["20uni.disco De Corte Inox 4.1/2 Lixadeira Pequena",                  20],
  ["Discos Corte Fino 4.1/2 X 1,0 X 7/8 Titanium 50 Uni",                50],
  /* ... menos quando é medida */
  ["45 Graus Guia Disco Corte Gabarito Serra Chanfro",                 null],
  ["2 Em 1 Disco de Corte e Desbaste",                                 null],
  ["220v Esmerilhadeira Angular Profissional",                         null],
  ["Kit 5 Discos Corte Diamantado Multifunções 6 E 1",                    5],
  ["Disco De Corte 4.1/2 115mm Aço Inox Kit 50 Unidades",                50],
  ["Disco Corte Fino Inox 4.1/2 X 1,0 Para Esmerilhadeira 100 Peças",   100]
];

/* ── A OUTRA PONTA: o que a variante do fornecedor entrega ──
   O preço por variante da JoomPro é o da VARIANTE: numa caixa ("800
   pieces/box") ele é por peça; num conjunto ("9pcs set") é do conjunto.
   Confundir os dois erra a conta em centenas de vezes. Quando o nome não diz
   qual é ("100 pieces" solto), a resposta é null — e a conta não multiplica. */
var VARIANTES = [
  /* embalagem: o preço já é por peça */
  ["Disco 107*1.2*16mm (800 pieces/box)",               { tipo: "embalagem", n: 800 }],
  ["Disco verde 1000 piece/piece [carton packaging]",   { tipo: "embalagem", n: 1000 }],
  ["Disco 4 pol 1000/Piece [Carton Packaging]",         { tipo: "embalagem", n: 1000 }],
  ["Lixa 100 pcs/caixa grão 120",                       { tipo: "embalagem", n: 100 }],
  ["Disco 4.1/2 (50 pcs per box)",                      { tipo: "embalagem", n: 50 }],
  /* conjunto: o preço é do conjunto inteiro */
  ["3-inch 9pcs set (pictured)",                        { tipo: "conjunto", n: 9 }],
  ["4pcs agulhas [saco plástico] 24g",                  { tipo: "conjunto", n: 4 }],
  ["11pcs (3 pcs 22mm + 8 pcs 25mm) [saco] 42g",        { tipo: "conjunto", n: 11 }],
  ["Set of 10 cutting discs",                           { tipo: "conjunto", n: 10 }],
  ["Conjunto de 9 peças",                               { tipo: "conjunto", n: 9 }],
  /* "pack of N": a busca de prova de 10/12/2026 ("escova churrasqueira") tinha
     um fornecedor com "Steel wire [pack of 3]" contra um anúncio "Kit 3", e a
     conta ficou a confirmar com o preço de uma — a variante dizia três. */
  ["Steel wire [pack of 3]",                            { tipo: "conjunto", n: 3 }],
  ["Brass wire [pack of 2]",                            { tipo: "conjunto", n: 2 }],
  ["Escova 3-pack preta",                               { tipo: "conjunto", n: 3 }],
  ["6 pack grill brush",                                { tipo: "conjunto", n: 6 }],
  /* pacote com OUTRA contagem de peças no nome: o "pack" não diz quantas peças
     a opção entrega ("2 Pack 10pcs" são 20) — fica a confirmar (revisão do PR #178) */
  ["2 Pack 10pcs",                                      null],
  ["3 Pack (12 pcs)",                                   null],
  ["pack of 2 (6 pieces)",                              null],
  /* "1 pack" ao lado de "pack of 2" é uma peça — mas sozinho não se adivinha */
  ["Steel wire 【1 pack】",                              null],
  /* embalagem continua embalagem: "N pcs/pack" é por peça */
  ["Escova 10 pcs/pack",                                { tipo: "embalagem", n: 10 }],
  /* unidade explícita */
  ["Single piece 1pc",                                  { tipo: "unidade", n: 1 }],
  ["Disco avulso 1 unidade",                            { tipo: "unidade", n: 1 }],
  /* o nome não diz — e não se adivinha */
  ["Disco 115*1.2*22mm",                                null],
  ["5inch [400 mesh] single option, 100 pieces",        null],
  ["3 inch angle grinding piece (as shown)",            null],
  ["Azul 125mm",                                        null],
  ["24VH battery",                                      null],
  ["Red sand 2 inches 1500#",                           null],
  ["Parafuso M6*25 (24 sets) Inox",                     null],
  ["Disco 4.1/2 polegadas",                             null],
  ["",                                                  null],
  [null,                                                null]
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

console.log("\na variante do fornecedor:");
VARIANTES.forEach(function (caso) {
  var obtido = typeof Kit.quantidadeDaVariante === "function" ? Kit.quantidadeDaVariante(caso[0]) : "(sem a função)";
  var ok = JSON.stringify(obtido) === JSON.stringify(caso[1]);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") +
    JSON.stringify(caso[0]) + " → " + JSON.stringify(obtido) +
    (ok ? "" : "  · esperado " + JSON.stringify(caso[1])));
});

var total = CASOS.length + VARIANTES.length;
if (erros) {
  console.error("\n" + erros + " de " + total + " casos falharam.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + total + " casos · o kit-parser nao regrediu.");
