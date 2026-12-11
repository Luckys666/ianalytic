"use strict";

/* A PÁGINA NÃO PODE SER MAIS LARGA QUE A TELA (12/11/2026).

   Em 11/11/2026, numa busca real, "um bloco saiu da tela": a lista de
   anúncios de referência carregava uma frase de 110 caracteres sem quebra, e a
   página ficou com 1.522 px numa tela de 1.366 e com 1.001 px numa de 390. No
   mesmo dia a tabela do Histórico media 608 px no celular. Nada disso dava
   erro: o DOM estava inteiro, só não cabia. E medir o DOM já passou duas vezes
   com a tela quebrada neste projeto — por isso esta trava abre a página de
   verdade, num Chromium efêmero, e mede a largura que o navegador desenhou.

   O que ela confere, nas seis abas, em 390 e em 1366 px:
     · a página não rola de lado (scrollWidth ≤ clientWidth);
     · nenhum card passa da borda da tela;
   e, porque o redesenho de 12/11 mudou o que fica aberto e fechado:
     · a lista dos fornecedores que não servem começa fechada;
     · a conta começa dobrada em "Ver a conta", com a origem à vista;
     · o topo recolhe com as duas contas ligadas e fica aberto sem elas;
     · a cena dos escritórios recolhe quando a busca termina.

   A fixture é o data.demo.js (dado inventado) com o pior caso de texto
   acrescentado: nome de produto, nome de variante e motivo de recusa longos e
   SEM ESPAÇO, que é o que estoura caixa. Nenhuma busca, login ou escrita.

   PROVA DE QUE A TRAVA REPROVA:
     node scripts/testar-layout.js --mutacao
   recoloca por CSS os três defeitos (texto que não quebra no card, tabela do
   Histórico que não vira bloco, lista dos recusados aberta) e só passa se a
   medição ACUSAR os três. */

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { chromium } = require("playwright-core");
const Browser = require("../nucleo/browser.js");
const Servidor = require("./servidor-de-teste.js");

const RAIZ = path.resolve(__dirname, "..");
const Config = require("../nucleo/config.js").naRaiz(RAIZ);
const MUTACAO = process.argv.indexOf("--mutacao") >= 0;
const iCapturas = process.argv.indexOf("--capturas");
/* sem pasta informada, as capturas vão para dados/ (ignorado pelo git) — nunca
   para a raiz do repositório */
const CAPTURAS = iCapturas >= 0
  ? path.resolve(process.argv[iCapturas + 1] && !/^--/.test(process.argv[iCapturas + 1]) ? process.argv[iCapturas + 1] : path.join(RAIZ, "dados", "capturas-layout"))
  : null;
if (CAPTURAS) fs.mkdirSync(CAPTURAS, { recursive: true });

const ABAS = ["buscar", "pesquisa", "historico", "conexoes", "memoria", "regras"];
const LARGURAS = [390, 1366];
const LONGO = "Conjunto-de-ponteiras-intercambiaveis-com-estojo-rigido-e-cabo-reforcado-modelo-profissional-XJ9000-edicao-2026";

/* o que os consertos de 11 e 12/11 desfazem — recolocado, tem de reprovar */
const CSS_DA_MUTACAO =
  ".find__name,.card__name,.supp__falta{white-space:nowrap !important;overflow-wrap:normal !important}" +
  ".hist__tabela td{white-space:nowrap !important;overflow-wrap:normal !important}" +
  ".supp__list[hidden]{display:grid !important}";

const caixa = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(RAIZ, "data.demo.js"), "utf8"), caixa);

/* O pior caso, em cima do dado inventado da demonstração. */
function dadosDeEstresse() {
  const d = JSON.parse(JSON.stringify(caixa.window.JOOM_DATA));
  const a = d.achados[0];
  a.nome = "Alicate " + LONGO;
  const f = a.custo.fornecedores[0];
  f.variante = LONGO + "-" + LONGO;
  f.varianteDe = 4;
  f.moqUn = 25433;
  f.moqValor = 1822529;
  a.custo.descartados = [1, 2, 3].map(function (n) {
    return {
      valor: n * 1.37, custoEfetivo: n * 1.37, multiplicador: 1, imagem: f.imagem, url: f.url,
      variante: LONGO, moqUn: 1668, visaoMatch: false,
      conferencia: { falhou: a.custo.exigencias.slice(0, 1), duvida: [], nota: LONGO, de: a.custo.exigencias.length }
    };
  });
  a.venda.referencias = [1, 2, 3].map(function (n) {
    return { url: null, imagem: a.imagem, preco: 100 * n + 0.71, vendasMes: n === 1 ? 14 : 0, nota: 4.1, avaliacoes: 15, vendedor: LONGO };
  });
  return d;
}

