/* Atualizacao em duas etapas: previa sempre, gravacao so com --gravar.
   --fontes usa capturas oficiais locais. Sem a opcao, o coletor usa Chromium
   na pagina publica; --cdp reaproveita um navegador aberto, sem login novo. */
"use strict";
var fs = require("fs");
var path = require("path");
var Config = require("../nucleo/config.js");
var Tabela = require("../nucleo/comissoes-ml.js");

async function main(args) {
  var pos = args.indexOf("--fontes");
  var nova;
  if (pos < 0) {
    var idxCdp = args.indexOf("--cdp");
    if (idxCdp >= 0 && !args[idxCdp+1]) throw new Error("Informe a URL CDP do navegador ja aberto");
    nova = await require("./coletar-comissoes.js").coletar(Tabela.lerReferencia(Config.par("comissoes-ml")).tabela,
      { cdp: idxCdp >= 0 ? args[idxCdp+1] : undefined });
  } else {
    if (!args[pos+1]) throw new Error("Informe a pasta das capturas oficiais");
    function ler(nome) { return JSON.parse(fs.readFileSync(path.join(args[pos+1], nome), "utf8").replace(/^\uFEFF/, "")); }
    var extras;
    try { extras = ler("comissao-11-categorias.json"); } catch (e) { if (e.code !== "ENOENT") throw e; }
    nova = Tabela.importar(ler("comissao-por-categoria.json"), ler("faixa-reduzida-tabela.json"), extras);
  }
  var referencia = Config.par("comissoes-ml");
  var destinoTabela = args.includes("--padrao") ? referencia.ARQ_PADRAO : referencia.ARQ;
  var anterior;
  anterior = args.includes("--padrao") ? JSON.parse(fs.readFileSync(referencia.ARQ_PADRAO, "utf8")) : Tabela.lerReferencia(referencia).tabela;
  if (!anterior.categorias) anterior = { categorias: [] };
  var antes = new Map(anterior.categorias.map(function (c) { return [c.id,c]; }));
  var depois = new Map(nova.categorias.map(function (c) { return [c.id,c]; }));
  var mudancas = [];
  new Set([...antes.keys(), ...depois.keys()]).forEach(function (id) {
    if (JSON.stringify(antes.get(id)) !== JSON.stringify(depois.get(id)))
      mudancas.push({ id: id, antes: antes.get(id) || null, depois: depois.get(id) || null });
  });
  console.log(JSON.stringify({ dataAnterior: anterior.data, dataNova: nova.data, mudancas: mudancas }, null, 2));
  console.log(nova.cobertura);
  if (!args.includes("--padrao") && Tabela.selecionar(anterior,nova) !== nova)
    console.warn("Esta captura é anterior ou empata com a referência vigente; gravar a cópia local não muda a tabela escolhida pela busca.");
  if (args.includes("--gravar")) {
    var temp = destinoTabela + ".tmp";
    fs.writeFileSync(temp, JSON.stringify(nova, null, 2) + "\n");
    fs.renameSync(temp, destinoTabela);
    console.log("Tabela gravada apos a previa acima.");
  } else console.log("Previa: nada gravado. Confira e repita com --gravar.");
}
if (require.main === module) main(process.argv.slice(2)).catch(function (e) { console.error(e.message); process.exitCode = 1; });
module.exports = { main: main };
