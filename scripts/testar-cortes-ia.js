/* ============================================================
   testar-cortes-ia.js — TRAVA: a conferência gasta IA só onde precisa, e mede
   o que gastou

       node scripts/testar-cortes-ia.js

   POR QUE ESTA TRAVA EXISTE
   Em 13/11/2026 duas buscas ("escova churrasqueira" e "apito de cachorro")
   gastaram o equivalente a ~US$ 75 de IA numa manhã: ≥523 chamadas ao Fable 5,
   860 candidatos julgados por foto numa busca que publicou 9 produtos, uma
   chamada só para o controle em cada produto, a mesma foto julgada seis vezes,
   e nenhum registro do que cada chamada custou (relatório
   `_work/orquestracao/2026-11-13/ianalytic-custo-token`). Os cortes daquele
   relatório viraram código; esta trava prova cada um, com um CLI FALSO no
   lugar do `claude` — nenhuma chamada de IA de verdade.

     7. cada chamada vira uma linha em dados/custo-ia/ (etapa, produto,
        tentativa, tokens, US$), e a busca ganha a frase "custou ~X";
     1. só os finalistas vão à foto: quem não fecha a margem com o próprio preço
        não vai; a rodada seguinte só vai se a primeira reprovar inteira; o
        produto sem finalista não ganha nem ficha;
     5. o controle (a foto do anúncio contra a própria ficha) vai no primeiro
        lote, não numa chamada só para ele — e reprovar continua descartando;
     6. foto idêntica byte a byte é julgada uma vez e o veredito é copiado;
     3. opção que é peça avulsa pelo nome não vai ao modelo; fornecedor só de
        peças nem chama;
     4. a ficha fica guardada por MLB (a busca seguinte não paga de novo); a
        ficha pelo título existe atrás de JOOM_FICHA_POR_REGRA=1, desligada;
     2. a triagem por modelo barato só roda com a chave; ligada, ela só tira
        candidato, e o que ela aprova sobe para o modelo da visão.
   ============================================================ */

"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var NL = String.fromCharCode(10);
var erros = 0, casos = 0;

