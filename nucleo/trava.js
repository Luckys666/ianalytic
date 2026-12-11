/* nucleo/trava.js — uma busca por vez, na marra
 *
 * `dados/pedidos/ULTIMO.json`, `dados/fila/` e o `data.js` são estado ÚNICO da
 * máquina. Duas buscas ao mesmo tempo escrevem uma por cima da outra e o painel
 * sai com produtos de uma e custos de outra — sem erro, sem aviso.
 *
 * Até agora essa regra existia só em prosa, no CLAUDE.md. Prosa funciona para
 * quem leu; num produto que o cliente instala, o segundo clique acontece na
 * primeira semana.
 *
 * A JANELA É MAIOR QUE A ESTEIRA
 * Com o refino de visão ligado, a busca NÃO termina quando o esteira.js retorna:
 * o refinar-visao.js roda ~3,5 min em background e re-monta o painel no fim. Por
 * isso a trava é PASSADA para ele em vez de liberada — quem libera é quem de
 * fato conclui.
 *
 * Trava de arquivo, não de processo: se o Node morrer no meio, o lock fica para
 * trás. Daí o TTL e a checagem de processo vivo — lock órfão não pode deixar o
 * cliente travado para sempre esperando alguém rodar um comando de limpeza.
 */

var fs = require("fs");
var path = require("path");

/* O caminho sai por variável para o scripts/testar-trava.js poder exercitar
   corrida, lock órfão e dono errado num arquivo descartável — sem chegar perto
   do lock de verdade, que pode estar segurando uma busca em andamento. */
var ARQ = process.env.JOOM_TRAVA_ARQ ||
  path.join(__dirname, "..", "dados", ".esteira.lock");

/* 45 min, e SÓ para o lock sem batimento — o da esteira, cuja parte síncrona
   leva ~9 min. A frase que estava aqui ("cobre a pior busca com visão, com
   folga") deixou de ser verdade em 01/10/2026: uma conferência de 47 min
   passou dela com o dono vivo. Quem segura a trava por mais tempo bate (ver
   BATIMENTO_MS, abaixo) e não tem limite de idade.
   Curto demais libera no meio de uma busca lenta e recria o problema.

   O `|| 45` sozinho deixava passar negativo: `JOOM_TRAVA_TTL_MIN=-5` é
   truthy, e um TTL negativo faz TODO lock nascer estourado — a trava existe e
   não trava nada. */
var TTL_MIN = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_TRAVA_TTL_MIN);
  return (n !== null && n > 0) ? n : 45;
})();

/* AUSÊNCIA É SÓ ENOENT (LUC-213/LUC-456)
   Até 18/11/2026 qualquer erro de leitura virava `null`, e `null` é "livre":
   arquivo vazio, JSON pela metade e arquivo ocupado no Windows (EBUSY/EPERM)
   liberavam a trava com o dono vivo. No CI isso apareceu 12 vezes em ~320
   execuções ("e uma segunda busca é recusada" → true), e na sonda local a
   segunda busca tomou a trava em 5 de 5 rodadas.

   Agora quem não consegue ler NÃO sabe se a busca acabou, e por isso trata
   como ocupada. O arquivo vazio pode ser um `tomar()` de outro processo no
   meio do caminho (o `wx` cria e depois escreve). Conteúdo inválido que
   ficou para trás (disco cheio no meio da escrita) se recupera pela idade do
   arquivo (mtime), depois do mesmo TTL do lock sem batimento: o cliente não
   fica travado para sempre. Vale igual para o erro de leitura que não passa
   (permissão errada no arquivo): o dono vivo renova o mtime a cada batida, e
   arquivo parado há mais que o TTL não tem dono batendo. Só sem conseguir
   medir a idade (nem o `stat` responde) é que continua ocupada.

   A leitura repete algumas vezes antes de responder "ilegível": no Windows o
   leitor pode esbarrar na troca do arquivo (EPERM por alguns milissegundos), e
   o painel não deve piscar por causa disso. */
var ILEGIVEL = Object.freeze({ ilegivel: true });
var LEITURAS = 4;
var pausa = new Int32Array(new SharedArrayBuffer(4));
/* a espera curta entre as tentativas de ler ou trocar o arquivo. Com o
   leitor do teste (processos simulados) não há outro processo disputando o
   arquivo: não espera. */
function esperarMs(ms) { if (!leitorInjetado) Atomics.wait(pausa, 0, 0, ms); }

/* QUEM RESPONDE POR PROCESSO É O LEITOR (LUC-511)
   Tudo o que este arquivo precisa saber de um processo (existe? é o mesmo?
   morreu?) ele pergunta ao nucleo/prova-de-morte.js, que lê pelo leitor. Em
   produção é o do sistema. O scripts/testar-prova-de-morte.js troca por uma
   tabela em memória (`usarLeitor`), e com ele vêm o relógio e a espera: os
   casos de prazo de 45 min rodam em milissegundos. */
var leitorInjetado = null;
function leitor() { return leitorInjetado || require("./prova-de-morte.js").leitorDoSistema(); }
function relogio() { return leitor().relogio(); }
function dormir(ms) { leitor().esperar(ms); }

function ilegivelComIdade() {
  try {
    var em = fs.statSync(ARQ).mtimeMs;
    return Number.isFinite(em) ? { ilegivel: true, em: em } : ILEGIVEL;
  } catch (e) { return ILEGIVEL; }
}
function lerUmaVez() {
  var conteudo;
  try { conteudo = fs.readFileSync(ARQ, "utf8"); }
  catch (e) {
    /* ENOTDIR: um pedaço do caminho não é pasta. Ali não existe lock nenhum. */
    return (e.code === "ENOENT" || e.code === "ENOTDIR") ? null : ilegivelComIdade();
  }
  try {
    var l = JSON.parse(conteudo);
    if (!l || typeof l !== "object" || !Number.isSafeInteger(l.pid) || l.pid <= 0) return ilegivelComIdade();
    return l;
  } catch (e) { return ilegivelComIdade(); }
}
function ler() {
  var l;
  for (var i = 0; i < LEITURAS; i++) {
    l = lerUmaVez();
    if (!l || !l.ilegivel) return l;
    if (i < LEITURAS - 1) esperarMs(5);
  }
  return l;
}

/* A ESCRITA NUNCA TRUNCA O LOCK
   `fs.writeFileSync(ARQ, …)` abre com "w": o arquivo fica VAZIO entre o open e
   a escrita. Com o dono batendo, um leitor nessa janela via "" e concluía que
   não havia dono. Aqui o conteúdo novo nasce inteiro num temporário exclusivo
   (`wx`), na mesma pasta (mesmo disco), e o `rename` troca um pelo outro: o
   leitor vê a versão anterior inteira ou a nova inteira.

   No Windows, um leitor com o arquivo aberto pode negar o rename
   (EPERM/EACCES/EBUSY). Repete a cada 5 ms, pelo número de vezes que quem
   chama pede; se não der, a versão anterior continua intacta e a função
   lança. O batimento insiste por ~200 ms e tenta de novo na próxima batida
   (são precisas três perdidas seguidas para a trava caducar). A passagem de
   posse acontece uma vez só por busca e não tem próxima: insiste por ~1 s.
   Medido em 18/11/2026 com um leitor insistindo sem parar: o Windows negou
   cerca de metade dos rename. Numa primeira versão, que repetia só 10 vezes
   (~50 ms), 2 batidas em ~240 se perderam; por isso os números abaixo.
   Com antivírus ou OneDrive segurando o arquivo ninguém mediu. */
var SUFIXO_TMP = ".tmp";
var REPETE_BATIMENTO = 40;    /* × 5 ms ≈ 200 ms */
var REPETE_PASSAGEM = 200;    /* × 5 ms ≈ 1 s */
function substituir(l, repeticoes) {
  var tmp = ARQ + "." + process.pid + "." + require("crypto").randomUUID() + SUFIXO_TMP;
  try {
    fs.writeFileSync(tmp, JSON.stringify(l, null, 2), { encoding: "utf8", flag: "wx" });
    for (var tentativa = 0; ; tentativa++) {
      try { fs.renameSync(tmp, ARQ); break; }
      catch (e) {
        if (tentativa >= repeticoes ||["EPERM", "EACCES", "EBUSY"].indexOf(e.code) < 0) throw e;
        esperarMs(5);
      }
    }
  } finally {
    try { fs.unlinkSync(tmp); } catch (e) { /* já virou o lock, ou nem nasceu */ }
  }
}

/* Temporário que sobrou: o processo morreu entre o `wx` e o `rename`. Ele
   vive milissegundos, então mais de 1 min de idade é lixo. Só os desta trava
   (mesmo prefixo), e nunca o lock. */
var TMP_VELHO_MS = 60 * 1000;
function limparTemporariosVelhos(agoraMs) {
  try {
    var pasta = path.dirname(ARQ), prefixo = path.basename(ARQ) + ".";
    fs.readdirSync(pasta).forEach(function (f) {
      if (f.indexOf(prefixo) !== 0 || f.slice(-SUFIXO_TMP.length) !== SUFIXO_TMP) return;
      var p = path.join(pasta, f);
      try { if (agoraMs - fs.statSync(p).mtimeMs > TMP_VELHO_MS) fs.unlinkSync(p); }
      catch (e) { /* outro já limpou */ }
    });
  } catch (e) { /* sem a pasta não há o que limpar */ }
}

/* O registro das batidas perdidas: uma linha por batida, no máximo ~200.
   Arquivo, e não console, porque quem bate é a conferência em segundo plano,
   sem terminal. Nunca lança: registrar não pode derrubar quem trabalha. */
var LOG_BATIDAS = path.join(path.dirname(ARQ), "trava-batidas.log");
var LOG_BATIDAS_LINHAS = 200;
/* Quantas linhas este processo NÃO conseguiu gravar no registro. Quem lê o
   arquivo para contar perdas (a medição) precisa disto: registro que não
   gravou não é "nenhuma batida perdida". */
var registrosPerdidos = 0;
function registrarBatidaPerdida(codigo, seguidas, detalhe) {
  try {
    fs.mkdirSync(path.dirname(LOG_BATIDAS), { recursive: true });
    fs.appendFileSync(LOG_BATIDAS, new Date().toISOString() + " pid=" + process.pid +
      " erro=" + codigo + " seguidas=" + seguidas +
      (detalhe ? " detalhe=" + JSON.stringify(detalhe) : "") + "\n", "utf8");
  } catch (e) { registrosPerdidos++; return; /* sem onde escrever, segue sem o registro */ }
  try {
    if (fs.statSync(LOG_BATIDAS).size > LOG_BATIDAS_LINHAS * 2 * 200) {
      var linhas = fs.readFileSync(LOG_BATIDAS, "utf8").split("\n").filter(function (x) { return x; });
      fs.writeFileSync(LOG_BATIDAS, linhas.slice(-LOG_BATIDAS_LINHAS).join("\n") + "\n", "utf8");
    }
  } catch (e) { /* a linha entrou; só o corte do arquivo ficou para depois */ }
}

