/* ============================================================
   testar-funcao.js — regressao do lexico da conferencia funcional

   A REDE DE SEGURANCA. Roda o funcao-lexico.js contra o golden set
   (casos-funcao.json) e falha se algum caso conhecido mudou de classe.
   Assim uma regra nova (uma familia, um ajuste de spec) nunca quebra um
   produto especifico sem voce ver.

       node scripts/testar-funcao.js

   Regra do projeto: "testar regra nova em 20s antes de gastar 20min"
   (RETOMAR.md). Este e esse teste de 20s. Rode a cada mexida no lexico.
   Quando o Haiku corrigir o lexico em producao, ADICIONE o caso aqui —
   e assim que o lexico aprende sem regredir.

   Sai com codigo 1 se algum caso falhar (da para usar em hook/CI).
   ============================================================ */

var fs = require("fs");
var path = require("path");
var L = require("./funcao-lexico.js");

var dados = JSON.parse(fs.readFileSync(path.join(__dirname, "casos-funcao.json"), "utf8"));
var casos = dados.casos || [];

var falhas = [], porGrupo = {};
casos.forEach(function (c) {
  var obtido = L.classificar(c.alvo, c.titulo);
  var aceitos = String(c.esperado).split("|");
  var ok = aceitos.indexOf(obtido) !== -1;
  var g = c.grupo || "geral";
  porGrupo[g] = porGrupo[g] || { ok: 0, total: 0 };
  porGrupo[g].total++;
  if (ok) porGrupo[g].ok++;
  else falhas.push({ grupo: g, alvo: c.alvo, titulo: c.titulo, esperado: c.esperado, obtido: obtido });
});

console.log("CONFERENCIA FUNCIONAL — regressao do lexico\n");
Object.keys(porGrupo).forEach(function (g) {
  var r = porGrupo[g];
  var marca = r.ok === r.total ? "OK " : "!! ";
  console.log("  " + marca + g + "  " + r.ok + "/" + r.total);
});

if (falhas.length) {
  console.log("\n" + falhas.length + " FALHA(S):");
  falhas.forEach(function (f) {
    console.log("  [" + f.grupo + "] esperado " + f.esperado + " · obtido " + f.obtido);
    console.log("     alvo:   " + f.alvo);
    console.log("     titulo: " + f.titulo);
  });
  process.exit(1);
} else {
  console.log("\nTUDO VERDE · " + casos.length + " casos · o lexico nao regrediu.");
}
