/* ============================================================
   testar-analise-loja.js — TRAVA: a análise de loja não afirma o que não mediu

       node scripts/testar-analise-loja.js               os casos (o que a cadeia roda)
       node scripts/testar-analise-loja.js --mutacoes    os casos + cada defeito recolocado
       node scripts/testar-analise-loja.js --mutacao <nome>   um defeito só (tem de REPROVAR)

   POR QUE ESTA TRAVA EXISTE
   O analise-loja.js mira uma loja do Mercado Livre, lista os anúncios, sugere
   quais analisar e roda a 1ª passada (fornecedor + margem, sem a conferência
   por foto). Cada passo tem um jeito de errar que NÃO dá erro na tela:

     · listar a loja errada — o cubo "de loja conectada" é global, e a
       primeira versão do desenho tomou 850 anúncios de outro vendedor pela
       conta de quem estava logado;
     · lista curta com cara de completa — paginação que repete ou para antes;
     · nome ambíguo resolvido no chute;
     · venda não estimada tratada como venda zero;
     · o resultado de uma busca gravado sob o nome de outra (a fila anterior);
     · falha de coleta virando "sem fornecedor";
     · candidato sem identidade conferida aparecendo como analisado;
     · item preso em "rodando" depois de um processo morto;
     · a 1ª passada gastando visão, ou o teto do dia não segurando.

   COMO ELA TESTA
   Pelo USO: os comandos rodam como processo, contra um servidor local que faz
   o papel da Joom Pulse (JOOM_PULSE_BASE) e um espião no lugar da esteira.
   Nada toca a rede, a sessão, a fila, a base ou o painel de verdade.

   E AS MUTAÇÕES FAZEM PARTE DELA. Cada defeito acima é recolocado numa cópia
   descartável do código, e a trava tem de reprovar — uma trava que passa
   verde com o defeito de volta não é trava. A lista está em MUTACOES. Elas
   rodam com --mutacoes e em toda execução do CI (variável CI=true).
   ============================================================ */

var fs = require("fs");
var path = require("path");
var http = require("http");
var cp = require("child_process");

var RAIZ_REAL = path.join(__dirname, "..");
/* A instalação descartável segue o contrato de docs/regras/pastas.md: nasce em
   dados/testes/<tipo>/<data>/ (ou na base que JOOM_TESTES_DIR indicar) e o
   caminho é conferido antes de qualquer remoção. */
