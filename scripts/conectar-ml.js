/* ============================================================
   conectar-ml.js — liga a SUA conta do Mercado Livre ao painel

   OPCIONAL. Sem isto o painel funciona: ele mostra preço de venda, custo de
   importação e margem. O que a conta do ML acrescenta é a DEMANDA — visitas e
   avaliações por anúncio, que vêm da API oficial e não de estimativa. Com ela o
   painel passa a cortar o que ninguém procura e a ordenar pelo que vende.

       node scripts/conectar-ml.js            # conectar
       node scripts/conectar-ml.js --status   # ver se está conectada
       node scripts/conectar-ml.js --sair     # desconectar e apagar as chaves
       node scripts/conectar-ml.js --pkce     # se o seu app tem PKCE ligado

   POR QUE É VOCÊ QUEM CRIA O APP, E NÃO NÓS
   O Mercado Livre exige o client_secret na troca do código por token, inclusive
   com PKCE ligado (developers.mercadolivre.com.br → Autenticação e Autorização).
   Um app nosso embutido aqui significaria distribuir esse segredo em texto puro
   para todo mundo, e quem pegasse falaria com o ML em nome da nossa aplicação.
   Com o app sendo seu, a chave é sua, o token é seu, e ele não sai desta
   máquina: fica em dados/ml-conta.json, que o git ignora e o servidor local
   recusa servir por HTTP.

   O REDIRECT PRECISA SER HTTPS
   Também é exigência do ML ("é necessário usar o protocolo HTTPS no URI de
   redirecionamento"), então http://localhost não serve. Como este painel é
   local, o caminho aqui é o manual: você autoriza no navegador, o ML manda o
   código para a URL que você cadastrou, e você cola essa URL de volta aqui. O
   código é de uso único e vale poucos minutos.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var crypto = require("crypto");
var readline = require("readline");
var child = require("child_process");

var RAIZ = path.join(__dirname, "..");
var ARQ = path.join(RAIZ, "dados", "ml-conta.json");
var API = "https://api.mercadolibre.com";
var AUTORIZA = "https://auth.mercadolivre.com.br/authorization";
var DEVCENTER = "https://developers.mercadolivre.com.br/devcenter";

var usarPkce = process.argv.indexOf("--pkce") >= 0;

/* ------------------------------------------------------------------ estado */

function lerConta() {
  try { return JSON.parse(fs.readFileSync(ARQ, "utf8")); }
  catch (e) { return null; }
}

function gravarConta(c) {
  fs.mkdirSync(path.dirname(ARQ), { recursive: true });
  fs.writeFileSync(ARQ, JSON.stringify(c, null, 2), "utf8");
  /* 0600 onde o SO respeita. No Windows não faz nada, e tudo bem: a defesa lá
     é a pasta do usuário e o fato de o arquivo não sair da máquina. */
  try { fs.chmodSync(ARQ, 0o600); } catch (e) { /* sistema sem permissão POSIX */ }
}

function perguntar(rl, texto) {
  return new Promise(function (resolve) { rl.question(texto, function (r) { resolve(String(r || "").trim()); }); });
}

function abrirNoNavegador(url) {
  try {
    var cmd = process.platform === "win32" ? "start \"\" \"" + url + "\""
      : process.platform === "darwin" ? "open \"" + url + "\""
      : "xdg-open \"" + url + "\"";
    child.exec(cmd);
    return true;
  } catch (e) { return false; }
}

/* ------------------------------------------------------------------- modos */

