/* ============================================================
   testar-medida.js — TRAVA: a variante que entra na conta é a da medida
   do anúncio

       node scripts/testar-medida.js

   POR QUE ESTA TRAVA EXISTE
   Na busca real "disco de corte" de 01/10/2026, um fornecedor vendia o mesmo
   disco em 107, 115, 125 e 180 mm, e o card de um anúncio de 115 mm usou o de
   107. A variante era escolhida só pelo preço, e o preço do disco errado vira
   a margem do card sem erro nenhum na tela. Disco de 107 e de 115 têm a mesma
   foto, então a visão não pega. O relato do incidente descrevia variantes incompatíveis; a captura
   disponível não permite comprovar todos os cards daquele dia.

   O QUE ELA CONFERE
   1. A medida que o título do anúncio declara (scripts/medida-parser.js), em
      títulos no formato dos anúncios reais: mm, cm, polegada com e sem marca
      ("4.1/2", "7 Pol", "9 Polegadas"), ml e L. E o que NÃO é medida: furo,
      espessura, "3M", watt, rpm, "50/60hz".
   2. A tolerância: 115 mm é 4.1/2"; 105 não é 107; 4" não é 107.
   3. O fornecedor contra a medida, com as variantes lidas pela coleta da
      resposta sintética do disco (fixtures/joompro, a mesma da
      testar-variantes): casa, outra medida, sem medida no nome, e o título
      que só fala pela variante quando ela é a única.
   4. A CORRENTE, executada: coleta.processar → calcular.js →
      escolhas-da-funcao.js → montar-data.js, os arquivos de verdade, numa
      raiz temporária. Confere o preço e a variante que chegam ao data.js, o
      fornecedor que sai do destaque com o motivo, o produto que sai do painel
      com contador, o anúncio sem medida que não muda, e a base gravando o
      contador. Conferir só o parser passaria verde com a escolha voltando a
      ignorá-lo (ver [[trava-testa-a-peca-nao-o-uso]]).

   Não encosta em dados/, no data.js de quem roda, nem na base de verdade.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var execFileSync = require("child_process").execFileSync;

var RAIZ = path.join(__dirname, "..");
var Medida = require("./medida-parser.js");
var Coleta = require("./coleta.js");
var CalculoML = require("../nucleo/calculo-ml.js");
var ContaDoProduto = require("../nucleo/conta-do-produto.js");
var Config = require("../nucleo/config.js");

var PASTA = path.join(__dirname, "fixtures", "joompro");
var DISCO = "d15c00000000000000000001";   /* 107/115/125/180 mm — a fixture da coleta */

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function ler(nome) {
  return JSON.parse(fs.readFileSync(path.join(PASTA, nome), "utf8"));
}

if (!fs.existsSync(path.join(PASTA, DISCO + ".produto.json")) ||
    !fs.existsSync(path.join(PASTA, DISCO + ".precos.json"))) {
  console.error("ERRO: falta a resposta sintética do disco em " + PASTA +
    " — sem ela esta trava não mede a corrente.");
  process.exit(1);
}

/* ═════════ 1. a medida do anúncio ═════════ */
conferir("título não confirma segunda dimensão incompatível",Medida.conferir(Medida.doAnuncio("Toalha70x70cm"),[{nome:"70x140cm",preco:10}],"Toalha70x70cm").status,"outra");
conferir("título não confirma largura incompatível",Medida.conferir(Medida.doAnuncio("Toalha140x30cm"),[{nome:"140x70cm",preco:10}],"Toalha140x30cm").status,"outra");
conferir("polegada e mm equivalentes são uma dimensão",Medida.conferir(Medida.doAnuncio('Disco4.1/2 115mm'),[{nome:'115mm',preco:10}],"Disco").status,"casa");
conferir("furo/espessura explícito não ganha confirmação pelo título",Medida.conferir(Medida.doAnuncio("Disco 115mm"),[{nome:"1.2mm",preco:1}],"Disco 115mm").status,"sem");
console.log("1. a medida que o título do anúncio declara");
[
  ["Disco De Corte Inox 4.1/2 115mm Para Esmerilhadeira",       "115 mm"],
  ["Disco Corte Fino Inox 4.1/2 X 1,0 Para Esmerilhadeira",     '4 1/2"'],
  ["Disco De Corte Aço Inox 4 1/2 Com 100 Peças",               '4 1/2"'],
  ["Disco De Corte Metal 115x1,0mm Com 50 Peças",               "115 mm"],
  ["Disco Corte Fino 4.1/2 X 1mm X 22,23 mm Com 48 Peças",      '4 1/2"'],
  ["Disco Diamantado 4.1/8 Pol 105 Mm Para Granito",            "105 mm"],
  ["Discos Serra 4.3/8 Polegadas 110Mm x 20Mm 24 Dentes",       "110 mm"],
  ["Disco De Corte Para Metal E Inox 7 Pol",                    '7"'],
  ["Discos De Corte Inox 230x1,9x22,2 9 Polegadas",             '9"'],
  ["Disco Diamantado Para Asfalto 14 Pol 350x25,4",             '14"'],
  ["Mini Discos Diamantados 22mm Para Micro Retifica",          "22 mm"],
  ["Disco Inox 4,5\" Corte Fino",                               '4,5"'],
  ["Garrafa Térmica 500ml Aço Inox",                            "500 ml"],
  ["Galão De Água 1,5L Com Alça",                               "1,5 L"],
  /* não é medida: potência, rotação, rede elétrica, marca, palavra comum */
  ["Esmerilhadeira Angular 4.1/2 780w 11000rpm 220v 50/60hz",   '4 1/2"'],
  ["Disco De Corte Vidro Porcelanato Diamantado Verde",         null],
  ["Guia 45 Graus Para Disco De Corte Porcelanato",             null],
  ["Fita Dupla Face 3M Alta Fixação",                           null],
  ["Kit 5 lâminas De Reposição",                                null],
  ["Disco Polido 5 polido",                                     null],
  ["",                                                          null],
  [null,                                                        null]
].forEach(function (c) {
  var m = Medida.doAnuncio(c[0]);
  conferir(JSON.stringify(c[0]) + " → " + c[1], m ? m.texto : null, c[1]);
});

/* ═════════ 2. a tolerância ═════════ */
console.log("\n2. a tolerância — o mesmo tamanho escrito de dois jeitos casa; o vizinho não");
function med(t) { return Medida.medidasDe(t)[0]; }
[
  ["115mm", '4.1/2"', true],    /* 114,3 mm: 0,6% */
  ["115mm", '4,5"', true],
  ["115mm", "11,5cm", true],
  ["180mm", "7 pol", true],     /* 177,8 mm: 1,2% */
  ["350mm", "14 pol", true],    /* 355,6 mm: 1,6% */
  ["125mm", '5"', true],        /* 127 mm: 1,6% */
  ["500ml", "0,5l", true],
  ["22,23mm", "22,2mm", true],
  ["115mm", "107mm", false],    /* o caso real */
  ["105mm", "107mm", false],    /* 1,9%: tamanhos vizinhos que existem */
  ['4"', "107mm", false],       /* 5,3% */
  ['4.1/8"', "107mm", false],   /* 2,1% */
  ["115mm", "500ml", false]     /* dimensões diferentes */
].forEach(function (c) {
  conferir(c[0] + " × " + c[1] + " → " + (c[2] ? "casa" : "não casa"),
    Medida.casam(med(c[0]), med(c[1])), c[2]);
});

/* ═════════ 3. o fornecedor contra a medida ═════════ */
console.log("\n3. o fornecedor contra a medida (variantes lidas pela coleta da resposta sintética)");
var lido = Coleta.lerProdutoDaApi(ler(DISCO + ".produto.json"));
var precos = ler(DISCO + ".precos.json").payload.variants;
/* do jeito que a coleta grava: preço do /prices, nome da rota, pelo variantId */
var varsDisco = Object.keys(precos).map(function (vid) {
  return { variantId: vid, preco: precos[vid].pricePerItem.amount,
    nome: (lido.porVariante[vid] || {}).nome || null };
}).sort(function (a, b) { return a.preco - b.preco; });
var nomeDe = function (mm) {
  return (varsDisco.filter(function (v) { return new RegExp("\\b" + mm + "\\*").test(v.nome || ""); })[0] || {});
};
conferir("a fixture tem as quatro medidas (107/115/125/180)",
  [107, 115, 125, 180].map(function (mm) { return !!nomeDe(mm).nome; }), [true, true, true, true]);

