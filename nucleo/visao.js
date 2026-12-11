/* ============================================================
   nucleo/visao.js — a chamada ao modelo que olha as fotos

   POR QUE ESTE MÓDULO EXISTE
   A mesma função `runClaude` estava copiada em três scripts —
   `ficha-produto.js`, `conferir-candidatos.js` e `refinar-visao.js` — e as
   três eram idênticas, inclusive no que faltava: TIMEOUT.

   Em 13/08/2026 o `claude -p` parou de responder nesta máquina (sem stdout,
   sem stderr, sem sair). Como o `spawn` só resolvia em `close`, a promessa
   nunca era cumprida: `ficha-produto.js` e `conferir-ficha.js` ficaram
   VINTE MINUTOS pendurados no primeiro produto de 59, e o painel esperava um
   re-mount que nunca ia chegar. O usuário vê "rodando" para sempre — nenhum
   erro, nenhum aviso, e a busca inteira parada por causa de um produto.

   Uma trava dessas não pode depender de o modelo se comportar. Aqui a chamada
   tem prazo: estourou, mata o processo e devolve vazio — que é o caminho que
   os três chamadores JÁ sabem tratar ("não consegui ler, sigo sem o veredito
   da visão"). Degradar é ruim; pendurar é pior, porque não termina nunca.

   O QUE A REVISÃO DE 16/08/2026 ACHOU AQUI
   Três defeitos, os três em silêncio:

     · o nome do modelo ia PARA UMA LINHA DE SHELL sem validação nenhuma, e ele
       vem de `config/regras.json`, que a documentação chama de zona livre do
       cliente. "claude opus" (com espaço) já quebrava a chamada, e um `&` no
       meio executava o que viesse depois. A validação existia só no caminho
       HTTP do server.js, não aqui;
     · o `stdin.write` estava protegido por try/catch, que só pega erro
       SÍNCRONO. O EPIPE do outro lado chega como evento 'error' no stdin, e sem
       ouvinte isso vira exceção não capturada — matando um `conferir-ficha.js`
       que roda em background com stdio ignorado, ou seja, sem nada impresso em
       lugar nenhum. Ele morria antes de soltar a trava, e o painel ficava em
       "rodando" pelo TTL inteiro;
     · falha TOTAL resolvia como "" — exatamente igual a "o modelo não achou
       nada". Sem o `claude` instalado (ele não é dependência declarada e o
       `instalar.js` não confere), toda chamada voltava vazia em milissegundos,
       cada uma era descartada como "não consegui ler", e o painel dizia
       "0 aprovados", que se lê como "nenhum candidato serve".
   ============================================================ */

var { spawn } = require("child_process");
var fs = require("fs");
var path = require("path");
var CustoIA = require("./custo-ia.js");

/* O comando sai por variável para o teste poder apontá-lo para algo que não
   existe e conferir que a falha é reportada — e, de brinde, para quem tem o CLI
   com outro nome ou fora do PATH. */
var CMD_PEDIDO = process.env.JOOM_VISAO_CMD || "claude";

/* ── POR QUE O NOME DO COMANDO NÃO BASTA NO WINDOWS ──
   Achado em 24/08/2026, e ele explica um refino que nunca rodou. A chamada
   abaixo usa `shell: true` no Windows, então quem procura o programa é o
   `cmd.exe`, pela ordem do PATHEXT: `.COM`, `.EXE`, `.BAT`, `.CMD`. O `.EXE`
   vem ANTES do `.CMD` — e o shim que o npm instala para um CLI Node é
   justamente o `.cmd`.

   Nesta máquina havia um `claude.exe` de 308 bytes começando com `#!/bin/sh`:
   um shell script com extensão de executável, cópia idêntica do shim POSIX.
   O Git Bash o executa (lê o shebang); o `cmd.exe` não, porque tenta carregá-lo
   como binário PE e o Windows recusa com "não é compatível com a versão do
   Windows". Resultado: TODA chamada da visão saía com código 1, cada uma virava
   "não consegui ler", e o painel dizia "0 aprovados" — que se lê como
   "nenhum candidato serve". O refino constava como decisão de custo quando
   estava, na verdade, quebrado.

   A correção não é apagar aquele arquivo (isso conserta uma máquina, não o
   framework): é procurar o programa nós mesmos e RECUSAR um `.exe` que não
   comece com "MZ", a assinatura de todo executável do Windows. A ordem do
   Windows é preservada — só o arquivo inválido é pulado, e o motivo fica
   guardado para a mensagem de erro dizer o que houve. */

/* Todo executável do Windows (PE) começa com "MZ" — as iniciais de Mark
   Zbikowski, do MS-DOS. Um script com extensão .exe não tem isso. */
function pareceExecutavelDoWindows(arq) {
  try {
    var fd = fs.openSync(arq, "r");
    var b = Buffer.alloc(2);
    var lidos = fs.readSync(fd, b, 0, 2, 0);
    fs.closeSync(fd);
    return lidos === 2 && b[0] === 0x4D && b[1] === 0x5A;   /* "MZ" */
  } catch (e) { return false; }
}

/* Devolve { cmd, descartado }. `descartado` é o caminho do arquivo que tinha
   a extensão certa e o conteúdo errado — quem avisa a falha usa isso para
   dizer QUAL arquivo atrapalha, em vez de repetir a mensagem crua do sistema. */
