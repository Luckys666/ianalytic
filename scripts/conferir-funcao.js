/* ============================================================
   conferir-funcao.js — conferencia FUNCIONAL, sincrona (<1ms/produto)

   A busca por imagem da JoomPro acha a FORMA, mas mistura FUNCOES:
   uma foto de caixa de som formato Fusca traz tambem miniatura de carro
   e enfeite; um eixo flexivel traz cabos e conectores. A funcao esta no
   TITULO — e o coleta.js ja o coleta. Aqui cruzamos o titulo do ALVO
   (anuncio MeLi, em resultados/<id>.json .nome) com o titulo de cada
   fornecedor da JoomPro e cortamos o que e de OUTRO produto.

   Substitui a parte lenta da conferencia (folhas + 22 subagentes, 12 min)
   por uma passada de texto. E a metade SINCRONA do hibrido: decide na
   hora; o refinar-funcao.js passa o Haiku nos "indefinido"/"contexto"
   depois, sem travar os 20 s.

       node scripts/conferir-funcao.js [MLB... [MLB...] | resultados/<id>.json | --todos]

   Entra/Sai: resultados/<id>.json  (le e reescreve, adicionando campos)

   Contrato NOVO em cada candidato (so ADICIONA, nao quebra quem le hoje):
     c.funcao   "exato" | "contexto" | "indefinido" | "lixo"
     c.cortado  true quando funcao==="lixo" (o painel esconde, a conta ignora)
   E no topo do resultado:
     r.conferenciaFuncao  { alvo, quando, contagem, versaoLexico }

   Doutrina: CORTA de vez o lixo (pedido do cliente), mas NAO remove do
   arquivo — deixa c.cortado=true para auditoria. "Medir o que um filtro
   corta, nao quanto" e regra do projeto. Nunca corta match: o lexico so marca
   "lixo" quem tem familia claramente diferente E nenhum sinal de funcao.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var L = require("./funcao-lexico.js");

var VERSAO = "lexico-1";
var RAIZ = path.join(__dirname, "..");
var SAIDA = path.join(RAIZ, "dados", "resultados");

function log(m) {
  console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m);
}
function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

/* progresso do painel — mesmo padrao do coleta.js (nunca derruba a esteira) */
function marcarEtapa(chave, detalhe) {
  try {
    require("child_process").execFileSync(
      process.execPath, [path.join(__dirname, "etapa.js"), chave, detalhe],
      { stdio: "ignore" });
  } catch (e) { /* cosmetico */ }
}

/* ordem de exibicao por classe (o painel usa; nao reordena o array aqui
   para nao mexer nos c.indice que a folha de contato usa) */
/* exato = mesmo produto/spec · variacao = mesmo tipo, tamanho/detalhe difere
   (entra como alternativa) · indefinido = LLM decide · lixo = funcao diferente */
var RANK = { exato: 0, variacao: 1, indefinido: 2, lixo: 3 };

function conferirArquivo(arq) {
  var r = lerJson(arq);
  var alvo = r.nome || "";
  if (!alvo) { log("SEM alvo (r.nome) em " + path.basename(arq) + " — pulado"); return null; }

  var contagem = { exato: 0, variacao: 0, indefinido: 0, lixo: 0, tema: 0 };
  (r.candidatos || []).forEach(function (c) {
    /* O CORTE DO TEMA SOBREVIVE A ESTA REEXECUÇÃO (01/10/2026).
       Na esteira o tema roda DEPOIS do léxico (coleta.js), e grava o corte nos
       mesmos campos (`funcao`, `cortado`) mais `temaOk: false`. Este script
       reescrevia os dois campos de todo candidato — e o conferir-tema.js, numa
       rodada seguinte, pula quem já tem `temaOk === false`. Resultado: rodar o
       léxico à mão, que é o comando que o manual oferece para refazer a
       conferência, desfazia o tema para sempre. Medido na busca real "disco de
       corte": 985 cortes do tema, 946 desfeitos por um `--todos`.
       Rodar duas vezes tem de dar o mesmo que rodar uma (testar-reexecucao). */
    if (c.temaOk === false) {
      c.funcao = "lixo";
      c.cortado = true;
      c.rankFuncao = RANK.lixo;
      contagem.tema++;
      return;
    }
    var classe = L.classificar(alvo, c.titulo);
    c.funcao = classe;
    c.cortado = classe === "lixo";
    c.rankFuncao = RANK[classe];
    contagem[classe]++;
  });

  r.conferenciaFuncao = {
    alvo: alvo,
    quando: new Date().toISOString(),
    versaoLexico: VERSAO,
    contagem: contagem,
    /* quantos ficaram para o LLM decidir (refinar-funcao.js) */
    pendenteLLM: contagem.indefinido + contagem.variacao
  };

  fs.writeFileSync(arq, JSON.stringify(r, null, 2), "utf8");
  return { id: r.id, contagem: contagem, total: (r.candidatos || []).length };
}

/* ─────────────  execucao  ───────────── */
(function () {
  var args = process.argv.slice(2);
  var arquivos;
  if (!args.length || args.indexOf("--todos") >= 0) {
    arquivos = fs.readdirSync(SAIDA)
      .filter(function (n) { return /\.json$/.test(n); })
      .map(function (n) { return path.join(SAIDA, n); });
  } else {
    /* aceita 1+ ids (MLB...) — cada um vira resultados/<id>.json — ou caminhos
       diretos. A coleta passa so os ids DESTE run (nao --todos, que reprocessaria
       as buscas antigas). A chamada manual de 1 arquivo continua valendo. */
    arquivos = args.map(function (a) {
      return /^MLB/i.test(a) ? path.join(SAIDA, a + ".json") : path.resolve(RAIZ, a);
    });
  }

  marcarEtapa("identidade", "conferencia funcional (lexico)");
  var t0 = Date.now();
  var totCort = 0, totCand = 0, feitos = 0;

  arquivos.forEach(function (arq) {
    if (!fs.existsSync(arq)) { log("nao existe: " + arq); return; }
    var r;
    try { r = conferirArquivo(arq); }
    catch (e) { log("ERRO em " + path.basename(arq) + ": " + e.message); return; }
    if (!r) return;
    feitos++;
    totCort += r.contagem.lixo;
    totCand += r.total;
    log(r.id + " · " + r.total + " cand · " +
      r.contagem.exato + " exato · " + r.contagem.variacao + " variacao · " +
      r.contagem.indefinido + " p/LLM · " + r.contagem.lixo + " LIXO cortado" +
      (r.contagem.tema ? " · " + r.contagem.tema + " já fora pelo tema (mantidos)" : ""));
  });

  var seg = ((Date.now() - t0) / 1000).toFixed(2);
  marcarEtapa("identidade",
    totCort + " lixo cortado de " + totCand + " · " + feitos + " produtos · " + seg + "s");
  log("pronto em " + seg + "s · " + feitos + " produtos · " +
    totCort + " de " + totCand + " candidatos cortados como lixo");
  /* NÃO aponte para refinar-funcao.js (LEGADO — Haiku, DESFAZ o Fable). Os
     "indefinido" vão para a VISÃO Fable (refinar-visao.js), que a coleta já
     dispara em background. */
  log("os indefinidos vão para a VISÃO Fable (refinar-visao.js) — a coleta dispara em background");
})();
