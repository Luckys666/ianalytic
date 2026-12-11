/* ============================================================
   testar-regras.js — TRAVA: um corte mal escrito não pode desligar o corte

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   As regras decidem o que vira card. Achado na revisão de 16/08/2026: o
   `montar-data.js` tinha uma cópia própria da leitura, com `parseFloat` e sem
   guard nenhum. Duas consequências, as duas silenciosas:

     · `JOOM_MIN_CONTRIBUICAO_PCT=` (vazia — o que sobra de um `export` mal
       terminado) virava NaN, e como TODA comparação com NaN é falsa, os DOIS
       cortes paravam de funcionar juntos. Todo produto virava card, o contador
       de "sem margem" ficava em 0, e a única pista era o cabeçalho imprimindo
       "CONTRIBUICAO >= NaN%".
     · `parseFloat` aceita o prefixo: "1,5" vira 1 e "10px" vira 10, sem NaN
       nenhum para o guard pegar. Um corte de 1,5 visitas/dia escrito à
       brasileira virava um corte de 1.

   A leitura passou a ser uma só (nucleo/regras.js) e a conversão passou a ser
   `Number`, que rejeita as duas formas em vez de truncar.

       node scripts/testar-regras.js
   ============================================================ */

var Regras = require("../nucleo/regras.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado || (obtido !== obtido && esperado !== esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

console.log("\ncomoNumero — o que é número e o que só parece");

conferir("10", Regras.comoNumero(10), 10);
conferir("\"10\"", Regras.comoNumero("10"), 10);
conferir("\"  10  \" (com espaços)", Regras.comoNumero("  10  "), 10);
conferir("\"1.5\"", Regras.comoNumero("1.5"), 1.5);
conferir("0 é número", Regras.comoNumero(0), 0);
conferir("negativo passa (quem valida faixa é quem usa)", Regras.comoNumero(-3), -3);

/* Os dois que o parseFloat truncava sem avisar */
conferir("\"1,5\" à brasileira → recusado (era 1)", Regras.comoNumero("1,5"), null);
conferir("\"10px\" → recusado (era 10)", Regras.comoNumero("10px"), null);

conferir("vazio → recusado", Regras.comoNumero(""), null);
conferir("só espaços → recusado", Regras.comoNumero("   "), null);
conferir("null → recusado", Regras.comoNumero(null), null);
conferir("undefined → recusado", Regras.comoNumero(undefined), null);
conferir("\"abc\" → recusado", Regras.comoNumero("abc"), null);
conferir("NaN → recusado", Regras.comoNumero(NaN), null);
conferir("Infinity → recusado", Regras.comoNumero(Infinity), null);
conferir("objeto → recusado", Regras.comoNumero({}), null);

console.log("\nnumero() — env manda, mas só se disser alguma coisa");

var ENV = "JOOM_TESTE_CORTE";
var CHAVE = "chaveQueNaoExisteNoArquivo";   /* isola do config/regras.json real */
var original = process.env[ENV];

function comEnv(valor) {
  if (valor === undefined) delete process.env[ENV];
  else process.env[ENV] = valor;
  return Regras.numero(ENV, CHAVE, 25);
}

try {
  conferir("sem env → o padrão", comEnv(undefined), 25);
  conferir("env \"30\" → 30", comEnv("30"), 30);
  conferir("env \"0\" → 0, e não o padrão", comEnv("0"), 0);

  /* O DEFEITO: antes isto devolvia NaN e desligava os dois cortes de uma vez. */
  conferir("env VAZIA → o padrão, nunca NaN", comEnv(""), 25);
  conferir("env só com espaços → o padrão", comEnv("   "), 25);
  conferir("env \"abc\" → o padrão", comEnv("abc"), 25);
  conferir("env \"1,5\" → o padrão (não 1)", comEnv("1,5"), 25);

  /* A prova de que o estrago era esse: com NaN, comparar é sempre falso, então
     o corte não corta ninguém. Se algum dia isto voltar a devolver NaN, a linha
     abaixo denuncia o efeito, e não só a causa. */
  var corte = comEnv("");
  conferir("e o corte realmente corta (10 < corte)", 10 < corte, true);
  conferir("e deixa passar quem deve (40 < corte)", 40 < corte, false);
} finally {
  if (original === undefined) delete process.env[ENV];
  else process.env[ENV] = original;
}

console.log("\ncomoBool — a mesma tabela que o instalador usa");

["1", "true", "sim", "on", "yes", "QUALQUER"].forEach(function (v) {
  conferir("\"" + v + "\" → liga", Regras.comoBool(v), true);
});
["0", "false", "nao", "não", "off"].forEach(function (v) {
  conferir("\"" + v + "\" → desliga", Regras.comoBool(v), false);
});
conferir("vazio → não opina", Regras.comoBool(""), null);
conferir("undefined → não opina", Regras.comoBool(undefined), null);


/* ============================================================
   O PADRÃO DO FRAMEWORK MORA NUM ARQUIVO SÓ

   Achado em 24/08/2026: config/regras.json era versionado E editado pela aba
   Regras do painel. Numa sessão de 12/08 o minVisitasDia foi baixado de 10
   para 5 pela aba, o arquivo entrou num commit, e o corte de UMA máquina virou
   o corte de todo mundo que baixou v1.0.0, v1.1.0 e v1.1.1.

   Ninguém percebeu porque o código continuou dizendo 10 — em dois lugares. Não
   havia divergência VISÍVEL: quem lia o código concluía 300 visitas/30d, quem
   instalava recebia 150, e as duas leituras eram defensáveis.

   Agora o arquivo de quem opera não é versionado e o padrão é
   config/regras.padrao.json. Os casos abaixo existem para que o par não possa
   se separar de novo em silêncio.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var cp = require("child_process");
var RAIZ = path.join(__dirname, "..");

console.log("\nconfig/regras.padrao.json — o padrão do framework");

var CHAVES = ["minContribuicaoPct", "minVisitasDia", "maxFornecedoresPorCard",
  "exigirVisaoAprovada", "refinoVisao", "modeloVisao"];

var padrao = Regras.padrao();
conferir("o arquivo existe e é JSON válido", Object.keys(padrao).length > 0, true);
CHAVES.forEach(function (k) {
  conferir("tem a chave " + k, padrao[k] !== undefined, true);
});

/* Cada chave precisa da nota "_" que a explica: é ela que o server copia para o
   config/regras.json na primeira gravação, e sem ela o cliente abre o arquivo e
   vê seis números sem contexto. */
CHAVES.forEach(function (k) {
  conferir("tem a nota _" + k, typeof padrao["_" + k] === "string" && padrao["_" + k].length > 20, true);
});

console.log("\nzona livre fora do git — o arquivo de quem opera não é versionado");

var versionados = cp.execSync("git ls-files config/", { cwd: RAIZ, encoding: "utf8" })
  .split("\n").map(function (s) { return s.trim(); }).filter(Boolean);

/* os caminhos vêm do leitor, que os pede ao nucleo/config.js — a trava
   testar-config.js reprova caminho de config/ montado à mão */
function noIndice(arq) { return path.relative(RAIZ, arq).replace(/\\/g, "/"); }
conferir("config/regras.json NÃO está versionado", versionados.indexOf(noIndice(Regras.ARQ)) < 0, true);
conferir("config/regras.padrao.json ESTÁ versionado", versionados.indexOf(noIndice(Regras.ARQ_PADRAO)) >= 0, true);

console.log("\núltimo recurso do código × padrão versionado — têm de bater");

/* Varre as chamadas Regras.numero("ENV", "chave", N) e Regras.booleano(...) de
   todo o projeto. O terceiro argumento é o último recurso: se ele discordar do
   arquivo versionado, voltamos ao caso de 12/08 — dois padrões, e o vencedor
   depende de o arquivo existir ou não. */
function jsDoProjeto(dir, saida) {
  saida = saida || [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    if (e.name === "node_modules" || e.name.charAt(0) === "." || e.name === "dados" || e.name === "_work" || e.name === "_lixo") return;
    var p = path.join(dir, e.name);
    if (e.isDirectory()) jsDoProjeto(p, saida);
    else if (/\.js$/.test(e.name)) saida.push(p);
  });
  return saida;
}

