/* ============================================================
   testar-o-que-o-texto-promete.js — TRAVA: o texto não pode contradizer
   o padrão que o pacote entrega

       node scripts/testar-o-que-o-texto-promete.js

   POR QUE ESTA TRAVA EXISTE
   Em 27/08/2026 o refino de visão passou a vir LIGADO (`refinoVisao: true` no
   `config/regras.padrao.json`, PR #96 — "o portão da identidade existia só no
   papel"). A mudança foi de uma linha. A frase que ela desmentia estava em
   SETE lugares, e nenhum deles mudou junto:

       CLAUDE.md ....................... "vem desligada por padrão"
       docs/cliente/LEIA-ME.md ......... "vem desligada neste pacote"
       docs/cliente/LEIA-ME.md ......... a tabela "como vem de fábrica"
       config/regras.padrao.json ....... "por isso vem desligado", duas linhas
                                          acima de "refinoVisao": true
       README.md ....................... "Essa vem desligada"
       index.html ...................... "Vem desligado" — na CAPA
       agente/skills/destravar/ ........ "Ela vem desligada"

   Seis dias assim, e o pacote inteiro dizendo ao cliente o contrário do que
   fazia. Nada quebrou: quem lê acredita, quem roda vê outra coisa, e a conta
   de IA que o texto prometia não gastar foi gasta.

   Consertar as sete não resolve — a oitava nasce na próxima vez. O que fecha a
   classe é uma trava que leia o PADRÃO REAL e recuse o texto que o desmente.

   O QUE ELA CONFERE
   Para cada regra abaixo: se o padrão do pacote está LIGADO, nenhum arquivo
   versionado pode afirmar que ela vem desligada — e vice-versa. A busca é por
   afirmação sobre o PADRÃO ("vem desligado", "desligada por padrão"), não pela
   palavra "desligado", que é legítima em qualquer instrução de como desligar.

   E, desde 01/10/2026, as CONEXÕES: a que o portão do painel exige não pode
   ser chamada de opcional em texto nenhum (ver "AS CONEXÕES QUE O PORTÃO
   EXIGE", mais abaixo).

   Só o que o git rastreia, pelo mesmo motivo do testar-docs: o pacote sai de
   `git archive`, e arquivo não versionado nunca chega a quem baixa.
   ============================================================ */

var fs = require("fs");
var path = require("path");

var RAIZ = path.join(__dirname, "..");

/* As regras cujo estado o texto anuncia. `nome` é a chave no
   regras.padrao.json; `assunto` são as palavras que indicam que a frase fala
   DESTA regra, e não de outra coisa que também liga e desliga. */
var REGRAS = [
  {
    nome: "refinoVisao",
    rotulo: "o refino de visão (a comparação de fotos)",
    /* "conferir", e não só "conferência": a CAPA do painel fala do refino sem
       nomear nenhuma das duas — "conferir se o fornecedor é mesmo o produto do
       anúncio roda no seu plano de IA". Com o assunto pedindo o substantivo, a
       trava passou verde com "Vem desligado" recolocado ali de propósito, que é
       o pior lugar de todos para a frase morta sobreviver. */
    assunto: /(refino|vis[ãa]o|confer(ir|[êe]ncia|e |em )|identidade|compara(r|[çc][ãa]o)[^.]{0,24}fotos?|foto do an[úu]ncio|segunda camada)/i
  },
  {
    nome: "exigirVisaoAprovada",
    rotulo: "o portão da identidade (exigir visão aprovada)",
    assunto: /(exigir vis[ãa]o|portão da identidade|portao da identidade|s[óo] o mesmo produto)/i
  }
];

/* A frase que AFIRMA um padrão. "para desligar", "se você desligar" e
   "com ela desligada" não entram: são instrução de uso, não anúncio. */
var DIZ_QUE_VEM_DESLIGADO = /(vem|vêm|vem sempre) desligad|desligad[oa]s? por padr[ãa]o|desligad[oa]s? (neste|nesta|no) (pacote|distribui[çc][ãa]o)/i;
var DIZ_QUE_VEM_LIGADO = /(vem|vêm|vem sempre) ligad|ligad[oa]s? por padr[ãa]o/i;

/* CASOS LEGÍTIMOS, um a um e com o motivo.

   Nenhuma exceção por arquivo inteiro: a assinatura é um pedaço do próprio
   texto, então ela morre junto com o trecho que a justifica — e o dia em que
   alguém reescrever aquele parágrafo, a trava volta a olhar. */
