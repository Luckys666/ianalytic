/* ============================================================
   lote-ia.js — a PESQUISA INTEIRA numa chamada por etapa

   POR QUE EXISTE (rodada 3 dos cortes, 13/11/2026)
   Lucas: "tecnicamente falando é 1 pesquisa só. inclusive, talvez fosse mais
   barato meter todas as imagens numeradas em uma imagem só e usar uma tabela
   pra comparar tudo." Cada chamada ao `claude -p` paga uma parte fixa (o
   prompt de sistema, a definição da ferramenta, a escrita de cache) que não
   depende de quantos produtos vão nela.

   AS TRÊS ETAPAS FORAM MEDIDAS EM LOTE (Haiku, conjunto de referência de
   12–13/11, 15 produtos); só a FICHA ficou em lote:
     ficha   uma folha com a foto do anúncio de cada produto (P1, P2...) e uma
             tabela com os títulos → um JSON com a ficha de cada um.
             US$ 0,0049 numa chamada contra US$ 0,0186 em 15. LIGADA.
     foto    a pesquisa inteira numa chamada custou US$ 0,019–0,021 contra
             US$ 0,027 numa folha por produto, com o mesmo acerto. Não ligada:
             as rodadas de cada produto dependem da leitura de opção da
             rodada anterior, e o ganho é ~US$ 0,02 por pesquisa de 60.
     opção   todas numa chamada de texto: US$ 0,010 contra US$ 0,014 em 6, mas
             decidiu igual ao Fable 18 de 43 fornecedores (por produto, 30).
             Não ligada.

   A pergunta da ficha é a mesma da ficha por produto (ficha-produto.js): só
   muda quantos produtos vão juntos e como a resposta diz de qual é.
   ============================================================ */

function listaDeArquivos(arquivos) {
  return arquivos.map(function (a) { return "  " + a; }).join("\n");
}

/* ── FICHA ──
   produtos: [{ rot: "P1", nome, fatos: [texto...] }]; arquivos: as folhas
   com a foto do anúncio de cada um, rotulada com o mesmo `rot`. */
function promptFicha(produtos, arquivos) {
  var tabela = produtos.map(function (p) {
    return p.rot + " | " + String(p.nome).replace(/\s+/g, " ").trim() +
      (p.fatos && p.fatos.length ? " | já se sabe: " + p.fatos.join("; ") : "");
  }).join("\n");
  return "Você está montando a FICHA de cada produto abaixo, que um lojista vende no Mercado Livre. " +
    "A ficha vai servir para decidir se um fornecedor chinês está oferecendo O MESMO PRODUTO " +
    "ou outro parecido — e a resposta define se a margem calculada é real ou fantasia.\n\n" +
    "As fotos dos anúncios estão numa folha de contato (abra):\n" + listaDeArquivos(arquivos) + "\n" +
    "Cada quadro tem em cima o código do produto (P1, P2...), o mesmo da tabela.\n\n" +
    "PRODUTO | TÍTULO DO ANÚNCIO | o que já se sabe (lido do anúncio, não precisa deduzir)\n" + tabela + "\n\n" +
    "Para cada produto, cruze a foto com o título. Responda SÓ com um JSON assim, uma chave por produto:\n" +
    '{\n' +
    '  "P1": {"oQueE": "<o produto em 3 a 6 palavras>",\n' +
    '         "obrigatorias": [ {"item":"<característica>", "precisa":"<o que tem que ser>", "porque":"<por que sem isso é outro produto>"} ],\n' +
    '         "desejaveis":   [ {"item":"<característica>", "preferir":"<o que é melhor>"} ]},\n' +
    '  "P2": {...}\n' +
    "}\n\n" +
    "REGRAS PARA A LISTA DE OBRIGATÓRIAS (de cada produto):\n" +
    " • DUAS ou TRÊS, nunca mais. Cada exigência a mais reprova mais gente por detalhe.\n" +
    " • Escolha as que MAIS separam este produto dos parecidos. Se uma exigência é verdadeira " +
    "para quase todos os candidatos de uma busca por imagem, ela não decide nada e não deve entrar.\n" +
    " • Rótulo curto: 1 a 3 palavras (`item`).\n" +
    " • Só o que, se faltar, faz o produto ser OUTRO — e portanto faz a conta mentir.\n" +
    " • Sempre inclua o TIPO/FUNÇÃO (ex.: 'par de brincos prontos, não componente avulso').\n" +
    " • Inclua QUANTIDADE quando o anúncio vende conjunto (par, kit de N).\n" +
    " • Inclua MEDIDA quando o título traz (mm, cm, polegada).\n" +
    " • Inclua a COR quando o anúncio vende uma cor só e a foto mostra (prata x dourado é outro produto).\n" +
    " • NÃO ponha como obrigatório: acabamento fino, brilho, textura do metal, perfil do fio, " +
    "fundo/cenário da foto, marca do fornecedor. Isso é DESEJÁVEL.\n" +
    " • Material: obrigatório só quando muda o produto de categoria (prata 925 x plástico). " +
    "Banhado x folheado x aço dourado é DESEJÁVEL.\n" +
    " • Na dúvida entre obrigatória e desejável, escolha DESEJÁVEL.\n\n" +
    "Nada além do JSON.";
}

/* { P1: {oQueE, obrigatorias, desejaveis} } — só as que vieram bem formadas */
function lerFicha(txt) {
  var t = String(txt || ""), i = t.indexOf("{"), f = t.lastIndexOf("}");
  if (i < 0 || f <= i) return {};
  var j;
  try { j = JSON.parse(t.slice(i, f + 1)); } catch (e) { return {}; }
  var out = {};
  Object.keys(j || {}).forEach(function (k) {
    var v = j[k];
    if (!/^P\d+$/.test(k) || !v || !Array.isArray(v.obrigatorias) || !v.obrigatorias.length) return;
    out[k] = { oQueE: v.oQueE || null, obrigatorias: v.obrigatorias.slice(0, 3),
      desejaveis: Array.isArray(v.desejaveis) ? v.desejaveis.slice(0, 5) : [] };
  });
  return out;
}

module.exports = { promptFicha: promptFicha, lerFicha: lerFicha };
