/* Coleta publica pelo navegador, no mesmo contexto da landing oficial.
   Nunca exporta cookies, HTML com tokens ou cabecalhos de sessao. Sem login.
   Qualquer falha interrompe a coleta: nao publica uma tabela parcial. */
"use strict";
var T = require("../nucleo/comissoes-ml.js");
var LANDING = "https://www.mercadolivre.com.br/landing/custos-de-venda/tarifas-de-venda";
var API = "https://vendedores.mercadolivre.com.br/landing/custos-de-venda/tarifas-de-venda/api/get_category_price";
var DESCONTOS = "https://www.mercadolivre.com.br/ajuda/51251";

function taxasDaResposta(lista) {
  if (!Array.isArray(lista)) throw new Error("Resposta de tarifas fora do formato oficial");
  var resultado = {};
  ["gold_special", "gold_pro"].forEach(function (tipo) {
    var itens = lista.filter(function (x) { return x.listing_type_id === tipo; });
    var item = itens[0], taxa = item && item.sale_fee_details;
    if (itens.length !== 1 || item.currency_id !== "BRL" || !taxa ||
        !Number.isFinite(taxa.percentage_fee) || taxa.percentage_fee <= 0 || taxa.percentage_fee > 100 ||
        taxa.fixed_fee !== 0) throw new Error("Tarifa ausente, moeda ou custo fixo alterado: " + tipo);
    resultado[tipo] = taxa.percentage_fee;
  });
  return resultado;
}

function lerLinhas(l1, linhas) {
  var saida = [];
  linhas.forEach(function (celulas) {
    if (!celulas.length || celulas.every(function (s) { return !s.trim(); })) return;
    if (celulas.length !== 3) throw new Error("Colunas de desconto mudaram; nenhuma tabela sera gravada");
    if (/^categoria$/i.test(celulas[0].trim())) return;
    function pp(s) {
      var m = /^(\d+(?:[,.]\d+)?)\s*pp$/i.exec(s.trim());
      if (!m) throw new Error("Formato de desconto mudou; nenhuma tabela sera gravada");
      return Number(m[1].replace(",", "."));
    }
    saida.push({ l1: l1, categoria: celulas[0].trim(),
      desconto_premium_pp: pp(celulas[1]), desconto_classico_pp: pp(celulas[2]) });
  });
  if (!saida.length) throw new Error("Tabela de descontos vazia: " + l1);
  return saida;
}

