/* ============================================================
   conferir-candidatos.js — mede cada candidato contra a FICHA do produto

       node scripts/conferir-candidatos.js [MLB... | --todos]
       node scripts/conferir-candidatos.js --so-variantes [MLB...]
           só relê a opção de compra dos fornecedores que a foto já aprovou
           (texto, sem foto). Sem ids, vale para os produtos da busca atual
           (dados/fila/meli.json). Consome o uso pago da conta do Claude.

   Substitui o veredito fechado do refinar-visao.js (MATCH/DIFF) por uma
   conferência item a item: para cada candidato, QUAIS características
   obrigatórias batem, quais não batem e quais não dá para ver na foto.

   O QUE ISSO MUDA NA PRÁTICA
   Antes: "35 de 35 reprovados" — sem como saber se o critério estava certo.
   Agora: "reprovado porque não é um par e o aro não é vazado" — e dá para
   discordar, corrigir a ficha e rodar de novo. O motivo vai junto para o card,
   então o cliente vê por que aquele fornecedor de R$ 0,80 não vale.

   A ESCOLHA FICA ÓBVIA
   Quem tem TODAS as obrigatórias entra na disputa; entre esses, ganha o mais
   barato. Preço deixa de ser critério de identidade e volta a ser o que é:
   critério de compra, aplicado só depois que o produto está certo.

   CONTROLE
   Antes de julgar candidato, o script confere o PRÓPRIO ALVO contra a própria
   ficha. O alvo tem que passar em todas as obrigatórias — a ficha foi escrita
   a partir dele. Se não passa, ou a ficha está mal formada ou o modelo não
   está enxergando a imagem, e qualquer veredito depois seria invenção. É o
   mesmo princípio do controle do refinar-visao.js, mais forte: aqui o teste
   cobre a ficha também, não só a visão.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Visao = require("../nucleo/visao.js");
var Variante = require("../nucleo/variante.js");
var Finalistas = require("../nucleo/finalistas.js");
var Medida = require("./medida-parser.js");

var Regras = require("../nucleo/regras.js");
var MODELO = Regras.modeloVisao();
/* O MODELO DA LEITURA DE OPÇÃO (rodada 2 dos cortes, 13/11/2026). Ler o nome
   de uma opção é texto, não foto: medido contra os vereditos gravados do Fable
   (6 lotes, 43 fornecedores, 256 opções), o Sonnet 5.5 com o prompt de sistema
   enxuto confirmou as MESMAS opções erradas que o próprio Fable rodado de novo
   (7, as mesmas) e decidiu igual 34 de 43 fornecedores (o Fable de novo: 36),
   errando só para o lado de tirar da conta. No prata × dourado dos berloques,
   respondeu igual ao Fable. Custo por chamada: ~US$ 0,012, contra ~US$ 0,20.
   RODADA 3 (14/11/2026): o MESMO modelo da foto e da ficha (Haiku por padrão,
   ver modeloVisao no nucleo/regras.js). Lucas: "pode ser tudo haiku" — o Haiku
   decidia igual menos fornecedores (25 de 43 na rodada 2), e ele aceitou errar
   mais para olhar mais candidatos pelo mesmo dinheiro. JOOM_MODELO_OPCAO troca
   só esta etapa (claude-sonnet-5-5 era o da rodada 2). */
var MODELO_OPCAO = (function () {
  var m = process.env.JOOM_MODELO_OPCAO;
  return m && Visao.modeloAceito(m) ? m : MODELO;
})();
var RAIZ = path.join(__dirname, "..");
var SAIDA = path.join(RAIZ, "dados", "resultados");
var TMP = path.join(RAIZ, ".conferir-tmp");
var BATCH = parseInt(process.env.JOOM_CONF_BATCH, 10) || 8;
var CONC = parseInt(process.env.JOOM_CONF_CONC, 10) || 6;

/* CONC são PRODUTOS em paralelo, e dentro de cada produto os lotes de
   candidatos saem todos de uma vez (Promise.all mais abaixo). Os dois se
   multiplicam: 6 produtos × 7 lotes de 49 candidatos = 42 chamadas ao CLI ao
   mesmo tempo, e ninguém aqui enxerga esse 42.

   Subir CONC não deixa mais rápido. Medido em 02/09/2026, a vazão do CLI para
   de crescer perto de 8 simultâneas: de 8 para 16 ela sobe 8% e a latência
   dobra, empurrando cada chamada para o prazo de 5 min — e o que estoura o
   prazo é trabalho jogado fora. Quem segura isso é o teto do nucleo/visao.js
   (JOOM_VISAO_MAX_SIMULTANEAS), que é o único ponto por onde toda chamada
   passa. Mexer aqui só muda quantas ficam esperando na fila de lá. */

function log(m) { console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m); }
function lerJson(p, padrao) {
  try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }
  catch (e) { return padrao; }
}

function runClaude(prompt, rotulo, modelo) {
  /* a chamada mora em nucleo/visao.js: era esta funcao copiada em tres
     scripts, e nenhuma tinha timeout — em 13/08/2026 o claude -p parou de
     responder e a esteira ficou 20 min pendurada no primeiro produto. */
  return Visao.runClaude(prompt, modelo || MODELO, rotulo);
}

/* ── TRIAGEM POR UM MODELO BARATO (corte 2, 13/11/2026) — SÓ COM A CHAVE ──
   Com `JOOM_MODELO_TRIAGEM` (ou `modeloTriagem` no config/regras.json), a foto
   vai primeiro a esse modelo; só o que ele REPROVA sem dúvida fica decidido
   por ele. O que ele aprova, o que fica em DUVIDA e o que ele não responde
   sobem para o modelo da visão (o Fable), que dá a palavra final. Assim o
   modelo barato só pode tirar candidato da disputa, nunca pôr margem falsa no
   card. Ver o relatório da tarefa (conjunto de referência de 12–13/11) para o
   motivo de ela vir desligada. */
