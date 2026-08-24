/* ============================================================
   extrair-sessao-pulse.js — sessão logada da JoomPulse

   Irmão do extrair-sessao.js (que faz o mesmo para a JoomPro).
   Grava scripts/sessao-pulse.json com o storageState, para os
   scripts falarem com a API interna da JoomPulse sem navegador.

       node scripts/extrair-sessao-pulse.js

   POR QUE existe: o MCP joompulse expõe só query_cubejs e
   read_resource — não faz busca por imagem. Mas a plataforma TEM
   índice visual, e ele responde em /dashboard/backend/search/.
   Ver [[busca-por-imagem-no-meli]].

   ARMADILHA (a mesma da JoomPro): o perfil do Chrome fica travado
   enquanto o navegador do MCP está aberto, e os cookies ficam em
   memória. FECHAR o navegador antes de rodar, senão sai deslogado.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var os = require("os");
var { chromium } = require("playwright-core");

var CHROME = require("../nucleo/browser.js").exigirCaminho();
var PERFIS = path.join(process.env.LOCALAPPDATA, "ms-playwright-mcp");
var SAIDA = path.join(__dirname, "sessao-pulse.json");

var IGNORAR = /^(lockfile|SingletonLock|SingletonCookie|SingletonSocket|RunningChromeVersion)$/i;

function perfilAtivo() {
  var dirs = fs.readdirSync(PERFIS)
    .map(function (n) {
      var p = path.join(PERFIS, n);
      try { return { nome: n, caminho: p, mtime: fs.statSync(p).mtimeMs }; }
      catch (e) { return null; }
    })
    .filter(Boolean)
    .sort(function (a, b) { return b.mtime - a.mtime; });
  if (!dirs.length) throw new Error("nenhum perfil em " + PERFIS);
  return dirs[0];
}

function copiar(origem, destino) {
  fs.mkdirSync(destino, { recursive: true });
  fs.readdirSync(origem).forEach(function (nome) {
    if (IGNORAR.test(nome)) return;
    var o = path.join(origem, nome), d = path.join(destino, nome);
    var st;
    try { st = fs.statSync(o); } catch (e) { return; }
    if (st.isDirectory()) copiar(o, d);
    else {
      /* falha de cópia NÃO pode ser engolida: a versão anterior deste
         script tinha catch silencioso e devolveu perfil deslogado sem
         avisar — os cookies eram de sessão anônima nova */
      try { fs.copyFileSync(o, d); }
      catch (e) {
        if (/Cookies|Local State/i.test(nome)) {
          throw new Error("nao copiou " + nome + ": " + e.message +
            " — feche o navegador do MCP antes de rodar");
        }
      }
    }
  });
}

(async function () {
  var perfil = perfilAtivo();
  console.log("perfil ativo: " + perfil.nome);

  var tmp = path.join(os.tmpdir(), "joompulse-perfil-" + Date.now());
  console.log("copiando para " + tmp + " …");
  copiar(perfil.caminho, tmp);

  var ctx = await chromium.launchPersistentContext(tmp, {
    executablePath: CHROME, headless: true
  });
  var estado = await ctx.storageState();
  await ctx.close();

  var cookies = estado.cookies.filter(function (c) {
    return /joompulse/i.test(c.domain);
  });

  if (!cookies.length) {
    console.error("NAO LOGADO — o perfil copiado nao tem sessao da JoomPulse.");
    console.error("Feche o navegador do MCP (browser_close) e rode de novo.");
    process.exit(1);
  }

  fs.writeFileSync(SAIDA, JSON.stringify(estado, null, 1), "utf8");
  console.log("LOGADO · " + estado.cookies.length + " cookies (" + cookies.length + " da JoomPulse)");
  console.log("gravado em scripts/sessao-pulse.json");
})().catch(function (e) { console.error("ERRO: " + e.message); process.exit(1); });
