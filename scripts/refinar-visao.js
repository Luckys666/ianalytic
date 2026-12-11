/* ============================================================
   refinar-visao.js — refino por VISÃO (ASSINCRONO, background)

   A conferência de TEXTO (conferir/refinar-funcao) corta o LIXO de função
   diferente pelo título. Mas a busca por imagem da JoomPro erra o DETALHE
   fino: pra uma foto de ralo de tampa LISA ela rankeia os de GRADE no topo;
   pra uma cuba mistura válvula avulsa. O título não distingue estilo.

   Aqui uma VISÃO olha a FOTO do anúncio + a imagem de cada candidato e
   responde: "é o MESMO produto?". Marca c.visaoMatch (true/false). O
   escolhas-da-funcao passa a priorizar quem a visão aprovou. Roda DEPOIS
   dos 20s (o painel já subiu com a ordem visual crua) e re-monta sozinho.

       node scripts/refinar-visao.js [MLB... [MLB...] | --todos]

   Não usa API key: chama o CLI `claude -p` (mesma engenharia do refino de
   texto), mas com IMAGENS. Batches em PARALELO (spawn assíncrono real) pra
   não levar ~76s/produto. Custa ~30-40s/produto — por isso é background.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Visao = require("../nucleo/visao.js");

/* Fable (default): na comparação fina de identidade, Haiku é FROUXO (aprova
   qualquer carteira preta, 17/35) e Sonnet ainda erra (6/35, confunde botão
   prata × dourado). FABLE + prompt rígido acertou: distinguiu o modelo exato
   (botão dourado + friso vermelho) e disse 0 match quando o produto exato NÃO
   estava nos resultados — honesto. Preciso IGUAL em batch e em 1-a-1. 21/07.
   O modelo também é escolhível na aba Regras (config/regras.json →
   modeloVisao); JOOM_MODELO_VISAO ganha dela, como o resto do projeto. */
var MODELO = require("../nucleo/regras.js").modeloVisao();
var BATCH = parseInt(process.env.JOOM_VISAO_BATCH, 10) || 10;
/* 6 = teto MEDIDO (21/07): conc 3=331s, conc 6=174s, conc 10=194s (PIOR — a
   máquina satura e cada claude fica mais lento). 6 é o ponto ótimo no CLI;
   pra ir além só com API (paralelismo real, sem processos pesados). */
var CONC_PROD = parseInt(process.env.JOOM_VISAO_CONC, 10) || 6;   /* produtos em paralelo */
var RAIZ = path.join(__dirname, "..");
var SAIDA = path.join(RAIZ, "dados", "resultados");
var TMP = path.join(RAIZ, ".visao-tmp");

function log(m) { console.log("[" + new Date().toTimeString().slice(0, 8) + "] " + m); }
function lerJson(p) { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); }
function seg(t) { return ((Date.now() - t) / 1000).toFixed(1) + "s"; }

/* foto do anúncio (o alvo) — mesma que a coleta subiu */
var jobsMap = {};
try {
  var jobs = lerJson(path.join(RAIZ, "dados", "fila", "jobs.json"));
  (Array.isArray(jobs) ? jobs : jobs.jobs || []).forEach(function (j) { jobsMap[j.id] = (j.fotos || [])[0]; });
} catch (e) { /* sem jobs.json = sem alvo; produtos serão pulados */ }

async function baixar(url, dest) {
  /* MODO FOTO: a foto do ALVO é um arquivo LOCAL (pedidos/<id>/foto-1.jpg),
     não uma URL — fetch() falharia e o produto seria pulado ("alvo nao
     baixou"). Copia direto. Os CANDIDATOS são sempre URLs da JoomPro, então
     o caminho de baixo (fetch) continua igual pros dois modos. */
  if (!/^https?:\/\//i.test(url)) {
    var src = path.isAbsolute(url) ? url : path.join(RAIZ, url);
    fs.copyFileSync(src, dest);
    return;
  }
  var r = await fetch(url);
  if (!r.ok) throw new Error("img " + r.status);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
}

