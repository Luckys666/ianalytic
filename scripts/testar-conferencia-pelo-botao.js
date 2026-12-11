/* ============================================================
   testar-conferencia-pelo-botao.js — TRAVA: a conferência disparada pelo
   botão "Conferir as fotos" tem trava, diz que está rodando, e confere o
   que o botão promete

       node scripts/testar-conferencia-pelo-botao.js

   POR QUE ESTA TRAVA EXISTE
   Medido em 02/10/2026 (T28), numa conferência real de 25 min disparada pelo
   botão do painel sobre uma busca já coletada:
     1. ela rodou SEM trava: `ocupada()` deu null em 222 de 222 amostras.
        Uma busca pelo terminal entraria em paralelo e as duas escreveriam
        dados/fila/, dados/resultados/ e o data.js;
     2. pela mesma causa, a tela disse "conferência interrompida — o processo
        dela não está mais rodando" a rodada inteira;
     3. o botão disse "29 produtos", e a tarefa escreveu 60 fichas e passou
        pelas 122 do fichas.json, re-julgando um produto de busca antiga.

   COMO ELA PROVA
   Uma instalação descartável (server.js, nucleo/, config/, scripts/) com um
   dado pequeno, e um CLI falso no lugar do `claude` (JOOM_VISAO_CMD) que
   anota cada chamada — de ficha ou de conferência, e de qual produto — e
   demora o bastante para a trava poder cutucar a conferência no meio:
     · uma busca pelo terminal (esteira.js) durante ela → recusada;
     · o painel (/api/progresso) durante ela → "rodando";
     · o pedido da mesma tarefa pela rota → recusado (409);
     · no fim: os produtos que receberam chamada são EXATAMENTE os que o botão
       contou — e o número do botão sai da função do próprio app.js.
   E os dois caminhos da trava: com uma busca rodando, a conferência pelo
   botão se recusa sem gastar nada; a que a coleta dispara (herdando a trava
   da esteira) segue, e não apaga a trava de quem ainda está vivo.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var http = require("http");
var cp = require("child_process");

var RAIZ = path.join(__dirname, "..");
var ServidorDeTeste = require("./servidor-de-teste.js");
var AConferir = require("../nucleo/a-conferir.js");

var TMP = fs.mkdtempSync(path.join(os.tmpdir(), "joom-botao-"));
var NL = String.fromCharCode(10);
var erros = 0, casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : NL + "         obtido:   " + JSON.stringify(obtido) +
               NL + "         esperado: " + JSON.stringify(esperado)));
}
function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function gravar(arq, obj) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, typeof obj === "string" ? obj : JSON.stringify(obj, null, 2));
}

/* ---------------- a instalação e o dado ---------------- */

