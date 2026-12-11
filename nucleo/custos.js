/* nucleo/custos.js — a memória de custos e o peso de cada produto, lidos num
 * lugar só
 *
 * Os dois arquivos são de quem opera: a aba Memória de custos grava o
 * `config/custos.json`, e o seletor de peso do card
 * grava o `config/pesos.json`. É o par que todo arquivo de config/ segue
 * (ver nucleo/config.js):
 *
 *   config/custos.json         de quem opera · .gitignore · nasce do padrão
 *   config/custos.padrao.json  do framework  · versionado  · vai no pacote
 *   config/pesos.json          de quem opera · .gitignore · nasce do padrão
 *   config/pesos.padrao.json   do framework  · versionado  · vai no pacote
 *
 * POR QUE OS DOIS SAÍRAM DO GIT (01/10/2026)
 * Eles eram versionados E gravados pelo painel — a mesma classe que o
 * `config/regras.json` teve até 24/08/2026, consertada lá e não nos irmãos.
 * Medido num clone descartável, com o ajuste feito pelo painel de verdade:
 *   - quem baixa a release e descompacta a versão nova por cima PERDIA o
 *     imposto que tinha informado (4% voltava a 7%) e os pesos dos produtos,
 *     calado — a margem seguinte saía com o imposto de fábrica;
 *   - quem clonou tinha o `git pull` RECUSADO a cada commit que tocasse o
 *     arquivo ("Your local changes ... would be overwritten by merge");
 *   - e quem desenvolve tinha o ajuste da própria máquina oferecido para
 *     commit, que foi exatamente como um corte de UMA máquina virou o de três
 *     releases no regras.json.
 *
 * POR QUE UM MÓDULO, E NÃO O CAMINHO EM CADA SCRIPT
 * Até aqui cinco arquivos montavam o caminho do custos.json por conta própria,
 * em onze lugares, cada um com o seu jeito de cair no padrão quando o arquivo
 * não existia: o montar-data caía no `{}` (e o calculo-ml.js punha 10% de
 * operacional), o server.js caía no PADRAO do calculo-ml.js, o relatório no
 * `{}`. Com o arquivo versionado isso nunca aparecia, porque o arquivo sempre
 * estava lá. Tirado do git, cada um passaria a contar uma margem diferente na
 * primeira execução de quem acabou de instalar. O caminho mesmo é montado no
 * nucleo/config.js, e a trava `testar-config.js` reprova quem o montar à mão.
 *
 * A JUNÇÃO É CHAVE A CHAVE: padrão do pacote, e por cima o arquivo de quem
 * opera. Campo que o arquivo dele não tem cai no padrão — é assim que o
 * `freteGratisAPartirDeRs` (PR #114) chega a quem tem um custos.json de antes
 * dele, em vez de sumir.
 */

/* O caminho, a junção com o padrão, a gravação e o nascimento do arquivo de
   quem opera moram no nucleo/config.js, que é o mesmo para todo par de
   config/. Daqui sai o que é próprio da memória de custos e dos pesos. */
var Config = require("./config.js");

function mapa(v) {
  return (v && typeof v === "object" && !Array.isArray(v)) ? v : {};
}

/* `naRaiz` existe porque o relatorio-final.js aceita `--raiz` e as travas
   montam projetos descartáveis. */
function naRaiz(raiz) {
  var C = Config.naRaiz(raiz);
  var custos = C.par("custos");
  var pesos = C.par("pesos");
  var ARQ_CUSTOS = custos.ARQ;
  var ARQ_CUSTOS_PADRAO = custos.ARQ_PADRAO;
  var ARQ_PESOS = pesos.ARQ;
  var ARQ_PESOS_PADRAO = pesos.ARQ_PADRAO;

  /* Sem cache de propósito: o painel grava e a esteira seguinte tem de ler o
     valor novo. */
  function lerCustos() {
    var cfg = custos.ler();
    /* A edição manual pode pôr aspas num número. Normalizar antes de entregar
       ao painel E à esteira mantém a mesma conta nos dois consumidores. */
    ["operacionalPct", "impostoPct", "comissaoMlPct", "tacosPct", "pesoPadraoKg",
      "margemLucroMinimaPct", "freteGratisAPartirDeRs"].forEach(function (k) {
      if (typeof cfg[k] !== "string") return;
      var valor = cfg[k].trim() === "" ? NaN : Number(cfg[k]);
      if (!isFinite(valor)) throw Config.erroDeLeitura(ARQ_CUSTOS, true);
      cfg[k] = valor;
    });
    return cfg;
  }

  function gravarCustos(obj) {
    custos.gravar(obj);
  }

  /* O arquivo inteiro conserva nota, mapa e fontes ao gravar um ajuste manual.
     Fontes automáticas legadas permanecem no arquivo, mas não valem como ajuste manual. */
  function arquivoPesos() {
    var arq = pesos.ler();
    arq.pesos = mapa(arq.pesos);
    arq._fontes = mapa(arq._fontes);
    return arq;
  }

  /* o mapa id → kg, que é o que a conta usa */
  function lerPesos() {
    return arquivoPesos().pesos;
  }
  function lerPesosInformados() {
    var arquivo = arquivoPesos(), informados = {};
    Object.keys(arquivo.pesos).forEach(function (id) {
      if (!/^(variantes|joompro|estimativa por tipo)/i.test(arquivo._fontes[id] || "")) informados[id] = arquivo.pesos[id];
    });
    return informados;
  }

  function gravarPesos(arq) {
    pesos.gravar(arq);
  }

  /* Os dois arquivos de quem opera nascem do padrão ao subir o painel — por
     que do padrão EM DISCO está no nucleo/config.js (o stash pop do clone). */
  function garantir(avisar) {
    var a = custos.garantir(avisar, "[custos]", "pela aba Memória de custos ou no arquivo");
    var b = pesos.garantir(avisar, "[custos]", "pelo seletor de peso de cada card ou no arquivo");
    return a || b;
  }

  return {
    RAIZ: raiz,
    ARQ_CUSTOS: ARQ_CUSTOS,
    ARQ_CUSTOS_PADRAO: ARQ_CUSTOS_PADRAO,
    ARQ_PESOS: ARQ_PESOS,
    ARQ_PESOS_PADRAO: ARQ_PESOS_PADRAO,
    /* os arquivos de quem opera — a trava de distribuição confere que nenhum
       deles está no git nem no pacote */
    LOCAIS: [ARQ_CUSTOS, ARQ_PESOS],
    lerCustos: lerCustos,
    gravarCustos: gravarCustos,
    arquivoPesos: arquivoPesos,
    lerPesos: lerPesos,
    lerPesosInformados: lerPesosInformados,
    gravarPesos: gravarPesos,
    garantir: garantir,
    naRaiz: naRaiz
  };
}

module.exports = naRaiz(require("path").join(__dirname, ".."));
