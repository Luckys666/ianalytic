/* ============================================================
   modelos.js — de uma palavra genérica para os modelos que vendem

       node scripts/modelos.js "berloque"
       node scripts/modelos.js "berloque" --limite 400
       node scripts/modelos.js "berloque" --min-pedidos 20
       node scripts/modelos.js "berloque" --gravar

   O PROBLEMA QUE ELE RESOLVE
   A pesquisa de palavra mede o nicho inteiro e ordena por GMV que sobra para
   cada vendedor. Esse número é um agregado: quanto MAIS genérica a palavra,
   maior ele fica. Por isso as 30 palavras medidas até 12/08/2026 eram todas
   categorias — "berloque", "grumet", "folheado" — e nenhuma era um modelo.

   Rio abaixo isso custa caro. "Berloque" manda para a busca por imagem 35
   berloques de temas diferentes, e as peneiras passam a rodada cortando; a
   margem que sobra pode ser de um berloque de cacto respondendo por um de
   avião. "Berloque de avião" chega com candidatos que são o mesmo produto.

   COMO ELE DECIDE O QUE É "ESPECÍFICO" — a régua já existia no projeto
   O `conferir-tema.js` chama de palavra DISCRIMINANTE aquela que aparece em
   menos da metade dos candidatos: "berloque" casa com ~100% deles e não separa
   nada; "avião" casa com ~20% e separa tudo. Ele aplica isso do lado da
   OFERTA, nos candidatos da JoomPro. Aqui a mesma régua é virada para o lado
   da VENDA, nos títulos do Mercado Livre — e a resposta é a lista de modelos
   que existem dentro da palavra genérica.

   Nada de lista de temas para alguém manter: é estatístico e se adapta a
   qualquer nicho, que é o mesmo motivo pelo qual o conferir-tema.js foi
   escrito assim.

   E ELE NÃO INVENTA DEMANDA
   Cada modelo sai com os PEDIDOS DO MÊS somados dos anúncios em que a palavra
   aparece (`orderCount1m`, medido pelo cubo). Modelo abaixo do mínimo sai da
   lista com o motivo escrito, em vez de virar uma busca que gastaria coleta e
   modelo para publicar zero produto — que é exatamente o que aconteceu com
   "berloque de avião" em 12/08/2026.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var Pulse = require("./mercado-joompulse.js");
var Termo = require("../nucleo/termo.js");
var Lexico = require("./funcao-lexico.js");

var argv = process.argv.slice(2);
function flag(nome) { return argv.indexOf(nome) >= 0; }
function valor(nome, padrao) {
  var i = argv.indexOf(nome);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : padrao;
}

var LIMITE = parseInt(valor("--limite", "400"), 10);
/* Mínimo de pedidos/mês para um modelo virar busca. 10 é conservador de
   propósito: é "vende toda semana", e o que ele descarta são as caudas de 1 ou
   2 pedidos que existem em qualquer nicho. Quem quiser ver tudo passa
   `--min-pedidos 0` — a lista sai inteira, marcando quem não passou. */
var MIN_PEDIDOS = parseInt(valor("--min-pedidos", "10"), 10);
var GRAVAR = flag("--gravar");

/* flags que consomem o argumento seguinte — listadas num lugar só, porque
   esquecer uma faz o VALOR dela virar parte do termo, e o script sai
   procurando "berloque dados/fila/bruto.json" sem reclamar de nada. */
var COM_VALOR = ["--limite", "--min-pedidos", "--de-arquivo"];

var termo = argv.filter(function (a, i) {
  if (a.indexOf("--") === 0) return false;
  if (COM_VALOR.indexOf(argv[i - 1]) >= 0) return false;
  return true;
}).join(" ").trim();

function log(m) { console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m); }

/* Palavra que NUNCA é modelo, por mais que discrimine.
   Duas famílias, e nenhuma delas responde "que produto é este?":
     · atributo comercial — kit, atacado, frete, promoção, original;
     · público e medida  — feminino, masculino, infantil, cm, mm, unidades.
   O material sai por outro caminho (Lexico.materialDe), que já sabe que
   "banhado a prata 925" é revestido e não prata. */
