/* ============================================================
   testar-3d-escondido.js — TRAVA: o escritório 3D não desenha escondido

       node scripts/testar-3d-escondido.js

   POR QUE ESTA TRAVA EXISTE
   Em 27/08/2026 um testador anotou: "a conferência leva ~34 s para abrir,
   toda vez, sem nada na tela". A rota da conferência responde em ~20 ms; o
   que segurava a tela era o `office3d.js`, o escritório 3D da seção
   Andamento. O laço dele desenhava a cena — sombra suave, antialias — a cada
   quadro, com a seção escondida, em qualquer aba. Com GPU isso não aparece;
   com WebGL por software (navegador de agente, VM, máquina sem aceleração)
   os quadros enfileiram e o navegador para de pintar o resto. Medido em
   01/10/2026, no mesmo clique: 3 s a 212 s com o 3D escondido, ~0,1 s sem ele.

   É um defeito que não dá sintoma na máquina de quem desenvolve — por isso a
   trava.

   COMO ELA PROVA, SEM NAVEGADOR
   Roda o `office3d.js` DE VERDADE, num contexto do Node, com um THREE de
   mentira que só conta quantas vezes `renderer.render` foi chamado, e um
   `requestAnimationFrame` que a trava bombeia na mão. Duas metades:

     1. escondido (offsetParent null, que é o que o navegador devolve quando
        a seção ou a aba está com display:none) → zero desenhos, e o laço
        continua vivo para quando a seção aparecer;
     2. visível → desenha. Esta metade é o controle: sem ela, um THREE de
        mentira que quebrasse antes do `render` passaria a metade 1 calado.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var vm = require("vm");

var RAIZ = path.join(__dirname, "..");
var ARQ = path.join(RAIZ, "office3d.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* Um objeto que aceita qualquer coisa: propriedade, chamada, `new`, conta.
   O que se grava nele fica gravado (a cena guarda `userData`, `anim`…). */
function qualquer() {
  var guardado = {};
  return new Proxy(function () {}, {
    get: function (t, k) {
      if (k === Symbol.toPrimitive) return function () { return 0; };
      if (k === Symbol.iterator) return function* () {};
      if (k === "then") return undefined;            /* não é uma promessa */
      if (Object.prototype.hasOwnProperty.call(guardado, k)) return guardado[k];
      return (guardado[k] = qualquer());
    },
    set: function (t, k, v) { guardado[k] = v; return true; },
    apply: function () { return qualquer(); },
    construct: function () { return qualquer(); }
  });
}

function elemento() {
  return {
    style: {}, clientWidth: 1100, clientHeight: 380, offsetParent: {},
    appendChild: function () {}, remove: function () {},
    getContext: function () { return qualquer(); }
  };
}

var desenhos = 0;
function Renderer() {
  this.domElement = elemento();
  this.shadowMap = {};
}
Renderer.prototype.setSize = function () {};
Renderer.prototype.setPixelRatio = function () {};
Renderer.prototype.render = function () { desenhos++; };

var THREE = new Proxy({}, {
  get: function (t, k) {
    if (k === "WebGLRenderer") return Renderer;
    if (!(k in t)) t[k] = qualquer();
    return t[k];
  }
});

var mount = elemento();
var fila = [];
var ctx = {
  THREE: THREE,
  RoundedBoxGeometry: qualquer(),
  OrbitControls: qualquer(),
  document: {
    getElementById: function (id) { return id === "pixel-cena" ? mount : null; },
    createElement: function () { return elemento(); }
  },
  requestAnimationFrame: function (fn) { fila.push(fn); },
  fetch: function () {
    return Promise.resolve({ json: function () { return { fase: null, etapas: [] }; } });
  },
  setInterval: function () {},
  Image: function () { return elemento(); },        /* o logo das salas; nunca carrega aqui */
  ResizeObserver: function () { this.observe = function () {}; },
  console: console
};
ctx.window = { devicePixelRatio: 1, addEventListener: function () {}, ResizeObserver: ctx.ResizeObserver };

function bombear(n) {
  for (var i = 0; i < n; i++) {
    var agora = fila; fila = [];
    agora.forEach(function (fn) { fn(); });
  }
}

(async function () {
  /* o arquivo é um módulo ES; os três `import` viram as variáveis de mentira
     acima, e o resto roda como está no disco */
  var fonte = fs.readFileSync(ARQ, "utf8");
  var imports = fonte.match(/^import .*$/gm) || [];
  conferir("o office3d.js importa o three e os dois addons (é o que a trava substitui)",
    imports.length, 3);
  fonte = fonte.replace(/^import .*$/gm, "");

  mount.offsetParent = null;                         /* começa escondido, como no painel */
  try {
    vm.runInNewContext(fonte, ctx, { filename: "office3d.js" });
  } catch (e) {
    console.log("  ERRO o office3d.js não rodou no contexto de teste: " + e.message);
    process.exit(1);
  }
  await new Promise(function (ok) { setImmediate(ok); });   /* o 1º /api/progresso responde */

  console.log("\ncom a seção Andamento escondida");
  bombear(30);
  conferir("30 quadros escondido → nenhum desenho", desenhos, 0);
  conferir("o laço segue vivo, esperando a seção aparecer", fila.length, 1);

  console.log("\nquando a seção aparece (o controle: a trava sabe ver um desenho)");
  var escondido = desenhos;
  mount.offsetParent = {};
  bombear(5);
  conferir("5 quadros visível → 5 desenhos", desenhos - escondido, 5);

  console.log("\nescondida de novo");
  var antes = desenhos;
  mount.offsetParent = null;
  bombear(10);
  conferir("10 quadros escondido → nenhum desenho a mais", desenhos - antes, 0);

  console.log("");
  console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
    : "OK: " + casos + " caso(s) — o escritório 3D só desenha quando aparece.");
  process.exit(erros ? 1 : 0);
})();
