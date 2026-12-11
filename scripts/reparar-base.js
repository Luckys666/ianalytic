/* ============================================================
   reparar-base.js — completa observações que foram gravadas incompletas

       node scripts/reparar-base.js            # mostra o que faria
       node scripts/reparar-base.js --aplicar  # grava

   POR QUE ISTO EXISTE
   Até 09/08/2026 o `nucleo/banco.js` arquivava, por produto, o NÚMERO de
   fornecedores e nenhuma imagem — nem a foto do anúncio, nem a do fornecedor.
   E gravava `margemContribuicaoPct` lendo um campo que o payload do painel
   nunca teve, então toda linha saiu com margem `null`. Resultado: o histórico
   respondia "quanto custava" e não respondia "era mesmo o meu produto?", que é
   a pergunta que se faz ao reabrir uma busca — ainda mais depois de a
   conferência de identidade de 09/08 dar 2 aprovados em 36.

   O bug está corrigido para as próximas buscas. Este script cuida do passado.

   DE ONDE SAI CADA COISA — NADA É INVENTADO
     imagem do anúncio  → dados/fila/jobs.json (a foto que foi para a busca)
     fornecedor         → dados/resultados/<id>.json (imagem, url, veredito da visão)
     margem             → nucleo/calculo-ml.js, sobre o preço e o custo que JÁ
                          estão na linha, com a comissão REAL do anúncio quando
                          dados/fila/comissoes.json a tem
   O que não tiver fonte fica `null`. Preencher com estimativa aqui seria o
   mesmo erro do multiplicador de kit: número plausível e falso é pior que
   campo vazio, porque ninguém desconfia dele.

   REESCREVER UM ARQUIVO APPEND-ONLY?
   Sim, e com cuidado: faz backup antes, só ACRESCENTA campo que está faltando
   (nunca sobrescreve valor existente) e carimba `reparadoEm` na linha mexida,
   para quem ler depois saber que aquele campo não veio do dia da medição.
   Isto é conserto de registro incompleto, não reescrita de história — e é
   pontual: rodou uma vez, não precisa de novo.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var APLICAR = process.argv.indexOf("--aplicar") >= 0;

var ARQ = path.join(RAIZ, "dados", "base", "produtos.jsonl");
var CalculoML = require("../nucleo/calculo-ml.js");
var ContaDoProduto = require("../nucleo/conta-do-produto.js");

function lerJson(p, padrao) {
  try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }
  catch (e) { return padrao; }
}

if (!fs.existsSync(ARQ)) {
  console.log("não há base para reparar (" + path.relative(RAIZ, ARQ) + ").");
  process.exit(0);
}

/* ---- as fontes ---- */

/* foto do anúncio: o jobs.json é o que a coleta mandou para a busca por imagem */
var fotoDoAnuncio = {};
var jobs = lerJson(path.join(RAIZ, "dados", "fila", "jobs.json"), []);
(Array.isArray(jobs) ? jobs : jobs.jobs || []).forEach(function (j) {
  var f = (j.fotos || [])[0];
  if (f) fotoDoAnuncio[j.id] = f;
});

/* fornecedores: o resultado da busca por imagem, com o veredito da visão */
function fornecedoresDe(id) {
  var res = lerJson(path.join(RAIZ, "dados", "resultados", id + ".json"), null);
  if (!res) return null;
  var vivos = (res.candidatos || []).filter(function (c) { return !c.cortado && c.img; });
  if (!vivos.length) return null;
  return vivos.map(function (c) {
    return {
      valor: c.valor != null ? c.valor : null,
      custoEfetivo: c.valor != null ? c.valor : null,
      imagem: c.img || null,
      url: c.url || null,
      variante: c.variante || null,
      moqUn: c.moqUn != null ? c.moqUn : null,
      visaoMatch: c.visaoMatch
    };
  });
}

var Custos = require("../nucleo/custos.js");
var custos = Custos.lerCustos();
var pesos = Custos.lerPesosInformados();
var comissoes = (lerJson(path.join(RAIZ, "dados", "fila", "comissoes.json"), {}) || {}).itens || {};

/* A MESMA conta do painel — inclusive a comissão real do anúncio. Se aqui
   usasse o percentual único, a coluna do histórico discordaria do card, e duas
   telas com números diferentes para a mesma coisa é pior que uma coluna vazia.

   A comissão é a DA LINHA (`comissaoPct`, medida na busca dela — o laço abaixo
   a completa a partir do comissoes.json antes de chegar aqui), que é a mesma
   que o cartão do Histórico lê. Até 01/10/2026 esta função lia só o
   comissoes.json, que é o da busca de AGORA: uma linha de busca antiga, com a
   comissão já guardada, saía com o padrão da memória. Os parâmetros vêm do
   nucleo/conta-do-produto.js, o mesmo do card e do relatório final. */
