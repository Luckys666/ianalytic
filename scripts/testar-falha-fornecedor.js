"use strict";
/* Executa a coleta e a montagem reais em uma cópia descartável, sem sessão ou rede. */
var assert = require("assert");
var fs = require("fs");
var path = require("path");
var cp = require("child_process");
var vm = require("vm");
var RAIZ = path.resolve(__dirname, "..");
var baseTestes = path.resolve(process.env.JOOM_TESTES_DIR || path.join(RAIZ, "dados", "testes"));
var trabalho = path.join(baseTestes, "falha-fornecedor", new Date().toISOString().slice(0, 10));
fs.mkdirSync(trabalho, { recursive: true });
var tmp = fs.mkdtempSync(path.join(trabalho, "falha-fornecedor-"));
process.env.JOOM_BASE_DIR = path.join(tmp, "dados", "base");
function gravar(nome, valor) {
  var arq = path.join(tmp, nome);
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, typeof valor === "string" ? valor : JSON.stringify(valor), "utf8");
}
function ler(nome) { return JSON.parse(fs.readFileSync(path.join(tmp, nome), "utf8")); }
function rodar(nome, args, ambiente) {
  var r = cp.spawnSync(process.execPath, [path.join(tmp, "scripts", nome)].concat(args || []), {
    cwd: tmp, encoding: "utf8", timeout: 30000,
    env: Object.assign({}, process.env, { JOOM_VISAO: "0", JOOM_EXIGIR_VISAO_APROVADA: "0", JOOM_MIN_CONTRIBUICAO_PCT: "-100" }, ambiente || {})
  });
  assert.strictEqual(r.status, 0, nome + " falhou: " + (r.stdout || "") + (r.stderr || ""));
  return (r.stdout || "") + (r.stderr || "");
}
function fornecedor(indice) {
  return { indice: indice, productId: "produto-teste-" + indice, titulo: "Produto de teste", preco: 10,
    url: "/pt-br/products/produto-teste-" + indice, funcao: "exato", visaoMatch: true,
    variantes: [{ variantId: "v1", nome: "Unidade", preco: 10, minQtd: 1 }] };
}
function fixture(resultados) {
  var produtos = resultados.map(function (r, i) { return { id: "MLB99000000" + i, nome: "Produto de teste " + i, menorPreco: 200 }; });
  gravar("dados/fila/meli.json", { pedido: "teste-falhas", palavraChave: "teste", produtos: produtos });
  gravar("dados/fila/jobs.json", produtos.map(function (p) { return { id: p.id, nome: p.nome, fotos: [] }; }));
  gravar("dados/fila/referencias.json", {});
  resultados.forEach(function (r, i) { if (r !== undefined) gravar("dados/resultados/" + produtos[i].id + ".json", r); });
  return produtos;
}
function montar() {
  rodar("calcular.js");
  rodar("escolhas-da-funcao.js");
  rodar("montar-data.js", ["--final"]);
  var ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(tmp, "data.js"), "utf8"), ctx);
  return JSON.parse(JSON.stringify(ctx.window.JOOM_DATA));
}
function resposta(status, corpo) {
  return { ok: function () { return status === 200; }, status: function () { return status; },
    json: async function () { return corpo; }, text: async function () { return String(corpo); },
    body: async function () { return Buffer.from("foto de teste"); } };
}
function transporte(op) {
  op = op || {};
  var ctx = { chamadas: 0 };
  ctx.get = async function (url) {
    ctx.chamadas++;
    return resposta(200, url.indexOf("/pt-br/search?") === 0
      ? op.semCandidatos ? "<html>Busca ainda sem candidatos</html>" : 'ProductLite_product <a href="/pt-br/products/aaaaaaaaaaaaaaaaaaaaaaaa">'
      : "foto de teste");
  };
  ctx.post = async function (url) {
    ctx.chamadas++;
    if (url === "/main-api/search/getImageEmbedding") return resposta(200, { payload: { id: "imagem-teste" } });
    if (url === "/main-api/search/byImage") return resposta(200, { payload: { items: op.semCandidatos ? [] : [{ content: { product: { id: "aaaaaaaaaaaaaaaaaaaaaaaa" } } }] } });
    if (url === "/main-api/products/prices") return resposta(200, { payload: op.semPreco ? { prices: [], variants: {} } : {
      prices: [{ minPrice: 10, maxPrice: 10, minQuantity: 1 }], minTotalQuantity: 1,
      variants: { v1: { pricePerItem: { amount: 10 }, minQuantity: 1 } }
    } });
    return resposta(200, { payload: { name: "Produto de teste", variants: [{ id: "v1", mainAttribute: { key: "Tipo", value: "Unidade" } }] } });
  };
  return ctx;
}
(async function () {
  ["nucleo", "scripts", "config"].forEach(function (pasta) {
    fs.mkdirSync(path.join(tmp, pasta), { recursive: true });
    fs.readdirSync(path.join(RAIZ, pasta)).filter(function (nome) {
      return pasta === "config" ? /\.padrao\.json$/.test(nome) :
        (/\.js$/.test(nome) && !/^testar-/.test(nome)) || (pasta === "nucleo" && nome === "parceria.json");
    }).forEach(function (nome) { fs.copyFileSync(path.join(RAIZ, pasta, nome), path.join(tmp, pasta, nome)); });
  });
  if (process.argv.includes("--antes")) {
    ["scripts/coleta.js", "scripts/calcular.js", "scripts/escolhas-da-funcao.js", "scripts/montar-data.js", "nucleo/banco.js"].forEach(function (nome) {
      var fonteAntiga = cp.execFileSync("git", ["show", "origin/main:" + nome], { cwd: RAIZ, encoding: "utf8" });
      gravar(nome, fonteAntiga);
    });
  }
  if (process.argv.includes("--mutacao")) {
    var arq = path.join(tmp, "scripts", "montar-data.js");
    var fonte = fs.readFileSync(arq, "utf8");
    assert.ok(fonte.includes("falhasFornecedor: falhasFornecedor"), "ponto da mutação ausente");
    fs.writeFileSync(arq, fonte.replace("falhasFornecedor: falhasFornecedor", "falhasFornecedor: []"));
  }
  [
    ["--mutacao-foto", "nucleo/coleta-fornecedor.js", "if (fotoFalhou || /baixar foto|foto local|ENOENT/i.test(erros))", "if (false)"],
    ["--mutacao-relatorio-aviso", "scripts/relatorio-final.js", "+ avisosDeFornecedor(dados) +", "+ '' +"],
    ["--mutacao-relatorio-card", "scripts/relatorio-final.js",
      "coletaFornecedor: p.custo.coleta || (dados.falhasFornecedor || []).find(function (f) { return f.id === p.id; }) || null,", "coletaFornecedor: null,"],
    ["--mutacao-arquivamento", "scripts/montar-data.js",
      "jaArquivada = null;  /* leitura desconhecida nunca autoriza reabrir um pedido */", "jaArquivada = false;"],
    ["--mutacao-demanda", "scripts/montar-data.js", "return resumoDoCortado(resumo,",
      "return resumoDoCortado({ id: p.id, nome: p.nome, venda: { preco: p.menorPreco, fonte: 'Mercado Livre' } },"],
    ["--mutacao-sem-fornecedor", "scripts/montar-data.js", "resumoDoCortado(anuncioComDemanda(p), {})",
      "resumoDoCortado({ id: p.id, nome: p.nome, venda: { preco: p.menorPreco, fonte: 'Mercado Livre' } }, {})"]
  ].forEach(function (m) {
    if (!process.argv.includes(m[0])) return;
    var arq = path.join(tmp, m[1]), fonte = fs.readFileSync(arq, "utf8");
    assert.ok(fonte.includes(m[2]), "ponto da mutação ausente: " + m[0]);
    fs.writeFileSync(arq, fonte.replace(m[2], m[3]));
  });
  fixture([{ candidatos: [], erro: "search: 401" }]);
  var dados = montar();
  assert.strictEqual(dados.semCusto, 0, "falha da JoomPro não pode contar como sem custo/sem fornecedor");
  assert.strictEqual(dados.falhasFornecedor.length, 1, "falha precisa chegar ao painel");
  assert.strictEqual(dados.falhasFornecedor[0].acao, "conectar-joompro");
  console.log("ok: sessão caiu → falha explícita, sem contagem de fornecedor ausente");

  /* O relógio acelerado só pertence à cópia: esgota as esperas da busca vazia
     sem rede, e executa o mesmo emissor que produz resultados na esteira. */
  var caminhoColeta = path.join(tmp, "scripts", "coleta.js"), moduloColeta = { exports: {} };
  new Function("require", "module", "exports", "__dirname", "process", "setTimeout", fs.readFileSync(caminhoColeta, "utf8"))(
    require("module").createRequire(caminhoColeta), moduloColeta, moduloColeta.exports, path.dirname(caminhoColeta), process, function (fn) { fn(); });
  var Coleta = moduloColeta.exports;
  var ctxSemRede = { chamadas: 0, get: async function () { this.chamadas++; throw Error("rede proibida"); }, post: async function () { this.chamadas++; throw Error("rede proibida"); } };
  var semFotoLocal = await Coleta.processar(ctxSemRede, { id: "MLB9900000010", fotos: [path.join(tmp, "foto-inexistente.jpg")] });
  assert.strictEqual(ctxSemRede.chamadas, 0);
  assert.strictEqual(semFotoLocal.coleta.origem, "anuncio", "foto local ausente não pode culpar a JoomPro sem consultar o serviço");
  assert.strictEqual(semFotoLocal.coleta.acao, "informar-foto");
  var sucesso = await Coleta.processar(transporte(), { id: "MLB990000009", fotos: ["https://exemplo.invalid/foto.jpg"] });
  assert.strictEqual(sucesso.erro, null);
  assert.strictEqual(sucesso.coleta, null, "consulta integral não ganha falha inventada");
  sucesso.candidatos[0].funcao = "exato";
  sucesso.candidatos[0].visaoMatch = true;
  var descartado = JSON.parse(JSON.stringify(sucesso));
  descartado.candidatos[0].cortado = true;
  var semFoto = await Coleta.processar(ctxSemRede, { id: "MLB990000006", fotos: [] });
  var buscaVazia = await Coleta.processar(transporte({ semCandidatos: true }), { id: "MLB9900000012", fotos: ["https://exemplo.invalid/foto.jpg"] });
  assert.ok(buscaVazia.erro, "busca vazia real preserva o esgotamento das tentativas");
  var semPreco = await Coleta.processar(transporte({ semPreco: true }), { id: "MLB9900000013", fotos: ["https://exemplo.invalid/foto.jpg"] });
  var falhaCortada = JSON.parse(JSON.stringify(sucesso));
  falhaCortada.candidatos.push({ indice: 1, erro: "prices 503", cortado: true });
  falhaCortada.coleta = { estado: "parcial", origem: "joompro", motivo: "aviso anterior ao corte" };

  var produtos = fixture([
    { candidatos: [], erro: "search: 503" },
    { candidatos: [{ indice: 0, erro: "prices 503", variantes: [] }] },
    { candidatos: [fornecedor(0), { indice: 1, erro: "prices 503", variantes: [] }] },
    descartado,
    undefined,
    "{ json interrompido",
    semFoto,
    { candidatos: [fornecedor(0)], erro: "foto 2: search: 503" },
    { candidatos: {} },
    sucesso,
    semFotoLocal,
    { candidatos: [], buscas: [], erro: "nenhum candidato e nenhuma falha registrada — investigar" },
    buscaVazia,
    semPreco,
    falhaCortada
  ]);
  dados = montar();
  var porId = {};
  dados.falhasFornecedor.forEach(function (f) { porId[f.id] = f; });
  assert.strictEqual(dados.semCusto, 1, "só a consulta concluída com candidato descartado é ausência de equivalente");
  assert.strictEqual(dados.falhasFornecedor.length, 12);
  [0, 1, 4, 5, 6, 8, 10, 11, 12, 13].forEach(function (i) { assert.strictEqual(porId[produtos[i].id].estado, "falha"); });
  [2, 7].forEach(function (i) {
    assert.strictEqual(porId[produtos[i].id].estado, "parcial");
    assert.strictEqual(porId[produtos[i].id].temFornecedor, true);
    var card = dados.achados.find(function (a) { return a.id === produtos[i].id; });
    assert.ok(card, "falha parcial preserva fornecedor válido");
    assert.strictEqual(card.custo.coleta.estado, "parcial");
  });
  assert.strictEqual(porId[produtos[4].id].origem, "painel");
  assert.strictEqual(porId[produtos[5].id].origem, "painel");
  assert.strictEqual(porId[produtos[6].id].origem, "anuncio");
  assert.strictEqual(porId[produtos[10].id].origem, "anuncio");
  assert.strictEqual(porId[produtos[11].id].origem, "painel", "erro genérico sem causa não inventa falha HTTP da JoomPro");
  assert.match(porId[produtos[13].id].motivo, /não informou preços/);
  [9, 14].forEach(function (i) {
    assert.ok(!porId[produtos[i].id], "consulta válida não ganha falha por candidato já descartado");
    assert.strictEqual(dados.achados.find(function (p) { return p.id === produtos[i].id; }).custo.coleta, null);
  });
  assert.ok(!dados.semFornecedor.some(function (p) { return porId[p.id]; }));
  var historico = require(path.join(tmp, "nucleo", "banco.js")).listarBuscas();
  assert.strictEqual(historico[0].falhasFornecedor.length, 12, "histórico preserva as falhas da busca");
  console.log("ok: HTTP, preço indisponível, parcial, arquivo ausente, JSON inválido e sem foto chegam à tela e ao histórico");

  rodar("relatorio-final.js", ["--sem-pdf"]);
  var html = fs.readFileSync(path.join(tmp, "dados/relatorio-final/relatorio.html"), "utf8");
  assert.match(html, /12 produtos com consulta de fornecedores incompleta/, "relatório não pode omitir as falhas separadas de sem custo");
  [2, 7].forEach(function (i) {
    var card = html.split("id='op-" + produtos[i].id + "'")[1].split("</article>")[0];
    assert.match(card, /Consulta de fornecedores incompleta/, "card parcial precisa de aviso próprio");
  });
  assert.match(html, /O painel não registrou o resultado da consulta/, "relatório mantém causa local sem culpar serviço externo");
  assert.match(html, /não informou preços/, "relatório não chama resposta sem preço de silêncio da fonte");
  gravar("data.js", "window.JOOM_DATA = " + JSON.stringify(Object.assign({}, dados, { achados: [], semCusto: 0 })) + ";");
  rodar("relatorio-final.js", ["--sem-pdf"]);
  var soFalhas = fs.readFileSync(path.join(tmp, "dados/relatorio-final/relatorio.html"), "utf8");
  assert.match(soFalhas, /12 produtos com consulta de fornecedores incompleta/);
  assert.ok(!/<strong>0<\/strong>/.test(soFalhas), "relatório só com falhas não publica zero como resultado medido");
  console.log("ok: relatório preserva falhas, marca cards parciais e gera consulta incompleta sem inventar zero");

  gravar("dados/calculado/" + produtos[2].id + ".json", "{");
  rodar("escolhas-da-funcao.js");
  var escolhas = ler("dados/fila/escolhas.json");
  assert.strictEqual(escolhas.falhasFornecedor.find(function (p) { return p.id === produtos[2].id; }).origem, "painel");
  rodar("montar-data.js");
  var recalculado = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(tmp, "data.js"), "utf8"), recalculado);
  assert.strictEqual(recalculado.window.JOOM_DATA.falhasFornecedor.find(function (p) { return p.id === produtos[2].id; }).origem, "painel");
  assert.ok(!recalculado.window.JOOM_DATA.achados.some(function (p) { return p.id === produtos[2].id; }));
  console.log("ok: falha ao ler o cálculo não culpa a JoomPro");

  var Banco = require(path.join(tmp, "nucleo", "banco.js"));
  assert.strictEqual(historico[0].conferencia, null, "fixture já deve ter busca concluída por --final");
  gravar("dados/pedidos/ULTIMO.json", { id: historico[0].pedido });
  gravar("dados/pedidos/" + historico[0].pedido + "/estado.json", { fase: "concluido" });
  fs.appendFileSync(Banco.ARQ_BUSCAS, "{truncado", "utf8");
  var arquivosDaBase = [Banco.ARQ_BUSCAS, Banco.ARQ_PRODUTOS, Banco.ARQ_EXCLUSOES];
  var pastaSnapshots = path.join(tmp, "dados", "base", "snapshots");
  fs.readdirSync(pastaSnapshots).forEach(function (nome) { arquivosDaBase.push(path.join(pastaSnapshots, nome)); });
  var baseAntesRemontagem = arquivosDaBase.map(function (arq) { return fs.readFileSync(arq); });
  var remontagem = rodar("montar-data.js", [], { JOOM_VISAO: "1" });
  arquivosDaBase.forEach(function (arq, i) {
    assert.ok(fs.readFileSync(arq).equals(baseAntesRemontagem[i]), "remontagem com base truncada deve preservar " + path.basename(arq));
  });
  assert.match(remontagem, /não foi possível confirmar o arquivamento anterior/, "remontagem informa que o arquivamento anterior é desconhecido");
  console.log("ok: remontagem com base truncada preserva busca concluída, exclusões e snapshots byte a byte");

  gravar("dados/base/buscas.jsonl", "{truncado");
  assert.throws(function () { Banco.listarBuscas(); }, function (e) { return e.code === "BASE_INCOMPLETA"; }, "base toda ilegível não vira base vazia");
  gravar("dados/base/buscas.jsonl", JSON.stringify(historico[0]) + "\n{truncado");
  assert.throws(function () { Banco.listarBuscas(); }, function (e) { return e.code === "BASE_INCOMPLETA"; }, "base parcial não vira leitura completa");
  assert.ok(fs.readFileSync(path.join(tmp, "dados/base/buscas.jsonl"), "utf8").includes(historico[0].pedido));
  console.log("ok: JSONL parcial ou todo inválido informa falha e preserva os registros");

  var invalido = await Coleta.precoDe({ post: async function () { return { ok: function () { return true; }, json: async function () { return { payload: {} }; } }; } }, "teste");
  assert.ok(invalido.erro, "200 com formato inválido não pode virar custo ausente");
  console.log("ok: resposta de preço inválida não vira ausência de fornecedor");

  // A demanda chega pela montagem real, não por objetos de tela já preparados.
  var medidos = fixture([
    { candidatos: [], erro: "search: 503" },
    { candidatos: [Object.assign(fornecedor(0), { visaoMatch: false }), { indice: 1, erro: "prices 503", variantes: [] }] },
    { candidatos: [], erro: "search: 503" },
    descartado, descartado, descartado
  ]);
  var itensVisitas = {};
  itensVisitas[medidos[0].id] = { visitas30d: 900 };
  itensVisitas[medidos[1].id] = { visitas30d: 0 };
  itensVisitas[medidos[3].id] = { visitas30d: 900 };
  itensVisitas[medidos[4].id] = { visitas30d: 0 };
  gravar("dados/fila/visitas.json", { pedido: "teste-falhas", geradoEm: "2026-10-16T12:00:00Z", itens: itensVisitas });
  var comFalhas = montar();
  assert.strictEqual(comFalhas.achados.length, 0, "nenhum fornecedor utilizável deve sobreviver");
  assert.strictEqual(comFalhas.falhasFornecedor.length, 3);
  assert.strictEqual(comFalhas.semFornecedor.length, 3);
  var app = fs.readFileSync(path.join(RAIZ, "app.js"), "utf8");
  function funcaoDaTela(nome) {
    var inicio = app.indexOf("  function " + nome + "("), fim = app.indexOf("\n  }", inicio);
    assert.ok(inicio >= 0 && fim > inicio, "função real da tela encontrada: " + nome);
    var primeiraLinha = app.slice(inicio, app.indexOf("\n", inicio)).trim();
    if (primeiraLinha.endsWith("}")) return primeiraLinha;
    return app.slice(inicio, fim + 4);
  }
  comFalhas.falhasFornecedor.concat(comFalhas.semFornecedor).forEach(function (f, i) {
    var alvo = { textContent: "" };
    var contexto = { window: { JOOM_DATA: { pedido: comFalhas.pedido, falhasFornecedor: [f] }, Demanda: require("../nucleo/demanda.js") },
      document: { getElementById: function () { return alvo; } }, regEl: { visitas: {} }, regrasCfg: { minVisitasDia: 5 } };
    vm.runInNewContext(["num", "int", "metricaDemanda", "plural", "preverDemanda"].map(funcaoDaTela).join("\n") + "\npreverDemanda();", contexto);
    var esperado = i % 3 === 0 ? "Demanda medida nesta busca: 1 produto atende ao mínimo salvo de 5 visitas/dia."
      : i % 3 === 1 ? "Demanda medida nesta busca: 0 produtos atendem ao mínimo salvo de 5 visitas/dia."
      : "Demanda não medida nesta busca. Produtos sem medição não são cortados por visitas.";
    assert.strictEqual(alvo.textContent, esperado, "montagem → tela preserva demanda no resumo de falha " + i);
  });
  console.log("ok: montagem → tela preserva demanda medida, zero medido e ausência após falha de fornecedor");
  console.log("PASSOU: falhas de fornecedor preservadas de ponta a ponta.");
})().catch(function (e) {
  console.error("REPROVADO: " + e.message);
  process.exitCode = 1;
}).finally(function () {
  if (path.dirname(path.resolve(tmp)) !== path.resolve(trabalho) ||
      path.relative(baseTestes, path.resolve(tmp)).split(path.sep).indexOf("..") !== -1) {
    throw new Error("pasta de teste fora da base temporária configurada");
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});
