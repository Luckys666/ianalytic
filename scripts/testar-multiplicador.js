/* ============================================================
   testar-multiplicador.js — TRAVA: o custo de um kit só multiplica quando as
   DUAS pontas disseram quantas são

       node scripts/testar-multiplicador.js

   POR QUE ESTA TRAVA EXISTE
   O preço do fornecedor é o da VARIANTE dele; a venda do Mercado Livre é a do
   ANÚNCIO. Num "Kit 50 Disco De Corte" contra um fornecedor que cobra por
   disco, a conta de uma peça contra uma venda erra em 50× — e erra para o lado
   que engana: margem alta, com o custo de um disco. Até 01/10/2026 o projeto
   não multiplicava nunca, de propósito: a quantidade do fornecedor não existia
   no fluxo, e chutar deixa o card plausível e falso.

   A coleta voltou a gravar o nome da variante (PR #127), e é nele que o
   fornecedor diz se vende caixa com preço por peça ("800 pieces/box") ou
   conjunto ("9pcs set"). Desde então o custo da conta é o de ENTREGAR a venda —
   mas só quando o título do anúncio E a variante falaram. Quando só um falou,
   a margem fica "a confirmar", com o outro extremo calculado.

   O QUE ELA CONFERE
   1. A decisão (nucleo/conta-do-produto.js, custoDeEntrega), executada: as
      duas pontas multiplicam; uma ponta só NÃO multiplica e marca a confirmar;
      nenhuma ponta fica 1 para 1.
   2. A corrente: a função do montar-data.js que lê as duas pontas
      (entregaDoFornecedor) e grava o custo (centavos), recortadas do arquivo e
      executadas sobre títulos e variantes de exemplo — e o montar-data usa as
      duas para o custoEfetivo que todo consumidor lê.
   3. O card: estadoDaMargem tira o verde e marca a confirmar pela MESMA
      decisão; o chip do outro extremo vem do módulo; data.js antigo (só com o
      kit do anúncio) cai no mesmo estado.
   4. A classe: nenhum consumidor multiplica kit por fora do módulo.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var ContaDoProduto = require(path.join(RAIZ, "nucleo", "conta-do-produto.js"));
var Kit = require(path.join(__dirname, "kit-parser.js"));

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

function r2(n) { return n == null ? null : Math.round(n * 100) / 100; }

conferir("zero não vira custo conhecido no fallback do card",
  ContaDoProduto.custoDoFornecedor({ valor: 0 }, 50), null);
conferir("zero efetivo não recua para preço avulso",
  ContaDoProduto.custoDoFornecedor({ valor: 2, custoEfetivo: 0 }, 50), null);
conferir("fallback respeita o multiplicador do fornecedor",
  ContaDoProduto.custoDoFornecedor({ valor: 1.27, multiplicador: 50 }, 1), 63.5);
conferir("5 Discos sem a palavra kit é quantidade", Kit.unidadesPorVenda("5 Discos De Corte"), 5);
conferir("3 Disco sem a palavra kit é quantidade", Kit.unidadesPorVenda("3 Disco de Corte"), 3);

["Jogo De Chave Catraca 40 Peças","Conjunto De Chave Catraca 40 Peças","Kit Ferramentas 129 Peças"].forEach(function(titulo){
  var d = ContaDoProduto.custoDeEntrega(123,Kit.unidadesPorVenda(titulo),Kit.quantidadeDaVariante("1 pc"),Kit.quantidadeAmbigua(titulo));
  conferir("jogo composto não multiplica peças internas: "+titulo,[d.custo,!!d.aConfirmar],[123,true]);
});
var maquinaComDiscos = "Esmerilhadeira Angular Com 2 Peças De Disco";
var custoMaquina = ContaDoProduto.custoDeEntrega(100,Kit.unidadesPorVenda(maquinaComDiscos),Kit.quantidadeDaVariante("1 pc"),Kit.quantidadeAmbigua(maquinaComDiscos));
conferir("dois discos acessórios não multiplicam a máquina",[custoMaquina.custo,!!custoMaquina.aConfirmar],[100,false]);
var conjuntoCompleto = "Conjunto De Chave Catraca 40 Peças";
var pares = "Kit 2 Pares De Luvas";
var custoPares = ContaDoProduto.custoDeEntrega(10,Kit.unidadesPorVenda(pares),Kit.quantidadeDaVariante("1 pc"),Kit.quantidadeAmbigua(pares));
conferir("pares não são peças avulsas confirmadas",[custoPares.custo,!!custoPares.aConfirmar],[10,true]);
var custoConjunto = ContaDoProduto.custoDeEntrega(100,Kit.unidadesPorVenda(conjuntoCompleto),Kit.quantidadeDaVariante("40-piece socket wrench set, 1 pc"),Kit.quantidadeAmbigua(conjuntoCompleto));
conferir("quarenta peças internas não significam quarenta conjuntos",[custoConjunto.custo,!!custoConjunto.aConfirmar],[100,true]);
conferir("gavetas não são cinco gaveteiros", Kit.unidadesPorVenda("5 Gavetas Gaveteiro"), null);
["6 Cordas Violão Elétrico","8 Canais Dvr","2 Andares Sapateira","Kit 2 Em 1 Disco De Corte"].forEach(function(t){conferir("característica não multiplica: "+t,Kit.unidadesPorVenda(t),null);});
conferir("kit2em1 na variante não é conjunto de2", Kit.quantidadeDaVariante("Kit 2 em 1 corte"),null);
for(var separador of ["+","+ "," +"," + "]){var tituloComBrinde="Esmerilhadeira"+separador+"Kit 10 Discos de Corte";var custoComBrinde=ContaDoProduto.custoDeEntrega(100,Kit.unidadesPorVenda(tituloComBrinde),Kit.quantidadeDaVariante("1 pc"),Kit.quantidadeAmbigua(tituloComBrinde));conferir("soma sem espaços não multiplica máquina: "+separador,[custoComBrinde.custo,!!custoComBrinde.aConfirmar],[100,false]);}
conferir("1500pcs set não vira500",Kit.quantidadeDaVariante("1500pcs set"),null);
conferir("1500peças no anúncio não vira500",Kit.unidadesPorVenda("Kit1500 peças"),null);
/* recorta uma função do corpo de um arquivo pela indentação dela */
function recortar(src, nome, indent) {
  var re = new RegExp("\\n" + indent + "function " + nome + "\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n" + indent + "\\}");
  var m = re.exec(src);
  return m ? { params: m[1], corpo: m[2] } : null;
}
function executavel(f, nomes, valores) {
  return new Function(nomes.join(","), "return function (" + f.params + ") {" + f.corpo + "\n};")
    .apply(null, valores);
}

