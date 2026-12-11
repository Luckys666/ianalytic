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
var FichaRegra = require("../nucleo/ficha-regra.js");

var Regras = require("../nucleo/regras.js");
var Medida = require("./medida-parser.js");
var Kit = require("./kit-parser.js");
/* O MODELO DA FICHA (rodada 2 dos cortes, 13/11/2026). A ficha é do modelo
   da visão (Haiku por padrão desde a rodada 3, ver modeloVisao no
   nucleo/regras.js; com o Fable custava US$ 0,08 a 0,16 cada).
   JOOM_MODELO_FICHA troca só esta etapa. */
var MODELO = (function () {
  var m = process.env.JOOM_MODELO_FICHA;
  return m && Visao.modeloAceito(m) ? m : Regras.modeloVisao();
})();
var RAIZ = path.join(__dirname, "..");
var ARQ_FICHAS = path.join(RAIZ, "dados", "fila", "fichas.json");
var TMP = path.join(RAIZ, ".ficha-tmp");
var CONC = parseInt(process.env.JOOM_FICHA_CONC, 10) || 4;

function log(m) { console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m); }
function lerJson(p, padrao) {
  try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }
  catch (e) { return padrao; }
}

function runClaude(prompt, rotulo) {
  /* a chamada mora em nucleo/visao.js: era esta funcao copiada em tres
     scripts, e nenhuma tinha timeout — em 13/08/2026 o claude -p parou de
     responder e a esteira ficou 20 min pendurada no primeiro produto. */
  return Visao.runClaude(prompt, MODELO, rotulo);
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

/* O QUE O ANÚNCIO JÁ DIZ SEM IA (rodada 2 dos cortes): a medida e a
   quantidade por venda saem do título pelos mesmos leitores que a conta usa
   (medida-parser e kit-parser), e a categoria vem da coleta. Vão no pedido
   como fatos, para o modelo não precisar deduzi-los — e para a ficha não
   contradizer o que a conta vai usar. A ficha técnica do ML (marca, modelo,
   cor, material) NÃO entra: nesta máquina o /items e o /products de anúncio
   de terceiros respondem 403/401 sem token, e a marca do cubo da Pulse é o
   texto que o vendedor digitou ("ESCOVALIMPEZAELETRICACHUR"). */
function fatosDoAnuncio(nome, categoria) {
  var fatos = [];
  if (categoria) fatos.push("categoria no Mercado Livre: " + String(categoria).slice(0, 120));
  var m = Medida.doAnuncio(nome);
  if (m) fatos.push("medida declarada no título: " + (m.dimensoes && m.dimensoes.length > 1
    ? m.dimensoes.map(function (d) { return d.texto; }).join(" × ") : m.texto));
  var q = Kit.unidadesPorVenda(nome);
  if (q && q > 1) fatos.push("o anúncio entrega " + q + " unidades por venda");
  return fatos;
}

function promptDaFicha(nome, foto, categoria) {
  var fatos = fatosDoAnuncio(nome, categoria);
  return "Você está montando a FICHA de um produto que um lojista vende no Mercado Livre. " +
    "Essa ficha vai servir para decidir se um fornecedor chinês está oferecendo O MESMO PRODUTO " +
    "ou outro parecido — e a resposta define se a margem calculada é real ou fantasia.\n\n" +
    "TÍTULO DO ANÚNCIO: " + nome + "\n" +
    "FOTO DO ANÚNCIO: " + foto + "\n" +
    (fatos.length ? "JÁ SE SABE (lido do anúncio, não precisa deduzir): " + fatos.join("; ") + "\n" : "") + "\n" +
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
  /* FICHA POR REGRA — SÓ COM A CHAVE (corte 4, 13/11/2026; ver
     nucleo/ficha-regra.js). JOOM_FICHA_POR_REGRA=1 liga. Medida no conjunto
     de referência de 12–13/11 (Haiku com a ficha do Fable × Haiku com a ficha
     do título, nos mesmos 118 candidatos): a ficha do título deixou o modelo
     APROVAR o que o Fable reprovava em 24 casos, 3 deles no prata × dourado.
     A ficha escrita olhando a FOTO carrega o que separa o produto do parecido
     ("fatia triangular", "prata, não dourado", "cabo de 28 a 32 cm"), e o
     título não diz isso. Aprovar errado é margem falsa — fica no modelo. O que
     ficou ligado do corte 4 é a ficha GUARDADA por MLB (abaixo, no laço). */
  if (process.env.JOOM_FICHA_POR_REGRA === "1") {
    var regra = FichaRegra.fichaPorRegra(produto.nome);
    if (regra) {
      return { id: produto.id, porRegra: true, ficha: {
        quando: new Date().toISOString(), modelo: "regra", nome: produto.nome,
        oQueE: regra.oQueE, obrigatorias: regra.obrigatorias, desejaveis: regra.desejaveis } };
    }
  }

  var dir = path.join(TMP, produto.id);
  fs.mkdirSync(dir, { recursive: true });
  var foto = path.join(dir, "alvo.webp");
  try { await baixar(produto.foto, foto); }
  catch (e) { return { id: produto.id, erro: "foto não baixou" }; }

  var bruto = await runClaude(promptDaFicha(produto.nome, foto, produto.categoria), { etapa: "ficha", produto: produto.id, enxuto: true });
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

/* Ver "AS FICHAS DA BUSCA EM LOTE" no laço principal. Devolve { id: r } só
   dos produtos que voltaram com ficha bem formada. */
var TAM_LOTE = (function () {
  var v = process.env.JOOM_FICHA_LOTE;
  if (v === "0") return 0;
  var n = parseInt(v, 10);
  return n > 0 ? n : 15;
})();
async function fichasEmLote(alvos) {
  var out = {};
  if (!TAM_LOTE || alvos.length < 2) return out;
  var Folha = require("../nucleo/folha-de-contato.js");
  var Lote = require("../nucleo/lote-ia.js");
  var dir = path.join(TMP, "lote");
  fs.mkdirSync(dir, { recursive: true });
  var comFoto = [];
  /* no máximo CONC downloads ao mesmo tempo, como a ficha por produto
     (revisão do PR #164: com Promise.all eram TODOS de uma vez — 60 numa
     busca de 60 produtos, cada um inteiro na memória) */
  await emParalelo(alvos, CONC, function (p) {
    var f = path.join(dir, p.id + ".webp");
    return baixar(p.foto, f).then(function () { comFoto.push({ p: p, foto: f }); }, function () { /* vai sozinho */ });
  });
  comFoto.sort(function (a, b) { return alvos.indexOf(a.p) - alvos.indexOf(b.p); });
  try {
    for (var i = 0; i < comFoto.length; i += TAM_LOTE) {
      var grupo = comFoto.slice(i, i + TAM_LOTE);
      if (grupo.length < 2) break;              /* um só: a ficha por produto */
      var folhas = await Folha.montar({ saida: path.join(dir, "fichas-" + i + ".jpg"), lado: 320,
        celulas: grupo.map(function (g, j) { return { rotulo: "P" + (j + 1), arquivo: g.foto, destaque: true }; }) });
      var pedido = grupo.map(function (g, j) {
        return { rot: "P" + (j + 1), nome: g.p.nome, fatos: fatosDoAnuncio(g.p.nome, g.p.categoria) };
      });
      var lidas = Lote.lerFicha(await runClaude(Lote.promptFicha(pedido, folhas.folhas.map(function (f) { return f.arquivo; })),
        { etapa: "ficha", produto: "lote", itens: grupo.length, enxuto: true }));
      grupo.forEach(function (g, j) {
        var l = lidas["P" + (j + 1)];
        if (!l) return;
        out[g.p.id] = { id: g.p.id, ficha: { quando: new Date().toISOString(), modelo: MODELO, nome: g.p.nome,
          oQueE: l.oQueE, obrigatorias: l.obrigatorias, desejaveis: l.desejaveis, emLote: true } };
      });
    }
  } catch (e) {
    console.error("aviso: as fichas em lote não saíram (" + String(e && e.message || e).split("\n")[0].slice(0, 160) +
      "); seguem uma por produto.");
  } finally {
    try { await Folha.fechar(); } catch (e) {}
  }
  return out;
}

async function emParalelo(itens, n, tarefa) {
  var prox = 0, out = [];
  async function w() { while (prox < itens.length) { var i = prox++; try { out[i] = await tarefa(itens[i]); } catch (e) { out[i] = { erro: e.message }; } } }
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, w));
  return out;
}

