/* ============================================================
   coleta.js — busca por imagem + preço real, sem renderizar página

   Substitui daemon.js + variantes.js. Usa os três endpoints
   internos da JoomPro direto do Node, com scripts/sessao.json.
   Ver memória [[fontes-de-dados-joom]].

       node scripts/coleta.js [fila/jobs.json]

   Entra: fila/jobs.json  (id, nome, fotos[])
   Sai:   resultados/<id>.json   candidatos com preço REAL da variante

   POR QUE existe: abrir a página de um candidato custa ~4.000 ms e
   dispara ~230 requisições; a API custa 40 ms e dispara 1. Foi o peso
   da renderização que gerou 24% de 403 na busca "ferramenta" — os
   MESMOS ids responderam 200 pela API. Ver [[limite-de-taxa-joompro]].
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Links = require("../nucleo/links.js");
var ColetaFornecedor = require("../nucleo/coleta-fornecedor.js");
var BuscaImagem = require("../nucleo/busca-imagem-joompro.js");
var { request } = require("playwright-core");
/* Captura peso declarado para diagnóstico; sem leitura válida, a conta usa padrão com aviso. */
var PesoParser = null;
try { PesoParser = require("./peso-parser.js"); } catch (e) { PesoParser = null; }

var RAIZ = path.join(__dirname, "..");
var SESSAO = path.join(__dirname, "sessao.json");
var SAIDA = path.join(RAIZ, "dados", "resultados");
var ARQ_MARCAS = path.join(RAIZ, "dados", "fila", "imagens-busca.json");

/* concorrência sóbria: é a conta do cliente e a API é interna, sem
   contrato. 20 foi testado sem nenhum 403; fica em 12 por margem. */
/* upload é o endpoint sensível: deu 429 a 4 em paralelo. Preço aguentou 20. */
var CONC_FOTO = parseInt(process.env.JOOM_CONC_FOTO, 10) || 2;
var CONC_PRECO = parseInt(process.env.JOOM_CONC_PRECO, 10) || 12;
/* JOOM_POOL=N: sobe N sessoes ANONIMAS independentes p/ paralelizar o upload
   alem da conc 2 (o 429 do upload e por-SESSAO, nao por-IP — auditado 20/07).
   Medido: pool 32 = 32 produtos/8s vs ~180s a conc 2. 0 = modo classico
   (sessao.json logada). Ver mint-pool.js e CONFERENCIA-FUNCIONAL.md. */
var CONC_POOL = parseInt(process.env.JOOM_POOL, 10) || 0;

function log(m) {
  console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m);
}

/* O painel lê a % de pedidos/<id>/progresso.json. O daemon.js e o
   variantes.js — que este script substituiu — marcavam; a marcação
   caiu junto na troca e a barra ficou parada em "Pedido recebido"
   com a esteira inteira rodando (19/07/2026). */
function marcarEtapa(chave, detalhe, ndo) {
  try {
    var arg = [path.join(__dirname, "etapa.js"), chave, detalhe];
    if (ndo) arg.push("ndo");
    require("child_process").execFileSync(process.execPath, arg, { stdio: "ignore" });
  } catch (e) { /* progresso é cosmético: nunca derruba a esteira */ }
}

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}
function uuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    var r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/* Fotos marcadas no painel MANDAM — mesmo comportamento do daemon.js.
   Se o usuário escolheu até 3 imagens para um produto no painel
   (fila/imagens-busca.json, escrito pelo servidor em POST /api/imagens-busca),
   a varredura usa exatamente essas, e a quantidade marcada define quantas
   buscas o produto ganha.

   Sem isto o coleta.js ignoraria a escolha do usuário EM SILÊNCIO e buscaria
   pela foto original do anúncio — o painel diria uma coisa e a esteira faria
   outra. Paridade obrigatória antes de o coleta.js substituir o daemon.js. */
function aplicarMarcas(jobs) {
  var marcas;
  try { marcas = lerJson(ARQ_MARCAS); }
  catch (e) { return jobs; }

  jobs.forEach(function (job) {
    var fotos = marcas[job.id];
    if (Array.isArray(fotos) && fotos.length) {
      job.fotos = fotos.slice(0, 3);
      log(job.id + " · " + job.fotos.length + " foto(s) marcadas no painel substituem as da fila");
    }
  });
  return jobs;
}