var PERDOADOS = [
  {
    trecho: "o passo que a produz",
    porque: "montar-data.js cita a frase de um testador descrevendo a MÁQUINA " +
            "dele (config com refinoVisao: false), não o padrão do pacote"
  },
  {
    trecho: "Este comentário dizia",
    porque: "app.js registra que o comentário dizia isso ANTES de 27/08 — é " +
            "história datada, não anúncio"
  },
  {
    trecho: "naquele dia a conferência",
    porque: "index.html narra o caso de dois testadores, com a data e a " +
            "ressalva de que desde 27/08 vem ligada"
  },
  {
    trecho: "Ela dizia",
    porque: "index.html, o comentário que registra esta própria correção"
  },
  {
    trecho: "SETE lugares",
    porque: "este arquivo, que precisa citar as frases para explicar a trava"
  },

  /* As conexões do portão (ver "AS CONEXÕES QUE O PORTÃO EXIGE", abaixo). */
  {
    trecho: "Até a v1.1.0 ela era opcional",
    porque: "docs/regras/instalacao.md conta que a conta do ML JÁ FOI opcional, " +
            "com a versão em que deixou de ser — história datada, não anúncio"
  },
  {
    trecho: "Etapa MODULAR e OPCIONAL da esteira",
    porque: "pre-analise.js: opcional é a ETAPA de pré-análise (roda por comando " +
            "manual), não a conexão com o Mercado Livre citada no título"
  },
  {
    trecho: "Vocabulário de mercado da Joom Pulse (opcional)",
    porque: "pre-analise.js: opcional é o arquivo de vocabulário que a pré-análise " +
            "lê se existir, não a conexão com a Joom Pulse"
  },
  {
    trecho: "único ainda manual — opcional",
    porque: "docs/regras/pre-analise.md: opcional é o bloco `reviews` da " +
            "pré-análise, não a conexão com a Joom Pulse"
  },
  {
    trecho: "(opcional) conferir-ficha.js",
    porque: "docs/regras/estrutura.md: no diagrama, opcional é o refino de visão " +
            "(que se desliga na aba Regras), não a JoomPro da linha de cima"
  },
  {
    trecho: "e referencia e",
    porque: "montar-data.js: opcional é o levantamento de anúncios irmãos, não a " +
            "conta do Mercado Livre citada duas linhas acima"
  }
];

/* SÓ O QUE VAI NO PACOTE.

   Esta trava é sobre o que o produto PROMETE a quem baixa, então o alcance dela
   é o alcance do `git archive`: o que é `export-ignore` não chega a ninguém de
   fora. A diferença não é acadêmica — o ponto de retomada do time, que vive em
   docs/time/ e não acompanha o pacote, é registro interno, e registro interno
   CITA as frases antigas para explicar por que mudaram. A primeira versão desta trava reprovou a própria seção que descreve
   este conserto, porque não sabe distinguir citação de anúncio. Não precisa
   saber: basta não olhar para onde a citação é o trabalho. */
function listarVersionados() {
  var cp = require("child_process");
  var rels;
  try {
    rels = cp.execFileSync("git", ["-C", RAIZ, "ls-files", "-z"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).split("\0").filter(Boolean);
  } catch (e) {
    return null;   /* pacote sem .git: cai no varredor de disco */
  }
  try {
    /* uma chamada só para todos: o check-attr aceita a lista na entrada */
    var attr = cp.execFileSync("git", ["-C", RAIZ, "check-attr", "--stdin", "-z", "export-ignore"],
      { input: rels.join("\0"), encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] });
    /* a saída vem em trincas: caminho, atributo, valor */
    var campos = attr.split("\0");
    var fora = {};
    for (var i = 0; i + 2 < campos.length; i += 3) {
      if (campos[i + 2] === "set") fora[campos[i]] = true;
    }
    return rels.filter(function (r) { return !fora[r]; });
  } catch (e) {
    return rels;   /* sem check-attr, olhar demais é melhor que olhar de menos */
  }
}

function listarDoDisco(dir, prefixo, saida) {
  saida = saida || [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    if (e.name === "node_modules" || e.name === "dados" || e.name === ".git") return;
    var rel = prefixo ? prefixo + "/" + e.name : e.name;
    if (e.isDirectory()) listarDoDisco(path.join(dir, e.name), rel, saida);
    else saida.push(rel);
  });
  return saida;
}

var TEXTO = /\.(md|html|js|json)$/i;

/* o caminho do padrão vem do nucleo/config.js, que é quem monta caminho de config/ */
var padrao = JSON.parse(fs.readFileSync(require(path.join(RAIZ, "nucleo", "config.js")).par("regras").ARQ_PADRAO, "utf8"));
var versionados = listarVersionados();
var arquivos = (versionados || listarDoDisco(RAIZ, "")).filter(function (r) { return TEXTO.test(r); });

console.log("trava do que o texto promete — o anúncio contra o padrão\n");
console.log("  " + arquivos.length + " arquivos de texto" +
  (versionados ? " versionados" : " (sem .git: varri o disco)"));

var acusados = [];

