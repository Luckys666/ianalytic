/* Tabela publica do ML. Nunca transforma uma folha amostrada em tarifa de
   todos os seus irmaos. O chamador fornece a ascendencia conhecida, mais
   proxima primeiro; sem cobertura, a Memoria de custos continua valendo. */
"use strict";

function validaTabela(t) {
  if (!t || t.versao !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(t.data || "") ||
      !Array.isArray(t.categorias) || !t.categorias.length ||
      t.fonte !== "https://www.mercadolivre.com.br/landing/custos-de-venda/tarifas-de-venda") {
    throw new Error("Tabela de comissoes invalida ou sem fonte/data oficial");
  }
  var dia = new Date(t.data + "T12:00:00Z");
  if (!Number.isFinite(dia.getTime()) || dia.toISOString().slice(0,10) !== t.data ||
      (t.coletadoEm != null && !Number.isFinite(Date.parse(t.coletadoEm)))) throw new Error("Data de referencia invalida");
  var ids = new Set();
  t.categorias.forEach(function (c) {
    if (!/^MLB\d+$/.test(c.id) || ids.has(c.id)) throw new Error("Categoria invalida/duplicada");
    ids.add(c.id);
    ["gold_special", "gold_pro"].forEach(function (tipo) {
      if (typeof c[tipo] !== "number" || !Number.isFinite(c[tipo]) || c[tipo] <= 0 || c[tipo] > 100)
        throw new Error("Percentual invalido: " + c.id);
    });
    if (c.desconto) ["gold_special", "gold_pro"].forEach(function (tipo) {
      if (typeof c.desconto[tipo] !== "number" || !Number.isFinite(c.desconto[tipo]) ||
          c.desconto[tipo] < 0 || c.desconto[tipo] >= c[tipo]) throw new Error("Desconto invalido");
    });
  });
  return t;
}

function selecionar(padrao, local) {
  if (padrao) validaTabela(padrao);
  if (local) validaTabela(local);
  if (!padrao && !local) throw new Error("Nenhuma tabela oficial valida disponivel");
  if (!padrao) return local;
  if (!local) return padrao;
  function instante(t) { return Date.parse(t.coletadoEm || t.data + "T00:00:00-03:00"); }
  // Empate favorece o padrao: uma release pode corrigir a interpretacao da
  // mesma captura. Nunca mistura listas de referencias coletadas em dias distintos.
  return instante(local) > instante(padrao) ? local : padrao;
}

function lerReferencia(par) {
  var fs = require("fs"), avisos = [];
  function ler(arq, nome) {
    try { return validaTabela(JSON.parse(fs.readFileSync(arq,"utf8").replace(/^\uFEFF/,""))); }
    catch (e) {
      if (e.code !== "ENOENT") avisos.push("A tabela " + nome + " não pôde ser lida; usando outra referência oficial disponível.");
      return null;
    }
  }
  var padrao = ler(par.ARQ_PADRAO,"distribuída"), local = ler(par.ARQ,"local");
  return { tabela: selecionar(padrao,local), avisos: avisos };
}

function resolver(tabela, categoria, tipo, preco, pais) {
  if (!tabela || !Number.isFinite(preco) || preco <= 0 ||
      ["gold_special", "gold_pro"].indexOf(tipo) < 0) return null;
  var ids = [categoria].concat(pais || []);
  for (var i = 0; i < ids.length; i++) {
    var c = tabela.categorias.find(function (v) { return v.id === ids[i]; });
    if (!c) continue;
    var pct = c[tipo];
    var desconto = preco >= 150 && preco <= 700 && c.desconto ? c.desconto[tipo] : 0;
    if (!Number.isFinite(pct) || !Number.isFinite(desconto)) return null;
    // Uma taxa consultada no pai nao prova a taxa de todos os filhos.
    // Heranca numerica exige cobertura explicita para esta categoria.
    var sugerida = i > 0 && !(Array.isArray(c.descendentesConfirmados) && c.descendentesConfirmados.includes(categoria));
    var avisos = [];
    if (i > 0) avisos.push(sugerida ? "Categoria-pai sugere " + (pct - desconto).toLocaleString("pt-BR") +
      "%, sem taxa confirmada para esta subcategoria." : "Comissão da categoria-pai confirmada para esta subcategoria.");
    if (desconto > 0) avisos.push("Inclui desconto de " + desconto.toLocaleString("pt-BR") +
      " pontos percentuais da tabela de R$ 150 a R$ 700 (ajuda 51251); confira o valor cobrado no ML.");
    return { pct: sugerida ? null : pct - desconto, categoria: categoria, categoriaTabela: c.id,
      listingType: tipo, fonte: "tabela-mercadolivre", dataTabela: c.data || tabela.data,
      fonteUrl: tabela.fonte, porCategoriaPai: i > 0, descontoPp: desconto,
      sugestaoPaiPct: sugerida ? pct - desconto : null,
      aviso: avisos.length ? avisos.join(" ") : null };
  }
  return null;
}

function normalizar(s) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .split(/\s+-\s+|\s*>\s*/).map(function (p) { return p.trim(); }).join(" > ");
}

function dataColeta(iso) {
  var data = new Date(iso);
  if (!Number.isFinite(data.getTime())) throw new Error("Data de coleta invalida");
  var partes = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(data);
  function de(tipo) { return partes.find(function (p) { return p.type === tipo; }).value; }
  return de("year") + "-" + de("month") + "-" + de("day");
}

