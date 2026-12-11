/* ============================================================
   conferir-ficha.js — a conferência de identidade, ponta a ponta

       node scripts/conferir-ficha.js [MLB... [MLB...]]

   Roda em background no fim da coleta e faz, nesta ordem:
     1. ficha-produto.js       o que cada produto PRECISA ter
     2. conferir-candidatos.js mede os ~35 candidatos contra a ficha
     3. re-monta o painel      calcular → escolhas → montar-data --final

   Substitui o refinar-visao.js como caminho padrão. O refino antigo continua
   no repositório e roda com JOOM_VISAO_SIMPLES=1 — serve para comparar os dois
   métodos na mesma busca, que foi como se descobriu que o binário reprovava
   demais (35 de 35 contra 4 aprovados da ficha, nos mesmos candidatos).

   AS DUAS TRAVAS QUE ESTE ARQUIVO CARREGA, E POR QUÊ
   Ambas vieram de estrago real em 09/08/2026:

   • NÃO RE-MONTAR NO VAZIO. A cauda reescreve escolhas.json, calculado/ e o
     data.js a partir de resultados/. Isso é certo depois de uma conferência
     que mexeu em resultados/, e é destrutivo quando não mexeu em nada: um
     refino em que todos os produtos foram pulados apagou o painel de um estudo
     inteiro, com exit 0 e log de sucesso.
   • SOLTAR A TRAVA FORA DO TRY. O esteira.js PASSA a posse da trava para este
     processo em vez de liberá-la, porque a busca só termina no re-mount. Se a
     re-montagem falhar, a trava tem que sair do mesmo jeito — senão uma busca
     que quebrou bloqueia a próxima até o TTL de 45 min, justamente quando a
     pessoa quer tentar de novo.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var { execFileSync, spawn } = require("child_process");

var RAIZ = path.join(__dirname, "..");
var ids = process.argv.slice(2).filter(function (a) { return /^MLB/i.test(a); });

function log(m) { console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m); }

/* AS ETAPAS LONGAS ESPERAM SEM PARAR O LAÇO. A ficha leva ~20 min e a
   conferência ~47 min (busca real de 01/10/2026), e este processo é o DONO da
   trava enquanto elas rodam. Com execFileSync o laço de eventos ficava parado
   esse tempo todo — e o batimento da trava (nucleo/trava.js, manterViva) sai
   justamente do laço. Aqui a espera é assíncrona: mesmo filho, mesma saída no
   terminal, mesmo erro quando ele sai com código diferente de zero. */
function rodar(script, args) {
  return new Promise(function (resolve, reject) {
    var filho = spawn(process.execPath, [path.join(__dirname, script)].concat(args || []),
      { stdio: "inherit" });
    filho.on("error", reject);
    filho.on("exit", function (codigo, sinal) {
      if (codigo === 0) return resolve();
      reject(new Error(script + " saiu com " + (sinal ? "sinal " + sinal : "código " + codigo)));
    });
  });
}

/* A busca acabou, mesmo quando a cauda não roda.
   Quem grava estado.json fase="concluido" é o `montar-data --final`, e ele é
   justamente o que os caminhos de desistência abaixo evitam — de propósito,
   veja "NÃO RE-MONTAR NO VAZIO" no topo. Só que o painel lê esse arquivo para
   saber se ainda há busca em curso: sem ninguém marcar o fim, ele fica preso
   em "rodando" para sempre, sem cards e sem explicação. Marcar aqui encerra a
   busca sem reescrever painel nenhum. Cosmético: nunca derruba a esteira. */
function marcarConcluido(motivo) {
  try {
    var Pedido = require("../nucleo/pedido.js");
    var pasta = Pedido.pastaDe(Pedido.ultimo());
    if (!fs.existsSync(pasta)) return;
    fs.writeFileSync(path.join(pasta, "estado.json"),
      JSON.stringify({ fase: "concluido", em: new Date().toISOString(), motivo: motivo }, null, 2), "utf8");
  } catch (e) { /* cosmetico */ }
}

/* Quantos candidatos ganharam veredito nesta rodada. É o que decide se a
   cauda roda: sem veredito novo, não há nada de novo para ela ler.

   O corte é por TIMESTAMP, não pela data do dia: `hoje` era capturado quando o
   processo começava e comparado com um `quando` escrito ~3 min depois, então
   uma conferência que atravessasse a virada do dia UTC contava 0 — e caía no
   "nenhum candidato foi conferido" com todos eles julgados. */
