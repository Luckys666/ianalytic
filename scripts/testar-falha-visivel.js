"use strict";
/* LUC-206: exercita a página publicada, com HTTP local e navegador efêmero.
   Nenhuma conta, configuração pessoal ou URL externa participa da prova. */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");
const ROOT = path.resolve(__dirname, "..");
function argumento(nome, padrao) {
  const i = process.argv.indexOf(nome);
  if (i < 0) return padrao;
  if (!process.argv[i + 1]) throw Error("Faltou valor para " + nome);
  return process.argv[i + 1];
}
const fonte = path.resolve(argumento("--raiz", ROOT));
// A suíte normal não deixa artefatos no projeto. Capturas são uma opção explícita.
const destinoEvidencias = argumento("--evidencias", null);
const evidencias = destinoEvidencias ? path.resolve(destinoEvidencias) : null;
const antes = process.argv.includes("--antes");
const cenarioEscolhido = argumento("--cenario", null);
/* QUANTO ESPERAR. Até 24/11/2026 cada espera desta prova tinha 3 s, inclusive
   a de "a página terminou de carregar". No runner Linux do CI, que divide a CPU
   com outros jobs, essa espera passou de 3 s duas vezes (PR #171 e LUC-411/412)
   sem defeito nenhum: com a CPU inteira a página fica quieta em ~0,4 s, com a
   CPU 8x mais lenta em ~2,5 s e com 10x em mais de 3 s (medido em 24/11).
   Nenhuma espera daqui usa o limite como prova de que algo NÃO acontece: o que
   reprova é o assert sobre o texto da tela. O limite só decide quanto tempo
   esperar antes de declarar a falha, então ele segue o mesmo teto da navegação.
   `--mutacao-espera-antiga` volta à espera de antes (3 s e só "nada pendente
   agora", ver aquietar) para provar que o cenário de CPU lenta abaixo pega o
   defeito. */
const ESPERA_ANTIGA = process.argv.includes("--mutacao-espera-antiga");
const LIMITE_MS = ESPERA_ANTIGA ? 3000 : 15000;
/* O cenário com CPU estrangulada é a trava: com a espera antiga ele reprova
   sempre; com a atual passa. 10x é onde os 3 s antigos estouravam toda vez. */
const CPU_LENTA = 10;
const arquivos = ["index.html", "styles.css", "app.js", "nucleo/calculo-ml.js", "nucleo/conta-do-produto.js", "nucleo/a-conferir.js", "nucleo/demanda.js"];
const quando = "2026-10-16T12:00:00Z", pedido = "fixture-falha-visivel";
const Config = require("../nucleo/config.js");
const custos = JSON.parse(fs.readFileSync(Config.par("custos", ROOT).ARQ_PADRAO, "utf8"));
const regras = JSON.parse(fs.readFileSync(Config.par("regras", ROOT).ARQ_PADRAO, "utf8"));
const conexoes = { joomPro: { ligado: true }, joomPulse: { ligado: true, foto: { ligado: true } } };
const historico = {
  resumo: { buscas: 1, produtosDistintos: 0, palavrasDistintas: 0 },
  buscas: [{ quando, consulta: "Produto fictício", publicados: 1, ocultados: {} }],
  palavras: [], melhores: []
};
const medida = (valor, extra = {}) => Object.assign({ estado: "medida", valor, pedido, quando, fonte: "mercado_livre", cobertura: { medidos: 1, total: 1 } }, extra);
const produto = m => ({ id: "MLB000001", nome: "Produto fictício", imagem: "", venda: { preco: 100, demanda: { visitasEstado: m } }, custo: { fornecedores: [] } });
const dados = extra => Object.assign({ pedido, consulta: "Produto fictício", geradoEm: quando, minVisitasDia: 5, minContribuicaoPct: 25, achados: [], abaixoDaDemanda: [], semFornecedor: [] }, extra);
const falhas = [
  ["HTTP 500", { status: 500, body: { erro: "falha inventada do painel" } }],
  ["erro em HTTP 200", { body: { erro: "falha inventada do painel" } }],
  ["JSON inválido", { raw: "{resposta interrompida" }],
  ["objeto incompleto", { body: { buscas: [], palavras: [], melhores: [] } }]
];
const resultados = [], capturas = {}, requisicoesExternas = [], escritas = [], postsSimulados = [];
let atual, base, cenariosExecutados = 0;

