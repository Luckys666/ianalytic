"use strict";

function invalida() {
  var erro=new Error("Estrutura da conferência inválida");
  erro.code="CONFERENCIA_INVALIDA";
  throw erro;
}
function objeto(v){return !!v&&typeof v==="object"&&!Array.isArray(v);}
function validarCandidatos(lista) {
  if(!Array.isArray(lista))invalida();
  lista.forEach(function(c){
    if(!objeto(c))invalida();
    if(c.visaoMatch!=null&&typeof c.visaoMatch!=="boolean")invalida();
    var v=c.conferencia;
    if(v==null)return;
    if(!objeto(v))invalida();
    if(v.aprovado!=null&&typeof v.aprovado!=="boolean")invalida();
    ["cumpre","falhou","duvida"].forEach(function(chave){if(v[chave]!=null&&!Array.isArray(v[chave]))invalida();});
    if(typeof v.aprovado==="boolean"&&typeof c.visaoMatch==="boolean"&&v.aprovado!==c.visaoMatch)invalida();
    if((v.aprovado===true||c.visaoMatch===true)&&(v.falhou||[]).length)invalida();
  });
}
function julgado(c) {
  var v=c&&c.conferencia;
  return !!v&&((Array.isArray(v.falhou)&&Array.isArray(v.duvida))||typeof v.aprovado==="boolean"||!!(v.falhou||[]).length||!!(v.duvida||[]).length||!!(v.cumpre||[]).length);
}
function aprovado(c) {
  if(!julgado(c))return null;
  var v=c.conferencia;
  if(typeof v.aprovado==="boolean")return v.aprovado;
  if(typeof c.visaoMatch==="boolean")return c.visaoMatch;
  return Array.isArray(v.falhou)&&v.falhou.length===0;
}
function validarResultado(r) {
  if(!objeto(r))invalida();
  validarCandidatos(r.candidatos);
  var ficha=r.conferenciaFicha;
  if(ficha==null)return;
  if(!objeto(ficha))invalida();
  if(ficha.exigencias!=null&&!Array.isArray(ficha.exigencias))invalida();
  if(ficha.quando!=null&&typeof ficha.quando!=="string")invalida();
}
module.exports={validarCandidatos:validarCandidatos,validarResultado:validarResultado,julgado:julgado,aprovado:aprovado};
