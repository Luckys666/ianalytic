/* nucleo/banco.js — a base de buscas do cliente
 *
 * Cada cliente acumula a própria base: toda busca que roda vira histórico, e o
 * histórico é o que transforma o Joom Pulse de "consulta avulsa" em ferramenta
 * de sourcing — dá para ver preço subindo, fornecedor sumindo, produto que já
 * foi analisado e reprovado (e não precisa ser analisado de novo).
 *
 * POR QUE JSONL E NÃO SQLITE
 * O projeto inteiro tem UMA dependência (playwright-core) e roda com a stdlib do
 * Node. Um banco nativo (better-sqlite3) exige compilação na máquina do cliente,
 * que é justamente onde não temos como dar suporte — e `node:sqlite` só existe a
 * partir do Node 22, enquanto o resto do projeto roda em 18.
 * Append-only em JSONL resolve o que precisamos: escrita atômica por linha (uma
 * queda de energia perde no máximo a última), leitura sem carregar tudo, e
 * migração trivial. Linha corrompida é ignorada, não invalida o arquivo.
 *
 * TROCAR PARA POSTGRES (pendente do servidor)
 * Tudo que o resto do projeto usa está no module.exports daqui. Um banco remoto
 * entra implementando as mesmas cinco funções — quem chama não muda. Enquanto
 * isso, a base é local e é do cliente: nada daqui sai da máquina dele.
 */

var fs = require("fs");
var path = require("path");

/* Sai por variável para o scripts/testar-banco.js exercitar arquivo truncado,
   BOM e gravação numa base descartável — a base de verdade é do cliente e é
   append-only, não é lugar de teste escrever. */
var BASE = process.env.JOOM_BASE_DIR || path.join(__dirname, "..", "dados", "base");
var ARQ_BUSCAS = path.join(BASE, "buscas.jsonl");
var ARQ_PRODUTOS = path.join(BASE, "produtos.jsonl");

/* Pesquisa de palavra vem ANTES da busca, e por isso é outra tabela.
   `buscas`/`produtos` só existem quando a esteira rodou e trouxe custo de
   fornecedor — sem custo não há margem, e um registro lá sem custo seria uma
   busca que "não achou nada". A pesquisa de palavra mede o mercado (demanda,
   preço, concorrência) para decidir o que vale mandar para a esteira: é a
   etapa que sobrevive sem a JoomPro. Misturar as duas apagaria a diferença
   entre "não vale" e "ainda não medi o custo". */
var ARQ_PESQUISAS = path.join(BASE, "pesquisas.jsonl");
var ARQ_PALAVRAS = path.join(BASE, "palavras.jsonl");

/* Exclusão em base append-only é um REGISTRO, não um apagão.
   Reescrever o arquivo para tirar uma linha briga com tudo que o formato dá de
   graça: a escrita atômica por linha, a leitura sem carregar tudo, e a garantia
   de que uma queda de energia perde no máximo o último append. Pior, abriria a
   porta para perder linha boa por um bug de reescrita.
   Então excluir é acrescentar um "esta linha não conta mais", e a leitura
   filtra. O arquivo continua sendo o que aconteceu; a tela mostra o que o
   cliente quer ver. E dá para desfazer, que é o que se espera de um botão de
   excluir clicado sem querer. */
var ARQ_EXCLUSOES = path.join(BASE, "exclusoes.jsonl");

/* O DETALHE DA BUSCA MORA FORA DA TABELA DE LISTAGEM.
   `produtos.jsonl` é lido INTEIRO a cada consulta — resumo, ranking, histórico
   de um produto. Guardar ali os ~35 candidatos de cada busca engordou cada
   observação de ~700 bytes para ~10 KB, e a conta de dois anos de uso ficou
   assim, medida: 2.400 observações = 23 MB, e ~300 ms para montar uma
   listagem que antes era instantânea. A aba Histórico faz quatro dessas.
   Então o pesado vai para um arquivo por produto, aberto só quando alguém pede
   a conferência daquele produto. A tabela de listagem volta a ser pequena, e
   quem quer o detalhe paga só pelo detalhe que pediu. */
var DIR_SNAPS = path.join(BASE, "snapshots");

function garantirPasta() {
  fs.mkdirSync(BASE, { recursive: true });
}

