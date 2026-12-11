/* ============================================================
   testar-visao.js — TRAVA: a visão falha do jeito certo

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   O refino de visão é o que separa margem real de margem falsa — sem ele, um
   ear cuff de zircônia responde por uma argola de prata 925. Mas ele depende de
   um CLI externo que não é dependência declarada, e a revisão de 16/08/2026
   mostrou que TODA forma de falhar produzia o mesmo resultado silencioso:
   string vazia, indistinguível de "o modelo olhou e não achou nada".

   O que se exige aqui não é que a visão funcione (ela precisa do CLI e de
   rede), e sim que ela FALHE dizendo o que aconteceu, sem derrubar quem a
   chamou e sem deixar comando nenhum de fora escapar para um shell.

       node scripts/testar-visao.js
   ============================================================ */

var path = require("path");

/* Um comando que não existe em máquina nenhuma: é a máquina sem o CLI, que é o
   estado normal de quem baixa o projeto. */
process.env.JOOM_VISAO_CMD = "joom-cli-que-nao-existe-1a2b3c";
/* O prazo aqui só existe para a trava não pendurar se o comando, por acaso,
   não terminar. Ele era de 4 s e reprovava com a máquina carregada: no
   Windows quem diz "comando não existe" é o cmd.exe, que sob carga leva mais
   que isso para subir, e a falha virava ESTOURO — reprovando "nenhum estouro"
   e "repetiu antes de desistir" sem nada ter mudado na visão. 30 s não
   afrouxa o que os casos provam: um comando ausente continua tendo de falhar
   como FALHA (não como estouro), contada, repetida e avisada. O caso do
   prazo de verdade tem o seu próprio, de 2 s, num processo à parte. */
process.env.JOOM_VISAO_TIMEOUT_MS = "30000";
/* Um teto baixo e diferente do padrão: prova que a variável manda, e deixa o
   caso do paralelismo caber em poucas chamadas. */
process.env.JOOM_VISAO_MAX_SIMULTANEAS = "3";