function resolverComando(nome) {
  if (process.platform !== "win32") return { cmd: nome, descartado: null };
  /* veio com caminho ou extensão: é escolha de quem chamou, não se mexe */
  if (path.basename(nome) !== nome || path.extname(nome)) return { cmd: nome, descartado: null };

  var dirs = String(process.env.PATH || "").split(";");
  var exts = [".com", ".exe", ".bat", ".cmd"];        /* a ordem do PATHEXT */
  var descartado = null;

  for (var i = 0; i < dirs.length; i++) {
    var dir = dirs[i].trim().replace(/^"|"$/g, "");
    if (!dir) continue;
    for (var j = 0; j < exts.length; j++) {
      var alvo = path.join(dir, nome + exts[j]);
      var ok = false;
      try { ok = fs.statSync(alvo).isFile(); } catch (e) { continue; }
      if (!ok) continue;
      /* .com e .exe precisam ser binários de verdade; .bat e .cmd são texto */
      if ((exts[j] === ".exe" || exts[j] === ".com") && !pareceExecutavelDoWindows(alvo)) {
        if (!descartado) descartado = alvo;
        continue;
      }
      return { cmd: alvo, descartado: descartado };
    }
  }
  /* não achou nada no PATH: devolve o nome cru e deixa o spawn falhar como
     sempre falhou — é o caso de quem não tem o CLI instalado. */
  return { cmd: nome, descartado: descartado };
}

var RESOLVIDO = resolverComando(CMD_PEDIDO);
var CMD = RESOLVIDO.cmd;
/* Caminho RELATIVO vira absoluto aqui, contra a pasta de quem chamou: a
   chamada isolada roda em outra pasta de trabalho (ver chamarUmaVez), e
   `bin/claude` deixaria de ser achado lá. Nome cru continua cru — quem o
   procura é o PATH. */
if (path.basename(CMD) !== CMD && !path.isAbsolute(CMD)) CMD = path.resolve(CMD);

/* Com `shell: true`, o caminho vai para uma linha de comando do cmd.exe, e
   um caminho com espaço no nome da pasta do usuário quebra no primeiro
   branco. Aspas resolvem, e o nome cru (sem caminho) não precisa delas. */
function comoArgumento(c) {
  if (process.platform !== "win32") return c;
  /* basename em vez de procurar a barra: no Windows ela pode ser das duas,
     e a classe de caracteres para ambas erra fácil na hora de escapar. */
  return path.basename(c) !== c ? '"' + c + '"' : c;
}

/* PRAZO POR CHAMADA — e por que ele mudou de tamanho em 24/08/2026

   O prazo existe desde 13/08, quando o `claude -p` parou de responder e o
   ficha-produto.js ficou VINTE MINUTOS pendurado no primeiro produto de 59.
   Degradar é ruim; pendurar é pior, porque não termina nunca.

   Só que 120 s foi medido com UMA chamada por vez. A ficha de um produto leva
   75-95 s sozinha — e o ficha-produto.js roda 4 em paralelo, o
   conferir-candidatos.js roda 6. Sob essa carga cada chamada passa dos dois
   minutos, e o prazo passou a cortar trabalho que ia dar certo.

   Medido na rodada de 59 produtos de 24/08: 15 falhas seguidas, todas com
   "ficha vazia ou ilegível", e a execução inteira fechando em 121,9 s — o
   prazo, cravado. Nenhum aviso, porque estouro não avisava (ver abaixo). O
   sintoma lido na tela era "o modelo não conseguiu ler a foto"; a causa era o
   cronômetro.

   Cinco minutos deixa a chamada terminar sob paralelismo e continua curto o
   bastante para 59 produtos não virarem uma tarde de espera. Quem tiver
   máquina mais lenta ajusta em JOOM_VISAO_TIMEOUT_MS.

   O `Number(env || 300000)` de antes deixava passar lixo: `=abc` vira NaN, e
   `setTimeout` com NaN dispara IMEDIATAMENTE — a visão inteira estourando o
   prazo antes de começar, sem nada explicando. */
var TIMEOUT_MS = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_VISAO_TIMEOUT_MS);
  return (n !== null && n > 0) ? n : 300000;
})();

/* Quantas chamadas estouraram o prazo nesta execução. Quem chama usa isto para
   AVISAR no fim: uma busca em que a visão não respondeu nenhuma vez tem de
   dizer isso, senão "0 aprovados" se confunde com "nenhum candidato serve". */
var estouros = 0;
/* Quantas falharam de vez — comando ausente, saída diferente de zero, cano
   quebrado. É outro problema que "o modelo não achou nada", e virava o mesmo
   silêncio. */
var falhas = 0;
var jaAvisou = false;

/* Um nome de modelo é um identificador, não um pedaço de comando. Tudo que
   escapa disto é recusado antes de chegar perto de um shell. */
var MODELO_VALIDO = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,80}$/;

/* O tipo entra na conta: um número passaria o regex depois de virar texto, mas
   o `spawn` exige strings nos argumentos e lançaria TypeError lá dentro — de
   dentro da Promise, virando rejeição em quem só esperava string vazia. */
function modeloAceito(m) {
  return typeof m === "string" && MODELO_VALIDO.test(m);
}

