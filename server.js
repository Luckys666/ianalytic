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

/* a porta padrão 8777 tem dono único por máquina (AGENTS.md);
   PORTA=8891 node server.js sobe uma instância de teste sem briga.

   PORTA=0 pede ao sistema uma porta livre, e a linha "IAnalytic em ..." diz
   qual veio. É o caminho das travas: até 01/10/2026 cada uma subia o seu
   servidor num número fixo, e com outra suíte já ouvindo ali a trava media o
   servidor ALHEIO e passava verde. Antes desta linha o `|| 8777` engolia o
   zero — PORTA=0 caía justamente na porta que tem dono. */
var PORTA = String(process.env.PORTA || "").trim() === "0" ? 0 : (Number(process.env.PORTA) || 8777);

/* SÓ a própria máquina, por padrão.
   Até 07/08/2026 o listen ia sem host, o que é bind em 0.0.0.0 — e como o
   servidor estático entrega qualquer arquivo sob a raiz (inclusive .json),
   quem estivesse no mesmo Wi-Fi baixava scripts/sessao.json e ficava com a
   sessão logada da JoomPro. Coworking, hotel, escritório de cliente.
   Para expor de propósito (demo na rede local), JOOM_HOST=0.0.0.0 — e aí
   é decisão consciente de quem roda, não um descuido do projeto. */
var HOST = process.env.JOOM_HOST || "127.0.0.1";
var RAIZ = __dirname;
var sequenciaConferencias=0;
var leituraConferencias={rodando:false,lidos:0,total:null,etapa:null};
var Demanda = require("./nucleo/demanda.js");
/* quem é esta pasta, para quem pergunta pela porta (ver X-IAnalytic-Pasta) */
var IDENTIDADE_DA_PASTA = require("./nucleo/painel-na-porta.js").identidadeDaPasta(RAIZ);
/* Mesma variável do nucleo/pedido.js, e por isso mesmo: com o pedido.js
   respeitando JOOM_PEDIDOS_DIR e o servidor não, um teste que isola os pedidos
   via nas duas metades uma pasta diferente — grava de mentira e lê de verdade. */
var PASTA_PEDIDOS = require("./nucleo/pedido.js").PASTA;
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
/* a sessão vale? o cartão de Conexões pergunta ao servidor, como o --testar */
var SessaoMedida = require("./nucleo/sessao-medida.js");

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
     linha que o próprio AGENTS.md convida a mudar (JOOM_HOST=0.0.0.0, "demo na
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

  var publicos = ["/index.html", "/styles.css", "/app.js", "/office3d.js", "/data.js",
    "/nucleo/calculo-ml.js", "/nucleo/conta-do-produto.js", "/nucleo/demanda.js", "/nucleo/a-conferir.js",
    "/dados/pre-analise/ultimo.json"];
  var imagem = /^\/(assets|img)\/[A-Za-z0-9_./-]+\.(png|jpe?g|webp|gif|svg)$/i.test(alvo) || /^\/assets\/office3d\/[A-Za-z0-9_./-]+\.js$/.test(alvo) || /^\/dados\/pedidos\/[A-Za-z0-9_-]+\/foto-\d+\.(jpe?g|png|webp|gif)$/i.test(alvo);
  if (alvo.split("/").some(function (p) { return p === ".." || p === "."; }) || (publicos.indexOf(alvo) < 0 && !imagem)) {
    res.writeHead(404).end("Não encontrado");
    return;
  }
  try {
    var real = fs.realpathSync(caminho);
    if (path.relative(RAIZ, real).startsWith("..")) {
      res.writeHead(404).end("Não encontrado"); return;
    }
  } catch (e) { /* arquivo ausente: tratado abaixo */ }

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
      // A pré-análise é opcional: ausência é null, nunca uma medição zerada.
      // Outros arquivos e falhas de leitura conservam o tratamento de erro.
      if (alvo === "/dados/pre-analise/ultimo.json" && erro.code === "ENOENT") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
        res.end("null");
        return;
      }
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
   leem pelo nucleo/custos.js, o mesmo daqui. A conta em si mora em
   calculo-ml.js. */
var Links = require("./nucleo/links.js");
var Regras = require("./nucleo/regras.js");
var CalculoML = require("./nucleo/calculo-ml.js");
var ContaDoProduto = require("./nucleo/conta-do-produto.js");
var Custos = require("./nucleo/custos.js");

