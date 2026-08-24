/* ============================================================
   mint-pool.js — pool de sessoes ANONIMAS da JoomPro para paralelizar a coleta.

   Por que existe: o `coleta.js` roda a conc 2 porque o upload
   (getImageEmbedding) da 429 acima disso NUMA MESMA sessao. Auditoria +
   validacao (20/07) provaram que o 429 e POR-SESSAO, nao por-IP: sessoes
   anonimas distintas do mesmo IP sobem em paralelo sem 429. Medido: pool
   de 32 sessoes = 32 produtos por imagem em ~8s (vs ~180s a conc 2), zero
   429/erro. Ver [[CONFERENCIA-FUNCIONAL.md]] secao 3.

   Sessao anonima = guest, SEM login do cliente: um chromium headless
   navega joom.pro/pt-br/search e espera o cookie httpOnly `jat` ser
   mintado. Cada contexto e uma sessao independente. NUNCA logar/gravar
   os tokens (jat/jtt).

       var { mintarPool } = require("./mint-pool.js");
       var pool = await mintarPool(24);      // { nav, states: [storageState,...] }
       // ... usar pool.states para request.newContext({storageState}) ...
       await pool.nav.close();               // o CHAMADOR fecha o browser

   Idealmente pre-mintar 1x no startup e REUSAR ate jat/jtt expirarem
   (o mint de N leva ~n/8 * ~3s; e setup, nao entra no tempo de coleta).
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Links = require("../nucleo/links.js");
var { chromium } = require("playwright-core");

/* pool PERSISTENTE em disco para o pré-mint: mintar 1x, reusar entre buscas
   até os tokens expirarem. Contém cookies jat/jtt — SENSÍVEL: no .gitignore,
   nunca imprimir. */
var POOL_FILE = path.join(__dirname, "pool-sessoes.json");

/* mesmo Chromium que o conferir-identidade.js usa */
var CHROME = require("../nucleo/browser.js").exigirCaminho();
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

async function mintarUma(nav) {
  var ctx = await nav.newContext({ viewport: { width: 1100, height: 700 }, userAgent: UA, locale: "pt-BR" });
  try {
    var pg = await ctx.newPage();
    await pg.goto(Links.hostApi("joompro") + "/pt-br/search", { waitUntil: "domcontentloaded", timeout: 45000 });
    var ok = false;
    for (var i = 0; i < 24; i++) {
      var cks = await ctx.cookies();
      if (cks.some(function (c) { return c.name === "jat"; })) { ok = true; break; }
      await pg.waitForTimeout(500);
    }
    if (!ok) { await ctx.close(); return null; }   // sem token util -> descarta
    var state = await ctx.storageState();
    await ctx.close();
    return state;
  } catch (e) { try { await ctx.close(); } catch (_) {} return null; }
}

/* minta `n` sessoes anonimas em lotes de `lote` (paralelo).
   Devolve { nav, states }. O chamador DEVE fechar nav quando terminar. */
async function mintarPool(n, lote) {
  lote = lote || 8;
  var nav = await chromium.launch({ executablePath: CHROME, headless: true });
  var states = [];
  var falhasSeguidas = 0;
  while (states.length < n) {
    var qtd = Math.min(lote, n - states.length);
    var ms = await Promise.all(Array.from({ length: qtd }, function () { return mintarUma(nav); }));
    var novos = ms.filter(Boolean);
    novos.forEach(function (s) { states.push(s); });
    if (!novos.length) { falhasSeguidas++; if (falhasSeguidas >= 2) break; }  // rede ruim -> nao trava
    else falhasSeguidas = 0;
  }
  return { nav: nav, states: states };
}

/* ─── pré-mint: pool persistente reusável ─── */

function carregarPool() {
  try { return JSON.parse(fs.readFileSync(POOL_FILE, "utf8")); } catch (e) { return null; }
}
function salvarPool(states) {
  try { fs.writeFileSync(POOL_FILE, JSON.stringify({ mintadoEm: Date.now(), states: states }), "utf8"); } catch (e) {}
}
/* apagar o pool salvo — chamar quando uma sessão der 401 (todas foram
   mintadas juntas, então expiram juntas): força re-mint na próxima busca. */
function invalidarPool() {
  try { fs.unlinkSync(POOL_FILE); } catch (e) {}
}

/* Garante um pool de `n` sessões: REUSA o salvo se ainda tem `n` states e
   idade < ttlMin; senão minta `n` novas e salva. Retorna
   { states, nav|null, reusado, idadeMin }. Se reusado, nav=null (não abriu
   browser — instantâneo). Se mintou, o CHAMADOR deve fechar nav. */
async function garantirPool(n, ttlMin) {
  ttlMin = ttlMin || 5;
  var salvo = carregarPool();
  if (salvo && salvo.states && salvo.states.length >= n &&
      (Date.now() - salvo.mintadoEm) < ttlMin * 60000) {
    return { states: salvo.states.slice(0, n), nav: null, reusado: true,
             idadeMin: (Date.now() - salvo.mintadoEm) / 60000 };
  }
  var pool = await mintarPool(n);
  if (pool.states.length) salvarPool(pool.states);
  return { states: pool.states, nav: pool.nav, reusado: false, idadeMin: 0 };
}

module.exports = {
  mintarPool: mintarPool,
  garantirPool: garantirPool,
  invalidarPool: invalidarPool,
  POOL_FILE: POOL_FILE,
};
