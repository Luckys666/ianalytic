/* nucleo/disparar-conferencia.js — a coleta dispara a conferência das fotos
 * e anota na trava QUEM ela é (LUC-511).
 *
 * Mora aqui, e não no scripts/coleta.js, para o scripts/testar-prova-de-morte.js
 * executar este trecho de verdade (com o spawn simulado) sem carregar o
 * navegador que a coleta usa.
 */
"use strict";

var cp = require("child_process");
var path = require("path");
var Prova = require("./prova-de-morte.js");

/* DISPARA A CONFERÊNCIA DAS FOTOS E ANOTA QUEM ELA É (LUC-511)
   A identidade (número, hora de criação e executável) é lida aqui, logo
   depois do spawn, e é o trio que vai para a trava: só o número não diz se,
   mais tarde, aquele processo ainda é a conferência ou outro programa que
   herdou o número. Custa uma leitura de processo (~1 s no Windows). Se a
   leitura falhar, a identidade vai incompleta: a trava sabe que há
   conferência, e ninguém é encerrado pelo número.
   `script` é o nome do arquivo em scripts/ (conferir-ficha.js ou
   refinar-visao.js). `deps` existe para o teste executar este trecho com o
   spawn simulado. */
function dispararConferencia(script, ids, deps) {
  deps = deps || {};
  var Trava = deps.Trava || require("./trava.js");
  var leitor = deps.leitor || Prova.leitorDoSistema();
  var donoDaTrava = "";
  try { donoDaTrava = String(Trava.pidDoDono() || ""); } catch (e) { /* sem trava: o filho toma */ }
  var desde = leitor.agora();
  var bg = (deps.spawn || cp.spawn)(process.execPath,
    [path.join(__dirname, "..", "scripts", script)].concat(ids),
    { detached: true, stdio: "ignore",
      env: Object.assign({}, process.env, { JOOM_TRAVA_DA_ESTEIRA: donoDaTrava }) });
  /* O PROCESSO NÃO NASCEU (o sistema recusou o spawn): não há conferência a
     anotar nem a encerrar, e dizer "terminou sozinha" seria afirmar o que
     ninguém mediu. */
  if (!bg || !Prova.pidValido(bg.pid)) {
    try { if (bg && typeof bg.on === "function") bg.on("error", function () { /* já tratado aqui */ }); } catch (e) { /* só o aviso */ }
    return { pid: null, identidade: null, anotacao: "nao-nasceu" };
  }
  bg.unref();
  var quem = Prova.identidadeDe(bg.pid, process.pid, desde, { leitor: leitor });
  var anotacao = "sem-trava";
  /* a releitura da identidade, para quando a primeira veio incompleta */
  var completar = function () { return Prova.identidadeDe(bg.pid, process.pid, desde, { leitor: leitor }); };
  try { anotacao = Trava.anotarVisaoOuEncerrar(quem, !!donoDaTrava, completar); }
  catch (e) { /* sem trava (rodou o coleta.js solto): o TTL cobre */ }
  return { pid: bg.pid, identidade: quem, anotacao: anotacao };
}

module.exports = dispararConferencia;