async function status() {
  var c = lerConta();
  if (!c) {
    /* Não basta olhar o dados/ml-conta.json: quem desenvolveu o projeto tem a
       integração antiga em ~/.ml-mcp-tokens.json, e dizer "não conectada" numa
       máquina onde a medição funciona manda a pessoa refazer um fluxo à toa. */
    var meli = require("./meli-auth.js");
    if (meli.disponivel()) {
      console.log("conta do Mercado Livre: conectada por OUTRA fonte.");
      console.log("  " + (process.env.MELI_TOKEN
        ? "variável MELI_TOKEN definida no ambiente."
        : "integração antiga da máquina (~/.ml-mcp-tokens.json)."));
      console.log("  Funciona, mas é da máquina e não do projeto. Para conectar a conta");
      console.log("  desta instalação: node scripts/conectar-ml.js");
      return 0;
    }
    console.log("conta do Mercado Livre: NÃO conectada.");
    console.log("  O painel funciona assim mesmo, sem os dados de demanda.");
    console.log("  Para conectar: node scripts/conectar-ml.js");
    return 0;
  }
  console.log("conta do Mercado Livre: conectada.");
  console.log("  user_id: " + c.user_id);
  console.log("  conectada em: " + (c.conectadaEm || "?"));

  /* Vale a pena bater na API: token gravado não é o mesmo que token que
     funciona. Autorização revogada e senha trocada invalidam sem avisar. */
  try {
    var meli = require("./meli-auth.js");
    var r = await meli.chamar("/users/me");
    var j = await r.json();
    console.log("  responde como: " + (j.nickname || j.id));
  } catch (e) {
    console.log("  ⚠ o token não está respondendo: " + e.message);
    console.log("    Reconecte com: node scripts/conectar-ml.js");
    return 1;
  }
  return 0;
}

function sair() {
  if (!lerConta()) { console.log("não havia conta conectada."); return 0; }
  fs.unlinkSync(ARQ);
  console.log("conta desconectada e chaves apagadas de dados/ml-conta.json.");
  console.log("Revogue também a permissão do app na sua conta, se não for usar mais:");
  console.log("  " + DEVCENTER);
  return 0;
}

async function conectar() {
  var rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  console.log("");
  console.log("Conectar a sua conta do Mercado Livre (opcional)");
  console.log("Isso acrescenta demanda real — visitas e avaliações por anúncio.");
  console.log("");
  console.log("1) Crie uma aplicação em " + DEVCENTER);
  console.log("   · escopo de LEITURA basta (o painel não escreve nada na sua conta)");
  console.log("   · marque offline_access, senão a conexão cai a cada 6 horas");
  console.log("   · em URLs de redirecionamento, cadastre uma URL HTTPS sua");
  console.log("     (o ML não aceita http, nem localhost — a URL só recebe o código,");
  console.log("      qualquer página https que você controle serve)");
  console.log("");

  var clientId = await perguntar(rl, "client_id (APP ID): ");
  var clientSecret = await perguntar(rl, "client_secret: ");
  var redirect = await perguntar(rl, "redirect_uri (exatamente como cadastrou): ");

  if (!clientId || !clientSecret || !redirect) {
    console.log("\nfaltou um dos três. Nada foi gravado.");
    rl.close();
    return 1;
  }
  if (!/^https:\/\//i.test(redirect)) {
    console.log("\nO redirect_uri precisa começar com https:// — é exigência do ML.");
    rl.close();
    return 1;
  }

  /* state protege contra resposta que não veio do nosso pedido; o ML não valida
     esse campo, quem valida somos nós. */
  var state = crypto.randomBytes(16).toString("hex");
  var url = AUTORIZA + "?response_type=code" +
    "&client_id=" + encodeURIComponent(clientId) +
    "&redirect_uri=" + encodeURIComponent(redirect) +
    "&state=" + state;

  var verifier = null;
  if (usarPkce) {
    verifier = crypto.randomBytes(32).toString("base64url");
    var challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    url += "&code_challenge=" + challenge + "&code_challenge_method=S256";
  }

  console.log("");
  console.log("2) Autorize nesta URL (abrindo no seu navegador):");
  console.log("");
  console.log("   " + url);
  console.log("");
  abrirNoNavegador(url);

  console.log("3) Depois de autorizar, o navegador vai parar numa página do seu");
  console.log("   redirect_uri com ?code=... no endereço. Copie a URL INTEIRA da");
  console.log("   barra de endereços e cole aqui (o código vale poucos minutos).");
  console.log("");

  var colado = await perguntar(rl, "URL de retorno (ou só o code): ");
  rl.close();

  var code = colado;
  var stateVolta = null;
  if (/[?&]code=/.test(colado)) {
    try {
      var u = new URL(colado);
      code = u.searchParams.get("code");
      stateVolta = u.searchParams.get("state");
    } catch (e) { /* colou algo que não é URL: trata como code cru */ }
  }
  if (!code) { console.log("\nnão achei o code no que você colou."); return 1; }
  if (stateVolta && stateVolta !== state) {
    console.log("\nO state voltou diferente do que enviamos. Isso não deveria acontecer —");
    console.log("recomece o fluxo e, se repetir, não continue.");
    return 1;
  }

  var corpo = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    client_secret: clientSecret,
    code: code,
    redirect_uri: redirect
  });
  if (verifier) corpo.set("code_verifier", verifier);

  console.log("\ntrocando o código por um token...");
  var res = await fetch(API + "/oauth/token", {
    method: "POST",
    headers: { "accept": "application/json", "content-type": "application/x-www-form-urlencoded" },
    body: corpo.toString()
  });
  var dados = await res.json().catch(function () { return {}; });

  if (!res.ok || !dados.access_token) {
    console.log("não deu certo (HTTP " + res.status + "): " + (dados.error || "") +
      " " + (dados.error_description || ""));
    if (dados.error === "invalid_grant") {
      console.log("  invalid_grant quase sempre é uma destas: o code já foi usado, expirou,");
      console.log("  ou o redirect_uri daqui não é IDÊNTICO ao cadastrado no app.");
    }
    return 1;
  }

  gravarConta({
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirect,
    access_token: dados.access_token,
    refresh_token: dados.refresh_token || null,
    expires_in: dados.expires_in || 21600,
    scope: dados.scope || null,
    user_id: dados.user_id || null,
    rotated_at_epoch: Math.floor(Date.now() / 1000),
    conectadaEm: new Date().toISOString().slice(0, 10)
  });

  console.log("");
  console.log("conectada. As chaves ficaram em dados/ml-conta.json (o git ignora essa pasta).");
  if (!dados.refresh_token) {
    console.log("⚠ veio sem refresh_token: o app não pediu offline_access, então isso");
    console.log("  vai expirar em 6 horas. Marque offline_access no app e reconecte.");
  }
  console.log("");
  console.log("Agora dá para medir demanda:");
  console.log("  node scripts/visitas.js");
  console.log("  node scripts/avaliacoes.js");
  return 0;
}

