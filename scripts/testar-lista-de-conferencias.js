/* ============================================================
   testar-lista-de-conferencias.js — TRAVA: a lista de conferências não
   reparseia tudo a cada pedido, e nunca serve dado velho

       node scripts/testar-lista-de-conferencias.js

   POR QUE ESTA TRAVA EXISTE
   A rota GET /api/conferencia (sem id) relia e parseava todo o
   dados/resultados/ a cada carga da página: 178 arquivos e 31,35 MB numa
   máquina com busca real, medidos em 01/10/2026, para devolver 9 KB. Enquanto
   isso o servidor, que tem uma thread só, não atendia ninguém: o
   /api/progresso, que responde em 7 ms, esperava até 1,2 s.

   Agora o resumo de cada arquivo fica em memória e é reaproveitado enquanto
   o arquivo não muda (nucleo/lista-de-conferencias.js). Um cache assim tem
   um defeito típico, e é ele que esta trava procura: SERVIR DADO VELHO. O
   refino de visão grava conferências em segundo plano com o painel aberto,
   e a tela pede a lista de novo. Se o cache não perceber, a conferência
   nova não aparece e nada avisa.

   O QUE ELA CONFERE
   1. A resposta é a MESMA que a rota antiga dava. O algoritmo antigo está
      copiado aqui (`comoEraAntes`) e roda sobre os mesmos arquivos, que
      cobrem: conferência, arquivo que não é conferência, JSON ilegível, BOM,
      empate de data e candidato sem veredito.
   2. Na segunda carga nada é relido.
   3. Arquivo regravado com outro conteúdo aparece na carga seguinte, e
      também o arquivo novo e o arquivo apagado.
   4. O disco que guarda o mtime em segundos (mesmo mtime e mesmo tamanho
      depois de uma regravação): arquivo recente é relido mesmo assim.
   5. Gravação pela metade (JSON ilegível) que depois termina.
   6. O cache não cresce com arquivo apagado.
   7. Ponta a ponta: o server.js de verdade, numa instalação temporária. A
      conferência gravada DEPOIS da primeira carga aparece na carga seguinte
      pela rota.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var http = require("http");

var RAIZ = path.join(__dirname, "..");
var Lista = require("../nucleo/lista-de-conferencias.js");
var ServidorDeTeste = require("./servidor-de-teste.js");

var TMP = fs.mkdtempSync(path.join(os.tmpdir(), "joom-lista-conf-"));
var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "\n         obtido:   " + JSON.stringify(obtido) +
               "\n         esperado: " + JSON.stringify(esperado)));
}

/* A ROTA COMO ERA ATÉ 01/10/2026, linha a linha (síncrona, sem cache).
   É a régua do "campo por campo": o que a lista nova devolve tem de ser
   igual ao que esta devolve, nos mesmos arquivos. */
function comoEraAntes(dirRes) {
  var feitas = [];
  try {
    fs.readdirSync(dirRes).filter(function (n) { return /\.json$/.test(n); })
      .forEach(function (n) {
        try {
          var r = JSON.parse(fs.readFileSync(path.join(dirRes, n), "utf8").replace(/^﻿/, ""));
          if (!r.conferenciaFicha) return;
          var julgados = (r.candidatos || []).filter(function (c) {
            var v = c.conferencia;
            return !!v && ((v.falhou || []).length || (v.duvida || []).length ||
              (v.cumpre || []).length);
          }).length;
          feitas.push({
            id: n.replace(/\.json$/, ""),
            quando: r.conferenciaFicha.quando,
            exigencias: r.conferenciaFicha.exigencias || [],
            aprovados: r.conferenciaFicha.aprovados || 0,
            julgados: julgados,
            candidatos: (r.candidatos || []).length
          });
        } catch (e) { /* ilegível */ }
      });
  } catch (e) { /* sem pasta */ }
  feitas.sort(function (a, b) { return String(b.quando).localeCompare(String(a.quando)); });
  return feitas;
}

/* um resultado de conferência; `aprovados` de um dígito deixa regravar com o
   mesmo tamanho, que é o caso do disco de mtime em segundos */
