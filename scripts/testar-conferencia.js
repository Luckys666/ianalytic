/* ============================================================
   testar-conferencia.js — TRAVA: a contagem que decide re-montar o painel

   Roda na CI. Sai com código 1 em qualquer divergência.

       node scripts/testar-conferencia.js

   POR QUE ESTE ARQUIVO EXISTE
   No fim da conferência por ficha, um número decide se o painel é re-montado a
   partir de `dados/resultados/`. Esse número já errou para os dois lados, e cada
   erro custou uma coisa diferente:

     · **para cima**, em 09/08/2026: um refino em que todos os produtos foram
       PULADOS re-montou mesmo assim, e a re-montagem apagou o painel de um
       estudo inteiro — 24 cards viraram "36 sem custo". Exit 0, log de sucesso.
       Foi daí que nasceu a trava "não re-montar no vazio";

     · **para baixo**, em 24/08/2026: a contagem iterava
       `(ids.length ? ids : [])` — um array vazio justamente quando ninguém
       passou ids, que é como se reconfere tudo. O total dava sempre zero. Uma
       rodada conferiu 186 candidatos em 15 produtos, gravou todos em
       `resultados/`, e terminou dizendo "nenhum candidato foi conferido". O
       painel não recebeu nada. Nenhum erro na tela.

   O segundo é o mais traiçoeiro dos dois, porque a mensagem que ele imprime é a
   mesma que a trava legítima imprime quando está fazendo seu trabalho. Sem esta
   suíte, "nenhum candidato foi conferido" é indistinguível de "a proteção
   funcionou".

   O que se exige aqui: que a contagem enxergue trabalho que existe, e continue
   cega para trabalho que não existe.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");

var Conf = require("./conferir-ficha.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = obtido === esperado;
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* ─────────────  uma raiz de mentira, com a forma da de verdade  ───────────── */

function montarRaiz(fichas, resultados) {
  var raiz = fs.mkdtempSync(path.join(os.tmpdir(), "joom-conf-"));
  fs.mkdirSync(path.join(raiz, "dados", "fila"), { recursive: true });
  fs.mkdirSync(path.join(raiz, "dados", "resultados"), { recursive: true });
  if (fichas !== null) {
    fs.writeFileSync(path.join(raiz, "dados", "fila", "fichas.json"),
      JSON.stringify(fichas, null, 2), "utf8");
  }
  Object.keys(resultados || {}).forEach(function (id) {
    fs.writeFileSync(path.join(raiz, "dados", "resultados", id + ".json"),
      JSON.stringify(resultados[id], null, 2), "utf8");
  });
  return raiz;
}

function conferencia(quando, aprovados, reprovados) {
  return { conferenciaFicha: { quando: quando, aprovados: aprovados, reprovados: reprovados } };
}

var ONTEM = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
var AGORA = new Date().toISOString();
var T0 = Date.now() - 60 * 1000;          /* "esta execução começou há um minuto" */

var lixo = [];
function raizDe(fichas, resultados) {
  var r = montarRaiz(fichas, resultados);
  lixo.push(r);
  return r;
}

/* ─────────────  1. o defeito de 24/08: sem ids, conta pelas fichas  ───────────── */

console.log("\nsem ids na linha de comando — conferir tudo é o padrão");

var raiz1 = raizDe(
  { MLB1: { obrigatorias: ["a"] }, MLB2: { obrigatorias: ["b"] } },
  {
    MLB1: conferencia(AGORA, 4, 9),
    MLB2: conferencia(AGORA, 1, 3)
  });

conferir("os ids saem das fichas quando ninguém passou nenhum",
  Conf.idsParaContar(raiz1, []).sort().join(","), "MLB1,MLB2");
conferir("e os candidatos conferidos são somados (4+9 + 1+3)",
  Conf.conferidosAgora(T0, raiz1, []), 17);

/* undefined e null chegam aqui quando quem chama não filtrou argumento nenhum */
conferir("ids undefined é o mesmo que nenhum id",
  Conf.conferidosAgora(T0, raiz1, undefined), 17);
conferir("ids null também",
  Conf.conferidosAgora(T0, raiz1, null), 17);

/* ─────────────  2. a trava de 09/08 continua de pé  ───────────── */

console.log("\nnada conferido — a contagem tem que continuar cega");

var raiz2 = raizDe({ MLB1: { obrigatorias: ["a"] } }, { MLB1: { candidatos: [] } });
conferir("produto sem conferenciaFicha não conta", Conf.conferidosAgora(T0, raiz2, []), 0);

var raiz3 = raizDe(null, {});
conferir("sem fichas.json, zero ids", Conf.idsParaContar(raiz3, []).length, 0);
conferir("e zero conferidos", Conf.conferidosAgora(T0, raiz3, []), 0);