function modeloTriagem() {
  var m = process.env.JOOM_MODELO_TRIAGEM;
  if (m === undefined) {
    var cfg = null;
    try { cfg = Regras.ler(); } catch (e) { cfg = null; }
    m = cfg && typeof cfg.modeloTriagem === "string" ? cfg.modeloTriagem : "";
  }
  return m && Visao.modeloAceito(m) && m !== MODELO ? m : null;
}
var TRIAGEM = modeloTriagem();

/* O índice da foto do anúncio dentro de um lote. O controle (corte 5) agora
   vai no PRIMEIRO lote de candidatos, e não numa chamada só para ele; o
   índice dele não pode colidir com o de nenhum candidato (eles começam em 0). */
function indiceDoAlvo(res) {
  var max = -1;
  (res.candidatos || []).forEach(function (c) { if (typeof c.indice === "number" && c.indice > max) max = c.indice; });
  return Math.max(900, max + 1);
}

/* Julga as fotos de um lote: [{ indice, arquivo }]. Devolve { indice: v } com
   v = { falha, duvida, nota, por }. Com triagem, ver modeloTriagem acima. */
/* FOLHA DE CONTATO (rodada 3 dos cortes, 14/11/2026): as fotos de uma chamada
   vão numa imagem só, com o número em cima de cada uma — ver
   nucleo/folha-de-contato.js. JOOM_FOTO_FOLHA=0 volta aos arquivos separados;
   JOOM_FOTO_LADO muda a miniatura (256 px). Sem o Chromium para desenhar, a
   chamada volta aos arquivos separados e isso é dito uma vez (degrada, não
   quebra). */
var FOLHA = process.env.JOOM_FOTO_FOLHA !== "0";
var LADO_FOLHA = parseInt(process.env.JOOM_FOTO_LADO, 10) || 256;
var folhaRecusada = null;
var folhasFeitas = 0;
async function pedidoDasFotos(ficha, alvoFile, lista, alvoIndice) {
  function pares() { return lista.map(function (x) { return x.indice + ": " + x.arquivo; }).join("\n"); }
  if (!FOLHA || folhaRecusada) return promptConferencia(ficha, alvoFile, pares());
  try {
    var Folha = require("../nucleo/folha-de-contato.js");
    var cel = [{ rotulo: "#" + alvoIndice + " ANÚNCIO", arquivo: alvoFile, destaque: true }];
    lista.forEach(function (x) { if (x.indice !== alvoIndice) cel.push({ rotulo: "#" + x.indice, arquivo: x.arquivo }); });
    var r = await Folha.montar({ saida: path.join(path.dirname(alvoFile), "folha-" + (++folhasFeitas) + ".jpg"),
      celulas: cel, lado: LADO_FOLHA });
    return promptFolha(ficha, r.folhas.map(function (f) { return f.arquivo; }), alvoIndice,
      lista.map(function (x) { return x.indice; }));
  } catch (e) {
    folhaRecusada = (e && e.message ? e.message : String(e)).split("\n")[0].slice(0, 160);
    console.error("aviso: a folha de contato não foi desenhada (" + folhaRecusada + "); as fotos vão em arquivos separados.");
    return promptConferencia(ficha, alvoFile, pares());
  }
}

async function julgarFotos(ficha, alvoFile, itens, rotulo, alvoIndice) {
  if (alvoIndice == null) alvoIndice = 900;
  var final = {};
  var sobe = itens;
  if (TRIAGEM) {
    var tri = lerVeredito(await runClaude(await pedidoDasFotos(ficha, alvoFile, itens, alvoIndice),
      Object.assign({}, rotulo, { etapa: rotulo.etapa + "-triagem", itens: itens.length }), TRIAGEM));
    sobe = itens.filter(function (x) {
      var v = tri[x.indice];
      if (v && v.falha.length && !v.duvida.length) { v.por = TRIAGEM; final[x.indice] = v; return false; }
      return true;
    });
  }
  if (sobe.length) {
    var fab = lerVeredito(await runClaude(await pedidoDasFotos(ficha, alvoFile, sobe, alvoIndice),
      Object.assign({}, rotulo, { itens: sobe.length })));
    Object.keys(fab).forEach(function (k) { fab[k].por = MODELO; final[k] = fab[k]; });
  }
  return final;
}

/* SHA-1 dos bytes da foto baixada (corte 6). Foto idêntica byte a byte é o
   mesmo julgamento: na pasta que sobrou de MLB7626021206 em 13/11 havia seis
   candidatos com o mesmo arquivo de 87.116 bytes, cada um julgado de novo.
   Hash de bytes, não perceptual: só junta o que é COMPROVADAMENTE igual. */
function hashDoArquivo(f) {
  try { return require("crypto").createHash("sha1").update(fs.readFileSync(f)).digest("hex"); }
  catch (e) { return null; }
}