/* MORTO É SÓ "NÃO EXISTE" (LUC-511), como a ausência do lock é só ENOENT.
   Até 25/11/2026 qualquer erro que não fosse EPERM virava "morto": a pergunta
   pode falhar por outro motivo com o processo vivo (falta de memória, por
   exemplo), e "dono morto" solta a trava na hora. Agora quem responde é a
   prova de morte de UM processo: só o sistema dizendo que ele não existe
   prova a morte. Processo que responde, ou pergunta que falha, é "não sei", e
   não sei conta como ocupada. Não lê a tabela de processos (é barato: o
   painel pergunta a cada consulta de andamento) e não diz nada sobre os
   filhos, por isso nunca basta para soltar a trava de uma conferência. */
function donoMorto(pid) {
  return Prova.provarQueMorreu({ pid: pid }, { arvore: false, leitor: leitor() }).veredito === "morto";
}
function processoVivo(pid) { return !donoMorto(pid); }

/* O BATIMENTO DO DONO — o molde é o do scripts/vigia.js.
   Na busca real de 01/10/2026 a conferência de identidade durou 47 min, e aos
   45,6 min, com o dono (o refino de visão) vivo e trabalhando, a trava caducou
   pelo TTL: ela contava a IDADE do lock, sem renovação. O botão "Procurar
   produto" ficava liberado, havia vigia vivo na pasta, e uma segunda busca
   entraria por cima da primeira — produtos de uma, custos de outra.

   Idade não diz se o dono está trabalhando; batimento diz. Quem segura a
   trava por muito tempo (a visão) chama `manterViva()`, que grava `batimento`
   a cada BATIMENTO_MS a partir do próprio laço de eventos — se o laço parar, o
   batimento para junto. O lock com batimento vale enquanto o pid está vivo E o
   último batimento tem menos de SEM_BATIMENTO_MS; não há limite de idade.
   Dono morto solta na hora; dono vivo que parou de bater (laço pendurado, ou o
   pid reaproveitado por outro programa) solta quando o batimento envelhece.

   O lock SEM batimento segue a regra antiga, do TTL: é o da esteira, que roda
   os passos com execFileSync (laço parado) e termina em ~9 min. */
var BATIMENTO_MS = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_TRAVA_BATIMENTO_MS);
  return (n !== null && n > 0) ? n : 60 * 1000;
})();
var SEM_BATIMENTO_MS = 3 * BATIMENTO_MS;

/* A ANOTAÇÃO DE RESERVA (LUC-458)
   O pid da conferência mora no lock (pidVisao), e anotá-lo é trocar o arquivo
   do lock. Quando o sistema nega essa troca (um programa segurando o lock), a
   esteira ficava sem saber da conferência: soltava a trava no fim, e a
   próxima busca entrava com ela escrevendo. A reserva é um arquivo AO LADO
   do lock, criado do zero (ninguém o está segurando): diz qual conferência é
   de qual dono. Vale só enquanto o lock for desse dono; sai quando a posse
   passa, quando a trava é solta e quando outra busca a toma. */
var RESERVA = ARQ + ".visao";
function pidValido(p) { return Number.isSafeInteger(p) && p > 0; }

/* A IDENTIDADE DA CONFERÊNCIA (LUC-511)
   Até 25/11/2026 o lock guardava só o número dela (pidVisao). Número não é
   identidade: o sistema o reaproveita, e quem encerrava ou esperava "o pid"
   podia estar olhando para outro programa. Agora a coleta lê, logo depois de
   disparar a conferência, o número, a hora de criação e o caminho do
   executável, e o trio vai para o lock (`visao`) e para a reserva. Lock de
   versão antiga, só com o número, é identidade INCOMPLETA: vale para saber
   que há conferência, e nunca para encerrar ninguém. */
var Prova = require("./prova-de-morte.js");
function identidade(x) {
  if (pidValido(x)) return { pid: x, criadoEm: null, exe: null, base: null };
  if (!x || !pidValido(x.pid)) return null;
  return {
    pid: x.pid,
    criadoEm: (Number.isFinite(x.criadoEm) && x.criadoEm > 0) ? x.criadoEm : null,
    exe: (typeof x.exe === "string" && x.exe) ? x.exe : null,
    /* a base em que a hora foi lida (o sistema e, no Linux, o boot): hora de
       outra base não se compara, e a identidade vale como incompleta */
    base: (typeof x.base === "string" && x.base) ? x.base : null
  };
}
/* AUSÊNCIA É SÓ ENOENT, como no lock. Reserva que existe e não pôde ser lida
   (arquivo ocupado, conteúdo pela metade) devolve RESERVA_ILEGIVEL: há uma
   conferência anotada e não se sabe qual. Quem pergunta não pode concluir
   "sem conferência" e soltar a trava. A leitura insiste como a do lock. */
var RESERVA_ILEGIVEL = Object.freeze({ ilegivel: true });
function lerReserva() {
  for (var i = 0; ; i++) {
    try {
      var r = JSON.parse(fs.readFileSync(RESERVA, "utf8"));
      if (r && pidValido(r.pid) && pidValido(r.de)) return r;
    } catch (e) {
      if (e.code === "ENOENT" || e.code === "ENOTDIR") return null;
    }
    if (i >= LEITURAS - 1) return RESERVA_ILEGIVEL;
    esperarMs(5);
  }
}
/* `processos`: o que a prova de morte sabia da árvore da conferência quando
   quem gravou saiu (quem é dela, quem é duvidoso e os limites de cada um; ver
   Prova.guardar). A trava vale por eles, e quem conferir depois continua daí.
   `extra.fim = "limpo"` é o atestado de saída limpa (ver `atestada`).

   A RESERVA ANTIGA SÓ SAI QUANDO A NOVA JÁ ESTÁ GRAVADA (LUC-511)
   Até 24/11/2026 esta função apagava a reserva e depois criava a nova: se a
   criação falhasse, sumia a única anotação da conferência, justo quando o
   sistema está negando gravações. Agora a nova nasce inteira num temporário
   e toma o lugar da antiga por `rename`, como o lock. Se isso não der e NÃO
   havia reserva, ainda tenta criá-la direto (não há o que perder). Se havia,
   ela fica como está e a resposta é false. */
function gravarReserva(quem, de, processos, extra) {
  var id = identidade(quem);
  if (!id) return false;
  var r = { pid: id.pid, criadoEm: id.criadoEm, exe: id.exe, base: id.base, de: de, em: relogio(),
    processos: Array.isArray(processos) ? processos : [] };
  if (extra && extra.fim) r.fim = extra.fim;
  var texto = JSON.stringify(r);
  var tmp = RESERVA + "." + process.pid + "." + require("crypto").randomUUID() + SUFIXO_TMP;
  try {
    fs.writeFileSync(tmp, texto, { encoding: "utf8", flag: "wx" });
    for (var tentativa = 0; ; tentativa++) {
      try { fs.renameSync(tmp, RESERVA); return true; }
      catch (e) {
        if (tentativa >= REPETE_BATIMENTO || ["EPERM", "EACCES", "EBUSY"].indexOf(e.code) < 0) throw e;
        esperarMs(5);
      }
    }
  } catch (e) { /* tenta a criação direta, abaixo */ }
  finally {
    try { fs.unlinkSync(tmp); } catch (e) { /* já virou a reserva, ou nem nasceu */ }
  }
  try { fs.writeFileSync(RESERVA, texto, { encoding: "utf8", flag: "wx" }); return true; }
  catch (e) { return false; /* EEXIST: a antiga fica; outro erro: não deu para gravar */ }
}
/* A reserva deste dono: o registro, RESERVA_ILEGIVEL, ou null (não há, ou é de outro). */
function reservaDe(lock) {
  var r = lerReserva();
  if (!r) return null;
  if (r.ilegivel) return r;
  return r.de === lock.pid ? r : null;
}
function apagarReserva() { try { fs.unlinkSync(RESERVA); } catch (e) { /* não havia */ } }

/* A conferência de um lock legível: a anotada nele ou, na falta, a da
   reserva feita para este mesmo dono. Devolve a identidade ({ pid, criadoEm,
   exe }, com null no que falta) ou null. */
function identidadeVisaoDe(lock) {
  if (pidValido(lock.pidVisao)) {
    var v = identidade(lock.visao);
    return (v && v.pid === lock.pidVisao) ? v : identidade(lock.pidVisao);
  }
  var r = reservaDe(lock);
  return (r && !r.ilegivel) ? identidade(r) : null;
}
function pidVisaoDe(lock) {
  var id = identidadeVisaoDe(lock);
  return id ? id.pid : null;
}

/* O ATESTADO DE SAÍDA LIMPA (LUC-511)
   A conferência espera os processos que dispara (a ficha, a leitura das
   fotos) e só então chama soltar(). Se nessa hora a trava ainda é da esteira,
   ela não solta nada; deixa escrito na reserva `fim: "limpo"`, com a própria
   identidade: é a fonte dizendo que a árvore dela acabou. A saída da esteira
   solta por ele, sem precisar da tabela de processos (numa máquina onde a
   lista nunca vem, toda busca com conferência prenderia a trava por 45 min).
   Só vale para a conferência anotada no lock: o número tem de ser o mesmo e,
   quando os dois lados têm a hora de criação, ela também. */
function atestada(lock, id) {
  var r = reservaDe(lock);
  if (!r || r.ilegivel || !id) return false;
  if (r.fim !== "limpo" || r.pid !== id.pid) return false;
  /* hora lida em outra base (outro boot) não se compara */
  if (r.base && id.base && r.base !== id.base) return false;
  /* O ATESTADO NUNCA PASSA POR CIMA DE SOBRA ANOTADA. A reserva é uma só: se
     outra conferência deixou nela um processo que não ficou provado morto, o
     "terminei limpo" desta não diz nada sobre ele. Sobra = duvidoso: quem
     responde é a prova de morte, com a tabela. É este o único juiz do
     atestado (a saída da esteira, o diagnóstico, a tela e o ativo() passam
     todos por aqui). */
  if (processosDaReserva(r).some(function (p) { return p.morto !== true; })) return false;
  return !(Number.isFinite(r.criadoEm) && Number.isFinite(id.criadoEm)) || r.criadoEm === id.criadoEm;
}
/* O que já está anotado na reserva deste lock e não está provado morto. */
function sobrasAnotadas(lock) {
  var r = reservaDe(lock);
  return (r && !r.ilegivel) ? processosDaReserva(r).filter(function (p) { return p.morto !== true; }) : [];
}
/* SÓ QUEM PROVA APAGA A RESERVA (LUC-511, rodada 3)
   A reserva é uma só, e outra conferência pode ter deixado nela um processo
   que não conseguiu encerrar. Até 25/11/2026 três saídas a apagavam sem olhar:
   a passagem da posse, a conferência que assume e o soltar(). A anotação
   sumia, a trava saía, e a busca seguinte entrava com aquele processo vivo.
   Agora:
     · quem troca a posse LEVA A SOBRA ADIANTE (regrava em nome do novo dono,
       antes de trocar o lock; sem conseguir gravar, não troca);
     · quem regrava PRESERVA;
     · quem solta com sobra de outro na reserva NÃO SOLTA: a trava fica, e
       quem a libera é a prova de morte (o tomar() da busca seguinte confere
       pela tabela), ou o prazo, que fica escrito;
     · só apaga quem provou (a prova disse "morto"), quem não achou sobra
       nenhuma, e o tomar(), que só chega a criar o lock por uma dessas vias.
   Devolve a sobra de OUTROS anotada para este lock: o que não está provado
   morto e não é `quemFica` (ele sabe de si). null = a reserva existe e não
   deu para ler: não se sabe, e na dúvida ninguém apaga nem troca. Vale também
   a reserva já regravada em nome de `quemFica` (uma troca que parou no meio). */
