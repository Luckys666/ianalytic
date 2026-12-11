/* ============================================================
   testar-historico-interrompido.js — TRAVA: o Histórico diz o que a busca
   interrompida de fato fez

       node scripts/testar-historico-interrompido.js

   POR QUE ESTA TRAVA EXISTE
   A busca real de 01/10/2026 ("disco de corte") publicou o painel inicial —
   29 cards do léxico — e teve a conferência de identidade parada no meio. O
   Histórico e a Pesquisa seguiram dizendo "1 busca · 1 produto · 30 palavras",
   de uma busca de agosto: quem grava a busca na base era só o `--final`, que
   nunca veio. E a faixa das conferências dizia "0 dos 35 candidatos serviram"
   para 18 produtos em que NINGUÉM foi julgado — "não conferido" lido como
   "reprovado". A frase "em buscas que não estão mais no histórico" também não
   olhava para cada conferência: valia para todas ou para nenhuma.

   O QUE ELA CONFERE
   1. O montar-data arquiva já no painel inicial quando a visão vai rodar,
      marcado como conferência pendente (a decisão, executada).
   2. Na base (descartável): a busca pendente aparece; o `--final` do mesmo
      pedido a substitui — uma linha só, sem a marca de pendente.
   3. O server.js de verdade: o /api/historico diz "conferência interrompida"
      sem ninguém conferindo e "em andamento" com o dono da visão batendo; o
      /api/conferencia diz, por produto, se ele está na base, na busca de
      agora, ou em nenhuma das duas.
   4. As frases do app.js, executadas: "0 de N serviram" só com N julgados; a
      faixa diz "não estão mais no histórico" só para as que não estão.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var cp = require("child_process");
var http = require("http");

var RAIZ = path.join(__dirname, "..");
var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-hist-interrompido-"));

var erros = 0, casos = 0;
function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}
function esperar(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function recortar(src, nome, indent) {
  var re = new RegExp("\\n" + indent + "function " + nome + "\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n" + indent + "\\}");
  var m = re.exec(src);
  return m ? new Function(m[1], m[2]) : null;
}

/* ═════════════ 1. quando o montar-data arquiva ═════════════ */
console.log("\nmontar-data — o painel inicial entra no histórico, sem esperar o --final");
var mdSrc = fs.readFileSync(path.join(RAIZ, "scripts", "montar-data.js"), "utf8");
var arquivamento = recortar(mdSrc, "arquivamento", "");
conferir("a decisão mora numa função do montar-data.js", !!arquivamento, true);
if (arquivamento) {
  conferir("remontar uma busca concluída preserva o encerramento",
    arquivamento(false, true, "concluido", true), { arquivar: false, conferencia: null });
  conferir("sem estado não inventa uma conferência pendente",
    arquivamento(false, true, null), { arquivar: false, conferencia: null });
  conferir("falha encerrada antes do painel inicial continua sem confirmação",
    arquivamento(false, true, "concluido", false), { arquivar: true, conferencia: "pendente" });
  conferir("painel inicial, com a visão por vir → arquiva, conferência pendente",
    arquivamento(false, true, "rodando"), { arquivar: true, conferencia: "pendente" });
  conferir("--final → arquiva, sem pendência (substitui a inicial)",
    arquivamento(true, true, "rodando"), { arquivar: true, conferencia: null });
  conferir("remontagem pendente já registrada não arquiva de novo", arquivamento(false, true, "rodando", true), {arquivar:false, conferencia:null});
  conferir("--final sem visão → arquiva, sem pendência", arquivamento(true, false), { arquivar: true, conferencia: null });
  conferir("remontagem à mão sem visão e sem --final → não arquiva (como antes)",
    arquivamento(false, false), { arquivar: false, conferencia: null });
}
var mesmoPedido = recortar(mdSrc,"mesmoPedidoDaMontagem","");
conferir("escolhas de outra busca não podem ser arquivadas sob o pedido ativo", mesmoPedido({pedido:"X"},{pedido:"Y"},"X"),false);
conferir("pedido ativo de outra busca também impede arquivamento", mesmoPedido({pedido:"Y"},{pedido:"Y"},"X"),false);
conferir("montagem com identidade completa é válida", mesmoPedido({pedido:"X"},{pedido:"X"},"X"),true);
conferir("contexto divergente não arquiva nem no final",arquivamento(true,true,"rodando",false,false),{arquivar:false,conferencia:null});
conferir("remontar respeita a trava da esteira",require("../nucleo/tarefas.js").usaAEsteira("remontar"),true);
conferir("e o montar-data usa essa decisão para arquivar",
  /var arq = arquivamento\(buscaFinal, [^)]*querVisao\(\), faseParaArquivar, jaArquivada, mesmoPedidoDaMontagem\(meli, escolhas, pedidoAtivo\)\);/.test(mdSrc) && /if \(arq\.arquivar\)/.test(mdSrc) &&
  /Banco\.salvarBusca\(paraBase, \{ conferencia: arq\.conferencia \}\)/.test(mdSrc), true);

