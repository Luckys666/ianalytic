/* ============================================================
   testar-navegador.js — TRAVA: o Chromium baixado tem que ser ACHADO

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   Em 16/08/2026 o CI reprovou numa máquina sem navegador: o `npm install`
   baixou os 177 MB do Chromium e a conferência do comando seguinte disse
   "nenhum encontrado". A varredura do `nucleo/browser.js` procurava
   `chrome-linux/chrome`, e da build 1228 em diante o Playwright entrega o
   Chrome for Testing, que extrai em `chrome-linux64/` — no macOS, num
   `Google Chrome for Testing.app`. Só o Windows estava certo na lista, que é a
   máquina de quem escreveu o arquivo.

   O job `primeira-execucao` pega esse erro, mas só no Linux e só depois de
   baixar 177 MB. Estes casos pegam em qualquer sistema, em milissegundos,
   porque montam a árvore de pastas de mentira e perguntam ao detector.

   O CASO MAIS IMPORTANTE É O ÚLTIMO: ele pergunta ao playwright-core onde ELE
   pôs o binário e exige que a varredura ache o MESMO arquivo. É o que percebe
   a próxima troca de layout no dia em que ela acontecer, sem precisar que
   alguém se lembre de atualizar esta lista.

       node scripts/testar-navegador.js
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var Browser = require("../nucleo/browser.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "\n         obtido:   " + obtido + "\n         esperado: " + esperado));
}

/* cria dir/a/b/c… vazio e devolve o caminho do arquivo folha */
function criarFalso(raiz, partes) {
  var alvo = path.join.apply(path, [raiz].concat(partes));
  fs.mkdirSync(path.dirname(alvo), { recursive: true });
  fs.writeFileSync(alvo, "");
  return alvo;
}

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-navegador-"));

try {
  /* Os nomes de pasta são "build-nova" e "build-antiga", e não o nome real de
     uma build, porque a trava do CI proíbe versão de Chromium escrita à mão
     fora do nucleo/browser.js — inclusive num teste. Não faz falta: o detector
     recebe a pasta pronta e só olha o que tem DENTRO dela. */
  console.log("\nlayout do Chrome for Testing — o que o Playwright entrega hoje");

  var linux = path.join(tmp, "build-nova-linux");
  var exeLinux = criarFalso(linux, ["chrome-linux64", "chrome"]);
  conferir("linux · chrome-linux64/chrome", Browser.executavelEm(linux, "linux"), exeLinux);

  var win = path.join(tmp, "build-nova-win");
  var exeWin = criarFalso(win, ["chrome-win64", "chrome.exe"]);
  conferir("win32 · chrome-win64/chrome.exe", Browser.executavelEm(win, "win32"), exeWin);

  var mac = path.join(tmp, "build-nova-mac");
  var exeMac = criarFalso(mac, ["chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"]);
  conferir("darwin · Google Chrome for Testing.app", Browser.executavelEm(mac, "darwin"), exeMac);

  var macIntel = path.join(tmp, "build-nova-mac-x64");
  var exeMacIntel = criarFalso(macIntel, ["chrome-mac-x64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing"]);
  conferir("darwin x64 · chrome-mac-x64", Browser.executavelEm(macIntel, "darwin"), exeMacIntel);

  /* ------------------------------------- os layouts antigos, que não somem */
  console.log("\nlayout antigo — a pasta de quem instalou antes não foi renomeada");

  var linuxVelho = path.join(tmp, "build-antiga-linux");
  var exeLinuxVelho = criarFalso(linuxVelho, ["chrome-linux", "chrome"]);
  conferir("linux · chrome-linux/chrome", Browser.executavelEm(linuxVelho, "linux"), exeLinuxVelho);

  var winVelho = path.join(tmp, "build-antiga-win");
  var exeWinVelho = criarFalso(winVelho, ["chrome-win", "chrome.exe"]);
  conferir("win32 · chrome-win/chrome.exe", Browser.executavelEm(winVelho, "win32"), exeWinVelho);

  var macVelho = path.join(tmp, "build-antiga-mac");
  var exeMacVelho = criarFalso(macVelho, ["chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium"]);
  conferir("darwin · Chromium.app", Browser.executavelEm(macVelho, "darwin"), exeMacVelho);

  /* ---------------------------------------------------- o que NÃO pode achar */
  console.log("\no que não existe não pode virar caminho");

  var vazio = path.join(tmp, "build-vazia");
  fs.mkdirSync(vazio, { recursive: true });
  conferir("pasta de build vazia → null", Browser.executavelEm(vazio, "linux"), null);
  conferir("pasta que não existe → null", Browser.executavelEm(path.join(tmp, "nao-existe"), "linux"), null);

  /* A pasta certa da plataforma ERRADA não serve: devolver um .exe para o
     Linux faria a esteira estourar lá adiante, dentro do playwright, com um
     "spawn ENOENT" que não diz o que aconteceu. */
  conferir("binário de Windows não serve para o Linux", Browser.executavelEm(win, "linux"), null);
  conferir("binário de Linux não serve para o Windows", Browser.executavelEm(linux, "win32"), null);

  /* ------------------------------------- o acoplamento com o playwright-core */
  console.log("\no detector concorda com o playwright-core (o caso de 16/08)");

  var doDriver = null;
  try { doDriver = require("playwright-core").chromium.executablePath(); } catch (e) { /* sem driver */ }

  if (!doDriver || !fs.existsSync(doDriver)) {
    /* Sem Chromium do Playwright na máquina não há o que comparar — e isso é
       normal para quem usa o Chrome do sistema. O job `primeira-execucao` do
       CI cobre a máquina que baixa do zero. */
    console.log("  ·    pulado: não há Chromium do Playwright nesta máquina");
  } else {
    var base = Browser.pastaPlaywright();
    if (doDriver.indexOf(base) !== 0) {
      console.log("  ·    pulado: o binário está fora de " + base);
    } else {
      /* primeiro segmento depois da pasta de browsers = a pasta da build */
      var resto = doDriver.slice(base.length).replace(/^[\\/]+/, "");
      var buildDir = path.join(base, resto.split(/[\\/]/)[0]);
      conferir("a varredura acha o MESMO binário que o playwright-core aponta",
        Browser.executavelEm(buildDir), doDriver);
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("O Chromium baixado não seria encontrado — é o bug de 16/08 de volta.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · o navegador baixado é achado.");