var CHAMADA = /Regras\.(numero|booleano)\(\s*"[^"]*"\s*,\s*"([^"]+)"\s*,\s*([^)]+)\)/g;
var achadas = 0;

jsDoProjeto(RAIZ).forEach(function (p) {
  var rel = path.relative(RAIZ, p).split(path.sep).join("/");
  if (/^scripts\/testar-/.test(rel)) return;          /* travas usam chaves inventadas */
  var src = fs.readFileSync(p, "utf8");
  var m;
  CHAMADA.lastIndex = 0;
  while ((m = CHAMADA.exec(src)) !== null) {
    var chave = m[2], bruto = m[3].trim();
    if (padrao[chave] === undefined) continue;        /* chave de teste, não é regra */
    var valor;
    try { valor = JSON.parse(bruto); } catch (e) { continue; }   /* não é literal */
    achadas++;
    conferir(rel + " → " + chave + " = " + JSON.stringify(valor) +
      " (padrão diz " + JSON.stringify(padrao[chave]) + ")", valor, padrao[chave]);
  }
});

conferir("achou chamadas para conferir (a varredura não ficou cega)", achadas > 0, true);

console.log("\nsem config/regras.json — o cliente recém-instalado recebe o padrão");

/* Prova de verdade, num diretório isolado: só o nucleo/ e o padrão versionado,
   sem o arquivo de quem opera. O padrão isolado é ESCRITO com valores próprios
   (77, 88) porque os do projeto agora são iguais ao último recurso do código —
   comparar com eles seria comparar o teste consigo mesmo, e um fallback
   quebrado passaria. */