/* ═════════ 1. a decisão, executada ═════════ */
console.log("1. a decisão (nucleo/conta-do-produto.js, custoDeEntrega)");
var E = ContaDoProduto.custoDeEntrega;
var embalagem = { tipo: "embalagem", n: 600 }, conjunto9 = { tipo: "conjunto", n: 9 },
    conjunto10 = { tipo: "conjunto", n: 10 }, unidade = { tipo: "unidade", n: 1 };

function resumo(d) {
  return [r2(d.custo), r2(d.multiplicador), d.entrega, !!d.aConfirmar,
    d.alternativa ? r2(d.alternativa.custo) : null];
}
/* [custo, multiplicador, entrega, aConfirmar, custo do outro extremo] */
conferir("kit 50 no anúncio, caixa com preço por peça → × 50",
  resumo(E(1.45, 50, embalagem)), [72.5, 50, 1, false, null]);
conferir("kit 50 no anúncio, conjunto de 9 → × 50/9",
  resumo(E(3.2, 50, conjunto9)), [17.78, 5.56, 9, false, null]);
conferir("kit 2 no anúncio, conjunto de 10 pode ser sortido: não reduz custo",
  resumo(E(8, 2, conjunto10)), [8, 1, 10, true, null]);
conferir("kit 5 no anúncio, variante \"1 pc\" → × 5",
  resumo(E(89.9, 5, unidade)), [449.5, 5, 1, false, null]);
conferir("kit 50 no anúncio, variante que não diz → NÃO multiplica, a confirmar, outro extremo × 50",
  resumo(E(1.45, 50, null)), [1.45, 1, null, true, 72.5]);
conferir("anúncio que não diz, conjunto de 9 → NÃO divide, a confirmar, outro extremo ÷ 9",
  resumo(E(3.2, null, conjunto9)), [3.2, 1, 9, true, 0.36]);
conferir("anúncio que não diz, caixa com preço por peça → 1 para 1, sem aviso",
  resumo(E(1.45, null, embalagem)), [1.45, 1, 1, false, null]);
