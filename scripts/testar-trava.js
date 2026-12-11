/* ============================================================
   testar-trava.js — TRAVA: a trava tem que travar

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   `dados/fila/`, o `ULTIMO.json` e o `data.js` são estado único da máquina:
   duas buscas ao mesmo tempo produzem um painel com produtos de uma e custos da
   outra, sem erro e sem aviso. A trava é a única exclusão mútua do produto — e
   a revisão de 16/08/2026 achou três buracos nela, todos silenciosos:

     · `tomar()` era ler-e-depois-escrever. Dois processos que começassem no
       mesmo instante liam `null` os dois e achavam que tinham a trava os dois.
     · `soltar()` apagava o lock de quem quer que fosse. O repositório tem UM
       lugar que toma e QUATRO que soltam; um refino em background terminando
       apagava o lock de uma esteira que estava rodando.
     · Quando a escrita falhava (pasta sem permissão, disco cheio), `tomar()`
       devolvia `true` em silêncio — a trava desligada sem nada na tela.

   O arquivo de lock deste teste é descartável, via JOOM_TRAVA_ARQ: nada aqui
   chega perto do lock real, que pode estar segurando uma busca de verdade.

       node scripts/testar-trava.js
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var cp = require("child_process");

/* A pasta de trabalho é a temporária do sistema, como nos outros testes. Com
   JOOM_TRAVA_TESTE_DIR o mesmo teste roda numa pasta de verdade (dentro do
   dados/ de uma cópia, ou numa pasta sincronizada pelo OneDrive): é onde o
   antivírus e o sincronizador seguram o arquivo, e a temporária não mostra. */
var tmp = fs.mkdtempSync(path.join(process.env.JOOM_TRAVA_TESTE_DIR || os.tmpdir(), "joom-trava-"));
var LOCK = path.join(tmp, "sub", ".teste.lock");
process.env.JOOM_TRAVA_ARQ = LOCK;      /* ANTES do require — ver trava.js */

var Trava = require("../nucleo/trava.js");

/* A CONFERÊNCIA ENTRA NA TRAVA COM A IDENTIDADE INTEIRA (LUC-511)
   Desde a prova de morte, só o número não basta para passar a trava a uma
   conferência nem para encerrá-la: a coleta anota número, hora de criação e
   executável, lidos logo depois do spawn. Os casos daqui anotavam só o
   número; agora a identidade é lida do sistema, como a coleta faz. O lock de
   versão antiga (só o número) tem os casos dele, em memória, no
   scripts/testar-prova-de-morte.js (caso 46). */
var Prova = require("../nucleo/prova-de-morte.js");
var identidades = {};
function identidadeReal(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return pid;
  if (identidades[pid]) return identidades[pid];
  var l = Prova.leitorDoSistema().processo(pid);
  if (!l || !(l.criadoEm > 0) || !l.exe) return { pid: pid, criadoEm: null, exe: null };
  /* com a base em que a hora foi lida (o sistema e, no Linux, o boot) */
  return (identidades[pid] = { pid: pid, criadoEm: l.criadoEm, exe: l.exe, base: Prova.leitorDoSistema().base });
}
var anotarDaTrava = Trava.anotarVisao, anotarOuEncerrarDaTrava = Trava.anotarVisaoOuEncerrar;
Trava.anotarVisao = function (p, r) { return anotarDaTrava(typeof p === "number" ? identidadeReal(p) : p, r); };
Trava.anotarVisaoOuEncerrar = function (p, h) { return anotarOuEncerrarDaTrava(typeof p === "number" ? identidadeReal(p) : p, h); };

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function limpar() { try { fs.unlinkSync(LOCK); } catch (e) {} }
function gravarLock(obj) {
  if (obj && Number.isSafeInteger(obj.pidVisao) && !obj.visao) obj = Object.assign({}, obj, { visao: identidadeReal(obj.pidVisao) });
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  fs.writeFileSync(LOCK, JSON.stringify(obj), "utf8");
}
function existeLock() { return fs.existsSync(LOCK); }
function donoDoLock() {
  try { return JSON.parse(fs.readFileSync(LOCK, "utf8")).pid; } catch (e) { return null; }
}

/* Um pid vivo que não é o meu: quem me lançou. */
var PID_ALHEIO = process.ppid;
var PID_MORTO = 2147483646;   /* fora da faixa usável em qualquer sistema */

/* UMA "CONFERÊNCIA" DE MENTIRA, SOLTA COMO A DE VERDADE (LUC-458)
   Desde que a saída da esteira ENCERRA a conferência que ficou sem trava, o
   pid anotado na trava nestes casos não pode mais ser o de quem lançou o
   teste: ele seria encerrado junto. É um node que só dorme, disparado por um
   intermediário que sai em seguida, do jeito que a coleta dispara o refino
   (detached, sem pai vivo). Sem o intermediário, no Linux o processo morto
   ficaria esperando este teste recolhê-lo, e pareceria vivo. */
var soltos = [];
function conferenciaSolta() {
  var r = cp.spawnSync(process.execPath, ["-e",
    "var b=require('child_process').spawn(process.execPath,['-e','setTimeout(function(){},120000)']," +
    "{detached:true,stdio:'ignore',windowsHide:true});b.unref();process.stdout.write(String(b.pid));"],
    { encoding: "utf8", windowsHide: true });
  var pid = Number(String(r.stdout || "").trim());
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("não consegui lançar a conferência de mentira");
  soltos.push(pid);
  delete identidades[pid];      /* o sistema reaproveita números: a identidade é a deste processo */
  return pid;
}
/* Um programa qualquer, que não é o Node desta instalação, solto do mesmo
   jeito: faz o papel de quem recebeu do sistema o pid de uma conferência que
   já terminou. */
function programaAlheioSolto() {
  var prog = process.platform === "win32" ? ["ping.exe", ["-n", "120", "127.0.0.1"]] : ["sleep", ["120"]];
  var r = cp.spawnSync(process.execPath, ["-e",
    "var b=require('child_process').spawn(" + JSON.stringify(prog[0]) + "," + JSON.stringify(prog[1]) + "," +
    "{detached:true,stdio:'ignore',windowsHide:true});b.unref();process.stdout.write(String(b.pid));"],
    { encoding: "utf8", windowsHide: true });
  var pid = Number(String(r.stdout || "").trim());
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error("não consegui lançar o programa alheio");
  soltos.push(pid);
  return pid;
}
/* a pergunta de quem está de fora, com os prazos de produção, sobre um lock qualquer */
function deFora(lock, expr) {
  var r = cp.spawnSync(process.execPath, ["-e",
    "var T=require(" + JSON.stringify(path.join(__dirname, "..", "nucleo", "trava.js")) + ");" +
    "process.stdout.write(String(" + expr + "));process.exit(0);"],
    { encoding: "utf8", windowsHide: true,
      env: Object.assign({}, process.env, { JOOM_TRAVA_ARQ: lock, JOOM_TRAVA_TTL_MIN: "", JOOM_TRAVA_BATIMENTO_MS: "" }) });
  return String(r.stdout || "").trim();
}

/* Vivo de verdade: no Linux, um processo morto que ninguém recolheu (zumbi)
   ainda responde ao sinal 0. Ele não escreve mais nada; conta como morto. */
function vivoDeVerdade(pid) {
  if (!Trava.processoVivo(pid)) return false;
  if (process.platform === "linux") {
    try {
      var st = fs.readFileSync("/proc/" + pid + "/stat", "utf8");
      return st.slice(st.lastIndexOf(")") + 2).charAt(0) !== "Z";
    } catch (e) { return false; }
  }
  return true;
}
function matarSoltos() {
  soltos.splice(0).forEach(function (pid) {
    try {
      if (process.platform === "win32") {
        cp.execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
      } else process.kill(-pid, "SIGKILL");
    } catch (e) { /* já saiu */ }
  });
}
process.on("exit", matarSoltos);

/* O sistema que não deixa encerrar: no Windows o taskkill falha, no POSIX o
   SIGKILL é negado. `quantas` = por quantas tentativas (Infinity = sempre);
   `aCada` é chamada a cada tentativa negada. Devolve a função que desfaz. */
function negarEncerramento(quantas, aCada) {
  var execReal = cp.execFileSync, killReal = process.kill, negadas = 0;
  function nega() {
    if (negadas >= quantas) return false;
    negadas++;
    if (aCada) aCada();
    return true;
  }
  cp.execFileSync = function (prog) {
    if (/taskkill/i.test(String(prog)) && nega()) { var e = new Error("negado"); e.status = 1; throw e; }
    return execReal.apply(cp, arguments);
  };
  process.kill = function (pid, sinal) {
    if (sinal === "SIGKILL" && nega()) { var e = new Error("negado"); e.code = "EPERM"; throw e; }
    return killReal.apply(process, arguments);
  };
  return function () { cp.execFileSync = execReal; process.kill = killReal; };
}

