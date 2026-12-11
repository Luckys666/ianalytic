/* ============================================================
   testar-conexao-medida.js — TRAVA: o cartão de Conexões diz o que MEDIU

       node scripts/testar-conexao-medida.js

   POR QUE ESTA TRAVA EXISTE
   Na busca real de 01/10/2026 o cartão da JoomPro dizia "extraída há 39 dias
   — provavelmente caiu" e oferecia o botão de renovar, com a sessão válida: a
   coleta daquela busca rodou com ela, e o `--testar` respondia "sessão
   VÁLIDA". O painel decidia pela IDADE do arquivo.

   Desde então o cartão pergunta ao servidor (nucleo/sessao-medida.js), com a
   mesma pergunta dos dois `--testar`. Esta trava cobra as três respostas, nas
   duas sessões (JoomPro e Joom Pulse), nas três pontas — o módulo, o comando
   do terminal e a rota /api/conexoes do server.js de verdade:

     arquivo velho + conta não anônima (200)   → não diz "caiu", não oferece renovar
     servidor recusa (401)                   → diz que caiu, oferece renovar
     servidor não responde                   → não afirma nem uma coisa nem outra

   Nada aqui encosta nas sessões de verdade nem na rede: a sessão é um arquivo
   inventado numa pasta temporária, e o "servidor da Joom" é um http local que
   responde o que a trava manda.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var http = require("http");
var net = require("net");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-conexao-medida-"));

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* ── a sessão inventada, com o arquivo de 39 dias atrás ── */
var DIA = 86400000;
function sessaoFalsa(nome, expira) {
  var arq = path.join(tmp, nome);
  fs.writeFileSync(arq, JSON.stringify({
    cookies: [{ name: "teste", value: "sessao-de-mentira", domain: "127.0.0.1", path: "/",
      expires: expira, httpOnly: true, secure: false, sameSite: "Lax" }],
    origins: []
  }), "utf8");
  return arq;
}
function envelhecer(arq, dias, maisSegundos) {
  var t = (Date.now() - dias * DIA) / 1000 + (maisSegundos || 0);
  fs.utimesSync(arq, t, t);
}
var SESSAO_PRO = sessaoFalsa("sessao.json", -1);
/* a da Joom Pulse com cookie que vence daqui a 30 dias: pelo arquivo, ela "vale" */
var SESSAO_PULSE = sessaoFalsa("sessao-pulse.json", Math.round(Date.now() / 1000) + 30 * 86400);
envelhecer(SESSAO_PRO, 39);
envelhecer(SESSAO_PULSE, 39);

/* ── o "servidor da Joom": responde o que a trava manda ── */
var modo = "aceita";
var chamadas = [];
var falso = http.createServer(function (req, res) {
  req.resume();
  req.on("end", function () {
    chamadas.push({ url: req.url, cookie: req.headers.cookie || "" });
    if (modo === "recusa") {
      res.writeHead(401, { "content-type": "application/json" });
      return res.end('{"type":"auth.no_token_in_header"}');
    }
    if (["/main-api/users/self", "/backend/users/selfOrAnonymous"].includes(req.url) && modo !== "erro") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ payload: { anonymous: modo === "visitante", id: "isca-nao-deve-aparecer" } }));
    }
    res.writeHead(modo === "erro" ? 503 : 404, { "content-type": "application/json" });
    res.end('{"type":"db.not_found"}');
  });
});

function portaLivre() {
  return new Promise(function (ok, erro) {
    var s = net.createServer();
    s.on("error", erro);
    s.listen(0, "127.0.0.1", function () { var p = s.address().port; s.close(function () { ok(p); }); });
  });
}
function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function pedirJson(porta, rota) {
  return new Promise(function (ok) {
    http.get({ host: "127.0.0.1", port: porta, path: rota }, function (res) {
      var s = ""; res.on("data", function (c) { s += c; });
      res.on("end", function () { try { ok(JSON.parse(s)); } catch (e) { ok(null); } });
    }).on("error", function () { ok(null); });
  });
}

/* A rota não espera a rede: a primeira resposta pode vir "verificando".
   Pergunta de novo até a medida chegar. */
async function cartoes(porta) {
  var d = null;
  for (var n = 0; n < 60; n++) {
    d = await pedirJson(porta, "/api/conexoes");
    if (d && d.joomPro && d.joomPulse && !d.joomPro.medindo && !d.joomPulse.medindo) return d;
    await esperar(250);
  }
  return d || {};
}

