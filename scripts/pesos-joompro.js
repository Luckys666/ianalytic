/* ============================================================
   pesos-joompro.js — consolida o peso declarado na JoomPro

   O peso é capturado NA MESMA visita da caça de preços: o
   variantes.js grava candidato.pesoDeclarado em detalhes/<id>.json
   (parser em peso-parser.js — uma tacada só, sem reabrir página).
   Este script só consolida:

     1. lê o peso declarado do fornecedor ESCOLHIDO (ou, na falta,
        o menor declarado entre os candidatos do mesmo produto) em
        detalhes/ — offline, sem navegador;
     2. para produto que ficou sem peso, abre a página headless
        (sessão de scripts/sessao.json) e tenta lá — fallback para
        detalhes/ antigos, de antes da captura embutida;
     3. grava config/pesos.json na faixa de frete do pacote
        (peso × 1,3 + 50 g de embalagem), com fonte em _fontes.

   Peso ajustado à mão no painel (fonte "manual") NUNCA é
   sobrescrito. Fornecedor que não declara peso mantém o que
   estiver no arquivo (ou o padrão da memória de custos).

       node scripts/pesos-joompro.js           # consolida (+ fallback)
       node scripts/pesos-joompro.js --teste   # só o parser, offline
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Links = require("../nucleo/links.js");

var RAIZ = path.join(__dirname, "..");
var SESSAO = path.join(__dirname, "sessao.json");
var ARQ_PESOS = path.join(RAIZ, "config", "pesos.json");
var PesoParser = require("./peso-parser.js");

var PAUSA = 900;

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

function log(m) {
  console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m);
}

/* ─────────────  auto-teste do parser (offline)  ───────────── */

var AMOSTRAS = [
  ["Especificações do produto\nUso\nComputer headphones\nPeso\n260\nModo", 260],
  ["Uso\nMobile phone headset\nPeso\n50g\nModo de processamento", 50],
  ["Uso\nGeneral\nPeso\n0.24KG\nModo de processamento", 240],
  ["Comprimento do cabo: 1,15 metros\n\nPeso nu: 11g\n\nMaterial do fio: TPE", 11],
  ["caixa de papelão 54*32*53cm Peso da etiqueta macia é 14,8kg Etiqueta dura é 16,6kg Peso do conjunto único 160g Tamanho da caixa", 160],
  ["página sem peso nenhum\nProduto 5.0\nFornecedor 4.0", null]
];

function rodarTeste() {
  var erros = 0;
  AMOSTRAS.forEach(function (a, i) {
    var r = PesoParser.extrairPeso(a[0]);
    var obtido = r ? r.gramas : null;
    var ok = obtido === a[1];
    if (!ok) erros++;
    console.log((ok ? "  ok   " : "  ERRO ") + "amostra " + (i + 1) +
      " → " + obtido + (r ? " g (" + r.fonte + ")" : "") +
      (ok ? "" : " · esperado " + a[1]));
  });
  if (erros) { console.error(erros + " amostras falharam"); process.exit(1); }
  console.log("parser ok · " + AMOSTRAS.length + " amostras");
}

/* ─────────────  alvos e consolidação offline  ───────────── */

function alvos() {
  var escolhas = lerJson(path.join(RAIZ, "dados", "fila", "escolhas.json"));
  return escolhas.produtos.map(function (p) {
    var res = lerJson(path.join(RAIZ, "dados", "resultados", p.id + ".json"));
    var f = p.fornecedores[0];
    var cand = res.candidatos[f.indice];
    if (!cand) throw new Error(p.id + ": candidato #" + f.indice + " nao existe");
    return { id: p.id, nome: p.nome, indice: f.indice, url: Links.joompro(cand.url, p.id) };
  });
}

/* peso já capturado pelo variantes.js na caça de preços */
function pesoDosDetalhes(alvo) {
  var det;
  try { det = lerJson(path.join(RAIZ, "dados", "detalhes", alvo.id + ".json")); }
  catch (e) { return null; }

  var escolhido = null;
  var menor = null;
  (det.candidatos || []).forEach(function (c) {
    if (!c || !c.pesoDeclarado || !c.pesoDeclarado.gramas) return;
    if (c.indice === alvo.indice) escolhido = c.pesoDeclarado;
    if (menor === null || c.pesoDeclarado.gramas < menor.gramas) menor = c.pesoDeclarado;
  });

  /* candidatos do mesmo produto são a mesma família de fábrica —
     na falta do escolhido, qualquer declarado serve de âncora */
  return escolhido || menor;
}