function conferencia(quando, aprovados, julgados, total) {
  var cands = [];
  for (var i = 0; i < total; i++) {
    cands.push({
      productId: "p" + i, titulo: "candidato " + i, variantes: [{ preco: 10 + i }],
      visaoMatch: i < aprovados,
      conferencia: i < julgados ? { cumpre: ["tipo"], falhou: i < aprovados ? [] : ["tipo"], duvida: [] } : null
    });
  }
  return {
    id: "x", candidatos: cands,
    conferenciaFicha: { quando: quando, exigencias: ["tipo", "cor"], aprovados: aprovados }
  };
}

var HORA = 3600 * 1000;
function gravar(dir, nome, conteudo, mtimeMs) {
  var arq = path.join(dir, nome);
  fs.writeFileSync(arq, typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo, null, 2));
  if (mtimeMs != null) fs.utimesSync(arq, new Date(mtimeMs), new Date(mtimeMs));
}

function getJson(porta, rota) {
  return new Promise(function (ok, falha) {
    http.get({ host: "127.0.0.1", port: porta, path: rota, agent: false }, function (res) {
      var b = "";
      res.on("data", function (d) { b += d; });
      res.on("end", function () { try { ok(JSON.parse(b)); } catch (e) { falha(e); } });
    }).on("error", falha);
  });
}
function respostaDaRota(porta,rota){return new Promise(function(ok,falha){http.get({host:"127.0.0.1",port:porta,path:rota,agent:false},function(res){var b="";res.on("data",function(d){b+=d;});res.on("end",function(){ok({status:res.statusCode,body:JSON.parse(b)});});}).on("error",falha);});}

/* O ESPIÃO: carregado no server.js pelo NODE_OPTIONS, anota num arquivo cada
   leitura de dados/resultados/. É o que prova, de fora do processo, que a
   segunda carga pela ROTA não relê nada — sem ele a trava passaria verde com
   o server.js voltando a parsear tudo, porque o módulo continuaria certo. */
function montarEspiao() {
  var espiao = path.join(TMP, "espiao.js");
  fs.writeFileSync(espiao, [
    'var fs = require("fs");',
    'var LOG = process.env.ESPIAO_LEITURAS;',
    'function anotar(p) { if (/resultados/.test(String(p))) fs.appendFileSync(LOG, String(p) + "\\n"); }',
    'var rfs = fs.readFileSync;',
    'fs.readFileSync = function (p) { anotar(p); if(process.env.ESPIAO_FALHA_BASE && fs.existsSync(process.env.ESPIAO_FALHA_BASE) && /[\\\\/]base[\\\\/]/.test(String(p))){var e=new Error("base indisponível");e.code="EACCES";throw e;} return rfs.apply(this, arguments); };',
    'var rd=fs.readdirSync;fs.readdirSync=function(p){if(process.env.ESPIAO_FALHA_RESULTADOS&&fs.existsSync(process.env.ESPIAO_FALHA_RESULTADOS)&&/resultados/.test(String(p))){var e=new Error("resultados indisponíveis");e.code="EACCES";throw e;}return rd.apply(this,arguments);};',
    'var pr=fs.promises.readFile;fs.promises.readFile=async function(p){if(process.env.ESPIAO_LIBERAR_SNAPSHOT&&/snapshots/.test(String(p))){while(!fs.existsSync(process.env.ESPIAO_LIBERAR_SNAPSHOT))await new Promise(r=>setTimeout(r,10));}return pr.apply(this,arguments);};',
    'var rf = fs.readFile;',
    'fs.readFile = function (p) { anotar(p); return rf.apply(this, arguments); };'
  ].join("\n"));
  return espiao;
}

function leituras(log) {
  try { return fs.readFileSync(log, "utf8").split("\n").filter(Boolean).length; }
  catch (e) { return 0; }
}

