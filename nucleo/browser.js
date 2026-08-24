/* nucleo/browser.js — de onde sai o navegador
 *
 * O ÚNICO lugar do projeto que decide qual binário de navegador usar.
 *
 * POR QUE ISSO EXISTE
 * A auditoria de 07/08/2026 achou o caminho do Chromium chumbado em 14 arquivos,
 * sempre assim:
 *
 *     %LOCALAPPDATA%\ms-playwright\chromium-1223\chrome-win64\chrome.exe
 *
 * Três coisas fixas de uma vez: o sistema (Windows), a pasta do Playwright e a
 * VERSÃO exata da build (1223). Na máquina de quem escreveu, funciona. Em
 * qualquer outra — outro SO, ou só um `npx playwright install` mais novo — os 14
 * quebram juntos. Num projeto interno isso é um susto; num framework que o
 * cliente instala sozinho, é o primeiro e-mail de suporte.
 *
 * O que este módulo garante: se existir UM navegador utilizável na máquina, os
 * scripts o encontram. A busca vai do mais específico para o mais genérico, e a
 * mensagem de erro final diz o que instalar.
 *
 * TROCAR DE DRIVER
 * `abrir()` devolve um browser do playwright-core. Qualquer driver com API
 * compatível (Puppeteer, um Chromium alternativo) entra substituindo só a função
 * `motor()` — nenhum script da esteira precisa saber.
 *
 * Nota sobre navegadores "stealth": avaliamos o CloakBrowser em 08/08/2026 e
 * ficou fora. O binário é proibido de redistribuir nas versões livres e exige
 * assinatura paga nas novas, o que não fecha com um framework distribuído; e a
 * coleta deste projeto deve depender de acesso combinado com a Joom, não de
 * driblar a detecção dela.
 */

var fs = require("fs");
var path = require("path");
var os = require("os");

/* ------------------------------------------------- onde procurar o binário */

function pastaPlaywright() {
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) return process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || os.homedir(), "ms-playwright");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Caches", "ms-playwright");
  }
  return path.join(os.homedir(), ".cache", "ms-playwright");
}

/* O executável dentro de uma pasta chromium-NNNN muda de nome por plataforma — e
   o nome MUDOU no meio do caminho. A partir da build 1228 o Playwright entrega o
   Chrome for Testing: no Linux ele extrai em `chrome-linux64/`, e no macOS num
   `Google Chrome for Testing.app` em vez do `Chromium.app`. Os nomes antigos
   continuam na lista porque a pasta de quem instalou antes não foi renomeada. */