var c115 = Medida.conferir(Medida.doAnuncio("Disco De Corte 115mm Inox"), varsDisco, lido.titulo);
conferir("furo de 22 mm não faz disco de 115 mm servir como mini disco de 22 mm",
  Medida.conferir(Medida.doAnuncio("Mini Discos Diamantados 22mm Para Micro Retifica"), varsDisco, lido.titulo).status, "outra");
conferir("variantes sem medida não provam ausência da medida no fornecedor",
  Medida.conferir(Medida.doAnuncio("Disco 115mm"), [{ nome: "Disco 107mm", preco: 1 }, { nome: "Azul", preco: 2 }]).status, "sem");
conferir("anúncio de 115 mm: o fornecedor casa pela variante", [c115.status, c115.por], ["casa", "variante"]);
conferir("anúncio de 115 mm: só a de 115 pode ser escolhida",
  (c115.variantes || []).map(function (v) { return v.nome; }), [nomeDe(115).nome]);

var cPol = Medida.conferir(Medida.doAnuncio("Disco De Corte Inox 4.1/2 X 1,0"), varsDisco, lido.titulo);
conferir("anúncio em polegada (4.1/2\"): casa com a variante de 115 mm",
  (cPol.variantes || []).map(function (v) { return v.nome; }), [nomeDe(115).nome]);

var c230 = Medida.conferir(Medida.doAnuncio("Disco De Corte Diamantado 230mm"), varsDisco, lido.titulo);
conferir("anúncio de 230 mm: o fornecedor não tem a medida, e o motivo diz quais tem",
  [c230.status, c230.motivo], ["outra", "medidas não confirmadas para 230 mm (variantes lidas: 107, 115, 125 e 180 mm)"]);

conferir("anúncio sem medida: não há o que conferir (nada muda)",
  Medida.conferir(Medida.doAnuncio("Disco De Corte Vidro Verde"), varsDisco, lido.titulo), null);
conferir("toalha parcial nao e completada pelo titulo do fornecedor",
  Medida.conferir(Medida.doAnuncio("Toalha 70x140cm"),[{nome:"70cm",preco:20}],"Toalha 70x140cm").status,"sem");
conferir("broca parcial nao e completada pelo titulo do fornecedor",
  Medida.conferir(Medida.doAnuncio("Broca 6x100mm"),[{nome:"6mm",preco:20}],"Broca 6x100mm").status,"sem");
conferir("rosca apos underscore nao e substituida pelo titulo",
  Medida.conferir(Medida.doAnuncio("Parafuso M6"),[{nome:"sku_M8",preco:2}],"Parafuso M6").status,"outra");
conferir("rosca correta apos underscore e reconhecida",
  Medida.conferir(Medida.doAnuncio("Parafuso M6"),[{nome:"sku_M6",preco:2}],"Parafuso M6").status,"casa");
var alvoRoscaCurta=Medida.doAnuncio("Parafuso M6x25");
conferir("M6x25 declara diametro e comprimento sem repetir mm",alvoRoscaCurta&&alvoRoscaCurta.dimensoes.map(function(m){return m.valor;}),[6,25]);
conferir("M8x25 nao e promovido pelo tituloM6",Medida.conferir(Medida.doAnuncio("Parafuso M6 25mm"),[{nome:"M8x25",preco:1}],"Parafuso M6 25mm").status,"outra");
conferir("M6x30 nao atende comprimento25",Medida.conferir(alvoRoscaCurta,[{nome:"M6x30",preco:1}],"Parafuso M6x25").status,"outra");
conferir("M6x25 correto e reconhecido",Medida.conferir(alvoRoscaCurta,[{nome:"M6x25",preco:2}],"").status,"casa");
conferir("prefixoSKU nao esconde cadeiaM8",Medida.conferir(alvoRoscaCurta,[{nome:"sku_M8x25",preco:1}],"Parafuso M6x25").status,"outra");
conferir("M6x0,75x25 conserva passo sem mm",Medida.doAnuncio("Parafuso M6x0,75x25").dimensoes.map(function(m){return m.valor;}),[6,0.75,25]);
conferir("unidade final cm nao transforma o diametroM6 em60mm",Medida.conferir(alvoRoscaCurta,[{nome:"M6x2,5cm",preco:2}],"").status,"casa");
conferir("M6x25cm nao vira comprimento25mm",Medida.conferir(alvoRoscaCurta,[{nome:"M6x25cm",preco:2}],"").status,"outra");
var ordemBroca=Medida.conferir(Medida.doAnuncio("Broca 6x100x150mm"),[{nome:"6x150x100mm",preco:10},{nome:"6x100x150mm",preco:12}],"Broca 6x100x150mm");
conferir("ordem tecnica conserva todas as posicoes, nao apenas a primeira",ordemBroca.variantes.map(function(v){return v.nome;}),["6x100x150mm"]);
conferir("diametro passo e comprimento da rosca nao podem permutar",Medida.conferir(Medida.doAnuncio("Parafuso M6x0,75x25"),[{nome:"M6x25x0,75",preco:1}],"Parafuso M6x0,75x25").status,"outra");
conferir("segundo lado parcial compativel nao e outra medida nem confirmado pelo titulo",Medida.conferir(Medida.doAnuncio("Toalha 70x140cm"),[{nome:"140cm",preco:20}],"Toalha 70x140cm").status,"sem");
conferir("rotulo da medida mostra os dois lados da toalha",Medida.conferir(Medida.doAnuncio("Toalha 70x140cm"),[{nome:"140cm",preco:20}],"Toalha 70x140cm").alvo,"70 cm × 140 cm");

var alvo115 = Medida.doAnuncio("Disco De Corte 115mm");
conferir("variantes só de cor: sem medida — o fornecedor segue, não é cortado",
  Medida.conferir(alvo115, [{ nome: "Verde", preco: 1 }, { nome: "Azul", preco: 2 }], "Disco de corte 107mm").status, "sem");
conferir("variantes que só dizem espessura (1.0mm, 1.2mm): sem medida, não \"outra\"",
  Medida.conferir(alvo115, [{ nome: "1.0mm", preco: 1 }, { nome: "1.2mm", preco: 2 }], null).status, "sem");
conferir("número sem unidade (\"Lu 107 Green\") não é medida",
  Medida.conferir(alvo115, [{ nome: "Lu 107 Green", preco: 1 }, { nome: "Lu 107 Red", preco: 2 }], null).status, "sem");
var unica = Medida.conferir(alvo115, [{ nome: null, preco: 1 }], "Disco de corte 107mm para esmerilhadeira");
conferir("variante única sem nome: o título fala por ela",
  [unica.status, unica.por, unica.motivo], ["outra", "titulo", "medidas não confirmadas para 115 mm (o título diz 107 mm)"]);
conferir("várias variantes sem nome: o título NÃO fala por elas (cita uma das medidas)",
  Medida.conferir(alvo115, [{ nome: null, preco: 1 }, { nome: null, preco: 2 }], "Disco de corte 125mm").status, "sem");

/* ═════════ 4. a corrente ═════════ */
console.log("\n4. a corrente: coleta → calcular → escolhas → montar-data, executados numa raiz temporária");


conferir("broca: diâmetro e comprimento na mesma variante", Medida.conferir(Medida.doAnuncio("Broca 6mm"), [{nome:"6*60mm"}], "").status, "casa");
conferir("serra copo: diâmetro não vira comprimento", Medida.conferir(Medida.doAnuncio("Serra copo 25mm"), [{nome:"25x55mm"}], "").status, "casa");
conferir("rosca M8 não passa por M6 de mesmo comprimento", Medida.conferir(Medida.doAnuncio("Parafuso M6x25mm"), [{nome:"M8x25mm"}], "").status, "outra");
conferir("dimensão incompleta permanece incerta", Medida.conferir(Medida.doAnuncio("Broca 6x60mm"), [{nome:"6mm"}], "").status, "sem");

