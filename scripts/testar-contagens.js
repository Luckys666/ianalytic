/* ============================================================
   testar-contagens.js — TRAVA: uma busca diz o mesmo número em todas as abas

       node scripts/testar-contagens.js

   POR QUE ESTA TRAVA EXISTE
   Em 27/08/2026 quem testou o painel anotou três coisas que ficaram um mês sem
   medição, porque as conexões estavam caídas:

     · "o mesmo produto aparece duas vezes na lista, com custos e margens
       diferentes";
     · "o Histórico mostra 30 linhas de 40 sem dizer que está mostrando parte";
     · "as contagens de uma mesma busca divergem entre abas (30 / 40 / 53)".

   Medido em 01/10/2026, com o banco de verdade numa base descartável, a mesma
   busca de 40 cards e 13 cortes aparecia assim: a aba Buscar dizia 13 fora do
   painel, o Histórico dizia 9 (os 4 do portão de identidade não eram gravados);
   abrir a busca mostrava 39 sem dizer que um tinha sido excluído; a Pesquisa
   dizia "berloque → 17 no histórico" porque contava só dentro dos 30 que a
   tela carrega; e o Histórico filtrado mostrava 17 linhas embaixo de uma nota
   que dizia "Mostrando os 30". Nenhum desses números estava errado sozinho —
   cada um contava uma coisa, e a tela não dizia qual.

   As listas de Buscas (teto 40) e de Pesquisa (teto 60) cortavam calado, como
   a de Produtos cortava antes de 27/08: o conserto daquele dia não chegou às
   irmãs.

   Na mesma tela, a faixa das conferências em disco: o número ficava sozinho
   numa linha e o resto da frase na de baixo, e ela afirmava "em buscas que
   não estão mais no histórico" sempre que chegava antes da base — com a
   busca ali, na tabela logo abaixo.

   No formulário: com palavra-chave E foto, a busca vai pela palavra e a foto
   não é usada (Pedido.modoDe) — e a tela não dizia nada, enquanto quem
   preenchia os dois achava que a foto definia o produto. A busca não muda
   (decisão de 01/10/2026); a tela avisa antes do envio, com a mesma frase
   que o registro do pedido grava.

   E o par de cards: o `montar-meli-do-mcp.js` agrupa anúncios pela URL da
   foto (regra 1.1 do time — nome igual NÃO casa produto). Dois anúncios do
   mesmo vendedor com o mesmo título e fotos diferentes viram dois produtos,
   cada um com a própria busca por imagem na JoomPro — e dois custos. Eles NÃO
   se juntam (decisão de 01/10/2026); o card diz que o outro existe.

   O QUE ELA FAZ
   Monta a base com o `nucleo/banco.js` real numa pasta temporária, sobe o
   `server.js` real pelo servidor-de-teste.js (porta dada pelo sistema, pid de
   quem responde conferido), confere que ele lê ESSA base, serve um data.js de
   teste por interceptação e lê a tela num Chromium com perfil temporário.
   Não encosta em dados/, no data.js de quem roda nem no _browser_profile.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var http = require("http");
var ServidorDeTeste = require("./servidor-de-teste.js");

var RAIZ = path.join(__dirname, "..");
var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-contagens-"));
var BASE = path.join(tmp, "base");

/* A env vem ANTES do require: o banco.js resolve a pasta na carga do módulo. */
process.env.JOOM_BASE_DIR = BASE;
var Banco = require("../nucleo/banco.js");
var Pedido = require("../nucleo/pedido.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function sair() {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  console.log("");
  console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
    : "OK: " + casos + " caso(s) — cada número da busca diz o que conta, em todas as abas.");
  process.exit(erros ? 1 : 0);
}

/* ---------------------------------------------------------- a base de teste */

/* O carimbo de uma busca é o ISO em milissegundos, e ele é a CHAVE da busca
   na base: duas gravações no mesmo milissegundo viram a mesma busca. Na vida
   real há minutos entre elas; aqui, um laço — então espera o relógio andar. */
function proximoMs() {
  var t = Date.now();
  while (Date.now() === t) { /* espera */ }
}

global.window = {};
new Function("window", fs.readFileSync(path.join(RAIZ, "data.demo.js"), "utf8"))(global.window);
var demo = global.window.JOOM_DATA;
delete global.window;

