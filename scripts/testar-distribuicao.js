/* ============================================================
   testar-distribuicao.js — TRAVA: o que não pode viajar junto com o projeto

       node scripts/testar-distribuicao.js

   POR QUE ESTA TRAVA EXISTE
   O Joom Pulse deixou de ser a pasta onde o time trabalha e virou algo que
   outra pessoa baixa e instala. A partir daí, TODO arquivo versionado é um
   arquivo distribuído — e a LICENSE, condição 2, é explícita sobre o limite:

     "Os dados que o software coleta e apresenta — preços, fornecedores,
      métricas de mercado — pertencem às suas fontes originais e chegam a você
      pela sua própria assinatura. Esta licença não concede direito de
      redistribuí-los."

   Medido em 13/08/2026, antes desta trava: o `data.js` versionado carregava
   19 produtos do Mercado Livre e 296 fornecedores da JoomPro, cada um com URL
   do produto, imagem do CDN e preço de custo por variante. Na `main`, outros
   189 arquivos com 874 produtos JoomPro. Nada disso era intencional: os
   arquivos nasceram quando o projeto era interno, e ninguém reparou que a
   natureza deles mudou quando o destino mudou.

   É um erro que não dá sintoma. O painel funciona igual, o teste passa, o
   cliente não reclama — e o dado de terceiro já saiu de casa.

   O QUE ELA CONFERE
   Que o dado de busca não está no índice do git, e que o arquivo de
   demonstração é mesmo inventado. Ela olha o ÍNDICE (git ls-files), não o
   disco: o que está em disco é do usuário e pode ser o que ele quiser.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var falhas = [];

function conferir(nome, ok, detalhe) {
  if (ok) { console.log("  ok   " + nome); return; }
  console.log("  FALHA " + nome + (detalhe ? " — " + detalhe : ""));
  falhas.push(nome);
}

console.log("trava de distribuição — o que não pode viajar junto\n");

/* O índice do git, que é a lista do que seria distribuído. */
var versionados;
try {
  versionados = childProcess.execSync("git ls-files", { cwd: RAIZ, encoding: "utf8" })
    .split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
} catch (e) {
  console.error("não deu para ler o índice do git: " + e.message);
  process.exit(1);
}

console.log("  " + versionados.length + " arquivos versionados\n");

/* ---- 1. o dado da busca não é distribuído ---- */

conferir("data.js não está versionado",
  versionados.indexOf("data.js") < 0,
  "é o painel montado da SUA busca: produtos do ML e fornecedores da JoomPro com custo");

var dadosVersionados = versionados.filter(function (f) {
  return /^dados\//.test(f) && f !== "dados/.gitkeep";
});
conferir("dados/ não está versionado (só o .gitkeep)",
  dadosVersionados.length === 0,
  dadosVersionados.length + " arquivo(s): " + dadosVersionados.slice(0, 3).join(", "));

var saidaAntiga = versionados.filter(function (f) {
  return /^(resultados|calculado|detalhes|fila|pedidos|pre-analise)\//.test(f);
});
conferir("nenhuma saída de esteira na raiz do repositório",
  saidaAntiga.length === 0,
  saidaAntiga.length + " arquivo(s): " + saidaAntiga.slice(0, 3).join(", "));

var credenciais = versionados.filter(function (f) {
  return /(^|\/)(sessao|sessao-pulse|pool-sessoes|ml-conta)\.json$/i.test(f);
});
conferir("nenhuma credencial versionada", credenciais.length === 0, credenciais.join(", "));

/* ---- 2. o demo é mesmo inventado ---- */

var demo = path.join(RAIZ, "data.demo.js");
conferir("data.demo.js existe (é o painel do primeiro minuto)", fs.existsSync(demo),
  "sem ele, quem instala abre o painel vazio — rode: node scripts/montar-demo.js");