conferir("polegada antes de espessura e furo não perde o diâmetro", Medida.conferir(Medida.doAnuncio("Disco Corte Fino 4.1/2 X 1mm X 22,23 mm"), [{nome:"Disco 115*1*22.23mm"}], "").status,"casa");
conferir("espessura escrita antes de polegada não vira diâmetro", Medida.conferir(Medida.doAnuncio("Disco Inox 1mm 4.1/2"), [{nome:"Disco 115*1*22mm"}], "").status,"casa");
conferir("serra copo25mm x55mm sem profundidade da variante não é excluída",Medida.conferir(Medida.doAnuncio("Serra Copo25mm x55mm"),[{nome:"25mm"}],"").status,"sem");
conferir("broca6mm x160mm não aceita diâmetro8mm",Medida.conferir(Medida.doAnuncio("Broca6mm x160mm"),[{nome:"160mm 8mm"}],"").status,"outra");
/* fornecedores sintéticos além da fixture do disco, no mesmo formato da rota */
var OUTRA = "0a7a00000000000000000005";   /* só 107 e 125 mm */
var SEM = "5e3000000000000000000006";     /* variantes de cor, sem medida no nome */
var BARATO = "0a7a00000000000000000007", ACESSORIO = "0a7a00000000000000000008";
var SO_MEDIDAS="0a7a00000000000000000009", FLANGE="0a7a0000000000000000000a";
var CAPACETE="0a7a0000000000000000000b";
var TAMPA="0a7a0000000000000000000c", TOALHA="0a7a0000000000000000000d", QUADRADA="0a7a0000000000000000000e", ESTREITA="0a7a0000000000000000000f";
var ROSCA="0a7a00000000000000000010", PASSO="0a7a00000000000000000011";
var VOLUME="0a7a00000000000000000012";
var FORA_KIT="0a7a00000000000000000013";
var ROSCA_CURTA="0a7a00000000000000000014";
conferir("broca com dimensoes separadas por palavras aceita cadeia equivalente",Medida.conferir(Medida.doAnuncio("Broca 6 mm comprimento 100 mm"),[{nome:"6x100mm",preco:12}],null).status,"casa");
conferir("broca com palavras preserva diametro parcial pendente",Medida.conferir(Medida.doAnuncio("Broca 6 mm comprimento 100 mm"),[{nome:"6mm",preco:12}],"Broca 6 mm comprimento 100 mm").status,"sem");
conferir("M6 depois do comprimento continua diametro",Medida.conferir(Medida.doAnuncio("Parafuso sextavado 25mm M6"),[{nome:"M6x25",preco:12},{nome:"M25x6",preco:10}],null).variantes.map(function(v){return v.nome;}),["M6x25"]);
conferir("passo nomeado depois do comprimento conserva seu papel",Medida.conferir(Medida.doAnuncio("Parafuso M6 comprimento 25mm passo 0,75mm"),[{nome:"M6x25x0,75",preco:10},{nome:"M6x0,75x25",preco:12}],null).variantes.map(function(v){return v.nome;}),["M6x0,75x25"]);
conferir("variante com M6 depois de25mm tambem e normalizada",Medida.conferir(Medida.doAnuncio("Parafuso M6x25"),[{nome:"25mm M6",preco:12}],null).status,"casa");
conferir("passo extra no fornecedor nao desloca comprimento",Medida.conferir(Medida.doAnuncio("Parafuso M6x25"),[{nome:"M6x1x25",preco:10}],null).status,"casa");
conferir("passo exigido mas ausente fica pendente",Medida.conferir(Medida.doAnuncio("Parafuso M6x1x25"),[{nome:"M6x25",preco:10}],"Parafuso M6x1x25").status,"sem");
conferir("passo extra nao autoriza comprimento divergente",Medida.conferir(Medida.doAnuncio("Parafuso M6x25"),[{nome:"M6x1x30",preco:10}],null).status,"outra");
conferir("comprimento parcial sem diametro nao e completado pelo titulo",Medida.conferir(Medida.doAnuncio("Parafuso M6x25"),[{nome:"25mm",preco:10}],"Parafuso M6x25").status,"sem");
conferir("rosca explicita nao depende do nome da peca",Medida.conferir(Medida.doAnuncio("Prisioneiro sextavado 25mm M6"),[{nome:"M25x6",preco:10},{nome:"M6x25",preco:12}],null).variantes.map(function(v){return v.nome;}),["M6x25"]);
conferir("passo explicito tambem vale sem palavra parafuso",Medida.conferir(Medida.doAnuncio("Prisioneiro M6 comprimento25mm passo0,75mm"),[{nome:"M6x25x0,75",preco:10},{nome:"M6x0,75x25",preco:12}],null).variantes.map(function(v){return v.nome;}),["M6x0,75x25"]);
conferir("parafuso semM aceita passo extra no fornecedor",Medida.conferir(Medida.doAnuncio("Parafuso 6x25mm"),[{nome:"M6x1x25",preco:12}],null).status,"casa");
conferir("variante semM nao desloca passo exigido",Medida.conferir(Medida.doAnuncio("Parafuso M6x1x25"),[{nome:"6x25mm",preco:12}],null).status,"sem");
conferir("cadeias semM rejeitam diametro divergente",Medida.conferir(Medida.doAnuncio("Parafuso 6x25mm"),[{nome:"M8x1x25",preco:12}],null).status,"outra");
conferir("cadeias semM rejeitam comprimento divergente",Medida.conferir(Medida.doAnuncio("Parafuso 6x25mm"),[{nome:"M6x1x30",preco:12}],null).status,"outra");
conferir("passo e comprimento da cadeia semM nao permutam",Medida.conferir(Medida.doAnuncio("Parafuso 6x0,75x25mm"),[{nome:"M6x25x0,75",preco:12}],null).status,"outra");
conferir("unidade repetida no anuncio conserva papeis de rosca",Medida.conferir(Medida.doAnuncio("Parafuso 6mm x 25mm"),[{nome:"M6x1x25",preco:12}],null).status,"casa");
conferir("unidade repetida na variante conserva papeis de rosca",Medida.conferir(Medida.doAnuncio("Parafuso M6x25"),[{nome:"6mm x 1mm x 25mm",preco:12}],null).status,"casa");
conferir("cadeia repetida converte cm no comprimento",Medida.conferir(Medida.doAnuncio("Parafuso 6mm x 2,5cm"),[{nome:"M6x1x25",preco:12}],null).status,"casa");
conferir("cadeia repetida nao permuta passo e comprimento",Medida.conferir(Medida.doAnuncio("Parafuso 6mm x 0,75mm x 25mm"),[{nome:"M6x25x0,75",preco:12}],null).status,"outra");
conferir("cadeia repetida na variante preserva passo exigido",Medida.conferir(Medida.doAnuncio("Parafuso M6x1x25"),[{nome:"6mm x 25mm",preco:12}],null).status,"sem");
conferir("M com unidades repetidas preserva comprimento",Medida.conferir(Medida.doAnuncio("Parafuso M6x25"),[{nome:"M6x1mmx25mm",preco:12}],null).status,"casa");
conferir("M com unidade em cada termo conserva passo e comprimento",Medida.conferir(Medida.doAnuncio("Parafuso M6mm x 0,75mm x 25mm"),[{nome:"M6x0,75x25",preco:12}],null).status,"casa");
conferir("M com unidades repetidas rejeita passo divergente",Medida.conferir(Medida.doAnuncio("Parafuso M6mm x 0,75mm x 25mm"),[{nome:"M6x1mmx25mm",preco:12}],null).status,"outra");
conferir("M com unidades repetidas converte comprimento cm",Medida.conferir(Medida.doAnuncio("Parafuso M6x0,75x25"),[{nome:"M6x0,75mmx2,5cm",preco:12}],null).status,"casa");
conferir("disco preserva espessura e furo explicitamente exigidos",Medida.conferir(Medida.doAnuncio("Disco de corte 115x1.2x22mm"),[{nome:"Disco 115x2x16mm",preco:2},{nome:"Disco 115x1.2x22mm",preco:5}],null).variantes.map(function(v){return v.nome;}),["Disco 115x1.2x22mm"]);
conferir("disco nao permuta espessura e furo",Medida.conferir(Medida.doAnuncio("Disco 115x1.2x22mm"),[{nome:"115x22x1.2mm",preco:2}],null).status,"outra");
conferir("disco parcial nao ganha espessura ou furo pelo titulo",Medida.conferir(Medida.doAnuncio("Disco 115x1.2x22mm"),[{nome:"115mm",preco:2}],"Disco 115x1.2x22mm").status,"sem");
conferir("espessura1mm declarada nao confirma1,2mm com diametroem polegada",Medida.conferir(Medida.doAnuncio("Disco Corte Fino 4.1/2 X 1mm X 22,23 mm"),[{nome:"Disco 115*1.2*22mm"}],null).status,"outra");
conferir("espessura1mm antes do diametro nao confirma1,2mm",Medida.conferir(Medida.doAnuncio("Disco Inox 1mm 4.1/2"),[{nome:"Disco 115*1.2*22mm"}],null).status,"outra");
conferir("dupla grafia na variante nao desloca espessura e furo",Medida.conferir(Medida.doAnuncio('Disco de corte 4.5" 115x1.2x22mm'),[{nome:'Disco 4.5" 115x1.2x22mm',preco:5}],null).status,"casa");
conferir("dupla grafia na variante nao ignora espessura divergente",Medida.conferir(Medida.doAnuncio('Disco de corte 4.5" 115x1.2x22mm'),[{nome:'Disco 4.5" 115x2x22mm',preco:2}],null).status,"outra");
conferir("duas ocorrencias metricas iguais continuam obrigatorias",Medida.conferir(Medida.doAnuncio("Toalha70x70cm"),[{nome:"70cm",preco:2}],null).status,"sem");
conferir("nomes furo e espessura independem da ordem textual",Medida.conferir(Medida.doAnuncio("Disco 115 mm furo 22 mm espessura 1,2 mm"),[{nome:"115x1,2x22mm",preco:5}],null).status,"casa");
conferir("nomes furo e espessura tambem valem na variante",Medida.conferir(Medida.doAnuncio("Disco 115x1,2x22mm"),[{nome:"Disco 115 mm furo 22 mm espessura 1,2 mm",preco:5}],null).status,"casa");
conferir("papel nomeado nao autoriza espessura divergente",Medida.conferir(Medida.doAnuncio("Disco 115 mm furo 22 mm espessura 1,2 mm"),[{nome:"115x2x22mm",preco:2}],null).status,"outra");
conferir("furo nomeado sem diametro e pendente",Medida.conferir(Medida.doAnuncio("Disco 115 mm furo 22 mm espessura 1,2 mm"),[{nome:"furo22mm",preco:2}],"Disco 115x1,2x22mm").status,"sem");
conferir("disco colado ao numero conserva os mesmos papeis",Medida.conferir(Medida.doAnuncio("Disco115mm furo22mm espessura1,2mm"),[{nome:"115x1,2x22mm",preco:5}],null).status,"casa");
conferir("disco colado ao numero nao permuta furo e espessura",Medida.conferir(Medida.doAnuncio("Disco115mm furo22mm espessura1,2mm"),[{nome:"115x22x1,2mm",preco:2}],null).status,"outra");
conferir("disco unidade repetida rejeita espessura e furo divergentes",Medida.conferir(Medida.doAnuncio("Disco115x1,2x22mm"),[{nome:"115mm x 2mm x 16mm",preco:2}],null).status,"outra");
conferir("disco unidade repetida confirma todas dimensoes corretas",Medida.conferir(Medida.doAnuncio("Disco115x1,2x22mm"),[{nome:"115mm x 1,2mm x 22mm",preco:5}],null).status,"casa");
conferir("disco unidade repetida no anuncio conserva papeis",Medida.conferir(Medida.doAnuncio("Disco115mm x 1,2mm x 22mm"),[{nome:"115x1,2x22mm",preco:5}],null).status,"casa");
conferir("dupla grafia e unidade repetida no disco usam mesmo diametro",Medida.conferir(Medida.doAnuncio('Disco4,5" 115mm x 1,2mm x 22mm'),[{nome:'4,5" 115mm x 1,2mm x 22mm',preco:5}],null).status,"casa");
["115mm x 2 x 16mm","115 x 2mm x 16mm"].forEach(function(nome){conferir("disco grafia mista rejeita dimensoes divergentes "+nome,Medida.conferir(Medida.doAnuncio("Disco 115x1,2x22mm"),[{nome:nome,preco:2}],null).status,"outra");});
["115mm x 1,2 x 22mm","115 x 1,2mm x 22mm"].forEach(function(nome){conferir("disco grafia mista confirma dimensoes corretas "+nome,Medida.conferir(Medida.doAnuncio("Disco 115x1,2x22mm"),[{nome:nome,preco:5}],null).status,"casa");conferir("disco grafia mista tambem normaliza anuncio "+nome,Medida.conferir(Medida.doAnuncio("Disco "+nome),[{nome:"115x1,2x22mm",preco:5}],null).status,"casa");});
conferir("dimensao parcial divergente nao vira pendencia utilizavel",Medida.conferir(Medida.doAnuncio("Disco 115x1,2x22mm"),[{nome:"115x2mm",preco:2}],"Disco 115x1,2x22mm").status,"outra");
conferir("espessura parcial compativel fica pendente pelo furo",Medida.conferir(Medida.doAnuncio("Disco 115x1,2x22mm"),[{nome:"115x1,2mm",preco:5}],"Disco 115x1,2x22mm").status,"sem");
conferir("furo parcial compativel fica pendente pela espessura",Medida.conferir(Medida.doAnuncio("Disco 115x1,2x22mm"),[{nome:"115x22mm",preco:5}],null).status,"sem");
conferir("dimensao parcial divergente com unidades repetidas e rejeitada",Medida.conferir(Medida.doAnuncio("Disco 115x1,2x22mm"),[{nome:"115mm x 2mm",preco:2}],null).status,"outra");
var DISCO_PARCIAL="0a7a0000000000000000002f";
var DISCO_MISTO_A="0a7a0000000000000000002d",DISCO_MISTO_B="0a7a0000000000000000002e";
var DISCO_UNIDADES="0a7a0000000000000000002c";
var DISCO_PAPEIS="0a7a0000000000000000002b";
var DISCO_DUPLO="0a7a0000000000000000002a";
var DISCO_TRES="0a7a00000000000000000029";
var SERIE_X="0a7a00000000000000000025",SERIE_ASTERISCO="0a7a00000000000000000026",SERIE_VEZES="0a7a00000000000000000027",SERIE_M="0a7a00000000000000000028";
var ROSCA_UNIDADES="0a7a00000000000000000024";
var ROSCA_SEM_M="0a7a00000000000000000023";
var PRISIONEIRO="0a7a00000000000000000022";
var ROSCA_PASSO_EXTRA="0a7a00000000000000000020",ROSCA_PASSO_FALTA="0a7a00000000000000000021";
var ROSCA_PAPEIS="0a7a00000000000000000018",ROSCA_PASSO_NOMEADO="0a7a00000000000000000019";
var BROCA_PALAVRAS="0a7a00000000000000000017";
var BROCA_ORDEM="0a7a00000000000000000015",TOALHA_PARCIAL="0a7a00000000000000000016";
var SINTETICOS = {};
function sintetico(id, titulo, eixo, variantes) {
  SINTETICOS[id] = {
    produto: { payload: { id: id, name: titulo, attributes: [],
      variants: variantes.map(function (v, i) {
        return { id: id.slice(0, 22) + "a" + i, mainAttribute: { key: eixo, value: v[0] } };
      }) } },
    precos: { payload: { prices: [{ minPrice: 0.5, maxPrice: 2, minQuantity: 100 }], minTotalQuantity: 100,
      variants: variantes.reduce(function (o, v, i) {
        var vid = id.slice(0, 22) + "a" + i;
        o[vid] = { variantId: vid, minQuantity: 100, pricePerItem: { amount: v[1], ccy: "BRL" } };
        return o;
      }, {}) } }
  };
}
sintetico(OUTRA, "Disco de corte de teste em duas medidas", "Especificações",
  [["Disco 107*1.2*16mm", 0.95], ["Disco 125*1.2*22mm", 1.3]]);