function acrescentar(arquivo, registro) {
  garantirPasta();

  /* Antes de anexar, garante que a última linha terminou. O `ler()` avisa que
     linha truncada "acontece de verdade" — queda de energia no meio do append —
     e o append cego grudava o registro novo no pedaço da linha velha: as duas
     viravam UMA linha ilegível, que o ler() descarta. A queda custava dois
     registros, o truncado e um correto escrito dias depois, contra a promessa
     de que se perde no máximo o último. */
  try {
    var st = fs.statSync(arquivo);
    if (st.size > 0) {
      var fd = fs.openSync(arquivo, "r");
      var ultimo = Buffer.alloc(1);
      fs.readSync(fd, ultimo, 0, 1, st.size - 1);
      fs.closeSync(fd);
      if (ultimo[0] !== 0x0a) fs.appendFileSync(arquivo, "\n", "utf8");
    }
  } catch (e) { /* arquivo ainda não existe: nada a fechar */ }

  fs.appendFileSync(arquivo, JSON.stringify(registro) + "\n", "utf8");
}

/* Lê um JSONL inteiro, pulando linha inválida em silêncio.
   Linha truncada acontece de verdade: queda de energia no meio do append. Uma
   linha perdida é aceitável; o arquivo inteiro virar ilegível por causa dela,
   não. */
function ler(arquivo) {
  var texto;
  try { texto = fs.readFileSync(arquivo, "utf8"); }
  catch (e) { return []; }
  /* Tira o BOM. Este era o ÚNICO leitor de estado persistido do projeto sem
     essa linha — pedido.js, regras.js, links.js, etapa.js, o server.js e ~25
     scripts já a tinham. Basta o cliente (ou um agente) abrir o .jsonl para
     conferir e salvar pelo Bloco de Notas ou pelo Set-Content, que os dois
     gravam UTF-8 com BOM: o JSON.parse da primeira linha estoura, o catch a
     descarta como "truncada", e a exclusão mais antiga do arquivo desaparece —
     fazendo reaparecer, em todas as telas, o item que o cliente apagou. */
  texto = texto.replace(/^﻿/, "");
  var linhas = texto.split("\n");
  var saida = [];
  for (var i = 0; i < linhas.length; i++) {
    if (!linhas[i]) continue;
    try { saida.push(JSON.parse(linhas[i])); } catch (e) { /* linha truncada */ }
  }
  return saida;
}

function agora() {
  return new Date().toISOString();
}

/* O ARQUIVO É PARA SEMPRE — o que não entra aqui não volta nunca.
   Havia duas cópias desta lista (o destaque da listagem e os fornecedores do
   snapshot), as duas guardando 8 campos enquanto o montar-data.js emite estes
   16. Sumiam justamente os que a tela do histórico renderiza:

     · `moqValor` — a entrada mínima em reais. Reabrir uma busca no Histórico
       mostrava "600 peças" sem o R$, que é a regressão consertada nos cards
       vivos em 13/08 ("entre R$ 1.078 e R$ 1.685 sumia justamente na tela onde
       a compra é decidida"), assada de novo e permanente.
     · `multiplicador` e `entrega` — sem eles a legenda "R$ 4,32 × N un." cai
       num padrão e passa a ser calculada com um multiplicador diferente do que
       produziu o custoEfetivo arquivado ao lado.
     · `naoConferido` e `funcao` — o que diz se aquele fornecedor era o produto
       do anúncio ou só um parecido.

   `visaoMatch` fica por compatibilidade com o que já está gravado, mas hoje
   NENHUM script o produz: o `app.js` desenha o selo "✓ confere / ⚠ difere" a
   partir dele, então o selo nunca aparece. Quem tem a resposta são o `funcao` e
   o `naoConferido`, que agora chegam ao arquivo. */
function copiarFornecedor(f) {
  if (!f) return null;
  return {
    valor: f.valor != null ? f.valor : null,
    custoEfetivo: f.custoEfetivo != null ? f.custoEfetivo : null,
    multiplicador: f.multiplicador != null ? f.multiplicador : null,
    entrega: f.entrega != null ? f.entrega : null,
    imagem: f.imagem || null,
    url: f.url || null,
    variante: f.variante || null,
    moqUn: f.moqUn != null ? f.moqUn : null,
    moqValor: f.moqValor != null ? f.moqValor : null,
    naoConferido: !!f.naoConferido,
    funcao: f.funcao || null,
    visaoMatch: f.visaoMatch,
    /* qual exigência da ficha ele não cumpriu (quando a conferência por ficha
       rodou) — é o que explica uma escolha meses depois */
    conferencia: f.conferencia || null
  };
}