/* ═════════════ 2. a base: pendente aparece, o --final substitui ═════════════ */
console.log("\nbase — a busca pendente aparece; o --final do mesmo pedido a substitui");
var BASE = path.join(tmp, "base");
var PED = "20261001-174630";
var payload = { pedido: PED, consulta: "disco de corte", minContribuicaoPct: 25, minVisitasDia: 5,
  achados: [
    { id: "MLB6000000001", nome: "Disco de corte 115 mm", venda: { preco: 30 }, custo: { fornecedores: [{ valor: 1, custoEfetivo: 1 }] } },
    { id: "MLB6000000002", nome: "Kit 10 discos", venda: { preco: 60 }, custo: { fornecedores: [{ valor: 2, custoEfetivo: 2 }] } }
  ] };
var codBanco = "var B=require(" + JSON.stringify(path.join(RAIZ, "nucleo", "banco.js")) + ");";
function noBanco(js) {
  var r = cp.spawnSync(process.execPath, ["-e", codBanco + js], {
    encoding: "utf8", env: Object.assign({}, process.env, { JOOM_BASE_DIR: BASE }) });
  try { return JSON.parse(String(r.stdout || "").trim().split("\n").pop()); } catch (e) { return { erro: r.stderr }; }
}
var aposInicial = noBanco("B.salvarBusca(" + JSON.stringify(payload) + ", { conferencia: 'pendente' });" +
  "console.log(JSON.stringify(B.listarBuscas().map(function(b){return {pedido:b.pedido,conferencia:b.conferencia||null};})));");
conferir("o painel inicial entra na base como uma busca, com a conferência pendente",
  aposInicial, [{ pedido: PED, conferencia: "pendente" }]);
var aposLote = noBanco("B.salvarBusca(" + JSON.stringify(payload) + ", {lote:'lote-teste'});" +
  "console.log(JSON.stringify(B.listarBuscas().map(function(b){return {conferencia:b.conferencia,lote:b.lote};})));");
conferir("o lote preserva a conferência pendente do painel inicial",
  aposLote, [{ conferencia: "pendente", lote: "lote-teste" }]);
var aposFinal = noBanco("B.salvarBusca(" + JSON.stringify(payload) + ", {conferencia:null});" +
  "console.log(JSON.stringify(B.listarBuscas().map(function(b){return {pedido:b.pedido,conferencia:b.conferencia||null};})));");
conferir("o --final do mesmo pedido a substitui: uma linha só, sem pendência",
  aposFinal, [{ pedido: PED, conferencia: null }]);
