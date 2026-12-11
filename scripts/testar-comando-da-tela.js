/* ============================================================
   testar-comando-da-tela.js — TRAVA: o painel manda o comando CERTO

       node scripts/testar-comando-da-tela.js

   POR QUE ESTA TRAVA EXISTE
   Quando o pedido é registrado e a busca não começa, o painel mostra um comando
   para a pessoa rodar. Até 20/08/2026 esse comando era `node scripts/esteira.js`
   — em qualquer caso.

   A esteira NÃO busca. Ela roda sobre a fila que já está em `dados/fila/`. Para
   um pedido novo feito na tela, seguir o aviso ao pé da letra reprocessa a fila
   da busca ANTERIOR e publica os produtos dela sob a palavra nova, com a barra
   andando bonitinho e nenhum erro aparecendo.

   É o acidente de 11/08/2026 — um pedido de "berloque de avião" publicando 24
   produtos de "semi joias" — ensinado pelo próprio produto. E é o mesmo defeito
   que o `busca-lote.js` tinha (ver `testar-lote.js`): dois lugares diferentes
   chamando a esteira como se ela fosse a busca.

   O QUE ELA CONFERE
   Que o servidor diz de que TIPO é o pedido (palavra ou foto), e que a tela usa
   isso para oferecer `buscar.js` ou `modo-foto.js` — nunca a esteira.

   Nada aqui encosta no pedido real: os pedidos de mentira vão para uma pasta
   descartável via JOOM_PEDIDOS_DIR, que o `nucleo/pedido.js` e o `server.js`
   respeitam (o servidor passou a respeitar nesta mesma data — antes o teste
   gravava de mentira e o servidor lia de verdade).
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var http = require("http");
var ServidorDeTeste = require("./servidor-de-teste.js");

var RAIZ = path.join(__dirname, "..");
/* Até 01/10/2026 era `|| 8898`. Com outro server.js na porta, as perguntas
   iam para ele, que lia a pasta de pedidos DELE: 3 de 57 casos reprovavam
   ("modo" undefined) sem defeito nenhum no produto. Agora a porta vem do
   próprio servidor de teste, depois de ele provar que é o desta trava (ver
   servidor-de-teste.js). PORTA_TESTE_TELA ainda fixa a porta. */
var PORTA = 0;
var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-tela-"));

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* ---------------------------------------------------------- a tela em si */

/* O comando que a pessoa vê sai de `comandoDaBusca`. Ler a função e exercê-la
   é melhor que procurar texto: se alguém trocar a lógica por outra que devolva
   a esteira, o texto do arquivo continuaria "certo" e o usuário, errado. */
var appSrc = fs.readFileSync(path.join(RAIZ, "app.js"), "utf8");
/* ONDE a função mora é parte do que esta trava cobra.
   Em 26/08/2026 ela nasceu aninhada dentro do `if` de "a busca começou e parou
   no primeiro passo" — um caminho que NÃO roda quando o botão aparece. A função
   existia, devolvia o id certo, e mesmo assim o clique morria com
   "idDaBusca is not defined": a tela voltava a não produzir nada, que é o
   defeito que a regra 8 existe para matar.

   E esta trava passou verde naquele dia. Ela lia o corpo por regex e o rodava
   numa Function nova — nunca no lugar onde ele vive. Por isso agora o regex
   exige os 4 espaços do corpo de pintarAlertaAndamento: dentro de um bloco a
   indentação é 6, e aí ele não casa. */
var m = /\n    function idDaBusca\(prog\)\s*\{([\s\S]*?)\n    \}/.exec(appSrc);

conferir("idDaBusca mora no corpo da função, não dentro de um if",
  /\n    function idDaBusca\(prog\)/.test(appSrc), true);
