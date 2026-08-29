#!/usr/bin/env node
/* subir-painel.js — deixa o painel no ar e sai, sem prender ninguém.
 *
 *     node scripts/subir-painel.js            sobe se a porta estiver livre
 *     node scripts/subir-painel.js --so-ver   só responde se está no ar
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
 *   1. "Porta 8777: um dono só" (CLAUDE.md). Ele SEMPRE pergunta antes: se
 *      alguém já responde ali, não sobe nada e diz que já estava no ar. Sem
 *      isso, a segunda sessão do dia derruba a primeira com EADDRINUSE.
 *   2. Não pode travar quem chamou. Um hook que demora é um hook que atrapalha:
 *      a checagem tem timeout curto e o processo não espera o filho.
 */

var http = require("http");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var PORTA = Number(process.env.PORTA) || 8777;
var HOST = process.env.JOOM_HOST || "127.0.0.1";
var ALVO = HOST === "0.0.0.0" ? "127.0.0.1" : HOST;
var SO_VER = process.argv.indexOf("--so-ver") >= 0;

/* Uma resposta qualquer serve: o que se pergunta é se tem alguém atendendo,
   não o que ele respondeu. */
function jaEstaNoAr(callback) {
  var pedido = http.get({ host: ALVO, port: PORTA, path: "/", timeout: 1200 },
    function (res) { res.resume(); callback(true); });
  pedido.on("timeout", function () { pedido.destroy(); });
  pedido.on("error", function () { callback(false); });
}

/* O VIGIA VEM JUNTO, e não é detalhe: sem ele o painel pede tarefas e ninguém
   pega — o botão gira e o clique some no silêncio, que é o defeito que a
   regra 8 existe para matar. Ele é barato (um setInterval de 1 s lendo um
   arquivo) e some junto com a máquina. */
function subirVigia() {
  try {
    var v = childProcess.spawn(process.execPath, [path.join(RAIZ, "scripts", "vigia.js")], {
      cwd: RAIZ, detached: true, stdio: "ignore", env: process.env
    });
    v.unref();
    console.log("vigia no ar — o painel pode pedir tarefas");
  } catch (e) {
    console.log("o vigia não subiu (" + (e && e.message) + "): os botões de tarefa vão pedir e ninguém pega");
  }
}

jaEstaNoAr(function (noAr) {
  if (noAr) {
    console.log("painel já no ar em http://" + ALVO + ":" + PORTA);
    /* o painel pode estar de pé desde antes de o vigia existir */
    if (!SO_VER) subirVigia();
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
    console.log("painel subindo em http://" + ALVO + ":" + PORTA);
    subirVigia();
  } catch (e) {
    /* Falhar aqui não pode atrapalhar quem chamou: o painel é conveniência,
       não pré-requisito. Diz o que houve e sai bem. */
    console.log("não deu para subir o painel: " + (e && e.message));
  }
});
