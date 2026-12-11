/* ============================================================
   testar-docs.js — TRAVA: o que a documentação manda rodar, existe

       node scripts/testar-docs.js

   POR QUE ESTA TRAVA EXISTE
   Em 11/08/2026 o `extrair-sessao.js` foi substituído pelo
   `conectar-joompro.js --login`. O README continuou mandando rodar o antigo, e
   ficou assim por dois dias — quer dizer, o ROTEIRO OFICIAL DE INSTALAÇÃO
   estava quebrado no meio, e o único jeito de descobrir era ser alguém de fora
   tentando instalar.

   É o pior lugar possível para um erro. Quem conhece o projeto contorna sem
   perceber; quem acabou de baixar do GitHub trava no terceiro comando, e essa
   é a única impressão que ele vai ter do produto.

   O QUE ELA CONFERE
   Todo `node <arquivo>.js` e todo `npm run <script>` citados nos .md existem
   de verdade. Não confere se o comando FAZ o que o texto promete — isso é com
   quem escreve. Confere que ele existe, que é a metade automatizável.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var falhas = [];

/* Onde procurar um caminho citado. `servidor/` é um projeto Vercel separado, e
   a documentação dele escreve os comandos a partir da própria pasta
   ("cd servidor && node testar-cofre.js") — procurar só na raiz acusaria um
   erro que não existe. */
var BASES = ["", "servidor"];

function existeEmAlgumaBase(alvo) {
  return BASES.some(function (b) { return fs.existsSync(path.join(RAIZ, b, alvo)); });
}

function listarMd(dir, saida) {
  saida = saida || [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    if (e.name === "node_modules" || e.name === "dados" || e.name === ".git") return;
    var p = path.join(dir, e.name);
    if (e.isDirectory()) listarMd(p, saida);
    else if (/\.md$/i.test(e.name)) saida.push(p);
  });
  return saida;
}

/* SÓ O QUE O GIT RASTREIA.

   Esta trava protege quem baixa o pacote, e o pacote sai de `git archive`:
   arquivo não versionado NUNCA chega a ele. Varrer o disco inteiro acusa,
   então, um erro que não pode existir do lado de lá.

   Não é hipótese. Em 29/08/2026 a pasta principal desta máquina tinha uma cópia
   solta de outro projeto (`JOOM-FABLE-100/`, não versionada) com um RETOMAR.md
   antigo citando um script já removido. A trava reprovava por causa dele — e
   como o gancho de pre-commit roda a cópia da pasta principal, e não a do
   worktree onde o commit acontece, ela passou a barrar TODO commit da máquina,
   de qualquer worktree, por um arquivo que não pertence ao repositório.

   O fallback importa tanto quanto a regra: quem baixou o `.zip` da release não
   tem `.git`, e ali o certo é varrer o disco mesmo — naquele contexto tudo que
   está lá É o pacote. Por isso o git é uma preferência, não um requisito, e a
   trava continua rodando igual num clone sem histórico. */
function listarMdVersionados() {
  try {
    var saida = require("child_process").execFileSync(
      "git", ["-C", RAIZ, "ls-files", "-z", "--", "*.md", "**/*.md"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    );
    var rels = saida.split("\0").filter(Boolean);
    if (!rels.length) return null;          /* sem .md rastreado: não é repo nosso */
    return rels.map(function (r) { return path.join(RAIZ, r); })
      .filter(function (p) { return fs.existsSync(p); });
  } catch (e) {
    return null;                            /* sem git, ou não é um repositório */
  }
}

var versionados = listarMdVersionados();
var arquivos = versionados || listarMd(RAIZ);
if (!versionados) {
  console.log("  (sem git aqui — conferindo os .md do disco, como no pacote)\n");
}
console.log("trava da documentação — o que ela manda rodar tem que existir\n");
console.log("  " + arquivos.length + " arquivos .md\n");

var scriptsDoPackage = {};
try {
  scriptsDoPackage = JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8")).scripts || {};
} catch (e) { /* sem package.json: a conferência de npm run não roda */ }

var vistosJs = {}, vistosNpm = {};

arquivos.forEach(function (arq) {
  var texto = fs.readFileSync(arq, "utf8");
  var rel = path.relative(RAIZ, arq);

  /* `node caminho/arquivo.js` */
  var m, reJs = /\bnode\s+([A-Za-z0-9_.\/-]+\.js)/g;
  while ((m = reJs.exec(texto)) !== null) {
    var alvo = m[1];
    var chave = alvo + " @ " + rel;
    if (vistosJs[chave]) continue;
    vistosJs[chave] = true;
    if (!existeEmAlgumaBase(alvo)) {
      falhas.push("`node " + alvo + "` citado em " + rel + " — o arquivo não existe");
    }
  }

  /* `npm run <script>` */
  var m2, reNpm = /\bnpm\s+run\s+([a-z0-9:-]+)/gi;
  while ((m2 = reNpm.exec(texto)) !== null) {
    var nome = m2[1];
    var chave2 = nome + " @ " + rel;
    if (vistosNpm[chave2]) continue;
    vistosNpm[chave2] = true;
    if (!scriptsDoPackage[nome]) {
      falhas.push("`npm run " + nome + "` citado em " + rel + " — não está nos scripts do package.json");
    }
  }
});

/* A VARIÁVEL QUE A TELA CITA TEM DE ESTAR NO LEIA-ME (LUC-461).
   A aba Regras e o aviso de custo dizem "ligada pela variável X" com o nome
   que o servidor devolve em `_visaoVariavel`. A tela mandava procurar a
   explicação em "Os ajustes" do LEIA-ME, e o `JOOM_SEM_VISAO` não estava lá:
   quem lia o aviso não achava o que fazer. Cada nome que o server.js pode
   devolver ali tem de ter a sua linha na tabela de variáveis do LEIA-ME. */
(function () {
  var server = fs.readFileSync(path.join(RAIZ, "server.js"), "utf8");
  var leia = fs.readFileSync(path.join(RAIZ, "docs", "cliente", "LEIA-ME.md"), "utf8");
  var bloco = server.match(/saida\._visaoVariavel\s*=[^;]*;/);
  var nomes = bloco ? (bloco[0].match(/"JOOM_[A-Z_]+"/g) || []).map(function (n) { return n.slice(1, -1); }) : [];
  if (!nomes.length) falhas.push("não achei no server.js os nomes que `_visaoVariavel` pode devolver — a trava perdeu o que medir");
  nomes.forEach(function (n) {
    if (!new RegExp("^\\|\\s*`" + n + "(=[^`]*)?`", "m").test(leia)) {
      falhas.push("a tela pode citar a variável " + n + ", mas a tabela de variáveis do docs/cliente/LEIA-ME.md não a explica");
    }
  });
  console.log("  variáveis da conferência no LEIA-ME: " + nomes.join(", "));
})();

console.log("  comandos `node ...` conferidos : " + Object.keys(vistosJs).length);
console.log("  comandos `npm run ...`         : " + Object.keys(vistosNpm).length);
console.log("");

if (falhas.length) {
  falhas.forEach(function (f) { console.log("::error::" + f); });
  console.log("");
  console.log(falhas.length + " comando(s) que a documentação manda rodar e não existem.");
  console.log("Ou o texto está velho, ou o arquivo mudou de nome sem o texto acompanhar.");
  console.log("Quem acabou de baixar o projeto não tem como saber qual dos dois.");
  process.exit(1);
}

console.log("ok — todo comando citado na documentação existe.");
