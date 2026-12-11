/* ============================================================
   testar-skills.js — TRAVA: a recepção pelo agente chega inteira em quem baixa

   Roda na CI. Sai com código 1 em qualquer divergência.

       node scripts/testar-skills.js

   POR QUE ESTE ARQUIVO EXISTE
   O caminho de instalação que o README chama de "o mais fácil" é este: clonar,
   abrir o Claude Code e pedir em português. Quem responde por esse caminho não
   é código nosso — é um agente lendo o AGENTS.md e as skills. Por isso as duas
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
   Code invoca pelo `name`, e o AGENTS.md cita pelo nome da pasta.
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

  /* O Claude Code invoca pelo `name`; o AGENTS.md e as outras skills citam pelo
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
    ["check-attr", "export-ignore", "--", "agente/skills", "AGENTS.md", "CLAUDE.md"],
    { cwd: RAIZ, encoding: "utf8" });
  conferir("agente/skills entra no pacote", /export-ignore: set/.test(saida), false);
} catch (e) {
  console.log("  --   git não respondeu aqui; o export-ignore não foi conferido");
}

/* O AGENTS.md é o único arquivo que o agente lê SEM depender de nada estar
   instalado. Se ele não apontar a porta de entrada, o cliente que clonou e
   pediu "instale" não chega a lugar nenhum.

   Desde 10/12/2026 o manual é UM arquivo só: o Codex e os outros agentes leem
   o AGENTS.md, e o CLAUDE.md fica só com `@AGENTS.md`, que é como o Claude
   Code importa outro arquivo. Se alguém voltar a escrever regra no CLAUDE.md,
   ou tirar a importação, um dos dois agentes passa a ler um manual diferente
   do outro — sem erro nenhum aparecer. */
var manual = fs.readFileSync(path.join(RAIZ, "AGENTS.md"), "utf8");
var atalho = fs.readFileSync(path.join(RAIZ, "CLAUDE.md"), "utf8");
conferir("o CLAUDE.md só importa o AGENTS.md", atalho.trim(), "@AGENTS.md");
conferir("o AGENTS.md aponta a skill `comecar`", /comecar/.test(manual), true);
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

/* ------------------------- 5. a atualização chega, e o ajuste de quem usa fica

   ATÉ 01/10/2026 A CÓPIA NUNCA SE ATUALIZAVA. "Nunca sobrescreve" protegia o
   ajuste de quem usa — e também congelava a cópia intocada na versão em que a
   pessoa instalou. Medido: uma instalação com o `comecar` da v1.2.0 passava
   pelo instalar.js e continuava mandando o AGENTE ligar a Joom Pulse pelo MCP,
   um mês depois de isso deixar de ser verdade; o --conferir dizia "3
   instaladas", ok.

   Os quatro casos, cada um numa instalação de mentira. A impressão é calculada
   AQUI, à parte do módulo: o manifesto se confere contra uma conta que o
   módulo não controla. Provado sabotando: impressão constante reprova (d) e
   (a); sem normalizar o CRLF reprova (a'); voltar ao "nunca sobrescreve"
   reprova (a) e (a'); tirar uma versão da lista reprova a seção 6. */
console.log("\na atualização das skills — o pacote chega, o ajuste fica");

var crypto = require("crypto");
function impressao(texto) {
  return crypto.createHash("sha256")
    .update(String(texto).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"), "utf8").digest("hex");
}
var MANIFESTO = path.join(".claude", "skills-do-pacote.json");

function instalacaoDeMentira() {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "joom-skills-atualiza-"));
  skills.forEach(function (nome) {
    fs.mkdirSync(path.join(raiz, "agente", "skills", nome), { recursive: true });
    fs.copyFileSync(path.join(ORIGEM, nome, "SKILL.md"), path.join(raiz, "agente", "skills", nome, "SKILL.md"));
  });
  return raiz;
}
function ler(raiz, rel) {
  try { return fs.readFileSync(path.join(raiz, rel), "utf8"); } catch (e) { return null; }
}
function lerManifesto(raiz) {
  try { return JSON.parse(ler(raiz, MANIFESTO)).impressoes || {}; } catch (e) { return null; }
}
function instalar(raiz, opcoes) {
  var linhas = [];
  var r = Instalar.garantirSkills(function (m) { linhas.push(String(m)); }, raiz, opcoes);
  return { r: r, log: linhas.join("\n") };
}
var DEST_COMECAR = path.join(".claude", "skills", "comecar", "SKILL.md");
var PACOTE_COMECAR = path.join("agente", "skills", "comecar", "SKILL.md");
var raizes = [];

