/* ============================================================
   tarefas.js — o que o painel pode mandar executar, e nada além disso

   POR QUE ISTO EXISTE
   Regra 8 do framework: na tela, tarefa é BOTÃO, nunca um comando para a
   pessoa copiar. Quem usa o painel não abre terminal — e o painel que sabe
   explicar uma tarefa tem de saber executá-la.

   O `server.js` grava o pedido e inicia o vigia fixo. Só o vigia executa
   os comandos desta lista. Este módulo é o contrato entre os dois lados:

       o painel  →  POST /api/tarefa {id}   →  server grava o PEDIDO
       o vigia   →  lê o pedido, executa, escreve o ESTADO
       o painel  →  GET /api/tarefa         →  mostra o andamento

   A LISTA É FECHADA, e é isso que torna a ponte segura. O que chega pela rede
   é um `id` desta tabela — nunca um comando, nunca um argumento. Uma rota que
   recebesse "o que rodar" seria execução remota de código na máquina de quem
   usa o painel, mesmo escutando só em 127.0.0.1.

   O QUE NÃO ENTRA AQUI
   Tarefa que só termina com alguém digitando no terminal não entra no vigia:
   ficaria rodando para sempre sem teclado. A trava testar-tarefas lê os scripts
   alcançados por cada tarefa e reprova readline ou process.stdin. Uma fixture
   interativa comprova que esse detector funciona.

   A BUSCA ENTROU EM 26/08/2026
   Ela mexe em estado GLOBAL da máquina — fila, pedido ativo, progresso — e por
   isso ficou de fora até aqui: faltava o vigia saber recusar a segunda com a
   mesma clareza que a linha de comando recusa. Agora sabe. `usaAEsteira` faz o
   vigia e a rota consultarem `nucleo/trava.js` antes de começar, que é a mesma
   trava que o `esteira.js` respeita — uma regra só, dois caminhos até ela.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
/* JOOM_TAREFAS_DIR existe pelo mesmo motivo que JOOM_PEDIDOS_DIR: para uma
   trava poder exercitar a ponte sem disputar o pedido com um vigia de verdade
   que esteja no ar na mesma máquina. */
var PASTA = process.env.JOOM_TAREFAS_DIR || path.join(RAIZ, "dados", "tarefas");
var PEDIDO = path.join(PASTA, "pedido.json");
var ESTADO = path.join(PASTA, "estado.json");

/* Cada tarefa é um comando FIXO. `precisa` é o que a pessoa tem de saber antes
   de clicar — o painel mostra isso no botão, não depois do prejuízo. */
