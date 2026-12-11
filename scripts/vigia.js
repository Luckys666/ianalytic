#!/usr/bin/env node
/* ============================================================
   vigia.js — o braço do painel

       node scripts/vigia.js            fica de olho e executa
       node scripts/vigia.js --uma-vez  executa o pedido que estiver lá e sai

   POR QUE ELE EXISTE
   Regra 8: na tela, tarefa é botão. O servidor inicia este executor fixo;
   nenhum comando ou argumento arbitrário vem do pedido HTTP.

   Então o trabalho é dividido: o painel PEDE (grava um id da lista fechada em
   nucleo/tarefas.js), este processo EXECUTA e escreve o andamento, e o painel
   lê o andamento. Ninguém do lado da rede escolhe o que roda.

   COMO ELE NÃO ATRAPALHA
   · uma tarefa por vez — enquanto uma roda, o pedido novo espera;
   · o pedido é consumido ao começar (o arquivo some), então reiniciar o vigia
     não reexecuta a última tarefa do dia anterior;
   · a saída do comando vira as últimas linhas do estado, que é o que o painel
     mostra quando dá errado. Sem isso, "deu erro" é tudo o que a pessoa vê.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var childProcess = require("child_process");
var Tarefas = require("../nucleo/tarefas.js");
var Trava = require("../nucleo/trava.js");

var RAIZ = path.join(__dirname, "..");
var UMA_VEZ = process.argv.indexOf("--uma-vez") >= 0;
/* --simular: percorre o caminho inteiro (pega o pedido, executa, escreve o
   estado) trocando o comando da tabela por um node que não faz nada. É como a
   trava exercita a mecânica sem disparar uma tarefa que custa crédito de IA e
   minutos de máquina. Não executa nada vindo de fora — o comando continua não
   saindo de quem pede. */
var SIMULAR = process.argv.indexOf("--simular") >= 0;
var INTERVALO = 1000;
var MAX_LINHAS = 12;

var rodando = false;
var servidorDesconectado = false;
var filhoDaTarefa = null;
var MEU_ARQUIVO = path.join(Tarefas.PASTA, "vigia.pid");

/* ── O PONTO, BATIDO DE MINUTO EM MINUTO ──

   Até 27/08/2026 este arquivo era escrito UMA vez, na largada, com o número
   do processo e nada mais. Duas coisas ficavam impossíveis de saber de fora:

   1. SE O LAÇO ESTÁ GIRANDO. Processo vivo não é laço vivo. Um vigia com o
      event loop travado — um `await` que nunca resolve, um filho que não
      morre — continua aparecendo como saudável para qualquer medição
      externa. Quem clica no botão vê o pedido ser gravado e nada acontecer,
      sem erro nenhum. É o defeito que a regra 8 existe para matar,
      reaparecendo do lado de quem executa.

   2. SE O NÚMERO AINDA É NOSSO. `process.kill(pid, 0)` pergunta se o número
      existe, não se ele é este programa. O Windows recicla PIDs: um vigia
      que morre e tem o número reatribuído a outro processo qualquer faz o
      vigia SEGUINTE desistir de assumir — e o botão morre em silêncio, com
      o painel achando que tem dono.

   O arquivo virou JSON com pid, marca e batimento. `marca` é sorteada a cada
   arranque: dois processos podem repetir o número, não a marca. E o
   batimento é escrito enquanto o laço gira, então ele prova o que o pid não
   provava — que ALGUÉM está de fato olhando o pedido. */

/* O QUANTO ESPERAR E COMO JULGAR O PONTO moram em nucleo/tarefas.js, e não
   aqui: quem faz a mesma pergunta é o servidor, para a tela poder avisar que
   ninguém vai pegar o pedido. Duas cópias de "três minutos sem bater é
   morto" divergiriam no dia em que alguém ajustasse uma delas — e o desacordo
   seria entre o painel dizendo "de pé" e o vigia novo se recusando a assumir. */
var BATIMENTO_MS = Tarefas.BATIMENTO_MS;

/* Sorteada uma vez por arranque. Não precisa ser criptográfica — precisa ser
   diferente da do processo anterior que teve este mesmo número, e é ela que
   o `soltar()` usa para não apagar o posto de outro. */