/* ASSÍNCRONO, e não spawnSync: o "servidor da Joom" mora NESTE processo, e um
   spawnSync congela o laço de eventos que teria de respondê-lo — o filho
   ficava sem resposta e a trava lia "sem rede" onde o servidor aceitava. */
function rodarTestar(script, env) {
  return new Promise(function (ok) {
    var filho = childProcess.spawn(process.execPath, [path.join(RAIZ, "scripts", script), "--testar"], {
      cwd: RAIZ, env: Object.assign({}, process.env, env), stdio: ["ignore", "pipe", "pipe"]
    });
    var saida = "";
    filho.stdout.on("data", function (c) { saida += c; });
    filho.stderr.on("data", function (c) { saida += c; });
    var relogio = setTimeout(function () { try { filho.kill(); } catch (e) {} }, 60000);
    filho.on("close", function (codigo) { clearTimeout(relogio); ok({ status: codigo, saida: saida }); });
  });
}

(async function () {
  var servidores = [];
  try {
    await new Promise(function (ok) { falso.listen(0, "127.0.0.1", ok); });
    var BASE = "http://127.0.0.1:" + falso.address().port;
    var FECHADA = "http://127.0.0.1:" + (await portaLivre());

    var envComum = { JOOM_PRO_SESSAO: SESSAO_PRO, JOOM_PULSE_SESSAO: SESSAO_PULSE };
    Object.keys(envComum).forEach(function (k) { process.env[k] = envComum[k]; });

    /* ═══ 1. O MÓDULO — as três respostas, e só três ═══ */
    console.log("\no módulo: aceita, recusada, sem resposta");
    var Medida;
    try { Medida = require("../nucleo/sessao-medida.js"); }
    catch (e) { Medida = null; }
    conferir("existe a pergunta ao servidor (nucleo/sessao-medida.js)", !!Medida, true);
    if (Medida) {
      process.env.JOOM_PRO_BASE = BASE;
      process.env.JOOM_PULSE_BASE = BASE;
      modo = "aceita";
      conferir("JoomPro, servidor confirma anonymous false → aceita", (await Medida.medirAgora("joompro")).estado, "aceita");
      conferir("e a pergunta levou o cookie do arquivo de sessão",
        chamadas.length > 0 && /teste=sessao-de-mentira/.test(chamadas[chamadas.length - 1].cookie), true);
      conferir("Joom Pulse, servidor confirma anonymous false → aceita", (await Medida.medirAgora("joompulse")).estado, "aceita");
      var diagnostico = await Medida.diagnosticarAgora("joompro");
      conferir("diagnóstico só expõe status, chaves e anonymous", diagnostico,
        { status: 200, chaves: ["payload"], anonymous: false });
      modo = "visitante";
      conferir("diagnóstico diferencia visitante", (await Medida.diagnosticarAgora("joompulse")).anonymous, true);
      conferir("JoomPro visitante com cookies → recusada", (await Medida.medirAgora("joompro")).estado, "recusada");
      modo = "erro";
      conferir("JoomPro 503 não prova login", (await Medida.medirAgora("joompro")).estado, "sem-resposta");
      conferir("Pulse 503 não prova login", (await Medida.medirAgora("joompulse")).estado, "sem-resposta");
      for (var servico of ["joompro", "joompulse"]) {
        for (var status of [200, 302, 403, 404, 429, 500])
          conferir(servico + " resposta genérica " + status, Medida.classificar(servico, status, {}).estado, "sem-resposta");
      }
      conferir("JoomPro sem campo anonymous não prova login", Medida.classificar("joompro", 200, {payload:{id:"ficticio"}}).estado, "sem-resposta");
      var requestCtx = await require("playwright-core").request.newContext();
      try {
        for (var servicoLogin of ["joompro", "joompulse"]) {
          var fonteLogin = fs.readFileSync(path.join(__dirname, "conectar-" + servicoLogin + ".js"), "utf8");
          var fnLogin = fonteLogin.match(/async function estaLogado\(pagina\) \{[\s\S]*?\n\}/);
          if (!fnLogin) throw new Error("não encontrou a função de login real");
          var executarLogin = new Function("require", fnLogin[0] + "; return estaLogado;")(require);
          var paginaFalsa = { context: function () { return { request: requestCtx }; } };
          modo = "aceita";
          conferir(servicoLogin + " login real aceita prova positiva", await executarLogin(paginaFalsa), true);
          modo = "visitante";
          conferir(servicoLogin + " login real recusa visitante", await executarLogin(paginaFalsa), false);
          modo = "erro";
          conferir(servicoLogin + " login real não salva após erro", await executarLogin(paginaFalsa), false);
        }
      } finally { await requestCtx.dispose(); }
      modo = "recusa";
      conferir("JoomPro, servidor responde 401 → recusada", (await Medida.medirAgora("joompro")).estado, "recusada");
      conferir("Joom Pulse, servidor responde 401 → recusada", (await Medida.medirAgora("joompulse")).estado, "recusada");
      process.env.JOOM_PRO_BASE = FECHADA;
      process.env.JOOM_PULSE_BASE = FECHADA;
      conferir("JoomPro, ninguém responde → sem-resposta", (await Medida.medirAgora("joompro")).estado, "sem-resposta");
      conferir("Joom Pulse, ninguém responde → sem-resposta", (await Medida.medirAgora("joompulse")).estado, "sem-resposta");
      conferir("diagnóstico não expõe erro de rede", await Medida.diagnosticarAgora("joompro"),
        { status: null, chaves: [], anonymous: "não medido" });
      delete process.env.JOOM_PRO_BASE;
      delete process.env.JOOM_PULSE_BASE;
    }

    /* ═══ 2. O TERMINAL — o --testar faz a mesma pergunta ═══ */
    console.log("\no --testar: a mesma pergunta, a mesma resposta");
    modo = "aceita";
    var diagCli = await rodarTestar("diagnosticar-login.js", Object.assign({ JOOM_PRO_BASE: BASE, JOOM_PULSE_BASE: BASE }, envComum));
    conferir("diagnóstico CLI termina sem expor corpo", diagCli.status === 0 && !/isca-nao-deve-aparecer|sessao-de-mentira/.test(diagCli.saida), true);
    conferir("diagnóstico CLI mede os dois serviços", diagCli.saida.trim().split("\n").length, 2);
    modo = "aceita";
    conferir("conectar-joompro --testar, servidor aceita → 0",
      (await rodarTestar("conectar-joompro.js", Object.assign({ JOOM_PRO_BASE: BASE }, envComum))).status, 0);
    modo = "recusa";
    conferir("conectar-joompro --testar, servidor recusa → 2",
      (await rodarTestar("conectar-joompro.js", Object.assign({ JOOM_PRO_BASE: BASE }, envComum))).status, 2);
    conferir("conectar-joompro --testar, sem resposta → 3",
      (await rodarTestar("conectar-joompro.js", Object.assign({ JOOM_PRO_BASE: FECHADA }, envComum))).status, 3);
    conferir("conectar-joompulse --testar, servidor recusa → 2",
      (await rodarTestar("conectar-joompulse.js", Object.assign({ JOOM_PULSE_BASE: BASE }, envComum))).status, 2);
    conferir("conectar-joompulse --testar, sem resposta → 3",
      (await rodarTestar("conectar-joompulse.js", Object.assign({ JOOM_PULSE_BASE: FECHADA }, envComum))).status, 3);

    /* ═══ 3. O CARTÃO — a rota /api/conexoes do server.js de verdade ═══ */
    var ServidorDeTeste = require("./servidor-de-teste.js");
    async function subir(base) {
      var s = await ServidorDeTeste.subir({ env: Object.assign({
        JOOM_PRO_BASE: base, JOOM_PULSE_BASE: base,
        JOOM_PEDIDOS_DIR: path.join(tmp, "pedidos"),
        JOOM_TAREFAS_DIR: path.join(tmp, "tarefas")
      }, envComum) });
      servidores.push(s);
      return s;
    }

    console.log("\no cartão: arquivo de 39 dias, servidor aceita → não diz que caiu");
    modo = "aceita";
    var s1 = await subir(BASE);
    var d1 = await cartoes(s1.porta);
    var pro1 = d1.joomPro || {}, pulse1 = d1.joomPulse || {};
    conferir("JoomPro: não diz 'caiu'", /caiu/.test(pro1.detalhe || ""), false);
    conferir("JoomPro: diz que o servidor aceitou", /servidor aceitou/.test(pro1.detalhe || ""), true);
    conferir("JoomPro: ligado, e sem botão de renovar", [pro1.ligado, pro1.tarefa || null], [true, null]);
    conferir("JoomPro: não fica 'não verificado'", !!pro1.incerto, false);
    conferir("Joom Pulse: diz que o servidor aceitou", /servidor aceitou/.test(pulse1.detalhe || ""), true);
    conferir("login Pulse não promete permissão de foto", /acesso será verificado/.test(pulse1.foto.detalhe), true);

    modo = "visitante";
    envelhecer(SESSAO_PRO, 39, 3);
    var visitante = await cartoes(s1.porta);
    conferir("visitante no cartão real: não conectado", visitante.joomPro.ligado, false);
    conferir("visitante no cartão real: explica sem inventar 401", /visitante/.test(visitante.joomPro.detalhe) && !/200|401/.test(visitante.joomPro.detalhe), true);
    conferir("visitante recebe botão que abre login", visitante.joomPro.tarefa, "conectar-joompro");
    conferir("visitante no terminal: recusa", (await rodarTestar("conectar-joompro.js", Object.assign({JOOM_PRO_BASE:BASE},envComum))).status, 2);

    console.log("\no cartão: servidor recusa (401) → diz que caiu, e oferece renovar");
    modo = "recusa";
    /* arquivo regravado (outro mtime, ainda de 39 dias): a medida antiga é de
       outra sessão, e o servidor pergunta de novo */
    envelhecer(SESSAO_PRO, 39, 5);
    envelhecer(SESSAO_PULSE, 39, 5);
    var d2 = await cartoes(s1.porta);
    var pro2 = d2.joomPro || {}, pulse2 = d2.joomPulse || {};
    conferir("JoomPro: diz que caiu, pelo 401", /login não confirmado/.test(pro2.detalhe || "") && !/401/.test(pro2.detalhe || ""), true);
    conferir("JoomPro: desligado, com o botão de renovar", [pro2.ligado, pro2.tarefa], [false, "conectar-joompro"]);
    conferir("Joom Pulse: diz que caiu, pelo 401 (o cookie ainda 'valia' pelo arquivo)",
      /login não confirmado/.test(pulse2.detalhe || "") && !/401/.test(pulse2.detalhe || ""), true);
    conferir("Joom Pulse: desligado, com o botão de entrar", [pulse2.ligado, pulse2.tarefa], [false, "conectar-joompulse"]);

    modo = "erro";
    envelhecer(SESSAO_PRO, 39, 7);
    envelhecer(SESSAO_PULSE, 39, 7);
    var erroHttp = await cartoes(s1.porta);
    for (var chave of ["joomPro", "joomPulse"]) {
      conferir(chave + " 503: sem erro técnico nem ausência de resposta inventada",
        /o painel confere de novo automaticamente/.test(erroHttp[chave].detalhe) && !/503|não respondeu|apiRequestContext/.test(erroHttp[chave].detalhe), true);
      conferir(chave + " 503: permanece incerto", !!erroHttp[chave].incerto, true);
    }

    conferir("contas recusadas não afirmam conexão nem exibem caminho de sessão",
      [pro2, pulse2].every(c => !/conectada|sessao.*json/i.test(c.via || "")), true);

    console.log("\no cartão: o servidor não responde → não afirma nada");
    var s2 = await subir(FECHADA);
    var d3 = await cartoes(s2.porta);
    var pro3 = d3.joomPro || {}, pulse3 = d3.joomPulse || {};
    conferir("JoomPro: não diz 'caiu'", /caiu/.test(pro3.detalhe || ""), false);
    conferir("JoomPro: não confirma conexão e avisa a conferência automática", /não foi possível confirmar a conexão — o painel confere de novo automaticamente/.test(pro3.detalhe || ""), true);
    conferir("JoomPro: não bloqueia a busca nem oferece renovar, e fica 'não verificado'",
      [pro3.ligado, pro3.tarefa || null, !!pro3.incerto], [true, null, true]);
    conferir("Joom Pulse: não confirma conexão e avisa a conferência automática", /não foi possível confirmar a conexão — o painel confere de novo automaticamente/.test(pulse3.detalhe || ""), true);
    conferir("Joom Pulse: não diz 'caiu'", /caiu/.test(pulse3.detalhe || ""), false);
    conferir("falha de rede não mostra exceção técnica", !/apiRequestContext|ECONNREFUSED|Timeout/.test(pro3.detalhe + pulse3.detalhe), true);

    conferir("conexão não verificada não afirma conta conectada",
      [pro3, pulse3].every(c => !/conectada/i.test(c.via || "")), true);

    for (var i = 0; i < servidores.length; i++) {
      conferir("quem respondeu foi o servidor desta trava (" + (i + 1) + ")", await servidores[i].aindaEhOMeu(), true);
    }
  } catch (e) {
    console.log("  ERRO a trava estourou: " + String(e && e.message).split("\n")[0]);
    erros++; casos++;
  } finally {
    servidores.forEach(function (s) { s.encerrar(); });
    try { falso.close(); } catch (e) {}
    await esperar(200);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
    console.log("");
    console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
      : "OK: " + casos + " caso(s) — o cartão de Conexões diz o que o servidor respondeu.");
    process.exit(erros ? 1 : 0);
  }
})();
