/* nucleo/sessao-medida.js — a sessão vale? Quem sabe é o servidor.
 *
 * POR QUE ISTO EXISTE
 * Em 01/10/2026, numa busca real, o cartão da JoomPro dizia "extraída há 39
 * dias — provavelmente caiu" e oferecia o botão de renovar. A sessão estava
 * válida: a coleta daquela mesma busca rodou com ela, e o `--testar` respondia
 * "sessão VÁLIDA". O painel chutava pela IDADE do arquivo — o produto
 * afirmando mais do que mediu.
 *
 * A conexão exige evidência positiva da autenticação. Cookie de visitante,
 * página HTML e erro genérico não provam login. As sondas são compartilhadas
 * pelo login, pelos comandos --testar e pelo cartão de Conexões.
 *
 * O CUSTO
 * O painel consulta /api/conexoes a cada 15 s. A rota não espera a rede:
 * `estado()` devolve na hora o que já foi medido e, se a medida envelheceu,
 * dispara outra em segundo plano (uma só por vez por serviço). A medida vale
 * 10 min se aceita, 5 min se recusada, 1 min sem resposta — e cai na hora em
 * que o arquivo de sessão muda, que é o que acontece quando alguém renova.
 */

var fs = require("fs");
var path = require("path");
var Links = require("./links.js");

var RAIZ = path.join(__dirname, "..");

/* O arquivo e o servidor saem por variável pelo mesmo motivo do
   JOOM_PULSE_SESSAO / JOOM_PULSE_BASE da nucleo/pulse-cubo.js: para uma trava
   exercitar o caminho inteiro numa máquina sem login, contra um servidor
   local. */
var SERVICOS = {
  joompro: {
    sessao: function () {
      return process.env.JOOM_PRO_SESSAO || path.join(RAIZ, "scripts", "sessao.json");
    },
    base: function () { return process.env.JOOM_PRO_BASE || Links.hostApi("joompro"); },
    rota: "/main-api/users/self",
    metodo: "GET"
  },
  joompulse: {
    sessao: function () {
      return process.env.JOOM_PULSE_SESSAO || path.join(RAIZ, "scripts", "sessao-pulse.json");
    },
    base: function () { return process.env.JOOM_PULSE_BASE || Links.hostApi("joompulse"); },
    rota: "/backend/users/selfOrAnonymous",
    metodo: "GET"
  }
};

var VALIDADE_MS = { aceita: 10 * 60000, recusada: 5 * 60000, "sem-resposta": 60000 };
var TEMPO_LIMITE_MS = 8000;

function sonda(servico) {
  var s = SERVICOS[servico];
  if (!s) throw new Error("serviço desconhecido: " + servico);
  return { rota: s.rota, corpo: s.corpo, metodo: s.metodo || "POST" };
}

function arquivoDa(servico) { return SERVICOS[servico].sessao(); }

function mtimeDe(arquivo) {
  try { return fs.statSync(arquivo).mtimeMs; } catch (e) { return null; }
}

/* A pergunta, feita do mesmo jeito que o `--testar` sempre fez: o
   request do playwright-core com o storageState do arquivo — os mesmos
   cookies, no mesmo domínio, que a coleta e a busca usam. */
async function medirAgora(servico, diagnostico) {
  var s = SERVICOS[servico];
  var arquivo = s.sessao();
  if (!fs.existsSync(arquivo)) return { estado: "sem-sessao", status: null, motivo: "sem arquivo de sessão" };

  var request;
  try { request = require("playwright-core").request; }
  catch (e) {
    return { estado: "sem-resposta", status: null, motivo: "falta a biblioteca playwright-core" };
  }

  var ctx = null;
  try {
    ctx = await request.newContext({
      storageState: arquivo,
      baseURL: s.base(),
      extraHTTPHeaders: { "accept-language": "pt-BR,pt;q=0.9" }
    });
    return await medirContexto(servico, ctx, diagnostico);
  } catch (e) {
    return { estado: "sem-resposta", status: null, motivo: String(e && e.message || e).split("\n")[0].slice(0, 120) };
  } finally {
    if (ctx) { try { await ctx.dispose(); } catch (e) {} }
  }
}

/* 29/10: visitante também recebe cookies e 404 de prices. O próprio site
   distingue a conta pelo payload.anonymous de users/self. Ausência do campo
   não prova login. A Pulse usa selfOrAnonymous e consulta o mesmo campo
   no seu cliente público. Login não garante permissão para todos os recursos. */
