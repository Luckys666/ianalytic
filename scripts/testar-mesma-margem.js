/* ============================================================
   testar-mesma-margem.js — TRAVA: o mesmo produto tem UMA margem

       node scripts/testar-mesma-margem.js

   POR QUE ESTA TRAVA EXISTE
   Em 01/10/2026 a manilha saía com 59,6% de margem no card e 55,1% no
   relatório final — o papel que alguém leva para decidir a compra. O card
   usava a comissão MEDIDA no anúncio (12%, API oficial do ML); o relatório,
   os 16,5% da Memória de custos. A conta era a mesma (nucleo/calculo-ml.js),
   e os parâmetros não: cada consumidor montava os seus, e um tinha esquecido
   a comissão.

   Esta é a segunda causa de "margem do relatório diferente da do painel". A
   primeira (config/pesos.json desatualizado) é do mesmo tipo: um parâmetro
   que chega à conta por um caminho num lugar e por outro no outro.

   O QUE ELA CONFERE
   1. nucleo/conta-do-produto.js, executado: medido ganha do padrão, e só ele.
   2. Para três produtos, a margem sai IGUAL em quatro consumidores — o card
      (funções recortadas do app.js), o relatório final (gerado de verdade
      numa pasta descartável), o corte do montar-data e o reparar-base.
   3. A classe, não o caso: todo arquivo que chama CalculoML.avaliar monta os
      parâmetros pelo conta-do-produto.js, e nenhum escreve comissão ou peso
      na configuração por fora dele. Um consumidor novo que nascer montando a
      conta à mão reprova aqui (ver [[conserto-que-nao-chegou-ao-irmao]]).
   4. A VENDA também (01/10/2026): a tela de conferência — o server.js de
      verdade, numa pasta descartável — usa o preço e a comissão do MESMO
      registro que o card mostra (busca atual, Histórico e arquivo de
      trabalho), e não os da busca de agora; sem registro, diz por quê.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var CalculoML = require(path.join(RAIZ, "nucleo", "calculo-ml.js"));

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function pct(n) {
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
}

/* ═════════════ 1. o módulo, executado ═════════════ */

var ContaDoProduto = null;
try { ContaDoProduto = require(path.join(RAIZ, "nucleo", "conta-do-produto.js")); }
catch (e) { /* conferido abaixo */ }
conferir("nucleo/conta-do-produto.js existe e carrega no Node", !!(ContaDoProduto && ContaDoProduto.parametros), true);

var CUSTOS = { impostoPct: 7, comissaoMlPct: 16.5, operacionalPct: 0, tacosPct: 0,
  categoriaFrete: "default", pesoPadraoKg: 0.3, freteGratisAPartirDeRs: 79, margemLucroMinimaPct: 10 };

if (ContaDoProduto) {
  var med = ContaDoProduto.parametros(CUSTOS, { pesoKg: 2, comissaoPct: 12 });
  conferir("comissão medida entra na conta", [med.cfg.comissaoMlPct, med.comissaoMedida, med.comissaoPct], [12, true, 12]);
  conferir("peso informado entra na conta", [med.cfg.pesoPadraoKg, med.pesoKg, med.pesoEstimado], [2, 2, false]);
  var pad = ContaDoProduto.parametros(CUSTOS, { pesoKg: undefined, comissaoPct: null });
  conferir("sem medida, a comissão é a da memória", [pad.cfg.comissaoMlPct, pad.comissaoMedida, pad.comissaoPct], [16.5, false, 16.5]);
  conferir("sem medida, o peso é o padrão e é estimado", [pad.pesoKg, pad.pesoEstimado], [0.3, true]);
  conferir("peso 0 ou lixo no arquivo conta como não informado",
    [ContaDoProduto.parametros(CUSTOS, { pesoKg: 0 }).pesoEstimado,
     ContaDoProduto.parametros(CUSTOS, { pesoKg: "x" }).pesoEstimado], [true, true]);
  conferir("a memória que entrou não é alterada",
    [CUSTOS.comissaoMlPct, CUSTOS.pesoPadraoKg], [16.5, 0.3]);
  conferir("sem memória nenhuma, valem os padrões do calculo-ml.js",
    [ContaDoProduto.parametros(null, {}).pesoKg, ContaDoProduto.parametros(null, {}).comissaoPct],
    [CalculoML.PADRAO.pesoPadraoKg, CalculoML.PADRAO.comissaoMlPct]);
}

/* ═════════════ 2. o mesmo produto, quatro consumidores ═════════════ */

/* Três produtos que cobrem as quatro combinações que importam:
   comissão medida x padrão, peso informado x estimado. O primeiro é a
   manilha de 01/10 — o caso em que card e relatório divergiam. */
