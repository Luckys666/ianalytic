/* nucleo/instalar.js — o único lugar que instala coisa na máquina de quem usa
 *
 * Irmão do nucleo/browser.js (qual binário abrir) e do nucleo/perfil.js (com
 * qual perfil). Este responde a terceira pergunta: E SE NÃO TIVER?
 *
 * POR QUE ISSO EXISTE
 * Até 13/08/2026 a resposta do projeto para "falta o Chromium" era uma
 * mensagem de erro pedindo `npx playwright install chromium`. Isso funciona
 * para quem escreveu o projeto e falha para todo o resto, por três motivos que
 * só aparecem na máquina dos outros:
 *
 *   1. O README mandava rodar `npx playwright install chromium`, mas a
 *      dependência declarada é `playwright-core`, que NÃO é o pacote `playwright`.
 *      O `npx` resolvia baixando o pacote inteiro da internet na hora — outro
 *      download, outra versão, e um erro incompreensível quando não há rede.
 *   2. Um erro que manda o usuário rodar um comando é um erro que ele pode
 *      rodar errado. Metade dos e-mails de suporte de qualquer ferramenta são
 *      pessoas paradas no passo de instalação.
 *   3. Quem baixa isto do GitHub não é quem escreveu. Ele não sabe o que é
 *      Playwright, e não deveria precisar saber.
 *
 * A REGRA AQUI: se dá para resolver sozinho, resolve sozinho e AVISA o que fez.
 * O usuário nunca digita um comando que a máquina poderia ter digitado por ele.
 *
 * O QUE ESTE MÓDULO NÃO FAZ
 * Não instala o Node (quem está rodando `node` já o tem) e não faz login por
 * ninguém — sessão é credencial, e credencial passa pelas mãos do dono. Para
 * essas duas, o módulo diz exatamente o que fazer, com o comando pronto.
 *
 * CADA CONFERÊNCIA VEM EM DOIS SABORES
 *   conferir<X>()  só olha e conta — é o que o doutor usa, nunca mexe em nada;
 *   garantir<X>()  olha, e se faltar, instala.
 * O mesmo diagnóstico serve para relatar e para agir, então os dois nunca
 * discordam sobre o que está faltando.
 *
 * ESCAPE
 * JOOM_SEM_AUTOINSTALL=1 desliga toda instalação automática. As conferências
 * continuam, e o que falta vira instrução na tela. É o modo para máquina de
 * CI, para rede restrita e para quem não quer que um script baixe 150 MB sem
 * perguntar.
 */

var fs = require("fs");
var path = require("path");
var childProcess = require("child_process");

var Browser = require("./browser.js");
var Perfil = require("./perfil.js");

var RAIZ = path.join(__dirname, "..");

/* O piso é o Node 18: é o que o playwright-core 1.61 exige, e é a primeira
   versão em que `fetch` existe sem flag — o server.js e os scripts de medição
   contam com isso. Abaixo disso o erro sai lá na frente, dentro de uma
   biblioteca, dizendo algo que não tem nada a ver com a versão do Node. */
var NODE_MINIMO = 18;

/* ------------------------------------------------------------ ferramentas */

/* A tabela de sinônimos vem do nucleo/regras.js — a mesma que decide
   JOOM_VISAO e companhia. Antes, esta linha aceitava só o literal "1": quem
   escrevesse `JOOM_SEM_AUTOINSTALL=true`, que é a grafia natural e a que todo
   o resto do projeto honra, tinha a saída de emergência ignorada em silêncio e
   baixava os 150 MB do mesmo jeito — na máquina de rede restrita, que é
   justamente para quem a saída existe. */
function autoinstalacaoLigada() {
  var pedeSem = require("./regras.js").comoBool(process.env.JOOM_SEM_AUTOINSTALL);
  return pedeSem !== true;
}

/* No Windows o npm é um .cmd, e .cmd não é executável para o spawn sem shell.
   Errar isso dá "spawn npm ENOENT", que não diz nada sobre o problema real. */
