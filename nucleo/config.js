/* nucleo/config.js — o único lugar que monta caminho de config/
 *
 * Todo arquivo de `config/` é um PAR:
 *
 *   config/<nome>.json         de quem opera · .gitignore · nasce do padrão
 *   config/<nome>.padrao.json  do framework  · versionado  · vai no pacote
 *
 * São quatro em 01/10/2026: regras (nucleo/regras.js), custos e pesos
 * (nucleo/custos.js) e pre-analise (scripts/pre-analise.js). Os três primeiros
 * saíram do git um de cada vez — o regras.json em 24/08, custos e pesos em
 * 01/10 —, e a cada vez o conserto ficou no caso e não chegou ao irmão: o
 * pre-analise.json seguiu versionado, e quem ajustava à mão um limiar do Pulse
 * Index e descompactava a release seguinte por cima tinha o limiar devolvido
 * ao de fábrica. Medido: `veredito.forte` baixado de 70 para 55, um Pulse 60
 * saía "forte"; depois da release por cima, "vale olhar", sem aviso nenhum.
 *
 * Por isso o caminho é montado só aqui: um arquivo novo em config/ nasce como
 * par por construção, e a trava `testar-config.js` reprova quem montar o
 * caminho de um deles à mão.
 *
 * A JUNÇÃO É PROFUNDA: padrão por baixo, o de quem opera por cima, objeto com
 * objeto junta chave a chave e o resto (número, texto, lista) é o de quem
 * opera. O pre-analise é aninhado (`pulse.pesos`, `veredito`…): um anel novo
 * que a release seguinte acrescente em `pulse.pesos` tem de chegar a quem tem
 * a cópia antiga do arquivo, em vez de sumir porque o objeto inteiro dela
 * passou por cima. Nos arquivos rasos (custos) é o mesmo que um
 * Object.assign.
 */

var fs = require("fs");
var path = require("path");

function ehObjeto(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function erroDeLeitura(arq, invalido) {
  var arquivo = "config/" + path.basename(arq);
  var mensagem = "Não foi possível ler " + arquivo + ". " +
    (invalido ? "O arquivo contém uma configuração inválida." : "Não foi possível acessar o arquivo.");
  var orientacao = invalido
    ? "Peça ao agente para fazer uma cópia desse arquivo e corrigir a configuração, preservando seus ajustes. " +
      "O painel não recria o arquivo automaticamente porque isso perderia seus valores. Depois da correção, recarregue."
    : "Peça ao agente para conferir o acesso a esse arquivo, preservando seus ajustes. Depois de corrigir o acesso, recarregue.";
  var nome = path.basename(arq).replace(/(?:\.padrao)?\.json$/, "");
  var erro = new Error(mensagem + " " + orientacao +
    " Para conferir apenas a leitura do JSON: node nucleo/config.js --conferir " + nome +
    ". Essa leitura não garante a validade dos valores; depois confira a configuração no painel.");
  erro.code = "CONFIG_ILEGIVEL";
  erro.arquivo = arquivo;
  erro.mensagemPainel = mensagem;
  erro.orientacao = orientacao;
  return erro;
}

function lerObjeto(arq) {
  try {
    var j = JSON.parse(fs.readFileSync(arq, "utf8").replace(/^\uFEFF/, ""));
    if (!ehObjeto(j)) throw new SyntaxError("a configuração precisa ser um objeto");
    return j;
  } catch (e) {
    /* Só a ausência permite usar a outra camada. JSON inválido ou falta de
       acesso não podem trocar o ajuste de quem opera pelo padrão em silêncio. */
    if (e.code === "ENOENT") return null;
    var erro = erroDeLeitura(arq, e instanceof SyntaxError);
    throw erro;
  }
}

function juntar(base, por) {
  var saida = Object.assign({}, base);
  Object.keys(por).forEach(function (k) {
    saida[k] = (ehObjeto(base[k]) && ehObjeto(por[k])) ? juntar(base[k], por[k]) : por[k];
  });
  return saida;
}

function escrever(arq, obj) {
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, JSON.stringify(obj, null, 2) + "\n", "utf8");
}

