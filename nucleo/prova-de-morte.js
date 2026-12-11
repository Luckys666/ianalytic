/* nucleo/prova-de-morte.js — o único lugar que conclui "morreu" (LUC-511)
 *
 * POR QUE EXISTE
 * Em 12 rodadas de revisão da trava (7 do PR A, 5 da LUC-511) quase todo
 * achado foi o mesmo erro em outro lugar: um trecho concluía "morto", "acabou"
 * ou "livre" a partir de algo que não prova morte (número que não responde, o
 * `taskkill` que respondeu ok, a tabela de processos que não veio, hora de
 * criação ausente, prazo vencido), ou encerrava alguém pelo número. A régua
 * estava espalhada em ~30 pontos de dois arquivos. Aqui ela fica num lugar
 * só; fora daqui ninguém conclui e ninguém encerra.
 *
 * TRÊS FUNÇÕES, E SÓ UMA DECIDE
 *   provarQueMorreu(alvo, opc)   decide. Devolve "morto", "vivo" ou
 *                                "duvidoso"; não existe resposta booleana,
 *                                para ninguém ler "não sei" como "acabou";
 *   identidadeDe(pid, pai, desde) só lê a identidade de quem acabou de nascer;
 *   pedirEncerramento(processo)   só pede. Nunca devolve "morreu".
 *
 * AS REGRAS
 *   1. Identidade = número + hora de criação + caminho do executável. Só o
 *      número é identidade INCOMPLETA: nunca é encerrada.
 *   2. O pedido de encerramento aceito não prova morte (nem o código 128, nem
 *      o SIGKILL aceito). O processo segue na conta até uma leitura posterior
 *      trazer prova.
 *   3. Número reaproveitado nunca é encerrado: o pedido só age sobre quem uma
 *      leitura feita logo antes mostrou com os três campos iguais aos
 *      guardados. Uma leitura por pedido, um processo por vez, sem árvore.
 *   4. Sem prova positiva, é duvidoso.
 *   5. Dúvida é pegajosa e tem árvore. Quem aparece ligado a um número nosso
 *      (hora de criação `c`):
 *        · c antes de o nosso nascer: nunca foi filho dele, fica fora;
 *        · o nosso está vivo e conferido nesta mesma leitura: é filho dele;
 *        · c até `ate` (a última vez que o número era comprovadamente nosso):
 *          é nosso;
 *        · c depois de `mortoAte` (o mais tarde que o nosso pode ter
 *          morrido): nasceu de quem herdou o número, fica fora;
 *        · o resto: "nascido na janela" — pode ser nosso, pode ser de um
 *          programa que pegou o número e saiu. Não é encerrado e segura o
 *          veredito. Quem nasce de um duvidoso é duvidoso.
 *   6. Numa árvore, a morte de qualquer um só vale vista numa leitura (é onde
 *      se procuram os filhos que ele deixou). E, se algum encerramento foi
 *      pedido depois do começo da leitura, "morto" espera a seguinte.
 *   7. Prazo não prova nada: teto estourado é "duvidoso/teto".
 *
 * O QUE É PROVA DE QUE UM PROCESSO MORREU
 *   · numa leitura inteira, o número não aparece E o sinal 0, feito depois
 *     dela, responde "não existe" (ESRCH);
 *   · o número aparece com hora de criação diferente da guardada (as duas
 *     válidas): é outro programa, o nosso morreu;
 *   · POSIX: o estado lido é zumbi (morto esperando o pai recolher; zumbi não
 *     escreve). Vale antes de olhar o programa: zumbi não tem programa, e
 *     ler isso como "outro programa" era um dos erros.
 *   Um processo só (`arvore: false`, o dono do lock, que só tem número):
 *   basta o sinal 0 responder "não existe". Não diz nada dos filhos, e por
 *   isso nunca solta a trava de uma conferência.
 *
 * LEITURA "INTEIRA": veio pelo menos uma linha e traz este próprio processo
 * com a hora de criação. Sem isso é descartada, igual a não ter vindo.
 *
 * O LEITOR É INJETADO. Em produção é o sistema (abaixo); nos testes é uma
 * tabela em memória (scripts/testar-prova-de-morte.js), e a suíte roda em
 * segundos, em qualquer sistema, sem processo de verdade.
 *
 * IDENTIDADE POR PLATAFORMA (a regra única, depois da rodada 1 do PR #177)
 * A hora de criação vem de fonte MONOTÔNICA OU IMUNE A AJUSTE DE RELÓGIO: o
 * valor que o sistema gravou no processo ao nascer, nunca uma conta com a
 * hora de agora. As unidades são normalizadas num ponto só (o leitor, ao
 * montar a linha), sempre para microssegundos, e a identidade carrega a BASE
 * em que foi lida (`leitor.base`). Identidade de outra base, ou sem base, é
 * INCOMPLETA: duvidoso, nunca "morto", e nunca encerrada.
 *   Windows  CreationDate do processo (gravada ao criar; não muda com o
 *            relógio). FILETIME → µs desde 1970. Base "windows".
 *   Linux    campo 22 do /proc/<pid>/stat: tiques desde o boot (relógio de
 *            boot, monotônico). Tiques → µs desde o boot. Base
 *            "linux:<boot_id>": em outro boot os tiques recomeçam, e número
 *            e tiques se repetem. NÃO se soma o `btime`: ele é "agora menos
 *            o tempo ligado" e muda quando o relógio é acertado (NTP,
 *            suspensão, WSL); somado, o mesmo processo vivo aparecia com
 *            outra hora e virava "número reaproveitado".
 *   macOS    lstart do `ps` (gravado ao criar), em segundos → µs. Base "ps".
 * O "agora" do leitor (`leitor.agora()`), usado em `desde`, `ate` e
 * `mortoAte`, é do mesmo relógio e da mesma resolução da fonte: tempo ligado
 * no Linux; relógio de parede no Windows; relógio de parede truncado ao
 * segundo no macOS (`leitor.resolucao`). Onde ele é o relógio de parede, um
 * acerto para trás visto entre duas leituras desliga a janela da regra 5
 * naquela memória: quem aparecer ligado a um número nosso sem o nosso estar
 * vivo na mesma leitura passa a ser duvidoso. Empate dentro da resolução é
 * dúvida.
 * A MARCA DE RELÓGIO AJUSTADO ACOMPANHA A MEMÓRIA EM TODO GUARDAR/RETOMAR
 * (`guardar` e `memoriaDe`): a memória vai para a reserva ao lado do lock, e
 * quem continua dela (a busca seguinte, o clique, o destravar) começa com a
 * janela desligada se a marca veio, ou se o "agora" dele for menor que a
 * última leitura guardada.
 * O teto usa outro relógio, o de parede em ms (`leitor.relogio()`), que não é
 * comparado com hora de criação.
 */