function avisarUmaVez(motivo) {
  falhas++;
  if (jaAvisou) return;
  jaAvisou = true;
  console.error("aviso: o refino de visão não está respondendo (" + motivo + ").\n" +
    "       A busca segue sem o veredito das fotos — os candidatos entram sem\n" +
    "       confirmação de que são o mesmo produto.");
  /* Um impostor no PATH é informação, não diagnóstico.

     A primeira versão desta mensagem dizia "apagar esse arquivo resolve" —
     e dizia isso mesmo quando o comando em uso era outro, o shim certo, e a
     falha tinha causa nenhuma a ver. Mandar apagar um arquivo por causa de um
     erro que ele não provocou é pior que não dizer nada: quem apaga e vê a
     falha continuar perde a confiança na mensagem seguinte.

     Agora o texto separa os dois casos: se o impostor É o que está sendo
     executado, apagá-lo resolve; se foi só encontrado e ignorado, ele fica
     registrado como aviso, dizendo com todas as letras que não é a causa. */
  if (RESOLVIDO.descartado) {
    if (RESOLVIDO.descartado === CMD) {
      console.error("       " + CMD + " tem extensão de executável e conteúdo");
      console.error("       de script: não é um programa do Windows. Apagar esse");
      console.error("       arquivo resolve — ele é resto de instalação anterior.");
    } else {
      console.error("       (à parte, sem relação com a falha acima: achei");
      console.error("       " + RESOLVIDO.descartado + " com extensão de");
      console.error("       executável e conteúdo de script. Passei por cima dele e");
      console.error("       usei " + CMD + ".");
      console.error("       Apagá-lo evita que outros programas tropecem.)");
    }
  }
}

/* ── POR QUE EXISTE UMA SEGUNDA TENTATIVA ──
   Medido em 24/08/2026, com o despejo do JOOM_VISAO_DEBUG. Sob paralelismo (o
   conferir-candidatos.js roda 6 produtos ao mesmo tempo, cada um com lotes de
   8 fotos), o CLI às vezes morre com código 1, stdout vazio e stderr vazio —
   sem nada para diagnosticar. Em série, dez chamadas seguidas passaram dez
   vezes: é contenção, não defeito de chamada.

   O estrago era mudo e caro: cada chamada dessas leva um LOTE INTEIRO de
   candidatos junto. Num produto de 13 candidatos, uma falha dessas apagou o
   veredito de oito deles, e o log disse "de 13" como se todos tivessem sido
   julgados. Repetir custa segundos e devolve o lote.

   O que NÃO se repete: modelo recusado (não chegou a executar) e estouro de
   prazo (repetir dobra a espera que já foi longa demais, e o parcial que
   voltou às vezes serve). */
var TENTATIVAS = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_VISAO_TENTATIVAS);
  return (n !== null && n >= 1) ? n : 2;
})();
var PAUSA_ENTRE_MS = 1500;
var repetidas = 0;

function pausar(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

/* TETO DE CHAMADAS SIMULTÂNEAS — medido em 02/09/2026

   Ninguém contava quantas chamadas o projeto dispara ao mesmo tempo, porque a
   conta é feita em dois lugares que não se conhecem: o conferir-candidatos.js
   roda 6 PRODUTOS em paralelo e, dentro de cada um, dispara TODOS os lotes de
   candidatos de uma vez. Com 49 candidatos em lotes de 8 são 7 lotes — 6 × 7 =
   42 chamadas simultâneas ao CLI.

   E 42 não é rápido, é desperdício. Medido nesta máquina, com o mesmo prompt
   trivial, variando só quantas rodam juntas:

       simultâneas   média por chamada   vazão
                 1        17,5 s         0,057 chamadas/s
                 4        40,8 s         0,09
                 8        52,7 s         0,12
                16        99,1 s         0,13   (a pior levou 127 s)

   A vazão para de crescer perto de 8: de 8 para 16 ela sobe 8% e a latência
   DOBRA. Ou seja, passar do teto não traz trabalho a mais — só empurra cada
   chamada para perto do prazo de 5 min, e o que estoura o prazo é trabalho
   jogado fora. É a explicação da rajada de "CONTROLE FALHOU" em 37 de 56
   produtos que ficou registrada como "é a conta": a conta era o limite, mas
   quem escolheu bater nele foi o nosso paralelismo.

   O teto mora aqui, e não em quem chama, porque este é o único ponto por onde
   TODA chamada passa. Contar em cada script daria o mesmo erro de novo: dois
   lugares multiplicando um número que nenhum deles enxerga inteiro. */
var MAX_SIMULTANEAS = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_VISAO_MAX_SIMULTANEAS);
  return (n !== null && n >= 1) ? n : 8;
})();
var emVoo = 0;
var pico = 0;
var esperando = [];

/* TETO DE GASTO DA BUSCA (JOOM_TETO_IA_USD, opcional). Somado pelo registro
   do corte 7: passou do teto, a chamada nem sai — e isso é falha avisada, não
   "o modelo não achou nada". Sem a variável, não há teto.

   COM TETO, UMA CHAMADA POR VEZ. O gasto de uma chamada só é conhecido quando
   ela termina; com 8 no ar, as 8 passariam pela conferência com o gasto de
   antes delas e estourariam juntas. Em série, o teto é ultrapassado por no
   máximo UMA chamada — quem usa teto troca velocidade por previsibilidade. */
