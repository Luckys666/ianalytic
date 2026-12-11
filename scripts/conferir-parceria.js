/* ============================================================
   conferir-parceria.js — a distribuição está creditando alguém?

   O modo degradado do nucleo/links.js é uma boa rede de proteção: sem parceria
   legível, o cliente ainda compra, só que sem comissão. O problema é que ele é
   SILENCIOSO por natureza — nada quebra, nada trava, o painel funciona igual.
   Uma distribuição inteira pode sair assim e a primeira notícia vem no mês
   seguinte, no extrato vazio.

   Este script existe para que isso seja um erro visível, e não um silêncio.
   Ele é a mesma checagem que a CI faz antes de a main virar release.

       node scripts/conferir-parceria.js             # falha se ninguém recebe (sem rede)
       node scripts/conferir-parceria.js --aviso     # só relata, sai 0 (PR)
       node scripts/conferir-parceria.js --ao-vivo   # pergunta ao /r/ de VERDADE (ver abaixo)

   Ele NÃO valida se o link paga de verdade — isso só o extrato do programa de
   afiliados responde. Ele valida que existe link para pagar.

   O SILÊNCIO MUDOU DE LADO (13/08/2026)
   Este script foi escrito para eliminar um silêncio e passou a produzir outro.
   Quando `redirect.base` está preenchido, o crédito deixa de ser decidido aqui
   e passa a ser decidido pelo servidor — e o script continuava respondendo
   "ok — a distribuição credita quem deve" só porque o campo estava preenchido.
   Ele conferia o lado do cliente depois que o crédito tinha mudado de lado.

   Medido em 11/08/2026, à mão:
       GET /r/joompro?u=<uma página de produto da JoomPro>
       → 302 para o alvo, SEM marca nenhuma.
   A variável PARCEIROS não estava no servidor. Todo clique do painel saía cru,
   a comissão não era de ninguém, e a trava estava verde.

   Por isso agora ele PERGUNTA: pede o /r/ de verdade e olha o Location. É a
   mesma pergunta que foi feita na mão, e a razão de o conserto ter demorado
   é que ninguém a fazia sozinho. Sem conseguir perguntar, ele não afirma que
   está tudo certo — dizer "não deu para confirmar" é o mínimo que uma trava
   deve a quem confia nela.

   PERGUNTAR CUSTA CLIQUES DE VERDADE (16/10/2026)
   Cada pergunta é um GET no /r/ da produção, e o /r/ não distingue teste de
   cliente: soma no contador do rodízio e grava um "clique" no log que os
   parceiros usam para conferir a divisão. A CI rodava isto em todo PR e em
   todo push na main, 6 perguntas por vez — 36 cliques de teste entraram em 6
   minutos numa noite de PRs. Por isso a pergunta deixou de ser o padrão: sem
   `--ao-vivo` o script confere tudo o que dá sem rede e DIZ que não consultou
   o servidor. `--ao-vivo` é passo de versão, com OK de quem publica e os
   cliques anotados (docs/regras/quality-gates.md, portão V3 — documento do
   repositório de desenvolvimento, não acompanha o pacote). `--sem-rede`
   continua aceito, e é o mesmo que não passar nada.
   ============================================================ */

var fs = require("fs");
var path = require("path");
var Links = require("../nucleo/links.js");

var PARCERIA = path.join(__dirname, "..", "nucleo", "parceria.json");
var soAviso = process.argv.indexOf("--aviso") >= 0;
var aoVivo = process.argv.indexOf("--ao-vivo") >= 0;
var semRede = !aoVivo || process.argv.indexOf("--sem-rede") >= 0;
var conferirEnv = process.argv.indexOf("--env") >= 0;

var problemas = [];
var notas = [];
var baseParaPerguntar = null;

/* O que perguntar ao servidor. Um produto qualquer serve: o que se mede é se a
   resposta sai marcada, não para onde ela aponta.

   O host vem do nucleo/links.js e NÃO escrito aqui: a trava de CI reprova
   qualquer domínio Joom fora daquele módulo, e com razão — foi assim que a URL
   se espalhou por cinco arquivos antes. Escrever o domínio literal nesta linha
   quebrou a trava em 13/08/2026, no mesmo commit que consertava outra. */