function conferir(nome, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (ok) { console.log("  ok   " + nome); return true; }
  erros++;
  console.log("  FALHA " + nome);
  console.log("        esperado: " + JSON.stringify(esperado));
  console.log("        obtido:   " + JSON.stringify(obtido));
  return false;
}
function gravar(arq, obj) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, typeof obj === "string" || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj, null, 2));
}
function ler(arq) { return JSON.parse(fs.readFileSync(arq, "utf8")); }
function apagar(p) {
  var alvo = path.resolve(p);
  if (typeof BASE_TESTES === "undefined" || path.dirname(alvo) !== path.resolve(BASE_TESTES) ||
      !/^joom-cortes-ia-/.test(path.basename(alvo))) return;
  try { fs.rmSync(alvo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { /* fica */ }
}

/* ── o CLI falso ──
   Lê o modelo (--model) e o prompt; responde no envelope do --output-format
   json, com custo; anota cada chamada em FAUX_LOG. Na foto aprova todo mundo,
   menos os índices de FAUX_REPROVA (e, no modelo de triagem, os de
   FAUX_TRIAGEM_REPROVA). Na opção de compra diz SAO para tudo. Na ficha
   devolve uma ficha mínima. */
var FAUX = [
  "var fs = require('fs'); var s = '';",
  "var a = process.argv; var mi = a.indexOf('--model'); var modelo = mi >= 0 ? a[mi + 1] : null;",
  "var json = a.indexOf('--output-format') >= 0;",
  "process.stdin.on('data', function (d) { s += d; }).on('end', function () {",
  "  var NL = String.fromCharCode(10); var out = []; var tipo = 'foto'; var indices = []; var folha = false, folhaOk = null;",
  "  var lista = function (n) { return String(process.env[n] || '').split(',').filter(Boolean); };",
  "  var m = s.match(/conferir-tmp[\\\\\\/](MLB[0-9]+)/); var produto = m ? m[1] : null;",
  /* rodada 3: as fichas da busca em lote — uma linha 'P<n> | título' por
     produto; FAUX_FICHA_LOTE_FALTA tira produtos da resposta */
  "  if (/FICHA de cada produto/.test(s)) {",
  "    tipo = 'ficha-lote'; var falta = lista('FAUX_FICHA_LOTE_FALTA'); var resp = {};",
  "    s.split(NL).forEach(function (l) { var c = /^(P\\d+) \\| /.exec(l); if (!c) return; indices.push(c[1]);",
  "      if (falta.indexOf(c[1]) < 0) resp[c[1]] = { oQueE: 'x', obrigatorias: [{ item: 'Tipo', precisa: 'x', porque: 'y' }], desejaveis: [] }; });",
  "    out.push(JSON.stringify(resp));",
  "  } else if (/FICHA de um produto/.test(s)) {",
  "    tipo = 'ficha'; var mf = s.match(/ficha-tmp[\\\\\\/](MLB[0-9]+)/); produto = mf ? mf[1] : null;",
  "    out.push(JSON.stringify({ oQueE: 'x', obrigatorias: [{ item: 'Tipo', precisa: 'x', porque: 'y' }], desejaveis: [] }));",
  "  } else if (/OP\\u00c7\\u00c3O DE COMPRA/.test(s)) {",
  "    tipo = 'opcao'; var atual = null, n = 0;",
  "    var naoTodas = lista('FAUX_OPCAO_NAO'); var soUltima = lista('FAUX_OPCAO_SO_ULTIMA');",
  "    var fecha = function () { if (atual != null) { var x = []; for (var i = 1; i <= n; i++) x.push(i); var nao = naoTodas.indexOf(atual) >= 0;",
  "      if (soUltima.indexOf(atual) >= 0) out.push('#' + atual + ' SAO=[' + n + '] NAO=[' + x.slice(0, -1) + '] DUVIDA=[]');",
  "      else out.push('#' + atual + ' SAO=[' + (nao ? '' : x) + '] NAO=[' + (nao ? x : '') + '] DUVIDA=[]'); } n = 0; };",
  "    s.split(NL).forEach(function (l) {",
  "      var c = /^#(\\d+) \\u2014 /.exec(l); if (c) { fecha(); atual = c[1]; indices.push(c[1]); return; }",
  "      if (/^\\s+\\d+\\) /.test(l)) { n++; indices.push('op:' + l.trim()); }",
  "    }); fecha();",
  "  } else {",
  "    var rep = lista('FAUX_REPROVA'); var tri = lista('FAUX_TRIAGEM_REPROVA');",
  "    var depois = false;",
  /* rodada 3: a FOLHA DE CONTATO — os números vêm da linha 'Números:', e a
     folha citada tem de existir e ser JPEG */
  "    folha = /folha de contato/.test(s);",
  "    if (folha) {",
  "      folhaOk = true;",
  "      var arqs = s.split(NL).filter(function (l) { return /^  \\S.*\\.jpg$/.test(l); }).map(function (l) { return l.trim(); });",
  "      if (!arqs.length) folhaOk = false;",
  "      arqs.forEach(function (f) { try { var b = fs.readFileSync(f); if (b[0] !== 255 || b[1] !== 216) folhaOk = false; } catch (e) { folhaOk = false; } });",
  "      var mn = /^N\\u00fameros: (.*)$/m.exec(s);",
  "      (mn ? mn[1].split(',') : []).forEach(function (x) {",
  "        var i = x.trim().replace('#', ''); indices.push(i);",
  "        var falha = rep.indexOf(i) >= 0 || (modelo === process.env.FAUX_TRIAGEM && tri.indexOf(i) >= 0);",
  "        out.push('#' + i + ' FALHA=[' + (falha ? '1' : '') + '] DUVIDA=[] NOTA=');",
  "      });",
  "    }",
  "    if (!folha) s.split(NL).forEach(function (l) {",
  "      if (/^Candidatos:/.test(l)) { depois = true; return; }",
  "      var c = depois && /^(\\d+): /.exec(l); if (!c) return; indices.push(c[1]);",
  "      var falha = rep.indexOf(c[1]) >= 0 || (modelo === process.env.FAUX_TRIAGEM && tri.indexOf(c[1]) >= 0);",
  "      out.push('#' + c[1] + ' FALHA=[' + (falha ? '1' : '') + '] DUVIDA=[] NOTA=');",
  "    });",
  "  }",
  "  var ti = a.indexOf('--tools'); var ei = a.indexOf('--effort');",
  "  fs.appendFileSync(process.env.FAUX_LOG, JSON.stringify({ tipo: tipo, modelo: modelo, produto: produto, indices: indices,",
  "    sistema: a.indexOf('--system-prompt-file') >= 0, ferramentas: ti >= 0 ? a[ti + 1] : null,",
  "    esforco: ei >= 0 ? a[ei + 1] : null, folha: folha, folhaOk: folhaOk }) + NL);",
  "  var texto = out.join(NL);",
  "  var custo = process.env.FAUX_SEM_CUSTO ? undefined : Number(process.env.FAUX_CUSTO || 0.01);",
  "  process.stdout.write(json ? JSON.stringify({ type: 'result', is_error: false, result: texto, total_cost_usd: custo,",
  "    usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 10, cache_creation_input_tokens: 0 } }) : texto);",
  "});"
].join(NL);

/* A instalação descartável mora na base de testes do projeto
   (docs/regras/pastas.md, "Instalações descartáveis dos testes"):
   dados/testes/cortes-ia/<data>/, ou JOOM_TESTES_DIR. Antes de apagar, o
   caminho é conferido: dentro da base e com o prefixo desta trava. */
var BASE_TESTES = process.env.JOOM_TESTES_DIR
  ? path.resolve(process.env.JOOM_TESTES_DIR, "cortes-ia")
  : path.join(RAIZ, "dados", "testes", "cortes-ia", new Date().toISOString().slice(0, 10));
fs.mkdirSync(BASE_TESTES, { recursive: true });
var BASE = fs.mkdtempSync(path.join(BASE_TESTES, "joom-cortes-ia-"));
var DIR_FAUX = path.join(BASE, "faux");
fs.mkdirSync(DIR_FAUX, { recursive: true });
var fauxJs = path.join(DIR_FAUX, "faux-claude.js");
fs.writeFileSync(fauxJs, FAUX);
var faux = fauxJs;
if (process.platform === "win32") {
  faux = path.join(DIR_FAUX, "faux-claude.cmd");
  fs.writeFileSync(faux, "@node " + JSON.stringify(fauxJs) + " %*" + String.fromCharCode(13, 10));
} else {
  fs.writeFileSync(fauxJs, "#!" + process.execPath + NL + FAUX);
  fs.chmodSync(fauxJs, 493);
}

/* uma instalação descartável: código desta árvore, padrões de config, dado
   pequeno — e nada de sessão logada (de scripts/ só vai .js) */
var seq = 0;
function projeto() {
  var raiz = path.join(BASE, "p" + (++seq));
  fs.cpSync(path.join(RAIZ, "nucleo"), path.join(raiz, "nucleo"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "scripts"), { recursive: true });
  fs.readdirSync(path.join(RAIZ, "scripts")).filter(function (n) { return /\.js$/.test(n); })
    .forEach(function (n) { fs.copyFileSync(path.join(RAIZ, "scripts", n), path.join(raiz, "scripts", n)); });
  fs.readdirSync(path.join(RAIZ, "config")).filter(function (n) { return /\.padrao\.json$/.test(n); })
    .forEach(function (n) { gravar(path.join(raiz, "config", n), fs.readFileSync(path.join(RAIZ, "config", n))); });
  gravar(path.join(raiz, "dados", "pedidos", "ULTIMO.json"), { id: "P-CORTES", pasta: "dados/pedidos/P-CORTES" });
  return raiz;
}

/* uma foto falsa por chave: bytes diferentes para chaves diferentes, iguais
   para a mesma chave (o corte 6 compara os bytes) */
function foto(raiz, chave) {
  var arq = path.join(raiz, "fotos", chave + ".webp");
  if (!fs.existsSync(arq)) gravar(arq, "foto-falsa-" + chave + "-" + "x".repeat(50));
  return arq;
}

function cand(raiz, indice, preco, chaveFoto, extra) {
  return Object.assign({ indice: indice, titulo: "fornecedor " + indice, img: foto(raiz, chaveFoto || ("c" + indice)),
    preco: preco, variantes: [{ variantId: "v" + indice, nome: "Black", preco: preco, minQtd: 1 }] }, extra || {});
}

function montar(raiz, produtos, fichas) {
  gravar(path.join(raiz, "dados", "fila", "meli.json"), { pedido: "P-CORTES", geradoEm: "2026-11-13T12:00:00Z",
    produtos: produtos.map(function (p) { return { id: p.id, nome: p.nome, menorPreco: p.venda, irmaos: 0 }; }) });
  gravar(path.join(raiz, "dados", "fila", "jobs.json"), produtos.map(function (p) {
    return { id: p.id, nome: p.nome, fotos: [foto(raiz, "alvo-" + p.id)] };
  }));
  produtos.forEach(function (p) {
    gravar(path.join(raiz, "dados", "resultados", p.id + ".json"),
      { id: p.id, nome: p.nome, fotoAlvo: foto(raiz, "alvo-" + p.id), candidatos: p.candidatos });
  });
  if (fichas) gravar(path.join(raiz, "dados", "fila", "fichas.json"), fichas);
}

function ficha(nome) {
  return { nome: nome, oQueE: "x", obrigatorias: [{ item: "Tipo", precisa: "x" }], desejaveis: [] };
}

function rodar(raiz, script, args, env) {
  var log = path.join(raiz, "faux.log");
  var r = childProcess.spawnSync(process.execPath, [path.join(raiz, "scripts", script)].concat(args || []), {
    cwd: raiz, encoding: "utf8", timeout: 120000,
    env: Object.assign({}, process.env, {
      JOOM_VISAO_CMD: faux, JOOM_VISAO_TIMEOUT_MS: "60000", JOOM_VISAO_TENTATIVAS: "1",
      JOOM_VISAO_ISOLADA: "0", FAUX_LOG: log, JOOM_MODELO_TRIAGEM: "", JOOM_BUSCA_ID: "",
      JOOM_TETO_PARTIDA_USD: "0.01", JOOM_MODELO_OPCAO: "", JOOM_MODELO_FICHA: "", JOOM_MODELO_VISAO: "",
      /* as seções de antes da rodada 3 provam a lógica das rodadas com 3 fotos
         por rodada e arquivos separados; a seção "rodada 3" tira estas três
         chaves e prova os padrões novos (10 por rodada, 2 rodadas, folha) */
      JOOM_FINALISTAS_POR_RODADA: "3", JOOM_FINALISTAS_RODADAS: "3", JOOM_FOTO_FOLHA: "0"
    }, env || {})
  });
  return { status: r.status, saida: (r.stdout || "") + (r.stderr || "") };
}
function chamadas(raiz) {
  try {
    return fs.readFileSync(path.join(raiz, "faux.log"), "utf8").split(NL).filter(Boolean)
      .map(function (l) { return JSON.parse(l); });
  } catch (e) { return []; }
}
function zerarLog(raiz) { try { fs.unlinkSync(path.join(raiz, "faux.log")); } catch (e) { /* não havia */ } }
function semAlvo(indices) { return indices.filter(function (i) { return Number(i) < 900; }); }

console.log("trava dos cortes de IA — a conferência gasta IA só onde precisa, e mede o que gastou\n");

/* cada corte numa seção: um corte quebrado não esconde os outros */
function secao(fn) {
  try { fn(); }
  catch (e) { erros++; casos++; console.log("  FALHA a seção quebrou: " + String(e && e.message || e).split(NL)[0]); }
}

try {
  secao(function () {
    /* ═════════════ 1, 5 e 7 numa conferência só ═════════════ */
    console.log("1/5/7. finalistas, controle no primeiro lote e o custo registrado");
    var r1 = projeto();
    var A = "MLB7000000001";
    /* venda R$ 100: cinco candidatos baratos (fecham margem) e quatro caros
       (R$ 95 — não fecham com opção nenhuma) */
    var candsA = [cand(r1, 0, 95), cand(r1, 1, 8), cand(r1, 2, 95), cand(r1, 3, 6), cand(r1, 4, 95),
      cand(r1, 5, 7), cand(r1, 6, 9), cand(r1, 7, 95), cand(r1, 8, 10)];
    montar(r1, [{ id: A, nome: "Escova Elétrica Para Churrasqueira", venda: 100, candidatos: candsA }],
      { MLB7000000001: ficha("Escova Elétrica Para Churrasqueira") });
    var c1 = rodar(r1, "conferir-candidatos.js", [A]);
    if (c1.status !== 0) console.log(c1.saida);
    var fotos1 = chamadas(r1).filter(function (c) { return c.tipo === "foto"; });
    conferir("uma chamada de foto só para o produto (o controle foi no mesmo lote)", fotos1.length, 1);
    conferir("e nela os 3 mais baratos que fecham a margem, mais a foto do anúncio",
      fotos1[0] && [semAlvo(fotos1[0].indices).sort(), fotos1[0].indices.length], [["1", "3", "5"], 4]);
    var res1 = ler(path.join(r1, "dados", "resultados", A + ".json"));
    conferir("os caros (sem margem) não foram julgados",
      res1.candidatos.filter(function (c) { return c.preco === 95; }).map(function (c) { return c.visaoMatch; }),
      [undefined, undefined, undefined, undefined]);
    var fora = res1.conferenciaFicha && res1.conferenciaFicha.foraDaIA;
    conferir("e todo corte vira contador (4 sem margem, 2 não precisaram, 1 rodada, 3 fotos)",
      fora && [fora.porMargem, fora.naoEnviados, fora.rodadas, fora.enviados], [4, 2, 1, 3]);
    conferir("o fornecedor aprovado teve a opção de compra lida", !!(res1.candidatos[3].variantesConferidas), true);

    var linhas = fs.readFileSync(path.join(r1, "dados", "custo-ia", "P-CORTES.jsonl"), "utf8").split(NL).filter(Boolean)
      .map(function (l) { return JSON.parse(l); });
    conferir("uma linha de custo por chamada", linhas.length, chamadas(r1).length);
    conferir("com etapa, produto, tentativa, US$ e tokens",
      linhas[0] && [linhas[0].etapa, linhas[0].produto, linhas[0].tentativa, linhas[0].usd, linhas[0].tokens.saida],
      ["foto", A, 1, 0.01, 50]);
    var CustoIA = require(path.join(r1, "nucleo", "custo-ia.js"));
    var soma = CustoIA.somar("P-CORTES", r1);
    conferir("a frase da busca soma o que foi registrado",
      CustoIA.frase(soma), "esta busca custou ~US$ 0,020 de IA em 2 chamadas");
    conferir("busca sem chamada nenhuma não ganha frase (não 'custou US$ 0,00')",
      CustoIA.frase(CustoIA.somar("OUTRA", r1)), null);

    /* reprovar o controle continua descartando o produto inteiro */
    zerarLog(r1);
    var res1b = ler(path.join(r1, "dados", "resultados", A + ".json"));
    res1b.candidatos.forEach(function (c) { delete c.visaoMatch; delete c.conferencia; delete c.visaoPor; delete c.variantesConferidas; });
    delete res1b.conferenciaFicha;
    gravar(path.join(r1, "dados", "resultados", A + ".json"), res1b);
    var ctl = rodar(r1, "conferir-candidatos.js", [A], { FAUX_REPROVA: "900" });
    var res1c = ler(path.join(r1, "dados", "resultados", A + ".json"));
    conferir("controle reprovado (o anúncio contra a própria ficha): nada gravado",
      [/CONTROLE FALHOU/.test(ctl.saida), res1c.candidatos.some(function (c) { return c.visaoMatch !== undefined; })],
      [true, false]);
  });

  secao(function () {
    /* ═════════════ 1. a rodada seguinte, e o produto sem finalista ═════════════ */
    console.log("\n1. rodada seguinte só se a primeira reprovar; produto sem finalista não vai à IA");
    var r2 = projeto();
    var B = "MLB7000000002", C = "MLB7000000003";
    montar(r2, [
      { id: B, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
        candidatos: [cand(r2, 0, 5), cand(r2, 1, 6), cand(r2, 2, 7), cand(r2, 3, 8), cand(r2, 4, 9)] },
      { id: C, nome: "Escova Elétrica Rotativa Para Grelha", venda: 100,
        candidatos: [cand(r2, 0, 99), cand(r2, 1, 120)] }
    ], { MLB7000000002: ficha("Escova Elétrica Para Churrasqueira") });
    var c2 = rodar(r2, "conferir-ficha.js", [B, C], { FAUX_REPROVA: "0,1,2", JOOM_SEM_REMONTAR: "1",
      JOOM_TRAVA_ARQ: path.join(r2, "dados", "trava.json") });
    var ch2 = chamadas(r2);
    var fotosB = ch2.filter(function (c) { return c.tipo === "foto" && c.produto === B; });
    conferir("a 1ª rodada reprovou inteira: a 2ª foi, com os 2 seguintes",
      fotosB.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3", "4"]]);
    conferir("o produto sem finalista não recebeu chamada nenhuma (nem ficha)",
      ch2.filter(function (c) { return c.produto === C; }).length, 0);
    conferir("e o log diz quantos ficaram fora", /1 de 2 produto\(s\) sem finalista/.test(c2.saida), true);
    var resC = ler(path.join(r2, "dados", "resultados", C + ".json"));
    conferir("o resultado dele diz por quê",
      resC.conferenciaFicha && resC.conferenciaFicha.foraDaIA && resC.conferenciaFicha.foraDaIA.porMargem, 2);
  });

  secao(function () {
    /* ═════════════ 6. a mesma foto, uma vez ═════════════ */
    console.log("\n6. foto idêntica é julgada uma vez e o veredito é copiado");
    var r3 = projeto();
    var D = "MLB7000000004";
    montar(r3, [{ id: D, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [cand(r3, 0, 5, "igual"), cand(r3, 1, 6, "igual"), cand(r3, 2, 7, "igual"), cand(r3, 3, 8), cand(r3, 4, 9)] }],
      { MLB7000000004: ficha("Escova Elétrica Para Churrasqueira") });
    rodar(r3, "conferir-candidatos.js", [D]);
    var f3 = chamadas(r3).filter(function (c) { return c.tipo === "foto"; });
    conferir("três fotos DIFERENTES na rodada (a repetida foi uma vez)",
      f3[0] && semAlvo(f3[0].indices).sort(), ["0", "3", "4"]);
    var res3 = ler(path.join(r3, "dados", "resultados", D + ".json"));
    conferir("os da mesma foto herdaram o veredito, com a marca",
      [res3.candidatos[1].visaoMatch, res3.candidatos[1].conferencia.mesmaFotoDe,
        res3.candidatos[2].visaoMatch, res3.candidatos[2].conferencia.mesmaFotoDe], [true, 0, true, 0]);
  });

  secao(function () {
    /* ═════════════ 3. peça avulsa por regra ═════════════ */
    console.log("\n3. opção que é peça avulsa pelo nome não vai ao modelo");
    var r4 = projeto();
    var E = "MLB7000000005";
    var soPecas = cand(r4, 0, 5, null, { variantes: [
      { variantId: "a1", nome: "Refill", preco: 5 }, { variantId: "a2", nome: "Sponge only", preco: 6 }] });
    var misto = cand(r4, 1, 6, null, { variantes: [
      { variantId: "b1", nome: "Replacement head", preco: 6 }, { variantId: "b2", nome: "Black", preco: 15 }] });
    montar(r4, [{ id: E, nome: "Escova Elétrica Para Churrasqueira", venda: 100, candidatos: [soPecas, misto] }],
      { MLB7000000005: ficha("Escova Elétrica Para Churrasqueira") });
    rodar(r4, "conferir-candidatos.js", [E]);
    var op4 = chamadas(r4).filter(function (c) { return c.tipo === "opcao"; });
    var res4 = ler(path.join(r4, "dados", "resultados", E + ".json"));
    conferir("o fornecedor só de peças foi decidido sem modelo",
      [res4.candidatos[0].variantesConferidas.modelo, res4.candidatos[0].variantesConferidas.nao.sort()],
      ["regra", ["a1", "a2"]]);
    conferir("o outro foi ao modelo só com a opção que sobrou",
      op4.length === 1 && op4[0].indices, ["1", "op:1) Black — R$ 15,00"]);
    conferir("e a peça entra no registro dele como NAO",
      [res4.candidatos[1].variantesConferidas.sao, res4.candidatos[1].variantesConferidas.nao], [["b2"], ["b1"]]);
    conferir("o nome ambíguo ('Customized', 'Black with charger') não é negado pela regra",
      [require(path.join(r4, "nucleo", "variante.js")).ehPecaAvulsa("Customized", " escova "),
        require(path.join(r4, "nucleo", "variante.js")).ehPecaAvulsa("Black with charger", " escova ")], [false, false]);
    conferir("nem a palavra que é o próprio produto do anúncio ('Refil' num anúncio de refil)",
      require(path.join(r4, "nucleo", "variante.js")).ehPecaAvulsa("Refil", " refil para escova "), false);

    /* revisão do PR #162, rodada 12: "spare" achado DENTRO de "transparent"
       negava a cor e tirava o fornecedor da conta sem perguntar ao modelo */
    console.log("\nrevisão #162 (12). cor \"Transparent\"/\"Transparente\" não é peça avulsa (\"spare\" dentro da palavra)");
    var V23 = require(path.join(r4, "nucleo", "variante.js"));
    var caixa = { nome: "Caixa organizadora plastica", oQueE: "Caixa para organizar objetos" };
    conferir("Transparent, Transparente e Transparentes: nenhuma negada; 'Spare part' e 'Spares' seguem negadas",
      [V23.pecasPorRegra(caixa, [{ nome: "Transparent", preco: 10 }, { nome: "Transparente", preco: 10 },
        { nome: "Transparentes", preco: 10 }]).nao,
        V23.pecasPorRegra(caixa, [{ nome: "Spare part", preco: 10 }, { nome: "Spares", preco: 10 }]).nao],
      [[], [1, 2]]);
    var r23 = projeto();
    var TR = "MLB7000000023";
    montar(r23, [{ id: TR, nome: "Caixa organizadora plastica", venda: 100, candidatos: [
      cand(r23, 0, 10, null, { variantes: [{ variantId: "t1", nome: "Transparent", preco: 10 },
        { variantId: "t2", nome: "Transparente", preco: 10 }] })] }],
      { MLB7000000023: { nome: "Caixa organizadora plastica", oQueE: "Caixa para organizar objetos",
        obrigatorias: [{ item: "Tipo", precisa: "x" }], desejaveis: [] } });
    rodar(r23, "conferir-candidatos.js", [TR]);
    var op23 = chamadas(r23).filter(function (c) { return c.tipo === "opcao"; });
    var res23 = ler(path.join(r23, "dados", "resultados", TR + ".json"));
    conferir("na conferência, as duas cores vão ao modelo (não são decididas pela regra)",
      [res23.candidatos[0].variantesConferidas && res23.candidatos[0].variantesConferidas.modelo !== "regra",
        op23.length === 1 && op23[0].indices.length], [true, 3]);
  });

  secao(function () {
    /* ═════════════ 4. ficha pelo título e guardada ═════════════ */
    console.log("\n4. a ficha sai do título e fica guardada por MLB");
    var r5 = projeto();
    var F = "MLB7000000006", G = "MLB7000000007";
    montar(r5, [
      { id: F, nome: "Kit 3 Pelúcias Pato Elefante Porco Com Apito", venda: 100, candidatos: [cand(r5, 0, 5)] },
      { id: G, nome: "Kit", venda: 100, candidatos: [cand(r5, 0, 5)] }
    ]);
    var c5 = rodar(r5, "ficha-produto.js", [F, G], { JOOM_FICHA_POR_REGRA: "1" });
    var fichas5 = ler(path.join(r5, "dados", "fila", "fichas.json"));
    var fichaChamadas = chamadas(r5).filter(function (c) { return c.tipo === "ficha"; });
    conferir("título que diz o que é: ficha por regra, sem chamada",
      [fichas5[F] && fichas5[F].modelo, fichaChamadas.map(function (c) { return c.produto; })], ["regra", [G]]);
    conferir("com a quantidade do kit como exigência",
      fichas5[F] && fichas5[F].obrigatorias.map(function (o) { return o.item; }), ["Mesmo produto", "Quantidade"]);
    zerarLog(r5);
    var c5b = rodar(r5, "ficha-produto.js", [F, G], { JOOM_FICHA_POR_REGRA: "1" });
    conferir("na busca seguinte, as duas fichas são reaproveitadas (nenhuma chamada)",
      [chamadas(r5).length, /2 produto\(s\) já tinham ficha guardada/.test(c5b.saida)], [0, true]);
    zerarLog(r5);
    rodar(r5, "ficha-produto.js", [F, "--refazer"]);
    conferir("--refazer pede ao modelo de novo (o padrão é a ficha pelo modelo)", chamadas(r5).length, 1);
    if (c5.status !== 0) console.log(c5.saida);
  });

  secao(function () {
    /* ═════════════ 2. triagem ═════════════ */
    console.log("\n2. com triagem, o modelo barato só tira candidato");
    var r6 = projeto();
    var H = "MLB7000000008";
    montar(r6, [{ id: H, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [cand(r6, 0, 5), cand(r6, 1, 6), cand(r6, 2, 7)] }],
      { MLB7000000008: ficha("Escova Elétrica Para Churrasqueira") });
    rodar(r6, "conferir-candidatos.js", [H]);
    /* a leitura de opção tem modelo próprio desde a rodada 2 (JOOM_MODELO_OPCAO);
       a triagem é da FOTO */
    conferir("sem a chave, nenhuma foto vai a outro modelo",
      chamadas(r6).filter(function (c) { return c.tipo === "foto" && c.modelo !== "claude-haiku-5-5"; }).length, 0);
    zerarLog(r6);
    var res6 = ler(path.join(r6, "dados", "resultados", H + ".json"));
    res6.candidatos.forEach(function (c) { delete c.visaoMatch; delete c.conferencia; delete c.visaoPor; delete c.variantesConferidas; });
    gravar(path.join(r6, "dados", "resultados", H + ".json"), res6);
    /* a triagem só existe com um modelo de visão diferente dela: desde a
       rodada 3 o padrão já é o Haiku, então a prova liga o Fable na visão */
    rodar(r6, "conferir-candidatos.js", [H], { JOOM_MODELO_TRIAGEM: "claude-haiku-5-5", JOOM_MODELO_VISAO: "claude-fable-5",
      FAUX_TRIAGEM: "claude-haiku-5-5", FAUX_TRIAGEM_REPROVA: "1" });
    var f6 = chamadas(r6).filter(function (c) { return c.tipo === "foto"; });
    conferir("a triagem viu todos; o Fable só os que ela não reprovou (e o anúncio)",
      f6.map(function (c) { return [c.modelo, semAlvo(c.indices).sort()]; }),
      [["claude-haiku-5-5", ["0", "1", "2"]], ["claude-fable-5", ["0", "2"]]]);
    var res6b = ler(path.join(r6, "dados", "resultados", H + ".json"));
    conferir("o reprovado pela triagem fica com o nome dela; os aprovados, com o do Fable",
      res6b.candidatos.map(function (c) { return [c.visaoMatch, c.visaoPor]; }),
      [[true, "claude-fable-5"], [false, "claude-haiku-5-5"], [true, "claude-fable-5"]]);
  });

  secao(function () {
    /* ═════════════ teto de gasto da busca ═════════════ */
    console.log("\nteto. JOOM_TETO_IA_USD: passou do teto, a chamada nem sai");
    var r7 = projeto();
    var T = "MLB7000000009";
    montar(r7, [{ id: T, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [cand(r7, 0, 5), cand(r7, 1, 6), cand(r7, 2, 7)] }],
      { MLB7000000009: ficha("Escova Elétrica Para Churrasqueira") });
    var ct = rodar(r7, "conferir-candidatos.js", [T], { JOOM_TETO_IA_USD: "0.015" });
    /* rodada 2: a próxima chamada tem de CABER — 0 + 0,01 cabe em 0,015; 0,01 + 0,01 não */
    conferir("a 1ª chamada cabe no teto e a 2ª, que passaria dele, não sai", chamadas(r7).length, 1);
    conferir("e o motivo aparece", /teto de gasto de IA desta busca/.test(ct.saida), true);
  });

  secao(function () {
    /* ═════════════ revisão do PR #162: os cinco achados ═════════════ */
    console.log("\nrevisão #162. a rodada só para com fornecedor que SERVE (opção de compra lida)");
    var r8 = projeto();
    var K = "MLB7000000010";
    montar(r8, [{ id: K, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [cand(r8, 0, 5), cand(r8, 1, 6), cand(r8, 2, 7), cand(r8, 3, 8)] }],
      { MLB7000000010: ficha("Escova Elétrica Para Churrasqueira") });
    rodar(r8, "conferir-candidatos.js", [K], { FAUX_OPCAO_NAO: "0,1,2" });
    var f8 = chamadas(r8).filter(function (c) { return c.tipo === "foto"; });
    conferir("os 3 aprovados pela foto só vendiam outra coisa: a 2ª rodada foi",
      f8.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3"]]);
    var res8 = ler(path.join(r8, "dados", "resultados", K + ".json"));
    conferir("e o da 2ª rodada tem a opção confirmada",
      res8.candidatos[3].variantesConferidas && res8.candidatos[3].variantesConferidas.sao, ["v3"]);
    conferir("as contagens de opção somam as duas rodadas",
      [res8.conferenciaFicha.variantes.fornecedores, res8.conferenciaFicha.foraDaIA.achouFornecedor], [4, true]);
  });

  secao(function () {
    console.log("\nrevisão #162. foto que não baixou é falha contada, não \"não precisaram\"");
    var r9 = projeto();
    var Q = "MLB7000000011";
    var semArquivo = cand(r9, 1, 6); semArquivo.img = path.join(r9, "fotos", "nao-existe.webp");
    montar(r9, [{ id: Q, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [cand(r9, 0, 5), semArquivo, cand(r9, 2, 7)] }],
      { MLB7000000011: ficha("Escova Elétrica Para Churrasqueira") });
    var c9 = rodar(r9, "conferir-candidatos.js", [Q]);
    var fx9 = ler(path.join(r9, "dados", "resultados", Q + ".json")).conferenciaFicha.foraDaIA;
    conferir("semFoto 1, e ele não entra em \"não precisaram\"", [fx9.semFoto, fx9.naoEnviados], [1, 0]);
    conferir("o log diz que a foto não baixou", /1 FOTO NÃO BAIXOU/.test(c9.saida), true);
  });

  secao(function () {
    console.log("\nrevisão #162. registro de custo ilegível não some da soma");
    var r11 = projeto();
    var CustoIA9 = require(path.join(r11, "nucleo", "custo-ia.js"));
    gravar(path.join(r11, "dados", "custo-ia", "P-CORTES.jsonl"),
      JSON.stringify({ busca: "P-CORTES", etapa: "foto", usd: 0.25 }) + NL + "{linha cortada no mei" + NL);
    var s9 = CustoIA9.somar("P-CORTES", r11);
    conferir("a linha ilegível é contada", s9.ilegiveis, 1);
    conferir("e a frase diz que o total é piso", /1 registro ilegível: o total é no mínimo isso/.test(CustoIA9.frase(s9)), true);
  });

  secao(function () {
    console.log("\nrevisão #162. o teto vale para quem esperava na fila");
    var r10 = projeto();
    var prova = path.join(r10, "teto.js");
    gravar(prova, [
      "var V = require(" + JSON.stringify(path.join(r10, "nucleo", "visao.js")) + ");",
      "Promise.all([1, 2, 3, 4].map(function (i) { return V.runClaude(\"Candidatos:\\n\" + i + \": x\", \"claude-fable-5\", { etapa: \"foto\" }); }))",
      "  .then(function () { console.log(\"pronto\"); });"
    ].join(NL));
    var cp10 = childProcess.spawnSync(process.execPath, [prova], { cwd: r10, encoding: "utf8", timeout: 120000,
      env: Object.assign({}, process.env, { JOOM_VISAO_CMD: faux, JOOM_VISAO_TENTATIVAS: "1", JOOM_VISAO_ISOLADA: "0",
        FAUX_LOG: path.join(r10, "faux.log"), JOOM_TETO_IA_USD: "0.015", JOOM_BUSCA_ID: "", JOOM_TETO_PARTIDA_USD: "0.01" }) });
    /* até a rodada 1 saíam 2 (a 2ª começava com 0,01 gasto e fechava em 0,02, acima do teto) */
    conferir("4 pedidos juntos, teto de 1,5 chamada: sai 1 (em série), os outros param",
      [chamadas(r10).length, /teto de gasto de IA desta busca/.test(cp10.stdout + cp10.stderr)], [1, true]);
  });

  /* a mesma prova do teto, com o CLI respondendo de outro jeito ou o disco
     recusando o registro */
  function provaDoTeto(nome, envExtra, preparar) {
    var r = projeto();
    if (preparar) preparar(r);
    var prova = path.join(r, "teto.js");
    gravar(prova, [
      "var V = require(" + JSON.stringify(path.join(r, "nucleo", "visao.js")) + ");",
      "Promise.all([1, 2, 3].map(function (i) { return V.runClaude(\"Candidatos:\\n\" + i + \": x\", \"claude-fable-5\", { etapa: \"foto\" }); }))",
      "  .then(function () { console.log(\"pronto\"); });"
    ].join(NL));
    var p = childProcess.spawnSync(process.execPath, [prova], { cwd: r, encoding: "utf8", timeout: 120000,
      env: Object.assign({}, process.env, { JOOM_VISAO_CMD: faux, JOOM_VISAO_TENTATIVAS: "1", JOOM_VISAO_ISOLADA: "0",
        FAUX_LOG: path.join(r, "faux.log"), JOOM_TETO_IA_USD: "1", JOOM_BUSCA_ID: "" }, envExtra || {}) });
    return { chamadas: chamadas(r).length, saida: p.stdout + p.stderr, raiz: r };
  }

  secao(function () {
    console.log("\nrevisão #162 (2). gasto desconhecido para o teto");
    var sem = provaDoTeto("sem-custo", { FAUX_SEM_CUSTO: "1" });
    conferir("o CLI não informou o custo: depois da 1ª, nenhuma sai (teto de US$ 1 não pode ser garantido)",
      [sem.chamadas, /não pode ser garantido/.test(sem.saida)], [1, true]);
    var disco = provaDoTeto("disco", {}, function (r) {
      /* dados/custo-ia como ARQUIVO: nem o registro nem a marca de perda gravam */
      gravar(path.join(r, "dados", "custo-ia"), "não é uma pasta");
    });
    /* No Windows, ler um caminho que passa por um ARQUIVO dá ENOENT ("ainda não
       gastou"): a 1ª chamada sai, o registro falha e o aviso aparece. No Linux
       dá ENOTDIR: a leitura já falha e o teto recusa antes da 1ª. Os dois são
       o comportamento seguro — o que não pode é passar de uma chamada calado. */
    conferir("o registro não grava: no máximo 1 chamada, e o motivo aparece",
      [disco.chamadas <= 1,
        /não consegui registrar o custo|não pode ser garantido/.test(disco.saida),
        disco.chamadas === 0 || /não consegui registrar o custo/.test(disco.saida)], [true, true, true]);
    var CustoIAp = require(path.join(RAIZ, "nucleo", "custo-ia.js"));
    var rp = projeto();
    gravar(path.join(rp, "dados", "custo-ia", "P-CORTES.jsonl"), JSON.stringify({ busca: "P-CORTES", usd: 0.25 }) + NL);
    gravar(path.join(rp, "dados", "custo-ia", "P-CORTES.perdidos"), "1" + NL);
    conferir("a marca de registro perdido entra na soma e a frase diz que o total é piso",
      CustoIAp.frase(CustoIAp.somar("P-CORTES", rp)),
      "esta busca custou ~US$ 0,250 de IA em 2 chamadas (1 que não pôde ser registrada: o total é no mínimo isso)");
  });

  secao(function () {
    console.log("\nrevisão #162 (3). registro de custo que não se lê não libera o teto");
    var leitura = provaDoTeto("leitura", {}, function (r) {
      /* o .jsonl desta busca é uma PASTA: existe, e não dá para ler */
      fs.mkdirSync(path.join(r, "dados", "custo-ia", "P-CORTES.jsonl"), { recursive: true });
    });
    conferir("com o registro ilegível, nenhuma chamada sai sob teto", leitura.chamadas, 0);
    var CustoIAl = require(path.join(RAIZ, "nucleo", "custo-ia.js"));
    var sl = CustoIAl.somar("P-CORTES", leitura.raiz);
    conferir("a soma diz que não leu, e a frase também",
      [!!(sl && sl.erroLeitura), /não foi possível ler quanto a IA desta busca custou/.test(CustoIAl.frase(sl) || "")], [true, true]);
    /* a tela não leva código técnico, nem na falha total nem na parcial (rodada 7) */
    var parcial = { chamadas: 2, usd: 0.4, semValor: 0, ilegiveis: 0, perdidos: 0, erroLeitura: "EIO" };
    conferir("nenhum código do sistema (EACCES, EISDIR, EIO) na frase da tela",
      [/E[A-Z]{2,}/.test(CustoIAl.frase(sl) || ""), /E[A-Z]{2,}/.test(CustoIAl.frase(parcial)),
        /parte do registro não pôde ser lida/.test(CustoIAl.frase(parcial))], [false, false, true]);
    var rp2 = projeto();
    gravar(path.join(rp2, "dados", "custo-ia", "P-CORTES.perdidos"), "1" + NL);
    var sp2 = CustoIAl.somar("P-CORTES", rp2);
    conferir("só a marca de perda (outro processo), sem .jsonl: a soma não some", !!(sp2 && sp2.perdidos === 1), true);
  });

  secao(function () {
    console.log("\nrevisão #162 (5). a parada usa o peso que o fornecedor declara");
    var r16 = projeto();
    var PD = "MLB7000000016";
    function pesado(i) {
      return cand(r16, i, 10, null, { pesoDeclarado: { gramas: 8000, fonte: "spec", rotulo: "Peso (kg)", valor: "8" } });
    }
    montar(r16, [{ id: PD, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [pesado(0), pesado(1), pesado(2), cand(r16, 3, 12)] }],
      { MLB7000000016: ficha("Escova Elétrica Para Churrasqueira") });
    rodar(r16, "conferir-candidatos.js", [PD]);
    var f16 = chamadas(r16).filter(function (c) { return c.tipo === "foto"; });
    conferir("8 kg declarados (pacote de 11 kg) não fecham: a 2ª rodada foi",
      f16.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3"]]);

    console.log("\nrevisão #162 (6). quantidade a confirmar troca o peso declarado pelo padrão no painel");
    var r18 = projeto();
    /* a Memória de custos de quem opera com peso padrão de 2 kg (a prova da
       revisão): com ele, o peso declarado leve muda o frete */
    gravar(require(path.join(r18, "nucleo", "config.js")).naRaiz(r18).par("custos").ARQ, { pesoPadraoKg: 2 });
    var QC = "MLB7000000018";
    var leve = { gramas: 100, fonte: "spec", rotulo: "Peso (g)", valor: "100" };
    /* o corte fica ENTRE a margem com o peso declarado (leve) e a com o peso
       padrão, para o mesmo custo — calculado com os módulos desta árvore */
    var Conta18 = require(path.join(r18, "nucleo", "conta-do-produto.js"));
    var Calc18 = require(path.join(r18, "nucleo", "calculo-ml.js"));
    var custos18 = require(path.join(r18, "nucleo", "custos.js")).lerCustos();
    var mPadrao = Calc18.avaliar(100, 34, Conta18.parametros(custos18, {}).cfg).margemContribuicaoPct;
    var mLeve = Calc18.avaliar(100, 34, Conta18.parametros(custos18, { pesoDeclarado: leve }).cfg).margemContribuicaoPct;
    var corte18 = String((mPadrao + mLeve) / 2);
    function conjunto2(i) {
      return cand(r18, i, 34, null, { pesoDeclarado: leve,
        variantes: [{ variantId: "s" + i, nome: "2pcs set", preco: 34 }] });
    }
    montar(r18, [{ id: QC, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [conjunto2(0), conjunto2(1), conjunto2(2),
        cand(r18, 3, 35, null, { pesoDeclarado: leve, variantes: [{ variantId: "s3", nome: "1 pc", preco: 35 }] })] }],
      { MLB7000000018: ficha("Escova Elétrica Para Churrasqueira") });
    rodar(r18, "conferir-candidatos.js", [QC], { JOOM_MIN_CONTRIBUICAO_PCT: corte18 });
    var f18 = chamadas(r18).filter(function (c) { return c.tipo === "foto"; });
    conferir("o peso leve só vale sem quantidade a confirmar: a 2ª rodada foi (corte " +
      Math.round(Number(corte18) * 100) / 100 + "%, padrão " + Math.round(mPadrao * 100) / 100 + "%, leve " + Math.round(mLeve * 100) / 100 + "%)",
      mLeve > mPadrao && f18.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3"]]);

    console.log("\nrevisão #162 (5). opção de outra MEDIDA não encerra a rodada");
    var r17 = projeto();
    var MD = "MLB7000000017";
    function medida(i, nome) {
      return cand(r17, i, 5 + i, null, { variantes: [{ variantId: "m" + i, nome: nome, preco: 5 + i }] });
    }
    montar(r17, [{ id: MD, nome: "Disco de Corte Diamantado 115 mm", venda: 100,
      candidatos: [medida(0, "125mm"), medida(1, "125mm"), medida(2, "125mm"), medida(3, "115mm")] }],
      { MLB7000000017: ficha("Disco de Corte Diamantado 115 mm") });
    rodar(r17, "conferir-candidatos.js", [MD]);
    var f17 = chamadas(r17).filter(function (c) { return c.tipo === "foto"; });
    conferir("os de 125 mm não servem para o anúncio de 115 mm: a 2ª rodada foi",
      f17.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3"]]);

    console.log("\nrevisão #162 (7). medida que casa, mas o piso do painel escolhe outra opção");
    var r19 = projeto();
    var PM = "MLB7000000019";
    function casaMasCara(i) {
      return cand(r19, i, 5 + i, null, { variantes: [
        { variantId: "c" + i, nome: "115mm", preco: 5 + i }, { variantId: "d" + i, nome: "Black Pro Max", preco: 100 }] });
    }
    montar(r19, [{ id: PM, nome: "Disco de Corte Diamantado 115 mm", venda: 100,
      candidatos: [casaMasCara(0), casaMasCara(1), casaMasCara(2),
        cand(r19, 3, 9, null, { variantes: [{ variantId: "e3", nome: "115mm", preco: 9 }] })] }],
      { MLB7000000019: ficha("Disco de Corte Diamantado 115 mm") });
    rodar(r19, "conferir-candidatos.js", [PM]);
    var f19 = chamadas(r19).filter(function (c) { return c.tipo === "foto"; });
    conferir("com a opção de R$ 100 também confirmada, a 2ª rodada foi",
      f19.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3"]]);

    console.log("\nrevisão #162 (9). comissão de OUTRA busca não corta ninguém antes da IA");
    var r21 = projeto();
    var CM = "MLB7000000021";
    montar(r21, [{ id: CM, nome: "Escova Elétrica Para Churrasqueira", venda: 100, candidatos: [cand(r21, 0, 34.5)] }]);
    var Conta21 = require(path.join(r21, "nucleo", "conta-do-produto.js"));
    var Calc21 = require(path.join(r21, "nucleo", "calculo-ml.js"));
    var custos21 = require(path.join(r21, "nucleo", "custos.js")).lerCustos();
    var mAlta = Calc21.avaliar(100, 34.5, Conta21.parametros(custos21, { comissaoPct: 30 }).cfg).margemContribuicaoPct;
    var mPadrao21 = Calc21.avaliar(100, 34.5, Conta21.parametros(custos21, {}).cfg).margemContribuicaoPct;
    process.env.JOOM_MIN_CONTRIBUICAO_PCT = String((mAlta + mPadrao21) / 2);
    try {
      var F21 = require(path.join(r21, "nucleo", "finalistas.js"));
      var res21 = ler(path.join(r21, "dados", "resultados", CM + ".json"));
      function filaCom(meta) {
        gravar(path.join(r21, "dados", "fila", "comissoes.json"), meta);
        return F21.filaDoProduto(r21, res21, { nome: res21.nome }).fila.length;
      }
      var itens = {}; itens[CM] = { pct: 30 };
      conferir("comissão de 30% DESTA busca corta; de outro pedido ou anterior à fila, não (vale a padrão)",
        [mAlta < mPadrao21,
          filaCom({ pedido: "P-CORTES", geradoEm: "2026-11-13T13:00:00Z", itens: itens }),
          filaCom({ pedido: "OUTRO", geradoEm: "2026-11-13T13:00:00Z", itens: itens }),
          filaCom({ pedido: "P-CORTES", geradoEm: "2026-11-12T10:00:00Z", itens: itens })],
        [true, 0, 1, 1]);
    } finally { delete process.env.JOOM_MIN_CONTRIBUICAO_PCT; }

    console.log("\nrevisão #162 (8). título com acento: a opção que é o próprio produto entra na margem");
    var F20 = require(path.join(RAIZ, "nucleo", "finalistas.js"));
    conferir("\"Brush head\" num anúncio de \"Cabeçote\" é o produto: custo otimista R$ 5, não R$ 100",
      F20.custoOtimista({ variantes: [{ nome: "Brush head", preco: 5 }, { nome: "Black", preco: 100 }] },
        { nome: "Cabeçote de escova elétrica" }), 5);

    console.log("\nrevisão #162 (5). a peça que é o próprio produto, em outro idioma");
    var V16 = require(path.join(RAIZ, "nucleo", "variante.js"));
    conferir("Battery/Gloves/Sponge em anúncios de bateria, luvas e esponja não são negadas",
      [["Bateria Recarregavel 18650", "Battery 18650"], ["Luvas Para Churrasqueira", "Gloves"], ["Esponja Para Limpeza", "Sponge"]]
        .map(function (x) { return V16.pecasPorRegra({ nome: x[0] }, [{ nome: x[1], preco: 1 }]).nao.length; }), [0, 0, 0]);
    conferir("e num anúncio de escova, 'Sponge only' continua negada",
      V16.pecasPorRegra({ nome: "Escova Elétrica Churrasqueira" }, [{ nome: "Sponge only", preco: 1 }]).nao, [1]);

    console.log("\nrevisão #162 (5). teto com valor inválido não vira \"sem teto\"");
    var abc = provaDoTeto("abc", { JOOM_TETO_IA_USD: "abc" });
    var neg = provaDoTeto("neg", { JOOM_TETO_IA_USD: "-1" });
    var virg = provaDoTeto("virgula", { JOOM_TETO_IA_USD: "1,50" });
    conferir("'abc' e '-1': nenhuma chamada, com o motivo; '1,50' vale 1.50 (as 3 saem)",
      [abc.chamadas, /não é um valor em dólares/.test(abc.saida), neg.chamadas, virg.chamadas], [0, true, 0, 3]);
  });

  secao(function () {
    console.log("\nrevisão #162 (4). a parada usa o custo de UMA VENDA (kit do anúncio)");
    var r14 = projeto();
    var KT = "MLB7000000014";
    function peca(i, preco) {
      return cand(r14, i, preco, null, { variantes: [{ variantId: "u" + i, nome: "1 pc", preco: preco }] });
    }
    var conjunto = cand(r14, 3, 8, null, { variantes: [{ variantId: "k3", nome: "10pcs set", preco: 8 }] });
    montar(r14, [{ id: KT, nome: "Kit 10 Discos de Corte 115 mm", venda: 100,
      candidatos: [peca(0, 5), peca(1, 6), peca(2, 7), conjunto] }],
      { MLB7000000014: ficha("Kit 10 Discos de Corte 115 mm") });
    rodar(r14, "conferir-candidatos.js", [KT]);
    var f14 = chamadas(r14).filter(function (c) { return c.tipo === "foto"; });
    conferir("R$ 5 por peça num kit de 10 não fecha: a 2ª rodada foi",
      f14.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3"]]);

    console.log("\nrevisão #162 (4). teto zero não deixa sair nem a primeira");
    var zero = provaDoTeto("zero", { JOOM_TETO_IA_USD: "0" });
    conferir("teto 0: nenhuma chamada", zero.chamadas, 0);

    console.log("\nrevisão #162 (4). o custo chega à tela mesmo sem veredito novo");
    var r15 = projeto();
    var Z = "MLB7000000015";
    montar(r15, [{ id: Z, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [cand(r15, 0, 5), cand(r15, 1, 6)] }],
      { MLB7000000015: ficha("Escova Elétrica Para Churrasqueira") });
    /* um painel desta busca, sem custo ainda */
    gravar(path.join(r15, "data.js"), "/* cabeçalho */\nwindow.JOOM_DATA = " +
      JSON.stringify({ pedido: "P-CORTES", achados: [], custoIA: null }) + ";\n");
    /* o controle reprova (índice do alvo): a conferência gasta e não dá veredito */
    var c15 = rodar(r15, "conferir-ficha.js", [Z], { FAUX_REPROVA: "900",
      JOOM_TRAVA_ARQ: path.join(r15, "dados", "trava.json") });
    var painel = {};
    new Function("window", fs.readFileSync(path.join(r15, "data.js"), "utf8"))(painel);
    conferir("sem remontar, o painel ganha a frase do custo",
      [/NÃO re-montei/.test(c15.saida), !!(painel.JOOM_DATA.custoIA && /custou ~US\$ 0,010/.test(painel.JOOM_DATA.custoIA.frase))],
      [true, true]);
    conferir("e o resto do data.js fica como estava (cabeçalho, achados)",
      [/^\/\* cabeçalho \*\//.test(fs.readFileSync(path.join(r15, "data.js"), "utf8")), painel.JOOM_DATA.achados.length], [true, 0]);
  });

  secao(function () {
    console.log("\nrevisão #162 (3). a parada usa o pior custo que o painel pode escolher");
    var r13 = projeto();
    var N = "MLB7000000013";
    function duas(i) {
      return cand(r13, i, 5 + i, null, { variantes: [
        { variantId: "p" + i, nome: "Black", preco: 5 + i }, { variantId: "q" + i, nome: "Black Pro Max", preco: 100 }] });
    }
    montar(r13, [{ id: N, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [duas(0), duas(1), duas(2), cand(r13, 3, 8)] }],
      { MLB7000000013: ficha("Escova Elétrica Para Churrasqueira") });
    /* a leitura confirma as DUAS opções; o piso de metade da mediana do painel
       ficaria com a de R$ 100 */
    rodar(r13, "conferir-candidatos.js", [N]);
    var f13 = chamadas(r13).filter(function (c) { return c.tipo === "foto"; });
    conferir("com opção confirmada que não fecha a margem, a 2ª rodada foi",
      f13.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3"]]);
  });

  secao(function () {
    console.log("\nrevisão #162 (11). a parada usa o mínimo INTEIRO do painel, sem folga de arredondamento");
    var r22 = projeto();
    var FR = "MLB7000000022";
    var CARO = 40;
    function quase(i, barato) {
      return cand(r22, i, barato, null, { variantes: [
        { variantId: "x" + i, nome: "Black", preco: barato }, { variantId: "y" + i, nome: "Black Pro Max", preco: CARO }] });
    }
    montar(r22, [{ id: FR, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [quase(0, 5), quase(1, 6), quase(2, 7), cand(r22, 3, 8)] }],
      { MLB7000000022: ficha("Escova Elétrica Para Churrasqueira") });
    var Conta22 = require(path.join(r22, "nucleo", "conta-do-produto.js"));
    var Calc22 = require(path.join(r22, "nucleo", "calculo-ml.js"));
    var custos22 = require(path.join(r22, "nucleo", "custos.js")).lerCustos();
    var mCaro = Calc22.avaliar(100, CARO, Conta22.parametros(custos22, {}).cfg).margemContribuicaoPct;
    /* o mínimo fica 0,005 ponto ACIMA da margem da opção cara: o painel
       (montar-data.js, contrib < mínimo) corta; a parada também tem de cortar */
    var minimo22 = String(mCaro + 0.005);
    process.env.JOOM_MIN_CONTRIBUICAO_PCT = minimo22;
    try {
      var F22 = require(path.join(r22, "nucleo", "finalistas.js"));
      var fila22 = F22.filaDoProduto(r22, ler(path.join(r22, "dados", "resultados", FR + ".json")),
        { nome: "Escova Elétrica Para Churrasqueira" });
      conferir("margem 0,005 ponto abaixo do mínimo: o fornecedor NÃO serve para a parada; no mínimo exato, serve",
        [fila22.fechaNoPiorCaso({}, [{ nome: "Black Pro Max", preco: CARO }]),
          (function () {
            process.env.JOOM_MIN_CONTRIBUICAO_PCT = String(mCaro);
            var F = F22.filaDoProduto(r22, ler(path.join(r22, "dados", "resultados", FR + ".json")),
              { nome: "Escova Elétrica Para Churrasqueira" });
            process.env.JOOM_MIN_CONTRIBUICAO_PCT = minimo22;
            return F.fechaNoPiorCaso({}, [{ nome: "Black Pro Max", preco: CARO }]);
          })()],
        [false, true]);
    } finally { delete process.env.JOOM_MIN_CONTRIBUICAO_PCT; }
    /* a rodada inteira: os três primeiros só têm confirmada a opção de R$ 40 */
    rodar(r22, "conferir-candidatos.js", [FR], { FAUX_OPCAO_SO_ULTIMA: "0,1,2", JOOM_MIN_CONTRIBUICAO_PCT: minimo22 });
    var f22 = chamadas(r22).filter(function (c) { return c.tipo === "foto"; });
    conferir("a opção confirmada fica 0,005 ponto abaixo do mínimo: a 2ª rodada foi",
      f22.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3"]]);
  });

  secao(function () {
    console.log("\nrevisão #162 (2). a rodada só para se a opção CONFIRMADA ainda fecha a margem");
    var r12 = projeto();
    var M = "MLB7000000012";
    function caro(i, barato) {
      return cand(r12, i, barato, null, { variantes: [
        { variantId: "x" + i, nome: "Black", preco: barato }, { variantId: "y" + i, nome: "Black Pro Max", preco: 100 }] });
    }
    montar(r12, [{ id: M, nome: "Escova Elétrica Para Churrasqueira", venda: 100,
      candidatos: [caro(0, 5), caro(1, 6), caro(2, 7), cand(r12, 3, 8)] }],
      { MLB7000000012: ficha("Escova Elétrica Para Churrasqueira") });
    /* nos três primeiros, a leitura confirma só a opção de R$ 100 (margem negativa) */
    rodar(r12, "conferir-candidatos.js", [M], { FAUX_OPCAO_SO_ULTIMA: "0,1,2" });
    var f12 = chamadas(r12).filter(function (c) { return c.tipo === "foto"; });
    conferir("a opção confirmada não fecha a margem: a 2ª rodada foi",
      f12.map(function (c) { return semAlvo(c.indices).sort(); }), [["0", "1", "2"], ["3"]]);
    var res12 = ler(path.join(r12, "dados", "resultados", M + ".json"));
    conferir("e achou o fornecedor que serve",
      [res12.conferenciaFicha.foraDaIA.achouFornecedor, res12.candidatos[3].visaoMatch], [true, true]);
  });

  secao(function () {
    console.log("\nrevisão #162. a instalação descartável mora na base de testes");
    conferir("dentro de dados/testes ou de JOOM_TESTES_DIR, nunca no temp do sistema",
      path.resolve(BASE).indexOf(path.resolve(os.tmpdir())) === 0 && !process.env.JOOM_TESTES_DIR, false);
  });

  secao(function () {
    /* ═════════════ 7. o envelope com erro não vira veredito ═════════════ */
    console.log("\n7. o envelope do --output-format json");
    var Visao = require(path.join(RAIZ, "nucleo", "visao.js"));
    conferir("resposta normal: o texto vem de `result` e o custo de `total_cost_usd`",
      (function () { var e = Visao.lerEnvelope(JSON.stringify({ type: "result", result: "#0 FALHA=[]", total_cost_usd: 0.2, usage: {} })); return [e.texto, e.usd, e.erro]; })(),
      ["#0 FALHA=[]", 0.2, null]);
    conferir("is_error é falha, não um veredito",
      (function () { var e = Visao.lerEnvelope(JSON.stringify({ type: "result", is_error: true, result: "Credit balance is too low", total_cost_usd: 0 })); return [e.texto, /erro/.test(e.erro)]; })(),
      ["", true]);
    conferir("saída em texto (CLI antigo) segue como texto, sem custo",
      (function () { var e = Visao.lerEnvelope("#0 FALHA=[] DUVIDA=[]"); return [e.texto, e.usd]; })(),
      ["#0 FALHA=[] DUVIDA=[]", null]);
  });
  /* ═══════════════════ RODADA 2 DOS CORTES (13/11/2026) ═══════════════════ */
  secao(function () {
    console.log("\nrodada 2 (3). o teto não passa nem por UMA chamada");
    /* a pesquisa pequena de 13/11: teto de US$ 0,75, a última chamada começou
       com 0,72 e fechou em 0,924. Aqui: cada chamada custa 0,20, teto 0,50 —
       até a rodada 1 saíam 3 (0,60); agora a 3ª não cabe e não sai */
    var r = projeto();
    var prova = path.join(r, "teto.js");
    gravar(prova, [
      "var V = require(" + JSON.stringify(path.join(r, "nucleo", "visao.js")) + ");",
      "var C = require(" + JSON.stringify(path.join(r, "nucleo", "custo-ia.js")) + ");",
      "Promise.all([1, 2, 3].map(function (i) { return V.runClaude(\"Candidatos:\\n\" + i + \": x\", \"claude-fable-5\", { etapa: \"foto\" }); }))",
      "  .then(function () { console.log(\"GASTO \" + C.somar(C.buscaAtual()).usd); });"
    ].join(NL));
    var p = childProcess.spawnSync(process.execPath, [prova], { cwd: r, encoding: "utf8", timeout: 120000,
      env: Object.assign({}, process.env, { JOOM_VISAO_CMD: faux, JOOM_VISAO_TENTATIVAS: "1", JOOM_VISAO_ISOLADA: "0",
        FAUX_LOG: path.join(r, "faux.log"), JOOM_TETO_IA_USD: "0.5", JOOM_BUSCA_ID: "", FAUX_CUSTO: "0.2",
        JOOM_TETO_PARTIDA_USD: "0.2" }) });
    var gasto = Number((/GASTO ([0-9.]+)/.exec(p.stdout) || [])[1]);
    conferir("saem 2 chamadas, o gasto fica em US$ 0,40 (dentro do teto) e o motivo aparece",
      [chamadas(r).length, gasto, /não comporta a próxima chamada/.test(p.stdout + p.stderr)], [2, 0.4, true]);
    var C2 = require(path.join(RAIZ, "nucleo", "custo-ia.js"));
    var re = projeto();
    gravar(path.join(re, "dados", "custo-ia", "P-EST.jsonl"), [
      JSON.stringify({ etapa: "foto", modelo: "claude-fable-5", usd: 0.12 }),
      JSON.stringify({ etapa: "foto", modelo: "claude-fable-5", usd: 0.31 }),
      JSON.stringify({ etapa: "ficha", modelo: "claude-fable-5", usd: 0.9 }),
      JSON.stringify({ etapa: "foto", modelo: "claude-haiku-5-5", usd: 0.002 })].join(NL) + NL);
    var antes = process.env.JOOM_TETO_PARTIDA_USD; delete process.env.JOOM_TETO_PARTIDA_USD;
    try {
      conferir("a estimativa é a MAIOR chamada da mesma etapa e do mesmo modelo",
        C2.estimar("P-EST", "foto", "claude-fable-5", re).usd, 0.31);
      conferir("etapa sem histórico parte do valor do modelo, não da outra etapa",
        [C2.estimar("P-EST", "opcao", "claude-fable-5", re).usd, C2.estimar("P-EST", "opcao", "claude-sonnet-5-5", re).usd,
          C2.estimar("P-EST", "opcao", "modelo-novo", re).usd], [0.5, 0.05, 0.5]);
    } finally { if (antes !== undefined) process.env.JOOM_TETO_PARTIDA_USD = antes; }
  });

  secao(function () {
    console.log("\nrodada 2 (1). cor obrigatória e medida longe negam a opção antes da IA");
    var V2 = require(path.join(RAIZ, "nucleo", "variante.js"));
    var fPrata = { nome: "Berloque Separador Prata 925", oQueE: "berloque", obrigatorias: [
      { item: "Tipo", precisa: "berloque separador" }, { item: "Cor do metal", precisa: "prata, não dourado" }] };
    var ops = [{ nome: "Gold plated" }, { nome: "Silver" }, { nome: "Rose gold plated" }, { nome: "Platinum Plated" }, { nome: "Silver/Gold" }];
    var p1 = V2.pecasPorRegra(fPrata, ops);
    conferir("prata × dourado: o dourado e o rosé saem; prata, platina e o misto vão ao modelo",
      [p1.nao, p1.porque[1], p1.decide], [[1, 3], "cor", false]);
    conferir("a cor depois do 'não' é a proibida, não a exigida", V2.corExigida(fPrata), "prata");
    var fSemCor = { nome: "Escova Preta Churrasqueira", obrigatorias: [{ item: "Tipo", precisa: "escova elétrica" }] };
    conferir("cor só no título não nega (era 11 erros contra o Fable)",
      V2.pecasPorRegra(fSemCor, [{ nome: "Red" }, { nome: "White" }]).nao, []);
    var fDuas = { nome: "x", obrigatorias: [{ item: "Cor", precisa: "preto ou branco" }] };
    conferir("obrigatória com duas cores não exige nenhuma", V2.corExigida(fDuas), null);
    /* revisão do PR #163 (1): "White box" numa escova preta é a CAIXA branca —
       a 1ª versão negava e o fornecedor saía da conta sem modelo nenhum */
    var fPreta = { nome: "Escova Elétrica Churrasqueira", obrigatorias: [{ item: "Cor", precisa: "corpo preto" }] };
    var p3 = V2.pecasPorRegra(fPreta, [{ nome: "White box" }, { nome: "1 gold LOVE pendant" }, { nome: "White" },
      { nome: "Light blue" }]);
    conferir("revisão #163 (1): cor com outra palavra (caixa, peça) vai ao modelo; só o nome que é só cor sai",
      [p3.nao, p3.decide], [[3, 4], false]);
    var f42 = { nome: "Escova Limpa Grelha Churrasqueira 42cm Com Raspador", obrigatorias: [{ item: "Tipo", precisa: "escova" }] };
    var p2 = V2.pecasPorRegra(f42, [{ nome: "11 inch new flat handle" }, { nome: "18 inch three-head with scraper" },
      { nome: "wire 1.2mm" }, { nome: "42cm" }]);
    conferir("medida a mais de 25% sai; 18 pol. (~46 cm) fica; espessura não conta",
      [p2.nao, p2.porque[1]], [[1], "medida"]);
    conferir("a peça avulsa de antes continua",
      V2.pecasPorRegra(f42, [{ nome: "Replacement head" }]).porque, { 1: "peca" });

    /* na conferência inteira: a negada por cor nem vai ao modelo, e o registro diz por quê */
    var r = projeto();
    var Q = "MLB7000000020";
    montar(r, [{ id: Q, nome: "Berloque Separador Prata 925", venda: 100, candidatos: [
      cand(r, 0, 5, null, { variantes: [{ variantId: "g0", nome: "Gold plated", preco: 5, minQtd: 1 },
        { variantId: "s0", nome: "Silver", preco: 6, minQtd: 1 }] })] }], { MLB7000000020: fPrata });
    rodar(r, "conferir-candidatos.js", [Q]);
    var op = chamadas(r).filter(function (c) { return c.tipo === "opcao"; });
    conferir("o modelo só lê a opção que sobrou", op.map(function (c) { return c.indices.filter(function (i) { return /^op:/.test(i); }).length; }), [1]);
    var res = ler(path.join(r, "dados", "resultados", Q + ".json"));
    var vc = res.candidatos[0].variantesConferidas || {};
    conferir("o registro: a prata confirmada, o dourado negado pela regra de cor",
      [vc.sao, vc.nao, vc.regras], [["s0"], ["g0"], { g0: "cor" }]);
  });

  secao(function () {
    console.log("\nrodada 2 (1/2) + rodada 3. tudo no Haiku por padrão, e o prompt de sistema enxuto só onde foi medido");
    var r = projeto();
    var Z = "MLB7000000021";
    montar(r, [{ id: Z, nome: "Escova Elétrica Para Churrasqueira", venda: 100, candidatos: [cand(r, 0, 5)] }], {});
    rodar(r, "ficha-produto.js", [Z], { JOOM_VISAO_ISOLADA: "1" });
    rodar(r, "conferir-candidatos.js", [Z], { JOOM_VISAO_ISOLADA: "1" });
    var cs = chamadas(r);
    function de(tipo) { return cs.filter(function (c) { return c.tipo === tipo; }).map(function (c) {
      return [c.modelo, c.sistema, c.ferramentas]; })[0] || null; }
    conferir("ficha: Haiku, prompt enxuto, só a leitura de arquivo", de("ficha"), ["claude-haiku-5-5", true, "Read"]);
    conferir("foto: Haiku, prompt PADRÃO (o enxuto não foi comprovado na foto)", de("foto"), ["claude-haiku-5-5", false, "Read"]);
    conferir("opção: Haiku, prompt enxuto, nenhuma ferramenta", de("opcao"), ["claude-haiku-5-5", true, ""]);
    var r2 = projeto();
    montar(r2, [{ id: Z, nome: "Escova Elétrica Para Churrasqueira", venda: 100, candidatos: [cand(r2, 0, 5)] }],
      { MLB7000000021: ficha("Escova Elétrica Para Churrasqueira") });
    rodar(r2, "conferir-candidatos.js", [Z], { JOOM_MODELO_OPCAO: "claude-fable-5" });
    conferir("JOOM_MODELO_OPCAO volta a leitura de opção ao Fable",
      chamadas(r2).filter(function (c) { return c.tipo === "opcao"; }).map(function (c) { return c.modelo; }), ["claude-fable-5"]);
    var r3 = projeto();
    montar(r3, [{ id: Z, nome: "Escova Elétrica Para Churrasqueira", venda: 100, candidatos: [cand(r3, 0, 5)] }], {});
    rodar(r3, "ficha-produto.js", [Z], { JOOM_MODELO_FICHA: "claude-sonnet-5-5" });
    conferir("JOOM_MODELO_FICHA troca só a ficha",
      chamadas(r3).map(function (c) { return [c.tipo, c.modelo]; }), [["ficha", "claude-sonnet-5-5"]]);
    var F2 = require(path.join(RAIZ, "scripts", "ficha-produto.js"));
    var pf = F2.promptDaFicha("Kit 3 Escova Churrasqueira 42cm", "C:/alvo.webp", "Casa > Churrasco");
    conferir("a ficha recebe o que o anúncio já diz: categoria, medida e quantidade",
      [/categoria no Mercado Livre: Casa > Churrasco/.test(pf), /medida declarada no título: 42 cm/.test(pf),
        /entrega 3 unidades por venda/.test(pf)], [true, true, true]);
    conferir("anúncio sem medida nem kit não ganha fato inventado",
      F2.fatosDoAnuncio("Pato de Pelúcia", null), []);
  });
  /* ═════════════ rodada 3: folha de contato, 10 por rodada, Haiku ═════════════
     Lucas, 13–14/11/2026: "pode ser tudo haiku" e "o ponto é o custo por
     tentativa diminuir... com mais tentativas por produto com um custo mais
     barato vamos achar mais coisa". As fotos de uma chamada vão numa imagem só
     (nucleo/folha-de-contato.js) e cada rodada leva 10 fotos, até 2 rodadas. */
  var zlib = require("zlib");
  var TAB_CRC = (function () {
    var t = [];
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc(buf) {
    var c = 0xffffffff;
    for (var i = 0; i < buf.length; i++) c = TAB_CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function pedaco(tipo, dados) {
    var t = Buffer.from(tipo, "ascii"), tam = Buffer.alloc(4), cs = Buffer.alloc(4);
    tam.writeUInt32BE(dados.length);
    cs.writeUInt32BE(crc(Buffer.concat([t, dados])));
    return Buffer.concat([tam, t, dados, cs]);
  }
  /* uma foto DE VERDADE (PNG de uma cor), para o Chromium desenhar a folha */
  function png(arq, cor) {
    var w = 24, h = 16, linhas = [];
    for (var y = 0; y < h; y++) {
      var l = Buffer.alloc(1 + w * 3);
      for (var x = 0; x < w; x++) { l[1 + x * 3] = cor[0]; l[2 + x * 3] = cor[1]; l[3 + x * 3] = (cor[2] + x * 5) & 255; }
      linhas.push(l);
    }
    var ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    gravar(arq, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pedaco("IHDR", ihdr),
      pedaco("IDAT", zlib.deflateSync(Buffer.concat(linhas))), pedaco("IEND", Buffer.alloc(0))]));
    return arq;
  }
  /* os padrões novos: sem as três chaves que as seções antigas fixam */
  var PADRAO_R3 = { JOOM_FINALISTAS_POR_RODADA: "", JOOM_FINALISTAS_RODADAS: "", JOOM_FOTO_FOLHA: "" };
  /* um produto com `n` candidatos de fotos reais e diferentes, preço crescente */
  function produtoComFotos(raiz, id, n) {
    png(path.join(raiz, "fotos", "alvo-" + id + ".webp"), [200, 30, 30]);
    var cands = [];
    for (var i = 0; i < n; i++) {
      png(path.join(raiz, "fotos", "c" + i + ".webp"), [10 * i, 255 - 10 * i, 60]);
      cands.push(cand(raiz, i, 5 + i * 0.1));
    }
    var fichas = {};
    fichas[id] = ficha("Escova Elétrica Para Churrasqueira");
    montar(raiz, [{ id: id, nome: "Escova Elétrica Para Churrasqueira", venda: 100, candidatos: cands }], fichas);
  }
  function todos(n) { var x = []; for (var i = 0; i < n; i++) x.push(String(i)); return x.join(","); }

  secao(function () {
    console.log("\nrodada 3 (1). a folha de contato: nunca passa do lado que o modelo lê, um produto por linha");
    var Folha = require(path.join(RAIZ, "nucleo", "folha-de-contato.js"));
    var cel = [];
    for (var i = 0; i < 8; i++) cel.push({ rotulo: "P1-" + i, arquivo: "x", linha: "P1" });
    for (var j = 0; j < 4; j++) cel.push({ rotulo: "P2-" + j, arquivo: "x", linha: "P2" });
    var pg = Folha.paginar(cel, 256, 1568);
    var p2 = pg[0].pos.filter(function (p) { return /^P2/.test(p.c.rotulo); })[0];
    conferir("8 fotos do P1 em 6 colunas ocupam 2 linhas; o P2 começa na 3ª linha, na 1ª coluna",
      [pg.length, p2.x, p2.y], [1, 0, 2 * (256 + 28)]);
    var muitas = [];
    for (var k = 0; k < 80; k++) muitas.push({ rotulo: "#" + k, arquivo: "x" });
    var pgs = Folha.paginar(muitas, 256, 1568);
    conferir("80 fotos viram várias folhas, nenhuma acima de 1.568 px, nenhuma foto perdida",
      [pgs.length > 1, pgs.every(function (f) { return f.largura <= 1568 && f.altura <= 1568; }),
        pgs.reduce(function (s, f) { return s + f.pos.length; }, 0)], [true, true, 80]);
    conferir("hash perceptual: igual dá 0, um dígito trocado dá a diferença de bits",
      [Folha.distancia("ffff000000000000", "ffff000000000000"), Folha.distancia("ffff000000000000", "fff0000000000000")], [0, 4]);

    /* desenhar de verdade, no Chromium do projeto, num processo à parte */
    var r = projeto();
    var a1 = png(path.join(r, "fotos", "a.png"), [255, 0, 0]);
    var a2 = png(path.join(r, "fotos", "b.png"), [0, 0, 255]);
    var saida = path.join(r, "folha", "teste.jpg");
    var cod = "var F = require(" + JSON.stringify(path.join(r, "nucleo", "folha-de-contato.js")) + ");" +
      "F.montar({ saida: " + JSON.stringify(saida) + ", celulas: [{ rotulo: '#900 ANÚNCIO', arquivo: " + JSON.stringify(a1) +
      ", destaque: true }, { rotulo: '#0', arquivo: " + JSON.stringify(a2) + " }, { rotulo: '#1', arquivo: " +
      JSON.stringify(path.join(r, "fotos", "nao-existe.png")) + " }] })" +
      ".then(function (x) { console.log(JSON.stringify(x)); return F.fechar(); })" +
      ".catch(function (e) { console.log('ERRO ' + e.message); return F.fechar(); });";
    var p = childProcess.spawnSync(process.execPath, ["-e", cod], { encoding: "utf8", timeout: 90000 });
    var out = null;
    try { out = JSON.parse(String(p.stdout).trim().split(NL).pop()); } catch (e) { console.log(p.stdout, p.stderr); }
    var bytes = out && fs.existsSync(out.folhas[0].arquivo) ? fs.readFileSync(out.folhas[0].arquivo) : Buffer.alloc(2);
    conferir("a folha sai como UM JPEG, com as três fotos e a que faltou marcada sem sinal",
      out && [out.folhas.length, bytes[0], bytes[1], out.folhas[0].rotulos.length, out.sinais["#1"],
        typeof (out.sinais["#0"] || {}).dhash], [1, 255, 216, 3, null, "string"]);

    /* PESQUISA REAL DE 14/11/2026: a conferência julga produtos em paralelo;
       cada um abria o seu Chromium, o fechar() só fechava o último e o processo
       não terminava nunca. Quatro folhas ao mesmo tempo + fechar(): o processo
       tem de sair sozinho, bem antes do prazo. */
    var cod2 = "var F = require(" + JSON.stringify(path.join(r, "nucleo", "folha-de-contato.js")) + ");" +
      "Promise.all([1, 2, 3, 4].map(function (i) { return F.montar({ saida: " + JSON.stringify(path.join(r, "folha", "par")) +
      " + i + '.jpg', celulas: [{ rotulo: '#' + i, arquivo: " + JSON.stringify(a1) + " }] }); }))" +
      ".then(function (x) { console.log('desenhadas ' + x.length); return F.fechar(); })" +
      ".catch(function (e) { console.log('ERRO ' + e.message); return F.fechar(); });";
    var t0 = Date.now();
    var p2 = childProcess.spawnSync(process.execPath, ["-e", cod2], { encoding: "utf8", timeout: 60000 });
    conferir("4 folhas em paralelo e fechar(): o processo termina sozinho (um Chromium só)",
      [p2.status, String(p2.stdout).trim(), Date.now() - t0 < 60000], [0, "desenhadas 4", true]);
  });

  secao(function () {
    console.log("\nrodada 3 (2). 10 fotos por rodada numa folha só, até 2 rodadas, tudo no Haiku");
    var r = projeto();
    var D = "MLB7000000030";
    produtoComFotos(r, D, 12);
    var c = rodar(r, "conferir-candidatos.js", [D], Object.assign({ FAUX_REPROVA: todos(12) }, PADRAO_R3));
    var fotos = chamadas(r).filter(function (x) { return x.tipo === "foto"; });
    conferir("12 candidatos, todos reprovados: 2 chamadas, a 1ª com 10 e o anúncio, a 2ª com os 2 restantes",
      fotos.map(function (x) { return semAlvo(x.indices).length + (x.indices.indexOf("900") >= 0 ? "+anuncio" : ""); }),
      ["10+anuncio", "2"]);
    conferir("as duas foram por folha de contato (um JPEG que existe), no Haiku",
      fotos.map(function (x) { return [x.folha, x.folhaOk, x.modelo]; }),
      [[true, true, "claude-haiku-5-5"], [true, true, "claude-haiku-5-5"]]);
    var res = ler(path.join(r, "dados", "resultados", D + ".json"));
    var fora = res.conferenciaFicha && res.conferenciaFicha.foraDaIA;
    conferir("o resultado conta 2 rodadas e 12 fotos, e nenhuma ficou sem veredito",
      fora && [fora.rodadas, fora.enviados, res.conferenciaFicha.reprovados, res.conferenciaFicha.semResposta], [2, 12, 12, 0]);
    conferir("a pasta de trabalho (com as folhas) não fica para trás",
      fs.existsSync(path.join(r, ".conferir-tmp", D)), false);
    if (c.status !== 0) console.log(c.saida);

    var r2 = projeto();
    produtoComFotos(r2, D, 12);
    var naoTres = todos(12).split(",").filter(function (x) { return x !== "3"; }).join(",");
    rodar(r2, "conferir-candidatos.js", [D], Object.assign({ FAUX_REPROVA: naoTres }, PADRAO_R3));
    var fotos2 = chamadas(r2).filter(function (x) { return x.tipo === "foto"; });
    var res2 = ler(path.join(r2, "dados", "resultados", D + ".json"));
    conferir("um aprovado que serve na 1ª rodada: a 2ª não vai, e os 2 que sobraram contam como 'não precisaram'",
      [fotos2.length, res2.conferenciaFicha.foraDaIA.naoEnviados, res2.candidatos[3].visaoMatch], [1, 2, true]);
    conferir("a opção de compra do aprovado também foi ao Haiku",
      chamadas(r2).filter(function (x) { return x.tipo === "opcao"; }).map(function (x) { return x.modelo; }), ["claude-haiku-5-5"]);
  });

  secao(function () {
    console.log("\nrodada 3 (3). sem como desenhar a folha, as fotos voltam aos arquivos separados (e isso é dito)");
    var r = projeto();
    var D = "MLB7000000031";
    produtoComFotos(r, D, 2);
    /* JOOM_CHROME aponta para um arquivo que existe mas não é navegador nem
       executável (uma foto; o CLI falso não serve: no Linux ele é executável e
       rodaria como se fosse o navegador) */
    var c = rodar(r, "conferir-candidatos.js", [D], Object.assign({ JOOM_CHROME: path.join(r, "fotos", "alvo-" + D + ".webp"), FAUX_REPROVA: "1" }, PADRAO_R3));
    var fotos = chamadas(r).filter(function (x) { return x.tipo === "foto"; });
    conferir("a chamada saiu por arquivos, com os mesmos candidatos",
      fotos.map(function (x) { return [x.folha, semAlvo(x.indices).sort()]; }), [[false, ["0", "1"]]]);
    conferir("o aviso diz que a folha não foi desenhada", /folha de contato não foi desenhada/.test(c.saida), true);
    var res = ler(path.join(r, "dados", "resultados", D + ".json"));
    conferir("e os vereditos foram gravados do mesmo jeito",
      res.candidatos.map(function (x) { return x.visaoMatch; }), [true, false]);

    var r2 = projeto();
    produtoComFotos(r2, D, 2);
    rodar(r2, "conferir-candidatos.js", [D], Object.assign({ JOOM_FOTO_FOLHA: "0", JOOM_FINALISTAS_POR_RODADA: "" }));
    conferir("JOOM_FOTO_FOLHA=0 volta aos arquivos separados de propósito",
      chamadas(r2).filter(function (x) { return x.tipo === "foto"; }).map(function (x) { return x.folha; }), [false]);
  });

  secao(function () {
    console.log("\nrodada 3 (5). as fichas da busca numa chamada só; quem não voltar dela ganha a ficha sozinho");
    var r = projeto();
    var ps = ["MLB7000000040", "MLB7000000041", "MLB7000000042"].map(function (id, i) {
      png(path.join(r, "fotos", "alvo-" + id + ".webp"), [40 * i, 90, 200]);
      return { id: id, nome: "Produto " + i + " Escova Churrasqueira", venda: 100, candidatos: [cand(r, i, 5)] };
    });
    montar(r, ps, {});
    var c = rodar(r, "ficha-produto.js", []);
    var cs = chamadas(r);
    conferir("3 produtos: UMA chamada, com os 3 na tabela, no Haiku",
      cs.map(function (x) { return [x.tipo, x.indices, x.modelo]; }), [["ficha-lote", ["P1", "P2", "P3"], "claude-haiku-5-5"]]);
    var fs1 = ler(path.join(r, "dados", "fila", "fichas.json"));
    conferir("as 3 fichas gravadas, marcadas como feitas em lote",
      ps.map(function (p) { return !!(fs1[p.id] && fs1[p.id].emLote && fs1[p.id].obrigatorias.length); }), [true, true, true]);
    if (c.status !== 0) console.log(c.saida);

    var r2 = projeto();
    montar(r2, ps.map(function (p) { return Object.assign({}, p, { candidatos: [cand(r2, 0, 5)] }); }), {});
    rodar(r2, "ficha-produto.js", [], { FAUX_FICHA_LOTE_FALTA: "P2" });
    var cs2 = chamadas(r2);
    conferir("a resposta veio sem o P2: ele ganha a ficha numa chamada só dele",
      cs2.map(function (x) { return [x.tipo, x.produto]; }), [["ficha-lote", null], ["ficha", "MLB7000000041"]]);
    conferir("e os 3 ficam com ficha", Object.keys(ler(path.join(r2, "dados", "fila", "fichas.json"))).sort(),
      ["MLB7000000040", "MLB7000000041", "MLB7000000042"]);

    /* revisão do PR #164: as fotos dos anúncios são baixadas com o mesmo limite
       da ficha por produto (JOOM_FICHA_CONC, 4), não todas de uma vez. Um
       servidor local à parte conta quantos downloads chegam ao mesmo tempo
       (cada um demora 300 ms). */
    var r4 = projeto();
    var oito = [];
    for (var q = 0; q < 8; q++) oito.push({ id: "MLB70000001" + (10 + q), nome: "Produto " + q + " Escova", venda: 100, candidatos: [cand(r4, q, 5)] });
    montar(r4, oito, {});
    var pngSrv = png(path.join(r4, "fotos", "srv.png"), [10, 200, 10]);
    var srvJs = path.join(r4, "srv.js"), portaArq = path.join(r4, "porta.txt");
    gravar(srvJs, ["var http = require('http'), fs = require('fs'); var em = 0, pico = 0, total = 0;",
      "var img = fs.readFileSync(process.argv[3]);",
      "var s = http.createServer(function (q, r) { em++; total++; if (em > pico) pico = em;",
      "  fs.writeFileSync(process.argv[2] + '.pico', JSON.stringify({ pico: pico, total: total }));",
      "  setTimeout(function () { em--; r.writeHead(200, { 'content-type': 'image/png' }); r.end(img); }, 300); });",
      "s.listen(0, '127.0.0.1', function () { fs.writeFileSync(process.argv[2], String(s.address().port)); });"].join(NL));
    var srv = childProcess.spawn(process.execPath, [srvJs, portaArq, pngSrv], { stdio: "ignore" });
    try {
      var espera = new Int32Array(new SharedArrayBuffer(4));
      for (var w = 0; w < 100 && !fs.existsSync(portaArq); w++) Atomics.wait(espera, 0, 0, 100);
      var porta = fs.readFileSync(portaArq, "utf8").trim();
      gravar(path.join(r4, "dados", "fila", "jobs.json"), oito.map(function (p) {
        return { id: p.id, nome: p.nome, fotos: ["http://127.0.0.1:" + porta + "/" + p.id + ".png"] };
      }));
      rodar(r4, "ficha-produto.js", [], { JOOM_FICHA_CONC: "" });
      var pico = ler(portaArq + ".pico");
      conferir("8 produtos em lote: as 8 fotos baixadas, nunca mais de 4 ao mesmo tempo",
        [pico.total, pico.pico <= 4], [8, true]);
      conferir("e as 8 fichas saem numa chamada só", chamadas(r4).map(function (x) { return [x.tipo, x.indices.length]; }),
        [["ficha-lote", 8]]);
    } finally { try { srv.kill(); } catch (e) { /* já saiu */ } }

    var r3 = projeto();
    montar(r3, ps.map(function (p) { return Object.assign({}, p, { candidatos: [cand(r3, 0, 5)] }); }), {});
    rodar(r3, "ficha-produto.js", [], { JOOM_FICHA_LOTE: "0" });
    conferir("JOOM_FICHA_LOTE=0 volta a uma chamada por produto",
      chamadas(r3).map(function (x) { return x.tipo; }), ["ficha", "ficha", "ficha"]);
  });

  secao(function () {
    console.log("\nrodada 3 (4). o Fable copiado do padrão antigo não prende ninguém no Fable; o escolhido vale");
    var r = projeto();
    var regras = path.join(r, "nucleo", "regras.js");
    var arqRegras = require(regras).ARQ;          /* o caminho mora no nucleo/config.js */
    function modelo(conteudo, env) {
      gravar(arqRegras, conteudo);
      var p = childProcess.spawnSync(process.execPath, ["-e", "console.log(require(" + JSON.stringify(regras) + ").modeloVisao())"],
        { encoding: "utf8", env: Object.assign({}, process.env, { JOOM_MODELO_VISAO: "" }, env || {}) });
      return String(p.stdout).trim();
    }
    conferir("regras.json com o Fable do padrão antigo, sem escolha: Haiku",
      modelo({ modeloVisao: "claude-fable-5" }), "claude-haiku-5-5");
    conferir("Fable escolhido na tela: Fable", modelo({ modeloVisao: "claude-fable-5", modeloVisaoEscolhido: true }), "claude-fable-5");
    conferir("o econômico de antes (Haiku 4.5) vira o econômico de agora",
      modelo({ modeloVisao: "claude-haiku-4-5-20251001" }), "claude-haiku-5-5");
    conferir("outro modelo escolhido (o Sonnet) continua valendo",
      modelo({ modeloVisao: "claude-sonnet-5" }), "claude-sonnet-5");
    /* revisão do PR #164: o valor que a aba Regras recebe tem de existir no
       seletor — senão "Comparação de fotos" aparece vazia */
    var html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
    var sel = /<select[^>]*id="regra-modelo"[^>]*>([\s\S]*?)<\/select>/.exec(html);
    var opcoes = sel ? (sel[1].match(/value="([^"]+)"/g) || []).map(function (v) { return v.slice(7, -1); }) : [];
    var gravados = [{ modeloVisao: "claude-fable-5" }, { modeloVisao: "claude-fable-5", modeloVisaoEscolhido: true },
      { modeloVisao: "claude-haiku-4-5-20251001" }, { modeloVisao: "claude-sonnet-5" }, {}];
    conferir("todo modelo que a tela pode mostrar tem opção no seletor",
      gravados.map(function (g) { var m = modelo(g); return opcoes.indexOf(m) >= 0 ? "ok" : "sem opção: " + m; }),
      ["ok", "ok", "ok", "ok", "ok"]);
    conferir("sem regras.json: o padrão, Haiku", modelo({}), "claude-haiku-5-5");
    conferir("JOOM_MODELO_VISAO ganha de tudo (a chave para voltar ao Fable)",
      modelo({}, { JOOM_MODELO_VISAO: "claude-fable-5" }), "claude-fable-5");
  });
} finally {
  apagar(BASE);
}

console.log("");
if (erros) {
  console.error(erros + " de " + casos + " conferências falharam — a conferência voltou a gastar IA onde não precisa, " +
    "ou deixou de medir o que gasta.");
  process.exit(1);
}
console.log("a IA só onde precisa, e medida · " + casos + " conferências");
