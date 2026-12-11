/* ============================================================
   testar-prova-de-morte.js — TRAVA: só prova positiva conclui "morreu" (LUC-511)

   Roda na CI. Sai com código 1 em qualquer divergência.

   POR QUE ESTE ARQUIVO EXISTE
   Em 12 rodadas de revisão da trava o mesmo erro voltou em lugares
   diferentes: um trecho concluía "morto", "acabou" ou "livre" a partir de
   algo que não prova morte, ou encerrava alguém pelo número. A régua agora
   mora em nucleo/prova-de-morte.js, e cada achado daquelas rodadas é um caso
   daqui. Os números são os da tabela do desenho da LUC-511 (seção 4); os
   casos com letra (E1…E4) são os que a releitura final do desenho pediu.

   Tudo em memória: o leitor de processos é simulado (a classe Mundo), então
   a suíte roda em segundos, em qualquer sistema, sem processo de verdade. A
   exceção é o caso 48, que precisa de processo real e fica no
   scripts/testar-trava.js.

       node scripts/testar-prova-de-morte.js
       node scripts/testar-prova-de-morte.js --caso 21      só um caso
       node scripts/testar-prova-de-morte.js --mutacoes     cada defeito recolocado (tem de REPROVAR)
       node scripts/testar-prova-de-morte.js --mutacao <nome>
   ============================================================ */
"use strict";

var fs = require("fs");
var os = require("os");
var path = require("path");
var cp = require("child_process");

var RAIZ = path.join(__dirname, "..");
var EXE = "/sim/node";
var BASE = "sim";      /* a base das horas do leitor simulado */

/* ───────────────────────── o mundo simulado ───────────────────────── */

function Mundo(plataforma) {
  var m = this;
  m.plataforma = plataforma || "win32";
  m.us = 1000;                 /* a hora do leitor (a mesma da criação dos processos) */
  m.ms = Date.now();           /* o relógio do teto e dos prazos */
  m.procs = {};
  m.semHora = {};              /* aparece na tabela sem hora de criação */
  m.oculto = {};               /* responde ao sinal 0 mas não aparece na tabela */
  m.sinais = {};               /* resposta forçada do sinal 0 */
  m.grupos = {};               /* POSIX: resposta forçada do sinal ao grupo */
  m.tabelaFalha = false;       /* true = não vem; "sem-eu" = vem sem este processo */
  m.custoLeituraMs = 0;
  m.leituras = 0;              /* leituras da tabela inteira */
  m.leiturasDeUm = 0;          /* leituras de um processo (uma por pedido) */
  m.pedidos = [];              /* quem recebeu pedido de encerramento */
  m.aoEncerrar = null;         /* function (pid): decide o que o pedido faz */
  m.antesDeLerUm = null;
  m.antesDaTabela = null;
  m.aoEsperar = null;
  m.nasce({ pid: process.pid, pai: process.ppid, criadoEm: 500 });

  function linha(p) {
    var l = { pid: p.pid, pai: p.pai, criadoEm: m.semHora[p.pid] ? 0 : p.criadoEm, exe: p.exe };
    if (m.plataforma !== "win32") { l.grupo = p.grupo; l.estado = p.estado || "S"; }
    return l;
  }
  var L = m.leitor = { plataforma: m.plataforma, eu: process.pid, execPath: EXE, base: BASE };
  L.agora = function () { return m.us; };
  L.relogio = function () { return m.ms; };
  L.esperar = function (ms) { m.ms += ms; m.us += ms * 1000; if (m.aoEsperar) m.aoEsperar(ms); };
  L.sinal0 = function (pid) {
    if (m.sinais[pid]) return m.sinais[pid];
    return m.procs[pid] ? "ok" : "ESRCH";
  };
  L.tabela = function () {
    m.leituras++; m.ms += m.custoLeituraMs; m.us += 1;
    if (m.antesDaTabela) m.antesDaTabela(m.leituras);
    if (m.tabelaFalha === true) return null;
    return Object.keys(m.procs).map(function (k) { return m.procs[k]; }).filter(function (p) {
      return !m.oculto[p.pid] && !(m.tabelaFalha === "sem-eu" && p.pid === process.pid);
    }).map(linha);
  };
  L.processo = function (pid) {
    m.leiturasDeUm++; m.ms += m.custoLeituraMs; m.us += 1;
    if (m.antesDeLerUm) m.antesDeLerUm(pid);
    if (m.tabelaFalha === true) return undefined;
    return (m.procs[pid] && !m.oculto[pid]) ? linha(m.procs[pid]) : null;
  };
  L.encerrar = function (pid) {
    m.pedidos.push(pid);
    if (m.aoEncerrar) return m.aoEncerrar(pid);
    delete m.procs[pid];
  };
  if (m.plataforma !== "win32") {
    L.sinalGrupo = function (pid) {
      if (m.grupos[pid]) return m.grupos[pid];
      return Object.keys(m.procs).some(function (k) { return m.procs[k].grupo === pid; }) ? "ok" : "ESRCH";
    };
  }
}
Mundo.prototype.nasce = function (p) {
  var q = { pid: p.pid, pai: p.pai === undefined ? 1 : p.pai, criadoEm: p.criadoEm === undefined ? this.us : p.criadoEm,
    exe: p.exe === undefined ? EXE : p.exe, grupo: p.grupo === undefined ? p.pid : p.grupo, estado: p.estado || "S" };
  this.procs[q.pid] = q;
  return { pid: q.pid, criadoEm: q.criadoEm, exe: q.exe, base: BASE };
};
Mundo.prototype.morre = function (pid) { delete this.procs[pid]; };

/* Como módulo (os casos que precisam de outro processo carregam o Mundo daqui). */
if (require.main !== module) { module.exports = { Mundo: Mundo, EXE: EXE }; return; }

/* ───────────────────────── mutações ───────────────────────── */

/* Cada linha recoloca um defeito das rodadas; o caso ao lado tem de REPROVAR.
   A troca acontece na carga do módulo (nada é gravado em disco). */