/* ------------------------------------------------ conectar PELO NOSSO SERVIDOR
 *
 * O caminho acima (`conectar`) pede que o cliente crie a própria aplicação no
 * Mercado Livre. Isso não é capricho: o ML exige o client_secret na troca do
 * code por token — inclusive com PKCE, que só acrescenta o code_verifier — e um
 * app nosso embutido aqui distribuiria esse segredo em texto puro.
 *
 * A saída é o segredo ficar num lugar onde ele pode ficar: o nosso servidor.
 * Aí o cliente clica uma vez e pronto.
 *
 *     [aqui]  gera um código de pareamento aleatório
 *             abre <base>/ml/conectar?pareamento=CODE no navegador
 *     [ML]    o cliente autoriza a NOSSA aplicação
 *     [nosso] recebe o code no redirect fixo, troca por token com o secret,
 *             guarda o refresh_token e responde o pareamento
 *     [aqui]  busca <base>/ml/resultado?pareamento=CODE e grava o access_token
 *
 * O REFRESH_TOKEN NÃO DESCE. Fica no servidor, e a renovação também passa por
 * lá (meli-auth.js chama <base>/ml/renovar). Isso não é só arrumação: sem o
 * secret, a máquina do cliente não conseguiria renovar sozinha de todo jeito —
 * e o efeito colateral é bom, porque a credencial de longo prazo deixa de
 * existir no computador dele.
 *
 * O QUE ISSO CUSTA, e precisa estar claro antes de ligar:
 *   · a autorização passa a ser da NOSSA aplicação em todas as contas. Se ela
 *     for bloqueada pelo ML, todo mundo para junto.
 *   · o servidor guarda refresh_token de cliente. É dado sensível de terceiro,
 *     com tudo que isso implica.
 *   · o ML rotaciona o refresh_token a cada uso e invalida o anterior: duas
 *     renovações simultâneas derrubam a conexão. O lock que existe aqui em
 *     meli-auth.js precisa existir DO LADO DE LÁ também.
 *
 * Contrato dos três endpoints: docs/time/SERVIDOR.md — documento do
 * repositório de desenvolvimento, não acompanha o pacote.
 */

