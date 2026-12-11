/* nucleo/regras.js — as regras da busca, lidas num lugar só
 *
 * `config/regras.json` é zona livre do cliente: ele edita pela aba Regras do
 * painel. A variável de ambiente com o mesmo nome continua ganhando de tudo —
 * é como se roda uma esteira pontual com outro corte sem alterar o arquivo de
 * quem opera. Ordem: env → arquivo → padrão.
 *
 * POR QUE UM MÓDULO, E NÃO UM `if` EM CADA SCRIPT
 * O refino de visão é decidido em DOIS lugares — `coleta.js`, que dispara o
 * refino, e `esteira.js`, que decide se o `montar-data.js` já leva `--final`.
 * O comentário do esteira.js sempre avisou que as duas condições precisam ser
 * IDÊNTICAS: se discordarem, ou o painel fica preso em "rodando" para sempre
 * (o `--final` nunca vem), ou marca concluído antes do refino e mostra o
 * resultado errado como definitivo. Duas cópias da mesma expressão booleana
 * divergem no primeiro dia em que alguém mexe numa e esquece a outra.
 *
 * E foi exatamente o que aconteceu com o interruptor: `refinoVisao` existia no
 * arquivo e no painel, mas quem decidia era só a env `JOOM_VISAO` — o cliente
 * ligava a chave e nada acontecia.
 */

var fs = require("fs");
var path = require("path");

/* O caminho dos dois arquivos é montado no nucleo/config.js, o mesmo para
   todo par de config/ (regras, custos, pesos, pre-analise). A leitura e o
   nascimento do arquivo de quem opera continuam aqui: as regras têm a env por
   cima de tudo e um aviso próprio para quem atualizou. */
var PAR = require("./config.js").par("regras");
var ARQ = PAR.ARQ;

/* O PADRÃO DO FRAMEWORK MORA NUM ARQUIVO, E NÃO EM CADA CHAMADOR
 *
 * `config/regras.json` é de quem opera e NÃO é versionado (ver .gitignore).
 * `config/regras.padrao.json` é versionado e é o que o pacote leva — mesmo
 * desenho do data.js/data.demo.js.
 *
 * Antes de existir, cada padrão vivia escrito no chamador, e havia dois
 * valores diferentes para a MESMA regra: `montar-data.js` e `server.js`
 * diziam 10 visitas/dia, o arquivo versionado dizia 5, e o arquivo ganhava.
 * Quem lesse o código concluía 10; quem instalasse recebia 5. A trava
 * `testar-regras.js` agora exige que os dois lados dêem o mesmo número. */
var ARQ_PADRAO = PAR.ARQ_PADRAO;

function lerArquivo() {
  return PAR.lerLocal() || {};   /* só a ausência permite o padrão */
}

/* Sem cache de propósito: são poucas chamadas por processo, e um cache aqui
   faria a aba Regras gravar e a esteira seguinte continuar lendo o valor
   velho — que é exatamente o tipo de erro que não dá sintoma. */
function lerPadrao() {
  return PAR.lerPadrao() || {};   /* sem o padrão: vale o último recurso do chamador */
}

/* O ARQUIVO DE QUEM OPERA NASCE AQUI, E NÃO NA PRIMEIRA GRAVAÇÃO DA ABA
 *
 * Duas razões. A documentação do cliente sempre disse que dá para ajustar "no
 * painel ou no arquivo" — sem o arquivo existir, metade da frase não tem alvo,
 * e ele não pode editar o `regras.padrao.json` no lugar porque uma atualização
 * do painel passa por cima dele.
 *
 * A outra apareceu na própria migração de 24/08/2026: quem já tinha o
 * `config/regras.json` VERSIONADO viu o git APAGAR o arquivo ao puxar a
 * mudança que o tirou do índice — e com ele os ajustes daquela máquina, sem
 * uma linha de aviso. Aconteceu nesta máquina, com o `refinoVisao` ligado.
 *
 * Recriar do padrão não devolve o que foi ajustado. Troca um sumiço silencioso
 * por um estado conhecido e uma linha dizendo o que houve — que é a diferença
 * entre "o painel está estranho" e "eu sei o que reajustar".
 *
 * `avisar` é injetado por quem chama para esta função não decidir sozinha que
 * escreve no console: a esteira e o servidor têm formas diferentes de falar. */