var PASTA_TESTES = path.resolve(process.env.JOOM_TESTES_DIR || path.join(RAIZ_REAL, "dados", "testes"));
var TRABALHO = path.join(PASTA_TESTES, "analise-loja", new Date().toISOString().slice(0, 10));
fs.mkdirSync(TRABALHO, { recursive: true });
var tmp = fs.mkdtempSync(path.join(TRABALHO, "caso-"));
function apagarInstalacao() {
  var alvo = path.resolve(tmp);
  if (!alvo.startsWith(path.resolve(TRABALHO) + path.sep) || !path.resolve(TRABALHO).startsWith(PASTA_TESTES + path.sep) ||
      !path.basename(alvo).startsWith("caso-")) {
    throw new Error("pasta temporária fora da área de teste: " + alvo);
  }
  fs.rmSync(alvo, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/* ------------------------------------------------------------ mutações */

/* nome → { arquivo, de, para, grupos }. `grupos` são os blocos de casos que
   têm de reprovar; rodar só eles mantém a suíte curta. */
var MUTACOES = {
  "paginacao-repetida": { arquivo: "nucleo/loja-pulse.js",
    de: "        if (vistos[id]) {", para: "        if (false) {", grupos: ["listar"] },
  "leitura-parcial": { arquivo: "nucleo/loja-pulse.js",
    de: "if (!cortado && total != null && data.length !== total) {", para: "if (false) {", grupos: ["listar"] },
  "sem-loja-vira-vazio": { arquivo: "nucleo/loja-pulse.js",
    de: "    if (!Array.isArray(itens)) {", para: "    if (!Array.isArray(itens)) { return [];", grupos: ["listar"] },
  "nome-ambiguo-no-chute": { arquivo: "nucleo/loja-pulse.js",
    de: "    return { opcoes: achadas, bateuNoTeto: bateu,",
    para: "    if (achadas.length) return { loja: Object.assign(achadas[0], { origem: \"chute\" }) };\n    return { opcoes: achadas, bateuNoTeto: bateu,", grupos: ["resolver"] },
  "sem-estimativa-vira-zero": { arquivo: "scripts/analise-loja.js",
    de: "    if (a.vendasMes == null) { semEstimativa.push(", para: "    if (false) { semEstimativa.push(", grupos: ["sugerir"] },
  "painel-de-outro-pedido": { arquivo: "scripts/analise-loja.js",
    de: "    if (String(painel.pedido) !== String(pedido)) {", para: "    if (false) {", grupos: ["rodar"] },
  "painel-velho": { arquivo: "scripts/analise-loja.js",
    de: "    if (fs.statSync(ARQ_PAINEL).mtimeMs < inicio) {", para: "    if (false) {", grupos: ["rodar"] },
  "sem-destino-vira-feito": { arquivo: "scripts/analise-loja.js",
    de: "        motivo: \"o painel montado não diz o que aconteceu com este anúncio\" };\n      return;",
    para: "        motivo: \"o painel montado não diz o que aconteceu com este anúncio\" };\n      saida[id] = { estado: \"feito\", situacao: \"sem-fornecedor\", segundaPassada: false };\n      return;", grupos: ["classificar"] },
  "candidato-vira-analisado": { arquivo: "scripts/analise-loja.js",
    de: "    } else if ((x = em.semIdentidade[alvo])) {\n      r.situacao = \"candidato-com-margem\";",
    para: "    } else if ((x = em.semIdentidade[alvo])) {\n      r.situacao = \"identidade-confirmada\";", grupos: ["classificar"] },
  "item-preso-em-rodando": { arquivo: "scripts/analise-loja.js",
    de: "      andamento.itens[id].estado = \"pendente\";", para: "      /* fica preso */", grupos: ["rodar"] },
  "teto-ignorado": { arquivo: "scripts/analise-loja.js",
    de: "  var sobra = teto - uso.enviados;", para: "  var sobra = 99999;", grupos: ["rodar"] },
  "primeira-passada-com-visao": { arquivo: "scripts/analise-loja.js",
    de: "{ JOOM_SEM_VISAO: \"1\", JOOM_EXIGIR_VISAO: \"1\" }) });", para: "{ JOOM_EXIGIR_VISAO: \"1\" }) });", grupos: ["passada"] },
  "primeira-passada-publica-sem-conferir": { arquivo: "scripts/analise-loja.js",
    de: "{ JOOM_SEM_VISAO: \"1\", JOOM_EXIGIR_VISAO: \"1\" }) });", para: "{ JOOM_SEM_VISAO: \"1\" }) });", grupos: ["passada"] },
  "fila-sem-trava": { arquivo: "scripts/analise-loja.js",
    de: "  if (!Trava.tomar(\"análise de loja (preparando a fila)\")) {", para: "  if (false) {", grupos: ["passada"] },
  "coleta-incompleta-vira-corte": { arquivo: "scripts/analise-loja.js",
    de: "      if (!r.segundaPassada && r.situacao !== \"identidade-confirmada\") {", para: "      if (false) {", grupos: ["classificar"] },
  "visitante-vira-sem-loja": { arquivo: "scripts/analise-loja.js",
    de: "      if (medida.estado !== \"aceita\") {", para: "      if (false) {", grupos: ["listar"] },
  "dono-vivo-ignorado": { arquivo: "scripts/analise-loja.js",
    de: "function processoVivo(pid) {\n  if (!pid) return false;", para: "function processoVivo(pid) {\n  return false;", grupos: ["travas"] },
  "trava-recem-criada-roubada": { arquivo: "scripts/analise-loja.js",
    de: "    try { return Date.now() - fs.statSync(ARQ_RODADA).mtimeMs < TRAVA_NOVA_MS; }", para: "    try { return false; }", grupos: ["travas"] },
  "quantidade-a-confirmar-ignorada": { arquivo: "scripts/analise-loja.js",
    de: "    if ((qtd || medida) && [\"candidato-com-margem\"", para: "    if (false && [\"candidato-com-margem\"", grupos: ["classificar"] },
  "numero-inexistente-vira-loja-vazia": { arquivo: "scripts/analise-loja.js",
    de: "  if (!loja.confirmada && !leitura.lidos) {", para: "  if (false) {", grupos: ["listar"] },
  "escolha-manual-some": { arquivo: "scripts/analise-loja.js",
    de: "  var manuais = (anterior.manuais || (anterior.itens || [])", para: "  var manuais = ((anterior.itens || [])", grupos: ["sugerir"] },
  "tirado-fora-da-lista-some": { arquivo: "scripts/analise-loja.js",
    de: "  var tirados = (anterior.tirados || []).slice();",
    para: "  var tirados = (anterior.tirados || []).filter(function (id) { return !!porId[id]; });", grupos: ["sugerir"] },
  "manual-fora-da-lista-some": { arquivo: "scripts/analise-loja.js",
    de: "    .filter(function (id) { return !porId[id] || !impedimento(porId[id]); });",
    para: "    .filter(function (id) { return !!porId[id] && !impedimento(porId[id]); });", grupos: ["sugerir"] },
  "fora-do-limite-vira-fora-da-loja": { arquivo: "scripts/analise-loja.js",
    de: "  return lista.cortadoPeloLimite ? FORA_DO_LIMITE", para: "  return false ? FORA_DO_LIMITE", grupos: ["sugerir", "travas"] },
  "tirar-recusa-quem-saiu-da-loja": { arquivo: "scripts/analise-loja.js",
    de: "    if (!naLista[id] && !naSelecao) {", para: "    if (!naLista[id]) {", grupos: ["travas"] },
  "opcao-nao-lida-vira-corte": { arquivo: "scripts/analise-loja.js",
    de: "    if (destaque && opcaoAConfirmar(destaque)) {", para: "    if (false) {", grupos: ["classificar"] },
  "opcao-a-confirmar-sem-contador": { arquivo: "scripts/analise-loja.js",
    de: "    if (e.opcaoAConfirmar) c.opcaoAConfirmar++;", para: "", grupos: ["classificar", "rodar"] },
  "foto-conferida-diz-falta-identidade": { arquivo: "scripts/analise-loja.js",
    de: "      } else if (fotoConferida(x)) {", para: "      } else if (false) {", grupos: ["classificar"] },
  "foto-conferida-fora-da-quantidade": { arquivo: "scripts/analise-loja.js",
    de: "\"identidade-confirmada\", \"foto-conferida-opcao-a-confirmar\", \"abaixo-da-margem\"].indexOf(r.situacao)",
    para: "\"identidade-confirmada\", \"abaixo-da-margem\"].indexOf(r.situacao)", grupos: ["classificar"] },
  "demanda-vira-margem-a-confirmar": { arquivo: "scripts/analise-loja.js",
    de: "\"foto-conferida-opcao-a-confirmar\", \"abaixo-da-margem\"].indexOf(r.situacao)",
    para: "\"foto-conferida-opcao-a-confirmar\", \"abaixo-da-margem\", \"abaixo-da-demanda\"].indexOf(r.situacao)", grupos: ["classificar"] },
  "demanda-afirma-margem-com-opcao": { arquivo: "scripts/analise-loja.js",
    de: "      r.motivo = (opcaoAConfirmar(fDemanda)", para: "      r.motivo = (false", grupos: ["classificar"] },
  "medida-a-confirmar-vira-corte": { arquivo: "scripts/analise-loja.js",
    de: "    if (!m || m.status !== \"sem\") return null;", para: "    return null;", grupos: ["classificar"] },
  "foto-conferida-dita-nao-conferida": { arquivo: "scripts/analise-loja.js",
    de: "    return fotoConferida(x) ? \" — a foto", para: "    return false ? \" — a foto", grupos: ["classificar"] },
  "corte-com-foto-contado-sem-identidade": { arquivo: "scripts/analise-loja.js",
    de: "    if (CORTES.indexOf(e.situacao) >= 0 && !e.fotoConferida) c.cortesSemIdentidade++;",
    para: "    if (CORTES.indexOf(e.situacao) >= 0) c.cortesSemIdentidade++;", grupos: ["rodar"] },
  "peso-padrao-calado-na-margem": { arquivo: "scripts/analise-loja.js",
    de: "        if (POSITIVAS.indexOf(r.situacao) >= 0) r.motivo +=", para: "        if (false) r.motivo +=", grupos: ["classificar"] },
  "sem-codigo-vira-loja-vazia": { arquivo: "scripts/analise-loja.js",
    de: "  if (!m.anuncios.length && m.semId) {", para: "  if (false) {", grupos: ["listar"] },
  "recuperacao-sem-exclusao": { arquivo: "scripts/analise-loja.js",
    de: "    fs.writeFileSync(ARQ_RECUPERANDO, String(process.pid), { encoding: \"utf8\", flag: \"wx\" });",
    para: "    fs.writeFileSync(ARQ_RECUPERANDO, String(process.pid), { encoding: \"utf8\" });", grupos: ["travas"] },
  "interrompido-fura-o-limite": { arquivo: "scripts/analise-loja.js",
    de: "    if (e && (e.tentativas || 0) >= MAX_TENTATIVAS) { desistidos.push(i.id); return; }",
    para: "    if (e && e.estado === \"erro\" && (e.tentativas || 0) >= MAX_TENTATIVAS) { desistidos.push(i.id); return; }", grupos: ["travas"] },
  "selecao-velha-ignora-a-lista": { arquivo: "scripts/analise-loja.js",
    de: "    if (impedidos[i.id]) { barrados.push(i.id); return; }", para: "", grupos: ["travas"] },
  "teto-invalido-vira-padrao": { arquivo: "scripts/analise-loja.js",
    de: "  if (!/^\\d+$/.test(t) || Number(t) <= 0) {", para: "  if (false) {", grupos: ["travas"] },
  "irmao-herda-veredito": { arquivo: "scripts/analise-loja.js",
    de: "    if (alvo !== id) {\n      saida[id] = { estado: \"erro\", agrupadoCom: alvo,", para: "    if (false) {\n      saida[id] = { estado: \"erro\", agrupadoCom: alvo,", grupos: ["classificar"] },
  "sem-conta-vira-corte": { arquivo: "scripts/analise-loja.js",
    de: "&& typeof x.contribuicaoAferida !== \"number\") {", para: "&& false) {", grupos: ["classificar"] },
  "mesma-foto-na-mesma-fatia": { arquivo: "scripts/analise-loja.js",
    de: "    if (foto && fotoUsada[foto]) { adiados.push(", para: "    if (false) { adiados.push(", grupos: ["travas"] },
  "trava-recusada-gasta-tentativa": { arquivo: "scripts/analise-loja.js",
    de: "    if (e && (e.status === SAIDA_TRAVA_OCUPADA || e.status === SAIDA_SEM_GRAVAR)) {", para: "    if (false) {", grupos: ["travas"] },
  "sem-gravar-vira-outra-busca": { arquivo: "scripts/analise-loja.js",
    de: "      if (e.status === SAIDA_SEM_GRAVAR) {", para: "      if (false) {", grupos: ["travas"] },
  "sem-gravar-gasta-tentativa": { arquivo: "scripts/analise-loja.js",
    de: "(e.status === SAIDA_TRAVA_OCUPADA || e.status === SAIDA_SEM_GRAVAR)", para: "(e.status === SAIDA_TRAVA_OCUPADA)", grupos: ["travas"] },
  "cadastro-contradiz-lista-vazia": { arquivo: "scripts/analise-loja.js",
    de: "  if (!leitura.lidos && (loja.anuncios > 0 || loja.vistaEmAnuncio)) {", para: "  if (!leitura.lidos && (loja.vistaEmAnuncio)) {", grupos: ["listar"] },
  "opcao-sem-valor-vira-padrao": { arquivo: "scripts/analise-loja.js",
    de: "    if (argv[i + 1] == null || String(argv[i + 1]).indexOf(\"--\") === 0 || String(argv[i + 1]).trim() === \"\") {", para: "    if (false) {", grupos: ["travas"] },
  "opcao-desconhecida-ignorada": { arquivo: "scripts/analise-loja.js",
    de: "    if (!OPCOES_COM_VALOR[a] && OPCOES_SEM_VALOR.indexOf(a) < 0) {", para: "    if (false) {", grupos: ["travas"] },
  "vista-em-anuncio-vira-loja-vazia": { arquivo: "scripts/analise-loja.js",
    de: "  if (!leitura.lidos && (loja.anuncios > 0 || loja.vistaEmAnuncio)) {", para: "  if (!leitura.lidos && (loja.anuncios > 0)) {", grupos: ["listar"] },
  "lista-vazia-de-visitante-e-gravada": { arquivo: "scripts/analise-loja.js",
    de: "    if (logado.estado !== \"aceita\") {", para: "    if (false) {", grupos: ["listar"] },
  "repetir-sem-trava": { arquivo: "scripts/analise-loja.js",
    de: "  var rodada = tomarRodada();\n  if (!rodada.ok) {\n    console.error(\"Há uma rodada", para: "  var rodada = { ok: true };\n  if (!rodada.ok) {\n    console.error(\"Há uma rodada", grupos: ["rodar"] },
  "sem-variante-sem-destino": { arquivo: "scripts/analise-loja.js",
    de: "    semVariante: indice(painel.semVariante),", para: "    semVariante: {},", grupos: ["classificar"] },
  "opcao-a-confirmar-vira-conferida": { arquivo: "scripts/analise-loja.js",
    de: "    return !opcaoAConfirmar(f);", para: "    return true;", grupos: ["classificar"] },
  "nao-achei-sem-conferir-login": { arquivo: "scripts/analise-loja.js",
    de: "  if (logado.estado === \"aceita\") return false;\n  console.error(\"Não deu para confirmar que você está logado na Joom Pulse (\" + (logado.motivo", para: "  if (true) return false;\n  console.error(\"Não deu para confirmar que você está logado na Joom Pulse (\" + (logado.motivo", grupos: ["listar"] },
  "fatia-fora-da-selecao": { arquivo: "scripts/analise-loja.js",
    de: "  var data = lista.bruto.data.filter(function (l) { return querer[l[i.id]]; })",
    para: "  var data = lista.bruto.data.slice(0, ids.length)", grupos: ["rodar"] }
};

var argMut = process.argv.indexOf("--mutacao");
var MUTACAO = argMut >= 0 ? process.argv[argMut + 1] : null;
/* --copia roda TODOS os casos sobre a cópia descartável, sem defeito nenhum.
   Existe porque uma mutação só prova alguma coisa se a cópia, intacta, passa:
   na primeira versão a cópia não levava scripts/etapas-lista.js, a passada
   morria por módulo ausente, e a mutação da visão "reprovava" por isso — teria
   reprovado com ou sem o defeito. */
var SO_COPIA = process.argv.indexOf("--copia") >= 0;
var COM_MUTACOES = process.argv.indexOf("--mutacoes") >= 0 || String(process.env.CI || "").toLowerCase() === "true";
var RAIZ = RAIZ_REAL;

if (MUTACAO || SO_COPIA) {
  var m = MUTACAO ? MUTACOES[MUTACAO] : null;
  if (MUTACAO && !m) { console.error("mutação desconhecida: " + MUTACAO); process.exit(2); }
  /* cópia descartável do que o script alcança; o defeito entra só nela */
  RAIZ = path.join(tmp, "copia");
  ["nucleo", "scripts", "config"].forEach(function (d) { fs.mkdirSync(path.join(RAIZ, d), { recursive: true }); });
  fs.readdirSync(path.join(RAIZ_REAL, "nucleo")).forEach(function (n) {
    if (/\.js$/.test(n) || n === "parceria.json") fs.copyFileSync(path.join(RAIZ_REAL, "nucleo", n), path.join(RAIZ, "nucleo", n));
  });
  fs.readdirSync(path.join(RAIZ_REAL, "config")).forEach(function (n) {
    if (/\.padrao\.json$/.test(n)) fs.copyFileSync(path.join(RAIZ_REAL, "config", n), path.join(RAIZ, "config", n));
  });
  /* todos os scripts, não uma lista escolhida a dedo: foi a lista que deixou
     uma dependência para trás */
  fs.readdirSync(path.join(RAIZ_REAL, "scripts")).forEach(function (n) {
    if (/\.js$/.test(n)) fs.copyFileSync(path.join(RAIZ_REAL, "scripts", n), path.join(RAIZ, "scripts", n));
  });
}
if (MUTACAO) {
  var m = MUTACOES[MUTACAO];
  var alvoMut = path.join(RAIZ, m.arquivo);
  var fonte = fs.readFileSync(alvoMut, "utf8").replace(/\r\n/g, "\n");
  if (fonte.split(m.de).length !== 2) {
    console.error("a mutação " + MUTACAO + " não achou o trecho que ia alterar — a trava ficou para trás do código");
    process.exit(2);
  }
  fs.writeFileSync(alvoMut, fonte.replace(m.de, m.para), "utf8");
}

var GRUPOS = MUTACAO ? MUTACOES[MUTACAO].grupos : null;
function roda(grupo) { return !GRUPOS || GRUPOS.indexOf(grupo) >= 0; }

var SESSAO = path.join(tmp, "sessao-pulse.json");
fs.writeFileSync(SESSAO, JSON.stringify({ cookies: [{ name: "s", value: "x", domain: "127.0.0.1", path: "/",
  expires: -1, httpOnly: false, secure: false, sameSite: "Lax" }], origins: [] }), "utf8");
/* A sessão falsa entra ANTES de carregar o módulo: parte dos casos chama a
   leitura da loja neste mesmo processo (cada processo novo paga ~1 s só para
   carregar o cliente HTTP), e o arquivo de sessão é lido na carga. */
process.env.JOOM_PULSE_SESSAO = SESSAO;
/* a cópia mutada mora fora do projeto e não acha as dependências sozinha */
process.env.NODE_PATH = path.join(RAIZ_REAL, "node_modules");
require("module").Module._initPaths();

var ALVO = path.join(RAIZ, "scripts", "analise-loja.js");
var A = require(ALVO);
var Loja = require(path.join(RAIZ, "nucleo", "loja-pulse.js"));

/* ------------------------------------------------------------ utilidades */

var erros = 0, casos = 0;
function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}
function lerJson(p) { return JSON.parse(fs.readFileSync(p, "utf8")); }
function existe(p) { return fs.existsSync(p); }
function lerOuNada(p) { try { return fs.readFileSync(p, "utf8"); } catch (e) { return null; } }
/* preparar um caso não pode derrubar a trava: numa mutação o arquivo pode já ter
   sumido, e isso tem de aparecer como caso reprovado, não como exceção */
function envelhecer(p, quando) { try { fs.utimesSync(p, quando, quando); } catch (e) { /* o caso seguinte acusa */ } }

var LOJAS = path.join(tmp, "lojas");
var FILA = path.join(tmp, "fila");
var PAINEL = path.join(tmp, "data.js");
var CHAMADAS = path.join(tmp, "chamadas.jsonl");

var base = null;
function ambiente(extra) {
  return Object.assign({}, process.env, {
    JOOM_PULSE_BASE: base, JOOM_PULSE_SESSAO: SESSAO,
    JOOM_LOJAS_DIR: LOJAS, JOOM_LOJA_DATA: PAINEL, JOOM_LOJA_FILA_DIR: FILA,
    JOOM_LOJA_PASSADA: ESPIA, JOOM_ESPIA_SAIDA: CHAMADAS, JOOM_ESPIA_MODO: "ok",
    JOOM_LOJA_TETO_DIA: "",
    /* a cópia mutada mora fora do projeto e não acha as dependências sozinha */
    NODE_PATH: path.join(RAIZ_REAL, "node_modules")
  }, extra || {});
}
/* assíncrono de propósito: o servidor falso mora NESTE processo, e uma
   chamada síncrona o deixaria sem responder a quem acabou de ser lançado */
function cmd(args, extra) {
  return new Promise(function (resolve) {
    cp.execFile(process.execPath, [ALVO].concat(args), { env: ambiente(extra), encoding: "utf8" },
      function (e, out, err) {
        resolve({ codigo: e ? (typeof e.code === "number" ? e.code : 99) : 0, saida: String(out) + String(err) });
      });
  });
}

/* ------------------------------------------------- a Joom Pulse de mentira */

var GRANDE = "111", PEQUENA = "222";
function anuncio(i, mais) {
  return Object.assign({ id: "MLB90000" + String(i).padStart(3, "0"), productName: "Produto " + i,
    productImage: "https://imagens.exemplo.test/foto-" + i + ".jpg", merchantName: "LOJA GRANDE",
    merchantCategoryL1: "Ferramentas", merchantCategoryL2: "Manuais", listingStatus: "active",
    listingType: "gold_special", productId: "MLB-90000" + String(i).padStart(3, "0"),
    /* medida como TEXTO, que é como o dashboard devolve */
    priceAmount: "100", priceAmountHistoricMin: "90",
    orderCount1m: String(1000 - i), reviewsCount: "10", reviewsRating: "4.5" }, mais || {});
}
var CATALOGO = {};
CATALOGO[GRANDE] = [];
for (var k = 1; k <= 230; k++) CATALOGO[GRANDE].push(anuncio(k));
/* a loja pequena tem um caso de cada gaveta da sugestão */
CATALOGO[PEQUENA] = [
  anuncio(301, { merchantName: "CASA BOA", priceAmount: "100", orderCount1m: "10" }),   /* 1.000 */
  anuncio(302, { merchantName: "CASA BOA", priceAmount: "20", orderCount1m: "200" }),   /* 4.000 */
  anuncio(303, { merchantName: "CASA BOA", priceAmount: "500", orderCount1m: "1" }),    /*   500 */
  anuncio(304, { merchantName: "CASA BOA", priceAmount: "90", orderCount1m: "0" }),     /* zero medido */
  anuncio(305, { merchantName: "CASA BOA", priceAmount: "90", orderCount1m: null }),    /* sem estimativa */
  anuncio(306, { merchantName: "CASA BOA", priceAmount: "30", orderCount1m: "5",
    productImage: "https://imagens.exemplo.test/foto-302.jpg" }),                        /* mesma foto do 302 */
  anuncio(307, { merchantName: "CASA BOA", priceAmount: "70", orderCount1m: "50", listingStatus: "paused" }),
  anuncio(308, { merchantName: "CASA BOA", priceAmount: "70", orderCount1m: "50", productImage: null })
];
/* uma loja cujas linhas chegam sem o código do anúncio */
var SEM_CODIGO = "555";
CATALOGO[SEM_CODIGO] = [anuncio(501, { id: null }), anuncio(502, { id: null })];
/* vendedor que o retrato de lojas não conhece, mas que tem anúncio */
var FORA_DO_RETRATO = "777";
CATALOGO[FORA_DO_RETRATO] = [anuncio(701), anuncio(702)];
var VITRINE = [
  { shopId: GRANDE, shopName: "LOJA GRANDE", eshopName: "Vitrine Grande", listingsCount: "230" },
  { shopId: PEQUENA, shopName: "CASA BOA", eshopName: "Casa Boa Utilidades", listingsCount: "8" },
  { shopId: "333", shopName: "CASA BOA 2", eshopName: "Outra Vitrine", listingsCount: "3" },
  { shopId: "444", shopName: "OUTRACASA", eshopName: "Casa Boa", listingsCount: "2" },
  /* no cadastro, sem contagem de anúncios, e sem nenhum anúncio no cubo */
  { shopId: "445", shopName: "LOJA VAZIA", eshopName: "Loja Vazia", listingsCount: null },
  /* o cadastro diz 12 anúncios e o cubo de produtos não devolve nenhum */
  { shopId: "888", shopName: "CADASTRO SEM LISTA", eshopName: "Cadastro Sem Lista", listingsCount: "12" }
];

var modo = { lojas: "uma", paginacao: "certa", conta: "logada" };
var consultas = [];

function responderCubo(q) {
  var cubo = String((q.dimensions || q.measures)[0]).split(".")[0];
  var chaves = (q.dimensions || []).concat(q.measures || []);
  function linhas(objs) {
    return objs.map(function (o) {
      var l = {};
      chaves.forEach(function (c) { l[c] = o[c.split(".")[1]] === undefined ? null : o[c.split(".")[1]]; });
      return l;
    });
  }
  function filtro(membro) {
    var achado = null;
    (function ver(fs2) { (fs2 || []).forEach(function (f) { if (f.or) ver(f.or); else if (f.member === cubo + "." + membro) achado = f; }); })(q.filters);
    return achado;
  }
  var todos = [];
  if (cubo === "MlbProductsSortedByShopId") {
    todos = (CATALOGO[filtro("shopId").values[0]] || []).slice();
    if (modo.paginacao === "curta") todos = todos.slice(0, 180);   /* o total continua dizendo 230 */
  } else if (cubo === "MlbSellersSnapshot") {
    var porId = filtro("shopId"), porNome = filtro("shopName");
    todos = VITRINE.filter(function (v) {
      if (porId) return v.shopId === porId.values[0];
      var t = String(porNome.values[0]).toLowerCase();
      return v.shopName.toLowerCase().indexOf(t) >= 0 || v.eshopName.toLowerCase().indexOf(t) >= 0;
    });
  } else if (cubo === "MlbProductsSortedByItemId") {
    var idA = filtro("id").values[0];
    /* um anúncio que existe, de uma loja cuja lista não vem */
    if (idA === "MLB90000999") todos.push({ shopId: "666", merchantName: "LOJA SEM LISTA", orderCount1m: "3" });
    Object.keys(CATALOGO).forEach(function (s) {
      CATALOGO[s].forEach(function (a) { if (a.id === idA) todos.push(Object.assign({ shopId: s }, a)); });
    });
  } else if (cubo === "MlbProductsSortedByProductId") {
    /* um produto de catálogo vendido por duas lojas */
    if (filtro("productId").values[0] === "MLB555") {
      todos = [{ shopId: GRANDE, merchantName: "LOJA GRANDE", orderCount1m: "9" },
               { shopId: PEQUENA, merchantName: "CASA BOA", orderCount1m: "4" }];
    }
  }
  var total = cubo === "MlbProductsSortedByShopId" && modo.paginacao === "curta" ? 230 : todos.length;
  var inicio = modo.paginacao === "repete" ? 0 : (q.offset || 0);   /* "repete" ignora o offset */
  var pagina = todos.slice(inicio, inicio + (q.limit || 100));
  consultas.push({ cubo: cubo, limit: q.limit, offset: q.offset || 0 });
  var r = { query: { dimensions: q.dimensions || [], measures: q.measures || [] }, data: linhas(pagina),
    lastRefreshTime: "2026-11-12T03:00:00.000Z" };
  if (q.total) r.total = total;
  return { queryType: "regularQuery", results: [r] };
}

var servidor = http.createServer(function (req, res) {
  var u = new URL(req.url, "http://x");
  function json(codigo, corpo) {
    res.writeHead(codigo, { "content-type": "application/json" });
    res.end(JSON.stringify(corpo));
  }
  if (u.pathname === "/backend/users/selfOrAnonymous") {
    return json(200, { payload: { anonymous: modo.conta !== "logada" } });
  }
  if (u.pathname === Loja.ROTA_LOJAS) {
    if (modo.lojas === "nenhuma") return json(200, { payload: { items: [], availableToConnect: 1 } });
    if (modo.lojas === "formato") return json(200, { payload: { lojas: "mudou de nome" } });
    if (modo.lojas === "caiu") return json(401, { error: "unauthorized" });
    return json(200, { payload: { items: [{ id: "conexao-1", sellerId: Number(PEQUENA), name: "CASA BOA" }], availableToConnect: 0 } });
  }
  if (u.pathname === "/dashboard/cubejs-api/v1/load") {
    try { return json(200, responderCubo(JSON.parse(u.searchParams.get("query")))); }
    catch (e) { return json(200, { error: "consulta que o servidor de teste não conhece: " + e.message }); }
  }
  json(404, { error: "rota desconhecida" });
});

/* ------------------------------------------------------ o espião da passada */

var ESPIA = path.join(tmp, "espia-passada.js");
fs.writeFileSync(ESPIA, [
  'var fs = require("fs"), path = require("path");',
  'var arq = process.argv[2], fatia = JSON.parse(fs.readFileSync(arq, "utf8"));',
  'var modo = process.env.JOOM_ESPIA_MODO;',
  'if (modo === "trava") process.exit(75);   /* outra busca tomou a trava: nada foi consultado */',
  'if (modo === "sem-gravar") { console.error("Não deu para gravar na pasta do IAnalytic (de mentira)."); process.exit(76); }',
  'fs.appendFileSync(process.env.JOOM_ESPIA_SAIDA, JSON.stringify({ ids: fatia.ids, colunas: fatia.bruto.columns,',
  '  idsDoBruto: fatia.bruto.data.map(function (l) { return l[0]; }), modo: modo }) + "\\n", "utf8");',
  'if (modo === "falha") { console.error("falhei de propósito"); process.exit(1); }',
  'fatia.pedido = modo === "painel-velho" ? "PEDIDO-VELHO" : "PEDIDO-" + fatia.ids[0];',
  'fs.writeFileSync(arq, JSON.stringify(fatia), "utf8");',
  'if (modo === "painel-velho") process.exit(0);   /* não reescreve o painel */',
  'var refs = {}; fatia.ids.forEach(function (id) { refs[id] = [{ id: id }]; });',
  'fs.mkdirSync(process.env.JOOM_LOJA_FILA_DIR, { recursive: true });',
  'fs.writeFileSync(path.join(process.env.JOOM_LOJA_FILA_DIR, "referencias.json"), JSON.stringify(refs), "utf8");',
  'var d = { pedido: modo === "outro-pedido" ? "PEDIDO-DE-OUTRA-BUSCA" : fatia.pedido, achados: [], semIdentidade: [],',
  '  abaixoDaMargem: [], abaixoDaDemanda: [], semMedida: [], visaoReprovou: [], semFornecedor: [], falhasFornecedor: [] };',
  '/* um destino diferente por posição na fatia */',
  'fatia.ids.forEach(function (id, k) {',
  '  var x = { id: id, venda: { demanda: { aprovacao: "pendente" } }, custo: { fornecedores: [{ naoConferido: true }] } };',
  '  if (k === 0) d.semIdentidade.push(x);',
  '  else if (k === 1) { x.contribuicaoAferida = 12.34; d.abaixoDaMargem.push(x); }',
  '  else if (k === 2) d.semFornecedor.push(x);',
  '  else if (k === 3) d.falhasFornecedor.push(x);',
  '  else if (k === 4) { /* some: não aparece em lista nenhuma */ }',
  '  else d.semIdentidade.push(x);',
  '});',
  'fs.writeFileSync(process.env.JOOM_LOJA_DATA, "window.JOOM_DATA = " + JSON.stringify(d) + ";\\n", "utf8");',
  ''
].join("\n"), "utf8");
function chamadas() {
  try { return fs.readFileSync(CHAMADAS, "utf8").trim().split("\n").filter(Boolean).map(function (l) { return JSON.parse(l); }); }
  catch (e) { return []; }
}
function limpar() {
  [LOJAS, FILA].forEach(function (d) { fs.rmSync(d, { recursive: true, force: true }); });
  [PAINEL, CHAMADAS].forEach(function (f) { fs.rmSync(f, { force: true }); });
  consultas = [];
  modo = { lojas: "uma", paginacao: "certa", conta: "logada" };
}

/* ================================================================ os casos */

function casosPuros() {
  if (roda("entrada")) {
    console.log("\na entrada da loja é reconhecida sem rede");
    var c = Loja.classificarEntrada;
    conferir("número é vendedor", c("998877"), { tipo: "vendedor", valor: "998877" });
    conferir("link de listagem com _CustId_ é vendedor",
      c("https://lista.mercadolivre.com.br/_CustId_998877"), { tipo: "vendedor", valor: "998877" });
    conferir("código de anúncio com hífen", c("MLB-1234567890"), { tipo: "anuncio", valor: "MLB1234567890" });
    conferir("link de anúncio",
      c("https://produto.mercadolivre.com.br/MLB-1234567890-disco-de-corte-_JM"), { tipo: "anuncio", valor: "MLB1234567890" });
    conferir("link de catálogo NÃO é anúncio (vários vendedores)",
      c("https://www.mercadolivre.com.br/disco/p/MLB12345678"), { tipo: "catalogo", valor: "MLB12345678" });
    conferir("link do perfil vira nome, com + virando espaço",
      c("https://perfil.mercadolivre.com.br/CASA+BOA"), { tipo: "nome", valor: "CASA BOA" });
    conferir("link de loja vira nome", c("https://www.mercadolivre.com.br/loja/casa-boa"), { tipo: "nome", valor: "casa-boa" });
    conferir("texto livre é nome", c("  Casa Boa  "), { tipo: "nome", valor: "Casa Boa" });
    conferir("link que não é de loja não vira nome",
      c("https://www.mercadolivre.com.br/ofertas").tipo, "desconhecido");
    conferir("vazio é vazio", c("  "), { tipo: "vazio" });
  }

  if (roda("sugerir")) {
    console.log("\na sugestão ordena por receita estimada e diz o motivo de cada um");
    var lista = A.montarLista({
      columns: Loja.DIMENSOES.concat(Loja.MEDIDAS),
      data: CATALOGO[PEQUENA].map(function (a) {
        return Loja.DIMENSOES.concat(Loja.MEDIDAS).map(function (col) {
          var v = a[col];
          return Loja.MEDIDAS.indexOf(col) >= 0 && v != null ? Number(v) : v;
        });
      })
    });
    var s = A.sugerir(lista.anuncios, { quantos: 2 });
    conferir("ordem: vendas × preço, do maior para o menor",
      s.sugeridos.map(function (x) { return [x.id, x.pontos]; }), [["MLB90000302", 4000], ["MLB90000301", 1000]]);
    conferir("o motivo carrega a conta e diz que é estimativa",
      /200 venda\(s\) × R\$ 20,00/.test(s.sugeridos[0].motivo) && /estimativa da Joom Pulse/.test(s.sugeridos[0].motivo), true);
    function motivoDe(id) { return (s.naoSugeridos.filter(function (n) { return n.id === id; })[0] || {}).motivo || null; }
    conferir("quem vende mas ficou além do corte tem motivo próprio",
      /abaixo dos 2 primeiros/.test(motivoDe("MLB90000303")), true);
    conferir("zero medido: 'nenhuma venda estimada'", motivoDe("MLB90000304"), "nenhuma venda estimada no mês");
    conferir("estimativa AUSENTE não é zero: gaveta e motivo diferentes",
      [s.contadores.semEstimativa, s.contadores.semVendaEstimada, /não tem estimativa/.test(motivoDe("MLB90000305"))], [1, 1, true]);
    conferir("mesma foto de outro anúncio não é sugerida duas vezes",
      /mesma foto do anúncio MLB90000302/.test(motivoDe("MLB90000306")), true);
    conferir("inativo fica de fora com o motivo", /inativo/.test(motivoDe("MLB90000307")), true);
    conferir("sem foto fica de fora com o motivo", motivoDe("MLB90000308"), "sem foto na Joom Pulse");
    var ct = s.contadores;
    conferir("todo anúncio da lista tem destino (a soma fecha)",
      ct.sugeridos + ct.alemDoCorte + ct.mesmaFoto + ct.semVendaEstimada + ct.semEstimativa + ct.tiradosPorVoce + ct.naoPodemSerAnalisados,
      ct.naLista);
    conferir("lista cortada pelo limite não diz 'nº 1 da loja'",
      /dos 8 lidos \(a lista foi cortada pelo limite\)/.test(A.sugerir(lista.anuncios, { quantos: 1, listaCortada: true }).sugeridos[0].motivo), true);
    conferir("a posição diz que conta só quem pode ser analisado",
      /nº 1 entre os anúncios da loja que podem ser analisados/.test(s.sugeridos[0].motivo), true);

    var listaObj = { loja: { sellerId: PEQUENA }, anuncios: lista.anuncios, cortadoPeloLimite: false };
    var sel = A.montarSelecao(listaObj, null, { quantos: 2 });
    A.tirarDaSelecao(listaObj, sel, ["MLB90000302"]);
    var inc = A.incluirNaSelecao(listaObj, sel, ["MLB90000305", "MLB90000308", "MLB99999999"]);
    conferir("incluir à mão: aceita o sem estimativa, recusa o sem foto e o de fora da loja",
      [inc.incluidos, inc.recusados.map(function (r) { return r.id; })], [["MLB90000305"], ["MLB90000308", "MLB99999999"]]);
    var de_novo = A.montarSelecao(listaObj, sel, { quantos: 2 });
    conferir("refazer a sugestão não desfaz a edição: o tirado não volta, o incluído fica",
      de_novo.itens.map(function (i) { return i.id + ":" + i.origem; }),
      ["MLB90000301:sugestao", "MLB90000303:sugestao", "MLB90000305:manual"]);
  }

  if (roda("sugerir")) {
    console.log("\na escolha manual sobrevive a entrar e sair da sugestão");
    var ads = [1, 2, 3].map(function (n) {
      return { id: "MLB" + n, nome: "P" + n, imagem: "f" + n, situacao: "active", preco: 10, vendasMes: 40 - n * 10 };
    });
    var lj = { loja: { sellerId: "9" }, anuncios: ads, cortadoPeloLimite: false };
    var s1 = A.montarSelecao(lj, null, { quantos: 1 });
    A.incluirNaSelecao(lj, s1, ["MLB2"]);
    var s2 = A.montarSelecao(lj, s1, { quantos: 2 });      /* o MLB2 agora TAMBÉM é sugerido */
    var s3 = A.montarSelecao(lj, s2, { quantos: 1 });      /* e deixa de ser */
    conferir("escolhido à mão, depois sugerido, depois fora da sugestão: continua na seleção",
      [s1.itens.map(function (i) { return i.id; }), s2.itens.map(function (i) { return i.id; }), s3.itens.map(function (i) { return i.id + ":" + i.origem; })],
      [["MLB1", "MLB2"], ["MLB1", "MLB2"], ["MLB1:sugestao", "MLB2:manual"]]);
    conferir("enquanto é sugerido, o item diz que também foi escolhido por você",
      s2.itens[1].escolhidoPorVoce, true);
    A.incluirNaSelecao(lj, s3, ["MLB1"]);                   /* escolher quem JÁ está como sugestão registra a decisão */
    var s4 = A.montarSelecao(lj, s3, { quantos: 1 });
    A.tirarDaSelecao(lj, s4, ["MLB2"]);
    var s5 = A.montarSelecao(lj, s4, { quantos: 3 });
    conferir("tirar desfaz a escolha manual, e o tirado não volta nem como sugestão",
      [s4.manuais, s5.itens.map(function (i) { return i.id; })], [["MLB1"], ["MLB1", "MLB3"]]);
  }

  if (roda("sugerir")) {
    /* revisão de 12/11 (6ª rodada): a lista refeita com --limite é cortada
       pelas vendas, e o --sugerir apagava a decisão sobre quem ficou de fora.
       Listando a loja inteira de novo, o tirado voltava como sugerido. */
    console.log("\na decisão à mão sobrevive a uma lista cortada pelo limite");
    var anunciosAD = [["MLBA", 40], ["MLBB", 30], ["MLBC", 20], ["MLBD", 1]].map(function (p) {
      return { id: p[0], nome: p[0], imagem: "f" + p[0], situacao: "active", preco: 10, vendasMes: p[1] };
    });
    var inteira = { loja: { sellerId: "7" }, anuncios: anunciosAD, cortadoPeloLimite: false };
    var cortada = { loja: { sellerId: "7" }, anuncios: anunciosAD.slice(0, 2), cortadoPeloLimite: true, limite: 2 };
    var l1 = A.montarSelecao(inteira, null, { quantos: 3 });
    A.tirarDaSelecao(inteira, l1, ["MLBC"]);
    A.incluirNaSelecao(inteira, l1, ["MLBD"]);
    var l2 = A.montarSelecao(cortada, l1, { quantos: 3 });
    var l3 = A.montarSelecao(inteira, l2, { quantos: 3 });
    conferir("tirado e incluído fora da lista cortada continuam registrados (e a seleção diz que estão fora desta listagem)",
      [l2.tirados, l2.manuais, (l2.foraDestaListagem || []).map(function (x) { return x.id + ":" + x.decisao; })],
      [["MLBC"], ["MLBD"], ["MLBC:tirado", "MLBD:incluido"]]);
    conferir("listando a loja inteira de novo: o tirado NÃO volta, o incluído à mão volta",
      l3.itens.map(function (i) { return i.id + ":" + !!i.escolhidoPorVoce; }), ["MLBA:false", "MLBB:false", "MLBD:true"]);
    conferir("o selecionado que ficou fora do limite não é dado como 'fora da loja'",
      A.impedidosAgora(cortada, { itens: [{ id: "MLBD" }] }).MLBD, "ficou fora do limite desta listagem (a lista foi lida com --limite 2)");
    conferir("na lista inteira, quem sumiu continua 'não está mais na lista da loja'",
      A.impedidosAgora(inteira, { itens: [{ id: "MLBZ" }] }).MLBZ, "não está mais na lista da loja");
  }

  if (roda("classificar")) {
    console.log("\no destino de cada anúncio depois da 1ª passada");
    function item(id, mais) { return Object.assign({ id: id, venda: { demanda: { aprovacao: "aprovado" } }, custo: { fornecedores: [{}] } }, mais || {}); }
    var painel = {
      achados: [item("A1"), item("A2", { custo: { fornecedores: [{ conferencia: { aprovado: true } }] } })],
      semIdentidade: [item("S1", { venda: { demanda: { aprovacao: "pendente" } } }),
        item("K2", { custo: { fornecedores: [{ quantidade: { aConfirmar: "o anúncio entrega 50 peças por venda e a variante não diz quantidade" } }] } })],
      abaixoDaMargem: [item("M1", { contribuicaoAferida: 12.34 }), item("M2", { contribuicaoAferida: 18 }),
        item("K1", { contribuicaoAferida: 9, custo: { fornecedores: [{ quantidade: { aConfirmar: "o fornecedor vende em conjunto de 10 e o título não diz quantas peças" } }] } })],
      abaixoDaDemanda: [item("D1")], semMedida: [item("ME1")], visaoReprovou: [],
      semFornecedor: [item("F1"), item("X1")],
      falhasFornecedor: [item("X1"), item("S1"), item("M2")]
    };
    var refs = { A1: [{ id: "A1" }, { id: "A1B" }], A2: [{ id: "A2" }], S1: [{ id: "S1" }], M1: [{ id: "M1" }],
      M2: [{ id: "M2" }], K1: [{ id: "K1" }], K2: [{ id: "K2" }], D1: [{ id: "D1" }], ME1: [{ id: "ME1" }], F1: [{ id: "F1" }], X1: [{ id: "X1" }], SUMIU: [{ id: "SUMIU" }] };
    var r = A.classificar(painel, refs, ["A1", "A1B", "A2", "S1", "M1", "M2", "K1", "K2", "D1", "ME1", "F1", "X1", "SUMIU", "FORA"]);
    conferir("passou na conta SEM conferência não é analisado: é candidato, e pede a 2ª passada",
      [r.S1.situacao, r.S1.segundaPassada, r.A1.situacao, r.A1.segundaPassada],
      ["candidato-com-margem", true, "candidato-com-margem", true]);
    conferir("só quem tem a conferência aprovada sai como identidade confirmada",
      [r.A2.situacao, r.A2.segundaPassada], ["identidade-confirmada", false]);
    conferir("demanda pendente fica marcada (não vira zero nem aprovação)", [r.S1.demandaPendente, r.M1.demandaPendente], [true, undefined]);
    conferir("abaixo da margem guarda a contribuição que explica o corte",
      [r.M1.situacao, r.M1.contribuicaoPct, r.M1.segundaPassada], ["abaixo-da-margem", 12.34, false]);
    conferir("kit com a quantidade a confirmar e margem BAIXA não é corte definitivo: vira 'margem a confirmar' e segue",
      [r.K1.estado, r.K1.situacao, r.K1.segundaPassada, /conjunto de 10/.test(r.K1.motivo)], ["feito", "margem-a-confirmar", true, true]);
    conferir("kit com a quantidade a confirmar e margem ALTA não é 'a margem passa': é 'margem a confirmar'",
      [r.K2.situacao, /a margem passa/.test(r.K2.motivo), /não pode ser afirmada/.test(r.K2.motivo)], ["margem-a-confirmar", false, true]);
    conferir("sem quantidade a confirmar, o corte por margem continua sendo corte", [r.M1.situacao, r.M1.segundaPassada], ["abaixo-da-margem", false]);
    conferir("demanda, medida e sem fornecedor têm destino próprio",
      [r.D1.situacao, r.ME1.situacao, r.F1.situacao], ["abaixo-da-demanda", "sem-medida", "sem-fornecedor"]);
    conferir("falha de coleta NÃO é 'sem fornecedor', nem quando o painel lista o anúncio nas duas: volta para a fila",
      [r.X1.estado, r.X1.situacao], ["erro", undefined]);
    var soFalha = A.classificar({ falhasFornecedor: [{ id: "Z1" }] }, { Z1: [{ id: "Z1" }] }, ["Z1"]);
    conferir("anúncio que só aparece entre as falhas de coleta também volta como erro", soFalha.Z1.estado, "erro");
    conferir("coleta incompleta com resultado a FAVOR segue, marcada como incompleta", [r.S1.estado, r.S1.coletaComFalha], ["feito", true]);
    conferir("coleta incompleta NÃO dá corte definitivo: 'abaixo da margem' com candidato sem preço volta para a fila",
      [r.M2.estado, r.M2.situacao, /incompleta/.test(r.M2.motivo)], ["erro", undefined, true]);
    var cont = A.contar({ itens: [{ id: "S1" }, { id: "M2" }] }, { itens: { S1: r.S1, M2: r.M2 } });
    conferir("e o resumo conta as duas coisas: 1 com erro, 1 feita com a coleta incompleta",
      [cont.comErro, cont.primeiraPassadaFeita, cont.coletaIncompleta], [1, 1, 1]);
    conferir("anúncio que o painel não menciona é erro, nunca 'feito'", r.SUMIU.estado, "erro");
    conferir("anúncio que não entrou na fila é erro", r.FORA.estado, "erro");
    conferir("anúncio que a fila juntou com outro NÃO herda o veredito dele: volta para ser medido por conta própria",
      [r.A1B.estado, r.A1B.agrupadoCom, r.A1B.situacao], ["erro", "A1", undefined]);
    var semConta = A.classificar({ abaixoDaMargem: [item("NC1", { contribuicaoAferida: null })] }, { NC1: [{ id: "NC1" }] }, ["NC1"]);
    conferir("'abaixo da margem' SEM conta (faltou preço ou custo) não é corte: margem não medida, volta para a fila",
      [semConta.NC1.estado, semConta.NC1.situacao, /sem conta possível/.test(semConta.NC1.motivo)], ["erro", undefined, true]);
    var deOpcao = A.classificar({
      achados: [item("V2", { custo: { fornecedores: [{ visaoMatch: true, varianteDe: 4, varianteConferida: null }] } }),
        item("V3", { custo: { fornecedores: [{ visaoMatch: true, varianteDe: 4, varianteConferida: { status: "confirmada" } }] } })],
      semVariante: [item("V1")] }, { V1: [{ id: "V1" }], V2: [{ id: "V2" }], V3: [{ id: "V3" }] }, ["V1", "V2", "V3"]);
    conferir("cortado por opção de compra sem confirmação tem destino escrito (não é 'o painel não diz'), e não volta para a fila",
      [deOpcao.V1.estado, deOpcao.V1.situacao, /opção de compra/.test(deOpcao.V1.motivo)], ["feito", "sem-opcao-confirmada", true]);
    conferir("destaque conferido por foto com a opção de compra A CONFIRMAR não é 'identidade já conferida': segue para a 2ª passada; com a opção confirmada, é",
      [deOpcao.V2.situacao, deOpcao.V2.segundaPassada, deOpcao.V3.situacao, deOpcao.V3.segundaPassada],
      ["foto-conferida-opcao-a-confirmar", true, "identidade-confirmada", false]);
    conferir("conferido por foto com a opção a confirmar não diz 'falta conferir a identidade': diz que falta a opção",
      [/falta conferir a identidade/.test(A.NOME_DA_SITUACAO[deOpcao.V2.situacao]), /opção de compra/.test(A.NOME_DA_SITUACAO[deOpcao.V2.situacao]), deOpcao.V2.opcaoAConfirmar],
      [false, true, true]);
    /* 9ª rodada (13/11): a situação "foto conferida, opção pendente" tem de
       passar pela checagem do kit como as outras, e o corte por demanda não
       vira "margem a confirmar" por causa da quantidade */
    var kitFoto = A.classificar({
      achados: [item("VK", { custo: { fornecedores: [{ visaoMatch: true, varianteDe: 4, varianteConferida: null,
        quantidade: { aConfirmar: "o anúncio entrega 50 peças por venda e a variante do fornecedor não diz quantidade" } }] } })],
      abaixoDaDemanda: [item("DK", { custo: { fornecedores: [{ quantidade: { aConfirmar: "o fornecedor vende em conjunto de 10" } }] } })],
      semIdentidade: [item("SN", { custo: { fornecedores: [{ opcoesNaoRegistradas: true }] } })]
    }, { VK: [{ id: "VK" }], DK: [{ id: "DK" }], SN: [{ id: "SN" }] }, ["VK", "DK", "SN"]);
    conferir("kit com foto conferida, opção pendente e quantidade a confirmar: margem a confirmar, sem 'a margem passa' e sem 'identidade não conferida'",
      [kitFoto.VK.situacao, /a margem passa/.test(kitFoto.VK.motivo), /identidade não conferida/.test(kitFoto.VK.motivo), /50 peças/.test(kitFoto.VK.quantidadeAConfirmar || "")],
      ["margem-a-confirmar", false, false, true]);
    conferir("corte por demanda com a quantidade a confirmar continua corte por demanda, e o motivo não afirma margem",
      [kitFoto.DK.situacao, kitFoto.DK.segundaPassada, /a margem passa/.test(kitFoto.DK.motivo), /conjunto de 10/.test(kitFoto.DK.quantidadeAConfirmar || "")],
      ["abaixo-da-demanda", false, false, true]);
    conferir("nenhum motivo gravado diz 'a margem passa' com a opção de compra pendente",
      [/a margem passa/.test(deOpcao.V2.motivo), /a margem passa/.test(kitFoto.SN.motivo)], [false, false]);
    conferir("opção a confirmar sem o número de opções não escreve 'null' nem 'undefined'", /null|undefined/.test(A.classificar({
      abaixoDaMargem: [item("SN2", { contribuicaoAferida: 3, custo: { fornecedores: [{ opcoesNaoRegistradas: true }] } })] }, { SN2: [{ id: "SN2" }] }, ["SN2"]).SN2.motivo), false);
    /* 10ª rodada (13/11): a medida "sem" (o anúncio declara uma medida e
       nenhuma opção do fornecedor diz a dela) é a mesma classe da quantidade
       e da opção — o card e o relatório já a tratam como pendência */
    var semMed = { alvo: "115 mm", status: "sem" };
    var med = A.classificar({
      abaixoDaMargem: [item("ME2", { contribuicaoAferida: 9, custo: { fornecedores: [{ medida: semMed }] } })],
      achados: [item("ME3", { custo: { fornecedores: [{ medida: semMed }] } }),
        item("ME4", { custo: { fornecedores: [{ visaoMatch: true, medida: semMed }] } })],
      abaixoDaDemanda: [item("ME5", { custo: { fornecedores: [{ medida: semMed }] } })]
    }, { ME2: [{ id: "ME2" }], ME3: [{ id: "ME3" }], ME4: [{ id: "ME4" }], ME5: [{ id: "ME5" }] }, ["ME2", "ME3", "ME4", "ME5"]);
    conferir("'abaixo da margem' com a medida a confirmar não é corte: margem a confirmar, 2ª passada, e diz a medida",
      [med.ME2.situacao, med.ME2.segundaPassada, /115 mm/.test(med.ME2.motivo), /115 mm/.test(med.ME2.medidaAConfirmar || "")], ["margem-a-confirmar", true, true, true]);
    conferir("candidato e identidade conferida com a medida a confirmar: margem a confirmar, sem 'a margem passa'",
      [med.ME3.situacao, /a margem passa/.test(med.ME3.motivo), med.ME4.situacao, /a margem passa|passou na margem/.test(med.ME4.motivo)],
      ["margem-a-confirmar", false, "margem-a-confirmar", false]);
    conferir("corte por demanda com a medida a confirmar continua corte, e o motivo não afirma margem",
      [med.ME5.situacao, med.ME5.segundaPassada, /a margem passa/.test(med.ME5.motivo)], ["abaixo-da-demanda", false, false]);
    var comFoto = A.classificar({
      abaixoDaMargem: [item("FM1", { contribuicaoAferida: 9, custo: { fornecedores: [{ visaoMatch: true }] } })],
      abaixoDaDemanda: [item("FD1", { custo: { fornecedores: [{ visaoMatch: true }] } })]
    }, { FM1: [{ id: "FM1" }], FD1: [{ id: "FD1" }] }, ["FM1", "FD1"]);
    conferir("com a foto conferida numa conferência anterior, o corte não diz 'identidade não conferida'",
      [/identidade não conferida/.test(comFoto.FM1.motivo), /foto/.test(comFoto.FM1.motivo), /identidade não conferida/.test(comFoto.FD1.motivo), comFoto.FM1.fotoConferida, med.ME2.fotoConferida],
      [false, true, false, true, undefined]);
    var duas = A.classificar({ abaixoDaDemanda: [item("QM1", { custo: { fornecedores: [{ medida: semMed, quantidade: { aConfirmar: "o fornecedor vende em conjunto de 10" } }] } })] }, { QM1: [{ id: "QM1" }] }, ["QM1"]).QM1;
    conferir("o motivo do corte por demanda guarda as duas pendências", [/conjunto de 10/.test(duas.motivo), /115 mm/.test(duas.motivo)], [true, true]);
    conferir("margem a confirmar vinda de foto conferida diz que a foto foi conferida e a opção segue pendente",
      [/foto/.test(kitFoto.VK.motivo), /opção de compra/.test(kitFoto.VK.motivo)], [true, true]);
    /* revisão de 12/11 (7ª rodada): sem a visão, ninguém lê o nome das opções
       de compra, e o custo do destaque pode ser o de outra opção. Corte por
       margem calculado sobre ele não é definitivo — como a quantidade a confirmar. */
    var deOpcaoNaoLida = A.classificar({
      abaixoDaMargem: [item("OP1", { contribuicaoAferida: 4, custo: { fornecedores: [{ varianteDe: 4, varianteConferida: null, quantidade: { aConfirmar: null } }] } }),
        item("OP2", { contribuicaoAferida: 4, custo: { fornecedores: [{ varianteDe: 1 }] } })],
      semIdentidade: [item("OP3", { custo: { fornecedores: [{ varianteDe: 4, varianteConferida: null }] } })]
    }, { OP1: [{ id: "OP1" }], OP2: [{ id: "OP2" }], OP3: [{ id: "OP3" }] }, ["OP1", "OP2", "OP3"]);
    conferir("'abaixo da margem' com a opção de compra do destaque a confirmar NÃO é corte: margem a confirmar, segue para a 2ª passada",
      [deOpcaoNaoLida.OP1.situacao, deOpcaoNaoLida.OP1.segundaPassada, /opção de compra/.test(deOpcaoNaoLida.OP1.motivo)],
      ["opcao-a-confirmar", true, true]);
    conferir("com uma opção só, o corte por margem continua sendo corte",
      [deOpcaoNaoLida.OP2.situacao, deOpcaoNaoLida.OP2.segundaPassada], ["abaixo-da-margem", false]);
    conferir("candidato com margem e opção de compra a confirmar diz isso no motivo",
      [deOpcaoNaoLida.OP3.situacao, /opção de compra .*falta conferir se ela é o produto/.test(deOpcaoNaoLida.OP3.motivo)], ["candidato-com-margem", true]);
    conferir("e o resumo conta quem tem a opção de compra a confirmar (como conta o peso padrão)",
      [deOpcaoNaoLida.OP1.opcaoAConfirmar, deOpcaoNaoLida.OP2.opcaoAConfirmar, deOpcaoNaoLida.OP3.opcaoAConfirmar,
        A.contar({ itens: [{ id: "OP1" }, { id: "OP2" }, { id: "OP3" }] }, { itens: deOpcaoNaoLida }).opcaoAConfirmar], [true, undefined, true, 2]);
    var demandaOpcao = A.classificar({ abaixoDaDemanda: [item("OD1", { custo: { fornecedores: [{ varianteDe: 3 }] } })] }, { OD1: [{ id: "OD1" }] }, ["OD1"]).OD1;
    conferir("abaixo da demanda com a opção a confirmar: o corte fica, e o motivo não afirma que a margem passa",
      [demandaOpcao.situacao, /a margem passa/.test(demandaOpcao.motivo), demandaOpcao.opcaoAConfirmar], ["abaixo-da-demanda", false, true]);
    var semMemoria = A.classificar(painel, refs, ["S1"], false);
    conferir("quando a memória de custos não pôde ser lida, o destino diz que o peso não foi conferido (em vez de calar)",
      [semMemoria.S1.pesoNaoConferido, A.contar({ itens: [{ id: "S1" }] }, { itens: semMemoria }).pesoNaoConferido], [true, 1]);
    var comPeso = A.classificar(painel, refs, ["S1", "M1"], function (x) { return x.id === "S1"; });
    conferir("o destino guarda quem teve o frete pelo peso padrão, e o resumo conta",
      [comPeso.S1.pesoEstimado, comPeso.M1.pesoEstimado, A.contar({ itens: [{ id: "S1" }, { id: "M1" }] }, { itens: comPeso }).pesoEstimado], [true, undefined, 1]);
    conferir("'a margem passa' com o frete pelo peso padrão diz que depende dele (o card não pinta de verde)",
      [/peso padrão/.test(comPeso.S1.motivo), /peso padrão/.test(comPeso.M1.motivo)], [true, false]);
  }
}

async function casosDeListar() {
  if (!roda("listar")) return;
  console.log("\nlistar: a loja certa, inteira, ou erro");
  limpar();
  var r = await cmd(["--listar", "--loja", GRANDE]);
  var lista = existe(path.join(LOJAS, GRANDE, "lista.json")) ? lerJson(path.join(LOJAS, GRANDE, "lista.json")) : { anuncios: [] };
  var unicos = {};
  lista.anuncios.forEach(function (a) { unicos[a.id] = 1; });
  conferir("230 anúncios em 3 páginas, sem repetir nenhum",
    [r.codigo, lista.anuncios.length, Object.keys(unicos).length, lista.totalNaPulse, lista.cortadoPeloLimite,
      consultas.filter(function (q) { return q.cubo === "MlbProductsSortedByShopId"; }).map(function (q) { return q.offset; })],
    [0, 230, 230, 230, false, [0, 100, 200]]);
  conferir("medida que chega como texto vira número; nenhuma consulta de fornecedor é feita",
    [typeof (lista.anuncios[0] || {}).preco, typeof (lista.anuncios[0] || {}).vendasMes, chamadas().length], ["number", "number", 0]);

  var antes = fs.readFileSync(path.join(LOJAS, GRANDE, "lista.json"), "utf8");
  modo.paginacao = "repete";
  r = await cmd(["--listar", "--loja", GRANDE]);
  conferir("paginação que repete anúncio: erro, e a lista anterior fica intacta",
    [r.codigo, /repetiu um anúncio/.test(r.saida), fs.readFileSync(path.join(LOJAS, GRANDE, "lista.json"), "utf8") === antes,
      /Rode de novo: node scripts\/analise-loja\.js --listar --loja 111/.test(r.saida)],
    [1, true, true, true]);

  /* daqui até a loja conectada, a leitura é chamada neste processo */
  async function ler(sellerId, opcoes) {
    try { var l = await Loja.anunciosDaLoja(sellerId, opcoes); return { lidos: l.lidos, total: l.total, cortado: l.cortadoPeloLimite }; }
    catch (e) { return { erro: String(e.message) }; }
  }
  process.env.JOOM_PULSE_BASE = base;
  modo.paginacao = "curta";
  var curta = await ler(GRANDE);
  conferir("li 180 e a Pulse informa 230: leitura parcial é erro, não uma lista de 180",
    [/leitura parcial/.test(curta.erro || ""), curta.lidos], [true, undefined]);
  modo.paginacao = "certa";
  conferir("limite 25: 25 anúncios, e a leitura SE DIZ cortada (não é a loja inteira)",
    await ler(GRANDE, { limite: 25 }), { lidos: 25, total: 230, cortado: true });
  conferir("limite maior que a loja: vem a loja inteira, e ela NÃO se diz cortada",
    await ler(PEQUENA, { limite: 50 }), { lidos: 8, total: 8, cortado: false });

  limpar();
  r = await cmd(["--listar", "--minha-loja"]);
  conferir("--minha-loja vai na loja que a ROTA de lojas conectadas diz, não na primeira do cubo",
    [r.codigo, existe(path.join(LOJAS, PEQUENA, "lista.json")) && lerJson(path.join(LOJAS, PEQUENA, "lista.json")).loja.propria,
      existe(path.join(LOJAS, GRANDE))], [0, true, false]);

  limpar();
  modo.lojas = "nenhuma";
  r = await cmd(["--listar", "--minha-loja"]);
  conferir("nenhuma loja conectada: diz isso, sai com 2 e não grava lista vazia",
    [r.codigo, /Nenhuma loja está conectada/.test(r.saida), existe(LOJAS)], [2, true, false]);

  modo.conta = "visitante";
  r = await cmd(["--listar", "--minha-loja"]);
  conferir("lista vazia de quem NÃO está logado não é 'nenhuma loja': pede para conferir o login",
    [r.codigo, /Nenhuma loja está conectada/.test(r.saida), /conectar-joompulse\.js --testar/.test(r.saida)], [1, false, true]);
  modo.conta = "logada";

  async function conectadas() {
    try { return { lojas: (await Loja.lojasConectadas()).length }; } catch (e) { return { erro: String(e.message) }; }
  }
  modo.lojas = "formato";
  var fmt = await conectadas();
  conferir("resposta em formato desconhecido NÃO é 'nenhuma loja': é erro",
    [/formato desconhecido/.test(fmt.erro || ""), fmt.lojas], [true, undefined]);
  modo.lojas = "caiu";
  conferir("sessão caída diz o conserto", /conectar-joompulse\.js --login/.test((await conectadas()).erro || ""), true);

  modo.lojas = "uma";
  limpar();
  r = await cmd(["--listar", "--loja", SEM_CODIGO]);
  conferir("linhas sem código de anúncio: é falha de leitura, não 'loja sem anúncio', e nada é gravado",
    [r.codigo, /falha de leitura/.test(r.saida), /não tem nenhum anúncio/.test(r.saida), existe(path.join(LOJAS, SEM_CODIGO)),
      /node scripts\/analise-loja\.js --listar --loja 555/.test(r.saida)],
    [1, true, false, false, true]);

  limpar();
  r = await cmd(["--listar", "--loja", "999"]);
  conferir("número que nenhuma consulta viu: 'não achei loja', sai com 2 e não vira a loja da vez",
    [r.codigo, /Não achei loja com o número 999/.test(r.saida), /foi encontrada/.test(r.saida), existe(path.join(LOJAS, "999")), existe(path.join(LOJAS, "atual.json"))],
    [2, true, false, false, false]);
  modo.conta = "visitante";
  r = await cmd(["--listar", "--loja", "999"]);
  var rn = await cmd(["--listar", "--loja", "loja que não existe"]);
  conferir("a mesma resposta vazia de quem NÃO está logado não vira 'não achei a loja': pede para conferir a sessão (número e nome)",
    [r.codigo, /Não achei loja/.test(r.saida), /conectar-joompulse\.js --testar/.test(r.saida),
      rn.codigo, /Loja não encontrada/.test(rn.saida), /conectar-joompulse\.js --testar/.test(rn.saida)],
    [1, false, true, 1, false, true]);
  modo.conta = "logada";
  r = await cmd(["--listar", "--loja", FORA_DO_RETRATO]);
  conferir("número que o retrato de lojas não conhece mas que TEM anúncio é aceito, com o nome tirado do anúncio",
    [r.codigo, existe(path.join(LOJAS, FORA_DO_RETRATO, "lista.json")) && lerJson(path.join(LOJAS, FORA_DO_RETRATO, "lista.json")).loja.nome],
    [0, "LOJA GRANDE"]);

  r = await cmd(["--listar", "--loja", "888"]);
  conferir("cadastro diz 12 anúncios e a lista vem vazia: falha de leitura, não 'loja sem anúncio', e nada é gravado",
    [r.codigo, /informa 12 anúncio\(s\) no cadastro/.test(r.saida), /não tem nenhum anúncio dela/.test(r.saida), existe(path.join(LOJAS, "888"))],
    [1, true, false, false]);

  r = await cmd(["--listar", "--loja", "MLB90000999"]);
  conferir("loja achada por um anúncio dela e lista vazia: contradição, falha de leitura, nada gravado",
    [r.codigo, /achada por um anúncio dela/.test(r.saida), existe(path.join(LOJAS, "666"))], [1, true, false]);
  r = await cmd(["--listar", "--loja", "445"]);
  conferir("loja do cadastro, sem contagem e sem anúncio, com a conta LOGADA: lista vazia de verdade, gravada",
    [r.codigo, existe(path.join(LOJAS, "445", "lista.json")) && lerJson(path.join(LOJAS, "445", "lista.json")).anuncios.length], [0, 0]);
  limpar();
  modo.conta = "visitante";
  r = await cmd(["--listar", "--loja", "445"]);
  conferir("a mesma lista vazia de quem NÃO está logado não é gravada: pede para conferir a sessão",
    [r.codigo, existe(path.join(LOJAS, "445")), /conectar-joompulse\.js --testar/.test(r.saida)], [1, false, true]);
  modo.conta = "logada";

  r = await cmd(["--listar"]);
  conferir("sem --loja e sem --minha-loja: pede a loja, não adivinha", [r.codigo, /Diga qual loja/.test(r.saida)], [1, true]);
}

async function casosDeResolver() {
  if (!roda("resolver")) return;
  console.log("\nresolver: nome ambíguo vira lista de opções, nunca chute");
  limpar();
  process.env.JOOM_PULSE_BASE = base;
  var r = await cmd(["--listar", "--loja", "casa", "--limite", "3"]);
  conferir("'casa' casa com três lojas: o comando sai com 2, lista as três e não grava loja nenhuma",
    [r.codigo, existe(path.join(LOJAS, "atual.json")), (r.saida.match(/--loja \d+/g) || []).length], [2, false, 3]);

  async function resolver(entrada) {
    consultas = [];
    var x = await Loja.resolverLoja(entrada);
    return { loja: x.loja ? x.loja.sellerId : null, opcoes: x.opcoes ? x.opcoes.length : null, naoEncontrada: !!x.naoEncontrada };
  }
  conferir("nome igual ao apelido de UMA loja resolve, sem distinguir caixa",
    await resolver("casa boa"), { loja: PEQUENA, opcoes: null, naoEncontrada: false });
  conferir("nome igual ao da vitrine de uma só loja resolve",
    await resolver("Vitrine Grande"), { loja: GRANDE, opcoes: null, naoEncontrada: false });
  conferir("pedaço de nome que casa com uma loja só NÃO resolve: vira opção para confirmar",
    await resolver("grand"), { loja: null, opcoes: 1, naoEncontrada: false });
  conferir("nome sem loja é 'não encontrada'",
    await resolver("loja que não existe"), { loja: null, opcoes: null, naoEncontrada: true });
  conferir("link de anúncio leva à loja do anúncio",
    await resolver("https://produto.mercadolivre.com.br/MLB-90000007-produto-_JM"), { loja: GRANDE, opcoes: null, naoEncontrada: false });
  conferir("produto de catálogo com dois vendedores: devolve os dois e não escolhe",
    await resolver("https://www.mercadolivre.com.br/coisa/p/MLB555"), { loja: null, opcoes: 2, naoEncontrada: false });
  var rl = await resolver("https://www.mercadolivre.com.br/ofertas");
  conferir("link que não é de loja é recusado sem consultar nada", [rl.naoEncontrada, consultas.length], [true, 0]);
}

/* A loja grande é listada UMA vez (pelo comando de verdade) e o arquivo que
   ele gravou é reaproveitado: cada leitura nova custa ~1 s de processo. */
var listaGravada = null;
async function listarUmaVez() {
  limpar();
  if (listaGravada) return recomecar();
  await cmd(["--listar", "--loja", GRANDE, "--limite", "40"]);
  listaGravada = fs.readFileSync(path.join(LOJAS, GRANDE, "lista.json"), "utf8");
}
/* recomeça do zero com a MESMA lista */
function recomecar() {
  limpar();
  fs.mkdirSync(path.join(LOJAS, GRANDE), { recursive: true });
  fs.writeFileSync(path.join(LOJAS, GRANDE, "lista.json"), listaGravada, "utf8");
  fs.writeFileSync(path.join(LOJAS, "atual.json"), JSON.stringify({ sellerId: GRANDE }), "utf8");
}

async function casosDeRodar() {
  if (!roda("rodar")) return;
  console.log("\nrodar: só os selecionados, uma fatia, com o resultado desta fatia");
  await listarUmaVez();
  var r = await cmd(["--rodar"]);
  conferir("sem seleção não roda nada, e o erro traz o comando inteiro",
    [r.codigo, chamadas().length, /node scripts\/analise-loja\.js --sugerir --loja 111/.test(r.saida)], [1, 0, true]);

  await cmd(["--sugerir", "--quantos", "8"]);
  await cmd(["--tirar", "MLB90000002"]);
  r = await cmd(["--selecionar", "MLB90000030,MLB99999999"]);
  conferir("--selecionar recusa anúncio de fora da loja e inclui o que é dela", [r.codigo, /recusado MLB99999999/.test(r.saida)], [1, true]);
  var sel = lerJson(path.join(LOJAS, GRANDE, "selecao.json"));
  var esperados = ["MLB90000001", "MLB90000003", "MLB90000004", "MLB90000005", "MLB90000006", "MLB90000007", "MLB90000008", "MLB90000030"];
  conferir("a seleção é a sugestão menos o tirado, mais o incluído à mão", sel.itens.map(function (i) { return i.id; }), esperados);

  r = await cmd(["--rodar", "--quantos", "5"]);
  var ch = chamadas();
  var and = lerJson(path.join(LOJAS, GRANDE, "andamento.json"));
  conferir("a fatia leva os 5 primeiros SELECIONADOS, e só eles, nas colunas que a fila lê",
    [r.codigo, ch.length, ch[0] && ch[0].ids, ch[0] && ch[0].idsDoBruto.slice().sort(), ch[0] && ch[0].colunas],
    [0, 1, esperados.slice(0, 5), esperados.slice(0, 5), A.COLUNAS_DA_FILA]);
  function est(id) { var e = and.itens[id] || {}; return [e.estado, e.situacao || null]; }
  conferir("cada anúncio da fatia ganha o destino que o painel desta fatia deu",
    [est(esperados[0]), est(esperados[1]), est(esperados[2]), est(esperados[3]), est(esperados[4])],
    [["feito", "candidato-com-margem"], ["feito", "abaixo-da-margem"], ["feito", "sem-fornecedor"], ["erro", null], ["erro", null]]);
  conferir("quem não entrou na fatia continua sem estado, e a execução foi encerrada",
    [and.itens[esperados[5]] === undefined, and.execucao], [true, null]);
  conferir("o resumo não chama ninguém de analisado e conta a demanda pendente",
    [/nenhum produto foi analisado por completo/.test(r.saida), /para a 2ª passada \(com a conferência por foto\): 1/.test(r.saida),
      /demanda não medida — o Mercado Livre não informa mais as visitas/.test(r.saida)], [true, true, true]);
  conferir("o teto do dia contou os 5 enviados", lerJson(path.join(LOJAS, "uso.json")).enviados, 5);
  var comOpcao = lerJson(path.join(LOJAS, GRANDE, "andamento.json"));
  comOpcao.itens[esperados[0]].opcaoAConfirmar = true;
  fs.writeFileSync(path.join(LOJAS, GRANDE, "andamento.json"), JSON.stringify(comOpcao), "utf8");
  comOpcao.itens[esperados[1]].fotoConferida = true;   /* o abaixo-da-margem da fatia, com a foto conferida antes */
  fs.writeFileSync(path.join(LOJAS, GRANDE, "andamento.json"), JSON.stringify(comOpcao), "utf8");
  r = await cmd(["--status"]);
  conferir("o --status não chama de 'identidade não conferida' o corte de quem tem a foto conferida",
    [/identidade não conferida\)/.test(r.saida), /dos cortes, com a identidade não conferida/.test(r.saida), /fora: o candidato mais próximo não fecha a margem/.test(r.saida)], [false, false, true]);
  comOpcao.itens[esperados[1]].fotoConferida = false;
  fs.writeFileSync(path.join(LOJAS, GRANDE, "andamento.json"), JSON.stringify(comOpcao), "utf8");
  var semFoto = await cmd(["--status"]);
  conferir("e conta à parte os cortes com a identidade não conferida",
    /1  dos cortes, com a identidade não conferida/.test(semFoto.saida), true);
  conferir("o --status IMPRIME quantos têm a opção de compra do fornecedor a confirmar",
    [r.codigo, /1  deles com a opção de compra do fornecedor \(cor, tamanho, modelo\) ainda não conferida/.test(r.saida)], [0, true]);

  /* a fila anterior: o painel em disco é de OUTRA busca */
  r = await cmd(["--rodar", "--quantos", "2"], { JOOM_ESPIA_MODO: "outro-pedido" });
  and = lerJson(path.join(LOJAS, GRANDE, "andamento.json"));
  conferir("painel de outro pedido: a rodada falha e ninguém vira 'feito'",
    [r.codigo, /é de outro pedido/.test(r.saida), est(esperados[5]), est(esperados[6])], [1, true, ["erro", null], ["erro", null]]);

  /* o painel não foi reescrito: é o da rodada anterior */
  fs.writeFileSync(PAINEL, "window.JOOM_DATA = " + JSON.stringify({ pedido: "PEDIDO-VELHO", semIdentidade: [{ id: esperados[7] }] }) + ";\n", "utf8");
  var passado = new Date(Date.now() - 3600000);
  fs.utimesSync(PAINEL, passado, passado);
  fs.writeFileSync(path.join(FILA, "referencias.json"), JSON.stringify((function () { var o = {}; o[esperados[7]] = [{ id: esperados[7] }]; return o; })()), "utf8");
  r = await cmd(["--rodar", "--quantos", "1"], { JOOM_ESPIA_MODO: "painel-velho" });
  and = lerJson(path.join(LOJAS, GRANDE, "andamento.json"));
  conferir("painel anterior a esta rodada: falha, mesmo com o pedido batendo",
    [r.codigo, /anterior a esta rodada/.test(r.saida), est(esperados[7])], [1, true, ["erro", null]]);

  /* a passada cai: os itens voltam, e a repetição tem teto */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  var codigos = [];
  for (var t = 0; t < 4; t++) codigos.push((await cmd(["--rodar"], { JOOM_ESPIA_MODO: "falha" })).codigo);
  and = lerJson(path.join(LOJAS, GRANDE, "andamento.json"));
  conferir("passada que falha deixa os itens em erro e é repetida no máximo " + A.MAX_TENTATIVAS + " vezes",
    [codigos, chamadas().length, and.itens.MLB90000001.estado, and.itens.MLB90000001.tentativas], [[1, 1, 1, 0], 3, "erro", 3]);

  /* teto do dia */
  recomecar();
  await cmd(["--sugerir", "--quantos", "10"]);
  r = await cmd(["--rodar", "--quantos", "5", "--teto-dia", "3"]);
  var r2 = await cmd(["--rodar", "--quantos", "5", "--teto-dia", "3"]);
  conferir("teto de 3 por dia: a fatia de 5 vira 3, e a chamada seguinte é recusada sem enviar nada",
    [r.codigo, chamadas()[0].ids.length, r2.codigo, /teto de hoje foi atingido/.test(r2.saida), chamadas().length,
      /node scripts\/analise-loja\.js --rodar --loja 111 --teto-dia <número>/.test(r2.saida), /não ser bloqueada/.test(r2.saida)], [0, 3, 3, true, 1, true, true]);

  /* processo morto no meio */
  recomecar();
  await cmd(["--sugerir", "--quantos", "3"]);
  var morto = cp.spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  fs.writeFileSync(path.join(LOJAS, GRANDE, "andamento.json"), JSON.stringify({ sellerId: GRANDE,
    itens: { MLB90000001: { estado: "rodando", tentativas: 1 }, MLB90000002: { estado: "rodando", tentativas: 1 } },
    execucao: { pid: Number(morto), desde: "2026-11-11T00:00:00.000Z" } }), "utf8");
  r = await cmd(["--rodar", "--quantos", "3"]);
  conferir("item preso em 'rodando' por processo morto volta para a fila e roda",
    [r.codigo, /voltaram para a fila/.test(r.saida), chamadas()[0] && chamadas()[0].ids],
    [0, true, ["MLB90000001", "MLB90000002", "MLB90000003"]]);

  fs.writeFileSync(path.join(LOJAS, GRANDE, "andamento.json"), JSON.stringify({ sellerId: GRANDE,
    itens: { MLB90000001: { estado: "rodando", tentativas: 1 } },
    execucao: { pid: process.pid, desde: "2026-11-12T00:00:00.000Z" } }), "utf8");
  var antes = chamadas().length;
  r = await cmd(["--rodar"]);
  conferir("execução gravada com um pid vivo de OUTRO programa não prende a loja: quem tem a trava de rodada da máquina segue",
    [r.codigo, chamadas().length - antes, /voltaram para a fila/.test(r.saida)], [0, 1, true]);

  /* --repetir escreve no mesmo arquivo da rodada: com uma rodada no ar, recusa */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  await cmd(["--rodar"]);
  var andAntes = lerOuNada(path.join(LOJAS, GRANDE, "andamento.json"));
  fs.writeFileSync(path.join(LOJAS, ".rodada.lock"), JSON.stringify({ pid: process.pid, desde: "2026-11-12T00:00:00.000Z" }), "utf8");
  r = await cmd(["--repetir", "MLB90000001"]);
  conferir("--repetir com uma rodada viva na máquina é recusado e não toca no andamento (a rodada o regravaria por cima); a trava da rodada fica",
    [r.codigo, /rodada de análise de loja em andamento/.test(r.saida), lerOuNada(path.join(LOJAS, GRANDE, "andamento.json")) === andAntes,
      existe(path.join(LOJAS, ".rodada.lock"))], [1, true, true, true]);
  fs.unlinkSync(path.join(LOJAS, ".rodada.lock"));
  r = await cmd(["--repetir", "MLB90000001"]);
  conferir("sem rodada no ar o --repetir vale, e solta a trava ao sair",
    [r.codigo, lerJson(path.join(LOJAS, GRANDE, "andamento.json")).itens.MLB90000001, existe(path.join(LOJAS, ".rodada.lock"))], [0, undefined, false]);
  limpar();
  await listarUmaVez();
  r = await cmd(["--repetir", "MLB90000001"]);
  conferir("--repetir sem seleção diz que falta a seleção e dá o --sugerir", [r.codigo, /--sugerir --loja/.test(r.saida)], [1, true]);

  /* quem saiu da fila por tentativas volta com --repetir */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  for (var t3 = 0; t3 < 3; t3++) await cmd(["--rodar"], { JOOM_ESPIA_MODO: "falha" });
  var fora3 = await cmd(["--rodar"]);
  var nAntes = chamadas().length;
  var rep = await cmd(["--repetir", "MLB90000001,MLB99999999"]);
  var volta = await cmd(["--rodar"]);
  conferir("com 3 tentativas o anúncio sai da fila e a mensagem dá o comando; --repetir devolve só o que é da seleção, do zero",
    [/--repetir MLB90000001,MLB90000002 --loja 111/.test(fora3.saida), rep.codigo, /recusado MLB99999999/.test(rep.saida),
      volta.codigo, chamadas().length - nAntes, chamadas()[chamadas().length - 1].ids,
      lerJson(path.join(LOJAS, GRANDE, "andamento.json")).itens.MLB90000001.tentativas],
    [true, 1, true, 0, 1, ["MLB90000001"], 1]);
}

