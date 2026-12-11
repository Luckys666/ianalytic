/* LUC-206: configuração ilegível não vira padrão, sucesso ou gravação por cima.
   Exercita os leitores e o servidor real numa instalação descartável. */
"use strict";
var assert = require("assert");
var fs = require("fs");
var path = require("path");
var http = require("http");
var cp = require("child_process");
var Config = require("../nucleo/config.js");
var Servidor = require("./servidor-de-teste.js");
var RAIZ = path.join(__dirname, "..");
var pastaTestes = path.resolve(process.env.JOOM_TESTES_DIR || path.join(RAIZ, "dados", "testes"));
var trabalho = path.join(pastaTestes, "config-falha", new Date().toISOString().slice(0, 10));
fs.mkdirSync(trabalho, { recursive: true });
var raiz = fs.mkdtempSync(path.join(trabalho, "caso-"));
var falhas = 0, casos = 0, servidor;

function conferir(nome, fn) {
  casos++;
  try { fn(); console.log("ok " + nome); }
  catch (e) { falhas++; console.error("FALHA " + nome + ": " + e.message); }
}
function pedir(metodo, rota, corpo) {
  return new Promise(function (resolve, reject) {
    var dados = corpo ? JSON.stringify(corpo) : "";
    // Esta trava mede integridade, não latência. No Windows/Node 24 a leitura
    // após regravar o JSON pode exceder 5 s; mantém limite finito e as asserções.
    var req = http.request({ host: "127.0.0.1", port: servidor.porta, path: rota,
      method: metodo, timeout: 30000, headers: { "Content-Type": "application/json" } }, function (res) {
      var texto = "";
      res.on("data", function (p) { texto += p; });
      res.on("end", function () {
        var json;
        try { json = JSON.parse(texto); } catch (e) { json = null; }
        resolve({ status: res.statusCode, json: json, pid: res.headers["x-ianalytic-pid"] });
      });
    });
    req.on("error", reject);
    req.on("timeout", function () { req.destroy(new Error("servidor não respondeu")); });
    req.end(dados);
  });
}

