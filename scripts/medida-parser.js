/* Medidas do anúncio e das variantes; não altera a fórmula da conta.
   Mantém a posição das medidas e a ordem técnica de broca, serra copo e parafuso.
   Nas demais peças, dimensões completas podem vir em ordem invertida.
   Furo/espessura muito menores não substituem a dimensão principal.
   Sem informação suficiente, a medida fica a confirmar. A escolha do preço e
   a proteção contra acessórios pertencem ao escolhas-da-funcao.js.
   Ausência de variante utilizável vai ao descarte com motivo e contador.
   Não interpreta número sem unidade, metro ou peso como dimensão.
   Provas: node scripts/testar-medida.js.
*/

/* ── TOLERÂNCIA ───────────────────────────────────────────────────────
   "115 mm e 4,5 polegadas são o mesmo disco?" Sim. 4,5" = 114,3 mm, e o
   mercado chama esse disco de 115 mm.

   Duas medidas no MESMO sistema (mm com mm, cm, ml, L): 1%. Isso cobre o
   arredondamento de quem escreve (22,23 contra 22,2) e mantém separados os
   tamanhos vizinhos que existem de verdade. O par mais próximo da linha de
   discos é 105 e 107 mm, a 1,9%.

   Polegada contra milímetro: 2%. A medida em polegada vira o tamanho métrico
   nominal mais próximo, e o maior desvio desses pares é 1,6%:
     4.1/2" = 114,3 → 115 (0,6%)    7" = 177,8 → 180 (1,2%)
     5"     = 127,0 → 125 (1,6%)    9" = 228,6 → 230 (0,6%)
     4"     = 101,6 → 100 (1,6%)   14" = 355,6 → 350 (1,6%)
   O vizinho que NÃO pode casar é 4" com 107 mm (5,3%), e 4.1/8" (104,8 mm)
   com 107 mm (2,1%). Os dois ficam fora. */
var TOL_MESMO_SISTEMA = 0.01;
var TOL_ENTRE_SISTEMAS = 0.02;

/* Medida bem menor que a do anúncio é espessura ou furo: o "1.2" e o "16" de
   "Disco 115*1.2*16mm". Uma variante cujas medidas são todas assim não diz o
   diâmetro, então ela não prova que o fornecedor tem outra medida. Nos discos
   reais o furo é no máximo 22% do diâmetro (22,23 mm num disco de 100), e a
   espessura fica abaixo de 6%. A régua de um terço passa longe dos dois e
   ainda pega o tamanho errado de verdade: uma lixa de 2" (50,8 mm) num anúncio
   de 115 mm está a 44%. */
var FRACAO_SECUNDARIA = 1 / 3;

var UNIDADES = {
  mm: { fator: 1, dim: "comprimento", sistema: "metrico", rotulo: "mm" },
  cm: { fator: 10, dim: "comprimento", sistema: "metrico", rotulo: "cm" },
  ml: { fator: 1, dim: "volume", sistema: "metrico", rotulo: "ml" },
  l: { fator: 1000, dim: "volume", sistema: "metrico", rotulo: "L" }
};

/* O que pode vir depois da unidade: qualquer coisa menos letra. O "x" fica
   de fora da proibição porque "115mmx1mm" existe. Letra acentuada conta como
   letra, senão "5 lâminas" virava 5 litros. */
var FIM = "(?![a-wyz\\u00e0-\\u00fc])";
var NUM = "(\\d+(?:[.,]\\d+)?)";
/* nada de dígito, ponto, vírgula ou barra antes: o número começa ali */
var INICIO = "(?<![\\d.,/])";
/* "pol" só quando a palavra acaba ali: "5 polido" não é polegada */
var MARCA_POL = '(?:"|pol(?:egadas?)?(?![a-z\\u00e0-\\u00fc])\\.?|inch(?:es)?(?![a-z]))';

