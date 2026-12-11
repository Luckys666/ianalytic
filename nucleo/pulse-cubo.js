/* nucleo/pulse-cubo.js — o cubo da Joom Pulse pela sessão do navegador
 *
 * POR QUE ISTO EXISTE
 * Até 27/08/2026 o `scripts/mercado-joompulse.js` consultava o cubo só pelo
 * MCP, com um access token lido do cofre do Claude Code
 * (removido: logins de outros programas não são usados). Medido em
 * 27/08/2026, esse cofre:
 *
 *   · grava `expiresAt: 0` — o script tratava isso como "expirado" e nem
 *     tentava usar o token;
 *   · NÃO guarda `refreshToken` — nenhuma das entradas guarda, então a
 *     renovação sempre dependeu de um refresh que o próprio script tinha
 *     guardado antes, e que morre na primeira rotação;
 *   · chega a ficar com o `accessToken` vazio, porque o Claude Code mantém o
 *     token em memória e não promete persistir nada ali.
 *
 * Resultado prático: numa noite de trabalho a busca parou três vezes pedindo
 * "abra o Claude Code e use o MCP uma vez" — inclusive logo depois de isso ter
 * sido feito.
 *
 * O dashboard consulta o MESMO cubo autenticado pela sessão do navegador, que é
 * credencial que este projeto sabe criar sozinho
 * (`scripts/conectar-joompulse.js --login`) e que já está em disco para a busca
 * por imagem. Uma credencial a menos para manter, e ela não depende de nenhum
 * outro programa estar de pé.
 *
 * O QUE ESTE MÓDULO NÃO FAZ
 * Não decide QUANDO usar a sessão em vez do MCP — quem decide é o
 * `mercado-joompulse.js`, que conhece as duas portas. Aqui só se sabe falar por
 * esta.
 */

var fs = require("fs");
var path = require("path");

var Links = require("./links.js");

var RAIZ = path.join(__dirname, "..");
/* O ARQUIVO DE SESSÃO SAI POR VARIÁVEL pelo mesmo motivo que o JOOM_PULSE_BASE
   logo abaixo: para uma trava poder exercitar o CAMINHO INTEIRO numa máquina
   sem login — o CI, por exemplo. Sem isso o bloco que testa o caminho real era
   pulado em toda máquina sem sessão, e foi assim que os casos de diagnóstico
   do 401/403 quase nasceram sem nunca rodar. Uma trava que só roda na máquina
   de quem a escreveu é uma trava que não existe. */
var SESSAO = process.env.JOOM_PULSE_SESSAO ||
  path.join(RAIZ, "scripts", "sessao-pulse.json");

/* Existe E é legível E tem cookie. Um arquivo truncado pela metade (queda de
   energia no meio da gravação) existe e não serve para nada. */
function temSessao() {
  try {
    var j = JSON.parse(fs.readFileSync(SESSAO, "utf8").replace(/^﻿/, ""));
    return !!(j && j.cookies && j.cookies.length);
  } catch (e) { return false; }
}

/* ATÉ QUANDO ESTA SESSÃO VALE — pergunta que o arquivo responde sozinho.

   `temSessao()` diz que o arquivo existe e tem cookie; isso NÃO é o mesmo que
   dizer que a sessão presta. O cartão de Conexões passou a decidir por ela no
   PR #76 e virou verde para sessão de qualquer idade — a auditoria de 27/08
   mediu 3 de 45 cookies já vencidos nesta máquina, com o cartão dizendo
   "ligado" nas duas linhas e nenhum comando a oferecer.

   O contraste estava no mesmo endpoint: o cartão da JoomPro logo abaixo
   informa a IDADE e avisa "provavelmente caiu" depois de 7 dias. Aqui dá para
   fazer melhor, porque o cookie carrega a própria validade.

   Não afirma que a sessão VALE — para isso existe o `--testar`, que pergunta
   ao servidor. Afirma o que o arquivo permite afirmar, que é bastante: quando
   ele foi gravado e quando o primeiro cookie vence. */
function validade() {
  var j;
  try { j = JSON.parse(fs.readFileSync(SESSAO, "utf8").replace(/^﻿/, "")); }
  catch (e) { return null; }
  if (!j || !j.cookies || !j.cookies.length) return null;

  var agora = Date.now() / 1000;
  /* Cookie de sessão vem com `expires` ausente ou -1: ele morre quando o
     navegador fecha, e num storageState isso não é sinal de nada. */
  var comData = j.cookies.filter(function (c) { return c.expires && c.expires > 0; });
  var vencidos = comData.filter(function (c) { return c.expires < agora; });

  var proximo = null;
  comData.forEach(function (c) {
    if (c.expires >= agora && (proximo == null || c.expires < proximo)) proximo = c.expires;
  });

  var gravadaEm = null;
  try { gravadaEm = fs.statSync(SESSAO).mtimeMs; } catch (e) {}

  return {
    total: j.cookies.length,
    comData: comData.length,
    vencidos: vencidos.length,
    /* o próximo a vencer entre os que ainda valem — é ele que decide quando a
       sessão começa a falhar, não o mais distante */
    proximoVenceEm: proximo != null ? proximo * 1000 : null,
    gravadaEm: gravadaEm
  };
}