/* ------------------------------------------------------------- gravação */

/* Registra uma busca concluída e cada produto que ela publicou.
   Guardamos o produto DESNORMALIZADO (nome, preço, custo, margem na hora) de
   propósito: o objetivo é histórico, e histórico que muda quando a fonte muda
   não é histórico. Se o fornecedor sumir da JoomPro amanhã, o registro de hoje
   tem que continuar dizendo quanto custava. */
function salvarBusca(dados, extra) {
  extra = extra || {};
  var quando = agora();
  var achados = dados.achados || [];

  /* UM PEDIDO, UMA LINHA NO HISTÓRICO.
     O `montar-data.js` roda mais de uma vez para o MESMO pedido — o painel
     inicial, o re-mount depois do refino de visão, e toda vez que alguém
     remonta à mão depois de mexer numa regra ou num filtro. Cada passagem
     acrescentava uma busca nova. Medido em 13/08/2026: o pedido
     20260813-005725 tinha QUATRO linhas de "berloque separador" no histórico e
     46 observações para 19 produtos distintos — e as quatro eram a mesma busca,
     só que remontada.

     O estrago não é cosmético: o histórico é a memória do cliente, e ele passa
     a contar quatro buscas onde houve uma. Quem olhar o painel daqui a um mês
     não tem como saber qual das linhas era a boa.

     O pedido é a identidade da busca, então a chegada de uma medição nova
     APOSENTA a anterior do mesmo pedido. Exclusão lógica, no mesmo mecanismo
     que o cliente usa pela tela: nada é apagado do arquivo append-only, e
     `restaurar` continua trazendo de volta. Excluir a busca leva junto os
     produtos dela (`produtosVivos` filtra por `quando`), então a contagem de
     observações também para de dobrar. */
  if (dados.pedido) {
    var vivas = listarBuscas().filter(function (b) {
      return b.pedido && String(b.pedido) === String(dados.pedido);
    });
    vivas.forEach(function (b) {
      excluir("busca", b.quando, null, "remontada — substituída pela medição de " + quando);
    });
  }

  var busca = {
    quando: quando,
    pedido: dados.pedido || null,
    consulta: dados.consulta || null,
    modo: extra.modo || (dados.consulta ? "palavra-chave" : "foto"),
    lote: extra.lote || null,
    publicados: achados.length,
    ocultados: {
      semCusto: dados.semCusto || 0,
      semMargem: dados.ocultadosSemMargem || 0,
      poucaVisita: dados.ocultadosPoucaVisita || 0,
      visaoReprovou: dados.ocultadosVisaoReprovou || 0
    },
    filtros: {
      minContribuicaoPct: dados.minContribuicaoPct != null ? dados.minContribuicaoPct : null,
      minVisitasDia: dados.minVisitasDia != null ? dados.minVisitasDia : null
    }
  };
  acrescentar(ARQ_BUSCAS, busca);

  achados.forEach(function (a) {
    var melhor = (a.custo && a.custo.fornecedores && a.custo.fornecedores[0]) || null;
    acrescentar(ARQ_PRODUTOS, {
      quando: quando,
      pedido: dados.pedido || null,
      consulta: dados.consulta || null,
      id: a.id,
      /* O id do CATÁLOGO, quando o anúncio pertence a um. São dois números
         diferentes e cada API quer o seu: visitas e avaliações só entendem o id
         do ANÚNCIO (catálogo devolve 0 sem erro), enquanto o ranking de vendas
         do Pulse é por catálogo. Guardar só um obriga a voltar à fonte para
         descobrir o outro — que é exatamente o que a base existe para evitar. */
      productId: a.productId || null,
      /* a palavra que trouxe este produto — é ela que liga a pesquisa de
         mercado (palavras.jsonl) ao que de fato foi medido com custo. Sem
         isso as duas tabelas ficam ao lado uma da outra sem se falar. */
      /* A CONSULTA VALE COMO PALAVRA quando o achado não traz uma.
         `a.palavra` só vem preenchido no modo foto, em que cada produto tem a
         sua; na busca por palavra-chave ele é sempre null — e era o único elo
         entre a pesquisa de mercado (palavras.jsonl) e o que foi medido com
         custo. Medido em 13/08/2026: 19 de 19 produtos com `palavra: null`, e
         a aba Pesquisa dizendo "nenhum medido" nas 30 palavras, embora a base
         tivesse a busca "berloque separador" inteira arquivada. As duas
         tabelas ficavam lado a lado sem se falar, que é exatamente o que este
         campo existe para evitar. */
      palavra: a.palavra || dados.consulta || null,
      nome: a.nome,
      categoria: a.categoria || null,
      precoVenda: a.venda ? a.venda.preco : null,
      visitas30d: a.venda ? a.venda.visitas30d : null,

      /* AVALIAÇÃO MEDIDA — os dois números que respondem "vende mesmo?"
         Até 12/08/2026 esta linha guardava só as visitas, e a avaliação que o
         montar-data.js calcula (total, média ponderada, série por mês, já
         descontando anúncios irmãos de catálogo para não contar a mesma
         avaliação N vezes) era descartada aqui, sem aviso. O efeito só
         aparecia no Histórico — o card da aba Buscar lê o data.js e mostrava
         tudo —, então a perda passou semanas invisível e não volta: quem quiser
         a avaliação de uma busca antiga teria de refazer a busca.
         `scripts/testar-base.js` é a trava que impede a fronteira de perder
         campo medido de novo. */
      avaliacoesTotal: (a.venda && a.venda.demanda && a.venda.demanda.avaliacoesTotal != null)
        ? a.venda.demanda.avaliacoesTotal : null,
      avaliacoesMedia: (a.venda && a.venda.demanda && a.venda.demanda.avaliacoesMedia != null)
        ? a.venda.demanda.avaliacoesMedia : null,
      custoEfetivo: melhor ? melhor.custoEfetivo : null,
      variante: melhor ? melhor.variante : null,
      moqUn: melhor ? melhor.moqUn : null,
      fornecedores: (a.custo && a.custo.fornecedores || []).length,
      margemContribuicaoPct: a.margemContribuicaoPct != null ? a.margemContribuicaoPct : null,

      /* A COMISSÃO MEDIDA NESTE ANÚNCIO — sem ela, a margem guardada acima
         não pode ser refeita, e a tela mostra dois números para o mesmo
         produto.

         Medido em 27/08/2026 por um leitor do Histórico: a TABELA dizia
         73,6% e o CARTÃO do mesmo produto dizia 67,6%, com o mesmo preço
         (R$ 367,89) e o mesmo custo (R$ 11,87). Seis pontos, e os decimais
         idênticos — sinal de que era a mesma fórmula com uma taxa diferente.
         Era: a comissão real daquele anúncio é 10,5%, e 16,5% é o padrão da
         Memória de custos. A tabela mostrava o número guardado (com 10,5%);
         o cartão refazia a conta a partir da base e caía no padrão, porque a
         base não guardava a comissão.

         O `achadoDaBase` do painel JÁ lia `p.comissaoPct` — a linha existe lá
         desde que a comissão passou a ser medida por anúncio. Quem não
         escrevia era esta fronteira. O dado existia e não chegava na tela. */
      comissaoPct: (a.venda && typeof a.venda.comissaoPct === "number")
        ? a.venda.comissaoPct : null,

      /* AS DUAS FOTOS, QUE ERAM O QUE FALTAVA PARA O HISTÓRICO SERVIR
         Até 09/08/2026 esta tabela guardava `fornecedores: 3` — o NÚMERO — e
         imagem nenhuma. Com isso o histórico respondia "quanto custava" e não
         respondia a pergunta que de fato se faz ao reabrir uma busca: "esse
         fornecedor era mesmo o meu produto?". Sem as duas imagens lado a lado
         ninguém percebe um casamento errado; a conferência de identidade de
         09/08 deu 2 de 36, e nada no painel denunciava isso.
         São URLs, não bytes: a base é um arquivo de texto do cliente e não vai
         virar repositório de imagem. Se a URL morrer, a miniatura quebra — e
         miniatura quebrada é uma informação honesta, diferente de nunca ter
         guardado. */
      imagem: a.imagem || null,

      /* SÓ O DESTAQUE na tabela de listagem, não a lista inteira.
         A tela de histórico usa exatamente um fornecedor por linha — o
         primeiro, para o par de fotos e o veredito. Guardar os outros aqui
         custava ~1,6 KB por observação e nada mais: em dois anos de uso são
         quase 4 MB relidos a cada consulta para exibir a primeira posição.
         Os demais estão no snapshot, que é lido quando alguém pede. */
      destaque: copiarFornecedor(melhor),

      exigencias: (a.custo && a.custo.exigencias) || [],
      /* quantos a busca trouxe e não serviram — o detalhe deles mora em
         `snapshots/<id>.jsonl` */
      recusadosQtd: (a.custo && a.custo.descartados || []).length
    });

    /* o snapshot pesado: um append por medição, num arquivo por produto */
    var recusados = (a.custo && a.custo.descartados) || [];
    if (recusados.length || (a.custo && a.custo.fornecedores || []).length) {
      gravarSnapshot(a.id, {
        quando: quando,
        pedido: dados.pedido || null,
        consulta: dados.consulta || null,
        /* a demanda POR EXTENSO: estrelas e série por mês. É o dado pesado do
           par — total e média ficam na tabela de listagem, que é relida
           inteira a cada consulta; a série só é aberta quando alguém pede o
           produto. Mesmo critério que mandou os fornecedores para cá. */
        demanda: (a.venda && a.venda.demanda) || null,
        exigencias: (a.custo && a.custo.exigencias) || [],
        fornecedores: (a.custo && a.custo.fornecedores || []).map(copiarFornecedor),
        /* Os recusados são metade da resposta: sem eles não dá para ver, três
           meses depois, que o mais barato da busca custava R$ 0,80 e era uma
           moldura sem fecho. */
        recusados: recusados.map(function (d) {
          return {
            valor: d.valor != null ? d.valor : null,
            imagem: d.imagem || null, url: d.url || null,
            variante: d.variante || null, moqUn: d.moqUn != null ? d.moqUn : null,
            conferencia: d.conferencia || null
          };
        })
      });
    }
  });

  return busca;
}

