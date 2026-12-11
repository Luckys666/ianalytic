/* ============================================================
   testar-banco.js — TRAVA: o arquivo é para sempre

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   A base é append-only: o que não entra nela não volta nunca, e o que entra
   errado fica errado para sempre. Quatro defeitos achados na revisão de
   16/08/2026, todos silenciosos:

     · o append não conferia se a linha anterior tinha terminado, então uma
       queda de energia custava DOIS registros: o truncado e o correto escrito
       dias depois, grudado nele;
     · era o único leitor de estado do projeto que não tirava o BOM — bastava
       abrir o .jsonl no Bloco de Notas e salvar para o registro mais antigo
       sumir (e, se fosse uma exclusão, o item apagado reaparecer);
     · o copiador de fornecedor guardava 8 dos 16 campos, perdendo `moqValor`,
       `multiplicador`, `entrega`, `naoConferido` e `funcao` — que a tela do
       histórico renderiza;
     · `|| 0` gravava "não medido" como "medido zero" nos três campos que
       decidem uma palavra.

   Tudo aqui roda numa base descartável (JOOM_BASE_DIR).

       node scripts/testar-banco.js
   ============================================================ */

var fs = require("fs");
var path = require("path");

var pastaTestes = path.resolve(process.env.JOOM_TESTES_DIR || path.join(__dirname, "..", "dados", "testes"));
var trabalho = path.join(pastaTestes, "banco", new Date().toISOString().slice(0, 10));
fs.mkdirSync(trabalho, { recursive: true });
var tmp = fs.mkdtempSync(path.join(trabalho, "caso-"));
process.env.JOOM_BASE_DIR = path.join(tmp, "base");     /* ANTES do require */

var Banco = require("../nucleo/banco.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function limparBase() {
  if (!path.resolve(process.env.JOOM_BASE_DIR).startsWith(path.resolve(tmp) + path.sep)) throw new Error("base temporária fora da área de teste");
  try { fs.rmSync(process.env.JOOM_BASE_DIR, { recursive: true, force: true }); } catch (e) {}
  fs.mkdirSync(process.env.JOOM_BASE_DIR, { recursive: true });
}

function pesquisaCom(palavras) {
  return { nicho: "semi joias", fonte: "joompulse", palavras: palavras };
}