function sobrasPara(lock, quemFica) {
  var r = lerReserva();
  if (!r) return [];
  if (r.ilegivel) return null;
  if (r.de !== lock.pid && r.de !== quemFica) return [];
  return processosDaReserva(r).filter(function (p) { return p.morto !== true && p.pid !== quemFica; });
}
/* A conferência deixa o atestado, SEM apagar o que outra conferência anotou.
   Reserva que não deu para ler fica como está: não se escreve por cima do
   que não se leu. */
function atestar(l) {
  var r = reservaDe(l);
  if (r && r.ilegivel) return false;
  return gravarReserva(identidadeVisaoDe(l), l.pid, sobrasAnotadas(l), { fim: "limpo" });
}
function processosDaReserva(r) {
  var ps = (r && Array.isArray(r.processos)) ? r.processos.filter(function (p) { return p && pidValido(p.pid); }) : [];
  /* reserva de versão antiga: só os números de quem sobrou */
  if (r && Array.isArray(r.outros)) ps = ps.concat(r.outros.filter(pidValido).map(function (p) { return { pid: p, criadoEm: null, exe: null, papel: "filho", estado: "duvidoso", motivo: "identidade-incompleta" }; }));
  return ps;
}

/* Há conferência deste lock ainda na conta, sem ser a dona? NÃO LÊ A TABELA
   (o painel pergunta a cada consulta): conferência anotada que responde pelo
   número conta como ocupada, sem conferir a identidade; quem confere é o
   tomar() e a rota do clique. Reserva que não deu para ler, ou
   com alguém duvidoso anotado, conta como "há": na dúvida, ocupada. */
function conferenciaOrfa(lock) {
  var r = reservaDe(lock);
  if (r && r.ilegivel) return true;
  var pids = [];
  var doLock = pidValido(lock.pidVisao) ? identidadeVisaoDe(lock) : null;
  if (doLock && !atestada(lock, doLock)) pids.push(doLock.pid);
  if (r) {
    if (r.semConfirmar === true) return true;
    var ps = processosDaReserva(r);
    if (ps.some(function (p) { return p.estado === "duvidoso" && p.morto !== true; })) return true;
    if (r.fim !== "limpo") pids.push(r.pid);
    ps.forEach(function (p) { if (p.morto !== true) pids.push(p.pid); });
  }
  return pids.some(function (p) { return p !== lock.pid && !donoMorto(p); });
}

/* Um lock legível só vale se o dono não está provado morto E (bate há pouco
   OU, sem batimento, não estourou o TTL). O ilegível recente, ou de idade
   desconhecida, vale como ocupado; só a idade medida além do TTL o libera. */
function ativo(lock, agoraMs) {
  if (!lock) return false;
  if (lock.ilegivel) return !Number.isFinite(lock.em) || agoraMs - lock.em <= TTL_MIN * 60000;
  /* DONO MORTO, CONFERÊNCIA NA CONTA (LUC-458)
     A esteira saiu sem conseguir passar a trava nem provar que a conferência
     terminou (ou morreu sem chance de tentar): o lock aponta para um processo
     que não existe, mas a conferência anotada nele pode seguir escrevendo.
     Liberar aqui é deixar a próxima busca entrar por cima dela. Vale pelo
     prazo do lock sem batimento; a conferência assume a posse na batida
     seguinte (manterViva) e, dali em diante, o lock é dela e bate. */
  if (donoMorto(lock.pid)) {
    return conferenciaOrfa(lock) && agoraMs - (lock.em || 0) <= TTL_MIN * 60000;
  }
  if (typeof lock.batimento === "number") return agoraMs - lock.batimento <= SEM_BATIMENTO_MS;
  return agoraMs - (lock.em || 0) <= TTL_MIN * 60000;
}

/* O PRAZO LIBERA, MAS NUNCA EM SILÊNCIO (decisão de 25/11/2026)
   O prazo de 45 min (e o do batimento) não prova que ninguém escreve mais:
   ele existe porque travar o cliente para sempre seria pior. Quando uma trava
   é dada por vencida com alguém ainda respondendo, ou sem prova de que a
   conferência terminou, fica a linha LIBERADA_POR_PRAZO no registro, com quem
   ainda respondia. */
function quemAindaResponde(lock) {
  if (!lock || lock.ilegivel) return [{ motivo: "trava-ilegivel" }];
  var lista = [];
  if (!donoMorto(lock.pid)) lista.push({ pid: lock.pid, papel: "dono", dono: lock.dono || null });
  var r = reservaDe(lock);
  if (r && r.ilegivel) lista.push({ motivo: "anotacao-ilegivel" });
  var doLock = pidValido(lock.pidVisao) ? identidadeVisaoDe(lock) : null;
  var vistos = {};
  function soma(p, papel, motivo) {
    if (!p || !pidValido(p.pid) || p.pid === lock.pid || vistos[p.pid]) return;
    var responde = !donoMorto(p.pid);
    if (!responde && !motivo) return;
    vistos[p.pid] = true;
    lista.push({ pid: p.pid, criadoEm: p.criadoEm || null, exe: p.exe || null, papel: papel, responde: responde, motivo: motivo || null });
  }
  if (doLock && !atestada(lock, doLock)) soma(doLock, "conferencia");
  if (r && !r.ilegivel) {
    processosDaReserva(r).forEach(function (p) { if (p.morto !== true) soma(p, p.papel || "filho", p.estado === "duvidoso" ? (p.motivo || "duvidoso") : null); });
    if (r.fim !== "limpo") soma(r, "conferencia");
  }
  return lista;
}
function registrarPrazo(onde, lock, respondiam) {
  if (!respondiam || !respondiam.length) return;
  registrarBatidaPerdida("LIBERADA_POR_PRAZO", 0, { onde: onde, dono: (lock && lock.dono) || null, respondiam: respondiam });
}

/* A CONFERÊNCIA ANOTADA NUM LOCK DE DONO MORTO ESTÁ PROVADA MORTA? (LUC-511)
   É a conferência da identidade (número, hora de criação, programa) e da
   árvore, com a tabela de processos: custa ~1 s no Windows, e por isso só
   roda fora do laço da tela — no tomar(), antes de recusar uma busca por
   causa dela; e na rota do clique e no vigia (ocupadaConferida). Parte do
   que a reserva guardou (quem era da árvore, quem era
   duvidoso). */
function provaDaPresa(lock) {
  var id = identidadeVisaoDe(lock);
  if (!id) return null;
  var r = reservaDe(lock);
  if (r && r.ilegivel) return null;
  var memoria = Prova.memoriaDe(id, r ? processosDaReserva(r) : [], leitor());
  var prova = Prova.provarQueMorreu(id, { arvore: true, memoria: memoria, leitor: leitor(), registrar: registrarDaProva });
  return { id: id, memoria: memoria, prova: prova };
}
function provadaMorta(lock) {
  if (!lock || lock.ilegivel || !donoMorto(lock.pid)) return false;
  var p = provaDaPresa(lock);
  if (!p || p.prova.veredito !== "morto") return false;
  registrarBatidaPerdida("CONFERENCIA_PROVADA_MORTA", 0, { conferencia: p.id.pid });
  return true;
}

/* Bate pela trava enquanto este processo for o dono dela. Pode ser chamada
   antes de a posse chegar: o refino de visão nasce durante a coleta e só
   recebe a trava quando a esteira termina (passarPara) — a partir daí cada
   batida o encontra como dono. O intervalo é unref: não segura o processo
   vivo depois que o trabalho acabou. Devolve a função que para de bater. */
function manterViva() {
  /* A BATIDA PERDIDA FICA ESCRITA (LUC-458)
     A falha da troca era engolida em silêncio, e a conferência roda sem
     terminal (stdio "ignore"): três batidas perdidas seguidas soltam a trava
     com o dono vivo, e ninguém ficava sabendo por quê. Agora cada batida
     perdida vira uma linha em trava-batidas.log, ao lado do lock, e depois de
     duas seguidas a próxima insiste 5× mais (~1 s): é ela que decide se a
     trava caduca.
     Também conta a batida em que o dono não conseguiu LER o próprio lock (um
     programa segurando o arquivo): só depois de já ter batido como dono,
     porque antes disso "não li" pode ser só a posse que ainda não chegou. */
  var perdidasSeguidas = 0;
  var jaBateu = false;
  /* A CONFERÊNCIA ASSUME A TRAVA QUE FICOU SEM DONO (LUC-458)
     Dois jeitos de ela ficar trabalhando sem ser a dona, e sem ninguém mais
     para passar a posse:
       · o lock é de um processo morto e a anota (pidVisao): a esteira saiu
         sem conseguir passar nem encerrar. Ela regrava o lock em seu nome;
       · ela foi avisada de que herdaria (tomarParaConferir) e o lock sumiu: a
         esteira soltou sem saber dela (a anotação falhou). Ela toma.
     Nunca depois de ela mesma soltar: aí o trabalho acabou. */
  function assumir(l) {
    if (soltei) return null;
    if (l === null) {
      if (!herdeira) return null;
      if (!tomar(DONO_CONFERENCIA)) {
        /* outra busca chegou antes (a próxima batida a encontra), ou não deu
           para gravar: este segundo caso é batida perdida, e fica escrito */
        if (ultimaRecusa) perdeu("ASSUMIR_SEM_GRAVAR");
        return null;
      }
      return ler();
    }
    if (l.ilegivel || l.pid === process.pid) return l;
    var anotadaAqui = pidVisaoDe(l) === process.pid;
    /* dono NÃO PROVADO MORTO (responde, ou a pergunta falhou) é outra busca */
    if (!donoMorto(l.pid)) {
      /* A TRAVA É DE OUTRA BUSCA. Esta conferência herdaria de uma esteira
         que já não é a dona, e não está anotada no lock de quem é: está
         escrevendo dados/ ao mesmo tempo que outra busca. Nada que ela faça
         na trava conserta isso; ela se encerra (com os filhos), como a
         esteira a encerraria se pudesse. O botão "Conferir as fotos" refaz. */
      if (herdeira && !anotadaAqui && String(l.pid) !== herdadaDe) {
        registrarBatidaPerdida("OUTRA_BUSCA", 0);
        encerrarEsteProcesso();
      }
      return l;
    }
    if (!anotadaAqui) return l;
    /* a sobra que outra conferência anotou vai junto, em nome desta, ANTES de
       o lock trocar; sem conseguir, não assume nesta batida */
    var sobrasDaqui = sobrasPara(l, process.pid);
    if (sobrasDaqui === null) { perdeu("ASSUMIR_RESERVA_ILEGIVEL"); return l; }
    if (sobrasDaqui.length && !gravarReserva(identidadeVisaoDe(l), process.pid, sobrasDaqui)) { perdeu("ASSUMIR_SEM_GRAVAR_SOBRA"); return l; }
    var agora = relogio();
    try {
      substituir({ pid: process.pid, dono: DONO_CONFERENCIA, em: agora, batimento: agora }, REPETE_BATIMENTO);
      if (!sobrasDaqui.length) apagarReserva();
      return ler();
    } catch (e) {
      /* tenta na próxima batida; até lá o lock vale pela conferência viva */
      perdeu("ASSUMIR_" + ((e && e.code) || "ERRO"));
      return l;
    }
  }
  function perdeu(codigo) {
    perdidasSeguidas++;
    registrarBatidaPerdida(codigo, perdidasSeguidas);
  }
  function bater() {
    var insistir = perdidasSeguidas >= 2;
    var l = ler();
    for (var i = 0; l && l.ilegivel && jaBateu && i < (insistir ? REPETE_PASSAGEM : REPETE_BATIMENTO); i++) {
      esperarMs(5);
      l = lerUmaVez();
    }
    if (l && l.ilegivel && jaBateu) { perdeu("ILEGIVEL"); return; }
    l = assumir(l);
    if (!l || l.ilegivel || l.pid !== process.pid) return;
    l.batimento = relogio();
    try {
      substituir(l, insistir ? REPETE_PASSAGEM : REPETE_BATIMENTO);
      perdidasSeguidas = 0;
      jaBateu = true;
    } catch (e) {
      /* a versão anterior fica intacta; tenta na próxima */
      perdeu((e && e.code) || "ERRO");
    }
  }
  bater();
  var t = setInterval(bater, BATIMENTO_MS);
  if (t.unref) t.unref();
  return function () { clearInterval(t); };
}

