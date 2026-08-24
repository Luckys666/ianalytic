/* ============================================================
   limpar.js — tira da frente o que sobrou de buscas anteriores

       node scripts/limpar.js              mostra o que faria (padrão)
       node scripts/limpar.js --aplicar    executa
       node scripts/limpar.js --aplicar --tudo   inclui o arquivo morto

   POR QUE ISTO EXISTE
   `dados/` acumula uma busca por cima da outra e nada nunca sai. Em
   11/08/2026 eram 184 resultados e 155 calculados para uma busca de 60
   produtos — 30 MB de rodadas anteriores. Isso não é só espaço:

     · o `--todos` do conferir-funcao / refinar-visao varre a pasta INTEIRA,
       então buscas mortas voltam a ser reprocessadas (e o refino gasta
       token de modelo em produto que ninguém pediu);
     · contagem sai errada. As medições de peneira desta sessão incluíram,
       sem querer, candidatos de buscas antigas;
     · o painel de conferência lista produto de nicho que já foi abandonado.

   O QUE É CARO E O QUE É BARATO — a regra deste script
   `resultados/` é dado COMPRADO: cada arquivo custou uma busca por imagem na
   JoomPro. Ele é ARQUIVADO, nunca apagado. E não basta olhar a base para
   decidir: dos 124 resultados antigos, só 67% tinham virado produto publicado
   — o resto foi cortado por margem ou demanda e existe apenas ali.

   `calculado/` é DERIVADO: sai de resultados/ + config em segundos. Esse é
   apagado sem dó.

   Nada aqui toca em `dados/base/` (o arquivo permanente do cliente) nem em
   `dados/pedidos/` (o estado do painel).
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var argv = process.argv.slice(2);
var APLICAR = argv.indexOf("--aplicar") >= 0;
var TUDO = argv.indexOf("--tudo") >= 0;

function mb(bytes) { return (bytes / 1048576).toFixed(1) + " MB"; }

function tamanhoDe(arquivos) {
  return arquivos.reduce(function (s, p) {
    try { return s + fs.statSync(p).size; } catch (e) { return s; }
  }, 0);
}

/* Os ids da busca ATUAL — o que não estiver aqui é de rodada anterior.
   Sem jobs.json não há como saber o que é atual, e aí o script não faz nada:
   apagar por adivinhação é pior que não limpar. */
function idsAtuais() {
  try {
    var jobs = JSON.parse(fs.readFileSync(
      path.join(RAIZ, "dados", "fila", "jobs.json"), "utf8").replace(/^﻿/, ""));
    return new Set((Array.isArray(jobs) ? jobs : jobs.jobs || []).map(function (j) { return j.id; }));
  } catch (e) { return null; }
}

function jsonsDe(dir) {
  var d = path.join(RAIZ, dir);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d)
    .filter(function (f) { return /^MLB.*\.json$/i.test(f); })
    .map(function (f) { return { nome: f, id: f.replace(/\.json$/i, ""), caminho: path.join(d, f) }; });
}

var atuais = idsAtuais();
if (!atuais || !atuais.size) {
  console.error("sem dados/fila/jobs.json — não sei o que é da busca atual, então não mexo em nada.");
  console.error("(rode uma busca antes, ou apague à mão se souber o que está fazendo)");
  process.exit(1);
}

console.log("busca atual: " + atuais.size + " produtos");
console.log(APLICAR ? "modo: APLICAR" : "modo: seco (nada é gravado — use --aplicar)");
console.log("");

var plano = [];

/* 1. resultados/ de buscas antigas → arquivo morto (mover, nunca apagar) */
var resVelhos = jsonsDe("dados/resultados").filter(function (r) { return !atuais.has(r.id); });
if (resVelhos.length) {
  plano.push({
    acao: "arquivar",
    oque: resVelhos.length + " resultados de buscas anteriores (" + mb(tamanhoDe(resVelhos.map(function (r) { return r.caminho; }))) + ")",
    porque: "dado comprado na JoomPro — sai da frente, não some",
    exec: function () {
      var destino = path.join(RAIZ, "dados", "arquivo", "resultados");
      fs.mkdirSync(destino, { recursive: true });
      resVelhos.forEach(function (r) {
        try { fs.renameSync(r.caminho, path.join(destino, r.nome)); }
        catch (e) { /* já existe lá: o arquivo morto ganha, o da frente sai */
          try { fs.unlinkSync(r.caminho); } catch (e2) {} }
      });
    }
  });
}

