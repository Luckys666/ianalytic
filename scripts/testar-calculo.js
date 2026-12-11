/* ============================================================
   testar-calculo.js — golden set da conta

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   O `nucleo/calculo-ml.js` decide a margem, e a margem É o produto: o painel
   inteiro existe para responder "vale a pena importar este item?". Até
   16/08/2026 ele tinha 373 linhas e ZERO teste — a peça mais cara do projeto
   era a única sem rede de segurança. O léxico tinha golden set, o kit-parser
   tinha golden set, a conta não.

   Um erro aqui não quebra nada: o painel abre, os cards aparecem, os números
   saem bonitos e errados. Foi assim com a coluna "<199" do Full Super, que
   ninguém exercitava — um produto de R$ 120 pagava R$ 20,95 de frete no lugar
   de R$ 6,00 e sumia do painel por falta de margem, sem uma linha na tela
   dizendo por quê.

   O QUE ELE COBRE
   1. frete — os degraus da tabela, os tetos e o fallback de categoria
   2. faixa de peso — as fronteiras, onde o "<=" decide
   3. a conta — dois casos fechados à mão, número a número
   4. invariantes — o que tem que valer para QUALQUER entrada
   5. a tabela — estrutura e monotonicidade, que pegam erro de digitação

   O item 4 é o que mais protege: as fórmulas de margem de lucro, margem de
   contribuição e custo máximo são três jeitos de escrever a mesma álgebra, e
   uma divergência entre elas é exatamente o erro que passa despercebido.

       node scripts/testar-calculo.js
   ============================================================ */

var C = require("../nucleo/calculo-ml.js");

var erros = 0;
var casos = 0;

/* Dinheiro em ponto flutuante nunca fecha exato: 0.1+0.2 já não é 0.3. Meio
   centavo é a tolerância — mais folgado que isso deixaria passar erro de conta,
   mais apertado reprovaria aritmética correta. */
function perto(a, b) { return Math.abs(a - b) < 0.005; }

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = (typeof esperado === "number") ? perto(obtido, esperado) : obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + obtido + ", esperado " + esperado));
}

function titulo(t) { console.log("\n" + t); }

/* ------------------------------------------------ 1. frete: os degraus */
titulo("frete — os degraus da tabela do ML");

/* O salto do frete grátis é o degrau que muda decisão de preço: um centavo a
   mais no anúncio custa R$ 4,80 de frete ao vendedor. É por isso que anúncio
   de R$ 78,90 existe. */
conferir("0,3 kg · R$ 78,99 → antes do frete grátis", C.calcularFrete(78.99, 0.3, "default"), 8.15);
conferir("0,3 kg · R$ 79,00 → o degrau do frete grátis", C.calcularFrete(79, 0.3, "default"), 12.95);

conferir("0,3 kg · R$ 99,99", C.calcularFrete(99.99, 0.3, "default"), 12.95);
conferir("0,3 kg · R$ 100,00", C.calcularFrete(100, 0.3, "default"), 14.95);
conferir("0,3 kg · R$ 199,99", C.calcularFrete(199.99, 0.3, "default"), 19.05);
conferir("0,3 kg · R$ 200,00 → última coluna", C.calcularFrete(200, 0.3, "default"), 21.65);

/* REGRESSÃO: a coluna "<199" só existe no Full Super e não era exercida por
   nada. Todo preço de R$ 99 a R$ 198,99 caía no "inf" — 3,5x o frete certo. */
conferir("full_super · R$ 120 · a coluna <199", C.calcularFrete(120, 0.3, "full_super"), 6.00);
conferir("full_super · R$ 198,99 · ainda na <199", C.calcularFrete(198.99, 0.3, "full_super"), 6.00);
conferir("full_super · R$ 199 · cai para inf", C.calcularFrete(199, 0.3, "full_super"), 20.95);

titulo("frete — os tetos abaixo de R$ 19");

/* Sem o teto, um produto de R$ 10 pagaria R$ 5,65 de frete: 56% do preço. */
conferir("default · R$ 10 → teto de 50% do preço", C.calcularFrete(10, 0.3, "default"), 5.00);
conferir("default · R$ 18,99 → tabela, o teto não morde", C.calcularFrete(18.99, 0.3, "default"), 5.65);
conferir("full_super · R$ 4 → teto de 25%", C.calcularFrete(4, 0.3, "full_super"), 1.00);
conferir("full_super · R$ 28 → tabela (1,50), abaixo do teto", C.calcularFrete(28, 0.3, "full_super"), 1.50);
/* Usados são a exceção declarada: sem teto nenhum. */
conferir("usados · R$ 10 → sem teto, paga 8,07", C.calcularFrete(10, 0.3, "usados"), 8.07);

