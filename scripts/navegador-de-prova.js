"use strict";
/* scripts/navegador-de-prova.js — os argumentos do navegador das provas de tela
 *
 * As provas que abrem o painel num Chromium efêmero (testar-falha-visivel,
 * testar-ui-demanda) prendem TODA resolução de nome no próprio computador com
 * `--host-resolver-rules=MAP * 127.0.0.1`: nenhum pedido sai da máquina, mesmo
 * que a página tente.
 *
 * POR QUE `--no-proxy-server` VEM JUNTO, SEMPRE
 * No Windows o padrão do sistema é "detectar proxy automaticamente". Antes do
 * primeiro pedido de cada contexto novo, o Chromium procura o arquivo de
 * configuração em `http://wpad/wpad.dat` — e a regra acima desvia esse nome
 * para a porta 80 da própria máquina. O que acontece depende de quem está
 * nessa porta, e a prova não manda nela:
 *   - ninguém ouvindo: ~1,8 s perdidos por contexto (medido em 12/11/2026, nas
 *     builds 1208 e 1228: 1,8 s contra 0,05 s). Em 52 contextos, mais da metade
 *     do tempo da prova;
 *   - alguém ouvindo e demorando a responder: a navegação fica parada até o
 *     limite. Foi o `page.goto: Timeout 15000ms exceeded` do "carregamento
 *     inicial" (LUC-295, 30/10/2026), que parecia ser das respostas retidas de
 *     custos e regras e não era — a página nem tinha sido pedida.
 * Sem proxy não há o que detectar. A prova já fala só com 127.0.0.1.
 *
 * Quem trava isto: scripts/testar-navegador-de-prova.js.
 */

/* `destino` existe para a trava poder apontar a armadilha para uma porta que
   ela abriu; as provas usam o padrão. */
function argumentos(destino) {
  return [
    "--no-sandbox",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--no-proxy-server",
    "--host-resolver-rules=MAP * " + (destino || "127.0.0.1")
  ];
}

module.exports = { argumentos: argumentos };
