/* ============================================================
   testar-config.js — TRAVA: todo arquivo de config/ é um par, e um lugar só
   monta o caminho

       node scripts/testar-config.js

   POR QUE ESTA TRAVA EXISTE
   Os arquivos de config/ saíram do git um de cada vez: o regras.json em
   24/08/2026, custos e pesos em 01/10/2026 — e a cada vez o conserto ficou no
   caso e não chegou ao irmão. O config/pre-analise.json (limiares e pesos do
   Pulse Index, que o cliente ajusta à mão) seguiu versionado. Medido num
   clone descartável em 01/10/2026, com o próprio pre-analise.js --rehtml:

     - `veredito.forte` baixado à mão de 70 para 55: um Pulse 60 sai "forte";
     - a release seguinte descompactada por cima devolve o limiar a 70, e o
       mesmo Pulse 60 volta a sair "vale olhar" — sem aviso nenhum;
     - no clone, o `git pull` de um commit que mexe no arquivo é RECUSADO.

   Desde então todo arquivo de config/ é um par (`<nome>.padrao.json` no git e
   no pacote, `<nome>.json` de quem opera, fora dos dois), e o caminho é
   montado num lugar só: o nucleo/config.js.

   O QUE ELA CONFERE
   1. Que nenhum .js monta o caminho de um arquivo de config/ por fora do
      nucleo/config.js — para TODOS os nomes que existem em config/, não só os
      de hoje. O detector é provado contra amostras antes da varredura.
   2. A junção profunda: padrão por baixo, o de quem opera por cima, objeto
      com objeto junta, o resto é o de quem opera.
   3. O par do pre-analise numa pasta descartável, e a migração de quem já
      tinha o arquivo versionado — release e clone, alterado e intocado.
   4. A ponta da corrente: o pre-analise.js de verdade, numa pasta descartável,
      recalcula o veredito com o limiar de quem opera, e a release seguinte
      descompactada por cima não o desfaz.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var Config = require(path.join(RAIZ, "nucleo", "config.js"));

var erros = 0;
var casos = 0;

function conferir(nome, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (ok) { console.log("  ok   " + nome); return true; }
  erros++;
  console.log("  FALHA " + nome);
  console.log("        esperado: " + JSON.stringify(esperado));
  console.log("        obtido:   " + JSON.stringify(obtido));
  return false;
}

function lerObjeto(arq) {
  return JSON.parse(fs.readFileSync(arq, "utf8").replace(/^\uFEFF/, ""));
}

function apagar(p) {
  try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
}

console.log("trava de config/ — todo arquivo é um par, e um lugar só monta o caminho\n");

/* ═════════════ 1. só o nucleo/config.js monta o caminho ═════════════ */

console.log("1. ninguém monta caminho de config/ por fora do nucleo/config.js");

/* Os nomes saem da pasta, não desta lista: um arquivo novo em config/ entra
   na varredura no dia em que nasce. */
var NOMES = {};
fs.readdirSync(path.join(RAIZ, "config")).forEach(function (n) {
  var m = /^(.+?)(\.padrao)?\.json$/.exec(n);
  if (m) NOMES[m[1]] = true;
});
var nomes = Object.keys(NOMES).sort();
conferir("a pasta config/ tem os quatro pares de hoje",
  ["custos", "pesos", "pre-analise", "regras"].every(function (n) { return NOMES[n]; }), true);

/* Um literal de string que É um caminho para um desses arquivos — sem espaço
   dentro. "limiares em config/pre-analise.json." numa mensagem é texto para
   quem lê e continua permitido; "pre-analise.json" num path.join é caminho. */
