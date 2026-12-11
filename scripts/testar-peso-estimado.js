/* ============================================================
   testar-peso-estimado.js — TRAVA: margem com peso chutado diz que é chute

       node scripts/testar-peso-estimado.js

   POR QUE ESTA TRAVA EXISTE
   O frete do Mercado Livre muda por faixa de peso, e o frete entra na margem.
   Produto sem peso em config/pesos.json cai no `pesoPadraoKg` da Memória de
   custos (300 g) — e até 01/10/2026 a tela dizia "frete R$ 20,95 (até 300 g)"
   com a mesma cara para um peso que alguém informou e para um que ninguém
   mediu. Medido naquele dia: 100% dos cards usavam o padrão. A coleta não
   captura o peso (0 de 11.559 candidatos em dados/ com `pesoDeclarado`), e o
   config/pesos.json estava vazio.

   O chute quase não pesa abaixo de R$ 79 (manilha de R$ 43,90: 59,6% a 300 g,
   58,7% a 2 kg). Acima, decide: uma venda de R$ 289 com custo de R$ 60 sai
   com 48,5% a 300 g e 24,2% a 20 kg — atravessa o corte de 25%. A escrivaninha
   de MDF e o suporte de chão das buscas de 27/08 eram esse caso, com um número
   confiante e nenhuma palavra de que o peso era estimado.

   O QUE ELA CONFERE
   1. A decisão do painel, EXECUTADA: `pesoDoProduto` diz estimado quando o
      produto não tem peso informado, e `textoDoPeso` põe a marca no texto.
   2. Que a conta do card USA essas duas — conferir só a peça passa verde com
      o card voltando a montar o texto por fora (ver [[trava-testa-a-peca-nao-o-uso]]).
   3. O relatório final, GERADO numa pasta descartável (`--raiz`): o produto sem
      peso sai com a marca, o produto com peso informado sai sem ela, e cada
      margem usa o peso que diz usar.
   ============================================================ */

var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

var RAIZ = path.join(__dirname, "..");
var CalculoML = require(path.join(RAIZ, "nucleo", "calculo-ml.js"));
/* quem monta o caminho dos arquivos de custos e pesos — inclusive nas pastas
   descartáveis daqui — é o nucleo/custos.js (ver testar-custos.js) */
var Custos = require(path.join(RAIZ, "nucleo", "custos.js"));

var erros = 0;
var casos = 0;

function conferir(rotulo, obtido, esperado) {
  casos++;
  var ok = JSON.stringify(obtido) === JSON.stringify(esperado);
  if (!ok) erros++;
  console.log((ok ? "  ok   " : "  ERRO ") + rotulo +
    (ok ? "" : "  → " + JSON.stringify(obtido) + ", esperado " + JSON.stringify(esperado)));
}

/* ═════════════ 1. a decisão do painel, executada ═════════════ */

var appSrc = fs.readFileSync(path.join(RAIZ, "app.js"), "utf8");

/* Recorta uma função do CORPO do app.js (indentação de 2 espaços), não de
   dentro de um bloco: aninhada, ela existe e ninguém a alcança. */
function funcaoDoApp(nome) {
  var re = new RegExp("\\n  function " + nome + "\\(([^)]*)\\)\\s*\\{([\\s\\S]*?)\\n  \\}");
  var m = re.exec(appSrc);
  return m ? { params: m[1], corpo: m[2] } : null;
}

var fPeso = funcaoDoApp("pesoDoProduto");
var fTexto = funcaoDoApp("textoDoPeso");
var fEstado = funcaoDoApp("estadoDaMargem");

conferir("pesoDoProduto mora no corpo do app.js", !!fPeso, true);
conferir("textoDoPeso mora no corpo do app.js", !!fTexto, true);
conferir("estadoDaMargem mora no corpo do app.js", !!fEstado, true);

