"use strict";
var assert = require("assert/strict");
var fs = require("fs");
var os = require("os");
var path = require("path");
var T = require("../nucleo/comissoes-ml.js");
var Conta = require("../nucleo/conta-do-produto.js");
var tarefa = require("./comissao-ml.js");
function executarComFixture(opcoes) {
  var meta = JSON.parse(fs.readFileSync(path.join(opcoes.raiz,"dados","fila","meta-anuncios.json"),"utf8")).itens;
  return tarefa.executar(Object.assign({metadados:meta},opcoes));
}
// Categorias ficticias exercitam caminhos; nao sao fonte de tarifas reais.
var t = T.validaTabela({ versao: 1, data: "2026-10-17",
  fonte: "https://www.mercadolivre.com.br/landing/custos-de-venda/tarifas-de-venda",
  categorias: [{ id: "MLB1", gold_special: 12, gold_pro: 17,
    desconto: { gold_special: 1, gold_pro: 3 } }, { id: "MLB2", gold_special: 14, gold_pro: 19, descendentesConfirmados:["MLB3"] }] });
assert.equal(T.resolver(t,"MLB1","gold_pro",149.99).pct,17);
assert.equal(T.resolver(t,"MLB1","gold_pro",150).pct,14);
assert.equal(T.resolver(t,"MLB1","gold_pro",700).pct,14);
assert.equal(T.resolver(t,"MLB1","gold_pro",700.01).pct,17);
assert.equal(T.resolver(t,"MLB1","gold_special",150).pct,11);
assert.equal(T.resolver(t,"MLB2","gold_special",150).pct,14);
assert.equal(T.resolver(t,"MLB3","gold_pro",100,["MLB2","MLB1"]).pct,19);
assert.equal(T.resolver(t,"MLB1","gold_pro",100,["MLB2"]).pct,17);
assert.equal(T.resolver(t,"MLB3","gold_pro",100,["MLB2"]).porCategoriaPai,true);
assert.equal(T.resolver(t,"MLB3","gold_pro",100),null);
assert.equal(T.resolver(t,"MLB1","desconhecido",100),null);
for (var preco of [18,29,49,78.99,79]) assert.equal(T.resolver(t,"MLB1","gold_pro",preco).pct,17);
assert.match(Conta.rotuloComissao({comissaoPct:17,comissaoOrigem:"tabela-mercadolivre",comissaoData:t.data}),/comissão da tabela do ML \(17\/10\/2026\)/);
assert.match(Conta.rotuloComissao({comissaoPct:null}),/comissão padrão/);
assert.throws(function () { T.validaTabela(Object.assign({},t,{categorias:[{id:"MLB1",gold_special:NaN,gold_pro:17}]})); });
var real = T.validaTabela(JSON.parse(fs.readFileSync(require("../nucleo/config.js").par("comissoes-ml").ARQ_PADRAO,"utf8")));
assert.equal(real.categorias.length >= 403,true);
assert.equal(T.resolver(real,"MLB432998","gold_special",100).pct,12);
assert.equal(T.resolver(real,"MLB432998","gold_pro",150).pct,14);
assert.equal(T.dataColeta("2026-10-18T01:30:00Z"),"2026-10-17");
assert.equal(T.dataColeta("2026-10-18T03:30:00Z"),"2026-10-18");
var capturas = require("./fixtures/comissoes-ml-2026-10-17.json");
capturas.categorias.forEach(function (c) {
  Object.keys(c.testes).forEach(function (chave) {
    var p = chave === "sem_preco" ? 100 : Number(chave);
    var observado = c.testes[chave];
    for (var tipo of ["gold_special","gold_pro"]) {
      var base = tipo === "gold_special" ? observado.classico.percentage_fee : observado.premium.percentage_fee;
      var desconto = tipo === "gold_special" ? c.desconto.desconto_classico_pp : c.desconto.desconto_premium_pp;
      assert.equal(T.resolver(real,c.id,tipo,p).pct,base - (p >= 150 && p <= 700 ? desconto : 0));
    }
  });
});
var herdada = T.resolver(real,"MLB999999999","gold_pro",300,["MLB2528","MLB263532"]);
assert.equal(herdada.pct,null);
assert.equal(herdada.sugestaoPaiPct,14);
assert.match(herdada.aviso,/sem taxa confirmada/);
var reduzida = T.resolver(real,"MLB260685","gold_pro",300);
assert.equal(reduzida.descontoPp,3);
assert.match(reduzida.aviso,/desconto de 3 pontos percentuais/);
assert.match(Conta.rotuloComissao({comissaoPct:reduzida.pct,comissaoTipo:reduzida.listingType,
  comissaoOrigem:reduzida.fonte,comissaoData:reduzida.dataTabela,comissaoAviso:reduzida.aviso}),/Premium.*desconto de 3 pontos percentuais/);