var MINHA_MARCA = String(process.pid) + "-" + Date.now().toString(36) +
  "-" + Math.floor(Math.random() * 1e9).toString(36);

/* Devolve o pid do dono VIVO E BATENDO, ou null — a pergunta que o arranque
   faz para decidir se sai de fininho ou assume o posto. Vivo sem bater conta
   como posto vago: recusar-se a assumir por respeito a um vigia travado
   deixaria o botão morto de propósito. */
function jaTemDono() {
  var s = Tarefas.saudeDoVigia();
  if (!s.dePe || !s.pid || s.pid === process.pid) return null;
  return s.pid;
}

/* AINDA SOU O DONO? — a pergunta que ninguém refazia.

   `jaTemDono()` roda UMA vez, no arranque. Depois disso, dois vigias na
   mesma pasta convivem para sempre: os dois leem o mesmo pedido.json, e
   quem chegar primeiro executa. Não há erro em lugar nenhum — só um
   resultado que muda de clique para clique.

   Foi o que aconteceu em 27/08/2026, comigo mesmo: depois de acrescentar a
   tarefa `remontar`, subi um vigia novo sem que o antigo tivesse morrido. O
   botão respondia "pronto" numa vez e "tarefa desconhecida — o painel pediu
   algo que não está na lista" na seguinte, com o servidor devolvendo 200 nas
   duas. Levou meia hora para eu acreditar no que estava vendo, porque a
   ponte inteira parecia certa — e estava: quem respondia é que eram dois.

   O batimento é o lugar natural da pergunta, porque é o único ponto do laço
   que já toca esse arquivo. Se o ponto não é mais meu, outro vigia assumiu
   depois de mim: eu saio, e saio dizendo — o novo é o legítimo (ele é quem
   está no arquivo), e insistir seria justamente a corrida. */
function aindaSouODono() {
  var d = Tarefas.lerPonto();
  /* sem arquivo: ninguém está no posto. Regravar é retomar, não invadir. */
  if (!d) return true;
  if (d.marca) return d.marca === MINHA_MARCA;
  /* ponto de versão antiga, sem marca: o pid é o que há */
  return d.pid === process.pid;
}

function gravarPonto() {
  try {
    if (!fs.existsSync(Tarefas.PASTA)) fs.mkdirSync(Tarefas.PASTA, { recursive: true });
    fs.writeFileSync(MEU_ARQUIVO, JSON.stringify({
      pid: process.pid,
      marca: MINHA_MARCA,
      desde: DESDE,
      batimento: new Date().toISOString()
    }, null, 2) + "\n", "utf8");
  } catch (e) { /* disco cheio ou pasta sem permissão: o vigia segue */ }
}

var DESDE = new Date().toISOString();

function assumir() { gravarPonto(); }

/* Solta só o que é seu, e a MARCA é o que decide — não o número. Sem ela,
   um vigia que herdasse o pid de outro apagaria o arquivo do dono legítimo
   ao sair. */
function soltar() {
  try {
    var d = Tarefas.lerPonto();
    if (d && (d.marca === MINHA_MARCA || (!d.marca && d.pid === process.pid))) {
      fs.unlinkSync(MEU_ARQUIVO);
    }
  } catch (e) {}
}

function agora() { return new Date().toISOString(); }

function log(m) {
  console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m);
}

