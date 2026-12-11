/* ============================================================
   testar-gancho.js — TRAVA: o gancho confere a cópia que está commitando

       node scripts/testar-gancho.js

   ELA NÃO RODA NA CÓPIA DE QUEM BAIXOU, E ESTÁ CERTO
   O gancho é ferramenta do time: tanto ele quanto o settings.json do agente são
   `export-ignore`, ou seja, nenhum dos dois acompanha o pacote. Sem o arquivo
   para conferir, esta trava diz isso e sai verde, em vez de estourar.

   POR QUE ESTA TRAVA EXISTE
   O gancho é um PreToolUse do Claude Code: antes de todo `git commit`, o
   harness roda `scripts/gancho-travas.js` (que não acompanha o pacote) — com o
   cwd da SESSÃO. E o caminho declarado em `.claude/settings.json` é relativo.

   Numa máquina com vários worktrees, quem commita quase nunca é a pasta em que
   a sessão abriu: o agente escreve `cd "../hackaton-joom-tarefa" && git commit`.
   O harness continua rodando a cópia da pasta da sessão, e o cabeçalho do
   gancho afirmava o contrário — "cada worktree tem a sua cópia deste script,
   então cada um confere a si mesmo". A afirmação era falsa e ninguém via.

   Os dois estragos, os dois calados:

     1. o commit do worktree passa conferido pelos arquivos de OUTRA pasta.
        Verde sem ter olhado o que está sendo commitado — é a "trava que nunca
        rodou" com outra roupa;
     2. e o inverso, que aconteceu em 29/08/2026: a pasta principal tinha uma
        cópia solta não versionada (`JOOM-FABLE-100/`) que reprovava o
        `testar-docs`, e todo commit de TODO worktree ficou barrado por um
        defeito que não estava em nenhum deles.

   O QUE ELA CONFERE
   Que a raiz das travas sai do comando de commit (`cd ... &&` ou `git -C ...`),
   não do cwd da sessão; que um repositório que não é este projeto passa sem
   opinião em vez de ser barrado; e que a saída de emergência continua de pé.

   Nada aqui toca o repositório real: os projetos são montados em pasta
   temporária, e o gancho roda por cópia.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var cp = require("child_process");

var GANCHO = path.join(__dirname, "gancho-travas.js");

/* Na cópia de quem baixou o gancho não existe — ver o cabeçalho. Sair verde
   aqui não é fingir que conferiu: é dizer que não há o que conferir. */
if (!fs.existsSync(GANCHO)) {
  console.log("trava do gancho — nada a conferir nesta cópia\n");
  console.log("  o gancho de pre-commit é ferramenta do time e não acompanha");
  console.log("  o pacote. Ele só existe no repositório de desenvolvimento.\n");
  console.log("ok — sem gancho instalado, sem o que medir.");
  process.exit(0);
}

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-gancho-"));

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* Monta um projeto de mentira com UMA trava, que passa ou reprova conforme
   pedido. O nome da trava entra na mensagem, para o teste saber QUAL rodou. */