REGRAS.forEach(function (regra) {
  var ligada = padrao[regra.nome] === true;
  var proibida = ligada ? DIZ_QUE_VEM_DESLIGADO : DIZ_QUE_VEM_LIGADO;
  console.log("  " + regra.nome + " vem " + (ligada ? "LIGADO" : "DESLIGADO") +
    " — nenhum texto pode dizer o contrário");

  arquivos.forEach(function (rel) {
    /* Este arquivo não se examina. Ele PRECISA citar as frases proibidas —
       para explicar o que procura, e para registrar as duas vezes em que
       passou verde com a frase morta recolocada de propósito. Foi o gancho de
       pre-commit que pegou isso, reprovando o commit da própria trava. */
    if (/testar-o-que-o-texto-promete\.js$/.test(rel)) return;

    var conteudo;
    try { conteudo = fs.readFileSync(path.join(RAIZ, rel), "utf8"); } catch (e) { return; }
    if (!proibida.test(conteudo)) return;

    conteudo.split(/\r?\n/).forEach(function (linha, i) {
      if (!proibida.test(linha)) return;
      /* A frase tem de estar falando DESTA regra — e o assunto costuma ABRIR o
         parágrafo, longe da linha que faz a afirmação.

         Seis linhas para cada lado, e o número saiu de um erro: com duas, a
         primeira versão desta trava passou VERDE com a frase morta recolocada
         de propósito no README. O "A conferência acontece em duas camadas" que
         dava o assunto estava a quatro linhas da afirmação. Uma trava que não
         reprova o caso que a originou não é trava. */
      var vizinhanca = conteudo.split(/\r?\n/).slice(Math.max(0, i - 6), i + 7).join(" ");
      if (!regra.assunto.test(vizinhanca)) return;
      if (PERDOADOS.some(function (p) { return vizinhanca.indexOf(p.trecho) >= 0; })) return;
      acusados.push({ arquivo: rel, linha: i + 1, regra: regra, texto: linha.trim().slice(0, 90) });
    });
  });
});

/* ── AS CONEXÕES QUE O PORTÃO EXIGE ─────────────────────────────────────────

   A mesma classe de defeito, com outra fonte da verdade. Desde a v1.1.0 o
   painel esconde o formulário de busca enquanto qualquer conexão do portão
   estiver fora (`pintarPrevoo`, no app.js) — a conta do Mercado Livre entre
   elas. Em 01/10/2026 cinco textos ainda a chamavam de opcional: "OPCIONAL.
   Sem isto o painel funciona" no topo do conectar-ml.js, "(opcional)" no fluxo
   de conectar, "O painel funciona assim mesmo" no --status, "(é opcional...)"
   no erro do meli-auth.js e "# opcional" no roteiro de instalação do
   framework.md. O mesmo erro do refino de visão, em outro assunto: a regra
   mudou em um lugar, e o texto que ela desmentia ficou onde estava.

   A verdade é o PORTÃO, lido do código que o executa: as chaves de
   PAPEL_CONEXAO, desde que o `pintarPrevoo` ainda filtre as caídas por elas e
   esconda o formulário. Se a trava não achar isso, ela reprova — não saber
   qual conexão o portão exige não é motivo para passar verde.

   Exigida → nenhum texto pode chamá-la de opcional. Fora do portão → nenhum
   texto pode chamá-la de obrigatória. O que continua permitido é descrever o
   MECANISMO: um script que pula sem quebrar quando a conta falta ("demanda não
   medida", avisada na tela) não está dizendo que ela é opcional. */
var CONEXOES = {
  /* Sensível a maiúsculas de propósito: "ml" minúsculo é mililitro em título
     de anúncio, e o assunto não pode ser uma garrafa de 500 ml. */
  mercadoLivre: { rotulo: "a conta do Mercado Livre",
    assunto: /[Mm]ercado [Ll]ivre|MERCADO LIVRE|\bML\b|\bMeLi\b|conectar-ml|meli-auth/ },
  joomPulse:    { rotulo: "a Joom Pulse", assunto: /joom ?pulse|conectar-joompulse/i },
  joomPro:      { rotulo: "a JoomPro", assunto: /joom ?pro\b|conectar-joompro/i }
};
/* "segue funcionando" só com o PAINEL de sujeito: solto, ele pegava o
   coleta.js dizendo que segue funcionando sem um require — mecanismo, e de
   outra coisa. */
var DIZ_QUE_E_OPCIONAL = /\bopcional\b|\boptional\b|funciona assim mesmo|painel (segue|continua) funcionando|n[ãa]o [ée] obrigat[óo]ri/i;
var DIZ_QUE_E_OBRIGATORIA = /\bobrigat[óo]ri[ao]\b/i;

