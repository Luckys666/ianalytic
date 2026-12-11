/* ============================================================
   conferir-tema.js — corta candidato que não é do TEMA do produto

       node scripts/conferir-tema.js [MLB... | --todos] [--seco]

   O QUE ESTE PASSO RESOLVE
   A busca por imagem da JoomPro devolve ~35 candidatos com a MESMA FORMA do
   alvo. Num berloque isso significa 35 berloques — e o tema de cada um é
   outro: Rei Leão, dinossauro, cacto, sereia, unicórnio, flor de cereja.
   Mesma função, mesmo material, produto diferente. Até 11/08/2026 os 35 iam
   ao modelo julgar por foto uma pergunta que o título já respondia; medido na
   busca de "berloque de avião", 1.093 de 2.019 candidatos (54%) sequer
   mencionavam avião.

   COMO DECIDE QUAL PALAVRA IMPORTA — sem lista fixa
   O termo da busca tem palavras que descrevem a CATEGORIA ("berloque") e
   palavras que descrevem o PRODUTO ("avião"). A diferença não precisa ser
   declarada: a categoria aparece em quase todos os candidatos, o tema em
   poucos. Então a régua é estatística, calculada por busca:

       palavra DISCRIMINANTE = aparece em menos de LIMITE dos candidatos

   "berloque" casa com ~100% deles e não separa nada; "avião" casa com ~20% e
   separa tudo. Assim o corte se adapta sozinho a qualquer nicho — nunca vira
   uma lista de temas para alguém manter.

   O QUE ELE NÃO FAZ
   Não julga foto, não decide se é o mesmo modelo, não olha material (isso é
   do léxico, no conferir-funcao.js). Só remove quem não é do assunto. Se
   NENHUMA palavra do termo for discriminante — busca genérica, tipo "colar" —
   ele não corta nada e diz isso. Melhor não cortar do que cortar no escuro.

   SÓ A BUSCA DA FILA, E COM O TERMO DELA (01/10/2026)
   O termo vinha do pedido atual (ULTIMO.json) e era aplicado a TODO arquivo
   de dados/resultados/ quando ninguém passava ids — inclusive aos de buscas
   anteriores, de outro termo. Medido rodando este script sem argumentos
   depois da busca real "disco de corte": 100 produtos de outras buscas
   (berloques de prata, pingente de ouro 18k, microtubo de irrigação) tiveram
   2.252 candidatos cortados por "disco de corte" — e o corte do tema não se
   desfaz sozinho. É a classe de "a esteira rodava em cima da fila ANTERIOR".
   Agora o universo é a fila (dados/fila/meli.json) e o termo é o dela; id de
   outra busca é recusado com o motivo, e `--todos` quer dizer todos os
   produtos DESTA busca.

   E O CORTE É REAFIRMADO, NÃO PULADO: quem já tem `temaOk === false` volta a
   ter `cortado: true`. Antes ele era pulado, e um léxico reexecutado à mão
   (que reescrevia `cortado`) o deixava descortado para sempre.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var DIR = path.join(RAIZ, "dados", "resultados");

/* Abaixo disto a palavra separa o joio do trigo; acima, ela é só a categoria.
   0.5 é folgado de propósito: com 0.3 uma busca de nicho estreito (quase todo
   candidato citando o tema) deixaria de cortar justamente onde funciona. */
var LIMITE = Number(process.env.JOOM_TEMA_LIMITE || 0.5);

var argv = process.argv.slice(2);
var SECO = argv.indexOf("--seco") >= 0;
var TODOS = argv.indexOf("--todos") >= 0;
var ids = argv.filter(function (a) { return /^MLB/i.test(a); });

