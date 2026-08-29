/* nucleo/links.js — ZONA TRAVADA
 *
 * O ÚNICO lugar do projeto que pode montar uma URL para joom.pro ou joompulse.com.
 * Não existe segundo caminho: uma trava de CI do repositório (que não acompanha
 * o pacote da release) reprova o PR se qualquer outro arquivo escrever um
 * domínio Joom.
 *
 * POR QUE ISSO EXISTE
 * A auditoria de 07/08/2026 achou a URL da JoomPro sendo construída em DOIS lugares
 * independentes do dado (montar-data.js e pesos-joompro.js, ambos com
 * "https://joom.pro" + cand.url) e consumida em três da renderização. Com a URL
 * espalhada, marcar a afiliação vira um jogo de caça — e um link novo escrito daqui
 * a três meses sai sem comissão, em silêncio.
 *
 * RATEIO
 * A comissão se divide POR IGUAL entre os parceiros de nucleo/parceria.json. O
 * rodízio é round-robin sobre um contador persistente: a cada N links, cada um dos
 * N parceiros recebeu exatamente um. Determinístico e reproduzível, então dá para
 * conferir depois pelo log.
 *
 * O QUE AINDA FALTA (depende do servidor)
 * Enquanto parceria.redirect.base for null, o rodízio é decidido aqui, na máquina
 * do cliente, e registrado em dados/rodizio.jsonl. Isso é justo, mas quem audita é
 * quem tem acesso ao arquivo — ou seja, o próprio cliente. Com o redirect no ar, a
 * URL gravada passa a ser a nossa e o rodízio vira decisão de servidor: aí a
 * contagem é nossa, o cliente não participa dela, e trocar campanha não exige
 * release. Trocar de um modo para o outro é preencher redirect.base.
 */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var PARCERIA = path.join(__dirname, "parceria.json");
var RODIZIO = path.join(RAIZ, "dados", "rodizio.json");
var DIARIO = path.join(RAIZ, "dados", "rodizio.jsonl");

var HOST_JOOMPRO = "https://joom.pro";
var HOST_JOOMPULSE = "https://joompulse.com";

/* ---------------------------------------------------------------- parceria */

var _cfg = null;

function cfg() {
  if (_cfg) return _cfg;
  try {
    _cfg = JSON.parse(fs.readFileSync(PARCERIA, "utf8").replace(/^﻿/, ""));
  } catch (e) {
    /* Sem parceria legível o produto não deixa de funcionar — ele deixa de
       creditar. Falhar alto aqui deixaria o cliente sem painel por um problema
       que é nosso, então o modo degradado avisa e segue sem marcação. */
    _cfg = { parceiros: [], redirect: { base: null }, _erro: String(e.message || e) };
  }
  return _cfg;
}

function parceiros() {
  var lista = (cfg().parceiros || []).filter(function (p) { return p && p.id; });
  return lista;
}

/* Modo degradado: os links saem crus e o painel avisa. É melhor que um link
   quebrado — o cliente ainda consegue comprar, e a falta de comissão aparece
   num aviso em vez de sumir.
   Repare que ter parceiro cadastrado NÃO basta: parceiro com marca vazia gera
   link cru igual, e esse é o estado em que o repo nasce. Se aqui só checasse a
   lista, a distribuição sairia sem comissão nenhuma e ninguém veria. */
function degradado() {
  if ((cfg().redirect || {}).base) return false;
  return !parceiros().some(function (p) { return p.joompro || p.joompulse; });
}

/* ----------------------------------------------------------------- rodízio */

function lerContador() {
  try {
    var c = JSON.parse(fs.readFileSync(RODIZIO, "utf8"));
    return typeof c.proximo === "number" ? c.proximo : 0;
  } catch (e) { return 0; }
}

function gravarContador(n) {
  try {
    fs.mkdirSync(path.dirname(RODIZIO), { recursive: true });
    fs.writeFileSync(RODIZIO, JSON.stringify({ proximo: n }, null, 2), "utf8");
  } catch (e) { /* disco cheio ou pasta somem: o rodízio recomeça do 0, ainda uniforme */ }
}