function escapar(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
var ARQUIVOS = "(?:" + nomes.map(escapar).join("|") + ")(?:\\.padrao)?\\.json";
var CAMINHO = new RegExp("([\"'`])([^\"'`\\s]*" + ARQUIVOS + ")\\1", "g");

function semComentarios(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:\\"'`])\/\/[^\n]*/g, "$1");
}

function caminhosMontados(src) {
  var achados = [];
  var limpo = semComentarios(src);
  var m;
  CAMINHO.lastIndex = 0;
  while ((m = CAMINHO.exec(limpo))) achados.push(m[2]);
  return achados;
}

/* As amostras são montadas por partes para este arquivo não se acusar. */
var J = ".json";
conferir("o detector acha o path.join que o pre-analise.js usava",
  caminhosMontados('var c = lerJson(path.join(RAIZ, "config", "pre-analise' + J + '"));').length, 1);
conferir("acha os quatro nomes, inclusive o padrão",
  caminhosMontados('a("regras' + J + '"); b("config/custos.padrao' + J + '"); c(`pesos' + J + '`); d(\'pre-analise.padrao' + J + '\')').length, 4);
conferir("acha o caminho com interpolação",
  caminhosMontados("var b = `${RAIZ}/config/regras" + J + "`;").length, 1);
conferir("NÃO acusa mensagem que só cita o arquivo",
  caminhosMontados('log("limiares em config/pre-analise' + J + '. Ajuste lá.");').length, 0);
conferir("NÃO acusa o caminho dentro de comentário",
  caminhosMontados('/* path.join(RAIZ, "config", "regras' + J + '") */\n// "pesos' + J + '"\nvar x = 1;').length, 0);
conferir("NÃO acusa outro .json qualquer",
  caminhosMontados('ler(path.join(RAIZ, "dados", "fila", "visitas' + J + '"));').length, 0);

/* Os .js que o git conhece, e os novos que ele ainda não conhece: um script
   recém-criado é justamente o que mais provavelmente monta o caminho à mão. */
function arquivosJs() {
  try {
    return childProcess.execSync("git ls-files -co --exclude-standard -- \"*.js\"",
      { cwd: RAIZ, encoding: "utf8" })
      .split("\n").map(function (s) { return s.trim(); }).filter(Boolean)
      .filter(function (f) { return fs.existsSync(path.join(RAIZ, f)); });
  } catch (e) {
    /* pacote de release: sem .git, varre o disco */
    var lista = [];
    (function andar(dir, rel) {
      fs.readdirSync(dir, { withFileTypes: true }).forEach(function (d) {
        if (/^(node_modules|dados|\.git|_work|_lixo|_browser_profile.*)$/.test(d.name)) return;
        var r = rel ? rel + "/" + d.name : d.name;
        if (d.isDirectory()) andar(path.join(dir, d.name), r);
        else if (/\.js$/.test(d.name)) lista.push(r);
      });
    })(RAIZ, "");
    return lista;
  }
}

var DONO = "nucleo/config.js";
var foraDoDono = [];
var varridos = 0;
arquivosJs().forEach(function (f) {
  if (f.replace(/\\/g, "/") === DONO) return;
  varridos++;
  caminhosMontados(fs.readFileSync(path.join(RAIZ, f), "utf8")).forEach(function (c) {
    foraDoDono.push(f + " → \"" + c + "\"");
  });
});
conferir("nenhum dos " + varridos + " arquivos .js monta caminho de " + nomes.join(", ") +
  " por fora do " + DONO, foraDoDono, []);
if (foraDoDono.length) {
  console.log("        use require(\"../nucleo/config.js\").par(\"<nome>\") — ARQ, ARQ_PADRAO,");
  console.log("        ler(), gravar(), garantir() — ou .naRaiz(raiz).par(...) para outra pasta.");
}

/* ═════════════ 2. a junção profunda ═════════════ */

console.log("\n2. a junção: padrão por baixo, o de quem opera por cima");

var base = { a: 1, pulse: { pesos: { visitas: 0.3, novoAnel: 0.1 }, nota100: 10 }, lista: [1, 2] };
var porCima = { pulse: { pesos: { visitas: 0.5 } }, lista: [3] };
var junto = Config.juntar(base, porCima);
conferir("objeto com objeto junta chave a chave",
  junto.pulse, { pesos: { visitas: 0.5, novoAnel: 0.1 }, nota100: 10 });
conferir("o que só o padrão tem chega (o anel novo da release seguinte)", junto.pulse.pesos.novoAnel, 0.1);
conferir("lista não se mistura: vale a de quem opera", junto.lista, [3]);
conferir("e nenhum dos dois lados é alterado",
  [base.pulse.pesos.visitas, porCima.pulse.pesos.novoAnel], [0.3, undefined]);

/* ═════════════ 3. o par do pre-analise, e a migração ═════════════ */

console.log("\n3. o par do pre-analise numa pasta descartável, e quem já o tinha versionado");

function pastaDescartavel(prefixo) {
  var p = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  fs.mkdirSync(path.join(p, "config"));
  return p;
}

var REAL = Config.par("pre-analise");
var PADRAO_REAL = lerObjeto(REAL.ARQ_PADRAO);
conferir("o padrão do pacote declara os limiares do veredito",
  [typeof PADRAO_REAL.veredito.forte, typeof PADRAO_REAL.veredito.valeOlhar], ["number", "number"]);

var tmp = pastaDescartavel("joom-config-par-");
try {
  var P = Config.naRaiz(tmp).par("pre-analise");
  conferir("o arquivo de quem opera e o padrão moram em config/, lado a lado",
    [path.dirname(P.ARQ) === path.join(tmp, "config"),
     path.basename(P.ARQ_PADRAO).replace(".padrao", "") === path.basename(P.ARQ)],
    [true, true]);

  /* números próprios: comparar com os do repositório faria o teste
     concordar consigo mesmo */
  var PADRAO_TESTE = { veredito: { forte: 70, valeOlhar: 45 }, pulse: { pesos: { visitas: 0.3 } } };
  fs.writeFileSync(P.ARQ_PADRAO, JSON.stringify(PADRAO_TESTE, null, 2));
  var padraoAntes = fs.readFileSync(P.ARQ_PADRAO);

  conferir("instalação nova, antes de nascer o arquivo: vale o padrão", P.ler(), PADRAO_TESTE);
  var ditas = [];
  conferir("garantir() cria o arquivo de quem opera, com o conteúdo do padrão",
    [P.garantir(function (l) { ditas.push(l); }, "[pre-analise]", "no arquivo"), lerObjeto(P.ARQ)],
    [true, PADRAO_TESTE]);
  conferir("e diz que é seu e que a atualização não passa por cima",
    /\[pre-analise\] criei config\/pre-analise\.json/.test(ditas[0] || "") &&
    /nenhuma atualização passa por cima/.test(ditas[0] || ""), true);

  /* o ajuste à mão */
  var meu = lerObjeto(P.ARQ);
  meu.veredito.forte = 55;
  P.gravar(meu);
  conferir("o ajuste vale na leitura", P.ler().veredito.forte, 55);
  conferir("e o padrão sai byte a byte igual", fs.readFileSync(P.ARQ_PADRAO).equals(padraoAntes), true);
  conferir("garantir() de novo não sobrescreve", [P.garantir(), P.ler().veredito.forte], [false, 55]);

  /* a release seguinte, descompactada por cima: troca o padrão, e traz um anel novo */
  fs.writeFileSync(P.ARQ_PADRAO, JSON.stringify(
    { veredito: { forte: 75, valeOlhar: 45 }, pulse: { pesos: { visitas: 0.3, novoAnel: 0.05 } } }));
  conferir("release nova por cima: o limiar ajustado fica", P.ler().veredito.forte, 55);
  conferir("e o anel que só a versão nova conhece chega, dentro do objeto que a pessoa já tinha",
    P.ler().pulse.pesos.novoAnel, 0.05);
} finally {
  apagar(tmp);
}

function instalar(local, padraoNoDisco) {
  var p = pastaDescartavel("joom-config-migra-");
  var I = Config.naRaiz(p).par("pre-analise");
  if (local) fs.writeFileSync(I.ARQ, JSON.stringify(local, null, 2));
  /* a versão nova chega: o padrão do pacote em disco */
  fs.writeFileSync(I.ARQ_PADRAO, JSON.stringify(padraoNoDisco || PADRAO_REAL, null, 2));
  return { par: I, raiz: p };
}
function comForte(n) {
  var j = JSON.parse(JSON.stringify(PADRAO_REAL));
  j.veredito.forte = n;
  return j;
}

/* release, alterado: o pacote novo não traz mais o pre-analise.json */
var relAlt = instalar(comForte(55));
try {
  var avisos = [];
  relAlt.par.garantir(function (l) { avisos.push(l); });
  conferir("release, arquivo ALTERADO: descompactar por cima não o toca, e o limiar ajustado fica",
    [relAlt.par.ler().veredito.forte, avisos], [55, []]);
} finally { apagar(relAlt.raiz); }

/* release, intocado */
var relInt = instalar(PADRAO_REAL);
try {
  conferir("release, arquivo INTOCADO: segue valendo o mesmo que o padrão", relInt.par.ler(), PADRAO_REAL);
} finally { apagar(relInt.raiz); }

/* clone, intocado: o pull apaga o arquivo que saiu do índice */
var cloneInt = instalar(null);
try {
  cloneInt.par.garantir();
  conferir("clone, arquivo INTOCADO: o pull o apaga, e ele renasce do padrão",
    [fs.existsSync(cloneInt.par.ARQ), cloneInt.par.ler()], [true, PADRAO_REAL]);
} finally { apagar(cloneInt.raiz); }

/* clone, alterado: o pull é recusado; stash, pull e stash pop levam o ajuste
   para o pre-analise.padrao.json (o git vê a renomeação) */
var cloneAlt = instalar(null, comForte(55));
try {
  cloneAlt.par.garantir();
  conferir("clone, arquivo ALTERADO (stash pop): o ajuste volta para o arquivo de quem opera",
    lerObjeto(cloneAlt.par.ARQ).veredito.forte, 55);
  fs.writeFileSync(cloneAlt.par.ARQ_PADRAO, JSON.stringify(PADRAO_REAL, null, 2));   /* git checkout do padrão */
  conferir("e devolver o padrão ao do pacote já não leva o ajuste embora",
    cloneAlt.par.ler().veredito.forte, 55);
} finally { apagar(cloneAlt.raiz); }

/* ═════════════ 4. a ponta da corrente: o pre-analise.js de verdade ═════════════ */

console.log("\n4. o pre-analise.js de verdade recalcula com o limiar de quem opera");

/* Um ultimo.json mínimo: um anúncio com potencial 60 e nenhum anel medido —
   o Pulse cai no potencial, e é o limiar do veredito que decide entre
   "forte" (>= 55, o ajuste) e "vale olhar" (>= 45, abaixo dos 70 do padrão).
   O --rehtml não usa a rede: lê o que já foi coletado. */
function vereditoPeloScript(raiz) {
  var dir = path.join(raiz, "dados", "pre-analise");
  fs.mkdirSync(dir, { recursive: true });
  var fila = path.join(raiz, "dados", "fila");
  fs.mkdirSync(fila, { recursive: true });
  fs.writeFileSync(path.join(fila, "meli.json"), JSON.stringify({ pedido: "config-fixture", geradoEm: "2026-10-01T12:00:00Z" }));
  fs.writeFileSync(path.join(fila, "visitas.json"), JSON.stringify({
    pedido: "config-fixture", geradoEm: "2026-10-01T12:00:00Z",
    itens: { MLB1000000001: { visitas30d: 180 } }
  }));
  fs.writeFileSync(path.join(dir, "ultimo.json"), JSON.stringify({
    pedido: "config-fixture",
    geradoEm: "2026-10-01T12:00:00Z", palavraChave: "teste",
    anuncios: [{ id: "MLB1000000001", titulo: "Produto de teste",
      scores: { potencial: 60, potencialAjustado: 60 },
      demanda: { visitas30dAnuncio: null, visitas30dProduto: null, visitasDiaProduto: null,
        diasComDados: null, anunciosMedidos: 0, avaliacoesMes: null, nota: null,
        totalAvaliacoes: null, vendeTodoDia: false, score: null },
      qualidade: { checks: [], pendente: false, score: null },
      oportunidade: { faltantes: [], score: null } }]
  }));
  var r = childProcess.spawnSync(process.execPath, [path.join(raiz, "scripts", "pre-analise.js"), "--rehtml"],
    { cwd: raiz, encoding: "utf8", timeout: 30000 });
  var u = null;
  try { u = lerObjeto(path.join(dir, "ultimo.json")); } catch (e) { /* conferido por quem chamou */ }
  return { status: r.status, saida: (r.stdout || "") + (r.stderr || ""),
    veredito: u && u.anuncios && u.anuncios[0] ? u.anuncios[0].veredito : null };
}

var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "joom-config-script-"));
try {
  /* o que o pacote leva, e nenhum arquivo de quem opera */
  fs.cpSync(path.join(RAIZ, "nucleo"), path.join(raiz, "nucleo"), { recursive: true });
  fs.cpSync(path.join(RAIZ, "scripts"), path.join(raiz, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "config"));
  fs.readdirSync(path.join(RAIZ, "config")).forEach(function (n) {
    if (/\.padrao\.json$/.test(n)) fs.copyFileSync(path.join(RAIZ, "config", n), path.join(raiz, "config", n));
  });
  var S = Config.naRaiz(raiz).par("pre-analise");
  var padraoAntesScript = fs.readFileSync(S.ARQ_PADRAO);

  var r1 = vereditoPeloScript(raiz);
  conferir("instalação nova: o script roda só com o padrão do pacote", r1.status, 0);
  if (r1.status !== 0) console.log("        " + r1.saida.split("\n").slice(0, 4).join("\n        "));
  conferir("cria o arquivo de quem opera e diz que criou",
    [fs.existsSync(S.ARQ), /\[pre-analise\] criei config\/pre-analise\.json/.test(r1.saida)], [true, true]);
  conferir("com o limiar do padrão (70), Pulse 60 sai \"vale olhar\"", r1.veredito, "vale olhar");

  var meuScript = lerObjeto(S.ARQ);
  meuScript.veredito.forte = 55;
  fs.writeFileSync(S.ARQ, JSON.stringify(meuScript, null, 2));
  conferir("com o limiar ajustado à mão (55), o mesmo Pulse 60 sai \"forte\"",
    vereditoPeloScript(raiz).veredito, "forte");

  /* a release seguinte descompactada por cima: o padrão é regravado */
  fs.copyFileSync(REAL.ARQ_PADRAO, S.ARQ_PADRAO);
  conferir("a release seguinte por cima não desfaz o ajuste", vereditoPeloScript(raiz).veredito, "forte");
  conferir("e o script nunca escreve no padrão",
    fs.readFileSync(S.ARQ_PADRAO).equals(padraoAntesScript), true);
  var ultimoArq = path.join(raiz, "dados", "pre-analise", "ultimo.json");
  var mercadoSalvo = lerObjeto(ultimoArq);
  mercadoSalvo.modo = "mercado";
  fs.writeFileSync(ultimoArq, JSON.stringify(mercadoSalvo));
  fs.unlinkSync(path.join(raiz, "dados", "fila", "visitas.json"));
  var rehtml = childProcess.spawnSync(process.execPath, [path.join(raiz, "scripts", "pre-analise.js"), "--rehtml"], { cwd: raiz, encoding: "utf8", timeout: 30000 });
  conferir("rehtml de mercado executa sem consultar outra fila", rehtml.status, 0);
  conferir("rehtml de mercado preserva demanda medida na hora", lerObjeto(ultimoArq).anuncios[0].demanda, mercadoSalvo.anuncios[0].demanda);
  mercadoSalvo.modo = "fila";
  mercadoSalvo.anuncios[0].demanda.vendasMesEstimativa = 99;
  mercadoSalvo.anuncios[0].demanda.estimativa = { veredito: "inflada", conversaoPct: 55 };
  fs.writeFileSync(ultimoArq, JSON.stringify(mercadoSalvo));
  fs.writeFileSync(path.join(raiz, "dados", "fila", "meli.json"), JSON.stringify({ pedido: "outra-busca" }));
  fs.writeFileSync(path.join(raiz, "dados", "fila", "visitas.json"), JSON.stringify({ pedido: "outra-busca", itens: {} }));
  var antigo = childProcess.spawnSync(process.execPath, [path.join(raiz, "scripts", "pre-analise.js"), "--rehtml"], { cwd: raiz, encoding: "utf8", timeout: 30000 });
  var preservado = lerObjeto(ultimoArq).anuncios[0];
  conferir("rehtml de busca anterior executa", antigo.status, 0);
  conferir("outra fila não apaga demanda e estimativas arquivadas", preservado.demanda, mercadoSalvo.anuncios[0].demanda);
  conferir("estimativa inflada conserva fator de confiança 0,9", preservado.fatores.confianca.fator, 0.9);
  conferir("ajuste de confiança continua multiplicando o potencial", preservado.scores.potencialAjustado, Math.round(preservado.scores.potencial * preservado.fatores.categoria.fator * preservado.fatores.confianca.fator));
} finally {
  apagar(raiz);
}

console.log("");
if (erros) {
  console.error(erros + " de " + casos + " conferências falharam — um ajuste de config/ pode se " +
    "perder na próxima atualização, ou um script pode ler o arquivo errado.");
  process.exit(1);
}
console.log("config/ é de quem opera, e um lugar só monta o caminho · " + casos + " conferências");
