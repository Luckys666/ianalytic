/* ============================================================
   conferir-candidatos.js — mede cada candidato contra a FICHA do produto

       node scripts/conferir-candidatos.js [MLB... | --todos]

   Substitui o veredito fechado do refinar-visao.js (MATCH/DIFF) por uma
   conferência item a item: para cada candidato, QUAIS características
   obrigatórias batem, quais não batem e quais não dá para ver na foto.

   O QUE ISSO MUDA NA PRÁTICA
   Antes: "35 de 35 reprovados" — sem como saber se o critério estava certo.
   Agora: "reprovado porque não é um par e o aro não é vazado" — e dá para
   discordar, corrigir a ficha e rodar de novo. O motivo vai junto para o card,
   então o cliente vê por que aquele fornecedor de R$ 0,80 não vale.

   A ESCOLHA FICA ÓBVIA
   Quem tem TODAS as obrigatórias entra na disputa; entre esses, ganha o mais
   barato. Preço deixa de ser critério de identidade e volta a ser o que é:
   critério de compra, aplicado só depois que o produto está certo.

   CONTROLE
   Antes de julgar candidato, o script confere o PRÓPRIO ALVO contra a própria
   ficha. O alvo tem que passar em todas as obrigatórias — a ficha foi escrita
   a partir dele. Se não passa, ou a ficha está mal formada ou o modelo não
   está enxergando a imagem, e qualquer veredito depois seria invenção. É o
   mesmo princípio do controle do refinar-visao.js, mais forte: aqui o teste
   cobre a ficha também, não só a visão.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Visao = require("../nucleo/visao.js");

var Regras = require("../nucleo/regras.js");
var MODELO = Regras.modeloVisao();
var RAIZ = path.join(__dirname, "..");
var SAIDA = path.join(RAIZ, "dados", "resultados");
var TMP = path.join(RAIZ, ".conferir-tmp");
var BATCH = parseInt(process.env.JOOM_CONF_BATCH, 10) || 8;
var CONC = parseInt(process.env.JOOM_CONF_CONC, 10) || 6;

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

async function baixar(url, dest) {
  if (!/^https?:\/\//i.test(url)) {
    fs.copyFileSync(path.isAbsolute(url) ? url : path.join(RAIZ, url), dest);
    return;
  }
  var r = await fetch(url);
  if (!r.ok) throw new Error("img " + r.status);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

/* A lista de exigências numerada — a mesma no controle e na conferência, para
   os números significarem a mesma coisa nos dois. */
function exigencias(ficha) {
  return ficha.obrigatorias.map(function (o, i) {
    return "  " + (i + 1) + ". " + o.item + " — precisa ser: " + o.precisa;
  }).join("\n");
}

function promptConferencia(ficha, alvoFile, pares) {
  return "Um lojista vende este produto no Mercado Livre:\n" +
    "  " + ficha.nome + "\n" +
    "  em resumo: " + (ficha.oQueE || "—") + "\n" +
    "  foto do anúncio: " + alvoFile + "\n\n" +
    "Para um fornecedor servir de origem para ESTE anúncio, ele precisa cumprir TODAS estas " +
    "exigências:\n" + exigencias(ficha) + "\n\n" +
    "Não são exigências (não reprove por causa disso): acabamento, brilho, textura, perfil do " +
    "fio, tipo exato de banho, fundo e cenário da foto, ângulo, iluminação, quantidade mostrada " +
    "na foto de catálogo.\n\n" +
    "Abra a foto do anúncio e a de cada candidato abaixo. Para CADA candidato responda uma " +
    "linha, exatamente neste formato, sem mais nada:\n" +
    "#<indice> FALHA=[números das exigências que ele NÃO cumpre] DUVIDA=[números que a foto não " +
    "permite julgar] NOTA=<até 8 palavras, só se houver falha>\n\n" +
    "Se cumprir tudo: FALHA=[] DUVIDA=[] NOTA=\n" +
    "Julgue pela foto e pelo que ela deixa ver. Não invente o que não dá para ver — para isso " +
    "existe DUVIDA.\n\n" +
    "Candidatos:\n" + pares;
}