var TAREFAS = {
  "refinar-visao": {
    titulo: "Conferir as fotos",
    comando: ["scripts/refinar-visao.js", "--todos"],
    precisa: "consome o uso pago da sua conta do Claude (assinatura ou créditos de API) — o tempo varia conforme a quantidade de produtos e fornecedores e a disponibilidade do Claude",
    /* escreve resultados/ e re-monta o data.js: com uma busca rodando, o
       vigia e a rota recusam, e o script toma a trava (ver conferir-ficha) */
    usaAEsteira: true,
    /* o script remonta o data.js sozinho no fim; o painel recarrega e mostra */
    remontaOPainel: true
  },

  /* SEM TERMO NO ARGUMENTO, de propósito: o `buscar.js` lê a palavra-chave do
     pedido que o painel acabou de gravar em `dados/pedidos/ULTIMO.json`. É o
     que mantém a lista fechada de pé mesmo agora que a tela dispara a busca —
     o que trafega continua sendo um id daqui, e a palavra que a pessoa digitou
     chega pelo caminho que já existia.

     Duas entradas em vez de uma com argumento pelo mesmo motivo: pedido de
     palavra e pedido de foto rodam scripts diferentes, e a tela escolhe entre
     dois ids — nunca monta uma linha de comando. */
  "buscar": {
    titulo: "Iniciar a busca",
    comando: ["scripts/buscar.js"],
    precisa: "sai atrás dos dados na internet e leva vários minutos",
    usaAEsteira: true,
    remontaOPainel: true
  },
  "buscar-foto": {
    titulo: "Iniciar a busca pela foto",
    comando: ["scripts/modo-foto.js"],
    precisa: "sai atrás dos dados na internet e leva vários minutos",
    usaAEsteira: true,
    remontaOPainel: true
  },

  /* A CONFERÊNCIA POR FICHA — o caminho PADRÃO, e o último a virar botão.
     A tela da conferência terminava mandando digitar
     `node scripts/conferir-ficha.js <MLB…>`, e foi a segunda receita de
     terminal que dois testadores encontraram em 27/08/2026. A primeira (a
     remontagem) virou botão junto; esta demorou porque o script aceita ids —
     e a lista fechada não passa argumento.

     Só que ela não precisa: SEM id nenhum, o conferir-ficha confere todos os
     produtos da busca que está no painel. É o mesmo desenho do `buscar`, que
     lê a palavra do pedido em disco em vez de receber na linha de comando. O
     que trafega continua sendo um id daqui.

     E ele é o caminho padrão desde que substituiu o refino binário — o método
     antigo reprovava 35 de 35 candidatos onde a ficha aprovou 4, nos mesmos
     candidatos. O botão que já existia ("Conferir as fotos") roda o ANTIGO;
     este roda o que a esteira usa hoje. */
  /* 02/10/2026 (T28): "todos os produtos da busca" era mais do que o botão
     prometia — sem ids, a conferência passava por todas as fichas em disco.
     Agora, sem ids, ela confere os produtos do painel ainda sem veredito, a
     MESMA conta do número do botão (nucleo/a-conferir.js). E ela usa o estado
     único da esteira (escreve resultados/ e re-monta o data.js): o vigia e a
     rota recusam o clique com uma busca rodando, e o script toma a trava. */
  "conferir-ficha": {
    titulo: "Conferir a identidade dos fornecedores",
    comando: ["scripts/conferir-ficha.js"],
    precisa: "monta a ficha de cada produto, mede os candidatos contra ela e lê o nome das opções de compra dos aprovados — consome o uso pago da sua conta do Claude (assinatura ou créditos de API) e pode levar alguns minutos por produto",
    usaAEsteira: true,
    remontaOPainel: true
  },

  /* REMONTAR ENTROU EM 27/08/2026, pelo mesmo motivo das conexões.
     A aba Regras da busca terminava mandando copiar `node scripts/montar-data.js`
     — e mandava para quem acabou de mexer num corte, que é a pessoa com menos
     motivo para abrir um terminal. Um usuário novo rodou e recebeu um stack
     trace do Node (o montar-data.js não tinha o que remontar numa instalação
     nova). Duas falhas no mesmo lugar: a receita e o prato.

     É a tarefa mais barata da lista: não sai à internet, não gasta crédito
     nenhum, e refaz o painel a partir do que JÁ está medido em disco. Por
     isso o `precisa` diz o que ela NÃO custa — o silêncio ali faria a pessoa
     supor o preço da busca. */
  "remontar": {
    usaAEsteira: true,
    titulo: "Aplicar aos cards que já estão na tela",
    comando: ["scripts/montar-data.js"],
    precisa: "refaz o painel com o que já foi medido, em segundos — não busca nada na internet e não gasta crédito",
    remontaOPainel: true
  },

  /* AS CONEXÕES ENTRARAM EM 27/08/2026.
     A aba Conexões e o portão de pré-voo eram os dois últimos lugares do
     painel que mandavam copiar `node scripts/…` — e são justamente os que
     aparecem para quem ACABOU de instalar, antes de existir qualquer busca.
     Quem chega ali é quem tem menos motivo para abrir um terminal.

     Os dois logins podem virar botão porque não terminam no teclado: o script
     abre uma janela do navegador, espera até 15 min, detecta a sessão sozinho
     e sai. Pelo vigia isso funciona inteiro — o processo termina por conta
     própria, com código 0, e o estado vira "pronto".

     E o `precisa` aqui não é preço em crédito, é aviso de que ALGO VAI ABRIR
     na frente da pessoa e esperar por ela. Botão que abre janela sem avisar
     assusta tanto quanto botão que gasta dinheiro sem avisar. */
  "conectar-joompro": {
    titulo: "Entrar na JoomPro",
    comando: ["scripts/conectar-joompro.js", "--login"],
    precisa: "abre uma janela do navegador na JoomPro para você entrar com e-mail e senha; a janela fecha sozinha quando o login termina"
  },
  /* Sem --login: só relê os cookies do perfil que já logou. É o conserto de
     "a sessão tem mais de 7 dias" — não abre janela nenhuma, e por isso tem
     um aviso diferente. Duas entradas em vez de uma com argumento pelo mesmo
     motivo das duas buscas: a tela escolhe entre dois ids, nunca monta uma
     linha de comando. */
  "renovar-joompro": {
    titulo: "Renovar a sessão da JoomPro",
    comando: ["scripts/conectar-joompro.js"],
    precisa: "relê o login que já está no navegador do projeto; não abre janela e não pede nada de você"
  },
  "conectar-joompulse": {
    titulo: "Entrar na Joom Pulse",
    comando: ["scripts/conectar-joompulse.js", "--login"],
    precisa: "abre uma janela do navegador na Joom Pulse para você entrar com e-mail e senha; a janela fecha sozinha quando o login termina"
  }
};

