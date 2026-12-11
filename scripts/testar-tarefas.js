/* ============================================================
   testar-tarefas.js — TRAVA: o botão executa, e só executa o que está na lista

   Roda na CI. Sai com código 1 em qualquer divergência.

       node scripts/testar-tarefas.js

   POR QUE ESTA TRAVA EXISTE
   A regra 8 ("na tela, tarefa é botão") criou a única superfície deste projeto
   em que um pedido HTTP provoca a execução de um processo na máquina de quem
   usa o painel. O que a torna segura é uma coisa só: **a lista é fechada**. O
   que chega pela rede é um `id` de `nucleo/tarefas.js`, nunca um comando e
   nunca um argumento.

   Isso é exatamente o tipo de proteção que se perde numa "melhoria" bem
   intencionada — alguém aceita um `comando` no corpo do POST para não ter de
   editar a lista, e a rota vira execução remota de código. Sem trava, isso
   passa em revisão como conveniência.

   Ela cobre quatro coisas, nesta ordem de importância:
     1. a rota RECUSA o que não está na lista (id desconhecido, comando cru);
     2. NENHUM comando da lista é interativo — ver o bloco 0, abaixo;
     3. o pedido é consumido ao ser executado — reiniciar o vigia não reexecuta
        a última tarefa do dia anterior;
     4. o caminho inteiro funciona: pedido → vigia → estado.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var http = require("http");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var RAIZ_TAREFAS = RAIZ;

/* A trava trabalha numa pasta descartável. Sem isso ela disputa o pedido com
   qualquer vigia de verdade que esteja no ar nesta máquina — e o vigia real
   ganha a corrida, deixando o teste reprovar por um defeito que não existe.
   Tem de vir ANTES do require: o módulo lê a variável ao carregar. */
var TMP_TAREFAS = fs.mkdtempSync(path.join(os.tmpdir(), "joom-tarefas-"));
process.env.JOOM_TAREFAS_DIR = TMP_TAREFAS;
process.env.JOOM_SEM_VIGIA = "1";

/* A trava da esteira vai junto, pelo mesmo motivo e com um a mais: para
   simular "já tem uma busca rodando" o teste PRECISA escrever um lock, e
   escrever no lock de verdade destrancaria (ou trancaria) uma busca real em
   andamento nesta máquina. Também tem de vir antes do require. */
process.env.JOOM_TRAVA_ARQ = path.join(TMP_TAREFAS, "esteira.lock");

function ocuparTrava() {
  fs.writeFileSync(process.env.JOOM_TRAVA_ARQ, JSON.stringify({
    pid: process.pid, dono: "esteira", em: Date.now()
  }), "utf8");
}
function soltarTrava() {
  try { fs.unlinkSync(process.env.JOOM_TRAVA_ARQ); } catch (e) {}
}

/* Os filhos não herdam o que este processo decidiu depois de subir. Passar as
   duas variáveis explicitamente em TODO spawn é o que faz o teste falar com a
   sua própria pasta — foi o que faltou em 26/08 e reprovou um caso bom. */
function envDoTeste(extra) {
  return Object.assign({}, process.env, {
    JOOM_TAREFAS_DIR: TMP_TAREFAS,
    JOOM_TRAVA_ARQ: process.env.JOOM_TRAVA_ARQ
  }, extra || {});
}

var Tarefas = require("../nucleo/tarefas.js");
var Links = require("../nucleo/links.js");
/* A PORTA FIXA ERA UM DEFEITO, E ELE MEDIA O ESTADO DE OUTRO PROCESSO
   Até 04/09/2026 esta linha era `|| 8899`, o MESMO número que a
   `testar-servidor.js` usa. Quando qualquer outra coisa já estava ouvindo ali,
   o `server.js` desta trava não conseguia subir e morria — e como todo pedido
   ia para a porta, quem respondia era o ESTRANHO, com a pasta de estado dele.
   A trava então media o estado de outro processo e reprovava o produto:
   `pedidoAtual()` voltava null depois de um POST 200, a busca aceita virava
   409, e a tarefa consumida aparecia como "buscar" em vez de "refinar-visao".
   Nada disso tinha a ver com a ponte que ela existe para provar.

   Quem ocupa a porta na vida real: outra suíte rodando ao mesmo tempo. O
   gancho de commit roda as 29 travas, e nesta máquina até cinco sessões
   commitam em paralelo — 29 s de suíte é tempo de sobra para se cruzarem.
   Foi assim que ela reprovou 13, 12, 11, 9 e 12 casos de 75 em commits
   seguidos e passou todas as vezes que rodou sozinha à mão.

   Agora a porta é pedida ao sistema (`listen(0)`), então não existe número
   para disputar. `PORTA_TESTE_TAREFA` continua valendo para quem quiser fixar. */
var PORTA = Number(process.env.PORTA_TESTE_TAREFA) || 0;

function pedirPortaAoSistema() {
  return new Promise(function (resolve, reject) {
    var tapa = require("net").createServer();
    tapa.on("error", reject);
    tapa.listen(0, "127.0.0.1", function () {
      var p = tapa.address().port;
      tapa.close(function () { resolve(p); });
    });
  });
}

