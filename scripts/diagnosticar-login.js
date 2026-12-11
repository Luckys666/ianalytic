/* Diagnóstico voluntário após entrar pelo painel. Sem navegador, escrita ou login. */
var Medida = require("../nucleo/sessao-medida.js");
(async function () {
  for (var servico of ["joompro", "joompulse"]) {
    console.log(servico + ": " + JSON.stringify(await Medida.diagnosticarAgora(servico)));
  }
})().catch(function () {
  console.error("Não foi possível medir. Tente novamente: node scripts/diagnosticar-login.js");
  process.exitCode = 1;
});
