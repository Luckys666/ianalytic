/* ============================================================
   busca-imagem.js — acha no Mercado Livre os anúncios que vendem
   o produto de uma FOTO

   É o que faltava para o MODO FOTO funcionar sozinho. O MCP
   joompulse não faz busca por imagem (só query_cubejs e
   read_resource), mas a plataforma TEM índice visual, exposto em
   dois endpoints internos:

     POST /dashboard/backend/search/getImageEmbedding
          multipart (image, filename)  → { payload: { id } }
     POST /dashboard/backend/search/byImage
          { embeddingId, source:"pulse" } → { items: [{productId, score}] }

   Medido em 19/07/2026, do Node com sessao-pulse.json:
     upload   ~300-1300 ms
     byImage  ~350 ms  ·  50 resultados

       node scripts/busca-imagem.js <foto> [--score 0.98]

   <foto> pode ser caminho local (pedidos/<id>/foto-1.jpg) ou URL.
   Sai em fila/imagem-<hash>.json com os productId e o score.

   ── SOBRE O SCORE, medido ──
   Imagem inventada (retângulo desenhado no canvas): máximo 0,743.
   Foto EXATA do catálogo (a mesma do índice): 0,990 · 0,998 · 1,000.
   Foto REAL do usuário (ângulo/recorte/fonte diferem): ~0,85 a 0,95 —
   medido em 3 fotos reais (0,777 · 0,891 · 0,955). Por isso o PADRÃO é
   0,85 (bem acima do piso de lixo 0,743), NÃO 0,98 (que só a imagem
   idêntica alcança — com 0,98 a foto do usuário nunca casa). É padrão,
   não dogma: o corte final é visual — o Fable confirma foto × candidato.

   ── O QUE ELE DEVOLVE, e o que NÃO devolve ──
   Devolve os anúncios que VENDEM aquele produto — não o anúncio de
   origem. Testado com 3 fotos: em 1 o anúncio de origem apareceu em
   2º (0,989); nos outros 2 vieram irmãos com score 1,000 e o de
   origem não estava na lista. Não é erro: vários vendedores usam a
   mesma foto de fábrica, e o índice não cobre o catálogo inteiro.
   Para o painel isso é melhor — o preço de venda sai de vários
   anúncios, não de um.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Links = require("../nucleo/links.js");
var crypto = require("crypto");
var { request } = require("playwright-core");

var RAIZ = path.join(__dirname, "..");
var SESSAO = path.join(__dirname, "sessao-pulse.json");

var alvo = process.argv[2];
var corte = 0.85;   /* casamento de foto REAL do usuário; ver "SOBRE O SCORE" acima */
var iScore = process.argv.indexOf("--score");
if (iScore > 0 && process.argv[iScore + 1]) corte = parseFloat(process.argv[iScore + 1]);

if (!alvo) {
  console.error("uso: node scripts/busca-imagem.js <foto|url> [--score 0.98]");
  process.exit(1);
}

function log(m) {
  console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m);
}

(async function () {
  if (!fs.existsSync(SESSAO)) {
    console.error("sem scripts/sessao-pulse.json — rode: node scripts/conectar-joompulse.js --login");
    process.exit(1);
  }
  var estado = JSON.parse(fs.readFileSync(SESSAO, "utf8").replace(/^﻿/, ""));

  var ctx = await request.newContext({
    storageState: estado,
    baseURL: Links.hostApi("joompulse"),
    extraHTTPHeaders: {
      "accept-language": "pt-BR,pt;q=0.9",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
        "(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
    }
  });

  /* a foto pode vir de disco (modo foto, do painel) ou de URL (productImage) */
  var buf;
  if (/^https?:\/\//i.test(alvo)) {
    var r = await ctx.get(alvo);
    if (!r.ok()) throw new Error("baixar foto: " + r.status());
    buf = await r.body();
  } else {
    var p = path.resolve(RAIZ, alvo);
    if (!fs.existsSync(p)) throw new Error("foto nao encontrada: " + p);
    buf = fs.readFileSync(p);
  }

  var t0 = Date.now();
  var up = await ctx.post("/dashboard/backend/search/getImageEmbedding", {
    multipart: {
      image: { name: "alvo.jpg", mimeType: "image/jpeg", buffer: buf },
      filename: "alvo.jpg"
    }
  });
  if (!up.ok()) throw new Error("getImageEmbedding: " + up.status());
  var ju = await up.json();
  var embeddingId = (ju.payload && ju.payload.id) || ju.id;
  if (!embeddingId) throw new Error("sem embeddingId na resposta");
  log("foto enviada em " + (Date.now() - t0) + " ms · embeddingId " + embeddingId);

  t0 = Date.now();
  var bi = await ctx.post("/dashboard/backend/search/byImage", {
    data: { embeddingId: embeddingId, source: "pulse" }
  });
  if (!bi.ok()) throw new Error("byImage: " + bi.status());
  var jb = await bi.json();
  var itens = ((jb.payload || jb).items) || [];
  log("byImage em " + (Date.now() - t0) + " ms · " + itens.length + " resultados");

  await ctx.dispose();

  if (!itens.length) {
    console.error("nenhum resultado — a foto pode estar fora do indice");
    process.exit(1);
  }

  /* productId vem em dois formatos: "MLB123..." (catálogo) e "MLB-123..."
     (stub sintético de anúncio não-catálogo). Guardar os dois: o cubo
     usa o formato com hífen para não-catálogo. */
  var acima = itens.filter(function (x) { return x.score >= corte; });

  var saida = {
    _origem: "JoomPulse /dashboard/backend/search/byImage",
    _foto: alvo,
    _embeddingId: embeddingId,
    _corteScore: corte,
    _aviso: "score >= " + corte + " indica casamento forte, mas a confirmacao e VISUAL. " +
            "Imagem inventada deu 0.743; fotos reais deram 0.990 a 1.000.",
    total: itens.length,
    acimaDoCorte: acima.length,
    itens: itens.map(function (x) {
      return {
        productId: x.productId,
        idLimpo: String(x.productId).replace(/^MLB-?/, "MLB"),
        score: Math.round(x.score * 1000) / 1000,
        passaCorte: x.score >= corte
      };
    })
  };

  fs.mkdirSync(path.join(RAIZ, "dados", "fila"), { recursive: true });
  var hash = crypto.createHash("md5").update(String(alvo)).digest("hex").slice(0, 8);
  var arq = path.join(RAIZ, "dados", "fila", "imagem-" + hash + ".json");
  fs.writeFileSync(arq, JSON.stringify(saida, null, 2), "utf8");

  log("dados/fila/imagem-" + hash + ".json · " + acima.length + " de " + itens.length +
      " acima de " + corte);
  console.log("");
  console.log("score: max " + itens[0].score.toFixed(3) +
              " · mediana " + itens[Math.floor(itens.length / 2)].score.toFixed(3) +
              " · min " + itens[itens.length - 1].score.toFixed(3));
  console.log("");
  console.log("os 8 mais parecidos:");
  itens.slice(0, 8).forEach(function (x) {
    console.log("  " + (x.score >= corte ? "*" : " ") + " " +
                x.score.toFixed(3) + "  " + x.productId);
  });
  console.log("");
  console.log("(* = acima do corte) — proximo passo: consultar esses ids no MCP");
  console.log("para preco de venda e demanda, e CONFERIR NA FOTO antes de publicar.");
})().catch(function (e) { console.error("ERRO: " + e.message); process.exit(1); });