conferir("nenhuma ponta fala → 1 para 1, sem aviso (como sempre foi)",
  resumo(E(1.45, null, null)), [1.45, 1, null, false, null]);
conferir("\"kit 1\" não é kit", resumo(E(1.45, 1, null)), [1.45, 1, null, false, null]);
conferir("sem preço não há custo", [E(null, 50, embalagem).custo, E(0, 50, embalagem).custo], [null, null]);
conferir("o motivo diz qual ponta faltou",
  [/variante do fornecedor/.test(E(1.45, 50, null).aConfirmar), /título do anúncio/.test(E(3.2, null, conjunto9).aConfirmar)],
  [true, true]);

/* ═════════ 2. a corrente do montar-data ═════════ */
console.log("\n2. o montar-data lê as duas pontas e grava o custo de entregar a venda");
var mdSrc = fs.readFileSync(path.join(RAIZ, "scripts", "montar-data.js"), "utf8");
var fEnt = recortar(mdSrc, "entregaDoFornecedor", "");
var fCent = recortar(mdSrc, "centavos", "");
conferir("entregaDoFornecedor e centavos moram no corpo do montar-data.js", !!(fEnt && fCent), true);
if (fEnt && fCent) {
  var entregaDoFornecedor = executavel(fEnt, ["ContaDoProduto", "Kit"], [ContaDoProduto, Kit]);
  var centavos = executavel(fCent, [], []);
  function noData(titulo, valor, variante) {
    var f = { valor: valor, variante: variante, kitSuspeito: Kit.unidadesPorVenda(titulo) || Kit.indicioDeQuantidade(titulo),
      kitAmbiguo: Kit.quantidadeAmbigua(titulo) };
    var e = entregaDoFornecedor(f);
    return [centavos(e.custo), r2(e.multiplicador), !!e.aConfirmar];
  }
  conferir("quantidade depois de descrição ambígua preserva aviso sem multiplicar como se fosse medida",
    noData("Abraçadeira De Nylon Com Trava 100 Unidades", 1, "1 pc"), [1, 1, true]);
  conferir("kit depois de complemento não perde o aviso",
    noData("Disco De Corte Com Flange Kit 10", 1, "1 pc"), [1, 1, true]);
  conferir("\"Kit 50 Disco De Corte 115mm\" × \"Disco 115*1.2*22mm (600 pieces/box)\" a R$ 1,45",
    noData("Kit 50 Disco De Corte 115mm Aço Inox", 1.45, "Disco 115*1.2*22mm (600 pieces/box)"), [72.5, 50, false]);
  conferir("\"24x Disco De Corte\" × \"3-inch 9pcs set\" a R$ 3,20",
    noData("24x Disco De Corte 4.1/2 Polegadas", 3.2, "3-inch 9pcs set"), [8.53, 2.67, false]);
  /* busca de prova de 10/12/2026: a variante dizia três e a conta ficava a
     confirmar com o preço de uma */
  conferir("\"Kit 3 Escova ...\" × \"Steel wire [pack of 3]\" a R$ 22,68 → o pacote atende a venda, confirmado",
    noData("Kit 3 Escova Limpa Grelha Churrasqueira Aço Espátula 30cm", 22.68, "Steel wire [pack of 3]"), [22.68, 1, false]);
  conferir("\"Kit 3 Escova ...\" × \"Steel wire 【1 pack】\" → a variante não diz: custo de uma, a confirmar",
    noData("Kit 3 Escova Limpa Grelha Churrasqueira Aço Espátula 30cm", 11.14, "Steel wire 【1 pack】"), [11.14, 1, true]);
  conferir("\"Kit 10 Escova ...\" × \"2 Pack 10pcs\" → o pacote não diz as peças: a confirmar, nunca × 5",
    noData("Kit 10 Escova Limpa Grelha Churrasqueira", 20, "2 Pack 10pcs"), [20, 1, true]);
  conferir("\"Kit 50 ...\" × variante sem quantidade → custo de uma, a confirmar",
    noData("Kit 50 Disco De Corte 115mm", 1.45, "Disco 115*1.2*22mm"), [1.45, 1, true]);
  conferir("disco avulso × conjunto de 9 → preço do conjunto, a confirmar",
    noData("Disco De Corte Diamantado 230mm", 3.2, "3-inch 9pcs set"), [3.2, 1, true]);
  conferir("esmerilhadeira \"+ Jogo De Chave 40 Peças\" × \"1 pc\" → NÃO é kit de 40",
    noData("Esmerilhadeira Angular 780W + Jogo De Chave Catraca 40 Peças", 123, "1 pc"), [123, 1, false]);
  conferir("variante antiga sem nome (busca de antes do #127) → 1 para 1 ou a confirmar, nunca × N",
    noData("Kit 10 Discos", 2, null), [2, 1, true]);
  conferir("custo abaixo de meio centavo não vira zero", centavos(0.004), 0.004);
  for(var nomeDoPar of ["Kit 2 pares de luvas","2 pairs set gloves","1 pair gloves","Par de luvas","Kit 2pares de luvas","2pairs set","1pair","Kit 2 pares_luvas","1 pair_gloves","_1_pair_gloves","2pairs/set","2pairs—set","2pares(luvas)"]){
    conferir("montagem nao trata pares da variante como pecas: "+nomeDoPar,
      noData("Kit 8 Luvas de Seguranca",20,nomeDoPar),[20,1,true]);
    conferir("sem kit no anuncio, par da variante tambem fica pendente: "+nomeDoPar,
      noData("Luva de Seguranca",20,nomeDoPar),[20,1,true]);
    conferir("pares no anuncio tambem ficam pendentes: "+nomeDoPar,
      noData(nomeDoPar,20,"1 pc"),[20,1,true]);
  }
}
conferir("o custoEfetivo que vai para o data.js é o de entregar a venda",
  /var ent = entregaDoFornecedor\(f\);[\s\S]{0,2500}custoEfetivo: centavos\(ent\.custo\)/.test(mdSrc), true);
