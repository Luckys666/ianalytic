/* ============================================================
   pre-analise-chrome.js — receptor da coleta de anúncios via Chrome

   Parte da etapa MODULAR de pré-análise (docs/regras/pre-analise.md §6).
   O /items de terceiros devolve 403 para apps não certificados e a
   página do anúncio bloqueia fetch fora de navegador — então quem
   extrai título/ficha/descrição é uma aba do navegador, e ela faz POST aqui.
   Se a página pedir autenticação, registre indisponibilidade, sem pedir login.

   Uso:
       node scripts/pre-analise-chrome.js     # escuta em http://localhost:8791
   Na aba do anúncio, o agente injeta o extrator (ver §6 das regras)
   que faz POST /anuncio {id, item}. Cada POST mescla o anúncio em
   pre-analise/anuncios-brutos.json. GET /status lista o que já veio.
   Ctrl+C encerra quando a coleta acabar.
   ============================================================ */

var http = require("http");
var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var SAIDA_DIR = path.join(RAIZ, "dados", "pre-analise");
var ARQUIVO = path.join(SAIDA_DIR, "anuncios-brutos.json");
var PORTA = 8791;

function lerAtual() {
  try { return JSON.parse(fs.readFileSync(ARQUIVO, "utf8")); }
  catch (e) { return { geradoEm: null, itens: {} }; }
}

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
}

var servidor = http.createServer(function (req, res) {
  cors(res);
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

  if (req.method === "GET" && req.url === "/status") {
    var atual = lerAtual();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ itens: Object.keys(atual.itens), total: Object.keys(atual.itens).length }));
    return;
  }

  if (req.method === "POST" && req.url === "/anuncio") {
    var corpo = "";
    req.on("data", function (c) { corpo += c; });
    req.on("end", function () {
      try {
        var dado = JSON.parse(corpo);
        if (!dado.id || !dado.item || !dado.item.titulo) throw new Error("esperado {id, item:{titulo,...}}");
        var atual = lerAtual();
        atual.geradoEm = new Date().toISOString();
        atual.itens[dado.id] = dado.item;
        fs.mkdirSync(SAIDA_DIR, { recursive: true });
        fs.writeFileSync(ARQUIVO, JSON.stringify(atual, null, 2));
        console.log("  + " + dado.id + " — \"" + String(dado.item.titulo).slice(0, 60) + "\" (" +
          (dado.item.atributos || []).length + " atributos · descrição " + (dado.item.descricao || "").length + " chars)");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, total: Object.keys(atual.itens).length }));
      } catch (e) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, erro: e.message }));
      }
    });
    return;
  }

  res.writeHead(404); res.end("nada aqui — POST /anuncio ou GET /status");
});

servidor.listen(PORTA, "127.0.0.1", function () {
  console.log("receptor da pré-análise em http://localhost:" + PORTA + " — grava " +
    path.relative(RAIZ, ARQUIVO).replace(/\\/g, "/"));
});