/* ------------------------------------------------------------- exclusão */

/* A chave de um produto na base é o par (busca, produto): o mesmo MLB aparece
   em buscas diferentes, e excluir "o produto" de uma delas não pode apagar o
   histórico dele nas outras — é justamente a comparação entre buscas que dá
   valor à base. `quando` identifica a busca porque é o carimbo que o
   salvarBusca usa para a linha da busca e para todos os produtos dela. */
function chaveProduto(quando, id) { return String(quando) + "|" + String(id); }

/* TRÊS ALCANCES, PORQUE "EXCLUIR" QUER DIZER COISAS DIFERENTES NA TELA
     busca         — a busca e tudo que ela publicou
     produto       — UMA observação: aquele produto naquela busca
     produtoTodas  — o produto some do histórico, em todas as buscas

   O terceiro não é luxo. Um produto medido em 4 buscas tem 4 observações, e
   excluí-lo pela lista geral (que mostra a ÚLTIMA medição de cada produto)
   apagando só uma faz ele reaparecer na hora com os números da busca anterior
   — o cliente clica em excluir, a linha continua lá com outro preço, e a
   conclusão razoável é que o botão está quebrado. */
function exclusoes() {
  var fora = { buscas: {}, produtos: {}, produtosTodos: {} };
  ler(ARQ_EXCLUSOES).forEach(function (e) {
    /* Um "desfazer" é outro append, com `desfeita: true`. Como a leitura é em
       ordem, o último registro sobre a mesma chave é o que vale. */
    var mapa, chave;
    if (e.tipo === "busca") { mapa = fora.buscas; chave = String(e.quando); }
    else if (e.tipo === "produtoTodas") { mapa = fora.produtosTodos; chave = String(e.id); }
    else { mapa = fora.produtos; chave = chaveProduto(e.quando, e.id); }
    if (e.desfeita) delete mapa[chave];
    else mapa[chave] = e.em || true;
  });
  return fora;
}

