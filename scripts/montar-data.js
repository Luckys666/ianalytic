/* ============================================================
   montar-data.js — escreve data.js a partir dos arquivos da busca

   Junta:
     fila/escolhas.json     fornecedores escolhidos (indice + variante)
     fila/meli.json         preco de venda e demanda
     fila/referencias.json  anuncios irmaos no MeLi
     fila/visitas.json      visitas medidas na API do MeLi (se faltar: demanda nao medida, e o painel avisa)
     fila/avaliacoes.json   estrelas medidas na API do MeLi (se faltar: card sem estrelas)
     resultados/<id>.json   imagem e URL de cada candidato

   Escrever isso a mao com 11 produtos e 28 fornecedores seria erro
   na certa; e a margem TEM que sair de codigo, nunca digitada.

       node scripts/montar-data.js
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Links = require("../nucleo/links.js");
var CalculoML = require("../nucleo/calculo-ml.js");
var ContaDoProduto = require("../nucleo/conta-do-produto.js");
var Regras = require("../nucleo/regras.js");
var Kit = require("./kit-parser.js");
var Demanda = require("../nucleo/demanda.js");
var ColetaFornecedor = require("../nucleo/coleta-fornecedor.js");

var RAIZ = path.join(__dirname, "..");

/* O CUSTO DE ENTREGAR A VENDA DESTE FORNECEDOR. As duas pontas do kit: o que o
   título do anúncio diz que UMA venda entrega (`kitSuspeito`, lido pelo
   escolhas-da-funcao.js) e o que a variante escolhida diz que é — caixa com
   preço por peça, conjunto, ou nada. Quem decide se multiplica é o
   nucleo/conta-do-produto.js, o mesmo módulo que dá peso e comissão à conta;
   aqui só se entrega a ele o que foi lido. */
function entregaDoFornecedor(f) {
  return ContaDoProduto.custoDeEntrega(f.valor, f.kitSuspeito || null, Kit.quantidadeDaVariante(f.variante), f.kitAmbiguo);
}

/* Custo em centavos — sem virar ZERO. `Math.round(0.004 * 100) / 100` é 0, e
   custo abaixo de meio centavo é plausível neste domínio (o bico atomizador
   saiu a R$ 0,28 a unidade). O 0 passava por todos os guards e
   `avaliar(129.90, 0)` dava 63,84% de margem com custo que ninguém mediu
   (auditoria de 27/08): abaixo de meio centavo, guarda o valor cheio. */
function centavos(v) {
  if (!(typeof v === "number" && isFinite(v) && v > 0)) return null;
  var c = Math.round(v * 100) / 100;
  return c > 0 ? c : v;
}

function marcarEtapa(chave, detalhe) {
  try {
    require("child_process").execFileSync(process.execPath,
      [path.join(__dirname, "etapa.js"), chave, detalhe], { stdio: "ignore" });
  } catch (e) { /* progresso e cosmetico: nunca derruba a esteira */ }
}

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

/* SEM BUSCA EM DISCO, ISTO NAO E UM ERRO DE PROGRAMA — E UMA PASTA NOVA.
 *
 * Ate 27/08/2026 as tres leituras abaixo eram diretas, e numa instalacao
 * recem-extraida o Node cuspia um stack trace de 12 linhas com
 * `ENOENT ... dadosilaescolhas.json`. Quem viu isso foi um usuario novo
 * que tinha acabado de salvar um corte na aba Regras e seguiu a receita que a
 * PROPRIA tela deu. A primeira coisa que o programa mostrou a ele foi uma
 * pilha de chamadas.
 *
 * A pasta `dados/fila` so nasce quando uma busca roda. Antes disso nao ha o
 * que remontar, e dizer isso em uma linha e o conserto inteiro.
 *
 * Sai com codigo 1 de proposito: a pessoa pediu para aplicar o corte aos
 * cards e isso nao aconteceu. Terminar em 0 faria o painel escrever "pronto"
 * sobre um painel que nao mudou. */
function lerDaFila(nome, oQueE) {
  var p = path.join(RAIZ, "dados", "fila", nome);
  if (!fs.existsSync(p)) {
    console.error("Não há busca em disco para remontar.");
    console.error("Falta dados/fila/" + nome + " (" + oQueE + "), que nasce quando a busca roda.");
    console.error("Os cortes que você salvou continuam valendo — eles entram na próxima busca.");
    process.exit(1);
  }
  try {
    return lerJson(p);
  } catch (e) {
    /* O arquivo existe e nao le: truncado por uma busca interrompida no meio
       da gravacao. O conserto e outro (rodar a busca de novo), entao a
       mensagem tambem tem de ser outra. */
    console.error("dados/fila/" + nome + " existe mas não pôde ser lido: " + e.message);
    console.error("Provavelmente a busca foi interrompida no meio da gravação. Rode a busca de novo.");
    process.exit(1);
  }
}

var escolhas = lerDaFila("escolhas.json", "os fornecedores escolhidos");
var meli = lerDaFila("meli.json", "os precos de venda medidos no Mercado Livre");
var refs = lerDaFila("referencias.json", "os anuncios irmaos");
var ativoAntesMontagem = null;
/* o pedido ativo e a pasta dele vêm do nucleo/pedido.js, perguntando pela
   raiz em que ESTE script roda: na do projeto vale o JOOM_PEDIDOS_DIR; numa
   cópia (travas) é a pasta da cópia (LUC-457) */
var Pedido = require("../nucleo/pedido.js");
try { ativoAntesMontagem = Pedido.ultimoEm(RAIZ).id; } catch(e) { /* fila avulsa */ }
if (ativoAntesMontagem && String(meli.pedido || "") !== String(ativoAntesMontagem)) {
  console.error("A fila pertence a outro pedido; refaca a busca atual antes de montar o painel.");
  process.exit(1);
}


/* Foto do card. Vinha SO das referencias confirmadas, e referencia e
   opcional: quando o levantamento de irmaos nao roda (ou o
   referencias.json e de outra busca, como aconteceu em 19/07/2026 com
   um arquivo de 100 ids da busca anterior), os 10 cards saiam com o
   placeholder cinza sem nenhum aviso.

   O fallback e a foto que a PROPRIA esteira usou para buscar na
   JoomPro — fila/jobs.json. E o anuncio alvo, entao e a imagem certa;
   so nao vinha antes porque ninguem tinha ligado os dois arquivos. */
var fotoAlvo = {};
try {
  lerJson(path.join(RAIZ, "dados", "fila", "jobs.json")).forEach(function (j) {
    if (j.fotos && j.fotos.length) fotoAlvo[j.id] = j.fotos[0];
  });
} catch (e) { /* sem fila/jobs.json: segue so com as referencias */ }

/* ESTA MEDIÇÃO É DESTA BUSCA? — a pergunta que ninguem fazia
 *
 * Os arquivos de medicao ficam em dados/fila/ e sao SOBRESCRITOS a cada
 * rodada. Quando um deles nao e regravado (a medicao falhou, o script nao
 * rodou, a busca foi interrompida), o anterior continua ali — e era lido como
 * se fosse desta busca. Medido em 12/08/2026, em disco: a fila era do pedido
 * 20260812-035701 (berloque de aviao) e o visitas.json era do 20260811-044337
 * (escapulario). O painel aplicava a demanda de uma busca noutra, sem um erro
 * aparecer, e e a demanda que decide publicar ou esconder cada produto.
 *
 * Duas reguas, porque nem todo arquivo carimba o pedido:
 *   1. pedido diferente do da fila  → nao e desta busca;
 *   2. medicao mais VELHA que a fila → impossivel: o buscar.js monta a fila e
 *      so depois mede. E a mesma pergunta do conferir-folhas.js.
 *
 * Descartar e melhor que usar: sem visita medida o corte de demanda nao roda e
 * o painel DIZ que nao mediu; com visita alheia ele corta com numero de outro
 * produto e ninguem percebe. */
function medicaoDestaBusca(nome, meta) {
  if (!meta) return null;
  /* o carimbo de tempo nao tem um nome so: visitas.json grava `geradoEm`,
     avaliacoes.json e comissoes.json gravam `quando`. Ler so um dos dois
     desliga a regua de idade justamente nos arquivos que nao carimbam o
     pedido — que sao os que mais precisam dela. */
  var carimbo = meta.geradoEm || meta.quando || null;
  var motivo = null;
  if (meta.pedido && meli.pedido && String(meta.pedido) !== String(meli.pedido)) {
    motivo = "foi medida no pedido " + meta.pedido + ", e esta busca e o " + meli.pedido;
  } else if (carimbo && meli.geradoEm && String(carimbo) < String(meli.geradoEm)) {
    motivo = "e mais velha que a fila (" + String(carimbo).slice(0, 19) +
      " contra " + String(meli.geradoEm).slice(0, 19) + ")";
  }
  if (!motivo) return meta;
  console.warn("AVISO: descartei " + nome + " — " + motivo + ".");
  console.warn("       rode a medicao de novo para esta busca; sem ela o painel");
  console.warn("       mostra os produtos sem o dado, em vez de usar o da busca anterior.");
  return null;
}

/* visitas e avaliacoes podem faltar (busca pelo terminal sem a conta do ML,
   ou medicao que falhou): o painel sai igual ao de antes, so sem a demanda
   medida, e diz isso. A busca pode seguir com demanda pendente. */
var visitasMeta = null;
var visitas = {};
try {
  visitasMeta = lerJson(path.join(RAIZ, "dados", "fila", "visitas.json"));
  visitas = (visitasMeta && visitasMeta.itens) || {};
} catch (e) { /* sem fila/visitas.json */ }

var avaliacoes = {};
var avalMeta = null;
try {
  avalMeta = lerJson(path.join(RAIZ, "dados", "fila", "avaliacoes.json"));
  avaliacoes = (avalMeta && avalMeta.itens) || {};
} catch (e) { /* sem fila/avaliacoes.json */ }
/* Comissao REAL por anuncio (API oficial do ML: varia por categoria e tipo de
   anuncio). Sem o arquivo, todo produto usa o percentual unico da memoria de
   custos — que erra nos dois sentidos: medido em 08/08/2026, a mesma busca
   tinha comissao de 12% a 19%. */
