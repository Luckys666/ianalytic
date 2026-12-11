"use strict";

/* ============================================================
   testar-prova-leve.js — TRAVA: o card não afirma um pedido mínimo nem um
   custo de kit que ninguém mediu

       node scripts/testar-prova-leve.js

   POR QUE ESTA TRAVA EXISTE
   A busca de prova do modo leve ("escova churrasqueira", instalador 134,
   10/12/2026) publicou dois números confiantes e errados:

   1. O destaque dizia "pedido mínimo: 232.395 peças · R$ 18.026.880 no total".
      O número é o que a JoomPro devolve, mas não é o lote do fornecedor: em
      976 de 2.732 candidatos daquela máquina o lote × preço dava R$ 250 mil
      ou R$ 1,155 milhão — um piso de valor dividido pelo preço. Entre
      R$ 72.300 e R$ 122.257 não havia candidato nenhum.
   2. O "Kit 3 Escova" saía com R$ 4,58 — o preço de UMA peça — no custo do
      card, sem dizer que o anúncio vende três. O aviso de quantidade existia,
      mas longe do número.

   O que ela confere, com a página aberta de verdade num Chromium efêmero
   (fixture: data.demo.js com os dois casos da prova; nenhuma busca, login ou
   escrita):
     · o pedido mínimo implausível NÃO aparece como pedido mínimo, nem o total
       em milhões; aparece "a confirmar";
     · o pedido mínimo plausível continua aparecendo com o total;
     · o custo do kit diz que é de 1 peça e que o anúncio vende 3, na legenda
       do custo e na linha do fornecedor.
   ============================================================ */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const RAIZ = path.resolve(__dirname, "..");
const ContaDoProduto = require("../nucleo/conta-do-produto.js");

let erros = 0, casos = 0;
function conferir(rotulo, passa, detalhe) {
  casos++;
  if (!passa) erros++;
  console.log((passa ? "  ok   " : "  ERRO ") + rotulo + (passa || !detalhe ? "" : "  → " + detalhe));
}

/* ── 1. A DECISÃO, sem navegador ── */
console.log("o pedido mínimo só é dito quando é plausível");
const PROVA_MOQ = { valor: 77.57, moqUn: 232395, moqValor: 18026880 };
const pm = typeof ContaDoProduto.pedidoMinimo === "function" ? ContaDoProduto.pedidoMinimo(PROVA_MOQ) : null;
conferir("232.395 peças / R$ 18 milhões não é pedido mínimo confiável", !!pm && pm.confiavel === false, JSON.stringify(pm));
conferir("e o texto não repete o número como pedido mínimo",
  !!pm && !/232\.?395/.test(pm.texto) && !/18\.026/.test(pm.texto), pm && pm.texto);
conferir("o piso de R$ 250 mil também não (lote 333.334 a R$ 0,75)",
  !!ContaDoProduto.pedidoMinimo && ContaDoProduto.pedidoMinimo({ valor: 0.75, moqUn: 333334, moqValor: 250001 }).confiavel === false);
const normal = ContaDoProduto.pedidoMinimo ? ContaDoProduto.pedidoMinimo({ valor: 4.58, moqUn: 576, moqValor: 2638.08 }) : null;
conferir("576 peças / R$ 2.638 continua dito", !!normal && normal.confiavel === true && /576 peças/.test(normal.texto) && /2\.638/.test(normal.texto),
  normal && normal.texto);
const caro = ContaDoProduto.pedidoMinimo ? ContaDoProduto.pedidoMinimo({ valor: 241, moqUn: 300, moqValor: 72300 }) : null;
conferir("lote real de produto caro (300 × R$ 241) continua dito", !!caro && caro.confiavel === true, caro && caro.texto);
const semValor = ContaDoProduto.pedidoMinimo ? ContaDoProduto.pedidoMinimo({ valor: 2, moqUn: 600 }) : null;
const semValorAlto = ContaDoProduto.pedidoMinimo ? ContaDoProduto.pedidoMinimo({ valor: 2, moqUn: 60000 }) : null;
conferir("sem moqValor, o total sai do lote × preço e é julgado igual (600 × R$ 2 passa, 60.000 × R$ 2 não)",
  !!semValor && semValor.confiavel === true && !!semValorAlto && semValorAlto.confiavel === false,
  semValor && semValor.texto + " / " + (semValorAlto && semValorAlto.texto));
const semLote = ContaDoProduto.pedidoMinimo ? ContaDoProduto.pedidoMinimo({ valor: 2 }) : null;
conferir("sem lote nenhum, não inventa", !!semLote && semLote.un == null && semLote.texto === "", semLote && JSON.stringify(semLote));

console.log("\no custo do kit diz de quantas peças é");
const KIT = { valor: 4.58, custoEfetivo: 4.58, multiplicador: 1, entrega: null, kitSuspeito: 3,
  quantidade: { aConfirmar: "o anúncio entrega 3 peças por venda e a variante do fornecedor não tem quantidade disponível nesta busca — a conta usa o preço de uma",
    alternativa: { custo: 13.74, rotulo: "se a variante for uma peça só (× 3)" } } };