function excluir(tipo, quando, id, motivo) {
  if (["busca", "produto", "produtoTodas"].indexOf(tipo) < 0) throw new Error("tipo inválido: " + tipo);
  if (tipo !== "produtoTodas" && !quando) throw new Error("falta o carimbo da busca");
  if (tipo !== "busca" && !id) throw new Error("falta o id do produto");
  var reg = { em: agora(), tipo: tipo };
  if (tipo !== "produtoTodas") reg.quando = String(quando);
  if (tipo !== "busca") reg.id = String(id);
  if (motivo) reg.motivo = String(motivo).slice(0, 200);
  acrescentar(ARQ_EXCLUSOES, reg);
  return reg;
}

function restaurar(tipo, quando, id) {
  var reg = { em: agora(), tipo: tipo, desfeita: true };
  if (tipo !== "produtoTodas") reg.quando = String(quando);
  if (tipo !== "busca") reg.id = String(id);
  acrescentar(ARQ_EXCLUSOES, reg);
  return reg;
}

/* -------------------------------------------------------------- consulta */

/* Todo caminho de leitura passa por aqui. Se um deles esquecer o filtro, o
   cliente exclui e o registro reaparece noutra tela — pior que não ter o
   botão. */
function produtosVivos() {
  var fora = exclusoes();
  return ler(ARQ_PRODUTOS).filter(function (p) {
    if (fora.buscas[String(p.quando)]) return false;
    if (fora.produtosTodos[String(p.id)]) return false;
    return !fora.produtos[chaveProduto(p.quando, p.id)];
  });
}