/* QUAIS IDS CONTAR QUANDO NINGUÉM PASSOU IDS

   Sem argumentos, este script confere TUDO — e os dois passos que ele chama
   entendem isso do mesmo jeito: o ficha-produto.js escreve a ficha de todos
   os produtos de escolhas.json, e o conferir-candidatos.js faz
   `if (!ids.length) ids = Object.keys(fichas)`.

   A contagem aqui não seguia essa regra: ela iterava
   `(ids.length ? ids : [])`, ou seja, um array VAZIO quando ninguém passou
   ids. O total dava sempre zero, a trava "não re-montar no vazio" disparava,
   e o painel não recebia o resultado de um trabalho que tinha sido feito e
   gravado.

   Medido em 24/08/2026: uma rodada sem argumentos conferiu 186 candidatos em
   15 produtos, gravou todos em resultados/, e terminou dizendo "nenhum
   candidato foi conferido". A trava está certa em existir — ela já evitou
   apagar o painel de um estudo inteiro em 09/08. O que estava errado era a
   pergunta que ela fazia: em vez de "conferiu algo?", ela perguntava
   "conferiu algo NESTA lista que eu esvaziei?".

   Contar pelas FICHAS é o mesmo conjunto que o passo 2 processou — não a
   lista inteira de escolhas.json, porque produto sem ficha nunca chega a ser
   conferido. */
function idsParaContar(raiz, idsExplicitos) {
  if (idsExplicitos && idsExplicitos.length) return idsExplicitos;
  try {
    var fichas = JSON.parse(fs.readFileSync(
      path.join(raiz, "dados", "fila", "fichas.json"), "utf8").replace(/^﻿/, ""));
    return Object.keys(fichas);
  } catch (e) {
    /* sem fichas não houve passo 2: zero é a resposta certa */
    return [];
  }
}

function conferidosAgora(desde, raiz, idsExplicitos) {
  var dir = path.join(raiz, "dados", "resultados");
  var n = 0;
  idsParaContar(raiz, idsExplicitos).forEach(function (id) {
    try {
      var r = JSON.parse(fs.readFileSync(path.join(dir, id + ".json"), "utf8").replace(/^﻿/, ""));
      var c = r.conferenciaFicha;
      var t = c && Date.parse(c.quando);
      if (t && t >= desde) n += (c.aprovados || 0) + (c.reprovados || 0);
    } catch (e) { /* sem resultado para este id */ }
  });
  return n;
}

/* A contagem que decide se o painel é re-montado já apagou o painel de um
   estudo inteiro quando errou para um lado (09/08/2026) e engoliu 186
   candidatos conferidos quando errou para o outro (24/08/2026). Uma decisão
   com esse alcance precisa de trava — e trava precisa poder chamar a função
   sem executar a conferência inteira. Por isso as duas recebem a raiz por
   parâmetro, e o corpo abaixo só roda quando alguém chama este arquivo
   direto. Ver scripts/testar-conferencia.js. */
module.exports = {
  idsParaContar: idsParaContar,
  conferidosAgora: conferidosAgora
};

if (require.main !== module) return;