var raiz4 = raizDe({ MLB1: { obrigatorias: ["a"] } }, {});
conferir("ficha sem arquivo de resultado não explode nem conta",
  Conf.conferidosAgora(T0, raiz4, []), 0);

/* zero aprovados e zero reprovados é uma conferência que RODOU e não achou
   nada — diferente de não ter rodado. Ela conta zero, e é o certo: não há
   candidato novo para o painel mostrar. */
var raiz5 = raizDe({ MLB1: { obrigatorias: ["a"] } }, { MLB1: conferencia(AGORA, 0, 0) });
conferir("conferência que rodou e não aprovou nem reprovou conta zero",
  Conf.conferidosAgora(T0, raiz5, []), 0);

/* ─────────────  3. o filtro de tempo  ───────────── */

console.log("\nconferência de outra execução não vale por esta");

var raiz6 = raizDe(
  { MLB1: { obrigatorias: ["a"] }, MLB2: { obrigatorias: ["b"] } },
  {
    MLB1: conferencia(ONTEM, 10, 10),      /* execução anterior */
    MLB2: conferencia(AGORA, 2, 3)         /* esta execução */
  });
conferir("só a conferência desta execução é somada",
  Conf.conferidosAgora(T0, raiz6, []), 5);

conferir("e com o corte no futuro, nada conta",
  Conf.conferidosAgora(Date.now() + 60000, raiz6, []), 0);

/* data ilegível não pode virar "conta como se fosse de agora" */
var raiz7 = raizDe({ MLB1: { obrigatorias: ["a"] } },
  { MLB1: conferencia("nao-e-data", 7, 7) });
conferir("carimbo de tempo ilegível não conta", Conf.conferidosAgora(T0, raiz7, []), 0);

/* ─────────────  4. ids explícitos mandam  ───────────── */

console.log("\ncom ids na linha de comando — só eles");

var raiz8 = raizDe(
  { MLB1: { obrigatorias: ["a"] }, MLB2: { obrigatorias: ["b"] } },
  {
    MLB1: conferencia(AGORA, 5, 5),
    MLB2: conferencia(AGORA, 100, 100)
  });
conferir("um id pedido, um id contado", Conf.conferidosAgora(T0, raiz8, ["MLB1"]), 10);
conferir("id pedido que não existe conta zero, sem lançar",
  Conf.conferidosAgora(T0, raiz8, ["MLB-NAO-EXISTE"]), 0);

/* ─────────────  5. o BOM, que já custou um item excluído reaparecendo  ───────────── */

console.log("\narquivo com BOM — o Bloco de Notas não pode quebrar a conta");

var raiz9 = raizDe({ MLB1: { obrigatorias: ["a"] } }, {});
fs.writeFileSync(path.join(raiz9, "dados", "fila", "fichas.json"),
  "﻿" + JSON.stringify({ MLB1: { obrigatorias: ["a"] } }), "utf8");
fs.writeFileSync(path.join(raiz9, "dados", "resultados", "MLB1.json"),
  "﻿" + JSON.stringify(conferencia(AGORA, 3, 4)), "utf8");
conferir("fichas.json com BOM é lido", Conf.idsParaContar(raiz9, []).join(","), "MLB1");
conferir("resultado com BOM é lido", Conf.conferidosAgora(T0, raiz9, []), 7);

/* ─────────────  6. lixo no lugar de JSON  ───────────── */

console.log("\narquivo corrompido — cai fora do total, não derruba a suíte");

var raiz10 = raizDe(
  { MLB1: { obrigatorias: ["a"] }, MLB2: { obrigatorias: ["b"] } },
  { MLB2: conferencia(AGORA, 6, 0) });
fs.writeFileSync(path.join(raiz10, "dados", "resultados", "MLB1.json"), "{ isto nao e json", "utf8");
conferir("resultado ilegível é pulado e o resto é somado",
  Conf.conferidosAgora(T0, raiz10, []), 6);

var raiz11 = raizDe(null, {});
fs.writeFileSync(path.join(raiz11, "dados", "fila", "fichas.json"), "{{{", "utf8");
conferir("fichas.json ilegível devolve lista vazia, sem lançar",
  Conf.idsParaContar(raiz11, []).length, 0);

/* ─────────────  faxina e veredito  ───────────── */

lixo.forEach(function (d) {
  try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {}
});

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("Esta conta decide se o painel é re-montado: errar para cima apaga");
  console.error("o painel de um estudo, errar para baixo engole a conferência inteira.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · a contagem vê o que existe e ignora o que não existe.");
