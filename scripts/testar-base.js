/* ============================================================
   testar-base.js — TRAVA: o que a busca mede, a base guarda

       node scripts/testar-base.js

   POR QUE ESTA TRAVA EXISTE
   Em 12/08/2026 o card do Histórico apareceu sem avaliação nenhuma, e a
   primeira leitura foi "a busca não mediu". Não era. O `montar-data.js` media
   com cuidado — total, média ponderada, série por mês, tratando anúncios
   irmãos de catálogo para não contar a mesma avaliação N vezes — e o
   `banco.js` arquivava só `visitas30d`. Todo o resto era descartado no
   arquivamento, em silêncio: nenhum erro, nenhum aviso, e o dado não volta.

   Uma perda dessas não se enxerga olhando o painel, porque o card da aba
   Buscar mostra a avaliação (ele lê o data.js, não a base). Só o Histórico
   fica pobre — e semanas depois, quando alguém repara, as buscas daquele
   período já foram embora.

   O QUE ELA CONFERE
   Que um achado com demanda medida atravessa `salvarBusca` inteiro. Não é
   sobre avaliação: é sobre a fronteira. Toda vez que o payload do
   `montar-data.js` ganhar um campo medido, ele passa por aqui.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var os = require("os");

/* A base desta trava é SÓ desta execução, e a linha do JOOM_BASE_DIR tem de vir
   ANTES do require do banco: é no carregamento que ele lê a variável.

   Até 02/09/2026 esta trava escrevia na base REAL do repositório e desfazia
   truncando os arquivos ao tamanho de antes. Isso não sobrevive a dois
   processos ao mesmo tempo — e dois ao mesmo tempo é o normal aqui: o gancho de
   pre-commit roda a suíte inteira antes de todo commit, e até cinco sessões
   commitam nesta máquina. Medido: duas execuções em paralelo reprovam AS DUAS,
   e a mensagem manda caçar no nucleo/banco.js um defeito que não existe ("uma
   medição excluída está levando junto as que continuam valendo").

   O estrago maior era o outro lado. O truncate corta o arquivo no tamanho de
   antes, então o que o painel no ar tivesse gravado no meio sumia junto — e,
   quando o tamanho lido era MAIOR que o atual, ele não corta: estende o arquivo
   com bytes nulos. Foi o que sobrou na pasta principal depois de duas execuções
   simultâneas, 268 e 775 bytes de zero em buscas.jsonl e produtos.jsonl. Ali a
   base estava vazia; numa base com histórico, seriam registros do cliente. */
var BASE_TESTE = fs.mkdtempSync(path.join(os.tmpdir(), "joom-base-trava-"));
process.env.JOOM_BASE_DIR = BASE_TESTE;

var Banco = require("../nucleo/banco.js");

var falhas = [];
function conferir(nome, condicao, detalhe) {
  if (condicao) { console.log("  ok   " + nome); return; }
  console.log("  FALHA " + nome + (detalhe ? " — " + detalhe : ""));
  falhas.push(nome);
}

/* Um achado com TUDO que a esteira sabe medir. Os números são inventados de
   propósito e improváveis: se algum deles aparecer na base do cliente, é
   porque esta trava rodou sem limpar atrás de si. */
var ACHADO = {
  id: "MLBTESTE0001",
  productId: "MLBP0001",
  palavra: "trava",
  nome: "Produto de teste da trava da base",
  categoria: "Teste > Trava",
  imagem: "https://exemplo.invalido/foto.webp",
  confianca: 1,
  margemContribuicaoPct: 42.42,
  venda: {
    preco: 199.99,
    visitas30d: 1234,
    comissaoPct: 10.5,
    visitasTotal: 5678,
    demanda: {
      anuncios: 3,
      avaliacoesTotal: 321,
      avaliacoesMedia: 4.7,
      estrelas: { 1: 3, 2: 4, 3: 10, 4: 100, 5: 204 },
      avaliacoesPorMes: [{ mes: "2026-07", n: 120 }, { mes: "2026-08", n: 201 }]
    }
  },
  custo: {
    fornecedores: [{ valor: 3.21, custoEfetivo: 3.21, imagem: "https://exemplo.invalido/f.webp",
      url: "https://exemplo.invalido/p", variante: "teste", moqUn: 10, visaoMatch: true, conferencia: null }],
    descartados: [],
    exigencias: []
  }
};

var PAYLOAD = {
  pedido: "TRAVA-TESTE",
  consulta: "trava da base",
  achados: [ACHADO],
  minVisitasDia: 10,
  minContribuicaoPct: 25
};

console.log("trava da base — o que a busca mede, a base guarda\n");

/* A base do cliente não é tocada em momento nenhum: tudo o que segue acontece
   dentro de BASE_TESTE, que é apagado no fim. */