(async function () {
  var t0 = Date.now();

  /* A TRAVA, NOS DOIS CAMINHOS (ver tomarParaConferir em nucleo/trava.js).
     Disparado pela coleta, este processo HERDA a trava da esteira (posse
     passada no fim dela, batimento desde já). Disparado pelo botão do painel
     ou no terminal, sobre uma busca já coletada, ele a TOMA — e se houver uma
     busca rodando, recusa antes de gastar uma chamada, com a frase da esteira.
     Até 02/10/2026 este segundo caminho rodava sem trava nenhuma. */
  var posse = { ok: true };
  try { posse = require("../nucleo/trava.js").tomarParaConferir(); }
  catch (e) { posse = { ok: false, mensagem: "Não foi possível confirmar a trava da busca. Tente novamente antes de conferir." }; }
  if (!posse.ok) {
    console.error("\n⛔ " + posse.mensagem);
    process.exit(1);
  }

  /* SEM IDS, O QUE O BOTÃO PROMETE — e não tudo que está em disco.
     O botão diz "Conferir as fotos dos N produtos" contando os produtos do
     painel ainda sem veredito; a tarefa que ele dispara chega aqui sem ids.
     Até 02/10/2026, sem ids, a ficha saía para todos os produtos da busca e a
     conferência percorria TODAS as fichas do fichas.json — na T28, o botão
     disse 29, a ficha rodou 60 e a conferência passou por 122, re-julgando um
     produto de uma busca antiga. Agora os dois perguntam ao nucleo/a-conferir.js:
     o número da tela e os ids daqui são a mesma conta. */
  if (!ids.length) {
    var pendente = require("../nucleo/a-conferir.js").doDisco(RAIZ);
    ids = pendente ? pendente.ids : [];
    if (!ids.length) {
      log("nada a conferir: " + (pendente
        ? "os " + pendente.total + " produtos do painel já têm o veredito das fotos"
        : "não há painel montado (data.js) para dizer o que conferir"));
      try { require("../nucleo/trava.js").soltar(); } catch (e) {}
      return;
    }
    log("conferindo os " + ids.length + " produto(s) do painel ainda sem veredito" +
      " (o mesmo número do botão: " + pendente.faltam + " de " + pendente.total + ")");
  }

  /* SÓ QUEM TEM FINALISTA GANHA FICHA (corte 1, 13/11/2026). O produto em que
     nenhum candidato fecha a margem mínima com o próprio preço, ou cuja
     demanda o corte de visitas vai esconder, não vai à IA — nem para a ficha.
     Ver nucleo/finalistas.js. Sem conseguir ler o resultado, ele segue (na
     dúvida, a conferência roda como antes). */
  var comFinalista = ids.filter(function (id) {
    try {
      var res = JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "resultados", id + ".json"), "utf8").replace(/^﻿/, ""));
      var visao = require("../nucleo/visao.js");
      var cands = (res.candidatos || []).filter(function (c) { return !c.cortado && c.img && !visao.julgadoPorPessoa(c); });
      var plano = require("../nucleo/finalistas.js").filaDoProduto(RAIZ, res, { nome: res.nome }, { candidatos: cands });
      return !plano.demandaReprovada && plano.fila.length > 0;
    } catch (e) { return true; }
  });
  if (comFinalista.length < ids.length) {
    log((ids.length - comFinalista.length) + " de " + ids.length + " produto(s) sem finalista " +
      "(margem ou demanda abaixo das Regras) — não vão à IA");
  }

  try {
    if (comFinalista.length) {
      log("1/3 · escrevendo a ficha de cada produto com finalista");
      await rodar("ficha-produto.js", comFinalista);
    }
    log("2/3 · medindo os candidatos contra a ficha");
    await rodar("conferir-candidatos.js", ids);
  } catch (e) {
    log("a conferência falhou: " + String(e.message).slice(0, 120));
  }

  var n = conferidosAgora(t0, RAIZ, ids);
  if (!n) {
    log("nenhum candidato foi conferido · NÃO re-montei o painel " +
      "(re-montar sem conferência nova só reescreveria o painel a partir de resultados/)");
    marcarConcluido("sem conferência nova");
  } else if (!fs.existsSync(path.join(RAIZ, "dados", "fila", "escolhas.json"))) {
    log(n + " candidato(s) conferidos · sem escolhas.json, nada a re-montar");
    marcarConcluido("sem escolhas.json");
  } else if (process.env.JOOM_SEM_REMONTAR) {
    log(n + " candidato(s) conferidos · painel NÃO re-montado (JOOM_SEM_REMONTAR)");
    marcarConcluido("JOOM_SEM_REMONTAR");
  } else {
    try {
      log("3/3 · re-montando o painel com " + n + " candidato(s) conferidos");
      var cauda = [["calcular.js"], ["escolhas-da-funcao.js"], ["montar-data.js", "--final"]];
      /* O relatório (Etapa 3) só faz sentido DEPOIS deste re-mount: rodado
         antes, imprime o painel pré-conferência como se fosse o definitivo. */
      if (process.env.JOOM_RELATORIO) cauda.push(["relatorio-final.js"]);
      cauda.forEach(function (etapa) {
        execFileSync(process.execPath,
          [path.join(__dirname, etapa[0])].concat(etapa.slice(1)), { stdio: "ignore" });
      });
      log("painel re-montado · busca concluída" +
        (process.env.JOOM_RELATORIO ? " · relatório gerado" : ""));
    } catch (e) {
      log("não re-montei: " + String(e.message).slice(0, 100));
    }
  }

  log("conferência por ficha em " + ((Date.now() - t0) / 1000).toFixed(1) + "s");
  /* o custo medido desta busca (corte 7) — a mesma frase que vai à tela */
  try {
    var CustoIA = require("../nucleo/custo-ia.js");
    var frase = CustoIA.frase(CustoIA.somar(CustoIA.buscaAtual(RAIZ), RAIZ));
    if (frase) log(frase);
    /* e na tela, também quando o painel não foi remontado acima (sem
       veredito novo, remontagem que falhou): só o campo do custo, só no
       painel desta busca — ver atualizarNoPainel. JOOM_SEM_REMONTAR promete
       não mexer no painel no ar, e é respeitado. */
    if (!process.env.JOOM_SEM_REMONTAR) CustoIA.atualizarNoPainel(RAIZ);
  } catch (e) { /* medir nunca derruba a conferência */ }

  /* Fora do try de propósito — ver o cabeçalho.
     Aqui os processos que esta conferência disparou já terminaram (o `await
     rodar` e os `execFileSync` acima esperam por eles). Se a trava ainda é da
     esteira, o soltar() não solta nada e deixa o atestado de saída limpa ao
     lado do lock: é por ele que a saída da esteira libera a próxima busca sem
     depender da lista de processos do sistema (LUC-511). */
  try { require("../nucleo/trava.js").soltar(); } catch (e) {}
})();
