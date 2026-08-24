/* ============================================================
   nucleo/visao.js — a chamada ao modelo que olha as fotos

   POR QUE ESTE MÓDULO EXISTE
   A mesma função `runClaude` estava copiada em três scripts —
   `ficha-produto.js`, `conferir-candidatos.js` e `refinar-visao.js` — e as
   três eram idênticas, inclusive no que faltava: TIMEOUT.

   Em 13/08/2026 o `claude -p` parou de responder nesta máquina (sem stdout,
   sem stderr, sem sair). Como o `spawn` só resolvia em `close`, a promessa
   nunca era cumprida: `ficha-produto.js` e `conferir-ficha.js` ficaram
   VINTE MINUTOS pendurados no primeiro produto de 59, e o painel esperava um
   re-mount que nunca ia chegar. O usuário vê "rodando" para sempre — nenhum
   erro, nenhum aviso, e a busca inteira parada por causa de um produto.

   Uma trava dessas não pode depender de o modelo se comportar. Aqui a chamada
   tem prazo: estourou, mata o processo e devolve vazio — que é o caminho que
   os três chamadores JÁ sabem tratar ("não consegui ler, sigo sem o veredito
   da visão"). Degradar é ruim; pendurar é pior, porque não termina nunca.

   O QUE A REVISÃO DE 16/08/2026 ACHOU AQUI
   Três defeitos, os três em silêncio:

     · o nome do modelo ia PARA UMA LINHA DE SHELL sem validação nenhuma, e ele
       vem de `config/regras.json`, que a documentação chama de zona livre do
       cliente. "claude opus" (com espaço) já quebrava a chamada, e um `&` no
       meio executava o que viesse depois. A validação existia só no caminho
       HTTP do server.js, não aqui;
     · o `stdin.write` estava protegido por try/catch, que só pega erro
       SÍNCRONO. O EPIPE do outro lado chega como evento 'error' no stdin, e sem
       ouvinte isso vira exceção não capturada — matando um `conferir-ficha.js`
       que roda em background com stdio ignorado, ou seja, sem nada impresso em
       lugar nenhum. Ele morria antes de soltar a trava, e o painel ficava em
       "rodando" pelo TTL inteiro;
     · falha TOTAL resolvia como "" — exatamente igual a "o modelo não achou
       nada". Sem o `claude` instalado (ele não é dependência declarada e o
       `instalar.js` não confere), toda chamada voltava vazia em milissegundos,
       cada uma era descartada como "não consegui ler", e o painel dizia
       "0 aprovados", que se lê como "nenhum candidato serve".
   ============================================================ */

var { spawn } = require("child_process");
var fs = require("fs");
var path = require("path");

/* O comando sai por variável para o teste poder apontá-lo para algo que não
   existe e conferir que a falha é reportada — e, de brinde, para quem tem o CLI
   com outro nome ou fora do PATH. */
var CMD_PEDIDO = process.env.JOOM_VISAO_CMD || "claude";

/* ── POR QUE O NOME DO COMANDO NÃO BASTA NO WINDOWS ──
   Achado em 24/08/2026, e ele explica um refino que nunca rodou. A chamada
   abaixo usa `shell: true` no Windows, então quem procura o programa é o
   `cmd.exe`, pela ordem do PATHEXT: `.COM`, `.EXE`, `.BAT`, `.CMD`. O `.EXE`
   vem ANTES do `.CMD` — e o shim que o npm instala para um CLI Node é
   justamente o `.cmd`.

   Nesta máquina havia um `claude.exe` de 308 bytes começando com `#!/bin/sh`:
   um shell script com extensão de executável, cópia idêntica do shim POSIX.
   O Git Bash o executa (lê o shebang); o `cmd.exe` não, porque tenta carregá-lo
   como binário PE e o Windows recusa com "não é compatível com a versão do
   Windows". Resultado: TODA chamada da visão saía com código 1, cada uma virava
   "não consegui ler", e o painel dizia "0 aprovados" — que se lê como
   "nenhum candidato serve". O refino constava como decisão de custo quando
   estava, na verdade, quebrado.

   A correção não é apagar aquele arquivo (isso conserta uma máquina, não o
   framework): é procurar o programa nós mesmos e RECUSAR um `.exe` que não
   comece com "MZ", a assinatura de todo executável do Windows. A ordem do
   Windows é preservada — só o arquivo inválido é pulado, e o motivo fica
   guardado para a mensagem de erro dizer o que houve. */

/* Todo executável do Windows (PE) começa com "MZ" — as iniciais de Mark
   Zbikowski, do MS-DOS. Um script com extensão .exe não tem isso. */
function pareceExecutavelDoWindows(arq) {
  try {
    var fd = fs.openSync(arq, "r");
    var b = Buffer.alloc(2);
    var lidos = fs.readSync(fd, b, 0, 2, 0);
    fs.closeSync(fd);
    return lidos === 2 && b[0] === 0x4D && b[1] === 0x5A;   /* "MZ" */
  } catch (e) { return false; }
}