var ALVO_DE_TESTE = Links.HOST_JOOMPRO + "/pt-br/products/000000000000000000000000";

var cfg = null;
try {
  cfg = JSON.parse(fs.readFileSync(PARCERIA, "utf8").replace(/^﻿/, ""));
} catch (e) {
  problemas.push("nucleo/parceria.json não é JSON legível: " + (e.message || e));
}

if (cfg) {
  var base = (cfg.redirect || {}).base;
  var lista = (cfg.parceiros || []).filter(function (p) { return p && p.id; });

  /* Com o redirect no ar, quem decide e credita é o servidor: o repo do cliente
     não precisa (e não deve) carregar marca de afiliado nenhuma. */
  if (base) {
    if (!/^https:\/\//i.test(base)) {
      problemas.push("redirect.base precisa ser https — veio " + JSON.stringify(base) + ".");
    } else {
      /* Nota deliberadamente sem veredito: quem decide se credita é a resposta
         do servidor, lá embaixo, não o fato de este campo estar preenchido. */
      notas.push("redirect configurado (" + base + "): quem credita é o servidor.");
      baseParaPerguntar = base;
    }
  }

  if (!lista.length) {
    problemas.push("nenhum parceiro em parceria.json — todo link sai cru, sem comissão.");
  }

  /* Sem redirect, a marca de cada parceiro é o que faz a comissão existir. Um
     parceiro sem marca não é "um parceiro que ganha zero": ele emite link cru e
     leva a vez dele no rodízio junto, o que também tira do bolso dos outros. */
  if (!base) {
    lista.forEach(function (p) {
      if (!p.joompulse && !p.joompro) {
        problemas.push("parceiro " + JSON.stringify(p.id) + " está sem joompulse e sem joompro — a vez dele no rodízio sai sem comissão.");
      } else if (!p.joompulse) {
        problemas.push("parceiro " + JSON.stringify(p.id) + " não tem marca de joompulse — a assinatura, que é a comissão recorrente, sai sem crédito.");
      } else if (!p.joompro) {
        notas.push("parceiro " + p.id + " tem joompulse mas não joompro: as compras dele saem sem crédito.");
      }
    });
  }

  /* Placeholder que sobreviveu ao preenchimento é o jeito mais provável de isso
     dar errado — o arquivo parece configurado e não está. */
  lista.forEach(function (p) {
    if (/preencher|^\(|^TODO/i.test(String(p.nome || ""))) {
      problemas.push("parceiro " + JSON.stringify(p.id) + " ainda está com o nome de exemplo (" + p.nome + ").");
    }
  });

  var vistos = {};
  lista.forEach(function (p) {
    if (vistos[p.id]) problemas.push("id de parceiro repetido: " + JSON.stringify(p.id) + " — o rodízio conta os dois como um só.");
    vistos[p.id] = true;
  });

  if (lista.length) {
    notas.push(lista.length + " parceiro(s) no rodízio: " + lista.map(function (p) { return p.id; }).join(", ") + ".");
  }
}

/* A pergunta que importa, respondida pela MESMA função que o produto usa em
   tempo de execução. Duas definições de "está creditando" divergiriam. */
if (Links.degradado()) {
  problemas.push("MODO DEGRADADO: nesta configuração todo link sai cru. A distribuição não credita ninguém.");
}

/* ------------------------------------------------ a pergunta ao servidor */

/* Pede o /r/ de verdade e olha o Location. Sem seguir o redirect: o que
   interessa é o cabeçalho, e seguir levaria a uma página da Joom que não
   responde nada sobre crédito.

   "Tem marca" é definido como "o Location não é o alvo puro". É de propósito
   mais frouxo que conferir um parâmetro específico: cada programa de afiliado
   marca de um jeito, e uma regra que só conhece o formato de hoje reprova o
   próximo. O caso que precisa ser pego é o oposto — o 302 que devolve o alvo
   igualzinho ao que entrou, que é o que acontece quando a variável PARCEIROS
   não existe no servidor. */
async function umaPergunta(base) {
  var url = base.replace(/\/+$/, "") + "/r/joompro?u=" + encodeURIComponent(ALVO_DE_TESTE);

  var resposta;
  try {
    resposta = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
      headers: { "user-agent": "joom-pulse conferir-parceria" }
    });
  } catch (e) {
    return { erroDeRede: String(e.message || e) };
  }

  var destino = resposta.headers.get("location");

  if (resposta.status < 300 || resposta.status >= 400 || !destino) {
    return { semRedirect: resposta.status + (destino ? "" : " sem cabeçalho Location") };
  }

  /* O TETO POR IP RESPONDE IGUAL A "NINGUÉM É CREDITADO" — e não é a mesma coisa.
     Esta medição faz uma volta inteira do rodízio de uma vez, do mesmo IP: é
     exatamente o padrão que o teto do servidor existe para conter. Barrado, o
     /r/ devolve o alvo cru — o MESMO sintoma da PARCEIROS ausente. Sem
     distinguir os dois, esta trava mandaria alguém mexer numa variável de
     produção que está certa. O servidor diz qual é qual em X-Rodizio. */
  if (String(resposta.headers.get("x-rodizio") || "").toLowerCase() === "teto") {
    return { teto: true };
  }

  /* O 302 que devolve o alvo cru: exatamente o estado medido em 11/08/2026. */
  var cru = destino === ALVO_DE_TESTE || destino === encodeURI(ALVO_DE_TESTE);
  return { cru: cru, destino: destino };
}