/* Tenta tomar a trava. Devolve true se conseguiu.
   `dono` é só rótulo para a mensagem de erro ("esteira", "refino de visão"). */
/* A criação é `wx`: o arquivo nasce OU o sistema recusa, numa operação só.
   Antes era ler-e-depois-escrever, e o cabeçalho deste módulo já previa o
   gatilho — "o segundo clique acontece na primeira semana". Dois processos que
   começassem no mesmo instante liam `null` os dois, escreviam os dois e
   achavam que tinham a trava os dois: exatamente a corrida que o arquivo
   existe para impedir. */
function escrever(dono, agoraMs, flag) {
  /* O erro da PASTA vai marcado: criar a pasta sobre um arquivo dá EEXIST em
     alguns sistemas, e o tomar() leria isso como "o lock já existe". */
  try { fs.mkdirSync(path.dirname(ARQ), { recursive: true }); }
  catch (e) { e.semPasta = true; throw e; }
  /* Abrir e escrever em dois passos: se o `open` passou, o arquivo é deste
     processo. Se a escrita falhar depois (disco cheio) ou ficar pela metade,
     ele sai junto — um lock vazio ou incompleto largado aqui seguraria a
     próxima busca por todo o TTL, agora que isso conta como ocupado.
     O `writeSync` pode gravar menos do que recebeu sem lançar: repete até o
     fim, e escrita que não anda é erro. */
  var fd = fs.openSync(ARQ, flag);
  try {
    var dado = Buffer.from(JSON.stringify({
      pid: process.pid, dono: dono || "esteira", em: agoraMs
    }, null, 2), "utf8");
    for (var feito = 0; feito < dado.length; ) {
      var n = fs.writeSync(fd, dado, feito, dado.length - feito);
      if (!(n > 0)) throw new Error("a escrita da trava não avançou");
      feito += n;
    }
  } catch (e) {
    try { fs.closeSync(fd); } catch (e2) { /* já fechado */ }
    fd = null;
    try { fs.unlinkSync(ARQ); } catch (e3) { /* fica; sai pelo TTL */ }
    throw e;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

/* Por que a última tentativa de tomar foi recusada, quando não foi por haver
   outra busca: a mensagem() precisa disso para não dizer "já existe uma
   busca" a quem só não conseguiu gravar. */
var ultimaRecusa = null;
var TRANSITORIOS = ["EPERM", "EACCES", "EBUSY"];

function criar(dono, agoraMs) {
  try { escrever(dono, agoraMs, "wx"); return null; }
  catch (e) { return e; }
}
function jaExiste(e) { return e.code === "EEXIST" && !e.semPasta; }
function semGravar(e) {
  ultimaRecusa = { tipo: "sem-gravar", codigo: e.code || null };
  return false;
}

function tomar(dono, agoraMs) {
  agoraMs = agoraMs || relogio();
  ultimaRecusa = null;
  soltei = false;      /* "já soltei" vale até a tomada seguinte */
  limparTemporariosVelhos(Date.now());

  var erro = criar(dono, agoraMs);
  if (!erro) { apagarReserva(); return true; }

  /* Erro que não é "já existe". Três casos, e a leitura diz qual:
       · o lock ESTÁ lá e dá para ler: no Windows, abrir o arquivo no instante
         em que o dono o troca (rename) pode dar EPERM em vez de EEXIST. Quem
         decide é o julgamento de sempre, abaixo;
       · a leitura também falha: logo depois de um soltar(), o Windows ainda
         está apagando o arquivo ("delete pending") e nega tudo por alguns
         milissegundos. Julgar agora seria recusar a busca por uma trava que
         acabou de ser solta: repete o `wx` por ~200 ms antes;
       · não há lock nenhum e não deu para criar: pasta sem permissão, disco
         cheio, arquivo preso. Nos erros que costumam passar sozinhos, insiste
         por ~1 s. Persistiu: RECUSA (LUC-458).
     Até 23/11/2026 o terceiro caso devolvia `true` com um aviso no terminal:
     a busca seguia sem trava nenhuma. Parecia o mal menor, mas quem não grava
     dados/.esteira.lock também não grava dados/fila/ nem o data.js: seguir só
     adiava a falha para o meio da busca, com a única exclusão mútua do
     produto desligada no caminho. */
  if (!jaExiste(erro)) {
    var visto = ler();
    for (var i = 0; TRANSITORIOS.indexOf(erro.code) >= 0 &&
         ((visto === null && i < REPETE_PASSAGEM) ||
          (visto && visto.ilegivel && i < REPETE_BATIMENTO)); i++) {
      esperarMs(5);
      erro = criar(dono, agoraMs);
      if (!erro) { apagarReserva(); return true; }
      if (jaExiste(erro)) break;
      visto = lerUmaVez();
    }
    if (!jaExiste(erro) && ler() === null) return semGravar(erro);
  }

  /* Já existia. Se o dono está vivo e dentro do TTL, é dele mesmo. */
  var atual = ler();
  /* Ocupada só por uma conferência anotada num lock de dono morto: antes de
     recusar, confere a identidade dela. O número pode já ser de outro
     programa (recusaria por até 45 min à toa); provada morta, limpa e toma. */
  if (ativo(atual, agoraMs) && !provadaMorta(atual)) return false;
  /* venceu pelo prazo (ou pelo batimento) com alguém ainda respondendo */
  if (atual && !ativo(atual, agoraMs)) registrarPrazo("tomar", atual, quemAindaResponde(atual));

  /* Órfão (dono morto) ou estourado: limpa e tenta uma vez só. Quem perder
     esta corrida encontra o lock do vencedor e desiste, como deve.
     Só apaga o que LEU e julgou inativo. Se a leitura disse "não existe", não
     há o que apagar: apagar às cegas removeria o lock de quem acabou de
     nascer, e o `wx` abaixo decide sozinho.
     RELÊ ANTES DE APAGAR (LUC-511, revisão do b2cdc32): a prova de morte
     acima lê a tabela de processos (segundos, no Windows). Se nesse meio
     outra busca limpou o lock velho e criou o dela, apagar agora seria
     apagar o lock de quem venceu, e as duas seguiriam donas. */
  if (atual && !apagarSeAindaFor(atual)) return false;
  erro = criar(dono, agoraMs);
  /* o órfão que este processo acabou de apagar também passa pelo "delete
     pending" do Windows: a mesma insistência curta de cima */
  for (var j = 0; erro && !jaExiste(erro) && TRANSITORIOS.indexOf(erro.code) >= 0 && j < REPETE_BATIMENTO; j++) {
    esperarMs(5);
    erro = criar(dono, agoraMs);
  }
  if (!erro) { apagarReserva(); return true; }
  /* Perdeu a corrida para outro (EEXIST), ou o órfão saiu e a gravação falhou:
     só o segundo caso é "não deu para gravar". */
  if (!jaExiste(erro) && ler() === null) return semGravar(erro);
  return false;
}

/* Por que o último tomar() recusou, quando não foi por haver outra busca:
   "sem-gravar", ou null. Para quem precisa decidir o que dizer (a análise de
   loja) sem depender do texto da mensagem. */
function motivoDaRecusa() { return ultimaRecusa ? ultimaRecusa.tipo : null; }

/* Passa a posse para outro processo sem soltar a trava — é o que o esteira.js
   faz ao disparar o refino de visão em background. A posse já nasce com
   batimento: quem a recebe é um dono que bate (manterViva), e a janela até a
   primeira batida dele fica coberta. */
function passarPara(pid, dono) {
  /* a sobra que outra conferência anotou vai junto, em nome de quem recebe a
     trava, ANTES de o lock trocar; sem conseguir gravar (ou sem conseguir ler
     a reserva), não passa */
  var atual = ler();
  var temLock = !!atual && !atual.ilegivel;
  var sobras = temLock ? sobrasPara(atual, pid) : [];
  if (sobras === null) return false;
  if (sobras.length) {
    var quem = pidVisaoDe(atual) === pid ? identidadeVisaoDe(atual) : identidade(pid);
    if (!gravarReserva(quem, pid, sobras)) return false;
  }
  try {
    var agora = relogio();
    substituir({
      pid: pid, dono: dono || "refino de visão", em: agora, batimento: agora
    }, REPETE_PASSAGEM);
    if (!sobras.length) apagarReserva();
    return true;
  } catch (e) { return false; /* a posse anterior continua intacta no arquivo */ }
}

/* A coleta (filha da esteira) anota na trava o pid do refino de visão: é para
   ele que a esteira passa a posse no fim. Era ler-e-regravar cru no
   scripts/coleta.js, com a mesma janela de arquivo vazio do batimento.
   Só anota em lock legível deste processo ou do pai (a esteira). */
function anotarVisao(quem, repeticoes) {
  var id = identidade(quem);
  var insiste = Number.isSafeInteger(repeticoes) ? repeticoes : REPETE_PASSAGEM;
  var atual = ler();
  /* a leitura insiste tanto quanto a troca: um programa segurando o lock por
     um instante não pode custar a conferência que acabou de nascer */
  for (var i = 0; atual && atual.ilegivel && i < insiste; i++) {
    esperarMs(5);
    atual = lerUmaVez();
  }
  if (!atual || atual.ilegivel ||
      (atual.pid !== process.pid && atual.pid !== process.ppid) ||
      !id) return false;
  atual.pidVisao = id.pid;
  atual.visao = id;
  try { substituir(atual, insiste); return true; }
  catch (e) { return false; }
}

/* ANOTA, OU ENCERRA O FILHO (LUC-458)
   A coleta acabou de disparar a conferência. Se a anotação falha, a esteira
   não fica sabendo que ela existe: termina, solta a trava, e a conferência
   segue sozinha, sem bater. `haviaDono` é o que a coleta viu antes de
   disparar: sem trava nenhuma (coleta.js rodado solto) a conferência toma a
   dela, e não há o que encerrar.
   Antes de encerrar, tenta a anotação de reserva (um arquivo ao lado do
   lock): com ela a esteira fica sabendo da conferência do mesmo jeito, e
   ninguém precisa morrer. Só sem lock E sem reserva é que encerra.
   Enquanto o sistema não deixa encerrar, a anotação segue sendo tentada a
   cada volta: se ela passar primeiro, a conferência fica (a esteira vai
   passar a posse para ela) e o encerramento é abandonado.
   Devolve "anotou", "anotou-ao-lado", "sem-trava", "encerrou" (a conferência
   foi encerrada por aqui), "terminou-sozinha" (ela acabou por conta
   própria, ou o número dela já era de outro programa: ninguém foi encerrado)
   ou "prazo" (nem anotou nem provou o fim dentro do prazo de uma trava). */
/* Anota a conferência ao lado do lock sem apagar a sobra que já estava lá. */
function anotarAoLado(id, dono) {
  var s = sobrasPara({ pid: dono }, id.pid);
  if (s === null) return false;
  return gravarReserva(id, dono, s);
}
function anotarVisaoOuEncerrar(quem, haviaDono, completar) {
  var id = identidade(quem);
  var pid = id ? id.pid : null;
  if (anotarVisao(id)) return "anotou";
  if (!haviaDono) return "sem-trava";
  /* a troca do lock foi negada: anota ao lado. O dono é o do lock; sem
     conseguir lê-lo, é o pai (a coleta é filha da esteira). */
  var l = ler();
  var dono = (l && !l.ilegivel) ? l.pid : process.ppid;
  if (pidValido(pid) && (dono === process.pid || dono === process.ppid) && anotarAoLado(id, dono)) {
    return "anotou-ao-lado";
  }
  /* NÃO DESISTE (decisão de 24/11/2026). Sem lock, sem reserva e sem
     conseguir encerrar, devolver o controle seria deixar a esteira soltar a
     trava com a conferência viva. Na dúvida, ocupada: quem chama (a coleta)
     fica aqui, a esteira que a espera segue viva e dona da trava, e as três
     coisas são tentadas de novo, com recuo de até 5 s, enquanto a
     conferência viver. Não é espera muda: a cada ~30 s sai uma linha no
     terminal e no registro da trava. Termina quando a anotação passa, quando
     o encerramento passa, ou quando a conferência acaba sozinha.
     TEM TETO (LUC-511, revisão de 10/12/2026): sem a lista de processos, nem
     "vivo e conferido" (para anotar) nem "morto" (para sair) chegam nunca, e
     a renovação a cada volta mantinha a trava da esteira valendo para
     sempre. Passado o prazo de uma trava inteira desde o começo da espera,
     a coleta devolve "prazo": a esteira segue e, no fim, solta a trava sem
     conferência anotada. É o limite de sempre (o mesmo do segurarAVez), e
     não é calado: fica LIBERADA_POR_PRAZO no registro, com quem estava na
     conta.
     `completar` (opcional) relê a identidade da conferência: se a primeira
     leitura falhou (identidade incompleta), ela nunca seria dada por viva e
     conferida, e a anotação nunca passaria mesmo com o disco de volta. */
  var resultado = null, pausaMs = 250, inicio = relogio(), ultimoAviso = inicio;
  /* O que a prova já sabe da árvore da conferência (quem é dela, quem é
     duvidoso, a quem já se pediu o encerramento) atravessa as voltas aqui. */
  var memoria = {};
  function principalVivo(estado) {
    return !!estado && estado.processos.some(function (p) { return p.papel === "principal" && p.estado === "vivo"; });
  }
  function tentarAnotar(estado) {
    /* Só se anota conferência VIVA E CONFERIDA nesta leitura (o número, a
       hora de criação e o programa batem). Responder pelo número não basta:
       ele pode já ser de outro programa, e a esteira passaria a trava para
       ele. E se o principal morreu e sobrou um filho, anotar o número morto
       faria a esteira concluir "sem conferência" e soltar a trava com o
       filho trabalhando. */
    if (!principalVivo(estado)) return false;
    /* Depois que o sistema ACEITOU um pedido de encerramento não se anota
       mais: pedido aceito não prova morte, mas pode ter derrubado um pedaço
       da árvore (um filho, por exemplo), e anotar seria dar por inteira uma
       conferência que pode estar pela metade. Daí em diante só resta
       terminar de encerrar. Enquanto o sistema NEGA o pedido ao principal
       (e, por isso, ninguém mais recebeu pedido), a anotação segue sendo
       tentada a cada volta: se ela passar primeiro, a conferência fica,
       inteira, e a esteira passa a posse para ela. */
    if (memoria.pedidosAceitos > 0) return false;
    if (anotarVisao(id, 0)) { resultado = "anotou"; return true; }
    var agora = ler();
    var donoAgora = (agora && !agora.ilegivel) ? agora.pid : process.ppid;
    if ((donoAgora === process.pid || donoAgora === process.ppid) && anotarAoLado(id, donoAgora)) {
      resultado = "anotou-ao-lado"; return true;
    }
    return false;
  }
  /* "Encerrou" só com o veredito "morto" da prova: o principal e todos os
     que nasceram dele, vistos mortos numa leitura. E só se diz "encerrou"
     quando algum pedido ao principal foi aceito; se ela terminou sozinha, ou
     o número já era de outro programa, a resposta é "terminou-sozinha". */
  var pedidosAoPrincipal = 0;
  for (;;) {
    /* a identidade que veio incompleta é lida de novo; nenhum pedido saiu
       por ela (pedido exige identidade completa), então a memória recomeça
       com a identidade conferida */
    if (typeof completar === "function" && !Prova.identidadeCompleta(id, leitor()) && !(memoria.pedidosAceitos > 0)) {
      var relida = null;
      try { relida = identidade(completar()); } catch (e) { relida = null; }
      if (relida && relida.pid === pid && Prova.identidadeCompleta(relida, leitor())) { id = relida; memoria = {}; }
    }
    /* uma tentativa de cada coisa por volta: o recuo fica entre as voltas,
       para não martelar o disco */
    var prova = encerrarConferencia(id, tentarAnotar, null, memoria, 1);
    pedidosAoPrincipal += prova.pedidosAoPrincipal;
    if (resultado) return resultado;
    if (prova.veredito === "morto") return pedidosAoPrincipal > 0 ? "encerrou" : "terminou-sozinha";
    if (relogio() - inicio > TTL_MIN * 60000) {
      var naConta = prova.processos.filter(function (x) { return x.estado === "vivo" || x.estado === "duvidoso"; });
      registrarPrazo("anotar", ler(), naConta.length ? naConta : [{ pid: pid, papel: "conferencia", motivo: prova.motivo || prova.veredito }]);
      return "prazo";
    }
    /* a trava da esteira vale pela idade (ela não bate, e está parada à
       espera desta coleta): quem espera a renova, quando o sistema deixa */
    renovar(0, true);
    if (relogio() - ultimoAviso >= AVISO_ESPERA_MS) {
      ultimoAviso = relogio();
      var ha = Math.round((ultimoAviso - inicio) / 1000);
      console.error("aviso: não consegui registrar a conferência das fotos na trava nem confirmar que ela terminou (há " + ha + " s).\n" +
        "       A busca segura a vez e tenta de novo; nenhuma outra busca começa enquanto a trava dela valer.");
      registrarBatidaPerdida("SEM_ANOTAR", Math.max(1, Math.round(ha / 30)), { veredito: prova.veredito, motivo: prova.motivo });
    }
    dormir(pausaMs);
    pausaMs = Math.min(pausaMs * 2, 5000);
  }
}

/* O pid do refino anotado na trava, para a esteira decidir se passa a posse.
   `ilegivel: true` quer dizer "não deu para saber": quem chama não pode
   concluir que não há refino. Era um `JSON.parse` cru no scripts/esteira.js:
   a leitura que falhava virava "sem pid" e a esteira soltava a trava com o
   refino vivo. */
function lerPidVisao() {
  var l = ler();
  if (!l) return { pid: null, criadoEm: null, exe: null, ilegivel: false };
  if (l.ilegivel) return { pid: null, criadoEm: null, exe: null, ilegivel: true };
  if (!pidValido(l.pidVisao)) {
    var r = reservaDe(l);
    if (r && r.ilegivel) return { pid: null, criadoEm: null, exe: null, ilegivel: true };
  }
  var id = identidadeVisaoDe(l);
  if (!id) return { pid: null, criadoEm: null, exe: null, ilegivel: false };
  return { pid: id.pid, criadoEm: id.criadoEm, exe: id.exe, base: id.base, ilegivel: false };
}

/* A ESTEIRA TERMINOU: A TRAVA VAI PARA O REFINO DE VISÃO?
   Devolve o que aconteceu, e quem chama age conforme:
     "passou"    — a posse é do refino, que está vivo e bate;
     "sem-visao" — não há refino anotado, ou está PROVADO que ele e os
                   processos dele terminaram (ou ele deixou o atestado de
                   saída limpa): pode soltar;
     "sem-confirmar" — há refino anotado e não deu para provar nem que vive
                   nem que terminou (a lista de processos não veio, a
                   identidade é incompleta, sobrou um processo duvidoso). A
                   trava NÃO é solta nem passada;
     "ilegivel"  — não deu para ler a trava. Ela segue valendo como ocupada
                   para todo mundo enquanto estiver ilegível;
     "falhou"    — o refino está vivo e o sistema negou a troca do arquivo
                   por ~1 s. O lock continua com o pid de quem chamou;
     "nao-e-dono" — a trava é de outro processo: não mexe.
   O `passarPara` devolve false quando falha; até 18/11/2026 a esteira
   marcava a passagem como feita sem olhar, e desligava a segunda tentativa
   que a saída do processo faria. */
function passarParaVisao(dono, contexto) {
  /* Só o dono passa (LUC-458). Sem esta conferência, uma esteira que perdeu a
     trava (ficou além do prazo e outra busca tomou) gravava por cima do lock
     do novo dono, com o pid da conferência dela. */
  var l = ler();
  if (!l) return "sem-visao";
  if (l.ilegivel) return "ilegivel";
  if (l.pid !== process.pid) return "nao-e-dono";
  if (!pidValido(l.pidVisao)) {
    var r = reservaDe(l);
    if (r && r.ilegivel) return "ilegivel";   /* há anotação ao lado e não deu para ler qual */
  }
  var id = identidadeVisaoDe(l);
  if (!id) return "sem-visao";
  /* a própria conferência deixou escrito que terminou, com os filhos */
  if (atestada(l, id)) return "sem-visao";
  /* A CONFERÊNCIA ANOTADA QUE NÃO RESPONDE MAIS NÃO É "ACABOU" (LUC-511): ela
     roda a ficha e a leitura das fotos em processos próprios, que seguem
     escrevendo dados/ depois de ela morrer. Quem diz que acabou é a prova de
     morte da árvore, numa leitura da tabela de processos. */
  var c = contexto || {};
  c.id = id;
  c.memoria = Prova.memoriaDe(id, processosDaReserva(reservaDe(l)), leitor());
  var p = c.prova = Prova.provarQueMorreu(id, { arvore: true, memoria: c.memoria, leitor: leitor(), registrar: registrarDaProva });
  /* provado morto, com a sobra que estava na reserva incluída na prova */
  if (p.veredito === "morto") { c.provou = true; return "sem-visao"; }
  /* só se passa a trava para a conferência VIVA E CONFERIDA (número, hora de
     criação e programa): apontar a trava para um número que hoje é de outro
     programa é pior que não passar */
  var principalVivo = p.processos.some(function (x) { return x.papel === "principal" && x.estado === "vivo"; });
  if (p.veredito === "vivo" && principalVivo) return passarPara(id.pid, dono) ? "passou" : "falhou";
  return "sem-confirmar";
}

/* O dono renova o próprio lock sem mudar mais nada: o prazo volta a contar de
   agora. É o que impede a trava de vencer enquanto o dono espera a
   conferência morrer (o lock da esteira não tem batimento: vale pela idade). */
function renovar(repeticoes, doPai) {
  var l = ler();
  /* `doPai`: a coleta, que espera pela esteira que a lançou (é dela a trava) */
  if (!l || l.ilegivel || (l.pid !== process.pid && !(doPai && l.pid === process.ppid))) return false;
  l.em = relogio();
  try { substituir(l, repeticoes); return true; }
  catch (e) { return false; }
}

/* ENCERRA A CONFERÊNCIA QUE FICOU SEM TRAVA (LUC-458)
   Renova o lock de quem chama (quando é o dono) e encerra a árvore do pid.
   A renovação insiste ~1 s antes de começar e, se o sistema seguir negando a
   troca, tenta de novo a cada volta da espera. Devolve true quando a árvore
   acabou; false quando o teto estourou. */
var TETO_ENCERRAR_MS = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_TRAVA_ENCERRAR_TETO_MS);
  return (n !== null && n > 0) ? n : null;   /* null = o padrão do encerrar-grupo (30 s) */
})();
/* De quanto em quanto tempo a espera sem teto da anotação avisa que segue
   esperando, e quanto dura cada tentativa de encerrar dentro dela. */