function garantir(avisar) {
  avisar = avisar || function () {};
  if (fs.existsSync(ARQ)) return false;
  try {
    var padrao = lerPadrao();
    if (!Object.keys(padrao).length) return false;   /* sem padrão: vale o do chamador */
    fs.mkdirSync(path.dirname(ARQ), { recursive: true });
    fs.writeFileSync(ARQ, JSON.stringify(padrao, null, 2) + "\n", "utf8");
    /* QUEM ACABOU DE BAIXAR NÃO PERDEU AJUSTE NENHUM.
       Dois usuários novos leram "se você tinha ajustes aí e eles sumiram" na
       primeira execução, numa pasta recém-extraída, e os dois registraram o
       mesmo susto: "sumiram meus ajustes? que git? eu acabei de instalar".
       O aviso é verdadeiro para quem ATUALIZOU uma cópia antiga, e é a essa
       pessoa que ele deve falar. O sinal que separa os dois casos está em
       disco: quem já usou tem busca guardada em dados/. */
    var jaUsou = false;
    try {
      jaUsou = fs.existsSync(path.join(path.dirname(path.dirname(ARQ)), "dados", "pedidos"));
    } catch (e) { /* na dúvida, trata como instalação nova */ }

    if (jaUsou) {
      avisar("[regras] config/regras.json não existia — criado a partir do padrão.");
      avisar("         Se você tinha ajustes aí e eles sumiram, foi o git: o arquivo");
      avisar("         deixou de ser versionado em 24/08. Reajuste pela aba Regras.");
    } else {
      avisar("[regras] criei config/regras.json com os cortes padrão — ajuste pela aba Regras da busca.");
    }
    return true;
  } catch (e) {
    avisar("[regras] não consegui criar config/regras.json: " + e.message);
    return false;
  }
}

/* "1", "true", "sim" ligam; "0", "false", "" desligam. A env é string sempre,
   e `JOOM_VISAO=0` querendo dizer "ligado" seria a pior surpresa possível. */
function comoBool(v) {
  if (v == null) return null;
  var s = String(v).trim().toLowerCase();
  if (s === "" ) return null;
  return !(s === "0" || s === "false" || s === "nao" || s === "não" || s === "off");
}

/* `Number`, e não `parseFloat`: o parseFloat aceita o PREFIXO e não avisa. Ele
   devolve 1 para "1,5" (a grafia brasileira) e 10 para "10px" — nunca NaN, então
   nenhum guard pega. `JOOM_MIN_VISITAS_DIA=1,5` virava um corte de 1 visita/dia
   em silêncio. O Number rejeita os dois.

   "1.000" continua valendo 1, e não há como consertar: em JS aquilo É um, e
   distinguir do mil brasileiro exigiria adivinhar a intenção. */
function comoNumero(v) {
  if (v == null) return null;
  if (typeof v === "number") return isFinite(v) ? v : null;
  var s = String(v).trim();
  if (s === "") return null;
  var n = Number(s);
  return isFinite(n) ? n : null;
}

function numero(nomeEnv, chave, padrao) {
  var daEnv = comoNumero(process.env[nomeEnv]);
  if (daEnv !== null) return daEnv;
  /* Número escrito como texto no arquivo ("25" em vez de 25) era descartado
     sem dizer nada: o cliente edita este JSON à mão, punha aspas por hábito e
     o corte que ele configurou simplesmente não valia. */
  var doArquivo = comoNumero(lerArquivo()[chave]);
  if (doArquivo !== null) return doArquivo;
  var doPadrao = comoNumero(lerPadrao()[chave]);
  return doPadrao !== null ? doPadrao : padrao;
}

function booleano(nomeEnv, chave, padrao) {
  var env = comoBool(process.env[nomeEnv]);
  if (env !== null) return env;
  var v = lerArquivo()[chave];
  if (typeof v === "boolean") return v;
  var p = lerPadrao()[chave];
  return typeof p === "boolean" ? p : padrao;
}

