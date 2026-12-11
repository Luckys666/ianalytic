"use strict";
/* Conta somente candidatos presentes, inclusive os de capturas antigas. */
function ausentes(candidatos) {
  return (candidatos || []).filter(function (c) {
    return c && !(typeof (c.titulo || c.nome) === "string" && (c.titulo || c.nome).trim());
  }).length;
}
module.exports = { ausentes: ausentes };
