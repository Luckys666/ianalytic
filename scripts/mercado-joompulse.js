/* ============================================================
   mercado-joompulse.js — monta pre-analise/mercado-joompulse.json
   SEM gastar token de agente

   Antes, o agente consultava o MCP da Joom Pulse e transcrevia o
   resultado no arquivo (10-15k tokens por nicho). Este script fala
   o protocolo MCP direto com o endpoint da JoomPulse (nucleo/links.js) reusando o
   token OAuth que o Claude Code guarda na máquina
   (~/.claude/.credentials.json → mcpOAuth → joompulse|...), no
   mesmo espírito do meli-auth.js com o token do Mercado Livre.

   O token JAMAIS é impresso; o arquivo de credenciais JAMAIS entra
   em commit (fica no home, fora do repositório). Token expirado?
   Abra o Claude Code e use o MCP joompulse uma vez — ele renova.

   Uso:
       node scripts/mercado-joompulse.js "<palavra-chave>" \
         --contem "eixo flex,chicote" --contem2 "retifica,dremel,micro"

   --contem/--contem2: grupos de filtro do nome do produto (OR dentro
   do grupo, E entre grupos). Sem --contem, usa a palavra-chave inteira.
   Faz as consultas em lote documentadas em docs/regras/pre-analise.md §7
   (produtos+líderes, keywords, ficha da categoria, série mensal,
   flags dos líderes, top vendedores) e grava o contrato completo.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var Links = require("../nucleo/links.js");

var RAIZ = path.join(__dirname, "..");
var SAIDA = path.join(RAIZ, "dados", "pre-analise", "mercado-joompulse.json");
var URL_MCP = Links.hostApi("joompulse") + "/mcp";

/* ---------------- token: cofre do Claude + renovação própria ----------------
   Ordem: cache próprio (se fresco) → cofre do Claude (se fresco) → renova e
   grava SÓ no cache próprio (~/.joompulse-script-token.json). O arquivo do
   Claude nunca é alterado.

   QUAL REFRESH TOKEN USAR — e por que a resposta óbvia estava errada.
   A JoomPulse ROTACIONA refresh tokens: cada renovação invalida o anterior.
   Este cabeçalho sempre prometeu usar "o mais novo disponível", e o código
   fazia `(cache && cache.refreshToken) || cofre.refreshToken` — o do cache,
   sempre, sem comparar idade com nada.

   Em 26/08/2026 isso trancou a busca por foto de vez. O cache guardava um
   refresh de 17 dias antes, morto pela rotação; o cofre tinha um recém-criado
   por uma reautenticação de minutos atrás. O script tentava o morto, levava
   HTTP 400, e mandava "abra o Claude Code e use o MCP uma vez" — que era
   exatamente o que o Lucas ACABARA de fazer. Reautenticar não resolvia nada,
   porque o token novo nunca chegava a ser tentado.

   Agora os dois entram numa fila, do mais novo para o mais velho, e a
   renovação só desiste depois de tentar todos. Rotação é imprevisível: quem
   sabe se um refresh ainda vale é o servidor, e perguntar custa uma requisição. */

var PulseCubo = require("../nucleo/pulse-cubo.js");

/* QUAL DAS DUAS PORTAS DO CUBO USAR.
   A sessão vem primeiro porque é a credencial que este projeto cria sozinho
   (`conectar-joompulse.js --login`) e que não depende de nenhum outro
   programa estar de pé. O MCP fica como reserva: em máquina que ainda não
   logou na JoomPulse pelo navegador ele é o único caminho, e continuar
   funcionando ali é o que torna esta troca segura.

   `env` entra por parâmetro para a trava exercitar a decisão sem mexer no
   ambiente do processo. */
function escolherFonte(env) {
  env = env || {};
  var forcado = String(env.JOOM_CUBO || "").toLowerCase();
  if (forcado === "mcp" || forcado === "sessao") return forcado;
  return env.temSessao ? "sessao" : "mcp";
}

var CACHE_TOKEN = path.join(os.homedir(), ".joompulse-script-token.json");

function lerJsonSeguro(p) {
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; }
}