assert.equal(T.resolver(real,"MLB429409","gold_pro",300).pct,17);
assert.equal(T.resolver(real,"MLB999999999","gold_pro",300,["MLB188063"]).pct,null);
assert.equal(T.resolver(real,"MLB999999999","gold_pro",300,["MLB263532"]).pct,null);
assert.equal(herdada.categoriaTabela,"MLB2528");
assert.equal(herdada.porCategoriaPai,true);
var comparar = require("./comparar-comissoes.js").comparar;
assert.equal(comparar(real,{itens:{exemplo:{pct:11.99,categoria:"MLB260685",listingType:"gold_special",precoBase:100}}}).foraDoLimite,0);
assert.equal(comparar(real,{itens:{exemplo:{pct:10,categoria:"MLB260685",listingType:"gold_special",precoBase:100}}}).foraDoLimite,1);
var Coletor = require("./coletar-comissoes.js");
var respostaOficial = require("./fixtures/comissao-resposta-oficial.json").resposta;
assert.deepEqual(Coletor.taxasDaResposta(respostaOficial),{gold_special:12,gold_pro:17});
var tarifaNova = JSON.parse(JSON.stringify(respostaOficial)); tarifaNova[0].sale_fee_details.fixed_fee=1;
assert.throws(function () { Coletor.taxasDaResposta(tarifaNova); });
assert.deepEqual(Coletor.lerLinhas("Ferramentas",[["Categoria","Desconto em Premium","Desconto em Clássica"],["Ferramentas > Corte","3pp","1pp"]]),
  [{l1:"Ferramentas",categoria:"Ferramentas > Corte",desconto_premium_pp:3,desconto_classico_pp:1}]);
assert.throws(function () { Coletor.lerLinhas("Ferramentas",[["Corte","formato alterado","1pp"]]); });
assert.throws(function () { Coletor.lerLinhas("Ferramentas",[["Corte","3pp","1pp","coluna nova"]]); });

