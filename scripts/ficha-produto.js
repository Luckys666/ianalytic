/* ============================================================
   ficha-produto.js — o que este produto PRECISA ter para ser ele

       node scripts/ficha-produto.js [MLB... [MLB...] | --todos]
       node scripts/ficha-produto.js --ver MLB...     # só mostra a ficha

   POR QUE UMA FICHA, E NÃO "PARECE IGUAL?"
   A conferência de identidade era uma pergunta fechada — o modelo olhava duas
   fotos e respondia MATCH ou DIFF. Isso tem dois defeitos que apareceram na
   prática em 09/08/2026:

     1. O critério ficava DENTRO do modelo. Quando ele reprovou 35 de 35
        candidatos de um brinco de argola, não deu para saber se reprovou por
        um bom motivo (era componente avulso, não brinco) ou por um detalhe que
        não muda a decisão de compra (fio tubular em vez de chato). Um veredito
        sem motivo não dá para calibrar, só para acreditar ou não.
     2. Não separava o que é ESSENCIAL do que é ACABAMENTO. Para a margem
        valer, o fornecedor precisa ser o mesmo PRODUTO; não precisa ser a
        mesma foto.

   A ficha inverte a ordem: primeiro se escreve, em português, o que o produto
   é e o que ele obrigatoriamente tem. Depois cada candidato é medido contra
   essa lista, item por item. O critério passa a ser legível, discutível e
   editável — e o card pode dizer POR QUE reprovou um fornecedor.

   OBRIGATÓRIO x DESEJÁVEL
   Obrigatório é o que, se faltar, faz a conta MENTIR: o produto é outro e a
   margem é de outro produto. Desejável é o que muda a foto, não o produto.
   Na dúvida entre os dois, o prompt manda classificar como desejável — errar
   para o lado de obrigatório reprova o catálogo inteiro, que é o estado em que
   a conferência estava.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Visao = require("../nucleo/visao.js");

var Regras = require("../nucleo/regras.js");
var MODELO = Regras.modeloVisao();
var RAIZ = path.join(__dirname, "..");
var ARQ_FICHAS = path.join(RAIZ, "dados", "fila", "fichas.json");
var TMP = path.join(RAIZ, ".ficha-tmp");
var CONC = parseInt(process.env.JOOM_FICHA_CONC, 10) || 4;

function log(m) { console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m); }
function lerJson(p, padrao) {
  try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }
  catch (e) { return padrao; }
}

function runClaude(prompt) {
  /* a chamada mora em nucleo/visao.js: era esta funcao copiada em tres
     scripts, e nenhuma tinha timeout — em 13/08/2026 o claude -p parou de
     responder e a esteira ficou 20 min pendurada no primeiro produto. */
  return Visao.runClaude(prompt, MODELO);
}

/* O modelo às vezes embrulha o JSON em ```json ... ``` ou escreve uma frase
   antes. Pegar do primeiro { ao último } resolve os dois sem regex frágil. */
function extrairJson(txt) {
  var i = txt.indexOf("{"), f = txt.lastIndexOf("}");
  if (i < 0 || f <= i) return null;
  try { return JSON.parse(txt.slice(i, f + 1)); } catch (e) { return null; }
}

async function baixar(url, dest) {
  if (!/^https?:\/\//i.test(url)) {
    fs.copyFileSync(path.isAbsolute(url) ? url : path.join(RAIZ, url), dest);
    return;
  }
  var r = await fetch(url);
  if (!r.ok) throw new Error("img " + r.status);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

function promptDaFicha(nome, foto) {
  return "Você está montando a FICHA de um produto que um lojista vende no Mercado Livre. " +
    "Essa ficha vai servir para decidir se um fornecedor chinês está oferecendo O MESMO PRODUTO " +
    "ou outro parecido — e a resposta define se a margem calculada é real ou fantasia.\n\n" +
    "TÍTULO DO ANÚNCIO: " + nome + "\n" +
    "FOTO DO ANÚNCIO: " + foto + "\n\n" +
    "Abra a foto e cruze com o título. Depois responda SÓ com um JSON assim:\n" +
    '{\n' +
    '  "oQueE": "<o produto em 3 a 6 palavras>",\n' +
    '  "obrigatorias": [ {"item":"<característica>", "precisa":"<o que tem que ser>", "porque":"<por que sem isso é outro produto>"} ],\n' +
    '  "desejaveis":   [ {"item":"<característica>", "preferir":"<o que é melhor>"} ]\n' +
    "}\n\n" +
    "REGRAS PARA A LISTA DE OBRIGATÓRIAS:\n" +
    " • DUAS ou TRÊS, nunca mais. São as colunas de uma tabela que a pessoa lê de relance para " +
    "comparar 35 fornecedores — com cinco exigências ninguém compara, e cada exigência a mais " +
    "reprova mais gente por detalhe.\n" +
    " • Escolha as que MAIS separam este produto dos parecidos. Se uma exigência é verdadeira " +
    "para quase todos os candidatos de uma busca por imagem, ela não decide nada e não deve entrar.\n" +
    " • Rótulo curto: 1 a 3 palavras (`item`), porque vira cabeçalho de coluna.\n" +
    " • Só o que, se faltar, faz o produto ser OUTRO — e portanto faz a conta mentir.\n" +
    " • Sempre inclua o TIPO/FUNÇÃO (ex.: 'par de brincos prontos, não componente avulso').\n" +
    " • Inclua QUANTIDADE quando o anúncio vende conjunto (par, kit de N) — custo de 1 peça " +
    "contra anúncio de 3 é o erro mais caro que existe aqui.\n" +
    " • Inclua MEDIDA quando o título traz (mm, cm, polegada): o mesmo desenho em tamanho " +
    "diferente é outro produto e a foto não denuncia.\n" +
    " • NÃO ponha como obrigatório: acabamento fino, brilho, textura do metal, perfil do fio " +
    "(chato x tubular), fundo/cenário da foto, marca do fornecedor. Isso é DESEJÁVEL.\n" +
    " • Material: obrigatório só quando muda o produto de categoria (prata 925 x plástico). " +
    "Banhado x folheado x aço dourado é DESEJÁVEL — para custo de importação são substitutos.\n" +
    " • Na dúvida entre obrigatória e desejável, escolha DESEJÁVEL.\n\n" +
    "Nada além do JSON.";
}

async function fichaDe(produto) {
  var dir = path.join(TMP, produto.id);
  fs.mkdirSync(dir, { recursive: true });
  var foto = path.join(dir, "alvo.webp");
  try { await baixar(produto.foto, foto); }
  catch (e) { return { id: produto.id, erro: "foto não baixou" }; }

  var bruto = await runClaude(promptDaFicha(produto.nome, foto));
  var j = extrairJson(bruto);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}

  if (!j || !Array.isArray(j.obrigatorias) || !j.obrigatorias.length) {
    return { id: produto.id, erro: "ficha vazia ou ilegível", resposta: String(bruto).trim().slice(0, 120) };
  }
  /* Teto de 3, e ele é o ponto do desenho, não uma economia: as obrigatórias
     viram COLUNAS de uma tabela de 35 linhas. Cinco colunas ninguém compara, e
     cada exigência a mais reprova mais candidatos por detalhe — que é como a
     conferência chegou a reprovar 35 de 35. Se o modelo mandar mais, ficam as
     três primeiras (ele as escreve em ordem de importância). */
  return {
    id: produto.id,
    ficha: {
      quando: new Date().toISOString(),
      modelo: MODELO,
      nome: produto.nome,
      oQueE: j.oQueE || null,
      obrigatorias: j.obrigatorias.slice(0, 3),
      desejaveis: Array.isArray(j.desejaveis) ? j.desejaveis.slice(0, 5) : []
    }
  };
}