sintetico(SEM, "Disco de corte de teste sem medida no nome", "Cor",
  [["Verde", 1.2], ["Azul", 1.25]]);

sintetico(BARATO,"Discos de corte","Medida",[["Disco 107mm",1.1],["Disco 115mm",1.45],["Disco 125mm",3],["Disco 180mm",8]]);
sintetico(ACESSORIO,"Esmerilhadeira","Variante",[["Disco 150mm",1],["Plug EU",100],["Plug US",110]]);
sintetico(SO_MEDIDAS,"Discos de corte","Medida",[["107mm",1.1],["115mm",1.45],["125mm",3],["180mm",8]]);
sintetico(FLANGE,"Discos e flange","Variante",[["Disco 125mm",3],["Disco 180mm",8],["Flange",0.4]]);
sintetico(CAPACETE,"Capacete","Variante",[["Viseira",0.96],["P",300],["M",336]]);
sintetico(TAMPA,"Garrafa térmica","Variante",[["Tampa garrafa térmica500ml",2.1],["Garrafa térmica500ml",24],["Garrafa térmica1L",30]]);
sintetico(TOALHA,"Toalha de banho","Tamanho",[["140x70cm Branco",20],["140x70cm Azul",21]]);
sintetico(QUADRADA,"Toalha de banho","Tamanho",[["70x140cm",20],["70x70cm",30]]);
sintetico(ESTREITA,"Toalha de banho","Tamanho",[["140x70cm",20],["140x30cm",30]]);
sintetico(ROSCA,"Parafuso","Medida",[["M8 25mm",1],["M6 25mm",2]]);
sintetico(PASSO,"Parafuso","Medida",[["M6x1x25mm",1],["M6x0,75x25mm",2]]);
sintetico(VOLUME,"Garrafa térmica500ml","Capacidade",[["100ml",2]]);
sintetico(FORA_KIT,"Disco de corte107mm","Variante",[["107mm 1 pc",2]]);
sintetico(ROSCA_CURTA,"Parafuso M6x25","Variante",[["M8x25",1],["M6x30",1.5],["M6x25",2]]);
sintetico(BROCA_ORDEM,"Broca 6x100x150mm","Variante",[["6x150x100mm",10],["6x100x150mm",12]]);
sintetico(TOALHA_PARCIAL,"Toalha 70x140cm","Variante",[["140cm",20]]);
sintetico(BROCA_PALAVRAS,"Broca 6 mm comprimento 100 mm","Variante",[["6x100mm",12]]);
sintetico(ROSCA_PAPEIS,"Parafuso sextavado 25mm M6","Variante",[["M6x25",12],["M25x6",10]]);
sintetico(ROSCA_PASSO_NOMEADO,"Parafuso M6 comprimento 25mm passo 0,75mm","Variante",[["M6x25x0,75",10],["M6x0,75x25",12]]);
sintetico(ROSCA_PASSO_EXTRA,"Parafuso M6x25","Variante",[["M6x1x25",10]]);
sintetico(ROSCA_PASSO_FALTA,"Parafuso M6x1x25","Variante",[["M6x25",10]]);
sintetico(PRISIONEIRO,"Prisioneiro sextavado 25mm M6","Variante",[["M25x6",10],["M6x25",12]]);
sintetico(ROSCA_SEM_M,"Parafuso 6x25mm","Variante",[["M6x1x25",12],["M8x1x25",10],["M6x1x30",11]]);
sintetico(ROSCA_UNIDADES,"Parafuso 6mm x 25mm","Variante",[["M6x1x25",12],["M8x1x25",10],["M6x1x30",11]]);
[ [SERIE_X,"x"],[SERIE_ASTERISCO,"*"],[SERIE_VEZES,"×"] ].forEach(function(par){sintetico(par[0],"Discos de corte","Variante",[["107"+par[1]+"1.2"+par[1]+"16mm",1.1],["115"+par[1]+"1.2"+par[1]+"22mm",1.45],["125"+par[1]+"1.2"+par[1]+"22mm",3],["180"+par[1]+"2"+par[1]+"22mm",8]]);});
sintetico(SERIE_M,"Parafusos","Variante",[["M6x20",1.1],["M6x25",1.45],["M6x30",3],["M6x40",8]]);
sintetico(DISCO_TRES,"Disco de corte 115x1.2x22mm","Variante",[["Disco 115x2x16mm",2],["Disco 115x1.2x22mm",5]]);
sintetico(DISCO_DUPLO,'Disco de corte 4.5" 115x1.2x22mm',"Variante",[['Disco 4.5" 115x2x16mm',2],['Disco 4.5" 115x1.2x22mm',5]]);
sintetico(DISCO_PAPEIS,"Disco 115 mm furo 22 mm espessura 1,2 mm","Variante",[["115x2x16mm",2],["115x1,2x22mm",5]]);
sintetico(DISCO_UNIDADES,"Disco 115x1,2x22mm","Variante",[["115mm x 2mm x 16mm",2],["115mm x 1,2mm x 22mm",5]]);
sintetico(DISCO_MISTO_A,"Disco 115x1,2x22mm","Variante",[["115mm x 2 x 16mm",2],["115mm x 1,2 x 22mm",5]]);
sintetico(DISCO_MISTO_B,"Disco 115x1,2x22mm","Variante",[["115 x 2mm x 16mm",2],["115 x 1,2mm x 22mm",5]]);
sintetico(DISCO_PARCIAL,"Disco 115x1,2x22mm","Variante",[["115x2mm",2],["115x1,2mm",5]]);
function resposta(status, corpo) {
  return {
    ok: function () { return status >= 200 && status < 300; },
    status: function () { return status; },
    json: async function () { return corpo; },
    text: async function () { return typeof corpo === "string" ? corpo : JSON.stringify(corpo); },
    body: async function () { return Buffer.from("foto"); }
  };
}
/* responde como a JoomPro, nas mesmas rotas que a coleta usa */
function contextoFalso(ids) {
  return {
    post: async function (rota, opcoes) {
      if (rota === "/main-api/search/getImageEmbedding") return resposta(200, { payload: { id: "img-teste" } });
      if (rota === "/main-api/search/byImage") return resposta(200, { payload: { items: ids.map(function (id) { return { content: { product: { id: id } } }; }) } });
      if (rota === "/main-api/products/prices") {
        var id = opcoes && opcoes.data && opcoes.data.productId;
        return resposta(200, SINTETICOS[id] ? SINTETICOS[id].precos : ler(id + ".precos.json"));
      }
      var m = /^\/main-api\/products\/([a-f0-9]{24})$/.exec(rota);
      if (m) return resposta(200, SINTETICOS[m[1]] ? SINTETICOS[m[1]].produto : ler(m[1] + ".produto.json"));
      return resposta(404, {});
    },
    get: async function (rota) {
      if (/^\/pt-br\/search\?imageId=/.test(rota)) {
        return resposta(200, ids.map(function (id) {
          return 'ProductLite_product <a href="/pt-br/products/' + id + '">';
        }).join("\n"));
      }
      return resposta(200, "foto");
    }
  };
}