/* UMA PERGUNTA NÃO BASTA — o rodízio decide a cada clique.
   A primeira versão desta trava perguntava uma vez só. Com três parceiros no
   rodízio e a marca de apenas um preenchida no servidor, ela aprovava ou
   reprovava conforme a sorte: se a vez fosse do parceiro marcado, a resposta
   vinha marcada e a trava dizia que estava tudo certo — enquanto dois terços
   dos cliques reais saíam crus.

   Perguntar N vezes (uma volta inteira do rodízio, com folga) transforma isso
   numa medição: se QUALQUER uma voltar crua, alguém no rodízio não credita.

   As respostas distintas também são contadas — servem para ver se o rodízio
   está girando de verdade. Uma marca só, repetida N vezes, pode ser rodízio
   parado, e isso concentra a comissão inteira em um parceiro. */
async function perguntarAoServidor(base, quantosParceiros) {
  var voltas = Math.max(3, (quantosParceiros || 1) * 2);
  var crus = 0, marcados = [], erro = null;

  for (var i = 0; i < voltas; i++) {
    var r = await umaPergunta(base);

    if (r.erroDeRede) {
      erro = "não deu para perguntar ao servidor (" + r.erroDeRede + "). " +
        "A trava NÃO está afirmando que a distribuição credita — ela não conseguiu conferir. " +
        "Sem rede, rode sem --ao-vivo: o script confere o que dá e diz que não consultou o servidor.";
      break;
    }
    if (r.semRedirect) {
      erro = "o servidor respondeu " + r.semRedirect + " — o redirect de afiliado não está no ar.";
      break;
    }
    if (r.teto) {
      erro = "o teto por IP do servidor barrou esta medição (X-Rodizio: teto). " +
        "A trava NÃO está afirmando que a distribuição credita, nem que ela deixou de creditar — " +
        "ela mediu rápido demais do mesmo endereço. Espere a janela do teto passar e rode de novo, " +
        "ou meça de outra rede.";
      break;
    }
    if (r.cru) crus++;
    else if (marcados.indexOf(r.destino) < 0) marcados.push(r.destino);
  }

  if (erro) return { confirmado: false, problema: erro };

  if (crus) {
    return {
      confirmado: false,
      problema: crus + " de " + voltas + " respostas vieram com o link CRU (302 para o próprio alvo, " +
        "sem marca): nessas vezes ninguém é creditado. " +
        (crus === voltas
          ? "É o sintoma de a variável PARCEIROS não estar no ambiente do servidor de " +
            "redirecionamento — quem publica esse servidor a define lá, não nesta máquina."
          : "Como só uma parte sai crua, o mais provável é que a PARCEIROS tenha parceiro SEM marca: " +
            "no rodízio, a vez dele sai sem comissão. Preencha a marca de todos.") +
        " Os ids nela têm que ser iguais aos de nucleo/parceria.json."
    };
  }

  return { confirmado: true, voltas: voltas, distintos: marcados.length, exemplo: marcados[0] };
}