var comissoesCfg = {};
try {
  var comiMeta = medicaoDestaBusca("comissoes.json",
    lerJson(path.join(RAIZ, "dados", "fila", "comissoes.json")));
  comissoesCfg = (comiMeta && comiMeta.itens) || {};
} catch (e) { /* sem comissoes.json: vale o percentual da memoria de custos */ }

var contextoDemanda = {pedido:meli.pedido, geradoEm:meli.geradoEm};
function visitaEstado(id) { return Demanda.doEnvelope(visitasMeta,id,"visitas30d",contextoDemanda); }
function avaliacaoEstado(id) { return Demanda.doEnvelope(avalMeta,id,"total",contextoDemanda); }
Object.keys(visitas).forEach(function(id) { if (visitaEstado(id).valor === null) delete visitas[id]; });
Object.keys(avaliacoes).forEach(function(id) { if (avaliacaoEstado(id).valor === null) delete avaliacoes[id]; });
function visitasAgregadas(ids) { return Demanda.agregar(ids.map(visitaEstado)); }

/* demanda agregada: alvo + referencias confirmadas sao anuncios do
   MESMO produto, entao a soma das series e a demanda DELE — e nao
   a de um anuncio sortudo */
function montarDemanda(idsProduto) {
  var comVisita = idsProduto.filter(function (id) { return visitas[id]; });
  // A contagem da Joom Pulse já representa o catálogo do anúncio principal.
  // Irmãos não consultados não são lacunas dessa contagem, nem parcelas a somar.
  var idsAvaliacoes = avaliacaoEstado(idsProduto[0]).fonte === "joom_pulse" ? idsProduto.slice(0, 1) : idsProduto;
  var comAval = idsAvaliacoes.filter(function (id) { return avaliacoes[id]; });
  var visitasEstado = visitasAgregadas(idsProduto);
  var avaliacoesEstado = Demanda.agregar(idsAvaliacoes.map(avaliacaoEstado));

  var demanda = { anuncios: idsProduto.length, visitasEstado:visitasEstado, avaliacoesEstado:avaliacoesEstado, aprovacao:"pendente" };

  if (comVisita.length && visitasMeta) {
    var janela = visitasMeta.janelaDias || 150;
    var fim = new Date(String(visitasMeta.geradoEm).slice(0, 10) + "T00:00:00Z");
    var serie = [];
    for (var i = janela - 1; i >= 0; i--) {
      var dia = new Date(fim.getTime() - i * 86400000).toISOString().slice(0, 10);
      var soma = 0;
      comVisita.forEach(function (id) {
        soma += (visitas[id].porDia || {})[dia] || 0;
      });
      serie.push(soma);
    }
    demanda.janelaDias = janela;
    demanda.inicio = new Date(fim.getTime() - (janela - 1) * 86400000)
      .toISOString().slice(0, 10);
    demanda.visitasPorDia = serie;
    demanda.visitasJanela = serie.reduce(function (s, v) { return s + v; }, 0);
  }

  if (comAval.length) {
    var porMes = {};
    var estrelas = [0, 0, 0, 0, 0];
    var total = 0;
    /* anuncios irmaos de catalogo COMPARTILHAM as avaliacoes (a API
       devolve o mesmo conjunto para cada um) — somar sem deduplicar
       contaria a mesma avaliacao N vezes */
    var vistos = {}, avalUnicos = [];
    comAval.forEach(function (id) {
      var a = avaliacoes[id];
      var assinatura = (a.total || 0) + "·" + (a.media || 0) + "·" +
        JSON.stringify(a.porMes || {});
      if (vistos[assinatura]) return;
      vistos[assinatura] = true;
      avalUnicos.push(id);
      total += a.total || 0;
      (a.estrelas || []).forEach(function (n, j) { estrelas[j] += n || 0; });
      Object.keys(a.porMes || {}).forEach(function (m) {
        porMes[m] = (porMes[m] || 0) + a.porMes[m];
      });
    });
    var contadas = estrelas.reduce(function (s, n) { return s + n; }, 0);
    var pontos = estrelas.reduce(function (s, n, j) { return s + n * (j + 1); }, 0);
    demanda.avaliacoesTotal = total;
    demanda.avaliacoesEstado.valor = total;

    /* A média sai da distribuição quando ela existe (API oficial do ML). A
       fonte alternativa — o cubo da JoomPulse, usado desde que /reviews/item
       passou a devolver 403 — entrega a nota pronta e NÃO tem distribuição.
       Sem este caminho, todo card ficava com nota vazia tendo o número em mãos.
       Média ponderada pelo total: um anúncio com 4.000 avaliações não pode
       pesar igual a um com 8. */
    if (contadas) {
      demanda.avaliacoesMedia = Math.round((pontos / contadas) * 10) / 10;
    } else {
      var somaPeso = 0, somaNota = 0;
      avalUnicos.forEach(function (id) {
        var a = avaliacoes[id];
        if (!a || a.media == null) return;
        var peso = a.total || 1;
        somaNota += a.media * peso;
        somaPeso += peso;
      });
      demanda.avaliacoesMedia = somaPeso ? Math.round((somaNota / somaPeso) * 10) / 10 : null;
    }
    demanda.estrelas = comAval.some(function(id) { return Array.isArray(avaliacoes[id].estrelas); }) ? estrelas : null;
    demanda.avaliacoesPorMes = Object.keys(porMes).sort().map(function (m) {
      return [m, porMes[m]];
    });
  }

  return demanda;
}

var vendaPorId = {};
meli.produtos.forEach(function (p) { vendaPorId[p.id] = p; });
var resultadosPorId = {}, coletaPorId = {};
(escolhas.falhasFornecedor || []).forEach(function (f) { coletaPorId[f.id] = f; });
meli.produtos.forEach(function (p) {
  var res = ColetaFornecedor.ler(path.join(RAIZ, "dados", "resultados", p.id + ".json"));
  resultadosPorId[p.id] = res;
  var coleta = ColetaFornecedor.doResultado(res);
  if (coleta && (!coletaPorId[p.id] || res.falhaLeitura || coletaPorId[p.id].origem !== "painel")) coletaPorId[p.id] = coleta;
});

/* indice Pulse — demanda medida ÷ oferta conhecida, em 0..100. Demanda =
   visitas 30d somadas do alvo + irmaos confirmados (API oficial); oferta =
   quantos anuncios do produto se conhece (alvo + irmaos). A razao vira nota
   em escala log: cada 10× em visitas por oferta vale 25 pontos — 100
   visitas/oferta = 50, 10.000 = 100. Sem nenhuma visita medida nao tem
   indice: traço e honesto, nota inventada nao e.
   ⚠️ INTERNO: o indice fica no dado (o filtro de demanda usa `.visitas30d`) e
   no log da esteira, mas NAO aparece no card (a pedido do cliente, 22/07 —
   selo e chip removidos do app.js). */
function indicePulse(ids) {
  var soma = 0, medidos = 0;
  ids.forEach(function (id) {
    var v = visitas[id];
    if (v && typeof v.visitas30d === "number") { soma += v.visitas30d; medidos++; }
  });
  if (!medidos) return null;
  var metrica = visitasAgregadas(ids);
  var porOferta = soma / ids.length;
  var valor = Math.max(0, Math.min(100, Math.round(25 * Math.log10(porOferta + 1))));
  return {
    estado: metrica.estado, cobertura:metrica.cobertura, fonte:metrica.fonte,
    valor: metrica.estado === "medida" ? valor : null,
    classe: metrica.estado !== "medida" ? "pendente" : valor >= 75 ? "alta" : valor >= 50 ? "boa" : valor >= 25 ? "media" : "fraca",
    visitas30d: soma,
    ofertas: ids.length,
    visitasPorOferta: Math.round(porOferta),
    anunciosMedidos: medidos
  };
}

