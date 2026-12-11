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

   ATUALIZA A CÓPIA INTOCADA, E SÓ ELA. Até 01/10/2026 a regra era "nunca
   sobrescreve": protegia o ajuste de quem usa e, de quebra, congelava a cópia
   intocada na versão em que a pessoa instalou. Medido: uma instalação com o
   `comecar` da v1.2.0 passava por aqui e continuava mandando o AGENTE ligar a
   Joom Pulse pelo MCP, um mês depois de isso deixar de ser verdade — e o
   --conferir respondia "3 instaladas", ok.

   Quem decide é a IMPRESSÃO (sha256) de cada SKILL.md. Ao copiar, ela fica
   gravada em .claude/skills-do-pacote.json; na próxima vez, para cada skill
   do pacote:
     · a cópia bate com o pacote atual ............ em dia, nada a fazer;
     · bate com uma impressão conhecida ........... cópia intocada de versão
       (a gravada, ou uma das já publicadas)        anterior → atualiza;
     · não bate com nada .......................... foi editada → fica como
                                                    está, e UMA linha diz qual
                                                    ficou para trás e onde está
                                                    a nova.
   Skill que não é do pacote nunca entra no laço: a de outro nome, que a
   pessoa criou, não é lida nem tocada. */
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

/* QUEM INSTALOU ANTES DO MANIFESTO não tem impressão gravada. Para esses, a
   lista abaixo: as impressões de TODAS as versões de cada SKILL.md que
   passaram pela main até o manifesto existir — cinco, tiradas do git
   (`git log -- agente/skills/<nome>/SKILL.md`). Todas, e não só as das tags,
   porque o README manda clonar a main: quem clonou pode estar em qualquer
   commit dela.

   A lista é CONGELADA. Daqui em diante toda cópia grava a própria impressão,
   então versão nova de skill não entra aqui. O scripts/testar-skills.js
   confere, contra o histórico, que ela cobre tudo o que veio antes.

   Se o manifesto se perder (alguém apagou o arquivo), uma cópia intocada de
   versão posterior a esta lista não é reconhecida e é tratada como editada:
   fica como está, com o aviso. O erro cai do lado seguro — o de não apagar o
   ajuste de ninguém. */
var SKILLS_PUBLICADAS = {
  "buscar-produto": [
    "cdae6105bb8b70916b237d6bb6b0f987d0e511b317c35202315e93bc0102c3fe"  /* 26/08, v1.2.0 */
  ],
  "comecar": [
    "1fb61cf4d7cc75874a14ff9ae3684258ba88a7369a6b48ad1746a2061b6422ca", /* 26/08, v1.2.0 (manda ligar a Joom Pulse pelo MCP) */
    "ce47759fc44960a3d4eab130d0f511ded8a6ea441ac0a7b0ad5c3fb7e2a93b0f"  /* 01/10, PR #120 */
  ],
  "destravar": [
    "e9afe13781ea5fc4b3f3b454e6f1cb2b05d657f08d8af5b93d8b5bbc87ac445a", /* 26/08, v1.2.0 */
    "bae1f252ea1b5d2c9a7913bea239dd93df1aeb6e0a0d00646703d9168e2a681a"  /* 03/09 */
  ]
};

function arquivoManifesto(raiz) { return path.join(raiz || RAIZ, ".claude", "skills-do-pacote.json"); }

/* BOM e CRLF fora da conta: a mesma skill, aberta e salva num editor do
   Windows, não pode virar "editada" só pelo fim de linha. */
function impressaoSkill(texto) {
  return require("crypto").createHash("sha256")
    .update(String(texto).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"), "utf8").digest("hex");
}

function lerManifesto(raiz) {
  try {
    var j = JSON.parse(fs.readFileSync(arquivoManifesto(raiz), "utf8"));
    return (j && j.impressoes) || {};
  } catch (e) { return {}; }
}

function gravarManifesto(raiz, impressoes) {
  var arq = arquivoManifesto(raiz);
  var conteudo = JSON.stringify({
    _leia_me: "Gerado pelo instalar.js. A impressão (sha256) de cada skill que ele copiou de " +
      "agente/skills/ para .claude/skills/. Cópia que ainda bate com a impressão é intocada e " +
      "acompanha as atualizações do pacote; a que você editou fica como está. Apagar este " +
      "arquivo não apaga skill nenhuma.",
    impressoes: impressoes
  }, null, 2) + "\n";
  var atual = null;
  try { atual = fs.readFileSync(arq, "utf8"); } catch (e) { /* ainda não existe */ }
  if (atual === conteudo) return;
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, conteudo, "utf8");
}

/* O diagnóstico de UMA skill — o mesmo para conferir e para garantir, então os
   dois nunca discordam sobre o que está desatualizado. */
function estadoDaSkill(nome, raiz, manifesto, publicadas) {
  var hPacote = impressaoSkill(fs.readFileSync(path.join(origemSkills(raiz), nome, "SKILL.md"), "utf8"));
  var arq = path.join(destinoSkills(raiz), nome, "SKILL.md");
  if (!fs.existsSync(arq)) return { estado: "faltando", impressao: hPacote };
  var hCopia = impressaoSkill(fs.readFileSync(arq, "utf8"));
  if (hCopia === hPacote) return { estado: "em dia", impressao: hPacote };
  var conhecida = hCopia === manifesto[nome] || (publicadas[nome] || []).indexOf(hCopia) >= 0;
  return { estado: conhecida ? "desatualizada" : "editada", impressao: hPacote };
}

function avisoDeEditada(nome) {
  return "  skill \"" + nome + "\" foi editada nesta máquina e ficou como está, na versão antiga — " +
    "a nova está em agente/skills/" + nome + "/SKILL.md (compare e traga o que quiser)";
}