/* ------------------------------------- conferir o PARCEIROS antes de colar */

/* POR QUE ISTO EXISTE
   O servidor lê PARCEIROS com JSON.parse dentro de um try/catch e, se falhar,
   devolve LISTA VAZIA e segue (api/r/[destino].js). O efeito de uma vírgula
   sobrando é: nenhum parceiro, todo link cru, nada quebrado na cara de
   ninguém. O erro aparece só no log da Vercel e no extrato do mês seguinte.

   Então a hora de conferir é ANTES de colar. Rode com o mesmo valor:

       PARCEIROS='[...]' node scripts/conferir-parceria.js --env

   Ele checa o que o servidor não checa: se o JSON abre, se os ids batem com os
   de nucleo/parceria.json, e se cada marca é utilizável — porque marca vazia
   não é erro para o servidor, é só um parceiro que nunca recebe. */
function conferirValorDaEnv() {
  var bruto = process.env.PARCEIROS;
  console.log("conferindo o valor de PARCEIROS antes de ele ir para o servidor\n");

  if (!bruto) {
    console.log("::error::a variável PARCEIROS não está definida nesta shell.");
    console.log("");
    console.log("  PARCEIROS='[{\"id\":\"...\",\"joompro\":\"...\",\"joompulse\":\"...\"}]' \\");
    console.log("    node scripts/conferir-parceria.js --env");
    process.exit(1);
  }

  var lista;
  try {
    lista = JSON.parse(bruto);
  } catch (e) {
    console.log("::error::não é JSON válido: " + e.message);
    console.log("");
    console.log("O servidor faz JSON.parse com try/catch: ele NÃO quebra, devolve lista vazia");
    console.log("e todo link sai cru. Este é o erro que mais se parece com estar tudo certo.");
    process.exit(1);
  }

  if (!Array.isArray(lista)) {
    console.log("::error::o valor tem que ser um ARRAY de parceiros, veio " + typeof lista + ".");
    process.exit(1);
  }

  var idsDoRepo = cfg ? (cfg.parceiros || []).map(function (p) { return p.id; }).filter(Boolean) : [];
  var problemasEnv = [];
  var idsNaEnv = [];

  lista.forEach(function (p, i) {
    var onde = "parceiro " + (i + 1) + (p && p.id ? " (" + p.id + ")" : "");
    if (!p || !p.id) { problemasEnv.push(onde + " está sem `id`"); return; }
    idsNaEnv.push(p.id);

    ["joompro", "joompulse"].forEach(function (tipo) {
      var marca = p[tipo];
      if (!marca) {
        problemasEnv.push(onde + " está sem marca de " + tipo + " — a vez dele no rodízio sai sem comissão");
        return;
      }
      if (/^https?:/i.test(marca)) {
        var host;
        try { host = new URL(marca).hostname.toLowerCase(); } catch (e) {
          problemasEnv.push(onde + ": a marca de " + tipo + " parece URL e não abre — " + marca);
          return;
        }
        var esperado = tipo === "joompro" ? "joom.pro" : "joompulse.com";
        if (host !== esperado && host !== "www." + esperado) {
          problemasEnv.push(onde + ": a marca de " + tipo + " aponta para " + host + ", e devia ser " + esperado);
        }
        if (!/^https:/i.test(marca)) {
          problemasEnv.push(onde + ": a marca de " + tipo + " é http, e o servidor só aceita https");
        }
      } else if (/[\s]/.test(marca)) {
        problemasEnv.push(onde + ": a marca de " + tipo + " tem espaço — como query isso quebra o link");
      }
    });
  });

  /* Id que não existe no repo nunca é sorteado pelo servidor? Ao contrário: o
     servidor sorteia sobre a SUA lista. Um id divergente não some — ele recebe
     comissão sem constar do rateio publicado, que é pior que não receber. */
  idsNaEnv.forEach(function (id) {
    if (idsDoRepo.length && idsDoRepo.indexOf(id) < 0) {
      problemasEnv.push("o id " + JSON.stringify(id) + " não existe em nucleo/parceria.json (" + idsDoRepo.join(", ") + ")");
    }
  });
  idsDoRepo.forEach(function (id) {
    if (idsNaEnv.indexOf(id) < 0) {
      problemasEnv.push("o parceiro " + JSON.stringify(id) + " está em nucleo/parceria.json e FALTA nesta variável — ele nunca receberia");
    }
  });

  console.log("  " + lista.length + " parceiro(s) na variável: " + idsNaEnv.join(", "));
  console.log("");

  if (problemasEnv.length) {
    problemasEnv.forEach(function (p) { console.log("::error::" + p); });
    console.log("");
    console.log(problemasEnv.length + " problema(s). Não cole ainda.");
    process.exit(1);
  }

  console.log("ok — o valor está utilizável. Depois de colar na Vercel e fazer o deploy,");
  console.log("rode `node scripts/conferir-parceria.js --ao-vivo` para confirmar contra o servidor");
  console.log("(soma cliques no contador real do rodízio: anote quantos).");
  process.exit(0);
}