if (fs.existsSync(demo)) {
  var texto = fs.readFileSync(demo, "utf8");

  /* Cada padrão aqui é uma marca de dado que veio de fora. Um demo que os
     contenha não é demo: é busca real com outro nome. */
  var marcas = [
    { nome: "id de anúncio do Mercado Livre", re: /\bMLB\d{6,}\b/ },
    { nome: "imagem do CDN da JoomPro", re: /joomprocdn/i },
    { nome: "imagem do CDN do Mercado Livre", re: /mlstatic/i },
    { nome: "productId da JoomPro (24 hex)", re: /"productId"\s*:\s*"[0-9a-f]{24}"/i },
    { nome: "link de produto da JoomPro", re: /\/pt-br\/products\// }
  ];

  marcas.forEach(function (m) {
    var achou = m.re.exec(texto);
    conferir("o demo não tem " + m.nome, !achou,
      achou ? "achei " + JSON.stringify(String(achou[0]).slice(0, 40)) : "");
  });
}

/* ---- 3. o .gitignore continua guardando a porta ---- */

var ignore = "";
try { ignore = fs.readFileSync(path.join(RAIZ, ".gitignore"), "utf8"); } catch (e) {}
conferir(".gitignore cobre data.js", /^data\.js\s*$/m.test(ignore),
  "sem a linha, a próxima busca oferece o data.js real para commit");
conferir(".gitignore cobre dados/", /^dados\/\*\s*$/m.test(ignore));

/* ---- 4. a zona livre de quem opera não viaja; o padrão dela, sim ---- */

/* Mesmo par do data.js/data.demo.js logo acima, e pela mesma razão. Quando
   config/regras.json era versionado, o corte de UMA máquina (minVisitasDia
   baixado de 10 para 5 pela aba Regras em 12/08/2026) pegou carona num commit
   e virou o corte de todo mundo que baixou v1.0.0, v1.1.0 e v1.1.1.

   O conserto ficou no regras.json e não chegou aos irmãos: o custos.json e o
   pesos.json, gravados pela Memória de custos e pelo seletor de peso do card,
   seguiram versionados até 01/10/2026. Quem descompactava a release nova por
   cima perdia o imposto e os pesos que tinha informado — a margem seguinte
   saía com o imposto de fábrica, sem erro nenhum. E o pre-analise.json, que o
   cliente ajusta à mão, ficou versionado mais um pouco como "exceção nomeada"
   desta trava — com a mesma perda: o limiar do Pulse Index voltava ao de
   fábrica na release seguinte.

   Por isso o caminho de todo par é o que o nucleo/config.js monta — o único
   lugar que o monta —, e a lista é a dos quatro pares de hoje mais qualquer
   `.padrao.json` versionado. O .gitignore é perguntado ao git
   (`check-ignore`), não lido por regex. */
var Config = require(path.join(RAIZ, "nucleo", "config.js"));
var NOMES = { regras: true, custos: true, pesos: true, "pre-analise": true };
versionados.forEach(function (f) {
  var m = /^config\/(.+)\.padrao\.json$/.exec(f);
  if (m) NOMES[m[1]] = true;
});
var PARES = Object.keys(NOMES).sort().map(function (n) {
  var p = Config.par(n);
  return { local: p.ARQ, padrao: p.ARQ_PADRAO };
});

/* e os leitores leem esses mesmos arquivos, e não outros com o mesmo nome */
var Regras = require(path.join(RAIZ, "nucleo", "regras.js"));
var Custos = require(path.join(RAIZ, "nucleo", "custos.js"));
conferir("os leitores de regras e de custos usam os caminhos do nucleo/config.js",
  Regras.ARQ === Config.par("regras").ARQ && Regras.ARQ_PADRAO === Config.par("regras").ARQ_PADRAO &&
  Custos.ARQ_CUSTOS === Config.par("custos").ARQ && Custos.ARQ_PESOS === Config.par("pesos").ARQ,
  "um leitor montando o próprio caminho volta a ser o lugar onde o conserto não chega");

function relativo(p) { return path.relative(RAIZ, p).replace(/\\/g, "/"); }

function ignorado(rel) {
  try {
    childProcess.execFileSync("git", ["check-ignore", "-q", "--no-index", rel], { cwd: RAIZ, stdio: "ignore" });
    return true;   /* sai 0 quando alguma regra do .gitignore cobre o caminho */
  } catch (e) {
    return false;
  }
}

PARES.forEach(function (par) {
  var local = relativo(par.local), padrao = relativo(par.padrao);
  conferir(".gitignore cobre " + local, ignorado(local),
    "sem a linha, o ajuste de UMA máquina é oferecido para commit e vira o padrão de todos");
  conferir(local + " não está versionado", versionados.indexOf(local) < 0,
    "é de quem opera: no pacote, a release seguinte descompactada por cima apaga o ajuste — " +
    "o que fica no git é o " + padrao);
  conferir(padrao + " está versionado (é o que o pacote leva)", versionados.indexOf(padrao) >= 0,
    "sem ele quem instala não tem ponto de partida");
});

/* A CLASSE, sem exceção: config/ é a zona que o cliente ajusta (na tela ou à
   mão), e tudo que se ajusta tem de sobreviver à atualização. Arquivo novo em
   config/ nasce como `.padrao.json` + o de quem opera, lidos pelo
   nucleo/config.js. Até 01/10/2026 o pre-analise.json era a exceção nomeada
   aqui — e a exceção era exatamente a perda que a regra existe para impedir. */
var configSemPar = versionados.filter(function (f) {
  return /^config\//.test(f) && !/\.padrao\.json$/.test(f);
});
conferir("todo arquivo versionado em config/ é um padrão (.padrao.json)", configSemPar.length === 0,
  configSemPar.join(", ") + " — config/ é o que quem opera ajusta, e a release seguinte descompactada " +
  "por cima apagaria o ajuste: versione o padrão (git mv para .padrao.json), ignore o arquivo e leia " +
  "os dois pelo nucleo/config.js");

console.log("");
if (falhas.length) {
  console.log(falhas.length + " falha(s): " + falhas.join(", "));
  console.log("");
  console.log("Todo arquivo versionado é um arquivo distribuído. Preço, fornecedor e");
  console.log("métrica de mercado pertencem às fontes originais (LICENSE, condição 2) e");
  console.log("não podem ir junto. Para tirar do índice sem apagar do disco:");
  console.log("");
  console.log("    git rm --cached <arquivo>");
  console.log("");
  console.log("O painel do primeiro minuto sai do data.demo.js (node scripts/montar-demo.js),");
  console.log("que o server.js entrega quando não existe data.js em disco.");
  process.exit(1);
}
console.log("ok — nada de dado de terceiro no que seria distribuído.");
