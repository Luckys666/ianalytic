/* ============================================================
   conectar-joompro.js — a sessão da JoomPro, do login ao sessao.json

       node scripts/conectar-joompro.js --login   abre o navegador p/ logar
       node scripts/conectar-joompro.js           extrai a sessão do perfil
       node scripts/conectar-joompro.js --ver     só diz o que existe hoje
       node scripts/conectar-joompro.js --testar  pergunta ao servidor se vale

   POR QUE ESTE SCRIPT
   O extrair-sessao.js só sabia ler o perfil do MCP do Playwright
   (%LOCALAPPDATA%\ms-playwright-mcp). Quem nunca rodou aquele MCP não tem essa
   pasta, e a esteira morria no primeiro passo com "sessão não extraída" — sem
   dizer que estava procurando algo que jamais existiria ali. Em 11/08/2026 foi
   assim que uma busca inteira parou, com o Chrome logado na JoomPro na aba do
   lado e nenhum caminho entre as duas coisas.

   Agora o perfil é do PROJETO (_browser_profile/, ver nucleo/perfil.js): não
   depende de MCP nenhum, e como ele nunca fica aberto, o banco de cookies é
   legível sempre — diferente do perfil pessoal do Chrome, que fica com lock
   exclusivo enquanto o navegador está no ar.

   O LOGIN É SEU. Este script abre o navegador na JoomPro e espera; quem digita
   e-mail e senha é você, na janela. Nada de credencial passa por aqui.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var { execFileSync } = require("child_process");
var { chromium } = require("playwright-core");

var RAIZ = path.join(__dirname, "..");
var Perfil = require("../nucleo/perfil.js");
var Links = require("../nucleo/links.js");
var CHROME = require("../nucleo/browser.js").exigirCaminho();

var SAIDA = path.join(__dirname, "sessao.json");
var MODO_LOGIN = process.argv.indexOf("--login") !== -1;
var SO_VER = process.argv.indexOf("--ver") !== -1;
var SO_TESTAR = process.argv.indexOf("--testar") !== -1;

function log(m) { console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m); }

/* ── trava global de perfil ──
   Outros agentes desta máquina podem estar usando o mesmo perfil. Abrir a mesma
   pasta em dois processos corrompe o lock do Chrome e derruba os dois. O
   coordenador é do ambiente, não do projeto — se não existir, seguimos. */
var COORD = path.join(process.env.USERPROFILE || process.env.HOME || "",
  ".claude", "lib", "browser-profile-coordinator.js");

function perfilOcupado(dir) {
  if (!fs.existsSync(COORD)) return false;
  try {
    execFileSync(process.execPath, [COORD, "check", dir], { stdio: "pipe" });
    return false;                        /* exit 0 = livre */
  } catch (e) {
    if (e.status === 2) return false;    /* lock velho, já limpo */
    return e.status === 1;               /* exit 1 = ocupado de verdade */
  }
}

function marcarUso(dir, ligar) {
  if (!fs.existsSync(COORD)) return;
  try {
    execFileSync(process.execPath,
      ligar ? [COORD, "acquire", dir, "--agent", "joompulse-conectar", "--ttl-min", "30"]
            : [COORD, "release", dir],
      { stdio: "ignore" });
  } catch (e) { /* coordenação é melhor-esforço */ }
}

/* A JoomPro não tem endpoint de "estou logado?" — o sinal é a página deixar de
   oferecer cadastro. Mesmo critério do extrair-sessao.js, para os dois
   concordarem sobre o que é estar logado. */
async function estaLogado(pagina) {
  var texto = await pagina.evaluate(function () { return document.body.innerText.slice(0, 4000); });
  return !/Cadastre-se|Cadastrar-se|Entrar\s*$/i.test(texto);
}

/* ── A SESSÃO EXISTE, MAS ELA VALE? ──

   O `--ver` responde se o ARQUIVO existe. Isso nunca foi a mesma pergunta, e
   a diferença custou tempo: em 20/08/2026 o ponto de retomada registrou "a
   sessão tem 9 dias e provavelmente caiu — quem descobre é a primeira
   coleta". Ou seja, a forma de saber era rodar uma busca inteira e ver se ela
   morria.

   Aqui a pergunta é feita direto, em uma requisição. O critério veio de medir
   os dois lados em 24/08/2026, contra a API real:

       sem cookie nenhum  ->  401  {"type":"auth.no_token_in_header"}
       com sessão válida  ->  404  {"type":"db.not_found"}

   O 404 é de propósito: o productId de 24 zeros não existe e nunca vai
   existir. Isso é o que torna o teste estável — ele não depende de nenhum
   produto continuar no catálogo, só de o servidor dizer SE reconhece quem
   pergunta. Qualquer resposta que não seja 401 significa que a sessão foi
   aceita. */