var RE = {
  roscaCadeia: /(?<!\p{L})m(\d+(?:[.,]\d+)?)(?:\s*mm)?((?:\s*[x*]\s*\d+(?:[.,]\d+)?(?:\s*(?:mm|cm))?){1,3})(?![\d.,x*])(?!\p{L})/gu,
  rosca: /(?<!\p{L})m(\d+(?:[.,]\d+)?)(?![\d.,])/gu,
  /* "115*1.2*16mm", "115x1,0mm": a unidade do fim vale para a cadeia toda */
  cadeia: new RegExp(INICIO + NUM + "((?:\\s*[x*]\\s*\\d+(?:[.,]\\d+)?){1,3})\\s*(mm|cm)" + FIM, "g"),
  metrica: new RegExp(INICIO + NUM + "\\s*(mm|cm|ml|litros?|lts?|l)" + FIM, "g"),
  /* "4.1/2", "4 1/2", "4-1/2", com ou sem a marca: a fração mista é a
     notação de polegada nos títulos de disco ("Disco Bosch 4.1/2 115mm") */
  mista: new RegExp(INICIO + "(\\d{1,2})[.\\s-](\\d{1,2})\\/(\\d{1,2})(?!\\d)(?:\\s*" + MARCA_POL + ")?", "g"),
  /* "7/8\"" — fração solta só com a marca: "50/60hz" não é medida */
  fracao: new RegExp(INICIO + "(\\d{1,2})\\/(\\d{1,2})\\s*" + MARCA_POL, "g"),
  /* "7 Pol", "9 Polegadas", "4,5\"", "5inch", "3-inch" */
  polegada: new RegExp(INICIO + "(\\d{1,3}(?:[.,]\\d+)?)\\s*-?\\s*" + MARCA_POL, "g")
};

function numero(txt) {
  return parseFloat(String(txt).replace(",", "."));
}

function numeroBR(n) {
  var r = Math.round(n * 100) / 100;
  return String(r).replace(".", ",");
}

function metrica(n, unidade, texto) {
  var u = unidade === "mm" || unidade === "cm" || unidade === "ml" ? UNIDADES[unidade] : UNIDADES.l;
  /* "1.000ml" é mil mililitros, não um */
  if (u === UNIDADES.ml && /^\d{1,3}\.\d{3}$/.test(texto)) n = numero(texto.replace(".", ""));
  return {
    valor: n * u.fator, dim: u.dim, sistema: u.sistema,
    unidade: u.rotulo, numero: numeroBR(n), texto: numeroBR(n) + " " + u.rotulo
  };
}

function polegada(n, texto) {
  return {
    valor: n * 25.4, dim: "comprimento", sistema: "polegada",
    unidade: '"', numero: texto, texto: texto + '"'
  };
}

function fracaoValida(num, den) {
  return [2, 4, 8, 16].indexOf(den) !== -1 && num > 0 && num < den;
}

