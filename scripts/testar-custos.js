/* ============================================================
   testar-custos.js — TRAVA: a memória de custos e os pesos são de quem opera

       node scripts/testar-custos.js

   POR QUE ESTA TRAVA EXISTE
   `config/custos.json` e `config/pesos.json` eram versionados E gravados pelo
   painel — a classe que o `config/regras.json` teve até 24/08/2026, consertada
   lá e não nos irmãos. Medido em 01/10/2026 num clone descartável, com o
   ajuste feito pelo painel de verdade (POST /api/custos e /api/pesos):

     - release: quem descompactou a versão nova por cima viu o imposto voltar
       de 4% para 7% e o peso de 2 kg do produto sumir. Nenhum aviso — a margem
       seguinte simplesmente saía com o imposto de fábrica;
     - clone: o `git pull` do commit que mexeu no custos.json (PR #114) foi
       RECUSADO, "Your local changes ... would be overwritten by merge";
     - e o ajuste aparecia no `git status` de quem desenvolve, pronto para
       virar o padrão de todos num commit distraído.

   Desde então os dois arquivos são de quem opera (fora do git), o pacote leva
   `config/custos.padrao.json` e `config/pesos.padrao.json`, e quem lê é um só:
   o `nucleo/custos.js`.

   Que nenhum arquivo monta o caminho à mão — eram cinco arquivos, em onze
   lugares, cada um caindo num padrão diferente quando o arquivo faltava — é
   conferido pela testar-config.js, para todo arquivo de config/ de uma vez:
   desde 01/10/2026 quem monta caminho de config/ é só o nucleo/config.js.

   O QUE ELA CONFERE
   1. O leitor, numa pasta descartável: padrão por baixo e o arquivo de quem
      opera por cima, chave a chave; gravar nunca toca o padrão; o arquivo de
      quem opera nasce do padrão e nunca é sobrescrito.
   2. A migração de quem já usava, nos dois caminhos e nos dois estados
      (arquivo alterado e intocado) — inclusive o `git stash pop`, que leva o
      ajuste para dentro do custos.padrao.json.
   3. A ponta da corrente: o `server.js` de verdade, numa pasta descartável,
      recebe o "Salvar" da Memória de custos e o peso do card e grava no
      arquivo de quem opera — o padrão sai byte a byte igual.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var http = require("http");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var Custos = require(path.join(RAIZ, "nucleo", "custos.js"));

var erros = 0;
var casos = 0;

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

function lerObjeto(arq) {
  return JSON.parse(fs.readFileSync(arq, "utf8").replace(/^\uFEFF/, ""));
}

function pastaDescartavel(prefixo) {
  var p = fs.mkdtempSync(path.join(os.tmpdir(), prefixo));
  fs.mkdirSync(path.join(p, "config"));
  return p;
}

function apagar(p) {
  try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
}

console.log("trava da memória de custos e dos pesos — de quem opera, lidos num lugar só\n");

/* ═════════════ 1. o leitor, numa pasta descartável ═════════════ */

console.log("1. o leitor: padrão por baixo, o de quem opera por cima");