try {
  console.log("\ntomar — uma por vez");

  limpar();
  conferir("pasta inexistente não impede (mkdir recursivo)", Trava.tomar("esteira"), true);
  conferir("e o lock é meu", donoDoLock(), process.pid);
  conferir("segunda tentativa com a trava ativa → recusa", Trava.tomar("outra"), false);
  conferir("e o dono não mudou", donoDoLock(), process.pid);

  console.log("\ntomar — lock de outro processo");

  if (!Trava.processoVivo(PID_ALHEIO)) {
    console.log("  ·    pulado: não há processo pai vivo para simular o dono alheio");
  } else {
    limpar();
    gravarLock({ pid: PID_ALHEIO, dono: "esteira alheia", em: Date.now() });
    conferir("dono vivo e no prazo → recusa", Trava.tomar("esteira"), false);
    conferir("e o lock continua sendo do outro", donoDoLock(), PID_ALHEIO);

    /* TTL estourado: o dono está vivo, mas há muito tempo. */
    limpar();
    gravarLock({ pid: PID_ALHEIO, dono: "esteira travada", em: Date.now() - 999 * 60000 });
    conferir("TTL estourado → toma", Trava.tomar("esteira"), true);
    conferir("e o lock passa a ser meu", donoDoLock(), process.pid);
  }

  limpar();
  gravarLock({ pid: PID_MORTO, dono: "esteira que morreu", em: Date.now() });
  conferir("lock órfão (dono morto) → toma", Trava.tomar("esteira"), true);
  conferir("e o lock passa a ser meu", donoDoLock(), process.pid);

  console.log("\nleitura inválida — só a ausência é livre (LUC-213/LUC-456)");

  /* Até 18/11/2026 este caso dizia "lock ilegível → toma (é lixo, não dono)".
     Era o defeito: o batimento regravava o lock com open("w"), que deixa o
     arquivo VAZIO por um instante, e quem lesse nesse instante concluía que
     não havia dono. No CI isso reprovou 12 execuções ("e uma segunda busca é
     recusada" → true). Quem não consegue ler não sabe se a busca acabou. */
  function gravarCru(texto) {
    fs.mkdirSync(path.dirname(LOCK), { recursive: true });
    fs.writeFileSync(LOCK, texto, "utf8");
  }
  function envelhecer(arq, minutos) {
    var t = new Date(Date.now() - minutos * 60000);
    fs.utimesSync(arq, t, t);
  }
  function conteudoDoLock() { try { return fs.readFileSync(LOCK, "utf8"); } catch (e) { return null; } }

  limpar();
  conferir("sem arquivo → livre", Trava.ocupada(), null);

  ["", "{", "{\"pid\":", "isto não é json", "null", "{\"dono\":\"sem pid\"}"].forEach(function (cru) {
    var rot = "lock " + JSON.stringify(cru) + " recente";
    limpar();
    gravarCru(cru);
    conferir(rot + " → ocupada() diz que há busca", Trava.ocupada() !== null, true);
    conferir(rot + " → uma segunda busca é recusada", Trava.tomar("segunda"), false);
    conferir(rot + " → quem não é dono não solta", Trava.soltar(), false);
    conferir(rot + " → o arquivo continua como estava", conteudoDoLock(), cru);
  });

  limpar();
  gravarCru("{");
  var parar = Trava.manterViva();
  parar();
  conferir("o batimento não escreve por cima de um lock que não leu", conteudoDoLock(), "{");
  var recado = Trava.mensagem();
  conferir("a mensagem de recusa não mostra \"undefined\" nem \"NaN\"", /undefined|NaN/.test(recado), false);
  conferir("e começa dizendo que já existe uma busca", /^Já existe uma busca em andamento/.test(recado), true);

  /* O cliente não pode ficar travado para sempre: conteúdo inválido que ficou
     para trás (disco cheio no meio da escrita) sai pela idade do arquivo. */
  limpar();
  gravarCru("{");
  envelhecer(LOCK, 999);
  conferir("lock ilegível mais velho que o TTL → ocupada() libera", Trava.ocupada(), null);
  conferir("e a próxima busca toma", Trava.tomar("esteira"), true);
  conferir("e o lock passa a ser meu", donoDoLock(), process.pid);

  console.log("\nescrita — o lock nunca fica vazio no meio (LUC-213/LUC-456)");

  /* Toda regravação do lock passa por temporário + rename. Aqui se conta
     quantas vezes alguém abriu o PRÓPRIO lock para escrever sem ser o `wx` da
     criação: cada uma é uma janela de arquivo vazio com o dono vivo. */
  var escritaReal = fs.writeFileSync;
  var truncou = 0;
  fs.writeFileSync = function (arq, dado, opc) {
    var flag = opc && typeof opc === "object" ? opc.flag : null;
    if (path.resolve(String(arq)) === path.resolve(LOCK) && flag !== "wx") truncou++;
    return escritaReal.apply(fs, arguments);
  };
  try {
    limpar();
    Trava.tomar("esteira");
    var pararDeBater = Trava.manterViva();
    pararDeBater();
    var comBatimento = null;
    try { comBatimento = typeof JSON.parse(conteudoDoLock()).batimento; } catch (e) { /* fica null */ }
    conferir("o batimento foi gravado", comBatimento, "number");
    conferir("a coleta anota o pid da visão pela trava (anotarVisao)",
      typeof Trava.anotarVisao === "function" && Trava.anotarVisao(PID_ALHEIO), true);
    conferir("e a esteira lê esse pid pela trava (lerPidVisao)",
      typeof Trava.lerPidVisao === "function" && Trava.lerPidVisao().pid, PID_ALHEIO);
    conferir("anotar não tira o dono", donoDoLock(), process.pid);
    Trava.passarPara(PID_MORTO, "refino de visão");
    conferir("a passagem troca o dono", donoDoLock(), PID_MORTO);
  } finally { fs.writeFileSync = escritaReal; }
  conferir("batimento, anotação e passagem não abriram o lock para truncar", truncou, 0);
  conferir("e não sobrou temporário na pasta",
    fs.readdirSync(path.dirname(LOCK)).filter(function (f) { return /\.tmp$/.test(f); }).length, 0);

  if (typeof Trava.anotarVisao === "function" && typeof Trava.lerPidVisao === "function") {
    limpar();
    conferir("sem trava, não há onde anotar o pid da visão", Trava.anotarVisao(PID_ALHEIO), false);
    conferir("e a leitura diz \"sem pid\", não \"ilegível\"",
      JSON.stringify(Trava.lerPidVisao()), JSON.stringify({ pid: null, criadoEm: null, exe: null, ilegivel: false }));
    gravarCru("{");
    conferir("lock ilegível → não anota", Trava.anotarVisao(PID_ALHEIO), false);
    conferir("e o arquivo continua como estava", conteudoDoLock(), "{");
    conferir("e a leitura do pid da visão avisa que não deu para saber", Trava.lerPidVisao().ilegivel, true);
    limpar();
    Trava.tomar("esteira");
    conferir("pid inválido não é anotado", Trava.anotarVisao(-1) || Trava.anotarVisao("12") || Trava.anotarVisao(1.5), false);
    conferir("lock sem pid de visão → \"sem pid\"",
      JSON.stringify(Trava.lerPidVisao()), JSON.stringify({ pid: null, criadoEm: null, exe: null, ilegivel: false }));
    gravarLock({ pid: PID_MORTO, dono: "de outro", em: Date.now() });
    conferir("lock de terceiro (nem meu nem do meu pai) → não anota", Trava.anotarVisao(PID_ALHEIO), false);
  }

  /* Temporário que sobra: o processo morreu entre criar e renomear. */
  limpar();
  var tmpVelho = LOCK + ".4242.sobra-velha.tmp";
  var tmpNovo = LOCK + ".4243.em-uso.tmp";
  var alheio = path.join(path.dirname(LOCK), "outro-arquivo.tmp");
  [tmpVelho, tmpNovo, alheio].forEach(function (a) { fs.writeFileSync(a, "x", "utf8"); });
  envelhecer(tmpVelho, 5);
  envelhecer(alheio, 5);
  Trava.tomar("esteira");
  conferir("temporário velho da trava é limpo ao tomar", fs.existsSync(tmpVelho), false);
  conferir("temporário recente (escrita em curso) fica", fs.existsSync(tmpNovo), true);
  conferir("arquivo que não é da trava fica", fs.existsSync(alheio), true);
  [tmpNovo, alheio].forEach(function (a) { try { fs.unlinkSync(a); } catch (e) {} });

  /* Quem lê o lock fora do nucleo/trava.js volta a tratar ilegível como livre. */
  ["coleta.js", "esteira.js"].forEach(function (n) {
    var fonte = fs.readFileSync(path.join(__dirname, n), "utf8");
    conferir("o scripts/" + n + " não lê nem grava o arquivo da trava por conta própria",
      /(readFileSync|writeFileSync)\(\s*(Trava|require\("\.\.\/nucleo\/trava\.js"\))\.ARQ/.test(fonte), false);
  });

  console.log("\na esteira termina — a posse vai para o refino de visão, ou a trava solta");

  /* A decisão que o scripts/esteira.js toma ao terminar, executada de
     verdade. A revisão de 18/11/2026 achou a esteira marcando a passagem como
     feita sem olhar o retorno: se o sistema negasse a troca do arquivo, a
     trava ficava com o pid da esteira, que morre, e a próxima busca entrava
     com o refino trabalhando. */
  if (typeof Trava.passarParaVisao !== "function" || typeof Trava.encerrarDono !== "function") {
    conferir("a trava decide o fim da esteira (passarParaVisao e encerrarDono)", false, true);
  } else if (!Trava.processoVivo(PID_ALHEIO)) {
    console.log("  ·    pulado: não há processo pai vivo para fazer o papel do refino");
  } else {
    limpar();
    Trava.tomar("esteira");
    conferir("sem refino anotado → \"sem-visao\"", Trava.passarParaVisao("refino de visão"), "sem-visao");
    conferir("e a trava continua minha (quem solta é a saída)", donoDoLock(), process.pid);
    conferir("a saída sem refino solta a trava", Trava.encerrarDono("x"), "sem-visao");
    conferir("e o arquivo some", existeLock(), false);

    limpar();
    Trava.tomar("esteira");
    Trava.anotarVisao(PID_ALHEIO);
    conferir("refino vivo → a posse passa", Trava.passarParaVisao("refino de visão"), "passou");
    conferir("e o lock é do refino", donoDoLock(), PID_ALHEIO);

    limpar();
    gravarLock({ pid: process.pid, dono: "esteira", em: Date.now(), pidVisao: PID_MORTO });
    conferir("refino que já terminou → não passa para um pid morto", Trava.passarParaVisao("refino de visão"), "sem-visao");
    conferir("e a saída solta", Trava.encerrarDono("x") === "sem-visao" && !existeLock(), true);

    limpar();
    gravarCru("{");
    var erroReal = console.error, avisosIlegivel = [], saidaIlegivel;
    console.error = function (t) { avisosIlegivel.push(String(t)); };
    try { saidaIlegivel = Trava.encerrarDono("x"); } finally { console.error = erroReal; }
    conferir("trava ilegível → a saída diz que não leu", saidaIlegivel, "ilegivel");
    conferir("e avisa no terminal que não soltou e por quanto tempo a próxima busca pode ser recusada",
      /não consegui ler a trava[\s\S]*até \d+ min[\s\S]*vence sozinha/.test(avisosIlegivel.join("\n")) &&
      !/apague |npm run/.test(avisosIlegivel.join("\n")), true);
    conferir("e não mexe no arquivo, que segue valendo como ocupado", conteudoDoLock() === "{" && Trava.ocupada() !== null, true);

    /* SÓ O DONO PASSA (LUC-458). A esteira que perdeu a trava (ficou além do
       prazo e outra busca tomou) gravava por cima do lock do novo dono. */
    var confAlheia = conferenciaSolta();
    limpar();
    gravarLock({ pid: PID_ALHEIO, dono: "esteira de outra busca", em: Date.now(), pidVisao: confAlheia });
    var erroDono = console.error, avisosDono = [];
    console.error = function (t) { avisosDono.push(String(t)); };
    var passagemAlheia, saidaAlheia;
    try {
      passagemAlheia = Trava.passarParaVisao("refino de visão");
      saidaAlheia = Trava.encerrarDono("refino de visão");
    } finally { console.error = erroDono; }
    conferir("trava de outro processo → a passagem diz \"nao-e-dono\"", passagemAlheia, "nao-e-dono");
    conferir("a saída também, e não solta nem encerra nada", saidaAlheia, "nao-e-dono");
    conferir("o lock do outro fica como estava", donoDoLock(), PID_ALHEIO);
    conferir("e a conferência dele segue viva", vivoDeVerdade(confAlheia), true);
    conferir("a saída avisa no terminal que não mexeu", /outra busca/.test(avisosDono.join("\n")), true);

    /* O SISTEMA NEGA A TROCA DO ARQUIVO (no Windows, um leitor com ele aberto)
       Até 23/11/2026 a saída só avisava: o lock ficava com o pid da esteira,
       que morre, e a conferência seguia viva e SEM BATER (ela só bate quando
       é a dona). A próxima busca entrava por cima dela. Agora a conferência é
       encerrada, e só então a trava é solta (LUC-458). */
    var conf = conferenciaSolta();
    limpar();
    Trava.tomar("esteira");
    Trava.anotarVisao(conf);
    var renameReal = fs.renameSync, avisoReal = console.error, avisos = [];
    fs.renameSync = function () { var e = new Error("negado"); e.code = "EPERM"; throw e; };
    console.error = function (t) { avisos.push(String(t)); };
    var semPassar, naSaida;
    try {
      semPassar = Trava.passarParaVisao("refino de visão");
      conferir("troca do arquivo negada → a passagem diz que falhou (não \"passou\")", semPassar, "falhou");
      conferir("o lock anterior fica inteiro, com o refino anotado",
        donoDoLock() === process.pid && Trava.lerPidVisao().pid === conf, true);
      naSaida = Trava.encerrarDono("refino de visão (a esteira caiu no meio)");
    } finally { fs.renameSync = renameReal; console.error = avisoReal; }
    conferir("a saída tenta de novo e, sem conseguir, ENCERRA a conferência", naSaida, "encerrou");
    conferir("a conferência não está mais rodando", vivoDeVerdade(conf), false);
    conferir("e só então a trava é solta", existeLock(), false);
    conferir("avisa no terminal que encerrou e que o botão Conferir as fotos continua",
      /confer[eê]ncia das fotos foi encerrada[\s\S]*Conferir as fotos/.test(avisos.join("\n")), true);
    conferir("e não sobra temporário",
      fs.readdirSync(path.dirname(LOCK)).filter(function (f) { return /\.tmp$/.test(f); }).length, 0);

    /* com a troca voltando a funcionar, a segunda tentativa (a da saída) passa,
       e ninguém é encerrado */
    var conf2 = conferenciaSolta();
    limpar();
    Trava.tomar("esteira");
    Trava.anotarVisao(conf2);
    fs.renameSync = function () { var e = new Error("negado"); e.code = "EPERM"; throw e; };
    try { Trava.passarParaVisao("refino de visão"); } finally { fs.renameSync = renameReal; }
    conferir("a segunda tentativa, com o sistema deixando, passa", Trava.encerrarDono("refino de visão"), "passou");
    conferir("e o lock é do refino, que segue vivo", donoDoLock() === conf2 && vivoDeVerdade(conf2), true);

    /* A TRAVA NÃO VENCE ENQUANTO A CONFERÊNCIA NÃO MORRE (o achado grave da
       revisão do PR #148). O lock da esteira vale pela idade; aqui ele já
       nasce além do prazo, e o sistema nega o encerramento três vezes antes
       de deixar. A cada negativa pergunta-se o que o painel e o vigia
       perguntam: há busca em andamento? Sem a renovação do dono, a resposta
       seria "não", com a conferência viva. */
    var conf3 = conferenciaSolta();
    limpar();
    gravarLock({ pid: process.pid, dono: "esteira", em: Date.now() - 999 * 60000, pidVisao: conf3 });
    var trocas = 0, noMeio = [];
    /* a passagem (201 tentativas) é negada; a renovação que vem depois passa */
    fs.renameSync = function () {
      if (++trocas <= 201) { var e = new Error("negado"); e.code = "EPERM"; throw e; }
      return renameReal.apply(fs, arguments);
    };
    console.error = function () {};
    var desfazer = negarEncerramento(3, function () {
      noMeio.push(Trava.ocupada() !== null && vivoDeVerdade(conf3));
    });
    var comEspera;
    try { comEspera = Trava.encerrarDono("refino de visão"); }
    finally { desfazer(); fs.renameSync = renameReal; console.error = avisoReal; }
    conferir("conferência que demora a morrer → a espera aconteceu de verdade (3 negativas)", noMeio.length, 3);
    conferir("e em nenhuma delas a trava respondeu \"livre\" com a conferência viva",
      noMeio.indexOf(false), -1);
    conferir("no fim a conferência foi encerrada e a trava solta",
      comEspera === "encerrou" && !vivoDeVerdade(conf3) && !existeLock(), true);

    /* O mesmo, com a troca negada também na PRIMEIRA renovação (~1 s): ela
       tem de acontecer numa das voltas da espera. Sem isso, a metade "a cada
       volta" da renovação nunca rodava no teste (achado da revisão). */
    var conf3b = conferenciaSolta();
    limpar();
    gravarLock({ pid: process.pid, dono: "esteira", em: Date.now() - 999 * 60000, pidVisao: conf3b });
    var trocasB = 0, noMeioB = [];
    /* 201 da passagem + 201 da renovação inicial: negadas; depois o sistema deixa */
    fs.renameSync = function () {
      if (++trocasB <= 402) { var e = new Error("negado"); e.code = "EPERM"; throw e; }
      return renameReal.apply(fs, arguments);
    };
    console.error = function () {};
    /* a 1ª negativa acontece antes de qualquer renovação possível: não conta */
    var negativasB = 0;
    var desfazerB = negarEncerramento(4, function () {
      if (++negativasB > 1) noMeioB.push(Trava.ocupada() !== null);
    });
    var comEsperaB;
    try { comEsperaB = Trava.encerrarDono("refino de visão"); }
    finally { desfazerB(); fs.renameSync = renameReal; console.error = avisoReal; }
    conferir("renovação inicial negada → o dono renova numa das voltas da espera (a trava não responde \"livre\")",
      JSON.stringify(noMeioB), "[true,true,true]");
    conferir("e no fim encerra e solta", comEsperaB === "encerrou" && !vivoDeVerdade(conf3b) && !existeLock(), true);

    /* DONO MORTO, CONFERÊNCIA VIVA (o achado grave da revisão de 24/11/2026)
       Quando nem passar nem encerrar dá certo, a esteira sai e o lock fica
       com o pid dela. Preservar o ARQUIVO não bastava: dono morto era "livre"
       na hora, e a próxima busca entrava com a conferência escrevendo. */
    var conf5 = conferenciaSolta();
    limpar();
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now(), pidVisao: conf5 });
    conferir("dono morto com a conferência anotada viva → continua ocupada", Trava.ocupada() !== null, true);
    conferir("e a próxima busca é recusada", Trava.tomar("a próxima busca"), false);
    conferir("quem não é a conferência não solta esse lock", Trava.soltar(), false);
    conferir("o lock segue como estava", donoDoLock() === PID_MORTO && Trava.lerPidVisao().pid === conf5, true);
    /* a própria conferência anotada (aqui, este processo) solta: o lock só valia por ela */
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now(), pidVisao: process.pid });
    conferir("a conferência anotada num lock de dono morto consegue soltar ao terminar",
      Trava.soltar() === true && !existeLock(), true);
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now() - 999 * 60000, pidVisao: conf5 });
    conferir("mas não para sempre: além do prazo, libera (o cliente não fica travado)", Trava.ocupada(), null);
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now(), pidVisao: conf5 });
    require("../nucleo/encerrar-grupo.js")(identidadeReal(conf5), { memoria: {} });
    conferir("conferência morta → o lock de dono morto volta a ser lixo, e a próxima busca toma",
      Trava.ocupada() === null && Trava.tomar("a próxima busca"), true);

    /* O TETO: o sistema nunca deixa encerrar. O laço da primeira versão
       (PR #148) não tinha fim e pendurava a esteira para sempre.
       Desde a LUC-511 o laço devolve o veredito da prova de morte ("morto",
       "vivo" ou "duvidoso"), nunca um booleano, e recebe a IDENTIDADE (número,
       hora de criação e programa): só o número nunca é encerrado. */
    var EncerrarGrupo = null;
    try { EncerrarGrupo = require("../nucleo/encerrar-grupo.js"); } catch (e) { /* fica null */ }
    conferir("existe o nucleo/encerrar-grupo.js", typeof EncerrarGrupo, "function");
    if (EncerrarGrupo) {
      var conf4 = conferenciaSolta(), id4 = identidadeReal(conf4);
      conferir("a identidade da conferência é lida inteira do sistema", Prova.identidadeCompleta(id4), true);
      var desfazerTeto = negarEncerramento(Infinity);
      var t0 = Date.now(), comTeto, voltas = 0;
      /* Teto de 8 s, não de 3: cada volta lê a tabela de processos, e com a
         máquina carregada (CI self-hosted dividindo CPU) uma leitura passava
         de 3 s — o laço dava uma volta só e o caso reprovava sem defeito. */
      try { comTeto = EncerrarGrupo(id4, { tetoMs: 8000, memoria: {}, aCadaVolta: function () { voltas++; } }); }
      finally { desfazerTeto(); }
      conferir("processo que não se deixa encerrar → \"duvidoso/teto\", nunca \"morto\" (e não fica preso)",
        comTeto.veredito + "/" + comTeto.motivo, "duvidoso/teto");
      conferir("dentro do teto pedido (com folga para as leituras da tabela)", Date.now() - t0 < 30000, true);
      conferir("e deu a vez a quem chama a cada volta (é onde o dono renova o lock)", voltas > 1, true);
      conferir("o processo segue vivo: quem chama não pode soltar a trava", vivoDeVerdade(conf4), true);
      conferir("pid inválido não é encerrado, e não há quem esteja vivo",
        [EncerrarGrupo({ pid: 0 }).motivo, EncerrarGrupo({ pid: -5 }).motivo, EncerrarGrupo({ pid: "12" }).motivo].join(), "numero-invalido,numero-invalido,numero-invalido");
      var soNumero = EncerrarGrupo(conf4, { tetoMs: 1500, memoria: {} });
      conferir("só o número (identidade incompleta) NUNCA é encerrado: duvidoso, e o processo segue vivo",
        JSON.stringify([soNumero.veredito, soNumero.pedidos, vivoDeVerdade(conf4)]), JSON.stringify(["duvidoso", 0, true]));
      var deVerdade = EncerrarGrupo(id4, { memoria: {} });
      conferir("com a identidade conferida e o sistema deixando, encerra de verdade",
        deVerdade.veredito === "morto" && deVerdade.pedidosAoPrincipal > 0 && !vivoDeVerdade(conf4), true);
      conferir("e pedir de novo, com ele já morto, responde \"morto\" sem pedir nada",
        JSON.stringify((function () { var r = EncerrarGrupo(id4, { memoria: {} }); return [r.veredito, r.pedidos]; })()), JSON.stringify(["morto", 0]));

      /* O PEDIDO DERRUBA O PRINCIPAL E NÃO O FILHO (Windows; achado da revisão
         de 24/11). Com o principal morto, a resposta era "livre" com o filho
         ainda escrevendo. Desde a LUC-511 o pedido é por processo (sem /T), e
         o filho só sai da conta com prova. */
      if (process.platform === "win32") {
        /* o filho nasce com console próprio (detached): no mesmo console ele
           morreria junto com o principal, e o cenário não se formaria */
        function conferenciaComFilho() {
          var r = cp.spawnSync(process.execPath, ["-e",
            "var cp=require('child_process');" +
            "var b=cp.spawn(process.execPath,['-e'," +
            "\"var n=require('child_process').spawn(process.execPath,['-e','setTimeout(function(){},120000)'],{detached:true,stdio:'ignore',windowsHide:true});" +
            "console.log(n.pid);setTimeout(function(){},120000)\"],{detached:true,stdio:['ignore','pipe','ignore'],windowsHide:true});" +
            "b.stdout.once('data',function(d){process.stdout.write(b.pid+' '+String(d).trim());b.stdout.destroy();b.unref();process.exit(0);});"],
            { encoding: "utf8", windowsHide: true });
          var m = /^(\d+) (\d+)$/.exec(String(r.stdout || "").trim());
          if (!m) throw new Error("não consegui lançar a conferência com filho");
          soltos.push(Number(m[1]), Number(m[2]));
          var f = { pai: Number(m[1]), filho: Number(m[2]) };
          delete identidades[f.pai];
          f.id = identidadeReal(f.pai);       /* lida já, antes de qualquer caso negar a tabela */
          return f;
        }
        var execDeVerdade = cp.execFileSync;
        /* o sistema nega o encerramento do filho, `vezes` vezes */
        var negadasFilho = 0;
        function negarFilho(vezes, aoNegar) {
          negadasFilho = 0;
          cp.execFileSync = function (prog, args) {
            if (/taskkill/i.test(String(prog)) && Number(args[1]) === familia.filho && negadasFilho < vezes) {
              negadasFilho++;
              if (aoNegar) aoNegar();
              var e2 = new Error("negado"); e2.status = 1; throw e2;
            }
            return execDeVerdade.apply(cp, arguments);
          };
        }
        var familia = conferenciaComFilho();
        var arvoreToda = EncerrarGrupo(familia.id, { tetoMs: 30000, memoria: {} });
        conferir("Windows: o pedido ao principal não leva o filho → o filho é encerrado pelo próprio pedido, conferido, e só então \"morto\"",
          arvoreToda.veredito === "morto" && arvoreToda.pedidos === 2 && !vivoDeVerdade(familia.pai) && !vivoDeVerdade(familia.filho), true);

        familia = conferenciaComFilho();
        var erroFam = console.error, renameFam = fs.renameSync, escreverFam = fs.writeFileSync, reservaFam = LOCK + ".visao";
        negarFilho(Infinity);
        /* o teto pode chegar antes da leitura que mostra o principal morto
           (máquina lenta): quem diz quem ficou é uma prova a mais, sem pedido */
        var parcialNao, memParcial = {};
        try {
          EncerrarGrupo(familia.id, { tetoMs: 6000, memoria: memParcial });
          parcialNao = EncerrarGrupo(familia.id, { memoria: memParcial, voltas: 1, semPedir: true });
        } finally { cp.execFileSync = execDeVerdade; }
        conferir("Windows: principal morto e filho que não se deixa encerrar → não é \"morto\"", parcialNao.veredito !== "morto", true);
        conferir("e o resultado diz quem ficou",
          JSON.stringify(parcialNao.processos.filter(function (p) { return p.estado !== "morto"; }).map(function (p) { return p.pid; })), JSON.stringify([familia.filho]));
        conferir("o principal morreu e o filho segue vivo (é o cenário)", !vivoDeVerdade(familia.pai) && vivoDeVerdade(familia.filho), true);
        matarSoltos();

        /* Pelo caminho da coleta, que insiste (achados da 4ª e da 5ª revisão:
           o filho negado três vezes, e a gravação que volta com o principal
           já morto), os casos rodam em memória no
           scripts/testar-prova-de-morte.js (casos 5, 6 e 18): com processo de
           verdade cada volta custa duas leituras da tabela (~3 s no Windows). */

        /* SEM A TABELA DE PROCESSOS (achado da 6ª revisão, e a regra da
           LUC-511): sem a lista ninguém é encerrado e nada é dado por
           terminado, nem na tentativa seguinte. Quando a tabela volta, a
           árvore é conferida, encerrada e provada morta. */
        var semTabela = true, consultas = 0;
        function semATabela() {
          cp.execFileSync = function (prog) {
            if (/powershell/i.test(String(prog))) {
              consultas++;
              if (semTabela === true || (typeof semTabela === "number" && consultas <= semTabela)) { var e0 = new Error("sem tabela"); e0.status = 1; throw e0; }
            }
            return execDeVerdade.apply(cp, arguments);
          };
        }
        familia = conferenciaComFilho();
        semATabela();
        var st1, st2, stVivos, st3, stDepois, memSt = {};
        try {
          console.error = function () {};
          st1 = EncerrarGrupo(familia.id, { voltas: 1, memoria: memSt });
          st2 = EncerrarGrupo(familia.id, { voltas: 1, memoria: memSt });
          stVivos = [st1.pedidos + st2.pedidos, vivoDeVerdade(familia.pai), vivoDeVerdade(familia.filho)];
          semTabela = false;
          st3 = EncerrarGrupo(familia.id, { tetoMs: 30000, memoria: memSt });
          stDepois = [vivoDeVerdade(familia.pai), vivoDeVerdade(familia.filho)];
        } finally { cp.execFileSync = execDeVerdade; console.error = erroFam; }
        conferir("Windows, sem a tabela de processos: \"duvidoso/sem-tabela\", e na tentativa SEGUINTE também; ninguém é encerrado",
          JSON.stringify([st1.veredito + "/" + st1.motivo, st2.veredito + "/" + st2.motivo].concat(stVivos)),
          JSON.stringify(["duvidoso/sem-tabela", "duvidoso/sem-tabela", 0, true, true]));
        conferir("a tabela volta → a árvore é conferida, encerrada e provada morta",
          JSON.stringify([st3.veredito].concat(stDepois)), JSON.stringify(["morto", false, false]));
        matarSoltos();

        /* e pela esteira, que sai: não encerra ninguém, a resposta é "sem
           confirmar", o que a prova sabia fica na reserva (a trava segue
           valendo) e o registro leva a linha */
        familia = conferenciaComFilho();
        limpar();
        try { fs.unlinkSync(Trava.LOG_BATIDAS); } catch (e) { /* não havia */ }
        Trava.tomar("esteira");
        Trava.anotarVisao(familia.id);
        semTabela = true; consultas = 0;
        fs.renameSync = function () { var e = new Error("negado"); e.code = "EPERM"; throw e; };
        console.error = function () {};
        semATabela();
        var donoSemTabela, reservaSemTabela = null, registroSemTabela = "";
        try { donoSemTabela = Trava.encerrarDono("esteira"); }
        finally { cp.execFileSync = execDeVerdade; fs.renameSync = renameFam; console.error = erroFam; }
        try { reservaSemTabela = JSON.parse(fs.readFileSync(reservaFam, "utf8")); } catch (e) { /* fica null */ }
        try { registroSemTabela = fs.readFileSync(Trava.LOG_BATIDAS, "utf8"); } catch (e) { /* fica vazio */ }
        conferir("Windows, pela esteira, sem a tabela: ninguém é encerrado, a resposta é \"sem-confirmar\" e a reserva guarda a dúvida (a trava segue valendo)",
          JSON.stringify([donoSemTabela, JSON.stringify(reservaSemTabela || {}).indexOf("sem-tabela") >= 0, reservaSemTabela && reservaSemTabela.pid,
            Trava.ocupada() !== null, vivoDeVerdade(familia.pai), vivoDeVerdade(familia.filho)]),
          JSON.stringify(["sem-confirmar", true, familia.pai, true, true, true]));
        conferir("e o registro diz que a saída ficou sem confirmar, por falta da tabela", /erro=SEM_CONFIRMAR [^\n]*sem-tabela/.test(registroSemTabela), true);
        matarSoltos();
        try { fs.unlinkSync(reservaFam); } catch (e) { /* já saiu */ }
        Trava.soltar();
      }

      /* Os casos de quem é filho de quem pela tabela (o "filho" mais velho que
         o pai, o nascido na janela, o sem hora de criação) rodam em memória no
         scripts/testar-prova-de-morte.js (casos 11, 21, 22 e 29): a régua
         saiu daqui e foi para o nucleo/prova-de-morte.js. */

      /* PID REAPROVEITADO: a conferência terminou cedo e o sistema deu o
         número dela a outro programa. Encerrar às cegas derrubaria um
         programa que não tem nada a ver com a busca. A identidade guardada
         (outra hora de criação) prova que a conferência morreu, e o programa
         que herdou o número não recebe pedido nenhum. */
      var alheio = programaAlheioSolto();
      var comoSeFosse = { pid: alheio, criadoEm: 1000000, exe: process.execPath, base: Prova.leitorDoSistema().base };
      var reaproveitado = EncerrarGrupo(comoSeFosse, { memoria: {} });
      conferir("o número é hoje de outro programa → a conferência está morta, e ninguém recebe pedido",
        JSON.stringify([reaproveitado.veredito, reaproveitado.pedidos]), JSON.stringify(["morto", 0]));
      conferir("e NÃO encerra o programa alheio", vivoDeVerdade(alheio), true);
      conferir("o pedido direto também recusa (a hora de criação não bate)",
        Prova.pedirEncerramento(Object.assign({ estado: "vivo" }, comoSeFosse)), "recusado:hora-diferente");
    }
    matarSoltos();
  }

  console.log("\na coleta anota a conferência na trava, ou a encerra (LUC-458)");

  /* Sem a anotação a esteira não sabe que a conferência existe: termina,
     solta a trava, e ela segue sozinha, sem bater. */
  if (typeof Trava.anotarVisaoOuEncerrar !== "function") {
    conferir("a trava anota o pid da conferência ou a encerra (anotarVisaoOuEncerrar)", false, true);
  } else {
    var c1 = conferenciaSolta();
    limpar();
    Trava.tomar("esteira");
    conferir("anotação que passa → \"anotou\", e a conferência segue viva",
      Trava.anotarVisaoOuEncerrar(c1, true) === "anotou" && Trava.lerPidVisao().pid === c1 && vivoDeVerdade(c1), true);

    var c2 = conferenciaSolta();
    limpar();
    Trava.tomar("esteira");
    var RESERVA = LOCK + ".visao";
    function existeReserva() { return fs.existsSync(RESERVA); }
    /* nega a criação da anotação de reserva (o arquivo ao lado do lock) */
    var escreverAnot = fs.writeFileSync;
    function negarReserva() {
      fs.writeFileSync = function (arq) {
        if (path.resolve(String(arq)) === path.resolve(RESERVA)) { var e = new Error("negado"); e.code = "EPERM"; throw e; }
        return escreverAnot.apply(fs, arguments);
      };
    }
    var renameAnot = fs.renameSync, anotou;

    /* a leitura do lock esbarra num programa segurando o arquivo por um
       instante (achado menor da revisão: 4 leituras e desistia, e a
       conferência recém-nascida era encerrada) */
    var lerAnot = fs.readFileSync, leiturasNegadas = 0;
    fs.readFileSync = function (arq) {
      if (leiturasNegadas < 12 && path.resolve(String(arq)) === path.resolve(LOCK)) {
        leiturasNegadas++; var e = new Error("ocupado"); e.code = "EBUSY"; throw e;
      }
      return lerAnot.apply(fs, arguments);
    };
    var comLeituraNegada;
    try { comLeituraNegada = Trava.anotarVisaoOuEncerrar(c1, true); } finally { fs.readFileSync = lerAnot; }
    conferir("leitura do lock negada por instantes → a anotação insiste e passa (ninguém é encerrado)",
      comLeituraNegada === "anotou" && leiturasNegadas === 12 && !existeReserva() && vivoDeVerdade(c1), true);

    /* a TROCA do lock é negada: a anotação vai para a reserva, ao lado */
    limpar();
    Trava.tomar("esteira");
    fs.renameSync = function () { var e = new Error("negado"); e.code = "EPERM"; throw e; };
    try { anotou = Trava.anotarVisaoOuEncerrar(c2, true); } finally { fs.renameSync = renameAnot; }
    conferir("troca do lock negada → a anotação vai para a reserva (\"anotou-ao-lado\"), sem encerrar ninguém",
      anotou === "anotou-ao-lado" && vivoDeVerdade(c2) && existeReserva(), true);
    conferir("a esteira enxerga a conferência pela reserva", Trava.lerPidVisao().pid, c2);
    conferir("e passa a posse para ela no fim", Trava.passarParaVisao("refino de visão"), "passou");
    conferir("o lock é da conferência e a reserva sai", donoDoLock() === c2 && !existeReserva(), true);

    /* reserva de OUTRO dono não vale para o lock de agora */
    limpar();
    Trava.tomar("esteira");
    fs.writeFileSync(RESERVA, JSON.stringify({ pid: c2, de: PID_ALHEIO, em: Date.now() }), "utf8");
    conferir("reserva feita para outro dono é ignorada", Trava.lerPidVisao().pid, null);
    fs.writeFileSync(RESERVA, JSON.stringify({ pid: c2, de: process.pid, em: Date.now() }), "utf8");
    conferir("a deste dono vale", Trava.lerPidVisao().pid, c2);
    conferir("soltar a trava leva a reserva junto", Trava.soltar() === true && !existeReserva(), true);
    fs.writeFileSync(RESERVA, JSON.stringify({ pid: c2, de: process.pid, em: Date.now() }), "utf8");
    conferir("e a tomada seguinte não herda reserva velha", Trava.tomar("esteira") === true && !existeReserva() && Trava.lerPidVisao().pid, null);

    /* dono morto + reserva: a trava segue valendo pela conferência viva */
    limpar();
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now() });
    fs.writeFileSync(RESERVA, JSON.stringify({ pid: c2, de: PID_MORTO, em: Date.now() }), "utf8");
    conferir("dono morto com a conferência viva só na reserva → continua ocupada, e a próxima busca é recusada",
      Trava.ocupada() !== null && Trava.tomar("a próxima busca") === false, true);
    try { fs.unlinkSync(RESERVA); } catch (e) { /* já saiu */ }
    conferir("sem a reserva, o mesmo lock é lixo", Trava.ocupada(), null);

    /* RESERVA QUE EXISTE E NÃO PODE SER LIDA (achado da revisão de 24/11):
       virava "sem conferência", e a saída da esteira soltava a trava. */
    limpar();
    Trava.tomar("esteira");
    fs.writeFileSync(RESERVA, "{", "utf8");
    conferir("reserva ilegível → a leitura do pid avisa que não deu para saber", Trava.lerPidVisao().ilegivel, true);
    var erroRes = console.error, saidaRes;
    console.error = function () {};
    try { saidaRes = Trava.encerrarDono("refino de visão"); } finally { console.error = erroRes; }
    conferir("a saída da esteira não solta a trava por isso (\"ilegivel\")",
      saidaRes === "ilegivel" && donoDoLock() === process.pid && existeReserva(), true);
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now() });
    conferir("dono morto com a reserva ilegível → continua ocupada, e a próxima busca é recusada",
      Trava.ocupada() !== null && Trava.tomar("a próxima busca") === false, true);
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now() - 999 * 60000 });
    conferir("mas só pelo prazo do lock: depois dele, a próxima busca toma e a reserva velha sai",
      Trava.tomar("a próxima busca") === true && !existeReserva(), true);

    /* O PRINCIPAL MORREU, UM FILHO NÃO (achado da revisão de 24/11): os
       sobreviventes do encerramento ficam anotados na reserva, e a trava vale
       enquanto um deles viver. */
    var filhoVivo = conferenciaSolta();
    limpar();
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now(), pidVisao: PID_MORTO - 1 });
    conferir("dono morto e conferência principal morta, sem mais nada → livre", Trava.ocupada(), null);
    var idFilho = identidadeReal(filhoVivo);
    fs.writeFileSync(RESERVA, JSON.stringify({ pid: PID_MORTO - 1, de: PID_MORTO, em: Date.now(),
      processos: [Object.assign({ papel: "filho", estado: "vivo", motivo: null }, idFilho)] }), "utf8");
    conferir("mas com um filho dela vivo, anotado como sobrevivente → continua ocupada",
      Trava.ocupada() !== null && Trava.tomar("a próxima busca") === false, true);
    require("../nucleo/encerrar-grupo.js")(idFilho, { memoria: {} });
    conferir("filho morto → livre", Trava.ocupada(), null);
    /* reserva de versão antiga, só com o número de quem sobrou: é dúvida. A
       tela segue ocupada; a busca seguinte confere pela tabela e entra */
    fs.writeFileSync(RESERVA, JSON.stringify({ pid: PID_MORTO - 1, de: PID_MORTO, em: Date.now(), outros: [filhoVivo] }), "utf8");
    conferir("reserva antiga, só com números → ocupada para a tela; a próxima busca confere que todos morreram e toma",
      Trava.ocupada() !== null && Trava.tomar("a próxima busca") === true, true);
    Trava.soltar();
    try { fs.unlinkSync(RESERVA); } catch (e) { /* já saiu */ }

    /* O ENCERRAMENTO FICOU SEM CONFIRMAÇÃO (achado da 6ª revisão): não se
       sabe quem sobrou, então não há pid para vigiar. A reserva marcada
       segura a trava sozinha, pelo prazo do lock: na dúvida, ocupada. */
    limpar();
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now(), pidVisao: PID_MORTO - 1 });
    fs.writeFileSync(RESERVA, JSON.stringify({ pid: PID_MORTO - 1, de: PID_MORTO, em: Date.now(), outros: [], semConfirmar: true }), "utf8");
    /* para a tela (que não lê a tabela) segue ocupada; a busca seguinte
       confere pela tabela de processos: ninguém da conferência existe, toma */
    conferir("dono morto, encerramento da conferência sem confirmação → continua ocupada para quem só pergunta, sem pid nenhum para vigiar",
      Trava.ocupada() !== null, true);
    conferir("e a próxima busca confere pela tabela que não sobrou ninguém, e toma",
      Trava.tomar("a próxima busca") === true && !existeReserva(), true);
    Trava.soltar();
    limpar();
    gravarLock({ pid: PID_MORTO, dono: "esteira", em: Date.now() - 999 * 60000, pidVisao: PID_MORTO - 1 });
    fs.writeFileSync(RESERVA, JSON.stringify({ pid: PID_MORTO - 1, de: PID_MORTO, em: Date.now(), outros: [], semConfirmar: true }), "utf8");
    conferir("mas só pelo prazo do lock: depois dele a próxima busca toma",
      Trava.tomar("a próxima busca") === true && !existeReserva(), true);
    Trava.soltar();

    /* lock E reserva negados: aí sim a conferência é encerrada */
    limpar();
    Trava.tomar("esteira");
    fs.renameSync = function () { var e = new Error("negado"); e.code = "EPERM"; throw e; };
    negarReserva();
    try { anotou = Trava.anotarVisaoOuEncerrar(c2, true); } finally { fs.renameSync = renameAnot; fs.writeFileSync = escreverAnot; }
    conferir("anotação negada no lock e na reserva, com busca em andamento → a conferência é encerrada", anotou, "encerrou");
    conferir("e não está mais rodando", vivoDeVerdade(c2), false);
    conferir("a trava continua com a esteira (quem solta é ela)", donoDoLock(), process.pid);

    /* a anotação passa DURANTE a espera (o encerramento estava negado): a
       conferência fica, anotada, e a esteira vai passar a posse para ela */
    var c2b = conferenciaSolta();
    limpar();
    Trava.tomar("esteira");
    var negarTroca = true, anotouDepois;
    fs.renameSync = function () {
      if (negarTroca) { var e = new Error("negado"); e.code = "EPERM"; throw e; }
      return renameAnot.apply(fs, arguments);
    };
    var negadasAnot = 0;
    var desfazerAnot = negarEncerramento(Infinity, function () { if (++negadasAnot >= 2) negarTroca = false; });
    negarReserva();
    try { anotouDepois = Trava.anotarVisaoOuEncerrar(c2b, true); }
    finally { desfazerAnot(); fs.renameSync = renameAnot; fs.writeFileSync = escreverAnot; }
    conferir("encerramento negado e a anotação passa no meio da espera → \"anotou\"", anotouDepois, "anotou");
    conferir("a conferência segue viva e está anotada na trava",
      vivoDeVerdade(c2b) && Trava.lerPidVisao().pid === c2b && donoDoLock() === process.pid, true);

    /* A CONFERÊNCIA É FILHA DIRETA DE QUEM A ENCERRA (como na coleta de
       verdade). No Linux o filho morto fica esperando o pai recolhê-lo
       (zumbi) e ainda responde como vivo; a coleta, que espera sem girar o
       próprio laço, nunca o recolhe. Com a espera sem teto isso virava uma
       busca presa para sempre (achado da revisão de 24/11; o job Linux do
       commit 8ac7657 reprovou por isso). */
    var direto = cp.spawn(process.execPath, ["-e", "setTimeout(function(){},120000)"],
      { detached: true, stdio: "ignore", windowsHide: true });
    direto.unref();
    soltos.push(direto.pid);
    limpar();
    Trava.tomar("esteira");
    fs.renameSync = function () { var e = new Error("negado"); e.code = "EPERM"; throw e; };
    negarReserva();
    var tDireto = Date.now(), comFilhoDireto;
    try { comFilhoDireto = Trava.anotarVisaoOuEncerrar(direto.pid, true); }
    finally { fs.renameSync = renameAnot; fs.writeFileSync = escreverAnot; }
    /* Três checagens separadas, para a falha dizer qual delas caiu. O teto de
       tempo é 90 s, não 30: com a máquina carregada (CI self-hosted dividindo
       CPU) cada volta lê a tabela de processos em vários segundos e a espera
       passou de 30 s sem defeito, reprovando o publicar.js 1.3.0 (11/12/2026).
       90 s continua provando o que importa: a espera termina, longe do prazo
       da trava (TTL em minutos). */
    var duracaoDireto = Date.now() - tDireto;
    conferir("filha direta, lock e reserva negados → é encerrada", comFilhoDireto, "encerrou");
    conferir("e a espera TERMINA, não fica presa no processo morto (< 90 s; levou " + Math.round(duracaoDireto / 1000) + " s)",
      duracaoDireto < 90000, true);
    conferir("e o processo está morto de verdade", vivoDeVerdade(direto.pid), false);

    var c3 = conferenciaSolta();
    limpar();
    conferir("sem trava nenhuma (coleta rodada solta) → não encerra: a conferência toma a dela",
      Trava.anotarVisaoOuEncerrar(c3, false) === "sem-trava" && vivoDeVerdade(c3), true);
    matarSoltos();
  }
  /* A coleta de verdade não roda aqui (ela abre navegador e rede): a ligação
     dela com a decisão testada acima é conferida no texto. */
  conferir("o scripts/coleta.js anota pela decisão da trava (anotarVisaoOuEncerrar)",
    /Trava\.anotarVisaoOuEncerrar\(quem, !!donoDaTrava, completar\)/.test(
      fs.readFileSync(path.join(__dirname, "..", "nucleo", "disparar-conferencia.js"), "utf8")) &&
    /dispararConferencia\(script, idsVisao\)/.test(fs.readFileSync(path.join(__dirname, "coleta.js"), "utf8")), true);

  console.log("\nfalha de disco — não deixa lock vazio nem trava sem prazo");

  /* Disco cheio no meio do tomar(): o arquivo nasce e a escrita falha.
     Até 23/11/2026 a busca SEGUIA, com um aviso no terminal e sem trava
     nenhuma. Agora é recusada (LUC-458): quem não grava a trava também não
     grava a fila nem o painel. O arquivo vazio não pode ficar: vazio conta
     como ocupado, e seguraria a próxima busca por 45 min. */
  limpar();
  var writeSyncReal = fs.writeSync, warnReal = console.warn;
  fs.writeSync = function () { var e = new Error("disco cheio"); e.code = "ENOSPC"; throw e; };
  var comDiscoCheio, recadoDisco;
  try { comDiscoCheio = Trava.tomar("esteira"); recadoDisco = Trava.mensagem(); }
  finally { fs.writeSync = writeSyncReal; }
  conferir("disco cheio ao gravar a trava → a busca é RECUSADA (não segue sem trava)", comDiscoCheio, false);
  conferir("e não fica lock vazio para trás", existeLock(), false);
  conferir("a mensagem não diz que há outra busca (não há)", /busca em andamento/.test(recadoDisco), false);
  conferir("ela diz que não deu para gravar e o que fazer",
    /^Não deu para gravar[\s\S]*libere espaço ou reinstale/.test(recadoDisco), true);
  conferir("sem \"undefined\", \"NaN\" nem comando de apagar arquivo", /undefined|NaN|apague/.test(recadoDisco), false);
  conferir("a próxima busca toma a trava normalmente", Trava.tomar("esteira"), true);
  /* a mensagem só usa o motivo guardado quando não há lock: por isso solta antes de perguntar */
  Trava.soltar();
  conferir("e o motivo antigo não fica grudado na mensagem (a tomada seguinte o apaga)",
    /^Já existe uma busca em andamento/.test(Trava.mensagem()), true);

  /* Criar a pasta sobre um arquivo dá EEXIST em alguns sistemas. Lido como
     "o lock já existe", viraria "já existe uma busca" sem busca nenhuma. */
  limpar();
  var mkdirReal = fs.mkdirSync;
  fs.mkdirSync = function (p) {
    if (path.resolve(String(p)) === path.resolve(path.dirname(LOCK))) { var e = new Error("já existe, e é arquivo"); e.code = "EEXIST"; throw e; }
    return mkdirReal.apply(fs, arguments);
  };
  var pastaEExist, recadoEExist;
  try { pastaEExist = Trava.tomar("esteira"); recadoEExist = Trava.mensagem(); }
  finally { fs.mkdirSync = mkdirReal; }
  conferir("a PASTA da trava dá \"já existe\" (é um arquivo) → recusa por não gravar, não por haver busca",
    pastaEExist === false && /^Não deu para gravar/.test(String(recadoEExist)), true);

  /* Negativa que passa sozinha (antivírus, sincronizador): o `wx` insiste. */
  limpar();
  var abrirReal = fs.openSync, negativas = 0;
  fs.openSync = function (arq) {
    if (path.resolve(String(arq)) === path.resolve(LOCK) && negativas < 5) {
      negativas++; var e = new Error("negado"); e.code = "EPERM"; throw e;
    }
    return abrirReal.apply(fs, arguments);
  };
  var depoisDeInsistir;
  try { depoisDeInsistir = Trava.tomar("esteira"); } finally { fs.openSync = abrirReal; }
  conferir("criação negada 5 vezes e depois aceita → toma, e o lock existe e é meu",
    depoisDeInsistir === true && negativas === 5 && donoDoLock(), process.pid);

  /* Negativa que não passa: recusa, depois de insistir de verdade. */
  limpar();
  negativas = 0;
  fs.openSync = function (arq) {
    if (path.resolve(String(arq)) === path.resolve(LOCK)) {
      negativas++; var e = new Error("negado"); e.code = "EACCES"; throw e;
    }
    return abrirReal.apply(fs, arguments);
  };
  var semPermissao, recadoPermissao;
  try { semPermissao = Trava.tomar("esteira"); recadoPermissao = Trava.mensagem(); }
  finally { fs.openSync = abrirReal; }
  conferir("criação sempre negada → recusa", semPermissao, false);
  conferir("depois de insistir (mais de 50 tentativas)", negativas > 50, true);
  conferir("com a mensagem de \"não deu para gravar\"", /^Não deu para gravar/.test(recadoPermissao), true);

  /* "DELETE PENDING" NO WINDOWS (LUC-458): logo depois de um soltar(), o
     arquivo ainda está sendo apagado e o sistema nega a criação E a leitura
     por alguns milissegundos. Lido como "ilegível, sem idade", isso era uma
     recusa falsa: "já existe uma busca", de uma trava que acabou de sair. */
  limpar();
  var lerReal = fs.readFileSync, statReal = fs.statSync, pendentes = 6;
  function pendente(arq) { return pendentes > 0 && path.resolve(String(arq)) === path.resolve(LOCK); }
  function nega() { var e = new Error("apagando"); e.code = "EPERM"; throw e; }
  fs.openSync = function (arq) { if (pendente(arq)) { pendentes--; nega(); } return abrirReal.apply(fs, arguments); };
  fs.readFileSync = function (arq) { if (pendente(arq)) nega(); return lerReal.apply(fs, arguments); };
  fs.statSync = function (arq) { if (pendente(arq)) nega(); return statReal.apply(fs, arguments); };
  var depoisDeApagar;
  try { depoisDeApagar = Trava.tomar("esteira"); }
  finally { fs.openSync = abrirReal; fs.readFileSync = lerReal; fs.statSync = statReal; }
  conferir("arquivo ainda sendo apagado (cria e lê negados por instantes) → espera e toma",
    depoisDeApagar === true && donoDoLock(), process.pid);

  /* O mesmo "delete pending" quando quem apagou foi o próprio tomar(), ao
     limpar um lock órfão: a criação seguinte é negada por instantes. */
  limpar();
  gravarLock({ pid: PID_MORTO, dono: "esteira que morreu", em: Date.now() });
  var apagarReal = fs.unlinkSync, apagou = false, negadasOrfao = 0;
  fs.unlinkSync = function (arq) {
    if (path.resolve(String(arq)) === path.resolve(LOCK)) apagou = true;
    return apagarReal.apply(fs, arguments);
  };
  fs.openSync = function (arq) {
    if (apagou && negadasOrfao < 4 && path.resolve(String(arq)) === path.resolve(LOCK)) { negadasOrfao++; nega(); }
    return abrirReal.apply(fs, arguments);
  };
  var depoisDoOrfao;
  try { depoisDoOrfao = Trava.tomar("esteira"); }
  finally { fs.openSync = abrirReal; fs.unlinkSync = apagarReal; }
  conferir("lock órfão apagado e a criação negada por instantes → insiste e toma",
    depoisDoOrfao === true && negadasOrfao === 4 && donoDoLock(), process.pid);

  /* O mesmo, sem simular, onde ele acontece: no Windows, um leitor com o lock
     aberto faz o arquivo apagado continuar "existindo" até ele fechar. */
  if (process.platform === "win32") {
    limpar();
    Trava.tomar("esteira");
    var marca = path.join(tmp, "leitor-abriu");
    var leitor = cp.spawn(process.execPath, ["-e",
      "var fs=require('fs');var fd=fs.openSync(" + JSON.stringify(LOCK) + ",'r');" +
      "fs.writeFileSync(" + JSON.stringify(marca) + ",'1');" +
      "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,120);fs.closeSync(fd);"],
      { stdio: "ignore", windowsHide: true });
    var limiteLeitor = Date.now() + 10000;
    while (!fs.existsSync(marca) && Date.now() < limiteLeitor) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    Trava.soltar();
    var logoDepois = Trava.tomar("a busca seguinte");
    conferir("Windows: soltar com um leitor de arquivo aberto e tomar em seguida → toma (sem recusa falsa)",
      logoDepois === true && donoDoLock(), process.pid);
    try { leitor.kill(); } catch (e) { /* já saiu */ }
  }

  /* A pasta da trava não pode ser criada (aqui: o caminho passa por um
     arquivo). Sem monkeypatch, num processo à parte, como a esteira faz. */
  var estorvo = path.join(tmp, "estorvo.txt");
  fs.writeFileSync(estorvo, "sou um arquivo, não uma pasta", "utf8");
  var semPasta = cp.spawnSync(process.execPath, ["-e",
    "var T=require(" + JSON.stringify(path.join(__dirname, "..", "nucleo", "trava.js")) + ");" +
    "var r=T.tomar('esteira');process.stdout.write(JSON.stringify({tomou:r,recado:T.mensagem()}));"],
    { encoding: "utf8", windowsHide: true,
      env: Object.assign({}, process.env, { JOOM_TRAVA_ARQ: path.join(estorvo, "dados", ".esteira.lock") }) });
  var rSemPasta = {};
  try { rSemPasta = JSON.parse(semPasta.stdout); } catch (e) { /* fica vazio */ }
  conferir("pasta da trava impossível de criar → a busca é recusada", rSemPasta.tomou, false);
  conferir("e a mensagem é a de \"não deu para gravar\", não a de \"já existe uma busca\"",
    /^Não deu para gravar/.test(String(rSemPasta.recado)), true);

  /* O sistema pode gravar menos do que recebeu sem dar erro. Lock pela
     metade é ilegível e seguraria a busca do próprio dono. */
  limpar();
  fs.writeSync = function (fd, dado, de, quanto) { return writeSyncReal.call(fs, fd, dado, de, Math.min(quanto, 5)); };
  var aosPedacos;
  try { aosPedacos = Trava.tomar("esteira"); } finally { fs.writeSync = writeSyncReal; }
  conferir("escrita que sai aos pedaços → o lock fica inteiro e é meu", aosPedacos === true && donoDoLock(), process.pid);

  limpar();
  fs.writeSync = function () { return 0; };
  console.warn = function () {};
  try { Trava.tomar("esteira"); } finally { fs.writeSync = writeSyncReal; console.warn = warnReal; }
  conferir("escrita que não avança → não fica lock pela metade", existeLock(), false);

  /* No Windows, abrir o lock no instante em que o dono o troca pode dar EPERM
     em vez de "já existe". Com um dono vivo ali, isso não pode virar "a busca
     segue sem trava". */
  if (Trava.processoVivo(PID_ALHEIO)) {
    limpar();
    gravarLock({ pid: PID_ALHEIO, dono: "esteira alheia", em: Date.now() });
    var openReal = fs.openSync, avisosAbrir = [];
    fs.openSync = function (arq) {
      if (path.resolve(String(arq)) === path.resolve(LOCK)) { var e = new Error("negado"); e.code = "EPERM"; throw e; }
      return openReal.apply(fs, arguments);
    };
    console.warn = function (t) { avisosAbrir.push(String(t)); };
    var comDonoVivo;
    try { comDonoVivo = Trava.tomar("segunda"); } finally { fs.openSync = openReal; console.warn = warnReal; }
    conferir("abrir o lock dá EPERM com o dono vivo → recusa (não \"segue sem trava\")", comDonoVivo, false);
    conferir("e o lock continua sendo do outro", donoDoLock(), PID_ALHEIO);
    conferir("sem o aviso de \"segue sem trava\"", avisosAbrir.length, 0);
  }

  /* Erro de leitura que não passa (permissão errada no arquivo): ocupada
     enquanto o arquivo é recente, e livre depois do TTL, como o conteúdo
     inválido. Antes da revisão ficava ocupada sem prazo. */
  limpar();
  gravarLock({ pid: PID_ALHEIO, dono: "de alguém", em: Date.now() });
  var leituraReal = fs.readFileSync;
  fs.readFileSync = function (arq) {
    if (path.resolve(String(arq)) === path.resolve(LOCK)) { var e = new Error("sem permissão"); e.code = "EACCES"; throw e; }
    return leituraReal.apply(fs, arguments);
  };
  var negadaRecente, negadaVelha;
  try {
    negadaRecente = Trava.ocupada();
    envelhecer(LOCK, 999);
    negadaVelha = Trava.ocupada();
  } finally { fs.readFileSync = leituraReal; }
  conferir("leitura negada, arquivo recente → ocupada", negadaRecente !== null, true);
  conferir("leitura negada, arquivo parado há mais que o TTL → libera", negadaVelha, null);

  console.log("\nregistro das batidas — a linha que não foi gravada fica contada");
  (function () {
    var lockReg = path.join(tmp, "registro-negado", ".esteira.lock");
    fs.mkdirSync(path.dirname(lockReg), { recursive: true });
    var r = cp.spawnSync(process.execPath, ["-e",
      "var fs=require('fs');var T=require(" + JSON.stringify(path.join(__dirname, "..", "nucleo", "trava.js")) + ");" +
      "var antes=T.registrosNaoGravados();T.tomar('medição');" +
      "fs.appendFileSync=function(){var e=new Error('negado');e.code='EACCES';throw e;};" +
      "fs.renameSync=function(){var e=new Error('negado');e.code='EPERM';throw e;};" +
      "T.manterViva();setTimeout(function(){console.log(JSON.stringify([antes,T.registrosNaoGravados(),fs.existsSync(T.LOG_BATIDAS)]));process.exit(0);},900);"],
      { encoding: "utf8", windowsHide: true, timeout: 30000,
        env: Object.assign({}, process.env, { JOOM_TRAVA_ARQ: lockReg, JOOM_TRAVA_BATIMENTO_MS: "100" }) });
    var v = null;
    try { v = JSON.parse(String(r.stdout || "").trim().split("\n").pop()); } catch (e) { /* fica null */ }
    conferir("batidas perdidas com o registro negado → nenhuma linha no arquivo, e o processo sabe quantas não gravou",
      !!v && v[0] === 0 && v[1] >= 1 && v[2] === false, true);
  })();

  console.log("\nmedição — registro que não deu para ler não vira \"zero batidas perdidas\"");

  /* O medidor da trava (ferramenta do time, não acompanha o pacote) lê as
     perdas do registro do produto. Um erro de leitura virava lista vazia:
     "0 perdidas", "não chegou a 3", com cara de medida válida (achado da
     revisão de 24/11/2026). */
  /* O medidor é ferramenta do time e não vai no pacote: lá não há o que conferir. */
  var Medir = null;
  if (!fs.existsSync(path.join(__dirname, "medir-trava-windows.js"))) {
    console.log("  ·    pulado: o medidor não acompanha esta cópia (pacote)");
  } else {
    try { Medir = require("./medir-trava-windows.js"); } catch (e) { /* fica null */ }
    conferir("o medidor expõe a leitura do registro", !!Medir && typeof Medir.lerRegistro, "function");
  }
  if (Medir && Medir.lerRegistro) {
    var semRegistro = Medir.lerRegistro(path.join(tmp, "nao-existe.log"));
    conferir("registro ausente → medida válida, sem perdas", JSON.stringify(semRegistro), JSON.stringify({ ok: true, linhas: [] }));
    var regOk = path.join(tmp, "registro.log");
    fs.writeFileSync(regOk, "a seguidas=1\nb seguidas=2\n", "utf8");
    conferir("registro legível → as linhas", Medir.lerRegistro(regOk).linhas.length, 2);
    var naoLeu = Medir.lerRegistro(tmp);     /* uma pasta: existe e não pode ser lida como arquivo */
    conferir("registro que existe e não pode ser lido → medida INDISPONÍVEL (não zero)",
      naoLeu.ok === false && !("linhas" in naoLeu) && typeof naoLeu.erro, "string");
    /* O REGISTRO QUE NÃO GRAVOU (achado da 6ª revisão): o dono perdeu
       batidas, não conseguiu escrever a linha, e o arquivo ausente virava
       "0 perdidas". O dono agora conta as linhas que não gravou. */
    var lerOk = { ok: true, linhas: [] };
    conferir("dono que gravou tudo, registro ausente → a medida vale", Medir.motivoDeIndisponivel({ tomou: true, semRegistro: 0 }, lerOk), null);
    conferir("dono que NÃO conseguiu gravar uma linha do registro → medida INDISPONÍVEL (não zero)",
      /não conseguiu gravar 1 linha/.test(String(Medir.motivoDeIndisponivel({ tomou: true, semRegistro: 1 }, lerOk))), true);
    conferir("dono que não diz se gravou → medida INDISPONÍVEL",
      typeof Medir.motivoDeIndisponivel({ tomou: true }, lerOk), "string");
    conferir("registro que não deu para ler segue indisponível", typeof Medir.motivoDeIndisponivel({ tomou: true, semRegistro: 0 }, { ok: false, erro: "EBUSY" }), "string");
    var baseMed = path.join(tmp, "medicoes");
    var pastaMed = Medir.criarPasta(baseMed);
    conferir("a pasta da medição nasce dentro da base, com nome próprio",
      path.dirname(pastaMed) === baseMed && /^medicao-trava-/.test(path.basename(pastaMed)), true);
    var alheia = path.join(tmp, "pasta-de-outra-coisa");
    fs.mkdirSync(alheia, { recursive: true });
    var logReal = console.log; console.log = function () {};
    var apagouAlheia, apagouMedida;
    try { apagouAlheia = Medir.apagarPasta(alheia, baseMed); apagouMedida = Medir.apagarPasta(pastaMed, baseMed); }
    finally { console.log = logReal; }
    conferir("o medidor não apaga pasta que não criou", apagouAlheia === false && fs.existsSync(alheia), true);
    conferir("e apaga a dele", apagouMedida === true && !fs.existsSync(pastaMed), true);
  }

  console.log("\nsoltar — só o que é seu");

  limpar();
  Trava.tomar("esteira");
  conferir("solto o meu", Trava.soltar(), true);
  conferir("e o arquivo some", existeLock(), false);

  if (Trava.processoVivo(PID_ALHEIO)) {
    limpar();
    gravarLock({ pid: PID_ALHEIO, dono: "esteira alheia", em: Date.now() });
    conferir("NÃO solto o de outro que está vivo", Trava.soltar(), false);
    conferir("e o lock dele continua lá", existeLock(), true);
  }

  /* Lock inativo é lixo: qualquer um limpa, senão o cliente fica travado até
     alguém apagar o arquivo na mão. */
  limpar();
  gravarLock({ pid: PID_MORTO, dono: "esteira que morreu", em: Date.now() });
  conferir("solto o órfão (é lixo)", Trava.soltar(), true);
  conferir("e o arquivo some", existeLock(), false);

  console.log("\npassarPara — a posse muda de dono");

  limpar();
  Trava.tomar("esteira");
  Trava.passarPara(PID_MORTO, "refino de visão");
  conferir("o lock passou para o outro pid", donoDoLock(), PID_MORTO);
  /* Quem passou a posse não solta mais o que passou — mas aqui o novo dono
     está morto, então o lock é lixo e some. É o desenho: lock órfão não pode
     deixar ninguém travado. */
  conferir("e o órfão resultante é limpável", Trava.soltar(), true);

  console.log("\nTTL — um número inválido não pode desligar a trava");

  /* TTL_MIN é lido no require, então isto roda num processo à parte. Com o
     `|| 45` sozinho, JOOM_TRAVA_TTL_MIN=-5 passava: TTL negativo faz todo lock
     nascer estourado, e a trava deixa de travar sem dizer nada. */
  /* A IDADE do lock entra como parâmetro, e não "agora": a primeira versão
     gravava `em: Date.now()` e dependia de o filho demorar mais que o TTL para
     chegar ao `tomar()` — passava no Windows e reprovava no Linux, que é mais
     rápido. Teste que depende de quanto o computador demora não mede nada. */
  function ttlDoFilho(valor, idadeMs) {
    var r = cp.spawnSync(process.execPath, ["-e",
      "var T=require('" + path.join(__dirname, "..", "nucleo", "trava.js").replace(/\\/g, "\\\\") + "');" +
      "var fs=require('fs');" +
      "fs.mkdirSync(require('path').dirname(process.env.JOOM_TRAVA_ARQ),{recursive:true});" +
      "fs.writeFileSync(process.env.JOOM_TRAVA_ARQ, JSON.stringify(" +
      "{pid:process.ppid,dono:'x',em:Date.now()-" + Number(idadeMs || 0) + "}));" +
      "process.stdout.write(String(T.tomar('nova')));"
    ], {
      encoding: "utf8",
      env: Object.assign({}, process.env, { JOOM_TRAVA_TTL_MIN: valor, JOOM_TRAVA_ARQ: LOCK })
    });
    return String(r.stdout || "").trim();
  }

  limpar();
  conferir("TTL negativo é ignorado (lock de 1 min continua valendo)", ttlDoFilho("-5", 60000), "false");
  limpar();
  conferir("TTL vazio é ignorado", ttlDoFilho("", 60000), "false");
  limpar();
  conferir("TTL de 2 min libera um lock de 1 hora", ttlDoFilho("2", 3600000), "true");
  limpar();
  conferir("e segura um lock de 1 minuto", ttlDoFilho("2", 60000), "false");
} catch (e) {
  conferir("os casos síncronos rodaram até o fim (" + e.message + ")", false, true);
}

