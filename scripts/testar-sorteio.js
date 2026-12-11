/* ============================================================
   testar-sorteio.js — TRAVA: nada automático toca o contador real do rodízio

       node scripts/testar-sorteio.js

   POR QUE ESTA TRAVA EXISTE
   O /r/ do servidor de redirecionamento não distingue teste de cliente: cada
   pedido soma no contador do rodízio e grava um "clique" no log que os
   parceiros usam para conferir a divisão. Até 16/10/2026 o CI rodava o
   conferir-parceria.js em todo PR e em todo push na main, e ele perguntava ao
   /r/ de verdade 6 vezes por execução: 36 cliques de teste entraram em 6
   minutos numa noite de PRs. A frase "teste nunca toca o contador real" num
   documento não impede a próxima mão de devolver a rede ao padrão — esta
   trava impede.

   O QUE ELA CONFERE
   1. o conferir-parceria.js, sem --ao-vivo, não faz NENHUM pedido de rede
      (o fetch é trocado por um contador antes de o script carregar);
      e com --ao-vivo faz — o controle que prova que o contador enxerga;
   2. nenhum workflow chama o conferir-parceria.js sem --sem-rede, ou com
      --ao-vivo;
   3. nenhum script do package.json chama o --ao-vivo;
   4. o allowlist do agente não libera o --ao-vivo (nem por curinga).
   Os itens 2 e 4 olham .github/ e .claude/, que não acompanham o pacote: na
   cópia de quem baixa, eles passam avisando.
   ============================================================ */
"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");
var cp = require("child_process");

var RAIZ = path.join(__dirname, "..");
var falhas = 0;
function conferir(nome, ok, detalhe) {
  if (ok) { console.log("  ok   " + nome); return; }
  falhas++;
  console.log("  FALHOU " + nome + (detalhe ? " — " + detalhe : ""));
}

/* ---------- 1. o script, com a rede trocada por um contador ---------- */
var dir = fs.mkdtempSync(path.join(os.tmpdir(), "ianalytic-sorteio-"));
var preload = path.join(dir, "sem-rede.js");
fs.writeFileSync(preload,
  "var fs = require('fs');\n" +
  "globalThis.fetch = function (url) {\n" +
  "  fs.appendFileSync(process.env.SORTEIO_CONTADOR, String(url) + '\\n');\n" +
  "  return Promise.reject(new Error('rede bloqueada pela trava'));\n" +
  "};\n");

function pedidos(args) {
  var contador = path.join(dir, "pedidos-" + Math.random().toString(36).slice(2) + ".txt");
  fs.writeFileSync(contador, "");
  var r = cp.spawnSync(process.execPath, ["-r", preload, path.join(RAIZ, "scripts", "conferir-parceria.js")].concat(args), {
    cwd: RAIZ, encoding: "utf8", timeout: 60000,
    env: Object.assign({}, process.env, { SORTEIO_CONTADOR: contador })
  });
  var n = fs.readFileSync(contador, "utf8").split("\n").filter(Boolean).length;
  return { n: n, status: r.status, saida: (r.stdout || "") + (r.stderr || "") };
}

console.log("trava do rodízio — nada automático toca o contador real\n");
console.log("o conferir-parceria.js, com a rede trocada por um contador:");
[[], ["--aviso"], ["--sem-rede"], ["--aviso", "--sem-rede"]].forEach(function (args) {
  var r = pedidos(args);
  conferir("conferir-parceria.js " + (args.join(" ") || "(sem argumentos)") + " → 0 pedidos de rede",
    r.n === 0, r.n + " pedido(s)");
});

var parceria = {};
try { parceria = JSON.parse(fs.readFileSync(path.join(RAIZ, "nucleo", "parceria.json"), "utf8").replace(/^\uFEFF/, "")); }
catch (e) { /* o próprio conferir-parceria reprova o JSON ilegível */ }
if (parceria.redirect && parceria.redirect.base) {
  var vivo = pedidos(["--ao-vivo", "--aviso"]);
  conferir("controle: com --ao-vivo o contador enxerga os pedidos (" + vivo.n + ")", vivo.n > 0,
    "0 pedidos — a trava não está medindo nada");
} else {
  console.log("  aviso sem redirect.base no nucleo/parceria.json o script não pergunta a ninguém: o controle positivo não se aplica");
}
fs.rmSync(dir, { recursive: true, force: true });

