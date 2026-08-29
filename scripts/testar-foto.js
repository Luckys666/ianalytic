/* ============================================================
   testar-foto.js — TRAVA: o modo foto vai do byImage à esteira sozinho

       node scripts/testar-foto.js

   POR QUE ESTA TRAVA EXISTE
   Até 20/08/2026 o `modo-foto.js` fazia só a descoberta (byImage) e imprimia
   um roteiro para uma pessoa colar: "[agente] query_cubejs nos productId →
   fila/meli-bruto.json", depois `montar-meli-foto.js`, depois `esteira.js`,
   depois visitas/avaliações. Enquanto esse buraco existiu, quem pulasse o
   passo do meio e chamasse a esteira mesmo assim rodava sobre a fila da busca
   ANTERIOR — sem erro nenhum na tela. É a família de acidente que já publicou
   24 produtos de "semi joias" sob um pedido de "berloque de avião"
   (11/08/2026) e que voltou em laço no lote (12/08).

   O QUE ELA CONFERE
   1. O enriquecimento no cubo virou script: o `modo-foto.js` consulta sozinho,
      com EXATAMENTE os productId que passaram o corte.
   2. E na forma CRUA. Medido em 20/08/2026 contra o cubo de verdade: o
      productId `MLB-6675783222` devolve a linha certa com hífen e ZERO linhas
      sem hífen. Mandar o `idLimpo` seria uma busca que volta vazia — e vazia
      é justamente o estado em que a esteira roda sobre a fila velha.
   3. A fila sai carimbada com o pedido DESTA foto.
   4. Falhou no meio (cubo vazio, nenhum candidato acima do corte)? Sai com
      erro e NÃO chama a esteira.
   5. Deu certo? Chama a esteira uma vez, sem pedir nada a ninguém.

   Nada aqui toca a fila real, o pedido real ou a rede: o pedido sai por
   JOOM_PEDIDOS_DIR, a fila por JOOM_FILA_DIR, e as três dependências externas
   (byImage, ponte do MCP, esteira) saem por JOOM_FOTO_IMAGEM, JOOM_PULSE e
   JOOM_FOTO_ESTEIRA — que aqui apontam para espiões que só anotam o que
   receberam. Mesmo desenho do `testar-lote.js`.

   O QUE ELA NÃO COBRE, e está escrito para ninguém confundir cobertura com
   garantia (já aconteceu neste projeto: uma trava contou três dias como prova
   e reprovou na estreia porque nunca tinha rodado de verdade):
     · o byImage de verdade — depende de `scripts/sessao-pulse.json`, sessão
       logada na JoomPulse, que nem toda máquina tem;
     · a rede do MCP — a ponte está dublada aqui de propósito, para a trava
       rodar em qualquer clone. Que a consulta REAL funciona foi verificado à
       mão em 20/08/2026, com `JOOM_PULSE` vazio: 3 productId do byImage → 3
       linhas do cubo `MlbProductsSortedByProductId` → fila montada;
     · a esteira (coleta na JoomPro, conta, painel) — tem trava própria.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var cp = require("child_process");

var RAIZ = path.join(__dirname, "..");
var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-foto-"));

var PEDIDOS = path.join(tmp, "pedidos");
var ESPIA_IMAGEM = path.join(tmp, "espia-imagem.js");
var ESPIA_PULSE = path.join(tmp, "espia-pulse.js");
var ESPIA_ESTEIRA = path.join(tmp, "espia-esteira.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

/* ─── o pedido de mentira, com foto ───
   Aberto pelo nucleo/pedido.js de verdade (é o contrato que o modo-foto lê),
   só que numa pasta descartável. */
process.env.JOOM_PEDIDOS_DIR = PEDIDOS;
var Pedido = require("../nucleo/pedido.js");

/* JPEG de 1x1: o byImage está dublado, o arquivo só precisa existir. */
var JPEG_1X1 = "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof" +
  "Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAA" +
  "AAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";

var pedido = Pedido.criar({
  palavraChave: "berloque de aviao",
  fotos: [{ dados: "data:image/jpeg;base64," + JPEG_1X1, nome: "alvo.jpg" }]
});