var achadosTodos = escolhas.produtos.map(function (p) {
  var res = resultadosPorId[p.id] || ColetaFornecedor.ler(path.join(RAIZ, "dados", "resultados", p.id + ".json"));
  var v = vendaPorId[p.id];
  if (!v) throw new Error("sem dado de venda para " + p.id);

  var fornecedores = p.fornecedores.filter(function (f) {
    if (coletaPorId[p.id] && coletaPorId[p.id].estado === "falha") return false;
    /* se o refino por Haiku cortou este fornecedor (funcao diferente do
       alvo) depois que ele ja fora escolhido, ele nao vai ao painel */
    var cand = res.candidatos[f.indice];
    return cand && !cand.cortado && !cand.erro;
  });

  /* "Na dúvida, não entra" — a regra que o projeto defende desde o começo.
     O filtro acima tira só o lixo do léxico. Um fornecedor que a VISÃO olhou e
     REPROVOU (visaoMatch === false) continuava passando: ele só ia para o fim
     da fila. Quando a visão reprovava TODOS os candidatos — que é o acerto do
     modelo, e quer dizer "esse produto não existe na JoomPro" — os três piores
     viravam os três fornecedores do card, com o custo de outro produto e nada
     na tela avisando (o badge saiu em 22/07).
     Agora: se sobrar ao menos um aprovado ou não-julgado, os reprovados caem.
     Se TODOS foram reprovados, o produto sai do painel — é a resposta honesta,
     e vira contador em `ocultadosVisaoReprovou`. */
  var reprovadosPelaVisao = 0;
  var sobreviventes = fornecedores.filter(function (f) {
    var cand = res.candidatos[f.indice];
    return !cand || cand.visaoMatch !== false;
  });

  /* REPROVADO SAI DA CONTA, MAS NÃO SOME DA TELA.
     Sair da conta é a regra acima e continua valendo — um fornecedor que não é
     o produto não pode virar destaque nem custo. Sumir sem deixar rastro é
     outra coisa, e era um problema: o candidato mais BARATO quase sempre é um
     dos reprovados, e o cliente que abriu a mesma busca na JoomPro via um
     preço na tela dele que o painel simplesmente não mencionava. Sem o motivo
     escrito, a conclusão natural é que o painel está errado.
     Então eles descem para uma lista à parte, com o que faltou em cada um. */
  var descartados = fornecedores.filter(function (f) {
    var cand = res.candidatos[f.indice];
    return cand && cand.visaoMatch === false;
  }).map(function (f) {
    var cand = res.candidatos[f.indice] || {};
    var entregaRecusada=entregaDoFornecedor(f);
    return {
      valor: f.valor,
      custoEfetivo:centavos(entregaRecusada.custo),
      quantidade:{aConfirmar:entregaRecusada.aConfirmar,alternativa:entregaRecusada.alternativa?{custo:centavos(entregaRecusada.alternativa.custo),rotulo:entregaRecusada.alternativa.rotulo}:null},
      entrega:entregaRecusada.entrega,
      kitSuspeito: f.kitSuspeito || null, multiplicador:entregaRecusada.multiplicador, pesoDeclarado: cand.pesoDeclarado || null,
      imagem: cand.img || null,
      url: Links.joompro(cand.url, p.id),
      variante: f.variante || null,
      moqUn: f.moqUn != null ? f.moqUn : null,
      visaoMatch: cand.visaoMatch,
      conferencia: f.conferencia || cand.conferencia || null
    };
  }).sort(function (a, b) { return (a.valor || 0) - (b.valor || 0); });

  if (sobreviventes.length) {
    reprovadosPelaVisao = fornecedores.length - sobreviventes.length;
    fornecedores = sobreviventes;
  } else if (fornecedores.length) {
    reprovadosPelaVisao = fornecedores.length;
    fornecedores = [];
  }

  /* A MEDIDA DO ANÚNCIO (01/10/2026). O card de um anúncio de 115 mm usava a
     variante de 107 mm de um fornecedor que vende 107/115/125/180 — a foto é
     a mesma, e a visão não separa. O escolhas-da-funcao.js já escolhe a
     variante da medida quando o fornecedor a tem. Quem NÃO tem (as variantes
     dizem outra medida, nenhuma diz a do anúncio) não serve de destaque nem
     de custo: sai da conta como o reprovado pela visão, e desce para a lista
     de descartados com o motivo escrito. Se nenhum fornecedor tem a medida,
     o produto sai do painel e vira contador (`ocultadosSemMedida`).
     Isto filtra; não reordena — quem sobra mantém a ordem do escolhas.json. */
  var foraDaMedida = fornecedores.filter(function (f) {
    return f.medida && (f.medida.status === "outra" || f.medida.status === "sem-preco");
  });
  /* a medida sai do título do anúncio, então é a mesma em todo fornecedor */
  var comMedida = (p.fornecedores || []).filter(function (f) { return f.medida; })[0];
  if (foraDaMedida.length) {
    fornecedores = fornecedores.filter(function (f) {
      return !(f.medida && (f.medida.status === "outra" || f.medida.status === "sem-preco"));
    });
    foraDaMedida.forEach(function (f) {
      var cand = res.candidatos[f.indice] || {};
      var entregaDaMedida=entregaDoFornecedor(f);
      descartados.push({
        valor: f.valor,
        custoEfetivo:centavos(entregaDaMedida.custo),
        multiplicador:entregaDaMedida.multiplicador,entrega:entregaDaMedida.entrega,
        kitSuspeito:f.kitSuspeito||null,pesoDeclarado:cand.pesoDeclarado||null,
        quantidade:{aConfirmar:entregaDaMedida.aConfirmar,alternativa:entregaDaMedida.alternativa?{custo:centavos(entregaDaMedida.alternativa.custo),rotulo:entregaDaMedida.alternativa.rotulo}:null},
        imagem: cand.img || null,
        url: Links.joompro(cand.url, p.id),
        variante: f.variante || null,
        moqUn: f.moqUn != null ? f.moqUn : null,
        visaoMatch: cand.visaoMatch,
        conferencia: f.conferencia || cand.conferencia || null,
        motivo: f.medida.motivo,
        medida: f.medida
      });
    });
    descartados.sort(function (a, b) { return (a.valor || 0) - (b.valor || 0); });
  }

  /* A OPÇÃO DE COMPRA (11/11/2026). A foto aprova o fornecedor; o custo é o de
     UMA opção dele. Quando a conferência leu os nomes das opções e não
     confirmou nenhuma como o produto (só refil, só peça avulsa, ou nome que
     não deixa decidir), o fornecedor não serve de destaque nem de custo: sai
     da conta como o da medida errada e desce para a lista dos que não servem,
     com o motivo. Se isso esvazia a lista, o produto sai do painel e vira
     contador (`ocultadosSemVariante`). Filtra; não reordena. */
  function opcaoNaoConfirmada(f) {
    return !!(f.varianteConferida && (f.varianteConferida.status === "duvida" || f.varianteConferida.status === "nenhuma"));
  }
  var semOpcao = fornecedores.filter(opcaoNaoConfirmada);
  if (semOpcao.length) {
    fornecedores = fornecedores.filter(function (f) { return !opcaoNaoConfirmada(f); });
    semOpcao.forEach(function (f) {
      var cand = res.candidatos[f.indice] || {};
      var entregaDaOpcao = entregaDoFornecedor(f);
      descartados.push({
        valor: f.valor,
        custoEfetivo: centavos(entregaDaOpcao.custo),
        multiplicador: entregaDaOpcao.multiplicador, entrega: entregaDaOpcao.entrega,
        kitSuspeito: f.kitSuspeito || null, pesoDeclarado: cand.pesoDeclarado || null,
        quantidade: { aConfirmar: entregaDaOpcao.aConfirmar, alternativa: entregaDaOpcao.alternativa ? { custo: centavos(entregaDaOpcao.alternativa.custo), rotulo: entregaDaOpcao.alternativa.rotulo } : null },
        imagem: cand.img || null,
        url: Links.joompro(cand.url, p.id),
        variante: f.variante || null,
        moqUn: f.moqUn != null ? f.moqUn : null,
        visaoMatch: cand.visaoMatch,
        conferencia: f.conferencia || cand.conferencia || null,
        motivo: f.varianteConferida.motivo,
        varianteConferida: f.varianteConferida
      });
    });
    descartados.sort(function (a, b) { return (a.valor || 0) - (b.valor || 0); });
  }

  /* DE QUAL FOTO VEIO CADA COISA (11/11/2026). A busca por imagem roda com até
     três fotos: a principal (no modo foto, a que a pessoa enviou) e as dos
     anúncios que casaram com ela. O resultado guardava quantos candidatos cada
     uma trouxe e o card não dizia nada — a tela mostrava a foto de um anúncio
     ao lado de cada fornecedor, e quem buscou por foto concluiu que a foto
     dele não tinha sido usada. Vai para o card, foto a foto, inclusive a que
     falhou: falha de envio não pode virar "0 candidatos" calado. */
  var modoFoto = meli.origem === "modo-foto";
  var fotosDaBusca = Array.isArray(res.fotos) ? res.fotos : [];
  function origemDaFoto(n) {
    var caminho = fotosDaBusca[n - 1];
    return modoFoto && caminho && !/^https?:\/\//i.test(caminho) ? "enviada" : "anuncio";
  }
  var buscasPorFoto = (res.buscas || []).map(function (b) {
    return {
      foto: b.foto,
      origem: origemDaFoto(b.foto),
      /* null = a consulta não respondeu; 0 = respondeu e não havia nada */
      achados: b.erro ? null : (typeof b.achados === "number" ? b.achados : null),
      falhou: !!b.erro,
      vazio: !!b.vazioAposEsperar
    };
  });
  /* A foto principal, quando é a que a pessoa enviou e o painel consegue
     servi-la (o server.js só entrega /dados/pedidos/<id>/foto-N.ext). */
  var fotoPrincipal = res.fotoAlvo || fotoAlvo[p.id] || null;
  var fotoReferencia = null;
  if (modoFoto && fotoPrincipal && /^dados\/pedidos\/[A-Za-z0-9_-]+\/foto-\d+\.(jpe?g|png|webp|gif)$/i.test(fotoPrincipal)) {
    fotoReferencia = { origem: "enviada", url: "/" + fotoPrincipal };
  }

  fornecedores = fornecedores.map(function (f) {
    var cand = res.candidatos[f.indice];
    if (!cand) throw new Error(p.id + ": candidato #" + f.indice + " nao existe");
    var ent = entregaDoFornecedor(f);
    var mult = ent.multiplicador;
    return {
      valor: f.valor,
      kitSuspeito: f.kitSuspeito || null, pesoDeclarado: cand.pesoDeclarado || null,
      multiplicador: Math.round(mult * 100) / 100,
      medida: f.medida || null,
      /* a leitura do nome da opção: { status: "confirmada" } ou null (ninguém
         leu — o card diz "opção a confirmar" e não pinta a margem de verde) */
      varianteConferida: f.varianteConferida || null,
      /* em quais fotos da busca este fornecedor apareceu, com a origem de
         cada uma ("enviada" = a foto de quem buscou; "anuncio" = do ML) */
      vistoEm: (Array.isArray(cand.vistoEm) ? cand.vistoEm : (cand.daFoto ? [cand.daFoto] : []))
        .map(function (n) { return { foto: n, origem: origemDaFoto(n) }; }),
      entrega: ent.entrega,
      /* quando só uma das pontas do kit falou: o motivo e o outro extremo da
         conta, para o card dizer "a confirmar" em vez de afirmar */
      quantidade: {
        aConfirmar: ent.aConfirmar,
        alternativa: ent.alternativa
          ? { custo: centavos(ent.alternativa.custo), rotulo: ent.alternativa.rotulo } : null
      },
      /* ZERO AQUI SERIA CUSTO INVENTADO. `Math.round(0.004 * 100) / 100` é 0,
         e custo por unidade abaixo de meio centavo é plausível neste domínio
         (o bico atomizador saiu a R$ 0,28 a unidade; um MOQ maior divide
         mais). O 0 passava por todos os guards — `efetivo != null` aceitava —
         e `avaliar(129.90, 0)` devolvia 63,84% de contribuição com
         `saudavel: true`: card publicado, margem de 64%, custo que ninguém
         mediu. O irmão `avaliar(x, null)` foi endurecido em 16/08; o zero
         explícito escapou. Achado na auditoria de 27/08. */
      custoEfetivo: centavos(ent.custo),
      moqUn: f.moqUn,
      moqValor: f.moqValor,
      /* ninguém confirmou que este fornecedor é o produto do anúncio — o
         escolhas-da-funcao.js já calculava e o campo parava ali */
      naoConferido: !!f.naoConferido,
      imagem: cand.img,
      url: Links.joompro(cand.url, p.id),
      /* conferencia funcional: "exato" (mesmo produto/spec) ou "variacao"
         (mesmo tipo, tamanho/detalhe difere). O painel mostra como badge. */
      funcao: cand.funcao || null,
      /* visaoMatch: a VISÃO confirmou que a imagem do candidato é o MESMO
         produto da foto do anúncio (true) ou diferente (false); undefined =
         refino de visão ainda não rodou. Ver refinar-visao.js. */
      visaoMatch: cand.visaoMatch,
      /* O MOTIVO, quando a conferência foi por ficha (conferir-candidatos.js):
         quais exigências do produto este fornecedor não cumpre. Sem isso o card
         só conseguia dizer "difere", e "difere" não deixa ninguém discordar —
         nem do critério, nem do veredito. */
      conferencia: f.conferencia || cand.conferencia || null,
      variante: f.variante,
      varianteAlvo: f.variante,
      variantePos: f.variantePos,
      varianteDe: f.varianteDe,
      /* fornecedor que não listou as opções, com faixa de preço: a opção fica
         a confirmar (LUC-508, ver escolhas-da-funcao.js) */
      opcoesSemLista: f.opcoesSemLista || null,
      degraus: f.degraus,
      /* Quantas unidades o ANÚNCIO entrega por venda, quando o título diz.
         Sozinho continua sendo sinal: só vira multiplicador quando a variante
         do fornecedor também disse o que é (ver entregaDoFornecedor). */
      kitSuspeito: f.kitSuspeito || null
    };
  });

  /* NAO reordenar por custo. O escolhas.json ja ordenou os fornecedores por
     IDENTIDADE (funcao "exato" primeiro, depois semelhanca visual da busca por
     imagem). Ordenar por custo aqui DESTRUIA isso e punha o mais BARATO como
     destaque — que costuma ser um acessorio/produto errado: num anuncio de
     CUBA (R$258 a pia real, match "exato") o destaque virava um "Ralo de Chao"
     a R$6,31 que o lexico marcou exato por engano, gerando margem falsa de 96%.
     O destaque tem que ser o melhor MATCH; se ele nao da margem, o filtro de
     margem corta o card — resposta honesta. (Bug de 21/07.)
     Mantemos a ordem do escolhas; os demais fornecedores ficam como alternativa. */

  /* p.refs limita as referencias as que EU confirmei na folha de
     conferencia — o levantamento original deixou entrar anuncio de
     outra marca, e referencia errada engana tanto quanto fornecedor
     errado */
  var refsConfirmadas = (refs[p.id] || []).filter(function (r) {
    return !p.refs || p.refs.indexOf(r.id) !== -1;
  });
  var idsProduto = [p.id];
  refsConfirmadas.forEach(function (r) {
    if (idsProduto.indexOf(r.id) === -1) idsProduto.push(r.id);
  });

  return {
    id: p.id,
    /* id do catálogo, quando o anúncio faz parte de um. Vai junto para a base
       (nucleo/banco.js) porque as duas APIs querem números diferentes: visitas
       e avaliações só aceitam o id do ANÚNCIO, o ranking do Pulse é por
       catálogo. Sem os dois gravados, consultar a base não responde e alguém
       tem que voltar à fonte. */
    productId: (v && v.productId) || p.productId || null,
    /* palavra que trouxe o produto: é o elo entre a pesquisa de mercado e o que
       foi medido com custo. Sem ela, o painel tem duas tabelas que não se falam. */
    palavra: (v && v.palavra) || p.palavra || null,
    nome: p.nome,
    categoria: (v && v.categoria) || p.categoria || null,
    confianca: p.confianca,
    imagem: (refs[p.id] && refs[p.id][0] && refs[p.id][0].imagem) || fotoAlvo[p.id] || null,
    /* MODO FOTO: a referência do produto é a foto que a pessoa enviou, não a
       do anúncio que casou com ela. Foi com ESTA foto que a JoomPro foi
       consultada primeiro e que a conferência comparou os candidatos; o card
       tem de mostrar a mesma. `imagem` continua sendo a do anúncio (o
       relatório e a base a usam, e ela abre fora do painel). */
    fotoReferencia: fotoReferencia,
    venda: {
      preco: v.menorPreco,
      fonte: "Mercado Livre",
      precoLider: v.precoAlvo,
      /* Comissão REAL deste anúncio (API do ML), quando medida. O painel
         recalcula a margem no cliente ao trocar o peso, então ele precisa do
         número aqui — senão o card voltaria ao percentual único no primeiro
         recálculo e a margem mudaria sozinha na tela. */
      comissaoPct: (comissoesCfg[p.id] && typeof comissoesCfg[p.id].pct === "number")
        ? comissoesCfg[p.id].pct : null,
      comissaoTipo: (comissoesCfg[p.id] && comissoesCfg[p.id].listingType) || null,
      comissaoOrigem: (comissoesCfg[p.id] && comissoesCfg[p.id].fonte) || null,
      comissaoData: (comissoesCfg[p.id] && comissoesCfg[p.id].dataTabela) || null,
      comissaoAviso: (comissoesCfg[p.id] && comissoesCfg[p.id].aviso) || null,
      /* demanda MEDIDA (nao estimada): visitas do anuncio alvo na
         API oficial do MeLi — scripts/visitas.js */
      visitas30d: visitas[p.id] ? visitas[p.id].visitas30d : null,
      visitasTotal: visitas[p.id] ? visitas[p.id].visitasTotal : null,
      /* nota 0-100 do produto: demanda medida ÷ oferta conhecida */
      indice: indicePulse(idsProduto),
      referencias: refsConfirmadas.map(function (r) {
        return {
          url: "https://produto.mercadolivre.com.br/MLB-" + r.id.replace(/^MLB/, "") + "-_JM",
          imagem: r.imagem,
          preco: r.preco,
          vendasMes: r.vendasMes,
          visitas30d: visitas[r.id] ? visitas[r.id].visitas30d : null,
          visitasEstado: visitaEstado(r.id),
          vendedor: r.vendedor,
          nota: r.nota,
          avaliacoes: r.avaliacoes
        };
      }),
      /* series para os graficos de demanda — soma do alvo + refs */
      demanda: montarDemanda(idsProduto)
    },
    custo: {
      coleta: coletaPorId[p.id] || p.coleta || null,
      unidadesPorVenda: p.unidadesPorVenda,
      /* ofertas = candidatos que sobraram apos a conferencia funcional
         (os de funcao diferente do alvo entram cortados e nao contam) */
      ofertas: (res.candidatos || []).filter(function (c) { return !c.cortado; }).length,
      /* quantos a conferencia funcional descartou (funcao diferente do alvo) */
      descartadosPorFuncao: (res.candidatos || []).filter(function (c) { return c.cortado; }).length,
      /* quantos a VISAO olhou e reprovou (foto do candidato != foto do anuncio).
         O painel mostra isso — fornecedor sumindo sem explicacao e o tipo de
         coisa que vira ticket de suporte num produto vendido. */
      descartadosPorVisao: reprovadosPelaVisao,
      /* quantos vendem OUTRA medida que a do anúncio (107 mm num de 115) */
      descartadosPorMedida: foraDaMedida.length,
      /* quantos a foto aprovou e a leitura do nome das opções tirou: nenhuma
         opção confirmada como o produto */
      descartadosPorVariante: semOpcao.length,
      /* foto a foto, quantos candidatos a busca por imagem trouxe (e qual
         falhou); `candidatosUnicos` é o total sem repetição */
      buscas: buscasPorFoto,
      candidatosUnicos: (res.candidatos || []).length,
      /* a medida que o título do anúncio declara, quando declara */
      medidaDoAnuncio: comMedida ? comMedida.medida.alvo : null,
      /* AS EXIGÊNCIAS DA FICHA, na ordem em que foram escritas — são as
         colunas da tabela do card. Vêm daqui e não de varrer os candidatos:
         uma exigência que TODOS cumprem não aparece em nenhuma lista de falha,
         e sumia da tabela justamente quando a busca ia bem. */
      exigencias: (res.conferenciaFicha && res.conferenciaFicha.exigencias) || [],
      /* os reprovados, com preço e motivo — para conferência, nunca para a
         conta. O card mostra atrás do "ver o restante". */
      descartados: descartados,
      fornecedores: fornecedores
    }
  };
});