function classificar(servico, status, corpo) {
  if (status === 401)
    return { estado: "recusada", status: status, motivo: "o servidor recusou a autenticação" };
  if (status === 200 && corpo && corpo.payload) {
    if (corpo.payload.anonymous === true)
      return { estado: "recusada", status: status, motivo: "visitante, sem login na conta" };
    if (corpo.payload.anonymous === false)
      return { estado: "aceita", status: status, motivo: "o servidor confirmou uma conta autenticada" };
  }
  return { estado: "sem-resposta", status: status, motivo: "resposta sem confirmação de autenticação" };
}

async function medirContexto(servico, ctx, diagnostico) {
  var s = SERVICOS[servico];
  var opcoes = { timeout: TEMPO_LIMITE_MS, maxRedirects: 0 };
  var r = s.metodo === "GET" ? await ctx.get(s.base() + s.rota, opcoes)
    : await ctx.post(s.base() + s.rota, Object.assign({ data: s.corpo }, opcoes));
  var corpo = null;
  try { corpo = await r.json(); } catch (e) { /* HTML não prova login */ }
  if (diagnostico) return {
    status: r.status(),
    chaves: corpo && typeof corpo === "object" && !Array.isArray(corpo) ? Object.keys(corpo) : [],
    anonymous: corpo && corpo.payload && typeof corpo.payload.anonymous === "boolean"
      ? corpo.payload.anonymous : "ausente ou formato inesperado"
  };
  return classificar(servico, r.status(), corpo);
}

async function estaLogado(pagina, servico) {
  try { return (await medirContexto(servico, pagina.context().request)).estado === "aceita"; }
  catch (e) { return false; }
}

/* Saída deliberadamente pequena: nunca devolve corpo, id, cookie ou erro cru. */
async function diagnosticarAgora(servico) {
  var r = await medirAgora(servico, true);
  return {
    status: typeof r.status === "number" ? r.status : null,
    chaves: Array.isArray(r.chaves) ? r.chaves : [],
    anonymous: typeof r.anonymous === "boolean" ? r.anonymous
      : (r.anonymous || "não medido")
  };
}

var memoria = {};   /* servico -> { mtime, resultado, medidoEm, emCurso } */

/* O que já se sabe, AGORA, sem esperar a rede. Devolve:
     null                                    sem arquivo de sessão
     { estado: "medindo" }                   primeira medida em curso
     { estado, status, motivo, medidoEm }    a última medida
   e dispara uma medida nova em segundo plano quando a última envelheceu. */
function estado(servico) {
  var arquivo = arquivoDa(servico);
  var mtime = mtimeDe(arquivo);
  if (mtime == null) { delete memoria[servico]; return null; }

  var m = memoria[servico];
  if (!m || m.mtime !== mtime) {
    /* arquivo novo (renovado, regravado): a medida antiga é de outra sessão */
    m = memoria[servico] = { mtime: mtime, resultado: null, medidoEm: null, emCurso: null };
  }

  var velha = !m.resultado ||
    (Date.now() - m.medidoEm) > (VALIDADE_MS[m.resultado.estado] || 60000);
  if (velha && !m.emCurso) {
    m.emCurso = medirAgora(servico).then(function (r) {
      /* só grava se ninguém trocou o arquivo enquanto a pergunta viajava */
      if (memoria[servico] === m) { m.resultado = r; m.medidoEm = Date.now(); }
      m.emCurso = null;
      return r;
    }, function () { m.emCurso = null; });
  }

  if (!m.resultado) return { estado: "medindo" };
  return {
    estado: m.resultado.estado,
    status: m.resultado.status,
    motivo: m.resultado.motivo,
    medidoEm: m.medidoEm
  };
}

/* Para a trava: espera a medida em curso (se houver) e devolve o estado. */
async function estadoMedido(servico) {
  estado(servico);
  var m = memoria[servico];
  if (m && m.emCurso) await m.emCurso;
  return estado(servico);
}

function esquecer() { memoria = {}; }

module.exports = {
  sonda: sonda,
  classificar: classificar,
  estaLogado: estaLogado,
  medirContexto: medirContexto,
  arquivoDa: arquivoDa,
  medirAgora: medirAgora,
  diagnosticarAgora: diagnosticarAgora,
  estado: estado,
  estadoMedido: estadoMedido,
  esquecer: esquecer,
  VALIDADE_MS: VALIDADE_MS
};
