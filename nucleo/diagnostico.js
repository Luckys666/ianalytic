/* nucleo/diagnostico.js — por que a busca parou, e o que resolve
 *
 * POR QUE ISTO EXISTE
 * Quando um passo da esteira morre, o que sobra é um texto de erro no log de um
 * processo que já saiu. Quem está olhando o painel vê "parou no meio (código
 * 1)" e as últimas linhas — e precisa ler saída de programa para descobrir se o
 * conserto é fazer login, esperar dois minutos, ou nada disso.
 *
 * Este módulo é a tabela que traduz sintoma em conserto. Ela nasceu MEDIDA, não
 * imaginada: cada entrada abaixo veio de uma parada real deste projeto, e o
 * campo `visto` diz quando. Sintoma que ninguém viu acontecer não entra aqui —
 * uma tabela cheia de casos hipotéticos classifica errado com confiança, que é
 * pior que não classificar.
 *
 * O QUE ELE NÃO FAZ
 * Não conserta nada e não decide nada. Ele responde três perguntas sobre um
 * texto de erro:
 *
 *     que parada é essa?      → `id` e `resumo`
 *     quem resolve?           → `quem`: "sozinho" | "pessoa" | "ninguem"
 *     como?                   → `conserto` (comando ou ação) e `tarefa` (id da
 *                                lista fechada, quando a tela puder oferecer
 *                                um botão — regra 8)
 *
 * "sozinho" quer dizer que repetir o passo, possivelmente depois de esperar ou
 * de instalar algo, tem chance real de resolver — e que fazer isso não gasta
 * dinheiro nem muda nada fora da máquina. Uma parada que exige credencial nunca
 * é "sozinho": credencial passa pelas mãos do dono, e é isso que separa um
 * destravador de um programa que faz login por você.
 *
 * A ORDEM DAS ENTRADAS IMPORTA: a primeira que casar é a resposta. As mais
 * específicas vêm antes das genéricas, senão "HTTP 500" engole "Cube não
 * encontrado", que é um defeito de código com cara de instabilidade.
 */

/* Cada entrada:
     id       nome curto e estável — é por ele que o vigia e a tela se entendem
     casa     o que procurar no texto do erro
     resumo   uma frase, em português, para quem não vai ler o log
     quem     "sozinho" | "pessoa" | "ninguem"
     conserto o comando ou a ação que resolve
     tarefa   id de nucleo/tarefas.js, quando a tela puder virar botão
     esperaMs quanto esperar antes de repetir (só para quem === "sozinho")
     visto    quando esta parada aconteceu de verdade — a procedência da linha */