/* ── FILTROS DO PAINEL (regras do cliente, 21/07) ────────────────────
   So vira card o produto que passa nos TRES cortes. Cada corte e contado
   e logado — nada some calado: a regra e "medir o que um filtro corta".
     1. TEM FORNECEDOR — senao o refino zerou todos os candidatos (funcao
        diferente); conta como "sem custo", igual aos que nao acharam nada.
     2. TEM CONTRIBUICAO — o destaque (fornecedores[0], o melhor match pela
        visao, o mesmo que o painel abre em pick(0)) tem MARGEM DE CONTRIBUICAO
        >= JOOM_MIN_CONTRIBUICAO_PCT (default 25%) pela calculadora Marketfacil
        (calculo-ml.js): (venda - custo - comissao ML - frete - imposto - tacos)
        / venda. Regra do cliente (22/07): SUBSTITUIU o corte antigo por "lucro
        positivo" (que exigia so contribuicao >= operacional%, ~10%). Contribuicao
        abaixo de 25% = fora do card. Vale para os DOIS modos (foto e palavra-
        chave), pois este e o UNICO ponto de corte por card. Como margemLucro =
        contribuicao - operacional%, com operacional 10% o corte de 25% ja implica
        lucro positivo — logo e mais forte que o antigo (nada que passava antes e
        cortado sem motivo; alguns que passavam com lucro raso agora saem).
     3. TEM DEMANDA — media de >= JOOM_MIN_VISITAS_DIA visitas/dia no ML,
        medida pela API oficial (visitas30d / 30). Padrão 5/dia = 150/30d. */
/* As regras da busca moram em config/regras.json (zona livre do cliente, e
   editáveis pela aba Regras do painel; NÃO versionado). O padrão do framework
   é config/regras.padrao.json, que é o que o pacote leva. A variável de
   ambiente continua ganhando de tudo: é como se roda uma esteira pontual com
   outro corte sem alterar o arquivo de quem opera.
   Ordem: env → arquivo de quem opera → padrão versionado → o número abaixo. */
