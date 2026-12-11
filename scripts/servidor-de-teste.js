/* ============================================================
   servidor-de-teste.js — sobe um server.js para uma trava, e prova que
   quem responde é ELE

       var ServidorDeTeste = require("./servidor-de-teste.js");
       var s = await ServidorDeTeste.subir({ portaFixa: Number(process.env.PORTA_TESTE) || 0 });
       // s.porta, s.pid, s.saida(), await s.aindaEhOMeu(), s.encerrar()

   POR QUE ISTO EXISTE
   Até 04/09/2026 cada trava subia o seu server.js num número fixo (8899, 8898)
   e perguntava só "alguém respondeu?". Com outra suíte já ouvindo ali — o
   normal nesta máquina, onde o gancho roda a suíte a cada commit e até cinco
   sessões commitam juntas — o filho da trava morria com EADDRINUSE e quem
   respondia era o ESTRANHO. Medido em 01/10/2026: a testar-servidor passou
   VERDE com o server.js quebrado em disco, porque nenhuma das requisições
   chegou ao servidor que ela subiu (o filho nem chegou a ouvir).

   Duas perguntas fecham isso, e as duas são feitas aqui:
     1. QUAL PORTA — o filho sobe com PORTA=0 e diz na saída a porta que o
        sistema deu. Não existe número para disputar.
     2. QUEM RESPONDE — toda resposta do server.js leva o pid do processo
        (X-IAnalytic-Pid). Se não é o pid do filho que esta trava subiu, ela
        para dizendo isso, em vez de medir o processo alheio.

   Porta fixada por quem chama (as variáveis PORTA_TESTE*) continua valendo e
   passa pela mesma conferência: porta ocupada vira recusa, nunca medição.

   A testar-tarefas.js resolveu o mesmo problema antes, por outro caminho
   (sonda a porta e confere a identidade pela pasta de estado); ela continua
   como está.
   ============================================================ */

var path = require("path");
var http = require("http");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");

/* a linha que o server.js imprime quando consegue ouvir. O fim de linha é
   obrigatório: a saída chega em pedaços, e sem ele "…:543" + "21" casaria
   com a porta 543. */
var LINHA_DA_PORTA = /IAnalytic em http:\/\/\S+?:(\d+)\r?\n/;

function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* Pergunta à porta quem está atendendo. Devolve o status e o pid do cabeçalho
   (null se quem respondeu não for um server.js deste projeto). */
function perguntarQuem(porta) {
  return new Promise(function (resolve) {
    var req = http.get({ host: "127.0.0.1", port: porta, path: "/", timeout: 4000 }, function (res) {
      res.resume();
      resolve({ status: res.statusCode, pid: res.headers["x-ianalytic-pid"] || null });
    });
    req.on("timeout", function () { req.destroy(); resolve({ status: 0, pid: null }); });
    req.on("error", function () { resolve({ status: 0, pid: null }); });
  });
}

/* Conexão recusada NÃO é resposta: sob máquina cheia o primeiro pedido pode
   bater antes de o accept andar. Tenta de novo algumas vezes antes de julgar. */
async function quemAtende(porta) {
  var r = { status: 0, pid: null };
  for (var n = 0; n < 10 && !r.status; n++) {
    if (n) await esperar(200);
    r = await perguntarQuem(porta);
  }
  return r;
}

/* opcoes.env       — variáveis a mais para o filho (ex.: JOOM_PEDIDOS_DIR)
   opcoes.portaFixa — número fixado por quem chamou; 0 ou ausente = o sistema escolhe
   opcoes.limiteMs  — quanto esperar o filho dizer a porta (padrão 30 s: só custa
                      tempo quando o servidor está quebrado)
   opcoes.raiz      — de que pasta é o server.js (padrão: esta). Outra pasta é o
                      caso do painel de OUTRA instalação na porta, que a
                      testar-subir-painel precisa produzir de verdade. */
function subir(opcoes) {
  opcoes = opcoes || {};
  var portaPedida = Number(opcoes.portaFixa) || 0;
  var limiteMs = opcoes.limiteMs || 30000;
  var raiz = opcoes.raiz || RAIZ;

  var filho = childProcess.spawn(process.execPath, [path.join(raiz, "server.js")], {
    cwd: raiz,
    /* JOOM_HOST antes do que vem de quem chama: servidor de teste não se
       expõe na rede só porque o ambiente de quem roda a suíte expõe o painel */
    env: Object.assign({}, process.env, { JOOM_HOST: "127.0.0.1", JOOM_SEM_VIGIA: "1" }, opcoes.env || {},
      { PORTA: String(portaPedida) }),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });

  /* A trava pode sair por qualquer caminho (process.exit no meio, exceção):
     o servidor que ela subiu sai junto, em vez de ficar ouvindo órfão. */
  function encerrar() { try { filho.kill(); } catch (e) {} }
  process.on("exit", encerrar);

  /* A saída é lida até o fim, não só até achar a porta: um pipe que ninguém
     esvazia enche, e aí o servidor trava escrevendo log no meio da trava. */
  var saida = "";

  return new Promise(function (resolve, reject) {
    var decidido = false;
    var portaLida = false;

    function falhar(motivo) {
      if (decidido) return;
      decidido = true;
      clearTimeout(relogio);
      encerrar();
      var e = new Error(motivo);
      e.saida = saida;
      reject(e);
    }

    var relogio = setTimeout(function () {
      falhar("o servidor de teste não disse em que porta subiu em " + (limiteMs / 1000) + " s");
    }, limiteMs);

    filho.on("error", function (e) { falhar("não consegui executar o server.js: " + e.message); });
    filho.on("exit", function (codigo) {
      falhar("o servidor de teste saiu antes de atender (código " + codigo + ")" +
        (/EADDRINUSE/.test(saida)
          ? " — a porta " + portaPedida + " está ocupada por outro processo, e a trava não mede o servidor alheio"
          : ""));
    });

    function ler(d) {
      saida += d.toString();
      if (portaLida || decidido) return;
      var m = LINHA_DA_PORTA.exec(saida);
      if (!m) return;
      portaLida = true;
      var porta = Number(m[1]);

      quemAtende(porta).then(function (r) {
        if (decidido) return;
        if (String(r.pid) !== String(filho.pid)) {
          return falhar("quem respondeu na porta " + porta + " não é o servidor que esta trava subiu" +
            " (esperado pid " + filho.pid + ", respondeu " + (r.status ? "pid " + r.pid : "ninguém") + ")");
        }
        decidido = true;
        clearTimeout(relogio);
        resolve({
          porta: porta,
          pid: filho.pid,
          filho: filho,
          saida: function () { return saida; },
          /* para o fim da trava: se o filho morreu no meio e outro processo
             pegou a porta, o que foi medido depois disso não vale */
          aindaEhOMeu: function () {
            return quemAtende(porta).then(function (x) { return String(x.pid) === String(filho.pid); });
          },
          encerrar: encerrar
        });
      });
    }

    filho.stdout.on("data", ler);
    filho.stderr.on("data", function (d) { saida += d.toString(); });
  });
}

module.exports = { subir: subir, LINHA_DA_PORTA: LINHA_DA_PORTA };