function entradaDoCofre() {
  var p = path.join(os.homedir(), ".claude", ".credentials.json");
  var cred = lerJsonSeguro(p);
  if (!cred) throw new Error("não achei " + p + " — o Claude Code desta máquina já logou no MCP joompulse?");
  var chaves = Object.keys(cred.mcpOAuth || {}).filter(function (k) { return k.indexOf("joompulse") === 0; });
  if (!chaves.length) throw new Error("sem entrada joompulse no cofre — abra o Claude Code e use o MCP uma vez");
  return cred.mcpOAuth[chaves[0]] || {};
}

function fresco(tk) {
  return tk && tk.accessToken && tk.expiresAt && Date.now() < Number(tk.expiresAt) - 60000;
}

/* SEM DATA NÃO É SEM VALOR.
   `fresco()` exige `expiresAt`, e o cofre do Claude Code nem sempre grava um:
   a entrada joompulse tem serverUrl, accessToken, clientId, scope e issuer, e
   a validade aparece ou não conforme o fluxo que a escreveu. Tratar a ausência
   como "expirado" mandava o script renovar um token que podia estar ótimo.

   E renovar com o quê? O cofre NÃO TEM refreshToken — nenhuma das entradas
   tem. A renovação sempre dependeu do refresh que o próprio script guardou de
   uma renovação anterior; quando esse morre na rotação, não há de onde tirar
   outro, e o script desistia sem nunca ter tentado o token que estava ali.

   Quem sabe se um token vale é o servidor. Então usa-se o que existe, e o 401
   decide. */
function utilizavel(tk) {
  return !!(tk && tk.accessToken &&
    (!tk.expiresAt || Date.now() < Number(tk.expiresAt) - 60000));
}

async function descobrirTokenEndpoint(serverUrl) {
  var origem = new URL(serverUrl || URL_MCP).origin;
  try {
    var r1 = await fetch(origem + "/.well-known/oauth-authorization-server", { signal: AbortSignal.timeout(15000) });
    if (r1.ok) { var j1 = await r1.json(); if (j1.token_endpoint) return j1.token_endpoint; }
  } catch (e) { /* tenta o próximo */ }
  try {
    var r2 = await fetch(origem + "/.well-known/oauth-protected-resource", { signal: AbortSignal.timeout(15000) });
    if (r2.ok) {
      var j2 = await r2.json();
      var auth = (j2.authorization_servers || [])[0];
      if (auth) {
        var r3 = await fetch(new URL(auth).origin + "/.well-known/oauth-authorization-server" +
          (new URL(auth).pathname !== "/" ? new URL(auth).pathname : ""), { signal: AbortSignal.timeout(15000) });
        if (r3.ok) { var j3 = await r3.json(); if (j3.token_endpoint) return j3.token_endpoint; }
      }
    }
  } catch (e) { /* cai no chute */ }
  return origem + "/oauth/token";
}

/* Os refresh tokens que esta máquina conhece, do mais novo para o mais velho.
   `expiresAt` serve de relógio: é gravado junto com o token e diz qual entrada
   foi escrita por último. Iguais entram uma vez só — tentar o mesmo token duas
   vezes é gastar uma requisição para receber o mesmo 400. */
function refreshDisponiveis(cofre, cache) {
  var fila = [];
  function juntar(origem, token, quando) {
    if (!token) return;
    if (fila.some(function (x) { return x.token === token; })) return;
    fila.push({ origem: origem, token: token, quando: Number(quando) || 0 });
  }
  juntar("cofre do Claude", cofre && cofre.refreshToken, cofre && cofre.expiresAt);
  juntar("cache do script", cache && cache.refreshToken, cache && cache.expiresAt);
  return fila.sort(function (a, b) { return b.quando - a.quando; });
}

async function trocarRefresh(endpoint, cofre, candidato) {
  var corpo = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: candidato.token,
    client_id: cofre.clientId
  });
  var res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: corpo.toString(),
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) {
    throw new Error("HTTP " + res.status + " com o refresh do " + candidato.origem);
  }
  var novo = await res.json();
  if (!novo.access_token) throw new Error("renovação sem access_token na resposta");
  var tk = {
    accessToken: novo.access_token,
    refreshToken: novo.refresh_token || candidato.token,
    expiresAt: Date.now() + ((novo.expires_in || 3600) * 1000)
  };
  try { fs.writeFileSync(CACHE_TOKEN, JSON.stringify(tk, null, 2)); } catch (e) { /* cache é otimização */ }
  return tk.accessToken;
}

