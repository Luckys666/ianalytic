/* ============================================================
   funcao-lexico.js — classificador FUNCIONAL leve (sincrono, <1ms)

   O erro que isto ataca: a busca por imagem da JoomPro acha a FORMA
   ("Fusca vermelho", "cabo com ponta") mas mistura FUNCOES diferentes
   (caixa de som x miniatura de carro; eixo flexivel x cabo de LED).
   A funcao esta no TITULO, nao na imagem. Aqui separamos por texto.

   Papel no hibrido: dar um resultado JA util em <1ms, sem NUNCA cortar
   um match por engano. O refino fino (e os "indefinido") fica com o LLM
   (refinar-funcao.js). Por isso o corte e CONSERVADOR: so vira "lixo"
   quem tem familia claramente diferente E nenhum sinal de funcao do alvo.

   Dois sinais de "mesma funcao", medidos em casos reais:
     A) FAMILIA FUNCIONAL — o alvo e o candidato caem na mesma familia
        conhecida (audio, ferramenta-rotativa, ...). Resolve o Fusca:
        "alto-falante/bluetooth" marca audio e protege a caixa de som
        mesmo quando o titulo dela diz "modelo de carro".
     B) SOBREPOSICAO DE TERMO-CHAVE — o candidato compartilha um bigrama
        ou 2+ palavras tecnicas do titulo do alvo. Resolve o eixo flexivel:
        o bigrama "eixo flexivel" aparece so nos 3 matches reais.

   FAMILIAS_LIXO sao familias que denunciam OUTRO produto (miniatura,
   enfeite, amostra). So cortam se o alvo NAO for dessa familia e o
   candidato NAO tiver sinal de funcao do alvo.

   Classes: "exato" | "contexto" | "lixo" | "indefinido".
   Exporta: classificar(alvo, titulo).
   ============================================================ */

/* familias de FUNCAO conhecidas (poucas, do nicho do projeto: eletronico,
   ferramenta, acessorio). Servem para reconhecer a funcao do alvo e casar. */
var FAMILIAS_FUNCAO = {
  audio:      /\bsom\b|audio|alto.?falante|speaker|subwoofer|caixa de som|caixa acustica|\bfone\b|headphone|earphone|\bbluetooth\b/i,
  ferramenta_rotativa: /retific|dremel|\bmoedor\b|furadeira|\bbroca\b|esmerilhad|eixo flexivel|maquina de grava|micro retif|amoladeira|lixadeira/i,
  iluminacao: /\bled\b|lampada|luminaria|holofote|farol|fita de luz|painel de luz/i,
  cabo_energia: /cabo de (alimenta|carreg|dados)|conector|adaptador|fonte de alimenta|plug|tomada/i,
  solda:      /estacao de solda|ferro de solda|nucleo de aquecim|solda/i,
};

/* familias que denunciam PRODUTO DIFERENTE (miniatura, enfeite, amostra) */
var FAMILIAS_LIXO = {
  miniatura:  /\b1:\d{1,3}\b|puxar para tr[aá]s|escala \d|colecion|die.?cast|miniatura|carrinho|brinquedo|modelo de carro|carro de liga|liga de (zinco|metal)|\bmaquete\b/i,
  enfeite:    /\benfeite|\badorno|ornament|estatueta|est[aá]tua|porta-len[cç]|\bresina\b/i,
  amostra:    /\bamostra\b|\bsample\b|apenas para teste|n[aã]o fa[cç]a( um)? pedido/i,
};

var STOP = new Set(("de da do para com sem por a o os as e ou no na nos nas um uma " +
  "the for with and to in of dois tres metro metros cm mm pol " +
  "pcs kit conjunto atacado fabrica fabricante direto venda transfronteirico " +
  "adequado aplicavel estoque novo nova alta qualidade multifuncional universal " +
  "eletrico eletrica manual portatil").split(/\s+/));