/* Uma linha por candidato: #3 FALHA=[1,4] DUVIDA=[] NOTA=... */
function lerVeredito(txt) {
  var out = {};
  String(txt).split("\n").forEach(function (linha) {
    var m = linha.match(/#\s*(\d+)\s*FALHA\s*=\s*\[([0-9,\s]*)\]\s*DUVIDA\s*=\s*\[([0-9,\s]*)\](?:\s*NOTA\s*=\s*(.*))?/i);
    if (!m) return;
    function ns(s) {
      return String(s).split(",").map(function (x) { return parseInt(x, 10); })
        .filter(function (x) { return !isNaN(x); });
    }
    out[parseInt(m[1], 10)] = {
      falha: ns(m[2]),
      duvida: ns(m[3]),
      nota: (m[4] || "").trim().slice(0, 80)
    };
  });
  return out;
}

async function conferirProduto(id, fichas) {
  var arq = path.join(SAIDA, id + ".json");
  var ficha = fichas[id];
  if (!ficha) return { id: id, pulado: "sem ficha" };
  if (!fs.existsSync(arq)) return { id: id, pulado: "sem resultado" };

  var res = lerJson(arq, null);
  if (!res) return { id: id, pulado: "resultado ilegível" };
  (res.candidatos || []).forEach(function (c, i) { if (c.indice == null) c.indice = i; });

  var cands = (res.candidatos || []).filter(function (c) { return !c.cortado && c.img; });
  if (!cands.length) return { id: id, pulado: "sem candidato com imagem" };

  /* A FOTO DO ALVO VEM DO RESULTADO, e o jobs.json é só o plano B.
     Ela morava só na fila — um arquivo que a PRÓXIMA busca sobrescreve. Em
     28/08/2026 uma busca por foto rodou enquanto a conferência estava no meio:
     o jobs.json passou de 60 produtos para 1, e os 58 seguintes saíram com
     "sem foto do alvo". Vinte minutos de fichas escritas e zero candidatos
     conferidos — a etapa cara rodou inteira e a que decide não rodou.

     O `res.fotoAlvo` é gravado pela coleta junto dos candidatos, no arquivo
     que ninguém sobrescreve enquanto ele existir. A fila continua valendo para
     resultados gravados antes desta mudança. */
  var alvoUrl = res.fotoAlvo || null;
  if (!alvoUrl) {
    var jobs = lerJson(path.join(RAIZ, "dados", "fila", "jobs.json"), []);
    (Array.isArray(jobs) ? jobs : jobs.jobs || []).forEach(function (j) {
      if (j.id === id) alvoUrl = (j.fotos || [])[0];
    });
  }
  if (!alvoUrl) return { id: id, pulado: "sem foto do alvo" };

  var dir = path.join(TMP, id);
  fs.mkdirSync(dir, { recursive: true });
  var alvoFile = path.join(dir, "alvo.webp");
  try { await baixar(alvoUrl, alvoFile); } catch (e) { return { id: id, pulado: "alvo não baixou" }; }

  /* CONTROLE: o alvo contra a própria ficha. Tem que passar em tudo.

     POR QUE ELE TENTA MAIS DE UMA VEZ
     O controle é a pergunta cuja resposta certa já se sabe: o anúncio tem que
     cumprir a ficha que foi escrita a partir dele mesmo. Por isso uma resposta
     ILEGÍVEL aqui não é um veredito — é uma chamada que deu errado.

     E ela custa caro: reprovar o controle descarta o produto INTEIRO, com os
     13 a 33 candidatos dele. Medido em 24/08/2026, com o CLI sob paralelismo:
     numa rodada de 37 produtos, 15 caíram em "a conferência não respondeu no
     formato pedido" — 40% do trabalho jogado fora por uma chamada só, e a
     chamada seguinte, idêntica, costuma responder.

     Repetir o controle custa uma chamada; não repetir custa o produto. O que
     NÃO se repete é o controle que respondeu no formato e REPROVOU: aí a ficha
     está exigente demais para o próprio anúncio, e insistir só gastaria a
     conta para ouvir a mesma coisa. Esse caso continua descartando o produto,
     que é o certo — ver o cabeçalho deste arquivo. */
  var TENTATIVAS_CTL = 2;
  var ctl = null, v0 = null;
  for (var tent = 0; tent < TENTATIVAS_CTL; tent++) {
    ctl = lerVeredito(await runClaude(promptConferencia(ficha, alvoFile, "0: " + alvoFile)));
    v0 = ctl[0];
    if (v0) break;                 /* respondeu no formato: reprovado ou não, é veredito */
  }
  if (!v0 || v0.falha.length) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
    return {
      id: id,
      controleFalhou: v0
        ? "o próprio anúncio reprovou nas exigências " + v0.falha.join(", ") + " da ficha dele"
        : "a conferência não respondeu no formato pedido"
    };
  }

  await Promise.all(cands.map(function (c) {
    var f = path.join(dir, "c" + String(c.indice).padStart(3, "0") + ".webp");
    c._f = f;
    var url = (c.img || "").replace(/_100_100|_100_96|_149_200/, "_400_400");
    return baixar(url, f).catch(function () { c._f = null; });
  }));
  var comImg = cands.filter(function (c) { return c._f && fs.existsSync(c._f); });
  if (!comImg.length) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} return { id: id, pulado: "imagens não baixaram" }; }

  var lotes = [];
  for (var i = 0; i < comImg.length; i += BATCH) lotes.push(comImg.slice(i, i + BATCH));
  var respostas = await Promise.all(lotes.map(function (grupo) {
    var pares = grupo.map(function (c) { return c.indice + ": " + c._f; }).join("\n");
    return runClaude(promptConferencia(ficha, alvoFile, pares)).then(lerVeredito);
  }));

  var vereditos = {};
  respostas.forEach(function (r) { Object.keys(r).forEach(function (k) { vereditos[k] = r[k]; }); });

  var aprovados = 0, reprovados = 0, semResposta = 0;
  var nomes = ficha.obrigatorias.map(function (o) { return o.item; });
  (res.candidatos || []).forEach(function (c) {
    var v = vereditos[c.indice];
    if (!v) { if (comImg.indexOf(c) >= 0) semResposta++; return; }
    var passou = v.falha.length === 0;
    c.visaoMatch = passou;                     /* compatível com quem já lia isto */
    c.visaoPor = MODELO;
    c.conferencia = {
      /* por NOME, não por número: um dia a ficha muda de ordem e o registro
         antigo passaria a apontar para outra exigência */
      falhou: v.falha.map(function (n) { return nomes[n - 1] || ("#" + n); }).filter(Boolean),
      duvida: v.duvida.map(function (n) { return nomes[n - 1] || ("#" + n); }).filter(Boolean),
      nota: v.nota || null,
      de: nomes.length
    };
    delete c._f;
    if (passou) aprovados++; else reprovados++;
  });
  (res.candidatos || []).forEach(function (c) { delete c._f; });

  res.conferenciaFicha = {
    quando: new Date().toISOString(),
    modelo: MODELO,
    exigencias: nomes,
    aprovados: aprovados,
    reprovados: reprovados,
    semResposta: semResposta
  };
  fs.writeFileSync(arq, JSON.stringify(res, null, 2), "utf8");
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  return { id: id, aprovados: aprovados, reprovados: reprovados, total: comImg.length };
}

