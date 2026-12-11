/* ============================================================
   testar-variantes.js — TRAVA: a coleta grava o nome de cada variante e o peso

       node scripts/testar-variantes.js

   POR QUE ESTA TRAVA EXISTE
   O nome da variante é onde o fornecedor escreve a MEDIDA e a QUANTIDADE do
   que vende ("Disco 115*1.2*22mm (600 pieces/box)", "3-inch 9pcs set"). A
   coleta o tirava de um JSON embutido no HTML da página, e a
   JoomPro parou de embuti-lo: de 03/09 a 01/10/2026 a coleta gravou 0 de 3.687
   nomes, e ninguém viu. O título e o preço continuavam chegando, o card
   continuava pintando — e escolhia a variante mais barata às cegas: um disco
   de 107 mm para um anúncio de 115 mm, uma bateria para uma serra. Kit, medida
   e peso dependem desse dado, e o defeito não dá sintoma.

   Desde então a coleta lê a rota que a própria página usa
   (POST /main-api/products/<id>) e cai no HTML só como reserva.

   O QUE ELA CONFERE
   1. Respostas no FORMATO da rota (pasta fixtures/joompro, ao lado deste
      arquivo): as mesmas chaves, tipos e aninhamento medidos na JoomPro em
      01/10/2026, com ids, nomes, preços e imagens INVENTADOS — o molde do
      data.demo.js, porque arquivo versionado é arquivo distribuído e preço e
      fornecedor de terceiro não podem ir junto (LICENSE, condição 2). Cada
      variante sai com nome, o eixo dela ("Especificações", "Cor"), o peso
      escrito no nome quando há, e o peso declarado nas especificações.
   2. A CORRENTE, executada: `processar()` da coleta, do upload da foto ao
      candidato gravado, com um contexto falso que serve as mesmas rotas que a
      JoomPro serve. Conferir só o leitor passaria verde com a coleta voltando
      a não chamá-lo (ver [[trava-testa-a-peca-nao-o-uso]]).
   3. Os caminhos que não podem quebrar: rota de produto fora do ar (502, 404)
      cai no HTML e o candidato segue válido; candidato sem variante nenhuma
      (busca antiga) segue válido; "Peso: Other" não é peso; número solto num
      nome de variante não é peso.
   As respostas vão no pacote: a trava roda inteira em qualquer cópia, e sem
   elas reprova — fixture que falta não é motivo para aprovar sem medir.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var Coleta = require("./coleta.js");

var PASTA = path.join(__dirname, "fixtures", "joompro");
/* ids inventados — ver o _nota de cada resposta */
var DISCO = "d15c00000000000000000001";   /* medida + caixa no nome da variante */
var KIT = "5e7000000000000000000002";     /* conjunto ("4pcs") + peso no nome */
var PESO = "be5000000000000000000003";    /* "Peso líquido: 2.4" nas especificações */
var BARATA = "d15c000000000000000000a1";  /* a variante mais barata do disco */
var NOME_BARATA = "Disco 107*1.2*16mm (800 pieces/box)";

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function ler(nome) {
  return JSON.parse(fs.readFileSync(path.join(PASTA, nome), "utf8"));
}

/* ── um contexto falso que responde como a JoomPro ──
   Mesmas rotas e mesmos verbos que a coleta usa; `produto` decide o que a rota
   de produto devolve, para exercitar a reserva. */
function resposta(status, corpo) {
  return {
    ok: function () { return status >= 200 && status < 300; },
    status: function () { return status; },
    json: async function () { return typeof corpo === "string" ? JSON.parse(corpo) : corpo; },
    text: async function () { return typeof corpo === "string" ? corpo : JSON.stringify(corpo); },
    body: async function () { return Buffer.from("foto"); }
  };
}

function contextoFalso(op) {
  op = op || {};
  var chamadas = [];
  return {
    chamadas: chamadas,
    post: async function (rota, opcoes) {
      chamadas.push("POST " + rota);
      if (rota === "/main-api/search/getImageEmbedding") return resposta(200, { payload: { id: "img-teste" } });
      if (rota === "/main-api/search/byImage") return resposta(200, { payload: { items: (op.ids || []).map(function (id) { return { content: { product: { id: id } } }; }) } });
      if (rota === "/main-api/products/prices") {
        var id = opcoes && opcoes.data && opcoes.data.productId;
        return resposta(200, op.precos ? op.precos(id) : ler(id + ".precos.json"));
      }
      var m = /^\/main-api\/products\/([a-f0-9]{24})$/.exec(rota);
      if (m) return op.produto ? op.produto(m[1]) : resposta(200, ler(m[1] + ".produto.json"));
      return resposta(404, {});
    },
    get: async function (rota) {
      chamadas.push("GET " + rota);
      if (/^\/pt-br\/search\?imageId=/.test(rota)) {
        return resposta(200, (op.ids || []).map(function (id) {
          return 'ProductLite_product <a href="/pt-br/products/' + id + '">';
        }).join("\n"));
      }
      var m = /^\/pt-br\/products\/([a-f0-9]{24})$/.exec(rota);
      if (m) return resposta(200, "<html><title>Compre Produto de reserva " + m[1].slice(0, 6) + "</title></html>");
      /* a foto do anúncio */
      return resposta(200, "foto");
    }
  };
}

