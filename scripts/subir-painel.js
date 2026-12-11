#!/usr/bin/env node
/* subir-painel.js — deixa o painel DESTA pasta no ar e sai, sem prender ninguém.
 *
 *     node scripts/subir-painel.js            sobe se a porta estiver livre
 *     node scripts/subir-painel.js --so-ver   só diz quem está na porta:
 *         código 0  o painel desta pasta está no ar
 *         código 1  porta livre: painel fora do ar
 *         código 2  a porta é do painel de OUTRA pasta
 *         código 3  a porta é de outro programa (ou aceitou e não respondeu)
 *
 * POR QUE ISSO EXISTE, E POR QUE NÃO É O abrir-painel.js
 * O `abrir-painel.js` é para uma PESSOA: ele sobe o painel, abre o navegador e
 * fica de pé — fechar a janela derruba o servidor, que é o que se espera de um
 * atalho de duplo clique.
 *
 * Este aqui é para quem chama e vai embora: um hook de sessão do agente, uma
 * tarefa agendada no logon, um script de arranque. Ele sobe o servidor
 * DESANEXADO (`detached` + `unref`), imprime uma linha e termina. O painel
 * continua no ar depois que o processo que o chamou morreu.
 *
 * DUAS REGRAS QUE ELE NÃO PODE QUEBRAR
 *   1. "Porta 8777: um dono só" (AGENTS.md). Ele SEMPRE pergunta antes, e se
 *      alguém já atende ali não sobe outro servidor por cima. Sem isso, a
 *      segunda sessão do dia derruba a primeira com EADDRINUSE.
 *   2. Não pode travar quem chamou. Um hook que demora é um hook que atrapalha:
 *      a checagem tem timeout curto e o processo não espera o filho. Em modo
 *      hook ele sai com 0 em todos os casos — o painel é conveniência.
 *
 * E A PERGUNTA É "QUEM", NÃO "TEM ALGUÉM" (01/10/2026)
 * Até aqui "uma resposta qualquer serve". Com o painel da pasta principal na
 * 8777, cada sessão de agente aberta num worktree ouvia "painel já no ar" —
 * era o painel de OUTRA pasta, com outro código e outros dados —, subia um
 * vigia.js na pasta dela e seguia. Medido no fim do dia: sete vigias vivos,
 * seis vigiando pastas cujo painel não estava no ar, cada um segurando a pasta
 * do worktree no Windows. E o agente lia "já no ar" e conferia a tela errada.
 * O `abrir-painel.js` já distinguia isso desde 27/08; este era o irmão que não
 * recebeu o conserto. A pergunta mora em nucleo/painel-na-porta.js, a mesma
 * para os dois.
 */

var path = require("path");
var childProcess = require("child_process");
var PainelNaPorta = require("../nucleo/painel-na-porta.js");

var RAIZ = path.join(__dirname, "..");
var PORTA = Number(process.env.PORTA) || 8777;
var HOST = process.env.JOOM_HOST || "127.0.0.1";
var ALVO = HOST === "0.0.0.0" ? "127.0.0.1" : HOST;
var SO_VER = process.argv.indexOf("--so-ver") >= 0;

PainelNaPorta.quemAtende({ porta: PORTA, host: HOST, raiz: RAIZ, timeoutMs: 1200 }, function (quem) {
  if (quem === "nosso") {
    console.log("painel desta pasta já no ar em http://" + ALVO + ":" + PORTA);
    /* O servidor inicia e possui o vigia. */
    return;
  }

  /* NADA sobe aqui, nem o vigia: um vigia nesta pasta executaria os pedidos
     de um painel que não está no ar, e o painel que está no ar é de outra. */
  if (quem === "outra-pasta") {
    console.log("a porta " + PORTA + " é do painel de OUTRA pasta — " +
      (SO_VER ? "o desta pasta não está no ar. " : "o desta não subiu, e nenhum vigia subiu aqui. ") +
      "Abrir http://" + ALVO + ":" + PORTA + " mostra o código e os dados da outra. " +
      "Para ver o desta: PORTA=0 node server.js (a primeira linha diz a porta que o sistema deu)");
    if (SO_VER) process.exitCode = 2;
    return;
  }
  if (quem === "alheio" || quem === "mudo") {
    console.log("a porta " + PORTA + " está ocupada por " +
      (quem === "alheio" ? "outro programa, que não é o painel" : "algo que aceitou a conexão e não respondeu em 1,2 s") +
      " — nada subiu. Para ver o painel desta pasta: PORTA=0 node server.js");
    if (SO_VER) process.exitCode = 3;
    return;
  }

  if (SO_VER) {
    console.log("painel fora do ar (porta " + PORTA + " livre)");
    process.exitCode = 1;
    return;
  }

  try {
    var filho = childProcess.spawn(process.execPath, [path.join(RAIZ, "server.js")], {
      cwd: RAIZ,
      detached: true,
      stdio: "ignore",
      env: process.env
    });
    filho.unref();
    console.log("painel subindo em http://" + ALVO + ":" + PORTA + " (pid " + filho.pid + ")");
    /* O servidor inicia e possui o vigia. */
  } catch (e) {
    /* Falhar aqui não pode atrapalhar quem chamou: o painel é conveniência,
       não pré-requisito. Diz o que houve e sai bem. */
    console.log("não deu para subir o painel: " + (e && e.message));
  }
});
