/* ============================================================
   painel-na-porta.js — QUEM está atendendo a porta do painel

   Três programas perguntam pela porta antes de subir o painel: o atalho de
   quem usa (`abrir-painel.js`), o gancho de sessão do agente
   (`scripts/subir-painel.js`) e o `scripts/vigia-painel.js`. "Tem alguém
   ali?" é a pergunta errada, e custou caro duas vezes:

     26/08/2026  um servidor estático de outro projeto pegou a 8777 e o atalho
                 abriu o navegador numa página 404 achando que era o painel;
     01/10/2026  o painel da pasta principal estava na 8777, e cada sessão de
                 agente aberta num worktree ouviu "painel já no ar", subiu um
                 vigia.js na pasta DELA e seguiu achando que a tela era a sua —
                 sete vigias vivos, seis vigiando pastas sem painel nenhum.

   O atalho já fazia a pergunta certa desde 27/08; o gancho e o vigia não. A
   pergunta mora aqui agora, para os três darem a mesma resposta:

     "nosso"        o painel DESTA pasta
     "outra-pasta"  um painel IAnalytic, mas de outra instalação ou worktree
     "alheio"       alguém atende, e não é o painel
     "mudo"         aceitou a conexão e não respondeu a tempo
     "ninguem"      a porta está livre

   "mudo" é separado de "ninguem" de propósito: até aqui, um painel lento
   (máquina cheia) dava timeout, contava como porta livre, e quem perguntou
   subia outro server.js por cima — que morria com EADDRINUSE — e um vigia
   que ficava. Porta que aceita conexão não está livre.
   ============================================================ */

var crypto = require("crypto");
var fs = require("fs");
var http = require("http");
var path = require("path");

/* A IDENTIDADE DA PASTA É UM HASH, NÃO O CAMINHO.
   De 27/08 a 01/10/2026 o servidor mandava o caminho cru (X-IAnalytic-Raiz)
   em toda resposta. Na máquina de quem usa, com o bind em 127.0.0.1, isso não
   contava nada que um processo local não visse de outro jeito — mas o
   AGENTS.md documenta JOOM_HOST=0.0.0.0 para demo na rede, e aí qualquer um no
   mesmo Wi-Fi lia a pasta inteira — com o nome de usuário de quem roda, que
   costuma ser o nome completo da pessoa — no cabeçalho de um 404. A
   pergunta que se faz é só "é a mesma pasta?", e um hash do caminho responde
   igual sem mostrar nada.

   O caminho é o CANÔNICO (realpath nativo: no Windows ele resolve nome curto
   8.3 e junção) e normalizado do mesmo jeito dos dois lados — é este módulo
   que o servidor usa para publicar e quem pergunta usa para comparar. Duas
   cópias da normalização divergiriam no primeiro detalhe, e a divergência
   apareceria como "outra pasta" sem erro nenhum. */
function identidadeDaPasta(raiz) {
  var p = path.resolve(raiz);
  try { p = fs.realpathSync.native(p); } catch (e) { /* pasta sumiu: fica o resolvido */ }
  p = p.replace(/\\/g, "/").replace(/\/+$/, "");
  /* o disco do Windows não diferencia caixa; o do Linux diferencia */
  if (process.platform === "win32") p = p.toLowerCase();
  return crypto.createHash("sha256").update(p, "utf8").digest("hex").slice(0, 16);
}

/* Para o cabeçalho antigo (caminho cru), mandado pelos servidores de 27/08 a
   01/10/2026: eles continuam no ar em máquinas que ainda não atualizaram, e a
   pasta principal de quem desenvolve é uma delas. */
function caminhosIguais(a, b) {
  function limpar(x) {
    return String(x || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  }
  return limpar(a) === limpar(b);
}

/* A decisão, separada da rede para a trava poder exercitá-la com qualquer
   combinação de cabeçalhos. */
function classificar(cabecalhos, raiz) {
  cabecalhos = cabecalhos || {};
  if (String(cabecalhos["x-ianalytic"] || "") !== "painel") return "alheio";
  var pasta = cabecalhos["x-ianalytic-pasta"];
  if (pasta) return String(pasta) === identidadeDaPasta(raiz) ? "nosso" : "outra-pasta";
  var raizDele = cabecalhos["x-ianalytic-raiz"];
  if (raizDele) return caminhosIguais(raizDele, path.resolve(raiz)) ? "nosso" : "outra-pasta";
  /* Painel anterior a 27/08, que não diz de onde é: vale o que valia, para
     não quebrar quem está rodando um servidor velho da própria pasta. */
  return "nosso";
}

/* opcoes.porta, opcoes.raiz (a pasta de quem pergunta), opcoes.host,
   opcoes.timeoutMs (curto: quem chama costuma ser um gancho que não pode
   esperar). Responde uma vez só, sempre. */
function quemAtende(opcoes, callback) {
  var host = !opcoes.host || opcoes.host === "0.0.0.0" ? "127.0.0.1" : opcoes.host;
  var respondido = false;
  var esgotou = false;
  function responder(q) { if (!respondido) { respondido = true; callback(q); } }

  var pedido = http.get({ host: host, port: opcoes.porta, path: "/", timeout: opcoes.timeoutMs || 1500 },
    function (res) {
      res.resume();
      responder(classificar(res.headers, opcoes.raiz));
    });
  pedido.on("timeout", function () { esgotou = true; pedido.destroy(); });
  pedido.on("error", function (e) {
    /* Esgotou o tempo, ou derrubaram a conexão no meio: alguém a ACEITOU, então
       a porta não está livre. O resto (recusada, host que não resolve) segue
       como sempre foi: ninguém ali. */
    var codigo = e && e.code;
    responder(esgotou || codigo === "ECONNRESET" || codigo === "EPIPE" ? "mudo" : "ninguem");
  });
}

module.exports = {
  identidadeDaPasta: identidadeDaPasta,
  classificar: classificar,
  quemAtende: quemAtende
};