/* ─── espião do byImage ───
   Faz o papel do busca-imagem.js: grava o arquivo de candidatos em
   JOOM_FILA_DIR e imprime a linha que o modo-foto.js procura. Três candidatos:
   dois acima do corte (um FORA do catálogo, com hífen; um DE catálogo, sem
   hífen) e um abaixo, que não pode chegar ao cubo. */
fs.writeFileSync(ESPIA_IMAGEM, [
  'var fs = require("fs"), path = require("path");',
  'var fila = process.env.JOOM_FILA_DIR;',
  'var argv = process.argv.slice(2);',
  'fs.mkdirSync(fila, { recursive: true });',
  'fs.appendFileSync(process.env.JOOM_ESPIA_IMAGEM, JSON.stringify(argv) + "\\n", "utf8");',
  /* O corte é do busca-imagem.js, não de quem chama: quem marca passaCorte é
     ele. O espião só imita se aplicar o --score que recebeu — a primeira
     versão desta trava devolvia passaCorte fixo, e com isso o caso do corte
     alto demais passava candidato que o script de verdade teria barrado. */
  'var corte = 0.85;',
  'var i = argv.indexOf("--score");',
  'if (i >= 0 && argv[i + 1]) corte = parseFloat(argv[i + 1]);',
  'var itens = [',
  '  { productId: "MLB-6675783222", idLimpo: "MLB6675783222", score: 0.97 },',
  '  { productId: "MLB73118240",    idLimpo: "MLB73118240",   score: 0.91 },',
  '  { productId: "MLB-9999999999", idLimpo: "MLB9999999999", score: 0.40 }',
  '].map(function (x) { x.passaCorte = x.score >= corte; return x; });',
  'var acima = itens.filter(function (x) { return x.passaCorte; }).length;',
  'fs.writeFileSync(path.join(fila, "imagem-abcd1234.json"), JSON.stringify(',
  '  { total: itens.length, acimaDoCorte: acima, itens: itens }, null, 2), "utf8");',
  'console.log("dados/fila/imagem-abcd1234.json · " + acima + " de 3 acima de " + corte);',
  ''
].join("\n"), "utf8");

/* ─── espião da ponte do MCP ───
   Anota a consulta inteira e devolve o colunar no formato do cubo. As colunas
   saem da PRÓPRIA pergunta (prefixo do cubo removido, como o cubo faz), então
   pedir um campo a menos aparece aqui, e não três passos adiante. */
fs.writeFileSync(ESPIA_PULSE, [
  'var fs = require("fs");',
  'var FIXO = {',
  '  "MLB-6675783222": { id: "MLB6675783222", productName: "Berloque Aviao Prata 925",',
  '    productImage: "https://exemplo/1.webp", merchantName: "LOJA A",',
  '    merchantCategoryL1: "Joias e Relogios", merchantCategoryL2: "Joias e Bijuterias",',
  '    merchantCategoryL3: "Pingentes", priceAmount: 39.9, priceAmountHistoricMin: 29.9,',
  '    orderCount1m: 120, reviewsCount: 40, reviewsRating: 4.7 },',
  '  "MLB73118240": { id: "MLB6942136240", productName: "Berloque Aviao Prata 925 (catalogo)",',
  '    productImage: "https://exemplo/2.webp", merchantName: "LOJA B",',
  '    merchantCategoryL1: "Joias e Relogios", merchantCategoryL2: "Joias e Bijuterias",',
  '    merchantCategoryL3: "Pingentes", priceAmount: 44.5, priceAmountHistoricMin: 41.0,',
  '    orderCount1m: 300, reviewsCount: 90, reviewsRating: 4.9 }',
  '};',
  'function curto(m) { return String(m).split(".").pop(); }',
  'module.exports = {',
  '  conectar: async function () { return true; },',
  '  consultarBruto: async function (query) {',
  '    fs.appendFileSync(process.env.JOOM_ESPIA_PULSE, JSON.stringify(query) + "\\n", "utf8");',
  '    var colunas = query.dimensions.concat(query.measures).map(curto);',
  '    if (process.env.JOOM_ESPIA_MODO === "vazio") return { columns: colunas, data: [], totalRows: 0 };',
  '    var pedidos = query.filters[0].values;',
  '    var linhas = pedidos.filter(function (p) { return FIXO[p]; }).map(function (p) {',
  '      var r = Object.assign({ productId: p }, FIXO[p]);',
  '      return colunas.map(function (c) { return r[c] === undefined ? null : r[c]; });',
  '    });',
  '    return { columns: colunas, data: linhas, totalRows: linhas.length };',
  '  }',
  '};',
  ''
].join("\n"), "utf8");

