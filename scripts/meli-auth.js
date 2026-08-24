/* ============================================================
   meli-auth.js — token OAuth do Mercado Livre para os scripts

   Compartilhado por visitas.js e avaliacoes.js. Reaproveita os
   tokens da integração MCP da máquina (~/.ml-mcp-tokens.json),
   renovando com o MESMO lock do ml-mcp-proxy.mjs — o ML rotaciona
   o refresh_token a cada uso, e dois refresh simultâneos derrubam
   a integração inteira. Alternativa: exportar MELI_TOKEN.

       var meli = require("./meli-auth");
       var res = await meli.chamar("/visits/items?ids=MLB123");
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");

var HOME = os.homedir();
var API = "https://api.mercadolibre.com";
var OAUTH_URL = API + "/oauth/token";
var TOKENS = path.join(HOME, ".ml-mcp-tokens.json");
var CONFIG = path.join(HOME, ".ml-mcp-config.json");
var LOCK = path.join(HOME, ".ml-mcp-refresh.lock");

/* a conta que o próprio usuário conectou, dentro do projeto e fora do git */
var CONTA = path.join(__dirname, "..", "dados", "ml-conta.json");
var LOCK_CONTA = path.join(__dirname, "..", "dados", ".ml-refresh.lock");

var REFRESH_MARGIN_SEC = 1800;
var LOCK_WAIT_MS = 25000;
var LOCK_STALE_MS = 30000;

