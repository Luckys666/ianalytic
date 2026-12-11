/* ============================================================
   testar-subir-painel.js — TRAVA: "já no ar" só para o painel DESTA pasta

       node scripts/testar-subir-painel.js

   POR QUE ESTA TRAVA EXISTE
   O gancho de sessão do agente (scripts/subir-painel.js) perguntava "tem
   alguém na 8777?" e aceitava uma resposta qualquer. Em 01/10/2026 o painel
   da pasta principal estava na porta, e cada sessão aberta num worktree ouviu
   "painel já no ar" — era o painel de OUTRA pasta, com outro código e outros
   dados —, subiu um vigia.js na pasta dela e seguiu achando que a tela era a
   sua. Sete vigias vivos, seis vigiando pastas sem painel, cada um segurando a
   pasta do worktree no Windows.

   O QUE ELA CONFERE, com servidores de verdade em portas pedidas ao sistema:
     1. o painel desta pasta na porta → "já no ar", --so-ver 0, o vigia sobe;
     2. o painel de OUTRA pasta → nada sobe, a frase diz isso, --so-ver 2
        (é o caso que o código antigo aprovava: dizia "já no ar" e subia vigia);
     3. porta livre → --so-ver 1; sem ele, sobe o painel desta pasta e o vigia;
     4. outro programa, e uma porta que aceita e não responde → nada sobe,
        --so-ver 3;
     5. os irmãos fazem a mesma pergunta: abrir-painel.js e vigia-painel.js
        diante do painel de outra pasta;
     6. a identidade da pasta: estável, o cabeçalho antigo (caminho cru)
        continua entendido, e o caminho cru não sai mais em resposta nenhuma.

   Tudo que ela sobe, ela encerra. O vigia que o gancho sobe escreve o ponto
   numa pasta de tarefas descartável (JOOM_TAREFAS_DIR), e é por ela que a
   trava o acha — inclusive quando quem o sobe é o código errado.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var net = require("net");
var http = require("http");
var path = require("path");
var childProcess = require("child_process");
var ServidorDeTeste = require("./servidor-de-teste.js");
var PainelNaPorta = require("../nucleo/painel-na-porta.js");

var RAIZ = path.join(__dirname, "..");
var TMP = fs.mkdtempSync(path.join(os.tmpdir(), "joom-subir-"));

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* ------------------------------------------------ o que precisa ser encerrado */

var pidsAEncerrar = [];
var servidores = [];
var pastasDeTarefas = [];

function encerrarPid(pid) { if (pid) { try { process.kill(pid); } catch (e) {} } }

/* Uma pasta de tarefas por rodada do gancho: o vigia que ele subir escreve o
   ponto ali, e não disputa nada com o vigia de verdade desta pasta. */
function novaPastaDeTarefas() {
  var p = path.join(TMP, "tarefas-" + (pastasDeTarefas.length + 1));
  fs.mkdirSync(p, { recursive: true });
  pastasDeTarefas.push(p);
  return p;
}

function pidDoPonto(dir) {
  var texto;
  try { texto = fs.readFileSync(path.join(dir, "vigia.pid"), "utf8"); } catch (e) { return null; }
  try { return JSON.parse(texto).pid || null; } catch (e) { return Number(texto) || null; }
}

async function esperarPonto(dir, ms) {
  var fim = Date.now() + ms;
  while (Date.now() < fim) {
    var p = pidDoPonto(dir);
    if (p) return p;
    await esperar(100);
  }
  return null;
}

/* ------------------------------------------------ rodar os programas de verdade */

/* Assíncrono de propósito: os servidores "outro programa" e "porta muda" vivem
   NESTE processo, e um spawnSync congelaria o laço — o alheio viraria mudo. */