/* O MESMO CUBO, DOIS NOMES.
   O MCP e o dashboard expõem o mesmo backend CubeJS, e um punhado de cubos
   aparece com o nome trocado de lado. Medido em 27/08/2026 contra
   `/dashboard/cubejs-api/v1/meta` (40 cubos): o que o projeto chama de
   `MlbShopCategory` — e que o MCP aceita — é `MlbCategoryShop` no dashboard,
   com exatamente as mesmas medidas e dimensões (categoryRevenue1m,
   categorySales1m, shopCancelRate, shopName, shopMedal, shopReputation).

   A tradução mora aqui, e não em quem monta a query, por dois motivos: quem
   monta não deveria saber por qual porta a consulta vai sair, e uma query
   escrita para o MCP tem de continuar valendo se a sessão não existir na
   máquina. Uma tabela pequena e explícita é melhor que dois dialetos.

   Se aparecer um terceiro nome divergente, o sintoma é claro e imediato:
   HTTP 500 dizendo `Cube 'X' not found`. É assim que este aqui foi achado. */
var NOME_NO_DASHBOARD = {
  MlbShopCategory: "MlbCategoryShop"
};

/* Percorre a query trocando o prefixo do cubo onde a tabela manda. Só o
   prefixo: `MlbShopCategory.categoryRevenue1m` vira
   `MlbCategoryShop.categoryRevenue1m`, e o resto do caminho fica intacto. */
function comNomesDoDashboard(valor) {
  if (typeof valor === "string") {
    var p = valor.split(".");
    if (p.length > 1 && NOME_NO_DASHBOARD[p[0]]) {
      return [NOME_NO_DASHBOARD[p[0]]].concat(p.slice(1)).join(".");
    }
    return valor;
  }
  if (Array.isArray(valor)) return valor.map(comNomesDoDashboard);
  if (valor && typeof valor === "object") {
    var saida = {};
    Object.keys(valor).forEach(function (k) { saida[k] = comNomesDoDashboard(valor[k]); });
    return saida;
  }
  return valor;
}

/* O DASHBOARD RESPONDE EM LINHAS DE OBJETO; A ESTEIRA LÊ COLUNAS.
   O formato colunar não é capricho do MCP: é o que o `montar-meli-do-mcp.js` e
   o `montar-meli-foto.js` consomem hoje. Traduzir aqui é o que permite trocar a
   fonte sem tocar em quem consome — e é por isso que a trava
   `scripts/testar-pulse-cubo.js` cobra esta função campo a campo. */
