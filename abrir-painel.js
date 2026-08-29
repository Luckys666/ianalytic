#!/usr/bin/env node
/* abrir-painel.js — do zip ao painel na tela, sem digitar nada
 *
 *     node abrir-painel.js       instala o que faltar, sobe o painel e abre o navegador
 *
 * POR QUE ISSO EXISTE
 * O `instalar.js` resolveu "e agora?" para quem já está com um terminal aberto
 * na pasta. Só que abrir um terminal na pasta certa É o passo em que quem nunca
 * programou desiste — antes de qualquer comando nosso, e sem nenhum erro para
 * mostrar a alguém.
 *
 * Este arquivo existe para que o caminho inteiro caiba num duplo clique: os
 * atalhos `IAnalytic.cmd` (Windows) e `IAnalytic.command` (Mac/Linux) não fazem
 * trabalho nenhum, só chamam este script. A lógica fica aqui, em um lugar só,
 * porque duas cópias em linguagens de shell diferentes divergem no primeiro dia
 * em que alguém edita uma.
 *
 * O QUE ELE FAZ, NESTA ORDEM
 *   1. confere a versão do Node — a única coisa que ninguém instala por você;
 *   2. se o painel JÁ estiver no ar nessa porta, não sobe outro: só abre a aba.
 *      É a regra de "um dono só" para a porta, e é o que acontece quando a
 *      pessoa clica duas vezes no atalho;
 *   3. instala dependências e navegador se faltarem (primeira vez depois de
 *      extrair o .zip), cria as pastas;
 *   4. sobe o `server.js` como processo filho e espera a porta responder de
 *      verdade antes de abrir o navegador — abrir antes mostra "não foi
 *      possível acessar o site", que é pior do que esperar dois segundos;
 *   5. fica de pé até a janela ser fechada, e derruba o servidor junto.
 *
 * O que ele NÃO faz: buscar. O painel registra o pedido, e a busca roda à
 * parte — este script não fura essa fronteira (ver docs/cliente/LEIA-ME.md).
 */

var http = require("http");
var path = require("path");
var childProcess = require("child_process");
var Instalar = require("./nucleo/instalar.js");

var RAIZ = __dirname;
var PORTA = Number(process.env.PORTA) || 8777;
/* O painel escuta em 127.0.0.1 de propósito. Se alguém trocou por 0.0.0.0, o
   endereço para ABRIR continua sendo o local — 0.0.0.0 não é navegável. */
var HOST = process.env.JOOM_HOST || "127.0.0.1";
var ENDERECO = "http://" + (HOST === "0.0.0.0" ? "127.0.0.1" : HOST) + ":" + PORTA;

function log(m) { console.log(m); }

/* --------------------------------------------------------------- navegador */

/* Nunca derruba o roteiro: se o comando de abrir falhar (máquina sem interface
   gráfica, `xdg-open` ausente), o endereço na tela ainda resolve. */
function abrirNavegador(url) {
  var cmd, args;
  if (process.platform === "win32") { cmd = "cmd"; args = ["/c", "start", "", url]; }
  else if (process.platform === "darwin") { cmd = "open"; args = [url]; }
  else { cmd = "xdg-open"; args = [url]; }

  try {
    var p = childProcess.spawn(cmd, args, { detached: true, stdio: "ignore" });
    p.on("error", function () { /* silêncio: o endereço já está na tela */ });
    p.unref();
  } catch (e) { /* idem */ }
}

/* ------------------------------------------------------------------ a porta */

/* "Alguém respondeu" NÃO é a mesma pergunta que "o painel está no ar", e a
   diferença custou uma sessão inteira em 26/08/2026: um servidor estático de
   outro projeto pegou a 8777, este atalho concluiu que o painel já estava de
   pé, não subiu nada, e abriu o navegador numa página que devolvia 404 em
   tudo — inclusive na API. Nada na tela dizia o que havia acontecido.

   Agora a resposta tem três valores, porque a situação sempre teve três:
     "nosso"   o painel responde e se identifica pelo header
     "alheio"  alguém atende a porta, e não é o painel
     "ninguem" a porta está livre

   Um painel de versão antiga não manda o header e cai em "alheio". É o erro
   seguro: a mensagem manda liberar a porta, e reabrir o painel resolve. */
