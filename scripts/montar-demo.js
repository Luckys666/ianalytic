/* ============================================================
   montar-demo.js — gera o data.demo.js, o painel do primeiro minuto

       node scripts/montar-demo.js

   POR QUE ISTO EXISTE
   Até 13/08/2026 o `data.js` versionado carregava uma busca REAL — 19 produtos
   do Mercado Livre e 296 fornecedores da JoomPro, com URL, imagem do CDN e
   preço de custo por variante. Quem clonasse o projeto recebia tudo isso junto.

   A LICENSE, condição 2, é explícita: os dados "pertencem às suas fontes
   originais e chegam a você pela sua própria assinatura. Esta licença não
   concede direito de redistribuí-los". Distribuir o projeto com aquele arquivo
   dentro é redistribuir o catálogo autenticado da JoomPro — que, segundo o
   próprio README, é o dado que não existe em nenhuma API pública.

   Mas o painel também não pode abrir vazio: quem instala quer VER o que o
   produto faz antes de gastar a primeira busca. Então o repositório passa a
   versionar uma demonstração, e o `data.js` real — que a busca gera — sai do
   git (ver .gitignore).

   Quem serve qual: o server.js entrega o `data.demo.js` quando não existe
   `data.js` em disco. O nome do arquivo que o painel pede não muda.

   O QUE ENTRA AQUI
   Produto inventado, preço inventado, fornecedor inventado. NADA copiado de
   busca real — nem "anonimizado", porque o preço de custo continua sendo o
   dado sensível mesmo sem o nome do fornecedor junto.

   Os números são plausíveis e escolhidos para mostrar o painel INTEIRO: um
   produto de margem boa, um de margem apertada, um fornecedor recusado na
   conferência, e os contadores de quem ficou de fora. Um demo em que tudo dá
   certo esconde justamente o que o produto faz de diferente.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");
var SAIDA = path.join(RAIZ, "data.demo.js");

/* Imagem vazia de propósito: o app.js já cai no `placeholder()` quando não há
   foto, e qualquer URL real aqui seria imagem de terceiro no repositório.
   Link idem — "#demonstracao" não vai a lugar nenhum, e é honesto sobre isso. */
var SEM_FOTO = "";
var SEM_LINK = "#demonstracao";

function fornecedor(valor, opcoes) {
  opcoes = opcoes || {};
  return {
    valor: valor,
    multiplicador: 1,
    entrega: 1,
    custoEfetivo: valor,
    moqUn: opcoes.moqUn || 100,
    moqValor: Number((valor * (opcoes.moqUn || 100)).toFixed(2)),
    naoConferido: opcoes.naoConferido || false,
    imagem: SEM_FOTO,
    url: SEM_LINK,
    funcao: opcoes.funcao || "exato",
    conferencia: opcoes.conferencia || null,
    variante: opcoes.variante || "padrão",
    varianteAlvo: null,
    variantePos: null,
    varianteDe: null,
    degraus: [],
    kitSuspeito: false
  };
}

function achado(o) {
  return {
    id: o.id,
    productId: null,
    palavra: o.palavra,
    nome: o.nome,
    categoria: o.categoria,
    imagem: SEM_FOTO,
    venda: {
      preco: o.preco,
      fonte: "demonstração",
      precoLider: o.preco,
      comissaoPct: o.comissaoPct || 14,
      comissaoTipo: "clássico",
      visitas30d: o.visitas30d,
      visitasTotal: o.visitas30d * 4,
      indice: o.indice,
      referencias: [],
      demanda: {
        anuncios: o.anuncios || 1,
        janelaDias: 30,
        inicio: "2026-07-14",
        visitasPorDia: Math.round(o.visitas30d / 30),
        visitasJanela: o.visitas30d,
        avaliacoesTotal: o.avaliacoes || 0,
        avaliacoesMedia: o.nota || 0,
        estrelas: o.avaliacoes
          ? { 1: Math.round(o.avaliacoes * 0.02), 2: Math.round(o.avaliacoes * 0.03),
              3: Math.round(o.avaliacoes * 0.07), 4: Math.round(o.avaliacoes * 0.28),
              5: Math.round(o.avaliacoes * 0.60) }
          : {},
        avaliacoesPorMes: o.avaliacoes
          ? [{ mes: "2026-06", n: Math.round(o.avaliacoes * 0.4) },
             { mes: "2026-07", n: Math.round(o.avaliacoes * 0.6) }]
          : []
      }
    },
    custo: {
      ofertas: o.ofertas || 12,
      descartadosPorFuncao: o.descartadosPorFuncao || 0,
      descartadosPorVisao: 0,
      exigencias: o.exigencias || [],
      descartados: o.descartados || [],
      fornecedores: o.fornecedores
    }
  };
}