const leg = typeof ContaDoProduto.legendaDaQuantidade === "function" ? ContaDoProduto.legendaDaQuantidade(KIT) : null;
conferir("Kit 3 com variante sem quantidade: '1 peça' e '3'",
  !!leg && /1 peça/.test(leg) && /\b3\b/.test(leg), leg);
conferir("data.js antigo (só kitSuspeito) dá a mesma legenda",
  !!ContaDoProduto.legendaDaQuantidade && ContaDoProduto.legendaDaQuantidade({ valor: 4.58, kitSuspeito: 3 }) === leg);
conferir("e diz que é a conta que assume, não que a variante é 1 peça", !!leg && /a conta usa o preço de 1 unidade da opção/.test(leg), leg);
/* os ramos que não assumem quantidade não podem ganhar "1 peça" (revisão do PR #178) */
function comDecisao(valor, anuncio, variante, ambigua) {
  const d = ContaDoProduto.custoDeEntrega(valor, anuncio, variante, ambigua);
  return { valor, custoEfetivo: d.custo, multiplicador: d.multiplicador, entrega: d.entrega, kitSuspeito: anuncio,
    quantidade: { aConfirmar: d.aConfirmar, alternativa: d.alternativa } };
}
const ambiguo = comDecisao(20, 4, { tipo: "conjunto", n: 4 }, true);   /* "Jogo 4 Escovas" × "4pcs set" */
conferir("título ambíguo com variante \"4pcs set\": a quantidade fica a confirmar…", !!ambiguo.quantidade.aConfirmar, true);
conferir("…mas a legenda NÃO diz \"1 peça\" (a variante disse 4)",
  !!ContaDoProduto.legendaDaQuantidade && ContaDoProduto.legendaDaQuantidade(ambiguo) === null,
  ContaDoProduto.legendaDaQuantidade && ContaDoProduto.legendaDaQuantidade(ambiguo));
const pares = comDecisao(20, 3, { tipo: "incerta", n: null }, false);  /* "Kit 3 Pares" × "1 pair" */
conferir("variante em pares: a legenda NÃO diz \"1 peça\" (é um par)",
  !!ContaDoProduto.legendaDaQuantidade && ContaDoProduto.legendaDaQuantidade(pares) === null,
  ContaDoProduto.legendaDaQuantidade && ContaDoProduto.legendaDaQuantidade(pares));
const motivo = pm && pm.motivo || "";
conferir("o motivo do pedido mínimo fala como hipótese, sem afirmar a causa",
  /pode ser/.test(motivo) && !/corresponde a/.test(motivo), motivo);
conferir("quantidade confirmada não ganha legenda",
  !!ContaDoProduto.legendaDaQuantidade && ContaDoProduto.legendaDaQuantidade({ valor: 22.68, kitSuspeito: 3, multiplicador: 1, entrega: 3,
    quantidade: { aConfirmar: null, alternativa: null } }) === null);

/* ── 2. O RELATÓRIO, gerado de verdade numa pasta descartável ── */
function dadosDaProva() {
  const caixa = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(RAIZ, "data.demo.js"), "utf8"), caixa);
  const dados = JSON.parse(JSON.stringify(caixa.window.JOOM_DATA));
  /* card 1: o pedido mínimo da prova no destaque; o segundo fornecedor fica normal */
  Object.assign(dados.achados[0].custo.fornecedores[0], { moqUn: 232395, moqValor: 18026880 });
  /* card 2: o Kit 3 da prova */
  dados.achados[1].nome = "Kit 3 Escova Limpa Grelha Churrasqueira Aço Espátula 30cm (demonstração)";
  Object.assign(dados.achados[1].custo.fornecedores[0], KIT, { moqUn: 576, moqValor: 2638.08 });
  return dados;
}

(function relatorio() {
  console.log("\no relatório passa pela mesma decisão");
  const os = require("os"), childProcess = require("child_process");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-prova-leve-"));
  let html = "", r = null;
  try {
    fs.mkdirSync(path.join(tmp, "nucleo"));
    fs.mkdirSync(path.join(tmp, "config"));
    ["calculo-ml.js", "conta-do-produto.js"].forEach(f => fs.copyFileSync(path.join(RAIZ, "nucleo", f), path.join(tmp, "nucleo", f)));
    fs.writeFileSync(path.join(tmp, "data.js"), "window.JOOM_DATA = " + JSON.stringify(dadosDaProva()) + ";\n");
    r = childProcess.spawnSync(process.execPath,
      [path.join(RAIZ, "scripts", "relatorio-final.js"), "--raiz", tmp, "--sem-pdf"], { encoding: "utf8" });
    try { html = fs.readFileSync(path.join(tmp, "dados", "relatorio-final", "relatorio.html"), "utf8"); } catch (e) { /* conferido abaixo */ }
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
  }
  conferir("o relatório roda", !!r && r.status === 0 && html.length > 0, r && (r.stderr || r.stdout || "").slice(0, 300));
  conferir("e não imprime 232.395 un como lote mínimo", html.length > 0 && !/232\.395/.test(html), (html.match(/lote mínimo[^<]{0,80}/g) || []).join(" / "));
  conferir("diz que o lote está a confirmar", /lote mínimo a confirmar/.test(html), (html.match(/lote mínimo[^<]{0,80}/g) || []).join(" / "));
  conferir("e o lote plausível continua impresso", /lote mínimo 576 un/.test(html), (html.match(/lote mínimo[^<]{0,80}/g) || []).join(" / "));
})();