async function casosDeTravas() {
  if (!roda("travas")) return;
  console.log("\ntravas: uma rodada por vez na máquina, e o limite de tentativas");
  var r;
  await listarUmaVez();
  /* uma rodada por vez NA MÁQUINA, não só por loja */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  fs.writeFileSync(path.join(LOJAS, ".rodada.lock"), JSON.stringify({ pid: process.pid, desde: "2026-11-12T00:00:00.000Z" }), "utf8");
  r = await cmd(["--rodar"]);
  conferir("com uma rodada viva na máquina (de qualquer loja), a segunda é recusada antes de tocar na fila",
    [r.codigo, /uma por vez/.test(r.saida), chamadas().length, existe(path.join(LOJAS, GRANDE, "andamento.json")), existe(path.join(LOJAS, GRANDE, "fatia.json"))],
    [1, true, 0, false, false]);
  var defunto = cp.spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout;
  fs.writeFileSync(path.join(LOJAS, ".rodada.lock"), JSON.stringify({ pid: Number(defunto), desde: "2026-11-11T00:00:00.000Z" }), "utf8");
  r = await cmd(["--rodar"]);
  conferir("trava de rodada de processo morto não prende ninguém, e a rodada solta a trava no fim",
    [r.codigo, chamadas().length, existe(path.join(LOJAS, ".rodada.lock"))], [0, 1, false]);
  await cmd(["--selecionar", "MLB90000009"]);
  r = await cmd(["--rodar"], { JOOM_ESPIA_MODO: "falha" });
  conferir("rodada que falha também solta a trava, e diz como repetir",
    [r.codigo, existe(path.join(LOJAS, ".rodada.lock")), /Rode de novo: node scripts\/analise-loja\.js --rodar/.test(r.saida)], [1, false, true]);

  /* recuperar a trava órfã é para UM só */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  var orfa = JSON.stringify({ pid: Number(defunto), desde: "2026-11-11T00:00:00.000Z" });
  fs.writeFileSync(path.join(LOJAS, ".rodada.lock"), orfa, "utf8");
  fs.writeFileSync(path.join(LOJAS, ".rodada.lock.recuperando"), "999999", "utf8");   /* outro já está recuperando */
  r = await cmd(["--rodar"]);
  conferir("trava órfã que OUTRO já está recuperando: recusa, não apaga a trava e não roda",
    [r.codigo, chamadas().length, lerOuNada(path.join(LOJAS, ".rodada.lock")) === orfa, /assumindo a trava/.test(r.saida)],
    [1, 0, true, true]);
  var velho = new Date(Date.now() - 120000);
  envelhecer(path.join(LOJAS, ".rodada.lock.recuperando"), velho);
  await cmd(["--rodar"]);                       /* tira do caminho a recuperação que ficou para trás… */
  r = await cmd(["--rodar"]);                   /* …e a chamada seguinte assume */
  conferir("recuperação que ficou para trás (processo morto com ela na mão) sai sozinha",
    [r.codigo, chamadas().length, existe(path.join(LOJAS, ".rodada.lock")), existe(path.join(LOJAS, ".rodada.lock.recuperando"))],
    [0, 1, false, false]);

  /* trava que acabou de nascer e ainda está vazia é de alguém vivo, não órfã */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  fs.writeFileSync(path.join(LOJAS, ".rodada.lock"), "", "utf8");
  r = await cmd(["--rodar"]);
  conferir("trava vazia recém-criada: recusa em vez de tomar para si",
    [r.codigo, chamadas().length, lerOuNada(path.join(LOJAS, ".rodada.lock"))], [1, 0, ""]);
  envelhecer(path.join(LOJAS, ".rodada.lock"), velho);
  r = await cmd(["--rodar"]);
  conferir("trava vazia e velha é órfã: a rodada assume e roda", [r.codigo, chamadas().length], [0, 1]);

  /* vários processos disputando a MESMA trava órfã: um só fica com ela */
  recomecar();
  fs.writeFileSync(path.join(LOJAS, ".rodada.lock"), orfa, "utf8");
  var disputa = await Promise.all([1, 2, 3, 4, 5, 6].map(function () {
    return new Promise(function (resolve) {
      cp.execFile(process.execPath, ["-e",
        "var A=require(process.argv[1]);var r=A.tomarRodada();process.stdout.write(r.ok?'S':'N');setTimeout(function(){},1500);", ALVO],
        { env: ambiente(), encoding: "utf8" }, function (e, out) { resolve(String(out)); });
    });
  }));
  conferir("seis processos disputam a mesma trava órfã e exatamente um a assume",
    disputa.filter(function (x) { return x === "S"; }).length, 1);

  /* a lista mudou depois da seleção: o que ficou inativo ou sem preço não roda */
  recomecar();
  await cmd(["--sugerir", "--quantos", "4"]);
  var mudada = JSON.parse(listaGravada);
  var iCol = {};
  mudada.bruto.columns.forEach(function (c, k) { iCol[c] = k; });
  mudada.anuncios.forEach(function (a) {
    if (a.id === "MLB90000001") a.situacao = "paused";
    if (a.id === "MLB90000002") a.preco = null;
  });
  mudada.anuncios = mudada.anuncios.filter(function (a) { return a.id !== "MLB90000003"; });   /* saiu da loja */
  /* só a loja lida INTEIRA diz que um anúncio saiu dela; a lista gravada aqui
     veio com --limite, e a ausência nela é o caso seguinte */
  mudada.cortadoPeloLimite = false;
  fs.writeFileSync(path.join(LOJAS, GRANDE, "lista.json"), JSON.stringify(mudada), "utf8");
  r = await cmd(["--rodar"]);
  conferir("selecionado que ficou inativo, sem preço ou saiu da loja NÃO vai para a fatia, não gasta teto, e o motivo é dito",
    [r.codigo, chamadas()[0] && chamadas()[0].ids, lerJson(path.join(LOJAS, "uso.json")).enviados,
      /MLB90000001: anúncio inativo/.test(r.saida), /MLB90000002: sem preço/.test(r.saida), /MLB90000003: não está mais na lista/.test(r.saida),
      /--tirar MLB90000001,MLB90000002,MLB90000003 --loja 111/.test(r.saida), /3 que a lista de agora não deixa analisar/.test(r.saida)],
    [0, ["MLB90000004"], 1, true, true, true, true, true]);
  r = await cmd(["--tirar", "MLB90000003"]);
  conferir("o --tirar que o texto manda rodar para quem saiu da loja funciona (não recusa por não estar na lista)",
    [r.codigo, lerJson(path.join(LOJAS, GRANDE, "selecao.json")).itens.some(function (i) { return i.id === "MLB90000003"; })], [0, false]);

  /* a lista refeita com --limite deixou um selecionado de fora: ele não saiu
     da loja, e o texto não pode mandar tirá-lo */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  var curta = JSON.parse(listaGravada);
  curta.anuncios = curta.anuncios.filter(function (a) { return a.id !== "MLB90000002"; });
  curta.cortadoPeloLimite = true;
  curta.limite = curta.anuncios.length;
  fs.writeFileSync(path.join(LOJAS, GRANDE, "lista.json"), JSON.stringify(curta), "utf8");
  r = await cmd(["--rodar"]);
  conferir("selecionado fora do limite da lista: o motivo é o limite, não 'fora da loja', e não manda tirar",
    [r.codigo, chamadas()[0] && chamadas()[0].ids, /MLB90000002: ficou fora do limite desta listagem/.test(r.saida),
      /não está mais na lista/.test(r.saida), /--tirar MLB90000002/.test(r.saida), /--listar --loja 111/.test(r.saida),
      /1 que a lista de agora não deixa analisar \(inativo, sem foto, sem preço ou fora do limite desta listagem\)/.test(r.saida)],
    [0, ["MLB90000001"], true, false, false, true, true]);

  /* teto por variável de ambiente inválida */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  var invalidos = [];
  for (var v of ["15,0", "abc", "-1", "0.5", "0"]) {
    var ri = await cmd(["--rodar"], { JOOM_LOJA_TETO_DIA: v });
    invalidos.push([ri.codigo, /não é um teto válido/.test(ri.saida)]);
  }
  conferir("JOOM_LOJA_TETO_DIA inválido (15,0 · abc · -1 · 0.5 · 0) é recusado, e nada é enviado",
    [invalidos, chamadas().length], [[[1, true], [1, true], [1, true], [1, true], [1, true]], 0]);
  r = await cmd(["--rodar"], { JOOM_LOJA_TETO_DIA: "1" });
  conferir("JOOM_LOJA_TETO_DIA=1 vale: a fatia de 2 vira 1", [r.codigo, chamadas()[0] && chamadas()[0].ids.length], [0, 1]);

  /* dois selecionados com a mesma foto não vão na mesma fatia */
  var fF = A.proximaFatia({ itens: [{ id: "P1" }, { id: "P2" }, { id: "P3" }, { id: "P4" }] }, { itens: {} }, 3, {}, { P1: "foto-a", P2: "foto-a", P3: "foto-b", P4: "foto-c" });
  conferir("mesma foto: o segundo fica para a fatia seguinte, e a fatia se completa com o próximo",
    [fF.ids, fF.adiados], [["P1", "P3", "P4"], [{ id: "P2", mesmaFotoDe: "P1" }]]);

  /* a passada achou a trava da esteira ocupada: nada foi consultado, nada é gasto */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  r = await cmd(["--rodar"], { JOOM_ESPIA_MODO: "trava" });
  var andT = existe(path.join(LOJAS, GRANDE, "andamento.json")) ? lerJson(path.join(LOJAS, GRANDE, "andamento.json")) : { itens: { x: 1 } };
  conferir("trava da esteira tomada por outra busca no último instante: a rodada recua sem gastar tentativa nem teto",
    [r.codigo, Object.keys(andT.itens).length, andT.execucao, lerJson(path.join(LOJAS, "uso.json")).enviados, /nenhuma tentativa nem teto foram gastos/.test(r.saida)],
    [1, 0, null, 0, true]);

  /* a passada não conseguiu GRAVAR a trava (LUC-458): também não consultou
     nada, mas não existe outra busca, e a rodada não pode mandar esperar uma */
  recomecar();
  await cmd(["--sugerir", "--quantos", "2"]);
  r = await cmd(["--rodar"], { JOOM_ESPIA_MODO: "sem-gravar" });
  var andG = existe(path.join(LOJAS, GRANDE, "andamento.json")) ? lerJson(path.join(LOJAS, GRANDE, "andamento.json")) : { itens: { x: 1 } };
  conferir("trava que não pôde ser gravada: a rodada recua sem gastar tentativa nem teto, e não manda esperar outra busca",
    [r.codigo, Object.keys(andG.itens).length, andG.execucao, lerJson(path.join(LOJAS, "uso.json")).enviados,
      /nenhuma tentativa nem teto foram gastos/.test(r.saida), /Outra busca começou|Espere ela terminar/.test(r.saida)],
    [1, 0, null, 0, true, false]);

  /* opção pela metade não é opção ausente */
  recomecar();
  await cmd(["--sugerir", "--quantos", "3"]);
  var metades = [];
  for (var args of [["--rodar", "--teto-dia"], ["--rodar", "--teto-dia", "--quantos", "2"], ["--rodar", "--quantos"],
      ["--rodar", "--teto-dias", "1"], ["--rodar", "--teto-dia", "1e2"], ["--rodar", "--teto-dia", "3,0"]]) {
    var rm = await cmd(args);
    metades.push(rm.codigo);
  }
  conferir("--teto-dia sem número, --quantos sem número, opção com letra a mais e número mal escrito: recusados, nada enviado",
    [metades, chamadas().length, existe(path.join(LOJAS, "uso.json"))], [[1, 1, 1, 1, 1, 1], 0, false]);
  r = await cmd(["--rodar", "--teto-dia"]);
  conferir("e o erro traz o comando inteiro", /faltou o valor de --teto-dia — por exemplo: node scripts\/analise-loja\.js --rodar --teto-dia 150/.test(r.saida), true);

  /* interrupção não fura o limite de tentativas */
  var selI = { itens: [{ id: "I1" }, { id: "I2" }, { id: "I3" }] };
  var andI = { itens: { I1: { estado: "rodando", tentativas: A.MAX_TENTATIVAS }, I2: { estado: "rodando", tentativas: 1 } }, execucao: { pid: Number(defunto) } };
  A.recuperarInterrompidos(andI);
  var fI = A.proximaFatia(selI, andI, 10);
  conferir("item interrompido na última tentativa NÃO volta para a fila; o que ainda tem tentativa volta",
    [fI.ids, fI.desistidos, A.contar(selI, andI).semNovaTentativa], [["I2", "I3"], ["I1"], 1]);
}

