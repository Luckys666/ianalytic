/* ============================================================
   testar-modo-foto-variante.js — TRAVA: o card de uma busca por foto diz a
   verdade sobre a foto, a opção de compra, a largura e a cor da margem

       node scripts/testar-modo-foto-variante.js

   POR QUE ESTA TRAVA EXISTE
   Em 11/11/2026, na primeira busca por foto feita com a versão que ia para
   quem baixa (uma escova elétrica de churrasqueira), o card saiu com quatro
   defeitos, e nenhum deu erro:

     1. A FOTO. A JoomPro foi consultada com a foto enviada (35 candidatos) e
        a conferência comparou os candidatos com ela — mas o card mostrava a
        foto de um anúncio do Mercado Livre no topo e ao lado de cada
        fornecedor, e não dizia quantos candidatos cada foto trouxe. Quem
        buscou concluiu que a foto dele não tinha sido usada.
     2. A OPÇÃO DE COMPRA. O fornecedor em destaque vendia luvas (R$ 5,54),
        esponja avulsa (R$ 18,33), escova avulsa (R$ 18,33) e o aparelho
        (R$ 106). A regra de preço escolheu a esponja: custo de R$ 18,33,
        margem de 38,3% em verde, selo "foto conferida". Ninguém leu o nome.
     3. A LARGURA. A lista de anúncios de referência passava 313 px da borda
        do card em 1366 px e 631 px em 390 px, por causa de uma frase de 110
        caracteres repetida em cada linha, numa célula que não quebrava.
     4. A COR. A coluna de margem não tinha cor, e no chip a margem boa que
        ninguém conferiu saía com a mesma cor de uma margem ruim.

   O QUE ELA EXERCITA — a ponta da corrente, não a peça
   Monta uma busca por foto numa pasta descartável (dado inventado), passa
   pela coleta (com a JoomPro simulada), pela conferência de verdade
   (conferir-candidatos.js, com um CLI falso no lugar do modelo), por
   calcular → escolhas → montar-data, sobe o server.js dessa pasta e abre o
   card num Chromium sem interface, em 1366 e 390 px.
   ============================================================ */

"use strict";
var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var Coleta = require("./coleta.js");
var Variante = require("../nucleo/variante.js");
var CalculoML = require("../nucleo/calculo-ml.js");
var ContaDoProduto = require("../nucleo/conta-do-produto.js");
var Config = require("../nucleo/config.js");

var erros = 0, casos = 0;
function conferir(nome, obtido, esperado) {
  casos++;
  if (JSON.stringify(obtido) === JSON.stringify(esperado)) { console.log("  ok   " + nome); return true; }
  erros++;
  console.log("  FALHA " + nome);
  console.log("        esperado: " + JSON.stringify(esperado));
  console.log("        obtido:   " + JSON.stringify(obtido));
  return false;
}
function gravar(arq, obj) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, typeof obj === "string" || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj, null, 2));
}
function ler(arq) { return JSON.parse(fs.readFileSync(arq, "utf8")); }

/* ─────────────  a busca inventada  ───────────── */
var PEDIDO = "teste-foto";
var FOTO_REL = "dados/pedidos/" + PEDIDO + "/foto-1.png";
var PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function hex(n) { return ("00000000000000000000000" + n.toString(16)).slice(-24).replace(/^0/, "a"); }
var seqVariante = 1;
/* um fornecedor: título + opções [nome, preço] */
function fornecedor(n, titulo, opcoes) {
  var id = hex(0xf000 + n);
  var vars = opcoes.map(function (o) { return { id: hex(0xe0000 + seqVariante++), nome: o[0], preco: o[1] }; });
  var precos = { payload: { prices: [{ minPrice: Math.min.apply(null, vars.map(function (v) { return v.preco; })),
    maxPrice: Math.max.apply(null, vars.map(function (v) { return v.preco; })), minQuantity: 10 }],
    minTotalQuantity: 10, variants: {} } };
  vars.forEach(function (v) { precos.payload.variants[v.id] = { pricePerItem: { amount: v.preco }, minQuantity: 10 }; });
  return { id: id, titulo: titulo, vars: vars, precos: precos,
    produto: { payload: { name: titulo, attributes: [],
      variants: vars.map(function (v) { return { id: v.id, mainAttribute: { key: "Especificações", value: v.nome } }; }) } } };
}

/* O formato do caso real: a maioria das opções é peça avulsa, e o aparelho é
   a mais cara. A mediana cai na peça avulsa. Os preços são inventados, e o do
   anúncio fica abaixo do frete grátis de propósito: acima dele o peso
   estimado deixa a margem "a confirmar", que é outra regra, com outra trava
   (testar-peso-estimado.js). */
var APARELHO = fornecedor(1, "Escova Elétrica de Limpeza para Churrasqueira Sem Fio", [
  ["1 pair of gloves", 2], ["Scouring pad", 6], ["Steel brush", 6],
  ["Electric cleaning brush (neutral color box)", 30]]);
/* só peças: nenhuma opção é o produto */
var SO_REFIL = fornecedor(2, "Escova Elétrica para Churrasqueira Cabeça de Reposição", [
  ["Scouring pad brush head", 4], ["Wire brush head", 5]]);
/* uma opção só, e o nome é a cor: é o produto */
var UMA_COR = fornecedor(3, "Escova Elétrica Dobrável para Churrasco", [["Black", 32]]);
/* o nome não deixa decidir */
var INDECISO = fornecedor(4, "Escova Elétrica para Churrasqueira Recarregável", [["Customized", 7]]);
/* dois conjuntos e uma peça: a conta tem de ficar com o conjunto mais barato */
var CONJUNTOS = fornecedor(5, "Escova Elétrica para Churrasqueira com Luz", [
  ["A separate brush head", 5], ["Electric barbecue brush single head set", 25],
  ["Electric barbecue brush double head set", 31]]);
/* segundo anúncio: o único fornecedor só vende refil */
var SO_REFIL_2 = fornecedor(6, "Rolo de Arame para Escova Elétrica de Churrasqueira", [
  ["Wire brush head", 4], ["Cotton brush head", 3]]);

/* A leitura dos nomes roda em lotes, e um lote pode ficar sem resposta. Este
   fornecedor é o que o CLI falso deixa sem responder: a opção dele continua a
   da regra de preço (a esponja de R$ 4), mais barata que qualquer confirmada. */
var SEM_RESPOSTA = fornecedor(7, "Escova Elétrica SEMRESPOSTA para Churrasqueira", [
  ["1 pair of gloves", 1], ["Scouring pad", 4], ["Steel brush", 4],
  ["Electric cleaning brush (color box)", 29]]);

/* Quarto anúncio, de material declarado, em que NINGUÉM teve a opção lida (o
   CLI falso não responde a nenhum dos dois). O de prata tem duas opções; o de
   liga de zinco, uma só e mais barata. Identidade manda: o de liga não pode
   passar na frente por "não ter o que ler". */
var PRATA = fornecedor(8, "Pingente coração prata 925 SEMRESPOSTA", [["Prata 925 pequeno", 12], ["Prata 925 grande", 14]]);
var LIGA = fornecedor(9, "Pingente coração liga de zinco SEMRESPOSTA", [["Silver color", 2]]);
/* mesmo material do anúncio, UMA opção só, um pouco mais caro que o de duas:
   sem leitura nenhuma ele não pode ganhar o destaque só por ter uma opção */
var PRATA_UNICA = fornecedor(10, "Pingente coração vazado prata 925 SEMRESPOSTA", [["Prata 925", 13]]);

/* Nomes que não dizem nada ("A", "B", "C"): o CLI falso — como o modelo faria,
   seguindo a regra do prompt — confirma as três. A barata é uma peça. O piso
   de preço entre as CONFIRMADAS é o que segura. */
var LETRAS = fornecedor(11, "Escova Elétrica para Churrasqueira Modelo 2026", [["A", 1], ["B", 34], ["C", 36]]);

/* Fornecedor SEM LISTA DE OPÇÕES (LUC-508, herdado da LUC-403): a JoomPro
   devolve só a faixa de preço (`prices[0]` de R$ 20 a R$ 40) e `variants: []`.
   A conta usa o piso da faixa, e ninguém leu opção nenhuma — com preços
   diferentes na faixa, há opções que ninguém viu. Ele não pode sair verde
   como se a opção tivesse sido conferida. O de faixa de preço único não tem
   opção a errar. */
function semLista(n, titulo, min, max) {
  var id = hex(0xf000 + n);
  return { id: id, titulo: titulo, vars: [],
    precos: { payload: { prices: [{ minPrice: min, maxPrice: max, minQuantity: 10 }], minTotalQuantity: 10, variants: {} } },
    produto: { payload: { name: titulo, attributes: [], variants: [] } } };
}
var SEM_LISTA = semLista(12, "Escova Elétrica Compacta para Churrasqueira SEMRESPOSTA", 20, 40);
var SEM_LISTA_UNICA = semLista(13, "Escova Elétrica Compacta para Grelha SEMRESPOSTA", 22, 22);
/* sem lista e sem o teto da faixa: ninguém sabe se há outras opções (revisão r2) */
var SEM_TETO = semLista(15, "Escova Elétrica Compacta Recarregável SEMRESPOSTA", 25, null);
/* no mesmo anúncio, um fornecedor com a opção lida e confirmada, mais caro:
   o de lista ausente (R$ 20) não pode passar na frente dele por ser barato */
var COMPACTA_LIDA = fornecedor(14, "Escova Elétrica Compacta para Churrasqueira com Bateria", [["Electric brush with battery", 30]]);

var TODOS = {};
[APARELHO, SO_REFIL, UMA_COR, INDECISO, CONJUNTOS, SO_REFIL_2, SEM_RESPOSTA, PRATA, LIGA, PRATA_UNICA, LETRAS,
  SEM_LISTA, SEM_LISTA_UNICA, COMPACTA_LIDA, SEM_TETO].forEach(function (f) { TODOS[f.id] = f; });

