/* ============================================================
   relatorio-final.js — as 3 etapas em UMA página só

   O desenho do fluxo (Joom Pulse → JoomPro/AI → Relatório) vira um
   documento único, corporativo e claro, que qualquer pessoa lê de
   cima para baixo:

     Etapa 1 · Joom Pulse    — os produtos da palavra-chave com o
                               Pulse Index e as 6 métricas 0-100 em
                               anéis (pre-analise/ultimo.json da
                               MESMA busca — casada por interseção
                               de MLBs, nunca por palpite)
     Etapa 2 · JoomPro/AI    — só quem teve custo CONFIRMADO na
                               JoomPro: a conta aberta com margem de
                               contribuição decomposta em imposto,
                               custo do produto e custo de
                               marketplace (calculo-ml.js)
     Etapa 3 · Relatório     — o resultado mastigado: ranking do
                               melhor para o pior e o que o vendedor
                               deve fazer com cada um

   Uso:
       node scripts/relatorio-final.js                # raiz do repo
       node scripts/relatorio-final.js --raiz <pasta> # outra raiz (preview)
       node scripts/relatorio-final.js --sem-pdf      # só o HTML

   Saída: relatorio-final/relatorio.html (+ relatorio.pdf se o
   Chrome estiver instalado). Abra o arquivo na pasta de dados do IAnalytic.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var execFileSync = require("child_process").execFileSync;

var argv = process.argv.slice(2);
var posRaiz = argv.indexOf("--raiz");
var RAIZ = posRaiz >= 0 && argv[posRaiz + 1]
  ? path.resolve(argv[posRaiz + 1])
  : path.join(__dirname, "..");
var Demanda = require("../nucleo/demanda.js");
var SEM_PDF = argv.indexOf("--sem-pdf") >= 0;
var SAIDA = path.join(RAIZ, "dados", "relatorio-final");

var CalculoML = require(path.join(RAIZ, "nucleo", "calculo-ml.js"));
/* o que entra na conta de cada produto — o MESMO módulo do card do painel */
var ContaDoProduto = require(path.join(RAIZ, "nucleo", "conta-do-produto.js"));

/* O lote da JoomPro às vezes é um piso de valor dividido pelo preço, não o lote
   do fornecedor (busca de prova de 10/12/2026: "232.395 peças · R$ 18 milhões").
   O relatório passa pela MESMA decisão do card (ContaDoProduto.pedidoMinimo). */
function pedidoMinimoDoRelatorio(o) {
  return ContaDoProduto.pedidoMinimo({ moqUn: o.moqUn || null, moqValor: o.moqValor || null, valor: o.valorUnitario });
}
function entradaMinimaDoRelatorio(op) {
  var p = pedidoMinimoDoRelatorio(op);
  if (!p.un) return "";
  if (!p.confiavel) return " Pedido mínimo a confirmar na página do fornecedor: acima de R$ 100 mil, o número " +
    "da JoomPro pode ser um valor mínimo dela, e não o lote do fornecedor.";
  /* sem total, não se imprime R$ 0,00: ausência não vira zero */
  return op.moqValor ? " Entrada mínima no fornecedor: " + brl(op.moqValor) + " (" + op.moqUn.toLocaleString("pt-BR") + " un)."
    : " Lote mínimo no fornecedor: " + op.moqUn.toLocaleString("pt-BR") + " un.";
}
function loteMinimoDoRelatorio(o) {
  var p = pedidoMinimoDoRelatorio(o);
  if (!p.un) return "";
  if (!p.confiavel) return " · lote mínimo a confirmar na página do fornecedor";
  return " · lote mínimo " + o.moqUn.toLocaleString("pt-BR") + " un" + (o.moqValor ? " (" + brl(o.moqValor) + ")" : "");
}

function lerJson(p) {
  try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }
  catch (e) { return null; }
}

/* data.js é `window.JOOM_DATA = {...}` — avalia num escopo fechado */
function lerDataJs() {
  var src;
  try { src = fs.readFileSync(path.join(RAIZ, "data.js"), "utf8"); }
  catch (e) { return null; }
  var sandbox = {};
  try { new Function("window", src)(sandbox); } catch (e) { return null; }
  return sandbox.JOOM_DATA || null;
}

/* A pré-análise da MESMA busca: varre pre-analise/ e os nichos e fica
   com o ultimo.json que tem mais MLBs em comum com o data.js. Casar
   por palavra-chave seria palpite — busca parecida não é a mesma busca,
   e pulse de outra busca já contaminou conta uma vez. */
function acharPreAnalise(idsDaBusca, pedido) {
  var melhor = null, melhorComuns = 0;
  function olhar(dir) {
    var u = lerJson(path.join(dir, "ultimo.json"));
    if (!u || !(u.anuncios || []).length || !pedido || u.pedido !== pedido) return;
    var comuns = u.anuncios.filter(function (a) { return !a.erro && idsDaBusca[a.id]; }).length;
    if (comuns > melhorComuns) { melhorComuns = comuns; melhor = u; }
  }
  olhar(path.join(RAIZ, "dados", "pre-analise"));
  var nichos = path.join(RAIZ, "dados", "pre-analise", "nichos");
  if (fs.existsSync(nichos)) {
    fs.readdirSync(nichos).forEach(function (d) {
      var sub = path.join(nichos, d);
      try { if (fs.statSync(sub).isDirectory()) olhar(sub); } catch (e) { /* solto */ }
    });
  }
  return melhor;
}

function brl(n) {
  return "R$ " + (Math.round(n * 100) / 100).toFixed(2).replace(".", ",")
    .replace(/\B(?=(\d{3})+(?=,))/g, ".");
}
function pct(n) { return (Math.round(n * 10) / 10).toFixed(1).replace(".", ",") + "%"; }
function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/* anel 0-100 no tema claro — mesmo desenho da Etapa 1, cores de papel */
function corDaNota(v) {
  if (v == null) return "#c6ccd1";
  if (v >= 70) return "#1d9e5f";
  if (v >= 45) return "#d99a06";
  return "#d24537";
}

