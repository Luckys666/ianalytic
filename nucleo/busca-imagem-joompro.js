"use strict";
/* Contrato observado no cliente público: upload → embeddingId → search/byImage.
   Não depende do HTML dos cards, cujos links podem trazer parâmetros de origem. */
var LIMITE_SEM_PROGRESSO_MS = 5 * 60000;
var LIMITE_PRODUTO_MS = 60000;
function comPrazo(ctx, prazo, agora) {
  agora = agora || Date.now;
  var transporte = {};
  ["get", "post"].forEach(function (metodo) {
    transporte[metodo] = async function (url, opcoes) {
      var restante = prazo - agora();
      if (restante <= 0) {
        var erro = new Error("prazo da consulta à JoomPro esgotado");
        erro.code = "PRAZO_JOOMPRO";
        throw erro;
      }
      return ctx[metodo](url, Object.assign({}, opcoes, { timeout: Math.min(10000, restante) }));
    };
  });
  transporte.esperar = async function (ms) {
    var restante = prazo - agora();
    if (restante > 0) await new Promise(function (ok) { setTimeout(ok, Math.min(ms, restante)); });
    if (prazo <= agora()) {
      var erro = new Error("prazo da consulta à JoomPro esgotado");
      erro.code = "PRAZO_JOOMPRO";
      throw erro;
    }
  };
  return transporte;
}
function extrair(payload) {
  if (!payload || !Array.isArray(payload.items)) throw new Error("resposta de busca por imagem sem lista de produtos");
  var ids = [], imgPorId = {}, vistos = {};
  payload.items.forEach(function (item) {
    // O site intercala convite para cotação na lista; não é um fornecedor.
    if (item && item.content && item.content.rfqBanner && !item.content.product) return;
    var produto = item && item.content && item.content.product;
    if (!produto || typeof produto.id !== "string" || !/^[a-f0-9]{24}$/.test(produto.id)) {
      throw new Error("resposta de busca por imagem com produto não reconhecido");
    }
    if (vistos[produto.id]) return;
    vistos[produto.id] = true;
    ids.push(produto.id);
    var imagens = produto.mainImage && produto.mainImage.images;
    var imagem = (Array.isArray(imagens) ? imagens : []).filter(function (i) {
      return i && typeof i.url === "string" && /^https?:\/\//.test(i.url);
    }).sort(function (a, b) { return (b.width || 0) - (a.width || 0); })[0];
    imgPorId[produto.id] = imagem ? imagem.url : null;
  });
  return { ids: ids, imgPorId: imgPorId };
}
async function candidatosDe(ctx, imageId, tentativas, esperar) {
  tentativas = Math.min(3, Math.max(1, tentativas || 3));
  esperar = esperar || ctx.esperar || function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
  for (var t = 0; t < tentativas; t++) {
    var resposta;
    try {
      resposta = await ctx.post("/main-api/search/byImage", {
        data: { count: 36, origin: {}, embeddingId: imageId, locale: "pt-br" }, timeout: 10000
      });
      if (!resposta.ok()) {
        var erro = new Error("busca por imagem: " + resposta.status());
        erro.transitorio = resposta.status() === 429 || resposta.status() >= 500;
        throw erro;
      }
    } catch (e) {
      if (t + 1 >= tentativas || e.code === "PRAZO_JOOMPRO" ||
          !(e.transitorio || /timeout|timed out/i.test(e.message))) throw e;
      await esperar(1000 * (t + 1));
      continue;
    }
    var corpo;
    try { corpo = await resposta.json(); } catch (_) { throw new Error("resposta de busca por imagem inválida"); }
    var achado = extrair(corpo && corpo.payload);
    achado.tentativas = t + 1;
    if (achado.ids.length) return achado;
    // O cliente atual consulta byImage logo após o upload; a antiga espera do HTML não se aplica.
    // Uma lista vazia ainda pode ser processamento. Só repetimos duas vezes.
    if (t + 1 < tentativas) await esperar(1000 * (t + 1));
  }
  return { ids: [], imgPorId: {}, tentativas: tentativas, vazioAposEsperar: true };
}
function controleFila(agora) {
  agora = agora || Date.now;
  var prazo = agora() + LIMITE_SEM_PROGRESSO_MS, falhas = 0, ultimaAcao = "repetir-busca";
  return {
    prazo: function () { return prazo; },
    motivo: function () {
      return falhas >= 3 ? "A busca foi interrompida após falhas persistentes em três produtos anteriores. " +
        (ultimaAcao === "conectar-joompro" ? "Verifique a conexão da JoomPro antes de buscar novamente." : "Confira os avisos dos produtos consultados antes de tentar outra vez.")
        : agora() >= prazo ? "A JoomPro ficou cinco minutos sem devolver fornecedores. Confira a conexão e tente a busca novamente." : null;
    },
    acao: function () { return falhas >= 3 ? ultimaAcao : "repetir-busca"; },
    registrar: function (r) {
      if ((r.candidatos || []).some(function (c) { return !c.erro; })) { falhas = 0; prazo = agora() + LIMITE_SEM_PROGRESSO_MS; }
      else if (r.coleta && r.coleta.origem === "joompro") { falhas++; ultimaAcao = r.coleta.acao || "repetir-busca"; }
    }
  };
}
module.exports = { candidatosDe: candidatosDe, extrair: extrair, comPrazo: comPrazo,
  controleFila: controleFila, LIMITE_PRODUTO_MS: LIMITE_PRODUTO_MS };