var NAO_E_MODELO = new Set(("kit kits conjunto conjuntos atacado varejo lote lotes " +
  "frete gratis promocao promocional oferta original originais legitimo legitima " +
  "premium luxo fino fina delicado delicada elegante lindo linda " +
  "feminino feminina masculino masculina unissex infantil adulto adulta " +
  "presente presentes dia mae maes pai pais natal aniversario namorada namorado " +
  "novo nova modelo modelos tipo tipos estilo qualidade envio imediato pronta entrega " +
  "cm mm pol un und unidade unidades pecas peca par pares tamanho pequeno grande medio " +
  "com sem para por mais menos super mega top " +
  "banhado banhada folheado folheada revestido revestida " +
  "brasil nacional importado").split(/\s+/));

function normalizar(s) {
  return String(s || "").toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ").trim();
}

/* Um token vira candidato a modelo se sobrevive a todas: não é o próprio
   termo, não é palavra de ligação, não é atributo, não é material, não é
   número solto e tem corpo (3+ letras). */
function podeSerModelo(tok, palavrasDoTermo) {
  if (tok.length < 3) return false;
  if (/^\d+$/.test(tok)) return false;
  if (palavrasDoTermo.indexOf(tok) >= 0) return false;
  if (Termo.LIGACAO.indexOf(tok) >= 0) return false;
  if (NAO_E_MODELO.has(tok)) return false;
  if (Lexico.materialDe(tok)) return false;
  return true;
}