function anel(rotulo, valor, sub, grande) {
  var r = grande ? 34 : 22, box = 2 * r + 12, meio = box / 2;
  var c = Math.round(2 * Math.PI * r * 10) / 10;
  var cheio = valor == null ? 0 : Math.round(c * valor / 100 * 10) / 10;
  return "<div class='anel" + (grande ? " anel-grande" : "") + "'" +
    (sub ? " title='" + esc(sub) + "'" : "") + ">" +
    "<svg viewBox='0 0 " + box + " " + box + "'>" +
    "<circle cx='" + meio + "' cy='" + meio + "' r='" + r + "' class='anel-trilho'/>" +
    "<circle cx='" + meio + "' cy='" + meio + "' r='" + r + "' class='anel-fill' stroke='" + corDaNota(valor) +
    "' stroke-dasharray='" + cheio + " " + c + "' transform='rotate(-90 " + meio + " " + meio + ")'/>" +
    "<text x='" + meio + "' y='" + (meio + 1) + "' class='anel-num'>" + (valor == null ? "—" : valor) + "</text>" +
    "</svg><span class='anel-rotulo'>" + esc(rotulo) + "</span></div>";
}

/* a recomendação é regra aberta, não opinião: margem decide a ação,
   pulse e demanda decidem a urgência */
function recomendar(op) {

  var minC = CalculoML.RECOMENDADO.margemContribuicaoMinPct;
  var m = op.conta.margemContribuicaoPct;
  if (op.coletaFornecedor) return { acao: "Concluir a consulta de fornecedores", classe: "pendente",
    detalhe: "Consulta de fornecedores incompleta. " + (op.coletaFornecedor.motivo || "Repita a busca para conferir os fornecedores e preços.") +
      " A conta usa apenas o fornecedor com custo confirmado." };
  /* a opção de compra que ninguém leu vem antes de qualquer "Importar": o
     custo pode ser o de uma peça avulsa (11/11/2026) */
  if (op.opcaoAConfirmar && m >= minC) return { acao: "Confirmar a opção de compra antes de comprar", classe: "media",
    detalhe: "A opção de compra deste fornecedor foi escolhida sem ninguém ler o nome dela. Confira na página dele se é o produto, e não uma peça avulsa, antes de comprar." };
  if (op.quantidadeAConfirmar && (m >= minC || op.margemAlternativa == null || op.margemAlternativa >= minC)) return { acao: "Confirmar a quantidade antes de comprar", classe: "media", detalhe: "A compra depende de confirmar a quantidade entregue pelo fornecedor." };
  if (m >= minC) {
    var det = "Cada venda deixa " + brl(op.conta.preco * m / 100) + " de contribuição (" + pct(m) +
      ")." + entradaMinimaDoRelatorio(op);
    if (op.demandaAtual.estado !== "medida" || op.aprovacaoDemanda === "pendente") {
      return { acao: "Validar demanda antes de comprar", classe: "pendente", detalhe: det +
        " A margem fecha, mas a demanda está " + Demanda.rotulo("estado", op.demandaAtual.estado) +
        (op.demandaAtual.motivo ? " (" + Demanda.rotulo("motivo", op.demandaAtual.motivo, op.demandaAtual.fonte) + ")" : "") +
        "; isso não comprova vendas nem autoriza priorizar a importação." };
    }
    if (op.aprovacaoDemanda === "reprovada") {
      return { acao: "Validar demanda abaixo do mínimo", classe: "media", detalhe: det +
        " As visitas foram medidas, inclusive quando o resultado é zero, e ficaram abaixo do mínimo da busca. Visitas não são vendas." };
    }
    if (op.pulse && op.pulse.indice >= 70) {
      return { acao: "Importar primeiro", classe: "otima", detalhe: det + " Pulse Index " + op.pulse.indice + " complementa as visitas medidas; confira a identidade antes de comprar." };
    }
    if (op.visitas30d != null && op.visitas30d < 30) {
      return { acao: "Importar com teste pequeno", classe: "boa", detalhe: det + " A margem fecha, mas as visitas medidas são baixas (" + op.visitas30d + "/30d) — valide com lote mínimo antes de escalar." };
    }
    return { acao: "Importar", classe: "boa", detalhe: det };
  }
  if (m > 0) {
    return { acao: "Negociar antes de importar", classe: "media",
      detalhe: "Margem de contribuição de " + pct(m) + " fica abaixo dos " + minC + "% recomendados. Caminhos: variante/fornecedor mais barato na JoomPro, lote maior, ou subir o preço de venda acima de " + brl(op.conta.preco) + "." };
  }
  return { acao: "Descartar por ora", classe: "ruim",
    detalhe: "No preço de venda atual (" + brl(op.conta.preco) + ") o custo não fecha: contribuição de " + pct(m) + ". Só volta a valer se o custo cair ou o preço subir." };
}

/* ---------------- as três seções ---------------- */

/* A COR DA MARGEM no relatório — a mesma do card (11/11/2026): a faixa sai do
   nucleo/conta-do-produto.js, com a recomendação da calculadora e o corte das
   Regras da busca; verde só com identidade confirmada, sem peso estimado e sem
   quantidade ou medida a confirmar; vermelho quando a conta é ruim; o resto
   fica sem cor. */
/* O corte é o da pasta que o relatório está lendo (--raiz), não o da pasta do
   código: com --raiz, as Regras de lá é que valem — do mesmo jeito que os
   custos e os pesos. A variável de ambiente continua ganhando de tudo. */