(async function () {
  var pedidosPagina=0, paginasFechadas=0, desconexoes=0;
  var paginaFake={on:function(){},goto:async function(){pedidosPagina++;return{ok:function(){return false;},status:function(){return 403;}};},close:async function(){paginasFechadas++;}};
  var contextosNovos=0, contextosFechados=0;
  var browserFake={contexts:function(){throw new Error("Nao herdar sessao compartilhada");},newContext:async function(){contextosNovos++;return{newPage:async function(){return paginaFake;},close:async function(){contextosFechados++;}};},close:async function(){desconexoes++;}};
  await assert.rejects(function(){return Coletor.coletar(t,{cdp:"http://teste-local",chromium:{connectOverCDP:async function(){return browserFake;}}});},/403/);
  assert.equal(pedidosPagina,1);
  assert.equal(paginasFechadas,1);
  assert.equal(desconexoes,1);
  assert.equal(contextosNovos,1);
  assert.equal(contextosFechados,1);
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(),"comissoes-ml-"));
  function gravar(nome,obj) { fs.writeFileSync(path.join(tmp,"dados","fila",nome),JSON.stringify(obj)); }
  try {
    fs.mkdirSync(path.join(tmp,"config"));
    fs.mkdirSync(path.join(tmp,"dados","fila"),{recursive:true});
    fs.writeFileSync(require("../nucleo/config.js").naRaiz(tmp).TABELA_COMISSOES,JSON.stringify(t));
    gravar("meli.json",{produtos:[{id:"exato",menorPreco:100},{id:"pai",menorPreco:100},{id:"fora",menorPreco:100}]});
    gravar("meta-anuncios.json",{itens:{exato:{categoria:"MLB1",tipo:"gold_pro"},pai:{categoria:"MLB3",tipo:"gold_special",pais:["MLB2"]},fora:{categoria:"MLB4",tipo:"gold_pro"}}});
    var out = await executarComFixture({raiz:tmp,semRede:true});
    assert.equal(out.itens.exato.pct,17);
    assert.equal(out.itens.pai.pct,14);
    assert.equal(out.itens.fora.pct,null);
    assert.match(out.itens.fora.aviso,/padrão/);
    gravar("meta-anuncios.json",{itens:{exato:{categoria:"MLB1",tipo:"gold_pro"},pai:{categoria:"MLB4",tipo:"gold_special",pais:["MLB2"]}}});
    out = await executarComFixture({raiz:tmp,semRede:true});
    assert.equal(out.itens.pai.pct,null);
    assert.match(out.itens.pai.aviso,/Categoria-pai sugere 14%/);
    assert.equal(out.padroes,2);
    fs.writeFileSync(require("../nucleo/config.js").naRaiz(tmp).TABELA_COMISSOES,"JSON quebrado");
    out = await executarComFixture({raiz:tmp,semRede:true});
    assert.equal(out.padroes,3);
    assert.equal(out.itens.exato.pct,null); // nao reaproveita taxa da rodada antiga
    fs.writeFileSync(require("../nucleo/config.js").naRaiz(tmp).TABELA_COMISSOES,JSON.stringify(t));
    gravar("meli.json",{produtos:[{id:"fora",menorPreco:100},{id:"outra",menorPreco:100}]});
    gravar("meta-anuncios.json",{itens:{fora:{categoria:"MLB4",tipo:"gold_pro"},outra:{categoria:"MLB5",tipo:"gold_pro"}}});
    var pedidos = 0;
    out = await executarComFixture({raiz:tmp,fetch:async function () { pedidos++; return {ok:false,status:403}; }});
    assert.equal(pedidos,1); // primeiro 403 encerra as chamadas publicas
    assert.equal(out.padroes,2);
    assert.equal(out.bloqueado,403);
    assert.match(out.itens.fora.aviso,/ML não permitiu/);
    gravar("meta-anuncios.json",{itens:{}});
    out = await executarComFixture({raiz:tmp,pulse:{conectar:async function () { throw new Error("sessao expirada"); }}});
    assert.match(out.itens.fora.aviso,/Não foi possível obter/);
    assert.equal(out.itens.fora.pct,null);
    // Duas buscas do mesmo anuncio: tipo e categoria sao renovados, mesmo
    // com snapshot anterior em disco. Falha posterior nao reaproveita taxa.
    gravar("meli.json",{produtos:[{id:"exato",menorPreco:100}]});
    var consultasMeta=0;
    var pulseAtual={conectar:async function(){},consultar:async function(){
      consultasMeta++; return [{id:"exato",categoryId:"MLB1",listingType:consultasMeta===1?"gold_special":"gold_pro"}];
    }};
    out=await tarefa.executar({raiz:tmp,pulse:pulseAtual});
    assert.equal(out.itens.exato.pct,12);
    out=await tarefa.executar({raiz:tmp,pulse:pulseAtual});
    assert.equal(out.itens.exato.pct,17);
    assert.equal(consultasMeta,2);
    out=await tarefa.executar({raiz:tmp,pulse:{conectar:async function(){throw new Error("fora");}}});
    assert.equal(out.itens.exato.pct,null);
    // Origem e desconto atravessam gravacao real da base e relatorio real.
    var cp = require("child_process"), raizRepo = path.join(__dirname,"..");
    fs.cpSync(path.join(raizRepo,"nucleo"),path.join(tmp,"nucleo"),{recursive:true});
    for (var f of fs.readdirSync(path.join(raizRepo,"config"))) if (f.endsWith(".padrao.json"))
      fs.copyFileSync(path.join(raizRepo,"config",f),path.join(tmp,"config",f));
    var dadosRotulo={pedido:"fixture-comissao",consulta:"Produto inventado",achados:[{
      id:"MLB000001",nome:"Produto inventado",categoria:"Fixture",imagem:"",
      venda:{preco:300,comissaoPct:reduzida.pct,comissaoOrigem:reduzida.fonte,
        comissaoTipo:reduzida.listingType,comissaoData:reduzida.dataTabela,comissaoAviso:reduzida.aviso},
      custo:{fornecedores:[{nome:"Fixture",valor:10,custoEfetivo:10,moqUn:1,moqValor:1}]}}]};
    var arqBanco=path.join(raizRepo,"nucleo","banco.js");
    var registros=JSON.parse(cp.execFileSync(process.execPath,["-e",
      "const b=require(process.argv[1]),d=JSON.parse(process.argv[2]);const r=b.salvarBusca(d);console.log(JSON.stringify(b.produtosDaBusca(r.quando)));",
      arqBanco,JSON.stringify(dadosRotulo)],{encoding:"utf8",env:Object.assign({},process.env,{JOOM_BASE_DIR:path.join(tmp,"base-isolada")})}));
    assert.match(Conta.rotuloComissao(registros[0]),/Premium.*desconto de 3 pontos percentuais/);
    fs.writeFileSync(path.join(tmp,"data.js"),"window.JOOM_DATA = "+JSON.stringify(dadosRotulo));
    cp.execFileSync(process.execPath,[path.join(raizRepo,"scripts","relatorio-final.js"),"--raiz",tmp,"--sem-pdf"],{stdio:"pipe"});
    var htmlRotulo=fs.readFileSync(path.join(tmp,"dados","relatorio-final","relatorio.html"),"utf8");
    assert.match(htmlRotulo,/Premium/);
    assert.match(htmlRotulo,/desconto de 3 pontos percentuais/);
    // Reparo historico nao transfere desconto calculado para outro preco.
    fs.mkdirSync(path.join(tmp,"scripts"),{recursive:true});
    fs.copyFileSync(path.join(raizRepo,"scripts","reparar-base.js"),path.join(tmp,"scripts","reparar-base.js"));
    fs.mkdirSync(path.join(tmp,"dados","base"),{recursive:true});
    gravar("comissoes.json",{itens:{MLB000001:Object.assign({},reduzida,{precoBase:300})}});
    var arquivoHistorico=path.join(tmp,"dados","base","produtos.jsonl");
    for (var precoHistorico of [140,300]) {
      fs.writeFileSync(arquivoHistorico,JSON.stringify({id:"MLB000001",precoVenda:precoHistorico,comissaoPct:null})+"\n");
      cp.execFileSync(process.execPath,[path.join(tmp,"scripts","reparar-base.js"),"--aplicar"],{stdio:"pipe"});
      var reparado=JSON.parse(fs.readFileSync(arquivoHistorico,"utf8").trim());
      assert.equal(reparado.comissaoPct,precoHistorico===300?14:null);
      if(precoHistorico===300) assert.match(Conta.rotuloComissao(reparado),/Premium.*desconto de 3 pontos percentuais/);
    }
    gravar("meli.json",{});
    await executarComFixture({raiz:tmp,semRede:true});
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp,"dados","fila","comissoes.json"),"utf8")).itens,{});
    fs.writeFileSync(path.join(tmp,"dados","fila","meli.json"),"JSON quebrado");
    await assert.rejects(function(){return tarefa.executar({raiz:tmp,semRede:true});},/node scripts\/buscar.js/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp,"dados","fila","comissoes.json"),"utf8")).itens,{});
    fs.unlinkSync(path.join(tmp,"dados","fila","meli.json"));
    await assert.rejects(function(){return tarefa.executar({raiz:tmp,semRede:true});},/Faça uma busca pelo painel/);
    // O preparador real do instalador aceita o padrao e preserva a copia local.
    var pacote = path.join(tmp,"pacote"), cliente = path.join(tmp,"cliente");
    var referenciaPacote = require("../nucleo/config.js").naRaiz(path.join(pacote,"app")).par("comissoes-ml");
    fs.mkdirSync(path.dirname(referenciaPacote.ARQ_PADRAO),{recursive:true});
    fs.writeFileSync(referenciaPacote.ARQ_PADRAO,JSON.stringify(t));
    var caminhoManifesto = path.relative(path.join(pacote,"app"),referenciaPacote.ARQ_PADRAO).split(path.sep).join("/");
    fs.writeFileSync(path.join(pacote,"manifesto.json"),JSON.stringify([caminhoManifesto]));
    var preparar = require("../nucleo/instalacao-portatil.js").preparar;
    preparar(pacote,cliente);
    var referenciaCliente = require("../nucleo/config.js").naRaiz(cliente).par("comissoes-ml");
    assert.equal(T.validaTabela(referenciaCliente.ler()).categorias[0].gold_pro,17);
    referenciaCliente.garantir();
    var atualizada = JSON.parse(JSON.stringify(t)); atualizada.categorias[0].gold_pro=16; atualizada.data="2026-10-18";
    referenciaCliente.gravar(atualizada);
    preparar(pacote,cliente);
    assert.equal(T.lerReferencia(referenciaCliente).tabela.categorias[0].gold_pro,16);
    var releaseNova = JSON.parse(JSON.stringify(t)); releaseNova.data="2026-10-19";releaseNova.categorias[0].gold_pro=18;
    fs.writeFileSync(referenciaPacote.ARQ_PADRAO,JSON.stringify(releaseNova));
    preparar(pacote,cliente);
    assert.equal(T.lerReferencia(referenciaCliente).tabela.categorias[0].gold_pro,18);
    assert.equal(JSON.parse(fs.readFileSync(referenciaCliente.ARQ,"utf8")).categorias[0].gold_pro,16);
    assert.equal(T.selecionar(t,JSON.parse(JSON.stringify(t))),t);
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
  console.log("Comissoes: categoria exata, pai, ausencia, fronteiras e falha sem taxa antiga: OK");
})().catch(function(e) { console.error(e);process.exitCode=1; });