"use strict";

var cp = require("child_process");
var fs = require("fs");
var path = require("path");

var PID_MAXIMO = 0x7fffffff;
function pidValido(p) { return Number.isSafeInteger(p) && p > 0 && p <= PID_MAXIMO; }
function horaValida(c) { return Number.isFinite(c) && c > 0; }
function texto(s) { return typeof s === "string" && s.length > 0; }

function mesmoExe(a, b, plataforma) {
  if (!texto(a) || !texto(b)) return false;
  if (plataforma === "win32") return path.win32.normalize(a).toLowerCase() === path.win32.normalize(b).toLowerCase();
  return a === b;
}
/* A identidade foi lida na base deste leitor? Leitor sem base declarada (não
   há hoje) aceita qualquer uma. */
function mesmaBase(x, L) {
  return !L || L.base === undefined || (!!x && x.base === L.base);
}
/* a hora de criação de uma identidade guardada, ou null se não serve aqui */
function horaDe(x, L) { return (x && mesmaBase(x, L) && horaValida(x.criadoEm)) ? x.criadoEm : null; }
function identidadeCompleta(i, L) { return !!i && pidValido(i.pid) && horaValida(i.criadoEm) && texto(i.exe) && mesmaBase(i, L); }
function zumbi(linha) { return !!linha && typeof linha.estado === "string" && linha.estado.charAt(0) === "Z"; }

/* ───────────────────────── o leitor do sistema ───────────────────────── */

var espera = new Int32Array(new SharedArrayBuffer(4));
var TETO_LEITURA_MS = 20000;

/* Windows: a hora de criação vem como FILETIME (centenas de nanossegundos
   desde 1601), que não cabe num número exato do JavaScript. Vira
   microssegundos desde 1970, que cabe. */
function microDoFiletime(s) {
  try {
    var n = (BigInt(s) - 116444736000000000n) / 10n;
    return n > 0n ? Number(n) : 0;
  } catch (e) { return 0; }
}
var PS_LINHA = "ForEach-Object { $c = 0; if ($_.CreationDate) { $c = $_.CreationDate.ToFileTimeUtc() }; " +
  "\"$($_.ProcessId) $($_.ParentProcessId) $c $($_.ExecutablePath)\" }";