/* O regras.js pede os caminhos ao nucleo/config.js desde 01/10/2026: a pasta
   isolada leva os dois, e o caminho do padrão vem do par, não escrito aqui. */
function isolar(prefixo) {
  var dir = fs.mkdtempSync(path.join(require("os").tmpdir(), prefixo));
  fs.mkdirSync(path.join(dir, "nucleo"));
  fs.mkdirSync(path.join(dir, "config"));
  ["regras.js", "config.js"].forEach(function (n) {
    fs.copyFileSync(path.join(RAIZ, "nucleo", n), path.join(dir, "nucleo", n));
  });
  return { dir: dir, par: require(path.join(dir, "nucleo", "config.js")).par("regras") };
}

var isolada = isolar("regras-");
var tmp = isolada.dir;
try {
  fs.writeFileSync(isolada.par.ARQ_PADRAO, JSON.stringify({
    minVisitasDia: 77, minContribuicaoPct: 88, refinoVisao: true, modeloVisao: "modelo-do-padrao"
  }), "utf8");

  var Isolado = require(path.join(tmp, "nucleo", "regras.js"));
  conferir("sem regras.json, minVisitasDia vem do padrão (77, não o último recurso 5)",
    Isolado.numero("JOOM_NAO_EXISTE_1", "minVisitasDia", 5), 77);
  conferir("sem regras.json, minContribuicaoPct vem do padrão (88, não 25)",
    Isolado.numero("JOOM_NAO_EXISTE_2", "minContribuicaoPct", 25), 88);
  conferir("sem regras.json, refinoVisao vem do padrão (true, não o último recurso false)",
    Isolado.booleano("JOOM_NAO_EXISTE_3", "refinoVisao", false), true);
  conferir("sem regras.json, modeloVisao vem do padrão",
    Isolado.modeloVisao(), "modelo-do-padrao");

  /* e a env continua ganhando de tudo, inclusive do padrão */
  process.env.JOOM_NAO_EXISTE_1 = "3";
  conferir("a env ainda ganha do padrão", Isolado.numero("JOOM_NAO_EXISTE_1", "minVisitasDia", 5), 3);
  delete process.env.JOOM_NAO_EXISTE_1;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log("\ngarantir() — o arquivo de quem opera nasce, e o aviso diz por quê");

/* Este caso existe por um estrago REAL, e não por hipótese: ao puxar o commit
   que tirou config/regras.json do índice, o git APAGOU o arquivo do disco desta
   máquina, com o refinoVisao ligado nele. Quem só olha o git status vê "limpo"
   e não vê que uma configuração sumiu. */
var isoladaG = isolar("garantir-");
var tmpG = isoladaG.dir;
try {
  fs.writeFileSync(isoladaG.par.ARQ_PADRAO,
    JSON.stringify({ minVisitasDia: 41, _minVisitasDia: "a nota que explica" }), "utf8");

  var G = require(path.join(tmpG, "nucleo", "regras.js"));
  var ARQ_G = isoladaG.par.ARQ;
  conferir("o regras.js isolado lê o par que o config.js monta", G.ARQ, ARQ_G);

  var ditas = [];
  var criou = G.garantir(function (l) { ditas.push(l); });

  conferir("criou o arquivo que não existia", criou, true);
  conferir("e ele está no disco", fs.existsSync(ARQ_G), true);
  conferir("com o valor do padrão", JSON.parse(fs.readFileSync(ARQ_G, "utf8")).minVisitasDia, 41);
  conferir("e com a nota que explica a regra",
    JSON.parse(fs.readFileSync(ARQ_G, "utf8"))._minVisitasDia, "a nota que explica");

  /* O aviso é metade do conserto: sem ele, a pessoa vê os cortes mudarem e não
     tem como ligar isso ao git.

     MAS O AVISO NÃO É O MESMO PARA TODO MUNDO. Dois usuários novos, testando
     a release limpa em 27/08/2026, leram "se você tinha ajustes aí e eles
     sumiram, foi o git" na PRIMEIRA execução — e os dois registraram o mesmo
     susto, com as mesmas palavras: "eu acabei de instalar". Para quem nunca
     teve ajuste, esse aviso inventa uma perda.

     O que separa os dois é `dados/pedidos` em disco: quem já usou tem busca
     guardada; quem extraiu o zip agora, não. */
  conferir("avisou alguma coisa", ditas.length > 0, true);
  conferir("na instalação NOVA, o aviso não fala de git",
    ditas.join(" ").indexOf("git") >= 0, false);
  conferir("e diz o que fazer com os cortes",
    /aba Regras/i.test(ditas.join(" ")), true);

  /* Agora o outro caso: quem ATUALIZOU uma cópia que já rodou busca. Para
     essa pessoa a frase do git é verdadeira e necessária — foi ela que
     realmente perdeu ajuste. */
  try { fs.unlinkSync(ARQ_G); } catch (e) {}
  fs.mkdirSync(path.join(path.dirname(path.dirname(ARQ_G)), "dados", "pedidos"), { recursive: true });
  var ditasQuemAtualizou = [];
  G.garantir(function (l) { ditasQuemAtualizou.push(l); });
  conferir("quem já usou continua sendo avisado sobre o git",
    ditasQuemAtualizou.join(" ").indexOf("git") >= 0, true);

  /* Segunda chamada: quem já tem arquivo não pode ter o ajuste sobrescrito. */
  fs.writeFileSync(ARQ_G, JSON.stringify({ minVisitasDia: 3 }), "utf8");
  var ditas2 = [];
  var criou2 = G.garantir(function (l) { ditas2.push(l); });
  conferir("com arquivo no lugar, não mexe", criou2, false);
  conferir("e o ajuste de quem opera continua lá",
    JSON.parse(fs.readFileSync(ARQ_G, "utf8")).minVisitasDia, 3);
  conferir("e não fala à toa", ditas2.length, 0);
} finally {
  fs.rmSync(tmpG, { recursive: true, force: true });
}

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("Uma regra mal lida não avisa: ela deixa o corte passar todo mundo.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · regra mal escrita não desliga o corte.");
