"use strict";
// LUC-293: contrato do site, limites de espera e mensagem do vigia real, sem rede.
const assert = require("assert"), fs = require("fs"), path = require("path"), cp = require("child_process");
const Busca = require("../nucleo/busca-imagem-joompro");
let Coleta = require("./coleta");
if (process.argv.includes("--antes")) {
  const fonte = cp.execFileSync("git", ["show", "origin/main:scripts/coleta.js"], { cwd: path.resolve(__dirname, ".."), encoding: "utf8" });
  const modulo = { exports: {} };
  new Function("require", "module", "exports", "__dirname", "process", "setTimeout", fonte)(
    require, modulo, modulo.exports, __dirname, process, fn => fn());
  Coleta = modulo.exports;
}
const Fornecedor = require("../nucleo/coleta-fornecedor");
const raiz = path.resolve(__dirname, "..");
const pasta = path.resolve(process.env.JOOM_TESTES_DIR || path.join(raiz, "dados", "testes", "busca-imagem", new Date().toISOString().slice(0, 10)));
fs.mkdirSync(pasta, { recursive: true });
const tmp = fs.mkdtempSync(path.join(pasta, "busca-"));
const id = "aaaaaaaaaaaaaaaaaaaaaaaa";
const item = { content: { product: { id, mainImage: { images: [
  { width: 100, url: "https://exemplo.invalid/menor.jpg" }, { width: 400, url: "https://exemplo.invalid/maior.jpg" }
] } } } };
const resposta = (payload, status = 200) => ({ ok: () => status === 200, status: () => status,
  json: async () => ({ payload }), body: async () => Buffer.from("foto"), text: async () => "" });
