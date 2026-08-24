/* ============================================================
   visitas.js — demanda real: visitas dos anúncios no Mercado Livre

   Vendas/mês é estimado; visita é medida. Para cada produto
   analisado (fila/meli.json) e cada anúncio de referência
   confirmado (fila/referencias.json), consulta a API oficial:

     GET /items/{id}/visits/time_window?last=150&unit=day → série diária
     GET /visits/items?ids={id}                           → 2 anos

   A série diária alimenta o gráfico de demanda do painel; dela
   também sai o corte de 30 dias mostrado nos cards.

   Autenticação: scripts/meli-auth.js (tokens da integração MCP).

   Saída: fila/visitas.json — montar-data.js injeta no data.js.

       node scripts/visitas.js
   ============================================================ */

var fs = require("fs");
var path = require("path");
var meli = require("./meli-auth");

var RAIZ = path.join(__dirname, "..");
var JANELA_DIAS = 150; /* máximo que a API aceita */
var PAUSA_MS = 250;    /* respiro entre chamadas pra não tomar 429 */

function lerJson(p) {
  return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
}

function marcarEtapa(chave, detalhe) {
  try {
    require("child_process").execFileSync(process.execPath,
      [path.join(__dirname, "etapa.js"), chave, detalhe], { stdio: "ignore" });
  } catch (e) { /* progresso é cosmético: nunca derruba a esteira */ }
}

/* a API só lista dias COM visita; o mapa fica esparso de propósito */
function lerJanela(corpo) {
  var porDia = {};
  var total = 0;
  (corpo.results || []).forEach(function (d) {
    var dia = String(d.date || "").slice(0, 10);
    if (!dia) return;
    porDia[dia] = (porDia[dia] || 0) + (d.total || 0);
    total += d.total || 0;
  });
  return { porDia: porDia, total: total, de: corpo.date_from, ate: corpo.date_to };
}

function somaDesde(porDia, corteIso) {
  var soma = 0;
  Object.keys(porDia).forEach(function (dia) {
    if (dia >= corteIso) soma += porDia[dia];
  });
  return soma;
}

async function main() {
  /* A conta do ML é opcional: sem ela o painel roda, só não corta nem ordena
     por demanda. Sair com erro aqui faria um recurso opcional parecer avaria. */
  if (!meli.disponivel()) {
    console.log("conta do Mercado Livre não conectada — pulando a medição de visitas.");
    console.log("  O painel segue funcionando, sem o filtro de demanda.");
    console.log("  Para ligar: node scripts/conectar-ml.js");
    return;
  }

  var meliFila = lerJson(path.join(RAIZ, "dados", "fila", "meli.json"));
  var refs = {};
  try { refs = lerJson(path.join(RAIZ, "dados", "fila", "referencias.json")); }
  catch (e) { /* sem referências: mede só os anúncios alvo */ }

  /* ids únicos: anúncios alvo + toda referência confirmada */
  var ids = [];
  meliFila.produtos.forEach(function (p) {
    if (ids.indexOf(p.id) === -1) ids.push(p.id);
  });
  Object.keys(refs).forEach(function (k) {
    if (k.charAt(0) === "_") return; /* _nota e afins */
    (refs[k] || []).forEach(function (r) {
      if (r.id && ids.indexOf(r.id) === -1) ids.push(r.id);
    });
  });

  var corte30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  console.log("visitas de " + ids.length + " anúncios (série de " +
    JANELA_DIAS + " dias + total) …");

  var itens = {};
  var erros = {};
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i];
    var r1 = await meli.chamar("/items/" + id +
      "/visits/time_window?last=" + JANELA_DIAS + "&unit=day");
    if (!r1.ok) {
      erros[id] = "HTTP " + r1.status + " na janela de " + JANELA_DIAS + " dias";
      console.log("  ✗ " + id + " — " + erros[id]);
      continue;
    }
    var janela = lerJanela(await r1.json());

    await meli.dormir(PAUSA_MS);
    var total = null;
    var r2 = await meli.chamar("/visits/items?ids=" + id);
    if (r2.ok) {
      var corpo2 = await r2.json();
      if (typeof corpo2[id] === "number") total = corpo2[id];
    }

    var v30 = somaDesde(janela.porDia, corte30);
    itens[id] = {
      visitas30d: v30,
      visitas150d: janela.total,
      mediaDia: Math.round(v30 / 30),
      visitasTotal: total,
      porDia: janela.porDia
    };
    console.log("  ✓ " + id + " — " + v30 + " visitas/30d · " +
      janela.total + " na janela de " + JANELA_DIAS + "d" +
      (total !== null ? " · " + total + " no histórico" : ""));
    await meli.dormir(PAUSA_MS);
  }

  var saida = {
    pedido: meliFila.pedido,
    geradoEm: new Date().toISOString(),
    janelaDias: JANELA_DIAS,
    _nota: "Visitas medidas pela API oficial (não estimadas). porDia lista só " +
      "os dias COM visita dentro da janela; visitas30d/visitas150d são somas " +
      "da própria série; visitasTotal = acumulado de até 2 anos do anúncio " +
      "(herdado ao republicar). Anúncio sem entrada aqui = erro na coleta, ver 'erros'.",
    itens: itens,
    erros: erros
  };
  fs.writeFileSync(path.join(RAIZ, "dados", "fila", "visitas.json"),
    JSON.stringify(saida, null, 2), "utf8");

  var ok = Object.keys(itens).length;
  marcarEtapa("venda", "visitas de " + ok + " anúncios medidas na API do MeLi");
  console.log("dados/fila/visitas.json escrito · " + ok + " anúncios · " +
    Object.keys(erros).length + " erros");
}

main().catch(function (e) {
  console.error("visitas.js falhou: " + e.message);
  process.exit(1);
});