var tmp = pastaDescartavel("joom-custos-leitor-");
try {
  var C = Custos.naRaiz(tmp);

  conferir("o arquivo de quem opera e o padrão moram em config/, lado a lado",
    [path.dirname(C.ARQ_CUSTOS) === path.join(tmp, "config"),
     path.basename(C.ARQ_CUSTOS_PADRAO).replace(".padrao", "") === path.basename(C.ARQ_CUSTOS),
     path.basename(C.ARQ_PESOS_PADRAO).replace(".padrao", "") === path.basename(C.ARQ_PESOS)],
    [true, true, true]);

  /* números próprios: comparar com os do repositório faria o teste
     concordar consigo mesmo */
  var PADRAO_TESTE = { _nota: "padrão de teste", impostoPct: 7, comissaoMlPct: 16.5, freteGratisAPartirDeRs: 79 };
  fs.writeFileSync(C.ARQ_CUSTOS_PADRAO, JSON.stringify(PADRAO_TESTE, null, 2));
  fs.writeFileSync(C.ARQ_PESOS_PADRAO, JSON.stringify({ _nota: "pesos de teste", pesos: {}, _fontes: {} }, null, 2));
  var padraoCustosAntes = fs.readFileSync(C.ARQ_CUSTOS_PADRAO);
  var padraoPesosAntes = fs.readFileSync(C.ARQ_PESOS_PADRAO);

  conferir("instalação nova, antes de o painel subir: vale o padrão",
    C.lerCustos(), PADRAO_TESTE);
  conferir("e nenhum peso por produto", C.lerPesos(), {});

  var ditas = [];
  conferir("garantir() cria os dois arquivos de quem opera",
    [C.garantir(function (l) { ditas.push(l); }), fs.existsSync(C.ARQ_CUSTOS), fs.existsSync(C.ARQ_PESOS)],
    [true, true, true]);
  conferir("com o conteúdo do padrão", lerObjeto(C.ARQ_CUSTOS), PADRAO_TESTE);
  conferir("e diz onde ajustar e que a atualização não passa por cima",
    [ditas.length,
     /Memória de custos/.test(ditas[0] || "") && /nenhuma atualização passa por cima/.test(ditas[0] || ""),
     /seletor de peso/.test(ditas[1] || "")],
    [2, true, true]);

  /* o "Salvar" da Memória de custos */
  C.gravarCustos(Object.assign(C.lerCustos(), { impostoPct: 4 }));
  conferir("gravar vai para o arquivo de quem opera", C.lerCustos().impostoPct, 4);
  conferir("e o padrão sai byte a byte igual",
    fs.readFileSync(C.ARQ_CUSTOS_PADRAO).equals(padraoCustosAntes), true);

  /* o seletor de peso do card */
  var arqPesos = C.arquivoPesos();
  arqPesos.pesos.MLB1000000001 = 2;
  arqPesos._fontes.MLB1000000001 = "manual (painel)";
  C.gravarPesos(arqPesos);
  conferir("o peso gravado volta na leitura", C.lerPesos(), { MLB1000000001: 2 });
  conferir("com a fonte que protege o ajuste manual do pesos-joompro.js",
    C.arquivoPesos()._fontes.MLB1000000001, "manual (painel)");
  conferir("e o padrão de pesos sai byte a byte igual",
    fs.readFileSync(C.ARQ_PESOS_PADRAO).equals(padraoPesosAntes), true);

  /* O Bloco de Notas do Windows salva UTF-8 com BOM. Quem ajusta o arquivo à
     mão cai nisso, e um JSON.parse sem tirar o BOM falha — o leitor trataria
     o arquivo como inexistente e a margem sairia com o imposto do padrão. */
  var comBom = fs.readFileSync(C.ARQ_CUSTOS, "utf8");
  fs.writeFileSync(C.ARQ_CUSTOS, String.fromCharCode(0xFEFF) + comBom, "utf8");
  conferir("arquivo salvo com BOM (Bloco de Notas) continua valendo", C.lerCustos().impostoPct, 4);
  fs.writeFileSync(C.ARQ_CUSTOS, comBom, "utf8");

  var ditas2 = [];
  conferir("garantir() de novo não sobrescreve nada",
    [C.garantir(function (l) { ditas2.push(l); }), ditas2.length, C.lerCustos().impostoPct, C.lerPesos().MLB1000000001],
    [false, 0, 4, 2]);

  /* A release seguinte, descompactada por cima: troca o padrão. */
  fs.writeFileSync(C.ARQ_CUSTOS_PADRAO, JSON.stringify(
    { _nota: "padrão novo", impostoPct: 6, comissaoMlPct: 12, freteGratisAPartirDeRs: 79, campoNovo: 1 }));
  fs.writeFileSync(C.ARQ_PESOS_PADRAO, JSON.stringify({ _nota: "novo", pesos: {}, _fontes: {} }));
  conferir("release nova por cima: o imposto ajustado fica",
    C.lerCustos().impostoPct, 4);
  conferir("o peso informado fica", C.lerPesos(), { MLB1000000001: 2 });
  conferir("e o campo que só a versão nova conhece chega do padrão",
    C.lerCustos().campoNovo, 1);
} finally {
  apagar(tmp);
}