/* ─────────────  fila com N trabalhadores  ───────────── */
async function emParalelo(itens, n, tarefa) {
  var prox = 0, saida = new Array(itens.length);
  async function trab() {
    while (prox < itens.length) {
      var i = prox++;
      try { saida[i] = await tarefa(itens[i], i); }
      catch (e) { saida[i] = { erro: e.message }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trab));
  return saida;
}

/* ─────────────  1. foto → imageId  ─────────────
   O upload TEM limite de taxa: devolve 429 quando aperta. Medido em
   19/07 com concorrência 4 — 1 produto em 10 caiu assim. Diferente do
   endpoint de preços, que aguentou 20 em paralelo sem reclamar. */
async function subirFoto(ctx, url, tentativas) {
  tentativas = tentativas || 4;

  /* MODO FOTO: a imagem que o usuário sobe no painel fica em disco
     (pedidos/<id>/foto-1.jpg), não numa URL. Aceitar os dois. */
  var buf;
  try {
    if (/^https?:\/\//i.test(url)) {
      var r = await ctx.get(url);
      if (!r.ok()) throw new Error("baixar foto: " + r.status());
      buf = await r.body();
    } else {
      var p = path.isAbsolute(url) ? url : path.resolve(RAIZ, url);
      if (!fs.existsSync(p)) throw new Error("foto local nao encontrada: " + p);
      buf = fs.readFileSync(p);
    }
  } catch (e) {
    /* A JoomPro ainda não foi consultada. Preserva a origem mesmo quando o
       erro do arquivo ou do download muda de texto. */
    if (e.code !== "PRAZO_JOOMPRO") e.origem = "anuncio";
    throw e;
  }

  var espera = 1500;
  for (var t = 0; t < tentativas; t++) {
    var up = await ctx.post("/main-api/search/getImageEmbedding", {
      multipart: {
        image: { name: "alvo.webp", mimeType: "image/webp", buffer: buf },
        filename: "alvo.webp"
      }
    });
    if (up.ok()) {
      var j = await up.json();
      var id = (j.payload && j.payload.id) || j.id;
      if (!id) throw new Error("sem imageId na resposta");
      return id;
    }
    if (up.status() !== 429) throw new Error("getImageEmbedding: " + up.status());
    /* 429 = pedimos rápido demais; esperar e insistir */
    if (t + 1 < tentativas) await ctx.esperar(espera);
    espera = Math.round(espera * 1.8);
  }
  throw new Error("getImageEmbedding: 429 apos " + tentativas + " tentativas");
}

/* A busca usa a mesma API estruturada do site. A extração antiga exigia
   aspas logo após o id no href e perdia todos os cards com ?entryId=... . */
var candidatosDe = BuscaImagem.candidatosDe;

/* ─────────────  3a. produto → título, NOME da variante e peso  ─────────────
   O endpoint de preços devolve variantId, minQuantity e pricePerItem, mas
   NÃO o nome da variante — e sem nome o conferidor não julga identidade.

   O NOME SAÍA DO HTML E PAROU DE SAIR SEM AVISO. Até 03/09/2026 o HTML servido
   trazia as variantes num JSON embutido, e o regex lá embaixo as achava. Depois
   a JoomPro passou a entregá-las numa chamada que a própria página faz
   (POST /main-api/products/<id>), e o HTML ficou só com o título. Medido em
   01/10/2026 na busca "disco de corte": 0 de 3.687 variantes com nome. Nada
   quebrou na tela — o título continuava vindo, o preço também —, só que o card
   passou a usar a variante mais barata sem saber que ela era um disco de 107 mm
   num anúncio de 115 mm, ou uma bateria numa serra.

   A rota de produto é a mesma que a página usa, sem corpo, autenticada pelo
   mesmo cookie do /prices. Ela devolve, por variante, o `mainAttribute`
   ({key: "Especificações" | "Cor" | ..., value: "Class a 115*1.2*16mm cutting
   disc (600 pieces/box)"}) com os mesmos ids do /prices, e as especificações do
   produto em `attributes` — onde mora o peso, quando o fornecedor declara.

   Ela SUBSTITUI a chamada ao HTML em vez de somar outra: o `name` dela é o
   mesmo texto do <title> (18 de 18 fornecedores conferidos) e ela responde mais
   rápido (~0,75 s contra ~1,1 s do HTML). O HTML fica como reserva, para o dia
   em que a rota falhar (502 e 404 apareceram na medição) — reserva que traz o
   título e o preço, mas não o nome da variante. */

/* Peso declarado nas especificações. O rótulo varia ("Peso", "Peso líquido",
   "Peso (sem cabo)", "Peso bruto") e o valor às vezes vem sem unidade ("2.7")
   — o normalizarGramas do peso-parser.js já decide isso do mesmo jeito para
   todo o projeto. O peso BRUTO fica por último: é o da caixa, não o do produto.
   "Peso: Other" existe (visto em 01/10/2026) e não é peso: sai nulo. */
function pesoDosAtributos(atributos) {
  if (!PesoParser || !Array.isArray(atributos)) return null;
  var doPeso = atributos.filter(function (a) {
    return a && /^\s*(peso|weight)\b/i.test(String(a.key || ""));
  });
  doPeso.sort(function (a, b) {
    return (/bruto|gross/i.test(a.key) ? 1 : 0) - (/bruto|gross/i.test(b.key) ? 1 : 0);
  });
  for (var i = 0; i < doPeso.length; i++) {
    var g = PesoParser.normalizarGramas(doPeso[i].value);
    if (g) return { gramas: g, fonte: "spec", rotulo: String(doPeso[i].key), valor: String(doPeso[i].value) };
  }
  return null;
}

/* Peso no NOME da variante ("[blue plastic bag] 24g", "(0.28g)"). Só com a
   unidade escrita: número solto num nome de variante é medida ("107*1.2*16mm",
   "400 mesh"), não peso. */
function pesoNoNome(nome) {
  if (!PesoParser || !nome) return null;
  var m = /(\d+(?:[.,]\d+)?)\s*(kg|g)(?![a-z])/i.exec(String(nome));
  return m ? PesoParser.normalizarGramas(m[1] + m[2]) : null;
}

/* A maior imagem que a variante oferece — é a que a conferência por foto lê. */
function maiorImagem(img) {
  var lista = (img && img.images) || [];
  var melhor = null;
  lista.forEach(function (i) { if (i && i.url && (!melhor || (i.width || 0) > (melhor.width || 0))) melhor = i; });
  return melhor ? melhor.url : null;
}

/* A resposta da rota de produto → o que a coleta grava. Função pura: a trava
   testar-variantes.js a exercita com respostas no formato da rota. */
function lerProdutoDaApi(json) {
  var p = (json && (json.payload || json)) || {};
  var porVariante = {};
  (p.variants || []).forEach(function (v) {
    if (!v || !v.id) return;
    var attr = v.mainAttribute || {};
    var item = { nome: attr.value || null, atributo: attr.key || null, img: maiorImagem(v.mainImage) };
    var g = pesoNoNome(attr.value);
    if (g) item.pesoGramas = g;
    porVariante[v.id] = item;
  });
  var peso = pesoDosAtributos(p.attributes);
  if (!peso && PesoParser && p.description) {
    try { peso = PesoParser.extrairPeso(String(p.description).replace(/<[^>]+>/g, "\n")); } catch (e) { peso = null; }
  }
  return { titulo: typeof p.name === "string" && p.name.trim() || (typeof p.engName === "string" && p.engName.trim()) || null,
    tituloIdioma: typeof p.name === "string" && p.name.trim() ? null : (typeof p.engName === "string" && p.engName.trim() ? "en" : null), porVariante: porVariante, pesoDeclarado: peso, fichaPor: "api" };
}

async function fichaPelaApi(ctx, productId, idioma) {
  var r = null;
  for (var t = 0; t < 2; t++) {
    r = await ctx.post("/main-api/products/" + productId, idioma ? { headers: { "accept-language": idioma } } : undefined);
    if (r.ok()) return lerProdutoDaApi(await r.json());
    /* 429 e 5xx passam se insistir; 404 é produto retirado, não insiste */
    if (r.status() !== 429 && r.status() < 500) break;
    await new Promise(function (ok) { setTimeout(ok, 800); });
  }
  return { erro: "produto " + r.status() };
}

async function fichaDe(ctx, productId) {
  var api;
  try { api = await fichaPelaApi(ctx, productId); }
  catch (e) { api = { erro: "rota de produto indisponível" }; }
  if (!api.erro && api.titulo) return api;
  if (!api.erro) {
    try {
      var ingles = await fichaPelaApi(ctx, productId, "en");
      if (ingles.titulo) return Object.assign({}, api, { titulo: ingles.titulo, tituloIdioma: "en" });
    } catch (e) { /* a página ainda pode fornecer o nome */ }
  }
  var html;
  try { html = await fichaPeloHtml(ctx, productId); }
  catch (e) { html = { erro: "página de produto indisponível" }; }
  if (api.erro) return Object.assign({}, html, { avisoApi: api.erro, semTitulo: !html.titulo });
  return Object.assign({}, api, {
    titulo: html.titulo || null, semTitulo: !html.titulo,
    tituloPor: html.titulo ? "html" : null,
    avisoTitulo: html.titulo ? null : "nome ausente na rota e na página",
    porVariante: Object.assign({}, html.porVariante || {}, api.porVariante || {})
  });
}

/* Reserva: o caminho de antes de 01/10/2026. Traz o título e, em página que
   ainda embute o JSON, o nome da variante. ctx.get() busca só o documento:
   1 requisição, não as ~230 de um render. */
async function fichaPeloHtml(ctx, productId) {
  var r = await ctx.get("/pt-br/products/" + productId, { headers: { accept: "text/html" } });
  if (!r.ok()) return { erro: "html " + r.status() };
  var h = await r.text();

  var titulo = (h.match(/<title>([^<]{5,300})<\/title>/) || [])[1] || null;
  if (titulo) titulo = titulo.replace(/^Compre\s+/i, "").replace(/\s+no atacado no Joom\.pro.*$/i, "").trim();

  /* Reserva HTML: conserva o peso encontrado para diagnóstico. Texto livre
     não confirma o peso da variante e não entra automaticamente no frete. */
  var textoAprox = h.replace(/<script[\s\S]*?<\/script>/gi, " ")
                    .replace(/<style[\s\S]*?<\/style>/gi, " ")
                    .replace(/<[^>]+>/g, "\n")
                    .replace(/&nbsp;/g, " ");
  var peso = null;
  try { peso = PesoParser ? PesoParser.extrairPeso(textoAprox) : null; } catch (e) { peso = null; }

  /* o JSON vem escapado dentro do HTML: \"id\":\"...\" */
  var texto = h.replace(/\\"/g, '"');
  var porVariante = {};
  var re = /"id":"([a-f0-9]{24})","productId":"[a-f0-9]{24}"([\s\S]{0,2200}?)"mainAttribute":\{[^}]*?"value":"([^"]{1,160})"/g;
  var m;
  while ((m = re.exec(texto)) !== null) {
    var img = (m[2].match(/"url":"(https:\/\/img\.joomprocdn\.net\/[^"]+_original\.[a-z]+)"/) ||
               m[2].match(/"url":"(https:\/\/img\.joomprocdn\.net\/[^"]+)"/) || [])[1] || null;
    porVariante[m[1]] = { nome: m[3], img: img };
  }
  return { titulo: titulo, porVariante: porVariante, pesoDeclarado: peso, fichaPor: "html" };
}