function garantirPasta() {
  if (!fs.existsSync(PASTA)) fs.mkdirSync(PASTA, { recursive: true });
}

function lerJson(arquivo) {
  try { return JSON.parse(fs.readFileSync(arquivo, "utf8").replace(/^﻿/, "")); }
  catch (e) { return null; }
}

function existe(id) {
  return Object.prototype.hasOwnProperty.call(TAREFAS, id);
}

function descrever(id) {
  var t = TAREFAS[id];
  if (!t) return null;
  return {
    id: id, titulo: t.titulo, precisa: t.precisa,
    remontaOPainel: !!t.remontaOPainel,
    usaAEsteira: !!t.usaAEsteira
  };
}

/* Quem pergunta isto pergunta a mesma coisa: "preciso conferir a trava antes?".
   Mora aqui para o vigia e a rota não manterem cada um a sua lista de quais
   tarefas rodam a esteira — duas listas divergem no dia em que entrar a
   terceira. */
function usaAEsteira(id) {
  return !!(TAREFAS[id] && TAREFAS[id].usaAEsteira);
}

function catalogo() {
  return Object.keys(TAREFAS).map(descrever);
}

/* O pedido é um arquivo, não uma fila: o painel manda UMA tarefa por vez e o
   vigia responde por ela. Duas ao mesmo tempo seriam duas esteiras — o erro
   que o projeto já conhece. */
function pedir(id) {
  if (!existe(id)) throw new Error("tarefa desconhecida: " + id);
  garantirPasta();
  var pedido = { id: id, pedidoEm: new Date().toISOString() };
  fs.writeFileSync(PEDIDO, JSON.stringify(pedido, null, 2) + "\n", "utf8");
  return pedido;
}

function pedidoAtual() {
  return lerJson(PEDIDO);
}

/* estado: { id, situacao: "rodando"|"pronto"|"erro"|"parado", desde, ate,
             mensagem, linhas: [as últimas do log] } */
function gravarEstado(estado) {
  garantirPasta();
  fs.writeFileSync(ESTADO, JSON.stringify(estado, null, 2) + "\n", "utf8");
  return estado;
}

/* Um aviso no log não prova a causa da interrupção. Conserva o resultado da
   tarefa e remete o diagnóstico completo ao agente, sem comandos na tela. */
function estadoParaPainel(estado) {
  if (!estado) return estado;
  var texto = (estado.linhas || []).join("\n");
  var arquivo = texto.match(/Não foi possível ler ((?:config|dados\/base)\/[A-Za-z0-9_./-]+)/);
  if (!arquivo) return estado;
  var resultado = estado.situacao === "erro"
    ? "A tarefa foi interrompida. Peça ao agente para conferir a causa no registro completo antes de repetir."
    : estado.mensagem || "";
  return Object.assign({}, estado, {
    mensagem: resultado + " Há um aviso no registro: não foi possível ler " + arquivo[1].replace(/\.$/, "") + ". Peça ao agente para conferir o acesso ou corrigir o arquivo, preservando seus dados.",
    linhas: []
  });
}

/* Depois disto, "rodando" deixa de ser acreditado. A tarefa mais cara da lista
   leva ~40 s por produto; uma hora cobre uma busca inteira com folga, e o que
   passa disso não está rodando — está perdido, porque o processo morreu sem
   escrever o fim. Sem este teto, um vigia morto no meio tranca o botão para
   sempre: a rota recusa com 409 e a tela não tem como sair disso. */
var RODANDO_DEMAIS_MS = 60 * 60 * 1000;

function estadoAtual() {
  var e = lerJson(ESTADO);
  if (!e || e.situacao !== "rodando") return e;
  var desde = Date.parse(e.desde || "");

  /* SEM HORA DE INÍCIO, O TETO NUNCA SE APLICAVA.
     `Date.parse("")` é NaN, e `!NaN` é true — então um estado "rodando" sem
     `desde` (ou com data ilegível) voltava intacto e o botão ficava trancado
     para sempre: a rota recusa com 409 e a tela não tem como sair disso. É o
     oposto do que o comentário acima promete, e foi achado na auditoria de
     27/08.

     Sem hora não dá para saber se faz uma hora ou um minuto — e entre trancar
     para sempre e deixar pedir de novo, a segunda é a escolha certa: pedir de
     novo é seguro (nada é gravado pela metade), e trancar não tem saída sem
     apagar arquivo na mão. */
  if (!desde) {
    return {
      id: e.id, titulo: e.titulo, situacao: "erro", desde: e.desde || null, ate: null,
      mensagem: (e.titulo || e.id) + " ficou marcada como em andamento sem hora de início — " +
        "não dá para saber se ainda roda. Pedir de novo é seguro.",
      linhas: e.linhas || []
    };
  }

  if ((Date.now() - desde) < RODANDO_DEMAIS_MS) return e;
  return {
    id: e.id, titulo: e.titulo, situacao: "erro", desde: e.desde, ate: e.desde,
    mensagem: (e.titulo || e.id) + " começou há mais de uma hora e não terminou — quem executava sumiu",
    linhas: e.linhas || []
  };
}