/* uma chamada de visão (um batch)
 *
 * `--allowedTools Read` NÃO É OPCIONAL, e a falta dele custou uma conferência
 * inteira em 09/08/2026. O prompt passa CAMINHOS de arquivo, e ler arquivo é
 * ferramenta: sem a permissão explícita, o `claude -p` responde que não
 * conseguiu abrir as imagens. Como o prompt manda marcar DIFF na dúvida, o
 * resultado da cegueira é indistinguível de uma reprovação legítima — 36
 * produtos deram "0 MATCH · 1 DIFF" e pareciam conferidos.
 * `Read` é a única ferramenta liberada de propósito: é tudo o que a comparação
 * precisa, e o refino roda dezenas de vezes por busca. */
function runClaude(prompt) {
  /* a chamada mora em nucleo/visao.js: era esta funcao copiada em tres
     scripts, e nenhuma tinha timeout — em 13/08/2026 o claude -p parou de
     responder e a esteira ficou 20 min pendurada no primeiro produto. */
  return Visao.runClaude(prompt, MODELO);
}
function nums(txt, rot) {
  var m = txt.match(new RegExp(rot + "\\s*=\\s*\\[([0-9,\\s]*)\\]", "i"));
  return m ? m[1].split(",").map(function (x) { return parseInt(x, 10); }).filter(function (x) { return !isNaN(x); }) : [];
}

/* CONTROLE: a mesma imagem dos dois lados tem que dar MATCH.
 *
 * Este script tem um modo de falha que não parece falha. Se a visão não
 * enxergar as imagens — permissão, caminho, rede, modelo trocado — ela responde
 * "na dúvida, DIFF", que é a instrução do prompt. O arquivo sai com veredito
 * gravado, o log diz "0 MATCH · 1 DIFF", e nada distingue isso de uma
 * conferência real que reprovou todo mundo. Foi o que aconteceu em 09/08/2026.
 *
 * Uma pergunta cuja resposta certa é conhecida resolve: se o candidato é uma
 * CÓPIA BIT A BIT do alvo e a visão não diz MATCH, ela não está vendo, e
 * qualquer veredito que viesse depois seria invenção. Custa UMA chamada por
 * execução — não por produto. */
async function visaoEnxerga(alvoUrl) {
  var dir = path.join(TMP, "_controle");
  fs.mkdirSync(dir, { recursive: true });
  var alvo = path.join(dir, "alvo.webp");
  try { await baixar(alvoUrl, alvo); } catch (e) { return { ok: false, porque: "o alvo do controle não baixou" }; }
  var copia = path.join(dir, "c000.webp");
  fs.copyFileSync(alvo, copia);

  var out = await runClaude(
    "A PRIMEIRA imagem é o ALVO:\n" + alvo + "\n\n" +
    "Abra as DUAS imagens e responda se o candidato é o MESMO produto do alvo.\n" +
    "Responda SÓ nesta linha: MATCH=[índices do mesmo modelo] DIFF=[os demais]\n\n" +
    "Candidatos:\n0: " + copia);

  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}

  if (nums(out, "MATCH").indexOf(0) >= 0) return { ok: true };
  return {
    ok: false,
    porque: "a visão não reconheceu uma cópia idêntica do alvo",
    resposta: String(out).trim().replace(/\s+/g, " ").slice(0, 160)
  };
}