function comandoNpm() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

/* stdio herdado de propósito: baixar o Chromium leva minutos e passa de 100 MB.
   Sem a barra de progresso do próprio instalador, um terminal parado é
   indistinguível de um travamento — e a pessoa mata o processo no meio. */
/* `shell` é opcional, e por um motivo caro: com shell ligado o Node junta os
   argumentos numa linha de comando do cmd.exe SEM aspas nenhuma, e o primeiro
   espaço de qualquer caminho parte o comando ao meio. O Node do instalador
   oficial mora em `C:\Program Files\nodejs\node.exe`, então
   `rodar(process.execPath, [cli, "install", "chromium"])` virava
   `cmd /c C:\Program Files\...` e o cmd tentava executar `C:\Program`.

   Medido nesta máquina: com shell → status 1 e "'C:\Program' não é
   reconhecido"; sem shell, na mesma chamada → status 0. Ou seja, o download
   automático do Chromium NUNCA funcionou no Windows com o Node no lugar padrão
   — e é a promessa central do projeto, no sistema mais comum de quem baixa. Só
   não apareceu antes porque quem escreveu já tinha Chrome instalado, e o CI
   roda no Linux, onde o shell nunca foi ligado.

   Quem precisa de shell é só o npm: no Windows ele é um `.cmd`, e `.cmd` não é
   executável para o spawn sem shell. Lá o shell é pedido explicitamente, e os
   argumentos não têm espaço. */
function rodar(cmd, args, opcoes) {
  opcoes = opcoes || {};
  var r = childProcess.spawnSync(cmd, args, {
    cwd: opcoes.cwd || RAIZ,
    stdio: opcoes.silencioso ? "pipe" : "inherit",
    shell: !!opcoes.shell,
    encoding: "utf8"
  });
  if (r.error) return { ok: false, erro: r.error.message };
  if (r.status !== 0) {
    return { ok: false, erro: "o comando saiu com código " + r.status + (r.stderr ? ": " + String(r.stderr).trim() : "") };
  }
  return { ok: true, saida: r.stdout ? String(r.stdout) : "" };
}

function resultado(nome, ok, detalhe, comoResolver) {
  return { nome: nome, ok: ok, detalhe: detalhe, comoResolver: comoResolver || null };
}

/* ------------------------------------------------------------------- Node */

function conferirNode() {
  var maior = parseInt(String(process.versions.node).split(".")[0], 10);
  if (maior >= NODE_MINIMO) {
    return resultado("Node", true, "v" + process.versions.node);
  }
  return resultado("Node", false, "v" + process.versions.node + " — o projeto precisa da v" + NODE_MINIMO + " ou mais nova",
    "Instale o Node LTS em https://nodejs.org e rode de novo.");
}

/* ----------------------------------------------------------- dependências */

/* Conferir por pasta e não por `require`: o require de uma dependência que
   falta lança, e um diagnóstico que lança não é diagnóstico. */
function dependenciasInstaladas() {
  return fs.existsSync(path.join(RAIZ, "node_modules", "playwright-core", "package.json"));
}

function conferirDependencias() {
  if (dependenciasInstaladas()) return resultado("Dependências", true, "playwright-core instalado");
  return resultado("Dependências", false, "faltando (node_modules)", "node instalar.js");
}

/* Estamos rodando DENTRO de um script do npm (postinstall e afins)? Se sim,
   chamar `npm install` daqui trava: o npm de fora segura o lock do node_modules
   e o de dentro fica esperando por ele até o timeout. O sintoma é uma
   instalação que "parou" sem mensagem nenhuma — o pior erro possível
   justamente no primeiro comando que a pessoa roda. */
function dentroDoNpm() {
  return !!process.env.npm_lifecycle_event;
}