/* null = sem teto (variável ausente ou vazia). Valor que veio e não é um
   número >= 0 ("abc", "-1") NÃO é "sem teto": é teto que ninguém sabe qual é,
   e a chamada não sai (revisão do PR #162, rodada 5). "1,50" vale 1.50. */
function tetoDoGasto() {
  var bruto = process.env.JOOM_TETO_IA_USD;
  if (bruto === undefined || String(bruto).trim() === "") return null;
  var n = require("./regras.js").comoNumero(String(bruto).trim().replace(",", "."));
  return n !== null && n >= 0 ? n : { invalido: String(bruto).slice(0, 40) };
}
function tetoAtingido(etapa, modelo) {
  var teto = tetoDoGasto();
  if (teto === null) return null;
  if (typeof teto === "object") {
    return "JOOM_TETO_IA_USD=" + JSON.stringify(teto.invalido) + " não é um valor em dólares " +
      "(use, por exemplo, 1.50): sem saber o teto, nenhuma chamada sai";
  }
  var gasto = CustoIA.somar(CustoIA.buscaAtual());
  /* gasto DESCONHECIDO não prova que há saldo (revisão do PR #162, rodada 2):
     chamada sem valor informado, registro ilegível ou que não pôde ser
     gravado param o teto como se ele tivesse sido atingido */
  /* teto zero: nem a primeira chamada sai (rodada 4) */
  if (teto <= 0) return "o teto de gasto de IA desta busca é US$ 0: nenhuma chamada sai";
  var desconhecido = CustoIA.falhasDeRegistro() > 0 ||
    !!(gasto && (gasto.semValor || gasto.ilegiveis || gasto.perdidos || gasto.erroLeitura));
  if (desconhecido || (gasto && gasto.usd >= teto)) {
    return "o teto de gasto de IA desta busca (US$ " + teto + ") " +
      (desconhecido ? "não pode ser garantido: há chamada cujo custo não é conhecido" : "foi atingido: US$ " + gasto.usd);
  }
  /* a PRÓXIMA chamada também tem de caber (rodada 2): ver CustoIA.estimar */
  var ja = gasto ? gasto.usd : 0;
  var prox = CustoIA.estimar(CustoIA.buscaAtual(), etapa, modelo);
  if (ja + prox.usd > teto) {
    return "o teto de gasto de IA desta busca (US$ " + teto + ") não comporta a próxima chamada: " +
      "já foram US$ " + (Math.round(ja * 10000) / 10000) + " e ela deve custar ~US$ " +
      (Math.round(prox.usd * 10000) / 10000) + " (" + prox.por + ")";
  }
  return null;
}

/* Segura a vez ANTES de gastar a vaga, e a devolve mesmo se a chamada estourar.
   O prazo de cada chamada só começa a contar depois daqui, porque quem o arma é
   o spawn lá dentro — esperar a vaga não consome o tempo de resposta. */
async function comVaga(fazer) {
  var maximo = tetoDoGasto() === null ? MAX_SIMULTANEAS : 1;
  if (emVoo >= maximo) {
    await new Promise(function (libera) { esperando.push(libera); });
  }
  emVoo++;
  if (emVoo > pico) pico = emVoo;
  try {
    return await fazer();
  } finally {
    emVoo--;
    var proximo = esperando.shift();
    if (proximo) proximo();
  }
}

/* ── A CHAMADA RODA ISOLADA DO AMBIENTE DE QUEM USA O PRODUTO ──
   Medido em 01/10/2026, numa busca real ("disco de corte"): a conferência foi
   parada aos 47 min com 53 de 672 candidatos julgados, e 46 de 78 chamadas
   estouraram o prazo de 300 s. Não era limite da conta (0 erros de API em 131
   transcripts): cada `claude -p` subia o Claude Code INTEIRO de quem roda — os
   ganchos dele (SessionStart, PreToolUse a cada Read), os servidores MCP, os
   plugins, o CLAUDE.md global e o do projeto, a lista de skills, 151 esquemas
   de ferramenta. Num lote, as 9 leituras de foto foram pedidas aos 49 s e
   respondidas aos 242 s, depois dos ganchos PreToolUse:Read da máquina.

   A visão precisa de três coisas: o modelo, a ferramenta Read nas fotos e a
   conta. O resto sai da chamada:
     --tools Read                só a ferramenta Read existe (os esquemas das
                                 outras 150 não vão no contexto)
     --strict-mcp-config +       nenhum servidor MCP, nem os do usuário nem os
       --mcp-config vazio        de plugin
     --settings disableAllHooks  nenhum gancho, nem os de plugin
     --disable-slash-commands    nenhuma skill listada
     --no-session-persistence    as centenas de chamadas não viram sessões no
                                 histórico de quem usa
     CLAUDE_CODE_DISABLE_CLAUDE_MDS / _AUTO_MEMORY   nem CLAUDE.md nem memória
     CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC        sem telemetria e afins
     cwd numa pasta neutra       o CLAUDE.md e o .claude/ do projeto não são
                                 descobertos (as fotos vão por caminho absoluto)

   O que NÃO entra, de propósito: `--bare` (lê só ANTHROPIC_API_KEY, e quem usa
   assinatura entra por OAuth) e `--setting-sources` (pularia os settings do
   usuário inteiros, inclusive o bloco `env`, onde há quem configure proxy ou
   chave). A conta não mora em nenhum dos mecanismos acima.

   Medido na mesma máquina, prompt trivial: 14 ganchos → 0, 44,6 mil tokens de
   entrada → 4,9 mil, 24 s → 5 s por chamada.

   DEGRADA, NÃO QUEBRA. Um Claude Code mais antigo que não conheça uma dessas
   opções recusa a chamada inteira; aí a visão volta à chamada de antes, diz
   isso UMA vez, e segue. JOOM_VISAO_ISOLADA=0 desliga o isolamento de
   propósito (para comparar, ou se algo der errado nesta máquina). */