/* Devolve { cmd, descartado }. `descartado` é o caminho do arquivo que tinha
   a extensão certa e o conteúdo errado — quem avisa a falha usa isso para
   dizer QUAL arquivo atrapalha, em vez de repetir a mensagem crua do sistema. */
function resolverComando(nome) {
  if (process.platform !== "win32") return { cmd: nome, descartado: null };
  /* veio com caminho ou extensão: é escolha de quem chamou, não se mexe */
  if (path.basename(nome) !== nome || path.extname(nome)) return { cmd: nome, descartado: null };

  var dirs = String(process.env.PATH || "").split(";");
  var exts = [".com", ".exe", ".bat", ".cmd"];        /* a ordem do PATHEXT */
  var descartado = null;

  for (var i = 0; i < dirs.length; i++) {
    var dir = dirs[i].trim().replace(/^"|"$/g, "");
    if (!dir) continue;
    for (var j = 0; j < exts.length; j++) {
      var alvo = path.join(dir, nome + exts[j]);
      var ok = false;
      try { ok = fs.statSync(alvo).isFile(); } catch (e) { continue; }
      if (!ok) continue;
      /* .com e .exe precisam ser binários de verdade; .bat e .cmd são texto */
      if ((exts[j] === ".exe" || exts[j] === ".com") && !pareceExecutavelDoWindows(alvo)) {
        if (!descartado) descartado = alvo;
        continue;
      }
      return { cmd: alvo, descartado: descartado };
    }
  }
  /* não achou nada no PATH: devolve o nome cru e deixa o spawn falhar como
     sempre falhou — é o caso de quem não tem o CLI instalado. */
  return { cmd: nome, descartado: descartado };
}

var RESOLVIDO = resolverComando(CMD_PEDIDO);
var CMD = RESOLVIDO.cmd;

/* Com `shell: true`, o caminho vai para uma linha de comando do cmd.exe, e
   um caminho com espaço no nome da pasta do usuário quebra no primeiro
   branco. Aspas resolvem, e o nome cru (sem caminho) não precisa delas. */
function comoArgumento(c) {
  if (process.platform !== "win32") return c;
  /* basename em vez de procurar a barra: no Windows ela pode ser das duas,
     e a classe de caracteres para ambas erra fácil na hora de escapar. */
  return path.basename(c) !== c ? '"' + c + '"' : c;
}

/* PRAZO POR CHAMADA — e por que ele mudou de tamanho em 24/08/2026

   O prazo existe desde 13/08, quando o `claude -p` parou de responder e o
   ficha-produto.js ficou VINTE MINUTOS pendurado no primeiro produto de 59.
   Degradar é ruim; pendurar é pior, porque não termina nunca.

   Só que 120 s foi medido com UMA chamada por vez. A ficha de um produto leva
   75-95 s sozinha — e o ficha-produto.js roda 4 em paralelo, o
   conferir-candidatos.js roda 6. Sob essa carga cada chamada passa dos dois
   minutos, e o prazo passou a cortar trabalho que ia dar certo.

   Medido na rodada de 59 produtos de 24/08: 15 falhas seguidas, todas com
   "ficha vazia ou ilegível", e a execução inteira fechando em 121,9 s — o
   prazo, cravado. Nenhum aviso, porque estouro não avisava (ver abaixo). O
   sintoma lido na tela era "o modelo não conseguiu ler a foto"; a causa era o
   cronômetro.

   Cinco minutos deixa a chamada terminar sob paralelismo e continua curto o
   bastante para 59 produtos não virarem uma tarde de espera. Quem tiver
   máquina mais lenta ajusta em JOOM_VISAO_TIMEOUT_MS.

   O `Number(env || 300000)` de antes deixava passar lixo: `=abc` vira NaN, e
   `setTimeout` com NaN dispara IMEDIATAMENTE — a visão inteira estourando o
   prazo antes de começar, sem nada explicando. */
var TIMEOUT_MS = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_VISAO_TIMEOUT_MS);
  return (n !== null && n > 0) ? n : 300000;
})();

/* Quantas chamadas estouraram o prazo nesta execução. Quem chama usa isto para
   AVISAR no fim: uma busca em que a visão não respondeu nenhuma vez tem de
   dizer isso, senão "0 aprovados" se confunde com "nenhum candidato serve". */
var estouros = 0;
/* Quantas falharam de vez — comando ausente, saída diferente de zero, cano
   quebrado. É outro problema que "o modelo não achou nada", e virava o mesmo
   silêncio. */
var falhas = 0;
var jaAvisou = false;

/* Um nome de modelo é um identificador, não um pedaço de comando. Tudo que
   escapa disto é recusado antes de chegar perto de um shell. */