function executar(pedido) {
  var id = pedido.id;
  var info = Tarefas.descrever(id);
  var comando = SIMULAR ? ["-e", "process.stdout.write('simulado')"] : Tarefas.comandoDe(id);
  if (!info || !comando) {
    Tarefas.gravarEstado({
      id: id, situacao: "erro", desde: agora(), ate: agora(),
      mensagem: "tarefa desconhecida — o painel pediu algo que não está na lista",
      linhas: []
    });
    return;
  }

  /* UMA BUSCA POR VEZ, também por aqui.
     Quem toma a trava é o `esteira.js`, lá na frente — aqui só se PERGUNTA,
     porque tomar seria travar a própria busca que este vigia está prestes a
     iniciar. Sem esta pergunta, o segundo clique roda uma segunda esteira
     sobre a fila da primeira, e o painel sai com produtos de uma e custos de
     outra sem nenhum erro aparecer: o acidente que o `nucleo/trava.js` existe
     para impedir, entrando de novo pela porta que a tela acabou de abrir.

     A rota já recusa antes, para o clique responder na hora. Esta confere de
     novo porque entre o POST e este instante alguém pode ter começado uma
     busca pelo terminal — e é este processo, não a rota, que dispara. */
  if (info.usaAEsteira) {
    /* pelo caminho que confere a identidade da conferência anotada (LUC-511):
       trava que só vale por um número reaproveitado é liberada aqui */
    var dona = Trava.ocupadaConferida();
    if (dona) {
      /* o texto de TELA: sem comando de terminal (na tela, tarefa é botão) */
      var recado = Trava.mensagem({ tela: true }).split("\n");
      Tarefas.gravarEstado({
        id: id, titulo: info.titulo, situacao: "erro", desde: agora(), ate: agora(),
        mensagem: recado[0],
        linhas: recado.slice(1).map(function (l) { return l.trim(); })
          .filter(function (l) { return l; })
      });
      log("recusei " + id + ": " + recado[0]);
      if (UMA_VEZ) process.exit(1);
      return;
    }
  }

  rodando = true;
  Tarefas.gravarEstado({
    id: id, titulo: info.titulo, situacao: "rodando", desde: agora(),
    mensagem: info.titulo + " — em andamento", linhas: []
  });
  log("executando " + id + ": node " + comando.join(" "));

  var linhas = [];
  function guardar(pedaco) {
    String(pedaco).split(/\r?\n/).forEach(function (l) {
      if (!l.trim()) return;
      linhas.push(l);
      if (linhas.length > MAX_LINHAS) linhas.shift();
    });
  }

  var inicioDaExecucao = Date.now();
  var filho = childProcess.spawn(process.execPath, comando, {
    cwd: RAIZ, env: process.env, detached: process.platform !== "win32", windowsHide: true
  });
  filhoDaTarefa = filho;
  filho.stdout.on("data", guardar);
  filho.stderr.on("data", guardar);

  filho.on("error", function (e) {
    rodando = false;
    Tarefas.gravarEstado({
      id: id, titulo: info.titulo, situacao: "erro", desde: agora(), ate: agora(),
      mensagem: "não deu para iniciar: " + (e && e.message), linhas: linhas
    });
    log("falhou ao iniciar: " + (e && e.message));
    /* SAIR COM 0 AQUI ERA REPORTAR SUCESSO A QUEM CHAMOU.
       O `on("exit")` já saía com o código do filho; este ramo não saía de
       jeito nenhum, e sem `setInterval` pendente o Node encerra com 0. Uma
       trava (ou um script) que rodasse `--uma-vez` recebia "deu certo" para
       uma tarefa que nem começou. */
    if (UMA_VEZ || servidorDesconectado) process.exit(1);
  });

  filho.on("exit", function (codigo) {
    rodando = false;
    var ok = codigo === 0 && !servidorDesconectado;
    var resumo = ok && info.usaAEsteira && /^buscar(?:-foto)?$/.test(id)
      ? require("../nucleo/coleta-fornecedor.js").resumoDaFila(RAIZ, inicioDaExecucao) : null;
    Tarefas.gravarEstado({
      id: id, titulo: info.titulo,
      situacao: ok ? "pronto" : "erro",
      aviso: !!resumo,
      desde: agora(), ate: agora(),
      mensagem: servidorDesconectado
        ? info.titulo + " — a tarefa foi interrompida ao encerrar o painel."
        : ok
          ? resumo ? resumo.mensagem : info.titulo + " — terminou" + (info.remontaOPainel ? ". O painel já tem o resultado." : ".")
          : info.titulo + (codigo == null ? " — tarefa interrompida." : " — parou no meio (código " + codigo + ").") + " As últimas linhas estão abaixo.",
      linhas: servidorDesconectado
        ? linhas.concat(["A tarefa pode ter gravado parte dos dados. Confira no painel o andamento e os avisos da tarefa antes de repetir."])
        : linhas
    });
    log(id + (ok ? " terminou" : " falhou com código " + codigo));
    if (UMA_VEZ || servidorDesconectado) process.exit(ok ? 0 : 1);
  });
}