/* ═════════════ 2. a migração de quem já usava ═════════════ */

console.log("\n2. quem já tinha o custos.json versionado e atualiza");

/* O conteúdo que estava versionado ANTES desta mudança é exatamente o do
   padrão de hoje: a migração foi um `git mv` sem tocar no conteúdo, para o
   git entender como renomeação (é o que dá o comportamento do stash pop). */
var PADRAO_REAL = lerObjeto(Custos.ARQ_CUSTOS_PADRAO);
var PESOS_REAL = lerObjeto(Custos.ARQ_PESOS_PADRAO);
conferir("o padrão do pacote declara o imposto e o limite do frete grátis",
  [typeof PADRAO_REAL.impostoPct, typeof PADRAO_REAL.freteGratisAPartirDeRs], ["number", "number"]);
conferir("o padrão de pesos não leva produto de ninguém (LICENSE, condição 2)",
  Object.keys(PESOS_REAL.pesos || {}).length, 0);

function instalar(local) {
  var p = pastaDescartavel("joom-custos-migra-");
  var I = Custos.naRaiz(p);
  if (local) {
    if (local.custos) fs.writeFileSync(I.ARQ_CUSTOS, JSON.stringify(local.custos, null, 2));
    if (local.pesos) fs.writeFileSync(I.ARQ_PESOS, JSON.stringify(local.pesos, null, 2));
  }
  /* a versão nova chega: padrão do pacote em disco */
  fs.copyFileSync(Custos.ARQ_CUSTOS_PADRAO, I.ARQ_CUSTOS_PADRAO);
  fs.copyFileSync(Custos.ARQ_PESOS_PADRAO, I.ARQ_PESOS_PADRAO);
  return I;
}

/* release, alterado — o arquivo de antes do PR #114, sem o limite do frete */
var ajustado = Object.assign({}, PADRAO_REAL, { impostoPct: 4 });
delete ajustado.freteGratisAPartirDeRs;
var relAlt = instalar({ custos: ajustado,
  pesos: { _nota: "x", pesos: { MLB1000000001: 2 }, _fontes: { MLB1000000001: "manual (painel)" } } });
try {
  var avisosRelAlt = [];
  relAlt.garantir(function (l) { avisosRelAlt.push(l); });
  conferir("release, arquivo ALTERADO: o pacote novo não o leva, e o imposto ajustado fica",
    relAlt.lerCustos().impostoPct, 4);
  conferir("o peso informado fica", relAlt.lerPesos().MLB1000000001, 2);
  conferir("o limite do frete grátis, que o arquivo antigo não tinha, chega do padrão",
    relAlt.lerCustos().freteGratisAPartirDeRs, PADRAO_REAL.freteGratisAPartirDeRs);
  conferir("e nada é recriado por cima dele", avisosRelAlt, []);
} finally { apagar(relAlt.RAIZ); }

/* release, intocado */
var relInt = instalar({ custos: PADRAO_REAL, pesos: PESOS_REAL });
try {
  conferir("release, arquivo INTOCADO: segue valendo o mesmo que o padrão",
    [relInt.lerCustos(), relInt.lerPesos()], [PADRAO_REAL, {}]);
} finally { apagar(relInt.RAIZ); }

/* clone, intocado: o pull apaga o arquivo (o git remove o que saiu do índice) */
var cloneInt = instalar(null);
try {
  cloneInt.garantir();
  conferir("clone, arquivo INTOCADO: o pull o apaga, e o painel o recria do padrão",
    [fs.existsSync(cloneInt.ARQ_CUSTOS), cloneInt.lerCustos()], [true, PADRAO_REAL]);
} finally { apagar(cloneInt.RAIZ); }