function executavelEm(dir, plataforma) {
  /* A plataforma entra como parâmetro para o teste poder exercitar os três
     layouts em qualquer máquina. Sem isso, o layout do Linux só era exercido
     rodando no Linux — que é precisamente o que faltou até 16/08. */
  plataforma = plataforma || process.platform;
  var candidatos = plataforma === "win32"
    ? [["chrome-win64", "chrome.exe"], ["chrome-win", "chrome.exe"]]
    : plataforma === "darwin"
      ? [["chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
         ["chrome-mac-x64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"],
         ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"],
         ["chrome-mac-arm64", "Chromium.app", "Contents", "MacOS", "Chromium"]]
      : [["chrome-linux64", "chrome"], ["chrome-linux", "chrome"]];
  for (var i = 0; i < candidatos.length; i++) {
    var p = path.join.apply(path, [dir].concat(candidatos[i]));
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/* Quem BAIXA o Chromium é o playwright-core, e quem o ABRE também. Então é ele
   quem sabe onde o binário está: a revisão certa, o nome de pasta daquela
   revisão e o PLAYWRIGHT_BROWSERS_PATH, tudo de uma vez. Perguntar custa um
   require; adivinhar custou o de sempre.

   Foi assim que apareceu: a trava "um clone limpo se instala sozinho" rodou pela
   primeira vez em 16/08/2026, num container sem navegador nenhum. O download deu
   certo — 177 MB, build 1228 — e a conferência logo depois disse "nenhum
   encontrado", porque a varredura abaixo procurava `chrome-linux/chrome` e a
   build nova extrai em `chrome-linux64/`. No Windows, onde este arquivo foi
   escrito, os dois nomes já estavam na lista e o erro não tinha como aparecer.
   É o MESMO erro que motivou este módulo, uma camada acima: a lista de caminhos
   é a máquina de quem escreveu, escrita à mão.

   A varredura continua embaixo como rede de segurança — ela acha uma build
   antiga que o driver não espera mais, e responde quando o node_modules ainda
   não existe. Mas a fonte é esta. */
function chromiumPeloDriver() {
  try {
    var p = require("playwright-core").chromium.executablePath();
    return p && fs.existsSync(p) ? p : null;
  } catch (e) {
    /* O instalador chama isto ANTES do npm install, então "playwright-core não
       existe" é um estado normal aqui, não um erro. */
    return null;
  }
}

/* Chromium do Playwright, a build mais NOVA que existir.
   Ordenação numérica: "chromium-99" não pode vir depois de "chromium-1223". */
function chromiumDoPlaywright() {
  var base = pastaPlaywright();
  var dirs;
  try {
    dirs = fs.readdirSync(base)
      .filter(function (n) { return /^chromium(_headless_shell)?-\d+$/.test(n); })
      .sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
  } catch (e) { return null; }

  for (var i = dirs.length - 1; i >= 0; i--) {
    var exe = executavelEm(path.join(base, dirs[i]));
    if (exe) return exe;
  }
  return null;
}

/* Chrome ou Edge instalado pelo próprio usuário. Serve de rede de segurança e é
   o que imprime o PDF do relatório final. */
function navegadorDoSistema() {
  var lista = [];
  if (process.platform === "win32") {
    [process.env["ProgramFiles"], process.env["ProgramFiles(x86)"], process.env["LOCALAPPDATA"]]
      .filter(Boolean)
      .forEach(function (raiz) {
        lista.push(path.join(raiz, "Google", "Chrome", "Application", "chrome.exe"));
        lista.push(path.join(raiz, "Microsoft", "Edge", "Application", "msedge.exe"));
      });
  } else if (process.platform === "darwin") {
    lista.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
    lista.push("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge");
  } else {
    lista.push("/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser");
  }
  for (var i = 0; i < lista.length; i++) {
    if (fs.existsSync(lista[i])) return lista[i];
  }
  return null;
}

var _caminho;

/* O executável que a esteira vai usar. JOOM_CHROME manda em tudo — é a saída
   para quem tem o navegador num lugar que não adivinhamos. */
function caminho() {
  if (_caminho !== undefined) return _caminho;
  _caminho = chromeManualValido()
    || chromiumPeloDriver()
    || chromiumDoPlaywright()
    || navegadorDoSistema()
    || null;

  /* Se a pessoa pediu um navegador e ele não existe, usar outro em silêncio é
     obedecer pela metade sem contar: ela continuaria achando que a esteira roda
     no binário que escolheu. Avisa uma vez e segue — parar aqui, tendo um
     navegador bom à mão, seria pior. */
  if (_caminho && chromeManualQuebrado()) {
    console.warn(
      "aviso: JOOM_CHROME aponta para um arquivo que não existe (" + process.env.JOOM_CHROME + ").\n" +
      "       Usando " + _caminho
    );
  }
  return _caminho;
}

/* JOOM_CHROME manda em tudo, mas só se o arquivo existir de verdade. Um caminho
   com erro de digitação passava adiante e só estourava dentro do playwright,
   como "Failed to launch: spawn ENOENT" — que não diz que o culpado é uma
   variável de ambiente escrita à mão. Aqui o erro sai com o nome dela. */
function chromeManualValido() {
  var p = process.env.JOOM_CHROME;
  if (!p) return null;
  return fs.existsSync(p) ? p : null;
}

function chromeManualQuebrado() {
  return process.env.JOOM_CHROME && !fs.existsSync(process.env.JOOM_CHROME)
    ? process.env.JOOM_CHROME
    : null;
}

/* A resposta é memorizada, e isso é certo: a busca varre pastas e é feita a
   cada abertura de navegador. Mas depois de INSTALAR um Chromium a resposta
   memorizada é a antiga — "não tem nenhum" — e o resto da execução seguiria
   achando que o download não serviu para nada. Só o instalador chama isto. */
function redescobrir() {
  _caminho = undefined;
  return caminho();
}

/* Antes de 13/08/2026 isto lançava um erro mandando o usuário rodar
   `npx playwright install chromium` — o passo que mais parava gente na
   instalação, e o único da lista que a máquina sabia fazer sozinha. Agora
   tenta instalar e só desiste depois. Ver nucleo/instalar.js.

   O require é preguiçoso porque instalar.js requer este módulo de volta (ele
   precisa saber se já existe navegador antes de baixar um): no topo, o ciclo
   deixaria um dos dois com metade dos exports na primeira carga. */
function exigirCaminho() {
  var p = caminho();
  if (p) return p;

  var quebrado = chromeManualQuebrado();
  if (quebrado) {
    throw new Error(
      "JOOM_CHROME aponta para um arquivo que não existe:\n" +
      "  " + quebrado + "\n" +
      "Corrija o caminho ou apague a variável — sem ela o projeto acha o\n" +
      "navegador sozinho, e instala um se não houver nenhum."
    );
  }

  var r = require("./instalar.js").garantirNavegador(function (msg) { console.log(msg); });
  if (r.ok) {
    var achado = caminho();
    if (achado) return achado;
  }

  throw new Error(
    "Nenhum navegador encontrado, e a instalação automática não resolveu.\n" +
    (r.detalhe ? "  Motivo: " + r.detalhe + "\n" : "") +
    (r.comoResolver ? "  " + String(r.comoResolver).split("\n").join("\n  ") + "\n" : "") +
    "  Procurei em: " + pastaPlaywright()
  );
}

/* ------------------------------------------------------------------ abrir */

function motor() {
  return require("playwright-core").chromium;
}

/* Abre um navegador pronto para a esteira.
   opts.headless (padrão true), opts.storageState, opts.userAgent, opts.args */
async function abrir(opts) {
  opts = opts || {};
  var browser = await motor().launch({
    executablePath: exigirCaminho(),
    headless: opts.headless !== false,
    args: opts.args || []
  });
  return browser;
}

/* Contexto já com sessão e user-agent aplicados — o que quase todo script quer. */
async function contexto(browser, opts) {
  opts = opts || {};
  var conf = {};
  if (opts.storageState) conf.storageState = opts.storageState;
  if (opts.userAgent) conf.userAgent = opts.userAgent;
  if (opts.locale) conf.locale = opts.locale;
  return await browser.newContext(conf);
}

module.exports = {
  caminho: caminho,
  redescobrir: redescobrir,
  chromeManualQuebrado: chromeManualQuebrado,
  exigirCaminho: exigirCaminho,
  abrir: abrir,
  contexto: contexto,
  pastaPlaywright: pastaPlaywright,
  executavelEm: executavelEm      /* exportado para scripts/testar-navegador.js */
};