/* ─── espião da esteira ─── */
fs.writeFileSync(ESPIA_ESTEIRA, [
  'var fs = require("fs");',
  'fs.appendFileSync(process.env.JOOM_ESPIA_ESTEIRA, "chamada\\n", "utf8");',
  ''
].join("\n"), "utf8");

var rodada = 0;

/* Cada caso ganha fila e cadernos de espião próprios: um caso não pode herdar
   o arquivo do anterior — é exatamente o defeito que esta trava persegue. */
function rodar(rotulo, args, modo) {
  rodada++;
  var caso = path.join(tmp, "r" + rodada);
  fs.mkdirSync(caso, { recursive: true });
  var env = Object.assign({}, process.env, {
    JOOM_PEDIDOS_DIR: PEDIDOS,
    JOOM_FILA_DIR: path.join(caso, "fila"),
    JOOM_FOTO_IMAGEM: ESPIA_IMAGEM,
    JOOM_PULSE: ESPIA_PULSE,
    JOOM_FOTO_ESTEIRA: ESPIA_ESTEIRA,
    JOOM_DEMANDA_PULAR: "1",
    JOOM_ESPIA_IMAGEM: path.join(caso, "imagem.jsonl"),
    JOOM_ESPIA_PULSE: path.join(caso, "pulse.jsonl"),
    JOOM_ESPIA_ESTEIRA: path.join(caso, "esteira.txt"),
    JOOM_ESPIA_MODO: modo || "cheio"
  });

  var saida = "", codigo = 0;
  try {
    saida = cp.execFileSync(process.execPath,
      [path.join(__dirname, "modo-foto.js")].concat(args || []),
      { env: env, encoding: "utf8", stdio: "pipe" });
  } catch (e) {
    codigo = e.status == null ? -1 : e.status;
    saida = String(e.stdout || "") + String(e.stderr || "");
  }

  function linhas(arq) {
    try {
      return fs.readFileSync(arq, "utf8").split("\n").filter(Boolean);
    } catch (e) { return []; }
  }

  console.log("\n" + rotulo);
  return {
    codigo: codigo,
    saida: saida,
    fila: path.join(caso, "fila"),
    consultas: linhas(env.JOOM_ESPIA_PULSE).map(JSON.parse),
    esteira: linhas(env.JOOM_ESPIA_ESTEIRA).length,
    byImage: linhas(env.JOOM_ESPIA_IMAGEM).map(JSON.parse)
  };
}

console.log("pedido de teste " + pedido.id + " · 1 foto");

/* ── 1. o enriquecimento no cubo é do script, e pergunta a coisa certa ── */
var r = rodar("1. byImage → cubo → fila, sem passo manual (--so-fila):", ["--so-fila"]);

conferir("saiu com sucesso", r.codigo, 0);
conferir("chamou o byImage uma vez por foto", r.byImage.length, 1);
conferir("consultou o cubo (uma vez, um lote só)", r.consultas.length, 1);

var q = r.consultas[0] || { filters: [{}], dimensions: [], measures: [] };
conferir("filtrou pelo productId do cubo certo",
  [q.filters[0].member, q.filters[0].operator],
  ["MlbProductsSortedByProductId.productId", "equals"]);
/* O ponto da trava: os CRUS, e só os que passaram o corte. */
conferir("mandou os productId CRUS acima do corte",
  q.filters[0].values, ["MLB-6675783222", "MLB73118240"]);
conferir("não mandou nenhum idLimpo (sem hífen o cubo volta vazio)",
  (q.filters[0].values || []).filter(function (v) { return v === "MLB6675783222"; }).length, 0);
conferir("não mandou o candidato abaixo do corte",
  (q.filters[0].values || []).indexOf("MLB-9999999999"), -1);
conferir("pediu o breadcrumb inteiro (L1..L7) ao cubo",
  q.dimensions.filter(function (d) { return /merchantCategoryL\d$/.test(d); }).length, 7);