titulo("frete — bordas e fallback");

conferir("preço 0 → frete 0", C.calcularFrete(0, 0.3, "default"), 0);
conferir("preço negativo → frete 0", C.calcularFrete(-5, 0.3, "default"), 0);
conferir("categoria inexistente → cai no default",
  C.calcularFrete(50, 0.3, "categoria-que-nao-existe"), C.calcularFrete(50, 0.3, "default"));
conferir("peso undefined → assume o padrão de 0,3 kg",
  C.calcularFrete(50, undefined, "default"), C.calcularFrete(50, 0.3, "default"));
/* Peso acima da última faixa nomeada usa a linha "inf" — a mais cara. Errar
   para o lado do frete maior é errar para o lado seguro: a margem sai menor
   que a real, e o painel não promete o que não pode entregar. */
conferir("peso 500 kg → linha inf", C.calcularFrete(50, 500, "default"), C.FRETES["default"]["weight_inf"]["<79"]);

/* ------------------------------------------------ 2. faixa de peso */
titulo("faixa de peso — as fronteiras, onde o <= decide");

conferir("0,3 kg", C.faixaPeso(0.3), "weight_0.3");
conferir("0,31 kg → já é a faixa de 500 g", C.faixaPeso(0.31), "weight_0.5");
conferir("0,5 kg", C.faixaPeso(0.5), "weight_0.5");
conferir("1 kg", C.faixaPeso(1), "weight_1");
conferir("150 kg → última faixa nomeada", C.faixaPeso(150), "weight_150");
conferir("150,01 kg → inf", C.faixaPeso(150.01), "weight_inf");

/* ------------------------------------------------ 3. a conta, à mão */
titulo("a conta — caso âncora, conferido número a número");

/* R$ 100 de venda, R$ 20 de custo, padrões (ML 16,5% · imposto 7% ·
   operacional 10% · TACoS 0 · 0,3 kg · default).

     frete        = 14,95   (faixa até R$ 120, tabela de 24/08/2026)
     comissão ML  = 100·0,165 + 14,95 = 31,45
     imposto      = 7,00
     operacional  = 10,00
     margem lucro = 1 − (20+14,95)/100 − 0,165 − 0,07 − 0 − 0,10 = 31,55%
     lucro        = 31,55
     variáveis    = 20 + 31,45 + 7 = 58,45
     contribuição = (100 − 58,45)/100 = 41,55%
     ROI          = 31,55/20 = 157,75%
*/
var a = C.avaliar(100, 20, {});
conferir("R$ 100 × R$ 20 · frete", a.frete, 14.95);
conferir("R$ 100 × R$ 20 · comissão ML (com frete dentro)", a.comissaoMl, 31.45);
conferir("R$ 100 × R$ 20 · imposto", a.impostos, 7.00);
conferir("R$ 100 × R$ 20 · operacional", a.operacional, 10.00);
conferir("R$ 100 × R$ 20 · lucro", a.lucro, 31.55);
conferir("R$ 100 × R$ 20 · margem de lucro %", a.margemLucroPct, 31.55);
conferir("R$ 100 × R$ 20 · margem de contribuição %", a.margemContribuicaoPct, 41.55);
conferir("R$ 100 × R$ 20 · ROI %", a.roiPct, 157.75);
conferir("R$ 100 × R$ 20 · saudável: lucro", a.saudavel.margemLucro, true);
conferir("R$ 100 × R$ 20 · saudável: contribuição", a.saudavel.margemContribuicao, true);
conferir("R$ 100 × R$ 20 · saudável: ROI", a.saudavel.roi, true);

/* O caso que REPROVA importa tanto quanto o que aprova: é o produto que o
   painel tem que recusar. R$ 59 de venda com R$ 45 de custo dá prejuízo. */
var b = C.avaliar(59, 45, {});
conferir("R$ 59 × R$ 45 · margem de lucro % (negativa)", b.margemLucroPct, -23.58474576);
conferir("R$ 59 × R$ 45 · lucro (negativo)", b.lucro, -13.915);
conferir("R$ 59 × R$ 45 · ROI % (negativo)", b.roiPct, -30.92222222);
conferir("R$ 59 × R$ 45 · saudável: lucro", b.saudavel.margemLucro, false);
conferir("R$ 59 × R$ 45 · saudável: contribuição", b.saudavel.margemContribuicao, false);

titulo("a conta — bordas que não podem virar NaN");