var Visao = require("../nucleo/visao.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

console.log("\nnome de modelo — é identificador, não pedaço de comando");

/* O modelo vem de config/regras.json, que a documentação chama de zona livre do
   cliente, e ia direto para uma linha de shell. */
var VALIDOS = ["claude-fable-5", "claude-opus-5", "sonnet", "gpt-4o-mini", "modelo.v1:2"];
var INVALIDOS = [
  "claude opus",                      /* espaço: quebrava a chamada */
  "opus & echo oi",                   /* executava o segundo comando */
  "opus; rm -rf dados",
  "opus | tee /tmp/x",
  "$(whoami)",
  "`whoami`",
  "opus\nrm -rf dados",
  "-flag-solta",
  "", null, undefined, 42
];

VALIDOS.forEach(function (m) {
  conferir("aceita " + JSON.stringify(m), Visao.modeloAceito(m), true);
});
INVALIDOS.forEach(function (m) {
  conferir("recusa " + JSON.stringify(m), Visao.modeloAceito(m), false);
});

/* ------------------------------------------------------------- assíncrono */
(async function () {
  console.log("\nmodelo recusado — devolve vazio sem executar nada");

  var t0 = Date.now();
  var r = await Visao.runClaude("prompt qualquer", "opus & echo oi");
  conferir("devolve string vazia", r, "");
  conferir("e nem tenta rodar (responde na hora)", Date.now() - t0 < 1500, true);

  console.log("\nCLI ausente — falha contada, e o processo continua de pé");

  var antes = Visao.falhas();
  var r2 = await Visao.runClaude("prompt qualquer", "claude-fable-5");
  conferir("devolve string vazia", r2, "");
  conferir("e conta como FALHA, não como resposta vazia", Visao.falhas() > antes, true);
  /* O ponto principal: chegar até aqui. Antes, o EPIPE do stdin era um evento
     'error' sem ouvinte — exceção não capturada, que num conferir-ficha.js
     rodando em background com stdio ignorado morria sem imprimir nada. */
  conferir("o processo que chamou continua vivo", true, true);

  console.log("\nchamadas em sequência — o contador não se perde");

  await Visao.runClaude("outro", "claude-fable-5");
  conferir("duas falhas contadas", Visao.falhas() >= antes + 2, true);
  conferir("e nenhum estouro de prazo (falhou antes disso)", Visao.estouros(), 0);

  /* ---- o teto de chamadas simultâneas ----
     O projeto dispara a visão de dois lugares que não se conhecem: o
     conferir-candidatos.js roda 6 produtos em paralelo e, dentro de cada um,
     todos os lotes de candidatos de uma vez — 42 chamadas ao mesmo tempo numa
     busca comum. Medido em 02/09/2026, a vazão do CLI para de crescer perto de
     8: de 8 para 16 simultâneas ela sobe 8% e a latência DOBRA, empurrando
     cada chamada para o prazo de 5 min. O que estoura o prazo é trabalho
     jogado fora, não trabalho adiantado.

     Aqui o teto é 3 (a variável foi posta no topo do arquivo) e disparamos 12
     de uma vez: no máximo 3 podem ter rodado juntas. Sem o teto, o pico seria
     12 — foi o que este caso mostrou antes de ele existir. */
  console.log("\nteto de chamadas simultâneas — ninguém dispara mais que o combinado");

  conferir("o teto veio da variável de ambiente", Visao.MAX_SIMULTANEAS, 3);
  await Promise.all(Array.from({ length: 12 }, function () {
    return Visao.runClaude("em paralelo", "claude-fable-5");
  }));
  conferir("12 pedidas, no máximo " + Visao.MAX_SIMULTANEAS + " juntas",
    Visao.picoSimultaneas() <= Visao.MAX_SIMULTANEAS, true);
  conferir("e o teto foi realmente usado (não ficou tudo em fila)",
    Visao.picoSimultaneas() >= 2, true);

  console.log("\ntimeout — número inválido não pode disparar na hora");

  /* `Number("abc" || 120000)` dava NaN, e setTimeout com NaN dispara
     imediatamente: a visão inteira estourando o prazo antes de começar. Como o
     valor é lido no require, isto roda num processo à parte. */
  var cp = require("child_process");
  var mod = path.join(__dirname, "..", "nucleo", "visao.js").replace(/\\/g, "\\\\");
  var saida = cp.spawnSync(process.execPath,
    ["-e", "process.stdout.write(String(require('" + mod + "').TIMEOUT_MS))"],
    { encoding: "utf8", env: Object.assign({}, process.env, { JOOM_VISAO_TIMEOUT_MS: "abc" }) });
  conferir("timeout \"abc\" → volta ao padrão", String(saida.stdout || "").trim(), "300000");

  saida = cp.spawnSync(process.execPath,
    ["-e", "process.stdout.write(String(require('" + mod + "').TIMEOUT_MS))"],
    { encoding: "utf8", env: Object.assign({}, process.env, { JOOM_VISAO_TIMEOUT_MS: "-1" }) });
  conferir("timeout negativo → volta ao padrão", String(saida.stdout || "").trim(), "300000");

  /* ---------------------------------------------------------------------
     O CLI ESTÁ INSTALADO E MESMO ASSIM NÃO RODA

     Achado em 24/08/2026. A chamada usa `shell: true` no Windows, então quem
     procura o programa é o cmd.exe, na ordem do PATHEXT: `.COM`, `.EXE`,
     `.BAT`, `.CMD`. O `.EXE` vem antes do `.CMD` — e o shim que o npm instala
     para um CLI Node é justamente o `.cmd`.

     Na máquina de desenvolvimento havia um `claude.exe` de 308 bytes que
     começava com `#!/bin/sh`: cópia do shim POSIX com a extensão errada. O
     cmd.exe o encontrava primeiro, tentava carregá-lo como binário e o Windows
     recusava. TODA chamada da visão saía com código 1, e o painel dizia
     "0 aprovados" — que se lê como "nenhum candidato serve". O refino constava
     como decisão de custo quando estava, na verdade, quebrado.
     --------------------------------------------------------------------- */
  console.log("\nescolha do executável — extensão certa não basta");

  var fs = require("fs");
  var os = require("os");
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-visao-"));

  /* o impostor: conteúdo de script, extensão de executável */
  var impostor = path.join(tmp, "faux-cli.exe");
  fs.writeFileSync(impostor, "#!/bin/sh\necho oi\n", "utf8");
  conferir("um .exe que começa com #! não é executável do Windows",
    Visao.pareceExecutavelDoWindows(impostor), false);

  /* um PE de verdade começa com as duas letras MZ */
  var pe = path.join(tmp, "faux-real.exe");
  fs.writeFileSync(pe, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(64)]));
  conferir("um arquivo que começa com MZ é aceito",
    Visao.pareceExecutavelDoWindows(pe), true);

  /* arquivo que não existe não pode explodir a checagem */
  conferir("arquivo inexistente devolve false, sem lançar",
    Visao.pareceExecutavelDoWindows(path.join(tmp, "nao-existe.exe")), false);

  if (process.platform === "win32") {
    /* o .cmd bom, ao lado do .exe impostor, no mesmo diretório */
    fs.writeFileSync(path.join(tmp, "faux-cli.cmd"), "@echo oi\r\n", "utf8");
    var salvo = process.env.PATH;
    process.env.PATH = tmp + ";" + salvo;

    var r = Visao.resolverComando("faux-cli");
    conferir("pula o .exe impostor e escolhe o .cmd", path.extname(r.cmd), ".cmd");
    conferir("e guarda QUAL arquivo descartou, para a mensagem poder citá-lo",
      r.descartado, impostor);

    /* sem nenhum candidato válido, devolve o nome cru: o spawn falha como
       sempre falhou, que é o caso de quem não tem o CLI instalado */
    var r2 = Visao.resolverComando("nao-existe-em-maquina-nenhuma-9z8y7x");
    conferir("comando ausente volta como veio", r2.cmd, "nao-existe-em-maquina-nenhuma-9z8y7x");

    /* quem passa caminho ou extensão está escolhendo — não se mexe */
    conferir("caminho explícito é respeitado", Visao.resolverComando(impostor).cmd, impostor);

    process.env.PATH = salvo;

    console.log("\ncaminho com espaço — o cmd.exe quebra no primeiro branco");
    var comEspaco = path.join("C:", "Program Files", "cli.cmd");
    conferir("caminho com espaço sai aspado",
      Visao.comoArgumento(comEspaco), String.fromCharCode(34) + comEspaco + String.fromCharCode(34));
    conferir("nome cru continua sem aspas", Visao.comoArgumento("claude"), "claude");
  } else {
    console.log("  (a escolha do executável é do Windows — os 3 casos acima cobrem o comum)");
  }

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}

  /* ---------------------------------------------------------------------
     A CHAMADA QUE MORRE SEM DIZER NADA

     Medido em 24/08/2026 sob paralelismo: código 1, stdout vazio, stderr
     vazio. Cada uma dessas leva um LOTE INTEIRO de candidatos junto, e o log
     diz "de 13" como se todos tivessem sido julgados. Em série, dez chamadas
     seguidas passaram dez vezes — é contenção, não defeito de chamada, e
     contenção se resolve tentando de novo.
     --------------------------------------------------------------------- */
  console.log("\nfalha de execução — tenta de novo antes de desistir");

  conferir("o padrão é mais de uma tentativa", Visao.TENTATIVAS >= 2, true);

  var repetidasAntes = Visao.repetidas();
  await Visao.runClaude("prompt qualquer", "claude-fable-5");   /* CLI inexistente */
  conferir("uma falha de execução foi repetida", Visao.repetidas() > repetidasAntes, true);
  conferir("e o número de repetições bate com as tentativas configuradas",
    Visao.repetidas() - repetidasAntes, Visao.TENTATIVAS - 1);

  /* Repetir não pode virar avisar duas vezes: o aviso sai UMA vez por chamada,
     e só depois de todas as tentativas terem falhado. */
  var falhasAntes = Visao.falhas();
  await Visao.runClaude("outro", "claude-fable-5");
  conferir("e conta UMA falha por chamada, não uma por tentativa",
    Visao.falhas() - falhasAntes, 1);

  /* Modelo recusado não chega a executar: repetir seria repetir nada. */
  var repAntes2 = Visao.repetidas();
  await Visao.runClaude("x", "opus & echo oi");
  conferir("modelo recusado não gera repetição", Visao.repetidas(), repAntes2);

  /* ---------------------------------------------------------------------
     O PRAZO QUE ESTOUROU E NÃO DISSE NADA

     Achado em 24/08/2026, numa rodada de 59 produtos: 15 fichas seguidas
     falharam com "ficha vazia ou ilegível" e a execução fechou em 121,9 s —
     o prazo de 120 s, cravado. O estouro só incrementava um contador que
     ninguém lia, então a chamada voltava vazia e quem chamou escreveu a MESMA
     frase que usa para "o modelo olhou e não achou nada". Duas causas opostas
     com uma frase só: quem lê conclui que a foto é ruim e vai mexer na foto.

     Um estouro que devolve PARCIAL pode ficar quieto (quem chama tenta
     parsear). Um que devolve VAZIO tem que dizer o que houve.
     --------------------------------------------------------------------- */
  console.log("\nprazo estourado sem devolver nada — precisa aparecer");

  var os2 = require("os");
  var dirLento = fs.mkdtempSync(path.join(os2.tmpdir(), "joom-lento-"));
  var lento, ehWin = process.platform === "win32";
  if (ehWin) {
    /* um .cmd que demora e não escreve nada: é o CLI pendurado */
    lento = path.join(dirLento, "lento.cmd");
    fs.writeFileSync(lento, "@echo off\r\nping -n 12 127.0.0.1 > nul\r\n", "utf8");
  } else {
    lento = path.join(dirLento, "lento.sh");
    fs.writeFileSync(lento, "#!/bin/sh\nsleep 12\n", "utf8");
    fs.chmodSync(lento, 0o755);
  }

  /* o prazo é lido no require, então isto roda num processo à parte — mesmo
     padrão dos casos de timeout inválido acima */
  var modv = path.join(__dirname, "..", "nucleo", "visao.js");
  var progr = "var V = require(" + JSON.stringify(modv) + ");" +
    "V.runClaude('x', 'claude-fable-5').then(function (r) {" +
    "  process.stdout.write(JSON.stringify({ texto: r, estouros: V.estouros(), falhas: V.falhas() }));" +
    "});";
  var saidaLenta = require("child_process").spawnSync(process.execPath, ["-e", progr], {
    encoding: "utf8",
    env: Object.assign({}, process.env, {
      JOOM_VISAO_CMD: lento,
      JOOM_VISAO_TIMEOUT_MS: "2000",
      JOOM_VISAO_TENTATIVAS: "1"
    })
  });

  var res = {};
  try { res = JSON.parse(saidaLenta.stdout || "{}"); } catch (e) {}
  conferir("a chamada estourou o prazo", res.estouros, 1);
  conferir("e voltou vazia", res.texto, "");
  conferir("o estouro sem parcial é CONTADO como falha", res.falhas, 1);
  conferir("e sai um aviso dizendo que foi o prazo",
    /prazo/i.test(String(saidaLenta.stderr || "")), true);

  try { fs.rmSync(dirLento, { recursive: true, force: true }); } catch (e) {}

  /* ---------------------------------------------------------------------
     A CHAMADA RODA ISOLADA DO AMBIENTE DE QUEM USA O PRODUTO

     Medido em 01/10/2026 numa busca real: com 8 chamadas simultâneas, cada
     `claude -p` subia o Claude Code inteiro da máquina (66 ganchos por
     chamada, 147 ferramentas, 11 servidores MCP, ~121 mil tokens de entrada)
     e as 8 estouraram o prazo de 300 s sem veredito nenhum. Isoladas, as
     mesmas 8 responderam em 53-85 s, com 0 ganchos e ~15 mil tokens.

     O CLI falso abaixo registra o que recebeu — argumentos, pasta de trabalho,
     ambiente, e o CONTEÚDO dos dois arquivos de configuração — e responde no
     formato da conferência. Cada caso roda num processo à parte, porque o
     isolamento é decidido no require.
     --------------------------------------------------------------------- */
  console.log("\nisolamento — a chamada não carrega ganchos, MCPs nem CLAUDE.md de quem roda");

  var NL = String.fromCharCode(10);
  var dirFaux = fs.mkdtempSync(path.join(os.tmpdir(), "joom-faux-"));
  var fauxJs = path.join(dirFaux, "faux-claude.js");
  fs.writeFileSync(fauxJs, [
    "var fs = require('fs');",
    "var a = process.argv.slice(2);",
    "function ler(op) { var i = a.indexOf(op); if (i < 0) return null;",
    "  try { return JSON.parse(fs.readFileSync(a[i + 1], 'utf8')); } catch (e) { return 'ilegível: ' + a[i + 1]; } }",
    "var reg = { args: a, cwd: process.cwd(),",
    "  env: { mds: process.env.CLAUDE_CODE_DISABLE_CLAUDE_MDS, memoria: process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY,",
    "         trafego: process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, conta: process.env.JOOM_MARCA_DA_CONTA },",
    "  mcp: ler('--mcp-config'), settings: ler('--settings') };",
    "fs.appendFileSync(process.env.FAUX_LOG, JSON.stringify(reg) + String.fromCharCode(10));",
    "var modo = process.env.FAUX_MODO;",
    "if (modo === 'recusa-opcao' && a.indexOf('--tools') >= 0) {",
    "  process.stderr.write(\"error: unknown option '--tools'\"); process.exit(1); }",
    "if (modo === 'falha-outra') { process.stderr.write('API Error: 529 Overloaded'); process.exit(1); }",
    "process.stdin.resume(); process.stdin.on('end', function () {",
    "  process.stdout.write('#0 FALHA=[] DUVIDA=[] NOTA='); });"
  ].join(NL));
  var faux = fauxJs;
  if (process.platform === "win32") {
    faux = path.join(dirFaux, "faux-claude.cmd");
    var aspas = String.fromCharCode(34);
    fs.writeFileSync(faux, "@node " + aspas + fauxJs + aspas + " %*" + String.fromCharCode(13, 10));
  } else {
    fs.writeFileSync(fauxJs, "#!" + process.execPath + NL + fs.readFileSync(fauxJs, "utf8"));
    fs.chmodSync(fauxJs, 0o755);
  }

  /* roda `chamadas` vezes a visão num processo novo e devolve o que o CLI
     falso registrou, o que a visão devolveu e o que ela escreveu no stderr */
  function rodarIsolamento(nome, envExtra, chamadas) {
    var log = path.join(dirFaux, nome + ".jsonl");
    var prog = "var V = require(" + JSON.stringify(modv) + ");" +
      "(async function () { var r = [];" +
      "  for (var i = 0; i < " + (chamadas || 1) + "; i++) r.push(await V.runClaude('o prompt', 'claude-fable-5'));" +
      "  process.stdout.write(JSON.stringify({ respostas: r, isolada: V.isolada(), recusado: V.isolamentoRecusado()," +
      "    falhas: V.falhas() }));" +
      "})();";
    var s = require("child_process").spawnSync(process.execPath, ["-e", prog], {
      encoding: "utf8", cwd: path.join(__dirname, ".."),
      env: Object.assign({}, process.env, {
        JOOM_VISAO_CMD: faux, JOOM_VISAO_TIMEOUT_MS: "60000", JOOM_VISAO_TENTATIVAS: "2",
        FAUX_LOG: log, JOOM_MARCA_DA_CONTA: "a-conta-de-quem-usa"
      }, envExtra || {})
    });
    var saida = {};
    try { saida = JSON.parse(s.stdout || "{}"); } catch (e) {}
    var regs = [];
    try {
      regs = fs.readFileSync(log, "utf8").split(NL).filter(Boolean).map(function (l) { return JSON.parse(l); });
    } catch (e) {}
    return { saida: saida, regs: regs, stderr: String(s.stderr || "") };
  }
  function depois(args, op) { var i = args.indexOf(op); return i < 0 ? null : args[i + 1]; }

  var iso = rodarIsolamento("padrao");
  var c1 = iso.regs[0] || { args: [], env: {} };
  conferir("a visão devolve a resposta do CLI", (iso.saida.respostas || [])[0], "#0 FALHA=[] DUVIDA=[] NOTA=");
  conferir("só a ferramenta Read existe na chamada (--tools Read)", depois(c1.args, "--tools"), "Read");
  conferir("e continua aprovada (--allowedTools Read)", depois(c1.args, "--allowedTools"), "Read");
  conferir("o modelo vai como veio", depois(c1.args, "--model"), "claude-fable-5");
  conferir("nenhum MCP: --strict-mcp-config", c1.args.indexOf("--strict-mcp-config") >= 0, true);
  conferir("com uma configuração de MCP vazia", JSON.stringify(c1.mcp), JSON.stringify({ mcpServers: {} }));
  conferir("nenhum gancho: --settings com disableAllHooks",
    !!(c1.settings && c1.settings.disableAllHooks === true), true);
  conferir("nenhuma skill: --disable-slash-commands", c1.args.indexOf("--disable-slash-commands") >= 0, true);
  conferir("nenhuma sessão gravada no histórico de quem usa: --no-session-persistence",
    c1.args.indexOf("--no-session-persistence") >= 0, true);
  conferir("nem CLAUDE.md, nem memória, nem tráfego não essencial (as 3 variáveis)",
    [c1.env.mds, c1.env.memoria, c1.env.trafego].join(","), "1,1,1");
  conferir("a pasta de trabalho NÃO é a do projeto (o CLAUDE.md dele não é descoberto)",
    path.resolve(c1.cwd || "") !== path.resolve(path.join(__dirname, "..")), true);
  conferir("e não tem CLAUDE.md nem .claude/",
    !!c1.cwd && !fs.existsSync(path.join(c1.cwd, "CLAUDE.md")) && !fs.existsSync(path.join(c1.cwd, ".claude")), true);
  conferir("a conta não é afetada: o ambiente de quem chama vai inteiro", c1.env.conta, "a-conta-de-quem-usa");
  conferir("sem --bare (ele não lê a conta por OAuth) e sem --setting-sources (pularia o env do usuário)",
    c1.args.indexOf("--bare") < 0 && c1.args.indexOf("--setting-sources") < 0, true);

  console.log("\nisolamento desligado de propósito (JOOM_VISAO_ISOLADA=0) — a chamada de antes, idêntica");
  var sem = rodarIsolamento("desligado", { JOOM_VISAO_ISOLADA: "0" });
  var c2 = sem.regs[0] || { args: [] };
  conferir("os argumentos de antes, nem um a mais", JSON.stringify(c2.args),
    /* + o envelope JSON (corte 7, 13/11/2026): é ele que traz o custo da chamada */
    JSON.stringify(["-p", "--model", "claude-fable-5", "--output-format", "json", "--allowedTools", "Read"]));
  conferir("na pasta de quem chamou", path.resolve(c2.cwd || ""), path.resolve(path.join(__dirname, "..")));

  console.log("\nClaude Code que não conhece uma opção — degrada, não quebra, e avisa uma vez");
  var rec = rodarIsolamento("recusa", { FAUX_MODO: "recusa-opcao" }, 2);
  conferir("as duas chamadas devolvem a resposta", JSON.stringify(rec.saida.respostas),
    JSON.stringify(["#0 FALHA=[] DUVIDA=[] NOTA=", "#0 FALHA=[] DUVIDA=[] NOTA="]));
  conferir("a recusa não conta como falha da visão", rec.saida.falhas, 0);
  conferir("só a primeira tentou isolada: isolada, de antes, de antes",
    rec.regs.map(function (r) { return r.args.indexOf("--tools") >= 0 ? "isolada" : "antes"; }).join(","),
    "isolada,antes,antes");
  conferir("e diz o motivo", /recusou uma opção/.test(String(rec.saida.recusado)), true);
  conferir("o aviso sai uma vez só", (rec.stderr.match(/SEM isolamento/g) || []).length, 1);

  /* COM mensagem no stderr, de propósito: sem ela, uma visão que largasse o
     isolamento em QUALQUER falha passaria verde aqui (motivo vazio não
     dispara a volta) — foi o que o teste negativo mostrou na primeira versão. */
  console.log("\nfalha que não é de opção (erro da API) — o isolamento continua");
  var muda = rodarIsolamento("outra", { FAUX_MODO: "falha-outra" });
  conferir("as duas tentativas foram isoladas (erro de API não é versão do Claude Code)",
    muda.regs.map(function (r) { return r.args.indexOf("--tools") >= 0 ? "isolada" : "antes"; }).join(","),
    "isolada,isolada");
  conferir("e o isolamento não foi largado", muda.saida.isolada, true);

  /* a chamada isolada roda em outra pasta: um JOOM_VISAO_CMD relativo tem de
     ter virado absoluto antes, contra a pasta de quem chamou */
  var rel = require("child_process").spawnSync(process.execPath,
    ["-e", "process.stdout.write(require(" + JSON.stringify(modv) + ").CMD)"],
    { encoding: "utf8", cwd: dirFaux, env: Object.assign({}, process.env, { JOOM_VISAO_CMD: path.join("bin", "claude") }) });
  conferir("JOOM_VISAO_CMD relativo vira absoluto, contra a pasta de quem chamou",
    String(rel.stdout || ""), path.join(fs.realpathSync(dirFaux), "bin", "claude"));

  try { fs.rmSync(dirFaux, { recursive: true, force: true }); } catch (e) {}

  if (erros) {
    console.error("\n" + erros + " de " + casos + " casos falharam.");
    console.error("Visão que falha calada vira '0 aprovados' — que se lê como 'nenhum candidato serve'.");
    process.exit(1);
  }
  console.log("\nTUDO VERDE · " + casos + " casos · a visão falha dizendo o que aconteceu.");
})();