/* ═══════════ A TRAVA VALE ENQUANTO O DONO ESTIVER VIVO E BATENDO ═══════════

   Medido na busca real de 01/10/2026 ("disco de corte"): a conferência durou
   47 min, e aos 45,6 min, com o dono (o refino de visão, pid 42944) vivo e
   trabalhando, `Trava.ocupada()` respondia null. O TTL de 45 min contava a
   idade do lock, sem renovação — e o botão "Procurar produto" ficava liberado
   com um vigia vivo na pasta: uma segunda busca entraria por cima da primeira.

   O certo é o molde do vigia.js: o dono bate, e o lock vale enquanto o pid
   está vivo E o batimento é recente. Dono morto solta na hora; dono vivo que
   parou de bater (laço travado, pid reaproveitado) solta quando o batimento
   envelhece. Aqui os prazos são encurtados por variável — TTL de 1,2 s e
   batimento de 1 s (tolerância de 3 s) —, e os donos são processos de verdade.
   A tolerância antiga de1,5s falhava sob disputa de CPU. Os casos de dono
   pendurado continuam esperando4,5s, acima da tolerância; não mudam os limites
   de produção nem se aceita dono sem batimento. */

var MOD_TRAVA = path.join(__dirname, "..", "nucleo", "trava.js").replace(/\\/g, "\\\\");
var ENV_CURTO = Object.assign({}, process.env, {
  JOOM_TRAVA_ARQ: LOCK, JOOM_TRAVA_TTL_MIN: "0.02", JOOM_TRAVA_BATIMENTO_MS: "1000"
});