/* os anúncios: o caso real, a polegada, o fornecedor que não tem a medida e
   o anúncio que não declara medida nenhuma */
var ANUNCIOS = [
  { id: "MLB9100000001", nome: "Disco De Corte Inox 4.1/2 115mm Para Esmerilhadeira", preco: 12.9,
    forn: [DISCO] },
  { id: "MLB9100000002", nome: "Disco Corte Fino Inox 4.1/2 X 1,0 Para Esmerilhadeira", preco: 12.9,
    forn: [DISCO, OUTRA, SEM] },
  { id: "MLB9100000003", nome: "Disco De Corte Diamantado Segmentado 230mm", preco: 39.9,
    forn: [DISCO, OUTRA] },
  { id: "MLB9100000004", nome: "Disco De Corte Vidro Porcelanato Diamantado Verde", preco: 12.9,
    forn: [DISCO, OUTRA, SEM] },
  {id:"MLB9100000005",nome:"Disco de corte 115mm",preco:30,forn:[BARATO]},
  {id:"MLB9100000006",nome:"Esmerilhadeira 150mm",preco:300,forn:[ACESSORIO]},
  {id:"MLB9100000007",nome:"Disco de corte 115mm",preco:30,forn:[SO_MEDIDAS]},
  {id:"MLB9100000008",nome:"Disco de corte 115mm",preco:30,forn:[FLANGE]},
  {id:"MLB9100000009",nome:"Capacete fechado moto preto",preco:800,forn:[CAPACETE]},
  {id:"MLB9100000010",nome:"Garrafa Térmica500ml Aço Inox",preco:100,forn:[TAMPA]},
  {id:"MLB9100000011",nome:"Toalha de banho70x140cm",preco:100,forn:[TOALHA]},
  {id:"MLB9100000012",nome:"Toalha70x70cm",preco:100,forn:[QUADRADA]},
  {id:"MLB9100000013",nome:"Toalha140x30cm",preco:100,forn:[ESTREITA]},
  {id:"MLB9100000014",nome:"Parafuso M6 25mm",preco:30,forn:[ROSCA]},
  {id:"MLB9100000015",nome:"Parafuso M6x0,75x25mm",preco:30,forn:[PASSO]},
  {id:"MLB9100000016",nome:"Garrafa térmica500ml",preco:100,forn:[VOLUME]},
  {id:"MLB9100000017",nome:"Kit 50 Discos de corte115mm",preco:200,forn:[BARATO,FORA_KIT,OUTRA]},
  {id:"MLB9100000018",nome:"Parafuso M6x25",preco:30,forn:[ROSCA_CURTA]},
  {id:"MLB9100000019",nome:"Broca 6x100x150mm",preco:100,forn:[BROCA_ORDEM]},
  {id:"MLB9100000020",nome:"Toalha 70x140cm",preco:100,forn:[TOALHA_PARCIAL]},
  {id:"MLB9100000021",nome:"Broca 6 mm comprimento 100 mm",preco:100,forn:[BROCA_PALAVRAS]},
  {id:"MLB9100000022",nome:"Parafuso sextavado 25mm M6",preco:100,forn:[ROSCA_PAPEIS]},
  {id:"MLB9100000023",nome:"Parafuso M6 comprimento 25mm passo 0,75mm",preco:100,forn:[ROSCA_PASSO_NOMEADO]},
  {id:"MLB9100000024",nome:"Parafuso M6x25",preco:100,forn:[ROSCA_PASSO_EXTRA]},
  {id:"MLB9100000025",nome:"Parafuso M6x1x25",preco:100,forn:[ROSCA_PASSO_FALTA]},
  {id:"MLB9100000026",nome:"Prisioneiro sextavado 25mm M6",preco:100,forn:[PRISIONEIRO]},
  {id:"MLB9100000027",nome:"Parafuso 6x25mm",preco:100,forn:[ROSCA_SEM_M]},
  {id:"MLB9100000028",nome:"Parafuso 6mm x 25mm",preco:100,forn:[ROSCA_UNIDADES]},
  {id:"MLB9100000029",nome:"Disco de corte 115mm",preco:30,forn:[SERIE_X]},
  {id:"MLB9100000030",nome:"Disco de corte 115mm",preco:30,forn:[SERIE_ASTERISCO]},
  {id:"MLB9100000031",nome:"Disco de corte 115mm",preco:30,forn:[SERIE_VEZES]},
  {id:"MLB9100000032",nome:"Parafuso M6x25",preco:30,forn:[SERIE_M]},
  {id:"MLB9100000033",nome:"Disco de corte 115x1.2x22mm",preco:30,forn:[DISCO_TRES]},
  {id:"MLB9100000034",nome:'Disco de corte 4.5" 115x1.2x22mm',preco:30,forn:[DISCO_DUPLO]},
  {id:"MLB9100000035",nome:"Disco 115 mm furo 22 mm espessura 1,2 mm",preco:30,forn:[DISCO_PAPEIS]},
  {id:"MLB9100000036",nome:"Disco 115x1,2x22mm",preco:30,forn:[DISCO_UNIDADES]},
  {id:"MLB9100000037",nome:"Disco 115x1,2x22mm",preco:30,forn:[DISCO_MISTO_A]},
  {id:"MLB9100000038",nome:"Disco 115x1,2x22mm",preco:30,forn:[DISCO_MISTO_B]},
  {id:"MLB9100000039",nome:"Disco 115x1,2x22mm",preco:30,forn:[DISCO_PARCIAL]}
];

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-medida-"));
function sair() {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  console.log("");
  if (erros) {
    console.error("FALHOU: " + erros + " de " + casos + " caso(s) — a variante da conta não é a da medida do anúncio.");
    process.exit(1);
  }
  console.log("OK: " + casos + " caso(s) — a variante que entra na conta é a da medida do anúncio, e quem não a tem sai do destaque com o motivo.");
  process.exit(0);
}