var CORTE_DE_MARGEM = (function () {
  var Regras = require("../nucleo/regras.js");
  var daEnv = Regras.comoNumero(process.env.JOOM_MIN_CONTRIBUICAO_PCT);
  if (daEnv !== null) return daEnv;
  /* REGRAS ILEGÍVEIS NÃO VIRAM O PADRÃO EM SILÊNCIO. Se o config/regras.json
     de quem opera existe e não pôde ser lido, ninguém sabe qual é a
     Contribuição mínima dele: o relatório avisa e não pinta margem nenhuma de
     verde (ver corDaMargem). O 25 fica só para quando o arquivo não diz. */
  var daRaiz = null;
  try {
    var gravado = require("../nucleo/config.js").naRaiz(RAIZ).par("regras").ler().minContribuicaoPct;
    daRaiz = Regras.comoNumero(gravado);
    /* campo PRESENTE e que não é número ("40,5", "abc") também é regra
       ilegível: o painel recusa esse valor (server.js, lerRegras), e o
       relatório não pode trocá-lo pelo padrão sem dizer */
    /* `null` escrito no arquivo também é campo presente e inválido — o painel
       o recusa do mesmo jeito; só a AUSÊNCIA do campo cai no padrão */
    if (gravado !== undefined && daRaiz === null) throw new Error("valor inválido");
  }
  catch (e) {
    console.error("AVISO: não foi possível ler as Regras da busca desta pasta (config/regras.json). " +
      "O relatório sai sem a cor da margem; confira o arquivo na aba Regras da busca e gere de novo.");
    return null;
  }
  if (daRaiz !== null) return daRaiz;
  /* o último recurso é o padrão do pacote, lido de onde ele mora — não um
     número repetido aqui, que um dia se descola do config/regras.padrao.json */
  var doPacote = Regras.comoNumero((require("../nucleo/config.js").par("regras").lerPadrao() || {}).minContribuicaoPct);
  return doPacote !== null ? doPacote : 25;
})();
function corDaMargem(o) {
  if (CORTE_DE_MARGEM === null) return "neutra";   /* regras ilegíveis: sem cor */
  var faixa = ContaDoProduto.faixaDaMargem(o.conta, CORTE_DE_MARGEM);
  /* com a quantidade, a medida ou a opção de compra a confirmar, a conta ruim
     pode não ser ruim (o preço pode ser de outra coisa): sem cor, como o card */
  if (faixa === "ruim") return pendenciasDaConta(o) ? "neutra" : "ruim";
  /* peso estimado só é pendência na faixa em que o vendedor paga o frete (a
     partir do frete grátis) — a mesma condição do card (estadoDaMargem) */
  return faixa === "boa" && o.identidadeConfirmada && !(o.pesoEstimado && o.pesoDecideOFrete) && !pendenciasDaConta(o) ? "boa" : "neutra";
}

function pendenciasDaConta(o) {
  return [o.quantidadeAConfirmar ? "quantidade" : null, o.medida && o.medida.status === "sem" ? "medida" : null,
    /* a opção de compra escolhida sem ninguém ler o nome (11/11/2026): o card
       avisa, e o papel tem de avisar igual */
    o.opcaoAConfirmar ? "opção de compra" : null].filter(Boolean)
    /* "quantidade, medida e opção de compra", não "a e b e c" */
    .reduce(function (frase, item, i, todos) {
      return i === 0 ? item : frase + (i === todos.length - 1 ? " e " : ", ") + item;
    }, "");
}

function secaoEtapa1(pre, confirmados) {
  var corpo;
  if (!pre) {
    corpo = "<p class='aviso'>Não há pré-análise vinculada a esta busca — " +
      "consulte a aba Pesquisa no painel. Nenhum índice de outra busca foi usado.</p>";
  } else {
    var cards = pre.anuncios.filter(function (a) { return !a.erro && a.pulse; }).map(function (a) {
      var selo = confirmados[a.id]
        ? "<a class='selo " + (confirmados[a.id] !== true ? "pendente" : "confirmado") + "' href='#op-" + esc(a.id) + "'>" + (confirmados[a.id] !== true ? "preço encontrado, " + confirmados[a.id] + " a confirmar" : "custo confirmado") + " — ver conta ↓</a>"
        : "<span class='selo pendente'>sem custo confirmado na JoomPro</span>";
      return "<article class='p1'>" +
        "<header><h4>" + esc(a.titulo) + "</h4>" +
        "<a href='" + esc(a.permalink) + "'>" + esc(a.id) + "</a></header>" +
        "<div class='pulse'>" + anel("Pulse Index", a.pulse.indice, "demanda + oportunidade, mesclado com a leitura da Joom Pulse", true) +
        "<div class='pulse-metricas'>" + a.pulse.metricas.map(function (m) {
          return anel(m.rotulo, m.nota, (/_/.test(m.fonte || "") ? Demanda.rotulo("fonte", m.fonte) : m.fonte || "fonte não informada") + " — " + m.detalhe);
        }).join("") + "</div></div>" + selo + "</article>";
    }).join("");
    corpo = "<div class='grade1'>" + cards + "</div>" +
      (pre.categoria ? "<p class='nota'>Categoria " + esc(pre.categoria.nome) + ": ~" +
        pre.categoria.pedidosMes.toLocaleString("pt-BR") + " pedidos/mês · " +
        pre.categoria.vendedores.toLocaleString("pt-BR") + " vendedores · números da categoria são estimativas Joom Pulse.</p>" : "");
  }
  return "<section id='etapa1'><div class='etapa-cab'><span class='num'>1</span>" +
    "<div><h2>Joom Pulse — análise de produto</h2>" +
    "<p>Puxa os produtos da palavra-chave e responde <strong>vale a pena olhar?</strong> " +
    "As informações da Joom Pulse conservam sua fonte. O Mercado Livre não informa mais visitas e avaliações; " +
    "sem dados de demanda, o Pulse Index fica pendente.</p></div></div>" +
    corpo + "</section>";
}

