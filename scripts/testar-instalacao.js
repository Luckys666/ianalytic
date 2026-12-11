/* ============================================================
   testar-instalacao.js — TRAVA: a recepção tem que funcionar na máquina dos
   outros, não só na de quem escreveu

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   Dois defeitos achados na revisão de 16/08/2026, os dois no caminho principal
   (`npm install` → postinstall → instalar sozinho) e os dois invisíveis para
   quem já tem o ambiente montado:

   1. `rodar()` ligava `shell` no Windows, e com shell o Node junta os
      argumentos numa linha de cmd.exe SEM aspas. O Node do instalador oficial
      mora em `C:\Program Files\nodejs\node.exe`, então o comando quebrava no
      primeiro espaço e o download do Chromium NUNCA acontecia no Windows.
      Medido: com shell, status 1 e "'C:\Program' não é reconhecido"; sem
      shell, a mesma chamada, status 0.

   2. `JOOM_SEM_AUTOINSTALL` aceitava só o literal `"1"`. Quem escrevesse
      `=true` — a grafia que o resto do projeto honra — tinha a saída de
      emergência ignorada e baixava 150 MB assim mesmo.

   O primeiro caso usa uma pasta com espaço no nome DE PROPÓSITO: o runner do
   GitHub tem o Node em caminho sem espaço, então um teste que dependesse do
   `process.execPath` passaria verde no CI com o bug de volta.

       node scripts/testar-instalacao.js
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var Instalar = require("../nucleo/instalar.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* --------------------------------------- 1. espaço no caminho não parte nada */
console.log("\nespaço no caminho — o que quebrava o download do Chromium");

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-instalacao-"));
try {
  /* O espaço no nome é o teste. Sem ele, isto passaria mesmo com shell ligado. */
  var pasta = path.join(tmp, "pasta com espaco");
  fs.mkdirSync(pasta, { recursive: true });
  var script = path.join(pasta, "diz-ok.js");
  fs.writeFileSync(script, "process.stdout.write('ok');\n", "utf8");

  var r = Instalar.rodar(process.execPath, [script], { silencioso: true });
  conferir("rodar(node, script em pasta com espaço) → sucesso", r.ok, true);
  conferir("e a saída chega inteira", String(r.saida || "").trim(), "ok");

  /* O erro tem que continuar sendo erro: um script que sai 1 não pode virar ok. */
  var quebrado = path.join(pasta, "sai-um.js");
  fs.writeFileSync(quebrado, "process.exit(1);\n", "utf8");
  conferir("script que falha continua falhando",
    Instalar.rodar(process.execPath, [quebrado], { silencioso: true }).ok, false);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

/* ------------------------------------------- 2. a saída de emergência liga */
console.log("\nJOOM_SEM_AUTOINSTALL — a saída de emergência entende o que se escreve");

var original = process.env.JOOM_SEM_AUTOINSTALL;
function comEnv(valor) {
  if (valor === undefined) delete process.env.JOOM_SEM_AUTOINSTALL;
  else process.env.JOOM_SEM_AUTOINSTALL = valor;
  return Instalar.autoinstalacaoLigada();
}

try {
  conferir("sem a variável → autoinstalação ligada", comEnv(undefined), true);
  conferir("vazia → ligada", comEnv(""), true);

  /* Desligam: qualquer grafia afirmativa. A "1" era a única que funcionava. */
  ["1", "true", "TRUE", "sim", "on", "yes"].forEach(function (v) {
    conferir("=" + v + " → desligada", comEnv(v), false);
  });

  /* Não desligam: a negativa explícita. `=0` querendo dizer "sem autoinstall"
     seria a pior surpresa possível — é a regra que o nucleo/regras.js já
     estabeleceu para as outras chaves. */
  ["0", "false", "nao", "não", "off"].forEach(function (v) {
    conferir("=" + v + " → continua ligada", comEnv(v), true);
  });
} finally {
  if (original === undefined) delete process.env.JOOM_SEM_AUTOINSTALL;
  else process.env.JOOM_SEM_AUTOINSTALL = original;
}

/* --------------------------------- 3. o atalho de duplo clique aponta certo */
console.log("\natalho de duplo clique — o caminho de quem não abre um terminal");

var RAIZ_PROJ = path.join(__dirname, "..");

function texto(rel) {
  try { return fs.readFileSync(path.join(RAIZ_PROJ, rel), "utf8"); } catch (e) { return null; }
}

var cmd = texto("IAnalytic.cmd");
var command = texto("IAnalytic.command");

conferir("abrir-painel.js existe", fs.existsSync(path.join(RAIZ_PROJ, "abrir-painel.js")), true);
conferir("IAnalytic.cmd existe", cmd !== null, true);
conferir("IAnalytic.command existe", command !== null, true);

/* Os dois atalhos não repetem lógica nenhuma: chamam o mesmo script. Se ele
   for renomeado, isto reprova ANTES de o duplo clique virar uma janela preta
   que abre e fecha — que é como esse erro chega a quem baixou. */
conferir(".cmd chama o abrir-painel.js", /node\s+abrir-painel\.js/.test(cmd || ""), true);
conferir(".command chama o abrir-painel.js", /node\s+abrir-painel\.js/.test(command || ""), true);

/* Sem shebang, o Mac não sabe com o que executar o .command. */
conferir(".command começa com shebang", /^#!/.test(command || ""), true);

/* ---- O "PRÓXIMO PASSO" QUE O INSTALADOR IMPRIME ----

   É a primeira instrução que alguém recebe deste projeto, e ela é lida por
   quem ainda não sabe nada para desconfiar dela. Medido num clone limpo do
   GitHub em 03/09/2026, ela estava errada nas DUAS pontas:

     · sem sessão da JoomPro, mandava `node instalar.js` — o comando que a
       pessoa acabou de rodar. Rodar de novo repete a mesma mensagem: um laço
       fechado no primeiro minuto de uso;
     · com sessão, mandava `node server.js`, que sobe o painel SEM o vigia. Os
       botões gravam o pedido e ninguém o executa. Foi o que custou a sessão de
       28/08/2026, e ali quem tropeçou foi um agente com o projeto inteiro à
       disposição para consultar.

   A trava CHAMA a decisão nos dois estados, em vez de procurar a frase no
   texto do arquivo. A primeira versão fazia por regex e passou verde com a
   instrução errada de volta: um comentário no meio empurrou a frase para fora
   da janela que a expressão olhava. Comportamento se testa executando. */
var semSessao = Instalar.proximoPasso(false);
var comSessao = Instalar.proximoPasso(true);

conferir("sem sessão, o próximo passo NÃO é rodar o instalador de novo",
  /instalar\.js/.test(semSessao), false);
conferir("sem sessão, o próximo passo é o login da JoomPro",
  /conectar-joompro\.js --login/.test(semSessao), true);

conferir("com sessão, o próximo passo NÃO é o server.js (ele não sobe o vigia)",
  /server\.js/.test(comSessao), false);
conferir("com sessão, o próximo passo é o abrir-painel.js",
  /abrir-painel\.js/.test(comSessao), true);

/* Fim de linha aqui não é cosmético: CR no fim do shebang vira "bad
   interpreter" no Mac, e um bloco `if (` de várias linhas só com LF pode ser
   cortado pelo cmd.exe. Quem garante os dois é o .gitattributes, porque o
   arquivo que a pessoa recebe nasce do checkout, não do nosso disco. */
var attrs = texto(".gitattributes") || "";
conferir(".gitattributes fixa CRLF no .cmd", /\*\.cmd\s+text\s+eol=crlf/.test(attrs), true);
conferir(".gitattributes fixa LF no .command", /\*\.command\s+text\s+eol=lf/.test(attrs), true);

/* Um atalho que não entra no .zip não serve para nada, e o `check-attr` é a
   mesma fonte que o `git archive` consulta para montar a release. */
try {
  var saidaAttr = require("child_process").execFileSync("git",
    ["check-attr", "export-ignore", "--", "IAnalytic.cmd", "IAnalytic.command", "abrir-painel.js"],
    { cwd: RAIZ_PROJ, encoding: "utf8" });
  conferir("nenhum dos três está em export-ignore", /export-ignore: set/.test(saidaAttr), false);
} catch (e) {
  console.log("  --   git não respondeu aqui; o export-ignore dos atalhos não foi conferido");
}

/* ── NENHUM BECO PARA QUEM NÃO TEM O MCP DO PLAYWRIGHT ──

   Os `extrair-sessao*.js` leem o perfil em %LOCALAPPDATA%\ms-playwright-mcp.
   Quem nunca rodou aquele MCP não tem essa pasta — e uma mensagem que manda
   rodá-los é um beco: o comando não falha por configuração, falha por procurar
   algo que naquela máquina jamais existiu.

   Isto já aconteceu DUAS vezes, e a segunda esperou dois meses e meio para
   aparecer:
     · 11/08/2026 — a JoomPro. Uma busca inteira parou com o Chrome logado na
       aba do lado. Nasceu daí o conectar-joompro.js.
     · 26/08/2026 — a JoomPulse, no mesmo formato. O painel dizia "Joom Pulse
       ligado", a busca por foto morreu no primeiro passo, e o conserto de
       agosto nunca tinha chegado a este lado. Nasceu daí o
       conectar-joompulse.js.

   Uma trava vale mais que os dois consertos: ela é o que impede a terceira.
   Os conectores usam o perfil do PROJETO (_browser_profile/), que funciona em
   qualquer máquina — é para eles que toda mensagem deve apontar. */
var CONECTORES = { joompro: "conectar-joompro.js", joompulse: "conectar-joompulse.js" };

Object.keys(CONECTORES).forEach(function (qual) {
  conferir("existe o conector de perfil do projeto para a " + qual,
    fs.existsSync(path.join(RAIZ_PROJ, "scripts", CONECTORES[qual])), true);
});

/* Onde procurar: tudo que fala com quem usa. Os próprios extrair-sessao*.js
   ficam de fora — eles podem continuar existindo para quem tem o MCP; o que
   não pode é a tela ou a esteira MANDAREM rodá-los. */
var FALAM_COM_QUEM_USA = ["app.js", "server.js"].concat(
  fs.readdirSync(path.join(RAIZ_PROJ, "scripts"))
    .filter(function (n) { return /\.js$/.test(n) && !/^extrair-sessao/.test(n); })
    .map(function (n) { return "scripts/" + n; }));

var becos = [];
FALAM_COM_QUEM_USA.forEach(function (rel) {
  var src;
  try { src = fs.readFileSync(path.join(RAIZ_PROJ, rel), "utf8"); } catch (e) { return; }
  /* DENTRO DE COMENTÁRIO NÃO CONTA, e essa distinção é o que torna a trava
     usável: os cabeçalhos deste projeto contam o que deu errado, e proibir
     CITAR o comando antigo apagaria justamente a memória que impede o defeito
     de voltar. O que se persegue aqui é a linha que EXECUTA ou IMPRIME o
     comando para alguém seguir. */
  var dentroDeComentario = false;
  src.split("\n").forEach(function (linha, i) {
    var abre = linha.lastIndexOf("/" + "*");
    var fecha = linha.lastIndexOf("*" + "/");
    var eraComentario = dentroDeComentario;
    if (abre > fecha) dentroDeComentario = true;
    else if (fecha > abre) dentroDeComentario = false;
    if (eraComentario || dentroDeComentario) return;
    if (/^\s*\/\//.test(linha)) return;
    if (!/node\s+scripts\/extrair-sessao/.test(linha)) return;
    becos.push(rel + ":" + (i + 1));
  });
});
conferir("ninguém manda rodar um extrair-sessao (perfil do MCP)", becos.join(" ") || "nenhum", "nenhum");

/* ── O REFRESH MAIS NOVO PRIMEIRO ──

   A JoomPulse rotaciona refresh tokens: renovar invalida o anterior. O
   mercado-joompulse.js guardava um cache próprio e usava o refresh DELE
   sempre — `(cache && cache.refreshToken) || cofre.refreshToken` —, sem
   comparar idade com nada, embora o cabeçalho prometesse "o mais novo
   disponível".

   Em 26/08/2026 o cache tinha um refresh de 17 dias, morto pela rotação, e o
   cofre tinha um de minutos antes. O script tentava o morto, levava HTTP 400,
   e mandava "abra o Claude Code e use o MCP uma vez" — que era o que o Lucas
   acabara de fazer. A instrução era um beco: seguir o conselho não mudava
   nada, porque o token novo nunca era tentado.

   Entra aqui, e não num teste de rede, porque é a mesma família das outras
   travas deste arquivo: instrução que não resolve na máquina de quem lê. */
var Pulse = require(path.join(RAIZ_PROJ, "scripts", "mercado-joompulse.js"));
conferir("sem sessão não importa login de outro programa",
  Pulse.escolherFonte({ temSessao: false }), "sessao");

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("A recepção do projeto está quebrada para quem chega — é o caminho do primeiro minuto.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · a recepção funciona fora da máquina de quem escreveu.");