function garantirDependencias(log) {
  log = log || function () {};
  if (dependenciasInstaladas()) return resultado("Dependências", true, "já instaladas");

  if (!autoinstalacaoLigada()) {
    return resultado("Dependências", false, "faltando, e a autoinstalação está desligada (JOOM_SEM_AUTOINSTALL=1)", "npm install");
  }

  if (dentroDoNpm()) {
    return resultado("Dependências", false, "faltando, e não dá para instalar de dentro do próprio npm",
      "npm install");
  }

  log("  instalando as dependências do projeto (npm install)…");
  /* O único lugar que precisa de shell — ver o comentário do `rodar`. */
  var r = rodar(comandoNpm(), ["install", "--no-audit", "--no-fund"],
    { shell: process.platform === "win32" });
  if (!r.ok) {
    return resultado("Dependências", false, "npm install falhou — " + r.erro,
      "Rode `npm install` à mão para ver o erro completo. Sem rede, é isso: o\n" +
      "projeto precisa baixar o playwright-core uma vez.");
  }
  if (!dependenciasInstaladas()) {
    return resultado("Dependências", false, "o npm install terminou mas o playwright-core não apareceu", "npm install");
  }
  return resultado("Dependências", true, "instaladas agora");
}

/* -------------------------------------------------------------- navegador */

function conferirNavegador() {
  var quebrado = Browser.chromeManualQuebrado();
  var p = Browser.caminho();

  if (p && quebrado) {
    /* Não é falha: existe navegador e a esteira roda. É desalinhamento entre o
       que a pessoa pediu e o que vai acontecer, e ela precisa saber qual dos
       dois está valendo. */
    return resultado("Navegador", true, p + "\n    atenção: JOOM_CHROME aponta para " + quebrado + ", que não existe — está sendo ignorado",
      "Corrija a variável ou apague-a.");
  }
  if (p) return resultado("Navegador", true, p);
  if (quebrado) {
    return resultado("Navegador", false, "JOOM_CHROME aponta para um arquivo que não existe: " + quebrado,
      "Corrija a variável ou apague-a — sem ela o projeto acha o navegador sozinho, e instala um se não houver nenhum.");
  }
  return resultado("Navegador", false, "nenhum encontrado", "node instalar.js");
}

/* O instalador do Chromium vem DENTRO do playwright-core (cli.js install), que
   já é dependência. Chamar `npx playwright install` no lugar disso baixaria um
   segundo pacote só para executar um comando que já está em node_modules — e
   numa versão possivelmente diferente da que a esteira usa para abrir.

   Só baixa se não houver NENHUM navegador: o browser.js aceita o Chrome ou o
   Edge que a pessoa já tem instalado, e 150 MB de download para uma máquina
   que já tem Chrome é desrespeito com a internet dos outros. */
function garantirNavegador(log) {
  log = log || function () {};

  var jaTem = Browser.caminho();
  if (jaTem) return resultado("Navegador", true, jaTem);

  if (!autoinstalacaoLigada()) {
    return resultado("Navegador", false, "nenhum encontrado, e a autoinstalação está desligada (JOOM_SEM_AUTOINSTALL=1)",
      "node node_modules/playwright-core/cli.js install chromium");
  }

  var cli = path.join(RAIZ, "node_modules", "playwright-core", "cli.js");
  if (!fs.existsSync(cli)) {
    var dep = garantirDependencias(log);
    if (!dep.ok) return resultado("Navegador", false, "não deu para instalar sem as dependências", dep.comoResolver);
  }

  log("  nenhum navegador na máquina — baixando o Chromium (uma vez só, ~150 MB)…");
  var r = rodar(process.execPath, [cli, "install", "chromium"]);
  if (!r.ok) {
    return resultado("Navegador", false, "o download do Chromium falhou — " + r.erro,
      "Duas saídas:\n" +
      "  • instale o Google Chrome normalmente — o projeto usa o que já existe;\n" +
      "  • ou aponte um que você já tenha: JOOM_CHROME=/caminho/do/chrome");
  }

  /* O caminho é memorizado na primeira pergunta, e a pergunta já foi feita lá
     em cima, quando ainda não havia navegador. Sem reabrir a busca, o resto
     desta execução continuaria achando que não tem nada instalado. */
  var achado = Browser.redescobrir();
  if (!achado) {
    return resultado("Navegador", false, "o instalador terminou mas o binário não foi encontrado em " + Browser.pastaPlaywright(),
      "JOOM_CHROME=/caminho/do/chrome aponta o seu.");
  }
  return resultado("Navegador", true, "baixado agora — " + achado);
}