function secaoEtapa2(dados, ops) {
  var cards = ops.map(function (o) {
    var c = o.conta;
    var contribuicaoRs = c.preco * c.margemContribuicaoPct / 100;
    var linhas = [
      ["Preço de venda no Mercado Livre", brl(c.preco), ""],
      ["Custo do produto (JoomPro)", "− " + brl(c.custo), [
        o.varianteNome ? "variante: " + o.varianteNome : "",
        (o.multiplicador != null && o.multiplicador !== 1 && o.kitAnuncio > 1 && o.valorUnitario != null)
          ? (o.entrega > 1
            ? brl(o.valorUnitario) + " o conjunto de " + o.entrega + " × " +
              String(Math.round(o.multiplicador * 100) / 100).replace(".", ",") + " (" + o.kitAnuncio + " peças por venda)"
            : brl(o.valorUnitario) + " por peça × " + o.kitAnuncio + " peças por venda")
          : "",
        o.quantidadeAConfirmar ? "quantidade por pacote a confirmar" : ""
      ].filter(Boolean).join(" · ")],
      ["Custo de marketplace (comissão ML + frete)", "− " + brl(c.comissaoMl), "comissão " + brl(c.comissaoMl - c.frete) +
        " (" + pct(o.comissaoPct) + ", " + o.comissaoRotulo + ")" +
        " · frete " + brl(c.frete) +
        " (" + CalculoML.rotuloPeso(o.pesoKg) + (o.pesoFonte === "declarado" ? ", peso do fornecedor; pacote estimado" : o.pesoEstimado ? ", peso estimado — padrão da memória de custos; ajuste no seletor de peso do card" : "") + ")"],
      ["Imposto", "− " + brl(c.impostos), ""]
    ];
    if (c.tacos > 0) linhas.push(["TACoS (anúncios)", "− " + brl(c.tacos), ""]);
    var tabelaConta = linhas.map(function (l) {
      return "<tr><td>" + esc(l[0]) + (l[2] ? "<small>" + esc(l[2]) + "</small>" : "") + "</td><td>" + esc(l[1]) + "</td></tr>";
    }).join("") +
      "<tr class='total'><td class='margem-" + corDaMargem(o) + "'>Margem de contribuição</td><td>" + brl(contribuicaoRs) + " · " + pct(c.margemContribuicaoPct) + (pendenciasDaConta(o) ? " · " + pendenciasDaConta(o) + " a confirmar" : "") + "</td></tr>";

    var origem = [
      o.visitas30d != null ? o.visitas30d.toLocaleString("pt-BR") + " visitas/30d medidas" : "visitas não medidas",
      "demanda " + Demanda.rotulo("estado", o.demandaAtual.estado) + (o.demandaAtual.motivo ? " · " + Demanda.rotulo("motivo", o.demandaAtual.motivo, o.demandaAtual.fonte) : ""),
      "fonte: " + Demanda.rotulo("fonte", o.demandaAtual.fonte) + " · anúncios medidos " + o.demandaAtual.cobertura.medidos + "/" + o.demandaAtual.cobertura.total,
      "avaliações: " + Demanda.rotulo("estado", o.avaliacoesAtual.estado) + " · fonte " + Demanda.rotulo("fonte", o.avaliacoesAtual.fonte) +
        (o.avaliacoesAtual.valor != null ? " · " + o.avaliacoesAtual.valor : "") +
        (o.avaliacoesAtual.quando ? " · " + Demanda.dataMedicao(o.avaliacoesAtual.quando) : ""),
      o.pulse ? "Pulse Index " + o.pulse.indice : null
    ].filter(Boolean).join(" · ");

    return "<article class='op' id='op-" + esc(o.id) + "'>" +
      "<header><img src='" + esc(o.imagem) + "' alt=''>" +
      "<div><h3>" + esc(o.nome) + "</h3>" +
      "<p class='meta'>" + esc(o.categoria || "") + " · <a href='" + esc(o.linkMeli) + "'>" + esc(o.id) + "</a>" +
      (origem ? " · " + esc(origem) : "") + "</p></div></header>" +
      "<div class='corpo'>" + (o.coletaFornecedor ? "<p class='aviso'>Consulta de fornecedores incompleta. " + esc(o.coletaFornecedor.motivo || "Repita a busca para conferir os fornecedores e preços.") + "</p>" : "") +
      "<table class='conta'>" + tabelaConta + "</table>" +
      "<p class='forn'>Fornecedor na JoomPro: <a href='" + esc(o.fornecedorUrl) + "'>" +
      esc(o.varianteNome || "ver produto") + "</a> — " +
      (o.valorUnitario != null ? brl(o.valorUnitario) + "/un da variante" : brl(o.conta.custo) + " por venda") + loteMinimoDoRelatorio(o) +
      (o.lucro != null ? " · lucro líquido por venda " + brl(o.lucro) + " (ROI " + pct(o.roiPct) + ")" : "") +
      "</p></div></article>";
  }).join("\n");

  return "<section id='etapa2'><div class='etapa-cab'><span class='num'>2</span>" +
    "<div><h2>JoomPro/AI — análise de viabilidade</h2>" +
    "<p>Preços encontrados na JoomPro. Quando a quantidade ou a medida fica a confirmar, confira antes de comprar. " +
    "A conta é a oficial (calculo-ml.js): margem de contribuição decomposta em imposto, " +
    "custo do produto e custo de marketplace." +
    (dados.semCustoConhecido ? " Outros " + dados.semCustoConhecido + " produto(s) ficaram fora por custo desconhecido ou zero." : "") +
    (dados.semCusto ? " Outros " + dados.semCusto + " produto(s) da busca ficaram sem equivalente e não aparecem." : "") +
    "</p></div></div>" + avisosDeFornecedor(dados) + cards + "</section>";
}

function avisosDeFornecedor(dados) {
  var falhas = dados.falhasFornecedor || [];
  if (!falhas.length) return "";
  return "<div class='aviso'><strong>" + falhas.length + (falhas.length === 1 ? " produto" : " produtos") +
    " com consulta de fornecedores incompleta.</strong> A falha não confirma ausência de fornecedor.<ul>" +
    falhas.map(function (f) { return "<li><strong>" + esc(f.nome || f.id) + ":</strong> " +
      esc(f.motivo || "A consulta ficou incompleta. Repita a busca.") +
      (f.temFornecedor ? " O custo disponível foi preservado." : " Sem custo confirmado para comparar a margem.") + "</li>"; }).join("") + "</ul></div>";
}

