/* ============================================================
   folha-de-contato.js — várias fotos numeradas numa imagem só

   POR QUE EXISTE (rodada 3 dos cortes, 13/11/2026)
   A foto era ~68% do gasto de IA de uma pesquisa: cada candidato ia como um
   arquivo próprio (400 × 400), e o modelo abria um por um com a ferramenta
   Read. Uma folha de contato junta a foto do anúncio e os candidatos,
   reduzidos (miniatura de 256 px, JPEG) e NUMERADOS, numa imagem só: uma
   leitura por chamada, e o modelo responde pelo número.

   O modelo reduz imagem que passa de ~1.568 px num lado (e perde detalhe).
   Por isso a folha nunca passa de `maxLado`: o que não cabe vai para a folha
   seguinte.

   COMO DESENHA
   Sem dependência nova: o Chromium que o projeto já instala (nucleo/browser.js,
   headless) abre uma página vazia, desenha as miniaturas num <canvas> e
   devolve o JPEG. No mesmo passo mede cada foto (hash perceptual de 64 bits,
   cor média e proporção) — o que a conferência usa para juntar foto quase
   igual, sem IA.

   montar({ saida, celulas: [{ rotulo, arquivo, linha? }], lado, maxLado, qualidade })
     → { folhas: [{ arquivo, largura, altura, rotulos }], sinais: { rotulo: { dhash, cor, proporcao } } }
   `linha` (opcional) agrupa: cada valor novo começa numa linha nova da folha
   (a pesquisa em lote põe um produto por linha).
   ============================================================ */

var fs = require("fs");
var path = require("path");

var LADO = 256;
var MAX_LADO = 1568;
var QUALIDADE = 0.82;
var FAIXA = 28;          /* faixa do número, em cima de cada miniatura */

/* UM navegador por processo (abrir o Chromium custa ~1 s), e a ABERTURA é
   compartilhada: a conferência julga vários produtos ao mesmo tempo, e na
   pesquisa real de 14/11/2026 cada um abriu o seu — o fechar() só fechava o
   último, dois Chromium ficaram vivos e o processo nunca terminou. Guardar a
   PROMESSA da abertura (e não o navegador já aberto) faz quem chega durante a
   abertura esperar a mesma. */
var abrindo = null;      /* Promise<{ navegador, pagina }> */
var fila = Promise.resolve();

function abrirPagina() {
  if (!abrindo) {
    abrindo = (async function () {
      var Browser = require("./browser.js");
      var navegador = await Browser.abrir({ headless: true });
      var pagina = await navegador.newPage();
      await pagina.setContent("<!doctype html><html><body></body></html>");
      return { navegador: navegador, pagina: pagina };
    })();
    /* abertura que falhou não fica guardada: a próxima tenta de novo */
    abrindo.catch(function () { abrindo = null; });
  }
  return abrindo.then(function (a) { return a.pagina; });
}

async function fechar() {
  var a = abrindo;
  abrindo = null;
  if (!a) return;
  try { await (await a).navegador.close(); } catch (e) { /* já fechado ou nunca abriu */ }
}

