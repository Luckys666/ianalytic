/* ============================================================
   testar-quality-gates.js — TRAVA: os portões de qualidade continuam de pé

       node scripts/testar-quality-gates.js

   POR QUE ESTA TRAVA EXISTE
   Os quality gates do time (16/10/2026) moram em três peças: o documento dos
   portões, os revisores em .claude/agents/ e o banco de provas que mede os
   revisores. As três quebram caladas: um revisor que ganha a ferramenta Edit
   deixa de ser só leitura e ninguém nota; um item renumerado no checklist faz
   o gabarito apontar para um item que não existe, e o banco passa a medir
   nada; um export-ignore apagado leva o banco (com nomes e caminhos da
   oficina) para o pacote de quem baixa.

   O QUE ELA CONFERE
   1. cada revisor existe, tem o nome do arquivo, só ferramentas de leitura,
      checklist numerado sem buraco nem repetição, e pede o veredito no formato
      que o script de revisão do time lê;
   2. cada linha do gabarito aponta para um caso que existe e para itens que
      existem no checklist daquele revisor; caso de defeito tem item, limpo não;
   3. o documento dos portões cita os três revisores e o banco;
   4. o que é do time está export-ignore (documento, banco, revisar.js).
   E prova a si mesma: cada detector reprova um exemplo estragado antes de
   aprovar o de verdade (memória "trava que passa verde no teste negativo").

   NO PACOTE
   O documento dos portões, o banco e os revisores não acompanham o pacote
   (são do repositório de desenvolvimento). Sem eles, a trava passa AVISANDO
   que não mediu nada — como a testar-permissoes.
   ============================================================ */
"use strict";

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var AGENTES = path.join(RAIZ, ".claude", "agents");
var BANCO = path.join(RAIZ, "docs", "regras", "banco-de-provas");
var DOC = path.join(RAIZ, "docs", "regras", "quality-gates.md");
/* Os caminhos do time montados em pedaços: este arquivo vai no pacote, e eles
   não (são do repositório de desenvolvimento, não acompanham o pacote). */
var CAM_DOC = ["docs", "regras", "quality-gates.md"].join("/");
var CAM_BANCO = ["docs", "regras", "banco-de-provas"].join("/");
var CAM_REVISAR = ["scripts", "revisar.js"].join("/");
var CLAUDE_SETTINGS = "settings" + ".json";   /* só um nome, para o exemplo do detector */

var REVISORES = {
  bugs: { arquivo: "revisor-bugs-ianalytic", prefixo: "B" },
  regras: { arquivo: "revisor-regras-ianalytic", prefixo: "R" },
  texto: { arquivo: "revisor-texto-ianalytic", prefixo: "T" }
};
/* Sem Bash: um comando de Bash leu a isca de sessão por fora do deny
   (17/10/2026). Leitura é Read, Grep e Glob. */
var SO_LEITURA = ["Read", "Grep", "Glob"];

var falhas = 0;
function conferir(nome, ok, detalhe) {
  if (ok) { console.log("  ok   " + nome); return; }
  falhas++;
  console.log("  FALHOU " + nome + (detalhe ? " — " + detalhe : ""));
}

/* ---------- detectores (puros, para poderem ser provados) ---------- */

function frontmatter(texto) {
  var m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(texto);
  if (!m) return null;
  var campos = {};
  m[1].split(/\r?\n/).forEach(function (l) {
    var k = /^(\w+):\s*(.*)$/.exec(l);
    if (k) campos[k[1]] = k[2].trim();
  });
  return campos;
}

