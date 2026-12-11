/* nucleo/encerrar-grupo.js — o laço de encerrar a conferência das fotos:
 * provar → pedir → esperar (LUC-458, refeito na LUC-511).
 *
 * POR QUE EXISTE
 * A conferência só bate pela trava quando é a dona. Se a passagem da posse
 * falha (o sistema nega a troca do arquivo), ou a coleta não consegue anotar
 * quem ela é, a esteira sai, o lock fica apontando para um processo morto e a
 * próxima busca entra com a conferência ainda escrevendo `dados/fila/`,
 * `dados/resultados/` e o `data.js`. Deixá-la rodando sem trava é o acidente
 * que a trava existe para impedir. Encerrá-la custa o produto que estava
 * sendo conferido naquele instante (os já julgados ficam gravados). O
 * encerramento é à força: se cair no meio da gravação de um arquivo, ele pode
 * ficar pela metade, e quem o lê trata como falha de leitura, não como
 * resultado.
 *
 * ESTE ARQUIVO NÃO CONCLUI NADA
 * Até 25/11/2026 ele decidia sozinho quem estava vivo, quem era filho de quem
 * e quando a árvore tinha acabado, com estado global entre as chamadas
 * (sobreviventes, incertos, sinal aceito). Foi aqui que o "o taskkill
 * respondeu ok, então acabou" e o "encerra pelo número" moraram. Agora quem
 * decide é o nucleo/prova-de-morte.js; aqui fica só a repetição:
 *   1. pergunta à função se a árvore morreu;
 *   2. dá a vez a quem chama (`aCadaVolta`: o dono renova o lock, a coleta
 *      tenta anotar);
 *   3. pede o encerramento de quem a função mostrou VIVO E CONFERIDO, um por
 *      vez, o principal primeiro (com ele vivo, um filho encerrado é
 *      substituído pelo passo seguinte da conferência). Se o pedido ao
 *      principal é recusado ou negado, os filhos não recebem pedido nessa
 *      volta: a conferência segue inteira;
 *   4. espera e repete, até a função dizer "morto" ou o teto estourar.
 * Quem é duvidoso nunca recebe pedido. O que se sabe da árvore atravessa as
 * chamadas pela `memoria` de quem chama, não por variável deste módulo.
 *
 * É SÍNCRONO de propósito: roda no `process.on("exit")` da esteira, onde
 * nada assíncrono chega a acontecer.
 *
 * Devolve o que a função devolveu por último ({ veredito, motivo, processos,
 * leitura }), mais:
 *   pedidos             quantos pedidos de encerramento foram aceitos;
 *   pedidosAoPrincipal  quantos deles ao principal;
 *   desistiu            true quando `aCadaVolta` mandou parar.
 * `opc`:
 *   memoria     objeto de quem chama (obrigatório para insistir entre chamadas);
 *   tetoMs      quanto insistir (padrão 30 s). Estourado: "duvidoso/teto". É
 *               conferido antes de cada leitura, não no meio dos pedidos: uma
 *               volta com muitos processos pode passar dele, e a leitura que
 *               confirmaria o fim fica para a chamada seguinte;
 *   voltas      no máximo quantas voltas (a coleta usa 1 e faz o próprio recuo);
 *   aCadaVolta  chamada com o resultado da prova, antes de pedir; devolver
 *               true abandona o encerramento;
 *   semPedir    só prova e espera, sem pedir nada a ninguém;
 *   registrar   function (codigo, detalhe), para o registro da trava;
 *   leitor      o leitor de processos (o do sistema, ou o do teste).
 */
"use strict";

var Prova = require("./prova-de-morte.js");

var TETO_MS = 30 * 1000;
var VOLTA_MS = 50;
var RECUO_MAXIMO_MS = 5000;

function encerrarGrupo(alvo, opc) {
  opc = opc || {};
  var L = opc.leitor || Prova.leitorDoSistema();
  var memoria = opc.memoria || {};
  var teto = (Number.isFinite(opc.tetoMs) && opc.tetoMs > 0) ? opc.tetoMs : TETO_MS;
  var desde = L.relogio();
  var pausa = VOLTA_MS, pedidos = 0, pedidosAoPrincipal = 0;

  function registrarRecusa(resposta, p) {
    if (typeof opc.registrar !== "function") return;
    try { opc.registrar("PEDIDO_" + resposta.toUpperCase().replace(/[^A-Z]+/g, "_"), { pid: p.pid }); } catch (e) { /* só registro */ }
  }

  for (var volta = 1; ; volta++) {
    var r = Prova.provarQueMorreu(alvo, { arvore: true, memoria: memoria, leitor: L, registrar: opc.registrar, tetoMs: teto, desde: desde });
    r.pedidos = pedidos;
    r.pedidosAoPrincipal = pedidosAoPrincipal;
    r.desistiu = false;
    if (typeof opc.aCadaVolta === "function") {
      /* devolveu true: quem chama resolveu de outro jeito e desiste de encerrar */
      try { if (opc.aCadaVolta(r) === true) { r.desistiu = true; return r; } }
      catch (e) { /* a renovação é de quem chama; aqui só se espera */ }
    }
    if (r.veredito === "morto" || r.motivo === "teto") return r;

    if (!opc.semPedir) {
      var vivos = r.processos.filter(function (p) { return p.estado === "vivo"; })
        .sort(function (a, b) { return (a.papel === "principal" ? 0 : 1) - (b.papel === "principal" ? 0 : 1); });
      for (var i = 0; i < vivos.length; i++) {
        var resposta = Prova.pedirEncerramento(vivos[i], { leitor: L, memoria: memoria });
        /* O PRINCIPAL NÃO FOI ENCERRADO NESTA VOLTA: os filhos esperam.
           Encerrar os filhos de uma conferência que segue viva a deixaria
           pela metade, e ela ainda pode ser anotada na trava e seguir
           inteira (achado A3p-P3: filhos encerrados e o principal anotado
           depois). */
        if (resposta !== "pedido" && vivos[i].papel === "principal") { registrarRecusa(resposta, vivos[i]); break; }
        if (resposta === "pedido") {
          pedidos++;
          if (vivos[i].papel === "principal") pedidosAoPrincipal++;
        } else registrarRecusa(resposta, vivos[i]);
      }
      r.pedidos = pedidos;
      r.pedidosAoPrincipal = pedidosAoPrincipal;
    }
    if (Number.isFinite(opc.voltas) && volta >= opc.voltas) return r;

    L.esperar(pausa);
    /* sem a tabela não adianta martelar: recua até 5 s */
    pausa = r.leitura && r.leitura.veio ? VOLTA_MS : Math.min(pausa * 2, RECUO_MAXIMO_MS);
  }
}

module.exports = encerrarGrupo;
module.exports.TETO_MS = TETO_MS;