async function renovarToken(cofre, cache) {
  var fila = refreshDisponiveis(cofre, cache);
  if (!fila.length) throw new Error("sem refreshToken disponível — abra o Claude Code e use o MCP uma vez");
  var endpoint = await descobrirTokenEndpoint(cofre.serverUrl);

  var recusas = [];
  for (var i = 0; i < fila.length; i++) {
    try {
      return await trocarRefresh(endpoint, cofre, fila[i]);
    } catch (e) {
      recusas.push(e.message);
    }
  }

  /* Só aqui a instrução de reautenticar é honesta: TODOS os refresh conhecidos
     foram recusados. Antes ela saía na primeira recusa, e mandava repetir um
     login que já tinha sido feito. */
  /* Por que reautenticar resolve, se o cofre não guarda refreshToken: usar o
     MCP no Claude Code reescreve o `accessToken` do cofre, e é ELE que este
     script passa a usar. Não é o refresh que volta — é o access. */
  throw new Error("renovação do token falhou em " + endpoint + " · " +
    (recusas.join(" · ") || "nenhum refresh token guardado nesta máquina") +
    " — abra o Claude Code e use o MCP joompulse uma vez: isso reescreve o token do cofre, que é o que este script lê");
}

async function pegarToken(forcarRenovacao) {
  var cache = lerJsonSeguro(CACHE_TOKEN);
  var cofre = entradaDoCofre();

  if (!forcarRenovacao) {
    /* com validade declarada e dentro dela: o caminho normal */
    if (fresco(cache)) return cache.accessToken;
    if (fresco(cofre)) return cofre.accessToken;

    /* SEM validade declarada: tenta assim mesmo. O cofre vem primeiro porque é
       ele que o Claude Code reescreve quando você usa o MCP — é o mais novo
       por construção. */
    if (utilizavel(cofre)) return cofre.accessToken;
    if (utilizavel(cache)) return cache.accessToken;
  }

  console.log("renovando o token da Joom Pulse...");
  return renovarToken(cofre, cache);
}

/* ---------------- cliente MCP (Streamable HTTP) ---------------- */

var TOKEN = null;
var SESSAO = null;
var SEQ = 0;
/* uma renovação por execução: a segunda recusa não é problema de token */
var jaRenovou = false;

function extrairJson(texto, contentType) {
  if ((contentType || "").indexOf("text/event-stream") >= 0) {
    /* resposta em SSE: junta os campos data: e pega o último JSON válido */
    var ultimo = null;
    texto.split(/\r?\n/).forEach(function (linha) {
      if (linha.indexOf("data:") === 0) {
        try { ultimo = JSON.parse(linha.slice(5).trim()); } catch (e) { /* frame parcial */ }
      }
    });
    return ultimo;
  }
  return JSON.parse(texto);
}

async function rpc(metodo, params, ehNotificacao) {
  var corpo = { jsonrpc: "2.0", method: metodo };
  if (!ehNotificacao) corpo.id = ++SEQ;
  if (params) corpo.params = params;
  var headers = {
    "Authorization": "Bearer " + TOKEN,
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
    "MCP-Protocol-Version": "2025-06-18"
  };
  if (SESSAO) headers["Mcp-Session-Id"] = SESSAO;
  var res = await fetch(URL_MCP, {
    method: "POST", headers: headers, body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(60000)
  });
  var sess = res.headers.get("mcp-session-id");
  if (sess) SESSAO = sess;
  if (res.status === 401 || res.status === 403) {
    /* O 401 É A RESPOSTA, NÃO O FIM.
       Antes daqui saía direto um erro pedindo reautenticação — inclusive
       quando havia um refresh guardado que resolveria sozinho. Como agora o
       token é usado sem validade declarada, o 401 passou a ser o teste de
       verdade: ele diz que aquele token não presta, e é o momento certo de
       renovar. Uma vez só: se o token recém-renovado também for recusado, o
       problema não é o token, e insistir vira laço. */
    if (!jaRenovou) {
      jaRenovou = true;
      SESSAO = null;   /* sessão MCP morre junto com o token recusado */
      try {
        TOKEN = await pegarToken(true);
        return rpc(metodo, params, ehNotificacao);
      } catch (e) {
        throw new Error("MCP joompulse recusou o token (HTTP " + res.status +
          ") e a renovação falhou: " + e.message);
      }
    }
    throw new Error("MCP joompulse recusou o token (HTTP " + res.status +
      ") mesmo depois de renovar — abra o Claude Code e use o MCP uma vez para reautenticar");
  }
  if (ehNotificacao) { await res.text(); return null; }
  if (!res.ok) throw new Error("MCP " + metodo + " → HTTP " + res.status + ": " + (await res.text()).slice(0, 200));
  var j = extrairJson(await res.text(), res.headers.get("content-type"));
  if (!j) throw new Error("MCP " + metodo + " → resposta vazia/ilegível");
  if (j.error) throw new Error("MCP " + metodo + " → " + (j.error.message || JSON.stringify(j.error)));
  return j.result;
}

