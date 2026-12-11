/* Consultas públicas: não lê contas, chaves nem variáveis de token. */
function dormir(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
async function chamar(caminho) {
  if (typeof caminho !== "string" || caminho[0] !== "/" || caminho.startsWith("//")) throw new Error("rota ML inválida");
  function pedir() { return fetch("https://api.mercadolibre.com" + caminho, { signal: AbortSignal.timeout(20000) }); }
  var res = await pedir();
  if (res.status === 429) { await dormir(2000); res = await pedir(); }
  return res;
}
module.exports = { chamar: chamar, dormir: dormir };