function lerCustos() {
  /* o padrão do pacote e, por cima, o arquivo de quem opera */
  var gravado = Custos.lerCustos();

  /* campo faltando no arquivo não some da resposta — cai no padrão */
  var saida = {};
  Object.keys(CalculoML.PADRAO).forEach(function (k) {
    saida[k] = (gravado[k] !== undefined) ? gravado[k] : CalculoML.PADRAO[k];
  });
  /* O LIMITE DO FRETE GRÁTIS não é parâmetro da conta — o calculo-ml.js
     (zona travada) já tem a tabela inteira —, é o que a TELA usa para dizer
     se o peso estimado decide a margem. Por isso ele não está no PADRAO, e
     sem esta linha a lista acima o jogava fora duas vezes: na resposta (o
     card nunca o via) e no disco, no primeiro "Salvar" da Memória de custos. */
  if (typeof gravado.freteGratisAPartirDeRs === "number" && gravado.freteGratisAPartirDeRs > 0) {
    saida.freteGratisAPartirDeRs = gravado.freteGratisAPartirDeRs;
  }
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
  var notaAtual = Custos.lerCustos()._nota || null;

  /* grava no arquivo de quem opera, nunca no custos.padrao.json — é isso que
     faz o ajuste sobreviver à próxima atualização */
  Custos.gravarCustos(Object.assign({
    _nota: notaAtual ||
          ("Memória de custos do Joom Pulse. Percentuais sobre o preço de venda, " +
           "usados pelo custo-teto (viabilidade), pelo ROI e pelo painel. " +
           "Edite aqui ou na seção 'Memória de custos' do painel. " +
           "A conta é a da Calculadora de Preços do Marketfacil (calculo-ml.js).")
  }, atual));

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

/* "claude-haiku-4-5-20251001" continua aceito: é o que a opção econômica
   gravava até 14/11/2026, e um arquivo antigo com ele não pode virar recusa */
var MODELOS_VISAO = ["claude-haiku-5-5", "claude-fable-5", "claude-sonnet-5", "claude-haiku-4-5-20251001"];

/* as chaves que a aba Regras conhece — o valor de cada uma vem do padrão */
var CHAVES_REGRAS = ["minContribuicaoPct", "minVisitasDia", "maxFornecedoresPorCard",
  "exigirVisaoAprovada", "refinoVisao", "modeloVisao"];

function lerRegras() {
  var gravado = Regras.ler();

  var saida = {};
  var padrao = Regras.padrao();
  CHAVES_REGRAS.forEach(function (k) {
    if (typeof padrao[k] === "number") {
      var numero = Regras.comoNumero(gravado[k]);
      if (gravado[k] !== undefined && numero === null) throw require("./nucleo/config.js").erroDeLeitura(ARQ_REGRAS, true);
      saida[k] = numero !== null ? numero : Regras.comoNumero(padrao[k]);
    } else if (typeof padrao[k] === "boolean") {
      if (gravado[k] !== undefined && typeof gravado[k] !== "boolean") throw require("./nucleo/config.js").erroDeLeitura(ARQ_REGRAS, true);
      saida[k] = typeof gravado[k] === "boolean" ? gravado[k] : padrao[k];
    } else if (k === "modeloVisao") {
      /* o modelo que a esteira usa pelo arquivo — o Fable que só foi copiado
         do padrão antigo não conta (ver modeloVisaoGravado no nucleo/regras.js) */
      saida[k] = Regras.modeloVisaoGravado();
    } else saida[k] = (gravado[k] !== undefined) ? gravado[k] : padrao[k];
  });

  /* A variável de ambiente vence o arquivo no montar-data. Se o painel não
     contasse isso, o cliente mudaria o número na tela, veria salvar, e a
     esteira cortaria por outro valor — sem nada explicando. */
  saida._envAtiva = {};
  /* Pelo MESMO leitor da esteira (Regras.comoNumero): variável vazia ou com
     lixo não vale — lá o corte volta ao arquivo. `Number("")` é 0, e desde
     12/11/2026 este número decide a cor da margem no card: com
     `JOOM_MIN_CONTRIBUICAO_PCT=` vazia, o painel pintaria de verde qualquer
     margem positiva enquanto a esteira cortava em 25%. */
  var envVisitas = Regras.comoNumero(process.env.JOOM_MIN_VISITAS_DIA);
  var envContribuicao = Regras.comoNumero(process.env.JOOM_MIN_CONTRIBUICAO_PCT);
  if (envVisitas !== null) saida._envAtiva.minVisitasDia = envVisitas;
  if (envContribuicao !== null) saida._envAtiva.minContribuicaoPct = envContribuicao;
  /* O que a esteira vai fazer com a conferência por foto, pela MESMA pergunta
     dela (Regras.querVisao: JOOM_SEM_VISAO, JOOM_VISAO, arquivo). Com
     JOOM_VISAO=1 e a regra desligada no arquivo a busca confere e gasta, e o
     aviso de custo ao lado de "Procurar produto" sumia (LUC-412). O campo
     `refinoVisao` continua sendo o do arquivo: é o que a aba Regras edita. */
  saida._visaoEfetiva = Regras.querVisao();
  /* QUAL variável decide, quando uma decide — e não "o resultado difere do
     arquivo": com a regra ligada no arquivo e JOOM_VISAO=1, desmarcar na aba
     Regras não desliga nada, e a tela tem de saber disso (revisão r2 do #166) */
  var semVisaoEnv = Regras.comoBool(process.env.JOOM_SEM_VISAO);
  saida._visaoVariavel = semVisaoEnv ? "JOOM_SEM_VISAO"
    : Regras.comoBool(process.env.JOOM_VISAO) !== null ? "JOOM_VISAO" : null;
  return saida;
}


function lerJsonOuVazio(caminho) {
  try {
    var dados = JSON.parse(fs.readFileSync(caminho, "utf8").replace(/^﻿/, ""));
    if (!dados || typeof dados !== "object" || Array.isArray(dados)) throw new Error("formato inválido");
    return dados;
  } catch (e) {
    if (e.code === "ENOENT") return {};
    var erro = new Error("Não foi possível ler as medições guardadas no painel.");
    erro.code = "DADOS_ILEGIVEIS";
    erro.arquivo = "dados/fila/" + path.basename(caminho);
    erro.mensagemPainel = "Não foi possível ler " + erro.arquivo + ".";
    erro.orientacao = "Aguarde a busca em andamento terminar. Se o aviso continuar, peça ao agente para conferir esse arquivo " +
      "e recuperar a medição, preservando uma cópia. O painel não consegue confirmar as medições enquanto o arquivo estiver ilegível.";
    throw erro;
  }
}

/* Só causas locais conhecidas expõem detalhes seguros. Nunca a exceção bruta
   de uma resposta externa, um caminho absoluto ou o conteúdo do arquivo. */
function erroDeLeituraDaApi(e, mensagem) {
  var codigo = e && (e.codigoPainel || e.code);
  if (e && ["CONFIG_ILEGIVEL", "BASE_INCOMPLETA", "DADOS_ILEGIVEIS"].indexOf(codigo) >= 0 && e.arquivo && e.orientacao) {
    return { erro: e.mensagemPainel, codigo: codigo, arquivo: e.arquivo, orientacao: e.orientacao };
  }
  return { erro: mensagem || "Não foi possível carregar os dados agora. Tente novamente." };
}

function gravarRegras(dados) {
  var atual = lerRegras();
  delete atual._envAtiva;
  /* retrato do ambiente desta leitura, não regra: gravado no arquivo, ficaria
     velho quando o painel abrisse sem a variável (revisão do #166) */
  delete atual._visaoEfetiva;
  delete atual._visaoVariavel;
  /* a escolha do modelo feita antes continua valendo (o lerRegras só devolve
     as chaves da tela) */
  if (Regras.ler().modeloVisaoEscolhido === true) atual.modeloVisaoEscolhido = true;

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
  /* a pessoa TROCOU o modelo na tela: fica gravado como escolha dela (é o
     que faz o Fable valer de novo, ver modeloVisaoGravado no nucleo/regras.js) */
  if (MODELOS_VISAO.indexOf(dados.modeloVisao) >= 0 && dados.modeloVisao !== Regras.modeloVisaoGravado()) {
    atual.modeloVisao = dados.modeloVisao;
    atual.modeloVisaoEscolhido = true;
  }

  /* Na PRIMEIRA gravação não há regras.json — e antes as notas vinham só de
     lá, então o arquivo nascia sem uma linha de explicação. Quem abrisse
     config/regras.json via seis números sem contexto. O padrão versionado
     carrega as notas; elas entram como piso e o arquivo de quem opera manda. */
  var notas = {};
  [Regras.padrao(), Regras.ler()].forEach(function (fonte) {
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
function lerPesos() {
  return Custos.lerPesosInformados();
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
function idDoProduto(u) {
  var m = String(u || "").match(/\/products\/([A-Za-z0-9]+)/);
  if (m) return m[1];
  try {
    var dentro = decodeURIComponent(String(u || ""));
    var m2 = dentro.match(/\/products\/([A-Za-z0-9]+)/);
    return m2 ? m2[1] : null;
  } catch (e) { return null; }
}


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
     automática legada, que deixou de escrever pesos */
  var arq = Custos.arquivoPesos();

  arq.pesos[id] = kg;
  arq._fontes[id] = "manual (painel)";
  if (!arq._nota) {
    arq._nota = "Peso do PACOTE por produto (kg), nas faixas da tabela de frete do ML. " +
      "Peso do pacote escolhido no seletor do card; sem entrada manual, a conta usa o declarado válido ou o padrão. " +
      "A origem manual fica registrada e tem prioridade na conta.";
  }

  Custos.gravarPesos(arq);

  console.log("[peso] " + id + " → " + kg + " kg (manual)");
  return arq.pesos;
}

/* O REGISTRO QUE O CARD MOSTRA para um produto — é dele que a tela de
   conferência tira a venda, a comissão, o nome e a foto do anúncio.

   Até 01/10/2026 a conferência lia isso do dados/fila/meli.json, o arquivo de
   entrada da busca de AGORA, enquanto o card lia o data.js (busca atual) ou a
   linha da base (Histórico). Dois caminhos para o mesmo número: coincidiam na
   busca atual, porque o data.js é montado do meli.json, e no Histórico não
   havia venda nenhuma — a margem de todos os candidatos saía "—" sem uma
   palavra, com o preço guardado na base a um arquivo de distância.

   A ordem segue a da própria conferência:
     · veio do SNAPSHOT do banco → a linha da base do MESMO `quando` (o banco
       grava as duas juntas, a partir do achado que virou card);
     · veio do arquivo de trabalho (busca em andamento) → a entrada do data.js,
       em qualquer das listas (publicados e cortados), que é o card da busca.
   Sem registro, devolve o motivo — "sem venda" precisa chegar à tela como
   explicação, não como um traço que se lê como margem ruim. */
function lerDataJsDoPainel() {
  try {
    var caixa = {};
    new Function("window", fs.readFileSync(path.join(RAIZ, "data.js"), "utf8"))(caixa);
    return caixa.JOOM_DATA || null;
  } catch (e) { return null; }
}

/* A CONFERÊNCIA DE IDENTIDADE, TRABALHANDO OU PARADA — o que a tela precisa
   saber quando o pedido segue "rodando" e todas as etapas já têm tique.

   Na busca real de 01/10/2026 a conferência durou 47 min depois de o painel
   inicial (29 cards do léxico) estar pronto. A tela mostrava 99%, "fechando o
   painel — os cards estão sendo montados", um alarme de "a busca não avança…
   recomeçar não perde o trabalho" e nenhum card; aos 12 min de página aberta
   uma salvaguarda local virava a barra para 100%. Morta a conferência, a tela
   ficava igual para sempre: o estado.json não sai de "rodando" se ninguém
   chega ao --final. Ela não tinha como distinguir "trabalhando" de "morta".

   Quem sabe é a trava (nucleo/trava.js): o dono da visão bate enquanto
   trabalha. Daí três respostas, só quando a fase é "rodando":
     · dono da visão vivo e batendo → "rodando", desde quando. Também quando
       a esteira saiu sem conseguir passar a posse e a trava só vale pela
       conferência anotada nela, com identidade conferida (o lock ainda leva
       o nome da esteira, até a conferência assumir na batida seguinte);
     · ninguém segura a trava e o painel DESTE pedido já foi montado →
       "interrompida": a parte síncrona acabou e a conferência não está mais
       rodando (morreu, ou nem chegou a subir);
     · a esteira saiu e a trava só vale por uma anotação que não deu para
       confirmar (ninguém vivo e conferido nela) → "sem-confirmar": nada
       roda que se saiba, e a vez é liberada quando a busca seguinte
       confirmar o fim, ou pelo prazo (LUC-511);
     · a trava é da esteira, ou não há painel deste pedido → null: a parte
       síncrona ainda roda, e vale o andamento de sempre. */
function estadoDaConferencia(pedidoId) {
  var dona = null, soConferencia = false, presa = false, vence = null;
  try {
    var Trava = require("./nucleo/trava.js");
    dona = Trava.ocupada();
    /* o rótulo diz quem TOMOU a trava; quem trabalha por trás dela é outra
       pergunta, e só a trava sabe responder (LUC-511) */
    soConferencia = !!dona && Trava.soAConferenciaTrabalha(dona);
    presa = !!dona && !soConferencia && Trava.presaPelaDuvida(dona);
    if (presa) vence = Trava.venceEm(dona);
  } catch (e) { /* sem trava legível */ }
  var painel = lerDataJsDoPainel();
  var doPedido = !!(painel && pedidoId && painel.pedido === pedidoId);
  var cards = doPedido ? (painel.achados || []).length : 0;
  /* a dúvida vem antes do rótulo: uma conferência que assumiu a trava com a
     sobra de outra e morreu deixa o rótulo "visão" num lock que nada mais
     trabalha (revisão do b2cdc32) */
  if (presa) return { situacao: "sem-confirmar", desde: dona.em || null, venceEm: vence, painelInicial: doPedido, cards: cards };
  if (dona && (soConferencia || /vis[aã]o/i.test(String(dona.dono || "")))) {
    return { situacao: "rodando", desde: dona.em || null, painelInicial: doPedido, cards: cards };
  }
  if (!dona && doPedido) return { situacao: "interrompida", painelInicial: true, cards: cards };
  return null;
}

/* ONDE ESTÁ CADA CONFERÊNCIA EM DISCO — no histórico, na busca de agora, ou
   em nenhuma das duas. A faixa do Histórico dizia "em buscas que não estão
   mais no histórico" para TODAS ou para NENHUMA, conforme a base estivesse
   vazia ou não. Na busca real de 01/10/2026 eram 79 conferências: 18 da busca
   de agora, uma do histórico e 60 de buscas que saíram da base — e a frase
   não servia para nenhuma das três contagens. */
function ondeEstaCadaConferencia(feitas) {
  var resumos = arguments[1] || {};
  var naBase = {}, daBusca = {}, virouCard = {};
  var baseConhecida = true;
  try { require("./nucleo/banco.js").melhoresProdutos().forEach(function (p) { naBase[p.id] = true; }); }
  catch (e) { baseConhecida = false; }
  var painel = lerDataJsDoPainel();
  if (painel) {
    Object.keys(painel).forEach(function (k) {
      if (!Array.isArray(painel[k])) return;
      painel[k].forEach(function (a) {
        if (!a || !a.id) return;
        daBusca[a.id] = true;
        if (k === "achados") virouCard[a.id] = true;
      });
    });
  }
  /* `viraramCard`: a base guarda só os produtos que viraram card. Um cortado
     da busca de agora nunca estará nela — e isso não é "ainda não arquivado". */
  return (feitas || []).map(function (c) {
    var resumo = c;
    try {
      var snap = resumos[c.id];
      var usarAtual = snap && (snap.conferencia === "pendente" || (painel && painel.pedido === snap.pedido));
      if (snap && !usarAtual) {
        resumo = Object.assign({}, c, { quando: snap.quando, candidatos: snap.candidatos, julgados: snap.julgados,
          aprovados: snap.aprovados });
      }
    } catch (e) { /* o detalhe também tenta o resultado se a base não abre */ }
    return Object.assign({}, resumo, { naBase: baseConhecida ? !!naBase[c.id] : null, daBuscaAtual: !!daBusca[c.id],
      viraramCard: !!virouCard[c.id] });
  });
}

function registroDoCard(id, snap) {
  if (snap) {
    var daMedicao = require("./nucleo/banco.js").historicoDoProduto(id).filter(function (p) {
      return p.id === id && String(p.quando) === String(snap.quando);
    });
    if (daMedicao.length) return { registro: daMedicao[daMedicao.length - 1], fonte: "base" };
    return { registro: null, fonte: "base",
      motivo: "a medição de " + String(snap.quando).slice(0, 10) + " não tem a linha deste anúncio na base, " +
        "e é nela que fica o preço de venda" };
  }
  var painel = lerDataJsDoPainel();
  var achado = null;
  if (painel) {
    Object.keys(painel).forEach(function (k) {
      if (achado || !Array.isArray(painel[k])) return;
      painel[k].forEach(function (a) { if (!achado && a && a.id === id && a.venda) achado = a; });
    });
  }
  if (achado) return { registro: achado, fonte: "painel" };
  return { registro: null, fonte: "painel",
    motivo: "este anúncio não está no painel desta busca — sem o card dele não há preço de venda para comparar" };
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
     A identidade da pasta vai no cabeçalho para quem pergunta poder comparar.

     Até 01/10/2026 ia o caminho cru (X-IAnalytic-Raiz). Com JOOM_HOST=0.0.0.0
     ele contava a quem estivesse na rede o nome de usuário de quem roda — em
     toda resposta, até num 404. Agora vai um hash curto do caminho canônico,
     que responde "é a mesma pasta?" igual e não mostra nada. Quem calcula e
     quem compara é o mesmo módulo (nucleo/painel-na-porta.js). */
  res.setHeader("X-IAnalytic-Pasta", IDENTIDADE_DA_PASTA);
  /* E QUAL PROCESSO. A identidade não distingue duas instâncias da mesma pasta — e
     é exatamente isso que acontece quando duas suítes de travas rodam ao mesmo
     tempo no mesmo worktree. Quem subiu o servidor sabe o pid do filho; com
     este cabeçalho ele confere que quem respondeu é o filho dele, e não outro
     server.js que ocupava a porta. */
  res.setHeader("X-IAnalytic-Pid", String(process.pid));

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

  if (req.method === "GET" && req.url.split("?")[0] === "/ir/conta-joompro") {
    res.writeHead(302, { "Location": Links.joompro("/"), "Cache-Control": "no-store" });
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
      var arq = path.join(Pedido.pastaDe(ultimo), "progresso.json");
      var prog = fs.existsSync(arq)
        ? JSON.parse(fs.readFileSync(arq, "utf8"))
        : progressoInicial(ultimo.id);
      /* fase da busca (estado.json separado do progresso.json): "rodando" |
         "concluido" | ausente (legado). O painel esconde os cards enquanto
         "rodando" e recarrega sozinho ao "concluido". */
      try {
        var estArq = path.join(Pedido.pastaDe(ultimo), "estado.json");
        if (fs.existsSync(estArq)) prog.fase = (JSON.parse(fs.readFileSync(estArq, "utf8")) || {}).fase || null;
      } catch (e2) { /* sem estado: legado */ }
      /* com a fase em "rodando", a conferência está trabalhando ou parada? —
         ver estadoDaConferencia */
      if (prog.fase === "rodando") prog.conferencia = estadoDaConferencia(ultimo.id);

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
        var pedArq = path.join(Pedido.pastaDe(ultimo), "pedido.json");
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
      var todosMelhores = banco.melhoresProdutos();
      var totais = {
        buscas: banco.listarBuscas().length,
        palavras: banco.listarPalavras().length,
        melhores: todosMelhores.length
      };

      /* QUANTOS PRODUTOS CADA PALAVRA TEM NA BASE — contados aqui, sobre a
         base inteira. A aba Pesquisa contava dentro dos 30 que a tela recebe:
         medido em 01/10/2026, "berloque → 17 no histórico" para uma busca de
         berloque com 39 produtos vivos. É um mapa palavra → contagem, poucas
         chaves (uma por termo buscado), e não a lista: o teto continua. */
      var porPalavra = {};
      todosMelhores.forEach(function (p) {
        var chave = String(p.palavra || "").toLowerCase();
        if (chave) porPalavra[chave] = (porPalavra[chave] || 0) + 1;
      });

      /* A BUSCA ARQUIVADA PELO PAINEL INICIAL, COM A CONFERÊNCIA PENDENTE.
         O montar-data grava a busca já no painel inicial (marca "pendente") e
         o --final a substitui. Se ele não veio, a pendente fica — e a tela
         precisa dizer se a conferência ainda está rodando ou se parou. Quem
         sabe é a trava, pela mesma pergunta do /api/progresso: só o pedido
         ATUAL pode estar rodando; pendente de outro pedido parou. */
      var pedidoAtual = null;
      try { pedidoAtual = JSON.parse(fs.readFileSync(path.join(PASTA_PEDIDOS, "ULTIMO.json"), "utf8").replace(/^﻿/, "")).id; }
      catch (e) { /* sem pedido */ }
      var confAtual = pedidoAtual ? estadoDaConferencia(pedidoAtual) : null;
      var buscasDaTela = banco.listarBuscas({ limite: TETO.buscas }).map(function (b) {
        if (b.conferencia !== "pendente") return b;
        var rodando = b.pedido === pedidoAtual && confAtual && confAtual.situacao === "rodando";
        var fase = null, motivo = null;
        try { var estadoPedido = JSON.parse(fs.readFileSync(path.join(PASTA_PEDIDOS, b.pedido, "estado.json"), "utf8").replace(/^\uFEFF/, ""));
          fase = estadoPedido.fase; motivo = estadoPedido.motivo; }
        catch (e) { /* estado desconhecido nao prova interrupcao */ }
        var tarefa = require("./nucleo/tarefas.js").estadoAtual();
        var retomada = b.pedido === pedidoAtual && tarefa && tarefa.id === "conferir-ficha" && tarefa.situacao === "rodando";
        var donaAtual = b.pedido === pedidoAtual && require("./nucleo/trava.js").ocupada();
        var situacao = fase === "concluido" ? (motivo === "sem conferência nova" ? "sem novos vereditos" : "encerrada sem atualizar o histórico") :
          fase === "rodando" ? (rodando || donaAtual ? "em andamento" : retomada ? "com retomada solicitada" : "interrompida") : "com estado desconhecido";
        return Object.assign({}, b, { conferenciaSituacao: situacao });
      });

      return responderJson(res, 200, {
        resumo: banco.resumo(),
        buscas: buscasDaTela,
        palavras: banco.listarPalavras({ limite: TETO.palavras }),
        melhores: todosMelhores.slice(0, TETO.melhores),
        _teto: TETO,
        _total: totais,
        _porPalavra: porPalavra
      });
    } catch (e) {
      console.error("[erro historico]", e.message);
      return responderJson(res, 503, erroDeLeituraDaApi(e, "Não foi possível ler o histórico agora. Recarregue para tentar de novo."));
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

       Na instalação incompleta, o comando continua como sinal de compatibilidade
       da API. A tela o traduz para a orientação de concluir pelo atalho. */

    var PORQUE_INSTALAR = "Falta concluir a instalação antes de usar os botões. " +
      "Feche a janela preta IAnalytic (ou o Terminal no Mac/Linux) e abra pelo atalho. " +
      "Se abriu pelo agente, peça a ele para concluir a instalação e reiniciar o painel desta pasta.";

    /* NUM CLONE SEM `npm install` NÃO HÁ O QUE CLICAR: a instalação precisa
       terminar antes que as tarefas possam rodar. O aviso da busca conferia isso desde 20/08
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

    /* quando a medida foi feita, sem arredondar segundos para "1 min" */
    function haQuantoTempo(ms) {
      return ms < 60000 ? " há menos de 1 min" : " há " + Math.round(ms / 60000) + " min";
    }

    function idade(arquivo) {
      try { return agora - fs.statSync(arquivo).mtimeMs; } catch (e) { return null; }
    }

    var pulseStatus = { ligado: false, via: null, detalhe: "não conectado no IAnalytic", comando: null, tarefa: "conectar-joompulse" };

    /* Cubo e busca por foto usam somente a sessão criada pelo IAnalytic. */
    var PulseCubo = require("./nucleo/pulse-cubo.js");
    var temSessaoPulse = PulseCubo.temSessao();

    if (temSessaoPulse) {
      /* A mesma sessão responde pelo cubo e pela busca por foto. */
      /* ATÉ QUANDO ELA VALE — e não só que ela existe.
         `temSessao()` responde "o arquivo está lá e tem cookie", e o cartão
         tratava isso como "de pé". Auditoria de 27/08: 3 de 45 cookies desta
         máquina já vencidos, cartão verde nas duas linhas e nenhum comando a
         oferecer — a mesma trava verde que confere o lado errado que este
         projeto já pagou duas vezes.

         O arquivo responde quando o primeiro cookie vence. Se a sessão vale,
         quem responde é o servidor — e, desde 01/10/2026, o cartão pergunta a
         ele (logo abaixo), como o `--testar` sempre fez. */
      var val = PulseCubo.validade();
      var venceEm = val && val.proximoVenceEm ? val.proximoVenceEm - agora : null;
      var jaVenceu = !!(val && val.vencidos > 0 && !val.proximoVenceEm);

      /* E A MESMA PERGUNTA DA JOOMPRO, FEITA AO SERVIDOR (01/10/2026).
         O vencimento dos cookies diz quando a sessão MORRE pelo relógio; não
         diz se o servidor ainda a aceita — sessão derrubada pelo outro lado
         (logout, troca de senha) segue com cookie "válido" no arquivo.
         Visitante ou 401 recusam; só anonymous=false confirma a conta.
         Qualquer outra resposta permanece inconclusiva. */
      var medidaPulse = jaVenceu ? null : (SessaoMedida.estado("joompulse") || { estado: "medindo" });
      var recusouPulse = !!(medidaPulse && medidaPulse.estado === "recusada");
      var haQuantoPulse = medidaPulse && medidaPulse.medidoEm
        ? haQuantoTempo(agora - medidaPulse.medidoEm) : "";

      var detalheBase = venceEm != null && venceEm < 24 * 3600000
        ? "sessão do navegador · o primeiro cookie vence em " +
          Math.max(1, Math.round(venceEm / 3600000)) + " h"
        : "sessão do navegador — é ela que a busca usa";
      var caiuPulse = jaVenceu || recusouPulse;
      pulseStatus = {
        ligado: !caiuPulse,
        via: "Entrada salva neste computador",
        detalhe: jaVenceu
          ? "a sessão do navegador venceu"
          : recusouPulse
            ? "login não confirmado — entre na sua conta Joom Pulse"
            : medidaPulse.estado === "aceita"
              ? detalheBase + " · o servidor aceitou" + haQuantoPulse
              : medidaPulse.estado === "sem-resposta"
                ? "não foi possível confirmar a conexão — o painel confere de novo automaticamente"
                : detalheBase + " · verificando com o servidor…",
        /* TAREFA OU COMANDO, NUNCA OS DOIS — regra do PR #79, e a trava dele
           pegou este código antes de eu perceber. Havendo tarefa capaz de
           resolver, oferecer o texto ao lado é convidar a pessoa a abrir
           terminal para algo que é um clique. */
        comando: null,
        tarefa: caiuPulse ? "conectar-joompulse" : null
      };
      if (!caiuPulse && medidaPulse.estado !== "aceita") pulseStatus.incerto = true;
      if (!caiuPulse && medidaPulse.estado === "medindo") pulseStatus.medindo = true;
      pulseStatus.foto = caiuPulse
        ? {
            ligado: false,
            detalhe: jaVenceu
              ? "busca por FOTO indisponível — a sessão do navegador venceu"
              : "busca por FOTO indisponível — entre na sua conta Joom Pulse",
            comando: null,
            tarefa: "conectar-joompulse"
          }
        : { ligado: true, detalhe: medidaPulse.estado === "aceita"
            ? "busca por foto: login confirmado; o acesso será verificado ao pesquisar"
            : "busca por foto: usa a mesma sessão" };
    } else {
      /* Sem login próprio, as duas modalidades precisam da conexão. */
      pulseStatus.foto = {
        ligado: false,
        detalhe: "Para buscar por foto, entre na sua conta Joom Pulse",
        comando: null, tarefa: "conectar-joompulse"
      };
      pulseStatus.comando = null;
      pulseStatus.tarefa = "conectar-joompulse";
      pulseStatus.detalhe = "Você ainda não entrou na sua conta Joom Pulse neste computador";

    }

    /* JoomPro: sessão extraída do navegador. Este comentário dizia que "não há
       como saber se ela ainda está válida sem chamar a JoomPro, então o que se
       informa é a IDADE". Chamar custa uma requisição — ver o bloco abaixo. */
    /* A tarefa aponta para o conectar-joompro.js, não mais para o
       extrair-sessao.js: aquele só sabe ler o perfil do MCP do Playwright, que
       em máquina sem aquele MCP nunca existiu — mandava a pessoa para um
       comando que não tinha como funcionar ali.

       São DUAS tarefas porque são dois consertos diferentes, e a diferença é
       visível para quem clica: sem sessão nenhuma o login abre uma janela e
       espera a pessoa entrar; com sessão velha basta reler os cookies do
       perfil, sem janela e sem digitar nada. */
    /* "não extraída" era o nome do script antigo (extrair-sessao.js), não
       algo que quem usa reconheça; o botão abaixo diz "assim que a sessão é
       gravada", e o cartão fala a mesma língua que ele. */
    var pro = {
      ligado: false, via: null, detalhe: "Você ainda não entrou na sua conta JoomPro neste computador",
      comando: null, tarefa: "conectar-joompro"
    };
    /* O CARTÃO DIZ O QUE FOI MEDIDO, NÃO O QUE A IDADE SUGERE.
       Até 01/10/2026 este bloco dizia "provavelmente caiu" para toda sessão
       com mais de 7 dias, e oferecia o botão de renovar. Na busca real daquele
       dia a sessão tinha 39 dias e estava válida — a coleta rodou com ela, e o
       `--testar` respondia "sessão VÁLIDA". Agora o servidor pergunta à
       JoomPro, do mesmo jeito que o `--testar` (nucleo/sessao-medida.js):
       visitante ou 401 recusam; anonymous=false confirma a conta.
       Qualquer outra resposta permanece inconclusiva. A pergunta corre em segundo plano, com validade curta,
       e esta rota nunca espera a rede. */
    var arqSessaoPro = SessaoMedida.arquivoDa("joompro");
    var idadeSessao = idade(arqSessaoPro);
    if (idadeSessao != null) {
      var dias = idadeSessao / 86400000;
      var gravada = "gravada há " + (dias < 1
        ? Math.max(1, Math.round(idadeSessao / 3600000)) + " h"
        : diasEmTexto(Math.round(dias)));
      var medidaPro = SessaoMedida.estado("joompro") || { estado: "medindo" };
      var haQuanto = medidaPro.medidoEm
        ? haQuantoTempo(agora - medidaPro.medidoEm) : "";
      pro = { ligado: true, via: "Entrada salva neste computador", comando: null, tarefa: null };
      if (medidaPro.estado === "aceita") {
        pro.detalhe = "o servidor aceitou a sessão" + haQuanto + " · " + gravada;
      } else if (medidaPro.estado === "recusada") {
        pro.ligado = false;
        pro.detalhe = medidaPro.status === 200 ? "a entrada salva é de visitante — clique em Entrar na JoomPro" : "login não confirmado — entre na sua conta JoomPro";
        pro.tarefa = "conectar-joompro";
      } else if (medidaPro.estado === "sem-resposta") {
        pro.incerto = true;
        pro.detalhe = "não foi possível confirmar a conexão — o painel confere de novo automaticamente";
      } else {
        pro.incerto = true;
        pro.medindo = true;
        pro.detalhe = "verificando com o servidor… · " + gravada;
      }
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

    /* Sem dependências instaladas, oferecer o comando de instalação. */
    [pulseStatus, pulseStatus.foto, pro].forEach(ajustarOferta);

    // Autenticação e capacidade de métricas são informações independentes.
    pulseStatus.obrigatoriaBusca = true;
    pro.obrigatoriaBusca = true;
    var painelDemanda, envVisitas, envAval;
    try {
      painelDemanda = lerJsonOuVazio(path.join(RAIZ, "dados", "fila", "meli.json"));
      envVisitas = lerJsonOuVazio(path.join(RAIZ, "dados", "fila", "visitas.json"));
      envAval = lerJsonOuVazio(path.join(RAIZ, "dados", "fila", "avaliacoes.json"));
    } catch (e) { return responderJson(res, 503, erroDeLeituraDaApi(e)); }
    var ctxDemanda = { pedido: painelDemanda.pedido, geradoEm: painelDemanda.geradoEm };
    var idsDemanda = (painelDemanda.produtos || []).map(function (p) { return p.id; });
    var metricasMl = { visitas: Demanda.resumir(idsDemanda.map(function (id) {
      return Demanda.doEnvelope(envVisitas, id, "visitas30d", ctxDemanda);
    })) };
    pulseStatus.metricas = { avaliacoes: Demanda.resumir(idsDemanda.map(function (id) {
      return Demanda.doEnvelope(envAval, id, "total", ctxDemanda);
    })) };
    return responderJson(res, 200, {
      mercadoLivre: { metricas: metricasMl },
      joomPulse: pulseStatus,
      joomPro: pro,
      visao: { disponivel: require("./nucleo/visao.js").disponivel() },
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
    if (req.method === "GET") {
      try { return responderJson(res, 200, lerRegras()); }
      catch (e) { return responderJson(res, 503, erroDeLeituraDaApi(e)); }
    }
    if (req.method === "POST") {
      var corpoRegras = [];
      req.on("data", function (p) { corpoRegras.push(p); });
      req.on("end", function () {
        try {
          responderJson(res, 200, gravarRegras(JSON.parse(Buffer.concat(corpoRegras).toString("utf8"))));
        } catch (e) {
          console.error("[erro regras]", e.message);
          responderJson(res, e.code === "CONFIG_ILEGIVEL" ? 503 : 400, e.code === "CONFIG_ILEGIVEL" ? erroDeLeituraDaApi(e) : { erro: e.message });
        }
      });
      return;
    }
  }

  /* memória de custos: GET devolve, POST grava e devolve o que valeu */
  if (req.url.split("?")[0] === "/api/custos") {
    if (req.method === "GET") {
      try { return responderJson(res, 200, lerCustos()); }
      catch (e) { return responderJson(res, 503, erroDeLeituraDaApi(e)); }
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
          responderJson(res, e.code === "CONFIG_ILEGIVEL" ? 503 : 400, e.code === "CONFIG_ILEGIVEL" ? erroDeLeituraDaApi(e) : { erro: e.message });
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
      try { return responderJson(res, 200, lerPesos()); }
      catch (e) { return responderJson(res, 503, erroDeLeituraDaApi(e)); }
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
          responderJson(res, e.code === "CONFIG_ILEGIVEL" ? 503 : 400, e.code === "CONFIG_ILEGIVEL" ? erroDeLeituraDaApi(e) : { erro: e.message });
        }
      });
      return;
    }
  }

  /* ── AS TAREFAS QUE O PAINEL PODE PEDIR ──
     Regra 8 do framework: na tela, tarefa é botão, não um comando para copiar.
     O servidor inicia o vigia fixo. Esta rota recebe apenas um id da lista
     fechada; nenhum comando ou argumento arbitrário vem do pedido HTTP.

     Então ele só GRAVA o pedido, e quem executa é o scripts/vigia.js, um
     processo à parte. O que chega pela rede é um `id` da lista fechada de
     nucleo/tarefas.js — nunca um comando, nunca um argumento. */
  if (req.url.split("?")[0] === "/api/tarefa") {
    var Tarefas = require("./nucleo/tarefas.js");

    if (req.method === "GET") {
      return responderJson(res, 200, {
        catalogo: Tarefas.catalogo(),
        pedido: Tarefas.pedidoAtual(),
        estado: Tarefas.estadoParaPainel(Tarefas.estadoAtual()),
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
          if (/^(conferir-ficha|refinar-visao)$/.test(pedido.id) && !require("./nucleo/visao.js").disponivel()) {
            return responderJson(res, 409, { erro: "A conferência por foto precisa do Claude Code instalado e conectado neste computador. Os produtos continuam não conferidos." });
          }
          var estado = Tarefas.estadoAtual();
          if (estado && estado.situacao === "rodando") {
            return responderJson(res, 409, {
              erro: "já tem uma tarefa rodando: " + (estado.titulo || estado.id),
              estado: Tarefas.estadoParaPainel(estado)
            });
          }
          /* Uma busca por vez — a MESMA trava que a linha de comando respeita,
             perguntada aqui só para o clique responder na hora em vez de a
             pessoa esperar o vigia recusar. Ele confere de novo antes de
             disparar; esta checagem é conforto, aquela é a garantia.
             As duas perguntam pelo caminho que CONFERE a identidade da
             conferência anotada (LUC-511): se a trava só vale por um número
             que hoje é de outro programa, o clique libera em vez de recusar
             por até 45 min. O veredito fica guardado por 30 s na trava
             (5 min quando a conferência demorou 5 s ou mais). */
          if (Tarefas.usaAEsteira(pedido.id) && require("./nucleo/trava.js").ocupadaConferida()) {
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
  if(req.method==="GET"&&req.url.split("?")[0]==="/api/conferencia-progresso")return responderJson(res,200,leituraConferencias);
  if (req.method === "GET" && req.url.split("?")[0] === "/api/conferencia") {
    try {
      var idConf = new URL(req.url, "http://x").searchParams.get("id");

      /* SEM id: a lista do que já foi conferido.
         Sem isto a conferência só se alcançava pelo histórico, e o histórico só
         tem os produtos PUBLICADOS — um produto cortado por pouca visita ou por
         margem some da tela levando junto a conferência dele, que é justamente
         onde se vê por que ele não deu certo. */
      if (!idConf) {
        var numeroLeitura=++sequenciaConferencias;
        leituraConferencias={rodando:true,lidos:0,total:null,etapa:"arquivos"};
        function informarLeitura(etapa,lidos,total){if(numeroLeitura===sequenciaConferencias)leituraConferencias={rodando:true,etapa:etapa,lidos:lidos,total:total};}
        /* O resumo de cada arquivo fica guardado enquanto o arquivo não muda:
           a lista relia e parseava ~31 MB a cada carga da página, e nesse
           tempo o servidor não atendia mais ninguém. As regras do resumo, e
           por que ele nunca serve dado velho, estão no próprio módulo. */
        require("./nucleo/lista-de-conferencias.js")
          .listar(path.join(RAIZ, "dados", "resultados"),function(lidos,total){informarLeitura("arquivos",lidos,total);})
          .then(async function (feitas) {
            var resumos = await require("./nucleo/banco.js").resumosDosSnapshots(feitas.map(function(c){return c.id;}),function(lidos,total){informarLeitura("placares",lidos,total);});
            if(numeroLeitura===sequenciaConferencias)leituraConferencias.rodando=false;
            responderJson(res, 200, { conferencias: ondeEstaCadaConferencia(feitas,resumos) });
          }).catch(function (e) { if(numeroLeitura===sequenciaConferencias)leituraConferencias.rodando=false;responderJson(res, 503, erroDeLeituraDaApi(e, "Não foi possível ler o histórico das conferências. Tente de novo.")); });
        return;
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
      try { snap = require("./nucleo/banco.js").snapshotDoProduto(idConf); }
      catch (e) { return responderJson(res,503,erroDeLeituraDaApi(e,"Não foi possível ler a conferência guardada. Recarregue para tentar de novo.")); }

      var pRes = path.join(RAIZ, "dados", "resultados", idConf + ".json");
      var temArquivo = fs.existsSync(pRes);
      /* O snapshot inicial não esconde os vereditos atuais do mesmo pedido.
         Snapshots concluídos e buscas de outro pedido continuam imutáveis. */
      if (snap && temArquivo) {
        var painelDaConferencia = lerDataJsDoPainel();
        if (snap.conferencia === "pendente" || (painelDaConferencia && painelDaConferencia.pedido === snap.pedido)) snap = null;
      }
      if (!snap && !temArquivo) {
        return responderJson(res, 404, { erro: "sem conferência nem busca arquivada para " + idConf });
      }

      /* Do snapshot, monta o mesmo formato do arquivo de trabalho, para o resto
         da rota não precisar saber de onde veio o dado. */
      var resConf = null;
      /* o snapshot guarda `fornecedores` (todos); as observações antigas
         guardavam `fornecedoresLista` na própria linha */
      var fornSnap = (snap && (snap.fornecedores || snap.fornecedoresLista)) || [];
      if (snap) {
        var doBanco = fornSnap.map(function (f, i) {
          return { indice: i, img: f.imagem, url: f.url,
            valorBanco: ContaDoProduto.custoDoFornecedor(f), quantidadeBanco: ContaDoProduto.quantidadeDoFornecedor(f),
            kitSuspeito: f.kitSuspeito || null, pesoDeclarado: f.pesoDeclarado || null, multiplicador: f.multiplicador,
            visaoMatch: f.visaoMatch, conferencia: f.conferencia, cortado: false };
        }).concat((snap.recusados || []).map(function (d, i) {
          /* índice deslocado para não colidir com o dos aprovados: aqui ele é
             só identidade de linha, não posição em resultados/ */
          return { indice: 1000 + i, img: d.imagem, url: d.url,
            valorBanco: ContaDoProduto.custoDoFornecedor(d), quantidadeBanco:ContaDoProduto.quantidadeDoFornecedor(d), kitSuspeito: d.kitSuspeito || null, pesoDeclarado: d.pesoDeclarado || null, multiplicador: d.multiplicador, visaoMatch: d.visaoMatch, conferencia: d.conferencia, cortado: false };
        }));
        resConf = {
          candidatos: doBanco,
          conferenciaFicha: {
            quando: snap.quando,
            modelo: null,
            exigencias: snap.exigencias || [],
            aprovados: doBanco.filter(function(c){return require("./nucleo/estrutura-da-conferencia.js").aprovado(c)===true;}).length,
            reprovados: doBanco.filter(function(c){return require("./nucleo/estrutura-da-conferencia.js").aprovado(c)===false;}).length
          },
          _fonte: "snapshot do histórico (" + String(snap.quando).slice(0, 10) + ")"
        };
      }
      if (!resConf) {
        if (!temArquivo) return responderJson(res, 404, { erro: "sem conferência para " + idConf });
        try {
          resConf = JSON.parse(fs.readFileSync(pRes, "utf8").replace(/^﻿/, ""));
          require("./nucleo/estrutura-da-conferencia.js").validarResultado(resConf);
        } catch(e) {return responderJson(res,503,{erro:"Não foi possível ler a conferência agora. Recarregue para tentar de novo."});}
        resConf._fonte = "conferência mais recente disponível deste anúncio (pode ser de outra busca)";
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
         A pergunta é "tem margem?", e margem precisa de venda. Ele vem do
         MESMO registro que o card mostra (ver registroDoCard), e a leitura
         dos campos é a do nucleo/conta-do-produto.js. */
      var doCard = registroDoCard(idConf, snap);
      var regConf = doCard.registro;
      var vendaDoCard = ContaDoProduto.venda(regConf);
      /* a foto do anúncio: a da busca de agora, a que o resultado guardou, ou
         a que a base guardou junto da medição — no Histórico, só a última existe */
      if (!fotoAlvo) fotoAlvo = resConf.fotoAlvo || (regConf && regConf.imagem) || null;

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
      var custosConf = Custos.lerCustos();
      var pesosConf = Custos.lerPesosInformados();

      var vendaConf = vendaDoCard.preco;
      /* os parâmetros pelo mesmo nucleo/conta-do-produto.js do card e do
         relatório: um caminho só para "medido, senão padrão" — e a comissão é a
         do registro do card, não a do comissoes.json da busca de agora */
      var cfgConf = ContaDoProduto.parametros(custosConf, ContaDoProduto.medidoDo(regConf, pesosConf[idConf])).cfg;
      function margemConf(custo, fornecedor) {
        if (ContaDoProduto.custoValido(custo) == null || !vendaConf) return null;
        if(fornecedor){
          /* Arquivo de trabalho ainda não passou pelas escolhas: a quantidade
             do anúncio precisa da mesma proteção que o fornecedor do card. */
          var kitConf=require("./scripts/kit-parser.js"),tituloConf=regConf&&regConf.nome;
          var ambigua=typeof kitConf.quantidadeAmbigua==="function"&&kitConf.quantidadeAmbigua(tituloConf);
          fornecedor=Object.assign({},fornecedor,{kitSuspeito:fornecedor.kitSuspeito||kitConf.unidadesPorVenda(tituloConf),
            quantidade:Object.assign({},fornecedor.quantidade,{aConfirmar:!!(ambigua||(fornecedor.quantidade&&fornecedor.quantidade.aConfirmar))})});
        }
        var cfgDoFornecedor = fornecedor ? ContaDoProduto.parametros(custosConf, ContaDoProduto.medidoDo(regConf, pesosConf[idConf], fornecedor)).cfg : cfgConf;
        try { return CalcConf.avaliar(vendaConf, custo, cfgDoFornecedor).margemContribuicaoPct; }
        catch (e) { return null; }
      }

      return responderJson(res, 200, {
        id: idConf,
        ficha: fichas[idConf] || null,
        fotoAlvo: fotoAlvo,
        conferencia: resConf.conferenciaFicha || null,
        nota: resConf._nota || null,
        _fonte: resConf._fonte || null,
        /* o produto que se vende: é contra isto que os 35 são medidos */
        produto: {
          nome: regConf ? regConf.nome || null : null,
          palavra: regConf ? regConf.palavra || null : null,
          categoria: regConf ? regConf.categoria || null : null,
          venda: vendaConf,
          /* de onde a venda saiu — "base" (a medição arquivada) ou "painel"
             (o card desta busca) — e, sem ela, por quê */
          vendaDe: regConf ? doCard.fonte : null,
          semVenda: vendaConf != null ? null
            : (doCard.motivo || "a busca não mediu o preço de venda deste anúncio")
        },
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
          var temCustoArquivado=Object.prototype.hasOwnProperty.call(c,"valorBanco");
          var custo = temCustoArquivado ? c.valorBanco
            : (medido != null ? medido : (c.precoVitrine != null ? c.precoVitrine : null));
          /* o produto cortado pela opção, pela medida ou pela foto não tem
             card, mas leva a lista dos que não serviram (montar-data.js,
             resumoDoCortado): o custo de cada um é o da conta da busca, não
             a mediana das opções (LUC-508) */
          var fornecedoresDoCard = regConf && regConf.custo ? (regConf.custo.fornecedores || []).concat(regConf.custo.descartados || [])
            : (regConf && Array.isArray(regConf.descartados) ? regConf.descartados : []);
          var unidadesDoCard = regConf && regConf.custo ? regConf.custo.unidadesPorVenda : (regConf && regConf.unidadesPorVenda);
          var chaveCandidato = idDoProduto(c.url);
          var fornecedorDoCard = chaveCandidato ? fornecedoresDoCard.filter(function (f) { return idDoProduto(f.url) === chaveCandidato; })[0] : null;
          var quantidade = c.quantidadeBanco || null;
          if (fornecedorDoCard) {
            custo = ContaDoProduto.custoDoFornecedor(fornecedorDoCard, unidadesDoCard);
            quantidade = ContaDoProduto.quantidadeDoFornecedor(fornecedorDoCard);
          } else if (!temCustoArquivado) {
            var KitConf = require("./nucleo/kit.js");
            var entregaConf = ContaDoProduto.custoDeEntrega(custo, KitConf.unidadesPorVenda(regConf && regConf.nome), null, KitConf.quantidadeAmbigua(regConf && regConf.nome));
            custo = entregaConf.custo;
            quantidade = entregaConf;
          }
          var fornecedorDaMargem=Object.assign({},fornecedorDoCard||c,{quantidade:quantidade||c.quantidade||null});
          /* FORNECEDOR QUE A CONTA RECUSOU (LUC-508, revisão r2). O descartado
             pela opção de compra (a leitura do nome disse que nenhuma opção é
             o produto, ou não deu para decidir) ou pela medida (só tem outra
             medida) carrega o preço da opção RECUSADA. Esse número não é o
             custo do produto: mostrar margem sobre ele repetia, nesta tela, o
             defeito de 11/11 (a esponja de R$ 18,33 com margem de escova). O
             custo fica à vista, sem margem, e com o motivo. */
          var vcDoCard = fornecedorDoCard && fornecedorDoCard.varianteConferida;
          var mdDoCard = fornecedorDoCard && fornecedorDoCard.medida;
          var recusadoPelaConta = !!((vcDoCard && (vcDoCard.status === "duvida" || vcDoCard.status === "nenhuma")) ||
            (mdDoCard && (mdDoCard.status === "outra" || mdDoCard.status === "sem-preco")));
          var foraDaConta = recusadoPelaConta
            ? (fornecedorDoCard.motivo || (vcDoCard && vcDoCard.motivo) || (mdDoCard && mdDoCard.motivo) || "a conta da busca tirou este fornecedor")
            : null;
          return {
            indice: idx,
            imagem: c.img || null,
            /* link JÁ montado pelo núcleo, com a marca de parceria. O painel
               nunca constrói host de Joom — é o que a trava de CI garante. */
            url: c.url ? require("./nucleo/links.js").joompro(c.url, idConf) : null,
            precoVitrine: c.precoVitrine != null ? c.precoVitrine : null,
            custo: custo,
            custoOrigem: foraDaConta ? "de uma opção que saiu da conta — não confirmada como o custo do produto"
              : fornecedorDoCard ? (regConf.custo ? "da venda no card" : "da conta da busca (produto fora do painel)") : temCustoArquivado ? "arquivado"
              : (medido != null ? "medido" : (c.precoVitrine != null ? "vitrine" : null)),
            margemPct: foraDaConta ? null : margemConf(custo, fornecedorDaMargem),
            foraDaConta: foraDaConta,
            quantidadeAConfirmar: quantidade && quantidade.aConfirmar || null,
            cortado: !!c.cortado,
            aprovado: require("./nucleo/estrutura-da-conferencia.js").aprovado(c),
            veredito: c.conferencia || null
          };
        })
      });
    } catch (e) {
      console.error("[erro conferencia]", e.message);
      return responderJson(res, 503, erroDeLeituraDaApi(e, "Não foi possível abrir a conferência agora. Tente novamente."));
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
          /* Ausência legítima retorna null; snapshot ilegível deve chegar ao
             erro da rota, sem apresentar o destaque como detalhe completo. */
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
        return p;
      });

      return responderJson(res, 200, { quando: qBusca, produtos: lista });
    } catch (e) {
      console.error("[erro base/busca]", e.message);
      return responderJson(res, 503, erroDeLeituraDaApi(e, "Não foi possível ler os detalhes desta busca. Recarregue para tentar de novo."));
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
        var respostaEx = { ok: true, registro: reg, resumo: null };
        try { respostaEx.resumo = banco.resumo(); }
        catch (e) { respostaEx.aviso = erroDeLeituraDaApi(e, "A alteração foi salva, mas não foi possível atualizar o resumo do histórico."); }
        return responderJson(res, 200, respostaEx);
      } catch (e) {
        return responderJson(res, 400, erroDeLeituraDaApi(e, "Não foi possível salvar a alteração no histórico. Confira os dados e tente novamente."));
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
          tarefa: Pedido.tarefaDe(pedido)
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
  /* a porta que o sistema DEU, não a pedida: com PORTA=0 são números
     diferentes, e quem subiu este processo lê a porta desta linha */
  console.log("IAnalytic em http://" + HOST + ":" + this.address().port);
  iniciarVigia();
  Regras.garantir(function (linha) { console.log(linha); });
  Custos.garantir(function (linha) { console.log(linha); });
  /* os limiares do Pulse Index: ninguém grava neles pelo painel, mas o arquivo
     de quem opera nasce aqui também — é ao subir o painel que o ajuste deixado
     no padrão por um `git stash pop` volta para o arquivo certo */
  require("./nucleo/config.js").par("pre-analise").garantir(function (linha) { console.log(linha); },
    "[pre-analise]", "no arquivo — são os limiares e os pesos do Pulse Index");
  console.log("Pedidos gravados em " + path.relative(RAIZ, PASTA_PEDIDOS) + "/");
});

/* O servidor acompanha o executor da pasta; os lançadores abrem o servidor. */
var vigiaDoServidor;
var encerrandoServidor = false;
function iniciarVigia() {
  if (process.env.JOOM_SEM_VIGIA === "1") return;
  if (require("./nucleo/tarefas.js").saudeDoVigia().dePe) {
    /* Outro executor já atende esta pasta: acompanhe o posto sem criar processos. */
    setTimeout(iniciarVigia, 5000);
    return;
  }
  vigiaDoServidor = require("child_process").spawn(process.execPath,
    [path.join(RAIZ, "scripts", "vigia.js")],
    { cwd: RAIZ, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
      detached: process.platform === "win32" });
  vigiaDoServidor.on("error", function (e) { console.error("Vigia: " + e.message); });
  vigiaDoServidor.on("exit", function () {
    if (!encerrandoServidor) setTimeout(iniciarVigia, 5000);
  });
}
process.on("exit", function () {
  encerrandoServidor = true;
  if (vigiaDoServidor && vigiaDoServidor.connected) vigiaDoServidor.disconnect();
});
["SIGINT", "SIGTERM"].forEach(function (sinal) {
  process.on(sinal, function () { process.exit(0); });
});
