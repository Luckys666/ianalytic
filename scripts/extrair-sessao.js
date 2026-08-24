/* ============================================================
   extrair-sessao.js

   Tira uma cópia da sessão logada da JoomPro e grava em
   scripts/sessao.json, para o daemon abrir N contextos já
   autenticados sem precisar de N logins.

   Como funciona: o perfil do Chrome que o MCP usa está TRAVADO
   pelo navegador em execução, então copiamos o perfil para uma
   pasta temporária, abrimos ele em modo headless só para ler os
   cookies, e salvamos o storageState.

       node scripts/extrair-sessao.js

   Rode de novo sempre que a sessão da JoomPro cair.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Links = require("../nucleo/links.js");
var os = require("os");
var { chromium } = require("playwright-core");

var CHROME = require("../nucleo/browser.js").exigirCaminho();

/* Mantido por compatibilidade: quem já tinha a sessão no perfil do MCP do
   Playwright continua rodando este script. Para máquina nova, o caminho é o
   scripts/conectar-joompro.js, que usa o perfil PADRÃO do projeto
   (_browser_profile/) e não depende de nenhum MCP ter rodado antes. */
var Perfil = require("../nucleo/perfil.js");
var PERFIS = path.join(process.env.LOCALAPPDATA || "", "ms-playwright-mcp");
var SAIDA = path.join(__dirname, "sessao.json");

if (!fs.existsSync(PERFIS)) {
  console.error("Esta máquina não tem o perfil do MCP do Playwright (" + PERFIS + ").");
  console.error("");
  console.error(Perfil.comoResolver());
  process.exit(1);
}

/* o perfil ativo é o mais recentemente modificado */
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

/* cópia sem os arquivos de trava, que impedem abrir o perfil */
var IGNORAR = /^(lockfile|SingletonLock|SingletonCookie|SingletonSocket|RunningChromeVersion)$/i;

/* Arquivos sem os quais a sessão não vem junto. Se algum falhar,
   o script PARA — foi engolir esse erro em silêncio que fez a
   primeira versão devolver um perfil deslogado sem avisar. */
var ESSENCIAIS = ["Cookies", "Local State"];

function copiar(de, para) {
  fs.mkdirSync(para, { recursive: true });
  fs.readdirSync(de, { withFileTypes: true }).forEach(function (item) {
    if (IGNORAR.test(item.name)) return;
    var origem = path.join(de, item.name);
    var destino = path.join(para, item.name);
    try {
      if (item.isDirectory()) copiar(origem, destino);
      else fs.copyFileSync(origem, destino);
    } catch (e) {
      if (ESSENCIAIS.indexOf(item.name) !== -1) {
        throw new Error("nao consegui copiar '" + item.name + "' (" + e.code +
          "). O navegador do Playwright ainda esta aberto? Feche-o e rode de novo.");
      }
      /* demais arquivos em uso: seguem sem problema */
    }
  });
}

(async function () {
  var perfil = perfilAtivo();
  console.log("perfil ativo: " + perfil.nome);

  var temp = path.join(os.tmpdir(), "joompulse-perfil-" + Date.now());
  console.log("copiando para " + temp + " …");
  copiar(perfil.caminho, temp);

  var ctx = await chromium.launchPersistentContext(temp, {
    executablePath: CHROME,
    headless: true,
    viewport: { width: 1280, height: 900 }
  });

  var pagina = ctx.pages()[0] || await ctx.newPage();
  await pagina.goto(Links.hostApi("joompro") + "/pt-br", { waitUntil: "domcontentloaded", timeout: 45000 });
  await pagina.waitForTimeout(3500);

  var texto = await pagina.evaluate(function () { return document.body.innerText.slice(0, 4000); });
  var logado = !/Cadastre-se/.test(texto);

  if (!logado) {
    console.error("NAO LOGADO — o perfil copiado nao tem sessao ativa da JoomPro.");
    await ctx.close();
    fs.rmSync(temp, { recursive: true, force: true });
    process.exit(2);
  }

  await ctx.storageState({ path: SAIDA });
  var st = JSON.parse(fs.readFileSync(SAIDA, "utf8"));
  var doJoom = st.cookies.filter(function (c) { return /joom/.test(c.domain); });

  console.log("LOGADO · " + st.cookies.length + " cookies (" + doJoom.length + " da Joom)");
  console.log("gravado em " + path.relative(process.cwd(), SAIDA));

  await ctx.close();
  fs.rmSync(temp, { recursive: true, force: true });
})().catch(function (e) {
  console.error("ERRO: " + e.message);
  process.exit(1);
});