/* ─────────────  3b. produto → preço real  ───────────── */
async function precoDe(ctx, productId) {
  var r = await ctx.post("/main-api/products/prices", {
    data: { channelType: "sea", items: [], productId: productId, requestId: uuid() }
  });
  if (!r.ok()) return { erro: "prices " + r.status() };
  var j = await r.json();
  var p = j && (j.payload || j);

  if (!p || typeof p !== "object" || (!p.variants && !Array.isArray(p.prices))) {
    return { erro: "prices: resposta inválida" };
  }

  function val(x) {
    if (x == null) return null;
    if (typeof x === "number") return x;
    return x.amount != null ? x.amount : null;
  }

  var faixa = (p.prices && p.prices[0]) || {};
  var vars = [];
  if (p.variants && typeof p.variants === "object") {
    Object.keys(p.variants).forEach(function (vid) {
      var v = p.variants[vid] || {};
      vars.push({
        variantId: vid,
        preco: val(v.pricePerItem) != null ? val(v.pricePerItem) : val(v.price),
        minQtd: v.minQuantity != null ? v.minQuantity : null
      });
    });
  }

  if (!(typeof faixa.minPrice === "number" && isFinite(faixa.minPrice) && faixa.minPrice > 0) &&
      !vars.some(function (v) { return typeof v.preco === "number" && isFinite(v.preco) && v.preco > 0; })) {
    return { erro: "prices: resposta sem preço confirmado" };
  }
  return {
    minPrice: faixa.minPrice != null ? faixa.minPrice : null,
    maxPrice: faixa.maxPrice != null ? faixa.maxPrice : null,
    minQuantity: faixa.minQuantity != null ? faixa.minQuantity : null,
    /* a TRAVA do pedido: quando maior que o lote da variante, é ela que vale */
    travaUn: p.minTotalQuantity != null ? p.minTotalQuantity : null,
    variantes: vars
  };
}