async function baixar(url, dest) {
  if (!/^https?:\/\//i.test(url)) {
    fs.copyFileSync(path.isAbsolute(url) ? url : path.join(RAIZ, url), dest);
    return;
  }
  var r = await fetch(url);
  if (!r.ok) throw new Error("img " + r.status);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

/* A lista de exigências numerada — a mesma no controle e na conferência, para
   os números significarem a mesma coisa nos dois. */
function exigencias(ficha) {
  return ficha.obrigatorias.map(function (o, i) {
    return "  " + (i + 1) + ". " + o.item + " — precisa ser: " + o.precisa;
  }).join("\n");
}

function promptConferencia(ficha, alvoFile, pares) {
  return "Um lojista vende este produto no Mercado Livre:\n" +
    "  " + ficha.nome + "\n" +
    "  em resumo: " + (ficha.oQueE || "—") + "\n" +
    "  foto do anúncio: " + alvoFile + "\n\n" +
    "Para um fornecedor servir de origem para ESTE anúncio, ele precisa cumprir TODAS estas " +
    "exigências:\n" + exigencias(ficha) + "\n\n" +
    "Não são exigências (não reprove por causa disso): acabamento, brilho, textura, perfil do " +
    "fio, tipo exato de banho, fundo e cenário da foto, ângulo, iluminação, quantidade mostrada " +
    "na foto de catálogo.\n\n" +
    "Abra a foto do anúncio e a de cada candidato abaixo. Para CADA candidato responda uma " +
    "linha, exatamente neste formato, sem mais nada:\n" +
    "#<indice> FALHA=[números das exigências que ele NÃO cumpre] DUVIDA=[números que a foto não " +
    "permite julgar] NOTA=<até 8 palavras, só se houver falha>\n\n" +
    "Se cumprir tudo: FALHA=[] DUVIDA=[] NOTA=\n" +
    "Julgue pela foto e pelo que ela deixa ver. Não invente o que não dá para ver — para isso " +
    "existe DUVIDA.\n\n" +
    "Candidatos:\n" + pares;
}

/* O MESMO pedido, com as fotos numa FOLHA DE CONTATO (rodada 3 dos cortes,
   13/11/2026): uma imagem só com a foto do anúncio (quadro azul) e os
   candidatos numerados — ver nucleo/folha-de-contato.js. As exigências, o que
   não é exigência e o formato da resposta são os do promptConferencia: só muda
   onde as fotos estão. */
function promptFolha(ficha, arquivos, alvoIndice, indices) {
  return "Um lojista vende este produto no Mercado Livre:\n" +
    "  " + ficha.nome + "\n" +
    "  em resumo: " + (ficha.oQueE || "—") + "\n\n" +
    "Para um fornecedor servir de origem para ESTE anúncio, ele precisa cumprir TODAS estas " +
    "exigências:\n" + exigencias(ficha) + "\n\n" +
    "Não são exigências (não reprove por causa disso): acabamento, brilho, textura, perfil do " +
    "fio, tipo exato de banho, fundo e cenário da foto, ângulo, iluminação, quantidade mostrada " +
    "na foto de catálogo, marcas d'água e textos sobre a foto.\n\n" +
    "As fotos estão numa folha de contato (abra " + (arquivos.length > 1 ? "as imagens" : "a imagem") + "):\n" +
    arquivos.map(function (a) { return "  " + a; }).join("\n") + "\n" +
    "Cada quadro tem o número em cima, na faixa escura. O quadro de faixa AZUL (#" + alvoIndice +
    " ANÚNCIO) é a foto do anúncio; os outros são os candidatos.\n\n" +
    "Para CADA número abaixo responda uma linha, exatamente neste formato, sem mais nada:\n" +
    "#<numero> FALHA=[números das exigências que ele NÃO cumpre] DUVIDA=[números que a foto não " +
    "permite julgar] NOTA=<até 8 palavras, só se houver falha>\n\n" +
    "Se cumprir tudo: FALHA=[] DUVIDA=[] NOTA=\n" +
    "Julgue pela foto e pelo que ela deixa ver. Não invente o que não dá para ver — para isso " +
    "existe DUVIDA.\n\n" +
    "Números: " + indices.map(function (i) { return "#" + i; }).join(", ");
}

/* Uma linha por candidato: #3 FALHA=[1,4] DUVIDA=[] NOTA=... */
function lerVeredito(txt) {
  var out = {};
  String(txt).split("\n").forEach(function (linha) {
    var m = linha.match(/#\s*(\d+)\s*FALHA\s*=\s*\[([0-9,\s]*)\]\s*DUVIDA\s*=\s*\[([0-9,\s]*)\](?:\s*NOTA\s*=\s*(.*))?/i);
    if (!m) return;
    function ns(s) {
      return String(s).split(",").map(function (x) { return parseInt(x, 10); })
        .filter(function (x) { return !isNaN(x); });
    }
    out[parseInt(m[1], 10)] = {
      falha: ns(m[2]),
      duvida: ns(m[3]),
      nota: (m[4] || "").trim().slice(0, 80)
    };
  });
  return out;
}

/* --so-variantes: relê só a OPÇÃO DE COMPRA dos fornecedores que a foto já
   aprovou, sem abrir foto nenhuma. É o conserto barato de uma busca conferida
   antes de 11/11/2026 (algumas chamadas de texto, contra dezenas com imagem). */
var SO_VARIANTES = process.argv.indexOf("--so-variantes") >= 0;

async function conferirProduto(id, fichas) {
  var arq = path.join(SAIDA, id + ".json");
  var ficha = fichas[id];
  if (!ficha && SO_VARIANTES) return { id: id, pulado: "sem ficha" };
  if (!fs.existsSync(arq)) return { id: id, pulado: "sem resultado" };

  var res = lerJson(arq, null);
  if (!res) return { id: id, pulado: "resultado ilegível" };
  (res.candidatos || []).forEach(function (c, i) { if (c.indice == null) c.indice = i; });

  if (SO_VARIANTES) {
    if (!res.conferenciaFicha) return { id: id, pulado: "as fotos deste produto ainda não foram conferidas" };
    var soOpcoes = await conferirVariantes(res, ficha);
    res.conferenciaFicha.variantes = soOpcoes;
    res.conferenciaFicha.variantesQuando = new Date().toISOString();
    fs.writeFileSync(arq, JSON.stringify(res, null, 2), "utf8");
    return { id: id, soVariantes: true, variantes: soOpcoes };
  }

  /* quem uma pessoa já julgou pelo painel não vai ao modelo de novo — ver
     julgadoPorPessoa no nucleo/visao.js */
  var cands = (res.candidatos || []).filter(function (c) {
    return !c.cortado && c.img && !Visao.julgadoPorPessoa(c);
  });
  if (!cands.length) return { id: id, pulado: "sem candidato com imagem que precise de nova conferência" };

  /* QUEM VAI À IA (corte 1): demanda, léxico e margem ANTES, e só os
     finalistas mais baratos, em rodadas — ver nucleo/finalistas.js. */
  var plano = Finalistas.filaDoProduto(RAIZ, res, ficha || { nome: res.nome }, { candidatos: cands });
  if (plano.demandaReprovada) {
    return { id: id, pulado: "demanda abaixo do mínimo das Regras — não foi à IA" };
  }
  if (!plano.fila.length) {
    gravarForaDaIA(res, arq, plano, 0, 0);
    return { id: id, pulado: "nenhum candidato fecha a margem mínima com o preço dele — não foi à IA",
      foraDaIA: plano.fora };
  }

  /* a ficha só é exigida de quem chegou a ter finalista: o conferir-ficha.js
     não escreve ficha para quem não ia à IA (corte 1) */
  if (!ficha) return { id: id, pulado: "sem ficha" };

  /* A FOTO DO ALVO VEM DO RESULTADO, e o jobs.json é só o plano B.
     Ela morava só na fila — um arquivo que a PRÓXIMA busca sobrescreve. Em
     28/08/2026 uma busca por foto rodou enquanto a conferência estava no meio:
     o jobs.json passou de 60 produtos para 1, e os 58 seguintes saíram com
     "sem foto do alvo". Vinte minutos de fichas escritas e zero candidatos
     conferidos — a etapa cara rodou inteira e a que decide não rodou.

     O `res.fotoAlvo` é gravado pela coleta junto dos candidatos, no arquivo
     que ninguém sobrescreve enquanto ele existir. A fila continua valendo para
     resultados gravados antes desta mudança. */
  var alvoUrl = res.fotoAlvo || null;
  if (!alvoUrl) {
    var jobs = lerJson(path.join(RAIZ, "dados", "fila", "jobs.json"), []);
    (Array.isArray(jobs) ? jobs : jobs.jobs || []).forEach(function (j) {
      if (j.id === id) alvoUrl = (j.fotos || [])[0];
    });
  }
  if (!alvoUrl) return { id: id, pulado: "sem foto do alvo" };

  var dir = path.join(TMP, id);
  fs.mkdirSync(dir, { recursive: true });
  var alvoFile = path.join(dir, "alvo.webp");
  try { await baixar(alvoUrl, alvoFile); } catch (e) { return { id: id, pulado: "alvo não baixou" }; }

  /* As fotos dos candidatos da fila. Baixar é barato (sem IA), e o hash dos
     bytes (corte 6) precisa do arquivo: foto idêntica a de um finalista vai
     junto com ele e herda o veredito, sem ocupar vaga na rodada. */
  var naFila = plano.fila.slice(0, Finalistas.POR_RODADA * Finalistas.MAX_RODADAS * 4);
  await Promise.all(naFila.map(function (c) {
    var f = path.join(dir, "c" + String(c.indice).padStart(3, "0") + ".webp");
    c._f = f;
    var url = (c.img || "").replace(/_100_100|_100_96|_149_200/, "_400_400");
    return baixar(url, f).catch(function () { c._f = null; });
  }));
  var comImg = naFila.filter(function (c) { return c._f && fs.existsSync(c._f); });
  if (!comImg.length) { limpar(dir, cands); return { id: id, pulado: "imagens não baixaram" }; }
  comImg.forEach(function (c) { c._h = hashDoArquivo(c._f); });
  var plan = Finalistas.rodadas(comImg, function (c) { return c._h; });

  /* CONTROLE, AGORA DENTRO DO PRIMEIRO LOTE (corte 5, 13/11/2026).

     O controle é a pergunta cuja resposta certa já se sabe: o anúncio tem que
     cumprir a ficha que foi escrita a partir dele mesmo. Até 13/11 ele era uma
     chamada SÓ para isso (≥95 chamadas na busca de 13/11, ~9% do custo), antes
     dos lotes — e a foto do anúncio já ia em todo lote como referência. Agora
     ela entra no primeiro lote também como candidata (#ALVO), e o veredito
     dela é o controle: mesma pergunta, uma chamada a menos por produto.

     O que continua igual:
       · resposta sem a linha do alvo é chamada que deu errado, não veredito —
         o lote é repetido (TENTATIVAS_CTL), porque reprovar o controle
         descarta o produto INTEIRO;
       · controle que respondeu no formato e REPROVOU não se repete: a ficha
         está exigente demais para o próprio anúncio. O produto é descartado e
         NADA do lote é gravado — qualquer veredito seria invenção. */
  var ALVO = indiceDoAlvo(res);
  var TENTATIVAS_CTL = 2;
  var nomes = ficha.obrigatorias.map(function (o) { return o.item; });
  var vereditos = {};
  var aprovados = 0, reprovados = 0, semResposta = 0;
  var v0 = null, rodadasFeitas = 0, enviados = 0, copiados = 0, achouUtil = false;
  var variantes = null;

  /* grava o veredito da foto no candidato, na hora (a opção de compra da
     rodada é lida logo depois, e precisa dele) */
  function aplicar(c, v, copiadaDe) {
    if (Visao.julgadoPorPessoa(c)) return;     /* nem se o modelo citar o índice dela */
    var passou = v.falha.length === 0;
    c.visaoMatch = passou;                     /* compatível com quem já lia isto */
    c.visaoPor = v.por || MODELO;
    c.conferencia = {
      /* por NOME, não por número: um dia a ficha muda de ordem e o registro
         antigo passaria a apontar para outra exigência */
      falhou: v.falha.map(function (n) { return nomes[n - 1] || ("#" + n); }).filter(Boolean),
      duvida: v.duvida.map(function (n) { return nomes[n - 1] || ("#" + n); }).filter(Boolean),
      nota: v.nota || null,
      de: nomes.length
    };
    /* corte 6: o veredito veio da MESMA foto de outro candidato */
    if (copiadaDe != null) c.conferencia.mesmaFotoDe = copiadaDe;
    vereditos[c.indice] = true;
    if (passou) aprovados++; else reprovados++;
  }

  /* UM FORNECEDOR UTILIZÁVEL — e não só "a foto aprovou" (revisão do PR #162).
     A foto aprova o fornecedor; o montar-data ainda o tira da conta quando a
     leitura das opções diz "nenhuma é o produto" ou "não dá para decidir".
     Parar as rodadas na primeira aprovação da FOTO deixava o produto sem
     fornecedor quando os três aprovados só vendiam refil, com candidatos
     ainda não consultados na fila. Agora a opção de compra é lida a cada
     rodada, e só um fornecedor que sobrevive a ela encerra a busca. */
  function utilizavel(c) {
    if (!c || c.cortado || c.erro || c.visaoMatch !== true) return false;   /* os mesmos de fora do montar-data */
    var d = Variante.decidir(c.variantes, c.variantesConferidas);
    if (d.status === "duvida" || d.status === "nenhuma") return false;
    /* e a margem fecha com o custo que o PAINEL vai usar. O filtro de entrada
       usou o preço otimista (a opção mais barata), que pode ser justamente a
       que a leitura negou (revisão do PR #162, rodada 2); e entre as
       confirmadas o escolhas-da-funcao.js ainda aplica o piso de metade da
       mediana e a medida (rodada 3). Em vez de copiar aquela regra, a parada
       usa o PIOR caso: a opção mais cara que ele poderia escolher. Se fecha
       com ela, fecha com qualquer escolha; se não fecha, a próxima rodada vai
       — custa no máximo uma rodada a mais, nunca um produto sem fornecedor. */
    var possiveis = d.status === "confirmada" ? d.confirmadas : (c.variantes || []).filter(function (v) {
      return v && typeof v.preco === "number" && isFinite(v.preco) && v.preco > 0;
    });
    /* a MEDIDA, como o escolhas-da-funcao.js: opção de outra medida não é o
       produto (o montar-data tira o fornecedor). Com medida que casa, o pior
       caso continua sobre TODAS as opções possíveis: o piso de preço do painel
       pode descartar a que casa e escolher outra (rodada 7 da revisão) */
    var alvoMedida = null;
    try { alvoMedida = Medida.doAnuncio((ficha && ficha.nome) || res.nome || ""); } catch (e) { alvoMedida = null; }
    if (alvoMedida && possiveis.length) {
      var med = Medida.conferir(alvoMedida, possiveis, c.titulo);
      if (med && (med.status === "outra" || med.status === "sem-preco")) return false;
    }
    /* e a margem fecha no PIOR caso de tudo que o painel pode escolher: opção,
       quantidade por venda (kit do anúncio × opção) e peso — ver
       fechaNoPiorCaso no nucleo/finalistas.js */
    if (!possiveis.length) {
      var otim = Finalistas.custoOtimista(c, ficha);
      possiveis = otim == null ? [] : [{ preco: otim, nome: "" }];
    }
    return plano.fechaNoPiorCaso(c, possiveis);
  }

  for (var rd = 0; rd < plan.rodadas.length; rd++) {
    var grupos = plan.rodadas[rd];
    var itens = grupos.map(function (g) { return { indice: g.rep.indice, arquivo: g.rep._f }; });
    var resp = null;
    if (rd === 0) {
      var comAlvo = [{ indice: ALVO, arquivo: alvoFile }].concat(itens);
      for (var tent = 0; tent < TENTATIVAS_CTL; tent++) {
        resp = await julgarFotos(ficha, alvoFile, comAlvo, { etapa: "foto", produto: id }, ALVO);
        v0 = resp[ALVO];
        if (v0) break;
      }
      if (!v0 || v0.falha.length) {
        limpar(dir, cands);
        return {
          id: id,
          controleFalhou: v0
            ? "o próprio anúncio reprovou nas exigências " + v0.falha.join(", ") + " da ficha dele"
            : "a conferência não respondeu no formato pedido"
        };
      }
    } else {
      resp = await julgarFotos(ficha, alvoFile, itens, { etapa: "foto", produto: id }, ALVO);
    }
    rodadasFeitas++;
    enviados += itens.length;
    var daRodada = {};
    grupos.forEach(function (g) {
      var v = resp[g.rep.indice];
      g.membros.forEach(function (c) {
        /* foi a uma rodada e não voltou veredito: isso é número, não silêncio */
        if (!v) { semResposta++; return; }
        aplicar(c, v, c === g.rep ? null : g.rep.indice);
        if (c !== g.rep) copiados++;
        daRodada[c.indice] = true;
      });
    });
    /* na primeira rodada entram também os que uma PESSOA aprovou antes: a
       opção deles também decide o custo (era assim antes dos cortes) */
    if (rd === 0) (res.candidatos || []).forEach(function (c) {
      if (Visao.julgadoPorPessoa(c) && c.visaoMatch === true) daRodada[c.indice] = true;
    });

    /* A OPÇÃO DE COMPRA, DEPOIS DA FOTO (11/11/2026).
       A foto aprova o FORNECEDOR; o custo vem de UMA opção dele, e a mesma
       página vende o produto, o refil e a luva. Sem ler o nome da opção, um
       aparelho de R$ 106 entrou na conta pelos R$ 18,33 da esponja avulsa, com
       "foto conferida" na tela. Só os aprovados entram aqui (pelo modelo agora,
       ou por uma pessoa antes): reprovado não vira custo, então a opção dele não
       decide nada. Texto só, sem foto — ver nucleo/variante.js. */
    variantes = somarContas(variantes, await conferirVariantes(res, ficha, daRodada));

    achouUtil = (res.candidatos || []).some(function (c) { return daRodada[c.indice] && utilizavel(c); });
    /* a rodada achou fornecedor que serve: as seguintes não vão (eram mais caras) */
    if (achouUtil) break;
  }
  limpar(null, cands);

  /* quem ficou de fora da IA — todo corte vira contador (AGENTS.md, "Na
     dúvida, não entra"). Da fila de finalistas: a foto que não baixou é
     FALHA, com contador próprio (não "não precisaram"); o resto que não foi
     é "não precisaram" quando uma rodada achou fornecedor, e "fora pelo
     limite de rodadas" quando nenhuma achou. Os cortados por margem, preço e
     léxico têm contador próprio. */
  var semFoto = naFila.length - comImg.length;
  var restantes = Math.max(0, plano.fila.length - semFoto - Object.keys(vereditos).length - semResposta);
  res.conferenciaFicha = {
    quando: new Date().toISOString(),
    modelo: MODELO,
    triagem: TRIAGEM || null,
    exigencias: nomes,
    aprovados: aprovados,
    reprovados: reprovados,
    semResposta: semResposta,
    controle: "no primeiro lote",
    foraDaIA: {
      porMargem: plano.fora.semMargem,
      semPreco: plano.fora.semPreco,
      lexico: plano.fora.lexico,
      semFoto: semFoto,
      naoEnviados: achouUtil ? restantes : 0,
      foraPorLimite: achouUtil ? 0 : restantes,
      rodadas: rodadasFeitas,
      enviados: enviados,
      mesmaFoto: copiados,
      achouFornecedor: achouUtil
    },
    variantes: variantes || { fornecedores: 0, comOpcaoConfirmada: 0, semOpcaoConfirmada: 0, semResposta: 0 }
  };
  fs.writeFileSync(arq, JSON.stringify(res, null, 2), "utf8");
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  return { id: id, aprovados: aprovados, reprovados: reprovados, total: enviados + copiados,
    variantes: res.conferenciaFicha.variantes, foraDaIA: res.conferenciaFicha.foraDaIA };
}

/* soma as contagens da opção de compra de várias rodadas */
function somarContas(a, b) {
  if (!a) return b;
  if (!b) return a;
  var out = {};
  Object.keys(a).concat(Object.keys(b)).forEach(function (k) {
    out[k] = (a[k] || 0) + (b[k] || 0);
  });
  return out;
}

/* Sem finalista nenhum (ninguém fecha a margem): o produto não foi à IA, e o
   resultado diz isso em vez de ficar parecendo "ainda não conferido". */
function gravarForaDaIA(res, arq, plano) {
  var fora = { porMargem: plano.fora.semMargem, semPreco: plano.fora.semPreco,
    lexico: plano.fora.lexico, naoEnviados: 0, rodadas: 0, enviados: 0, mesmaFoto: 0,
    motivo: "nenhum candidato fecha a margem mínima com o preço dele",
    quando: new Date().toISOString() };
  /* uma conferência anterior deste produto continua valendo: só o contador
     desta rodada entra ao lado dela (os vereditos gravados não mudam) */
  if (res.conferenciaFicha) res.conferenciaFicha.foraDaIA = fora;
  else res.conferenciaFicha = { quando: fora.quando, modelo: null, aprovados: 0, reprovados: 0,
    semResposta: 0, foraDaIA: fora };
  fs.writeFileSync(arq, JSON.stringify(res, null, 2), "utf8");
}

/* tira os campos de trabalho dos candidatos antes de gravar, e a pasta */
function limpar(dir, cands) {
  (cands || []).forEach(function (c) { delete c._f; delete c._h; });
  if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} }
}