try {
  console.log("\nlinha truncada — a queda de energia não pode levar o registro seguinte");

  limparBase();
  /* Exatamente o que sobra de um append interrompido: JSON pela metade e SEM
     quebra de linha no fim. */
  fs.writeFileSync(Banco.ARQ_PALAVRAS, '{"quando":"2026-08-15T10:00:00.000Z","palav', "utf8");

  Banco.salvarPesquisa(pesquisaCom([{ palavra: "berloque separador", vendedores: 12, gmvMes: 4000, produtos: 30 }]));

  var falhaParcial = null;
  try { Banco.listarPalavras(); } catch (e) { falhaParcial = e.code; }
  conferir("linha truncada não publica uma base parcial como completa", falhaParcial, "BASE_INCOMPLETA");
  var apos = fs.readFileSync(Banco.ARQ_PALAVRAS, "utf8").split("\n").filter(Boolean).flatMap(function (linha) {
    try { return [JSON.parse(linha)]; } catch (e) { return []; }
  });
  conferir("o registro novo sobreviveu ao pedaço truncado", apos.length, 1);
  conferir("e é o certo", apos[0] && apos[0].palavra, "berloque separador");

  console.log("\ntruncamento não pode impedir nenhuma busca futura");
  [Banco.ARQ_BUSCAS, Banco.ARQ_EXCLUSOES].forEach(function (arquivo) {
    limparBase();
    var anterior = Banco.salvarBusca({ pedido: "pedido-antigo", consulta: "antigo", achados: [] });
    Banco.excluir("busca", anterior.quando, null, "exclusão válida precisa continuar valendo");
    fs.appendFileSync(arquivo, "{truncado", "utf8");
    var original = fs.readFileSync(arquivo, "utf8"), falhou = false;
    try {
      Banco.salvarBusca({ pedido: "pedido-novo-1", consulta: "nova 1", achados: [] });
      Banco.salvarBusca({ pedido: "pedido-novo-2", consulta: "nova 2", achados: [] });
    } catch (e) { falhou = true; }
    conferir(path.basename(arquivo) + ": novas buscas continuam sendo gravadas", falhou, false);
    conferir("nenhum byte antigo foi descartado", fs.readFileSync(arquivo, "utf8").startsWith(original), true);
    var legiveis = fs.readFileSync(Banco.ARQ_BUSCAS, "utf8").split("\n").flatMap(function (linha) {
      try { return [JSON.parse(linha)]; } catch (e) { return []; }
    });
    conferir("as duas novas buscas chegaram ao disco", legiveis.filter(function (b) { return /^pedido-novo/.test(b.pedido); }).length, 2);
    var publica;
    try { Banco.listarBuscas(); } catch (e) { publica = e; }
    conferir("a leitura pública continua declarando base incompleta", publica && publica.code, "BASE_INCOMPLETA");
    conferir("o erro identifica o arquivo", publica && publica.arquivo, "dados/base/" + path.basename(arquivo));
    conferir("o erro orienta recuperação sem apagar", /cópia.*corrigir ou recuperar/.test(publica && publica.orientacao || ""), true);
    var excluida = Banco.salvarBusca({ pedido: "pedido-antigo", consulta: "não pode reaparecer", achados: [] });
    conferir("remontar mantém a exclusão válida anterior", excluida.naoGravada, true);
  });

  console.log("\nBOM — abrir o arquivo no Bloco de Notas não pode apagar registro");

  limparBase();
  Banco.salvarPesquisa(pesquisaCom([{ palavra: "berloque coracao", vendedores: 5, gmvMes: 900, produtos: 8 }]));
  /* É o que o Bloco de Notas e o Set-Content gravam neste sistema. */
  var comBom = "﻿" + fs.readFileSync(Banco.ARQ_PALAVRAS, "utf8");
  fs.writeFileSync(Banco.ARQ_PALAVRAS, comBom, "utf8");

  var lidas = Banco.listarPalavras();
  conferir("a primeira linha sobrevive ao BOM", lidas.length, 1);
  conferir("e chega inteira", lidas[0] && lidas[0].palavra, "berloque coracao");

  console.log("\nnão medido ≠ medido zero");

  limparBase();
  Banco.salvarPesquisa(pesquisaCom([
    { palavra: "com tudo medido", vendedores: 10, gmvMes: 5000, produtos: 40, vendasMes: 100 },
    { palavra: "sem medicao", vendasMes: 100 }     /* JoomPulse não devolveu os três */
  ]));

  var lista = Banco.listarPalavras();
  var medida = lista.filter(function (p) { return p.palavra === "com tudo medido"; })[0] || {};
  var crua = lista.filter(function (p) { return p.palavra === "sem medicao"; })[0] || {};

  conferir("medida · vendedores", medida.vendedores, 10);
  conferir("medida · GMV por vendedor", medida.gmvPorVendedor, 500);
  conferir("NÃO medida · vendedores é null, não 0", crua.vendedores, null);
  conferir("NÃO medida · gmvMes é null, não 0", crua.gmvMes, null);
  conferir("NÃO medida · produtos é null, não 0", crua.produtos, null);
  conferir("NÃO medida · GMV por vendedor não é inventado", crua.gmvPorVendedor, null);
  conferir("NÃO medida · vendas por produto não é inventado", crua.vendasPorProduto, null);

  console.log("\no fornecedor arquivado tem o que a tela mostra");

  limparBase();
  var fornecedor = {
    valor: 4.32, multiplicador: 2, entrega: 1, custoEfetivo: 8.64,
    moqUn: 600, moqValor: 1626, naoConferido: false, funcao: "exato",
    imagem: "img", url: "u", variante: "TFS0006", conferencia: null
  };
  Banco.salvarBusca({
    pedido: "20260816-120000",
    consulta: "berloque separador",
    achados: [{
      id: "MLB123456789", nome: "Berloque Separador Prata 925",
      venda: { preco: 59, comissaoPct: 14, visitas30d: 300 },
      custo: { fornecedores: [fornecedor], descartados: [], exigencias: [] }
    }]
  });

  var buscas = Banco.listarBuscas();
  conferir("a busca foi arquivada", buscas.length, 1);
  var produtos = Banco.produtosDaBusca(buscas[0].quando);
  conferir("com o produto", produtos.length, 1);

  var d = (produtos[0] || {}).destaque || {};
  conferir("destaque · custoEfetivo", d.custoEfetivo, 8.64);
  /* Os cinco que sumiam: */
  conferir("destaque · moqValor (a entrada mínima em R$)", d.moqValor, 1626);
  conferir("destaque · multiplicador", d.multiplicador, 2);
  conferir("destaque · entrega", d.entrega, 1);
  conferir("destaque · naoConferido", d.naoConferido, false);
  conferir("destaque · funcao", d.funcao, "exato");

  var snap = Banco.snapshotDoProduto("MLB123456789", buscas[0].quando) || {};
  var sf = (snap.fornecedores || [])[0] || {};
  conferir("snapshot · moqValor", sf.moqValor, 1626);
  conferir("snapshot · multiplicador", sf.multiplicador, 2);
  conferir("snapshot · funcao", sf.funcao, "exato");
  var arqSnapshot = path.join(path.dirname(Banco.ARQ_PRODUTOS), "snapshots", "MLB123456789.jsonl");
  fs.appendFileSync(arqSnapshot, "{snapshot-truncado", "utf8");
  var snapshotAntes = fs.readFileSync(arqSnapshot, "utf8");
  Banco.salvarBusca({ pedido: "pedido-depois-snapshot-truncado", achados: [{
    id: "MLB123456789", venda: { preco: 59 }, custo: { fornecedores: [fornecedor] }
  }] });
  var snapshotDepois = fs.readFileSync(arqSnapshot, "utf8");
  conferir("snapshot truncado é preservado", snapshotDepois.startsWith(snapshotAntes), true);
  var snapshotsLegiveis = snapshotDepois.split("\n").flatMap(function (linha) {
    try { return [JSON.parse(linha)]; } catch (e) { return []; }
  });
  conferir("append fecha a linha truncada e preserva o snapshot seguinte", snapshotsLegiveis.length, 2);
  var falhaSnapshot;
  try { Banco.snapshotDoProduto("MLB123456789"); } catch (e) { falhaSnapshot = e; }
  conferir("snapshot parcial não aparece como detalhe completo", falhaSnapshot && falhaSnapshot.code, "BASE_INCOMPLETA");
} finally {
  if (!path.resolve(tmp).startsWith(trabalho + path.sep) || !path.resolve(trabalho).startsWith(pastaTestes + path.sep) || !path.basename(tmp).startsWith("caso-")) throw new Error("pasta temporária fora da área de teste");
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("O que não entra na base append-only não volta nunca.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · o arquivo guarda o que a tela precisa.");