/* ── O VIGIA ESTÁ DE PÉ? ──

   Esta pergunta mora aqui, e não no vigia.js, porque QUEM PERGUNTA é o outro
   lado: o servidor, para a tela poder dizer "ninguém vai pegar este pedido"
   ANTES de o clique sumir no silêncio. O vigia usa a mesma função para decidir
   se assume o posto — uma regra só, dois leitores.

   O arquivo de ponto (`vigia.pid`) traz pid, marca e batimento. Processo vivo
   NÃO é laço vivo: um vigia com o event loop travado continua existindo para o
   sistema operacional, e é por isso que a resposta olha a hora do último
   batimento, não a existência do número.

   Um minuto para bater, três para desconfiar: folga para a máquina engasgar
   num passo pesado sem que ninguém seja declarado morto por isso. */
var BATIMENTO_MS = 60 * 1000;
var SEM_BATIMENTO_MS = 3 * BATIMENTO_MS;
var ARQUIVO_PONTO = path.join(PASTA, "vigia.pid");

function processoVivo(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

/* Aceita o formato antigo (só o número) para não atropelar um vigia de versão
   anterior que esteja no ar. Ele não bate ponto, então em três minutos aparece
   como sem batimento — e o desfecho é o certo: quem não bate não está olhando
   o pedido. */
function lerPonto() {
  try {
    var cru = fs.readFileSync(ARQUIVO_PONTO, "utf8").trim();
    if (!cru) return null;
    if (/^\d+$/.test(cru)) return { pid: parseInt(cru, 10), marca: null, batimento: null };
    var j = JSON.parse(cru);
    return j && j.pid ? j : null;
  } catch (e) { return null; }
}

/* { dePe, pid, desde, batimento, motivo } — `motivo` é o que a tela mostra
   quando dePe é false, e cada valor tem conserto diferente. */
function saudeDoVigia() {
  var d = lerPonto();
  if (!d) {
    return { dePe: false, pid: null, desde: null, batimento: null,
      motivo: "nenhum vigia assumiu esta pasta" };
  }
  if (!processoVivo(d.pid)) {
    return { dePe: false, pid: d.pid, desde: d.desde || null, batimento: d.batimento || null,
      motivo: "o vigia saiu e deixou o posto marcado" };
  }
  var bateu = d.batimento ? Date.parse(d.batimento) : 0;
  if (!bateu) {
    return { dePe: false, pid: d.pid, desde: d.desde || null, batimento: null,
      motivo: "o vigia no ar é de uma versão que não bate ponto" };
  }
  var parado = Date.now() - bateu;
  if (parado > SEM_BATIMENTO_MS) {
    return { dePe: false, pid: d.pid, desde: d.desde || null, batimento: d.batimento,
      motivo: "o vigia está vivo mas não bate ponto há " +
        Math.round(parado / 60000) + " min — o laço dele travou" };
  }
  return { dePe: true, pid: d.pid, desde: d.desde || null, batimento: d.batimento, motivo: null };
}

/* O comando só sai daqui — quem executa não monta linha de comando. */
function comandoDe(id) {
  var t = TAREFAS[id];
  if (!t) return null;
  return t.comando.map(function (parte) {
    return /^scripts[\/\\]/.test(parte) ? path.join(RAIZ, parte) : parte;
  });
}

module.exports = {
  PASTA: PASTA,
  ARQUIVO_PEDIDO: PEDIDO,
  ARQUIVO_ESTADO: ESTADO,
  existe: existe,
  usaAEsteira: usaAEsteira,
  descrever: descrever,
  catalogo: catalogo,
  pedir: pedir,
  pedidoAtual: pedidoAtual,
  gravarEstado: gravarEstado,
  estadoAtual: estadoAtual,
  estadoParaPainel: estadoParaPainel,
  ARQUIVO_PONTO: ARQUIVO_PONTO,
  BATIMENTO_MS: BATIMENTO_MS,
  SEM_BATIMENTO_MS: SEM_BATIMENTO_MS,
  lerPonto: lerPonto,
  saudeDoVigia: saudeDoVigia,
  comandoDe: comandoDe
};