function montarProjeto(nome, passa) {
  var raiz = path.join(tmp, nome);
  fs.mkdirSync(path.join(raiz, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(raiz, "package.json"), JSON.stringify({
    name: nome,
    scripts: { testar: "node scripts/testar-" + nome + ".js" }
  }, null, 2), "utf8");
  fs.writeFileSync(path.join(raiz, "scripts", "testar-" + nome + ".js"),
    'console.log("a trava de ' + nome + ' falou");\n' +
    "process.exit(" + (passa ? "0" : "1") + ");\n", "utf8");
  fs.copyFileSync(GANCHO, path.join(raiz, "scripts", "gancho-travas.js"));
  return raiz;
}

/* Chama o gancho como o harness chama: pela cópia da pasta da SESSÃO, com o
   cwd da sessão, entregando o pedido em JSON na entrada padrão. */
function chamar(sessao, comando) {
  var r = cp.spawnSync(process.execPath, [path.join(sessao, "scripts", "gancho-travas.js")], {
    cwd: sessao,
    input: JSON.stringify({ cwd: sessao, tool_input: { command: comando } }),
    encoding: "utf8",
    timeout: 60000
  });
  var texto = (r.stdout || "").trim();
  if (!texto) return { decisao: "passou", texto: "" };
  var json;
  try { json = JSON.parse(texto); } catch (e) { return { decisao: "saída ilegível", texto: texto }; }
  if (json.hookSpecificOutput && json.hookSpecificOutput.permissionDecision === "deny") {
    return { decisao: "barrou", texto: json.hookSpecificOutput.permissionDecisionReason || "" };
  }
  return { decisao: "avisou", texto: json.systemMessage || "" };
}

var SESSAO_OK = montarProjeto("sessaook", true);
var SESSAO_RUIM = montarProjeto("sessaoruim", false);
var ALVO_OK = montarProjeto("alvook", true);
var ALVO_RUIM = montarProjeto("alvoruim", false);

/* 1. O caso que ninguém via: a sessão está numa pasta limpa e o commit vai para
      um worktree cuja trava reprova. Tem de barrar — e citar a trava do ALVO. */
var r1 = chamar(SESSAO_OK, 'cd "' + ALVO_RUIM + '" && git commit -m "x"');
conferir("commit em worktree que reprova é barrado", r1.decisao, "barrou");
conferir("e a trava citada é a do worktree, não a da sessão",
  r1.texto.indexOf("testar-alvoruim.js") >= 0, true);

/* 2. O inverso, que parou a máquina em 29/08: a pasta da sessão é que está
      suja. O commit do worktree não tem nada com isso. */
var r2 = chamar(SESSAO_RUIM, 'cd "' + ALVO_OK + '" && git commit -m "x"');
conferir("defeito da pasta da sessão não barra o commit do worktree",
  r2.decisao, "avisou");
conferir("e quem rodou foi a trava do worktree",
  r2.texto.indexOf("1/1") >= 0, true);

/* 3. A outra forma que aparece nos históricos deste repositório. */
var r3 = chamar(SESSAO_OK, 'git -C "' + ALVO_RUIM + '" commit -m "x"');
conferir("git -C também aponta a raiz", r3.decisao, "barrou");

/* 4. O `-C` manda sobre o `cd`: é ele que diz onde o git opera. */
var r4 = chamar(SESSAO_OK, 'cd "' + ALVO_OK + '" && git -C "' + ALVO_RUIM + '" commit -m "x"');
conferir("com os dois, vale o -C", r4.decisao, "barrou");

/* 5. Caminho relativo, resolvido contra o cwd da sessão. */
var r5 = chamar(SESSAO_OK, 'cd "../alvoruim" && git commit -m "x"');
conferir("caminho relativo resolve contra a sessão", r5.decisao, "barrou");

/* 6. Sem cd e sem -C, é a própria sessão que commita — o caso de sempre. */
conferir("commit na própria pasta continua sendo conferido",
  chamar(SESSAO_RUIM, 'git commit -m "x"').decisao, "barrou");

/* 7. Commit em um repositório que NÃO é este projeto. O gancho não tem o que
      dizer sobre ele; barrar seria inventar autoridade que ele não tem. */
var fora = path.join(tmp, "outro-repo");
fs.mkdirSync(fora, { recursive: true });
fs.writeFileSync(path.join(fora, "package.json"), '{"name":"outro","scripts":{"build":"x"}}', "utf8");
var r7 = chamar(SESSAO_OK, 'cd "' + fora + '" && git commit -m "x"');
conferir("commit fora deste projeto passa sem opinião", r7.decisao, "avisou");

/* 8. Mas um worktree DESTE projeto com o package.json quebrado continua
      barrado: sem lista de travas não dá para afirmar que o commit está bom.

      Só vale medir pelo lado do ALVO. Se quem está com o package.json
      inválido é a pasta da SESSÃO, o Node morre em ERR_INVALID_PACKAGE_CONFIG
      ao resolver o módulo de entrada — o gancho não chega a rodar, e nenhuma
      linha dele pode consertar isso. Está dito no cabeçalho do arquivo. */
var quebrado = montarProjeto("quebrado", true);
fs.writeFileSync(path.join(quebrado, "package.json"), "{ isto nao e json", "utf8");
conferir("package.json ilegível no worktree do commit barra",
  chamar(SESSAO_OK, 'cd "' + quebrado + '" && git commit -m "x"').decisao, "barrou");

/* 9. As duas portas que já existiam continuam abertas do mesmo jeito. */
conferir("JOOM_PULAR_TRAVAS=1 libera",
  chamar(SESSAO_RUIM, 'JOOM_PULAR_TRAVAS=1 git commit -m "x"').decisao, "avisou");
conferir("comando que não é commit passa mudo",
  chamar(SESSAO_RUIM, 'git status').decisao, "passou");

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}

console.log("");
console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
  : "OK: " + casos + " caso(s)");
process.exit(erros ? 1 : 0);