async function testar() {
  fs.cpSync(path.join(RAIZ, "nucleo"), path.join(raiz, "nucleo"), { recursive: true });
  if (process.argv.includes("--mutacao-aviso")) {
    var arquivoAviso = path.join(raiz, "nucleo", "tarefas.js");
    var fonteAviso = fs.readFileSync(arquivoAviso, "utf8");
    var avisoComoFalha = fonteAviso.replace('mensagem: resultado + " Há um aviso no registro: não foi possível ler "', 'mensagem: "Depois, tente novamente. Não foi possível ler "');
    assert.notStrictEqual(avisoComoFalha, fonteAviso);
    fs.writeFileSync(arquivoAviso, avisoComoFalha);
  }
  if (process.argv.indexOf("--mutacao") >= 0) {
    var alvoMutacao = path.join(raiz, "nucleo", "config.js");
    var antesMutacao = fs.readFileSync(alvoMutacao, "utf8");
    var depoisMutacao = antesMutacao.replace("    throw erro;", "    return null; // mutação: falha vira ausência");
    assert.notStrictEqual(depoisMutacao, antesMutacao, "a mutação precisa atingir o leitor real");
    fs.writeFileSync(alvoMutacao, depoisMutacao);
    console.log("MUTAÇÃO apenas na cópia descartável: falha de config vira ausência");
  }
  fs.mkdirSync(path.join(raiz, "scripts"));
  fs.copyFileSync(path.join(RAIZ, "scripts", "etapas-lista.js"), path.join(raiz, "scripts", "etapas-lista.js"));
  fs.copyFileSync(path.join(RAIZ, "scripts", "busca-lote.js"), path.join(raiz, "scripts", "busca-lote.js"));
  fs.copyFileSync(path.join(RAIZ, "scripts", "salvar-pesquisa.js"), path.join(raiz, "scripts", "salvar-pesquisa.js"));
  fs.copyFileSync(path.join(RAIZ, "server.js"), path.join(raiz, "server.js"));
  if (process.argv.includes("--mutacao-regras")) {
    var arquivoMutacaoRegras = path.join(raiz, "server.js");
    var fonteRegras = fs.readFileSync(arquivoMutacaoRegras, "utf8");
    var semValidacaoRegras = fonteRegras.replace(/^      if \(gravado\[k\] !== undefined.*throw require\("\.\/nucleo\/config.js"\).*\r?\n/gm, "");
    assert.notStrictEqual(semValidacaoRegras, fonteRegras, "mutação deve recolocar o fallback silencioso de regras");
    fs.writeFileSync(arquivoMutacaoRegras, semValidacaoRegras);
  }
  if (process.argv.includes("--mutacao-tarefa")) {
    var arquivoMutacaoTarefa = path.join(raiz, "server.js");
    var fonteTarefa = fs.readFileSync(arquivoMutacaoTarefa, "utf8");
    assert(fonteTarefa.includes("Tarefas.estadoParaPainel(Tarefas.estadoAtual())"));
    fs.writeFileSync(arquivoMutacaoTarefa, fonteTarefa.replace("Tarefas.estadoParaPainel(Tarefas.estadoAtual())", "Tarefas.estadoAtual()"));
  }
  if (process.argv.indexOf("--mutacao-consumidores") >= 0) {
    var mutarConsumidor = function (nome, antes, depois) {
      var arquivo = path.join(raiz, nome), fonte = fs.readFileSync(arquivo, "utf8");
      assert(fonte.includes(antes), "ponto da mutação ausente: " + nome);
      fs.writeFileSync(arquivo, fonte.replace(antes, depois));
    };
    mutarConsumidor("server.js", "var doCard = registroDoCard(idConf, snap);",
      'var doCard; try { doCard = registroDoCard(idConf, snap); } catch (e) { doCard = {registro:null,motivo:"não tem a linha"}; }');
    mutarConsumidor("server.js",
      'return responderJson(res, 503, erroDeLeituraDaApi(e, "Não foi possível abrir a conferência agora. Tente novamente."));',
      'return responderJson(res, 500, {erro:e.message});');
    mutarConsumidor("server.js", "try { respostaEx.resumo = banco.resumo(); }",
      "respostaEx.resumo = banco.resumo(); try {}");
    mutarConsumidor("scripts/busca-lote.js", 'console.warn("\\nBase do cliente: resumo indisponível. " + e.message);', 'throw e;');
    mutarConsumidor("scripts/salvar-pesquisa.js", "path.dirname(banco.ARQ_PESQUISAS)", "banco.resumo().onde");
    console.log("MUTAÇÃO apenas na cópia descartável: consumidores confundem erro de leitura com ausência ou falha de escrita");
  }
  if (process.argv.indexOf("--mutacao-servidor") >= 0) {
    var alvoServidor = path.join(raiz, "server.js");
    var antesServidor = fs.readFileSync(alvoServidor, "utf8");
    var semErroMedicao = antesServidor.replace(
      '    throw erro;',
      'return {}; // mutação: medição inválida vira ausência');
    assert.notStrictEqual(semErroMedicao, antesServidor, "a mutação precisa atingir a leitura das medições");
    var semErroSnapshot = semErroMedicao.replace('var snap = Banco.snapshotDoProduto(p.id, p.quando);',
      'var snap; try { snap = Banco.snapshotDoProduto(p.id, p.quando); } catch (e) {}');
    assert.notStrictEqual(semErroSnapshot, semErroMedicao, "a mutação precisa atingir a leitura do snapshot");
    fs.writeFileSync(alvoServidor, semErroSnapshot);
    console.log("MUTAÇÃO apenas na cópia descartável: falha de medição e snapshot vira ausência");
  }
  fs.mkdirSync(path.join(raiz, "config"));
  var pares = ["custos", "pesos", "regras", "pre-analise"];
  pares.forEach(function (nome) {
    fs.copyFileSync(Config.par(nome).ARQ_PADRAO, Config.naRaiz(raiz).par(nome).ARQ_PADRAO);
  });
  var C = require(path.join(raiz, "nucleo", "config.js"));
  var Custos = require(path.join(raiz, "nucleo", "custos.js"));
  var Regras = require(path.join(raiz, "nucleo", "regras.js"));
  var custos = C.par("custos");
  conferir("arquivo local ausente conserva o padrão", function () {
    assert.strictEqual(Custos.lerCustos().impostoPct, JSON.parse(fs.readFileSync(custos.ARQ_PADRAO, "utf8")).impostoPct);
  });
  conferir("par inteiramente ausente continua vazio", function () {
    assert.deepStrictEqual(C.par("config-ainda-ausente").ler(), {});
  });
  for (var nome of pares) {
    var par = C.par(nome);
    fs.writeFileSync(par.ARQ, "{quebrado");
    conferir(nome + ": JSON local inválido não vira padrão", function () {
      assert.throws(function () { par.ler(); }, /Não foi possível ler/);
    });
    fs.writeFileSync(par.ARQ, "[]");
    conferir(nome + ": formato inválido não vira padrão", function () {
      assert.throws(function () { par.ler(); }, /Não foi possível ler/);
    });
    fs.writeFileSync(par.ARQ, "{}");
    var padrao = fs.readFileSync(par.ARQ_PADRAO);
    fs.writeFileSync(par.ARQ_PADRAO, "{quebrado");
    conferir(nome + ": padrão inválido não vira configuração vazia", function () {
      assert.throws(function () { par.ler(); }, /Não foi possível ler/);
    });
    fs.writeFileSync(par.ARQ_PADRAO, padrao);
  }
  var lerOriginal = fs.readFileSync;
  fs.readFileSync = function (arquivo) {
    if (String(arquivo) === custos.ARQ) { var e = new Error("acesso negado simulado"); e.code = "EACCES"; throw e; }
    return lerOriginal.apply(fs, arguments);
  };
  try {
    conferir("acesso negado não vira ausência", function () { assert.throws(function () { Custos.lerCustos(); }, /Não foi possível ler/); });
  } finally { fs.readFileSync = lerOriginal; }
  fs.writeFileSync(Regras.ARQ, "{quebrado");
  conferir("leitor das regras da esteira recusa JSON inválido", function () {
    assert.throws(function () { Regras.numero("JOOM_TESTE_CONFIG_FALHA", "minVisitasDia", 0); }, /Não foi possível ler/);
  });
  fs.writeFileSync(Regras.ARQ, "{}");

  var restaurarInicio = [];
  ["custos", "pesos", "regras"].forEach(function (nome) {
    var par = C.par(nome);
    restaurarInicio.push({ par: par, padrao: fs.readFileSync(par.ARQ_PADRAO) });
    fs.renameSync(par.ARQ, par.ARQ + ".guardado");
    fs.writeFileSync(par.ARQ_PADRAO, "{quebrado");
  });
  var baseIsolada = path.join(raiz, "dados", "base");
  servidor = await Servidor.subir({ raiz: raiz, env: {
    JOOM_BASE_DIR: baseIsolada,
    JOOM_PEDIDOS_DIR: path.join(raiz, "dados", "pedidos"),
    JOOM_TAREFAS_DIR: path.join(raiz, "dados", "tarefas"),
    JOOM_PRO_SESSAO: path.join(raiz, "sem-sessao-pro"),
    JOOM_PULSE_SESSAO: path.join(raiz, "sem-sessao-pulse")
  } });
  for (var restaurar of restaurarInicio) {
    var noInicio = await pedir("GET", "/api/" + restaurar.par.NOME);
    conferir(restaurar.par.NOME + ": padrão inválido na primeira execução não derruba o painel", function () {
      assert.strictEqual(noInicio.status, 503);
      assert.match(noInicio.json && noInicio.json.erro || "", /Não foi possível ler/);
      assert.strictEqual(fs.existsSync(restaurar.par.ARQ), false);
    });
    fs.writeFileSync(restaurar.par.ARQ_PADRAO, restaurar.padrao);
    fs.renameSync(restaurar.par.ARQ + ".guardado", restaurar.par.ARQ);
  }
  fs.writeFileSync(Regras.ARQ, "{quebrado");
  var erroTarefa = cp.spawnSync(process.execPath, ["-e", "require('./nucleo/regras.js').numero('minVisitasDia')"], { cwd: raiz, encoding: "utf8" });
  assert.notStrictEqual(erroTarefa.status, 0, "configuração inválida deve parar o processo real");
  var arquivoTarefa = path.join(raiz, "dados", "tarefas", "estado.json");
  fs.mkdirSync(path.dirname(arquivoTarefa), { recursive: true });
  var estadoTarefa = { id: "buscar", situacao: "erro", mensagem: "Busca interrompida", linhas: erroTarefa.stderr.split(/\r?\n/).filter(function (l) { return l.trim(); }).slice(-12) };
  fs.writeFileSync(arquivoTarefa, JSON.stringify(estadoTarefa));
  var respostaTarefa = await pedir("GET", "/api/tarefa");
  conferir("tarefa com configuração ilegível informa causa sem comando nem stack na tela", function () {
    var exibido = JSON.stringify(respostaTarefa.json.estado);
    assert.match(exibido, /config\/regras.json/);
    assert.match(exibido, /agente/);
    assert(!/node nucleo|at Object|at Module|\.js:\d/.test(exibido), exibido);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(arquivoTarefa, "utf8")), estadoTarefa, "diagnóstico original deve permanecer no disco");
  });
  fs.writeFileSync(Regras.ARQ, "{}");
  var corpos = { custos: { impostoPct: 4 }, pesos: { id: "MLB1000000001", pesoKg: 2 }, regras: { minVisitasDia: 3 } };
  for (var situacaoAviso of ["pronto", "rodando", "erro"]) {
    var mensagemAviso = situacaoAviso === "pronto" ? "Buscar — terminou. O painel já tem o resultado." : "Busca em andamento";
    var tarefaComAviso = { id: "buscar", situacao: situacaoAviso, desde: new Date().toISOString(), mensagem: mensagemAviso,
      linhas: ["Não foi possível ler dados/base/buscas.jsonl. Confira: node nucleo/banco.js --conferir", "Outra etapa foi executada depois do aviso"] };
    fs.writeFileSync(arquivoTarefa, JSON.stringify(tarefaComAviso));
    var tarefaAvisoApi = await pedir("GET", "/api/tarefa");
    conferir("aviso anterior não muda o resultado nem inventa causa: " + situacaoAviso, function () {
      var exibicaoAviso = tarefaAvisoApi.json.estado;
      assert.strictEqual(exibicaoAviso.situacao, situacaoAviso);
      if (situacaoAviso !== "erro") assert(exibicaoAviso.mensagem.startsWith(mensagemAviso));
      else assert.match(exibicaoAviso.mensagem, /registro completo/);
      assert.match(exibicaoAviso.mensagem, /aviso/i);
      assert(!/tente novamente|node nucleo/.test(JSON.stringify(exibicaoAviso)));
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(arquivoTarefa, "utf8")), tarefaComAviso);
    });
  }
  for (var tipo of Object.keys(corpos)) {
    var arquivo = C.par(tipo).ARQ;
    var original = fs.readFileSync(arquivo);
    fs.writeFileSync(arquivo, "{quebrado");
    for (var metodo of ["GET", "POST"]) {
      var resposta = await pedir(metodo, "/api/" + tipo, metodo === "POST" ? corpos[tipo] : null);
      conferir(metodo + " " + tipo + " declara a falha de leitura", function () {
        assert.strictEqual(resposta.status, 503);
        assert.match(resposta.json && resposta.json.erro || "", /Não foi possível ler/);
        assert.strictEqual(resposta.json.codigo, "CONFIG_ILEGIVEL");
        assert.strictEqual(resposta.json.arquivo, "config/" + path.basename(arquivo));
        assert.match(resposta.json.orientacao, /cópia.*corrigir.*preservando/);
        assert(!JSON.stringify(resposta.json).includes("{quebrado"), "erro não pode expor conteúdo do arquivo");
        assert.strictEqual(String(resposta.pid), String(servidor.pid));
      });
      conferir(metodo + " " + tipo + " preserva o arquivo inválido", function () {
        assert.strictEqual(fs.readFileSync(arquivo, "utf8"), "{quebrado");
      });
    }
    fs.writeFileSync(arquivo, original);
    var saudavel = await pedir("GET", "/api/" + tipo);
    conferir(tipo + ": servidor segue atendendo após corrigir o arquivo", function () { assert.strictEqual(saudavel.status, 200); });
    var salvo = await pedir("POST", "/api/" + tipo, corpos[tipo]);
    conferir(tipo + ": salvar volta a funcionar após corrigir o arquivo", function () { assert.strictEqual(salvo.status, 200); });
  }
  fs.writeFileSync(custos.ARQ, JSON.stringify({ impostoPct: "4", pesoPadraoKg: "0.5" }));
  var custosTexto = await pedir("GET", "/api/custos");
  conferir("custos entre aspas chegam normalizados à API e à esteira", function () {
    assert.strictEqual(custosTexto.status, 200);
    assert.strictEqual(custosTexto.json.impostoPct, 4);
    assert.strictEqual(Custos.lerCustos().impostoPct, 4);
    assert.strictEqual(Custos.lerCustos().pesoPadraoKg, 0.5);
    var Conta = require(path.join(raiz, "nucleo", "calculo-ml.js"));
    assert.strictEqual(Conta.avaliar(100, 10, Custos.lerCustos()).margemContribuicaoPct,
      Conta.avaliar(100, 10, custosTexto.json).margemContribuicaoPct);
  });
  fs.writeFileSync(Regras.ARQ, JSON.stringify({ minContribuicaoPct: "25", minVisitasDia: "3", maxFornecedoresPorCard: "5",
    exigirVisaoAprovada: true, refinoVisao: false }));
  var regrasTexto = await pedir("GET", "/api/regras");
  conferir("regras entre aspas e booleanos mantêm o contrato da esteira", function () {
    assert.strictEqual(regrasTexto.status, 200);
    assert.strictEqual(regrasTexto.json.minContribuicaoPct, 25);
    assert.strictEqual(regrasTexto.json.minVisitasDia, 3);
    assert.strictEqual(regrasTexto.json.maxFornecedoresPorCard, 5);
    assert.strictEqual(regrasTexto.json.exigirVisaoAprovada, true);
    assert.strictEqual(regrasTexto.json.refinoVisao, false);
    assert.strictEqual(Regras.numero("JOOM_TESTE_CONFIG_FALHA", "minVisitasDia", 0), regrasTexto.json.minVisitasDia);
    assert.strictEqual(Regras.booleano("JOOM_TESTE_CONFIG_FALHA", "refinoVisao", true), regrasTexto.json.refinoVisao);
  });
  /* LUC-412: a regra desligada no arquivo não decide sozinha. JOOM_VISAO=1
     liga a conferência na esteira, e o aviso de custo ao lado de "Procurar
     produto" sumia porque o painel só via o arquivo. A API conta o que vale. */
  for (var casoVisao of [
    { nome: "JOOM_VISAO=1 com a regra desligada no arquivo: a conferência vale", env: { JOOM_VISAO: "1", JOOM_SEM_VISAO: "" }, vale: true, variavel: "JOOM_VISAO" },
    { nome: "sem variável e com a regra desligada no arquivo: a conferência não vale", env: { JOOM_VISAO: "", JOOM_SEM_VISAO: "" }, vale: false, variavel: null },
    { nome: "JOOM_VISAO=1 com a regra LIGADA no arquivo: a variável decide mesmo assim", env: { JOOM_VISAO: "1", JOOM_SEM_VISAO: "" }, vale: true, variavel: "JOOM_VISAO", arquivoLigado: true },
    { nome: "JOOM_SEM_VISAO=1 com a regra ligada no arquivo: a conferência não vale", env: { JOOM_VISAO: "", JOOM_SEM_VISAO: "1" }, vale: false, variavel: "JOOM_SEM_VISAO", arquivoLigado: true }
  ]) {
    var outro = await Servidor.subir({ raiz: raiz, env: Object.assign({
      JOOM_BASE_DIR: baseIsolada,
      JOOM_PEDIDOS_DIR: path.join(raiz, "dados", "pedidos"),
      JOOM_TAREFAS_DIR: path.join(raiz, "dados", "tarefas"),
      JOOM_PRO_SESSAO: path.join(raiz, "sem-sessao-pro"),
      JOOM_PULSE_SESSAO: path.join(raiz, "sem-sessao-pulse")
    }, casoVisao.env) });
    var principal = servidor;
    var arquivoAntes = fs.readFileSync(Regras.ARQ, "utf8");
    try {
      servidor = outro;
      if (casoVisao.arquivoLigado) {
        var ligado = JSON.parse(arquivoAntes); ligado.refinoVisao = true;
        fs.writeFileSync(Regras.ARQ, JSON.stringify(ligado));
      }
      var regrasVisao = await pedir("GET", "/api/regras");
      conferir(casoVisao.nome, function () {
        assert.strictEqual(regrasVisao.status, 200);
        assert.strictEqual(regrasVisao.json.refinoVisao, !!casoVisao.arquivoLigado, "o campo da tela continua sendo o do arquivo");
        assert.strictEqual(regrasVisao.json._visaoEfetiva, casoVisao.vale);
        assert.strictEqual(regrasVisao.json._visaoVariavel, casoVisao.variavel);
      });
      var antesDoSalvar = fs.readFileSync(Regras.ARQ, "utf8");
      var salvouVisao = await pedir("POST", "/api/regras", { refinoVisao: false });
      conferir(casoVisao.nome + ": salvar não grava o retrato do ambiente no arquivo", function () {
        assert.strictEqual(salvouVisao.status, 200);
        assert.strictEqual(salvouVisao.json._visaoEfetiva, casoVisao.vale);
        var gravado = JSON.parse(fs.readFileSync(Regras.ARQ, "utf8"));
        assert(!("_visaoEfetiva" in gravado), "o _visaoEfetiva foi parar no config/regras.json");
        assert(!("_visaoVariavel" in gravado), "o _visaoVariavel foi parar no config/regras.json");
      });
      fs.writeFileSync(Regras.ARQ, antesDoSalvar);
    } finally {
      fs.writeFileSync(Regras.ARQ, arquivoAntes);
      servidor = principal;
      var saiu = outro.filho.exitCode !== null ? Promise.resolve() : new Promise(function (resolve) { outro.filho.once("exit", resolve); });
      outro.encerrar();
      await saiu;
    }
  }
  var fila = path.join(raiz, "dados", "fila");
  var regrasValidas = fs.readFileSync(Regras.ARQ, "utf8");
  for (var invalida of [
    { minContribuicaoPct: "abc" }, { minContribuicaoPct: "25%" },
    { minVisitasDia: "" }, { maxFornecedoresPorCard: null },
    { exigirVisaoAprovada: "sim" }, { refinoVisao: 0 }
  ]) {
    var textoInvalido = JSON.stringify(invalida);
    fs.writeFileSync(Regras.ARQ, textoInvalido);
    for (var metodoRegra of ["GET", "POST"]) {
      var regraInvalida = await pedir(metodoRegra, "/api/regras", metodoRegra === "POST" ? { minVisitasDia: 3 } : null);
      conferir(metodoRegra + " regra presente inválida não vira padrão: " + textoInvalido, function () {
        assert.strictEqual(regraInvalida.status, 503);
        assert.strictEqual(regraInvalida.json.codigo, "CONFIG_ILEGIVEL");
        assert.strictEqual(regraInvalida.json.arquivo, "config/" + path.basename(Regras.ARQ));
        assert.match(regraInvalida.json.orientacao, /preservando/);
        assert.strictEqual(fs.readFileSync(Regras.ARQ, "utf8"), textoInvalido);
      });
    }
  }
  fs.writeFileSync(Regras.ARQ, "{}");
  var regrasAusentes = await pedir("GET", "/api/regras");
  conferir("regra ausente ainda usa padrão, sem confundir com inválida", function () {
    assert.strictEqual(regrasAusentes.status, 200);
    assert.strictEqual(regrasAusentes.json.minContribuicaoPct, Regras.padrao().minContribuicaoPct);
  });
  /* RODADA 3 DOS CORTES (14/11/2026): o padrão virou o Haiku. O Fable que o
     padrão antigo COPIOU para o regras.json de quem já instalou não vale; o
     que a pessoa escolhe na tela vale, e continua valendo quando ela salva
     outra regra depois */
  fs.writeFileSync(Regras.ARQ, JSON.stringify({ modeloVisao: "claude-fable-5" }));
  var modeloCopiado = await pedir("GET", "/api/regras");
  conferir("o Fable copiado do padrão antigo não vale: a tela e a esteira usam o Haiku", function () {
    assert.strictEqual(modeloCopiado.json.modeloVisao, "claude-haiku-5-5");
    assert.strictEqual(Regras.modeloVisao(), "claude-haiku-5-5");
  });
  var escolheuFable = await pedir("POST", "/api/regras", { modeloVisao: "claude-fable-5" });
  var salvouOutra = await pedir("POST", "/api/regras", { minVisitasDia: 4, modeloVisao: "claude-fable-5" });
  conferir("escolher o Fable na tela vale, e salvar outra regra não desfaz a escolha", function () {
    assert.strictEqual(escolheuFable.json.modeloVisao, "claude-fable-5");
    assert.strictEqual(salvouOutra.json.modeloVisao, "claude-fable-5");
    assert.strictEqual(JSON.parse(fs.readFileSync(Regras.ARQ, "utf8")).modeloVisaoEscolhido, true);
    assert.strictEqual(Regras.modeloVisao(), "claude-fable-5");
  });
  var voltouHaiku = await pedir("POST", "/api/regras", { modeloVisao: "claude-haiku-5-5" });
  conferir("e voltar ao Haiku pela tela também vale", function () {
    assert.strictEqual(voltouHaiku.json.modeloVisao, "claude-haiku-5-5");
    assert.strictEqual(Regras.modeloVisao(), "claude-haiku-5-5");
  });
  fs.writeFileSync(Regras.ARQ, regrasValidas);
  fs.mkdirSync(fila, { recursive: true });
  for (var medicao of ["meli", "visitas", "avaliacoes"]) {
    var arquivoMedicao = path.join(fila, medicao + ".json");
    fs.writeFileSync(arquivoMedicao, "{quebrado");
    var conexoes = await pedir("GET", "/api/conexoes");
    conferir(medicao + ": medição local inválida declara falha do painel", function () {
      assert.strictEqual(conexoes.status, 503);
      assert.strictEqual(conexoes.json.codigo, "DADOS_ILEGIVEIS");
      assert.strictEqual(conexoes.json.arquivo, "dados/fila/" + medicao + ".json");
      assert.match(conexoes.json.orientacao, /Aguarde.*preservando uma cópia/);
    });
    fs.writeFileSync(arquivoMedicao, "{}");
  }
  var baseAnterior = process.env.JOOM_BASE_DIR, Banco;
  try {
    process.env.JOOM_BASE_DIR = baseIsolada;
    Banco = require(path.join(raiz, "nucleo", "banco.js"));
  } finally {
    if (baseAnterior === undefined) delete process.env.JOOM_BASE_DIR;
    else process.env.JOOM_BASE_DIR = baseAnterior;
  }
  var instante = "2026-10-26T12:00:00.000Z", id = "MLB1000000001";
  fs.mkdirSync(path.dirname(Banco.ARQ_PRODUTOS), { recursive: true });
  fs.writeFileSync(Banco.ARQ_PRODUTOS, JSON.stringify({ id: id, quando: instante }) + "\n");
  var semSnapshot = await pedir("GET", "/api/base/busca?quando=" + encodeURIComponent(instante));
  conferir("histórico legado sem snapshot continua abrindo", function () {
    assert.strictEqual(semSnapshot.status, 200);
    assert.strictEqual(semSnapshot.json.produtos.length, 1);
  });
  var snapshots = path.join(path.dirname(Banco.ARQ_PRODUTOS), "snapshots");
  fs.mkdirSync(snapshots, { recursive: true });
  fs.writeFileSync(path.join(snapshots, id + ".jsonl"), JSON.stringify({ quando: instante, fornecedores: [] }) + "\n");
  var confSaudavel = await pedir("GET", "/api/conferencia?id=" + id);
  conferir("detalhe da conferência abre antes das falhas injetadas", function () {
    assert.strictEqual(confSaudavel.status, 200);
  });
  var produtoOriginal = fs.readFileSync(Banco.ARQ_PRODUTOS);
  fs.appendFileSync(Banco.ARQ_PRODUTOS, "{truncado");
  var conferenciaParcial = await pedir("GET", "/api/conferencia?id=" + id);
  conferir("conferência não chama uma base ilegível de anúncio ausente", function () {
    assert.strictEqual(conferenciaParcial.status, 503);
    assert.strictEqual(conferenciaParcial.json.codigo, "BASE_INCOMPLETA");
    assert.strictEqual(conferenciaParcial.json.arquivo, "dados/base/produtos.jsonl");
    assert.match(conferenciaParcial.json.orientacao, /cópia.*corrigir ou recuperar/);
    assert(!/não tem a linha|node nucleo|--conferir/.test(JSON.stringify(conferenciaParcial.json)));
  });
  fs.writeFileSync(Banco.ARQ_PRODUTOS, produtoOriginal);
  for (var configConf of ["custos", "pesos"]) {
    var arquivoConf = C.par(configConf).ARQ, originalConf = fs.readFileSync(arquivoConf);
    fs.writeFileSync(arquivoConf, "{quebrado");
    var falhaConf = await pedir("GET", "/api/conferencia?id=" + id);
    conferir("conferência expõe recuperação segura de " + configConf, function () {
      assert.strictEqual(falhaConf.status, 503);
      assert.strictEqual(falhaConf.json.codigo, "CONFIG_ILEGIVEL");
      assert.strictEqual(falhaConf.json.arquivo, "config/" + configConf + ".json");
      assert.match(falhaConf.json.orientacao, /cópia.*corrigir.*preservando/);
      assert(!/node nucleo|--conferir|\{quebrado/.test(JSON.stringify(falhaConf.json)));
    });
    fs.writeFileSync(arquivoConf, originalConf);
  }
  fs.writeFileSync(path.join(snapshots, id + ".jsonl"), "{quebrado\n");
  var snapshotInvalido = await pedir("GET", "/api/base/busca?quando=" + encodeURIComponent(instante));
  conferir("snapshot inválido não volta como detalhe completo", function () {
    assert.strictEqual(snapshotInvalido.status, 503);
    assert.strictEqual(snapshotInvalido.json.codigo, "BASE_INCOMPLETA");
    assert.strictEqual(snapshotInvalido.json.arquivo, "dados/base/snapshots/" + id + ".jsonl");
    assert.match(snapshotInvalido.json.orientacao, /cópia.*corrigir ou recuperar/);
    assert.strictEqual(snapshotInvalido.json.produtos, undefined);
  });
  fs.appendFileSync(Banco.ARQ_BUSCAS, "{truncado", "utf8");
  var historicoInvalido = await pedir("GET", "/api/historico");
  conferir("histórico incompleto identifica arquivo e recuperação útil", function () {
    assert.strictEqual(historicoInvalido.status, 503);
    assert.strictEqual(historicoInvalido.json.codigo, "BASE_INCOMPLETA");
    assert.strictEqual(historicoInvalido.json.arquivo, "dados/base/buscas.jsonl");
    assert.match(historicoInvalido.json.orientacao, /cópia.*corrigir ou recuperar/);
  });
  for (var desfazer of [false, true]) {
    var alteracao = await pedir("POST", "/api/base/excluir", { tipo: "busca", quando: instante, desfazer: desfazer });
    conferir((desfazer ? "restauração" : "exclusão") + " salva continua confirmada quando só o resumo falha", function () {
      assert.strictEqual(alteracao.status, 200);
      assert.strictEqual(alteracao.json.ok, true);
      assert.strictEqual(alteracao.json.resumo, null);
      assert.strictEqual(alteracao.json.aviso.codigo, "BASE_INCOMPLETA");
      assert.strictEqual(alteracao.json.aviso.arquivo, "dados/base/buscas.jsonl");
      assert(!/node nucleo|--conferir/.test(JSON.stringify(alteracao.json)));
      var ultima = fs.readFileSync(Banco.ARQ_EXCLUSOES, "utf8").trim().split("\n").pop();
      assert.deepStrictEqual(JSON.parse(ultima), alteracao.json.registro);
      assert.strictEqual(!!JSON.parse(ultima).desfeita, desfazer);
    });
  }
  var exclusoesAntes = fs.readFileSync(Banco.ARQ_EXCLUSOES);
  var invalida = await pedir("POST", "/api/base/excluir", { tipo: "invalido", quando: instante });
  conferir("exclusão inválida continua recusada sem gravar", function () {
    assert.strictEqual(invalida.status, 400);
    assert.strictEqual(invalida.json.ok, undefined);
    assert.deepStrictEqual(fs.readFileSync(Banco.ARQ_EXCLUSOES), exclusoesAntes);
  });
  var filaLote = path.join(raiz, "lote-teste.json");
  fs.writeFileSync(filaLote, JSON.stringify({ lote: "teste", itens: [{ termo: "produto", estado: "feito", publicados: 1 }] }));
  var statusLote = cp.spawnSync(process.execPath, [path.join(raiz, "scripts", "busca-lote.js"), "--status"], {
    cwd: raiz, encoding: "utf8", timeout: 30000,
    env: Object.assign({}, process.env, { JOOM_BASE_DIR: baseIsolada, JOOM_LOTE_FILA: filaLote })
  });
  conferir("status do lote preserva resultado e explica resumo indisponível sem stack", function () {
    assert.strictEqual(statusLote.status, 0);
    assert.match(statusLote.stdout, /feito 1/);
    assert.match(statusLote.stderr, /resumo indisponível.*dados\/base\/buscas.jsonl/);
    assert(!/\n\s+at /.test(statusLote.stdout + statusLote.stderr));
    assert.strictEqual(JSON.parse(fs.readFileSync(filaLote)).itens[0].estado, "feito");
  });
  var arquivoPesquisa = path.join(raiz, "pesquisa-teste.json");
  fs.writeFileSync(arquivoPesquisa, JSON.stringify({ nicho: "teste", palavras: [{ palavra: "termo", vendedores: 5, gmvMes: 100 }] }));
  var envPesquisa = Object.assign({}, process.env, { JOOM_BASE_DIR: baseIsolada });
  var salvaPesquisa = cp.spawnSync(process.execPath, [path.join(raiz, "scripts", "salvar-pesquisa.js"), arquivoPesquisa], {
    cwd: raiz, encoding: "utf8", timeout: 30000, env: envPesquisa
  });
  conferir("pesquisa salva confirma a escrita mesmo se outras tabelas não abrem", function () {
    assert.strictEqual(salvaPesquisa.status, 0);
    assert.match(salvaPesquisa.stdout, /gravado em/);
    assert(!/\n\s+at /.test(salvaPesquisa.stdout + salvaPesquisa.stderr));
    assert.strictEqual(JSON.parse(fs.readFileSync(Banco.ARQ_PESQUISAS, "utf8").trim()).nicho, "teste");
  });
  var listaPesquisa = cp.spawnSync(process.execPath, [path.join(raiz, "scripts", "salvar-pesquisa.js"), "--listar"], {
    cwd: raiz, encoding: "utf8", timeout: 30000, env: envPesquisa
  });
  conferir("listar pesquisa explica base ilegível sem stack nem base vazia", function () {
    assert.strictEqual(listaPesquisa.status, 1);
    assert.match(listaPesquisa.stderr, /Não foi possível ler a pesquisa inteira:.*dados\/base\/buscas.jsonl/);
    assert(!/\n\s+at |a base ainda não tem/.test(listaPesquisa.stdout + listaPesquisa.stderr));
  });
  conferir("o processo medido continua sendo o servidor da trava", function () { assert.strictEqual(servidor.filho.exitCode, null); });
}

testar().catch(function (e) { falhas++; console.error(e.stack); }).finally(async function () {
  if (servidor) {
    var encerrou = servidor.filho.exitCode !== null ? Promise.resolve() : new Promise(function (resolve) { servidor.filho.once("exit", resolve); });
    servidor.encerrar();
    await encerrou;
  }
  console.log(casos + " conferências; " + falhas + " falhas");
  if (!path.resolve(raiz).startsWith(path.resolve(trabalho) + path.sep) || !path.resolve(trabalho).startsWith(pastaTestes + path.sep) || !path.basename(raiz).startsWith("caso-")) throw new Error("pasta temporária fora da área de teste");
  fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.exitCode = falhas ? 1 : 0;
});