var AVISO_ESPERA_MS = (function () {
  var n = require("./regras.js").comoNumero(process.env.JOOM_TRAVA_AVISO_ESPERA_MS);
  return (n !== null && n > 0) ? n : 30 * 1000;
})();
/* O que a prova manda registrar: no máximo uma linha por código a cada 30 s
   neste processo. Quando o motivo é a lista de processos que não veio, o
   aviso também sai: sem ela ninguém é encerrado nem dado por terminado, e
   quem está olhando precisa saber por quê. SEM COMANDO (revisão de
   10/12/2026): este aviso sai também de quem roda por um botão do painel
   (a esteira, a conferência), e as últimas linhas da tarefa aparecem na
   tela; ali não se pede para rodar comando (docs/regras/framework.md,
   regra 8). */
var ultimoRegistro = {};
function registrarDaProva(codigo, detalhe) {
  var agora = relogio();
  if (ultimoRegistro[codigo] !== undefined && agora - ultimoRegistro[codigo] < 30000) return;
  ultimoRegistro[codigo] = agora;
  registrarBatidaPerdida(codigo, 0, detalhe);
  if (codigo === "PROVA_SEM_TABELA") {
    console.error("aviso: o " + (process.platform === "win32" ? "Windows" : "sistema") + " não respondeu quais programas estão abertos; sem isso não encerro nenhum nem dou a conferência das fotos por terminada.\n" +
      "       Enquanto isso a vez da busca continua presa (no máximo por " + Math.ceil(TTL_MIN) + " min), e a leitura é tentada de novo. Se isso se repetir, reinicie o computador.");
  }
}