function clone(o) { return JSON.parse(JSON.stringify(o)); }
function achado(prefixo, i, nome) {
  var a = clone(demo.achados[i % demo.achados.length]);
  a.id = prefixo + String(i).padStart(4, "0");
  a.nome = nome + " " + (i + 1);
  a.palavra = null;
  a.venda.preco = 60 + i;
  a.venda.referencias = [];
  a.custo.fornecedores.forEach(function (f, k) { f.custoEfetivo = f.valor = 2 + i * 0.3 + k; });
  a.margemContribuicaoPct = 70 - i;
  return a;
}
function lista(prefixo, n, nome, ini) {
  var out = [];
  for (var i = 0; i < n; i++) out.push(achado(prefixo, (ini || 0) + i, nome));
  return out;
}
function comVendedor(a, titulo, preco, vendedor) {
  a.nome = titulo;
  a.venda.preco = preco;
  a.venda.referencias = [{
    url: "https://produto.mercadolivre.com.br/MLB-" + a.id.replace(/^MLB/, "") + "-_JM",
    vendedor: vendedor, preco: preco
  }];
  return a;
}

/* 40 buscas antigas e vazias: a tela carrega as 40 mais recentes */
for (var k = 0; k < 40; k++) {
  Banco.salvarBusca({ pedido: "antiga-" + k, consulta: "termo antigo " + k, achados: [] });
  proximoMs();
}

var B = Object.assign(clone(demo), {
  pedido: "teste-B", consulta: "pulseira grumet", atualizadoEm: "26/08/2026",
  semCusto: 0, ocultadosSemMargem: 0, ocultadosPoucaVisita: 0, ocultadosVisaoReprovou: 0,
  ocultadosSemIdentidade: 0, achados: lista("MLB92", 13, "Pulseira grumet modelo")
});
Banco.salvarBusca(B);
proximoMs();

/* A busca do tamanho da de 27/08: 53 medidos, 40 viram card, 13 ficam fora —
   4 deles pelo portão de identidade, que é o corte que o Histórico perdia. */
var A = Object.assign(clone(demo), {
  pedido: "teste-A", consulta: "berloque separador", atualizadoEm: "27/08/2026",
  semCusto: 0, ocultadosSemMargem: 3, ocultadosPoucaVisita: 6, ocultadosVisaoReprovou: 0,
  ocultadosSemIdentidade: 4, destaquesNaoConferidos: 0,
  minContribuicaoPct: 25, minVisitasDia: 5,
  achados: lista("MLB91", 40, "Berloque separador modelo"),
  abaixoDaMargem: lista("MLB93", 3, "Berloque cortado por margem", 40),
  abaixoDaDemanda: lista("MLB94", 6, "Berloque cortado por demanda", 43),
  semIdentidade: lista("MLB95", 4, "Berloque sem identidade", 49),
  semFornecedor: [], visaoReprovou: []
});
/* o par: mesmo título (caixa e espaços diferentes), mesmo vendedor, dois preços */
comVendedor(A.achados[3], "Berloque Separador Stitch Baby Em Prata Eternal Joias", 50, "ETERNAL JOIAS");
comVendedor(A.achados[11], "  berloque separador stitch baby em  prata eternal joias", 47.5, "ETERNAL JOIAS");
/* o quase-igual: título diferente NÃO ganha marca */
comVendedor(A.achados[5], "Berloque Separador Stitch Baby Em Prata", 52, "ETERNAL JOIAS");
/* um kit: o anúncio diz 50 unidades, e os cinco fornecedores herdam isso
   (o kitSuspeito sai do título do ANÚNCIO, igual para todos) */
(function () {
  var k = A.achados[9];
  k.nome = "Kit 50 Discos De Corte Fino Mini Furadeira";
  while (k.custo.fornecedores.length < 5) k.custo.fornecedores.push(clone(k.custo.fornecedores[0]));
  k.custo.fornecedores.forEach(function (f) { f.kitSuspeito = 50; });
})();

var gravadaA = Banco.salvarBusca(A);
/* um produto tirado do histórico pela tela — o 7º da busca A */
Banco.excluir("produto", gravadaA.quando, A.achados[6].id);

/* 61 medições de palavra: a tela carrega 60 */
var palavras = [{ palavra: "berloque", vendedores: 10, gmvMes: 100000, veredito: "testar" }];
for (var w = 0; w < 60; w++) {
  palavras.push({ palavra: "palavra de teste " + w, vendedores: 10, gmvMes: 5000 - w, veredito: "observar" });
}
Banco.salvarPesquisa({ nicho: "teste", palavras: palavras });