/* Todas as medidas de um texto, na ordem em que os padrões as acham. */
function medidasDe(texto) {
  if (!texto) return [];
  var t = String(texto).toLowerCase()
    .replace(/[″“”]/g, '"')
    .replace(/[’']{2}/g, '"')
    .replace(/×/g, "x");
  var textoOriginal = t;
  var achadas = [];

  /* cada padrão apaga o que achou, para o seguinte não ler o mesmo trecho */
  function varrer(re, aoAchar) {
    t = t.replace(re, function () {
      var m = Array.prototype.slice.call(arguments, 0, -2);
      m.pos = arguments[arguments.length - 2];
      var novas = aoAchar(m);
      if (!novas) return m[0];
      var posicao = arguments[arguments.length - 2];
      novas.forEach(function (n) { n.pos = posicao; });
      achadas.push.apply(achadas, novas);
      return new Array(m[0].length + 1).join(" ");
    });
  }

  /* M ja declara diametro metrico. M6x25 e M6x0,75x25 dispensam
     repetir mm; uma unidade explicita no fim vale para o comprimento. */
  varrer(RE.roscaCadeia,function(m){
    var nums=[{texto:m[1],unidade:"mm"}].concat(Array.from(m[2].matchAll(/(\d+(?:[.,]\d+)?)\s*(mm|cm)?/g),function(x){return {texto:x[1],unidade:x[2]||"mm"};}));
    return nums.map(function(x,i){var n=metrica(numero(x.texto),x.unidade,x.texto);n.cadeia=true;n.papelRosca=i===0?"diametro":i===nums.length-1?"comprimento":"passo";return n;});
  });
  varrer(RE.rosca,function(m){var n=metrica(numero(m[1]),"mm",m[1]);n.cadeia=true;n.papelRosca="diametro";return [n];});
  varrer(RE.cadeia, function (m) {
    var nums = [m[1]].concat(m[2].match(/\d+(?:[.,]\d+)?/g) || []);
    return nums.map(function (x) { var n = metrica(numero(x), m[3], x); n.cadeia = true; return n; });
  });
  varrer(RE.metrica, function (m) {
    var n = metrica(numero(m[1]), m[2] === "mm" || m[2] === "cm" || m[2] === "ml" ? m[2] : "l", m[1]);
    var papel = textoOriginal.slice(0,m.pos).match(/\b(passo|pitch|comprimento|length)\s*[:=]?\s*$/);
    if(papel)n.papelRosca=/^(passo|pitch)$/.test(papel[1])?"passo":"comprimento";
    var disco=textoOriginal.slice(0,m.pos).match(/\b(furo|bore|espessura|thickness|diametro|diâmetro|diameter)\s*[:=]?\s*$/);
    if(disco)n.papelDisco=/^(furo|bore)$/.test(disco[1])?"furo":/^(espessura|thickness)$/.test(disco[1])?"espessura":"diametro";
    return [n];
  });
  varrer(RE.mista, function (m) {
    var inteiro = parseInt(m[1], 10), num = parseInt(m[2], 10), den = parseInt(m[3], 10);
    if (!fracaoValida(num, den)) return null;
    return [polegada(inteiro + num / den, inteiro + " " + num + "/" + den)];
  });
  varrer(RE.fracao, function (m) {
    var num = parseInt(m[1], 10), den = parseInt(m[2], 10);
    if (!fracaoValida(num, den)) return null;
    return [polegada(num / den, num + "/" + den)];
  });
  varrer(RE.polegada, function (m) {
    var n = numero(m[1]);
    if (!(n > 0)) return null;
    return [polegada(n, numeroBR(n))];
  });

  return achadas.filter(function (m) { return m.valor > 0 && isFinite(m.valor); }).sort(function (a,b) { return a.pos - b.pos; });
}

function casam(a, b) {
  if (!a || !b || a.dim !== b.dim) return false;
  var tol = a.sistema === b.sistema ? TOL_MESMO_SISTEMA : TOL_ENTRE_SISTEMAS;
  return Math.abs(a.valor - b.valor) <= tol * Math.max(a.valor, b.valor) + 1e-9;
}

function maior(lista) {
  return lista.reduce(function (m, x) { return !m || x.valor > m.valor ? x : m; }, null);
}

/* Cadeia de parafuso sem M usa diametro, passo opcional, comprimento. */
function cadeiaDeMedidas(ms, texto) {
  if(!ms.length)return false;
  if(ms.every(function(m){return m.cadeia&&m.pos===ms[0].pos;}))return true;
  var repetida=String(texto||"").match(/\d+(?:[.,]\d+)?\s*(?:(?:mm|cm)\s*)?(?:[x*×]\s*\d+(?:[.,]\d+)?\s*(?:(?:mm|cm)\s*)?){1,3}/i);
  var cadeiaRepetida=!!repetida&&ms.every(function(m){return m.pos>=repetida.index&&m.pos<repetida.index+repetida[0].length;});
  return cadeiaRepetida;
}

function papeisDaCadeia(ms, habilitado, texto) {
  if (!habilitado || ms.some(function(m){return !!m.papelRosca;}) || ms.length<2 || ms.length>3 || !cadeiaDeMedidas(ms,texto))return ms;
  return ms.map(function(m,i){return Object.assign({},m,{papelRosca:i===0?"diametro":i===ms.length-1?"comprimento":"passo"});});
}

/* Rosca M explicita o diametro, mesmo depois do comprimento no texto. */
function ordenarRosca(ms) {
  if(!ms.some(function(m){return m.papelRosca === "diametro";}))return ms;
  var semPapel=ms.filter(function(m){return !m.papelRosca;});
  if(semPapel.length===1&&!ms.some(function(m){return m.papelRosca==="comprimento";})) {
    ms=ms.map(function(m){return m===semPapel[0]?Object.assign({},m,{papelRosca:"comprimento"}):m;});
  }
  var ordem={diametro:0,passo:1,comprimento:2};
  return ms.slice().sort(function(a,b){return (ordem[a.papelRosca] == null?2:ordem[a.papelRosca])-(ordem[b.papelRosca] == null?2:ordem[b.papelRosca]);});
}

/* Duas grafias equivalentes nao sao duas dimensoes; repeticoes na mesma unidade sao. */
function semGrafiasDuplicadas(lista) {
  return lista.filter(function(m,i,arr){return m.sistema!=="polegada"||!arr.some(function(n){return n.sistema==="metrico"&&casam(n,m);});});
}

/* Cadeia completa de disco: diametro, espessura, furo; nomes explicitos prevalecem. */
function papeisDoDisco(ms, principal, texto) {
  var cadeia=ms.length===3&&cadeiaDeMedidas(ms,texto);
  return ms.map(function(m,i){
    if(m.papelDisco)return m;
    var papel=cadeia?["diametro","espessura","furo"][i]:casam(m,principal)?"diametro":null;
    return papel?Object.assign({},m,{papelDisco:papel}):m;
  });
}

function compararPapeis(dimensoes, ms, chave) {
  if(!dimensoes.every(function(m){return !!m[chave];})||!ms.some(function(m){return !!m[chave];}))return null;
  var faltante=false,divergente=false,ambiguo=false;
  dimensoes.forEach(function(m){
    var pares=ms.filter(function(n){return n[chave]===m[chave];});
    if(!pares.length)faltante=true;
    else if(pares.length!==1)ambiguo=true;
    else if(!casam(m,pares[0]))divergente=true;
  });
  var faltantes=dimensoes.filter(function(m){return !ms.some(function(n){return n[chave]===m[chave];});});
  var semPapel=ms.filter(function(m){return !m[chave];});
  if(faltantes.length&&semPapel.length&&semPapel.length<=faltantes.length&&!todasAsDimensoes(semPapel,faltantes))divergente=true;
  return divergente?"outra":faltante||ambiguo?"sem":"casa";
}

/* A medida do anúncio, ou null quando o título não declara nenhuma. */
function doAnuncio(titulo) {
  var roscaTecnica = /\b(?:parafusos?|prisioneiros?|chumbadores?|screws?|bolts?|studs?)\b/i.test(String(titulo));
  var ms = ordenarRosca(papeisDaCadeia(medidasDe(titulo),roscaTecnica,titulo));
  roscaTecnica = roscaTecnica || ms.some(function(m){return m.papelRosca==="diametro";});
  var vol = ms.filter(function (m) { return m.dim === "volume"; });
  var lista = vol.length ? vol : ms;
  var topo = maior(lista);
  if (!topo) return null;
  /* "4.3/8 Polegadas 110mm": a maior é a polegada (111,1 mm), mas o anúncio
     escreveu a medida exata em milímetro. Ela é a que o card mostra. */
  var exata = maior(lista.filter(function (m) { return m.sistema === "metrico" && casam(m, topo); }));
  var cadeiaTecnica = /\b(?:brocas?|serra\s*copo|parafusos?)/i.test(String(titulo)) && /\d+\s*(?:mm|cm)\s*[x*]\s*\d+\s*(?:mm|cm)\b/i.test(String(titulo));
  var principal = cadeiaTecnica ? lista[0] : lista.some(function (m) { return m.sistema === "polegada"; }) ? (exata || topo) : (lista[0].cadeia ? lista[0] : topo);
  var tecnico = /(?<!\p{L})discos?(?!\p{L})/iu.test(String(titulo));
  var dimensoes = semGrafiasDuplicadas(lista);
  if(tecnico)dimensoes=papeisDoDisco(dimensoes,principal,titulo);
  if(tecnico){
    var indicePrincipal=dimensoes.findIndex(function(m){return casam(m,principal);});
    if(indicePrincipal>0)dimensoes=[dimensoes[indicePrincipal]].concat(dimensoes.filter(function(m,i){return i!==indicePrincipal;}));
  }
  return Object.assign({}, principal, { ignorarSecundaria:tecnico, roscaTecnica:roscaTecnica, ordemImporta: lista.some(function(m){return !!m.papelRosca;}) || /\b(?:brocas?|serra\s*copo|parafusos?)/i.test(String(titulo)) || (tecnico && dimensoes.length > 1), dimensoes: dimensoes });
}

/* Cada dimensão exige uma ocorrência própria: 70x140 não comprova 70x70. */
function todasAsDimensoes(dimensoes, medidas, usadas, indice) {
  indice = indice || 0; usadas = usadas || [];
  if (indice === dimensoes.length) return true;
  for (var i = 0; i < medidas.length; i++) {
    if (usadas[i] || !casam(medidas[i], dimensoes[indice])) continue;
    usadas[i] = true;
    if (todasAsDimensoes(dimensoes, medidas, usadas, indice + 1)) return true;
    usadas[i] = false;
  }
  return false;
}

/* O que UM texto (nome de variante ou título) diz da medida do anúncio. */
function fonte(alvo, texto) {
  var ms = medidasDe(texto).filter(function (m) { return m.dim === alvo.dim; });
  ms = semGrafiasDuplicadas(ms);
  if (alvo.ordemImporta) ms = ordenarRosca(papeisDaCadeia(ms,alvo.roscaTecnica,texto));
  if (!ms.length) return { status: "sem" };
  var topo = ms[0];
  var dimensoes = alvo.dimensoes || [alvo];
  var primaria = alvo.ordemImporta ? dimensoes[0] : alvo;
  if(alvo.ignorarSecundaria)ms=papeisDoDisco(ms,alvo,texto);
  var porPapel=alvo.ignorarSecundaria?compararPapeis(dimensoes,ms,"papelDisco"):alvo.ordemImporta?compararPapeis(dimensoes,ms,"papelRosca"):null;
  if(porPapel)return {status:porPapel,explicita:true,tem:topo};
  var completas = alvo.ordemImporta
    ? dimensoes.every(function(m,i){return !!ms[i]&&casam(m,ms[i]);})
    : todasAsDimensoes(dimensoes, ms);
  if (completas && (alvo.ordemImporta || dimensoes.length > 1 || casam(topo, primaria))) return { status: "casa" };
  if(ms.length<dimensoes.length&&todasAsDimensoes(ms,dimensoes))return {status:"sem",explicita:true};
  if (dimensoes.length > 1 && !completas && ms.length >= dimensoes.length) return {status:"outra",tem:topo};
  if (casam(topo, primaria)) return { status: "sem", explicita:true };
  if (alvo.ignorarSecundaria && topo.valor < primaria.valor * FRACAO_SECUNDARIA) return { status: "sem", explicita:true };
  return { status: "outra", tem: topo };
}

/* "107, 125 e 180 mm" — as medidas distintas, da menor para a maior */
function listar(medidas) {
  var vistas = {};
  var unicas = medidas.slice().sort(function (a, b) { return a.valor - b.valor; })
    .filter(function (m) { return vistas[m.texto] ? false : (vistas[m.texto] = true); });
  var mesma = unicas.every(function (m) { return m.unidade === unicas[0].unidade; }) &&
    unicas[0].unidade !== '"';
  var partes = unicas.map(function (m) { return mesma ? m.numero : m.texto; });
  var frase = partes.length > 1
    ? partes.slice(0, -1).join(", ") + " e " + partes[partes.length - 1]
    : partes[0];
  return mesma ? frase + " " + unicas[0].unidade : frase;
}

/* O fornecedor contra a medida do anúncio.
     alvo        o que doAnuncio() devolveu (null = o anúncio não declara)
     variantes   as variantes COM PREÇO, na ordem em que a escolha as lê
     titulo      o título do fornecedor
   Devolve null quando o anúncio não declara medida, ou:
     { alvo, status: "casa"|"outra"|"sem", por: "variante"|"titulo"|null,
       tem, motivo, variantes }
   `variantes` só vem no "casa" pela variante: são as que podem ser escolhidas. */
function conferir(alvo, variantes, titulo) {
  if (!alvo) return null;
  var rotuloAlvo=alvo.dimensoes&&alvo.dimensoes.length>1?alvo.dimensoes.map(function(m){return m.texto;}).join(" × "):alvo.texto;
  var vs = variantes || [];
  var lidas = vs.map(function (v) { return { v: v, f: fonte(alvo, v && v.nome) }; });
  var naMedida = lidas.filter(function (x) { return x.f.status === "casa"; })
    .map(function (x) { return x.v; });
  if (naMedida.length) {
    return { alvo: rotuloAlvo, status: "casa", por: "variante", variantes: naMedida };
  }
  var outras = lidas.filter(function (x) { return x.f.status === "outra"; });
  if (outras.length && outras.length === lidas.length) {
    var tem = listar(outras.map(function (x) { return x.f.tem; }));
    var ordemTecnica=alvo.ordemImporta&&alvo.dimensoes.length>1;
    var nomesLidos=ordemTecnica?outras.map(function(x){return x.v&&x.v.nome||x.f.tem.texto;}).join(" · "):tem;
    return { alvo: rotuloAlvo, status: "outra", por: "variante", tem: tem,
      motivo: "medidas não confirmadas para " + rotuloAlvo + (ordemTecnica?" na ordem do anúncio":"") + " (variantes lidas: " + nomesLidos + ")" };
  }
  /* Nenhuma variante diz a medida. O título só fala por ela quando ela é a
     única: com várias variantes sem nome, o título costuma citar UMA das
     medidas que o fornecedor vende (o de 107/115/125/180 dizia só "125"). */
  if (vs.length === 1 && !lidas[0].f.explicita) {
    var t = fonte(alvo, titulo);
    if (t.status === "casa") return { alvo: rotuloAlvo, status: "casa", por: "titulo" };
    if (t.status === "outra") {
      return { alvo: rotuloAlvo, status: "outra", por: "titulo", tem: t.tem.texto,
        motivo: "medidas não confirmadas para " + rotuloAlvo + " (o título diz " + t.tem.texto + ")" };
    }
  }
  return { alvo: rotuloAlvo, status: "sem", por: null,
    variantes: lidas.filter(function (x) { return x.f.status === "sem"; }).map(function (x) { return x.v; }) };
}

/* O que vai gravado no escolhas.json: tudo menos a lista de variantes. */
function resumo(conf) {
  if (!conf) return null;
  var r = { alvo: conf.alvo, status: conf.status, por: conf.por };
  if (conf.tem) r.tem = conf.tem;
  if (conf.motivo) r.motivo = conf.motivo;
  return r;
}

module.exports = {
  medidasDe: medidasDe,
  doAnuncio: doAnuncio,
  casam: casam,
  conferir: conferir,
  resumo: resumo,
  TOL_MESMO_SISTEMA: TOL_MESMO_SISTEMA,
  TOL_ENTRE_SISTEMAS: TOL_ENTRE_SISTEMAS,
  FRACAO_SECUNDARIA: FRACAO_SECUNDARIA
};
