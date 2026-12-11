/* ============================================================
   analise-loja.js — mira uma loja do Mercado Livre e analisa o que ela vende

       node scripts/analise-loja.js --listar --loja "<número, link ou nome>"
       node scripts/analise-loja.js --listar --minha-loja
       node scripts/analise-loja.js --listar --loja ... --limite 25
       node scripts/analise-loja.js --sugerir [--quantos 25]
       node scripts/analise-loja.js --selecionar MLB1,MLB2
       node scripts/analise-loja.js --tirar MLB3
       node scripts/analise-loja.js --repetir MLB4     devolve um anúncio à fila, do zero
       node scripts/analise-loja.js --rodar [--quantos 25] [--teto-dia 150]
       node scripts/analise-loja.js --status

   POR QUE ESTE SCRIPT EXISTE
   A busca responde "vale importar ESTE produto?" a partir de uma palavra ou de
   uma foto. Aqui a pergunta parte de um vendedor: "o que esta loja vende que
   vale importar?" — a de um concorrente, que é o caso principal, ou a sua
   (`--minha-loja`, a loja conectada na Joom Pulse).

   O CAMINHO, em quatro passos, e só o último gasta consulta de fornecedor:

     1. --listar      lê os anúncios da loja na Joom Pulse (preço, vendas
                      estimadas, categoria). Nenhuma consulta à JoomPro.
     2. --sugerir     ordena pelo que a loja mais fatura (vendas × preço) e
                      pré-seleciona os primeiros, com o motivo escrito em cada um.
     3. --selecionar  você ajusta a seleção.
        --tirar
     4. --rodar       faz a 1ª PASSADA nos selecionados, uma fatia por vez:
                      fornecedor na JoomPro + a conta da margem, SEM a
                      conferência de identidade por foto.

   A 1ª PASSADA NÃO ANALISA NINGUÉM — ela separa. Sem a conferência por foto,
   o fornecedor que aparece é um candidato parecido, não o mesmo produto, e a
   margem dele é de outra peça até prova em contrário. Por isso nenhum produto
   sai daqui como "analisado": sai como "tem candidato com margem — falta
   conferir a identidade", que é a fila da 2ª passada (com visão), ou com o
   motivo de ter ficado de fora. A 2ª passada não mora neste script.

   O QUE É REAPROVEITADO, e não reescrito: a fila sai pelo MESMO
   montar-meli-do-mcp.js da busca por palavra, a demanda pelo demanda-ml.js, e
   a coleta, a conta e os cortes pela esteira.js. O que muda é a entrada — os
   anúncios escolhidos de uma loja em vez dos anúncios que casam com um termo.

   UMA FATIA POR CHAMADA, COM TETO POR DIA. A JoomPro é consultada pela sessão
   de quem usa; uma varredura sem freio é o caminho para a conta ser
   bloqueada. Cada `--rodar` faz uma fatia e para. O teto diário conta os
   anúncios enviados no dia, somando todas as lojas.

   NADA DAQUI VAI PARA O GIT: a lista, a seleção e o andamento ficam em
   dados/lojas/<vendedor>/, e dados/ inteiro é ignorado.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var cp = require("child_process");

var RAIZ = path.join(__dirname, "..");

/* Tudo sai por variável pelo mesmo motivo do JOOM_LOTE_FILA no busca-lote.js:
   a trava (scripts/testar-analise-loja.js) exercita o caminho inteiro numa
   pasta descartável, com um espião no lugar da passada, sem chegar perto da
   fila, do painel ou da sessão de verdade. */
var PASTA = process.env.JOOM_LOJAS_DIR || path.join(RAIZ, "dados", "lojas");
var ARQ_PAINEL = process.env.JOOM_LOJA_DATA || path.join(RAIZ, "data.js");
var DIR_FILA = process.env.JOOM_LOJA_FILA_DIR || path.join(RAIZ, "dados", "fila");
var PASSADA = process.env.JOOM_LOJA_PASSADA || null;
/* de onde saem o montador da fila e a esteira que a passada chama — a trava
   aponta para espiões e confere a ORDEM e o AMBIENTE de cada chamada */
var DIR_SCRIPTS = process.env.JOOM_LOJA_SCRIPTS_DIR || __dirname;

var FATIA_PADRAO = 25;
var SUGESTOES_PADRAO = 25;
/* O teto diário começa em 150 anúncios e é ajustável (--teto-dia, ou
   JOOM_LOJA_TETO_DIA). 150 é um ponto de partida conservador, não um limite
   medido: ninguém mediu a partir de quantas consultas a JoomPro bloqueia. */
var TETO_DIA_PADRAO = 150;
var MAX_TENTATIVAS = 3;
/* a passada sai com este código quando outra busca tomou a trava antes dela:
   nada foi consultado, e a rodada desfaz a tentativa e o teto */
var SAIDA_TRAVA_OCUPADA = 75;
/* a passada sai com este quando não conseguiu GRAVAR a trava (disco cheio,
   pasta sem permissão): também não consultou nada, mas não há outra busca a
   esperar, e a rodada não pode dizer que há */
var SAIDA_SEM_GRAVAR = 76;

/* As colunas que o montar-meli-do-mcp.js lê — as mesmas do buscar.js. */
var COLUNAS_DA_FILA = ["id", "productName", "productImage", "merchantName",
  "merchantCategoryL1", "merchantCategoryL2",
  "priceAmount", "priceAmountHistoricMin", "orderCount1m", "reviewsCount", "reviewsRating"];

function log(m) { console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m); }

function lerJson(arquivo, padrao) {
  try { return JSON.parse(fs.readFileSync(arquivo, "utf8").replace(/^﻿/, "")); }
  catch (e) {
    if (e.code === "ENOENT") return padrao;
    /* arquivo que existe e não se lê é falha, não ausência: tratar como vazio
       apagaria o andamento de uma loja inteira na próxima gravação */
    throw new Error("não consegui ler " + arquivo + " (" + String(e.message).slice(0, 80) + ") — " +
      "o arquivo está danificado. Guarde uma cópia, apague esse arquivo e rode de novo o mesmo comando: " +
      "a lista se refaz com --listar --loja <número do vendedor>, a seleção com --sugerir, " +
      "e o andamento e o teto do dia recomeçam do zero");
  }
}

/* Grava num arquivo ao lado e renomeia: queda no meio deixa o anterior
   inteiro, nunca um JSON pela metade. */
function gravarJson(arquivo, obj) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  var tmp = arquivo + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
  fs.renameSync(tmp, arquivo);
}