function montarInstalacao() {
  var outra = path.join(TMP, "instalacao");
  fs.mkdirSync(path.join(outra, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(RAIZ, "server.js"), path.join(outra, "server.js"));
  fs.cpSync(path.join(RAIZ, "nucleo"), path.join(outra, "nucleo"), { recursive: true });
  fs.cpSync(path.join(RAIZ, "config"), path.join(outra, "config"), { recursive: true });
  fs.readdirSync(path.join(RAIZ, "scripts"))
    .filter(function (n) { return /\.js$/.test(n); })
    .forEach(function (n) {
      fs.copyFileSync(path.join(RAIZ, "scripts", n), path.join(outra, "scripts", n));
    });
  fs.mkdirSync(path.join(outra, "dados", "resultados"), { recursive: true });
  return outra;
}

(async function () {
  console.log("trava da lista de conferências — sem reparse, sem dado velho");
  var servidor = null;
  try {
    var dir = path.join(TMP, "resultados");
    fs.mkdirSync(dir);
    var velho = Date.now() - 2 * HORA;

    gravar(dir, "MLB1.json", conferencia("2026-09-01T10:00:00Z", 1, 2, 3), velho);
    gravar(dir, "MLB2.json", { id: "MLB2", candidatos: [{ titulo: "sem conferência" }] }, velho);
    gravar(dir, "MLB3.json", {id:"MLB3",candidatos:[]}, velho);
    gravar(dir, "MLB4.json", "﻿" + JSON.stringify(conferencia("2026-09-02T10:00:00Z", 0, 0, 4)), velho);
    gravar(dir, "MLB5.json", conferencia("2026-09-02T10:00:00Z", 3, 3, 3), velho);   /* empate com o MLB4 */
    gravar(dir, "leia-me.txt", "não é .json", velho);

    console.log("\n1. a mesma resposta da rota antiga, campo por campo");
    var r1 = await Lista.listar(dir);
    conferir("lista igual à da rota antiga", r1, comoEraAntes(dir));
    conferir("os ids, do mais novo para o mais antigo (empate na ordem do disco)",
      r1.map(function (c) { return c.id; }), comoEraAntes(dir).map(function (c) { return c.id; }));
    conferir("o candidato sem veredito não conta como julgado", r1.filter(function (c) {
      return c.id === "MLB1"; })[0].julgados, 2);
    conferir("a carga fria valida os5 JSONs, inclusive os2 ainda sem conferência",
      Lista.estatisticas().parseados, 5);

    console.log("\n2. a segunda carga não relê nada");
    var antes = Lista.estatisticas();
    var r2 = await Lista.listar(dir);
    var depois = Lista.estatisticas();
    conferir("nenhum arquivo relido", depois.lidos - antes.lidos, 0);
    conferir("os 5 reaproveitados do cache", depois.reaproveitados - antes.reaproveitados, 5);
    conferir("a mesma resposta", r2, r1);

    console.log("\n3. o que muda no disco aparece na carga seguinte");
    gravar(dir, "MLB1.json", conferencia("2026-09-03T10:00:00Z", 2, 5, 9), velho + HORA);
    gravar(dir, "MLB6.json", conferencia("2026-09-04T10:00:00Z", 1, 1, 1), velho);
    fs.unlinkSync(path.join(dir, "MLB5.json"));
    antes = Lista.estatisticas();
    var r3 = await Lista.listar(dir);
    conferir("a regravação, o arquivo novo e o apagado: igual à rota antiga", r3, comoEraAntes(dir));
    conferir("o MLB1 regravado traz a conferência nova",
      r3.filter(function (c) { return c.id === "MLB1"; })[0], {
        id: "MLB1", quando: "2026-09-03T10:00:00Z", exigencias: ["tipo", "cor"],
        aprovados: 2, julgados: 5, candidatos: 9 });
    conferir("só o regravado e o novo foram lidos", Lista.estatisticas().lidos - antes.lidos, 2);

    console.log("\n4. disco com mtime em segundos: mesmo mtime e mesmo tamanho, outro conteúdo");
    var agora = Date.now();
    var mesmoAntes = JSON.stringify(conferencia("2026-09-05T10:00:00Z", 1, 2, 2), null, 2);
    var mesmoDepois = JSON.stringify(conferencia("2026-09-05T10:00:00Z", 2, 2, 2), null, 2);
    var mesmoTamanho = Math.max(mesmoAntes.length, mesmoDepois.length);
    gravar(dir, "MLB7.json", mesmoAntes.padEnd(mesmoTamanho, " "), agora);
    await Lista.listar(dir);
    var tam = fs.statSync(path.join(dir, "MLB7.json")).size;
    gravar(dir, "MLB7.json", mesmoDepois.padEnd(mesmoTamanho, " "), agora);
    conferir("(a regravação tem de fato o mesmo tamanho)", fs.statSync(path.join(dir, "MLB7.json")).size, tam);
    var r4 = await Lista.listar(dir);
    conferir("o arquivo recente é relido, e a conferência nova aparece",
      r4.filter(function (c) { return c.id === "MLB7"; })[0].aprovados, 2);

    console.log("\n5. gravação pela metade que depois termina");
    conferir("o resultado ainda sem conferência não entra", r4.some(function (c) { return c.id === "MLB3"; }), false);
    gravar(dir, "MLB3.json", conferencia("2026-09-06T10:00:00Z", 1, 1, 1), velho + 2 * HORA);
    var r5 = await Lista.listar(dir);
    conferir("terminada a gravação, ele entra no topo", r5[0].id, "MLB3");
    conferir("e a lista inteira é a da rota antiga", r5, comoEraAntes(dir));

    console.log("\n6. o cache não cresce com o que foi apagado");
    conferir("uma entrada por .json que existe hoje na pasta", Lista.estatisticas().entradas,
      fs.readdirSync(dir).filter(function (n) { return /\.json$/.test(n); }).length);
    conferir("pasta que não existe: lista vazia, sem erro",
      await Lista.listar(path.join(TMP, "nao-existe")), []);
    var rdOriginal=fs.readdirSync,erroPasta=null;
    try{fs.readdirSync=function(){var e=new Error("acesso negado");e.code="EACCES";throw e;};await Lista.listar(dir);}catch(e){erroPasta=e.code;}finally{fs.readdirSync=rdOriginal;}
    conferir("pasta inacessível rejeita, não lista vazia",erroPasta,"EACCES");
    var dirFalha=path.join(TMP,"falha-leitura"),arqFalha=path.join(dirFalha,"MLB99.json");fs.mkdirSync(dirFalha);gravar(dirFalha,"MLB99.json",conferencia("2026-10-17T01:00:00Z",1,1,1));
    var rfOriginal=fs.readFileSync,erroArquivo=null;
    try{fs.readFileSync=function(p){if(String(p)===arqFalha){var e=new Error("acesso negado");e.code="EACCES";throw e;}return rfOriginal.apply(this,arguments);};await Lista.listar(dirFalha);}catch(e){erroArquivo=e.code;}finally{fs.readFileSync=rfOriginal;}
    conferir("arquivo inacessível rejeita, não resultado parcial",erroArquivo,"EACCES");
    fs.writeFileSync(arqFalha,'{"conferenciaFicha":');var erroJson=false;try{await Lista.listar(dirFalha);}catch(e){erroJson=true;}
    conferir("conferência truncada não é lista completa",erroJson,true);
    fs.writeFileSync(arqFalha,'{"candidatos":');var erroSemChave=false;try{await Lista.listar(dirFalha);}catch(e){erroSemChave=true;}
    conferir("JSON truncado antes do veredito também é indisponível",erroSemChave,true);
    var resultadosInvalidos=[
      {conferenciaFicha:{},candidatos:null},
      {conferenciaFicha:{},candidatos:{}},
      {conferenciaFicha:{},candidatos:[null]},
      {conferenciaFicha:{},candidatos:[{conferencia:{falhou:"tipo"}}]},
      {conferenciaFicha:{},candidatos:[{conferencia:{aprovado:"sim"}}]},
      {conferenciaFicha:{},candidatos:[{visaoMatch:"sim"}]},
      {conferenciaFicha:{exigencias:"tipo"},candidatos:[]},
      {conferenciaFicha:false,candidatos:[]},
      {conferenciaFicha:{},candidatos:[{visaoMatch:false,conferencia:{aprovado:true}}]},
      {conferenciaFicha:{},candidatos:[{visaoMatch:true,conferencia:{aprovado:false}}]},
      {conferenciaFicha:{},candidatos:[{visaoMatch:true,conferencia:{falhou:["tipo"]}}]}
    ];
    for(var ri=0;ri<resultadosInvalidos.length;ri++){
      fs.writeFileSync(arqFalha,JSON.stringify(resultadosInvalidos[ri]));var estruturaNegada=null;
      try{await Lista.listar(dirFalha);}catch(e){estruturaNegada=e.code;}
      conferir("resultado estruturalmente invalido nao vira placar "+ri,estruturaNegada,"CONFERENCIA_INVALIDA");
    }
    fs.writeFileSync(arqFalha,JSON.stringify({conferenciaFicha:{},candidatos:[]}));
    var resultadoVazioValido=await Lista.listar(dirFalha);
    conferir("resultado vazio valido continua zero candidatos",resultadoVazioValido[0].candidatos,0);
    var avancos=[];await Lista.listar(dir,function(lidos,total){avancos.push([lidos,total]);});
    conferir("progresso conta arquivos realmente processados",avancos[avancos.length-1],[fs.readdirSync(dir).filter(function(n){return /\.json$/.test(n);}).length,fs.readdirSync(dir).filter(function(n){return /\.json$/.test(n);}).length]);

    console.log("\n7. ponta a ponta: o server.js de verdade, cache dentro do processo");
    var inst = montarInstalacao();
    var resInst = path.join(inst, "dados", "resultados");
    gravar(resInst, "MLB11.json", conferencia("2026-09-01T10:00:00Z", 1, 1, 2), velho);
    gravar(resInst, "MLB12.json", { id: "MLB12", candidatos: [] }, velho);
    var log = path.join(TMP, "leituras.log");
    /* entre aspas, o NODE_OPTIONS trata a barra invertida como escape: o
       caminho do Windows vai com barras normais, que o Node também aceita */
    var espiao = montarEspiao().split(path.sep).join("/");
    servidor = await ServidorDeTeste.subir({ raiz: inst, env: {
      NODE_OPTIONS: "--require \"" + espiao + "\"", ESPIAO_LEITURAS: log,
      ESPIAO_FALHA_BASE:path.join(TMP,"falha-base"),ESPIAO_FALHA_RESULTADOS:path.join(TMP,"falha-resultados"),ESPIAO_LIBERAR_SNAPSHOT:path.join(TMP,"liberar-snapshot") } });
    var p1 = await getJson(servidor.porta, "/api/conferencia");
    /* Desde 01/10/2026 a rota acrescenta, por produto, ONDE ele está — na base,
       na busca de agora, se virou card (ondeEstaCadaConferencia, no server.js;
       quem cobra é a testar-historico-interrompido.js). O resumo de cada
       arquivo, que é o que o cache guarda, tem de seguir sendo o da rota antiga. */
    function semOnde(lista) {
      return (lista || []).map(function (c) {
        var x = Object.assign({}, c);
        delete x.naBase; delete x.daBuscaAtual; delete x.viraramCard;
        return x;
      });
    }
    conferir("a rota devolve o mesmo que a rota antiga (fora os campos de onde está)",
      semOnde(p1.conferencias), comoEraAntes(resInst));
    conferir("e diz onde está cada uma", (p1.conferencias || []).every(function (c) {
      return typeof c.naBase === "boolean" && typeof c.daBuscaAtual === "boolean" && typeof c.viraramCard === "boolean";
    }), true);
    conferir("(o espião viu a primeira carga ler os 2 arquivos)", leituras(log), 2);
    var l0 = leituras(log);
    await getJson(servidor.porta, "/api/conferencia");
    conferir("a segunda carga pela rota não relê nenhum arquivo", leituras(log) - l0, 0);
    gravar(resInst, "MLB13.json", conferencia("2026-09-09T10:00:00Z", 2, 2, 2), velho);
    gravar(resInst, "MLB11.json", conferencia("2026-09-01T10:00:00Z", 0, 2, 2), velho + HORA);
    var l1 = leituras(log);
    var p2 = await getJson(servidor.porta, "/api/conferencia");
    conferir("na carga seguinte, só o novo e o regravado são lidos", leituras(log) - l1, 2);
    conferir("a conferência gravada depois do cache aparece na carga seguinte",
      p2.conferencias.map(function (c) { return c.id; }), ["MLB13", "MLB11"]);
    conferir("e a regravada vem com o veredito novo", p2.conferencias[1].aprovados, 0);
    conferir("quem respondeu foi o servidor desta trava", await servidor.aindaEhOMeu(), true);
    var snaps=path.join(inst,"dados","base","snapshots");fs.mkdirSync(snaps,{recursive:true});
    ["MLB11","MLB13"].forEach(function(id){fs.writeFileSync(path.join(snaps,id+".jsonl"),JSON.stringify({quando:"2026-09-10T00:00:00Z",fornecedores:[{visaoMatch:true,conferencia:{aprovado:true}}]})+"\n");});
    var leituraPendente=getJson(servidor.porta,"/api/conferencia"),durante=null;
    for(var tentativa=0;tentativa<100;tentativa++){durante=await getJson(servidor.porta,"/api/conferencia-progresso");if(durante.rodando&&durante.etapa==="placares")break;await new Promise(function(r){setTimeout(r,20);});}
    conferir("carga fria oferece progresso real enquanto a leitura aguarda I/O",!!(durante&&durante.rodando&&durante.total===2&&durante.lidos<2),true);
    fs.writeFileSync(path.join(TMP,"liberar-snapshot"),"ok");await leituraPendente;
    var terminou=await getJson(servidor.porta,"/api/conferencia-progresso");
    conferir("progresso termina na contagem realmente lida",[terminou.rodando,terminou.lidos,terminou.total],[false,2,2]);
    var arqTruncado=path.join(snaps,"MLB11.jsonl"),snapshotLegivel=fs.readFileSync(arqTruncado,"utf8");
    fs.writeFileSync(arqTruncado,'{"quando":"2026-09-10",');
    var resumoTruncado=await respostaDaRota(servidor.porta,"/api/conferencia");
    conferir("lista nao substitui snapshot truncado por placar de outra busca",[resumoTruncado.status,!!resumoTruncado.body.erro,resumoTruncado.body.conferencias],[503,true,undefined]);
    var detalheTruncado=await respostaDaRota(servidor.porta,"/api/conferencia?id=MLB11");
    conferir("detalhe nao substitui snapshot truncado por resultados de trabalho",[detalheTruncado.status,!!detalheTruncado.body.erro,detalheTruncado.body.candidatos],[503,true,undefined]);
    fs.writeFileSync(arqTruncado,JSON.stringify({quando:"2026-09-10",pedido:"busca-antiga",fornecedores:{},recusados:[]})+'\n');
    var listaInvalida=await respostaDaRota(servidor.porta,"/api/conferencia"),detalheInvalido=await respostaDaRota(servidor.porta,"/api/conferencia?id=MLB11");
    conferir("estrutura invalida e indisponivel nos dois caminhos",[listaInvalida.status,detalheInvalido.status],[503,503]);
    fs.writeFileSync(arqTruncado,JSON.stringify({quando:"2026-09-10",pedido:"busca-antiga",fornecedores:[],recusados:[]})+'\n');
    var listaVazia=await getJson(servidor.porta,"/api/conferencia"),detalheVazio=await respostaDaRota(servidor.porta,"/api/conferencia?id=MLB11");
    var placarVazio=listaVazia.conferencias.filter(function(c){return c.id==="MLB11";})[0];
    conferir("snapshot vazio valido conserva placar zero da busca antiga",[placarVazio.aprovados,placarVazio.julgados,placarVazio.candidatos],[0,0,0]);
    conferir("detalhe vazio valido nao mostra candidatos do arquivo de trabalho",[detalheVazio.status,detalheVazio.body.candidatos],[200,[]]);
    var arqResultadoInvalido=path.join(resInst,"MLB14.json");
    for(var rp=0;rp<resultadosInvalidos.length;rp++){
      fs.writeFileSync(arqResultadoInvalido,JSON.stringify(resultadosInvalidos[rp]));
      var li=await respostaDaRota(servidor.porta,"/api/conferencia"),de=await respostaDaRota(servidor.porta,"/api/conferencia?id=MLB14");
      conferir("resultado invalido nao chega como numero na lista nem detalhe "+rp,[li.status,de.status],[503,503]);
    }
    fs.writeFileSync(arqResultadoInvalido,JSON.stringify({conferenciaFicha:{},candidatos:[]}));
    var zeroResultado=await getJson(servidor.porta,"/api/conferencia"),zeroDetalhe=await respostaDaRota(servidor.porta,"/api/conferencia?id=MLB14");
    conferir("resultado vazio valido conserva zero nas duas rotas",[zeroResultado.conferencias.filter(function(c){return c.id==="MLB14";})[0].candidatos,zeroDetalhe.status,zeroDetalhe.body.candidatos],[0,200,[]]);
    var formatosAceitos=[{conferencia:{aprovado:true}},{conferencia:{aprovado:false}},{conferencia:{falhou:[],duvida:[],cumpre:["tipo"]}},{visaoMatch:true,conferencia:{falhou:[],duvida:[]}}];
    for(var fa=0;fa<formatosAceitos.length;fa++){
      var aprovadoEsperado=fa===1?0:1;
      fs.writeFileSync(arqResultadoInvalido,JSON.stringify({conferenciaFicha:{quando:"2026-10-17",exigencias:["tipo"]},candidatos:[formatosAceitos[fa]]}));
      var listaFormato=await getJson(servidor.porta,"/api/conferencia"),detalheFormato=await getJson(servidor.porta,"/api/conferencia?id=MLB14");
      conferir("lista e detalhe interpretam o mesmo formato aceito "+fa,
        [listaFormato.conferencias.filter(function(c){return c.id==="MLB14";})[0].aprovados,detalheFormato.candidatos.filter(function(c){return c.aprovado===true;}).length],[aprovadoEsperado,aprovadoEsperado]);
      var arqFormatoSnapshot=path.join(snaps,"MLB14.jsonl");
      fs.writeFileSync(arqFormatoSnapshot,JSON.stringify({quando:"2026-09-10",pedido:"busca-antiga",fornecedores:[formatosAceitos[fa]],recusados:[]})+'\n');
      var listaArquivo=await getJson(servidor.porta,"/api/conferencia"),detalheArquivo=await getJson(servidor.porta,"/api/conferencia?id=MLB14");
      conferir("snapshot usa a mesma aprovacao na lista e no detalhe "+fa,
        [listaArquivo.conferencias.filter(function(c){return c.id==="MLB14";})[0].aprovados,detalheArquivo.candidatos.filter(function(c){return c.aprovado===true;}).length],[aprovadoEsperado,aprovadoEsperado]);
      fs.writeFileSync(arqFormatoSnapshot,JSON.stringify({quando:"2026-09-10",pedido:"busca-antiga",fornecedores:[],recusados:[formatosAceitos[fa]]})+'\n');
      var listaRecusa=await getJson(servidor.porta,"/api/conferencia"),detalheRecusa=await getJson(servidor.porta,"/api/conferencia?id=MLB14");
      conferir("snapshot nao substitui veredito de recusado ao projetar detalhe "+fa,
        [listaRecusa.conferencias.filter(function(c){return c.id==="MLB14";})[0].aprovados,detalheRecusa.candidatos.filter(function(c){return c.aprovado===true;}).length],[aprovadoEsperado,aprovadoEsperado]);
      fs.unlinkSync(arqFormatoSnapshot);
    }
    fs.writeFileSync(arqTruncado,snapshotLegivel);
    fs.writeFileSync(path.join(TMP,"falha-base"),"ok");var hFalhou=await respostaDaRota(servidor.porta,"/api/historico");
    conferir("rota de histórico não responde vazio200 para EACCES",[hFalhou.status,!!hFalhou.body.erro,hFalhou.body.resumo],[503,true,undefined]);
    var detalheFalhou=await respostaDaRota(servidor.porta,"/api/conferencia?id=MLB11");
    conferir("detalhe nao troca snapshot indisponivel pelo arquivo de outra busca",
      [detalheFalhou.status,!!detalheFalhou.body.erro,detalheFalhou.body.candidatos],[503,true,undefined]);
    fs.unlinkSync(path.join(TMP,"falha-base"));fs.writeFileSync(path.join(TMP,"falha-resultados"),"ok");
    var cFalhou=await respostaDaRota(servidor.porta,"/api/conferencia");
    conferir("rota de conferências propaga EACCES da pasta",[cFalhou.status,!!cFalhou.body.erro,cFalhou.body.conferencias],[503,true,undefined]);
  } catch (e) {
    erros++;
    console.log("  ERRO a trava parou: " + e.message + (e.saida ? "\n" + e.saida : ""));
  } finally {
    if (servidor) servidor.encerrar();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }

  console.log("");
  console.log(erros ? "FALHOU: " + erros + " de " + casos + " caso(s)"
    : "OK: " + casos + " caso(s) — a lista reaproveita o que não mudou e enxerga o que mudou.");
  process.exit(erros ? 1 : 0);
})();