try {
  /* (d) instalação nova: copia tudo e grava a impressão de cada arquivo */
  var nova = instalacaoDeMentira(); raizes.push(nova);
  instalar(nova);
  var man = lerManifesto(nova);
  conferir("(d) instalação nova grava o manifesto", man !== null, true);
  conferir("(d) com a impressão de cada skill do pacote",
    skills.every(function (n) { return man && man[n] === impressao(ler(nova, path.join("agente", "skills", n, "SKILL.md"))); }), true);

  /* (a) cópia intocada, com manifesto: o pacote muda, a cópia acompanha */
  var intocada = instalacaoDeMentira(); raizes.push(intocada);
  instalar(intocada);
  var versaoNova = ler(intocada, PACOTE_COMECAR) + "\n<!-- versão nova do pacote -->\n";
  fs.writeFileSync(path.join(intocada, PACOTE_COMECAR), versaoNova, "utf8");
  conferir("(a) antes de reinstalar, o --conferir aponta a desatualizada",
    Instalar.conferirSkills(intocada).ok, false);
  instalar(intocada);
  conferir("(a) cópia intocada é atualizada", ler(intocada, DEST_COMECAR) === versaoNova, true);
  conferir("(a) e o manifesto passa a guardar a impressão nova",
    (lerManifesto(intocada) || {}).comecar, impressao(versaoNova));
  conferir("(a) e o --conferir volta a passar", Instalar.conferirSkills(intocada).ok, true);

  /* (a') instalada ANTES de existir manifesto: decide pela lista das versões
     já publicadas. A lista entra por parâmetro para o caso rodar sem git (o
     checkout do CI pode ser raso); a lista REAL é conferida mais abaixo. */
  var antiga = instalacaoDeMentira(); raizes.push(antiga);
  var conteudoAntigo = "---\nname: comecar\ndescription: uma versão já publicada, de antes do manifesto\n---\n";
  fs.mkdirSync(path.join(antiga, ".claude", "skills", "comecar"), { recursive: true });
  fs.writeFileSync(path.join(antiga, DEST_COMECAR), conteudoAntigo.replace(/\n/g, "\r\n"), "utf8");
  instalar(antiga, { publicadas: { comecar: [impressao(conteudoAntigo)] } });
  conferir("(a') sem manifesto, versão publicada conhecida (mesmo em CRLF) é atualizada",
    ler(antiga, DEST_COMECAR) === ler(antiga, PACOTE_COMECAR), true);

  /* (b) cópia editada: preserva, e diz em uma linha qual ficou e onde está a nova */
  var editadaRaiz = instalacaoDeMentira(); raizes.push(editadaRaiz);
  instalar(editadaRaiz);
  var ajuste = ler(editadaRaiz, DEST_COMECAR) + "\nAjuste da pessoa: sempre responder em espanhol.\n";
  fs.writeFileSync(path.join(editadaRaiz, DEST_COMECAR), ajuste, "utf8");
  fs.writeFileSync(path.join(editadaRaiz, PACOTE_COMECAR), ler(editadaRaiz, PACOTE_COMECAR) + "\n<!-- nova -->\n", "utf8");
  var ed = instalar(editadaRaiz);
  conferir("(b) cópia editada é preservada", ler(editadaRaiz, DEST_COMECAR) === ajuste, true);
  conferir("(b) e o aviso nomeia a skill e onde está a versão nova",
    /comecar/.test(ed.log) && /agente\/skills\/comecar\/SKILL\.md/.test(ed.log), true);
  conferir("(b) o aviso é UMA linha",
    ed.log.split("\n").filter(function (l) { return /comecar/.test(l); }).length, 1);
  conferir("(b) o --conferir também conta que ela ficou para trás",
    /comecar/.test(Instalar.conferirSkills(editadaRaiz).detalhe), true);
  /* sem manifesto e fora da lista de versões publicadas também é "editada" */
  var semNada = instalacaoDeMentira(); raizes.push(semNada);
  fs.mkdirSync(path.join(semNada, ".claude", "skills", "comecar"), { recursive: true });
  fs.writeFileSync(path.join(semNada, DEST_COMECAR), "escrita pela pessoa, sem manifesto\n", "utf8");
  instalar(semNada);
  conferir("(b) sem manifesto e fora das versões publicadas: preserva",
    ler(semNada, DEST_COMECAR), "escrita pela pessoa, sem manifesto\n");

  /* (c) skill que a pessoa criou com outro nome nunca é tocada */
  var propria = instalacaoDeMentira(); raizes.push(propria);
  var rel = path.join(".claude", "skills", "minha-skill", "SKILL.md");
  fs.mkdirSync(path.join(propria, ".claude", "skills", "minha-skill"), { recursive: true });
  fs.writeFileSync(path.join(propria, rel), "---\nname: minha-skill\n---\nminha\n", "utf8");
  instalar(propria);
  instalar(propria);
  conferir("(c) skill de outro nome continua intacta", ler(propria, rel), "---\nname: minha-skill\n---\nminha\n");
  conferir("(c) e não entra no manifesto", "minha-skill" in (lerManifesto(propria) || {}), false);
} finally {
  raizes.forEach(function (d) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* o SO limpa */ } });
}

