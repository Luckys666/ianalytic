/* ============================================================
   nucleo/custo-ia.js — quanto cada chamada de IA custou (corte 7)

   POR QUE ISTO EXISTE
   Até 13/11/2026 o app não registrava o uso da IA. Toda chamada era um
   `claude -p` com saída em texto e `--no-session-persistence`: o Claude Code
   não gravava a sessão e o app não pedia o `usage`. Quando a busca "escova
   churrasqueira" gastou o equivalente a ~US$ 47 numa manhã, a conta teve de
   ser feita CONTANDO vereditos gravados e estimando tokens pelo código, com
   margem de erro de 2x — e sem saber quantas repetições silenciosas houve
   (relatório de 13/11, `ianalytic-custo-token`).

   Agora o `nucleo/visao.js` pede `--output-format json`, que traz `usage` e
   `total_cost_usd`, e grava aqui UMA linha por tentativa: etapa, produto,
   tentativa, modelo, tokens e US$. Sem isso nenhum corte de custo é
   comprovado — é o primeiro corte de propósito.

   ONDE FICA
   `dados/custo-ia/<id da busca>.jsonl` — um arquivo por busca (o id vem de
   `dados/pedidos/ULTIMO.json`), para a soma da busca ser a soma do arquivo e
   para o diretório não crescer sem fim dentro de um arquivo só. `dados/` é
   ignorado pelo git inteiro: é dado de quem roda.

   O valor em US$ é o preço equivalente na API (o que o CLI informa). Quem usa
   assinatura não recebe fatura: gasta o limite do plano. A tela diz "~".
   ============================================================ */

"use strict";

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");

function dirDe(raiz) {
  return path.join(raiz || RAIZ, "dados", "custo-ia");
}

/* O id da busca em curso. Sem pedido (script rodado solto, teste), as linhas
   vão para "sem-busca" — continuam somáveis, só não entram na tela de uma
   busca que não é delas. */
function buscaAtual(raiz) {
  if (process.env.JOOM_BUSCA_ID) return limpar(process.env.JOOM_BUSCA_ID);
  try {
    /* quem diz onde mora o pedido é o nucleo/pedido.js — também com a raiz
       deste projeto passada explicitamente, como faz o conferir-ficha (LUC-457) */
    var u = require("./pedido.js").ultimoEm(raiz);
    if (u && u.id) return limpar(u.id);
  } catch (e) { /* sem pedido */ }
  return "sem-busca";
}

/* o id vira nome de arquivo: só o que é seguro num caminho */
function limpar(id) {
  var s = String(id).replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 80);
  return s || "sem-busca";
}

/* Os tokens que o CLI devolve em `usage`, com nomes nossos. Ausente = null,
   nunca 0: "não medido" não é "não gastou" (falha nunca vira zero). */