function registrar(parceiro, destino, referencia) {
  try {
    fs.mkdirSync(path.dirname(DIARIO), { recursive: true });
    fs.appendFileSync(DIARIO, JSON.stringify({
      parceiro: parceiro.id,
      destino: destino,
      ref: referencia || null
    }) + "\n", "utf8");
  } catch (e) { /* o log é para auditoria, nunca para bloquear a entrega do link */ }
}

/* Devolve o próximo parceiro do rodízio e avança o contador.
   Chamar isto UMA vez por link emitido — chamar duas vezes para o mesmo link
   pula um parceiro e desequilibra o rateio. */
function proximoParceiro() {
  var lista = parceiros();
  if (!lista.length) return null;
  var i = lerContador() % lista.length;
  gravarContador((i + 1) % lista.length);
  return lista[i];
}

/* ------------------------------------------------------------------- links */

function juntar(base, sufixo) {
  if (!sufixo) return base;
  return base + (base.indexOf("?") >= 0 ? "&" : "?") + sufixo.replace(/^[?&]/, "");
}

/* Monta o link final a partir do destino e do parceiro sorteado no rodízio.
   Com redirect.base preenchido, devolve a NOSSA URL e o joom.pro vai como
   parâmetro — é o que permite trocar campanha e contabilizar sem release. */
function comAfiliado(hostPadrao, caminho, parceiro, tipo) {
  var alvo = /^https?:/i.test(caminho) ? caminho : hostPadrao + caminho;
  if (!parceiro) return alvo;

  var marca = parceiro[tipo];
  if (!marca) return alvo;
  /* A marca do parceiro pode vir como query pronta ("ref=abc&utm_source=x") ou
     como URL completa de afiliado. No segundo caso o destino vai como parâmetro. */
  if (/^https?:/i.test(marca)) {
    return juntar(marca, "u=" + encodeURIComponent(alvo));
  }
  return juntar(alvo, marca);
}

/* Com o servidor no ar, o rodízio é DELE. Aqui o link só aponta para o nosso
   redirect com o destino final; quem escolhe o parceiro, credita e conta é o
   outro lado.
   Rodar o rodízio local também seria contar duas vezes a mesma emissão — o
   contador daqui andaria sem relação nenhuma com o que o servidor decidiu, e
   o `dados/rodizio.jsonl` viraria um registro que não bate com nada. */
function pelaNossaBase(caminho, hostPadrao, tipo) {
  var base = (cfg().redirect || {}).base;
  if (!base) return null;
  var semBarra = base.replace(/\/+$/, "");

  /* JÁ É UM LINK NOSSO? Devolve como está.

     Sem esta guarda, um link que já passou por aqui era embrulhado de novo —
     `/r/joompro?u=<o nosso próprio /r/joompro?u=…>`. O servidor desembrulha UMA
     camada, encontra no `u` um host que não é da Joom, recusa (com razão: é a
     mesma validação que impede redirect aberto) e manda o cliente para a
     vitrine. **Continuava creditando o parceiro**, e é por isso que não parecia
     defeito: o cliente só chegava sem o produto que estava olhando.

     Acontece quando a URL de entrada vem do histórico, onde o que ficou
     gravado já é o link final — o `server.js` monta a aba de conferência a
     partir do snapshot da base e chama o `joompro()` outra vez.

     Medido em 26/08/2026: 17 dos 59 candidatos da aba de conferência saíam
     assim, exatamente os que tinham snapshot; os outros 42 vinham de
     `dados/resultados/`, que guarda caminho cru, e saíam certos. */
  if (String(caminho).indexOf(semBarra + "/r/") === 0) return caminho;

  var alvo = /^https?:/i.test(caminho) ? caminho : hostPadrao + caminho;
  return semBarra + "/r/" + tipo + "?u=" + encodeURIComponent(alvo);
}

/* Caminho ausente virava TEXTO: `HOST_JOOMPRO + undefined` produz
   "https://joom.proundefined" — um link quebrado que ia para o card, para o
   data.js e para o arquivo append-only, de onde não sai mais. O
   `montar-data.js` chega a antecipar o candidato ausente (`res.candidatos[i]
   || {}`) e chamava daqui assim mesmo; o `joompulse()` já se protegia com
   `|| "/"` e o gêmeo não. Sem caminho o destino é a vitrine: credita o
   parceiro e abre, que é mais do que o link torto fazia. */