function secaoEtapa3(ops, dados) {
  if (!ops.length && (dados.falhasFornecedor || []).length) return "<section id='etapa3'><h2>Relatório — consulta incompleta</h2>" +
    "<p class='aviso'>Conclua a consulta de fornecedores antes de comparar margens ou decidir a compra. Os motivos e próximos passos estão na etapa 2.</p></section>";
  var boas = ops.filter(function (o) { return !pendenciasDaConta(o) && o.conta.margemContribuicaoPct >= CalculoML.RECOMENDADO.margemContribuicaoMinPct; }).length;
  var melhor = ops.filter(function (o) { return !pendenciasDaConta(o); })[0] || null;

  var ranking = ops.map(function (o, i) {
    return "<tr class='" + o.rec.classe + "'><td>" + (i + 1) + "º</td>" +
      "<td class='prod'><img src='" + esc(o.imagem) + "' alt=''><a href='#op-" + esc(o.id) + "'>" + esc(o.nome) + "</a></td>" +
      "<td>" + brl(o.conta.preco) + "</td><td>" + brl(o.conta.custo) + "</td>" +
      "<td><strong class='margem-" + corDaMargem(o) + "'>" + pct(o.conta.margemContribuicaoPct) + (pendenciasDaConta(o) ? " · " + pendenciasDaConta(o) + " a confirmar" : "") + "</strong></td>" +
      "<td>" + (o.pulse ? o.pulse.indice : "—") + "</td>" +
      "<td class='acao'><span class='selo-acao " + o.rec.classe + "'>" + esc(o.rec.acao) + "</span></td></tr>" +
      "<tr class='detalhe'><td></td><td colspan='6'>" + esc(o.rec.detalhe) + "</td></tr>";
  }).join("");

  return "<section id='etapa3'><div class='etapa-cab'><span class='num'>3</span>" +
    "<div><h2>Relatório — o resultado mastigado</h2>" +
    "<p>Margens sem quantidade ou medida pendente primeiro; as que dependem de confirmação ficam ao final, com o que fazer em cada caso.</p></div></div>" +
    "<div class='resumo'>" +
    "<div class='kpi'><strong>" + ops.length + "</strong><span>produtos com preço de fornecedor</span></div>" +
    "<div class='kpi'><strong>" + boas + "</strong><span>fecham com margem ≥ " +
    CalculoML.RECOMENDADO.margemContribuicaoMinPct + "% (recomendado)</span></div>" +
    (melhor ? "<div class='kpi'><strong>" + pct(melhor.conta.margemContribuicaoPct) + "</strong><span>melhor margem sem quantidade ou medida pendente — " + esc(melhor.nome.slice(0, 60)) + "</span></div>" : "") +
    "</div>" +
    "<table class='rank'><tr><th></th><th>produto</th><th>venda</th><th>custo</th><th>margem contrib.</th><th>Pulse</th><th>o que fazer</th></tr>" +
    ranking + "</table></section>";
}

