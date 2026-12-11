/* Comissao da tabela oficial por categoria/tipo, sem token do ML.
   Falha ou ausencia deixa pct:null: vale a Memoria de custos, com aviso. */
"use strict";
var fs = require("fs");
var path = require("path");
var Config = require("../nucleo/config.js");
var Tabela = require("../nucleo/comissoes-ml.js");
function lerJson(p) { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "")); }
function lerSeExistir(p) { try { return lerJson(p); } catch (e) { return {}; } }

async function executar(opcoes) {
  opcoes = opcoes || {};
  var raiz = opcoes.raiz || path.join(__dirname, "..");
  var fila = path.join(raiz, "dados", "fila");
  fs.mkdirSync(fila, { recursive: true });
  // Invalida antes de ler a fila: JSON ausente/quebrado nao pode deixar
  // a comissao da busca anterior utilizavel por montar-data.
  fs.writeFileSync(path.join(fila, "comissoes.json"), JSON.stringify({ itens: {},
    aviso: "Comissões não medidas nesta rodada; use o padrão da Memória de custos." }));
  var dadosFila;
  try {
    dadosFila = lerJson(path.join(fila,"meli.json"));
    if (!dadosFila || (dadosFila.produtos != null && !Array.isArray(dadosFila.produtos))) throw new Error("Formato invalido");
  } catch (e) {
    throw new Error('Não há busca válida em dados/fila/meli.json. Faça uma busca pelo painel ou execute: node scripts/buscar.js "<termo>"');
  }
  var produtos = (dadosFila.produtos || []).filter(function (p) {
    return p.id && Number.isFinite(p.menorPreco) && p.menorPreco > 0;
  });
  var tabela = null, erroTabela = null, erroMetadados = null, avisosReferencia = [];
  try {
    var referencia = Config.naRaiz(raiz).par("comissoes-ml");
    var leitura = Tabela.lerReferencia(referencia);
    tabela = leitura.tabela;
    avisosReferencia = leitura.avisos;
    avisosReferencia.forEach(function (a) { console.warn(a); });
    referencia.garantir(function (msg) {
      console.log(msg.replace(", e nenhuma atualização passa por cima.",
        ". A busca usa a referência oficial mais recente."));
    }, "[comissão]", "pelo atualizador de comissões");
  } catch (e) {
    console.warn("Tabela de comissões indisponível: " + e.message + ". Reinstale o pacote para restaurar a referência; a busca seguirá com a comissão padrão.");
    erroTabela = "A tabela de comissões não pôde ser lida; usando a comissão padrão.";
  }
  // Categoria e tipo podem mudar entre buscas. Nunca reutiliza o snapshot
  // anterior como medicao atual; metadados injetados sao apenas do chamador.
  var meta = opcoes.metadados || {};
  var faltando = produtos.filter(function (p) { return !meta[p.id] || !meta[p.id].categoria || !meta[p.id].tipo; }).map(function (p) { return p.id; });
  if (faltando.length && !opcoes.semRede) {
    try {
      var pulse = opcoes.pulse || require("./mercado-joompulse.js");
      console.log("Obtendo categoria e tipo de " + faltando.length + " anúncios…");
      await pulse.conectar();
      for (var i = 0; i < faltando.length; i += 30) {
        console.log("Metadados: lote " + (Math.floor(i/30)+1) + " de " + Math.ceil(faltando.length/30));
        var linhas = await pulse.consultar({ dimensions: ["MlbProductsSortedByItemId.id",
          "MlbProductsSortedByItemId.categoryId", "MlbProductsSortedByItemId.listingType"],
          filters: [{ member: "MlbProductsSortedByItemId.id", operator: "equals", values: faltando.slice(i,i+30) }], limit: 100 });
        linhas.forEach(function (l) { meta[l.id] = { categoria: l.categoryId, tipo: l.listingType }; });
      }
    } catch (e) {
      console.warn("Metadados nao medidos: " + e.message);
      erroMetadados = "Não foi possível obter a categoria e o tipo nesta busca; usando a comissão padrão.";
    }
  }
  var categorias = lerSeExistir(path.join(fila, "categorias-ml.json"));
  var bloqueado = false, ultimoPedido = 0, tentadas = new Set(), falhasCategorias = {};
  var pendentes = new Set(produtos.map(function (p) { return meta[p.id] || {}; }).filter(function (m) {
    return tabela && !tabela.somenteFolhas && !m.pais && /^MLB\d+$/.test(m.categoria || "") &&
      !categorias[m.categoria] && !(tabela.paisConhecidos && tabela.paisConhecidos[m.categoria]) &&
      !tabela.categorias.some(function (c) { return c.id === m.categoria; });
  }).map(function (m) { return m.categoria; }));
  async function paisDe(id) {
    if (tabela && tabela.paisConhecidos && Array.isArray(tabela.paisConhecidos[id])) return tabela.paisConhecidos[id];
    if (categorias[id]) return categorias[id];
    // Sem cobertura herdavel, a rede nao produziria um percentual utilizavel.
    if (!tabela.categorias.some(function (c) { return Array.isArray(c.descendentesConfirmados) && c.descendentesConfirmados.length; })) return [];
    if (opcoes.semRede || bloqueado || tentadas.has(id) || !/^MLB\d+$/.test(id || "")) return [];
    tentadas.add(id);
    await new Promise(function (r) { setTimeout(r, Math.max(0, 2000 - (Date.now() - ultimoPedido))); });
    ultimoPedido = Date.now();
    console.log("Consultando a ascendência: " + tentadas.size + " de " + pendentes.size + " — categoria " + id + "…");
    try {
      var res = await (opcoes.fetch || fetch)("https://api.mercadolibre.com/categories/" + id,
        { signal: AbortSignal.timeout(15000) });
      if (res.status === 403 || res.status === 429) {
        bloqueado = res.status;
        console.warn("ML HTTP " + res.status + ": interrompi as consultas de categorias; usando comissão padrão quando faltar cobertura.");
      }
      if (!res.ok) {
        falhasCategorias[id] = (res.status === 403 || res.status === 429) ?
          "O ML não permitiu consultar a categoria; usando a comissão padrão." :
          "Não foi possível consultar a categoria no ML; comissão padrão.";
        return [];
      }
      var cat = await res.json();
      if (!Array.isArray(cat.path_from_root) || !cat.path_from_root.length) throw new Error("Resposta sem ascendencia valida");
      categorias[id] = cat.path_from_root.map(function (c) { return c.id; }).filter(function (v) { return v !== id; }).reverse();
      return categorias[id];
    } catch (e) {
      console.warn("Categoria " + id + " nao consultada: " + e.message);
      falhasCategorias[id] = "Não foi possível consultar a categoria no ML; comissão padrão.";
      return [];
    }
  }
  var saida = {}, padroes = 0;
  for (var p of produtos) {
    var m = meta[p.id] || {};
    var taxa = tabela && Tabela.resolver(tabela, m.categoria, m.tipo, p.menorPreco, []);
    if (!taxa && tabela && m.categoria && ["gold_special","gold_pro"].indexOf(m.tipo) >= 0 &&
        (m.pais || !tabela.somenteFolhas)) taxa = Tabela.resolver(tabela, m.categoria, m.tipo,
      p.menorPreco, m.pais || await paisDe(m.categoria));
    var aviso = erroTabela || ((!m.categoria || !m.tipo) ? (erroMetadados ||
      "Categoria ou tipo do anúncio não informado; comissão padrão.") : falhasCategorias[m.categoria] ||
      (bloqueado ? "As consultas de categorias do ML foram interrompidas; comissão padrão." :
        "Comissão padrão: categoria ou tipo sem cobertura confirmada na tabela do ML."));
    saida[p.id] = taxa || { pct: null, categoria: m.categoria || null,
      listingType: m.tipo || null, fonte: "padrao", aviso: aviso };
    saida[p.id].precoBase = p.menorPreco;
    if (!taxa || !Number.isFinite(taxa.pct)) padroes++;
    if (taxa && avisosReferencia.length) saida[p.id].aviso = [taxa.aviso].concat(avisosReferencia).filter(Boolean).join(" ");
  }
  fs.mkdirSync(fila, { recursive: true });
  fs.writeFileSync(path.join(fila, "categorias-ml.json"), JSON.stringify(categorias, null, 2));
  fs.writeFileSync(path.join(fila, "meta-anuncios.json"), JSON.stringify({ itens: meta }, null, 2));
  var resultado = { quando: new Date().toISOString(), itens: saida, padroes: padroes, bloqueado: bloqueado,
    _nota: "Comissão da tabela do ML; pct nulo = comissão padrão da Memória de custos, não zero." };
  fs.writeFileSync(path.join(fila, "comissoes.json"), JSON.stringify(resultado, null, 2));
  console.log("Comissão da tabela: " + (produtos.length - padroes) + " · comissão padrão: " + padroes);
  return resultado;
}
if (require.main === module) executar({ semRede: process.argv.includes("--sem-rede") }).catch(function (e) {
  console.error("comissao-ml falhou: " + e.message); process.exitCode = 1;
});
module.exports = { executar: executar };