async function conectar() {
  /* PELA SESSÃO NÃO HÁ O QUE CONECTAR.
     O `modo-foto.js` e o `buscar.js` chamam `Pulse.conectar()` antes de
     `Pulse.consultarBruto()` — é a ponte que os dois usam desde sempre. Se
     `conectar()` insistir no handshake do MCP, ele busca o token do cofre e
     falha ali mesmo, ANTES de a consulta chegar a escolher a porta: a busca
     morre pedindo reautenticação sem nunca ter tentado a sessão que está em
     disco, funcionando.

     Foi exatamente o que aconteceu no primeiro teste de ponta a ponta depois
     de a sessão virar a porta preferida — os 6 passos do mercado-joompulse
     rodavam por ela, e a busca por foto continuava parando no MCP. */
  if (escolherFonte({ temSessao: PulseCubo.temSessao(), JOOM_CUBO: process.env.JOOM_CUBO }) === "sessao") {
    return;
  }
  TOKEN = await pegarToken();
  await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "joom-pulse-pre-analise", version: "1.0" }
  });
  await rpc("notifications/initialized", {}, true);
}

/* O nome da ferramenta mudou quando a JoomPulse passou a cobrir Shopee além do
   Mercado Livre: `query_cubejs` virou `query_cubejs_meli` (e nasceu um
   `_shopee`). Instalação antiga ainda responde ao nome velho, então tentamos o
   novo e caímos no antigo — sem isso, todo script que fala com o MCP morre com
   "unknown tool" e parece problema de token, que é o diagnóstico errado. */
var NOME_TOOL = null;

/* O retorno COLUNAR verbatim ({columns, data, totalRows}), que é o que o
   montar-meli-do-mcp.js grava como fila/meli-bruto.json. Separado de
   `consultar` porque converter para objetos e depois desconverter perderia
   exatamente a forma que o outro script valida. */
async function consultarBruto(query) {
  /* A PORTA SE ESCOLHE AQUI, e não em quem chama: esta é a única função do
     arquivo que fala com o cubo, e as duas fontes devolvem o mesmo formato
     colunar (a tradução mora no nucleo/pulse-cubo.js). Quem chama —
     pre-analise.js, modo-foto.js, montar-meli-do-mcp.js — não muda. */
  var fonte = escolherFonte({
    temSessao: PulseCubo.temSessao(),
    JOOM_CUBO: process.env.JOOM_CUBO
  });

  if (fonte === "sessao") {
    /* SEM "se falhar, cai para o MCP".
       A sessão caída tem conserto próprio e conhecido (--login), e a mensagem
       do pulse-cubo.js diz qual é. Trocar de porta em silêncio esconderia
       justamente o que precisa ser consertado — e mandaria a busca para a
       porta de onde viemos, a que parava três vezes por noite. */
    return PulseCubo.consultar(query);
  }

  var nomes = NOME_TOOL ? [NOME_TOOL] : ["query_cubejs_meli", "query_cubejs"];
  var r = null, erroFinal = null;

  for (var i = 0; i < nomes.length; i++) {
    try {
      r = await rpc("tools/call", { name: nomes[i], arguments: { query: JSON.stringify(query) } });
      NOME_TOOL = nomes[i];
      break;
    } catch (e) {
      erroFinal = e;
      if (!/unknown tool/i.test(String(e && e.message))) throw e;
    }
  }
  if (!r) throw erroFinal || new Error("nenhuma ferramenta de consulta disponível no MCP");
  if (r.isError) throw new Error(NOME_TOOL + " devolveu erro: " + JSON.stringify(r.content).slice(0, 300));
  var texto = (r.content || []).map(function (c) { return c.text || ""; }).join("");
  return JSON.parse(texto);
}

