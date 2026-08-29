/* nucleo/pedido.js — quem abre uma busca, e como ela fica identificada
 *
 * O pedido é a IDENTIDADE da busca: o `ULTIMO.json` é lido pelo
 * `montar-meli-do-mcp.js` para carimbar a fila, e daí a palavra-chave viaja
 * para o `data.js` (campo `consulta`), para o título do relatório final e para
 * `dados/base/produtos.jsonl`, que é append-only.
 *
 * POR QUE ISTO SAIU DO server.js
 * Só o painel abria pedido. Quem rodava `node scripts/buscar.js "<termo>"` no
 * terminal recebia os anúncios certos e o pedido ANTERIOR — o script lia o
 * `ULTIMO.json` e nunca escrevia nele. Em 12/08/2026 uma busca de "berloque de
 * aviao" foi gravada inteira sob a palavra "escapulario", do dia anterior: 60
 * produtos certos, etiqueta errada, nenhum erro na tela.
 *
 * É a mesma família do acidente de 11/08 (esteira rodando sobre a fila
 * anterior), pelo lado oposto: lá a fila era velha e o pedido novo, aqui a fila
 * é nova e o pedido velho. Nos dois casos o painel mostra uma coisa e registra
 * outra. Por isso abrir pedido virou uma função só, que os dois caminhos
 * chamam — duas cópias divergem, e esta divergiu antes mesmo de existirem duas.
 */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
/* Sai por variável para o scripts/testar-pedido.js poder abrir pedidos de
   mentira numa pasta descartável, sem encostar em dados/pedidos/. */
var PASTA = process.env.JOOM_PEDIDOS_DIR || path.join(RAIZ, "dados", "pedidos");

/* A lista de etapas mora em scripts/etapas-lista.js e é a mesma que os scripts
   da esteira reescrevem conforme avançam. Já esteve duplicada, e as duas
   cópias divergiram — não recriar aqui. */
var ETAPAS = require("../scripts/etapas-lista.js");

function carimbo(agora) {
  var d = agora || new Date();
  var p = function (n, c) { return String(n).padStart(c || 2, "0"); };
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" +
         p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

function extensaoDe(tipo) {
  if (/png/.test(tipo))  return ".png";
  if (/webp/.test(tipo)) return ".webp";
  if (/gif/.test(tipo))  return ".gif";
  return ".jpg";
}

function progressoInicial(id) {
  return {
    pedido: id,
    atualizadoEm: new Date().toISOString(),
    etapas: ETAPAS.map(function (e, i) {
      return {
        chave: e.chave,
        titulo: e.titulo,
        detalhe: i === 0 ? "aguardando o agente iniciar" : "",
        estado: i === 0 ? "feito" : "pendente"
      };
    })
  };
}

/* PALAVRA GANHA DA FOTO — e a regra mora aqui porque três lugares perguntam.
   O /api/progresso decide o que a tela oferece, o POST /api/pedido decide qual
   tarefa disparar, e o buscar.js parte do termo quando ele existe. Três cópias
   de "quem tem palavra é palavra" divergem no dia em que alguém corrigir uma.

   Um pedido com as duas coisas TEM termo, e o buscar.js sabe usar as fotos como
   referência na busca da JoomPro — então o caminho da palavra não perde a foto,
   enquanto o caminho da foto perderia o termo. */
function modoDe(pedido) {
  if (!pedido) return "palavra";
  if (pedido.palavraChave) return "palavra";
  if (pedido.fotos && pedido.fotos.length) return "foto";
  return "palavra";
}

function ultimo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(PASTA, "ULTIMO.json"), "utf8").replace(/^﻿/, ""));
  } catch (e) { return null; }
}

/* Abre um pedido novo e o torna o ULTIMO. `fotos` chega do painel como data:
   URL; do terminal não chega nenhuma. */
