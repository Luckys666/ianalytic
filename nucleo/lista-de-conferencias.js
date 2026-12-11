/* ============================================================
   lista-de-conferencias.js — a LISTA do que já foi conferido, sem reler
   tudo a cada pedido

       var Lista = require("./nucleo/lista-de-conferencias.js");
       Lista.listar(pastaDeResultados).then(function (conferencias) { … });

   POR QUE ISTO EXISTE
   A rota GET /api/conferencia (sem id) lia e parseava TODOS os arquivos de
   dados/resultados/ a cada carga da página, de forma síncrona. Medido em
   01/10/2026 numa máquina com uma busca real: 178 arquivos, 31,35 MB. Só 61
   eram conferências, e o que a lista usa deles (a ficha e o veredito de
   cada candidato) somava 0,08 MB; 18 MB eram as `variantes` dos candidatos.
   A rota levava de 0,5 s a 1 s, e nesse tempo o servidor, que tem uma
   thread só, não atendia mais ninguém: o /api/progresso, que responde em
   7 ms, esperava de 0,5 s a 0,8 s quando chegava junto.

   O QUE MUDOU
   1. Cada arquivo vira um RESUMO de seis campos, guardado em memória e
      reaproveitado enquanto o arquivo não mudar (mesmo mtime e mesmo
      tamanho). A segunda carga em diante só faz `stat`.
   2. Na carga fria todo JSON é validado, para uma gravação incompleta não
      parecer ausência de conferência. O cache retém só o resumo dos que têm
      conferenciaFicha, nunca as variantes ou o conteúdo completo.
   3. A leitura é feita em fatias de FATIA_MS: entre uma fatia e outra o
      servidor atende quem chegou. Na primeira carga, a única que lê tudo, o
      /api/progresso deixou de esperar a lista inteira.

   NUNCA DADO VELHO
   O refino de visão grava conferências em segundo plano com o painel aberto,
   e a tela pede a lista de novo. Por isso:
     - o `stat` é feito ANTES da leitura, e o resumo fica guardado com aquele
       stat. Se o arquivo mudar no meio, o stat seguinte é outro e ele é
       relido;
     - arquivo mexido há menos de RECENTE_MS é sempre relido. Há disco que
       guarda o mtime em segundos (ext3, HFS+, FAT); ali duas gravações no
       mesmo segundo, com o mesmo tamanho, teriam o mesmo stat;
     - o resumo de um arquivo ilegível (gravação pela metade) também fica
       guardado com o stat daquele momento, e cai quando a gravação termina.

   SEM CRESCER SEM LIMITE
   O cache de uma pasta é RECONSTRUÍDO a cada listagem, só com os arquivos
   que ela tem agora: arquivo apagado sai junto. Guarda-se o resumo, nunca o
   conteúdo. Uma entrada por pasta listada (no painel, uma só).
   ============================================================ */

var fs = require("fs");
var path = require("path");
var EstruturaDaConferencia=require("./estrutura-da-conferencia.js");

var RECENTE_MS = 3000;
var FATIA_MS = 10;

var porPasta = {};            /* pasta → { nome: { mtimeMs, size, item } } */
var contagem = { lidos: 0, parseados: 0, reaproveitados: 0 };

/* O resumo de UM arquivo, com os mesmos campos e na mesma ordem que a rota
   sempre devolveu. Devolve null quando o arquivo não é conferência. */
function resumir(nome, bruto) {
  contagem.parseados++;
  var r = JSON.parse(bruto.toString("utf8").replace(/^﻿/, ""));
  if (!r || typeof r!=="object" || Array.isArray(r)) throw new Error("Resultado inválido");
  if (r.conferenciaFicha==null) return null;
  EstruturaDaConferencia.validarResultado(r);
  /* QUANTOS FORAM DE FATO JULGADOS, e não só quantos existem.
     O botão dizia "0 dos 77 candidatos serviram" — a mesma
     afirmação que o painel de detalhe fazia e que já foi
     corrigida lá: dos 77, só 20 tinham veredito, e as 57 linhas
     em branco entravam na conta como reprovadas.

     Corrigir o detalhe e deixar o botão mentindo seria pior do
     que não corrigir nenhum dos dois: a pessoa clica por causa
     do número do botão. */
  /* No arquivo de resultados o veredito mora em `conferencia`;
     `veredito` é o nome que ele ganha ao sair para o painel
     (a rota de detalhe, no server.js). Contei pelo nome de saída na primeira
     tentativa e o índice devolveu "0 conferidos" para um produto
     que tinha 20 — trocando uma afirmação errada por outra, que
     é exatamente o defeito que eu estava consertando. */
  var conferidos = r.candidatos.filter(EstruturaDaConferencia.julgado);
  var aprovados = conferidos.filter(function(c){return EstruturaDaConferencia.aprovado(c)===true;}).length;
  return {
    id: nome.replace(/\.json$/, ""),
    quando: r.conferenciaFicha.quando,
    exigencias: r.conferenciaFicha.exigencias || [],
    aprovados: aprovados,
    julgados: conferidos.length,
    candidatos: (r.candidatos || []).length
  };
}