var MUTACOES = {
  "taskkill-ok-vira-morte": { arquivo: "nucleo/prova-de-morte.js", casos: ["31"],
    de: "      return duvida(r, r.pedidoEm !== null ? \"encerramento-pedido\" : (s === \"ok\" ? \"fora-da-tabela-respondendo\" : \"sinal-\" + s));",
    para: "      if (r.pedidoEm !== null) return morreu(r, fimDaLeitura, \"pedido-aceito\"); return duvida(r, \"fora-da-tabela-respondendo\");" },
  "sem-hora-vira-morte": { arquivo: "nucleo/prova-de-morte.js", casos: ["28", "31"],
    de: "    if (!horaValida(linha.criadoEm)) return duvida(r, r.pedidoEm !== null ? \"encerramento-pedido\" : (r.incerto || \"sem-hora\"));",
    para: "    if (!horaValida(linha.criadoEm)) return morreu(r, fimDaLeitura, \"sem-hora\");" },
  "fora-da-tabela-vira-morte": { arquivo: "nucleo/prova-de-morte.js", casos: ["30", "40"],
    de: "      if (s === \"ESRCH\") return morreu(r, fimDaLeitura, \"nao-existe\");",
    para: "      return morreu(r, fimDaLeitura, \"nao-existe\");" },
  "sem-tabela-vale-o-sinal": { arquivo: "nucleo/prova-de-morte.js", casos: ["7", "27"],
    de: "    registros(mem).forEach(function (r) { if (!r.morto) { r.estado = \"duvidoso\"; r.motivo = t.falha; } });",
    para: "    if (registros(mem).every(function (r) { return r.morto || L.sinal0(r.pid) === \"ESRCH\"; })) return fechar(\"morto\", null, false);" },
  "tabela-parcial-aceita": { arquivo: "nucleo/prova-de-morte.js", casos: ["45"],
    de: "  if (!euVi) return { falha: \"tabela-incompleta\" };", para: "" },
  "filho-antigo-entra": { arquivo: "nucleo/prova-de-morte.js", casos: ["11"],
    de: "      } else if (horaValida(n.criadoEm) && c < n.criadoEm) {", para: "      } else if (false) {" },
  "janela-sem-teto": { arquivo: "nucleo/prova-de-morte.js", casos: ["32"],
    de: "      } else if (!mem.semJanela && n.morto && horaValida(n.mortoAte) && c > n.mortoAte + res) {", para: "      } else if (false) {" },
  "nascido-na-janela-vira-nosso": { arquivo: "nucleo/prova-de-morte.js", casos: ["21"],
    de: "        novo = novoRegistro(linha.pid, c, linha.exe, \"filho\"); novo.incerto = \"nascido-na-janela\";",
    para: "        novo = novoRegistro(linha.pid, c, linha.exe, \"filho\");" },
  "nascido-na-janela-fica-fora": { arquivo: "nucleo/prova-de-morte.js", casos: ["21", "22", "25"],
    de: "        novo = novoRegistro(linha.pid, c, linha.exe, \"filho\"); novo.incerto = \"nascido-na-janela\";",
    para: "        continue;" },
  "filho-sem-hora-fica-fora": { arquivo: "nucleo/prova-de-morte.js", casos: ["29"],
    de: "        novo = novoRegistro(linha.pid, null, linha.exe, \"filho\"); novo.incerto = \"sem-hora\";", para: "        continue;" },
  "duvida-nao-gruda": { arquivo: "nucleo/prova-de-morte.js", casos: ["24", "28"],
    de: "    if (r.incerto) { r.ate = inicio; return duvida(r, r.incerto); }", para: "" },
  "morto-some-da-memoria": { arquivo: "nucleo/prova-de-morte.js", casos: ["5", "25"],
    de: "  var todos = registros(mem);\n  var duvidoso = null, vivo = false;",
    para: "  mem.outros = mem.outros.filter(function (r) { return !r.morto; });\n  var todos = registros(mem);\n  var duvidoso = null, vivo = false;" },
  "reaproveitado-e-encerrado": { arquivo: "nucleo/prova-de-morte.js", casos: ["10", "20"],
    de: "  if (linha.criadoEm !== processo.criadoEm) return \"recusado:hora-diferente\";", para: "" },
  "reaproveitado-segue-vivo": { arquivo: "nucleo/prova-de-morte.js", casos: ["10", "13", "32"],
    de: "    if (linha.criadoEm !== r.criadoEm) {\n      alheios.push(", para: "    if (false) {\n      alheios.push(" },
  "pedido-sem-leitura": { arquivo: "nucleo/prova-de-morte.js", casos: ["20"],
    de: "  try { linha = L.processo(processo.pid); } catch (e) { linha = undefined; }\n  if (linha === undefined) return \"recusado:sem-leitura\";",
    para: "  linha = { pid: processo.pid, criadoEm: processo.criadoEm, exe: processo.exe };" },
  "identidade-incompleta-e-encerrada": { arquivo: "nucleo/prova-de-morte.js", casos: ["46"],
    de: "    if (!horaValida(r.criadoEm)) return duvida(r, r.incerto || \"identidade-incompleta\");",
    para: "    if (!horaValida(r.criadoEm)) { r.criadoEm = linha.criadoEm; r.exe = linha.exe; }" },
  "zumbi-nao-e-morte": { arquivo: "nucleo/prova-de-morte.js", casos: ["12"],
    de: "    if (zumbi(linha)) return morreu(r, fimDaLeitura, \"zumbi\");", para: "" },
  "zumbi-depois-do-programa": { arquivo: "nucleo/prova-de-morte.js", casos: ["38"],
    de: "    if (zumbi(linha)) return morreu(r, fimDaLeitura, \"zumbi\");",
    para: "    if (zumbi(linha) && mesmoExe(linha.exe, r.exe, L.plataforma)) return morreu(r, fimDaLeitura, \"zumbi\");" },
  "grupo-vazio-e-so-zumbi": { arquivo: "nucleo/prova-de-morte.js", casos: ["36"],
    de: "      grupoSemMembros = !t.linhas.some(function (l) { return l && l.grupo === mem.raiz.pid; });", para: "" },
  "teto-vira-vivo": { arquivo: "nucleo/prova-de-morte.js", casos: ["42", "39"],
    de: "    return resposta(\"duvidoso\", \"teto\", registros(mem)", para: "    return resposta(\"morto\", null, registros(mem)" },
  "erro-do-sinal-vira-morte": { arquivo: "nucleo/prova-de-morte.js", casos: ["40"],
    de: "  if (s === \"ESRCH\") return fim(\"morto\", \"nao-existe\");\n  if (s !== \"ok\") return fim(\"duvidoso\", \"sinal-\" + s);",
    para: "  if (s !== \"ok\") return fim(\"morto\", \"nao-existe\");" },
  "dono-so-com-numero-vira-vivo-conferido": { arquivo: "nucleo/prova-de-morte.js", casos: ["51"],
    de: "  if (!identidadeCompleta(alvo, L)) return fim(\"duvidoso\", \"identidade-incompleta\");", para: "  if (!identidadeCompleta(alvo, L)) return fim(\"vivo\", null);" },
  "morte-do-principal-sem-olhar-filhos": { arquivo: "nucleo/prova-de-morte.js", casos: ["4", "22"],
    de: "  if (vivo) return fechar(\"vivo\", null, true);", para: "  if (vivo && !mem.raiz.morto) return fechar(\"vivo\", null, true);\n  if (mem.raiz.morto) return fechar(\"morto\", null, true);" },
  "morto-sem-esperar-leitura-posterior": { arquivo: "nucleo/prova-de-morte.js", casos: ["18"],
    de: "    if (r.pedidoEm !== null && r.pedidoEm > inicio) return duvida(r, \"encerramento-pedido\");", para: "" },
  "identidade-sem-conferir-o-pai": { arquivo: "nucleo/prova-de-morte.js", casos: ["49"],
    de: "linha.pai !== pai ||", para: "" },
  "linux-erro-de-leitura-vira-saiu": { arquivo: "nucleo/prova-de-morte.js", casos: ["37"],
    de: "            if (e.code !== \"ENOENT\" && e.code !== \"ESRCH\") return null;", para: "" },
  "encerra-filhos-antes-do-principal": { arquivo: "nucleo/encerrar-grupo.js", casos: ["20"],
    de: "return (a.papel === \"principal\" ? 0 : 1) - (b.papel === \"principal\" ? 0 : 1);",
    para: "return (b.papel === \"principal\" ? 0 : 1) - (a.papel === \"principal\" ? 0 : 1);" },
  "ocupada-le-a-tabela": { arquivo: "nucleo/trava.js", casos: ["13"],
    de: "function ocupada() {\n  var l = ler();", para: "function ocupada() {\n  leitor().tabela();\n  var l = ler();" },
  "tomar-nao-confere-a-conferencia": { arquivo: "nucleo/trava.js", casos: ["13"],
    de: "  if (ativo(atual, agoraMs) && !provadaMorta(atual)) return false;", para: "  if (ativo(atual, agoraMs)) return false;" },
  "dono-que-responde-vira-livre": { arquivo: "nucleo/trava.js", casos: ["51", "3"],
    de: "function donoMorto(pid) {\n  return ", para: "function donoMorto(pid) {\n  return true || " },
  "prazo-mudo": { arquivo: "nucleo/trava.js", casos: ["51", "E4"],
    de: "function registrarPrazo(", para: "function registrarPrazo() {}\nfunction registrarPrazoDeAntes(" },
  "atestado-sem-conferir-identidade": { arquivo: "nucleo/trava.js", casos: ["34"],
    de: "  if (r.fim !== \"limpo\" || r.pid !== id.pid) return false;", para: "  if (r.fim !== \"limpo\") return false;" },
  "sem-atestado": { arquivo: "nucleo/trava.js", casos: ["34"],
    de: "  if (atestada(l, id)) return \"sem-visao\";", para: "" },
  "duvidoso-vira-sem-visao": { arquivo: "nucleo/trava.js", casos: ["54", "8"],
    de: "  if (p.veredito === \"morto\") { c.provou = true; return \"sem-visao\"; }", para: "  if (p.veredito !== \"vivo\") { c.provou = true; return \"sem-visao\"; }" },
  "reserva-apaga-antes-de-gravar": { arquivo: "nucleo/trava.js", casos: ["9"],
    de: "  var texto = JSON.stringify(r);", para: "  var texto = JSON.stringify(r);\n  try { fs.unlinkSync(RESERVA); } catch (e) { /* mutação */ }" },
  "reserva-sem-gravar-nao-segura": { arquivo: "nucleo/trava.js", casos: ["8"],
    de: "      if (!anotarQuemSobrou() && !protegida()) {", para: "      if (false) {" },
  "anota-depois-de-pedir": { arquivo: "nucleo/trava.js", casos: ["18", "6"],
    de: "    if (memoria.pedidosAceitos > 0) return false;", para: "" },
  "filhos-com-o-principal-negado": { arquivo: "nucleo/encerrar-grupo.js", casos: ["18"],
    de: "        if (resposta !== \"pedido\" && vivos[i].papel === \"principal\") { registrarRecusa(resposta, vivos[i]); break; }\n", para: "" },
  "anota-numero-morto": { arquivo: "nucleo/trava.js", casos: ["6"],
    de: "    if (!principalVivo(estado)) return false;", para: "" },
  "encerrou-sem-ter-encerrado": { arquivo: "nucleo/trava.js", casos: ["15"],
    de: "return pedidosAoPrincipal > 0 ? \"encerrou\" : \"terminou-sozinha\";", para: "return \"encerrou\";" },
  "duvidoso-vira-conferencia-rodando": { arquivo: "nucleo/trava.js", casos: ["43"],
    de: "p.estado === \"vivo\" && Prova.identidadeCompleta(p, leitor())", para: "true" },
  "tela-so-pelo-rotulo": { arquivo: "nucleo/trava.js", casos: ["44", "43b"],
    de: "function soAConferenciaTrabalha(lock) {\n", para: "function soAConferenciaTrabalha(lock) {\n  return false;\n" },
  "herdeira-assume-de-dono-que-responde": { arquivo: "nucleo/trava.js", casos: ["52"],
    de: "    if (!donoMorto(l.pid)) {\n      /* A TRAVA É DE OUTRA BUSCA.", para: "    if (false) {\n      /* A TRAVA É DE OUTRA BUSCA." },
  "herdeira-nao-assume": { arquivo: "nucleo/trava.js", casos: ["53"],
    de: "    if (!anotadaAqui) return l;", para: "    return l;" },
  "sai-sem-anotar-os-filhos": { arquivo: "nucleo/trava.js", casos: ["33"],
    de: "    if (sobrou.length) anotarSobras(sobrou);", para: "" },
  "sai-sem-encerrar-os-filhos": { arquivo: "nucleo/trava.js", casos: ["52"],
    de: "      vivos.forEach(function (p) { Prova.pedirEncerramento(p, { leitor: L, memoria: memoria }); });", para: "" },
  "solta-com-o-lock-ilegivel": { arquivo: "nucleo/trava.js", casos: ["41"],
    de: "  if (r === \"sem-visao\" && !soltar()) r = porQueNaoSoltou();", para: "  if (r === \"sem-visao\") { try { fs.unlinkSync(ARQ); } catch (e) {} apagarReserva(); }" },
  "texto-manda-apagar": { arquivo: "nucleo/trava.js", casos: ["E3"],
    de: "    \"  Se ela travou, a vez é liberada sozinha em até \" + resta + \" min.", para: "    \"  Se você tem certeza de que ela morreu: apague dados/.esteira.lock (\" + resta + \" min)." },
  "vigia-sem-conferir": { arquivo: "scripts/vigia.js", casos: ["E2"],
    de: "Trava.ocupadaConferida()", para: "Trava.ocupada()" },
  "coleta-dispara-por-conta-propria": { arquivo: "scripts/coleta.js", casos: ["49"],
    de: "dispararConferencia(script, idsVisao).anotacao", para: "require('../nucleo/trava.js').anotarVisaoOuEncerrar(cp.spawn(process.execPath, [path.join(__dirname, script)]).pid, true)" },
  "linux-soma-o-btime": { arquivo: "nucleo/prova-de-morte.js", casos: ["55", "56"],
    de: "tiques > 0 ? tiques * 10000 : 0", para: "tiques > 0 ? tiques * 10000 + Number(/btime (.+)/.exec(F.readFileSync(\"/proc/stat\", \"utf8\"))[1]) * 1000000 : 0" },
  "base-ignorada": { arquivo: "nucleo/prova-de-morte.js", casos: ["57", "61", "65"],
    de: "  return !L || L.base === undefined || (!!x && x.base === L.base);", para: "  return true;" },
  "linux-base-sem-o-boot": { arquivo: "nucleo/prova-de-morte.js", casos: ["57"],
    de: "L.base = boot ? \"linux:\" + boot :", para: "L.base = boot ? \"linux\" :" },
  "relogio-que-voltou-ignorado": { arquivo: "nucleo/prova-de-morte.js", casos: ["59", "64"],
    de: "  if (Number.isFinite(mem.ultimoInicio) && inicio < mem.ultimoInicio) mem.semJanela = true;", para: "" },
  "empate-na-resolucao-vira-nosso": { arquivo: "nucleo/prova-de-morte.js", casos: ["64"],
    de: "horaValida(n.ate) && c + res <= n.ate", para: "horaValida(n.ate) && c <= n.ate" },
  "mac-agora-em-milissegundos": { arquivo: "nucleo/prova-de-morte.js", casos: ["63"],
    de: "return Math.floor(agoraMs() / 1000) * 1000000;", para: "return agoraMs() * 1000;" },
  "lock-que-nao-saiu-vira-solto": { arquivo: "nucleo/trava.js", casos: ["66"],
    de: "  catch (e) { return e.code === \"ENOENT\" || e.code === \"ENOTDIR\"; }", para: "  catch (e) { return true; }" },
  "nao-nasceu-vira-terminou-sozinha": { arquivo: "nucleo/disparar-conferencia.js", casos: ["69"],
    de: "  if (!bg || !Prova.pidValido(bg.pid)) {", para: "  if (false) {" },
  "comando-na-tela": { arquivo: "nucleo/trava.js", casos: ["70"],
    de: "  var tela = !!(opc && opc.tela);", para: "  var tela = false;" },
  "vigia-grava-o-texto-do-terminal": { arquivo: "scripts/vigia.js", casos: ["70"],
    de: "Trava.mensagem({ tela: true })", para: "Trava.mensagem()" },
  "atestado-por-cima-da-sobra": { arquivo: "nucleo/trava.js", casos: ["71"],
    de: "gravarReserva(identidadeVisaoDe(l), l.pid, sobrasAnotadas(l), { fim: \"limpo\" })", para: "gravarReserva(identidadeVisaoDe(l), l.pid, [], { fim: \"limpo\" })" },
  "atestado-vale-com-sobra": { arquivo: "nucleo/trava.js", casos: ["71"],
    de: "  if (processosDaReserva(r).some(function (p) { return p.morto !== true; })) return false;", para: "" },
  "atestado-de-outra-base": { arquivo: "nucleo/trava.js", casos: ["73"],
    de: "  if (r.base && id.base && r.base !== id.base) return false;", para: "" },
  "reserva-esquece-o-relogio": { arquivo: "nucleo/prova-de-morte.js", casos: ["75"],
    de: "    if (g.semJanela === true) mem.semJanela = true;", para: "" },
  "retomada-ignora-a-ultima-leitura": { arquivo: "nucleo/prova-de-morte.js", casos: ["75"],
    de: "    if (Number.isFinite(g.ultimoInicio)) mem.ultimoInicio = Math.max(", para: "    if (false) mem.ultimoInicio = Math.max(" },
  "prazo-inventado-sem-idade": { arquivo: "nucleo/trava.js", casos: ["78"],
    de: "  if (!Number.isFinite(base)) return null;", para: "  if (!Number.isFinite(base)) base = relogio();" },
  "prazo-do-batimento-com-dono-morto": { arquivo: "nucleo/trava.js", casos: ["78"],
    de: "typeof l.batimento === \"number\" && !donoMorto(l.pid)", para: "typeof l.batimento === \"number\"" },
  "passar-a-posse-apaga-a-sobra": { arquivo: "nucleo/trava.js", casos: ["81"],
    de: "  var sobras = temLock ? sobrasPara(atual, pid) : [];", para: "  var sobras = [];" },
  "assumir-apaga-a-sobra": { arquivo: "nucleo/trava.js", casos: ["81"],
    de: "    var sobrasDaqui = sobrasPara(l, process.pid);", para: "    var sobrasDaqui = [];" },
  "soltar-por-cima-da-sobra": { arquivo: "nucleo/trava.js", casos: ["81"],
    de: "    var pendentes = sobrasPara(l, process.pid);", para: "    var pendentes = [];" },
  "anotar-ao-lado-apaga-a-sobra": { arquivo: "nucleo/trava.js", casos: ["81"],
    de: "  var s = sobrasPara({ pid: dono }, id.pid);", para: "  var s = [];" },
  "quem-provou-nao-apaga": { arquivo: "nucleo/trava.js", casos: ["81"],
    de: "  if (r === \"sem-visao\" && c.provou) apagarReserva();", para: "" },
  "sobra-em-transito-esquecida": { arquivo: "nucleo/trava.js", casos: ["81"],
    de: "  if (r.de !== lock.pid && r.de !== quemFica) return [];", para: "  if (r.de !== lock.pid) return [];" },
  "cache-do-clique-desligado": { arquivo: "nucleo/trava.js", casos: ["E2"],
    de: "  if (conferida && conferida.chave === chave && relogio() - conferida.em < conferida.valeMs) return l;", para: "" },
  "clique-lento-sem-memoria-longa": { arquivo: "nucleo/trava.js", casos: ["84"],
    de: "valeMs: agora - comecou >= CONFERENCIA_LENTA_MS ? CONFERIDA_LENTA_MS : CONFERIDA_MS", para: "valeMs: CONFERIDA_MS" },
  "coleta-passa-so-o-numero": { arquivo: "nucleo/disparar-conferencia.js", casos: ["49"],
    de: "Prova.identidadeDe(bg.pid, process.pid, desde, { leitor: leitor })", para: "{ pid: bg.pid, criadoEm: null, exe: null }" },
  "anotar-sem-teto": { arquivo: "nucleo/trava.js", casos: ["82"],
    de: "    if (relogio() - inicio > TTL_MIN * 60000) {\n      var naConta = prova.processos", para: "    if (false) {\n      var naConta = prova.processos" },
  "identidade-nao-relida": { arquivo: "nucleo/trava.js", casos: ["83"],
    de: "      if (relida && relida.pid === pid && Prova.identidadeCompleta(relida, leitor())) { id = relida; memoria = {}; }", para: "" },
  "tomar-apaga-sem-reler": { arquivo: "nucleo/trava.js", casos: ["85"],
    de: "  if (atual && !apagarSeAindaFor(atual)) return false;", para: "  if (atual) { try { fs.unlinkSync(ARQ); } catch (e) { /* outro já limpou */ } }" },
  "segurar-sem-prazo-registrado": { arquivo: "nucleo/trava.js", casos: ["E4"],
    de: "      registrarPrazo(\"segurar\",", para: "      void (" },
  "aviso-promete-sem-valer": { arquivo: "nucleo/trava.js", casos: ["19"],
    de: "        (protegida()\n", para: "        (true\n" }
};

var argv = process.argv.slice(2);
function arg(nome) { var i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; }
var MUTACAO = arg("--mutacao");
var aplicou = false;
var SO_CASO = arg("--caso");
var COM_MUTACOES = argv.indexOf("--mutacoes") >= 0;

if (MUTACAO) {
  var mut = MUTACOES[MUTACAO];
  if (!mut) { console.error("mutação desconhecida: " + MUTACAO); process.exit(2); }
  var alvoMut = path.join(RAIZ, mut.arquivo);
  var Module = require("module");
  var compilar = Module.prototype._compile;
  Module.prototype._compile = function (conteudo, arquivo) {
    if (path.resolve(arquivo) === path.resolve(alvoMut)) {
      var texto = String(conteudo).replace(/\r\n/g, "\n");
      if (texto.indexOf(mut.de) < 0) {
        console.error("a mutação " + MUTACAO + " não achou o trecho que ia alterar — a trava ficou para trás do código");
        process.exit(2);
      }
      conteudo = texto.replace(mut.de, mut.para);
      aplicou = true;
    }
    return compilar.call(this, conteudo, arquivo);
  };
  process.on("exit", function (codigo) {
    if (!aplicou && codigo !== 2) { console.error("a mutação " + MUTACAO + " não chegou a ser carregada"); process.exitCode = 2; }
  });
  /* os casos em outro processo herdam a mutação */
  process.env.JOOM_PROVA_MUTACAO = MUTACAO;
}

/* ───────────────────────── o banco de casos ───────────────────────── */

/* A pasta de trabalho fica na base de testes do projeto (docs/regras/pastas.md):
   dados/testes/prova-de-morte/<data>/, ou na base que JOOM_TESTES_DIR indicar
   quando a máquina impõe regras locais de limpeza. Só é apagada depois de
   conferir que é a pasta que este teste criou. */
var BASE_TESTES = path.join(path.resolve(process.env.JOOM_TESTES_DIR || path.join(RAIZ, "dados", "testes")),
  "prova-de-morte", new Date().toISOString().slice(0, 10));