/* Devolve o resultado da prova ({ veredito, motivo, processos… }; ver
   nucleo/encerrar-grupo.js). Quem chama só solta a trava com "morto". */
function encerrarConferencia(quem, desistirSe, tetoMs, memoria, voltas) {
  var renovou = renovar(REPETE_PASSAGEM);
  return require("./encerrar-grupo.js")(identidade(quem) || { pid: null }, {
    memoria: memoria,
    leitor: leitor(),
    voltas: voltas,
    tetoMs: tetoMs || TETO_ENCERRAR_MS,
    registrar: registrarDaProva,
    aCadaVolta: function (estado) {
      if (!renovou) renovou = renovar(0);
      return typeof desistirSe === "function" && desistirSe(estado) === true;
    }
  });
}

/* O DONO SEGURA A VEZ (LUC-511)
   Não deu para provar que a conferência terminou, o lock sozinho não protege
   (a conferência anotada nele não responde mais) e não deu para deixar
   escrito ao lado dele quem sobrou. Se o dono sair agora, o lock passa a
   apontar só para processos mortos e a próxima busca entra. Então ele fica:
   enquanto este processo viver, a trava é dele e vale (pela idade, que ele
   renova a cada volta quando o sistema deixa). A cada volta prova de novo,
   pede o encerramento de quem estiver vivo e conferido e tenta anotar, com
   recuo de até 5 s; a cada ~30 s sai uma linha no terminal e no registro.
   Termina quando:
     · a prova diz "morto" (quem chama solta a trava);
     · `resolveu()` devolve true: a anotação gravou, ou o lock voltou a
       proteger sozinho (o dono pode sair);
     · a trava deixou de ser deste processo: segurar não protege mais nada;
     · a trava venceu pelo prazo (o sistema também não deixou renovar), ou
       passou o prazo de uma trava inteira desde o começo da espera. É o
       limite de sempre, ninguém fica travado para sempre; e fica escrito
       (LIBERADA_POR_PRAZO), com quem ainda estava na conta.
   Devolve a última prova. É síncrono, como tudo aqui: roda na saída da esteira. */
function segurarAVez(quem, memoria, resolveu) {
  var inicio = relogio(), ultimoAviso = -Infinity, pausaMs = 250, avisos = 0;
  for (;;) {
    if (relogio() - ultimoAviso >= AVISO_ESPERA_MS) {
      ultimoAviso = relogio();
      console.error("aviso: não consegui confirmar que a conferência das fotos terminou nem deixar isso anotado" +
        (avisos ? " (há " + Math.round((ultimoAviso - inicio) / 1000) + " s)" : "") + ".\n" +
        "       A busca segura a vez e tenta de novo; nenhuma outra busca começa enquanto a trava dela valer.\n" +
        "       Não feche a janela preta do IAnalytic (nem o terminal, se a busca foi aberta por ele): a busca sai sozinha quando der para confirmar ou anotar, em até " + Math.ceil(TTL_MIN) + " min.");
      registrarBatidaPerdida("RESERVA_SEM_GRAVAR", ++avisos);
    }
    dormir(pausaMs);
    pausaMs = Math.min(pausaMs * 2, 5000);
    var p = encerrarConferencia(quem, null, null, memoria, 1);
    if (p.veredito === "morto") return p;
    if (resolveu()) return p;
    var l = ler();
    if (!l || (!l.ilegivel && l.pid !== process.pid)) {
      registrarBatidaPerdida("SEGURAR_SEM_TRAVA", avisos);
      return p;
    }
    if ((!l.ilegivel && !ativo(l, relogio())) || relogio() - inicio > TTL_MIN * 60000) {
      var naConta = p.processos.filter(function (x) { return x.estado === "vivo" || x.estado === "duvidoso"; });
      registrarPrazo("segurar", l, naConta);
      return p;
    }
  }
}

/* A saída da esteira, qualquer que seja. UM CAMINHO SÓ (LUC-511): pergunta à
   prova de morte pela conferência anotada (identidade do lock, árvore) e age
   pelo veredito. Devolve o que aconteceu:
     "passou"        — a conferência está viva e conferida, e a posse é dela;
     "sem-visao"     — não havia conferência, ou está provado que ela e os
                       processos dela terminaram (ou ela deixou o atestado de
                       saída limpa): a trava foi solta;
     "encerrou"      — a passagem falhou, ou a conferência morreu e deixou
                       processos vivos e conferidos: eles foram encerrados, a
                       prova disse "morto", e só então a trava foi solta. O
                       botão "Conferir as fotos" refaz o que faltou;
     "nao-encerrou"  — nem passar nem encerrar (o sistema não deixou, até o
                       teto). A trava NÃO é solta;
     "sem-confirmar" — não deu para provar que a conferência terminou (a
                       lista de processos não veio, identidade incompleta,
                       processo duvidoso). Ninguém é encerrado e a trava NÃO
                       é solta.
                       Nos dois últimos o lock fica com este pid e a
                       conferência anotada, o que a prova sabia vai para a
                       reserva, e a trava segue valendo até a conferência
                       assumir (na batida seguinte), alguém provar que ela
                       terminou (o tomar() da busca seguinte confere), ou o
                       prazo. Se nem a reserva deu para gravar e o lock não
                       protege sozinho, esta função só devolve depois de
                       segurar a vez (ver `segurarAVez`);
     "ilegivel"      — o lock fica como está e segura a próxima busca enquanto
                       não puder ser lido, no máximo pelo TTL;
     "com-sobra"     — ia soltar, mas a reserva ainda anota processo que
                       ninguém deu por terminado (ver `soltar`): a trava
                       fica, até a busca seguinte provar ou o prazo;
     "nao-e-dono"    — a trava já é de outro processo: nada a fazer aqui. */
function encerrarDono(dono) {
  var c = {};
  var r = passarParaVisao(dono, c);
  /* soltar() relê o lock: se ele ficou ilegível depois da decisão, não solta */
  /* quem provou apaga a reserva; só então solta */
  if (r === "sem-visao" && c.provou) apagarReserva();
  if (r === "sem-visao" && !soltar()) r = porQueNaoSoltou();
  if (r === "falhou" || r === "sem-confirmar") {
    var passagemFalhou = r === "falhou";
    var prova = c.prova;
    /* há quem esteja vivo e conferido: pede e repete, até o teto. Duvidoso
       nunca recebe pedido: fica na conta e segura a trava. */
    if (prova.veredito === "vivo") prova = encerrarConferencia(c.id, null, null, c.memoria);
    /* só promete a proteção que existe: o lock segue valendo, depois que este
       processo sair, se a conferência (ou um processo dela) ainda está na conta */
    var protegida = function () { var la = ler(); return !!la && !la.ilegivel && conferenciaOrfa(la); };
    if (prova.veredito !== "morto") {
      /* o que a prova sabe (quem sobrou, quem é duvidoso) fica anotado ao
         lado do lock: a trava vale por eles, e quem conferir depois parte daí */
      var anotarQuemSobrou = function () { return gravarReserva(c.id, process.pid, Prova.guardar(c.memoria)); };
      /* A ANOTAÇÃO NÃO GRAVOU E O LOCK NÃO PROTEGE SOZINHO (LUC-511)
         Até 24/11/2026 o `false` da reserva era ignorado: a esteira saía, o
         lock ficava só com processos mortos e a próxima busca entrava com um
         filho da conferência ainda escrevendo. Sem ter onde escrever, a única
         proteção que resta é este processo continuar vivo e dono da trava. */
      if (!anotarQuemSobrou() && !protegida()) {
        prova = segurarAVez(c.id, c.memoria, function () { return anotarQuemSobrou() || protegida(); });
      }
    }
    if (prova.veredito === "morto") apagarReserva();        /* quem provou apaga */
    if (prova.veredito === "morto" && !soltar()) {
      /* provado morto, mas o arquivo da trava não saiu: não diz que soltou */
      r = porQueNaoSoltou();
    } else if (prova.veredito === "morto") {
      if (c.memoria.pedidosAceitos > 0) {
        r = "encerrou";
        console.error(passagemFalhou
          ? "aviso: a conferência das fotos foi encerrada porque não consegui passar a trava para ela.\n       O botão Conferir as fotos continua de onde parou."
          : "aviso: a conferência das fotos tinha parado antes da hora e deixou processos abertos; eles foram encerrados antes de liberar a próxima busca.\n       O botão Conferir as fotos continua de onde parou.");
      } else r = "sem-visao";
    } else {
      r = passagemFalhou ? "nao-encerrou" : "sem-confirmar";
      registrarBatidaPerdida(passagemFalhou ? "NAO_ENCERROU" : "SEM_CONFIRMAR", 0, { motivo: prova.motivo });
      console.error((passagemFalhou
        ? "aviso: não consegui passar a trava para a conferência das fotos nem encerrá-la.\n"
        : "aviso: não consegui confirmar se a conferência das fotos terminou (" + motivoEmPalavras(prova.motivo) + ").\n") +
        (protegida()
          ? "       A trava continua valendo por até " + Math.ceil(TTL_MIN) + " min, ou até dar para confirmar que a conferência terminou: espere antes de começar outra busca."
          : "       Não consegui confirmar que ela parou: espere alguns minutos antes de começar outra busca."));
    }
  }
  if (r === "nao-e-dono") {
    console.error("aviso: a trava já era de outra busca quando esta terminou; não mexi nela.");
  }
  if (r === "com-sobra") {
    console.error("aviso: ainda há um processo de conferência anotado ao lado da trava que não consegui dar por terminado, então não a soltei.\n" +
      "       A próxima busca confere se ele terminou antes de recusar; no pior caso, a trava vence sozinha em até " + Math.ceil(TTL_MIN) + " min.");
  }
  if (r === "ilegivel") {
    console.error("aviso: não consegui ler a trava ao terminar, então não a soltei.\n" +
      "       A próxima busca pode ser recusada por até " + Math.ceil(TTL_MIN) + " min. " +
      "Ela vence sozinha depois desse prazo.");
  }
  return r;
}