/* junta preço + nome/imagem da variante */
async function candidatoCompleto(ctx, productId) {
  var res = await Promise.all([precoDe(ctx, productId), fichaDe(ctx, productId)]);
  var pr = res[0], fi = res[1];
  if (pr.erro || fi.erro) return { erro: pr.erro || fi.erro };

  (pr.variantes || []).forEach(function (v) {
    var f = (fi.porVariante || {})[v.variantId];
    v.nome = f ? f.nome : null;
    v.img = f ? f.img : null;
    /* o eixo da variante ("Especificações", "Cor"...) diz se o nome é medida
       ou só cor; e o peso que o fornecedor escreveu no nome, quando escreveu */
    if (f && f.atributo) v.atributo = f.atributo;
    if (f && f.pesoGramas) v.pesoGramas = f.pesoGramas;
  });
  /* variante mais barata primeiro — é a que decide */
  pr.variantes.sort(function (a, b) {
    if (a.preco == null) return 1;
    if (b.preco == null) return -1;
    return a.preco - b.preco;
  });
  pr.titulo = fi.titulo || null;
  pr.semTitulo = !pr.titulo;
  pr.tituloIdioma = fi.tituloIdioma || null;
  pr.tituloPor = fi.tituloPor || fi.fichaPor || null;
  pr.avisoTitulo = fi.avisoTitulo || null;
  /* Mesmo campo da captura de variantes; a conta valida unidade e origem antes de usar. */
  pr.pesoDeclarado = fi.pesoDeclarado || null;
  /* de onde veio a ficha: "api" (rota de produto) ou "html" (a reserva, que
     não traz o nome da variante). É o que o resumo da coleta conta. */
  pr.fichaPor = fi.fichaPor || null;
  return pr;
}

/* "foto 1 (arquivo enviado): 35 · foto 2 (anúncio): FALHOU — motivo". Função
   pura, para a trava conferir a frase sem rede. */
function resumoPorFoto(r) {
  var buscas = (r && r.buscas) || [];
  if (!buscas.length) return null;
  var fotos = (r && r.fotos) || [];
  return "por foto → " + buscas.map(function (b) {
    var caminho = fotos[b.foto - 1] || "";
    var origem = /^https?:\/\//i.test(caminho) ? "anúncio" : "arquivo enviado";
    return "foto " + b.foto + " (" + origem + "): " + (b.erro
      ? "FALHOU — " + b.erro
      : b.vazioAposEsperar ? "voltou vazia depois das tentativas (a JoomPro pode não ter terminado)"
      : b.achados + " candidato" + (b.achados === 1 ? "" : "s"));
  }).join(" · ") + " · " + (r.candidatos || []).length + " diferentes no total";
}