fs.mkdirSync(BASE_TESTES, { recursive: true });
var tmp = fs.mkdtempSync(path.join(BASE_TESTES, "joom-prova-"));
function apagarPastaDoTeste() {
  if (path.dirname(tmp) !== BASE_TESTES || path.basename(tmp).indexOf("joom-prova-") !== 0) return false;
  try { fs.rmSync(tmp, { recursive: true, force: true }); return true; } catch (e) { return false; /* fica na base de testes */ }
}
var LOCK = path.join(tmp, "dados", ".teste.lock");
var RESERVA = LOCK + ".visao";
var LOG = path.join(tmp, "dados", "trava-batidas.log");
process.env.JOOM_TRAVA_ARQ = LOCK;
/* a mutação de um módulo do núcleo é carregada já: há casos que só o usam em outro processo */
if (MUTACAO && /^nucleo\//.test(MUTACOES[MUTACAO].arquivo)) require(path.join(RAIZ, MUTACOES[MUTACAO].arquivo));

/* O texto de um arquivo do projeto, para os casos que conferem a ligação pelo
   texto. Com mutação naquele arquivo, o texto lido é o mutado. */
function fonte(rel) {
  var texto = fs.readFileSync(path.join(RAIZ, rel), "utf8").replace(/\r\n/g, "\n");
  if (MUTACAO && MUTACOES[MUTACAO].arquivo === rel) {
    if (texto.indexOf(MUTACOES[MUTACAO].de) < 0) { console.error("a mutação " + MUTACAO + " não achou o trecho que ia alterar"); process.exit(2); }
    texto = texto.replace(MUTACOES[MUTACAO].de, MUTACOES[MUTACAO].para);
    aplicou = true;
  }
  return texto;
}

function Prova() { return require("../nucleo/prova-de-morte.js"); }
function Encerrar() { return require("../nucleo/encerrar-grupo.js"); }
function Trava() { return require("../nucleo/trava.js"); }

var CASOS = [];
function caso(numero, titulo, fn) { CASOS.push({ numero: String(numero), titulo: titulo, fn: fn }); }
var falhasDoCaso = null;
function igual(rotulo, obtido, esperado) {
  var a = JSON.stringify(obtido), b = JSON.stringify(esperado);
  if (a !== b) falhasDoCaso.push(rotulo + " → " + a + ", esperado " + b);
}
function verdade(rotulo, valor) { if (!valor) falhasDoCaso.push(rotulo); }

/* pids que não são de processo nenhum desta máquina: tudo passa pelo leitor */
var C = 9000010, F1 = 9000011, F2 = 9000012, X = 9000013, N = 9000014;
var ESTEIRA = 9000100, OUTRA = 9000101, MORTO = 9000102;

function estados(r) {
  var o = {};
  r.processos.forEach(function (p) { o[p.pid] = p.estado + (p.motivo ? "/" + p.motivo : ""); });
  return o;
}
function v(r) { return r.veredito + (r.motivo ? "/" + r.motivo : ""); }
function provar(m, alvo, mem, extra) {
  return Prova().provarQueMorreu(alvo, Object.assign({ arvore: true, memoria: mem, leitor: m.leitor }, extra || {}));
}
function umaVolta(m, alvo, mem, extra) {
  return Encerrar()(alvo, Object.assign({ memoria: mem, leitor: m.leitor, voltas: 1 }, extra || {}));
}

/* A trava num lock descartável, com o mundo simulado. */
function limparTrava() {
  [LOCK, RESERVA, LOG].forEach(function (f) { try { fs.rmSync(f, { recursive: true, force: true }); } catch (e) { /* não havia */ } });
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
}
function comTrava(m) { limparTrava(); Trava().usarLeitor(m.leitor); return Trava(); }
function gravarLock(o) { fs.writeFileSync(LOCK, JSON.stringify(o), "utf8"); }
function lerLock() { try { return JSON.parse(fs.readFileSync(LOCK, "utf8")); } catch (e) { return null; } }
function gravarReserva(o) { fs.writeFileSync(RESERVA, JSON.stringify(o), "utf8"); }
function lerReserva() { try { return JSON.parse(fs.readFileSync(RESERVA, "utf8")); } catch (e) { return null; } }
function lerLog() { try { return fs.readFileSync(LOG, "utf8"); } catch (e) { return ""; } }
/* o dono deste lock saiu: o lock passa a apontar para um processo morto */
function donoSaiu() {
  var l = lerLock(); l.pid = MORTO; gravarLock(l);
  var r = lerReserva(); if (r) { r.de = MORTO; gravarReserva(r); }
}
function lockMeu(extra) { return Object.assign({ pid: process.pid, dono: "esteira", em: Date.now() }, extra || {}); }
function comVisao(id) { return { pidVisao: id.pid, visao: id }; }

/* O sistema nega mexer em arquivos cujo caminho bate com `re`. */
function negarArquivo(re, operacoes) {
  var reais = {};
  (operacoes || ["renameSync", "writeFileSync", "openSync"]).forEach(function (op) {
    reais[op] = fs[op];
    fs[op] = function (a, b) {
      var alvo = op === "renameSync" ? b : a;
      if (typeof alvo === "string" && re.test(alvo)) { var e = new Error("negado pelo teste"); e.code = "EPERM"; throw e; }
      return reais[op].apply(fs, arguments);
    };
  });
  return function () { Object.keys(reais).forEach(function (op) { fs[op] = reais[op]; }); };
}
function escapar(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
var SO_O_LOCK = new RegExp(escapar(LOCK) + "$");
var SO_A_RESERVA = new RegExp(escapar(RESERVA) + "$");
var LOCK_E_RESERVA = new RegExp(escapar(LOCK) + "(\\.visao)?$");

function comAvisos(fn) {
  var real = console.error, linhas = [];
  console.error = function () { linhas.push(Array.prototype.join.call(arguments, " ")); };
  try { fn(); } finally { console.error = real; }
  return linhas.join("\n");
}

/* Outro processo, com o mundo simulado dentro dele. */
function emOutroProcesso(corpo, env) {
  var saida = path.join(tmp, "saida-" + Date.now() + "-" + Math.random().toString(16).slice(2) + ".json");
  var codigo = "var fs=require('fs');var Teste=require(" + JSON.stringify(__filename) + ");" +
    "var m=new Teste.Mundo('win32');var T=require(" + JSON.stringify(path.join(RAIZ, "nucleo", "trava.js")) + ");T.usarLeitor(m.leitor);" +
    "var LOCK=" + JSON.stringify(LOCK) + ";var extra={};" +
    "process.on('exit',function(c){fs.writeFileSync(" + JSON.stringify(saida) + ",JSON.stringify({codigo:c,pedidos:m.pedidos,leituras:m.leituras,extra:extra}));});" + corpo;
  var mutacao = process.env.JOOM_PROVA_MUTACAO;
  var args = ["-e", codigo];
  /* com mutação, o outro processo faz a mesma troca na carga do módulo */
  if (mutacao) {
    args = ["-e", "var M=require('module'),c=M.prototype._compile,mu=" + JSON.stringify(MUTACOES[mutacao]) + ",alvo=require('path').resolve(" +
      JSON.stringify(path.join(RAIZ, MUTACOES[mutacao].arquivo)) + ");M.prototype._compile=function(t,a){if(require('path').resolve(a)===alvo)t=String(t).replace(/\\r\\n/g,'\\n').replace(mu.de,mu.para);return c.call(this,t,a);};" + codigo];
  }
  var r = cp.spawnSync(process.execPath, args, { encoding: "utf8", windowsHide: true, timeout: 60000,
    env: Object.assign({}, process.env, { JOOM_TRAVA_ARQ: LOCK }, env || {}) });
  var o = null;
  try { o = JSON.parse(fs.readFileSync(saida, "utf8")); } catch (e) { o = { codigo: r.status, erro: String(r.stderr || "").slice(-400) }; }
  o.stderr = String(r.stderr || "");
  return o;
}

/* ══════════════ A FUNÇÃO (árvore, Windows) ══════════════ */

caso(4, "principal morto, filho vivo", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.nasce({ pid: F1, pai: C, criadoEm: 200 });
  igual("os dois vivos", v(provar(m, c, mem)), "vivo");
  m.morre(C); m.us = 2000;
  var r = provar(m, c, mem);
  igual("o filho segura o veredito", v(r), "vivo");
  igual("quem é quem", estados(r), (function () { var o = {}; o[C] = "morto/nao-existe"; o[F1] = "vivo"; return o; })());
});

caso(5, "segunda chamada depois de encerramento parcial", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.nasce({ pid: F1, pai: C, criadoEm: 200 });
  m.aoEncerrar = function (pid) { if (pid === C) m.morre(C); else throw new Error("negado"); };
  umaVolta(m, c, mem);
  var r2 = umaVolta(m, c, mem), r3 = umaVolta(m, c, mem);
  igual("a segunda chamada ainda vê o filho", [v(r2), estados(r2)[F1]], ["vivo", "vivo"]);
  igual("e a terceira", [v(r3), estados(r3)[F1]], ["vivo", "vivo"]);
});

caso(7, "a tabela falha, o pedido derruba só o principal, e chamam de novo", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.nasce({ pid: F1, pai: C, criadoEm: 200 });
  m.tabelaFalha = true;
  igual("sem a tabela", v(umaVolta(m, c, mem)), "duvidoso/sem-tabela");
  m.morre(C);
  igual("principal calado, ainda sem a tabela", v(umaVolta(m, c, mem)), "duvidoso/sem-tabela");
  igual("ninguém foi encerrado", m.pedidos, []);
});

caso(10, "o número do principal é reaproveitado durante a espera", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.aoEncerrar = function () { throw new Error("negado"); };
  igual("vivo e conferido", v(provar(m, c, mem)), "vivo");
  m.morre(C); m.nasce({ pid: C, criadoEm: 1500, exe: "/sim/outro" }); m.us = 2000;
  var r = umaVolta(m, c, mem);
  igual("o nosso morreu", v(r), "morto");
  igual("o outro é alheio", r.processos.filter(function (p) { return p.papel === "alheio"; }).map(function (p) { return [p.pid, p.criadoEm, p.estado]; }), [[C, 1500, "alheio"]]);
  igual("zero pedidos para ele", m.pedidos, []);
  /* e direto no pedido: a leitura de antes mostra outra hora */
  igual("o pedido recusa", Prova().pedirEncerramento({ pid: C, criadoEm: 100, exe: EXE, base: BASE, estado: "vivo" }, { leitor: m.leitor }), "recusado:hora-diferente");
  igual("e segue sem pedido", m.pedidos, []);
});

caso(11, "\"filho\" antigo apontando para o número (o explorer)", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 1000 });
  m.nasce({ pid: X, pai: C, criadoEm: 50, exe: "/sim/explorer" });
  var r = umaVolta(m, c, mem);
  igual("fora da árvore", estados(r)[X], undefined);
  igual("só o principal recebeu pedido", m.pedidos, [C]);
  m.us = 2000;
  igual("e não segura o veredito", v(provar(m, c, mem)), "morto");
});

caso(16, "o pedido falha com tudo já morto", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.aoEncerrar = function (pid) { m.morre(pid); throw new Error("erro que não é 128"); };
  var t0 = m.ms, r = Encerrar()(c, { memoria: mem, leitor: m.leitor, tetoMs: 30000 });
  igual("morto na leitura seguinte", v(r), "morto");
  verdade("sem esperar o teto", m.ms - t0 < 5000);
});

caso(20, "dois pedidos na mesma volta, com reuso no meio", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.nasce({ pid: F1, pai: C, criadoEm: 200 }); m.nasce({ pid: F2, pai: C, criadoEm: 300 });
  m.antesDeLerUm = function (pid) {
    /* entre o pedido ao primeiro filho e a leitura do segundo, o número dele muda de dono */
    if (pid === F2) { m.morre(F2); m.nasce({ pid: F2, pai: 1, criadoEm: m.us, exe: "/sim/outro" }); }
  };
  umaVolta(m, c, mem);
  igual("o principal primeiro, depois o filho; nada para o reaproveitado", m.pedidos, [C, F1]);
  igual("uma leitura por pedido", m.leiturasDeUm, 3);
});

caso(21, "lançador curto herda o número e sai antes da leitura", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.us = 1000; provar(m, c, mem);
  m.morre(C); m.nasce({ pid: X, pai: C, criadoEm: 1500, exe: "/sim/qualquer" }); m.us = 2000;
  var r = umaVolta(m, c, mem);
  igual("nascido na janela", [v(r), estados(r)[X]], ["duvidoso/nascido-na-janela", "duvidoso/nascido-na-janela"]);
  igual("zero pedidos", m.pedidos, []);
});

caso(22, "o principal morre sozinho deixando filho nunca visto", function () {
  var m = new Mundo(), mem = {};
  m.nasce({ pid: F1, pai: C, criadoEm: 300 });
  var r = provar(m, { pid: C, criadoEm: 100, exe: EXE, base: BASE }, mem);
  verdade("não conclui morto", r.veredito !== "morto");
  igual("leu a tabela antes de concluir", m.leituras, 1);
  verdade("o filho está na conta", /^(duvidoso|vivo)/.test(String(estados(r)[F1])));
});

caso(23, "o relógio andou para trás", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.us = 1000; igual("antes", v(provar(m, c, mem)), "vivo");
  m.us = 50; m.ms -= 3600000;
  igual("mesma identidade, mesmo veredito", v(provar(m, c, mem)), "vivo");
  m.morre(C);
  igual("e a morte continua sendo vista", v(provar(m, c, mem)), "morto");
});

function comDuvidoso() {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.us = 1000; provar(m, c, mem);
  m.morre(C); m.nasce({ pid: X, pai: C, criadoEm: 1500, exe: "/sim/qualquer" }); m.us = 2000;
  provar(m, c, mem);
  return { m: m, mem: mem, c: c };
}

caso(24, "duvidoso esquecido na volta seguinte", function () {
  var d = comDuvidoso();
  for (var i = 0; i < 3; i++) {
    d.m.us += 1000;
    var r = umaVolta(d.m, d.c, d.mem);
    igual("volta " + (i + 1), [r.veredito, estados(r)[X]], ["duvidoso", "duvidoso/nascido-na-janela"]);
  }
  igual("nunca encerrado", d.m.pedidos, []);
});

caso(25, "neto do duvidoso quando o duvidoso morre", function () {
  var d = comDuvidoso();
  d.m.nasce({ pid: N, pai: X, criadoEm: 2500, exe: "/sim/neto" }); d.m.morre(X); d.m.us = 3000;
  var r = umaVolta(d.m, d.c, d.mem);
  igual("o neto é duvidoso", [r.veredito, estados(r)[X], /^duvidoso/.test(String(estados(r)[N]))], ["duvidoso", "morto/nao-existe", true]);
  igual("ninguém encerrado", d.m.pedidos, []);
});

caso(26, "a janela do neto (M30)", function () {
  var d = comDuvidoso();
  /* o duvidoso tem um filho e morre entre duas leituras; a primeira leitura depois disso não vem */
  d.m.nasce({ pid: N, pai: X, criadoEm: 2500, exe: "/sim/neto" }); d.m.morre(X); d.m.us = 3000;
  d.m.tabelaFalha = true;
  var r1 = provar(d.m, d.c, d.mem);
  igual("sem leitura, o duvidoso não saiu da conta", [v(r1), estados(r1)[X]], ["duvidoso/sem-tabela", "duvidoso/sem-tabela"]);
  d.m.tabelaFalha = false; d.m.us = 4000;
  var r2 = provar(d.m, d.c, d.mem);
  igual("na leitura a morte vale, e o neto é achado", [r2.veredito, estados(r2)[X], /^duvidoso/.test(String(estados(r2)[N]))], ["duvidoso", "morto/nao-existe", true]);
});

caso(27, "sem tabela e ninguém responde", function () {
  var m = new Mundo(), mem = {};
  m.tabelaFalha = true;
  var r = umaVolta(m, { pid: C, criadoEm: 100, exe: EXE, base: BASE }, mem);
  igual("duvidoso", v(r), "duvidoso/sem-tabela");
});

caso(28, "duvidoso aparece sem hora de criação; depois a hora volta", function () {
  var d = comDuvidoso();
  d.m.semHora[X] = true; d.m.us = 3000;
  var r1 = provar(d.m, d.c, d.mem);
  delete d.m.semHora[X]; d.m.us = 4000;
  var r2 = provar(d.m, d.c, d.mem);
  igual("duvidoso nas duas", [r1.veredito, /^duvidoso/.test(estados(r1)[X]), r2.veredito, /^duvidoso/.test(estados(r2)[X])], ["duvidoso", true, "duvidoso", true]);
});

caso(29, "filho mostrado sem hora de criação", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.nasce({ pid: F1, pai: C, criadoEm: 200 }); m.semHora[F1] = true;
  m.aoEncerrar = function () { throw new Error("negado"); };
  var r = umaVolta(m, c, mem);
  igual("sem hora", [v(r), estados(r)[F1]], ["duvidoso/sem-hora", "duvidoso/sem-hora"]);
  igual("zero pedidos para ele", m.pedidos.indexOf(F1), -1);
});

caso(30, "fora da tabela mas respondendo", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  provar(m, c, mem);
  m.oculto[C] = true; m.us = 2000;
  igual("não é morte", v(provar(m, c, mem)), "duvidoso/fora-da-tabela-respondendo");
});

caso(31, "o pedido aceito tomado como morte", function () {
  [["sem hora de criação", function (m) { m.semHora[C] = true; }], ["fora da tabela e respondendo", function (m) { m.oculto[C] = true; }]].forEach(function (par) {
    var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
    m.aoEncerrar = function () { /* o sistema aceitou, e o processo segue */ };
    var r1 = umaVolta(m, c, mem);
    igual(par[0] + ": o pedido foi feito", [v(r1), m.pedidos], ["vivo", [C]]);
    par[1](m); m.us += 1000;
    igual(par[0] + ": segue na conta", v(provar(m, c, mem)), "duvidoso/encerramento-pedido");
  });
  igual("o pedido nunca diz que morreu", (function () {
    var m = new Mundo(), c = m.nasce({ pid: C, criadoEm: 100 });
    return Prova().pedirEncerramento(Object.assign({ estado: "vivo" }, c), { leitor: m.leitor });
  })(), "pedido");
});

caso(32, "outro node.exe com o número reaproveitado", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 1000 }), registros = [];
  m.us = 2000; provar(m, c, mem);
  m.morre(C); m.nasce({ pid: C, criadoEm: 3000 });           /* mesmo programa, outra hora */
  m.nasce({ pid: F1, pai: C, criadoEm: 3500 }); m.nasce({ pid: F2, pai: C, criadoEm: 4000 });
  m.us = 5000;
  var r = Encerrar()(c, { memoria: mem, leitor: m.leitor, tetoMs: 30000, registrar: function (codigo) { registros.push(codigo); } });
  igual("morto, e os filhos do outro ficam fora", [v(r), estados(r)[F1], estados(r)[F2]], ["morto", undefined, undefined]);
  igual("zero pedidos", m.pedidos, []);
  igual("fica registrado", registros.indexOf("PID_REAPROVEITADO") >= 0, true);
});

caso(35, "duvidoso alheio no caminho normal", function () {
  var d = comDuvidoso();
  for (var i = 0; i < 20; i++) { d.m.us += 600000000; d.m.ms += 600000; }
  var r = Encerrar()(d.c, { memoria: d.mem, leitor: d.m.leitor, tetoMs: 30000 });
  igual("horas depois, segue duvidoso", [r.veredito, estados(r)[X]], ["duvidoso", "duvidoso/nascido-na-janela"]);
  igual("e nunca foi encerrado", d.m.pedidos, []);
});