async function casosDaPassada() {
  if (!roda("passada")) return;
  console.log("\na 1ª passada: pedido sem palavra, fila antes da esteira, e SEM visão");
  limpar();
  var espioes = path.join(tmp, "espioes");
  fs.mkdirSync(espioes, { recursive: true });
  var registro = path.join(tmp, "passada.jsonl");
  fs.rmSync(registro, { force: true });
  ["montar-meli-do-mcp.js", "esteira.js"].forEach(function (nome) {
    fs.writeFileSync(path.join(espioes, nome), [
      'var fs = require("fs"), path = require("path");',
      'var ultimo = JSON.parse(fs.readFileSync(path.join(process.env.JOOM_PEDIDOS_DIR, "ULTIMO.json"), "utf8"));',
      'fs.appendFileSync(process.env.JOOM_ESPIA_SAIDA, JSON.stringify({ script: ' + JSON.stringify(nome) + ',',
      '  semVisao: process.env.JOOM_SEM_VISAO || null, exigir: process.env.JOOM_EXIGIR_VISAO || null,',
      '  trava: (function () { try { return JSON.parse(fs.readFileSync(process.env.JOOM_TRAVA_ARQ, "utf8")).pid === process.ppid ? "da passada" : "de outro"; } catch (e) { return "livre"; } })(),',
      '  palavra: ultimo.palavraChave, pedido: ultimo.id,',
      '  bruto: process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], "utf8")).data.length : null }) + "\\n", "utf8");',
      ''
    ].join("\n"), "utf8");
  });
  var fatia = path.join(tmp, "fatia.json");
  fs.writeFileSync(fatia, JSON.stringify({ sellerId: GRANDE, ids: ["MLB1", "MLB2"], pedido: null,
    bruto: { columns: A.COLUNAS_DA_FILA, data: [["MLB1"], ["MLB2"]], totalRows: 2 } }), "utf8");
  var arqTrava = path.join(tmp, "esteira.lock");
  var envPassada = { JOOM_LOJA_SCRIPTS_DIR: espioes, JOOM_ESPIA_SAIDA: registro, JOOM_TRAVA_ARQ: arqTrava,
    JOOM_PEDIDOS_DIR: path.join(tmp, "pedidos"), JOOM_DEMANDA_PULAR: "1", JOOM_SEM_VISAO: "", JOOM_VISAO: "1", JOOM_EXIGIR_VISAO: "0" };

  /* com uma busca no ar, a passada não escreve nada */
  fs.writeFileSync(arqTrava, JSON.stringify({ pid: process.pid, dono: "esteira", desde: Date.now(), batimento: Date.now() }), "utf8");
  var ocupada = await cmd(["--passada-interna", fatia], envPassada);
  conferir("com a trava da esteira ocupada, a passada recusa ANTES de abrir pedido ou montar fila",
    [ocupada.codigo, existe(registro), existe(path.join(tmp, "pedidos", "ULTIMO.json")), lerJson(fatia).pedido], [75, false, false, null]);   /* 75 = trava ocupada, nada consultado */
  fs.rmSync(arqTrava, { force: true });

  var r = await cmd(["--passada-interna", fatia], envPassada);
  var passos = [];
  try { passos = fs.readFileSync(registro, "utf8").trim().split("\n").map(function (l) { return JSON.parse(l); }); } catch (e) { /* vazio */ }
  conferir("a fila é montada antes da esteira, com o bruto da fatia",
    [r.codigo, passos.map(function (p) { return p.script; }), passos[0] && passos[0].bruto], [0, ["montar-meli-do-mcp.js", "esteira.js"], 2]);
  conferir("a esteira roda com a visão DESLIGADA, mesmo com JOOM_VISAO=1 na máquina", passos[1] && passos[1].semVisao, "1");
  conferir("e com 'só o mesmo produto' LIGADO, mesmo desligado na máquina: sem conferência, nada vira card publicado",
    passos[1] && passos[1].exigir, "1");
  conferir("a trava da esteira é da passada enquanto a fila é montada, e está livre quando a esteira entra (ela toma a dela)",
    [passos[0] && passos[0].trava, passos[1] && passos[1].trava, existe(arqTrava)], ["da passada", "livre", false]);
  conferir("o pedido nasce sem palavra-chave (o filtro de tema não pode cortar pelo nome da loja)",
    [passos[0] && passos[0].palavra, lerJson(fatia).pedido === (passos[0] && passos[0].pedido)], [null, true]);
}