/* Quem lê as regras é o nucleo/regras.js, e não uma cópia aqui. A cópia que
   morava neste arquivo fazia `parseFloat(process.env[nome])` sem conferir nada:
   com a variável vazia (`JOOM_MIN_CONTRIBUICAO_PCT=`, que é o que sobra de um
   `export` mal terminado) o corte virava NaN — e como toda comparação com NaN é
   falsa, os DOIS cortes deixavam de funcionar de uma vez. Todo produto virava
   card, o contador de "sem margem" ficava em 0 e o cabeçalho imprimia
   "CONTRIBUICAO >= NaN%", que é a única pista que aparecia.

   O nucleo/regras.js já tinha os guards; era só usá-lo.

   OS NÚMEROS ABAIXO SÃO O ÚLTIMO RECURSO, e têm de ser iguais aos do
   config/regras.padrao.json — o testar-regras.js reprova se divergirem. Este
   aqui dizia 10 enquanto o arquivo versionado dizia 5: quem lia o código
   concluía um corte de 300 visitas/30d, e quem instalava recebia 150. */
var MIN_VISITAS_DIA = Regras.numero("JOOM_MIN_VISITAS_DIA", "minVisitasDia", 5);
var MIN_VISITAS_30D = MIN_VISITAS_DIA * 30;
var MIN_CONTRIBUICAO_PCT = Regras.numero("JOOM_MIN_CONTRIBUICAO_PCT", "minContribuicaoPct", 25);

/* O portão da identidade. Lido aqui pela primeira vez desde que a regra
   existe — ver o comentário no filtro, abaixo. */
var EXIGIR_VISAO_APROVADA = Regras.booleano("JOOM_EXIGIR_VISAO", "exigirVisaoAprovada", true);

/* A COMBINAÇÃO QUE GARANTE TELA VAZIA.
   Exigir identidade confirmada e NÃO rodar a conferência é o único par de
   regras que não pode existir: a primeira cobra o que a segunda produz. Quem
   testou em 28/08/2026 caiu nele e escreveu a frase certa — "o painel veio
   travado; a regra que exige a confirmação vem ligada, o passo que a produz
   vem desligado".

   Acontece com quem ATUALIZA: o padrão novo liga as duas, mas o config de
   quem já usava mantém `refinoVisao: false`, e o portão chega sozinho.

   Não mexo na escolha de ninguém — só recuso a combinação impossível, e digo
   qual das duas saídas resolve. */
if (EXIGIR_VISAO_APROVADA && !Regras.querVisao()) {
  console.log("");
  console.log("⚠ ESTAS DUAS REGRAS JUNTAS DEIXAM O PAINEL VAZIO:");
  console.log('  · "so o mesmo produto" está LIGADO (exige identidade confirmada)');
  console.log('  · "comparar as fotos" está DESLIGADO (é quem confirma)');
  console.log("  Ninguem vai ser confirmado, entao nenhum produto vira card.");
  console.log("  Ligue a comparacao das fotos na aba Regras da busca, ou desligue");
  console.log('  "so o mesmo produto" para ver os produtos sem confirmacao.');
  console.log("");
}


/* memoria de custos + peso por produto: a MESMA conta do painel para
   decidir o corte pelo LUCRO REAL. Frete muda por faixa de peso, entao
   cada produto usa o SEU peso (config/pesos.json), igual ao pick() do
   app.js e ao calcular-viabilidade.js — nunca o padrao para todos. */
var Custos = require("../nucleo/custos.js");
/* o padrao do pacote (config/custos.padrao.json) e, por cima, o de quem opera */
var custosCfg = Custos.lerCustos();
/* sem peso por produto: cada um cai no peso padrao da memoria */
var pesosCfg = Custos.lerPesosInformados();

var pesoPadraoKg = CalculoML.taxas(custosCfg).pesoKg;

function custoEfetivoMelhor(a) {
  var f = a.custo.fornecedores[0];   /* o DESTAQUE (melhor match pela visao), o mesmo que o painel abre em pick(0) */
  if (!f) return null;
  return ContaDoProduto.custoDoFornecedor(f, a.custo.unidadesPorVenda);
}

/* margem de CONTRIBUICAO (%) do destaque, pela Calculadora Marketfacil
   (calculo-ml.js): (venda - custo - comissao ML - frete - imposto - tacos) /
   venda. NAO desconta o operacional (custo fixo) — por isso e >= a margem de
   lucro. E a regra de corte do cliente (22/07): so vira card quem tem
   contribuicao >= MIN_CONTRIBUICAO_PCT. Substituiu o corte antigo por lucro. */
/* Os parametros (peso informado, comissao medida) vem do mesmo
   nucleo/conta-do-produto.js que o card e o relatorio final usam, e com o
   MESMO insumo: a venda.comissaoPct do achado, que e o campo que vai para o
   data.js. Ler o comissoes.json aqui seria um segundo caminho para o mesmo
   numero — e foi um segundo caminho que deixou o relatorio com 55,1% onde o
   card dizia 59,6% (01/10/2026). */
function cfgDoProduto(a) {
  return ContaDoProduto.parametros(custosCfg, ContaDoProduto.medidoDo(a, pesosCfg[a.id])).cfg;
}

function contribuicaoDoDestaque(a, efetivo) {
  return CalculoML.avaliar(a.venda.preco, efetivo, cfgDoProduto(a)).margemContribuicaoPct;
}

/* A demanda foi MEDIDA nesta busca? Não é a mesma pergunta que "existe
   fila/visitas.json".

   O corte por visitas pressupõe que alguém mediu. Quando ninguém mediu, ele não
   corta o produto fraco: corta TODOS, porque `v` vem null para cada um. O painel
   sai vazio, sem erro, com o contador dizendo "ocultados por pouca visita" — e o
   diagnóstico fica escondido num número que ninguém lê.

   Isso acontece em dois casos, e os dois são comuns:
     · a consulta pública do Mercado Livre não retorna o dado;
     · o visitas.js não fechou antes do montar-data.js e o visitas.json é da
       busca ANTERIOR, com ids que não batem com nenhum destes produtos.

   Nos dois, a resposta certa é a mesma: sem medição não há o que cortar por
   demanda. Passa todo mundo e diz na cara que a demanda não foi medida, em vez
   de entregar uma tela vazia que parece "não achamos nada". */
var comDemandaMedida = achadosTodos.filter(function (a) {
  var v = (a.venda.indice && typeof a.venda.indice.visitas30d === "number")
    ? a.venda.indice.visitas30d : a.venda.visitas30d;
  return v != null;
}).length;
var demandaMedida = comDemandaMedida > 0;
achadosTodos.forEach(function(a) {
  a.venda.demanda.aprovacao = Demanda.decidirCorte(a.venda.demanda.visitasEstado,MIN_VISITAS_30D).aprovacao;
});

var cortes = { demandaPendente:0, semVariante: 0, semMedida: 0, semForn: 0, semMargem: 0, poucaVisita: 0, visaoReprovou: 0, semIdentidade: 0 };
/* OS CORTADOS POR DEMANDA CONTINUAM NO ARQUIVO (13/08/2026, pedido do Lucas).
   O corte por visitas/dia some com a maioria dos produtos de nicho pequeno —
   43 de 59 na busca "berloque separador" —, e até hoje eles não existiam para
   quem olha a tela: o painel dizia o NÚMERO dos cortados e não dava como vê-los.
   Quem quisesse conferir tinha de mexer no config e rodar a busca inteira de
   novo, gastando coleta que já foi paga.

   Eles NÃO entram em `achados`: esse array é o que a base arquiva como
   "publicados", e misturar os dois faria o histórico dizer 59 onde passaram 9.
   Vão num campo próprio, e o padrão da tela continua sendo o do config. */
var abaixoDaDemanda = [];
var semIdentidade = [];

/* E OS OUTROS TRÊS CORTES, PELO MESMO MOTIVO (26/08/2026).
   O corte por demanda deixou de ser só um número em 13/08, e os outros três
   continuaram sendo. Numa busca em que NADA passa — o caso do bico atomizador,
   em que 35 candidatos foram achados, 9 aprovados na conferência e o custo
   medido — a tela mostrava "nenhum produto foi encontrado" e um contador. Todo
   o trabalho pago ficava invisível, e a pergunta óbvia ("qual produto era, e
   quanto faltou?") não tinha resposta sem abrir arquivo no disco.

   Cada lista guarda o que EXPLICA o corte, não só que ele houve:
     abaixoDaMargem   o achado inteiro + a contribuição que ele tem
     semFornecedor    o anúncio, sem custo porque não se achou candidato
     visaoReprovou    o anúncio + quantos candidatos a visão reprovou
     semMedida        o anúncio + a medida dele + quantos vendem outra medida

   Como no de demanda, o CORTE NÃO MUDA — muda o que dá para ver. */
var abaixoDaMargem = [];
var semFornecedor = [];
var visaoReprovou = [];
var semMedida = [];
/* o anúncio + quantos fornecedores a foto aprovou sem opção confirmada */
var semVariante = [];
function anuncioComDemanda(p) {
  var a = achadosTodos.find(function (item) { return item.id === p.id; });
  // Falha de fornecedor não invalida a medição independente do anúncio.
  // Sem conta montada, recupera a demanda da mesma fila e pelo mesmo contrato.
  var ids = [p.id];
  (refs[p.id] || []).forEach(function (r) {
    if ((!p.refs || p.refs.indexOf(r.id) !== -1) && ids.indexOf(r.id) === -1) ids.push(r.id);
  });
  return a || { id: p.id, nome: p.nome, venda: { preco: p.menorPreco, fonte: "Mercado Livre", demanda: montarDemanda(ids) } };
}
var falhasFornecedor = meli.produtos.filter(function (p) { return !!coletaPorId[p.id]; }).map(function (p) {
  var resumo = anuncioComDemanda(p);
  return resumoDoCortado(resumo,
    Object.assign({}, coletaPorId[p.id], { temFornecedor: !!(resumo.custo && resumo.custo.fornecedores.length) }));
});
(escolhas.semCusto || []).forEach(function (id) {
  var p = vendaPorId[id];
  if (p && !coletaPorId[id]) semFornecedor.push(resumoDoCortado(anuncioComDemanda(p), {}));
});

/* Nem todo cortado tem conta para mostrar: sem fornecedor não há custo, e sem
   custo não há margem. Para esses vai o anúncio e o motivo, que é o que existe. */