/* Para cada fornecedor que a foto aprovou, quais opções são o produto.
   Grava `variantesConferidas` no candidato e devolve a contagem — que vai ao
   log e ao resultado, porque "não consegui ler" tem de aparecer como número, e
   não como um fornecedor que segue com a opção escolhida pelo preço sem
   ninguém saber. Quem fica sem resposta NÃO ganha registro: o
   escolhas-da-funcao.js o trata como "ninguém conferiu" e o card diz isso. */
/* `soEstes` (opcional): { indice: true } — só esses candidatos (a rodada da
   conferência). Sem ele, todos os aprovados (o --so-variantes). */
async function conferirVariantes(res, ficha, soEstes) {
  var alvos = (res.candidatos || []).filter(function (c) {
    return !c.cortado && c.visaoMatch === true && (!soEstes || soEstes[c.indice]);
  }).map(function (c) {
    return { c: c, indice: c.indice, titulo: c.titulo, opcoes: Variante.opcoesLegiveis(c.variantes) };
  });
  /* aprovado pela foto cujas opções não têm nome (ou preço) para ler: não
     entra na pergunta, e isso é contado — o card dele segue "a confirmar" */
  var semNome = alvos.filter(function (a) { return !a.opcoes.length; }).length;
  alvos = alvos.filter(function (a) { return a.opcoes.length; });

  var conta = { fornecedores: alvos.length, comOpcaoConfirmada: 0, semOpcaoConfirmada: 0, semResposta: 0 };
  if (semNome) conta.semNomeLegivel = semNome;
  if (!alvos.length) return conta;

  var quando = new Date().toISOString();

  /* PEÇA AVULSA POR REGRA (corte 3) — ver pecasPorRegra no nucleo/variante.js.
     A regra só NEGA: a opção "Refill" sai da pergunta; se todas saem, o
     fornecedor está decidido sem modelo. As que sobram vão ao modelo, numa
     pergunta menor, com a numeração delas. */
  var porRegra = 0;
  var perguntar = [];
  alvos.forEach(function (a) {
    var p = Variante.pecasPorRegra(ficha, a.opcoes);
    a.negadas = p.nao.map(function (n) { return a.opcoes[n - 1].variantId; });
    /* qual regra negou cada uma (peca, cor, medida), pelo id — vai ao registro */
    a.porque = {};
    p.nao.forEach(function (n) { a.porque[a.opcoes[n - 1].variantId] = p.porque[n]; });
    if (p.decide) {
      a.c.variantesConferidas = Variante.registro(a.opcoes, { sao: [], nao: p.nao, duvida: [] }, "regra", quando);
      a.c.variantesConferidas.regras = a.porque;
      conta.semOpcaoConfirmada++; porRegra++;
      return;
    }
    a.opcoesIA = a.opcoes.filter(function (o, i) { return p.nao.indexOf(i + 1) < 0; });
    perguntar.push(a);
  });
  if (porRegra) conta.decididosPorRegra = porRegra;
  if (!perguntar.length) return conta;

  function perguntarAo(modelo, lista, etapa) {
    var lotes = [];
    for (var i = 0; i < lista.length; i += BATCH) lotes.push(lista.slice(i, i + BATCH));
    return Promise.all(lotes.map(function (grupo) {
      var g = grupo.map(function (a) { return { indice: a.indice, titulo: a.titulo, opcoes: a.opcoesIA }; });
      return runClaude(Variante.prompt(ficha, g), { etapa: etapa, produto: res.id, itens: g.length,
        soTexto: true, enxuto: true }, modelo)
        .then(Variante.lerVeredito);
    })).then(function (rs) {
      var out = {};
      rs.forEach(function (r) { Object.keys(r).forEach(function (k) { out[k] = r[k]; }); });
      return out;
    });
  }

  var vereditos = {}, porQuem = {};
  var sobe = perguntar;
  /* triagem (corte 2): o modelo barato só decide o fornecedor em que ele
     NEGA todas as opções sem dúvida; confirmar opção é com o modelo da visão */
  if (TRIAGEM) {
    var tri = await perguntarAo(TRIAGEM, perguntar, "opcao-triagem");
    sobe = perguntar.filter(function (a) {
      var v = tri[a.indice];
      if (v && !v.sao.length && !v.duvida.length && v.nao.length === a.opcoesIA.length) {
        vereditos[a.indice] = v; porQuem[a.indice] = TRIAGEM; return false;
      }
      return true;
    });
  }
  if (sobe.length) {
    var fab = await perguntarAo(MODELO_OPCAO, sobe, "opcao");
    Object.keys(fab).forEach(function (k) { vereditos[k] = fab[k]; porQuem[k] = MODELO_OPCAO; });
  }

  perguntar.forEach(function (a) {
    var v = vereditos[a.indice];
    /* sem resposta agora: o registro de uma conferência anterior, se houver,
       continua valendo — apagar seria trocar uma leitura por nenhuma */
    if (!v) { conta.semResposta++; return; }
    var reg = Variante.registro(a.opcoesIA, v, porQuem[a.indice], quando);
    /* as que a regra negou entram no registro como NAO, pelo id */
    reg.nao = reg.nao.concat(a.negadas);
    if (a.negadas.length) reg.negadasPorRegra = a.negadas.length;
    if (a.porque && Object.keys(a.porque).length) reg.regras = a.porque;
    a.c.variantesConferidas = reg;
    if (reg.sao.length) conta.comOpcaoConfirmada++;
    else conta.semOpcaoConfirmada++;
  });
  return conta;
}