if (fPeso && fTexto && fEstado) {
  /* as três leem `pesosPorId`, `custosCfg`, `CalculoML` e `ContaDoProduto` do
     escopo do painel; aqui eles entram como parâmetro, com os módulos de verdade */
  var ContaDoProduto = require(path.join(RAIZ, "nucleo", "conta-do-produto.js"));
  function doApp(f, pesosPorId, custosCfg) {
    return new Function("pesosPorId", "custosCfg", "CalculoML", "ContaDoProduto", "custosFalharam", "pesosFalharam",
      "return function (" + f.params + ") {" + f.corpo + "\n};")(pesosPorId, custosCfg, CalculoML, ContaDoProduto, false, false);
  }
  function montar(pesosPorId, custosCfg) {
    return {
      peso: doApp(fPeso, pesosPorId, custosCfg),
      texto: doApp(fTexto, pesosPorId, custosCfg),
      estado: doApp(fEstado, pesosPorId, custosCfg)
    };
  }

  var p = montar({ MLB1000000002: 20 }, { pesoPadraoKg: 0.3 });

  var semPeso = p.peso("MLB1000000001");
  conferir("produto sem peso informado → estimado", semPeso && semPeso.estimado, true);
  conferir("e usa o padrão da Memória de custos (0,3 kg)", semPeso && semPeso.kg, 0.3);
  conferir("o texto da conta diz que o peso é estimado",
    /peso estimado/.test(p.texto(semPeso)), true);
  conferir("e diz QUAL peso entrou (até 300 g)",
    p.texto(semPeso).indexOf(CalculoML.rotuloPeso(0.3)) !== -1, true);
  conferir("e para onde ir para ajustar",
    /Memória de custos/.test(p.texto(semPeso)), true);

  var comPeso = p.peso("MLB1000000002");
  conferir("produto com peso informado → não estimado", comPeso && comPeso.estimado, false);
  conferir("e usa o peso dele (20 kg)", comPeso && comPeso.kg, 20);
  conferir("o texto da conta não acusa estimativa onde houve medida",
    /estimado/.test(p.texto(comPeso)), false);

  /* o padrão que a marca anuncia é o da máquina de quem usa, não o 300 g do repo */
  var p1 = montar({}, { pesoPadraoKg: 1 });
  var outroPadrao = p1.peso("MLB1000000001");
  conferir("com outro padrão na memória (1 kg), é ele que entra", outroPadrao.kg, 1);
  conferir("e é ele que a marca anuncia",
    p1.texto(outroPadrao).indexOf(CalculoML.rotuloPeso(1)) !== -1, true);

  /* antes de /api/custos responder, custosCfg é null — e o painel já desenha */
  var p0 = montar({}, null);
  conferir("sem memória carregada ainda: padrão do calculo-ml.js, e estimado",
    [p0.peso("MLB1000000001").kg, p0.peso("MLB1000000001").estimado],
    [CalculoML.PADRAO.pesoPadraoKg, true]);
  conferir("sem id (achado sem MLB): estimado", p.peso(undefined).estimado, true);

  /* ─── o chip de margem: VERDE É UMA AFIRMAÇÃO ───
     Acima do limite do frete grátis quem paga o frete é o vendedor, e o frete
     passa a depender do peso de verdade. Ali, margem boa com peso estimado não
     é verde: é "a confirmar" — nunca vermelho, porque não é margem ruim
     conhecida, é margem que ninguém mediu. Abaixo do limite o peso quase não
     mexe, e o chip segue as regras de antes.

     O limite é o da memória de custos versionada, não um número desta trava:
     se alguém mudar o parâmetro, a trava segue o parâmetro. */
  var custosRepo = JSON.parse(fs.readFileSync(Custos.ARQ_CUSTOS_PADRAO, "utf8").replace(/^﻿/, ""));
  var limite = custosRepo.freteGratisAPartirDeRs;
  conferir("config/custos.padrao.json declara o limite do frete grátis", typeof limite === "number" && limite > 0, true);

  var acima = 289, abaixo = 43.9;
  conferir("os preços de teste ficam um de cada lado do limite", [acima >= limite, abaixo < limite], [true, true]);

  var pc = montar({ MLB1000000002: 20 }, custosRepo);
  var boa = { saudavel: { margemContribuicao: true } };
  var ruim = { saudavel: { margemContribuicao: false } };
  var foto = { visaoMatch: true };
  var semFoto = { visaoMatch: false, naoConferido: true };
  var est = pc.peso("MLB1000000001"), med = pc.peso("MLB1000000002");

  conferir("acima do limite, peso estimado, margem boa, foto conferida → NÃO sai verde",
    pc.estado(boa, foto, est, acima).verde, false);
  conferir("e sai marcado como peso a confirmar",
    pc.estado(boa, foto, est, acima).aConfirmarPeso, true);
  conferir("acima do limite com peso informado → verde, sem marca",
    pc.estado(boa, foto, med, acima), { verde: true, aConfirmarConfiguracao: false, aConfirmarPeso: false, aConfirmarQuantidade: false, aConfirmarMedida: false });
  conferir("abaixo do limite, peso estimado → verde (o peso quase não mexe ali)",
    pc.estado(boa, foto, est, abaixo), { verde: true, aConfirmarConfiguracao: false, aConfirmarPeso: false, aConfirmarQuantidade: false, aConfirmarMedida: false });
  conferir("margem ruim continua ruim — o peso a confirmar não a promove a neutra",
    pc.estado(ruim, foto, est, acima), { verde: false, aConfirmarConfiguracao: false, aConfirmarPeso: false, aConfirmarQuantidade: false, aConfirmarMedida: false });
  conferir("sem foto conferida e peso estimado: nem verde, e o peso continua a confirmar",
    pc.estado(boa, semFoto, est, acima), { verde: false, aConfirmarConfiguracao: false, aConfirmarPeso: true, aConfirmarQuantidade: false, aConfirmarMedida: false });

  /* memória sem o parâmetro (arquivo antigo, ou /api/custos ainda não
     respondeu): sem saber onde começa o frete grátis, não dá para dizer que o
     peso não importa */
  var semLimite = montar({}, { pesoPadraoKg: 0.3 });
  conferir("sem o limite na memória, peso estimado fica a confirmar até abaixo dele",
    semLimite.estado(boa, foto, semLimite.peso("MLB1000000001"), abaixo).aConfirmarPeso, true);
}