function resposta(status, corpo) {
  return { ok: function () { return status >= 200 && status < 300; }, status: function () { return status; },
    json: async function () { return corpo; }, text: async function () { return String(corpo); },
    body: async function () { return PNG; } };
}
/* A JoomPro simulada. `porFoto[k]` = ids que a k-ésima foto enviada devolve;
   `falha[k]` = status do envio dessa foto (a falha de envio é o caso que não
   pode virar "0 candidatos"). */
function joomproFalsa(porFoto, falha) {
  var envio = 0;
  return {
    post: async function (rota, opcoes) {
      if (rota === "/main-api/search/getImageEmbedding") {
        var k = envio++;
        if (falha && falha[k]) return resposta(falha[k], {});
        return resposta(200, { payload: { id: "img-" + k } });
      }
      if (rota === "/main-api/search/byImage") {
        var n = parseInt(String(opcoes.data.embeddingId).replace("img-", ""), 10);
        return resposta(200, { payload: { items: (porFoto[n] || []).map(function (f) {
          return { content: { product: { id: f.id } } }; }) } });
      }
      if (rota === "/main-api/products/prices") return resposta(200, TODOS[opcoes.data.productId].precos);
      var m = /^\/main-api\/products\/([a-f0-9]{24})$/.exec(rota);
      if (m) return resposta(200, TODOS[m[1]].produto);
      return resposta(404, {});
    },
    get: async function () { return resposta(200, "foto"); }
  };
}

var ANUNCIOS = [
  { id: "MLB9200000001", nome: "Escova De Limpeza Elétrica Para Churrasqueira", preco: 70,
    porFoto: [[APARELHO, SO_REFIL, UMA_COR], [APARELHO, INDECISO, CONJUNTOS, SEM_RESPOSTA]] },
  { id: "MLB9200000002", nome: "Escova Elétrica Rotativa Para Grelha", preco: 60,
    porFoto: [[SO_REFIL_2], [SO_REFIL_2]] },
  /* terceiro anúncio: o envio da foto ENVIADA falha (500), e os candidatos
     vêm só da foto do anúncio — o card tem de dizer isso, não "0 candidatos" */
  { id: "MLB9200000003", nome: "Escova Elétrica Portátil Para Churrasqueira", preco: 70,
    porFoto: [[APARELHO], [CONJUNTOS, LETRAS]], falha: [500] },
  { id: "MLB9200000004", nome: "Pingente Prata 925 Coração", preco: 70,
    porFoto: [[PRATA, LIGA, PRATA_UNICA], [PRATA, LIGA]] },
  /* quinto anúncio: os dois fornecedores vêm sem lista de opções (LUC-508) */
  { id: "MLB9200000005", nome: "Escova Elétrica Compacta Para Churrasqueira", preco: 70,
    porFoto: [[SEM_LISTA, SEM_LISTA_UNICA, COMPACTA_LIDA], [SEM_LISTA, SEM_TETO]] }
];

/* ─────────────  o CLI falso  ─────────────
   Responde às duas perguntas da conferência. Na da FOTO aprova todo mundo. Na
   da OPÇÃO DE COMPRA lê o nome de cada opção: peça/luva/refil = NAO,
   "Customized" = DUVIDA, o resto = SAO. O que a trava mede é o que a esteira
   FAZ com a resposta, não a inteligência de quem responde. */
var FAUX = [
  "var s='';process.stdin.on('data',function(d){s+=d;}).on('end',function(){",
  "  var out=[];",
  "  if(/OP\\u00c7\\u00c3O DE COMPRA/.test(s)){",
  "    var atual=null,sao=[],nao=[],duv=[];",
  "    function fecha(){if(atual!=null)out.push('#'+atual+' SAO=['+sao+'] NAO=['+nao+'] DUVIDA=['+duv+']');sao=[];nao=[];duv=[];}",
  "    s.split('\\n').forEach(function(l){",
  "      var c=/^#(\\d+) \\u2014 /.exec(l); if(c){fecha();atual=/SEMRESPOSTA/.test(l)?null:c[1];return;}",
  "      var o=/^\\s+(\\d+)\\) (.*) \\u2014 R\\$/.exec(l); if(!o||atual==null)return;",
  "      if(/customized/i.test(o[2]))duv.push(o[1]);",
  "      else if(/glove|pad|head\\b(?! set)|steel brush$/i.test(o[2])&&!/ set$/i.test(o[2]))nao.push(o[1]);",
  "      else sao.push(o[1]);",
  "    });fecha();",
  "  } else {",
  "    s.split('\\n').forEach(function(l){var m=/^(\\d+): /.exec(l);if(m)out.push('#'+m[1]+' FALHA=[] DUVIDA=[] NOTA=');});",
  "  }",
  "  process.stdout.write(out.join('\\n')+'\\n');",
  "});"
].join("\n");

function rodar(raiz, script, args, env) {
  return childProcess.spawnSync(process.execPath, [path.join(raiz, "scripts", script)].concat(args || []),
    { cwd: raiz, encoding: "utf8", env: Object.assign({}, process.env, env || {}) });
}

function esteira(raiz) {
  var env = { JOOM_MIN_CONTRIBUICAO_PCT: "-100000", JOOM_SEM_VISAO: "1", JOOM_EXIGIR_VISAO: "1" };
  var log = "";
  ["calcular.js", "escolhas-da-funcao.js", "montar-data.js"].forEach(function (s) {
    var r = rodar(raiz, s, [], env);
    log += r.stdout + r.stderr;
    if (r.status !== 0) throw new Error(s + " saiu com " + r.status + ":\n" + r.stdout + r.stderr);
  });
  var janela = {};
  new Function("window", fs.readFileSync(path.join(raiz, "data.js"), "utf8"))(janela);
  return { dados: janela.JOOM_DATA, log: log };
}

/* A pasta descartável fica no temp do sistema — como nas outras travas que
   montam a esteira (testar-medida.js) — ou onde JOOM_TESTES_DIR mandar. Antes
   de apagar, confere que o alvo é mesmo uma
   pasta criada aqui: dentro da base e com o prefixo desta trava. */
var BASE_TMP = process.env.JOOM_TESTES_DIR
  ? path.resolve(process.env.JOOM_TESTES_DIR, "modo-foto-variante") : os.tmpdir();
