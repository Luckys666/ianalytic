/* nucleo/perfil.js — de onde sai o PERFIL do navegador
 *
 * Irmão do nucleo/browser.js: aquele decide QUAL binário abrir, este decide
 * COM QUAL perfil. Perfil é onde mora a sessão logada — sem ele a esteira não
 * tem como falar com a JoomPro.
 *
 * POR QUE ISSO EXISTE
 * O extrair-sessao.js procurava a sessão em um lugar só:
 *
 *     %LOCALAPPDATA%\ms-playwright-mcp
 *
 * Essa pasta é do MCP do Playwright. Quem nunca rodou aquele MCP não a tem — e
 * aí a esteira morre no primeiro passo, dizendo "sessão não extraída", sem
 * nenhuma pista de que o problema é uma pasta que nunca vai existir naquela
 * máquina. Em 11/08/2026 isso travou uma busca inteira: o Chrome estava logado
 * na JoomPro na aba ao lado, e não havia caminho entre uma coisa e outra.
 *
 * O PADRÃO AGORA É DO PROJETO: `_browser_profile/` na raiz do repositório.
 * É a mesma convenção que os outros projetos desta máquina já usam, fica junto
 * do código que o consome, e não depende de nenhum MCP ter rodado antes.
 *
 * POR QUE NÃO O PERFIL PESSOAL DO CHROME
 * Seria o mais cômodo — a sessão já está lá. Mas o Chrome mantém o arquivo de
 * cookies com lock exclusivo enquanto está aberto: nenhum modo de
 * compartilhamento abre, e o esentutl devolve JET_errFileAccessDenied. Só daria
 * para ler com o navegador fechado, o que não é pedido razoável para quem está
 * trabalhando. Um perfil dedicado nunca está aberto — é lido sempre.
 */

var fs = require("fs");
var path = require("path");
var os = require("os");

var RAIZ = path.join(__dirname, "..");

/* Nome fixo, não configurável à toa: o valor de um padrão é todo mundo achar
   no mesmo lugar. Para casos pontuais existe a variável de ambiente. */
var PADRAO = path.join(RAIZ, "_browser_profile");

/* Legado: onde o extrair-sessao.js procurava antes. Continua na lista para não
   quebrar quem já tinha a sessão lá. */
function legadoMcp() {
  if (!process.env.LOCALAPPDATA) return null;
  var base = path.join(process.env.LOCALAPPDATA, "ms-playwright-mcp");
  if (!fs.existsSync(base)) return null;
  /* aquela pasta guarda VÁRIOS perfis; vale o mais recente */
  try {
    var dirs = fs.readdirSync(base)
      .map(function (n) {
        var p = path.join(base, n);
        try { return fs.statSync(p).isDirectory() ? { p: p, m: fs.statSync(p).mtimeMs } : null; }
        catch (e) { return null; }
      })
      .filter(Boolean)
      .sort(function (a, b) { return b.m - a.m; });
    return dirs.length ? dirs[0].p : null;
  } catch (e) { return null; }
}

/* Um perfil "existe de verdade" quando tem banco de cookies — pasta vazia é
   perfil que nunca foi usado, e tratá-la como válida faria a esteira abrir um
   navegador deslogado e culpar a JoomPro pelo resultado vazio. */
function temCookies(dir) {
  if (!dir) return false;
  return ["Default/Network/Cookies", "Network/Cookies", "Default/Cookies", "Cookies"]
    .some(function (rel) { return fs.existsSync(path.join(dir, rel.replace(/\//g, path.sep))); });
}

/* Ordem: o que a pessoa mandou > o padrão do projeto > o legado do MCP.
   `paraCriar` devolve o padrão mesmo sem cookies — é o caminho de quem ainda
   vai logar pela primeira vez. */
function resolver(opcoes) {
  opcoes = opcoes || {};

  if (process.env.JOOM_PERFIL) {
    return { caminho: process.env.JOOM_PERFIL, origem: "JOOM_PERFIL", logado: temCookies(process.env.JOOM_PERFIL) };
  }
  if (temCookies(PADRAO)) {
    return { caminho: PADRAO, origem: "padrão do projeto (_browser_profile/)", logado: true };
  }
  var mcp = legadoMcp();
  if (temCookies(mcp)) {
    return { caminho: mcp, origem: "perfil do MCP do Playwright (legado)", logado: true };
  }
  if (opcoes.paraCriar) {
    return { caminho: PADRAO, origem: "padrão do projeto (a criar)", logado: false };
  }
  return null;
}

/* Mensagem única para os dois scripts que dependem disso — dizer "sessão não
   extraída" sem dizer o que fazer foi o que fez a busca de 11/08 parar sem
   ninguém entender. */
function comoResolver() {
  return [
    "Nenhum perfil de navegador com sessão foi encontrado.",
    "",
    "  1. node scripts/conectar-joompro.js --login   abre o navegador para você",
    "                                               entrar na sua conta JoomPro",
    "  2. node scripts/conectar-joompro.js          grava scripts/sessao.json",
    "",
    "O perfil fica em _browser_profile/ (fora do git). O login é uma vez só;",
    "depois disso o passo 2 basta, sempre que a sessão cair."
  ].join("\n");
}

module.exports = {
  PADRAO: PADRAO,
  resolver: resolver,
  temCookies: temCookies,
  comoResolver: comoResolver
};
