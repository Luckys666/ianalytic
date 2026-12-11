"use strict";
// Rodar travas existentes numa cópia de código, nunca configuração/dados reais.
const fs = require("fs"), path = require("path"), cp = require("child_process");
const ROOT = path.resolve(__dirname, "..");
const BASE = fs.mkdtempSync(path.join(require("os").tmpdir(),"ianalytic-demanda-"));
fs.mkdirSync(BASE, { recursive: true });
process.on("exit", function () {
  const tmp = path.resolve(require("os").tmpdir());
  if (path.dirname(path.resolve(BASE)) !== tmp || !path.basename(BASE).startsWith("ianalytic-demanda-")) throw Error("pasta temporaria inesperada");
  fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const isolated = fs.mkdtempSync(path.join(BASE, "travas-"));
const files = cp.execFileSync("git", ["ls-files", "-z"], { cwd: ROOT }).toString().split("\0").filter(Boolean);
for (const f of files.concat(["nucleo/demanda.js"])) {
  if (/^(dados\/|config\/)/.test(f) && !f.endsWith(".padrao.json")) continue;
  if (!/\.(js|json|html|css)$/.test(f)) continue;
  const target = path.join(isolated, f); fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(ROOT, f), target);
}
const tmp = path.join(isolated, "tmp"); fs.mkdirSync(tmp);
const preload = path.join(isolated, "home-vazio.js");
fs.writeFileSync(preload, "require('os').homedir=function(){return " + JSON.stringify(path.join(isolated, "home-vazio")) + "};");
const env = Object.assign({}, process.env, { TEMP: tmp, TMP: tmp, NODE_OPTIONS: "--require " + JSON.stringify(preload), JOOM_HOST: "127.0.0.1" });
let failed = false;
for (const name of ["testar-mesma-margem.js", "testar-comando-da-tela.js"]) {
  const result = cp.spawnSync(process.execPath, [path.join(isolated, "scripts", name)], { cwd: isolated, env, encoding: "utf8", timeout: 120000, windowsHide: true });
  fs.writeFileSync(path.join(isolated, name + ".txt"), (result.stdout || "") + (result.stderr || ""));
  console.log(name + ": " + (result.status === 0 ? "PASSOU" : "FALHOU"));
  if (result.status !== 0) { failed = true; console.log(((result.stdout || "") + (result.stderr || "")).split(/\r?\n/).filter(l => /ERRO|FALHOU|Error|error|Cannot/.test(l)).slice(0, 12).join("\n")); }
}
console.log("Relatórios das travas: " + path.relative(ROOT, isolated));
process.exitCode = failed ? 1 : 0;