async function refinarProduto(id) {
  var arq = path.join(SAIDA, id + ".json");
  if (!fs.existsSync(arq)) return { id: id, pulado: "sem resultado" };
  var res = lerJson(arq);
  var alvoUrl = jobsMap[id];
  if (!alvoUrl) return { id: id, pulado: "sem foto do alvo" };

  /* candidatos não-lixo com imagem.

     UM candidato JÁ vale a chamada. O mínimo era 2 porque o propósito original
     era ESCOLHER entre candidatos, e escolher entre um só não faz sentido. Mas
     a pergunta que este script responde é outra — "esse fornecedor é o mesmo
     produto?" — e ela tem sentido com um. Quando a busca casou um fornecedor
     só, ninguém confere se ele é o produto certo, e o card publica a margem
     dele como se fosse: foi assim que um ear cuff de zircônia respondeu por uma
     argola de prata 925. Pular era justamente deixar passar o pior caso. */
  /* O índice é a identidade do candidato daqui até o card: o escolhas grava
     f.indice e o montar-data volta em res.candidatos[f.indice]. Quando ele não
     veio gravado, a POSIÇÃO no array é esse mesmo número — e sem o fallback a
     visão montaria "cundefined.webp", perguntaria por um índice undefined e
     jogaria fora a própria resposta, calada. */
  (res.candidatos || []).forEach(function (c, i) { if (c.indice == null) c.indice = i; });

  /* quem uma pessoa já julgou pelo painel não vai ao modelo de novo — ver
     julgadoPorPessoa no nucleo/visao.js */
  var cands = (res.candidatos || []).filter(function (c) {
    return !c.cortado && c.img && !Visao.julgadoPorPessoa(c);
  });
  if (!cands.length) return { id: id, pulado: "sem candidato com imagem que precise de nova conferência" };

  /* baixa alvo + imagens (400px) em paralelo */
  var dir = path.join(TMP, id);
  fs.mkdirSync(dir, { recursive: true });
  var alvoFile = path.join(dir, "alvo.webp");
  await baixar(alvoUrl, alvoFile).catch(function () {});
  if (!fs.existsSync(alvoFile)) return { id: id, pulado: "alvo nao baixou" };
  await Promise.all(cands.map(function (c) {
    var f = path.join(dir, "c" + String(c.indice).padStart(3, "0") + ".webp");
    c._file = f;
    var url = (c.img || "").replace(/_100_100|_100_96|_149_200/, "_400_400");
    return baixar(url, f).catch(function () { c._file = null; });
  }));
  var comImg = cands.filter(function (c) { return c._file && fs.existsSync(c._file); });
  if (!comImg.length) return { id: id, pulado: "imagens nao baixaram" };

  /* batches em paralelo */
  var batches = [];
  for (var i = 0; i < comImg.length; i += BATCH) batches.push(comImg.slice(i, i + BATCH));
  var respostas = await Promise.all(batches.map(function (grupo) {
    var prompt =
      "A PRIMEIRA imagem é o ALVO — o produto EXATO que o cliente vende:\n" + alvoFile + "\n\n" +
      "As demais são CANDIDATOS de uma busca por imagem: têm a MESMA CATEGORIA do alvo, mas " +
      "podem ser MODELOS diferentes. Sua tarefa é achar só o MESMO MODELO.\n" +
      "REGRA RÍGIDA — para cada candidato, só é MATCH se for o MESMO MODELO do alvo:\n" +
      " • mesmo FECHO/abertura (botão × zíper × dobra simples × velcro),\n" +
      " • mesmo FORMATO (dobrável × vertical × envelope; mesma proporção),\n" +
      " • mesma COR e mesmo material/acabamento,\n" +
      " • mesmos DETALHES visíveis (emblema, costura, estampa, ferragem — inclusive a COR da ferragem).\n" +
      "Ser da mesma CATEGORIA (ex.: 'é uma carteira de couro') NÃO basta. Na dúvida, ou se QUALQUER um " +
      "desses diferir, marque DIFF. Ignore fundo, ângulo, iluminação e tamanho.\n" +
      "Responda SÓ nesta linha, nada mais: MATCH=[índices do mesmo modelo] DIFF=[os demais]\n\n" +
      "Candidatos:\n" +
      grupo.map(function (c) { return c.indice + ": " + c._file; }).join("\n");
    return runClaude(prompt).then(function (out) { return { match: nums(out, "MATCH"), diff: nums(out, "DIFF") }; });
  }));

  var match = new Set(), diff = new Set();
  respostas.forEach(function (r) { r.match.forEach(function (n) { match.add(n); }); r.diff.forEach(function (n) { diff.add(n); }); });

  /* SEM 2ª passada de ranking: com o Sonnet rígido o MATCH já é enxuto e todo
     do MESMO modelo; entre poucos idênticos a ordem pouco importa, então o
     escolhas ordena por rankVisual dentro do grupo. (A 2ª passada dobrava o
     tempo e só fazia sentido com o match frouxo do Haiku.) */
  var nMatch = 0, nDiff = 0, nInd = 0;
  (res.candidatos || []).forEach(function (c) {
    if (Visao.julgadoPorPessoa(c)) return;     /* nem se o modelo citar o índice dela */
    if (match.has(c.indice)) { c.visaoMatch = true; c.visaoPor = MODELO; delete c.visaoRank; nMatch++; }
    else if (diff.has(c.indice)) { c.visaoMatch = false; c.visaoPor = MODELO; delete c.visaoRank; nDiff++; }
    else if (comImg.indexOf(c) >= 0) { nInd++; } /* visão não decidiu: deixa como está */
  });
  res.conferenciaVisao = { quando: new Date().toISOString(), modelo: MODELO, match: nMatch, diff: nDiff, indefinido: nInd };

  /* `_file` é rascunho desta função — o caminho da imagem baixada na pasta
     temporária. Ele estava indo parar no resultado gravado, e com ele o caminho
     ABSOLUTO da máquina de quem rodou ("C:\\Users\\<pessoa>\\..."), num arquivo
     que o servidor lê e o relatório exibe. A regra do projeto é que nada que o
     cliente vê carregue caminho de máquina. Some antes de gravar, e some da
     memória também: o arquivo pode ser regravado noutro ponto. */
  (res.candidatos || []).forEach(function (c) { delete c._file; });

  fs.writeFileSync(arq, JSON.stringify(res, null, 2), "utf8");

  /* limpa as imagens do produto (ficam GBs se acumular) */
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  return { id: id, match: nMatch, diff: nDiff, total: comImg.length };
}

