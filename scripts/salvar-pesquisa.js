/* ============================================================
   salvar-pesquisa.js — a pesquisa de palavras entra na base

       node scripts/salvar-pesquisa.js <arquivo.json>   # grava uma rodada
       node scripts/salvar-pesquisa.js --listar         # ranking do que já entrou
       node scripts/salvar-pesquisa.js --listar <termo> # histórico de uma palavra

   POR QUE ISTO É UM SCRIPT E NÃO UMA ETAPA DA ESTEIRA

   A pesquisa de palavra sai de uma conversa com o MCP da JoomPulse, e essa
   curadoria é do agente com o usuário olhando: numa pesquisa por "pulseira"
   entram pulseiras de smartwatch, e decidir quais palavras valem é julgamento.
   O que dá para automatizar é o registro: o agente mede, decide, e este script
   grava sempre com os mesmos campos, para que a rodada de hoje possa ser
   comparada com a de daqui a três meses.

   (Este comentário dizia que era "a mesma razão pela qual o CLAUDE.md diz que
   o resultado do MCP não se automatiza". A frase saiu do CLAUDE.md, e a
   afirmação deixou de valer para a BUSCA em 11/08/2026: desde então o retorno
   do cubo vai ao disco por script — buscar.js e montar-meli-do-mcp.js —, sem
   modelo no caminho. O que continua de pé lá é outra coisa: filtro automático
   de RELEVÂNCIA recontamina a busca.)

   O QUE ELE NÃO SABE

   Rentabilidade. Os números aqui são de DEMANDA (venda estimada, preço,
   concorrência) — o custo do fornecedor vem da JoomPro, na esteira. Por isso o
   veredito máximo de uma palavra é "testar", nunca "aprovada": quem aprova é a
   margem, depois que a esteira rodou.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var banco = require("../nucleo/banco.js");

var arg = process.argv[2];

function brl(v) {
  if (v == null) return "—";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function num(v) {
  if (v == null) return "—";
  return v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

/* ------------------------------------------------------------- listar */

if (arg === "--listar") {
  try {
  var termo = process.argv[3];

  if (termo) {
    var historico = banco.listarPalavras({ palavra: termo });
    if (!historico.length) {
      console.log('nenhuma medição para "' + termo + '" na base.');
      process.exit(0);
    }
    console.log('histórico de "' + termo + '":\n');
    historico
      .slice()
      .sort(function (a, b) { return String(a.quando).localeCompare(String(b.quando)); })
      .forEach(function (p) {
        console.log("  " + p.quando + "  " + p.palavra +
          "  gmv/vendedor " + brl(p.gmvPorVendedor) +
          "  ticket " + brl(p.ticket) +
          "  " + (p.veredito || "—"));
      });
    process.exit(0);
  }

  var palavras = banco.listarPalavras({});
  if (!palavras.length) {
    console.log("a base ainda não tem pesquisa de palavra.");
    console.log("grave uma com: node scripts/salvar-pesquisa.js <arquivo.json>");
    process.exit(0);
  }

  console.log("palavras na base, por GMV que sobra para cada vendedor:\n");
  console.log("  " + "palavra".padEnd(24) + "gmv/vend.".padStart(12) +
    "  " + "gmv/mês".padStart(14) + "  " + "vend.".padStart(7) +
    "  " + "ticket".padStart(10) + "  veredito");
  palavras.forEach(function (p) {
    console.log("  " + String(p.palavra).padEnd(24) +
      brl(p.gmvPorVendedor).padStart(12) + "  " +
      brl(p.gmvMes).padStart(14) + "  " +
      num(p.vendedores).padStart(7) + "  " +
      brl(p.ticket).padStart(10) + "  " +
      (p.veredito || "—") + (p.importavel === false ? " (não importável)" : ""));
  });

  var r = banco.resumo();
  console.log("\n" + r.medicoesDePalavra + " medição(ões) · " +
    r.palavrasDistintas + " palavra(s) distinta(s) · " +
    r.pesquisas + " rodada(s) · em " + r.onde);
  process.exit(0);
  } catch (e) {
    console.error("Não foi possível ler a pesquisa inteira: " + e.message);
    process.exit(1);
  }
}

/* -------------------------------------------------------------- gravar */

if (!arg) {
  console.log("uso: node scripts/salvar-pesquisa.js <arquivo.json>");
  console.log("     node scripts/salvar-pesquisa.js --listar [termo]");
  process.exit(1);
}

var caminho = path.isAbsolute(arg) ? arg : path.join(process.cwd(), arg);
var pesquisa;
try {
  pesquisa = JSON.parse(fs.readFileSync(caminho, "utf8").replace(/^﻿/, ""));
} catch (e) {
  console.log("não consegui ler " + caminho + ": " + (e.message || e));
  process.exit(1);
}

if (!pesquisa.palavras || !pesquisa.palavras.length) {
  console.log("o arquivo não tem `palavras` — nada a gravar.");
  process.exit(1);
}

/* Palavra sem vendedores viraria divisão por zero em gmvPorVendedor e sairia
   como null, o que se confunde com "não medido". Melhor recusar na entrada. */
var semDados = pesquisa.palavras.filter(function (p) {
  return !p.palavra || p.vendedores == null || p.gmvMes == null;
});
if (semDados.length) {
  console.log("recusado: " + semDados.length + " palavra(s) sem `palavra`, `vendedores` ou `gmvMes`.");
  semDados.forEach(function (p) { console.log("  · " + (p.palavra || "(sem nome)")); });
  process.exit(1);
}

var salvo = banco.salvarPesquisa(pesquisa);

console.log("gravado em " + path.dirname(banco.ARQ_PESQUISAS) + ":");
console.log("  nicho      " + salvo.nicho);
console.log("  categoria  " + salvo.categoriaNome + " (" + salvo.categoriaId + ")");
console.log("  fonte      " + salvo.fonte);
console.log("  analisadas " + salvo.analisadas + " palavra(s), " + salvo.aprovadas + " para testar na esteira");
console.log("\nveja o ranking com: node scripts/salvar-pesquisa.js --listar");
