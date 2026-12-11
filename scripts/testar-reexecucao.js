/* ============================================================
   testar-reexecucao.js — TRAVA: rodar um passo de novo, à mão, não apaga o
   que outro passo gravou

       node scripts/testar-reexecucao.js

   POR QUE ESTA TRAVA EXISTE
   Os passos que gravam em dados/resultados/ dividem os mesmos campos, e
   rodá-los de novo à mão — que é o que o manual e as skills oferecem para
   refazer uma conferência — apagava o que outro tinha decidido. Medido em
   01/10/2026 sobre a busca real "disco de corte":

     - `node scripts/conferir-funcao.js --todos` desfez 946 dos 985 cortes do
       tema: o léxico reescrevia `cortado` de todo candidato, e o tema, numa
       rodada seguinte, pulava quem ele já tinha cortado;
     - `node scripts/conferir-tema.js` sem argumentos aplicou o termo da busca
       atual a TODO resultado em disco: 100 produtos de outras buscas
       (berloques de prata, pingente de ouro) perderam 2.252 candidatos para
       "disco de corte";
     - a conferência por foto reconferia o candidato que uma PESSOA tinha
       julgado pelo painel e sobrescrevia o veredito dela.

   A régua: rodar duas vezes dá o mesmo que rodar uma, e um passo só mexe no
   que é dele.

   O QUE ELA CONFERE
   1. Léxico e tema, na ordem da esteira, e depois reexecutados de todo jeito
      (--todos, de novo, sem argumentos): o resultado não muda.
   2. O tema só toca a busca da fila, com o termo dela — nem sem argumentos,
      nem com o id de outra busca, nem com um pedido novo ainda não processado.
   3. Um resultado que já foi estragado por uma versão antiga volta ao certo.
   4. A conferência por foto (conferir-candidatos.js) de verdade, com um CLI
      falso que aprova tudo: quem uma pessoa reprovou continua reprovado, e nem
      vai ao modelo.
   5. O mesmo para o refino antigo (refinar-visao.js, JOOM_VISAO_SIMPLES=1),
      que grava no mesmo campo.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var NL = String.fromCharCode(10);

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

function apagar(p) {
  try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
}

/* uma pasta com o código desta árvore e nenhum dado */
function projetoDescartavel(prefixo) {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  fs.cpSync(path.join(RAIZ, "scripts"), path.join(raiz, "scripts"), { recursive: true });
  fs.cpSync(path.join(RAIZ, "nucleo"), path.join(raiz, "nucleo"), { recursive: true });
  ["fila", "pedidos", "resultados"].forEach(function (d) {
    fs.mkdirSync(path.join(raiz, "dados", d), { recursive: true });
  });
  return raiz;
}

function rodar(raiz, script, args, env) {
  var r = childProcess.spawnSync(process.execPath, [path.join(raiz, "scripts", script)].concat(args || []),
    { cwd: raiz, encoding: "utf8", timeout: 60000, env: Object.assign({}, process.env, env || {}) });
  return { status: r.status, saida: (r.stdout || "") + (r.stderr || "") };
}

function gravar(arq, obj) { fs.writeFileSync(arq, JSON.stringify(obj, null, 2)); }
function ler(arq) { return JSON.parse(fs.readFileSync(arq, "utf8")); }

console.log("trava da reexecução — rodar de novo não apaga o que outro passo gravou\n");

/* ═════════════ 1-3. léxico e tema ═════════════ */

var A = "MLB2000000001", B = "MLB2000000002", VELHO = "MLB2000000009";