function historicoDeEstresse(d) {
  const a = d.achados[0], f = a.custo.fornecedores[0];
  const quando = "2026-11-12T02:02:26.927Z";
  return {
    resumo: { buscas: 1, produtosDistintos: 1, observacoes: 1, pesquisas: 0, palavrasDistintas: 0, medicoesDePalavra: 0, primeira: quando, ultima: quando },
    buscas: [{ quando: quando, pedido: "20261112-000000", consulta: LONGO, modo: "palavra", lote: null, conferencia: null, publicados: 1,
      falhasFornecedor: [], ocultados: { semCusto: 0, semMargem: 0, poucaVisita: 0, visaoReprovou: 0, semIdentidade: 0, semMedida: 0 },
      filtros: { minContribuicaoPct: 25, minVisitasDia: 5 } }],
    palavras: [],
    melhores: [{ quando: quando, pedido: "20261112-000000", consulta: LONGO, id: a.id, productId: null, palavra: LONGO, nome: a.nome,
      categoria: a.categoria, precoVenda: a.venda.preco, visitas30d: null, avaliacoesTotal: 15, avaliacoesMedia: 4.1,
      custoEfetivo: f.valor, variante: f.variante, moqUn: f.moqUn, fornecedores: 28, coletaFornecedor: null,
      margemContribuicaoPct: 38.25, comissaoPct: null, comissaoOrigem: "padrao", imagem: a.imagem,
      destaque: { valor: f.valor, custoEfetivo: f.valor, multiplicador: 1, imagem: f.imagem, url: f.url, variante: f.variante, varianteDe: 4,
        moqUn: f.moqUn, naoConferido: false, visaoMatch: true },
      exigencias: a.custo.exigencias, recusadosQtd: 3 }],
    _teto: { buscas: 40, palavras: 60, melhores: 30 }, _total: { buscas: 1, palavras: 0, melhores: 1 }, _porPalavra: {}
  };
}

const resultados = [];
function conferir(nome, passa, detalhe) {
  resultados.push({ nome: nome, passou: !!passa });
  console.log((passa ? "OK " : "FALHOU ") + nome + (passa || !detalhe ? "" : " — " + detalhe));
}