/* Os cortados pela opção de compra, pela medida e pela foto levam junto a
   lista dos fornecedores que não serviram, com o custo de cada um (LUC-508).
   O botão "ver conferência" da lista de cortados abre a tela de conferência,
   e ela só conhecia a mediana das opções do fornecedor: o mesmo fornecedor
   tinha um custo na lista dos que não servem e outro, com outra margem, na
   conferência. Com a lista aqui, as duas telas dizem o mesmo número
   (server.js, rota /api/conferencia). */
function resumoDoCortado(a, extra) {
  var r = {
    id: a.id,
    nome: a.nome,
    venda: a.venda,
    /* O RAMO DO LINK ESTAVA MORTO. `a.venda` não tem `url` nem `permalink` —
       os campos reais são preco, fonte, visitas30d, referencias… — então
       `linkVenda` saía sempre null e o `app.js` caía no ramo `<span>`: nome do
       produto sem link, e nenhum jeito de chegar ao anúncio a partir da lista
       de cortados. A URL é a mesma que este arquivo já monta para as
       referências, algumas linhas acima. */
    linkVenda: a.id ? ("https://produto.mercadolivre.com.br/MLB-" +
      String(a.id).replace(/^MLB/, "") + "-_JM") : null
  };
  Object.keys(extra || {}).forEach(function (k) { r[k] = extra[k]; });
  return r;
}
var achados = achadosTodos.filter(function (a) {
  if (!a.custo.fornecedores.length) {
    if (coletaPorId[a.id]) return false;
    /* Ficar sem fornecedor porque a VISÃO reprovou todos é diferente de nunca
       ter achado candidato — o primeiro quer dizer "o produto existe na JoomPro,
       mas não é este", o segundo, "não achei nada". Contar junto escondia a
       resposta mais útil das duas. */
    /* A medida vem antes porque é o ÚLTIMO filtro: ela só corta quem a visão
       deixou passar. Se ela esvaziou a lista, foi ela que tirou o produto. */
    /* A opção de compra é o filtro que roda por último: se ela esvaziou a
       lista, foi ela que tirou o produto. */
    if (a.custo.descartadosPorVariante > 0) {
      cortes.semVariante++;
      semVariante.push(resumoDoCortado(a, {
        candidatosSemOpcao: a.custo.descartadosPorVariante,
        descartados: a.custo.descartados, unidadesPorVenda: a.custo.unidadesPorVenda
      }));
    } else if (a.custo.descartadosPorMedida > 0) {
      cortes.semMedida++;
      semMedida.push(resumoDoCortado(a, {
        medidaDoAnuncio: a.custo.medidaDoAnuncio,
        candidatosForaDaMedida: a.custo.descartadosPorMedida,
        descartados: a.custo.descartados, unidadesPorVenda: a.custo.unidadesPorVenda
      }));
    } else if (a.custo.descartadosPorVisao > 0) {
      cortes.visaoReprovou++;
      visaoReprovou.push(resumoDoCortado(a, {
        candidatosReprovados: a.custo.descartadosPorVisao,
        descartados: a.custo.descartados, unidadesPorVenda: a.custo.unidadesPorVenda
      }));
    } else {
      cortes.semForn++;
      semFornecedor.push(resumoDoCortado(a, {}));
    }
    return false;
  }
  var efetivo = custoEfetivoMelhor(a);


  /* CONTRIBUICAO < MIN% = fora. Regra do cliente (22/07): so aparece card com
     margem de contribuicao >= 25% (JOOM_MIN_CONTRIBUICAO_PCT). Vale os 2 modos. */
  var contrib = (efetivo != null && a.venda.preco) ? contribuicaoDoDestaque(a, efetivo) : null;
  if (contrib == null || contrib < MIN_CONTRIBUICAO_PCT) {
    cortes.semMargem++;
    /* guarda a contribuição que ele TEM: é o número que explica o corte, do
       mesmo jeito que `visitasAferidas` explica o corte por demanda. Sem ele o
       card apareceria sem dizer o quanto faltou para passar. */
    a.contribuicaoAferida = contrib;
    abaixoDaMargem.push(a);
    return false;
  }
  /* DEMANDA AGREGADA: soma das visitas30d do alvo + irmaos (a.venda.indice.visitas30d
     ja e essa soma). No keyword sem irmaos = so o alvo (idem antes, sem regressao). No
     modo foto os irmaos sao OUTROS vendedores do MESMO produto, entao a demanda real e
     a soma — usar so a do alvo cortava produto bom (dispenser: alvo 61/30d cairia, mas
     alvo+irmaos = 418/30d passa). Fallback: visitas do alvo se nao houver indice. */
  var medicao = a.venda.demanda.visitasEstado;
  var decisao = Demanda.decidirCorte(medicao,MIN_VISITAS_30D);
  a.venda.demanda.aprovacao = decisao.aprovacao;
  if (decisao.aprovacao === "pendente") cortes.demandaPendente++;
  if (decisao.aplicarCorte) {
    cortes.poucaVisita++;
    a.visitasAferidas = medicao.valor;
    abaixoDaDemanda.push(a);
    return false;
  }
  /* O PORTÃO VEM POR ÚLTIMO, e a ordem é a correção de um defeito meu.
     Ele nasceu antes dos cortes de margem e demanda, e com isso levava a
     culpa por produto que já estava reprovado: um item com −30,5% de
     contribuição saía da tela dizendo "ninguém confirmou o fornecedor".
     Quem testou em 28/08/2026 pegou o par e resumiu o estrago — a regra
     nova parecia culpada por um produto já morto, e a tela empurrava a
     pessoa a gastar crédito de IA conferindo um item que nunca passaria.

     Conferir identidade custa tempo e IA. Só faz sentido gastar isso com
     quem passaria em tudo o mais. */
  /* O PORTÃO DA IDENTIDADE — e ele existia só no papel.
   *
   * `exigirVisaoAprovada` estava no config, na aba Regras do painel e na trava
   * que confere os campos. NENHUM script o lia. Um interruptor ligado a nada,
   * oferecendo a promessa que mais importa neste produto.
   *
   * O custo de não ter portão foi medido em 27/08/2026, par a par, nos 60
   * produtos de uma busca: 40% dos PUBLICADOS tinham foto de fornecedor de
   * outra peça — e, entre os CORTADOS por margem e demanda, só 25%. Ou seja,
   * os filtros que existiam empurravam na direção errada.
   *
   * E há um mecanismo por trás disso: quando o pareamento erra, a peça errada
   * é quase sempre menor e mais simples, logo mais barata — e é esse preço que
   * vira a margem. Um móvel de 4 gavetas casado com uma bandeja avulsa deu a
   * MAIOR margem da busca, 73,6%. O erro de pareamento não é ruído em volta do
   * sinal: ele É a fonte das margens gordas.
   *
   * Com o portão ligado, só vira card o produto cujo fornecedor em destaque
   * alguém confirmou ser a mesma peça. Quem não passou não some: entra no
   * contador e na lista de cortados, com o mesmo tratamento dos outros cortes,
   * e o botão de conferir fica na tela para quem quiser resolver.
   *
   * DESLIGADO ELE CONTINUA SENDO O QUE ERA: sem conferência não há veredito, e
   * ligar o portão sem rodar a conferência esvaziaria o painel. Por isso os
   * dois andam juntos no padrão — ver config/regras.padrao.json. */
  if (EXIGIR_VISAO_APROVADA) {
    var destaque = (a.custo.fornecedores || [])[0];
    var confirmado = !!destaque &&
      (destaque.visaoMatch === true ||
       (destaque.conferencia && destaque.conferencia.aprovado === true));
    if (!confirmado) {
      cortes.semIdentidade++;
      a.motivoIdentidade = !destaque ? "sem fornecedor"
        : destaque.naoConferido ? "ninguém conferiu este fornecedor"
        : "só o TIPO do produto foi reconhecido, pelo título — ninguém comparou as fotos";
      semIdentidade.push(a);
      return false;
    }
  }

  return true;
});

if (!demandaMedida) {
  console.log("O Mercado Livre nao informa mais visitas e avaliacoes oficiais. Demanda pendente nao significa zero vendas.");
}
/* "sem custo" mantem o sentido de sempre (nao achou fornecedor); os cortes
   por margem/visita sao motivos NOVOS e viram campos proprios no JOOM_DATA. */
var totalSemCusto = (escolhas.semCusto || []).filter(function (id) { return !coletaPorId[id]; }).length + cortes.semForn;

/* args: o 1o nao-flag e a DATA; "--final" marca que ESTE e o montar-data FINAL
   da pipeline (sem-Fable, ou o re-mount pos-Fable) → busca CONCLUIDA. */
var argsMD = process.argv.slice(2);
var buscaFinal = argsMD.indexOf("--final") >= 0;
/* HOJE, e não uma data escrita no código. O default era "19/07/2026" — o dia
   em que esta linha foi escrita — então toda chamada sem argumento carimbava o
   painel com julho. A esteira sempre passa a data, o que escondeu o defeito:
   ele só aparece quando alguém remonta o painel à mão (`node
   scripts/montar-data.js --final`), que é justamente o caminho de quem está
   consertando alguma coisa — e aí a tela diz que a busca é de três semanas
   atrás. Data errada não quebra nada e é lida como verdade. */
function hojeBR() {
  var d = new Date();
  return String(d.getDate()).padStart(2, "0") + "/" +
         String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
}
var dataArg = argsMD.filter(function (a) { return a !== "--final"; })[0] || hojeBR();

/* O payload sai numa variável própria porque quem grava o data.js não é o único
   consumidor: a base do cliente arquiva o MESMO objeto. Reparsear o arquivo
   depois de escrito seria uma segunda fonte da verdade esperando divergir. */
/* O pedido que vai no data.js é o ATIVO — o do ULTIMO.json —, não o que veio
   junto com os dados da fila. O painel compara os dois (`stale`, em
   app.js/atualizarResultados) para não mostrar resultado velho enquanto uma
   busca nova roda; se o data.js sai carimbado com o pedido anterior, essa
   comparação marca o resultado RECÉM-GERADO como velho e a seção Resultados
   fica escondida — 24 cards prontos no DOM e tela vazia, foi o que aconteceu em
   11/08 ao reprocessar a fila de "semi joias" sob um pedido novo. */
var pedidoAtivo = null;
try {
  pedidoAtivo = Pedido.ultimoEm(RAIZ).id;
} catch (e) { /* sem pedido ativo: vale o do dado */ }