function powershell(comando) {
  /* a saída em UTF-8: o caminho do programa pode ter acento (a pasta do usuário) */
  return cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; " + comando + "; 'FIM'"],
    { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"], timeout: TETO_LEITURA_MS });
}
/* As linhas "pid pai criado programa" e a marca do fim. Sem a marca, a saída
   foi cortada: não é leitura. */
function linhasDoWindows(saida) {
  var linhas = [], fim = false;
  String(saida).split(/\r?\n/).forEach(function (l) {
    if (l.trim() === "FIM") { fim = true; return; }
    var m = /^(\d+) (\d+) (\d+) ?(.*)$/.exec(l.trim());
    if (!m) return;
    linhas.push({ pid: Number(m[1]), pai: Number(m[2]), criadoEm: microDoFiletime(m[3]), exe: m[4] ? m[4].trim() : null });
  });
  return fim ? linhas : null;
}

/* Linux: /proc/<pid>/stat. Depois do ")" vêm estado, pai, grupo…; a hora de
   início é o 22º campo, em tiques (centésimos de segundo) desde o boot. É
   ela, crua, que entra na identidade (em µs desde o boot). */
function statDoLinux(pid, F) {
  var s = F.readFileSync("/proc/" + pid + "/stat", "utf8");
  var campos = s.slice(s.lastIndexOf(")") + 2).split(" ");
  var tiques = Number(campos[19]);
  var exe = null;
  try { exe = F.readlinkSync("/proc/" + pid + "/exe"); } catch (e) { exe = null; /* zumbi, ou de outro usuário */ }
  return { pid: pid, pai: Number(campos[1]), grupo: Number(campos[2]), estado: campos[0],
    criadoEm: Number.isFinite(tiques) && tiques > 0 ? tiques * 10000 : 0, exe: exe };
}
/* O boot desta máquina: é a base das horas do Linux. Sem conseguir ler,
   não há base (toda identidade fica incompleta: na dúvida, ninguém morre). */
function bootDoLinux(F) {
  try { return String(F.readFileSync("/proc/sys/kernel/random/boot_id", "utf8")).trim() || null; }
  catch (e) { return null; }
}

/* macOS (e outros POSIX sem /proc): o `ps`. lstart tem 24 caracteres fixos. */
var PS_COLUNAS = "pid=,ppid=,pgid=,stat=,lstart=,comm=";
function linhaDoPs(l) {
  var m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s*(.*)$/.exec(l);
  if (!m) return null;
  var quando = Date.parse(m[5]);
  return { pid: Number(m[1]), pai: Number(m[2]), grupo: Number(m[3]), estado: m[4],
    criadoEm: Number.isFinite(quando) && quando > 0 ? quando * 1000 : 0, exe: m[6] ? m[6].trim() : null };
}

/* `plataforma`, `F` (as funções de arquivo) e `extras` (o `ps` e o relógio do
   macOS) só mudam no teste, que monta um /proc ou um `ps` de mentira. */
var doSistema = null;
function leitorDoSistema() {
  if (!doSistema) doSistema = criarLeitor(process.platform, fs);
  return doSistema;
}
function criarLeitor(plataforma, F, extras) {
  extras = extras || {};
  var L = { plataforma: plataforma, eu: process.pid, execPath: process.execPath };
  L.relogio = function () { return Date.now(); };
  L.esperar = function (ms) { Atomics.wait(espera, 0, 0, ms); };
  /* sinal 0 não mata: só pergunta se o processo existe */
  L.sinal0 = function (pid) {
    try { process.kill(pid, 0); return "ok"; }
    catch (e) { return (e && e.code) || "ERRO"; }
  };

  if (plataforma === "win32") {
    L.base = "windows";
    L.resolucao = 0;
    L.agora = function () { return Date.now() * 1000; };
    /* a tabela inteira; null quando não veio */
    L.tabela = function () {
      try { return linhasDoWindows(powershell("Get-CimInstance Win32_Process | " + PS_LINHA)); }
      catch (e) { return null; }
    };
    /* um processo: a linha dele, null se não existe, undefined se não deu para ler */
    L.processo = function (pid) {
      try {
        var linhas = linhasDoWindows(powershell("Get-CimInstance Win32_Process -Filter \"ProcessId=" + Number(pid) + "\" | " + PS_LINHA));
        if (!linhas) return undefined;
        for (var i = 0; i < linhas.length; i++) if (linhas[i].pid === pid) return linhas[i];
        return null;
      } catch (e) { return undefined; }
    };
    /* SEM /T: um processo por vez, e só quem acabou de ser conferido */
    L.encerrar = function (pid) {
      cp.execFileSync("taskkill.exe", ["/PID", String(pid), "/F"], { stdio: "ignore", windowsHide: true });
    };
    return L;
  }

  L.sinalGrupo = function (pid) {
    try { process.kill(-pid, 0); return "ok"; }
    catch (e) { return (e && e.code) || "ERRO"; }
  };
  L.encerrar = function (pid) { process.kill(pid, "SIGKILL"); };

  if (plataforma === "linux") {
    try { L.execPath = F.realpathSync(process.execPath); } catch (e) { /* fica o que o Node disse */ }
    var boot = bootDoLinux(F);
    /* sem o boot não há base: nenhuma identidade guardada serve */
    L.base = boot ? "linux:" + boot : "linux:sem-boot:" + process.pid + ":" + Date.now();
    L.resolucao = 10000;       /* um tique */
    L.agora = function () {
      /* o mesmo relógio da hora de início dos processos: o tempo ligado.
         Sem conseguir ler, 0: nenhuma janela se abre com hora inventada. */
      try { return Math.floor(Number(F.readFileSync("/proc/uptime", "utf8").split(" ")[0]) * 1000000); }
      catch (e) { return 0; }
    };
    L.tabela = function () {
      try {
        var linhas = [];
        var nomes = F.readdirSync("/proc").filter(function (n) { return /^\d+$/.test(n); });
        for (var i = 0; i < nomes.length; i++) {
          try { linhas.push(statDoLinux(Number(nomes[i]), F)); }
          catch (e) {
            /* saiu no meio da leitura: não existe mais. Qualquer outro erro
               é um processo que existe e não deu para ler: a tabela não vale. */
            if (e.code !== "ENOENT" && e.code !== "ESRCH") return null;
          }
        }
        return linhas;
      } catch (e) { return null; }
    };
    L.processo = function (pid) {
      try { return statDoLinux(pid, F); }
      catch (e) { return (e.code === "ENOENT" || e.code === "ESRCH") ? null : undefined; }
    };
    return L;
  }

  L.base = "ps";
  L.resolucao = 1000000;       /* o lstart do ps vem em segundos */
  /* o "agora" na mesma resolução da fonte: comparar segundos com
     milissegundos fazia o filho nascido no mesmo segundo parecer mais velho
     que o disparo, e a identidade saía incompleta em quase toda busca */
  var agoraMs = extras.agoraMs || function () { return Date.now(); };
  L.agora = function () { return Math.floor(agoraMs() / 1000) * 1000000; };
  function ps(args) {
    if (extras.ps) return extras.ps(args);
    return cp.execFileSync("ps", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: TETO_LEITURA_MS,
      env: Object.assign({}, process.env, { LC_ALL: "C", LANG: "C" }) });
  }
  L.tabela = function () {
    try {
      var linhas = [];
      ps(["-axo", PS_COLUNAS]).split("\n").forEach(function (l) { var x = linhaDoPs(l); if (x) linhas.push(x); });
      return linhas;
    } catch (e) { return null; }
  };
  L.processo = function (pid) {
    try { return linhaDoPs(ps(["-o", PS_COLUNAS, "-p", String(pid)]).split("\n")[0] || "") || null; }
    catch (e) { return e.status === 1 ? null : undefined; /* 1 = o ps não achou o processo */ }
  };
  return L;
}