var ISOLAR_PEDIDO = process.env.JOOM_VISAO_ISOLADA !== "0";
var isolamentoRecusado = null;            /* o motivo, quando o CLI recusou */

var AMBIENTE_ISOLADO = {
  CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1"
};

/* Os dois arquivos de configuração e a pasta neutra moram no temp do sistema,
   e são recriados a cada execução: nada fica para trás que mude o
   comportamento de uma busca futura. Falhar aqui não derruba a visão — só
   desliga o isolamento, com o motivo. */
/* O PROMPT DE SISTEMA ENXUTO (rodada 2 dos cortes, 13/11/2026).
   Medido no registro de custo do corte 7: no Fable, uma leitura de opção
   custava ~US$ 0,14 a 0,25 e quase nada disso era raciocínio — eram ~6 a 8 mil
   tokens de ESCRITA DE CACHE em toda chamada, o prompt de sistema padrão do
   Claude Code (instruções de programação, definição de ferramentas, ambiente),
   sem nenhuma leitura de cache entre uma chamada e outra. Para olhar uma foto
   ou ler o nome de uma opção nada daquilo serve. Com o prompt de sistema
   trocado por estas duas linhas, a parte fixa cai para ~0,8 mil tokens sem
   ferramenta e ~1,9 mil com a leitura de arquivo.

   O pedido de verdade (a ficha, as exigências, o formato da resposta) continua
   todo no prompt de quem chama: aqui só se diz o papel e a ferramenta.

   SÓ QUEM PEDE (`rotulo.enxuto`). Medido contra os vereditos gravados do
   Fable: na ficha e na leitura de opção o acerto ficou igual; na FOTO dos
   candidatos o Fable enxuto deixou em dúvida 14 de 25 aprovações e ficou
   mais caro de comprovar (as imagens pesam mais que o prompt) — a foto segue
   no prompt padrão. JOOM_VISAO_ENXUTA=0 desliga para todos (para comparar). */
var SISTEMA_COM_LEITURA = "Você confere produtos para um lojista do Mercado Livre. " +
  "Use a ferramenta Read para abrir cada arquivo de imagem citado no pedido antes de responder. " +
  "Responda exatamente no formato pedido, sem texto a mais.";
var SISTEMA_SO_TEXTO = "Você confere produtos para um lojista do Mercado Livre. " +
  "Responda exatamente no formato pedido, sem texto a mais.";
var ENXUTA = process.env.JOOM_VISAO_ENXUTA !== "0";

var preparo = null;
function prepararIsolamento() {
  if (preparo) return preparo;
  try {
    var dir = path.join(require("os").tmpdir(), "ianalytic-visao");
    var neutra = path.join(dir, "cwd");
    fs.mkdirSync(neutra, { recursive: true });
    var mcp = path.join(dir, "mcp-vazio.json");
    var cfg = path.join(dir, "sem-ganchos.json");
    fs.writeFileSync(mcp, JSON.stringify({ mcpServers: {} }));
    fs.writeFileSync(cfg, JSON.stringify({ disableAllHooks: true }));
    var spLeitura = path.join(dir, "sistema-com-leitura.txt");
    var spTexto = path.join(dir, "sistema-so-texto.txt");
    fs.writeFileSync(spLeitura, SISTEMA_COM_LEITURA, "utf8");
    fs.writeFileSync(spTexto, SISTEMA_SO_TEXTO, "utf8");
    preparo = { ok: true, cwd: neutra, mcp: mcp, cfg: cfg, spLeitura: spLeitura, spTexto: spTexto };
  } catch (e) {
    preparo = { ok: false, motivo: "não deu para preparar a pasta do isolamento: " + (e.code || e.message) };
  }
  return preparo;
}

/* Com `shell: true` no Windows a linha vai para o cmd.exe: caminho com espaço
   (a pasta do usuário costuma ter) precisa de aspas. */
function caminhoComoArgumento(c) {
  return process.platform === "win32" && /\s/.test(c) ? '"' + c + '"' : c;
}

/* Os argumentos e as opções do spawn de UMA chamada. Exportado para a trava
   conferir o isolamento sem precisar de um CLI de verdade. */
/* ESFORÇO (rodada 2 dos cortes, 13/11/2026): `--effort low` corta o raciocínio
   estendido, que era quase todo o custo de uma leitura de opção (2.347 tokens
   de pensamento numa chamada de US$ 0,20). Só os níveis que o CLI conhece; o
   resto é ignorado, nunca vai para a linha de comando. */