function montarBusca(raiz) {
  gravar(path.join(raiz, "dados", "fila", "meli.json"), {
    pedido: "P1", palavraChave: "berloque de aviao",
    produtos: [{ id: A, nome: "Berloque Avião Prata 925" }, { id: B, nome: "Berloque Avião Viagem Prata 925" }]
  });
  gravar(path.join(raiz, "dados", "pedidos", "ULTIMO.json"), { id: "P1", palavraChave: "berloque de aviao" });
  function cands(titulos) { return titulos.map(function (t, i) { return { indice: i, titulo: t, img: "x.webp" }; }); }
  gravar(path.join(raiz, "dados", "resultados", A + ".json"), { id: A, nome: "Berloque Avião Prata 925",
    candidatos: cands(["Berloque Avião Prata 925 Charm", "Berloque Cacto Prata 925", "Berloque Coração Prata 925",
      "Berloque Avião Liga de Zinco", "Berloque Unicórnio Prata 925"]) });
  gravar(path.join(raiz, "dados", "resultados", B + ".json"), { id: B, nome: "Berloque Avião Viagem Prata 925",
    candidatos: cands(["Berloque Avião Viagem Prata 925", "Berloque Sereia Prata 925",
      "Berloque Dinossauro Prata 925", "Berloque Flor Prata 925"]) });
  /* um produto de OUTRA busca ("berloque coracao"), com o corte do tema dela */
  var velho = { id: VELHO, nome: "Berloque Coração Ouro 18k",
    candidatos: cands(["Berloque Coração Ouro 18k Liso", "Berloque Coração Vazado Ouro 18k",
      "Berloque Coração com Avião Ouro 18k", "Berloque Estrela Ouro 18k"]),
    temaConferido: { termo: "berloque coracao", cortados: 1, de: 4 } };
  velho.candidatos[3].temaOk = false; velho.candidatos[3].funcao = "lixo"; velho.candidatos[3].cortado = true;
  velho.candidatos[3].funcaoPor = "tema:coracao";
  [0, 1, 2].forEach(function (i) { velho.candidatos[i].temaOk = true; });
  gravar(path.join(raiz, "dados", "resultados", VELHO + ".json"), velho);
}

/* o que importa de cada candidato: o que o léxico e o tema decidiram */
function estado(raiz, ids) {
  var out = {};
  ids.forEach(function (id) {
    out[id] = ler(path.join(raiz, "dados", "resultados", id + ".json")).candidatos.map(function (c) {
      return [c.funcao, c.cortado === true, c.temaOk === undefined ? null : c.temaOk];
    });
  });
  return out;
}

var raiz = projetoDescartavel("joom-reexecucao-");
try {
  montarBusca(raiz);
  var velhoAntes = fs.readFileSync(path.join(raiz, "dados", "resultados", VELHO + ".json"), "utf8");

  console.log("1. léxico e tema, na ordem da esteira, e reexecutados à mão");
  rodar(raiz, "conferir-funcao.js", [A, B]);
  rodar(raiz, "conferir-tema.js", [A, B]);
  var umaVez = estado(raiz, [A, B]);
  var cortesTema = 0, lixoLexico = 0;
  [A, B].forEach(function (id) {
    ler(path.join(raiz, "dados", "resultados", id + ".json")).candidatos.forEach(function (c) {
      if (c.temaOk === false && c.cortado) cortesTema++;
      else if (c.cortado) lixoLexico++;
    });
  });
  conferir("a esteira cortou pelo tema e pelo léxico (a trava não mede o vazio)",
    [cortesTema > 0, lixoLexico > 0], [true, true]);

  rodar(raiz, "conferir-funcao.js", ["--todos"]);
  conferir("conferir-funcao --todos depois do tema: os cortes do tema ficam", estado(raiz, [A, B]), umaVez);
  rodar(raiz, "conferir-funcao.js", [A, B]);
  conferir("e rodar o léxico de novo dá o mesmo", estado(raiz, [A, B]), umaVez);
  rodar(raiz, "conferir-funcao.js", [A, B]);
  rodar(raiz, "conferir-tema.js", [A, B]);
  conferir("a dupla léxico + tema rodada outra vez inteira dá o mesmo que uma vez", estado(raiz, [A, B]), umaVez);
  var velhoDepoisLexico = ler(path.join(raiz, "dados", "resultados", VELHO + ".json")).candidatos[3];
  conferir("o --todos do léxico também mantém o corte do tema da OUTRA busca",
    [velhoDepoisLexico.funcao, velhoDepoisLexico.cortado], ["lixo", true]);

  console.log("\n2. o tema só toca a busca da fila, com o termo dela");
  /* o arquivo da outra busca já foi regravado pelo --todos do léxico (que é
     dele fazer); daqui em diante, o tema não pode tocá-lo */
  velhoAntes = fs.readFileSync(path.join(raiz, "dados", "resultados", VELHO + ".json"), "utf8");
  var semArgs = rodar(raiz, "conferir-tema.js", []);
  conferir("sem argumentos: a busca da fila não muda", estado(raiz, [A, B]), umaVez);
  conferir("e o resultado da outra busca sai byte a byte igual",
    fs.readFileSync(path.join(raiz, "dados", "resultados", VELHO + ".json"), "utf8") === velhoAntes, true);
  var comId = rodar(raiz, "conferir-tema.js", [VELHO]);
  conferir("com o id de outra busca: recusa, e diz por quê",
    [fs.readFileSync(path.join(raiz, "dados", "resultados", VELHO + ".json"), "utf8") === velhoAntes,
     /fora desta busca/.test(comId.saida)], [true, true]);
  rodar(raiz, "conferir-tema.js", ["--todos"]);
  conferir("--todos quer dizer todos DESTA busca",
    fs.readFileSync(path.join(raiz, "dados", "resultados", VELHO + ".json"), "utf8") === velhoAntes, true);
  /* um pedido novo foi registrado e ainda não processado: a fila é a antiga */
  gravar(path.join(raiz, "dados", "pedidos", "ULTIMO.json"), { id: "P2", palavraChave: "berloque de cacto" });
  var pedidoNovo = rodar(raiz, "conferir-tema.js", []);
  conferir("com um pedido novo de outro termo: o tema usa o termo da fila",
    [estado(raiz, [A, B]), /berloque de aviao/.test(pedidoNovo.saida)], [umaVez, true]);
  conferir("(e a primeira rodada sem argumentos também disse qual termo usou)",
    /termo da busca da fila: "berloque de aviao"/.test(semArgs.saida), true);

  console.log("\n3. um resultado já estragado por uma versão antiga volta ao certo");
  var arqA = path.join(raiz, "dados", "resultados", A + ".json");
  var ra = ler(arqA);
  var estragados = 0;
  ra.candidatos.forEach(function (c) {
    if (c.temaOk === false) { c.cortado = false; c.funcao = "exato"; estragados++; }
  });
  gravar(arqA, ra);
  conferir("(estraguei " + estragados + " cortes, como o léxico antigo fazia)", estragados > 0, true);
  var cura = rodar(raiz, "conferir-tema.js", []);
  conferir("o tema reafirma os cortes e diz quantos", [estado(raiz, [A, B]), /reafirmados\s*:\s*\d+/.test(cura.saida)],
    [umaVez, true]);
} finally {
  apagar(raiz);
}