/* clone, alterado: o pull é recusado; o caminho que o git sugere (stash, pull,
   stash pop) aplica o ajuste no custos.padrao.json, porque o git entende a
   mudança como renomeação. Medido num clone descartável em 01/10/2026. */
var cloneAlt = instalar(null);
try {
  fs.writeFileSync(cloneAlt.ARQ_CUSTOS_PADRAO,
    JSON.stringify(Object.assign({}, PADRAO_REAL, { impostoPct: 4 }), null, 2));
  cloneAlt.garantir();
  conferir("clone, arquivo ALTERADO (stash pop): o ajuste volta para o arquivo de quem opera",
    lerObjeto(cloneAlt.ARQ_CUSTOS).impostoPct, 4);
  /* `git checkout -- config/custos.padrao.json` depois disso */
  fs.copyFileSync(Custos.ARQ_CUSTOS_PADRAO, cloneAlt.ARQ_CUSTOS_PADRAO);
  conferir("e devolver o padrão ao do pacote já não leva o ajuste embora",
    cloneAlt.lerCustos().impostoPct, 4);
} finally { apagar(cloneAlt.RAIZ); }

/* ═════════════ 3. a ponta da corrente: o servidor de verdade ═════════════ */

console.log("\n3. o server.js de verdade grava no arquivo de quem opera");

function pedir(porta, metodo, rota, corpo) {
  return new Promise(function (resolve) {
    var dados = corpo ? JSON.stringify(corpo) : null;
    var req = http.request({ host: "127.0.0.1", port: porta, path: rota, method: metodo, timeout: 8000,
      headers: dados ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(dados) } : {} },
      function (res) {
        var b = "";
        res.on("data", function (c) { b += c; });
        res.on("end", function () {
          var j = null;
          try { j = JSON.parse(b); } catch (e) { /* conferido por quem chamou */ }
          resolve({ status: res.statusCode, json: j });
        });
      });
    req.on("timeout", function () { req.destroy(); resolve({ status: 0, json: null }); });
    req.on("error", function () { resolve({ status: 0, json: null }); });
    if (dados) req.write(dados);
    req.end();
  });
}

/* O servidor sobe com o nucleo/, o scripts/ (o nucleo/pedido.js lê a lista
   das etapas de lá) e o config/. Numa pasta descartável, o "Salvar" não toca
   no config/ desta máquina. */
function subirServidor(raiz) {
  return new Promise(function (resolve, reject) {
    var filho = childProcess.spawn(process.execPath, [path.join(raiz, "server.js")], {
      cwd: raiz,
      env: Object.assign({}, process.env, { PORTA: "0", JOOM_HOST: "127.0.0.1" }),
      stdio: ["ignore", "pipe", "pipe"]
    });
    var saida = "";
    var relogio = setTimeout(function () {
      try { filho.kill(); } catch (e) {}
      reject(new Error("o servidor não disse a porta em 20 s:\n" + saida));
    }, 20000);
    filho.stdout.on("data", function (d) {
      saida += d.toString();
      var m = /IAnalytic em http:\/\/[^:\s]+:(\d+)/.exec(saida);
      if (m && !filho._porta) {
        filho._porta = Number(m[1]);
        clearTimeout(relogio);
        resolve({ porta: filho._porta, saida: function () { return saida; },
          encerrar: function () { try { filho.kill(); } catch (e) {} } });
      }
    });
    filho.stderr.on("data", function (d) { saida += d.toString(); });
    filho.on("exit", function (c) {
      if (!filho._porta) { clearTimeout(relogio); reject(new Error("o servidor saiu (" + c + "):\n" + saida)); }
    });
  });
}