/* ------------------------------------------------------------------pastas */

/* dados/ é ignorado pelo git inteiro (só o .gitkeep entra), então numa cópia
   recém-clonada as subpastas não existem. Cada script criava a sua na hora, e
   quem esquecia devolvia ENOENT no meio da esteira. */
var PASTAS = ["dados", "dados/fila", "dados/resultados", "dados/calculado", "dados/base", "dados/pedidos"];

function conferirPastas() {
  var faltando = PASTAS.filter(function (p) { return !fs.existsSync(path.join(RAIZ, p)); });
  if (!faltando.length) return resultado("Pastas de trabalho", true, PASTAS.length + " em ordem");
  return resultado("Pastas de trabalho", false, "faltando: " + faltando.join(", "), "node instalar.js");
}

function garantirPastas() {
  PASTAS.forEach(function (p) {
    var dir = path.join(RAIZ, p);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  });
  return resultado("Pastas de trabalho", true, PASTAS.length + " em ordem");
}

/* ------------------------------------------------------------------ sessão */

/* Aqui o módulo para de agir e passa a informar: ninguém faz login pelo dono da
   conta. O que dá para fazer é não deixar a pessoa descobrir isso só quando a
   esteira morrer no meio. */
function conferirSessao() {
  var p = Perfil.resolver();
  /* O QUE A ESTEIRA USA É O sessao.json, NÃO A PASTA DO PERFIL.
     `Perfil.resolver().logado` responde "o Chrome já abriu esta pasta alguma
     vez" — e o arquivo de cookies nasce no primeiro `--login`, mesmo que a
     pessoa feche a janela sem digitar nada.

     Foi o que aconteceu com um usuário novo em 27/08/2026: ele abriu o login,
     não logou, fechou — e o `--conferir` respondeu "ok Sessão JoomPro" e
     "Tudo pronto." no mesmo instante em que o painel dizia "sessão não
     extraída" e bloqueava a busca. Foi esse "Tudo pronto" que fez ele desistir
     do programa, e não o erro que veio antes: erro acontece, mas um programa
     que afirma estar pronto quando não está gasta a confiança de que ele
     precisa para o resto.

     Três estados, e a diferença entre eles é o que a pessoa faz a seguir. */
  var arqSessao = path.join(RAIZ, "scripts", "sessao.json");
  if (fs.existsSync(arqSessao)) {
    return resultado("Sessão JoomPro", true, "scripts/sessao.json gravado");
  }
  if (p && p.logado) {
    return resultado("Sessão JoomPro", false,
      "o perfil existe, mas a sessão não foi extraída",
      "node scripts/conectar-joompro.js --login  (entre na conta; a janela fecha sozinha)");
  }
  return resultado("Sessão JoomPro", false, "nenhum perfil logado", Perfil.comoResolver());
}

/* ------------------------------------------------------------------ skills */

/* As skills do agente ficam em `agente/skills/` — versionado, e é isso que vai
   no pacote — e são COPIADAS para `.claude/skills/` na máquina de quem instala.
   Duas razões para não nascerem já em `.claude/`:

     • `.claude/` é export-ignore INTEIRO, e por um motivo que custou caro: as
       skills que moram lá são do time, falam de branch e de caminho desta
       máquina, e foram junto na primeira publicação do espelho, em 19/08;
     • copiar deixa a pessoa ajustar a cópia dela sem que a próxima atualização
       do painel apague o ajuste.

   Nunca sobrescreve: skill que já existe no destino fica como está. */
