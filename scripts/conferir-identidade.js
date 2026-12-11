/* ============================================================
   conferir-identidade.js — a conferencia que faltou

   Por produto, poe lado a lado:
     ALVO   a foto do anuncio base no MeLi
     MELI   cada anuncio irmao que virou "referencia"
     JOOM   cada fornecedor escolhido

   Existe porque eu publiquei um painel confiando em nome de
   variante e titulo, sem olhar as fotos do resultado final.
   Deu produto errado. Isto roda ANTES de montar-data.js.

       node scripts/conferir-identidade.js
   ============================================================ */

var fs = require("fs");
var path = require("path");
var { chromium } = require("playwright-core");

var CHROME = require("../nucleo/browser.js").exigirCaminho();
var RAIZ = path.join(__dirname, "..");

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}
function ampliar(u) {
  return u ? u.replace(/_\d+_\d+\.(jpeg|jpg|webp|png)$/, "_400_400.$1") : u;
}
function fig(url, tag, linha1, linha2, destaque) {
  return '<figure' + (destaque ? ' class="alvo"' : '') + '>' +
    '<img src="' + ampliar(url) + '" onerror="this.onerror=null;this.src=\'' + url + '\'">' +
    '<figcaption><b>' + tag + '</b><br>' + linha1 +
    (linha2 ? '<br><span>' + linha2 + '</span>' : '') + '</figcaption></figure>';
}

var escolhas = lerJson(path.join(RAIZ, "dados", "fila", "escolhas.json"));
/* jobs2 sobrescreve jobs: quem foi refeito tem que ser conferido com as
   fotos NOVAS, senao a folha mostra o alvo errado e a conferencia mente */
var jobs = lerJson(path.join(RAIZ, "dados", "fila", "jobs.json"));
if (fs.existsSync(path.join(RAIZ, "dados", "fila", "jobs2.json"))) {
  var refeitos = lerJson(path.join(RAIZ, "dados", "fila", "jobs2.json"));
  var porId = {};
  jobs.forEach(function (j) { porId[j.id] = j; });
  refeitos.forEach(function (j) { porId[j.id] = j; });
  jobs = Object.keys(porId).map(function (k) { return porId[k]; });
}
var refs = lerJson(path.join(RAIZ, "dados", "fila", "referencias.json"));
var meli = lerJson(path.join(RAIZ, "dados", "fila", "meli.json"));

var jobPorId = {};
jobs.forEach(function (j) { jobPorId[j.id] = j; });
var vendaPorId = {};
meli.produtos.forEach(function (p) { vendaPorId[p.id] = p; });

(async function () {
  var saida = path.join(RAIZ, "conferencia");
  fs.mkdirSync(saida, { recursive: true });

  var nav = await chromium.launch({ executablePath: CHROME, headless: true });
  var pg = await (await nav.newContext({ viewport: { width: 1280, height: 900 } })).newPage();

  for (var i = 0; i < escolhas.produtos.length; i++) {
    var p = escolhas.produtos[i];
    var res = lerJson(path.join(RAIZ, "dados", "resultados", p.id + ".json"));
    var job = jobPorId[p.id] || { fotos: [] };
    var v = vendaPorId[p.id] || {};

    var html = '<style>' +
      'body{font:13px system-ui;background:#fff;margin:0;padding:16px}' +
      'h1{font-size:18px;margin:0 0 2px}' +
      'h2{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#666;' +
      'margin:16px 0 6px;border-top:1px solid #e3e3e8;padding-top:8px}' +
      '.linha{display:flex;gap:10px;flex-wrap:wrap}' +
      'figure{margin:0;width:150px;text-align:center}' +
      'figure img{width:150px;height:150px;object-fit:contain;background:#f4f4f6;border-radius:8px}' +
      'figure.alvo img{border:4px solid #4B3BFF}' +
      'figcaption{font-size:10px;line-height:1.3;margin-top:4px}' +
      'figcaption span{color:#777}' +
      '</style>';

    html += '<h1>' + p.nome + '</h1><div>' + p.id + ' · vende R$ ' +
      (v.menorPreco || 0).toFixed(2) + '</div>';

    html += '<h2>Alvo — as fotos que foram para a busca</h2><div class="linha">';
    job.fotos.forEach(function (f, k) {
      html += fig(f, "ALVO " + (k + 1), "anuncio base", "", true);
    });
    html += '</div>';

    /* so as que o painel VAI publicar — a folha tem que mostrar o que vai
       ao ar, senao a conferencia aprova uma coisa e o painel exibe outra */
    var mostrar = (refs[p.id] || []).filter(function (r) {
      return !p.refs || p.refs.indexOf(r.id) !== -1;
    });
    var cortadas = (refs[p.id] || []).length - mostrar.length;

    html += '<h2>Referencias que o painel mostra como "o mesmo produto"' +
      (cortadas ? ' — ' + cortadas + ' cortada(s) por mim' : '') + '</h2><div class="linha">';
    mostrar.forEach(function (r, k) {
      html += fig(r.imagem, "REF " + (k + 1), "R$ " + r.preco.toFixed(2), r.vendedor);
    });
    html += '</div>';

    html += '<h2>Fornecedores escolhidos na JoomPro</h2><div class="linha">';
    p.fornecedores.filter(function(f){return !(f.medida && (f.medida.status === "outra" || f.medida.status === "sem-preco"));}).forEach(function (f, k) {
      var c = res.candidatos[f.indice] || {};
      html += fig(c.img, "JOOM " + (k + 1), "R$ " + f.valor.toFixed(2),
        "#" + f.indice + " · " + f.variante.slice(0, 40));
    });
    html += '</div>';

    await pg.setContent(html, { waitUntil: "networkidle" });
    await pg.waitForTimeout(700);
    await pg.screenshot({ path: path.join(saida, p.id + ".png"), fullPage: true });
    console.log("(" + (i + 1) + "/" + escolhas.produtos.length + ") conferencia/" + p.id + ".png");
  }

  await nav.close();
})().catch(function (e) { console.error("ERRO: " + e.message); process.exit(1); });