/* ---------- detectores de texto (puros, provados abaixo) ---------- */
/* Linhas de workflow que chamam o conferir-parceria sem --sem-rede, ou com --ao-vivo. */
function chamadasPerigosas(texto) {
  return texto.split(/\r?\n/).filter(function (l) {
    if (/^\s*#/.test(l) || l.indexOf("conferir-parceria") < 0 || !/\bnode\b|npm run/.test(l)) return false;
    return l.indexOf("--ao-vivo") >= 0 || l.indexOf("--sem-rede") < 0;
  });
}
function regrasPerigosas(allow) {
  return (allow || []).filter(function (r) {
    return /conferir-parceria/.test(r) && (/:\*\)$/.test(r) || /--ao-vivo/.test(r)) ||
      /^Bash\(npm run conferir[^)]*:\*\)$/.test(r);
  });
}

console.log("\nos detectores reprovam o que prometem reprovar:");
conferir("workflow com o script sem --sem-rede é pego", chamadasPerigosas("  run: node scripts/conferir-parceria.js --aviso").length === 1);
conferir("workflow com --ao-vivo é pego", chamadasPerigosas("  run: node scripts/conferir-parceria.js --ao-vivo --sem-rede").length === 1);
conferir("workflow certo passa", chamadasPerigosas("  run: node scripts/conferir-parceria.js --aviso --sem-rede\n  # node scripts/conferir-parceria.js").length === 0);
conferir("curinga no allowlist é pego", regrasPerigosas(["Bash(node scripts/conferir-parceria.js:*)"]).length === 1);
conferir("npm run conferir:* é pego (alcança conferir-parceria -- --ao-vivo)", regrasPerigosas(["Bash(npm run conferir:*)"]).length === 1);
conferir("regras exatas passam", regrasPerigosas(["Bash(node scripts/conferir-parceria.js --sem-rede)", "Bash(npm run conferir)"]).length === 0);

/* ---------- 2. os workflows ---------- */
console.log("\nquem chama o script:");
var wf = path.join(RAIZ, ".github", "workflows");
if (fs.existsSync(wf)) {
  fs.readdirSync(wf).filter(function (f) { return /\.ya?ml$/.test(f); }).forEach(function (f) {
    var ruins = chamadasPerigosas(fs.readFileSync(path.join(wf, f), "utf8"));
    conferir(".github/workflows/" + f + " só chama o conferir-parceria sem rede", ruins.length === 0, ruins.map(function (s) { return s.trim(); }).join(" | "));
  });
} else {
  console.log("  aviso sem .github/workflows/ (não acompanha o pacote): nada a medir aqui");
}

/* ---------- 3. o package.json ---------- */
var pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8"));
var vivos = Object.keys(pkg.scripts || {}).filter(function (k) { return /--ao-vivo/.test(pkg.scripts[k]); });
conferir("nenhum script do package.json chama o --ao-vivo", vivos.length === 0, vivos.join(", "));

/* ---------- 4. o allowlist ---------- */
var cfg = path.join(RAIZ, ".claude", "settings.json");
if (fs.existsSync(cfg)) {
  var allow = ((JSON.parse(fs.readFileSync(cfg, "utf8")).permissions || {}).allow) || [];
  var ruins = regrasPerigosas(allow);
  conferir("o allowlist do agente não libera o --ao-vivo", ruins.length === 0, ruins.join(", "));
} else {
  console.log("  aviso sem .claude/settings.json (não acompanha o pacote): nada a medir aqui");
}

console.log("");
if (falhas) {
  console.log(falhas + " problema(s). Medir o servidor de verdade é passo de versão, à mão: --ao-vivo.");
  process.exit(1);
}
console.log("ok — nada automático toca o contador real do rodízio.");