caso(42, "árvore grande: o teto chega antes da leitura que confirmaria o fim", function () {
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  for (var i = 1; i < 40; i++) m.nasce({ pid: C + 1000 + i, pai: C, criadoEm: 200 + i });
  m.custoLeituraMs = 1100;
  var r1 = Encerrar()(c, { memoria: mem, leitor: m.leitor, tetoMs: 30000 });
  igual("primeira chamada", v(r1), "duvidoso/teto");
  var antes = m.leituras;
  var r2 = Encerrar()(c, { memoria: mem, leitor: m.leitor, tetoMs: 30000 });
  igual("segunda, mesma memória: uma leitura", [v(r2), m.leituras - antes], ["morto", 1]);
});

caso(45, "tabela parcial", function () {
  var m = new Mundo(), mem = {};
  m.nasce({ pid: C, criadoEm: 100 });
  m.tabelaFalha = "sem-eu";
  igual("descartada", v(provar(m, { pid: C, criadoEm: 100, exe: EXE, base: BASE }, mem)), "duvidoso/tabela-incompleta");
});

caso(46, "identidade incompleta da conferência", function () {
  var m = new Mundo(), mem = {}, soNumero = { pid: C, criadoEm: null, exe: null };
  m.nasce({ pid: C, criadoEm: 100 });
  var r = Encerrar()(soNumero, { memoria: mem, leitor: m.leitor, tetoMs: 2000 });
  igual("nunca encerra", [r.veredito, estados(r)[C], m.pedidos], ["duvidoso", "duvidoso/identidade-incompleta", []]);
  m.morre(C); m.nasce({ pid: C, criadoEm: 7000, exe: "/sim/outro" });
  igual("outra hora não prova nada: não havia hora guardada", provar(m, soNumero, mem).veredito, "duvidoso");
  m.morre(C);
  igual("morto só fora da tabela e sem responder", v(provar(m, soNumero, mem)), "morto");
});

/* ══════════════ A FUNÇÃO (POSIX) ══════════════ */

caso(12, "POSIX: o principal vira zumbi do pai parado", function () {
  var m = new Mundo("linux"), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  igual("vivo", v(provar(m, c, mem)), "vivo");
  m.procs[C].estado = "Z";
  igual("zumbi é morto: a espera termina", v(provar(m, c, mem)), "morto");
});

caso(36, "POSIX: o grupo \"existe\" e a leitura não mostra ninguém dele", function () {
  var m = new Mundo("linux"), mem = {};
  m.grupos[C] = "ok";
  igual("não é \"só zumbis\"", v(provar(m, { pid: C, criadoEm: 100, exe: EXE, base: BASE }, mem)), "duvidoso/grupo-sem-membros");
});

caso(37, "POSIX: o estado de um membro ilegível por erro que não é \"não existe\"", function () {
  var m = new Mundo("linux"), mem = {};
  m.tabelaFalha = true;
  igual("na função: leitura que não veio", v(provar(m, { pid: C, criadoEm: 100, exe: EXE, base: BASE }, mem)), "duvidoso/sem-tabela");
  /* e no leitor de verdade do Linux, com um /proc de mentira */
  var stat = function (pid) { return pid + " (node) S 1 " + pid + " 0 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 5000 0 0"; };
  function leitorCom(erroDo7) {
    return Prova().criarLeitor("linux", {
      readFileSync: function (arq) {
        if (arq === "/proc/stat") return "cpu 0\nbtime 1700000000\n";
        if (arq === "/proc/uptime") return "100.00 0\n";
        var n = /^\/proc\/(\d+)\/stat$/.exec(arq);
        if (n && Number(n[1]) === 7 && erroDo7) { var e = new Error("x"); e.code = erroDo7; throw e; }
        if (n) return stat(Number(n[1]));
        throw new Error("arquivo inesperado: " + arq);
      },
      readdirSync: function () { return ["1", "7", String(process.pid), "self", "net"]; },
      readlinkSync: function () { return EXE; },
      realpathSync: function (x) { return x; }
    });
  }
  igual("EACCES num processo: a tabela não vale", leitorCom("EACCES").tabela(), null);
  igual("ENOENT: só saiu no meio da leitura", leitorCom("ENOENT").tabela().map(function (l) { return l.pid; }), [1, process.pid]);
  igual("a hora de início são os tiques do stat, em µs, SEM somar o btime (que muda com o relógio)", leitorCom(null).tabela()[0].criadoEm, 5000 * 10000);
});

caso(38, "macOS: o líder zumbi lido como outro programa", function () {
  var m = new Mundo("darwin"), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 }), registros = [];
  m.nasce({ pid: F1, pai: 1, grupo: C, criadoEm: 200 });
  provar(m, c, mem);
  m.procs[C].estado = "Z"; m.procs[C].exe = "<defunct>";
  var r = provar(m, c, mem, { registrar: function (codigo) { registros.push(codigo); } });
  igual("morto por ser zumbi, não por ser \"outro programa\"", [estados(r)[C], registros.indexOf("PID_REAPROVEITADO")], ["morto/zumbi", -1]);
  igual("e a prova do grupo segue: o membro vivo segura", [v(r), estados(r)[F1]], ["vivo", "vivo"]);
  /* a linha do ps, lida de verdade */
  var l = Prova().linhaDoPs("  412     1   412 Z    Wed Nov 25 03:30:00 2026 <defunct>");
  igual("o ps de um zumbi", [l.pid, l.pai, l.grupo, l.estado.charAt(0), l.criadoEm > 0], [412, 1, 412, "Z", true]);
});

caso(39, "POSIX: um segundo depois do SIGKILL com alguém vivo", function () {
  var m = new Mundo("linux"), mem = {}, c = m.nasce({ pid: C, criadoEm: 100 });
  m.aoEncerrar = function () { /* aceito, e o grupo segue respondendo */ };
  var r = Encerrar()(c, { memoria: mem, leitor: m.leitor, tetoMs: 5000 });
  igual("nunca por prazo", v(r), "duvidoso/teto");
  verdade("pediu mais de uma vez", m.pedidos.length > 1);
});

/* ══════════════ UM PROCESSO SÓ (o dono do lock) ══════════════ */

caso(40, "a pergunta \"vive?\" falha por erro que não é \"não existe\"", function () {
  ["EPERM", "EINVAL", "ENOMEM"].forEach(function (erro) {
    var m = new Mundo();
    m.sinais[C] = erro;
    var r = Prova().provarQueMorreu({ pid: C }, { arvore: false, leitor: m.leitor });
    igual(erro + " num processo só", v(r), "duvidoso/sinal-" + erro);
    igual(erro + " na árvore", v(provar(m, { pid: C, criadoEm: 100, exe: EXE, base: BASE }, {})), "duvidoso/sinal-" + erro);
  });
});

caso(50, "o dono do lock não responde e a tabela não vem", function () {
  var m = new Mundo(); m.tabelaFalha = true;
  igual("morto pelo sinal 0", v(Prova().provarQueMorreu({ pid: MORTO }, { arvore: false, leitor: m.leitor })), "morto/nao-existe");
  igual("sem ler a tabela", m.leituras + m.leiturasDeUm, 0);
  var T = comTrava(m);
  gravarLock({ pid: MORTO, dono: "esteira", em: Date.now() });
  igual("a busca seguinte entra", T.tomar("esteira"), true);
});

caso(51, "dono só com o número, respondendo", function () {
  var m = new Mundo(); m.nasce({ pid: ESTEIRA, criadoEm: 100 });
  igual("duvidoso, nunca vivo conferido", v(Prova().provarQueMorreu({ pid: ESTEIRA }, { arvore: false, leitor: m.leitor })), "duvidoso/identidade-incompleta");
  var T = comTrava(m), agora = m.ms;
  gravarLock({ pid: ESTEIRA, dono: "esteira", em: agora });
  igual("ocupada", [T.ocupada() !== null, T.tomar("outra", agora + 60000)], [true, false]);
  igual("zero pedidos e zero leituras", [m.pedidos, m.leituras], [[], 0]);
  igual("depois do prazo, livre", T.tomar("outra", agora + 46 * 60000), true);
  verdade("e o prazo deixa a linha no registro, com quem ainda respondia", /LIBERADA_POR_PRAZO/.test(lerLog()) && lerLog().indexOf(String(ESTEIRA)) >= 0);
});

/* ══════════════ A TRAVA ══════════════ */

caso(1, "passagem e encerramento negados; a esteira sai", function () {
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  gravarLock(lockMeu(comVisao(c)));
  m.aoEncerrar = function () { throw new Error("negado"); };
  var desfaz = negarArquivo(SO_O_LOCK, ["renameSync"]), r;
  comAvisos(function () { try { r = T.encerrarDono("refino de visão"); } finally { desfaz(); } });
  igual("não passou nem encerrou", r, "nao-encerrou");
  donoSaiu();
  igual("presa depois da saída do dono", [T.ocupada() !== null, T.tomar("outra")], [true, false]);
});

caso(2, "anotação e encerramento negados", function () {
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  gravarLock(lockMeu());
  var voltas = 0, vistos = [];
  m.aoEncerrar = function (pid) { if (voltas < 6) throw new Error("negado"); m.morre(pid); };
  m.aoEsperar = function () {
    voltas++;
    /* caso 3: outra busca tenta entrar no meio da espera, sem depender de batida nenhuma */
    if (voltas === 3) vistos.push(T.ocupada() !== null, T.tomar("outra"), T.lerPidVisao().pid);
  };
  var desfaz = negarArquivo(LOCK_E_RESERVA), r;
  comAvisos(function () { try { r = T.anotarVisaoOuEncerrar(c, true); } finally { desfaz(); } });
  verdade("a coleta não devolveu enquanto a conferência vivia", voltas >= 6);
  igual("no meio da espera: ocupada, a outra busca é recusada, e não há conferência anotada", vistos, [true, false, null]);
  igual("só devolve com ela provada morta", r, "encerrou");
});

caso(3, "outra busca tenta entrar antes da batida seguinte", function () {
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: ESTEIRA, criadoEm: 100 });
  gravarLock({ pid: ESTEIRA, dono: "esteira", em: Date.now() });
  igual("recusada na hora", T.tomar("outra"), false);
  igual("e o lock é o mesmo", lerLock().pid, ESTEIRA);
});

caso(6, "a anotação volta a gravar com o principal morto e o filho vivo", function () {
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  m.nasce({ pid: F1, pai: C, criadoEm: 200 });
  gravarLock(lockMeu());
  var voltas = 0, desfaz = negarArquivo(LOCK_E_RESERVA), r;
  m.aoEncerrar = function (pid) { if (pid === C || voltas >= 5) m.morre(pid); else throw new Error("negado"); };
  m.aoEsperar = function () { voltas++; if (voltas === 1) desfaz(); };
  comAvisos(function () { try { r = T.anotarVisaoOuEncerrar(c, true); } finally { desfaz(); } });
  igual("não anotou o número morto", [lerLock().pidVisao, lerReserva()], [undefined, null]);
  igual("e só devolveu com o filho também morto", [r, voltas >= 5], ["encerrou", true]);
  /* o mesmo, com o principal morrendo SOZINHO (todo pedido a ele foi negado):
     nenhum pedido aceito, a gravação de volta, e ainda assim não se anota o morto */
  var m2 = new Mundo(), T2 = comTrava(m2), c2 = m2.nasce({ pid: C, criadoEm: 100 });
  m2.nasce({ pid: F1, pai: C, criadoEm: 200 });
  gravarLock(lockMeu());
  var voltas2 = 0, desfaz2 = negarArquivo(LOCK_E_RESERVA), r2;
  m2.aoEncerrar = function (pid) { if (pid === F1 && voltas2 >= 5) m2.morre(pid); else throw new Error("negado"); };
  m2.aoEsperar = function () { voltas2++; if (voltas2 === 1) { m2.morre(C); desfaz2(); } };
  comAvisos(function () { try { r2 = T2.anotarVisaoOuEncerrar(c2, true); } finally { desfaz2(); } });
  igual("principal morto sozinho, filho vivo: não anota, e espera o filho", [lerLock().pidVisao, lerReserva(), r2, voltas2 >= 5], [undefined, null, "terminou-sozinha", true]);
});

caso(8, "sem tabela, e a reserva também não grava: o dono segura a vez", function () {
  /* o principal já caiu (não responde) e um filho dele segue vivo, sem a tabela para dizer */
  var m = new Mundo(), T = comTrava(m), c = { pid: C, criadoEm: 100, exe: EXE, base: BASE };
  m.nasce({ pid: F1, pai: C, criadoEm: 200 });
  gravarLock(lockMeu(comVisao(c)));
  m.tabelaFalha = true;
  var voltas = 0, noMeio = null, desfaz = negarArquivo(LOCK_E_RESERVA, ["renameSync", "writeFileSync"]), r;
  m.aoEsperar = function () {
    voltas++;
    if (voltas === 8) { noMeio = [T.ocupada() !== null, lerReserva()]; m.morre(F1); m.tabelaFalha = false; }
  };
  comAvisos(function () { try { r = T.encerrarDono("refino de visão"); } finally { desfaz(); } });
  igual("segurou a vez: no meio, ocupada e sem reserva", noMeio, [true, null]);
  igual("ninguém foi encerrado", m.pedidos, []);
  igual("e só soltou com a prova", [r, fs.existsSync(LOCK)], ["sem-visao", false]);
});

caso(9, "a reserva antiga some quando a nova falha", function () {
  var m = new Mundo(), T = comTrava(m);
  gravarLock(lockMeu());
  gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: process.pid, em: Date.now() });
  var desfaz = negarArquivo(SO_A_RESERVA, ["renameSync", "writeFileSync"]), gravou;
  try { gravou = T._internos.gravarReserva({ pid: F1, criadoEm: 200, exe: EXE, base: BASE }, process.pid, []); } finally { desfaz(); }
  igual("a nova não gravou e a antiga continua lá", [gravou, (lerReserva() || {}).pid], [false, C]);
});

caso(13, "o reuso do número anotado segura a trava", function () {
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: C, criadoEm: 3000, exe: "/sim/outro" });       /* o número hoje é de outro programa */
  var lock = Object.assign({ pid: MORTO, dono: "esteira", em: m.ms }, comVisao({ pid: C, criadoEm: 100, exe: EXE, base: BASE }));
  gravarLock(lock);
  igual("a tela: ocupada, sem ler a tabela", [T.ocupada() !== null, m.leituras, m.leiturasDeUm], [true, 0, 0]);
  igual("o clique confere e libera", [T.ocupadaConferida(), fs.existsSync(LOCK)], [null, false]);
  gravarLock(lock);
  igual("e o tomar() confere e toma", [T.tomar("esteira"), lerLock().pid], [true, process.pid]);
});

caso(14, "reserva ilegível", function () {
  var m = new Mundo(), T = comTrava(m);
  gravarLock({ pid: MORTO, dono: "esteira", em: m.ms });
  fs.writeFileSync(RESERVA, "{ pela metade", "utf8");
  igual("ocupada, e a busca seguinte é recusada", [T.ocupada() !== null, T.tomar("outra")], [true, false]);
  igual("mas só pelo prazo do lock", T.tomar("outra", m.ms + 46 * 60000), true);
});

caso(15, "\"encerrou\" dito sem ter encerrado", function () {
  function rodar(preparar) {
    var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
    gravarLock(lockMeu());
    var desfaz = negarArquivo(LOCK_E_RESERVA), r;
    preparar(m);
    comAvisos(function () { try { r = T.anotarVisaoOuEncerrar(c, true); } finally { desfaz(); } });
    return [r, m.pedidos.length > 0];
  }
  igual("terminou sozinha", rodar(function (m) { m.morre(C); }), ["terminou-sozinha", false]);
  igual("o número é de outro programa", rodar(function (m) { m.morre(C); m.nasce({ pid: C, criadoEm: 900, exe: "/sim/outro" }); }), ["terminou-sozinha", false]);
  igual("foi encerrada de verdade", rodar(function () {}), ["encerrou", true]);
  var coleta = fonte("scripts/coleta.js");
  verdade("a coleta distingue as duas no registro", /terminou-sozinha/.test(coleta) && /anotacao === "encerrou"/.test(coleta));
});

caso(17, "a leitura do lock é negada por um instante ao anotar", function () {
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  gravarLock(lockMeu());
  /* no caso de verdade eram ~150 ms; aqui, as 50 primeiras leituras (a espera
     entre elas não corre com o leitor simulado) */
  var real = fs.readFileSync, negadas = 0;
  fs.readFileSync = function (arq) {
    if (arq === LOCK && negadas++ < 50) { var e = new Error("ocupado"); e.code = "EBUSY"; throw e; }
    return real.apply(fs, arguments);
  };
  var r;
  try { r = T.anotarVisaoOuEncerrar(c, true); } finally { fs.readFileSync = real; }
  igual("anotou, com a identidade inteira, e ninguém foi encerrado", [r, lerLock().visao, m.pedidos], ["anotou", c, []]);
});