function gravar(nome, valor) {
  const arq = path.join(tmp, nome); fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, typeof valor === "string" ? valor : JSON.stringify(valor));
}
(async () => {
  let chamadas = 0, esperas = [];
  const ctx = { post: async (rota, op) => {
    chamadas++;
    assert.equal(rota, "/main-api/search/byImage");
    assert.deepEqual(op.data, { count: 36, origin: {}, embeddingId: "imagem-ficticia", locale: "pt-br" });
    return resposta({ items: [item, { content: { rfqBanner: {} } }, item] });
  } };
  const achado = await Busca.candidatosDe(ctx, "imagem-ficticia");
  assert.deepEqual(achado.ids, [id]); assert.equal(achado.imgPorId[id], "https://exemplo.invalid/maior.jpg");
  assert.equal(chamadas, 1);
  assert.throws(() => Busca.extrair({}), /sem lista/);
  assert.throws(() => Busca.extrair({ items: [{ content: { desconhecido: {} } }] }), /não reconhecido/);
  let vazias = 0;
  const vazio = await Busca.candidatosDe({ post: async () => { vazias++; return resposta({ items: [] }); } }, "x", 8, async ms => esperas.push(ms));
  assert.equal(vazias, 3); assert.deepEqual(esperas, [1000, 2000]); assert.equal(vazio.vazioAposEsperar, true);
  await assert.rejects(Busca.candidatosDe({ post: async () => resposta({}, 401) }, "x"), /401/);
  for (const modo of [429, 500, "timeout"]) {
    let n = 0;
    const recuperado = await Busca.candidatosDe({ post: async () => {
      n++; if (n < 3) { if (modo === "timeout") throw Error("request timeout"); return resposta({}, modo); }
      return resposta({ items: [item] });
    } }, "x", 3, async () => {});
    assert.equal(n, 3); assert.equal(recuperado.ids.length, 1);
  }
  let agora = 100, limiteRecebido = null;
  const limitado = Busca.comPrazo({ get: async (_, op) => { limiteRecebido = op.timeout; } }, 150, () => agora);
  await limitado.get("/teste"); assert.equal(limiteRecebido, 50);
  agora = 150; await assert.rejects(limitado.get("/teste"), /prazo/);
  await assert.rejects(limitado.esperar(15000), /prazo/);
  const controle = Busca.controleFila(() => agora);
  const falha = { candidatos: [], coleta: { origem: "joompro" } };
  controle.registrar(falha); controle.registrar(falha); assert.equal(controle.motivo(), null);
  controle.registrar({ candidatos: [{}] }); controle.registrar(falha); assert.equal(controle.motivo(), null);
  controle.registrar(falha); controle.registrar(falha); assert.match(controle.motivo(), /três produtos/);
  const tempo = Busca.controleFila(() => agora); agora += 300000; assert.match(tempo.motivo(), /cinco minutos/);
  const continuo = Busca.controleFila(() => agora);
  for (let n = 0; n < 57; n++) {
    agora += 30000;
    assert.equal(continuo.motivo(), null, "lote com progresso não pode parar pelo tempo total");
    continuo.registrar({ candidatos: [{}] });
  }
  agora += 300000; assert.match(continuo.motivo(), /cinco minutos sem/);
  console.log("OK contrato de imagem, banner, deduplicação, limite e falha não vira vazio confirmado");

  // O processar real deve consultar a API, mesmo quando o HTML contém o href novo.
  let pediuHtml = false;
  const transporte = {
    get: async url => { if (url.startsWith("/pt-br/search")) pediuHtml = true;
      return { ...resposta({}), text: async () => 'ProductLite_product <a href="/pt-br/products/' + id + '?entryId=ficticio">' }; },
    post: async (url, op) => url.endsWith("getImageEmbedding") ? resposta({ id: "imagem-ficticia" })
      : url.endsWith("/byImage") ? ctx.post(url, op)
      : url.endsWith("/prices") ? resposta({ prices: [{ minPrice: 10, maxPrice: 10, minQuantity: 1 }], minTotalQuantity: 1,
        variants: { v1: { pricePerItem: { amount: 10 }, minQuantity: 1 } } })
      : resposta({ name: "Produto fictício", variants: [{ id: "v1", mainAttribute: { key: "Tipo", value: "Unidade" } }] })
  };
  const produto = await Coleta.processar(transporte, { id: "MLB1", fotos: ["https://exemplo.invalid/foto.jpg"] });
  assert.equal(produto.candidatos.length, 1); assert.equal(produto.candidatos[0].preco, 10); assert.equal(pediuHtml, false);
  console.log("OK coleta real usa resposta estruturada, sem depender de href sem query");
  const precoFalhou = await Coleta.processar({ ...transporte, post: async (url, op) =>
    url.endsWith("/prices") ? resposta({}, 500) : transporte.post(url, op)
  }, { id: "MLBpreco", fotos: ["https://exemplo.invalid/foto.jpg"] });
  assert.equal(precoFalhou.coleta.estado, "falha");
  const fichaFalhou = await Coleta.processar({ ...transporte,
    get: async url => { if (url.startsWith("/pt-br/products/")) throw Error("request timeout"); return transporte.get(url); },
    post: async (url, op) => { if (/products\/[a-f0-9]{24}$/.test(url)) throw Error("request timeout"); return transporte.post(url, op); }
  }, { id: "MLBficha", fotos: ["https://exemplo.invalid/foto.jpg"] });
  assert.equal(fichaFalhou.coleta.estado, "falha");
  assert(fichaFalhou.candidatos.every(c => c.erro));


  // Copia só código e padrões, nunca sessão/configuração pessoal.
  fs.mkdirSync(path.join(tmp, "nucleo"), { recursive: true });
  fs.readdirSync(path.join(raiz, "nucleo")).filter(n => n.endsWith(".js") || n === "parceria.json").forEach(n => fs.copyFileSync(path.join(raiz, "nucleo", n), path.join(tmp, "nucleo", n)));
  fs.mkdirSync(path.join(tmp, "config"), { recursive: true });
  fs.readdirSync(path.join(raiz, "config")).filter(n => n.endsWith(".padrao.json")).forEach(n => fs.copyFileSync(path.join(raiz, "config", n), path.join(tmp, "config", n)));
  for (const n of ["coleta.js", "vigia.js"]) gravar("scripts/" + n, fs.readFileSync(path.join(raiz, "scripts", n), "utf8"));
  if (process.argv.includes("--mutacao-limite")) {
    const arq = path.join(tmp, "nucleo/busca-imagem-joompro.js");
    fs.writeFileSync(arq, fs.readFileSync(arq, "utf8").replace("return falhas >= 3 ?", "return false ?"));
  }
  if (process.argv.includes("--mutacao-progresso")) {
    const arq = path.join(tmp, "nucleo/busca-imagem-joompro.js");
    const fonte = fs.readFileSync(arq, "utf8");
    const alvo = "falhas = 0; prazo = agora() + LIMITE_SEM_PROGRESSO_MS;";
    assert(fonte.includes(alvo));
    fs.writeFileSync(arq, fonte.replace(alvo, "falhas = 0;"));
  }
  if (process.argv.includes("--mutacao-aviso")) {
    const arq = path.join(tmp, "scripts/vigia.js");
    fs.writeFileSync(arq, fs.readFileSync(arq, "utf8").replace("var resumo = ok && info.usaAEsteira", "var resumo = false && info.usaAEsteira"));
  }
  if (process.argv.includes("--mutacao-fila")) {
    const arq = path.join(tmp, "scripts/coleta.js");
    const fonte = fs.readFileSync(arq, "utf8"), alvo = "ColetaFornecedor.idsParaVisao(RAIZ, jobs)";
    assert(fonte.includes(alvo)); fs.writeFileSync(arq, fonte.replace(alvo, "ColetaFornecedor.idsParaVisao(RAIZ)"));
  }
  gravar("scripts/sessao.json", { cookies: [], origins: [] });
  gravar("scripts/conferir-funcao.js", ""); gravar("scripts/conferir-tema.js", ""); gravar("scripts/etapa.js", "");
  gravar("rapido.cjs", "global.setTimeout=(fn)=>{fn();return {unref(){}}};");
  gravar("node_modules/playwright-core/index.js", `exports.request={newContext:async()=>({dispose:async()=>{},get:async()=>({ok:()=>true,body:async()=>Buffer.from('foto')}),post:async u=>({ok:()=>true,status:()=>200,json:async()=>({payload:u.endsWith('getImageEmbedding')?{id:'imagem-ficticia'}:{items:[]}})})})};`);
  const jobs = Array.from({ length: 12 }, (_, i) => ({ id: "MLB" + i, fotos: ["https://exemplo.invalid/foto.jpg"] }));
  gravar("dados/fila/jobs.json", jobs);
  const env = { ...process.env, JOOM_POOL: "0", JOOM_CONC_FOTO: "2", JOOM_VISAO: "0", JOOM_SEM_VISAO: "1",
    JOOM_TRAVA_ARQ: path.join(tmp, "trava.json"), JOOM_TAREFAS_DIR: path.join(tmp, "tarefas") };
  const rodar = (arquivo, args = []) => cp.spawnSync(process.execPath, [arquivo, ...args], { cwd: tmp, env, encoding: "utf8", timeout: 15000 });
  const lote = cp.spawnSync(process.execPath, ["-r", path.join(tmp, "rapido.cjs"), path.join(tmp, "scripts/coleta.js")], { cwd: tmp, env, encoding: "utf8", timeout: 15000 });
  assert.equal(lote.status, 0, lote.stderr);
  const resultados = jobs.map(j => JSON.parse(fs.readFileSync(path.join(tmp, "dados/resultados", j.id + ".json"))));
  assert.ok(resultados.filter(r => !r.naoConsultado).length <= 4, "a fila deve parar após três falhas, admitindo a consulta já em andamento");
  assert.ok(resultados.some(r => r.naoConsultado));
  assert.ok(resultados.every(r => r.coleta && r.coleta.estado === "falha"));
  console.log("OK CLI real interrompe lote e grava estado explícito para TODOS os não consultados");
  assert.deepEqual(Fornecedor.idsParaVisao(tmp), []);
  // Uma fila vazia com visão ligada não deve disparar IA nem deixar a esteira pendurada.
  gravar("vigiar-spawn.cjs", "require('child_process').spawn=()=>{require('fs').writeFileSync('ia-disparada','sim');throw Error('IA proibida no teste')};");
  const semIa = cp.spawnSync(process.execPath, ["-r", path.join(tmp, "rapido.cjs"), "-r", path.join(tmp, "vigiar-spawn.cjs"), path.join(tmp, "scripts/coleta.js")], {
    cwd: tmp, env: { ...env, JOOM_VISAO: "1", JOOM_SEM_VISAO: "" }, encoding: "utf8", timeout: 15000
  });
  assert.equal(semIa.status, 0, semIa.stderr); assert(!fs.existsSync(path.join(tmp, "ia-disparada")));
  // Falta de progresso pelo CLI real: relógio avança no upload, não em asserção isolada.
  gravar("prazo-lote.cjs", `const base=Date.now();global.__tempoLote=0;Date.now=()=>base+global.__tempoLote;`);
  const falsoPlaywright = fs.readFileSync(path.join(tmp, "node_modules/playwright-core/index.js"), "utf8");
  gravar("node_modules/playwright-core/index.js", falsoPlaywright.replace("post:async u=>(", "post:async u=>(global.__tempoLote=300001,"));
  const porTempo = cp.spawnSync(process.execPath, ["-r", path.join(tmp, "prazo-lote.cjs"), path.join(tmp, "scripts/coleta.js")], { cwd: tmp, env, encoding: "utf8", timeout: 15000 });
  assert.equal(porTempo.status, 0, porTempo.stderr);
  const cortadosTempo = jobs.map(j => JSON.parse(fs.readFileSync(path.join(tmp, "dados/resultados", j.id + ".json")))).filter(r => r.naoConsultado);
  assert(cortadosTempo.length >= 10);
  assert(cortadosTempo.every(r => r.coleta.acao === "repetir-busca" && /Este produto não foi consultado/.test(r.coleta.motivo) && /sem devolver fornecedores/.test(r.coleta.motivo)));
  gravar("node_modules/playwright-core/index.js", falsoPlaywright);

  // Fila alternativa deve enviar só os IDs desta execução para a conferência.
  gravar("dados/fila/alternativa.json", [{ id: "ATUAL", fotos: ["https://exemplo.invalid/foto.jpg"] }]);
  gravar("node_modules/playwright-core/index.js", `exports.request={newContext:async()=>({dispose:async()=>{},get:async()=>({ok:()=>true,body:async()=>Buffer.from('foto')}),post:async u=>({ok:()=>true,status:()=>200,json:async()=>({payload:u.endsWith('getImageEmbedding')?{id:'imagem-ficticia'}:u.endsWith('/byImage')?{items:[${JSON.stringify(item)}]}:u.endsWith('/prices')?{prices:[{minPrice:10,maxPrice:10,minQuantity:1}],variants:{v1:{pricePerItem:{amount:10},minQuantity:1}}}:{name:'Produto fictício',variants:[{id:'v1',mainAttribute:{key:'Tipo',value:'Unidade'}}]}})})})};`);
  // 57 produtos com resposta a cada 10 s ultrapassam cinco minutos, sem corte total.
  const positivoPlaywright = fs.readFileSync(path.join(tmp, "node_modules/playwright-core/index.js"), "utf8");
  gravar("node_modules/playwright-core/index.js", positivoPlaywright.replace("post:async u=>(", "post:async u=>(u.endsWith('getImageEmbedding')&&(global.__tempoLote+=10000),"));
  const filaLonga = Array.from({ length: 57 }, (_, i) => ({ id: "LONGO" + i, fotos: ["https://exemplo.invalid/foto.jpg"] }));
  gravar("dados/fila/longa.json", filaLonga);
  const longa = cp.spawnSync(process.execPath, ["-r", path.join(tmp, "prazo-lote.cjs"), path.join(tmp, "scripts/coleta.js"), "dados/fila/longa.json"], { cwd: tmp, env, encoding: "utf8", timeout: 30000 });
  assert.equal(longa.status, 0, longa.stderr);
  assert(filaLonga.every(j => {
    const r = JSON.parse(fs.readFileSync(path.join(tmp, "dados/resultados", j.id + ".json")));
    return !r.naoConsultado && r.candidatos.some(c => !c.erro);
  }), "todos os 57 produtos devem ser consultados mesmo após cinco minutos de progresso");
  gravar("node_modules/playwright-core/index.js", positivoPlaywright);
  gravar("capturar-ia.cjs", "require('child_process').spawn=(exe,args)=>{require('fs').writeFileSync('ids-ia.json',JSON.stringify(args.slice(1)));return {pid:process.pid,unref(){}}};");
  const alternativa = cp.spawnSync(process.execPath, ["-r", path.join(tmp, "capturar-ia.cjs"), path.join(tmp, "scripts/coleta.js"), "dados/fila/alternativa.json"], { cwd: tmp, env: { ...env, JOOM_VISAO: "1", JOOM_SEM_VISAO: "" }, encoding: "utf8", timeout: 15000 });
  assert.equal(alternativa.status, 0, alternativa.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, "ids-ia.json"))), ["ATUAL"]);
  gravar("sem-padrao/dados/resultados/ATUAL.json", { candidatos: [{ id }] });
  assert.deepEqual(Fornecedor.idsParaVisao(path.join(tmp, "sem-padrao"), [{ id: "ATUAL" }]), ["ATUAL"]);
  console.log("OK falta de progresso interrompe fila com aviso; fila alternativa confere só os IDs processados");
  gravar("scripts/esteira.js", fs.readFileSync(path.join(raiz, "scripts/esteira.js"), "utf8"));
  gravar("scripts/coleta.js", ""); gravar("scripts/calcular.js", ""); gravar("scripts/escolhas-da-funcao.js", "");
  gravar("scripts/montar-data.js", "require('fs').writeFileSync('argumentos-montagem.json',JSON.stringify(process.argv.slice(2)));");
  const esteira = cp.spawnSync(process.execPath, [path.join(tmp, "scripts/esteira.js")], { cwd: tmp, env: { ...env, JOOM_VISAO: "1", JOOM_SEM_VISAO: "" }, encoding: "utf8", timeout: 15000 });
  assert.equal(esteira.status, 0, esteira.stderr);
  assert(JSON.parse(fs.readFileSync(path.join(tmp, "argumentos-montagem.json"))).includes("--final"));
  console.log("OK fila sem fornecedores não dispara IA e a esteira monta o resultado final");


  // O vigia de verdade executa uma busca simulada na cópia, e deve publicar o aviso.
  gravar("scripts/buscar.js", `const fs=require('fs'),path=require('path');const dir=path.join(__dirname,'../dados/resultados');for(const f of fs.readdirSync(dir)){const a=path.join(dir,f);const t=new Date();fs.utimesSync(a,t,t);}`);
  const pedir = rodar("-e", ["require('./nucleo/tarefas').pedir('buscar')"]); assert.equal(pedir.status, 0, pedir.stderr);
  const vigia = rodar(path.join(tmp, "scripts/vigia.js"), ["--uma-vez"]); assert.equal(vigia.status, 0, vigia.stderr);
  const estado = JSON.parse(rodar("-e", ["console.log(JSON.stringify(require('./nucleo/tarefas').estadoAtual()))"]).stdout);
  assert.equal(estado.aviso, true); assert.match(estado.mensagem, /não foi possível confirmar fornecedores e preços/);
  assert.doesNotMatch(estado.mensagem, /O painel já tem o resultado/);
  assert.match(Fornecedor.resumoDaFila(tmp, Date.now() + 1000).mensagem, /não conseguiu conferir/);
  console.log("OK vigia real comunica ausência de fornecedores e interrupção, sem sucesso mudo");
  for (const caso of ["preco", "ausente", "antigo"]) {
    gravar("dados/fila/jobs.json", [{ id: "MLBregressao" }]);
    if (caso === "preco") gravar("dados/resultados/MLBregressao.json", precoFalhou);
    if (caso === "ausente") gravar("dados/fila/jobs.json", [{ id: "MLBinexistente" }]);
    gravar("scripts/buscar.js", caso === "antigo" ? "" : `const fs=require('fs'),path=require('path');const a=path.join(__dirname,'../dados/resultados/MLBregressao.json');if(fs.existsSync(a)){const t=new Date();fs.utimesSync(a,t,t);}`);
    assert.equal(rodar("-e", ["require('./nucleo/tarefas').pedir('buscar')"]).status, 0);
    assert.equal(rodar(path.join(tmp, "scripts/vigia.js"), ["--uma-vez"]).status, 0);
    const e = JSON.parse(rodar("-e", ["console.log(JSON.stringify(require('./nucleo/tarefas').estadoAtual()))"]).stdout);
    assert.equal(e.aviso, true, caso); assert.doesNotMatch(e.mensagem, /O painel já tem o resultado/);
  }
  console.log("OK falhas de preço, ficha, leitura e arquivo antigo continuam como aviso no vigia");

  // Página inteira: aviso produzido pelo vigia sobrevive à recarga, sem rede externa.
  const http = require("http"), vm = require("vm"), { chromium } = require("playwright-core");
  const demo = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(raiz, "data.demo.js"), "utf8"), demo);
  demo.window.JOOM_DATA.falhasFornecedor = [{ id: "PENDENTE", nome: "Produto fictício", acao: "ajustar-busca", motivo: "Este produto não foi consultado. Ajuste a busca com uma palavra mais específica.", estado: "falha" }];
  let estadoTela = estado;
  const servidor = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  await new Promise(ok => servidor.listen(0, "127.0.0.1", ok));
  const origem = "http://127.0.0.1:" + servidor.address().port;
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: require("../nucleo/browser").exigirCaminho() });
    const contexto = await browser.newContext();
    await contexto.route("**/*", async rota => {
      const u = new URL(rota.request().url());
      if (u.origin !== origem) return rota.abort();
      const json = corpo => rota.fulfill({ contentType: "application/json", body: JSON.stringify(corpo) });
      if (u.pathname === "/api/tarefa") return json({ estado: estadoTela, vigia: { dePe: true }, catalogo: [] });
      if (u.pathname === "/api/conexoes") return json({ joomPro: { ligado: true }, joomPulse: { ligado: true }, visao: { disponivel: false } });
      if (u.pathname === "/api/progresso") return json({ vazio: true });
      if (u.pathname === "/api/historico") return json({ buscas: [], palavras: [], melhores: [], resumo: {} });
      if (u.pathname === "/api/conferencia") return json({ conferencias: [] });
      if (u.pathname === "/api/regras" || u.pathname === "/api/custos") return json(JSON.parse(fs.readFileSync(path.join(raiz, "config", u.pathname.slice(5) + ".padrao.json"), "utf8")));
      if (u.pathname === "/data.js") return rota.fulfill({ contentType: "text/javascript", body: "window.JOOM_DATA=" + JSON.stringify(demo.window.JOOM_DATA) });
      const nome = u.pathname === "/" ? "index.html" : u.pathname.slice(1);
      if (/^(index\.html|app\.js|styles\.css|nucleo\/[a-z0-9-]+\.js)$/.test(nome)) {
        let fonte = fs.readFileSync(path.join(raiz, nome), "utf8");
        if (nome === "app.js" && process.argv.includes("--mutacao-ao-vivo")) {
          const alvo = "ultimaTarefa = (j && j.estado) || null; mostrarAvisoDaBusca(ultimaTarefa);";
          assert(fonte.includes(alvo)); fonte = fonte.replace(alvo, "ultimaTarefa = (j && j.estado) || null;");
        }
        return rota.fulfill({ contentType: nome.endsWith(".js") ? "text/javascript" : nome.endsWith(".css") ? "text/css" : "text/html", body: fonte });
      }
      return rota.fulfill({ status: 404, body: "" });
    });
    for (const largura of [1366, 375]) {
      const pagina = await contexto.newPage(); await pagina.setViewportSize({ width: largura, height: 900 });
      const erros = []; pagina.on("pageerror", e => erros.push(e.message));
      await pagina.goto(origem, { waitUntil: "networkidle" });
      const aviso = pagina.locator("#busca-resultado-aviso");
      assert(await aviso.isVisible()); assert.match(await aviso.innerText(), /não foi possível confirmar fornecedores e preços/);
      await pagina.reload({ waitUntil: "networkidle" }); assert(await aviso.isVisible());
      const ajustar = pagina.getByRole("button", { name: "Ajustar a busca", exact: true });
      assert(await ajustar.isVisible()); await ajustar.click();
      assert((await pagina.locator("body").innerText()).includes("Repetir a mesma palavra pode deixar os mesmos produtos pendentes"));
      const geometria = await pagina.evaluate(() => ({ largura: innerWidth, pagina: document.documentElement.scrollWidth,
        excessos: Array.from(document.querySelectorAll("body *")).filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => ({ tag: e.tagName, id: e.id, classe: e.className, direita: e.getBoundingClientRect().right })).slice(0, 15) }));
      assert(geometria.pagina <= geometria.largura + 1, JSON.stringify(geometria));
      if (process.argv.includes("--evidencias")) await aviso.screenshot({ path: path.join(tmp, "aviso-" + largura + ".png") });
      estadoTela = { id: "buscar", situacao: "rodando" };
      await pagina.reload({ waitUntil: "networkidle" }); assert(await aviso.isHidden());
      estadoTela = estado;
      await aviso.waitFor({ state: "visible", timeout: 25000 });
      assert.match(await aviso.innerText(), /não foi possível confirmar fornecedores e preços/);
      assert.deepEqual(erros, []); await pagina.close();
    }
    console.log("OK aviso visível em 1366/375 px, persiste após recarga e sai na próxima busca e reaparece ao terminar sem recarga");
  } finally { if (browser) await browser.close(); await new Promise(ok => servidor.close(ok)); }
  console.log("PASSOU: busca por imagem e recuperação limitada");
})().catch(e => { console.error(e.stack); process.exitCode = 1; });
