"use strict";

/* LUC-210: a página inteira, no Chromium efêmero, contra o servidor da própria
   trava. API recebe apenas fixtures; nenhuma busca, login ou POST chega ao disco. */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { chromium } = require("playwright-core");
const Browser = require("../nucleo/browser.js");
const Servidor = require("./servidor-de-teste.js");
const argumentoRaiz = process.argv.indexOf("--raiz");
const RAIZ = argumentoRaiz >= 0 ? path.resolve(process.argv[argumentoRaiz + 1] || "") : path.resolve(__dirname, "..");
const Config = require("../nucleo/config.js").naRaiz(RAIZ);
const argumentoCapturas = process.argv.indexOf("--capturas");
const CAPTURAS = argumentoCapturas >= 0 ? path.resolve(process.argv[argumentoCapturas + 1] || "") : null;
if (CAPTURAS) fs.mkdirSync(CAPTURAS, { recursive: true });
const caixa = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(RAIZ, "data.demo.js"), "utf8"), caixa);
const DEMO = caixa.window.JOOM_DATA;
const copiar = value => JSON.parse(JSON.stringify(value));
const vazio = { buscas: [], palavras: [], melhores: [], resumo: { buscas: 0, palavrasDistintas: 0, produtosDistintos: 0 } };
const resultados = [];
function conferir(nome, passa, detalhe) {
  resultados.push({ nome, passou: !!passa, detalhe: detalhe || "" });
  console.log((passa ? "OK " : "FALHOU ") + nome + (passa || !detalhe ? "" : " — " + detalhe));
}
function conferirOrientacaoInstalacao(nome, texto) {
  const claro = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  conferir(nome + " identifica a janela do programa a fechar",
    /fech\w*[^.]{0,100}(?:janela|terminal)/.test(claro) && /janela preta|terminal/.test(claro) && /ianalytic|terminal/.test(claro), texto);
  conferir(nome + " orienta abrir novamente pelo atalho",
    /(?:abr|inici|reinici)\w*[^.]{0,100}atalho/.test(claro), texto);
  conferir(nome + " cobre instalação iniciada pelo agente",
    /agente/.test(claro) && /peca|pedir|solicit/.test(claro) && /(?:prepar|conclu)\w*[^.]{0,100}instal/.test(claro) &&
      /reinici\w*[^.]{0,100}painel/.test(claro) && /(?:desta|nessa|mesma) pasta/.test(claro), texto);
}
async function capturar(page, nome, seletor) {
  if (!CAPTURAS) return;
  let clip;
  if (seletor) {
    const alvo = page.locator(seletor).first();
    await alvo.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
    clip = await alvo.evaluate(el => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
  }
  await page.screenshot({ path: path.join(CAPTURAS, nome + ".png"), clip, animations: "disabled" });
}

async function main() {
  // O resolvedor central atende também Windows sem cache do Playwright.
  // JOOM_CHROME permite escolher o binário da captura; launch/newContext
  // continuam efêmeros, sem carregar perfil ou sessão de quem usa a máquina.
  const executavel = Browser.exigirCaminho();
  console.log("Navegador efêmero: " + executavel);
  const servidor = await Servidor.subir({ portaFixa: 0, raiz: RAIZ });
  const origem = "http://127.0.0.1:" + servidor.porta;
  let browser;
  const paginas = [];
  try {
    browser = await chromium.launch({ executablePath: executavel, headless: true });
    async function abrir(opcoes = {}) {
      const context = await browser.newContext({ viewport: { width: opcoes.largura || 1366, height: 950 }, reducedMotion: "reduce" });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      paginas.push(context);
      const erros = [], ausentes = [], escritos = [];
      let liberarHistorico;
      const esperaHistorico = opcoes.adiarHistorico ? new Promise(resolve => { liberarHistorico = resolve; }) : Promise.resolve();
      page.on("pageerror", err => erros.push(err.message));
      page.on("console", msg => { if (msg.type() === "error") erros.push(msg.text()); });
      page.on("response", resposta => { if (resposta.status() === 404 && resposta.url().startsWith(origem)) ausentes.push(new URL(resposta.url()).pathname); });
      await page.route("**/*", async route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin !== origem) return route.fulfill({ status: 200, contentType: "text/css", body: "" });
        // O cenário 3D contínuo tem sua própria trava; não participa destes
        // controles e pode manter o renderer ocupado ao capturar um aviso.
        if (url.pathname === "/office3d.js") return route.fulfill({ contentType: "text/javascript", body: "" });
        if (req.method() !== "GET") {
          escritos.push(req.method() + " " + url.pathname);
          return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ erro: "escrita bloqueada pela trava" }) });
        }
        if (url.pathname === "/data.js") return route.fulfill({ contentType: "text/javascript", body: "window.JOOM_DATA=" + JSON.stringify(opcoes.dados || DEMO) + ";" });
        if (!url.pathname.startsWith("/api/")) return route.continue();
        let corpo = {};
        if (url.pathname === "/api/historico") {
          await esperaHistorico;
          if (opcoes.erroHistorico === "rede") return route.abort("failed");
          if (opcoes.erroHistorico === "http") return route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
          corpo = opcoes.erroHistorico === "pintura" ? Object.assign({}, vazio, { buscas: [null] })
            : opcoes.erroHistorico ? { erro: "fixture de leitura indisponível" } : vazio;
        }
        if (url.pathname === "/api/conexoes") corpo = opcoes.conexoesSemInstalar
          ? { joomPulse: { ligado: false, comando: "npm install", porqueNaoBotao: "Falta a pasta node_modules e o primeiro require falha.", foto: { ligado: false } }, joomPro: { ligado: false, comando: "npm install", porqueNaoBotao: "Falta a pasta node_modules e o primeiro require falha." } }
          : { joomPulse: { ligado: true, foto: { ligado: true } }, joomPro: { ligado: true } };
        if (url.pathname === "/api/custos") corpo = JSON.parse(fs.readFileSync(Config.par("custos").ARQ_PADRAO, "utf8"));
        if (url.pathname === "/api/regras") corpo = JSON.parse(fs.readFileSync(Config.par("regras").ARQ_PADRAO, "utf8"));
        if (url.pathname === "/api/progresso") corpo = opcoes.progresso || { vazio: true };
        if (url.pathname === "/api/conferencia") corpo = opcoes.conferencia ? (url.searchParams.get("id") ? opcoes.conferencia.detalhe : opcoes.conferencia.lista) : { conferencias: [] };
        return route.fulfill({ contentType: "application/json", body: JSON.stringify(corpo) });
      });
      await page.goto(origem + "/" + (opcoes.aba ? "#" + opcoes.aba : ""), { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.querySelectorAll("#cards .card").length === 3 || !document.querySelector("#cards").offsetParent);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      return { page, context, erros, ausentes, escritos, liberarHistorico };
    }
    async function caso(nome, executar) {
      const primeiraPagina = paginas.length;
      try { await executar(); }
      catch (err) { conferir(nome, false, err.message); }
      finally { for (const context of paginas.slice(primeiraPagina)) await context.close().catch(() => {}); }
    }
    for (const largura of [390, 1366]) await caso("fornecedores em " + largura + " px", async () => {
      const t = await abrir({ largura });
      const medidas = await t.page.locator("#cards .supp__list--tabela .supp__row").evaluateAll(linhas => {
        function rect(el) { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; }
        function cruza(a, b) { return a.x < b.right - 1 && a.right > b.x + 1 && a.y < b.bottom - 1 && a.bottom > b.y + 1; }
        return linhas.map(linha => {
          const h = linha.querySelector(".supp__head"), m = linha.querySelector(".supp__margem"), lote = linha.querySelector(".supp__moq");
          if (!h || !m || !lote) return { faltou: true };
          const texto = document.createRange(); texto.selectNodeContents(lote);
          const r = texto.getBoundingClientRect();
          const loteRect = { x: r.x, y: r.y, right: r.right, bottom: r.bottom };
          return { sobreposicao: cruza(rect(h), rect(m)) || cruza(loteRect, rect(m)), head: rect(h), margem: rect(m), lote: loteRect,
            cabe: loteRect.right <= rect(linha).right + 1 && loteRect.x >= rect(linha).x - 1 };
        });
      });
      conferir("lote e fornecedor não cobrem a margem em " + largura + " px", medidas.length >= 3 && medidas.every(m => !m.faltou && !m.sobreposicao && m.cabe), JSON.stringify(medidas));
      /* Desde 12/11/2026 o cabeçalho das exigências some no celular (quebrava
         no meio da palavra) e cada marca leva o nome da exigência ao lado.
         "Legível" passa a ser: ou o cabeçalho cabe, ou toda marca visível tem
         o seu rótulo escrito e dentro da linha. */
      const cabecalhos = await t.page.locator("#cards .supp__thead").evaluateAll(tabelas => tabelas.map(tabela => {
        if (getComputedStyle(tabela).display === "none") {
          const marcas = [...tabela.parentNode.querySelectorAll(".supp__req")].filter(m => m.offsetParent);
          return marcas.length > 0 && marcas.every(m => {
            const linha = m.closest(".supp__row").getBoundingClientRect(), caixa = m.getBoundingClientRect();
            const rotulo = getComputedStyle(m, "::after").content + getComputedStyle(m, "::before").content;
            return !!m.getAttribute("data-exigencia") && rotulo.indexOf(m.getAttribute("data-exigencia")) >= 0 &&
              caixa.x >= linha.x - 1 && caixa.right <= linha.right + 1;
          });
        }
        const r = tabela.getBoundingClientRect();
        return [...tabela.children].every(c => { const b = c.getBoundingClientRect(); return b.width >= 28 && b.x >= r.x - 1 && b.right <= r.right + 1 && c.scrollWidth <= c.clientWidth + 1; });
      }));
      conferir("cabeçalhos legíveis em " + largura + " px", cabecalhos.length > 0 && cabecalhos.every(Boolean));
      await capturar(t.page, "fornecedores-" + largura, "#cards .supp:has(.supp__list--tabela)");
      await capturar(t.page, "demanda-" + largura, "#cards .demanda");
      const demanda = await t.page.locator("#cards .demanda").allTextContents();
      conferir("demo informa indisponibilidade sem inventar zero em " + largura + " px", demanda.length === 3 && demanda.every(txt => /não informa mais/.test(txt) && !/0\/dia|0 nos últimos|0 avaliações/i.test(txt)));
      conferir("demo não contém SVG de demanda vazio em " + largura + " px", await t.page.locator("#cards .demanda svg").count() === 0);
      conferir("demo mantém números não medidos ausentes em " + largura + " px", DEMO.achados.every(a => a.venda.visitas30d === null && a.venda.demanda.avaliacoesTotal === null && a.venda.demanda.visitasEstado.estado === "indisponivel"));
      const icone = t.page.locator("link[rel~='icon']");
      const favicon = await icone.count() ? await icone.first().getAttribute("href") : null;
      conferir("favicon explícito em " + largura + " px", !!favicon);
      if (favicon && !favicon.startsWith("data:")) {
        const resposta = await t.page.request.get(new URL(favicon, origem).href);
        conferir("favicon responde sem 404", resposta.ok(), String(resposta.status()));
      }
      conferir("carga inicial sem 404 local em " + largura + " px", t.ausentes.length === 0, t.ausentes.join(", "));
      conferir("página sem erro JS em " + largura + " px", t.erros.length === 0, t.erros.join("; "));
      conferir("tela não executa escrita em " + largura + " px", t.escritos.length === 0, t.escritos.join("; "));
      await t.context.close();
    });
    for (const largura of [390, 1366]) await caso("fornecedores com fotos em " + largura + " px", async () => {
      const dados = copiar(DEMO);
      const foto = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="76" height="76"><rect width="76" height="76" fill="#ddd"/><circle cx="38" cy="38" r="20" fill="#635bff"/></svg>');
      dados.achados.forEach(a => {
        a.imagem = foto;
        a.custo.exigencias = ["Exigência A", "Exigência B", "Exigência C"];
        a.custo.fornecedores.forEach(f => { f.imagem = foto; });
      });
      const t = await abrir({ largura, dados });
      const fotos = await t.page.locator("#cards .supp__list--tabela .supp__par .supp__pic").evaluateAll(imagens => imagens.map(img => {
        const foto = img.getBoundingClientRect();
        const head = img.closest(".supp__head").getBoundingClientRect();
        const margem = img.closest(".supp__row").querySelector(".supp__margem").getBoundingClientRect();
        const cruzaMargem = foto.x < margem.right - 1 && foto.right > margem.x + 1 && foto.y < margem.bottom - 1 && foto.bottom > margem.y + 1;
        return { largura: foto.width, altura: foto.height, cruzaMargem,
          cabe: foto.x >= head.x - 1 && foto.right <= head.right + 1 && foto.y >= head.y - 1 && foto.bottom <= head.bottom + 1 };
      }));
      conferir("fotos preservam 76 px em " + largura + " px", fotos.length >= 8 && fotos.every(f => f.largura >= 75 && f.altura >= 75), JSON.stringify(fotos));
      conferir("fotos cabem no fornecedor sem cobrir margem em " + largura + " px", fotos.length >= 8 && fotos.every(f => f.cabe && !f.cruzaMargem), JSON.stringify(fotos));
      await capturar(t.page, "fornecedores-com-fotos-" + largura, "#cards .supp:has(.supp__list--tabela)");
      await t.context.close();
    });
    /* LUC-269 (18/11/2026): a tabela da Conferência pedia ~420 px fixos além
       das fotos. Em 390 e 600 px o par de fotos cobria custo e margem, o
       "abrir" caía sobre a primeira exigência, a última saía do recorte e a
       página rolava para o lado. Fixture inventada: 3 exigências, 6 candidatos
       (aprovado, dúvida, recusado, sem custo), nomes de exigência longos. */
    const fotoConf = cor => "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="76" height="76"><rect width="76" height="76" fill="#e5e7eb"/><circle cx="38" cy="38" r="20" fill="' + cor + '"/></svg>');
    const EXIG_CONF = ["cor dourada", "argola retangular", "par de brincos"];
    const candConf = (i, aprovado, falhou, duvida, custo, margemPct, custoOrigem) => ({ imagem: fotoConf(["#635bff", "#f59e0b", "#10b981", "#ef4444", "#0ea5e9", "#a855f7"][i]), url: "#fornecedor-" + i,
      aprovado, custo, custoOrigem, margemPct, precoVitrine: custo,
      veredito: { cumpre: EXIG_CONF.filter(e => !falhou.includes(e) && !duvida.includes(e)), falhou, duvida, nota: falhou.length ? "a foto mostra prata, não dourado" : "" } });
    const CONFERENCIA = {
      lista: { conferencias: [{ id: "MLB4455667788", exigencias: EXIG_CONF, candidatos: 6, julgados: 6, aprovados: 2 }] },
      detalhe: { id: "MLB4455667788", fotoAlvo: fotoConf("#111827"),
        ficha: { oQueE: "par de brincos de argola retangular dourada", obrigatorias: EXIG_CONF.map(item => ({ item, precisa: "visível na foto" })) },
        produto: { venda: 54.9, palavra: "brinco argola retangular", categoria: "Joias e Bijuterias > Brincos" },
        conferencia: { exigencias: EXIG_CONF, quando: "2026-11-12T10:20:00Z", modelo: "modelo de teste" },
        candidatos: [candConf(0, true, [], [], 8.42, 41.2, "medido"), candConf(1, true, [], ["par de brincos"], 11.9, 33.1, "vitrine"),
          candConf(2, false, ["cor dourada"], [], 6.1, 47, "medido"), candConf(3, false, ["argola retangular", "cor dourada"], [], 13.75, 29.5, "vitrine"),
          candConf(4, false, ["par de brincos"], ["cor dourada"], 21.3, 11.8, "medido"), candConf(5, false, ["cor dourada"], [], null, null, null)] }
    };
    for (const largura of [390, 600, 1366]) await caso("Conferência em " + largura + " px", async () => {
      const t = await abrir({ largura, aba: "historico", conferencia: CONFERENCIA });
      await t.page.locator(".hist__conferir").first().waitFor({ state: "attached" });
      await t.page.evaluate(() => document.querySelector(".hist__conferir").click());
      await t.page.locator("#conf-painel .conf__lista .supp__row").first().waitFor();
      await t.page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const m = await t.page.evaluate(() => {
        const R = el => el.getBoundingClientRect();
        const cruza = (a, b) => a.x < b.right - 1 && a.right > b.x + 1 && a.y < b.bottom - 1 && a.bottom > b.y + 1;
        const linhas = [...document.querySelectorAll("#conf-painel .conf__lista .supp__row")].map(linha => {
          const filhos = [...linha.children].filter(c => c.offsetParent);
          const rl = R(linha), problemas = [];
          for (let a = 0; a < filhos.length; a++) for (let b = a + 1; b < filhos.length; b++)
            if (cruza(R(filhos[a]), R(filhos[b]))) problemas.push(filhos[a].className + " × " + filhos[b].className);
          filhos.forEach(c => { const r = R(c); if (r.x < rl.x - 1 || r.right > rl.right + 1) problemas.push(c.className + " fora da linha"); });
          /* as fotos e o "abrir" transbordam a própria célula sem aumentá-la: a
             caixa da célula não basta, cada um é comparado com as outras */
          const head = linha.querySelector(".supp__head--forn");
          [...head.querySelectorAll(".supp__pic, .supp__open")].forEach(el => filhos.forEach(c => {
            if (c !== head && cruza(R(el), R(c))) problemas.push(el.className + " cobre " + c.className);
          }));
          const fotos = [...linha.querySelectorAll(".supp__pic")];
          if (fotos.length !== 2 || fotos.some(f => R(f).width < 75)) problemas.push("fotos " + fotos.map(f => Math.round(R(f).width)).join("/"));
          return problemas;
        });
        const cab = document.querySelector("#conf-painel .supp__thead.conf__tabela");
        const marcas = [...document.querySelectorAll("#conf-painel .conf__lista .supp__req")];
        const numeros = [...document.querySelectorAll("#conf-painel .conf__lista .supp__margem")];
        return { linhas, rolagem: document.documentElement.scrollWidth - innerWidth,
          cabecalho: !!(cab && getComputedStyle(cab).display !== "none"),
          marcasComNome: marcas.length > 0 && marcas.every(mk => (getComputedStyle(mk, "::after").content + getComputedStyle(mk, "::before").content).includes(mk.dataset.exigencia)),
          numerosComRotulo: numeros.length > 0 && numeros.every(n => getComputedStyle(n, "::before").content.includes(n.dataset.rotulo || " ")) };
      });
      conferir("Conferência sem sobreposição nem célula fora da linha em " + largura + " px", m.linhas.length === 6 && m.linhas.every(p => !p.length), JSON.stringify(m.linhas));
      conferir("Conferência sem rolagem lateral em " + largura + " px", m.rolagem <= 0, String(m.rolagem));
      if (largura === 1366) conferir("Conferência mantém o cabeçalho da tabela em 1366 px", m.cabecalho);
      else conferir("Conferência no celular nomeia cada exigência e cada número em " + largura + " px", !m.cabecalho && m.marcasComNome && m.numerosComRotulo, JSON.stringify(m));
      conferir("Conferência sem erro JS nem escrita em " + largura + " px", !t.erros.length && !t.escritos.length, t.erros.concat(t.escritos).join("; "));
      await capturar(t.page, "conferencia-" + largura, "#conf-painel");
      await t.context.close();
    });
    for (const estado of ["vazio", "erro-json", "rede", "http", "pintura"]) await caso("histórico " + estado, async () => {
      const t = await abrir({ aba: "historico", adiarHistorico: true, erroHistorico: estado === "vazio" ? null : estado });
      const antes = await t.page.locator("#hist-meta").textContent();
      conferir("Histórico mostra carregamento antes de " + estado, /carregando|lendo|buscando/i.test(antes), JSON.stringify(antes));
      if (estado === "vazio") await capturar(t.page, "historico-carregando", "section[data-aba='historico']");
      t.liberarHistorico();
      await t.page.waitForFunction(() => !/carregando|lendo|buscando/i.test(document.getElementById("hist-meta").textContent));
      await t.page.waitForTimeout(100);
      const meta = await t.page.locator("#hist-meta").textContent();
      const produtos = await t.page.locator("#hist-produtos").textContent();
      conferir("Histórico termina com estado " + estado, estado === "vazio" ? /0 buscas|vazia/i.test(meta) && /nenhum|ainda|vazi/i.test(produtos) : /indisponível|não.*ler|não.*carreg/i.test(meta) && /indisponível|não.*ler|não.*carreg/i.test(produtos), meta + " | " + produtos);
      if (estado === "rede") conferir("Histórico sem rede explica contato e recuperação em português",
        [meta, produtos].every(txt => /falar|contato/i.test(txt) && /atalho/i.test(txt) && !/Failed to fetch/i.test(txt)), meta + " | " + produtos);
      if (estado === "pintura") conferir("Histórico com resposta inválida orienta recarregar sem confundir com falha de rede",
        [meta, produtos].every(txt => /recarregue/i.test(txt) && !/atalho|Failed|TypeError|Cannot/i.test(txt)), meta + " | " + produtos);
      await capturar(t.page, "historico-" + estado, "section[data-aba='historico']");
      await t.context.close();
    });
    for (const quantidade of [1, 2]) await caso("plural de " + quantidade + " resultado", async () => {
      const dados = copiar(DEMO);
      dados.achados[2].custo.descartados = Array.from({ length: quantidade }, (_, i) => Object.assign({}, dados.achados[2].custo.descartados[0], { titulo: "Fornecedor recusado inventado " + i }));
      const t = await abrir({ dados });
      const botao = t.page.locator("#cards .supp__mais").last();
      const fechado = await botao.textContent();
      conferir("plural fechado para " + quantidade, quantidade === 1 ? /outro resultado/.test(fechado) && /1 que não serve\)/.test(fechado) : /outros 2 resultados/.test(fechado) && /2 que não servem\)/.test(fechado), fechado);
      await botao.click();
      const aberto = await botao.textContent();
      conferir("plural aberto para " + quantidade, quantidade === 1 ? /esconder o outro/.test(aberto) && !/outros 1/.test(aberto) : /esconder os outros 2/.test(aberto), aberto);
      await botao.click();
      conferir("recolher restaura texto para " + quantidade, await botao.textContent() === fechado);
      await t.context.close();
    });
    await caso("instalação incompleta", async () => {
      const t = await abrir({ progresso: { pedido: "fixture-instalar", consulta: "produto inventado", recebidoEm: new Date(Date.now() - 45000).toISOString(), atualizadoEm: new Date(Date.now() - 45000).toISOString(), precisaInstalar: true, etapas: [{ chave: "pedido", titulo: "Pedido recebido", estado: "feito" }, { chave: "buscar", titulo: "Buscar produtos", estado: "pendente" }] } });
      await t.page.locator("#andamento-alerta").waitFor({ state: "visible" });
      const texto = await t.page.locator("#andamento-alerta").textContent();
      conferir("instalação incompleta usa linguagem comum", !/npm install|node_modules|require|dependências/.test(texto), texto);
      conferirOrientacaoInstalacao("instalação incompleta", texto);
      await capturar(t.page, "instalacao-incompleta", "#andamento-alerta");
      conferir("aviso não dispara tarefa", t.escritos.length === 0, t.escritos.join("; "));
      await t.context.close();
    });
    await caso("Conexões e pré-voo sem instalação", async () => {
      const t = await abrir({ aba: "conexoes", conexoesSemInstalar: true });
      await t.page.locator("#conex-grade").waitFor({ state: "visible" });
      const conexoes = await t.page.locator("#conex-grade").textContent();
      conferir("Conexões sem instalação não expõe comando nem pasta", !/npm install|node_modules|require|dependências/.test(conexoes), conexoes);
      conferirOrientacaoInstalacao("Conexões", conexoes);
      await capturar(t.page, "conexoes-sem-instalacao", "section[data-aba='conexoes']");
      await t.context.close();
      const busca = await abrir({ conexoesSemInstalar: true });
      await busca.page.locator("#prevoo").waitFor({ state: "visible" });
      const prevoo = await busca.page.locator("#prevoo").textContent();
      conferir("pré-voo sem instalação não expõe comando nem pasta", !/npm install|node_modules|require|dependências/.test(prevoo), prevoo);
      conferirOrientacaoInstalacao("pré-voo", prevoo);
      const prevooClaro = prevoo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      conferir("pré-voo apresenta uma única orientação de instalação",
        (prevooClaro.match(/fech\w*[^.]{0,100}(?:janela|terminal)/g) || []).length === 1 &&
        (prevooClaro.match(/reinici\w*[^.]{0,100}painel/g) || []).length === 1, prevoo);
      await capturar(busca.page, "prevoo-sem-instalacao", "#prevoo");
      conferir("avisos de instalação não executam escrita", t.escritos.length === 0 && busca.escritos.length === 0, t.escritos.concat(busca.escritos).join("; "));
      await busca.context.close();
    });
    conferir("servidor continua sendo o iniciado pela trava", await servidor.aindaEhOMeu());
  } finally {
    for (const context of paginas) await context.close().catch(() => {});
    if (browser) await browser.close();
    servidor.encerrar();
  }
  const falhas = resultados.filter(r => !r.passou);
  if (CAPTURAS) fs.writeFileSync(path.join(CAPTURAS, "resultado.json"), JSON.stringify(resultados, null, 2) + "\n");
  console.log("\nLUC-210: " + (resultados.length - falhas.length) + "/" + resultados.length + " verificações passaram; " + falhas.length + " falhas.");
  if (falhas.length) process.exitCode = 1;
}
main().catch(err => { console.error(err.stack || err.message); process.exitCode = 1; });