/* fila com concorrência de PRODUTOS */
async function emParalelo(itens, n, tarefa) {
  var prox = 0, out = [];
  async function w() { while (prox < itens.length) { var i = prox++; try { out[i] = await tarefa(itens[i]); } catch (e) { out[i] = { erro: e.message }; } } }
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, w));
  return out;
}

(async function () {
  /* A trava nos dois caminhos — o mesmo do conferir-ficha.js (ver
     tomarParaConferir em nucleo/trava.js): disparado pela coleta, herda a da
     esteira e bate; sozinho (tarefa "refinar-visao", terminal), toma — e
     recusa se houver busca rodando. Até 02/10/2026 este caminho rodava sem
     trava, como o da conferência por ficha. */
  var posse = { ok: true };
  try { posse = require("../nucleo/trava.js").tomarParaConferir(); } catch (e) { /* sem trava legível: segue */ }
  if (!posse.ok) {
    console.error("\n⛔ " + posse.mensagem);
    process.exit(1);
  }
  var args = process.argv.slice(2);
  var ids;
  if (!args.length || args.indexOf("--todos") >= 0) {
    ids = fs.readdirSync(SAIDA).filter(function (n) { return /\.json$/.test(n); }).map(function (n) { return n.replace(/\.json$/, ""); });
  } else {
    ids = args.filter(function (a) { return /^MLB/i.test(a); });
  }
  fs.mkdirSync(TMP, { recursive: true });
  var t0 = Date.now();
  log(ids.length + " produto(s) · modelo " + MODELO + " · batch " + BATCH + " · " + CONC_PROD + " produtos em paralelo");

  /* Antes de julgar ninguém, provar que a visão está vendo. Sai fora se não —
     gravar veredito às cegas é pior que não rodar: fica com cara de conferido.
     A trava é solta no fim do arquivo, então dá para sair por aqui. */
  var alvoControle = null;
  for (var k = 0; k < ids.length && !alvoControle; k++) alvoControle = jobsMap[ids[k]];
  if (alvoControle) {
    var ctl = await visaoEnxerga(alvoControle);
    if (!ctl.ok) {
      log("CONTROLE FALHOU: " + ctl.porque + " · NADA foi julgado nem gravado");
      if (ctl.resposta) log("  o modelo respondeu: " + ctl.resposta);
      log("  o veredito de uma visão cega é sempre DIFF, e não se distingue de uma reprovação real.");
      try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
      try { require("../nucleo/trava.js").soltar(); } catch (e) {}
      process.exitCode = 1;
      return;
    }
    log("controle ok · a visão reconhece uma cópia idêntica do alvo");
  }

  var feitos = 0;
  var rs = await emParalelo(ids, CONC_PROD, async function (id) {
    var r = await refinarProduto(id);
    feitos++;
    if (r.pulado) log("(" + feitos + "/" + ids.length + ") " + id + " · pulado (" + r.pulado + ")");
    else log("(" + feitos + "/" + ids.length + ") " + id + " · " + r.match + " MATCH · " + r.diff + " DIFF · de " + r.total);
    return r;
  });
  log("visão concluída em " + seg(t0));

  /* NÃO RE-MONTAR NO VAZIO.
     A cauda abaixo REESCREVE escolhas.json, calculado/ e o data.js a partir de
     resultados/. Isso é o certo depois de a visão ter mexido em resultados/ —
     e é destrutivo quando ela não mexeu em nada. Aconteceu em 09/08/2026: um
     refino em que os 36 produtos foram pulados re-montou mesmo assim, e a
     re-montagem apagou o painel do estudo (24 cards viraram "36 sem custo"),
     porque resultados/ ali tinha sido preenchido por um caminho manual, sem os
     preços que a cauda espera. Perda silenciosa: exit 0, log de sucesso.
     Se a visão não julgou ninguém, não há nada de novo para a cauda ler. */
  var julgados = rs.filter(function (r) { return r && !r.pulado && !r.erro; }).length;
  if (!julgados) {
    log("nenhum produto foi julgado pela visão · NÃO re-montei o painel " +
      "(re-montar sem refino nenhum só reescreveria o painel a partir de resultados/)");
  } else if (process.env.JOOM_SEM_REMONTAR) {
    /* Conferir ≠ republicar. Serve para responder "os fornecedores que já estão
       publicados são mesmo o produto?" sem mexer no painel que está no ar — o
       veredito fica gravado em resultados/ e entra no próximo montar-data. */
    log("veredito gravado em resultados/ · painel NÃO re-montado (JOOM_SEM_REMONTAR)");
  } else if (fs.existsSync(path.join(RAIZ, "dados", "fila", "escolhas.json"))) {
    try {
      var cauda = [["calcular.js"], ["escolhas-da-funcao.js"], ["montar-data.js", "--final"]];
      /* O relatório (Etapa 3) só faz sentido DEPOIS deste re-mount: rodado
         antes, ele imprime o painel pré-visão como se fosse o definitivo, e o
         PDF passa a discordar da tela. Opt-in porque abre um Chrome headless e
         leva alguns segundos — quem quer o PDF a cada busca liga a variável. */
      if (process.env.JOOM_RELATORIO) cauda.push(["relatorio-final.js"]);

      cauda.forEach(function (etapa) {
        require("child_process").execFileSync(process.execPath,
          [path.join(__dirname, etapa[0])].concat(etapa.slice(1)), { stdio: "ignore" });
      });
      log("painel re-montado com o refino de visão · busca concluida" +
        (process.env.JOOM_RELATORIO ? " · relatório gerado" : ""));
    } catch (e) { log("nao re-montei: " + String(e.message).slice(0, 80)); }
  }
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}

  /* Agora sim a busca acabou: o esteira.js PASSOU a trava para este processo em
     vez de soltá-la, porque a janela de re-montagem é onde duas buscas se
     atropelam. Solta aqui, fora do try — se o re-mount falhar, a trava tem que
     sair do mesmo jeito, senão a falha de uma busca bloqueia a próxima até o
     TTL de 45 min. */
  try { require("../nucleo/trava.js").soltar(); } catch (e) {}
})();