conferir("e o estado da quantidade vai junto, para o card dizer a confirmar",
  /quantidade: \{\s*aConfirmar: ent\.aConfirmar,/.test(mdSrc), true);
/* Montagem inteira: um reprovado não pode derrubar os aprovados nem perder
   o custo da venda no snapshot. Só JS e padrões, nunca sessões de navegador. */
var temporario=require("os").tmpdir(),raizRecusa=fs.mkdtempSync(path.join(temporario,"joom-kit-recusa-"));
try{
  fs.mkdirSync(path.join(raizRecusa,"scripts"));
  fs.readdirSync(path.join(RAIZ,"scripts")).filter(function(n){return /\.js$/.test(n);}).forEach(function(n){fs.copyFileSync(path.join(RAIZ,"scripts",n),path.join(raizRecusa,"scripts",n));});
  fs.cpSync(path.join(RAIZ,"nucleo"),path.join(raizRecusa,"nucleo"),{recursive:true});
  fs.copyFileSync(path.join(RAIZ,"server.js"),path.join(raizRecusa,"server.js"));
  fs.mkdirSync(path.join(raizRecusa,"config"));fs.readdirSync(path.join(RAIZ,"config")).filter(function(n){return /\.padrao\.json$/.test(n);}).forEach(function(n){fs.copyFileSync(path.join(RAIZ,"config",n),path.join(raizRecusa,"config",n));});
  ["fila","resultados"].forEach(function(n){fs.mkdirSync(path.join(raizRecusa,"dados",n),{recursive:true});});
  var idRecusa="MLB4000000050",nomeRecusa="Kit 2 Discos De Corte",pedidoRecusa="teste-kit-recusa";
  fs.writeFileSync(path.join(raizRecusa,"dados/fila/meli.json"),JSON.stringify({pedido:pedidoRecusa,produtos:[{id:idRecusa,nome:nomeRecusa,menorPreco:200,precoAlvo:200}]}));
  fs.writeFileSync(path.join(raizRecusa,"dados/fila/referencias.json"),"{}");
  fs.writeFileSync(path.join(raizRecusa,"dados/fila/escolhas.json"),JSON.stringify({pedido:pedidoRecusa,semCusto:[],produtos:[{id:idRecusa,nome:nomeRecusa,fornecedores:[{indice:0,valor:5,kitSuspeito:2,variante:"1 pc"},{indice:1,valor:1,kitSuspeito:2,variante:"1 pc"}]}]}));
  fs.writeFileSync(path.join(raizRecusa,"dados/resultados",idRecusa+".json"),JSON.stringify({candidatos:[{url:"/pt-br/products/5e7000000000000000000002",visaoMatch:true,preco:5},{url:"/pt-br/products/be5000000000000000000003",visaoMatch:false,preco:1,pesoDeclarado:{valor:"2 kg"}}]}));
  var montagemRecusa=require("child_process").spawnSync(process.execPath,["scripts/montar-data.js","--final"],{cwd:raizRecusa,encoding:"utf8",timeout:30000,env:Object.assign({},process.env,{JOOM_BASE_DIR:path.join(raizRecusa,"dados/base"),JOOM_SEM_VISAO:"1",JOOM_EXIGIR_VISAO:"0"})});
  conferir("montagem inteira com aprovado e reprovado termina",montagemRecusa.status,0);
  if(montagemRecusa.status!==0)console.log(montagemRecusa.stderr.slice(0,500));
  if(montagemRecusa.status===0){
    var contextoRecusa={window:{}};require("vm").runInNewContext(fs.readFileSync(path.join(raizRecusa,"data.js"),"utf8"),contextoRecusa);
    var cardRecusa=contextoRecusa.window.JOOM_DATA.achados[0];
    conferir("aprovado continua e reprovado guarda custo da venda",[cardRecusa.custo.fornecedores[0].custoEfetivo,cardRecusa.custo.descartados[0].custoEfetivo,cardRecusa.custo.descartados[0].multiplicador],[10,2,2]);
    var linhaRecusa=JSON.parse(fs.readFileSync(path.join(raizRecusa,"dados/base/snapshots",idRecusa+".jsonl"),"utf8").trim());
    conferir("snapshot preserva custo, quantidade e peso do recusado",[linhaRecusa.recusados[0].custoEfetivo,linhaRecusa.recusados[0].multiplicador,linhaRecusa.recusados[0].pesoDeclarado.valor,!!linhaRecusa.recusados[0].quantidade],[2,2,"2 kg",true]);
    var conferirRotaRecusa="(async()=>{const fs=require('fs'),p=require('path'),s=await require('./scripts/servidor-de-teste.js').subir({raiz:process.cwd(),env:{JOOM_BASE_DIR:p.join(process.cwd(),'dados/base')}});async function buscar(){return new Promise((ok,falha)=>require('http').get('http://127.0.0.1:'+s.porta+'/api/conferencia?id="+idRecusa+"',res=>{let b='';res.on('data',d=>b+=d);res.on('end',()=>ok(JSON.parse(b)))}).on('error',falha));}try{let r=await buscar();require('assert').deepEqual(r.candidatos.map(c=>c.custo),[10,2]);const a=p.join(process.cwd(),'dados/base/snapshots/"+idRecusa+".jsonl');fs.renameSync(a,a+'.guardado');r=await buscar();require('assert').deepEqual(r.candidatos.map(c=>c.custo),[10,2]);}finally{await s.encerrar();}})().catch(e=>{console.error(e);process.exitCode=1});";
    var rotaRecusa=require("child_process").spawnSync(process.execPath,["-e",conferirRotaRecusa],{cwd:raizRecusa,encoding:"utf8",timeout:30000});
    conferir("rotas reais arquivada e atual usam custo da venda no recusado",rotaRecusa.status,0);
    if(rotaRecusa.status!==0)console.log(rotaRecusa.stderr.slice(0,500));
    for(var pendenciaCombinada of ["medida","quantidade","quantidade e medida"]){
      var fornecedorCombinado=cardRecusa.custo.fornecedores[0];
      fornecedorCombinado.medida={status:pendenciaCombinada.indexOf("medida")!==-1?"sem":"casa"};
      fornecedorCombinado.quantidade={aConfirmar:pendenciaCombinada.indexOf("quantidade")!==-1?"fixture de quantidade nao lida":null};
      fs.writeFileSync(path.join(raizRecusa,"data.js"),"window.JOOM_DATA="+JSON.stringify(contextoRecusa.window.JOOM_DATA));
      var relatorioCombinado=require("child_process").spawnSync(process.execPath,["scripts/relatorio-final.js","--raiz",raizRecusa,"--sem-pdf"],{cwd:raizRecusa,encoding:"utf8",timeout:30000});
      conferir("relatorio real gera com pendencia de "+pendenciaCombinada,relatorioCombinado.status,0);
      var htmlCombinado=relatorioCombinado.status===0?fs.readFileSync(path.join(raizRecusa,"dados/relatorio-final/relatorio.html"),"utf8"):"";
      var linhaCombinada=htmlCombinado.match(/<tr class='total'>[\s\S]*?<\/tr>/);
      conferir("margem do relatorio preserva "+pendenciaCombinada,!!linhaCombinada&&linhaCombinada[0].indexOf(pendenciaCombinada+" a confirmar")!==-1,true);
    }
  }
}finally{fs.rmSync(raizRecusa,{recursive:true,force:true});}

/* ═════════ 3. o card ═════════ */
console.log("\n3. o card: o mesmo estado, pela mesma decisão");
var appSrc = fs.readFileSync(path.join(RAIZ, "app.js"), "utf8");
var fEstado = recortar(appSrc, "estadoDaMargem", "  ");
conferir("estadoDaMargem mora no corpo do app.js", !!fEstado, true);
if (fEstado) {
  var CUSTOS = { freteGratisAPartirDeRs: 79 };
  var estado = executavel(fEstado, ["custosCfg", "ContaDoProduto", "custosFalharam", "pesosFalharam"], [CUSTOS, ContaDoProduto, false, false]);
  var boa = { saudavel: { margemContribuicao: true } };
  for(var combinarQuantidade of [false,true]){
    conferir("medida pendente continua semverde com quantidade pendente="+combinarQuantidade,
      estado(boa,{visaoMatch:true,valor:20,medida:{status:"sem"},quantidade:{aConfirmar:combinarQuantidade?"fixture":null}},{estimado:false},500),
      {verde:false,aConfirmarConfiguracao:false,aConfirmarPeso:false,aConfirmarQuantidade:combinarQuantidade,aConfirmarMedida:true});
  }
  for(var parVisual of ["Kit 2 pares de luvas","2 pairs set gloves","1 pair gloves","Par de luvas","Kit 2pares de luvas","2pairs set","1pair","Kit 2 pares_luvas","1 pair_gloves","_1_pair_gloves","2pairs/set","2pairs—set","2pares(luvas)"]){
    var entregaDoAnuncioPar=entregaDoFornecedor({valor:20,kitSuspeito:Kit.unidadesPorVenda(parVisual)||Kit.indicioDeQuantidade(parVisual),kitAmbiguo:Kit.quantidadeAmbigua(parVisual),variante:"1 pc"});
    conferir("pares no titulo nao inventam alternativa: "+parVisual,
      [entregaDoAnuncioPar.custo,entregaDoAnuncioPar.multiplicador,entregaDoAnuncioPar.alternativa],[20,1,null]);
    conferir("pares no titulo nao ganham verde: "+parVisual,
      estado(boa,{visaoMatch:true,valor:20,custoEfetivo:entregaDoAnuncioPar.custo,quantidade:entregaDoAnuncioPar},{estimado:false},500),
      {verde:false,aConfirmarConfiguracao:false,aConfirmarPeso:false,aConfirmarQuantidade:true,aConfirmarMedida:false});
    for(var unidadesDoPar of [null,8]){
      var entregaDosPares=entregaDoFornecedor({valor:20,kitSuspeito:unidadesDoPar,variante:parVisual});
      conferir("pares nao inventam alternativa numerica: "+parVisual+"/"+unidadesDoPar,
        [entregaDosPares.custo,entregaDosPares.multiplicador,entregaDosPares.alternativa],[20,1,null]);
      conferir("pares na variante nao ganham verde mesmo com peso manual: "+parVisual+"/"+unidadesDoPar,
        estado(boa,{visaoMatch:true,valor:20,custoEfetivo:entregaDosPares.custo,quantidade:entregaDosPares},{estimado:false},500),
        {verde:false,aConfirmarConfiguracao:false,aConfirmarPeso:false,aConfirmarQuantidade:true,aConfirmarMedida:false});
    }
  }
  var medido = { estimado: false };
  conferir("kit confirmado (as duas pontas) → verde, sem marca",
    estado(boa, { visaoMatch: true, quantidade: { aConfirmar: null, alternativa: null } }, medido, 120),
    { verde: true, aConfirmarConfiguracao: false, aConfirmarPeso: false, aConfirmarQuantidade: false, aConfirmarMedida: false });
  conferir("quantidade a confirmar → nem verde, e marcada",
    estado(boa, { visaoMatch: true, quantidade: { aConfirmar: "x", alternativa: null } }, medido, 120),
    { verde: false, aConfirmarConfiguracao: false, aConfirmarPeso: false, aConfirmarQuantidade: true, aConfirmarMedida: false });
  conferir("margem ruim com quantidade a confirmar continua marcada (o outro extremo pode ser melhor)",
    estado({ saudavel: { margemContribuicao: false } }, { visaoMatch: true, quantidade: { aConfirmar: "x" } }, medido, 120).aConfirmarQuantidade,
    true);
  conferir("data.js de antes desta mudança (só o kit do anúncio) → o mesmo a confirmar",
    estado(boa, { visaoMatch: true, valor: 2, kitSuspeito: 10 }, medido, 120).aConfirmarQuantidade, true);
  conferir("sem kit nenhum → como sempre foi",
    estado(boa, { visaoMatch: true, valor: 2 }, medido, 120).aConfirmarQuantidade, false);
}
conferir("o card pede o estado da quantidade ao módulo",
  /var qtd = ContaDoProduto\.quantidadeDoFornecedor\(f\);/.test(appSrc), true);
conferir("o chip do outro extremo usa a alternativa do módulo, não efetivo × kit",
  /var alt = qtd\.alternativa;/.test(appSrc) && !/efetivo \* kit/.test(appSrc), true);
conferir("a linha de cada fornecedor diz a quantidade DELE",
  /var qtdLinha = ContaDoProduto\.quantidadeDoFornecedor\(f\);/.test(appSrc), true);
var converterBase=recortar(appSrc,"achadoDaBase","  ");
if(converterBase&&estado){
  var abrirArquivado=executavel(converterBase,["ContaDoProduto"],[ContaDoProduto]);
  var arquivadoPendente=abrirArquivado({id:"MLB4000000001",precoVenda:500,fornecedoresLista:[{valor:20,custoEfetivo:20,multiplicador:1,visaoMatch:true,medida:{status:"sem"},quantidade:{aConfirmar:"fixture de quantidade"}}]}).custo.fornecedores[0];
  conferir("historico preserva quantidade e medida pendentes semverde",
    estado(boa,arquivadoPendente,{estimado:false},500),
    {verde:false,aConfirmarConfiguracao:false,aConfirmarPeso:false,aConfirmarQuantidade:true,aConfirmarMedida:true});
  [0,-1].forEach(function(invalido){
    var convertido=abrirArquivado({id:"MLB4000000001",precoVenda:200,fornecedoresLista:[{valor:2,custoEfetivo:invalido,multiplicador:1,visaoMatch:true}]}).custo.fornecedores[0];
    var custo=ContaDoProduto.custoDoFornecedor(convertido,1),aval=require("../nucleo/calculo-ml.js").avaliar(200,custo,{pesoKg:1});
    conferir("histórico preserva custo efetivo inválido "+invalido,custo,null);
    conferir("custo inválido convertido continua desconhecido "+invalido,aval.custoConhecido,false);
    conferir("histórico não dá verde com custo inválido "+invalido,estado(aval,convertido,{estimado:false},200).verde,false);
  });
}

/* ═════════ 4. a classe: ninguém multiplica kit por fora ═════════ */
console.log("\n4. ninguém multiplica kit por fora do módulo");
function arquivosJs(dir) {
  return fs.readdirSync(path.join(RAIZ, dir)).filter(function (f) { return /\.js$/.test(f); })
    .map(function (f) { return dir ? dir + "/" + f : f; });
}
var consumidores = arquivosJs("scripts").filter(function (f) { return !/\/testar-/.test(f); })
  .concat(arquivosJs("nucleo").filter(function (f) { return !/conta-do-produto\.js$/.test(f); }))
  .concat(["app.js", "server.js"]);
var porFora = [];
consumidores.forEach(function (f) {
  fs.readFileSync(path.join(RAIZ, f), "utf8").split("\n").forEach(function (l, i) {
    if (/^\s*(\/\*|\*|\/\/)/.test(l)) return;
    if (/alvoEntrega\s*\/|\/\s*f\.entrega\b|\*\s*f\.kitSuspeito|kitSuspeito\s*\*|\*\s*kit\b/.test(l)) porFora.push(f + ":" + (i + 1));
  });
});
conferir("nenhum consumidor multiplica ou divide pelo kit fora do conta-do-produto.js", porFora, []);

console.log("");
if (erros) {
  console.error(erros + " de " + casos + " conferências falharam — o custo de um kit pode estar sendo chutado.");
  process.exit(1);
}
console.log("TUDO VERDE · " + casos + " conferências · o kit só multiplica quando as duas pontas falam.");