caso(18, "filhos encerrados e o principal anotado depois", function () {
  /* (a) o sistema NEGA o pedido ao principal: os filhos não recebem pedido, e
     quando a gravação volta a conferência é anotada inteira */
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  m.nasce({ pid: F1, pai: C, criadoEm: 200 });
  gravarLock(lockMeu());
  var voltas = 0, desfaz = negarArquivo(LOCK_E_RESERVA), r;
  m.aoEncerrar = function () { throw new Error("negado"); };
  m.aoEsperar = function () { voltas++; if (voltas === 3) desfaz(); };
  comAvisos(function () { try { r = T.anotarVisaoOuEncerrar(c, true); } finally { desfaz(); } });
  igual("principal negado: nenhum pedido chega ao filho", m.pedidos.indexOf(F1), -1);
  igual("a gravação volta: anota a conferência, que segue inteira", [r, lerLock().pidVisao, !!m.procs[C], !!m.procs[F1]], ["anotou", C, true, true]);
  /* (b) o sistema ACEITA o pedido ao principal (que demora a morrer) e
     encerra o filho: mesmo com a gravação de volta, não anota mais */
  var m1 = new Mundo(), T1 = comTrava(m1), c1 = m1.nasce({ pid: C, criadoEm: 100 });
  m1.nasce({ pid: F1, pai: C, criadoEm: 200 });
  gravarLock(lockMeu());
  var voltas1 = 0, desfaz1 = negarArquivo(LOCK_E_RESERVA), anotadoNoMeio = "nada", r1;
  m1.aoEncerrar = function (pid) { if (pid === F1 || voltas1 >= 6) m1.morre(pid); /* senão: aceito, e ele segue */ };
  m1.aoEsperar = function () {
    voltas1++;
    if (voltas1 === 1) desfaz1();
    if (voltas1 === 4) anotadoNoMeio = [lerLock().pidVisao, lerReserva(), !!m1.procs[C], !!m1.procs[F1]];
  };
  comAvisos(function () { try { r1 = T1.anotarVisaoOuEncerrar(c1, true); } finally { desfaz1(); } });
  igual("com pedido aceito e o filho encerrado, o principal vivo não é anotado", anotadoNoMeio, [undefined, null, true, false]);
  igual("termina encerrando", r1, "encerrou");
  /* e a leitura que começou antes do pedido não serve de prova */
  var m2 = new Mundo(), mem = {}, c2 = m2.nasce({ pid: C, criadoEm: 100 });
  m2.aoEncerrar = function () {};
  umaVolta(m2, c2, mem);
  m2.us -= 500;        /* a leitura seguinte "começa" antes do pedido */
  igual("leitura não posterior ao pedido", v(provar(m2, c2, mem)), "duvidoso/encerramento-pedido");
});

caso(19, "o aviso promete \"a trava continua valendo\" sem valer", function () {
  /* com a reserva gravada: promete, e vale */
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  gravarLock(lockMeu(comVisao(c)));
  m.aoEncerrar = function () { throw new Error("negado"); };
  var desfaz = negarArquivo(SO_O_LOCK, ["renameSync"]), aviso;
  aviso = comAvisos(function () { try { T.encerrarDono("refino de visão"); } finally { desfaz(); } });
  donoSaiu();
  igual("promete e cumpre", [/continua valendo/.test(aviso), T.ocupada() !== null], [true, true]);
  /* sem conseguir gravar nada, e saindo pelo prazo: não promete */
  var m2 = new Mundo(), T2 = comTrava(m2), c2 = { pid: C, criadoEm: 100, exe: EXE, base: BASE };      /* o principal já não responde */
  gravarLock(lockMeu(comVisao(c2)));
  m2.tabelaFalha = true;
  var desfaz2 = negarArquivo(LOCK_E_RESERVA, ["renameSync", "writeFileSync"]);
  var aviso2 = comAvisos(function () { try { T2.encerrarDono("refino de visão"); } finally { desfaz2(); } });
  igual("não promete o que não confirmou", [/continua valendo/.test(aviso2), /N[ãa]o consegui confirmar/.test(aviso2)], [false, true]);
});

caso(33, "a conferência se encerra sozinha (outra busca) sem a tabela", function () {
  limparTrava();
  var corpo = "m.nasce({pid:" + ESTEIRA + ",criadoEm:100});m.nasce({pid:" + OUTRA + ",criadoEm:200});" +
    "fs.mkdirSync(require('path').dirname(LOCK),{recursive:true});" +
    "fs.writeFileSync(LOCK,JSON.stringify({pid:" + ESTEIRA + ",dono:'esteira',em:Date.now()}));" +
    "extra.posse=T.tomarParaConferir();" +
    "m.nasce({pid:" + F1 + ",pai:process.pid,criadoEm:900});m.tabelaFalha=true;" +
    "fs.writeFileSync(LOCK,JSON.stringify({pid:" + OUTRA + ",dono:'esteira',em:Date.now()}));" +
    "setTimeout(function(){process.exit(0);},4000);";
  var o = emOutroProcesso(corpo, { JOOM_TRAVA_DA_ESTEIRA: String(ESTEIRA), JOOM_TRAVA_BATIMENTO_MS: "40" });
  var r = lerReserva();
  igual("encerrou a si mesma sem encerrar ninguém", [o.codigo, o.pedidos], [1, []]);
  verdade("e deixou anotado ao lado do lock que não confirmou os filhos (" + JSON.stringify(r) + ")",
    !!r && r.de === OUTRA && JSON.stringify(r).indexOf("sem-tabela") >= 0);
});

caso(34, "a lista nunca vem, e a conferência terminou bem", function () {
  /* quem escreve o atestado: a conferência, ao soltar uma trava que ainda é da esteira */
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: ESTEIRA, criadoEm: 100 });
  gravarLock(Object.assign({ pid: ESTEIRA, dono: "esteira", em: m.ms }, comVisao({ pid: process.pid, criadoEm: 500, exe: EXE, base: BASE })));
  igual("a conferência não solta a trava da esteira", T.soltar(), false);
  var at = lerReserva() || {};
  igual("mas deixa o atestado, com a identidade dela", [at.fim, at.pid, at.criadoEm, at.de], ["limpo", process.pid, 500, ESTEIRA]);
  /* quem lê: a saída da esteira, numa máquina onde a tabela não vem */
  var m2 = new Mundo(), T2 = comTrava(m2), id = { pid: C, criadoEm: 100, exe: EXE, base: BASE };
  m2.tabelaFalha = true;
  gravarLock(lockMeu(comVisao(id)));
  gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: process.pid, em: m2.ms, fim: "limpo" });
  igual("solta na hora, sem tabela", [T2.encerrarDono("refino de visão"), fs.existsSync(LOCK), m2.leituras], ["sem-visao", false, 0]);
  /* atestado de outra conferência não vale */
  var m3 = new Mundo(), T3 = comTrava(m3);
  m3.tabelaFalha = true; m3.nasce({ pid: C, criadoEm: 100 });
  gravarLock(lockMeu(comVisao(id)));
  gravarReserva({ pid: F1, criadoEm: 100, exe: EXE, base: BASE, de: process.pid, em: m3.ms, fim: "limpo" });
  var r3;
  comAvisos(function () { r3 = T3.passarParaVisao("refino de visão"); });
  igual("identidade diferente: o atestado não solta", r3, "sem-confirmar");
});

caso(41, "a anotação fica ilegível depois da decisão de soltar", function () {
  var m = new Mundo(), T = comTrava(m);
  gravarLock(lockMeu());
  var real = fs.readFileSync, leituras = 0, r;
  fs.readFileSync = function (arq) {
    if (arq === LOCK && ++leituras > 1) { var e = new Error("ocupado"); e.code = "EBUSY"; throw e; }
    return real.apply(fs, arguments);
  };
  comAvisos(function () { try { r = T.encerrarDono("refino de visão"); } finally { fs.readFileSync = real; } });
  igual("não solta o que não conseguiu reler", [r, fs.existsSync(LOCK)], ["ilegivel", true]);
});

caso(43, "duvidoso anotado faz a tela dizer \"conferência rodando\"", function () {
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: X, pai: C, criadoEm: 1500, exe: "/sim/qualquer" });
  var lock = { pid: MORTO, dono: "esteira", em: m.ms };
  gravarLock(lock);
  gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: MORTO, em: m.ms,
    processos: [{ pid: X, criadoEm: 1500, exe: "/sim/qualquer", base: BASE, papel: "filho", estado: "duvidoso", motivo: "nascido-na-janela", incerto: "nascido-na-janela" }] });
  igual("não é \"conferência rodando\", mas segue ocupada", [T.soAConferenciaTrabalha(lerLock()), T.ocupada() !== null], [false, true]);
  /* e a tela diz que está presa pela dúvida, não que a parte síncrona roda
     (revisão de 10/12/2026) */
  igual("presa pela dúvida", T.presaPelaDuvida(lerLock()), true);
  var servidor = fonte("server.js"), tela = fonte("app.js");
  verdade("o server.js responde \"sem-confirmar\" pela trava", /presaPelaDuvida\(dona\)/.test(servidor) && /situacao: "sem-confirmar"/.test(servidor));
  verdade("e o painel tem frase para isso", /conferencia === "sem-confirmar"/.test(tela));
  /* a esteira viva, ou a conferência viva e conferida, não é dúvida */
  var m2 = new Mundo(), T2 = comTrava(m2), c2 = m2.nasce({ pid: C, criadoEm: 100 });
  m2.nasce({ pid: ESTEIRA, criadoEm: 50 });
  gravarLock({ pid: ESTEIRA, dono: "esteira", em: m2.ms });
  igual("esteira viva: não é dúvida", T2.presaPelaDuvida(lerLock()), false);
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: m2.ms }, comVisao(c2)));
  igual("conferência viva e conferida: não é dúvida", T2.presaPelaDuvida(lerLock()), false);
});

caso("43b", "filho conferido da conferência segue vivo com o principal morto", function () {
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: F1, pai: C, criadoEm: 200 });
  gravarLock({ pid: MORTO, dono: "esteira", em: m.ms });
  gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: MORTO, em: m.ms,
    processos: [{ pid: F1, criadoEm: 200, exe: EXE, base: BASE, papel: "filho", estado: "vivo", motivo: null }] });
  igual("a tela diz \"rodando\"", T.soAConferenciaTrabalha(lerLock()), true);
});

caso(44, "dono morto, conferência viva, tela", function () {
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: m.ms }, comVisao(c)));
  igual("rodando", [T.ocupada() !== null, T.soAConferenciaTrabalha(lerLock())], [true, true]);
  var servidor = fonte("server.js");
  verdade("o server.js pergunta à trava, não só ao rótulo", /soAConferenciaTrabalha\(/.test(servidor));
});

caso("E1", "com o número reaproveitado, a tela diz \"rodando\" até alguém pedir uma busca", function () {
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: C, criadoEm: 3000, exe: "/sim/outro" });
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: m.ms }, comVisao({ pid: C, criadoEm: 100, exe: EXE, base: BASE })));
  igual("limite declarado: a tela não lê a tabela e vai pelo número", [T.soAConferenciaTrabalha(lerLock()), m.leituras], [true, 0]);
  igual("o pedido de busca confere e libera", [T.ocupadaConferida(), T.ocupada()], [null, null]);
});

caso("E2", "a rota do clique e o vigia conferem a identidade antes de recusar", function () {
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: m.ms }, comVisao(c)));
  igual("conferência viva e conferida: recusa", T.ocupadaConferida() !== null, true);
  var antes = m.leituras;
  T.ocupadaConferida(); T.ocupadaConferida();
  igual("o veredito fica guardado por 30 s: nenhuma leitura a mais", m.leituras - antes, 0);
  m.ms += 31000; T.ocupadaConferida();
  igual("depois disso, confere de novo", m.leituras - antes, 1);
  var vigia = fonte("scripts/vigia.js");
  var servidor = fonte("server.js");
  verdade("o vigia confere antes de disparar", /Trava\.ocupadaConferida\(\)/.test(vigia));
  verdade("a rota do clique também", /ocupadaConferida\(\)/.test(servidor));
});

caso("E3", "o texto não manda apagar o arquivo nem rodar comando", function () {
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: ESTEIRA, criadoEm: 100 });
  gravarLock({ pid: ESTEIRA, dono: "esteira", em: m.ms });
  var msg = T.mensagem();
  igual("a mensagem de quem esbarra na trava: sem \"apague\", sem comando, com o prazo", [/apague/i.test(msg), /npm run|destravar/i.test(msg), /em at[ée] \d+ min/.test(msg)], [false, false, true]);
  fs.writeFileSync(LOCK, "{ pela metade", "utf8");
  var msg2 = T.mensagem();
  igual("e a do lock ilegível", [/apague/i.test(msg2), /npm run|destravar/i.test(msg2)], [false, false]);
  var fontes = ["nucleo/trava.js", "nucleo/encerrar-grupo.js"].map(function (f) { return fonte(f).replace(/\/\*[\s\S]*?\*\//g, ""); });
  igual("nenhum texto do núcleo manda apagar o lock", /apague /i.test(fontes.join("\n")), false);
  /* o comando de destravar saiu deste PR (vai para PR próprio): nada aponta para ele */
  var pacote = JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8"));
  igual("não há atalho nem script de destravar, nem o diagnóstico dele na trava",
    [pacote.scripts.destravar, fs.existsSync(path.join(RAIZ, "scripts", "destravar-busca.js")), typeof T.estadoDaPresa, typeof T.liberarPresa], [undefined, false, "undefined", "undefined"]);
  /* fora da função ninguém encerra nem pergunta ao sistema por conta própria */
  igual("o núcleo da trava não tem process.kill, taskkill nem tasklist", /process\.kill|taskkill|tasklist|SIGKILL/.test(fontes.join("\n")), false);
});

/* Laço sem saída vira estouro, não teste pendurado: a versão sem teto rodava para sempre. */
function comLimiteDeVoltas(m, maximo, depois) {
  var voltas = 0;
  m.aoEsperar = function (ms) {
    voltas++;
    if (depois) depois(voltas, ms);
    if (voltas > maximo) throw new Error("o laço não saiu em " + maximo + " voltas (" + Math.round((m.ms - inicio) / 60000) + " min simulados)");
  };
  var inicio = m.ms;
  return function () { return voltas; };
}

caso(82, "anotação negada uma vez numa máquina sem a lista de processos: a coleta sai pelo prazo", function () {
  /* a revisão de 10/12/2026: a anotação foi negada por ~1 s (antivírus) numa
     máquina em que o sistema não devolve a lista. Sem teto, a coleta ficava
     no laço e renovava a trava da esteira para sempre */
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  gravarLock(lockMeu());
  m.tabelaFalha = true;
  var t0 = m.ms, desfaz = negarArquivo(LOCK_E_RESERVA), r;
  comLimiteDeVoltas(m, 3000, function (voltas) { if (voltas === 1) desfaz(); });
  var aviso = comAvisos(function () { try { r = T.anotarVisaoOuEncerrar(c, true); } finally { desfaz(); } });
  igual("devolveu pelo prazo", r, "prazo");
  /* o aviso de sem lista sai também na tela (as últimas linhas da tarefa): sem comando */
  igual("o aviso diz o que houve, sem mandar rodar comando", [/não respondeu quais programas estão abertos/.test(aviso), /rode:|powershell|ps -ax/i.test(aviso)], [true, false]);
  verdade("só depois do prazo de uma trava inteira", m.ms - t0 >= 45 * 60000);
  verdade("e não muito depois dele", m.ms - t0 < 50 * 60000);
  verdade("e a saída por prazo ficou escrita, com a conferência na conta", /LIBERADA_POR_PRAZO/.test(lerLog()) && lerLog().indexOf(String(C)) >= 0);
  igual("ninguém foi encerrado", m.pedidos, []);
});

caso(83, "identidade que veio incompleta é relida: a anotação passa quando o disco volta", function () {
  /* a leitura da identidade falhou uma vez logo depois do spawn; a lista de
     processos funciona. Sem reler, o principal era "duvidoso" para sempre */
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  gravarLock(lockMeu());
  var incompleta = { pid: C, criadoEm: null, exe: null, base: BASE };
  /* o disco volta primeiro; a leitura da identidade, só na volta seguinte */
  var desfaz = negarArquivo(LOCK_E_RESERVA), r;
  var voltas = comLimiteDeVoltas(m, 3000, function (v) { if (v === 1) desfaz(); });
  var completar = function () { return voltas() < 2 ? incompleta : Prova().identidadeDe(C, 1, 0, { leitor: m.leitor }); };
  comAvisos(function () { try { r = T.anotarVisaoOuEncerrar(incompleta, true, completar); } finally { desfaz(); } });
  igual("anotou, com a identidade conferida", [r, lerLock().pidVisao, (lerLock().visao || {}).criadoEm], ["anotou", C, c.criadoEm]);
  igual("ninguém foi encerrado", m.pedidos, []);
  /* e o disparo de verdade passa a releitura */
  verdade("o disparar-conferencia passa a releitura da identidade", /anotarVisaoOuEncerrar\(quem, !!donoDaTrava, completar\)/.test(fonte("nucleo/disparar-conferencia.js")));
});

caso(84, "a rota do clique com o sistema lento: a demora volta no máximo a cada 5 min", function () {
  /* a revisão de 10/12/2026: a conferência roda dentro da rota HTTP, síncrona,
     com teto de 20 s; o painel congelava a cada clique fora dos 30 s */
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: m.ms }, comVisao(c)));
  m.custoLeituraMs = 20000;
  igual("conferência viva e conferida: recusa", T.ocupadaConferida() !== null, true);
  var antes = m.leituras;
  m.ms += 60000; T.ocupadaConferida();
  m.ms += 3 * 60000; T.ocupadaConferida();
  igual("lenta: o veredito fica guardado, nenhuma leitura a mais em 4 min", m.leituras - antes, 0);
  m.ms += 2 * 60000; T.ocupadaConferida();
  igual("passados os 5 min, confere de novo", m.leituras - antes, 1);
});