function emColunar(bruta) {
  /* O CUBO EXPLICA O PRÓPRIO ERRO, E JOGÁVAMOS FORA.
     O CubeJS responde falha de consulta com HTTP 200 e `{"error": "..."}` no
     corpo — passa pelo `res.ok()` e pelo JSON.parse, e caía direto no
     "veio HTML, página de login?" abaixo. Três estragos, achados na auditoria
     de 27/08: mandava fazer login quando o problema era outro; descartava a
     única string que o `nucleo/diagnostico.js` procura para reconhecer cubo
     inexistente (`Cube 'X' not found`), tornando aquela entrada inalcançável;
     e transformava o "Continue wait" normal do CubeJS em suspeita de login. */
  if (bruta && bruta.error) {
    throw new Error("o cubo recusou a consulta: " + String(bruta.error).slice(0, 200));
  }

  var r = bruta && bruta.results && bruta.results[0];
  if (!r || !r.query || !Array.isArray(r.data)) {
    throw new Error("resposta do cubo em formato desconhecido — " +
      "veio HTML, erro de proxy ou página de login?");
  }

  var dims = r.query.dimensions || [];
  var meds = r.query.measures || [];
  var chaves = dims.concat(meds);

  /* Um cubo só: o prefixo cai, igual ao MCP ("on a single-cube result the cube
     prefix is removed"). Mais de um: fica, senão duas colunas com o mesmo nome
     final viram uma. */
  var cubos = {};
  chaves.forEach(function (k) {
    var p = String(k).split(".");
    if (p.length > 1) cubos[p[0]] = true;
  });
  var umCuboSo = Object.keys(cubos).length <= 1;

  var columns = chaves.map(function (k) {
    if (!umCuboSo) return k;
    var p = String(k).split(".");
    return p.length > 1 ? p.slice(1).join(".") : k;
  });

  /* MEDIDA É NÚMERO — e este módulo já prometia isso no campo `types` abaixo,
     sem cumprir. O MCP devolvia medida como número; o dashboard devolve como
     TEXTO, e a troca de porta no PR #73 mudou o tipo de tudo que a esteira
     conta e soma, sem mudar uma linha de quem consome.

     O estrago não deu erro em lugar nenhum (auditoria de 27/08):

       · `vendasMes` de 5 anúncios com 1, 0, 0, 0 e 0 vendas virou "010000" —
         `s + a` com texto CONCATENA. Qualquer conta lê dez mil onde havia um;
       · o preço saiu "59" e o `num()` do app.js exige `typeof number`, então
         o bloco de referências de TODO card virou traço, com o dado no
         arquivo;
       · a ordenação por demanda embaralhou: ["12","5"] soma "0125" = 125,
         quando o certo é 17 — e é ela que decide quais produtos vêm primeiro;
       · o peso do vocabulário na pré-análise inflou: log10(1 + "0") dá 1,4
         onde deveria dar 0,4.

     Converte-se AQUI, na fronteira, e não em quem consome: são cinco arquivos
     lendo esta resposta, e a alternativa seria cinco lugares lembrando de
     converter — que é a mesma família do defeito que estamos consertando.

     Dimensão continua texto. Id, título e categoria são texto de verdade, e
     um id que começa com dígito viraria número em silêncio. */
  function medidaComoNumero(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") return v;
    var n = Number(v);
    /* Texto que não é número (uma data, um rótulo) fica como veio: inventar
       NaN aqui seria trocar um dado legível por um que nenhuma conta aceita. */
    return isFinite(n) ? n : v;
  }

  var data = r.data.map(function (linha) {
    return chaves.map(function (k, i) {
      var v = linha[k];
      return i < dims.length ? v : medidaComoNumero(v);
    });
  });

  return {
    columns: columns,
    types: chaves.map(function (k, i) { return i < dims.length ? "string" : "number"; }),
    dimensionCount: dims.length,
    data: data,
    totalRows: data.length,
    lastRefreshTime: r.lastRefreshTime || null
  };
}

/* "CONTINUE WAIT" É O CUBO AINDA CALCULANDO, NÃO RECUSA.
   O CubeJS responde HTTP 200 com `{"error": "Continue wait"}` enquanto a
   consulta não terminou: espera-se e pergunta-se de novo, com teto — sem teto,
   um cubo travado segura a busca para sempre. Até 10/12/2026 só o
   loja-pulse.js fazia isso; o consultar() desistia na primeira resposta, e a
   busca de prova "escova churrasqueira" morreu na hora com "o cubo recusou a
   consulta: Continue wait". A política mora AQUI, numa função só, e os dois
   chamadores a usam: duas cópias do mesmo laço foi o que deixou um sem ele.

   `pedir()` faz UMA ida ao cubo e devolve o JSON já lido (quem chama cuida de
   HTTP e de sessão, que cada um diagnostica do seu jeito). Devolve o JSON da
   primeira resposta que não é "Continue wait"; depois do teto, estoura. */
var TENTATIVAS_ESPERA = 6;
var ESPERA_INICIAL_MS = 1500;

function eContinueWait(j) {
  return !!(j && j.error && /continue wait/i.test(String(j.error)));
}

async function comEspera(pedir, opcoes) {
  opcoes = opcoes || {};
  var tentativas = opcoes.tentativas || TENTATIVAS_ESPERA;
  var espera = opcoes.esperaInicialMs != null ? opcoes.esperaInicialMs : ESPERA_INICIAL_MS;
  var dormir = opcoes.esperar || function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  for (var t = 0; t < tentativas; t++) {
    var j = await pedir();
    if (!eContinueWait(j)) return j;
    if (t + 1 < tentativas) {
      await dormir(espera);
      espera = Math.round(espera * 1.6);
    }
  }
  throw new Error("a Joom Pulse ainda estava calculando os números depois de " +
    tentativas + " tentativas — tente de novo em alguns minutos");
}

/* Uma sessão por chamada: o contexto do playwright-core é barato, e um contexto
   guardado entre chamadas envelhece junto com a sessão em disco — que o
   `conectar-joompulse.js` pode reescrever a qualquer momento. */
