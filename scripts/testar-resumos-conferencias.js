"use strict";
var fs=require("fs"),os=require("os"),path=require("path"),assert=require("assert");
var tmp=fs.mkdtempSync(path.join(os.tmpdir(),"joom-resumos-"));process.env.JOOM_BASE_DIR=tmp;
var B=require("../nucleo/banco.js");
(async function(){try{
 fs.mkdirSync(path.join(tmp,"snapshots"));var ids=[],velho=new Date(Date.now()-10000);
 for(var i=0;i<1200;i++){var id="MLB"+(9000000000+i);ids.push(id);var p=path.join(tmp,"snapshots",id+".jsonl");fs.writeFileSync(p,JSON.stringify({quando:"2026-10-17T01:00:00Z",pedido:"escala",fornecedores:[{visaoMatch:true,conferencia:{aprovado:true},variantes:new Array(50).fill({nome:"detalhe pesado"})}],recusados:[]})+"\n");fs.utimesSync(p,velho,velho);}
 fs.writeFileSync(path.join(tmp,"exclusoes.jsonl"),new Array(2400).fill(0).map(function(_,i){return JSON.stringify({tipo:"produto",quando:"antigo",id:"outro"+i});}).join("\n")+"\n");
 var leitura=fs.promises.readFile,lerSync=fs.readFileSync,aberturas=0,exclusoes=0,ticks=0;
 fs.promises.readFile=async function(p){aberturas++;return leitura.apply(this,arguments);};
 fs.readFileSync=function(p){if(String(p).endsWith("exclusoes.jsonl"))exclusoes++;return lerSync.apply(this,arguments);};
 var tick=setInterval(function(){ticks++;},1),inicio=Date.now();var primeiro=await B.resumosDosSnapshots(ids),frioMs=Date.now()-inicio;clearInterval(tick);
 assert.equal(Object.keys(primeiro).length,1200);assert.equal(primeiro[ids[0]].aprovados,1);assert.equal(aberturas,1200);assert.ok(ticks>0,"outras rotas precisam receber tempo durante a carga");
 assert.ok(!JSON.stringify(primeiro).includes("detalhe pesado"));
 aberturas=0;inicio=Date.now();var segundo=await B.resumosDosSnapshots(ids),quenteMs=Date.now()-inicio;
 assert.deepEqual(segundo,primeiro);assert.equal(aberturas,0,"cache quente não abre snapshots completos");assert.equal(exclusoes,2,"uma leitura de exclusões por lista");
 B.excluir("produto",primeiro[ids[0]].quando,ids[0]);assert.equal((await B.resumosDosSnapshots(ids))[ids[0]],undefined,"exclusão recente invalida o resumo selecionado");
 fs.promises.readFile=leitura;fs.readFileSync=lerSync;
 for(var conteudoInvalido of ['{"quando":','', 'null\n',JSON.stringify({quando:"2026-10-17",fornecedores:[]})+'\n{"quando":',
   JSON.stringify({quando:"2026-10-17",fornecedores:{},recusados:[]}),
   JSON.stringify({quando:"2026-10-17",fornecedores:[],recusados:{}}),
   JSON.stringify({quando:"2026-10-17"}),
   JSON.stringify({quando:"2026-10-17",fornecedores:[null]}),
   JSON.stringify({quando:"2026-10-17",fornecedores:[{conferencia:{falhou:"x"}}]}),
   JSON.stringify({quando:"2026-10-17",fornecedores:[{visaoMatch:false,conferencia:{aprovado:true}}]}),
   JSON.stringify({quando:"2026-10-17",fornecedores:[{visaoMatch:true,conferencia:{aprovado:false}}]}),
   JSON.stringify({quando:"2026-10-17",fornecedores:[{visaoMatch:true,conferencia:{falhou:["tipo"]}}]})]){
   var arqInvalido=path.join(tmp,"snapshots","MLB9000009999.jsonl");fs.writeFileSync(arqInvalido,conteudoInvalido);
   await assert.rejects(B.resumosDosSnapshots(["MLB9000009999"]),"snapshot invalido nao autoriza placar do arquivo de trabalho");
   assert.throws(function(){B.snapshotDoProduto("MLB9000009999");},"detalhe tambem distingue snapshot invalido de ausente");
 }
 assert.deepEqual(await B.resumosDosSnapshots(["MLB9000009998"]),{},"ausencia comprovada continua sem snapshot");
 assert.equal(B.snapshotDoProduto("MLB9000009998"),null,"detalhe permite ausencia comprovada");
 fs.writeFileSync(path.join(tmp,"snapshots","MLB9000009997.jsonl"),JSON.stringify({quando:"2026-10-17",fornecedoresLista:[{visaoMatch:true,conferencia:{aprovado:true}}]})+'\n');
 assert.equal(B.snapshotDoProduto("MLB9000009997").fornecedoresLista.length,1,"formato legado suportado no detalhe");
 assert.equal((await B.resumosDosSnapshots(["MLB9000009997"])).MLB9000009997.aprovados,1,"formato legado suportado na lista");
 fs.writeFileSync(path.join(tmp,"snapshots","MLB9000009996.jsonl"),JSON.stringify({quando:"2026-10-17",fornecedores:[{conferencia:{aprovado:true}}]})+'\n');
 assert.equal((await B.resumosDosSnapshots(["MLB9000009996"])).MLB9000009996.aprovados,1,"resumo aceita aprovacao sem visaoMatch");
 assert.equal(B.snapshotDoProduto("MLB9000009996").fornecedores[0].conferencia.aprovado,true,"detalhe preserva o mesmo formato sem visaoMatch");
 console.log("Resumos:1200 produtos,2400 exclusões,1200 leituras frias/0 quentes,uma exclusão por lista,sem candidatos no cache; "+ticks+" batimentos; frio="+frioMs+"ms/quente="+quenteMs+"ms.");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}})().catch(function(e){console.error(e);process.exitCode=1;});
