/* ============================================================
   server.js — servidor local do Joom Pulse

   Faz duas coisas:
   1. entrega os arquivos do painel (index.html, css, js, img)
   2. recebe o pedido de busca em POST /api/pedido e grava tudo
      em disco, incluindo as fotos enviadas

   Sem dependências: só a biblioteca padrão do Node.

      node server.js        →  http://localhost:8777

   O que grava, a cada pedido, em pedidos/<carimbo>/:
      pedido.json  — palavra-chave, data e lista de fotos
      foto-1.jpg…  — as imagens, como arquivo de verdade

   E reescreve pedidos/ULTIMO.json apontando para o mais recente,
   para o agente saber onde olhar sem procurar.
   ============================================================ */

var http = require("http");
var fs   = require("fs");
var path = require("path");

/* a porta padrão 8777 tem dono único por máquina (CLAUDE.md);
   PORTA=8891 node server.js sobe uma instância de teste sem briga */
var PORTA = Number(process.env.PORTA) || 8777;

/* SÓ a própria máquina, por padrão.
   Até 07/08/2026 o listen ia sem host, o que é bind em 0.0.0.0 — e como o
   servidor estático entrega qualquer arquivo sob a raiz (inclusive .json),
   quem estivesse no mesmo Wi-Fi baixava scripts/sessao.json e ficava com a
   sessão logada da JoomPro. Coworking, hotel, escritório de cliente.
   Para expor de propósito (demo na rede local), JOOM_HOST=0.0.0.0 — e aí
   é decisão consciente de quem roda, não um descuido do projeto. */
var HOST = process.env.JOOM_HOST || "127.0.0.1";
var RAIZ = __dirname;
/* Mesma variável do nucleo/pedido.js, e por isso mesmo: com o pedido.js
   respeitando JOOM_PEDIDOS_DIR e o servidor não, um teste que isola os pedidos
   via nas duas metades uma pasta diferente — grava de mentira e lê de verdade. */
var PASTA_PEDIDOS = process.env.JOOM_PEDIDOS_DIR || path.join(RAIZ, "dados", "pedidos");
var LIMITE_CORPO = 40 * 1024 * 1024;   // 40 MB, cabe várias fotos em base64
var ARQ_MARCAS = path.join(RAIZ, "dados", "fila", "imagens-busca.json");
var MAX_IMAGENS_BUSCA = 3;

var TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".css":  "text/css; charset=utf-8",
  ".js":   "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg":  "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png":  "image/png",
  ".webp": "image/webp",
  ".gif":  "image/gif",
  ".svg":  "image/svg+xml"
};

/* ─────────────  gravação do pedido  ───────────── */

/* Abrir pedido mora no nucleo/pedido.js: o painel e o `scripts/buscar.js`
   precisam abrir do MESMO jeito. Quando só o painel abria, quem buscava pelo
   terminal herdava o pedido anterior e a busca inteira era gravada sob a
   palavra-chave errada. */
var Pedido = require("./nucleo/pedido.js");

/* "1 dia" / "3 dias" — o "dia(s)" aparecia em toda linha de "quando foi
   medido", que é justamente a linha que a pessoa lê para decidir se confia
   no número. Parêntese ali é ruído no meio da resposta. */
function diasEmTexto(n) {
  return n + (n === 1 ? " dia" : " dias");
}

var progressoInicial = Pedido.progressoInicial;

function gravarPedido(dados) {
  var pedido = Pedido.criar(dados);

  console.log("[pedido] " + pedido.id +
    " · palavra-chave: " + (pedido.palavraChave || "—") +
    " · fotos: " + pedido.fotos.length);

  return pedido;
}

/* ─────────────  imagens marcadas para a busca JoomPro  ───────────── */

/* No painel o usuário marca até 3 imagens do MESMO produto. Cada foto
   devolve um conjunto diferente de fornecedores na busca por imagem da
   JoomPro, e é a quantidade marcada que define quantas buscas o
   scripts/coleta.js roda para o produto. (Era o daemon.js, que saiu do
   projeto quando a coleta virou um passo só.) */

function lerMarcas() {
  try {
    return JSON.parse(fs.readFileSync(ARQ_MARCAS, "utf8").replace(/^﻿/, ""));
  } catch (e) {
    return {};
  }
}

function gravarMarcas(dados) {
  var produto = String(dados.produto || "").trim();
  if (!produto) throw new Error("informe o produto (id do anúncio alvo)");
  if (!Array.isArray(dados.imagens)) throw new Error("imagens deve ser uma lista de URLs");

  var imagens = dados.imagens.filter(function (u) {
    return typeof u === "string" && /^https?:\/\//.test(u);
  });
  if (imagens.length > MAX_IMAGENS_BUSCA) {
    throw new Error("no máximo " + MAX_IMAGENS_BUSCA + " imagens por produto");
  }

  var marcas = lerMarcas();
  if (imagens.length) marcas[produto] = imagens;
  else delete marcas[produto];

  fs.mkdirSync(path.dirname(ARQ_MARCAS), { recursive: true });
  fs.writeFileSync(ARQ_MARCAS, JSON.stringify(marcas, null, 2), "utf8");

  console.log("[marcas] " + produto + " · " + imagens.length +
    (imagens.length === 1 ? " imagem" : " imagens") + " para a busca JoomPro");
  return marcas;
}

/* ─────────────  arquivos estáticos  ───────────── */

/* O nome de arquivo COMO O SISTEMA VAI ABRIR, não como veio escrito.
   No Windows os dois não são a mesma coisa, e a diferença já valeu um
   vazamento de credencial (medido em 13/08/2026, ver abaixo):

     "sessao.json::$DATA"  → o NTFS abre o stream padrão: é o arquivo inteiro
     "sessao.json:oculto"  → um stream alternativo do MESMO arquivo
     "sessao.json."        → o ponto final é descartado
     "sessao.json   "      → espaços finais idem

   Qualquer guarda que compare o nome escrito contra uma lista erra em todos os
   quatro. Aqui o nome é reduzido primeiro ao que o disco vai entender, e só
   então comparado. */
function nomeQueOSistemaAbre(caminho) {
  var base = path.basename(caminho);
  var doisPontos = base.indexOf(":");
  if (doisPontos >= 0) base = base.slice(0, doisPontos);   /* corta o ADS */
  return base.replace(/[.\s]+$/, "");                      /* ponto e espaço finais */
}

var CREDENCIAIS = /^(sessao|sessao-pulse|pool-sessoes|ml-conta)\.json$/i;