function norm(s) {
  return String(s == null ? "" : s).toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/* mesmas ligações que o buscar.js descarta ao montar o filtro */
var LIGACAO = ["de", "da", "do", "das", "dos", "e", "com", "para", "pra", "em",
  "a", "o", "as", "os", "um", "uma", "no", "na"];

function palavrasDo(termo) {
  return norm(termo).split(/[^\w]+/)
    .filter(function (p) { return p && p.length > 2 && LIGACAO.indexOf(p) < 0; });
}

/* "aviao" tem de casar "avião", "aviões", "aviação" — o radical resolve os
   três sem precisar de dicionário, e aqui ele é seguro: o alvo já limitou o
   universo a candidatos com a mesma FORMA. */
function bate(palavra, texto) {
  if (texto.indexOf(palavra) >= 0) return true;
  if (palavra.length >= 5 && texto.indexOf(palavra.slice(0, -2)) >= 0) return true;
  return false;
}

function lerObjeto(p) {
  try {
    var s = fs.readFileSync(p, "utf8");
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    return JSON.parse(s);
  } catch (e) { return null; }
}

/* A FILA É A BUSCA: o meli.json diz que pedido a montou, com que termo, e
   quais produtos são dela. Os resultados não guardam de que busca vieram —
   a fila guarda. */
var FILA = lerObjeto(path.join(RAIZ, "dados", "fila", "meli.json")) || {};
var DA_FILA = {};
(FILA.produtos || []).forEach(function (p) { if (p && p.id) DA_FILA[String(p.id).toUpperCase()] = true; });

function termoDaBusca() {
  if (FILA.palavraChave) return String(FILA.palavraChave).trim();
  /* fila sem termo (busca por foto, ou fila de antes do campo): o pedido
     atual só serve se for o MESMO pedido que montou a fila — um pedido novo
     ainda não processado tem outro termo e outros produtos */
  var u = require("../nucleo/pedido.js").ultimo() || {};
  if (u.palavraChave && (!FILA.pedido || String(u.id) === String(FILA.pedido))) {
    return String(u.palavraChave).trim();
  }
  return "";
}

var recusados = [];
function alvos() {
  var lista = ids.length ? ids.map(function (i) { return i.toUpperCase(); }) : Object.keys(DA_FILA);
  return lista.filter(function (id) {
    if (DA_FILA[id]) return true;
    recusados.push(id);
    return false;
  }).map(function (id) { return id + ".json"; });
}

var termo = termoDaBusca();
if (!termo) {
  console.error("a busca da fila não tem palavra-chave — nada a conferir.");
  console.error("(este passo só vale para busca por texto; por foto não há tema declarado)");
  process.exit(0);
}

var palavras = palavrasDo(termo);
console.log("termo da busca da fila: \"" + termo + "\"  ·  palavras: " + palavras.join(", "));

var arquivos = alvos();
if (recusados.length) {
  console.log("fora desta busca (não são da fila de \"" + termo + "\" — o termo delas é outro): " +
    recusados.length + " · " + recusados.slice(0, 5).join(", ") + (recusados.length > 5 ? ", …" : ""));
}
if (!arquivos.length) { console.error("nenhum produto desta busca para conferir (dados/fila/meli.json)"); process.exit(0); }

var totalCand = 0, totalCorte = 0, produtosTocados = 0, semDiscriminante = 0, totalReafirmados = 0, totalJaFora = 0;

arquivos.forEach(function (arq) {
  var p = path.join(DIR, arq);
  var r = lerObjeto(p);
  if (!r) return;

  var cands = r.candidatos || [];
  if (!cands.length) return;
  totalCand += cands.length;

  /* o corte de uma rodada anterior vale de novo, e não é pulado: um léxico
     reexecutado à mão reescrevia `cortado`, e o candidato ficava descortado */
  var reafirmados = 0;
  cands.forEach(function (c) {
    if (c.temaOk === false) totalJaFora++;
    if (c.temaOk === false && (c.cortado !== true || c.funcao !== "lixo")) {
      c.cortado = true;
      c.funcao = "lixo";
      reafirmados++;
    }
  });
  totalReafirmados += reafirmados;
  if (reafirmados && !SECO) fs.writeFileSync(p, JSON.stringify(r, null, 2), "utf8");

  /* frequência de cada palavra ENTRE OS CANDIDATOS deste produto — é o que
     separa categoria de tema, e muda de busca para busca */
  var titulos = cands.map(function (c) { return norm(c.titulo || c.nome || ""); });
  var discriminantes = palavras.filter(function (w) {
    var n = titulos.filter(function (t) { return bate(w, t); }).length;
    return n > 0 && (n / titulos.length) < LIMITE;
  });

  if (!discriminantes.length) { semDiscriminante++; return; }

  var corte = 0;
  cands.forEach(function (c, i) {
    if (c.temaOk === false) return;                    /* já cortado (e reafirmado acima) */
    var casa = discriminantes.some(function (w) { return bate(w, titulos[i]); });
    if (casa) { c.temaOk = true; return; }
    c.temaOk = false;
    /* o mesmo campo que o léxico usa, para o resto da esteira não precisar
       aprender um conceito novo — quem lê `funcao` já sabe descartar */
    c.funcao = "lixo";
    /* E `cortado` JUNTO. Marcar só `funcao` deixava o candidato rotulado como
       lixo e ainda elegível: quem escolhe o fornecedor (escolhas-da-funcao.js)
       filtra por `cortado`, não por `funcao`, e o conferir-funcao.js — que é
       quem normalmente casa os dois — já tinha rodado antes deste script.
       Medido em 13/08/2026 na busca "berloque separador": 41 dos 130
       candidatos marcados como lixo seguiram sem corte, e um deles ("Pingente
       de Flor Margarida Fresca Liga Esmalte") virou o fornecedor DESTAQUE de
       um produto publicado — porque, sem o refino de visão, a ordenação é
       puro preço e o lixo costuma ser o mais barato da lista. */
    c.cortado = true;
    c.funcaoPor = "tema:" + discriminantes.join("/");
    corte++;
  });

  totalCorte += corte;
  produtosTocados++;

  if (corte && !SECO) {
    r.temaConferido = {
      quando: new Date().toISOString(),
      termo: termo,
      discriminantes: discriminantes,
      cortados: corte,
      de: cands.length
    };
    fs.writeFileSync(p, JSON.stringify(r, null, 2), "utf8");
  }
});

console.log("");
console.log("produtos conferidos : " + produtosTocados +
  (semDiscriminante ? "  (" + semDiscriminante + " sem palavra discriminante — não cortei)" : ""));
console.log("candidatos          : " + totalCand);
console.log("fora por tema       : " + totalCorte +
  (totalCand ? "  (" + (100 * totalCorte / totalCand).toFixed(1) + "%)" : "") +
  (totalJaFora ? "  + " + totalJaFora + " já cortados numa rodada anterior" : ""));
if (totalReafirmados) {
  console.log("reafirmados         : " + totalReafirmados +
    "  (o corte tinha sido desfeito — um léxico reexecutado à mão regravava `cortado`)");
}
console.log("restam para a visão : " + (totalCand - totalCorte - totalJaFora));
if (SECO) console.log("\n--seco: não gravei nada.");