function resposta(res, spec) {
  res.writeHead(spec.status || 200, { "Content-Type": spec.type || "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(spec.raw !== undefined ? spec.raw : JSON.stringify(spec.body));
}
function servidor(req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const rota = url.pathname;
  if (process.argv.includes("--debug")) console.log("HTTP " + rota);
  if (req.method !== "GET") {
    const simulado = req.method === "POST" && atual.postSimulados[rota];
    if (simulado) {
      // Resposta em memória exclusivamente para provar a UI após confirmação.
      // Não existe backend, exclusão ou persistência de dados nesta rota.
      const registro = { cenario: atual.nome, rota, corpo: null };
      atual.posts.push(registro); postsSimulados.push(registro);
      let bruto = "";
      req.on("data", parte => { bruto += parte; });
      req.on("end", () => {
        try { registro.corpo = JSON.parse(bruto); }
        catch (_) { registro.corpo = "JSON inválido"; }
        resposta(res, simulado);
      });
      return;
    }
    escritas.push(rota);
    return resposta(res, { status: 405, body: { erro: "Esta prova só permite leitura" } });
  }
  if (rota.startsWith("/api/")) {
    atual.pedidos.add(rota);
    const custom = atual.respostas[rota + url.search] || atual.respostas[rota];
    if (custom && custom.pendente) { atual.retidas.push({ res, rota }); return; }
    if (custom) return resposta(res, custom);
    const normais = {
      "/api/custos": custos, "/api/regras": regras, "/api/conexoes": conexoes,
      "/api/historico": historico, "/api/base/busca": { produtos: [] },
      "/api/tarefa": { catalogo: [], estado: null }, "/api/progresso": {},
      "/api/conferencia": { conferencias: [] }, "/api/conferencia-progresso": {},
      "/api/pesos": {}, "/api/imagens-busca": {}, "/api/parceria": { semAfiliacao: false }
    };
    return resposta(res, { body: normais[rota] || {} });
  }
  if (rota === "/data.js") return resposta(res, { type: "application/javascript; charset=utf-8", raw: atual.dadosCrus !== undefined ? atual.dadosCrus : "window.JOOM_DATA=" + JSON.stringify(atual.dados) + ";" });
  if (rota === "/dados/pre-analise/ultimo.json") return resposta(res, { status: 404, body: { erro: "fixture sem pré-análise" } });
  const arquivo = rota === "/" ? "index.html" : rota.slice(1);
  if (!arquivos.includes(arquivo)) return resposta(res, { status: 404, body: { erro: "Fora da lista de arquivos de teste" } });
  let conteudo = fs.readFileSync(path.join(fonte, arquivo), "utf8");
  if (arquivo === "app.js" && process.argv.includes("--mutacao-recarga")) {
    assert(conteudo.includes("        preverDemanda();"), "ponto da mutação da recarga existe");
    conteudo = conteudo.replace("        preverDemanda();", "        /* mutação: conserva demanda da busca anterior */");
  }
  if (arquivo === "app.js" && process.argv.includes("--mutacao-conferencia")) {
    const alvo = 'fetch("/api/conferencia?id=" + encodeURIComponent(idConf), { cache: "no-store" })\n      .then(lerRespostaPainel)';
    conteudo = conteudo.replace(/\r\n/g, "\n");
    assert(conteudo.includes(alvo), "mutação precisa atingir o consumidor real da conferência");
    conteudo = conteudo.replace(alvo, alvo.replace(".then(lerRespostaPainel)", '.then(function (r) { return r.json(); }).then(function (c) { if (c.erro) throw new Error(c.erro); return c; })'));
  }
  // As fontes remotas não são necessárias para verificar estados e não fazem pedidos.
  if (arquivo === "index.html") conteudo = conteudo.replace(/<link\b[^>]*href="https?:[^>]*>/gi, "");
  const type = arquivo.endsWith(".js") ? "application/javascript" : arquivo.endsWith(".css") ? "text/css" : "text/html";
  return resposta(res, { type: type + "; charset=utf-8", raw: conteudo });
}
async function verificar(nome, fn) {
  try { await fn(); resultados.push({ nome, passou: true }); console.log("OK " + nome); }
  catch (e) { resultados.push({ nome, passou: false, erro: e.message }); console.error("FALHOU " + nome + ": " + e.message); }
}
async function texto(page, seletor) { return page.locator(seletor).innerText(); }
function erroVisivel(t, nome) {
  assert(/não (?:foi possível|conseguiu|consegui|deu)|indisponível|falha|erro/i.test(t), nome + ": faltou explicar a falha: " + t);
  assert(!/base.*vazia|nenhum (?:produto|resultado)|0 produtos|ainda não (?:há|tem)/i.test(t), nome + ": falha virou vazio: " + t);
  assert(!/arquivos?|leitura local|corrompid/i.test(t), nome + ": inventou causa local sem resposta que a confirme: " + t);
}
async function aba(page, nome) {
  await page.locator('.nav__aba[data-aba="' + nome + '"]').click();
  await page.evaluate(() => document.documentElement.style.scrollBehavior = "auto");
}
async function corteLegado(page, minimo) {
  // O ajuste antigo está oculto/desabilitado desde a retirada das visitas do ML.
  // Exercitar o evento não o habilita nem muda o que uma pessoa pode editar.
  await page.locator("#regra-visitas").evaluate((el, valor) => {
    el.value = valor;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, String(minimo));
}
async function capturar(page, nome, seletor) {
  if (!evidencias) return;
  if (seletor) await page.locator(seletor).evaluate(el => window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - 12, behavior: "instant" }));
  await page.screenshot({ path: path.join(evidencias, nome + ".png"), animations: "disabled" });
  capturas[nome] = await page.locator("body").innerText();
}
/* "A página está quieta": todo fetch que ela abriu até aqui já voltou e foi
   lido — agora, ou em algum instante depois desta chamada. */
async function aquietar(page) {
  if (ESPERA_ANTIGA) return page.waitForFunction(() => window.__falhaVisivelPendentes === 0, null, { timeout: LIMITE_MS });
  const antes = await page.evaluate(() => window.__falhaVisivelQuietudes);
  return page.waitForFunction(antes => window.__falhaVisivelPendentes === 0 || window.__falhaVisivelQuietudes > antes, antes, { timeout: LIMITE_MS });
}
async function comPagina(browser, opcoes, fn) {
  if (cenarioEscolhido && opcoes.nome !== cenarioEscolhido) return;
  cenariosExecutados++;
  atual = { nome: opcoes.nome, dados: opcoes.dados || dados(), dadosCrus: opcoes.dadosCrus, respostas: opcoes.respostas || {}, postSimulados: opcoes.postSimulados || {}, posts: [], retidas: [], pedidos: new Set() };
  const cenario = atual;
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: "block" });
  await context.addInitScript(() => {
    const fetchReal = window.fetch.bind(window);
    window.__falhaVisivelPendentes = 0;
    /* Quantas vezes a página ficou quieta. Os relógios do painel (lista de
       conferências a cada 0,5 s, andamento, conexões) abrem fetch de novo logo
       depois; com a CPU lenta a janela em que nada está pendente pode cair
       entre duas checagens do waitForFunction e nunca ser vista. A contagem
       guarda que ela aconteceu. */
    window.__falhaVisivelQuietudes = 0;
    window.fetch = (...args) => {
      window.__falhaVisivelPendentes++;
      const terminou = () => setTimeout(() => {
        if (--window.__falhaVisivelPendentes === 0) window.__falhaVisivelQuietudes++;
      }, 0);
      return fetchReal(...args).then(r => {
        r.clone().arrayBuffer().then(terminou, terminou);
        return r;
      }, e => { terminou(); throw e; });
    };
  });
  /* A exceção leva o lugar onde nasceu, e o recurso do painel que não chegou
     entra na mesma lista. Em 12/11/2026 um "Cannot read properties of
     undefined (reading 'pedido')" apareceu 1 vez em 4 execuções sem dizer de
     onde vinha nem por quê: o registro só guardava a mensagem. */
  const errosPagina = [];
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === base) {
      if ((opcoes.semContato || []).includes(url.pathname)) return route.abort("connectionrefused");
      return route.continue();
    }
    requisicoesExternas.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  if (opcoes.cpuLenta) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: opcoes.cpuLenta });
  page.on("pageerror", e => {
    const onde = String(e.stack || "").split("\n").map(l => l.trim()).filter(l => /^at /.test(l))[0];
    errosPagina.push(e.message + (onde ? " (" + onde.replace(base, "") + ")" : ""));
  });
  page.on("requestfailed", r => {
    const url = new URL(r.url());
    if (url.origin !== base || !["document", "script", "stylesheet"].includes(r.resourceType())) return;
    if ((opcoes.semContato || []).includes(url.pathname)) return;
    /* só o que esta prova serve: o office3d.js fica de fora de propósito */
    if (url.pathname !== "/" && url.pathname !== "/data.js" && !arquivos.includes(url.pathname.slice(1))) return;
    errosPagina.push("recurso do painel não chegou: " + url.pathname + " (" + ((r.failure() || {}).errorText || "sem motivo") + ")");
  });
  page.setDefaultTimeout(LIMITE_MS);
  page.setDefaultNavigationTimeout(15000);
  try {
    await page.goto(base, { waitUntil: "load" });
    if (!opcoes.pendente) await aquietar(page);
    await fn(page, cenario);
    await verificar((opcoes.nome || "cenário") + " sem exceção na página", () => assert.deepStrictEqual(errosPagina.filter(e => !(opcoes.erroEsperado && opcoes.erroEsperado.test(e))), []));
  } catch (e) {
    /* o CI só mostrava "Timeout 3000ms exceeded" e a linha do comPagina, sem
       dizer qual dos ~40 cenários travou */
    const onde = "cenário \"" + (opcoes.nome || "sem nome") + "\": ";
    e.message = onde + e.message;
    if (e.stack) e.stack = onde + e.stack;
    throw e;
  } finally {
    for (const p of cenario.retidas) if (!p.res.writableEnded) resposta(p.res, { body: p.rota === "/api/custos" ? custos : regras });
    await context.close();
  }
}