conferir("e existe uma só — cópia aninhada é a que quebra o clique",
  (appSrc.match(/function idDaBusca\(/g) || []).length, 1);

if (!m) {
  console.log("  ERRO não achei idDaBusca no corpo de pintarAlertaAndamento");
  erros++; casos++;
} else {
  var idDaBusca = new Function("prog", m[1]);
  conferir("pedido por palavra → id \"buscar\"", idDaBusca({ modo: "palavra" }), "buscar");
  conferir("pedido por foto → id \"buscar-foto\"", idDaBusca({ modo: "foto" }), "buscar-foto");
  /* Sem modo (servidor antigo, resposta truncada): cai no caminho da palavra,
     que é o que monta a fila. Nunca na esteira. */
  conferir("sem modo → id \"buscar\", nunca a esteira", idDaBusca({}), "buscar");

  /* Desde 26/08/2026 a tela manda um ID, não um comando — então conferir o id
     não basta: a trava tem de seguir até o script que aquele id dispara. Um id
     com o nome certo apontando para a esteira seria o acidente de 11/08 com
     outra roupa, e desta vez sem nem um comando na tela para alguém ler. */
  var Tarefas = require(path.join(RAIZ, "nucleo", "tarefas.js"));
  conferir("a lista fechada conhece \"buscar\"", Tarefas.existe("buscar"), true);
  conferir("a lista fechada conhece \"buscar-foto\"", Tarefas.existe("buscar-foto"), true);
  conferir("o id \"buscar\" roda o buscar.js",
    path.basename((Tarefas.comandoDe("buscar") || [""])[0]), "buscar.js");
  conferir("o id \"buscar-foto\" roda o modo-foto.js",
    path.basename((Tarefas.comandoDe("buscar-foto") || [""])[0]), "modo-foto.js");
  conferir("nenhum id da busca dispara a esteira",
    ["buscar", "buscar-foto"].filter(function (id) {
      return /esteira\.js/.test((Tarefas.comandoDe(id) || []).join(" "));
    }).length, 0);

  /* Uma busca por vez vale para a tela também: sem isto o botão novo é a porta
     de entrada da segunda esteira, que é justamente o que o nucleo/trava.js
     passou a existir para impedir. */
  conferir("\"buscar\" pede a trava da esteira", Tarefas.usaAEsteira("buscar"), true);
  conferir("\"buscar-foto\" pede a trava da esteira", Tarefas.usaAEsteira("buscar-foto"), true);
}

/* REGRA 8: o aviso "a busca não começou" virou botão. Se alguém devolver o
   comando para copiar ali, esta trava acusa antes de o painel voltar a não
   produzir nada para quem não abre terminal. */
conferir("o aviso da busca não oferece comando para copiar",
  /conex__cmd[^]{0,80}scripts\/(buscar|modo-foto)\.js/.test(appSrc), false);
conferir("o aviso da busca tem botão que executa",
  /id="busca-ir"/.test(appSrc), true);

/* Nenhum comando OFERECIDO à pessoa pode ser a esteira. Os comandos da tela
   saem em <code class="conex__cmd">. */
var oferecidos = (appSrc.match(/conex__cmd[^]{0,160}/g) || [])
  .filter(function (t) { return /scripts\/esteira\.js/.test(t); });
conferir("nenhum comando da tela chama a esteira", oferecidos.length, 0);

/* ══════════ AS CONEXÕES TAMBÉM SÃO BOTÃO (27/08/2026) ══════════

   A aba Conexões e o portão de pré-voo eram os dois últimos lugares do painel
   que mandavam copiar `node scripts/…`, e eram os primeiros que alguém
   recém-instalado via: para entrar na JoomPro era preciso descobrir o que é um
   terminal antes de fazer a primeira busca.

   O que esta parte cobra é a fronteira entre os dois casos, porque ela é fácil
   de perder de vista: enquanto EXISTIR uma tarefa capaz de resolver, o
   servidor não pode oferecer o texto ao lado. Se oferecer, alguém copia — e a
   tela volta a ser a metade do produto que a regra 8 veio consertar. */
var TarefasCx = require(path.join(RAIZ, "nucleo", "tarefas.js"));

conferir("a lista fechada conhece o login da JoomPro",
  TarefasCx.existe("conectar-joompro"), true);
conferir("e ele abre o navegador (--login), não a extração silenciosa",
  (TarefasCx.comandoDe("conectar-joompro") || []).slice(1), ["--login"]);
conferir("a lista fechada conhece a renovação da sessão da JoomPro",
  TarefasCx.existe("renovar-joompro"), true);
conferir("e ela roda SEM --login — é reler o perfil, não logar de novo",
  (TarefasCx.comandoDe("renovar-joompro") || []).slice(1), []);
conferir("a lista fechada conhece o login da Joom Pulse",
  TarefasCx.existe("conectar-joompulse"), true);

/* O login removido não pode reaparecer no catálogo. */
conferir("o login ML removido continua fora da lista",
  TarefasCx.existe("conectar-ml"), false);

/* O servidor não oferece como TEXTO um comando que a lista fechada sabe
   executar. Lê só literais de string: um script citado num comentário é
   explicação, não oferta. */
var servidorSrc = fs.readFileSync(path.join(RAIZ, "server.js"), "utf8");
var scriptsComTarefa = TarefasCx.catalogo().map(function (t) {
  return path.basename((TarefasCx.comandoDe(t.id) || [""])[0]);
});
var literais = servidorSrc.match(/"(?:[^"\\]|\\.)*"/g) || [];
var ofertaProibida = literais.filter(function (lit) {
  return scriptsComTarefa.some(function (s) { return lit.indexOf("scripts/" + s) >= 0; });
});
conferir("o servidor não manda copiar um comando que ele sabe executar",
  ofertaProibida, []);

