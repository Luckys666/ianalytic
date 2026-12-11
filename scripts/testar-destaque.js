/* ============================================================
   testar-destaque.js — TRAVA: quem o léxico não relacionou ao anúncio não
   vira o destaque por ser mais barato

       node scripts/testar-destaque.js

   POR QUE ESTA TRAVA EXISTE
   O destaque de cada card (o fornecedor que define a margem que aparece) é
   escolhido pelo escolhas-da-funcao.js. Sem o refino de visão — o painel
   inicial, que sobe antes da conferência das fotos —, a ordem caía em PREÇO, e
   o mais barato costuma ser justamente quem ninguém relacionou ao produto.

   Medido na busca real "disco de corte" (01/10/2026), painel inicial: 10 dos
   29 destaques eram "indefinido" — o título do candidato não tinha palavra
   nenhuma em comum com o do anúncio. Uma lixa de R$ 0,24 representava um kit
   de 50 discos de corte, clips de mola uma guia de corte 45°, e "acessórios de
   almofada ouro 18K banhado" um jogo de mini discos diamantados — sempre com
   um disco de corte "exato" logo atrás, mais caro. Era o mesmo defeito que o
   degrau de material consertou em 13/08 só para joia.

   Nenhuma trava rodava este script. Esta roda o escolhas-da-funcao.js DE
   VERDADE, numa pasta descartável, e confere quem ficou na frente.

   O QUE ELA CONFERE
   1. Com candidato relacionado (exato/variação), o "indefinido" mais barato
      não é o destaque — e continua na lista, marcado como não conferido.
   2. Quando só há "indefinido", o destaque é um deles: nada some.
   3. A visão manda em tudo: quem ela aprovou vem primeiro, seja qual for a
      classe do léxico.
   4. O degrau de material de 13/08 continua antes deste.
   5. Entre "exato" e "variação" quem decide é o preço — a regra de 21/07
      contra ordenar pela classe do léxico segue valendo entre os dois.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");

var erros = 0;
var casos = 0;

function conferir(nome, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (ok) { console.log("  ok   " + nome); return true; }
  erros++;
  console.log("  FALHA " + nome);
  console.log("        esperado: " + JSON.stringify(esperado));
  console.log("        obtido:   " + JSON.stringify(obtido));
  return false;
}

console.log("trava do destaque — o que o léxico não relacionou não ganha por ser mais barato\n");

/* Cada produto: o anúncio e os candidatos como o calcular.js e o léxico os
   deixam em disco. `c` = [titulo, funcao, preco, visaoMatch?] */
var PRODUTOS = [
  { id: "MLB1000000001", nome: "Kit 50 Discos De Corte Fino Mini Furadeira E Micro Retifica", c: [
    ["Lixa de Disco Flocked Lixa Vermelha 2/3/4/5/6/7/ 9 Polegadas Abrasiva", "indefinido", 0.24],
    ["Discos de Corte para Exportação Transfronteiriça, Discos de Polimento", "exato", 1.27],
    ["Disco de Corte 100 Rebarbadora Angular Ultrafino Metal", "variacao", 1.15]
  ] },
  { id: "MLB1000000002", nome: "45 Graus Guia Disco Corte Gabarito Serra Chanfro Porcelanato", c: [
    ["Clips de Aço Inoxidável com Mola de Bico de Pato Transfronteiriços", "indefinido", 1.54],
    ["Gabarito Guia de Corte 45 Graus para Porcelanato", "exato", 9.90]
  ] },
  { id: "MLB1000000003", nome: "Kit 5 Discos De Corte Diamantados 100mm para Vidro", c: [
    [null, "indefinido", 0.40],
    [null, "indefinido", 0.23]
  ] },
  { id: "MLB1000000004", nome: "Jogo 10 Mini Discos Diamantados 22mm Corte Micro Retifica", c: [
    ["Mini Disco Diamantado 22mm para Micro Retífica", "exato", 3.10],
    ["Peça de corte multifuncional composta azulejo cerâmico", "indefinido", 2.57, true]
  ] },
  { id: "MLB1000000005", nome: "Berloque Avião Prata 925 Legítima", c: [
    ["Berloque Avião Prata 925 Banho Ródio", "indefinido", 3.00],
    ["Berloque Avião Pingente Charm", "exato", 0.80]
  ] }
];

