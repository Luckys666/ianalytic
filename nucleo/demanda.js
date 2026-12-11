/* Contrato puro de medição. Ausência nunca é zero; capacidade é por métrica. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Demanda = factory();
}(typeof window !== "undefined" ? window : this, function () {
  "use strict";
  function numero(v) { return typeof v === "number" && isFinite(v) && v >= 0; }
  function normalizar(m, ctx) {
    ctx = ctx || {};
    if (numero(m)) m = { valor: m };
    m = m || {};
    var estado = m.estado || (numero(m.valor) ? "medida" : "ausente");
    var motivo = m.motivo || (estado === "ausente" ? "ausente" : null);
    var pedido = m.pedido || null, quando = m.quando || m.geradoEm || null;
    if (ctx.pedido && pedido && String(ctx.pedido) !== String(pedido)) {
      estado = "stale"; motivo = "outro_pedido";
    } else if (ctx.geradoEm && quando && (!isFinite(Date.parse(quando)) || Date.parse(quando) < Date.parse(ctx.geradoEm))) {
      estado = "stale"; motivo = "anterior_fila";
    } else if ((ctx.pedido || ctx.geradoEm) && !pedido && !quando && (estado === "medida" || estado === "parcial")) {
      estado = "stale"; motivo = "sem_proveniencia";
    }
    if (["medida", "parcial", "indisponivel", "ausente", "stale"].indexOf(estado) < 0) {
      estado = "indisponivel"; motivo = "resposta_invalida";
    }
    var valido = estado === "medida" || estado === "parcial";
    if (valido && !numero(m.valor)) { estado = "ausente"; motivo = "resposta_invalida"; valido = false; }
    var c = m.cobertura || {};
    return Object.assign({}, m, {
      estado: estado, motivo: motivo, fonte: m.fonte || ctx.fonte || null,
      pedido: pedido, quando: quando, escopo: m.escopo || ctx.escopo || "desconhecido",
      cobertura: { medidos: valido ? (numero(c.medidos) ? c.medidos : 1) : 0, total: numero(c.total) ? c.total : 1 },
      valor: valido ? m.valor : null, serie: valido ? (m.serie || null) : null
    });
  }
  function doEnvelope(env, id, chave, ctx) {
    env = env || {}; ctx = ctx || {};
    var item = (env.itens || {})[id];
    var e = (env.estados || {})[id];
    if (e && e.componentes && e.componentes[chave]) e = e.componentes[chave];
    e = e ? Object.assign({}, e) : { valor: item && item[chave] };
    if (e.valor === undefined && (!e.estado || e.estado === "medida" || e.estado === "parcial")) e.valor = item && item[chave];
    if (!e.estado && (env.erros || {})[id]) {
      e.estado = "indisponivel"; e.motivo = String(env.erros[id]).match(/403|429|timeout/i);
      e.motivo = e.motivo ? e.motivo[0].toLowerCase() : "erro_rede";
    }
    e.pedido = e.pedido || env.pedido || null;
    e.quando = e.quando || env.geradoEm || env.quando || null;
    e.fonte = e.fonte || (item && (item.fonte || item._fonte)) || env.fonte || ctx.fonte || "mercado_livre";
    if (e.fonte === "joompulse") e.fonte = "joom_pulse";
    if (!e.serie && item) e.serie = chave === "total" ? item.porMes : item.porDia;
    var resultado = normalizar(e, ctx);
    var provenienciaEnvelope = normalizar({estado:"medida",valor:0,pedido:env.pedido,quando:env.geradoEm || env.quando},ctx);
    if (provenienciaEnvelope.estado === "stale") {
      resultado.estado = "stale"; resultado.motivo = provenienciaEnvelope.motivo;
      resultado.valor = null; resultado.serie = null; resultado.cobertura.medidos = 0;
    }
    if (resultado.valor !== null && !resultado.pedido && !resultado.quando) {
      resultado.estado = "stale"; resultado.motivo = "sem_proveniencia";
      resultado.valor = null; resultado.serie = null; resultado.cobertura.medidos = 0;
    }
    return resultado;
  }
  function agregar(ms) {
    ms = (ms || []).map(function (m) { return normalizar(m); });
    var validos = ms.filter(function (m) { return m.valor !== null; });
    var total = ms.reduce(function (n, m) { return n + m.cobertura.total; }, 0);
    var medidos = ms.reduce(function (n, m) { return n + m.cobertura.medidos; }, 0);
    var completo = ms.length && ms.every(function (m) { return m.estado === "medida" && m.cobertura.medidos >= m.cobertura.total; });
    var estado = validos.length ? (completo ? "medida" : "parcial") :
      (ms.some(function (m) { return m.estado === "stale"; }) ? "stale" :
        ms.some(function (m) { return m.estado === "indisponivel"; }) ? "indisponivel" : "ausente");
    var fontes = ms.map(function (m) { return m.fonte; }).filter(Boolean);
    var escopos = ms.map(function (m) { return m.escopo; });
    return { estado: estado, motivo: completo ? null : (ms.filter(function (m) { return m.motivo; })[0] || {}).motivo || null,
      fonte: fontes.every(function (f) { return f === fontes[0]; }) ? fontes[0] || null : "misto",
      pedido: (ms[0] || {}).pedido || null, quando: (ms[0] || {}).quando || null,
      escopo: escopos.every(function (s) { return s === escopos[0]; }) ? escopos[0] || "desconhecido" : "misto",
      cobertura: {medidos: medidos, total: total}, valor: validos.length ? validos.reduce(function (n, m) { return n + m.valor; }, 0) : null,
      serie: null, componentes: ms };
  }
  function decidirCorte(m, minimo) {
    m = normalizar(m);
    if (m.valor === null || (!m.pedido && !m.quando)) return { aprovacao: "pendente", aplicarCorte: false };
    if (m.valor >= minimo) return { aprovacao: "comprovada", aplicarCorte: false };
    if (m.estado !== "medida" || m.cobertura.medidos < m.cobertura.total) return { aprovacao: "pendente", aplicarCorte: false };
    return { aprovacao: "reprovada", aplicarCorte: true };
  }
  function resumir(ms) {
    var a = agregar(ms), porEstado = {};
    (ms || []).forEach(function (m) { var e = normalizar(m).estado; porEstado[e] = (porEstado[e] || 0) + 1; });
    return { estado: a.estado, cobertura: a.cobertura,
      pendentes: (ms || []).filter(function (m) { return normalizar(m).estado !== "medida"; }).length, porEstado: porEstado };
  }
  function rotulo(tipo, chave, fonte) {
    var mapas = {
      estado: { medida: "medida", parcial: "parcial — soma conhecida", indisponivel: "indisponível", ausente: "não medida", stale: "histórica — de outra medição" },
      motivo: { nao_informado_ml: "o Mercado Livre não informa mais este dado", "401": "o Mercado Livre não informa mais este dado", "403": "o Mercado Livre não informa mais este dado", "429": "limite de consultas", timeout: "tempo de resposta esgotado", sem_conta: "conta não conectada", outro_pedido: "medição de outra busca", anterior_fila: "medição anterior à busca", sem_proveniencia: "sem data ou busca de origem", resposta_invalida: "não foi possível ler a resposta", erro_rede: "falha de conexão", coleta_incompleta: "medição interrompida", paginacao_parcial: "parte das avaliações não foi consultada", ausente: "a fonte não informou este dado" },
      fonte: { joom_pulse: "Joom Pulse", joompulse: "Joom Pulse", mercado_livre: "Mercado Livre", misto: "fontes diferentes" },
      escopo: { proprio: "seu anúncio", terceiros: "anúncios de outros vendedores", misto: "seus anúncios e os de outros vendedores" }
    };
    if (tipo === "motivo" && chave === "sem_conta" && fonte === "mercado_livre") return mapas.motivo["403"];
    return (mapas[tipo] || {})[chave] || { estado: "não medida", motivo: "não deu para medir", fonte: "fonte não informada", escopo: "" }[tipo] || "";
  }
  function dataMedicao(quando) {
    var data = new Date(quando);
    return quando && isFinite(data.getTime()) ? data.toLocaleDateString("pt-BR") : "data não informada";
  }
  return { dataMedicao: dataMedicao, rotulo: rotulo, normalizar: normalizar, doEnvelope: doEnvelope, agregar: agregar, decidirCorte: decidirCorte, resumir: resumir };
}));
