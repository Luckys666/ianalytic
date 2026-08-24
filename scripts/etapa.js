/* ============================================================
   etapa.js — marca uma etapa do pedido atual

   O painel mostra a % lendo pedidos/<id>/progresso.json. Enquanto
   quem atualizava esse arquivo era EU, ele travava: na busca
   "fone de ouvido" ficou em 13% do inicio ao fim porque eu
   simplesmente esqueci. Agora sao os proprios scripts da esteira
   que marcam, e a % anda sozinha.

       node scripts/etapa.js <chave> "detalhe"      → marca feito
       node scripts/etapa.js <chave> "detalhe" ndo  → marca rodando

   Chaves: recebido modo filtro anuncios venda viabilidade imagem
           identidade variantes roi painel
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");

/* mesma lista que o server.js usa — ver scripts/etapas-lista.js */
var ETAPAS = require("./etapas-lista.js").map(function (e) {
  return [e.chave, e.titulo];
});

function pedidoAtual() {
  var ultimo = path.join(RAIZ, "dados", "pedidos", "ULTIMO.json");
  if (!fs.existsSync(ultimo)) return null;
  var j = JSON.parse(fs.readFileSync(ultimo, "utf8").replace(/^﻿/, ""));
  return path.join(RAIZ, "dados", "pedidos", j.id);
}

function marcar(chave, detalhe, estado) {
  var pasta = pedidoAtual();
  if (!pasta || !fs.existsSync(pasta)) return false;

  var arq = path.join(pasta, "progresso.json");
  var atual = { etapas: [] };
  if (fs.existsSync(arq)) {
    try { atual = JSON.parse(fs.readFileSync(arq, "utf8").replace(/^﻿/, "")); }
    catch (e) { /* arquivo corrompido: reconstroi */ }
  }

  var porChave = {};
  (atual.etapas || []).forEach(function (e) { porChave[e.chave] = e; });

  var achou = false;
  var etapas = ETAPAS.map(function (def) {
    var e = porChave[def[0]] || { chave: def[0], titulo: def[1], detalhe: "", estado: "pendente" };
    e.titulo = def[1];
    if (def[0] === chave) {
      achou = true;
      e.detalhe = detalhe || e.detalhe;
      e.estado = estado || "feito";
    }
    return e;
  });

  /* etapa marcada implica que as anteriores terminaram — senao a
     barra anda para tras quando um passo e pulado */
  var corte = ETAPAS.map(function (d) { return d[0]; }).indexOf(chave);
  if (corte > -1) {
    etapas.forEach(function (e, i) {
      if (i < corte && e.estado !== "feito") e.estado = "feito";
    });
  }

  fs.writeFileSync(arq, JSON.stringify({
    pedido: path.basename(pasta),
    atualizadoEm: new Date().toISOString(),
    etapas: etapas
  }, null, 2), "utf8");

  return achou;
}

var chave = process.argv[2];
var detalhe = process.argv[3] || "";
var estado = process.argv[4] === "ndo" ? "rodando" : "feito";

if (!chave) {
  console.error("uso: node scripts/etapa.js <chave> \"detalhe\" [ndo]");
  process.exit(1);
}

if (marcar(chave, detalhe, estado)) {
  console.log("etapa '" + chave + "' → " + estado);
} else {
  console.error("chave desconhecida ou nenhum pedido ativo: " + chave);
  process.exit(1);
}
