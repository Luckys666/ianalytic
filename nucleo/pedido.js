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

   Um pedido com as duas coisas TEM termo, e vai pelo caminho da palavra.
   ESTE COMENTÁRIO DIZIA que o buscar.js usava as fotos como referência na busca
   da JoomPro, "então o caminho da palavra não perde a foto". Medido em
   01/10/2026: não usa. Só o modo-foto.js lê as fotos do pedido; no caminho da
   palavra as fotos da JoomPro vêm dos anúncios e das marcadas no painel. Com
   termo e foto, a foto fica gravada na pasta e a busca não parte dela. */
function modoDe(pedido) {
  if (!pedido) return "palavra";
  if (pedido.palavraChave) return "palavra";
  if (pedido.fotos && pedido.fotos.length) return "foto";
  return "palavra";
}

/* Qual tarefa da lista fechada inicia o pedido. Mora junto do modo porque é
   a mesma pergunta: o POST /api/pedido responde com ela, e o registro abaixo
   diz qual comando ela roda. */
function tarefaDe(pedido) {
  return modoDe(pedido) === "foto" ? "buscar-foto" : "buscar";
}

/* O script que cada uma dessas tarefas roda, para o registro dizer qual é.
   É uma cópia do que está na lista fechada (nucleo/tarefas.js), e de
   propósito: importar a lista daqui punha o tarefas.js no alcance de todo
   script que abre pedido — inclusive o buscar.js —, e a testar-tarefas varre
   esse alcance atrás de leitura de teclado. Quem impede as duas de divergirem
   é a testar-pedido, que confere este texto contra Tarefas.comandoDe(). */
var SCRIPT_DA_TAREFA = {
  "buscar": "scripts/buscar.js",
  "buscar-foto": "scripts/modo-foto.js"
};

/* O QUE VAI NO CAMPO `instrucoes` — um registro, não um roteiro.

   Até 01/10/2026 este campo levava ~90 linhas que o app.js montava (a função
   buildBrief), escritas quando um AGENTE fazia a busca à mão lendo o pedido:
   "consultar em lote grande", "rodar 3 a 4 fotos por produto", "filtro
   obrigatório de 120 dias e 20 vendas", "com foto e termo, a foto manda".
   Desde 11/08 a busca inteira é script, e o campo não tinha leitor: nenhum
   programa o lia, nenhuma skill mandava abri-lo. Várias regras dele também não
   existiam no código — a consulta do cubo no buscar.js filtra pelo título e
   ordena por vendas, sem corte de 120 dias nem de 20 vendas, e com termo e foto
   quem manda é o termo. Texto morto que descreve outro processo é o que um
   agente acha e segue.

   Fica o que é verdade e serve a quem abrir o arquivo: o termo, o modo, as
   fotos e quem executa. O texto nasce AQUI, da mesma regra que escolhe a
   tarefa, e não no formulário: era a terceira cópia de "quem tem palavra é
   palavra". O campo continua uma string, como sempre foi. */
function roteiroDe(pedido) {
  pedido = pedido || {};
  var modo = modoDe(pedido);
  var fotos = pedido.fotos || [];
  var script = SCRIPT_DA_TAREFA[tarefaDe(pedido)];

  var linhaFotos = "nenhuma";
  if (fotos.length) {
    linhaFotos = fotos.length + " (" + fotos.map(function (f) { return f.arquivo; }).join(", ") +
      "), " + (fotos.length === 1 ? "gravada" : "gravadas") + " nesta pasta — " +
      (modo === "foto"
        ? (fotos.length === 1 ? "é dela que a busca parte" : "é delas que a busca parte")
        : (fotos.length === 1
            ? "com termo, a busca é por palavra-chave e não usa a foto"
            : "com termo, a busca é por palavra-chave e não usa as fotos"));
  }

  return [
    "Pedido de busca do IAnalytic — um registro, não um roteiro.",
    "",
    "Termo: " + (pedido.palavraChave || "(nenhum)"),
    "Modo: " + (modo === "foto" ? "foto" : "palavra-chave"),
    "Fotos: " + linhaFotos,
    "",
    "Quem executa esta busca é `node " + script + "`: disparado pelo",
    "botão do painel (o scripts/vigia.js o roda) ou digitado no terminal. Ele lê",
    "este pedido pelo dados/pedidos/ULTIMO.json. Não há passo manual — nada aqui é",
    "instrução para uma pessoa ou um agente seguir.",
    "",
    "Os cortes (margem, demanda e identidade do fornecedor) não moram neste",
    "arquivo: vêm das Regras da busca (config/regras.json) quando a busca roda."
  ].join("\n");
}