/* ── 3. A TELA, com a página aberta ── */
let chromium;
try { chromium = require("playwright-core").chromium; } catch (e) { chromium = null; }

async function tela() {
  if (!chromium) {
    console.log("\n  --   sem playwright-core: a tela não foi exercitada (rode npm install)");
    return;
  }
  const Browser = require("../nucleo/browser.js");
  const Servidor = require("./servidor-de-teste.js");
  const Config = require("../nucleo/config.js").naRaiz(RAIZ);
  const dados = dadosDaProva();

  console.log("\na tela, num Chromium efêmero");
  const servidor = await Servidor.subir({ portaFixa: 0, raiz: RAIZ });
  const origem = "http://127.0.0.1:" + servidor.porta;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: Browser.exigirCaminho(), headless: true });
    const context = await browser.newContext({ viewport: { width: 1366, height: 950 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errosDaPagina = [];
    page.on("pageerror", err => errosDaPagina.push(err.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origem) return route.fulfill({ status: 200, contentType: "text/css", body: "" });
      if (url.pathname === "/office3d.js") return route.fulfill({ contentType: "text/javascript", body: "" });
      if (req.method() !== "GET") return route.fulfill({ status: 400, contentType: "application/json", body: "{}" });
      if (url.pathname === "/data.js") return route.fulfill({ contentType: "text/javascript", body: "window.JOOM_DATA=" + JSON.stringify(dados) + ";" });
      if (!url.pathname.startsWith("/api/")) return route.continue();
      let corpo = {};
      if (url.pathname === "/api/historico") corpo = { buscas: [], palavras: [], melhores: [], resumo: { buscas: 0, palavrasDistintas: 0, produtosDistintos: 0 } };
      if (url.pathname === "/api/conexoes") corpo = { joomPulse: { ligado: true, foto: { ligado: true } }, joomPro: { ligado: true } };
      if (url.pathname === "/api/custos") corpo = JSON.parse(fs.readFileSync(Config.par("custos").ARQ_PADRAO, "utf8"));
      if (url.pathname === "/api/regras") corpo = JSON.parse(fs.readFileSync(Config.par("regras").ARQ_PADRAO, "utf8"));
      if (url.pathname === "/api/progresso") corpo = { vazio: true };
      if (url.pathname === "/api/conferencia") corpo = { conferencias: [] };
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(corpo) });
    });
    await page.goto(origem + "/", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelectorAll("#cards .card").length === 3);

    const lido = await page.evaluate(() => {
      const cards = [...document.querySelectorAll("#cards .card")];
      const moqs = c => [...c.querySelectorAll(".supp__moq")].map(e => e.textContent);
      const custo = c => [...c.querySelectorAll(".leg--cost .leg__sub, .leg__sub")].map(e => e.textContent).join(" | ");
      const alertas = c => [...c.querySelectorAll(".supp__alerta")].map(e => e.textContent);
      return cards.map(c => ({ texto: c.textContent, moqs: moqs(c), custo: custo(c), alertas: alertas(c) }));
    });
    const c1 = lido[0], c2 = lido[1];
    conferir("o destaque não diz 232.395 peças", !/232\.395/.test(c1.texto), c1.moqs.join(" / "));
    conferir("nem R$ 18 milhões no total", !/18\.026\.880/.test(c1.texto), c1.moqs.join(" / "));
    conferir("e diz que o pedido mínimo está a confirmar", c1.moqs.some(t => /pedido mínimo/.test(t) && /a confirmar/.test(t)), c1.moqs.join(" / "));
    conferir("o pedido mínimo plausível do outro card continua com o total",
      c2.moqs.some(t => /576 peças/.test(t) && /no total/.test(t)), c2.moqs.join(" / "));
    conferir("o custo do kit diz que a conta usa o preço de 1 unidade da opção e que a venda leva 3",
      /1 unidade da opção/.test(c2.custo) && /1 peça/.test(c2.custo) && /leva 3/.test(c2.custo), c2.custo);
    conferir("a linha do fornecedor também diz", c2.alertas.some(t => /1 peça/.test(t)), c2.alertas.join(" / "));
    conferir("a página não teve erro de script", errosDaPagina.length === 0, errosDaPagina.join(" / "));
    await context.close();
  } finally {
    if (browser) await browser.close().catch(() => {});
    await servidor.encerrar();
  }
}

tela().catch(e => { conferir("a tela abriu", false, e.message); }).then(() => {
  if (erros) {
    console.error("\n" + erros + " de " + casos + " casos falharam.");
    console.error("Número que ninguém mediu não sai na tela com cara de medido.");
    process.exit(1);
  }
  console.log("\nTUDO VERDE · " + casos + " casos · pedido mínimo e kit só dizem o que se mediu.");
});