/* O pid do dono, para a coleta dizer ao refino de quem ele vai herdar a
   trava. Vazio quando não há trava ou não deu para ler: o filho tenta tomar
   a dele e, se houver busca, é recusado. */
function pidDoDono() {
  var l = ler();
  return (l && !l.ilegivel) ? l.pid : null;
}

/* Solta só o que é seu. O repositório tem UM lugar que toma a trava
   (esteira.js) e QUATRO que soltam, três dos quais nunca a tomaram: o
   conferir-ficha.js e o refinar-visao.js são disparados em background pela
   coleta.js e, ao terminar, apagavam o lock que encontrassem — o da esteira que
   ainda estava rodando. Daí uma segunda busca começava sobre a primeira, que é
   o cenário do cabeçalho: produtos de uma e custos de outra, sem erro nenhum.

   Lock inativo (dono morto ou TTL estourado) qualquer um limpa — é lixo, e
   deixá-lo para trás é o que trava o cliente até alguém apagar na mão.
   O ilegível recente não é lixo: ninguém conferiu de quem ele é, então fica. */
var recusaDoSoltar = null;
/* Por que o último soltar() deste processo não soltou: a sobra anotada, ou o
   resto (lock ilegível, arquivo que não saiu). A mensagem da saída da esteira
   dizia "não consegui ler a trava" nos dois casos. */
function porQueNaoSoltou() { return recusaDoSoltar === "sobra" ? "com-sobra" : "ilegivel"; }
function soltar() {
  recusaDoSoltar = null;
  var l = ler();
  var anotadaAqui = !!l && !l.ilegivel && pidVisaoDe(l) === process.pid;
  /* A conferência anotada num lock de dono PROVADO morto solta: ele só valia por ela. */
  var meuPorAnotacao = anotadaAqui && donoMorto(l.pid);
  if (l && l.pid !== process.pid && !meuPorAnotacao && ativo(l, relogio())) {
    /* a trava ainda é da esteira: a conferência não solta, mas deixa escrito
       que terminou (ver `atestada`) */
    if (anotadaAqui) atestar(l);
    return false;
  }
  /* A TRAVA É DESTE PROCESSO (dono, ou conferência anotada num lock de dono
     morto) E A RESERVA TEM SOBRA DE OUTRO: não solta. O trabalho daqui
     acabou, mas aquele processo pode estar escrevendo. A trava fica (com o
     prazo contando de agora, quando é do dono); quem libera é a prova de
     morte, no tomar() da busca seguinte, ou o prazo. */
  if (l && !l.ilegivel && (l.pid === process.pid || meuPorAnotacao)) {
    var pendentes = sobrasPara(l, process.pid);
    if (pendentes === null || pendentes.length) {
      soltei = true;                       /* não volta a assumir nem a tomar */
      if (l.pid === process.pid) renovar(REPETE_BATIMENTO);
      registrarBatidaPerdida("SOLTAR_COM_SOBRA", 0, { sobras: pendentes });
      recusaDoSoltar = "sobra";
      return false;
    }
  }
  /* lock de outro, vencido pelo prazo com alguém ainda respondendo: sai, mas fica escrito */
  if (l && l.pid !== process.pid && !meuPorAnotacao) registrarPrazo("soltar", l, quemAindaResponde(l));
  soltei = true;
  /* só diz que soltou se o lock saiu mesmo: "não existe" conta, erro do
     sistema (arquivo preso, sem permissão) não */
  if (!apagarLock()) return false;
  apagarReserva();
  return true;
}
/* Apaga o arquivo do lock. true = não existe mais; false = o sistema não
   deixou apagar (a trava continua lá). */
function apagarLock() {
  try { fs.unlinkSync(ARQ); return true; }
  catch (e) { return e.code === "ENOENT" || e.code === "ENOTDIR"; }
}

/* A CONFERÊNCIA QUE NINGUÉM PASSOU — medido em 02/10/2026 (T28)

   A conferência de identidade (conferir-ficha.js, e o refinar-visao.js antigo)
   nasce de dois jeitos:
     · disparada pela coleta, no meio de uma busca: a trava é da esteira, e
       ela PASSA a posse no fim (passarPara). A coleta avisa o filho de quem é
       a trava que ele vai herdar, em JOOM_TRAVA_DA_ESTEIRA (o pid do dono);
     · sozinha, sobre uma busca já coletada: o botão "Conferir as fotos" do
       painel, ou alguém rodando o script no terminal. Aqui ninguém passa nada.

   O segundo caminho rodava SEM trava: o script só batia (manterViva) quando já
   era dono, e nunca era. Na rodada de 25 min da T28, `ocupada()` deu null em
   222 de 222 amostras com a conferência viva — uma busca pelo terminal entraria
   em paralelo, e as duas escreveriam dados/fila/, dados/resultados/ e o
   data.js. E a tela, que deduz pela trava se a conferência trabalha, disse
   "interrompida — o processo dela não está mais rodando" a rodada inteira.

   Agora quem não herda TOMA, com batimento enquanto vive (o soltar() do fim
   do script já existia); e se há busca rodando, recusa com a mesma frase que a
   esteira usa. O dono leva "visão" no nome porque é por ele que o server.js
   distingue a conferência trabalhando da esteira trabalhando. */
var DONO_CONFERENCIA = "conferência de identidade (refino de visão)";
/* Este processo é uma conferência que herdou (ou vai herdar) a trava de uma
   esteira (e de qual), e se já soltou: é o que o batimento consulta antes de
   assumir um lock que ficou sem dono (ver manterViva). */
var herdeira = false;
var herdadaDe = "";
var soltei = false;

/* A conferência encerra os filhos e sai (ela dispara a ficha e a leitura das
   fotos em processos próprios). A raiz da prova é ESTE processo, de
   identidade certa: quem a tabela mostra como filho dele, vivo e conferido,
   recebe o pedido, e só depois ela sai. Sem a tabela ninguém é encerrado. O
   que não ficou provado morto (ou a falta da tabela) vai anotado ao lado do
   lock de quem é a trava agora: essa busca, ao sair, encontra a anotação e
   não solta por cima de um processo que pode estar escrevendo. */
var TETO_SAIR_MS = 10000;
function encerrarEsteProcesso() {
  try {
    var L = leitor(), memoria = {}, eu = { pid: process.pid, criadoEm: null, exe: null };
    var desde = L.relogio(), sobrou = [];
    var anotarSobras = function () {
      var l = ler();
      if (!l || l.ilegivel) return false;
      var r = reservaDe(l);
      if (r && r.ilegivel) return false;
      var meus = Prova.guardar(memoria).filter(function (g) { return g.morto !== true; })
        .map(function (g) { return g.papel === "principal" ? Object.assign({}, g, { papel: "filho" }) : g; });
      /* já há anotação da conferência dessa busca: soma, sem tirar a dela */
      if (r) return gravarReserva(r, l.pid, processosDaReserva(r).concat(meus), r.fim ? { fim: r.fim } : null);
      return gravarReserva(eu, l.pid, meus);
    };
    for (;;) {
      var prova = Prova.provarQueMorreu(eu, { arvore: true, memoria: memoria, leitor: L, registrar: registrarDaProva });
      sobrou = prova.processos.filter(function (p) {
        return p.papel !== "alheio" && p.estado !== "morto" && (p.papel !== "principal" || !prova.leitura.veio);
      });
      if (!sobrou.length || L.relogio() - desde >= TETO_SAIR_MS) break;
      var vivos = sobrou.filter(function (p) { return p.estado === "vivo" && p.papel !== "principal"; });
      vivos.forEach(function (p) { Prova.pedirEncerramento(p, { leitor: L, memoria: memoria }); });
      dormir(prova.leitura.veio ? 50 : 1000);
    }
    if (sobrou.length) anotarSobras(sobrou);
  } catch (e) { /* sai pelo exit abaixo */ }
  process.exit(1);
}

function tomarParaConferir(dono) {
  var l = ler();
  var herdar = process.env.JOOM_TRAVA_DA_ESTEIRA;
  /* A coleta anota o pid desta conferência na trava logo depois de dispará-la
     (uma troca de arquivo). Uma leitura que esbarre nessa troca volta
     "ilegível", e sem saber de quem é a trava a conferência cairia no tomar()
     e seria recusada pela busca da qual ela faz parte. Quem foi avisado de
     que vai herdar insiste por ~1 s antes de concluir (LUC-458). */
  for (var i = 0; herdar && l && l.ilegivel && i < REPETE_PASSAGEM; i++) {
    esperarMs(5);
    l = lerUmaVez();
  }
  /* já é dono (a esteira passou antes da primeira olhada), ou a trava é da
     esteira que a coleta disse que vai passar: herda, e bate desde já */
  if ((l && l.pid === process.pid) ||
      (herdar && l && String(l.pid) === String(herdar) && ativo(l, relogio()))) {
    herdeira = true;
    herdadaDe = String(herdar || "");
    manterViva();
    return { ok: true, herdada: true };
  }
  if (!tomar(dono || DONO_CONFERENCIA)) return { ok: false, mensagem: mensagem() };
  manterViva();
  return { ok: true, herdada: false };
}

/* A SAÍDA DE QUEM ESBARROU NUMA TRAVA PRESA (LUC-511)
   Até 25/11/2026 a frase era "se você tem certeza de que ela morreu: apague
   dados/.esteira.lock". Apagar o arquivo libera sem conferir nada: se um
   processo da conferência ainda grava em dados/, a busca seguinte entra por
   cima. A frase saiu. No lugar, a mensagem diz em quanto tempo a vez é
   liberada sozinha, quando dá para ler. O comando que confere e libera (e o
   botão na tela) ficam para PR próprio: aqui nada manda rodar comando. */

