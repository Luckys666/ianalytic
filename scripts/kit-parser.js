/* ============================================================
   kit-parser.js — quantas unidades cada ponta da conta entrega

   Duas perguntas, uma de cada lado da conta de um kit:

     unidadesPorVenda(titulo)      o ANÚNCIO entrega quantas peças por venda?
     quantidadeDaVariante(nome)    a VARIANTE do fornecedor é uma peça, um
                                   conjunto, ou uma caixa com preço por peça?

   Este arquivo só LÊ texto. Quem decide se a conta multiplica é o
   nucleo/conta-do-produto.js (custoDeEntrega), e ele só multiplica quando as
   DUAS respostas são explícitas.

   POR QUE "SÓ QUANDO AS DUAS PONTAS FALAM"
   Até 01/10/2026 este módulo só sinalizava, de propósito: a quantidade do
   fornecedor não existia em lugar nenhum do fluxo, e usar só a do anúncio
   seria pior que nada — um multiplicador errado não deixa o card estranho,
   deixa ele plausível e falso. Margem inflada em 6× parece boa oportunidade.

   A coleta voltou a gravar o nome da variante (PR #127), e é nele que o
   fornecedor escreve a quantidade — mas em dois sentidos opostos:
     · "Disco 107*1.2*16mm (800 pieces/box)" — EMBALAGEM: o preço que a
       JoomPro mostra é por disco ("De 859 un"); a caixa é só como chega;
     · "3-inch 9pcs set", "4pcs agulhas [saco]" — CONJUNTO: o preço é do
       conjunto inteiro.
   Confundir os dois erra a conta em centenas de vezes. Por isso cada padrão
   abaixo exige a palavra que diz qual dos dois é ("/box", "set", "pcs" na
   frente); "100 pieces" solto não diz, e volta nulo.

       node scripts/testar-kit.js    # golden set das duas pontas
   ============================================================ */

/* ─────────── o anúncio ─────────── */

/* Conservador de propósito: exige a palavra (kit/jogo/conjunto/par/peças/
   unidades) junto do número. Número solto é quase sempre medida disfarçada de
   quantidade — "chave 24", "125mm", "1000W". */
var PADROES = [
  /\b(?:kit|jogo|conjunto)\s+(?:com\s+)?(\d{1,3})(?![\d.,/])(?!\s*(?:em|in)\s*1\b)\b/,
  /(?<![\d.,])(\d{1,3})\s*(?:pe(?:ç|c)as?|pcs?|p(?:ç|c)s|unidades?|un\b|uni\b)/,
  /\bc\/\s*(\d{1,3})\s*(?:pe(?:ç|c)as?|un)/
];

/* O número que ABRE o título é a quantidade ("5 Discos De Corte", "24x
   Disco", "3 Disco de Corte") — menos quando o que vem depois é unidade de
   medida ("45 Graus", "2 Em 1", "220v"). Medido na busca "disco de corte"
   de 01/10/2026: 6 dos 8 kits que este módulo perdia abriam assim. */
var ABRE = /^\s*(\d{1,3})\s*x?\s+discos?\b/;

/* O KIT TEM QUE SER DO PRODUTO, NÃO DO ACESSÓRIO. "Esmerilhadeira ... + Jogo
   De Chave Catraca 40 Peças" vende UMA esmerilhadeira — os 40 são do brinde.
   Enquanto este módulo só sinalizava, o erro era um aviso a mais; com o
   multiplicador, viraria o custo da máquina × 40. Então a quantidade só é
   procurada na CABEÇA do título, antes do primeiro " + " ou " com " — exceto
   "kit com N", "jogo com N", que é a própria quantidade. */
function cabeca(t) {
  var re = /\s*\+\s*|\s(?:com|acompanha)\s/g;
  var m;
  while ((m = re.exec(t)) !== null) {
    var antes = t.slice(0, m.index);
    var depois = t.slice(re.lastIndex);
    if (/com/.test(m[0]) && /^\d+\s*(?:unidades?|un\b|pe[çc]as?\b)/.test(depois) &&
        (/\b(?:kit|jogo|conjunto)\b/.test(antes) || /^\d+\s*(?:unidades?|un|pe[çc]as?)\s*$/.test(depois))) continue;
    if (/\b(?:kit|jogo|conjunto)$/.test(antes) && /com/.test(m[0])) continue;
    return antes;
  }
  return t;
}

