/* ============================================================
   pre-analise.js — pré-análise de anúncios do Mercado Livre

   Etapa MODULAR e OPCIONAL da esteira: roda por comando manual,
   nenhum outro script chama ela e nenhum script lê a saída dela.
   Para remover a etapa, apague:
       scripts/pre-analise.js
       docs/regras/pre-analise.md
       config/pre-analise.padrao.json  (e o config/pre-analise.json, se já nasceu)
       pre-analise/            (saída)

   O que ela mede (regras por extenso: docs/regras/pre-analise.md):
     demanda      — visitas/dia e avaliações MEDIDAS na API oficial
                    (fila/visitas.json + fila/avaliacoes.json);
                    >= 100 visitas/dia = vende todo dia.
     qualidade    — título, ficha técnica e descrição do anúncio.
     oportunidade — palavras que o comprador digita (trends da
                    categoria + autosuggest + títulos de quem vende)
                    e que o anúncio ainda não usa no título nem nos
                    campos da ficha que viram argumento de busca.

   Uso:
       node scripts/pre-analise.js               # busca atual (fila/meli.json)
       node scripts/pre-analise.js MLB123 MLB456 # anúncios avulsos
       node scripts/pre-analise.js --mercado 10  # MODO RÁPIDO: top N líderes do
                                                 # mercado-joompulse.json viram os
                                                 # alvos; ficha/descrição ficam
                                                 # pendentes até a coleta via Chrome

   Saída: pre-analise/ultimo.json + pre-analise/relatorio.html
   ============================================================ */

var fs = require("fs");
var path = require("path");
var meli = require("../nucleo/ml-publico");
var Demanda = require("../nucleo/demanda.js");
var Visitas = require("./visitas.js");
var contextoDemanda = {};

var RAIZ = path.join(__dirname, "..");
var SAIDA_DIR = path.join(RAIZ, "dados", "pre-analise");

function lerJson(p) {
  try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }
  catch (e) { return null; }
}

/* Os limiares: o padrão do pacote (config/pre-analise.padrao.json) e, por
   cima, o arquivo de quem opera (config/pre-analise.json), que nasce do padrão
   na primeira vez e que nenhuma atualização sobrescreve. Quem monta o caminho
   e junta os dois é o nucleo/config.js. */
var LIMIARES = require("../nucleo/config.js").par("pre-analise");
LIMIARES.garantir(function (l) { console.log(l); }, "[pre-analise]",
  "no arquivo — são os limiares e os pesos do Pulse Index");
var CFG = LIMIARES.ler();
if (!Object.keys(CFG).length) {
  console.error("config/pre-analise.padrao.json não encontrado — a etapa precisa dele (docs/regras/pre-analise.md).");
  process.exit(1);
}

/* ---------------- texto ---------------- */

var STOP = {};
("de da do das dos e o a os as um uma uns umas para pra com sem em no na nos nas " +
 "por que ao aos ou seu sua cada ate até mais tipo").split(" ").forEach(function (w) { STOP[w] = true; });

function normalizar(s) {
  return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function tokens(s) {
  return normalizar(s).split(/[^a-z0-9]+/).filter(function (t) {
    if (!t || STOP[t]) return false;
    if (t.length < 2 && !/\d/.test(t)) return false;
    return true;
  });
}

/* "eixos" cobre "eixo", "escareadores" cobre "escareador" — plural ingênuo
   (-s e -es) basta aqui */
function temToken(conjunto, t) {
  if (conjunto[t]) return true;
  if (conjunto[t + "s"] || conjunto[t + "es"]) return true;
  if (t.slice(-1) === "s" && conjunto[t.slice(0, -1)]) return true;
  if (t.slice(-2) === "es" && conjunto[t.slice(0, -2)]) return true;
  return false;
}

function contemPalavra(textoNorm, palavraNorm) {
  if (palavraNorm.indexOf(" ") >= 0) return textoNorm.indexOf(palavraNorm) >= 0;
  var re = new RegExp("(^|[^a-z0-9])" + palavraNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^a-z0-9])");
  return re.test(textoNorm);
}

/* A ficha pode vir da API oficial (id "BRAND") ou da coleta via Chrome
   (nome "Marca") — o resto do script trata as duas do mesmo jeito. */
var ALIAS_CAMPO = {
  BRAND: ["marca"], MODEL: ["modelo", "modelo detalhado"], MANUFACTURER: ["fabricante"],
  LINE: ["linha"], GTIN: ["gtin", "ean", "codigo universal de produto"], MPN: ["mpn", "numero de peca do fabricante"]
};

function fichaNormalizada(item) {
  return (item.attributes || []).map(function (a) {
    var valor = a.value_name || ((a.values || []).map(function (v) { return v && v.name; }).filter(Boolean).join(", ") || null);
    return { id: a.id || null, nome: normalizar(a.name || ""), valor: valor };
  });
}

function valorDaFicha(ficha, idCampo) {
  var aliases = (ALIAS_CAMPO[idCampo] || []).map(normalizar);
  var hit = ficha.filter(function (a) {
    if (!a.valor) return false;
    if (a.id === idCampo) return true;
    return aliases.indexOf(a.nome) >= 0;
  })[0];
  return hit ? hit.valor : null;
}

function ehCampoDeBusca(a) {
  if (a.id && (CFG.ficha.camposQueViramBusca || []).indexOf(a.id) >= 0) return true;
  return (CFG.ficha.nomesQueViramBusca || []).map(normalizar).indexOf(a.nome) >= 0;
}

/* ---------------- API ---------------- */

var falhasPublicas = [];
async function getJson(caminho) {
  var dado = await consultarJson(caminho);
  if (dado._erro) {
    falhasPublicas.push({ rota: caminho, motivo: dado._erro });
    console.warn("Consulta pública indisponível: " + caminho + " (" + dado._erro + "). Confira o resultado pendente no relatório; coleta alternativa em docs/regras/pre-analise.md §6.");
  }
  return dado;
}
async function consultarJson(caminho) {
  var res;
  try { res = await meli.chamar(caminho); } catch(e) { return {_erro:/timeout|abort/i.test(e.name + " " + e.message) ? "timeout" : "erro_rede"}; }
  if (!res.ok) return { _erro: res.status };
  try { return await res.json(); } catch (e) { return { _erro: "json" }; }
}