var MODELO_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,80}$/;

/* O tipo entra na conta: um número passaria o regex depois de virar texto, mas
   o `spawn` exige strings nos argumentos e lançaria TypeError lá dentro — de
   dentro da Promise, virando rejeição em quem só esperava string vazia. */
function modeloAceito(m) {
  return typeof m === "string" && MODELO_VALIDO.test(m);
}

function avisarUmaVez(motivo) {
  falhas++;
  if (jaAvisou) return;
  jaAvisou = true;
  console.error("aviso: o refino de visão não está respondendo (" + motivo + ").\n" +
    "       A busca segue sem o veredito das fotos — os candidatos entram sem\n" +
    "       confirmação de que são o mesmo produto.");
  /* Um impostor no PATH é informação, não diagnóstico.

     A primeira versão desta mensagem dizia "apagar esse arquivo resolve" —
     e dizia isso mesmo quando o comando em uso era outro, o shim certo, e a
     falha tinha causa nenhuma a ver. Mandar apagar um arquivo por causa de um
     erro que ele não provocou é pior que não dizer nada: quem apaga e vê a
     falha continuar perde a confiança na mensagem seguinte.

     Agora o texto separa os dois casos: se o impostor É o que está sendo
     executado, apagá-lo resolve; se foi só encontrado e ignorado, ele fica
     registrado como aviso, dizendo com todas as letras que não é a causa. */
  if (RESOLVIDO.descartado) {
    if (RESOLVIDO.descartado === CMD) {
      console.error("       " + CMD + " tem extensão de executável e conteúdo");
      console.error("       de script: não é um programa do Windows. Apagar esse");
      console.error("       arquivo resolve — ele é resto de instalação anterior.");
    } else {
      console.error("       (à parte, sem relação com a falha acima: achei");
      console.error("       " + RESOLVIDO.descartado + " com extensão de");
      console.error("       executável e conteúdo de script. Passei por cima dele e");
      console.error("       usei " + CMD + ".");
      console.error("       Apagá-lo evita que outros programas tropecem.)");
    }
  }
}

/* ── POR QUE EXISTE UMA SEGUNDA TENTATIVA ──
   Medido em 24/08/2026, com o despejo do JOOM_VISAO_DEBUG. Sob paralelismo (o
   conferir-candidatos.js roda 6 produtos ao mesmo tempo, cada um com lotes de
   8 fotos), o CLI às vezes morre com código 1, stdout vazio e stderr vazio —
   sem nada para diagnosticar. Em série, dez chamadas seguidas passaram dez
   vezes: é contenção, não defeito de chamada.

   O estrago era mudo e caro: cada chamada dessas leva um LOTE INTEIRO de
   candidatos junto. Num produto de 13 candidatos, uma falha dessas apagou o
   veredito de oito deles, e o log disse "de 13" como se todos tivessem sido
   julgados. Repetir custa segundos e devolve o lote.

   O que NÃO se repete: modelo recusado (não chegou a executar) e estouro de
   prazo (repetir dobra a espera que já foi longa demais, e o parcial que
   voltou às vezes serve). */
var TENTATIVAS = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_VISAO_TENTATIVAS);
  return (n !== null && n >= 1) ? n : 2;
})();
var PAUSA_ENTRE_MS = 1500;
var repetidas = 0;