var candidatosSemTitulo = 0;
var arquivosDeCandidatosNaoLidos = 0;
(meli.produtos || []).forEach(function (p) {
  try {
    var resultadoTitulo = lerJson(path.join(RAIZ, "dados", "resultados", p.id + ".json"));
    candidatosSemTitulo += require("../nucleo/titulos.js").ausentes(resultadoTitulo.candidatos);
  } catch (e) { arquivosDeCandidatosNaoLidos++; }
});
var payload = {
  /* quanto a IA desta busca custou, somado chamada por chamada (corte 7,
     nucleo/custo-ia.js). null = nenhuma chamada registrada. */
  custoIA: (function () {
    try {
      var CustoIA = require("../nucleo/custo-ia.js");
      var soma = CustoIA.somar(String(pedidoAtivo || meli.pedido || ""), RAIZ);
      return soma ? { usd: soma.usd, chamadas: soma.chamadas, semValor: soma.semValor,
        porEtapa: soma.porEtapa, frase: CustoIA.frase(soma) } : null;
    } catch (e) { return null; }
  })(),
  candidatosSemTitulo: candidatosSemTitulo,
  arquivosDeCandidatosNaoLidos: arquivosDeCandidatosNaoLidos,
  pedido: pedidoAtivo || meli.pedido,
  consulta: meli.palavraChave,
  atualizadoEm: dataArg,
  semCusto: totalSemCusto,
  falhasFornecedor: falhasFornecedor,
  ocultadosSemMargem: cortes.semMargem,
  ocultadosPoucaVisita: cortes.poucaVisita,
  ocultadosVisaoReprovou: cortes.visaoReprovou,
  /* Quantos ficaram de fora por ninguém ter confirmado a identidade do
     fornecedor. Só é diferente de zero com o portão ligado — e é o número
     que diz quanto do painel dependia de um pareamento não conferido. */
  ocultadosSemIdentidade: cortes.semIdentidade,
  /* Quantos ficaram de fora porque nenhum fornecedor vende a medida que o
     anúncio declara (só havia 107 e 125 mm para um anúncio de 115). */
  ocultadosSemMedida: cortes.semMedida,
  /* Quantos ficaram de fora porque, nos fornecedores que a foto aprovou,
     nenhuma opção de compra foi confirmada como o produto (só refil, peça
     avulsa, ou nome que não deixa decidir). */
  ocultadosSemVariante: cortes.semVariante,
  /* Como a comissão da busca foi rateada entre os parceiros. Vai para o
     painel para que a divisão uniforme seja visível, não uma promessa. */
  rateio: Links.resumoRateio(),
  semAfiliacao: Links.degradado(),
  /* false = ninguém mediu visitas nesta busca, então o corte por demanda não
     rodou. O painel precisa dizer isso: um card sem demanda medida vale menos
     que um card com demanda comprovada, e quem decide compra tem que saber
     qual dos dois está olhando. */
  demandaMedida: demandaMedida,
  resumoDemanda: Demanda.resumir(achadosTodos.map(function(a) { return a.venda.demanda.visitasEstado; })),
  demandaPendente: cortes.demandaPendente,
  /* QUANTOS DESTAQUES NINGUÉM CONFERIU — o par honesto do `demandaMedida`.
     O painel já sabe dizer "não medi a demanda"; não sabia dizer "não conferi
     o fornecedor". O `escolhas-da-funcao.js` calcula `naoConferido` desde
     sempre (léxico indefinido, ou variante recuperada, e a visão não aprovou) e
     o número morria ali: nunca era repassado ao data.js. Sem ele, um card cujo
     fornecedor foi escolhido só por ser o mais barato tem a MESMA aparência de
     um conferido foto a foto — e é a margem dele que aparece grande na tela.
     Medido em 13/08/2026: 9 de 9 destaques da busca "berloque separador" eram
     indefinidos, com o refino desligado.

     Conta sobre `achados` — os PUBLICADOS —, não sobre escolhas.produtos: a
     primeira versão contou os 59 medidos e o painel ia dizer "47 de 9
     fornecedores não foram conferidos". Denominador errado é o tipo de defeito
     que faz o leitor desconfiar do aviso inteiro. */
  destaquesNaoConferidos: achados.filter(function (a) {
    var f = (a.custo && a.custo.fornecedores || [])[0];
    return f && f.naoConferido;
  }).length,
  minVisitasDia: MIN_VISITAS_DIA,
  /* os cortados por demanda, prontos para o painel mostrar sob pedido. Ficam
     ordenados da MAIOR demanda para a menor: quem chegou mais perto de passar
     é quem interessa ver primeiro quando se pergunta "o corte está apertado?" */
  abaixoDaDemanda: abaixoDaDemanda.sort(function (x, y) {
    return (y.visitasAferidas || 0) - (x.visitasAferidas || 0);
  }),
  /* Os cortados por identidade vão INTEIROS, como os outros cortados: quem
     ficou de fora por falta de conferência é justamente quem a pessoa pode
     querer conferir. Some-los seria trocar ruído por cegueira. */
  semIdentidade: semIdentidade,
  minContribuicaoPct: MIN_CONTRIBUICAO_PCT,
  /* os cortados pela margem, do que chegou MAIS PERTO de passar para o mais
     longe: quem pergunta "o corte está apertado?" quer ver primeiro quem quase
     passou. Contribuição nula (sem conta possível) vai para o fim. */
  abaixoDaMargem: abaixoDaMargem.sort(function (x, y) {
    var a = x.contribuicaoAferida == null ? -Infinity : x.contribuicaoAferida;
    var b = y.contribuicaoAferida == null ? -Infinity : y.contribuicaoAferida;
    return b - a;
  }),
  semFornecedor: semFornecedor,
  visaoReprovou: visaoReprovou,
  semMedida: semMedida,
  semVariante: semVariante,
  naoReverificados: (escolhas.refazer || []).length,
  achados: achados
};

var saida =
  "/* ============================================================\n" +
  "   data.js — uma busca por vez, reescrito por inteiro\n" +
  "\n" +
  "   Pedido " + meli.pedido + " · palavra-chave \"" + meli.palavraChave + "\"\n" +
  "   Gerado por scripts/montar-data.js — nao editar a mao.\n" +
  "\n" +
  "   So entra card que: tem custo CONFIRMADO na JoomPro, tem MARGEM DE\n" +
  "   CONTRIBUICAO >= " + MIN_CONTRIBUICAO_PCT + "% (Marketfacil) e tem >= " + MIN_VISITAS_DIA + "\n" +
  "   visitas/dia no ML. Os demais sao ocultados (semCusto /\n" +
  "   ocultadosSemMargem / ocultadosPoucaVisita).\n" +
  "   ============================================================ */\n\n" +
  "window.JOOM_DATA = " +
  JSON.stringify(payload, null, 2) + ";\n";

fs.writeFileSync(path.join(RAIZ, "data.js"), saida, "utf8");

/* QUANDO A BUSCA ENTRA NA BASE DO CLIENTE.
   Era só no montar-data FINAL. Com a visão ligada, o final é o re-mount depois
   da conferência — e se ela parar no meio, ele nunca vem. Foi o que aconteceu
   na busca real de 01/10/2026 ("disco de corte"): 29 cards publicados no
   painel inicial e, no Histórico e na Pesquisa, "1 busca · 1 produto", de uma
   busca de agosto. O trabalho da busca existia e não chegava à tela.

   Agora o painel inicial também arquiva quando a visão vai rodar, marcado com
   a conferência PENDENTE. Duplicar não é risco: desde 13/08/2026 o
   nucleo/banco.js aposenta a medição anterior do mesmo pedido a cada
   salvarBusca ("um pedido, uma linha"), então o --final substitui a inicial.
   Uma remontagem à mão sem visão e sem --final segue sem arquivar. */
function mesmoPedidoDaMontagem(meli, escolhas, ativo) {
  return !!(meli && escolhas && meli.pedido && escolhas.pedido && String(meli.pedido) === String(escolhas.pedido) && (!ativo || String(ativo) === String(meli.pedido)));
}
function arquivamento(final, comVisao, fase, temRegistro, contextoValido) {
  if (contextoValido === false) return {arquivar:false, conferencia:null};
  if (final) return { arquivar: true, conferencia: null };
  if (temRegistro === null) return { arquivar: false, conferencia: null };
  if (temRegistro) return { arquivar: false, conferencia: null };
  if (comVisao && (fase === "rodando" || fase === "concluido")) return { arquivar: true, conferencia: "pendente" };
  return { arquivar: false, conferencia: null };
}
var faseParaArquivar = null;
try { faseParaArquivar = lerJson(path.join(Pedido.pastaDePedidosEm(RAIZ), pedidoAtivo || meli.pedido, "estado.json")).fase; }
catch (e) { /* sem estado, nao presume conferencia pendente */ }
var jaArquivada = false;
try { jaArquivada = require("../nucleo/banco.js").temRegistroDoPedido(pedidoAtivo || meli.pedido); }
catch (e) {
  jaArquivada = null;  /* leitura desconhecida nunca autoriza reabrir um pedido */
  console.warn("base do cliente · não foi possível confirmar o arquivamento anterior: " + e.message);
}
var arq = arquivamento(buscaFinal, Regras.querVisao(), faseParaArquivar, jaArquivada, mesmoPedidoDaMontagem(meli, escolhas, pedidoAtivo));

