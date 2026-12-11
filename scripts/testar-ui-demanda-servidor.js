"use strict";
// Servidor real, somente raiz inventada e home isolado; nenhum vigia.
const fs = require("fs"), path = require("path"), cp = require("child_process"), http = require("http"), assert = require("assert");
const ROOT = path.resolve(__dirname, "..");
const BASE = fs.mkdtempSync(path.join(require("os").tmpdir(),"ianalytic-demanda-"));
fs.mkdirSync(BASE, { recursive: true });
process.on("exit", function () {
  const tmp = path.resolve(require("os").tmpdir());
  if (path.dirname(path.resolve(BASE)) !== tmp || !path.basename(BASE).startsWith("ianalytic-demanda-")) throw Error("pasta temporaria inesperada");
  fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const isolated = fs.mkdtempSync(path.join(BASE, "server-"));
const write = (f, value) => { const target = path.join(isolated, f); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, typeof value === "string" ? value : JSON.stringify(value)); };
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
let checks = 0;
function check(name, v) { assert(v, name); checks++; }
function request(port, url, body) { return new Promise((resolve, reject) => {
  const req = http.request({ host: "127.0.0.1", port, path: url, method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" } }, res => { let out = ""; res.on("data", b => out += b); res.on("end", () => resolve({ status: res.statusCode, pid: res.headers["x-ianalytic-pid"], body: JSON.parse(out) })); });
  req.setTimeout(5000, () => req.destroy(Error("timeout servidor fixture"))); req.on("error", reject); req.end(body ? JSON.stringify(body) : undefined);
}); }
async function main() {
  check("raiz isolada ignorada", path.dirname(isolated) === BASE);
  write("server.js", read("server.js"));
  write("index.html", "<!doctype html><title>Fixture offline</title>");
  for (const f of fs.readdirSync(path.join(ROOT, "nucleo"))) if (/\.(js|json)$/.test(f)) write("nucleo/" + f, read("nucleo/" + f));
  for (const f of fs.readdirSync(path.join(ROOT, "config"))) if (f.endsWith(".padrao.json")) write("config/" + f, read("config/" + f));
  fs.mkdirSync(path.join(isolated, "scripts")); fs.mkdirSync(path.join(isolated, "node_modules"));
  const scripts = cp.execFileSync("git", ["ls-files", "scripts"], { cwd: ROOT, encoding: "utf8" }).trim().split(/\r?\n/);
  for (const f of scripts) if (f.endsWith(".js")) write(f, read(f));
  // Não consultar cofres, tokens ou perfis da pessoa nesta prova.
  write("home-isolado.js", "require('os').homedir=function(){return " + JSON.stringify(path.join(isolated, "home-vazio")) + "};");
  const pedido = "server-fixture", quando = "2026-10-13T10:00:00Z";
  const m = extra => Object.assign({ estado: "medida", valor: 0, fonte: "mercado_livre", pedido, quando, cobertura: { medidos: 1, total: 1 }, escopo: "proprio" }, extra);
  write("dados/fila/meli.json", { pedido, geradoEm: quando, produtos: [{ id: "MLB000001" }, { id: "MLB000002" }] });
  write("dados/fila/visitas.json", { pedido, geradoEm: quando, estados: { MLB000001: m({}), MLB000002: m({ estado: "indisponivel", motivo: "403", valor: null, escopo: "terceiros" }) } });
  write("dados/fila/avaliacoes.json", { pedido, quando, fonte: "joom_pulse", estados: { MLB000001: m({ fonte: "joom_pulse", valor: 2 }), MLB000002: m({ fonte: "joom_pulse", valor: 0 }) } });
  const child = cp.spawn(process.execPath, ["--require", path.join(isolated, "home-isolado.js"), path.join(isolated, "server.js")], { cwd: isolated, env: Object.assign({}, process.env, { JOOM_SEM_VIGIA: "1", PORTA: "0", JOOM_HOST: "127.0.0.1", JOOM_PEDIDOS_DIR: path.join(isolated, "dados/pedidos"), JOOM_TAREFAS_DIR: path.join(isolated, "dados/tarefas"), JOOM_TRAVA_ARQ: path.join(isolated, "dados/trava.json") }), windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  try {
    const port = await new Promise((resolve, reject) => { let out = ""; const timer = setTimeout(() => reject(Error("servidor não iniciou")), 15000); child.stdout.on("data", b => { out += b; const match = out.match(/IAnalytic em http:\/\/127\.0\.0\.1:(\d+)\r?\n/); if (match) { clearTimeout(timer); resolve(Number(match[1])); } }); child.stderr.on("data", () => {}); child.on("error", e => { clearTimeout(timer); reject(e); }); child.on("exit", () => { clearTimeout(timer); reject(Error("servidor saiu antes de iniciar")); }); });
    const c = await request(port, "/api/conexoes");
    check("responde servidor owned", String(c.pid) === String(child.pid));
    check("ML sem requisito de autenticação", !("obrigatoriaBusca" in c.body.mercadoLivre));
    check("conta não inventa capacidade", !("ligado" in c.body.mercadoLivre) && !("comando" in c.body.mercadoLivre));
    check("misto próprio zero + terceiros403 cobertura honesta", c.body.mercadoLivre.metricas.visitas.estado === "parcial" && c.body.mercadoLivre.metricas.visitas.cobertura.medidos === 1 && c.body.mercadoLivre.metricas.visitas.cobertura.total === 2);
    check("avaliações Pulse independentes", c.body.joomPulse.metricas.avaliacoes.estado === "medida");
    check("Joom serviços requisitos declarados", c.body.joomPulse.obrigatoriaBusca && c.body.joomPro.obrigatoriaBusca);
    check("ações Joom são botões sem comando concorrente", c.body.joomPulse.tarefa === "conectar-joompulse" && !c.body.joomPulse.comando && c.body.joomPro.tarefa === "conectar-joompro" && !c.body.joomPro.comando);
    const bad = await request(port, "/api/tarefa", { id: "comando-inventado" });
    check("lista tarefas permanece fechada", bad.status === 400);
    const task = await request(port, "/api/tarefa", { id: "remontar" });
    check("tarefa UI somente registra", task.status === 200 || task.status === 202);
    check("não executou montagem sem vigia", !fs.existsSync(path.join(isolated, "data.js")));
    write("dados/fila/visitas.json", { pedido, geradoEm: quando, estados: { MLB000001: m({ valor: 300 }), MLB000002: m({ valor: 50, escopo: "terceiros" }) } });
    const recovered = await request(port, "/api/conexoes");
    check("recuperação sem cache negativo", recovered.body.mercadoLivre.metricas.visitas.estado === "medida" && recovered.body.mercadoLivre.metricas.visitas.cobertura.medidos === 2);
    write("dados/fila/visitas.json", { pedido: "outra-busca", geradoEm: quando, itens: { MLB000001: { visitas30d: 900 } } });
    const stale = await request(port, "/api/conexoes");
    check("medição velha não vira capacidade atual", stale.body.mercadoLivre.metricas.visitas.estado === "stale");
    write("resultado.json", { checks, offline: true });
    console.log(checks + " provas servidor offline passaram; raiz " + path.relative(ROOT, isolated));
  } finally { child.kill(); await new Promise(r => child.exitCode !== null ? r() : child.once("exit", r)); }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