/* ═════════════ 4. o veredito de uma pessoa ═════════════ */

console.log("\n4. a conferência por foto não reconfere quem uma pessoa julgou");

var raiz2 = projetoDescartavel("joom-reexecucao-pessoa-");
var dirFaux = fs.mkdtempSync(path.join(os.tmpdir(), "joom-faux-pessoa-"));
try {
  /* o CLI falso: aprova todo candidato que aparecer no prompt, e anota quais
     índices recebeu */
  var fauxJs = path.join(dirFaux, "faux-claude.js");
  var fauxLog = path.join(dirFaux, "indices.log");
  fs.writeFileSync(fauxJs, [
    "var fs = require('fs'); var t = '';",
    "process.stdin.on('data', function (d) { t += d; });",
    "process.stdin.on('end', function () {",
    "  var linhas = t.split(String.fromCharCode(10)), saida = [], indices = [], depois = false;",
    "  linhas.forEach(function (l) {",
    "    if (/^Candidatos:/.test(l)) { depois = true; return; }",
    "    var m = depois && /^(\\d+):/.exec(l);",
    "    if (m) { indices.push(m[1]); saida.push('#' + m[1] + ' FALHA=[] DUVIDA=[] NOTA='); fs.appendFileSync(process.env.FAUX_LOG, m[1] + ' '); }",
    "  });",
    "  /* o refino antigo pede outro formato: uma linha MATCH/DIFF */",
    "  if (/MATCH=\\[/.test(t)) saida = ['MATCH=[' + indices.join(',') + '] DIFF=[]'];",
    "  process.stdout.write(saida.join(String.fromCharCode(10)));",
    "});"
  ].join(NL));
  var faux = fauxJs;
  if (process.platform === "win32") {
    faux = path.join(dirFaux, "faux-claude.cmd");
    fs.writeFileSync(faux, "@node " + JSON.stringify(fauxJs) + " %*" + String.fromCharCode(13, 10));
  } else {
    fs.writeFileSync(fauxJs, "#!" + process.execPath + NL + fs.readFileSync(fauxJs, "utf8"));
    fs.chmodSync(fauxJs, 0o755);
  }

  var P = "MLB3000000001";
  var foto = path.join(raiz2, "foto.webp");
  fs.writeFileSync(foto, "não é uma imagem, e o CLI falso não abre");
  gravar(path.join(raiz2, "dados", "fila", "fichas.json"), {
    MLB3000000001: { nome: "Berloque Avião Prata 925", oQueE: "berloque em forma de avião",
      obrigatorias: [{ item: "forma", precisa: "avião" }] }
  });
  gravar(path.join(raiz2, "dados", "resultados", P + ".json"), { id: P, nome: "Berloque Avião Prata 925",
    fotoAlvo: foto,
    candidatos: [
      { indice: 0, titulo: "Berloque Avião Prata", img: foto },
      { indice: 1, titulo: "Berloque Avião Liso", img: foto, visaoMatch: false,
        conferencia: { porPessoa: true, quando: "2026-10-01T12:00:00Z", aprovado: false } },
      { indice: 2, titulo: "Berloque Avião Charm", img: foto }
    ] });

  var conf = rodar(raiz2, "conferir-candidatos.js", [P], {
    JOOM_VISAO_CMD: faux, JOOM_VISAO_TIMEOUT_MS: "60000", JOOM_VISAO_TENTATIVAS: "1", FAUX_LOG: fauxLog
  });
  var depois = ler(path.join(raiz2, "dados", "resultados", P + ".json")).candidatos;
  var indices = "";
  try { indices = fs.readFileSync(fauxLog, "utf8"); } catch (e) { /* conferido abaixo */ }
  conferir("a conferência rodou e julgou os outros (a trava não mede o vazio)",
    [depois[0].visaoMatch, depois[2].visaoMatch], [true, true]);
  if (depois[0].visaoMatch !== true) console.log("        " + conf.saida.split(NL).slice(-6).join(NL + "        "));
  conferir("quem a pessoa reprovou continua reprovado, com a marca dela",
    [depois[1].visaoMatch, depois[1].conferencia && depois[1].conferencia.porPessoa], [false, true]);
  conferir("e nem foi ao modelo (o CLI recebeu os índices " + indices.trim() + ")",
    indices.split(" ").indexOf("1") < 0, true);

  /* O refino antigo (JOOM_VISAO_SIMPLES=1) grava no mesmo campo. Mesmo
     cenário, do zero: a foto do alvo vem do jobs.json, e ele prova antes que
     a visão enxerga (o controle). */
  console.log("\n5. o refino antigo de visão também não reconfere quem uma pessoa julgou");
  gravar(path.join(raiz2, "dados", "fila", "jobs.json"), [{ id: P, nome: "Berloque Avião Prata 925", fotos: [foto] }]);
  var r5 = ler(path.join(raiz2, "dados", "resultados", P + ".json"));
  r5.candidatos.forEach(function (c, i) {
    delete c.visaoPor;
    if (i !== 1) { delete c.visaoMatch; delete c.conferencia; }
  });
  gravar(path.join(raiz2, "dados", "resultados", P + ".json"), r5);
  try { fs.unlinkSync(fauxLog); } catch (e) { /* primeira vez */ }
  var antigo = rodar(raiz2, "refinar-visao.js", [P], {
    JOOM_VISAO_CMD: faux, JOOM_VISAO_TIMEOUT_MS: "60000", JOOM_VISAO_TENTATIVAS: "1", FAUX_LOG: fauxLog
  });
  var depois5 = ler(path.join(raiz2, "dados", "resultados", P + ".json")).candidatos;
  var indices5 = "";
  try { indices5 = fs.readFileSync(fauxLog, "utf8"); } catch (e) { /* conferido abaixo */ }
  conferir("o refino rodou e aprovou os outros (a trava não mede o vazio)",
    [depois5[0].visaoMatch, depois5[2].visaoMatch], [true, true]);
  if (depois5[0].visaoMatch !== true) console.log("        " + antigo.saida.split(NL).slice(-6).join(NL + "        "));
  conferir("quem a pessoa reprovou continua reprovado",
    [depois5[1].visaoMatch, depois5[1].conferencia && depois5[1].conferencia.porPessoa], [false, true]);
  conferir("e nem foi ao modelo (o CLI recebeu os índices " + indices5.trim() + ")",
    indices5.split(" ").indexOf("1") < 0, true);
} finally {
  apagar(raiz2);
  apagar(dirFaux);
}

console.log("");
if (erros) {
  console.error(erros + " de " + casos + " conferências falharam — reexecutar um passo à mão apaga " +
    "o que outro passo decidiu, sem aviso.");
  process.exit(1);
}
console.log("rodar de novo dá o mesmo que rodar uma vez · " + casos + " conferências");