var PARADAS = [
  {
    id: "sessao-pulse-ausente",
    casa: /sem scripts[\/\\]sessao-pulse\.json/i,
    resumo: "falta a sessão da Joom Pulse — ela é quem responde pela busca por foto e pelo cubo",
    quem: "pessoa",
    conserto: "node scripts/conectar-joompulse.js --login",
    visto: "26/08/2026 — a primeira busca por foto do Lucas morreu aqui"
  },
  {
    id: "sessao-pulse-caiu",
    casa: /sess[ãa]o da Joom Pulse caiu|auth\.no_token_in_header/i,
    resumo: "a sessão da Joom Pulse venceu",
    quem: "pessoa",
    conserto: "node scripts/conectar-joompulse.js --login",
    visto: "27/08/2026 — medido contra a API: sem cookie o servidor responde 401"
  },
  {
    id: "sessao-joompro-caiu",
    casa: /sess[ãa]o CAIU|sem scripts[\/\\]sessao\.json|conectar-joompro\.js --login/i,
    resumo: "a sessão da JoomPro venceu — sem ela não há custo de importação",
    quem: "pessoa",
    conserto: "node scripts/conectar-joompro.js --login",
    visto: "11/08/2026 — uma busca inteira parou com o Chrome logado na aba do lado"
  },
  {
    id: "token-mcp-sem-renovacao",
    casa: /renova[çc][ãa]o do token falhou|MCP joompulse recusou o token/i,
    resumo: "o registro descreve uma conexão antiga da Joom Pulse que precisa ser refeita no IAnalytic",
    quem: "pessoa",
    conserto: "rode node scripts/conectar-joompulse.js --login para conectar a Joom Pulse pelo IAnalytic",
    visto: "27/08/2026 — três paradas numa noite; o cofre do Claude Code não guarda refreshToken"
  },
  {
    /* ANTES do HTTP 500 genérico: um cubo com nome errado responde 500, e
       tratar isso como instabilidade faria o destravador repetir para sempre
       um passo que nunca vai passar. */
    id: "cubo-desconhecido",
    casa: /Cube '[^']+' not found|Cube "[^"]+" not found/i,
    resumo: "a consulta pede um cubo que esta porta da Joom Pulse não conhece",
    quem: "ninguem",
    conserto: "é defeito de código: acrescente o nome à tabela NOME_NO_DASHBOARD " +
      "em nucleo/pulse-cubo.js",
    visto: "27/08/2026 — MlbShopCategory no MCP é MlbCategoryShop no dashboard"
  },
  {
    id: "dependencia-faltando",
    casa: /MODULE_NOT_FOUND|Cannot find module/i,
    resumo: "faltam as dependências desta cópia do projeto",
    quem: "sozinho",
    conserto: "npm install",
    esperaMs: 0,
    visto: "20/08/2026 — clone recém-feito estourava antes do primeiro passo"
  },
  {
    id: "pediu-rapido-demais",
    /* COM CONTEXTO DE HTTP, e não o número solto: a entrada aqui são as 12
       últimas linhas do log, cheias de preço, contagem e id. Medido na
       auditoria de 27/08: "venda: menor R$ 429.90" era classificado como
       limite de taxa, e "403 produtos na categoria" como recusa por carga —
       os dois com `quem: "sozinho"`, mandando um destravador repetir para
       sempre um passo que nunca ia passar. */
    casa: /(?:HTTP|status|c[óo]digo|code)\s*:?\s*429\b(?!\.\d)|:\s*429\b(?!\.\d)|\b429\s+too many|too many requests/i,
    resumo: "a JoomPro recusou por excesso de pedidos — é limite de taxa, não erro",
    quem: "sozinho",
    conserto: "esperar e repetir com menos canais em paralelo (JOOM_POOL menor)",
    esperaMs: 60000,
    visto: "20/07/2026 — o upload devolve 429 a partir de 4 em paralelo, por sessão"
  },
  {
    id: "recusado-pela-carga",
    casa: /(?:HTTP|status|c[óo]digo|code)\s*:?\s*403\b(?!\.\d)|:\s*403\b(?!\.\d)|\b403\s+forbidden|forbidden/i,
    resumo: "a JoomPro recusou o pedido — costuma ser carga, e passa sozinho",
    quem: "sozinho",
    conserto: "esperar e repetir",
    esperaMs: 120000,
    visto: "a busca \"ferramenta\" gerou 24% de 403 quando saturou"
  },
  {
    id: "rede-caiu",
    casa: /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|network|fetch failed|timeout/i,
    resumo: "a rede falhou no meio do caminho",
    quem: "sozinho",
    conserto: "repetir o passo",
    esperaMs: 30000,
    visto: "as buscas longas atravessam dezenas de minutos de rede"
  },
  {
    /* Depois de tudo que é específico: 5xx solto é instabilidade do outro lado,
       e repetir é a resposta certa — desde que já se tenha descartado o cubo
       desconhecido, que também responde 500. */
    id: "servidor-instavel",
    casa: /(?:HTTP|status|c[óo]digo|code)\s*:?\s*5\d\d\b(?!\.\d)|:\s*5\d\d\b(?!\.\d)|internal server error|bad gateway|service unavailable/i,
    resumo: "o servidor do outro lado respondeu com erro — costuma ser passageiro",
    quem: "sozinho",
    conserto: "esperar e repetir",
    esperaMs: 60000,
    visto: "27/08/2026 — HTTP 500 do cubo durante a troca de porta"
  },
  {
    /* Não é falha: é a trava fazendo o que deve. Entra na tabela para o
       destravador NÃO tratar como problema e não repetir por cima. */
    id: "outra-busca-rodando",
    casa: /J[áa] existe uma busca em andamento/i,
    resumo: "já tem uma busca rodando — esta esperou a vez, e isso é o certo",
    quem: "ninguem",
    conserto: "esperar a primeira terminar; uma por vez é regra da casa",
    visto: "26/08/2026 — a trava passou a valer também para o botão do painel"
  },
  {
    id: "interrompido",
    casa: /ficou pela metade|processo que a executava|foi interrompida ao encerrar o painel|SIGTERM|SIGINT/i,
    resumo: "a tarefa foi encerrada antes de terminar",
    quem: "pessoa",
    conserto: "confira no painel o andamento e os avisos da tarefa antes de repetir; podem existir dados parciais",
    esperaMs: 0,
    visto: "26/08/2026 — máquina desligada e janela fechada no meio"
  }
];