/* O que há de errado com um revisor. [] = nada. */
function problemasDoRevisor(texto, esperado) {
  var p = [];
  var fm = frontmatter(texto);
  if (!fm) return ["sem frontmatter"];
  if (fm.name !== esperado.arquivo) p.push("name '" + fm.name + "' não é '" + esperado.arquivo + "'");
  var tools = String(fm.tools || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  if (!tools.length) p.push("sem a lista de ferramentas (herdaria todas, inclusive Edit e Write)");
  tools.forEach(function (t) { if (SO_LEITURA.indexOf(t) < 0) p.push("ferramenta que escreve ou age: " + t); });
  var ids = itensDoChecklist(texto, esperado.prefixo);
  if (!ids.length) p.push("checklist sem itens " + esperado.prefixo + "NN");
  for (var i = 0; i < ids.length; i++) {
    if (ids[i] !== i + 1) { p.push("checklist com buraco ou repetição perto de " + esperado.prefixo + pad(i + 1)); break; }
  }
  ["VEREDITO: APROVADO", "VEREDITO: REPROVADO", "REPROVADO até conferir", "banco-de-provas"].forEach(function (s) {
    if (texto.indexOf(s) < 0) p.push("não menciona '" + s + "'");
  });
  return p;
}

/* Os itens DEFINIDOS (em negrito, no começo de um item de lista), em ordem. */
function itensDoChecklist(texto, prefixo) {
  var re = new RegExp("^- \\*\\*" + prefixo + "(\\d{2})\\b", "gm");
  var ids = [], m;
  while ((m = re.exec(texto))) ids.push(parseInt(m[1], 10));
  return ids;
}

function pad(n) { return (n < 10 ? "0" : "") + n; }

function lerGabarito(texto) {
  var linhas = [];
  texto.split(/\r?\n/).forEach(function (l) {
    var m = /^\|\s*([pl]\d{2})\s*\|\s*(\w+)\s*\|\s*(\w+)\s*\|\s*([^|]*)\|/.exec(l);
    if (m) linhas.push({ caso: m[1], revisor: m[2], tipo: m[3], itens: (m[4].match(/\b[BRT]\d{2}\b/g) || []) });
  });
  return linhas;
}

/* O que há de errado com o gabarito, dado o que existe. */
function problemasDoGabarito(linhas, casosQueExistem, itensPorRevisor) {
  var p = [];
  if (!linhas.length) p.push("gabarito sem linhas");
  var vistos = {};
  linhas.forEach(function (g) {
    var chave = g.caso + "/" + g.revisor;
    if (vistos[chave]) p.push(chave + " repetido");
    vistos[chave] = true;
    if (casosQueExistem.indexOf(g.caso) < 0) p.push(g.caso + ": caso sem .patch");
    var r = REVISORES[g.revisor];
    if (!r) { p.push(chave + ": revisor desconhecido '" + g.revisor + "'"); return; }
    if (g.tipo !== "defeito" && g.tipo !== "limpo") p.push(chave + ": tipo '" + g.tipo + "'");
    if (g.tipo === "defeito" && !g.itens.length) p.push(chave + ": defeito sem item esperado");
    if (g.tipo === "limpo" && g.itens.length) p.push(chave + ": limpo com item esperado");
    g.itens.forEach(function (it) {
      if (it.charAt(0) !== r.prefixo) p.push(chave + ": " + it + " não é item do revisor de " + g.revisor);
      else if ((itensPorRevisor[g.revisor] || []).indexOf(parseInt(it.slice(1), 10)) < 0) p.push(chave + ": " + it + " não existe no checklist");
    });
  });
  Object.keys(REVISORES).forEach(function (r) {
    var temDefeito = linhas.some(function (g) { return g.revisor === r && g.tipo === "defeito"; });
    var temLimpo = linhas.some(function (g) { return g.revisor === r && g.tipo === "limpo"; });
    if (!temDefeito) p.push("o revisor de " + r + " não tem caso de defeito no banco");
    if (!temLimpo) p.push("o revisor de " + r + " não tem caso limpo no banco");
  });
  return p;
}

/* Linhas export-ignore de um .gitattributes. */
function exportIgnore(texto) {
  return texto.split(/\r?\n/).map(function (l) { return l.trim(); })
    .filter(function (l) { return /\sexport-ignore\s*$/.test(l); })
    .map(function (l) { return l.split(/\s+/)[0]; });
}

/* ---------- 0. a trava prova a si mesma ---------- */
console.log("trava dos quality gates — os portões continuam de pé\n");
console.log("os detectores reprovam o que prometem reprovar:");

var revisorBom = "---\nname: revisor-bugs-ianalytic\ntools: Read, Grep, Glob\n---\n" +
  "- **B01 um** x\n- **B02 dois** y\nVEREDITO: APROVADO VEREDITO: REPROVADO REPROVADO até conferir banco-de-provas\n";
conferir("revisor de exemplo bom passa", problemasDoRevisor(revisorBom, REVISORES.bugs).length === 0,
  problemasDoRevisor(revisorBom, REVISORES.bugs).join("; "));
conferir("revisor com Bash reprova",
  problemasDoRevisor(revisorBom.replace("tools: Read, Grep, Glob", "tools: Read, Grep, Glob, Bash"), REVISORES.bugs).length > 0);
conferir("revisor com Edit reprova",
  problemasDoRevisor(revisorBom.replace("tools: Read, Grep, Glob", "tools: Read, Grep, Glob, Edit"), REVISORES.bugs).length > 0);
conferir("revisor sem lista de ferramentas reprova",
  problemasDoRevisor(revisorBom.replace("tools: Read, Grep, Glob\n", ""), REVISORES.bugs).length > 0);
conferir("checklist com buraco (B01, B03) reprova",
  problemasDoRevisor(revisorBom.replace("**B02", "**B03"), REVISORES.bugs).length > 0);
conferir("revisor sem o formato do veredito reprova",
  problemasDoRevisor(revisorBom.replace(/VEREDITO: REPROVADO /, ""), REVISORES.bugs).length > 0);

var itensDeExemplo = { bugs: [1, 2], regras: [1], texto: [1] };
var gabBom = lerGabarito("| p01 | bugs | defeito | B01 | x |\n| l01 | bugs | limpo | | x |\n" +
  "| p01 | regras | defeito | R01 | x |\n| l01 | regras | limpo | | x |\n| p02 | texto | defeito | T01 | x |\n| l01 | texto | limpo | | x |\n");
conferir("gabarito de exemplo bom passa", problemasDoGabarito(gabBom, ["p01", "p02", "l01"], itensDeExemplo).length === 0,
  problemasDoGabarito(gabBom, ["p01", "p02", "l01"], itensDeExemplo).join("; "));
conferir("gabarito apontando item que não existe (B09) reprova",
  problemasDoGabarito(lerGabarito("| p01 | bugs | defeito | B09 | x |"), ["p01"], itensDeExemplo).length > 0);
conferir("gabarito com caso sem .patch reprova",
  problemasDoGabarito(gabBom, ["p01", "l01"], itensDeExemplo).length > 0);
conferir("defeito sem item esperado reprova",
  problemasDoGabarito(lerGabarito("| p01 | bugs | defeito | | x |"), ["p01"], itensDeExemplo).length > 0);
conferir("item de outro revisor (R01 no de bugs) reprova",
  problemasDoGabarito(lerGabarito("| p01 | bugs | defeito | R01 | x |"), ["p01"], itensDeExemplo).length > 0);
conferir("export-ignore apagado não é contado",
  exportIgnore("docs/time export-ignore\n# docs/regras/banco-de-provas export-ignore\n").indexOf("docs/regras/banco-de-provas") < 0);

/* ---------- no pacote: não há o que medir ---------- */
var temDoc = fs.existsSync(DOC), temBanco = fs.existsSync(BANCO), temAgentes = fs.existsSync(AGENTES);
if (!temDoc && !temBanco && !temAgentes) {
  console.log("\naviso — sem docs/regras/quality-gates.md, banco de provas e .claude/agents/: esta é a cópia");
  console.log("do pacote (eles são do repositório de desenvolvimento, não acompanham o pacote). Nada a medir.");
  process.exit(falhas ? 1 : 0);
}

/* ---------- 1. os revisores ---------- */
console.log("\nos revisores:");
var itensPorRevisor = {};
Object.keys(REVISORES).forEach(function (r) {
  var esp = REVISORES[r];
  var f = path.join(AGENTES, esp.arquivo + ".md");
  if (!fs.existsSync(f)) { conferir(esp.arquivo + " existe", false, f); return; }
  var t = fs.readFileSync(f, "utf8");
  var p = problemasDoRevisor(t, esp);
  itensPorRevisor[r] = itensDoChecklist(t, esp.prefixo);
  conferir(esp.arquivo + " (" + itensPorRevisor[r].length + " itens, só leitura)", p.length === 0, p.join("; "));
});

/* ---------- 2. o banco ---------- */
console.log("\no banco de provas:");
var casosDir = path.join(BANCO, "casos");
var casos = fs.existsSync(casosDir) ? fs.readdirSync(casosDir).filter(function (f) { return /\.patch$/.test(f); })
  .map(function (f) { return f.replace(/\.patch$/, ""); }) : [];
conferir("há casos em docs/regras/banco-de-provas/casos/", casos.length > 0);
casos.forEach(function (c) {
  if (!fs.existsSync(path.join(casosDir, c + ".md"))) conferir(c + " tem a descrição do autor (.md)", false);
});
var gabF = path.join(BANCO, "gabarito.md");
var gab = fs.existsSync(gabF) ? lerGabarito(fs.readFileSync(gabF, "utf8")) : [];
var pg = problemasDoGabarito(gab, casos, itensPorRevisor);
conferir("gabarito (" + gab.length + " conferências) aponta para casos e itens que existem", pg.length === 0, pg.join("; "));
var semGabarito = casos.filter(function (c) { return !gab.some(function (g) { return g.caso === c; }); });
conferir("todo caso tem linha no gabarito", semGabarito.length === 0, semGabarito.join(", "));

/* ---------- 3. o documento ---------- */
console.log("\no documento dos portões:");
var doc = temDoc ? fs.readFileSync(DOC, "utf8") : "";
conferir(CAM_DOC + " existe", temDoc);
Object.keys(REVISORES).forEach(function (r) {
  conferir("cita " + REVISORES[r].arquivo, doc.indexOf(REVISORES[r].arquivo) >= 0);
});
conferir("cita o banco de provas e o revisar.js", doc.indexOf("banco-de-provas") >= 0 && doc.indexOf(CAM_REVISAR) >= 0);
conferir("diz que teste nunca toca o contador real do sorteio", /nunca toca o contador real do sorteio/i.test(doc));

/* ---------- 3b. o isolamento do revisar.js ---------- */
/* O que há de errado com a chamada do revisor, lida no código do script.
   Cada item é uma defesa que a isca de sessão provou necessária (17/10/2026). */
function problemasDoIsolamento(src) {
  var p = [];
  var tools = /"--tools",\s*"([^"]*)"/.exec(src);
  if (!tools) p.push("o claude -p não recebe --tools (herdaria todas as ferramentas)");
  else if (/Bash|Edit|Write/.test(tools[1])) p.push("--tools com " + tools[1] + " (o revisor não tem Bash nem escreve)");
  if (/"--allowedTools"\s*\]\s*\.concat\(\s*\[\s*"(Read|Grep|Glob)"/.test(src) || /"--allowedTools"\s*,\s*"(Read|Grep|Glob)"/.test(src))
    p.push("Read/Grep liberados sem caminho no --allowedTools (alcança qualquer arquivo do disco)");
  if (src.indexOf("lerSoEm(") < 0) p.push("a leitura não está presa às pastas do revisor (lerSoEm)");
  if (!/settings\.json/.test(src.slice(src.indexOf("function fotoDasRegras"), src.indexOf("function fotoDasRegras") + 2000)) ||
      src.indexOf("function fotoDasRegras") < 0) p.push("a foto das regras não tira o settings.json do .claude (o allowlist do projeto somaria)");
  if (src.indexOf("disableAllHooks") < 0) p.push("sem disableAllHooks (o gancho de sessão subiria o painel)");
  if (src.indexOf("\"dontAsk\"") < 0) p.push("sem --permission-mode dontAsk");
  return p;
}