caso(85, "corrida no tomar(): outra busca troca o lock durante a prova de morte", function () {
  /* revisão de 10/12/2026 (b2cdc32): a prova lê a tabela (segundos, no
     Windows) entre ler o lock velho e apagá-lo. Se outra busca limpou e
     criou o dela nesse meio, o unlink às cegas apagava o lock novo e as
     duas buscas seguiam donas */
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: C, criadoEm: 3000, exe: "/sim/outro" });         /* o número da conferência é de outro programa */
  m.nasce({ pid: OUTRA, criadoEm: 200 });
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: m.ms }, comVisao({ pid: C, criadoEm: 100, exe: EXE, base: BASE })));
  var entrou = false;
  m.antesDaTabela = function () { if (!entrou) { entrou = true; gravarLock({ pid: OUTRA, dono: "a outra busca", em: m.ms }); } };
  var tomou = T.tomar("esteira");
  igual("perdeu a corrida: recusa, e o lock da outra busca fica intacto", [tomou, (lerLock() || {}).pid], [false, OUTRA]);
  /* sem ninguém trocar no meio, o lock velho provado morto é limpo e tomado */
  var m2 = new Mundo(), T2 = comTrava(m2);
  m2.nasce({ pid: C, criadoEm: 3000, exe: "/sim/outro" });
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: m2.ms }, comVisao({ pid: C, criadoEm: 100, exe: EXE, base: BASE })));
  igual("sem corrida, toma", [T2.tomar("esteira"), (lerLock() || {}).pid], [true, process.pid]);
});

caso("E4", "segurar a vez sai pelo prazo deixando a linha LIBERADA_POR_PRAZO", function () {
  var m = new Mundo(), T = comTrava(m), c = { pid: C, criadoEm: 100, exe: EXE, base: BASE };      /* o principal já não responde */
  gravarLock(lockMeu(comVisao(c)));
  m.tabelaFalha = true;
  var t0 = m.ms, desfaz = negarArquivo(LOCK_E_RESERVA, ["renameSync", "writeFileSync"]), r;
  comAvisos(function () { try { r = T.encerrarDono("refino de visão"); } finally { desfaz(); } });
  igual("saiu sem soltar", [r, fs.existsSync(LOCK)], ["sem-confirmar", true]);
  verdade("só depois do prazo de uma trava inteira", m.ms - t0 >= 45 * 60000);
  verdade("e a saída por prazo ficou escrita, com quem ainda estava na conta", /LIBERADA_POR_PRAZO/.test(lerLog()) && lerLog().indexOf(String(C)) >= 0);
  igual("ninguém foi encerrado", m.pedidos, []);
});


caso(49, "a ligação real da coleta", function () {
  /* o trecho que a coleta executa mora no nucleo/disparar-conferencia.js (a
     coleta em si carrega o navegador, que o CI destes casos não instala) */
  var Coleta = { dispararConferencia: require("../nucleo/disparar-conferencia.js") };
  var textoDaColeta = fonte("scripts/coleta.js");
  verdade("a coleta dispara a conferência por esse trecho, e só por ele",
    /require\("\.\.\/nucleo\/disparar-conferencia\.js"\)/.test(textoDaColeta) && /dispararConferencia\(script, idsVisao\)/.test(textoDaColeta) &&
    !/cp\.spawn\([^)]*\[path\.join\(__dirname, script\)\]/.test(textoDaColeta) && !/anotarVisao\(/.test(textoDaColeta));
  var m = new Mundo(), anotado = null, FILHO = 9000200;
  var spawn = function () { m.us += 50; m.nasce({ pid: FILHO, pai: process.pid }); return { pid: FILHO, unref: function () {} }; };
  var r = Coleta.dispararConferencia("conferir-ficha.js", ["MLB1"], {
    spawn: spawn, leitor: m.leitor,
    Trava: { pidDoDono: function () { return ESTEIRA; }, anotarVisaoOuEncerrar: function (id, havia) { anotado = [id, havia]; return "anotou"; } }
  });
  igual("a identidade passada é a lida ao nascer", anotado, [{ pid: FILHO, criadoEm: m.procs[FILHO].criadoEm, exe: EXE, base: BASE }, true]);
  igual("e o resultado da anotação volta", r.anotacao, "anotou");
  /* quem não é filho desta coleta, ou não é o programa desta instalação, fica incompleto */
  igual("pai diferente", Prova().identidadeDe(FILHO, 12345, 0, { leitor: m.leitor }), { pid: FILHO, criadoEm: null, exe: null, base: BASE });
  m.nasce({ pid: FILHO + 1, pai: process.pid, exe: "/sim/outro" });
  igual("programa diferente", Prova().identidadeDe(FILHO + 1, process.pid, 0, { leitor: m.leitor }).criadoEm, null);
  igual("nascido antes do disparo", Prova().identidadeDe(FILHO, process.pid, m.us + 1, { leitor: m.leitor }).criadoEm, null);
});

caso(52, "a herdeira encontra o lock com outro dono que responde", function () {
  ["ok", "EPERM"].forEach(function (sinal) {
    limparTrava();
    var corpo = "m.nasce({pid:" + ESTEIRA + ",criadoEm:100});m.nasce({pid:" + OUTRA + ",criadoEm:200});" +
      (sinal === "EPERM" ? "m.sinais[" + OUTRA + "]='EPERM';" : "") +
      "fs.mkdirSync(require('path').dirname(LOCK),{recursive:true});" +
      "fs.writeFileSync(LOCK,JSON.stringify({pid:" + ESTEIRA + ",dono:'esteira',em:Date.now()}));" +
      "extra.posse=T.tomarParaConferir();" +
      "m.nasce({pid:" + F1 + ",pai:process.pid,criadoEm:900});" +
      "fs.writeFileSync(LOCK,JSON.stringify({pid:" + OUTRA + ",dono:'esteira',em:Date.now()}));" +
      "setTimeout(function(){process.exit(0);},4000);";
    var o = emOutroProcesso(corpo, { JOOM_TRAVA_DA_ESTEIRA: String(ESTEIRA), JOOM_TRAVA_BATIMENTO_MS: "40" });
    igual(sinal + ": herdou, viu outra busca e se encerrou, com o filho", [o.extra && o.extra.posse && o.extra.posse.herdada, o.codigo, o.pedidos], [true, 1, [F1]]);
    igual(sinal + ": não assumiu o lock", (lerLock() || {}).pid, OUTRA);
    verdade(sinal + ": e registrou OUTRA_BUSCA", /OUTRA_BUSCA/.test(lerLog()));
  });
});

caso(53, "herdeira anotada, dono morto", function () {
  var m = new Mundo(), T = comTrava(m);
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: m.ms }, comVisao({ pid: process.pid, criadoEm: 500, exe: EXE, base: BASE })));
  var parar = T.manterViva();
  parar();
  igual("assume o lock em nome dela", [lerLock().pid, lerLock().dono], [process.pid, T.DONO_CONFERENCIA]);
  T.soltar();
});

caso(54, "a lista nunca vem e a conferência está viva na saída da esteira", function () {
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 });
  m.tabelaFalha = true;
  gravarLock(lockMeu(comVisao(c)));
  var r;
  comAvisos(function () { r = T.passarParaVisao("refino de visão"); });
  igual("ninguém é encerrado, e a resposta é \"sem confirmar\"", [r, m.pedidos], ["sem-confirmar", []]);
  donoSaiu();
  igual("o lock fica com a conferência anotada: ocupada", [T.ocupada() !== null, lerLock().pidVisao], [true, C]);
});

/* ══════════════ o leitor do Windows, lido de verdade ══════════════ */

caso("L1", "a saída do PowerShell: caminho com acento, hora que não cabe num número, saída cortada", function () {
  var saida = "4 0 0 \r\n1234 4 133770000000000000 C:\\Programas\\Ação\\node.exe\r\nFIM\r\n";
  var l = Prova().linhasDoWindows(saida);
  igual("as linhas", l.map(function (x) { return [x.pid, x.pai, x.exe]; }), [[4, 0, null], [1234, 4, "C:\\Programas\\Ação\\node.exe"]]);
  igual("sem hora = 0; com hora, microssegundos exatos", [l[0].criadoEm, l[1].criadoEm], [0, 1732526400000000]);
  igual("sem a marca do fim não é leitura", Prova().linhasDoWindows("1234 4 133770000000000000 x\r\n"), null);
});

/* ══════════════ IDENTIDADE POR PLATAFORMA (rodada 1 do PR #177) ══════════════
   Os casos acima simulam um leitor ideal. Estes exercitam o leitor DE VERDADE
   de cada sistema, com um /proc ou um `ps` de mentira, e a regra única: a hora
   de criação vem de fonte imune a ajuste de relógio, as unidades são
   normalizadas num ponto só, e identidade de outra base é incompleta
   (duvidoso, nunca "morto"). */

var ALVO_REAL = 7;     /* um processo do /proc de mentira */
function procFalso(estado) {
  /* estado = { btime, tiques: { pid: n }, uptime, boot } */
  var L = Prova().criarLeitor("linux", {
    readFileSync: function (arq) {
      if (arq === "/proc/stat") return "cpu 0\nbtime " + estado.btime + "\n";
      if (arq === "/proc/uptime") return estado.uptime.toFixed(2) + " 0\n";
      if (arq === "/proc/sys/kernel/random/boot_id") return estado.boot + "\n";
      var n = /^\/proc\/(\d+)\/stat$/.exec(arq);
      if (n && estado.tiques[n[1]] !== undefined) {
        return n[1] + " (node) S 1 " + n[1] + " 0 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 " + estado.tiques[n[1]] + " 0 0";
      }
      var e = new Error("não existe"); e.code = "ENOENT"; throw e;
    },
    readdirSync: function () { return Object.keys(estado.tiques).concat(["self", "net"]); },
    readlinkSync: function () { return process.execPath; },
    realpathSync: function (x) { return x; }
  });
  /* o alvo é de mentira: o sinal não pode ir para um processo real desta máquina */
  L.sinal0 = function (pid) { return estado.tiques[pid] !== undefined ? "ok" : "ESRCH"; };
  L.sinalGrupo = function (pid) { return estado.tiques[pid] !== undefined ? "ok" : "ESRCH"; };
  L.encerrar = function (pid) { estado.pedidos.push(pid); };
  return L;
}
function estadoLinux() {
  var t = {}; t[1] = 10; t[ALVO_REAL] = 5000; t[process.pid] = 4000;
  return { btime: 1700000000, uptime: 100, boot: "boot-a", tiques: t, pedidos: [] };
}
function identidadeLidaNoLinux(est) {
  var L = procFalso(est), linha = L.processo(ALVO_REAL);
  return { pid: ALVO_REAL, criadoEm: linha.criadoEm, exe: linha.exe, base: L.base };
}

[[55, "para trás", -1], [56, "para frente", 1]].forEach(function (par) {
  caso(par[0], "Linux: o relógio é acertado " + par[1] + " entre duas leituras", function () {
    var est = estadoLinux(), id = identidadeLidaNoLinux(est), mem = {};
    igual("antes do acerto", v(Prova().provarQueMorreu(id, { memoria: mem, leitor: procFalso(est) })), "vivo");
    est.btime += par[2]; est.uptime += 5;
    var r = Encerrar()(id, { memoria: mem, leitor: procFalso(est), voltas: 1, semPedir: true });
    igual("a mesma identidade depois do acerto: vivo, nunca \"número reaproveitado\"", [v(r), estados(r)[ALVO_REAL]], ["vivo", "vivo"]);
    igual("e a hora de criação lida é a mesma", procFalso(est).processo(ALVO_REAL).criadoEm, id.criadoEm);
  });
});

caso(57, "Linux: identidade de outra base (outro boot) ou sem base", function () {
  var est = estadoLinux(), id = identidadeLidaNoLinux(est);
  verdade("a base do Linux leva o boot", /boot-a/.test(String(id.base)));
  est.boot = "boot-b";       /* reiniciou: os tiques recomeçam, e número e tiques se repetem */
  var r = Encerrar()(id, { memoria: {}, leitor: procFalso(est), tetoMs: 2000 });
  igual("mesmo número e mesmos tiques em outro boot: incompleta, nunca morto nem encerrado", [r.veredito, estados(r)[ALVO_REAL], est.pedidos], ["duvidoso", "duvidoso/identidade-incompleta", []]);
  var est2 = estadoLinux(), semBase = { pid: ALVO_REAL, criadoEm: 123, exe: process.execPath };
  igual("sem base, com outra hora: incompleta, não \"hora diferente\"", v(Prova().provarQueMorreu(semBase, { memoria: {}, leitor: procFalso(est2) })), "duvidoso/identidade-incompleta");
  igual("e um processo só, sem base: nunca vivo conferido nem morto", v(Prova().provarQueMorreu(semBase, { arvore: false, leitor: procFalso(est2) })), "duvidoso/identidade-incompleta");
});

caso(58, "Linux: hora de início ausente", function () {
  var est = estadoLinux(), id = identidadeLidaNoLinux(est);
  est.tiques[ALVO_REAL] = 0;
  igual("sem hora é dúvida", v(Prova().provarQueMorreu(id, { memoria: {}, leitor: procFalso(est) })), "duvidoso/sem-hora");
});

function relogioParaTras(plataforma) {
  var m = new Mundo(plataforma), mem = {}, c = m.nasce({ pid: C, criadoEm: 1000000 });
  var f = m.nasce({ pid: F1, pai: C, criadoEm: 2000000, grupo: F1 });
  m.us = 5000000; provar(m, c, mem);
  m.morre(C); m.us = 6000000; provar(m, c, mem);
  /* o relógio volta: o "agora" desta leitura é menor que o da anterior, e
     aparece um programa ligado ao número do nosso, que já morreu */
  m.us = 3000000;
  m.nasce({ pid: X, pai: C, criadoEm: 2500000, exe: "/sim/qualquer", grupo: X });
  m.aoEncerrar = function () { throw new Error("negado"); };
  var r = umaVolta(m, c, mem);
  return [estados(r)[F1], /^duvidoso/.test(String(estados(r)[X])), m.pedidos.indexOf(X), f.criadoEm];
}
function relogioParaFrente(plataforma) {
  var m = new Mundo(plataforma), mem = {}, c = m.nasce({ pid: C, criadoEm: 1000000 });
  m.us = 2000000; provar(m, c, mem);
  m.nasce({ pid: X, pai: C, criadoEm: 3000000, exe: "/sim/qualquer", grupo: X });
  m.morre(C); m.us += 3600 * 1000000;
  var r = umaVolta(m, c, mem);
  return [r.veredito, estados(r)[X], m.pedidos];
}
function outraBase(plataforma) {
  /* a identidade guardada em outra unidade (ms) e sem base; o processo vivo, lido em µs */
  var m = new Mundo(plataforma), semBase = { pid: C, criadoEm: 100, exe: EXE };
  m.nasce({ pid: C, criadoEm: 100000 });
  var r = Encerrar()(semBase, { memoria: {}, leitor: m.leitor, tetoMs: 2000 });
  var outra = Encerrar()({ pid: C, criadoEm: 100000, exe: EXE, base: "outra" }, { memoria: {}, leitor: m.leitor, tetoMs: 2000 });
  return [r.veredito, estados(r)[C], outra.veredito, m.pedidos,
    Prova().pedirEncerramento({ pid: C, criadoEm: 100000, exe: EXE, estado: "vivo" }, { leitor: m.leitor })];
}
var INCOMPLETA = ["duvidoso", "duvidoso/identidade-incompleta", "duvidoso", [], "recusado:identidade-incompleta"];