/* O texto de erro chega de lugares diferentes: a mensagem do estado, as últimas
   linhas do log, ou os dois. Juntar tudo num texto só antes de procurar evita
   que a resposta dependa de onde o sintoma caiu. */
function textoDe(erro) {
  if (!erro) return "";
  if (typeof erro === "string") return erro;
  var partes = [];
  if (erro.mensagem) partes.push(String(erro.mensagem));
  if (erro.message) partes.push(String(erro.message));
  if (Array.isArray(erro.linhas)) partes.push(erro.linhas.join("\n"));
  return partes.join("\n");
}

/* A resposta para quem não sabe o que é: nem toda parada tem entrada na tabela,
   e inventar uma classificação seria pior que admitir. */
/* MESMA FORMA DOS OUTROS, e não um objeto menor: o caminho casado devolve
   `esperaMs` e `tarefa`, e sem eles aqui um `setTimeout(fn, undefined)` do
   outro lado dispara na hora em vez de esperar. Achado na auditoria de
   27/08 — duas formas de retorno na mesma função é um contrato quebrado que
   só aparece em quem consome. */
var DESCONHECIDA = {
  id: "desconhecida",
  resumo: "a busca parou por um motivo que este projeto ainda não catalogou",
  quem: "ninguem",
  conserto: "as últimas linhas do log dizem o que aconteceu",
  tarefa: null,
  esperaMs: 0,
  visto: null
};

function diagnosticar(erro) {
  var texto = textoDe(erro);
  if (!texto.trim()) return Object.assign({}, DESCONHECIDA);

  /* O estado explícito de encerramento prevalece sobre sintomas antigos do
     log: repetir sozinho poderia misturar dados de uma tarefa interrompida. */
  var mensagem = typeof erro === "string" ? erro : textoDe({ mensagem: erro.mensagem, message: erro.message });
  var interrompida = PARADAS.some(function (p) {
    return p.id === "interrompido" && p.casa.test(mensagem);
  });
  for (var i = 0; i < PARADAS.length; i++) {
    if (PARADAS[i].casa.test(texto) && (!interrompida || PARADAS[i].id === "interrompido")) {
      var p = PARADAS[i];
      return {
        id: p.id,
        resumo: p.resumo,
        quem: p.quem,
        conserto: p.conserto,
        tarefa: p.tarefa || null,
        esperaMs: p.esperaMs || 0,
        visto: p.visto
      };
    }
  }
  return Object.assign({}, DESCONHECIDA);
}

/* Açúcar para quem só quer saber se vale repetir. Existe para o vigia não
   espalhar comparações de string com "sozinho" pelo código. */
function daParaTentarSozinho(erro) {
  return diagnosticar(erro).quem === "sozinho";
}

module.exports = {
  PARADAS: PARADAS,
  diagnosticar: diagnosticar,
  daParaTentarSozinho: daParaTentarSozinho,
  textoDe: textoDe
};