console.log("\no isolamento do revisor (o script de revisão):");
var tiraSettings = 'fs.unlinkSync("' + CLAUDE_SETTINGS + '")';
var isoBom = 'function fotoDasRegras(out) { ' + tiraSettings + ' }\n"--permission-mode", "dontAsk", "--tools", "Read,Grep,Glob", "--allowedTools"].concat(lerSoEm([a]))\ndisableAllHooks';
conferir("exemplo bom passa", problemasDoIsolamento(isoBom).length === 0, problemasDoIsolamento(isoBom).join("; "));
conferir("Bash de volta no --tools reprova", problemasDoIsolamento(isoBom.replace("Read,Grep,Glob", "Read,Grep,Glob,Bash")).length > 0);
conferir("Read solto no --allowedTools reprova", problemasDoIsolamento(isoBom.replace("concat(lerSoEm([a]))", "concat([\"Read\", \"Grep\", \"Glob\"])")).length > 0);
conferir("foto com o settings.json reprova", problemasDoIsolamento(isoBom.replace(tiraSettings, "")).length > 0);
var revF = path.join(RAIZ, CAM_REVISAR);
if (fs.existsSync(revF)) {
  var pi = problemasDoIsolamento(fs.readFileSync(revF, "utf8"));
  conferir("o revisar.js de verdade: sem Bash, leitura só nas pastas dele, foto sem settings", pi.length === 0, pi.join("; "));
  /* O gatilho do revisor de texto (portão C6), EXECUTADO, não casado como
     texto: em 10/12/2026 o manual virou AGENTS.md e a expressão continuou só
     com o CLAUDE.md — um PR que mexesse só no manual sairia sem revisão de
     texto, sem erro nenhum. */
  var mGat = /var TEXTO_DO_CLIENTE = (\/.+\/);/.exec(fs.readFileSync(revF, "utf8"));
  var gatilho = null;
  try { gatilho = mGat && (new Function("return " + mGat[1]))(); } catch (e) { gatilho = null; }
  var chamaTexto = ["AGENTS.md", "CLAUDE.md", "README.md", "docs/cliente/GUIA.md"].filter(function (f) { return !gatilho || !gatilho.test(f); });
  conferir("o revisor de texto é chamado quando o diff toca o manual (AGENTS.md, CLAUDE.md), o README e o guia",
    !!gatilho && chamaTexto.length === 0, gatilho ? "não chama para: " + chamaTexto.join(", ") : "TEXTO_DO_CLIENTE não achado no revisar.js");
} else {
  console.log("  aviso sem o script de revisão (não acompanha o pacote): nada a medir aqui");
}

/* ---------- 4. fora do pacote ---------- */
console.log("\no que é do time não vai no pacote:");
var ei = exportIgnore(fs.readFileSync(path.join(RAIZ, ".gitattributes"), "utf8"));
[CAM_DOC, CAM_BANCO, CAM_BANCO + "/**", CAM_REVISAR, ".claude", ".claude/**"]
  .forEach(function (p) { conferir(p + " é export-ignore", ei.indexOf(p) >= 0); });

console.log("");
if (falhas) {
  console.log(falhas + " problema(s). Os portões estão em " + CAM_DOC + ".");
  process.exit(1);
}
console.log("ok — os quality gates continuam de pé.");
// O filtro também é um portão. Faz parte da suíte local; só existe na oficina.
var filtrosCI = path.join(RAIZ, ".github", "testar-filtros.cjs");
if (fs.existsSync(filtrosCI)) require(filtrosCI);