/* ─────────────  um produto do MeLi, ponta a ponta  ───────────── */
async function processar(ctx, job, prazoSemProgresso) {
  ctx = BuscaImagem.comPrazo(ctx, Math.min(prazoSemProgresso || Infinity, Date.now() + BuscaImagem.LIMITE_PRODUTO_MS));
  /* A FOTO DO ALVO VAI JUNTO DO RESULTADO, e não é redundância.
     A conferência de identidade lia essa URL do `dados/fila/jobs.json` — um
     arquivo que a PRÓXIMA busca sobrescreve. Em 28/08/2026 uma busca por foto
     rodou enquanto a conferência estava no meio: o jobs.json passou de 60
     produtos para 1, e os 58 seguintes foram pulados com "sem foto do alvo".
     Vinte minutos de fichas escritas e ZERO candidatos conferidos.

     O resultado de cada produto é o arquivo que ninguém sobrescreve enquanto
     ele existir. A foto que originou a busca pertence a ele. */
  var saida = { id: job.id, nome: job.nome, fotoAlvo: (job.fotos || [])[0] || null,
    fotos: (job.fotos || []).slice(), buscas: [], candidatos: [], erro: null };
  var vistos = {};

  /* SEM FOTO NÃO É "NÃO ACHEI" — É "NÃO PROCUREI", e a diferença muda o que a
     pessoa faz a seguir. O laço abaixo roda zero vezes quando `job.fotos` vem
     vazio (produto sem imagem no anúncio), `saida.erro` fica null, e o
     montar-data conta o produto como "sem fornecedor na JoomPro" — que a tela
     explica como catálogo que não tem o item. Achado na auditoria de 27/08. */
  if (!(job.fotos || []).length) {
    saida.erro = "nenhuma foto para buscar — este anúncio não tem imagem, " +
      "então a JoomPro não chegou a ser consultada";
    saida.coleta = ColetaFornecedor.doResultado(saida);
    return saida;
  }

  for (var f = 0; f < (job.fotos || []).length; f++) {
    try {
      var imageId = await subirFoto(ctx, job.fotos[f]);
      var achado = await candidatosDe(ctx, imageId);
      saida.buscas.push({
        foto: f + 1, imageId: imageId, achados: achado.ids.length,
        tentativas: achado.tentativas,
        /* falha explícita: busca que voltou vazia mesmo depois de esperar.
           Sem isto o produto viraria "sem custo" sem ninguém saber por quê. */
        vazioAposEsperar: achado.vazioAposEsperar || false
      });
      if (achado.vazioAposEsperar) {
        saida.erro = (saida.erro || "") + "foto " + (f + 1) + ": busca por imagem devolveu vazio apos " +
          achado.tentativas + " tentativas; ";
      }

      /* A ordem em que a JoomPro devolve E o ranking de semelhanca visual
         — o indice de imagem dela trabalhando. Guardar rankVisual e
         vistoEm porque os dois se perdiam aqui:

         · rankVisual: a lista era reordenada por preco mais adiante e a
           posicao original sumia. Medido em 20/07: os candidatos que
           apresentavamos como #0 a #5 estavam nas posicoes visuais 9,
           28, 20, 24, 25 e 18 — ordenar por preco INVERTE a semelhanca.

         · vistoEm: com varias fotos do mesmo anuncio, aparecer em TODAS
           e o sinal forte de "e o mesmo produto". O dedupe antigo so
           registrava a primeira foto (daFoto), entao a intersecao era
           impossivel de calcular depois. */
      achado.ids.forEach(function (pid, posicao) {
        if (vistos[pid]) {
          var ja = vistos[pid];
          if (ja.vistoEm.indexOf(f + 1) === -1) ja.vistoEm.push(f + 1);
          /* fica com a MELHOR posicao entre as fotos */
          if (posicao < ja.rankVisual) ja.rankVisual = posicao;
          return;
        }
        var cand = {
          productId: pid,
          url: "/pt-br/products/" + pid,
          img: (achado.imgPorId || {})[pid] || null,
          daFoto: f + 1,
          rankVisual: posicao,
          vistoEm: [f + 1]
        };
        vistos[pid] = cand;
        saida.candidatos.push(cand);
      });
    } catch (e) {
      /* falha de foto NUNCA pode ficar só enterrada em buscas[]: sem isto
         o produto vira "sem custo" sem ninguém saber por quê. */
      saida.buscas.push({ foto: f + 1, erro: e.message.slice(0, 120), origem: e.origem || "joompro" });
      saida.erro = (saida.erro || "") + "foto " + (f + 1) + ": " + e.message.slice(0, 90) + "; ";
    }
  }

  if (!saida.candidatos.length && !saida.erro) {
    saida.erro = "nenhum candidato e nenhuma falha registrada — investigar";
  }

  /* preço + ficha de todos os candidatos, em paralelo */
  var fichas = await emParalelo(saida.candidatos, CONC_PRECO, function (c) {
    return candidatoCompleto(ctx, c.productId);
  });
  saida.candidatos.forEach(function (c, i) {
    var p = fichas[i] || {};
    c.titulo = p.titulo || null;
    c.semTitulo = !c.titulo;
    c.tituloIdioma = p.tituloIdioma || null;
    c.tituloPor = p.tituloPor || null;
    c.avisoTitulo = p.avisoTitulo || null;
    c.pesoDeclarado = p.pesoDeclarado || null;
    c.preco = p.minPrice;
    c.precoMax = p.maxPrice;
    c.moqUn = p.minQuantity;
    c.travaUn = p.travaUn;
    /* entrada = o desembolso mínimo real: preço x a TRAVA, não o lote da variante */
    c.entrada = (p.minPrice != null && p.travaUn != null)
      ? Math.round(p.minPrice * p.travaUn) : null;
    c.variantes = p.variantes || [];
    c.fichaPor = p.fichaPor || null;
    if (p.erro) c.erro = p.erro;
  });

  /* ordem de preço: o mais barato primeiro, como a folha de contato espera */
  saida.candidatos.sort(function (a, b) {
    if (a.preco == null) return 1;
    if (b.preco == null) return -1;
    return a.preco - b.preco;
  });
  saida.candidatos.forEach(function (c, i) { c.indice = i; });

  saida.coleta = ColetaFornecedor.doResultado(saida);
  return saida;
}

/* As funções acima saem daqui para a trava (scripts/testar-variantes.js)
   chamar a coleta com respostas no formato da JoomPro (dado inventado), sem
   sessão nem rede. O corpo abaixo só roda quando este arquivo é chamado
   direto — que é o que a esteira faz. Mesmo arranjo do conferir-ficha.js. */
/* Disparar a conferência das fotos e anotar quem ela é mora no
   nucleo/disparar-conferencia.js (LUC-511): é o trecho que o teste executa
   de verdade, sem carregar o navegador que este arquivo usa. */