var PRODUTOS = [
  { id: "MLB2000000001", nome: "manilha (comissão medida, peso estimado)", preco: 43.9, custo: 2.83, comissaoPct: 12, pesoKg: null },
  { id: "MLB2000000002", nome: "suporte (comissão padrão, peso informado)", preco: 289, custo: 60, comissaoPct: null, pesoKg: 20 },
  { id: "MLB2000000099", nome: "produto com peso declarado", preco: 259.9, custo: 123, comissaoPct: 12, pesoKg: null, pesoDeclarado: { valor: "2 kg", fonte: "spec", gramas: 2000 } },
  { id: "MLB2000000003", nome: "alicate (comissão medida, peso informado)", preco: 129.9, custo: 21.4, comissaoPct: 19, pesoKg: 2 }
];
/* E DOIS KITS (01/10/2026): o custo que entra na conta é o de ENTREGAR a
   venda, decidido UMA vez pelo nucleo/conta-do-produto.js (custoDeEntrega) e
   gravado no custoEfetivo que todo consumidor lê. Um consumidor que voltasse a
   usar o preço unitário (`valor`) daria a margem de um disco num kit de 50. */
if (ContaDoProduto && ContaDoProduto.custoDeEntrega) {
  [{ id: "MLB2000000004", nome: "kit 50, fornecedor cobra por peça (multiplicado)", preco: 120, valor: 1.45,
     kit: 50, variante: { tipo: "embalagem", n: 600 }, comissaoPct: 14, pesoKg: null },
   { id: "MLB2000000005", nome: "kit 50, variante que não diz (a confirmar)", preco: 120, valor: 1.45,
     kit: 50, variante: null, comissaoPct: 14, pesoKg: null }
  ].forEach(function (k) {
    var e = ContaDoProduto.custoDeEntrega(k.valor, k.kit, k.variante);
    k.custo = Math.round(e.custo * 100) / 100;
    k.entrega = e.entrega;
    k.multiplicador = Math.round(e.multiplicador * 100) / 100;
    k.quantidade = { aConfirmar: e.aConfirmar, alternativa: e.alternativa };
    PRODUTOS.push(k);
  });
}
var PESOS = {};
PRODUTOS.forEach(function (p) { if (p.pesoKg) PESOS[p.id] = p.pesoKg; });

function achadoDe(p) {
  var f = { valor: p.valor != null ? p.valor : p.custo, custoEfetivo: p.custo, url: "#", moqUn: 10, moqValor: 100 };
  if (p.kit) {
    f.kitSuspeito = p.kit;
    f.multiplicador = p.multiplicador;
    f.entrega = p.entrega;
    f.quantidade = p.quantidade;
  }
  return { id: p.id, nome: p.nome, categoria: "Teste", imagem: "",
    venda: { preco: p.preco, visitas30d: 300, comissaoPct: p.comissaoPct },
    custo: { fornecedores: [Object.assign(f, {pesoDeclarado:p.pesoDeclarado})] } };
}

/* recorta uma função do corpo de um arquivo pela indentação dela */
function recortar(src, nome, indent) {
  var re = new RegExp("\\n" + indent + "function " + nome + "\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n" + indent + "\\}");
  var m = re.exec(src);
  return m ? { params: m[1], corpo: m[2] } : null;
}
function executavel(f, nomes, valores) {
  return new Function(nomes.join(","), "return function (" + f.params + ") {" + f.corpo + "\n};")
    .apply(null, valores);
}
/* um consumidor que estoura não pode derrubar a trava antes de ela dizer qual */
function margemOuErro(rotulo, fn) {
  try { return fn(); }
  catch (e) { console.log("  (" + rotulo + " estourou: " + e.message + ")"); return null; }
}

var margens = {};   /* margens[id] = { card, relatorio, montarData, repararBase } */
PRODUTOS.forEach(function (p) { margens[p.id] = {}; });

/* ─── o card: as funções do app.js que a conta aberta e a coluna usam ─── */
var appSrc = fs.readFileSync(path.join(RAIZ, "app.js"), "utf8");
var fCard = recortar(appSrc, "contaDoCard", "  ");
conferir("contaDoCard mora no corpo do app.js", !!fCard, true);
if (fCard && ContaDoProduto) {
  var contaDoCard = executavel(fCard, ["pesosPorId", "custosCfg", "CalculoML", "ContaDoProduto"],
    [PESOS, CUSTOS, CalculoML, ContaDoProduto]);
  PRODUTOS.forEach(function (p) {
    var a = achadoDe(p);
    margens[p.id].card = margemOuErro("card", function () {
      return CalculoML.avaliar(a.venda.preco, p.custo, contaDoCard(a).cfg).margemContribuicaoPct;
    });
  });
}

