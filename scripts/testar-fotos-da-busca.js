/* ============================================================
   testar-fotos-da-busca.js — TRAVA: o item 6 do roteiro é cumprido

       node scripts/testar-fotos-da-busca.js

   POR QUE ESTA TRAVA EXISTE
   O roteiro que o painel gravava em CADA pedido até 01/10/2026 (campo
   `instrucoes`; hoje ele guarda só um registro) mandava, no item 6: "Rodar de
   3 a 4 fotos DIFERENTES do mesmo produto, PARA CADA
   PRODUTO — cada foto devolve um conjunto distinto de fornecedores, e é isso
   que aumenta a chance de achar preço melhor. Não cortar."

   Até 27/08/2026 a esteira rodava UMA foto por produto. Não havia erro, não
   havia aviso: o `coleta.js` sempre soube percorrer `job.fotos`, e quem montava
   a fila punha um item só no array. O sintoma era invisível pela definição —
   fornecedor que existe na JoomPro e simplesmente não aparece no painel.

   Um defeito que se manifesta como ausência precisa de trava, porque olhar a
   tela não o revela: ela mostra os fornecedores que vieram, nunca os que não
   foram procurados.

   O QUE ELA CONFERE
   A regra de escolha (nucleo/fotos-da-busca.js) e o fato de os DOIS montadores
   de fila a usarem — nenhum dos dois pode voltar a mandar uma foto só.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var Fotos = require("../nucleo/fotos-da-busca.js");

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (ok) { console.log("  ok   " + rotulo); return; }
  console.log("  ERRO " + rotulo + "  → " + JSON.stringify(obtido) +
    ", esperado " + JSON.stringify(esperado));
  erros++;
}

console.log("a regra de escolha das fotos");

/* O teto padrão é o piso do que o roteiro pede. Menos que isso e o item 6
   deixa de ser cumprido sem ninguém notar. */
conferir("o padrão são 3 fotos por produto", Fotos.TETO_PADRAO, 3);
conferir("e o teto vale quando não há variável", Fotos.teto(), 3);

conferir("junta as listas na ordem em que chegam",
  Fotos.escolher(["a"], ["b", "c"]), ["a", "b", "c"]);

/* O alvo costuma ser o primeiro dos irmãos: sem deduplicar, a mesma foto iria
   duas vezes — uma consulta paga para receber a mesma vizinhança. */
conferir("repetida entra uma vez só",
  Fotos.escolher(["a"], ["a", "b"]), ["a", "b"]);

conferir("corta no teto", Fotos.escolher(["a", "b", "c", "d", "e"]), ["a", "b", "c"]);

conferir("vazio e nulo não viram foto",
  Fotos.escolher(["a", "", null, undefined, "  "], ["b"]), ["a", "b"]);

/* A PRIMEIRA NUNCA MUDA: é ela que o resto da esteira trata como principal.
   No modo foto é a do usuário; trocá-la por uma do anúncio seria responder
   sobre um produto que ele não pediu. */
conferir("a primeira da primeira lista continua sendo a primeira",
  Fotos.escolher(["do-usuario"], ["do-anuncio-1", "do-anuncio-2"])[0], "do-usuario");

conferir("sem foto nenhuma, lista vazia (a esteira decide o que fazer)",
  Fotos.escolher([], null), []);

/* Um produto com uma foto só continua rodando com uma — o teto é máximo, não
   exigência. O contrário quebraria toda busca de produto sem irmãos. */
conferir("teto é máximo, não mínimo", Fotos.escolher(["única"]), ["única"]);

console.log("\nos dois montadores de fila usam a regra");

/* Ler o fonte é o que pega a REGRESSÃO que interessa: alguém voltar a escrever
   `fotos: [alvo.imagem]` direto, que é exatamente como o defeito nasceu. */
[
  ["scripts/montar-meli-do-mcp.js", "modo palavra"],
  ["scripts/montar-meli-foto.js", "modo foto"]
].forEach(function (par) {
  var src = fs.readFileSync(path.join(RAIZ, par[0]), "utf8");
  conferir(par[1] + " carrega o nucleo/fotos-da-busca.js",
    /require\("\.\.\/nucleo\/fotos-da-busca\.js"\)/.test(src), true);
  conferir(par[1] + " monta as fotos pela regra, não à mão",
    /fotos:\s*FotosDaBusca\.escolher\(/.test(src), true);
  /* o padrão que causou o defeito, escrito por extenso para ninguém repetir */
  conferir(par[1] + " não volta a mandar uma foto só",
    /fotos:\s*\[[^\]]*\]\s*[,}]/.test(src.replace(/\/\*[\s\S]*?\*\//g, "")), false);
});

console.log("\nquem monta as fotos e quem as CONSOME");

/* A AUDITORIA DE 27/08 ACHOU O BURACO: os casos acima provam que a fila é
   MONTADA com três fotos, e nada provava que elas são USADAS. O coleta.js é a
   ponta da corrente, e o defeito reintroduzido lá — voltar a percorrer só a
   primeira foto — passava por esta trava e pelo testar-foto.js sem acusar.

   O sintoma seria o de sempre, invisível por definição: fornecedor que existe
   na JoomPro e não chega ao painel, sem erro em lugar nenhum. */
var coleta = fs.readFileSync(path.join(RAIZ, "scripts", "coleta.js"), "utf8");

conferir("o coleta percorre TODAS as fotos do job",
  /for\s*\(\s*var\s+f\s*=\s*0;\s*f\s*<\s*\(job\.fotos\s*\|\|\s*\[\]\)\.length/.test(coleta), true);

/* Os jeitos conhecidos de estreitar o laço sem parecer que se estreitou. */
conferir("e não corta a lista antes de percorrer",
  /job\.fotos\s*\.\s*slice\s*\(\s*0\s*,\s*1\s*\)|fotos\.slice\(0,\s*1\)/.test(coleta), false);
conferir("nem usa só a primeira foto",
  /subirFoto\s*\(\s*ctx\s*,\s*job\.fotos\[\s*0\s*\]/.test(coleta), false);

/* E o outro lado do mesmo buraco: um job sem foto nenhuma não pode passar
   por "procurei e não achei". Sem isto o produto vira "sem fornecedor na
   JoomPro", que a tela explica como catálogo que não tem o item — quando a
   verdade é que a JoomPro nem foi consultada. */
conferir("job sem foto vira erro explícito, não silêncio",
  /nenhuma foto para buscar/.test(coleta), true);

if (erros) {
  console.error("\n" + erros + " de " + casos + " casos falharam.");
  console.error("Uma foto por produto é fornecedor que existe na JoomPro e não chega ao painel — e isso não dá erro em lugar nenhum.");
  process.exit(1);
}
console.log("\nTUDO VERDE · " + casos + " casos · a busca olha o produto por mais de um ângulo.");