/* ───────────────────────── a memória de quem chama ───────────────────────── */

/* Um registro por processo que entrou na conta. Só esta função tira alguém
   dela, e só com prova (`morto`). */
function novoRegistro(pid, criadoEm, exe, papel) {
  return {
    pid: pid,
    criadoEm: horaValida(criadoEm) ? criadoEm : null,
    exe: texto(exe) ? exe : null,
    papel: papel,
    /* começo da última leitura que o confirmou vivo; ao nascer, a própria
       hora de criação (naquele instante o número era dele) */
    ate: horaValida(criadoEm) ? criadoEm : null,
    /* o mais tarde que ele pode ter morrido; só existe com prova */
    mortoAte: null,
    morto: false,
    pedidoEm: null,
    /* dúvida de pertencer à árvore: pegajosa (o motivo), ou null */
    incerto: null,
    estado: "duvidoso",
    motivo: null
  };
}
function prepararMemoria(mem, alvo, L) {
  /* identidade de outra base (ou sem base) não tem hora que sirva aqui */
  var hora = horaDe(alvo, L);
  var mesma = mem.raiz && mem.raiz.pid === alvo.pid && (mem.raiz.criadoEm || null) === hora;
  if (!mesma) {
    mem.raiz = novoRegistro(alvo.pid, hora, hora === null ? null : alvo.exe, "principal");
    mem.ultimoInicio = null;
    mem.semJanela = false;
    mem.outros = [];
    mem.ultimoPedidoEm = null;
    mem.avisos = {};
  }
  mem.base = L ? L.base : undefined;
  if (!Array.isArray(mem.outros)) mem.outros = [];
  if (!mem.avisos) mem.avisos = {};
  return mem;
}
function registros(mem) { return [mem.raiz].concat(mem.outros); }

/* No máximo uma linha por código a cada 30 s: quem espera chama a cada volta. */
var AVISO_MS = 30000;
function registrarComLimite(mem, L, registrar, codigo, detalhe) {
  if (typeof registrar !== "function") return;
  var agora = L.relogio();
  if (mem.avisos[codigo] !== undefined && agora - mem.avisos[codigo] < AVISO_MS) return;
  mem.avisos[codigo] = agora;
  try { registrar(codigo, detalhe); } catch (e) { /* registrar nunca derruba quem decide */ }
}

function descrever(r, L) {
  var d = { pid: r.pid, criadoEm: r.criadoEm, exe: r.exe, papel: r.papel, estado: r.estado, motivo: r.motivo };
  if (L && L.base !== undefined) d.base = L.base;
  return d;
}
function resposta(veredito, motivo, processos, leitura) {
  return { veredito: veredito, motivo: motivo || null, processos: processos, leitura: leitura };
}

/* ───────────────────────── um processo só (o dono do lock) ───────────────────────── */