if (arq.arquivar) {
  try {
    var Banco = require("../nucleo/banco.js");

    /* A MARGEM VAI CALCULADA PARA A BASE.
       O card do data.js não carrega margem de propósito: o painel recalcula no
       cliente quando o peso muda. Só que o banco grava `a.margemContribuicaoPct`
       — campo que o payload nunca teve — e por isso arquivava `null` para todo
       produto. O efeito era mudo e estava no lugar mais visível: a aba Histórico
       lista "produtos do melhor para o pior" ordenando por um campo sempre nulo.
       A conta sai daqui, do mesmo calculo-ml.js do corte, e não do banco: a base
       é histórico, e histórico guarda o número do dia — não uma fórmula que
       muda de resposta quando a memória de custos for editada. */
    var paraBase = Object.assign({}, payload, {
      achados: (payload.achados || []).map(function (a) {
        var ef = custoEfetivoMelhor(a);
        var margem = (ef != null && a.venda && a.venda.preco)
          ? contribuicaoDoDestaque(a, ef) : null;
        return Object.assign({}, a, {
          margemContribuicaoPct: margem,
          custo: Object.assign({}, a.custo, {
            /* o banco lê fornecedores[0].custoEfetivo; garante que o número
               arquivado é o MESMO que entrou na margem acima */
            fornecedores: (a.custo && a.custo.fornecedores) || []
          })
        });
      })
    });

    var arquivado = Banco.salvarBusca(paraBase, { conferencia: arq.conferencia });
    if (arquivado.naoGravada) console.log("base do cliente · busca excluída preservada, sem novo arquivamento");
    else console.log("base do cliente · busca arquivada (" + arquivado.publicados + " produto(s))" +
      (arq.conferencia ? " · conferência de identidade ainda não terminou" : ""));
  } catch (e) {
    /* A base é histórico, não é o produto. Falhar aqui não pode derrubar a
       geração do painel, que é o que o usuário está esperando na tela. */
    console.log("nao arquivei na base: " + String(e.message).slice(0, 90));
  }
}

/* placeholder cinza no card nao gera erro nenhum no navegador: sem
   este aviso, 10 cards sem foto passam despercebidos */
var semFoto = achados.filter(function (a) { return !a.imagem; });
if (semFoto.length) {
  console.warn("AVISO: " + semFoto.length + " de " + achados.length +
    " cards sem foto do anuncio (nem referencias.json nem jobs.json tem o id):");
  semFoto.forEach(function (a) { console.warn("  - " + a.id + " " + a.nome); });
}

/* A FRASE DA BARRA FECHA A CONTA DA BUSCA (LUC-508, herdado da LUC-403). Ela
   dizia só painel, sem custo, margem e visitas: o produto que a foto, a medida,
   a opção de compra ou o portão de identidade tirou sumia da soma, e a barra
   de uma busca de 5 anúncios dizia 4. Os mesmos cortes, com as mesmas
   palavras, que a aba Buscar já soma (app.js, "fora do painel"). Corte que não
   cortou nada não entra na frase. */
/* a consulta de fornecedores que falhou e não deixou fornecedor nenhum: o
   produto sai sem passar pelos cortes acima (a mesma conta da aba Buscar) */
var semConsultaFornecedor = falhasFornecedor.filter(function (f) { return !f.temFornecedor; }).length;
marcarEtapa("painel", achados.length + " no painel · " + totalSemCusto + " sem custo · " +
  cortes.semMargem + " abaixo de " + MIN_CONTRIBUICAO_PCT + "% contrib · " + cortes.poucaVisita + " abaixo de " + MIN_VISITAS_DIA + " visita/dia" +
  (cortes.visaoReprovou ? " · " + cortes.visaoReprovou + " visão reprovou" : "") +
  (cortes.semMedida ? " · " + cortes.semMedida + " sem custo confirmado para a medida" : "") +
  (cortes.semVariante ? " · " + cortes.semVariante + " sem opção de compra confirmada" : "") +
  (cortes.semIdentidade ? " · " + cortes.semIdentidade + " sem identidade confirmada" : "") +
  (semConsultaFornecedor ? " · " + semConsultaFornecedor + " com falha na consulta de fornecedores" : ""));

/* estado da busca p/ o painel — arquivo SEPARADO do progresso.json (que o
   etapa.js reescreve por inteiro, apagando campos extras). "rodando" = a
   pipeline ainda nao terminou (com Fable, o montar-data inicial fica rodando
   ate o re-mount pos-Fable); "concluido" = este e o montar-data FINAL (--final).
   O painel esconde os cards enquanto "rodando" e recarrega sozinho ao
   "concluido". Nao-fatal (cosmetico, nunca derruba a esteira). */
try {
  /* O estado é do pedido que o PAINEL está acompanhando — o do ULTIMO.json —,
     não do `meli.pedido` que veio junto com os dados. Os dois divergem sempre
     que a esteira reprocessa uma fila anterior: em 11/08 o painel ficou preso
     em 99% com os cards escondidos e as 11 etapas concluídas, porque o estado
     foi gravado na pasta de um pedido antigo ("20260808-semijoias") enquanto o
     painel esperava notícia do pedido novo. `meli.pedido` fica de reserva. */
    var idAtivo = null;
  try {
    idAtivo = Pedido.ultimoEm(RAIZ).id;
  } catch (e0) { /* sem pedido ativo: cai no do dado */ }

  var pastaPedido = path.join(Pedido.pastaDePedidosEm(RAIZ), idAtivo || meli.pedido);
  if (!fs.existsSync(pastaPedido) && meli.pedido) {
    pastaPedido = path.join(Pedido.pastaDePedidosEm(RAIZ), meli.pedido);
  }
  if (fs.existsSync(pastaPedido)) {
    var arqEstado = path.join(pastaPedido, "estado.json");

    /* NUNCA REBAIXAR "concluido" PARA "rodando".
       O coleta.js dispara a conferência em BACKGROUND antes de a esteira
       chegar aqui. Se ela falha rápido, marca a busca como concluída — e
       este montar-data intermediário, gravando "rodando" por cima, tornava
       esse "rodando" a palavra final: o --final nunca mais vinha e o painel
       escondia os cards para sempre, com o data.js já escrito e correto.
       Era uma corrida pura, decidida por quem terminasse por último.

       Quem legitimamente devolve o estado a "rodando" numa busca NOVA é o
       esteira.js, na primeira linha, antes do passo 1 — e essa é outra pasta
       de pedido. Aqui, só o --final tem o direito de mudar a fase. */
    var jaConcluido = false;
    try {
      jaConcluido = JSON.parse(fs.readFileSync(arqEstado, "utf8")).fase === "concluido";
    } catch (e2) { /* sem estado ainda: pode gravar */ }

    if (buscaFinal || !jaConcluido) {
      fs.writeFileSync(arqEstado,
        JSON.stringify({ fase: buscaFinal ? "concluido" : "rodando", em: new Date().toISOString() }, null, 2), "utf8");
    }
  }
} catch (e) { /* cosmetico */ }
console.log("data.js escrito · " + achados.length + " produtos publicados · " +
  achados.reduce(function (s, a) { return s + a.custo.fornecedores.length; }, 0) + " fornecedores");
console.log("  ocultados: " + cortes.semForn + " sem fornecedor · " + cortes.semMargem +
  " abaixo de " + MIN_CONTRIBUICAO_PCT + "% de contribuicao · " + cortes.poucaVisita + " com < " + MIN_VISITAS_DIA +
  " visitas/dia (< " + MIN_VISITAS_30D + "/30d)" +
  /* o corte de identidade só aparece quando o portão está ligado: com ele
     desligado o número é sempre zero e a linha vira ruído */
  (EXIGIR_VISAO_APROVADA
    ? " · " + cortes.semIdentidade + " sem identidade confirmada"
    : "") +
  /* o da medida só aparece quando cortou: anúncio sem medida no título não
     passa por ele */
  (cortes.semMedida ? " · " + cortes.semMedida + " sem custo utilizavel na medida do anuncio" : "") +
  (cortes.semVariante ? " · " + cortes.semVariante + " sem opcao de compra confirmada como o produto" : ""));

/* PESO ESTIMADO NAO E CORTE — e uma afirmacao a menos. O corte de margem acima
   usou, para quem nao tem peso em config/pesos.json, o padrao da memoria de
   custos; o card marca esses produtos e aqui o numero fica dito, em vez de so
   existir na tela de quem abre card por card (decisao de 01/10/2026). */
var pesosDeclaradosIgnorados = achados.filter(function(a) {return !!ContaDoProduto.parametros(custosCfg, ContaDoProduto.medidoDo(a,pesosCfg[a.id])).pesoDeclaradoIgnorado;}).length;
if (pesosDeclaradosIgnorados) console.log("  " + pesosDeclaradosIgnorados + " declaração(ões) de peso não usadas: confira o peso real do pacote no card.");
var comPesoEstimado = achados.filter(function (a) { return ContaDoProduto.parametros(custosCfg, ContaDoProduto.medidoDo(a, pesosCfg[a.id])).pesoEstimado; }).length;
console.log("  peso do pacote: " + comPesoEstimado + " de " + achados.length +
  " publicados com peso ESTIMADO (padrao de " + pesoPadraoKg + " kg da memoria de custos)" +
  (comPesoEstimado ? " — o frete deles e chute; o card marca e o seletor de peso corrige" : ""));

/* KIT, PELO MESMO MOTIVO: quantos destaques tiveram o custo multiplicado
   porque as duas pontas falaram, e quantos ficaram "a confirmar" porque só
   uma falou. Sem isto, "o multiplicador nunca disparou" e "nenhum produto era
   kit" teriam a mesma cara no log. */
var destaques = achados.map(function (a) { return a.custo.fornecedores[0] || {}; });
var multiplicados = destaques.filter(function (f) { return f.multiplicador != null && f.multiplicador !== 1; }).length;
var kitAConfirmar = destaques.filter(function (f) { return f.quantidade && f.quantidade.aConfirmar; }).length;
console.log("  kit: " + multiplicados + " destaque(s) com o custo ajustado pela quantidade · " +
  kitAConfirmar + " com a quantidade por pacote a confirmar");

if (EXIGIR_VISAO_APROVADA && !achados.length && cortes.semIdentidade) {
  console.log("");
  console.log("  Nenhum produto passou porque ninguem conferiu a identidade dos fornecedores.");
  console.log("  Ligue 'comparar as fotos' na aba Regras da busca e rode a conferencia —");
  console.log("  ou desligue 'so o mesmo produto' para ver os " + cortes.semIdentidade + " sem confirmacao.");
}

achados.forEach(function (a) {
  var f = a.custo.fornecedores[0];
  var efetivo = ContaDoProduto.custoDoFornecedor(f, a.custo.unidadesPorVenda);
  var margem = Math.round(((a.venda.preco - efetivo) / a.venda.preco) * 100);
  var iq = a.venda.indice;
  console.log("  " + String(margem).padStart(4) + "%  " +
    ("R$ " + a.venda.preco.toFixed(2)).padStart(10) + " venda  ←  " +
    ("R$ " + efetivo.toFixed(2)).padStart(10) + " custo   " +
    ("Pulse " + (iq ? String(iq.valor).padStart(3) : "  —")) + "   " + a.nome);
});