function montarInstalacao(nome) {
  var inst = path.join(TMP, nome);
  fs.mkdirSync(path.join(inst, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(RAIZ, "server.js"), path.join(inst, "server.js"));
  fs.cpSync(path.join(RAIZ, "nucleo"), path.join(inst, "nucleo"), { recursive: true });
  fs.cpSync(path.join(RAIZ, "config"), path.join(inst, "config"), { recursive: true });
  fs.readdirSync(path.join(RAIZ, "scripts"))
    .filter(function (n) { return /\.js$/.test(n); })
    .forEach(function (n) { fs.copyFileSync(path.join(RAIZ, "scripts", n), path.join(inst, "scripts", n)); });

  var foto = path.join(inst, "dados", "foto.webp");
  gravar(foto, "não é uma foto de verdade: o CLI falso não abre nada");
  var D = path.join(inst, "dados");

  /* A BUSCA ATUAL: quatro produtos no painel e um cortado por margem.
       MLB1001, MLB1002   cards, sem veredito            → o botão conta
       MLB1003            card, JÁ com veredito           → não conta
       MLB1004            cortado pelo portão da identidade (semIdentidade),
                          sem veredito                    → conta
       MLB1005            da busca, cortado por MARGEM (fora do painel)
                                                          → não conta
     E MLB2001, de uma busca ANTIGA, com ficha e resultado em disco — o caso
     que a T28 re-julgou sem ninguém pedir. */
  var busca = ["MLB1001", "MLB1002", "MLB1003", "MLB1004", "MLB1005"];
  gravar(path.join(D, "fila", "meli.json"), { produtos: busca.map(function (id) { return { id: id, nome: "produto " + id }; }) });
  gravar(path.join(D, "fila", "jobs.json"), busca.map(function (id) { return { id: id, fotos: [foto] }; }));
  var fichas = {};
  busca.concat(["MLB2001"]).forEach(function (id) {
    /* desde o corte 4 (13/11/2026) a ficha fica guardada por MLB e não é
       reescrita: os produtos que o botão conta chegam SEM ficha, para a trava
       ver a ficha deles sendo escrita (e só a deles) */
    if (["MLB1001", "MLB1002", "MLB1004"].indexOf(id) < 0)
      fichas[id] = { nome: "produto " + id, oQueE: "x", obrigatorias: [{ item: "Tipo", precisa: "x" }], desejaveis: [] };
    gravar(path.join(D, "resultados", id + ".json"), {
      id: id, fotoAlvo: foto,
      candidatos: [{ indice: 0, img: foto, titulo: "c0" }, { indice: 1, img: foto, titulo: "c1" }]
    });
  });
  gravar(path.join(D, "fila", "fichas.json"), fichas);
  var card = function (id, comVeredito) {
    return { id: id, nome: "produto " + id, custo: { fornecedores: [comVeredito ? { visaoMatch: true } : {}] } };
  };
  gravar(path.join(inst, "data.js"), "window.JOOM_DATA = " + JSON.stringify({
    pedido: "P1",
    achados: [card("MLB1001"), card("MLB1002"), card("MLB1003", true)],
    semIdentidade: [card("MLB1004")]
  }) + ";");
  gravar(path.join(D, "pedidos", "ULTIMO.json"), { id: "P1", pasta: "dados/pedidos/P1" });
  gravar(path.join(D, "pedidos", "P1", "estado.json"), { fase: "rodando" });
  return inst;
}

/* ---------------- o CLI falso ---------------- */

var DIR_FAUX = path.join(TMP, "faux");
fs.mkdirSync(DIR_FAUX, { recursive: true });
var fauxJs = path.join(DIR_FAUX, "faux-claude.js");
fs.writeFileSync(fauxJs, [
  "var fs = require('fs');",
  "var prompt = '';",
  "process.stdin.on('data', function (d) { prompt += d; });",
  "process.stdin.on('end', function () {",
  "  var tipo = /conferir-tmp/.test(prompt) ? 'conferencia' : (/ficha-tmp/.test(prompt) ? 'ficha' : 'outra');",
  "  var m = prompt.match(/(MLB[0-9]+)[^A-Za-z0-9]+alvo/);",
  "  fs.appendFileSync(process.env.FAUX_LOG, JSON.stringify({ tipo: tipo, id: m ? m[1] : null }) + String.fromCharCode(10));",
  "  setTimeout(function () {",
  "    if (tipo === 'ficha') {",
  "      process.stdout.write(JSON.stringify({ oQueE: 'x', obrigatorias: [{ item: 'Tipo', precisa: 'x', porque: 'y' }], desejaveis: [] }));",
  "    } else {",
  "      var linhas = [], parte = prompt.split('Candidatos:')[1] || '';",
  "      parte.split(String.fromCharCode(10)).forEach(function (l) {",
  "        var c = l.match(/^\\s*(\\d+):/); if (c) linhas.push('#' + c[1] + ' FALHA=[] DUVIDA=[] NOTA=');",
  "      });",
  "      process.stdout.write(linhas.join(String.fromCharCode(10)));",
  "    }",
  "  }, Number(process.env.FAUX_ESPERA_MS || 0));",
  "});"
].join(NL));
var faux = fauxJs;
if (process.platform === "win32") {
  faux = path.join(DIR_FAUX, "faux-claude.cmd");
  var aspas = String.fromCharCode(34);
  fs.writeFileSync(faux, "@node " + aspas + fauxJs + aspas + " %*" + String.fromCharCode(13, 10));
} else {
  fs.writeFileSync(fauxJs, "#!" + process.execPath + NL + fs.readFileSync(fauxJs, "utf8"));
  fs.chmodSync(fauxJs, 0o755);
}

function ambiente(inst, log, extra) {
  return Object.assign({}, process.env, {
    JOOM_VISAO_CMD: faux, JOOM_VISAO_TIMEOUT_MS: "60000", JOOM_VISAO_TENTATIVAS: "1",
    JOOM_SEM_REMONTAR: "1", FAUX_LOG: log, FAUX_ESPERA_MS: "0",
    JOOM_TRAVA_DA_ESTEIRA: ""
  }, extra || {});
}
function chamadas(log) {
  try {
    return fs.readFileSync(log, "utf8").split(NL).filter(Boolean).map(function (l) { return JSON.parse(l); });
  } catch (e) { return []; }
}
function idsDe(lista, tipo) {
  var s = {};
  lista.filter(function (c) { return c.tipo === tipo && c.id; }).forEach(function (c) { s[c.id] = true; });
  return Object.keys(s).sort();
}
function lerTrava(inst) {
  try { return JSON.parse(fs.readFileSync(path.join(inst, "dados", ".esteira.lock"), "utf8")); }
  catch (e) { return null; }
}
function pedir(porta, metodo, rota, corpo) {
  return new Promise(function (ok, falha) {
    var req = http.request({ host: "127.0.0.1", port: porta, path: rota, method: metodo, agent: false,
      headers: corpo ? { "Content-Type": "application/json" } : {} }, function (res) {
      var b = "";
      res.on("data", function (d) { b += d; });
      res.on("end", function () { var j = null; try { j = JSON.parse(b); } catch (e) {} ok({ status: res.statusCode, json: j }); });
    });
    req.on("error", falha);
    if (corpo) req.write(JSON.stringify(corpo));
    req.end();
  });
}

/* o número que o BOTÃO mostra, saído da própria função do app.js */
function numeroDoBotao(dados) {
  var src = fs.readFileSync(path.join(RAIZ, "app.js"), "utf8");
  var i = src.indexOf("function estadoDaVisao(");
  var f = src.indexOf(NL + "  }" + NL, i);
  var fn = new Function("window", src.slice(i, f + 4) + NL + "return estadoDaVisao;")({ AConferir: AConferir });
  return fn(dados);
}

/* espera uma condição, com prazo; devolve se ela aconteceu */
async function ate(cond, ms) {
  var t0 = Date.now();
  while (Date.now() - t0 < ms) { if (cond()) return true; await esperar(100); }
  return cond();
}

(async function () {
  console.log("trava da conferência pelo botão — trava, tela e o que o botão promete");
  var servidor = null, filho = null, dono = null;
  try {
    /* ============ 1-3: a conferência pelo botão, cutucada no meio ============ */
    var inst = montarInstalacao("botao");
    var log = path.join(TMP, "chamadas-botao.jsonl");
    var dados = (function () { var c = {}; new Function("window", fs.readFileSync(path.join(inst, "data.js"), "utf8"))(c); return c.JOOM_DATA; })();
    var botao = numeroDoBotao(dados);

    servidor = await ServidorDeTeste.subir({ raiz: inst });
    filho = cp.spawn(process.execPath, [path.join(inst, "scripts", "conferir-ficha.js")],
      { cwd: inst, env: ambiente(inst, log, { FAUX_ESPERA_MS: "2500" }), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    var saidaFilho = "";
    filho.stdout.on("data", function (d) { saidaFilho += d; });
    filho.stderr.on("data", function (d) { saidaFilho += d; });
    var fimFilho = new Promise(function (r) { filho.on("exit", function (c) { r(c); }); });

    console.log("\n1. a conferência pelo botão toma a trava");
    var tomou = await ate(function () { var t = lerTrava(inst); return !!(t && t.pid === filho.pid); }, 15000);
    conferir("a trava é da conferência, enquanto ela roda", tomou, true);
    var t = lerTrava(inst) || {};
    conferir("e o dono diz que é a conferência (a tela distingue pela palavra visão)", /visão/.test(String(t.dono)), true);

    console.log("\n   uma busca pelo terminal, durante a conferência");
    var est = cp.spawnSync(process.execPath, [path.join(inst, "scripts", "esteira.js")],
      { cwd: inst, encoding: "utf8", env: ambiente(inst, path.join(TMP, "nao-usado.jsonl")), timeout: 60000 });
    conferir("é recusada (sai com código 1)", est.status, 1);
    conferir("com a frase da esteira, dizendo quem segura",
      /Já existe uma busca em andamento \(conferência de identidade/.test(String(est.stderr)), true);

    console.log("\n   o mesmo pedido pela rota do painel");
    var rota = await pedir(servidor.porta, "POST", "/api/tarefa", { id: "conferir-ficha" });
    conferir("é recusado na hora (409)", rota.status, 409);

    console.log("\n2. a tela, com a conferência viva");
    var prog = await pedir(servidor.porta, "GET", "/api/progresso");
    conferir("o painel diz que ela está RODANDO (não \"interrompida\")",
      prog.json && prog.json.conferencia && prog.json.conferencia.situacao, "rodando");
    conferir("(o processo da conferência estava vivo quando a tela foi perguntada)", filho.exitCode, null);

    var codigo = await fimFilho;
    console.log("\n3. o botão prometeu, a tarefa rodou");
    conferir("a conferência terminou bem", codigo, 0);
    var lista = chamadas(log);
    conferir("o botão do painel mostra 3 (2 cards + 1 cortado pelo portão, sem veredito)",
      botao && botao.faltam, 3);
    conferir("as fichas escritas são exatamente as do botão", idsDe(lista, "ficha"), botao.ids.slice().sort());
    conferir("os produtos conferidos são exatamente os do botão", idsDe(lista, "conferencia"), botao.ids.slice().sort());
    conferir("o produto da busca ANTIGA não recebeu chamada nenhuma",
      lista.filter(function (c) { return c.id === "MLB2001"; }).length, 0);
    conferir("o já julgado e o cortado por margem também não",
      lista.filter(function (c) { return c.id === "MLB1003" || c.id === "MLB1005"; }).length, 0);
    conferir("e no fim a trava foi solta", lerTrava(inst), null);
    servidor.encerrar(); servidor = null;

    /* ============ os dois caminhos da trava, com uma busca rodando ============ */
    console.log("\n4. com uma busca rodando");
    var inst2 = montarInstalacao("busca");
    /* a "esteira": um processo vivo segurando a trava, como o esteira.js faz */
    dono = cp.spawn(process.execPath, ["-e", "setTimeout(function () {}, 120000)"], { stdio: "ignore", windowsHide: true });
    gravar(path.join(inst2, "dados", ".esteira.lock"), { pid: dono.pid, dono: "esteira", em: Date.now() });

    var log2 = path.join(TMP, "chamadas-recusa.jsonl");
    var rec = cp.spawnSync(process.execPath, [path.join(inst2, "scripts", "conferir-ficha.js")],
      { cwd: inst2, encoding: "utf8", env: ambiente(inst2, log2), timeout: 60000 });
    conferir("a conferência pelo botão se recusa (código 1)", rec.status, 1);
    conferir("com a frase da esteira", /Já existe uma busca em andamento \(esteira/.test(String(rec.stderr)), true);
    conferir("sem gastar uma chamada", chamadas(log2).length, 0);
    conferir("e sem mexer na trava de quem está rodando", (lerTrava(inst2) || {}).pid, dono.pid);

    var log3 = path.join(TMP, "chamadas-herdada.jsonl");
    var her = cp.spawnSync(process.execPath, [path.join(inst2, "scripts", "conferir-ficha.js"), "MLB1001"],
      { cwd: inst2, encoding: "utf8", env: ambiente(inst2, log3, { JOOM_TRAVA_DA_ESTEIRA: String(dono.pid) }), timeout: 60000 });
    conferir("a disparada pela coleta (herda a trava da esteira) segue", her.status, 0);
    conferir("e trabalha", chamadas(log3).length > 0, true);
    conferir("e não apaga a trava da esteira, que ainda está viva", (lerTrava(inst2) || {}).pid, dono.pid);

    var log4 = path.join(TMP, "chamadas-outro.jsonl");
    var outro = cp.spawnSync(process.execPath, [path.join(inst2, "scripts", "conferir-ficha.js"), "MLB1001"],
      { cwd: inst2, encoding: "utf8", env: ambiente(inst2, log4, { JOOM_TRAVA_DA_ESTEIRA: "999999" }), timeout: 60000 });
    conferir("herdar de um pid que não é o dono da trava não vale: recusa", outro.status, 1);
    conferir("sem gastar chamada", chamadas(log4).length, 0);
  } catch (e) {
    erros++;
    console.log("  ERRO a trava parou: " + e.message + (e.saida ? NL + e.saida : ""));
  } finally {
    if (servidor) servidor.encerrar();
    try { if (filho && filho.exitCode === null) filho.kill(); } catch (e) {}
    try { if (dono) dono.kill(); } catch (e) {}
    await esperar(300);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }

  console.log("");
  console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
    : "OK: " + casos + " caso(s) — a conferência pelo botão tem trava, diz que roda e confere o que promete.");
  process.exit(erros ? 1 : 0);
})();