function criar(dados) {
  dados = dados || {};
  fs.mkdirSync(PASTA, { recursive: true });

  /* O id tem resolução de SEGUNDO e também é o nome da pasta. Com
     `recursive: true` o mkdir não reclama de pasta existente, então duas buscas
     abertas no mesmo segundo — o painel enquanto o terminal roda, ou dois
     cliques — dividiam a mesma pasta em silêncio: o segundo `criar()`
     sobrescrevia o pedido.json, o progresso.json e as fotos do primeiro, e o
     ULTIMO.json descrevia a busca #2 sob um id que também nomeia a #1. Pior
     ainda no arquivo: o banco usa esse id como chave, e arquivar a segunda
     excluía a primeira como "remontada".

     Agora a pasta é criada sem `recursive`, que é justamente o modo que FALHA
     se ela já existe, e o id ganha sufixo até achar um livre. */
  var base = carimbo();
  var id = base;
  var pasta = path.join(PASTA, id);
  var n = 1;
  while (true) {
    try { fs.mkdirSync(pasta); break; }
    catch (e) {
      if (e.code !== "EEXIST" || ++n > 50) throw e;
      id = base + "-" + n;
      pasta = path.join(PASTA, id);
    }
  }

  var fotos = [];
  (dados.fotos || []).forEach(function (f, i) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(f.dados || "");
    if (!m) return;
    var nome = "foto-" + (i + 1) + extensaoDe(m[1]);
    fs.writeFileSync(path.join(pasta, nome), Buffer.from(m[2], "base64"));
    fotos.push({ arquivo: nome, nomeOriginal: f.nome || null, bytes: f.bytes || null });
  });

  var pedido = {
    id: id,
    recebidoEm: new Date().toISOString(),
    palavraChave: (dados.palavraChave || "").trim() || null,
    fotos: fotos,
    instrucoes: dados.instrucoes || null,
    pasta: path.relative(RAIZ, pasta).replace(/\\/g, "/")
  };

  fs.writeFileSync(path.join(pasta, "pedido.json"), JSON.stringify(pedido, null, 2), "utf8");
  fs.writeFileSync(path.join(PASTA, "ULTIMO.json"), JSON.stringify(pedido, null, 2), "utf8");
  fs.writeFileSync(path.join(pasta, "progresso.json"),
    JSON.stringify(progressoInicial(id), null, 2), "utf8");

  return pedido;
}

/* O termo do terminal precisa de pedido próprio quando não é o que já está
   aberto. Reaproveitar o pedido corrente quando a palavra é a MESMA evita
   encher `dados/pedidos/` a cada tentativa de rodar a mesma busca — e é o caso
   de quem repete o comando depois de um erro de rede. */
/* Reaproveitar o pedido é reaproveitar a IDENTIDADE, não o resultado. O
   `criar()` sempre escreve um progresso.json zerado; o caminho de reuso não
   escrevia nada, e a busca nova herdava o estado da anterior: `progresso.json`
   com as dez etapas em "feito" e `estado.json` em "concluido", ambos deixados
   pelo `montar-data --final` da rodada passada.

   Para o painel isso não é detalhe. Ele consulta /api/progresso a cada 2,5 s,
   esconde os cards enquanto está "rodando" e recarrega quando vê "concluido" —
   então, durante os minutos em que a esteira nova está de fato trabalhando,
   ele mostrava 100% e apresentava os cards da busca ANTERIOR como resultado
   final. O `etapa.js` mescla no arquivo existente em vez de zerá-lo, então os
   "feito" velhos nunca sairiam sozinhos. */
function reabrir(pedido) {
  try {
    var pasta = path.join(RAIZ, pedido.pasta);
    fs.writeFileSync(path.join(pasta, "progresso.json"),
      JSON.stringify(progressoInicial(pedido.id), null, 2), "utf8");
    try { fs.unlinkSync(path.join(pasta, "estado.json")); }
    catch (e) { /* não tinha estado: melhor ainda */ }
  } catch (e) {
    /* Pasta sumiu (limpeza manual, backup restaurado): a busca segue, e o
       painel volta ao estado inicial na próxima etapa marcada. */
  }
  return pedido;
}

/* Uma busca que já CONCLUIU não se reabre. O reuso existe para quem repete o
   comando depois de um erro de rede, e nesse caso a rodada anterior não chegou
   ao fim. Depois de concluída, o mesmo termo é outra medição — de outro dia, com
   outros preços — e precisa de identidade própria.

   Não é preferência: o `banco.js` aposenta toda busca arquivada com o MESMO
   pedido, entendendo que é a remontagem da mesma medição (o refino de visão
   remonta o painel no fim, e sem isso o histórico dobraria). Com o id reusado um
   mês depois, essa regra apagava a medição antiga e os produtos dela — o
   histórico de preços do cliente encolhia para uma linha, em silêncio, e o
   console dizia "busca arquivada". */
function concluida(pedido) {
  try {
    var e = JSON.parse(fs.readFileSync(
      path.join(RAIZ, pedido.pasta, "estado.json"), "utf8").replace(/^﻿/, ""));
    return String(e.fase || "") === "concluido";
  } catch (er) {
    return false;   /* sem estado: a busca não chegou a terminar */
  }
}

function paraTermo(termo) {
  var t = String(termo || "").trim();
  if (!t) return null;

  var atual = ultimo();
  if (atual && String(atual.palavraChave || "").trim().toLowerCase() === t.toLowerCase() &&
      !concluida(atual)) {
    return { pedido: reabrir(atual), novo: false };
  }
  return { pedido: criar({ palavraChave: t }), novo: true };
}

module.exports = {
  criar: criar,
  paraTermo: paraTermo,
  ultimo: ultimo,
  progressoInicial: progressoInicial,
  modoDe: modoDe,
  PASTA: PASTA
};