function listarBuscas(opts) {
  opts = opts || {};
  var fora = exclusoes();
  var todas = ler(ARQ_BUSCAS).filter(function (b) { return !fora.buscas[String(b.quando)]; });
  if (opts.consulta) {
    var alvo = String(opts.consulta).toLowerCase();
    todas = todas.filter(function (b) {
      return b.consulta && b.consulta.toLowerCase().indexOf(alvo) >= 0;
    });
  }
  if (opts.lote) todas = todas.filter(function (b) { return b.lote === opts.lote; });
  todas.sort(function (a, b) { return String(b.quando).localeCompare(String(a.quando)); });
  return opts.limite ? todas.slice(0, opts.limite) : todas;
}

/* Histórico de UM produto — a pergunta mais útil da base:
   "esse MLB eu já olhei? quanto custava?"

   Casa por id de anúncio OU de catálogo porque quem pergunta raramente sabe
   qual dos dois tem em mãos: o link do Mercado Livre mostra o do anúncio, o
   ranking do Pulse devolve o do catálogo, e os dois se referem à mesma coisa. */
function historicoDoProduto(id) {
  return produtosVivos()
    .filter(function (p) { return p.id === id || p.productId === id; })
    .sort(function (a, b) { return String(a.quando).localeCompare(String(b.quando)); });
}

/* ---------------------------------------------------- snapshot da busca */

/* Um arquivo por produto. O id vem do nosso próprio pipeline (MLB…), mas a
   higiene é barata e o estrago de um `../` no nome do arquivo não é. */
function arqSnap(id) {
  return path.join(DIR_SNAPS, String(id).replace(/[^A-Za-z0-9_-]/g, "") + ".jsonl");
}

function gravarSnapshot(id, registro) {
  if (!id) return;
  fs.mkdirSync(DIR_SNAPS, { recursive: true });
  fs.appendFileSync(arqSnap(id), JSON.stringify(registro) + "\n", "utf8");
}

/* O SNAPSHOT de um produto: a medição, com todos os candidatos daquela busca.
   É o que a tela de conferência lê. O arquivo de trabalho
   (`dados/resultados/<id>.json`) tem os mesmos candidatos, mas é sobrescrito na
   próxima busca do mesmo produto — aqui o registro do dia fica.
   `quando` opcional escolhe uma medição específica; sem ele, a mais recente. */