/* Devolve o número de unidades por venda, ou null quando não dá para afirmar.
   Fora da faixa 2..500 é ruído: 0 e 1 não são kit, e acima de 500 é medida
   (potência, comprimento, código) com uma palavra de quantidade por perto. */
function unidadesPorVenda(titulo) {
  if (!titulo) return null;
  var t = cabeca(String(titulo).toLowerCase());
  var pads = PADROES.concat([ABRE]);
  for (var i = 0; i < pads.length; i++) {
    var m = t.match(pads[i]);
    if (!m) continue;
    var n = parseInt(m[1], 10);
    if (n > 1 && n <= 500) return n;
  }
  if (/\bpar\s+de\b/.test(t)) return 2;
  return null;
}

/* ─────────── a variante do fornecedor ─────────── */

/* EMBALAGEM: "N pieces/box", "N pcs/caixa", "1000 piece/piece [carton]",
   "1000/Piece" — a quantidade é de como a mercadoria chega, e o preço por
   variante da JoomPro é por peça. Vem antes do conjunto: "800 pieces/box"
   também casaria com "N pieces". */
var EMBALAGEM = [
  /(?<![\d.,])(\d{1,6})\s*(?:pieces?|pcs?|p(?:ç|c)s|pe(?:ç|c)as?|un(?:idades)?)?\s*\/\s*(?:box|caixa|carton|ctn|case|barrel|barril|bag|saco|pack|piece|pe(?:ç|c)a)\b/,
  /(?<![\d.,])(\d{1,6})\s*(?:pieces?|pcs?)\s+per\s+(?:box|carton|case|bag|pack)\b/
];

/* CONJUNTO: a palavra "set/kit/conjunto/jogo" junto do número, ou "Npcs"
   abrindo o nome ("4pcs agulhas [saco] 24g", "11pcs (3 pcs 22mm + ...)").
   O preço da variante é o do conjunto inteiro. */
var CONJUNTO = [
  /(?<![\d.,])(\d{1,3})\s*(?:pcs?|p(?:ç|c)s|pe(?:ç|c)as?|pieces?)\s*(?:set|kit|conjunto|jogo)\b/,
  /\b(?:set|kit|conjunto|jogo)\s*(?:of|de|com|c\/)?\s*(\d{1,3})(?![\d.,/])(?!\s*(?:em|in)\s*1\b)\b/,
  /^\s*(\d{1,3})\s*(?:pcs?|p(?:ç|c)s)\b/,
  /* "pack of 3", "3-pack", "6 pack": o preço é do pacote com N peças. Achado na
     busca de prova de 10/12/2026: "Steel wire [pack of 3]" contra um anúncio
     "Kit 3" ficava a confirmar com o preço de uma. A embalagem ("10 pcs/pack")
     é conferida antes e não chega aqui. "N pack" solto também é conjunto: nos
     180 nomes assim daquela máquina o preço sobe com N na mesma página
     ("1 pack" R$ 12,94 → "3-pack" R$ 28,49; "3-pack" R$ 42,98 → "5-pack"
     R$ 70,55; "5 pack" R$ 14,06 → "10 pack" R$ 21,67) — é o do pacote. */
  /\bpack\s+of\s+(\d{1,3})(?![\d.,/])\b/,
  /(?<![\d.,/])(\d{1,3})\s*-?\s*packs?\b(?!\s*of\b)/
];
/* Os dois de "pack" contam PACOTES. Se o nome traz também uma contagem de
   peças ("2 Pack 10pcs" = 20 peças, "3 Pack (12 pcs)"), o número do pack não
   é o de peças e multiplicar por ele erraria — fica a confirmar (revisão do
   PR #178). */
var PRIMEIRO_PACK = 3;
var OUTRA_CONTAGEM = /\d\s*(?:pcs?|p(?:ç|c)s|pe(?:ç|c)as?|pieces?)\b/;