/* `opcoes.publicadas` existe para a trava exercitar o caso "instalou antes do
   manifesto" sem depender do histórico do git, que o checkout do CI não traz. */
function conferirSkills(raiz, opcoes) {
  var todas = skillsDoPacote(raiz);
  if (!todas.length) return resultado("Skills do agente", true, "nenhuma no pacote");
  if (ehAOficina(raiz)) return resultado("Skills do agente", true, todas.length + " no pacote (oficina: não se instalam aqui)");

  var publicadas = (opcoes && opcoes.publicadas) || SKILLS_PUBLICADAS;
  var manifesto = lerManifesto(raiz);
  var por = { "faltando": [], "desatualizada": [], "editada": [], "em dia": [] };
  todas.forEach(function (n) { por[estadoDaSkill(n, raiz, manifesto, publicadas).estado].push(n); });

  var falta = [];
  if (por.faltando.length) falta.push("faltando: " + por.faltando.join(", "));
  if (por.desatualizada.length) falta.push("desatualizadas: " + por.desatualizada.join(", "));
  if (falta.length) return resultado("Skills do agente", false, falta.join("; "), "node instalar.js");
  return resultado("Skills do agente", true, todas.length + " instaladas" + (por.editada.length
    ? " (editadas por você, na versão antiga: " + por.editada.join(", ") + ")" : ""));
}

function garantirSkills(log, raiz, opcoes) {
  log = log || function () {};
  var todas = skillsDoPacote(raiz);
  if (!todas.length) return resultado("Skills do agente", true, "nenhuma no pacote");
  if (ehAOficina(raiz)) return resultado("Skills do agente", true, todas.length + " no pacote (oficina: não se instalam aqui)");

  var publicadas = (opcoes && opcoes.publicadas) || SKILLS_PUBLICADAS;
  var manifesto = lerManifesto(raiz);
  var copiadas = [], atualizadas = [], editadas = [];
  try {
    todas.forEach(function (nome) {
      var e = estadoDaSkill(nome, raiz, manifesto, publicadas);
      if (e.estado === "editada") {
        /* a impressão gravada continua a da última cópia intocada: se a pessoa
           desfizer o ajuste, a próxima atualização volta a chegar */
        editadas.push(nome);
        return;
      }
      if (e.estado !== "em dia") {
        var destino = path.join(destinoSkills(raiz), nome);
        fs.mkdirSync(destino, { recursive: true });
        fs.copyFileSync(path.join(origemSkills(raiz), nome, "SKILL.md"), path.join(destino, "SKILL.md"));
        (e.estado === "faltando" ? copiadas : atualizadas).push(nome);
      }
      /* em dia também grava: é como quem instalou antes do manifesto passa a tê-lo */
      manifesto[nome] = e.impressao;
    });
    gravarManifesto(raiz, manifesto);
  } catch (e) {
    return resultado("Skills do agente", false, "não deu para copiar — " + (e.message || e),
      "Copie a pasta agente/skills para .claude/skills à mão.");
  }

  if (copiadas.length) log("  skills do agente instaladas: " + copiadas.join(", "));
  if (atualizadas.length) log("  skills do agente atualizadas para a versão do pacote: " + atualizadas.join(", "));
  editadas.forEach(function (nome) { log(avisoDeEditada(nome)); });

  function n(lista, um, varios) { return lista.length + " " + (lista.length === 1 ? um : varios); }
  var partes = [];
  if (copiadas.length) partes.push(n(copiadas, "instalada agora", "instaladas agora"));
  if (atualizadas.length) partes.push(n(atualizadas, "atualizada", "atualizadas"));
  if (editadas.length) partes.push(n(editadas, "editada por você, mantida", "editadas por você, mantidas"));
  return resultado("Skills do agente", true, partes.length ? partes.join(", ") : todas.length + " em dia");
}

/* A ÚNICA INSTRUÇÃO QUE TODO MUNDO LÊ

   É a última linha do `npm install`, e a primeira frase que este projeto diz a
   quem acabou de clonar — lida por quem ainda não sabe nada para desconfiar
   dela. Num clone limpo do GitHub, medido em 03/09/2026, ela estava errada nas
   duas pontas:

     · sem sessão, mandava `node instalar.js` — o comando que a pessoa ACABOU
       de rodar. Rodar de novo repete a mesma mensagem: um laço fechado no
       primeiro minuto de uso;
     · com sessão, mandava `node server.js`, que sobe o painel sem o vigia. Os
       botões gravam o pedido e ninguém o executa. Foi o que custou a sessão de
       28/08/2026, e quem tropeçou ali foi um agente com o projeto inteiro à
       disposição.

   Mora aqui, e não inline no instalar.js, para a trava poder CHAMAR a decisão
   nos dois estados em vez de procurar a frase no texto do arquivo. A primeira
   versão da trava fazia isso com regex e passou verde com a instrução errada
   de volta — um comentário no meio empurrou a frase para fora da janela que a
   expressão olhava. Comportamento se testa executando. */
function proximoPasso(temSessao) {
  return temSessao
    ? "  node abrir-painel.js   → painel + vigia em http://localhost:8777"
    : "  node scripts/conectar-joompro.js --login   (falta conectar sua conta JoomPro)";
}

module.exports = {
  NODE_MINIMO: NODE_MINIMO,
  proximoPasso: proximoPasso,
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
  SKILLS_PUBLICADAS: SKILLS_PUBLICADAS,   /* exportados para scripts/testar-skills.js */
  impressaoSkill: impressaoSkill,

  garantirDependencias: garantirDependencias,
  garantirNavegador: garantirNavegador,
  garantirPastas: garantirPastas,
  garantirSkills: garantirSkills
};