function pausar(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

/* Uma execução do CLI. Devolve { texto, motivo, estourou } em vez de avisar:
   quem decide se a falha é definitiva é o runClaude, depois das tentativas. */
function chamarUmaVez(prompt, modelo) {
  return new Promise(function (resolve) {
    /* `--allowedTools Read` porque o prompt passa o CAMINHO da foto, e abrir
       arquivo é ferramenta. Sem isso o modelo responde que não conseguiu ler —
       e monta a ficha só pelo título, calada.

       O shell fica só no Windows, onde o CLI é um `.cmd` e o spawn não o
       executa sem ele. Com o modelo já validado acima, não há nada de fora
       chegando à linha de comando. */
    var p = spawn(comoArgumento(CMD), ["-p", "--model", modelo, "--allowedTools", "Read"],
      { shell: process.platform === "win32", windowsHide: true });

    var out = "";
    var erro = "";
    var terminou = false;

    function acabar(r) {
      if (terminou) return;               /* close depois do kill não conta duas vezes */
      terminou = true;
      clearTimeout(prazo);
      resolve(r);
    }

    var prazo = setTimeout(function () {
      estouros++;
      matar(p);
      /* devolve o que chegou até aqui: resposta truncada às vezes tem o JSON
         inteiro, e quem chama já sabe recusar o que não parsear */
      acabar({ texto: out, motivo: "estourou o prazo de " + TIMEOUT_MS + " ms", estourou: true });
    }, TIMEOUT_MS);

    p.stdout.on("data", function (d) { out += d; });
    p.stderr.on("data", function (d) { if (erro.length < 2000) erro += d; });

    p.on("error", function (e) {
      acabar({ texto: "", motivo: "não deu para executar `" + CMD + "`: " + (e.message || e) });
    });

    p.on("close", function (codigo) {
      /* JOOM_VISAO_DEBUG=1 despeja a chamada inteira. Existe porque um
         "código 1 sem stderr" não diz nada, e foi exatamente isso que apareceu
         em 24/08/2026: sem este despejo, a única saída é adivinhar. */
      if (process.env.JOOM_VISAO_DEBUG) {
        console.error("[visao] comando: " + CMD);
        console.error("[visao] código: " + codigo);
        console.error("[visao] stdout (" + out.length + " bytes): " + JSON.stringify(out.slice(0, 400)));
        console.error("[visao] stderr (" + erro.length + " bytes): " + JSON.stringify(erro.slice(0, 400)));
      }
      /* Sem saída E com código de erro é falha, não resposta vazia. Era este
         par que virava "o modelo não achou nada". */
      if (!out && codigo !== 0) {
        return acabar({ texto: "", motivo: "`" + CMD + "` saiu com código " + codigo +
          (erro ? ": " + erro.trim().split("\n")[0].slice(0, 120) : "") });
      }
      acabar({ texto: out, motivo: null });
    });

    /* O try/catch pega o erro síncrono; o ouvinte pega o EPIPE, que chega
       depois e sem ele derruba o processo inteiro. */
    p.stdin.on("error", function (e) {
      acabar({ texto: "", motivo: "o processo fechou a entrada antes de receber o prompt (" +
        (e.code || e.message) + ")" });
    });
    try { p.stdin.write(prompt); p.stdin.end(); } catch (e) { acabar({ texto: "", motivo: null }); }
  });
}

function runClaude(prompt, modelo) {
  if (!modeloAceito(modelo)) {
    avisarUmaVez("nome de modelo inválido: " + JSON.stringify(modelo));
    return Promise.resolve("");
  }
  return (async function () {
    var ultimo = null;
    for (var t = 0; t < TENTATIVAS; t++) {
      if (t > 0) { repetidas++; await pausar(PAUSA_ENTRE_MS); }
      var r = await chamarUmaVez(prompt, modelo);
      /* deu resposta, ou veio vazia com o processo saindo bem (o modelo
         olhou e não achou nada): os dois são resultado, não falha */
      if (!r.motivo) return r.texto;
      /* Prazo estourado não se repete: repetir dobra uma espera que já foi
         longa demais, e o parcial que voltou às vezes serve.

         Mas ele TEM que aparecer. Até 24/08 o estouro só incrementava um
         contador que ninguém lia: a chamada voltava vazia e quem chamou
         escrevia "ficha vazia ou ilegível" — o mesmo texto de "o modelo olhou
         e não achou nada". Duas causas opostas, uma frase só. Quando o
         estouro devolve parcial, quem chama tenta parsear e o silêncio é
         justo; quando devolve vazio, não há nada a parsear e o motivo tem que
         sair na tela. */
      if (r.estourou) {
        if (!r.texto) avisarUmaVez(r.motivo + " sem devolver nada");
        return r.texto;
      }
      ultimo = r;
    }
    avisarUmaVez(ultimo.motivo + (TENTATIVAS > 1 ? " (em " + TENTATIVAS + " tentativas)" : ""));
    return "";
  })();
}

/* No Windows com shell, `p.kill()` mata o cmd.exe e deixa o `claude` rodando —
   segurando a conexão e gastando os tokens do cliente sem ninguém esperando por
   ele, seis de cada vez no conferir-candidatos.js. O taskkill leva a árvore. */
function matar(p) {
  if (process.platform === "win32" && p.pid) {
    try {
      require("child_process").execFileSync("taskkill", ["/T", "/F", "/PID", String(p.pid)],
        { stdio: "ignore" });
      return;
    } catch (e) { /* já morreu, ou taskkill não está no PATH */ }
  }
  try { p.kill(); } catch (e) { /* já morreu */ }
}

module.exports = {
  runClaude: runClaude,
  TIMEOUT_MS: TIMEOUT_MS,
  CMD: CMD,
  CMD_PEDIDO: CMD_PEDIDO,
  descartado: function () { return RESOLVIDO.descartado; },
  resolverComando: resolverComando,
  pareceExecutavelDoWindows: pareceExecutavelDoWindows,
  comoArgumento: comoArgumento,
  MODELO_VALIDO: MODELO_VALIDO,
  modeloAceito: modeloAceito,
  estouros: function () { return estouros; },
  repetidas: function () { return repetidas; },
  TENTATIVAS: TENTATIVAS,
  falhas: function () { return falhas; }
};
