/* Compara tabela atual com uma medicao privada ja salva. Sem rede. Os IDs e
   precos da busca ficam em dados/ ou na saida explicita, nunca em fixtures. */
"use strict";
var fs = require("fs");
var path = require("path");
var T = require("../nucleo/comissoes-ml.js");
function comparar(tabela, medidas) {
  T.validaTabela(tabela);
  if (!medidas || !medidas.itens || !Object.keys(medidas.itens).length) throw new Error("Arquivo sem comissoes medidas");
  var casos = Object.keys(medidas.itens).map(function (id) {
    var m = medidas.itens[id];
    if (!Number.isFinite(m.pct) || !Number.isFinite(m.precoBase) || m.precoBase <= 0)
      throw new Error("Medicao invalida: " + id);
    var taxa = T.resolver(tabela, m.categoria, m.listingType, m.precoBase,
      (tabela.paisConhecidos || {})[m.categoria]);
    return { id: id, categoria: m.categoria, tipo: m.listingType, preco: m.precoBase,
      medida: m.pct, tabela: taxa ? taxa.pct : null,
      diferencaPp: taxa ? Math.abs(taxa.pct - m.pct) : null,
      excecao: taxa ? null : "Sem categoria ou tipo confirmado; usa comissao padrao com aviso." };
  });
  var conhecidas = casos.filter(function (c) { return c.tabela != null; });
  return { dataTabela: tabela.data, quandoMedido: medidas.quando || null,
    total: casos.length, comCobertura: conhecidas.length,
    semCobertura: casos.length - conhecidas.length,
    foraDoLimite: conhecidas.filter(function (c) { return c.diferencaPp >= 1; }).length,
    maiorDiferencaPp: conhecidas.length ? Math.max.apply(null, conhecidas.map(function (c) { return c.diferencaPp; })) : null,
    casos: casos };
}
if (require.main === module) {
  try {
    var args = process.argv.slice(2), pos = args.indexOf("--medidas"), out = args.indexOf("--saida");
    if (pos < 0 || !args[pos+1]) throw new Error("Use --medidas <comissoes.json> [--saida <arquivo>]");
    var tabela = T.lerReferencia(require("../nucleo/config.js").par("comissoes-ml")).tabela;
    var relatorio = comparar(tabela, JSON.parse(fs.readFileSync(args[pos+1], "utf8").replace(/^\uFEFF/, "")));
    var destino = out >= 0 ? args[out+1] : path.join(__dirname,"..","dados","comparacao-comissoes.json");
    if (!destino) throw new Error("Informe o arquivo de saida");
    fs.mkdirSync(path.dirname(path.resolve(destino)), { recursive: true });
    fs.writeFileSync(destino, JSON.stringify(relatorio,null,2) + "\n");
    console.log(relatorio.total + " anuncios · " + relatorio.comCobertura + " com cobertura · maior diferenca " +
      relatorio.maiorDiferencaPp + " pp · fora do limite " + relatorio.foraDoLimite + " · sem cobertura " + relatorio.semCobertura);
    if (relatorio.semCobertura || relatorio.foraDoLimite) process.exitCode = 1;
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { comparar: comparar };