var erros = 0;
var casos = 0;

/* Começa do zero: o que a execução anterior deixou no disco não pode decidir
   se esta passa. Foi assim que ela passou na primeira vez e reprovou na
   segunda — com o estado pendurado em "rodando", tudo vira 409. */
try { fs.unlinkSync(Tarefas.ARQUIVO_PEDIDO); } catch (e) {}
try { fs.unlinkSync(Tarefas.ARQUIVO_ESTADO); } catch (e) {}

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* ══════════ 0. NENHUM COMANDO DA LISTA PARA NUM TECLADO ══════════

   A regra 8 tem uma exceção declarada, e ela não é opinião: "tarefa que só
   termina com alguém digitando no terminal" NÃO pode virar botão. Pelo vigia,
   um script parado num `readline` fica "rodando" para sempre — o painel mostra
   a tarefa em andamento, o botão fica travado, e nada nunca acontece. É pior
   que o comando para copiar que a regra veio substituir, porque ao menos o
   comando funcionava.

   Uma tarefa que pede entrada no terminal não pode ser executada pelo vigia.

   COMO ELA MEDE: lê o script de cada tarefa e tudo que ele alcança — por
   `require` relativo e pelos scripts que ele mesmo dispara com
   `path.join(__dirname, "x.js")`. Se em algum ponto desse alcance houver
   `readline` ou leitura de `process.stdin`, a tarefa é interativa.

   E ELA SE PROVA: antes de julgar a lista, o detector é apontado para o
   fixture interativa. Se ele der "não é interativo" ali, a trava está cega e
   reprova a si mesma — sem isto, um detector quebrado passaria verde sobre uma
   lista cheia de comandos travados. */
console.log("\nnenhum comando da lista termina num teclado");