function gerarHtml(dados, ops, pre) {
  var confirmados = {};
  ops.forEach(function (o) { if (!pendenciasDaConta(o)) confirmados[o.id] = true; });

  return "<!doctype html><html lang='pt-BR'><head><meta charset='utf-8'>" +
    "<meta name='viewport' content='width=device-width,initial-scale=1'>" +
    "<title>Joom Pulse — " + esc(dados.consulta) + " · as 3 etapas</title><style>" +
    "*{box-sizing:border-box}body{background:#fff;color:#1c2126;font:14px/1.55 system-ui,'Segoe UI',sans-serif;margin:0;padding:40px;max-width:980px;margin-inline:auto}" +
    "h1{font-size:26px;margin:0}h2{font-size:18px;margin:0}h3{margin:0;font-size:15.5px}h4{margin:0;font-size:13.5px;line-height:1.35}" +
    ".sub{color:#5f6b76;margin:6px 0 0}" +
    "a{color:#1a5ad7;text-decoration:none}" +
    /* stepper das 3 etapas, como no desenho */
    ".fluxo{display:flex;gap:0;margin:26px 0 8px;border:1px solid #e2e6ea;border-radius:12px;overflow:hidden}" +
    ".fluxo a{flex:1;padding:12px 16px;display:flex;gap:10px;align-items:center;color:#1c2126;border-left:1px solid #e2e6ea}" +
    ".fluxo a:first-child{border-left:none}.fluxo a:hover{background:#f7f9fa}" +
    ".fluxo .num{flex:none}" +
    ".fluxo b{display:block;font-size:13.5px}.fluxo span.d{color:#5f6b76;font-size:11.5px;display:block}" +
    ".num{width:26px;height:26px;border-radius:50%;background:#1c2126;color:#fff;font-weight:700;font-size:13px;display:flex;align-items:center;justify-content:center}" +
    "section{margin-top:38px}" +
    ".etapa-cab{display:flex;gap:12px;align-items:flex-start;border-bottom:2px solid #e8eaed;padding-bottom:10px;margin-bottom:16px}" +
    ".etapa-cab .num{margin-top:2px}" +
    ".etapa-cab p{margin:3px 0 0;color:#5f6b76;font-size:13px}" +
    ".aviso{color:#a06a00;background:#fdf1dc;border-radius:8px;padding:10px 14px;font-size:13px}" +
    ".nota{color:#8a949d;font-size:12px}" +
    /* etapa 1: cards com anéis */
    ".grade1{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}" +
    ".p1{border:1px solid #e2e6ea;border-radius:12px;padding:14px 16px;break-inside:avoid}" +
    ".p1 header{display:flex;justify-content:space-between;gap:10px;align-items:baseline;margin-bottom:8px}" +
    ".p1 header a{white-space:nowrap;font-size:12px}" +
    ".pulse{display:flex;gap:12px;align-items:center;flex-wrap:wrap}" +
    ".pulse-metricas{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;flex:1;min-width:170px}" +
    ".anel{display:flex;flex-direction:column;align-items:center;gap:1px;text-align:center;cursor:default}" +
    ".anel svg{width:52px;height:52px}" +
    ".anel-grande svg{width:86px;height:86px}" +
    ".anel-trilho{fill:none;stroke:#edf0f2;stroke-width:6}" +
    ".anel-fill{fill:none;stroke-width:6;stroke-linecap:round}" +
    ".anel-num{fill:#1c2126;font-size:15px;font-weight:600;text-anchor:middle;dominant-baseline:middle}" +
    ".anel-grande .anel-num{font-size:20px}" +
    ".anel-rotulo{font-size:10px;color:#5f6b76;line-height:1.15}" +
    ".anel-grande .anel-rotulo{font-size:12px;color:#1c2126}" +
    ".selo{display:inline-block;border-radius:99px;padding:3px 10px;font-size:11.5px;margin-top:10px}" +
    ".selo.confirmado{background:#e0f3e8;color:#0c7a43;font-weight:600}" +
    ".selo.pendente{background:#f2f4f6;color:#8a949d}" +
    /* etapa 2: conta aberta */
    ".op{border:1px solid #e2e6ea;border-radius:12px;margin:14px 0;overflow:hidden;break-inside:avoid}" +
    ".op header{display:flex;gap:14px;align-items:center;padding:12px 18px;background:#f7f9fa}" +
    ".op header img{width:46px;height:46px;object-fit:cover;border-radius:8px;background:#fff}" +
    ".op .meta{margin:2px 0 0;color:#5f6b76;font-size:12.5px}" +
    ".corpo{padding:14px 18px}" +
    "table.conta{border-collapse:collapse;width:100%;max-width:560px}" +
    ".conta td{padding:6px 8px;border-bottom:1px solid #edf0f2;font-size:13px}" +
    ".conta td:last-child{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}" +
    ".conta td small{display:block;color:#8a949d;font-size:11px}" +
    ".conta tr.total td{font-weight:700;border-top:2px solid #1c2126;border-bottom:none;font-size:14px}" +
    ".forn{color:#5f6b76;font-size:12.5px;margin:10px 0 0}" +
    /* etapa 3: resumo + ranking com recomendação */
    ".resumo{display:flex;gap:14px;margin:0 0 18px;flex-wrap:wrap}" +
    ".kpi{flex:1;min-width:150px;border:1px solid #e2e6ea;border-radius:10px;padding:12px 16px}" +
    ".kpi strong{display:block;font-size:24px}" +
    ".kpi span{color:#5f6b76;font-size:12.5px}" +
    "table.rank{width:100%;border-collapse:collapse;font-size:13.5px}" +
    ".rank th,.rank td{text-align:left;padding:8px 10px;border-bottom:1px solid #edf0f2;vertical-align:middle}" +
    ".rank th{color:#5f6b76;font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.03em}" +
    ".rank td.prod{display:flex;align-items:center;gap:10px}" +
    ".rank td.prod img{width:34px;height:34px;object-fit:cover;border-radius:6px;background:#f2f4f6}" +
    ".rank td.prod a{color:#1c2126}" +
    ".rank tr.detalhe td{border-bottom:1px solid #e2e6ea;color:#5f6b76;font-size:12.5px;padding-top:0}" +
    ".selo-acao{border-radius:99px;padding:4px 12px;font-size:12px;font-weight:700;white-space:nowrap}" +
    "strong.margem-boa,td.margem-boa+td{color:#0c7a43}strong.margem-ruim,td.margem-ruim+td{color:#b3362b}" +
    ".selo-acao.otima,.selo-acao.boa{background:#e0f3e8;color:#0c7a43}" +
    ".selo-acao.media{background:#fdf1dc;color:#a06a00}.selo-acao.ruim{background:#fbe4e1;color:#b3362b}" +
    "footer{color:#8a949d;font-size:12px;margin-top:36px;border-top:1px solid #e8eaed;padding-top:12px}" +
    "@media print{body{padding:8mm}.op,.p1{page-break-inside:avoid}section{margin-top:22px}}" +
    "@page{size:A4;margin:12mm}" +
    "</style></head><body>" +
    "<h1>Joom Pulse — relatório de oportunidades</h1>" +
    "<p class='sub'>busca: <strong>" + esc(dados.consulta) + "</strong>" +
    (dados.pedido ? " · pedido " + esc(dados.pedido) : "") + " · " + esc(dados.atualizadoEm) +
    " · as 3 etapas do fluxo numa página só</p>" +
    "<nav class='fluxo'>" +
    "<a href='#etapa1'><span class='num'>1</span><span><b>Joom Pulse</b><span class='d'>análise de produto · Pulse Index 0-100</span></span></a>" +
    "<a href='#etapa2'><span class='num'>2</span><span><b>JoomPro/AI</b><span class='d'>viabilidade · margem de contribuição</span></span></a>" +
    "<a href='#etapa3'><span class='num'>3</span><span><b>Relatório</b><span class='d'>sem quantidade ou medida pendente primeiro · o que fazer</span></span></a>" +
    "</nav>" +
    secaoEtapa1(pre, (function () { var m = {}; ops.forEach(function (o) { m[o.id] = pendenciasDaConta(o) || true; }); return m; })()) +
    secaoEtapa2(dados, ops) +
    secaoEtapa3(ops, dados) +
    "<footer>Gerado pela esteira Joom Pulse. O Mercado Livre não informa mais visitas e avaliações. Avaliações da Joom Pulse têm fonte e cobertura declaradas; métricas de " +
    "categoria são estimativas Joom Pulse. Etapa 2: custos de marketplace pela tabela oficial do Mercado Livre; " +
    "imposto e memória de custos em config/custos.json; preços da JoomPro confirmados na coleta — não são " +
    "estimativa. Métricas indisponíveis ou antigas não significam zero vendas nem aprovação de demanda. Margem e demanda são critérios independentes.</footer>" +
    "</body></html>";
}

function acharChrome() {
  var candidatos = [
    process.env["ProgramFiles"] + "\\Google\\Chrome\\Application\\chrome.exe",
    process.env["ProgramFiles(x86)"] + "\\Google\\Chrome\\Application\\chrome.exe",
    process.env["LocalAppData"] + "\\Google\\Chrome\\Application\\chrome.exe"
  ];
  for (var i = 0; i < candidatos.length; i++) {
    try { if (fs.existsSync(candidatos[i])) return candidatos[i]; } catch (e) { /* segue */ }
  }
  return null;
}