var z = C.avaliar(0, 0, {});
conferir("preço 0 · margem de lucro", z.margemLucroPct, 0);
conferir("preço 0 · contribuição", z.margemContribuicaoPct, 0);
conferir("preço 0 · ROI", z.roiPct, 0);
/* Custo zero daria ROI infinito. O código devolve 0 de propósito — um card com
   "ROI ∞" seria pior que um card sem ROI. */
conferir("custo 0 · ROI é 0, não infinito", C.avaliar(100, 0, {}).roiPct, 0);
/* Configuração suja não pode contaminar a conta: cai nos padrões. */
var sujo = C.avaliar(100, 20, { comissaoMlPct: "16,5", impostoPct: null, operacionalPct: NaN });
conferir("cfg com lixo → usa os padrões", sujo.margemLucroPct, a.margemLucroPct);

titulo("custo desconhecido — o veredito mais caro do painel");

/* Achado na revisão de 16/08: o custo era o único insumo que não passava por
   num(), e ele chega null de propósito (o banco grava `custoEfetivo: null`
   quando ninguém achou fornecedor). Medido antes do conserto:
   `avaliar(129.90, null)` devolvia 63,84% de contribuição e `saudavel: true` —
   o painel aprovando a importação de algo cujo custo ninguém descobriu. */
var semCusto = C.avaliar(129.90, null, {});
conferir("custo null · custoConhecido", semCusto.custoConhecido, false);
conferir("custo null · não aprova por contribuição", semCusto.saudavel.margemContribuicao, false);
conferir("custo null · não aprova por lucro", semCusto.saudavel.margemLucro, false);
conferir("custo null · não aprova por ROI", semCusto.saudavel.roi, false);
conferir("custo undefined · custoConhecido", C.avaliar(100, undefined, {}).custoConhecido, false);
/* Custo em texto virava NaN, e NaN passa por `!= null` — ia parar no arquivo
   append-only como margem "null", apagando uma margem real para sempre. */
conferir("custo em texto não vira NaN", isNaN(C.avaliar(100, "12.5", {}).margemLucroPct), false);
conferir("custo negativo → desconhecido", C.avaliar(100, -5, {}).custoConhecido, false);
/* Zero é um custo CONHECIDO — brinde, amostra, saldo. Não é o mesmo que "não sei". */
conferir("custo 0 é conhecido", C.avaliar(100, 0, {}).custoConhecido, true);
conferir("custo normal é conhecido", C.avaliar(100, 20, {}).custoConhecido, true);

titulo("a margem mínima do CLIENTE manda no veredito");

/* O campo existe na aba Custos, o painel grava, o servidor valida, o taxas()
   normaliza — e o veredito lia a recomendação de fábrica. Quem pedisse 30%
   continuava recebendo verde a partir de 10%. */
conferir("32,15% de lucro · mínimo 30 → aprova",
  C.avaliar(100, 20, { margemLucroMinimaPct: 30 }).saudavel.margemLucro, true);
conferir("32,15% de lucro · mínimo 35 → NÃO aprova",
  C.avaliar(100, 20, { margemLucroMinimaPct: 35 }).saudavel.margemLucro, false);
conferir("sem configurar, o padrão de 10% continua valendo",
  C.avaliar(100, 20, {}).saudavel.margemLucro, true);

/* ------------------------------------------------ 4. invariantes */
titulo("invariantes — o que vale para QUALQUER entrada");

var PRECOS = [5, 18.99, 19, 28, 29, 49, 78.99, 79, 99, 100, 120, 150, 198.99, 199, 200, 499.90];
var CUSTOS = [0.28, 1, 5, 20, 90];
var CFGS = [
  {},
  { comissaoMlPct: 14, impostoPct: 4, operacionalPct: 0, tacosPct: 0 },
  { comissaoMlPct: 19, impostoPct: 12, operacionalPct: 15, tacosPct: 5, categoriaFrete: "full_super" },
  { comissaoMlPct: 16.5, impostoPct: 7, operacionalPct: 10, tacosPct: 3, categoriaFrete: "especiais", pesoPadraoKg: 2 }
];

var falhasInv = { contribuicao: 0, lucro: 0, roi: 0, roundtrip: 0 };

PRECOS.forEach(function (preco) {
  CUSTOS.forEach(function (custo) {
    CFGS.forEach(function (cfg) {
      var r = C.avaliar(preco, custo, cfg);
      var t = C.taxas(cfg);

      /* A contribuição não desconta o operacional; a margem de lucro sim.
         A diferença entre as duas é EXATAMENTE o operacional — se um dia
         deixar de ser, uma das duas fórmulas mudou sem a outra. */
      if (!perto(r.margemContribuicaoPct - r.margemLucroPct, t.operacional * 100)) falhasInv.contribuicao++;

      /* lucro é a margem aplicada ao preço, e nada mais */
      if (!perto(r.lucro, preco * r.margemLucroPct / 100)) falhasInv.lucro++;

      /* ROI é lucro sobre o que foi desembolsado no produto */
      if (custo > 0 && !perto(r.roiPct, r.lucro / custo * 100)) falhasInv.roi++;
    });
  });
});

