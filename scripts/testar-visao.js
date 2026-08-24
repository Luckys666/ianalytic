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
process.env.JOOM_VISAO_TIMEOUT_MS = "4000";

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

  if (erros) {
    console.error("\n" + erros + " de " + casos + " casos falharam.");
    console.error("Visão que falha calada vira '0 aprovados' — que se lê como 'nenhum candidato serve'.");
    process.exit(1);
  }
  console.log("\nTUDO VERDE · " + casos + " casos · a visão falha dizendo o que aconteceu.");
})();
