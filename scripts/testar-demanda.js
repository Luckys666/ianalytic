/* Provas offline com transporte sintetico e montagem isolada. Nenhuma conta/rede. */
var assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm"), cp = require("child_process");
var RAIZ = path.join(__dirname, ".."), D = require("../nucleo/demanda.js");
var V = require("./visitas.js"), A = require("./avaliacoes.js");
var BASE = fs.mkdtempSync(path.join(require("os").tmpdir(),"ianalytic-demanda-"));
var PASTA = path.join(BASE,"fixtures");
fs.mkdirSync(PASTA,{recursive:true});
process.on("exit", function () {
  const tmp = path.resolve(require("os").tmpdir());
  if (path.dirname(path.resolve(BASE)) !== tmp || !path.basename(BASE).startsWith("ianalytic-demanda-")) throw Error("pasta temporaria inesperada");
  fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

global.fetch = function () { throw new Error("Rede proibida neste teste offline"); };
var casos = [];
function teste(nome, fn) { fn(); casos.push(nome); console.log("ok " + nome); }
function igual(a,b) { assert.deepStrictEqual(JSON.parse(JSON.stringify(a)),b); }
var QUANDO = "2026-10-13T05:00:00Z", CTX = {pedido:"sintetico",geradoEm:"2026-10-13T04:00:00Z"};
function m(v,estado,motivo) { return {valor:v,estado:estado || "medida",motivo:motivo || null,pedido:CTX.pedido,quando:QUANDO,fonte:"mercado_livre",escopo:"desconhecido"}; }
function resposta(status,body) { return {ok:status===200,status:status,json:async function() { return body; }}; }
function api(rota,disponivel) { return {disponivel:function() { return disponivel!==false; },chamar:rota,dormir:async function(){}}; }
function grava(p,obj) { fs.mkdirSync(path.dirname(p),{recursive:true}); fs.writeFileSync(p,JSON.stringify(obj,null,2),"utf8"); }
function sandbox(nome, extras) {
  var ctx = {require:require,module:{exports:{}},__dirname:__dirname,console:{log:function(){},warn:function(){},error:function(){}},
    process:{env:{},argv:["node",nome],execPath:process.execPath,pid:process.pid,exit:function(c) { throw new Error("exit " + c); }},
    setTimeout:function(fn){fn();},URLSearchParams:URLSearchParams,AbortSignal:AbortSignal,fetch:global.fetch};
  Object.assign(ctx,extras || {});
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname,nome),"utf8"),ctx,{filename:nome});
  return ctx;
}
async function main() {
  teste("Node e browser compartilham contrato",function() {
    var browser={window:{}}; vm.runInNewContext(fs.readFileSync(path.join(RAIZ,"nucleo","demanda.js"),"utf8"),browser);
    igual(Object.keys(browser.window.Demanda),["dataMedicao","rotulo","normalizar","doEnvelope","agregar","decidirCorte","resumir"]);
    igual(browser.window.Demanda.normalizar(m(0)),JSON.parse(JSON.stringify(D.normalizar(m(0)))));
  });
  teste("data da medicao usa o dia local perto da meia-noite",function(){igual(D.dataMedicao(new Date(2026,9,16,22,30).toISOString()),"16/10/2026");});
  teste("200 zero e indisponibilidade explicita prevalecem",function() {
    igual(D.decidirCorte(D.normalizar(m(0)),150),{aprovacao:"reprovada",aplicarCorte:true});
    igual(D.normalizar(m(99,"indisponivel","403")).valor,null);
    igual(D.normalizar(m(NaN)).valor,null);
    igual(D.doEnvelope({pedido:CTX.pedido,geradoEm:QUANDO,itens:{X:{visitas30d:99}},estados:{X:m(null,"indisponivel","403")}},"X","visitas30d",CTX).valor,null);
  });
  teste("stale pedido/tempo e legacy sem provenance nao aprovam",function() {
    [Object.assign(m(900),{pedido:"anterior"}),Object.assign(m(900),{quando:"2026-10-12T00:00:00Z"})].forEach(function(x) { var n=D.normalizar(x,CTX); igual(n.estado,"stale"); igual(n.valor,null); });
    igual(D.doEnvelope({itens:{X:{visitas30d:900}}},"X","visitas30d",CTX).estado,"stale");
    igual(D.doEnvelope({itens:{X:{visitas30d:900}}},"X","visitas30d").valor,null);
    igual(D.decidirCorte(900,150).aprovacao,"pendente");
  });
  teste("misto representa piso; parcial abaixo nao corta",function() {
    var parcial=D.agregar([m(70),m(null,"indisponivel","403")]);
    igual([parcial.estado,parcial.valor,parcial.cobertura],["parcial",70,{medidos:1,total:2}]);
    igual(D.decidirCorte(parcial,150),{aprovacao:"pendente",aplicarCorte:false});
    parcial=D.agregar([m(170),m(null,"indisponivel","403")]); igual(D.decidirCorte(parcial,150).aprovacao,"comprovada");
  });
  teste("403 de terceiros nao altera medicao explicita propria",function() {
    var own=Object.assign(m(300),{escopo:"proprio"}),third=Object.assign(m(null,"indisponivel","403"),{escopo:"terceiros"});
    igual(D.normalizar(own).estado,"medida");igual(D.normalizar(third).escopo,"terceiros");
    igual(D.agregar([own,third]).escopo,"misto");igual(D.decidirCorte(own,150).aprovacao,"comprovada");
  });
  var fila={pedido:CTX.pedido,produtos:[{id:"OWN"},{id:"THIRD"},{id:"ZERO"},{id:"RATE"},{id:"SLOW"},{id:"INVALID"}]};
  var coleta=await V.coletar(fila,{},api(async function(url) {
    var id=(url.match(/\/items\/([^/]+)/) || [])[1];
    if (url.indexOf("?ids=")>=0) return resposta(429,{});
    if(id==="THIRD") return resposta(403,{});
    if(id==="RATE") return resposta(429,{});
    if(id==="SLOW") { var e=new Error("synthetic timeout"); e.name="TimeoutError"; throw e; }
    if(id==="INVALID") return resposta(200,{});
    return resposta(200,{results:id==="ZERO" ? [] : [{date:"2026-10-12",total:300}]});
  }),QUANDO);
  grava(path.join(PASTA,"visitas-mistas.json"),coleta);
  teste("coletor visitas 200/zero/403/429/timeout/invalido sem interromper",function() {
    igual(Object.keys(coleta.itens),["OWN","ZERO"]);
    igual(coleta.itens.ZERO.visitas30d,0);
    igual(coleta.estados.OWN.estado,"medida"); igual(coleta.estados.THIRD.motivo,"403");
    igual(coleta.estados.RATE.motivo,"429"); igual(coleta.estados.SLOW.motivo,"timeout");
    igual(coleta.estados.INVALID.motivo,"resposta_invalida");
    igual(coleta.estados.OWN.componentes.visitasTotal.valor,null);
    igual(coleta.estados.OWN.componentes.visitasTotal.motivo,"429");
    igual(coleta.estados.THIRD.escopo,"desconhecido");
  });
  var recuperada=await V.coletar({pedido:CTX.pedido,produtos:[{id:"THIRD"}]},{},api(async function(url) { return resposta(200,url.indexOf("?ids=")>=0 ? {THIRD:0} : {results:[]}); }),QUANDO);
  teste("recuperacao substitui falha e preserva zero",function() { igual(recuperada.erros,{}); igual(recuperada.estados.THIRD.motivo,null); igual(recuperada.itens.THIRD.visitas30d,0); });
  var semConta=await V.coletar(fila,{},api(async function() { throw new Error("nao deveria consultar"); },false),QUANDO);
  teste("sem conta publica estado atual sem chamadas",function() { igual(Object.keys(semConta.itens).length,0); igual(semConta.estados.OWN.motivo,"sem_conta"); });
  var paginas=0;
  var av=await A.coletar({pedido:CTX.pedido,produtos:[{id:"PART"},{id:"ZERO"},{id:"NO"}]},{},api(async function(url) {
    if(url.indexOf("/NO?")>=0) return resposta(403,{});
    if(url.indexOf("/ZERO?")>=0) return resposta(200,{paging:{total:0},reviews:[]});
    if(paginas++) { var e=new Error("timeout sintetico"); e.name="TimeoutError"; throw e; }
    return resposta(200,{paging:{total:100,total_pageable:100},rating_average:4,reviews:Array.from({length:50},function(){return {date_created:"2026-10-12"};})});
  }),QUANDO);
  grava(path.join(PASTA,"avaliacoes-parciais.json"),av);
  teste("avaliacoes resumo valido e paginacao parcial por timeout",function() { igual(av.itens.PART.total,100); igual(av.estados.PART.estado,"medida"); igual(av.estados.PART.componentes.serie.estado,"parcial"); igual(av.estados.PART.componentes.serie.motivo,"timeout"); igual(av.estados.PART.componentes.serie.cobertura,{medidos:50,total:100}); igual(av.itens.ZERO.total,0); igual(av.estados.NO.valor,null); });
  var pulseApi={conectar:async function(){},consultar:async function(q) {
    if(q.dimensions[0]==="MlbProductsSortedByItemId.id") return [{id:"PULSE",reviewsCount:10,reviewsRating:4},{id:"MISSING",reviewsCount:null}];
    return [{date:"2026-08-30",reviewsCount:5},{date:"2026-09-30",reviewsCount:10}];
  }};
  var pulse=sandbox("avaliacoes-pulse.js",{require:function(n) { if(n==="./mercado-joompulse.js") return pulseApi; if(n==="../nucleo/demanda.js") return D; return require(n); }});
  var ap=await pulse.module.exports.main({pulse:pulseApi,fila:{pedido:CTX.pedido,produtos:[{id:"PULSE"},{id:"MISSING"}]},quando:QUANDO,semGravar:true});
  teste("Pulse proveniencia propria; ausencia e distribuicao nao viram zero",function() { igual(ap.estados.PULSE.fonte,"joom_pulse"); igual(ap.pedido,CTX.pedido); igual(ap.itens.PULSE.total,10); igual(ap.itens.PULSE.estrelas,null); igual(ap.estados.MISSING.valor,null); igual(ap.itens.PULSE.porMes,{"2026-09":5}); });
  var pulseQueda={conectar:async function(){},consultar:async function(q){return q.dimensions[0]==="MlbProductsSortedByItemId.id" ? [{id:"PULSE",reviewsCount:10}] : [{date:"2026-08-30",reviewsCount:20},{date:"2026-09-30",reviewsCount:10}];}};
  var aq=await pulse.module.exports.main({pulse:pulseQueda,fila:{pedido:CTX.pedido,produtos:[{id:"PULSE"}]},quando:QUANDO,semGravar:true});
  teste("Pulse acumulado incoerente nao fabrica mes com zero",function(){igual(aq.estados.PULSE.componentes.serie.valor,null);igual(aq.estados.PULSE.componentes.serie.motivo,"resposta_invalida");igual(aq.itens.PULSE.total,10);});
  var pulseFalha={conectar:async function(){},consultar:async function(q){if(q.dimensions[0]==="MlbProductsSortedByItemId.id")return [{id:"PULSE",reviewsCount:10}];var e=new Error("timeout sintetico");e.name="TimeoutError";throw e;}};
  var af=await pulse.module.exports.main({pulse:pulseFalha,fila:{pedido:CTX.pedido,produtos:[{id:"PULSE"}]},quando:QUANDO,semGravar:true});
  teste("Pulse falha da serie preserva total de outra fonte",function(){igual(af.estados.PULSE.estado,"medida");igual(af.estados.PULSE.componentes.serie.motivo,"timeout");igual(af.itens.PULSE.total,10);});
  // Transporte público: 401/403 não tentam obter credenciais.
  var status=[403,401,429,200], chamadas=0;
  var publico=sandbox("../nucleo/ml-publico.js",{fetch:async function(url,opts){
    assert.ok(!opts.headers); chamadas++; return resposta(status.shift(),{});
  }});
  publico.dormir=async function(){};
  await publico.module.exports.chamar("/synthetic");
  await publico.module.exports.chamar("/synthetic");
  teste("401 e 403 públicos não renovam conta",function(){igual(chamadas,2);});
  await publico.module.exports.chamar("/synthetic-rate");
  teste("429 público repete uma vez",function(){igual(chamadas,4);});
  // Executa montar-data inteiro num filesystem sintetico dentro da pasta ignorada.
  function montar(envelope,ref,ativo,semAvalRef) {
    var r=path.join(PASTA,"montagem-"+casos.length); fs.mkdirSync(path.join(r,"scripts"),{recursive:true});
    var ids=["MLB9000000001","MLB9000000002","MLB9000000003"];
    var f={pedido:CTX.pedido,geradoEm:CTX.geradoEm,palavraChave:"sintetico",produtos:ids.map(function(id){return {id:id,menorPreco:200,precoAlvo:200};})};
    grava(path.join(r,"dados","fila","meli.json"),f);
    grava(path.join(r,"dados","fila","escolhas.json"),{produtos:ids.map(function(id){return {id:id,nome:"Produto sintetico",fornecedores:[{indice:0,valor:20,moqUn:1,moqValor:20},{indice:1,valor:10,moqUn:1,moqValor:10}]};}),semCusto:[]});
    grava(path.join(r,"dados","fila","referencias.json"),ref || {});
    grava(path.join(r,"dados","fila","visitas.json"),envelope);
    var avalIds=ids.concat(semAvalRef ? [] : ["REF"]),itensAval={};avalIds.forEach(function(id){itensAval[id]={total:10,media:4,porMes:{"2026-09":2},estrelas:null,fonte:"joompulse"};});
    grava(path.join(r,"dados","fila","avaliacoes.json"),{pedido:CTX.pedido,quando:QUANDO,fonte:"joompulse",itens:itensAval});
    ids.forEach(function(id){grava(path.join(r,"dados","resultados",id+".json"),{candidatos:[{url:"/synthetic/first",visaoMatch:true,preco:20},{url:"/synthetic/second",visaoMatch:true,preco:10}]});});
    if(ativo) grava(path.join(r,"dados","pedidos","ULTIMO.json"),{id:ativo});
    var scope=sandbox("montar-data.js",{__dirname:path.join(r,"scripts"),require:function(n) {
      if(n==="child_process") return {execFileSync:function(){throw new Error("spawn proibido offline");}};
      if(n==="../nucleo/links.js") return {joompro:function(u){return u;},resumoRateio:function(){return {};},degradado:function(){return false;}};
      if(n==="../nucleo/regras.js") return {numero:function(a,b,v){return v;},booleano:function(){return true;},querVisao:function(){return true;}};
      if(n==="../nucleo/custos.js") return {lerCustos:function(){return {};},lerPesos:function(){return {};},lerPesosInformados:function(){return {};}};
      if(n.indexOf("../nucleo/")===0) return require(path.join(RAIZ,n.slice(3)));
      return require(n);
    }});
    return scope.payload;
  }
  var envi={pedido:CTX.pedido,geradoEm:QUANDO,janelaDias:150,itens:{},estados:{}};
  envi.itens.MLB9000000001={visitas30d:0,porDia:{}};envi.estados.MLB9000000001=m(0);
  envi.estados.MLB9000000002=m(null,"indisponivel","403");
  envi.itens.MLB9000000003={visitas30d:300,porDia:{"2026-10-12":300}};envi.estados.MLB9000000003=m(300);
  var montada=montar(envi);
  teste("montagem real corta zero e conserva desconhecido sem aprovar",function() {
    igual(montada.ocultadosPoucaVisita,1);igual(montada.achados.map(function(a){return a.id;}),["MLB9000000002","MLB9000000003"]);
    igual(montada.achados[0].venda.demanda.aprovacao,"pendente");igual(montada.achados[0].venda.visitas30d,null);
    igual(montada.achados[1].custo.fornecedores.map(function(f){return f.valor;}),[20,10]);
    igual(montada.achados[1].venda.demanda.avaliacoesEstado.fonte,"joom_pulse");
  });
  var refs={MLB9000000003:[{id:"REF",imagem:""}]};
  var parcialMontada=montar(envi,refs);
  teste("referencia conserva visitas medidas e proveniencia",function() {
    var comRef=JSON.parse(JSON.stringify(envi));comRef.itens.REF={visitas30d:420,porDia:{}};comRef.estados.REF=m(420);
    var rf=montar(comRef,refs).achados[1].venda.referencias[0];
    igual(D.normalizar(rf.visitasEstado,CTX).valor,420);igual(rf.visitasEstado.estado,"medida");
  });
  teste("catalogo avaliacoes nao duplica; visitas parciais nao ganham score pleno",function() {
    var a=parcialMontada.achados[1];igual(a.venda.demanda.avaliacoesTotal,10);igual(a.venda.demanda.avaliacoesEstado.valor,10);igual(a.venda.indice.valor,null);igual(a.venda.demanda.visitasEstado.estado,"parcial");
  });
  teste("avaliacoes do catalogo nao exigem consultar cada irmao",function(){var a=montar(envi,refs,null,true).achados[1].venda.demanda;igual(a.avaliacoesTotal,10);igual(a.avaliacoesEstado.estado,"medida");igual(a.avaliacoesEstado.cobertura,{medidos:1,total:1});});
  var velha=montar(Object.assign({},envi,{pedido:"anterior"}));
  teste("montagem antiga nao fornece visitas nem corta",function(){igual(velha.ocultadosPoucaVisita,0);igual(velha.achados[2].venda.visitas30d,null);igual(velha.achados[2].venda.demanda.visitasEstado.estado,"stale");});
  teste("fila antiga nao se republica sob pedido novo",function(){assert.throws(function(){montar(envi,null,"novo");},/exit 1/);});
  // Caminho padrão usado pela busca e pelos comandos avulsos: nenhuma chamada ML.
  var chamadasFechadas=0, fetchAnterior=global.fetch;
  global.fetch=async function(){chamadasFechadas++;throw Error("rota fechada não deve ser consultada");};
  var semVisitas,semReviews;
  try {
    semVisitas=await V.coletar({pedido:CTX.pedido,produtos:[{id:"SEM"}]},{SEM:[{id:"REF"}]});
    semReviews=await A.coletar({pedido:CTX.pedido,produtos:[{id:"SEM"}]},{SEM:[{id:"REF"}]});
  } finally { global.fetch=fetchAnterior; }
  teste("coletores padrão não chamam rede e não inventam zero",function(){
    igual(chamadasFechadas,0);
    for (var env of [semVisitas,semReviews]) for (var id of ["SEM","REF"]) {
      igual(env.estados[id].valor,null);igual(env.estados[id].estado,"indisponivel");
      igual(env.estados[id].motivo,"nao_informado_ml");
      igual(D.rotulo("motivo",env.estados[id].motivo,"mercado_livre"),"o Mercado Livre não informa mais este dado");
    }
  });
  // Pre-analise em VM com configuracao inteiramente inventada, sem config local.
  var cfg={demanda:{visitasDiaVendeTodoDia:100,avaliacoesMesAtivo:10,notaBoa:4,notaMinima:3},pesosPotencial:{demanda:1,oportunidade:1},pulse:{pesos:{visitas:0.5,avaliacoes:0.5}},ficha:{}};
  var pre=sandbox("pre-analise.js",{require:function(n) {
    if(n==="../nucleo/config.js") return {par:function(){return {garantir:function(){},ler:function(){return cfg;}};}};
    if(n==="../nucleo/ml-publico") return api(async function(){throw new Error("sem rede");},false);
    if(n==="../nucleo/demanda.js")return D;if(n==="./visitas.js")return V;return require(n);
  }});
  pre.contextoDemanda=CTX;
  var demanda=pre.module.exports.medirDemanda("MLB9000000003",["REF"],envi,null);
  teste("pre-analise parcial/403 nao inventa score/vendeTodoDia",function(){igual(demanda.score,null);igual(demanda.vendeTodoDia,false);igual(demanda.visitasEstado.estado,"parcial");});
  var stale=pre.module.exports.medirDemanda("MLB9000000003",[],Object.assign({},envi,{pedido:"velha"}),null);
  teste("pre-analise stale excluida do score",function(){igual(stale.visitas30dProduto,null);igual(stale.score,null);});
  var zero=pre.module.exports.medirDemanda("MLB9000000001",[],envi,null);
  teste("pre-analise zero observado preservado",function(){igual(zero.visitas30dProduto,0);igual(zero.score,0);});
  teste("oportunidade isolada nao inventa potencial de demanda",function(){igual(pre.module.exports.potencialDe({demanda:null,oportunidade:100}),null);});
  var pulseParcial=pre.module.exports.medirPulse(demanda,{score:100},null,null,100);
  teste("indice parcial nao participa como indice confirmado",function(){igual(pulseParcial.indice,null);igual(pulseParcial.aprovacao,"pendente");});
  var serieParcial=pre.module.exports.medirDemanda("PART",[],{pedido:CTX.pedido,geradoEm:QUANDO,itens:{PART:{visitas30d:300,porDia:{}}}},av);
  teste("velocidade de avaliacoes paginada parcialmente nao vira score completo",function(){igual(serieParcial.avaliacoesMes,null);igual(serieParcial.totalAvaliacoes,100);});
  // Pré-análise inteira: descrição pública bloqueada não vira nota de qualidade.
  var preRaiz = path.join(PASTA,"pre-publica");
  fs.mkdirSync(path.join(preRaiz,"scripts"),{recursive:true});
  fs.mkdirSync(path.join(preRaiz,"config"));
  fs.readdirSync(path.join(RAIZ,"config")).filter(function(f){return f.endsWith(".padrao.json");}).forEach(function(f){fs.copyFileSync(path.join(RAIZ,"config",f),path.join(preRaiz,"config",f));});
  var apiPre = api(async function(rota) {
    if (rota.endsWith("/description")) return resposta(403,{});
    if (rota.startsWith("/items/") && !rota.includes("/visits")) return resposta(200,{title:"Produto sintetico com descricao bloqueada",price:100,category_id:"MLB1",attributes:[]});
    return resposta(200,[]);
  });
  var integral=sandbox("pre-analise.js",{__dirname:path.join(preRaiz,"scripts"),
    process:{argv:["node","pre-analise.js","MLB99900001"],env:{},exit:function(c){throw Error("exit "+c);}},
    require:function(n){
      if(n==="../nucleo/config.js")return require("../nucleo/config.js").naRaiz(preRaiz);
      if(n==="../nucleo/ml-publico")return apiPre;
      if(n==="../nucleo/demanda.js")return D;
      if(n==="./visitas.js")return V;
      return require(n);
    },fetch:async function(){return resposta(200,{suggested_queries:[]});}});
  await integral.module.exports.main();
  var preSaida=JSON.parse(fs.readFileSync(path.join(preRaiz,"dados/pre-analise/ultimo.json"),"utf8"));
  teste("descricao403 fica pendente no JSON e no relatorio sem jargao",function(){
    igual(preSaida.anuncios[0].qualidade.score,null);igual(preSaida.anuncios[0].qualidade.pendente,true);
    igual(preSaida.anuncios[0].scores.potencial,null);igual(preSaida.anuncios[0].pulse.indice,null);
    assert(preSaida.falhasPublicas.some(function(f){return f.rota.endsWith("/description") && f.motivo===403;}));
    var rel=fs.readFileSync(path.join(preRaiz,"dados/pre-analise/relatorio.html"),"utf8");
    assert(rel.includes("a nota de qualidade fica pendente"));assert(!rel.includes("análise rápida só com MCP + API"));assert(!rel.includes("/items/MLB99900001/description (403)"));
  });
  // Orquestrador invalida arquivo anterior antes de tentativa interrompida.
  var fdir=path.join(PASTA,"invalida");grava(path.join(fdir,"meli.json"),{pedido:CTX.pedido,produtos:[{id:"X"}]});
  grava(path.join(fdir,"visitas.json"),{pedido:"velha",itens:{X:{visitas30d:900}}});
  fs.writeFileSync(path.join(fdir,"referencias.json"), "\uFEFF" + JSON.stringify({X:[{id:"REF-BOM"}]}));
  var etapas=[];
  var orch=sandbox("demanda-ml.js",{process:{env:{JOOM_DEMANDA_DIR:fdir},argv:[],execPath:process.execPath},require:function(n){if(n==="child_process")return {execFileSync:function(bin,args){if(path.basename(args[0])==="etapa.js")etapas.push(args);else throw Error("falha sintetica sem rede");}};if(n==="../nucleo/demanda.js")return D;if(n==="./visitas.js")return V;return require(n);}});
  orch.module.exports.invalidar("visitas.js","erro_rede");
  teste("tentativa interrompida substitui arquivo antigo por estado atual",function(){var x=JSON.parse(fs.readFileSync(path.join(fdir,"visitas.json"),"utf8"));igual(x.pedido,CTX.pedido);igual(x.itens,{});igual(x.estados.X.valor,null);});
  teste("referencias com BOM conservam estado de falha",function(){var x=JSON.parse(fs.readFileSync(path.join(fdir,"visitas.json"),"utf8"));igual(x.estados["REF-BOM"].estado,"indisponivel");});
  orch.module.exports.medir(function(){});
  teste("etapa venda encerra mesmo com metricas indisponiveis",function(){igual(etapas.length,1);igual(etapas[0][1],"venda");assert(etapas[0][2].includes("pendentes"));});
  // Lote real com espiao offline e payload antigo, sem fila/base/data reais.
  var ld=path.join(PASTA,"lote"),lf=path.join(ld,"fila.json"),ldata=path.join(ld,"data.js"),spy=path.join(ld,"espia.js");
  grava(lf,{lote:"sintetico",itens:[{termo:"novo",estado:"pendente"}]});
  fs.writeFileSync(ldata,'window.JOOM_DATA = {"consulta":"antigo","achados":[]};');
  fs.writeFileSync(spy,'process.exit(0);');
  cp.execFileSync(process.execPath,[path.join(__dirname,"busca-lote.js"),"--rodar"],{encoding:"utf8",stdio:"pipe",env:Object.assign({},process.env,{JOOM_LOTE_FILA:lf,JOOM_LOTE_BUSCA:spy,JOOM_LOTE_DATA:ldata,JOOM_BASE_DIR:path.join(ld,"base")})});
  teste("lote nao arquiva payload de termo anterior",function(){igual(JSON.parse(fs.readFileSync(lf,"utf8")).itens[0].estado,"erro");});
  grava(lf,{lote:"sintetico",itens:[{termo:"Fone Bluetooth",estado:"pendente"}]});
  fs.writeFileSync(spy,'require("fs").writeFileSync(process.env.JOOM_LOTE_DATA,\'window.JOOM_DATA = {"consulta":"fone bluetooth","achados":[]};\');');
  cp.execFileSync(process.execPath,[path.join(__dirname,"busca-lote.js"),"--rodar"],{encoding:"utf8",stdio:"pipe",env:Object.assign({},process.env,{JOOM_LOTE_FILA:lf,JOOM_LOTE_BUSCA:spy,JOOM_LOTE_DATA:ldata,JOOM_BASE_DIR:path.join(ld,"base")})});
  teste("retomada do lote ignora apenas maiusculas",function(){igual(JSON.parse(fs.readFileSync(lf,"utf8")).itens[0].estado,"feito");});
  var report={offline:true,casos:casos.length,passaram:casos,fixtures:path.relative(RAIZ,PASTA)};
  grava(path.join(BASE,"testes-demanda.json"),report);
  console.log(casos.length+" provas offline aprovadas.");
}
main().catch(function(e){console.error(e.stack);process.exitCode=1;});