/* normalizacao FORTE: para extrair palavras-chave (tira tudo que nao e alfanum) */
function normalizar(s) {
  return String(s || "").toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/&#x?[0-9a-f]+;/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

/* normalizacao LEVE: para os regex de FAMILIA — PRESERVA pontuacao como o ":"
   de "1:32" (senao a flag de miniatura nunca casa). So baixa caixa e acento. */
function normalizarLeve(s) {
  return String(s || "").toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/&#x?[0-9a-f]+;/g, " ")
    .replace(/\s+/g, " ").trim();
}

function palavras(s) {
  return normalizar(s).split(" ").filter(function (w) {
    return w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w);
  });
}

function termosChave(alvo) {
  var ps = palavras(alvo);
  var bigramas = [];
  for (var i = 0; i < ps.length - 1; i++) bigramas.push(ps[i] + " " + ps[i + 1]);
  return { palavras: ps, bigramas: bigramas };
}

function familiasEm(txt, tabela) {
  var t = normalizarLeve(txt), out = [];
  for (var f in tabela) if (tabela[f].test(t)) out.push(f);
  return out;
}

/* sinal FORTE de funcao: alvo e candidato na MESMA familia funcional conhecida.
   Confiavel (audio protege caixa de som mesmo com "modelo de carro" no titulo). */
function funcaoForte(funcAlvo, titulo) {
  if (!funcAlvo.length) return false;
  var funcCand = familiasEm(titulo, FAMILIAS_FUNCAO);
  return funcCand.some(function (f) { return funcAlvo.indexOf(f) !== -1; });
}

/* sobreposicao de termo-chave do alvo, em NIVEIS. Bigrama tecnico ou 3+
   palavras = "alta" (basta p/ exato quando nao ha lixo/conflito, cobre
   produtos fora das familias conhecidas: parafuso, cosmetico...). 2 palavras
   = "media" (pode ser forma compartilhada — carro/fusca — vira so variacao). */
function nivelFraca(chave, titulo) {
  var t = " " + normalizar(titulo) + " ";
  var big = chave.bigramas.some(function (b) { return t.indexOf(b) !== -1; });
  var n = chave.palavras.filter(function (p) { return t.indexOf(p) !== -1; }).length;
  if (big || n >= 3) return "alta";
  if (n >= 2) return "media";
  return "nenhuma";
}

/* ─────────────  camada de ESPECIFICACAO (tamanho, bitola, volume...)  ─────────────
   Separa "exato" (mesma spec) de "variacao" (mesmo produto, tamanho/medida
   diferente). REGRA UNICA e GENERICA: le os tokens de especificacao do ALVO
   e ve se o candidato CONFLITA. O que importa (1 metro, M3, 350ml) vem do
   DADO, nao de regra por categoria — por isso nao afeta o proximo produto. */
var UNIDADES = { metro: "m", metros: "m", litro: "l", litros: "l", polegada: "pol",
  polegadas: "pol", pol: "pol", cm: "cm", mm: "mm", ml: "ml", mah: "mah",
  kg: "kg", w: "w", v: "v", g: "g", l: "l", m: "m" };

/* ── MATERIAL ──
   A dimensão que faltava, e a que mais custa caro em joia: forma igual,
   metal diferente. Em 11/08/2026 a busca de "berloque de avião" trouxe 35
   candidatos para um anúncio de prata 925 legítima; o mais barato saiu a
   R$ 0,08 (margem "100%") e era liga de zinco. A conta fecha lindamente e o
   produto é outro — quem paga R$ 66 por prata maciça não compra zamac.

   A separação que importa é MACIÇO x BANHADO x LIGA, não a cor do metal:
   "banhado a prata" tem base de cobre ou zinco e é outro produto, não uma
   variação do mesmo. Por isso "banhado/folheado/revestido" vence a menção ao
   metal — o título quase sempre cita os dois ("berloque banhado a prata 925",
   que é banhado, não prata). */