/* ── 2. a fila sai carimbada com ESTE pedido ── */
var meli = lerJson(path.join(r.fila, "meli.json"));
conferir("meli.json carimbado com o pedido da foto", meli.pedido, pedido.id);
conferir("meli.json marcado como modo foto", meli.origem, "modo-foto");
conferir("1 produto (a foto é o produto)", meli.produtos.length, 1);
/* alvo = maior demanda (regra do montar-meli-foto.js) */
conferir("alvo é o anúncio mais líquido", meli.produtos[0].id, "MLB6942136240");
conferir("preço = o menor entre os anúncios casados", meli.produtos[0].menorPreco, 39.9);
conferir("categoria veio do breadcrumb do cubo", meli.produtos[0].categoria,
  "Joias e Relogios > Joias e Bijuterias > Pingentes");

var jobs = lerJson(path.join(r.fila, "jobs.json"));

/* O QUE IMPORTA É A ORDEM, NÃO A QUANTIDADE.
   Esta trava exigia exatamente UMA foto, e a intenção era outra: garantir que
   quem manda na busca é a foto DO USUÁRIO, nunca a do anúncio — buscar pela
   imagem do anúncio traria fornecedor do produto errado quando o casamento do
   cubo erra.

   Em 27/08/2026 a fila passou a levar até 3 fotos por produto (item 6 do
   roteiro do pedido, ver nucleo/fotos-da-busca.js): a do usuário PRIMEIRO e as
   dos anúncios casados como reforço, porque cada ângulo devolve um conjunto
   diferente de fornecedores na JoomPro. A garantia continua de pé — mudou o
   que se conta. */
conferir("a PRIMEIRA foto é a do usuário, não a do anúncio",
  /^https?:/.test(String(jobs[0].fotos[0])), false);
conferir("a foto do usuário está na fila",
  jobs[0].fotos.filter(function (f) { return !/^https?:/.test(String(f)); }).length >= 1, true);

/* Uma foto só voltaria a ser o defeito de sempre: fornecedor que existe na
   JoomPro e não chega ao painel, sem erro em lugar nenhum. Com anúncios
   casados na fila, a busca tem de usar mais de um ângulo. */
conferir("e os anúncios casados entram como reforço",
  jobs[0].fotos.length > 1, true);
conferir("sem passar do teto de 3",
  jobs[0].fotos.length <= 3, true);

var brutoCarimbado = lerJson(path.join(r.fila, "meli-bruto.json"));
conferir("meli-bruto.json não ficou com o carimbo de outra busca",
  brutoCarimbado._pedido, pedido.id);

conferir("--so-fila NÃO chamou a esteira", r.esteira, 0);

/* ── 3. cubo vazio: para, e não deixa a esteira rodar sobre a fila velha ── */
var vazio = rodar("2. o cubo não conhece nenhum productId da foto:", [], "vazio");
conferir("saiu com erro", vazio.codigo !== 0, true);
conferir("a esteira NÃO foi chamada", vazio.esteira, 0);
conferir("não montou fila nenhuma", fs.existsSync(path.join(vazio.fila, "meli.json")), false);
conferir("o erro diz o que fazer", /--score/.test(vazio.saida), true);

/* ── 4. nenhum candidato acima do corte: nem chega ao cubo ── */
var alto = rodar("3. corte alto demais — nenhum candidato passa:", ["--so-fila", "--score", "0.99"]);
conferir("saiu com erro", alto.codigo !== 0, true);
conferir("não gastou consulta no cubo", alto.consultas.length, 0);
conferir("a esteira NÃO foi chamada", alto.esteira, 0);
conferir("o erro diz o que fazer", /--score/.test(alto.saida), true);

/* ── 5. o caminho inteiro chama a esteira sozinho ── */
var fim = rodar("4. ponta a ponta, sem --so-fila:", []);
conferir("saiu com sucesso", fim.codigo, 0);
conferir("chamou a esteira uma vez", fim.esteira, 1);
conferir("não imprimiu roteiro para colar",
  /\[agente\]|PR[OÓ]XIMOS PASSOS/.test(fim.saida), false);

/* ── limpeza ── */
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tmp do SO */ }

console.log("");
if (erros) {
  console.error("testar-foto: " + erros + " de " + casos + " casos FALHARAM");
  process.exit(1);
}
console.log("testar-foto: " + casos + " casos OK — o modo foto não pede nada a ninguém no meio");