function rodar(arquivo, args, env, limiteMs) {
  return new Promise(function (resolve) {
    var saida = "";
    var filho = childProcess.spawn(process.execPath, [path.join(RAIZ, arquivo)].concat(args || []), {
      cwd: RAIZ, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      env: Object.assign({}, process.env, { JOOM_HOST: "127.0.0.1" }, env)
    });
    var relogio = setTimeout(function () { try { filho.kill(); } catch (e) {} }, limiteMs || 20000);
    filho.stdout.on("data", function (d) { saida += d; });
    filho.stderr.on("data", function (d) { saida += d; });
    filho.on("close", function (codigo) { clearTimeout(relogio); resolve({ codigo: codigo, saida: saida }); });
  });
}

function gancho(porta, args, tarefas) {
  return rodar(path.join("scripts", "subir-painel.js"), args,
    { PORTA: String(porta), JOOM_TAREFAS_DIR: tarefas || novaPastaDeTarefas() });
}

function pidDoVigiaNaSaida(saida) {
  var m = /vigia no ar \(pid (\d+)\)/.exec(saida);
  return m ? Number(m[1]) : null;
}

function portaLivre() {
  return new Promise(function (resolve, reject) {
    var s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", function () {
      var p = s.address().port;
      s.close(function () { resolve(p); });
    });
  });
}

function cabecalhosDe(porta) {
  return new Promise(function (resolve) {
    var req = http.get({ host: "127.0.0.1", port: porta, path: "/", timeout: 4000 }, function (res) {
      res.resume();
      resolve(res.headers);
    });
    req.on("timeout", function () { req.destroy(); });
    req.on("error", function () { resolve(null); });
  });
}

function quemNaPorta(porta) {
  return new Promise(function (resolve) {
    PainelNaPorta.quemAtende({ porta: porta, raiz: RAIZ, timeoutMs: 4000 }, resolve);
  });
}

/* ------------------------------------------------ a OUTRA pasta

   Uma instalação de verdade, só com o que o server.js carrega: ele, nucleo/,
   config/ e o CÓDIGO de scripts/ (o nucleo/pedido.js lê a lista de etapas de
   lá). Só os .js: é em scripts/ que mora a sessão logada de quem roda
   (sessao*.json, pool-sessoes.json), e credencial não se copia nem para uma
   pasta descartável. */