async function consultar(query) {
  if (!temSessao()) {
    throw new Error("sem scripts/sessao-pulse.json — rode: node scripts/conectar-joompulse.js --login");
  }
  var { request } = require("playwright-core");
  var ctx = await request.newContext({
    storageState: SESSAO,
    /* O host sai por variável pelo mesmo motivo que JOOM_TRAVA_ARQ e
       JOOM_TAREFAS_DIR: para uma trava poder exercitar o CAMINHO INTEIRO
       contra um servidor local. Sem isso, a única coisa testável era a
       tradução isolada — e foi assim que a trava deste módulo passou verde com
       a tradução removida do único lugar que a aplica (auditoria de 27/08). */
    baseURL: process.env.JOOM_PULSE_BASE || Links.hostApi("joompulse"),
    extraHTTPHeaders: {
      "accept-language": "pt-BR,pt;q=0.9",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
        "(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
    }
  });
  try {
    /* A query sai traduzida; a resposta volta com o nome do dashboard, e a
       tradução de volta acontece no emColunar — que corta o prefixo quando há
       um cubo só. Nos casos de dois cubos o prefixo fica, e aí ele fica com o
       nome do dashboard: aceitável, porque quem lê nome de coluna com prefixo
       está depurando, não montando painel. */
    var json = await comEspera(function () { return umaIda(ctx, query); });
    return emColunar(json);
  } finally {
    try { await ctx.dispose(); } catch (e) { /* já foi */ }
  }
}

/* UMA ida ao cubo: HTTP, sessão e JSON. O "Continue wait" volta como JSON e
   quem decide perguntar de novo é o comEspera(). */
async function umaIda(ctx, query) {
  var res = await ctx.get(Links.cuboDaSessao(comNomesDoDashboard(query)), { timeout: 120000 });

  /* 401/403 tem conserto próprio e conhecido, e dizer qual é o mínimo que se
     deve a quem está esperando uma busca de vários minutos. */
  /* 401 É RECUSA DE SESSÃO. 403 NEM SEMPRE.
     Esta mensagem mandava rodar o `--login` nos dois casos, e em 27/08/2026
     ela me fez pedir a alguém que refizesse um login que estava perfeito: o
     `--testar` respondia "sessão VÁLIDA" no mesmo minuto. O 403 vinha de uma
     consulta com 100 valores num filtro `equals` — a mesma consulta com 50
     passa. Era tamanho de pedido, não credencial.

     Um diagnóstico que aponta a causa errada custa mais que nenhum: ele
     manda a pessoa consertar o que não está quebrado, e esconde o que está.
     Agora o 403 diz as duas hipóteses, com a barata primeiro, e só o 401
     afirma que a sessão caiu. */
  if (res.status() === 401) {
    throw new Error("a sessão da Joom Pulse caiu (HTTP 401) — " +
      "rode: node scripts/conectar-joompulse.js --login");
  }
  if (res.status() === 403) {
    var quantos = 0;
    try {
      (query.filters || []).forEach(function (f) {
        quantos = Math.max(quantos, (f.values || []).length);
      });
    } catch (e) { /* consulta sem filtros: segue com zero */ }
    throw new Error("a Joom Pulse recusou a consulta (HTTP 403)" +
      (quantos >= 100
        ? " — o filtro tem " + quantos + " valores, e acima de ~50 ela recusa; " +
          "divida em lotes menores"
        : " — pode ser tamanho do pedido ou cubo sem permissão; " +
          "confira a sessão com: node scripts/conectar-joompulse.js --testar"));
  }
  if (!res.ok()) {
    throw new Error("cubo respondeu HTTP " + res.status() + ": " +
      (await res.text()).slice(0, 160).replace(/\s+/g, " "));
  }
  /* `res.json()` ESTOURA ANTES DE CHEGAR AO emColunar quando a resposta é
     HTML com HTTP 200 — que é justamente o caso de página de login ou
     proxy no meio, o cenário que a mensagem do emColunar nomeia. Quem
     esperou minutos de busca via um `SyntaxError: Unexpected token '<'`
     cru, em vez do recado que diz o conserto. Achado na auditoria de
     27/08: só resposta JSON válida DE FORMA errada chegava lá. */
  var corpo = await res.text();
  try {
    return JSON.parse(corpo);
  } catch (e) {
    throw new Error("resposta do cubo não é JSON — veio HTML, erro de proxy " +
      "ou página de login? Começa com: " + corpo.slice(0, 80).replace(/\s+/g, " "));
  }
}

module.exports = {
  ARQUIVO_SESSAO: SESSAO,
  temSessao: temSessao,
  validade: validade,
  comNomesDoDashboard: comNomesDoDashboard,
  emColunar: emColunar,
  comEspera: comEspera,
  TENTATIVAS_ESPERA: TENTATIVAS_ESPERA,
  consultar: consultar
};
