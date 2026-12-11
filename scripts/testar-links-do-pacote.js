/* ============================================================
   testar-links-do-pacote.js — o pacote não pode citar o que não leva

       node scripts/testar-links-do-pacote.js

   POR QUE ESTA TRAVA EXISTE
   O `CLAUDE.md` que vai no pacote mandava o agente do cliente abrir um
   documento que só existe na oficina: `export-ignore` o tira da release, e o
   arquivo passava a existir aqui e não na cópia de quem baixa. Nada quebrava:
   o agente só não achava a referência, e a instrução se perdia calada.

   Não era um caso: eram oito. Um deles numa MENSAGEM DE ERRO — o
   `conferir-parceria.js` mandava abrir o README do servidor de
   redirecionamento, que não acompanha o pacote — e outro no rodapé do
   relatório HTML que a pré-análise gera. Três scripts citavam um
   "regras/pre-analise.md" que não existia nem aqui dentro.

   A trava monta a árvore da release e confere cada caminho de projeto citado
   no texto dos arquivos que vão junto. Falha (exit 1) quando um deles não
   existe lá dentro.

   O QUE ELA DEIXA PASSAR, E POR QUÊ
   Arquivo que NASCE em uso não está no pacote e é certo citar: a sessão da
   JoomPro (`scripts/sessao.json`), a do Joom Pulse, o pool. Eles aparecem
   quando a pessoa conecta, e o .gitignore existe para que nunca sejam
   versionados.

   E documento da oficina pode ser citado desde que o texto diga que ele não
   acompanha o pacote — é o caso do contrato do servidor de redirecionamento.
   Citar sem avisar é que vira instrução morta.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");

/* Nasce em uso, nunca é versionado: citar é o certo. */
var DE_RUNTIME = [
  /^scripts[\/\\]sessao\.json$/,
  /^scripts[\/\\]sessao-pulse\.json$/,
  /^scripts[\/\\]pool-sessoes\.json$/,
  /^dados[\/\\]/,
  /^fila[\/\\]/,
  /^calculado[\/\\]/,
  /^resultados[\/\\]/,
  /^detalhes[\/\\]/,
  /^pedidos[\/\\]/,
  /^data\.js$/,
  /* config/regras.json deixou de ser versionado em 24/08/2026: ele nasce na
     primeira vez que o cliente salva pela aba Regras. O que vai no pacote e
     que o código lê como padrão é o config/regras.padrao.json. Mesmo caso do
     data.js logo acima — citar o arquivo de quem opera continua certo. */
  /^config[\/\\]regras\.json$/,
  /* Os irmãos, desde 01/10/2026: nascem do custos.padrao.json e do
     pesos.padrao.json quando o painel sobe (nucleo/custos.js), e é neles que
     a Memória de custos e o seletor de peso do card gravam. */
  /^config[\/\\]custos\.json$/,
  /^config[\/\\]pesos\.json$/,
  /* E o último irmão: os limiares do Pulse Index nascem do
     pre-analise.padrao.json quando o painel sobe ou a pré-análise roda. */
  /^config[\/\\]pre-analise\.json$/,
  /* A tabela local nasce da referencia oficial .padrao quando a busca roda. */
  /^config[\/\\]comissoes-ml\.json$/,
  /* O manifesto das skills (01/10/2026): o instalar.js o grava na máquina de
     quem instala, junto da cópia das skills. O .claude/ inteiro é
     export-ignore, mas este arquivo nunca esteve nele — nasce lá. */
  /^\.claude[\/\\]skills-do-pacote\.json$/
];

/* Quem cita documento da oficina tem de dizer que ele não vai junto. A frase
   pode variar; o que a trava exige é que uma delas esteja perto da citação. */
var AVISOS = [
  "não acompanha o pacote",
  "nao acompanha o pacote",
  "repositório de desenvolvimento",
  "repositorio de desenvolvimento",
  "repositório interno",
  "repositorio interno"
];

/* .claude e .github entraram em 20/08/2026, e a falta deles não era detalhe:
   as duas pastas são export-ignore, então TODO caminho para elas citado de
   dentro do pacote é link morto por definição — e era justamente a família que
   esta trava não enxergava. O CLAUDE.md, que VAI no pacote, linkava as duas
   skills em .claude/skills/; a trava passava verde porque o prefixo não estava
   na lista. O lookbehind perdeu o ponto: sem isso, um caminho que COMEÇA com
   ponto nunca casa. */
var PADRAO = /(?<![\w/-])((?:docs|scripts|nucleo|config|assets|servidor|\.claude|\.github)\/[\w./-]+\.(?:json|html|md|js|yml))(?![\w.])/g;

function varrer(base, prefixo, saida) {
  prefixo = prefixo || "";
  saida = saida || [];
  fs.readdirSync(path.join(base, prefixo), { withFileTypes: true }).forEach(function (item) {
    if (item.name === ".git") return;
    var rel = prefixo ? path.join(prefixo, item.name) : item.name;
    if (item.isDirectory()) varrer(base, rel, saida);
    else saida.push(rel);
  });
  return saida;
}

var temporaria = fs.mkdtempSync(path.join(os.tmpdir(), "links-pacote-"));
var arvore = path.join(temporaria, "release");

try {
  childProcess.execFileSync(process.execPath,
    [path.join(__dirname, "empacotar.js"), "--pasta", arvore],
    { cwd: RAIZ, stdio: "pipe" });
} catch (e) {
  console.error("não deu para montar a árvore da release: " + e.message);
  process.exit(1);
}

var arquivos = varrer(arvore).filter(function (rel) {
  return /\.(md|js|html)$/i.test(rel);
});

var mortos = [];

arquivos.forEach(function (rel) {
  var texto;
  try { texto = fs.readFileSync(path.join(arvore, rel), "utf8"); }
  catch (e) { return; }

  var linhas = texto.split("\n");
  linhas.forEach(function (linha, i) {
    var m;
    PADRAO.lastIndex = 0;
    while ((m = PADRAO.exec(linha)) !== null) {
      var alvo = m[1];
      if (DE_RUNTIME.some(function (r) { return r.test(alvo.replace(/\//g, path.sep)); })) continue;
      if (fs.existsSync(path.join(arvore, alvo))) continue;

      /* Vizinhança: a mesma linha e as duas de cada lado. O aviso costuma vir
         na linha seguinte, quando o comentário quebra. */
      var perto = linhas.slice(Math.max(0, i - 2), i + 3).join(" ").toLowerCase();
      if (AVISOS.some(function (a) { return perto.indexOf(a) >= 0; })) continue;

      mortos.push({ arquivo: rel.replace(/\\/g, "/"), linha: i + 1, alvo: alvo });
    }
  });
});

console.log("trava de links do pacote — o que ele cita tem de estar nele\n");
console.log("  " + arquivos.length + " arquivos de texto na árvore da release");

if (mortos.length) {
  console.log("");
  mortos.forEach(function (d) {
    console.log("  ✗ " + d.arquivo + ":" + d.linha + " cita " + d.alvo + ", que não vai no pacote");
  });
  console.log("\nfalhou: " + mortos.length + " caminho(s) que a cópia do usuário não tem.");
  console.log("Leve o arquivo para fora do export-ignore, ou diga no texto que ele");
  console.log("não acompanha o pacote.\n");
  process.exit(1);
}

console.log("  nenhum caminho morto\n");
console.log("ok — tudo que o pacote cita existe dentro dele.\n");