function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* a pergunta do painel e do vigia, feita por um terceiro processo com os
   mesmos prazos curtos (o TTL é lido no require) */
function ocupadaVistaDeFora() {
  var r = cp.spawnSync(process.execPath, ["-e",
    "process.stdout.write(String(!!require('" + MOD_TRAVA + "').ocupada()))"],
    { encoding: "utf8", env: ENV_CURTO });
  return String(r.stdout || "").trim();
}

/* um dono de verdade: toma a trava (ou espera recebê-la) e bate */
function donoQueBate(codigoDepois, recebe) {
  return cp.spawn(process.execPath, ["-e",
    "var T=require('" + MOD_TRAVA + "');" +
    (recebe ? "" : "T.tomar('refino de visão');") +
    "if (T.manterViva) T.manterViva();" +
    (codigoDepois || "") +
    "setTimeout(function(){ process.exit(0); }, 15000);"],
    { env: ENV_CURTO, stdio: "ignore" });
}

async function casosDoBatimento() {
  console.log("\nbatimento — o dono vivo além do limite de idade continua dono");

  limpar();
  var vivo = donoQueBate("");
  try {
    await esperar(4500);   /* quase4× o TTL de1,2s e acima da tolerância de3s */
    conferir("dono vivo e batendo, lock mais velho que o TTL → a trava continua", ocupadaVistaDeFora(), "true");
    conferir("e uma segunda busca é recusada", (function () {
      var r = cp.spawnSync(process.execPath, ["-e",
        "process.stdout.write(String(require('" + MOD_TRAVA + "').tomar('segunda')))"],
        { encoding: "utf8", env: ENV_CURTO });
      return String(r.stdout || "").trim();
    })(), "false");
  } finally { vivo.kill(); }

  await esperar(300);
  conferir("dono morto → a trava solta na hora", ocupadaVistaDeFora(), "false");

  console.log("\nbatimento — a posse passada para a visão também bate");

  /* o caminho de verdade: a esteira toma (sem bater, ela roda passos síncronos)
     e passa a posse ao processo da visão, que já estava batendo à espera dela */
  limpar();
  var visao = donoQueBate("", true);
  try {
    await esperar(300);
    cp.spawnSync(process.execPath, ["-e",
      "var T=require('" + MOD_TRAVA + "'); T.tomar('esteira'); T.passarPara(" + visao.pid + ", 'refino de visão');"],
      { env: ENV_CURTO });
    conferir("a posse foi para o pid da visão", donoDoLock(), visao.pid);
    await esperar(4500);
    conferir("a visão bate depois de receber a posse → a trava continua além do TTL", ocupadaVistaDeFora(), "true");
  } finally { visao.kill(); }

  console.log("\nbatimento — dono vivo que parou de bater perde a trava");

  /* o laço do dono trava (um trecho síncrono sem fim): o pid continua vivo,
     mas o batimento envelhece — é o que separa "trabalhando" de "pendurado",
     e também o que protege de um pid reaproveitado por outro programa */
  limpar();
  var pendurado = donoQueBate("setTimeout(function(){ var t=Date.now(); while(Date.now()-t<14000){} }, 400);");
  try {
    /* O relógio começa quando o dono TOMOU a trava, não quando o processo foi
       lançado: com a máquina carregada o Node leva mais de 1,5 s para subir, a
       última batida fica mais nova que a tolerância e o caso reprovava sem
       defeito nenhum (visto em 18/11/2026, numa máquina com outros testes). */
    var limitePendurado = Date.now() + 10000;
    while (donoDoLock() !== pendurado.pid && Date.now() < limitePendurado) await esperar(50);
    await esperar(4500);
    conferir("dono vivo, sem bater há mais de 3 batimentos → a trava solta", ocupadaVistaDeFora(), "false");
  } finally { pendurado.kill(); }

  console.log("\nbatimento — lock antigo, sem batimento, continua no TTL");

  limpar();
  gravarLock({ pid: PID_ALHEIO, dono: "esteira (sem batimento)", em: Date.now() - 999 * 60000 });
  conferir("lock sem batimento e mais velho que o TTL → solta (como sempre)", ocupadaVistaDeFora(), "false");
  limpar();
  gravarLock({ pid: PID_ALHEIO, dono: "esteira (sem batimento)", em: Date.now() });
  conferir("lock sem batimento e novo → segura", ocupadaVistaDeFora(), "true");

  console.log("\nquem segura a trava durante a visão bate de verdade");

  /* Os dois donos da visão: o laço deles tem de girar para o batimento sair.
     O conferir-ficha.js esperava a ficha (~20 min) e a conferência (~47 min)
     com execFileSync — laço parado, batimento parado. */
  var cf = fs.readFileSync(path.join(__dirname, "conferir-ficha.js"), "utf8");
  var rv = fs.readFileSync(path.join(__dirname, "refinar-visao.js"), "utf8");
  /* Desde 02/10/2026 os dois chamam tomarParaConferir(), que herda ou toma a
     trava e BATE (manterViva) nos dois casos — ver nucleo/trava.js. */
  var tv = fs.readFileSync(path.join(__dirname, "..", "nucleo", "trava.js"), "utf8");
  var corpoTomar = (tv.match(/function tomarParaConferir\([^)]*\)\s*\{[\s\S]*?\n\}/) || [""])[0];
  conferir("o tomarParaConferir bate nos dois caminhos (herdada e tomada)",
    (corpoTomar.match(/manterViva\(\)/g) || []).length, 2);
  var bate = /trava\.js"\)\.(manterViva|tomarParaConferir)\(\)|Trava\.(manterViva|tomarParaConferir)\(\)/;
  conferir("o conferir-ficha.js bate (manterViva ou tomarParaConferir)", bate.test(cf), true);
  conferir("e espera as etapas longas sem parar o laço (await, não execFileSync)",
    /await rodar\("ficha-produto\.js"/.test(cf) && /await rodar\("conferir-candidatos\.js"/.test(cf) &&
    !/function rodar\([^)]*\)\s*\{\s*execFileSync/.test(cf), true);
  conferir("o refinar-visao.js bate (manterViva ou tomarParaConferir)", bate.test(rv), true);
}

/* ═══════════ O PAINEL DIZ O QUE A TRAVA SABE ═══════════

   Na mesma busca de 01/10/2026 a tela mostrava a barra em 100% e nenhum card:
   uma salvaguarda local de 12 min virava a barra para "concluída" enquanto a
   seção de resultados escondia os 29 cards do léxico porque o pedido seguia
   "rodando". Morta a conferência, a tela ficava igual para sempre. Ela não
   tinha como distinguir "trabalhando" de "parada" — quem sabe é a trava.

   Aqui o server.js de verdade sobe numa pasta descartável e o /api/progresso
   tem de dizer, pela trava, se a conferência está rodando ou interrompida; e
   a decisão da tela (situacaoDaBusca, recortada do app.js) tem de mostrar os
   cards nos dois casos e só dizer "concluída" quando o servidor disser. */

async function casosDoPainel() {
  console.log("\npainel — a fase da busca vem da trava, não do tempo de página aberta");

  var appSrc = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");

  /* a frase do "sem-confirmar" (LUC-511): executada, não casada por texto */
  var mf = /\n  function fraseSemConfirmar\(conf, agora\)\s*\{([\s\S]*?)\n  \}/.exec(appSrc);
  conferir("fraseSemConfirmar mora no corpo do app.js", !!mf, true);
  if (mf) {
    var frase = new Function("conf", "agora", mf[1]);
    var agoraF = 1e12;
    var comCards = frase({ situacao: "sem-confirmar", painelInicial: true, cards: 29, venceEm: agoraF + 12 * 60000 }, agoraF);
    var semPainel = frase({ situacao: "sem-confirmar", painelInicial: false, cards: 0, venceEm: agoraF + 12 * 60000 }, agoraF);
    var semPrazo = frase({ situacao: "sem-confirmar", painelInicial: true, cards: 3, venceEm: null }, agoraF);
    conferir("com o painel deste pedido: conta os cards e dá o prazo da trava",
      JSON.stringify([/29 cards abaixo são do painel inicial/.test(comCards), /em até 12 min/.test(comCards)]), "[true,true]");
    conferir("sem o painel deste pedido: não diz que os cards são dele",
      JSON.stringify([/cards? abaixo/.test(semPainel), /não está disponível agora/.test(semPainel)]), "[false,true]");
    conferir("sem prazo lido: não promete prazo", /\d+ min/.test(semPrazo), false);
  }
  var alerta = /\n  function pintarAlertaAndamento\(p, prontas, pct\)\s*\{([\s\S]*?)\n  \}\n/.exec(appSrc);
  conferir("o alarme \"não avança\" se cala quando a vez está presa pela dúvida",
    !!alerta && /situacao === "sem-confirmar"\) return calado\(\)/.test(alerta[1]), true);
  var m = /\n  function situacaoDaBusca\(p, d\)\s*\{([\s\S]*?)\n  \}/.exec(appSrc);
  conferir("situacaoDaBusca mora no corpo do app.js", !!m, true);
  if (m) {
    var sit = new Function("p", "d", m[1]);
    var d = { pedido: "P1" };
    var viva = sit({ pedido: "P1", fase: "rodando", conferencia: { situacao: "rodando" } }, d);
    var parada = sit({ pedido: "P1", fase: "rodando", conferencia: { situacao: "interrompida" } }, d);
    var sincrona = sit({ pedido: "P1", fase: "rodando", conferencia: null }, d);
    var feita = sit({ pedido: "P1", fase: "concluido" }, d);
    conferir("conferência rodando → os cards do painel inicial APARECEM", viva.esconderCards, false);
    var presaSit = sit({ pedido: "P1", fase: "rodando", conferencia: { situacao: "sem-confirmar" } }, d);
    conferir("presa pela dúvida → os cards aparecem e a busca segue em andamento", JSON.stringify([presaSit.esconderCards, presaSit.emAndamento]), "[false,true]");
    conferir("e a busca segue em andamento, não concluída", JSON.stringify([viva.emAndamento, viva.concluida]), "[true,false]");
    conferir("conferência interrompida → os cards aparecem", parada.esconderCards, false);
    conferir("e a busca não está em andamento nem concluída", JSON.stringify([parada.emAndamento, parada.concluida]), "[false,false]");
    conferir("parte síncrona ainda rodando → os cards seguem escondidos", sincrona.esconderCards, true);
    conferir("concluída só quando o servidor diz", feita.concluida, true);
  }
  conferir("a seção de resultados decide por situacaoDaBusca",
    /var rodando = situacaoDaBusca\(p, d\)\.esconderCards;/.test(appSrc), true);
  conferir("a barra só fica \"completa\" quando a busca concluiu",
    /classList\.toggle\("is-completo", pct === 100 && sit\.concluida\)/.test(appSrc), true);
  conferir("a salvaguarda de 12 min de página aberta não volta", /12 \* 60000\) rodando = false/.test(appSrc), false);
  conferir("o verbo do \"Agora:\" não é branco numa página clara",
    /\.andamento__agora strong\{[^}]*#fff/.test(fs.readFileSync(path.join(__dirname, "..", "styles.css"), "utf8")), false);

  /* o servidor de verdade, numa pasta descartável */
  var RAIZ_REPO = path.join(__dirname, "..");
  var raiz = path.join(tmp, "painel");
  fs.mkdirSync(path.join(raiz, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(RAIZ_REPO, "server.js"), path.join(raiz, "server.js"));
  fs.cpSync(path.join(RAIZ_REPO, "nucleo"), path.join(raiz, "nucleo"), { recursive: true });
  fs.cpSync(path.join(RAIZ_REPO, "config"), path.join(raiz, "config"), { recursive: true });
  /* só os .js de scripts/: é ali que mora a sessão de quem roda */
  fs.readdirSync(path.join(RAIZ_REPO, "scripts")).filter(function (n) { return /\.js$/.test(n); })
    .forEach(function (n) { fs.copyFileSync(path.join(RAIZ_REPO, "scripts", n), path.join(raiz, "scripts", n)); });
  var PED = "20261001-174622";
  var pasta = path.join(raiz, "dados", "pedidos", PED);
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(raiz, "dados", "pedidos", "ULTIMO.json"), JSON.stringify({
    id: PED, pasta: "dados/pedidos/" + PED, palavraChave: "disco de corte", recebidoEm: new Date().toISOString() }));
  fs.writeFileSync(path.join(pasta, "progresso.json"), JSON.stringify({ pedido: PED,
    etapas: [{ chave: "recebido", estado: "feito" }, { chave: "painel", estado: "feito" }] }));
  fs.writeFileSync(path.join(pasta, "estado.json"), JSON.stringify({ fase: "rodando" }));
  var achados = [];
  for (var i = 0; i < 29; i++) achados.push({ id: "MLB" + (5000000000 + i), venda: { preco: 50 } });
  fs.writeFileSync(path.join(raiz, "data.js"), "window.JOOM_DATA = " + JSON.stringify({ pedido: PED, achados: achados }) + ";\n");
  var LOCK_PAINEL = path.join(raiz, "dados", ".esteira.lock");

  var ServidorDeTeste = require("./servidor-de-teste.js");
  var http = require("http");
  function progresso(porta) {
    return new Promise(function (resolve) {
      http.get({ host: "127.0.0.1", port: porta, path: "/api/progresso", timeout: 10000 }, function (res) {
        var c = ""; res.setEncoding("utf8");
        res.on("data", function (x) { c += x; });
        res.on("end", function () { try { resolve(JSON.parse(c)); } catch (e) { resolve({}); } });
      }).on("error", function () { resolve({}); });
    });
  }
  var envPainel = { JOOM_TRAVA_ARQ: LOCK_PAINEL, JOOM_TRAVA_BATIMENTO_MS: "1000", JOOM_TRAVA_TTL_MIN: "0.02",
    JOOM_PEDIDOS_DIR: path.join(raiz, "dados", "pedidos"), JOOM_BASE_DIR: path.join(raiz, "dados", "base") };
  function donoNoPainel(rotulo, bate) {
    return cp.spawn(process.execPath, ["-e",
      "var T=require('" + path.join(raiz, "nucleo", "trava.js").replace(/\\/g, "\\\\") + "');" +
      "T.tomar(" + JSON.stringify(rotulo) + ");" + (bate ? "T.manterViva();" : "") +
      "setTimeout(function(){ process.exit(0); }, 20000);"],
      { env: Object.assign({}, process.env, envPainel), stdio: "ignore" });
  }
  async function esperarLockDoFilho(filho) {
    var limite = Date.now() + 10000;
    while (Date.now() < limite) {
      try {
        if (JSON.parse(fs.readFileSync(LOCK_PAINEL, "utf8")).pid === filho.pid) return;
      } catch (e) { /* filho ainda iniciando */ }
      if (filho.exitCode != null) throw new Error("Dono da trava terminou antes de iniciar");
      await esperar(50);
    }
    throw new Error("Filho nao adquiriu a trava do teste em 10 s");
  }

  var srv = await ServidorDeTeste.subir({ raiz: raiz, env: envPainel });
  try {
    var visao = donoNoPainel("refino de visão", true);
    var p1;
    try {
      await esperarLockDoFilho(visao);
      await esperar(3000);   /* mais velho que o TTL curto: só o batimento o mantém */
      p1 = await progresso(srv.porta);
    } finally { visao.kill(); }
    conferir("visão viva e batendo → o progresso diz \"conferência rodando\"",
      p1.conferencia && p1.conferencia.situacao, "rodando");
    conferir("e conta os cards do painel inicial", p1.conferencia && p1.conferencia.cards, 29);

    await esperar(400);
    var p2 = await progresso(srv.porta);
    conferir("visão morta, fase ainda \"rodando\" → \"conferência interrompida\"",
      p2.conferencia && p2.conferencia.situacao, "interrompida");

    try { fs.unlinkSync(LOCK_PAINEL); } catch (e) { /* já saiu */ }
    var esteira = donoNoPainel("esteira", false);
    var p3;
    try {
      // Em Windows carregado, iniciar Node pode levar mais de 300 ms.
      // So pede o progresso depois de provar que o filho tomou a trava.
      await esperarLockDoFilho(esteira);
      p3 = await progresso(srv.porta);
    } finally { esteira.kill(); }
    conferir("a esteira ainda roda (parte síncrona) → sem estado de conferência", p3.conferencia, null);

    /* LUC-213/LUC-456: lock ilegível recente é OCUPADO. A tela não pode dizer
       "interrompida" (que convida a recomeçar) sem saber se a busca acabou.
       Sem estado novo: vale o andamento de sempre, como na parte síncrona.
       O TTL deste servidor é de 1,2 s, então o arquivo é regravado a cada
       pergunta; com o defeito, as três respostas seriam "interrompida". */
    await esperar(400);
    var ilegivel = "?";
    for (var t = 0; t < 3 && ilegivel !== null; t++) {
      fs.writeFileSync(LOCK_PAINEL, "{", "utf8");
      var p4 = await progresso(srv.porta);
      ilegivel = p4.conferencia === null ? null : (p4.conferencia && p4.conferencia.situacao) || "sem resposta";
    }
    try { fs.unlinkSync(LOCK_PAINEL); } catch (e) { /* já saiu */ }
    conferir("trava ilegível recente → a tela não diz \"interrompida\" (segue em andamento)", ilegivel, null);

    /* LUC-511 (revisão de 10/12/2026): a esteira saiu, e a trava só vale por
       uma anotação que não deu para confirmar. A tela dizia "a parte
       síncrona ainda roda"; agora diz "sem-confirmar", com o prazo da trava.
       O TTL deste servidor é curto: o lock é regravado a cada pergunta. */
    var morto1 = cp.spawnSync(process.execPath, ["-e", ""]).pid, morto2 = cp.spawnSync(process.execPath, ["-e", ""]).pid;
    var presa = null;
    for (var tp = 0; tp < 3 && !(presa && presa.situacao === "sem-confirmar"); tp++) {
      var emP = Date.now();
      fs.writeFileSync(LOCK_PAINEL, JSON.stringify({ pid: morto1, dono: "esteira", em: emP }), "utf8");
      fs.writeFileSync(LOCK_PAINEL + ".visao", JSON.stringify({ pid: morto2, de: morto1, em: emP, semConfirmar: true }), "utf8");
      presa = (await progresso(srv.porta)).conferencia;
    }
    try { fs.unlinkSync(LOCK_PAINEL); } catch (e) { /* já saiu */ }
    try { fs.unlinkSync(LOCK_PAINEL + ".visao"); } catch (e) { /* já saiu */ }
    /* e com o rótulo de conferência (ela assumiu a trava com a sobra de outra
       e morreu): o rótulo não diz quem trabalha (revisão do b2cdc32) */
    var presaRot = null;
    for (var tq = 0; tq < 3 && !(presaRot && presaRot.situacao === "sem-confirmar"); tq++) {
      var emQ = Date.now();
      fs.writeFileSync(LOCK_PAINEL, JSON.stringify({ pid: morto1, dono: "conferência de identidade (refino de visão)", em: emQ, batimento: emQ }), "utf8");
      fs.writeFileSync(LOCK_PAINEL + ".visao", JSON.stringify({ pid: morto2, de: morto1, em: emQ, semConfirmar: true }), "utf8");
      presaRot = (await progresso(srv.porta)).conferencia;
    }
    try { fs.unlinkSync(LOCK_PAINEL); } catch (e) { /* já saiu */ }
    try { fs.unlinkSync(LOCK_PAINEL + ".visao"); } catch (e) { /* já saiu */ }
    conferir("conferência morta presa pela dúvida, com o rótulo de visão → \"sem-confirmar\", não \"rodando\"",
      presaRot && presaRot.situacao, "sem-confirmar");
    conferir("esteira morta, trava presa pela dúvida → \"sem-confirmar\", com o prazo da trava",
      JSON.stringify([presa && presa.situacao, !!(presa && Number(presa.venceEm) > 0)]), JSON.stringify(["sem-confirmar", true]));
  } finally {
    try { await srv.encerrar(); } catch (e) { /* já saiu */ }
  }
}