async function main() {
  const executavel = Browser.exigirCaminho();
  console.log("Navegador efêmero: " + executavel + (MUTACAO ? "  [MUTAÇÃO: os defeitos foram recolocados]" : ""));
  const servidor = await Servidor.subir({ portaFixa: 0, raiz: RAIZ });
  const origem = "http://127.0.0.1:" + servidor.porta;
  const dados = dadosDeEstresse();
  const historico = historicoDeEstresse(dados);
  const custos = JSON.parse(fs.readFileSync(Config.par("custos").ARQ_PADRAO, "utf8"));
  const regras = JSON.parse(fs.readFileSync(Config.par("regras").ARQ_PADRAO, "utf8"));
  let browser;
  const transbordos = [];

  async function abrir(largura, opcoes) {
    opcoes = opcoes || {};
    const context = await browser.newContext({ viewport: { width: largura, height: 900 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const erros = [];
    page.on("pageerror", function (err) { erros.push(err.message); });
    await page.route("**/*", async function (route) {
      const req = route.request(), url = new URL(req.url());
      /* fontes da web ficam de fora: a medida não pode depender de rede, e a
         fonte do sistema é mais larga — o pior caso para caber */
      if (url.origin !== origem) return route.fulfill({ status: 200, contentType: "text/css", body: "" });
      if (url.pathname === "/office3d.js") return route.fulfill({ contentType: "text/javascript", body: "" });
      /* o Salvar das Regras responde em memória, sem tocar arquivo nenhum */
      if (req.method() === "POST" && url.pathname === "/api/regras" && opcoes.regras) {
        /* o corpo enviado fica guardado: salvar não pode gravar no arquivo o
           que a variável decidiu (LUC-461) */
        try { opcoes.postado = req.postDataJSON(); } catch (e) { opcoes.postado = null; }
        return route.fulfill({ contentType: "application/json", body: JSON.stringify(Object.assign({}, regras, opcoes.regras, opcoes.respostaPost || {})) });
      }
      if (req.method() !== "GET") return route.fulfill({ status: 400, contentType: "application/json", body: "{\"erro\":\"escrita bloqueada pela trava\"}" });
      if (url.pathname === "/data.js") return route.fulfill({ contentType: "text/javascript", body: "window.JOOM_DATA=" + JSON.stringify(dados) + ";" });
      if (!url.pathname.startsWith("/api/")) return route.continue();
      let corpo = {};
      if (url.pathname === "/api/historico") corpo = historico;
      /* a leitura das conexões pode falhar DEPOIS de ter dado certo */
      if (url.pathname === "/api/conexoes" && opcoes.falha && opcoes.falha.agora) {
        return route.fulfill({ status: 500, contentType: "application/json", body: "{\"erro\":\"falha de leitura inventada\"}" });
      }
      /* a sessão cai com a pessoa parada em Buscar (LUC-412) */
      if (url.pathname === "/api/conexoes" && opcoes.queda && opcoes.queda.agora) corpo =
        { joomPulse: { ligado: false, detalhe: "o servidor recusou", foto: { ligado: false } }, joomPro: { ligado: false, detalhe: "o servidor recusou" } };
      else if (url.pathname === "/api/conexoes" && opcoes.semFoto) corpo =
        { joomPulse: { ligado: true, detalhe: "o servidor aceitou", foto: { ligado: false, detalhe: "busca por foto fora" } }, joomPro: { ligado: true, detalhe: "o servidor aceitou" } };
      else if (url.pathname === "/api/conexoes") corpo = opcoes.desconectado
        ? { joomPulse: { ligado: false, detalhe: "sem entrada salva", foto: { ligado: false } }, joomPro: { ligado: false, detalhe: "sem entrada salva" } }
        : { joomPulse: { ligado: true, detalhe: "o servidor aceitou", foto: { ligado: true } }, joomPro: { ligado: true, detalhe: "o servidor aceitou" } };
      if (url.pathname === "/api/custos") corpo = custos;
      if (url.pathname === "/api/regras") corpo = Object.assign({}, regras, opcoes.regras || {});
      if (url.pathname === "/api/progresso") corpo = opcoes.progresso || { vazio: true };
      if (url.pathname === "/api/tarefa" && opcoes.tarefa) corpo = { catalogo: [], estado: opcoes.tarefa.estado };
      if (url.pathname === "/api/conexoes" && opcoes.tarefa) corpo = opcoes.tarefa.reconectou
        ? { joomPulse: { ligado: true, detalhe: "o servidor aceitou", foto: { ligado: true } }, joomPro: { ligado: true, detalhe: "o servidor aceitou" } }
        : { joomPulse: { ligado: true, detalhe: "o servidor aceitou", foto: { ligado: true } }, joomPro: { ligado: false, detalhe: "sem entrada salva", tarefa: "conectar-joompro" } };
      if (url.pathname === "/api/conferencia") corpo = { conferencias: [] };
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(corpo) });
    });
    await page.goto(origem + "/", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(function () { return document.querySelectorAll("#cards .card").length > 0; });
    await page.waitForFunction(function () { return !!document.querySelector("#topo-estado") && !document.querySelector("#topo-estado").hidden; });
    if (MUTACAO) await page.addStyleTag({ content: CSS_DA_MUTACAO });
    await page.evaluate(function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); });
    return { page: page, context: context, erros: erros };
  }

  async function medir(page) {
    return page.evaluate(function () {
      const doc = document.documentElement;
      let pior = null;
      Array.prototype.forEach.call(document.querySelectorAll("main .card, main section:not([hidden]) > *"), function (el) {
        if (!el.offsetParent) return;
        const r = el.getBoundingClientRect();
        if (r.right > doc.clientWidth + 1 && (!pior || r.right > pior.direita)) {
          pior = { direita: Math.round(r.right), quem: el.className || el.tagName };
        }
      });
      return { pagina: doc.scrollWidth, tela: doc.clientWidth, pior: pior };
    });
  }

  try {
    browser = await chromium.launch({ executablePath: executavel, headless: true });

    for (const largura of LARGURAS) {
      const t = await abrir(largura);
      for (const aba of ABAS) {
        await t.page.locator('.nav [data-aba="' + aba + '"]').click();
        if (aba === "historico") await t.page.locator("#hist-produtos .hist__tabela").waitFor({ state: "visible" });
        await t.page.evaluate(function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); });
        const m = await medir(t.page);
        const cabe = m.pagina <= m.tela && !m.pior;
        if (!cabe) transbordos.push(aba + "@" + largura);
        if (!MUTACAO) {
          conferir("aba " + aba + " cabe em " + largura + " px", cabe,
            "a página mede " + m.pagina + " px numa tela de " + m.tela + (m.pior ? "; quem passa: " + m.pior.quem + " até " + m.pior.direita + " px" : ""));
        }
        if (CAPTURAS && !MUTACAO) await t.page.screenshot({ path: path.join(CAPTURAS, aba + "-" + largura + ".png"), fullPage: true, animations: "disabled" });
      }

      /* o que começa fechado e o que fica à vista */
      await t.page.locator('.nav [data-aba="buscar"]').click();
      const estado = await t.page.evaluate(function () {
        const card = document.querySelector("#cards .card");
        const fora = card.querySelector(".supp__list--fora");
        const dobra = card.querySelector(".analise__dobra");
        const origem = card.querySelector(".analise__origem");
        const sobre = document.getElementById("sobre");
        return {
          temFora: !!fora, foraVisivel: !!fora && getComputedStyle(fora).display !== "none",
          dobraAberta: !!dobra && dobra.open, origem: origem ? origem.textContent : "",
          pesoVisivel: !!(card.querySelector(".analise__pesosel") || {}).offsetParent,
          margemNaFaixa: !!card.querySelector(".bridge .chip--margem"),
          sobreAberto: !!sobre && sobre.open, compacto: document.body.classList.contains("is-conectado"),
          etiquetaVazia: !!card.querySelector(".tag--undefined"),
          /* todo card em que ninguém conferiu a foto: a legenda sob o número
             ("não conferido", "só o tipo…") não pode ter a tinta do rótulo */
          avisosApagados: Array.prototype.filter.call(document.querySelectorAll("#cards .chip--margem.chip--naoconferido, #cards .chip--margem.chip--sotipo"), function (c) {
            return getComputedStyle(c, "::after").color === getComputedStyle(c).color;
          }).length,
          avisosVistos: document.querySelectorAll("#cards .chip--margem.chip--naoconferido, #cards .chip--margem.chip--sotipo").length
        };
      });
      if (MUTACAO) {
        if (largura === LARGURAS[0]) conferir("mutação: a lista dos recusados aberta é acusada", estado.temFora && estado.foraVisivel);
      } else {
        conferir(largura + " px: a lista dos que não servem começa fechada", estado.temFora && !estado.foraVisivel);
        conferir(largura + " px: a conta começa dobrada, com a origem da comissão e do peso à vista",
          !estado.dobraAberta && /comissão/.test(estado.origem) && /pacote/.test(estado.origem) &&
            /* a origem é o rótulo do núcleo, não um resumo: tem de dizer QUAL das três */
            /(padrão da Memória de custos|tabela do ML|medida neste anúncio)/.test(estado.origem), JSON.stringify(estado));
        conferir(largura + " px: o seletor de peso fica fora da dobra", estado.pesoVisivel);
        conferir(largura + " px: a margem está na faixa de cima do card", estado.margemNaFaixa);
        conferir(largura + " px: com as duas contas ligadas o topo recolhe", estado.compacto && !estado.sobreAberto);
        conferir(largura + " px: card sem selo de confiança não desenha etiqueta vazia", !estado.etiquetaVazia);
        conferir(largura + " px: \"não conferido\" e \"só o tipo\" sob a margem têm cor de aviso, não a tinta do rótulo",
          estado.avisosVistos > 0 && estado.avisosApagados === 0, estado.avisosApagados + " de " + estado.avisosVistos + " com a cor do rótulo");
        conferir(largura + " px: a página abriu sem erro de script", t.erros.length === 0, t.erros.join(" | "));
      }
      await t.context.close();
    }

    if (!MUTACAO) {
      /* sem as contas: a apresentação e o botão de criar conta ficam abertos */
      const s = await abrir(1366, { desconectado: true });
      const semConta = await s.page.evaluate(function () {
        return { aberto: document.getElementById("sobre").open, compacto: document.body.classList.contains("is-conectado"),
          cta: !!(document.querySelector(".assine__cta") || {}).offsetParent };
      });
      conferir("sem as contas ligadas o topo fica aberto, com o botão de criar conta à vista",
        semConta.aberto && !semConta.compacto && semConta.cta, JSON.stringify(semConta));
      await s.context.close();

      /* verde é afirmação: a Joom Pulse sem a busca por foto não é "conectada" */
      const sf = await abrir(1366, { semFoto: true });
      const parcial = await sf.page.evaluate(function () {
        return { texto: document.getElementById("topo-estado").textContent, compacto: document.body.classList.contains("is-conectado"),
          verdes: document.querySelectorAll("#topo-estado .topo__conexao--on").length };
      });
      conferir("Joom Pulse sem a busca por foto: o topo não diz só \"conectada\" nem recolhe",
        /sem a busca por foto/.test(parcial.texto) && !parcial.compacto && parcial.verdes === 1, JSON.stringify(parcial));
      await sf.context.close();

      /* a leitura falha depois de ter dado certo: o verde não pode ficar */
      const falha = { agora: false };
      const fl = await abrir(1366, { falha: falha });
      const antesDaFalha = await fl.page.evaluate(function () { return document.querySelectorAll("#topo-estado .topo__conexao--on").length; });
      falha.agora = true;
      /* abrir a aba Conexões mede de novo — é o caminho de quem usa */
      await fl.page.locator('.nav [data-aba="conexoes"]').click();
      let depoisDaFalha = null;
      try {
        await fl.page.waitForFunction(function () { return document.querySelectorAll("#topo-estado .topo__conexao--on").length === 0; }, null, { timeout: 45000 });
        depoisDaFalha = await fl.page.evaluate(function () {
          return { texto: document.getElementById("topo-estado").textContent, compacto: document.body.classList.contains("is-conectado"), aberto: document.getElementById("sobre").open };
        });
      } catch (e) { /* o verde ficou: a conferência abaixo reprova */ }
      conferir("leitura das conexões falha depois de ligada: o topo sai do verde e reabre",
        antesDaFalha === 2 && !!depoisDaFalha && /não verificada/.test(depoisDaFalha.texto) && !depoisDaFalha.compacto && depoisDaFalha.aberto,
        "antes=" + antesDaFalha + " depois=" + JSON.stringify(depoisDaFalha));
      await fl.context.close();

      /* LUC-412: a sessão cai com a pessoa em Buscar. Antes, o topo só media
         de novo ao abrir a aba Conexões, e o verde ficava sem ninguém medir. */
      const queda = { agora: false };
      const qb = await abrir(1366, { queda: queda });
      const verdesAntes = await qb.page.evaluate(function () { return document.querySelectorAll("#topo-estado .topo__conexao--on").length; });
      queda.agora = true;
      let depoisDaQueda = null;
      try {
        await qb.page.waitForFunction(function () { return document.querySelectorAll("#topo-estado .topo__conexao--on").length === 0; }, null, { timeout: 25000 });
        depoisDaQueda = await qb.page.evaluate(function () {
          return { texto: document.getElementById("topo-estado").textContent, aba: document.querySelector(".nav__aba.is-ativa").getAttribute("data-aba") };
        });
      } catch (e) { /* o verde ficou: a conferência abaixo reprova */ }
      conferir("sessão cai com a pessoa em Buscar: o topo deixa de dizer conectada sem abrir Conexões",
        verdesAntes === 2 && !!depoisDaQueda && /desconectada/.test(depoisDaQueda.texto) && depoisDaQueda.aba === "buscar",
        "antes=" + verdesAntes + " depois=" + JSON.stringify(depoisDaQueda));
      await qb.context.close();

      /* revisão r2 do #166: em Buscar, o ritmo de 15 s não redesenha o portão
         de conexão quando nada mudou — redesenhar reabilitava o "Conectar
         agora" no meio de um login e apagava o motivo de um login que falhou */
      const pt = await abrir(1366, { desconectado: true });
      await pt.page.waitForFunction(function () { const c = document.getElementById("prevoo"); return c && !c.hidden && c.firstElementChild; });
      await pt.page.evaluate(function () { document.getElementById("prevoo").firstElementChild.__marca = "mesmo"; });
      const pedidosConexoes = [];
      pt.page.on("request", function (r) { if (new URL(r.url()).pathname === "/api/conexoes") pedidosConexoes.push(Date.now()); });
      await pt.page.waitForTimeout(17000);
      const mesmoPortao = await pt.page.evaluate(function () { const c = document.getElementById("prevoo").firstElementChild; return !!c && c.__marca === "mesmo"; });
      await pt.context.close();
      conferir("em Buscar, a volta de 15 s sem mudança não redesenha o portão de conexão",
        pedidosConexoes.length >= 1 && mesmoPortao, "pedidos=" + pedidosConexoes.length + " mesmo=" + mesmoPortao);

      /* revisão r5 do #166: a mudança que chega com uma tarefa em curso não
         pode ser "consumida" — terminada a tarefa, a volta seguinte redesenha
         o portão. Login da JoomPro rodando, a conta volta pelo terminal, o
         login termina em erro: o portão tem de sair. */
      const tf = { estado: { id: "conectar-joompro", situacao: "rodando", desde: new Date().toISOString(), mensagem: "" }, reconectou: false };
      const lg = await abrir(1366, { tarefa: tf });
      let portaoAntes = false, portaoDepois = null, topoVerde = false;
      try {
        await lg.page.waitForFunction(function () { const c = document.getElementById("prevoo"); return c && !c.hidden; }, null, { timeout: 10000 });
        portaoAntes = true;
        tf.reconectou = true;
        await lg.page.waitForFunction(function () { return document.querySelectorAll("#topo-estado .topo__conexao--on").length === 2; }, null, { timeout: 20000 });
        topoVerde = true;
        tf.estado = { id: "conectar-joompro", situacao: "erro", desde: tf.estado.desde, mensagem: "login interrompido (fixture)" };
        await lg.page.waitForFunction(function () { return document.getElementById("prevoo").hidden; }, null, { timeout: 25000 });
        portaoDepois = "saiu";
      } catch (e) { portaoDepois = portaoDepois || "ficou"; }
      await lg.context.close();
      conferir("mudança chegada durante um login não é perdida: terminado o login, o portão de Buscar acompanha o topo",
        portaoAntes && topoVerde && portaoDepois === "saiu", "antes=" + portaoAntes + " topoVerde=" + topoVerde + " depois=" + portaoDepois);

      /* LUC-412: JOOM_VISAO=1 com a regra desligada no arquivo — a esteira
         confere, então o aviso de custo ao lado de "Procurar produto" fica */
      const avisoCusto = async function (extra) {
        const r = await abrir(1366, { regras: extra });
        await r.page.waitForFunction(function () { return !document.getElementById("regras-salvar").disabled; });
        const visivel = await r.page.locator("#form-custo").isVisible();
        const textos = await r.page.evaluate(function () {
          return { custo: document.getElementById("form-custo").textContent, regras: document.getElementById("regras-msg").textContent };
        });
        await r.context.close();
        return extra && extra._visaoEfetiva === true ? { visivel: visivel, textos: textos } : visivel;
      };
      const env = await avisoCusto({ refinoVisao: false, _visaoEfetiva: true, _visaoVariavel: "JOOM_VISAO" });
      const comEnv = env.visivel;
      const avisoDaVariavel = function (t) {
        return !/Dá para desligar na aba/.test(t.custo) && /JOOM_VISAO/.test(t.custo) && /abra o painel sem essa variável/.test(t.custo) &&
          /conferência por foto está ligada pela variável JOOM_VISAO/.test(t.regras);
      };
      conferir("conferência ligada por variável: o aviso não manda desligar na aba Regras e a aba Regras avisa",
        avisoDaVariavel(env.textos), JSON.stringify(env.textos));
      conferir("regra desligada no arquivo: tirar a variável basta, e o aviso não manda desmarcar o que já está desmarcado",
        !/desmarque/.test(env.textos.custo), env.textos.custo);
      const envLigada = await avisoCusto({ refinoVisao: true, _visaoEfetiva: true, _visaoVariavel: "JOOM_VISAO" });
      /* sem a variável vale o arquivo: com a regra ligada lá (o padrão do
         pacote), desligar exige as duas coisas */
      conferir("JOOM_VISAO=1 com a regra também ligada: para desligar, tirar a variável E desmarcar na aba Regras",
        envLigada.visivel && avisoDaVariavel(envLigada.textos) && /desmarque Conferência por foto na aba Regras da busca/.test(envLigada.textos.custo),
        JSON.stringify(envLigada.textos));
      /* salvar a aba Regras com a variável mandando: o aviso fica junto do "Salvo" */
      const sv = await abrir(1366, { regras: { refinoVisao: false, _visaoEfetiva: true, _visaoVariavel: "JOOM_VISAO" } });
      await sv.page.waitForFunction(function () { return !document.getElementById("regras-salvar").disabled; });
      await sv.page.locator('.nav [data-aba="regras"]').click();
      await sv.page.locator("#regras-salvar").click();
      await sv.page.waitForTimeout(1500);
      const msgSalvo = await sv.page.locator("#regras-msg").textContent();
      await sv.context.close();
      conferir("salvar a aba Regras com a variável mandando mantém o aviso da variável e confirma o que valeu",
        /ligada pela variável JOOM_VISAO/.test(msgSalvo) && /Salvo/.test(msgSalvo), msgSalvo);
      /* LUC-461: com a variável mandando, a caixinha da aba Regras mostra o
         que a busca vai fazer (travada e explicada), o texto do topo não manda
         desligar por ali, salvar não grava no arquivo o valor da variável, e a
         recusa de um número convive com o aviso da variável */
      const lerAbaRegras = async function (extra, salvar) {
        const op = { regras: extra, respostaPost: salvar && salvar.resposta };
        const r = await abrir(1366, op);
        await r.page.waitForFunction(function () { return !document.getElementById("regras-salvar").disabled; });
        let msg = null;
        if (salvar) {
          await r.page.locator('.nav [data-aba="regras"]').click();
          await r.page.locator("#regras-salvar").click();
          await r.page.waitForTimeout(1500);
          msg = await r.page.locator("#regras-msg").textContent();
        }
        const t = await r.page.evaluate(function () {
          const cx = document.getElementById("regra-visao-ligada");
          const nota = document.getElementById("regra-visao-ligada-variavel");
          const topo = document.querySelector(".assine__lead--custo");
          return { marcada: cx.checked, travada: cx.disabled, nota: nota && !nota.hidden ? nota.textContent : "", topo: topo ? topo.textContent.replace(/\s+/g, " ") : "" };
        });
        await r.context.close();
        return { t: t, msg: msg, postado: op.postado };
      };
      const v1 = await lerAbaRegras({ refinoVisao: false, _visaoEfetiva: true, _visaoVariavel: "JOOM_VISAO" });
      conferir("LUC-461: JOOM_VISAO=1 com a regra desligada no arquivo, a caixinha da aba Regras mostra ligada, travada e explicada",
        v1.t.marcada === true && v1.t.travada === true && /JOOM_VISAO/.test(v1.t.nota), JSON.stringify(v1.t));
      const v2 = await lerAbaRegras({ refinoVisao: true, _visaoEfetiva: false, _visaoVariavel: "JOOM_SEM_VISAO" });
      conferir("LUC-461: JOOM_SEM_VISAO com a regra ligada no arquivo, a caixinha mostra desligada, travada e explicada",
        v2.t.marcada === false && v2.t.travada === true && /JOOM_SEM_VISAO/.test(v2.t.nota), JSON.stringify(v2.t));
      conferir("LUC-461: com a variável mandando, o texto do topo não diz que dá para desligar na aba Regras e cita a variável",
        !/você pode desligar na aba/.test(v1.t.topo) && /JOOM_VISAO/.test(v1.t.topo) && /JOOM_SEM_VISAO/.test(v2.t.topo), v1.t.topo + " | " + v2.t.topo);
      const v0 = await lerAbaRegras({ refinoVisao: true, _visaoEfetiva: true });
      conferir("LUC-461: sem variável, a caixinha fica livre, sem nota, e o topo segue dizendo que dá para desligar na aba Regras",
        v0.t.marcada === true && v0.t.travada === false && !v0.t.nota && /você pode desligar na aba Regras da busca/.test(v0.t.topo), JSON.stringify(v0.t));
      const v3 = await lerAbaRegras({ refinoVisao: false, _visaoEfetiva: true, _visaoVariavel: "JOOM_VISAO" }, {});
      conferir("LUC-461: salvar com a variável mandando envia o valor do arquivo, não o da variável",
        v3.postado && v3.postado.refinoVisao === false, JSON.stringify(v3.postado));
      const v4 = await lerAbaRegras({ refinoVisao: false, _visaoEfetiva: true, _visaoVariavel: "JOOM_VISAO" },
        { resposta: { _recusados: [{ campo: "minVisitasDia", valor: 9999, de: 0, ate: 1000 }] } });
      conferir("LUC-461: número recusado ao salvar não apaga o aviso da variável (os dois avisos convivem)",
        /Não aceitei/.test(v4.msg) && /ligada pela variável JOOM_VISAO/.test(v4.msg), v4.msg);
      const normal = await abrir(1366);
      await normal.page.waitForFunction(function () { return !document.getElementById("regras-salvar").disabled; });
      const textoNormal = await normal.page.locator("#form-custo").textContent();
      await normal.context.close();
      conferir("sem variável mandando, o aviso de custo segue o texto de sempre", /Dá para desligar na aba/.test(textoNormal), textoNormal);
      const desligada = await avisoCusto({ refinoVisao: false, _visaoEfetiva: false });
      const servidorAntigo = await avisoCusto({ refinoVisao: false });
      conferir("conferência ligada por variável com a regra desligada: o aviso de custo fica ao lado do botão", comEnv);
      conferir("conferência desligada de fato: o aviso de custo some", !desligada && !servidorAntigo,
        "desligada=" + desligada + " sem o campo novo=" + servidorAntigo);

      /* busca recém-terminada: a cena recolhe e o botão a reabre */
      const agora = new Date(Date.now() - 5 * 60000).toISOString();
      const p = await abrir(1366, { progresso: { pedido: dados.pedido, fase: "concluido", recebidoEm: agora, atualizadoEm: agora, consulta: "alicate",
        porFoto: false, precisaInstalar: false, modo: "palavra",
        etapas: [{ chave: "recebido", titulo: "Pedido recebido", detalhe: "", estado: "feito" },
          { chave: "modo", titulo: "Modo identificado", detalhe: "", estado: "feito" },
          { chave: "painel", titulo: "Painel atualizado", detalhe: "", estado: "feito" }] } });
      const temBarra = await p.page.locator("#andamento").isVisible().catch(function () { return false; });
      if (temBarra) {
        const bt = p.page.locator("#andamento-etapas");
        await bt.waitFor({ state: "visible" });
        const fechada = await p.page.evaluate(function () { return getComputedStyle(document.getElementById("pixel-cena")).display === "none"; });
        await bt.click();
        const aberta = await p.page.evaluate(function () { return getComputedStyle(document.getElementById("pixel-cena")).display !== "none"; });
        conferir("busca terminada: a cena dos escritórios recolhe e o botão a reabre", fechada && aberta, "fechada=" + fechada + " aberta=" + aberta);
      } else {
        conferir("busca terminada: a barra de andamento aparece para a fixture", false, "a barra não apareceu — a fixture de progresso deixou de valer");
      }
      await p.context.close();
    } else {
      conferir("mutação: o card com texto que não quebra é acusado em 390 px", transbordos.indexOf("buscar@390") >= 0, transbordos.join(", ") || "nenhum transbordo medido");
      conferir("mutação: o card com texto que não quebra é acusado em 1366 px", transbordos.indexOf("buscar@1366") >= 0, transbordos.join(", ") || "nenhum transbordo medido");
      conferir("mutação: a tabela do Histórico que não vira bloco é acusada em 390 px", transbordos.indexOf("historico@390") >= 0, transbordos.join(", ") || "nenhum transbordo medido");
    }

    conferir("servidor continua sendo o iniciado pela trava", await servidor.aindaEhOMeu());
  } finally {
    if (browser) await browser.close();
    servidor.encerrar();
  }

  const falhas = resultados.filter(function (r) { return !r.passou; });
  console.log("\ntestar-layout" + (MUTACAO ? " (mutação)" : "") + ": " + (resultados.length - falhas.length) + "/" + resultados.length +
    " verificações passaram; " + falhas.length + " falhas.");
  if (falhas.length) process.exitCode = 1;
}
main().catch(function (err) { console.error(err.stack || err.message); process.exitCode = 1; });