/* Quando esta trava vence sozinha (ms), pela mesma conta do ativo(); null
   quando não dá para saber (não deu para ler nem a idade dela). O prazo do
   batimento só vale com o dono vivo: com ele morto, a trava vale pela
   conferência anotada, até o prazo do lock. */
function venceEm(l) {
  if (!l) return null;
  if (!l.ilegivel && typeof l.batimento === "number" && !donoMorto(l.pid)) return l.batimento + SEM_BATIMENTO_MS;
  var base = l.em;
  if (!Number.isFinite(base)) return null;
  return base + TTL_MIN * 60000;
}
/* prazo que não se sabe ler não é prometido */
function linhaDoPrazo(l) {
  var vence = venceEm(l);
  if (vence === null) return "  Não consegui ler os dados dela, então não sei dizer em quanto tempo a vez é liberada.";
  var resta = Math.max(1, Math.ceil((vence - relogio()) / 60000));
  return (
    "  Se ela travou, a vez é liberada sozinha em até " + resta + " min."
  );
}

/* Mensagem para quem esbarrou na trava. Diz quem segura e há quanto tempo —
   "aguarde" sem número é o mesmo que não dizer nada. */
/* `opc.tela`: o texto que vai para o PAINEL (o vigia grava as linhas dele na
   tarefa recusada, e a tela as mostra). Na tela, tarefa é botão: nada de
   comando de terminal nem caminho de arquivo. Enquanto o botão de liberar
   não existe (PR B da LUC-458), a tela diz isso e em quanto tempo a trava
   vence sozinha. O comando fica só no terminal. */
function paraATela(l) {
  return "  Espere ela terminar: só uma busca roda por vez.\n" +
    linhaDoPrazo(l) + " Ainda não há botão para liberar antes disso.";
}
function mensagem(opc) {
  var tela = !!(opc && opc.tela);
  var l = ler();
  /* Recusa por não conseguir gravar, sem busca nenhuma no caminho: dizer
     "já existe uma busca" mandaria a pessoa esperar por algo que não existe. */
  if (!l && ultimaRecusa && ultimaRecusa.tipo === "sem-gravar") {
    return "Não deu para gravar na pasta do IAnalytic (disco cheio ou sem permissão). " +
      "A busca não começa assim: libere espaço ou reinstale numa pasta sua e tente de novo.";
  }
  if (!l) return "Já existe uma busca em andamento.";
  if (l.ilegivel) {
    /* Sem ler o dono não há nome nem "há quanto tempo". Diz o que se sabe:
       está ocupada, e por quanto tempo no máximo essa leitura segura. */
    var resta = Number.isFinite(l.em)
      ? Math.ceil((l.em + TTL_MIN * 60000 - relogio()) / 60000) : null;
    return "Já existe uma busca em andamento (não deu para ler de quem é a trava" +
      (resta > 0 ? "; ela vale por até " + resta + " min" : "") + ").\n" +
      (tela ? paraATela(l)
        : "  Uma por vez: dados/fila/ e o data.js são estado único da máquina.\n" +
          linhaDoPrazo(l));
  }
  var min = Math.round((relogio() - (l.em || 0)) / 60000);
  return "Já existe uma busca em andamento (" + l.dono + ", há " + min +
    " min).\n" +
    (tela ? paraATela(l)
      : "  Uma por vez: dados/fila/ e o data.js são estado único da máquina.\n" +
        linhaDoPrazo(l));
}

/* Quem só quer SABER se há busca em andamento, sem tomar nada. É o que o vigia
   pergunta antes de iniciar uma tarefa que roda a esteira — tomar a trava aqui
   seria pior que não perguntar, porque quem toma é a esteira que ele está
   prestes a iniciar, e ela esbarraria na trava do próprio vigia. */
function ocupada() {
  var l = ler();
  return ativo(l, relogio()) ? l : null;
}

/* QUEM TRABALHA POR TRÁS DESTE LOCK É A CONFERÊNCIA? (LUC-511)
   O rótulo do lock diz quem o tomou, não quem está trabalhando. Quando a
   esteira sai sem conseguir passar a posse, o lock continua com o nome e o
   pid dela (morta) e só vale pela conferência anotada, até ela assumir na
   batida seguinte. Quem decide pela etiqueta (a tela) diria que a parte
   síncrona ainda roda. Aqui a resposta vem de quem está anotado COM
   IDENTIDADE CONFERIDA (no lock, ou vivo na reserva) e ainda responde. Quem
   está anotado como duvidoso não vira "conferência rodando": ali ninguém
   sabe se alguém trabalha.
   Não lê a tabela (a tela pergunta a cada consulta). Limite declarado: se o
   número da conferência foi reaproveitado por outro programa, a tela diz
   "rodando" até alguém pedir uma busca; o pedido confere e libera. */
function soAConferenciaTrabalha(lock) {
  if (!lock || lock.ilegivel || !donoMorto(lock.pid)) return false;
  var conferidos = [];
  var doLock = pidValido(lock.pidVisao) ? identidadeVisaoDe(lock) : null;
  if (doLock && Prova.identidadeCompleta(doLock, leitor()) && !atestada(lock, doLock)) conferidos.push(doLock.pid);
  var r = reservaDe(lock);
  if (r && !r.ilegivel && r.fim !== "limpo") {
    var ps = processosDaReserva(r);
    /* a anotação simples ao lado do lock (sem a lista da prova) é a própria conferência */
    if (!ps.length && Prova.identidadeCompleta(r, leitor())) conferidos.push(r.pid);
    ps.forEach(function (p) { if (p.estado === "vivo" && Prova.identidadeCompleta(p, leitor()) && p.morto !== true) conferidos.push(p.pid); });
  }
  return conferidos.some(function (p) { return p !== lock.pid && !donoMorto(p); });
}

/* A TRAVA ESTÁ PRESA SÓ PELA DÚVIDA? (LUC-511, revisão de 10/12/2026)
   O dono (a esteira) saiu, ninguém anotado nela está vivo e conferido, e
   ela ainda vale: é a anotação que não deu para confirmar (processo
   duvidoso, reserva ilegível) segurando a vez. A tela dizia "a parte
   síncrona ainda roda", e nada roda. Como o soAConferenciaTrabalha, não lê
   a tabela; quem confere é o pedido de busca. */
function presaPelaDuvida(lock) {
  if (!lock || lock.ilegivel || !donoMorto(lock.pid)) return false;
  return !soAConferenciaTrabalha(lock) && ativo(lock, relogio());
}

/* A PERGUNTA DE QUEM VAI DISPARAR UMA BUSCA (a rota do clique e o vigia)
   Como o ocupada(), mas, quando a trava só vale por uma conferência anotada
   num lock de dono morto, confere a identidade dela antes de recusar; provada
   morta, limpa o lock e responde "livre". O veredito "ainda não" fica
   guardado por 30 s, para cliques seguidos não custarem uma leitura cada.
   A CONFERÊNCIA RODA DENTRO DA ROTA DO CLIQUE, e é síncrona: com o sistema
   lento para listar os processos (o teto da leitura é 20 s), o painel
   inteiro esperava isso a cada clique fora dos 30 s. Quando a conferência
   demorou (5 s ou mais), o "ainda não" fica guardado por 5 min: a demora
   volta no máximo uma vez nesse intervalo, e a trava segue valendo pelo
   prazo de sempre enquanto isso. */
var CONFERIDA_MS = 30000;
var CONFERIDA_LENTA_MS = 5 * 60000;
var CONFERENCIA_LENTA_MS = 5000;
var conferida = null;
function ocupadaConferida() {
  var l = ocupada();
  if (!l || l.ilegivel || !donoMorto(l.pid)) return l;
  var chave = JSON.stringify([l.pid, l.em || null, l.pidVisao || null]);
  if (conferida && conferida.chave === chave && relogio() - conferida.em < conferida.valeMs) return l;
  var comecou = relogio();
  if (provadaMorta(l)) {
    conferida = null;
    liberar(l);
    return ocupada();
  }
  var agora = relogio();
  conferida = { chave: chave, em: agora, valeMs: agora - comecou >= CONFERENCIA_LENTA_MS ? CONFERIDA_LENTA_MS : CONFERIDA_MS };
  return l;
}
/* Apaga o lock lido se ele ainda é o mesmo (pid e em). Devolve false quando
   outro já o trocou; o que já saiu (ou saiu agora) conta como apagado. */
function apagarSeAindaFor(lido) {
  var agora = ler();
  if (!agora) return true;
  if (lido.ilegivel) {
    /* o ilegível vencido só sai se continua ilegível */
    if (!agora.ilegivel) return false;
  } else if (agora.ilegivel || agora.pid !== lido.pid || (agora.em || null) !== (lido.em || null)) return false;
  try { fs.unlinkSync(ARQ); } catch (e) { /* outro já limpou */ }
  return true;
}
/* Apaga o lock que foi LIDO e julgado, e só ele: se outro processo já o
   trocou, não mexe. */
function liberar(lido) {
  var agora = ler();
  if (!agora || agora.ilegivel || agora.pid !== lido.pid || (agora.em || null) !== (lido.em || null)) return false;
  if (!apagarLock()) return false;
  apagarReserva();
  return true;
}
/* O motivo da prova, em palavras de quem usa. */
function motivoEmPalavras(motivo) {
  if (motivo === "sem-tabela" || motivo === "tabela-incompleta") return "o sistema não devolveu a lista de processos";
  if (motivo === "teto") return "ela não terminou dentro do tempo de espera";
  if (motivo === "identidade-incompleta") return "a busca não registrou os dados dela ao começar";
  if (motivo === "encerramento-pedido") return "pedi o encerramento e ainda não veio a confirmação";
  return "sobrou um programa que pode ser dela";
}

module.exports = {
  tomar: tomar,
  ocupadaConferida: ocupadaConferida,
  soAConferenciaTrabalha: soAConferenciaTrabalha,
  presaPelaDuvida: presaPelaDuvida,
  venceEm: venceEm,
  _internos: { gravarReserva: gravarReserva },
  ocupada: ocupada,
  soltar: soltar,
  passarPara: passarPara,
  anotarVisao: anotarVisao,
  anotarVisaoOuEncerrar: anotarVisaoOuEncerrar,
  lerPidVisao: lerPidVisao,
  passarParaVisao: passarParaVisao,
  encerrarDono: encerrarDono,
  pidDoDono: pidDoDono,
  tomarParaConferir: tomarParaConferir,
  DONO_CONFERENCIA: DONO_CONFERENCIA,
  manterViva: manterViva,
  processoVivo: processoVivo,
  mensagem: mensagem,
  motivoDaRecusa: motivoDaRecusa,
  /* só para o teste: troca o leitor de processos (e, com ele, o relógio) */
  usarLeitor: function (l) { leitorInjetado = l || null; ultimoRegistro = {}; conferida = null; soltei = false; herdeira = false; herdadaDe = ""; },
  ARQ: ARQ,
  LOG_BATIDAS: LOG_BATIDAS,
  registrosNaoGravados: function () { return registrosPerdidos; },
  RESERVA: RESERVA
};