function snapshotDoProduto(id, quando) {
  var linhas = ler(arqSnap(id));
  if (quando) {
    linhas = linhas.filter(function (s) { return String(s.quando) === String(quando); });
  }
  if (!linhas.length) return null;

  /* Exclusão vale para o snapshot também: uma busca ou um produto tirado do
     histórico não pode voltar pela tela de conferência.

     A PENEIRA VEM ANTES DA ESCOLHA, e essa ordem é o conserto. Antes, o código
     pegava a última medição e só então perguntava se ela estava excluída —
     respondendo `null` quando estava, como se o produto nunca tivesse sido
     medido. Mas o produto tinha outras medições vivas logo atrás: o certo é
     mostrar a última que continua valendo.

     Isso ficou mais fácil de acontecer desde que a remontagem passou a
     aposentar a medição anterior do mesmo pedido por exclusão lógica
     (13/08/2026): agora exclusão de medição é rotina, não exceção. */
  var fora = exclusoes();
  if (fora.produtosTodos[String(id)]) return null;   /* o produto inteiro saiu */

  linhas = linhas.filter(function (s) {
    return !fora.buscas[String(s.quando)] && !fora.produtos[chaveProduto(s.quando, id)];
  });
  if (!linhas.length) return null;

  linhas.sort(function (a, b) { return String(a.quando).localeCompare(String(b.quando)); });
  return linhas[linhas.length - 1];
}

/* Os produtos de UMA busca — o "abrir a busca" do histórico.
   Faltava justamente isto: a base guardava a busca (com a contagem) e os
   produtos, e nada ligava um ao outro na tela. Dava para ver "24 publicados" e
   não dava para ver QUAIS 24. */
function produtosDaBusca(quando) {
  return produtosVivos()
    .filter(function (p) { return String(p.quando) === String(quando); })
    .sort(function (a, b) {
      return (b.margemContribuicaoPct || 0) - (a.margemContribuicaoPct || 0);
    });
}

/* Produtos que já apareceram, do melhor para o pior pela última medição.
   Serve para o cliente reencontrar o que valeu a pena sem rodar tudo de novo. */
function melhoresProdutos(limite) {
  var porId = {};
  produtosVivos().forEach(function (p) {
    var atual = porId[p.id];
    if (!atual || String(p.quando) > String(atual.quando)) porId[p.id] = p;
  });
  var lista = Object.keys(porId).map(function (k) { return porId[k]; });
  lista.sort(function (a, b) {
    return (b.margemContribuicaoPct || 0) - (a.margemContribuicaoPct || 0);
  });
  return limite ? lista.slice(0, limite) : lista;
}

function resumo() {
  var buscas = listarBuscas();
  var produtos = produtosVivos();
  var pesquisas = ler(ARQ_PESQUISAS);
  var palavras = ler(ARQ_PALAVRAS);
  var ids = {};
  produtos.forEach(function (p) { ids[p.id] = true; });
  var termos = {};
  palavras.forEach(function (p) { termos[p.palavra] = true; });
  return {
    buscas: buscas.length,
    produtosDistintos: Object.keys(ids).length,
    observacoes: produtos.length,
    pesquisas: pesquisas.length,
    palavrasDistintas: Object.keys(termos).length,
    medicoesDePalavra: palavras.length,
    /* Explícito, e não buscas[0] / buscas[n-1]: `listarBuscas` devolve da mais
       RECENTE para a mais antiga, ao contrário da ordem de gravação do arquivo.
       Confiar na posição aqui trocaria "primeira" por "última" sem erro nenhum
       aparecer — o painel só mostraria duas datas plausíveis e invertidas. */
    primeira: buscas.length ? buscas.map(function (b) { return b.quando; }).sort()[0] : null,
    ultima: buscas.length ? buscas.map(function (b) { return b.quando; }).sort().pop() : null,
    onde: path.relative(path.join(__dirname, ".."), BASE)
  };
}

/* ------------------------------------------------- pesquisa de palavras */

/* Grava uma rodada de pesquisa e uma linha por palavra analisada.

   Os números vêm do JoomPulse e são ESTIMATIVA de venda, não transação — por
   isso cada palavra carrega `fonte`. O dia em que a base tiver número medido
   (visitas da API oficial, por exemplo) e número estimado lado a lado, quem
   ler precisa saber qual é qual sem adivinhar pelo nome do campo.

   `gmvPorVendedor` é o campo que decide, e é derivado: GMV do recorte dividido
   pelos vendedores que disputam ele. Palavra com GMV alto e vendedor demais
   não é oportunidade — é fila. */
