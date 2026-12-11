/* Provas offline: DOM Chromium headless efêmero, relatório e servidor isolados. */
"use strict";
const fs = require("fs");
const path = require("path");
const http = require("http");
const cp = require("child_process");
const assert = require("assert");
const RAIZ = path.resolve(__dirname, "..");
const BASE = fs.mkdtempSync(path.join(require("os").tmpdir(),"ianalytic-demanda-"));
const Demanda = require("../nucleo/demanda.js");
const read = f => fs.readFileSync(path.join(RAIZ, f), "utf8");
fs.mkdirSync(BASE, { recursive: true });
process.on("exit", function () {
  const tmp = path.resolve(require("os").tmpdir());
  if (path.dirname(path.resolve(BASE)) !== tmp || !path.basename(BASE).startsWith("ianalytic-demanda-")) throw Error("pasta temporaria inesperada");
  fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const sandbox = fs.mkdtempSync(path.join(BASE, "ui-"));
const write = (f, v) => { const p = path.join(sandbox, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, v); };
const json = (f, v) => write(f, JSON.stringify(v));
const quando = "2026-10-13T09:00:00Z";
const medida = (valor, extra = {}) => Object.assign({ estado: "medida", valor, pedido: "ui-fixture", quando, fonte: "mercado_livre", cobertura: { medidos: 1, total: 1 } }, extra);
let checks = 0;
function check(nome, v) { assert(v, nome); checks++; }
function browserTests() {
  const errors = [], ok = [];
  function test(name, fn) { try { fn(); ok.push(name); } catch (e) { errors.push(name + ": " + e.message); } }
  function has(v, t) { if (!v.includes(t)) throw Error("faltou: " + t + " em " + v); }
  const T = window.__ui;
  const metric = (valor, extra = {}) => Object.assign({ estado: "medida", valor, pedido: "ui-fixture", quando: "2026-10-13T09:00:00Z", fonte: "mercado_livre", cobertura: { medidos: 1, total: 1 } }, extra);
  const reviews = metric(0, { fonte: "joom_pulse" });
  function card(m, historic) { return T.blocoDemanda({ visitasEstado: m, avaliacoesEstado: reviews, avaliacoesTotal: 0 }, null, historic).textContent; }
  window.JOOM_DATA = { pedido: "ui-fixture", consulta: "fixture", minVisitasDia: 5, achados: [] };
  test("200 zero visível em visitas e avaliações", () => { const t = card(metric(0)); has(t, "0/dia"); has(t, "0 nos últimos 30 dias"); has(t, "Avaliações"); has(t, "Joom Pulse"); });
  for (const motivo of ["403", "429", "timeout"]) test("falha " + motivo + " nunca zero", () => { const t = card(metric(999, { estado: "indisponivel", motivo })); has(t, "indisponíveis"); if (t.includes("999") || t.includes("0/dia")) throw Error("falha virou número"); });
  test("sem login ou acesso não promete liberar visitas", () => { for (const motivo of ["sem_conta", "403", "429", "timeout"]) { const t = card(metric(null, { estado: "indisponivel", motivo })); has(t, "o Mercado Livre não informa mais"); if (t.includes("conta não conectada")) throw Error("sugere conectar para visitas"); } });
  test("ausente não mostra demanda zero", () => { const t = card({ estado: "ausente" }); has(t, "não medidas"); if (t.includes("0/dia")) throw Error("ausente virou zero"); });
  test("403 terceiros não invalida próprio 200", () => { has(card(metric(30, { escopo: "proprio" })), "30 nos últimos"); has(card(metric(null, { estado: "indisponivel", motivo: "403", escopo: "terceiros" })), "outros vendedores"); });
  test("motivos técnicos são traduzidos", () => { for (const motivo of ["erro_rede", "coleta_incompleta", "paginacao_parcial", "resposta_invalida", "codigo_desconhecido"]) { const t = card(metric(null, { estado: "indisponivel", motivo })); if (t.includes(motivo)) throw Error("chave interna na tela: " + motivo); } });
  test("parcial revela cobertura e piso", () => { const t = card(metric(50, { estado: "parcial", cobertura: { medidos: 1, total: 2 } })); has(t, "soma conhecida"); has(t, "dados obtidos em 1 de 2 anúncios"); has(t, "Valide o interesse"); });
  test("stale de outro pedido não exibe número atual", () => { const t = card(metric(900, { pedido: "anterior" })); has(t, "históricas"); if (t.includes("900")) throw Error("stale atual"); });
  test("legado sem carimbo só histórico", () => { const t = T.blocoDemanda({}, 30).textContent; has(t, "históricas"); has(T.blocoDemanda({}, 30, true).textContent, "30 nos últimos"); });
  test("recuperação substitui alerta", () => { const host = document.createElement("div"); host.replaceChildren(T.blocoDemanda({ visitasEstado: metric(null, { estado: "indisponivel", motivo: "403" }) }, null)); host.replaceChildren(T.blocoDemanda({ visitasEstado: metric(300) }, null)); has(host.textContent, "300 nos últimos"); if (host.textContent.includes("acesso restrito")) throw Error("alerta antigo"); });
  const conn = { mercadoLivre: { ligado: false }, joomPulse: { ligado: true, foto: { ligado: true } }, joomPro: { ligado: true } };
  test("Conexões não oferece conta ML", () => { T.pintarConexoes(conn); const t=document.getElementById("conex-grade").textContent; if(t.includes("Mercado Livre"))throw Error("cartão ML voltou"); if(t.includes("Visitas autorizadas entram"))throw Error("conexão promete visitas"); });
  test("busca sem conta ML mantém formulário sem aviso de login", () => { T.pintarPrevoo(conn); if (document.getElementById("search-form").hidden) throw Error("gate ML"); if(!document.getElementById("prevoo").hidden)throw Error("aviso ML voltou"); });
  test("conta conectada não produz alerta permanente", () => { T.pintarPrevoo(Object.assign({}, conn, { mercadoLivre: { ligado: true } })); if (!document.getElementById("prevoo").hidden) throw Error("alerta permanente"); });
  test("JoomPro necessária", () => { T.pintarPrevoo(Object.assign({}, conn, { joomPro: { ligado: false } })); if (document.getElementById("search-form").hidden || !document.getElementById("kw").disabled || !document.getElementById("file-input").disabled) throw Error("gate custo"); });
  test("Joom Pulse necessária", () => { T.pintarPrevoo(Object.assign({}, conn, { joomPulse: { ligado: false } })); if (document.getElementById("search-form").hidden || !document.getElementById("kw").disabled || !document.getElementById("file-input").disabled) throw Error("gate mercado"); });
  test("foto exige sessão específica sem enviar pedido", () => { T.pintarPrevoo(Object.assign({}, conn, { joomPulse: { ligado: true, foto: { ligado: false } } })); T.setShots([{}]); document.getElementById("search-form").dispatchEvent(new Event("submit", { cancelable: true })); has(document.getElementById("form-msg").textContent, "busca por foto precisa"); if (window.__posts) throw Error("enviou pedido"); T.setShots([]); });
  test("demanda pendente informa ausência de corte sem anunciar total", () => { window.JOOM_DATA.achados = [{ venda: { demanda: { visitasEstado: metric(null, { estado: "indisponivel", motivo: "timeout" }) } } }, { venda: { demanda: { visitasEstado: metric(0) } } }]; document.getElementById("regra-visitas").value = 10; T.preverDemanda(); const t = document.getElementById("regra-visitas-previa").textContent; has(t, "Demanda incompleta: 1 produto sem medição completa."); has(t, "Esses produtos não são cortados por visitas."); if (/seriam\s+\d+/.test(t)) throw Error("pendência virou previsão do total"); });
  test("Pulse incompleto não exibe nota de aprovação", () => { const p = T.blocoPulse({ pulse: { indice: 99, metricas: [] } }, { imagem: null, venda: { demanda: { visitasEstado: metric(null, { estado: "indisponivel", motivo: "403" }) } } }); if (p.textContent.includes("99")) throw Error("aprovação sem demanda"); });
  test("histórico preserva fonte e carimbo", () => { has(card(metric(60), true), "Demanda arquivada"); has(card(metric(60), true), "13/10/2026"); });
  const out = document.createElement("pre"); out.id = "resultado-ui"; out.textContent = JSON.stringify({ ok, errors }); document.body.appendChild(out);
}
async function main() {
  const demo = { window: {} };
  require("vm").runInNewContext(read("data.demo.js"), demo);
  check("demo sem visitas ou avaliações oficiais inventadas", demo.window.JOOM_DATA.ocultadosPoucaVisita === 0 && demo.window.JOOM_DATA.achados.every(a => a.venda.visitas30d === null && a.venda.demanda.avaliacoesTotal === null && a.venda.demanda.visitasEstado.estado === "indisponivel"));
  check("generated ignorado", path.dirname(sandbox) === BASE);
  for (const f of fs.readdirSync(path.join(RAIZ, "nucleo"))) if (/\.(js|json)$/.test(f)) write("nucleo/" + f, read("nucleo/" + f));
  for (const f of fs.readdirSync(path.join(RAIZ, "config"))) if (f.endsWith(".padrao.json")) write("config/" + f, read("config/" + f));
  const product = m => ({ id: "MLB000001", nome: "Produto inventado", categoria: "Fixture", imagem: "", venda: { preco: 100, visitas30d: m.valor, demanda: { visitasEstado: m, avaliacoesEstado: medida(0, { fonte: "joom_pulse" }), aprovacao: Demanda.decidirCorte(Demanda.normalizar(m, { pedido: "ui-fixture" }), 150).aprovacao } }, custo: { fornecedores: [{ nome: "Identidade confirmada", custoEfetivo: 1, valor: 1, moqUn: 1, moqValor: 1, conferencia: { veredito: "mesmo" } }, { nome: "Segundo", custoEfetivo: 0.1 }] } });
  let reportCount = 0;
  for (const m of [medida(0), medida(300), ...["403", "429", "timeout"].map(motivo => medida(null, { estado: "indisponivel", motivo })), medida(50, { estado: "parcial", cobertura: { medidos: 1, total: 2 } }), medida(999, { pedido: "anterior" }), { valor: 900 }]) {
    json("dados/pre-analise/ultimo.json", { pedido: "ui-fixture", anuncios: [{ id: "MLB000001", titulo: "Produto inventado", demanda: { visitasEstado: m, aprovacao: Demanda.decidirCorte(Demanda.normalizar(m, { pedido: "ui-fixture" }), 150).aprovacao }, pulse: { indice: 99, metricas: [{ chave: "visitas", rotulo: "Visitas", nota: 99, fonte: "mercado_livre", detalhe: "fixture" }] } }] });
    write("data.js", "window.JOOM_DATA = " + JSON.stringify({ pedido: "ui-fixture", consulta: "fixture", minVisitasDia: 5, achados: [product(m)] }));
    const r = cp.spawnSync(process.execPath, [path.join(RAIZ, "scripts/relatorio-final.js"), "--raiz", sandbox, "--sem-pdf"], { encoding: "utf8", windowsHide: true });
    check("relatório offline executa", r.status === 0);
    const html = fs.readFileSync(path.join(sandbox, "dados/relatorio-final/relatorio.html"), "utf8");
    check("relatório conserva primeiro fornecedor por identidade", html.includes("R$ 1,00/un"));
    check("fonte avaliações independente", html.includes("fonte Joom Pulse"));
    check("relatório sem chaves técnicas", !/joom_pulse|mercado_livre|outro_pedido|erro_rede|estado: stale/.test(html));
    const actual = Demanda.normalizar(m, { pedido: "ui-fixture" });
    if (actual.estado !== "medida") {
      check("pendente não recomenda importar", html.includes("Validar demanda antes de comprar") && !html.includes("Importar primeiro"));
      check("Etapa1 pendente não exibe índice 99", !html.includes(">99</text>"));
    }
    if (m.valor === 0) check("zero medido no relatório não aprova demanda", html.includes("0 visitas/30d medidas") && html.includes("Validar demanda abaixo do mínimo"));
    reportCount++;
  }
  let app = read("app.js").replace(/\}\)\(\);\s*$/, 'window.__ui={blocoDemanda,pintarConexoes,pintarPrevoo,preverDemanda,blocoPulse,carregarPulse,setShots:function(s){shots=s;}};})();');
  let html = read("index.html").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<link\b[^>]*>/gi, "");
  const Config = require("../nucleo/config.js");
  const custosPadrao = JSON.parse(fs.readFileSync(Config.par("custos").ARQ_PADRAO, "utf8"));
  const regrasPadrao = JSON.parse(fs.readFileSync(Config.par("regras").ARQ_PADRAO, "utf8"));
  const mock = `window.__errors=[];window.addEventListener('error',function(e){window.__errors.push(e.message)});window.JOOM_DATA={};window.__posts=0;window.setInterval=function(){return 0};window.fetch=function(url,opt){if(opt&&opt.method==='POST')window.__posts++;let body={};if(url==='/api/conexoes')body={mercadoLivre:{ligado:false},joomPulse:{ligado:true},joomPro:{ligado:true}};if(url==='/api/historico')body={buscas:[],palavras:[],melhores:[]};if(url==='/api/custos')body=${JSON.stringify(custosPadrao)};if(url==='/api/regras')body=${JSON.stringify(regrasPadrao)};return Promise.resolve({ok:true,json:function(){return Promise.resolve(body)},text:function(){return Promise.resolve('')}})};`;
  const script = src => "<script>" + src.replace(/<\/script/gi, "<\\/script") + "</script>";
  html = html.replace("</body>", script(mock) + script(read("nucleo/calculo-ml.js")) + script(read("nucleo/conta-do-produto.js")) + script(read("nucleo/demanda.js")) + script(app) + script("setTimeout(" + browserTests.toString() + ",100);") + "</body>");
  write("dom.html", html);
  const server = http.createServer((req, res) => { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; img-src data:; style-src 'unsafe-inline'"); res.end(html); });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  try {
    const chrome = require("../nucleo/browser.js").exigirCaminho();
    // Playwright controla o processo e aguarda seu encerramento antes de limpar o perfil.
    const browser = await require("playwright-core").chromium.launch({
      executablePath: chrome, headless: true, timeout: 40000,
      args: require("./navegador-de-prova.js").argumentos()
    });
    let result;
    try {
      const page = await browser.newPage();
      await page.goto("http://127.0.0.1:" + server.address().port, { timeout: 15000 });
      await page.waitForSelector("#resultado-ui", { timeout: 15000 });
      result = await page.content();
    } finally { await browser.close(); }
    const match = result.match(/<pre id="resultado-ui">([\s\S]*?)<\/pre>/);
    check("DOM real terminou suíte", !!match);
    const dom = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&"));
    json("dom-resultados.json", dom);
    assert.deepStrictEqual(dom.errors, [], JSON.stringify(dom.errors));
    checks += dom.ok.length;
    console.log("DOM headless: " + dom.ok.length + " cenários; relatórios: " + reportCount);
  } finally { await new Promise(r => server.close(r)); }
  // Efêmero: nunca reutilizar cookies/perfil entre execuções.
  json("resultado.json", { checks, offline: true, reportCount });
  console.log(checks + " provas offline passaram; artefatos em " + path.relative(RAIZ, sandbox));
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