var DATA_JS = "window.JOOM_DATA = " + JSON.stringify(A) + ";\n";

/* ---------------------------------------------------------- o servidor */

function pedirJson(porta, rota) {
  return new Promise(function (resolve) {
    http.get({ host: "127.0.0.1", port: porta, path: rota }, function (res) {
      var corpo = "";
      res.on("data", function (c) { corpo += c; });
      res.on("end", function () {
        try { resolve(JSON.parse(corpo)); } catch (e) { resolve(null); }
      });
    }).on("error", function () { resolve(null); });
  });
}

/* QUEM RESPONDE É O MEU SERVIDOR, e o pid é conferido pelo
   servidor-de-teste.js. Esta pergunta é a outra metade: ele lê a base DESTA
   execução? Uma variável de ambiente que não chegasse ao filho faria a trava
   medir a base de quem roda — e passar ou reprovar pelo motivo errado. */
async function leAMinhaBase(porta) {
  var h = await pedirJson(porta, "/api/historico");
  return !!(h && h.resumo && String(h.resumo.onde || "").indexOf(path.basename(tmp)) >= 0);
}

(async function () {
  var chromium, CHROME;
  try {
    chromium = require("playwright-core").chromium;
    CHROME = require("../nucleo/browser.js").exigirCaminho();
  } catch (e) {
    /* Sem navegador esta trava NÃO PODE rodar, e dizer "ok" seria a trava
       que só sabe dizer ok. `npm install` traz os dois. */
    console.log("  ERRO esta trava lê a tela num navegador, e não há um aqui: " +
      String(e.message).split("\n")[0]);
    erros++; casos++;
    return sair();
  }

  var servidor = null;
  var ctx = null;
  try {
    /* porta escolhida pelo sistema, e o pid de quem responde conferido */
    servidor = await ServidorDeTeste.subir({ env: {
      JOOM_BASE_DIR: BASE,
      JOOM_PEDIDOS_DIR: path.join(tmp, "pedidos"),
      JOOM_TAREFAS_DIR: path.join(tmp, "tarefas")
    } });
    var porta = servidor.porta;
    if (!(await leAMinhaBase(porta))) {
      console.log("  ERRO o servidor de teste não está lendo a base desta execução (porta " + porta + ")");
      erros++; casos++;
      return;
    }
    var ALVO = "http://127.0.0.1:" + porta;

    ctx = await chromium.launchPersistentContext(path.join(tmp, "perfil"), {
      executablePath: CHROME, headless: true, viewport: { width: 1300, height: 900 }
    });
    var pg = ctx.pages()[0] || await ctx.newPage();
    var errosDaPagina = [];
    pg.on("pageerror", function (e) { errosDaPagina.push(String(e.message)); });
    /* o data.js é o da busca de teste, não o de quem está rodando */
    await pg.route("**/data.js", function (rota) {
      return rota.fulfill({ status: 200, contentType: "application/javascript; charset=utf-8", body: DATA_JS });
    });
    /* As conferências em disco também são as de teste: a rota lê
       dados/resultados/ de quem roda, que num clone novo está vazio. */
    await pg.route("**/api/conferencia", function (rota) {
      return rota.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        conferencias: [
          { id: "MLB8000001", exigencias: ["Tipo", "Medida 3/4\"", "Aço forjado"], aprovados: 23, candidatos: 49 },
          { id: "MLB8000002", exigencias: ["Tipo", "Desenho"], aprovados: 0, candidatos: 77 }
        ]
      }) });
    });
    /* A CORRIDA, de propósito: o histórico chega depois das conferências. Na
       vida real é o que costuma acontecer — a base é lida e ordenada, as
       conferências são uma listagem de pasta. */
    var historicoAtrasado = false;
    await pg.route("**/api/historico", async function (rota) {
      if (!historicoAtrasado) {
        historicoAtrasado = true;
        await new Promise(function (r) { setTimeout(r, 1200); });
      }
      return rota.continue();
    });
    /* As três conexões ligadas: sem isso o portão de pré-voo esconde o
       formulário, e a máquina que roda a suíte não tem (nem deve ter) sessão. */
    await pg.route("**/api/conexoes", function (rota) {
      return rota.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        mercadoLivre: { ligado: true }, joomPulse: { ligado: true }, joomPro: { ligado: true }
      }) });
    });

    /* ESPERAR PELA CONDIÇÃO, NUNCA PELO RELÓGIO. Esta trava dormia 200 ms,
       800 ms, 1,5 s entre um passo e outro — e reprovou uma vez sob carga (seis
       suítes ao mesmo tempo nesta máquina), com a tela ainda sem pintar. Agora
       cada passo espera o que ele precisa; se não vier em 20 s, segue, e o caso
       seguinte reprova dizendo o que faltou. Passo cujo tratador é síncrono
       (digitar no campo, remover a foto) não espera nada: quando o fill ou o
       click voltam, a tela já mudou. */
    async function ate(condicao) {
      try { await pg.waitForFunction(condicao, null, { timeout: 20000, polling: 100 }); }
      catch (e) { /* o conferir de depois diz o que faltou */ }
    }

    await pg.goto(ALVO + "/#buscar", { waitUntil: "networkidle", timeout: 60000 });
    await ate(function () {
      var f = document.getElementById("search-form");
      return document.querySelectorAll("#cards > .card").length >= 40 && !!f && !f.hidden;
    });

    /* ═══ ABA BUSCAR — o par de cards com o mesmo título ═══ */
    console.log("\nBuscar: dois cards com o mesmo título se apontam um para o outro");
    var buscar = await pg.evaluate(function () {
      var cards = Array.prototype.slice.call(document.querySelectorAll("#cards > .card"));
      function dono(c) { var a = c.querySelector(".card__name a"); return a ? a.href : ""; }
      return {
        cards: cards.length,
        marcados: cards.filter(function (c) { return c.querySelector(".card__gemeo"); })
          .map(function (c) { return { href: dono(c), texto: c.querySelector(".card__gemeo").textContent }; }),
        meta: (document.getElementById("results-meta") || {}).textContent || ""
      };
    });
    conferir("a aba Buscar mostra os 40 cards da busca", buscar.cards, 40);
    conferir("só os dois do mesmo título ganham a marca", buscar.marcados.map(function (m) {
      return /MLB-?910003|MLB-?910011/.test(m.href);
    }), [true, true]);
    var marca50 = (buscar.marcados.filter(function (m) { return /910003/.test(m.href); })[0] || {}).texto || "";
    var marca47 = (buscar.marcados.filter(function (m) { return /910011/.test(m.href); })[0] || {}).texto || "";
    conferir("a marca de um aponta o preço do outro (R$ 47,50)", /47,50/.test(marca50), true);
    conferir("e a do outro aponta R$ 50,00", /50,00/.test(marca47), true);
    conferir("a marca diz que cada anúncio buscou fornecedor com a própria foto",
      /própria foto/.test(marca50), true);
    conferir("a marca diz 'mesmo título', nunca 'mesmo produto'",
      /mesmo título/.test(marca50) && !/mesmo produto/.test(marca50), true);
    conferir("o resumo da busca conta os cards de título repetido",
      /2 cards têm o mesmo título/.test(buscar.meta), true);

    /* ═══ O AVISO DE KIT, UM POR CARD ═══
       Num "Kit 50 mini" de 01/10/2026 a mesma frase saía em todas as 35
       linhas de fornecedor. O kit é do anúncio: um aviso, acima da lista. */
    console.log("\nBuscar: o aviso de kit sai uma vez por card, não uma por fornecedor");
    var kit = await pg.evaluate(function () {
      var c = Array.prototype.slice.call(document.querySelectorAll("#cards > .card")).filter(function (x) {
        var a = x.querySelector(".card__name a"); return a && /910009/.test(a.href);
      })[0];
      if (!c) return null;
      function avisos(el) {
        return Array.prototype.slice.call(el.querySelectorAll("*")).filter(function (e) {
          return e.children.length === 0 && /título do anúncio menciona/.test(e.textContent);
        });
      }
      var outro = Array.prototype.slice.call(document.querySelectorAll("#cards > .card")).filter(function (x) {
        var a = x.querySelector(".card__name a"); return a && /910010/.test(a.href);
      })[0];
      return {
        linhas: c.querySelectorAll(".supp__row").length,
        avisos: avisos(c).length,
        nasLinhas: Array.prototype.slice.call(c.querySelectorAll(".supp__row")).filter(function (r) {
          return /título do anúncio menciona/.test(r.textContent);
        }).length,
        texto: (avisos(c)[0] || {}).textContent || "",
        semKit: outro ? avisos(outro).length : null
      };
    });
    conferir("o card do kit está na tela, com 5 fornecedores", kit && kit.linhas, 5);
    conferir("o aviso de kit aparece uma vez só", kit && kit.avisos, 1);
    conferir("e nenhuma linha de fornecedor o repete", kit && kit.nasLinhas, 0);
    conferir("o título informa 50 peças por venda, sem contradizer o custo",
      !!kit && /50 peças/.test(kit.texto) && !/a conta assume 1/.test(kit.texto), true);
    conferir("card sem kit não ganha o aviso", kit && kit.semKit, 0);

    /* ═══ FORMULÁRIO — com palavra-chave, a foto não é usada, e a tela diz ═══
       Com termo, o pedido vai pela palavra (Pedido.modoDe) e só o modo-foto.js
       lê as fotos. Quem preenchia os dois campos achava que a foto definia o
       produto, e ela era descartada sem aviso. A busca não muda (decisão de
       01/10/2026); o que esta parte cobra é a tela dizer isso ANTES do envio. */
    console.log("\nFormulário: termo + foto avisa, antes do envio, que a foto não será usada");
    async function estadoDoAviso() {
      return pg.evaluate(function () {
        var p = document.getElementById("foto-ignorada");
        var go = document.getElementById("go");
        return {
          visivel: !!p && !p.hidden && p.getBoundingClientRect().height > 0,
          texto: p ? p.textContent : "",
          bloqueado: !!(go && go.disabled)
        };
      });
    }
    var formVisivel = await pg.evaluate(function () {
      var f = document.getElementById("search-form");
      return !!f && !f.hidden;
    });
    conferir("o formulário está na tela (conexões ligadas)", formVisivel, true);
    await pg.fill("#kw", "");
    await pg.setInputFiles("#file-input", {
      name: "minha-tesoura.png", mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
    });
    /* a foto passa por uma leitura assíncrona (ehImagemDeVerdade) antes de
       entrar na lista */
    await ate(function () { return document.querySelectorAll("#shots .shot").length === 1; });
    var soFoto = await estadoDoAviso();
    conferir("só a foto: nenhum aviso (é a busca pela foto)", soFoto.visivel, false);
    await pg.fill("#kw", "tesoura de poda");
    var termoEFoto = await estadoDoAviso();
    conferir("termo + foto: o aviso aparece", termoEFoto.visivel, true);
    conferir("e diz que a busca é por palavra-chave e não usa a foto",
      /a busca é por palavra-chave e não usa a foto/.test(termoEFoto.texto), true);
    conferir("e diz como buscar pela foto", /deixe a palavra-chave em branco/.test(termoEFoto.texto), true);
    conferir("e não bloqueia o envio", termoEFoto.bloqueado, false);
    /* a mesma frase que o registro do pedido grava — a tela e o arquivo não
       podem contar duas histórias sobre a mesma busca */
    var registro = Pedido.roteiroDe({ palavraChave: "tesoura de poda", fotos: [{ arquivo: "foto-1.png" }] });
    conferir("o registro do pedido diz a mesma coisa",
      /a busca é por palavra-chave e não usa a foto/.test(registro), true);
    await pg.fill("#kw", "");
    conferir("apagou o termo: o aviso sai", (await estadoDoAviso()).visivel, false);
    await pg.fill("#kw", "tesoura de poda");
    await pg.click("#clear-files");
    conferir("tirou a foto: o aviso sai", (await estadoDoAviso()).visivel, false);
    await pg.fill("#kw", "");

    /* ═══ HISTÓRICO — a faixa das conferências em disco ═══ */
    await pg.click('.nav__aba[data-aba="historico"]');
    /* a faixa só existe depois das conferências; o histórico chega atrasado de
       propósito (a corrida, acima), e o resumo dele é o sinal de que chegou */
    await ate(function () {
      return !!document.querySelector(".conf__feitas") &&
        !!(document.getElementById("hist-meta") || {}).textContent;
    });
    console.log("\nHistórico: a faixa das conferências diz o número e a frase juntos, e não afirma sem a base");
    var faixa = await pg.evaluate(function () {
      var f = document.querySelector(".conf__feitas");
      if (!f) return null;
      var num = f.querySelector("strong");
      var depois = num && num.nextSibling;
      /* GEOMETRIA, não estrutura: a pergunta é se o número e a frase estão na
         mesma linha DA TELA. Conferir que há um <span> passaria com um CSS
         que o separasse de outro jeito. */
      var mesmaLinha = null;
      if (num && depois && depois.nodeType === 3) {
        var r = document.createRange();
        r.selectNodeContents(depois);
        var linhas = r.getClientRects();
        mesmaLinha = linhas.length > 0 &&
          Math.abs(linhas[0].top - num.getBoundingClientRect().top) < 6;
      }
      return { mesmaLinha: mesmaLinha, texto: f.textContent };
    });
    conferir("a faixa das conferências aparece", !!faixa, true);
    conferir("o número e o começo da frase ficam na mesma linha", faixa && faixa.mesmaLinha, true);
    conferir("com 52 produtos na base, não diz que as conferências são de buscas fora do histórico",
      !!faixa && /não estão mais no histórico/.test(faixa.texto), false);

    /* ═══ HISTÓRICO › BUSCAS ═══ */
    await pg.click("#aba-buscas");
    await ate(function () { return document.querySelectorAll("#hist-buscas tbody tr").length > 0; });
    console.log("\nHistórico › Buscas: o que ficou de fora é o mesmo número da aba Buscar");
    var hb = await pg.evaluate(function () {
      var linha = Array.prototype.slice.call(document.querySelectorAll("#hist-buscas tbody tr"))
        .filter(function (tr) { return /berloque separador/.test(tr.innerText); })[0];
      var cel = linha ? linha.querySelectorAll("td") : [];
      var notas = Array.prototype.slice.call(document.querySelectorAll("#hist-buscas .hist__legenda"))
        .map(function (n) { return n.textContent; });
      return {
        linhas: document.querySelectorAll("#hist-buscas tbody tr").length,
        viraram: cel[3] ? cel[3].innerText.trim() : null,
        fora: cel[4] ? cel[4].innerText.trim() : null,
        notas: notas
      };
    });
    conferir("viraram card: 40", /^40\b/.test(hb.viraram || ""), true);
    conferir("ficaram de fora: 13, como na aba Buscar (4 + 3 + 6)", /^13\b/.test(hb.fora || ""), true);
    conferir("e o corte da identidade aparece pelo nome", /sem identidade/.test(hb.fora || ""), true);
    conferir("a tabela de buscas carrega 40", hb.linhas, 40);
    conferir("e diz que são 40 de 42", hb.notas.some(function (t) { return /40\D.*42/.test(t); }), true);

    /* ═══ HISTÓRICO › PRODUTOS (o conserto de 27/08, que não pode voltar) ═══ */
    await pg.click("#aba-produtos");
    await ate(function () { return document.querySelectorAll("#hist-produtos tbody tr").length > 0; });
    console.log("\nHistórico › Produtos: o corte em 30 continua dito");
    var hp = await pg.evaluate(function () {
      return {
        linhas: document.querySelectorAll("#hist-produtos tbody tr").length,
        notas: Array.prototype.slice.call(document.querySelectorAll("#hist-produtos .hist__legenda"))
          .map(function (n) { return n.textContent; })
      };
    });
    conferir("a tabela carrega 30", hp.linhas, 30);
    conferir("e diz que são 30 de 52", hp.notas.some(function (t) { return /30\D.*52/.test(t); }), true);

    /* ═══ ABRIR A BUSCA PELO NÚMERO ═══ */
    console.log("\nHistórico: abrir a busca pelo número diz por que são 39 e não 40");
    await pg.click("#aba-buscas");
    await pg.click('.hist__abrirbusca[data-consulta="berloque separador"]');
    /* abrir pede /api/base/busca e repinta em cards */
    await ate(function () {
      var av = document.getElementById("hist-filtroaviso");
      return document.querySelectorAll("#hist-produtos .card").length > 0 && !!av && !av.hidden;
    });
    var aberta = await pg.evaluate(function () {
      var av = document.getElementById("hist-filtroaviso");
      var cards = Array.prototype.slice.call(document.querySelectorAll("#hist-produtos .card"));
      return {
        aviso: av && !av.hidden ? av.textContent : "",
        cards: cards.length,
        marcados: cards.filter(function (c) { return c.querySelector(".card__gemeo"); }).length
      };
    });
    conferir("a busca aberta mostra 39 cards", aberta.cards, 39);
    conferir("o aviso diz 39", /\b39\b/.test(aberta.aviso), true);
    conferir("e diz que eram 40 e 1 foi excluído do histórico",
      /\b40\b/.test(aberta.aviso) && /exclu/.test(aberta.aviso), true);
    conferir("e usa a palavra da coluna (viraram card)", /viraram card/.test(aberta.aviso), true);
    conferir("o par de mesmo título também é marcado na busca aberta", aberta.marcados, 2);
    var limpa = await pg.$("#hist-limpafiltro");
    if (limpa) {
      await limpa.click();
      await ate(function () { return !document.querySelector("#hist-produtos .card"); });
    }

    /* ═══ PESQUISA ═══ */
    await pg.click('.nav__aba[data-aba="pesquisa"]');
    await ate(function () { return document.querySelectorAll("#hist-palavras tbody tr").length > 0; });
    console.log("\nPesquisa: a palavra conta os produtos da base inteira, não só os 30 carregados");
    var pq = await pg.evaluate(function () {
      var linha = Array.prototype.slice.call(document.querySelectorAll("#hist-palavras tbody tr"))
        .filter(function (tr) { return /^berloque\b/.test(tr.innerText.trim()); })[0];
      var cel = linha ? linha.querySelectorAll("td") : [];
      return {
        contagem: cel.length ? cel[cel.length - 1].innerText.trim() : null,
        linhas: document.querySelectorAll("#hist-palavras tbody tr").length,
        notas: Array.prototype.slice.call(document.querySelectorAll("#hist-palavras .hist__legenda"))
          .map(function (n) { return n.textContent; })
      };
    });
    conferir("berloque → 39 no histórico (os 39 vivos da busca, não os 17 do recorte)",
      /^39 no histórico/.test(pq.contagem || ""), true);
    conferir("a tabela de palavras carrega 60", pq.linhas, 60);
    conferir("e diz que são 60 de 61 medições", pq.notas.some(function (t) { return /60\D.*61/.test(t); }), true);

    /* ═══ HISTÓRICO FILTRADO PELA PALAVRA ═══ */
    console.log("\nHistórico filtrado: diz quantos da palavra ficaram fora do recorte");
    await pg.click('#hist-palavras tbody tr:first-child td:last-child .hist__vinculo');
    await ate(function () {
      var av = document.getElementById("hist-filtroaviso");
      return !!av && !av.hidden && document.querySelectorAll("#hist-produtos tbody tr").length > 0;
    });
    var hf = await pg.evaluate(function () {
      return {
        linhas: document.querySelectorAll("#hist-produtos tbody tr").length,
        notas: Array.prototype.slice.call(document.querySelectorAll("#hist-produtos .hist__legenda"))
          .map(function (n) { return n.textContent; })
      };
    });
    conferir("a nota do recorte não diz '30' quando a tabela mostra outra coisa",
      hf.notas.some(function (t) { return /Mostrando os 30 de melhor/.test(t); }), false);
    conferir("ela diz quantos da palavra aparecem e de quantos (" + hf.linhas + " de 39)",
      hf.notas.some(function (t) { return new RegExp("\\b" + hf.linhas + "\\b.*\\b39\\b").test(t); }), true);

    console.log("\ncusto desconhecido e recusados: a margem renderizada usa a venda inteira");
    var cfgVisual={impostoPct:7,comissaoMlPct:12,pesoPadraoKg:1,freteGratisAPartirDeRs:79,margemLucroMinimaPct:25};
    await pg.route("**/api/custos",function(rota){return rota.fulfill({status:200,contentType:"application/json",body:JSON.stringify(cfgVisual)});});
    await pg.route("**/api/pesos",function(rota){return rota.fulfill({status:200,contentType:"application/json",body:JSON.stringify({MLB8000099:1})});});
    var dadosDoCusto=Object.assign({},A,{achados:[{id:"MLB8000099",nome:"Produto com custo desconhecido",venda:{preco:200,comissaoPct:12,referencias:[]},custo:{exigencias:["Tipo"],fornecedores:[{valor:2,custoEfetivo:0,multiplicador:1,visaoMatch:true}],descartados:[
      {valor:1,custoEfetivo:2,multiplicador:2,quantidade:{aConfirmar:null},conferencia:{falhou:["Tipo"]}},
      {valor:2,custoEfetivo:0,multiplicador:1,quantidade:{aConfirmar:"quantidade não lida"},conferencia:{falhou:["Tipo"]}}
    ]}}]});
    DATA_JS="window.JOOM_DATA="+JSON.stringify(dadosDoCusto)+";";
    await pg.reload();await pg.click('button[data-aba="buscar"]');
    await ate(function(){var c=document.querySelector(".card .analise__chips");return !!c&&c.textContent.indexOf("Custo a confirmar")!==-1;});
    await pg.locator(".card .supp__mais").first().click();
    var precosVisiveis=await pg.evaluate(function(){
      var card=document.querySelector(".card"),recusados=card.querySelectorAll(".supp__row--fora");
      var esperado=window.CalculoML.avaliar(200,2,{impostoPct:7,comissaoMlPct:12,pesoPadraoKg:1}).margemContribuicaoPct;
      return {chip:card.querySelector(".analise__chips .chip").textContent,margem:card.dataset.margem,
        precoRecusado:recusados[0].querySelector(".supp__price").textContent,margemRecusado:recusados[0].querySelector(".supp__margem").textContent,
        esperado:esperado.toLocaleString("pt-BR",{maximumFractionDigits:1})+"%",invalido:recusados[1].querySelector(".supp__margem").textContent,
        aviso:recusados[1].textContent.indexOf("quantidade a confirmar")!==-1};
    });
    conferir("chip sem custo mostra travessão, sem percentual inventado",/—/.test(precosVisiveis.chip)&&!/%/.test(precosVisiveis.chip),true);
    conferir("margem desconhecida não entra no filtro numérico",precosVisiveis.margem,"");
    conferir("recusado mostra custo da venda, não preço avulso",precosVisiveis.precoRecusado.replace(/\s/g,""),"R$2,00");
    conferir("margem renderizada do recusado usa custo efetivo",precosVisiveis.margemRecusado,precosVisiveis.esperado);
    conferir("recusado com custo inválido não mostra percentual",precosVisiveis.invalido,"—");
    conferir("recusado preserva aviso de quantidade incerta",precosVisiveis.aviso,true);
    dadosDoCusto.achados[0].custo.fornecedores[0]={valor:2,custoEfetivo:2,multiplicador:1,visaoMatch:true,quantidade:{aConfirmar:"quantidade não lida",alternativa:{custo:0,rotulo:"extremo inválido"}}};
    DATA_JS="window.JOOM_DATA="+JSON.stringify(dadosDoCusto)+";";
    await pg.reload();await pg.click('button[data-aba="buscar"]');
    await ate(function(){var c=document.querySelector(".card .analise__chips");return !!c&&c.textContent.indexOf("quantas peças")!==-1;});
    conferir("alternativa com custo inválido também não inventa percentual",await pg.locator(".card .analise__chips .chip").count(),1);
    await pg.waitForFunction(function(pct){var c=document.querySelector(".card .analise__chips .chip");return !!c&&c.textContent.indexOf(pct)!==-1;},precosVisiveis.esperado,{timeout:20000});
    conferir("custo válido continua mostrando a margem calculada",(await pg.locator(".card .analise__chips .chip").first().innerText()).indexOf(precosVisiveis.esperado)!==-1,true);
    await pg.route("**/api/historico",function(rota){return rota.fulfill({status:200,contentType:"application/json",body:JSON.stringify({
      resumo:{buscas:1,produtosDistintos:1,palavrasDistintas:0},
      buscas:[{quando:"2026-10-17T01:00:00Z",pedido:"historico-zero",publicados:1}],palavras:[],
      melhores:[{id:"MLB8000100",nome:"Histórico com custo inválido",quando:"2026-10-17T01:00:00Z",precoVenda:200,custoEfetivo:0,margemContribuicaoPct:66.6,fornecedores:1}]
    })});});
    await pg.reload();await pg.click('button[data-aba="historico"]');await pg.click("#aba-produtos");
    await ate(function(){var t=document.getElementById("hist-produtos");return !!t&&t.textContent.indexOf("custo a confirmar")!==-1;});
    var linhaInvalida=await pg.locator("#hist-produtos tbody tr").first().innerText();
    conferir("tabela histórica também omite percentual sem custo",/%/.test(linhaInvalida),false);
    conferir("tabela histórica não apresenta zero como custo medido",/R\$\s*0[,.]00/.test(linhaInvalida),false);
    conferir("nenhum erro de JavaScript na página", errosDaPagina, []);
    /* se o filho morreu no meio e outro processo pegou a porta, o que foi
       medido depois disso não vale */
    conferir("quem respondeu até o fim foi o servidor desta trava", await servidor.aindaEhOMeu(), true);
  } catch (e) {
    console.log("  ERRO a trava estourou: " + String(e && e.message).split("\n")[0]);
    erros++; casos++;
  } finally {
    if (ctx) { try { await ctx.close(); } catch (e) {} }
    if (servidor) servidor.encerrar();
    /* o Windows segura a pasta do perfil por um instante depois do close */
    await new Promise(function (r) { setTimeout(r, 300); });
    sair();
  }
})();