function provarUm(alvo, L) {
  var r = novoRegistro(alvo.pid, horaDe(alvo, L), alvo.exe, "principal");
  function fim(estado, motivo, extra) {
    r.estado = estado; r.motivo = motivo;
    return resposta(estado, motivo, [descrever(r, L)].concat(extra || []), { veio: false, em: null });
  }
  var s = L.sinal0(alvo.pid);
  if (s === "ESRCH") return fim("morto", "nao-existe");
  if (s !== "ok") return fim("duvidoso", "sinal-" + s);
  if (!identidadeCompleta(alvo, L)) return fim("duvidoso", "identidade-incompleta");
  var linha = L.processo(alvo.pid);
  if (linha === undefined) return fim("duvidoso", "sem-leitura");
  if (linha === null) return fim("duvidoso", "fora-da-tabela-respondendo");
  if (zumbi(linha)) return fim("morto", "zumbi");
  if (!horaValida(linha.criadoEm)) return fim("duvidoso", "sem-hora");
  if (linha.criadoEm !== alvo.criadoEm) {
    return fim("morto", "numero-reaproveitado",
      [{ pid: linha.pid, criadoEm: linha.criadoEm, exe: linha.exe || null, papel: "alheio", estado: "alheio", motivo: "numero-reaproveitado" }]);
  }
  if (!mesmoExe(linha.exe, alvo.exe, L.plataforma)) return fim("duvidoso", "programa-nao-confere");
  return fim("vivo", null);
}

/* ───────────────────────── a árvore ───────────────────────── */

function lerTabela(L) {
  var linhas;
  try { linhas = L.tabela(); } catch (e) { linhas = null; }
  if (!Array.isArray(linhas) || !linhas.length) return { falha: "sem-tabela" };
  var porPid = {}, euVi = false;
  for (var i = 0; i < linhas.length; i++) {
    var l = linhas[i];
    if (!l || !pidValido(l.pid)) continue;
    porPid[l.pid] = l;
    if (l.pid === L.eu && horaValida(l.criadoEm)) euVi = true;
  }
  if (!euVi) return { falha: "tabela-incompleta" };
  return { linhas: linhas, porPid: porPid };
}