var produtoFora = noBanco("B.excluir('produto', B.listarBuscas()[0].quando, 'MLB6000000001');B.salvarBusca(" + JSON.stringify(payload) + ", {conferencia:null});console.log(JSON.stringify(B.melhoresProdutos().map(function(p){return p.id;})));");
conferir("finalizar preserva produto excluído na linha pendente", produtoFora, ["MLB6000000002"]);
var semProdutoExcluido=Object.assign({},payload,{achados:[payload.achados[1]]});
var exclusaoEntreMontagens=noBanco("B.salvarBusca("+JSON.stringify(semProdutoExcluido)+",{conferencia:null});B.salvarBusca("+JSON.stringify(payload)+",{conferencia:null});console.log(JSON.stringify(B.melhoresProdutos().map(function(p){return p.id;})));");
conferir("exclusao sobrevive montagem intermediaria sem o produto",exclusaoEntreMontagens,["MLB6000000002"]);
var restauradaEntreMontagens=noBanco("B.restaurar('produto',B.listarBuscas()[0].quando,'MLB6000000001');B.salvarBusca("+JSON.stringify(payload)+",{conferencia:null});console.log(JSON.stringify(B.melhoresProdutos().map(function(p){return p.id;}).sort()));");
conferir("restaurar explicitamente na versao viva continua valendo ao remontar",restauradaEntreMontagens,["MLB6000000001","MLB6000000002"]);
var excluida = noBanco("B.excluir('busca', B.listarBuscas()[0].quando);" +
  "console.log(JSON.stringify({registrada:B.temRegistroDoPedido(" + JSON.stringify(PED) + "),vivas:B.listarBuscas().length}));");
var aindaExcluida = noBanco("B.salvarBusca(" + JSON.stringify(payload) + ", {conferencia:null});console.log(JSON.stringify(B.listarBuscas()));");
conferir("finalizar não restaura busca excluída", aindaExcluida, []);
conferir("registro excluído continua sendo registro e não reaparece ao remontar",
  excluida, { registrada: true, vivas: 0 });