/* ═══════════ DONO VIVO E BATENDO, SEGUNDA BUSCA INSISTINDO ═══════════

   O defeito da LUC-213, com processos de verdade. Um dono toma a trava e bate
   sem parar (sem intervalo, para a janela aparecer em segundos e não em
   horas); outro processo pergunta `ocupada()` e tenta `tomar()` em laço por
   3 s. Na main de antes do conserto a segunda busca tomava a trava em 5 de 5
   rodadas, depois de 1 a 9 tentativas.

   O dono conta os próprios `rename`: quantos o sistema negou (no Windows, um
   leitor com o arquivo aberto nega) e quantas vezes as 41 tentativas de uma
   batida se esgotaram. Batida perdida não fura a trava (a versão anterior
   fica), mas três seguidas em produção soltariam o dono vivo: o número sai
   impresso para ser acompanhado. */
async function casosDeConcorrencia() {
  console.log("\nconcorrência — dono vivo batendo sem parar, segunda busca insistindo");

  limpar();
  var saidaDono = path.join(tmp, "dono-concorrencia.json");
  var dono = cp.spawn(process.execPath, ["-e",
    "var fs=require('fs');var real=fs.renameSync;var m={renames:0,negados:0,perdidas:0,seguidos:0};" +
    "fs.renameSync=function(){m.renames++;try{var r=real.apply(fs,arguments);m.seguidos=0;return r;}" +
    "catch(e){m.negados++;if(++m.seguidos>=41){m.perdidas++;m.seguidos=0;}throw e;}};" +
    "var T=require('" + MOD_TRAVA + "');T.tomar('dono que bate');" +
    "var fim=Date.now()+60000;" +
    "(function laco(){if(Date.now()>fim||fs.existsSync(" + JSON.stringify(saidaDono + ".pare") + ")){" +
    "fs.writeFileSync(" + JSON.stringify(saidaDono) + ",JSON.stringify(m));process.exit(0);}" +
    "var p=T.manterViva();p();setImmediate(laco);})();"],
    { env: ENV_CURTO, stdio: "ignore" });
  var r = {}, medida = {};
  /* O dono troca o arquivo sem parar: no Windows uma leitura do teste pode
     esbarrar na troca (EPERM) e voltar sem nada. Lê de novo antes de concluir
     — senão o teste reprova sem defeito, justo no job feito para repetir. */
  async function donoComInsistencia() {
    for (var i = 0; i < 40; i++) {
      var p = donoDoLock();
      if (p !== null) return p;
      await esperar(10);
    }
    return null;
  }
  try {
    var limite = Date.now() + 10000;
    while (donoDoLock() !== dono.pid && Date.now() < limite) await esperar(50);
    conferir("o dono tomou a trava", await donoComInsistencia(), dono.pid);

    var saida = await new Promise(function (resolve) {
      var c = "";
      var segunda = cp.spawn(process.execPath, ["-e",
        "var T=require('" + MOD_TRAVA + "');var n=0,livres=0,tomou=0,fim=Date.now()+3000;" +
        "while(Date.now()<fim){n++;if(!T.ocupada())livres++;if(T.tomar('segunda')){tomou++;break;}}" +
        "process.stdout.write(JSON.stringify({tentativas:n,livres:livres,tomou:tomou}))"],
        { env: ENV_CURTO, stdio: ["ignore", "pipe", "ignore"] });
      segunda.stdout.setEncoding("utf8");
      segunda.stdout.on("data", function (x) { c += x; });
      segunda.on("close", function () { resolve(c); });
    });
    try { r = JSON.parse(saida); } catch (e) { r = {}; }
    conferir("a segunda busca tentou de verdade (mais de 20 vezes em 3 s)", r.tentativas > 20, true);
    conferir("a segunda busca nunca tomou a trava do dono vivo", r.tomou, 0);
    conferir("e ocupada() nunca respondeu \"livre\"", r.livres, 0);
    conferir("o lock continua sendo do dono", await donoComInsistencia(), dono.pid);
  } finally {
    try { fs.writeFileSync(saidaDono + ".pare", "1"); } catch (e) { /* o kill resolve */ }
    var espera = Date.now() + 5000;
    while (dono.exitCode == null && Date.now() < espera) await esperar(50);
    dono.kill();
  }
  try { medida = JSON.parse(fs.readFileSync(saidaDono, "utf8")); } catch (e) { medida = {}; }
  console.log("  ·    medida: " + (r.tentativas || 0) + " tentativas da segunda busca · " +
    (medida.renames || 0) + " rename do dono, " + (medida.negados || 0) + " negados pelo sistema, " +
    (medida.perdidas || 0) + " batidas perdidas (41 negativas seguidas)");
  conferir("o dono bateu de verdade durante a disputa (mais de 20 rename)", medida.renames > 20, true);
  await esperar(300);
  conferir("dono encerrado → a trava solta", ocupadaVistaDeFora(), "false");
}

