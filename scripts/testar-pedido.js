/* ============================================================
   testar-pedido.js — TRAVA: o pedido identifica a busca, e a identidade não
   pode ser compartilhada nem herdar o estado da anterior

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   O id do pedido viaja para o `data.js`, para o título do relatório e para o
   `produtos.jsonl`, que é append-only. Dois defeitos achados na revisão de
   16/08/2026, os dois sem sintoma:

     · O id tem resolução de SEGUNDO e também é o nome da pasta, e o `mkdir` era
       `recursive`, que não reclama de pasta existente. Duas buscas abertas no
       mesmo segundo dividiam a pasta: o segundo pedido sobrescrevia o
       pedido.json, o progresso.json e as fotos do primeiro. No arquivo é pior,
       porque o banco usa o id como chave.
     · Reaproveitar o pedido (mesma palavra-chave, o caso de quem repete o
       comando depois de um erro de rede) devolvia o pedido antigo sem zerar
       nada. A busca nova herdava `progresso.json` com tudo "feito" e
       `estado.json` "concluido", e o painel mostrava 100% com os cards da
       busca ANTERIOR enquanto a nova rodava.

   Os pedidos deste teste nascem numa pasta descartável (JOOM_PEDIDOS_DIR).

       node scripts/testar-pedido.js
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-pedido-"));
process.env.JOOM_PEDIDOS_DIR = path.join(tmp, "pedidos");   /* ANTES do require */

var Pedido = require("../nucleo/pedido.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function pastaDe(p) { return path.join(__dirname, "..", p.pasta); }
function lerJson(arq) { try { return JSON.parse(fs.readFileSync(arq, "utf8")); } catch (e) { return null; } }

try {
  console.log("\ndois pedidos no mesmo segundo — não podem dividir a pasta");

  var a = Pedido.criar({ palavraChave: "berloque separador" });
  var b = Pedido.criar({ palavraChave: "alicate amperimetro" });

  conferir("ids diferentes", a.id !== b.id, true);
  conferir("pastas diferentes", a.pasta !== b.pasta, true);
  /* O que o defeito destruía: o pedido do primeiro, sobrescrito pelo segundo. */
  conferir("o pedido do primeiro sobreviveu",
    (lerJson(path.join(pastaDe(a), "pedido.json")) || {}).palavraChave, "berloque separador");
  conferir("e o do segundo é o dele",
    (lerJson(path.join(pastaDe(b), "pedido.json")) || {}).palavraChave, "alicate amperimetro");
  conferir("o ULTIMO aponta para o segundo", (Pedido.ultimo() || {}).id, b.id);

  /* Terceiro no mesmo segundo continua funcionando (sufixo -2, -3, …). */
  var c = Pedido.criar({ palavraChave: "broca diamantada" });
  conferir("um terceiro também tem pasta própria",
    c.id !== a.id && c.id !== b.id, true);

  console.log("\nfoto não vaza de um pedido para o outro");

  var pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  var d = Pedido.criar({ palavraChave: "com foto", fotos: [{ dados: pixel, nome: "x.png" }] });
  var e = Pedido.criar({ palavraChave: "sem foto" });
  conferir("o pedido com foto tem a foto", d.fotos.length, 1);
  conferir("a foto está na pasta dele", fs.existsSync(path.join(pastaDe(d), d.fotos[0].arquivo)), true);
  conferir("o pedido sem foto não herdou nada", e.fotos.length, 0);

  console.log("\nbusca INTERROMPIDA — repetir o comando reaproveita e zera o progresso");

  var termo = "berloque coracao";
  var primeiro = Pedido.paraTermo(termo);
  conferir("primeira vez → pedido novo", primeiro.novo, true);

  /* Simula uma rodada que ANDOU e parou no meio — o caso de erro de rede, que é
     a razão de este reuso existir. Sem estado.json: ela não terminou. */
  var pastaP = pastaDe(primeiro.pedido);
  var andado = Pedido.progressoInicial(primeiro.pedido.id);
  andado.etapas.forEach(function (et, i) { if (i < 5) et.estado = "feito"; });
  fs.writeFileSync(path.join(pastaP, "progresso.json"), JSON.stringify(andado), "utf8");

  var segundo = Pedido.paraTermo(termo);
  conferir("mesmo termo, busca inacabada → reaproveita", segundo.novo, false);
  conferir("e é o mesmo id", segundo.pedido.id, primeiro.pedido.id);

  var prog = lerJson(path.join(pastaP, "progresso.json")) || { etapas: [] };
  var feitas = prog.etapas.filter(function (et) { return et.estado === "feito"; }).length;
  /* A primeira etapa nasce "feito" ("aguardando o agente iniciar"): é o estado
     inicial, não resultado da rodada passada. */
  conferir("o progresso voltou ao início", feitas, 1);

  console.log("\nbusca CONCLUÍDA — o mesmo termo é outra medição, com id próprio");

  /* Estado que o `montar-data --final` deixa quando a busca termina. */
  fs.writeFileSync(path.join(pastaP, "estado.json"), JSON.stringify({ fase: "concluido" }), "utf8");

  var terceiro = Pedido.paraTermo(termo);
  conferir("depois de concluída → pedido NOVO", terceiro.novo, true);
  conferir("e id diferente do anterior", terceiro.pedido.id !== primeiro.pedido.id, true);
  /* O que isso protege: o banco aposenta toda busca arquivada com o mesmo
     pedido, entendendo que é remontagem. Com o id reusado um mês depois, a
     medição antiga e os produtos dela sumiam do histórico. */
  conferir("e o pedido antigo continua no disco",
    fs.existsSync(path.join(pastaP, "pedido.json")), true);
  conferir("o estado 'concluido' do antigo não foi mexido",
    (lerJson(path.join(pastaP, "estado.json")) || {}).fase, "concluido");

  console.log("\ntermo diferente — pedido novo, sempre");

  var outro = Pedido.paraTermo("colar de prata");
  conferir("termo novo → novo", outro.novo, true);
  conferir("e id diferente", outro.pedido.id !== primeiro.pedido.id, true);
  conferir("maiúsculas não criam pedido novo", Pedido.paraTermo("COLAR DE PRATA").novo, false);
  conferir("termo vazio não abre pedido", Pedido.paraTermo("   "), null);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("O pedido é a identidade da busca — e ela vai para o arquivo append-only.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · cada busca com sua identidade e seu progresso.");