var MATERIAIS = [
  /* ordem importa: o primeiro que casar decide, e o revestimento vem antes
     justamente para não ser confundido com o metal maciço que ele cita
     ("berloque banhado a prata 925" é banhado, não prata).

     "prateado" e "dourado" ficaram DE FORA de propósito: são cor, não
     revestimento, e apareciam em títulos de prata legítima ("Prata 925
     Elegante Premium Prateado"). Cortar candidato bom é pior que deixar
     passar um duvidoso — quem julga a foto vem depois. */
  { chave: "revestido", re: /\b(banhad|folhead|revestid|plated|semi[\s-]?joia|semijoia)/ },
  /* LIGA VEM ANTES DOS METAIS MACIÇOS, pelo mesmo motivo que o revestimento:
     ela CITA o metal que não é. "Liga de Prata Xizang Prata Antiga" e "Contas
     de Liga de Prata Tibetana" saíam como PRATA porque a regra de prata era
     testada primeiro — e prata a R$ 0,20 é o sintoma clássico de margem falsa.
     Medido em 13/08/2026: era o material do fornecedor de um dos 9 produtos
     publicados de "berloque separador", contra um alvo de prata 925 legítima.

     `\bliga(s)?\b` solto entrou junto: o regex antigo exigia "de liga" ou
     "liga de zinco|metal|aluminio", e não pegava "Pingente Liga Esmalte
     Acessórios" — que é liga, como todo título traduzido do chinês que chega
     na vitrine da JoomPro. */
  { chave: "liga",      re: /\b(ligas?)\b|zamac|zamak|zinc\s+alloy|\balloy\b/ },
  { chave: "prata",     re: /\b(prata|s\s?925|925\s?(prata|silver)|silver)\b/ },
  { chave: "ouro",      re: /\b(ouro|gold|18k|750)\b/ },
  { chave: "aco",       re: /\b(aco|inox|inoxidavel|cirurgic|titanio|titanium)\b/ },
  { chave: "cobre",     re: /\b(cobre|copper|latao|bronze)\b/ }
];

function materialDe(texto) {
  var t = normalizarLeve(texto);
  for (var i = 0; i < MATERIAIS.length; i++) {
    if (MATERIAIS[i].re.test(t)) return MATERIAIS[i].chave;
  }
  return null;
}

/* ── MONTAGEM: a peça inteira x a peça que entra nela ──
   O erro que isto ataca é o PRODUTO-CONTAINER. A busca por imagem da JoomPro é
   por FORMA, e a foto de uma pulseira montada mostra os berloques pendurados
   nela — então a pulseira volta como candidata a FORNECEDORA de um berloque.
   Medido em 13/08/2026 no alvo "Berloque Separador Trevo Rosa Prata 925": entre
   os 20 candidatos elegíveis havia duas pulseiras, a R$ 2,76 e a R$ 30,06.

   É o mesmo erro que o modelos.js já corrige do lado da venda — lá, 42 de 100
   anúncios de "berloque" eram outro produto CITANDO a palavra — só que aqui do
   lado do custo, onde ele é pior: vira o custo publicado de um produto que não
   é aquele.

   COMO DECIDE: a palavra tem de ABRIR o título. É a régua do modelos.js — em
   português o produto abre a frase e o resto o qualifica:

       "Pulseira de Prata Antiga com Contas"  → montada    (é a pulseira)
       "Berloque para Pulseira Pandora"       → componente (é o berloque)
       "Contas Soltas de Cristal Facetado"    → componente (são as contas)

   POR QUE "ABRIR" E NÃO "VIR PRIMEIRO ENTRE AS DUAS" — medido, e é a diferença
   entre a peneira servir e destruir. A primeira versão classificava pela
   palavra que aparecesse antes no título, qualquer que fosse a posição. Sobre
   os 5.148 candidatos em disco isso cortava 1.278 (24,8%), e o exemplo que
   derrubou a ideia foi este:

       "Panjia Comércio Exterior 2025 Novo ALFINETE Pinóquio Coroa de Amor
        Noite de Neve Estrela PULSEIRA com Contas Joias DIY"

   É um berloque PARA pulseira. O produto é o alfinete; "pulseira com contas" é
   o contexto de uso, no fim da frase. A régua posicional lia "pulseira" antes
   de "contas" e cortava o fornecedor certo.

   A causa é estrutural, não um azar: o título do candidato vem traduzido do
   chinês e abre com a marca e o ano ("Panjia Comércio Exterior 2025 Novo"),
   não com o produto. Só a JANELA DE ABERTURA é confiável — quando o produto
   aparece ali, ele é mesmo o produto; quando aparece no meio da frase, pode
   ser destinação, compatibilidade ou enfeite.

   O alvo não tem esse problema (título do Mercado Livre, em português nativo),
   mas a mesma janela vale para os dois lados: uma régua que muda de lado é uma
   régua a mais para alguém entender errado depois.

   A lista é curta e conservadora de propósito. Ficaram DE FORA "argola" e
   "corrente", que são peça inteira e componente conforme o contexto — e cortar
   candidato bom é pior que deixar passar um duvidoso, porque quem julga a foto
   vem depois. */