async function consultar(query) {
  var j = await consultarBruto(query);
  /* colunar → array de objetos */
  return (j.data || []).map(function (linha) {
    var o = {};
    j.columns.forEach(function (col, i) { o[col] = linha[i]; });
    return o;
  });
}

/* ---------------- montagem do contrato ---------------- */

function normalizar(s) {
  return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

async function main() {
  var argv = process.argv.slice(2);
  var palavraChave = argv[0] && argv[0].indexOf("--") !== 0 ? argv[0] : null;
  if (!palavraChave) {
    console.error("Uso: node scripts/mercado-joompulse.js \"<palavra-chave>\" [--contem a,b] [--contem2 c,d] [--pasta dir]");
    process.exit(1);
  }
  function flag(nome) {
    var i = argv.indexOf(nome);
    return i >= 0 && argv[i + 1] ? argv[i + 1].split(",").map(function (s) { return s.trim(); }).filter(Boolean) : null;
  }
  var contem = flag("--contem") || [palavraChave];
  var contem2 = flag("--contem2");
  var posPasta = argv.indexOf("--pasta");
  var arquivoSaida = posPasta >= 0 && argv[posPasta + 1]
    ? path.resolve(RAIZ, argv[posPasta + 1], "mercado-joompulse.json")
    : SAIDA;

  /* Dizer QUAL porta está em uso: as duas falham de jeitos diferentes e têm
     consertos diferentes, e um log que não as distingue manda quem depura
     para o caminho errado. Pela sessão não há handshake nenhum — o
     conectar() existe para pegar o token que esta porta não usa. */
  if (escolherFonte({ temSessao: PulseCubo.temSessao(), JOOM_CUBO: process.env.JOOM_CUBO }) === "sessao") {
    console.log("consultando a Joom Pulse pela sessão do navegador (scripts/sessao-pulse.json)...");
  } else {
    console.log("conectando no MCP da Joom Pulse (token do cofre local do Claude)...");
    await conectar();
  }

  /* 1. produtos + líderes numa consulta só (com id e categoria) */
  var filtros = [
    { member: "MercadoProductsWeekly.productName", operator: "contains", values: contem },
    { member: "MercadoProductsWeekly.listingStatus", operator: "equals", values: ["active"] }
  ];
  if (contem2) filtros.splice(1, 0, { member: "MercadoProductsWeekly.productName", operator: "contains", values: contem2 });
  console.log("1/6 produtos do mercado (top 100)...");
  var linhas = await consultar({
    dimensions: ["MercadoProductsWeekly.id", "MercadoProductsWeekly.productName", "MercadoProductsWeekly.categoryId"],
    measures: ["MercadoProductsWeekly.orderCountMax1m", "MercadoProductsWeekly.priceAmountMax"],
    filters: filtros,
    order: [["MercadoProductsWeekly.orderCountMax1m", "desc"]],
    limit: 100
  });
  if (!linhas.length) { console.error("consulta não devolveu produto nenhum — confira os filtros --contem."); process.exit(1); }

  var produtos = linhas.map(function (l) {
    return { nome: l.productName, vendasMes: l.orderCountMax1m, preco: l.priceAmountMax };
  });
  var lideres = linhas.slice(0, 30).map(function (l) {
    return { id: l.id, nome: l.productName, vendasMes: l.orderCountMax1m };
  });

  /* categoria dominante = moda do categoryId nos 30 primeiros */
  var contagem = {};
  linhas.slice(0, 30).forEach(function (l) { if (l.categoryId) contagem[l.categoryId] = (contagem[l.categoryId] || 0) + 1; });
  var categoriaId = Object.keys(contagem).sort(function (a, b) { return contagem[b] - contagem[a]; })[0] || null;
  console.log("   categoria dominante: " + categoriaId);

  /* 2. keywords da categoria */
  console.log("2/6 keywords da categoria...");
  var kw = categoriaId ? await consultar({
    dimensions: ["MlbCategoryKeywords.keyword", "MlbCategoryKeywords.position"],
    measures: ["MlbCategoryKeywords.numProducts"],
    filters: [{ member: "MlbCategoryKeywords.categoryId", operator: "equals", values: [categoriaId] }],
    order: [["MlbCategoryKeywords.position", "asc"]],
    limit: 60
  }) : [];

  /* 3. ficha da categoria */
  console.log("3/6 ficha da categoria...");
  var ficha = categoriaId ? await consultar({
    dimensions: ["MlbCategoriesMonthly.categoryName", "MlbCategoriesMonthly.opportunityLevel",
      "MlbCategoriesMonthly.monopolisationFilter", "MlbCategoriesMonthly.saturationFilter",
      "MlbCategoriesMonthly.seasonality", "MlbCategoriesMonthly.seasonalityHighMonth"],
    measures: ["MlbCategoriesMonthly.orderCount", "MlbCategoriesMonthly.orderGmv",
      "MlbCategoriesMonthly.averageTicket", "MlbCategoriesMonthly.numSellers",
      "MlbCategoriesMonthly.numProducts", "MlbCategoriesMonthly.monopolisation",
      "MlbCategoriesMonthly.percentFullItems", "MlbCategoriesMonthly.currentTrend12m",
      "MlbCategoriesMonthly.currentTrend24m", "MlbCategoriesMonthly.revenuePerSeller1m"],
    filters: [
      { member: "MlbCategoriesMonthly.categoryId", operator: "equals", values: [categoriaId] },
      { member: "MlbCategoriesMonthly.isCurrent", operator: "equals", values: ["true"] }
    ],
    limit: 1
  }) : [];

  /* 4. série mensal (13 meses mais recentes) */
  console.log("4/6 série mensal...");
  var serie = categoriaId ? await consultar({
    dimensions: ["MlbCategoriesMonthly.date"],
    measures: ["MlbCategoriesMonthly.orderCount"],
    filters: [{ member: "MlbCategoriesMonthly.categoryId", operator: "equals", values: [categoriaId] }],
    order: [["MlbCategoriesMonthly.date", "desc"]],
    limit: 13
  }) : [];

  /* 5. flags dos líderes (raio-X) */
  console.log("5/6 flags dos líderes...");
  var ids = lideres.slice(0, 25).map(function (l) { return l.id; });
  var flags = ids.length ? await consultar({
    dimensions: ["MlbProductsSortedByItemId.id", "MlbProductsSortedByItemId.isFull",
      "MlbProductsSortedByItemId.isFreeShipping", "MlbProductsSortedByItemId.catalogProduct",
      "MlbProductsSortedByItemId.sellerMedal", "MlbProductsSortedByItemId.sellerReputation",
      "MlbProductsSortedByItemId.listingType", "MlbProductsSortedByItemId.brand"],
    measures: ["MlbProductsSortedByItemId.numImages", "MlbProductsSortedByItemId.daysInAd",
      "MlbProductsSortedByItemId.priceAmountHistoricMin", "MlbProductsSortedByItemId.priceAmountHistoricMax",
      "MlbProductsSortedByItemId.numBuyBoxSellers"],
    filters: [{ member: "MlbProductsSortedByItemId.id", operator: "equals", values: ids }],
    limit: 40
  }) : [];

  /* 6. top vendedores da categoria */
  console.log("6/6 top vendedores...");
  var vendedores = categoriaId ? await consultar({
    dimensions: ["MlbShopCategory.shopName", "MlbShopCategory.shopMedal", "MlbShopCategory.shopReputation"],
    measures: ["MlbShopCategory.categoryRevenue1m", "MlbShopCategory.categorySales1m",
      "MlbShopCategory.categoryListingsCount", "MlbShopCategory.shopCancelRate"],
    filters: [{ member: "MlbShopCategory.categoryId", operator: "equals", values: [categoriaId] }],
    order: [["MlbShopCategory.categoryRevenue1m", "desc"]],
    limit: 10
  }) : [];

  /* ---------------- gravação no contrato ---------------- */

  var f = ficha[0] || null;
  var categoria = null;
  if (f) {
    categoria = {
      id: categoriaId,
      nome: f.categoryName,
      oportunidadeJoom: f.opportunityLevel,
      monopolizacao: f.monopolisation != null ? Math.round(f.monopolisation * 10000) / 10000 : null,
      monopolizacaoNivel: f.monopolisationFilter,
      saturacao: f.saturationFilter,
      sazonalidade: f.seasonality,
      mesesAlta: (function () { try { return JSON.parse(f.seasonalityHighMonth || "[]"); } catch (e) { return []; } })(),
      pedidosMes: f.orderCount,
      gmvMes: Math.round(f.orderGmv),
      ticketMedio: Math.round(f.averageTicket * 100) / 100,
      vendedores: f.numSellers,
      produtos: f.numProducts,
      receitaPorVendedorMes: Math.round(f.revenuePerSeller1m * 100) / 100,
      pctAnunciosFull: f.percentFullItems != null ? Math.round(f.percentFullItems * 10000) / 10000 : null,
      tendencia12m: f.currentTrend12m,
      tendencia24m: f.currentTrend24m,
      serieMensal: serie.slice().reverse().map(function (m) {
        return { mes: String(m.date).slice(0, 7), pedidos: m.orderCount };
      })
    };
  }

  var lideresDetalhe = {};
  flags.forEach(function (d) {
    lideresDetalhe[d.id] = {
      full: d.isFull, freteGratis: d.isFreeShipping, catalogo: d.catalogProduct,
      medalha: d.sellerMedal, reputacao: d.sellerReputation, tipoAnuncio: d.listingType,
      marca: d.brand, fotos: d.numImages, diasNoAr: d.daysInAd,
      precoMin: d.priceAmountHistoricMin, precoMax: d.priceAmountHistoricMax,
      vendedoresBuyBox: d.numBuyBoxSellers
    };
  });

  var saida = {
    geradoEm: new Date().toISOString(),
    palavraChave: palavraChave,
    categoriaPrincipal: categoriaId,
    _nota: "Gerado por scripts/mercado-joompulse.js (protocolo MCP direto, token do cofre local do Claude — zero token de agente). vendasMes é ESTIMATIVA Joom Pulse. Contrato: docs/regras/pre-analise.md §7.",
    consultas: [
      "MercadoProductsWeekly: nome contém [" + contem.join("|") + "]" + (contem2 ? " E [" + contem2.join("|") + "]" : "") + ", ativo, top 100 com id e categoria",
      "MlbCategoryKeywords + MlbCategoriesMonthly (ficha e série) da categoria " + categoriaId,
      "MlbProductsSortedByItemId: flags dos " + Object.keys(lideresDetalhe).length + " líderes",
      "MlbShopCategory: top vendedores"
    ],
    categoria: categoria,
    lideres: lideres,
    lideresDetalhe: lideresDetalhe,
    topVendedores: vendedores.map(function (v) {
      return { nome: v.shopName, medalha: v.shopMedal, receitaMes: Math.round(v.categoryRevenue1m),
        vendasMes: v.categorySales1m, anunciosNaCategoria: v.categoryListingsCount, cancelamentoPct: v.shopCancelRate };
    }),
    produtos: produtos,
    keywordsCategoria: (function () {
      var o = {};
      if (categoriaId && kw.length) {
        o[categoriaId] = kw.map(function (k) {
          return { keyword: k.keyword, posicao: k.position, numProducts: k.numProducts };
        });
      }
      return o;
    })()
  };

  fs.mkdirSync(path.dirname(arquivoSaida), { recursive: true });
  fs.writeFileSync(arquivoSaida, JSON.stringify(saida, null, 2));
  console.log("gravado: " + path.relative(RAIZ, arquivoSaida).replace(/\\/g, "/") + " — " + produtos.length + " produtos · " +
    lideres.length + " líderes (" + Object.keys(lideresDetalhe).length + " com flags) · " +
    kw.length + " keywords · categoria " + (categoria ? categoria.nome : "?"));
  console.log("agora: node scripts/pre-analise.js --mercado 10");
}

/* Só roda a rotina completa quando chamado pela linha de comando. Sem esta
   guarda, `require("./mercado-joompulse.js")` disparava a pré-análise inteira
   como efeito colateral do import — quem quisesse só a conexão com o MCP
   acabava rodando uma busca. */
if (require.main === module) {
  main().catch(function (e) {
    console.error("mercado-joompulse falhou: " + (e && e.message ? e.message : e));
    process.exit(1);
  });
}

/* A ponte para o MCP da JoomPulse é o ativo reusável daqui: token do cofre do
   Claude, renovação própria e a resposta colunar já virada em objetos. */
module.exports = {
  escolherFonte: escolherFonte,
  /* exposto para o scripts/testar-instalacao.js: a ORDEM desta fila é o que
     decide se "reautentique" resolve alguma coisa, e isso se confere sem rede. */
  refreshDisponiveis: refreshDisponiveis,
  conectar: conectar,
  consultar: consultar,
  consultarBruto: consultarBruto,
  pegarToken: pegarToken
};