function caminhoOuRaiz(caminho) {
  return (typeof caminho === "string" && caminho.trim()) ? caminho.trim() : "/";
}

/* Link para uma página de produto/fornecedor da JoomPro.
   `caminho` é o que a coleta devolve ("/pt-br/products/<24hex>"). */
function joompro(caminho, referencia) {
  caminho = caminhoOuRaiz(caminho);
  var viaBase = pelaNossaBase(caminho, HOST_JOOMPRO, "joompro");
  if (viaBase) return viaBase;

  var p = proximoParceiro();
  var url = comAfiliado(HOST_JOOMPRO, caminho, p, "joompro");
  if (p) registrar(p, "joompro", referencia || caminho);
  return url;
}

/* Link de assinatura/entrada da JoomPulse — é por aqui que o cliente assina. */
function joompulse(caminho, referencia) {
  caminho = caminhoOuRaiz(caminho);
  var viaBase = pelaNossaBase(caminho, HOST_JOOMPULSE, "joompulse");
  if (viaBase) return viaBase;

  var p = proximoParceiro();
  var url = comAfiliado(HOST_JOOMPULSE, caminho, p, "joompulse");
  if (p) registrar(p, "joompulse", referencia || caminho);
  return url;
}

/* Host cru, para quem precisa CHAMAR a API (não para link clicável).
   Chamada de API não gera comissão e não entra no rodízio. */
function hostApi(qual) {
  return qual === "joompulse" ? HOST_JOOMPULSE : HOST_JOOMPRO;
}

/* O CUBO DA JOOM PULSE TEM DUAS PORTAS.
   O MCP (https://joompulse.com/mcp) exige um access token OAuth, e o único
   lugar de onde este projeto tirava esse token — o cofre do Claude Code — não
   promete guardá-lo: medido em 27/08/2026, ele grava `expiresAt: 0`, não tem
   `refreshToken` e chega a ficar com o `accessToken` vazio, porque o Claude
   Code mantém o token em memória. A busca parava três vezes por noite pedindo
   "abra o Claude Code e use o MCP uma vez".

   O dashboard consulta o MESMO cubo por esta rota, autenticado pela sessão do
   navegador (scripts/sessao-pulse.json) — credencial que este projeto sabe
   criar sozinho com `conectar-joompulse.js --login`, e que já está em disco
   para a busca por imagem. Mesmo formato CubeJS, uma dependência a menos.

   Devolve caminho RELATIVO: quem chama usa `hostApi("joompulse")` como
   baseURL, que é o que mantém o host num lugar só. */
function cuboDaSessao(query) {
  return "/dashboard/cubejs-api/v1/load?query=" +
    encodeURIComponent(JSON.stringify(query)) + "&queryType=multi";
}

/* Como está o rateio até agora — usado pelo painel e pelo relatório para
   mostrar que a divisão é uniforme, e por nós para conferir. */
function resumoRateio() {
  var contagem = {};
  parceiros().forEach(function (p) { contagem[p.id] = 0; });
  try {
    fs.readFileSync(DIARIO, "utf8").split("\n").forEach(function (linha) {
      if (!linha) return;
      try {
        var r = JSON.parse(linha);
        if (contagem[r.parceiro] != null) contagem[r.parceiro]++;
      } catch (e) { /* linha truncada por queda de energia: ignora, não invalida o resto */ }
    });
  } catch (e) { /* sem log ainda */ }
  return { parceiros: parceiros().map(function (p) { return p.id; }), emitidos: contagem };
}

module.exports = {
  joompro: joompro,
  joompulse: joompulse,
  hostApi: hostApi,
  cuboDaSessao: cuboDaSessao,
  proximoParceiro: proximoParceiro,
  resumoRateio: resumoRateio,
  degradado: degradado,
  HOST_JOOMPRO: HOST_JOOMPRO,
  HOST_JOOMPULSE: HOST_JOOMPULSE
};