var ESFORCOS = ["low", "medium", "high", "xhigh", "max"];
function esforcoAceito(e) { return typeof e === "string" && ESFORCOS.indexOf(e) >= 0; }

function montarChamada(modelo, isolar, extra) {
  /* `--output-format json` (corte 7, 13/11/2026): a resposta vem num envelope
     com `result`, `usage` e `total_cost_usd`. É o que deixa medir o custo de
     cada chamada — ver nucleo/custo-ia.js. */
  var base = ["-p", "--model", modelo, "--output-format", "json"];
  if (extra && esforcoAceito(extra.esforco)) base.push("--effort", extra.esforco);
  var prep = isolar ? prepararIsolamento() : null;
  if (!prep || !prep.ok) {
    return { args: base.concat(["--allowedTools", "Read"]), opcoes: {}, isolada: false };
  }
  /* só texto (a leitura de opção): nenhuma ferramenta, nem a de ler arquivo —
     a definição dela também é cobrada em toda chamada */
  var soTexto = !!(extra && extra.soTexto);
  var ferramentas = soTexto
    ? ["--tools", process.platform === "win32" ? '""' : ""]
    : ["--tools", "Read", "--allowedTools", "Read"];
  var sistema = ENXUTA && extra && extra.enxuto
    ? ["--system-prompt-file", caminhoComoArgumento(soTexto ? prep.spTexto : prep.spLeitura)] : [];
  return {
    args: base.concat(ferramentas, sistema, [
      "--strict-mcp-config", "--mcp-config", caminhoComoArgumento(prep.mcp),
      "--settings", caminhoComoArgumento(prep.cfg),
      "--disable-slash-commands", "--no-session-persistence"
    ]),
    opcoes: { cwd: prep.cwd, env: Object.assign({}, process.env, AMBIENTE_ISOLADO) },
    isolada: true
  };
}

function deveIsolar() {
  return ISOLAR_PEDIDO && !isolamentoRecusado;
}

/* O CLI recusou uma OPÇÃO (versão que não a conhece): é isso que faz voltar à
   chamada de antes. Falha de outro tipo (código 1 mudo sob contenção, conta)
   não é motivo para largar o isolamento — ela aconteceria igual sem ele. */
var RECUSA_DE_OPCAO = /unknown option|unrecognized option|invalid option|error: option|too many arguments|unexpected argument/i;

function avisarSemIsolamento(motivo) {
  console.error("aviso: a conferência das fotos vai rodar SEM isolamento (" + motivo + ").\n" +
    "       Cada chamada carrega os ganchos, os MCPs e o CLAUDE.md desta máquina,\n" +
    "       e fica bem mais lenta. Atualizar o Claude Code costuma resolver.");
}

/* Uma execução do CLI. Devolve { texto, motivo, estourou } em vez de avisar:
   quem decide se a falha é definitiva é o runClaude, depois das tentativas. */
function chamarUmaVez(prompt, modelo, extra) {
  var isolar = deveIsolar();
  if (isolar) {
    var prep = prepararIsolamento();
    if (!prep.ok && !isolamentoRecusado) {
      isolamentoRecusado = prep.motivo;
      avisarSemIsolamento(prep.motivo);
    }
  }
  return chamarCom(prompt, modelo, isolar, extra).then(function (r) {
    if (!r.recusouOpcao) return r;
    if (!isolamentoRecusado) {
      isolamentoRecusado = "o Claude Code desta máquina recusou uma opção: " + r.recusouOpcao;
      avisarSemIsolamento(isolamentoRecusado);
    }
    return chamarCom(prompt, modelo, false, extra);
  });
}

/* O ENVELOPE DO `--output-format json`. A resposta do modelo vem em `result`;
   o custo em `total_cost_usd` e os tokens em `usage`. Saída que não é o
   envelope (um CLI antigo, o CLI falso das travas) segue como texto puro, sem
   custo — e o registro diz "sem valor", não zero. `is_error` é falha: o texto
   dela é a mensagem de erro, não um veredito, e não pode ser lido como um. */
function lerEnvelope(out) {
  var t = String(out || "").trim();
  var cru = { texto: out, uso: null, usd: null, erro: null };
  if (t.charAt(0) !== "{") return cru;
  var j;
  try { j = JSON.parse(t); } catch (e) { return cru; }
  if (!j || typeof j !== "object" || !("result" in j || j.type === "result")) return cru;
  var usd = typeof j.total_cost_usd === "number" && isFinite(j.total_cost_usd) ? j.total_cost_usd : null;
  if (j.is_error) {
    return { texto: "", uso: j.usage || null, usd: usd,
      erro: "o Claude respondeu com erro" + (j.result ? ": " + String(j.result).split("\n")[0].slice(0, 120) : "") };
  }
  return { texto: typeof j.result === "string" ? j.result : "", uso: j.usage || null, usd: usd, erro: null };
}