/* A raiz é parâmetro (e não a constante do módulo) para que a trava
   scripts/testar-skills.js possa exercitar a cópia de verdade numa pasta
   descartável: um instalador que só se prova na máquina onde foi escrito é
   exatamente o que a Regra Zero proíbe. */
function origemSkills(raiz) { return path.join(raiz || RAIZ, "agente", "skills"); }
function destinoSkills(raiz) { return path.join(raiz || RAIZ, ".claude", "skills"); }

function skillsDoPacote(raiz) {
  var origem = origemSkills(raiz);
  try {
    return fs.readdirSync(origem).filter(function (nome) {
      return fs.existsSync(path.join(origem, nome, "SKILL.md"));
    });
  } catch (e) { return []; }
}

/* Na oficina o `.claude/` é do time e é versionado: copiar para lá encheria o
   `git status` de arquivo não rastreado e misturaria as skills do cliente com
   as internas, sem ninguém saber qual é qual depois. `docs/time/` só existe na
   oficina — é o mesmo critério que o empacotar.js usa para decidir o que não
   viaja. */
function ehAOficina(raiz) {
  return fs.existsSync(path.join(raiz || RAIZ, "docs", "time"));
}

function conferirSkills(raiz) {
  var todas = skillsDoPacote(raiz);
  if (!todas.length) return resultado("Skills do agente", true, "nenhuma no pacote");
  if (ehAOficina(raiz)) return resultado("Skills do agente", true, todas.length + " no pacote (oficina: não se instalam aqui)");

  var faltando = todas.filter(function (n) {
    return !fs.existsSync(path.join(destinoSkills(raiz), n, "SKILL.md"));
  });
  if (!faltando.length) return resultado("Skills do agente", true, todas.length + " instaladas");
  return resultado("Skills do agente", false, "faltando: " + faltando.join(", "), "node instalar.js");
}

function garantirSkills(log, raiz) {
  log = log || function () {};
  var todas = skillsDoPacote(raiz);
  if (!todas.length) return resultado("Skills do agente", true, "nenhuma no pacote");
  if (ehAOficina(raiz)) return resultado("Skills do agente", true, todas.length + " no pacote (oficina: não se instalam aqui)");

  var copiadas = [];
  try {
    todas.forEach(function (nome) {
      var destino = path.join(destinoSkills(raiz), nome);
      if (fs.existsSync(path.join(destino, "SKILL.md"))) return;
      fs.mkdirSync(destino, { recursive: true });
      fs.copyFileSync(path.join(origemSkills(raiz), nome, "SKILL.md"), path.join(destino, "SKILL.md"));
      copiadas.push(nome);
    });
  } catch (e) {
    return resultado("Skills do agente", false, "não deu para copiar — " + (e.message || e),
      "Copie a pasta agente/skills para .claude/skills à mão.");
  }

  if (copiadas.length) log("  skills do agente instaladas: " + copiadas.join(", "));
  return resultado("Skills do agente", true,
    copiadas.length ? copiadas.length + " instaladas agora" : todas.length + " já instaladas");
}

module.exports = {
  NODE_MINIMO: NODE_MINIMO,
  autoinstalacaoLigada: autoinstalacaoLigada,
  dentroDoNpm: dentroDoNpm,
  rodar: rodar,                   /* exportado para scripts/testar-instalacao.js */

  conferirNode: conferirNode,
  conferirDependencias: conferirDependencias,
  conferirNavegador: conferirNavegador,
  conferirPastas: conferirPastas,
  conferirSessao: conferirSessao,
  conferirSkills: conferirSkills,
  skillsDoPacote: skillsDoPacote,

  garantirDependencias: garantirDependencias,
  garantirNavegador: garantirNavegador,
  garantirPastas: garantirPastas,
  garantirSkills: garantirSkills
};