/* precos/produto sintéticos — rodam no pacote, sem nada gravado */
function precosSinteticos(variantes) {
  var vs = {};
  variantes.forEach(function (v) {
    vs[v.id] = { variantId: v.id, minQuantity: 100, pricePerItem: { amount: v.preco, ccy: "BRL" } };
  });
  return { payload: { prices: [{ minPrice: 1, maxPrice: 2, minQuantity: 100 }], minTotalQuantity: 100, variants: vs } };
}
var ID_A = "aaaaaaaaaaaaaaaaaaaaaaaa";
var ID_B = "bbbbbbbbbbbbbbbbbbbbbbbb";

(async function () {
  /* Sem as respostas não há o que medir — e aprovar sem medir é o defeito
     mais caro deste projeto. Elas vão no pacote; faltar é erro. */
  var faltando = [DISCO, KIT, PESO].filter(function (id) {
    return !fs.existsSync(path.join(PASTA, id + ".produto.json")) || !fs.existsSync(path.join(PASTA, id + ".precos.json"));
  });
  if (faltando.length) {
    console.error("ERRO: faltam as respostas de formato em " + PASTA + " para " + faltando.join(", ") +
      " — sem elas esta trava não mede nada.");
    process.exit(1);
  }

  /* ═════════ 1. o leitor, sobre respostas no formato da rota ═════════ */
  console.log("1. a rota de produto, lida pela coleta (formato real, dado inventado)");
  var disco = Coleta.lerProdutoDaApi(ler(DISCO + ".produto.json"));
  var vDisco = disco.porVariante;
  conferir("disco: as 4 variantes saem com nome",
    Object.keys(vDisco).filter(function (k) { return vDisco[k].nome; }).length, 4);
  conferir("disco: a variante mais barata diz que é 107 mm e caixa de 800",
    vDisco[BARATA] && vDisco[BARATA].nome, NOME_BARATA);
  conferir("disco: a de 115 mm está no mesmo fornecedor",
    Object.keys(vDisco).some(function (k) { return /\b115\*1\.2\*22mm\b/.test(vDisco[k].nome || ""); }), true);
  conferir("disco: o eixo da variante vem junto", vDisco[BARATA] && vDisco[BARATA].atributo, "Especificações");
  var imgs = ler(DISCO + ".produto.json").payload.variants.filter(function (v) {
    return v.id === BARATA; })[0].mainImage.images.slice()
    .sort(function (a, b) { return b.width - a.width; });
  conferir("disco: a imagem é a maior que a variante oferece (" + imgs[0].width + " px, não a de " + imgs[imgs.length - 1].width + ")",
    vDisco[BARATA] && vDisco[BARATA].img, imgs[0].url);
  conferir("disco: o título é o name da rota",
    disco.titulo, ler(DISCO + ".produto.json").payload.name);
  conferir("disco: sem peso declarado, o peso fica nulo (não inventa)", disco.pesoDeclarado, null);
  conferir("disco: medida no nome não vira peso", Object.keys(vDisco).some(function (k) { return vDisco[k].pesoGramas; }), false);

  var kit = Coleta.lerProdutoDaApi(ler(KIT + ".produto.json"));
  var vKit = Object.keys(kit.porVariante).map(function (k) { return kit.porVariante[k]; });
  conferir("kit: todas as variantes com nome", vKit.filter(function (v) { return v.nome; }).length, vKit.length);
  conferir("kit: \"Conjunto de teste 9pcs set\" chega inteiro (a quantidade da unidade de venda)",
    vKit.some(function (v) { return v.nome === "Conjunto de teste 9pcs set"; }), true);
  var agulhas = vKit.filter(function (v) { return /^4pcs\b/.test(v.nome || ""); })[0];
  conferir("kit: o peso escrito no nome da variante vira pesoGramas (\"... 24g\" = 24)",
    agulhas && agulhas.pesoGramas, 24);

  var peso = Coleta.lerProdutoDaApi(ler(PESO + ".produto.json"));
  conferir("peso declarado: \"Peso líquido: 2.4\" vira 2.400 g, com o texto original guardado",
    peso.pesoDeclarado, { gramas: 2400, fonte: "spec", rotulo: "Peso líquido", valor: "2.4" });

  /* ═════════ 2. a corrente: processar(), do upload ao candidato gravado ═════════ */
  console.log("\n2. a coleta inteira, executada (processar com a JoomPro servida pelas respostas)");
  var ctx = contextoFalso({ ids: [DISCO, KIT, PESO] });
  var saida = await Coleta.processar(ctx, { id: "MLBTESTE", nome: "teste", fotos: ["https://exemplo.invalid/foto.webp"] });
  var porId = {};
  saida.candidatos.forEach(function (c) { porId[c.productId] = c; });
  conferir("os três candidatos foram gravados", Object.keys(porId).sort(), [DISCO, KIT, PESO].sort());
  conferir("a rota de produto foi chamada uma vez por candidato",
    ctx.chamadas.filter(function (c) { return /^POST \/main-api\/products\/[a-f0-9]{24}$/.test(c); }).length, 3);
  conferir("e o HTML não foi buscado (a rota substitui, não soma)",
    ctx.chamadas.filter(function (c) { return /^GET \/pt-br\/products\//.test(c); }).length, 0);
  var cDisco = porId[DISCO] || {};
  conferir("candidato gravado diz que a ficha veio da rota", cDisco.fichaPor, "api");
  var barata = (cDisco.variantes || []).filter(function (v) { return v.variantId === BARATA; })[0] || {};
  var precoBarata = ler(DISCO + ".precos.json").payload.variants[BARATA].pricePerItem.amount;
  conferir("preço (do /prices) e nome (da rota) casam pelo variantId",
    [barata.preco, barata.nome], [precoBarata, NOME_BARATA]);
  conferir("todas as variantes gravadas têm nome",
    (cDisco.variantes || []).filter(function (v) { return !v.nome; }).length, 0);
  conferir("o peso declarado chega ao candidato gravado",
    porId[PESO] && porId[PESO].pesoDeclarado && porId[PESO].pesoDeclarado.gramas, 2400);

  /* ═════════ 3. o que não pode quebrar (sintético: roda em qualquer lugar) ═════════ */
  console.log("\n3. reserva, busca antiga e o que não é peso");
  var variantesA = [{ id: "cccccccccccccccccccccccc", preco: 1.5 }];
  var produtoA = { payload: { name: "Produto A", attributes: [{ key: "Peso", value: "Other" }],
    variants: [{ id: "cccccccccccccccccccccccc", mainAttribute: { key: "Cor", value: "Azul 125mm" } }] } };

  async function comReserva(st) {
    var ctxR = contextoFalso({
      precos: function () { return precosSinteticos(variantesA); },
      produto: function () { return resposta(st, { erro: st }); }
    });
    return Coleta.candidatoCompleto(ctxR, ID_A);
  }
  var r502 = await comReserva(502);
  conferir("rota de produto em 502: cai no HTML, candidato válido com preço",
    [r502.erro || null, r502.fichaPor, r502.titulo, r502.variantes.length, r502.variantes[0].preco],
    [null, "html", "Produto de reserva aaaaaa", 1, 1.5]);
  var r404 = await comReserva(404);
  conferir("rota de produto em 404: idem", [r404.erro || null, r404.fichaPor], [null, "html"]);

  var ctxAntiga = contextoFalso({
    precos: function () { return { payload: { prices: [{ minPrice: 3, maxPrice: 3, minQuantity: 10 }], minTotalQuantity: 10 } }; },
    produto: function () { return resposta(200, { payload: { name: "Sem variantes", variants: [] } }); }
  });
  var antiga = await Coleta.candidatoCompleto(ctxAntiga, ID_B);
  conferir("candidato sem variante nenhuma segue válido",
    [antiga.erro || null, antiga.variantes, antiga.minPrice, antiga.titulo], [null, [], 3, "Sem variantes"]);

  var ctxOther = contextoFalso({
    precos: function () { return precosSinteticos(variantesA); },
    produto: function () { return resposta(200, produtoA); }
  });
  var other = await Coleta.candidatoCompleto(ctxOther, ID_A);
  conferir("\"Peso: Other\" não é peso", other.pesoDeclarado, null);
  conferir("variante de \"Cor\" grava o eixo junto do nome",
    [other.variantes[0].nome, other.variantes[0].atributo], ["Azul 125mm", "Cor"]);

  conferir("peso bruto perde para o líquido",
    Coleta.pesoDosAtributos([{ key: "Peso bruto", value: "5kg" }, { key: "Peso líquido", value: "2.7" }]).gramas, 2700);
  conferir("só o bruto declarado: ele vale", Coleta.pesoDosAtributos([{ key: "Peso bruto", value: "800g" }]).gramas, 800);
  conferir("número solto no nome não é peso",
    [Coleta.pesoNoNome("Class a 115*1.2*16mm cutting disc (600 pieces/box)"), Coleta.pesoNoNome("400 mesh 100 pieces"),
     Coleta.pesoNoNome("[bag] 42g"), Coleta.pesoNoNome("2kg pack")],
    [null, null, 42, 2000]);

  console.log("");
  if (erros) {
    console.error(erros + " de " + casos + " casos falharam — a coleta deixou de gravar variante ou peso.");
    process.exit(1);
  }
  console.log("TUDO VERDE · " + casos + " casos · a coleta grava o nome de cada variante e o peso declarado.");
})().catch(function (e) {
  console.error("ERRO: " + (e && e.stack ? e.stack : e));
  process.exit(1);
});