function provarArvore(alvo, opc, L) {
  var mem = prepararMemoria(opc.memoria || {}, alvo, L);
  var registrar = opc.registrar;
  var alheios = [];
  /* O teto já tinha estourado: prazo não prova nada, e esta chamada não lê
     mais. Quem chamar de novo começa outro prazo, e aí sim há leitura. */
  if (Number.isFinite(opc.tetoMs) && opc.tetoMs > 0 && Number.isFinite(opc.desde) && L.relogio() - opc.desde >= opc.tetoMs) {
    registros(mem).forEach(function (r) { if (!r.morto && r.estado !== "duvidoso") { r.estado = "duvidoso"; r.motivo = "teto"; } });
    return resposta("duvidoso", "teto", registros(mem).map(function (r) { return descrever(r, L); }), { veio: false, em: null });
  }
  var inicio = L.agora();
  var t = lerTabela(L);
  var fimDaLeitura = L.agora();
  /* O RELÓGIO DO LEITOR VOLTOU (só onde ele é o de parede): as horas das
     leituras anteriores (`ate`, `mortoAte`) deixaram de ser comparáveis com a
     hora de criação de quem nascer daqui em diante. A janela da regra 5 não
     vale mais para esta memória. */
  if (Number.isFinite(mem.ultimoInicio) && inicio < mem.ultimoInicio) mem.semJanela = true;
  mem.ultimoInicio = Math.max(inicio, Number.isFinite(mem.ultimoInicio) ? mem.ultimoInicio : inicio);
  var res = (Number.isFinite(L.resolucao) && L.resolucao > 0) ? L.resolucao : 0;

  function teto(veredito, motivo) {
    if (veredito !== "morto" && Number.isFinite(opc.tetoMs) && opc.tetoMs > 0 && Number.isFinite(opc.desde) &&
        L.relogio() - opc.desde >= opc.tetoMs) return ["duvidoso", "teto"];
    return [veredito, motivo];
  }
  function fechar(veredito, motivo, veio) {
    var v = teto(veredito, motivo);
    return resposta(v[0], v[1], registros(mem).map(function (r) { return descrever(r, L); }).concat(alheios), { veio: veio, inicio: inicio, em: fimDaLeitura });
  }

  if (t.falha) {
    /* Ninguém é encerrado e nada é dado por terminado, nem com todos calados. */
    registros(mem).forEach(function (r) { if (!r.morto) { r.estado = "duvidoso"; r.motivo = t.falha; } });
    registrarComLimite(mem, L, registrar, "PROVA_SEM_TABELA", { motivo: t.falha, processos: registros(mem).map(function (r) { return descrever(r, L); }) });
    return fechar("duvidoso", t.falha, false);
  }

  function morreu(r, quando, motivo) {
    r.morto = true; r.estado = "morto"; r.motivo = motivo;
    /* a hora de quem herdou o número só limita os filhos se for coerente com
       o que já se sabia; senão vale o fim desta leitura */
    var limite = (horaValida(quando) && (!horaValida(r.ate) || quando >= r.ate)) ? quando : fimDaLeitura;
    r.mortoAte = horaValida(r.mortoAte) ? Math.min(r.mortoAte, limite) : limite;
    r.vistoAgora = false;
  }
  function duvida(r, motivo) { r.estado = "duvidoso"; r.motivo = motivo; }

  function avaliar(r) {
    r.vistoAgora = false;      /* identidade conferida, vivo, nesta leitura */
    r.presenteAgora = false;   /* aparece nesta leitura com a hora guardada */
    if (r.morto) return;
    var linha = t.porPid[r.pid];
    if (!linha) {
      var s = L.sinal0(r.pid);
      if (s === "ESRCH") return morreu(r, fimDaLeitura, "nao-existe");
      return duvida(r, r.pedidoEm !== null ? "encerramento-pedido" : (s === "ok" ? "fora-da-tabela-respondendo" : "sinal-" + s));
    }
    /* zumbi primeiro: morto, qualquer que seja o programa que o `ps` mostre */
    if (zumbi(linha)) return morreu(r, fimDaLeitura, "zumbi");
    if (!horaValida(linha.criadoEm)) return duvida(r, r.pedidoEm !== null ? "encerramento-pedido" : (r.incerto || "sem-hora"));
    /* este próprio processo é quem é: a identidade vem da linha */
    if (r === mem.raiz && r.pid === L.eu) {
      r.criadoEm = linha.criadoEm; r.exe = linha.exe || r.exe; r.ate = inicio;
      r.vistoAgora = r.presenteAgora = true; r.estado = "vivo"; r.motivo = null;
      return;
    }
    if (!horaValida(r.criadoEm)) return duvida(r, r.incerto || "identidade-incompleta");
    if (linha.criadoEm !== r.criadoEm) {
      alheios.push({ pid: linha.pid, criadoEm: linha.criadoEm, exe: linha.exe || null, papel: "alheio", estado: "alheio", motivo: "numero-reaproveitado" });
      registrarComLimite(mem, L, registrar, "PID_REAPROVEITADO", { pid: r.pid, era: r.criadoEm, agora: linha.criadoEm, exe: linha.exe || null });
      return morreu(r, linha.criadoEm, "numero-reaproveitado");
    }
    r.presenteAgora = true;
    if (r.incerto) { r.ate = inicio; return duvida(r, r.incerto); }
    if (!texto(r.exe)) return duvida(r, "identidade-incompleta");
    if (!mesmoExe(linha.exe, r.exe, L.plataforma)) return duvida(r, "programa-nao-confere");
    /* o pedido veio depois do começo desta leitura: ela não é posterior a ele */
    if (r.pedidoEm !== null && r.pedidoEm > inicio) return duvida(r, "encerramento-pedido");
    r.ate = inicio; r.vistoAgora = true; r.estado = "vivo"; r.motivo = null;
  }
  registros(mem).forEach(avaliar);

  /* Quem nasceu deles (regra 5). No Windows a ligação é o "pai" da tabela; no
     POSIX também o grupo do principal (o líder pode sair antes dos filhos). */
  function conhecido(linha) {
    return registros(mem).some(function (r) {
      return r.pid === linha.pid && (r.criadoEm === null || !horaValida(linha.criadoEm) || r.criadoEm === linha.criadoEm);
    });
  }
  function ligado(linha, n) {
    return linha.pid !== n.pid && (linha.pai === n.pid || (n === mem.raiz && linha.grupo !== undefined && linha.grupo === n.pid));
  }
  for (var i = 0; i < registros(mem).length; i++) {
    var n = registros(mem)[i];
    for (var j = 0; j < t.linhas.length; j++) {
      var linha = t.linhas[j];
      if (!linha || !pidValido(linha.pid) || !ligado(linha, n) || zumbi(linha) || conhecido(linha)) continue;
      var c = linha.criadoEm, novo = null;
      if (!horaValida(c)) {
        novo = novoRegistro(linha.pid, null, linha.exe, "filho"); novo.incerto = "sem-hora";
      } else if (horaValida(n.criadoEm) && c < n.criadoEm) {
        continue;                                            /* já existia antes de o nosso nascer */
      } else if (n.vistoAgora) {
        novo = novoRegistro(linha.pid, c, linha.exe, "filho");
      } else if (n.incerto && n.presenteAgora) {
        novo = novoRegistro(linha.pid, c, linha.exe, "filho"); novo.incerto = "filho-de-duvidoso";
      } else if (!mem.semJanela && n.morto && horaValida(n.mortoAte) && c > n.mortoAte + res) {
        continue;                                            /* nasceu de quem herdou o número */
      } else if (!mem.semJanela && horaValida(n.ate) && c + res <= n.ate) {
        novo = novoRegistro(linha.pid, c, linha.exe, "filho");
        if (n.incerto) novo.incerto = "filho-de-duvidoso";
      } else {
        novo = novoRegistro(linha.pid, c, linha.exe, "filho"); novo.incerto = "nascido-na-janela";
      }
      mem.outros.push(novo);
      novo.ate = inicio;
      novo.presenteAgora = true;
      if (novo.incerto) duvida(novo, novo.incerto);
      else if (!texto(novo.exe)) duvida(novo, "identidade-incompleta");
      else { novo.vistoAgora = true; novo.estado = "vivo"; novo.motivo = null; }
    }
  }

  /* POSIX: o grupo "existe" e a leitura não mostrou ninguém dele. Não é "só
     zumbis": é não saber quem está lá. */
  var grupoSemMembros = false;
  if (typeof L.sinalGrupo === "function" && !(mem.raiz.morto && mem.raiz.motivo === "numero-reaproveitado")) {
    var sg = L.sinalGrupo(mem.raiz.pid);
    if (sg !== "ESRCH") {
      grupoSemMembros = !t.linhas.some(function (l) { return l && l.grupo === mem.raiz.pid; });
    }
  }

  var todos = registros(mem);
  var duvidoso = null, vivo = false;
  /* o motivo que sai é o do principal, quando ele é um dos duvidosos */
  todos.forEach(function (r) {
    if (r.estado === "duvidoso" && (!duvidoso || r === mem.raiz)) duvidoso = r;
    if (r.estado === "vivo") vivo = true;
  });
  if (duvidoso) {
    registrarComLimite(mem, L, registrar, "PROVA_DUVIDOSO/" + duvidoso.motivo,
      { processos: todos.filter(function (r) { return r.estado === "duvidoso"; }).map(function (r) { return descrever(r, L); }) });
    return fechar("duvidoso", duvidoso.motivo, true);
  }
  if (grupoSemMembros) {
    registrarComLimite(mem, L, registrar, "PROVA_DUVIDOSO/grupo-sem-membros", { processos: [descrever(mem.raiz, L)] });
    return fechar("duvidoso", "grupo-sem-membros", true);
  }
  if (vivo) return fechar("vivo", null, true);
  if (mem.ultimoPedidoEm !== null && mem.ultimoPedidoEm > inicio) return fechar("duvidoso", "encerramento-pedido", true);
  return fechar("morto", null, true);
}

