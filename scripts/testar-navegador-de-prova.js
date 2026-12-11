"use strict";
/* O navegador das provas de tela não sai procurando configuração de proxy.
 *
 * Como a prova funciona: um servidor local numa porta livre faz dois papéis.
 * Para o nome `wpad` ele é a ARMADILHA — recebe o pedido de `/wpad.dat` e não
 * responde nunca, que é o pior caso real (alguém ouvindo na porta 80 da
 * máquina e demorando). Para qualquer outro nome ele entrega uma página. O
 * navegador abre com os argumentos de scripts/navegador-de-prova.js, com a
 * regra de nomes apontada para essa porta.
 *
 * Duas condições, porque o defeito depende da máquina:
 *   1. como a máquina está (no Windows o padrão é detectar proxy sozinho);
 *   2. com `--proxy-auto-detect`, que reproduz esse padrão em qualquer sistema
 *      — sem ela a trava não morderia no Linux, onde o CI roda.
 * Nas duas a página tem de abrir e a armadilha tem de ficar sem nenhum pedido.
 *
 * E uma conferência de classe: nenhuma prova monta a regra de nomes por conta
 * própria. Em 12/11/2026 eram duas com a mesma lista copiada, e o conserto de
 * uma não chegaria à outra.
 *
 * `--sem-no-proxy` é a mutação: tira o argumento e mostra a trava reprovando.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const Prova = require("./navegador-de-prova.js");

const mutacao = process.argv.includes("--sem-no-proxy");
const LIMITE_MS = 8000;
let falhas = 0;
function ok(nome) { console.log("OK " + nome); }
function falhou(nome, e) { falhas++; console.error("FALHOU " + nome + ": " + (e && e.message ? e.message.split("\n")[0] : e)); }

function conferirClasse() {
  const dir = __dirname;
  const donos = fs.readdirSync(dir).filter(n => /\.js$/.test(n) && n !== "navegador-de-prova.js" && n !== path.basename(__filename))
    .filter(n => /--host-resolver-rules/.test(fs.readFileSync(path.join(dir, n), "utf8")));
  assert.deepStrictEqual(donos, [], "regra de nomes montada fora de scripts/navegador-de-prova.js: " + donos.join(", "));
  const usam = fs.readdirSync(dir).filter(n => /^testar-.*\.js$/.test(n) && n !== path.basename(__filename))
    .filter(n => /navegador-de-prova\.js"\)\.argumentos\(/.test(fs.readFileSync(path.join(dir, n), "utf8")));
  assert(usam.length >= 2, "esperava ao menos duas provas usando os argumentos compartilhados; achei " + usam.join(", "));
}

async function main() {
  try { conferirClasse(); ok("nenhuma prova monta a regra de nomes por conta própria"); }
  catch (e) { falhou("nenhuma prova monta a regra de nomes por conta própria", e); }

  const pedidosDeProxy = [], retidos = [];
  const server = http.createServer((req, res) => {
    const nome = String(req.headers.host || "").split(":")[0];
    if (nome === "wpad" || /wpad\.dat/.test(req.url)) { pedidosDeProxy.push(nome + req.url); retidos.push(res); return; }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end("<!doctype html><title>prova</title><p id=\"pronto\">ok</p>");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const porta = server.address().port;
  let args = Prova.argumentos("127.0.0.1:" + porta);
  if (mutacao) args = args.filter(a => a !== "--no-proxy-server");
  const condicoes = [
    ["como a máquina está", []],
    ["com a máquina pedindo detecção automática de proxy", ["--proxy-auto-detect"]]
  ];
  try {
    for (const [nome, extra] of condicoes) {
      const rotulo = "página abre sem procurar proxy, " + nome;
      let browser;
      const antes = pedidosDeProxy.length;
      try {
        browser = await require("playwright-core").chromium.launch({
          executablePath: require("../nucleo/browser.js").exigirCaminho(), headless: true, timeout: 40000,
          args: args.concat(extra)
        });
        const page = await (await browser.newContext()).newPage();
        const t = Date.now();
        let erro = null;
        try { await page.goto("http://painel.prova/", { waitUntil: "load", timeout: LIMITE_MS }); }
        catch (e) { erro = e; }
        const novos = pedidosDeProxy.slice(antes);
        assert.deepStrictEqual(novos, [], "o navegador pediu configuração de proxy (" + novos.length + "x) antes de abrir a página");
        assert(!erro, "a página não abriu em " + LIMITE_MS + " ms: " + (erro && erro.message.split("\n")[0]));
        assert.equal(await page.locator("#pronto").innerText(), "ok");
        ok(rotulo + " (" + (Date.now() - t) + " ms)");
      } catch (e) { falhou(rotulo, e); }
      finally { if (browser) await browser.close().catch(() => {}); }
    }
  } finally {
    retidos.forEach(res => res.destroy());
    await new Promise(resolve => { server.closeAllConnections && server.closeAllConnections(); server.close(resolve); });
  }
  console.log((1 + condicoes.length) + " verificações, " + falhas + " falhas." + (mutacao ? " (mutação: sem --no-proxy-server)" : ""));
  if (falhas) process.exitCode = 1;
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