/* Quantas palavras contam como "abertura". Quatro cobre o adjetivo que costuma
   vir antes ("Novo Pingente de Metal", "2025 Nova Pulseira") sem alcançar o
   meio da frase, que é onde mora a destinação. */
var ABERTURA = 4;
var MONTAGEM = [
  { chave: "montada",    re: /\b(pulseiras?|braceletes?|colar|colares|gargantilhas?|tornozeleiras?|an[ei][li]s?|brincos?)\b/ },
  { chave: "componente", re: /\b(berloques?|charms?|pingentes?|contas?|micangas?|missangas?|separador(es)?|espacador(es)?|entremeios?)\b/ }
];

/* "para pulseira" é DESTINAÇÃO, não produto: quem diz isso está vendendo o que
   ENTRA na pulseira. Sem esta regra, "Pendente para Pulseira DIY" e "Acessórios
   para Pulseira DIY" — os dois componentes legítimos — eram cortados como se
   fossem a pulseira, dentro da janela de abertura. É a mesma inversão que a
   régua posicional sofria, agora em quatro palavras em vez de vinte. */
var DESTINACAO = /\b(para|pra|p\/|compativel com|acessorios? (de|para))\s+$/;

function montagemDe(texto) {
  var abertura = normalizarLeve(texto).split(/\s+/).slice(0, ABERTURA).join(" ");
  var melhor = null;
  for (var i = 0; i < MONTAGEM.length; i++) {
    var m = MONTAGEM[i].re.exec(abertura);
    if (!m) continue;
    if (DESTINACAO.test(abertura.slice(0, m.index))) continue;
    if (melhor === null || m.index < melhor.index) {
      melhor = { chave: MONTAGEM[i].chave, index: m.index };
    }
  }
  return melhor ? melhor.chave : null;
}

/* ── O DISCO QUE CORTA × O DISCO QUE LIXA ──
   A busca por imagem de um disco de corte devolve tudo que é redondo e preso
   numa esmerilhadeira: lixa flap, disco de polimento, lixa de veludo com
   velcro. Mesma forma, mesma máquina, outra FUNÇÃO — e mais barato. Medido na
   busca real "disco de corte" (01/10/2026): um "Disco de Lixa de Veludo
   Vermelho com Flocos" saía "exato" para um kit de 50 discos de corte (a
   família ferramenta_rotativa casa a ferramenta E os acessórios dela), e virou
   o destaque a R$ 0,27.

   É a mesma regra do material e da montagem: DECLARADO DOS DOIS LADOS E
   DIFERENTE = outro produto. O anúncio declara que corta; o candidato declara,
   na abertura do título, que lixa ou pole — e não diz "corte" em lugar
   nenhum. Os dois lados têm de declarar, e por isso ela é estreita:
     - o anúncio tem de ABRIR com a peça (disco, lâmina, serra): numa
       "Esmerilhadeira ... Com 2 Discos De Corte" o produto é a máquina, e a
       esmerilhadeira "exato" do fornecedor tem de continuar exato;
     - o anúncio não pode ele mesmo ser de lixa ou polimento;
     - o candidato que cita "corte" em qualquer ponto fica de fora: "Discos de
       Corte para Exportação, Discos de Polimento" é o produto certo.
   Uma versão larga ("lixa sem corte", sem olhar a abertura) foi medida antes
   sobre os 2.100 candidatos da busca e cortava a esmerilhadeira — descartada.
   Esta pega 17 que hoje passam como exato/variação, todos lixa ou polimento.

   Clips de mola e "acessórios de almofada" para um disco não entram aqui: o
   título deles não tem palavra nenhuma do anúncio e já sai "indefinido". O que
   impede esses de virar destaque é a ordem do escolhas-da-funcao.js, não o
   léxico — palavra de acessório não é lista que se feche. */
