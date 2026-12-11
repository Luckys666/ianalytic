/* ============================================================
   demanda-ml.js — mede a demanda do Mercado Livre desta busca

   Um lugar só para os três passos que medem o lado do MERCADO depois que a
   fila da venda existe: comissão real, avaliações e visitas. Não é script de
   linha de comando — é chamado pelo `buscar.js` (modo palavra-chave) e pelo
   `modo-foto.js` (modo foto).

       var Demanda = require("./demanda-ml.js");
       Demanda.medir(log);        // log é opcional

   POR QUE EXISTE
   O bloco morava inteiro dentro do `buscar.js`. Quando o `modo-foto.js`
   deixou de imprimir "rode visitas.js & avaliacoes.js em paralelo" e passou a
   rodar tudo sozinho, a escolha era copiar a lista ou extraí-la. Copiar já
   custou caro neste projeto mais de uma vez (a variação de acento do termo, o
   `catPath` dos dois montadores): a segunda cópia nunca é corrigida junto com
   a primeira. Então a lista mora aqui, e os dois modos chamam.

   A ORDEM IMPORTA, e cada linha tem motivo — todos medidos:

   1. A comissão vem PRIMEIRO de propósito: ela também consulta a JoomPulse, e
      o token de lá vale ~15 min. Rodando depois das visitas e das avaliações —
      que levam minutos — ela pegava o token já vencido e saía sem medir nada,
      em silêncio. Logo após a consulta do cubo, o token ainda está fresco.
      E a comissão do ML não é um número só: varia por categoria e por tipo de
      anúncio (medido: 12% a 19,01% contra o padrão de 16,5% do config). O
      `comissao-ml.js` mede a real na API oficial, o `montar-data` já lê o
      `comissoes.json` e o card já usa `venda.comissaoPct` — só que ninguém
      chamava o script. Em 11/08 o arquivo em disco era de dois dias antes, de
      OUTRA busca: 0% dos 59 anúncios da busca atual estavam cobertos, e todos
      entravam na conta com o percentual médio. Num produto de R$ 100, são até
      R$ 4,50 por venda de erro na margem.

   2. avaliacoes-PULSE, não `avaliacoes.js`. A API oficial responde 403 em
      /reviews/item/<id> desde 08/08/2026 — restrição de aplicação não
      certificada, não credencial vencida (no mesmo minuto /visits/items
      responde 200). O `avaliacoes.js` roda, sai com exit 0 e grava um arquivo
      VAZIO, que o `montar-data` aceita como medição legítima de zero: o painel
      perde as estrelas sem nada avisar. Foi o que aconteceu em 11/08.

   3. As visitas fecham a lista porque são a medição mais demorada.

   Vão ANTES da esteira, e não durante: quem injeta os três no `data.js` é o
   `montar-data`, no fim da esteira. Disparados junto, uma coleta rápida
   terminaria antes deles e publicaria o painel sem demanda — a corrida
   silenciosa que já custou caro neste projeto.

   Nenhum deles derruba a busca: quando a consulta pública falha, o dado fica indisponível,
   e o painel avisa que o corte por visitas não foi aplicado.

   JOOM_DEMANDA_PULAR=1 pula os três. Serve para a trava
   (`scripts/testar-foto.js`) rodar o caminho inteiro sem rede, e para quem já
   mediu a demanda e só quer remontar o painel.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var { execFileSync } = require("child_process");

var Demanda = require("../nucleo/demanda.js");
var Visitas = require("./visitas.js");

var PASSOS = [
  { script: "comissao-ml.js", oque: "comissão da tabela do ML" },
  { script: "avaliacoes-pulse.js", oque: "avaliações (via cubo)" },
  { script: "visitas.js", oque: "visitas por anúncio" }
];

function invalidar(script, motivo) {
  var nome = script === "visitas.js" ? "visitas.json" : script === "avaliacoes-pulse.js" ? "avaliacoes.json" : null;
  if (!nome) return;
  var pasta = process.env.JOOM_DEMANDA_DIR || path.join(__dirname,"..","dados","fila");
  var fila = JSON.parse(fs.readFileSync(path.join(pasta,"meli.json"),"utf8").replace(/^\uFEFF/,""));
  var refs = {}; try { refs = JSON.parse(fs.readFileSync(path.join(pasta,"referencias.json"),"utf8").replace(/^\uFEFF/,"")); } catch(e) { /* opcional */ }
  var quando = new Date().toISOString(), estados = {};
  Visitas.idsDaFila(fila,refs).forEach(function(id) { estados[id]=Demanda.normalizar({estado:"indisponivel",motivo:motivo,valor:null,pedido:fila.pedido,quando:quando,fonte:nome === "visitas.json" ? "mercado_livre" : "joom_pulse",escopo:"desconhecido"}); });
  fs.writeFileSync(path.join(pasta,nome),JSON.stringify({pedido:fila.pedido,geradoEm:quando,itens:{},erros:{},estados:estados},null,2),"utf8");
}
function medir(log) {
  var diga = log || function (m) { console.log(m); };

  if (String(process.env.JOOM_DEMANDA_PULAR || "") === "1") {
    diga("demanda do ML: pulada (JOOM_DEMANDA_PULAR=1)");
    return;
  }

  PASSOS.forEach(function (d) {
    var arq = path.join(__dirname, d.script);
    invalidar(d.script, "coleta_incompleta");
    if (!fs.existsSync(arq)) return;
    diga("medindo " + d.oque + "…");
    try {
      execFileSync(process.execPath, [arq], { stdio: "inherit" });
    } catch (e) {
      invalidar(d.script, "erro_rede");
      diga(d.script + " não completou — a busca segue sem " + d.oque +
        " (o painel diz que o corte não foi aplicado)");
    }
  });
  try {
    execFileSync(process.execPath, [path.join(__dirname, "etapa.js"), "venda",
      "Consulta encerrada; dados indisponíveis continuam pendentes"], { stdio: "ignore" });
  } catch (e) { /* progresso não derruba a busca */ }
}

module.exports = { medir: medir, PASSOS: PASSOS, invalidar: invalidar };