async function emParalelo(itens, n, tarefa) {
  var prox = 0, out = [];
  async function w() { while (prox < itens.length) { var i = prox++; try { out[i] = await tarefa(itens[i]); } catch (e) { out[i] = { erro: e.message }; } } }
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, w));
  return out;
}

(async function () {
  var args = process.argv.slice(2);
  var fichas = lerJson(path.join(RAIZ, "dados", "fila", "fichas.json"), {});
  if (!Object.keys(fichas).length) {
    console.log("sem fichas. rode antes: node scripts/ficha-produto.js");
    process.exit(1);
  }

  var ids = args.filter(function (a) { return /^MLB/i.test(a); });
  if (!ids.length) ids = Object.keys(fichas);

  fs.mkdirSync(TMP, { recursive: true });
  log(ids.length + " produto(s) · modelo " + MODELO + " · lotes de " + BATCH);
  var t0 = Date.now();

  var feitos = 0;
  var rs = await emParalelo(ids, CONC, async function (id) {
    var r = await conferirProduto(id, fichas);
    feitos++;
    var pre = "(" + feitos + "/" + ids.length + ") " + id + " · ";
    if (r.controleFalhou) log(pre + "CONTROLE FALHOU: " + r.controleFalhou + " · nada gravado");
    else if (r.pulado) log(pre + "pulado (" + r.pulado + ")");
    else log(pre + r.aprovados + " passam em tudo · " + r.reprovados + " reprovados · de " + r.total);
    return r;
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  var comControleRuim = rs.filter(function (r) { return r && r.controleFalhou; }).length;
  log("conferência em " + ((Date.now() - t0) / 1000).toFixed(1) + "s" +
    (comControleRuim ? " · " + comControleRuim + " produto(s) sem veredito (controle falhou)" : ""));
})();