function tokensDe(usage) {
  if (!usage || typeof usage !== "object") return null;
  function n(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  var saida = usage.output_tokens_details && usage.output_tokens_details.thinking_tokens;
  return {
    entrada: n(usage.input_tokens),
    saida: n(usage.output_tokens),
    pensamento: n(saida),
    cacheLeitura: n(usage.cache_read_input_tokens),
    cacheEscrita: n(usage.cache_creation_input_tokens)
  };
}

/* Uma linha por tentativa. Nunca derruba quem chamou: medir é importante,
   mas uma busca não pode parar porque o disco recusou o registro. */
function registrar(linha, raiz) {
  try {
    var busca = linha.busca || buscaAtual(raiz);
    var dir = dirDe(raiz);
    fs.mkdirSync(dir, { recursive: true });
    var reg = {
      quando: new Date().toISOString(),
      busca: busca,
      etapa: linha.etapa || "sem-etapa",
      produto: linha.produto || null,
      tentativa: linha.tentativa || 1,
      modelo: linha.modelo || null,
      ok: linha.ok !== false,
      tokens: linha.tokens || null,
      usd: typeof linha.usd === "number" && isFinite(linha.usd) ? linha.usd : null,
      ms: typeof linha.ms === "number" ? Math.round(linha.ms) : null,
      motivo: linha.motivo || null
    };
    if (linha.itens != null) reg.itens = linha.itens;
    if (linha.esforco) reg.esforco = linha.esforco;
    fs.appendFileSync(path.join(dir, busca + ".jsonl"), JSON.stringify(reg) + "\n", "utf8");
    return reg;
  } catch (e) {
    /* NÃO GRAVOU: a chamada aconteceu e o custo dela some da soma. Isso não
       pode ficar calado (revisão do PR #162, rodada 2): conta neste processo
       (o teto passa a recusar), avisa uma vez e tenta deixar a marca num
       arquivo ao lado, para a soma — e a tela — saberem que o total é piso. */
    falhas++;
    if (falhas === 1) console.error("aviso: não consegui registrar o custo de uma chamada de IA (" +
      (e.code || e.message) + "). O total desta busca fica incompleto.");
    try {
      fs.appendFileSync(path.join(dirDe(raiz), (linha.busca || buscaAtual(raiz)) + ".perdidos"), "1\n", "utf8");
    } catch (e2) { /* nem a marca: fica o aviso e o contador do processo */ }
    return null;
  }
}
var falhas = 0;

/* A soma de uma busca. `medido` diz quantas chamadas trouxeram o valor: se
   alguma não trouxe (CLI antigo, chamada que estourou o prazo), o total é um
   PISO, e quem mostra diz isso em vez de chamar de custo exato. */
function somar(busca, raiz) {
  var r = { busca: busca, chamadas: 0, comValor: 0, semValor: 0, ilegiveis: 0, usd: 0, porEtapa: {}, porModelo: {} };
  var txt = "";
  /* NÃO EXISTE é diferente de NÃO DEU PARA LER (revisão do PR #162, rodada
     3): o primeiro é "nenhuma chamada ainda"; o segundo é gasto que existe e
     ninguém sabe — o teto recusa e a frase diz que a medição falhou. */
  try { txt = fs.readFileSync(path.join(dirDe(raiz), limpar(busca) + ".jsonl"), "utf8"); }
  catch (e) { if (e.code !== "ENOENT") r.erroLeitura = e.code || "erro"; }
  txt.split("\n").forEach(function (l) {
    if (!l.trim()) return;
    var j;
    /* linha que não se lê (gravação cortada no meio, disco cheio) é uma
       chamada que existiu e cujo custo ninguém sabe: conta, e o total vira
       piso — não some (revisão do PR #162) */
    try { j = JSON.parse(l); } catch (e) { r.ilegiveis++; return; }
    r.chamadas++;
    var et = r.porEtapa[j.etapa] || (r.porEtapa[j.etapa] = { chamadas: 0, usd: 0 });
    var mo = r.porModelo[j.modelo || "?"] || (r.porModelo[j.modelo || "?"] = { chamadas: 0, usd: 0 });
    et.chamadas++; mo.chamadas++;
    if (typeof j.usd === "number") {
      r.comValor++; r.usd += j.usd; et.usd += j.usd; mo.usd += j.usd;
    } else {
      r.semValor++;
    }
  });
  try {
    r.perdidos = fs.readFileSync(path.join(dirDe(raiz), limpar(busca) + ".perdidos"), "utf8").split("\n").filter(Boolean).length;
  } catch (e) { r.perdidos = 0; if (e.code !== "ENOENT") r.erroLeitura = r.erroLeitura || e.code || "erro"; }
  if (!r.chamadas && !r.ilegiveis && !r.perdidos && !r.erroLeitura) return null;
  r.usd = Math.round(r.usd * 10000) / 10000;
  Object.keys(r.porEtapa).forEach(function (k) { r.porEtapa[k].usd = Math.round(r.porEtapa[k].usd * 10000) / 10000; });
  Object.keys(r.porModelo).forEach(function (k) { r.porModelo[k].usd = Math.round(r.porModelo[k].usd * 10000) / 10000; });
  return r;
}

/* QUANTO A PRÓXIMA CHAMADA DEVE CUSTAR (rodada 2 dos cortes, 13/11/2026).
   O teto conferia só o gasto ATÉ AGORA, e o custo de uma chamada só se sabe
   quando ela termina: na pesquisa pequena de 13/11 a última chamada (leitura
   de opção, US$ 0,20) começou com US$ 0,72 gastos de um teto de US$ 0,75 e
   fechou em US$ 0,924. Agora o teto soma a ESTIMATIVA da próxima.

   A estimativa é a MAIOR chamada já registrada nesta busca com a mesma etapa e
   o mesmo modelo (lote de 8 fotos custa mais que lote de 2: o maior é o lado
   seguro); sem nenhuma, um valor de partida por família de modelo, medido em
   13/11 e arredondado para cima. Outra etapa não serve de estimativa: a ficha
   de um modelo não diz quanto custa a foto dele. Modelo desconhecido parte do
   valor do mais caro. */
var PARTIDA_USD = [
  [/haiku/i, 0.01],
  [/sonnet/i, 0.05],
  [/fable|opus/i, 0.50]
];
var PARTIDA_DESCONHECIDO = 0.50;
function estimar(busca, etapa, modelo, raiz) {
  var txt = "";
  try { txt = fs.readFileSync(path.join(dirDe(raiz), limpar(busca) + ".jsonl"), "utf8"); } catch (e) { txt = ""; }
  var maior = 0;
  txt.split(NL_).forEach(function (l) {
    if (!l.trim()) return;
    var j; try { j = JSON.parse(l); } catch (e) { return; }
    if (typeof j.usd !== "number" || j.modelo !== modelo || j.etapa !== (etapa || "sem-etapa")) return;
    if (j.usd > maior) maior = j.usd;
  });
  if (maior > 0) return { usd: maior, por: "maior chamada desta etapa nesta busca" };
  /* JOOM_TETO_PARTIDA_USD troca o valor de partida de todos os modelos (as
     travas usam, com o CLI falso; quem sabe quanto a sua conta cobra também) */
  var fixo = require("./regras.js").comoNumero(String(process.env.JOOM_TETO_PARTIDA_USD || "").trim().replace(",", "."));
  if (fixo !== null && fixo >= 0 && String(process.env.JOOM_TETO_PARTIDA_USD || "").trim() !== "") {
    return { usd: fixo, por: "valor de partida informado (JOOM_TETO_PARTIDA_USD)" };
  }
  var p = PARTIDA_USD.filter(function (x) { return x[0].test(String(modelo || "")); })[0];
  return { usd: p ? p[1] : PARTIDA_DESCONHECIDO, por: "valor de partida do modelo" };
}
var NL_ = String.fromCharCode(10);

/* A frase da tela e do log. Sem chamada nenhuma: null (quem mostra não
   mostra nada — busca sem IA não "custou US$ 0,00", ela não usou IA). */
function frase(soma) {
  if (!soma || (!soma.chamadas && !soma.ilegiveis && !soma.perdidos && !soma.erroLeitura)) return null;
  /* o código do sistema (EACCES, EIO) fica em soma.erroLeitura, para quem
     diagnostica; a frase vai para a tela e não leva código técnico */
  if (soma.erroLeitura && !soma.chamadas) return "não foi possível ler quanto a IA desta busca custou";
  var faltam = [];
  if (soma.semValor) faltam.push(soma.semValor + " sem valor informado");
  if (soma.erroLeitura) faltam.push("parte do registro não pôde ser lida");
  if (soma.perdidos) faltam.push(soma.perdidos + " que não pôde" + (soma.perdidos === 1 ? "" : "ram") + " ser registrada" + (soma.perdidos === 1 ? "" : "s"));
  if (soma.ilegiveis) faltam.push(soma.ilegiveis + " registro" + (soma.ilegiveis === 1 ? "" : "s") + " ilegível" + (soma.ilegiveis === 1 ? "" : "is"));
  var valor = "US$ " + soma.usd.toFixed(soma.usd < 1 ? 3 : 2).replace(".", ",");
  var n = soma.chamadas + (soma.ilegiveis || 0) + (soma.perdidos || 0);
  return "esta busca custou ~" + valor + " de IA em " + n + " chamada" +
    (n === 1 ? "" : "s") +
    (faltam.length ? " (" + faltam.join(", ") + ": o total é no mínimo isso)" : "");
}

/* O CUSTO CHEGA À TELA MESMO SEM REMONTAR O PAINEL (revisão do PR #162,
   rodada 4). O conferir-ficha.js não remonta o painel quando a conferência
   não gerou veredito novo (controle que falhou em todos, nenhum finalista) —
   e é certo não remontar: remontar no vazio já apagou um estudo inteiro. Mas
   a IA foi paga, e a frase "custou ~X" tem de aparecer. Aqui só o campo
   `custoIA` do data.js é trocado, e só se o painel é DESTA busca; o resto do
   arquivo fica byte a byte. Devolve true se atualizou. */
function atualizarNoPainel(raiz) {
  raiz = raiz || RAIZ;
  try {
    var arq = path.join(raiz, "data.js");
    var txt = fs.readFileSync(arq, "utf8");
    var marca = "window.JOOM_DATA = ";
    var i = txt.indexOf(marca);
    if (i < 0) return false;
    var corpo = txt.slice(i + marca.length).replace(/;\s*$/, "");
    var dados = JSON.parse(corpo);
    var busca = buscaAtual(raiz);
    if (!dados || String(dados.pedido || "") !== busca) return false;
    var soma = somar(busca, raiz);
    dados.custoIA = soma ? { usd: soma.usd, chamadas: soma.chamadas, semValor: soma.semValor,
      porEtapa: soma.porEtapa, frase: frase(soma) } : null;
    fs.writeFileSync(arq, txt.slice(0, i) + marca + JSON.stringify(dados, null, 2) + ";\n", "utf8");
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = {
  atualizarNoPainel: atualizarNoPainel,
  registrar: registrar,
  somar: somar,
  frase: frase,
  buscaAtual: buscaAtual,
  tokensDe: tokensDe,
  estimar: estimar,
  falhasDeRegistro: function () { return falhas; },
  dirDe: dirDe
};