/* ═════════════ 3. o servidor de verdade ═════════════ */
async function partesDoServidor() {
  console.log("\nservidor — o Histórico e a lista de conferências dizem o que é verdade");
  var raiz = path.join(tmp, "painel");
  fs.mkdirSync(path.join(raiz, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(RAIZ, "server.js"), path.join(raiz, "server.js"));
  fs.cpSync(path.join(RAIZ, "nucleo"), path.join(raiz, "nucleo"), { recursive: true });
  fs.cpSync(path.join(RAIZ, "config"), path.join(raiz, "config"), { recursive: true });
  /* só os .js de scripts/: é ali que mora a sessão de quem roda */
  fs.readdirSync(path.join(RAIZ, "scripts")).filter(function (n) { return /\.js$/.test(n); })
    .forEach(function (n) { fs.copyFileSync(path.join(RAIZ, "scripts", n), path.join(raiz, "scripts", n)); });
  var baseSrv = path.join(raiz, "dados", "base");
  fs.mkdirSync(baseSrv, { recursive: true });
  var pasta = path.join(raiz, "dados", "pedidos", PED);
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(raiz, "dados", "pedidos", "ULTIMO.json"), JSON.stringify({ id: PED, pasta: "dados/pedidos/" + PED }));
  fs.writeFileSync(path.join(pasta, "estado.json"), JSON.stringify({ fase: "rodando" }));
  /* a base: uma busca antiga (fechada) e a de agora, pendente */
  cp.spawnSync(process.execPath, ["-e", codBanco +
    "B.salvarBusca({pedido:'20260828-233105',consulta:null,achados:[{id:'MLB6000000099',nome:'manilha',venda:{preco:43.9},custo:{fornecedores:[{valor:2.83,custoEfetivo:2.83}]}}]}, {});" +
    "B.salvarBusca(" + JSON.stringify(payload) + ", { conferencia: 'pendente' });"],
    { env: Object.assign({}, process.env, { JOOM_BASE_DIR: baseSrv }) });
  /* o painel da busca de agora tem um produto cortado, que não vai para a base */
  fs.writeFileSync(path.join(raiz, "data.js"), "window.JOOM_DATA = " + JSON.stringify({ pedido: PED,
    achados: payload.achados, abaixoDaMargem: [{ id: "MLB6000000003", venda: { preco: 20 } }] }) + ";\n");
  /* as conferências em disco: uma do histórico, uma publicada hoje, uma cortada
     hoje, uma de uma busca que saiu da base — e uma sem nenhum veredito */
  var dirRes = path.join(raiz, "dados", "resultados");
  fs.mkdirSync(dirRes, { recursive: true });
  function conf(id, vereditos) {
    fs.writeFileSync(path.join(dirRes, id + ".json"), JSON.stringify({ id: id,
      candidatos: vereditos.map(function (v) { return { conferencia: v,
        visaoMatch: v ? (typeof v.aprovado === "boolean" ? v.aprovado : Array.isArray(v.falhou) ? v.falhou.length === 0 : undefined) : undefined }; }),
      conferenciaFicha: { quando: "2026-10-01T22:00:00Z", exigencias: ["tipo"], aprovados: 0 } }));
  }
  conf("MLB6000000099", [{ falhou: [], duvida: [], de: 2 }]);
  conf("MLB6000000001", [null, null, null]);
  conf("MLB6000000002", [{falhou:[],duvida:[],de:2}]);
  conf("MLB6000000003", [{ falhou: ["tipo"] }]);
  conf("MLB1111111111", [{ falhou: ["tipo"] }]);

  var LOCK = path.join(raiz, "dados", ".esteira.lock");
  var env = { JOOM_BASE_DIR: baseSrv, JOOM_PEDIDOS_DIR: path.join(raiz, "dados", "pedidos"),
    JOOM_TRAVA_ARQ: LOCK, JOOM_TRAVA_BATIMENTO_MS: "500", JOOM_TRAVA_TTL_MIN: "0.02" };
  var ServidorDeTeste = require("./servidor-de-teste.js");
  var srv = await ServidorDeTeste.subir({ raiz: raiz, env: env });
  function pedir(caminho) {
    return new Promise(function (resolve) {
      http.get({ host: "127.0.0.1", port: srv.porta, path: caminho, timeout: 15000 }, function (res) {
        var c = ""; res.setEncoding("utf8");
        res.on("data", function (x) { c += x; });
        res.on("end", function () { try { resolve(JSON.parse(c)); } catch (e) { resolve({}); } });
      }).on("error", function () { resolve({}); });
    });
  }
  try {
    var h1 = await pedir("/api/historico");
    var deAgora = (h1.buscas || []).filter(function (b) { return b.pedido === PED; })[0] || {};
    conferir("o Histórico conta a busca de agora (2 buscas, 3 produtos)",
      [h1.resumo && h1.resumo.buscas, h1.resumo && h1.resumo.produtosDistintos], [2, 3]);
    conferir("sem ninguém conferindo, a busca pendente diz \"conferência interrompida\"",
      deAgora.conferenciaSituacao, "interrompida");
    var antiga = (h1.buscas || []).filter(function (b) { return b.pedido === "20260828-233105"; })[0] || {};
    conferir("a busca fechada não ganha estado de conferência", antiga.conferenciaSituacao || null, null);

    var visao = cp.spawn(process.execPath, ["-e",
      "var T=require(" + JSON.stringify(path.join(raiz, "nucleo", "trava.js")) + ");" +
      "T.tomar('refino de visão'); T.manterViva(); setTimeout(function(){process.exit(0)}, 20000);"],
      { env: Object.assign({}, process.env, env), stdio: "ignore" });
    try {
      /* espera pela CONDIÇÃO — o lock é do pid da visão e já bateu —, não pelo
         relógio: com a máquina carregada, 1,5 s fixos não bastavam para o filho
         subir e tomar a trava, e o caso saía vermelho sem defeito nenhum */
      for (var t = 0; t < 100; t++) {
        var l = null;
        try { l = JSON.parse(fs.readFileSync(LOCK, "utf8")); } catch (e) { /* ainda não */ }
        if (l && l.pid === visao.pid && typeof l.batimento === "number") break;
        await esperar(100);
      }
      var h2 = await pedir("/api/historico");
      var deAgora2 = (h2.buscas || []).filter(function (b) { return b.pedido === PED; })[0] || {};
      var tentativaRemontar = await fetch("http://127.0.0.1:" + srv.porta + "/api/tarefa", {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:"remontar"})});
      conferir("clique Aplicar aos cards com busca externa viva é recusado",tentativaRemontar.status,409);
      conferir("com o dono da visão batendo, ela diz \"em andamento\"", deAgora2.conferenciaSituacao, "em andamento");
    } finally { visao.kill(); }

    var lc = await pedir("/api/conferencia");
    var por = {};
    (lc.conferencias || []).forEach(function (c) { por[c.id] = c; });
    function onde(id) { var c = por[id] || {}; return [!!c.naBase, !!c.daBuscaAtual]; }
    conferir("a cortada hoje não virou card; a publicada, sim",
      [!!(por.MLB6000000003 || {}).viraramCard, !!(por.MLB6000000001 || {}).viraramCard], [false, true]);
    conferir("conferência de produto do histórico → na base", onde("MLB6000000099")[0], true);
    conferir("publicada hoje (painel inicial arquivado) → na base e na busca de agora", onde("MLB6000000001"), [true, true]);
    conferir("cortada hoje → só na busca de agora", onde("MLB6000000003"), [false, true]);
    conferir("de uma busca que saiu da base → em nenhuma das duas", onde("MLB1111111111"), [false, false]);
    conferir("e a sem veredito vem com zero julgados", (por.MLB6000000001 || {}).julgados, 0);
    conferir("aprovado no formato do escritor real conta como julgado",
      (por.MLB6000000002 || {}).julgados, 1);
    conferir("aprovados vem dos mesmos candidatos julgados, não do agregado antigo",
      (por.MLB6000000002 || {}).aprovados, 1);
    conf("MLB6000000099", [{ porPessoa: true, aprovado: true }]);
    var pessoal = await pedir("/api/conferencia");
    conferir("botão de busca antiga preserva o mesmo snapshot do detalhe",
      (pessoal.conferencias || []).filter(function (c) { return c.id === "MLB6000000099"; }).map(function (c) { return [c.aprovados, c.julgados]; }), [[0, 0]]);
    var antigo = await pedir("/api/conferencia?id=MLB6000000099");
    conferir("botão e detalhe antigos têm o mesmo total e aprovados", [pessoal.conferencias.filter(function(c){return c.id === "MLB6000000099";})[0].candidatos, pessoal.conferencias.filter(function(c){return c.id === "MLB6000000099";})[0].aprovados], [antigo.candidatos.length, antigo.candidatos.filter(function(c){return c.aprovado;}).length]);
    conf("MLB6000000001", [{ porPessoa:true, aprovado:true }, null, null]);
    var detalheAtual = await pedir("/api/conferencia?id=MLB6000000001");
    conferir("snapshot pendente não esconde veredito atual do mesmo pedido",
      (detalheAtual.candidatos || []).filter(function (c) { return c.aprovado; }).length, 1);
    fs.writeFileSync(path.join(raiz,"data.js"),"window.JOOM_DATA="+JSON.stringify({pedido:"outro-pedido",achados:[]})+";");
    var depoisDeOutraBusca = await pedir("/api/conferencia");
    var detalheDepois = await pedir("/api/conferencia?id=MLB6000000001");
    conferir("nova busca não esconde vereditos da pendente anterior",[depoisDeOutraBusca.conferencias.filter(function(c){return c.id === "MLB6000000001";})[0].julgados,detalheDepois.candidatos.filter(function(c){return c.veredito;}).length],[1,1]);
    conferir("fonte avisa que é conferência mais recente do anúncio", /mais recente/.test(detalheDepois._fonte),true);
    fs.writeFileSync(path.join(pasta, "estado.json"), JSON.stringify({ fase: "concluido" }));
    var h3 = await pedir("/api/historico");
    conferir("conferência encerrada sem remontagem não vira interrompida",
      (h3.buscas || []).filter(function (b) { return b.pedido === PED; })[0].conferenciaSituacao,
      "encerrada sem atualizar o histórico");
    fs.writeFileSync(path.join(pasta, "estado.json"), JSON.stringify({ fase: "concluido", motivo: "sem conferência nova" }));
    var h4 = await pedir("/api/historico");
    conferir("falha tratada não é apresentada como conferência concluída",
      h4.buscas.filter(function (b) { return b.pedido === PED; })[0].conferenciaSituacao, "sem novos vereditos");
  } finally {
    try { await srv.encerrar(); } catch (e) { /* já saiu */ }
  }
}

