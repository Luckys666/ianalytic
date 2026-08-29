/* nucleo/trava.js — uma busca por vez, na marra
 *
 * `dados/pedidos/ULTIMO.json`, `dados/fila/` e o `data.js` são estado ÚNICO da
 * máquina. Duas buscas ao mesmo tempo escrevem uma por cima da outra e o painel
 * sai com produtos de uma e custos de outra — sem erro, sem aviso.
 *
 * Até agora essa regra existia só em prosa, no CLAUDE.md. Prosa funciona para
 * quem leu; num produto que o cliente instala, o segundo clique acontece na
 * primeira semana.
 *
 * A JANELA É MAIOR QUE A ESTEIRA
 * Com o refino de visão ligado, a busca NÃO termina quando o esteira.js retorna:
 * o refinar-visao.js roda ~3,5 min em background e re-monta o painel no fim. Por
 * isso a trava é PASSADA para ele em vez de liberada — quem libera é quem de
 * fato conclui.
 *
 * Trava de arquivo, não de processo: se o Node morrer no meio, o lock fica para
 * trás. Daí o TTL e a checagem de processo vivo — lock órfão não pode deixar o
 * cliente travado para sempre esperando alguém rodar um comando de limpeza.
 */

var fs = require("fs");
var path = require("path");

/* O caminho sai por variável para o scripts/testar-trava.js poder exercitar
   corrida, lock órfão e dono errado num arquivo descartável — sem chegar perto
   do lock de verdade, que pode estar segurando uma busca em andamento. */
var ARQ = process.env.JOOM_TRAVA_ARQ ||
  path.join(__dirname, "..", "dados", ".esteira.lock");

/* 45 min cobre a pior busca observada (30 produtos com visão) com folga.
   Curto demais libera no meio de uma busca lenta e recria o problema.

   O `|| 45` sozinho deixava passar negativo: `JOOM_TRAVA_TTL_MIN=-5` é
   truthy, e um TTL negativo faz TODO lock nascer estourado — a trava existe e
   não trava nada. */
var TTL_MIN = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_TRAVA_TTL_MIN);
  return (n !== null && n > 0) ? n : 45;
})();

function ler() {
  try { return JSON.parse(fs.readFileSync(ARQ, "utf8")); }
  catch (e) { return null; }
}

function processoVivo(pid) {
  if (!pid) return false;
  /* sinal 0 não mata: só pergunta se dá para sinalizar o processo. */
  try { process.kill(pid, 0); return true; }
  catch (e) { return e.code === "EPERM"; }
}

/* Um lock só vale se o dono ainda existe E não estourou o TTL. */
function ativo(lock, agoraMs) {
  if (!lock) return false;
  if (agoraMs - (lock.em || 0) > TTL_MIN * 60000) return false;
  return processoVivo(lock.pid);
}

/* Tenta tomar a trava. Devolve true se conseguiu.
   `dono` é só rótulo para a mensagem de erro ("esteira", "refino de visão"). */
/* A criação é `wx`: o arquivo nasce OU o sistema recusa, numa operação só.
   Antes era ler-e-depois-escrever, e o cabeçalho deste módulo já previa o
   gatilho — "o segundo clique acontece na primeira semana". Dois processos que
   começassem no mesmo instante liam `null` os dois, escreviam os dois e
   achavam que tinham a trava os dois: exatamente a corrida que o arquivo
   existe para impedir. */
function escrever(dono, agoraMs, flag) {
  fs.mkdirSync(path.dirname(ARQ), { recursive: true });
  fs.writeFileSync(ARQ, JSON.stringify({
    pid: process.pid, dono: dono || "esteira", em: agoraMs
  }, null, 2), { encoding: "utf8", flag: flag });
}

function tomar(dono, agoraMs) {
  agoraMs = agoraMs || Date.now();

  try {
    escrever(dono, agoraMs, "wx");
    return true;
  } catch (e) {
    if (e.code !== "EEXIST") {
      /* Sem conseguir gravar, seguir sem trava é melhor que impedir a busca: o
         risco é uma corrida, a alternativa é o produto não funcionar. Mas em
         silêncio isso vira a pior das duas: a única exclusão mútua do produto
         desligada sem nada na tela. Ex.: instalação numa pasta sem permissão,
         handle do OneDrive, disco cheio. */
      console.warn("aviso: não deu para gravar a trava (" + (e.message || e) + ").\n" +
        "       A busca segue, mas nada impede uma segunda ao mesmo tempo.");
      return true;
    }
  }

  /* Já existia. Se o dono está vivo e dentro do TTL, é dele mesmo. */
  var atual = ler();
  if (ativo(atual, agoraMs)) return false;

  /* Órfão (dono morto) ou estourado: limpa e tenta uma vez só. Quem perder
     esta corrida encontra o lock do vencedor e desiste, como deve. */
  try { fs.unlinkSync(ARQ); } catch (e) { /* outro já limpou */ }
  try {
    escrever(dono, agoraMs, "wx");
    return true;
  } catch (e) {
    return false;
  }
}

/* Passa a posse para outro processo sem soltar a trava — é o que o esteira.js
   faz ao disparar o refino de visão em background. */
function passarPara(pid, dono) {
  try {
    fs.writeFileSync(ARQ, JSON.stringify({
      pid: pid, dono: dono || "refino de visão", em: Date.now()
    }, null, 2), "utf8");
  } catch (e) { /* segue sem trava */ }
}

/* Solta só o que é seu. O repositório tem UM lugar que toma a trava
   (esteira.js) e QUATRO que soltam, três dos quais nunca a tomaram: o
   conferir-ficha.js e o refinar-visao.js são disparados em background pela
   coleta.js e, ao terminar, apagavam o lock que encontrassem — o da esteira que
   ainda estava rodando. Daí uma segunda busca começava sobre a primeira, que é
   o cenário do cabeçalho: produtos de uma e custos de outra, sem erro nenhum.

   Lock inativo (dono morto ou TTL estourado) qualquer um limpa — é lixo, e
   deixá-lo para trás é o que trava o cliente até alguém apagar na mão. */
function soltar() {
  var l = ler();
  if (l && l.pid !== process.pid && ativo(l, Date.now())) return false;
  try { fs.unlinkSync(ARQ); } catch (e) { /* já não existia */ }
  return true;
}

/* Mensagem para quem esbarrou na trava. Diz quem segura e há quanto tempo —
   "aguarde" sem número é o mesmo que não dizer nada. */
function mensagem() {
  var l = ler();
  if (!l) return "Já existe uma busca em andamento.";
  var min = Math.round((Date.now() - (l.em || 0)) / 60000);
  return "Já existe uma busca em andamento (" + l.dono + ", há " + min +
    " min).\n" +
    "  Uma por vez: dados/fila/ e o data.js são estado único da máquina.\n" +
    "  Se você tem certeza de que ela morreu: apague " +
    path.relative(path.join(__dirname, ".."), ARQ);
}

/* Quem só quer SABER se há busca em andamento, sem tomar nada. É o que o vigia
   pergunta antes de iniciar uma tarefa que roda a esteira — tomar a trava aqui
   seria pior que não perguntar, porque quem toma é a esteira que ele está
   prestes a iniciar, e ela esbarraria na trava do próprio vigia. */
function ocupada() {
  var l = ler();
  return ativo(l, Date.now()) ? l : null;
}

module.exports = {
  tomar: tomar,
  ocupada: ocupada,
  soltar: soltar,
  passarPara: passarPara,
  processoVivo: processoVivo,
  mensagem: mensagem,
  ARQ: ARQ
};