async function emParalelo(itens, n, tarefa) {
  var prox = 0, out = [];
  async function w() { while (prox < itens.length) { var i = prox++; try { out[i] = await tarefa(itens[i]); } catch (e) { out[i] = { erro: e.message }; } } }
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, w));
  return out;
}

(async function () {
  var args = process.argv.slice(2);
  var fichas = lerJson(ARQ_FICHAS, {});

  if (args[0] === "--ver") {
    var f = fichas[args[1]];
    if (!f) { console.log("sem ficha para " + args[1]); process.exit(1); }
    console.log("\n" + f.nome + "\n" + "-".repeat(f.nome.length));
    console.log("é: " + (f.oQueE || "—") + "\n");
    console.log("OBRIGATÓRIO:");
    f.obrigatorias.forEach(function (o) { console.log("  • " + o.item + ": " + o.precisa + (o.porque ? "\n      (" + o.porque + ")" : "")); });
    if (f.desejaveis.length) {
      console.log("\ndesejável:");
      f.desejaveis.forEach(function (o) { console.log("  · " + o.item + ": " + o.preferir); });
    }
    process.exit(0);
  }

  var meli = lerJson(path.join(RAIZ, "dados", "fila", "meli.json"), { produtos: [] });
  var jobs = lerJson(path.join(RAIZ, "dados", "fila", "jobs.json"), []);
  var fotoDe = {};
  (Array.isArray(jobs) ? jobs : jobs.jobs || []).forEach(function (j) {
    var f = (j.fotos || [])[0]; if (f) fotoDe[j.id] = f;
  });

  var alvos = (meli.produtos || [])
    .filter(function (p) { return fotoDe[p.id]; })
    .map(function (p) { return { id: p.id, nome: p.nome, foto: fotoDe[p.id] }; });

  var pedidos = args.filter(function (a) { return /^MLB/i.test(a); });
  if (pedidos.length) alvos = alvos.filter(function (p) { return pedidos.indexOf(p.id) >= 0; });

  if (!alvos.length) { console.log("nada a fazer (sem produto com foto)."); process.exit(0); }

  fs.mkdirSync(TMP, { recursive: true });
  log(alvos.length + " produto(s) · modelo " + MODELO);
  var t0 = Date.now();

  var feitos = 0;
  var rs = await emParalelo(alvos, CONC, async function (p) {
    var r = await fichaDe(p);
    feitos++;
    /* A resposta crua já estava guardada em r.resposta e ia para o lixo: o log
       dizia "ficha vazia ou ilegível" sem nunca mostrar O QUE veio. Numa
       rodada de 59 produtos em que 15 falharam seguidas, isso é a diferença
       entre diagnosticar em um minuto e adivinhar. */
    if (r.erro) log("(" + feitos + "/" + alvos.length + ") " + p.id + " · " + r.erro +
      (r.resposta ? " · veio: " + JSON.stringify(r.resposta) : ""));
    else log("(" + feitos + "/" + alvos.length + ") " + p.id + " · " + r.ficha.obrigatorias.length +
      " obrigatória(s) · " + (r.ficha.oQueE || ""));
    return r;
  });

  var ok = 0;
  rs.forEach(function (r) { if (r && r.ficha) { fichas[r.id] = r.ficha; ok++; } });
  fs.mkdirSync(path.dirname(ARQ_FICHAS), { recursive: true });
  fs.writeFileSync(ARQ_FICHAS, JSON.stringify(fichas, null, 2), "utf8");
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}

  log(ok + " ficha(s) gravadas em dados/fila/fichas.json · " + ((Date.now() - t0) / 1000).toFixed(1) + "s");
  if (ok < alvos.length) log((alvos.length - ok) + " sem ficha — esses ficam sem conferência por características");
})();