/* UNIDADE explícita: "1 pc", "1 piece", "1 unidade" — o fornecedor diz que
   vende avulso, e isso também é resposta. */
var UNIDADE = /(?:^|[^\d])1\s*(?:pcs?|pieces?|pe(?:ç|c)a|unidade|un)\b/;

/* A mesma unidade precisa ser reconhecida nas DUAS pontas, inclusive
   colada ao numero. Pares nao comprovam quantidade de pecas avulsas. */
function temPares(texto) {
  return /(?:^|[^\p{L}])(?:par(?:es)?|pairs?)(?!\p{L})/iu.test(String(texto || ""));
}

/* Devolve { tipo: "embalagem" | "conjunto" | "unidade" | "incerta", n } ou null quando o
   nome não diz. `n` da embalagem é a quantidade da caixa (informativa: o
   preço já é por peça); `n` do conjunto é quantas peças o preço compra.
   Pares ficam incertos enquanto sua unidade nao for normalizada. */
function quantidadeDaVariante(nome) {
  if (!nome) return null;
  var s = String(nome).toLowerCase();
  /* Par e peca sao unidades diferentes. Sem normalizacao confirmada,
     nem "kit2pares" nem "1 pair" autorizam multiplicar como pecas. */
  if (temPares(s)) return { tipo: "incerta", n: null };
  var i, m, n;
  for (i = 0; i < EMBALAGEM.length; i++) {
    m = s.match(EMBALAGEM[i]);
    if (m) {
      n = parseInt(m[1], 10);
      if (n > 1 && n <= 100000) return { tipo: "embalagem", n: n };
    }
  }
  for (i = 0; i < CONJUNTO.length; i++) {
    if (i >= PRIMEIRO_PACK && OUTRA_CONTAGEM.test(s)) break;
    m = s.match(CONJUNTO[i]);
    if (m) {
      n = parseInt(m[1], 10);
      if (n > 1 && n <= 500) return { tipo: "conjunto", n: n };
    }
  }
  if (UNIDADE.test(s)) return { tipo: "unidade", n: 1 };
  return null;
}

function indicioDeQuantidade(titulo) {
  var texto = String(titulo || "").toLowerCase();
  if(texto.indexOf("+")!==-1)texto=texto.slice(0,texto.indexOf("+"));
  var pecasDoAcessorio = /\scom\s+\d+\s*(?:pe[çc]as?|unidades?)\s+de\b/.exec(texto);
  if (pecasDoAcessorio && !/\b(?:kit|jogo|conjunto)\b/.test(texto.slice(0, pecasDoAcessorio.index))) texto = texto.slice(0, pecasDoAcessorio.index);
  var acessorio = /\s(?:\+|com|acompanha)\s+(?:kit|jogo|conjunto)\b/.exec(texto);
  if (acessorio) texto = texto.slice(0, acessorio.index);
  for (var i = 0; i < PADROES.length; i++) {
    var m = texto.match(PADROES[i]);
    if (m && Number(m[1]) > 1 && Number(m[1]) <= 500) return Number(m[1]);
  }
  return /\bpar\s+de\b/.test(texto) ? 2 : null;
}
function quantidadeAmbigua(titulo) {
  if (temPares(cabeca(String(titulo || "").toLowerCase()))) return true;
  if (/\b(?:jogo|conjunto)\b/i.test(cabeca(String(titulo || "").toLowerCase())) || /\bkit\b.*\b(ferramentas|panelas|chaves|soquetes)\b/i.test(String(titulo || ""))) return true;
  return !unidadesPorVenda(titulo) && !!(indicioDeQuantidade(titulo) ||
    (/\b(?:kit|jogo|conjunto)\b/i.test(cabeca(String(titulo || "").toLowerCase())) && !/\bkit\s+(?:com\s+)?1\b/i.test(String(titulo || ""))));
}
module.exports = { unidadesPorVenda: unidadesPorVenda, quantidadeDaVariante: quantidadeDaVariante,
  indicioDeQuantidade: indicioDeQuantidade, quantidadeAmbigua: quantidadeAmbigua };
