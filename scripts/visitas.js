/* Visitas por anuncio: falha nunca significa zero medido. */
var fs = require("fs"), path = require("path");
var D = require("../nucleo/demanda.js");
var FILA = process.env.JOOM_DEMANDA_DIR || path.join(__dirname, "..", "dados", "fila");
function ler(n) { return JSON.parse(fs.readFileSync(path.join(FILA,n),"utf8").replace(/^\uFEFF/,"")); }
function causa(e) { return /timeout|abort/i.test((e.name || "") + " " + (e.message || "")) ? "timeout" : "erro_rede"; }
function idsDaFila(f, refs) {
  var ids = (f.produtos || []).map(function(p) { return p.id; });
  Object.keys(refs || {}).filter(function(k) { return k[0] !== "_"; }).forEach(function(k) { (refs[k] || []).forEach(function(r) { ids.push(r.id); }); });
  return ids.filter(function(id,i) { return id && ids.indexOf(id) === i; });
}
/* Sem transporte explícito, registra indisponibilidade sem rede.
   A injeção de api conserva a leitura de fixtures históricas nos testes. */
async function coletar(f, refs, api, quando) {
  quando = quando || new Date().toISOString();
  var itens = {}, estados = {}, erros = {};
  function estado(v,m) { return D.normalizar({estado:m ? "indisponivel" : "medida", motivo:m || null, valor:v, pedido:f.pedido, quando:quando, fonte:"mercado_livre", escopo:"desconhecido"}); }
  for (var id of idsDaFila(f,refs)) {
    if (!api) { estados[id]=estado(null,"nao_informado_ml"); erros[id]="nao_informado_ml"; continue; }
    if (!api.disponivel()) { estados[id]=estado(null,"sem_conta"); erros[id]="sem_conta"; continue; }
    try {
      var r=await api.chamar("/items/"+id+"/visits/time_window?last=150&unit=day");
      if (!r.ok) { estados[id]=estado(null,String(r.status)); erros[id]=String(r.status); continue; }
      var b=await r.json();
      if (!Array.isArray(b.results) || b.results.some(function(d) { return !d.date || typeof d.total !== "number" || !isFinite(d.total) || d.total<0; })) { estados[id]=estado(null,"resposta_invalida"); erros[id]="resposta_invalida"; continue; }
      var serie={}, v150=0;
      b.results.forEach(function(d) { var dia=String(d.date).slice(0,10); serie[dia]=(serie[dia] || 0)+d.total; v150+=d.total; });
      var corte=new Date(Date.parse(quando)-30*86400000).toISOString().slice(0,10);
      var v30=Object.keys(serie).reduce(function(n,d) { return n+(d>=corte ? serie[d] : 0); },0);
      var hist=estado(null,"ausente");
      try {
        await api.dormir(250); var h=await api.chamar("/visits/items?ids="+id);
        if (h.ok) { var bh=await h.json(); hist=estado(bh[id],typeof bh[id]==="number" && isFinite(bh[id]) && bh[id]>=0 ? null : "resposta_invalida"); }
        else hist=estado(null,String(h.status));
      } catch(e) { hist=estado(null,causa(e)); }
      estados[id]=estado(v30); estados[id].serie=serie;
      estados[id].janela={dias:150,de:b.date_from || null,ate:b.date_to || null};
      estados[id].componentes={visitasTotal:hist};
      itens[id]={visitas30d:v30,visitas150d:v150,mediaDia:Math.round(v30/30),visitasTotal:hist.valor,porDia:serie};
    } catch(e) { estados[id]=estado(null,causa(e)); erros[id]=causa(e); }
    await api.dormir(250);
  }
  return {pedido:f.pedido,geradoEm:quando,fonte:"mercado_livre",janelaDias:150,itens:itens,erros:erros,estados:estados,resumoDemanda:D.resumir(Object.values(estados))};
}
async function main() {
  var f=ler("meli.json"),refs={}; try { refs=ler("referencias.json"); } catch(e) { /* opcional */ }
  var saida=await coletar(f,refs);
  fs.writeFileSync(path.join(FILA,"visitas.json"),JSON.stringify(saida,null,2),"utf8");
  console.log("Visitas: "+Object.keys(saida.itens).length+" anuncios medidos; "+Object.keys(saida.erros).length+" indisponiveis. Falha nao representa zero.");
}
module.exports={coletar:coletar,idsDaFila:idsDaFila};
if (require.main===module) main().catch(function() { console.error("Nao foi possivel medir visitas desta fila; refaca a busca para recuperar a medicao."); process.exitCode=1; });