function ultimo() {
  return ultimoEm(null);
}

/* O pedido mais recente de OUTRA instalação (travas e --raiz passam a raiz de
   uma cópia). A raiz deste projeto — passada ou não — é a pasta PASTA, que
   obedece ao JOOM_PEDIDOS_DIR: o conferir-ficha chama o custo-ia com a própria
   RAIZ, e montar o caminho à mão aqui apontava para o ULTIMO.json errado
   (LUC-457). */
function pastaDePedidosEm(raiz) {
  if (!raiz || path.resolve(raiz) === path.resolve(RAIZ)) return PASTA;
  return path.join(raiz, "dados", "pedidos");
}
function ultimoEm(raiz) {
  try {
    return JSON.parse(fs.readFileSync(path.join(pastaDePedidosEm(raiz), "ULTIMO.json"), "utf8").replace(/^﻿/, ""));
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
    /* o que o painel mandar aqui é ignorado: o registro nasce do próprio
       pedido (ver roteiroDe) — inclusive o de quem ainda tem o app.js antigo
       em cache */
    instrucoes: null,
    pasta: path.relative(RAIZ, pasta).replace(/\\/g, "/")
  };
  pedido.instrucoes = roteiroDe(pedido);

  fs.writeFileSync(path.join(pasta, "pedido.json"), JSON.stringify(pedido, null, 2), "utf8");
  fs.writeFileSync(path.join(PASTA, "ULTIMO.json"), JSON.stringify(pedido, null, 2), "utf8");
  fs.writeFileSync(path.join(pasta, "progresso.json"),
    JSON.stringify(progressoInicial(id), null, 2), "utf8");

  return pedido;
}

/* ONDE MORA A PASTA DE UM PEDIDO (LUC-457, 18/11/2026).
   O pedido guarda `pasta` relativa à raiz do projeto, para a instalação poder
   mudar de lugar. Mas com JOOM_PEDIDOS_DIR em OUTRO DISCO (raiz no D:, pedidos
   no C:) não existe caminho relativo: o path.relative devolve o caminho
   absoluto, e o leitor que fazia path.join(RAIZ, pedido.pasta) montava
   "D:\…\C:\…" — o progresso não era lido, o modo da busca virava "palavra"
   e a reabertura falhava em silêncio. Outros montavam RAIZ/dados/pedidos à mão
   e ignoravam o JOOM_PEDIDOS_DIR. Agora a pasta de um pedido sai daqui
   (relativa junta com a raiz; absoluta vale como está; sem pasta, a pasta
   padrão pelo id; sem id nem pasta, null) e o ULTIMO.json de ultimo()/PASTA.
   A trava testar-pedido.js reprova "dados", "pedidos" montado fora daqui. */
function pastaDe(pedido) {
  if (!pedido) return null;
  if (!pedido.pasta) return pedido.id ? path.join(PASTA, String(pedido.id)) : null;
  return path.isAbsolute(pedido.pasta) ? path.normalize(pedido.pasta) : path.join(RAIZ, pedido.pasta);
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
    var pasta = pastaDe(pedido);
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
      path.join(pastaDe(pedido), "estado.json"), "utf8").replace(/^﻿/, ""));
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
  ultimoEm: ultimoEm,
  pastaDePedidosEm: pastaDePedidosEm,
  progressoInicial: progressoInicial,
  pastaDe: pastaDe,
  modoDe: modoDe,
  tarefaDe: tarefaDe,
  roteiroDe: roteiroDe,
  PASTA: PASTA
};