/* ═════════════ 4. as frases da tela ═════════════ */
console.log("\ntela — o placar e a faixa só afirmam o que foi medido");
var appSrc = fs.readFileSync(path.join(RAIZ, "app.js"), "utf8");
var proximoPasso = recortar(appSrc,"proximoPassoDaConferencia","  ");
conferir("vereditos de busca com produtos apontam à aba Produtos",/aba Produtos/.test(proximoPasso({publicados:2,conferenciaSituacao:"encerrada sem atualizar o histórico"},"P")),true);
conferir("sem produtos arquivados aponta à lista da aba Buscar",/aba Buscar/.test(proximoPasso({publicados:0,conferenciaSituacao:"encerrada sem atualizar o histórico"},"P")),true);
conferir("busca atual pode continuar sem refazer", /sem refazer/.test(proximoPasso({pedido:"P",conferenciaSituacao:"interrompida"},"P")),true);
conferir("busca antiga avisa que a nova cria outro registro", /outro registro/.test(proximoPasso({pedido:"A",conferenciaSituacao:"interrompida"},"P")),true);
conferir("encerrada aponta vereditos sem sugerir novo gasto", /vereditos/.test(proximoPasso({pedido:"A",conferenciaSituacao:"encerrada sem atualizar o histórico"},"P")) && !/IA/.test(proximoPasso({pedido:"A",conferenciaSituacao:"encerrada sem atualizar o histórico"},"P")),true);