async function testarSessao() {
  if (!fs.existsSync(SAIDA)) {
    console.error("sem scripts/sessao.json — rode: node scripts/conectar-joompro.js");
    return 2;
  }
  var { request } = require("playwright-core");
  var ctx = await request.newContext({
    storageState: SAIDA,
    baseURL: Links.hostApi("joompro"),
    extraHTTPHeaders: { "accept-language": "pt-BR,pt;q=0.9" }
  });
  try {
    var r = await ctx.post("/main-api/products/prices", {
      data: {
        channelType: "sea",
        items: [],
        productId: "000000000000000000000000",
        requestId: "00000000-0000-4000-8000-000000000000"
      }
    });
    if (r.status() === 401) {
      console.error("a sessão CAIU · o servidor respondeu 401 (não reconhece quem pergunta).");
      console.error("Rode:  node scripts/conectar-joompro.js --login");
      return 2;
    }
    log("sessão VÁLIDA · o servidor respondeu " + r.status() + " (e não 401, que é a recusa).");
    log("a esteira pode rodar.");
    return 0;
  } catch (e) {
    /* Sem rede não se afirma nada: dizer "não deu para perguntar" é o mínimo
       que uma trava deve a quem confia nela. */
    console.error("não deu para perguntar ao servidor (" + String(e.message).slice(0, 80) + ").");
    console.error("Sem resposta, esta checagem não afirma que a sessão vale nem que caiu.");
    return 3;
  } finally {
    try { await ctx.dispose(); } catch (e) {}
  }
}

(async function () {
  var alvo = Perfil.resolver({ paraCriar: MODO_LOGIN });

  if (SO_TESTAR) {
    process.exit(await testarSessao());
  }

  if (SO_VER) {
    if (!alvo) { console.log(Perfil.comoResolver()); process.exit(1); }
    console.log("perfil:  " + alvo.caminho);
    console.log("origem:  " + alvo.origem);
    console.log("cookies: " + (alvo.logado ? "sim" : "não — ainda não logou aqui"));
    console.log("sessao:  " + (fs.existsSync(SAIDA) ? "scripts/sessao.json existe" : "sem scripts/sessao.json"));
    /* Dizer "existe" e deixar o leitor concluir "então funciona" é como uma
       trava verde que confere o lado errado: o arquivo pode estar lá, intacto,
       com a sessão vencida por dentro. */
    if (fs.existsSync(SAIDA)) {
      console.log("         (isto diz que o arquivo existe, não que a sessão vale —");
      console.log("          quem pergunta ao servidor é o --testar)");
    }
    return;
  }

  if (!alvo) {
    console.error(Perfil.comoResolver());
    process.exit(1);
  }

  if (perfilOcupado(alvo.caminho)) {
    console.error("⛔ o perfil " + alvo.caminho + " está aberto por outro processo.");
    console.error("   Feche-o (ou espere) e rode de novo — dois donos no mesmo perfil derrubam os dois.");
    process.exit(3);
  }

  log("perfil: " + alvo.caminho + "  (" + alvo.origem + ")");
  fs.mkdirSync(alvo.caminho, { recursive: true });
  marcarUso(alvo.caminho, true);

  var ctx = null;
  try {
    ctx = await chromium.launchPersistentContext(alvo.caminho, {
      executablePath: CHROME,
      headless: !MODO_LOGIN,          /* logar exige ver a tela */
      viewport: { width: 1280, height: 900 }
    });

    var pagina = ctx.pages()[0] || await ctx.newPage();
    await pagina.goto(Links.hostApi("joompro") + "/pt-br",
      { waitUntil: "domcontentloaded", timeout: 45000 });
    await pagina.waitForTimeout(3000);

    if (MODO_LOGIN) {
      if (await estaLogado(pagina)) {
        log("já está logado neste perfil — nada a fazer, pode rodar sem --login.");
      } else {
        console.log("");
        console.log("  ➜ Entre na sua conta JoomPro na janela que abriu.");
        console.log("    Assim que a sessão aparecer, gravo e fecho sozinho.");
        console.log("    (15 min de paciência; Ctrl+C cancela)");
        console.log("");

        var limite = Date.now() + 15 * 60000;
        var ok = false;
        while (Date.now() < limite) {
          await pagina.waitForTimeout(3000);
          try { if (await estaLogado(pagina)) { ok = true; break; } }
          catch (e) { /* navegando: tenta de novo */ }
        }
        if (!ok) {
          console.error("passou de 15 min sem login. Rode de novo quando puder.");
          process.exit(2);
        }
        log("login detectado.");
      }
    } else if (!(await estaLogado(pagina))) {
      console.error("ESTE PERFIL NÃO ESTÁ LOGADO na JoomPro.");
      console.error("Rode:  node scripts/conectar-joompro.js --login");
      process.exit(2);
    }

    await ctx.storageState({ path: SAIDA });
    var st = JSON.parse(fs.readFileSync(SAIDA, "utf8"));
    var doJoom = st.cookies.filter(function (c) { return /joom/.test(c.domain); });

    if (!doJoom.length) {
      console.error("gravei o arquivo, mas sem NENHUM cookie da Joom — a sessão não veio junto.");
      process.exit(2);
    }

    log("sessão gravada · " + st.cookies.length + " cookies (" + doJoom.length + " da Joom)");
    log("arquivo: scripts/sessao.json  (fora do git, nunca servido por HTTP)");
    log("a esteira já pode rodar: node scripts/esteira.js");
  } finally {
    try { if (ctx) await ctx.close(); } catch (e) { /* já fechado */ }
    marcarUso(alvo.caminho, false);
  }
})().catch(function (e) {
  console.error("ERRO: " + e.message);
  process.exit(1);
});