/* cada defeito recolocado tem de fazer ESTA trava sair com 1 */
function mutacoesReprovam() {
  console.log("\na cópia sem defeito passa, e cada defeito recolocado nela reprova a trava");
  var copia = new Promise(function (resolve) {
    cp.execFile(process.execPath, [__filename, "--copia"], { env: process.env, encoding: "utf8" },
      function (e) { resolve(e ? (typeof e.code === "number" ? e.code : 99) : 0); });
  }).then(function (codigo) {
    conferir("a cópia descartável, sem mutação nenhuma, passa em todos os casos (exit 0)", codigo, 0);
  });
  /* a cópia e as mutações rodam juntas: são processos independentes */
  /* Em fila de poucos por vez: lançar todas juntas faz os processos disputarem
     a máquina e a trava inteira demora o triplo. */
  var nomes = Object.keys(MUTACOES), resultados = [], proxima = 0;
  function uma(nome) {
    return new Promise(function (resolve) {
      cp.execFile(process.execPath, [__filename, "--mutacao", nome], { env: process.env, encoding: "utf8" },
        function (e) { resolve({ nome: nome, codigo: e ? (typeof e.code === "number" ? e.code : 99) : 0 }); });
    });
  }
  function trabalhador() {
    if (proxima >= nomes.length) return Promise.resolve();
    var nome = nomes[proxima++];
    return uma(nome).then(function (r) { resultados.push(r); return trabalhador(); });
  }
  var NA_FILA = 4;
  var fila = [];
  for (var w = 0; w < NA_FILA; w++) fila.push(trabalhador());
  return Promise.all([copia, Promise.all(fila).then(function () {
    nomes.forEach(function (nome) {
      var r = resultados.filter(function (x) { return x.nome === nome; })[0] || { codigo: null };
      conferir("mutação " + nome + " → a trava reprova (exit 1)", r.codigo, 1);
    });
  })]);
}