(async function () {
  try {
    /* a raiz temporária: os scripts, o núcleo e os padrões de config de verdade */
    ["scripts", "nucleo"].forEach(function (d) {
      fs.cpSync(path.join(RAIZ, d), path.join(tmp, d), { recursive: true,
        filter: function (src) { return !/[\\/]fixtures([\\/]|$)/.test(src) && (fs.statSync(src).isDirectory() || /\.js$/.test(src)); } });
    });
    fs.copyFileSync(path.join(RAIZ,"server.js"),path.join(tmp,"server.js"));
    fs.mkdirSync(path.join(tmp, "config"), { recursive: true });
    fs.readdirSync(path.join(RAIZ, "config")).filter(function (f) { return /\.padrao\.json$/.test(f); })
      .forEach(function (f) { fs.copyFileSync(path.join(RAIZ, "config", f), path.join(tmp, "config", f)); });
    var fila = path.join(tmp, "dados", "fila");
    var resultados = path.join(tmp, "dados", "resultados");
    fs.mkdirSync(fila, { recursive: true });
    fs.mkdirSync(resultados, { recursive: true });

    for (var i = 0; i < ANUNCIOS.length; i++) {
      var a = ANUNCIOS[i];
      var saida = await Coleta.processar(contextoFalso(a.forn),
        { id: a.id, nome: a.nome, fotos: ["https://exemplo.invalid/" + a.id + ".webp"] });
      if (a.id === "MLB9100000009") saida.candidatos[0].funcao = "exato";
      if(a.id==="MLB9100000017")saida.candidatos.forEach(function(c){c.visaoMatch=true;c.conferencia={cumpre:["tipo"],falhou:[],duvida:[]};});
      fs.writeFileSync(path.join(resultados, a.id + ".json"), JSON.stringify(saida, null, 2));
    }
    var agora = new Date().toISOString();
    fs.writeFileSync(path.join(fila, "meli.json"), JSON.stringify({
      pedido: "teste-medida", palavraChave: "disco de corte", geradoEm: agora,
      produtos: ANUNCIOS.map(function (a) { return { id: a.id, nome: a.nome, menorPreco: a.preco }; })
    }, null, 2));
    fs.writeFileSync(path.join(fila, "jobs.json"), JSON.stringify(ANUNCIOS.map(function (a) {
      return { id: a.id, nome: a.nome, fotos: [] };
    }), null, 2));
    fs.writeFileSync(path.join(fila, "referencias.json"), "{}");

    /* sem portão de identidade e sem corte de margem: aqui se mede a escolha
       da variante, e os dois cortes esconderiam o card que ela produz */
    var env = Object.assign({}, process.env, {
      JOOM_EXIGIR_VISAO: "0", JOOM_MIN_CONTRIBUICAO_PCT: "-100000", JOOM_SEM_VISAO: "1"
    });
    var log = "";
    ["calcular.js", "escolhas-da-funcao.js", "montar-data.js"].forEach(function (s) {
      log += execFileSync(process.execPath, [path.join(tmp, "scripts", s)],
        { cwd: tmp, env: env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    });

    var janela = {};
    new Function("window", fs.readFileSync(path.join(tmp, "data.js"), "utf8"))(janela);
    var d = janela.JOOM_DATA;
    var porId = {};
    (d.achados || []).forEach(function (x) { porId[x.id] = x; });
    function forn(idAnuncio, productId) {
      var a = porId[idAnuncio];
      return a && a.custo.fornecedores.filter(function (f) { return f.url && f.url.indexOf(productId) !== -1; })[0];
    }
    /* o PADRÃO da memória de custos, e não o de quem roda: o número impresso
       tem de ser o mesmo em qualquer máquina */
    var custos = JSON.parse(fs.readFileSync(Config.par("custos").ARQ_PADRAO, "utf8"));
    function margem(preco, custo) {
      return CalculoML.avaliar(preco, custo, ContaDoProduto.parametros(custos, {}).cfg).margemContribuicaoPct;
    }

    /* o caso real: o mesmo fornecedor tem 107/115/125/180, o anúncio é de 115 */
    var real = porId["MLB9100000001"];
    var dReal = real && real.custo.fornecedores[0];
    if (dReal) {
      console.log("       anúncio de 115 mm a R$ 12,90 — destaque: \"" + dReal.variante + "\" a R$ " +
        dReal.valor.toFixed(2).replace(".", ",") + " · margem de contribuição " +
        margem(12.9, dReal.valor).toFixed(1).replace(".", ",") + "%");
    }
    conferir("caso sintético (115 mm): a variante do destaque é a de 115 mm",
      dReal && dReal.variante, nomeDe(115).nome);
    conferir("caso sintético (115 mm): o custo é o preço DESSA variante (R$ " + nomeDe(115).preco + "), não o da de 107 (R$ " + nomeDe(107).preco + ")",
      dReal && dReal.valor, nomeDe(115).preco);
    conferir("caso sintético (115 mm): a posição da variante aponta para ela na JoomPro",
      dReal && [dReal.variantePos, dReal.varianteDe], [varsDisco.indexOf(nomeDe(115)) + 1, 4]);

    var pol = forn("MLB9100000002", DISCO);
    conferir("anúncio em polegada (4.1/2\"): o fornecedor entra com a variante de 115 mm",
      pol && [pol.variante, pol.valor], [nomeDe(115).nome, nomeDe(115).preco]);
    var anPol = porId["MLB9100000002"];
    var fora = anPol && anPol.custo.descartados.filter(function (x) { return x.url.indexOf(OUTRA) !== -1; })[0];
    conferir("fornecedor sem a medida não entra calado com outra: sai do destaque e da conta",
      [!!forn("MLB9100000002", OUTRA), !!fora], [false, true]);
    conferir("e o card diz por quê",
      fora && fora.motivo, 'medidas não confirmadas para 4 1/2" (variantes lidas: 107 e 125 mm)');
    conferir("e o produto conta quantos saíram pela medida",
      anPol && anPol.custo.descartadosPorMedida, 1);
    var kitComMedida=porId.MLB9100000017;
    var recusaDoKit=kitComMedida.custo.descartados.filter(function(f){return f.url.indexOf(FORA_KIT)!==-1;})[0];
    var recusaIncerta=kitComMedida.custo.descartados.filter(function(f){return f.url.indexOf(OUTRA)!==-1;})[0];
    conferir("descarte por medida usa custo da venda do Kit50",[recusaDoKit.custoEfetivo,recusaDoKit.multiplicador,recusaDoKit.kitSuspeito,recusaDoKit.entrega],[100,50,50,1]);
    conferir("consumidor do recusado recebe custo100 em vez de preco2",require("../nucleo/conta-do-produto.js").custoDoFornecedor(recusaDoKit,1),100);
    conferir("medida descartada preserva aviso quando fornecedor nao diz quantidade",!!recusaIncerta.quantidade.aConfirmar,true);
    conferir("variante sem medida no nome não é cortada (o fornecedor segue, sem afirmar a medida)",
      !!forn("MLB9100000002", SEM), true);
    /* a ordem que o escolhas.json gravou, menos quem saiu pela medida */
    function quem(url) {
      return [DISCO, OUTRA, SEM].filter(function (id) { return String(url).indexOf(id) !== -1; })[0];
    }
    var escolhas = JSON.parse(fs.readFileSync(path.join(fila, "escolhas.json"), "utf8"));
    var resPol = JSON.parse(fs.readFileSync(path.join(resultados, "MLB9100000002.json"), "utf8"));
    var ordemEscolhas = escolhas.produtos.filter(function (p) { return p.id === "MLB9100000002"; })[0]
      .fornecedores.filter(function (f) { return !(f.medida && f.medida.status === "outra"); })
      .map(function (f) { return resPol.candidatos[f.indice].productId; });
    conferir("os que sobram mantêm a ordem do escolhas.json (filtro, não reordenação)",
      anPol && anPol.custo.fornecedores.map(function (f) { return quem(f.url); }), ordemEscolhas);

    conferir("nenhum fornecedor tem 230 mm: o produto sai do painel",
      !!porId["MLB9100000003"], false);
    conferir("e vira contador", d.ocultadosSemMedida, 3);
    var cortado = (d.semMedida || []).filter(function (x) { return x.id === "MLB9100000003"; })[0];
    conferir("e a lista diz qual, a medida dele e quantos fornecedores vendem outra",
      cortado && [cortado.medidaDoAnuncio, cortado.candidatosForaDaMedida], ["230 mm", 2]);
    conferir("e não é contado como \"sem fornecedor\" nem como \"a foto não confere\"",
      [d.semCusto, d.ocultadosVisaoReprovou], [0, 0]);

    var semMed = porId["MLB9100000004"];
    var dSem = semMed && semMed.custo.fornecedores[0];
    conferir("anúncio sem medida no título: nada muda (a mais barata acima do piso, como antes)",
      dSem && [dSem.variante, dSem.valor], ["Disco 107*1.2*16mm", 0.95]);
    conferir("anúncio sem medida no título: ninguém sai pela medida",
      semMed && semMed.custo.descartadosPorMedida, 0);
    conferir("o log da esteira diz o que a medida fez",
      /medida do anúncio: 37 anúncio\(s\) declaram/.test(log) &&
      /3 sem custo utilizavel na medida do anuncio/.test(log), true);

    conferir("medida correta abaixo do piso não é excluída", porId.MLB9100000005 && porId.MLB9100000005.custo.fornecedores[0].valor, 1.45);
    conferir("acessório barato não vira o preço da máquina", porId.MLB9100000006 && [porId.MLB9100000006.custo.fornecedores[0].valor,porId.MLB9100000006.custo.fornecedores[0].medida.status], [100,"sem"]);
    conferir("nomes só com medida também escolhem 115mm abaixo do piso", porId.MLB9100000007 && porId.MLB9100000007.custo.fornecedores[0].valor,1.45);
    conferir("flange abaixo do piso não vira custo nem outra medida substitui 115mm", !!porId.MLB9100000008,false);
    conferir("sem medida, recuperar produto acima da viseira mantém não conferido", porId.MLB9100000009 && [porId.MLB9100000009.custo.fornecedores[0].valor,porId.MLB9100000009.custo.fornecedores[0].naoConferido], [300,true]);
    conferir("tampa da mesma medida não vira custo da garrafa",porId.MLB9100000010 && porId.MLB9100000010.custo.fornecedores[0].valor,24);
    conferir("toalha com dimensões invertidas continua compatível",porId.MLB9100000011 && porId.MLB9100000011.custo.fornecedores[0].medida.status,"casa");
    conferir("70x140 não comprova os dois lados de70x70",porId.MLB9100000012 && porId.MLB9100000012.custo.fornecedores[0].valor,30);
    conferir("largura30cm não some do anúncio140x30cm",porId.MLB9100000013 && porId.MLB9100000013.custo.fornecedores[0].valor,30);
    conferir("M6 separado do comprimento não escolhe M8",porId.MLB9100000014 && porId.MLB9100000014.custo.fornecedores[0].valor,2);
    conferir("passo0,75 não aceita passo1",porId.MLB9100000015 && porId.MLB9100000015.custo.fornecedores[0].valor,2);
    conferir("cadeia sem mm escolhe M6x25 em vez de M8x25 ou M6x30",porId.MLB9100000018&&[porId.MLB9100000018.custo.fornecedores[0].variante,porId.MLB9100000018.custo.fornecedores[0].valor],["M6x25",2]);
    conferir("montagem escolhe broca com ordem tecnica correta a12, nao inversa a10",porId.MLB9100000019&&[porId.MLB9100000019.custo.fornecedores[0].variante,porId.MLB9100000019.custo.fornecedores[0].valor],["6x100x150mm",12]);
    conferir("montagem conserva toalha parcial pendente em vez de descartar",porId.MLB9100000020&&porId.MLB9100000020.custo.fornecedores[0].medida.status,"sem");
    conferir("montagem conserva broca com dimensoes separadas por palavras",porId.MLB9100000021&&[porId.MLB9100000021.custo.fornecedores[0].variante,porId.MLB9100000021.custo.fornecedores[0].valor],["6x100mm",12]);
    conferir("montagem usa diametroM6 mesmo apos comprimento25",porId.MLB9100000022&&[porId.MLB9100000022.custo.fornecedores[0].variante,porId.MLB9100000022.custo.fornecedores[0].valor],["M6x25",12]);
    conferir("montagem usa passo nomeado mesmo apos comprimento",porId.MLB9100000023&&[porId.MLB9100000023.custo.fornecedores[0].variante,porId.MLB9100000023.custo.fornecedores[0].valor],["M6x0,75x25",12]);
    conferir("montagem conserva variante com passo adicional",porId.MLB9100000024&&[porId.MLB9100000024.custo.fornecedores[0].variante,porId.MLB9100000024.custo.fornecedores[0].medida.status],["M6x1x25","casa"]);
    conferir("montagem conserva variante pendente sem passo exigido",porId.MLB9100000025&&porId.MLB9100000025.custo.fornecedores[0].medida.status,"sem");
    conferir("montagem respeita rosca sem nome parafuso",porId.MLB9100000026&&[porId.MLB9100000026.custo.fornecedores[0].variante,porId.MLB9100000026.custo.fornecedores[0].valor],["M6x25",12]);
    conferir("montagem concilia cadeia de parafuso com e semM",porId.MLB9100000027&&[porId.MLB9100000027.custo.fornecedores[0].variante,porId.MLB9100000027.custo.fornecedores[0].valor],["M6x1x25",12]);
    conferir("montagem concilia unidade repetida no anuncio",porId.MLB9100000028&&[porId.MLB9100000028.custo.fornecedores[0].variante,porId.MLB9100000028.custo.fornecedores[0].valor],["M6x1x25",12]);
    ["MLB9100000029","MLB9100000030","MLB9100000031","MLB9100000032"].forEach(function(id){conferir("serie dimensional conserva opcao correta abaixo do piso "+id,porId[id]&&[porId[id].custo.fornecedores[0].valor,porId[id].custo.fornecedores[0].medida.status],[1.45,"casa"]);});
    conferir("montagem escolhe disco espessura1,2 furo22 a5 nao erradoa2",porId.MLB9100000033&&[porId.MLB9100000033.custo.fornecedores[0].variante,porId.MLB9100000033.custo.fornecedores[0].valor],["Disco 115x1.2x22mm",5]);
    conferir("montagem normaliza dupla grafia nas duas pontas",porId.MLB9100000034&&[porId.MLB9100000034.custo.fornecedores[0].variante,porId.MLB9100000034.custo.fornecedores[0].valor],['Disco 4.5" 115x1.2x22mm',5]);
    conferir("montagem compara papeis de furo e espessura nomeados",porId.MLB9100000035&&[porId.MLB9100000035.custo.fornecedores[0].variante,porId.MLB9100000035.custo.fornecedores[0].valor],["115x1,2x22mm",5]);
    conferir("montagem rejeita disco de unidade repetida divergente e escolhe5",porId.MLB9100000036&&[porId.MLB9100000036.custo.fornecedores[0].variante,porId.MLB9100000036.custo.fornecedores[0].valor],["115mm x 1,2mm x 22mm",5]);
    ["MLB9100000037","MLB9100000038"].forEach(function(id){conferir("montagem rejeita disco divergente com grafia mista "+id,porId[id]&&porId[id].custo.fornecedores[0].valor,5);});
    conferir("montagem rejeita parcial divergente e conserva parcial compativel pendente",porId.MLB9100000039&&[porId.MLB9100000039.custo.fornecedores[0].valor,porId.MLB9100000039.custo.fornecedores[0].medida.status],[5,"sem"]);
    conferir("100ml não entra no custo da garrafa500ml",!!porId.MLB9100000016,false);
    conferir("volume incompatível entra no contador de medida",(d.semMedida||[]).some(function(x){return x.id==="MLB9100000016";}),true);
    conferir("flange fica na lista de medida, não sem fornecedor",(d.semMedida || []).some(function(x){return x.id === "MLB9100000008";}),true);
    /* a base grava o contador — o Histórico soma o que a aba Buscar mostra */
    process.env.JOOM_BASE_DIR = path.join(tmp, "base");
    var Banco = require("../nucleo/banco.js");
    Banco.salvarBusca(d);
    var buscas = fs.readFileSync(path.join(tmp, "base", "buscas.jsonl"), "utf8").trim().split("\n");
    var gravada = JSON.parse(buscas[buscas.length - 1]);
    conferir("a base grava o contador da medida junto dos outros cortes",
      gravada.ocultados && gravada.ocultados.semMedida, 3);
    var snapshot = Banco.snapshotDoProduto("MLB9100000002");
    var snapshotPendente=Banco.snapshotDoProduto("MLB9100000006");
    conferir("snapshot preserva medida pendente do fornecedor aprovado",
      snapshotPendente.fornecedores[0].medida&&snapshotPendente.fornecedores[0].medida.status,"sem");
    conferir("o histórico preserva o motivo do descarte por medida",
      snapshot.recusados.filter(function (f) { return f.medida && f.medida.status === "outra"; })[0].motivo,
      'medidas não confirmadas para 4 1/2" (variantes lidas: 107 e 125 mm)');
    var snapKit=Banco.snapshotDoProduto("MLB9100000017"),snapRecusa=snapKit.recusados.filter(function(f){return f.url.indexOf(FORA_KIT)!==-1;})[0];
    conferir("snapshot preserva conta e veredito do descarte por medida",[snapRecusa.custoEfetivo,snapRecusa.multiplicador,snapRecusa.kitSuspeito,snapRecusa.entrega,snapRecusa.visaoMatch],[100,50,50,1,true]);
    conferir("snapshot preserva aviso da quantidade incerta do descarte",!!snapKit.recusados.filter(function(f){return f.url.indexOf(OUTRA)!==-1;})[0].quantidade.aConfirmar,true);
    var srvKit=await require("./servidor-de-teste.js").subir({raiz:tmp,env:{JOOM_BASE_DIR:path.join(tmp,"base")}});
    try{
      for(var fonteKit of ["atual","arquivada"]){
        if(fonteKit==="arquivada")fs.renameSync(path.join(tmp,"data.js"),path.join(tmp,"data.js.guardado"));
        var respostaKit=await new Promise(function(ok,falha){require("http").get("http://127.0.0.1:"+srvKit.porta+"/api/conferencia?id=MLB9100000017",function(r){var b="";r.on("data",function(d){b+=d;});r.on("end",function(){ok(JSON.parse(b));});}).on("error",falha);});
        var candidatoKit=(respostaKit.candidatos||[]).filter(function(c){return String(c.url).indexOf(FORA_KIT)!==-1;})[0];
        conferir("rota "+fonteKit+" usa custo da venda no descarte de medida",candidatoKit&&candidatoKit.custo,100);
      }
    }finally{await srvKit.encerrar();}
  } catch (e) {
    erros++;
    console.error("  ERRO a corrente não rodou: " + (e.stderr ? String(e.stderr).slice(0, 600) : (e.stack || e.message)));
  }
  sair();
})();