function chamarCom(prompt, modelo, isolar, extra) {
  return new Promise(function (resolve) {
    /* `--allowedTools Read` porque o prompt passa o CAMINHO da foto, e abrir
       arquivo é ferramenta. Sem isso o modelo responde que não conseguiu ler —
       e monta a ficha só pelo título, calada.

       O shell fica só no Windows, onde o CLI é um `.cmd` e o spawn não o
       executa sem ele. Com o modelo já validado acima, não há nada de fora
       chegando à linha de comando. */
    var chamada = montarChamada(modelo, isolar, extra);
    var p = spawn(comoArgumento(CMD), chamada.args,
      Object.assign({ shell: process.platform === "win32", windowsHide: true }, chamada.opcoes));

    var out = "";
    var erro = "";
    var terminou = false;

    function acabar(r) {
      if (terminou) return;               /* close depois do kill não conta duas vezes */
      terminou = true;
      clearTimeout(prazo);
      resolve(r);
    }

    var prazo = setTimeout(function () {
      estouros++;
      matar(p);
      /* devolve o que chegou até aqui: resposta truncada às vezes tem o JSON
         inteiro, e quem chama já sabe recusar o que não parsear */
      acabar({ texto: out, motivo: "estourou o prazo de " + TIMEOUT_MS + " ms", estourou: true });
    }, TIMEOUT_MS);

    p.stdout.on("data", function (d) { out += d; });
    p.stderr.on("data", function (d) { if (erro.length < 2000) erro += d; });

    p.on("error", function (e) {
      acabar({ texto: "", motivo: "não deu para executar `" + CMD + "`: " + (e.message || e) });
    });

    p.on("close", function (codigo) {
      /* JOOM_VISAO_DEBUG=1 despeja a chamada inteira. Existe porque um
         "código 1 sem stderr" não diz nada, e foi exatamente isso que apareceu
         em 24/08/2026: sem este despejo, a única saída é adivinhar. */
      if (process.env.JOOM_VISAO_DEBUG) {
        console.error("[visao] comando: " + CMD);
        console.error("[visao] código: " + codigo);
        console.error("[visao] stdout (" + out.length + " bytes): " + JSON.stringify(out.slice(0, 400)));
        console.error("[visao] stderr (" + erro.length + " bytes): " + JSON.stringify(erro.slice(0, 400)));
      }
      /* Sem saída E com código de erro é falha, não resposta vazia. Era este
         par que virava "o modelo não achou nada". */
      if (!out && codigo !== 0 && chamada.isolada && RECUSA_DE_OPCAO.test(erro)) {
        return acabar({ texto: "", motivo: "opção recusada",
          recusouOpcao: erro.trim().split("\n")[0].slice(0, 120) });
      }
      if (!out && codigo !== 0) {
        return acabar({ texto: "", motivo: "`" + CMD + "` saiu com código " + codigo +
          (erro ? ": " + erro.trim().split("\n")[0].slice(0, 120) : "") });
      }
      var env = lerEnvelope(out);
      if (env.erro) return acabar({ texto: "", motivo: env.erro, uso: env.uso, usd: env.usd });
      acabar({ texto: env.texto, motivo: null, uso: env.uso, usd: env.usd });
    });

    /* O try/catch pega o erro síncrono; o ouvinte pega o EPIPE, que chega
       depois e sem ele derruba o processo inteiro. */
    p.stdin.on("error", function (e) {
      acabar({ texto: "", motivo: "o processo fechou a entrada antes de receber o prompt (" +
        (e.code || e.message) + ")" });
    });
    try { p.stdin.write(prompt); p.stdin.end(); } catch (e) { acabar({ texto: "", motivo: null }); }
  });
}

/* `rotulo` = { etapa, produto, itens } — vai para o registro de custo
   (nucleo/custo-ia.js). Opcional: quem não diz fica "sem-etapa". */
function runClaude(prompt, modelo, rotulo) {
  rotulo = rotulo || {};
  if (!modeloAceito(modelo)) {
    avisarUmaVez("nome de modelo inválido: " + JSON.stringify(modelo));
    return Promise.resolve("");
  }
  return (async function () {
    var ultimo = null;
    for (var t = 0; t < TENTATIVAS; t++) {
      if (t > 0) { repetidas++; await pausar(PAUSA_ENTRE_MS); }
      /* A vaga é por TENTATIVA, não pela chamada inteira: a pausa entre uma
         tentativa e outra não pode segurar a fila de quem está pronto. */
      var tentativa = t + 1;
      var r = await comVaga(async function () {
        /* o teto é conferido com a VAGA na mão, a cada tentativa — conferir na
           entrada deixava passar quem esperava na fila (revisão do PR #162) */
        var passou = tetoAtingido(rotulo.etapa, modelo);
        if (passou) return { texto: "", motivo: passou, teto: true };
        var inicio = Date.now();
        var res = await chamarUmaVez(prompt, modelo, { esforco: rotulo.esforco, soTexto: rotulo.soTexto,
          enxuto: rotulo.enxuto });
        /* uma linha por TENTATIVA: a repetição silenciosa (TENTATIVAS=2) também
           custa, e até 13/11 ninguém conseguia contá-la. Gravada AINDA COM A
           VAGA: quem espera a vaga confere o teto com este gasto já somado. */
        CustoIA.registrar({ etapa: rotulo.etapa, produto: rotulo.produto, itens: rotulo.itens,
          tentativa: tentativa, modelo: modelo, esforco: rotulo.esforco || null, ok: !res.motivo, tokens: CustoIA.tokensDe(res.uso),
          usd: res.usd, ms: Date.now() - inicio, motivo: res.motivo || null });
        return res;
      });
      if (r.teto) { avisarUmaVez(r.motivo); return ""; }
      /* deu resposta, ou veio vazia com o processo saindo bem (o modelo
         olhou e não achou nada): os dois são resultado, não falha */
      if (!r.motivo) return r.texto;
      /* Prazo estourado não se repete: repetir dobra uma espera que já foi
         longa demais, e o parcial que voltou às vezes serve.

         Mas ele TEM que aparecer. Até 24/08 o estouro só incrementava um
         contador que ninguém lia: a chamada voltava vazia e quem chamou
         escrevia "ficha vazia ou ilegível" — o mesmo texto de "o modelo olhou
         e não achou nada". Duas causas opostas, uma frase só. Quando o
         estouro devolve parcial, quem chama tenta parsear e o silêncio é
         justo; quando devolve vazio, não há nada a parsear e o motivo tem que
         sair na tela. */
      if (r.estourou) {
        if (!r.texto) avisarUmaVez(r.motivo + " sem devolver nada");
        return r.texto;
      }
      ultimo = r;
    }
    avisarUmaVez(ultimo.motivo + (TENTATIVAS > 1 ? " (em " + TENTATIVAS + " tentativas)" : ""));
    return "";
  })();
}