/* `naRaiz` existe porque o relatorio-final.js aceita `--raiz` e as travas
   montam projetos descartáveis: o caminho é derivado da raiz, mas continua
   sendo montado AQUI. */
function naRaiz(raiz) {
  function par(nome) {
    var ARQ = path.join(raiz, "config", nome + ".json");
    var ARQ_PADRAO = path.join(raiz, "config", nome + ".padrao.json");

    /* Sem cache de propósito: o painel grava e o processo seguinte tem de ler
       o valor novo. */
    function ler() {
      return juntar(lerObjeto(ARQ_PADRAO) || {}, lerObjeto(ARQ) || {});
    }

    function lerLocal() { return lerObjeto(ARQ); }
    function lerPadrao() { return lerObjeto(ARQ_PADRAO); }

    function gravar(obj) {
      escrever(ARQ, obj);
    }

    /* O ARQUIVO DE QUEM OPERA NASCE DO PADRÃO QUE ESTÁ EM DISCO
     *
     * A documentação manda ajustar "no arquivo": sem ele, a frase não tem
     * alvo, e editar o `.padrao.json` no lugar não serve — a próxima
     * atualização passa por cima.
     *
     * Do padrão EM DISCO, e não de uma cópia guardada no código, por causa de
     * quem tinha um clone com o arquivo alterado: o `git pull` que tira o
     * arquivo do índice é recusado, e o caminho que o git sugere (stash, pull,
     * stash pop) leva o ajuste para dentro do `.padrao.json` — a mudança é
     * vista como renomeação. Copiando o padrão em disco, o ajuste volta para o
     * arquivo de quem opera, e um `git checkout` posterior do padrão já não
     * leva nada. Medido num clone descartável em 01/10/2026.
     *
     * `avisar` é injetado: a esteira e o servidor têm formas diferentes de
     * falar. `prefixo` e `onde` dizem quem fala e onde se ajusta. */
    function garantir(avisar, prefixo, onde) {
      avisar = avisar || function () {};
      if (fs.existsSync(ARQ)) return false;   /* o de quem opera nunca é sobrescrito */
      var rotulo = "config/" + path.basename(ARQ);
      try {
        var padrao = lerPadrao();
        if (!padrao) return false;   /* sem padrão: valem os últimos recursos de quem lê */
        escrever(ARQ, padrao);
        avisar((prefixo || "[config]") + " criei " + rotulo + " a partir de config/" +
          path.basename(ARQ_PADRAO) + " — é seu: ajuste " + (onde || "no arquivo") +
          ", e nenhuma atualização passa por cima.");
        return true;
      } catch (e) {
        avisar((prefixo || "[config]") + " não consegui criar " + rotulo + ": " + e.message);
        return false;
      }
    }

    return { NOME: nome, ARQ: ARQ, ARQ_PADRAO: ARQ_PADRAO, ler: ler,
      lerLocal: lerLocal, lerPadrao: lerPadrao, gravar: gravar, garantir: garantir };
  }

  /* Copia local da referencia oficial, com padrao distribuido no mesmo par. */
  return { RAIZ: raiz, par: par, naRaiz: naRaiz, juntar: juntar,
    erroDeLeitura: erroDeLeitura,
    TABELA_COMISSOES: par("comissoes-ml").ARQ };
}

module.exports = naRaiz(path.join(__dirname, ".."));

/* Diagnóstico de leitura sem alterar arquivos; não certifica os valores. */
if (require.main === module) {
  var nome = process.argv[3];
  if (process.argv[2] !== "--conferir" || !/^[a-z][a-z0-9-]*$/.test(nome || "")) {
    console.error("Uso: node nucleo/config.js --conferir <nome da configuração>");
    process.exitCode = 1;
  } else {
    try {
      if (nome === "custos") require("./custos.js").lerCustos();
      else module.exports.par(nome).ler();
      console.log("Leitura do JSON de " + nome + " concluída. A leitura não garante a validade dos valores; confira a configuração no painel. Nenhum arquivo foi alterado.");
    } catch (e) { console.error(e.message); process.exitCode = 1; }
  }
}
