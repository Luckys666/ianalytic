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

  ["operacionalPct", "impostoPct", "comissaoMlPct", "tacosPct",
   "pesoPadraoKg", "margemLucroMinimaPct"].forEach(function (k) {
    var v = Number(dados[k]);
    if (isFinite(v) && v >= 0 && v <= 1000) atual[k] = v;
  });
  if (typeof dados.categoriaFrete === "string" && CalculoML.FRETES[dados.categoriaFrete]) {
    atual.categoriaFrete = dados.categoriaFrete;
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
           "A conta é a da Calculadora de Preços do Market Fácil (calculo-ml.js).")
  }, atual), null, 2) + "\n", "utf8");

  console.log("[custos] operacional " + atual.operacionalPct + "% · imposto " +
    atual.impostoPct + "% · comissão ML " + atual.comissaoMlPct + "%");
  return atual;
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

  ["minContribuicaoPct", "minVisitasDia", "maxFornecedoresPorCard"].forEach(function (k) {
    var v = Number(dados[k]);
    if (isFinite(v) && v >= 0 && v <= 10000) atual[k] = v;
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
  return lerRegras();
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
        prog.modo = (ped && ped.palavraChave) ? "palavra"
          : (ped && ped.fotos && ped.fotos.length) ? "foto" : "palavra";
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
      return responderJson(res, 200, {
        resumo: banco.resumo(),
        buscas: banco.listarBuscas({ limite: 40 }),
        palavras: banco.listarPalavras({ limite: 60 }),
        melhores: banco.melhoresProdutos(30)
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
     na tela, com o comando que resolve cada caso.

     Só olha ARQUIVO e VALIDADE: nenhuma chamada de rede. Um /api/status que
     bate em três serviços demoraria segundos e cairia junto com eles — logo
     quando é mais preciso saber o que está de pé. */
  if (req.method === "GET" && req.url.split("?")[0] === "/api/conexoes") {
    var os = require("os");
    var agora = Date.now();

    function idade(arquivo) {
      try { return agora - fs.statSync(arquivo).mtimeMs; } catch (e) { return null; }
    }

    /* Mercado Livre: conta do cliente (dados/ml-conta.json) ou o token da
       integração MCP da máquina (~/.ml-mcp-tokens.json). O expires_at diz se
       ainda vale — token vencido é diferente de token ausente. */
    var ml = { ligado: false, via: null, detalhe: "nenhuma conta conectada", comando: "node scripts/conectar-ml.js --simples" };
    try {
      var conta = JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "ml-conta.json"), "utf8"));
      ml = {
        ligado: true, via: "conta conectada no painel",
        detalhe: conta.nickname ? "conta " + conta.nickname : "conta conectada",
        comando: null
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
          comando: null
        };
      } catch (e2) { /* fica no padrão: desligado */ }
    }

    /* JoomPulse: o MCP guarda o token no cofre do Claude Code. O script
       mercado-joompulse.js mantém um cache próprio ao lado. */
    var pulseStatus = { ligado: false, via: null, detalhe: "não autorizado nesta máquina", comando: "abra o Claude Code e use o MCP joompulse uma vez" };
    try {
      var cred = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".claude", ".credentials.json"), "utf8"));
      var chave = Object.keys(cred.mcpOAuth || {}).filter(function (k) { return k.indexOf("joompulse") === 0; })[0];
      if (chave) {
        var e = cred.mcpOAuth[chave] || {};
        var resta = e.expiresAt ? e.expiresAt - agora : null;
        pulseStatus = {
          ligado: resta == null || resta > 0,
          via: "MCP autorizado no Claude Code",
          detalhe: resta == null ? "sem validade declarada"
            : resta > 0 ? "vale por mais " + Math.round(resta / 60000) + " min"
            : "token expirado",
          comando: (resta != null && resta <= 0) ? "use o MCP joompulse uma vez para renovar" : null
        };
      }
    } catch (e3) { /* sem cofre legível */ }

    /* JoomPro: sessão extraída do navegador. Não há como saber se ela ainda
       está válida sem chamar a JoomPro, então o que se informa é a IDADE —
       sessão de duas semanas atrás quase certamente caiu. */
    /* O comando aponta para o conectar-joompro.js, não mais para o
       extrair-sessao.js: aquele só sabe ler o perfil do MCP do Playwright, que
       em máquina sem aquele MCP nunca existiu — mandava a pessoa para um
       comando que não tinha como funcionar ali. */
    var pro = { ligado: false, via: null, detalhe: "sessão não extraída", comando: "node scripts/conectar-joompro.js --login" };
    var idadeSessao = idade(path.join(RAIZ, "scripts", "sessao.json"));
    if (idadeSessao != null) {
      var dias = idadeSessao / 86400000;
      pro = {
        ligado: true, via: "scripts/sessao.json",
        detalhe: "extraída há " + (dias < 1
            ? Math.round(idadeSessao / 3600000) + " h"
            : diasEmTexto(Math.round(dias))) +
          (dias > 7 ? " — provavelmente caiu" : ""),
        comando: dias > 7 ? "node scripts/conectar-joompro.js" : null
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
                feitas.push({
                  id: n.replace(/\.json$/, ""),
                  quando: r.conferenciaFicha.quando,
                  exigencias: r.conferenciaFicha.exigencias || [],
                  aprovados: r.conferenciaFicha.aprovados || 0,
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
        res.end(JSON.stringify({ ok: true, pedido: pedido }));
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
  console.log("Joom Pulse em http://" + HOST + ":" + PORTA);
  Regras.garantir(function (linha) { console.log(linha); });
  console.log("Pedidos gravados em " + path.relative(RAIZ, PASTA_PEDIDOS) + "/");
});