/* Um arquivo: do cache, se nada mudou; do disco, se mudou. */
function entradaDe(pasta, nome, antigo, novo) {
  var arq = path.join(pasta, nome);
  var st;
  try { st = fs.statSync(arq); } catch (e) { if(e.code==="ENOENT")return;throw e; }
  if (!st.isFile()) return;
  var c = antigo[nome];
  if (c && c.mtimeMs === st.mtimeMs && c.size === st.size &&
      Date.now() - st.mtimeMs >= RECENTE_MS) {
    contagem.reaproveitados++;
    novo[nome] = c;
    return;
  }
  var bruto;
  try { bruto = fs.readFileSync(arq); } catch (e) { if(e.code==="ENOENT")return;throw e; }
  contagem.lidos++;
  var item = null;
  item = resumir(nome, bruto);
  novo[nome] = { mtimeMs: st.mtimeMs, size: st.size, item: item };
}

/* As conferências feitas, da mais recente para a mais antiga. Pasta ausente
   é vazia; erro de acesso ou conferência ilegível rejeita, sem lista parcial.

   EM FATIAS, e não assíncrona arquivo a arquivo. A primeira versão usava
   fs.stat/fs.readFile com 8 de cada vez: as outras rotas pararam de esperar,
   mas a primeira carga da lista dobrou (mediana de 1,2 s para 2,2 s, medida
   alternando antes e depois, cada um com o servidor recém-subido), porque
   cada arquivo virava cinco idas ao pool de threads. Lido de forma síncrona,
   e cedendo a vez a cada FATIA_MS, a lista anda no ritmo da leitura direta e
   quem chega no meio espera no máximo uma fatia. */
function listar(pasta, progresso) {
  return new Promise(function (ok, falha) {
    var nomes;
    try { nomes = fs.readdirSync(pasta); } catch (e) { return e.code==="ENOENT"?ok([]):falha(e); }
    nomes = nomes.filter(function (n) { return /\.json$/.test(n); });
    var antigo = porPasta[pasta] || {};
    var novo = {};
    var i = 0;
    function fatia() {
      try {
      if(progresso)progresso(i,nomes.length);
      var ini = Date.now();
      while (i < nomes.length) {
        entradaDe(pasta, nomes[i++], antigo, novo);
        if(progresso)progresso(i,nomes.length);
        if (i < nomes.length && Date.now() - ini >= FATIA_MS) return setImmediate(fatia);
      }
      porPasta[pasta] = novo;
      /* a ordem de entrada é a do readdir, a mesma de antes: o sort é estável,
         e empate de `quando` sai na ordem em que sempre saiu */
      var feitas = [];
      nomes.forEach(function (n) { if (novo[n] && novo[n].item) feitas.push(novo[n].item); });
      feitas.sort(function (a, b) { return String(b.quando).localeCompare(String(a.quando)); });
      ok(feitas);
      }catch(e){falha(e);}
    }
    fatia();
  });
}

/* para a trava: quantos arquivos foram lidos, parseados e reaproveitados, e
   quantas entradas o cache guarda hoje */
function estatisticas() {
  var entradas = 0;
  Object.keys(porPasta).forEach(function (p) { entradas += Object.keys(porPasta[p]).length; });
  return { lidos: contagem.lidos, parseados: contagem.parseados,
    reaproveitados: contagem.reaproveitados, entradas: entradas };
}

module.exports = { listar: listar, estatisticas: estatisticas, RECENTE_MS: RECENTE_MS };