var dispararConferencia = require("../nucleo/disparar-conferencia.js");

module.exports = {
  dispararConferencia: dispararConferencia,
  lerProdutoDaApi: lerProdutoDaApi,
  pesoDosAtributos: pesoDosAtributos,
  pesoNoNome: pesoNoNome,
  fichaDe: fichaDe,
  precoDe: precoDe,
  candidatoCompleto: candidatoCompleto,
  processar: processar,
  resumoPorFoto: resumoPorFoto,
  emParalelo: emParalelo
};

if (require.main !== module) return;

/* ─────────────  fila  ───────────── */
(async function () {
  fs.mkdirSync(SAIDA, { recursive: true });
  var jobs = lerJson(path.resolve(RAIZ, process.argv[2] || "dados/fila/jobs.json"));

  /* Fotos escolhidas para a busca (dados/fila/imagens-busca.json) substituem as
     da fila. A função existe desde o começo e NUNCA era chamada — a esteira
     ignorava o arquivo em silêncio.
     Hoje o botão "+" não está no card (saiu a pedido do cliente em 22/07), então
     na prática isto é no-op: sem arquivo, os jobs passam intactos. Fica ligado
     porque o servidor continua aceitando POST /api/imagens-busca — enquanto
     houver quem escreva o arquivo, ignorá-lo é o pior dos dois mundos. */
  jobs = aplicarMarcas(jobs);
  var HEADERS = {
    "accept-language": "pt-BR,pt;q=0.9",
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
  };
  function novoCtx(storageState) {
    return request.newContext({ storageState: storageState, baseURL: Links.hostApi("joompro"), extraHTTPHeaders: HEADERS });
  }

  /* ── CANAIS de coleta: cada canal tem um request-context (= uma sessao).
     MODO POOL (JOOM_POOL=N): N sessoes ANONIMAS, 1 ctx cada -> upload de N em
     paralelo sem 429. MODO CLASSICO: 1 ctx (sessao.json logada) com CONC_FOTO
     canais compartilhando-o (comportamento antigo). Fallback: pool falhou/vazio
     -> classico, sem derrubar a coleta. ── */
  var canais = [], poolNav = null, modo = "classico", usaPool = false, mp = null;
  if (CONC_POOL > 0) {
    try {
      mp = require("./mint-pool.js");
      var TTL = parseInt(process.env.JOOM_POOL_TTL_MIN, 10) || 5;
      /* PRÉ-MINT: reusa o pool salvo (idade < TTL) ou minta um novo de CONC_POOL
         (o TETO, ex 32). AUTO-DIMENSÃO: esta busca usa só min(produtos, teto)
         sessões — o resto do pool fica guardado p/ a próxima busca da rajada. */
      log("pool: garantindo " + CONC_POOL + " sessoes (reusa se < " + TTL + "min)…");
      var tm = Date.now();
      var pool = await mp.garantirPool(CONC_POOL, TTL);
      poolNav = pool.nav;   // null quando reusado (não abriu browser)
      var usar = Math.min(jobs.length, pool.states.length);
      for (var si = 0; si < usar; si++) canais.push({ ctx: await novoCtx(pool.states[si]) });
      if (canais.length) {
        usaPool = true;
        modo = pool.reusado ? ("pool·reuso " + pool.idadeMin.toFixed(0) + "min") : "pool·novo";
        log("pool: " + canais.length + " canais (de " + pool.states.length + " sessoes) · " +
          (pool.reusado ? "REUSADO (0s de mint)" : "mintado em " + ((Date.now() - tm) / 1000).toFixed(1) + "s"));
      }
    } catch (e) { log("pool falhou (" + String(e.message).slice(0, 80) + ") — fallback sessao.json"); }
  }
  if (!canais.length) {
    var ctxUnico = await novoCtx(lerJson(SESSAO));
    for (var ci = 0; ci < CONC_FOTO; ci++) canais.push({ ctx: ctxUnico });
  }

  var t0 = Date.now();
  var totalFotos = jobs.reduce(function (s, j) { return s + (j.fotos || []).length; }, 0);
  marcarEtapa("imagem", jobs.length + " produtos · " + totalFotos + " fotos", true);
  log(jobs.length + " produtos · " + totalFotos + " fotos · modo " + modo + " · " + canais.length + " canais / preço " + CONC_PRECO);

  /* fila: cada canal (ctx) puxa jobs da fila comum ate esvaziar */
  var feitos = 0, totalCand = 0, semPreco = 0, prox = 0, sessaoExpirou = false;
  var controle = BuscaImagem.controleFila();
  var variantes = 0, variantesComNome = 0, fichasPeloHtml = 0, comPeso = 0;
  async function canalWorker(canal) {
    while (prox < jobs.length) {
      var job = jobs[prox++];
      var motivo = controle.motivo();
      var r;
      if (motivo) {
        r = { id: job.id, nome: job.nome, fotos: job.fotos || [], fotoAlvo: (job.fotos || [])[0] || null,
          candidatos: [], buscas: [], erro: motivo, naoConsultado: true };
        r.coleta = { estado: "falha", origem: "joompro", acao: controle.acao(), motivo: "Este produto não foi consultado. " + motivo };
      } else {
        r = await processar(canal.ctx, job, controle.prazo());
        controle.registrar(r);
      }
      /* 401 = token da sessão expirou. Como o pool foi mintado junto, todas
         venceram — marca para invalidar o pool salvo no fim (re-minta na próxima). */
      if (r.erro && /\b401\b/.test(r.erro)) sessaoExpirou = true;
      fs.writeFileSync(path.join(SAIDA, job.id + ".json"), JSON.stringify(r, null, 2), "utf8");
      totalCand += r.candidatos.length;
      semPreco += r.candidatos.filter(function (c) { return c.preco == null; }).length;
      r.candidatos.forEach(function (c) {
        if (c.fichaPor === "html") fichasPeloHtml++;
        if (c.pesoDeclarado) comPeso++;
        (c.variantes || []).forEach(function (v) { variantes++; if (v.nome) variantesComNome++; });
      });
      feitos++;
      log("(" + feitos + "/" + jobs.length + ") " + job.id + " · " +
        r.candidatos.length + " candidatos · " +
        r.candidatos.filter(function (c) { return c.preco != null; }).length + " com preço");
      /* FOTO A FOTO. O total acima esconde de onde veio cada candidato: numa
         busca por foto, a foto de quem buscou é a 1ª e as dos anúncios são o
         reforço, e "86 candidatos" não diz se a principal respondeu. Falha de
         envio aparece aqui com o motivo, nunca como zero. */
      var porFoto = resumoPorFoto(r);
      if (porFoto) log("      " + porFoto);
    }
  }
  await Promise.all(canais.map(canalWorker));

  /* dispose dos ctxs UNICOS (no classico varios canais compartilham 1) + fecha o browser do pool */
  var ctxsUnicos = [];
  canais.forEach(function (c) { if (ctxsUnicos.indexOf(c.ctx) === -1) ctxsUnicos.push(c.ctx); });
  for (var ui = 0; ui < ctxsUnicos.length; ui++) { try { await ctxsUnicos[ui].dispose(); } catch (_) {} }
  if (poolNav) { try { await poolNav.close(); } catch (_) {} }
  if (usaPool && sessaoExpirou && mp) { mp.invalidarPool(); log("pool: 401 detectado — pool invalidado, re-minta na próxima busca"); }
  var seg = ((Date.now() - t0) / 1000).toFixed(1);
  /* coleta.js faz busca por imagem E preço real: fecha as duas etapas */
  marcarEtapa("imagem", totalCand + " candidatos em " + seg + "s");
  marcarEtapa("variantes", (totalCand - semPreco) + " com preço · " + semPreco + " sem");
  log("pronto em " + seg + "s · " + totalCand + " candidatos · " + semPreco + " sem preço");
  log("media: " + (totalCand / jobs.length).toFixed(1) + " candidatos por produto");
  /* O NOME DA VARIANTE SUMIU EM SILÊNCIO UMA VEZ (de 03/09 a 01/10/2026: 0 de
     3.687) e ninguém viu, porque a coleta não dizia quantos vinham. Agora diz,
     e grita quando é zero — é o dado de que kit, medida e peso dependem. */
  log("variantes: " + variantesComNome + " de " + variantes + " com nome · " +
    comPeso + " candidato(s) com peso declarado" +
    (fichasPeloHtml ? " · " + fichasPeloHtml + " ficha(s) pela reserva do HTML (rota de produto falhou)" : ""));
  if (variantes && !variantesComNome) {
    log("ATENÇÃO: nenhuma variante veio com nome. A rota de produto da JoomPro " +
      "pode ter mudado — sem o nome, o card escolhe a variante só pelo preço.");
  }

  /* ─── CONFERENCIA (2 camadas) ───
     A busca por imagem acha a FORMA mas mistura FUNCOES/MODELOS. Duas passadas:
     1) LEXICO (conferir-funcao, SINCRONO <1ms): corta o lixo obvio de FUNCAO
        pelo titulo (caixa de som x miniatura), barato — nao atrasa a esteira.
     2) VISAO (refinar-visao, Fable, BACKGROUND ~3min): olha a FOTO do anuncio
        x a imagem de cada candidato e confirma se e o MESMO MODELO (nao so
        mesma categoria); marca visaoMatch e re-monta o painel. Substituiu o
        refino de texto (Haiku), que era FROUXO no detalhe. Ver [[refinar-visao]]. */
  var cp = require("child_process");
  /* so os ids DESTE run — NAO --todos, que reprocessaria TODOS os resultados/
     de buscas antigas (ineficiencia). O mesmo array serve ao lexico (aqui) e
     ao refino de visao (abaixo). Guarda: lista vazia cairia no --todos. */
  var idsRun = jobs.map(function (j) { return j.id; });
  if (idsRun.length) {
    try {
      cp.execFileSync(process.execPath,
        [path.join(__dirname, "conferir-funcao.js")].concat(idsRun), { stdio: "inherit" });
    } catch (e) { log("conferir-funcao falhou (esteira segue sem corte): " + String(e.message).slice(0, 80)); }

    /* 1b) TEMA (conferir-tema, síncrono): a busca por imagem devolve a mesma
       FORMA, e num berloque isso são 35 berloques de temas diferentes — Rei
       Leão, dinossauro, cacto. Mesma função, mesmo material, produto outro.
       Corta quem não é do assunto usando a palavra do termo que separa (a que
       aparece em poucos candidatos), então não vira lista de temas para
       manter. Medido na busca de "berloque de avião": 1.984 de 2.520 fora,
       e o que sobrou é o que a visão precisa mesmo olhar. */
    try {
      cp.execFileSync(process.execPath,
        [path.join(__dirname, "conferir-tema.js")].concat(idsRun), { stdio: "inherit" });
    } catch (e) { log("conferir-tema falhou (esteira segue sem corte): " + String(e.message).slice(0, 80)); }
  }

  /* O refino de VISAO e OPT-IN: a chave da aba Regras (config/regras.json →
     refinoVisao) liga, e JOOM_VISAO=1 ganha dela para uma busca pontual.
     Ele custa ~3,5 min e dezenas de chamadas de modelo, e quem paga e a conta
     do cliente. Ligado por padrao, a primeira busca de quem instalou o
     framework gastaria token sem ele ter pedido — e o painel util ja sai em
     ~40 s so com o lexico. Quem quer a qualidade maxima liga por busca.
     JOOM_SEM_VISAO continua desligando, para nao quebrar quem ja usa.
     A decisao mora em nucleo/regras.js porque o esteira.js precisa chegar
     EXATAMENTE na mesma resposta — ver o comentario de la. */
  var idsVisao = ColetaFornecedor.idsParaVisao(RAIZ, jobs);
  var visaoLigada = require("../nucleo/regras.js").querVisao();
  var querVisao = visaoLigada && idsVisao.length > 0;
  if (visaoLigada && !idsVisao.length) log("Nenhum fornecedor confirmado para conferir por foto — não há tarefa de IA para aguardar.");
  if (!querVisao) {
    /* Diz QUANTO custaria ligar, não só que está desligado. A decisão de gastar
       modelo é de quem opera, e ela mudou de tamanho: com as peneiras de função,
       material e tema, o que sobra para a visão caiu de ~2.000 para algumas
       centenas. Sem o número na tela, ninguém percebe que ficou barato. */
    var sobram = 0;
    try {
      idsRun.forEach(function (id) {
        var r = JSON.parse(fs.readFileSync(
          path.join(RAIZ, "dados", "resultados", id + ".json"), "utf8").replace(/^﻿/, ""));
        sobram += (r.candidatos || []).filter(function (c) { return c.funcao !== "lixo"; }).length;
      });
    } catch (e) { /* sem contagem: a mensagem sai sem ela */ }

    if (!visaoLigada) log("refino de VISAO desligado" +
      (sobram ? " · " + sobram + " candidato(s) esperando julgamento por foto" : "") +
      " · painel fica na ordem do lexico (aba Regras liga, ou JOOM_VISAO=1)");
  } else try {
    /* CONFERENCIA POR FICHA (padrao desde 10/08/2026)
       Em vez de "essa foto e igual?", a esteira escreve primeiro a FICHA do
       produto — o que ele obrigatoriamente tem que ser — e depois mede cada um
       dos ~35 candidatos contra ela. A diferenca nao e de grau: o veredito
       antigo era um MATCH/DIFF sem motivo, e reprovou 35 de 35 num teste real
       por detalhes que nao mudam a compra; com a ficha, os mesmos 35 deram 4
       aprovados e 31 recusas com motivo escrito na tela.
       JOOM_VISAO_SIMPLES=1 volta ao refino antigo (util para comparar os dois).
       Ver ficha-produto.js e conferir-candidatos.js. */
    var script = process.env.JOOM_VISAO_SIMPLES ? "refinar-visao.js" : "conferir-ficha.js";
    /* idsRun ja calculado acima (so os ids DESTE run) */
    /* O filho HERDA a trava da esteira (ela passa a posse no fim). Sem dizer
       isso a ele, a conferencia ve a trava ocupada e se recusa, como faria
       diante de uma busca alheia: JOOM_TRAVA_DA_ESTEIRA leva o pid do dono, e
       so vale enquanto esse dono for o da trava (nucleo/trava.js,
       tomarParaConferir). Sem trava (coleta.js rodado solto), vai vazio e o
       filho toma a dele. */
    /* Anota o pid do refino na trava: o esteira.js passa a posse para ele em
       vez de soltar, porque a busca só termina no re-mount, ~3 min depois. */
    /* A anotação é da trava (temporário + rename): regravar o arquivo aqui
       deixava o lock vazio por um instante, com a esteira viva (LUC-213). */
    /* Se a anotação falha, a esteira não sabe que o refino existe: termina,
       solta a trava, e ele seguiria sozinho, sem bater, com a próxima busca
       entrando por cima. Então ele é encerrado aqui (LUC-458); o botão
       "Conferir as fotos" faz a conferência depois. */
    var anotacao = dispararConferencia(script, idsVisao).anotacao;
    if (anotacao === "encerrou") {
      log("nao anotei o refino de visao na trava, e por isso ele foi encerrado (o botao Conferir as fotos faz a conferencia depois)");
    } else if (anotacao === "nao-nasceu") {
      log("nao disparei o refino de visao: o sistema nao deixou abrir o processo (o botao Conferir as fotos faz a conferencia depois)");
    } else if (anotacao === "prazo") {
      log("não consegui registrar a conferência das fotos na trava dentro do prazo: a busca segue sem esperar por ela (se faltar conferir algum produto, o botão Conferir as fotos faz)");
    } else if (anotacao === "terminou-sozinha") {
      /* ninguem foi encerrado: ele acabou por conta propria antes de a anotacao entrar */
      log("nao anotei o refino de visao na trava: ele terminou sozinho antes disso (se faltou conferir algum produto, o botao Conferir as fotos faz)");
    } else {
      log("refino de VISAO (Fable) em background · " + idsVisao.length + " produtos · painel atualiza quando terminar");
    }
  } catch (e) { log("nao disparei o refino de visao: " + String(e.message).slice(0, 80)); }
})().catch(function (e) { console.error("ERRO: " + e.message); process.exit(1); });
