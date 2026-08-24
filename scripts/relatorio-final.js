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
   Chrome estiver instalado). O painel serve em /relatorio-final/.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var execFileSync = require("child_process").execFileSync;

var argv = process.argv.slice(2);
var posRaiz = argv.indexOf("--raiz");
var RAIZ = posRaiz >= 0 && argv[posRaiz + 1]
  ? path.resolve(argv[posRaiz + 1])
  : path.join(__dirname, "..");
var SEM_PDF = argv.indexOf("--sem-pdf") >= 0;
var SAIDA = path.join(RAIZ, "dados", "relatorio-final");

var CalculoML = require(path.join(RAIZ, "nucleo", "calculo-ml.js"));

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
function acharPreAnalise(idsDaBusca) {
  var melhor = null, melhorComuns = 0;
  function olhar(dir) {
    var u = lerJson(path.join(dir, "ultimo.json"));
    if (!u || !(u.anuncios || []).length) return;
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
  if (m >= minC) {
    var det = "Cada venda deixa " + brl(op.conta.preco * m / 100) + " de contribuição (" + pct(m) +
      "). Entrada mínima no fornecedor: " + brl(op.moqValor) + " (" + op.moqUn.toLocaleString("pt-BR") + " un).";
    if (op.pulse && op.pulse.indice >= 70) {
      return { acao: "Importar primeiro", classe: "otima", detalhe: det + " Pulse Index " + op.pulse.indice + " confirma demanda — é o topo da fila." };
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

function secaoEtapa1(pre, confirmados) {
  var corpo;
  if (!pre) {
    corpo = "<p class='aviso'>A Etapa 1 não rodou para esta busca — " +
      "<code>node scripts/pre-analise.js --mercado 10</code> gera a análise de produto com o Pulse Index.</p>";
  } else {
    var cards = pre.anuncios.filter(function (a) { return !a.erro && a.pulse; }).map(function (a) {
      var selo = confirmados[a.id]
        ? "<a class='selo confirmado' href='#op-" + esc(a.id) + "'>custo confirmado — ver conta ↓</a>"
        : "<span class='selo pendente'>sem custo confirmado na JoomPro</span>";
      return "<article class='p1'>" +
        "<header><h4>" + esc(a.titulo) + "</h4>" +
        "<a href='" + esc(a.permalink) + "'>" + esc(a.id) + "</a></header>" +
        "<div class='pulse'>" + anel("Pulse Index", a.pulse.indice, "demanda + oportunidade, mesclado com a leitura da Joom Pulse", true) +
        "<div class='pulse-metricas'>" + a.pulse.metricas.map(function (m) {
          return anel(m.rotulo, m.nota, m.fonte + " — " + m.detalhe);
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
    "Cada métrica e o Pulse Index valem de 0 a 100: Visitas (API do Mercado Livre), Avaliações, " +
    "Vendedores, Sazonalidade, Dominância e Palavras-chave (Joom Pulse + IA).</p></div></div>" +
    corpo + "</section>";
}

function secaoEtapa2(dados, ops) {
  var cards = ops.map(function (o) {
    var c = o.conta;
    var contribuicaoRs = c.preco * c.margemContribuicaoPct / 100;
    var linhas = [
      ["Preço de venda no Mercado Livre", brl(c.preco), ""],
      ["Custo do produto (JoomPro)", "− " + brl(c.custo), o.varianteNome ? "variante: " + o.varianteNome : ""],
      ["Custo de marketplace (comissão ML + frete)", "− " + brl(c.comissaoMl), "comissão " + brl(c.preco * (CalculoML.taxas(dados.custos).ml)) + " · frete " + brl(c.frete)],
      ["Imposto", "− " + brl(c.impostos), ""]
    ];
    if (c.tacos > 0) linhas.push(["TACoS (anúncios)", "− " + brl(c.tacos), ""]);
    var tabelaConta = linhas.map(function (l) {
      return "<tr><td>" + esc(l[0]) + (l[2] ? "<small>" + esc(l[2]) + "</small>" : "") + "</td><td>" + esc(l[1]) + "</td></tr>";
    }).join("") +
      "<tr class='total'><td>Margem de contribuição</td><td>" + brl(contribuicaoRs) + " · " + pct(c.margemContribuicaoPct) + "</td></tr>";

    var origem = [
      o.visitas30d != null ? o.visitas30d.toLocaleString("pt-BR") + " visitas/30d medidas" : null,
      o.pulse ? "Pulse Index " + o.pulse.indice : null
    ].filter(Boolean).join(" · ");

    return "<article class='op' id='op-" + esc(o.id) + "'>" +
      "<header><img src='" + esc(o.imagem) + "' alt=''>" +
      "<div><h3>" + esc(o.nome) + "</h3>" +
      "<p class='meta'>" + esc(o.categoria || "") + " · <a href='" + esc(o.linkMeli) + "'>" + esc(o.id) + "</a>" +
      (origem ? " · " + esc(origem) : "") + "</p></div></header>" +
      "<div class='corpo'><table class='conta'>" + tabelaConta + "</table>" +
      "<p class='forn'>Fornecedor na JoomPro: <a href='" + esc(o.fornecedorUrl) + "'>" +
      esc(o.varianteNome || "ver produto") + "</a> — " + brl(o.conta.custo) + "/un · lote mínimo " +
      o.moqUn.toLocaleString("pt-BR") + " un (" + brl(o.moqValor) + ")" +
      (o.lucro != null ? " · lucro líquido por venda " + brl(o.lucro) + " (ROI " + pct(o.roiPct) + ")" : "") +
      "</p></div></article>";
  }).join("\n");

  return "<section id='etapa2'><div class='etapa-cab'><span class='num'>2</span>" +
    "<div><h2>JoomPro/AI — análise de viabilidade</h2>" +
    "<p>Só entra quem teve custo <strong>confirmado</strong> na JoomPro — sem estimativa. " +
    "A conta é a oficial (calculo-ml.js): margem de contribuição decomposta em imposto, " +
    "custo do produto e custo de marketplace." +
    (dados.semCusto ? " Outros " + dados.semCusto + " produto(s) da busca ficaram sem equivalente e não aparecem." : "") +
    "</p></div></div>" + cards + "</section>";
}

function secaoEtapa3(ops) {
  var boas = ops.filter(function (o) { return o.conta.margemContribuicaoPct >= CalculoML.RECOMENDADO.margemContribuicaoMinPct; }).length;
  var melhor = ops.length ? ops[0] : null;

  var ranking = ops.map(function (o, i) {
    return "<tr class='" + o.rec.classe + "'><td>" + (i + 1) + "º</td>" +
      "<td class='prod'><img src='" + esc(o.imagem) + "' alt=''><a href='#op-" + esc(o.id) + "'>" + esc(o.nome) + "</a></td>" +
      "<td>" + brl(o.conta.preco) + "</td><td>" + brl(o.conta.custo) + "</td>" +
      "<td><strong>" + pct(o.conta.margemContribuicaoPct) + "</strong></td>" +
      "<td>" + (o.pulse ? o.pulse.indice : "—") + "</td>" +
      "<td class='acao'><span class='selo-acao " + o.rec.classe + "'>" + esc(o.rec.acao) + "</span></td></tr>" +
      "<tr class='detalhe'><td></td><td colspan='6'>" + esc(o.rec.detalhe) + "</td></tr>";
  }).join("");

  return "<section id='etapa3'><div class='etapa-cab'><span class='num'>3</span>" +
    "<div><h2>Relatório — o resultado mastigado</h2>" +
    "<p>Tudo junto e ordenado <strong>do melhor para o pior</strong>, com o que fazer em cada caso.</p></div></div>" +
    "<div class='resumo'>" +
    "<div class='kpi'><strong>" + ops.length + "</strong><span>produtos com custo confirmado</span></div>" +
    "<div class='kpi'><strong>" + boas + "</strong><span>fecham com margem ≥ " +
    CalculoML.RECOMENDADO.margemContribuicaoMinPct + "% (recomendado)</span></div>" +
    (melhor ? "<div class='kpi'><strong>" + pct(melhor.conta.margemContribuicaoPct) + "</strong><span>melhor margem — " + esc(melhor.nome.slice(0, 60)) + "</span></div>" : "") +
    "</div>" +
    "<table class='rank'><tr><th></th><th>produto</th><th>venda</th><th>custo</th><th>margem contrib.</th><th>Pulse</th><th>o que fazer</th></tr>" +
    ranking + "</table></section>";
}

function gerarHtml(dados, ops, pre) {
  var confirmados = {};
  ops.forEach(function (o) { confirmados[o.id] = true; });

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
    "<a href='#etapa3'><span class='num'>3</span><span><b>Relatório</b><span class='d'>do melhor para o pior · o que fazer</span></span></a>" +
    "</nav>" +
    secaoEtapa1(pre, (function () { var m = {}; ops.forEach(function (o) { m[o.id] = true; }); return m; })()) +
    secaoEtapa2(dados, ops) +
    secaoEtapa3(ops) +
    "<footer>Gerado pela esteira Joom Pulse. Etapa 1: visitas e avaliações medidas na API oficial; métricas de " +
    "categoria são estimativas Joom Pulse. Etapa 2: custos de marketplace pela tabela oficial do Mercado Livre; " +
    "imposto e memória de custos em config/custos.json; preços da JoomPro confirmados na coleta — não são " +
    "estimativa. Etapa 3: recomendação por regra aberta (margem decide a ação; Pulse e demanda, a urgência).</footer>" +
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
  if (!dados || !(dados.achados || []).length) {
    console.error("data.js sem achados — rode a esteira (Etapa 2) até o montar-data.js antes do relatório.");
    process.exit(1);
  }
  dados.custos = lerJson(path.join(RAIZ, "config", "custos.json")) || {};
  var pesosCfg = (lerJson(path.join(RAIZ, "config", "pesos.json")) || {}).pesos || {};

  var idsDaBusca = {};
  dados.achados.forEach(function (p) { idsDaBusca[p.id] = true; });
  var pre = acharPreAnalise(idsDaBusca);
  var pulses = {};
  if (pre) {
    (pre.anuncios || []).forEach(function (a) { if (!a.erro && a.pulse) pulses[a.id] = a.pulse; });
  }

  var ops = [];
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

    /* A conta tem que usar o peso DESTE produto, igual ao montar-data.js. Com o
       peso padrão, o frete sai menor, a margem sai maior — e o relatório podia
       imprimir "abaixo do mínimo" para um produto que o painel aprovou, ou o
       contrário. Duas contas diferentes para o mesmo produto é pior que
       nenhuma. */
    var cfgProduto = Object.assign({}, dados.custos);
    if (pesosCfg[p.id]) cfgProduto.pesoPadraoKg = pesosCfg[p.id];
    var conta = CalculoML.avaliar(p.venda.preco, melhor.custoEfetivo, cfgProduto);
    var op = {
      id: p.id,
      nome: p.nome,
      categoria: p.categoria,
      imagem: p.imagem,
      linkMeli: "https://produto.mercadolivre.com.br/" + p.id.replace(/^MLB/, "MLB-") + "-_JM",
      visitas30d: p.venda.visitas30d != null ? p.venda.visitas30d : null,
      pulse: pulses[p.id] || null,
      conta: conta,
      lucro: conta.lucro,
      roiPct: conta.roiPct,
      varianteNome: melhor.variante || null,
      fornecedorUrl: melhor.url,
      moqUn: melhor.moqUn || 0,
      moqValor: melhor.moqValor || 0
    };
    op.rec = recomendar(op);
    ops.push(op);
  });

  /* do melhor para o pior: margem de contribuição decide; Pulse desempata */
  ops.sort(function (a, b) {
    var d = b.conta.margemContribuicaoPct - a.conta.margemContribuicaoPct;
    if (Math.abs(d) > 0.05) return d;
    return ((b.pulse && b.pulse.indice) || 0) - ((a.pulse && a.pulse.indice) || 0);
  });

  fs.mkdirSync(SAIDA, { recursive: true });
  var htmlPath = path.join(SAIDA, "relatorio.html");
  fs.writeFileSync(htmlPath, gerarHtml(dados, ops, pre));
  console.log("página única: " + path.relative(RAIZ, htmlPath).replace(/\\/g, "/") +
    " (no painel: /relatorio-final/relatorio.html)" +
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