async function emParalelo(itens, n, tarefa) {
  var prox = 0, out = [];
  async function w() { while (prox < itens.length) { var i = prox++; try { out[i] = await tarefa(itens[i]); } catch (e) { out[i] = { erro: e.message }; } } }
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, w));
  return out;
}

/* as peças que o conjunto de referência (e as travas) usam sem rodar a
   conferência inteira */
module.exports = { promptConferencia: promptConferencia, promptFolha: promptFolha, lerVeredito: lerVeredito,
  julgarFotos: julgarFotos, indiceDoAlvo: indiceDoAlvo, conferirVariantes: conferirVariantes };
if (require.main !== module) return;

(async function () {
  var args = process.argv.slice(2);
  var fichas = lerJson(path.join(RAIZ, "dados", "fila", "fichas.json"), {});
  /* com ids na linha, segue mesmo sem ficha: o produto sem finalista (corte 1)
     não ganha ficha, e o contador dele ainda precisa ser gravado */
  if (!Object.keys(fichas).length && !args.some(function (a) { return /^MLB/i.test(a); })) {
    console.log("sem fichas. rode antes: node scripts/ficha-produto.js");
    process.exit(1);
  }

  var ids = args.filter(function (a) { return /^MLB/i.test(a); });
  /* --so-variantes sem ids: só a busca ATUAL, não toda ficha em disco. O
     fichas.json acumula buscas antigas, e reler todas gastaria a conta de quem
     roda com produtos que ele nem está olhando (o mesmo engano do botão de
     conferir em 02/10/2026). */
  if (SO_VARIANTES && !ids.length) {
    /* não conseguir LER a busca atual é diferente de ela estar vazia: o
       primeiro sai com erro e diz o que fazer */
    var daBusca = lerJson(path.join(RAIZ, "dados", "fila", "meli.json"), null);
    if (!daBusca || !Array.isArray(daBusca.produtos)) {
      console.error("não foi possível ler a busca atual (dados/fila/meli.json não existe ou está ilegível).");
      console.error("Diga quais produtos reler:  node scripts/conferir-candidatos.js --so-variantes MLB...");
      console.error("ou refaça a busca pelo painel (por palavra ou por foto).");
      process.exit(1);
    }
    ids = daBusca.produtos.map(function (p) { return p.id; }).filter(function (id) { return fichas[id]; });
    if (!ids.length) {
      console.log("nada a reler: a busca atual (dados/fila/meli.json) não tem produto com ficha.");
      process.exit(0);
    }
  }
  if (!ids.length) ids = Object.keys(fichas);

  /* O MODO SOLTO TOMA A TRAVA DA BUSCA. Ele lê dados/resultados/, espera o
     modelo e grava o arquivo inteiro de volta: com uma busca rodando no meio,
     gravaria por cima da coleta nova o resultado antigo. A conferência
     completa chega aqui pelo conferir-ficha.js, que já é o dono da trava. */
  var Trava = null;
  if (SO_VARIANTES) {
    var posse = { ok: true };
    try { Trava = require("../nucleo/trava.js"); posse = Trava.tomarParaConferir(); }
    catch (e) { posse = { ok: false, mensagem: "Não foi possível confirmar a trava da busca. Tente novamente." }; }
    if (!posse.ok) { console.error("\n⛔ " + posse.mensagem); process.exit(1); }
    log("relendo a opção de compra de " + ids.length + " produto(s) — consome o uso pago da sua conta do Claude");
  }

  fs.mkdirSync(TMP, { recursive: true });
  /* no --so-variantes só a opção vai ao modelo: o log diz o modelo dela */
  log(ids.length + " produto(s) · modelo " + (SO_VARIANTES ? MODELO_OPCAO : MODELO + (MODELO_OPCAO !== MODELO ? " (opção: " + MODELO_OPCAO + ")" : "")) +
    (SO_VARIANTES ? "" : " · " + Finalistas.POR_RODADA + " foto(s) por rodada"));
  var t0 = Date.now();

  var feitos = 0;
  var rs = await emParalelo(ids, CONC, async function (id) {
    var r = await conferirProduto(id, fichas);
    feitos++;
    var pre = "(" + feitos + "/" + ids.length + ") " + id + " · ";
    if (r.controleFalhou) log(pre + "CONTROLE FALHOU: " + r.controleFalhou + " · nada gravado");
    else if (r.pulado && r.foraDaIA) log(pre + "pulado (" + r.pulado + ": " + r.foraDaIA.porMargem + " sem margem, " + r.foraDaIA.semPreco + " sem preço)");
    else if (r.pulado) log(pre + "pulado (" + r.pulado + ")");
    else {
      if (!r.soVariantes) log(pre + r.aprovados + " passam em tudo · " + r.reprovados + " reprovados · de " + r.total);
      var fx = r.foraDaIA;
      if (fx && !r.soVariantes) log("    à IA: " + fx.enviados + " foto(s) em " + fx.rodadas + " rodada(s)" +
        (fx.mesmaFoto ? " · " + fx.mesmaFoto + " com a mesma foto (veredito copiado)" : "") +
        " · fora da IA: " + fx.porMargem + " sem margem, " + fx.semPreco + " sem preço, " + fx.naoEnviados + " não precisaram" +
        (fx.foraPorLimite ? ", " + fx.foraPorLimite + " além do limite de rodadas (nenhuma rodada achou fornecedor que serve)" : "") +
        (fx.semFoto ? " · " + fx.semFoto + " FOTO NÃO BAIXOU (sem conferência)" : ""));
      var vr = r.variantes;
      if (vr && (vr.fornecedores || vr.semNomeLegivel)) {
        log((r.soVariantes ? pre : "    ") + "opção de compra: " + vr.comOpcaoConfirmada + " de " + vr.fornecedores +
          " aprovado(s) com a opção do produto confirmada pelo nome · " + vr.semOpcaoConfirmada +
          " sem nenhuma opção confirmada (saem da conta)" +
          (vr.semResposta ? " · " + vr.semResposta + " SEM RESPOSTA (a opção fica a confirmar no card)" : "") +
          (vr.semNomeLegivel ? " · " + vr.semNomeLegivel + " aprovado(s) sem nome de opção para ler" : ""));
      }
    }
    return r;
  });

  /* o Chromium da folha de contato fica aberto entre os produtos; sem fechar,
     o processo não termina */
  try { await require("../nucleo/folha-de-contato.js").fechar(); } catch (e) {}
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  if (SO_VARIANTES && rs.some(function (r) { return r && r.soVariantes; })) {
    log("as opções foram gravadas em dados/resultados/. Para o painel usar a leitura nova, refaça a conta e o painel:");
    log("  node scripts/calcular.js && node scripts/escolhas-da-funcao.js && node scripts/montar-data.js --final");
    log("(o --final regrava também a linha desta busca no Histórico)");
  }
  if (Trava) { try { Trava.soltar(); } catch (e) { /* o TTL cobre */ } }
  var comControleRuim = rs.filter(function (r) { return r && r.controleFalhou; }).length;
  log("conferência em " + ((Date.now() - t0) / 1000).toFixed(1) + "s" +
    (comControleRuim ? " · " + comControleRuim + " produto(s) sem veredito (controle falhou)" : ""));
})();