/* No Windows com shell, `p.kill()` mata o cmd.exe e deixa o `claude` rodando —
   segurando a conexão e gastando os tokens do cliente sem ninguém esperando por
   ele, seis de cada vez no conferir-candidatos.js. O taskkill leva a árvore. */
function matar(p) {
  if (process.platform === "win32" && p.pid) {
    try {
      require("child_process").execFileSync("taskkill", ["/T", "/F", "/PID", String(p.pid)],
        { stdio: "ignore" });
      return;
    } catch (e) { /* já morreu, ou taskkill não está no PATH */ }
  }
  try { p.kill(); } catch (e) { /* já morreu */ }
}

/* QUEM UMA PESSOA JÁ JULGOU, A CONFERÊNCIA AUTOMÁTICA NÃO JULGA DE NOVO
 *
 * O painel deixa uma pessoa dizer "é a mesma peça" ou "não é" (server.js,
 * gravarIdentidade), no mesmo campo que a visão usa, com `porPessoa: true` ao
 * lado — e o comentário de lá promete que é "para uma conferência automática
 * posterior não apagar um julgamento humano sem que ninguém perceba". Ninguém
 * lia o campo: a conferência por ficha e o refino antigo mandavam o candidato
 * ao modelo outra vez e sobrescreviam `visaoMatch` e `conferencia` — o botão
 * "Enriquecer resultados" reconfere uma busca já feita e apagava, calado, o
 * veredito da pessoa. Medido em 01/10/2026 com um CLI falso que aprova tudo
 * (testar-reexecucao.js).
 *
 * As duas conferências perguntam aqui, para a regra não divergir entre elas. */
function julgadoPorPessoa(c) {
  return !!(c && c.conferencia && c.conferencia.porPessoa === true);
}

/* Detecta o executável sem iniciar IA, acessar conta ou ler credenciais. */
function disponivel() {
  var cmd = resolverComando(CMD_PEDIDO).cmd;
  var dirs = /[\\/]/.test(cmd) || path.isAbsolute(cmd) ? [""] : String(process.env.PATH || "").split(path.delimiter);
  var extensoes = process.platform === "win32" && !path.extname(cmd) ? [".exe", ".com", ".cmd", ".bat"] : [""];
  return dirs.some(function (dir) { return extensoes.some(function (ext) {
    var arquivo = path.resolve(dir.replace(/^"|"$/g, ""), cmd + ext);
    try {
      if (!fs.statSync(arquivo).isFile()) return false;
      if (process.platform === "win32" && /\.exe$/i.test(arquivo) && !pareceExecutavelDoWindows(arquivo)) return false;
      fs.accessSync(arquivo, process.platform === "win32" ? fs.constants.F_OK : fs.constants.X_OK);
      return true;
    } catch (_) { return false; }
  }); });
}

module.exports = {
  disponivel: disponivel,
  runClaude: runClaude,
  julgadoPorPessoa: julgadoPorPessoa,
  TIMEOUT_MS: TIMEOUT_MS,
  CMD: CMD,
  CMD_PEDIDO: CMD_PEDIDO,
  descartado: function () { return RESOLVIDO.descartado; },
  resolverComando: resolverComando,
  pareceExecutavelDoWindows: pareceExecutavelDoWindows,
  comoArgumento: comoArgumento,
  MODELO_VALIDO: MODELO_VALIDO,
  modeloAceito: modeloAceito,
  estouros: function () { return estouros; },
  repetidas: function () { return repetidas; },
  TENTATIVAS: TENTATIVAS,
  falhas: function () { return falhas; },
  MAX_SIMULTANEAS: MAX_SIMULTANEAS,
  /* o pico de chamadas que chegaram a rodar juntas — é o que a trava mede, e
     o que qualquer um pode imprimir para conferir o teto numa busca de verdade */
  picoSimultaneas: function () { return pico; },
  /* o isolamento da chamada (ver acima de chamarUmaVez) */
  montarChamada: montarChamada,
  AMBIENTE_ISOLADO: AMBIENTE_ISOLADO,
  isolada: function () { return deveIsolar(); },
  lerEnvelope: lerEnvelope,
  isolamentoRecusado: function () { return isolamentoRecusado; }
};
