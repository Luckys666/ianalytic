/* ============================================================
   conferir-lote.js — toda linha do MCP tem que ter destino

   Confere a aritmetica da classificacao:

       agrupados + descartados = linhas devolvidas pelo MCP

   Existe porque eu errei essa conta TRES vezes seguidas na busca
   "fone de ouvido": deixei 39 linhas sem classificar, contei
   linhas de texto como se fossem anuncios, e conferi com um regex
   que casava com pedaco de URL de imagem (MLB111645934091 dentro
   do link da foto) — deu 117 IDs numa consulta de 100.

   Contar de cabeca sempre produziu numero com cara de fato.
   Agora ou fecha, ou o script falha alto.

       node scripts/conferir-lote.js

   Le fila/raw-ids.txt (os IDs verbatim da resposta do MCP)
   e todos os fila/*.json que tenham "grupos".
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var FILA = path.join(RAIZ, "dados", "fila");
var BRUTO = path.join(FILA, "raw-ids.txt");

/* ID de anuncio: MLB + 7 a 10 digitos, isolado.
   NAO usar regex no texto inteiro: as URLs de imagem trazem
   trechos como MLB111645934091 e inflam a contagem. */
var ID = /^MLB\d{7,10}$/;

function idsBrutos() {
  if (!fs.existsSync(BRUTO)) {
    console.error("FALTA " + path.relative(RAIZ, BRUTO) + ".");
    console.error("Grave os IDs da resposta do MCP ANTES de classificar —");
    console.error("versao ja agrupada nao serve de original para conferencia.");
    process.exit(1);
  }
  var lista = fs.readFileSync(BRUTO, "utf8").split(/\s+/).filter(function (s) {
    return ID.test(s);
  });
  var unico = {};
  lista.forEach(function (i) { unico[i] = 1; });
  return { lista: lista, set: unico, n: Object.keys(unico).length };
}

/* le so os campos estruturados — nunca o texto solto */
function classificados() {
  var grupos = {}, descartes = {}, arquivos = [];

  fs.readdirSync(FILA).filter(function (f) { return /\.json$/.test(f); })
    .forEach(function (f) {
      var j;
      try { j = JSON.parse(fs.readFileSync(path.join(FILA, f), "utf8").replace(/^﻿/, "")); }
      catch (e) { return; }
      /* dois formatos contam como destino: arquivo de grupos e
         arquivo de alvos (jobs). Alvo varrido tambem tem destino —
         a primeira versao so olhava 'grupos' e acusou 100 linhas
         orfas numa busca que estava inteira. */
      var temGrupos = Array.isArray(j.grupos);
      var temAlvos = Array.isArray(j) || (j && Array.isArray(j.alvos));
      var alvos = Array.isArray(j) ? j : (j && j.alvos);
      if (!temGrupos && !temAlvos) return;
      arquivos.push(f);

      if (temGrupos) {
        j.grupos.forEach(function (g) {
          (g.anuncios || []).forEach(function (a) {
            if (a && ID.test(a.id)) grupos[a.id] = g.chave || f;
          });
        });
      }
      if (alvos) {
        alvos.forEach(function (a) {
          if (a && ID.test(a.id)) grupos[a.id] = f;
        });
      }

      /* descartes sao texto livre: aqui o regex vale, mas ancorado
         em limite de palavra e com o mesmo formato de ID */
      Object.keys(j).filter(function (k) { return /^descartad/i.test(k); })
        .forEach(function (k) {
          (j[k] || []).join(" ").split(/[\s,;·—]+/).forEach(function (t) {
            if (ID.test(t)) descartes[t] = f;
          });
        });
    });

  return { grupos: grupos, descartes: descartes, arquivos: arquivos };
}

var bruto = idsBrutos();
var c = classificados();

var temDestino = {};
Object.keys(c.grupos).forEach(function (i) { temDestino[i] = "grupo"; });
Object.keys(c.descartes).forEach(function (i) { temDestino[i] = temDestino[i] || "descarte"; });

var semDestino = bruto.lista.filter(function (i) { return !temDestino[i]; });
var forasteiros = Object.keys(temDestino).filter(function (i) { return !bruto.set[i]; });

console.log("arquivos lidos      : " + c.arquivos.join(", "));
console.log("linhas do MCP       : " + bruto.n);
console.log("em grupo            : " + Object.keys(c.grupos).length);
console.log("descartados         : " + Object.keys(c.descartes).length);
console.log("");

if (forasteiros.length) {
  console.log("classificados que NAO estao na resposta bruta: " + forasteiros.length);
  console.log("  (normal se houve mais de uma consulta com filtros diferentes)");
  forasteiros.slice(0, 12).forEach(function (i) { console.log("    " + i); });
  if (forasteiros.length > 12) console.log("    … +" + (forasteiros.length - 12));
  console.log("");
}

if (semDestino.length) {
  console.error("FALHOU: " + semDestino.length + " linha(s) sem destino.");
  console.error("Toda linha vira produto ou vira descarte com motivo. Nao existe terceira gaveta.");
  semDestino.forEach(function (i) { console.error("    " + i); });
  process.exit(1);
}

console.log("OK · toda linha da resposta tem destino.");
