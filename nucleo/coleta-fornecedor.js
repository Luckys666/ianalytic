"use strict";
/* Falha de consulta não prova ausência de fornecedor. O mesmo estado atravessa
   coleta, cálculo, escolhas e painel; mensagens não expõem a resposta bruta. */
var fs = require("fs");
function positivo(v) { return typeof v === "number" && isFinite(v) && v > 0; }
function temCusto(c) {
  return !c.erro && (positivo(c.preco) || positivo(c.precoVarianteBarata) ||
    (c.variantes || []).some(function (v) { return positivo(v.preco); }));
}
function ler(arquivo) {
  try {
    var r = JSON.parse(fs.readFileSync(arquivo, "utf8").replace(/^\uFEFF/, ""));
    if (!r || !Array.isArray(r.candidatos) ||
        (r.buscas != null && (!Array.isArray(r.buscas) || r.buscas.some(function (b) { return !b || typeof b !== "object"; }))) ||
        r.candidatos.some(function (c) { return !c || typeof c !== "object" || (c.variantes != null &&
          (!Array.isArray(c.variantes) || c.variantes.some(function (v) { return !v || typeof v !== "object"; }))); })) {
      return { candidatos: [], falhaLeitura: "invalido" };
    }
    return r;
  } catch (e) {
    return { candidatos: [], falhaLeitura: e.code === "ENOENT" ? "ausente" : "invalido" };
  }
}
function doResultado(r) {
  r = r || {};
  if (r.naoConsultado && r.coleta) return r.coleta;
  if (r.falhaLeitura) return {
    estado: "falha", origem: "painel", acao: "repetir-busca",
    motivo: r.falhaLeitura === "ausente"
      ? "O painel não encontrou os dados desta coleta. Repita a busca."
      : "O painel não conseguiu ler os dados desta coleta. Repita a busca."
  };
  /* O corte funcional acontece depois da coleta. Falta de preço de algo que
     já não é candidato ao produto não torna o fornecedor válido incompleto. */
  var candidatos = (r.candidatos || []).filter(function (c) { return !c.cortado && c.funcao !== "lixo"; });
  var buscas = r.buscas || [];
  var erros = [r.erro].concat(candidatos.map(function (c) { return c.erro; }))
    .concat(buscas.map(function (b) { return b.erro || (b.vazioAposEsperar ? "resposta incompleta" : null); }))
    .filter(Boolean).join(" ");
  var semPreco = candidatos.some(function (c) { return !temCusto(c); });
  if (!erros && !semPreco) return Array.isArray(r.buscas) ? null : r.coleta || null;
  if (/nenhuma foto|não tem imagem/i.test(erros)) return {
    estado: "falha", origem: "anuncio", acao: "informar-foto",
    motivo: "O anúncio está sem foto para consultar a JoomPro. Faça uma busca por foto."
  };
  var fotoFalhou = buscas.some(function (b) { return b.origem === "anuncio"; });
  if (fotoFalhou || /baixar foto|foto local|ENOENT/i.test(erros)) return {
    estado: candidatos.some(temCusto) ? "parcial" : "falha", origem: "anuncio", acao: "informar-foto",
    motivo: "Não foi possível carregar uma foto do anúncio para a consulta. Faça uma busca por foto."
  };
  if (/nenhum candidato e nenhuma falha registrada/i.test(erros)) return {
    estado: "falha", origem: "painel", acao: "repetir-busca",
    motivo: "O painel não registrou o resultado da consulta. Não há confirmação de ausência de fornecedor. Repita a busca."
  };
  var sessao = /\b(?:401|403)\b/.test(erros);
  var semPrecoInformado = semPreco && (!erros || erros.replace(/prices: resposta sem preço confirmado/g, "").trim() === "");
  return {
    estado: candidatos.some(temCusto) ? "parcial" : "falha", origem: "joompro",
    acao: sessao ? "conectar-joompro" : "repetir-busca",
    motivo: sessao
      ? "A JoomPro não autorizou a consulta. Confira a conexão da JoomPro e repita a busca."
      : semPrecoInformado ? "A JoomPro não informou preços utilizáveis para todos os candidatos. Repita a busca para conferir os preços."
      : "A consulta à JoomPro ficou incompleta. Não foi possível obter todos os fornecedores e preços. Repita a busca."
  };
}
/* O vigia lê só a fila desta execução e resultados recém-gravados. Um exit 0
   da montagem não significa que o serviço entregou fornecedores. */
function resumoDaFila(raiz, desde) {
  var path = require("path");
  var indisponivel = { mensagem: "O painel não conseguiu conferir todos os resultados desta busca. Confira os avisos no resultado e repita a busca." };
  try {
    var jobs = JSON.parse(fs.readFileSync(path.join(raiz, "dados", "fila", "jobs.json"), "utf8").replace(/^\uFEFF/, ""));
    if (!Array.isArray(jobs)) return indisponivel;
    if (!jobs.length) return null;
    var faltaram = 0, naoConsultados = 0, incompletos = 0, desconhecidos = 0;
    jobs.forEach(function (job) {
      if (!job || !/^[a-z0-9_-]+$/i.test(job.id)) { desconhecidos++; return; }
      var arquivo = path.join(raiz, "dados", "resultados", job.id + ".json");
      try { if (fs.statSync(arquivo).mtimeMs < desde) { desconhecidos++; return; } }
      catch (_) { desconhecidos++; return; }
      var r = ler(arquivo);
      if (r.falhaLeitura) { desconhecidos++; return; }
      if (r.naoConsultado) naoConsultados++;
      if (!(r.candidatos || []).length) faltaram++;
      if (doResultado(r) || !(r.candidatos || []).length) incompletos++;
    });
    if (!incompletos && !desconhecidos) return null;
    return {
      semFornecedores: faltaram, naoConsultados: naoConsultados,
      mensagem: "A busca ficou incompleta: não foi possível confirmar fornecedores e preços para " +
        (incompletos + desconhecidos) + " de " + jobs.length + " produtos. " +
        (naoConsultados ? naoConsultados + " não foram consultados porque a busca foi interrompida. " : "") +
        (desconhecidos ? "O painel não conseguiu conferir parte dos arquivos desta busca. " : "") +
        "Confira os avisos no resultado para saber como continuar."
    };
  } catch (_) { return indisponivel; }
}
function idsParaVisao(raiz, jobsDaExecucao) {
  var path = require("path");
  try {
    var jobs = jobsDaExecucao || JSON.parse(fs.readFileSync(path.join(raiz, "dados", "fila", "jobs.json"), "utf8").replace(/^\uFEFF/, ""));
    return jobs.filter(function (j) {
      if (!j || !/^[a-z0-9_-]+$/i.test(j.id)) return false;
      return (ler(path.join(raiz, "dados", "resultados", j.id + ".json")).candidatos || [])
        .some(function (c) { return !c.cortado && c.funcao !== "lixo"; });
    }).map(function (j) { return j.id; });
  } catch (_) { return []; }
}
module.exports = { ler: ler, doResultado: doResultado, resumoDaFila: resumoDaFila, idsParaVisao: idsParaVisao };
