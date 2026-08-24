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
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var PORTA = Number(process.env.PORTA_TESTE_TELA) || 8898;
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
var m = /function comandoDaBusca\(prog\)\s*\{([\s\S]*?)\n      \}/.exec(appSrc);

if (!m) {
  console.log("  ERRO não achei a função comandoDaBusca no app.js");
  erros++; casos++;
} else {
  var comandoDaBusca = new Function("prog", m[1]);
  conferir("pedido por palavra → buscar.js",
    comandoDaBusca({ modo: "palavra" }), "node scripts/buscar.js");
  conferir("pedido por foto → modo-foto.js",
    comandoDaBusca({ modo: "foto" }), "node scripts/modo-foto.js");
  /* Sem modo (servidor antigo, resposta truncada): cai no caminho da palavra,
     que é o que monta a fila. Nunca na esteira. */
  conferir("sem modo → buscar.js, nunca a esteira",
    comandoDaBusca({}), "node scripts/buscar.js");
}

/* Nenhum comando OFERECIDO à pessoa pode ser a esteira. Os comandos da tela
   saem em <code class="conex__cmd">. */
var oferecidos = (appSrc.match(/conex__cmd[^]{0,160}/g) || [])
  .filter(function (t) { return /scripts\/esteira\.js/.test(t); });
conferir("nenhum comando da tela chama a esteira", oferecidos.length, 0);

/* ------------------------------------------------- o servidor diz o modo */

function pedirProgresso() {
  return new Promise(function (resolve) {
    http.get("http://127.0.0.1:" + PORTA + "/api/progresso", function (res) {
      var b = "";
      res.on("data", function (d) { b += d; });
      res.on("end", function () {
        try { resolve(JSON.parse(b)); } catch (e) { resolve({ erroDeLeitura: b.slice(0, 120) }); }
      });
    }).on("error", function (e) { resolve({ erroDeRede: String(e.message) }); });
  });
}

var env = Object.assign({}, process.env, {
  PORTA: String(PORTA),
  JOOM_PEDIDOS_DIR: path.join(tmp, "pedidos")
});

/* O pedido de mentira nasce pelo nucleo/pedido.js, não escrito à mão: o formato
   do pedido.json é dele, e duas cópias divergem no primeiro campo novo.

   A env vem ANTES do require, e não é estilo: o pedido.js resolve a PASTA na
   carga do módulo (linha 28). Setar depois deixaria o teste gravando em
   dados/pedidos/ — o pedido de verdade de quem está rodando. */
process.env.JOOM_PEDIDOS_DIR = path.join(tmp, "pedidos");
var Pedido = require("../nucleo/pedido.js");

var servidor = childProcess.spawn(process.execPath, [path.join(RAIZ, "server.js")], {
  cwd: RAIZ, env: env, stdio: "ignore"
});

function esperarSubir(tentativas) {
  return new Promise(function (resolve) {
    function tentar(n) {
      if (n <= 0) return resolve(false);
      var s = require("net").connect(PORTA, "127.0.0.1");
      s.on("connect", function () { s.destroy(); resolve(true); });
      s.on("error", function () { setTimeout(function () { tentar(n - 1); }, 120); });
    }
    tentar(tentativas);
  });
}

(async function () {
  var subiu = await esperarSubir(40);
  if (!subiu) {
    console.log("  ERRO o servidor de teste não subiu na porta " + PORTA);
    erros++; casos++;
  } else {
    Pedido.criar({ palavraChave: "tesoura de poda", fotos: [] });
    var p1 = await pedirProgresso();
    conferir("pedido com palavra → modo \"palavra\"", p1.modo, "palavra");

    Pedido.criar({ palavraChave: "", fotos: [{ dados: "data:image/png;base64,iVBORw0KGgo=", nome: "x.png" }] });
    var p2 = await pedirProgresso();
    conferir("pedido só com foto → modo \"foto\"", p2.modo, "foto");

    Pedido.criar({ palavraChave: "berloque", fotos: [{ dados: "data:image/png;base64,iVBORw0KGgo=", nome: "x.png" }] });
    var p3 = await pedirProgresso();
    /* Palavra ganha da foto: com termo, quem monta a fila é o buscar.js. */
    conferir("palavra + foto → modo \"palavra\"", p3.modo, "palavra");
  }

  try { servidor.kill(); } catch (e) {}
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}

  console.log("");
  console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
    : "OK: " + casos + " caso(s) — a tela manda buscar, não remoer a fila anterior.");
  process.exit(erros ? 1 : 0);
})();