function importar(fonte, reduzida, extras) {
  if (!fonte || fonte.url !== "https://www.mercadolivre.com.br/landing/custos-de-venda/tarifas-de-venda" ||
      !reduzida || reduzida.url !== "https://www.mercadolivre.com.br/ajuda/51251" ||
      !Array.isArray(fonte.categorias) || !Array.isArray(reduzida.categorias)) throw new Error("Copias oficiais invalidas");
  var descontos = new Map();
  reduzida.categorias.forEach(function (c) {
    var chave = normalizar(c.l1 + " > " + c.categoria);
    var valor = { gold_special: c.desconto_classico_pp, gold_pro: c.desconto_premium_pp };
    if (descontos.has(chave) && JSON.stringify(descontos.get(chave)) !== JSON.stringify(valor))
      throw new Error("Descontos conflitantes: " + chave);
    descontos.set(chave, valor);
  });
  function descontoDe(nome) {
    var caminho = normalizar(nome).split(" > ");
    var achados = [];
    descontos.forEach(function (valor, chave) {
      var partes = chave.split(" > ");
      if (partes[0] !== caminho[0] || partes.at(-1) !== caminho.at(-1)) return;
      // A ajuda omite niveis intermediarios (ex.: Exterior). Exige todos
      // os nomes publicados na mesma ordem, inclusive raiz e folha.
      var pos = -1;
      if (partes.every(function (p) { pos = caminho.indexOf(p,pos+1); return pos >= 0; })) achados.push(valor);
    });
    if (!achados.length) return null;
    if (achados.some(function (v) { return JSON.stringify(v) !== JSON.stringify(achados[0]); }))
      throw new Error("Desconto ambiguo: " + nome);
    return achados[0];
  }
  var categorias = fonte.categorias.map(function (c) {
    return { id: c.categoria_id, nome: c.categoria_folha_usada,
      gold_special: c.classico_pct, gold_pro: c.premium_pct,
      desconto: descontoDe(c.categoria_folha_usada), data: dataColeta(fonte.lido_em) };
  });
  var paisConhecidos = {};
  if (extras) {
    var api = "https://vendedores.mercadolivre.com.br/landing/custos-de-venda/tarifas-de-venda/api/get_category_price";
    if (!extras.fontes || !extras.fontes.taxa_exata.includes(api) || !Array.isArray(extras.categorias))
      throw new Error("Taxas extras sem fonte oficial exata");
    extras.categorias.forEach(function (c) {
      if (!Array.isArray(c.caminho) || !c.caminho.length || !c.status_taxa_exata.startsWith("OK:"))
        throw new Error("Categoria extra sem caminho ou taxa exata: " + c.id);
      var descontosExtra = c.faixa_reduzida_51251 || [];
      var desconto = null;
      descontosExtra.forEach(function (d) {
        var confirmada = reduzida.categorias.some(function (r) {
          return r.l1 === c.caminho[0].nome && r.categoria === d.categoria &&
            r.desconto_classico_pp === d.desconto_classico_pp && r.desconto_premium_pp === d.desconto_premium_pp;
        });
        if (!confirmada) throw new Error("Desconto extra sem correspondencia na ajuda oficial: " + c.id);
        var valor = { gold_special: d.desconto_classico_pp, gold_pro: d.desconto_premium_pp };
        if (desconto && JSON.stringify(desconto) !== JSON.stringify(valor)) throw new Error("Descontos extras conflitantes");
        desconto = valor;
      });
      var registro = { id: c.id, nome: c.caminho_texto, gold_special: c.classico_pct,
        gold_pro: c.premium_pct, desconto: desconto, folha: c.folha, data: dataColeta(extras.gerado_em) };
      if (descontosExtra.length) registro.caminhoDesconto = c.caminho[0].nome + " > " + descontosExtra[0].categoria;
      var anterior = categorias.find(function (v) { return v.id === c.id; });
      if (anterior && (anterior.gold_special !== registro.gold_special || anterior.gold_pro !== registro.gold_pro))
        throw new Error("Fontes com taxas conflitantes: " + c.id);
      categorias = categorias.filter(function (v) { return v.id !== c.id; });
      categorias.push(registro);
      paisConhecidos[c.id] = c.caminho.map(function (p) { return p.id; }).filter(function (id) { return id !== c.id; }).reverse();
    });
  }
  return validaTabela({ versao: 1, fonte: fonte.url, data: dataColeta(fonte.lido_em),
    coletadoEm: [fonte.lido_em,reduzida.lido_em,extras && extras.gerado_em].filter(Boolean)
      .sort(function (a,b) { return Date.parse(b)-Date.parse(a); })[0],
    fonteDescontos: reduzida.url, dataDescontos: dataColeta(reduzida.lido_em),
    fonteApi: extras ? api : null,
    somenteFolhas: !categorias.some(function (c) { return c.folha === false; }),
    paisConhecidos: paisConhecidos,
    gruposDescontos: Array.from(new Set(reduzida.categorias.map(function (c) { return c.l1; }))),
    cobertura: (fonte.aviso_cobertura || "Categorias consultadas por ID na pagina oficial.") +
      (extras ? " Mais " + extras.categorias.length + " categorias consultadas pelo ID exato, incluindo categorias-pai (taxa do pai apenas como sugestao)." : ""),
    custoFixo: "A conta mantem o custo por peso/preco de Envios e a comissao percentual. Os valores internos de fixed_cost da landing nao foram confirmados para esta logistica e nao alteram a formula.",
    categorias: categorias.sort(function (a,b) { return a.id.localeCompare(b.id); }) });
}

module.exports = { resolver: resolver, importar: importar, validaTabela: validaTabela,
  dataColeta: dataColeta, selecionar: selecionar, lerReferencia: lerReferencia };