(async function () {
  if (!termo) {
    console.error("uso: node scripts/modelos.js \"<palavra generica>\"");
    console.error("     ex.: node scripts/modelos.js \"berloque\"");
    process.exit(1);
  }

  var palavras = Termo.palavrasDo(termo);
  if (!palavras.length) {
    console.error("o termo \"" + termo + "\" nao tem nenhuma palavra util.");
    process.exit(1);
  }

  log("termo: \"" + termo + "\"  ·  procurando os modelos que vendem dentro dele");

  var query = {
    /* só nome e pedidos: sem imagem, sem vendedor, sem preço histórico. É o que
       permite pedir 400 linhas onde a busca pede 60 — a consulta é barata
       porque devolve pouco por linha. */
    dimensions: ["MercadoProductsWeekly.productName"],
    measures: ["MercadoProductsWeekly.orderCount1m"],
    filters: Termo.filtroDe(termo, "MercadoProductsWeekly.productName"),
    order: [["MercadoProductsWeekly.orderCount1m", "desc"]],
    limit: LIMITE
  };

  /* `--de-arquivo` lê um retorno de cubo já salvo em vez de consultar. Serve
     para conferir a mineração contra uma busca real sem gastar conexão nem
     token — e é como esta lógica foi medida antes de rodar pela primeira vez. */
  var deArquivo = valor("--de-arquivo", null);
  var bruto;
  if (deArquivo) {
    log("lendo " + deArquivo + " (sem consultar o cubo)");
    bruto = JSON.parse(fs.readFileSync(deArquivo, "utf8").replace(/^﻿/, ""));
  } else {
    log("consultando o cubo do Mercado Livre…");
    await Pulse.conectar();
    bruto = await Pulse.consultarBruto(query);
  }

  var col = {};
  (bruto.columns || []).forEach(function (c, i) { col[c] = i; });
  var iNome = col.productName, iPedidos = col.orderCount1m;
  if (iNome == null) {
    console.error("o cubo nao devolveu productName — colunas: " + JSON.stringify(bruto.columns));
    process.exit(2);
  }

  var linhas = (bruto.data || []).filter(function (l) { return l[iNome]; });
  if (!linhas.length) {
    console.error("nenhum anuncio para \"" + termo + "\".");
    process.exit(2);
  }
  log(linhas.length + " anuncios · somando pedidos por palavra…");

  /* ONDE O MODELO MORA NO TÍTULO — e por que não é "em qualquer lugar dele"
   *
   * A primeira versão contava toda palavra do título e ordenava por pedidos.
   * Medido contra o cubo em 13/08/2026, os cinco primeiros "modelos" de
   * "berloque" foram: pulseira, berloques, coracao, zirconias, cravejado. Só
   * um é um modelo. `pulseira` é o produto que LEVA berloques, `berloques` é o
   * plural do próprio termo, `zirconias` é pedra e `cravejado` é acabamento —
   * e nenhum deles é filtrado pela régua dos 50%, porque atributo também
   * aparece em menos da metade dos anúncios.
   *
   * O português resolve isso de graça: o tema segue o produto. "Berloque de
   * avião", "berloque separador", "berloque de coração". Então a janela é o
   * que vem DEPOIS do termo — pulando as palavras de ligação, que é onde o
   * "de" cai. Palavra antes do termo ("PULSEIRA de berloques") deixa de
   * concorrer, que é exatamente o caso que mais poluía.
   *
   * TRÊS tokens de janela: cobre "berloque de coracao cravejado" sem chegar no
   * fim do título, onde moram o material e o texto de vitrine. */
  var JANELA = 3;
  /* as formas do próprio termo — sem isso "berloques" concorre com "aviao" */
  var formasDoTermo = {};
  palavras.forEach(function (p) {
    Termo.variantes(p).forEach(function (v) { formasDoTermo[normalizar(v)] = 1; });
  });

  var stat = Object.create(null);
  var pedidosTotais = 0;
  var naoEOProduto = 0;
  var pedidosDeOutroProduto = 0;
  linhas.forEach(function (l) {
    var pedidos = iPedidos != null ? (Number(l[iPedidos]) || 0) : 0;
    var toks = normalizar(l[iNome]).split(" ");

    /* O TERMO É O PRODUTO DESTE ANÚNCIO, OU SÓ APARECE NELE?
     *
     * O título do Mercado Livre começa pelo produto. "Berloque Coracao
     * Cravejado" é um berloque; "Pulseira Berloques Pingentes" é uma PULSEIRA
     * que leva berloques, e "Pingente Coracao Prata 925 Berloque" é um
     * pingente. Os três casam com `contains berloque`, e só o primeiro é um
     * berloque.
     *
     * Isso não é preciosismo: medido em 13/08/2026, o modelo "coracao" somou
     * 1.243 pedidos/mes e virou a busca recomendada — mas os dois únicos
     * anúncios com demanda de verdade eram pulseiras (57 e 3 pedidos). A busca
     * rodou, mediu custo em 59 produtos e publicou ZERO, porque a demanda que
     * aprovou o modelo pertencia a outro item. A janela posicional já limpava
     * o NOME do modelo; faltava limpar a CONTAGEM.
     *
     * Posição 0 é estrito de propósito. Ele descarta "Kit 3 Berloques" e
     * "Rommanel Berloque X" junto — e isso é o lado certo para errar: um
     * modelo que passa com demanda emprestada custa uma esteira inteira. */
    if (!formasDoTermo[toks[0]]) {
      naoEOProduto++;
      pedidosDeOutroProduto += pedidos;
      return;
    }
    pedidosTotais += pedidos;
    var pos = 0;

    var vistos = Object.create(null);
    var pegos = 0;
    for (var k = pos + 1; k < toks.length && pegos < JANELA; k++) {
      var tok = toks[k];
      if (Termo.LIGACAO.indexOf(tok) >= 0) continue;   /* o "de" não gasta janela */
      pegos++;
      if (formasDoTermo[tok]) continue;
      if (!podeSerModelo(tok, palavras)) continue;
      if (vistos[tok]) continue;
      vistos[tok] = 1;
      if (!stat[tok]) stat[tok] = { palavra: tok, anuncios: 0, pedidos: 0 };
      stat[tok].anuncios++;
      stat[tok].pedidos += pedidos;
    }
  });
  /* O DENOMINADOR É QUEM ENTROU NA CONTA, não quantas linhas o cubo devolveu.
     A régua dos 50% pergunta "em que fração dos anúncios DESTE produto a
     palavra aparece"; medir contra o total incluiria as pulseiras que acabaram
     de ser descartadas e afrouxaria o corte na mesma proporção. */
  var considerados = linhas.length - naoEOProduto;
  if (naoEOProduto) {
    log(naoEOProduto + " de " + linhas.length + " anuncios sao de OUTRO produto que cita \"" +
      palavras[0] + "\" (" + pedidosDeOutroProduto + " pedidos/mes fora da conta)");
  }
  if (!considerados) {
    console.error("");
    console.error("nenhum anuncio em que \"" + termo + "\" seja o produto — so aparicoes dentro de outros.");
    console.error("e o sinal de que o termo e acessorio de outra coisa, e nao um produto que se busca.");
    process.exit(2);
  }

  /* A RÉGUA DOS 50%, a mesma do conferir-tema.js: acima disso a palavra é a
     categoria (não separa ninguém), abaixo dela é tema. */
  var LIMITE_DISCRIMINANTE = Number(process.env.JOOM_TEMA_LIMITE || 0.5);
  var candidatos = Object.keys(stat).map(function (k) { return stat[k]; })
    .filter(function (s) { return (s.anuncios / considerados) < LIMITE_DISCRIMINANTE; })
    .sort(function (a, b) { return b.pedidos - a.pedidos; });

  var aprovados = candidatos.filter(function (s) { return s.pedidos >= MIN_PEDIDOS; });
  var barrados = candidatos.filter(function (s) { return s.pedidos < MIN_PEDIDOS; });

  console.log("");
  console.log("MODELOS DENTRO DE \"" + termo + "\"");
  console.log("(" + considerados + " anuncios em que \"" + termo + "\" E o produto · " + pedidosTotais + " pedidos/mes)");
  console.log("");
  console.log("  " + "modelo".padEnd(20) + "pedidos/mes".padStart(12) +
    "  " + "anuncios".padStart(9) + "  " + "% do nicho".padStart(10) + "  termo de busca");
  console.log("  " + "-".repeat(78));

  if (!aprovados.length) {
    console.log("  nenhum modelo com " + MIN_PEDIDOS + "+ pedidos/mes.");
  }
  aprovados.slice(0, 25).forEach(function (s) {
    var pct = (100 * s.anuncios / considerados).toFixed(0) + "%";
    console.log("  " + s.palavra.padEnd(20) +
      String(s.pedidos).padStart(12) + "  " +
      String(s.anuncios).padStart(9) + "  " + pct.padStart(10) +
      "  " + termo + " " + s.palavra);
  });

  if (barrados.length) {
    console.log("");
    console.log("  fora pelo minimo de " + MIN_PEDIDOS + " pedidos/mes (" + barrados.length + "): " +
      barrados.slice(0, 12).map(function (s) { return s.palavra + " (" + s.pedidos + ")"; }).join(", ") +
      (barrados.length > 12 ? "…" : ""));
  }

  console.log("");
  console.log("busque um deles com:");
  console.log("  node scripts/buscar.js \"" + termo + " " +
    (aprovados[0] ? aprovados[0].palavra : "<modelo>") + "\"");

  if (GRAVAR) {
    var dir = path.join(RAIZ, "dados", "modelos");
    fs.mkdirSync(dir, { recursive: true });
    var arq = path.join(dir, normalizar(termo).replace(/\s+/g, "-") + ".json");
    fs.writeFileSync(arq, JSON.stringify({
      termo: termo,
      geradoEm: new Date().toISOString(),
      anuncios: considerados,
      anunciosDeOutroProduto: naoEOProduto,
      pedidosTotais: pedidosTotais,
      minPedidos: MIN_PEDIDOS,
      limiteDiscriminante: LIMITE_DISCRIMINANTE,
      aprovados: aprovados,
      barrados: barrados
    }, null, 2), "utf8");
    console.log("");
    console.log("gravado em " + path.relative(RAIZ, arq));
  }
})().catch(function (e) {
  console.error("erro: " + (e && e.message ? e.message : e));
  process.exit(1);
});