caso(59, "Windows: o relógio é acertado para trás", function () {
  igual("quem estava vivo segue vivo; o filho novo de um número já morto é dúvida, sem pedido", relogioParaTras("win32"), ["vivo", true, -1, 2000000]);
});
caso(60, "Windows: o relógio é acertado para frente", function () {
  igual("erra para o lado seguro: nascido na janela", relogioParaFrente("win32"), ["duvidoso", "duvidoso/nascido-na-janela", []]);
});
caso(61, "Windows: hora em unidade ou base diferente", function () {
  igual("incompleta: duvidoso, nunca morto por \"hora diferente\"", outraBase("win32"), INCOMPLETA);
});
caso(62, "Windows: hora de criação ausente no leitor de verdade", function () {
  var l = Prova().linhasDoWindows("10 4 0 C:\\x\\node.exe\r\n11 4  \r\nFIM\r\n");
  igual("a linha sem data vira hora 0 (ausente), não uma hora qualquer", l.map(function (x) { return [x.pid, x.criadoEm]; }), [[10, 0]]);
  var m = new Mundo(), c = m.nasce({ pid: C, criadoEm: 100 });
  m.semHora[C] = true;
  igual("e hora ausente é dúvida", v(provar(m, c, {})), "duvidoso/sem-hora");
});

caso(63, "macOS: a hora em segundos e o \"desde\" em milissegundos", function () {
  /* o leitor de verdade do macOS, com um `ps` de mentira: o filho nasce 300 ms
     depois do "desde", no MESMO segundo */
  var segundo = Date.parse("Wed Nov 25 03:30:00 2026");
  var relogio = segundo + 400, FILHO = 4242;
  var L = Prova().criarLeitor("darwin", fs, {
    agoraMs: function () { return relogio; },
    ps: function (args) {
      var linhas = [process.pid + " 1 " + process.pid + " S Wed Nov 25 03:29:00 2026 " + process.execPath,
        FILHO + " " + process.pid + " " + FILHO + " S Wed Nov 25 03:30:00 2026 " + process.execPath];
      if (args.indexOf("-p") >= 0) return linhas.filter(function (l) { return l.indexOf(args[args.indexOf("-p") + 1] + " ") === 0; }).join("\n") + "\n";
      return linhas.join("\n") + "\n";
    }
  });
  L.execPath = process.execPath;
  var desde = L.agora();
  relogio += 300;
  var id = Prova().identidadeDe(FILHO, process.pid, desde, { leitor: L });
  igual("a identidade sai completa", [Prova().identidadeCompleta(id, L), id.criadoEm], [true, segundo * 1000]);
  L.sinal0 = function () { return "ok"; }; L.sinalGrupo = function () { return "ok"; };
  igual("e a conferência é vista viva e conferida", v(Prova().provarQueMorreu(id, { memoria: {}, leitor: L })), "vivo");
  igual("o \"agora\" do leitor tem a resolução da fonte (segundos)", L.agora() % 1000000, 0);
});

caso(64, "macOS: relógio acertado para trás e para frente, com resolução de 1 s", function () {
  igual("para trás", relogioParaTras("darwin"), ["vivo", true, -1, 2000000]);
  igual("para frente", relogioParaFrente("darwin"), ["duvidoso", "duvidoso/nascido-na-janela", []]);
  /* empate no mesmo segundo: não dá para saber se nasceu antes ou depois da leitura */
  var m = new Mundo("darwin"), mem = {}, c = m.nasce({ pid: C, criadoEm: 1000000 });
  m.leitor.resolucao = 1000000;
  m.us = 5000000; provar(m, c, mem);
  m.morre(C); m.nasce({ pid: X, pai: 1, grupo: C, criadoEm: 5000000, exe: "/sim/qualquer" });
  m.us = 9000000;
  var r = provar(m, c, mem);
  igual("nascido no mesmo segundo da última leitura: dúvida, não \"nosso\"", [r.veredito, estados(r)[X]], ["duvidoso", "duvidoso/nascido-na-janela"]);
});

caso(65, "macOS: hora em outra base, e hora ausente", function () {
  igual("outra base", outraBase("darwin"), INCOMPLETA);
  var l = Prova().linhaDoPs("  412     1   412 S    ??? ??? ?? ??:??:?? ???? /usr/bin/node");
  igual("lstart ilegível vira hora 0 (ausente)", l ? l.criadoEm : 0, 0);
});

/* ══════════════ o destravar quando o próprio sistema falha (rodada 1) ══════════════ */

caso(66, "soltar() que não apagou o lock não diz que soltou", function () {
  var m2 = new Mundo(), T2 = comTrava(m2);
  gravarLock(lockMeu());
  var desfaz2 = negarArquivo(SO_O_LOCK, ["unlinkSync"]), soltou, saida2;
  comAvisos(function () { try { soltou = T2.soltar(); saida2 = T2.encerrarDono("x"); } finally { desfaz2(); } });
  igual("devolve falso, e a saída da esteira não diz que soltou", [soltou, saida2 !== "sem-visao", fs.existsSync(LOCK)], [false, true, true]);
});


/* ══════════════ MATRIZ DE COMBINAÇÕES: atestado × reserva × prazo × relógio ══════════════ */

caso(71, "atestado × reserva: o atestado não passa por cima de sobra anotada", function () {
  var sobra = { pid: X, criadoEm: 1500, exe: "/sim/qualquer", base: BASE, papel: "filho", estado: "duvidoso", motivo: "sem-tabela", incerto: "nascido-na-janela" };
  /* ordem 1: a sobra de OUTRA conferência já está na reserva; a conferência da busca termina e solta */
  var m = new Mundo(), T = comTrava(m), eu = { pid: process.pid, criadoEm: 500, exe: EXE, base: BASE };
  m.nasce({ pid: ESTEIRA, criadoEm: 100 }); m.nasce({ pid: X, pai: 1, criadoEm: 1500, exe: "/sim/qualquer" });
  gravarLock(Object.assign({ pid: ESTEIRA, dono: "esteira", em: m.ms }, comVisao(eu)));
  gravarReserva({ pid: OUTRA, criadoEm: 300, exe: EXE, base: BASE, de: ESTEIRA, em: m.ms, processos: [sobra] });
  T.soltar();
  var r1 = lerReserva() || {};
  igual("a sobra continua na reserva depois do atestado", [(r1.processos || []).map(function (p) { return p.pid; }), r1.fim], [[X], "limpo"]);
  /* quem lê: nas duas ordens o conteúdo final é atestado + sobra, e o atestado não vale */
  function quemLe(reserva) {
    var m2 = new Mundo(), T2 = comTrava(m2), idC = { pid: C, criadoEm: 100, exe: EXE, base: BASE };
    m2.nasce({ pid: X, pai: 1, criadoEm: 1500, exe: "/sim/qualquer" });
    gravarLock(lockMeu(comVisao(idC)));
    gravarReserva(reserva);
    var passagem;
    comAvisos(function () { passagem = T2.passarParaVisao("refino de visão"); });
    donoSaiu();
    return [passagem, T2.tomar("outra"), T2.ocupada() !== null, fs.existsSync(LOCK)];
  }
  var NAO_VALE = ["sem-confirmar", false, true, true];
  igual("ordem 1 (sobra, depois atestado): a esteira não solta, a busca seguinte é recusada e a trava segue ocupada",
    quemLe({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: process.pid, em: Date.now(), fim: "limpo", processos: [sobra] }), NAO_VALE);
  igual("ordem 2 (atestado, depois a sobra somada): o mesmo",
    quemLe({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: process.pid, em: Date.now(), processos: [sobra], fim: "limpo" }), NAO_VALE);
  /* e sem sobra o atestado segue valendo (o caso 34) */
  var m3 = new Mundo(), T3 = comTrava(m3);
  gravarLock(lockMeu(comVisao({ pid: C, criadoEm: 100, exe: EXE, base: BASE })));
  gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: process.pid, em: m3.ms, fim: "limpo", processos: [] });
  igual("sem sobra, o atestado solta", T3.encerrarDono("refino de visão"), "sem-visao");
});

caso(72, "atestado × prazo", function () {
  var idC = { pid: C, criadoEm: 100, exe: EXE, base: BASE };
  function montar(idade) {
    var m = new Mundo(), T = comTrava(m);
    m.nasce({ pid: C, criadoEm: 9000, exe: "/sim/outro" });     /* o número hoje responde, por outro programa */
    gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: m.ms - idade }, comVisao(idC)));
    gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: MORTO, em: m.ms, fim: "limpo", processos: [] });
    return T;
  }
  igual("atestado válido dentro do prazo: livre na hora, sem esperar o prazo e sem ler a tabela", montar(60000).ocupada(), null);
  var T = montar(50 * 60000);
  igual("com o prazo vencido: a busca seguinte toma", T.tomar("esteira"), true);
  igual("e não vira linha de prazo: quem liberou foi o atestado", /LIBERADA_POR_PRAZO/.test(lerLog()), false);
});

caso(73, "atestado × relógio e base", function () {
  var idC = { pid: C, criadoEm: 100, exe: EXE, base: BASE };
  var m = new Mundo(), T = comTrava(m);
  m.tabelaFalha = true;
  gravarLock(lockMeu(comVisao(idC)));
  gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: process.pid, em: m.ms, fim: "limpo", processos: [] });
  m.us = 10; m.ms -= 7200000;                  /* os relógios voltam */
  igual("relógio acertado: o atestado continua valendo (a identidade não depende dele)", T.encerrarDono("refino de visão"), "sem-visao");
  /* atestado de outra base (outro boot): a hora não se compara, e ele não vale */
  var m2 = new Mundo(), T2 = comTrava(m2);
  m2.nasce(idC);
  gravarLock(lockMeu(comVisao(idC)));
  gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: "outra", de: process.pid, em: m2.ms, fim: "limpo", processos: [] });
  var r2;
  comAvisos(function () { r2 = T2.passarParaVisao("refino de visão"); });
  igual("de outra base: não vale, segue a prova (a conferência está viva e recebe a trava)", [r2, (lerLock() || {}).pid], ["passou", C]);
});

caso(74, "reserva × prazo", function () {
  var m = new Mundo(), T = comTrava(m), agora = m.ms;
  m.nasce({ pid: X, pai: C, criadoEm: 1500, exe: "/sim/qualquer" });
  gravarLock({ pid: MORTO, dono: "esteira", em: agora - 10 * 60000 });
  gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: BASE, de: MORTO, em: agora,
    processos: [{ pid: X, criadoEm: 1500, exe: "/sim/qualquer", base: BASE, papel: "filho", estado: "duvidoso", motivo: "nascido-na-janela", incerto: "nascido-na-janela" }] });
  igual("dentro do prazo: a sobra segura", [T.ocupada() !== null, T.tomar("outra", agora)], [true, false]);
  igual("vencido o prazo: a busca seguinte toma", T.tomar("outra", agora + 40 * 60000), true);
  verdade("e fica escrito, com a sobra da reserva na lista", /LIBERADA_POR_PRAZO/.test(lerLog()) && lerLog().indexOf(String(X)) >= 0);
});

caso(75, "reserva × relógio: a marca de relógio ajustado acompanha a reserva", function () {
  function retomar(mem, m, c) {
    /* como a reserva faz: guarda, vira texto, e outro processo retoma */
    return Prova().memoriaDe(c, JSON.parse(JSON.stringify(Prova().guardar(mem))), m.leitor);
  }
  var m = new Mundo(), mem = {}, c = m.nasce({ pid: C, criadoEm: 1000000 });
  m.us = 5000000; provar(m, c, mem);
  m.us = 3000000; m.morre(C);                                   /* o relógio volta, e o principal sumiu */
  m.nasce({ pid: F1, pai: C, criadoEm: 2500000 });
  igual("na mesma memória: dúvida", provar(m, c, mem).veredito, "duvidoso");
  var mem2 = retomar(mem, m, c);
  m.morre(F1); m.nasce({ pid: X, pai: C, criadoEm: 3500000, exe: "/sim/qualquer" }); m.us = 4000000;
  var r = provar(m, c, mem2);
  igual("retomada pela reserva: continua dúvida, nunca morto", [r.veredito, /^duvidoso/.test(String(estados(r)[X]))], ["duvidoso", true]);
  /* e a marca é pegajosa: mesmo com o relógio já adiante da última leitura
     guardada (aí só a marca protege), quem retoma segue sem a janela */
  var mem5 = retomar(mem2, m, c);
  m.morre(X); m.nasce({ pid: N, pai: C, criadoEm: 6500000, exe: "/sim/qualquer" }); m.us = 7000000;
  var r5 = provar(m, c, mem5);
  igual("relógio adiante de tudo o que foi guardado: ainda dúvida", [r5.veredito, /^duvidoso/.test(String(estados(r5)[N]))], ["duvidoso", true]);
  /* a marca não existia ao guardar; quem retoma lê com o relógio ANTES da última leitura guardada */
  var m3 = new Mundo(), mem3 = {}, c3 = m3.nasce({ pid: C, criadoEm: 1000000 });
  m3.us = 5000000; provar(m3, c3, mem3);
  var mem4 = retomar(mem3, m3, c3);
  m3.us = 3000000; m3.morre(C); m3.nasce({ pid: X, pai: C, criadoEm: 2500000, exe: "/sim/qualquer" });
  m3.aoEncerrar = function () { throw new Error("negado"); };
  var r3 = umaVolta(m3, c3, mem4);
  igual("o relógio voltou entre o guardar e o retomar: dúvida, sem pedido", [r3.veredito, /^duvidoso/.test(String(estados(r3)[X])), m3.pedidos], ["duvidoso", true, []]);
});

caso(76, "reserva × base: reserva gravada em outro boot", function () {
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: X, pai: 1, criadoEm: 999, exe: "/sim/qualquer" });          /* o número responde, com outra hora */
  gravarLock({ pid: MORTO, dono: "esteira", em: m.ms });
  gravarReserva({ pid: C, criadoEm: 100, exe: EXE, base: "outra", de: MORTO, em: m.ms,
    processos: [{ pid: X, criadoEm: 1500, exe: "/sim/qualquer", base: "outra", papel: "filho", estado: "vivo", motivo: null }] });
  igual("hora de outra base não prova nada: a busca seguinte é recusada e ninguém é encerrado", [T.tomar("outra"), m.pedidos], [false, []]);
  igual("e não vira \"conferência rodando\" na tela", T.soAConferenciaTrabalha(lerLock()), false);
});

caso(77, "prazo × relógio", function () {
  var m = new Mundo(), T = comTrava(m), em = m.ms;
  m.nasce({ pid: ESTEIRA, criadoEm: 100 });
  gravarLock({ pid: ESTEIRA, dono: "esteira", em: em });
  m.ms = em - 3600000;
  igual("relógio para trás: o prazo não vence antes (segue ocupada)", [T.ocupada() !== null, T.tomar("outra", m.ms)], [true, false]);
  m.ms = em + 3600000;
  igual("relógio para frente: vence", T.tomar("outra", m.ms), true);
  verdade("e a liberação fica escrita", /LIBERADA_POR_PRAZO/.test(lerLog()) && lerLog().indexOf(String(ESTEIRA)) >= 0);
});