function servirArquivo(req, res) {
  /* URL malformada não pode derrubar o painel. Medido em 13/08/2026: um
     `GET /%` lançava URIError aqui, e como isto roda dentro do handler do
     servidor, o processo INTEIRO morria — três caracteres derrubavam o painel
     de qualquer usuário, de qualquer lugar que alcançasse a porta. */
  var alvo;
  try {
    alvo = decodeURIComponent(req.url.split("?")[0]);
  } catch (e) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("URL inválida.");
    return;
  }

  /* O byte zero trunca o caminho em algumas camadas nativas e não em outras —
     é o truque clássico para fazer a guarda ver um nome e o disco abrir outro. */
  if (alvo.indexOf("\0") >= 0) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("URL inválida.");
    return;
  }

  /* Dois-pontos não existe em caminho de recurso web; no Windows ele é o
     separador de stream do NTFS. Barrar aqui mata o ADS na entrada, antes de
     qualquer decisão sobre o arquivo. É a primeira das duas defesas. */
  if (alvo.indexOf(":") >= 0) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Caminho inválido.");
    return;
  }

  if (alvo === "/") alvo = "/index.html";

  var caminho = path.join(RAIZ, alvo);

  // impede sair da pasta do projeto
  if (path.relative(RAIZ, caminho).startsWith("..")) {
    res.writeHead(403).end("Fora do projeto");
    return;
  }

  /* Credencial não se serve por HTTP, nem para a própria máquina.
     O bind em 127.0.0.1 já resolve o caso do vizinho de Wi-Fi, mas ele é uma
     linha que o próprio CLAUDE.md convida a mudar (JOOM_HOST=0.0.0.0, "demo na
     rede local"). Quando alguém fizer isso, a sessão da JoomPro e as chaves do
     Mercado Livre não podem voltar a ser um GET. Duas defesas, não uma.

     A guarda antiga casava o caminho escrito contra `\.json$`, e por isso
     `GET /scripts/sessao.json::$DATA` passava direto: não termina em ".json",
     mas o NTFS entrega o arquivo inteiro. Medido em 13/08/2026 contra este
     servidor — 200 e a sessão da JoomPro no corpo da resposta. Agora a
     comparação é feita sobre o nome que o SISTEMA vai abrir. */
  if (CREDENCIAIS.test(nomeQueOSistemaAbre(caminho))) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Arquivo de credencial não é servido por HTTP.");
    return;
  }

  /* O PAINEL DO PRIMEIRO MINUTO.
     `data.js` é gerado pela busca e NÃO é versionado — o que ele carrega é
     dado do Mercado Livre e da JoomPro, que a LICENSE (condição 2) proíbe
     redistribuir. Só que numa cópia recém-instalada ele ainda não existe, e um
     painel vazio no primeiro minuto não mostra nada do que o produto faz.

     Então quem não tem busca vê a demonstração: produto, preço e fornecedor
     inventados, gerados por scripts/montar-demo.js. A primeira busca grava o
     data.js de verdade e ele passa a valer, sem ninguém trocar configuração.

     O fallback é do SERVIDOR e não do index.html de propósito: o nome que o
     painel pede continua sendo "data.js", e o app.js não precisa saber que
     existe um modo demonstração. */
  if (alvo === "/data.js" && !fs.existsSync(caminho)) {
    var demo = path.join(RAIZ, "data.demo.js");
    if (fs.existsSync(demo)) caminho = demo;
  }

  fs.readFile(caminho, function (erro, conteudo) {
    if (erro) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Não encontrado: " + alvo);
      return;
    }
    res.writeHead(200, {
      "Content-Type": TIPOS[path.extname(caminho).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(conteudo);
  });
}

/* ─────────────  servidor  ───────────── */

/* "Limpar tudo" precisa limpar de verdade: só esconder na aba não
   basta, porque data.js continua no disco e volta no F5 ou em outra
   aba. O histórico não se perde — fica em pedidos/<id>/. */
var DATA_VAZIO = [
  "/* ============================================================",
  "   data.js — nenhuma busca ativa",
  "",
  "   Zerado pelo botão \"Limpar tudo\" do painel.",
  "   O histórico das buscas anteriores continua em pedidos/<id>/.",
  "   ============================================================ */",
  "",
  "window.JOOM_DATA = {",
  "  pedido: null,",
  "  consulta: null,",
  "  atualizadoEm: null,",
  "  achados: []",
  "};",
  ""
].join("\n");

function limparBusca() {
  fs.writeFileSync(path.join(RAIZ, "data.js"), DATA_VAZIO, "utf8");

  // as fotos de fornecedor pertenciam à busca apagada
  var pastaImg = path.join(RAIZ, "img");
  var apagadas = 0;
  if (fs.existsSync(pastaImg)) {
    fs.readdirSync(pastaImg).forEach(function (nome) {
      if (/\.(jpg|jpeg|png|webp|gif)$/i.test(nome)) {
        fs.unlinkSync(path.join(pastaImg, nome));
        apagadas++;
      }
    });
  }

  console.log("[limpar] data.js zerado · " + apagadas + " imagens removidas");
  return { imagensRemovidas: apagadas };
}

function responderJson(res, codigo, obj) {
  res.writeHead(codigo, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

/* ─────────────  memória de custos  ───────────── */

/* Percentuais que saem de toda venda (operacional, imposto, comissão
   ML…). O painel lê e edita via /api/custos; os scripts da esteira
   leem o arquivo direto. A conta em si mora em calculo-ml.js. */
var Links = require("./nucleo/links.js");
var Regras = require("./nucleo/regras.js");
var CalculoML = require("./nucleo/calculo-ml.js");
var ARQ_CUSTOS = path.join(RAIZ, "config", "custos.json");

function lerCustos() {
  var gravado = {};
  try {
    gravado = JSON.parse(fs.readFileSync(ARQ_CUSTOS, "utf8").replace(/^﻿/, ""));
  } catch (e) { /* sem arquivo: valem os padrões */ }

  /* campo faltando no arquivo não some da resposta — cai no padrão */
  var saida = {};
  Object.keys(CalculoML.PADRAO).forEach(function (k) {
    saida[k] = (gravado[k] !== undefined) ? gravado[k] : CalculoML.PADRAO[k];
  });
  return saida;
}

function gravarCustos(dados) {
  var atual = lerCustos();

  /* O QUE FOI RECUSADO TEM DE VOLTAR NA RESPOSTA.
     Este laço já descartava número fora da faixa — e descartava CALADO. A
     resposta saía igual à de um salvamento bem-sucedido, e o painel escrevia
     "Salvo e já refletem na memória nova." sobre um valor que nunca entrou.

     Medido em 27/08/2026 por quem testou fora do caminho feliz: digitou
     −9999% de imposto, leu "Salvo", e foi embora achando que a memória dele
     estava com −9999%. Recusar é certo; recusar sem contar é a mentira.

     `_recusados` sai com sublinhado como o `_nota`: é campo de conversa entre
     servidor e tela, não premissa gravada — e o gravador abaixo copia só
     `atual`, então ele não vaza para o disco. */
  var recusados = [];
  ["operacionalPct", "impostoPct", "comissaoMlPct", "tacosPct",
   "pesoPadraoKg", "margemLucroMinimaPct"].forEach(function (k) {
    if (dados[k] === undefined || dados[k] === null || dados[k] === "") return;
    var v = Number(dados[k]);
    if (isFinite(v) && v >= 0 && v <= 1000) { atual[k] = v; return; }
    recusados.push({ campo: k, valor: dados[k] });
  });
  if (dados.categoriaFrete !== undefined) {
    if (typeof dados.categoriaFrete === "string" && CalculoML.FRETES[dados.categoriaFrete]) {
      atual.categoriaFrete = dados.categoriaFrete;
    } else {
      recusados.push({ campo: "categoriaFrete", valor: dados.categoriaFrete });
    }
  }

  /* A nota do arquivo é preservada se já existir. Ela é o único texto que
     explica ao cliente por que operacional vem zerado (a margem do painel é de
     CONTRIBUIÇÃO) — e sobrescrever a cada salvamento apagava isso em silêncio,
     justamente de quem mexe nos custos com frequência. */
  var notaAtual = null;
  try {
    notaAtual = JSON.parse(fs.readFileSync(ARQ_CUSTOS, "utf8").replace(/^﻿/, ""))._nota || null;
  } catch (e) { /* sem arquivo ainda: entra a nota padrão abaixo */ }

  fs.mkdirSync(path.dirname(ARQ_CUSTOS), { recursive: true });
  fs.writeFileSync(ARQ_CUSTOS, JSON.stringify(Object.assign({
    _nota: notaAtual ||
          ("Memória de custos do Joom Pulse. Percentuais sobre o preço de venda, " +
           "usados pelo custo-teto (viabilidade), pelo ROI e pelo painel. " +
           "Edite aqui ou na seção 'Memória de custos' do painel. " +
           "A conta é a da Calculadora de Preços do Marketfacil (calculo-ml.js).")
  }, atual), null, 2) + "\n", "utf8");

  console.log("[custos] operacional " + atual.operacionalPct + "% · imposto " +
    atual.impostoPct + "% · comissão ML " + atual.comissaoMlPct + "%");

  /* a memória gravada + o que ficou de fora. Cópia rasa para não pendurar o
     campo de conversa no objeto que outra chamada vai gravar. */
  var resposta = Object.assign({}, atual);
  if (recusados.length) resposta._recusados = recusados;
  return resposta;
}

/* ── regras da busca ───────────────────────────────────────────────
   O padrão NÃO é escrito aqui. Ele vem de config/regras.padrao.json, pelo
   nucleo/regras.js — o mesmo que a esteira lê.

   A versão anterior deste bloco dizia "os mesmos padrões do montar-data.js,
   repetidos aqui e não importados porque o server não deve carregar a esteira
   para responder um GET". A intenção estava certa e o `nucleo/regras.js` não
   carrega esteira nenhuma; o que a cópia produziu foi a divergência que ela
   mesma previa: aqui e no montar-data dizia 10 visitas/dia, e o arquivo que ia
   no pacote dizia 5. O painel mostrava 10 como padrão de uma regra que valia 5. */
var ARQ_REGRAS = Regras.ARQ;

var MODELOS_VISAO = ["claude-fable-5", "claude-haiku-4-5-20251001", "claude-sonnet-5"];

/* as chaves que a aba Regras conhece — o valor de cada uma vem do padrão */
var CHAVES_REGRAS = ["minContribuicaoPct", "minVisitasDia", "maxFornecedoresPorCard",
  "exigirVisaoAprovada", "refinoVisao", "modeloVisao"];

function lerRegras() {
  var gravado = {};
  try { gravado = JSON.parse(fs.readFileSync(ARQ_REGRAS, "utf8").replace(/^﻿/, "")); }
  catch (e) { /* sem arquivo: valem os padrões */ }

  var saida = {};
  var padrao = Regras.padrao();
  CHAVES_REGRAS.forEach(function (k) {
    saida[k] = (gravado[k] !== undefined) ? gravado[k] : padrao[k];
  });

  /* A variável de ambiente vence o arquivo no montar-data. Se o painel não
     contasse isso, o cliente mudaria o número na tela, veria salvar, e a
     esteira cortaria por outro valor — sem nada explicando. */
  saida._envAtiva = {};
  if (process.env.JOOM_MIN_VISITAS_DIA != null) saida._envAtiva.minVisitasDia = Number(process.env.JOOM_MIN_VISITAS_DIA);
  if (process.env.JOOM_MIN_CONTRIBUICAO_PCT != null) saida._envAtiva.minContribuicaoPct = Number(process.env.JOOM_MIN_CONTRIBUICAO_PCT);
  return saida;
}


function lerJsonOuVazio(caminho) {
  try { return JSON.parse(fs.readFileSync(caminho, "utf8").replace(/^﻿/, "")); }
  catch (e) { return {}; }
}

function gravarRegras(dados) {
  var atual = lerRegras();
  delete atual._envAtiva;

  /* A FAIXA É A MESMA QUE A TELA DECLARA — e o campo vazio não vale zero.
     Duas coisas que este bloco fazia calado:

     1. `Number("")` é 0, e 0 passava em `v >= 0`. Esvaziar a Contribuição
        mínima e salvar DESLIGAVA o corte de margem, sem uma palavra. É o corte
        que mais derruba busca, desligado por um campo em branco.

     2. O `min`/`max` do HTML dizia 0–95, 0–10000 e 1–10; aqui a faixa era
        0–10000 para os três. Uma API que aceita o que a própria tela recusa é
        uma segunda regra, e é a segunda que vale para quem chama direto.

     E, como na memória de custos, a recusa agora VOLTA na resposta: recusar é
     certo, recusar em silêncio é que era a mentira. */
  var FAIXA = {
    minContribuicaoPct: [0, 95],
    minVisitasDia: [0, 10000],
    maxFornecedoresPorCard: [1, 10]
  };
  var recusados = [];
  Object.keys(FAIXA).forEach(function (k) {
    if (dados[k] === undefined || dados[k] === null || dados[k] === "") return;
    var v = Number(dados[k]);
    if (isFinite(v) && v >= FAIXA[k][0] && v <= FAIXA[k][1]) { atual[k] = v; return; }
    recusados.push({ campo: k, valor: dados[k], de: FAIXA[k][0], ate: FAIXA[k][1] });
  });
  if (typeof dados.exigirVisaoAprovada === "boolean") atual.exigirVisaoAprovada = dados.exigirVisaoAprovada;
  if (typeof dados.refinoVisao === "boolean") atual.refinoVisao = dados.refinoVisao;
  /* lista fechada: um modelo digitado errado só falharia no meio da esteira,
     depois de a busca já ter rodado */
  if (MODELOS_VISAO.indexOf(dados.modeloVisao) >= 0) atual.modeloVisao = dados.modeloVisao;

  /* Na PRIMEIRA gravação não há regras.json — e antes as notas vinham só de
     lá, então o arquivo nascia sem uma linha de explicação. Quem abrisse
     config/regras.json via seis números sem contexto. O padrão versionado
     carrega as notas; elas entram como piso e o arquivo de quem opera manda. */
  var notas = {};
  [Regras.padrao(), lerJsonOuVazio(ARQ_REGRAS)].forEach(function (fonte) {
    Object.keys(fonte).forEach(function (k) { if (k.charAt(0) === "_") notas[k] = fonte[k]; });
  });

  fs.mkdirSync(path.dirname(ARQ_REGRAS), { recursive: true });
  /* as notas “_” voltam junto: são elas que explicam cada corte a quem abrir o
     arquivo depois, e some-las a cada salvamento esvaziaria o arquivo de sentido */
  fs.writeFileSync(ARQ_REGRAS, JSON.stringify(Object.assign({}, notas, atual), null, 2) + "\n", "utf8");

  console.log("[regras] contribuição >= " + atual.minContribuicaoPct + "% · visitas/dia >= " +
    atual.minVisitasDia + " · " + atual.maxFornecedoresPorCard + " fornecedor(es) por card");

  var resposta = lerRegras();
  if (recusados.length) resposta._recusados = recusados;
  return resposta;
}

/* peso do pacote por produto (kg) — o frete do ML muda por faixa de
   peso, então peso errado = frete errado = margem errada */
var ARQ_PESOS = path.join(RAIZ, "config", "pesos.json");

function lerPesos() {
  try {
    var j = JSON.parse(fs.readFileSync(ARQ_PESOS, "utf8").replace(/^﻿/, ""));
    return (j && typeof j.pesos === "object" && j.pesos) || {};
  } catch (e) {
    return {};
  }
}

/* ── QUEM CONFIRMA A IDENTIDADE PODE SER UMA PESSOA ──

   A tela dizia "o que falta é alguém confirmar que o fornecedor é a mesma
   peça" — e esse alguém só podia ser a IA. Quem testou em 28/08/2026 escreveu
   a frase que faltava: "não existe botão para EU confirmar". Ele estava
   olhando as duas fotos lado a lado, reconhecendo a peça, e não tinha como
   dizer isso ao programa.

   O veredito de uma pessoa vale mais que o do modelo, não menos: ela conhece o
   produto. E é gratuito e instantâneo, onde a conferência custa IA e minutos.

   Grava no MESMO campo que a esteira usa (`visaoMatch`), para o portão de
   identidade e o card não precisarem saber quem decidiu. O `porPessoa` fica ao
   lado para a tela poder dizer — e para uma conferência automática posterior
   não apagar um julgamento humano sem que ninguém perceba. */
function gravarIdentidade(dados) {
  var id = String(dados.id || "");
  if (!/^MLB[A-Za-z0-9-]+$/.test(id)) throw new Error("id de anúncio inválido");
  var url = String(dados.url || "");
  if (!url) throw new Error("sem o fornecedor a julgar");
  if (typeof dados.mesma !== "boolean") throw new Error("veredito precisa ser sim ou não");

  var arq = path.join(RAIZ, "dados", "resultados", id + ".json");
  if (!fs.existsSync(arq)) throw new Error("esta busca não está mais em disco");

  var res = JSON.parse(fs.readFileSync(arq, "utf8").replace(/^﻿/, ""));

  /* A URL QUE O CARD MANDA NÃO É A QUE O ARQUIVO GUARDA.
     No card ela vem embrulhada pelo nucleo/links.js — passa pelo /r/joompro e
     carrega a marca de parceria. No resultado ela é crua ("/pt-br/products/…").
     Comparar string com string não casava nunca, e o veredito era recusado com
     "este fornecedor não está nesta busca" — em cima de um fornecedor que
     estava.

     O que identifica o produto nas duas formas é o id no fim do caminho. */
  function idDoProduto(u) {
    var m = String(u || "").match(/\/products\/([A-Za-z0-9]+)/);
    if (m) return m[1];
    try {
      var dentro = decodeURIComponent(String(u || ""));
      var m2 = dentro.match(/\/products\/([A-Za-z0-9]+)/);
      return m2 ? m2[1] : null;
    } catch (e) { return null; }
  }

  var alvo = idDoProduto(url);
  var achou = null;
  (res.candidatos || []).forEach(function (c) {
    if (achou) return;
    if (c.url === url || c.img === url) achou = c;
    else if (alvo && idDoProduto(c.url) === alvo) achou = c;
  });
  if (!achou) throw new Error("este fornecedor não está nesta busca");

  achou.visaoMatch = dados.mesma;
  achou.conferencia = Object.assign({}, achou.conferencia || {}, {
    porPessoa: true,
    quando: new Date().toISOString(),
    aprovado: dados.mesma
  });

  fs.writeFileSync(arq, JSON.stringify(res, null, 2), "utf8");
  console.log("[identidade] " + id + " · " + (dados.mesma ? "confirmado" : "recusado") + " por uma pessoa");
  return { ok: true, id: id, mesma: dados.mesma };
}

function gravarPeso(dados) {
  var id = String(dados.id || "");
  var kg = Number(dados.pesoKg);
  if (!/^MLB\d{6,12}$/.test(id)) throw new Error("id de produto inválido: " + id);
  if (!isFinite(kg) || kg <= 0 || kg > 999) throw new Error("peso inválido: " + dados.pesoKg);

  /* preserva o arquivo inteiro (nota + fontes), não só o mapa —
     a fonte "manual" é o que protege o ajuste humano da colheita
     automática do pesos-joompro.js */
  var arq = { pesos: {}, _fontes: {} };
  try { arq = JSON.parse(fs.readFileSync(ARQ_PESOS, "utf8").replace(/^﻿/, "")); }
  catch (e) { /* primeiro uso */ }
  arq.pesos = arq.pesos || {};
  arq._fontes = arq._fontes || {};

  arq.pesos[id] = kg;
  arq._fontes[id] = "manual (painel)";
  if (!arq._nota) {
    arq._nota = "Peso do PACOTE por produto (kg), nas faixas da tabela de frete do ML. " +
      "Colhido por scripts/pesos-joompro.js ou ajustado no seletor do card; " +
      "fonte em _fontes, valor manual nunca é sobrescrito pelo script.";
  }

  fs.mkdirSync(path.dirname(ARQ_PESOS), { recursive: true });
  fs.writeFileSync(ARQ_PESOS, JSON.stringify(arq, null, 2), "utf8");

  console.log("[peso] " + id + " → " + kg + " kg (manual)");
  return arq.pesos;
}

/* A ÚLTIMA REDE: nenhuma requisição derruba o painel.
   Este servidor roda na máquina de quem usa o produto, muitas vezes por horas,
   durante uma busca que leva minutos e não recomeça sozinha. Um erro não
   tratado em UMA rota mata o processo e leva a busca junto — e o usuário só vê
   a aba parar de responder, sem nenhuma pista de por quê.

   Foi o que aconteceu em 13/08/2026 com `GET /%`: um URIError dentro do
   handler, o processo inteiro fora do ar. Aquele caso está tratado na origem
   (servirArquivo), mas tratar caso a caso é uma corrida que se perde uma hora
   dessas. Aqui a promessa é outra e vale para o que ainda não aconteceu:
   requisição que estoura vira 500 e fica no log; o servidor continua de pé.

   Não é `uncaughtException` global, que mascararia erro de qualquer origem: o
   alcance é uma requisição, e o que falhou aparece no terminal com a URL. */
function comRedeDeSeguranca(handler) {
  return function (req, res) {
    try {
      handler(req, res);
    } catch (e) {
      console.error("[erro não tratado] " + req.method + " " + req.url + " — " + (e && e.message));
      try {
        if (!res.headersSent) {
          res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        }
        res.end("Erro interno. O servidor continua no ar.");
      } catch (e2) { /* resposta já fechada: nada a fazer, e nada a derrubar */ }
    }
  };
}

http.createServer(comRedeDeSeguranca(function (req, res) {
  /* QUEM ESTÁ ATENDENDO ESTA PORTA.
     O abrir-painel.js precisa distinguir "o painel já está no ar" de "outro
     programa pegou a 8777". Sem um sinal de identidade a única pergunta
     possível é "alguém respondeu?", e a resposta é sim nos dois casos — foi
     assim que em 26/08/2026 um servidor estático de outro projeto ficou com a
     porta e o atalho desistiu de subir o painel, calado, mandando a pessoa
     para uma página 404 que parecia o painel quebrado.

     Um header custa nada e responde a pergunta certa. */
  res.setHeader("X-IAnalytic", "painel");
  /* QUAL painel, e não só que é um. Um usuário novo em 27/08 rodou o
     `abrir-painel.js` na pasta dele e ouviu "o painel já estava no ar" —
     era OUTRA instalação, de outra pasta, ocupando a porta. O atalho estava
     certo em reconhecer um painel nosso e errado em concluir que era o dele.
     A raiz vai no cabeçalho para quem pergunta poder comparar. */
  try { res.setHeader("X-IAnalytic-Raiz", RAIZ); } catch (e) { /* header inválido: segue */ }

  /* Saída para a assinatura da JoomPulse.
     O link mora AQUI, não no front: quem monta URL Joom é o nucleo/links.js, que
     é Node e não roda no navegador. O painel só aponta para /ir/assinatura, então
     nenhum domínio Joom precisa aparecer no HTML — a trava de CI continua valendo
     para o front inteiro.
     O rodízio avança no CLIQUE, não no carregamento da página: emitir o link a
     cada refresh contaria vez para um parceiro sem ninguém ter ido a lugar
     nenhum, e o rateio deixaria de refletir o que de fato aconteceu. */
  if (req.method === "GET" && req.url.split("?")[0] === "/ir/assinatura") {
    var destino = Links.joompulse("/", "painel");
    console.log("[assinatura] saída para a JoomPulse");
    res.writeHead(302, { "Location": destino, "Cache-Control": "no-store" });
    return res.end();
  }

  /* Estado da parceria, para o painel poder avisar quando os links estão saindo
     sem crédito. O data.js já carrega `semAfiliacao`, mas ele só existe depois da
     primeira busca — e o aviso precisa aparecer antes dela, que é justamente
     quando o cliente ainda vai assinar. */
  if (req.method === "GET" && req.url.split("?")[0] === "/api/parceria") {
    return responderJson(res, 200, {
      semAfiliacao: Links.degradado(),
      rateio: Links.resumoRateio()
    });
  }

  /* andamento do pedido mais recente — o painel consulta de tempos
     em tempos e desenha o que o agente já concluiu */
  if (req.method === "GET" && req.url.split("?")[0] === "/api/progresso") {
    try {
      var ultimo = JSON.parse(fs.readFileSync(path.join(PASTA_PEDIDOS, "ULTIMO.json"), "utf8"));
      var arq = path.join(RAIZ, ultimo.pasta, "progresso.json");
      var prog = fs.existsSync(arq)
        ? JSON.parse(fs.readFileSync(arq, "utf8"))
        : progressoInicial(ultimo.id);
      /* fase da busca (estado.json separado do progresso.json): "rodando" |
         "concluido" | ausente (legado). O painel esconde os cards enquanto
         "rodando" e recarrega sozinho ao "concluido". */
      try {
        var estArq = path.join(RAIZ, ultimo.pasta, "estado.json");
        if (fs.existsSync(estArq)) prog.fase = (JSON.parse(fs.readFileSync(estArq, "utf8")) || {}).fase || null;
      } catch (e2) { /* sem estado: legado */ }

      /* DE QUE BUSCA É ESTA BARRA, E DE QUANDO.
         O andamento sobrevive à busca: terminada, a barra fica em 100% com as
         dez etapas em verde, para sempre. Quem abre o painel depois — outra
         pessoa, outro dia — encontra um relatório pronto de algo que não pediu.

         Duas pessoas bateram nisso no mesmo dia, por caminhos opostos: uma
         herdou um "9%" de busca alheia e achou que era a dela; outra abriu uma
         instalação sem ter clicado em nada e leu "100%" com dez tiques verdes
         seguido de "Nenhum produto foi encontrado" — e entendeu que o programa
         tinha tentado sozinho e falhado. "Esse é o pior primeiro contato
         possível", ela escreveu, e tem razão: os dois sinais juntos dizem
         "terminou com sucesso" e "fracassou" ao mesmo tempo.

         O nome e a hora da busca já estavam no ULTIMO.json; só não chegavam ao
         painel. Com os dois, a barra deixa de ser um estado do programa e vira
         o registro de um evento — que é o que ela sempre foi. */
      prog.consulta = ultimo.palavraChave || null;
      prog.porFoto = !!(ultimo.fotos && ultimo.fotos.length) && !ultimo.palavraChave;
      prog.recebidoEm = ultimo.recebidoEm || null;

      /* O painel manda rodar a esteira quando a busca não começa. Num clone
         recém-feito isso estoura em MODULE_NOT_FOUND antes do primeiro passo
         (coleta.js exige playwright-core no topo) — mandar alguém para um
         comando que quebra é pior que não mandar nada. Quem sabe se as
         dependências existem é o servidor, não o navegador. */
      prog.precisaInstalar = !fs.existsSync(path.join(RAIZ, "node_modules"));

      /* QUAL comando a tela deve mandar rodar. Até 20/08/2026 ela mandava
         `node scripts/esteira.js` em qualquer caso — e a esteira NÃO busca:
         ela roda sobre a fila que já está em dados/fila/. Para um pedido novo
         feito na tela, seguir o aviso ao pé da letra reprocessa a fila da
         busca ANTERIOR e publica os produtos dela sob a palavra nova, sem
         erro nenhum aparecer. É o acidente de 11/08 ("berloque de avião"
         publicando semi joias) ensinado pelo próprio painel.

         Quem sabe se o pedido é por palavra ou por foto é o pedido.json, e o
         navegador não o lê — por isso a resposta sai daqui. Palavra ganha da
         foto: um pedido com as duas coisas tem termo, e o buscar.js parte do
         termo (as fotos entram como referência na busca da JoomPro). */
      try {
        var pedArq = path.join(RAIZ, ultimo.pasta, "pedido.json");
        var ped = fs.existsSync(pedArq)
          ? JSON.parse(fs.readFileSync(pedArq, "utf8")) : null;
        prog.modo = Pedido.modoDe(ped);
      } catch (e3) { prog.modo = "palavra"; }

      return responderJson(res, 200, prog);
    } catch (e) {
      return responderJson(res, 200, { vazio: true });
    }
  }

  /* histórico da base do cliente — o que já foi buscado e pesquisado.
     Só leitura: a base é append-only e quem escreve nela é a esteira
     (montar-data.js) e o salvar-pesquisa.js, nunca o painel.

     Limites de propósito: a base cresce para sempre e o painel só precisa do
     começo dela. Sem corte, três meses de uso viram um JSON de megabytes que
     trava a aba justo em quem mais usou o produto. */
  if (req.method === "GET" && req.url.split("?")[0] === "/api/historico") {
    try {
      var banco = require("./nucleo/banco.js");

      /* O TETO PRECISA SER DITO. As três listas são cortadas de propósito —
         sem corte, três meses de uso viram um JSON de megabytes que trava a aba
         justo em quem mais usou o produto. Mas cortar calado é outra coisa: o
         cabeçalho do Histórico dizia "40 produtos" e a tabela trazia 30, sem
         paginação e sem uma palavra. Quem contou em 27/08/2026 percebeu que os
         10 que faltavam eram exatamente os de MENOR margem — ou seja, o corte
         é defensável e a omissão não.

         Os totais vão junto para a tela poder dizer "os 30 de melhor margem,
         de 40". Contar é barato; carregar tudo é que não era. */
      var TETO = { buscas: 40, palavras: 60, melhores: 30 };
      var totais = {
        buscas: banco.listarBuscas().length,
        palavras: banco.listarPalavras().length,
        melhores: banco.melhoresProdutos().length
      };
      return responderJson(res, 200, {
        resumo: banco.resumo(),
        buscas: banco.listarBuscas({ limite: TETO.buscas }),
        palavras: banco.listarPalavras({ limite: TETO.palavras }),
        melhores: banco.melhoresProdutos(TETO.melhores),
        _teto: TETO,
        _total: totais
      });
    } catch (e) {
      console.error("[erro historico]", e.message);
      /* base ainda não existe é o estado NORMAL de quem acabou de instalar —
         devolver 500 aqui faria o painel gritar por algo que não é erro. */
      return responderJson(res, 200, {
        vazio: true, motivo: e.message,
        resumo: null, buscas: [], palavras: [], melhores: []
      });
    }
  }

  /* status das conexões — Mercado Livre, JoomPulse e JoomPro.
     A pergunta "por que o painel está sem demanda?" quase sempre é uma conexão
     caída, e até agora a resposta só existia no log de um script. Aqui ela fica
     na tela, com o botão que resolve cada caso — ou, quando não dá para ser
     botão, com o comando e o motivo de não dar.

     Só olha ARQUIVO e VALIDADE: nenhuma chamada de rede. Um /api/status que
     bate em três serviços demoraria segundos e cairia junto com eles — logo
     quando é mais preciso saber o que está de pé. */
  if (req.method === "GET" && req.url.split("?")[0] === "/api/conexoes") {
    var os = require("os");
    var agora = Date.now();

    /* ── REGRA 8: O QUE VIRA BOTÃO SAI DAQUI COMO `tarefa`, NÃO COMO TEXTO ──
       Cada cartão responde duas coisas diferentes:

         `tarefa`   um id da lista fechada de nucleo/tarefas.js. A tela
                    desenha um BOTÃO, e o clique vira POST /api/tarefa {id}.
         `comando`  o que a pessoa tem de rodar no terminal, porque aquilo
                    NÃO tem como ser um botão.

       Os dois nunca vêm juntos no mesmo cartão, e isso é a trava: enquanto
       existir uma tarefa capaz de resolver o problema, o servidor não oferece
       o texto ao lado — senão a próxima mão que passar aqui "conserta" a
       inconsistência devolvendo a caixa de copiar, que é o defeito que a
       regra 8 existe para matar. Quem cobra é o testar-comando-da-tela.js.

       Sobra `comando` só para o Mercado Livre, e ele não é dívida: o
       conectar-ml.js termina com alguém colando as chaves do app no terminal
       (readline), e pelo vigia ficaria "rodando" para sempre. A tela diz isso
       com todas as letras em vez de deixar parecer um botão que faltou —
       `porqueNaoBotao` é essa frase, e ela sai daqui porque o motivo muda com
       o caso, e a tela não tem como saber qual é. */

    var PORQUE_ML = "Este é o passo que termina no terminal: ele pede que você " +
      "cole ali as chaves da sua conta. Por isso não vira botão.";
    var PORQUE_INSTALAR = "Esta cópia do painel ainda não tem a pasta node_modules — " +
      "sem ela o botão chamaria um script que para no primeiro require. Uma vez só, " +
      "no terminal, e depois o botão aparece aqui.";

    /* NUM CLONE SEM `npm install` NÃO HÁ O QUE CLICAR, e a regra 8 já abria
       essa exceção em voz alta: um botão que quebra gasta mais confiança que
       um comando que funciona. O aviso da busca conferia isso desde 20/08
       (`precisaInstalar`); as conexões, não — e elas são JUSTAMENTE a primeira
       tela de quem acabou de clonar. Em 27/08 o clique em "Entrar na JoomPro"
       numa cópia sem dependências devolveu um MODULE_NOT_FOUND com pilha do
       Node dentro do cartão. */
    var faltaInstalar = !fs.existsSync(path.join(RAIZ, "node_modules"));

    function ajustarOferta(c) {
      if (!c) return c;
      if (c.tarefa && faltaInstalar) {
        c.tarefa = null;
        c.comando = "npm install";
        c.porqueNaoBotao = PORQUE_INSTALAR;
      }
      return c;
    }

    function idade(arquivo) {
      try { return agora - fs.statSync(arquivo).mtimeMs; } catch (e) { return null; }
    }

    /* Mercado Livre: conta do cliente (dados/ml-conta.json) ou o token da
       integração MCP da máquina (~/.ml-mcp-tokens.json). O expires_at diz se
       ainda vale — token vencido é diferente de token ausente. */
    var ml = {
      ligado: false, via: null, detalhe: "nenhuma conta conectada",
      comando: "node scripts/conectar-ml.js --simples", tarefa: null
    };
    try {
      var conta = JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "ml-conta.json"), "utf8"));
      ml = {
        ligado: true, via: "conta conectada no painel",
        detalhe: conta.nickname ? "conta " + conta.nickname : "conta conectada",
        comando: null, tarefa: null
      };
    } catch (e) {
      try {
        var tk = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".ml-mcp-tokens.json"), "utf8"));
        var venceEm = tk.expires_at ? new Date(tk.expires_at).getTime() - agora : null;
        ml = {
          ligado: true, via: "token da máquina (~/.ml-mcp-tokens.json)",
          detalhe: venceEm == null ? "sem validade declarada"
            : venceEm > 0 ? "renova em " + Math.round(venceEm / 60000) + " min"
            : "token vencido — renova sozinho na próxima chamada",
          comando: null, tarefa: null
        };
      } catch (e2) { /* fica no padrão: desligado */ }
    }

    /* JoomPulse: o MCP guarda o token no cofre do Claude Code. O script
       mercado-joompulse.js mantém um cache próprio ao lado. */
    var pulseStatus = { ligado: false, via: null, detalhe: "não autorizado nesta máquina", comando: "abra o Claude Code e use o MCP joompulse uma vez", tarefa: null };
    try {
      var cred = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".claude", ".credentials.json"), "utf8"));
      var chave = Object.keys(cred.mcpOAuth || {}).filter(function (k) { return k.indexOf("joompulse") === 0; })[0];
      if (chave) {
        var e = cred.mcpOAuth[chave] || {};
        var resta = e.expiresAt ? e.expiresAt - agora : null;

        /* O COFRE NÃO É A HISTÓRIA INTEIRA.
           Quem consulta a Joom Pulse na esteira é o scripts/mercado-joompulse.js,
           e ele tem cache próprio (~/.joompulse-script-token.json) e renova
           sozinho pelo refresh token. Um cofre vencido, portanto, não quer dizer
           que a busca vai falhar — quer dizer que a próxima chamada vai renovar.

           Em 26/08/2026 este cartão disse as duas mentiras possíveis no mesmo
           dia: de manhã afirmou "ligado" com o token morto (não havia
           `expiresAt`, e o código tratava isso como válido), e à noite afirmou
           "token expirado" com o script renovando sozinho e a esteira rodando.
           Um cartão que erra nos dois sentidos não é consultado por ninguém. */
        var cacheScript = null;
        try {
          cacheScript = JSON.parse(fs.readFileSync(
            path.join(os.homedir(), ".joompulse-script-token.json"), "utf8"));
        } catch (e4) { /* sem cache: só o cofre responde */ }
        var restaCache = (cacheScript && cacheScript.expiresAt) ? cacheScript.expiresAt - agora : null;

        /* o maior dos dois é o que de fato vale nesta máquina */
        var melhor = Math.max(resta == null ? -Infinity : resta,
                              restaCache == null ? -Infinity : restaCache);
        var temFresco = melhor > 0;
        /* sem token fresco ainda dá para renovar, desde que exista algum
           refresh guardado — e é isso que o script tenta antes de desistir */
        var podeRenovar = !!(e.refreshToken || (cacheScript && cacheScript.refreshToken));

        pulseStatus = {
          ligado: temFresco || podeRenovar,
          via: "MCP autorizado no Claude Code",
          detalhe: temFresco
            ? "vale por mais " + Math.round(melhor / 60000) + " min"
            : podeRenovar
              /* NÃO PROMETA A RENOVAÇÃO. Medido em 27/08: o cofre do Claude
                 Code não guarda `refreshToken`, e o refresh que o script tem
                 morre na primeira rotação. Um usuário novo leu "renova
                 sozinha", rodou a busca, e foi justamente a Joom Pulse que a
                 matou — com o cartão verde na tela. Dizer que vai TENTAR é o
                 que se pode afirmar, e o conserto que sempre funciona é o
                 login da sessão. */
              ? "token vencido — a busca tenta renovar, e pode não conseguir"
              : "token expirado e sem como renovar",
          comando: (temFresco || podeRenovar) ? null
            : "use o MCP joompulse uma vez para renovar",
          tarefa: null
        };
      }
    } catch (e3) { /* sem cofre legível */ }

    /* A JOOMPULSE RESPONDE POR DUAS COISAS, E O MCP SÓ FAZ UMA.
       Demanda, preço e avaliações vêm do MCP (acima). A busca por FOTO usa o
       índice visual em /dashboard/backend/search/byImage, que o MCP não expõe —
       ele só tem query_cubejs e read_resource. Quem responde ali é a sessão
       logada do navegador, em scripts/sessao-pulse.json.

       Até 26/08/2026 este cartão dizia "ligado" olhando só o token do MCP. O
       Lucas mandou uma busca por foto com as três conexões verdes na tela e ela
       morreu no primeiro passo por falta da sessão — a tela conferia um lado e
       afirmava sobre o outro. Agora o cartão diz de qual das duas está falando. */
    /* A SESSÃO É A FONTE PRINCIPAL DESDE O PR #73, e este cartão levou um dia
       para saber disso. Enquanto ele decidia `ligado` só pelo token do MCP,
       uma máquina no estado que o #73 tornou o normal — sessão boa, nenhum
       token do Claude Code, "uma credencial a menos para manter" — via a Joom
       Pulse VERMELHA, com a instrução "abra o Claude Code e use o MCP uma
       vez": exatamente o que aquele PR existiu para abolir, e a frase que
       parou a busca três vezes numa noite. E a busca funcionaria.

       Quem pergunta se há sessão é o `PulseCubo.temSessao()`, e não um
       `existsSync` aqui: ele exige que o arquivo tenha cookies. Um
       sessao-pulse.json truncado pela metade existe, e não serve para nada —
       duas definições de "tem sessão" no mesmo repositório dariam cartão
       verde para um arquivo que a busca recusa. */
    var PulseCubo = require("./nucleo/pulse-cubo.js");
    var temSessaoPulse = PulseCubo.temSessao();

    if (temSessaoPulse) {
      /* A sessão responde pelas DUAS coisas: o cubo (demanda, preço) e o
         índice visual (busca por foto). Com ela de pé, o MCP é reserva e não
         precisa aparecer como problema. */
      /* ATÉ QUANDO ELA VALE — e não só que ela existe.
         `temSessao()` responde "o arquivo está lá e tem cookie", e o cartão
         tratava isso como "de pé". Auditoria de 27/08: 3 de 45 cookies desta
         máquina já vencidos, cartão verde nas duas linhas e nenhum comando a
         oferecer — a mesma trava verde que confere o lado errado que este
         projeto já pagou duas vezes.

         Note o que NÃO se afirma aqui: que a sessão vale. Quem pergunta ao
         servidor é o `--testar`. Afirma-se o que o arquivo permite: quando o
         primeiro cookie vence. É o mesmo critério do cartão da JoomPro logo
         abaixo, que informa a idade em vez de garantir validade. */
      var val = PulseCubo.validade();
      var venceEm = val && val.proximoVenceEm ? val.proximoVenceEm - agora : null;
      var jaVenceu = !!(val && val.vencidos > 0 && !val.proximoVenceEm);

      pulseStatus = {
        ligado: !jaVenceu,
        via: "sessão do navegador (scripts/sessao-pulse.json)",
        detalhe: jaVenceu
          ? "a sessão do navegador venceu"
          : venceEm != null && venceEm < 24 * 3600000
            ? "sessão do navegador · o primeiro cookie vence em " +
              Math.max(1, Math.round(venceEm / 3600000)) + " h"
            : pulseStatus.ligado
              ? "sessão do navegador · o MCP também está autorizado"
              : "sessão do navegador — é ela que a busca usa",
        /* TAREFA OU COMANDO, NUNCA OS DOIS — regra do PR #79, e a trava dele
           pegou este código antes de eu perceber. Havendo tarefa capaz de
           resolver, oferecer o texto ao lado é convidar a pessoa a abrir
           terminal para algo que é um clique. */
        comando: null,
        tarefa: jaVenceu ? "conectar-joompulse" : null
      };
      pulseStatus.foto = jaVenceu
        ? {
            ligado: false,
            detalhe: "busca por FOTO indisponível — a sessão do navegador venceu",
            comando: null,
            tarefa: "conectar-joompulse"
          }
        : { ligado: true, detalhe: "busca por foto: a mesma sessão responde" };
    } else {
      /* Sem sessão, o MCP ainda serve para o cubo — mas não para a busca por
         foto, que o MCP não faz. O cartão continua marcando o que está de pé,
         e o aviso do lado que falta traz o BOTÃO que resolve: o login da Joom
         Pulse é o irmão do da JoomPro — abre a janela, espera, fecha sozinho.

         O texto do MCP ("abra o Claude Code e use o MCP…") continua sendo
         texto, e continua certo: aquilo não é um comando, é uma coisa a fazer
         em outro programa. Só que ele nem chega à tela — desde o PR #73 quem
         resolve os dois lados de uma vez é este login, e é ele que sobrescreve
         o recado do MCP logo abaixo. */
      pulseStatus.foto = {
        ligado: false,
        detalhe: "busca por FOTO indisponível — falta a sessão logada do navegador",
        comando: null, tarefa: "conectar-joompulse"
      };
      if (!pulseStatus.ligado) {
        /* Nem sessão nem MCP: o conserto que resolve as duas coisas de uma vez
           é o login, não a reautenticação do MCP. */
        pulseStatus.comando = null;
        pulseStatus.tarefa = "conectar-joompulse";
        pulseStatus.detalhe = "sem sessão do navegador e sem token do MCP";
      }
    }

    /* JoomPro: sessão extraída do navegador. Não há como saber se ela ainda
       está válida sem chamar a JoomPro, então o que se informa é a IDADE —
       sessão de duas semanas atrás quase certamente caiu. */
    /* A tarefa aponta para o conectar-joompro.js, não mais para o
       extrair-sessao.js: aquele só sabe ler o perfil do MCP do Playwright, que
       em máquina sem aquele MCP nunca existiu — mandava a pessoa para um
       comando que não tinha como funcionar ali.

       São DUAS tarefas porque são dois consertos diferentes, e a diferença é
       visível para quem clica: sem sessão nenhuma o login abre uma janela e
       espera a pessoa entrar; com sessão velha basta reler os cookies do
       perfil, sem janela e sem digitar nada. */
    var pro = {
      ligado: false, via: null, detalhe: "sessão não extraída",
      comando: null, tarefa: "conectar-joompro"
    };
    var idadeSessao = idade(path.join(RAIZ, "scripts", "sessao.json"));
    if (idadeSessao != null) {
      var dias = idadeSessao / 86400000;
      pro = {
        ligado: true, via: "scripts/sessao.json",
        detalhe: "extraída há " + (dias < 1
            ? Math.round(idadeSessao / 3600000) + " h"
            : diasEmTexto(Math.round(dias))) +
          (dias > 7 ? " — provavelmente caiu" : ""),
        comando: null,
        tarefa: dias > 7 ? "renovar-joompro" : null
      };
    }

    /* Quando cada coisa foi medida pela última vez. Responde "esse número é de
       hoje?" sem abrir pasta nenhuma. */
    function quando(rel) {
      var ms = idade(path.join(RAIZ, rel));
      if (ms == null) return null;
      return ms < 3600000 ? Math.round(ms / 60000) + " min atrás"
        : ms < 86400000 ? Math.round(ms / 3600000) + " h atrás"
        : diasEmTexto(Math.round(ms / 86400000)) + " atrás";
    }

    /* O motivo do ML é fixo; o de "falta instalar" sobrescreve tudo, porque
       enquanto faltar dependência nenhum botão funciona. */
    if (ml.comando) ml.porqueNaoBotao = PORQUE_ML;
    [ml, pulseStatus, pulseStatus.foto, pro].forEach(ajustarOferta);

    return responderJson(res, 200, {
      mercadoLivre: ml,
      joomPulse: pulseStatus,
      joomPro: pro,
      medicoes: {
        visitas: quando("dados/fila/visitas.json"),
        avaliacoes: quando("dados/fila/avaliacoes.json"),
        comissoes: quando("dados/fila/comissoes.json"),
        painel: quando("data.js")
      }
    });
  }

  /* regras da busca — o que vira card e o que fica de fora.
     Separadas da memória de custos de propósito: custo é quanto sai de cada
     venda, regra é o que você aceita. Misturar as duas numa tela só fazia
     parecer que baixar o corte de margem mudava a conta, e não muda — muda
     quem passa por ela. */
  if (req.url.split("?")[0] === "/api/regras") {
    if (req.method === "GET") return responderJson(res, 200, lerRegras());
    if (req.method === "POST") {
      var corpoRegras = [];
      req.on("data", function (p) { corpoRegras.push(p); });
      req.on("end", function () {
        try {
          responderJson(res, 200, gravarRegras(JSON.parse(Buffer.concat(corpoRegras).toString("utf8"))));
        } catch (e) {
          console.error("[erro regras]", e.message);
          responderJson(res, 400, { erro: e.message });
        }
      });
      return;
    }
  }

  /* memória de custos: GET devolve, POST grava e devolve o que valeu */
  if (req.url.split("?")[0] === "/api/custos") {
    if (req.method === "GET") {
      return responderJson(res, 200, lerCustos());
    }
    if (req.method === "POST") {
      var corpoCustos = [];
      req.on("data", function (p) { corpoCustos.push(p); });
      req.on("end", function () {
        try {
          var dados = JSON.parse(Buffer.concat(corpoCustos).toString("utf8"));
          responderJson(res, 200, gravarCustos(dados));
        } catch (e) {
          console.error("[erro custos]", e.message);
          responderJson(res, 400, { erro: e.message });
        }
      });
      return;
    }
  }

  /* peso por produto: GET devolve o mapa, POST {id, pesoKg} grava */
  /* O veredito de uma pessoa sobre a identidade do fornecedor. Ver
     `gravarIdentidade` para o porquê de existir. */
  if (req.url.split("?")[0] === "/api/identidade" && req.method === "POST") {
    var corpoId = [];
    req.on("data", function (p) { corpoId.push(p); });
    req.on("end", function () {
      try {
        responderJson(res, 200, gravarIdentidade(JSON.parse(Buffer.concat(corpoId).toString("utf8"))));
      } catch (e) {
        console.error("[erro identidade]", e.message);
        responderJson(res, 400, { erro: e.message });
      }
    });
    return;
  }

  if (req.url.split("?")[0] === "/api/pesos") {
    if (req.method === "GET") {
      return responderJson(res, 200, lerPesos());
    }
    if (req.method === "POST") {
      var corpoPesos = [];
      req.on("data", function (p) { corpoPesos.push(p); });
      req.on("end", function () {
        try {
          var dados = JSON.parse(Buffer.concat(corpoPesos).toString("utf8"));
          responderJson(res, 200, gravarPeso(dados));
        } catch (e) {
          console.error("[erro pesos]", e.message);
          responderJson(res, 400, { erro: e.message });
        }
      });
      return;
    }
  }

  /* ── AS TAREFAS QUE O PAINEL PODE PEDIR ──
     Regra 8 do framework: na tela, tarefa é botão, não um comando para copiar.
     Mas este servidor NÃO executa nada, e essa fronteira não cai — um servidor
     HTTP que roda comandos é um servidor HTTP que roda comandos, mesmo escutando
     só em 127.0.0.1.

     Então ele só GRAVA o pedido, e quem executa é o scripts/vigia.js, um
     processo à parte. O que chega pela rede é um `id` da lista fechada de
     nucleo/tarefas.js — nunca um comando, nunca um argumento. */
  if (req.url.split("?")[0] === "/api/tarefa") {
    var Tarefas = require("./nucleo/tarefas.js");

    if (req.method === "GET") {
      return responderJson(res, 200, {
        catalogo: Tarefas.catalogo(),
        pedido: Tarefas.pedidoAtual(),
        estado: Tarefas.estadoAtual(),
        /* HÁ QUEM EXECUTE? A tela precisa saber ANTES do clique.
           Sem isto, o único jeito de descobrir que ninguém ia pegar o pedido
           era esperar 40 segundos girando — e o pior caso, um vigia vivo com
           o laço travado, nem esses 40 segundos revelavam. */
        vigia: Tarefas.saudeDoVigia()
      });
    }

    if (req.method === "POST") {
      var corpo = "";
      var grande = false;
      req.on("data", function (p) {
        corpo += p;
        /* um id não passa de algumas dezenas de bytes; o resto é ataque ou bug */
        if (corpo.length > 2048) { grande = true; req.destroy(); }
      });
      req.on("end", function () {
        if (grande) return;
        try {
          var pedido = JSON.parse(corpo || "{}");
          if (!Tarefas.existe(pedido.id)) {
            return responderJson(res, 400, { erro: "tarefa desconhecida" });
          }
          var estado = Tarefas.estadoAtual();
          if (estado && estado.situacao === "rodando") {
            return responderJson(res, 409, {
              erro: "já tem uma tarefa rodando: " + (estado.titulo || estado.id),
              estado: estado
            });
          }
          /* Uma busca por vez — a MESMA trava que a linha de comando respeita,
             perguntada aqui só para o clique responder na hora em vez de a
             pessoa esperar o vigia recusar. Ele confere de novo antes de
             disparar; esta checagem é conforto, aquela é a garantia. */
          if (Tarefas.usaAEsteira(pedido.id) && require("./nucleo/trava.js").ocupada()) {
            return responderJson(res, 409, {
              erro: require("./nucleo/trava.js").mensagem().split("\n")[0]
            });
          }
          return responderJson(res, 200, { ok: true, pedido: Tarefas.pedir(pedido.id) });
        } catch (e) {
          return responderJson(res, 400, { erro: e.message });
        }
      });
      return;
    }
  }

  if (req.method === "POST" && req.url === "/api/limpar") {
    try {
      return responderJson(res, 200, { ok: true, resultado: limparBusca() });
    } catch (e) {
      console.error("[erro limpar]", e.message);
      return responderJson(res, 500, { erro: e.message });
    }
  }

  /* A CONFERÊNCIA DE UM PRODUTO, direto de resultados/ + fichas.json.
     Não passa pelo data.js de propósito. A conferência dos ~35 candidatos custa
     minutos de modelo e fica gravada, mas até 10/08/2026 só era visível se a
     esteira remontasse o painel inteiro — trabalho feito e invisível, e sem
     jeito de voltar a olhar depois. Esta rota lê a fonte: a ficha (o que o
     produto exige) e cada candidato com o veredito por exigência. */
  if (req.method === "GET" && req.url.split("?")[0] === "/api/conferencia") {
    try {
      var idConf = new URL(req.url, "http://x").searchParams.get("id");

      /* SEM id: a lista do que já foi conferido.
         Sem isto a conferência só se alcançava pelo histórico, e o histórico só
         tem os produtos PUBLICADOS — um produto cortado por pouca visita ou por
         margem some da tela levando junto a conferência dele, que é justamente
         onde se vê por que ele não deu certo. */
      if (!idConf) {
        var dirRes = path.join(RAIZ, "dados", "resultados");
        var feitas = [];
        try {
          fs.readdirSync(dirRes).filter(function (n) { return /\.json$/.test(n); })
            .forEach(function (n) {
              try {
                var r = JSON.parse(fs.readFileSync(path.join(dirRes, n), "utf8").replace(/^﻿/, ""));
                if (!r.conferenciaFicha) return;
                /* QUANTOS FORAM DE FATO JULGADOS, e não só quantos existem.
                   O botão dizia "0 dos 77 candidatos serviram" — a mesma
                   afirmação que o painel de detalhe fazia e que já foi
                   corrigida lá: dos 77, só 20 tinham veredito, e as 57 linhas
                   em branco entravam na conta como reprovadas.

                   Corrigir o detalhe e deixar o botão mentindo seria pior do
                   que não corrigir nenhum dos dois: a pessoa clica por causa
                   do número do botão. */
                /* No arquivo de resultados o veredito mora em `conferencia`;
                   `veredito` é o nome que ele ganha ao sair para o painel,
                   umas linhas abaixo. Contei pelo nome de saída na primeira
                   tentativa e o índice devolveu "0 conferidos" para um produto
                   que tinha 20 — trocando uma afirmação errada por outra, que
                   é exatamente o defeito que eu estava consertando. */
                var julgados = (r.candidatos || []).filter(function (c) {
                  var v = c.conferencia;
                  return !!v && ((v.falhou || []).length || (v.duvida || []).length ||
                    (v.cumpre || []).length);
                }).length;
                feitas.push({
                  id: n.replace(/\.json$/, ""),
                  quando: r.conferenciaFicha.quando,
                  exigencias: r.conferenciaFicha.exigencias || [],
                  aprovados: r.conferenciaFicha.aprovados || 0,
                  julgados: julgados,
                  candidatos: (r.candidatos || []).length
                });
              } catch (e) { /* resultado ilegível: não entra na lista */ }
            });
        } catch (e) { /* sem pasta resultados */ }
        feitas.sort(function (a, b) { return String(b.quando).localeCompare(String(a.quando)); });
        return responderJson(res, 200, { conferencias: feitas });
      }

      if (!/^MLB[-0-9]+$/i.test(idConf)) {
        return responderJson(res, 400, { erro: "id inválido" });
      }
      /* O SNAPSHOT DO BANCO VEM PRIMEIRO.
         `dados/resultados/` é arquivo de TRABALHO: a próxima busca do mesmo
         produto o sobrescreve, e a conferência de hoje some junto. O banco é o
         registro do dia e não muda. Só caímos no arquivo de trabalho quando o
         produto ainda não foi arquivado — a busca que acabou de rodar, ou uma
         que não chegou a publicar. */
      var snap = null;
      try { snap = require("./nucleo/banco.js").snapshotDoProduto(idConf); } catch (e) {}

      var pRes = path.join(RAIZ, "dados", "resultados", idConf + ".json");
      var temArquivo = fs.existsSync(pRes);
      if (!snap && !temArquivo) {
        return responderJson(res, 404, { erro: "sem conferência nem busca arquivada para " + idConf });
      }

      /* Do snapshot, monta o mesmo formato do arquivo de trabalho, para o resto
         da rota não precisar saber de onde veio o dado. */
      var resConf = null;
      /* o snapshot guarda `fornecedores` (todos); as observações antigas
         guardavam `fornecedoresLista` na própria linha */
      var fornSnap = (snap && (snap.fornecedores || snap.fornecedoresLista)) || [];
      if (snap && (fornSnap.length || (snap.recusados || []).length)) {
        var doBanco = fornSnap.map(function (f, i) {
          return { indice: i, img: f.imagem, url: f.url,
            valorBanco: f.custoEfetivo != null ? f.custoEfetivo : f.valor,
            visaoMatch: f.visaoMatch, conferencia: f.conferencia, cortado: false };
        }).concat((snap.recusados || []).map(function (d, i) {
          /* índice deslocado para não colidir com o dos aprovados: aqui ele é
             só identidade de linha, não posição em resultados/ */
          return { indice: 1000 + i, img: d.imagem, url: d.url,
            valorBanco: d.valor, visaoMatch: false, conferencia: d.conferencia, cortado: false };
        }));
        resConf = {
          candidatos: doBanco,
          conferenciaFicha: {
            quando: snap.quando,
            modelo: null,
            exigencias: snap.exigencias || [],
            aprovados: doBanco.filter(function (c) { return c.visaoMatch === true; }).length,
            reprovados: doBanco.filter(function (c) { return c.visaoMatch === false; }).length
          },
          _fonte: "snapshot do histórico (" + String(snap.quando).slice(0, 10) + ")"
        };
      }
      if (!resConf) {
        if (!temArquivo) return responderJson(res, 404, { erro: "sem conferência para " + idConf });
        resConf = JSON.parse(fs.readFileSync(pRes, "utf8").replace(/^﻿/, ""));
        resConf._fonte = "busca em andamento (dados/resultados)";
      }
      var fichas = {};
      try {
        fichas = JSON.parse(fs.readFileSync(
          path.join(RAIZ, "dados", "fila", "fichas.json"), "utf8").replace(/^﻿/, ""));
      } catch (e) { /* sem fichas: devolve os candidatos sem exigências */ }

      /* a foto do anúncio, para o par lado a lado */
      var fotoAlvo = null;
      try {
        var jobsConf = JSON.parse(fs.readFileSync(
          path.join(RAIZ, "dados", "fila", "jobs.json"), "utf8").replace(/^﻿/, ""));
        (Array.isArray(jobsConf) ? jobsConf : jobsConf.jobs || []).forEach(function (j) {
          if (j.id === idConf) fotoAlvo = (j.fotos || [])[0] || null;
        });
      } catch (e) { /* sem jobs.json */ }

      /* O LADO DA VENDA — sem ele a tabela não passa de uma lista de preços.
         A pergunta é "tem margem?", e margem precisa de venda. */
      var prodConf = null;
      try {
        var meliConf = JSON.parse(fs.readFileSync(
          path.join(RAIZ, "dados", "fila", "meli.json"), "utf8").replace(/^﻿/, ""));
        (meliConf.produtos || []).forEach(function (p) { if (p.id === idConf) prodConf = p; });
      } catch (e) { /* sem meli.json */ }

      /* CUSTO MEDIDO por candidato, quando o calcular.js já rodou. É o preço
         por VARIANTE, e é o único que vale a conta. */
      var medidoPorIndice = {};
      try {
        var calcConf = JSON.parse(fs.readFileSync(
          path.join(RAIZ, "dados", "calculado", idConf + ".json"), "utf8").replace(/^﻿/, ""));
        (calcConf.candidatos || []).forEach(function (c, i) {
          var v = c.precoMediano != null ? c.precoMediano : c.precoVarianteBarata;
          if (v != null) medidoPorIndice[c.indice != null ? c.indice : i] = v;
        });
      } catch (e) { /* sem calculado: fica só a vitrine */ }

      /* A conta, com a MESMA fonte do painel: nucleo/calculo-ml.js, o peso
         deste produto e a comissão real do anúncio quando medida. */
      var CalcConf = require("./nucleo/calculo-ml.js");
      var custosConf = {}, pesosConf = {}, comisConf = {};
      try { custosConf = JSON.parse(fs.readFileSync(path.join(RAIZ, "config", "custos.json"), "utf8").replace(/^﻿/, "")); } catch (e) {}
      try { pesosConf = (JSON.parse(fs.readFileSync(path.join(RAIZ, "config", "pesos.json"), "utf8").replace(/^﻿/, "")) || {}).pesos || {}; } catch (e) {}
      try { comisConf = (JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "fila", "comissoes.json"), "utf8").replace(/^﻿/, "")) || {}).itens || {}; } catch (e) {}

      var vendaConf = prodConf ? (prodConf.menorPreco || prodConf.precoAlvo || null) : null;
      function margemConf(custo) {
        if (custo == null || !vendaConf) return null;
        var cfg = Object.assign({}, custosConf, {
          pesoPadraoKg: pesosConf[idConf] || CalcConf.taxas(custosConf).pesoKg
        });
        if (comisConf[idConf] && typeof comisConf[idConf].pct === "number") {
          cfg.comissaoMlPct = comisConf[idConf].pct;
        }
        try { return CalcConf.avaliar(vendaConf, custo, cfg).margemContribuicaoPct; }
        catch (e) { return null; }
      }

      return responderJson(res, 200, {
        id: idConf,
        ficha: fichas[idConf] || null,
        fotoAlvo: fotoAlvo,
        conferencia: resConf.conferenciaFicha || null,
        nota: resConf._nota || null,
        /* o produto que se vende: é contra isto que os 35 são medidos */
        produto: prodConf ? {
          nome: prodConf.nome || null,
          palavra: prodConf.palavra || null,
          categoria: prodConf.categoria || null,
          venda: vendaConf
        } : null,
        candidatos: (resConf.candidatos || []).map(function (c, i) {
          var idx = c.indice != null ? c.indice : i;
          var medido = medidoPorIndice[idx];
          /* MEDIDO ganha da VITRINE sempre que existe. A vitrine é o "De R$ X"
             da listagem — o piso da faixa de variantes —, então a margem sobre
             ela é o TETO da margem, nunca a margem. `custoOrigem` viaja junto
             para a tela poder dizer isso em vez de mostrar um número redondo
             que parece apurado. */
          /* ordem de confiança: o que o histórico arquivou (já é o custo
             efetivo do dia) → o medido agora pelo calcular.js → a vitrine, que
             é só o piso. */
          var custo = c.valorBanco != null ? c.valorBanco
            : (medido != null ? medido : (c.precoVitrine != null ? c.precoVitrine : null));
          return {
            indice: idx,
            imagem: c.img || null,
            /* link JÁ montado pelo núcleo, com a marca de parceria. O painel
               nunca constrói host de Joom — é o que a trava de CI garante. */
            url: c.url ? require("./nucleo/links.js").joompro(c.url, idConf) : null,
            precoVitrine: c.precoVitrine != null ? c.precoVitrine : null,
            custo: custo,
            custoOrigem: c.valorBanco != null ? "arquivado"
              : (medido != null ? "medido" : (c.precoVitrine != null ? "vitrine" : null)),
            margemPct: margemConf(custo),
            cortado: !!c.cortado,
            aprovado: c.visaoMatch === true,
            veredito: c.conferencia || null
          };
        })
      });
    } catch (e) {
      console.error("[erro conferencia]", e.message);
      return responderJson(res, 500, { erro: e.message });
    }
  }

  /* Os produtos de UMA busca — o "abrir" do histórico.
     A base sempre soube quais eram; faltava um caminho para perguntar. */
  if (req.method === "GET" && req.url.split("?")[0] === "/api/base/busca") {
    try {
      var qBusca = new URL(req.url, "http://x").searchParams.get("quando");
      if (!qBusca) return responderJson(res, 400, { erro: "falta ?quando=" });

      var Banco = require("./nucleo/banco.js");
      var lista = Banco.produtosDaBusca(qBusca);

      /* produtos.jsonl guarda só o DESTAQUE e a CONTAGEM de fornecedores — a
         lista inteira saiu de lá em 10/08 para o arquivo de listagem não
         crescer sem fim. Ela não se perdeu: mora no snapshot por produto, que
         é justamente o que a tela de rever uma busca precisa para mostrar os
         mesmos N fornecedores (e a tabela de exigências) que o card do dia
         mostra. Sem isto, rever uma busca antiga exibia UM fornecedor por
         produto, e a comparação — que é o ponto do painel — sumia. */
      lista = lista.map(function (p) {
        try {
          var snap = Banco.snapshotDoProduto(p.id, p.quando);
          if (snap && (snap.fornecedores || []).length) {
            p.fornecedoresLista = snap.fornecedores;
            p.recusados = snap.recusados || [];
            if (!p.exigencias || !p.exigencias.length) p.exigencias = snap.exigencias || [];
          }
          /* a demanda por extenso (estrelas e série por mês) mora no snapshot;
             a linha da tabela só carrega total e média. Vem em condição
             própria porque um produto pode ter demanda medida sem ter
             fornecedor nenhum — e é justamente aí que a série explica por que
             ninguém quis importar. */
          if (snap && snap.demanda) p.demanda = snap.demanda;
        } catch (e) { /* sem snapshot: segue com o destaque, que sempre existe */ }
        return p;
      });

      return responderJson(res, 200, { quando: qBusca, produtos: lista });
    } catch (e) {
      console.error("[erro base/busca]", e.message);
      return responderJson(res, 500, { erro: e.message });
    }
  }

  /* Excluir e desfazer. A base é append-only: isto grava um registro de
     exclusão, não apaga linha — ver nucleo/banco.js. */
  if (req.method === "POST" && req.url === "/api/base/excluir") {
    var pedacosEx = [];
    var somaEx = 0;
    req.on("data", function (p) {
      somaEx += p.length;
      if (somaEx > 64 * 1024) { req.destroy(); return; }
      pedacosEx.push(p);
    });
    req.on("end", function () {
      try {
        var d = JSON.parse(Buffer.concat(pedacosEx).toString("utf8") || "{}");
        var banco = require("./nucleo/banco.js");
        var reg = d.desfazer
          ? banco.restaurar(d.tipo, d.quando, d.id)
          : banco.excluir(d.tipo, d.quando, d.id, d.motivo);
        console.log("[base] " + (d.desfazer ? "restaurado" : "excluído") + " " +
          d.tipo + " " + (d.id || d.quando));
        return responderJson(res, 200, { ok: true, registro: reg, resumo: banco.resumo() });
      } catch (e) {
        return responderJson(res, 400, { erro: e.message });
      }
    });
    return;
  }

  if (req.method === "GET" && req.url.split("?")[0] === "/api/imagens-busca") {
    return responderJson(res, 200, lerMarcas());
  }

  if (req.method === "POST" && req.url === "/api/imagens-busca") {
    var partes = [];
    var soma = 0;
    req.on("data", function (p) {
      soma += p.length;
      if (soma > 256 * 1024) { req.destroy(); return; }
      partes.push(p);
    });
    req.on("end", function () {
      try {
        var marcas = gravarMarcas(JSON.parse(Buffer.concat(partes).toString("utf8")));
        return responderJson(res, 200, { ok: true, marcas: marcas });
      } catch (e) {
        return responderJson(res, 400, { erro: e.message });
      }
    });
    return;
  }

  /* A sessão da JoomPro NÃO entra por aqui. Existiu uma rota que recebia o
     `document.cookie` colado da aba logada, com um passo a passo no painel:
     abrir joom.pro, F12, copy(document.cookie), colar. Funcionava e era
     trabalho de quem usa — o `scripts/conectar-joompro.js` faz o mesmo abrindo
     o navegador do projeto para você logar, e a aba Conexões já mostra esse
     comando quando a sessão falta ou envelhece. */

  if (req.method === "POST" && req.url === "/api/pedido") {
    var pedacos = [];
    var total = 0;
    var abortou = false;

    req.on("data", function (p) {
      total += p.length;
      if (total > LIMITE_CORPO) {
        abortou = true;
        res.writeHead(413, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ erro: "Pedido grande demais (limite 40 MB)" }));
        req.destroy();
        return;
      }
      pedacos.push(p);
    });

    req.on("end", function () {
      if (abortou) return;
      try {
        var pedido = gravarPedido(JSON.parse(Buffer.concat(pedacos).toString("utf8")));
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        /* QUAL TAREFA INICIA ESTE PEDIDO — respondida por quem sabe.
           A tela precisa disso para disparar a busca no mesmo clique, e fazê-la
           deduzir o modo do próprio formulário seria a terceira cópia da regra.
           Continua sendo um id da lista fechada: o servidor diz QUAL, nunca
           executa. */
        res.end(JSON.stringify({
          ok: true,
          pedido: pedido,
          modo: Pedido.modoDe(pedido),
          tarefa: Pedido.modoDe(pedido) === "foto" ? "buscar-foto" : "buscar"
        }));
      } catch (e) {
        console.error("[erro]", e.message);
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ erro: e.message }));
      }
    });
    return;
  }

  servirArquivo(req, res);

})).listen(PORTA, HOST, function () {
  console.log("IAnalytic em http://" + HOST + ":" + PORTA);
  Regras.garantir(function (linha) { console.log(linha); });
  console.log("Pedidos gravados em " + path.relative(RAIZ, PASTA_PEDIDOS) + "/");
});
