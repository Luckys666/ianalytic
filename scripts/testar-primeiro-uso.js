"use strict";
// Página inteira com API simulada: sem login, IA, escrita ou links externos.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const http = require("http");
const { chromium } = require("playwright-core");
const Browser = require("../nucleo/browser.js");
const raiz = path.resolve(process.env.TESTE_PRIMEIRO_USO_RAIZ || path.join(__dirname, ".."));
const config = require("../nucleo/config.js").naRaiz(raiz);
const caixa = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(raiz, "data.demo.js"), "utf8"), caixa);
const demo = caixa.window.JOOM_DATA;
const capturas = process.env.TESTE_PRIMEIRO_USO_CAPTURAS;
let estado = null, posts = 0, disponivel = false, demonstracao = true, renovar = false, semIdentidade = false;
const conexoes = () => ({ visao: { disponivel }, joomPro: { ligado: false, tarefa: renovar ? "renovar-joompro" : "conectar-joompro", detalhe: "Você ainda não entrou na sua conta JoomPro neste computador" }, joomPulse: { ligado: false, tarefa: "conectar-joompulse", detalhe: "Você ainda não entrou na sua conta Joom Pulse neste computador" } });
const servidor = http.createServer((req, res) => {
  const nome = new URL(req.url, "http://localhost").pathname;
  // Só os assets públicos usados pela página. Nunca servir JSON de sessão,
  // arquivos de configuração ou outros arquivos locais, nem neste teste.
  if (!/^\/(?:app\.js|styles\.css|nucleo\/[a-z0-9-]+\.js)$/.test(nome)) {
    res.writeHead(404); return res.end();
  }
  const arq = path.resolve(raiz, "." + nome);
  if (!arq.startsWith(raiz + path.sep)) { res.writeHead(403); return res.end(); }
  try { res.setHeader("Content-Type", nome.endsWith(".js") ? "text/javascript" : nome.endsWith(".css") ? "text/css" : "text/html"); res.end(fs.readFileSync(arq)); }
  catch (_) { res.writeHead(404); res.end(); }
});
(async () => {
  const executar = require("child_process").execFileSync;
  const detectar = comando => executar(process.execPath, ["-e", "process.stdout.write(String(require('./nucleo/visao').disponivel()))"], { cwd: raiz, env: { ...process.env, JOOM_VISAO_CMD: comando }, encoding: "utf8" });
  if (!process.env.TESTE_PRIMEIRO_USO_SO_FOTOS) {
    assert.equal(detectar("claude-ausente-teste-primeiro-uso"), "false");
    assert.equal(detectar(process.execPath), "true");
    // Um caminho explícito ./arquivo não depende do PATH, como no executor.
    assert.equal(executar(process.execPath, ["-e", "process.stdout.write(String(require(" + JSON.stringify(path.join(raiz, "nucleo/visao.js")) + ").disponivel()))"], {
      cwd: path.dirname(process.execPath), encoding: "utf8",
      env: { ...process.env, JOOM_VISAO_CMD: "./" + path.basename(process.execPath), PATH: path.join(raiz, "_work", "path-inexistente") }
    }), "true");
    const baseTestes = path.resolve(process.env.JOOM_TESTES_DIR || path.join(raiz, "dados", "testes", "primeiro-uso", new Date().toISOString().slice(0, 10)));
    fs.mkdirSync(baseTestes, { recursive: true });
    const tarefasTeste = fs.mkdtempSync(path.join(baseTestes, "primeiro-uso-"));
    let chamadasDeSessao = 0;
    const destinoIsolado = http.createServer((req, res) => { chamadasDeSessao++; req.resume(); res.writeHead(503); res.end(); });
    await new Promise(r => destinoIsolado.listen(0, "127.0.0.1", r));
    const baseIsolada = "http://127.0.0.1:" + destinoIsolado.address().port;
    let real;
    try {
      real = await require("./servidor-de-teste").subir({ env: {
      JOOM_PRO_SESSAO: path.join(tarefasTeste, "pro-ausente.json"),
      JOOM_PULSE_SESSAO: path.join(tarefasTeste, "pulse-ausente.json"),
      JOOM_PRO_BASE: baseIsolada, JOOM_PULSE_BASE: baseIsolada,
      JOOM_TAREFAS_DIR: tarefasTeste, JOOM_VISAO_CMD: "claude-ausente-teste-primeiro-uso" } });
      const base = "http://127.0.0.1:" + real.porta;
      assert.equal((await (await fetch(base + "/api/conexoes")).json()).visao.disponivel, false);
      const resposta = await fetch(base + "/api/tarefa", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ id: "conferir-ficha" }) });
      assert.equal(resposta.status, 409);
      assert(/Claude Code/.test((await resposta.json()).erro));
      const link = await fetch(base + "/ir/conta-joompro", { redirect: "manual" });
      assert.equal(link.status, 302);
      assert.equal(link.headers.get("location"), require("../nucleo/links").joompro("/"));
      console.log("OK comando ausente, executável presente, recusa HTTP e link sem seguir redirecionamento");
      assert.equal(chamadasDeSessao, 0, "servidor tentou consultar sessão ausente");
    } finally {
      if (real) real.encerrar();
      destinoIsolado.close();
      const alvo = path.resolve(tarefasTeste);
      assert.equal(path.dirname(alvo), baseTestes, "limpeza fora da base de testes");
      assert(path.basename(alvo).startsWith("primeiro-uso-"), "pasta não pertence a esta trava");
      fs.rmSync(alvo, { recursive: true, force: true });
    }
  }
  await new Promise(r => servidor.listen(0, "127.0.0.1", r));
  const origem = "http://127.0.0.1:" + servidor.address().port;
  const browser = await chromium.launch({ headless: true, executablePath: Browser.exigirCaminho() });
  try {
    const context = await browser.newContext();
    const erros = [];
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origem) return route.abort();
      const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: fs.readFileSync(path.join(raiz, "index.html"), "utf8") });
      if (url.pathname === "/app.js" && process.env.TESTE_PRIMEIRO_USO_MUTACAO) {
        let fonte = fs.readFileSync(path.join(raiz, "app.js"), "utf8");
        const mutacao = process.env.TESTE_PRIMEIRO_USO_MUTACAO;
        if (mutacao === "demo") fonte = fonte.replace('dados.pedido === "DEMONSTRACAO" || ', "");
        else if (mutacao === "renovar") fonte = fonte.replace('var login = /^conectar-/.test(id);', 'var login = /^conectar-|^renovar-/.test(id);');
        else fonte = fonte.replace("form.hidden = false;", "form.hidden = true;");
        return route.fulfill({ contentType: "text/javascript", body: fonte });
      }
      if (url.pathname === "/data.js") return route.fulfill({ contentType: "text/javascript", body: "window.JOOM_DATA=" + JSON.stringify({ ...demo, ...(semIdentidade ? { achados: [], ocultadosSemIdentidade: 3 } : {}), pedido: demonstracao ? "DEMONSTRACAO" : "teste-primeiro-uso" }) });
      if (url.pathname === "/api/conexoes") { if (semIdentidade) await new Promise(r => setTimeout(r, 500)); return json(conexoes()); }
      if (url.pathname === "/api/tarefa") {
        if (route.request().method() === "POST") {
          posts++;
          const id = route.request().postDataJSON().id;
          estado = { id, situacao: "rodando", desde: new Date().toISOString(), mensagem: id === "renovar-joompro" ? "Renovando a conexão salva" : "Entrar na JoomPro — em andamento" };
          return json({ ok: true });
        }
        return json({ estado, vigia: { dePe: true }, catalogo: [
          { id: "renovar-joompro", titulo: "Renovar a sessão da JoomPro", precisa: "Relê a conexão salva, sem abrir janela." },
          { id: "conectar-joompro", titulo: "Entrar na JoomPro", precisa: "Abre uma janela; entre com e-mail e senha. Ela fecha sozinha." },
          { id: "conectar-joompulse", titulo: "Entrar na Joom Pulse", precisa: "Abre uma janela; entre com e-mail e senha. Ela fecha sozinha." }
        ] });
      }
      if (route.request().method() !== "GET" || url.pathname.startsWith("/ir/")) return json({ erro: "Bloqueado no teste" }, 403);
      if (url.pathname === "/api/regras" || url.pathname === "/api/custos") return json(JSON.parse(fs.readFileSync(config.par(url.pathname === "/api/regras" ? "regras" : "custos").ARQ_PADRAO, "utf8")));
      if (url.pathname === "/api/progresso") return json({ vazio: true });
      if (url.pathname === "/api/conferencia") return json({ conferencias: [] });
      if (url.pathname === "/api/historico") return json({ buscas: [], palavras: [], melhores: [], resumo: { buscas: 0, palavrasDistintas: 0, produtosDistintos: 0 } });
      if (url.pathname.startsWith("/api/")) return json({});
      return route.continue();
    });
    const p = await context.newPage();
    p.on("pageerror", e => erros.push(e.message));
    for (const width of [1366, 390]) {
      estado = null; demonstracao = true; disponivel = false; renovar = false;
      await p.setViewportSize({ width, height: 900 });
      await p.goto(origem, { waitUntil: "networkidle" });
      if (process.env.TESTE_PRIMEIRO_USO_SO_FOTOS) {
        for (const aba of ["buscar", "conexoes", "regras", "pesquisa"]) {
          await p.locator('.nav__aba[data-aba="' + aba + '"]').click();
          fs.mkdirSync(capturas, { recursive: true });
          await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: path.join(capturas, width + "-" + aba + ".png"), fullPage: true });
        }
        continue;
      }
      assert(await p.locator("#kw").isVisible(), "campo de busca sumiu");
      assert(await p.locator("#kw").isDisabled(), "busca sem conexão está habilitada");
      assert(await p.locator("#file-input").isDisabled(), "foto sem conexão habilitada");
      assert(await p.locator("#demo-aviso").isVisible(), "demo não identificada");
      assert(await p.locator("#visao-disponibilidade").isVisible(), "falta aviso Claude");
      assert(await p.locator("#enriquecer").isHidden(), "demo oferece gastar IA");
      for (const aba of ["buscar", "conexoes", "regras", "pesquisa"]) {
        await p.locator('.nav__aba[data-aba="' + aba + '"]').click();
        if (capturas) { fs.mkdirSync(capturas, { recursive: true }); await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: path.join(capturas, width + "-" + aba + ".png"), fullPage: true }); }
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "rolagem lateral " + aba + " " + width);
      }
      if (capturas) { await p.locator('.nav__aba[data-aba="buscar"]').click(); await p.locator("#cards .card").first().screenshot({ style: ".nav { visibility: hidden !important; }", path: path.join(capturas, width + "-card.png") }); }
      assert(await p.locator("#pesq-filtro").isDisabled(), "filtro vazio habilitado");
      await p.locator('.nav__aba[data-aba="buscar"]').click();
      disponivel = true;
      await p.reload({ waitUntil: "networkidle" });
      assert(await p.locator("#enriquecer").isHidden(), "demo com Claude oferece gastar IA");
      demonstracao = false; disponivel = false;
      await p.reload({ waitUntil: "networkidle" });
      assert(await p.locator("#enriquecer").isHidden(), "busca real sem Claude oferece conferir");
      demonstracao = true;
      await p.reload({ waitUntil: "networkidle" });
      const pro = p.locator('.prevoo__ir[data-tarefa="conectar-joompro"]');
      const pulse = p.locator('.prevoo__ir[data-tarefa="conectar-joompulse"]');
      const n = posts;
      await pro.click(); await pulse.click();
      await p.waitForTimeout(2300);
      assert.equal(posts, n + 1, "segundo clique iniciou outra tarefa");
      assert(!/JoomPro — em andamento/.test(await p.locator("#prevoo-estado-joomPulse").innerText()), "estado vazou para Pulse");
      assert(/Já há uma tarefa/.test(await p.locator("#prevoo-estado-joomPulse").innerText()), "segunda conexão sem explicação");
      if (capturas) await p.locator("#prevoo").screenshot({ style: ".nav { visibility: hidden !important; }", path: path.join(capturas, width + "-login.png") });
      await p.reload({ waitUntil: "networkidle" });
      await p.waitForFunction(() => /Login em andamento|Entre com e-mail/.test(document.getElementById("prevoo-estado-joomPro").textContent));
      estado.desde = new Date(Date.now() - 6 * 60000).toISOString();
      await p.waitForTimeout(2300);
      assert(/passou de 5 minutos/.test(await p.locator("#prevoo-estado-joomPro").innerText()), "login sem prazo");
      if (capturas) await p.locator("#prevoo").screenshot({ style: ".nav { visibility: hidden !important; }", path: path.join(capturas, width + "-login-prazo.png") });
      demonstracao = false; disponivel = true;
      await p.reload({ waitUntil: "networkidle" });
      await p.locator("#enriquecer").click();
      await p.waitForTimeout(300);
      assert(!/JoomPro/.test(await p.locator("#enriquecer-estado").innerText()), "login vazou para fotos");
      renovar = true; estado = null;
      await p.reload({ waitUntil: "networkidle" });
      await p.locator('.prevoo__ir[data-tarefa="renovar-joompro"]').click();
      await p.waitForFunction(() => /Renovando/.test(document.getElementById("prevoo-estado-joomPro").textContent));
      assert(!/janela|e-mail|login/i.test(await p.locator("#prevoo-estado-joomPro").innerText()), "renovação silenciosa pede janela de login");
      estado.situacao = "pronto";
      semIdentidade = true; renovar = false;
      await p.reload({ waitUntil: "networkidle" });
      await p.waitForFunction(() => document.getElementById("cards").textContent.includes("O botão “Conferir as fotos”"));
      assert(!/Não foi possível verificar|Verificando se/.test(await p.locator("#cards").innerText()), "aviso de capacidade ficou desatualizado");
      semIdentidade = false;
      console.log("OK primeiro uso, recarga, concorrência, demo e Claude em " + width + "px");
    }
    assert.deepEqual(erros, [], "erros no navegador");
    console.log("OK sem erros JavaScript e sem chamadas externas");
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => servidor.close());