var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "joom-destaque-"));
PRODUTOS.push({ id: "MLB1000000006", nome: "Kit 10 Discos de Corte", c: [
  ["Disco de corte", "exato", 8, true, "10pcs set"],
  ["Disco de corte", "exato", 1.2, true, "100 pieces/box"]
] });
var escolhas = null;
try {
  fs.mkdirSync(path.join(raiz, "scripts"));
  fs.mkdirSync(path.join(raiz, "nucleo"));
  /* o que o escolhas-da-funcao.js pede com require: faltando um, ele não roda */
  ["escolhas-da-funcao.js", "kit-parser.js", "funcao-lexico.js", "medida-parser.js"].forEach(function (n) {
    fs.copyFileSync(path.join(RAIZ, "scripts", n), path.join(raiz, "scripts", n));
  });
  ["regras.js", "config.js", "conta-do-produto.js", "calculo-ml.js", "coleta-fornecedor.js", "variante.js"].forEach(function (n) {
    fs.copyFileSync(path.join(RAIZ, "nucleo", n), path.join(raiz, "nucleo", n));
  });
  ["fila", "calculado", "resultados"].forEach(function (d) {
    fs.mkdirSync(path.join(raiz, "dados", d), { recursive: true });
  });

  fs.writeFileSync(path.join(raiz, "dados", "fila", "meli.json"), JSON.stringify({
    pedido: "teste-destaque",
    produtos: PRODUTOS.map(function (p) { return { id: p.id, nome: p.nome }; })
  }));
  PRODUTOS.forEach(function (p) {
    fs.writeFileSync(path.join(raiz, "dados", "calculado", p.id + ".json"), JSON.stringify({
      id: p.id, nome: p.nome,
      candidatos: p.c.map(function (c, i) {
        return { indice: i, precoVarianteBarata: c[2], precoMediano: c[2],
          variantes: [{ preco: c[2], minQtd: 10, nome: c[4] || "v" + i }] };
      })
    }));
    fs.writeFileSync(path.join(raiz, "dados", "resultados", p.id + ".json"), JSON.stringify({
      id: p.id, nome: p.nome,
      candidatos: p.c.map(function (c, i) {
        var cand = { indice: i, titulo: c[0], funcao: c[1], rankVisual: i + 1, preco: c[2],
          variantes: [{ preco: c[2], minQtd: 10, nome: c[4] || "v" + i }] };
        if (c[3] !== undefined) cand.visaoMatch = c[3];
        return cand;
      })
    }));
  });

  var r = childProcess.spawnSync(process.execPath, [path.join(raiz, "scripts", "escolhas-da-funcao.js")],
    { cwd: raiz, encoding: "utf8", timeout: 30000 });
  conferir("o escolhas-da-funcao.js roda sobre a pasta descartável", r.status, 0);
  if (r.status !== 0) console.log("        " + ((r.stderr || r.stdout || "").split("\n").slice(0, 4).join("\n        ")));
  try { escolhas = JSON.parse(fs.readFileSync(path.join(raiz, "dados", "fila", "escolhas.json"), "utf8")); }
  catch (e) { /* conferido abaixo */ }
} finally {
  try { fs.rmSync(raiz, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
}

function fornecedoresDe(id) {
  var p = ((escolhas && escolhas.produtos) || []).filter(function (x) { return x.id === id; })[0];
  return p ? p.fornecedores : [];
}
function precos(id) { return fornecedoresDe(id).map(function (f) { return f.valor; }); }

conferir("todos os produtos têm fornecedor", ((escolhas && escolhas.produtos) || []).length, 6);
conferir("desempate no mesmo degrau de identidade usa custo da venda inteira",
  precos("MLB1000000006"), [8, 1.2]);

console.log("\n1. com candidato relacionado, o indefinido mais barato não é o destaque");
conferir("kit de discos de corte: o destaque é o disco (R$ 1,15), não a lixa (R$ 0,24)",
  precos("MLB1000000001")[0], 1.15);
conferir("e a lixa continua na lista, por último — nada some", precos("MLB1000000001"), [1.15, 1.27, 0.24]);
conferir("marcada como não conferida",
  fornecedoresDe("MLB1000000001").filter(function (f) { return f.valor === 0.24; })[0].naoConferido, true);
conferir("guia 45°: o destaque é o gabarito (R$ 9,90), não os clips de mola (R$ 1,54)",
  precos("MLB1000000002"), [9.9, 1.54]);

console.log("\n2. quando só há indefinido, o destaque é um deles");
conferir("os dois seguem na lista, o mais barato na frente", precos("MLB1000000003"), [0.23, 0.4]);
conferir("e o destaque diz que não foi conferido", fornecedoresDe("MLB1000000003")[0].naoConferido, true);

console.log("\n3. a visão manda em tudo");
conferir("o indefinido que a visão aprovou vem antes do exato não julgado", precos("MLB1000000004"), [2.57, 3.1]);

console.log("\n4. o degrau de material de 13/08 continua antes deste");
conferir("berloque de prata 925: o que declara prata (indefinido) vem antes do exato sem metal",
  precos("MLB1000000005"), [3, 0.8]);

console.log("\n5. entre exato e variação, quem decide é o preço");
conferir("a variação mais barata (R$ 1,15) fica na frente do exato (R$ 1,27)",
  precos("MLB1000000001").slice(0, 2), [1.15, 1.27]);

console.log("");
if (erros) {
  console.error(erros + " de " + casos + " conferências falharam — o card pode publicar a margem " +
    "de um acessório como se fosse a do produto.");
  process.exit(1);
}
console.log("o destaque é de quem o léxico relacionou ao anúncio · " + casos + " conferências");