/* E a tela desenha o botão. Os dois lugares, com pares de id separados: o
   recado do clique feito no portão não pode ir parar no elemento de mesmo nome
   da aba escondida. */
conferir("a aba Conexões tem botão de tarefa", /class="btn btn--go conex__ir"/.test(appSrc), true);
conferir("e um lugar para o recado, por conexão", /id="conex-estado-'/.test(appSrc), true);
conferir("o portão de pré-voo tem botão de tarefa", /class="btn btn--go prevoo__ir"/.test(appSrc), true);
conferir("e o recado dele é de outro id", /id="prevoo-estado-'/.test(appSrc), true);

/* A CAIXA DE COPIAR SÓ EXISTE COMO ALTERNATIVA DO BOTÃO.

   Duas conferências, e a segunda existe porque a primeira sozinha passou
   verde sobre o defeito: com um `<code class="conex__cmd">` acrescentado ANTES
   do ternário, o ramo do `:` continuava lá embaixo, intacto, e o teste dizia
   "é a alternativa" enquanto o cartão exibia botão e caixa de copiar lado a
   lado — que é exatamente o meio-termo que a regra 8 proíbe.

   Por isso a contagem: em cada uma das duas funções, a caixa aparece UMA vez.
   Duas significam que alguém pôs de volta a que a tarefa substituiu.

   O corpo de cada função é recortado do arquivo antes de medir. Contar no
   arquivo inteiro somaria caixas de outros contextos. Instalação incompleta
   usa orientação própria para reiniciar, sem caixa de comando na tela. */
function corpoDaFuncao(nome) {
  var i = appSrc.indexOf("\n  function " + nome + "(");
  if (i < 0) return "";
  var j = appSrc.indexOf("\n  function ", i + 12);
  return appSrc.slice(i, j < 0 ? appSrc.length : j);
}

var corpoConexoes = corpoDaFuncao("pintarConexoes");
var corpoPrevoo = corpoDaFuncao("pintarPrevoo");

conferir("achei as duas funções que pintam as conexões",
  !!(corpoConexoes && corpoPrevoo), true);
conferir("na aba, a caixa de copiar aparece uma vez só",
  (corpoConexoes.match(/conex__cmd/g) || []).length, 1);
conferir("e ela é a alternativa do botão, não uma companhia dele",
  /:\s*cmdDoCartao\(c\)\s*\?\s*'<code class="conex__cmd">'/.test(corpoConexoes), true);
conferir("no portão, a caixa de copiar aparece uma vez só",
  (corpoPrevoo.match(/conex__cmd/g) || []).length, 1);
conferir("e ela também é a alternativa do botão",
  /:\s*c\.comando\s*\?\s*'<code class="conex__cmd">'/.test(corpoPrevoo), true);

/* O que sobra como comando não pode parecer defeito. Sem esta linha o cartão
   do Mercado Livre vira o cartão esquecido, e a próxima mão "conserta" pondo
   ali um botão que ficaria rodando para sempre. */
conferir("o comando que sobra vem com o motivo de não ser botão",
  /conex__manual/.test(appSrc), true);

/* O preço dito ANTES do clique — regra 8. Vem do `precisa` da lista fechada,
   não de um texto reescrito aqui. */
conferir("o botão da conexão mostra o que a tarefa vai fazer",
  /conex__aviso[\s\S]{0,120}info\.precisa/.test(appSrc), true);

/* A tela da conexão mora no CORPO da função, ao lado de telaDaBusca. Dentro de
   um `if` ela só existiria quando aquele bloco rodasse — o defeito exato que
   quebrou o primeiro botão da busca em 26/08. */
conferir("telaDaConexao mora no corpo, não dentro de um if",
  /\n  function telaDaConexao\(/.test(appSrc), true);
conferir("e existe uma só",
  (appSrc.match(/function telaDaConexao\(/g) || []).length, 1);

/* ------------------------------------------------- o servidor diz o modo */

function pedirJson(rota) {
  return new Promise(function (resolve) {
    http.get("http://127.0.0.1:" + PORTA + rota, function (res) {
      var b = "";
      res.on("data", function (d) { b += d; });
      res.on("end", function () {
        try { resolve(JSON.parse(b)); } catch (e) { resolve({ erroDeLeitura: b.slice(0, 120) }); }
      });
    }).on("error", function (e) { resolve({ erroDeRede: String(e.message) }); });
  });
}

function pedirProgresso() { return pedirJson("/api/progresso"); }

/* O pedido de mentira nasce pelo nucleo/pedido.js, não escrito à mão: o formato
   do pedido.json é dele, e duas cópias divergem no primeiro campo novo.

   A env vem ANTES do require, e não é estilo: o pedido.js resolve a PASTA na
   carga do módulo (linha 28). Setar depois deixaria o teste gravando em
   dados/pedidos/ — o pedido de verdade de quem está rodando. */
process.env.JOOM_PEDIDOS_DIR = path.join(tmp, "pedidos");
var Pedido = require("../nucleo/pedido.js");

var servidor = null;

(async function () {
  var falhaAoSubir = null;
  try {
    servidor = await ServidorDeTeste.subir({
      portaFixa: Number(process.env.PORTA_TESTE_TELA) || 0,
      env: { JOOM_PEDIDOS_DIR: path.join(tmp, "pedidos") }
    });
    PORTA = servidor.porta;
  } catch (e) { falhaAoSubir = e; }

  if (falhaAoSubir) {
    console.log("  ERRO o servidor de teste não subiu: " + falhaAoSubir.message);
    erros++; casos++;
  } else {
    console.log("  --   servidor de teste: pid " + servidor.pid + " na porta " + PORTA +
      ", e quem responde ali é ele (X-IAnalytic-Pid)");
    Pedido.criar({ palavraChave: "tesoura de poda", fotos: [] });
    var p1 = await pedirProgresso();
    conferir("pedido com palavra → modo \"palavra\"", p1.modo, "palavra");

    Pedido.criar({ palavraChave: "", fotos: [{ dados: "data:image/png;base64,iVBORw0KGgo=", nome: "x.png" }] });
    var p2 = await pedirProgresso();
    conferir("pedido só com foto → modo \"foto\"", p2.modo, "foto");

    /* LUC-457: com os pedidos em OUTRO DISCO o registro guarda a pasta
       absoluta, e o servidor juntava com a raiz — o pedido.json não era achado
       e uma busca só com foto aparecia como "palavra". A pasta absoluta é
       gravada aqui do jeito que o criar() a grava entre discos, para o caso
       valer também com um disco só. */
    var ultimoArq = path.join(tmp, "pedidos", "ULTIMO.json");
    var registroFoto = JSON.parse(fs.readFileSync(ultimoArq, "utf8"));
    registroFoto.pasta = path.resolve(path.join(tmp, "pedidos", registroFoto.id)).replace(/\\/g, "/");
    fs.writeFileSync(ultimoArq, JSON.stringify(registroFoto), "utf8");
    var p2b = await pedirProgresso();
    conferir("pedido só com foto, pasta em outro disco → modo \"foto\"", p2b.modo, "foto");

    Pedido.criar({ palavraChave: "berloque", fotos: [{ dados: "data:image/png;base64,iVBORw0KGgo=", nome: "x.png" }] });
    var p3 = await pedirProgresso();
    /* Palavra ganha da foto: com termo, quem monta a fila é o buscar.js. */
    conferir("palavra + foto → modo \"palavra\"", p3.modo, "palavra");

    /* ─── O QUE O SERVIDOR DE VERDADE OFERECE NAS CONEXÕES ───

       A conferência do código, acima, pega quem escrever a oferta errada. Esta
       pega quem a montar de outro jeito — concatenando, vindo de um objeto, o
       que for. Ela vale em qualquer máquina porque não depende do estado das
       conexões: seja qual for o cartão que estiver caído, a regra é a mesma.

       Na CI ela cai no caso mais interessante sem precisar de arranjo: lá não
       existe scripts/sessao.json, então o cartão da JoomPro chega no estado em
       que a caixa de copiar vivia. */
    var cx = await pedirJson("/api/conexoes");
    var cartoes = [];
    ["joomPulse", "joomPro"].forEach(function (k) {
      var c = cx[k] || {};
      cartoes.push({ nome: k, dados: c });
      if (c.foto) cartoes.push({ nome: k + ".foto", dados: c.foto });
    });

    conferir("as conexões Joom respondem", cartoes.length >= 2, true);

    cartoes.forEach(function (cart) {
      var c = cart.dados;
      /* 1. os dois campos nunca vêm juntos: com tarefa, não há o que copiar */
      conferir(cart.nome + ": tarefa e comando não coexistem",
        !!(c.tarefa && c.comando), false);
      /* 2. a tarefa oferecida tem de existir na lista fechada — id inventado
            desenharia um botão que morre em "tarefa desconhecida" */
      if (c.tarefa) {
        conferir(cart.nome + ": a tarefa \"" + c.tarefa + "\" está na lista fechada",
          TarefasCx.existe(c.tarefa), true);
      }
      /* 3. o comando que sobra não pode ser um que a lista sabe executar */
      if (c.comando) {
        conferir(cart.nome + ": o comando oferecido não tem tarefa que o faça",
          scriptsComTarefa.filter(function (s) { return c.comando.indexOf(s) >= 0; }), []);
      }
      /* 4. caído e mudo é o pior dos três: aponta o problema e não diz nada */
      if (c.ligado === false) {
        conferir(cart.nome + ": caído, oferece botão ou comando",
          !!(c.tarefa || c.comando), true);
      }
      /* 5. o comando que sobra tem de dizer POR QUE não é botão. Sem isso ele
            parece o cartão que ninguém terminou, e a próxima mão o "conserta"
            com um botão que trava esperando teclado. */
      if (c.comando) {
        conferir(cart.nome + ": o comando vem com o motivo de não ser botão",
          !!(c.porqueNaoBotao && c.porqueNaoBotao.length > 20), true);
      }
    });

    /* E o caso que originou tudo, quando a máquina estiver nele: sem sessão da
       JoomPro, o conserto é um BOTÃO.

       Menos numa cópia sem `npm install`, e essa ressalva não é conveniência do
       teste: o botão chamaria um script que estoura no primeiro require;
       a tela orienta concluir a instalação pelo atalho. Foi o que aconteceu
       em 27/08, num worktree sem dependências — o cartão exibiu um
       MODULE_NOT_FOUND com pilha do Node. */
    var temDeps = fs.existsSync(path.join(RAIZ, "node_modules"));
    if ((cx.joomPro || {}).ligado === false && temDeps) {
      conferir("sem sessão da JoomPro, o conserto é botão",
        cx.joomPro.tarefa, "conectar-joompro");
      conferir("e não sobra comando para copiar", cx.joomPro.comando, null);
    } else if ((cx.joomPro || {}).ligado === false) {
      conferir("sem node_modules, nenhuma conexão oferece botão",
        cx.joomPro.tarefa, null);
      conferir("e o que ela manda fazer é instalar", cx.joomPro.comando, "npm install");
    } else {
      console.log("  --   (esta máquina tem sessão da JoomPro; o caso do login roda em quem não tem)");
    }

    /* o pedido de mentira mora na MINHA pasta; se outro processo tivesse pegado
       a porta no meio, as respostas acima seriam do estado dele */
    conferir("o servidor medido do começo ao fim foi o que esta trava subiu",
      await servidor.aindaEhOMeu(), true);
  }


  /* ── A TELA NÃO PODE PARAR A TELA ──

     `alert()`, `confirm()` e `prompt()` congelam a página inteira até alguém
     clicar em OK: nenhum outro botão responde, nenhum polling anda, nenhuma
     tarefa em curso mostra progresso. O painel avisa em linha, pelo `aviso()`,
     em todo lugar — menos num, que era o campo de foto.

     Quem testou fora do caminho feliz em 27/08/2026 mandou um .txt onde se
     pede imagem e registrou TRÊS congelamentos em três tentativas, sem
     mensagem nenhuma. A caixa nativa não aparecia para ele; a página só
     morria. Um aviso que só funciona se você conseguir vê-lo não é um aviso.

     A trava é sobre a CLASSE, não sobre aquele caso: qualquer alert novo em
     app.js volta a poder travar a aba de quem usa. */
  (function () {
    /* Tira os comentários do arquivo INTEIRO antes de olhar. Linha a linha não
       serve: o corpo de um bloco de comentário tem linhas que não começam com
       asterisco, e foi justamente o comentário que EXPLICA este conserto que
       fez a primeira versão desta trava reprovar a si mesma. */
    var semComentarios = appSrc
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
    var vivos = semComentarios.split("\n").filter(function (linha) {
      return /(^|[^.\w])(window\.)?(alert|confirm|prompt)\s*\(/.test(linha);
    });
    conferir("nenhum alert/confirm/prompt vivo no painel",
      vivos.length === 0 ? "nenhum" : vivos.join(" | "), "nenhum");
  })();

  /* ── REGRA 8, COBRADA NO ARQUIVO INTEIRO ──

     "Na tela, tarefa é botão." O painel já não manda copiar comando em lugar
     nenhum — mas essa afirmação precisou ser refeita quatro vezes em 2026,
     porque cada conserto matava UM lugar e o seguinte nascia noutro: o portão
     de pré-voo, a aba Conexões, a aba Regras da busca e a tela de conferência.
     Dois testadores encontraram os dois últimos no mesmo dia, e um deles
     resumiu por que isso não é detalhe: "para mim, que não programo, é a mesma
     coisa que nenhuma mensagem".

     A trava é sobre a CLASSE: nenhuma string com `node scripts/…` viva em
     app.js. Comentários que explicam consertos antigos não contam — é
     justamente onde as frases mortas devem ficar, e por isso a limpeza roda
     sobre o arquivo inteiro antes de olhar. */
  (function () {
    var limpo = appSrc
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
    var vivos = limpo.split("\n").filter(function (linha) {
      return /["'`][^"'`]*node\s+scripts\//.test(linha);
    });
    conferir("o painel não manda copiar comando nenhum",
      vivos.length === 0 ? "nenhum" : vivos.map(function (l) { return l.trim(); }).join(" | "),
      "nenhum");
  })();

  /* ── O PROGRAMA PODE MORRER SEM QUE A TELA MUDE ──

     O painel é uma página só: quando o servidor cai, tudo que já está
     desenhado continua ali — a tabela inteira, as margens, os botões com cara
     de clicáveis. Uma vendedora passou parte de um teste em 27/08/2026
     decidindo em cima de números de um programa que já tinha morrido; o único
     sinal era uma linha cinza, em inglês, no rodapé: "Failed to fetch".

     São TRÊS peças, e a trava cobra as três porque nenhuma sozinha resolve:
     a faixa (onde o aviso aparece), o contador (que exige duas falhas
     seguidas, para soluço de rede não virar alarme) e o envelope do fetch —
     esta última é a que importa mais, porque é ela que faz o aviso valer para
     TODAS as chamadas, inclusive as que ainda não existem. Marcar contato em
     cada ponto de chamada seria trinta chances de esquecer, e a esquecida
     seria justamente a que mantém a faixa apagada com o programa morto. */
  (function () {
    var htmlPainel = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
    conferir("existe a faixa de sem contato no HTML",
      /id="semcontato"/.test(htmlPainel), true);
    conferir("e ela é anunciada como alerta",
      /id="semcontato"[^>]*role="alert"|role="alert"[^>]*id="semcontato"/.test(htmlPainel), true);
    conferir("o painel envolve o fetch para saber se ainda há contato",
      /window\.fetch\s*=\s*function/.test(appSrc), true);
    conferir("e o contato só vira alarme depois de mais de uma falha",
      /SEM_CONTATO_APOS\s*=\s*([2-9]|\d\d)/.test(appSrc), true);
    conferir("a faixa fala português, não Failed to fetch",
      /perdeu contato com o programa/.test(appSrc), true);
  })();

  /* ── O NOME DO ARQUIVO NÃO PROVA QUE É IMAGEM ──

     `file.type` sai da extensão no Windows: um .txt renomeado para .jpg chega
     como "image/jpeg" e passava. Entrava na fila ao lado da foto boa, com a
     miniatura quebrada como única pista, e a busca saía atrás de um produto a
     partir de um arquivo de texto. Quem decide é o decodificador do navegador,
     e é por isso que o painel tenta ABRIR o arquivo antes de aceitar. */
  conferir("o campo de foto tenta abrir o arquivo antes de aceitar",
    /function ehImagemDeVerdade/.test(appSrc) &&
    /naturalWidth/.test(appSrc) &&
    /img\.onerror/.test(appSrc), true);

  if (servidor) servidor.encerrar();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}

  console.log("");
  console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
    : "OK: " + casos + " caso(s) — a tela manda buscar, não remoer a fila anterior.");
  process.exit(erros ? 1 : 0);
})();
