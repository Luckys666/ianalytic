/* Gh falso: exercita a etapa inteira, incluindo download/upload dos bytes.
   Nenhum comando externo nem chamada de rede é permitido por este dublê. */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const arquivo = path.join(__dirname, "publicar-anexos.js");
if (!fs.existsSync(arquivo)) {
  console.log("Publicação: não se aplica a esta cópia — os scripts da oficina não acompanham o pacote.");
  process.exit(0);
}
const fonte = fs.readFileSync(arquivo, "utf8");
const base = path.resolve(process.env.JOOM_TESTES_DIR || path.join(__dirname, "../dados/testes"), "publicar-anexos", new Date().toISOString().slice(0, 10));
fs.mkdirSync(base, { recursive: true });
const tmp = fs.mkdtempSync(path.join(base, "teste-"));
const tag = "v1.3.0", head = "a".repeat(40), commit = "b".repeat(40);
const nomes = ["ianalytic-v1.3.0.zip", "IAnalytic-Setup.exe", "IAnalytic-Windows-x64.zip"];
function carregar(texto) {
  const sandbox = { require, module: { exports: {} }, console, Buffer, __dirname };
  vm.runInNewContext(texto, sandbox, { filename: arquivo });
  return sandbox.module.exports;
}
function caso(modulo, tipo) {
  const chamadas = [], concluidos = new Set();
  let criado = false, espelhado = false, destino;
  const origem = { tag_name: tag, name: "IAnalytic " + tag, body: "Notas versionadas\n", draft: false, prerelease: false,
    target_commitish: head, assets: nomes.map(name => ({ name })) };
  if (tipo === "anexo faltando") origem.assets.pop();
  if (["release já igual", "release já diferente", "bytes diferentes", "tag diferente", "anexo extra"].includes(tipo)) {
    destino = { ...origem, target_commitish: commit, assets: origem.assets.slice() };
    if (tipo === "release já diferente") destino.body = "Outro texto";
    if (tipo === "anexo extra") destino.assets.push({ name: "extra.zip" });
  }
  const naoExiste = () => { const e = new Error("HTTP 404"); e.stderr = "gh: Not Found (HTTP 404)"; throw e; };
  const gh = args => {
    chamadas.push(args);
    const valor = flag => args[args.indexOf(flag) + 1];
    if (args[0] === "run" && args[1] === "list") {
      assert.equal(valor("--branch"), tag); assert.equal(valor("--event"), "push");
      const workflow = valor("--workflow");
      const pendente = workflow === "instalador.yml" && tipo === "instalador rodando";
      const falhou = workflow === "instalador.yml" && tipo === "instalador falhou";
      if (!pendente && !falhou) concluidos.add(workflow);
      return JSON.stringify([{ databaseId: "outro", headSha: "c".repeat(40), headBranch: "v9.9.9", status: "completed", conclusion: "success" },
        { databaseId: workflow, headSha: head, headBranch: tag, status: pendente ? "in_progress" : "completed", conclusion: falhou ? "failure" : "success" }]);
    }
    if (args[0] === "run" && args[1] === "watch") {
      assert.equal(args[2], "instalador.yml"); assert(args.includes("--exit-status"));
      concluidos.add(args[2]); return "";
    }
    if (args[0] === "run" && args[1] === "view") {
      return JSON.stringify({ headSha: head, headBranch: tag, status: "completed", conclusion: "success" });
    }
    if (args[0] === "api") {
      if (args[1].endsWith("/releases?per_page=100")) {
        assert(args.includes("--paginate"));
        return tipo === "rascunho pendente" ? "123" : "";
      }
      if (args[1].includes("/git/ref/")) {
        if (!destino) return naoExiste();
        return JSON.stringify({ object: { type: "commit", sha: tipo === "tag diferente" ? head : commit } });
      }
      if (args[1].includes("/hackaton-joom/")) return JSON.stringify(origem);
      if (tipo === "rede falhou") throw new Error("HTTP 503");
      return destino ? JSON.stringify(destino) : naoExiste();
    }
    if (args[0] === "release" && args[1] === "download") {
      const lado = valor("--repo").endsWith("/ianalytic") ? "destino" : "origem";
      for (const nome of nomes) fs.writeFileSync(path.join(valor("--dir"), nome),
        tipo === "bytes diferentes" && lado === "destino" ? "alterado" : "bytes de " + nome);
      return "";
    }
    if (args[0] === "release" && args[1] === "create") {
      assert(espelhado); assert.equal(valor("--target"), commit);
      assert.equal(fs.readFileSync(valor("--notes-file"), "utf8"), origem.body);
      for (const nome of nomes) {
        const anexo = args.find(a => a.endsWith(path.sep + nome));
        assert.equal(fs.readFileSync(anexo, "utf8"), "bytes de " + nome);
      }
      criado = true; destino = { ...origem, target_commitish: commit }; return "";
    }
    throw new Error("Comando não previsto: " + args.join(" "));
  };
  let erro;
  try {
    modulo.executar({ tag, head, gh, temporarios: tmp, pausa() {} }, () => {
      assert(concluidos.has("release.yml") && concluidos.has("instalador.yml"), "espelho começou antes dos dois workflows");
      espelhado = true; return commit;
    });
  } catch (e) { erro = e; }
  const esperado = {
    "instalador falhou": /instalador.yml não terminou com sucesso/,
    "anexo faltando": /Anexos ausentes/,
    "release já diferente": /já existe diferente/,
    "bytes diferentes": /SHA256 diferente/,
    "tag diferente": /Tag do espelho aponta/,
    "anexo extra": /Anexos ausentes/,
    "rede falhou": /HTTP 503/,
    "rascunho pendente": /Já existe release pendente/
  }[tipo];
  if (esperado) { assert(erro, tipo + " deveria falhar"); assert.match(erro.message, esperado); assert(!criado); }
  else { if (erro) throw erro; assert.equal(criado, tipo !== "release já igual"); }
  if (tipo === "instalador falhou") assert(!espelhado);
  if (tipo === "instalador rodando") assert(chamadas.some(a => a[0] === "run" && a[1] === "watch"));
  assert.equal(fs.readdirSync(tmp).length, 0, "temporários não foram limpos");
}
try {
  const atributo = require("child_process").execFileSync("git",
    ["check-attr", "export-ignore", "--", "scripts/testar-publicar-anexos.js"],
    { cwd: path.join(__dirname, ".."), encoding: "utf8" });
  assert(!atributo.trim().endsWith(": set"), "a suíte do pacote precisa levar esta trava");
  // Mesmo arquivo que vai na release, sem os scripts internos da oficina.
  const pacoteRaiz = path.join(tmp, "pacote");
  const pacote = path.join(pacoteRaiz, "scripts");
  fs.mkdirSync(pacote, { recursive: true });
  fs.copyFileSync(__filename, path.join(pacote, "testar-publicar-anexos.js"));
  const aviso = require("child_process").execFileSync(process.execPath,
    [path.join(pacote, "testar-publicar-anexos.js")], { encoding: "utf8" });
  assert(aviso.includes("não se aplica a esta cópia"));
  console.log("OK — cópia distribuída sem scripts da oficina sai com aviso e código 0");
  // Recoloca o defeito de empacotamento numa cópia mínima, nunca na árvore real.
  fs.writeFileSync(path.join(pacote, "publicar-anexos.js"), fonte);
  fs.writeFileSync(path.join(pacoteRaiz, ".gitattributes"), "scripts/testar-publicar-anexos.js export-ignore\n");
  require("child_process").execFileSync("git", ["init", "-q"], { cwd: pacoteRaiz });
  const mutacaoPacote = require("child_process").spawnSync(process.execPath,
    [path.join(pacote, "testar-publicar-anexos.js")], { encoding: "utf8" });
  assert.notEqual(mutacaoPacote.status, 0);
  assert(mutacaoPacote.stderr.includes("a suíte do pacote precisa levar esta trava"));
  fs.rmSync(pacoteRaiz, { recursive: true, force: true });
  console.log("OK — mutação que exclui a trava do pacote REPROVADA");
  const modulo = carregar(fonte);
  for (const tipo of ["caminho feliz", "instalador rodando", "instalador falhou", "anexo faltando", "release já igual", "release já diferente", "bytes diferentes", "tag diferente", "anexo extra", "rede falhou", "rascunho pendente"]) {
    caso(modulo, tipo); console.log("OK — " + tipo);
  }
  const mutante = fonte.replace('["release.yml", "instalador.yml"]', '["release.yml"]');
  assert.notEqual(mutante, fonte, "mutação precisa entrar");
  assert.throws(() => caso(carregar(mutante), "instalador rodando"), /antes dos dois workflows/);
  console.log("OK — mutação sem espera do instalador REPROVADA pela trava");
  // O caminho de produção tem de invocar a etapa que os cenários exercitam.
  const publicar = fs.readFileSync(path.join(__dirname, "publicar.js"), "utf8");
  assert(publicar.includes('"publicar-espelho.js"), "--release", "v" + VERSAO'));
  const espelho = fs.readFileSync(path.join(__dirname, "publicar-espelho.js"), "utf8");
  assert(espelho.includes('.executar({ tag, head: commit }, publicarCommit)'));
  console.log("Publicação: todos os cenários passaram, sem GitHub real.");
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