var ACAO_CORTE = /\bcort(e|es|ar|a|ador|adora)\b/;
var ACAO_ABRASIVA = /\blixas?\b|\blixar\b|\blixamento\b|\bpolimento\b|\bpolir\b|\bflocad|\bflocos\b|\bflocagem\b|\bvelcro\b|\bfeltro\b|\bflap\b/;
var PECA_DE_CORTE = /\bdiscos?\b|\blaminas?\b|\bserras?\b/;

function aberturaDe(texto, n) {
  return normalizarLeve(texto).split(/\s+/).slice(0, n).join(" ");
}

/* o anúncio É um disco/lâmina/serra (abre com a peça), corta, e não lixa */
function discoQueCorta(alvo) {
  var t = normalizarLeve(alvo);
  return PECA_DE_CORTE.test(aberturaDe(alvo, 5)) && ACAO_CORTE.test(t) && !ACAO_ABRASIVA.test(t);
}

/* o candidato abre dizendo que lixa ou pole, e não corta em lugar nenhum.
   Seis palavras, e não as quatro da montagem: o título traduzido abre com
   "Direto da fábrica 75/80 lixa de flocagem", e a lixa está na quinta. */
function abreComoAbrasivo(titulo) {
  return ACAO_ABRASIVA.test(aberturaDe(titulo, 6)) && !ACAO_CORTE.test(normalizarLeve(titulo));
}

function extrairSpecs(texto) {
  var t = normalizarLeve(texto);
  var specs = {};
  function add(tipo, val) { (specs[tipo] = specs[tipo] || {})[val] = true; }

  /* material entra como spec para herdar a regra de conflito que já existe:
     mesmo tipo declarado dos dois lados, sem valor em comum = produtos
     diferentes. Candidato que não declara material segue passando — título
     incompleto não é prova de nada, e quem julga a foto é a visão. */
  var mat = materialDe(texto);
  if (mat) add("material", mat);
  /* numero + unidade: "1 metro", "350ml", "20 w", "5cm" */
  var re = /(\d+(?:[.,]\d+)?)\s*(metros?|litros?|polegadas?|pol|cm|mm|ml|mah|kg|w|v|g|l|m)\b/g, m;
  while ((m = re.exec(t)) !== null) {
    var uni = UNIDADES[m[2]] || m[2];
    add(uni, m[1].replace(",", "."));
  }
  /* bitola tipo M3, M4 (parafuso/rosca) */
  var mb, reB = /\bm(\d{1,2})\b/g;
  while ((mb = reB.exec(t)) !== null) add("bitola_m", mb[1]);
  /* tamanho de roupa/calcado */
  var mt, reT = /\b(pp|gg|xg|xl|xxl)\b/g;
  while ((mt = reT.exec(t)) !== null) add("tamanho", mt[1]);
  return specs;
}

/* CONFLITO = alvo e candidato citam o MESMO tipo de spec com valores que
   nao se cruzam. Ausencia no candidato NAO e conflito (titulo incompleto). */