function montarOutraPasta() {
  var outra = path.join(TMP, "outra-instalacao");
  fs.mkdirSync(path.join(outra, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(RAIZ, "server.js"), path.join(outra, "server.js"));
  fs.cpSync(path.join(RAIZ, "nucleo"), path.join(outra, "nucleo"), { recursive: true });
  fs.cpSync(path.join(RAIZ, "config"), path.join(outra, "config"), { recursive: true });
  fs.readdirSync(path.join(RAIZ, "scripts"))
    .filter(function (n) { return /\.js$/.test(n); })
    .forEach(function (n) {
      fs.copyFileSync(path.join(RAIZ, "scripts", n), path.join(outra, "scripts", n));
    });
  return outra;
}

/* ================================================================== */

(async function () {
  console.log("trava do gancho de sessão — \"já no ar\" só para o painel desta pasta");
  try {
    var outraPasta = montarOutraPasta();

    /* ---------------- 6 (primeiro, porque é síncrono). a identidade ---------------- */
    console.log("\na identidade da pasta");
    var id = PainelNaPorta.identidadeDaPasta(RAIZ);
    conferir("é um hash curto, não o caminho", /^[0-9a-f]{16}$/.test(id), true);
    conferir("a mesma pasta escrita com barra no fim dá a mesma identidade",
      PainelNaPorta.identidadeDaPasta(RAIZ + path.sep), id);
    if (process.platform === "win32") {
      conferir("e escrita com outra caixa também (o disco do Windows não diferencia)",
        PainelNaPorta.identidadeDaPasta(RAIZ.toUpperCase()), id);
    }
    conferir("outra pasta dá outra identidade",
      PainelNaPorta.identidadeDaPasta(outraPasta) !== id, true);

    var C = PainelNaPorta.classificar;
    conferir("cabeçalho com a identidade desta pasta → nosso",
      C({ "x-ianalytic": "painel", "x-ianalytic-pasta": id }, RAIZ), "nosso");
    conferir("cabeçalho com a identidade de outra → outra-pasta",
      C({ "x-ianalytic": "painel", "x-ianalytic-pasta": "0000000000000000" }, RAIZ), "outra-pasta");
    /* o servidor de 27/08 a 01/10/2026 mandava o caminho cru, e ele continua
       no ar em quem não atualizou — a pasta principal de quem desenvolve é uma */
    conferir("cabeçalho antigo com o caminho desta pasta (outra barra, outra caixa) → nosso",
      C({ "x-ianalytic": "painel", "x-ianalytic-raiz": RAIZ.split(path.sep).join("/").toUpperCase() + "/" }, RAIZ), "nosso");
    conferir("cabeçalho antigo com o caminho de outra → outra-pasta",
      C({ "x-ianalytic": "painel", "x-ianalytic-raiz": outraPasta }, RAIZ), "outra-pasta");
    conferir("quem não se diz painel → alheio", C({ "server": "qualquer" }, RAIZ), "alheio");

    /* Os três primeiros casos são independentes — portas e pastas de tarefas
       separadas — e rodam juntos: sobem os dois servidores, os três --so-ver,
       depois os três ganchos, e só então se confere, na ordem de leitura. Em
       série a trava passava de 8 s, numa suíte que o gancho roda a cada commit. */
    var t1 = novaPastaDeTarefas();
    var dois = await Promise.all([ServidorDeTeste.subir({ env: { JOOM_SEM_VIGIA: "", JOOM_TAREFAS_DIR: t1 } }), ServidorDeTeste.subir({ raiz: outraPasta })]);
    var nosso = dois[0];
    var outro = dois[1];
    servidores.push(nosso, outro);
    var livre = await portaLivre();

    var vs = await Promise.all([
      gancho(nosso.porta, ["--so-ver"]), gancho(outro.porta, ["--so-ver"]), gancho(livre, ["--so-ver"])
    ]);
    var t2 = novaPastaDeTarefas();
    var t3 = novaPastaDeTarefas();
    var gs = await Promise.all([gancho(nosso.porta, [], t1), gancho(outro.porta, [], t2), gancho(livre, [], t3)]);
    var v1 = vs[0], v2 = vs[1], v3 = vs[2];
    var g1 = gs[0], g2 = gs[1], g3 = gs[2];

    /* ---------------- 1. o painel DESTA pasta na porta ---------------- */
    console.log("\n1. o painel desta pasta na porta");
    var cab = await cabecalhosDe(nosso.porta);
    conferir("o servidor diz de que pasta é pelo hash", (cab || {})["x-ianalytic-pasta"], id);
    conferir("e o caminho cru não sai mais na resposta",
      Object.keys(cab || {}).filter(function (k) {
        return String(cab[k]).toLowerCase().indexOf(RAIZ.toLowerCase()) >= 0 ||
          String(cab[k]).toLowerCase().indexOf(RAIZ.split(path.sep).join("/").toLowerCase()) >= 0;
      }), []);

    conferir("--so-ver: código 0", v1.codigo, 0);
    conferir("--so-ver: diz que está no ar", /já no ar/.test(v1.saida), true);

    var ponto1 = await esperarPonto(t1, 8000);
    pidsAEncerrar.push(ponto1);
    conferir("o gancho diz que o painel desta pasta já está no ar", /já no ar/.test(g1.saida), true);
    conferir("o executor do servidor permanece ativo", !!ponto1, true);
    conferir("o gancho não cria outro executor",
      pidDoVigiaNaSaida(g1.saida), null);
    conferir("o gancho não trava quem chamou: código 0", g1.codigo, 0);

    /* ---------------- 2. o painel de OUTRA pasta na porta ---------------- */
    console.log("\n2. o painel de OUTRA pasta na porta — o caso que o código antigo aprovava");
    conferir("--so-ver: código 2, diferente do painel desta pasta", v2.codigo, 2);
    conferir("--so-ver: NÃO diz \"já no ar\"", /já no ar/.test(v2.saida), false);
    conferir("--so-ver: diz que a porta é de OUTRA pasta", /OUTRA pasta/.test(v2.saida), true);

    conferir("o gancho NÃO diz \"já no ar\"", /já no ar/.test(g2.saida), false);
    conferir("e diz, sem ambiguidade, que a porta é de OUTRA pasta", /OUTRA pasta/.test(g2.saida), true);
    conferir("e diz como ver o painel desta pasta", /PORTA=0 node server\.js/.test(g2.saida), true);
    conferir("o gancho não anuncia vigia nenhum", /vigia no ar/.test(g2.saida), false);
    /* o código antigo anuncia sem pid; o ponto é a prova que não depende da frase */
    var vigiaIndevido = await esperarPonto(t2, /vigia no ar/.test(g2.saida) ? 8000 : 1200);
    pidsAEncerrar.push(vigiaIndevido);
    conferir("e nenhum vigia subiu nesta pasta", vigiaIndevido, null);
    conferir("o painel da outra pasta segue sendo quem atende a porta",
      String(((await cabecalhosDe(outro.porta)) || {})["x-ianalytic-pid"]), String(outro.pid));
    conferir("código 0: o painel é conveniência, não erro de quem chamou", g2.codigo, 0);

    /* ---------------- 3. porta livre ---------------- */
    console.log("\n3. porta livre");
    conferir("--so-ver: código 1", v3.codigo, 1);
    conferir("--so-ver: diz que está fora do ar", /fora do ar/.test(v3.saida), true);

    var vigia3 = await esperarPonto(t3, 8000);
    pidsAEncerrar.push(vigia3);
    // Só encerra o filho anunciado por ESTE gancho, nunca um PID lido da rede.
    // Entre a sondagem da porta e o spawn, outro processo pode ocupá-la.
    var painelCriado = /painel subindo[^\r\n]*\(pid (\d+)\)/.exec(g3.saida);
    var pidCriado = painelCriado ? Number(painelCriado[1]) : null;
    pidsAEncerrar.push(pidCriado);
    conferir("o gancho identifica o filho que criou", !!pidCriado, true);
    conferir("o gancho sobe o painel", /painel subindo/.test(g3.saida), true);
    var subiu = "ninguem";
    for (var n = 0; n < 60 && subiu !== "nosso"; n++) { await esperar(250); subiu = await quemNaPorta(livre); }
    var cab3 = await cabecalhosDe(livre);
    conferir("quem respondeu é o filho deste gancho", Number((cab3 || {})["x-ianalytic-pid"]) || null, pidCriado);
    conferir("e quem atende a porta depois é o painel DESTA pasta", subiu, "nosso");
    conferir("e o vigia sobe junto", !!vigia3, true);

    /* ---------------- 4. outro programa, e porta muda ---------------- */
    console.log("\n4. outro programa na porta, e uma porta que não responde");
    var alheio = http.createServer(function (req, res) { res.writeHead(200); res.end("outro programa"); });
    await new Promise(function (r) { alheio.listen(0, "127.0.0.1", r); });
    var pAlheio = alheio.address().port;

    var mudoConexoes = [];
    var mudo = net.createServer(function (s) { mudoConexoes.push(s); /* aceita e fica quieto */ });
    await new Promise(function (r) { mudo.listen(0, "127.0.0.1", r); });
    var pMudo = mudo.address().port;

    /* juntas: são independentes, e a porta muda custa o timeout inteiro de
       cada uma — em série eram uns 4 s de espera numa suíte que roda a cada
       commit */
    var t4 = novaPastaDeTarefas();
    var t5 = novaPastaDeTarefas();
    var r45 = await Promise.all([
      gancho(pAlheio, ["--so-ver"]), gancho(pAlheio, [], t4),
      gancho(pMudo, ["--so-ver"]), gancho(pMudo, [], t5),
      rodar("abrir-painel.js", [], { PORTA: String(pMudo) })
    ]);
    var v4 = r45[0], g4 = r45[1], v5 = r45[2], g5 = r45[3], a2 = r45[4];
    conferir("outro programa: --so-ver código 3", v4.codigo, 3);
    conferir("outro programa: nada sobe, e a frase diz por quê",
      /outro programa/.test(g4.saida) && !/já no ar|subindo|vigia no ar/.test(g4.saida), true);
    conferir("porta muda: --so-ver código 3, e não \"livre\"", v5.codigo, 3);
    conferir("porta muda: nada sobe por cima",
      /não respondeu/.test(g5.saida) && !/subindo|vigia no ar/.test(g5.saida), true);
    var indevidos = [await esperarPonto(t4, 600), await esperarPonto(t5, 600)];
    indevidos.forEach(function (p) { pidsAEncerrar.push(p); });
    conferir("e nenhum vigia subiu nos dois casos", indevidos, [null, null]);

    /* ---------------- 5. os irmãos ---------------- */
    console.log("\n5. os irmãos fazem a mesma pergunta");
    /* só os caminhos que não abrem navegador: o "nosso" do atalho abre uma
       janela, e isso não é coisa de trava */
    var a1 = await rodar("abrir-painel.js", [], { PORTA: String(outro.porta) });
    conferir("abrir-painel.js: o painel de outra pasta é dito como de OUTRA pasta",
      /OUTRA pasta/.test(a1.saida), true);
    conferir("abrir-painel.js: e sai com 1", a1.codigo, 1);
    conferir("abrir-painel.js: porta muda não vira porta livre",
      /não respondeu a tempo/.test(a2.saida) && a2.codigo === 1, true);

    /* o vigia-painel fica de pé para sempre: lê-se a primeira palavra dele e
       encerra-se */
    var vp = await new Promise(function (resolve) {
      var saida = "";
      var filho = childProcess.spawn(process.execPath, [path.join(RAIZ, "scripts", "vigia-painel.js")], {
        cwd: RAIZ, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
        env: Object.assign({}, process.env, { PORTA: String(outro.porta), VIGIA_INTERVALO: "60000" })
      });
      var relogio = setTimeout(function () { try { filho.kill(); } catch (e) {} }, 8000);
      filho.stdout.on("data", function (d) {
        saida += d;
        if (/OUTRA pasta|subindo|só vigiando/.test(saida)) { clearTimeout(relogio); try { filho.kill(); } catch (e) {} }
      });
      filho.on("close", function () { resolve(saida); });
    });
    conferir("vigia-painel.js: o painel de outra pasta não é vigiado como se fosse o dele",
      /OUTRA pasta/.test(vp) && !/só vigiando|subindo/.test(vp), true);

    try { alheio.close(); } catch (e) {}
    mudoConexoes.forEach(function (s) { try { s.destroy(); } catch (e) {} });
    try { mudo.close(); } catch (e) {}
  } catch (e) {
    console.log("  ERRO a trava estourou: " + (e && e.stack || e) +
      (e && e.saida ? "\n  saída do servidor:\n" + String(e.saida).slice(0, 800) : ""));
    erros++; casos++;
  } finally {
    /* Os vigias indevidos (o teste negativo) também: um vigia que a trava deixa
       vivo é o defeito que ela existe para pegar. */
    pastasDeTarefas.forEach(function (d) { pidsAEncerrar.push(pidDoPonto(d)); });
    pidsAEncerrar.forEach(encerrarPid);
    servidores.forEach(function (s) { s.encerrar(); });
    await esperar(300);
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }

  console.log("");
  if (erros) {
    console.log("FALHOU: " + erros + " de " + casos + " caso(s)");
    console.log("Quem pergunta pela porta tem de perguntar QUEM é: nucleo/painel-na-porta.js.");
    process.exit(1);
  }
  console.log("TUDO VERDE · " + casos + " casos · \"já no ar\" só para o painel desta pasta, e nenhum vigia na pasta errada.");
  process.exit(0);
})();
