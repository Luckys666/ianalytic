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

/* A rota que a busca por imagem usa de verdade (scripts/busca-imagem.js).
   Testar com ELA, e não com a home, é o que faz o "vale" desta checagem
   significar "a busca por foto vai funcionar". */
var ROTA_TESTE = "/dashboard/backend/search/byImage";

/* embeddingId de 24 zeros: não existe e nunca vai existir. É o que torna o
   teste estável — ele não depende de nenhuma foto continuar indexada, só de o
   servidor dizer SE reconhece quem pergunta. */
var CORPO_TESTE = { embeddingId: "000000000000000000000000", source: "pulse" };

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

/* ── ESTÁ LOGADO? PERGUNTE A QUEM SABE ──

   Para a JoomPro o sinal é a página deixar de oferecer cadastro — texto, e
   texto muda de idioma e de campanha. Aqui dá para fazer melhor: a JoomPulse
   responde a própria pergunta.

   Medido em 26/08/2026, contra a API real:

       sem cookie nenhum  ->  401  {"type":"auth.no_token_in_header"}
       com sessão válida  ->  qualquer outra coisa (o embeddingId é inválido,
                              então o servidor reclama DELE — o que só acontece
                              depois de aceitar quem perguntou)

   O fetch sai de dentro da página para usar os cookies do próprio navegador,
   que é o que estamos tentando descobrir se prestam. */
async function estaLogado(pagina) {
  try {
    var status = await pagina.evaluate(async function (args) {
      var r = await fetch(args.rota, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(args.corpo)
      });
      return r.status;
    }, { rota: ROTA_TESTE, corpo: CORPO_TESTE });
    return status !== 401;
  } catch (e) {
    /* página navegando, rede caindo: não afirmar que está logado é o seguro —
       o pior desfecho aqui é pedir um login que não era preciso. */
    return false;
  }
}

/* ── A SESSÃO EXISTE, MAS ELA VALE? ──
   O `--ver` responde se o ARQUIVO existe, que nunca foi a mesma pergunta. Esta
   pergunta é feita ao servidor, com o mesmo critério de cima. */
async function testarSessao() {
  if (!fs.existsSync(SAIDA)) {
    console.error("sem scripts/sessao-pulse.json — rode: node scripts/conectar-joompulse.js --login");
    return 2;
  }
  var { request } = require("playwright-core");
  var ctx = await request.newContext({
    storageState: SAIDA,
    baseURL: Links.hostApi("joompulse"),
    extraHTTPHeaders: { "accept-language": "pt-BR,pt;q=0.9" }
  });
  try {
    var r = await ctx.post(ROTA_TESTE, { data: CORPO_TESTE });
    if (r.status() === 401) {
      console.error("a sessão CAIU · o servidor respondeu 401 (não reconhece quem pergunta).");
      console.error("Rode:  node scripts/conectar-joompulse.js --login");
      return 2;
    }
    log("sessão VÁLIDA · o servidor respondeu " + r.status() + " (e não 401, que é a recusa).");
    log("a busca por foto pode rodar.");

    /* A MESMA SESSÃO RESPONDE POR DUAS COISAS desde 27/08/2026: o índice visual
       (byImage, acima) e o cubo do dashboard, que passou a ser a porta preferida
       do mercado-joompulse.js. Uma pode valer e a outra não — plano da conta,
       permissão, escopo. Afirmar sobre as duas tendo conferido uma é a trava
       verde que confere o lado errado, e este projeto já pagou por ela. */
    try {
      var c = await require("../nucleo/pulse-cubo.js")
        .consultar({ dimensions: ["MlbCategoriesMonthly.date"] });
      log("o cubo também responde · " + c.totalRows + " linha(s) na consulta de prova.");
    } catch (e2) {
      console.error("o byImage vale, mas o CUBO recusou: " + e2.message);
      console.error("A busca por FOTO funciona; a de palavra-chave não.");
      return 2;
    }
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
          console.error("passou de 15 min sem login. Rode de novo quando puder.");
          process.exit(2);
        }
        log("login detectado.");
      }
    } else if (!(await estaLogado(pagina))) {
      console.error("ESTE PERFIL NÃO ESTÁ LOGADO na JoomPulse.");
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
    log("a busca por foto já pode rodar: node scripts/modo-foto.js");
  } finally {
    try { if (ctx) await ctx.close(); } catch (e) { /* já fechado */ }
    marcarUso(alvo.caminho, false);
  }
})().catch(function (e) {
  console.error("ERRO: " + e.message);
  process.exit(1);
});
