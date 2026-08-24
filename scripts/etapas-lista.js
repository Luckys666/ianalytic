/* ============================================================
   etapas-lista.js — a lista de etapas, em UM lugar só

   Existia duplicada: o server.js tinha 10 etapas (com "categorias")
   e o etapa.js tinha 11 (com "modo" e "filtro", sem "categorias").
   Enquanto ninguém marcava progresso a divergência ficou invisível;
   na primeira marcação a lista inteira trocaria de nome na tela.

   Quem mexer aqui mexe nos dois de uma vez. As chaves são contrato
   com pedidos/<id>/progresso.json — renomear chave invalida o
   progresso dos pedidos já gravados.
   ============================================================ */

module.exports = [
  { chave: "recebido",    titulo: "Pedido recebido" },
  { chave: "modo",        titulo: "Modo identificado" },
  { chave: "filtro",      titulo: "Filtro aplicado no JoomPulse" },
  { chave: "anuncios",    titulo: "Anúncios irmãos conferidos na foto" },
  { chave: "venda",       titulo: "Preço e demanda por produto" },
  { chave: "viabilidade", titulo: "Custo-teto para dar lucro" },
  { chave: "imagem",      titulo: "Busca por imagem na JoomPro" },
  { chave: "identidade",  titulo: "Candidatos conferidos" },
  { chave: "variantes",   titulo: "Variantes e preços reais" },
  { chave: "roi",         titulo: "ROI e margens por fornecedor" },
  { chave: "painel",      titulo: "Painel atualizado" }
];