async function pontaDaCorrente() {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "joom-custos-servidor-"));
  var srv = null;
  try {
    fs.copyFileSync(path.join(RAIZ, "server.js"), path.join(raiz, "server.js"));
    fs.cpSync(path.join(RAIZ, "nucleo"), path.join(raiz, "nucleo"), { recursive: true });
    fs.cpSync(path.join(RAIZ, "scripts"), path.join(raiz, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(raiz, "config"));
    /* só o que o pacote leva: nenhum arquivo de quem opera */
    fs.readdirSync(path.join(RAIZ, "config")).forEach(function (n) {
      if (/\.padrao\.json$/.test(n)) {
        fs.copyFileSync(path.join(RAIZ, "config", n), path.join(raiz, "config", n));
      }
    });
    var S = Custos.naRaiz(raiz);
    var padraoAntes = fs.readFileSync(S.ARQ_CUSTOS_PADRAO);
    var pesosPadraoAntes = fs.readFileSync(S.ARQ_PESOS_PADRAO);

    srv = await subirServidor(raiz);
    /* ESPERA PELA CONDIÇÃO, NÃO PELO RELÓGIO. A primeira versão esperava 300 ms
       depois da linha da porta, e reprovou uma vez dentro do gancho de commit,
       com seis suítes rodando nesta máquina: o processo do servidor ficou
       parado mais que isso entre imprimir a porta e criar o arquivo, e a saída
       dele chega por pipe, que no Windows é assíncrono. Dez segundos é teto,
       não espera: sai assim que as duas coisas aparecem. */
    var criou = function () {
      return fs.existsSync(S.ARQ_CUSTOS) && /\[custos\] criei config\/custos\.json/.test(srv.saida());
    };
    for (var espera = 0; espera < 100 && !criou(); espera++) {
      await new Promise(function (r) { setTimeout(r, 100); });
    }
    var okCriou = conferir("ao subir, o painel cria o arquivo de quem opera e diz que criou",
      [fs.existsSync(S.ARQ_CUSTOS), /\[custos\] criei config\/custos\.json/.test(srv.saida())],
      [true, true]);
    if (!okCriou) {
      console.log("        o servidor disse:\n        " +
        srv.saida().split("\n").slice(0, 12).join("\n        "));
    }

    var r1 = await pedir(srv.porta, "POST", "/api/custos", { impostoPct: 4 });
    conferir("o \"Salvar\" da Memória de custos responde 200 com o imposto novo",
      [r1.status, r1.json && r1.json.impostoPct], [200, 4]);
    var r2 = await pedir(srv.porta, "POST", "/api/pesos", { id: "MLB1234567890", pesoKg: 2 });
    conferir("o seletor de peso do card responde 200", r2.status, 200);
    var r3 = await pedir(srv.porta, "GET", "/api/custos");
    conferir("e o painel lê de volta o que gravou", r3.json && r3.json.impostoPct, 4);

    conferir("o imposto foi para config/custos.json", lerObjeto(S.ARQ_CUSTOS).impostoPct, 4);
    conferir("o peso foi para config/pesos.json, marcado como manual",
      [lerObjeto(S.ARQ_PESOS).pesos.MLB1234567890, lerObjeto(S.ARQ_PESOS)._fontes.MLB1234567890],
      [2, "manual (painel)"]);
    conferir("e os dois padrões saem byte a byte iguais — a release seguinte pode trocá-los",
      [fs.readFileSync(S.ARQ_CUSTOS_PADRAO).equals(padraoAntes),
       fs.readFileSync(S.ARQ_PESOS_PADRAO).equals(pesosPadraoAntes)],
      [true, true]);
  } finally {
    if (srv) srv.encerrar();
    /* o Windows segura a pasta por um instante depois do kill */
    await new Promise(function (r) { setTimeout(r, 300); });
    apagar(raiz);
  }
}

pontaDaCorrente().catch(function (e) {
  erros++;
  console.log("  FALHA a ponta da corrente não rodou: " + e.message.split("\n").slice(0, 8).join("\n        "));
}).then(function () {
  console.log("");
  if (erros) {
    console.error(erros + " de " + casos + " conferências falharam — o ajuste de quem opera " +
      "pode se perder na próxima atualização, ou a conta pode ler outro arquivo.");
    process.exit(1);
  }
  console.log("memória de custos e pesos são de quem opera · " + casos + " conferências");
});
