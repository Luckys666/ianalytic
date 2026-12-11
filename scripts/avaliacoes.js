/* Avaliacoes oficiais: resumo e serie possuem estados independentes. */
var fs=require("fs"),path=require("path");
var D=require("../nucleo/demanda.js"),V=require("./visitas.js");
var FILA=process.env.JOOM_DEMANDA_DIR || path.join(__dirname,"..","dados","fila");
function causa(e) { return /timeout|abort/i.test((e.name || "")+" "+(e.message || "")) ? "timeout" : "erro_rede"; }
/* Sem transporte explícito, registra indisponibilidade sem rede.
   A injeção de api conserva a leitura de fixtures históricas nos testes. */
async function coletar(f,refs,api,quando) {
  quando=quando || new Date().toISOString(); var itens={},estados={},erros={};
  function estado(v,m) { return D.normalizar({estado:m ? "indisponivel" : "medida",motivo:m || null,valor:v,pedido:f.pedido,quando:quando,fonte:"mercado_livre",escopo:"desconhecido"}); }
  for (var id of V.idsDaFila(f,refs)) {
    if (!api) { estados[id]=estado(null,"nao_informado_ml"); erros[id]="nao_informado_ml"; continue; }
    if (!api.disponivel()) { estados[id]=estado(null,"sem_conta"); erros[id]="sem_conta"; continue; }
    var a=null,motivo=null,completa=false;
    for (var pagina=0;pagina<12;pagina++) {
      try {
        var r=await api.chamar("/reviews/item/"+id+"?limit=50&offset="+pagina*50);
        if (!r.ok) { motivo=String(r.status); break; }
        var b=await r.json();
        if (!b.paging || typeof b.paging.total!=="number" || !isFinite(b.paging.total) || b.paging.total<0 || !Array.isArray(b.reviews)) { motivo="resposta_invalida"; break; }
        if (!a) { var rl=b.rating_levels; a={total:b.paging.total,media:typeof b.rating_average==="number" ? b.rating_average : null,paginadas:0,estrelas:rl ? [rl.one_star || 0,rl.two_star || 0,rl.three_star || 0,rl.four_star || 0,rl.five_star || 0] : null,porMes:{}}; }
        b.reviews.forEach(function(rev) { var mes=String(rev.date_created || "").slice(0,7); if (mes) { a.porMes[mes]=(a.porMes[mes] || 0)+1; a.paginadas++; } });
        var teto=b.paging.total_pageable!=null ? b.paging.total_pageable : b.paging.total;
        if (b.reviews.length<50 || (pagina+1)*50>=teto) { completa=a.paginadas>=a.total; break; }
        await api.dormir(200);
      } catch(e) { motivo=causa(e); break; }
    }
    if (!a) { estados[id]=estado(null,motivo || "ausente"); erros[id]=motivo || "ausente"; }
    else {
      itens[id]=a; estados[id]=estado(a.total);
      var se=estado(a.paginadas); se.estado=completa ? "medida" : "parcial"; se.motivo=motivo || (completa ? null : "paginacao_parcial"); se.serie=a.porMes;
      se.cobertura={medidos:a.paginadas,total:a.total};
      estados[id].componentes={serie:se}; if(motivo) erros[id]=motivo;
    }
    await api.dormir(200);
  }
  return {pedido:f.pedido,geradoEm:quando,fonte:"mercado_livre",itens:itens,erros:erros,estados:estados,resumoDemanda:D.resumir(Object.values(estados))};
}
async function main() {
  function ler(n) { return JSON.parse(fs.readFileSync(path.join(FILA,n),"utf8").replace(/^\uFEFF/,"")); }
  var f=ler("meli.json"),refs={}; try { refs=ler("referencias.json"); } catch(e) { /* opcional */ }
  var saida=await coletar(f,refs); fs.writeFileSync(path.join(FILA,"avaliacoes.json"),JSON.stringify(saida,null,2),"utf8");
  console.log("Avaliacoes: "+Object.keys(saida.itens).length+" anuncios medidos; "+Object.keys(saida.erros).length+" com falha ou serie parcial.");
}
module.exports={coletar:coletar};
if(require.main===module) main().catch(function() { console.error("Nao foi possivel medir avaliacoes desta fila; refaca a busca para recuperar a medicao."); process.exitCode=1; });