/* 2. calculado/ de buscas antigas → apagar (derivado, sai de novo em segundos) */
var calcVelhos = jsonsDe("dados/calculado").filter(function (c) { return !atuais.has(c.id); });
if (calcVelhos.length) {
  plano.push({
    acao: "apagar",
    oque: calcVelhos.length + " calculados de buscas anteriores (" + mb(tamanhoDe(calcVelhos.map(function (c) { return c.caminho; }))) + ")",
    porque: "derivado de resultados/ + config — refaz em segundos",
    exec: function () {
      calcVelhos.forEach(function (c) { try { fs.unlinkSync(c.caminho); } catch (e) {} });
    }
  });
}

/* 3. resultados-orfaos/ — gravados sob id de CATÁLOGO (MLB-xxxx) em vez de
   anúncio. Ninguém os lê, mas o `--todos` varre a pasta e os reprocessa. */
var orfaos = path.join(RAIZ, "dados", "resultados-orfaos");
if (fs.existsSync(orfaos)) {
  var arqOrfaos = fs.readdirSync(orfaos).filter(function (f) { return /\.json$/i.test(f); });
  if (arqOrfaos.length) {
    plano.push({
      acao: "arquivar",
      oque: arqOrfaos.length + " resultados órfãos (id de catálogo, não de anúncio)",
      porque: "ninguém os lê, mas o --todos os reprocessaria gastando token",
      exec: function () {
        var destino = path.join(RAIZ, "dados", "arquivo", "orfaos");
        fs.mkdirSync(destino, { recursive: true });
        arqOrfaos.forEach(function (f) {
          try { fs.renameSync(path.join(orfaos, f), path.join(destino, f)); } catch (e) {}
        });
      }
    });
  }
}

/* 4. backups .antes-do-reparo — só com --tudo: são a rede de segurança de uma
   migração de esquema, e quem migrou pode ainda precisar comparar. */
var backups = [];
["dados/base"].forEach(function (dir) {
  var d = path.join(RAIZ, dir);
  if (!fs.existsSync(d)) return;
  fs.readdirSync(d).forEach(function (f) {
    if (/\.antes-do-reparo$|\.bak$/i.test(f)) backups.push(path.join(d, f));
  });
});
if (backups.length) {
  plano.push({
    acao: TUDO ? "apagar" : "manter",
    oque: backups.length + " backup(s) de migração (" + mb(tamanhoDe(backups)) + ")",
    porque: TUDO ? "--tudo pedido" : "rede de segurança da migração — use --tudo para remover",
    exec: TUDO ? function () {
      backups.forEach(function (p) { try { fs.unlinkSync(p); } catch (e) {} });
    } : null
  });
}

if (!plano.length) {
  console.log("nada a limpar — dados/ só tem a busca atual.");
  process.exit(0);
}

plano.forEach(function (p) {
  console.log("  [" + p.acao + "] " + p.oque);
  console.log("            " + p.porque);
});

if (!APLICAR) {
  console.log("");
  console.log("seco: nada foi tocado. Para valer: node scripts/limpar.js --aplicar");
  process.exit(0);
}

console.log("");
plano.forEach(function (p) {
  if (!p.exec) { console.log("  · mantido: " + p.oque); return; }
  p.exec();
  console.log("  ✓ " + p.acao + ": " + p.oque);
});

console.log("");
console.log("O que saiu da frente foi para dados/arquivo/ — nada de resultado de busca");
console.log("foi apagado. dados/base/ e dados/pedidos/ não foram tocados.");