/* A PERGUNTA do refino de visão, com uma resposta só para o projeto inteiro.
 *
 * `JOOM_SEM_VISAO` continua desligando por cima de tudo: existia antes do
 * interruptor e há quem já use em teste para não gastar token.
 *
 * O padrão é DESLIGADO. Ligado por padrão, a primeira busca de quem instalou o
 * framework gastaria token sem ele ter pedido — e o painel útil já sai em ~40 s
 * só com o léxico. */
function querVisao() {
  if (comoBool(process.env.JOOM_SEM_VISAO)) return false;
  return booleano("JOOM_VISAO", "refinoVisao", false);
}

/* Qual modelo compara as fotos (e escreve a ficha, e lê a opção de compra —
   ver ficha-produto.js e conferir-candidatos.js). Mesma ordem env → arquivo →
   padrão.

   HAIKU POR PADRÃO DESDE 14/11/2026 (rodada 3 dos cortes). Lucas: "pode ser
   tudo haiku" e "não tem problema errar mais. o ponto é o custo por tentativa
   diminuir... com mais tentativas por produto com um custo mais barato vamos
   achar mais coisa." O Fable custava ~US$ 0,10–0,20 por chamada de foto; o
   Haiku numa folha de contato, ~US$ 0,002 por produto.

   O padrão antigo ("claude-fable-5") foi COPIADO para o config/regras.json de
   quem já instalou (garantir, acima): sem cuidado, essas instalações seguiriam
   no Fable sem ninguém ter escolhido. Por isso o Fable gravado só vale quando
   foi ESCOLHIDO na aba Regras (`modeloVisaoEscolhido`, que o server.js grava
   quando a pessoa troca o modelo). Para voltar ao Fable: escolher "Mais
   detalhada" na aba Regras, ou JOOM_MODELO_VISAO=claude-fable-5. */
var MODELO_PADRAO_ANTIGO = "claude-fable-5";
var MODELO_PADRAO = "claude-haiku-5-5";

/* A opção "Mais rápida e econômica" gravava o Haiku 4.5 até 14/11/2026. Quem a
   escolheu queria o ECONÔMICO: segue no econômico de agora — e a aba Regras,
   que não tem mais o 4.5 na lista, não fica com o seletor vazio (revisão do
   PR #164). */
var ECONOMICO_ANTIGO = "claude-haiku-4-5-20251001";

/* o modelo que vale pelo ARQUIVO (sem a variável): é o que a aba Regras mostra */
function modeloVisaoGravado() {
  var arq = lerArquivo();
  var v = arq.modeloVisao;
  if (v === ECONOMICO_ANTIGO) return MODELO_PADRAO;
  if (typeof v === "string" && v && !(v === MODELO_PADRAO_ANTIGO && arq.modeloVisaoEscolhido !== true)) return v;
  var p = lerPadrao().modeloVisao;
  return typeof p === "string" && p && p !== MODELO_PADRAO_ANTIGO ? p : MODELO_PADRAO;
}

function modeloVisao() {
  if (process.env.JOOM_MODELO_VISAO) return process.env.JOOM_MODELO_VISAO;
  return modeloVisaoGravado();
}

module.exports = {
  ARQ: ARQ,
  ARQ_PADRAO: ARQ_PADRAO,
  ler: lerArquivo,
  /* o server.js monta a aba Regras a partir daqui — tinha uma cópia própria
     dos padrões, e foi ela que divergiu do arquivo versionado */
  padrao: lerPadrao,
  garantir: garantir,
  /* `comoBool` sai daqui porque o nucleo/instalar.js precisa da MESMA tabela de
     sinônimos para o JOOM_SEM_AUTOINSTALL: ele aceitava só o literal "1", e
     quem escrevesse `JOOM_SEM_AUTOINSTALL=true` — a grafia que todo o resto do
     projeto honra — baixava 150 MB assim mesmo, sem erro nenhum. Duas cópias
     desta tabela divergem no primeiro dia, que é o que o cabeçalho deste
     arquivo já dizia sobre a outra expressão booleana duplicada. */
  comoBool: comoBool,
  comoNumero: comoNumero,
  numero: numero,
  booleano: booleano,
  querVisao: querVisao,
  modeloVisao: modeloVisao,
  modeloVisaoGravado: modeloVisaoGravado,
  MODELO_PADRAO: MODELO_PADRAO
};