/* ═══════════ A BATIDA PERDIDA FICA ESCRITA (LUC-458) ═══════════

   A conferência roda sem terminal. Quando o sistema negava a troca do arquivo
   numa batida, nada ficava registrado, e três seguidas soltam a trava com o
   dono vivo. Aqui um dono de verdade bate a cada 100 ms e o próprio processo
   liga e desliga a negativa (rename negado, ou leitura negada), contando
   quantas vezes cada batida insistiu. */
async function casosDoRegistroDeBatidas() {
  console.log("\nbatimento — a batida perdida fica registrada, e a terceira insiste mais");

  limpar();
  var LOG = path.join(path.dirname(LOCK), "trava-batidas.log");
  try { fs.unlinkSync(LOG); } catch (e) { /* não havia */ }
  /* um registro antigo e grande: o arquivo não pode crescer sem fim */
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  var velho = [];
  for (var i = 0; i < 3000; i++) velho.push("2026-01-01T00:00:00.000Z pid=1 erro=EPERM seguidas=1 linha-antiga-" + i);
  fs.writeFileSync(LOG, velho.join("\n") + "\n", "utf8");

  var codigo =
    "var fs=require('fs'),path=require('path');var LOCK=process.env.JOOM_TRAVA_ARQ;" +
    "var LOG=path.join(path.dirname(LOCK),'trava-batidas.log');" +
    "var modo='ok',trocasDaBatida=0,porBatida=[];" +
    "var rn=fs.renameSync,rd=fs.readFileSync,wr=fs.writeFileSync;" +
    /* cada batida começa criando UM temporário (wx): é onde se conta a batida */
    "fs.writeFileSync=function(a,d,o){if(o&&o.flag==='wx'&&/\\.tmp$/.test(String(a))){porBatida.push(0);}return wr.apply(fs,arguments);};" +
    "fs.renameSync=function(a,b){if(path.resolve(String(b))===path.resolve(LOCK)){porBatida[porBatida.length-1]++;" +
    "if(modo==='rename'){var e=new Error('negado');e.code='EPERM';throw e;}}return rn.apply(fs,arguments);};" +
    "fs.readFileSync=function(a){if(modo==='leitura'&&path.resolve(String(a))===path.resolve(LOCK)){var e=new Error('ocupado');e.code='EBUSY';throw e;}return rd.apply(fs,arguments);};" +
    "var T=require(" + JSON.stringify(path.join(__dirname, "..", "nucleo", "trava.js")) + ");" +
    "function novas(){try{return rd.call(fs,LOG,'utf8').split('\\n').filter(function(l){return l&&l.indexOf('linha-antiga')<0;});}catch(e){return [];}}" +
    "function total(){try{return rd.call(fs,LOG,'utf8').split('\\n').filter(function(l){return l;}).length;}catch(e){return -1;}}" +
    "function batimento(){try{return JSON.parse(rd.call(fs,LOCK,'utf8')).batimento;}catch(e){return null;}}" +
    "function ate(cond,ms){return new Promise(function(ok){var fim=Date.now()+ms;(function v(){if(cond()||Date.now()>fim)return ok();setTimeout(v,20);})();});}" +
    "(async function(){var r={};" +
    "T.tomar('refino de visão');T.manterViva();" +
    "r.bateu=typeof batimento()==='number';r.semPerda=novas().length;" +
    "modo='rename';var n0=porBatida.length;await ate(function(){return novas().length>=3;},30000);modo='ok';" +
    "r.linhas=novas().slice(0,3);r.insistencia=porBatida.slice(n0,n0+3);r.total=total();" +
    "var b0=batimento();await ate(function(){return batimento()!==b0;},10000);r.voltouABater=batimento()!==b0;" +
    "var n1=novas().length;modo='rename';await ate(function(){return novas().length>n1;},10000);modo='ok';" +
    "r.depoisDaBoa=novas()[n1]||'';" +
    "b0=batimento();await ate(function(){return batimento()!==b0;},10000);" +
    "var n2=novas().length;modo='leitura';await ate(function(){return novas().length>n2;},10000);modo='ok';" +
    "r.semLer=novas()[n2]||'';" +
    "process.stdout.write(JSON.stringify(r));process.exit(0);})();";
  var saida = await new Promise(function (resolve) {
    var c = "";
    var f = cp.spawn(process.execPath, ["-e", codigo], {
      env: Object.assign({}, process.env, { JOOM_TRAVA_ARQ: LOCK, JOOM_TRAVA_BATIMENTO_MS: "100" }),
      stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    f.stdout.setEncoding("utf8");
    f.stdout.on("data", function (x) { c += x; });
    f.on("close", function () { resolve(c); });
  });
  var r = {};
  try { r = JSON.parse(saida); } catch (e) { r = {}; }
  var linhas = r.linhas || [];
  conferir("o dono bateu, e batida boa não escreve no registro", r.bateu === true && r.semPerda, 0);
  conferir("três batidas negadas → três linhas no registro", linhas.length, 3);
  conferir("cada linha diz quando, quem, o erro e quantas seguidas",
    linhas.every(function (l, i) {
      return new RegExp("^\\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z pid=\\d+ erro=EPERM seguidas=" + (i + 1) + "$").test(l);
    }), true);
  conferir("as duas primeiras insistem ~200 ms (41 tentativas) e a terceira, que decide, 5× mais (201)",
    JSON.stringify(r.insistencia), JSON.stringify([41, 41, 201]));
  conferir("o registro não cresce sem fim (3.000 linhas antigas → no máximo ~200)", r.total > 0 && r.total <= 203, true);
  conferir("com o sistema deixando, o dono volta a bater", r.voltouABater, true);
  conferir("e a batida boa zera a contagem (a próxima perdida é a 1ª de novo)", / erro=EPERM seguidas=1$/.test(r.depoisDaBoa || ""), true);
  conferir("o dono que não consegue LER o próprio lock também registra a batida perdida",
    / erro=ILEGIVEL seguidas=1$/.test(r.semLer || ""), true);
  try { fs.unlinkSync(LOG); } catch (e) { /* já saiu */ }
  limpar();
}

/* ═══════════ A CONFERÊNCIA HERDA MESMO LENDO NO MEIO DA TROCA (LUC-458) ═══════════

   A coleta dispara a conferência e, em seguida, anota o pid dela na trava
   (uma troca de arquivo). A conferência que lê nesse instante vê "ilegível";
   sem saber de quem é a trava, caía no tomar() e era recusada pela busca da
   qual ela faz parte. */
async function casoDaHeranca() {
  console.log("\nherança — a conferência insiste na leitura antes de desistir de herdar");

  limpar();
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  fs.writeFileSync(LOCK, "{", "utf8");
  var marca = path.join(tmp, "conferencia-vai-ler");
  var saida = "";
  var filho = cp.spawn(process.execPath, ["-e",
    "var fs=require('fs');var T=require(" + JSON.stringify(path.join(__dirname, "..", "nucleo", "trava.js")) + ");" +
    "fs.writeFileSync(" + JSON.stringify(marca) + ",'1');" +
    "var r=T.tomarParaConferir();process.stdout.write(JSON.stringify(r));process.exit(0);"],
    { env: Object.assign({}, process.env, { JOOM_TRAVA_ARQ: LOCK, JOOM_TRAVA_DA_ESTEIRA: String(process.pid) }),
      stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  filho.stdout.setEncoding("utf8");
  filho.stdout.on("data", function (x) { saida += x; });
  var fim = new Promise(function (resolve) { filho.on("close", resolve); });
  var limite = Date.now() + 10000;
  while (!fs.existsSync(marca) && Date.now() < limite) await esperar(10);
  await esperar(300);      /* a conferência já está lendo, e a trava segue ilegível */
  var novo = LOCK + ".teste-troca";
  fs.writeFileSync(novo, JSON.stringify({ pid: process.pid, dono: "esteira", em: Date.now() }), "utf8");
  for (var i = 0; i < 200; i++) {
    try { fs.renameSync(novo, LOCK); break; } catch (e) { await esperar(5); }
  }
  await fim;
  var r = {};
  try { r = JSON.parse(saida); } catch (e) { r = {}; }
  conferir("trava ilegível por 300 ms e depois da esteira que avisou → a conferência herda",
    JSON.stringify([r.ok, r.herdada]), "[true,true]");
  conferir("e o lock continua sendo da esteira (herdar não é tomar)", donoDoLock(), process.pid);

  /* quem NÃO foi avisado de herança não espera: recusa como sempre */
  limpar();
  fs.writeFileSync(LOCK, "{", "utf8");
  var semAviso = cp.spawnSync(process.execPath, ["-e",
    "var T=require(" + JSON.stringify(path.join(__dirname, "..", "nucleo", "trava.js")) + ");" +
    "var t=Date.now();var r=T.tomarParaConferir();process.stdout.write(JSON.stringify({ok:r.ok,ms:Date.now()-t}));process.exit(0);"],
    { encoding: "utf8", windowsHide: true,
      env: Object.assign({}, process.env, { JOOM_TRAVA_ARQ: LOCK, JOOM_TRAVA_DA_ESTEIRA: "" }) });
  var r2 = {};
  try { r2 = JSON.parse(semAviso.stdout); } catch (e) { r2 = {}; }
  conferir("conferência solta diante de trava ilegível → recusada (não herda de ninguém)", r2.ok, false);
  limpar();
}

/* ═══════════ A CONFERÊNCIA ASSUME A TRAVA QUE FICOU SEM DONO (LUC-458) ═══════════

   Os dois jeitos de a conferência ficar trabalhando sem ser a dona, sem
   ninguém mais para passar a posse. Conferências de verdade (o código do
   produto, batendo a cada 200 ms), cada uma num processo. */
async function casosDaConferenciaQueAssume() {
  console.log("\na conferência assume a trava que ficou sem dono");

  var MOD = JSON.stringify(path.join(__dirname, "..", "nucleo", "trava.js"));
  function filho(codigo, env) {
    return new Promise(function (resolve) {
      var c = "";
      var f = cp.spawn(process.execPath, ["-e", codigo], {
        env: Object.assign({}, process.env, { JOOM_TRAVA_ARQ: LOCK, JOOM_TRAVA_BATIMENTO_MS: "200" }, env || {}),
        stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
      f.stdout.setEncoding("utf8");
      f.stdout.on("data", function (x) { c += x; });
      f.on("close", function () { try { resolve(JSON.parse(c)); } catch (e) { resolve({}); } });
    });
  }
  var ATE = "function ate(c,ms){return new Promise(function(ok){var f=Date.now()+ms;(function v(){if(c()||Date.now()>f)return ok();setTimeout(v,20);})();});}" +
    "function lock(){try{return JSON.parse(fs.readFileSync(process.env.JOOM_TRAVA_ARQ,'utf8'));}catch(e){return null;}}";

  /* 1. a esteira saiu sem passar nem encerrar: lock de dono morto, com a
        conferência anotada. Ela regrava em seu nome e passa a bater. */
  limpar();
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  var r1 = await filho("var fs=require('fs');" + ATE +
    "fs.writeFileSync(process.env.JOOM_TRAVA_ARQ,JSON.stringify({pid:" + PID_MORTO + ",dono:'esteira',em:Date.now(),pidVisao:process.pid}));" +
    "var T=require(" + MOD + ");var antes=!!T.ocupada();T.manterViva();" +
    "(async function(){await ate(function(){var l=lock();return l&&l.pid===process.pid&&typeof l.batimento==='number';},8000);" +
    "var l=lock()||{};var soltou=T.soltar();await ate(function(){return false;},700);" +
    "process.stdout.write(JSON.stringify({antes:antes,meu:l.pid===process.pid,dono:l.dono,bate:typeof l.batimento,soltou:soltou,voltou:fs.existsSync(process.env.JOOM_TRAVA_ARQ)}));process.exit(0);})();");
  conferir("lock de dono morto com a conferência anotada → vale como ocupado antes de ela assumir", r1.antes, true);
  conferir("na batida, a conferência assume a posse em seu nome, com batimento",
    r1.meu === true && /visão/.test(String(r1.dono)) && r1.bate, "number");
  conferir("ao terminar ela solta, e a batida seguinte NÃO toma a trava de volta",
    JSON.stringify([r1.soltou, r1.voltou]), "[true,false]");

  /* 2. a esteira soltou sem saber dela (a anotação falhou): a conferência,
        avisada de que herdaria, encontra o lock sumido e toma. */
  limpar();
  gravarLock({ pid: process.pid, dono: "esteira", em: Date.now() });
  var marca = path.join(tmp, "herdeira-herdou");
  try { fs.unlinkSync(marca); } catch (e) { /* não havia */ }
  var p2 = filho("var fs=require('fs');" + ATE +
    "var T=require(" + MOD + ");var posse=T.tomarParaConferir();fs.writeFileSync(" + JSON.stringify(marca) + ",'1');" +
    "(async function(){await ate(function(){var l=lock();return l&&l.pid===process.pid;},8000);" +
    "var l=lock()||{};var soltou=T.soltar();await ate(function(){return false;},900);" +
    "process.stdout.write(JSON.stringify({herdada:posse.herdada,meu:l.pid===process.pid,dono:l.dono,soltou:soltou,voltou:fs.existsSync(process.env.JOOM_TRAVA_ARQ)}));process.exit(0);})();",
    { JOOM_TRAVA_DA_ESTEIRA: String(process.pid) });
  var limite = Date.now() + 10000;
  while (!fs.existsSync(marca) && Date.now() < limite) await esperar(20);
  await esperar(500);
  conferir("enquanto a esteira é a dona, a herdeira não mexe no lock", donoDoLock(), process.pid);
  limpar();                      /* a esteira solta sem saber da conferência */
  var r2 = await p2;
  conferir("o lock some com a herdeira viva → ela toma a trava em seu nome",
    r2.herdada === true && r2.meu === true && /visão/.test(String(r2.dono)), true);
  conferir("e quando ELA solta (o trabalho acabou), as batidas seguintes não tomam a trava de volta",
    JSON.stringify([r2.soltou, r2.voltou]), "[true,false]");

  /* 4. a trava passou a ser de OUTRA busca com a herdeira viva (a esteira dela
        soltou sem saber dela, e alguém chegou antes da batida seguinte): ela
        está escrevendo junto com outra busca. Encerra a si mesma e aos
        filhos, e não mexe na trava alheia. */
  limpar();
  gravarLock({ pid: process.pid, dono: "esteira", em: Date.now() });
  var marca4 = path.join(tmp, "herdeira4-herdou"), neto4 = path.join(tmp, "herdeira4-neto.pid");
  [marca4, neto4].forEach(function (a) { try { fs.unlinkSync(a); } catch (e) { /* não havia */ } });
  var saiu4 = null;
  var h4 = cp.spawn(process.execPath, ["-e",
    "var fs=require('fs'),cp=require('child_process');var T=require(" + MOD + ");" +
    "var n=cp.spawn(process.execPath,['-e','setTimeout(function(){},120000)'],{stdio:'ignore',windowsHide:true});" +
    "fs.writeFileSync(" + JSON.stringify(neto4) + ",String(n.pid));" +
    "var posse=T.tomarParaConferir();fs.writeFileSync(" + JSON.stringify(marca4) + ",String(posse.herdada));" +
    "setTimeout(function(){},120000);"],
    { env: Object.assign({}, process.env, { JOOM_TRAVA_ARQ: LOCK, JOOM_TRAVA_BATIMENTO_MS: "200", JOOM_TRAVA_DA_ESTEIRA: String(process.pid) }),
      stdio: "ignore", windowsHide: true, detached: true });
  h4.on("exit", function (c, sinal) { saiu4 = { codigo: c, sinal: sinal }; });
  soltos.push(h4.pid);
  limite = Date.now() + 10000;
  while (!fs.existsSync(marca4) && Date.now() < limite) await esperar(20);
  await esperar(500);
  conferir("a herdeira herdou e segue viva enquanto a esteira dela é a dona",
    fs.readFileSync(marca4, "utf8") === "true" && saiu4 === null, true);
  var outraBusca = conferenciaSolta();          /* um processo vivo que não é a esteira dela */
  gravarLock({ pid: outraBusca, dono: "esteira de outra busca", em: Date.now() });
  /* ela lê a tabela de processos, pede o encerramento do filho conferido e
     lê de novo antes de sair: no Windows cada leitura leva ~1 a 2 s */
  limite = Date.now() + 60000;
  while (saiu4 === null && Date.now() < limite) await esperar(50);
  var neto = Number(fs.readFileSync(neto4, "utf8"));
  soltos.push(neto);
  await esperar(300);
  conferir("a trava vira de outra busca → a herdeira se encerra", saiu4 !== null, true);
  conferir("e leva junto o processo que ela tinha disparado", vivoDeVerdade(neto), false);
  conferir("sem mexer na trava da outra busca", donoDoLock(), outraBusca);
  var logOutra = "";
  try { logOutra = fs.readFileSync(path.join(path.dirname(LOCK), "trava-batidas.log"), "utf8"); } catch (e) { /* fica vazio */ }
  conferir("e deixa escrito no registro por que saiu", / erro=OUTRA_BUSCA /.test(logOutra), true);
  try { fs.unlinkSync(path.join(path.dirname(LOCK), "trava-batidas.log")); } catch (e) { /* já saiu */ }
  matarSoltos();

  /* 5. a tomada da posse que o sistema nega também é batida perdida, e fica
        no registro (achado menor da 4ª revisão: saía calada) */
  limpar();
  var LOG5 = path.join(path.dirname(LOCK), "trava-batidas.log");
  try { fs.unlinkSync(LOG5); } catch (e) { /* não havia */ }
  var r5 = await filho("var fs=require('fs'),path=require('path');" + ATE +
    /* Nega a troca do lock ATÉ a batida perdida estar no registro, não por uma
       janela de tempo: com 900 ms, a máquina carregada carregava o módulo
       depois da janela e a tomada não era negada nenhuma vez — o caso
       reprovava sem defeito. (Negar só uma vez não basta: a troca insiste
       ~40 vezes antes de dar a batida por perdida.) */
    "var L=process.env.JOOM_TRAVA_ARQ,rn=fs.renameSync,negar=true,LG=path.join(path.dirname(L),'trava-batidas.log');" +
    "fs.renameSync=function(a,b){if(negar&&path.resolve(String(b))===path.resolve(L)){var t='';try{t=fs.readFileSync(LG,'utf8');}catch(e){}" +
    "if(t.indexOf('ASSUMIR')<0){var e=new Error('negado');e.code='EPERM';throw e;}}return rn.apply(fs,arguments);};" +
    "fs.writeFileSync(L,JSON.stringify({pid:" + PID_MORTO + ",dono:'esteira',em:Date.now(),pidVisao:process.pid}));" +
    "var T=require(" + MOD + ");T.manterViva();" +
    "(async function(){await ate(function(){var l=lock();return l&&l.pid===process.pid;},10000);" +
    "var l=lock()||{};var log='';try{log=fs.readFileSync(path.join(path.dirname(L),'trava-batidas.log'),'utf8');}catch(e){}" +
    "process.stdout.write(JSON.stringify({meu:l.pid===process.pid,log:log}));process.exit(0);})();");
  conferir("tomada da posse negada pelo sistema → fica no registro das batidas perdidas", / erro=ASSUMIR_EPERM seguidas=1/.test(String(r5.log)), true);
  conferir("e, quando o sistema deixa, a conferência assume", r5.meu, true);
  try { fs.unlinkSync(LOG5); } catch (e) { /* já saiu */ }

  /* 3. quem não foi avisado de herança não toma nada por conta de um lock ausente */
  limpar();
  var r3 = await filho("var fs=require('fs');" + ATE +
    "var T=require(" + MOD + ");T.manterViva();(async function(){await ate(function(){return false;},800);" +
    "process.stdout.write(JSON.stringify({existe:fs.existsSync(process.env.JOOM_TRAVA_ARQ)}));process.exit(0);})();");
  conferir("processo que só bate, sem herança e sem lock → não cria trava nenhuma", r3.existe, false);
  limpar();
}

/* ═══════════ A ESTEIRA DE VERDADE, DO COMEÇO À SAÍDA (LUC-458) ═══════════

   Até aqui a ligação entre o scripts/esteira.js e a decisão da trava era
   conferida lendo o texto do script com regex. Agora o esteira.js REAL roda
   numa pasta descartável, com o nucleo/ real e os quatro passos de mentira:
   a "coleta" dispara uma conferência que só dorme e a anota na trava, como a
   de verdade. O que se confere é o estado do mundo depois que a esteira sai:
   de quem é a trava e se a conferência está viva.

   As falhas do sistema (troca de arquivo negada, encerramento negado) entram
   por um módulo carregado antes do script (NODE_OPTIONS=--require), que só
   age no processo indicado: nada disso existe no código do produto. */
async function casosDaEsteiraDeVerdade() {
  console.log("\na esteira de verdade — passa a trava, solta, ou encerra a conferência");

  var RAIZ_REPO = path.join(__dirname, "..");
  var raiz = path.join(tmp, "esteira");
  fs.mkdirSync(path.join(raiz, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "dados", "fila"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "dados", "resultados"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "dados", "pedidos"), { recursive: true });
  fs.copyFileSync(path.join(RAIZ_REPO, "scripts", "esteira.js"), path.join(raiz, "scripts", "esteira.js"));
  fs.cpSync(path.join(RAIZ_REPO, "nucleo"), path.join(raiz, "nucleo"), { recursive: true });
  fs.cpSync(path.join(RAIZ_REPO, "config"), path.join(raiz, "config"), { recursive: true });
  /* um produto com candidato para a visão: é o que faz a esteira esperar por ela */
  fs.writeFileSync(path.join(raiz, "dados", "fila", "jobs.json"), JSON.stringify([{ id: "MLB1" }]), "utf8");
  fs.writeFileSync(path.join(raiz, "dados", "resultados", "MLB1.json"),
    JSON.stringify({ candidatos: [{ funcao: "igual" }] }), "utf8");

  fs.writeFileSync(path.join(raiz, "scripts", "coleta.js"),
    "var cp=require('child_process'),fs=require('fs'),path=require('path');\n" +
    "var T=require('../nucleo/trava.js');\n" +
    "if (!process.env.JOOM_VISAO) process.exit(0);\n" +
    "var dono=String(T.pidDoDono()||'');\n" +
    "var P=require('../nucleo/prova-de-morte.js'),desde=P.leitorDoSistema().agora();\n" +
    "var bg=cp.spawn(process.execPath,['-e','setTimeout(function(){},120000)'],{detached:true,stdio:'ignore',windowsHide:true});\n" +
    "bg.unref();\n" +
    "fs.writeFileSync(path.join(__dirname,'..','conferencia.pid'),String(bg.pid));\n" +
    /* a identidade lida ao nascer, como a coleta de verdade (LUC-511) */
    "var quem=P.identidadeDe(bg.pid,process.pid,desde);\n" +
    /* na main de antes do conserto a função não existe: lá a coleta só anotava */
    "var r=typeof T.anotarVisaoOuEncerrar==='function'?T.anotarVisaoOuEncerrar(quem,!!dono):(T.anotarVisao(quem)?'anotou':'so-avisou');\n" +
    "fs.writeFileSync(path.join(__dirname,'..','anotacao.txt'),String(r));\n", "utf8");
  fs.writeFileSync(path.join(raiz, "scripts", "calcular.js"),
    "if (process.env.JOOM_TESTE_CAI_NO_MEIO) { console.error('passo de mentira: caí'); process.exit(3); }\n", "utf8");
  ["escolhas-da-funcao.js", "montar-data.js"].forEach(function (n) {
    fs.writeFileSync(path.join(raiz, "scripts", n), "/* passo de mentira */\n", "utf8");
  });
  fs.writeFileSync(path.join(raiz, "sabotar.js"),
    "var path=require('path'),fs=require('fs'),cp=require('child_process');\n" +
    "var eu=path.basename(String(process.argv[1]||''));\n" +
    "var alvo=process.env.JOOM_TESTE_SABOTAR||'';\n" +
    "function nega(c){var e=new Error('negado pelo teste');e.code=c;throw e;}\n" +
    "var naColeta=eu==='coleta.js'&&(alvo==='rename-coleta'||alvo==='sem-anotar'||alvo==='anotar-imortal');\n" +
    "if (eu==='coleta.js'&&(alvo==='sem-anotar'||alvo==='anotar-imortal')) {\n" +
    "  var wr=fs.writeFileSync;\n" +
    "  fs.writeFileSync=function(a){if(path.resolve(String(a))===path.resolve(process.env.JOOM_TRAVA_ARQ+'.visao'))nega('EPERM');return wr.apply(fs,arguments);};\n" +
    "}\n" +
    "if ((alvo==='rename-esteira'||alvo==='imortal')&&eu==='esteira.js'||naColeta) {\n" +
    "  var rn=fs.renameSync;\n" +
    /* a reserva nasce num temporário e entra por rename (LUC-511): negar a
       reserva é negar também essa troca */
    "  var semReserva=eu==='coleta.js'&&(alvo==='sem-anotar'||alvo==='anotar-imortal');\n" +
    "  fs.renameSync=function(a,b){var d=path.resolve(String(b)),l=path.resolve(process.env.JOOM_TRAVA_ARQ);if(d===l||(semReserva&&d===l+'.visao'))nega('EPERM');return rn.apply(fs,arguments);};\n" +
    "}\n" +
    "if (alvo==='imortal'&&eu==='esteira.js'||alvo==='anotar-imortal'&&eu==='coleta.js') {\n" +
    "  var ex=cp.execFileSync,kl=process.kill;\n" +
    "  cp.execFileSync=function(p){if(/taskkill/i.test(String(p))){var e=new Error('negado pelo teste');e.status=1;throw e;}return ex.apply(cp,arguments);};\n" +
    "  process.kill=function(p,s){if(s==='SIGKILL')nega('EPERM');return kl.apply(process,arguments);};\n" +
    "}\n", "utf8");

  var LOCK_E = path.join(raiz, "dados", ".esteira.lock");
  function ler(nome) { try { return fs.readFileSync(path.join(raiz, nome), "utf8").trim(); } catch (e) { return null; } }
  function rodar(extra) {
    ["conferencia.pid", "anotacao.txt"].forEach(function (n) { try { fs.unlinkSync(path.join(raiz, n)); } catch (e) {} });
    try { fs.unlinkSync(LOCK_E); } catch (e) { /* não havia */ }
    var env = Object.assign({}, process.env, {
      JOOM_TRAVA_ARQ: LOCK_E, JOOM_PEDIDOS_DIR: path.join(raiz, "dados", "pedidos"),
      JOOM_BASE_DIR: path.join(raiz, "dados", "base"), NODE_OPTIONS: "--require ./sabotar.js",
      JOOM_VISAO: "1", JOOM_SEM_VISAO: "", JOOM_RELATORIO: "", JOOM_TESTE_SABOTAR: "", JOOM_TESTE_CAI_NO_MEIO: ""
    }, extra || {});
    var t0 = Date.now();
    var r = cp.spawnSync(process.execPath, [path.join("scripts", "esteira.js")],
      { cwd: raiz, env: env, encoding: "utf8", windowsHide: true, timeout: 120000 });
    var pid = Number(ler("conferencia.pid"));
    if (Number.isSafeInteger(pid) && pid > 0) soltos.push(pid);
    var lock = null;
    try { lock = JSON.parse(fs.readFileSync(LOCK_E, "utf8")); } catch (e) { /* sem lock */ }
    return { status: r.status, saida: String(r.stdout || ""), avisos: String(r.stderr || ""), ms: Date.now() - t0,
      conferencia: (Number.isSafeInteger(pid) && pid > 0) ? pid : null, anotacao: ler("anotacao.txt"), lock: lock };
  }

  var a = rodar();
  conferir("busca com visão → a esteira termina bem", a.status, 0);
  conferir("a trava é da conferência, que segue viva",
    !!a.lock && a.lock.pid === a.conferencia && vivoDeVerdade(a.conferencia), true);
  conferir("e já nasce com batimento (a janela até a primeira batida fica coberta)", !!a.lock && typeof a.lock.batimento, "number");
  conferir("o terminal diz que a conferência conclui sozinha", /CONCLUI sozinho/.test(a.saida), true);
  matarSoltos();

  var b = rodar({ JOOM_VISAO: "", JOOM_SEM_VISAO: "1" });
  conferir("busca sem visão → termina bem e a trava é solta", b.status === 0 && b.lock, null);

  var c = rodar({ JOOM_TESTE_CAI_NO_MEIO: "1" });
  conferir("a esteira cai no meio (um passo falha) → sai com erro", c.status !== 0, true);
  conferir("e a saída ainda passa a trava para a conferência viva",
    !!c.lock && c.lock.pid === c.conferencia && vivoDeVerdade(c.conferencia), true);
  matarSoltos();

  /* O defeito da LUC-458, item 1. Na main de antes: a conferência seguia
     viva e o lock ficava apontando para a esteira, que já tinha saído. */
  var d = rodar({ JOOM_TESTE_SABOTAR: "rename-esteira" });
  conferir("o sistema nega a passagem da trava → a esteira ainda termina bem", d.status, 0);
  conferir("a conferência foi encerrada (não fica rodando sem trava)",
    d.conferencia !== null && vivoDeVerdade(d.conferencia), false);
  conferir("e a trava foi solta: a próxima busca não encontra lock de processo morto", d.lock, null);
  conferir("o terminal avisa que encerrou e aponta o botão Conferir as fotos",
    /confer[eê]ncia das fotos foi encerrada[\s\S]*Conferir as fotos/.test(d.avisos), true);
  conferir("e não promete que a conferência conclui sozinha", /CONCLUI sozinho/.test(d.saida), false);
  matarSoltos();

  /* Pela anotação: a coleta não consegue trocar o lock para anotar o pid.
     A anotação vai para a reserva, e a esteira passa a posse como sempre. */
  var e0 = rodar({ JOOM_TESTE_SABOTAR: "rename-coleta" });
  conferir("a coleta não consegue anotar no lock → anota na reserva, sem encerrar ninguém", e0.anotacao, "anotou-ao-lado");
  conferir("a esteira termina bem e a trava é da conferência, que segue viva",
    e0.status === 0 && !!e0.lock && e0.lock.pid === e0.conferencia && vivoDeVerdade(e0.conferencia), true);
  conferir("e a reserva não fica para trás", fs.existsSync(LOCK_E + ".visao"), false);
  matarSoltos();

  /* Nem no lock nem na reserva: a conferência é encerrada pela coleta. */
  var e = rodar({ JOOM_TESTE_SABOTAR: "sem-anotar" });
  conferir("a coleta não consegue anotar a conferência de jeito nenhum → ela é encerrada pela coleta", e.anotacao, "encerrou");
  conferir("a conferência não está mais rodando", e.conferencia !== null && vivoDeVerdade(e.conferencia), false);
  conferir("e a esteira termina bem e solta a trava", e.status === 0 && e.lock, null);
  matarSoltos();

  /* O teto: nem passar nem encerrar. A esteira tem de sair (não ficar presa)
     e NÃO pode apagar a trava dizendo que acabou. */
  var f = rodar({ JOOM_TESTE_SABOTAR: "imortal", JOOM_TRAVA_ENCERRAR_TETO_MS: "1500" });
  conferir("nem passar nem encerrar → a esteira sai mesmo assim (teto)", f.status === 0 && f.ms < 60000, true);
  conferir("a conferência segue viva", f.conferencia !== null && vivoDeVerdade(f.conferencia), true);
  conferir("e a esteira não apagou a trava", !!f.lock && f.lock.pidVisao, f.conferencia);
  conferir("o terminal avisa que não conseguiu encerrar", /nem encerr[aá]-la/.test(f.avisos), true);
  /* Preservar o arquivo não é proteger: o que importa é a PRÓXIMA busca, com
     a esteira já fora e a conferência viva (achado grave da revisão). */
  conferir("com a esteira fora e a conferência viva, quem pergunta ouve que há busca em andamento",
    deFora(LOCK_E, "!!T.ocupada()"), "true");
  conferir("e a próxima busca é recusada", deFora(LOCK_E, "T.tomar('a próxima busca')"), "false");
  matarSoltos();
  await esperar(300);
  conferir("conferência encerrada → a próxima busca entra", deFora(LOCK_E, "T.tomar('a próxima busca')"), "true");

  /* TRÊS NEGATIVAS AO MESMO TEMPO, POR MAIS DE 30 S (decisão de 24/11/2026)
     Lock, reserva e encerramento negados. Até aqui a coleta desistia depois
     de 30 s, a esteira soltava a trava sem saber da conferência e outra busca
     entrava. Agora a coleta não devolve o controle enquanto a conferência
     viver: a esteira segue viva e dona da trava. Prazos de produção (o aviso
     sai a cada 30 s). Quando a conferência morre, a espera termina e a trava
     é solta normalmente. */
  ["conferencia.pid", "anotacao.txt"].forEach(function (n) { try { fs.unlinkSync(path.join(raiz, n)); } catch (e) {} });
  try { fs.unlinkSync(LOCK_E); } catch (e) { /* não havia */ }
  try { fs.unlinkSync(path.join(raiz, "dados", "trava-batidas.log")); } catch (e) { /* não havia */ }
  var avisosG = "", fimG = null;
  var esteiraG = cp.spawn(process.execPath, [path.join("scripts", "esteira.js")], {
    cwd: raiz, windowsHide: true, stdio: ["ignore", "ignore", "pipe"],
    env: Object.assign({}, process.env, {
      JOOM_TRAVA_ARQ: LOCK_E, JOOM_PEDIDOS_DIR: path.join(raiz, "dados", "pedidos"),
      JOOM_BASE_DIR: path.join(raiz, "dados", "base"), NODE_OPTIONS: "--require ./sabotar.js",
      JOOM_VISAO: "1", JOOM_SEM_VISAO: "", JOOM_RELATORIO: "", JOOM_TESTE_SABOTAR: "anotar-imortal", JOOM_TESTE_CAI_NO_MEIO: "" }) });
  esteiraG.stderr.setEncoding("utf8");
  esteiraG.stderr.on("data", function (x) { avisosG += x; });
  esteiraG.on("exit", function (c) { fimG = c; });
  var limiteG = Date.now() + 20000;
  while (ler("conferencia.pid") === null && Date.now() < limiteG) await esperar(50);
  var confG = Number(ler("conferencia.pid"));
  soltos.push(confG);
  var entrou = [];
  var t0G = Date.now();
  /* pelo menos 33 s; e, como o aviso sai entre uma tentativa e outra (recuo
     de até 5 s), espera por ele um pouco mais se ainda não veio */
  while (Date.now() - t0G < 33000 || (!/segura a vez/.test(avisosG) && Date.now() - t0G < 75000)) {
    await esperar(3000);
    entrou.push(deFora(LOCK_E, "T.tomar('a próxima busca')"));
  }
  conferir("três negativas por mais de 30 s → a esteira não saiu (segura a vez) e a conferência segue viva",
    fimG === null && vivoDeVerdade(confG), true);
  conferir("e NENHUMA outra busca entrou nesse tempo (" + entrou.length + " tentativas)",
    entrou.length >= 10 && entrou.every(function (r) { return r === "false"; }), true);
  conferir("não é espera muda: o terminal diz que a busca segura a vez e tenta de novo",
    /não consegui registrar a conferência das fotos[\s\S]*segura a vez e tenta de novo/.test(avisosG), true);
  var logG = "";
  try { logG = fs.readFileSync(path.join(raiz, "dados", "trava-batidas.log"), "utf8"); } catch (e) { /* fica vazio */ }
  conferir("e o registro da trava também", / erro=SEM_ANOTAR /.test(logG), true);
  /* a conferência morre (aqui, por fora): a espera termina */
  matarSoltos();
  limiteG = Date.now() + 30000;
  while (fimG === null && Date.now() < limiteG) await esperar(100);
  conferir("a conferência morre → a espera termina e a esteira sai bem", fimG, 0);
  /* ninguém daqui a encerrou (os pedidos foram todos negados): ela acabou por fora */
  conferir("a coleta registra que ela acabou sozinha, sem dizer que a encerrou", ler("anotacao.txt"), "terminou-sozinha");
  conferir("e a trava é solta: a próxima busca entra",
    !fs.existsSync(LOCK_E) && deFora(LOCK_E, "T.tomar('a próxima busca')"), "true");
  try { fs.unlinkSync(LOCK_E); } catch (e) { /* já saiu */ }
  if (fimG === null) { try { esteiraG.kill(); } catch (e) { /* já saiu */ } }
}

casosDeConcorrencia().catch(function (e) {
  conferir("os casos de concorrência rodaram até o fim (" + e.message + ")", false, true);
}).then(function () {
  return casosDoRegistroDeBatidas();
}).catch(function (e) {
  conferir("os casos do registro de batidas rodaram até o fim (" + e.message + ")", false, true);
}).then(function () {
  return casoDaHeranca();
}).catch(function (e) {
  conferir("o caso da herança rodou até o fim (" + e.message + ")", false, true);
}).then(function () {
  return casosDaConferenciaQueAssume();
}).catch(function (e) {
  conferir("os casos da conferência que assume rodaram até o fim (" + e.message + ")", false, true);
}).then(function () {
  return casosDaEsteiraDeVerdade();
}).catch(function (e) {
  conferir("os casos da esteira de verdade rodaram até o fim (" + e.message + ")", false, true);
}).then(function () {
  return casosDoBatimento();
}).catch(function (e) {
  conferir("os casos do batimento rodaram até o fim (" + e.message + ")", false, true);
}).then(function () {
  return casosDoPainel().catch(function (e) {
    conferir("os casos do painel rodaram até o fim (" + e.message + ")", false, true);
  });
}).then(function () {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
  fechar();
});

function fechar() {
if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("Sem trava, duas buscas escrevem o mesmo data.js — sem erro e sem aviso.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · uma busca por vez, e só o dono solta.");
process.exit(0);
}