function baseDoServidor() {
  try {
    var p = JSON.parse(fs.readFileSync(path.join(RAIZ, "nucleo", "parceria.json"), "utf8"));
    var b = (p.redirect || {}).base;
    return b ? String(b).replace(/\/+$/, "") : null;
  } catch (e) { return null; }
}

async function parear() {
  var base = baseDoServidor();
  if (!base) {
    console.log("");
    console.log("O modo simples ainda não está ligado nesta instalação.");
    console.log("Ele depende do nosso servidor, e nucleo/parceria.json → redirect.base");
    console.log("está vazio. Enquanto isso, dá para conectar do jeito manual:");
    console.log("");
    console.log("  node scripts/conectar-ml.js");
    console.log("");
    return 1;
  }

  var codigo = crypto.randomBytes(24).toString("base64url");
  var url = base + "/ml/conectar?pareamento=" + encodeURIComponent(codigo);

  console.log("");
  console.log("Conectando sua conta do Mercado Livre.");
  console.log("Abrimos a autorização no seu navegador — é lá que você entra na sua");
  console.log("conta. Nós não vemos sua senha em momento nenhum.");
  console.log("");
  console.log("  " + url);
  console.log("");
  abrirNoNavegador(url);
  console.log("Esperando você autorizar…  (Ctrl+C cancela)");

  /* Espera até 5 min: quem vai autorizar pode ter que fazer login, resolver
     2FA, escolher conta. Intervalo de 2 s para não martelar o servidor. */
  var limite = Date.now() + 5 * 60000;
  var dados = null;
  while (Date.now() < limite) {
    await new Promise(function (r) { setTimeout(r, 2000); });
    var res;
    try {
      res = await fetch(base + "/ml/resultado?pareamento=" + encodeURIComponent(codigo), {
        headers: { accept: "application/json" }
      });
    } catch (e) { continue; }          /* rede oscilou: tenta de novo */
    if (res.status === 404 || res.status === 202) continue;   /* ainda não autorizou */
    if (!res.ok) {
      console.log("\no servidor respondeu " + res.status + ". Tente de novo em instantes.");
      return 1;
    }
    dados = await res.json().catch(function () { return null; });
    if (dados && dados.access_token) break;
    if (dados && dados.erro) {
      console.log("\nnão deu certo: " + dados.erro);
      return 1;
    }
  }

  if (!dados || !dados.access_token) {
    console.log("\ntempo esgotado sem autorização. Rode de novo quando puder concluir.");
    return 1;
  }

  gravarConta({
    via: "servidor",
    pareamento: codigo,
    servidor: base,
    access_token: dados.access_token,
    expires_in: dados.expires_in || 21600,
    scope: dados.scope || null,
    user_id: dados.user_id || null,
    rotated_at_epoch: Math.floor(Date.now() / 1000),
    conectadaEm: new Date().toISOString().slice(0, 10)
    /* sem client_secret e sem refresh_token de propósito: ficam no servidor */
  });

  console.log("");
  console.log("conectada" + (dados.nickname ? " como " + dados.nickname : "") + ".");
  console.log("Agora o painel mede demanda real — visitas e avaliações por anúncio.");
  return 0;
}

var modo = process.argv.indexOf("--status") >= 0 ? status
  : process.argv.indexOf("--sair") >= 0 ? sair
  : process.argv.indexOf("--simples") >= 0 ? parear
  : (baseDoServidor() ? parear : conectar);

Promise.resolve(modo()).then(function (c) { process.exit(c || 0); }).catch(function (e) {
  console.error("conectar-ml.js falhou: " + e.message);
  process.exit(1);
});