var placar = recortar(appSrc, "fraseDoPlacar", "  ");
var faixaF = recortar(appSrc, "fraseDaFaixa", "  ");
conferir("fraseDoPlacar e fraseDaFaixa moram no corpo do app.js", [!!placar, !!faixaF], [true, true]);
if (placar) {
  var nenhum = placar({ aprovados: 0, julgados: 0, candidatos: 35 });
  conferir("zero julgados NÃO vira \"0 dos 35 serviram\"", /\b0 dos 35\b.*serviram/.test(nenhum), false);
  conferir("e diz que ninguém foi conferido", /nenhum dos 35 candidatos foi conferido/.test(nenhum), true);
  conferir("todos julgados → \"X dos N candidatos serviram\"",
    placar({ aprovados: 4, julgados: 35, candidatos: 35 }), "4 dos 35 candidatos serviram");
  conferir("parte julgada → a conta é sobre os julgados, e diz de quantos",
    placar({ aprovados: 2, julgados: 20, candidatos: 77 }), "2 dos 20 conferidos serviram (de 77 candidatos)");
}
if (faixaF) {
  conferir("cabeçalho não chama produto sem julgado de conferido",
    /1 ainda sem candidatos conferidos/.test(faixaF([{ julgados: 0 }])), true);
  var semInfo = faixaF([{ id: "MLB1" }, { id: "MLB2" }]);
  conferir("sem a informação de onde está, não afirma \"não estão mais no histórico\"",
    /não estão mais no histórico/.test(semInfo), false);
  var soNaBase = faixaF([{ naBase: true }, { naBase: true }]);
  conferir("todas no histórico → sem \"não estão mais no histórico\"", /não estão mais no histórico/.test(soNaBase), false);
  var mista = faixaF([{ naBase: true }, { naBase: false, daBuscaAtual: true, viraramCard: false },
    { naBase: false, daBuscaAtual: true, viraramCard: true },
    { naBase: false, daBuscaAtual: false }, { naBase: false, daBuscaAtual: false }]);
  conferir("mistura → cada parte com a sua contagem",
    [/1 no histórico/.test(mista), /1 da busca exibida sem card/.test(mista),
     /1 da busca exibida, fora do histórico/.test(mista), /2 fora do histórico/.test(mista)],
    [true, true, true, true]);
}
conferir("os botões da faixa usam fraseDoPlacar",
  /esc\(quem\) \+ " — " \+ fraseDoPlacar\(c\)/.test(appSrc), true);