/* as peças que o conjunto de referência (e as travas) usam sem rodar a esteira */
module.exports = { promptDaFicha: promptDaFicha, fatosDoAnuncio: fatosDoAnuncio, extrairJson: extrairJson, MODELO: MODELO };
if (require.main !== module) return;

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
    .map(function (p) { return { id: p.id, nome: p.nome, foto: fotoDe[p.id], categoria: p.categoria || null }; });

  var pedidos = args.filter(function (a) { return /^MLB/i.test(a); });
  if (pedidos.length) alvos = alvos.filter(function (p) { return pedidos.indexOf(p.id) >= 0; });

  /* A FICHA FICA GUARDADA POR MLB (corte 4): o mesmo anúncio numa busca
     seguinte não ganha ficha nova — ela é sobre o anúncio, não sobre a busca.
     --refazer escreve de novo. */
  var refazer = args.indexOf("--refazer") >= 0;
  var jaTinham = 0;
  if (!refazer) alvos = alvos.filter(function (p) {
    var f = fichas[p.id];
    var vale = f && Array.isArray(f.obrigatorias) && f.obrigatorias.length && f.nome === p.nome;
    if (vale) jaTinham++;
    return !vale;
  });
  if (jaTinham) log(jaTinham + " produto(s) já tinham ficha guardada (dados/fila/fichas.json) — reaproveitadas");

  if (!alvos.length) { console.log("nada a fazer (sem produto com foto que precise de ficha nova)."); process.exit(0); }

  fs.mkdirSync(TMP, { recursive: true });
  log(alvos.length + " produto(s) · modelo " + MODELO);
  var t0 = Date.now();

  /* AS FICHAS DA BUSCA EM LOTE (rodada 3 dos cortes, 14/11/2026): as fotos dos
     anúncios numa folha de contato (P1, P2...) e os títulos numa tabela, UMA
     chamada para até JOOM_FICHA_LOTE produtos (padrão 15). Medido no conjunto
     de referência (15 produtos, Haiku): US$ 0,0049 numa chamada, contra
     US$ 0,0186 em 15. Quem não voltou da chamada em lote (resposta sem ele,
     foto que não baixou, folha que não desenhou) cai na ficha por produto,
     logo abaixo — o lote nunca deixa produto sem ficha que antes teria. */
  var doLote = process.env.JOOM_FICHA_POR_REGRA === "1" ? {} : await fichasEmLote(alvos);
  var nLote = Object.keys(doLote).length;
  if (nLote) log(nLote + " ficha(s) escritas em lote");

  var feitos = nLote;
  var rs = Object.keys(doLote).map(function (id) { return doLote[id]; });
  rs = rs.concat(await emParalelo(alvos.filter(function (p) { return !doLote[p.id]; }), CONC, async function (p) {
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
  }));

  var ok = 0, porRegra = 0;
  rs.forEach(function (r) { if (r && r.ficha) { fichas[r.id] = r.ficha; ok++; if (r.porRegra) porRegra++; } });
  fs.mkdirSync(path.dirname(ARQ_FICHAS), { recursive: true });
  fs.writeFileSync(ARQ_FICHAS, JSON.stringify(fichas, null, 2), "utf8");
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}

  log(ok + " ficha(s) gravadas em dados/fila/fichas.json (" + porRegra + " pelo título, sem IA) · " + ((Date.now() - t0) / 1000).toFixed(1) + "s");
  if (ok < alvos.length) log((alvos.length - ok) + " sem ficha — esses ficam sem conferência por características");
})();