function olhar() {
  if (servidorDesconectado) return;
  if (rodando) return;
  var pedido = Tarefas.pedidoAtual();
  if (!pedido || !pedido.id) return;

  /* A PERGUNTA VALE NA HORA DE PEGAR, NÃO SÓ NO BATIMENTO.
     O batimento é de minuto em minuto; um vigia que acabou de ser substituído
     tem até um minuto de vida sobrando, e é justamente aí que ele pode roubar
     o pedido do dono legítimo. Aqui a pergunta custa uma leitura de arquivo
     pequeno, e só acontece quando há pedido — que é raro. Sair sem consumir
     deixa o pedido no disco para o dono de verdade pegar na volta seguinte. */
  if (!aindaSouODono()) {
    log("outro vigia assumiu esta pasta — deixo este pedido para ele");
    process.exit(0);
  }

  /* consome ANTES de executar: se o vigia morrer no meio, a tarefa não volta
     sozinha do nada na próxima vez que alguém subir o painel */
  try { fs.unlinkSync(Tarefas.ARQUIVO_PEDIDO); } catch (e) {}
  executar(pedido);
}

var outro = jaTemDono();
if (outro) {
  log("já tem um vigia nesta pasta (pid " + outro + "). Saindo — dois disputam o mesmo pedido.");
  process.exit(0);
}
assumir();
process.on("exit", soltar);
["SIGINT", "SIGTERM", "SIGHUP"].forEach(function (sinal) {
  process.on(sinal, encerrarComTarefa);
});

var anterior = Tarefas.estadoAtual();
if (anterior && anterior.situacao === "rodando") {
  /* este vigia acabou de subir, então não é ele que estava rodando */
  Tarefas.gravarEstado({
    id: anterior.id, titulo: anterior.titulo, situacao: "erro",
    desde: anterior.desde, ate: agora(),
    mensagem: (anterior.titulo || anterior.id) + " ficou pela metade: o processo que a executava sumiu.",
    linhas: (anterior.linhas || []).concat(["Pode ser a máquina desligada, a janela fechada ou o processo morto.", "A tarefa pode ter gravado parte dos dados. Confira no painel o andamento e os avisos da tarefa antes de repetir."])
  });
  log("achei uma tarefa pendurada em \"rodando\" e marquei como interrompida: " + anterior.id);
}

log("vigia no ar — o painel pode pedir tarefas");
if (UMA_VEZ) {
  olhar();
  /* sem pedido nenhum não há o que esperar */
  setTimeout(function () { if (!rodando) { log("nenhum pedido na fila"); process.exit(0); } }, 200);
} else {
  setInterval(olhar, INTERVALO);
  /* O BATIMENTO SAI DO PRÓPRIO LAÇO, e é isso que o torna uma prova: se o
     event loop parar, o ponto para junto. Um batimento gravado por um
     processo à parte diria que o processo existe, que é o que já se sabia. */
  var pulso = setInterval(function () {
    if (!aindaSouODono()) {
      /* NÃO chama soltar(): o arquivo é do outro agora, e apagá-lo deixaria
         o painel sem vigia nenhum — trocaria uma corrida silenciosa por uma
         parada silenciosa. */
      log("outro vigia assumiu esta pasta — saindo para não disputar o mesmo pedido");
      process.exit(0);
    }
    gravarPonto();
  }, BATIMENTO_MS);
  /* não segura o processo vivo se todo o resto terminar */
  if (pulso.unref) pulso.unref();
}

/* IPC e sinais compartilham o encerramento de toda a árvore da tarefa. */
function encerrarComTarefa() {
  if (servidorDesconectado) return;
  servidorDesconectado = true;
  if (!rodando || !filhoDaTarefa) return process.exit(0);
  /* Fechar o painel encerra também a árvore da tarefa em andamento. */
  if (process.platform === "win32") {
    childProcess.spawnSync("taskkill", ["/PID", String(filhoDaTarefa.pid), "/T", "/F"],
      { windowsHide: true, stdio: "ignore", timeout: 5000 });
  } else {
    try { process.kill(-filhoDaTarefa.pid, "SIGTERM"); } catch (e) { filhoDaTarefa.kill(); }
  }
}
if (process.send) process.on("disconnect", encerrarComTarefa);