/* --------------- 6. a lista das versões publicadas, contra o histórico do git

   Quem instalou antes do manifesto não tem impressão gravada: a decisão é pela
   lista Instalar.SKILLS_PUBLICADAS. Ela é CONGELADA — depois do manifesto, toda
   cópia nova grava a própria impressão —, então o que se confere é que ela
   cobre toda versão que passou pela main ANTES do commit que trouxe o
   manifesto. Precisa do histórico: num checkout raso a conferência é pulada,
   avisando. */
console.log("\na lista das versões publicadas — contra o histórico");
/* sem trim: o conteúdo do arquivo tem de chegar byte a byte, fim de linha incluso */
function gitBruto(args) {
  return childProcess.execFileSync("git", args, { cwd: RAIZ, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}
function git(args) { return gitBruto(args).trim(); }
var PUBLICADAS = Instalar.SKILLS_PUBLICADAS || {};
var temHistorico = false;
try { temHistorico = git(["rev-parse", "--is-shallow-repository"]) === "false"; } catch (e) { /* sem git */ }
if (!temHistorico) {
  console.log("  --   sem histórico do git aqui (checkout raso ou pacote): a lista não foi conferida");
} else {
  var marco = "";
  try { marco = git(["log", "--format=%H", "--reverse", "-S", "skills-do-pacote.json", "--", "nucleo/instalar.js"]).split("\n")[0]; } catch (e) { /* ainda não commitado */ }
  var ate = marco ? marco + "^" : "HEAD";
  skills.forEach(function (nome) {
    var arq = "agente/skills/" + nome + "/SKILL.md";
    var commits = git(["log", "--format=%H", ate, "--", arq]).split("\n").filter(Boolean);
    var faltando = commits.filter(function (c) {
      var t; try { t = gitBruto(["show", c + ":" + arq]); } catch (e) { return false; }   /* removido nesse commit */
      return (PUBLICADAS[nome] || []).indexOf(impressao(t)) < 0;
    });
    conferir(nome + ": as " + commits.length + " versões da história estão na lista", faltando.join(", "), "");
  });

  /* O caso que originou isto, com o arquivo de verdade: o `comecar` da v1.2.0 */
  var v120 = null;
  try { v120 = gitBruto(["show", "v1.2.0:agente/skills/comecar/SKILL.md"]); } catch (e) { /* sem a tag */ }
  if (v120 === null) {
    console.log("  --   sem a tag v1.2.0 aqui: o caso real não foi exercido");
  } else {
    var real = instalacaoDeMentira();
    try {
      fs.mkdirSync(path.join(real, ".claude", "skills", "comecar"), { recursive: true });
      fs.writeFileSync(path.join(real, DEST_COMECAR), v120, "utf8");
      instalar(real);
      conferir("o `comecar` da v1.2.0, instalado antes do manifesto, sai atualizado",
        ler(real, DEST_COMECAR) === ler(real, PACOTE_COMECAR), true);
    } finally { fs.rmSync(real, { recursive: true, force: true }); }
  }
}

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("A recepção pelo agente é o caminho que o README chama de mais fácil — se ela quebra, quebra em silêncio.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · quem clonar e pedir em português chega ao painel.");