function specsConflitam(alvo, titulo) {
  var a = extrairSpecs(alvo), c = extrairSpecs(titulo);
  for (var tipo in a) {
    if (!c[tipo]) continue;                       // candidato nao menciona -> nao penaliza
    var cruzou = Object.keys(a[tipo]).some(function (v) { return c[tipo][v]; });
    if (!cruzou) return true;                     // mesmo tipo, nenhum valor em comum -> variacao
  }
  return false;
}

function classificar(alvo, titulo) {
  if (!titulo) return "indefinido";
  var chave = termosChave(alvo);
  var funcAlvo = familiasEm(alvo, FAMILIAS_FUNCAO);

  var forte = funcaoForte(funcAlvo, titulo);
  var nivel = nivelFraca(chave, titulo);
  var famLixo = familiasEm(titulo, FAMILIAS_LIXO);
  /* familia de lixo so conta se o ALVO nao pertence a ela */
  var alvoLeve = normalizarLeve(alvo);
  var temLixo = famLixo.some(function (f) { return !FAMILIAS_LIXO[f].test(alvoLeve); });
  var conflitaSpec = specsConflitam(alvo, titulo);

  /* FAMILIA DE LIXO presente: so a funcao FORTE (familia funcional real, ex:
     audio) resgata — vira "variacao". O bigrama/3-palavras NAO resgata aqui,
     porque pode ser FORMA compartilhada: "Enfeites de Carro Fusca" casa o
     bigrama "carro fusca" do alvo sem ser caixa de som. Sem funcao forte, corta. */
  if (temLixo) {
    if (forte) return "variacao";   // audio + "modelo de carro" -> caixa de som formato carro
    return "lixo";                  // miniatura/enfeite e so forma em comum -> corta
  }

  /* MATERIAL DECLARADO DOS DOIS LADOS E DIFERENTE = outro produto, nao variacao.
     Numa joia o metal E o produto: prata 925 macica e liga de zinco tem a mesma
     forma, preco de outra faixa e comprador diferente. Medido em 11/08 sobre os
     3.297 candidatos da busca de berloque: 602 (18%) sao conflito de material, e
     iam TODOS para o modelo julgar por foto — decisao que o titulo ja tinha
     dado. Corta so quando os DOIS declaram: candidato sem material no titulo
     segue para a visao, porque titulo incompleto nao prova nada. */
  var matA = materialDe(alvo), matC = materialDe(titulo);
  if (matA && matC && matA !== matC) return "lixo";

  /* MONTAGEM DECLARADA DOS DOIS LADOS E DIFERENTE = produto-container.
     Mesma regra do material, pelo mesmo motivo: os dois têm a forma da foto e
     são produtos diferentes, de faixas de preço diferentes, para compradores
     diferentes. A pulseira que leva o berloque não é uma variação do berloque.
     Candidato que não declara segue passando — título incompleto não prova
     nada, e quem julga a foto vem depois. */
  var monA = montagemDe(alvo), monC = montagemDe(titulo);
  if (monA && monC && monA !== monC) return "lixo";

  /* O DISCO QUE CORTA × O QUE LIXA: mesma regra, outra dimensão — ver
     discoQueCorta/abreComoAbrasivo acima. */
  if (discoQueCorta(alvo) && abreComoAbrasivo(titulo)) return "lixo";

  /* sem lixo: familia funcional OU sobreposicao ALTA (bigrama tecnico) = exato;
     sobreposicao media (2 palavras) = variacao; nada = indefinido (LLM). */
  var funcaoOk = forte || nivel === "alta";
  if (funcaoOk)          return conflitaSpec ? "variacao" : "exato";
  if (nivel === "media") return "variacao";
  return "indefinido";
}

module.exports = {
  classificar: classificar,
  termosChave: termosChave,
  familiasEm: familiasEm,
  extrairSpecs: extrairSpecs,
  specsConflitam: specsConflitam,
  materialDe: materialDe,
  montagemDe: montagemDe,
  FAMILIAS_FUNCAO: FAMILIAS_FUNCAO,
  FAMILIAS_LIXO: FAMILIAS_LIXO,
};