/* A ÚNICA QUE DECIDE.
   alvo = { pid, criadoEm, exe } (campo que falta = null)
   opc  = { arvore, memoria, leitor, registrar, tetoMs, desde }
     arvore: true   responde pela conferência e por tudo o que nasceu dela
                    (é o que decide soltar a trava). Lê a tabela;
     arvore: false  responde por um processo só, sem filhos, sem tabela;
     memoria        objeto de quem chama, que atravessa voltas e chamadas;
     tetoMs/desde   passado o teto desde `desde` (relógio do leitor) sem
                    prova de morte: "duvidoso/teto". */
function provarQueMorreu(alvo, opc) {
  opc = opc || {};
  var L = opc.leitor || leitorDoSistema();
  /* só o número, solto: identidade incompleta (nunca é "morto" por engano) */
  if (typeof alvo === "number") alvo = { pid: alvo, criadoEm: null, exe: null };
  /* número que não pode ser de processo nenhum: não há quem esteja vivo */
  if (!alvo || !pidValido(alvo.pid)) return resposta("morto", "numero-invalido", [], { veio: false, em: null });
  return opc.arvore === false ? provarUm(alvo, L) : provarArvore(alvo, opc, L);
}

/* SÓ LÊ. A identidade de um processo que este acabou de disparar: só aceita
   quem a leitura mostra com pai = `pai`, nascido de `desde` em diante (a hora
   do leitor antes do spawn) e com o executável desta instalação. Não deu:
   os campos vêm null (identidade incompleta). */
function identidadeDe(pid, pai, desde, opc) {
  var L = (opc && opc.leitor) || leitorDoSistema();
  var vazia = { pid: pid, criadoEm: null, exe: null, base: L.base === undefined ? null : L.base };
  if (!pidValido(pid)) return vazia;
  var linha;
  try { linha = L.processo(pid); } catch (e) { linha = undefined; }
  if (!linha || zumbi(linha) || !horaValida(linha.criadoEm) || linha.pai !== pai ||
      (Number.isFinite(desde) && linha.criadoEm < desde) || !mesmoExe(linha.exe, L.execPath, L.plataforma)) return vazia;
  var id = { pid: pid, criadoEm: linha.criadoEm, exe: linha.exe };
  if (L.base !== undefined) id.base = L.base;
  return id;
}

/* SÓ PEDE. `processo` é um item de `processos` com estado "vivo". Faz UMA
   leitura logo antes (do processo, não da árvore) e só pede se os três campos
   batem. Devolve "pedido" ou "recusado:<motivo>"; nunca "morreu". O pedido
   aceito só fica anotado na memória (`pedidoEm`). */