async function main() {
  if (evidencias) fs.mkdirSync(evidencias, { recursive: true });
  const server = http.createServer(servidor);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port;
  let browser;
  try {
    browser = await require("playwright-core").chromium.launch({
      executablePath: require("../nucleo/browser.js").exigirCaminho(), headless: true, timeout: 40000,
      args: require("./navegador-de-prova.js").argumentos()
    });
    for (const [nome, falha] of falhas) {
      await comPagina(browser, { nome: "histórico " + nome, respostas: { "/api/historico": falha } }, async page => {
        await aba(page, "historico");
        if (nome === "HTTP 500") await capturar(page, "02-painel-historico", ".nav");
        await verificar("Histórico " + nome + " mantém erro em meta e conteúdo", async () => {
          erroVisivel(await texto(page, "#hist-meta"), "resumo histórico");
          erroVisivel(await texto(page, "#hist-produtos"), "produtos histórico");
        });
        await aba(page, "pesquisa");
        await page.locator("#pesq-filtro").fill("texto sem coincidência");
        await verificar("Pesquisa " + nome + " mantém falha após filtro", async () => {
          erroVisivel(await texto(page, "#pesq-meta"), "resumo pesquisa");
          erroVisivel(await texto(page, "#hist-palavras"), "lista pesquisa");
        });
      });
      await comPagina(browser, { nome: "busca arquivada " + nome, respostas: { "/api/base/busca": falha } }, async page => {
        await aba(page, "historico");
        await page.locator("#aba-buscas").click();
        const respostaBusca = page.waitForResponse(r => new URL(r.url()).pathname === "/api/base/busca");
        await page.locator(".hist__abrirbusca").click();
        await respostaBusca;
        await verificar("Busca arquivada " + nome + " mostra falha e libera nova tentativa", async () => {
          await page.waitForFunction(() => !document.querySelector(".hist__abrirbusca").disabled);
          erroVisivel(await texto(page, "#hist-filtroaviso"), "abrir busca");
          assert(!await page.locator(".hist__abrirbusca").isDisabled());
        });
      });
      for (const tipo of ["custos", "regras"]) {
        await comPagina(browser, { nome: tipo + " " + nome, respostas: { ["/api/" + tipo]: falha } }, async page => {
          await aba(page, tipo === "custos" ? "memoria" : "regras");
          if (tipo === "custos" && nome === "HTTP 500") await capturar(page, "02-painel-custos", ".nav");
          await verificar(tipo + " " + nome + " deixa Salvar desabilitado e explica falha", async () => {
            assert(await page.locator("#" + tipo + "-salvar").isDisabled(), "Salvar estava habilitado");
            erroVisivel(await texto(page, "#" + tipo + "-msg"), tipo);
          });
          const escritasAntes = escritas.length;
          await page.locator("#" + tipo + "-form").evaluate(el => el.dispatchEvent(new Event("submit", { cancelable: true })));
          await aquietar(page);
          await verificar(tipo + " " + nome + " não envia formulário sem dado carregado", () => assert.equal(escritas.length, escritasAntes));
        });
      }
      await comPagina(browser, { nome: "conexões " + nome, respostas: { "/api/conexoes": falha } }, async page => {
        await aba(page, "conexoes");
        await aquietar(page);
        if (nome === "HTTP 500") await capturar(page, "02-painel-conexoes", ".nav");
        await verificar("Conexões " + nome + " atribui falha ao painel, sem culpar serviços", async () => {
          const t = await texto(page, "#conex-meta") + " " + await texto(page, "#conex-grade");
          erroVisivel(t, "conexões");
          assert(/painel|programa/i.test(t), "faltou identificar falha local: " + t);
          assert(!/fora do ar|JoomPro.*(?:desconectad|não conectad)|Mercado Livre.*(?:desconectad|não conectad)/i.test(t), "culpou serviço não medido: " + t);
        });
      });
    }
    for (const tipo of ["custos", "regras", "historico", "conexoes"]) {
      await comPagina(browser, { nome: "programa sem contato", semContato: ["/api/" + tipo] }, async page => {
        await aba(page, tipo === "custos" ? "memoria" : tipo);
        await aquietar(page);
        await verificar(tipo + " sem contato orienta reabrir o programa sem inventar falha de arquivo", async () => {
          const seletor = tipo === "historico" ? "#hist-meta" : tipo === "conexoes" ? "#conex-meta" : "#" + tipo + "-msg";
          const t = await texto(page, seletor);
          assert(/(?:falar|contato) com o programa/.test(t), t);
          assert(/(?:abra|abrir|reinicie).*(?:programa|painel)|(?:programa|painel).*(?:abra|abrir|reinicie)/i.test(t), "faltou ação para reabrir: " + t);
          assert(!/arquivo|leitura local|restaur|corrompid/i.test(t), "inventou causa de arquivo sem receber resposta: " + t);
          if (tipo === "custos" || tipo === "regras") assert(await page.locator("#" + tipo + "-salvar").isDisabled());
        });
      });
      const codigo = tipo === "custos" || tipo === "regras" ? "CONFIG_ILEGIVEL" : tipo === "historico" ? "BASE_INCOMPLETA" : "DADOS_ILEGIVEIS";
      const causa = "Não foi possível ler o arquivo local de " + tipo + ".";
      const orientacao = "Peça ao agente que restaure a cópia válida desse arquivo, preservando seus dados.";
      await comPagina(browser, { nome: "falha persistente " + tipo, respostas: { ["/api/" + tipo]: { status: 503, body: { erro: causa, codigo, arquivo: "fixture/" + tipo + ".json", orientacao } } } }, async page => {
        await aba(page, tipo === "custos" ? "memoria" : tipo);
        await aquietar(page);
        await verificar(tipo + " persistente mostra causa e recuperação, sem prometer resolver recarregando", async () => {
          const seletor = tipo === "historico" ? "#hist-meta" : tipo === "conexoes" ? "#conex-meta" : "#" + tipo + "-msg";
          const t = await texto(page, seletor);
          assert(t.includes(causa), t);
          assert(t.includes(orientacao), t);
          assert(!/Recarregue para tentar de novo/.test(t), t);
          if (tipo === "custos" || tipo === "regras") assert(await page.locator("#" + tipo + "-salvar").isDisabled());
        });
      });
    }
    for (const cpuLenta of [0, CPU_LENTA]) await comPagina(browser, { nome: "conferência orienta recuperação" + (cpuLenta ? " com CPU " + cpuLenta + "x mais lenta" : ""), cpuLenta, respostas: {
      "/api/conferencia": { body: { conferencias: [{ id: "MLB000001", exigencias: ["Produto fictício"], candidatos: 1, julgados: 1, aprovados: 1 }] } },
      "/api/conferencia?id=MLB000001": { status: 503, body: { codigo: "BASE_INCOMPLETA",
        erro: "Não foi possível ler dados/base/snapshots/MLB000001.jsonl: registro incompleto na linha 3.",
        arquivo: "dados/base/snapshots/MLB000001.jsonl",
        orientacao: "Peça ao agente para fazer uma cópia desse arquivo e recuperar o registro, preservando seus dados." } }
    } }, async page => {
      await aba(page, "historico");
      await page.locator('.hist__conferir[data-id="MLB000001"]').click();
      await page.locator("#conf-painel .form__msg--erro").waitFor();
      await verificar("conferência preserva causa e próximo passo recebido da API", async () => {
        const mensagem = await texto(page, "#conf-painel");
        assert(mensagem.includes("registro incompleto na linha 3"), mensagem);
        assert(mensagem.includes("Peça ao agente para fazer uma cópia"), mensagem);
        assert(mensagem.includes("preservando seus dados"), mensagem);
        assert(!/Recarregue para tentar de novo|node nucleo|at Object/.test(mensagem), mensagem);
        assert(await page.locator('.hist__conferir[data-id="MLB000001"]').isEnabled());
      });
      /* um nome por volta do laço: a volta com a CPU lenta não sobrescreve a captura da outra */
      await capturar(page, "04-conferencia-recuperacao" + (cpuLenta ? "-cpu-lenta" : ""), "#conf-painel");
    });
    await comPagina(browser, { nome: "dados da busca não chegam", semContato: ["/data.js"] }, async page => {
      await verificar("sem os dados da busca o painel segue de pé, sem resultado inventado", async () => {
        assert.equal(await page.evaluate(() => typeof window.JOOM_DATA), "undefined", "a prova precisa da página sem os dados da busca");
        assert(await page.locator("#search-form").isVisible(), "o formulário de busca sumiu");
        assert(!await page.locator(".results").isVisible(), "apareceu resultado sem dado nenhum");
        assert.equal(await page.locator(".card").count(), 0);
        assert(!await page.locator("#custos-salvar").isDisabled(), "a Memória de custos parou de carregar");
      });
      /* LUC-411: sem o aviso, a tela ficava igual à de quem nunca buscou */
      await verificar("sem os dados da busca a aba Buscar avisa que o carregamento falhou e diz o que fazer", async () => {
        assert(await page.locator("#dados-falha").isVisible(), "a falha do carregamento ficou calada, igual a nenhuma busca");
        const t = await texto(page, "#dados-falha");
        erroVisivel(t, "dados da busca");
        assert(/recarregue|atualize/i.test(t), "faltou o que fazer: " + t);
        assert(/monte os resultados de novo/i.test(t) && /não gasta crédito/i.test(t), "faltou a saída barata, com o preço: " + t);
        assert(/nova busca/i.test(t) && /alguns minutos/i.test(t), "faltou a saída cara, com o preço: " + t);
        assert(!/peça ao agente/i.test(t), "manda ao agente o que o painel faz por botão: " + t);
        assert(!/reinicie o computador/i.test(t), "manda reiniciar, o que não conserta resultado cortado: " + t);
        assert(!/última busca/i.test(t), "fala de uma busca que pode não ter existido: " + t);
      });
    });
    /* a saída do aviso é o botão de remontar, não um recado (regra 8) */
    await comPagina(browser, { nome: "dados da busca remontados pelo botão", semContato: ["/data.js"],
      postSimulados: { "/api/tarefa": { body: { ok: true } } } }, async (page, cenario) => {
      await verificar("o botão do aviso pede a remontagem", async () => {
        const botao = page.locator("#dados-falha-remontar");
        assert(await botao.isVisible() && await botao.isEnabled(), "o botão de remontar não está à vista");
        await botao.click();
        await aquietar(page);
        assert.deepStrictEqual(cenario.posts.map(p => [p.rota, p.corpo && p.corpo.id]), [["/api/tarefa", "remontar"]]);
      });
    });
    /* o data.js chega cortado (gravação interrompida): o script estoura ao ser
       lido e o JOOM_DATA não existe — mesma falha, mesmo aviso */
    await comPagina(browser, { nome: "dados da busca cortados", dadosCrus: 'window.JOOM_DATA={"pedido":"fixture-falha-visivel","achados":[{"id":',
      /* o estouro do próprio data.js cortado é o cenário; qualquer outro reprova */
      erroEsperado: /^Unexpected end of (?:JSON )?input(?: \(.*\/data\.js[^)]*\))?$/ }, async page => {
      await verificar("com os dados da busca cortados a aba Buscar avisa a falha", async () => {
        assert.equal(await page.evaluate(() => typeof window.JOOM_DATA), "undefined");
        assert(await page.locator("#dados-falha").isVisible(), "o arquivo cortado ficou calado");
        erroVisivel(await texto(page, "#dados-falha"), "dados cortados");
      });
    });
    /* o aviso aceso some quando o data.js volta, sem recarregar a página */
    /* o roteador de comPagina lê `semContato` a cada pedido: esvaziar a lista
       deixa o data.js chegar sem tirar o bloqueio (e o registro) do externo */
    const opcoesVolta = { nome: "dados da busca voltam", semContato: ["/data.js"],
      respostas: { "/api/progresso": { body: { pedido, fase: "rodando", etapas: [{ estado: "feito" }] } } } };
    await comPagina(browser, opcoesVolta, async (page, cenario) => {
      await verificar("o aviso de carregamento some quando os dados chegam depois", async () => {
        assert(await page.locator("#dados-falha").isVisible(), "o aviso não acendeu sem os dados");
        await page.evaluate(() => { window.__mesmaPagina = true; });
        opcoesVolta.semContato = [];
        cenario.respostas["/api/progresso"] = { body: { pedido, fase: "concluido", etapas: [{ estado: "feito" }] } };
        await page.waitForFunction(() => typeof window.JOOM_DATA === "object", null, { timeout: 15000 });
        await page.waitForFunction(() => document.getElementById("dados-falha").hidden, null, { timeout: 5000 });
        assert(await page.evaluate(() => window.__mesmaPagina === true), "a página recarregou: a prova era repintar no lugar");
      });
    });
    await comPagina(browser, { nome: "dados da busca chegam" }, async page => {
      await verificar("com os dados da busca o aviso de carregamento não aparece", async () => {
        assert.equal(await page.evaluate(() => typeof window.JOOM_DATA), "object");
        assert(!await page.locator("#dados-falha").isVisible(), "aviso de falha com os dados carregados");
      });
    });
    await comPagina(browser, { nome: "carregamento inicial", pendente: true, respostas: { "/api/custos": { pendente: true }, "/api/regras": { pendente: true } } }, async (page, cenario) => {
      await verificar("custos e regras bloqueiam Salvar enquanto carregam", async () => {
        assert(await page.locator("#custos-salvar").isDisabled(), "custos ativo antes da resposta");
        assert(await page.locator("#regras-salvar").isDisabled(), "regras ativo antes da resposta");
      });
      await page.waitForFunction(() => document.getElementById("search-form") !== null);
      for (const p of cenario.retidas) resposta(p.res, { body: p.rota === "/api/custos" ? custos : regras });
      await verificar("resposta válida libera Salvar nos dois formulários", async () => {
        await page.waitForFunction(() => !document.getElementById("custos-salvar").disabled && !document.getElementById("regras-salvar").disabled);
        assert.equal(await page.locator("#custo-imposto").inputValue(), String(custos.impostoPct));
      });
    });
    const estadosPendentes = [
      ["ausente", { estado: "ausente" }],
      ["indisponível", medida(null, { estado: "indisponivel", motivo: "nao_informado_ml" })],
      ["parcial", medida(30, { estado: "parcial", cobertura: { medidos: 1, total: 2 } })],
      ["histórica", medida(900, { pedido: "busca-anterior" })]
    ];
    for (const [nome, m] of estadosPendentes) {
      await comPagina(browser, { nome: "demanda " + nome, dados: dados({ achados: [produto(m)] }) }, async page => {
        await aba(page, "regras");
        if (nome === "indisponível") await capturar(page, "03-demanda-nao-medida", ".nav");
        await verificar("demanda " + nome + " é leitura visível e não promete total nem corte executado", async () => {
          const t = await texto(page, "#regra-visitas-previa");
          assert(await page.locator("#regra-visitas-previa").isVisible());
          if (nome === "parcial") {
            assert(/Demanda incompleta/.test(t), t);
            assert(/não são cortados por visitas/.test(t), t);
          } else assert.equal(t, "Demanda não medida nesta busca. Produtos sem medição não são cortados por visitas.");
          assert(!/seriam|0 produtos|é o corte que montou/i.test(t), "previsão não sustentada: " + t);
        });
      });
    }
    await comPagina(browser, { nome: "demanda mista", dados: dados({ achados: [produto(medida(0)), Object.assign(produto(medida(null, { estado: "indisponivel" })), { id: "MLB000002" })] }) }, async page => {
      await aba(page, "regras");
      await verificar("medido com pendente não anuncia total garantido", async () => {
        const t = await texto(page, "#regra-visitas-previa");
        assert.equal(t, "Demanda incompleta: 1 produto sem medição completa. Esses produtos não são cortados por visitas.");
        assert(!/seriam\s+\d+/i.test(t), t);
      });
    });
    await comPagina(browser, { nome: "demanda parcial acima do mínimo", dados: dados({ achados: [produto(medida(0)), Object.assign(produto(medida(900, { estado: "parcial", cobertura: { medidos: 1, total: 2 } })), { id: "MLB000002" })] }) }, async page => {
      await aba(page, "regras");
      await verificar("soma parcial acima do mínimo continua indicando medição incompleta", async () => {
        const t = await texto(page, "#regra-visitas-previa");
        assert.equal(t, "Demanda incompleta: 1 produto sem medição completa. Esses produtos não são cortados por visitas.");
        assert(!/Demanda medida nesta busca|produtos atendem|seriam/i.test(t), t);
      });
    });
    await comPagina(browser, { nome: "demanda preservada fora dos achados", dados: dados({ abaixoDaMargem: [produto(medida(900))], semIdentidade: [produto(medida(900))] }) }, async page => {
      await aba(page, "regras");
      await verificar("medição preservada em outros grupos entra no estado da busca uma única vez", async () => {
        const t = await texto(page, "#regra-visitas-previa");
        assert.equal(t, "Demanda medida nesta busca: 1 produto atende ao mínimo salvo de " + regras.minVisitasDia + " visitas/dia.");
        assert(!/Demanda não medida|Demanda incompleta/.test(t), t);
      });
    });
    await comPagina(browser, { nome: "demanda após troca de busca", dados: dados({ achados: [produto(medida(900))] }),
      respostas: { "/api/progresso": { body: { pedido, fase: "rodando", etapas: [{ estado: "feito" }] } } } }, async (page, cenario) => {
      await aba(page, "regras");
      await verificar("demanda acompanha a recarga real de outra busca sem medição", async () => {
        assert.match(await texto(page, "#regra-visitas-previa"), /Demanda medida nesta busca/);
        cenario.dados = dados({ pedido: "busca-seguinte", achados: [produto(medida(null, { estado: "indisponivel", pedido: "busca-seguinte" }))] });
        cenario.respostas["/api/progresso"] = { body: { pedido: "busca-seguinte", fase: "concluido", etapas: [{ estado: "feito" }] } };
        await page.waitForFunction(() => window.JOOM_DATA.pedido === "busca-seguinte", null, { timeout: 15000 });
        assert.equal(await texto(page, "#regra-visitas-previa"), "Demanda não medida nesta busca. Produtos sem medição não são cortados por visitas.");
      });
    });
    await comPagina(browser, { nome: "zero medido", dados: dados({ achados: [produto(medida(0))] }) }, async page => {
      await aba(page, "regras");
      await verificar("zero medido continua sendo zero, separado de ausência", async () => {
        const t = await texto(page, "#regra-visitas-previa");
        assert.equal(t, "Demanda medida nesta busca: 0 produtos atendem ao mínimo salvo de " + regras.minVisitasDia + " visitas/dia.");
        assert(!/Demanda não medida|Demanda incompleta|seriam/i.test(t), t);
        await corteLegado(page, 0);
        assert.equal(await texto(page, "#regra-visitas-previa"), t, "campo legado alterou uma leitura do mínimo salvo");
      });
    });
    const falhaFornecedor = Object.assign(produto(medida(null, { estado: "indisponivel" })), { estado: "falha", origem: "joompro", motivo: "A JoomPro não respondeu à consulta de fornecedores.", acao: "repetir-busca", temFornecedor: false });
    await comPagina(browser, { nome: "JoomPro interrompida", dados: dados({ falhasFornecedor: [falhaFornecedor], ...(antes ? { semFornecedor: [falhaFornecedor], semCusto: 1 } : {}) }) }, async page => {
      await aba(page, "buscar");
      await capturar(page, "01-joompro-nao-respondeu", ".results");
      await verificar("JoomPro interrompida explica falha e próximo passo", async () => {
        const t = await texto(page, ".results");
        assert(/JoomPro não respondeu|falha.*JoomPro|JoomPro.*falhou/i.test(t), t);
        assert(/repetir|tente|tentar|conexões|conectar/i.test(t), "faltou próximo passo: " + t);
        assert(!/sem fornecedor na JoomPro|pode não estar no catálogo|não achou candidato/i.test(t), "falha virou ausência no catálogo: " + t);
      });
      await verificar("Tentar novamente prepara a busca sem enviar pedido", async () => {
        const escritasAntes = escritas.length;
        await page.locator("#falhas-fornecedor button").click();
        assert.equal(await page.locator("#kw").inputValue(), "Produto fictício");
        assert(/clique em Buscar/i.test(await texto(page, "#form-msg")));
        assert.equal(escritas.length, escritasAntes);
      });
    });
    await comPagina(browser, { nome: "JoomPro exige conexão", dados: dados({ falhasFornecedor: [Object.assign({}, falhaFornecedor, { acao: "conectar-joompro", motivo: "A JoomPro não autorizou a consulta. Confira a conexão da JoomPro e repita a busca." })] }) }, async page => {
      await verificar("ação de conexão abre a aba sem iniciar login", async () => {
        const t = await texto(page, "#falhas-fornecedor");
        assert(/JoomPro não autorizou a consulta/.test(t), t);
        assert(!/JoomPro não respondeu/.test(t), t);
        const escritasAntes = escritas.length;
        await page.locator("#falhas-fornecedor button").click();
        assert.equal(await page.locator('.nav__aba[data-aba="conexoes"]').getAttribute("aria-current"), "page");
        await aquietar(page);
        assert.equal(escritas.length, escritasAntes);
      });
    });
    await comPagina(browser, { nome: "anúncio sem foto", dados: dados({ falhasFornecedor: [Object.assign({}, falhaFornecedor, { origem: "anuncio", acao: "informar-foto", motivo: "O anúncio está sem foto para consultar a JoomPro. Faça uma busca por foto." })] }) }, async page => {
      await verificar("Buscar por outra foto prepara envio de imagem sem repetir palavra nem enviar pedido", async () => {
        const escritasAntes = escritas.length;
        await page.locator("#kw").fill("palavra anterior");
        await page.locator("#falhas-fornecedor button").click();
        assert.equal(await page.locator("#kw").inputValue(), "");
        assert.equal(await page.evaluate(() => document.activeElement.id), "drop");
        assert(/Envie outra foto do produto e clique em Buscar/.test(await texto(page, "#form-msg")));
        assert.equal(escritas.length, escritasAntes);
      });
    });
    await comPagina(browser, { nome: "cortes e falhas sem duplicação", dados: dados({ falhasFornecedor: [falhaFornecedor, Object.assign({}, falhaFornecedor, { id: "MLB000002", estado: "parcial", temFornecedor: true })], semCusto: 2, ocultadosSemMargem: 3, ocultadosVisaoReprovou: 4 }) }, async page => {
      await verificar("resultado vazio explica cortes e conta somente falhas sem fornecedor como ocultadas", async () => {
        const t = await texto(page, ".results .blank");
        assert(/1 com falha na consulta de fornecedores/.test(t), t);
        assert(!/2 com falha na consulta de fornecedores/.test(t), t);
        assert(/2 sem fornecedor na JoomPro/.test(t), t);
        assert(/3 abaixo de 25% de margem/.test(t), t);
        assert(/4 em que a foto do fornecedor não confere/.test(t), t);
      });
    });
    const barato = produto(medida(300));
    barato.venda.preco = 43.90;
    barato.custo.fornecedores = [{ nome: "Fornecedor fictício", valor: 1, custoEfetivo: 1, moqUn: 1, moqValor: 1, multiplicador: 1, entrega: 1, imagem: "", visaoMatch: true, quantidade: { aConfirmar: null }, conferencia: { veredito: "aprovado" } }];
    const fotoParcial = JSON.parse(JSON.stringify(barato));
    fotoParcial.custo.coleta = { estado: "parcial", origem: "anuncio", acao: "informar-foto", motivo: "Não foi possível carregar uma foto do anúncio para a consulta. Faça uma busca por foto." };
    const falhaFoto = Object.assign({}, falhaFornecedor, fotoParcial.custo.coleta, { temFornecedor: true });
    await comPagina(browser, { nome: "foto do anúncio parcial", dados: dados({ achados: [fotoParcial], falhasFornecedor: [falhaFoto] }) }, async page => {
      await verificar("foto parcial preserva fornecedor e atribui falha à foto no card", async () => {
        assert.equal(await page.locator(".card").count(), 1, "fornecedor válido desapareceu do painel");
        assert.equal(await page.locator(".card .analise__chips .chip").filter({ hasText: "margem de contribuição" }).count(), 1);
        const t = await texto(page, ".card");
        assert(/não foi possível carregar uma foto do anúncio para a consulta/i.test(t), t);
        assert(!/JoomPro não respondeu|sem a foto/i.test(t), "causa errada no card: " + t);
      });
      await verificar("foto parcial também mantém causa correta no aviso global", async () => {
        const t = await texto(page, "#falhas-fornecedor");
        assert(/não foi possível carregar uma foto do anúncio para a consulta/i.test(t), t);
        assert(/fornecedores já lidos foram preservados/i.test(t), t);
        assert(!/JoomPro não respondeu|sem a foto/i.test(t), "causa errada no aviso global: " + t);
      });
    });
    for (const tipo of ["custos", "pesos"]) for (const falhou of [false, true]) {
      const produtoCorrida = JSON.parse(JSON.stringify(barato));
      if (tipo === "pesos" && !falhou) produtoCorrida.venda.preco = 129.90;
      const arquivado = { id: produtoCorrida.id, nome: produtoCorrida.nome, quando, precoVenda: produtoCorrida.venda.preco, destaque: produtoCorrida.custo.fornecedores[0], fornecedores: 1 };
      const rota = "/api/" + tipo;
      await comPagina(browser, { nome: "corrida custos e pesos no histórico", pendente: true, dados: dados({ achados: [produtoCorrida] }), respostas: { [rota]: { pendente: true }, "/api/base/busca": { body: { produtos: [arquivado] } } } }, async (page, cenario) => {
        await page.waitForFunction(tipo => !document.getElementById(tipo === "pesos" ? "custos-salvar" : "regras-salvar").disabled, tipo);
        await aba(page, "historico");
        await page.locator("#aba-buscas").click();
        await page.locator(".hist__abrirbusca").click();
        const margemHistorica = page.locator("#hist-produtos .analise__chips .chip").filter({ hasText: "margem de contribuição" });
        await margemHistorica.waitFor();
        const anterior = await margemHistorica.innerText();
        const respostaRetida = cenario.retidas.find(p => p.rota === rota);
        assert(respostaRetida, "a resposta que deve chegar atrasada não ficou retida: " + rota);
        const confirmada = tipo === "custos" ? Object.assign({}, custos, { impostoPct: 17 }) : { [produtoCorrida.id]: 2 };
        resposta(respostaRetida.res, falhou ? { status: 503, body: { erro: "falha de leitura inventada" } } : { body: confirmada });
        await aquietar(page);
        await verificar(tipo + " atrasado " + (falhou ? "com falha" : "confirmado") + " repinta card já aberto no Histórico", async () => {
          if (falhou) {
            assert(!/chip--ok/.test(await margemHistorica.getAttribute("class")), "Histórico manteve aprovação após falha");
            assert(/Margem a confirmar: não foi possível carregar seus custos ou pesos/i.test(await texto(page, "#hist-produtos")), "Histórico não recebeu o aviso da falha");
          } else {
            assert.notEqual(await margemHistorica.innerText(), anterior, "Histórico manteve o número anterior à resposta");
          }
          const margemAtual = page.locator(".results .analise__chips .chip").filter({ hasText: "margem de contribuição" });
          assert.equal(await margemHistorica.innerText(), await margemAtual.innerText(), "Histórico e Buscar usam contas diferentes após a resposta");
        });
      });
    }
    for (const falhou of [false, true]) {
      await comPagina(browser, { nome: "peso de produto barato " + falhou, dados: dados({ achados: [barato] }), respostas: falhou ? { "/api/pesos": falhas[0][1] } : {} }, async page => {
        await verificar(falhou ? "falha de pesos mantém margem a confirmar mesmo abaixo do frete grátis" : "controle: produto barato confirmado pode exibir margem aprovada", async () => {
          const margem = page.locator(".analise__chips .chip").filter({ hasText: "margem de contribuição" });
          assert.equal(await margem.count(), 1, "fixture precisa desenhar um card com margem");
          if (falhou) {
            assert(!/chip--ok/.test(await margem.getAttribute("class")), "margem ficou verde sem carregar pesos");
            assert(/Margem a confirmar: não foi possível carregar seus custos ou pesos/i.test(await texto(page, ".card")));
          } else assert(/chip--ok/.test(await margem.getAttribute("class")), "controle sem falha não ficou verde");
        });
      });
    }
    await comPagina(browser, { nome: "recuperação", respostas: { "/api/historico": falhas[0][1], "/api/custos": falhas[0][1], "/api/regras": falhas[0][1], "/api/conexoes": falhas[0][1] } }, async (page, cenario) => {
      cenario.respostas = {};
      await page.reload({ waitUntil: "load" });
      await aquietar(page);
      await verificar("recarregar após recuperação limpa falhas e mostra dados confirmados", async () => {
        assert(!await page.locator("#custos-salvar").isDisabled());
        assert(!await page.locator("#regras-salvar").isDisabled());
        assert(/1 busca/.test(await texto(page, "#hist-meta")));
        assert(!/não conseguiu|não foi possível|falha/i.test(await texto(page, "#conex-meta")));
      });
    });
    const falhaResumo = { erro: "O resumo do histórico não pôde ser lido.", codigo: "BASE_INCOMPLETA", arquivo: "fixture/base.jsonl", orientacao: "Peça ao agente que recupere a leitura do histórico, preservando seus dados." };
    await comPagina(browser, { nome: "exclusão confirmada com atualização indisponível", postSimulados: { "/api/base/excluir": { body: { ok: true, registro: { tipo: "busca", quando }, resumo: null, aviso: falhaResumo } } } }, async (page, cenario) => {
      await aba(page, "historico");
      await page.locator("#aba-buscas").click();
      cenario.respostas["/api/historico"] = { status: 503, body: falhaResumo };
      await page.locator(".hist__excluir").click();
      await aquietar(page);
      await verificar("exclusão gravada continua confirmada quando o resumo e a atualização falham", async () => {
        const t = await texto(page, "#hist-filtroaviso");
        assert(/saiu do histórico|exclusão(?: foi)? (?:confirmada|gravada)|exclu[ií]d[ao]/i.test(t), t);
        assert(/não.*(?:atualiz|recarreg|carreg|ler|lido)|(?:atualização|resumo).*falh/i.test(t), t);
        assert(!/não consegui excluir|não foi possível excluir/i.test(t), t);
        assert(await page.locator("#hist-desfazer").isVisible(), "a ação confirmada perdeu a opção de desfazer");
        assert.equal(cenario.posts.length, 1);
        assert.equal(cenario.posts[0].corpo.tipo, "busca");
        assert.equal(cenario.posts[0].corpo.quando, quando);
      });
      await page.locator("#hist-desfazer").click();
      await aquietar(page);
      await verificar("restauração gravada também não vira falha de escrita por erro ao atualizar", async () => {
        const t = await texto(page, "#hist-filtroaviso");
        assert(/restaurad[ao]|restauração(?: foi)? (?:confirmada|gravada)|voltou ao histórico|exclusão desfeita/i.test(t), t);
        assert(/não.*(?:atualiz|recarreg|carreg|ler|lido)|(?:atualização|resumo).*falh/i.test(t), t);
        assert(!/não consegui desfazer|não foi possível desfazer/i.test(t), t);
        assert.equal(cenario.posts.length, 2);
        assert.equal(cenario.posts[1].corpo.desfazer, true);
      });
    });
    if (cenarioEscolhido) await verificar("cenário solicitado foi executado", () => assert(cenariosExecutados > 0, "cenário inexistente: " + cenarioEscolhido));
    await verificar("nenhuma escrita fora das respostas simuladas ou requisição externa durante os testes", () => {
      assert.deepStrictEqual(escritas, []);
      assert.deepStrictEqual(requisicoesExternas, []);
    });
  } catch (e) {
    resultados.push({ nome: "execução completa da regressão", passou: false, erro: e.stack });
    throw e;
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
    const falharam = resultados.filter(r => !r.passou).length;
    if (evidencias) fs.writeFileSync(path.join(evidencias, "resultado.json"), JSON.stringify({ largura: 1366, offline: true, fonte, cenarioEscolhido, cenariosExecutados, resultados, capturas, falharam, escritas, postsSimulados, requisicoesExternas }, null, 2));
    console.log(resultados.length + " verificações, " + falharam + " falhas." + (evidencias ? " Evidências: " + evidencias : " Sem artefatos persistentes; use --evidencias para capturar."));
    if (falharam) process.exitCode = 1;
  }
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
