/* ============================================================
   testar-skills.js — TRAVA: a recepção pelo agente chega inteira em quem baixa

   Roda na CI. Sai com código 1 em qualquer divergência.

       node scripts/testar-skills.js

   POR QUE ESTE ARQUIVO EXISTE
   O caminho de instalação que o README chama de "o mais fácil" é este: clonar,
   abrir o Claude Code e pedir em português. Quem responde por esse caminho não
   é código nosso — é um agente lendo o CLAUDE.md e as skills. Por isso as duas
   maneiras de ele quebrar são silenciosas:

   1. **A skill não viaja.** `.claude/` inteiro é `export-ignore` desde 19/08,
      quando a primeira publicação do espelho levou junto as skills do TIME —
      que falam de branch, de worktree e de caminho desta máquina. As skills do
      cliente moram em `agente/skills/` e são COPIADAS para `.claude/skills/` na
      instalação. Se alguém escrever a próxima direto em `.claude/`, ela some do
      pacote sem nenhum erro aparecer.

   2. **A skill viaja e fala da oficina.** Uma instrução que menciona a pasta de
      trabalho, o nome da branch ou o `entregar.js` manda o cliente para um lugar
      que não existe na máquina dele — e o agente obedece.

   O terceiro caso é o `name` do frontmatter divergir do nome da pasta: o Claude
   Code invoca pelo `name`, e o CLAUDE.md cita pelo nome da pasta.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");
var Instalar = require("../nucleo/instalar.js");

var RAIZ = path.join(__dirname, "..");
var ORIGEM = path.join(RAIZ, "agente", "skills");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* ------------------------------------------- 1. cada skill está bem formada */
console.log("\nas skills do cliente — formato");

var skills = Instalar.skillsDoPacote();
conferir("existe pelo menos uma skill em agente/skills/", skills.length > 0, true);
conferir("a porta de entrada `comecar` existe", skills.indexOf("comecar") >= 0, true);

var textos = {};
skills.forEach(function (nome) {
  var t = fs.readFileSync(path.join(ORIGEM, nome, "SKILL.md"), "utf8");
  textos[nome] = t;

  var frente = t.split("---")[1] || "";
  var mNome = frente.match(/^name:\s*(.+)$/m);
  var mDesc = frente.match(/^description:\s*(.+)$/m);

  /* O Claude Code invoca pelo `name`; o CLAUDE.md e as outras skills citam pelo
     nome da pasta. Divergir faz a citação apontar para o nada. */
  conferir(nome + ": name bate com a pasta", mNome ? mNome[1].trim() : null, nome);
  conferir(nome + ": tem description", !!(mDesc && mDesc[1].trim().length > 30), true);
});

/* --------------------------------------- 2. nada de oficina dentro da skill */
console.log("\nas skills do cliente — não falam da nossa máquina");

/* Cada termo aqui é um lugar que existe só na oficina. Um deles numa skill do
   cliente vira uma instrução que o agente segue e que não leva a lugar nenhum. */
var DA_OFICINA = [
  "hackaton-joom", "worktree", "docs/time", "origin/main", "entregar.js",
  "publicar-espelho", "PARCEIROS", "servidor/", "C:\\\\Users"
];

skills.forEach(function (nome) {
  var achados = DA_OFICINA.filter(function (termo) {
    return new RegExp(termo, "i").test(textos[nome]);
  });
  conferir(nome + ": sem caminho/rotina da oficina", achados.join(", "), "");
});

/* ------------------------------------------ 3. o pacote leva o que promete */
console.log("\nas skills do cliente — chegam em quem baixa");

/* `.claude/` é export-ignore: se a skill nascer lá, ela não entra no .zip.
   O check-attr é a mesma fonte que o `git archive` consulta. */
try {
  var saida = childProcess.execFileSync("git",
    ["check-attr", "export-ignore", "--", "agente/skills", "CLAUDE.md"],
    { cwd: RAIZ, encoding: "utf8" });
  conferir("agente/skills entra no pacote", /export-ignore: set/.test(saida), false);
} catch (e) {
  console.log("  --   git não respondeu aqui; o export-ignore não foi conferido");
}

/* O CLAUDE.md é o único arquivo que o agente lê SEM depender de nada estar
   instalado. Se ele não apontar a porta de entrada, o cliente que clonou e
   pediu "instale" não chega a lugar nenhum. */
var manual = fs.readFileSync(path.join(RAIZ, "CLAUDE.md"), "utf8");
conferir("o CLAUDE.md aponta a skill `comecar`", /comecar/.test(manual), true);
conferir("e diz de onde ela vem", /agente\/skills/.test(manual), true);

/* --------------------------------- 4. a instalação copia mesmo, fora daqui */
console.log("\na instalação das skills, numa pasta que não é esta");

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-skills-"));
try {
  /* Uma cópia do que o cliente recebe: as skills, e NENHUM docs/time — é a
     ausência dessa pasta que distingue a máquina do cliente da oficina. */
  fs.mkdirSync(path.join(tmp, "agente", "skills"), { recursive: true });
  skills.forEach(function (nome) {
    fs.mkdirSync(path.join(tmp, "agente", "skills", nome), { recursive: true });
    fs.copyFileSync(path.join(ORIGEM, nome, "SKILL.md"),
      path.join(tmp, "agente", "skills", nome, "SKILL.md"));
  });

  conferir("antes de instalar, faltam todas",
    Instalar.conferirSkills(tmp).ok, false);

  var r = Instalar.garantirSkills(null, tmp);
  conferir("a instalação diz que copiou", r.ok, true);
  conferir("e as skills estão em .claude/skills/",
    skills.every(function (nome) {
      return fs.existsSync(path.join(tmp, ".claude", "skills", nome, "SKILL.md"));
    }), true);
  conferir("agora a conferência passa", Instalar.conferirSkills(tmp).ok, true);

  /* Rodar de novo não pode destruir ajuste de quem usa: quem baixou pode ter
     editado a skill para o negócio dele. */
  var editada = path.join(tmp, ".claude", "skills", "comecar", "SKILL.md");
  fs.writeFileSync(editada, "editado por quem usa\n", "utf8");
  Instalar.garantirSkills(null, tmp);
  conferir("a segunda instalação não sobrescreve o que a pessoa editou",
    fs.readFileSync(editada, "utf8"), "editado por quem usa\n");

  /* Na oficina não copia: lá o .claude/ é do time e é versionado. */
  fs.mkdirSync(path.join(tmp, "docs", "time"), { recursive: true });
  var naOficina = Instalar.garantirSkills(null, tmp);
  conferir("com docs/time presente, reconhece a oficina",
    /oficina/.test(naOficina.detalhe), true);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("A recepção pelo agente é o caminho que o README chama de mais fácil — se ela quebra, quebra em silêncio.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · quem clonar e pedir em português chega ao painel.");