var TOCA_TECLADO = /require\(\s*["']readline["']\s*\)|readline\.createInterface|process\.stdin/;

/* Só arquivos DENTRO do projeto: `require("fs")` e afins não têm código nosso
   para ler, e seguir node_modules transformaria a trava numa varredura de
   minutos. */
function resolverLocal(base, ref) {
  if (!/^\.{1,2}[\/\\]/.test(ref) && !/\.js$/.test(ref)) return null;
  var p = /^\.{1,2}[\/\\]/.test(ref)
    ? path.resolve(path.dirname(base), ref)
    : path.resolve(path.dirname(base), ref);
  if (!/\.js$/.test(p)) p += ".js";
  if (p.indexOf(RAIZ) !== 0) return null;
  return fs.existsSync(p) ? p : null;
}

function alcancadosPor(arquivo, vistos) {
  vistos = vistos || {};
  var chave = path.resolve(arquivo);
  if (vistos[chave]) return vistos;
  if (!fs.existsSync(chave)) return vistos;
  var fonte = fs.readFileSync(chave, "utf8");
  vistos[chave] = fonte;

  var refs = [];
  /* require("./x.js") e require("../nucleo/x.js") */
  (fonte.match(/require\(\s*["'][^"']+["']\s*\)/g) || []).forEach(function (r) {
    refs.push(r.replace(/^require\(\s*["']/, "").replace(/["']\s*\)$/, ""));
  });
  /* o que o script DISPARA: path.join(__dirname, "esteira.js") e parentes.
     Sem isto o buscar.js pareceria limpo enquanto chama a esteira. */
  (fonte.match(/["'][A-Za-z0-9_.-]+\.js["']/g) || []).forEach(function (r) {
    var nome = r.slice(1, -1);
    ["scripts", "nucleo", "."].forEach(function (pasta) {
      var p = path.join(RAIZ, pasta, nome);
      if (fs.existsSync(p)) refs.push(path.relative(path.dirname(chave), p).replace(/\\/g, "/"));
    });
  });

  refs.forEach(function (ref) {
    var alvo = resolverLocal(chave, ref.charAt(0) === "." ? ref : "./" + ref);
    if (alvo) alcancadosPor(alvo, vistos);
  });
  return vistos;
}

/* devolve o arquivo culpado, ou null */
function ondeEspeaTeclado(arquivo) {
  var mapa = alcancadosPor(arquivo);
  var culpado = null;
  Object.keys(mapa).forEach(function (f) {
    if (!culpado && TOCA_TECLADO.test(mapa[f])) culpado = path.relative(RAIZ, f).replace(/\\/g, "/");
  });
  return culpado;
}

/* a prova: o detector tem de acusar o script que a regra 8 cita pelo nome */
conferir("o detector acusa a fixture que espera o teclado",
  ondeEspeaTeclado(path.join(RAIZ, "scripts", "fixtures", "interativo.js")),
  "scripts/fixtures/interativo.js");
/* e não pode acusar qualquer coisa: um regex frouxo diria "interativo" para
   tudo e a trava viraria enfeite */
conferir("e NÃO acusa o montar-data.js, que não lê teclado nenhum",
  ondeEspeaTeclado(path.join(RAIZ, "scripts", "montar-data.js")), null);

Tarefas.catalogo().forEach(function (t) {
  var alvo = (Tarefas.comandoDe(t.id) || [])[0];
  conferir("\"" + t.id + "\" não espera ninguém digitar", ondeEspeaTeclado(alvo), null);
});

/* O `precisa` não é enfeite: é o preço dito ANTES do clique, que a regra 8
   exige. Uma tarefa que entra sem ele desenha um botão mudo. */
Tarefas.catalogo().forEach(function (t) {
  conferir("\"" + t.id + "\" diz o que custa antes do clique",
    !!(t.precisa && t.precisa.length > 10), true);
});

/* ------------------------------------------------- 1. a lista é mesmo fechada */
console.log("\na lista de tarefas — fechada por construção");

conferir("uma tarefa conhecida existe", Tarefas.existe("refinar-visao"), true);
conferir("uma inventada não", Tarefas.existe("qualquer-coisa"), false);
conferir("nem uma que parece comando", Tarefas.existe("node -e process.exit(1)"), false);

/* O comando NUNCA vem de fora: quem pergunta passa um id, e o módulo devolve o
   comando fixo. Se algum dia `comandoDe` aceitar argumento de quem chama, este
   caso é o que reprova. */
var cmd = Tarefas.comandoDe("refinar-visao");
conferir("o comando sai da tabela, não de quem pergunta", Array.isArray(cmd) && cmd.length >= 1, true);
conferir("e aponta para um script do projeto", /scripts[\/\\]refinar-visao\.js$/.test(cmd[0]), true);
conferir("id desconhecido não produz comando", Tarefas.comandoDe("rm-rf"), null);

var explodiu = false;
try { Tarefas.pedir("nao-existe"); } catch (e) { explodiu = true; }
conferir("pedir o que não existe é erro, não silêncio", explodiu, true);

/* ------------------------------------------------ 2. a rota recusa o que deve */
console.log("\na rota /api/tarefa — o que ela aceita");

/* Sobe o servidor de teste na porta já escolhida. Chamado de dentro da rodada,
   porque escolher porta é assíncrono e o topo do arquivo não pode esperar. */
var servidor = null;
function subirServidor() {
  servidor = childProcess.spawn(process.execPath, [path.join(RAIZ, "server.js")], {
    cwd: RAIZ,
    // Esta prova verifica a fila HTTP, sem executar visão: usa um executável
    // conhecido como fixture de disponibilidade, inclusive no CI sem Claude.
    // A ausência real é coberta por testar-primeiro-uso.js.
    env: envDoTeste({ PORTA: String(PORTA), JOOM_HOST: "127.0.0.1", JOOM_VISAO_CMD: process.execPath }),
    stdio: "ignore"
  });
}

/* A rota virou parâmetro para a trava do veredito de identidade poder usar o
   mesmo servidor de teste que já está no ar. O padrão continua sendo a ponte
   das tarefas, que é o assunto deste arquivo. */
function pedirUmaVez(metodo, corpo, rota) {
  return new Promise(function (resolve) {
    var dados = corpo == null ? null : JSON.stringify(corpo);
    var req = http.request({
      host: "127.0.0.1", port: PORTA, path: rota || "/api/tarefa", method: metodo,
      headers: dados ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(dados) } : {},
      timeout: 4000
    }, function (res) {
      var s = "";
      res.on("data", function (d) { s += d; });
      res.on("end", function () {
        var j = null;
        try { j = JSON.parse(s); } catch (e) {}
        resolve({ status: res.statusCode, corpo: j });
      });
    });
    req.on("timeout", function () { req.destroy(); resolve({ status: 0, corpo: null }); });
    req.on("error", function () { resolve({ status: 0, corpo: null }); });
    if (dados) req.write(dados);
    req.end();
  });
}

/* Falha de CONEXÃO não é resposta — e nenhum caso deste arquivo espera
   `status: 0`, então ela nunca é o resultado que se quer medir. Sob máquina
   cheia apareceu `ECONNRESET` a 0 ms num POST (backlog do listen estourado,
   antes de qualquer byte chegar ao handler), e o caso "o vigia pegou o pedido"
   reprovou por causa disso — de novo uma reprovação que não é do produto.

   O preço, dito na cara: um POST cuja RESPOSTA se perdesse depois de ter sido
   executada seria enviado de novo. Aqui isso é aceitável porque a ponte recusa
   a segunda com 409 em vez de duplicar trabalho, e porque a retentativa só
   dispara quando não veio resposta nenhuma. */
function pedir(metodo, corpo, rota, tentativas) {
  var restam = tentativas === undefined ? 4 : tentativas;
  return pedirUmaVez(metodo, corpo, rota).then(function (r) {
    if (r.status || restam <= 0) return r;
    return esperar(200).then(function () { return pedir(metodo, corpo, rota, restam - 1); });
  });
}

function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* SUBIR NÃO BASTA: TEM DE SER O MEU
   Pedir uma porta livre ao sistema não fecha a corrida — entre o `listen(0)` de
   sondagem e o `listen` do servidor a porta volta a ficar livre, e duas rodadas
   simultâneas recebem o MESMO número. Uma sobe, a outra morre, e a que morreu
   passa a conversar com o servidor da primeira: foi assim que duas rodadas ao
   mesmo tempo deram 6 e 12 casos reprovados sem defeito nenhum no produto.

   Conferir se o processo está vivo também não basta: quem responde primeiro é o
   estranho (em menos de 10 ms), e o meu só morre uns 200 ms depois — a essa
   altura o `exitCode` ainda é null.

   O que fecha é perguntar pela IDENTIDADE: gravo uma marca na MINHA pasta de
   estado e pergunto ao servidor o que ele vê. Se ele não vê a minha marca, é
   outro processo, e aí eu troco de porta e tento de novo. */
async function subirServidorMeu(tentativas) {
  var fixa = Number(process.env.PORTA_TESTE_TAREFA) || 0;
  for (var n = 0; n < tentativas; n++) {
    PORTA = fixa || (await pedirPortaAoSistema());
    subirServidor();

    /* teto de ~30 s: só custa tempo quando o servidor está mesmo quebrado. */
    var atendeu = await esperarNoAr(200);
    if (atendeu && (await ehOMeuServidor())) return true;

    try { servidor.kill(); } catch (e) {}
    console.log("  (a porta " + PORTA + " " +
      (atendeu ? "respondeu, mas quem atendeu não é o meu servidor" : "não atendeu") +
      " — tentando outra)");
    if (fixa) return false;   /* porta fixada por quem chamou: não invento outra */
    await esperar(150);
  }
  return false;
}

/* A marca: um pedido gravado por mim, na minha pasta, que só o meu servidor lê. */
async function ehOMeuServidor() {
  try { fs.unlinkSync(Tarefas.ARQUIVO_PEDIDO); } catch (e) {}
  Tarefas.pedir("refinar-visao");
  var visto = await pedir("GET", null);
  var meu = !!(visto.corpo && visto.corpo.pedido && visto.corpo.pedido.id === "refinar-visao");
  try { fs.unlinkSync(Tarefas.ARQUIVO_PEDIDO); } catch (e) {}
  return meu;
}

/* O servidor de teste já está atendendo? PERGUNTE — não espere um tanto fixo.

   Até 04/09/2026 aqui embaixo havia `await esperar(2000)`, e era a razão de
   esta trava reprovar sozinha quando rodava pelo gancho de commit e passar
   sempre que rodava à mão. Medido nesta máquina: o `server.js` atende em
   ~150 ms com a máquina livre e em 5,4 s / 7,4 s com ela cheia (64 processos
   ocupados em 16 núcleos). Passando dos 2 s, os sete primeiros casos batiam em
   `status: 0` — e o NÚMERO de falhas variava (13, 12, 2 de 75) com o quanto da
   rodada tinha acontecido antes de o servidor subir, que é a assinatura da
   espera cega. Uma trava que reprova sozinha de vez em quando ensina o time a
   rodar de novo até passar, o que é pior do que não ter trava.

   As duas travas irmãs que também sobem `server.js` já perguntavam em vez de
   esperar — `esperarNoAr` em `testar-servidor.js` e `esperarSubir` em
   `testar-comando-da-tela.js`. Esta era a única das três com espera cega. */
function esperarNoAr(tentativas) {
  return pedirUmaVez("GET", null).then(function (r) {
    if (r.status) return true;
    if (tentativas <= 0) return false;
    return esperar(150).then(function () { return esperarNoAr(tentativas - 1); });
  });
}

(async function () {
  try {
    if (!(await subirServidorMeu(6))) {
      console.error("não consegui subir um servidor de teste que fosse MEU em 6 tentativas.");
      console.error("alguém está ocupando as portas e respondendo no lugar dele; a trava para");
      console.error("aqui em vez de medir o estado de outro processo e reprovar o produto.");
      try { if (servidor) servidor.kill(); } catch (e) {}
      process.exit(1);
    }

    var ver = await pedir("GET", null);
    conferir("GET responde o catálogo", ver.status, 200);
    conferir("e o catálogo tem a tarefa conhecida",
      !!(ver.corpo && (ver.corpo.catalogo || []).some(function (t) { return t.id === "refinar-visao"; })), true);

    var invent = await pedir("POST", { id: "tarefa-que-nao-existe" });
    conferir("POST com id inventado é recusado", invent.status, 400);

    /* O caso que a trava existe para pegar: alguém manda o COMANDO no corpo. */
    var cru = await pedir("POST", { comando: "node -e \"process.exit(7)\"" });
    conferir("POST com comando cru é recusado", cru.status, 400);

    var comAmbos = await pedir("POST", { id: "refinar-visao", comando: "rm -rf ." });
    conferir("POST com id válido MAIS comando: o comando é ignorado", comAmbos.status, 200);
    /* e o pedido gravado não carrega o comando de ninguém */
    var gravado = Tarefas.pedidoAtual();
    conferir("o pedido gravado só tem o id", gravado && gravado.comando === undefined, true);
    conferir("e é a tarefa pedida", gravado && gravado.id, "refinar-visao");

    /* ------------------------- 2b. uma busca por vez, também pelo botão */
    console.log("\numa busca por vez — a tela não vira porta da segunda esteira");

    conferir("a busca está na lista fechada",
      (ver.corpo.catalogo || []).some(function (x) { return x.id === "buscar"; }), true);

    soltarTrava();
    var livre = await pedir("POST", { id: "buscar" });
    conferir("com a trava livre, a busca é aceita", livre.status, 200);

    /* pid deste processo = dono vivo, que é como o nucleo/trava.js reconhece
       uma busca de verdade em andamento */
    ocuparTrava();
    var ocupado = await pedir("POST", { id: "buscar" });
    conferir("com uma busca em andamento, a segunda é recusada", ocupado.status, 409);
    conferir("e a recusa diz o motivo, não só que falhou",
      /busca em andamento/.test((ocupado.corpo || {}).erro || ""), true);

    /* a trava é DA ESTEIRA: o que não a usa não pode ser barrado junto.
       O exemplo era o refinar-visao — que USA o estado da esteira (escreve
       resultados/ e re-monta o data.js) e desde 02/10/2026 é barrado, junto
       com o conferir-ficha. Renovar a sessão da JoomPro só relê cookies. */
    var outra = await pedir("POST", { id: "renovar-joompro" });
    conferir("a trava da esteira não barra as outras tarefas", outra.status, 200);

    /* E o vigia confere de novo: entre o POST e a execução alguém pode ter
       começado uma busca pelo terminal, e é ele quem dispara. */
    Tarefas.pedir("buscar");
    var recusa = childProcess.spawnSync(process.execPath,
      [path.join(RAIZ, "scripts", "vigia.js"), "--uma-vez", "--simular"],
      { cwd: RAIZ, encoding: "utf8", timeout: 20000, env: envDoTeste() });
    conferir("o vigia também recusa a segunda busca",
      /recusei buscar/.test(String(recusa.stdout || "")), true);
    conferir("e o motivo fica escrito no estado, para a tela mostrar",
      /busca em andamento/.test((Tarefas.estadoAtual() || {}).mensagem || ""), true);

    soltarTrava();
    /* deixa na fila o pedido que o bloco seguinte espera encontrar */
    await pedir("POST", { id: "refinar-visao" });

    /* ------------------------------------------- 3. o pedido é consumido */
    console.log("\no vigia — executa uma vez e não repete");

    var vigia = childProcess.spawnSync(process.execPath,
      [path.join(RAIZ, "scripts", "vigia.js"), "--uma-vez", "--simular"],
      { cwd: RAIZ, encoding: "utf8", timeout: 30000, env: envDoTeste() });
    var saida = String(vigia.stdout || "") + String(vigia.stderr || "");
    conferir("o vigia pegou o pedido", /executando refinar-visao/.test(saida), true);
    conferir("e o pedido some do disco", fs.existsSync(Tarefas.ARQUIVO_PEDIDO), false);

    var estado = Tarefas.estadoAtual();
    conferir("o estado ficou escrito", !!estado, true);
    conferir("com a tarefa certa", estado && estado.id, "refinar-visao");
    conferir("e uma situação conhecida",
      ["rodando", "pronto", "erro"].indexOf(estado && estado.situacao) >= 0, true);

    /* rodar de novo sem pedido não pode executar nada */
    var vazio = childProcess.spawnSync(process.execPath,
      [path.join(RAIZ, "scripts", "vigia.js"), "--uma-vez", "--simular"],
      { cwd: RAIZ, encoding: "utf8", timeout: 20000, env: envDoTeste() });
    conferir("sem pedido, o vigia não executa nada",
      /nenhum pedido na fila/.test(String(vazio.stdout || "")), true);

    /* ── O VEREDITO DE UMA PESSOA SOBRE A IDENTIDADE ──
       A tela pedia "alguém confirmar que o fornecedor é a mesma peça", e esse
       alguém só podia ser a IA. Agora pode ser quem está olhando as duas
       fotos, e o portão de identidade aceita esse veredito igual ao do modelo.

       Os casos aqui são os que quebraram enquanto eu escrevia: o casamento
       pela URL EMBRULHADA (a do card passa pelo /r/joompro com a marca de
       parceria e nunca era igual à crua do arquivo — a recusa dizia "este
       fornecedor não está nesta busca" em cima de um que estava), e as três
       entradas que precisam ser recusadas. */
    console.log("\no veredito de uma pessoa sobre a identidade");
    var dirRes = path.join(RAIZ_TAREFAS, "dados", "resultados");
    fs.mkdirSync(dirRes, { recursive: true });
    /* O ID LEVA O PID PORQUE O ARQUIVO É REAL E COMPARTILHADO
       Este bloco grava em `dados/resultados/<id>.json` da raiz de verdade — a
       rota lê de lá, e não existe variável para desviar essa pasta. Com o nome
       fixo, duas rodadas ao mesmo tempo disputavam o MESMO arquivo: a que
       terminava primeiro apagava, e a outra morria num ENOENT em cima de um
       veredito que ela mesma tinha acabado de gravar. Duas suítes simultâneas
       são o normal desta máquina, porque o gancho roda a suíte a cada commit. */
    var idIdent = "MLBTESTE" + process.pid;
    var arqIdent = path.join(dirRes, idIdent + ".json");
    var urlCrua = "/pt-br/products/aaaabbbbccccdddd11112222";
    fs.writeFileSync(arqIdent, JSON.stringify({
      id: idIdent, nome: "produto de teste da trava",
      fotoAlvo: "https://exemplo.invalido/alvo.webp",
      candidatos: [{ indice: 0, url: urlCrua, img: "https://exemplo.invalido/f.webp" }]
    }), "utf8");

    /* A URL SAI DO nucleo/links.js, e não de um literal aqui.
       A primeira versão montava o host da JoomPro à mão, colado no caminho,
       e a trava
       de URLs reprovou este arquivo — com razão: um link de parceria escrito
       fora do núcleo é um link sem a marca, ou seja, uma venda que não
       credita ninguém. E aqui o literal seria pior ainda, porque o que se
       testa é justamente o embrulho que o núcleo produz. */
    var embrulhada = Links.joompro(urlCrua, idIdent);

    var jSim = await pedir("POST", { id: idIdent, url: embrulhada, mesma: true }, "/api/identidade");
    conferir("a URL embrulhada do card casa com a crua do arquivo", jSim.status, 200);
    var grav = JSON.parse(fs.readFileSync(arqIdent, "utf8"));
    conferir("e o veredito vai para o campo que a esteira lê",
      grav.candidatos[0].visaoMatch, true);
    conferir("com a marca de que foi uma pessoa",
      !!(grav.candidatos[0].conferencia || {}).porPessoa, true);

    await pedir("POST", { id: idIdent, url: embrulhada, mesma: false }, "/api/identidade");
    var grav2 = JSON.parse(fs.readFileSync(arqIdent, "utf8"));
    conferir("o \"não\" grava e desfaz o \"sim\"", grav2.candidatos[0].visaoMatch, false);

    conferir("id que não é anúncio é recusado",
      (await pedir("POST", { id: "../etc/passwd", url: urlCrua, mesma: true }, "/api/identidade")).status, 400);
    conferir("veredito que não é sim nem não é recusado",
      (await pedir("POST", { id: idIdent, url: urlCrua, mesma: "talvez" }, "/api/identidade")).status, 400);
    conferir("fornecedor de fora da busca é recusado",
      (await pedir("POST", { id: idIdent, url: "/pt-br/products/naoexiste", mesma: true }, "/api/identidade")).status, 400);

    try { fs.unlinkSync(arqIdent); } catch (e) {}
  } finally {
    try { servidor.kill(); } catch (e) {}
    /* o teste deixa o estado da última execução; o pedido já foi consumido */
  }

  /* ---------------------------------- 4. o que ficou pendurado destranca */
  console.log("\numa tarefa que ficou pela metade não tranca o botão");

  /* simula o processo morto no meio: estado "rodando" e ninguém executando */
  Tarefas.gravarEstado({
    id: "refinar-visao", titulo: "Conferir as fotos", situacao: "rodando",
    desde: new Date().toISOString(), mensagem: "em andamento", linhas: []
  });
  var despendurado = childProcess.spawnSync(process.execPath,
    [path.join(RAIZ, "scripts", "vigia.js"), "--uma-vez", "--simular"],
    { cwd: RAIZ, encoding: "utf8", timeout: 20000, env: envDoTeste() });
  conferir("o vigia que sobe encontra a tarefa pendurada",
    /pendurada/.test(String(despendurado.stdout || "")), true);
  conferir("e ela deixa de estar rodando",
    (Tarefas.estadoAtual() || {}).situacao !== "rodando", true);

  /* e mesmo sem vigia nenhum: uma hora depois, ninguém acredita em "rodando" */
  var horas = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  Tarefas.gravarEstado({
    id: "refinar-visao", titulo: "Conferir as fotos", situacao: "rodando",
    desde: horas, mensagem: "em andamento", linhas: []
  });
  conferir("estado rodando de três horas atrás não bloqueia mais",
    (Tarefas.estadoAtual() || {}).situacao, "erro");

  /* ------------------------- 5. o vigia bate o ponto ------------------------

     PROCESSO VIVO NÃO É LAÇO VIVO. Até 27/08/2026 o `vigia.pid` era escrito
     uma vez, na largada, com o número do processo e nada mais — e um vigia
     com o event loop travado continuava aparecendo como saudável para
     qualquer medição de fora. Quem clicava no botão via o pedido ser gravado
     e nada acontecer, sem erro: exatamente o defeito que a regra 8 existe
     para matar, reaparecendo do lado de quem executa.

     Estes casos cobram os três estados que a tela precisa distinguir, e cada
     um tem conserto diferente. */
  console.log("\no vigia bate o ponto — e vivo não é o bastante");

  var PONTO = Tarefas.ARQUIVO_PONTO;
  function escreverPonto(obj) {
    fs.mkdirSync(require("path").dirname(PONTO), { recursive: true });
    fs.writeFileSync(PONTO, JSON.stringify(obj, null, 2), "utf8");
  }

  /* (a) ninguém assumiu */
  try { fs.unlinkSync(PONTO); } catch (e) {}
  conferir("sem arquivo de ponto, não há vigia", Tarefas.saudeDoVigia().dePe, false);

  /* (b) vivo e batendo agora — este processo serve de cobaia viva */
  escreverPonto({ pid: process.pid, marca: "trava", desde: new Date().toISOString(),
    batimento: new Date().toISOString() });
  conferir("vivo e batendo é vigia de pé", Tarefas.saudeDoVigia().dePe, true);

  /* (c) VIVO E TRAVADO — o caso que motivou tudo isto. O pid é deste processo
     (portanto inegavelmente vivo), e o último ponto é de meia hora atrás. */
  escreverPonto({ pid: process.pid, marca: "trava",
    desde: new Date(Date.now() - 3600000).toISOString(),
    batimento: new Date(Date.now() - 30 * 60000).toISOString() });
  var travado = Tarefas.saudeDoVigia();
  conferir("vivo mas sem bater há muito NÃO conta como de pé", travado.dePe, false);
  conferir("e o motivo diz que o laço travou, não que o processo morreu",
    /não bate ponto|laço/i.test(travado.motivo || ""), true);

  /* (d) pid morto: o posto ficou marcado, mas ninguém está lá. Pid 999999 não
     existe em máquina nenhuma que vá rodar esta trava. */
  escreverPonto({ pid: 999999, marca: "trava", desde: new Date().toISOString(),
    batimento: new Date().toISOString() });
  var morto = Tarefas.saudeDoVigia();
  conferir("pid morto não é vigia de pé", morto.dePe, false);
  conferir("e o motivo fala de posto abandonado",
    /saiu|posto/i.test(morto.motivo || ""), true);

  /* (e) FORMATO ANTIGO: só o número, sem batimento. Um vigia de versão
     anterior no ar não pode travar a máquina para sempre — ele não bate
     ponto, então não conta como de pé, e o vigia novo assume. */
  fs.writeFileSync(PONTO, String(process.pid), "utf8");
  var antigo = Tarefas.saudeDoVigia();
  conferir("vigia de versão antiga não conta como de pé", antigo.dePe, false);
  conferir("e o motivo diz que ele não bate ponto",
    /não bate ponto/i.test(antigo.motivo || ""), true);

  try { fs.unlinkSync(PONTO); } catch (e) {}

  /* ── DOIS VIGIAS NA MESMA PASTA ──

     `jaTemDono()` pergunta UMA vez, no arranque. Depois disso nada mais
     perguntava, e dois vigias vivos na mesma pasta liam o mesmo pedido.json:
     quem chegasse primeiro executava. Sem erro em lugar nenhum — o mesmo
     botão respondia "pronto" numa vez e "tarefa desconhecida" na seguinte,
     com o servidor devolvendo 200 nas duas. Aconteceu em 27/08/2026 depois de
     eu subir um vigia novo sem que o antigo tivesse morrido.

     Esta trava exercita a PONTA da corrente, não a função: sobe um vigia de
     verdade, em laço, tira o posto dele por baixo (outra marca no ponto) e
     confere que ele deixa o pedido no disco e sai. Testar `aindaSouODono()`
     em separado diria que a peça funciona — que é o que já se sabia. */
  console.log("\ndois vigias na mesma pasta — o que perdeu o posto sai");
  await (async function () {
    try { fs.unlinkSync(Tarefas.ARQUIVO_PEDIDO); } catch (e) {}
    try { fs.unlinkSync(PONTO); } catch (e) {}

    var vig = childProcess.spawn(process.execPath,
      [path.join(RAIZ_TAREFAS, "scripts", "vigia.js"), "--simular"],
      { cwd: RAIZ_TAREFAS, env: envDoTeste(), stdio: "ignore" });

    /* QUEM SABE QUE O FILHO MORREU É O EVENTO, NÃO O `kill(pid, 0)`.
       No Linux um filho que sai e ainda não foi colhido vira zumbi, e
       `process.kill(pid, 0)` continua respondendo que ele existe. A primeira
       versão desta trava perguntava assim, dentro de um laço que BLOQUEAVA o
       event loop — então o Node nunca chegava a colher o filho e a resposta
       nunca mudava. Passava no Windows (que não tem zumbi) e reprovava no CI:
       o defeito era do teste, não do vigia. */
    var saiu = false;
    vig.on("exit", function () { saiu = true; });

    function esperar(cond, ms) {
      return new Promise(function (resolve) {
        var fim = Date.now() + ms;
        (function volta() {
          if (cond()) return resolve(true);
          if (Date.now() > fim) return resolve(false);
          setTimeout(volta, 100);
        })();
      });
    }

    var assumiu = await esperar(function () {
      var d = Tarefas.lerPonto();
      return !!(d && d.pid === vig.pid);
    }, 15000);
    conferir("o vigia que subiu assumiu o posto", assumiu, true);

    /* outro vigia assume: mesma pasta, marca diferente, processo vivo (este) */
    fs.writeFileSync(PONTO, JSON.stringify({
      pid: process.pid, marca: "outro-vigia-" + process.pid,
      desde: new Date().toISOString(), batimento: new Date().toISOString()
    }) + "\n", "utf8");

    Tarefas.pedir("refinar-visao");

    conferir("o vigia que perdeu o posto sai sozinho",
      await esperar(function () { return saiu; }, 15000), true);
    conferir("e NÃO consome o pedido do dono legítimo",
      fs.existsSync(Tarefas.ARQUIVO_PEDIDO), true);

    try { vig.kill(); } catch (e) {}
    try { fs.unlinkSync(Tarefas.ARQUIVO_PEDIDO); } catch (e) {}
    try { fs.unlinkSync(PONTO); } catch (e) {}
  })();

  /* ── REMONTAR: A ÚLTIMA RECEITA DE TERMINAL DO PAINEL ──

     A aba Regras da busca terminava mandando copiar `node scripts/montar-data.js`.
     Um usuário novo copiou, rodou, e recebeu um stack trace do Node — numa
     instalação recém-extraída não existe `dados/fila/`, e a leitura direta
     estourava com ENOENT. Duas falhas no mesmo lugar: a receita (regra 8) e
     o prato (a mensagem).

     As duas metades são conferidas aqui porque as duas voltam juntas: sem a
     tarefa na lista, o botão não tem o que pedir; sem a recusa legível, o
     botão passa a mostrar a pilha de chamadas dentro do painel. */
  conferir("a tarefa remontar existe na lista fechada", Tarefas.existe("remontar"), true);
  var remontar = Tarefas.descrever("remontar") || {};
  conferir("e ela usa a trava da esteira para não misturar buscas ao remontar",
    !!remontar.usaAEsteira, true);
  conferir("e ela remonta o painel (a tela recarrega sozinha no fim)",
    !!remontar.remontaOPainel, true);
  conferir("e o aviso do botão diz que não gasta crédito",
    /não gasta|nao gasta/i.test(remontar.precisa || ""), true);

  /* O PRATO: rodar o montar-data.js onde não há busca em disco.
     A pasta é descartável e vazia de propósito — é o estado de quem acabou
     de extrair o zip, que é justamente quem recebia a pilha de chamadas. */
  (function () {
    /* PASTA NOVA DE VERDADE, senão esta trava não testa nada.

       O montar-data.js resolve tudo por __dirname: rodar o arquivo do projeto
       com outro `cwd` continua lendo a fila DESTA máquina — que existe, e o
       script termina em 0 sem nunca visitar o galho da recusa. Foi assim que
       a primeira versão desta trava passou verde sem exercitar o defeito que
       ela existe para prender (é o padrão "trava que nunca rodou": a peça no
       banco, nunca a ponta da corrente).

       Copiar nucleo/ + config/ + os dois scripts custa milissegundos e produz
       o estado real de quem acabou de extrair o zip: árvore completa, zero
       busca em disco. */
    var vazia = fs.mkdtempSync(path.join(os.tmpdir(), "joom-remontar-"));
    fs.mkdirSync(path.join(vazia, "scripts"), { recursive: true });
    fs.cpSync(path.join(RAIZ_TAREFAS, "nucleo"), path.join(vazia, "nucleo"), { recursive: true });
    fs.cpSync(path.join(RAIZ_TAREFAS, "config"), path.join(vazia, "config"), { recursive: true });
    ["montar-data.js", "etapa.js", "kit-parser.js"].forEach(function (n) {
      fs.copyFileSync(path.join(RAIZ_TAREFAS, "scripts", n), path.join(vazia, "scripts", n));
    });

    var r = childProcess.spawnSync(process.execPath,
      [path.join(vazia, "scripts", "montar-data.js")],
      { cwd: vazia, encoding: "utf8" });
    var saida = String(r.stdout || "") + String(r.stderr || "");

    conferir("numa instalação nova, montar-data.js NÃO termina fingindo sucesso",
      r.status !== 0, true);
    conferir("montar-data.js nunca responde com pilha de chamadas do Node",
      /* indexOf em vez de regex: a marca de uma pilha do Node é literal, e
         escapar barra invertida em três camadas de aspas foi como esta trava
         nasceu quebrada na primeira tentativa. */
      saida.indexOf("at Object.<anonymous>") >= 0 ||
      saida.indexOf("node:internal/modules") >= 0 ||
      saida.indexOf("node:fs:") >= 0, false);

    conferir("e a recusa é uma frase em português, não um erro de sistema",
      /não há busca em disco/i.test(saida) &&
      /você salvou/i.test(saida), true);   /* acentuada: esta linha vai para a tela */
    conferir("e ela nomeia o arquivo que falta",
      saida.indexOf("escolhas.json") >= 0, true);
    conferir("e diz que os cortes salvos continuam valendo",
      /continuam valendo/i.test(saida), true);
    try { fs.rmSync(vazia, { recursive: true, force: true }); } catch (e) {}
  })();

  /* deixa o disco como encontrou */
  try { fs.unlinkSync(Tarefas.ARQUIVO_ESTADO); } catch (e) {}
  soltarTrava();

  if (erros) {
    console.error("\n" + erros + " de " + casos + " casos falharam.");
    console.error("A ponte painel→execução é a única superfície em que um pedido HTTP roda um processo. Ela só é segura enquanto a lista é fechada.");
    process.exit(1);
  }
  console.log("\nTUDO VERDE · " + casos + " casos · o botão executa, e só o que está na lista.");
})();