/* Windows dá o mesmo caminho de mais de um jeito: barra invertida ou normal,
   maiúscula ou minúscula na letra do drive, barra sobrando no fim. Comparar
   string crua diria "pasta diferente" para a mesma pasta, e o atalho subiria
   um segundo painel por cima do primeiro. */
function caminhosIguais(a, b) {
  function limpar(x) {
    return String(x || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  }
  return limpar(a) === limpar(b);
}

function responde(callback) {
  var pedido = http.get({ host: HOST === "0.0.0.0" ? "127.0.0.1" : HOST, port: PORTA, path: "/", timeout: 1500 },
    function (res) {
      var ehPainel = String(res.headers["x-ianalytic"] || "") === "painel";
      /* "É UM PAINEL NOSSO" NÃO É "É O DESTA PASTA".
         Quem instala numa pasta nova, com outro painel já no ar, ouvia "o
         painel já estava no ar" e era mandado para a instalação do vizinho —
         com os dados do vizinho. Aconteceu com um usuário novo em 27/08.
         Servidor de versão anterior não manda a raiz: aí vale o que dava
         antes, para não quebrar quem já está rodando. */
      var raizDele = String(res.headers["x-ianalytic-raiz"] || "");
      var mesmaPasta = !raizDele || caminhosIguais(raizDele, RAIZ);
      res.resume();
      callback(ehPainel ? (mesmaPasta ? "nosso" : "outra-pasta") : "alheio");
    });
  pedido.on("timeout", function () { pedido.destroy(); });
  pedido.on("error", function () { callback("ninguem"); });
}

function esperarSubir(tentativasRestantes, callback) {
  responde(function (quem) {
    /* só o DESTA PASTA conta: um painel de outra instalação na mesma porta não
       é o que acabamos de subir, e esperar por ele seria esperar para sempre */
    if (quem === "nosso") return callback(true);
    if (tentativasRestantes <= 0) return callback(false);
    setTimeout(function () { esperarSubir(tentativasRestantes - 1, callback); }, 400);
  });
}

/* ----------------------------------------------------------------- o roteiro */

function preparar() {
  var node = Instalar.conferirNode();
  if (!node.ok) {
    log("");
    log("  " + node.detalhe);
    log("  " + (node.comoResolver || "Instale o Node em https://nodejs.org e clique aqui de novo."));
    log("");
    process.exitCode = 1;
    return false;
  }

  Instalar.garantirPastas();

  var deps = Instalar.garantirDependencias(function (m) { log(m.trim()); });
  if (!deps.ok) {
    log("");
    log("  " + deps.detalhe);
    log("  " + (deps.comoResolver || "Rode `npm install` nesta pasta."));
    log("");
    process.exitCode = 1;
    return false;
  }

  /* Navegador é para a BUSCA (a JoomPro só responde a uma sessão logada), não
     para ver o painel. Faltar não impede o painel de subir, então aqui isso é
     aviso, nunca parada. */
  var nav = Instalar.garantirNavegador(function (m) { log(m.trim()); });
  if (!nav.ok) log("  (o navegador da busca não está pronto: " + nav.detalhe + ")");

  return true;
}

/* O vigia é quem executa o que os botões do painel pedem (regra 8). Sem ele o
   clique some no silêncio. Ele é barato — um setInterval de 1 s lendo um
   arquivo — e morre junto com esta janela, como o painel. */
/* `solto`: o vigia sobrevive a esta janela e ESTA JANELA PODE FECHAR.
   Sem isso o spawn segura o processo pai enquanto o filho viver — e o vigia
   é um laço que não termina nunca. No caminho em que o painel já estava no ar,
   o atalho tinha só duas coisas a fazer (subir o vigia e abrir o navegador) e
   mesmo assim ficava pendurado para sempre: quem clicou duas vezes no
   IAnalytic.cmd ganhava uma janela preta eterna com uma linha só de texto.
   Achado por uma usuária nova em 27/08, que teve de fechar na mão.

   No caminho em que ESTA janela subiu o painel, o pendurado é de propósito —
   é ela que segura tudo, e a tela diz "feche esta janela para desligar". */
function subirVigia(solto) {
  try {
    var v = childProcess.spawn(process.execPath, [path.join(RAIZ, "scripts", "vigia.js")], {
      cwd: RAIZ, stdio: "ignore", detached: !!solto
    });
    v.on("error", function () { log("  (o vigia não subiu: os botões de tarefa não vão executar)"); });
    if (solto && v.unref) v.unref();
    return v;
  } catch (e) {
    log("  (o vigia não subiu: " + (e && e.message) + ")");
    return null;
  }
}

function subirEAbrir() {
  log("");
  log("  Subindo o painel…");

  var servidor = childProcess.spawn(process.execPath, [path.join(RAIZ, "server.js")], {
    cwd: RAIZ,
    stdio: "inherit",
    env: process.env
  });

  servidor.on("error", function (e) {
    log("  Não consegui subir o painel: " + e.message);
    process.exitCode = 1;
  });

  var vigia = subirVigia();

  servidor.on("exit", function (codigo) {
    if (vigia) { try { vigia.kill(); } catch (e) {} }
    if (codigo) log("  O painel encerrou com erro (código " + codigo + ").");
    process.exit(codigo || 0);
  });

  /* 30 tentativas de 400 ms = 12 s. Uma máquina lenta com antivírus no meio
     leva alguns segundos; passar disso é problema de verdade, e aí o endereço
     na tela é mais útil do que continuar esperando. */
  esperarSubir(30, function (ok) {
    log("");
    if (ok) {
      log("  Painel no ar: " + ENDERECO);
      abrirNavegador(ENDERECO);
    } else {
      log("  O painel demorou a responder. Tente abrir na mão: " + ENDERECO);
    }
    log("  Feche esta janela para desligar.");
    log("");
  });

  function desligar() { try { servidor.kill(); } catch (e) {} }
  process.on("SIGINT", function () { desligar(); process.exit(0); });
  process.on("SIGTERM", function () { desligar(); process.exit(0); });
}

/* Clicou duas vezes no atalho? Então já existe um painel no ar, e subir outro
   na mesma porta só produziria EADDRINUSE numa janela que ninguém vai ler. */
responde(function (quem) {
  if (quem === "nosso") {
    log("");
    log("  O painel já estava no ar: " + ENDERECO);
    /* de pé não quer dizer completo: um painel aberto antes desta versão não
       tem vigia nenhum atrás dele */
    subirVigia(true);   /* solto: esta janela não tem por que ficar aberta */
    abrirNavegador(ENDERECO);
    log("");
    return;
  }

  /* A PORTA É DE OUTRO PAINEL IANALYTIC, DE OUTRA PASTA.
     Reconhecer que é um painel nosso não basta: quem instalou numa pasta nova
     seria mandado para a instalação do vizinho, com os dados do vizinho, sem
     nada na tela dizendo isso. Aconteceu com um usuário novo em 27/08 — ele
     leu "o painel já estava no ar", abriu, e era outro programa.

     Aqui a saída é concreta e cabe numa linha: subir na porta ao lado. */
  if (quem === "outra-pasta") {
    log("");
    log("  A porta " + PORTA + " já tem um painel IAnalytic — mas de OUTRA pasta.");
    log("  Abrir aquele endereço mostraria os dados da outra instalação.");
    log("");
    log("  Suba este numa porta livre:");
    log("      PORTA=" + (Number(PORTA) + 1) + " node abrir-painel.js");
    log("");
    process.exitCode = 1;
    return;
  }

  /* A PORTA É DE OUTRO PROGRAMA.
     Subir por cima não adianta (no Windows os dois binds convivem e o
     `localhost` vai para o wildcard, que é o outro), e seguir calado é o que
     produziu a tela 404 que parecia o painel quebrado. Então: diz o que houve,
     diz o que fazer, e não abre navegador nenhum — mandar a pessoa para a
     página errada é pior que não abrir. */
  if (quem === "alheio") {
    log("");
    log("  A porta " + PORTA + " está ocupada por outro programa.");
    log("  Quem responde ali não é o painel — ele não subiu.");
    log("");
    log("  Feche o outro programa e rode de novo, ou escolha outra porta:");
    log("      PORTA=8778 node abrir-painel.js");
    log("");
    process.exitCode = 1;
    return;
  }
  if (preparar()) subirEAbrir();
});