/* E a conta do card USA contaDoCard — nos dois lugares em que ela é feita. */
conferir("a conta aberta do card (pick) parte de contaDoCard",
  /var conta = contaDoCard\(a, f\);\s*\n\s*var cfgProd = conta\.cfg;/.test(appSrc), true);
conferir("a coluna de margem dos fornecedores (avalDe) parte de contaDoCard",
  /function avalDe\(valor, fornecedor\)\s*\{[\s\S]{0,200}var cfg = contaDoCard\(a, fornecedor\)\.cfg;/.test(appSrc), true);
conferir("o \"medida neste anúncio\" do card sai da mesma conta",
  /var comissaoMedida = conta\.comissaoMedida;\s*\n\s*var pctUsado = conta\.comissaoPct;/.test(appSrc), true);
var idx = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
var iCalc = idx.indexOf('src="nucleo/calculo-ml.js"'),
    iConta = idx.indexOf('src="nucleo/conta-do-produto.js"'),
    iApp = idx.indexOf('src="app.js"');
conferir("o painel carrega o conta-do-produto.js entre o calculo-ml.js e o app.js",
  iCalc >= 0 && iConta > iCalc && iApp > iConta, true);

/* ─── o corte do montar-data ─── */
var mdSrc = fs.readFileSync(path.join(RAIZ, "scripts", "montar-data.js"), "utf8");
var fMd = recortar(mdSrc, "cfgDoProduto", "");
conferir("cfgDoProduto mora no montar-data.js", !!fMd, true);
if (fMd && ContaDoProduto) {
  /* `comissoesCfg` vazio de propósito: o corte tem de ler a comissão do MESMO
     campo que o card lê (venda.comissaoPct do achado), e não de um arquivo
     paralelo que o card nunca vê */
  var cfgDoProduto = executavel(fMd, ["custosCfg", "pesosCfg", "pesoPadraoKg", "comissoesCfg", "ContaDoProduto", "CalculoML"],
    [CUSTOS, PESOS, 0.3, {}, ContaDoProduto, CalculoML]);
  PRODUTOS.forEach(function (p) {
    margens[p.id].montarData = margemOuErro("montar-data", function () {
      return CalculoML.avaliar(p.preco, p.custo, cfgDoProduto(achadoDe(p))).margemContribuicaoPct;
    });
  });
}

/* ─── o reparar-base (a margem que a coluna do Histórico mostra) ─── */
var rbSrc = fs.readFileSync(path.join(RAIZ, "scripts", "reparar-base.js"), "utf8");
var fRb = recortar(rbSrc, "margemDe", "");
conferir("margemDe mora no reparar-base.js", !!fRb, true);
if (fRb && ContaDoProduto) {
  /* `comissoes` vazio de propósito: a linha da base traz a comissão que foi
     medida NA BUSCA DELA, e é essa que o cartão do Histórico usa. O
     comissoes.json do disco é o da busca de agora. */
  var margemRb = executavel(fRb, ["custos", "pesos", "comissoes", "pesoPadraoKg", "ContaDoProduto", "CalculoML"],
    [CUSTOS, PESOS, {}, 0.3, ContaDoProduto, CalculoML]);
  PRODUTOS.forEach(function (p) {
    margens[p.id].repararBase = margemOuErro("reparar-base", function () {
      return margemRb({ id: p.id, precoVenda: p.preco, custoEfetivo: p.custo, comissaoPct: p.comissaoPct, destaque: { pesoDeclarado: p.pesoDeclarado } });
    });
  });
}

/* ─── o relatório final, gerado de verdade ─── */
var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-margem-"));
var html = "";
try {
  fs.mkdirSync(path.join(tmp, "nucleo"));
  fs.mkdirSync(path.join(tmp, "config"));
  ["calculo-ml.js", "conta-do-produto.js"].forEach(function (f) {
    try { fs.copyFileSync(path.join(RAIZ, "nucleo", f), path.join(tmp, "nucleo", f)); }
    catch (e) { /* o relatório falha, e isso é conferido abaixo */ }
  });
  /* o caminho dos arquivos de quem opera é o nucleo/custos.js que monta */
  var custosTmp = require(path.join(RAIZ, "nucleo", "custos.js")).naRaiz(tmp);
  fs.writeFileSync(custosTmp.ARQ_CUSTOS, JSON.stringify(CUSTOS));
  fs.writeFileSync(custosTmp.ARQ_PESOS, JSON.stringify({ pesos: PESOS, _fontes: {} }));
  fs.writeFileSync(path.join(tmp, "data.js"), "window.JOOM_DATA = " + JSON.stringify({
    pedido: "teste-margem", consulta: "teste", atualizadoEm: "01/10/2026", semCusto: 0,
    achados: PRODUTOS.map(achadoDe) }) + ";\n");

  fs.mkdirSync(path.join(tmp,"dados/pre-analise"),{recursive:true});
  fs.writeFileSync(path.join(tmp,"dados/pre-analise/ultimo.json"),JSON.stringify({pedido:"teste-margem",anuncios:PRODUTOS.map(function(p){return {id:p.id,titulo:p.nome,pulse:{indice:50,metricas:[]}};})}));
  var r = childProcess.spawnSync(process.execPath,
    [path.join(RAIZ, "scripts", "relatorio-final.js"), "--raiz", tmp, "--sem-pdf"], { encoding: "utf8" });
  conferir("o relatório roda sobre a pasta descartável", r.status, 0);
  if (r.status !== 0) console.log((r.stderr || r.stdout || "").split("\n").slice(0, 6).join("\n"));
  try { html = fs.readFileSync(path.join(tmp, "dados", "relatorio-final", "relatorio.html"), "utf8"); }
  catch (e) { /* conferido abaixo */ }
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
}

function artigo(id) {
  var i = html.indexOf("id='op-" + id + "'");
  if (i < 0) return "";
  var j = html.indexOf("</article>", i);
  return html.slice(i, j < 0 ? html.length : j);
}
PRODUTOS.forEach(function (p) {
  var m = /Margem de contribuição<\/td><td>[^<]*· ([\d.,-]+%)/.exec(artigo(p.id));
  margens[p.id].relatorio = m ? m[1] : null;
});

conferir("relatório mantém link com preço encontrado e quantidade a confirmar", /preço encontrado, quantidade a confirmar/.test(html), true);
/* ─── a comparação ─── */
PRODUTOS.forEach(function (p) {
  var mg = margens[p.id];
  var card = typeof mg.card === "number" ? pct(mg.card) : null;
  conferir(p.nome + ": o card tem margem", card !== null, true);
  conferir(p.nome + ": relatório = card (" + card + ")", mg.relatorio, card);
  conferir(p.nome + ": corte do montar-data = card",
    typeof mg.montarData === "number" ? pct(mg.montarData) : null, card);
  conferir(p.nome + ": reparar-base = card",
    typeof mg.repararBase === "number" ? pct(mg.repararBase) : null, card);
});
conferir("a manilha usa a comissão própria e o frete oficial de 24/08",
  margens.MLB2000000001.relatorio, "58,9%");

/* o relatório também DIZ qual comissão usou, como o card diz */
var aManilha = artigo("MLB2000000001"), aSuporte = artigo("MLB2000000002");
conferir("o relatório diz que a comissão da manilha foi medida no anúncio",
  /12(,0)?%, medida neste anúncio/.test(aManilha), true);
conferir("e que a do suporte é o padrão da memória",
  /16,5%, comissão padrão da Memória de custos/.test(aSuporte), true);

/* o kit: a margem de todos é a do custo de ENTREGAR a venda */
if (margens.MLB2000000004) {
  var cfgKit = ContaDoProduto.parametros(CUSTOS, { comissaoPct: 14 }).cfg;
  conferir("kit 50 por peça: o custo da conta é o de entregar a venda (R$ 72,50)",
    PRODUTOS.filter(function (p) { return p.id === "MLB2000000004"; })[0].custo, 72.5);
  conferir("e a margem do relatório NÃO é a de um disco só",
    margens.MLB2000000004.relatorio !== pct(CalculoML.avaliar(120, 1.45, cfgKit).margemContribuicaoPct), true);
  var aKit = artigo("MLB2000000004"), aKitConfirmar = artigo("MLB2000000005");
  conferir("quantidade incerta vai ao fim em vez de liderar pela margem de uma peça",
    html.indexOf("id='op-MLB2000000004'") < html.indexOf("id='op-MLB2000000005'"), true);
  conferir("o total do relatório marca a margem incerta",
    /Margem de contribuição<\/td><td>[^<]*a confirmar/.test(aKitConfirmar), true);
  conferir("quantidade a confirmar pede confirmação antes de qualquer compra",
    /Confirmar a quantidade antes de comprar/.test((html.match(/<tr><td>[^]*?href='#op-MLB2000000005'[^]*?<\/tr>/g) || []).pop() || ""), true);
  conferir("o relatório diz de onde saiu o custo do kit",
    /R\$\s?1,45 por peça × 50 peças por venda/.test(aKit), true);
  conferir("e marca, na linha do custo, quando a quantidade por pacote está a confirmar",
    /quantidade por pacote a confirmar/.test(aKitConfirmar), true);
  conferir("e a recomendação diz por quê (a variante não diz quantas peças vêm)",
    /Quantidade por pacote não confirmada \(o anúncio entrega 50 peças por venda e a variante do fornecedor/.test(html), true);
  conferir("o kit confirmado não sai marcado a confirmar",
    /a confirmar|não confirmada/.test(aKit), false);
}

/* ═════════════ 3. a classe: ninguém monta a conta à mão ═════════════ */

function arquivosJs(dir) {
  return fs.readdirSync(path.join(RAIZ, dir)).filter(function (f) { return /\.js$/.test(f); })
    .map(function (f) { return dir ? dir + "/" + f : f; });
}
var consumidores = arquivosJs("scripts").filter(function (f) { return !/\/testar-/.test(f); })
  .concat(arquivosJs("nucleo").filter(function (f) { return !/calculo-ml\.js$|conta-do-produto\.js$/.test(f); }))
  .concat(["app.js", "server.js"]);

var quemCalcula = [], semModulo = [], porFora = [];
consumidores.forEach(function (f) {
  var src = fs.readFileSync(path.join(RAIZ, f), "utf8");
  if (!/\.avaliar\(/.test(src)) return;
  quemCalcula.push(f);
  if (!/ContaDoProduto\.parametros\(/.test(src)) semModulo.push(f);
  /* escrever comissão ou peso na configuração da conta é o que o módulo faz;
     fora dele, é o caminho paralelo que divergiu */
  var linhas = src.split("\n");
  linhas.forEach(function (l, i) {
    if (/\.comissaoMlPct\s*=[^=]|\.pesoPadraoKg\s*=[^=]|pesoPadraoKg:\s*(pesos|peso\b|pesoKg|pesoDoProduto)/.test(l)) {
      porFora.push(f + ":" + (i + 1));
    }
  });
});
conferir("há consumidores da conta para conferir (" + quemCalcula.join(", ") + ")", quemCalcula.length >= 5, true);
conferir("todo arquivo que chama CalculoML.avaliar monta os parâmetros pelo conta-do-produto.js", semModulo, []);
conferir("nenhum escreve comissão ou peso na configuração por fora do módulo", porFora, []);

/* ═════════════ 4. a conferência usa a VENDA do card ═════════════

   A tela de conferência lia a venda de um terceiro lugar — o
   dados/fila/meli.json da busca de agora —, e a comissão do comissoes.json.
   O card lê o data.js (busca atual) ou a linha da base (Histórico). Na busca
   atual os números coincidiam porque um arquivo é montado do outro; no
   Histórico a conferência não tinha venda nenhuma e todas as margens saíam
   "—" sem explicação, com o preço guardado na base.

   Aqui o server.js de verdade sobe numa pasta descartável, e os arquivos da
   busca de agora (meli.json, comissoes.json) vêm com números DIFERENTES dos do
   card, de propósito: se a conferência ainda ler deles, a margem sai outra e
   esta parte reprova. */

var ServidorDeTeste = require("./servidor-de-teste.js");
var http = require("http");

function pedirJson(porta, caminho) {
  return new Promise(function (resolve) {
    http.get({ host: "127.0.0.1", port: porta, path: caminho, timeout: 15000 }, function (res) {
      var corpo = "";
      res.setEncoding("utf8");
      res.on("data", function (d) { corpo += d; });
      res.on("end", function () {
        try { resolve(JSON.parse(corpo)); } catch (e) { resolve({ erro: "resposta não é JSON: " + corpo.slice(0, 80) }); }
      });
    }).on("error", function (e) { resolve({ erro: e.message }); });
  });
}

async function conferenciaUsaAVendaDoCard() {
  var Q0 = "2026-08-13T04:07:54.498Z", Q1 = "2026-08-29T02:53:22.538Z";
  var A = "MLB3000000001", B = "MLB3000000002", C = "MLB3000000003", D = "MLB3000000004";

  /* o que o CARD mostra de cada um */
  var recusadoPeso = {valor:123,pesoDeclarado:{valor:"2 kg"}};
  var achadoA = { id: A, nome: "manilha (busca atual, arquivada)", categoria: "Ferragens", palavra: "manilha",
    venda: { preco: 43.9, comissaoPct: 12 }, custo: { fornecedores: [{ custoEfetivo: 2.83 }] } };
  var achadoC = { id: C, nome: "Kit 50 Discos (busca em andamento)", categoria: "Casa", palavra: "x",
    venda: { preco: 100, comissaoPct: 14 }, custo: { fornecedores: [{ custoEfetivo: 30,kitSuspeito:50,pesoDeclarado:{valor:"2 kg"} }] } };
  var linhaA = { quando: Q1, pedido: "P1", id: A, nome: achadoA.nome, categoria: "Ferragens", palavra: "manilha",
    precoVenda: 43.9, comissaoPct: 12, custoEfetivo: 2.83, imagem: "https://exemplo.invalid/anuncio-a.webp" };
  var linhaB = { quando: Q0, pedido: "P0", id: B, nome: "berloque (Histórico, antes de 27/08)", categoria: "Joias",
    palavra: "berloque", precoVenda: 54, custoEfetivo: 2.09, imagem: "https://exemplo.invalid/anuncio-b.webp" };

  var tmpSrv = fs.mkdtempSync(path.join(os.tmpdir(), "joom-conf-venda-"));
  var srv = null;
  try {
    fs.copyFileSync(path.join(RAIZ, "server.js"), path.join(tmpSrv, "server.js"));
    fs.cpSync(path.join(RAIZ, "nucleo"), path.join(tmpSrv, "nucleo"), { recursive: true });
    fs.cpSync(path.join(RAIZ, "config"), path.join(tmpSrv, "config"), { recursive: true });
    /* só os .js de scripts/ (o nucleo/pedido.js exige um deles): é ali que mora
       a sessão logada de quem roda, e credencial não se copia nem para cá */
    fs.mkdirSync(path.join(tmpSrv, "scripts"));
    fs.readdirSync(path.join(RAIZ, "scripts")).filter(function (n) { return /\.js$/.test(n); })
      .forEach(function (n) { fs.copyFileSync(path.join(RAIZ, "scripts", n), path.join(tmpSrv, "scripts", n)); });
    /* a config da pasta descartável pelo leitor único (nucleo/custos.js), como o
       server.js de lá vai lê-la */
    var CustosTmp = require(path.join(RAIZ, "nucleo", "custos.js")).naRaiz(tmpSrv);
    CustosTmp.gravarCustos(CUSTOS);
    CustosTmp.gravarPesos({ pesos: {}, _fontes: {} });
    ["base/snapshots", "fila", "resultados", "calculado", "pedidos"].forEach(function (d) {
      fs.mkdirSync(path.join(tmpSrv, "dados", d), { recursive: true });
    });
    fs.writeFileSync(path.join(tmpSrv, "dados", "base", "produtos.jsonl"),
      JSON.stringify(linhaA) + "\n" + JSON.stringify(linhaB) + "\n");
    function snap(id, quando, pedido, custo) {
      fs.writeFileSync(path.join(tmpSrv, "dados", "base", "snapshots", id + ".jsonl"), JSON.stringify({
        quando: quando, pedido: pedido, consulta: null, exigencias: [],
        fornecedores: [{ imagem: null, url: "/pt-br/products/" + id, custoEfetivo: custo, visaoMatch: true }].concat(id===A?[{valor:2,custoEfetivo:0,visaoMatch:true}]:[]),
        recusados: id === A ? [recusadoPeso] : [] }) + "\n");
    }
    snap(A, Q1, "P1", 2.83);
    snap(B, Q0, "P0", 2.09);
    fs.writeFileSync(path.join(tmpSrv,"dados","calculado",A+".json"),JSON.stringify({candidatos:[{indice:1,precoMediano:19}]}));
    function resultado(id, vitrine, pesoDeclarado, url) {
      fs.writeFileSync(path.join(tmpSrv, "dados", "resultados", id + ".json"), JSON.stringify({
        id: id, candidatos: [{ productId: id, url: url || "/pt-br/products/" + id, precoVitrine: vitrine, visaoMatch: true, pesoDeclarado:pesoDeclarado || (id===C?{valor:"2 kg"}:null) }],
        conferenciaFicha: { quando: Q1, exigencias: [], aprovados: 1, reprovados: 0 } }));
    }
    resultado(C, 30);
    resultado(D, 10);
    var E = "MLB3000000005";
    var achadoKit = { id: E, nome: "Kit 50 discos", venda: { preco: 120, comissaoPct: 14 },
      custo: { fornecedores: [{ url: "/pt-br/products/" + E, valor: 1.45, custoEfetivo: 72.5,
        multiplicador: 50, entrega: 1, kitSuspeito: 50, quantidade: { aConfirmar: null, alternativa: null } }] } };
    resultado(E, 1.45);
    var F="MLB3000000006",fornecedorIncerto={url:"/pt-br/products/ca5000000000000000000004",valor:20,custoEfetivo:20,multiplicador:1,pesoDeclarado:{valor:"2 kg"},quantidade:{aConfirmar:"quantidade da venda não comprovada",alternativa:null}};
    var cardIncerto={id:F,nome:"Disco de corte 115mm",venda:{preco:259.9,comissaoPct:12},custo:{fornecedores:[fornecedorIncerto]}};
    resultado(F,20,fornecedorIncerto.pesoDeclarado,fornecedorIncerto.url);
    fs.writeFileSync(path.join(tmpSrv, "data.js"), "window.JOOM_DATA = " + JSON.stringify({
      pedido: "P1", consulta: "teste", achados: [achadoA, achadoKit,cardIncerto], abaixoDaMargem: [achadoC] }) + ";\n");
    /* A ARMADILHA: a busca de agora com números que o card NÃO mostra */
    fs.writeFileSync(path.join(tmpSrv, "dados", "fila", "meli.json"), JSON.stringify({ produtos: [
      { id: A, nome: "outro nome", menorPreco: 39.9, precoAlvo: 50 },
      { id: B, nome: "outro nome", menorPreco: 61, precoAlvo: 70 },
      { id: C, nome: "outro nome", menorPreco: 120, precoAlvo: 130 },
      { id: D, nome: "outro nome", menorPreco: 77, precoAlvo: 80 }] }));
    fs.writeFileSync(path.join(tmpSrv, "dados", "fila", "comissoes.json"), JSON.stringify({ itens: {
      MLB3000000001: { pct: 19 }, MLB3000000002: { pct: 19 }, MLB3000000003: { pct: 19 } } }));

    srv = await ServidorDeTeste.subir({ raiz: tmpSrv, env: {
      JOOM_BASE_DIR: path.join(tmpSrv, "dados", "base"),
      JOOM_PEDIDOS_DIR: path.join(tmpSrv, "dados", "pedidos") } });

    /* a margem que o CARD mostraria: contaDoCard (app.js), e para o Histórico o
       achadoDaBase (app.js), que transforma a linha da base em card */
    var fBase = recortar(appSrc, "achadoDaBase", "  ");
    conferir("achadoDaBase mora no corpo do app.js", !!fBase, true);
    if (!fCard || !fBase || !ContaDoProduto) return;
    var cardDe = executavel(fCard, ["pesosPorId", "custosCfg", "CalculoML", "ContaDoProduto"],
      [{}, CUSTOS, CalculoML, ContaDoProduto]);
    var achadoDaBase = executavel(fBase, ["ContaDoProduto"], [ContaDoProduto]);
    var kitArquivado = achadoDaBase({ id: "MLB3000000099", precoVenda: 120,
      destaque: { valor: 1.45, custoEfetivo: 1.45, kitSuspeito: 50, multiplicador: 1, entrega: null,
        quantidade: { aConfirmar: "sem quantidade", alternativa: { custo: 72.5 } } } });
    conferir("card arquivado conserva a quantidade a confirmar e o outro extremo",
      ContaDoProduto.quantidadeDoFornecedor(kitArquivado.custo.fornecedores[0]),
      { aConfirmar: "sem quantidade", alternativa: { custo: 72.5 } });
    conferir("card arquivado conserva o multiplicador e o kit",
      [kitArquivado.custo.fornecedores[0].multiplicador, kitArquivado.custo.fornecedores[0].kitSuspeito], [1, 50]);
    function margemDoCard(a, custo) {
      return pct(CalculoML.avaliar(a.venda.preco, custo, cardDe(a).cfg).margemContribuicaoPct);
    }
    var cardB = achadoDaBase(linhaB);

    var casosConf = [
      { id: E, rotulo: "kit da busca atual usa custo da venda inteira", venda: 120, custo: 72.5, card: margemDoCard(achadoKit, 72.5) },
      { id: A, rotulo: "manilha da busca atual (snapshot)", venda: 43.9, custo: 2.83, card: margemDoCard(achadoA, 2.83) },
      { id: B, rotulo: "berloque do Histórico (snapshot antigo)", venda: 54, custo: 2.09, card: margemDoCard(cardB, 2.09) },
      { id: C, rotulo: "cortado da busca em andamento (arquivo de trabalho)", venda: 100, custo: 30, card: margemDoCard(achadoC, 30) }
    ];
    for (var i = 0; i < casosConf.length; i++) {
      var k = casosConf[i];
      var r = await pedirJson(srv.porta, "/api/conferencia?id=" + k.id);
      var cand = (r.candidatos || [])[0] || {};
      conferir(k.rotulo + ": a conferência respondeu", !!(r && !r.erro && r.produto), true);
      conferir(k.rotulo + ": a venda é a do card (R$ " + k.venda + ")", r.produto && r.produto.venda, k.venda);
      conferir(k.rotulo + ": a margem é a do card (" + k.card + ")",
        typeof cand.margemPct === "number" ? pct(cand.margemPct) : null, k.card);
    }

    var rPeso = await pedirJson(srv.porta,"/api/conferencia?id="+A);
    var margemPeso = CalculoML.avaliar(achadoA.venda.preco,123,ContaDoProduto.parametros(CUSTOS,ContaDoProduto.medidoDo(achadoA,null,recusadoPeso)).cfg).margemContribuicaoPct;
    conferir("recusado arquivado usa o mesmo peso declarado do card", pct(rPeso.candidatos.filter(function(c){return c.indice===1000;})[0].margemPct), pct(margemPeso));
    var zeroArquivado=rPeso.candidatos.filter(function(c){return c.indice===1;})[0];
    conferir("zero no snapshot não recua para outro custo calculado",[zeroArquivado.custo,zeroArquivado.margemPct],[null,null]);
    var parametrosIncertos=ContaDoProduto.parametros(CUSTOS,ContaDoProduto.medidoDo(cardIncerto,null,fornecedorIncerto));
    conferir("quantidade incerta sem kit no título também rejeita peso da unidade",parametrosIncertos.pesoFonte,"padrao");
    var margemIncerta=CalculoML.avaliar(259.9,20,parametrosIncertos.cfg).margemContribuicaoPct;
    var atualIncerto=await pedirJson(srv.porta,"/api/conferencia?id="+F);
    conferir("rota atual conserva quantidade incerta no peso e margem",pct(atualIncerto.candidatos[0].margemPct),pct(margemIncerta));
    fs.appendFileSync(path.join(tmpSrv,"dados/base/produtos.jsonl"),JSON.stringify({id:F,quando:Q1,pedido:"P1",nome:cardIncerto.nome,precoVenda:259.9,comissaoPct:12})+"\n");
    fs.writeFileSync(path.join(tmpSrv,"dados/base/snapshots",F+".jsonl"),JSON.stringify({quando:Q1,pedido:"P1",fornecedores:[fornecedorIncerto],recusados:[]})+"\n");
    var arquivadoIncerto=await pedirJson(srv.porta,"/api/conferencia?id="+F);
    conferir("rota arquivada usa quantidadeBanco também na decisão de peso",pct(arquivadoIncerto.candidatos[0].margemPct),pct(margemIncerta));
    /* o Histórico: o dado estava na base e não chegava — a foto do anúncio também */
    var rB = await pedirJson(srv.porta, "/api/conferencia?id=" + B);
    conferir("no Histórico, a foto do anúncio vem da linha da base", rB.fotoAlvo, linhaB.imagem);
    conferir("e o nome também (não o do meli.json da busca de agora)", rB.produto && rB.produto.nome, linhaB.nome);

    /* sem registro do card, a tela recebe o MOTIVO — e nenhuma margem inventada */
    var rD = await pedirJson(srv.porta, "/api/conferencia?id=" + D);
    var candD = (rD.candidatos || [])[0] || {};
    conferir("sem card, a conferência não pega a venda de outro lugar", rD.produto && rD.produto.venda, null);
    conferir("e a margem fica nula", candD.margemPct == null, true);
    conferir("e diz por quê", !!(rD.produto && typeof rD.produto.semVenda === "string" && rD.produto.semVenda.length > 20), true);
  } finally {
    if (srv) { try { await srv.encerrar(); } catch (e) { /* já saiu */ } }
    try { fs.rmSync(tmpSrv, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
  }
}

/* e a tela usa o motivo: sem venda, a linha diz por quê e a margem não fica muda */
conferir("a tela da conferência mostra o motivo quando não há venda",
  /c\.produto && c\.produto\.semVenda[\s\S]{0,900}conf__semvenda[\s\S]{0,200}c\.produto\.semVenda/.test(appSrc), true);
/* recorte da rota de um produto: do teste da URL até a resposta dele. Procura
   o NOME DO ARQUIVO entre aspas (o argumento do path.join), não a palavra — o
   comentário que explica por que ele saiu pode continuar citando-o. */
var srvSrc = fs.readFileSync(path.join(RAIZ, "server.js"), "utf8");
var iRota = srvSrc.indexOf('=== "/api/conferencia"');
var fRota = srvSrc.indexOf("id: idConf,", iRota);
var rota = iRota >= 0 && fRota > iRota ? srvSrc.slice(iRota, fRota) : "";
conferir("a rota da conferência foi achada no server.js", rota.length > 0, true);
conferir("e ela não lê a venda nem a comissão dos arquivos da busca de agora (meli.json, comissoes.json)",
  /"(meli|comissoes)\.json"/.test(rota), false);

function fechar() {
  console.log("");
  if (erros) {
    console.error(erros + " de " + casos + " conferências falharam — o mesmo produto sairia com " +
      "margens diferentes no card, no relatório ou na conferência.");
    process.exit(1);
  }
  console.log("a mesma margem em todo consumidor · " + casos + " conferências");
  process.exit(0);
}

conferenciaUsaAVendaDoCard().then(fechar, function (e) {
  conferir("a parte da conferência rodou até o fim (" + (e && e.message) + ")", false, true);
  fechar();
});