function conexoesDoPortao() {
  var src;
  try { src = fs.readFileSync(path.join(RAIZ, "app.js"), "utf8"); } catch (e) { return null; }
  var literal = src.match(/var PAPEL_CONEXAO = \{([^}]*)\};/);
  // O portão mantém a busca visível, mas desabilitada. O comportamento real
  // (incluindo envio de foto) é exercitado por testar-primeiro-uso.js.
  var trava = /Object\.keys\(PAPEL_CONEXAO\)\.filter/.test(src) &&
    /bloquearBusca\(true\)/.test(src) && /campo\.disabled = true/.test(src);
  if (!literal || !trava) return null;
  return (literal[1].match(/^\s*(\w+)\s*:/gm) || []).map(function (k) { return k.replace(/[\s:]/g, ""); });
}

var portao = conexoesDoPortao();
if (!portao || !portao.length) {
  acusados.push({ arquivo: "app.js", linha: 0, texto: "PAPEL_CONEXAO / pintarPrevoo",
    motivo: "não achei o portão de conexões — sem ele esta trava não sabe o que é exigido" });
  portao = [];
}

Object.keys(CONEXOES).forEach(function (chave) {
  var cx = CONEXOES[chave];
  var exigida = portao.indexOf(chave) >= 0;
  var proibida = exigida ? DIZ_QUE_E_OPCIONAL : DIZ_QUE_E_OBRIGATORIA;
  console.log("  " + cx.rotulo + (exigida ? " é EXIGIDA pelo portão — nenhum texto pode chamá-la de opcional"
    : " fica FORA do portão — nenhum texto pode chamá-la de obrigatória"));

  arquivos.forEach(function (rel) {
    if (/testar-o-que-o-texto-promete\.js$/.test(rel)) return;
    var conteudo;
    try { conteudo = fs.readFileSync(path.join(RAIZ, rel), "utf8"); } catch (e) { return; }
    if (!proibida.test(conteudo)) return;
    var linhas = conteudo.split(/\r?\n/);
    linhas.forEach(function (linha, i) {
      if (!proibida.test(linha)) return;
      if (/certifica.*obrigat/i.test(linha)) return; // requisito de produto, nao de conexao
      /* Quatro linhas, e não as seis das regras: "opcional" é palavra comum
         (parâmetro opcional, etapa opcional), e com seis a vizinhança de
         qualquer menção ao Mercado Livre virava assunto. Quatro alcançam os
         cinco casos que originaram esta parte — o mais longe, o "OPCIONAL" do
         topo do conectar-ml.js, está a duas linhas do "Mercado Livre". */
      var vizinhanca = linhas.slice(Math.max(0, i - 4), i + 5).join(" ");
      if (!cx.assunto.test(vizinhanca)) return;
      // Uma frase pode exigir Joom e chamar somente Mercado Livre de opcional.
      // Associe a afirmacao ao ultimo servico citado antes dela.
      var afirmacao = linha.match(proibida);
      var antes = linhas.slice(Math.max(0, i - 4), i).join(" ") + " " + linha.slice(0, afirmacao.index);
      var sujeitos = Object.keys(CONEXOES).map(function (k) {
        var re = new RegExp(CONEXOES[k].assunto.source, "g" + (CONEXOES[k].assunto.ignoreCase ? "i" : ""));
        var m, ultimo = -1; while ((m = re.exec(antes))) ultimo = m.index;
        return { chave: k, pos: ultimo };
      }).sort(function (a, b) { return b.pos - a.pos; });
      if (sujeitos[0].pos >= 0 && sujeitos[0].chave !== chave) return;
      if (PERDOADOS.some(function (p) { return vizinhanca.indexOf(p.trecho) >= 0; })) return;
      acusados.push({ arquivo: rel, linha: i + 1, texto: linha.trim().slice(0, 90),
        motivo: cx.rotulo + (exigida ? " é exigida pelo portão de conexões (app.js, pintarPrevoo)"
          : " não está no portão de conexões (app.js, PAPEL_CONEXAO)") });
    });
  });
});

console.log("");

if (acusados.length) {
  acusados.forEach(function (a) {
    console.log("  ✗ " + a.arquivo + ":" + a.linha);
    console.log("      " + a.texto);
    console.log("      " + (a.motivo || (a.regra.rotulo + " vem " +
      (padrao[a.regra.nome] === true ? "LIGADO" : "DESLIGADO") + " no regras.padrao.json")));
  });
  console.log("");
  console.log("falhou: " + acusados.length + " trecho(s) anunciam um padrão que o pacote não entrega.");
  console.log("");
  console.log("Ou o texto está velho (corrija a frase), ou o padrão mudou sem querer");
  console.log("(corrija o config/regras.padrao.json). Se a frase for história datada");
  console.log("ou citação de um caso, acrescente a assinatura em PERDOADOS, no topo");
  console.log("deste arquivo, dizendo por quê.");
  process.exit(1);
}

console.log("ok — o que o texto anuncia é o que o pacote entrega.");