function dormir(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

function agoraSeg() { return Math.floor(Date.now() / 1000); }

function tokenFresco(tk) {
  if (!tk || !tk.access_token) return false;
  var ttl = tk.expires_in || 21600;
  return (agoraSeg() - (tk.rotated_at_epoch || 0)) < (ttl - REFRESH_MARGIN_SEC);
}

function pegarLock(arq) {
  arq = arq || LOCK;
  try {
    var fd = fs.openSync(arq, "wx");
    fs.writeSync(fd, String(process.pid));
    fs.closeSync(fd);
    return true;
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  var stale = false;
  try {
    var st = fs.statSync(arq);
    var pidMorto = false;
    try {
      var pid = parseInt(String(fs.readFileSync(arq, "utf8")).trim(), 10);
      if (pid && pid !== process.pid) {
        try { process.kill(pid, 0); } catch (e2) { pidMorto = true; }
      }
    } catch (e3) { /* ilegível: decide pela idade */ }
    stale = (Date.now() - st.mtimeMs > LOCK_STALE_MS) || pidMorto;
  } catch (e4) { return false; }
  if (!stale) return false;
  var claim = arq + ".claim." + process.pid;
  try { fs.renameSync(arq, claim); } catch (e5) { return false; }
  try { fs.unlinkSync(claim); } catch (e6) { /* ok */ }
  try {
    var fd2 = fs.openSync(arq, "wx");
    fs.writeSync(fd2, String(process.pid));
    fs.closeSync(fd2);
    return true;
  } catch (e7) { return false; }
}

function soltarLock(arq) { try { fs.unlinkSync(arq || LOCK); } catch (e) { /* ok */ } }

async function gravarTokens(obj) {
  var data = JSON.stringify(obj);
  var tmp = TOKENS + ".tmp." + process.pid;
  fs.writeFileSync(tmp, data, "utf8");
  for (var i = 0; i < 5; i++) {
    try { fs.renameSync(tmp, TOKENS); return; }
    catch (e) {
      if (["EPERM", "EACCES", "EBUSY"].indexOf(e.code) === -1) break;
      await dormir(80 + i * 40);
    }
  }
  /* jamais perder o refresh_token que o ML já rotacionou */
  try { fs.writeFileSync(TOKENS, data, "utf8"); }
  finally { try { fs.unlinkSync(tmp); } catch (e8) { /* ok */ } }
}

async function renovarToken() {
  var cfg = lerJson(CONFIG);
  var tk = lerJson(TOKENS);
  var body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: String(cfg.client_id || "").trim(),
    client_secret: String(cfg.client_secret || "").trim(),
    refresh_token: String(tk.refresh_token || "").trim()
  });
  var res = await fetch(OAUTH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body,
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw new Error("refresh do token falhou (HTTP " + res.status +
    ") — refaça a autorização da integração do Mercado Livre (INSTALAR.md)");
  var nw = await res.json();
  if (!nw.access_token) throw new Error("refresh sem access_token");
  nw.rotated_at_epoch = agoraSeg();
  await gravarTokens(nw);
  return nw.access_token;
}

/* ─── conta conectada pelo próprio usuário (scripts/conectar-ml.js) ───
   Esta é a fonte NORMAL numa instalação distribuída. O caminho de baixo
   (~/.ml-mcp-tokens.json) é a integração MCP da máquina de quem desenvolveu o
   projeto, herdada de outro projeto: existe em uma máquina no mundo. Ficar só
   com ele significava que todo cliente rodava sem demanda medida — e, até a
   correção de hoje no montar-data.js, com o painel vazio por causa disso. */

function temConta() { return fs.existsSync(CONTA); }

/* Conta conectada pelo nosso servidor (conectar-ml.js --simples): aqui não
   existe client_secret nem refresh_token — os dois ficaram lá, que é o único
   lugar onde o secret pode ficar sem ser distribuído. A renovação é um POST
   para o servidor, que faz o refresh contra o ML e devolve só o access_token.
   Efeito colateral bom: a credencial de longo prazo não mora na máquina do
   cliente. Contrato em docs/time/SERVIDOR.md, do repositório de
   desenvolvimento — ele não acompanha o pacote. */
async function renovarPeloServidor(c) {
  var res = await fetch(String(c.servidor).replace(/\/+$/, "") + "/ml/renovar", {
    method: "POST",
    headers: { "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({ pareamento: c.pareamento }),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) {
    throw new Error("a conexão com o Mercado Livre expirou (HTTP " + res.status +
      ") — reconecte com: node scripts/conectar-ml.js --simples");
  }
  var nw = await res.json();
  if (!nw.access_token) throw new Error("o servidor renovou sem access_token");

  var atualizada = Object.assign({}, c, {
    access_token: nw.access_token,
    expires_in: nw.expires_in || 21600,
    rotated_at_epoch: agoraSeg()
  });
  fs.writeFileSync(CONTA, JSON.stringify(atualizada, null, 2), "utf8");
  return nw.access_token;
}

async function renovarConta(c) {
  if (c.via === "servidor") return await renovarPeloServidor(c);

  var body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: String(c.client_id || "").trim(),
    client_secret: String(c.client_secret || "").trim(),
    refresh_token: String(c.refresh_token || "").trim()
  });
  var res = await fetch(OAUTH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body,
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) {
    throw new Error("a conexão com o Mercado Livre expirou (HTTP " + res.status +
      ") — reconecte com: node scripts/conectar-ml.js");
  }
  var nw = await res.json();
  if (!nw.access_token) throw new Error("refresh sem access_token");

  /* O ML rotaciona o refresh_token a cada uso e invalida o anterior. Perder o
     novo aqui custa uma reautorização manual do cliente, então ele é gravado
     junto com o resto do arquivo, nunca por cima só do access_token. */
  var atualizada = Object.assign({}, c, nw, { rotated_at_epoch: agoraSeg() });
  fs.writeFileSync(CONTA, JSON.stringify(atualizada, null, 2), "utf8");
  return nw.access_token;
}

/* Lock próprio: o CLAUDE.md manda rodar visitas.js e avaliacoes.js EM PARALELO,
   e dois refresh simultâneos com o mesmo refresh_token derrubam a conexão. */
async function tokenDaConta(tokenQueFalhou) {
  var c = lerJson(CONTA);
  if (!tokenQueFalhou && tokenFresco(c)) return c.access_token;

  var inicio = Date.now();
  while (true) {
    if (pegarLock(LOCK_CONTA)) {
      try {
        var c2 = lerJson(CONTA);
        if (!tokenQueFalhou && tokenFresco(c2)) return c2.access_token;
        if (tokenQueFalhou && c2.access_token &&
            c2.access_token !== tokenQueFalhou) return c2.access_token;
        return await renovarConta(c2);
      } finally { soltarLock(LOCK_CONTA); }
    }
    if (Date.now() - inicio > LOCK_WAIT_MS) {
      var c3 = lerJson(CONTA);
      if (c3.access_token && c3.access_token !== tokenQueFalhou) return c3.access_token;
      throw new Error("timeout esperando o lock de refresh da conta do Mercado Livre");
    }
    await dormir(300);
    var c4 = lerJson(CONTA);
    if (!tokenQueFalhou && tokenFresco(c4)) return c4.access_token;
  }
}

/* tokenQueFalhou: no retry pós-401 só serve um token DIFERENTE do
   que acabou de falhar — renovado por nós ou por outra instância */
async function obterToken(tokenQueFalhou) {
  if (process.env.MELI_TOKEN) return process.env.MELI_TOKEN;
  if (temConta()) return await tokenDaConta(tokenQueFalhou);
  if (!fs.existsSync(TOKENS)) {
    throw new Error("conta do Mercado Livre não conectada — " +
      "conecte com: node scripts/conectar-ml.js (é opcional, e acrescenta a demanda real)");
  }
  var tk = lerJson(TOKENS);
  if (!tokenQueFalhou && tokenFresco(tk)) return tk.access_token;

  var inicio = Date.now();
  while (true) {
    if (pegarLock()) {
      try {
        var t2 = lerJson(TOKENS);
        if (!tokenQueFalhou && tokenFresco(t2)) return t2.access_token;
        if (tokenQueFalhou && t2.access_token &&
            t2.access_token !== tokenQueFalhou) return t2.access_token;
        return await renovarToken();
      } finally { soltarLock(); }
    }
    if (Date.now() - inicio > LOCK_WAIT_MS) {
      var t3 = lerJson(TOKENS); /* outra instância deve ter renovado */
      if (t3.access_token && t3.access_token !== tokenQueFalhou) return t3.access_token;
      throw new Error("timeout esperando o lock de refresh do token");
    }
    await dormir(300);
    var t4 = lerJson(TOKENS);
    if (!tokenQueFalhou && tokenFresco(t4)) return t4.access_token;
    if (tokenQueFalhou && t4.access_token &&
        t4.access_token !== tokenQueFalhou && tokenFresco(t4)) return t4.access_token;
  }
}

async function apiGet(caminho, token) {
  var res = await fetch(API + caminho, {
    headers: { Authorization: "Bearer " + token },
    signal: AbortSignal.timeout(20000)
  });
  if (res.status === 429) { /* rate limit: espera e tenta 1x mais */
    await dormir(2000);
    res = await fetch(API + caminho, {
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(20000)
    });
  }
  return res;
}

var tokenAtual = null;

/* GET autenticado com renovação automática no 401/403 */
async function chamar(caminho) {
  if (!tokenAtual) tokenAtual = await obterToken(null);
  var res = await apiGet(caminho, tokenAtual);
  if (res.status === 401 || res.status === 403) {
    /* 401/403 prova que o token não serve mesmo parecendo fresco */
    tokenAtual = await obterToken(tokenAtual);
    res = await apiGet(caminho, tokenAtual);
  }
  return res;
}

/* disponível = dá para medir demanda nesta máquina. Quem consome isso são o
   visitas.js e o avaliacoes.js, para pular limpo em vez de estourar: a conta do
   ML é opcional, e recurso opcional que falta não derruba a esteira. */
function disponivel() {
  return !!(process.env.MELI_TOKEN || temConta() || fs.existsSync(TOKENS));
}

module.exports = { chamar: chamar, dormir: dormir, disponivel: disponivel, temConta: temConta };