fs.mkdirSync(BASE_TMP, { recursive: true });
var tmp = fs.mkdtempSync(path.join(BASE_TMP, "joom-foto-variante-"));
var dirFaux = fs.mkdtempSync(path.join(BASE_TMP, "joom-faux-variante-"));
function limpar() {
  [tmp, dirFaux].forEach(function (d) {
    var alvo = path.resolve(d);
    if (path.dirname(alvo) !== path.resolve(BASE_TMP) || !/^joom-(foto|faux)-variante-/.test(path.basename(alvo))) return;
    try { fs.rmSync(alvo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { /* fica para o sistema */ }
  });
}

(async function () {
  /* a pasta descartável: o código desta árvore, os padrões de config, a tela */
  /* DE scripts/ SÓ VAI CÓDIGO (.js). É nessa pasta que moram as sessões
     logadas (sessao.json, sessao-pulse.json, pool-sessoes.json): copiar
     "todo .json" levaria credencial para uma pasta temporária. Do nucleo/ vão
     também os .json, que são do pacote (parceria.json). */
  ["scripts", "nucleo"].forEach(function (d) {
    var aceita = d === "scripts" ? /\.js$/ : /\.(js|json)$/;
    fs.cpSync(path.join(RAIZ, d), path.join(tmp, d), { recursive: true,
      filter: function (src) { return !/[\\/]fixtures([\\/]|$)/.test(src) && (fs.statSync(src).isDirectory() || aceita.test(src)); } });
  });
  conferir("a pasta descartável não recebe arquivo de sessão",
    fs.readdirSync(path.join(tmp, "scripts")).filter(function (n) { return /\.json$/.test(n); }), []);
  ["server.js", "index.html", "app.js", "styles.css", "office3d.js", "package.json", "data.demo.js"].forEach(function (f) {
    if (fs.existsSync(path.join(RAIZ, f))) fs.copyFileSync(path.join(RAIZ, f), path.join(tmp, f));
  });
  fs.readdirSync(path.join(RAIZ, "config")).filter(function (f) { return /\.padrao\.json$/.test(f); })
    .forEach(function (f) { gravar(path.join(tmp, "config", f), fs.readFileSync(path.join(RAIZ, "config", f))); });

  var fotoAbs = path.join(tmp, FOTO_REL);
  gravar(fotoAbs, PNG);
  gravar(path.join(tmp, "dados", "pedidos", "ULTIMO.json"), { id: PEDIDO, pasta: "dados/pedidos/" + PEDIDO,
    palavraChave: null, fotos: [{ arquivo: "foto-1.png" }] });
  gravar(path.join(tmp, "dados", "pedidos", PEDIDO, "pedido.json"), { id: PEDIDO });

  var fila = path.join(tmp, "dados", "fila");
  var agora = new Date().toISOString();
  var urlAnuncio = "https://exemplo.invalid/anuncio.jpg";
  gravar(path.join(fila, "meli.json"), { pedido: PEDIDO, palavraChave: "", geradoEm: agora, origem: "modo-foto",
    produtos: ANUNCIOS.map(function (a) { return { id: a.id, nome: a.nome, menorPreco: a.preco, precoAlvo: a.preco }; }) });
  gravar(path.join(fila, "jobs.json"), ANUNCIOS.map(function (a) { return { id: a.id, nome: a.nome, fotos: [FOTO_REL, urlAnuncio] }; }));
  /* cinco anúncios de referência no primeiro produto, todos sem visita medida
     e com o mesmo motivo — é o que enchia a linha */
  var idsRef = [ANUNCIOS[0].id, "MLB9200000011", "MLB9200000012", "MLB9200000013", "MLB9200000014"];
  var refs = {};
  refs[ANUNCIOS[0].id] = idsRef.map(function (id, i) {
    return { id: id, imagem: urlAnuncio, vendedor: "VENDEDORDEEXEMPLOCOMNOMELONGO" + i, preco: 200 + i, vendasMes: i, avaliacoes: 15, nota: 4.1 };
  });
  gravar(path.join(fila, "referencias.json"), refs);
  var estados = {};
  idsRef.concat([ANUNCIOS[1].id]).forEach(function (id) {
    estados[id] = { estado: "indisponivel", motivo: "nao_informado_ml", valor: null, pedido: PEDIDO, quando: agora,
      fonte: "mercado_livre", escopo: "desconhecido", cobertura: { medidos: 0, total: 1 }, serie: null };
  });
  gravar(path.join(fila, "visitas.json"), { pedido: PEDIDO, geradoEm: agora, fonte: "mercado_livre", janelaDias: 150, itens: {}, estados: estados });
  gravar(path.join(fila, "fichas.json"), ANUNCIOS.reduce(function (o, a) {
    o[a.id] = { nome: a.nome, oQueE: "escova elétrica rotativa para churrasqueira",
      obrigatorias: [{ item: "Elétrica rotativa", precisa: "escova motorizada, não manual" }], desejaveis: [] };
    return o;
  }, {}));

  /* ── 1. a coleta: a foto enviada vai primeiro, e cada foto diz o que trouxe ── */
  console.log("1. a coleta consulta a JoomPro com a foto enviada e diz o que cada foto trouxe");
  for (var i = 0; i < ANUNCIOS.length; i++) {
    var a = ANUNCIOS[i];
    var saida = await Coleta.processar(joomproFalsa(a.porFoto, a.falha), { id: a.id, nome: a.nome, fotos: [fotoAbs, urlAnuncio] });
    if (i === 0) {
      conferir("a foto principal do resultado é a enviada", saida.fotoAlvo, fotoAbs);
      conferir("cada foto registra quantos candidatos trouxe",
        saida.buscas.map(function (b) { return [b.foto, b.achados]; }), [[1, 3], [2, 4]]);
      conferir("o log diz de qual foto veio cada conjunto", Coleta.resumoPorFoto(saida),
        "por foto → foto 1 (arquivo enviado): 3 candidatos · foto 2 (anúncio): 4 candidatos · 6 diferentes no total");
    }
    /* o caminho que a esteira grava é relativo à pasta do projeto */
    saida.fotoAlvo = FOTO_REL; saida.fotos = [FOTO_REL, urlAnuncio];
    saida.candidatos.forEach(function (c) { c.img = fotoAbs; c.funcao = "exato"; });
    gravar(path.join(tmp, "dados", "resultados", a.id + ".json"), saida);
  }

  var falhou = await Coleta.processar(joomproFalsa(ANUNCIOS[0].porFoto, [500]),
    { id: "MLB9200000003", nome: "Escova", fotos: [fotoAbs, urlAnuncio] });
  conferir("envio da foto que falha fica registrado como falha, não como zero",
    [!!falhou.buscas[0].erro, falhou.buscas[0].achados, /foto 1: /.test(falhou.erro || "")], [true, undefined, true]);
  conferir("e o log diz que FALHOU, com o motivo",
    /foto 1 \(arquivo enviado\): FALHOU — getImageEmbedding: 500/.test(Coleta.resumoPorFoto(falhou)), true);

  /* ── 2. sem ninguém ler o nome da opção: a regra de preço erra, e o card NÃO afirma ── */
  console.log("\n2. sem a leitura do nome, a opção sai pelo preço — e fica marcada como a confirmar");
  var res0 = ler(path.join(tmp, "dados", "resultados", ANUNCIOS[0].id + ".json"));
  res0.candidatos.forEach(function (c) { c.visaoMatch = true; c.conferencia = { falhou: [], duvida: [], nota: null, de: 1 }; });
  gravar(path.join(tmp, "dados", "resultados", ANUNCIOS[0].id + ".json"), res0);
  var antes = esteira(tmp).dados;
  var cardAntes = antes.achados.filter(function (x) { return x.id === ANUNCIOS[0].id; })[0];
  var apAntes = cardAntes && cardAntes.custo.fornecedores.filter(function (f) { return f.url.indexOf(APARELHO.id) >= 0; })[0];
  conferir("a regra de preço fica com a peça avulsa (é o defeito que a leitura do nome corrige)",
    apAntes && [apAntes.variante, apAntes.valor], ["Scouring pad", 6]);
  conferir("e o card registra que ninguém conferiu a opção", apAntes && apAntes.varianteConferida, null);

  /* ── 3. a conferência de verdade, com o CLI falso ── */
  console.log("\n3. a conferência lê o nome das opções dos fornecedores que a foto aprovou");
  var fauxJs = path.join(dirFaux, "faux-claude.js");
  fs.writeFileSync(fauxJs, FAUX);
  var faux = fauxJs;
  if (process.platform === "win32") {
    faux = path.join(dirFaux, "faux-claude.cmd");
    fs.writeFileSync(faux, "@node " + JSON.stringify(fauxJs) + " %*" + String.fromCharCode(13, 10));
  } else {
    fs.writeFileSync(fauxJs, "#!/usr/bin/env node\n" + FAUX);
    fs.chmodSync(fauxJs, 493);
  }
  /* a margem livre, como na esteira acima: esta trava mede a leitura das
     OPÇÕES, e desde o corte 1 (13/11/2026) quem não fecha a margem nem vai à
     foto — o fornecedor de conjuntos caros sairia antes de ter a opção lida */
  var conf = rodar(tmp, "conferir-candidatos.js", ANUNCIOS.map(function (x) { return x.id; }), {
    JOOM_VISAO_CMD: faux, JOOM_VISAO_TIMEOUT_MS: "60000", JOOM_VISAO_TENTATIVAS: "1", JOOM_VISAO_ISOLADA: "0",
    JOOM_MIN_CONTRIBUICAO_PCT: "-100000" });
  if (conf.status !== 0) console.log(conf.stdout + conf.stderr);
  var res1 = ler(path.join(tmp, "dados", "resultados", ANUNCIOS[0].id + ".json"));
  function cand(res, f) { return res.candidatos.filter(function (c) { return c.productId === f.id; })[0]; }
  var regAp = cand(res1, APARELHO).variantesConferidas;
  conferir("a foto aprovou os candidatos (a trava não mede o vazio)",
    res1.candidatos.map(function (c) { return c.visaoMatch; }), [true, true, true, true, true, true]);
  conferir("no fornecedor do aparelho, só o aparelho é o produto",
    regAp && [regAp.sao, regAp.nao.length, regAp.duvida.length], [[APARELHO.vars[3].id], 3, 0]);
  conferir("a contagem vai para o resultado, com quem ficou sem opção confirmada",
    res1.conferenciaFicha && res1.conferenciaFicha.variantes,
    /* o fornecedor só de refil sai pela regra de peça avulsa (corte 3),
       sem chamada ao modelo — e isso é contado */
    { fornecedores: 6, comOpcaoConfirmada: 3, semOpcaoConfirmada: 2, semResposta: 1, decididosPorRegra: 1 });
  conferir("fornecedor que ficou sem resposta não ganha registro inventado", cand(res1, SEM_RESPOSTA).variantesConferidas, undefined);
  conferir("e o log diz quantos ficaram sem resposta", /opção de compra: 3 de 6 aprovado\(s\) com a opção do produto confirmada pelo nome · 2 sem nenhuma opção confirmada \(saem da conta\) · 1 SEM RESPOSTA/.test(conf.stdout), true);

  /* o conserto barato de uma busca já conferida: só a opção de compra, só a
     busca atual, com a trava da busca e dizendo como refazer painel e Histórico */
  var travaTeste = path.join(tmp, "dados", "trava-da-busca.json");
  var soOpcoes = rodar(tmp, "conferir-candidatos.js", ["--so-variantes"], { JOOM_TRAVA_ARQ: travaTeste,
    JOOM_VISAO_CMD: faux, JOOM_VISAO_TIMEOUT_MS: "60000", JOOM_VISAO_TENTATIVAS: "1", JOOM_VISAO_ISOLADA: "0" });
  conferir("--so-variantes roda sobre a busca atual e diz como refazer o painel e o Histórico",
    [soOpcoes.status, new RegExp("relendo a opção de compra de " + ANUNCIOS.length + " produto\\(s\\) — consome o uso pago").test(soOpcoes.stdout),
      /montar-data\.js --final/.test(soOpcoes.stdout)], [0, true, true]);
  gravar(travaTeste, { pid: process.pid, dono: "outra busca (teste)", em: Date.now(), batimento: Date.now() });
  var soOpcoesOcupado = rodar(tmp, "conferir-candidatos.js", ["--so-variantes"], { JOOM_TRAVA_ARQ: travaTeste, JOOM_VISAO_CMD: faux });
  conferir("--so-variantes recusa com uma busca em andamento, em vez de gravar por cima dela",
    [soOpcoesOcupado.status, /Já existe uma busca em andamento/.test(soOpcoesOcupado.stderr)], [1, true]);
  fs.rmSync(travaTeste, { force: true });
  /* busca atual ilegível não é "nada a reler": sai com erro e diz o que fazer */
  var meliBom = fs.readFileSync(path.join(fila, "meli.json"), "utf8");
  fs.writeFileSync(path.join(fila, "meli.json"), "{ isto não é json");
  var soOpcoesIlegivel = rodar(tmp, "conferir-candidatos.js", ["--so-variantes"], { JOOM_TRAVA_ARQ: travaTeste, JOOM_VISAO_CMD: faux });
  fs.writeFileSync(path.join(fila, "meli.json"), meliBom);
  conferir("--so-variantes com a busca atual ilegível sai com erro, não com \"nada a reler\"",
    [soOpcoesIlegivel.status, /não foi possível ler a busca atual/.test(soOpcoesIlegivel.stderr), /nada a reler/.test(soOpcoesIlegivel.stdout)],
    [1, true, false]);

  /* ── 4. a esteira usa a opção confirmada, e tira da conta quem não tem ── */
  console.log("\n4. a conta usa a opção confirmada; na dúvida, o fornecedor não entra — e isso é dito");
  var depois = esteira(tmp);
  var d = depois.dados;
  var card = d.achados.filter(function (x) { return x.id === ANUNCIOS[0].id; })[0];
  function forn(c, f) { return c && c.custo.fornecedores.filter(function (x) { return x.url.indexOf(f.id) >= 0; })[0]; }
  function fora(c, f) { return c && c.custo.descartados.filter(function (x) { return x.url.indexOf(f.id) >= 0; })[0]; }
  var ap = forn(card, APARELHO);
  conferir("o custo do fornecedor do aparelho é o do APARELHO, não o da peça avulsa",
    ap && [ap.variante, ap.valor, ap.varianteConferida], ["Electric cleaning brush (neutral color box)", 30, { status: "confirmada", motivo: null }]);
  conferir("a posição aponta para a opção certa na página do fornecedor", ap && [ap.variantePos, ap.varianteDe], [4, 4]);
  var cj = forn(card, CONJUNTOS);
  conferir("entre duas opções confirmadas, fica a mais barata delas (não a peça de R$ 5)",
    cj && [cj.variante, cj.valor], ["Electric barbecue brush single head set", 25]);
  var cor = forn(card, UMA_COR);
  conferir("opção única com nome de cor continua valendo", cor && [cor.variante, cor.valor, cor.varianteConferida.status], ["Black", 32, "confirmada"]);
  conferir("fornecedor só de peças sai da conta", [!!forn(card, SO_REFIL), !!fora(card, SO_REFIL)], [false, true]);
  conferir("com o motivo escrito", fora(card, SO_REFIL) && fora(card, SO_REFIL).motivo,
    "nenhuma opção deste fornecedor é o produto do anúncio (opções lidas: Scouring pad brush head · Wire brush head)");
  conferir("nome que não deixa decidir também não entra (na dúvida, não entra)",
    [!!forn(card, INDECISO), fora(card, INDECISO) && fora(card, INDECISO).motivo],
    [false, "não foi possível confirmar qual opção deste fornecedor é o produto do anúncio (opções lidas: Customized)"]);
  conferir("o card conta quantos saíram pela opção de compra", card && card.custo.descartadosPorVariante, 2);
  conferir("o destaque não é reordenado: é o mais barato entre os confirmados", card && card.custo.fornecedores[0].valor, 25);
  /* a falha parcial: o fornecedor sem resposta custa R$ 4 pela regra de preço
     e NÃO pode passar na frente dos confirmados por ser mais barato */
  var semResp = forn(card, SEM_RESPOSTA);
  var ordem = card ? card.custo.fornecedores.map(function (f) { return f.valor; }) : [];
  conferir("fornecedor cuja opção ninguém leu fica no card, com a opção marcada como não lida",
    semResp && [semResp.variante, semResp.valor, semResp.varianteConferida], ["Scouring pad", 4, null]);
  conferir("mas vai para trás dos que tiveram a opção confirmada — o barato não lido não vira destaque",
    ordem, [25, 30, 32, 4]);
  conferir("produto cujo único fornecedor só vende refil sai do painel",
    d.achados.some(function (x) { return x.id === ANUNCIOS[1].id; }), false);
  conferir("e vira contador, com a lista de quem ficou de fora",
    [d.ocultadosSemVariante, (d.semVariante || []).map(function (x) { return [x.id, x.candidatosSemOpcao]; })],
    [1, [[ANUNCIOS[1].id, 1]]]);
  conferir("o log da esteira diz o que a leitura do nome fez",
    /opção de compra pelo nome: 6 fornecedor\(es\) com a opção do produto confirmada · 3 sem opção confirmada/.test(depois.log), true);

  /* ── 4b. herdados da LUC-403 (LUC-508) ── */
  console.log("\n4b. herdados da LUC-403: opção sem lista, barra de progresso e custo da conferência");
  /* (c) fornecedor sem lista de opções: com faixa de preço, há opção que ninguém viu */
  var cardSemLista = d.achados.filter(function (x) { return x.id === ANUNCIOS[4].id; })[0];
  var sl = forn(cardSemLista, SEM_LISTA), slu = forn(cardSemLista, SEM_LISTA_UNICA);
  conferir("fornecedor sem lista de opções e com faixa de preço (R$ 20 a R$ 40): a opção fica a confirmar",
    sl && [sl.valor, ContaDoProduto.opcaoAConfirmar(sl)], [20, true]);
  conferir("sem lista e com um preço só na faixa: não há opção a errar",
    slu && [slu.valor, ContaDoProduto.opcaoAConfirmar(slu)], [22, false]);
  var st = forn(cardSemLista, SEM_TETO);
  conferir("sem lista e sem o teto da faixa: não se sabe se há outras opções, a opção fica a confirmar",
    st && [st.valor, st.opcoesSemLista, ContaDoProduto.opcaoAConfirmar(st)], [25, { min: 25, max: null }, true]);
  conferir("e o sem lista de faixa vai para trás do que teve a opção confirmada — o barato não lido não vira destaque",
    cardSemLista && cardSemLista.custo.fornecedores.map(function (f) { return f.valor; }), [22, 30, 20, 25]);

  /* (a) a etapa "painel" da barra de progresso: as parcelas somam a busca inteira */
  var progresso = ler(path.join(tmp, "dados", "pedidos", PEDIDO, "progresso.json"));
  var etapaPainel = (progresso.etapas || []).filter(function (e) { return e.chave === "painel"; })[0] || {};
  var parcelas = String(etapaPainel.detalhe || "").split(" · ").map(function (p) { return parseInt(p, 10); });
  conferir("a etapa \"painel\" da barra conta o produto cortado pela opção de compra",
    / · 1 sem opção de compra confirmada/.test(etapaPainel.detalhe || ""), true);
  conferir("e as parcelas da etapa somam todos os anúncios da busca (" + ANUNCIOS.length + ")",
    [parcelas.every(function (n) { return isFinite(n); }), parcelas.reduce(function (s, n) { return s + n; }, 0)], [true, ANUNCIOS.length]);

  /* (b) a tela de conferência de um produto CORTADO usa o custo da conta da
     busca, não a mediana das opções: o fornecedor só de refil custa R$ 3 na
     lista dos que não servem (a regra de preço), e a mediana dele é R$ 4 */
  var srvConf = childProcess.spawn(process.execPath, ["server.js"], { cwd: tmp,
    env: Object.assign({}, process.env, { PORTA: "0", JOOM_SEM_VIGIA: "1" }) });
  var saidaConf = "", urlConf = null;
  srvConf.stdout.on("data", function (x) { saidaConf += x; var m = saidaConf.match(/http:\/\/(?:127\.0\.0\.1|localhost):(\d+)/); if (m) urlConf = "http://127.0.0.1:" + m[1]; });
  srvConf.stderr.on("data", function (x) { saidaConf += x; });
  var linhaRefil = null, conferenciaCortado = null;
  try {
    for (var tc = 0; tc < 150 && !urlConf; tc++) await new Promise(function (r) { setTimeout(r, 100); });
    if (!urlConf) throw new Error("o server.js da pasta de teste não subiu:\n" + saidaConf);
    conferenciaCortado = await (await fetch(urlConf + "/api/conferencia?id=" + ANUNCIOS[1].id)).json();
    linhaRefil = (conferenciaCortado.candidatos || []).filter(function (c) { return String(c.url || "").indexOf(SO_REFIL_2.id) >= 0; })[0];
  } finally { srvConf.kill(); }
  var refilNaLista = ((d.semVariante || [])[0] || {}).descartados;
  conferir("conferência de produto cortado pela opção: o custo é o da conta da busca (R$ 3), não a mediana (R$ 4)",
    linhaRefil && [linhaRefil.custo, linhaRefil.custoOrigem === "medido"], [3, false]);
  conferir("e é o mesmo custo da lista dos que não servem, que o corte agora carrega",
    [refilNaLista && refilNaLista.length, refilNaLista && refilNaLista[0] && refilNaLista[0].custoEfetivo], [1, 3]);
  /* mas esse custo é o de uma opção que a leitura RECUSOU: a conferência não
     calcula margem sobre ele e diz por que (revisão r2 do #173) */
  conferir("a opção recusada pela conta não ganha margem na conferência, e o motivo vem junto",
    linhaRefil && [linhaRefil.aprovado, linhaRefil.margemPct, /nenhuma opção deste fornecedor é o produto/.test(linhaRefil.foraDaConta || ""),
      /não confirmada como o custo do produto/.test(linhaRefil.custoOrigem || "")], [true, null, true, true]);

  /* ── 5. a foto de referência e a origem de cada candidato ── */
  console.log("\n5. o card de uma busca por foto usa a foto enviada e diz de qual foto veio cada coisa");
  conferir("a referência do card é a foto enviada", card && card.fotoReferencia, { origem: "enviada", url: "/" + FOTO_REL });
  conferir("foto a foto, o card sabe quantos candidatos vieram e de onde",
    card && [card.custo.buscas, card.custo.candidatosUnicos],
    [[{ foto: 1, origem: "enviada", achados: 3, falhou: false, vazio: false },
      { foto: 2, origem: "anuncio", achados: 4, falhou: false, vazio: false }], 6]);
  conferir("o fornecedor que apareceu nas duas fotos diz isso",
    ap && ap.vistoEm, [{ foto: 1, origem: "enviada" }, { foto: 2, origem: "anuncio" }]);

  /* sem NENHUMA opção lida no produto, o degrau da opção não existe: a ordem
     é a de identidade de sempre (material), e não "quem tem uma opção só" */
  var cardPrata = d.achados.filter(function (x) { return x.id === ANUNCIOS[3].id; })[0];
  conferir("sem leitura nenhuma, a ordem é a de sempre: material primeiro, depois preço — ter uma opção só não promove ninguém",
    cardPrata && cardPrata.custo.fornecedores.map(function (f) { return f.valor; }), [12, 13, 2]);
  var cardFalha = d.achados.filter(function (x) { return x.id === ANUNCIOS[2].id; })[0];
  var letras = forn(cardFalha, LETRAS);
  conferir("opções com nome que não diz nada, todas confirmadas: o piso entre as confirmadas segura a peça de R$ 1",
    letras && [letras.variante, letras.valor, letras.varianteConferida.status], ["B", 34, "confirmada"]);
  conferir("foto enviada cujo envio falhou chega ao card como falha — sem número, nunca zero",
    cardFalha && cardFalha.custo.buscas,
    [{ foto: 1, origem: "enviada", achados: null, falhou: true, vazio: false },
     { foto: 2, origem: "anuncio", achados: 2, falhou: false, vazio: false }]);
  conferir("e o card avisa que a consulta de fornecedores ficou incompleta",
    !!(cardFalha && cardFalha.custo.coleta && cardFalha.custo.coleta.estado === "parcial"), true);

  /* ── 6. a cor da margem: as duas réguas que o projeto já tinha ── */
  console.log("\n6. a cor da margem sai das réguas que já existem (recomendação da calculadora + corte das Regras)");
  var custos = JSON.parse(fs.readFileSync(Config.par("custos").ARQ_PADRAO, "utf8"));
  var regras = JSON.parse(fs.readFileSync(Config.par("regras").ARQ_PADRAO, "utf8"));
  var cfg = ContaDoProduto.parametros(custos, {}).cfg;
  var recomendado = CalculoML.RECOMENDADO.margemContribuicaoMinPct;
  var corte = regras.minContribuicaoPct;
  /* acha, pela própria calculadora, um custo para cada faixa — a trava não
     depende dos percentuais da Memória de custos de ninguém */
  function custoPara(alvoPct) {
    for (var c = 0; c <= 200; c += 0.05) {
      if (CalculoML.avaliar(200, c, cfg).margemContribuicaoPct <= alvoPct) return Math.round(c * 100) / 100;
    }
    return null;
  }
  var faixa = function (custo) { return ContaDoProduto.faixaDaMargem(CalculoML.avaliar(200, custo, cfg), corte); };
  conferir("as duas réguas existem e a do cliente é a mais alta no padrão", [recomendado, corte, corte > recomendado], [20, 25, true]);
  conferir("no corte do cliente ou acima: boa", faixa(custoPara(corte + 5)), "boa");
  conferir("abaixo da recomendação da calculadora: ruim", faixa(custoPara(recomendado - 5)), "ruim");
  conferir("margem negativa: ruim", faixa(400), "ruim");
  conferir("entre as duas réguas: neutra", faixa(custoPara((recomendado + corte) / 2)), "neutra");
  conferir("sem custo: desconhecida, nunca boa", faixa(null), "desconhecida");
  conferir("custo zero inventado não vira margem boa", ContaDoProduto.faixaDaMargem(CalculoML.avaliar(0, 10, cfg), corte), "desconhecida");
  /* decisão de 12/11/2026: o verde segue a "Contribuição mínima" das
     Regras, não os 20% fixos — inclusive para quem põe o corte abaixo deles */
  var entreCorteBaixoEaRecomendacao = CalculoML.avaliar(200, custoPara(recomendado - 2), cfg);
  conferir("corte das Regras em 15%: margem de ~18% é boa (o verde segue as Regras)",
    ContaDoProduto.faixaDaMargem(entreCorteBaixoEaRecomendacao, 15), "boa");
  conferir("e abaixo do corte de 15% é ruim",
    ContaDoProduto.faixaDaMargem(CalculoML.avaliar(200, custoPara(10), cfg), 15), "ruim");
  conferir("opção de compra a confirmar: mais de uma opção e nenhuma leitura do nome",
    [ContaDoProduto.opcaoAConfirmar({ varianteDe: 4 }), ContaDoProduto.opcaoAConfirmar({ varianteDe: 4, varianteConferida: { status: "confirmada" } }),
      ContaDoProduto.opcaoAConfirmar({ varianteDe: 1 })], [true, false, false]);
  conferir("sem o corte do cliente, vale só a recomendação",
    ContaDoProduto.faixaDaMargem(CalculoML.avaliar(200, custoPara((recomendado + corte) / 2), cfg)), "boa");

  /* ── 6b. a tabela do Histórico e o card reaberto por ela ──
     As duas funções são recortadas do app.js e executadas com os módulos de
     verdade — é como testar-peso-estimado.js e testar-multiplicador.js fazem. */
  console.log("\n6b. o Histórico: a cor da tabela e o card reaberto não afirmam mais do que a base guarda");
  var appSrc = fs.readFileSync(path.join(RAIZ, "app.js"), "utf8");
  function recortar(nome) {
    var m = new RegExp("\\n  function " + nome + "\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n  \\}").exec(appSrc);
    return m ? { params: m[1], corpo: m[2] } : null;
  }
  function montarDoApp(f, nomes, valores) {
    return new Function(nomes.join(","), "return function (" + f.params + ") {" + f.corpo + "\n};").apply(null, valores);
  }
  var fCorte = recortar("corteDeMargem");
  if (fCorte) {
    var corteCom = function (janela) { return montarDoApp(fCorte, ["window"], [janela])(); };
    conferir("o corte da cor é o efetivo: a variável de ambiente (entregue pelo servidor) vence o arquivo, como na esteira",
      [corteCom({ JOOM_REGRAS: { minContribuicaoPct: 25, _envAtiva: { minContribuicaoPct: 40 } } }),
        corteCom({ JOOM_REGRAS: { minContribuicaoPct: 25, _envAtiva: {} } }),
        corteCom({ JOOM_DATA: { minContribuicaoPct: 30 } }), corteCom({})], [40, 25, 30, null]);
  } else conferir("corteDeMargem mora no corpo do app.js", false, true);
  var fCor = recortar("corDaMargem"), fHist = recortar("margemDoHistorico"), fBase = recortar("achadoDaBase");
  conferir("corDaMargem, margemDoHistorico e achadoDaBase moram no corpo do app.js", [!!fCor, !!fHist, !!fBase], [true, true, true]);
  if (fCor && fHist && fBase) {
    var custosTela = { freteGratisAPartirDeRs: 79 };
    var corDoApp = montarDoApp(fCor, ["ContaDoProduto", "corteDeMargem"], [ContaDoProduto, function () { return corte; }]);
    var fOpcaoHist = recortar("opcaoPendenteNoHistorico");
    var opcaoHist = fOpcaoHist ? montarDoApp(fOpcaoHist, ["ContaDoProduto"], [ContaDoProduto]) : function () { return false; };
    conferir("opcaoPendenteNoHistorico mora no corpo do app.js", !!fOpcaoHist, true);
    var hist = montarDoApp(fHist, ["ContaDoProduto", "CalculoML", "window", "corDaMargem", "custosCfg", "opcaoPendenteNoHistorico", "num", "pctFmt"],
      [ContaDoProduto, CalculoML, { CalculoML: CalculoML }, corDoApp, custosTela, opcaoHist,
        function (n) { return typeof n === "number" && isFinite(n); }, function (n) { return n == null ? "—" : n + "%"; }]);
    var linha = function (extra, destaque) {
      return Object.assign({ custoEfetivo: 20, margemContribuicaoPct: 40, precoVenda: 70,
        destaque: Object.assign({ visaoMatch: true, varianteDe: 1 }, destaque || {}) }, extra || {});
    };
    var cor = function (html) { return (/supp__margem--(boa|ruim)/.exec(html) || [null, "neutra"])[1]; };
    conferir("Histórico: boa, foto conferida, uma opção só, abaixo do frete grátis → verde", cor(hist(linha())), "boa");
    conferir("Histórico: a partir do frete grátis o peso decide e a base não o guarda → sem cor",
      cor(hist(linha({ precoVenda: 289 }))), "neutra");
    conferir("Histórico: medida da variante a confirmar → sem cor",
      cor(hist(linha({}, { medida: { status: "sem" } }))), "neutra");
    conferir("Histórico: mais de uma opção e nome não lido → sem cor",
      cor(hist(linha({}, { varianteDe: 4 }))), "neutra");
    conferir("Histórico: linha antiga, que não diz quantas opções havia → sem cor",
      cor(hist(linha({}, { varianteDe: undefined }))), "neutra");
    conferir("Histórico: opção confirmada pelo nome → verde",
      cor(hist(linha({}, { varianteDe: 4, varianteConferida: { status: "confirmada" } }))), "boa");
    conferir("Histórico: margem ruim → vermelho", cor(hist(linha({ margemContribuicaoPct: 5 }))), "ruim");
    conferir("Histórico: margem ruim com quantidade a confirmar → sem cor",
      cor(hist(linha({ margemContribuicaoPct: 5 }, { quantidade: { aConfirmar: "conjunto de 5" } }))), "neutra");
    conferir("Histórico: margem recalculada depois (não medida no dia) → sem verde",
      cor(hist(linha({ margemRecalculada: true }))), "neutra");

    var reaberto = montarDoApp(fBase, ["ContaDoProduto"], [ContaDoProduto])({ id: "MLB9200000031", precoVenda: 70,
      fornecedoresLista: [{ valor: 20, custoEfetivo: 20, visaoMatch: true, variante: "Scouring pad", variantePos: 2, varianteDe: 4, varianteConferida: null }] })
      .custo.fornecedores[0];
    conferir("card reaberto pelo Histórico mantém a opção a confirmar (não perde quantas opções havia)",
      [reaberto.varianteDe, reaberto.variantePos, ContaDoProduto.opcaoAConfirmar(reaberto)], [4, 2, true]);
    var antigo = montarDoApp(fBase, ["ContaDoProduto"], [ContaDoProduto])({ id: "MLB9200000032", precoVenda: 70,
      fornecedoresLista: [{ valor: 6, custoEfetivo: 6, visaoMatch: true, variante: "Scouring pad" }] }).custo.fornecedores[0];
    conferir("card de busca arquivada ANTES (sem o número de opções) também fica com a opção a confirmar",
      [antigo.opcoesNaoRegistradas, ContaDoProduto.opcaoAConfirmar(antigo)], [true, true]);
    conferir("Histórico: linha ANTIGA (sem o número de opções) com margem ruim → sem cor, como o card reaberto",
      [cor(hist(linha({ margemContribuicaoPct: 5 }, { varianteDe: undefined }))), cor(hist(linha({ margemContribuicaoPct: 5 }, { varianteDe: null }))),
        opcaoHist({ visaoMatch: true }), opcaoHist({ visaoMatch: true, varianteDe: 1 }), opcaoHist(null)],
      ["neutra", "neutra", true, false, false]);
    conferir("Histórico: margem ruim com a opção de compra não lida → sem cor (como no relatório)",
      cor(hist(linha({ margemContribuicaoPct: 5 }, { varianteDe: 4 }))), "neutra");
  }

  /* ── 7. a tela, num Chromium sem interface, servida pelo server.js da pasta ── */
  console.log("\n7. a tela: a foto enviada, a frase das visitas uma vez só, nada fora do card, a cor da margem");
  /* dois cards a mais, montados à mão sobre o card real: um fornecedor de
     margem ruim, e o caso de antes (opção não conferida) */
  var janela = {};
  new Function("window", fs.readFileSync(path.join(tmp, "data.js"), "utf8"))(janela);
  var dados = janela.JOOM_DATA;
  var base = dados.achados[0];
  var ruim = JSON.parse(JSON.stringify(base));
  ruim.id = "MLB9200000021"; ruim.nome = "Card de margem ruim";
  ruim.custo.fornecedores = [Object.assign({}, ruim.custo.fornecedores[0], { valor: 66, custoEfetivo: 66 })];
  var aConfirmar = JSON.parse(JSON.stringify(base));
  aConfirmar.id = "MLB9200000022"; aConfirmar.nome = "Card com a opção a confirmar";
  aConfirmar.custo.fornecedores = [Object.assign({}, aConfirmar.custo.fornecedores[0], { varianteConferida: null })];
  var falhaFoto = JSON.parse(JSON.stringify(base));
  falhaFoto.id = "MLB9200000023"; falhaFoto.nome = "Card em que a foto enviada falhou";
  falhaFoto.custo.buscas[0] = { foto: 1, origem: "enviada", achados: null, falhou: true, vazio: false };
  /* referências MISTURADAS: uma com visita medida, as outras não. Aqui a
     frase não pode subir para o topo (ela não vale para todas) e cada linha
     carrega a sua, inteira — é o caso que testa se a célula quebra em vez de
     empurrar a linha para fora do card. */
  var misto = JSON.parse(JSON.stringify(base));
  misto.id = "MLB9200000024"; misto.nome = "Card com referências misturadas";
  misto.venda.referencias[0].visitas30d = 321;
  misto.venda.referencias[0].visitasEstado = Object.assign({}, misto.venda.referencias[0].visitasEstado,
    { estado: "medida", motivo: null, valor: 321, cobertura: { medidos: 1, total: 1 } });
  /* margem ruim com a QUANTIDADE por pacote a confirmar: a conta ruim pode
     não ser ruim (preço de conjunto contra venda de uma peça) — sem vermelho */
  var qtd = JSON.parse(JSON.stringify(ruim));
  qtd.id = "MLB9200000025"; qtd.nome = "Card de margem ruim com quantidade a confirmar";
  qtd.custo.fornecedores[0].quantidade = { aConfirmar: "o fornecedor vende em conjunto de 5", alternativa: null };
  /* duas fotos enviadas, e só a segunda falhou: o aviso não pode dizer que os
     fornecedores "vieram só das fotos dos anúncios" */
  var duasFotos = JSON.parse(JSON.stringify(base));
  duasFotos.id = "MLB9200000026"; duasFotos.nome = "Card com duas fotos enviadas, uma com falha";
  duasFotos.custo.buscas = [
    { foto: 1, origem: "enviada", achados: 3, falhou: false, vazio: false },
    { foto: 2, origem: "enviada", achados: null, falhou: true, vazio: false },
    { foto: 3, origem: "anuncio", achados: 4, falhou: false, vazio: false }];
  /* o mesmo com a MEDIDA da variante a confirmar: o preço pode ser de outro tamanho */
  var med = JSON.parse(JSON.stringify(ruim));
  med.id = "MLB9200000027"; med.nome = "Card de margem ruim com medida a confirmar";
  med.custo.fornecedores[0].medida = { alvo: "115 mm", status: "sem", motivo: null };
  /* a foto enviada respondeu VAZIA depois das tentativas: não é "0 candidatos" */
  var vazia = JSON.parse(JSON.stringify(base));
  vazia.id = "MLB9200000028"; vazia.nome = "Card em que a foto enviada voltou vazia";
  vazia.custo.buscas[0] = { foto: 1, origem: "enviada", achados: 0, falhou: false, vazio: true };
  /* margem de ~8%: abaixo do corte (25) e da recomendação (20) — vermelha
     mesmo com a variável de ambiente vazia no servidor */
  var oito = JSON.parse(JSON.stringify(base));
  oito.id = "MLB9200000029"; oito.nome = "Card com margem de 8%";
  var custoDeOito = (function () { for (var c = 0; c <= 70; c += 0.05) { if (CalculoML.avaliar(70, c, cfg).margemContribuicaoPct <= 8) return Math.round(c * 100) / 100; } return 60; })();
  oito.custo.fornecedores = [Object.assign({}, oito.custo.fornecedores[0], { valor: custoDeOito, custoEfetivo: custoDeOito })];
  /* fornecedor que não listou as opções, com faixa de preço (LUC-508): o
     aviso diz a faixa e que a conta usa o menor preço */
  var semListaCard = JSON.parse(JSON.stringify(base));
  semListaCard.id = "MLB9200000030"; semListaCard.nome = "Card com fornecedor sem lista de opções";
  semListaCard.custo.fornecedores = [Object.assign({}, semListaCard.custo.fornecedores[0],
    { variante: null, variantePos: null, varianteDe: null, varianteConferida: null, opcoesSemLista: { min: 20, max: 40 } })];
  dados.achados = [base, ruim, aConfirmar, falhaFoto, misto, qtd, duasFotos, med, vazia, oito, semListaCard];
  fs.writeFileSync(path.join(tmp, "data.js"), "window.JOOM_DATA = " + JSON.stringify(dados) + ";\n");

  var srv = childProcess.spawn(process.execPath, ["server.js"], { cwd: tmp,
    /* a variável VAZIA é o resto de um `export` mal terminado: não pode virar corte 0 */
    env: Object.assign({}, process.env, { PORTA: "0", JOOM_SEM_VIGIA: "1", JOOM_MIN_CONTRIBUICAO_PCT: "" }) });
  var saidaSrv = "", url = null;
  srv.stdout.on("data", function (x) { saidaSrv += x; var m = saidaSrv.match(/http:\/\/(?:127\.0\.0\.1|localhost):(\d+)/); if (m) url = "http://127.0.0.1:" + m[1]; });
  srv.stderr.on("data", function (x) { saidaSrv += x; });
  for (var t = 0; t < 150 && !url; t++) await new Promise(function (r) { setTimeout(r, 100); });
  if (!url) throw new Error("o server.js da pasta de teste não subiu:\n" + saidaSrv);

  var browser = null;
  try {
    browser = await require("playwright-core").chromium.launch({
      executablePath: require("../nucleo/browser.js").exigirCaminho(), headless: true, timeout: 40000,
      args: ["--no-sandbox", "--disable-extensions", "--disable-background-networking", "--disable-component-update", "--disable-sync"] });
    var larguras = [1366, 390];
    for (var w = 0; w < larguras.length; w++) {
      var ctx = await browser.newContext({ viewport: { width: larguras[w], height: 900 } });
      var page = await ctx.newPage();
      /* só o painel local responde: a trava roda sem rede, e fonte de fora não
         pode decidir a largura de nada */
      await page.route("**/*", function (rota) {
        return rota.request().url().indexOf(url) === 0 ? rota.continue() : rota.abort();
      });
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
      await page.waitForSelector("article.card", { timeout: 20000 });
      /* a foto do topo é `loading="lazy"`: espera ela chegar (ou desistir) em
         vez de medir no meio do caminho */
      /* por evaluate, e não por locator: o painel repinta sozinho, e um
         locator preso a um card que acabou de ser recriado estoura */
      try {
        await page.evaluate(function () {
          var s = document.querySelector("article.card .card__shot");
          if (s) s.scrollIntoView();
        });
        await page.waitForFunction(function () {
          var s = document.querySelector("article.card .card__shot");
          return s && s.complete && s.naturalWidth > 0;
        }, null, { timeout: 10000 });
      } catch (e) { /* não carregou: o caso abaixo reprova e diz qual */ }
      await page.waitForTimeout(600);
      var m = await page.evaluate(function () {
        var cards = Array.prototype.slice.call(document.querySelectorAll("article.card"));
        function doCard(c) {
          var r = c.getBoundingClientRect();
          var fora = [];
          c.querySelectorAll("*").forEach(function (e) {
            var b = e.getBoundingClientRect();
            if (b.width && b.height && b.right > r.right + 1) fora.push(String(e.className || e.tagName) + " +" + Math.round(b.right - r.right));
          });
          var shot = c.querySelector(".card__shot");
          var chip = c.querySelector(".analise__chips .chip");
          var linhas = Array.prototype.slice.call(c.querySelectorAll(".supp--ref .supp__visits")).map(function (e) { return e.textContent; });
          var nota = c.querySelector(".supp--ref .supp__nota");
          var par = c.querySelector(".supp__list--tabela .supp__pic--ml") || c.querySelector(".supp__list .supp__pic--ml");
          var margem = c.querySelector(".supp__list:not(.supp__list--fora) .supp__margem");
          var recusada = c.querySelector(".supp__list--fora .supp__margem");
          var listaFora = c.querySelector(".supp__list--fora");
          return {
            nome: (c.querySelector(".card__name") || {}).textContent,
            fora: fora.slice(0, 6),
            shot: shot && [new URL(shot.src).pathname, shot.naturalWidth > 0, shot.alt],
            par: par && [new URL(par.src).pathname, par.alt],
            chip: chip && chip.className.split(/\s+/).filter(function (k, i, todas) { return /^chip--(ok|alerta|neutra|pesoaconfirmar)$/.test(k) && todas.indexOf(k) === i; }).sort(),
            avisos: Array.prototype.slice.call(c.querySelectorAll(".analise__pesoaviso")).map(function (e) { return e.textContent; }),
            linhasVisitas: linhas,
            notaVisitas: nota && nota.textContent,
            notaFotos: (c.querySelector(".supp__nota--fotos") || {}).textContent || null,
            alertaFoto: (c.querySelector(".supp__alerta--foto") || {}).textContent || null,
            descartadosPorOpcao: Array.prototype.slice.call(c.querySelectorAll(".supp__descartados")).map(function (e) { return e.textContent; })
              .filter(function (x) { return /opção de compra/.test(x); }).length,
            margem: margem && [margem.textContent, margem.classList.contains("supp__margem--boa"), margem.classList.contains("supp__margem--ruim")],
            margemRecusada: recusada && [recusada.classList.contains("supp__margem--boa"), recusada.classList.contains("supp__margem--ruim")],
            listaForaVisivel: listaFora ? getComputedStyle(listaFora).display !== "none" : null
          };
        }
        var envAtiva = window.JOOM_REGRAS && window.JOOM_REGRAS._envAtiva;
        return { rolagem: document.documentElement.scrollWidth - window.innerWidth, cards: cards.map(doCard),
          envAtiva: envAtiva && envAtiva.minContribuicaoPct !== undefined ? envAtiva.minContribuicaoPct : null,
          regrasCarregadas: !!window.JOOM_REGRAS };
      });
      var px = larguras[w] + " px: ";
      var c0 = m.cards[0], cRuim = m.cards[1], cConf = m.cards[2], cFalha = m.cards[3], cMisto = m.cards[4], cQtd = m.cards[5], cDuas = m.cards[6], cMed = m.cards[7], cVazia = m.cards[8], cOito = m.cards[9], cSemLista = m.cards[10];
      conferir(px + "as Regras chegaram ao painel (senão o caso da variável vazia não mede nada)", m.regrasCarregadas, true);
      conferir(px + "os onze cards foram pintados", m.cards.length, 11);
      conferir(px + "nada do card passa da borda direita dele", m.cards.map(function (c) { return c.fora; }), [[], [], [], [], [], [], [], [], [], [], []]);
      conferir(px + "fornecedor sem lista de opções e com faixa de preço: sem verde, e o aviso diz a faixa",
        [cSemLista.chip.indexOf("chip--ok") < 0, cSemLista.margem && cSemLista.margem[1],
          cSemLista.avisos.filter(function (x) { return /a JoomPro não listou as opções deste fornecedor \(de R\$\s?20,00 a R\$\s?40,00\) — a conta usa o menor preço/.test(x); }).length],
        [true, false, 1]);
      conferir(px + "foto enviada que voltou vazia: sem \"0 candidatos\", e com o aviso de como refazer",
        [/a foto que você enviou: a busca voltou vazia depois das tentativas/.test(cVazia.notaFotos || ""), /0 candidatos/.test(cVazia.notaFotos || ""),
          /não trouxe resultado \(falhou ou voltou vazia\)/.test(cVazia.alertaFoto || "")], [true, false, true]);
      conferir(px + "variável de corte VAZIA no servidor não vira corte 0: o painel não a anuncia e margem de 8% continua vermelha",
        [m.envAtiva, cOito.chip, cOito.margem && cOito.margem.slice(1)], [null, ["chip--alerta"], [false, true]]);
      conferir(px + "margem ruim com medida a confirmar: sem vermelho, no chip e na coluna",
        [cMed.chip.indexOf("chip--alerta") < 0, cMed.margem && cMed.margem.slice(1)], [true, [false, false]]);
      conferir(px + "duas fotos enviadas: cada uma diz qual é, e o aviso não diz que vieram só dos anúncios",
        [cDuas.notaFotos, /com uma das fotos que você enviou não trouxe resultado \(falhou ou voltou vazia\): os fornecedores abaixo vieram das outras fotos/.test(cDuas.alertaFoto || ""),
          /só das fotos dos anúncios/.test(cDuas.alertaFoto || "")],
        ["Busca por imagem na JoomPro — a 1ª foto que você enviou: 3 candidatos · a 2ª foto que você enviou: a consulta falhou · foto de anúncio do Mercado Livre: 4 candidatos — 6 diferentes no total", true, false]);
      conferir(px + "margem ruim com quantidade a confirmar: sem vermelho, no chip e na coluna",
        [cQtd.chip.indexOf("chip--alerta") < 0, cQtd.margem && cQtd.margem.slice(1)], [true, [false, false]]);
      conferir(px + "referências misturadas: a frase longa fica na linha de quem não foi medido (e coube no card, acima)",
        [cMisto.notaVisitas, cMisto.linhasVisitas[0], /não informa mais este dado/.test(cMisto.linhasVisitas[1] || "")],
        [null, "321 visitas/30d medidas", true]);
      conferir(px + "a página não rola para o lado", m.rolagem <= 0, true);
      conferir(px + "a foto do topo é a enviada, e carregou", c0.shot, ["/" + FOTO_REL, true, "A foto que você enviou para esta busca"]);
      conferir(px + "o par de fotos de cada fornecedor compara com a foto enviada", c0.par, ["/" + FOTO_REL, "A foto que você enviou para esta busca"]);
      conferir(px + "o card diz quantos candidatos cada foto trouxe", c0.notaFotos,
        "Busca por imagem na JoomPro — a foto que você enviou: 3 candidatos · foto de anúncio do Mercado Livre: 4 candidatos — 6 diferentes no total");
      conferir(px + "a frase das visitas aparece uma vez, com a cobertura somada",
        /^Visitas indisponíveis · Mercado Livre · o Mercado Livre não informa mais este dado · dados obtidos em 0 de 5 anúncios/.test(c0.notaVisitas || ""), true);
      conferir(px + "e cada linha diz só o estado — nunca um número", c0.linhasVisitas,
        ["visitas indisponíveis", "visitas indisponíveis", "visitas indisponíveis", "visitas indisponíveis", "visitas indisponíveis"]);
      conferir(px + "os fornecedores tirados pela opção de compra aparecem contados", c0.descartadosPorOpcao, 1);
      conferir(px + "a lista dos que não servem começa fechada", c0.listaForaVisivel, false);
      conferir(px + "margem boa, foto conferida e opção confirmada: verde no chip e na coluna",
        [c0.chip, c0.margem && c0.margem.slice(1)], [["chip--ok"], [true, false]]);
      conferir(px + "margem ruim: vermelha no chip e na coluna", [cRuim.chip, cRuim.margem && cRuim.margem.slice(1)], [["chip--alerta"], [false, true]]);
      conferir(px + "linha recusada não ganha cor: a margem dela é de outro produto", c0.margemRecusada, [false, false]);
      conferir(px + "opção de compra não conferida: nem verde nem vermelha, e o aviso está na tela",
        [cConf.chip, cConf.margem && cConf.margem.slice(1), cConf.avisos.filter(function (x) { return /opção de compra deste fornecedor foi escolhida sem ninguém ler o nome dela/.test(x); }).length],
        [["chip--neutra", "chip--pesoaconfirmar"], [false, false], 1]);
      conferir(px + "foto enviada que falhou é dita no card, e não vira zero",
        [/a foto que você enviou: a consulta falhou/.test(cFalha.notaFotos || ""), /com a foto que você enviou não trouxe resultado \(falhou ou voltou vazia\): os fornecedores abaixo vieram só das fotos dos anúncios/.test(cFalha.alertaFoto || ""), /enviou: 0 candidatos/.test(cFalha.notaFotos || "")],
        [true, true, false]);
      /* a conferência do produto cortado pela opção (o botão da lista de
         cortados): a linha do fornecedor recusado não fica com o fundo de
         "serve", não mostra margem e diz por que saiu da conta (LUC-508 r2) */
      await page.evaluate(function (id) {
        var b = document.createElement("button"); b.className = "hist__conferir"; b.dataset.id = id; b.dataset.nome = id;
        document.body.appendChild(b); b.click();
      }, ANUNCIOS[1].id);
      await page.waitForSelector("#conf-painel .supp__list li", { timeout: 20000 });
      var linhaConf = await page.evaluate(function () {
        var l = document.querySelector("#conf-painel .supp__list li .supp__row");
        var celulas = l ? l.querySelectorAll(".supp__margem") : [];
        var resumoConf = document.querySelector("#conf-painel .conf__resumo");
        return l ? { resumo: resumoConf && resumoConf.textContent, verde: l.classList.contains("conf__ok"), margem: celulas[1] && celulas[1].textContent,
          fora: Array.prototype.slice.call(l.querySelectorAll(".supp__falta")).map(function (e) { return e.textContent; }) } : null;
      });
      conferir(px + "conferência de produto cortado: a opção recusada fica sem fundo verde, sem margem e com o motivo",
        linhaConf && [linhaConf.verde, linhaConf.margem, linhaConf.fora.filter(function (x) { return /^fora da conta: nenhuma opção deste fornecedor é o produto/.test(x); }).length],
        [false, "—", 1]);
      conferir(px + "e o resumo da conferência não diz só que ele cumpre: diz que saiu da conta",
        linhaConf && /1 de 1 candidatos da busca cumprem as 1 exigências · 1 deles saiu da conta: a opção de compra \(ou a medida\) dele não foi confirmada como a do produto/.test(linhaConf.resumo || ""), true);
      await ctx.close();
    }
  } finally {
    if (browser) await browser.close();
    srv.kill();
  }

  /* ── 8. o relatório: opção de compra não lida não vira "Importar" ── */
  console.log("\n8. o relatório diz a pendência da opção de compra e não manda importar");
  dados.achados = [aConfirmar];
  fs.writeFileSync(path.join(tmp, "data.js"), "window.JOOM_DATA = " + JSON.stringify(dados) + ";\n");
  var rel = childProcess.spawnSync(process.execPath,
    [path.join(RAIZ, "scripts", "relatorio-final.js"), "--raiz", tmp, "--sem-pdf"], { encoding: "utf8" });
  var htmlRel = "";
  try { htmlRel = fs.readFileSync(path.join(tmp, "dados", "relatorio-final", "relatorio.html"), "utf8"); } catch (e) { /* conferido abaixo */ }
  if (rel.status !== 0) console.log((rel.stderr || rel.stdout || "").split("\n").slice(0, 6).join("\n"));
  conferir("o relatório roda sobre a pasta descartável", rel.status, 0);
  conferir("a margem do relatório carrega \"opção de compra a confirmar\"", /opção de compra a confirmar/.test(htmlRel), true);
  conferir("a recomendação é confirmar a opção, não importar",
    [/Confirmar a opção de compra antes de comprar/.test(htmlRel), /selo-acao[^>]*>Importar/.test(htmlRel)], [true, false]);
  conferir("e a margem não sai em verde no papel", /class='margem-boa'/.test(htmlRel), false);

  /* o mesmo card com a opção CONFIRMADA: verde no papel quando passa do corte
     das Regras DA PASTA lida (--raiz), e sem verde quando o corte de lá é
     maior que a margem. O preço (R$ 70) fica abaixo do frete grátis: o peso
     estimado não decide o frete, e não tira o verde — como no card. */
  function relatorioCom(corteDaPasta) {
    /* o caminho é do nucleo/config.js, nunca montado à mão (testar-config.js) */
    var regrasDaPasta = Config.naRaiz(tmp).par("regras");
    var conteudo = regrasDaPasta.lerPadrao() || {};
    conteudo.minContribuicaoPct = corteDaPasta;
    fs.writeFileSync(regrasDaPasta.ARQ, JSON.stringify(conteudo));
    dados.achados = [base];
    fs.writeFileSync(path.join(tmp, "data.js"), "window.JOOM_DATA = " + JSON.stringify(dados) + ";\n");
    var env = Object.assign({}, process.env); delete env.JOOM_MIN_CONTRIBUICAO_PCT;
    var r = childProcess.spawnSync(process.execPath,
      [path.join(RAIZ, "scripts", "relatorio-final.js"), "--raiz", tmp, "--sem-pdf"], { encoding: "utf8", env: env });
    if (r.status !== 0) return "ERRO: " + (r.stderr || r.stdout).split("\n")[0];
    var h = fs.readFileSync(path.join(tmp, "dados", "relatorio-final", "relatorio.html"), "utf8");
    return /class='margem-boa'/.test(h) ? "boa" : /class='margem-ruim'/.test(h) ? "ruim" : "neutra";
  }
  var margemDoBase = CalculoML.avaliar(base.venda.preco, base.custo.fornecedores[0].custoEfetivo, cfg).margemContribuicaoPct;
  conferir("a fixture tem margem entre 25% e 60% (senão os dois casos abaixo não medem nada)", margemDoBase > 25 && margemDoBase < 60, true);
  conferir("relatório: opção confirmada, corte de 25% na pasta lida, peso que não decide o frete → verde", relatorioCom(25), "boa");
  conferir("relatório: o corte é o da pasta lida (--raiz) — com 60% lá, a mesma margem não é verde", relatorioCom(60), "neutra");
  /* vermelho no papel só com a conta fechada: a mesma margem ruim, com a
     medida da variante a confirmar, sai sem cor — igual ao card */
  function corNoRelatorio(achado) {
    dados.achados = [achado];
    fs.writeFileSync(path.join(tmp, "data.js"), "window.JOOM_DATA = " + JSON.stringify(dados) + ";\n");
    var env = Object.assign({}, process.env); delete env.JOOM_MIN_CONTRIBUICAO_PCT;
    var r = childProcess.spawnSync(process.execPath,
      [path.join(RAIZ, "scripts", "relatorio-final.js"), "--raiz", tmp, "--sem-pdf"], { encoding: "utf8", env: env });
    if (r.status !== 0) return "ERRO: " + (r.stderr || r.stdout).split("\n")[0];
    var h = fs.readFileSync(path.join(tmp, "dados", "relatorio-final", "relatorio.html"), "utf8");
    return /class='margem-boa'/.test(h) ? "boa" : /class='margem-ruim'/.test(h) ? "ruim" : "neutra";
  }
  conferir("relatório: margem ruim com a conta fechada → vermelha", corNoRelatorio(ruim), "ruim");
  conferir("relatório: margem ruim com a medida da variante a confirmar → sem cor", corNoRelatorio(med), "neutra");
  conferir("relatório: margem ruim com a quantidade a confirmar → sem cor", corNoRelatorio(qtd), "neutra");

  /* Regras ilegíveis: ninguém sabe o corte de quem opera — sem verde, e com aviso */
  fs.writeFileSync(Config.naRaiz(tmp).par("regras").ARQ, "{ isto não é json");
  /* JSON válido com valor que não é número: mesma coisa — sem verde, com aviso */
  dados.achados = [base];
  fs.writeFileSync(path.join(tmp, "data.js"), "window.JOOM_DATA = " + JSON.stringify(dados) + ";\n");
  var regrasInvalidas = Config.naRaiz(tmp).par("regras");
  var conteudoInvalido = regrasInvalidas.lerPadrao() || {};
  var envValorInvalido = Object.assign({}, process.env); delete envValorInvalido.JOOM_MIN_CONTRIBUICAO_PCT;
  /* "40,5" e "abc" (texto que não é número) e null (campo presente, sem
     valor): os três são recusados pelo painel, e nenhum pode virar o padrão */
  ["40,5", "abc", null].forEach(function (valorInvalido) {
    conteudoInvalido.minContribuicaoPct = valorInvalido;
    fs.writeFileSync(regrasInvalidas.ARQ, JSON.stringify(conteudoInvalido));
    var relInvalido = childProcess.spawnSync(process.execPath,
      [path.join(RAIZ, "scripts", "relatorio-final.js"), "--raiz", tmp, "--sem-pdf"], { encoding: "utf8", env: envValorInvalido });
    var htmlInvalido = "";
    try { htmlInvalido = fs.readFileSync(path.join(tmp, "dados", "relatorio-final", "relatorio.html"), "utf8"); } catch (e) { /* conferido abaixo */ }
    conferir("relatório com a Contribuição mínima gravada como " + JSON.stringify(valorInvalido) + ": avisa e não pinta de verde pelo padrão",
      [/não foi possível ler as Regras da busca/.test(relInvalido.stderr), /class='margem-boa'/.test(relInvalido.status === 0 ? htmlInvalido : "")],
      [true, false]);
  });
  /* e o campo AUSENTE é o caso legítimo do padrão: verde, sem aviso */
  delete conteudoInvalido.minContribuicaoPct;
  var soPadrao = Config.naRaiz(tmp).par("regras").lerPadrao() || {};
  var semOCampo = {};
  Object.keys(soPadrao).forEach(function (k) { if (k !== "minContribuicaoPct") semOCampo[k] = soPadrao[k]; });
  fs.writeFileSync(regrasInvalidas.ARQ, JSON.stringify(semOCampo));
  var relAusente = childProcess.spawnSync(process.execPath,
    [path.join(RAIZ, "scripts", "relatorio-final.js"), "--raiz", tmp, "--sem-pdf"], { encoding: "utf8", env: envValorInvalido });
  conferir("relatório com o campo ausente no arquivo de quem opera: vale o padrão do pacote, sem aviso",
    [relAusente.status, /não foi possível ler as Regras da busca/.test(relAusente.stderr),
      /class='margem-boa'/.test(fs.readFileSync(path.join(tmp, "dados", "relatorio-final", "relatorio.html"), "utf8"))],
    [0, false, true]);
  /* e agora o arquivo ILEGÍVEL de verdade (JSON quebrado) — gravado aqui, logo
     antes de rodar, para o caso acima não o substituir */
  fs.writeFileSync(Config.naRaiz(tmp).par("regras").ARQ, "{ isto não é json");
  /* com o card de margem BOA: é ele que sairia verde pelo padrão calado */
  dados.achados = [base];
  fs.writeFileSync(path.join(tmp, "data.js"), "window.JOOM_DATA = " + JSON.stringify(dados) + ";\n");
  var envSemCorte = Object.assign({}, process.env); delete envSemCorte.JOOM_MIN_CONTRIBUICAO_PCT;
  var relIlegivel = childProcess.spawnSync(process.execPath,
    [path.join(RAIZ, "scripts", "relatorio-final.js"), "--raiz", tmp, "--sem-pdf"], { encoding: "utf8", env: envSemCorte });
  var htmlIlegivel = "";
  try { htmlIlegivel = fs.readFileSync(path.join(tmp, "dados", "relatorio-final", "relatorio.html"), "utf8"); } catch (e) { /* conferido abaixo */ }
  conferir("relatório com as Regras ilegíveis: avisa e não pinta a margem de verde pelo padrão",
    [/não foi possível ler as Regras da busca/.test(relIlegivel.stderr), /class='margem-boa'/.test(relIlegivel.status === 0 ? htmlIlegivel : "")],
    [true, false]);
})().then(function () {
  limpar();
  console.log("");
  if (erros) {
    console.error("FALHOU: " + erros + " de " + casos + " caso(s) — o card da busca por foto afirma o que não mediu.");
    process.exit(1);
  }
  console.log("OK: " + casos + " caso(s) — a foto enviada é a referência, a opção de compra é lida pelo nome, nada sai do card e a margem tem cor.");
  process.exit(0);
}, function (e) {
  limpar();
  console.error("ERRO: " + (e && e.stack || e));
  process.exit(1);
});