var erro = null;
try {
  Banco.salvarBusca(PAYLOAD);

  var gravado = Banco.produtosDaBusca(Banco.listarBuscas()[0].quando)
    .filter(function (p) { return p.id === ACHADO.id; })[0];

  conferir("o produto foi arquivado", !!gravado);

  if (gravado) {
    var d = ACHADO.venda.demanda;
    conferir("visitas30d atravessa", gravado.visitas30d === 1234,
      "gravou " + JSON.stringify(gravado.visitas30d));
    conferir("avaliacoesTotal atravessa", gravado.avaliacoesTotal === d.avaliacoesTotal,
      "gravou " + JSON.stringify(gravado.avaliacoesTotal));
    conferir("avaliacoesMedia atravessa", gravado.avaliacoesMedia === d.avaliacoesMedia,
      "gravou " + JSON.stringify(gravado.avaliacoesMedia));

    /* A COMISSÃO MEDIDA — o campo cuja falta fazia a tela mostrar DOIS
       números para o mesmo produto. A base guardava a margem pronta
       (calculada com a comissão real do anúncio) e não guardava a comissão;
       quem refizesse a conta a partir da base caía no padrão da Memória de
       custos e chegava a outro número. Seis pontos de diferença no caso
       medido em 27/08/2026, com os decimais idênticos.

       Fica ao lado das outras porque é da mesma família: o que a busca
       MEDE, a base guarda. Perder qualquer um deles é perder a chance de
       refazer a conta — e uma conta que não se refaz não se confere. */
    conferir("comissaoPct medida atravessa", gravado.comissaoPct === 10.5,
      "gravou " + JSON.stringify(gravado.comissaoPct));

    /* e a prova de que ela BASTA: refazer a margem a partir da linha da
       base tem de dar o mesmo número que a busca guardou. */
    var CalculoML = require("../nucleo/calculo-ml.js");
    var cfgRefeita = { impostoPct: 7, comissaoMlPct: gravado.comissaoPct,
      tacosPct: 0, operacionalPct: 0, pesoPadraoKg: 0.3, categoriaFrete: "default" };
    var refeita = CalculoML.avaliar(gravado.precoVenda, gravado.custoEfetivo, cfgRefeita).margemContribuicaoPct;
    var comPadrao = CalculoML.avaliar(gravado.precoVenda, gravado.custoEfetivo,
      Object.assign({}, cfgRefeita, { comissaoMlPct: 16.5 })).margemContribuicaoPct;
    conferir("e com ela a margem se refaz igual à que a busca calculou",
      Math.abs(refeita - comPadrao) > 0.01,
      "a comissão medida não mudou nada — o caso não está sendo exercitado");
  }

  /* ---- a medição excluída não pode levar as anteriores junto ----
     A tela de conferência pede o snapshot do produto sem dizer de quando. O
     código pegava a última medição e só então perguntava se ela estava
     excluída, devolvendo `null` quando estava — ou seja, um produto com três
     medições vivas e a quarta excluída aparecia como nunca medido.

     Virou rotina desde que a remontagem passou a aposentar a medição anterior
     do mesmo pedido por exclusão lógica. */
  var b1 = Banco.listarBuscas()[0];              /* a que acabou de entrar */

  Banco.salvarBusca({
    pedido: "TRAVA-TESTE-2",                     /* pedido diferente: não aposenta a primeira */
    consulta: "trava da base — segunda medição",
    achados: [ACHADO],
    minVisitasDia: 10,
    minContribuicaoPct: 25
  });
  var b2 = Banco.listarBuscas()[0];              /* a mais recente agora */

  conferir("a segunda medição entrou com carimbo próprio", b2 && b1 && b2.quando !== b1.quando,
    "b1=" + (b1 && b1.quando) + " b2=" + (b2 && b2.quando));

  conferir("com as duas vivas, vale a mais recente",
    (Banco.snapshotDoProduto(ACHADO.id) || {}).quando === b2.quando);

  Banco.excluir("busca", b2.quando, null, "trava: simulando exclusão da medição mais recente");

  var sobrou = Banco.snapshotDoProduto(ACHADO.id);
  conferir("excluída a mais recente, sobra a anterior — não null",
    sobrou && sobrou.quando === b1.quando,
    sobrou === null ? "devolveu null: o produto sumiu por causa de uma medição excluída"
                    : "devolveu " + JSON.stringify(sobrou && sobrou.quando));

  Banco.excluir("busca", b1.quando, null, "trava: e agora não sobra nenhuma");
  conferir("excluídas todas, aí sim é null", Banco.snapshotDoProduto(ACHADO.id) === null);
} catch (e) {
  erro = e;
} finally {
  /* a base inteira era de mentira: some com ela — mesmo se algo estourou no meio */
  try { fs.rmSync(BASE_TESTE, { recursive: true, force: true }); } catch (e) {}
}

if (erro) { console.error("\nerro ao rodar a trava: " + erro.message); process.exit(1); }

console.log("");
if (falhas.length) {
  console.log(falhas.length + " falha(s): " + falhas.join(", "));
  console.log("");
  console.log("Se a falha é de um campo que não atravessa: o payload do montar-data.js tem o");
  console.log("dado e o banco.js não o grava — acrescente o campo no registro de salvarBusca.");
  console.log("Se é do snapshot: uma medição excluída está levando junto as que continuam");
  console.log("valendo — a peneira de exclusões tem que vir ANTES de escolher a mais recente.");
  console.log("Os dois casos moram em nucleo/banco.js.");
  process.exit(1);
}
console.log("ok — o que a busca mede atravessa até a base.");