function margemDe(linha) {
  if (linha.precoVenda == null || ContaDoProduto.custoValido(linha.custoEfetivo) == null) return null;
  var cfg = ContaDoProduto.parametros(custos, ContaDoProduto.medidoDo(linha, pesos[linha.id])).cfg;
  return CalculoML.avaliar(linha.precoVenda, linha.custoEfetivo, cfg).margemContribuicaoPct;
}

/* ---- o reparo ---- */

var linhas = fs.readFileSync(ARQ, "utf8").split("\n");
var conta = { total: 0, imagem: 0, fornecedores: 0, margem: 0, comissao: 0, semFonte: {} };
var saida = [];

linhas.forEach(function (linha) {
  if (!linha.trim()) { saida.push(linha); return; }
  var p;
  try { p = JSON.parse(linha); }
  catch (e) { saida.push(linha); return; }   /* linha corrompida: não mexe */

  conta.total++;
  var mexeu = false;

  if (p.imagem == null) {
    var foto = fotoDoAnuncio[p.id];
    if (foto) { p.imagem = foto; conta.imagem++; mexeu = true; }
    else conta.semFonte.imagem = (conta.semFonte.imagem || 0) + 1;
  }

  if (!p.fornecedoresLista) {
    var fs2 = fornecedoresDe(p.id);
    if (fs2) { p.fornecedoresLista = fs2; conta.fornecedores++; mexeu = true; }
    else conta.semFonte.fornecedores = (conta.semFonte.fornecedores || 0) + 1;
  }

  /* A COMISSÃO MEDIDA, para as linhas que a base guardou antes de 27/08/2026.
     Sem ela, o cartão do Histórico refaz a margem com o padrão da Memória de
     custos e chega a outro número — a mesma linha aparecia com 73,6% na
     tabela e 67,6% no cartão. Taxa de tabela so completa um registro com o
     mesmo preco usado na consulta: desconto de outra faixa nao cruza buscas.
     Sem fonte compativel (o arquivo de comissões nasce na
     busca e não acompanha o pacote), o campo fica
     de fora, e a falta continua honesta. */
  if (p.comissaoPct == null) {
    var cm = comissoes[p.id];
    if (cm && typeof cm.pct === "number" &&
        (cm.fonte !== "tabela-mercadolivre" || cm.precoBase === p.precoVenda)) {
      p.comissaoPct = cm.pct;
      p.comissaoOrigem = cm.fonte || null;
      p.comissaoTipo = cm.listingType || null;
      p.comissaoData = cm.dataTabela || null;
      p.comissaoAviso = cm.aviso || null;
      conta.comissao = (conta.comissao || 0) + 1; mexeu = true;
    } else conta.semFonte.comissao = (conta.semFonte.comissao || 0) + 1;
  }

  if (p.margemContribuicaoPct == null) {
    var m = margemDe(p);
    if (m != null && isFinite(m)) {
      p.margemContribuicaoPct = Math.round(m * 100) / 100;
      /* explícito: este número foi calculado depois, não medido no dia */
      p.margemRecalculada = true;
      conta.margem++; mexeu = true;
    } else conta.semFonte.margem = (conta.semFonte.margem || 0) + 1;
  }

  if (mexeu) p.reparadoEm = "2026-08-10";
  saida.push(JSON.stringify(p));
});

console.log("observações lidas: " + conta.total);
console.log("  imagem do anúncio a preencher: " + conta.imagem);
console.log("  fornecedores a preencher:      " + conta.fornecedores);
console.log("  margem a calcular:             " + conta.margem);
console.log("  comissão medida a copiar:      " + conta.comissao);
if (Object.keys(conta.semFonte).length) {
  console.log("  sem fonte (ficam null): " + JSON.stringify(conta.semFonte));
}

if (!APLICAR) {
  console.log("\nnada gravado. rode com --aplicar para valer.");
  process.exit(0);
}

var bak = ARQ + ".antes-do-reparo";
fs.copyFileSync(ARQ, bak);
fs.writeFileSync(ARQ, saida.join("\n"), "utf8");
console.log("\ngravado. backup em " + path.relative(RAIZ, bak));