function mimeDe(arquivo, buf) {
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (buf.length > 3 && buf[0] === 0x89 && buf[1] === 0x50) return "image/png";
  if (buf.length > 2 && buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg";
  if (buf.length > 3 && buf.toString("ascii", 0, 3) === "GIF") return "image/gif";
  var ext = path.extname(arquivo).toLowerCase();
  return ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/webp";
}

/* Distribui as células em folhas de no máximo maxLado × maxLado. Cada grupo
   (`linha`) começa numa linha nova; um grupo que não cabe na folha atual vai
   inteiro para a próxima (quando cabe numa folha vazia). */
function paginar(celulas, lado, maxLado) {
  var alturaCel = lado + FAIXA;
  var colunas = Math.max(1, Math.floor(maxLado / lado));
  var linhasPorFolha = Math.max(1, Math.floor(maxLado / alturaCel));
  /* grupos na ordem em que aparecem; sem `linha`, tudo corre em sequência */
  var grupos = [], porChave = {};
  celulas.forEach(function (c) {
    var k = c.linha == null ? "__seq" : "g" + c.linha;
    if (!porChave[k]) { porChave[k] = []; grupos.push(porChave[k]); }
    porChave[k].push(c);
  });
  var folhas = [], atual = null;
  function nova() { atual = { pos: [], linhas: 0 }; folhas.push(atual); }
  nova();
  grupos.forEach(function (g) {
    var precisa = Math.ceil(g.length / colunas);
    /* o grupo cabe inteiro numa folha nova e não na atual: vai para a nova */
    if (atual.linhas > 0 && atual.linhas + precisa > linhasPorFolha) nova();
    for (var j = 0; j < g.length; j++) {
      if (j % colunas === 0 && j > 0) atual.linhas++;
      if (atual.linhas >= linhasPorFolha) nova();
      atual.pos.push({ c: g[j], x: (j % colunas) * lado, y: atual.linhas * alturaCel });
    }
    atual.linhas++;
  });
  return folhas.filter(function (f) { return f.pos.length; }).map(function (f) {
    var larg = Math.max.apply(null, f.pos.map(function (p) { return p.x; })) + lado;
    var alt = Math.max.apply(null, f.pos.map(function (p) { return p.y; })) + alturaCel;
    return { largura: larg, altura: alt, pos: f.pos };
  });
}

/* O que roda DENTRO da página (é serializado pelo Playwright). */
/* istanbul ignore next */
async function desenharNaPagina(arg) {
  function carregar(src) {
    return new Promise(function (ok) {
      var im = new Image();
      im.onload = function () { ok(im); };
      im.onerror = function () { ok(null); };
      im.src = src;
    });
  }
  function medir(im) {
    var c = document.createElement("canvas");
    c.width = 9; c.height = 8;
    var x = c.getContext("2d");
    x.drawImage(im, 0, 0, 9, 8);
    var d = x.getImageData(0, 0, 9, 8).data;
    var g = [];
    for (var i = 0; i < 72; i++) g.push(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
    var bits = "";
    for (var y = 0; y < 8; y++) for (var k = 0; k < 8; k++) bits += g[y * 9 + k] > g[y * 9 + k + 1] ? "1" : "0";
    var hex = "";
    for (var b = 0; b < 64; b += 4) hex += parseInt(bits.slice(b, b + 4), 2).toString(16);
    var c2 = document.createElement("canvas");
    c2.width = 16; c2.height = 16;
    var x2 = c2.getContext("2d");
    x2.drawImage(im, 0, 0, 16, 16);
    var e = x2.getImageData(0, 0, 16, 16).data, r = 0, gg = 0, bb = 0;
    for (var j = 0; j < 256; j++) { r += e[j * 4]; gg += e[j * 4 + 1]; bb += e[j * 4 + 2]; }
    return { dhash: hex, cor: [Math.round(r / 256), Math.round(gg / 256), Math.round(bb / 256)],
      proporcao: Math.round((im.naturalWidth / im.naturalHeight) * 1000) / 1000 };
  }
  var sinais = {}, saidas = [];
  for (var f = 0; f < arg.folhas.length; f++) {
    var fo = arg.folhas[f];
    var cv = document.createElement("canvas");
    cv.width = fo.largura; cv.height = fo.altura;
    var ctx = cv.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height);
    for (var p = 0; p < fo.pos.length; p++) {
      var po = fo.pos[p];
      var im = await carregar(po.src);
      var L = arg.lado, F = arg.faixa;
      ctx.fillStyle = po.destaque ? "#1d4ed8" : "#111111";
      ctx.fillRect(po.x, po.y, L, F);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold " + (F - 6) + "px Arial, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(po.rotulo, po.x + 6, po.y + F / 2 + 1);
      if (im) {
        var esc = Math.min(L / im.naturalWidth, L / im.naturalHeight);
        var w = im.naturalWidth * esc, h = im.naturalHeight * esc;
        ctx.drawImage(im, po.x + (L - w) / 2, po.y + F + (L - h) / 2, w, h);
        sinais[po.rotulo] = medir(im);
      } else {
        ctx.fillStyle = "#999999";
        ctx.fillText("sem foto", po.x + 6, po.y + F + L / 2);
        sinais[po.rotulo] = null;
      }
      ctx.strokeStyle = "#cccccc"; ctx.lineWidth = 1;
      ctx.strokeRect(po.x + 0.5, po.y + 0.5, L - 1, L + F - 1);
    }
    saidas.push(cv.toDataURL("image/jpeg", arg.qualidade));
  }
  return { sinais: sinais, saidas: saidas };
}

async function montar(opts) {
  var lado = opts.lado || LADO;
  var maxLado = opts.maxLado || MAX_LADO;
  if (lado > maxLado) lado = maxLado;
  var folhas = paginar(opts.celulas || [], lado, maxLado);
  var arg = { lado: lado, faixa: FAIXA, qualidade: opts.qualidade || QUALIDADE, folhas: folhas.map(function (f) {
    return { largura: f.largura, altura: f.altura, pos: f.pos.map(function (p) {
      var src = "";
      try {
        var buf = fs.readFileSync(p.c.arquivo);
        src = "data:" + mimeDe(p.c.arquivo, buf) + ";base64," + buf.toString("base64");
      } catch (e) { src = ""; }
      return { x: p.x, y: p.y, rotulo: String(p.c.rotulo), src: src, destaque: !!p.c.destaque };
    }) };
  }) };
  /* uma folha por vez na mesma página: os desenhos dos produtos em paralelo
     entram numa fila (cada um leva ~0,1–0,5 s) */
  var vez = fila.then(function () {
    return abrirPagina().then(function (pg) { return pg.evaluate(desenharNaPagina, arg); });
  });
  fila = vez.catch(function () {});
  var r = await vez;
  var base = opts.saida.replace(/\.jpe?g$/i, "");
  var out = r.saidas.map(function (url, i) {
    var arq = r.saidas.length === 1 ? base + ".jpg" : base + "-" + (i + 1) + ".jpg";
    fs.mkdirSync(path.dirname(arq), { recursive: true });
    fs.writeFileSync(arq, Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
    return { arquivo: arq, largura: folhas[i].largura, altura: folhas[i].altura,
      rotulos: folhas[i].pos.map(function (p) { return String(p.c.rotulo); }) };
  });
  return { folhas: out, sinais: r.sinais };
}

/* Distância de Hamming entre dois dhash (hex de 16 dígitos). */
function distancia(a, b) {
  if (!a || !b || a.length !== b.length) return null;
  var d = 0;
  for (var i = 0; i < a.length; i++) {
    var x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

module.exports = { montar: montar, fechar: fechar, distancia: distancia, paginar: paginar,
  LADO: LADO, MAX_LADO: MAX_LADO };