conferir("a faixa usa fraseDaFaixa", /faixa\.innerHTML = "<span>" \+ fraseDaFaixa\(lista\)/.test(appSrc), true);
/* o selo da LINHA, não o da legenda: a legenda cita o mesmo texto, e uma
   checagem pelo texto solto passava com o selo da linha removido */
conferir("a coluna Confere? tem selo para \"não conferido\"",
  /else if \(forn\) selo = '<span class="hist__visao hist__visao--sem">não conferido<\/span>';/.test(appSrc), true);
conferir("a linha da busca no Histórico mostra o estado da conferência",
  /esc\(b\.consulta \|\| "\(por foto\)"\) \+ \(b\.conferenciaSituacao\s*\n?\s*\? ' <span class="hist__sub">· conferência ' \+ esc\(b\.conferenciaSituacao\)/.test(appSrc), true);

/* Uma falha do leitor real precisa chegar ao consumidor como desconhecida.
   Não substitui melhoresProdutos por um mock que lança: exercita banco.js. */
var vm = require("vm");
var leitorNegado = Object.assign({}, fs, { readFileSync: function () {
  var erro = new Error("base indisponível"); erro.code = "EACCES"; throw erro;
} });
var bancoIsolado = { exports: {} };
vm.runInNewContext(fs.readFileSync(path.join(RAIZ, "nucleo", "banco.js"), "utf8"), {
  require: function (n) { return n === "fs" ? leitorNegado : n==="./estrutura-da-conferencia.js" ? require(path.join(RAIZ,"nucleo",n)) : require(n); },
  module: bancoIsolado, __dirname: path.join(RAIZ, "nucleo"), process: process, console: console
});
var erroDoLeitor = null;
try { bancoIsolado.exports.melhoresProdutos(); } catch (e) { erroDoLeitor = e.code; }
conferir("erro de permissão do leitor real não vira base vazia", erroDoLeitor, "EACCES");
var codigoServidor = fs.readFileSync(path.join(RAIZ, "server.js"), "utf8");
var origemFuncao = codigoServidor.match(/function ondeEstaCadaConferencia\(feitas\) \{[\s\S]*?\n\}/)[0];
var localizarComFalha = new Function("require", "lerDataJsDoPainel", "return (" + origemFuncao + ");")(
  function () { return bancoIsolado.exports; }, function () { return null; });
conferir("erro do leitor real chega à lista como histórico desconhecido",
  localizarComFalha([{ id: "MLB6000000001" }])[0].naBase, null);

partesDoServidor().catch(function (e) {
  conferir("a parte do servidor rodou até o fim (" + e.message + ")", false, true);
}).then(function () {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
  console.log("");
  if (erros) {
    console.error(erros + " de " + casos + " conferências falharam — o Histórico afirmaria " +
      "mais do que a busca mediu.");
    process.exit(1);
  }
  console.log("o Histórico diz o que a busca fez · " + casos + " conferências");
  process.exit(0);
});