function anotar(arq, alvo, peso, origem) {
  var faixa = PesoParser.faixaPacote(peso.gramas);
  arq.pesos[alvo.id] = faixa;
  arq._fontes[alvo.id] = origem + " (" + peso.fonte + "): " + peso.gramas +
    " g → pacote faixa " + faixa + " kg";
  log(alvo.id + " · " + peso.gramas + " g (" + origem + ", " + peso.fonte +
    ") → faixa " + faixa + " kg · " + alvo.nome);
}

/* ─────────────  fallback: abrir a página de quem faltou  ───────────── */

/* A busca pelo binário virou nucleo/browser.js — este era o único script com
   fallback, e agora todos têm o mesmo (inclusive fora do Windows). */
function acharChrome() {
  return require("../nucleo/browser.js").exigirCaminho();
}

async function colherNaPagina(pendentes, arq) {
  var { chromium } = require("playwright-core");
  var estado = lerJson(SESSAO);

  var nav = await chromium.launch({ executablePath: acharChrome(), headless: true });
  var ctx = await nav.newContext({ storageState: estado, viewport: { width: 1400, height: 950 } });

  for (var i = 0; i < pendentes.length; i++) {
    var alvo = pendentes[i];
    var pagina = await ctx.newPage();
    try {
      await pagina.goto(alvo.url, { waitUntil: "domcontentloaded", timeout: 45000 });
      /* a página é SSR parcial: as especificações chegam depois */
      await pagina.waitForFunction(function () {
        return document.body && document.body.innerText.indexOf("Especifica") !== -1;
      }, { timeout: 20000 }).catch(function () { /* segue com o que tiver */ });

      var texto = await pagina.evaluate(function () { return document.body.innerText; });
      var peso = PesoParser.extrairPeso(texto);

      if (peso) {
        anotar(arq, alvo, peso, "joompro");
      } else {
        if (!arq._fontes[alvo.id]) {
          arq._fontes[alvo.id] = "estimativa por tipo (fornecedor não declara peso)";
        }
        log(alvo.id + " · fornecedor não declara peso · " + alvo.nome);
      }
    } catch (e) {
      log(alvo.id + " · falhou: " + e.message);
    }
    await pagina.close();
    await new Promise(function (r) { setTimeout(r, PAUSA); });
  }

  await nav.close();
}

/* ─────────────  principal  ───────────── */

async function principal() {
  var lista = alvos();

  var arq = { _nota: "", pesos: {}, _fontes: {} };
  try { arq = lerJson(ARQ_PESOS); } catch (e) { /* primeiro uso */ }
  arq.pesos = arq.pesos || {};
  arq._fontes = arq._fontes || {};

  var pendentes = [];

  lista.forEach(function (alvo) {
    /* ajuste manual do painel manda — consolidação nunca passa por cima */
    if (/^manual/.test(arq._fontes[alvo.id] || "")) {
      log(alvo.id + " · peso manual no painel, mantido");
      return;
    }
    var peso = pesoDosDetalhes(alvo);
    if (peso) anotar(arq, alvo, peso, "variantes");
    else pendentes.push(alvo);
  });

  if (pendentes.length) {
    if (fs.existsSync(SESSAO)) {
      log(pendentes.length + " produtos sem peso em detalhes/ — abrindo as páginas");
      await colherNaPagina(pendentes, arq);
    } else {
      log(pendentes.length + " produtos sem peso em detalhes/ e SEM scripts/sessao.json — " +
        "ficam na estimativa/valor atual (rode extrair-sessao.js para o fallback)");
      pendentes.forEach(function (alvo) {
        if (!arq._fontes[alvo.id]) {
          arq._fontes[alvo.id] = "estimativa por tipo (sem peso em detalhes/ e sem sessão)";
        }
      });
    }
  }

  fs.writeFileSync(ARQ_PESOS, JSON.stringify(arq, null, 2), "utf8");
  var comFonte = lista.filter(function (a) {
    return /^(variantes|joompro)/.test(arq._fontes[a.id] || "");
  }).length;
  log("config/pesos.json gravado · " + comFonte + " de " + lista.length +
    " produtos com peso declarado na JoomPro");
}

if (process.argv.indexOf("--teste") !== -1) {
  rodarTeste();
} else {
  principal().catch(function (e) {
    console.error("erro: " + e.message);
    process.exit(1);
  });
}