/* ================================================================= rodar */

servidor.listen(0, "127.0.0.1", async function () {
  base = "http://127.0.0.1:" + servidor.address().port;
  var falha = null;
  try {
    casosPuros();
    await casosDeListar();
    await casosDeResolver();
    await casosDeRodar();
    await casosDeTravas();
    await casosDaPassada();
    /* As mutações relançam esta trava dezenas de vezes (mais de 2 min nesta
       máquina), o que não cabe na cadeia que roda a cada commit. Rodam quando
       pedidas (--mutacoes) e sempre no CI, que é onde elas não podem apodrecer.
       Sem elas, a linha final diz que não rodaram. */
    if (!MUTACAO && !SO_COPIA && COM_MUTACOES) await mutacoesReprovam();
  } catch (e) {
    falha = e;
  }
  servidor.close();
  try { apagarInstalacao(); } catch (e) { console.error("aviso: não removi a instalação de teste (" + e.message + ")"); }
  /* quebrar não é reprovar: numa mutação, uma exceção da própria trava sairia
     com 1 e passaria por "pegou o defeito" */
  if (falha) { console.error("\nTRAVA QUEBROU: " + (falha.stack || falha.message)); process.exit(MUTACAO ? 3 : 1); }
  console.log("");
  if (erros) { console.error(erros + " de " + casos + " caso(s) com erro."); process.exit(1); }
  console.log(casos + " caso(s) ok" + (!MUTACAO && !SO_COPIA ? (COM_MUTACOES ? " (com as mutações)" : " — as mutações NÃO rodaram nesta execução (rodam no CI, ou com --mutacoes)") : "") + (MUTACAO ? " — COM A MUTAÇÃO " + MUTACAO + " (isto é a trava falhando em pegar o defeito)" : "") + ".");
  process.exit(0);
});
