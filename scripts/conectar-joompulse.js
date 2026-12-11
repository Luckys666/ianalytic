/* ============================================================
   conectar-joompulse.js — a sessão da JoomPulse, do login ao sessao-pulse.json

       node scripts/conectar-joompulse.js --login   abre o navegador p/ logar
       node scripts/conectar-joompulse.js           extrai a sessão do perfil
       node scripts/conectar-joompulse.js --ver     só diz o que existe hoje
       node scripts/conectar-joompulse.js --testar  pergunta ao servidor se vale

   POR QUE ESTE SCRIPT
   Irmão do conectar-joompro.js, e existe pelo MESMO motivo — dois meses depois,
   no mesmo lugar. O extrair-sessao-pulse.js só sabe ler o perfil do MCP do
   Playwright (%LOCALAPPDATA%\ms-playwright-mcp). Quem nunca rodou aquele MCP
   não tem essa pasta, e a busca por foto morre no primeiro passo mandando rodar
   um comando que naquela máquina não tem como funcionar.

   Em 26/08/2026 foi exatamente assim: o painel dizia "Joom Pulse — ligado", o
   Lucas mandou uma busca por foto, e ela parou em "sem scripts/sessao-pulse.json
   — rode: node scripts/extrair-sessao-pulse.js". A pasta do MCP não existia na
   máquina dele. O conserto da JoomPro tinha sido feito em 11/08; a JoomPulse
   ficou para trás, e o defeito esperou um clique para aparecer.

   Agora o perfil é do PROJETO (_browser_profile/, ver nucleo/perfil.js): não
   depende de MCP nenhum, e como ele nunca fica aberto, o banco de cookies é
   legível sempre — diferente do perfil pessoal do Chrome, que fica com lock
   exclusivo enquanto o navegador está no ar.

   É O MESMO PERFIL DA JOOMPRO, de propósito: são duas contas Joom na mesma
   janela, e quem loga uma vez em cada não loga de novo. Duas pastas seriam dois
   logins para manter, e o dobro de chances de uma cair sem ninguém notar.

   O LOGIN É SEU. Este script abre o navegador na JoomPulse e espera; quem
   digita e-mail e senha é você, na janela. Nada de credencial passa por aqui.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var { execFileSync } = require("child_process");
var { chromium } = require("playwright-core");

var RAIZ = path.join(__dirname, "..");
var Perfil = require("../nucleo/perfil.js");
var Links = require("../nucleo/links.js");
var CHROME = require("../nucleo/browser.js").exigirCaminho();

var SAIDA = path.join(__dirname, "sessao-pulse.json");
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

/* Usa a mesma sonda e o mesmo critério do cartão de Conexões. */
async function estaLogado(pagina) {
  return require("../nucleo/sessao-medida.js").estaLogado(pagina, "joompulse");
}

/* ── A SESSÃO EXISTE, MAS ELA VALE? ──
   O `--ver` responde se o ARQUIVO existe, que nunca foi a mesma pergunta. Esta
   pergunta é feita ao servidor, com o mesmo critério de cima. */
/* A primeira pergunta mora em nucleo/sessao-medida.js desde 01/10/2026: o
   cartão de Conexões do painel faz a MESMA, e um não pode dizer "caiu"
   enquanto o outro diz "válida". */
async function testarSessao() {
  var Medida = require("../nucleo/sessao-medida.js");
  /* o arquivo que a medida usa — o mesmo do cartão de Conexões */
  if (!fs.existsSync(Medida.arquivoDa("joompulse"))) {
    console.error("sem scripts/sessao-pulse.json — rode: node scripts/conectar-joompulse.js --login");
    return 2;
  }
  var r = await Medida.medirAgora("joompulse");
  if (r.estado === "recusada") {
    console.error("login não confirmado · " + r.motivo + ".");
    console.error("Rode:  node scripts/conectar-joompulse.js --login");
    return 2;
  }
  if (r.estado !== "aceita") {
    /* Sem rede não se afirma nada: dizer "não deu para perguntar" é o mínimo
       que uma trava deve a quem confia nela. */
    console.error("não foi possível confirmar o login (" + String(r.motivo || "").slice(0, 80) + ").");
    console.error("Esta checagem não confirmou se a conta está conectada.");
  console.error("Tente novamente em instantes: node scripts/conectar-joompulse.js --testar");
    return 3;
  }
  log("sessão VÁLIDA · " + r.motivo + ".");
  log("login confirmado; a permissão de cada recurso é verificada quando ele é usado.");
  /* A conta pode estar autenticada sem acesso ao cubo. Confere esse recurso
     separadamente, sem deduzir acesso à consulta de mercado a partir do login. */
  try {
    var c = await require("../nucleo/pulse-cubo.js")
      .consultar({ dimensions: ["MlbCategoriesMonthly.date"] });
    log("o cubo também responde · " + c.totalRows + " linha(s) na consulta de prova.");
  } catch (e2) {
    console.error("O login foi confirmado, mas não foi possível consultar os dados de mercado.");
    console.error("Confira seu acesso à busca por palavra-chave no serviço. Depois rode: node scripts/conectar-joompulse.js --testar");
    return 2;
  }
  return 0;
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
    console.log("sessao:  " + (fs.existsSync(SAIDA)
      ? "scripts/sessao-pulse.json existe" : "sem scripts/sessao-pulse.json"));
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
    await pagina.goto(Links.hostApi("joompulse") + "/dashboard",
      { waitUntil: "domcontentloaded", timeout: 45000 });
    await pagina.waitForTimeout(3000);

    if (MODO_LOGIN) {
      if (await estaLogado(pagina)) {
        log("já está logado neste perfil — nada a fazer, pode rodar sem --login.");
      } else {
        console.log("");
        console.log("  ➜ Entre na sua conta JoomPulse na janela que abriu.");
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
          console.error("Não foi possível confirmar o login em 15 min. Abra a janela de novo e entre na sua conta.");
          process.exit(2);
        }
        log("login detectado.");
      }
    } else if (!(await estaLogado(pagina))) {
      console.error("Não foi possível confirmar o login na JoomPulse.");
      console.error("Rode:  node scripts/conectar-joompulse.js --login");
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
    log("arquivo: scripts/sessao-pulse.json  (fora do git, nunca servido por HTTP)");
    log("login salvo; o acesso à busca por foto será verificado ao pesquisar.");
  } finally {
    try { if (ctx) await ctx.close(); } catch (e) { /* já fechado */ }
    marcarUso(alvo.caminho, false);
  }
})().catch(function (e) {
  console.error("ERRO: " + e.message);
  process.exit(1);
});
