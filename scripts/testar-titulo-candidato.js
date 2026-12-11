"use strict";
var assert = require("assert");
var Coleta = require("./coleta.js");
var Titulos = require("../nucleo/titulos.js");
function resposta(payload, status) {
  return { ok: function () { return !status || status === 200; }, status: function () { return status || 200; },
    json: async function () { return { payload: payload }; }, text: async function () { return payload; } };
}
(async function () {
  var chamadas = [], paginas = 0;
  var ctx = {
    post: async function (url, opts) {
      chamadas.push(opts && opts.headers && opts.headers["accept-language"] || "pt");
      return resposta({ name: opts ? "Test cutting disc" : "   ", variants: [{ id: "v1", mainAttribute: { value: "115mm" } }] });
    },
    get: async function () { paginas++; return resposta("<title>Nome de teste da página</title>"); }
  };
  var ingles = await Coleta.fichaDe(ctx, "produto-de-teste");
  assert.equal(ingles.titulo, "Test cutting disc");
  assert.equal(ingles.tituloIdioma, "en");
  assert.deepEqual(chamadas, ["pt", "en"]);
  assert.equal(paginas, 0);
  assert.equal(ingles.porVariante.v1.nome, "115mm");
  ctx.post = async function () { return resposta({ name: null, variants: [{ id: "v1", mainAttribute: { value: "115mm" } }] }); };
  var chamadasAntes = chamadas.length;
  ctx.post = async function () { chamadas.push("engName"); return resposta({name:" ", engName:"English name"}); };
  var campoIngles = await Coleta.fichaDe(ctx,"produto-de-teste");
  assert.equal(campoIngles.titulo,"English name");
  assert.equal(campoIngles.tituloIdioma,"en");
  assert.equal(chamadas.length-chamadasAntes,1);
  ctx.post = async function () { return resposta({ name: null, variants: [{ id: "v1", mainAttribute: { value: "115mm" } }] }); };
  var pagina = await Coleta.fichaDe(ctx, "produto-de-teste");
  assert.equal(pagina.titulo, "Nome de teste da página");
  assert.equal(pagina.porVariante.v1.nome, "115mm");
  ctx.get = async function () { return resposta("", 404); };
  var ausente = await Coleta.fichaDe(ctx, "produto-de-teste");
  assert.equal(ausente.titulo, null);
  assert.equal(ausente.semTitulo, true);
  assert.equal(ausente.porVariante.v1.nome, "115mm");
  assert.equal(Titulos.ausentes([{ titulo: "ok" }, { titulo: null }, { titulo: "  " }, { nome: "nome antigo" }]), 2);
  ctx.post = async function () { throw Error("offline"); };
  ctx.get = async function () { throw Error("offline"); };
  assert.equal((await Coleta.fichaDe(ctx, "produto-de-teste")).semTitulo, true);
  var fonte = require("fs").readFileSync(require("path").join(__dirname,"../app.js"),"utf8");
  var resumo = new Function("return (" + fonte.match(/function resumoDeTitulos\(dados\) \{[\s\S]*?\n  \}/)[0] + ");")();
  assert.ok(resumo({candidatosSemTitulo:1}).includes("1 fornecedor encontrado"));
  assert.ok(!resumo({candidatosSemTitulo:3}).includes("Fora do painel"));
  assert.ok(resumo({arquivosDeCandidatosNaoLidos:1}).includes("incompleta"));
  console.log("18 provas offline: inglês, página, metadados preservados e contador de títulos ausentes.");
})().catch(function (e) { console.error(e.message); process.exitCode = 1; });