async function main() {
  if (conferirEnv) return conferirValorDaEnv();

  if (baseParaPerguntar && semRede) {
    notas.push("o servidor NÃO foi consultado, então o crédito pelo servidor não foi confirmado daqui. " +
      "Se um link abrir sem parceiro, avise quem te entregou a cópia.");
  } else if (baseParaPerguntar) {
    var quantos = cfg ? ((cfg.parceiros || []).filter(function (p) { return p && p.id; }).length) : 1;
    var r = await perguntarAoServidor(baseParaPerguntar, quantos);
    if (r.confirmado) {
      notas.push(r.voltas + " de " + r.voltas + " respostas do servidor vieram marcadas.");
      /* Rodízio parado concentra a comissão inteira em um parceiro, e por fora
         parece que está tudo certo — os links saem marcados, afinal. */
      if (quantos > 1 && r.distintos === 1) {
        notas.push("ATENÇÃO: todas apontaram para a MESMA marca. Com " + quantos +
          " parceiros, ou o rodízio não está girando, ou os " + quantos + " usam a mesma marca.");
      }
      notas.push("exemplo: " + String(r.exemplo).slice(0, 80) + (String(r.exemplo).length > 80 ? "…" : ""));
    } else {
      problemas.push(r.problema);
    }
  }

  notas.forEach(function (n) { console.log("  · " + n); });

  if (!problemas.length) {
    /* A afirmação só é feita quando há base para fazê-la: ou não há redirect e
       as marcas locais estão de pé, ou há redirect e o servidor respondeu
       marcado. O caminho de "--sem-rede com redirect" nunca chega aqui limpo. */
    if (baseParaPerguntar && semRede) {
      console.log("ok até onde deu para conferir — o crédito pelo servidor NÃO foi confirmado (o servidor não foi consultado daqui).");
      process.exit(0);
    }
    console.log("ok — a distribuição credita quem deve.");
    process.exit(0);
  }

  var marca = soAviso ? "::warning::" : "::error::";
  console.log("");
  problemas.forEach(function (p) { console.log(marca + p); });
  console.log("");
  console.log("Conserto: preencher nucleo/parceria.json (zona travada — é decisão de quem publica,");
  console.log("não do cliente). Com o redirect do servidor no ar, preencher redirect.base resolve");
  console.log("os três de uma vez e tira as marcas do repositório do cliente — mas aí quem precisa");
  console.log("estar configurado é o SERVIDOR, e isso só a medida no próprio servidor responde.");

  process.exit(soAviso ? 0 : 1);
}

main();