function main() {
  var dados = lerDataJs();
  if (!dados || (!(dados.achados || []).length && !(dados.falhasFornecedor || []).length)) {
    console.error("data.js sem achados — rode a esteira (Etapa 2) até o montar-data.js antes do relatório.");
    process.exit(1);
  }
  dados.achados = dados.achados || [];
  dados.custos = require("../nucleo/custos.js").naRaiz(RAIZ).lerCustos();
  var pesosCfg = require("../nucleo/custos.js").naRaiz(RAIZ).lerPesosInformados();

  var idsDaBusca = {};
  dados.achados.forEach(function (p) { idsDaBusca[p.id] = true; });
  var pre = acharPreAnalise(idsDaBusca, dados.pedido);
  if (pre) {
    pre = Object.assign({}, pre, { anuncios: (pre.anuncios || []).map(function (a) {
      if (!a.pulse) return a;
      var d = a.demanda || {};
      var v = Demanda.normalizar(d.visitasEstado || { valor: d.visitas30dProduto }, { pedido: dados.pedido });
      var av = Demanda.normalizar(d.avaliacoesEstado || { valor: d.avaliacoesTotal }, { pedido: dados.pedido });
      var pulse = Object.assign({}, a.pulse, { indice: v.estado === "medida" && d.aprovacao !== "pendente" ? a.pulse.indice : null });
      pulse.metricas = (pulse.metricas || []).map(function (m) {
        var estado = m.chave === "visitas" ? v : m.chave === "avaliacoes" ? av : null;
        return estado && estado.estado !== "medida" ? Object.assign({}, m, { nota: null, detalhe: Demanda.rotulo("estado", estado.estado) + " · " + Demanda.rotulo("motivo", estado.motivo, estado.fonte) }) : m;
      });
      return Object.assign({}, a, { pulse: pulse });
    }) });
  }
  var pulses = {};
  if (pre) {
    (pre.anuncios || []).forEach(function (a) { if (!a.erro && a.pulse) pulses[a.id] = a.pulse; });
  }

  var ops = [];
  dados.semCustoConhecido = 0;
  dados.achados.forEach(function (p) {
    var fornecedores = (p.custo && p.custo.fornecedores) || [];
    if (!fornecedores.length) return;

    /* O destaque é o PRIMEIRO da lista, que já vem ordenado pela esteira por
       fidelidade de identidade (visão > rankVisual). Aqui existia um
       .sort(custoEfetivo) que pegava o mais barato — e o mais barato quase nunca
       é o mesmo produto. Num anúncio de cuba a R$ 258 o destaque virava um ralo
       de chão de R$ 6,31, com margem "de 96%". (Bug de 21/07/2026, corrigido no
       painel e reintroduzido aqui pelo caminho do relatório.)
       REGRA: a ordem dos fornecedores é decisão da esteira. Nenhum consumidor
       a jusante reordena. */
    var melhor = fornecedores[0];
    var custoDaVenda = ContaDoProduto.custoDoFornecedor(melhor, p.custo.unidadesPorVenda);
    if (custoDaVenda == null) { dados.semCustoConhecido++; return; }

    /* A conta tem que usar o peso DESTE produto, igual ao montar-data.js. Com o
       peso padrão, o frete sai menor, a margem sai maior — e o relatório podia
       imprimir "abaixo do mínimo" para um produto que o painel aprovou, ou o
       contrário. Duas contas diferentes para o mesmo produto é pior que
       nenhuma.

       E A COMISSÃO DESTE ANÚNCIO, que este arquivo esquecia. A do ML é por
       anúncio (Clássico x Premium, 14% x 19% na mesma categoria), e o card usa
       a medida pela API oficial quando existe. O relatório usava o percentual
       único da memória: em 01/10/2026 a manilha saía com 59,6% no card e 55,1%
       aqui (12% medidos contra 16,5% padrão). Agora os dois parâmetros vêm do
       nucleo/conta-do-produto.js, com os mesmos insumos do card: o peso de
       config/pesos.json e a venda.comissaoPct do data.js. */
    var param = ContaDoProduto.parametros(dados.custos, ContaDoProduto.medidoDo(p, pesosCfg[p.id]));
    var cfgProduto = param.cfg;
    /* E diz se esse peso foi informado ou é o padrão. O relatório sai com a
       marca do Joom Pulse e é o papel que alguém leva para decidir a compra;
       uma margem com peso chutado não pode ir nele com a cara de uma medida
       (o card do painel diz o mesmo — ver pesoDoProduto no app.js). */
    var pesoEstimado = param.pesoEstimado;
    var pesoKg = param.pesoKg;
    var conta = CalculoML.avaliar(p.venda.preco, custoDaVenda, cfgProduto);
    var vd = p.venda.demanda || {};
    var demandaAtual = Demanda.normalizar(vd.visitasEstado || { valor: p.venda.visitas30d }, { pedido: dados.pedido || "busca-atual" });
    var avaliacoesAtual = Demanda.normalizar(vd.avaliacoesEstado || { valor: vd.avaliacoesTotal }, { pedido: dados.pedido || "busca-atual" });
    var pulseAtual = pulses[p.id] || null;
    if (demandaAtual.estado !== "medida" || vd.aprovacao === "pendente") pulseAtual = null;
    var op = {
      id: p.id,
      coletaFornecedor: p.custo.coleta || (dados.falhasFornecedor || []).find(function (f) { return f.id === p.id; }) || null,
      nome: p.nome,
      categoria: p.categoria,
      imagem: p.imagem,
      linkMeli: "https://produto.mercadolivre.com.br/" + p.id.replace(/^MLB/, "MLB-") + "-_JM",
      visitas30d: demandaAtual.estado === "medida" ? demandaAtual.valor : null,
      demandaAtual: demandaAtual,
      avaliacoesAtual: avaliacoesAtual,
      aprovacaoDemanda: vd.aprovacao || Demanda.decidirCorte(demandaAtual, (dados.minVisitasDia == null ? 5 : dados.minVisitasDia) * 30).aprovacao,
      pulse: pulseAtual,
      conta: conta,
      lucro: conta.lucro,
      roiPct: conta.roiPct,
      varianteNome: melhor.variante || null,
      medida: melhor.medida || null,
      fornecedorUrl: melhor.url,
      moqUn: melhor.moqUn || 0,
      moqValor: melhor.moqValor || 0,
      pesoKg: pesoKg,
      pesoEstimado: pesoEstimado,
      pesoDecideOFrete: (function () {
        var limite = Number((dados.custos || {}).freteGratisAPartirDeRs);
        return !(isFinite(limite) && limite > 0) || p.venda.preco >= limite;
      })(),
      pesoFonte: param.pesoFonte,
      pesoDeclaradoKg: param.pesoDeclaradoKg,
      comissaoPct: param.comissaoPct,
      comissaoRotulo: ContaDoProduto.rotuloComissao(p),
      comissaoMedida: param.comissaoMedida,
      /* o kit, como o card diz: o custo acima já é o de entregar a venda quando
         as duas pontas falaram; quando só uma falou, o motivo vai junto */
      valorUnitario: melhor.valor,
      multiplicador: melhor.multiplicador,
      entrega: melhor.entrega,
      kitAnuncio: melhor.kitSuspeito || null,
      quantidadeAConfirmar: ContaDoProduto.quantidadeDoFornecedor(melhor).aConfirmar,
      /* a foto conferiu o fornecedor e, quando ele tem mais de uma opção de
         compra, o nome da opção foi lido — é o que deixa a margem boa sair em
         verde (ver corDaMargem) */
      identidadeConfirmada: melhor.visaoMatch === true && !ContaDoProduto.opcaoAConfirmar(melhor),
      opcaoAConfirmar: ContaDoProduto.opcaoAConfirmar(melhor)
    };
    var alternativaQuantidade = ContaDoProduto.quantidadeDoFornecedor(melhor).alternativa;
    op.margemAlternativa = alternativaQuantidade && ContaDoProduto.custoValido(alternativaQuantidade.custo)!=null ? CalculoML.avaliar(p.venda.preco, alternativaQuantidade.custo, cfgProduto).margemContribuicaoPct : null;
    op.rec = recomendar(op);
    if (op.medida && op.medida.status === "sem") {
      op.rec.detalhe += " A medida da variante precisa ser confirmada antes de comprar.";
      if (op.rec.classe === "boa" || op.rec.classe === "otima") { op.rec.acao = "Confirmar a medida antes de comprar"; op.rec.classe = "media"; }
    }
    if (op.pesoFonte === "declarado") op.rec.detalhe += " Peso do fornecedor: " + ContaDoProduto.rotuloDoPesoDeclarado(op.pesoDeclaradoKg) + " no produto; pacote estimado em " + CalculoML.rotuloPeso(op.pesoKg) + ".";
    if (op.pesoEstimado) {
      op.rec.detalhe += " Frete com peso estimado (" + CalculoML.rotuloPeso(op.pesoKg) +
        ", padrão da memória de custos): confira o peso do pacote antes de comprar — " +
        "com o pacote mais pesado, a margem cai.";
    }
    if (op.quantidadeAConfirmar) {
      op.rec.detalhe += " Quantidade por pacote não confirmada (" + op.quantidadeAConfirmar +
        "): confira na página do fornecedor quantas peças vêm em cada unidade antes de comprar.";
    }
    ops.push(op);
  });

  /* do melhor para o pior: margem de contribuição decide; Pulse desempata */
  ops.sort(function (a, b) {
    var incertas = Number(!!pendenciasDaConta(a)) - Number(!!pendenciasDaConta(b));
    if (incertas) return incertas;
    var d = b.conta.margemContribuicaoPct - a.conta.margemContribuicaoPct;
    if (Math.abs(d) > 0.05) return d;
    if (a.pulse && b.pulse && typeof a.pulse.indice === "number" && typeof b.pulse.indice === "number") return b.pulse.indice - a.pulse.indice;
    return 0;
  });

  fs.mkdirSync(SAIDA, { recursive: true });
  if (dados.semCustoConhecido) console.log(dados.semCustoConhecido + " produto(s) fora do relatório: custo desconhecido ou zero.");
  var htmlPath = path.join(SAIDA, "relatorio.html");
  fs.writeFileSync(htmlPath, gerarHtml(dados, ops, pre));
  console.log("página única: " + path.relative(RAIZ, htmlPath).replace(/\\/g, "/") +
    " (na pasta de dados do IAnalytic; no pacote Windows: %APPDATA%\\IAnalytic)" +
    (pre ? " — Etapa 1 casada: \"" + (pre.palavraChave || "?") + "\" (" + Object.keys(pulses).length + " com pulse)" :
      " — Etapa 1 sem pré-análise casada"));

  ops.forEach(function (o, i) {
    console.log("  " + (i + 1) + "º " + o.id + " — margem " + pct(o.conta.margemContribuicaoPct) +
      (o.pulse ? " · pulse " + o.pulse.indice : "") + " → " + o.rec.acao);
  });

  if (SEM_PDF) return;
  var chrome = acharChrome();
  if (!chrome) {
    console.log("Chrome não encontrado — abra o HTML e imprima em PDF pelo navegador (Ctrl+P).");
    return;
  }
  var pdfPath = path.join(SAIDA, "relatorio.pdf");
  try {
    execFileSync(chrome, [
      "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
      "--print-to-pdf=" + pdfPath,
      "file:///" + htmlPath.replace(/\\/g, "/")
    ], { stdio: "pipe", timeout: 60000 });
    console.log("pdf: " + path.relative(RAIZ, pdfPath).replace(/\\/g, "/"));
  } catch (e) {
    console.log("PDF não gerado (" + (e.message || e).split("\n")[0] + ") — o HTML imprime em PDF pelo navegador.");
  }
}

main();