/* ═════════════ 2. a conta do card usa a decisão ═════════════ */

/* O defeito que esta parte pega é o de sempre: a peça certa e o card montando
   o texto por fora dela. Cada uso é procurado onde ele acontece. */
conferir("a conta aberta do card escreve o peso com textoDoPeso",
  /anaContaTxt\.textContent = "frete ML " \+ brl\(aval\.frete\) \+\s*" \(" \+ textoDoPeso\(peso\)/.test(appSrc), true);
conferir("o seletor do peso fica marcado enquanto o peso for estimado",
  /pesoSel\.classList\.toggle\("analise__pesosel--estimado", peso\.estimado \|\| peso\.fonte === "declarado"\)/.test(appSrc), true);
conferir("nenhum lugar do app.js escolhe o peso por fora de pesoDoProduto",
  (appSrc.match(/pesosPorId\[a\.id\]\)\s*\|\|\s*CalculoML\.taxas/g) || []).length, 0);
/* a coluna parte de contaDoCard, que pergunta o peso ao mesmo módulo que o
   pesoDoProduto — e testar-mesma-margem.js executa os dois lados */
conferir("a coluna de margem dos fornecedores usa o mesmo peso do card",
  /function avalDe\(valor, fornecedor\)\s*\{[\s\S]{0,200}contaDoCard\(a, fornecedor\)/.test(appSrc), true);
conferir("e a cor da coluna sai do mesmo estado do chip (peso estimado não fica verde na linha)",
  /corDaMargem\(aval, estadoDaMargem\(aval, f, pesoDoProduto\(a\.id, a, f\), a\.venda\.preco\)\.verde,/.test(appSrc), true);
conferir("o card pede o estado do chip a estadoDaMargem, com o peso e o preço dele",
  /var estado = estadoDaMargem\(aval, f, peso, a\.venda\.preco\)/.test(appSrc), true);
conferir("e é esse estado que decide o verde do chip de margem",
  /* desde 11/11/2026 a cor tem três estados (corDaMargem); o verde continua
     saindo só de estado.verde */
  /var corChip = corDaMargem\(aval, estado\.verde, custoIncertoDe\(estado, f\)\);\s*\n\s*var chipMargem = chip\("margem de contribuição",[\s\S]{0,1600}?corChip === "boa" \? true : corChip === "ruim" \? false : "neutra",\s*\n\s*pctFmt\(margemConhecida\)\)/.test(appSrc), true);
conferir("e que acende a marca de peso a confirmar",
  /if \(estado\.aConfirmarPeso\)\s*\{\s*\n\s*chipMargem\.className \+= " chip--pesoaconfirmar"/.test(appSrc), true);
conferir("a marca tem estilo próprio, âmbar — não a cor de alerta",
  /\.chip--pesoaconfirmar\s*\{[^}]*var\(--find-ink\)/.test(fs.readFileSync(path.join(RAIZ, "styles.css"), "utf8")), true);

/* ═════════════ 3. o limite chega ao card e sobrevive ao "Salvar" ═════════════

   O `lerCustos()` do servidor só conhecia as chaves do PADRAO do calculo-ml.js.
   Um campo novo no config/custos.json sumia duas vezes: da resposta de
   /api/custos (o card nunca o via) e do disco, no primeiro "Salvar" da Memória
   de custos — que regrava o arquivo a partir do que o `lerCustos()` devolve.
   As duas funções rodam aqui, de verdade, sobre um arquivo descartável. */

var servidorSrc = fs.readFileSync(path.join(RAIZ, "server.js"), "utf8");
function funcaoDoServidor(nome) {
  var i = servidorSrc.indexOf("\nfunction " + nome + "(");
  if (i < 0) return null;
  var j = servidorSrc.indexOf("\n}\n", i);
  return j < 0 ? null : servidorSrc.slice(i, j + 2);
}
var srcLer = funcaoDoServidor("lerCustos");
var srcGravar = funcaoDoServidor("gravarCustos");
conferir("lerCustos e gravarCustos moram no server.js", [!!srcLer, !!srcGravar], [true, true]);

if (srcLer && srcGravar) {
  var tmpCustos = fs.mkdtempSync(path.join(os.tmpdir(), "joom-custos-"));
  try {
    var custosTmp = Custos.naRaiz(tmpCustos);
    var arqCustos = custosTmp.ARQ_CUSTOS;
    fs.mkdirSync(path.dirname(arqCustos));
    fs.writeFileSync(arqCustos, JSON.stringify({ _nota: "teste", impostoPct: 7, freteGratisAPartirDeRs: 79 }));
    var mudo = { log: function () {}, error: function () {} };
    var srv = new Function("fs", "path", "Custos", "CalculoML", "console",
      srcLer + "\n" + srcGravar + "\nreturn { lerCustos: lerCustos, gravarCustos: gravarCustos };")(
      fs, path, custosTmp, CalculoML, mudo);

    conferir("/api/custos entrega o limite do frete grátis ao card",
      srv.lerCustos().freteGratisAPartirDeRs, 79);
    srv.gravarCustos({ impostoPct: 8 });
    var regravado = JSON.parse(fs.readFileSync(arqCustos, "utf8"));
    conferir("e o \"Salvar\" da Memória de custos não o apaga do disco",
      [regravado.impostoPct, regravado.freteGratisAPartirDeRs], [8, 79]);

    /* Desde 01/10/2026 o limite vive no config/custos.padrao.json, e o
       custos.json de quem opera é dele. Quem salvou a Memória de custos antes
       do PR #114 tem um arquivo SEM o campo — e ele tem de chegar do padrão,
       não sumir porque o arquivo da pessoa não o conhece. */
    fs.writeFileSync(arqCustos, JSON.stringify({ _nota: "de antes do #114", impostoPct: 4 }));
    fs.writeFileSync(custosTmp.ARQ_CUSTOS_PADRAO, JSON.stringify({ impostoPct: 7, freteGratisAPartirDeRs: 79 }));
    conferir("arquivo de quem opera sem o campo: o limite chega do padrão",
      [srv.lerCustos().impostoPct, srv.lerCustos().freteGratisAPartirDeRs], [4, 79]);
    srv.gravarCustos({ impostoPct: 5 });
    var antigo = JSON.parse(fs.readFileSync(arqCustos, "utf8"));
    conferir("e o \"Salvar\" grava o ajuste no arquivo da pessoa, com o limite junto",
      [antigo.impostoPct, antigo.freteGratisAPartirDeRs], [5, 79]);
  } finally {
    try { fs.rmSync(tmpCustos, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
  }
}

/* ═════════════ 4. o relatório final, gerado de verdade ═════════════ */

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "joom-peso-"));
try {
  fs.mkdirSync(path.join(tmp, "nucleo"));
  fs.mkdirSync(path.join(tmp, "config"));
  ["calculo-ml.js", "conta-do-produto.js"].forEach(function (f) {
    fs.copyFileSync(path.join(RAIZ, "nucleo", f), path.join(tmp, "nucleo", f));
  });
  var custos = { impostoPct: 7, comissaoMlPct: 16.5, operacionalPct: 0, tacosPct: 0,
    categoriaFrete: "default", pesoPadraoKg: 0.3, margemLucroMinimaPct: 10 };
  fs.writeFileSync(Custos.naRaiz(tmp).ARQ_CUSTOS, JSON.stringify(custos));
  fs.writeFileSync(Custos.naRaiz(tmp).ARQ_PESOS, JSON.stringify({
    pesos: { MLB1000000002: 20 }, _fontes: { MLB1000000002: "manual (painel)" }
  }));

  function achado(id, nome) {
    return { id: id, nome: nome, categoria: "Casa > Móveis", imagem: "",
      venda: { preco: 289, visitas30d: 300 },
      custo: { fornecedores: [{ valor: 60, custoEfetivo: 60, url: "#", moqUn: 10, moqValor: 600 }] } };
  }
  var dados = { pedido: "teste-peso", consulta: "suporte de chão", atualizadoEm: "01/10/2026",
    semCusto: 0, achados: [achado("MLB1000000001", "Suporte de chão sem peso informado"),
      achado("MLB1000000002", "Suporte de chão com peso informado")] };
  fs.writeFileSync(path.join(tmp, "data.js"), "window.JOOM_DATA = " + JSON.stringify(dados) + ";\n");

  var r = childProcess.spawnSync(process.execPath,
    [path.join(RAIZ, "scripts", "relatorio-final.js"), "--raiz", tmp, "--sem-pdf"],
    { encoding: "utf8" });
  conferir("o relatório roda sobre a pasta descartável", r.status, 0);
  if (r.status !== 0) console.log((r.stderr || r.stdout || "").split("\n").slice(0, 6).join("\n"));

  var html = "";
  try { html = fs.readFileSync(path.join(tmp, "dados", "relatorio-final", "relatorio.html"), "utf8"); }
  catch (e) { /* conferido abaixo */ }

  function artigo(id) {
    var i = html.indexOf("id='op-" + id + "'");
    if (i < 0) return "";
    var j = html.indexOf("</article>", i);
    return html.slice(i, j < 0 ? html.length : j);
  }
  function linhaDoRanking(id) {
    var i = html.indexOf("href='#op-" + id + "'");
    if (i < 0) return "";
    var j = html.indexOf("</tr>", html.indexOf("class='detalhe'", i));
    return html.slice(i, j < 0 ? html.length : j);
  }

  var estimado = artigo("MLB1000000001");
  var medido = artigo("MLB1000000002");
  conferir("o relatório tem os dois produtos", [!!estimado, !!medido], [true, true]);
  conferir("o produto sem peso sai com a marca na conta", /peso estimado/.test(estimado), true);
  conferir("e a marca diz qual peso entrou", estimado.indexOf(CalculoML.rotuloPeso(0.3)) !== -1, true);
  conferir("o produto com peso informado sai sem a marca", /estimado/.test(medido), false);
  conferir("a recomendação do produto sem peso avisa que o frete é estimado",
    /peso estimado/.test(linhaDoRanking("MLB1000000001")), true);
  conferir("a do produto com peso, não",
    /estimado/.test(linhaDoRanking("MLB1000000002")), false);

  /* e cada margem usa o peso que diz usar — a marca certa sobre a conta errada
     seria outra afirmação sem medida */
  function margemEsperada(kg) {
    var cfg = Object.assign({}, custos, { pesoPadraoKg: kg });
    var m = CalculoML.avaliar(289, 60, cfg).margemContribuicaoPct;
    return m.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
  }
  conferir("a margem do estimado é a de 300 g (" + margemEsperada(0.3) + ")",
    estimado.indexOf(margemEsperada(0.3)) !== -1, true);
  conferir("a do informado é a de 20 kg (" + margemEsperada(20) + ")",
    medido.indexOf(margemEsperada(20)) !== -1, true);
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* tmp do sistema */ }
}

console.log("");
if (erros) {
  console.error(erros + " de " + casos + " conferências falharam — " +
    "um card ou relatório com peso padrão sairia sem dizer que o peso é estimado.");
  process.exit(1);
}
console.log("peso estimado declarado · " + casos + " conferências");