caso(78, "a tela não promete prazo que não sabe ler", function () {
  /* (a) nem o conteúdo nem a idade da trava dá para ler */
  var m = new Mundo(), T = comTrava(m);
  gravarLock({ pid: ESTEIRA, dono: "esteira", em: m.ms });
  var leReal = fs.readFileSync, statReal = fs.statSync, tela, terminal;
  function nega() { var e = new Error("negado"); e.code = "EACCES"; throw e; }
  fs.readFileSync = function (arq) { if (arq === LOCK) nega(); return leReal.apply(fs, arguments); };
  fs.statSync = function (arq) { if (arq === LOCK) nega(); return statReal.apply(fs, arguments); };
  try { tela = T.mensagem({ tela: true }); terminal = T.mensagem(); } finally { fs.readFileSync = leReal; fs.statSync = statReal; }
  igual("sem idade: nenhum prazo em minutos, e a frase diz que não dá para dizer", [/\d+ min/.test(tela), /n[ãa]o (sei|d[áa] para|consigo) /i.test(tela), /\d+ min/.test(terminal)], [false, true, false]);
  /* (b) lock com batimento e dono morto, valendo pela conferência: o prazo é o do lock */
  var m2 = new Mundo(), T2 = comTrava(m2), c = m2.nasce({ pid: C, criadoEm: 100 });
  gravarLock(Object.assign({ pid: MORTO, dono: T2.DONO_CONFERENCIA, em: m2.ms - 10 * 60000, batimento: m2.ms - 10 * 60000 }, comVisao(c)));
  igual("dono morto: o prazo dito é o do lock (35 min), não o do batimento", /em at[ée] 35 min/.test(T2.mensagem({ tela: true })), true);
});

caso(79, "os temporários do teste ficam na base de testes do projeto", function () {
  var esperada = path.join(path.resolve(process.env.JOOM_TESTES_DIR || path.join(RAIZ, "dados", "testes")), "prova-de-morte");
  igual("a pasta de trabalho está em dados/testes/prova-de-morte/<data>/ (ou em JOOM_TESTES_DIR)", [path.dirname(path.dirname(tmp)), /^\d{4}-\d{2}-\d{2}$/.test(path.basename(path.dirname(tmp)))], [esperada, true]);
  verdade("e não na temporária do sistema", process.env.JOOM_TESTES_DIR ? true : path.resolve(tmp).indexOf(path.resolve(os.tmpdir())) !== 0);
  verdade("o lock de teste mora nela", path.resolve(LOCK).indexOf(path.resolve(tmp)) === 0);
});

caso(80, "o texto só descreve o que o vendedor vê e pode fazer", function () {
  /* A seção que conta esta mudança, achada pelo texto dela, não pelo título:
     a "## Próxima versão" vira "## 1.3.0 — <data>" na publicação, e a trava
     presa ao título reprovou o publicar.js 1.3.0 --conferir (10/12/2026). */
  var changelog = fonte("CHANGELOG.md").split(/\n## /).filter(function (secao) {
    return secao.indexOf("A busca que travou não segura mais a seguinte") >= 0;
  })[0] || "";
  verdade("o CHANGELOG tem a seção que conta esta mudança", changelog.length > 0);
  igual("o CHANGELOG não promete comando que não existe neste PR",
    [/destravar/i.test(changelog), /--encerrar/.test(changelog)], [false, false]);
  /* o prazo aparece no terminal e no aviso da tarefa recusada, não na resposta do clique (que só leva a 1ª linha) */
  verdade("e só promete o prazo onde ele aparece de fato",
    /No terminal e no aviso da tarefa recusada, ela diz em quanto tempo/.test(changelog) && !/clique[^.]*em quanto tempo/i.test(changelog));
  var servidor = fonte("server.js");
  verdade("a resposta do clique leva só a primeira linha da mensagem (sem prazo prometido)", /ocupadaConferida\(\)\) \{\s+return responderJson\(res, 409, \{\s+erro: require\("\.\/nucleo\/trava\.js"\)\.mensagem\(\)\.split\("\\n"\)\[0\]/.test(servidor));
  verdade("e diz que a anotação do prazo só acontece quando ainda havia programa da busca aberto", /quando ainda havia programa/.test(changelog));
});


caso(69, "a conferência não chegou a nascer", function () {
  var m = new Mundo(), chamou = false;
  var r = require("../nucleo/disparar-conferencia.js")("conferir-ficha.js", ["MLB1"], {
    spawn: function () { return { pid: undefined, unref: function () {}, on: function () {} }; }, leitor: m.leitor,
    Trava: { pidDoDono: function () { return ESTEIRA; }, anotarVisaoOuEncerrar: function () { chamou = true; return "terminou-sozinha"; } }
  });
  igual("não é \"terminou sozinha\": não nasceu, e nada vai para a trava", [r.anotacao, chamou], ["nao-nasceu", false]);
  verdade("a coleta tem a frase própria para isso", /nao-nasceu/.test(fonte("scripts/coleta.js")));
});

caso(70, "nenhuma frase com comando de terminal chega à tela", function () {
  var m = new Mundo(), T = comTrava(m);
  m.nasce({ pid: ESTEIRA, criadoEm: 100 });
  gravarLock({ pid: ESTEIRA, dono: "esteira", em: m.ms - 5 * 60000 });
  var tela = T.mensagem({ tela: true }), terminal = T.mensagem();
  igual("na tela: sem comando, sem caminho de arquivo, e com o prazo", [/npm |terminal|node |dados\//i.test(tela), /em at[ée] \d+ min/.test(tela), /bot[ãa]o/i.test(tela)], [false, true, true]);
  igual("no terminal: também sem comando (o filho de uma tarefa do painel pode imprimi-la)", [/npm |node /i.test(terminal), /em at[ée] \d+ min/.test(terminal)], [false, true]);
  fs.writeFileSync(LOCK, "{ pela metade", "utf8");
  igual("e a do lock ilegível também", /npm |terminal|node |dados\//i.test(T.mensagem({ tela: true })), false);
  verdade("o vigia grava para a tela a mensagem de tela", /Trava\.mensagem\(\{ tela: true \}\)/.test(fonte("scripts/vigia.js")));
});

/* ══════════════ QUEM MEXE NA RESERVA: só quem prova apaga (rodada 3, achado I) ══════════════
   A reserva é uma só, e outra conferência pode ter deixado nela um processo
   que não conseguiu encerrar (o caso 33). Toda troca de posse leva essa sobra
   adiante; toda regravação a preserva; e ela só sai com a prova de morte. A
   lista fechada dos lugares está no desenho ("Quem apaga, sobrescreve ou
   transfere a reserva"). */

caso(81, "troca de posse × reserva com sobra: só quem prova apaga", function () {
  var SOBRA = 9000400, OUTRA_CONFERENCIA = 9000401, SAIU = 9000402;
  /* a sobra: um processo vivo que OUTRA conferência anotou na reserva do dono deste lock */
  function comSobra(m, dono) {
    m.nasce({ pid: SOBRA, pai: 1, criadoEm: 900, exe: "/sim/ficha" });
    gravarReserva({ pid: OUTRA_CONFERENCIA, criadoEm: 300, exe: EXE, base: BASE, de: dono, em: m.ms,
      processos: [{ pid: SOBRA, criadoEm: 900, exe: "/sim/ficha", base: BASE, papel: "filho", estado: "vivo", motivo: null }] });
  }
  function sobraNaReserva() { return ((lerReserva() || {}).processos || []).some(function (p) { return p.pid === SOBRA; }); }
  /* quem ficou com a trava saiu de cena: o lock e a reserva passam a apontar para processos mortos */
  function quemFicouSaiu() {
    var l = lerLock(), r = lerReserva();
    if (r) { if (r.pid === l.pid || r.pid === process.pid) r.pid = SAIU; r.de = SAIU; gravarReserva(r); }
    l.pid = SAIU; delete l.pidVisao; delete l.visao; gravarLock(l);
  }
  /* enquanto a sobra viver a busca seguinte é recusada; morta, a busca seguinte prova e toma */
  function seguraAteMorrer(m, T) {
    var antes = [T.ocupada() !== null, T.tomar("a busca seguinte")];
    m.morre(SOBRA);
    return antes.concat([T.tomar("a busca seguinte")]);
  }
  var SEGURA = [true, false, true];

  /* (a) a esteira passa a posse à conferência viva */
  var m = new Mundo(), T = comTrava(m), c = m.nasce({ pid: C, criadoEm: 100 }), r;
  gravarLock(lockMeu(comVisao(c)));
  comSobra(m, process.pid);
  comAvisos(function () { r = T.encerrarDono("refino de visão"); });
  igual("(a) passou a posse, e a sobra foi junto, em nome da conferência", [r, lerLock().pid, sobraNaReserva(), (lerReserva() || {}).de], ["passou", C, true, C]);
  m.morre(C);
  igual("(a) a conferência termina sem ver a sobra: a trava continua, até a sobra morrer", seguraAteMorrer(m, T), SEGURA);

  /* (b) a conferência assume o lock de dono morto, e depois termina */
  var mb = new Mundo(), Tb = comTrava(mb), eu = { pid: process.pid, criadoEm: 500, exe: EXE, base: BASE };
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: mb.ms }, comVisao(eu)));
  comSobra(mb, MORTO);
  var parar = Tb.manterViva(); parar();
  igual("(b) assumiu, e a sobra foi junto, em nome dela", [lerLock().pid, sobraNaReserva(), (lerReserva() || {}).de], [process.pid, true, process.pid]);
  var soltouB;
  comAvisos(function () { soltouB = Tb.soltar(); });
  igual("(b) ao terminar, não solta por cima da sobra", [soltouB, fs.existsSync(LOCK), sobraNaReserva()], [false, true, true]);
  quemFicouSaiu();
  igual("(b) a trava continua, até a sobra morrer", seguraAteMorrer(mb, Tb), SEGURA);

  /* (c) a conferência anotada num lock de dono morto solta sem ter assumido */
  var mc = new Mundo(), Tc = comTrava(mc), soltouC;
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: mc.ms }, comVisao(eu)));
  comSobra(mc, MORTO);
  comAvisos(function () { soltouC = Tc.soltar(); });
  igual("(c) não solta por cima da sobra", [soltouC, fs.existsSync(LOCK), sobraNaReserva()], [false, true, true]);
  quemFicouSaiu();
  igual("(c) a trava continua, até a sobra morrer", seguraAteMorrer(mc, Tc), SEGURA);

  /* (d) a coleta anota a conferência ao lado do lock */
  var md = new Mundo(), Td = comTrava(md), cd = md.nasce({ pid: C, criadoEm: 100 }), rd;
  gravarLock(lockMeu());
  comSobra(md, process.pid);
  var desfaz = negarArquivo(SO_O_LOCK, ["renameSync"]);
  comAvisos(function () { try { rd = Td.anotarVisaoOuEncerrar(cd, true); } finally { desfaz(); } });
  igual("(d) anotou ao lado sem apagar a sobra", [rd, (lerReserva() || {}).pid, sobraNaReserva()], ["anotou-ao-lado", C, true]);

  /* (e) a esteira sai sem confirmar e regrava a reserva com o que a prova sabe */
  var me = new Mundo(), Te = comTrava(me), ce = me.nasce({ pid: C, criadoEm: 100 }), re;
  gravarLock(lockMeu(comVisao(ce)));
  comSobra(me, process.pid);
  me.tabelaFalha = true;
  comAvisos(function () { re = Te.encerrarDono("refino de visão"); });
  igual("(e) sem confirmar, e a sobra continua anotada", [re, sobraNaReserva()], ["sem-confirmar", true]);

  /* (f) com a prova de morte, quem provou apaga a reserva e solta */
  var mf = new Mundo(), Tf = comTrava(mf), rf;
  gravarLock(lockMeu(comVisao({ pid: C, criadoEm: 100, exe: EXE, base: BASE })));
  comSobra(mf, process.pid);
  mf.morre(SOBRA);
  comAvisos(function () { rf = Tf.encerrarDono("refino de visão"); });
  igual("(f) tudo provado morto: solta, e a reserva sai", [rf, fs.existsSync(LOCK), fs.existsSync(RESERVA)], ["sem-visao", false, false]);

  /* (i) provado morto, mas a reserva não saiu (o sistema negou apagar): o
     soltar() recusa pela sobra que ficou escrita, e a saída diz isso, não
     "não consegui ler a trava" (revisão de 10/12/2026) */
  var mi = new Mundo(), Ti = comTrava(mi), ri, avisoI;
  gravarLock(lockMeu(comVisao({ pid: C, criadoEm: 100, exe: EXE, base: BASE })));
  comSobra(mi, process.pid);
  mi.morre(SOBRA);
  var desfazI = negarArquivo(SO_A_RESERVA, ["unlinkSync"]);
  avisoI = comAvisos(function () { try { ri = Ti.encerrarDono("refino de visão"); } finally { desfazI(); } });
  igual("(i) não soltou, e diz que foi pela sobra", [ri, fs.existsSync(LOCK), /não consegui ler a trava/.test(avisoI), /anotado ao lado da trava/.test(avisoI)], ["com-sobra", true, false, true]);

  /* (h) a troca parou no meio: a reserva já está em nome de quem fica, e o
     lock ainda é do dono morto (a troca do arquivo foi negada naquela batida).
     Na batida seguinte a sobra continua indo junto */
  var mh = new Mundo(), Th = comTrava(mh);
  gravarLock(Object.assign({ pid: MORTO, dono: "esteira", em: mh.ms }, comVisao(eu)));
  comSobra(mh, process.pid);
  var pararH = Th.manterViva(); pararH();
  igual("(h) troca retomada: assumiu, e a sobra continua anotada", [lerLock().pid, sobraNaReserva(), (lerReserva() || {}).de], [process.pid, true, process.pid]);

  /* e o dono que solta SEM sobra de outro solta como sempre (o registro dele mesmo não conta) */
  var mg = new Mundo(), Tg = comTrava(mg);
  gravarLock({ pid: process.pid, dono: Tg.DONO_CONFERENCIA, em: mg.ms, batimento: mg.ms });
  gravarReserva({ pid: process.pid, criadoEm: 500, exe: EXE, base: BASE, de: process.pid, em: mg.ms,
    processos: [{ pid: process.pid, criadoEm: 500, exe: EXE, base: BASE, papel: "principal", estado: "duvidoso", motivo: "sem-tabela" }] });
  igual("sem sobra de outro: solta, e a reserva sai", [Tg.soltar(), fs.existsSync(LOCK), fs.existsSync(RESERVA)], [true, false, false]);
});

/* ───────────────────────── a execução ───────────────────────── */

function rodarCasos() {
  var falharam = [], rodados = 0;
  CASOS.forEach(function (c) {
    if (SO_CASO && SO_CASO.split(",").indexOf(c.numero) < 0) return;
    rodados++;
    falhasDoCaso = [];
    try { c.fn(); }
    catch (e) { falhasDoCaso.push("estourou: " + String((e && e.message) || e).split("\n")[0]); }
    var ok = !falhasDoCaso.length;
    if (!ok) falharam.push(c.numero);
    console.log((ok ? "  ok   " : "  ERRO ") + "caso " + c.numero + " · " + c.titulo);
    falhasDoCaso.forEach(function (f) { console.log("         " + f); });
  });
  return { rodados: rodados, falharam: falharam };
}

function mutacoesReprovam() {
  var nomes = Object.keys(MUTACOES), sobreviveram = [];
  nomes.forEach(function (nome) {
    var casos = MUTACOES[nome].casos;
    var r = cp.spawnSync(process.execPath, [__filename, "--mutacao", nome, "--caso", casos.join(",")],
      { encoding: "utf8", windowsHide: true, timeout: 300000 });
    var ok = r.status === 1;
    if (!ok) sobreviveram.push(nome);
    console.log((ok ? "  ok   " : "  ERRO ") + "mutação " + nome + " · caso(s) " + casos.join(", ") +
      (ok ? " reprovaram" : " · saiu com " + r.status + " (1 = reprovou, 0 = passou verde, 2 = não achou o trecho)"));
  });
  return sobreviveram;
}

var resultado = rodarCasos();
var sobreviventes = [];
if (COM_MUTACOES && !MUTACAO) {
  console.log("\nMutações: cada defeito recolocado tem de reprovar o caso dele");
  sobreviventes = mutacoesReprovam();
}
apagarPastaDoTeste();

console.log("\n" + (resultado.rodados - resultado.falharam.length) + " de " + resultado.rodados + " caso(s) ok" +
  (COM_MUTACOES && !MUTACAO ? " · " + (Object.keys(MUTACOES).length - sobreviventes.length) + " de " + Object.keys(MUTACOES).length + " mutações reprovaram" : ""));
if (resultado.falharam.length) console.log("TRAVA QUEBROU nos casos: " + resultado.falharam.join(", "));
if (sobreviventes.length) console.log("MUTAÇÕES QUE PASSARAM VERDE: " + sobreviventes.join(", "));
process.exit(resultado.falharam.length || sobreviventes.length ? 1 : 0);