/* autosuggest é endpoint público do site, sem auth — melhor esforço */
async function autosuggest(q) {
  try {
    var u = "https://http2.mlstatic.com/resources/sites/MLB/autosuggest?showFilters=false&limit=" +
      (CFG.vocabulario.maxSugestoesPorSeed || 10) + "&api_version=2&q=" + encodeURIComponent(q);
    var res = await fetch(u, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return [];
    var j = await res.json();
    return (j.suggested_queries || []).map(function (s) { return s.q; }).filter(Boolean);
  } catch (e) { return []; }
}

/* ---------------- demanda ---------------- */

/* a API só lista dias COM visita (mapa esparso). O período com dados vai
   do primeiro dia com visita até o fim da janela medida — zeros no meio e
   no fim contam, zeros ANTES da primeira visita não (o anúncio ainda não
   tinha vida para medir). Regra de 21/07/2026: visitas/dia é sobre esse
   período, igual ao corte do gráfico do painel. */
function mediaPeriodoComDados(porDia, fimJanelaIso) {
  var comVisita = Object.keys(porDia || {}).filter(function (dia) { return porDia[dia] > 0; }).sort();
  if (!comVisita.length) return null;
  var primeiro = comVisita[0];
  var ultimo = comVisita[comVisita.length - 1];
  var fim = fimJanelaIso && fimJanelaIso > ultimo ? fimJanelaIso : ultimo;
  var total = 0;
  Object.keys(porDia).forEach(function (dia) { if (dia >= primeiro && dia <= fim) total += porDia[dia]; });
  var dias = Math.round((Date.parse(fim + "T00:00:00Z") - Date.parse(primeiro + "T00:00:00Z")) / 86400000) + 1;
  return { media: Math.round((total / dias) * 10) / 10, dias: dias, total: total };
}

/* soma a série diária do alvo + irmãos e converte em visitas/dia do
   período com dados. Sem série diária devolve false — fica o fallback
   da janela cheia de 30 dias. */
function derivarVisitasDia(d, id, irmaosIds, visitas) {
  var vi = visitas && visitas.itens ? visitas.itens : {};
  var fim = visitas && visitas.geradoEm ? String(visitas.geradoEm).slice(0, 10) : null;
  var porDia = {}, tem = false;
  [id].concat(irmaosIds || []).forEach(function (xid) {
    var e = vi[xid];
    if (!e || !e.porDia) return;
    Object.keys(e.porDia).forEach(function (dia) {
      tem = true;
      porDia[dia] = (porDia[dia] || 0) + (e.porDia[dia] || 0);
    });
    if (e.ate && (!fim || String(e.ate).slice(0, 10) > fim)) fim = String(e.ate).slice(0, 10);
  });
  if (!tem) return false;
  var per = mediaPeriodoComDados(porDia, fim);
  if (!per) return false;
  d.visitasDiaProduto = per.media;
  d.diasComDados = per.dias;
  return true;
}

function medirDemanda(id, irmaosIds, visitas, avaliacoes) {
  var lim = CFG.demanda;
  var idsMedicao = [id].concat(irmaosIds || []).filter(function(x,i,a) { return a.indexOf(x) === i; });
  var vEstado = Demanda.agregar(idsMedicao.map(function(x) { return Demanda.doEnvelope(visitas,x,"visitas30d",contextoDemanda); }));
  var aEstado = Demanda.doEnvelope(avaliacoes,id,"total",contextoDemanda);
  var viValidos = {};
  idsMedicao.forEach(function(x) { if (Demanda.doEnvelope(visitas,x,"visitas30d",contextoDemanda).valor !== null) viValidos[x] = visitas.itens[x]; });
  visitas = Object.assign({},visitas,{itens:viValidos});
  if (aEstado.valor === null) avaliacoes = {itens:{}};
  var d = { visitas30dAnuncio: null, visitas30dProduto: null, visitasDiaProduto: null,
            diasComDados: null, anunciosMedidos: 0, avaliacoesMes: null, nota: null,
            totalAvaliacoes: null, vendeTodoDia: false, score: null };

  var vi = visitas && visitas.itens ? visitas.itens : {};
  if (vi[id]) { d.visitas30dAnuncio = vi[id].visitas30d || 0; d.visitas30dProduto = d.visitas30dAnuncio; d.anunciosMedidos = 1; }
  (irmaosIds || []).forEach(function (rid) {
    if (vi[rid]) { d.visitas30dProduto = (d.visitas30dProduto || 0) + (vi[rid].visitas30d || 0); d.anunciosMedidos++; }
  });
  if (!derivarVisitasDia(d, id, irmaosIds, visitas) && d.visitas30dProduto != null) {
    d.visitasDiaProduto = Math.round((d.visitas30dProduto / 30) * 10) / 10;
  }
  if (d.visitasDiaProduto != null) {
    d.vendeTodoDia = d.visitasDiaProduto >= lim.visitasDiaVendeTodoDia;
  }

  var av = avaliacoes && avaliacoes.itens ? avaliacoes.itens[id] : null;
  if (av) {
    d.nota = av.media != null ? av.media : null;
    d.totalAvaliacoes = av.total != null ? av.total : null;
    var meses = Object.keys(av.porMes || {}).sort().reverse().slice(0, 3);
    var serieAval = aEstado.componentes && aEstado.componentes.serie;
    if (meses.length && (!serieAval || serieAval.estado === "medida")) {
      var soma = 0;
      meses.forEach(function (m) { soma += av.porMes[m]; });
      d.avaliacoesMes = Math.round((soma / meses.length) * 10) / 10;
    }
  }

  d.visitasEstado = vEstado; d.avaliacoesEstado = aEstado;
  d.aprovacao = Demanda.decidirCorte(vEstado,lim.visitasDiaVendeTodoDia * 30).aprovacao;
  d.vendeTodoDia = d.aprovacao === "comprovada";
  d.avaliacoesFonte = aEstado.fonte;
  if (d.visitasDiaProduto == null && d.avaliacoesMes == null) return d; /* sem medição = sem nota */

  var pts = 0;
  if (d.visitasDiaProduto != null) pts += Math.min(60, 60 * d.visitasDiaProduto / lim.visitasDiaVendeTodoDia);
  if (d.avaliacoesMes != null) pts += Math.min(25, 25 * d.avaliacoesMes / lim.avaliacoesMesAtivo);
  if (d.nota != null) pts += d.nota >= lim.notaBoa ? 15 : (d.nota >= lim.notaMinima ? 8 : 0);
  d.score = vEstado.estado === "medida" ? Math.round(pts) : null;
  return d;
}

/* ---------------- qualidade ---------------- */

function check(grupo, rotulo, ok, pontos, max, detalhe) {
  return { grupo: grupo, rotulo: rotulo, ok: ok, pontos: Math.round(pontos * 10) / 10, max: max, detalhe: detalhe || "" };
}

function medirQualidade(item, descricao, atributosCategoria) {
  var t = CFG.titulo, f = CFG.ficha, dsc = CFG.descricao;
  var titulo = item.title || "";
  var tituloNorm = normalizar(titulo);
  var checks = [];

  /* --- título --- */
  var len = titulo.length;
  checks.push(check("Título", "Cabe no limite de " + t.maxChars + " caracteres",
    len > 0 && len <= t.maxChars, (len > 0 && len <= t.maxChars) ? 15 : 0, 15, len + " caracteres"));
  checks.push(check("Título", "Aproveita o espaço (≥ " + t.bomAproveitamento + " caracteres)",
    len >= t.bomAproveitamento && len <= t.maxChars, (len >= t.bomAproveitamento && len <= t.maxChars) ? 5 : 0, 5, len + " caracteres"));

  var promos = (t.palavrasProibidas || []).map(normalizar).filter(function (p) { return contemPalavra(tituloNorm, p); });
  checks.push(check("Título", "Sem palavra promocional",
    promos.length === 0, Math.max(0, 10 - 5 * promos.length), 10,
    promos.length ? "achou: " + promos.join(", ") : ""));

  var tks = tokens(titulo), vistos = {}, repetidos = [];
  tks.forEach(function (tk) { if (vistos[tk]) repetidos.push(tk); vistos[tk] = true; });
  checks.push(check("Título", "Sem palavra repetida",
    repetidos.length === 0, repetidos.length === 0 ? 5 : 0, 5,
    repetidos.length ? "repete: " + repetidos.join(", ") : ""));

  var ficha = fichaNormalizada(item);
  var marca = valorDaFicha(ficha, "BRAND"), modelo = valorDaFicha(ficha, "MODEL");
  var marcaOuModeloNoTitulo = !!((marca && contemPalavra(tituloNorm, normalizar(marca))) ||
                                 (modelo && contemPalavra(tituloNorm, normalizar(modelo))));
  checks.push(check("Título", "Marca ou modelo aparece no título",
    marcaOuModeloNoTitulo, marcaOuModeloNoTitulo ? 5 : 0, 5,
    "marca: " + (marca || "—") + " · modelo: " + (modelo || "—")));

  /* --- ficha técnica --- */
  var aceitos = (atributosCategoria || []).filter(function (a) {
    var tags = a.tags || {};
    return !tags.hidden && !tags.read_only && !tags.fixed && !tags.others;
  });
  function preenchido(catAttr) {
    var nomeCat = normalizar(catAttr.name || "");
    return ficha.some(function (a) {
      return a.valor && (a.id === catAttr.id || (nomeCat && a.nome === nomeCat));
    });
  }
  var preenchidosDosAceitos = aceitos.filter(preenchido).length;
  var completude = aceitos.length ? preenchidosDosAceitos / aceitos.length : null;
  var ptsComp = completude == null ? 10 : 20 * Math.min(1, completude / f.completudeBoa);
  checks.push(check("Ficha técnica", "Completude ≥ " + Math.round(f.completudeBoa * 100) + "% dos campos da categoria",
    completude != null && completude >= f.completudeBoa, ptsComp, 20,
    completude == null ? "categoria sem lista de campos" :
      preenchidosDosAceitos + "/" + aceitos.length + " campos (" + Math.round(completude * 100) + "%)"));

  var chaves = f.camposQueViramBusca || [];
  var faltamChave = chaves.filter(function (idA) { return valorDaFicha(ficha, idA) == null; });
  var ptsChave = chaves.length ? 15 * (chaves.length - faltamChave.length) / chaves.length : 0;
  checks.push(check("Ficha técnica", "Campos que viram busca preenchidos (" + chaves.join(", ") + ")",
    faltamChave.length === 0, ptsChave, 15,
    faltamChave.length ? "faltam: " + faltamChave.join(", ") : "todos preenchidos"));

  /* --- descrição (texto pode ser captura parcial; chars é o tamanho real) --- */
  var texto = (descricao && descricao.plain_text) ? descricao.plain_text : "";
  var charsReais = (descricao && descricao.chars != null) ? descricao.chars : texto.length;
  checks.push(check("Descrição", "Existe descrição", charsReais > 0, charsReais > 0 ? 10 : 0, 10,
    charsReais ? charsReais + " caracteres" : ""));
  checks.push(check("Descrição", "Tamanho ≥ " + dsc.minChars + " caracteres",
    charsReais >= dsc.minChars, Math.min(10, 10 * charsReais / dsc.minChars), 10, ""));

  var textoNorm = normalizar(texto);
  var valoresCitados = 0;
  ficha.forEach(function (a) {
    if (a.valor && String(a.valor).length >= 3 && contemPalavra(textoNorm, normalizar(a.valor))) valoresCitados++;
  });
  checks.push(check("Descrição", "Cita valores da ficha (≥ 3)",
    valoresCitados >= 3, valoresCitados >= 3 ? 5 : 0, 5, valoresCitados + " citados"));

  var score = 0;
  checks.forEach(function (c) { score += c.pontos; });
  return { score: Math.round(score), checks: checks, marca: marca, modelo: modelo, completude: completude };
}

/* ---------------- oportunidade ---------------- */

function montarVocabulario(seedSet, alvoSet, trends, sugestoes, titulosConcorrentes, produtosMercado) {
  var v = CFG.vocabulario;
  var voc = {};
  function add(termo, peso, fonte) {
    var norm = normalizar(termo).replace(/\s+/g, " ").trim();
    var tks = tokens(norm);
    if (!tks.length) return;
    if (!voc[norm]) voc[norm] = { termo: norm, peso: 0, fontes: {}, toks: tks };
    voc[norm].peso += peso;
    voc[norm].fontes[fonte] = true;
  }
  /* 1 palavra em comum deixa passar trend de outro produto ("kit retifica
     gol g4" é retífica de MOTOR) — termo composto exige 2+ em comum */
  function relevante(termo) {
    var tks = tokens(termo);
    var comuns = tks.filter(function (t) { return temToken(seedSet, t); }).length;
    return tks.length <= 1 ? comuns >= 1 : comuns >= 2;
  }

  (trends || []).slice(0, v.maxTrends).forEach(function (k, i) {
    if (relevante(k)) add(k, v.pesoTrends * (1 - i / v.maxTrends), "trends");
  });
  (sugestoes || []).forEach(function (s) {
    var lista = s.itens || [];
    lista.forEach(function (q, i) {
      if (relevante(q)) add(q, v.pesoSugestao * (1 - i / Math.max(1, lista.length)), "autosuggest");
    });
  });
  (titulosConcorrentes || []).forEach(function (c) {
    var peso = 0.4 + Math.log10(1 + (c.vendasMes || 0));
    tokens(c.titulo).forEach(function (t) {
      /* caco de código de modelo ("kr", "ch", "105" solto) não é palavra de busca */
      if (/^\d+$/.test(t) || t.length < 3) return;
      add(t, peso, "concorrentes");
    });
  });
  /* mercado JoomPulse (pre-analise/mercado-joompulse.json): vocabulário de quem
     vende, ponderado pelas vendas ESTIMADAS. A palavra "chicote" também traz
     chicote de moto/pesca/ônibus, e "chicote"+"micro" ainda deixa passar
     micro-motor de manicure — só entra produto com 3+ palavras em comum
     com o alvo (mesmo tipo de produto). */
  (produtosMercado || []).forEach(function (p) {
    var tks = tokens(p.nome);
    var comuns = tks.filter(function (t) { return temToken(alvoSet, t); }).length;
    if (comuns < 3) return;
    var peso = 0.3 + Math.log10(1 + (p.vendasMes || 0));
    tks.forEach(function (t) {
      if (/^\d+$/.test(t) || t.length < 3) return;
      add(t, peso, "mercado");
    });
  });
  return Object.keys(voc).map(function (k) { return voc[k]; });
}

function medirOportunidade(item, vocabulario) {
  var buscavel = {};
  tokens(item.title || "").forEach(function (t) { buscavel[t] = true; });
  fichaNormalizada(item).forEach(function (a) {
    if (a.valor && ehCampoDeBusca(a)) {
      tokens(a.valor).forEach(function (t) { buscavel[t] = true; });
    }
  });

  var massaTotal = 0, massaCoberta = 0, faltantes = [];
  vocabulario.forEach(function (termo) {
    massaTotal += termo.peso;
    var coberto = termo.toks.every(function (t) { return temToken(buscavel, t); });
    if (coberto) massaCoberta += termo.peso;
    else faltantes.push(termo);
  });
  faltantes.sort(function (a, b) { return b.peso - a.peso; });

  var score = massaTotal > 0 ? Math.round(100 * (1 - massaCoberta / massaTotal)) : null;
  return {
    score: score,
    termosNoVocabulario: vocabulario.length,
    faltantes: faltantes.slice(0, CFG.vocabulario.topFaltantesNoRelatorio).map(function (t) {
      return { termo: t.termo, peso: Math.round(t.peso * 100) / 100, fontes: Object.keys(t.fontes) };
    })
  };
}

/* Estimativa da Joom Pulse aterrada na medida do ML: conversão implícita =
   vendas estimadas ÷ visitas medidas nos mesmos 30 dias. Visita dá para medir
   em QUALQUER anúncio — é a régua que faz a estimativa fazer sentido. */
function classificarEstimativa(vendasMes, visitas30d) {
  var e = CFG.estimativas || {};
  if (vendasMes == null || visitas30d == null) return null;
  if (visitas30d === 0) {
    return { conversaoPct: null, veredito: "sem visita medida — estimativa não se sustenta" };
  }
  var pct = Math.round(1000 * vendasMes / visitas30d) / 10;
  var v;
  if (pct > (e.conversaoMaxPct || 15)) v = "estimativa provavelmente inflada";
  else if (pct < (e.conversaoMinPct || 0.5)) v = "estimativa baixa ou tráfego fraco";
  else v = "consistente com as visitas";
  return { conversaoPct: pct, veredito: v };
}

function mediana(nums) {
  var v = nums.slice().sort(function (a, b) { return a - b; });
  if (!v.length) return null;
  var m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
}

/* ---------------- potencial ---------------- */

function potencialDe(scores) {
  if (scores.demanda == null) return null; /* oportunidade não comprova demanda */
  var pesos = CFG.pesosPotencial, soma = 0, base = 0;
  Object.keys(pesos).forEach(function (eixo) {
    if (scores[eixo] != null && pesos[eixo] > 0) { soma += scores[eixo] * pesos[eixo]; base += pesos[eixo]; }
  });
  if (!base) return null;
  return Math.round(soma / base);
}

/* A mescla nosso × deles é MULTIPLICAÇÃO COM LIMITE, nunca média: média
   esconde o desacordo (que é o sinal); modulador limitado preserva.
   potencialAjustado = potencial × fatorCategoria (±15% máx) × fatorConfiança */
function fatorCategoria(cat) {
  if (!cat) return { fator: 1, votos: [] };
  var max = (CFG.potencialAjustado || {}).fatorCategoriaMax || 0.15;
  var votos = [];
  if (cat.monopolizacaoNivel === "low") votos.push(["monopolização baixa (fácil entrar)", 1]);
  else if (cat.monopolizacaoNivel === "high") votos.push(["monopolização alta", -1]);
  if (cat.saturacao === "low") votos.push(["pouca saturação de vendedores", 1]);
  else if (cat.saturacao === "high") votos.push(["saturação alta de vendedores", -1]);
  if (cat.tendencia12m != null) {
    if (cat.tendencia12m > 0.05) votos.push(["categoria crescendo (12m)", 1]);
    else if (cat.tendencia12m < -0.05) votos.push(["categoria encolhendo (12m)", -1]);
  }
  if (cat.receitaPorVendedorMes != null) {
    if (cat.receitaPorVendedorMes < 500) votos.push(["receita por vendedor muito baixa", -1]);
    else if (cat.receitaPorVendedorMes > 5000) votos.push(["receita por vendedor alta", 1]);
  }
  var soma = votos.reduce(function (s, v) { return s + v[1]; }, 0);
  return { fator: Math.round((1 + (soma / 4) * max) * 100) / 100, votos: votos };
}

function fatorConfianca(estimativa) {
  var conf = (CFG.potencialAjustado || {}).confiancaPorVeredito || {};
  function f(chave, padrao) { return conf[chave] != null ? conf[chave] : padrao; }
  if (!estimativa) return { fator: f("semDado", 1), motivo: "sem estimativa para conferir" };
  var v = estimativa.veredito || "";
  if (v.indexOf("inflada") >= 0) return { fator: f("inflada", 0.9), motivo: v };
  if (v.indexOf("não se sustenta") >= 0) return { fator: f("naoSustenta", 0.8), motivo: v };
  if (v.indexOf("fraco") >= 0) return { fator: f("trafegoFraco", 0.95), motivo: v };
  return { fator: f("consistente", 1), motivo: v };
}

function vereditoDe(potencial) {
  if (potencial == null) return "sem dados";
  if (potencial >= CFG.veredito.forte) return "forte";
  if (potencial >= CFG.veredito.valeOlhar) return "vale olhar";
  return "fraco";
}

/* ---------------- pulse index (os anéis da Etapa 1) ----------------
   O desenho das 3 etapas pede cada métrica com nota 0-100 num anel
   circular. Desde 21/07/2026 o Pulse Index É a média ponderada dos
   anéis medidos — pesos em CFG.pulse.pesos, na ordem de importância
   definida pelo time: visitas > avaliações > vendedores > dominância >
   sazonalidade > palavras-chave. Anel sem medição sai da conta (os
   pesos renormalizam; sem dado não é nota baixa). Sem nenhum anel
   medido, vale o potencial ajustado — o card nunca fica sem número.
   Limiares: CFG.pulse. */

function medirPulse(demanda, oportunidade, categoria, mercadoDetalhe, indice) {
  var P = CFG.pulse || {};
  function clamp(n) { return Math.max(0, Math.min(100, Math.round(n))); }

  /* "anúncio com vida": a régua satura em P.visitasDiaNota100 (10/dia) —
     visitas aqui são contraprova das avaliações, não medida de escala */
  var visitas = null, visitasDet = "sem medição de visitas";
  if (demanda && demanda.visitasDiaProduto != null && (!demanda.visitasEstado || demanda.visitasEstado.estado === "medida")) {
    visitas = clamp(100 * demanda.visitasDiaProduto / (P.visitasDiaNota100 || 10));
    visitasDet = demanda.visitasDiaProduto + " visitas/dia" +
      (demanda.diasComDados ? " nos " + demanda.diasComDados + " dias com dado" : "") +
      " · API do MeLi";
  }

  var avaliacoes = null, avalDet = "sem avaliações medidas";
  if (demanda && (demanda.avaliacoesMes != null || demanda.nota != null)) {
    var pts = 0;
    if (demanda.avaliacoesMes != null) pts += Math.min(70, 70 * demanda.avaliacoesMes / (P.avaliacoesMesNota70 || 10));
    if (demanda.nota != null) {
      pts += demanda.nota >= CFG.demanda.notaBoa ? 30 : (demanda.nota >= CFG.demanda.notaMinima ? 18 : 5);
    } else if (pts > 0) {
      pts += 15; /* velocidade sem média conhecida: nem premia nem pune */
    }
    avaliacoes = clamp(pts);
    avalDet = [demanda.avaliacoesMes != null ? demanda.avaliacoesMes + " avaliações/mês" : null,
               demanda.nota != null ? "★ " + demanda.nota : null].filter(Boolean).join(" · ");
  }

  var vendedores = null, vendDet = "sem dados da categoria";
  if (categoria && categoria.saturacao) {
    var baseV = { low: 85, medium: 55, high: 25 }[categoria.saturacao];
    if (baseV == null) baseV = 55;
    if (categoria.receitaPorVendedorMes != null) {
      if (categoria.receitaPorVendedorMes > 5000) baseV += 10;
      else if (categoria.receitaPorVendedorMes < 500) baseV -= 15;
    }
    vendedores = clamp(baseV);
    vendDet = (categoria.vendedores != null ? categoria.vendedores.toLocaleString("pt-BR") + " vendedores · " : "") +
      "saturação " + categoria.saturacao +
      (categoria.receitaPorVendedorMes != null ? " · ~R$ " + Math.round(categoria.receitaPorVendedorMes) + "/mês por vendedor" : "");
  }

  var sazonal = null, sazDet = "sem dados da categoria";
  if (categoria) {
    var serie = (categoria.serieMensal || []).map(function (m) { return m.pedidos; })
      .filter(function (n) { return n != null; });
    if (serie.length >= 6) {
      var media = serie.reduce(function (s, n) { return s + n; }, 0) / serie.length;
      var desvio = Math.sqrt(serie.reduce(function (s, n) { return s + (n - media) * (n - media); }, 0) / serie.length);
      var cv = media > 0 ? desvio / media : 1;
      sazonal = cv <= 0.15 ? 95 : cv <= 0.3 ? 80 : cv <= 0.5 ? 60 : 40;
      sazDet = "variação mês a mês de " + Math.round(100 * cv) + "% nos pedidos da categoria";
    } else if (categoria.sazonalidade) {
      sazonal = categoria.sazonalidade === "non_seasonal" ? 85 : 50;
      sazDet = categoria.sazonalidade === "non_seasonal" ? "categoria não sazonal"
        : "categoria sazonal (" + categoria.sazonalidade + ")";
    }
    if (sazonal != null && (categoria.mesesAlta || []).length) {
      sazDet += " · meses de alta: " + categoria.mesesAlta.join(", ");
    }
  }

  var competicao = null, compDet = "sem dados da categoria";
  if (categoria && categoria.monopolizacao != null) {
    var c = 100 - 100 * categoria.monopolizacao;
    if (categoria.saturacao === "high") c -= 15;
    else if (categoria.saturacao === "low") c += 5;
    if (categoria.tendencia12m != null) {
      if (categoria.tendencia12m > 0.05) c += 8;
      else if (categoria.tendencia12m < -0.05) c -= 8;
    }
    if (mercadoDetalhe && mercadoDetalhe.vendedoresBuyBox != null && mercadoDetalhe.vendedoresBuyBox > 3) c -= 8;
    competicao = clamp(c);
    compDet = "top vendedor com " + Math.round(100 * categoria.monopolizacao) + "% das vendas" +
      (mercadoDetalhe && mercadoDetalhe.vendedoresBuyBox > 1 ? " · " + mercadoDetalhe.vendedoresBuyBox + " vendedores no buy box" : "");
  }

  var palavras = oportunidade && oportunidade.score != null ? clamp(oportunidade.score) : null;
  var palDet = oportunidade && oportunidade.faltantes
    ? oportunidade.faltantes.length + " termos do vocabulário do comprador faltam no anúncio"
    : "sem análise de vocabulário";

  /* ordem de exibição = ordem de importância dos pesos */
  var metricas = [
    { chave: "visitas", rotulo: "Visitas", fonte: "API do Mercado Livre", nota: visitas, detalhe: visitasDet },
    { chave: "avaliacoes", rotulo: "Avaliações", fonte: "medido + Joom Pulse", nota: avaliacoes, detalhe: avalDet },
    { chave: "vendedores", rotulo: "Vendedores", fonte: "Joom Pulse", nota: vendedores, detalhe: vendDet },
    { chave: "competicao", rotulo: "Dominância", fonte: "Joom Pulse", nota: competicao, detalhe: compDet },
    { chave: "sazonalidade", rotulo: "Sazonalidade", fonte: "Joom Pulse", nota: sazonal, detalhe: sazDet },
    { chave: "palavras", rotulo: "Palavras-chave", fonte: "Joom Pulse + IA", nota: palavras, detalhe: palDet }
  ];

  var pesos = P.pesos || {};
  var somaPeso = 0, somaNota = 0;
  metricas.forEach(function (m) {
    var w = Number(pesos[m.chave]) || 0;
    if (m.nota != null && w > 0) { somaPeso += w; somaNota += w * m.nota; }
  });
  var indiceAneis = somaPeso > 0 ? Math.round(somaNota / somaPeso) : null;

  return {
    indice: demanda && demanda.visitasEstado && demanda.visitasEstado.estado === "medida" ? (indiceAneis != null ? indiceAneis : indice) : null,
    indiceParcial: indiceAneis != null ? indiceAneis : indice,
    estadoDemanda: demanda && demanda.visitasEstado ? demanda.visitasEstado.estado : "ausente",
    aprovacao: demanda && demanda.aprovacao || "pendente",
    /* quanto do peso total foi medido de verdade — 1 = todos os anéis */
    pesoMedido: Math.round(somaPeso * 100) / 100,
    metricas: metricas
  };
}

/* ---------------- relatório ---------------- */

function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function barra(rotulo, valor, cor) {
  if (valor == null) return "<div class='eixo'><span>" + rotulo + "</span><em>sem medição</em></div>";
  return "<div class='eixo'><span>" + rotulo + "</span>" +
    "<div class='trilho'><div class='fill' style='width:" + valor + "%;background:" + cor + "'></div></div>" +
    "<strong>" + valor + "</strong></div>";
}

/* anel de progresso 0-100 em SVG puro — a barra circular do desenho das
   3 etapas. Cor segue as faixas do veredito (forte/vale olhar/fraco). */
function corDaNota(v) {
  if (v == null) return "#4a5054";
  if (v >= CFG.veredito.forte) return "#4cc38a";
  if (v >= CFG.veredito.valeOlhar) return "#e2b93b";
  return "#e08f8f";
}

function anel(rotulo, valor, sub, grande) {
  var r = grande ? 44 : 26, box = 2 * r + 14, meio = box / 2;
  var c = Math.round(2 * Math.PI * r * 10) / 10;
  var cheio = valor == null ? 0 : Math.round(c * valor / 100 * 10) / 10;
  return "<div class='anel" + (grande ? " anel-grande" : "") + "'" +
    (sub ? " title='" + esc(sub) + "'" : "") + ">" +
    "<svg viewBox='0 0 " + box + " " + box + "'>" +
    "<circle cx='" + meio + "' cy='" + meio + "' r='" + r + "' class='anel-trilho'/>" +
    "<circle cx='" + meio + "' cy='" + meio + "' r='" + r + "' class='anel-fill' stroke='" + corDaNota(valor) +
    "' stroke-dasharray='" + cheio + " " + c + "' transform='rotate(-90 " + meio + " " + meio + ")'/>" +
    "<text x='" + meio + "' y='" + (meio + 1) + "' class='anel-num'>" + (valor == null ? "—" : valor) + "</text>" +
    "</svg><span class='anel-rotulo'>" + esc(rotulo) + "</span></div>";
}

function gerarHtml(saida) {
  var cards = saida.anuncios.map(function (a) {
    if (a.erro) {
      return "<article class='card erro'><h2>" + esc(a.id) + "</h2><p>O Mercado Livre não informou os detalhes deste anúncio. A análise está pendente.</p></article>";
    }
    var selos = "";
    if (a.demanda.vendeTodoDia) selos += "<span class='selo bom'>vende todo dia</span>";
    if (a.demanda.score == null) selos += "<span class='selo neutro'>demanda sem medição</span>";
    if (a.demanda.estimativa && a.demanda.estimativa.veredito &&
        a.demanda.estimativa.veredito.indexOf("inflada") >= 0) selos += "<span class='selo ruim'>estimativa suspeita</span>";
    if (a.qualidade.pendente) selos += "<span class='selo neutro'>ficha/descrição: coleta pendente</span>";
    selos += "<span class='selo " + (a.veredito === "forte" ? "bom" : a.veredito === "vale olhar" ? "neutro" : "ruim") + "'>" + esc(a.veredito) + "</span>";

    var grupos = {};
    a.qualidade.checks.forEach(function (c) { (grupos[c.grupo] = grupos[c.grupo] || []).push(c); });
    var checklist = Object.keys(grupos).map(function (g) {
      return "<h4>" + esc(g) + "</h4><ul>" + grupos[g].map(function (c) {
        return "<li class='" + (c.ok ? "ok" : "falha") + "'>" + (c.ok ? "✓" : "✗") + " " + esc(c.rotulo) +
          (c.detalhe ? " <em>· " + esc(c.detalhe) + "</em>" : "") + "</li>";
      }).join("") + "</ul>";
    }).join("");
    if (a.qualidade.pendente) {
      checklist += "<p class='legenda'>Os detalhes deste anúncio ainda não estão completos; a nota de qualidade fica pendente. O checklist acima cobre só o título.</p>";
    }

    var chips = a.oportunidade.faltantes.map(function (f) {
      var letras = f.fontes.map(function (x) { return x[0].toUpperCase(); }).join("");
      return "<span class='chip' title='fontes: " + esc(f.fontes.join(", ")) + " · peso " + f.peso + "'>" +
        esc(f.termo) + " <b>" + letras + "</b></span>";
    }).join("");

    var md = a.mercadoDetalhe, linhaMercado = "";
    if (md) {
      var rx = saida.raioXLideres || {};
      var pedacos = [];
      if (md.fotos != null) pedacos.push(md.fotos + " fotos" +
        (rx.medianaFotos != null ? " (mediana dos líderes: " + rx.medianaFotos + ")" : ""));
      pedacos.push((md.freteGratis ? "frete grátis" : "SEM frete grátis") +
        (rx.pctFreteGratis != null ? " — " + rx.pctFreteGratis + "% dos líderes têm" : ""));
      if (md.full != null) pedacos.push(md.full ? "Full" : "sem Full");
      if (md.diasNoAr != null) pedacos.push(Math.round(md.diasNoAr / 30) + " meses no ar");
      if (md.precoMin != null && md.precoMax != null && md.precoMin !== md.precoMax) {
        pedacos.push("já custou R$ " + md.precoMin + " a R$ " + md.precoMax);
      }
      if (md.vendedoresBuyBox != null && md.vendedoresBuyBox > 1) pedacos.push(md.vendedoresBuyBox + " vendedores no buy box");
      linhaMercado = "<p class='demanda-linha'>mercado: " + esc(pedacos.join(" · ")) + "</p>";
    }

    var dl = a.demanda;
    var linhaDemanda = dl.visitas30dProduto != null
      ? dl.visitas30dProduto + " visitas/30d no produto (" + dl.visitasDiaProduto + "/dia · " + dl.anunciosMedidos + " anúncio" + (dl.anunciosMedidos > 1 ? "s" : "") + ")"
      : "sem medição de visitas";
    if (dl.avaliacoesMes != null) linhaDemanda += " · " + dl.avaliacoesMes + " avaliações/mês" +
      (dl.avaliacoesFonte ? " (" + dl.avaliacoesFonte + ")" : "");
    if (dl.nota != null) linhaDemanda += " · ★ " + dl.nota;
    if (dl.vendasMesEstimativa != null) linhaDemanda += " · ~" + dl.vendasMesEstimativa + " vendas/mês (estimativa JoomPulse)";
    if (dl.estimativa && dl.estimativa.conversaoPct != null) {
      linhaDemanda += " · conversão implícita " + dl.estimativa.conversaoPct + "% — " + dl.estimativa.veredito;
    }

    return "<article class='card'>" +
      "<header><h2>" + esc(a.titulo) + "</h2><a href='" + esc(a.permalink) + "' target='_blank'>" + esc(a.id) + " ↗</a></header>" +
      "<div class='selos'>" + selos + "</div>" +
      "<p class='demanda-linha'>" + esc(linhaDemanda) + "</p>" + linhaMercado +
      (a.pulse
        ? "<div class='pulse'>" +
          anel("Pulse Index", a.pulse.indice, "média ponderada dos anéis: visitas > avaliações > vendedores > dominância > sazonalidade > palavras", true) +
          "<div class='pulse-metricas'>" + a.pulse.metricas.map(function (m) {
            return anel(m.rotulo, m.nota, m.fonte + " — " + m.detalhe);
          }).join("") + "</div></div>"
        : "<div class='potencial'><span>potencial ajustado</span><strong>" +
          (a.scores.potencialAjustado != null ? a.scores.potencialAjustado : (a.scores.potencial == null ? "—" : a.scores.potencial)) +
          "</strong></div>" +
          barra("demanda", a.scores.demanda, "#4cc38a") +
          barra("qualidade do anúncio", a.scores.qualidade, "#6c8cf5") +
          barra("oportunidade de palavras", a.scores.oportunidade, "#c58af9")) +
      (a.scores.potencialAjustado != null && a.fatores ?
        "<p class='legenda'>Pulse Index = potencial " + a.scores.potencial +
        " × categoria " + a.fatores.categoria.fator.toFixed(2).replace(".", ",") +
        (a.fatores.categoria.votos.length ? " (" + esc(a.fatores.categoria.votos.map(function (v) { return v[0]; }).join("; ")) + ")" : "") +
        " × confiança " + a.fatores.confianca.fator.toFixed(2).replace(".", ",") +
        " (" + esc(a.fatores.confianca.motivo) + ") · anéis com a fonte e a medida no tooltip</p>" : "") +
      "<details open><summary>checklist do anúncio</summary>" + checklist + "</details>" +
      "<details open><summary>palavras que faltam no título/ficha (" + a.oportunidade.faltantes.length + ")</summary>" +
      "<div class='chips'>" + (chips || "<em>nada relevante faltando — anúncio cobre o vocabulário achado</em>") + "</div>" +
      "<p class='legenda'>T = trends da categoria · A = autosuggest · C = títulos de concorrentes · M = mercado JoomPulse (vendas estimadas)</p></details>" +
      "</article>";
  }).join("\n");

  var catSec = "";
  if (saida.categoria) {
    var c = saida.categoria;
    var nivelCls = { low: "ruim", medium: "neutro", high: "bom" };
    var chip = function (rotulo, valor, cls) {
      return "<span class='selo " + cls + "'>" + esc(rotulo + ": " + valor) + "</span>";
    };
    var spark = "";
    if ((c.serieMensal || []).length) {
      var maxP = Math.max.apply(null, c.serieMensal.map(function (m) { return m.pedidos; }));
      spark = "<div class='spark'>" + c.serieMensal.map(function (m) {
        var h = Math.max(6, Math.round(46 * m.pedidos / maxP));
        return "<div class='spark-bar' style='height:" + h + "px' title='" + esc(m.mes + ": ~" + m.pedidos + " pedidos") + "'></div>";
      }).join("") + "</div>" +
      "<p class='legenda'>pedidos/mês estimados na categoria · " + esc(c.serieMensal[0].mes) + " a " +
      esc(c.serieMensal[c.serieMensal.length - 1].mes) + "</p>";
    }
    catSec = "<section class='termo'><h3>Categoria: " + esc(c.nome) + " <span class='legenda'>" + esc(c.id) + "</span></h3>" +
      "<div class='selos'>" +
      chip("oportunidade de entrada (Joom)", c.oportunidadeJoom, nivelCls[c.oportunidadeJoom] || "neutro") +
      chip("monopolização", c.monopolizacaoNivel + " — top vendedor " + Math.round(100 * c.monopolizacao) + "%",
        c.monopolizacaoNivel === "low" ? "bom" : "neutro") +
      chip("saturação de vendedores", c.saturacao, c.saturacao === "high" ? "ruim" : "neutro") +
      chip("sazonalidade", c.sazonalidade === "non_seasonal" ? "não sazonal" : c.sazonalidade, "neutro") +
      "</div>" +
      "<p class='demanda-linha'>~" + c.pedidosMes.toLocaleString("pt-BR") + " pedidos/mês · GMV ~R$ " +
      Math.round(c.gmvMes).toLocaleString("pt-BR") + " · ticket médio R$ " + c.ticketMedio.toFixed(2).replace(".", ",") +
      " · " + c.vendedores.toLocaleString("pt-BR") + " vendedores (receita média ~R$ " + Math.round(c.receitaPorVendedorMes) +
      "/mês por vendedor) · tendência 12m " + (100 * c.tendencia12m).toFixed(1) + "% · " +
      Math.round(100 * c.pctAnunciosFull) + "% dos anúncios em Full · números da categoria são estimativas Joom Pulse</p>" +
      spark + "</section>";
  }
  var rxSec = "";
  if (saida.raioXLideres) {
    var r = saida.raioXLideres;
    rxSec = "<section class='termo'><h3>Raio-X dos líderes <span class='legenda'>" + r.analisados + " anúncios</span></h3>" +
      "<p class='demanda-linha'>" + r.pctFreteGratis + "% com frete grátis · " + r.pctCatalogo + "% no catálogo · " +
      r.pctPlatinum + "% de vendedor platinum · mediana de " + r.medianaFotos + " fotos · mediana de " +
      Math.round(r.medianaDiasNoAr / 30) + " meses no ar — é isso que precisa ter para competir aqui</p></section>";
  }
  var tvSec = "";
  if ((saida.topVendedores || []).length) {
    tvSec = "<section class='termo'><h3>Quem manda no nicho</h3>" +
      "<table><tr><th>vendedor</th><th>medalha</th><th>~receita/mês</th><th>~vendas/mês</th><th>anúncios na categoria</th><th>cancelamento</th></tr>" +
      saida.topVendedores.map(function (v) {
        return "<tr><td>" + esc(v.nome) + "</td><td>" + esc(v.medalha || "—") + "</td><td>R$ " +
          Math.round(v.receitaMes).toLocaleString("pt-BR") + "</td><td>" + v.vendasMes + "</td><td>" +
          v.anunciosNaCategoria + "</td><td>" + v.cancelamentoPct + "%</td></tr>";
      }).join("") + "</table>" +
      "<p class='legenda'>receita e vendas são estimativas Joom Pulse; cancelamento vem da API do MeLi.</p></section>";
  }

  var termo = "";
  if ((saida.termometroMercado || []).length) {
    var e = CFG.estimativas || {};
    termo = "<section class='termo'><h3>Termômetro do mercado — estimativa × medida</h3>" +
      "<table><tr><th>anúncio líder (estimado)</th><th>~vendas/mês</th><th>visitas/30d</th><th>conversão</th><th>leitura</th></tr>" +
      saida.termometroMercado.map(function (t) {
        return "<tr><td><a href='https://produto.mercadolivre.com.br/" +
          esc(t.id.replace(/^MLB/, "MLB-")) + "-_JM' target='_blank'>" + esc(String(t.nome).slice(0, 58)) + "</a></td>" +
          "<td>~" + t.vendasMesEstimativa + "</td><td>" + (t.visitas30d == null ? "—" : t.visitas30d) + "</td>" +
          "<td>" + (t.conversaoPct == null ? "—" : t.conversaoPct + "%") + "</td><td>" + esc(t.veredito) + "</td></tr>";
      }).join("") + "</table>" +
      "<p class='legenda'>conversão implícita = vendas estimadas (Joom Pulse) ÷ visitas medidas (API oficial), 30 dias. " +
      "Faixa que se sustenta: " + (e.conversaoMinPct || 0.5) + "%–" + (e.conversaoMaxPct || 15) + "%.</p></section>";
  }

  return "<!doctype html><html lang='pt-BR'><head><meta charset='utf-8'>" +
    "<meta name='viewport' content='width=device-width,initial-scale=1'>" +
    "<title>Pré-análise de anúncios — " + esc(saida.palavraChave || saida.pedido || "avulsos") + "</title><style>" +
    "body{background:#181a1b;color:#e6e4e0;font:15px/1.5 system-ui,sans-serif;margin:0;padding:32px;max-width:920px;margin-inline:auto}" +
    "h1{font-size:22px}h2{font-size:16px;margin:0}h4{margin:10px 0 4px;font-size:13px;color:#a8a49c}" +
    ".sub{color:#a8a49c;margin-bottom:24px}" +
    ".card{background:#202325;border:1px solid #33383b;border-radius:12px;padding:18px 20px;margin:16px 0}" +
    ".card.erro{border-color:#7a3b3b}" +
    ".card header{display:flex;justify-content:space-between;gap:12px;align-items:baseline}" +
    ".card header a{color:#9db4ff;text-decoration:none;white-space:nowrap;font-size:13px}" +
    ".selos{margin:8px 0}.selo{display:inline-block;border-radius:99px;padding:2px 10px;font-size:12px;margin-right:6px}" +
    ".selo.bom{background:#1d3b2d;color:#4cc38a}.selo.neutro{background:#33383b;color:#cfcbc4}.selo.ruim{background:#3b2626;color:#e08f8f}" +
    ".demanda-linha{color:#a8a49c;font-size:13px;margin:4px 0 10px}" +
    ".potencial{display:flex;align-items:baseline;gap:10px;margin:6px 0}.potencial span{color:#a8a49c;font-size:13px}" +
    ".potencial strong{font-size:30px}" +
    ".pulse{display:flex;gap:22px;align-items:center;flex-wrap:wrap;margin:14px 0 8px}" +
    ".pulse-metricas{display:grid;grid-template-columns:repeat(auto-fit,minmax(74px,84px));gap:8px;flex:1;min-width:280px}" +
    ".anel{display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center;cursor:default}" +
    ".anel svg{width:62px;height:62px}" +
    ".anel-grande svg{width:112px;height:112px}" +
    ".anel-trilho{fill:none;stroke:#33383b;stroke-width:6.5}" +
    ".anel-fill{fill:none;stroke-width:6.5;stroke-linecap:round}" +
    ".anel-num{fill:#e6e4e0;font-size:16px;font-weight:600;text-anchor:middle;dominant-baseline:middle}" +
    ".anel-grande .anel-num{font-size:26px}" +
    ".anel-rotulo{font-size:11px;color:#a8a49c;line-height:1.2}" +
    ".anel-grande .anel-rotulo{font-size:13px;color:#e6e4e0}" +
    ".eixo{display:grid;grid-template-columns:170px 1fr 40px;gap:10px;align-items:center;margin:4px 0;font-size:13px}" +
    ".eixo em{color:#77736c}.trilho{background:#33383b;border-radius:99px;height:8px;overflow:hidden}" +
    ".fill{height:100%;border-radius:99px}" +
    "details{margin-top:12px}summary{cursor:pointer;color:#cfcbc4;font-size:13px}" +
    "ul{list-style:none;padding:0;margin:4px 0}li{font-size:13px;margin:2px 0}" +
    "li.ok{color:#9ec9ae}li.falha{color:#dba0a0}li em{color:#77736c;font-style:normal}" +
    ".chips{margin-top:8px}.chip{display:inline-block;background:#2a2e31;border:1px solid #3c4245;border-radius:99px;padding:3px 10px;margin:3px 4px 3px 0;font-size:13px}" +
    ".chip b{color:#c58af9;font-weight:600;font-size:11px}" +
    ".legenda{color:#77736c;font-size:12px}" +
    "footer{color:#77736c;font-size:12px;margin-top:24px}" +
    ".termo{background:#202325;border:1px solid #33383b;border-radius:12px;padding:16px 20px;margin:16px 0}" +
    ".termo h3{margin:0 0 8px;font-size:15px}" +
    ".termo table{width:100%;border-collapse:collapse;font-size:13px}" +
    ".termo th,.termo td{text-align:left;padding:5px 8px;border-bottom:1px solid #2c3134}" +
    ".termo th{color:#a8a49c;font-weight:500}.termo a{color:#9db4ff;text-decoration:none}" +
    ".spark{display:flex;align-items:flex-end;gap:3px;height:50px;margin-top:10px}" +
    ".spark-bar{flex:1;background:#4cc38a66;border-radius:2px 2px 0 0}" +
    "</style></head><body>" +
    ((saida.falhasPublicas || []).length ? "<p role='alert'>O Mercado Livre não informou todos os detalhes desta análise. Confira os avisos de cada anúncio antes de decidir. Quando faltam descrição ou ficha, a nota de qualidade fica pendente.</p>" : "") +
    "<h1>Etapa 1 · Joom Pulse — análise de produto</h1>" +
    "<p class='sub'>" + esc(saida.palavraChave ? "busca: " + saida.palavraChave : "anúncios avulsos") +
    (saida.pedido ? " · pedido " + esc(saida.pedido) : "") + " · gerado em " + esc(saida.geradoEm) +
    " · cada métrica e o Pulse Index valem de 0 a 100</p>" +
    catSec + rxSec + tvSec + termo +
    cards +
    "<footer>Etapa modular — regras em docs/regras/pre-analise.md, limiares em config/pre-analise.json. " +
    "O Mercado Livre não informa mais visitas e avaliações. Avaliações da Joom Pulse mantêm sua fonte identificada. " +
    "Potencial = demanda + oportunidade (a qualidade do anúncio fica de fora de propósito: anúncio ruim de concorrente é oportunidade, não defeito).</footer>" +
    "</body></html>";
}

/* ---------------- índice de relatórios ----------------
   pre-analise/index.html lista a busca atual + os nichos — o server.js do
   painel serve estático, então fica visível no mesmo endereço do painel:
   http://localhost:8777/pre-analise/index.html */

function gerarIndice() {
  var entradas = [];
  function le(dir, rotulo) {
    var u = lerJson(path.join(dir, "ultimo.json"));
    if (!u) return;
    var href = path.relative(SAIDA_DIR, path.join(dir, "relatorio.html")).replace(/\\/g, "/");
    var melhor = null, vtd = 0, n = 0;
    (u.anuncios || []).forEach(function (a) {
      if (a.erro) return;
      n++;
      var nota = a.pulse && a.pulse.indice != null ? a.pulse.indice
        : (a.scores.potencialAjustado != null ? a.scores.potencialAjustado : a.scores.potencial);
      if (nota != null && (melhor == null || nota > melhor)) melhor = nota;
      if (a.demanda && a.demanda.vendeTodoDia) vtd++;
    });
    entradas.push({
      href: href, titulo: u.palavraChave || rotulo, modo: u.modo || "?",
      categoria: u.categoria ? u.categoria.nome : null,
      quando: String(u.geradoEm || "").slice(0, 16).replace("T", " "),
      n: n, melhor: melhor, vtd: vtd
    });
  }
  le(SAIDA_DIR, "busca atual");
  var nichosDir = path.join(SAIDA_DIR, "nichos");
  if (fs.existsSync(nichosDir)) {
    fs.readdirSync(nichosDir).forEach(function (d) {
      var sub = path.join(nichosDir, d);
      try { if (fs.statSync(sub).isDirectory()) le(sub, d); } catch (e) { /* arquivo solto */ }
    });
  }
  if (!entradas.length) return false;
  entradas.sort(function (a, b) { return (b.melhor || 0) - (a.melhor || 0); });
  var linhas = entradas.map(function (e) {
    return "<tr><td><a href='" + esc(e.href) + "'>" + esc(e.titulo) + "</a></td>" +
      "<td>" + esc(e.categoria || "—") + "</td><td>" + esc(e.modo) + "</td>" +
      "<td>" + e.n + "</td><td><strong>" + (e.melhor == null ? "—" : e.melhor) + "</strong></td>" +
      "<td>" + (e.vtd || "—") + "</td><td class='q'>" + esc(e.quando) + "</td></tr>";
  }).join("");
  var html = "<!doctype html><html lang='pt-BR'><head><meta charset='utf-8'>" +
    "<meta name='viewport' content='width=device-width,initial-scale=1'>" +
    "<title>Pré-análise — relatórios</title><style>" +
    "body{background:#181a1b;color:#e6e4e0;font:15px/1.5 system-ui,sans-serif;margin:0;padding:32px;max-width:920px;margin-inline:auto}" +
    "h1{font-size:22px}p.sub{color:#a8a49c}" +
    "table{width:100%;border-collapse:collapse;font-size:14px;margin-top:16px}" +
    "th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #2c3134}" +
    "th{color:#a8a49c;font-weight:500}a{color:#9db4ff;text-decoration:none}" +
    "td.q{color:#77736c;font-size:12px}" +
    "</style></head><body><h1>Etapa 1 · Joom Pulse — relatórios</h1>" +
    "<p class='sub'>ordenado pelo melhor Pulse Index · regras em docs/regras/pre-analise.md</p>" +
    "<table><tr><th>busca</th><th>categoria</th><th>modo</th><th>anúncios</th><th>melhor Pulse Index</th><th>vendem todo dia</th><th>gerado em</th></tr>" +
    linhas + "</table></body></html>";
  fs.writeFileSync(path.join(SAIDA_DIR, "index.html"), html);
  return true;
}

/* ---------------- principal ---------------- */

async function main() {
  var argv = process.argv.slice(2);
  var idsArg = argv.map(function (s) { return s.toUpperCase(); })
    .filter(function (s) { return /^MLB\d+$/.test(s); });
  var posMercado = argv.indexOf("--mercado");
  var modoMercado = posMercado >= 0;
  var qtdMercado = 10;
  if (modoMercado && argv[posMercado + 1] && /^\d+$/.test(argv[posMercado + 1])) {
    qtdMercado = parseInt(argv[posMercado + 1], 10);
  }
  /* --pasta: entrada (mercado-joompulse.json, anuncios-brutos.json) e saída
     numa pasta própria — permite nichos lado a lado e execuções em paralelo */
  var posPasta = argv.indexOf("--pasta");
  var pastaSaida = posPasta >= 0 && argv[posPasta + 1] ? path.resolve(RAIZ, argv[posPasta + 1]) : SAIDA_DIR;

  /* --indice: só regenera pre-analise/index.html e sai */
  if (argv.indexOf("--indice") >= 0) {
    console.log(gerarIndice()
      ? "índice regenerado: pre-analise/index.html (no painel: /pre-analise/index.html)"
      : "nenhum relatório encontrado para indexar");
    return;
  }

  /* --rehtml: recalcula o pulse e regrava ultimo.json + relatorio.html a
     partir do que já foi coletado — iteração de layout sem gastar API */
  if (argv.indexOf("--rehtml") >= 0) {
    var saidaVelha = lerJson(path.join(pastaSaida, "ultimo.json"));
    if (!saidaVelha) {
      console.error("--rehtml precisa de ultimo.json em " + pastaSaida);
      process.exit(1);
    }
    /* a régua nova de visitas (média no período com dados) vale para dado
       antigo quando a série diária está na fila desta máquina; id que não
       estiver lá segue com a média da janela de 30 dias já gravada */
    var filaVisitas = lerJson(path.join(RAIZ, "dados", "fila", "visitas.json"));
    var filaRehtml = lerJson(path.join(RAIZ,"dados","fila","meli.json"));
    contextoDemanda = {pedido:saidaVelha.pedido,geradoEm: filaRehtml && filaRehtml.pedido === saidaVelha.pedido ? filaRehtml.geradoEm : null};
    var filaAvaliacoes = lerJson(path.join(RAIZ,"dados","fila","avaliacoes.json"));
    var filaReferencias = lerJson(path.join(RAIZ, "dados", "fila", "referencias.json")) || {};
    (saidaVelha.anuncios || []).forEach(function (a) {
      if (a.erro) return;
      if (a.demanda) {
        var mesmaFila = saidaVelha.pedido && filaRehtml && filaRehtml.pedido === saidaVelha.pedido &&
          filaVisitas && filaVisitas.pedido === saidaVelha.pedido;
        var temMedicao = mesmaFila && ((filaVisitas.itens || {})[a.id] || (filaVisitas.estados || {})[a.id]);
        if (saidaVelha.modo !== "mercado" && temMedicao) {
          a.demanda = Object.assign({}, a.demanda, medirDemanda(a.id,(filaReferencias[a.id] || []).map(function(x) { return x.id; }),filaVisitas,filaAvaliacoes));
          a.demanda.estimativa = classificarEstimativa(a.demanda.vendasMesEstimativa, a.demanda.visitas30dProduto);
        }
        a.scores.demanda = a.demanda.score;
        a.scores.potencial = potencialDe(a.scores);
        var ajusteCategoria = fatorCategoria(saidaVelha.categoria || null);
        var ajusteConfianca = fatorConfianca(a.demanda.estimativa);
        a.fatores = { categoria: ajusteCategoria, confianca: ajusteConfianca };
        a.scores.potencialAjustado = a.scores.potencial == null ? null : Math.max(0, Math.min(100,
          Math.round(a.scores.potencial * ajusteCategoria.fator * ajusteConfianca.fator)));
      }
      var ind = a.scores.potencialAjustado != null ? a.scores.potencialAjustado : a.scores.potencial;
      a.pulse = medirPulse(a.demanda, a.oportunidade, saidaVelha.categoria || null, a.mercadoDetalhe || null, ind);
      a.veredito = !a.demanda || a.demanda.aprovacao === "pendente" ? "demanda pendente" : vereditoDe(a.pulse.indice);
    });
    fs.writeFileSync(path.join(pastaSaida, "ultimo.json"), JSON.stringify(saidaVelha, null, 2));
    fs.writeFileSync(path.join(pastaSaida, "relatorio.html"), gerarHtml(saidaVelha));
    gerarIndice();
    console.log("pulse recalculado e relatório regravado em " +
      path.relative(RAIZ, pastaSaida).replace(/\\/g, "/") + "/");
    return;
  }

  // Credencial nao prova capacidade; metricas Pulse seguem com ML indisponivel.
  var meliFila = lerJson(path.join(RAIZ, "dados", "fila", "meli.json"));
  contextoDemanda = {pedido:meliFila && meliFila.pedido,geradoEm:meliFila && meliFila.geradoEm};
  var visitas = lerJson(path.join(RAIZ, "dados", "fila", "visitas.json")) || { itens: {} };
  if (!visitas.itens) visitas.itens = {};
  var vOriginal = visitas;
  var vEstados = {};
  Object.keys(Object.assign({},visitas.itens,visitas.estados || {})).forEach(function(id) { vEstados[id]=Demanda.doEnvelope(vOriginal,id,"visitas30d",contextoDemanda); });
  visitas = Object.assign({},visitas,{pedido:contextoDemanda.pedido,geradoEm:new Date().toISOString(),estados:vEstados});
  var avaliacoes = lerJson(path.join(RAIZ, "dados", "fila", "avaliacoes.json"));
  if (avaliacoes) {
    var aOriginal=avaliacoes,aEstados={};
    Object.keys(Object.assign({},avaliacoes.itens || {},avaliacoes.estados || {})).forEach(function(id) { aEstados[id]=Demanda.doEnvelope(aOriginal,id,"total",contextoDemanda); });
    avaliacoes=Object.assign({},avaliacoes,{pedido:contextoDemanda.pedido,geradoEm:new Date().toISOString(),estados:aEstados});
  }
  var referencias = lerJson(path.join(RAIZ, "dados", "fila", "referencias.json")) || {};
  var mercadoCedo = lerJson(path.join(pastaSaida, "mercado-joompulse.json"));

  var palavraChave = null;
  var alvos;
  if (modoMercado) {
    /* MODO RÁPIDO: os alvos saem direto dos líderes do MCP. O filtro de 2+
       palavras em comum com a palavra-chave derruba o que a consulta ampla
       trouxe de fora (chicote de geladeira, de moto, micro-motor...). */
    if (!mercadoCedo || !Array.isArray(mercadoCedo.lideres) || !mercadoCedo.lideres.length) {
      console.error("--mercado precisa de pre-analise/mercado-joompulse.json com o bloco 'lideres' (regras §7).");
      process.exit(1);
    }
    palavraChave = mercadoCedo.palavraChave || (meliFila ? meliFila.palavraChave : null);
    var chaveSet = {};
    var tksChave = tokens(palavraChave || "");
    tksChave.forEach(function (t) { chaveSet[t] = true; });
    /* palavra-chave curta ("parafusadeira elétrica") exige 1 em comum — o
       líder raramente escreve o qualificador; longa exige 2 */
    var minComuns = tksChave.length <= 2 ? 1 : 2;
    alvos = mercadoCedo.lideres.filter(function (l) {
      var comuns = tokens(l.nome).filter(function (t) { return temToken(chaveSet, t); }).length;
      return comuns >= minComuns;
    }).slice(0, qtdMercado).map(function (l) {
      return { id: l.id, vendasMes: l.vendasMes, nomeMcp: l.nome };
    });
    if (!alvos.length) {
      console.error("nenhum líder passou no filtro de relevância da palavra-chave \"" + palavraChave + "\".");
      process.exit(1);
    }
  } else if (idsArg.length) {
    alvos = idsArg.map(function (id) { return { id: id }; });
  } else {
    if (!meliFila || !(meliFila.produtos || []).length) {
      console.error("dados/fila/meli.json vazio e nenhum MLB passado por argumento.");
      console.error("Uso: node scripts/pre-analise.js [MLB123 ...] | --mercado [N]");
      process.exit(1);
    }
    alvos = meliFila.produtos.map(function (p) { return { id: p.id, vendasMes: p.vendasMes }; });
    palavraChave = meliFila.palavraChave;
  }

  console.log("pré-análise de " + alvos.length + " anúncio(s)" +
    (modoMercado ? " — MODO MERCADO (top " + qtdMercado + " líderes do MCP)" : "") +
    (palavraChave ? " — busca: " + palavraChave : ""));

  /* Nesta máquina o /items de terceiros devolve 403 (app não certificado).
     A coleta via navegador sem autenticação grava pre-analise/anuncios-brutos.json com
     título, ficha, descrição e categoria — quando ele existe, é a fonte.
     Contrato do arquivo: docs/regras/pre-analise.md §6. */
  var brutos = lerJson(path.join(pastaSaida, "anuncios-brutos.json"));

  /* Vocabulário de mercado da Joom Pulse (opcional): o agente consulta o MCP
     em LOTE (cota diária — poucas e grandes), grava o arquivo, e o script lê
     daqui. Contrato: docs/regras/pre-analise.md §7. */
  var mercado = mercadoCedo;

  /* raio-X dos líderes: o que quem vende tem (flags do MCP) */
  var raioX = null;
  if (mercado && mercado.lideresDetalhe) {
    var dets = Object.keys(mercado.lideresDetalhe).map(function (k) { return mercado.lideresDetalhe[k]; });
    var pctDe = function (f) { return Math.round(100 * dets.filter(f).length / dets.length); };
    raioX = {
      analisados: dets.length,
      pctFreteGratis: pctDe(function (d) { return d.freteGratis === true; }),
      pctCatalogo: pctDe(function (d) { return d.catalogo === true; }),
      pctPlatinum: pctDe(function (d) { return d.medalha === "platinum"; }),
      medianaFotos: mediana(dets.map(function (d) { return d.fotos; }).filter(function (n) { return n != null; })),
      medianaDiasNoAr: mediana(dets.map(function (d) { return d.diasNoAr; }).filter(function (n) { return n != null; }))
    };
  }
  if (mercado && mercado.categoria) {
    console.log("categoria " + mercado.categoria.nome + ": oportunidade Joom \"" + mercado.categoria.oportunidadeJoom +
      "\" · ~" + mercado.categoria.pedidosMes + " pedidos/mês · top vendedor com " +
      Math.round(100 * mercado.categoria.monopolizacao) + "% das vendas");
  }

  var cacheCategoria = {}; /* catId -> { atributos, trends } */
  var cacheItem = {};      /* MLB -> item */
  var saida = {
    modo: modoMercado ? "mercado" : (idsArg.length ? "avulsos" : "fila"),
    pedido: !modoMercado && meliFila && !idsArg.length ? meliFila.pedido : null,
    palavraChave: palavraChave,
    geradoEm: new Date().toISOString(),
    regras: "docs/regras/pre-analise.md",
    categoria: mercado ? mercado.categoria || null : null,
    raioXLideres: raioX,
    topVendedores: mercado ? (mercado.topVendedores || []).slice(0, 5) : [],
    anuncios: []
  };

  async function pegarItem(id, alvo) {
    /* erro em cache não é definitivo: o mesmo id pode voltar como alvo do
       modo mercado, que tem o título do MCP como fallback */
    if (cacheItem[id] && !cacheItem[id]._erro) return cacheItem[id];
    var b = brutos && brutos.itens ? brutos.itens[id] : null;
    if (b && b.titulo) {
      cacheItem[id] = {
        title: b.titulo,
        category_id: b.categoriaId || null,
        price: b.preco != null ? b.preco : null,
        permalink: b.url || ("https://produto.mercadolivre.com.br/" + id.replace(/^MLB/, "MLB-") + "-_JM"),
        status: "coletado via Chrome",
        attributes: (b.atributos || []).map(function (x) { return { id: null, name: x.nome, value_name: x.valor }; }),
        _descricao: b.descricao || "",
        _descricaoChars: b.descricaoChars != null ? b.descricaoChars : (b.descricao || "").length,
        _origem: "chrome"
      };
      return cacheItem[id];
    }
    /* MODO RÁPIDO: sem coleta via Chrome, o título vem do próprio MCP —
       dá para medir demanda e oportunidade; ficha/descrição ficam pendentes */
    if (alvo && alvo.nomeMcp) {
      cacheItem[id] = {
        title: alvo.nomeMcp,
        category_id: null,
        price: null,
        permalink: "https://produto.mercadolivre.com.br/" + id.replace(/^MLB/, "MLB-") + "-_JM",
        status: "só dados do MCP (coleta pendente)",
        attributes: [],
        _descricao: "",
        _descricaoChars: null,
        _origem: "mcp"
      };
      return cacheItem[id];
    }
    cacheItem[id] = await getJson("/items/" + id + "?include_attributes=all");
    await meli.dormir(200);
    return cacheItem[id];
  }

  for (var i = 0; i < alvos.length; i++) {
    var alvo = alvos[i];
    var item = await pegarItem(alvo.id, alvo);
    if (item._erro) {
      console.log("  " + alvo.id + " — sem acesso ao anúncio (HTTP " + item._erro +
        "). A consulta pública não retornou os detalhes; coleta alternativa: docs/regras/pre-analise.md §6");
      saida.anuncios.push({ id: alvo.id, erro: item._erro });
      continue;
    }

    var desc;
    if (item._origem === "chrome" || item._origem === "mcp") {
      desc = { plain_text: item._descricao, chars: item._descricaoChars };
    } else {
      desc = await getJson("/items/" + alvo.id + "/description");
      if (desc._erro) desc = { plain_text: "", pendente: true };
      desc.chars = (desc.plain_text || "").length;
    }

    var catId = item.category_id || (mercado ? mercado.categoriaPrincipal : null);
    if (catId && !cacheCategoria[catId]) {
      var attrsCat = await getJson("/categories/" + catId + "/attributes");
      /* keywords da categoria: se o arquivo da Joom Pulse tem (com numProducts),
         usa ele e poupa a chamada de trends — é a mesma fonte (Trends do MeLi) */
      var kwArquivo = mercado && mercado.keywordsCategoria ? mercado.keywordsCategoria[catId] : null;
      var listaTrends;
      if (kwArquivo && kwArquivo.length) {
        listaTrends = kwArquivo.map(function (k) { return k.keyword; });
      } else {
        var trendsCat = await getJson("/trends/MLB/" + catId);
        listaTrends = Array.isArray(trendsCat) ? trendsCat.map(function (t) { return t.keyword; }) : [];
      }
      cacheCategoria[catId] = {
        pendente: !!attrsCat._erro,
        atributos: Array.isArray(attrsCat) ? attrsCat : [],
        trends: listaTrends
      };
      await meli.dormir(200);
    }
    var cat = cacheCategoria[catId] || { atributos: [], trends: [] };

    /* irmãos: título de quem mais vende o mesmo produto vira corpus */
    var irmaos = (referencias[alvo.id] || []).slice(0, 4);
    var concorrentes = [];
    for (var r = 0; r < irmaos.length; r++) {
      var it = await pegarItem(irmaos[r].id);
      if (!it._erro && it.title) concorrentes.push({ titulo: it.title, vendasMes: irmaos[r].vendasMes || 0 });
    }
    /* os outros produtos da mesma busca também descrevem o vocabulário do mercado */
    if (meliFila && !idsArg.length) {
      (meliFila.produtos || []).forEach(function (p) {
        if (p.id !== alvo.id) concorrentes.push({ titulo: p.nome, vendasMes: (p.vendasMes || 0) / 2 });
      });
    }

    /* autosuggest: o que o comprador digita a partir do assunto deste anúncio */
    var seedsSug = [];
    if (palavraChave) seedsSug.push(palavraChave);
    var tksTitulo = tokens(item.title);
    if (tksTitulo.length >= 2) seedsSug.push(tksTitulo.slice(0, 2).join(" "));
    if (tksTitulo.length >= 3) seedsSug.push(tksTitulo.slice(0, 3).join(" "));
    seedsSug = seedsSug.filter(function (s, ix) { return seedsSug.indexOf(s) === ix; })
      .slice(0, CFG.vocabulario.maxSeedsAutosuggest);
    var sugestoes = [];
    for (var s = 0; s < seedsSug.length; s++) {
      sugestoes.push({ seed: seedsSug[s], itens: await autosuggest(seedsSug[s]) });
    }

    /* seedSet: o assunto do produto — filtra trend de outra coisa da categoria.
       alvoSet: só título + palavra-chave — régua mais dura, usada para decidir
       se um produto do mercado JoomPulse é o mesmo tipo de produto. */
    var alvoSet = {};
    tokens(item.title).forEach(function (t) { alvoSet[t] = true; });
    tokens(palavraChave || "").forEach(function (t) { alvoSet[t] = true; });
    var seedSet = {};
    Object.keys(alvoSet).forEach(function (t) { seedSet[t] = true; });
    concorrentes.forEach(function (c) { tokens(c.titulo).forEach(function (t) { seedSet[t] = true; }); });

    var vocabulario = montarVocabulario(seedSet, alvoSet, cat.trends, sugestoes, concorrentes,
      mercado ? mercado.produtos : []);
    var oportunidade = medirOportunidade(item, vocabulario);

    var qualidade = medirQualidade(item, desc, cat.atributos);
    if (item._origem === "mcp" || desc.pendente || cat.pendente) {
      /* sem coleta via Chrome não dá para julgar ficha/descrição — pendente,
         não "ruim": só os checks de título ficam, e o score sai nulo */
      qualidade.checks = qualidade.checks.filter(function (c) { return c.grupo === "Título"; });
      qualidade.score = null;
      qualidade.pendente = true;
    }

    /* alvo fora da fila ainda não tem visita medida — mede agora (30d) */
    var atual = Demanda.doEnvelope(visitas,alvo.id,"visitas30d",contextoDemanda);
    if (atual.valor === null) {
      var medidaAgora = await Visitas.coletar({pedido:contextoDemanda.pedido,produtos:[{id:alvo.id}]},{});
      if (!visitas.estados) visitas.estados = {};
      visitas.estados[alvo.id] = medidaAgora.estados[alvo.id];
      if (medidaAgora.itens[alvo.id]) visitas.itens[alvo.id] = medidaAgora.itens[alvo.id];
      else delete visitas.itens[alvo.id];
    }
    /* reviews do snapshot diário da Joom (contagem REAL da página) preenchem
       o que a fila não mediu — comum nos alvos do modo mercado */
    var revJoom = mercado && mercado.reviews && mercado.reviews.itens ? mercado.reviews.itens[alvo.id] : null;
    if (revJoom && Demanda.doEnvelope(avaliacoes,alvo.id,"total",contextoDemanda).valor === null) {
      if (!avaliacoes) avaliacoes = { itens: {} };
      avaliacoes.pedido = contextoDemanda.pedido;
      avaliacoes.geradoEm = new Date().toISOString();
      if (!avaliacoes.itens) avaliacoes.itens = {};
      if (!avaliacoes.estados) avaliacoes.estados = {};
      avaliacoes.estados[alvo.id] = Demanda.normalizar({valor:revJoom.totalAtual,fonte:"joom_pulse",pedido:mercado.pedido,quando:mercado.geradoEm || mercado.quando},contextoDemanda);
      avaliacoes.itens[alvo.id] = {
        media: null,
        total: revJoom.totalAtual != null ? revJoom.totalAtual : null,
        porMes: revJoom.velocidadeMes != null ? { "joom-30d": revJoom.velocidadeMes } : {},
        _fonte: "snapshot diário Joom"
      };
    }

    var demanda = medirDemanda(alvo.id, (referencias[alvo.id] || []).map(function (x) { return x.id; }), visitas, avaliacoes);
    if (avaliacoes && avaliacoes.itens && avaliacoes.itens[alvo.id] && avaliacoes.itens[alvo.id]._fonte) {
      demanda.avaliacoesFonte = avaliacoes.itens[alvo.id]._fonte;
    }
    demanda.vendasMesEstimativa = alvo.vendasMes != null ? alvo.vendasMes : null;
    demanda.estimativa = classificarEstimativa(demanda.vendasMesEstimativa, demanda.visitas30dProduto);

    var scores = {
      demanda: demanda.score,
      qualidade: qualidade.score,
      oportunidade: oportunidade.score,
      potencial: null,
      potencialAjustado: null
    };
    scores.potencial = potencialDe(scores);
    var fCat = fatorCategoria(mercado ? mercado.categoria : null);
    var fConf = fatorConfianca(demanda.estimativa);
    if (scores.potencial != null) {
      scores.potencialAjustado = Math.max(0, Math.min(100,
        Math.round(scores.potencial * fCat.fator * fConf.fator)));
    }

    var mercadoDetalhe = mercado && mercado.lideresDetalhe ? mercado.lideresDetalhe[alvo.id] || null : null;
    var indicePulse = scores.potencialAjustado != null ? scores.potencialAjustado : scores.potencial;
    var pulse = medirPulse(demanda, oportunidade, mercado ? mercado.categoria : null, mercadoDetalhe, indicePulse);
    saida.anuncios.push({
      id: alvo.id,
      titulo: item.title,
      mercadoDetalhe: mercadoDetalhe,
      permalink: item.permalink,
      categoria: catId,
      preco: item.price,
      status: item.status,
      scores: scores,
      fatores: { categoria: fCat, confianca: fConf },
      veredito: demanda.aprovacao === "pendente" ? "demanda pendente" : vereditoDe(pulse.indice),
      pulse: pulse,
      demanda: demanda,
      qualidade: { score: qualidade.score, pendente: !!qualidade.pendente, completudeFicha: qualidade.completude, checks: qualidade.checks },
      oportunidade: oportunidade
    });

    console.log("  " + alvo.id + " — demanda " + (demanda.score == null ? "—" : demanda.score) +
      " · qualidade " + (qualidade.score == null ? (qualidade.pendente ? "pendente" : "—") : qualidade.score) +
      " · oportunidade " + (oportunidade.score == null ? "—" : oportunidade.score) +
      " · potencial " + (scores.potencial == null ? "—" : scores.potencial) +
      (scores.potencialAjustado != null && scores.potencialAjustado !== scores.potencial
        ? " → ajustado " + scores.potencialAjustado : "") +
      (demanda.vendeTodoDia ? " · VENDE TODO DIA" : ""));
  }

  /* Termômetro do mercado: mede as visitas dos líderes ESTIMADOS da Joom Pulse
     na API oficial (visita dá para medir em qualquer anúncio) e mostra quais
     estimativas se sustentam. Reusa a medição da fila quando já existe. */
  var termometro = [];
  if (mercado && Array.isArray(mercado.lideres) && mercado.lideres.length) {
    var qtd = (CFG.estimativas && CFG.estimativas.lideresParaMedir) || 8;
    var lideres = mercado.lideres.slice(0, qtd);
    console.log("termômetro do mercado: visitas medidas de " + lideres.length + " líderes estimados");
    for (var L = 0; L < lideres.length; L++) {
      var lid = lideres[L];
      var v30 = null;
      var jaMedido = Demanda.doEnvelope(visitas,lid.id,"visitas30d",contextoDemanda);
      if (jaMedido.valor !== null) v30 = jaMedido.valor;
      else {
        var liderMedido = await Visitas.coletar({pedido:contextoDemanda.pedido,produtos:[{id:lid.id}]},{});
        jaMedido = Demanda.doEnvelope(liderMedido,lid.id,"visitas30d",contextoDemanda);
        v30 = jaMedido.valor;
      }
      var cls = classificarEstimativa(lid.vendasMes, v30);
      termometro.push({
        id: lid.id, nome: lid.nome, vendasMesEstimativa: lid.vendasMes, visitas30d: v30,
        visitasEstado: jaMedido, conversaoPct: cls ? cls.conversaoPct : null,
        veredito: cls ? cls.veredito : "sem medição de visitas"
      });
      console.log("  " + lid.id + " — ~" + lid.vendasMes + "/mês vs " + (v30 == null ? "?" : v30) +
        " visitas/30d" + (cls && cls.conversaoPct != null ? " · conv. " + cls.conversaoPct + "% · " + cls.veredito : (cls ? " · " + cls.veredito : "")));
    }
  }
  saida.termometroMercado = termometro;

  saida.falhasPublicas = falhasPublicas;
  fs.mkdirSync(pastaSaida, { recursive: true });
  fs.writeFileSync(path.join(pastaSaida, "ultimo.json"), JSON.stringify(saida, null, 2));
  fs.writeFileSync(path.join(pastaSaida, "relatorio.html"), gerarHtml(saida));
  var rel = path.relative(RAIZ, pastaSaida).replace(/\\/g, "/");
  console.log("gravado: " + rel + "/ultimo.json e " + rel + "/relatorio.html");
  gerarIndice();
  console.log("índice: pre-analise/index.html (no painel: /pre-analise/index.html)");
}

module.exports = {medirDemanda:medirDemanda,medirPulse:medirPulse,potencialDe:potencialDe,main:main};
if (require.main === module) main().catch(function (e) {
  console.error("pré-análise falhou: " + (e && e.message ? e.message : e));
  process.exit(1);
});