function salvarPesquisa(pesquisa) {
  var quando = agora();
  var palavras = pesquisa.palavras || [];

  var cabecalho = {
    quando: quando,
    nicho: pesquisa.nicho || null,
    categoriaId: pesquisa.categoriaId || null,
    categoriaNome: pesquisa.categoriaNome || null,
    fonte: pesquisa.fonte || "joompulse",
    criterio: pesquisa.criterio || null,
    analisadas: palavras.length,
    aprovadas: palavras.filter(function (p) { return p.veredito === "testar"; }).length
  };
  acrescentar(ARQ_PESQUISAS, cabecalho);

  palavras.forEach(function (p) {
    /* `|| 0` transformava "não medido" em "medido como zero", e nos três
       campos que DECIDEM a palavra. Uma palavra que volta da JoomPulse sem o
       número de vendedores era gravada com `vendedores: 0` no palavras.jsonl,
       que é append-only: o null se perde para sempre e a tela mostra um mercado
       com zero concorrentes — que se lê como praça livre, e não como "ninguém
       contou". Todos os campos vizinhos deste mesmo objeto já preservavam a
       diferença com `!= null ? x : null`; estes três eram a exceção. */
    var vendedores = p.vendedores != null ? p.vendedores : null;
    var gmv = p.gmvMes != null ? p.gmvMes : null;
    var produtos = p.produtos != null ? p.produtos : null;
    acrescentar(ARQ_PALAVRAS, {
      quando: quando,
      nicho: pesquisa.nicho || null,
      categoriaId: pesquisa.categoriaId || null,
      palavra: p.palavra,
      origem: p.origem || null,
      fonte: p.fonte || pesquisa.fonte || "joompulse",
      produtos: produtos,
      anuncios: p.anuncios != null ? p.anuncios : null,
      vendedores: vendedores,
      vendasMes: p.vendasMes != null ? p.vendasMes : null,
      gmvMes: gmv,
      precoMedio: p.precoMedio != null ? p.precoMedio : null,
      ticket: p.ticket != null ? p.ticket : null,
      /* Derivados aqui, e não no chamador: dois chamadores calculando isso de
         jeitos diferentes é como o histórico deixa de ser comparável. */
      /* Com `gmv` podendo ser null agora, o guard tem que olhar os DOIS: em JS
         `null / 5` é 0, e um GMV por vendedor de zero seria outro número
         inventado a partir de dado que ninguém mediu. */
      gmvPorVendedor: (vendedores && gmv != null) ? gmv / vendedores : null,
      vendasPorProduto: (produtos && p.vendasMes != null) ? p.vendasMes / produtos : null,
      importavel: p.importavel != null ? p.importavel : null,
      veredito: p.veredito || null,
      motivo: p.motivo || null
    });
  });

  return cabecalho;
}

/* As palavras de uma rodada, ou o histórico inteiro de uma palavra.
   A segunda pergunta é a que ganha valor com o tempo: "essa palavra estava
   assim há três meses?" */
function listarPalavras(opts) {
  opts = opts || {};
  var todas = ler(ARQ_PALAVRAS);
  if (opts.palavra) {
    var alvo = String(opts.palavra).toLowerCase();
    todas = todas.filter(function (p) {
      return p.palavra && p.palavra.toLowerCase().indexOf(alvo) >= 0;
    });
  }
  if (opts.nicho) todas = todas.filter(function (p) { return p.nicho === opts.nicho; });
  if (opts.veredito) todas = todas.filter(function (p) { return p.veredito === opts.veredito; });
  todas.sort(function (a, b) { return (b.gmvPorVendedor || 0) - (a.gmvPorVendedor || 0); });
  return opts.limite ? todas.slice(0, opts.limite) : todas;
}

module.exports = {
  salvarBusca: salvarBusca,
  listarBuscas: listarBuscas,
  historicoDoProduto: historicoDoProduto,
  snapshotDoProduto: snapshotDoProduto,
  produtosDaBusca: produtosDaBusca,
  melhoresProdutos: melhoresProdutos,
  salvarPesquisa: salvarPesquisa,
  listarPalavras: listarPalavras,
  resumo: resumo,
  excluir: excluir,
  restaurar: restaurar,
  ARQ_BUSCAS: ARQ_BUSCAS,
  ARQ_PRODUTOS: ARQ_PRODUTOS,
  ARQ_PESQUISAS: ARQ_PESQUISAS,
  ARQ_PALAVRAS: ARQ_PALAVRAS,
  ARQ_EXCLUSOES: ARQ_EXCLUSOES
};