var DADOS = {
  pedido: "DEMONSTRACAO",
  consulta: "demonstração",
  atualizadoEm: "13/08/2026",

  /* Os contadores de quem ficou de fora aparecem na tela e são metade do que o
     produto promete ("quando algo fica de fora, o painel diz quantos e por
     quê"). Zerados, o demo mostraria só a metade bonita. */
  semCusto: 2,
  ocultadosSemMargem: 3,
  ocultadosPoucaVisita: 5,
  ocultadosVisaoReprovou: 1,

  rateio: null,
  semAfiliacao: false,
  demandaMedida: true,
  destaquesNaoConferidos: 1,
  minVisitasDia: 5,
  abaixoDaDemanda: [],
  minContribuicaoPct: 25,
  naoReverificados: 0,

  achados: [
    /* margem folgada, conferido por foto — o caso que faz o cliente instalar */
    achado({
      id: "DEMO0000001",
      palavra: "demonstração",
      nome: "Alicate amperímetro digital 600A (produto de demonstração)",
      categoria: "Ferramentas > Instrumentos de medição",
      preco: 129.90,
      comissaoPct: 14,
      visitas30d: 2100,
      indice: 74,
      anuncios: 3,
      avaliacoes: 218,
      nota: 4.6,
      ofertas: 18,
      descartadosPorFuncao: 6,
      exigencias: ["mede corrente alternada", "abertura de garra ≥ 25 mm"],
      fornecedores: [
        fornecedor(21.40, { moqUn: 50, variante: "600A / garra 28 mm", funcao: "exato",
          conferencia: { veredito: "aprovado", porQue: "cumpre as duas exigências" } }),
        fornecedor(23.80, { moqUn: 30, variante: "600A / garra 26 mm", funcao: "exato",
          conferencia: { veredito: "aprovado", porQue: "cumpre as duas exigências" } })
      ]
    }),

    /* Margem APERTADA, mas acima do corte — e essa distinção importa: o
       montar-data.js só publica card com margem de contribuição >= o mínimo
       das regras (25% por padrão), e os que ficam abaixo viram a contagem
       `ocultadosSemMargem`. Um demo com card de 16% mostraria uma tela que o
       sistema real nunca produz, e o primeiro contato do usuário com o produto
       seria uma inconsistência. */
    achado({
      id: "DEMO0000002",
      palavra: "demonstração",
      nome: "Suporte articulado para monitor 17-32 pol (produto de demonstração)",
      categoria: "Informática > Acessórios",
      preco: 89.00,
      comissaoPct: 19,
      visitas30d: 640,
      indice: 41,
      anuncios: 1,
      avaliacoes: 37,
      nota: 4.1,
      ofertas: 9,
      descartadosPorFuncao: 3,
      exigencias: ["gás a pistão", "suporta 8 kg"],
      fornecedores: [
        fornecedor(24.90, { moqUn: 20, variante: "pistão / até 9 kg", funcao: "exato",
          conferencia: { veredito: "aprovado", porQue: "cumpre as duas exigências" } })
      ]
    }),

    /* o destaque que ninguém conferiu — a faixa de aviso do painel existe por
       causa deste caso, e um demo sem ele esconde a ressalva */
    achado({
      id: "DEMO0000003",
      palavra: "demonstração",
      nome: "Cabo extensor de eixo flexível para micro retífica (produto de demonstração)",
      categoria: "Ferramentas > Acessórios",
      preco: 47.50,
      comissaoPct: 14,
      visitas30d: 380,
      indice: 33,
      anuncios: 2,
      avaliacoes: 12,
      nota: 4.8,
      ofertas: 7,
      descartadosPorFuncao: 2,
      exigencias: [],
      descartados: [
        { titulo: "Chicote de LED com ponta (produto de demonstração)", valor: 3.10,
          motivo: "outra função: é cabo de iluminação, não eixo de transmissão" }
      ],
      fornecedores: [
        fornecedor(9.90, { moqUn: 100, variante: "eixo 6 mm", funcao: "indefinido",
          naoConferido: true })
      ]
    })
  ]
};

var CABECALHO = [
  "/* ============================================================",
  "   data.demo.js — o painel do primeiro minuto (DADOS INVENTADOS)",
  "",
  "   Gerado por scripts/montar-demo.js — nao editar a mao.",
  "",
  "   NADA aqui e real: produto, preco, fornecedor e demanda sao inventados",
  "   para mostrar o painel funcionando antes da primeira busca. O data.js de",
  "   verdade e gerado por scripts/montar-data.js e NAO e versionado, porque o",
  "   dado que ele carrega e do Mercado Livre e da JoomPro (LICENSE, condicao 2).",
  "",
  "   O server.js entrega este arquivo quando nao existe data.js em disco.",
  "   ============================================================ */",
  ""
].join("\n");

fs.writeFileSync(SAIDA, CABECALHO + "window.JOOM_DATA = " + JSON.stringify(DADOS, null, 2) + ";\n", "utf8");

console.log("data.demo.js gerado · " + DADOS.achados.length + " produtos inventados");
console.log("  " + DADOS.achados.reduce(function (n, a) { return n + a.custo.fornecedores.length; }, 0) + " fornecedores inventados");
console.log("  nenhum dado de terceiro");