function reais(n) {
  return "R$ " + Number(n).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function diaDeHoje(agora) {
  var d = agora || new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" +
    String(d.getDate()).padStart(2, "0");
}

function pastaDa(sellerId) { return path.join(PASTA, String(sellerId)); }
function arq(sellerId, nome) { return path.join(pastaDa(sellerId), nome); }

/* ------------------------------------------------------------------ lista */

/* O retorno do cubo vira a lista da loja. Cada linha tem destino: ou é um
   anúncio da lista, ou entra em `semId`. Medida ausente continua AUSENTE
   (null) — venda não estimada não é venda zero. */
function montarLista(leitura) {
  var i = {};
  leitura.columns.forEach(function (c, k) { i[c] = k; });
  function v(l, nome) { return i[nome] != null ? l[i[nome]] : null; }
  function numero(x) { return typeof x === "number" && isFinite(x) ? x : null; }

  var anuncios = [], semId = 0, vistos = {};
  leitura.data.forEach(function (l) {
    var id = v(l, "id");
    if (id == null || id === "") { semId++; return; }
    if (vistos[id]) throw new Error("o anúncio " + id + " veio duas vezes na lista da loja — rode de novo: " +
      "node scripts/analise-loja.js --listar --loja <número do vendedor>");
    vistos[id] = true;
    anuncios.push({
      id: String(id),
      nome: v(l, "productName") || null,
      imagem: v(l, "productImage") || null,
      vendedor: v(l, "merchantName") || null,
      categoria: [v(l, "merchantCategoryL1"), v(l, "merchantCategoryL2")].filter(Boolean).join(" > ") || null,
      situacao: v(l, "listingStatus") || null,
      tipo: v(l, "listingType") || null,
      produtoDeCatalogo: v(l, "productId") || null,
      preco: numero(v(l, "priceAmount")),
      vendasMes: numero(v(l, "orderCount1m")),
      avaliacoes: numero(v(l, "reviewsCount"))
    });
  });
  if (anuncios.length + semId !== leitura.data.length) {
    throw new Error("linhas perdidas ao montar a lista: " + (anuncios.length + semId) +
      " classificadas de " + leitura.data.length + " — rode de novo: " +
      "node scripts/analise-loja.js --listar --loja <número do vendedor>");
  }
  return { anuncios: anuncios, semId: semId };
}

/* Por que um anúncio NÃO pode ir para a análise — ou null se pode.
   A consulta de fornecedor parte da foto e a conta parte do preço: sem um dos
   dois não há o que rodar, e dizer o motivo é melhor que falhar lá na frente. */
function impedimento(a) {
  if (!a.situacao) return "a Joom Pulse não informou se o anúncio está ativo";
  if (a.situacao !== "active") return "anúncio inativo (" + a.situacao + ")";
  if (!a.imagem) return "sem foto na Joom Pulse";
  if (!(a.preco > 0)) return "sem preço na Joom Pulse";
  return null;
}

/* ---------------------------------------------------------------- sugerir */

/* O RANKING, e ele é deliberadamente simples.

   pontos = vendas estimadas no mês × preço  →  receita estimada no mês

   É a pergunta que se faz olhando a loja de um concorrente: o que sustenta o
   faturamento dele? Um anúncio de R$ 15 com 300 vendas e um de R$ 450 com 10
   pesam igual, e os dois valem a consulta de fornecedor.

   Só entra na sugestão quem TEM venda estimada maior que zero. Zero estimado
   e estimativa ausente são coisas diferentes e ficam em gavetas diferentes;
   nenhuma das duas é sugerida, e as duas podem ser incluídas à mão.

   Dois anúncios com a mesma foto são o mesmo produto para a fila (ela agrupa
   por imagem): só o de maior receita é sugerido, e o outro diz de quem é
   cópia.

   Toda linha da lista tem destino, e a conta é conferida no fim — anúncio
   que some sem motivo é o defeito que este projeto mais paga caro. */
function sugerir(anuncios, opcoes) {
  opcoes = opcoes || {};
  var quantos = opcoes.quantos > 0 ? Math.floor(opcoes.quantos) : SUGESTOES_PADRAO;
  var tirados = {};
  (opcoes.tirados || []).forEach(function (id) { tirados[id] = true; });

  var fora = [], semEstimativa = [], semVenda = [], comVenda = [], tiradosNaMao = [];
  anuncios.forEach(function (a) {
    var imp = impedimento(a);
    if (imp) { fora.push({ id: a.id, gaveta: "naoPodemSerAnalisados", motivo: imp }); return; }
    if (tirados[a.id]) { tiradosNaMao.push({ id: a.id, gaveta: "tiradosPorVoce", motivo: "tirado da seleção por você" }); return; }
    if (a.vendasMes == null) { semEstimativa.push({ id: a.id, gaveta: "semEstimativa", motivo: "a Joom Pulse não tem estimativa de vendas deste anúncio" }); return; }
    if (!(a.vendasMes > 0)) { semVenda.push({ id: a.id, gaveta: "semVendaEstimada", motivo: "nenhuma venda estimada no mês" }); return; }
    comVenda.push(a);
  });

  comVenda.sort(function (x, y) {
    var px = x.vendasMes * x.preco, py = y.vendasMes * y.preco;
    if (py !== px) return py - px;
    if (y.vendasMes !== x.vendasMes) return y.vendasMes - x.vendasMes;
    return x.id < y.id ? -1 : 1;
  });

  var donoDaFoto = {}, mesmaFoto = [], unicos = [];
  comVenda.forEach(function (a) {
    if (donoDaFoto[a.imagem]) {
      mesmaFoto.push({ id: a.id, gaveta: "mesmaFoto", motivo: "mesma foto do anúncio " + donoDaFoto[a.imagem] + " — a análise trata os dois como um produto só" });
      return;
    }
    donoDaFoto[a.imagem] = a.id;
    unicos.push(a);
  });

  /* Com a lista cortada pelo limite, "nº 1 da loja" seria afirmar mais do que
     foi lido: a posição vale só entre os anúncios que vieram. */
  /* e a posição conta só quem PODE ser analisado: um anúncio inativo ou sem
     foto que fature mais não entrou na conta */
  var universo = opcoes.listaCortada
    ? "entre os anúncios que podem ser analisados, dos " + anuncios.length + " lidos (a lista foi cortada pelo limite)"
    : "entre os anúncios da loja que podem ser analisados";
  var sugeridos = unicos.slice(0, quantos).map(function (a, k) {
    var pontos = Math.round(a.vendasMes * a.preco * 100) / 100;
    return {
      id: a.id,
      origem: "sugestao",
      posicao: k + 1,
      pontos: pontos,
      motivo: "nº " + (k + 1) + " " + universo + " em receita estimada: cerca de " + reais(pontos) +
        " por mês (" + a.vendasMes + " venda(s) × " + reais(a.preco) + ") — estimativa da Joom Pulse"
    };
  });
  var alemDoCorte = unicos.slice(quantos).map(function (a) {
    return { id: a.id, gaveta: "alemDoCorte", motivo: "vende, mas ficou abaixo dos " + quantos + " primeiros em receita estimada" };
  });

  var contadores = {
    naLista: anuncios.length,
    sugeridos: sugeridos.length,
    alemDoCorte: alemDoCorte.length,
    mesmaFoto: mesmaFoto.length,
    semVendaEstimada: semVenda.length,
    semEstimativa: semEstimativa.length,
    tiradosPorVoce: tiradosNaMao.length,
    naoPodemSerAnalisados: fora.length
  };
  var soma = contadores.sugeridos + contadores.alemDoCorte + contadores.mesmaFoto +
    contadores.semVendaEstimada + contadores.semEstimativa + contadores.tiradosPorVoce +
    contadores.naoPodemSerAnalisados;
  if (soma !== anuncios.length) {
    throw new Error("a sugestão perdeu anúncio: " + soma + " classificados de " + anuncios.length +
      " — refaça a lista: node scripts/analise-loja.js --listar --loja <número do vendedor>   e depois   " +
      "node scripts/analise-loja.js --sugerir");
  }

  return {
    criterio: "receita estimada no mês = vendas estimadas × preço (dados da Joom Pulse); " +
      "só entram anúncios ativos, com foto, preço e alguma venda estimada",
    quantos: quantos,
    sugeridos: sugeridos,
    naoSugeridos: [].concat(alemDoCorte, mesmaFoto, semVenda, semEstimativa, tiradosNaMao, fora),
    contadores: contadores
  };
}

/* A seleção em disco = as sugestões de agora + o que foi escolhido à mão
   antes. Refazer a sugestão não desfaz a mão de quem editou: o incluído
   continua, e o tirado não volta.

   A ESCOLHA MANUAL É UMA LISTA PRÓPRIA (`manuais`), não a etiqueta do item.
   Na primeira versão ela era só `origem: "manual"` no item — e um anúncio
   escolhido à mão que TAMBÉM entrasse numa sugestão trocava de etiqueta. Na
   sugestão seguinte, com um corte menor ou as vendas mudadas, ele saía da
   seleção sem ninguém ter tirado. A lista guarda a decisão; a etiqueta do
   item só descreve como ele aparece agora. */
/* A DECISÃO SOBRE QUEM NÃO ESTÁ NA LISTA DE AGORA FICA GUARDADA. A lista
   refeita com --limite é cortada pelas vendas: um anúncio que vende pouco sai
   dela e continua na loja. Até 12/11 o --sugerir gravava só os tirados e os
   incluídos que estavam na lista lida; listando a loja inteira de novo, o
   tirado voltava como sugerido e gastava consulta. Quem está fora desta
   listagem fica em `tirados`/`manuais` e é contado em `foraDestaListagem` —
   não entra em `itens`, porque não há linha do cubo para analisá-lo agora. */
function montarSelecao(lista, anterior, opcoes) {
  anterior = anterior || { itens: [], tirados: [] };
  var porId = {};
  lista.anuncios.forEach(function (a) { porId[a.id] = a; });
  var tirados = (anterior.tirados || []).slice();
  var s = sugerir(lista.anuncios, { quantos: opcoes && opcoes.quantos, tirados: tirados,
    listaCortada: !!lista.cortadoPeloLimite });
  var motivoFora = foraDaLista(lista);
  var foraDestaListagem = tirados.filter(function (id) { return !porId[id]; })
    .map(function (id) { return { id: id, decisao: "tirado", motivo: motivoFora }; });

  /* seleção gravada antes de existir a lista `manuais`: vale a etiqueta */
  var manuais = (anterior.manuais || (anterior.itens || []).filter(function (i) { return i.origem === "manual"; })
    .map(function (i) { return i.id; }))
    .filter(function (id) { return !porId[id] || !impedimento(porId[id]); });   /* deixou de poder: sai, e a sugestão diz o motivo */
  manuais.forEach(function (id) {
    if (!porId[id]) foraDestaListagem.push({ id: id, decisao: "incluido", motivo: motivoFora });
  });
  var ehManual = {};
  manuais.forEach(function (id) { ehManual[id] = true; });

  var itens = s.sugeridos.map(function (i) {
    return ehManual[i.id] ? Object.assign({}, i, { escolhidoPorVoce: true }) : i;
  });
  var jaTem = {};
  itens.forEach(function (i) { jaTem[i.id] = true; });
  manuais.forEach(function (id) {
    if (jaTem[id] || !porId[id]) return;
    itens.push(itemManual(porId[id]));
    jaTem[id] = true;
  });

  return {
    sellerId: lista.loja.sellerId,
    geradoEm: new Date().toISOString(),
    criterio: s.criterio,
    quantos: s.quantos,
    itens: itens,
    manuais: manuais,
    tirados: tirados,
    foraDestaListagem: foraDestaListagem,
    naoSugeridos: s.naoSugeridos.filter(function (n) { return !jaTem[n.id]; }),
    contadores: s.contadores
  };
}

function itemManual(a) {
  return {
    id: a.id, origem: "manual", posicao: null, escolhidoPorVoce: true,
    pontos: a.vendasMes != null ? Math.round(a.vendasMes * a.preco * 100) / 100 : null,
    motivo: "escolhido por você" + (a.vendasMes == null ? " (sem estimativa de vendas na Joom Pulse)"
      : " (" + a.vendasMes + " venda(s) estimada(s) no mês × " + reais(a.preco) + ")")
  };
}

function separarIds(texto) {
  return String(texto || "").split(/[\s,;]+/).map(function (s) { return s.trim().toUpperCase().replace(/^MLB-/, "MLB"); })
    .filter(Boolean);
}

function incluirNaSelecao(lista, selecao, ids) {
  var porId = {};
  lista.anuncios.forEach(function (a) { porId[a.id] = a; });
  var recusados = [], incluidos = [], jaEstavam = [], avisos = [];
  ids.forEach(function (id) {
    var a = porId[id];
    if (!a) { recusados.push({ id: id, motivo: "não está na lista desta loja — atualize a lista: node scripts/analise-loja.js --listar --loja " + lista.loja.sellerId }); return; }
    var imp = impedimento(a);
    if (imp) { recusados.push({ id: id, motivo: imp }); return; }
    /* a decisão fica registrada mesmo que ele já esteja na seleção como
       sugestão: é ela que o segura quando a sugestão mudar */
    selecao.manuais = selecao.manuais || [];
    if (selecao.manuais.indexOf(id) < 0) selecao.manuais.push(id);
    var gemeo = selecao.itens.filter(function (i) { return i.id !== id && porId[i.id] && porId[i.id].imagem === a.imagem; })[0];
    if (gemeo) avisos.push({ id: id, aviso: "tem a mesma foto do " + gemeo.id + ", que já está na seleção — cada um é medido numa fatia diferente" });
    var ja = selecao.itens.filter(function (i) { return i.id === id; })[0];
    if (ja) { ja.escolhidoPorVoce = true; jaEstavam.push(id); return; }
    selecao.itens.push(itemManual(a));
    selecao.tirados = (selecao.tirados || []).filter(function (t) { return t !== id; });
    selecao.naoSugeridos = (selecao.naoSugeridos || []).filter(function (n) { return n.id !== id; });
    incluidos.push(id);
  });
  return { incluidos: incluidos, jaEstavam: jaEstavam, recusados: recusados, avisos: avisos };
}

function tirarDaSelecao(lista, selecao, ids) {
  var naLista = {};
  lista.anuncios.forEach(function (a) { naLista[a.id] = true; });
  var recusados = [], tirados = [], naoEstavam = [];
  ids.forEach(function (id) {
    /* quem está na seleção sai mesmo fora da lista de agora: é o que o --rodar
       manda fazer com o anúncio que saiu da loja */
    var naSelecao = selecao.itens.some(function (i) { return i.id === id; }) || (selecao.manuais || []).indexOf(id) >= 0;
    if (!naLista[id] && !naSelecao) { recusados.push({ id: id, motivo: "não está na lista desta loja — atualize a lista: node scripts/analise-loja.js --listar --loja " + lista.loja.sellerId }); return; }
    var antes = selecao.itens.length;
    selecao.itens = selecao.itens.filter(function (i) { return i.id !== id; });
    selecao.manuais = (selecao.manuais || []).filter(function (m) { return m !== id; });
    if (selecao.itens.length === antes) naoEstavam.push(id); else tirados.push(id);
    /* fica registrado mesmo que não estivesse: é o que impede a próxima
       sugestão de trazê-lo de volta */
    if ((selecao.tirados || []).indexOf(id) < 0) (selecao.tirados = selecao.tirados || []).push(id);
  });
  return { tirados: tirados, naoEstavam: naoEstavam, recusados: recusados };
}

/* ------------------------------------------------------------- andamento */

function processoVivo(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

/* UMA RODADA POR VEZ NA MÁQUINA — e a trava da esteira não basta para isso.
   A esteira só toma a trava dela quando começa; antes disso a passada já abriu
   o pedido, gravou a fila e mediu a demanda. Duas rodadas de lojas diferentes
   passavam as duas pela pergunta "a esteira está ocupada?" (nenhuma tinha
   chegado lá) e a segunda sobrescrevia o pedido e a fila da primeira.

   Esta trava cobre a rodada INTEIRA: da escolha da fatia até a leitura do
   painel. Arquivo criado com "wx" (falha se existir), com o processo dono
   dentro; dono morto é trava órfã e sai do caminho sozinha.

   O que ela NÃO cobre: uma busca comum (buscar.js) iniciada no meio de uma
   rodada. O buscar.js tem a mesma janela antes da esteira, e fechá-la é
   mexer nele. Se acontecer, a conferência do pedido no fim da rodada recusa
   o painel trocado e os anúncios voltam para a fila como erro. */
var ARQ_RODADA = path.join(PASTA, ".rodada.lock");

/* RECUPERAR TRAVA ÓRFÃ É UMA SEÇÃO CRÍTICA, e a primeira versão não tratava
   como tal: lia o dono, via que estava morto e apagava o arquivo. Entre a
   leitura e o apagar, outro processo podia ter recuperado a mesma órfã e
   gravado a dele — e o primeiro apagava a trava VIVA do segundo e criava a
   sua. Dois donos, cada um certo de que era o único.

   Agora só recupera quem segura um segundo arquivo, criado com "wx" (um só
   consegue). Com ele na mão o dono é lido DE NOVO: se nesse meio-tempo
   alguém vivo assumiu, desiste. E a trava nova nasce com "wx" também — se
   uma rodada comum entrou no instante entre o apagar e o criar, quem perde
   é o recuperador, que recusa.

   Quem encontra a recuperação em andamento recusa e pede para repetir: é
   questão de milissegundos. Recuperação que ficou para trás (o processo
   morreu com o arquivo na mão) sai sozinha depois de RECUPERACAO_VELHA_MS. */
var ARQ_RECUPERANDO = ARQ_RODADA + ".recuperando";
var RECUPERACAO_VELHA_MS = 30000;

function donoDaRodada() {
  try { return JSON.parse(fs.readFileSync(ARQ_RODADA, "utf8")); }
  catch (e) { return e.code === "ENOENT" ? undefined : null; }   /* undefined = não há trava; null = ilegível */
}

/* A TRAVA NASCE INTEIRA. Criar com "wx" e escrever depois deixa um instante
   em que o arquivo existe vazio: quem chegasse nesse instante lia "ilegível",
   concluía "órfã" e tomava a trava de um processo vivo. O conteúdo é gravado
   num arquivo ao lado e ligado ao nome final com link(), que falha se o nome
   já existe e nunca expõe arquivo pela metade. Onde o sistema de arquivos não
   aceita link, volta ao "wx" — e aí vale a segunda defesa: trava ilegível
   com menos de TRAVA_NOVA_MS é tratada como viva. */
var TRAVA_NOVA_MS = 10000;

function criarRodada() {
  var conteudo = JSON.stringify({ pid: process.pid, desde: new Date().toISOString() });
  var ao_lado = ARQ_RODADA + "." + process.pid + ".novo";
  fs.writeFileSync(ao_lado, conteudo, "utf8");
  try {
    fs.linkSync(ao_lado, ARQ_RODADA);
  } catch (e) {
    if (e.code === "EEXIST") throw e;
    fs.writeFileSync(ARQ_RODADA, conteudo, { encoding: "utf8", flag: "wx" });   /* sem link(): o jeito antigo */
  } finally {
    try { fs.unlinkSync(ao_lado); } catch (e2) { /* já saiu */ }
  }
}

/* Há alguém vivo segurando? `dono` vem de donoDaRodada(): objeto, null
   (ilegível) ou undefined (não há trava). */
function rodadaViva(dono) {
  if (dono === undefined) return false;
  if (dono === null) {
    try { return Date.now() - fs.statSync(ARQ_RODADA).mtimeMs < TRAVA_NOVA_MS; }
    catch (e) { return false; }
  }
  return dono.pid !== process.pid && processoVivo(dono.pid);
}

function tomarRodada() {
  fs.mkdirSync(PASTA, { recursive: true });
  try { criarRodada(); return { ok: true }; }
  catch (e) { if (e.code !== "EEXIST") throw e; }

  var dono = donoDaRodada();
  if (rodadaViva(dono)) {
    return { ok: false, pid: dono ? dono.pid : null, desde: dono ? dono.desde : null, recuperando: !dono };
  }

  /* órfã (dono morto, ou arquivo ilegível): só um recupera */
  try {
    fs.writeFileSync(ARQ_RECUPERANDO, String(process.pid), { encoding: "utf8", flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    try {
      if (Date.now() - fs.statSync(ARQ_RECUPERANDO).mtimeMs > RECUPERACAO_VELHA_MS) fs.unlinkSync(ARQ_RECUPERANDO);
    } catch (e2) { /* já saiu */ }
    return { ok: false, pid: null, desde: null, recuperando: true };
  }
  try {
    var agora = donoDaRodada();
    if (rodadaViva(agora)) {
      return { ok: false, pid: agora ? agora.pid : null, desde: agora ? agora.desde : null, recuperando: !agora };
    }
    try { fs.unlinkSync(ARQ_RODADA); } catch (e3) { if (e3.code !== "ENOENT") throw e3; }
    try { criarRodada(); return { ok: true }; }
    catch (e4) {
      if (e4.code !== "EEXIST") throw e4;
      var novo = donoDaRodada();
      return { ok: false, pid: novo ? novo.pid : null, desde: novo ? novo.desde : null };
    }
  } finally {
    try { fs.unlinkSync(ARQ_RECUPERANDO); } catch (e5) { /* já saiu */ }
  }
}

function soltarRodada() {
  try {
    var dono = JSON.parse(fs.readFileSync(ARQ_RODADA, "utf8"));
    if (dono.pid === process.pid) fs.unlinkSync(ARQ_RODADA);
  } catch (e) { /* não há o que soltar */ }
}

/* ITEM PRESO EM "rodando" VOLTA PARA A FILA.
   O busca-lote.js marca "rodando" antes de começar e só olha "pendente" na
   volta: um processo morto no meio deixa o item preso para sempre, sem erro.
   Numa análise que dura dias isso é o defeito central. Aqui a execução grava
   quem está rodando; se esse processo não existe mais, os itens voltam a
   pendente — e se existe, a segunda chamada é recusada. */
function recuperarInterrompidos(andamento, souDonoDaRodada) {
  var ex = andamento.execucao;
  /* Quem chega aqui com a trava de rodada da máquina na mão é o único
     rodando: um processo vivo com o número gravado só pode ser OUTRO programa
     que reaproveitou o número. Sem essa certeza (uso isolado da função),
     processo vivo é rodada viva. */
  if (!souDonoDaRodada && ex && processoVivo(ex.pid) && ex.pid !== process.pid) {
    return { ocupada: true, pid: ex.pid, desde: ex.desde };
  }
  var voltaram = 0;
  Object.keys(andamento.itens).forEach(function (id) {
    if (andamento.itens[id].estado === "rodando") {
      andamento.itens[id].estado = "pendente";
      andamento.itens[id].motivo = "a rodada anterior foi interrompida antes de terminar";
      voltaram++;
    }
  });
  andamento.execucao = null;
  return { ocupada: false, voltaram: voltaram };
}

/* A próxima fatia: selecionados que ainda não têm resultado, na ordem da
   seleção. Quem falhou volta, mas depois de quem nunca rodou, e no máximo
   MAX_TENTATIVAS vezes — falha que se repete três vezes não é azar de rede.

   O limite conta TENTATIVAS, não erros: uma rodada interrompida devolve o
   item como "pendente" com a tentativa já contada, e conferir o limite só em
   quem está em "erro" deixava a interrupção repetida consultar para sempre. */
function proximaFatia(selecao, andamento, quantos, impedidos, fotoDe) {
  impedidos = impedidos || {};
  fotoDe = fotoDe || {};
  var novos = [], repetir = [], desistidos = [], barrados = [];
  selecao.itens.forEach(function (i) {
    var e = andamento.itens[i.id];
    if (e && e.estado !== "pendente" && e.estado !== "erro") return;   /* feito, ou rodando */
    if (impedidos[i.id]) { barrados.push(i.id); return; }
    if (e && (e.tentativas || 0) >= MAX_TENTATIVAS) { desistidos.push(i.id); return; }
    if (!e || e.estado === "pendente") novos.push(i.id); else repetir.push(i.id);
  });
  /* UMA FOTO POR FATIA. A fila agrupa anúncios de mesma foto e mede só o mais
     barato do grupo — preço, título e kit são dele. Dois anúncios da mesma
     foto na mesma fatia fariam um receber o veredito calculado sobre o outro
     (um "Kit 10" de R$ 89,90 saindo como "não fecha a margem" pela conta do
     avulso de R$ 12,90). O segundo fica para a fatia seguinte, onde é medido
     por conta própria. */
  var ids = [], adiados = [], fotoUsada = {};
  novos.concat(repetir).forEach(function (id) {
    if (ids.length >= Math.max(0, quantos)) return;
    var foto = fotoDe[id];
    if (foto && fotoUsada[foto]) { adiados.push({ id: id, mesmaFotoDe: fotoUsada[foto] }); return; }
    if (foto) fotoUsada[foto] = id;
    ids.push(id);
  });
  return { ids: ids, restam: novos.length + repetir.length, desistidos: desistidos, impedidos: barrados, adiados: adiados };
}

/* Por que um anúncio da seleção não está na lista lida. Com a lista cortada
   pelo --limite, a ausência NÃO diz que ele saiu da loja: diz só que vendeu
   menos que os lidos. */
var FORA_DO_LIMITE = "ficou fora do limite desta listagem";
function foraDaLista(lista) {
  return lista.cortadoPeloLimite ? FORA_DO_LIMITE + " (a lista foi lida com --limite " + lista.limite + ")"
    : "não está mais na lista da loja";
}

/* A SELEÇÃO FOI FEITA SOBRE UMA LISTA, E A LISTA MUDA. Entre o --sugerir e o
   --rodar a pessoa pode refazer o --listar: um anúncio selecionado pode ter
   ficado inativo, perdido a foto ou o preço, ou saído da loja. A seleção em
   disco não sabe disso. Sem conferir de novo, o anúncio inativo gastava
   consulta de fornecedor e teto do dia, e o sem preço derrubava a fatia
   inteira lá no montador da fila.
   Devolve { id: motivo } dos selecionados que, na lista DE AGORA, não podem
   ir para a análise. */
function impedidosAgora(lista, selecao) {
  var porId = {}, fora = {};
  lista.anuncios.forEach(function (a) { porId[a.id] = a; });
  selecao.itens.forEach(function (i) {
    var a = porId[i.id];
    var motivo = a ? impedimento(a) : foraDaLista(lista);
    if (motivo) fora[i.id] = motivo;
  });
  return fora;
}

/* As linhas do cubo dos anúncios escolhidos, no formato que a fila lê. */
function brutoDaFatia(lista, ids) {
  var i = {};
  lista.bruto.columns.forEach(function (c, k) { i[c] = k; });
  COLUNAS_DA_FILA.forEach(function (c) {
    if (i[c] == null) throw new Error("a lista da loja não tem a coluna " + c + " — refaça a lista: " +
      "node scripts/analise-loja.js --listar --loja " + lista.loja.sellerId);
  });
  var querer = {};
  ids.forEach(function (id) { querer[id] = true; });
  var data = lista.bruto.data.filter(function (l) { return querer[l[i.id]]; })
    .map(function (l) { return COLUNAS_DA_FILA.map(function (c) { return l[i[c]]; }); });
  if (data.length !== ids.length) {
    throw new Error("a fatia pede " + ids.length + " anúncio(s) e a lista tem " + data.length +
      " deles — a lista mudou; refaça: node scripts/analise-loja.js --listar --loja " + lista.loja.sellerId +
      "   e depois   node scripts/analise-loja.js --sugerir --loja " + lista.loja.sellerId);
  }
  return { columns: COLUNAS_DA_FILA, data: data, totalRows: data.length };
}

/* ------------------------------------------------------- ler o resultado */

function lerPainel() {
  var src = fs.readFileSync(ARQ_PAINEL, "utf8");
  var m = src.match(/window\.JOOM_DATA\s*=\s*([\s\S]*?);?\s*$/);
  if (!m) throw new Error("o painel montado não tem o formato esperado — rode de novo: node scripts/analise-loja.js --rodar");
  return JSON.parse(m[1].replace(/;\s*$/, ""));
}

/* O QUE ACONTECEU COM CADA ANÚNCIO DA FATIA.
   Lê o painel que a esteira acabou de montar e devolve um destino por id.
   As listas são as do montar-data.js, com os nomes de lá.

   Três regras que não se negociam:

   · NADA VIRA "feito" SEM DESTINO. Anúncio que não aparece em lista nenhuma
     sai como erro — nunca como "sem fornecedor", que é uma afirmação.
   · FALHA DE COLETA NÃO É "SEM FORNECEDOR". Se a consulta à JoomPro falhou,
     o item volta para a fila; "sem fornecedor" só vale quando a consulta
     respondeu inteira e não havia candidato (é a regra da coleta incompleta,
     logo abaixo, que decide).
   · QUEM PASSOU NA CONTA NÃO FOI ANALISADO. Sem conferência de identidade o
     destino é "candidato com margem", e ele pede a 2ª passada.
   · KIT COM A QUANTIDADE "A CONFIRMAR" NÃO TEM MARGEM AFIRMÁVEL. Quando só uma
     das pontas disse quantas peças vão por venda (o anúncio fala em kit de
     50 e a variante do fornecedor não diz quantidade, ou o contrário), a
     conta escolhe um extremo e guarda o outro como alternativa. O card diz
     "a confirmar"; aqui, ler só a lista em que o anúncio caiu daria "fora:
     não fecha a margem" definitivo num caso e "a margem passa" no outro —
     os dois com um número de uma peça contra um conjunto. Vira um destino
     próprio, que não é corte e segue para a 2ª passada.
   · COLETA INCOMPLETA NÃO DÁ CORTE DEFINITIVO. Se parte dos candidatos veio
     sem preço, "não fecha a margem" pode ser só o que faltou medir: o item
     volta para a fila em vez de sair como "fora". Só o resultado a FAVOR
     (tem candidato com margem) é mantido, e fica marcado como incompleto. */
/* `pesoEstimadoDe`: função que diz se o produto usou o peso padrão; `false`
   quando a configuração não pôde ser lida (aí o destino diz que não deu para
   conferir); ausente quando ninguém perguntou. */
function opcaoAConfirmar(f) {
  return require("../nucleo/conta-do-produto.js").opcaoAConfirmar(f);
}

function classificar(painel, referencias, ids, pesoEstimadoDe) {
  var alvoDe = {};
  Object.keys(referencias || {}).forEach(function (alvo) {
    (referencias[alvo] || []).forEach(function (r) { if (r && r.id) alvoDe[r.id] = alvo; });
    alvoDe[alvo] = alvo;
  });
  function indice(lista) {
    var o = {};
    (lista || []).forEach(function (x) { if (x && x.id) o[x.id] = x; });
    return o;
  }
  var em = {
    achados: indice(painel.achados),
    semIdentidade: indice(painel.semIdentidade),
    abaixoDaMargem: indice(painel.abaixoDaMargem),
    abaixoDaDemanda: indice(painel.abaixoDaDemanda),
    semMedida: indice(painel.semMedida),
    semVariante: indice(painel.semVariante),
    visaoReprovou: indice(painel.visaoReprovou),
    semFornecedor: indice(painel.semFornecedor),
    falhas: indice(painel.falhasFornecedor)
  };
  function pendente(x) {
    var d = x && x.venda && x.venda.demanda;
    return !!(d && d.aprovacao === "pendente");
  }
  function quantidadeAConfirmar(x) {
    var f = x && x.custo && (x.custo.fornecedores || [])[0];
    return (f && f.quantidade && f.quantidade.aConfirmar) || null;
  }
  /* a medida que o anúncio declara e que nenhuma opção do fornecedor diz
     (status "sem"): a regra de preço escolheu uma opção sem medida, e ela
     pode ser outra (115 mm com o custo de 180 mm). O card e o relatório já a
     tratam como pendência da conta. */
  function medidaAConfirmar(x) {
    var f = x && x.custo && (x.custo.fornecedores || [])[0];
    var m = f && f.medida;
    if (!m || m.status !== "sem") return null;
    return "o anúncio declara " + (m.alvo || "uma medida") + " e nenhuma opção do fornecedor diz a medida";
  }
  /* o fim de um motivo de corte: quem tem a foto aprovada numa conferência
     anterior não é "identidade não conferida" */
  function sobreAIdentidade(x) {
    return fotoConferida(x) ? " — a foto do fornecedor foi conferida numa conferência anterior" : " — identidade não conferida";
  }
  function fotoConferida(x) {
    var f = x && x.custo && (x.custo.fornecedores || [])[0];
    return !!(f && (f.visaoMatch === true || (f.conferencia && f.conferencia.aprovado === true)));
  }
  function identidadeConfirmada(x) {
    var f = x && x.custo && (x.custo.fornecedores || [])[0];
    if (!fotoConferida(x)) return false;
    /* a foto conferida não diz QUAL opção de compra do fornecedor é o
       produto: com mais de uma opção e nenhuma confirmada, o preço pode ser
       o de outra. É a mesma pergunta do card e do relatório. */
    return !opcaoAConfirmar(f);
  }

  var saida = {};
  ids.forEach(function (id) {
    var alvo = alvoDe[id];
    if (!alvo) {
      saida[id] = { estado: "erro", motivo: "não entrou na fila desta rodada" };
      return;
    }
    /* O VEREDITO É DE QUEM FOI MEDIDO. Se a fila agrupou este anúncio com
       outro, a conta rodou com o preço e o título do outro: copiar o destino
       seria afirmar sobre este o que se mediu naquele. Volta para a fila, e a
       fatia seguinte o leva sozinho (ver proximaFatia). */
    if (alvo !== id) {
      saida[id] = { estado: "erro", agrupadoCom: alvo,
        motivo: "a fila juntou este anúncio com o " + alvo + " (mesma foto) e mediu só aquele — este volta para a fila para ser medido por conta própria" };
      return;
    }
    var r = { estado: "feito", agrupadoCom: null, segundaPassada: false };
    var x;
    if ((x = em.achados[alvo])) {
      if (identidadeConfirmada(x)) {
        r.situacao = "identidade-confirmada";
        /* "passou na demanda" só se a demanda foi medida: pendente não é passar */
        r.motivo = (pendente(x) ? "passou na margem (a demanda não foi medida)" : "passou na margem e na demanda") +
          ", com o fornecedor em destaque conferido numa conferência anterior";
      } else if (fotoConferida(x)) {
        r.situacao = "foto-conferida-opcao-a-confirmar";
        r.motivo = "a margem calculada passa, com a opção de compra que a regra de preço escolheu — a foto do fornecedor foi conferida numa conferência anterior, falta conferir se a opção (cor, tamanho, modelo) é o produto";
        r.segundaPassada = true;
      } else {
        r.situacao = "candidato-com-margem";
        r.motivo = "tem candidato de fornecedor e a margem passa — a identidade NÃO foi conferida";
        r.segundaPassada = true;
      }
    } else if ((x = em.semIdentidade[alvo])) {
      r.situacao = "candidato-com-margem";
      r.motivo = "tem candidato de fornecedor e a margem passa — a identidade NÃO foi conferida";
      r.segundaPassada = true;
    } else if ((x = em.abaixoDaMargem[alvo]) && typeof x.contribuicaoAferida !== "number") {
      /* a lista de "abaixo da margem" do painel também recebe quem NÃO TEVE
         CONTA (faltou preço ou custo do candidato). Isso não é margem baixa:
         é margem não medida, e volta para a fila. */
      saida[id] = { estado: "erro", agrupadoCom: null,
        motivo: "sem conta possível — faltou preço ou custo do candidato; a margem não foi medida (não é corte), volta para a fila" };
      return;
    } else if ((x = em.abaixoDaMargem[alvo])) {
      r.situacao = "abaixo-da-margem";
      r.contribuicaoPct = typeof x.contribuicaoAferida === "number" ? x.contribuicaoAferida : null;
      r.motivo = "o candidato mais próximo não fecha a margem mínima" +
        (r.contribuicaoPct != null ? " (contribuição de " + r.contribuicaoPct.toFixed(1).replace(".", ",") + "%)" : "") +
        sobreAIdentidade(x);
    } else if ((x = em.abaixoDaDemanda[alvo])) {
      r.situacao = "abaixo-da-demanda";
      /* o corte é pela demanda, que é do anúncio: nem a opção de compra nem a
         quantidade do kit o desfazem — mas também não deixam afirmar a margem */
      var fDemanda = (x.custo && (x.custo.fornecedores || [])[0]) || null;
      var qtdDemanda = quantidadeAConfirmar(x), medDemanda = medidaAConfirmar(x);
      r.motivo = (opcaoAConfirmar(fDemanda)
        ? "a demanda medida ficou abaixo do mínimo (a margem não pode ser afirmada: a opção de compra do fornecedor ainda não foi conferida)"
        : qtdDemanda || medDemanda ? "a demanda medida ficou abaixo do mínimo (a margem não pode ser afirmada: " + [qtdDemanda, medDemanda].filter(Boolean).join("; ") + ")"
        : "a margem passa, mas a demanda medida ficou abaixo do mínimo") + sobreAIdentidade(x);
      if (qtdDemanda) r.quantidadeAConfirmar = qtdDemanda;
      if (medDemanda) r.medidaAConfirmar = medDemanda;
    } else if ((x = em.semMedida[alvo])) {
      r.situacao = "sem-medida";
      r.motivo = "nenhum candidato vende a medida que o anúncio declara";
    } else if ((x = em.semVariante[alvo])) {
      /* o painel corta quem ficou sem nenhum candidato cuja opção de compra
         (cor, tamanho, modelo) foi confirmada como o produto. É um destino
         que o painel DIZ; sem lê-lo o anúncio virava "o painel não diz o que
         aconteceu" e gastava consulta e teto mais duas vezes. */
      r.situacao = "sem-opcao-confirmada";
      r.motivo = "nenhum candidato tem a opção de compra (cor, tamanho, modelo) confirmada como o produto — sem isso o preço pode ser o de outra opção";
    } else if ((x = em.visaoReprovou[alvo])) {
      r.situacao = "identidade-reprovada";
      r.motivo = "a conferência reprovou todos os candidatos";
    } else if ((x = em.semFornecedor[alvo])) {
      r.situacao = "sem-fornecedor";
      r.motivo = "nenhum candidato de fornecedor sobrou: ou a JoomPro não devolveu nenhum, ou as peneiras cortaram todos os que vieram";
    } else if (em.falhas[alvo]) {
      saida[id] = { estado: "erro", agrupadoCom: r.agrupadoCom,
        motivo: "a consulta de fornecedor falhou — volta para a fila" };
      return;
    } else {
      saida[id] = { estado: "erro", agrupadoCom: r.agrupadoCom,
        motivo: "o painel montado não diz o que aconteceu com este anúncio" };
      return;
    }
    var qtd = quantidadeAConfirmar(x), medida = medidaAConfirmar(x);
    if ((qtd || medida) && ["candidato-com-margem", "identidade-confirmada", "foto-conferida-opcao-a-confirmar", "abaixo-da-margem"].indexOf(r.situacao) >= 0) {
      var conferida = r.situacao === "identidade-confirmada" || r.situacao === "foto-conferida-opcao-a-confirmar";
      var opcaoPendente = r.situacao === "foto-conferida-opcao-a-confirmar";
      r.situacao = "margem-a-confirmar";
      if (qtd) r.quantidadeAConfirmar = qtd;
      if (medida) r.medidaAConfirmar = medida;
      r.segundaPassada = true;
      r.motivo = "a margem não pode ser afirmada: " + [qtd, medida].filter(Boolean).join("; ") +
        (opcaoPendente ? " — a foto do fornecedor foi conferida numa conferência anterior; a opção de compra segue a confirmar"
          : conferida ? "" : sobreAIdentidade(x));
    }
    /* SEM A VISÃO, NINGUÉM LEU O NOME DAS OPÇÕES DE COMPRA. Com mais de uma
       opção e nenhuma confirmada, o custo do destaque é o da opção que a regra
       de preço escolheu, e pode ser o de outra (o Pro no lugar do básico). Um
       corte por margem calculado sobre ele não é definitivo: é a mesma classe
       da quantidade a confirmar, e segue para a 2ª passada, que lê a opção.
       O corte por demanda fica: a demanda é do anúncio, não da opção. */
    var destaque = x && x.custo && (x.custo.fornecedores || [])[0];
    if (destaque && opcaoAConfirmar(destaque)) {
      if (["candidato-com-margem", "foto-conferida-opcao-a-confirmar", "abaixo-da-margem", "abaixo-da-demanda", "margem-a-confirmar"].indexOf(r.situacao) >= 0) r.opcaoAConfirmar = true;
      if (r.situacao === "abaixo-da-margem") {
        r.situacao = "opcao-a-confirmar";
        r.segundaPassada = true;
        r.motivo = "a margem não pode ser afirmada: o custo é de uma opção de compra do fornecedor (cor, tamanho, modelo" +
          (destaque.varianteDe > 1 ? "; " + destaque.varianteDe + " no total" : "") + ") que ainda não foi conferida, e pode não ser o produto" +
          (r.contribuicaoPct != null ? " (com essa opção, contribuição de " + r.contribuicaoPct.toFixed(1).replace(".", ",") + "%)" : "") +
          sobreAIdentidade(x);
      } else if (r.situacao === "candidato-com-margem") {
        r.motivo = "tem candidato de fornecedor e a margem calculada passa, com a opção de compra que a regra de preço escolheu — falta conferir se ela é o produto, e a identidade NÃO foi conferida";
      }
    }
    if (em.falhas[alvo]) {
      if (!r.segundaPassada && r.situacao !== "identidade-confirmada") {
        saida[id] = { estado: "erro", agrupadoCom: r.agrupadoCom,
          motivo: "a consulta de fornecedor veio incompleta — \"" + (NOME_DA_SITUACAO[r.situacao] || r.situacao) +
            "\" não pode ser afirmado; volta para a fila" };
        return;
      }
      r.coletaComFalha = true;
    }
    if (pendente(x)) r.demandaPendente = true;
    if (fotoConferida(x)) r.fotoConferida = true;
    if (pesoEstimadoDe !== undefined && x.custo && (x.custo.fornecedores || []).length) {
      if (!pesoEstimadoDe) r.pesoNaoConferido = true;
      else if (pesoEstimadoDe(x)) {
        r.pesoEstimado = true;
        /* do lado a favor, o peso padrão é pendência: o card não pinta de
           verde a margem que depende dele. No corte, não (nem o card). */
        var POSITIVAS = ["identidade-confirmada", "candidato-com-margem", "foto-conferida-opcao-a-confirmar"];
        if (POSITIVAS.indexOf(r.situacao) >= 0) r.motivo += " (o frete foi calculado pelo peso padrão: a partir do frete grátis, a margem depende dele)";
      }
    }
    saida[id] = r;
  });
  return saida;
}

/* O frete da conta usa o peso do pacote. Sem peso informado para o produto,
   entra o peso padrão da memória de custos — um chute. Devolve a função que
   diz, por produto, se foi esse o caso; a mesma pergunta que o montar-data.js
   faz para avisar no painel. Sem conseguir carregar a configuração, devolve
   null, e o resumo diz que não deu para conferir de onde veio o peso. */
function medidorDePeso() {
  try {
    var Custos = require("../nucleo/custos.js");
    var Conta = require("../nucleo/conta-do-produto.js");
    var custos = Custos.lerCustos(), pesos = Custos.lerPesosInformados();
    return function (x) { return !!Conta.parametros(custos, Conta.medidoDo(x, pesos[x.id])).pesoEstimado; };
  } catch (e) { return null; }
}

var NOME_DA_SITUACAO = {
  "candidato-com-margem": "candidato com margem — falta conferir a identidade (2ª passada)",
  "margem-a-confirmar": "margem a confirmar — a quantidade por venda ou a medida do anúncio não está confirmada no fornecedor (2ª passada)",
  "opcao-a-confirmar": "margem a confirmar — o custo é de uma opção de compra do fornecedor (cor, tamanho, modelo) que ainda não foi conferida (2ª passada)",
  "foto-conferida-opcao-a-confirmar": "candidato com margem — a foto do fornecedor já foi conferida, falta conferir a opção de compra (2ª passada)",
  "identidade-confirmada": "identidade já conferida numa conferência anterior",
  /* sem o parêntese "identidade não conferida": quem tem a foto conferida
     numa conferência anterior também cai aqui. A conta à parte está no
     --status ("dos cortes, com a identidade não conferida"). */
  "abaixo-da-margem": "fora: o candidato mais próximo não fecha a margem",
  "abaixo-da-demanda": "fora: demanda abaixo do mínimo",
  "sem-fornecedor": "fora: nenhum candidato de fornecedor sobrou",
  "sem-medida": "fora: nenhum candidato na medida do anúncio",
  "sem-opcao-confirmada": "fora: nenhum candidato com a opção de compra confirmada como o produto",
  "identidade-reprovada": "fora: a conferência reprovou os candidatos"
};

/* Os contadores da loja: quantos selecionados, e o destino de cada um.
   A soma fecha com a seleção — é a mesma aritmética do montar-meli-do-mcp. */
function contar(selecao, andamento, impedidos) {
  impedidos = impedidos || {};
  var c = { selecionados: selecao.itens.length, aguardando: 0, rodando: 0, comErro: 0, impedidos: 0,
    primeiraPassadaFeita: 0, porSituacao: {}, demandaPendente: 0, paraSegundaPassada: 0, coletaIncompleta: 0, semNovaTentativa: 0, pesoEstimado: 0, pesoNaoConferido: 0, opcaoAConfirmar: 0, cortesSemIdentidade: 0 };
  var CORTES = ["abaixo-da-margem", "abaixo-da-demanda"];
  selecao.itens.forEach(function (i) {
    var e = andamento.itens[i.id];
    /* quem já tem resultado fica com ele; o impedimento barra só o que ainda ia rodar */
    if (impedidos[i.id] && (!e || e.estado === "pendente" || e.estado === "erro")) { c.impedidos++; return; }
    if (e && (e.estado === "pendente" || e.estado === "erro") && (e.tentativas || 0) >= MAX_TENTATIVAS) { c.comErro++; c.semNovaTentativa++; return; }
    if (!e || e.estado === "pendente") { c.aguardando++; return; }
    if (e.estado === "rodando") { c.rodando++; return; }
    if (e.estado === "erro") { c.comErro++; return; }
    c.primeiraPassadaFeita++;
    c.porSituacao[e.situacao] = (c.porSituacao[e.situacao] || 0) + 1;
    if (e.demandaPendente) c.demandaPendente++;
    if (e.segundaPassada) c.paraSegundaPassada++;
    if (e.coletaComFalha) c.coletaIncompleta++;
    if (e.pesoEstimado) c.pesoEstimado++;
    if (e.opcaoAConfirmar) c.opcaoAConfirmar++;
    if (CORTES.indexOf(e.situacao) >= 0 && !e.fotoConferida) c.cortesSemIdentidade++;
    if (e.pesoNaoConferido) c.pesoNaoConferido++;
  });
  if (c.aguardando + c.rodando + c.comErro + c.impedidos + c.primeiraPassadaFeita !== c.selecionados) {
    throw new Error("os contadores não fecham com a seleção — refaça: node scripts/analise-loja.js --sugerir");
  }
  return c;
}

/* -------------------------------------------------- a passada (processo filho) */

/* Uma fatia pela esteira, SEM visão. Roda como processo próprio para o pai
   poder registrar a falha de qualquer passo sem morrer junto.

   A ordem é a do buscar.js, e pelo mesmo motivo: o pedido nasce ANTES da
   fila (é ele que carimba tudo o que vem depois), e a demanda fecha ANTES da
   esteira (senão o painel é montado com a demanda da busca anterior).

   O pedido nasce SEM palavra-chave, de propósito: o filtro de tema usa a
   palavra da busca para cortar candidato "de outro assunto", e uma etiqueta
   como "loja tal" faria ele cortar todo fornecedor que não a mencionasse.
   Sem palavra o filtro de tema não roda, como na busca por foto.

   A TRAVA DA ESTEIRA É TOMADA AQUI, ANTES DE ESCREVER QUALQUER COISA.
   A esteira só toma a trava dela quando começa, e até lá esta passada já
   reescreveu o pedido ativo e a fila e passou minutos medindo a demanda. Com
   a trava livre nesse intervalo, o painel aceitava iniciar uma busca (ele
   pergunta se a trava está ocupada) e as duas se misturavam — a busca da
   pessoa terminava verde mostrando os anúncios da loja.
   A trava é solta um instante antes de chamar a esteira, que não sabe
   herdá-la e a toma de novo. Se alguém entrar nesse instante, a esteira
   recusa (ela sai com 1, como qualquer falha), a rodada falha e os anúncios
   voltam para a fila com a tentativa e o teto gastos: erro visível, e não
   resultado trocado. O mesmo vale para a outra ponta, entre a esteira
   terminar e a rodada ler o painel. Só a recusa NO COMEÇO (acima) sai com o
   código próprio que devolve a tentativa. */
function passada(arquivoFatia) {
  var fatia = lerJson(arquivoFatia, null);
  if (!fatia || !fatia.bruto) {
    throw new Error("fatia ilegível: " + arquivoFatia + " — rode de novo: node scripts/analise-loja.js --rodar");
  }

  var Trava = require("../nucleo/trava.js");
  if (!Trava.tomar("análise de loja (preparando a fila)")) {
    /* nada foi consultado: quem chamou desfaz a tentativa e o teto */
    var recusa = new Error(Trava.mensagem());
    recusa.travaOcupada = true;
    recusa.semGravar = Trava.motivoDaRecusa() === "sem-gravar";
    throw recusa;
  }
  var comATrava = true;
  process.on("exit", function () { if (comATrava) Trava.soltar(); });

  var Pedido = require("../nucleo/pedido.js");
  var pedido = Pedido.criar({ palavraChave: null });
  fatia.pedido = pedido.id;
  gravarJson(arquivoFatia, fatia);
  log("pedido " + pedido.id + " aberto para " + fatia.ids.length + " anúncio(s) da loja");

  fs.mkdirSync(DIR_FILA, { recursive: true });
  var arqBruto = path.join(DIR_FILA, "meli-bruto-consulta.json");
  fs.writeFileSync(arqBruto, JSON.stringify(fatia.bruto, null, 2), "utf8");

  cp.execFileSync(process.execPath, [path.join(DIR_SCRIPTS, "montar-meli-do-mcp.js"), arqBruto],
    { stdio: "inherit" });

  require("./demanda-ml.js").medir(log);

  /* 1ª passada = sem a conferência por foto. JOOM_SEM_VISAO desliga por cima
     da regra da máquina, só para este processo.
     E JOOM_EXIGIR_VISAO=1 anda junto: com a visão desligada à força e a regra
     "só o mesmo produto" desligada na máquina, o painel publicaria a margem de
     um candidato que ninguém conferiu e a arquivaria na base como busca
     concluída. Nesta esteira, sem conferência aprovada nada vira card (um
     fornecedor aprovado numa conferência ANTERIOR continua valendo). Isto
     vale para esta rodada: quem remontar o painel depois, com a regra
     desligada na máquina, vê o que a regra dela mandar. */
  log("chamando a esteira (sem a conferência por foto)…");
  comATrava = false;
  Trava.soltar();
  cp.execFileSync(process.execPath, [path.join(DIR_SCRIPTS, "esteira.js")],
    { stdio: "inherit", env: Object.assign({}, process.env, { JOOM_SEM_VISAO: "1", JOOM_EXIGIR_VISAO: "1" }) });
}

/* ------------------------------------------------------------- comandos */

function lojaAtual(argLoja) {
  if (argLoja) {
    if (!/^\d+$/.test(argLoja)) {
      throw new Error("aqui --loja é o número do vendedor de uma loja já listada; " +
        "para mirar outra loja: node scripts/analise-loja.js --listar --loja \"<número, link ou nome>\"");
    }
    return argLoja;
  }
  var atual = lerJson(path.join(PASTA, "atual.json"), null);
  if (!atual || !atual.sellerId) {
    throw new Error("nenhuma loja foi listada ainda — comece por: " +
      "node scripts/analise-loja.js --listar --loja \"<número, link ou nome>\"");
  }
  return String(atual.sellerId);
}

function lerLista(sellerId) {
  var lista = lerJson(arq(sellerId, "lista.json"), null);
  if (!lista) throw new Error("a loja " + sellerId + " ainda não foi listada — rode: node scripts/analise-loja.js --listar --loja " + sellerId);
  return lista;
}

function nomeDaLoja(loja) {
  return (loja.nome || "vendedor " + loja.sellerId + " (nome não informado pela Joom Pulse)") +
    (loja.propria ? " (sua loja conectada)" : "");
}

/* RESPOSTA VAZIA NÃO PROVA NADA SOBRE A LOJA SE A CONTA NÃO ESTÁ LOGADA.
   Antes de dizer "não achei" (e mandar a pessoa corrigir o número ou o
   nome), confirma-se o login. Devolve true quando NÃO deu para confirmar, já
   com a mensagem escrita. */
async function semLoginConfirmado(oque, entrada) {
  var logado = await require("../nucleo/sessao-medida.js").medirAgora("joompulse");
  if (logado.estado === "aceita") return false;
  console.error("Não deu para confirmar que você está logado na Joom Pulse (" + (logado.motivo || "sem resposta") + "): " +
    oque + ", não a loja. Nada foi gravado.");
  console.error("Confira a sessão: node scripts/conectar-joompulse.js --testar   e rode de novo: " +
    "node scripts/analise-loja.js --listar --loja \"" + entrada + "\"");
  return true;
}

async function cmdListar(opcoes) {
  var Loja = require("../nucleo/loja-pulse.js");
  var loja;

  if (opcoes.minhaLoja) {
    var conectadas = await Loja.lojasConectadas();
    if (!conectadas.length) {
      /* LISTA VAZIA DE VISITANTE NÃO É "NENHUMA LOJA". Um serviço que atende
         visitante com resposta vazia faria esta frase afirmar algo sobre uma
         conta que nem está logada. Antes de afirmar, pergunta-se ao servidor
         se há uma conta autenticada — a mesma sonda do cartão de Conexões. */
      var medida = await require("../nucleo/sessao-medida.js").medirAgora("joompulse");
      if (medida.estado !== "aceita") {
        console.error("Não deu para confirmar que você está logado na Joom Pulse (" + (medida.motivo || "sem resposta") + "), " +
          "então não posso afirmar se há loja conectada.");
        console.error("Rode: node scripts/conectar-joompulse.js --testar   (e --login se a sessão caiu)");
        return 1;
      }
      console.error("Nenhuma loja está conectada na sua conta da Joom Pulse.");
      console.error("Conecte a loja no site da Joom Pulse, ou mire uma loja com --loja \"<número, link ou nome>\".");
      return 2;
    }
    if (conectadas.length > 1) {
      console.error("Há " + conectadas.length + " lojas conectadas. Escolha uma pelo número:");
      conectadas.forEach(function (l) { console.error("  node scripts/analise-loja.js --listar --loja " + l.sellerId + "   # " + (l.nome || "")); });
      return 2;
    }
    loja = conectadas[0];
    loja.propria = true;
  } else {
    if (!opcoes.loja) {
      console.error("Diga qual loja: node scripts/analise-loja.js --listar --loja \"<número do vendedor, link de um anúncio, link do perfil ou nome>\"");
      console.error("(ou a loja conectada na sua conta da Joom Pulse: node scripts/analise-loja.js --listar --minha-loja)");
      return 1;
    }
    var r = await Loja.resolverLoja(opcoes.loja);
    if (r.naoEncontrada) {
      if (r.consultou && await semLoginConfirmado("\"" + r.motivo + "\" pode ser só a sessão", opcoes.loja)) return 1;
      console.error("Loja não encontrada: " + r.motivo + ".");
      console.error("Tente por outra entrada da mesma loja — o número do vendedor, o nome dela ou o link de outro anúncio: " +
        "node scripts/analise-loja.js --listar --loja \"<número, link ou nome>\"");
      return 2;
    }
    if (r.opcoes) {
      console.error("Não escolhi por você: " + r.motivo + ".");
      console.error("Rode de novo com o número da loja certa:");
      r.opcoes.forEach(function (o) {
        console.error("  node scripts/analise-loja.js --listar --loja " + o.sellerId + "   # " + (o.nome || "?") +
          (o.nomeDaVitrine && o.nomeDaVitrine !== o.nome ? " · vitrine \"" + o.nomeDaVitrine + "\"" : "") +
          (o.anuncios != null ? " · " + o.anuncios + " anúncio(s)" : ""));
      });
      if (r.bateuNoTeto) console.error("  (mostrei as " + r.opcoes.length + " primeiras — pode haver mais; um nome mais completo estreita)");
      return 2;
    }
    loja = r.loja;
    loja.propria = false;
  }
  if (loja.confirmada == null) loja.confirmada = true;

  /* só diz "achada" quando alguma consulta viu a loja; o número que o cadastro
     de lojas não conhece ainda vai ser conferido pela listagem */
  log(loja.confirmada
    ? "loja: " + nomeDaLoja(loja) + " · vendedor " + loja.sellerId + " · achada por " + loja.origem
    : "número informado: " + loja.sellerId + " — a Joom Pulse não tem esse vendedor no cadastro de lojas; conferindo pelos anúncios");
  log("lendo os anúncios na Joom Pulse" + (opcoes.limite ? " (limite de " + opcoes.limite + ")" : "") + "…");
  var leitura = await Loja.anunciosDaLoja(loja.sellerId, { limite: opcoes.limite,
    aCadaPagina: function (lidos, total) {
      if (total != null && total > Loja.PAGINA) log("  " + lidos + " de " + (opcoes.limite ? Math.min(opcoes.limite, total) : total) + " lidos…");
    } });

  /* NÚMERO QUE NENHUMA CONSULTA VIU NÃO É "LOJA SEM ANÚNCIO". O cadastro de
     lojas não conhecia o número e a listagem veio vazia: nada confirma que a
     loja existe. Um dígito trocado virava "a loja existe, mas não tem
     anúncio", e a loja da vez passava a ser o número errado. */
  if (!loja.confirmada && !leitura.lidos) {
    if (await semLoginConfirmado("a consulta veio vazia, e isso pode ser só a sessão", loja.sellerId)) return 1;
    console.error("Não achei loja com o número " + loja.sellerId + " na Joom Pulse: " +
      "o número pode estar errado, ou a loja não tem anúncio na base. Nada foi gravado.");
    console.error("Confira o número, ou mire pelo link de um anúncio dela: " +
      "node scripts/analise-loja.js --listar --loja \"<link do anúncio>\"");
    return 2;
  }

  /* O CADASTRO DIZ QUE HÁ ANÚNCIO E A LISTA VEIO VAZIA: é contradição, não
     loja vazia. Pode ser sessão sem acesso, ou o cubo fora do ar. */
  if (!leitura.lidos && (loja.anuncios > 0 || loja.vistaEmAnuncio)) {
    console.error((loja.vistaEmAnuncio
      ? "A loja foi achada por um anúncio dela (" + loja.origem + "), mas a lista de anúncios veio vazia. "
      : "A Joom Pulse informa " + loja.anuncios + " anúncio(s) no cadastro desta loja, mas a lista veio vazia. ") +
      "Isto é uma falha de leitura, não uma loja sem anúncio — nada foi gravado.");
    console.error("Confira a sessão: node scripts/conectar-joompulse.js --testar   e rode de novo: " +
      "node scripts/analise-loja.js --listar --loja " + loja.sellerId);
    return 1;
  }

  /* "ESTA LOJA NÃO TEM ANÚNCIO" SÓ SE AFIRMA DE CONTA LOGADA. Se o serviço
     responder vazio a um visitante, a lista vazia seria gravada como se fosse
     a loja. Antes de gravar um zero, confirma-se o login. */
  if (!leitura.lidos) {
    var logado = await require("../nucleo/sessao-medida.js").medirAgora("joompulse");
    if (logado.estado !== "aceita") {
      console.error("A lista veio vazia e não deu para confirmar que você está logado na Joom Pulse (" +
        (logado.motivo || "sem resposta") + ") — não dá para afirmar que a loja não tem anúncio. Nada foi gravado.");
      console.error("Confira a sessão: node scripts/conectar-joompulse.js --testar   e rode de novo: " +
        "node scripts/analise-loja.js --listar --loja " + loja.sellerId);
      return 1;
    }
  }

  var m = montarLista(leitura);
  /* LINHA SEM CÓDIGO NÃO É AUSÊNCIA DE ANÚNCIO. Se a Joom Pulse devolveu
     linhas e nenhuma tem código, a leitura falhou — dizer "a loja não tem
     anúncio" seria trocar uma falha por um zero. Nada é gravado: a lista
     anterior, se houver, continua valendo. */
  if (!m.anuncios.length && m.semId) {
    console.error("A Joom Pulse devolveu " + m.semId + " linha(s) desta loja, todas sem o código do anúncio. " +
      "Isto é uma falha de leitura, não uma loja sem anúncio — nada foi gravado.");
    console.error("Rode de novo em alguns minutos: node scripts/analise-loja.js --listar --loja " + loja.sellerId);
    return 1;
  }
  if (!loja.nome && m.anuncios.length) loja.nome = m.anuncios[0].vendedor || null;

  var impedidos = {};
  m.anuncios.forEach(function (a) {
    var imp = impedimento(a);
    if (imp) impedidos[imp.replace(/ \(.*\)$/, "")] = (impedidos[imp.replace(/ \(.*\)$/, "")] || 0) + 1;
  });

  gravarJson(arq(loja.sellerId, "lista.json"), {
    loja: loja,
    geradoEm: new Date().toISOString(),
    atualizadoNaPulseEm: leitura.lastRefreshTime,
    totalNaPulse: leitura.total,
    lidos: leitura.lidos,
    cortadoPeloLimite: leitura.cortadoPeloLimite,
    limite: opcoes.limite || null,
    semId: m.semId,
    anuncios: m.anuncios,
    bruto: { columns: leitura.columns, data: leitura.data }
  });
  gravarJson(path.join(PASTA, "atual.json"), { sellerId: loja.sellerId, desde: new Date().toISOString() });

  if (!m.anuncios.length) {
    log("a loja foi encontrada (" + loja.origem + "), e a Joom Pulse não devolveu nenhum anúncio dela.");
    return 0;
  }
  log(m.anuncios.length + " anúncio(s) na lista" +
    (leitura.total != null ? " de " + leitura.total + " que a Joom Pulse informa" : " (a Joom Pulse não informou o total)") +
    (leitura.cortadoPeloLimite ? " — LISTA CORTADA PELO LIMITE, não é a loja inteira" : ""));
  if (m.semId) log(m.semId + " linha(s) sem código de anúncio ficaram de fora");
  Object.keys(impedidos).forEach(function (k) { log(impedidos[k] + " não podem ser analisados: " + k); });
  log("nenhuma consulta de fornecedor foi feita. Próximo passo: node scripts/analise-loja.js --sugerir --loja " + loja.sellerId);
  return 0;
}

function cmdSugerir(opcoes) {
  var sellerId = lojaAtual(opcoes.loja);
  var lista = lerLista(sellerId);
  var selecao = montarSelecao(lista, lerJson(arq(sellerId, "selecao.json"), null), { quantos: opcoes.quantos });
  gravarJson(arq(sellerId, "selecao.json"), selecao);

  var porId = {};
  lista.anuncios.forEach(function (a) { porId[a.id] = a; });
  log("loja: " + nomeDaLoja(lista.loja) + (lista.cortadoPeloLimite ? " — lista cortada pelo limite de " + lista.limite : ""));
  log("critério: " + selecao.criterio);
  selecao.itens.forEach(function (i) {
    console.log("  " + (i.origem === "manual" ? "à mão" : String(i.posicao).padStart(5)) + "  " + i.id + "  " +
      (i.origem !== "manual" && i.escolhidoPorVoce ? "(também escolhido por você)  " : "") +
      String((porId[i.id] || {}).nome || "").slice(0, 46));
    console.log("         " + i.motivo);
  });
  /* O resumo conta a SELEÇÃO FINAL, não a sugestão crua: um anúncio incluído à
     mão saiu da gaveta em que a sugestão o tinha posto, e contá-lo nas duas
     fazia a soma passar do tamanho da lista. */
  var c = { alemDoCorte: 0, mesmaFoto: 0, semVendaEstimada: 0, semEstimativa: 0, tiradosPorVoce: 0, naoPodemSerAnalisados: 0 };
  selecao.naoSugeridos.forEach(function (n) { c[n.gaveta] = (c[n.gaveta] || 0) + 1; });
  var aMao = selecao.itens.filter(function (i) { return i.origem === "manual"; }).length;
  if (selecao.itens.length + selecao.naoSugeridos.length !== lista.anuncios.length) {
    throw new Error("o resumo da seleção não fecha com a lista (" + selecao.itens.length + " + " +
      selecao.naoSugeridos.length + " de " + lista.anuncios.length + ") — refaça: node scripts/analise-loja.js --listar --loja " +
      sellerId + "   e depois   node scripts/analise-loja.js --sugerir --loja " + sellerId);
  }
  log(selecao.itens.length + " selecionado(s)" + (aMao ? " (" + aMao + " à mão)" : "") +
    " · fora da seleção: " + c.alemDoCorte + " abaixo do corte · " +
    c.mesmaFoto + " com a mesma foto de outro · " + c.semVendaEstimada + " sem venda estimada · " +
    c.semEstimativa + " sem estimativa · " + c.tiradosPorVoce + " tirado(s) por você · " +
    c.naoPodemSerAnalisados + " que não podem ser analisados");
  var foraDesta = selecao.foraDestaListagem || [];
  if (foraDesta.length) {
    var nTirados = foraDesta.filter(function (x) { return x.decisao === "tirado"; }).length;
    log(foraDesta.length + " decisão(ões) sua(s) sobre anúncio(s) fora desta lista ficam guardadas (" +
      nTirados + " tirado(s), " + (foraDesta.length - nTirados) + " incluído(s) à mão)" +
      (lista.cortadoPeloLimite ? ": a lista foi cortada pelo limite de " + lista.limite + ", e eles valem de novo quando a loja for lida inteira"
        : ": eles não estão mais na lista da loja, e a decisão vale se voltarem"));
  }
  log("ajuste com: node scripts/analise-loja.js --selecionar <códigos> --loja " + sellerId + "   ou   --tirar <códigos>");
  log("e rode a 1ª passada: node scripts/analise-loja.js --rodar --loja " + sellerId);
  return 0;
}

function cmdEditar(opcoes, incluir) {
  var sellerId = lojaAtual(opcoes.loja);
  var lista = lerLista(sellerId);
  var selecao = lerJson(arq(sellerId, "selecao.json"), null) ||
    { sellerId: sellerId, geradoEm: new Date().toISOString(), criterio: null, itens: [], manuais: [], tirados: [], naoSugeridos: [], contadores: null };
  var ids = separarIds(incluir ? opcoes.selecionar : opcoes.tirar);
  if (!ids.length) {
    console.error("Nenhum código de anúncio reconhecido. Use: node scripts/analise-loja.js " +
      (incluir ? "--selecionar" : "--tirar") + " MLB123,MLB456   (os códigos aparecem no --sugerir)");
    return 1;
  }

  var r = incluir ? incluirNaSelecao(lista, selecao, ids) : tirarDaSelecao(lista, selecao, ids);
  gravarJson(arq(sellerId, "selecao.json"), selecao);
  if (incluir) {
    log(r.incluidos.length + " incluído(s)" + (r.jaEstavam.length ? " · " + r.jaEstavam.length + " já estava(m)" : ""));
  } else {
    log(r.tirados.length + " tirado(s)" + (r.naoEstavam.length ? " · " + r.naoEstavam.length + " não estava(m) na seleção (ficam fora da próxima sugestão)" : ""));
  }
  r.recusados.forEach(function (x) { console.error("  recusado " + x.id + ": " + x.motivo); });
  (r.avisos || []).forEach(function (x) { log("  atenção " + x.id + ": " + x.aviso); });
  log("seleção: " + selecao.itens.length + " anúncio(s)");
  return r.recusados.length ? 1 : 0;
}

/* DEVOLVE UM ANÚNCIO À FILA, do zero. O limite de tentativas tira da fila
   quem foi tentado MAX_TENTATIVAS vezes; sem este comando a única volta seria
   apagar o andamento da loja inteira. Serve também para refazer a 1ª passada
   de um anúncio que já tem resultado (o preço mudou, por exemplo). O
   resultado anterior do anúncio é descartado; os dos outros ficam. */
/* O --repetir ESCREVE NO MESMO ARQUIVO QUE A RODADA. A rodada lê o andamento
   uma vez e o regrava inteiro no fim: um --repetir feito no meio dela dizia
   "de volta à fila" e era desfeito em silêncio quando a rodada terminava.
   Por isso ele toma a mesma trava de rodada, e com uma rodada no ar recusa. */
function cmdRepetir(opcoes) {
  var rodada = tomarRodada();
  if (!rodada.ok) {
    console.error("Há uma rodada de análise de loja em andamento nesta máquina" +
      (rodada.pid ? " (processo " + rodada.pid + ", desde " + rodada.desde + ")" : "") +
      ": ela regrava o andamento quando termina e desfaria o que você pediu. Nada foi mudado.");
    console.error("Espere ela terminar e rode de novo: node scripts/analise-loja.js --repetir " + (opcoes.repetir || "<códigos>"));
    return 1;
  }
  try { return repetirComATrava(opcoes); }
  finally { soltarRodada(); }
}

function repetirComATrava(opcoes) {
  var sellerId = lojaAtual(opcoes.loja);
  var selecao = lerJson(arq(sellerId, "selecao.json"), null);
  var ids = separarIds(opcoes.repetir);
  if (!selecao) {
    console.error("Esta loja ainda não tem seleção, então não há o que repetir. Monte a seleção: " +
      "node scripts/analise-loja.js --sugerir --loja " + sellerId);
    return 1;
  }
  if (!ids.length) {
    console.error("Nenhum código de anúncio reconhecido. Use: node scripts/analise-loja.js --repetir MLB123,MLB456 --loja " + sellerId +
      "   (são os códigos da lista que o --sugerir imprimiu; os de quem está com erro aparecem também em: node scripts/analise-loja.js --status --loja " + sellerId + ")");
    return 1;
  }
  var arqAndamento = arq(sellerId, "andamento.json");
  var andamento = lerJson(arqAndamento, null) || { sellerId: sellerId, itens: {}, execucao: null };
  var naSelecao = {};
  selecao.itens.forEach(function (i) { naSelecao[i.id] = true; });
  /* quem tem a trava de rodada é este processo: um item ainda "rodando" é de
     uma rodada que morreu, e volta para a fila como os outros */
  var voltaram = [], recusados = [];
  ids.forEach(function (id) {
    if (!naSelecao[id]) { recusados.push(id); return; }
    delete andamento.itens[id];
    voltaram.push(id);
  });
  gravarJson(arqAndamento, andamento);
  log(voltaram.length + " anúncio(s) de volta à fila, com as tentativas zeradas");
  recusados.forEach(function (id) {
    console.error("  recusado " + id + ": não está na seleção desta loja — inclua com: " +
      "node scripts/analise-loja.js --selecionar " + id + " --loja " + sellerId);
  });
  if (voltaram.length) log("rode a 1ª passada deles: node scripts/analise-loja.js --rodar --loja " + sellerId);
  return recusados.length ? 1 : 0;
}

function lerUso() {
  var uso = lerJson(path.join(PASTA, "uso.json"), null) || {};
  var hoje = diaDeHoje();
  return uso.dia === hoje ? uso : { dia: hoje, enviados: 0 };
}

/* VALOR INVÁLIDO NÃO VIRA O PADRÃO EM SILÊNCIO. Quem escreveu
   JOOM_LOJA_TETO_DIA=15,0 queria um teto de 15; cair calado nos 150 do padrão
   é liberar dez vezes o que a pessoa pediu, sem uma palavra. Ausente (ou
   vazio) é o padrão; qualquer outra coisa que não seja inteiro maior que
   zero é recusada antes de enviar um anúncio. O --teto-dia já é validado na
   leitura dos argumentos. */
function tetoDoDia(opcoes) {
  if (opcoes.tetoDia != null) return opcoes.tetoDia;
  var bruto = process.env.JOOM_LOJA_TETO_DIA;
  if (bruto == null || String(bruto).trim() === "") return TETO_DIA_PADRAO;
  var t = String(bruto).trim();
  if (!/^\d+$/.test(t) || Number(t) <= 0) {
    throw new Error("JOOM_LOJA_TETO_DIA=\"" + t + "\" não é um teto válido — nada foi enviado. " +
      "Use um número inteiro maior que zero (por exemplo JOOM_LOJA_TETO_DIA=150), " +
      "ou apague a variável e passe o teto na chamada: node scripts/analise-loja.js --rodar --teto-dia 150");
  }
  return Number(t);
}

function cmdRodar(opcoes) {
  var rodada = tomarRodada();
  if (!rodada.ok) {
    console.error("Já há uma rodada de análise de loja em andamento nesta máquina" +
      (rodada.pid ? " (processo " + rodada.pid + ", desde " + rodada.desde + ")"
        : rodada.recuperando ? " (outra chamada está assumindo a trava neste instante)" : "") +
      ". É uma por vez: espere ela terminar e rode de novo: node scripts/analise-loja.js --rodar");
    if (rodada.pid) {
      console.error("Se nenhuma rodada está no ar (o computador reiniciou e o processo " + rodada.pid +
        " hoje é de outro programa), apague o arquivo " + ARQ_RODADA + " e rode de novo.");
    }
    return 1;
  }
  try { return rodarComATrava(opcoes); }
  finally { soltarRodada(); }
}

function rodarComATrava(opcoes) {
  var sellerId = lojaAtual(opcoes.loja);
  var lista = lerLista(sellerId);
  var selecao = lerJson(arq(sellerId, "selecao.json"), null);
  if (!selecao || !selecao.itens.length) {
    console.error("Nenhum anúncio selecionado nesta loja. Rode antes: node scripts/analise-loja.js --sugerir --loja " + sellerId +
      "   (ou escolha à mão: node scripts/analise-loja.js --selecionar MLB123,MLB456 --loja " + sellerId + ")");
    return 1;
  }
  var arqAndamento = arq(sellerId, "andamento.json");
  var andamento = lerJson(arqAndamento, null) || { sellerId: sellerId, itens: {}, execucao: null };

  var rec = recuperarInterrompidos(andamento, true);
  if (rec.ocupada) {
    console.error("Esta loja já tem uma rodada em andamento (processo " + rec.pid + ", desde " + rec.desde + "). " +
      "Espere ela terminar e acompanhe com: node scripts/analise-loja.js --status");
    return 1;
  }
  if (rec.voltaram) log(rec.voltaram + " anúncio(s) da rodada interrompida voltaram para a fila");

  /* a esteira toma a trava sozinha; perguntar antes evita marcar a fatia
     inteira como erro só porque outra busca está no ar */
  var Trava = require("../nucleo/trava.js");
  if (!PASSADA && Trava.ocupada()) {
    gravarJson(arqAndamento, andamento);
    console.error(Trava.mensagem());
    return 1;
  }

  var teto = tetoDoDia(opcoes);
  var uso = lerUso();
  var sobra = teto - uso.enviados;
  if (sobra <= 0) {
    gravarJson(arqAndamento, andamento);
    console.error("O teto de hoje foi atingido: " + uso.enviados + " de " + teto + " anúncios enviados. " +
      "Continue amanhã.");
    console.error("O teto existe para a sua conta na JoomPro não ser bloqueada por excesso de consultas (o número é uma cautela, não um limite medido). " +
      "Se mesmo assim quiser outro teto nesta chamada: node scripts/analise-loja.js --rodar --loja " + sellerId + " --teto-dia <número>");
    return 3;
  }

  var quantos = Math.min(opcoes.quantos > 0 ? Math.floor(opcoes.quantos) : FATIA_PADRAO, sobra);
  var impedidos = impedidosAgora(lista, selecao);
  var fotoDe = {};
  lista.anuncios.forEach(function (a) { fotoDe[a.id] = a.imagem; });
  var f = proximaFatia(selecao, andamento, quantos, impedidos, fotoDe);
  f.adiados.forEach(function (x) {
    log(x.id + " fica para a próxima fatia: tem a mesma foto do " + x.mesmaFotoDe + ", e cada um é medido por conta própria");
  });
  if (f.impedidos.length) {
    log(f.impedidos.length + " selecionado(s) não podem mais ser analisados pela lista de agora, e ficam fora desta rodada (sem gastar consulta nem teto):");
    f.impedidos.forEach(function (id) { console.log("    " + id + ": " + impedidos[id]); });
    /* fora do limite não é motivo para tirar: é a lista que ficou curta */
    var limpar = f.impedidos.filter(function (id) { return impedidos[id].indexOf(FORA_DO_LIMITE) !== 0; });
    if (limpar.length) console.log("    para limpar a seleção: node scripts/analise-loja.js --tirar " + limpar.join(",") + " --loja " + sellerId);
    if (limpar.length < f.impedidos.length) console.log("    para analisar os que ficaram fora do limite, leia a loja inteira: node scripts/analise-loja.js --listar --loja " + sellerId);
  }
  if (f.desistidos.length) {
    log(f.desistidos.length + " anúncio(s) já foram tentados " + MAX_TENTATIVAS + " vezes e saíram da fila. Para tentar de novo: " +
      "node scripts/analise-loja.js --repetir " + f.desistidos.join(",") + " --loja " + sellerId);
  }
  if (!f.ids.length) {
    gravarJson(arqAndamento, andamento);
    log("nada pendente na seleção desta loja.");
    imprimirStatus(lista, selecao, andamento);
    return 0;
  }

  var arquivoFatia = arq(sellerId, "fatia.json");
  gravarJson(arquivoFatia, { sellerId: sellerId, ids: f.ids, criadaEm: new Date().toISOString(),
    pedido: null, bruto: brutoDaFatia(lista, f.ids) });

  var agora = new Date().toISOString();
  var estadoAntes = {};
  f.ids.forEach(function (id) {
    var antes = andamento.itens[id] || {};
    estadoAntes[id] = andamento.itens[id] || null;
    andamento.itens[id] = { estado: "rodando", quando: agora, tentativas: (antes.tentativas || 0) + 1 };
  });
  andamento.execucao = { pid: process.pid, desde: agora };
  gravarJson(arqAndamento, andamento);

  /* o teto conta o que foi ENVIADO, dê certo ou não: a consulta à JoomPro
     acontece mesmo quando um passo seguinte falha */
  uso.enviados += f.ids.length;
  gravarJson(path.join(PASTA, "uso.json"), uso);

  log("loja " + nomeDaLoja(lista.loja) + " · 1ª passada em " + f.ids.length + " anúncio(s) (" +
    (f.restam - f.ids.length) + " ficam para a próxima fatia) · hoje: " + uso.enviados + " de " + teto);

  var inicio = Date.now();
  var falha = null, destinos = null, pedido = null;
  try {
    var alvo = PASSADA ? [PASSADA, arquivoFatia] : [__filename, "--passada-interna", arquivoFatia];
    cp.execFileSync(process.execPath, alvo, { stdio: "inherit", env: process.env });

    pedido = (lerJson(arquivoFatia, {}) || {}).pedido;
    var painel = lerPainel();
    /* O PAINEL TEM DE SER O DESTA FATIA. É a classe de defeito mais cara do
       projeto: a esteira rodar em cima da fila anterior e o resultado de uma
       busca ser gravado sob o nome de outra. Dois testes, e os dois valem. */
    if (!pedido) throw new Error("a passada não registrou o pedido que abriu — rode de novo: node scripts/analise-loja.js --rodar");
    if (String(painel.pedido) !== String(pedido)) {
      throw new Error("o painel montado é de outro pedido (" + painel.pedido + "), não desta fatia (" + pedido + ") — nada foi gravado. Outra busca publicou o painel no meio: espere ela terminar e rode de novo: node scripts/analise-loja.js --rodar");
    }
    if (fs.statSync(ARQ_PAINEL).mtimeMs < inicio) {
      throw new Error("o painel em disco é anterior a esta rodada — nada foi gravado. A esteira não chegou a montar o painel: rode de novo: node scripts/analise-loja.js --rodar");
    }
    destinos = classificar(painel, lerJson(path.join(DIR_FILA, "referencias.json"), {}), f.ids, medidorDePeso() || false);
  } catch (e) {
    if (e && (e.status === SAIDA_TRAVA_OCUPADA || e.status === SAIDA_SEM_GRAVAR)) {
      /* outra busca entrou no instante entre a pergunta e a tomada da trava,
         ou a trava não pôde ser gravada: nenhuma consulta saiu daqui, então a
         tentativa e o teto voltam */
      f.ids.forEach(function (id) {
        if (estadoAntes[id]) andamento.itens[id] = estadoAntes[id]; else delete andamento.itens[id];
      });
      andamento.execucao = null;
      gravarJson(arqAndamento, andamento);
      uso.enviados -= f.ids.length;
      gravarJson(path.join(PASTA, "uso.json"), uso);
      if (e.status === SAIDA_SEM_GRAVAR) {
        /* o motivo (não deu para gravar) já saiu no terminal, pela passada */
        console.error("Esta rodada não chegou a consultar nada (nenhuma tentativa nem teto foram gastos).");
        console.error("Depois de liberar espaço ou acertar a pasta, rode de novo: node scripts/analise-loja.js --rodar --loja " + sellerId);
        return 1;
      }
      console.error("Outra busca começou neste instante e esta rodada não chegou a consultar nada (nenhuma tentativa nem teto foram gastos).");
      console.error("Espere ela terminar e rode de novo: node scripts/analise-loja.js --rodar --loja " + sellerId);
      return 1;
    }
    falha = String(e.message || e).split("\n")[0].slice(0, 200);
  }

  var fim = new Date().toISOString();
  f.ids.forEach(function (id) {
    var t = andamento.itens[id].tentativas;
    andamento.itens[id] = falha
      ? { estado: "erro", motivo: "a rodada falhou: " + falha, quando: fim, tentativas: t, pedido: pedido }
      : Object.assign({ quando: fim, tentativas: t, pedido: pedido }, destinos[id]);
  });
  andamento.execucao = null;
  gravarJson(arqAndamento, andamento);

  if (falha) {
    console.error("A rodada falhou e os " + f.ids.length + " anúncio(s) voltaram para a fila: " + falha);
    console.error("Rode de novo: node scripts/analise-loja.js --rodar --loja " + sellerId + "   (o --status mostra o que voltou; com " +
      MAX_TENTATIVAS + " tentativas o anúncio sai da fila, e volta com --repetir <código>)");
    return 1;
  }
  log("1ª passada desta fatia concluída (pedido " + pedido + ")");
  log("aviso: no Histórico do painel esta rodada aparece sem nome e marcada como busca por foto — é um limite desta fase; o resultado da loja é o que está abaixo");
  imprimirStatus(lista, selecao, andamento);
  return 0;
}

function imprimirStatus(lista, selecao, andamento) {
  var impedidos = impedidosAgora(lista, selecao);
  var c = contar(selecao, andamento, impedidos);
  var uso = lerUso();
  console.log("");
  console.log("Loja " + nomeDaLoja(lista.loja) + " · vendedor " + lista.loja.sellerId);
  console.log("  lista: " + lista.anuncios.length + " anúncio(s)" +
    (lista.totalNaPulse != null ? " de " + lista.totalNaPulse + " na Joom Pulse" : "") +
    (lista.cortadoPeloLimite ? " (cortada pelo limite de " + lista.limite + ")" : "") +
    " · lida em " + String(lista.geradoEm).slice(0, 10));
  console.log("  selecionados: " + c.selecionados + " · 1ª passada feita em " + c.primeiraPassadaFeita +
    " · aguardando " + c.aguardando + (c.rodando ? " · rodando " + c.rodando : "") + " · com erro " + c.comErro +
    (c.semNovaTentativa ? " (" + c.semNovaTentativa + " já fora da fila: chegaram a " + MAX_TENTATIVAS + " tentativas; voltam com --repetir <código>)" : "") +
    (c.impedidos ? " · " + c.impedidos + " que a lista de agora não deixa analisar (inativo, sem foto, sem preço ou " +
      (lista.cortadoPeloLimite ? "fora do limite desta listagem" : "fora da loja") + ")" : ""));
  Object.keys(c.porSituacao).sort().forEach(function (s) {
    console.log("    " + String(c.porSituacao[s]).padStart(4) + "  " + (NOME_DA_SITUACAO[s] || s));
  });
  if (c.demandaPendente) console.log("    " + String(c.demandaPendente).padStart(4) + "  deles com a demanda não medida — o Mercado Livre não informa mais as visitas (não é zero: é pendente)");
  if (c.pesoEstimado) console.log("    " + String(c.pesoEstimado).padStart(4) + "  deles com o frete calculado pelo peso PADRÃO (o peso do pacote não foi informado: a margem deles depende de um chute)");
  if (c.cortesSemIdentidade) console.log("    " + String(c.cortesSemIdentidade).padStart(4) + "  dos cortes, com a identidade não conferida (a conta usou o candidato mais parecido na busca, sem conferir se é o produto)");
  if (c.opcaoAConfirmar) console.log("    " + String(c.opcaoAConfirmar).padStart(4) + "  deles com a opção de compra do fornecedor (cor, tamanho, modelo) ainda não conferida — a margem pode ser a de outra opção");
  if (c.pesoNaoConferido) console.log("    " + String(c.pesoNaoConferido).padStart(4) + "  deles sem dar para conferir de onde veio o peso do frete (a memória de custos não pôde ser lida)");
  if (c.coletaIncompleta) console.log("    " + String(c.coletaIncompleta).padStart(4) + "  deles com a consulta de fornecedor incompleta (parte dos candidatos veio sem preço)");
  var jaConferidos = c.porSituacao["identidade-confirmada"] || 0;
  console.log(jaConferidos
    ? "  " + jaConferidos + " já tinha(m) a identidade conferida numa conferência anterior; os demais não foram analisados por completo: a 1ª passada não confere a identidade do fornecedor."
    : "  nenhum produto foi analisado por completo: a 1ª passada não confere a identidade do fornecedor.");
  console.log("  para a 2ª passada (com a conferência por foto): " + c.paraSegundaPassada);
  console.log("  enviados hoje, somando todas as lojas: " + uso.enviados);
  selecao.itens.forEach(function (i) {
    var e = andamento.itens[i.id];
    if (e && (e.estado === "erro" || (e.estado === "pendente" && (e.tentativas || 0) >= MAX_TENTATIVAS))) console.log("    erro " + i.id + ": " + e.motivo);
  });
}

function cmdStatus(opcoes) {
  var sellerId = lojaAtual(opcoes.loja);
  var lista = lerLista(sellerId);
  var selecao = lerJson(arq(sellerId, "selecao.json"), null);
  if (!selecao) { log("loja " + nomeDaLoja(lista.loja) + ": " + lista.anuncios.length + " anúncio(s) na lista, nenhuma seleção ainda — rode: node scripts/analise-loja.js --sugerir --loja " + sellerId); return 0; }
  imprimirStatus(lista, selecao, lerJson(arq(sellerId, "andamento.json"), null) || { itens: {}, execucao: null });
  return 0;
}

/* -------------------------------------------------------------- principal */

/* OPÇÃO ESCRITA PELA METADE NÃO É OPÇÃO AUSENTE. `--teto-dia` sem número, ou
   `--teto-dias 3` com uma letra a mais, eram lidos como "não informou" — e a
   rodada saía com o teto padrão de 150 quando a pessoa tinha pedido 3. Toda
   opção que leva valor exige o valor, e opção desconhecida é recusada, antes
   de qualquer consulta. */
var OPCOES_COM_VALOR = { "--loja": "\"<número, link ou nome>\"", "--limite": "25", "--quantos": "25", "--teto-dia": "150",
  "--selecionar": "MLB123,MLB456", "--tirar": "MLB123", "--repetir": "MLB123", "--passada-interna": "<arquivo da fatia>" };
var OPCOES_SEM_VALOR = ["--listar", "--sugerir", "--rodar", "--status", "--minha-loja"];

function lerArgumentos(argv) {
  argv.forEach(function (a) {
    if (String(a).indexOf("--") !== 0) return;
    if (!OPCOES_COM_VALOR[a] && OPCOES_SEM_VALOR.indexOf(a) < 0) {
      throw new Error("não conheço a opção " + a + " — as opções são: " +
        OPCOES_SEM_VALOR.concat(Object.keys(OPCOES_COM_VALOR).filter(function (o) { return o !== "--passada-interna"; })).join(", ") +
        ". Os passos estão no topo de scripts/analise-loja.js");
    }
  });
  function valor(nome) {
    var i = argv.indexOf(nome);
    if (i < 0) return null;
    if (argv[i + 1] == null || String(argv[i + 1]).indexOf("--") === 0 || String(argv[i + 1]).trim() === "") {
      throw new Error("faltou o valor de " + nome + " — por exemplo: node scripts/analise-loja.js " +
        (nome === "--loja" ? "--listar " : nome === "--limite" ? "--listar --loja <número> " : nome === "--teto-dia" || nome === "--quantos" ? "--rodar " : "") +
        nome + " " + OPCOES_COM_VALOR[nome]);
    }
    return argv[i + 1];
  }
  function tem(nome) { return argv.indexOf(nome) >= 0; }
  function inteiro(nome) {
    var v = valor(nome);
    if (v == null) return null;
    if (!/^\d+$/.test(String(v).trim()) || Number(v) <= 0) {
      throw new Error(nome + " precisa de um número inteiro maior que zero — por exemplo: " + nome + " 25");
    }
    return Number(v);
  }
  return {
    listar: tem("--listar"), sugerir: tem("--sugerir"), rodar: tem("--rodar"), status: tem("--status"),
    selecionar: valor("--selecionar"), tirar: valor("--tirar"), repetir: valor("--repetir"),
    temSelecionar: tem("--selecionar"), temTirar: tem("--tirar"),
    minhaLoja: tem("--minha-loja"), loja: valor("--loja"),
    limite: inteiro("--limite"), quantos: inteiro("--quantos"), tetoDia: inteiro("--teto-dia"),
    passadaInterna: valor("--passada-interna")
  };
}

async function principal(argv) {
  var o = lerArgumentos(argv);
  if (o.passadaInterna) {
    try { passada(o.passadaInterna); return 0; }
    catch (e) {
      if (!e.travaOcupada) throw e;
      console.error(e.message);
      return e.semGravar ? SAIDA_SEM_GRAVAR : SAIDA_TRAVA_OCUPADA;
    }
  }
  if (o.listar) return cmdListar(o);
  if (o.sugerir) return cmdSugerir(o);
  if (o.temSelecionar) return cmdEditar(o, true);
  if (o.temTirar) return cmdEditar(o, false);
  if (o.repetir) return cmdRepetir(o);
  if (o.rodar) return cmdRodar(o);
  return cmdStatus(o);
}

if (require.main === module) {
  principal(process.argv.slice(2)).then(function (codigo) {
    process.exit(codigo || 0);
  }).catch(function (e) {
    console.error("ERRO: " + String(e && e.message ? e.message : e).split("\n")[0]);
    process.exit(1);
  });
}

module.exports = {
  COLUNAS_DA_FILA: COLUNAS_DA_FILA,
  MAX_TENTATIVAS: MAX_TENTATIVAS,
  TETO_DIA_PADRAO: TETO_DIA_PADRAO,
  montarLista: montarLista,
  impedimento: impedimento,
  sugerir: sugerir,
  montarSelecao: montarSelecao,
  incluirNaSelecao: incluirNaSelecao,
  tirarDaSelecao: tirarDaSelecao,
  separarIds: separarIds,
  recuperarInterrompidos: recuperarInterrompidos,
  tomarRodada: tomarRodada,
  soltarRodada: soltarRodada,
  proximaFatia: proximaFatia,
  impedidosAgora: impedidosAgora,
  tetoDoDia: tetoDoDia,
  brutoDaFatia: brutoDaFatia,
  classificar: classificar,
  contar: contar,
  NOME_DA_SITUACAO: NOME_DA_SITUACAO,
  lerArgumentos: lerArgumentos
};
