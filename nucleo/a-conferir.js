/* ============================================================
   a-conferir.js — QUAIS produtos a conferência das fotos vai julgar

   Um lugar só para duas perguntas que tinham duas respostas:
     · o painel: "Conferir as fotos dos N produtos" (o número do botão);
     · a tarefa `conferir-ficha`, que o botão dispara: quais ids ela confere.

   POR QUE ISTO É UM ARQUIVO
   Na busca real de 02/10/2026 (T28) o botão dizia "29 produtos", e a tarefa
   escreveu a ficha dos 60 produtos da busca e conferiu as 122 fichas do
   dados/fila/fichas.json — inclusive uma de uma busca ANTIGA, que foi
   re-julgada (47 candidatos, ~7 chamadas ao modelo) sem ninguém pedir. O
   botão contava pelo painel (data.js); a tarefa, sem ids, contava pelo disco.
   Cada um certo na própria pergunta, e a pessoa pagando pela diferença.

   Agora os dois perguntam aqui: o painel para escrever o número, a tarefa para
   escolher os ids. O que é contado é o que roda.

   O QUE ENTRA
   Os produtos que o painel MOSTRA (os cards e os cortados pelo portão da
   identidade, `semIdentidade`) e que ainda não têm veredito da comparação de
   fotos — nenhum fornecedor com `visaoMatch` decidido, e nenhum descartado por
   ela (`descartadosPorVisao`).

   Uso (Node e navegador; no painel, carregado antes do app.js):

       AConferir.aConferir(dadosDoPainel)
       → null (painel sem produto) ou { total, julgados, faltam, ids }
         com faltam === ids.length, sempre

       AConferir.doDisco(raiz)      (só no Node) → o mesmo, lendo o data.js
   ============================================================ */

(function (raiz) {
  "use strict";

  function julgado(a) {
    var custo = (a && a.custo) || {};
    var forn = custo.fornecedores || [];
    var temVeredito = forn.some(function (f) { return f.visaoMatch === true || f.visaoMatch === false; });
    /* descartadosPorVisao conta quem a comparação REPROVOU: se existe, ela
       rodou neste produto mesmo que nenhum aprovado tenha sobrado. */
    return !!(temVeredito || custo.descartadosPorVisao);
  }

  function aConferir(dados) {
    if (!dados) return null;
    var lista = (Array.isArray(dados.achados) ? dados.achados : [])
      .concat(Array.isArray(dados.semIdentidade) ? dados.semIdentidade : []);
    /* um id por produto: o mesmo anúncio não pode contar duas vezes no botão
       e ser conferido uma vez só */
    var vistos = {}, unicos = [];
    lista.forEach(function (a) {
      if (!a || !a.id || vistos[a.id]) return;
      vistos[a.id] = true;
      unicos.push(a);
    });
    if (!unicos.length) return null;
    var ids = unicos.filter(function (a) { return !julgado(a); }).map(function (a) { return a.id; });
    return { total: unicos.length, julgados: unicos.length - ids.length, faltam: ids.length, ids: ids };
  }

  var AConferir = { aConferir: aConferir, julgado: julgado };

  if (typeof module !== "undefined" && module.exports) {
    /* O data.js é um script do navegador (`window.JOOM_DATA = …`): no Node ele
       roda numa caixa com um `window` de mentira, como o server.js já faz. */
    AConferir.doDisco = function (pasta) {
      var fs = require("fs");
      var path = require("path");
      try {
        var caixa = {};
        new Function("window", fs.readFileSync(path.join(pasta, "data.js"), "utf8"))(caixa);
        return aConferir(caixa.JOOM_DATA || null);
      } catch (e) {
        return null;
      }
    };
    module.exports = AConferir;
  } else {
    raiz.AConferir = AConferir;
  }
})(typeof window !== "undefined" ? window : this);
