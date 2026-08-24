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

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("A recepção do projeto está quebrada para quem chega — é o caminho do primeiro minuto.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · a recepção funciona fora da máquina de quem escreveu.");