function pedirEncerramento(processo, opc) {
  opc = opc || {};
  var L = opc.leitor || leitorDoSistema();
  var mem = opc.memoria || null;
  if (!processo || processo.estado !== "vivo") return "recusado:nao-conferido";
  if (!identidadeCompleta(processo, L)) return "recusado:identidade-incompleta";
  if (processo.pid === L.eu) return "recusado:este-processo";
  var linha;
  try { linha = L.processo(processo.pid); } catch (e) { linha = undefined; }
  if (linha === undefined) return "recusado:sem-leitura";
  if (linha === null) return "recusado:nao-aparece";
  if (zumbi(linha)) return "recusado:ja-morreu";
  if (!horaValida(linha.criadoEm)) return "recusado:sem-hora";
  if (linha.criadoEm !== processo.criadoEm) return "recusado:hora-diferente";
  if (!mesmoExe(linha.exe, processo.exe, L.plataforma)) return "recusado:programa-diferente";
  var quando = L.agora();
  if (mem && mem.raiz) {
    registros(mem).forEach(function (r) {
      if (r.pid === processo.pid && r.criadoEm === processo.criadoEm) r.pedidoEm = quando;
    });
    mem.ultimoPedidoEm = quando;
  }
  try { L.encerrar(processo.pid); }
  catch (e) { return "recusado:negado-pelo-sistema"; }
  /* o sistema aceitou o pedido: daqui em diante a árvore pode estar pela metade */
  if (mem) mem.pedidosAceitos = (mem.pedidosAceitos || 0) + 1;
  return "pedido";
}

/* A memória atravessa processos pela anotação ao lado do lock: quem sai
   guarda o que sabia (quem é da árvore, quem é duvidoso e os limites de cada
   um), e quem chega depois continua daí em vez de recomeçar do zero. */
function guardar(mem) {
  if (!mem || !mem.raiz) return [];
  return registros(mem).map(function (r) {
    return { pid: r.pid, criadoEm: r.criadoEm, exe: r.exe, base: mem.base === undefined ? null : mem.base,
      papel: r.papel, estado: r.estado, motivo: r.motivo,
      incerto: r.incerto, ate: r.ate, mortoAte: r.mortoAte, morto: r.morto, pedidoEm: r.pedidoEm,
      /* a marca de relógio ajustado e a hora da última leitura acompanham a
         memória em todo guardar/retomar: quem continua daqui não pode voltar
         a confiar numa janela que já foi dada por insegura */
      semJanela: mem.semJanela === true, ultimoInicio: Number.isFinite(mem.ultimoInicio) ? mem.ultimoInicio : null };
  });
}
function memoriaDe(alvo, guardados, L) {
  L = L || leitorDoSistema();
  var mem = prepararMemoria({}, alvo, L);
  (Array.isArray(guardados) ? guardados : []).forEach(function (g) {
    if (!g || !pidValido(g.pid)) return;
    if (g.semJanela === true) mem.semJanela = true;
    /* de outra base as horas guardadas não se comparam: a janela não vale */
    if (!mesmaBase(g, L)) mem.semJanela = true;
    else
    if (Number.isFinite(g.ultimoInicio)) mem.ultimoInicio = Math.max(Number.isFinite(mem.ultimoInicio) ? mem.ultimoInicio : g.ultimoInicio, g.ultimoInicio);
    var daRaiz = g.papel === "principal" && g.pid === mem.raiz.pid;
    /* guardado em outra base (outro boot, outra versão): só o número serve */
    var daqui = mesmaBase(g, L);
    var r = daRaiz ? mem.raiz : novoRegistro(g.pid, daqui ? g.criadoEm : null, daqui ? g.exe : null, "filho");
    if (!daRaiz) mem.outros.push(r);
    r.estado = g.estado === "vivo" || g.estado === "morto" ? g.estado : "duvidoso";
    r.motivo = typeof g.motivo === "string" ? g.motivo : null;
    r.incerto = typeof g.incerto === "string" ? g.incerto : null;
    if (!daqui) {
      /* as horas guardadas (ate, mortoAte) são de outro relógio: não valem.
         Quem estava provado morto continua morto, sem limite para os filhos. */
      r.morto = g.morto === true;
      if (r.morto) { r.estado = "morto"; r.mortoAte = null; }
      else { r.estado = "duvidoso"; r.motivo = r.motivo || "identidade-incompleta"; }
      r.ate = null;
      return;
    }
    if (horaValida(g.ate)) r.ate = g.ate;
    r.morto = g.morto === true && horaValida(g.mortoAte);
    r.mortoAte = r.morto ? g.mortoAte : null;
    if (Number.isFinite(g.pedidoEm)) { r.pedidoEm = g.pedidoEm; mem.ultimoPedidoEm = Math.max(mem.ultimoPedidoEm || 0, g.pedidoEm); }
  });
  return mem;
}

module.exports = {
  provarQueMorreu: provarQueMorreu,
  guardar: guardar,
  memoriaDe: memoriaDe,
  criarLeitor: criarLeitor,
  identidadeDe: identidadeDe,
  pedirEncerramento: pedirEncerramento,
  leitorDoSistema: leitorDoSistema,
  identidadeCompleta: identidadeCompleta,
  mesmaBase: mesmaBase,
  pidValido: pidValido,
  /* as partes puras do leitor, para o teste */
  linhasDoWindows: linhasDoWindows,
  linhaDoPs: linhaDoPs
};