async function coletar(referencia, opcoes) {
  opcoes = opcoes || {};
  T.validaTabela(referencia);
  var chromium = opcoes.chromium || require("playwright-core").chromium;
  var conectado = !!opcoes.cdp;
  var browser = conectado ? await chromium.connectOverCDP(opcoes.cdp) :
    await chromium.launch({ headless: true, executablePath: require("../nucleo/browser.js").exigirCaminho() });
  var contexto, pagina, ajuda, csrf = "", ultimoPedido = 0;
  async function espaçar() {
    await new Promise(function (r) { setTimeout(r, Math.max(0, 2100 - (Date.now() - ultimoPedido))); });
    ultimoPedido = Date.now();
  }
  async function visitar(p, url) {
    await espaçar();
    var res = await p.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!res || !res.ok()) throw new Error("ML recusou a pagina (" + (res ? res.status() : "sem resposta") + "); parei sem repetir");
    if (/login|captcha|auth\//i.test(p.url())) throw new Error("ML pediu verificacao; parei sem fazer login. Use capturas oficiais com --fontes.");
  }
  try {
    contexto = await browser.newContext();
    if (!contexto) throw new Error("Navegador sem contexto publico disponivel");
    pagina = await contexto.newPage();
    pagina.on("request", function (req) {
      if (req.url().startsWith(API)) {
        var h = req.headers();
        if (h["x-csrf-token"]) csrf = h["x-csrf-token"];
      }
    });
    await visitar(pagina, LANDING);
    // Usa somente o token que a propria pagina publica para seu formulario.
    if (!csrf) csrf = await pagina.evaluate(function () {
      var meta = document.querySelector('meta[name="csrf-token"],meta[name="_csrf"]');
      if (meta) return meta.content;
      var input = document.querySelector('input[name="_csrf"]');
      if (input) return input.value;
      function achar(obj, nivel) {
        if (!obj || typeof obj !== "object" || nivel > 6) return "";
        for (var chave of Object.keys(obj)) {
          if (/^_?csrf(?:_?token)?$/i.test(chave) && typeof obj[chave] === "string") return obj[chave];
          var token = achar(obj[chave], nivel + 1);
          if (token) return token;
        }
        return "";
      }
      var next = document.querySelector("script#__NEXT_DATA__");
      var bootstrap = null;
      if (next) { try { bootstrap = JSON.parse(next.textContent); } catch (e) { /* formato mudou: outras fontes publicas */ } }
      return achar(window.__NEXT_DATA__ || bootstrap, 0) || achar(window.__PRELOADED_STATE__, 0) || achar(window.__NORDIC_RENDERING_CTX__, 0);
    });
    if (!csrf) throw new Error("A pagina nao forneceu o token do formulario. Use --fontes ou --cdp com o navegador publico ja aberto; nenhum login foi feito.");
    var categorias = [];
    for (var c of referencia.categorias) {
      await espaçar();
      console.log("Tarifa " + (categorias.length + 1) + "/" + referencia.categorias.length + ": " + c.id);
      var res = await pagina.evaluate(async function (args) {
        var resposta = await fetch(args.url, { method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json", "x-csrf-token": args.token },
          body: JSON.stringify({ category: args.id, siteId: "MLB" }), signal: AbortSignal.timeout(30000) });
        return { status: resposta.status, dados: resposta.ok ? await resposta.json() : null };
      }, { url: API, id: c.id, token: csrf });
      if (res.status !== 200) throw new Error("ML HTTP " + res.status + ": coleta interrompida sem repetir nem gravar");
      var taxas = taxasDaResposta(res.dados);
      categorias.push({ categoria_id: c.id, categoria_folha_usada: c.caminhoDesconto || c.nome,
        classico_pct: taxas.gold_special, premium_pct: taxas.gold_pro });
    }
    ajuda = await contexto.newPage();
    await visitar(ajuda, DESCONTOS);
    var grupos = referencia.gruposDescontos;
    if (!Array.isArray(grupos) || !grupos.length) throw new Error("Referencia sem grupos oficiais de desconto; atualize por --fontes primeiro");
    if (await ajuda.getByText("Saber mais", { exact: true }).count() !== grupos.length)
      throw new Error("A lista de grupos de desconto mudou; confira capturas oficiais com --fontes antes de gravar");
    var descontos = [];
    for (var l1 of grupos) {
      console.log("Descontos: " + l1);
      var titulo = ajuda.getByText(l1, { exact: true }).first();
      var grupo = titulo.locator('xpath=ancestor::*[.//*[normalize-space()="Saber mais"]][1]');
      await espaçar();
      await grupo.getByText("Saber mais", { exact: true }).first().click({ timeout: 10000 });
      var dialogo = ajuda.getByRole("dialog").last();
      await dialogo.waitFor({ state: "visible", timeout: 10000 });
      if (!(await dialogo.innerText()).includes(l1)) throw new Error("Grupo do desconto nao confirmado: " + l1);
      var linhas = await dialogo.locator("tr").evaluateAll(function (rows) {
        return rows.map(function (row) { return Array.from(row.querySelectorAll("th,td")).map(function (td) { return td.innerText.trim(); }); });
      });
      descontos.push(...lerLinhas(l1, linhas));
      await ajuda.keyboard.press("Escape");
      await dialogo.waitFor({ state: "hidden", timeout: 10000 });
    }
    var agora = new Date().toISOString();
    var nova = T.importar({ url: LANDING, lido_em: agora, categorias: categorias,
      aviso_cobertura: "Coleta publica dos IDs ja cadastrados; novas categorias exigem inclusao verificada." },
      { url: DESCONTOS, lido_em: agora, categorias: descontos });
    nova.somenteFolhas = referencia.somenteFolhas;
    nova.fonteApi = API;
    nova.paisConhecidos = referencia.paisConhecidos || {};
    nova.categorias.forEach(function (c) {
      var anterior = referencia.categorias.find(function (x) { return x.id === c.id; });
      if (anterior && anterior.folha != null) c.folha = anterior.folha;
      if (anterior) c.nome = anterior.nome;
      if (anterior && anterior.caminhoDesconto) c.caminhoDesconto = anterior.caminhoDesconto;
    });
    return T.validaTabela(nova);
  } finally {
    if (pagina) await pagina.close().catch(function () {});
    if (ajuda) await ajuda.close().catch(function () {});
    if (contexto) await contexto.close().catch(function () {});
    // No cliente CDP, close desconecta a conexao Playwright; nao fecha Chrome.
    await browser.close();
  }
}
module.exports = { coletar: coletar, taxasDaResposta: taxasDaResposta, lerLinhas: lerLinhas };
