#!/usr/bin/env node
/* instalar.js — o primeiro comando de quem acabou de baixar o projeto
 *
 *     node instalar.js              prepara a máquina e diz o próximo passo
 *     node instalar.js --conferir   só diagnostica, não mexe em nada
 *
 * POR QUE ISSO EXISTE
 * Este projeto deixou de ser "a pasta onde a gente trabalha" e virou algo que
 * outra pessoa baixa do GitHub. Essa pessoa não leu o AGENTS.md, não sabe o que
 * é Playwright e não tem por que saber. O que ela tem é um terminal aberto na
 * pasta e a pergunta "e agora?".
 *
 * A resposta tem que ser UM comando, e ele tem que funcionar na primeira vez.
 * Antes de 13/08/2026 a resposta eram quatro comandos no README, e o terceiro
 * (`node scripts/extrair-sessao.js`) tinha sido substituído havia dois dias sem
 * ninguém atualizar o texto — ou seja, o roteiro oficial de instalação estava
 * quebrado no meio, e só quem conhecia o projeto por dentro perceberia.
 *
 * O QUE ELE FAZ E O QUE NÃO FAZ
 * Instala o que dá para instalar (dependências, navegador, pastas) e explica o
 * que depende de uma pessoa (login na JoomPro). No fim, sempre, diz qual é o
 * PRÓXIMO passo — nunca termina com um relatório e ponto final.
 *
 * Pode rodar quantas vezes quiser: cada etapa confere antes de agir.
 */

var Instalar = require("./nucleo/instalar.js");

var ARGS = process.argv.slice(2);

var SO_CONFERIR = ARGS.some(function (a) {
  return a === "--conferir" || a === "-c" || a === "--dry-run";
});

/* Chamado pelo "postinstall" do package.json: `npm install` sozinho já termina
   com a máquina pronta, sem um segundo comando. É o que o usuário pediu — o
   Playwright se instalando na máquina de quem não tem.

   Duas diferenças em relação ao modo normal, e as duas existem porque aqui
   quem manda é o npm:
     • nunca sai com código de erro. Falhar o download do navegador não pode
       reprovar um `npm install` que deu certo — a pessoa ficaria com as
       dependências instaladas e a impressão de que nada funcionou;
     • fala pouco. A saída do npm já é longa, e ninguém lê um relatório de
       cinco linhas no meio dela. */
var POS_NPM = ARGS.indexOf("--pos-npm") !== -1;

/* Largura fixa para a coluna do nome: relatório desalinhado dá trabalho de ler,
   e este é o primeiro contato de alguém com o projeto. */
function linha(r) {
  var marca = r.ok ? "  ok  " : "  !!  ";
  var nome = r.nome + Array(Math.max(1, 20 - r.nome.length)).join(" ");
  return marca + nome + " " + r.detalhe;
}

function titulo(t) {
  console.log("");
  console.log(t);
  console.log(Array(t.length + 1).join("─"));
  console.log("");
}

/* O caminho curto de dentro do npm. Não usa `titulo` nem `linha`: aqui a saída
   é uma linha por coisa feita, e silêncio quando não havia nada a fazer. */
function posNpm() {
  Instalar.garantirPastas();
  Instalar.garantirSkills(function (m) { console.log(m.trim()); });

  var nav = Instalar.garantirNavegador(function (msg) { console.log(msg.trim()); });
  if (!nav.ok) {
    console.log("IAnalytic: o navegador não foi instalado agora (" + nav.detalhe + ").");
    console.log("            Rode `node instalar.js` quando quiser — nada mais depende disso para instalar.");
  }

  var sessao = Instalar.conferirSessao();
  console.log("");
  console.log("IAnalytic instalado. Próximo passo:");
  /* A frase mora no módulo, e o cabeçalho de `proximoPasso` diz por quê: ela
     já esteve errada nas duas pontas, e a trava precisa CHAMAR a decisão. */
  console.log(Instalar.proximoPasso(sessao.ok));
  console.log("");

  process.exit(0);
}

function main() {
  if (POS_NPM) return posNpm();

  titulo(SO_CONFERIR ? "IAnalytic — conferência" : "IAnalytic — instalação");

  var passos = [];

  /* A versão do Node vem primeiro e é eliminatória: instalar dependência com
     Node velho até funciona, e quebra depois, longe daqui. */
  var node = Instalar.conferirNode();
  console.log(linha(node));
  if (!node.ok) {
    console.log("");
    console.log(node.comoResolver);
    console.log("");
    process.exit(1);
  }
  passos.push(node);

  var log = function (msg) { console.log(msg); };

  var deps = SO_CONFERIR ? Instalar.conferirDependencias() : Instalar.garantirDependencias(log);
  console.log(linha(deps));
  passos.push(deps);

  /* Sem dependências não há como baixar navegador (o instalador do Chromium
     mora dentro do playwright-core), então nem tenta — tentar e falhar aqui
     produziria um segundo erro que só confunde o primeiro. */
  var nav;
  if (!deps.ok && !SO_CONFERIR) {
    nav = { nome: "Navegador", ok: false, detalhe: "não conferido (as dependências falharam antes)", comoResolver: null };
  } else {
    nav = SO_CONFERIR ? Instalar.conferirNavegador() : Instalar.garantirNavegador(log);
  }
  console.log(linha(nav));
  passos.push(nav);

  var pastas = SO_CONFERIR ? Instalar.conferirPastas() : Instalar.garantirPastas();
  console.log(linha(pastas));
  passos.push(pastas);

  var skills = SO_CONFERIR ? Instalar.conferirSkills() : Instalar.garantirSkills(log);
  console.log(linha(skills));
  passos.push(skills);

  var sessao = Instalar.conferirSessao();
  console.log(linha(sessao));
  passos.push(sessao);

  /* ------------------------------------------------- o que fazer em seguida */

  var falhas = passos.filter(function (p) { return !p.ok; });

  console.log("");

  if (!falhas.length) {
    console.log("Tudo pronto.");
    console.log("");
    console.log("  node server.js                       abre o painel em http://localhost:8777");
    console.log('  node scripts/buscar.js "berloque"    faz uma busca inteira pelo terminal');
    console.log("");
    return;
  }

  /* Uma falha por vez: mandar a pessoa resolver quatro coisas ao mesmo tempo é
     como não mandar resolver nenhuma. A primeira da lista é a que destrava. */
  var primeira = falhas[0];
  /* "Falta 4 coisas" — o verbo tem de concordar. Detalhe pequeno, e é a
     primeira tela que quem instala lê: erro de português aqui faz o resto
     parecer menos cuidado do que é. */
  console.log(falhas.length > 1
    ? "Faltam " + falhas.length + " coisas. A primeira:"
    : "Falta uma coisa:");
  console.log("");
  console.log("  " + primeira.nome + " — " + primeira.detalhe);
  if (primeira.comoResolver) {
    console.log("");
    console.log("  " + String(primeira.comoResolver).split("\n").join("\n  "));
  }
  console.log("");

  if (falhas.length > 1) {
    console.log("Depois dela, ainda falta: " + falhas.slice(1).map(function (f) { return f.nome; }).join(", ") + ".");
    console.log("Rode `node instalar.js` de novo a cada passo — ele continua de onde parou.");
    console.log("");
  }

  /* Sessão pendente não é erro de instalação: a máquina está pronta, falta o
     login. Sair com código de erro aqui reprovaria a instalação em CI, onde
     nunca vai haver sessão. */
  var sohFaltaSessao = falhas.length === 1 && falhas[0].nome === "Sessão JoomPro";
  process.exit(sohFaltaSessao ? 0 : 1);
}

main();