/* Ida e volta: custoMaximo responde "quanto posso pagar para fechar com X% de
   margem". Alimentar a conta com essa resposta tem que devolver exatamente X%.
   As duas fórmulas são a mesma álgebra escrita de dois jeitos, e este é o
   teste que percebe se uma delas mudar sozinha. */
[0, 10, 20, 30, 45].forEach(function (margem) {
  PRECOS.forEach(function (preco) {
    CFGS.forEach(function (cfg) {
      var teto = C.custoMaximo(preco, cfg, margem);
      if (teto <= 0) return;   /* preço que não fecha nem com custo zero */
      if (!perto(C.avaliar(preco, teto, cfg).margemLucroPct, margem)) falhasInv.roundtrip++;
    });
  });
});

var totalInv = PRECOS.length * CUSTOS.length * CFGS.length;
conferir("contribuição − lucro = operacional (" + totalInv + " combinações)", falhasInv.contribuicao, 0);
conferir("lucro = preço × margem (" + totalInv + " combinações)", falhasInv.lucro, 0);
conferir("ROI = lucro ÷ custo (" + totalInv + " combinações)", falhasInv.roi, 0);
conferir("custoMaximo ida e volta bate com avaliar", falhasInv.roundtrip, 0);

/* ------------------------------------------------ 5. a tabela de fretes */
titulo("tabela de fretes — estrutura e monotonicidade");

/* Ordena as colunas pelo teto de preço que cada uma representa. */
function tetoDaColuna(c) { return c === "inf" ? Infinity : parseFloat(c.replace("<", "")); }

var problemasEstrutura = 0, problemasPreco = 0, problemasPeso = 0, problemasValor = 0;

Object.keys(C.FRETES).forEach(function (categoria) {
  var matriz = C.FRETES[categoria];
  var linhas = Object.keys(matriz);
  var colunasRef = Object.keys(matriz[linhas[0]]).sort(function (x, y) { return tetoDaColuna(x) - tetoDaColuna(y); });

  linhas.forEach(function (linha) {
    var colunas = Object.keys(matriz[linha]).sort(function (x, y) { return tetoDaColuna(x) - tetoDaColuna(y); });

    /* Uma linha com colunas diferentes das outras é o bug do "<199": a coluna
       existe em algumas linhas e não em outras, e o preço escorrega para o
       "inf" sem ninguém perceber. */
    if (colunas.join(",") !== colunasRef.join(",")) problemasEstrutura++;

    /* Dentro da mesma linha, frete não pode BAIXAR quando o preço sobe. */
    for (var i = 1; i < colunas.length; i++) {
      if (matriz[linha][colunas[i]] < matriz[linha][colunas[i - 1]]) problemasPreco++;
    }

    colunas.forEach(function (c) {
      var v = matriz[linha][c];
      if (!(typeof v === "number" && isFinite(v) && v > 0)) problemasValor++;
    });
  });

  /* Na mesma coluna, frete não pode BAIXAR quando o pacote fica mais pesado. */
  colunasRef.forEach(function (c) {
    for (var j = 1; j < linhas.length; j++) {
      var atual = matriz[linhas[j]][c], anterior = matriz[linhas[j - 1]][c];
      if (atual != null && anterior != null && atual < anterior) problemasPeso++;
    }
  });
});

conferir("toda linha da categoria tem as mesmas colunas", problemasEstrutura, 0);
conferir("frete não baixa quando o preço sobe", problemasPreco, 0);
conferir("frete não baixa quando o peso sobe", problemasPeso, 0);
conferir("todo valor da tabela é número positivo", problemasValor, 0);

/* As faixas do seletor de peso do painel têm que existir na tabela, senão o
   dropdown oferece um peso que cai no fallback silencioso. */
var pesoSemLinha = 0;
C.FAIXAS_PESO.forEach(function (f) {
  if (f.kg > 150) return;                       /* "acima de 150 kg" é o inf */
  if (!C.FRETES["default"][C.faixaPeso(f.kg)]) pesoSemLinha++;
});
conferir("todo peso do seletor tem linha na tabela", pesoSemLinha, 0);

/* ------------------------------------------------ resultado */
if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · a conta não regrediu.");
