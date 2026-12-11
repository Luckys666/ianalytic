/* ============================================================
   app.js — arquivos, formulário e resultados
   ============================================================ */

(function () {
  "use strict";

  var MAX_BYTES = 8 * 1024 * 1024;
  var AVISO_INSTALACAO = "Falta concluir a instalação. Feche a janela preta IAnalytic (ou o Terminal no Mac/Linux) e abra novamente pelo atalho. Se abriu pelo agente, peça a ele para concluir a instalação e reiniciar o painel desta pasta.";

  var el = {
    drop:       document.getElementById("drop"),
    input:      document.getElementById("file-input"),
    shots:      document.getElementById("shots"),
    clearFiles: document.getElementById("clear-files"),
    form:       document.getElementById("search-form"),
    kw:         document.getElementById("kw"),
    go:         document.getElementById("go"),
    reset:      document.getElementById("reset"),
    msg:        document.getElementById("form-msg"),
    cards:      document.getElementById("cards"),
    meta:       document.getElementById("results-meta"),
    enriquecer: document.getElementById("enriquecer"),
    enriqCaixa: document.getElementById("enriquecer-caixa"),
    tituloRes:  document.getElementById("results-h"),
    results:    document.querySelector(".results")
  };

  /* pilha de arquivos em memória — nada sai do computador */
  var shots = [];
  var seq = 0;
  var conexoesAtuais = null;
  var capacidadeVisao;
  var AVISO_CLAUDE = "A conferência por foto precisa do Claude Code instalado e com sua conta conectada neste computador. Consome o uso pago da conta do Claude: assinatura ou créditos de API. Sem ele, os produtos ficam não conferidos; o filtro “só o mesmo produto”, que vem ligado no padrão, esconde os não conferidos. Depois de instalar e conectar o Claude Code, feche a janela preta IAnalytic (ou o Terminal no Mac/Linux) e abra novamente pelo atalho. Se abriu pelo agente, peça a ele para reiniciar o painel desta pasta.";
  function avisoDaVisao() { return capacidadeVisao === undefined ? "Verificando se o Claude Code está instalado…" : capacidadeVisao ? AVISO_CLAUDE : "Não foi possível verificar a conferência por foto. Recarregue a página para tentar de novo."; }

  /* ─────────────  moeda e números  ───────────── */

  /* Campo ausente vira traço, NUNCA exceção. Um `vendasMes` faltando
     numa referência derrubava o render inteiro por
     `undefined.toLocaleString` — a página ficava em branco e o único
     sinal era o erro no console (19/07/2026). Dado que falta é normal
     aqui: visitas, avaliação e vendas dependem de scripts opcionais.
     Traço é honesto; página morta não. */
  function num(n) { return typeof n === "number" && isFinite(n); }

  // A validade vem do contrato comum, nunca da presença de um número.
  function metricaDemanda(d, chave, valor, historico) {
    var bruto = (d || {})[chave + "Estado"] || { valor: valor };
    return window.Demanda.normalizar(bruto, historico ? {} : { pedido: (window.JOOM_DATA || {}).pedido || "busca-atual" });
  }

  function textoMetrica(m, nome) {
    var fonte = window.Demanda.rotulo("fonte", m.fonte);
    var estado = { medida: "medidas", parcial: "parciais — soma conhecida, não total completo",
      indisponivel: "indisponíveis", ausente: "não medidas", stale: "históricas — não usadas na demanda atual" };
    var c = m.cobertura || {};
    var motivo = m.motivo ? window.Demanda.rotulo("motivo", m.motivo, m.fonte) : "";
    var avisoML = m.fonte === "mercado_livre" && m.estado !== "medida" && m.estado !== "parcial" && motivo.indexOf("não informa mais") < 0;
    return nome + " " + (estado[m.estado] || "não medidas") + " · " + fonte +
      (avisoML ? " · o Mercado Livre não informa mais este dado" : "") +
      (motivo ? " · " + motivo : "") +
      (c.total > 0 ? " · " + "dados obtidos em " + c.medidos + " de " + c.total + " anúncios" : "") +
      (window.Demanda.rotulo("escopo", m.escopo) ? " · " + window.Demanda.rotulo("escopo", m.escopo) : "") +
      (m.quando ? " · " + window.Demanda.dataMedicao(m.quando) : "");
  }

  /* Só o estado, para a linha cuja frase inteira já está dita uma vez acima
     da lista ("visitas indisponíveis"). Nunca um número: sem medição não há
     zero a mostrar. */
  function textoCurtoDaMetrica(m, nome) {
    var estado = { indisponivel: "indisponíveis", ausente: "não medidas", stale: "históricas" };
    return nome + " " + (estado[m.estado] || "não medidas");
  }

  function brl(n) {
    if (!num(n)) return "—";
    return "R$ " + n.toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function brlRound(n) {
    if (!num(n)) return "—";
    return "R$ " + n.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  }

  function int(n) {
    if (!num(n)) return "—";
    return n.toLocaleString("pt-BR");
  }

  function pctFmt(n) {
    if (!num(n)) return "—";
    return n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  }

  /* "4 buscas", não "4 busca(s)". O parêntese é o autor evitando decidir, e
     quem lê paga por isso em toda linha de resumo do painel. */
  function plural(n, um, varios) {
    return int(n) + " " + (Math.abs(n) === 1 ? um : varios);
  }

  /* pílula verde/coral da análise: verde = dentro da régua do
     Marketfacil (margem ≥ 10%, contribuição ≥ 20%, ROI ≥ 20%) */
  /* A FOTO DE REFERÊNCIA DO PRODUTO. Numa busca por foto é a que a pessoa
     enviou (`fotoReferencia`, gravada pelo montar-data.js); nas demais, a do
     anúncio. Até 11/11/2026 o card de uma busca por foto mostrava a foto de um
     anúncio do Mercado Livre no topo e ao lado de cada fornecedor — a busca na
     JoomPro e a conferência tinham usado a foto enviada, e a tela dizia o
     contrário. */
  function fotoDoProduto(a) {
    return (a && a.fotoReferencia && a.fotoReferencia.url) || (a && a.imagem) || null;
  }
  function referenciaEnviada(a) {
    return !!(a && a.fotoReferencia && a.fotoReferencia.origem === "enviada" && a.fotoReferencia.url);
  }

  /* "Na JoomPro: a foto que você enviou trouxe 35 candidatos · foto de anúncio
     35 · foto de anúncio 35 — 86 diferentes". Devolve null quando o dado não
     existe (data.js antigo). Falha de consulta é dita com todas as letras:
     "não respondeu" nunca vira zero. */
  function textoDasBuscasPorFoto(a) {
    var buscas = (a && a.custo && a.custo.buscas) || [];
    if (!buscas.length) return null;
    /* com mais de uma foto enviada, cada uma diz qual é ("a 1ª foto que você
       enviou"): duas linhas iguais não dizem qual delas falhou */
    var enviadas = buscas.filter(function (b) { return b.origem === "enviada"; });
    var partes = buscas.map(function (b) {
      var quem = b.origem !== "enviada" ? "foto de anúncio do Mercado Livre"
        : enviadas.length > 1 ? "a " + (enviadas.indexOf(b) + 1) + "ª foto que você enviou" : "a foto que você enviou";
      if (b.falhou) return quem + ": a consulta falhou";
      /* vazia depois das tentativas não é "0 candidatos": a coleta trata como
         resposta incompleta (a JoomPro pode não ter terminado de processar) */
      if (b.vazio) return quem + ": a busca voltou vazia depois das tentativas — a JoomPro pode não ter terminado";
      if (b.achados == null) return quem + ": resultado não informado";
      return quem + ": " + int(b.achados) + (b.achados === 1 ? " candidato" : " candidatos");
    });
    var total = a.custo.candidatosUnicos;
    return "Busca por imagem na JoomPro — " + partes.join(" · ") +
      (num(total) && buscas.length > 1 ? " — " + int(total) + " diferentes no total" : "");
  }
  /* "todas" = nenhuma foto enviada foi consultada (os fornecedores vieram só
     das fotos dos anúncios); "alguma" = parte delas falhou; null = nenhuma.
     Conta a falha registrada e a busca que voltou vazia depois das tentativas
     (resposta incompleta); resultado não informado não é falha. */
  function falhaDasFotosEnviadas(a) {
    var enviadas = ((a && a.custo && a.custo.buscas) || []).filter(function (b) { return b.origem === "enviada"; });
    var falhas = enviadas.filter(function (b) { return b.falhou || b.vazio; }).length;
    if (!falhas) return null;
    return falhas === enviadas.length ? "todas" : "alguma";
  }

  /* A COR DA MARGEM (11/11/2026): verde quando boa, vermelho quando ruim,
     neutra no resto. A faixa do número sai do nucleo/conta-do-produto.js
     (faixaDaMargem), com as duas réguas que o projeto já tinha; aqui se decide
     só se a cor PODE ir para a tela. Verde é uma afirmação: exige que alguém
     tenha conferido a peça (`confirmada`). Vermelho não exige — margem ruim é
     ruim com qualquer fornecedor. Sem conta, neutra. */
  function corteDeMargem() {
    /* a variável de ambiente vence o arquivo na esteira e no relatório; o
       servidor a entrega em `_envAtiva`, e a cor tem de seguir o MESMO corte */
    var env = window.JOOM_REGRAS && window.JOOM_REGRAS._envAtiva && window.JOOM_REGRAS._envAtiva.minContribuicaoPct;
    if (typeof env === "number" && isFinite(env)) return env;
    var r = window.JOOM_REGRAS && window.JOOM_REGRAS.minContribuicaoPct;
    if (typeof r === "number" && isFinite(r)) return r;
    var d = window.JOOM_DATA && window.JOOM_DATA.minContribuicaoPct;
    return typeof d === "number" && isFinite(d) ? d : null;
  }
  /* Quando a conta ruim pode não ser ruim: a quantidade por pacote ou a medida
     da variante estão a confirmar (o preço pode ser de outra coisa), ou os
     custos e pesos de quem opera não carregaram. Aí o vermelho também espera. */
  function custoIncertoDe(estado, fornecedor) {
    return !!(estado && (estado.aConfirmarQuantidade || estado.aConfirmarMedida || estado.aConfirmarConfiguracao)) ||
      /* a opção de compra que ninguém leu: o preço pode ser de outra coisa —
         a mesma regra do relatório (pendenciasDaConta) */
      ContaDoProduto.opcaoAConfirmar(fornecedor);
  }
  function corDaMargem(aval, confirmada, custoIncerto) {
    var faixa = ContaDoProduto.faixaDaMargem(aval, corteDeMargem());
    /* vermelho também é afirmação: com a quantidade por pacote a confirmar, o
       custo pode ser o de um conjunto contra a venda de uma peça — a conta
       ruim pode não ser ruim, e a cor fica neutra até alguém confirmar */
    if (faixa === "ruim") return custoIncerto ? "neutra" : "ruim";
    if (faixa === "boa" && confirmada) return "boa";
    return "neutra";
  }

  /* A margem de uma linha do Histórico, com a mesma cor do card. A base guarda
     o percentual pronto, não a conta: a faixa é refeita sobre ele com as
     mesmas duas réguas. Verde só com a foto conferida no destaque e sem
     quantidade a confirmar; margem recalculada depois (não medida no dia)
     também não ganha verde. */
  /* A opção de compra do destaque de uma linha do Histórico está pendente
     quando ninguém leu o nome dela OU quando a linha é de antes de 11/11/2026
     e a base nem guardou quantas opções havia — a mesma leitura que o card
     reaberto faz (achadoDaBase → opcoesNaoRegistradas). Sem destaque não há
     opção a julgar. */
  function opcaoPendenteNoHistorico(d) {
    if (!d || typeof d !== "object" || !Object.keys(d).length) return false;
    return d.varianteDe == null || ContaDoProduto.opcaoAConfirmar(d);
  }

  function margemDoHistorico(p) {
    /* p.destaque vem do nucleo/banco.js (copiarFornecedor) */
    var conhecido = ContaDoProduto.custoValido(p.custoEfetivo) != null;
    var m = conhecido && num(p.margemContribuicaoPct) ? p.margemContribuicaoPct : null;
    var texto = pctFmt(m);
    if (m == null) return texto;
    var minimo = window.CalculoML ? CalculoML.RECOMENDADO.margemContribuicaoMinPct : null;
    if (minimo == null) return texto;
    var d = p.destaque || {};
    /* A base não guarda com que peso a margem foi calculada. Na faixa em que o
       vendedor paga o frete (a partir do frete grátis) o peso decide a margem,
       e o card do mesmo produto fica "a confirmar": aqui a cor fica neutra,
       para a tabela não dar uma resposta que o card recusa. O mesmo para a
       medida da variante a confirmar. */
    var limiteFrete = custosCfg ? Number(custosCfg.freteGratisAPartirDeRs) : NaN;
    var pesoPodeDecidir = !(isFinite(limiteFrete) && limiteFrete > 0) || !(p.precoVenda < limiteFrete);
    var medidaPendente = !!(d.medida && d.medida.status === "sem");
    var quantidadePendente = !!ContaDoProduto.quantidadeDoFornecedor(d).aConfirmar;
    var opcaoPendente = opcaoPendenteNoHistorico(d);
    var cor = corDaMargem({ custoConhecido: true, margemContribuicaoPct: m, preco: p.precoVenda,
      saudavel: { margemContribuicao: m >= minimo - 0.01 } },
      /* linha gravada antes de 11/11/2026 não diz quantas opções o fornecedor
         tinha: sem essa informação não há como afirmar, e a cor fica neutra */
      d.visaoMatch === true && !p.margemRecalculada &&
      (Number(d.varianteDe) === 1 || !!(d.varianteConferida && d.varianteConferida.status === "confirmada")) &&
      !quantidadePendente && !medidaPendente && !pesoPodeDecidir,
      quantidadePendente || medidaPendente || opcaoPendente);
    return cor === "neutra" ? texto : '<span class="supp__margem--' + cor + '">' + texto + "</span>";
  }

  function chip(texto, ok, numero) {
    var s = document.createElement("span");
    s.className = "chip " + (ok === "neutra" ? "chip--neutra" : ok ? "chip--ok" : "chip--alerta");
    s.textContent = texto;
    /* Mono é para número alinhar em coluna. A frase vai na fonte de texto e
       só o valor fica monoespaçado — antes a pílula inteira era .num, e
       "margem de contribuição" saía em fonte de código. */
    if (numero) {
      s.appendChild(document.createTextNode(" "));
      var n = document.createElement("b");
      n.className = "num";
      n.textContent = numero;
      s.appendChild(n);
    }
    return s;
  }

  function kb(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
    return (bytes / 1024 / 1024).toFixed(1) + " MB";
  }

  /* ─────────────  O PROGRAMA AINDA ESTÁ AÍ?  ─────────────

     O painel é uma página só. Quando o servidor morre, nada na tela muda: a
     tabela continua, as margens continuam, os botões continuam com cara de
     clicáveis. Uma vendedora passou parte de um teste em 27/08/2026 decidindo
     em cima de números de um programa que já tinha morrido — o único sinal era
     uma linha cinza, em inglês, no rodapé: "não consegui abrir a busca:
     Failed to fetch".

     Cada tela tratava a própria falha e nenhuma dizia a coisa maior. Este
     bloco é o lugar único: qualquer chamada ao NOSSO servidor que não volte
     acende a faixa, e a primeira que voltar apaga.

     Uma falha isolada não acende: rede tem soluço, e uma faixa vermelha que
     pisca a cada engasgo ensina a pessoa a ignorá-la. Duas seguidas, sim —
     porque aí não é soluço. */
  var falhasSeguidas = 0;
  var contatoEm = Date.now();
  var SEM_CONTATO_APOS = 2;

  function pintarSemContato() {
    var faixa = document.getElementById("semcontato");
    if (!faixa) return;
    if (falhasSeguidas < SEM_CONTATO_APOS) {
      if (!faixa.hidden) { faixa.hidden = true; faixa.textContent = ""; }
      return;
    }
    var min = Math.round((Date.now() - contatoEm) / 60000);
    var quando = min < 1 ? "há menos de um minuto" : min === 1 ? "há 1 minuto" : "há " + min + " minutos";
    var texto = "O painel perdeu contato com o programa. Tudo o que está na tela é do último " +
      "contato, " + quando + " — os números podem estar velhos, e os botões não vão responder. " +
      "Se você fechou a janela preta que subiu junto com o painel, é ela: abra o IAnalytic de novo.";
    /* só reescreve quando muda: a faixa é repintada a cada volta do polling, e
       reescrever texto por cima do cursor da pessoa é a armadilha que já
       destruiu um botão embaixo do clique neste mesmo painel */
    if (faixa.textContent !== texto) faixa.textContent = texto;
    faixa.hidden = false;
  }

  /* Todo fetch para o nosso próprio servidor passa por aqui. Chamada para fora
     (não existe hoje, e a CSP do painel nem deixaria) não contaria: o que se
     mede é o contato com o programa, não a internet da pessoa. */
  function contatou(ok) {
    if (ok) { falhasSeguidas = 0; contatoEm = Date.now(); }
    else falhasSeguidas++;
    pintarSemContato();
  }

  /* POR QUE ESTA CHAMADA FALHOU, EM PORTUGUÊS.
     Duas coisas apareciam juntas quando o programa caía, e as duas irritaram
     quem testou em 27/08/2026:

     · "Failed to fetch" cru no meio de uma frase em português. É o texto que o
       navegador dá quando não conseguiu nem chegar ao servidor — não é
       mensagem para ninguém ler.
     · "O servidor está rodando?" perguntado logo abaixo de uma faixa que JÁ
       tinha respondido que não. Perguntar o que a própria tela sabe é pior que
       calar: sugere que as duas partes não se falam, e elas não se falavam.

     Aqui as duas se falam. Quando o painel já perdeu o contato, a frase
     assume: não pergunta, informa, e aponta para a faixa que tem o conserto. */
  function porqueFalhou(e) {
    var cru = (e && e.message) || String(e || "");
    var semRede = /failed to fetch|networkerror|load failed|Failed to fetch/i.test(cru);
    if (falhasSeguidas >= SEM_CONTATO_APOS) {
      return "o painel está sem contato com o programa (veja o aviso no topo da página)";
    }
    if (semRede) return "não consegui falar com o programa";
    return cru;
  }

  /* Uma resposta HTTP não prova que a leitura deu certo. O mesmo contrato
     protege listas e formulários contra erro HTTP, JSON inválido e erro no corpo. */
  function lerRespostaPainel(r) {
    return r.json().then(function (d) {
      if (!r.ok || !d || typeof d !== "object" || d.erro || d.ok === false) {
        var erro = new Error("o programa não conseguiu carregar os dados");
        if (d && ["CONFIG_ILEGIVEL", "BASE_INCOMPLETA", "DADOS_ILEGIVEIS"].indexOf(d.codigo) >= 0 &&
            typeof d.erro === "string" && typeof d.orientacao === "string") {
          erro.message = d.erro + " " + d.orientacao;
          erro.persistente = true;
        }
        throw erro;
      }
      return d;
    }, function () { throw new Error("o programa enviou uma resposta que não pôde ser lida"); });
  }

  function explicarFalhaLeitura(e, contexto) {
    if (e && e.persistente) return contexto + " " + e.message;
    if (/failed to fetch|networkerror|load failed/i.test((e && e.message) || "")) {
      return contexto + " Não foi possível falar com o programa. Abra o IAnalytic pelo atalho e recarregue o painel.";
    }
    return contexto + " A resposta do programa não pôde ser usada. Recarregue para tentar de novo; se continuar, peça ao agente que confira essa leitura.";
  }

  function exigirCamposNumericos(d, campos) {
    if (!d || !campos.every(function (k) { return num(d[k]); })) {
      throw new Error("o programa enviou dados incompletos");
    }
  }


  /* UM LUGAR SÓ, E NÃO TRINTA. O painel chama o servidor de dezenas de pontos
     (progresso, tarefa, custos, regras, base, conferência, pesos…). Marcar o
     contato em cada um seria trinta chances de esquecer — e a que faltasse
     seria justamente a que mantém a faixa apagada com o programa morto.

     Envolver o fetch UMA vez, aqui, cobre todos, inclusive os que ainda não
     existem. Só conta chamada para o NOSSO endereço: o que se mede é o contato
     com o programa, não a internet da pessoa.

     O `.catch` re-lança de propósito. Cada chamador já trata a própria falha do
     jeito dele, e engolir o erro aqui apagaria trinta mensagens específicas
     para pôr uma genérica no lugar. */
  (function () {
    var original = window.fetch;
    if (!original) return;
    window.fetch = function (entrada, opcoes) {
      var url = String((entrada && entrada.url) || entrada || "");
      var nosso = url.indexOf("http") !== 0 || url.indexOf(location.origin) === 0;
      var p = original.apply(this, arguments);
      if (!nosso) return p;
      return p.then(function (r) { contatou(true); return r; },
        function (e) { contatou(false); throw e; });
    };
  })();

  /* ─────────────  ÁREA DE ARQUIVOS  ───────────── */

  /* O NOME DO ARQUIVO NÃO PROVA NADA.
     `file.type` sai da EXTENSÃO no Windows: um .txt renomeado para .jpg chega
     aqui como "image/jpeg" e passava direto — entrava na fila ao lado da foto
     boa, com a miniatura quebrada como única pista, e a busca saía atrás de um
     produto a partir de um arquivo de texto. Medido em 27/08/2026 por quem
     testou fora do caminho feliz.

     Quem sabe se é imagem é o decodificador do navegador. Ele é assíncrono, e é
     só por isso que esta verificação tem callback: não há como perguntar "isto
     abre?" sem tentar abrir. */
  function ehImagemDeVerdade(url, responder) {
    var img = new Image();
    var respondeu = false;
    function decidir(sim) {
      if (respondeu) return;
      respondeu = true;
      clearTimeout(prazo);
      responder(sim);
    }
    /* Um arquivo enorme e torto pode nunca chamar nem onload nem onerror. Sem
       prazo, a foto ficaria pendurada e o botão de buscar junto. */
    var prazo = setTimeout(function () { decidir(false); }, 5000);
    img.onload = function () { decidir(img.naturalWidth > 0 && img.naturalHeight > 0); };
    img.onerror = function () { decidir(false); };
    img.src = url;
  }

  function addFiles(list) {
    var rejeitados = [];
    var faltam = 0;
    var varreu = false;

    function fechar() {
      if (faltam > 0 || !varreu) return;
      paintShots();
      if (!rejeitados.length) return;
      /* ERA UM window.alert, E ERA O ÚNICO DO PAINEL.
         alert() trava a página inteira até alguém clicar em OK — o resto do
         programa nunca fez isso, avisa em linha pelo `aviso()`. Quem testou
         mandando um .txt no campo de foto registrou três congelamentos em três
         tentativas, sem mensagem nenhuma: a caixa nativa não aparecia para ele
         e a página ficava morta. Um aviso que só funciona se você conseguir
         vê-lo não é um aviso. */
      aviso(rejeitados.length === 1
        ? "Não adicionei " + rejeitados[0]
        : "Não adicionei " + rejeitados.length + " arquivos — " + rejeitados.join(" · "),
        "erro");
    }

    Array.prototype.forEach.call(list, function (file) {
      if (!file.type || file.type.indexOf("image/") !== 0) {
        rejeitados.push(file.name + " (não é imagem)");
        return;
      }
      if (file.size > MAX_BYTES) {
        rejeitados.push(file.name + " (passa de 8 MB)");
        return;
      }
      // evita duplicata pelo par nome+tamanho
      var dup = shots.some(function (s) {
        return s.name === file.name && s.size === file.size;
      });
      if (dup) return;

      var url = URL.createObjectURL(file);
      faltam++;
      ehImagemDeVerdade(url, function (ok) {
        if (ok) {
          shots.push({
            key: "s" + (++seq),
            name: file.name,
            size: file.size,
            file: file,                      // guardado para ir ao servidor
            url: url
          });
        } else {
          URL.revokeObjectURL(url);
          rejeitados.push(file.name + " (o nome diz que é imagem, mas o arquivo não abre)");
        }
        faltam--;
        fechar();
      });
    });

    varreu = true;
    /* fecha na hora quando não sobrou nada para verificar */
    fechar();
  }

  function removeShot(key) {
    shots = shots.filter(function (s) {
      if (s.key === key) {
        URL.revokeObjectURL(s.url);
        return false;
      }
      return true;
    });
    paintShots();
  }

  function clearShots() {
    shots.forEach(function (s) { URL.revokeObjectURL(s.url); });
    shots = [];
    el.input.value = "";
    paintShots();
  }

  function paintShots() {
    el.shots.textContent = "";

    shots.forEach(function (s) {
      var li = document.createElement("li");
      li.className = "shot";

      var img = document.createElement("img");
      img.className = "shot__img";
      img.src = s.url;
      img.alt = s.name;

      var kill = document.createElement("button");
      kill.type = "button";
      kill.className = "shot__kill";
      kill.textContent = "×";
      kill.setAttribute("aria-label", "Remover " + s.name);
      kill.addEventListener("click", function () { removeShot(s.key); });

      var name = document.createElement("span");
      name.className = "shot__name";
      name.textContent = s.name + " · " + kb(s.size);

      li.appendChild(img);
      li.appendChild(kill);
      li.appendChild(name);
      el.shots.appendChild(li);
    });

    el.clearFiles.hidden = shots.length === 0;
    avisarFotoIgnorada();
  }

  /* COM PALAVRA-CHAVE, A FOTO NÃO É USADA — e a tela calava.
     Um pedido com termo vai pela palavra (Pedido.modoDe → scripts/buscar.js),
     e só o modo-foto.js lê as fotos do pedido. Quem preenchia os dois campos
     acreditava que a foto definia o produto — as regras do time diziam isso
     (docs/time/REGRAS.md, que não acompanha o pacote) — e ela era descartada
     sem uma palavra (medido em 01/10/2026).
     Usar a foto junto com o termo é decisão de produto em aberto; até lá, a
     busca não muda e a tela diz, ANTES do envio, o que vai acontecer. Não
     bloqueia nada: buscar pela palavra com uma foto anexada é permitido. A
     frase é a mesma que o registro do pedido grava (nucleo/pedido.js,
     roteiroDe). */
  function avisarFotoIgnorada() {
    var alvo = document.getElementById("foto-ignorada");
    if (!alvo) return;
    if (!el.kw.value.trim() || !shots.length) {
      alvo.hidden = true;
      alvo.textContent = "";
      return;
    }
    var uma = shots.length === 1;
    alvo.textContent = "Com a palavra-chave preenchida, a busca é por palavra-chave e não usa " +
      (uma ? "a foto" : "as fotos") + ". Para buscar " + (uma ? "pela foto" : "pelas fotos") +
      ", deixe a palavra-chave em branco.";
    alvo.hidden = false;
  }

  el.kw.addEventListener("input", avisarFotoIgnorada);

  el.input.addEventListener("change", function (e) {
    addFiles(e.target.files);
    e.target.value = "";
  });

  el.clearFiles.addEventListener("click", clearShots);

  ["dragenter", "dragover"].forEach(function (evt) {
    el.drop.addEventListener(evt, function (e) {
      e.preventDefault();
      el.drop.classList.add("is-hot");
    });
  });

  ["dragleave", "drop"].forEach(function (evt) {
    el.drop.addEventListener(evt, function (e) {
      e.preventDefault();
      if (evt === "dragleave" && el.drop.contains(e.relatedTarget)) return;
      el.drop.classList.remove("is-hot");
    });
  });

  el.drop.addEventListener("drop", function (e) {
    if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
  });

  el.drop.addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      el.input.click();
    }
  });

  /* a página inteira não deve abrir a imagem se errar o alvo */
  ["dragover", "drop"].forEach(function (evt) {
    window.addEventListener(evt, function (e) {
      if (!el.drop.contains(e.target)) e.preventDefault();
    });
  });

  /* ─────────────  PEDIDO DE BUSCA  ───────────── */

  /* O ROTEIRO SAIU DAQUI. Até 01/10/2026 esta seção montava ~90 linhas de
     instrução (buildBrief) e as mandava no campo `instrucoes` de cada pedido —
     o roteiro de quando um agente fazia a busca à mão. Ninguém mais o lia, e
     ele descrevia regras que o código não aplica. O registro do pedido agora
     nasce no servidor, da mesma regra que escolhe a tarefa (nucleo/pedido.js,
     roteiroDe). */

  el.form.addEventListener("submit", function (e) {
    e.preventDefault();

    if (!el.kw.value.trim() && !shots.length) {
      /* Era window.alert(): trava a aba inteira, não tem a cara do painel e
         cobra um clique a mais para dizer uma frase que cabe embaixo do
         botão — onde o olho já está depois de clicar em "Procurar". */
      aviso("Escreva uma palavra-chave ou envie uma foto do produto.", "erro");
      /* preventScroll: o focus() comum rola a página até o campo, lá em cima,
         e leva a mensagem — que fica colada no botão — para fora da tela.
         O clique acabou de acontecer aqui embaixo; é aqui que o olho está,
         e é aqui que a resposta tem de aparecer. O cursor vai para o campo
         de qualquer jeito: basta digitar. */
      el.kw.focus({ preventScroll: true });
      return;
    }

    if (conexoesAtuais && ["joomPro", "joomPulse"].some(function (k) { return !(conexoesAtuais[k] || {}).ligado; })) {
      aviso("Entre nas contas indicadas acima para liberar a busca.", "erro");
      return;
    }
    if (shots.length && conexoesAtuais && conexoesAtuais.joomPulse && conexoesAtuais.joomPulse.foto && !conexoesAtuais.joomPulse.foto.ligado) {
      aviso("A busca por foto precisa da sessão da Joom Pulse. Abra Conexões e use a ação oferecida para entrar.", "erro");
      irParaAba("conexoes");
      return;
    }
    enviarPedido();
  });

  /* manda o pedido e as fotos para o servidor local, que grava tudo
     em pedidos/. As imagens viram arquivo de verdade em disco —
     antes elas só existiam na memória do navegador. */
  function enviarPedido() {
    el.go.disabled = true;

    lerFotos(function (fotos) {
      var corpo = JSON.stringify({
        palavraChave: el.kw.value.trim(),
        fotos: fotos
      });

      fetch("/api/pedido", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: corpo
      })
      .then(function (r) {
        if (!r.ok) return r.json().then(function (j) { throw new Error(j.erro || r.status); });
        return r.json();
      })
      .then(function (resp) {
        /* sem mensagem no sucesso (pedido do cliente) — só liga o andamento */
        ligarAndamento();
        /* UM CLIQUE, NÃO DOIS.
           Até 27/08/2026 este botão gravava o pedido e parava aqui. Quarenta
           segundos depois o painel mostrava um aviso com um SEGUNDO botão, e só
           então a esteira começava. Quem clicou em "Procurar produto" achando
           que tinha procurado ficava olhando uma tela parada — e foi o primeiro
           sintoma que o Lucas apontou, meses antes de existir botão nenhum.

           O servidor continua sem executar nada: isto é o mesmo POST
           /api/tarefa do outro botão, com um id da lista fechada. O que muda é
           que a tela manda sozinha, em vez de esperar a pessoa descobrir que
           precisava mandar.

           E o aviso com botão não sai de cena: vira o que sempre deveria ter
           sido, o plano B de quando NINGUÉM pegou o pedido — vigia fora do ar,
           máquina que dormiu no meio. */
        return iniciarBusca(resp && resp.tarefa);
      })
      .catch(function (e) {
        aviso("Não consegui enviar: " + porqueFalhou(e) + ".", "erro");
      })
      .then(function () { el.go.disabled = false; });
    });
  }

  /* Qual tarefa inicia o pedido é o SERVIDOR quem diz (campo `tarefa` da
     resposta), pelo mesmo motivo que a regra do modo mora no nucleo/pedido.js.
     O fallback existe para servidor de versão anterior, que não manda o campo:
     ali o pedido fica gravado e o aviso de "a busca não começou" assume. */
  function iniciarBusca(tarefa) {
    if (!tarefa) return;
    return fetch("/api/tarefa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: tarefa })
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, corpo: j }; }); })
      .then(function (res) {
        /* 409 é a recusa honesta: já tem busca rodando. Dizer isso é melhor que
           deixar a barra parada sem explicação — o pedido ficou gravado, e a
           pessoa precisa saber que ele espera a outra terminar. */
        if (!res.ok) aviso(res.corpo.erro || "não deu para iniciar a busca", "erro");
        else mostrarAvisoDaBusca(null);
      })
      .catch(function () {
        /* o pedido está gravado; o aviso de "a busca não começou" assume daqui */
      });
  }

  /* converte cada foto em base64 para viajar no JSON */
  function lerFotos(pronto) {
    if (!shots.length) return pronto([]);
    var saida = [];
    var restam = shots.length;

    shots.forEach(function (s, i) {
      var fr = new FileReader();
      fr.onload = function () {
        saida[i] = { nome: s.name, bytes: s.size, dados: fr.result };
        if (--restam === 0) pronto(saida.filter(Boolean));
      };
      fr.onerror = function () {
        if (--restam === 0) pronto(saida.filter(Boolean));
      };
      fr.readAsDataURL(s.file);
    });
  }

  function aviso(texto, tom) {
    el.msg.textContent = texto;
    el.msg.className = "form__msg" + (tom ? " form__msg--" + tom : "");
    clearTimeout(aviso.t);
    if (tom !== "erro") {
      aviso.t = setTimeout(function () { el.msg.textContent = ""; }, 8000);
    }
  }

  el.reset.addEventListener("click", function () {
    el.kw.value = "";
    clearShots();
    limparResultados();
    desligarAndamento();
    el.kw.focus();

    /* apaga no servidor também: só limpar a tela deixaria o data.js
       intacto e os resultados voltariam no F5 ou em outra aba */
    el.reset.disabled = true;

    /* sem mensagem no sucesso — a função é só limpar (pedido do cliente).
       Só a falha (servidor não limpou) avisa, porque muda o comportamento. */
    fetch("/api/limpar", { method: "POST" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.erro) throw new Error(j.erro);
      })
      .catch(function (e) {
        aviso("Limpei a tela, mas não o servidor: " + porqueFalhou(e) +
              ". Os resultados voltam se você atualizar a página.", "erro");
      })
      .then(function () { el.reset.disabled = false; });
  });

  /* limpa a área de resultados sem apagar data.js — recarregar a
     página traz os achados de volta */
  function limparResultados() {
    el.cards.textContent = "";
    el.meta.textContent = "";

    /* sem card = seção "Resultados" some (mesma regra do pipeline: só
       aparece quando há card 100%). Vale p/ os dois modos — handler único. */
    if (el.results) el.results.hidden = true;
  }

  /* ─────────────  IMAGENS MARCADAS PARA A BUSCA JOOMPRO  ───────────── */

  /* Cada foto devolve um conjunto diferente de fornecedores na busca por
     imagem da JoomPro. O usuário marca no card até 3 imagens do MESMO
     produto e a próxima varredura usa exatamente essas — a quantidade
     marcada define quantas buscas o produto ganha. */
  var MAX_MARCAS = 3;
  var marcas = {};   // id do produto alvo → [urls de imagem]

  function marcasDe(id) {
    return Array.isArray(marcas[id]) ? marcas[id] : [];
  }

  function alternarMarca(id, url) {
    var lista = marcasDe(id).slice();
    var i = lista.indexOf(url);
    if (i !== -1) {
      lista.splice(i, 1);
    } else {
      if (lista.length >= MAX_MARCAS) return "cheio";
      lista.push(url);
    }
    marcas[id] = lista;
    salvarMarcas(id, lista);
    return "trocou";
  }

  function salvarMarcas(id, lista) {
    fetch("/api/imagens-busca", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ produto: id, imagens: lista })
    }).catch(function () { /* servidor fora do ar: a marca fica só na tela */ });
  }

  function carregarMarcas(depois) {
    fetch("/api/imagens-busca", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && typeof j === "object") marcas = j; })
      .catch(function () { /* sem servidor não há marca persistida */ })
      .then(depois);
  }

  /* ─────────────  RESULTADOS  ───────────── */

  var CONF = {
    alta:  "Produto equivalente",
    media: "Muito parecido",
    baixa: "Sem par no catálogo"
  };

  /* ── Pulse Index da Etapa 1 (pré-análise) ──
     dados/pre-analise/ultimo.json é a busca atual; o casamento com o card
     é por MLB — id não mente, palavra-chave parecida sim. Sem o arquivo
     (Etapa 1 não rodou), o card fica exatamente como era. */
  var pulsePorId = {};

  /* a cor segue as faixas do veredito da pré-análise:
     ≥70 forte · 45-69 vale olhar · <45 fraco */
  function corPulse(v) {
    if (v == null) return "#C9D0E0";
    if (v >= 70) return "#00C98D";
    if (v >= 45) return "#E5A800";
    return "#FF6B4A";
  }

  function anelPulse(valor, raio) {
    var box = raio * 2 + 12, meio = box / 2;
    var c = Math.round(2 * Math.PI * raio * 10) / 10;
    var cheio = valor == null ? 0 : Math.round(c * valor / 100 * 10) / 10;
    var svg = svgEl("svg", { viewBox: "0 0 " + box + " " + box, "aria-hidden": "true" });
    svg.appendChild(svgEl("circle", { cx: meio, cy: meio, r: raio, "class": "pulseanel__trilho" }));
    svg.appendChild(svgEl("circle", {
      cx: meio, cy: meio, r: raio, "class": "pulseanel__fill",
      stroke: corPulse(valor), "stroke-dasharray": cheio + " " + c,
      transform: "rotate(-90 " + meio + " " + meio + ")"
    }));
    var t = svgEl("text", {
      x: meio, y: meio + 1, "class": "pulseanel__num",
      "text-anchor": "middle", "dominant-baseline": "middle",
      "font-size": raio >= 28 ? 19 : 14
    });
    t.textContent = valor == null ? "—" : valor;
    svg.appendChild(t);
    return svg;
  }

  /* o geral primeiro; as 6 métricas abrem no botão. A foto ao lado do
     anel é a do anúncio analisado: o índice fala DESTE anúncio. */
  function blocoPulse(pre, a) {
    var p = Object.assign({}, pre.pulse);
    var vm = metricaDemanda(a.venda.demanda || {}, "visitas", a.venda.visitas30d, a.arquivado);
    if (vm.estado !== "medida" || (a.venda.demanda || {}).aprovacao === "pendente") p.indice = null;
    var am = metricaDemanda(a.venda.demanda || {}, "avaliacoes", (a.venda.demanda || {}).avaliacoesTotal, a.arquivado);
    p.metricas = (p.metricas || []).map(function (m) {
      var estado = m.chave === "visitas" ? vm : m.chave === "avaliacoes" ? am : null;
      return estado && estado.estado !== "medida" ? Object.assign({}, m, { nota: null, detalhe: textoMetrica(estado, m.rotulo) }) : m;
    });
    var wrap = document.createElement("div");
    wrap.className = "pulsebox";

    var head = document.createElement("div");
    head.className = "pulsebox__head";

    var anel = document.createElement("span");
    anel.className = "pulsebox__anel";
    anel.appendChild(anelPulse(p.indice, 30));
    head.appendChild(anel);

    var foto = document.createElement("img");
    foto.className = "pulsebox__foto";
    foto.src = a.imagem || placeholder();
    foto.alt = "";
    foto.loading = "lazy";
    foto.addEventListener("error", function () { foto.src = placeholder(); });
    head.appendChild(foto);

    var info = document.createElement("div");
    info.className = "pulsebox__info";
    var cap = document.createElement("p");
    cap.className = "pulsebox__cap";
    cap.textContent = "pulse index · análise de produto";
    var sub = document.createElement("p");
    sub.className = "pulsebox__sub";
    sub.textContent = (pre.veredito ? "veredito: " + pre.veredito + " · " : "") +
      "6 métricas de 0 a 100";
    info.appendChild(cap);
    info.appendChild(sub);
    head.appendChild(info);

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pulsebox__btn";
    btn.textContent = "ver métricas";
    btn.setAttribute("aria-expanded", "false");
    head.appendChild(btn);

    wrap.appendChild(head);

    var grade = document.createElement("div");
    grade.className = "pulsebox__metricas";
    grade.hidden = true;
    (p.metricas || []).forEach(function (m) {
      var cel = document.createElement("div");
      cel.className = "pulsebox__met";
      cel.title = m.fonte + " — " + m.detalhe;
      cel.appendChild(anelPulse(m.nota, 21));
      var rot = document.createElement("span");
      rot.textContent = m.rotulo;
      cel.appendChild(rot);
      grade.appendChild(cel);
    });
    var legenda = document.createElement("p");
    legenda.className = "pulsebox__legenda";
    legenda.textContent = "Cada métrica informa sua fonte e cobertura; índice incompleto não aprova demanda. Vendedores, sazonalidade e " +
      "dominância são leitura Joom Pulse da categoria. Passe o mouse para ver a medida crua.";
    grade.appendChild(legenda);
    wrap.appendChild(grade);

    btn.addEventListener("click", function () {
      grade.hidden = !grade.hidden;
      btn.textContent = grade.hidden ? "ver métricas" : "esconder métricas";
      btn.setAttribute("aria-expanded", grade.hidden ? "false" : "true");
    });

    return wrap;
  }

  /* ── UMA BUSCA ARQUIVADA VIRA CARD ──
     Rever uma busca antiga mostrava TABELA, enquanto a busca do dia mostra
     CARD: dois padrões para a mesma pergunta, e quem revia precisava traduzir
     de cabeça de uma leitura para a outra. Aqui o registro da base é convertido
     no formato que o makeCard já consome — a renderização continua sendo UMA
     só, e o card arquivado é o mesmo objeto visual do card novo.

     O que a base não guarda fica FALTANDO, não inventado: a série diária de
     visitas e o bloco de referências não são arquivados (só o número), então o
     card sai sem os gráficos. Preencher com zero seria afirmar medição que
     ninguém fez — a regra do projeto vale aqui igual. */
  function achadoDaBase(p) {
    /* A LISTA INTEIRA, não só o destaque. produtos.jsonl guarda um fornecedor
       (o escolhido) e a contagem; a lista mora no snapshot, e o /api/base/busca
       a devolve em `fornecedoresLista`. Mostrar só o destaque tirava do card
       arquivado exatamente o que o card do dia tem de mais útil: os N
       candidatos lado a lado, com a tabela de exigências, para comparar. */
    var lista = (p.fornecedoresLista || []).slice();
    if (!lista.length && p.destaque) lista = [p.destaque];

    function comoFornecedor(f) {
      return {
        nome: f.nome || "fornecedor",
        valor: f.valor,
        custoEfetivo: f.custoEfetivo != null ? f.custoEfetivo : ContaDoProduto.custoDoFornecedor(f),
        imagem: f.imagem || null,
        url: f.url || null,
        variante: f.variante != null ? f.variante : p.variante,
        motivo: f.motivo || null, medida: f.medida || null,
        quantidade: f.quantidade, kitSuspeito: f.kitSuspeito, multiplicador: f.multiplicador, entrega: f.entrega,
        pesoDeclarado: f.pesoDeclarado || null,
        moqUn: f.moqUn != null ? f.moqUn : p.moqUn,
        conferencia: f.conferencia || null,
        visaoMatch: f.visaoMatch,
        /* a opção de compra: sem estes três o card reaberto pelo Histórico
           perdia o "a confirmar" e podia pintar a margem de verde */
        variantePos: f.variantePos != null ? f.variantePos : null,
        varianteDe: f.varianteDe != null ? f.varianteDe : null,
        varianteConferida: f.varianteConferida || null,
        /* fornecedor que não listou as opções, com faixa de preço (LUC-508) */
        opcoesSemLista: f.opcoesSemLista || null,
        /* linha arquivada antes de 11/11/2026 não diz quantas opções havia:
           o card reaberto trata a opção como a confirmar, e não fica verde */
        opcoesNaoRegistradas: f.varianteDe == null && !f.opcoesSemLista
      };
    }

    /* o destaque na frente: é o fornecedor que a esteira escolheu por
       IDENTIDADE, e o card trata o primeiro da lista como o escolhido */
    if (p.destaque) {
      var url = p.destaque.url;
      lista = [p.destaque].concat(lista.filter(function (f) { return f.url !== url; }));
    }

    return {
      id: p.id,
      nome: p.nome || p.id,
      imagem: p.imagem || null,
      categoria: p.categoria || null,
      palavra: p.palavra || null,
      arquivado: true,                 /* o card sabe que veio da base */
      venda: {
        preco: p.precoVenda,
        visitas30d: p.visitas30d,
        comissaoPct: typeof p.comissaoPct === "number" ? p.comissaoPct : null,
        comissaoOrigem: p.comissaoOrigem || null,
        comissaoTipo: p.comissaoTipo || null,
        comissaoData: p.comissaoData || null,
        comissaoAviso: p.comissaoAviso || null,
        referencias: [],
        /* A DEMANDA DA BUSCA ARQUIVADA.
           Ficou `null` fixo enquanto a base não guardava avaliação nenhuma —
           não havia o que montar. Agora o snapshot traz a série completa e a
           linha da tabela traz total e média, então o histórico mostra a mesma
           demanda que o card do dia mostrou. A ordem importa: o snapshot é o
           dado por extenso; os dois campos leves são o que sobra quando ele
           não existe (produto medido antes de 12/08/2026, ou sem fornecedor).
           `blocoDemanda` desenha cada painel só se o dado dele veio, então
           objeto parcial não quebra a tela. */
        demanda: p.demanda || ((p.avaliacoesTotal != null || p.avaliacoesMedia != null)
          ? { avaliacoesTotal: p.avaliacoesTotal, avaliacoesMedia: p.avaliacoesMedia }
          : null)
      },
      custo: {
        coleta: p.coletaFornecedor || null,
        exigencias: p.exigencias || [],
        descartadosPorFuncao: p.recusadosQtd || 0,
        fornecedores: lista.map(comoFornecedor),
        descartados: (p.recusados || []).map(comoFornecedor)
      }
    };
  }

  /* DOIS CARDS COM O MESMO TÍTULO, CADA UM COM O SEU CUSTO.
     O montar-meli-do-mcp.js agrupa anúncios pela URL da foto (regra 1.1 do
     time: nome igual NÃO casa produto — já juntou quatro marcas de disco
     diamantado num só). Quem anuncia a mesma peça duas vezes com fotos
     diferentes — Clássico e Premium, tipicamente — vira dois produtos, e cada
     um faz a própria busca por imagem na JoomPro. Medido em 01/10/2026 no
     bruto real de "berloque separador": "Berloque Separador Stitch Baby",
     mesmo vendedor, R$ 50 e R$ 47,50, fornecedor de topo a R$ 0,67 num e
     R$ 1,47 no outro. Na tela, o "mesmo produto duas vezes, com custos e
     margens diferentes" que um testador anotou em 27/08.

     Juntar exigiria trocar a regra 1.1, e a decisão de 01/10/2026 foi não
     juntar: o card diz que o outro existe e por que os números diferem.
     "Mesmo título", nunca "mesmo produto" — quem afirma identidade é a foto.
     O cubo dá o NOME do vendedor, não um id; por isso o par é pelo título, e
     o vendedor entra só como informação. */
  function tituloNormalizado(a) {
    return String((a && a.nome) || "").toLowerCase().replace(/\s+/g, " ").trim();
  }

  function vendedorDoAnuncio(a) {
    var id = String((a && a.id) || "").replace(/^MLB-?/, "");
    var refs = (a && a.venda && a.venda.referencias) || [];
    for (var i = 0; i < refs.length; i++) {
      if (id && String(refs[i].url || "").indexOf("MLB-" + id + "-") >= 0) return refs[i].vendedor || null;
    }
    return null;
  }

  /* itens: [{ achado, card }] da MESMA busca. Devolve quantos cards marcou. */
  function marcarTitulosRepetidos(itens) {
    var grupos = {};
    itens.forEach(function (it) {
      var t = tituloNormalizado(it.achado);
      if (t) (grupos[t] = grupos[t] || []).push(it);
    });
    var marcados = 0;
    Object.keys(grupos).forEach(function (t) {
      var grupo = grupos[t];
      if (grupo.length < 2) return;
      grupo.forEach(function (it) {
        var meuVendedor = vendedorDoAnuncio(it.achado);
        var outros = grupo.filter(function (o) { return o !== it; }).map(function (o) {
          var v = vendedorDoAnuncio(o.achado);
          return "o de " + brl(o.achado.venda && o.achado.venda.preco) +
            (v && v === meuVendedor ? ", do mesmo vendedor (" + v + ")"
              : v ? ", vendedor " + v : "");
        });
        var marca = document.createElement("p");
        marca.className = "card__gemeo";
        marca.textContent = (outros.length === 1
            ? "Outro card desta busca tem o mesmo título: " + outros[0] + ". "
            : "Outros " + outros.length + " cards desta busca têm o mesmo título: " +
              listaEmPortugues(outros) + ". ") +
          "Cada anúncio buscou fornecedor com a própria foto; por isso custo e margem podem diferir.";
        var topo = it.card.querySelector(".card__top");
        if (topo && topo.parentNode) {
          topo.parentNode.insertBefore(marca, topo.nextSibling);
          marcados++;
        }
      });
    });
    return marcados;
  }

  function makeCard(a) {
    var card = document.createElement("article");
    card.className = "card";

    /* Declarada AQUI, no topo do card, porque quem a chama (o seletor de peso)
       e quem a define (o bloco que monta a tabela de fornecedores) estão em
       escopos de função diferentes — a primeira tentativa de ligar os dois
       morreu num ReferenceError silencioso, engolido pelo handler do evento.
       Começa como no-op: card sem tabela de exigências não tem o que repintar. */
    var repintarMargens = function () {};

    /* imagem */
    var shot = document.createElement("img");
    shot.className = "card__shot";
    shot.alt = referenciaEnviada(a) ? "A foto que você enviou para esta busca" : a.nome;
    shot.loading = "lazy";
    shot.src = fotoDoProduto(a) || placeholder();
    shot.addEventListener("error", function () { shot.src = placeholder(); });
    card.appendChild(shot);

    var body = document.createElement("div");
    body.className = "card__body";

    /* título + selo de confiança */
    var top = document.createElement("div");
    top.className = "card__top";

    var h = document.createElement("h3");
    h.className = "card__name";
    /* O título vira link para o anúncio. Sem ele, conferir "é esse produto
       mesmo?" exigia copiar o nome e procurar no Mercado Livre — e é a
       primeira coisa que se quer fazer ao olhar um card. O id do card é o do
       ANÚNCIO (o de catálogo não abre página). */
    if (a.id) {
      var linkTit = document.createElement("a");
      linkTit.className = "card__link";
      linkTit.href = "https://produto.mercadolivre.com.br/MLB-" +
        String(a.id).replace(/^MLB-?/, "") + "-_JM";
      linkTit.target = "_blank";
      linkTit.rel = "noopener";
      linkTit.title = "abrir este anúncio no Mercado Livre";
      linkTit.textContent = a.nome;
      h.appendChild(linkTit);
    } else {
      h.textContent = a.nome;
    }

    var tag = document.createElement("span");
    tag.className = "tag tag--" + a.confianca;
    tag.textContent = CONF[a.confianca] || a.confianca;

    top.appendChild(h);
    /* Sem `confianca` (é o caso de todo card desde que o selo saiu da esteira)
       a etiqueta nascia vazia, com a classe "tag--undefined", e ainda ocupava
       o canto do título. Só entra quando tem o que dizer. */
    if (a.confianca) top.appendChild(tag);

    body.appendChild(top);
    if (a.custo && a.custo.coleta) {
      var avisoColeta = document.createElement("p");
      avisoColeta.className = "analise__pesoaviso";
      avisoColeta.textContent = "Fornecedores: " + (a.custo.coleta.motivo ||
        (a.custo.coleta.origem === "painel" ? "o painel não conseguiu ler todos os resultados." :
          a.custo.coleta.origem === "anuncio" ? "não foi possível carregar uma foto do anúncio para a consulta." :
          "a JoomPro não respondeu sobre todos os candidatos."));
      body.appendChild(avisoColeta);
    }

    /* Pulse Index da Etapa 1, quando ela rodou.
       Vem logo abaixo do título porque responde a pergunta que vem ANTES da
       margem: "vale a pena olhar este produto?". Sem o arquivo da pré-análise
       o card fica exatamente como era — a Etapa 1 é opcional. */
    var preA = a.id ? pulsePorId[a.id] : null;
    if (preA && preA.pulse) body.appendChild(blocoPulse(preA, a));

    /* categoria REAL do produto alvo (breadcrumb L1 > L2 > ...) — so aparece
       quando ha categoria; sem ela, nao mostra linha vazia. Padrao dos 2 modos. */
    if (a.categoria) {
      var where = document.createElement("p");
      where.className = "card__where";
      where.textContent = a.categoria;
      body.appendChild(where);
    }

    /* ponte: vende por → custa
       custoEfetivo é o que sai do bolso para atender UMA venda:
       preço unitário × unidades que o anúncio entrega */
    var un = a.custo.unidadesPorVenda || 1;
    var fornecedores = a.custo.fornecedores || [];
    var linkJoom = null;

    var bridge = document.createElement("div");
    bridge.className = "bridge";

    var sellLeg = leg("sell", "vendendo por", brl(a.venda.preco), "Preço competitivo");

    bridge.appendChild(sellLeg);

    var arrow = document.createElement("div");
    arrow.className = "bridge__arrow";
    arrow.textContent = "→";
    arrow.setAttribute("aria-hidden", "true");
    bridge.appendChild(arrow);

    var costLeg = leg("cost", "custo do produto", "—", "—");
    costLeg.appendChild(cell("leg__sub", "Valor do fornecedor em reais. Não somamos frete internacional, imposto de importação nem câmbio a esse preço. Confirme com o fornecedor o que já está incluído no total."));
    var costVal = costLeg.querySelector(".leg__val");
    var costSub = costLeg.querySelector(".leg__sub");
    var costSub2 = document.createElement("p");
    costSub2.className = "leg__sub";
    costLeg.appendChild(costSub2);

    bridge.appendChild(costLeg);
    body.appendChild(bridge);

    /* marcação de imagens: cada foto de referência pode ser eleita para
       a busca por imagem na JoomPro. O botão vive no canto da foto e o
       estado é sincronizado por URL — a mesma imagem em duas linhas
       acende e apaga junto. Sem id do produto (data.js antigo) o
       recurso simplesmente não aparece. */
    var marcaveis = [];
    var marcasInfo = null;

    function botaoMarca(url) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "mark";
      b.title = "Usar esta imagem na busca por imagem da JoomPro (até " +
        MAX_MARCAS + " por produto)";
      b.addEventListener("click", function (e) {
        /* o botão vive dentro do link do anúncio — marcar não navega */
        e.preventDefault();
        e.stopPropagation();
        sincronizarMarcas(alternarMarca(a.id, url) === "cheio");
      });
      marcaveis.push({ url: url, btn: b });
      return b;
    }

    function sincronizarMarcas(estourou) {
      var lista = marcasDe(a.id);
      marcaveis.forEach(function (mv) {
        var on = lista.indexOf(mv.url) !== -1;
        mv.btn.classList.toggle("is-on", on);
        mv.btn.setAttribute("aria-pressed", on ? "true" : "false");
        mv.btn.textContent = on ? "✓" : "+";
      });
      if (!marcasInfo) return;
      marcasInfo.classList.toggle("supp__marcas--cheio", !!estourou);
      if (estourou) {
        marcasInfo.textContent = "Já tem " + MAX_MARCAS +
          " imagens marcadas — desmarque uma para trocar.";
      } else if (lista.length) {
        marcasInfo.textContent = "Busca JoomPro: " + lista.length + " de " +
          MAX_MARCAS + " imagens marcadas — a próxima varredura usa só essas.";
      } else {
        marcasInfo.textContent = "";
      }
    }

    /* análise de verdade — viabilidade (custo-teto) e ROI/margens do
       fornecedor escolhido, pela conta da calculadora do Marketfacil
       (calculo-ml.js) com a memória de custos em vigor. O pick()
       preenche; trocar de fornecedor ou salvar a memória recalcula. */
    var ana = document.createElement("div");
    ana.className = "analise";

    var anaChips = document.createElement("div");
    anaChips.className = "analise__chips";
    /* A MARGEM SOBE PARA A FAIXA DE CIMA, ao lado de "vendendo por" e "custo
       do produto" (12/11/2026). Ela é a resposta do painel — "vale a pena?" —
       e era o menor elemento do card: uma pílula de 13 px abaixo de dois
       números de 29. O bloco é o mesmo (mesmos chips, mesmos avisos "a
       confirmar", mesmo pick() preenchendo); só muda onde ele mora. */
    bridge.appendChild(anaChips);

    /* conta aberta + peso do pacote — o frete muda por faixa de peso
       e dá um salto no frete grátis (R$ 79+); aqui dá para conferir
       cada parcela e corrigir o peso, que vai para config/pesos.json
       e vale também para a esteira */
    var anaConta = document.createElement("div");
    anaConta.className = "analise__conta";
    /* A CONTA FICA DOBRADA EM "VER A CONTA" (12/11/2026, protótipo aprovado).
       Aberta, ela era um parágrafo de duas linhas com parênteses dentro de
       parênteses, entre a margem e a lista de fornecedores. O que NÃO pode
       dobrar junto é de onde saíram a comissão e o peso — foi o que separou
       73,6% de 67,6% no mesmo produto (ver "DE ONDE SAIU ESTA COMISSÃO",
       abaixo) —, então a origem fica escrita ao lado do botão, sempre à
       vista, e o seletor de peso continua fora da dobra: é nele que os avisos
       "informe o peso no seletor abaixo" mandam mexer. */
    var anaDobra = document.createElement("details");
    anaDobra.className = "analise__dobra";
    var anaDobraBtn = document.createElement("summary");
    anaDobraBtn.className = "analise__vera";
    anaDobraBtn.textContent = "Ver a conta";
    var anaContaTxt = document.createElement("span");
    anaContaTxt.className = "analise__parcelas";
    anaDobra.appendChild(anaDobraBtn);
    anaDobra.appendChild(anaContaTxt);
    var anaOrigem = document.createElement("span");
    anaOrigem.className = "analise__origem";
    anaConta.appendChild(anaDobra);
    anaConta.appendChild(anaOrigem);

    var pesoSel = null;
    var atualIdx = 0;
    if (window.CalculoML) {
      var pesoLab = document.createElement("label");
      pesoLab.className = "analise__peso";
      pesoLab.appendChild(cell("analise__pesotag", "peso do pacote"));

      pesoSel = document.createElement("select");
      pesoSel.className = "analise__pesosel num";
      CalculoML.FAIXAS_PESO.forEach(function (fx) {
        var op = document.createElement("option");
        op.value = String(fx.kg);
        op.textContent = fx.rotulo;
        pesoSel.appendChild(op);
      });
      pesoSel.addEventListener("change", function () {
        var kg = Number(pesoSel.value);
        if (a.id) {
          pesosPorId[a.id] = kg;
          fetch("/api/pesos", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: a.id, pesoKg: kg })
          }).catch(function () { /* sem servidor: vale só nesta aba */ });
        }
        pick(atualIdx);
        /* o peso muda a faixa de frete, e o frete entra na margem de TODA
           linha da tabela — não só na do fornecedor aberto */
        repintarMargens();
      });

      pesoLab.appendChild(pesoSel);
      anaConta.appendChild(pesoLab);
    }
    ana.appendChild(anaConta);

    body.appendChild(ana);

    /* anúncios que sustentam o preço e a demanda — do lado da venda
       o barato vende pouco, e ver isso lado a lado evita achar que
       dá para brigar no piso e manter volume de líder */
    var refs = a.venda.referencias || [];
    if (refs.length) {
      var refWrap = document.createElement("div");
      refWrap.className = "supp supp--ref";

      var refCap = document.createElement("p");
      refCap.className = "supp__cap";
      refCap.textContent = refs.length + " anúncios de referência no Mercado Livre";
      refWrap.appendChild(refCap);

      /* A FRASE DAS VISITAS, UMA VEZ SÓ (11/11/2026). Cada linha repetia
         "Visitas indisponíveis · Mercado Livre · o Mercado Livre não informa
         mais este dado · dados obtidos em 0 de 1 anúncios · data" — cinco
         vezes a mesma frase, numa célula que não quebrava e empurrava a linha
         para fora do card. Quando NENHUMA linha tem visita medida e todas dão
         o mesmo motivo, a frase inteira sobe para cá (com a cobertura somada)
         e a linha diz só o estado. A informação é a mesma; nada vira zero. */
      var metricasRef = refs.map(function (rf) {
        return metricaDemanda(rf.demanda || rf, "visitas", rf.visitas30d, a.arquivado);
      });
      var semMedicaoIgual = refs.length > 1 && metricasRef.every(function (m) {
        var p = metricasRef[0];
        return m.estado !== "medida" && m.estado !== "parcial" && m.estado === p.estado &&
          m.motivo === p.motivo && m.fonte === p.fonte && m.escopo === p.escopo &&
          /* a frase carrega a data da medição: só sobe se for a mesma em todas */
          window.Demanda.dataMedicao(m.quando) === window.Demanda.dataMedicao(p.quando);
      });
      if (semMedicaoIgual) {
        var soma = { medidos: 0, total: 0 };
        metricasRef.forEach(function (m) {
          var c = m.cobertura || {};
          soma.medidos += Number(c.medidos) || 0;
          soma.total += Number(c.total) || 0;
        });
        var notaRef = document.createElement("p");
        notaRef.className = "supp__nota";
        notaRef.textContent = textoMetrica(Object.assign({}, metricasRef[0], { cobertura: soma }), "Visitas");
        refWrap.appendChild(notaRef);
      }

      var refList = document.createElement("ul");
      refList.className = "supp__list";

      refs.forEach(function (rf) {
        var li = document.createElement("li");

        /* a LINHA inteira deixou de ser link (pedido do cliente) — o acesso ao
           anúncio agora é o "abrir ↗" próprio de cada linha, no canto direito */
        var row = document.createElement("div");
        row.className = "supp__row ref__row";

        var rhead = document.createElement("span");
        rhead.className = "supp__head supp__head--ref";
        var rend = document.createElement("span");
        rend.className = "supp__end";

        if (rf.imagem) {
          var rpic = document.createElement("img");
          rpic.className = "supp__pic";
          rpic.src = rf.imagem;
          rpic.alt = "Foto do anúncio de " + rf.vendedor;
          rpic.loading = "lazy";
          /* o botão "+" (marcar imagem p/ a próxima busca por foto) saiu do
             card a pedido do cliente — a foto entra sem o marcador */
          rhead.appendChild(rpic);
        }

        rhead.appendChild(cell("supp__price num", brl(rf.preco)));
        /* "14/mês" sozinho não dizia de quê: é a estimativa de vendas do anúncio */
        var rvendas = cell("supp__moq",
          rf.vendasMes != null ? plural(rf.vendasMes, "venda/mês", "vendas/mês") : "—");
        if (rf.vendasMes != null) rvendas.title = "Estimativa de vendas por mês deste anúncio";
        rhead.appendChild(rvendas);
        /* A contagem de avaliações e a nota vêm em campos separados do cubo, e
           uma pode chegar sem a outra — o avaliacoes-pulse.js já trata esse par
           assim. Guardar só pela contagem fazia `null.toFixed()` estourar DENTRO
           do makeCard: como paintResults limpa a lista antes do laço e roda
           dentro de um .then() sem catch, a exceção era engolida e a seção
           Resultados ficava em branco — nenhum card, nenhum erro na tela. A
           mesma queda já tinha acontecido com `vendasMes` em 19/07. */
        rhead.appendChild(cell("supp__star",
          rf.avaliacoes
            /* vírgula decimal: "★ 4.1" aqui e "média 4,1" três linhas abaixo,
               no mesmo card, eram o mesmo número escrito de dois jeitos */
            ? (typeof rf.nota === "number" ? "★ " + rf.nota.toFixed(1).replace(".", ",") + " · " : "") +
              plural(rf.avaliacoes, "avaliação", "avaliações")
            : "—"));
        /* visitas medidas na API — só quando o anúncio foi coletado,
           pra não encher a linha de traço */
        var rv = metricaDemanda(rf.demanda || rf, "visitas", rf.visitas30d, a.arquivado);
        if (rv.estado === "medida") rend.appendChild(cell("supp__visits", int(rv.valor) + " visitas/30d medidas"));
        else if (semMedicaoIgual) rend.appendChild(cell("supp__visits", textoCurtoDaMetrica(rv, "visitas")));
        else rend.appendChild(cell("supp__visits", textoMetrica(rv, "Visitas")));
        if (rf.selo) rend.appendChild(cell("supp__flag", rf.selo));

        /* abrir ESTE anúncio no Mercado Livre — link por linha (a linha em si
           não é mais clicável) */
        if (rf.url) {
          var rabrir = document.createElement("a");
          rabrir.className = "supp__open";
          rabrir.href = rf.url;
          rabrir.target = "_blank";
          rabrir.rel = "noopener noreferrer";
          rabrir.textContent = "abrir ↗";
          rabrir.title = "Abrir este anúncio no Mercado Livre";
          rend.appendChild(rabrir);
        }

        rhead.appendChild(rend);
        row.appendChild(rhead);
        li.appendChild(row);
        refList.appendChild(li);
      });

      refWrap.appendChild(refList);

      if (a.id && marcaveis.length) {
        marcasInfo = document.createElement("p");
        marcasInfo.className = "supp__marcas";
        refWrap.appendChild(marcasInfo);
        sincronizarMarcas(false);
      }

      body.appendChild(refWrap);
    }

    /* gráficos de demanda: visitas (interesse) × avaliações (compra
       que virou opinião) — lado a lado pra comparar as duas curvas */
    body.appendChild(blocoDemanda(a.venda.demanda || {}, a.venda.visitas30d, a.arquivado));

    /* lista de fornecedores — o menor preço nem sempre é a melhor
       escolha, então o MOQ e a entrada ficam visíveis lado a lado */
    var supWrap = null;
    var supRows = [];

    if (fornecedores.length) {
      supWrap = document.createElement("div");
      supWrap.className = "supp";

      /* QUANTOS CUMPREM A FICHA, não só quantos existem.
         "35 fornecedores" é um número que não decide nada — o que decide é
         quantos são de fato o produto. Ver conferir-candidatos.js. */
      var recusadosN = ((a.custo && a.custo.descartados) || []).length;
      var totalBusca = fornecedores.length + recusadosN;

      var cap = document.createElement("p");
      cap.className = "supp__cap";
      if (recusadosN) {
        /* O número que importa é a razão, não o total: "4 de 35" diz de uma vez
           que a busca é farta e que quase nada serve. Só "4 fornecedores"
           escondia as outras 31 linhas que o cliente vê ao abrir a mesma busca
           na JoomPro — e a diferença entre as duas telas parecia erro nosso. */
        cap.textContent = fornecedores.length + " de " + totalBusca +
          " resultados da busca são este produto";
      } else {
        cap.textContent = fornecedores.length === 1
          ? "1 fornecedor"
          : fornecedores.length + " fornecedores";
      }
      supWrap.appendChild(cap);

      /* DE QUAL FOTO VEIO (11/11/2026) — quantos candidatos cada foto da busca
         trouxe, e qual delas falhou. Ver textoDasBuscasPorFoto. */
      var porFoto = textoDasBuscasPorFoto(a);
      if (porFoto) supWrap.appendChild(cell("supp__nota supp__nota--fotos", porFoto));
      var falhaFoto = falhaDasFotosEnviadas(a);
      if (falhaFoto) {
        var comoRefazer = " abra Buscar e envie a foto de novo — é uma busca nova: leva alguns minutos e, com a comparação de fotos ligada, consome o uso pago do Claude.";
        supWrap.appendChild(cell("supp__alerta supp__alerta--foto", falhaFoto === "todas"
          ? "A consulta à JoomPro com a foto que você enviou não trouxe resultado (falhou ou voltou vazia): os fornecedores abaixo vieram só das fotos dos anúncios. Para usar a sua foto," + comoRefazer
          : "A consulta à JoomPro com uma das fotos que você enviou não trouxe resultado (falhou ou voltou vazia): os fornecedores abaixo vieram das outras fotos. Para usar também essa foto," + comoRefazer));
      }
      if (a.custo && a.custo.descartadosPorVariante) {
        var descV = document.createElement("p");
        descV.className = "supp__descartados";
        descV.textContent = "🛈 " + plural(a.custo.descartadosPorVariante,
          "fornecedor com a foto aprovada ficou de fora", "fornecedores com a foto aprovada ficaram de fora") +
          ": nenhuma opção de compra foi confirmada como o produto (só peça avulsa, refil ou nome que não deixa decidir)";
        supWrap.appendChild(descV);
      }

      /* transparencia da conferencia funcional: quantos foram descartados
         por serem OUTRO tipo de produto (miniatura no lugar da caixa de som,
         cabo no lugar do eixo flexivel). Nao cortar em silencio. */
      if (a.custo && a.custo.descartadosPorFuncao) {
        var desc = document.createElement("p");
        desc.className = "supp__descartados";
        desc.textContent = "🛈 " +
          plural(a.custo.descartadosPorFuncao, "fornecedor descartado", "fornecedores descartados") +
          " por serem outro tipo de produto";
        desc.title = "A conferência funcional removeu resultados cuja função não bate " +
          "com o anúncio (a busca por imagem acha a forma, mas mistura funções).";
        supWrap.appendChild(desc);
      }

      /* O KIT É DO ANÚNCIO, ENTÃO O AVISO É UM SÓ.
         `kitSuspeito` sai do título do anúncio (escolhas-da-funcao.js,
         Kit.unidadesPorVenda(p.nome)) e é o mesmo para todos os fornecedores
         do card. O aviso morava em cada linha: num "Kit 50 mini" de 01/10/2026
         a mesma frase aparecia 35 vezes, uma por fornecedor. Fica aqui, acima
         da lista, com o mesmo texto. */
      var kitDoAnuncio = (fornecedores.filter(function (f) { return f.kitSuspeito; })[0] || {}).kitSuspeito;
      if (kitDoAnuncio) {
        supWrap.appendChild(cell("supp__alerta supp__alerta--kit",
          "O título do anúncio menciona " + kitDoAnuncio +
          " peças; veja o custo e a quantidade da variante selecionada"));
      }

      /* AS EXIGÊNCIAS VIRAM COLUNAS.
         São 2 ou 3 por produto, de propósito (ver ficha-produto.js): o que se
         compara aqui são 35 linhas, e ninguém compara 35 linhas em 5 dimensões.
         Com o cabeçalho, a coluna de ✓/✗ responde "por que este e não aquele?"
         sem precisar ler o texto de cada recusa. */
      var exigencias = ((a.custo && a.custo.exigencias) || []).slice(0, 3);

      /* margem de contribuição de UM candidato, com a mesma conta do card —
         a do calculo-ml.js, com o peso e a comissão reais deste anúncio. */
      /* As células de margem da tabela, para poder repintá-las quando o peso
         muda. Elas eram calculadas uma única vez, na montagem do card, e o
         seletor de peso só chamava pick() — que atualiza o chip do topo e a
         conta aberta, nunca a tabela. Trocar o peso deixava o MESMO fornecedor
         com dois números diferentes no mesmo card, e é a coluna, não o chip,
         que serve para comparar um fornecedor com outro. */
      var celulasMargem = [];

      /* `recusado` = linha da lista dos que não servem. A margem dela é de
         outro produto: aparece, e fica sem cor. Nas demais, verde só com a foto
         conferida e a opção de compra confirmada; vermelho sempre que a conta
         for ruim (ver corDaMargem). */
      function pintarMargem(c) {
        var aval = avalDe(c.valor, c.fornecedor);
        var m = aval ? aval.margemContribuicaoPct : null;
        c.el.textContent = m == null ? "—" : pctFmt(m);
        var f = c.fornecedor || {};
        /* a MESMA pergunta do chip do topo (estadoDaMargem): foto conferida e
           nada a confirmar — peso, quantidade, medida, opção de compra. Uma
           linha verde ao lado de um chip âmbar seriam duas respostas para o
           mesmo fornecedor. */
        var cor = c.recusado || !aval ? "neutra"
          : corDaMargem(aval, estadoDaMargem(aval, f, pesoDoProduto(a.id, a, f), a.venda.preco).verde,
              custoIncertoDe(estadoDaMargem(aval, f, pesoDoProduto(a.id, a, f), a.venda.preco), f));
        c.el.classList.toggle("supp__margem--boa", cor === "boa");
        c.el.classList.toggle("supp__margem--ruim", cor === "ruim");
        var recomendadoPct = CalculoML.RECOMENDADO.margemContribuicaoMinPct;
        c.el.title = cor === "boa"
            ? (corteDeMargem() != null
              ? "Margem boa: no mínimo a sua Contribuição mínima (Regras da busca), com a foto conferida e nada a confirmar."
              : "Margem boa: no mínimo os " + recomendadoPct + "% recomendados pela calculadora, com a foto conferida e nada a confirmar.")
          : cor === "ruim"
            ? (corteDeMargem() != null
              ? "Margem ruim: abaixo da sua Contribuição mínima (Regras da busca) e dos " + recomendadoPct + "% recomendados pela calculadora."
              : "Margem ruim: abaixo dos " + recomendadoPct + "% recomendados pela calculadora.")
          : "";
      }

      function margemCell(valor, fornecedor, recusado) {
        var c = { el: cell("supp__margem num", "—"), valor: valor, fornecedor: fornecedor, recusado: !!recusado };
        pintarMargem(c);
        celulasMargem.push(c);
        return c.el;
      }

      repintarMargens = function () { celulasMargem.forEach(pintarMargem); };

      function avalDe(valor, fornecedor) {
        if (!window.CalculoML || ContaDoProduto.custoValido(valor) == null || !a.venda || !a.venda.preco) return null;
        var cfg = contaDoCard(a, fornecedor).cfg;
        try { return CalculoML.avaliar(a.venda.preco, valor, cfg); }
        catch (e) { return null; }
      }

      if (exigencias.length) {
        var thead = document.createElement("div");
        thead.className = "supp__thead";
        thead.style.setProperty("--reqs", exigencias.length);
        /* CINCO células para cinco colunas. O custo não ganha coluna própria:
           na linha ele mora DENTRO da primeira célula, junto das fotos e do
           lote. Uma célula a mais aqui empurrava a última exigência para uma
           segunda linha do grid, e o rótulo aparecia solto no meio da tabela. */
        thead.appendChild(cell("supp__th supp__th--forn", "fornecedor e custo"));
        thead.appendChild(cell("supp__th supp__th--num", "margem"));
        exigencias.forEach(function (nome) {
          thead.appendChild(cell("supp__th supp__th--req", nome));
        });
        supWrap.appendChild(thead);
      }

      var ul = document.createElement("ul");
      ul.className = "supp__list";
      if (exigencias.length) {
        ul.className += " supp__list--tabela";
        /* o número de colunas de exigência é do produto, não do CSS — daí a
           variável, que o grid usa no repeat() */
        ul.style.setProperty("--reqs", exigencias.length);
      }
      ul.setAttribute("role", "radiogroup");
      ul.setAttribute("aria-label", "Fornecedores de " + a.nome);

      fornecedores.forEach(function (f, idx) {
        var li = document.createElement("li");

        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "supp__row";
        btn.setAttribute("role", "radio");

        var head = document.createElement("span");
        head.className = "supp__head supp__head--forn";
        /* canto direito da linha: selos + o link "abrir" (flex, alinhado à
           direita) — fica na ultima coluna do grid, sem depender da contagem */
        var end = document.createElement("span");
        end.className = "supp__end";

        /* COMPARATIVO, não foto solta. A pergunta do card é "é o mesmo
           produto?", e ela só se responde vendo as duas imagens juntas: o
           anúncio que vende à esquerda, o fornecedor que a busca por imagem
           trouxe à direita. Uma foto sozinha exigia lembrar da outra que está
           no topo do card — e foi assim que um "ear cuff de zircônia" passou
           por "argola de prata 925 com cruz". As duas ampliam no hover. */
        if (f.imagem) {
          head.appendChild(parDeFotosEl(fotoDoProduto(a), f.imagem,
            { vazioVisivel: true, produtoId: a.id, fornecedorUrl: f.url, enviada: referenciaEnviada(a) }));
        }

        head.appendChild(cell("supp__price num", brl(f.valor) + (un > 1 ? "/un." : "")));
        /* AS PEÇAS E O QUE ELAS CUSTAM JUNTAS.
           A linha dizia "600 peças" e mais nada, e o preço unitário ao lado
           vinha em centavos — quem lê rápido guarda "custa R$ 2,09" e não que
           entrar nesse fornecedor são R$ 1.254 de uma vez. O número já existia
           (`moqValor`, calculado no escolhas-da-funcao.js) e já era usado no
           relatório em PDF: sumia justamente na tela onde a compra é decidida.
           Medido em 13/08/2026 na busca "berloque separador": os 9 produtos
           publicados tinham entrada mínima entre R$ 1.078 e R$ 1.685. */
        /* "600 peças · R$ 10.998" não dizia o que era: é o pedido mínimo e
           quanto ele custa no total (12/11/2026) */
        /* Lote implausível (piso de valor da JoomPro, 10/12/2026) não sai como
           pedido mínimo: a decisão é do ContaDoProduto.pedidoMinimo, a mesma do
           relatório. */
        var pedMin = ContaDoProduto.pedidoMinimo(f);
        var celMoq = cell("supp__moq", pedMin.texto || "pedido mínimo: —");
        if (pedMin.motivo) celMoq.title = pedMin.motivo;
        head.appendChild(celMoq);
        /* A NOTA DO FORNECEDOR NÃO É COLETADA HOJE: nenhum passo da esteira
           grava `notaFornecedor`. A célula mostrava um "—" solto em toda linha
           de todo card, sem dizer de quê. Escrever "sem nota" seria pior —
           afirmaria que o fornecedor não tem avaliação, quando é o painel que
           nunca mediu. Enquanto ninguém coletar, a célula não entra; no dia em
           que o dado existir, ela aparece sozinha. */
        if (typeof f.notaFornecedor === "number") {
          head.appendChild(cell("supp__star", "★ " + f.notaFornecedor.toFixed(1).replace(".", ",")));
        }
        if (f.selo) end.appendChild(cell("supp__flag", f.selo));
        /* badge de conferência removido do card a pedido do cliente (22/07):
           não mostra mais "✓ exato" / "variação" (léxico) nem "✓ foto confere" /
           "⚠ foto difere" (visão Fable). f.funcao/f.visaoMatch seguem no dado. */
        /* abrir este fornecedor na JoomPro — link por LINHA (dentro do botão
           de seleção, então o clique NÃO pode selecionar: stopPropagation) */
        if (f.url) {
          /* <a> de verdade, como o "abrir ↗" da linha de referência mais
             acima. Era um <span role="link"> com window.open: o texto era o
             mesmo, mas clique do meio, "copiar endereço" e "abrir em nova
             aba" não funcionavam — e o teclado dependia de um handler à mão.
             O stopPropagation continua, senão o clique seleciona a linha. */
          var abrir = document.createElement("a");
          abrir.className = "supp__open";
          abrir.href = f.url;
          abrir.target = "_blank";
          abrir.rel = "noopener noreferrer";
          abrir.textContent = "abrir ↗";
          abrir.title = "Abrir este fornecedor na JoomPro";
          abrir.addEventListener("click", function (ev) { ev.stopPropagation(); });
          end.appendChild(abrir);
        }
        head.appendChild(end);
        btn.appendChild(head);

        /* AS COLUNAS ENTRAM AQUI, logo depois da primeira célula.
           A ordem no DOM é a ordem no grid: se entrassem no fim, cairiam
           depois das faixas de largura total (variante, degraus, motivo) e o
           grid as jogaria para uma segunda linha, desalinhadas do cabeçalho. */
        if (exigencias.length) {
          btn.appendChild(margemCell(ContaDoProduto.custoDoFornecedor(f, un), f));
          exigencias.forEach(function (nome) {
            btn.appendChild(celulaExigencia(nome, f.conferencia));
          });
        }

        /* variante e degraus ficam visíveis para a escolha poder
           ser conferida — variante errada = custo errado */
        /* A auditoria provou que a JoomPro não tem link por variante:
           o nome e a posição são o que o usuário leva para achar lá.
           Por isso vêm em âmbar de marca-texto, e não em cinza. */
        /* Mesmo padrão visual para todos os fornecedores. Só o
           rótulo muda: "procure por" quando há nome real a buscar
           na JoomPro, "variação" quando o anúncio é peça única —
           assim o painel fica uniforme sem mandar procurar texto
           que não existe lá. */
        if (f.variante) {
          var achar = document.createElement("span");
          achar.className = "find";
          achar.appendChild(cell("find__tag",
            f.varianteAlvo ? "procure por" : "variação"));
          achar.appendChild(cell("find__name",
            f.varianteAlvo || f.variante));
          achar.appendChild(cell("find__pos",
            f.variantePos
              ? f.variantePos + "ª de " + f.varianteDe
              : "variação encontrada neste fornecedor"));
          btn.appendChild(achar);
        }
        if (f.degraus)  btn.appendChild(cell("supp__tier", f.degraus));

        /* A quantidade é lida no anúncio e na variante selecionada.
           Dizer isso na tela é o oposto de esconder: sem o aviso, o custo sai
           subestimado nessa proporção e a margem parece boa. O número certo
           depende de quantas peças o fornecedor entrega, que só a página dele
           responde — quando a quantidade é compatível nas duas pontas, a conta corrige o custo; nos demais casos, mantém aviso. */
        /* Por fornecedor, porque a resposta é dele: a variante de um diz "800
           pieces/box" (a conta fecha) e a de outro não diz nada (a conta fica a
           confirmar). Até 01/10/2026 o mesmo aviso saía em toda linha, igual. */
        var qtdLinha = ContaDoProduto.quantidadeDoFornecedor(f);
        if (qtdLinha.aConfirmar) {
          /* "quantidade a confirmar" sozinho não dizia de quantas peças é o
             preço ao lado: o Kit 3 da prova de 10/12/2026 mostrava R$ 4,58 */
          var legQtd = ContaDoProduto.legendaDaQuantidade(f);
          btn.appendChild(cell("supp__alerta",
            "quantidade a confirmar" + (legQtd ? ": " + legQtd : "")));
        }

        /* O QUE FALTOU NESTE FORNECEDOR.
           A linha mais barata da lista quase sempre é a que NÃO serve, e sem o
           motivo escrito o cliente só vê um preço bom sendo ignorado — e passa
           a desconfiar do painel, não do fornecedor. Com o motivo, ele pode
           discordar da ficha, que é a conversa certa. */
        if (f.conferencia && (f.conferencia.falhou || []).length) {
          btn.appendChild(cell("supp__falta",
            "não serve: " + f.conferencia.falhou.join(" · ") +
            (f.conferencia.nota ? " (" + f.conferencia.nota + ")" : "")));
        } else if (f.conferencia && (f.conferencia.duvida || []).length) {
          btn.appendChild(cell("supp__duvida",
            "a foto não mostra: " + f.conferencia.duvida.join(" · ")));
        }

        btn.addEventListener("click", function () { pick(idx); });

        li.appendChild(btn);
        ul.appendChild(li);
        supRows.push(btn);
      });

      supWrap.appendChild(ul);

      /* MOSTRAR POUCOS, GUARDAR TODOS.
         A busca traz ~35 candidatos e todos ficam no arquivo — despejar os 35
         no card afogaria a decisão, e cortar em 3 na esteira (como era antes)
         jogava 32 fora sem chance de olhar. O meio: os primeiros aparecem, o
         resto abre com um clique. `maxFornecedoresPorCard` é quantos aparecem. */
      var MOSTRAR = (window.JOOM_REGRAS && window.JOOM_REGRAS.maxFornecedoresPorCard) || 3;
      var escondidos = Array.prototype.slice.call(ul.children, MOSTRAR);
      escondidos.forEach(function (li2) { li2.hidden = true; });

      /* Os que a conferência reprovou: aparecem, com preço e motivo, e NÃO são
         escolhíveis — não têm clique nem entram na conta. É a diferença entre
         esconder um resultado e explicar por que ele não serve. */
      var recusados = (a.custo && a.custo.descartados) || [];
      var ulRec = null;
      if (recusados.length) {
        ulRec = document.createElement("ul");
        ulRec.className = "supp__list supp__list--fora";
        if (exigencias.length) {
          ulRec.className += " supp__list--tabela";
          ulRec.style.setProperty("--reqs", exigencias.length);
        }
        ulRec.hidden = true;
        recusados.forEach(function (d) {
          var li3 = document.createElement("li");
          var linha = document.createElement("div");
          linha.className = "supp__row supp__row--fora";

          var h = document.createElement("span");
          h.className = "supp__head supp__head--forn";
          if (d.imagem) h.appendChild(parDeFotosEl(fotoDoProduto(a), d.imagem,
            { vazioVisivel: true, produtoId: a.id, fornecedorUrl: d.url, enviada: referenciaEnviada(a) }));
          var custoRecusado=ContaDoProduto.custoDoFornecedor(d,un);
          h.appendChild(cell("supp__price num", brl(custoRecusado)));
          var pedMinRecusado = ContaDoProduto.pedidoMinimo({ moqUn: d.moqUn, moqValor: d.moqValor, valor: d.valor });
          if (pedMinRecusado.un) {
            var celMoqRecusado = cell("supp__moq", pedMinRecusado.confiavel
              ? "pedido mínimo: " + plural(d.moqUn, "peça", "peças") : pedMinRecusado.texto);
            if (pedMinRecusado.motivo) celMoqRecusado.title = pedMinRecusado.motivo;
            h.appendChild(celMoqRecusado);
          }
          linha.appendChild(h);

          /* MESMAS COLUNAS DOS APROVADOS, inclusive a margem.
             É o que o cliente quer saber ao olhar um recusado barato: "quanto
             eu ganharia se fosse esse?". Mostrar o número e, ao lado, o ✗ da
             exigência que ele não cumpre é mais honesto que esconder a conta —
             a margem existe, ela só é de outro produto. */
          if (exigencias.length) {
            linha.appendChild(margemCell(custoRecusado, d, true));
            exigencias.forEach(function (nome) {
              linha.appendChild(celulaExigencia(nome, d.conferencia));
            });
          }
          var quantidadeRecusada=ContaDoProduto.quantidadeDoFornecedor(d);
          if(quantidadeRecusada.aConfirmar)linha.appendChild(cell("supp__alerta","quantidade a confirmar — "+quantidadeRecusada.aConfirmar));

          /* `motivo` vem quando o corte não foi da foto: o fornecedor que
             só vende OUTRA medida ("medidas não confirmadas para 115 mm (variantes lidas: 107 e 125 mm)") */
          linha.appendChild(cell("supp__falta",
            "não serve: " + (d.motivo ||
              (((d.conferencia || {}).falhou) || ["não confere com o anúncio"]).join(" · ") +
              ((d.conferencia && d.conferencia.nota) ? " (" + d.conferencia.nota + ")" : ""))));
          li3.appendChild(linha);
          ulRec.appendChild(li3);
        });
        supWrap.appendChild(ulRec);
      }

      var quantos = escondidos.length + recusados.length;
      if (quantos) {
        var maisBtn = document.createElement("button");
        maisBtn.type = "button";
        maisBtn.className = "supp__mais";
        var outros = quantos === 1 ? "o outro resultado" : "os outros " + quantos + " resultados";
        var rotulo = "ver " + outros + " da busca" +
          (recusados.length ? " (" + recusados.length + (recusados.length === 1 ? " que não serve)" : " que não servem)") : "");
        maisBtn.textContent = rotulo;
        maisBtn.addEventListener("click", function () {
          var abrindo = ulRec ? ulRec.hidden : escondidos[0].hidden;
          escondidos.forEach(function (li2) { li2.hidden = !abrindo; });
          if (ulRec) ulRec.hidden = !abrindo;
          maisBtn.textContent = abrindo ? "esconder " + outros : rotulo;
        });
        supWrap.appendChild(maisBtn);
      }

      body.appendChild(supWrap);
    }

    function pick(idx) {
      var f = fornecedores[idx];
      /* multiplicador é POR FORNECEDOR: quem vende sub-kit (10 bolinhas
         por unidade num anúncio de 25) precisa do seu. O un do produto
         só serve para dado antigo, gravado antes do campo existir. */
      var mult = f.multiplicador != null ? f.multiplicador : un;
      var efetivo = ContaDoProduto.custoDoFornecedor(f, un);

      costVal.textContent = brl(efetivo);
      /* DE ONDE SAIU O CUSTO QUANDO A VENDA É KIT — as duas pontas, por extenso:
         "R$ 1,45 por peça × 50 peças por venda", ou "R$ 3,20 o conjunto de 9 ×
         5,56 (50 peças por venda)". Sem isto o número grande mudaria de escala
         sem dizer por quê. */
      var kitAnuncio = Number(f.kitSuspeito);
      costSub.textContent = mult !== 1 && f.entrega >= 1 && kitAnuncio > 1
        ? (f.entrega > 1
          ? brl(f.valor) + " o conjunto de " + int(f.entrega) + " × " +
            (Math.round(mult * 100) / 100).toLocaleString("pt-BR") + " (" + int(kitAnuncio) + " peças por venda)"
          : brl(f.valor) + " por peça × " + int(kitAnuncio) + " peças por venda")
        : mult > 1
          ? brl(f.valor) + " × " + (Math.round(mult * 100) / 100) + " un." +
            (f.entrega > 1 ? " (fornecedor entrega " + int(f.entrega) + " por peça)" : "")
          : "";
      /* sem as duas pontas, o número grande é o preço de UMA peça (ou de um
         conjunto) contra uma venda de kit — e diz isso embaixo dele */
      if (!costSub.textContent) costSub.textContent = ContaDoProduto.legendaDaQuantidade(f) || "";
      if (f.medida && f.medida.status === "sem") costSub.textContent += " · medida da variante a confirmar";
      costSub2.textContent = "";

      if (window.CalculoML) {
        atualIdx = idx;

        /* o frete deste produto sai do peso DELE (config/pesos.json) quando
           alguém o informou; sem isso, do padrão da memória — e a tela diz
           qual dos dois entrou (ver pesoDoProduto) */
        var peso = pesoDoProduto(a.id, a, f);
        var pesoKg = peso.kg;
        /* Comissão REAL deste anúncio, quando a esteira mediu (API oficial do
           ML, que cobra por categoria e tipo de anúncio). O percentual único da
           memória de custos é o fallback: medido em 08/08, a comissão vai de
           12% a 19% na mesma busca, então um número só erra nos dois sentidos.
           Quem decide medido x padrão é o nucleo/conta-do-produto.js — o MESMO
           que o relatório final e o corte do montar-data usam (ver contaDoCard). */
        var conta = contaDoCard(a, f);
        var cfgProd = conta.cfg;

        var aval = CalculoML.avaliar(a.venda.preco, efetivo, cfgProd);
        var margemConhecida=aval.custoConhecido?aval.margemContribuicaoPct:null;
        var estado = estadoDaMargem(aval, f, peso, a.venda.preco);

        anaChips.textContent = "";
        var corChip = corDaMargem(aval, estado.verde, custoIncertoDe(estado, f));
        var chipMargem = chip("margem de contribuição",
          /* VERDE É UMA AFIRMAÇÃO, e ela não cabe numa margem que ninguém
             conferiu. Um auditor pegou o par em 28/08/2026: "não conferido" é
             a letra mais apagada do card, em cinza claro, DENTRO de um balão
             verde, colado num "66%" em negrito. Verde + negrito = cara de
             aprovado; batendo o olho, ele levava o 66% e não levava o aviso.
             O selo estava certo e a cor desmentia o selo.

             Saudável AQUI passa a exigir as duas coisas: a margem bate o corte
             E alguém confirmou que é a peça certa. Sem confirmação a pílula
             fica neutra — não é reprovada, é desconhecida. Desde 01/10/2026,
             uma terceira: na faixa em que o vendedor paga o frete, o peso
             também tem de ter sido informado (ver estadoDaMargem). */
          /* TRÊS CORES DESDE 11/11/2026 (ver corDaMargem): verde = boa e
             conferida; vermelho = ruim; neutra = o resto (boa sem conferência,
             entre as duas réguas, ou sem custo). Antes o "não verde" era um só,
             e uma margem boa que ninguém conferiu saía com a cor de uma ruim. */
          corChip === "boa" ? true : corChip === "ruim" ? false : "neutra",
          pctFmt(margemConhecida));
        /* é esta pílula que o styles.css desenha como o número grande do card;
           a do "outro extremo" do kit (chipKit) continua pílula */
        chipMargem.className += " chip--margem";

        /* TRÊS ESTADOS, E EU TINHA FEITO DOIS — o silêncio virou promessa.
           Marcar só o "não conferido" transformou a AUSÊNCIA da marca numa
           afirmação: quem vê a pílula limpa entende "alguém confirmou". Um
           auditor mediu em 27/08/2026: dos 6 cards sem a marca, 2 tinham foto
           de fornecedor visivelmente errada e 1 era duvidosa. Só 3 de 6 se
           sustentavam no olho.

           O `naoConferido` da esteira é
             visaoMatch === true ? false : (funcao === "indefinido" || recuperada)
           — então ele fica falso em DUAS situações muito diferentes: a visão
           aprovou (confirmação de verdade), ou o léxico reconheceu o TIPO do
           produto e ninguém olhou foto nenhuma. A segunda é a maioria, e era
           ela que saía com cara de conferida.

           Agora cada estado diz o que de fato aconteceu. Quem só teve o tipo
           reconhecido continua no painel, com a margem inteira — o que muda é
           que a tela para de sugerir uma conferência que não houve. */
        var comoConferiu = f && f.visaoMatch === true ? "foto"
          : (f && f.naoConferido) ? "nada" : "tipo";

        if (comoConferiu === "nada") {
          chipMargem.className += " chip--naoconferido";
          chipMargem.title = "Ninguém confirmou que este fornecedor é o produto do anúncio — " +
            "ele foi escolhido por ser o mais barato. Se for outra peça, esta margem é de outra peça. " +
            "A aba Regras da busca liga a conferência.";
        } else if (comoConferiu === "tipo") {
          chipMargem.className += " chip--sotipo";
          chipMargem.title = "Só o TIPO do produto foi conferido, pelo título — ninguém comparou as fotos. " +
            "Um organizador de gaveta é mesmo um organizador de gaveta; se é O MESMO, ninguém olhou. " +
            "Clique nas duas fotos para comparar, ou ligue a conferência na aba Regras da busca.";
        } else {
          chipMargem.className += " chip--conferido";
          chipMargem.title = "A comparação de fotos confirmou que este fornecedor é o produto do anúncio.";
        }

        /* PESO A CONFIRMAR — a margem é boa com um peso que ninguém mediu, numa
           faixa de preço em que o peso decide o frete (ver estadoDaMargem). Âmbar,
           e não coral: não é margem ruim conhecida, é margem que depende de um
           número que falta. Some no momento em que alguém escolhe o peso no
           seletor, porque aí ele deixa de ser estimado. */
        if (estado.aConfirmarPeso) {
          chipMargem.className += " chip--pesoaconfirmar";
          chipMargem.title += " O frete desta venda depende do peso, e o usado (" +
            CalculoML.rotuloPeso(pesoKg) + ") é o padrão da Memória de custos: com o pacote " +
            "mais pesado, a margem cai. Informe o peso do pacote no seletor abaixo.";
        }
        if (estado.aConfirmarConfiguracao) {
          chipMargem.className += " chip--pesoaconfirmar";
          chipMargem.title += " Não foi possível carregar seus custos ou pesos. Confira essa configuração antes de decidir com base na margem.";
          anaChips.appendChild(cell("analise__pesoaviso", "Margem a confirmar: não foi possível carregar seus custos ou pesos. Confira essa configuração antes de decidir com base na margem."));
        }
        /* OPÇÃO DE COMPRA A CONFIRMAR (11/11/2026). A foto aprova o fornecedor;
           o custo é o de UMA opção dele, e quando ninguém leu o nome dela a
           escolha foi só pelo preço — foi assim que uma esponja avulsa de
           R$ 18,33 respondeu por um aparelho de R$ 106. O mesmo âmbar do peso:
           a margem depende de um dado que falta conferir. */
        if (ContaDoProduto.opcaoAConfirmar(f)) {
          if (corChip !== "ruim") chipMargem.className += " chip--pesoaconfirmar";
          var faixaSemLista = f.opcoesSemLista && !f.opcoesNaoRegistradas ? f.opcoesSemLista : null;
          /* "de R$ 20,00 a R$ 40,00", ou "a partir de R$ 20,00" quando a JoomPro não deu o teto */
          var textoDaFaixa = faixaSemLista ? (faixaSemLista.max != null
            ? "de " + brl(faixaSemLista.min) + " a " + brl(faixaSemLista.max)
            : "a partir de " + brl(faixaSemLista.min)) : "";
          chipMargem.title += f.opcoesNaoRegistradas
            ? " Esta busca foi arquivada antes de o painel guardar quantas opções de compra o fornecedor tinha: confira na página dele se a opção é o produto."
            : faixaSemLista
            ? " A JoomPro não listou as opções de compra deste fornecedor, e o preço é " + textoDaFaixa +
              ": a conta usa o menor, que pode ser o de uma peça avulsa."
            : f.variante
            ? " A opção de compra deste fornecedor (" + f.variante +
              ") foi escolhida sem ninguém ler o nome dela: se for uma peça avulsa, esta margem é de uma peça avulsa."
            : " Este fornecedor tem mais de uma opção de compra e não informa o nome delas: confira na página dele qual é o produto.";
          anaChips.appendChild(cell("analise__pesoaviso", f.opcoesNaoRegistradas
            ? "a confirmar: esta busca é de antes de o painel conferir a opção de compra — confira na página do fornecedor se o preço é o do produto, e não o de uma peça avulsa"
            : faixaSemLista
            ? "a confirmar: a JoomPro não listou as opções deste fornecedor (" + textoDaFaixa +
              ") — a conta usa o menor preço; confira na página dele qual opção é o produto"
            : "a confirmar: a opção de compra deste fornecedor foi escolhida sem ninguém ler o nome dela" +
            (f.variante ? " (“" + f.variante + "”" + (f.varianteDe ? ", uma de " + f.varianteDe : "") + ")" : "") +
            " — confira na página dele se é o produto, e não uma peça avulsa"));
        }
        if (estado.aConfirmarMedida) {
          if (aval && aval.saudavel && aval.saudavel.margemContribuicao) chipMargem.className += " chip--pesoaconfirmar";
          chipMargem.title += " A medida da variante precisa de confirmação; a foto não garante o tamanho.";
          anaChips.appendChild(cell("analise__pesoaviso", "a confirmar: confira a medida da variante antes de comprar"));
        }
        /* QUANTIDADE A CONFIRMAR — o mesmo âmbar do peso, pelo mesmo motivo: a
           margem depende de um número que ninguém leu. Aqui é quantas peças
           cada ponta do kit entrega (ver estadoDaMargem). */
        var qtd = ContaDoProduto.quantidadeDoFornecedor(f);
        if (estado.aConfirmarQuantidade) {
          chipMargem.className += " chip--pesoaconfirmar";
          chipMargem.title += " A quantidade por pacote não está confirmada: " + qtd.aConfirmar +
            ". Confira na página do fornecedor quantas peças vêm em cada unidade.";
        }
        anaChips.appendChild(chipMargem);
        if(!aval.custoConhecido){
          chipMargem.className+=" chip--pesoaconfirmar";
          chipMargem.title+=" Custo do fornecedor a confirmar.";
          anaChips.appendChild(cell("analise__pesoaviso","Custo a confirmar: confira o preço no fornecedor antes de comparar a margem."));
        }
        if (estado.aConfirmarPeso) {
          anaChips.appendChild(cell("analise__pesoaviso",
            "a confirmar: o frete depende do peso, e o usado (" + CalculoML.rotuloPeso(pesoKg) +
            ") é estimado — informe o do pacote no seletor abaixo"));
        }
        if (estado.aConfirmarQuantidade) {
          anaChips.appendChild(cell("analise__pesoaviso",
            "a confirmar: quantas peças vêm em cada unidade do fornecedor — " + qtd.aConfirmar));
        }

        /* O OUTRO EXTREMO DA CONTA, QUANDO O ANÚNCIO VENDE KIT.
           O `kitSuspeito` já era dito — mas lá embaixo, numa linha de
           fornecedor, enquanto o número grande aqui em cima aparecia com toda a
           confiança. Um comprador auditando em 27/08/2026 pegou o par: um "Kit
           7" com "margem de contribuição 57,7%" e, no rodapé do fornecedor, "o
           anúncio parece entregar 7 un. por venda · a conta assume 1". A conta
           está certa para UMA peça; a venda entrega sete.

           Quando falta uma quantidade, continua sendo aviso; com as duas
           pontas compatíveis, o custo já foi corrigido. O que muda é onde a dúvida aparece: ao lado do
           número que decide, e com o outro extremo calculado, porque "pode
           estar subestimado" não se compara com nada e "18,6% se forem sete"
           sim. Quem lê os dois sabe que precisa abrir a página do fornecedor
           antes de comprar — que é exatamente a conclusão certa. */
        /* Desde 01/10/2026 o outro extremo vem pronto do nucleo/conta-do-produto.js
           (`alternativa`), e só existe quando a quantidade está a confirmar:
           quando as duas pontas falaram, o custo acima JÁ é o do kit, e
           multiplicá-lo de novo aqui dobraria a conta. */
        var alt = qtd.alternativa;
        if (alt && ContaDoProduto.custoValido(alt.custo) != null && efetivo != null) {
          try {
            var avalKit = CalculoML.avaliar(a.venda.preco, alt.custo, cfgProd);
            var pctKit = avalKit.margemContribuicaoPct;
            var chipKit = chip(alt.rotulo, false, pctFmt(pctKit));
            chipKit.className = "chip chip--pesoaconfirmar";

            /* MARGEM NEGATIVA NÃO PODE TER A MESMA COR DE UMA BOA.
               Quem auditou em 27/08/2026 pegou "−162,1%" com exatamente a cor
               do "57,7%" ao lado, e escreveu que enquanto as duas convivessem
               sem hierarquia ele não assinaria cheque em nada com "Kit N" no
               título. Prejuízo de 162% do faturamento é o oposto de uma
               oportunidade, e a tela precisa parecer o que diz. */
            if (pctKit != null && pctKit < 0) chipKit.className += " chip--prejuizo";

            chipKit.title = "A quantidade por pacote não está confirmada: " + qtd.aConfirmar +
              ". Este é o outro extremo da conta (" + alt.rotulo + "). O número certo depende " +
              "de quantas peças cada ponta entrega — confira na página do fornecedor.";
            anaChips.appendChild(chipKit);
          } catch (e) { /* sem conta possível: o aviso do fornecedor já está lá */ }
        }

        /* Só o que ENTRA nesta conta. A margem do card é de CONTRIBUIÇÃO, e
           contribuição não desconta custo fixo — listar "operacional R$ 0,00"
           e "TACoS R$ 0,00" sugeria que eles fazem parte do número e estavam
           zerados por acaso. São duas linhas de ruído numa conta que precisa
           ser lida de relance. */
        /* DE ONDE SAIU ESTA COMISSÃO — a pergunta que separava dois números.
           A comissão do ML varia por categoria E por tipo de anúncio: medida
           em 08/08, ela vai de 12% a 19% na mesma busca. Quando a esteira
           mediu a deste anúncio, é ela que entra; quando não mediu, entra o
           percentual único da Memória de custos — e a conta muda de verdade.
           No caso medido em 27/08/2026 a diferença entre os dois era de seis
           pontos de margem, e a tela não dizia qual estava usando: a tabela
           do Histórico mostrava 73,6% (com a medida) e o cartão do mesmo
           produto 67,6% (com a padrão), sem uma palavra sobre a diferença.

           Dizer a origem custa quatro palavras e resolve os dois casos: quem
           vê "medida neste anúncio" sabe que o número é dali; quem vê
           "padrão da memória" sabe que pode conferir no próprio anúncio. */
        var comissaoMedida = conta.comissaoMedida;
        var pctUsado = conta.comissaoPct;
        anaContaTxt.textContent = "frete ML " + brl(aval.frete) +
          " (" + textoDoPeso(peso) + " · " + CalculoML.rotuloFaixaPreco(a.venda.preco) + ")" +
          " · comissão " + brl(aval.comissaoMl - aval.frete) +
          " (" + pctFmt(pctUsado) + ", " +
          ContaDoProduto.rotuloComissao(a) + ")" +
          " · imposto " + brl(aval.impostos);
        /* o que fica à vista com a conta dobrada: a origem dos dois números
           que mais mexem na margem */
        /* o MESMO rótulo da conta aberta (rotuloComissao): "medida" junta a
           comissão lida no anúncio e a da tabela do ML, que vem com data, tipo
           de anúncio e às vezes um aviso ("confira o valor cobrado") — resumir
           por conta própria perdia justamente essas duas origens */
        var rotuloDaComissao = ContaDoProduto.rotuloComissao(a);
        anaOrigem.textContent = (/^comissão/.test(rotuloDaComissao) ? "" : "comissão ") + rotuloDaComissao +
          " (" + pctFmt(pctUsado) + ") · pacote " + textoDoPeso(peso);

        /* A MARGEM DE AGORA, ONDE ALGUÉM DE FORA CONSEGUE LER.
           Quem sabe a margem deste card é este bloco, e só ele: ela depende
           do fornecedor escolhido, do peso do produto e da comissão medida no
           anúncio. Recalcular isso de novo lá fora seria uma segunda conta,
           que diverge da primeira no primeiro ajuste. Publicar aqui é o que
           deixa o paintResults comparar com o corte SEM refazer nada — e é
           reescrito a cada troca de fornecedor, que é quando ela muda. */
        card.dataset.margem = margemConhecida==null?"":String(margemConhecida);

        if (pesoSel) {
          pesoSel.value = String(pesoKg);
          /* o seletor é onde se corrige — e é ali que o "estimado" tem de aparecer */
          pesoSel.classList.toggle("analise__pesosel--estimado", peso.estimado || peso.fonte === "declarado");
          pesoSel.title = dicaDoPeso(peso);
        }
      }

      supRows.forEach(function (b, i) {
        b.classList.toggle("is-on", i === idx);
        b.setAttribute("aria-checked", i === idx ? "true" : "false");
      });

    }

    /* fatos — prazo e estoque vêm do primeiro fornecedor, que é
       o padrão; ao trocar, a linha escolhida já mostra os dela */
    var base = fornecedores[0] || {};
    var facts = [];

    if (a.venda.vendasMes)
      facts.push(int(a.venda.vendasMes) + " vendas/mês · " +
        (a.venda.vendasNota || "estimado"));
    if (a.venda.avaliacoes)
      facts.push(int(a.venda.avaliacoes) + " avaliações");
    if (a.venda.nota)
      facts.push("nota " + a.venda.nota.toFixed(1));
    if (a.venda.vendedor)
      facts.push("vendedor " + a.venda.vendedor);
    if (a.venda.diasNoAr)
      facts.push(int(a.venda.diasNoAr) + " dias no ar");
    if (base.prazo)
      facts.push("entrega " + base.prazo);
    if (base.estoqueBR)
      facts.push("estoque no Brasil");

    if (facts.length) {
      var factList = document.createElement("ul");
      factList.className = "card__facts";
      facts.forEach(function (f) {
        var li = document.createElement("li");
        li.className = "fact";
        li.textContent = f;
        factList.appendChild(li);
      });
      body.appendChild(factList);
    }

    if (a.observacao) {
      var note = document.createElement("p");
      note.className = "card__note";
      note.textContent = a.observacao;
      body.appendChild(note);
    }

    /* links — o da JoomPro acompanha o fornecedor escolhido */
    var lw = document.createElement("div");
    lw.className = "card__links";

    /* Hoje `venda.url` não é gravado pelo montar-data.js e esta caixa nasce
       vazia nos 17 cards — vazia, mas ainda ocupando o margin-top de 14px.
       Ela só entra no card quando tiver o que mostrar. */
    if (a.venda.url) {
      var linkMeli = document.createElement("a");
      linkMeli.href = a.venda.url;
      linkMeli.target = "_blank";
      linkMeli.rel = "noopener noreferrer";
      linkMeli.textContent = "Ver no Mercado Livre ↗";
      lw.appendChild(linkMeli);
    }

    if (lw.children.length) body.appendChild(lw);

    /* só agora: preenche tudo com o fornecedor mais barato */
    if (fornecedores.length) pick(0);

    card.appendChild(body);
    return card;
  }

  /* copia sem bloquear a abertura do link.
     alvo: elemento cujo texto vira confirmação (opcional)
     aoCopiar: callback alternativo de confirmação (opcional) */
  function copiar(texto, alvo, aoCopiar) {
    var confirma = function () {
      if (aoCopiar) return aoCopiar();
      if (!alvo) return;
      var antes = alvo.textContent;
      alvo.textContent = "Variante copiada — use Ctrl+F lá ↗";
      setTimeout(function () { alvo.textContent = antes; }, 2600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(confirma, reserva);
    } else {
      reserva();
    }
    function reserva() {
      var ta = document.createElement("textarea");
      ta.value = texto;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); confirma(); } catch (e) { /* silencioso */ }
      document.body.removeChild(ta);
    }
  }

  /* ── O PAR DE FOTOS: anúncio × fornecedor ──
     Um componente, quatro implementações — nos escolhíveis do card, nos
     descartados, na tabela do histórico e no painel de conferência. Elas já
     tinham divergido: só uma trazia o `title` explicando qual foto é qual, e
     duas mandavam `alt=""` (invisível para leitor de tela). Pior que a
     divergência é o custo de manter: corrigir o veredito dos candidatos, mais
     cedo nesta sessão, exigiu editar o MESMO trecho em três lugares.

     Quem chama passa as duas URLs; o resto — placeholder, lazy, texto
     alternativo, o "×" no meio — mora aqui. */
  /* SESSENTA E DOIS PIXELS PARA DECIDIR SE É O MESMO PRODUTO.
     É esse o tamanho das miniaturas no card, e a tela pede exatamente essa
     decisão: à esquerda o anúncio, à direita o fornecedor, e a pergunta "é a
     mesma peça?". Um auditor tentou responder em 27/08/2026, errou um card
     nesse tamanho, viu as fotos grandes e mudou o veredito — e escreveu a
     frase que resume: "do jeito que está, o card não permite fazer a
     conferência que ele mesmo pede".

     A lupa não muda dado nenhum: mostra as duas imagens que já estão ali, no
     tamanho em que dá para olhar. Fecha no clique, no Esc ou no fundo. */
  function abrirLupa(urlML, urlForn, dono) {
    var fundo = document.createElement("div");
    fundo.className = "lupa";
    fundo.setAttribute("role", "dialog");
    fundo.setAttribute("aria-label", "As duas fotos, lado a lado");

    function lado(url, rotulo) {
      var box = document.createElement("figure");
      box.className = "lupa__lado";
      var im = document.createElement("img");
      im.className = "lupa__img";
      im.src = url || placeholder();
      im.alt = rotulo;
      im.addEventListener("error", function () { im.src = placeholder(); });
      var cap = document.createElement("figcaption");
      cap.className = "lupa__cap";
      cap.textContent = rotulo;
      box.appendChild(im);
      box.appendChild(cap);
      return box;
    }

    var fotos = document.createElement("div");
    fotos.className = "lupa__fotos";
    fotos.appendChild(lado(urlML, "o anúncio no Mercado Livre"));
    /* A FOTO DO FORNECEDOR TEM 100 PIXELS — é o que a JoomPro serve, medido
       em 28/08/2026: pedir qualquer outro tamanho no CDN dela devolve 404.
       Sem forçar o mesmo box, o anúncio ocupava a tela e o fornecedor ficava
       num quadradinho ao lado, e quem testou resumiu: "eu já sei como é meu
       anúncio; preciso ver o do fornecedor". Ampliada ela fica granulada —
       e granulada e comparável é melhor que nítida e minúscula. */
    var dele = lado(urlForn, "o fornecedor na JoomPro");
    dele.classList.add("lupa__lado--pequena");
    var nota = document.createElement("p");
    nota.className = "lupa__nota";
    nota.textContent = "ampliada — é o tamanho que a JoomPro publica";
    dele.appendChild(nota);
    fotos.appendChild(dele);
    fundo.appendChild(fotos);

    function fechar() {
      if (fundo.parentNode) fundo.parentNode.removeChild(fundo);
      document.removeEventListener("keydown", naTecla);
    }
    function naTecla(e) { if (e.key === "Escape") fechar(); }

    /* ── O VEREDITO DE UMA PESSOA ──
       A tela dizia "o que falta é alguém confirmar que o fornecedor é a mesma
       peça", e esse alguém só podia ser a IA. Quem testou em 28/08/2026 estava
       olhando estas duas fotos, reconhecendo a peça, e escreveu: "não existe
       botão para EU confirmar".

       Aqui é o único lugar da tela onde as duas fotos aparecem no tamanho de
       decidir — então é aqui que a decisão cabe. O veredito grava no mesmo
       campo que a esteira usa, e vale para o portão de identidade igual: quem
       conhece o produto sabe mais que o modelo, e responde de graça e na hora.

       Só aparece quando se sabe DE QUEM é o par. Na tabela do Histórico, por
       exemplo, o par vem serializado sem dono e a lupa fica só para olhar. */
    if (dono && dono.produto && dono.fornecedor) {
      var acao = document.createElement("div");
      acao.className = "lupa__acao";
      var pergunta = document.createElement("p");
      pergunta.className = "lupa__pergunta";
      pergunta.textContent = "É a mesma peça?";
      acao.appendChild(pergunta);

      var recado = document.createElement("p");
      recado.className = "lupa__recado";

      function julgar(mesma, botao) {
        botao.disabled = true;
        recado.textContent = "gravando…";
        fetch("/api/identidade", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: dono.produto, url: dono.fornecedor, mesma: mesma })
        })
          .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, corpo: j }; }); })
          .then(function (r) {
            if (!r.ok) throw new Error(r.corpo.erro || "não deu para gravar");
            recado.className = "lupa__recado lupa__recado--ok";
            recado.textContent = mesma
              ? "Confirmado por você. Os cards mudam quando você aplicar, na aba Regras da busca."
              : "Marcado como outra peça. Os cards mudam quando você aplicar, na aba Regras da busca.";
          })
          .catch(function (e) {
            botao.disabled = false;
            recado.className = "lupa__recado lupa__recado--erro";
            recado.textContent = "não gravei: " + porqueFalhou(e);
          });
      }

      [["Sim, é a mesma peça", true], ["Não, é outra coisa", false]].forEach(function (par) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "btn " + (par[1] ? "btn--go" : "btn--ghost");
        b.textContent = par[0];
        b.addEventListener("click", function (e) {
          e.stopPropagation();
          julgar(par[1], b);
        });
        acao.appendChild(b);
      });
      acao.appendChild(recado);
      /* o clique dentro da caixa de ação não pode fechar a lupa por baixo */
      acao.addEventListener("click", function (e) { e.stopPropagation(); });
      fundo.appendChild(acao);
    }

    fundo.addEventListener("click", fechar);
    document.addEventListener("keydown", naTecla);
    document.body.appendChild(fundo);
  }


  /* O ÚNICO OUVINTE DO PAR DE FOTOS, no documento.
     Ver o comentário no `parDeFotosEl`: a tabela do Histórico serializa o
     elemento para HTML e perde qualquer listener preso nele. Aqui o clique é
     capturado uma vez, e as duas URLs saem das próprias imagens — o que
     funciona tanto no par montado em DOM quanto no que veio de string.

     `capture: true` porque o par mora dentro do botão que escolhe o
     fornecedor: sem interceptar antes, ampliar a foto também trocaria a
     escolha do card. */
  document.addEventListener("click", function (e) {
    var par = e.target && e.target.closest && e.target.closest(".supp__par--clicavel");
    if (!par) return;
    var imgs = par.querySelectorAll("img");
    if (!imgs.length) return;
    e.stopPropagation();
    e.preventDefault();
    abrirLupa(imgs[0] && imgs[0].src, imgs[1] && imgs[1].src,
      { produto: par.dataset.produto, fornecedor: par.dataset.fornecedor });
  }, true);

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var par = document.activeElement;
    if (!par || !par.classList || !par.classList.contains("supp__par--clicavel")) return;
    var imgs = par.querySelectorAll("img");
    if (!imgs.length) return;
    e.preventDefault();
    abrirLupa(imgs[0] && imgs[0].src, imgs[1] && imgs[1].src,
      { produto: par.dataset.produto, fornecedor: par.dataset.fornecedor });
  });
  function parDeFotosEl(urlML, urlForn, opcoes) {
    opcoes = opcoes || {};
    var par = document.createElement("span");
    par.className = "supp__par supp__par--clicavel";
    par.title = (opcoes.enviada ? "a foto que você enviou" : "anúncio no Mercado Livre") +
      " × fornecedor na JoomPro — clique para ver grande";
    par.setAttribute("role", "button");
    par.setAttribute("tabindex", "0");
    /* de quem é este par — a lupa precisa disso para oferecer o veredito, e
       o dataset atravessa a serialização em HTML que a tabela do Histórico
       faz, ao contrário de qualquer coisa presa em closure */
    if (opcoes.produtoId) par.dataset.produto = opcoes.produtoId;
    if (opcoes.fornecedorUrl) par.dataset.fornecedor = opcoes.fornecedorUrl;
    /* O CLIQUE NÃO PODE MORAR NO ELEMENTO — ele nem sempre sobrevive.
       A tabela do Histórico monta a mesma peça e a serializa para HTML
       (`parDeFotos` devolve string): a serialização carrega classe, title e
       role, e DESCARTA o listener. Resultado: um par com cursor de lupa, com
       role="button", que não abre nada — pior do que não parecer clicável.

       Por isso quem escuta é o documento, uma vez só, lendo as duas URLs das
       próprias imagens. Funciona igual nos dois caminhos e não depende de
       nenhum deles lembrar de religar o clique. */

    function foto(url, classe, alt) {
      if (!url && !opcoes.vazioVisivel) {
        var oco = document.createElement("span");
        oco.className = "supp__pic " + classe + " supp__pic--vazia";
        oco.setAttribute("aria-hidden", "true");
        return oco;
      }
      var im = document.createElement("img");
      im.className = "supp__pic " + classe;
      im.src = url || placeholder();
      im.alt = alt;
      im.loading = "lazy";
      im.addEventListener("error", function () { im.src = placeholder(); });
      return im;
    }

    var seta = document.createElement("span");
    seta.className = "supp__vs";
    seta.textContent = "×";
    seta.setAttribute("aria-hidden", "true");

    par.appendChild(foto(urlML, "supp__pic--ml",
      opcoes.enviada ? "A foto que você enviou para esta busca" : "Foto do anúncio no Mercado Livre"));
    par.appendChild(seta);
    par.appendChild(foto(urlForn, "supp__pic--forn", "Foto do produto deste fornecedor na JoomPro"));
    return par;
  }

  /* ── AS COLUNAS DE ✓/✗ DA FICHA ──
     Mesma célula em três lugares: escolhíveis, descartados e painel de
     conferência. Foi este bloco que, ao ganhar o estado "não conferido", teve
     de ser corrigido três vezes na mesma tarde — e bastava esquecer um para o
     painel voltar a afirmar "cumpre" sobre candidato que ninguém julgou.

     A REGRA QUE ELE CARREGA: sem julgamento não existe "cumpre". O ✓ saía por
     eliminação (não falhou, não está em dúvida, logo passa), e com isso um
     candidato cuja imagem nem baixou aparecia com a linha inteira de ✓ verdes,
     podendo ser o fornecedor escolhido. Medição ausente vira traço, nunca
     afirmação. */
  function celulaExigencia(nome, veredito) {
    var julgado = !!veredito && (veredito.falhou || veredito.duvida || veredito.cumpre);
    var falhou = julgado && (veredito.falhou || []).indexOf(nome) >= 0;
    var duvida = julgado && (veredito.duvida || []).indexOf(nome) >= 0;

    var estado = !julgado ? "sem" : falhou ? "nao" : duvida ? "duvida" : "ok";
    var marca  = { sem: "Não conferido", nao: "✗", duvida: "?", ok: "✓" }[estado];
    var porque = {
      sem: ": não foi conferido",
      nao: ": não cumpre",
      duvida: ": a foto não mostra",
      ok: ": cumpre"
    }[estado];

    var c = cell("supp__req supp__req--" + estado, marca);
    c.title = nome + porque;
    /* no celular o cabeçalho das exigências some (quebrava no meio da palavra:
       "Elé-trica rota-tiva") e cada marca leva o nome ao lado — styles.css */
    c.setAttribute("data-exigencia", nome);
    return c;
  }

  function cell(cls, text) {
    var s = document.createElement("span");
    s.className = cls;
    s.textContent = text;
    return s;
  }

  /* ─────────  gráficos de demanda: visitas × avaliações  ─────────
     Duas medidas de escala diferente = dois gráficos lado a lado,
     nunca eixo duplo. Visitas (medida contínua) viram linha+área;
     avaliações (contagem por mês) viram colunas. */

  var GRAF_ALT = 108, GRAF_CIMA = 16, GRAF_BAIXO = 20;
  var desenhos = []; /* redesenho no resize: os SVGs têm largura real */

  var TIP = null;
  function tipMostrar(html, x, y) {
    if (!TIP) {
      TIP = document.createElement("div");
      TIP.className = "grafico-tip";
      TIP.setAttribute("aria-hidden", "true");
      document.body.appendChild(TIP);
    }
    TIP.innerHTML = html;
    TIP.style.display = "block";
    var w = TIP.offsetWidth;
    TIP.style.left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8) + "px";
    TIP.style.top = (y - TIP.offsetHeight - 14) + "px";
  }
  function tipEsconder() { if (TIP) TIP.style.display = "none"; }

  function svgEl(nome, attrs) {
    var e = document.createElementNS("http://www.w3.org/2000/svg", nome);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }

  /* teto "redondo" pro eixo: 1 · 2 · 5 × 10^k */
  function tetoLimpo(max) {
    if (max <= 0) return 1;
    var pot = Math.pow(10, Math.floor(Math.log(max) / Math.LN10));
    var base = max / pot;
    return (base <= 1 ? 1 : base <= 2 ? 2 : base <= 5 ? 5 : 10) * pot;
  }

  var MESES = ["jan", "fev", "mar", "abr", "mai", "jun",
    "jul", "ago", "set", "out", "nov", "dez"];
  function mesCurto(iso) { /* "2026-03" → "mar/26" */
    /* QUEBRAVA A PÁGINA INTEIRA POR UM DADO TORTO.
       `iso.split` estoura quando o mês vem null, número ou fora do formato —
       e o erro derruba `desenharAvaliacoes` sem nada na tela: o gráfico
       simplesmente não vem, e no lugar fica "sem histórico por mês nesta
       fonte", que culpa a fonte por um defeito nosso. Um usuário novo achou
       isto no console em 27/08, repetido a cada repintura dos cards. */
    var s = String(iso == null ? "" : iso);
    var p = s.split("-");
    var m = MESES[parseInt(p[1], 10) - 1];
    if (!m || p.length < 2) return s || "—";
    return m + "/" + p[0].slice(2);
  }
  function diaCurto(inicioIso, i) { /* início + i dias → "12/06" */
    var d = new Date(new Date(inicioIso + "T00:00:00Z").getTime() + i * 86400000);
    return String(d.getUTCDate()).padStart(2, "0") + "/" +
      String(d.getUTCMonth() + 1).padStart(2, "0");
  }

  /* esqueleto comum: grade hairline no teto, linha de base e tiques */
  function grafBase(svg, larg, teto) {
    svg.appendChild(svgEl("line", { x1: 0, y1: GRAF_CIMA, x2: larg, y2: GRAF_CIMA, "class": "g-grade" }));
    svg.appendChild(svgEl("line", { x1: 0, y1: GRAF_ALT - GRAF_BAIXO, x2: larg, y2: GRAF_ALT - GRAF_BAIXO, "class": "g-grade" }));
    var tq = svgEl("text", { x: larg, y: GRAF_CIMA - 4, "class": "g-tique", "text-anchor": "end" });
    tq.textContent = int(teto);
    svg.appendChild(tq);
  }
  function grafTiqueX(svg, texto, x, ancora) {
    var t = svgEl("text", { x: x, y: GRAF_ALT - 6, "class": "g-tique", "text-anchor": ancora });
    t.textContent = texto;
    svg.appendChild(t);
  }

  function desenharVisitas(svg, d) {
    var larg = svg.parentNode.clientWidth - 24; /* padding do painel */
    if (larg < 80) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute("width", larg);
    svg.setAttribute("height", GRAF_ALT);
    svg.setAttribute("viewBox", "0 0 " + larg + " " + GRAF_ALT);

    var serie = d.visitasPorDia;
    var n = serie.length;
    var teto = tetoLimpo(Math.max.apply(null, serie));
    var base = GRAF_ALT - GRAF_BAIXO;
    var plotH = base - GRAF_CIMA;
    grafBase(svg, larg, teto);
    grafTiqueX(svg, diaCurto(d.inicio, 0), 0, "start");
    grafTiqueX(svg, diaCurto(d.inicio, n - 1), larg, "end");

    function px(i) { return n > 1 ? (i / (n - 1)) * larg : 0; }
    function py(v) { return base - (v / teto) * plotH; }

    var caminho = "";
    for (var i = 0; i < n; i++) {
      caminho += (i ? "L" : "M") + px(i).toFixed(1) + "," + py(serie[i]).toFixed(1);
    }
    svg.appendChild(svgEl("path", {
      d: caminho + "L" + larg + "," + base + "L0," + base + "Z", "class": "g-area"
    }));
    svg.appendChild(svgEl("path", { d: caminho, "class": "g-linha" }));

    /* camada de hover: mira + ponto + tooltip */
    var mira = svgEl("line", { y1: GRAF_CIMA, y2: base, "class": "g-mira", style: "display:none" });
    var ponto = svgEl("circle", { r: 4, "class": "g-ponto", style: "display:none" });
    svg.appendChild(mira);
    svg.appendChild(ponto);
    var alvo = svgEl("rect", { x: 0, y: 0, width: larg, height: GRAF_ALT, fill: "transparent" });
    alvo.addEventListener("mousemove", function (ev) {
      var r = svg.getBoundingClientRect();
      var i2 = Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - r.left) / r.width) * (n - 1))));
      mira.setAttribute("x1", px(i2)); mira.setAttribute("x2", px(i2));
      mira.style.display = "";
      ponto.setAttribute("cx", px(i2)); ponto.setAttribute("cy", py(serie[i2]));
      ponto.style.display = "";
      tipMostrar("<b>" + int(serie[i2]) + "</b> " +
        (serie[i2] === 1 ? "visita" : "visitas") + " · " + diaCurto(d.inicio, i2),
        ev.clientX, r.top + GRAF_CIMA);
    });
    alvo.addEventListener("mouseleave", function () {
      mira.style.display = "none"; ponto.style.display = "none"; tipEsconder();
    });
    svg.appendChild(alvo);
  }

  function desenharAvaliacoes(svg, meses) {
    var larg = svg.parentNode.clientWidth - 24;
    if (larg < 80) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    svg.setAttribute("width", larg);
    svg.setAttribute("height", GRAF_ALT);
    svg.setAttribute("viewBox", "0 0 " + larg + " " + GRAF_ALT);

    var n = meses.length;
    var maxV = 0, iMax = 0;
    meses.forEach(function (par, i) { if (par[1] > maxV) { maxV = par[1]; iMax = i; } });
    var teto = tetoLimpo(maxV);
    var base = GRAF_ALT - GRAF_BAIXO;
    var plotH = base - GRAF_CIMA;
    grafBase(svg, larg, teto);
    grafTiqueX(svg, mesCurto(meses[0][0]), 0, "start");
    grafTiqueX(svg, mesCurto(meses[n - 1][0]), larg, "end");

    var slot = larg / n;
    var bw = Math.max(3, Math.min(24, slot - 2)); /* ≤24px + gap de 2px */
    for (var i = 0; i < n; i++) {
      var v = meses[i][1];
      var x = i * slot + (slot - bw) / 2;
      if (v > 0) {
        var h = Math.max(2, (v / teto) * plotH);
        var y = base - h;
        var r = Math.min(4, bw / 2, h); /* topo redondo, base reta */
        svg.appendChild(svgEl("path", {
          "class": "g-barra",
          d: "M" + x + "," + base + "V" + (y + r) +
            "Q" + x + "," + y + " " + (x + r) + "," + y +
            "H" + (x + bw - r) +
            "Q" + (x + bw) + "," + y + " " + (x + bw) + "," + (y + r) +
            "V" + base + "Z"
        }));
        if (i === iMax) { /* rótulo direto SÓ no pico — o resto é tooltip */
          var rot = svgEl("text", {
            x: Math.min(Math.max(x + bw / 2, 12), larg - 12),
            y: y - 4, "class": "g-rotulo", "text-anchor": "middle"
          });
          rot.textContent = int(v);
          svg.appendChild(rot);
        }
      }
      /* alvo de hover maior que a marca: o slot inteiro */
      (function (par, xi) {
        var alvo = svgEl("rect", {
          x: xi, y: 0, width: slot, height: GRAF_ALT, fill: "transparent"
        });
        alvo.addEventListener("mousemove", function (ev) {
          var r2 = svg.getBoundingClientRect();
          tipMostrar("<b>" + int(par[1]) + "</b> " +
            (par[1] === 1 ? "avaliação" : "avaliações") + " · " + mesCurto(par[0]),
            ev.clientX, r2.top + GRAF_CIMA);
        });
        alvo.addEventListener("mouseleave", tipEsconder);
        svg.appendChild(alvo);
      })(meses[i], i * slot);
    }
  }

  function painelGrafico(rotulo, valorHtml, nota) {
    var p = document.createElement("div");
    p.className = "demanda__painel";
    var r = document.createElement("p");
    r.className = "demanda__rotulo";
    r.textContent = rotulo;
    p.appendChild(r);
    var v = document.createElement("p");
    v.className = "demanda__valor";
    v.innerHTML = valorHtml;
    p.appendChild(v);
    var svg = svgEl("svg", { "class": "demanda__svg" });
    p.appendChild(svg);
    if (nota) {
      var nt = document.createElement("p");
      nt.className = "demanda__nota";
      nt.textContent = nota;
      p.appendChild(nt);
    }
    p._svg = svg;
    return p;
  }

  /* últimos 12 meses com dado dentro; se a janela recente estiver
     vazia mas houver histórico, mostra os 12 últimos meses COM dado */
  function mesesParaGrafico(porMes) {
    var mapa = {};
    porMes.forEach(function (par) { mapa[par[0]] = par[1]; });
    var agora = new Date();
    var meses = [];
    var temDado = false;
    for (var i = 11; i >= 0; i--) {
      var chave = new Date(Date.UTC(agora.getFullYear(), agora.getMonth() - i, 1))
        .toISOString().slice(0, 7);
      var v = mapa[chave] || 0;
      if (v > 0) temDado = true;
      meses.push([chave, v]);
    }
    if (temDado) return meses;
    return porMes.slice(-12);
  }

  /* O  mora em venda, não em venda.demanda — e é ele que decide o
     corte. Entra como segundo argumento em vez de o bloco receber a venda
     inteira: o resto desta função só conhece a demanda, e ampliar o que ela
     enxerga é convidar a próxima confusão entre as duas janelas. */
  function blocoDemanda(d, visitas30d, historico) {
    d = Object.assign({}, d);
    var v = metricaDemanda(d, "visitas", visitas30d, historico);
    var av = metricaDemanda(d, "avaliacoes", d.avaliacoesTotal, historico);
    var wrap = document.createElement("div");
    wrap.className = "demanda";
    wrap.appendChild(cell("supp__cap", historico ? "Demanda arquivada" : "Demanda e cobertura"));
    [ [v, "Visitas"], [av, "Avaliações"] ].forEach(function (item) {
      var nota = cell("demanda__estado demanda__estado--" + item[0].estado, textoMetrica(item[0], item[1]));
      nota.setAttribute("role", "status");
      wrap.appendChild(nota);
    });
    if (v.estado !== "medida" || d.aprovacao === "pendente") {
      wrap.appendChild(cell("demanda__nota", "A margem não comprova demanda. Valide o interesse pelo produto antes de decidir a compra."));
    }
    var grade = document.createElement("div");
    grade.className = "demanda__grade";
    wrap.appendChild(grade);
    if ((v.estado === "medida" || v.estado === "parcial") && num(v.valor)) {
      var pv = painelGrafico("Visitas por dia", int(Math.round(v.valor / 30)) + "/dia <span>" +
        int(v.valor) + " nos últimos 30 dias" + (v.estado === "parcial" ? " · soma conhecida" : " · medido") + "</span>", null);
      grade.appendChild(pv);
      if (d.visitasPorDia && d.visitasPorDia.length) {
        var dv = function () { desenharVisitas(pv._svg, d); };
        desenhos.push(dv); requestAnimationFrame(dv);
      } else { pv._svg.remove(); }
    }
    if ((av.estado === "medida" || av.estado === "parcial") && num(av.valor)) {
      var pa = painelGrafico("Avaliações", int(av.valor) + " <span>no total · média " +
        (num(d.avaliacoesMedia) ? d.avaliacoesMedia.toFixed(1).replace(".", ",") : "—") + " ★</span>", null);
      grade.appendChild(pa);
      var meses = d.avaliacoesPorMes && d.avaliacoesPorMes.length ? mesesParaGrafico(d.avaliacoesPorMes) : null;
      if (meses) {
        var da = function () { desenharAvaliacoes(pa._svg, meses); };
        desenhos.push(da); requestAnimationFrame(da);
      } else {
        pa._svg.remove();
        pa.appendChild(cell("grafico__vazio", "sem histórico por mês nesta fonte"));
      }
    }
    return wrap;
  }

  var redesenhoTimer = null;
  window.addEventListener("resize", function () {
    clearTimeout(redesenhoTimer);
    redesenhoTimer = setTimeout(function () {
      desenhos.forEach(function (f) { f(); });
    }, 150);
  });

  function leg(kind, cap, value, sub) {
    var d = document.createElement("div");
    d.className = "leg leg--" + kind;

    var c = document.createElement("p");
    c.className = "leg__cap";
    c.textContent = cap;

    var v = document.createElement("p");
    v.className = "leg__val num";
    v.textContent = value;

    d.appendChild(c);
    d.appendChild(v);

    if (sub) {
      var s = document.createElement("p");
      s.className = "leg__sub";
      s.textContent = sub;
      d.appendChild(s);
    }
    return d;
  }

  function placeholder() {
    return "data:image/svg+xml;utf8," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="92" height="92">' +
      '<rect width="92" height="92" fill="#F7F8FC"/>' +
      '<circle cx="46" cy="46" r="15" fill="none" stroke="#C9D0E0" stroke-width="2"/>' +
      '<circle cx="46" cy="46" r="24" fill="none" stroke="#E2E6F0" stroke-width="2"/>' +
      "</svg>"
    );
  }

  /* ─────────────  VISÃO GERAL — GRÁFICOS  ───────────── */

  /* Dois gráficos de barras lado a lado: demanda (visitas medidas) e
     prova social (avaliações). São medidas de escala diferente, então
     JAMAIS dividem eixo — cada uma no seu gráfico, com a MESMA ordem
     de produto para a comparação valer. A barra veste cor de dado;
     todo texto veste cor de texto. */

  var vizTip = null;

  function tipEl() {
    if (!vizTip) {
      vizTip = document.createElement("div");
      vizTip.className = "viz__tip";
      vizTip.setAttribute("aria-hidden", "true");
      document.body.appendChild(vizTip);
    }
    return vizTip;
  }

  function mostrarTip(linhas, x, y) {
    var t = tipEl();
    t.textContent = "";
    linhas.forEach(function (l, i) {
      var p = document.createElement("p");
      p.className = i === 0 ? "viz__tipval" : "viz__tipsub";
      p.textContent = l;
      t.appendChild(p);
    });
    t.style.display = "block";
    var px = Math.min(x + 14, window.innerWidth - t.offsetWidth - 8);
    var py = y - t.offsetHeight - 10;
    if (py < 8) py = y + 18;
    t.style.left = Math.max(8, px) + "px";
    t.style.top = py + "px";
  }

  function esconderTip() { if (vizTip) vizTip.style.display = "none"; }

  /* (removidos os gráficos de barras comparativas "Visitas em 30 dias" e
     "Avaliações" — a visão geral por barras saiu do painel em 22/07. As
     visitas seguem no gráfico "Visitas por dia" de cada card.) */

  /* FALHA NÃO VIRA "NENHUMA BUSCA" (LUC-411). O servidor entrega a
     demonstração quando ainda não houve busca, então JOOM_DATA ausente quer
     dizer que o data.js não chegou ou não pôde ser lido — e sem este aviso a
     tela ficava vazia, como se não houvesse busca. Some sozinho quando o data.js
     volta (recarregarDadosNoLugar repinta por aqui). */
  function avisarDadosAusentes() {
    var aviso = document.getElementById("dados-falha");
    if (aviso) aviso.hidden = typeof window.JOOM_DATA !== "undefined";
  }

  function paintResults() {
    var d = window.JOOM_DATA;
    avisarDadosAusentes();
    var resumo = document.getElementById("demanda-resumo");
    if (resumo) {
      var rd = (d || {}).resumoDemanda;
      resumo.textContent = rd ? "Demanda: " + window.Demanda.rotulo("estado", rd.estado) + " · " + rd.cobertura.medidos + "/" + rd.cobertura.total +
        " anúncios medidos · " + plural(rd.pendentes, "métrica pendente", "métricas pendentes") + ". Falta de medição não significa zero vendas." : "";
      resumo.hidden = !rd;
    }
    el.cards.textContent = "";
    esconderTip();
    if (custosFalharam || pesosFalharam) {
      var erroConta = document.createElement("p");
      erroConta.className = "prevoo prevoo--alerta";
      erroConta.textContent = [custosFalhaMensagem, pesosFalhaMensagem].filter(Boolean).join(" ") +
        " As margens estão a confirmar; confira seus custos e pesos antes de decidir.";
      el.cards.appendChild(erroConta);
    }

    /* sem custo na JoomPro o achado não ajuda a decidir importar — não entra */
    var lista = (d && d.achados ? d.achados : []).filter(function (a) {
      return a && a.venda && a.custo &&
             a.custo.fornecedores && a.custo.fornecedores.length > 0;
    });

    if (!lista.length) {
      var blank = document.createElement("div");
      blank.className = "blank";

      var titulo = document.createElement("strong");
      var corpo;

      /* sem pedido = nada foi buscado ainda (ou foi limpo) — esta seçao fica
         escondida pelo atualizarResultados nesse caso. com pedido = a busca
         RODOU e nao sobrou produto: mensagem personalizada, igual p/ os dois
         modos (no foto a consulta e vazia, por isso o sinal e o pedido). */
      if (!d || !d.pedido) {
        titulo.textContent = "Nenhuma busca ativa.";
        corpo = "Envie uma foto do produto ou uma palavra-chave acima.";
      } else if (d.falhasFornecedor && d.falhasFornecedor.length) {
        titulo.textContent = "A consulta de fornecedores ficou incompleta.";
        corpo = "Não foi possível concluir a leitura de todos os fornecedores. Veja o motivo abaixo e tente de novo. " + resumoDosCortes(d);
      } else {
        titulo.textContent = "Nenhum produto foi encontrado.";
        /* Dizer só "não passou nos filtros" transfere para o cliente o trabalho
           de adivinhar qual. O motivo já está no data.js — basta mostrar. */
        var porque = resumoDosCortes(d || {});
        corpo = porque
          ? "A busca terminou e nenhum produto passou. " + porque
          : "A busca terminou, mas nenhum produto passou nos filtros.";
      }

      if (d && d.pedido && resumoDeTitulos(d)) corpo += " " + resumoDeTitulos(d);
      blank.appendChild(titulo);
      blank.appendChild(document.createTextNode(corpo));

      /* Motivo sem saída deixa o cliente parado na mesma tela vazia, agora
         sabendo por quê — o que não é muito melhor do que não saber. Medido em
         12/08/2026 com "berloque de avião": 59 produtos achados, 56 cortados
         por demanda, painel vazio. O nicho existia e tinha custo medido; o que
         não cabia era o corte. */
      var saida = comoDestravar(d || {});
      if (saida) {
        var acao = document.createElement("p");
        acao.appendChild(document.createTextNode(saida));
        blank.appendChild(acao);
      }

      el.cards.appendChild(blank);

      /* AQUI ESTAVA O BURACO: este caminho retornava sem desenhar nada dos
         cortados, então a busca em que NADA passou era a que menos mostrava —
         justamente quando a única coisa que existe para ver é o que ficou de
         fora. */
      desenharCortados(d);

      el.meta.textContent = "";
      /* também quando não sobrou card: a busca ACONTECEU e o termo dela é
         parte da resposta — "nada passou" sem dizer nada de quê não ajuda */
      tituloDaBusca(d);
      /* O BOTÃO DA CONFERÊNCIA SUMIA JUSTAMENTE QUANDO ERA A ÚNICA SAÍDA.
         Este caminho — nenhum produto passou — é o estado normal de quem
         ligou o corte de identidade antes de conferir, e a caixa de vazio
         acabou de mandar a pessoa clicar num botão que não estava na tela.
         Ele lê os produtos da busca, não os cards publicados, então funciona
         igual com a lista vazia. */
      pintarEnriquecer(d);
      atualizarResultados();
      return;
    }

    /* NINGUÉM CONFERIU ESTES FORNECEDORES — dito uma vez, no topo.
       O painel já avisava quando a busca ia rodar incompleta; não avisava
       quando ela rodou sem conferir a identidade do fornecedor. A diferença
       importa porque a tela não muda de aparência: um card cujo fornecedor foi
       escolhido só por ser o mais barato mostra a margem no mesmo tamanho e na
       mesma cor de um conferido foto a foto.

       Faixa no topo, e não selo por linha: o badge por fornecedor foi removido
       a pedido do cliente em 22/07 e não volta aqui — isto é uma condição da
       BUSCA inteira, que é onde ela de fato se resolve (ligar o refino). */
    var naoConf = (d || {}).destaquesNaoConferidos;
    if (naoConf > 0) {
      var faixa = document.createElement("div");
      faixa.className = "prevoo prevoo--alerta";
      faixa.innerHTML =
        '<p class="prevoo__titulo">' +
        /* "23 de 40 FORNECEDORES" misturava duas contagens: 40 é o número de
           PRODUTOS, e nenhum card tem 40 fornecedores (o maior tinha 35).
           Quem auditou parou nessa frase — e ela é justamente a que precisa
           ser entendida de primeira, porque explica por que a margem mais
           bonita da tela é a menos confiável. */
        (naoConf === lista.length
          ? "Em nenhum produto alguém confirmou que o fornecedor é a peça do anúncio"
          : "Em " + naoConf + " dos " + lista.length + " produtos ninguém confirmou a IDENTIDADE do fornecedor") +
        '</p>' +
        '<p class="prevoo__lead">O fornecedor em destaque foi escolhido pelo preço, ' +
        'não por alguém ter confirmado que é o mesmo produto do anúncio — ' +
        'a margem pode ser de outra peça. A conferência por foto vem ligada no padrão para novas buscas, mas depende do Claude Code instalado e conectado. Veja as opções na aba <em>Regras da busca</em>.</p>';
      el.cards.appendChild(faixa);
    }

    var postos = [];
    lista.forEach(function (a, i) {
      var card = makeCard(a);
      card.style.animationDelay = Math.min(i * 55, 400) + "ms";
      el.cards.appendChild(card);
      postos.push({ achado: a, card: card });
    });
    var repetidos = marcarTitulosRepetidos(postos);

    desenharCortados(d);
    avisarCardAbaixoDoCorte(lista.length);

    el.meta.textContent = [resumoDosCortes(d || {}), resumoDeTitulos(d || {}),
      repetidos ? repetidos + " cards têm o mesmo título de outro card desta busca — a marca está em cada um." : ""
    ].filter(Boolean).join(" ");
    tituloDaBusca(d);
    pintarEnriquecer(d);
    atualizarResultados();
  }

  /* AS DUAS ABAS SE CONTRADIZIAM EM SILÊNCIO.
     O corte por margem é aplicado quando a esteira MONTA o painel; depois
     disso, mexer na Memória de custos recalcula o dinheiro de cada card na
     hora — mas não recalcula quem tinha direito de estar ali.

     Medido em 27/08/2026: com o imposto em 20%, um card caiu para 19,1% de
     contribuição, abaixo dos 25% que a PESSOA tinha configurado na aba ao
     lado, e continuou na tela como card, sem uma palavra. Ela estava olhando
     para uma oportunidade que as regras dela próprias já tinham reprovado.

     A saída não é sumir com o card — sumir com o que a pessoa acabou de ver
     mexer assusta mais do que informa, e o corte de verdade se aplica na
     remontagem. A saída é dizer, e oferecer o botão que aplica. */
  function avisarCardAbaixoDoCorte(quantos) {
    var caixa = document.getElementById("aviso-abaixo-do-corte");
    if (caixa) caixa.parentNode.removeChild(caixa);

    var corte = regrasCfg && isFinite(regrasCfg.minContribuicaoPct)
      ? Number(regrasCfg.minContribuicaoPct) : null;
    if (corte == null || !quantos) return;

    var abaixo = [];
    Array.prototype.forEach.call(el.cards.querySelectorAll(".card"), function (c) {
      var m = Number(c.dataset.margem);
      /* margem ausente = card sem custo conhecido; ele não foi reprovado,
         só não tem conta. Contar isso como "abaixo do corte" seria acusar. */
      if (c.dataset.margem === undefined || c.dataset.margem === "" || !isFinite(m)) return;
      if (m < corte - 0.01) abaixo.push(c);
    });
    if (!abaixo.length) return;

    var faixa = document.createElement("div");
    faixa.className = "prevoo prevoo--alerta";
    faixa.id = "aviso-abaixo-do-corte";
    var tit = document.createElement("p");
    tit.className = "prevoo__titulo";
    tit.textContent = abaixo.length === 1
      ? "1 card na tela está abaixo do seu corte de " + corte + "%"
      : abaixo.length + " cards na tela estão abaixo do seu corte de " + corte + "%";
    var lead = document.createElement("p");
    lead.className = "prevoo__lead";
    lead.appendChild(document.createTextNode(
      "Eles passaram quando a busca montou o painel; com a memória de custos de agora, não passariam. "));
    faixa.appendChild(tit);
    faixa.appendChild(lead);

    /* No painel de demonstração não há o que remontar — mesma regra da aba
       Regras da busca: o aviso vale, o botão não. */
    var demo = !window.JOOM_DATA || window.JOOM_DATA.pedido === "DEMONSTRACAO";
    if (!demo) {
      var tela = telaDaRemontagem("cards");
      var bt = document.createElement("button");
      bt.type = "button";
      bt.className = "btn btn--ghost";
      bt.textContent = tela.rotulo;
      var est = document.createElement("span");
      est.id = tela.estado;
      est.className = tela.classe;
      bt.addEventListener("click", function () { pedirTarefa("remontar", bt, telaDaRemontagem("cards")); });
      lead.appendChild(bt);
      lead.appendChild(est);
    }

    el.cards.insertBefore(faixa, el.cards.firstChild);
  }

  /* ── O QUE FICOU DE FORA ──

     O corte por demanda deixou de ser só um número em 13/08/2026, a seu
     pedido. Os outros três continuaram sendo, e havia um buraco maior: quando
     NENHUM produto passava, o `paintResults` desenhava a caixa "nenhum produto
     foi encontrado" e RETORNAVA ali — antes mesmo da barra de demanda. Ou seja,
     a busca em que menos se enxerga era justamente a que mais escondia.

     Foi o caso do bico atomizador em 26/08: 35 candidatos achados, 9 aprovados
     na conferência de identidade, custo medido a R$ 0,28 a unidade — e a tela
     dizia "nenhum produto foi encontrado. Fora do painel: 1 abaixo de 25% de
     margem". O trabalho inteiro, pago em coleta e em modelo, ficava invisível,
     e não havia como saber sequer QUAL produto era.

     Agora esta função roda nos dois caminhos — com card e sem card. O corte
     não mudou: muda o que dá para ver. */
  function desenharCortados(d) {
    desenharFalhasFornecedor(d);
    /* OS CORTADOS POR IDENTIDADE VÊM PRIMEIRO, e não é ordem alfabética: eles
       são os únicos cujo conserto é um clique, e num painel que ficou vazio
       por causa deste corte eles são a tela inteira. Os outros dois cortes
       dizem "este produto não vale a pena"; este diz "ninguém sabe se este é
       o produto" — e essa é uma pergunta que dá para responder. */
    barraDeCortados({
      lista: (d && d.semIdentidade) || [],
      classe: "card--sem-identidade",
      ver: function (n) {
        return "ver " + (n === 1 ? "o produto" : "os " + n + " produtos") +
          " sem identidade confirmada";
      },
      esconder: function (n) {
        return "esconder " + (n === 1 ? "o produto" : "os " + n) + " sem confirmação";
      },
      tarja: function (x) {
        return x.motivoIdentidade
          ? "sem confirmação · " + x.motivoIdentidade
          : "ninguém confirmou que o fornecedor é a mesma peça";
      }
    });

    barraDeCortados({
      lista: (d && d.abaixoDaDemanda) || [],
      classe: "card--pouca-visita",
      ver: function (n) {
        return "ver os " + n + " abaixo de " +
          (d && d.minVisitasDia != null ? d.minVisitasDia : "?") + " visitas/dia";
      },
      esconder: function (n) { return "esconder os " + n + " abaixo do corte"; },
      tarja: function (x) {
        return x.visitasAferidas != null
          ? "abaixo do corte · " + x.visitasAferidas + " visitas/30d (" +
            (x.visitasAferidas / 30).toFixed(1).replace(".", ",") + "/dia)"
          : "abaixo do corte de demanda";
      }
    });

    barraDeCortados({
      lista: (d && d.abaixoDaMargem) || [],
      classe: "card--sem-margem",
      ver: function (n) {
        return "ver " + (n === 1 ? "o produto" : "os " + n + " produtos") + " abaixo de " +
          (d && d.minContribuicaoPct != null ? d.minContribuicaoPct : 25) + "% de margem";
      },
      esconder: function (n) {
        return "esconder " + (n === 1 ? "o produto" : "os " + n) + " abaixo da margem";
      },
      /* O QUANTO FALTOU, não só que faltou. Um produto a 24% e um a -300% são
         decisões diferentes: o primeiro é conversa sobre preço, o segundo é
         "esqueça". Sem o número os dois têm a mesma aparência na tela. */
      tarja: function (x) {
        if (x.contribuicaoAferida == null) return "sem conta possível — faltou preço ou custo";
        var falta = (d && d.minContribuicaoPct != null ? d.minContribuicaoPct : 25) - x.contribuicaoAferida;
        return "abaixo do corte · contribuição de " +
          x.contribuicaoAferida.toFixed(1).replace(".", ",") + "% (faltaram " +
          falta.toFixed(1).replace(".", ",") + " pontos)";
      }
    });

    /* SEM CONTA NÃO QUER DIZER SEM RESPOSTA.
       Estes dois não têm card: sem fornecedor não há custo, e sem custo não há
       margem para desenhar. Mas o anúncio existe, foi achado e medido — e
       "achei o produto no Mercado Livre e não achei quem forneça" é uma
       resposta de negócio, não um vazio. */
    listaSemConta({
      lista: (d && d.semFornecedor) || [],
      titulo: function (n) {
        return n === 1 ? "1 anúncio sem fornecedor na JoomPro"
                       : n + " anúncios sem fornecedor na JoomPro";
      },
      nota: "a busca por imagem não achou candidato para estes — o produto pode não estar no catálogo."
    });

    listaSemConta({
      lista: (d && d.visaoReprovou) || [],
      titulo: function (n) {
        return n === 1 ? "1 anúncio cujos candidatos a visão reprovou"
                       : n + " anúncios cujos candidatos a visão reprovou";
      },
      nota: "havia candidatos, e a comparação de fotos disse que nenhum era o mesmo produto.",
      detalhe: function (x) {
        return x.candidatosReprovados
          ? x.candidatosReprovados + " candidato" + (x.candidatosReprovados === 1 ? "" : "s") + " reprovado" + (x.candidatosReprovados === 1 ? "" : "s")
          : "";
      }
    });

    listaSemConta({
      lista: (d && d.semVariante) || [],
      titulo: function (n) {
        return n === 1 ? "1 anúncio sem opção de compra confirmada como o produto"
                       : n + " anúncios sem opção de compra confirmada como o produto";
      },
      nota: "a foto do fornecedor conferiu, mas nenhuma das opções que ele vende foi confirmada como o produto — só peça avulsa, refil, ou nome que não deixa decidir. O preço de um refil não responde pelo do produto.",
      detalhe: function (x) {
        var n = x.candidatosSemOpcao || 0;
        return n ? n + " fornecedor" + (n === 1 ? "" : "es") + " com a foto aprovada e sem opção confirmada" : "";
      }
    });

    listaSemConta({
      lista: (d && d.semMedida) || [],
      titulo: function (n) {
        return n === 1 ? "1 anúncio sem custo confirmado para sua medida"
                       : n + " anúncios sem custo confirmado para suas medidas";
      },
      nota: "as variantes lidas dos candidatos restantes não permitiram confirmar a medida do anúncio — disco de 107 mm não responde por um de 115.",
      detalhe: function (x) {
        var n = x.candidatosForaDaMedida || 0;
        return (x.medidaDoAnuncio ? "o anúncio é de " + x.medidaDoAnuncio : "") +
          (n ? (x.medidaDoAnuncio ? " · " : "") + n + " fornecedor" + (n === 1 ? "" : "es") + " sem custo utilizável para a medida" : "");
      }
    });
  }

  function desenharFalhasFornecedor(d) {
    var falhas = (d && d.falhasFornecedor) || [];
    if (!falhas.length) return;
    var caixa = document.createElement("div");
    caixa.className = "prevoo prevoo--alerta";
    caixa.id = "falhas-fornecedor";
    caixa.setAttribute("role", "status");
    var titulo = document.createElement("p");
    titulo.className = "prevoo__titulo";
    titulo.textContent = plural(falhas.length, "produto com consulta incompleta", "produtos com consulta incompleta");
    caixa.appendChild(titulo);
    falhas.forEach(function (x) {
      var linha = document.createElement("p");
      linha.className = "semconta__item";
      var motivo = x.motivo || (x.origem === "painel" ? "O painel não conseguiu ler o resultado dos fornecedores." :
        x.origem === "anuncio" ? "Não foi possível carregar uma foto do anúncio para a consulta." :
        x.estado === "parcial" ? "A JoomPro não respondeu sobre todos os candidatos." : "A JoomPro não respondeu à consulta.");
      linha.textContent = (x.nome || x.id || "Produto") + ": " + motivo +
        (x.temFornecedor ? " Os fornecedores já lidos foram preservados." : " O custo ainda não foi confirmado.");
      caixa.appendChild(linha);
    });
    var conexao = falhas.some(function (x) { return x.acao === "conectar-joompro"; });
    var foto = falhas.some(function (x) { return x.acao === "informar-foto"; });
    var ajustar = falhas.some(function (x) { return x.acao === "ajustar-busca"; });
    var botao = document.createElement("button");
    botao.type = "button";
    botao.className = "btn btn--ghost";
    botao.textContent = conexao ? "Verificar conexão da JoomPro" : foto ? "Buscar por outra foto" : ajustar ? "Ajustar a busca" : "Tentar a busca novamente";
    botao.addEventListener("click", function () {
      if (conexao) { irParaAba("conexoes"); return; }
      irParaAba("buscar");
      if (foto) {
        if (el.kw) { el.kw.value = ""; el.kw.dispatchEvent(new Event("input", { bubbles: true })); }
        if (el.drop) { el.drop.scrollIntoView({ behavior: "smooth", block: "center" }); el.drop.focus(); }
        aviso("Envie outra foto do produto e clique em Buscar. A palavra foi retirada para que a busca use a foto.");
        return;
      }
      if (d.consulta && el.kw) el.kw.value = d.consulta;
      if (el.form) el.form.scrollIntoView({ behavior: "smooth", block: "center" });
      if (el.kw) el.kw.focus();
      aviso(ajustar ? "Use uma palavra mais específica para buscar menos produtos, ou envie a foto de um produto. Repetir a mesma palavra pode deixar os mesmos produtos pendentes." : d.consulta ? "Confira a palavra e clique em Buscar para tentar de novo." : "Envie a foto e clique em Buscar para tentar de novo.");
    });
    caixa.appendChild(botao);
    el.cards.appendChild(caixa);
  }

  /* Uma barra só, servindo aos dois cortes que têm card. Duas cópias deste
     código divergiriam no primeiro ajuste feito de um lado só. */
  function barraDeCortados(cfg) {
    var ocultos = cfg.lista || [];
    if (!ocultos.length) return;

    var barra = document.createElement("div");
    barra.className = "maisdemanda";

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "linkbtn";
    btn.textContent = cfg.ver(ocultos.length);
    barra.appendChild(btn);
    el.cards.appendChild(barra);

    var aberto = false;
    btn.addEventListener("click", function () {
      if (aberto) {
        /* fechar: tira só os cards que ESTE botão criou */
        var fora = el.cards.querySelectorAll("." + cfg.classe);
        for (var k = 0; k < fora.length; k++) fora[k].remove();
        btn.textContent = cfg.ver(ocultos.length);
        aberto = false;
        return;
      }
      ocultos.forEach(function (x) {
        var c = makeCard(x);
        c.className += " " + cfg.classe;
        /* o número que explica o corte, no próprio card — sem ele o produto
           reaparece sem dizer por que estava fora */
        var tag = document.createElement("p");
        tag.className = "card__abaixo";
        tag.textContent = cfg.tarja(x);
        /* o card vem INTEIRO, como o dos publicados; a tarja compacta quando
           alguém está varrendo a lista e quer só passar o olho */
        /* clicável precisa ser alcançável: o clique já existia, o teclado não */
        tag.setAttribute("role", "button");
        tag.tabIndex = 0;
        var compactar = function () { c.classList.toggle("card--compacto"); };
        tag.addEventListener("click", compactar);
        tag.addEventListener("keydown", function (ev) {
          if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); compactar(); }
        });
        c.insertBefore(tag, c.firstChild);
        el.cards.appendChild(c);
      });
      btn.textContent = cfg.esconder(ocultos.length);
      aberto = true;
    });
  }

  /* Os que não têm conta saem em lista, não em card: um card com os campos de
     custo vazios promete um número que não existe. */
  function listaSemConta(cfg) {
    var itens = cfg.lista || [];
    if (!itens.length) return;

    var caixa = document.createElement("div");
    caixa.className = "semconta";

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "linkbtn";
    btn.textContent = "ver " + cfg.titulo(itens.length);
    caixa.appendChild(btn);
    el.cards.appendChild(caixa);

    var lista = null;
    btn.addEventListener("click", function () {
      if (lista) {
        lista.remove();
        lista = null;
        btn.textContent = "ver " + cfg.titulo(itens.length);
        return;
      }
      lista = document.createElement("div");
      lista.className = "semconta__lista";

      var nota = document.createElement("p");
      nota.className = "semconta__nota";
      nota.textContent = cfg.nota;
      lista.appendChild(nota);

      itens.forEach(function (x) {
        var linha = document.createElement("p");
        linha.className = "semconta__item";

        var nome = x.linkVenda ? document.createElement("a") : document.createElement("span");
        if (x.linkVenda) { nome.href = x.linkVenda; nome.target = "_blank"; nome.rel = "noopener"; }
        nome.textContent = x.nome || x.id || "(sem nome)";
        linha.appendChild(nome);

        var extra = [];
        if (x.venda && x.venda.preco) extra.push(brl(x.venda.preco));
        var det = cfg.detalhe ? cfg.detalhe(x) : "";
        if (det) extra.push(det);
        if (extra.length) {
          var sub = document.createElement("span");
          sub.className = "semconta__meta";
          sub.textContent = " · " + extra.join(" · ");
          linha.appendChild(sub);
        }

        /* "20 candidatos reprovados" NÃO É UMA RESPOSTA — é um número que
           obriga a acreditar. A conferência guardou a ficha do produto e o
           veredito de CADA candidato, com o que faltou em cada um, e essa tela
           já existe inteira na aba Histórico. Só não havia caminho até ela a
           partir daqui: quem via o corte não via o motivo.

           O botão reusa a classe `hist__conferir`, então o mesmo listener que
           abre a conferência do Histórico atende este clique — sem uma segunda
           cópia daquela tela. */
        if (x.id) {
          var verConf = document.createElement("button");
          verConf.type = "button";
          verConf.className = "hist__conferir semconta__conferir";
          verConf.dataset.id = x.id;
          verConf.dataset.nome = x.nome || x.id;
          verConf.textContent = "ver o veredito de cada candidato";
          linha.appendChild(document.createTextNode(" "));
          linha.appendChild(verConf);
        }

        lista.appendChild(linha);
      });
      el.cards.appendChild(lista);
      btn.textContent = "esconder " + cfg.titulo(itens.length);
    });
  }

  /* QUAL BUSCA ESTÁ NA TELA — o título dizia só "Resultados".
     O painel mostra UMA busca por vez e se repinta sozinho; sem o termo
     escrito ali, a única forma de saber o que se está olhando é lembrar do que
     foi pedido. É o mesmo buraco que já produziu o pior erro deste projeto —
     um pedido de "berloque de avião" exibindo produtos de "semi joias" sem
     nenhum sinal na tela — e que hoje me fez confundir duas rodadas seguidas
     do mesmo nicho ("berloque coracao" e "berloque separador").
     A data entra junto porque o data.js sobrevive a reinícios: um painel
     aberto de manhã continua ali à tarde, parecendo recém-rodado. */
  function tituloDaBusca(d) {
    if (!el.tituloRes) return;
    var termo = d && d.consulta;
    var quando = d && d.atualizadoEm;
    if (!termo) { el.tituloRes.textContent = "Resultados"; return; }
    el.tituloRes.textContent = "Resultados de “" + termo + "”";
    if (quando) {
      var dt = document.createElement("span");
      dt.className = "results__quando";
      dt.textContent = " · " + quando;
      el.tituloRes.appendChild(dt);
    }
  }

  /* Por que o painel encolheu.
     A esteira corta produto por margem, por demanda e por reprovação da visão, e
     grava o motivo de cada corte no data.js — mas nada lia esses campos. O
     cliente buscava, via 3 cards no lugar de 12, e não tinha como saber se o
     resto era ruim ou se algo quebrou. Pior caso conhecido: sem o visitas.js ter
     rodado, `visitas30d` vem nulo e TODO produto cai no filtro de demanda —
     painel vazio, zero explicação.
     Some quando não há corte nenhum: informação só aparece quando informa. */
  /* ── ENRIQUECER: ligar a comparação de fotos DEPOIS ──
     O refino de visão custa (~30-40 s por produto, no crédito de IA de quem
     usa), e quem o tivesse desligado só podia religá-lo ANTES: pela aba
     Regras, valendo para a próxima busca, ou com JOOM_VISAO=1 na linha de
     comando. Quem olhava uma busca pronta e queria confirmar as fotos tinha de
     refazer a busca inteira. (Este comentário dizia "vem desligado" — verdade
     até 27/08/2026, quando o padrão virou ligado. A tela continua precisando
     do caminho de religar porque a regra é da máquina de quem usa.)

     O `refinar-visao.js` sempre soube rodar sobre uma busca já feita — ele lê
     dados/resultados/, julga as fotos e remonta o painel sozinho. O que
     faltava era a tela dizer isso. */
  function estadoDaVisao(dados) {
    /* OS PRODUTOS DA BUSCA, NÃO OS CARDS PUBLICADOS.
       Ele lia só `achados` e devolvia null com a lista vazia — então o botão
       da conferência sumia exatamente no estado em que ele é a única saída:
       o painel vazio porque ninguém confirmou a identidade de ninguém. A
       pessoa lia "clique em Conferir as fotos" e o botão não estava lá.

       Quem ficou de fora por falta de confirmação é justamente quem a
       conferência resolveria, então ele entra na conta. Os cortados por
       margem e por demanda não: conferir a foto não muda o preço nem a
       demanda deles.

       A CONTA MORA NO nucleo/a-conferir.js desde 02/10/2026, e é a mesma que
       a tarefa usa para escolher os ids. Antes cada lado contava o seu: o
       botão disse "29 produtos" e a tarefa percorreu 122 fichas (T28). */
    return window.AConferir ? window.AConferir.aConferir(dados) : null;
  }

  /* O painel se repinta sozinho (o polling do andamento recarrega o data.js e
     remonta a tela). A primeira versão desta função escondia a caixa a cada
     pintura, então ela abria no clique e fechava sozinha segundos depois — o
     tipo de defeito que só aparece esperando na tela, nunca no código. O que
     a pessoa abriu fica aberto: o estado vive aqui fora. */
  var enriqAberto = false;
  var enriqVigiando = null;

  /* "ESTA BUSCA CUSTOU ~X" (corte 7, 13/11/2026). O montar-data soma o que o
     nucleo/custo-ia.js registrou, chamada por chamada, e manda a frase pronta.
     Sem chamada de IA nenhuma não há frase: a linha some (busca sem IA não
     "custou US$ 0,00", ela não usou IA). */
  function pintarCustoIA(dados) {
    var linha = document.getElementById("custo-ia");
    if (!linha) return;
    var c = dados && dados.custoIA;
    if (!c || !c.frase || dados.pedido === "DEMONSTRACAO") { linha.hidden = true; return; }
    linha.textContent = c.frase.charAt(0).toUpperCase() + c.frase.slice(1) +
      " (preço equivalente na API; na assinatura, sai do limite do plano).";
    linha.hidden = false;
  }

  function pintarEnriquecer(dados) {
    /* Sem o data.js (o pedido dele falhou no carregamento) não há dados, e
       ler `dados.pedido` derrubava a pintura inteira: a resposta de custos,
       que repinta os cards, caía no .catch e deixava o Salvar da Memória de
       custos desabilitado com os custos tendo chegado inteiros (12/11/2026). */
    dados = dados || {};
    var demoAviso = document.getElementById("demo-aviso");
    if (demoAviso) demoAviso.hidden = dados.pedido !== "DEMONSTRACAO";
    pintarCustoIA(dados);
    if (!el.enriquecer || !el.enriqCaixa) return;
    if (enriqVigiando && telaDaTarefa === TELA_ENRIQUECER) return;
    var est = estadoDaVisao(dados);

    if (!est || dados.pedido === "DEMONSTRACAO" || !capacidadeVisao || !capacidadeVisao.disponivel) {
      el.enriquecer.hidden = true;
      el.enriqCaixa.hidden = true;
      enriqAberto = false;
      return;
    }
    el.enriquecer.hidden = false;
    /* e volta a ser chamativo quando há o que conferir */
    el.enriquecer.className = "btn btn--go enriquecer__btn";
    el.enriquecer.disabled = false;

    if (!est.faltam) {
      /* NADA A CONFERIR NÃO É UMA CHAMADA PARA AGIR. Em destaque e
         desabilitado, o botão convidava o clique e não respondia — quem
         testou clicou e esperou 23 segundos sem nenhum sinal, sem saber se
         tinha gasto crédito. Sem nada a fazer, ele volta a ser discreto. */
      el.enriquecer.className = "btn btn--ghost enriquecer__btn";
      el.enriquecer.textContent = "Fotos já conferidas";
      el.enriquecer.disabled = true;
      el.enriquecer.title = "A comparação de fotos já rodou nos " + est.total +
        " produtos desta busca. O veredito de cada candidato está na aba Histórico.";
      if (!enriqVigiando) { el.enriqCaixa.hidden = true; enriqAberto = false; }
      return;
    }

    el.enriquecer.disabled = false;
    /* "Enriquecer resultados" não dizia o que fazia. O nome novo é o verbo:
       quem lê "Conferir as fotos" sabe o que vai acontecer, e o número ao
       lado diz sobre quantos. */
    el.enriquecer.textContent = est.faltam === est.total
      ? "Conferir as fotos dos " + est.total + " produtos"
      : "Conferir as fotos dos " + est.faltam + " que faltam";
    el.enriquecer.title = est.faltam + " de " + est.total +
      /* DUAS CONTAGENS DE MECANISMOS DIFERENTES, LIDAS COMO A MESMA COISA.
         Este botão conta o refino de VISÃO (compara as duas fotos); a faixa
         amarela logo abaixo conta a conferência de IDENTIDADE (mede o
         candidato contra a ficha do produto). Na tela saía "40 de 40 ainda
         não passaram" ao lado de "em 23 dos 40 ninguém confirmou", e quem
         auditou em 27/08/2026 contou as pílulas para descobrir qual valia.
         Nomear o mecanismo em cada um custa três palavras. */
      " produtos ainda não passaram pela comparação de FOTOS (o refino de visão)";

    /* enquanto a tarefa roda, quem manda na caixa é o acompanhamento */
    if (!enriqVigiando) montarCaixaEnriquecer(est);

    el.enriquecer.onclick = function () {
      enriqAberto = !enriqAberto;
      el.enriqCaixa.hidden = !enriqAberto;
      el.enriquecer.setAttribute("aria-expanded", enriqAberto ? "true" : "false");
    };
    el.enriquecer.setAttribute("aria-expanded", enriqAberto ? "true" : "false");
  }

  function montarCaixaEnriquecer(est) {
    el.enriqCaixa.innerHTML =
      '<p class="enriquecer__titulo">Conferir as fotos de ' + est.faltam +
      (est.faltam === 1 ? " produto" : " produtos") + '</p>' +
      '<p class="enriquecer__lead">A comparação olha a foto do anúncio e a de cada ' +
      'candidato e responde se é o <strong>mesmo modelo</strong>, não só a mesma ' +
      'categoria. É o que separa margem real de margem falsa — sem ela, um ear cuff ' +
      'de zircônia responde por uma argola de prata 925.</p>' +
      '<p class="enriquecer__lead">Pode levar <strong>alguns minutos por produto</strong>, ' +
      'consome o uso pago da sua conta do Claude (assinatura ou créditos de API) e roda sobre esta busca, sem refazê-la. ' +
      'O painel se atualiza sozinho quando terminar.</p>' +
      '<div class="enriquecer__acao">' +
      '<button type="button" class="btn btn--go" id="enriquecer-ir">Conferir agora</button>' +
      '<span class="enriquecer__estado" id="enriquecer-estado" role="status" aria-live="polite"></span>' +
      '</div>';
    el.enriqCaixa.hidden = !enriqAberto;

    var ir = document.getElementById("enriquecer-ir");
    /* O BOTÃO CENTRAL RODAVA O MÉTODO ANTIGO.
       O `refinar-visao` é o refino binário — aquele que reprovou 35 de 35
       candidatos onde a conferência por ficha aprovou 4, nos mesmos
       candidatos. A ficha é o caminho padrão da esteira desde então, e é
       ela que preenche a identidade que o portão exige.

       Enquanto isto foi um extra, a divergência era só uma curiosidade.
       Deixou de ser quando este botão passou a decidir se existe painel:
       quem clicava rodava o método que a esteira abandonou, e a tela em
       seguida dizia "fotos já conferidas" com a identidade ainda em branco
       — dois mecanismos, um placar cada, e a pessoa no meio. */
    if (ir) ir.addEventListener("click", function () { pedirTarefa("conferir-ficha", ir); });

    /* A caixa nasce perguntando ao servidor como terminou a última tarefa.
       Sem isto o resultado durava até a primeira repintura — e é o próprio
       "pronto" que dispara a repintura, então a mensagem de sucesso era a que
       menos aparecia. */
    mostrarUltimoEstado();
  }

  function mostrarAvisoDaBusca(estado) {
    var alvo = document.getElementById("busca-resultado-aviso");
    if (!alvo) return;
    var avisoBusca = estado && /^buscar(?:-foto)?$/.test(estado.id) && estado.aviso;
    alvo.hidden = !avisoBusca;
    alvo.textContent = avisoBusca ? estado.mensagem : "";
  }

  function mostrarUltimoEstado() {
    fetch("/api/tarefa")
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var e = j.estado;
        mostrarAvisoDaBusca(e);
        var alvo = document.getElementById("enriquecer-estado");
        if (!e || !alvo || e.id !== "conferir-ficha" || !capacidadeVisao || !capacidadeVisao.disponivel) return;
        alvo.className = "enriquecer__estado enriquecer__estado--" +
          (e.situacao === "erro" || e.aviso ? "erro" : e.situacao === "pronto" ? "ok" : "");
        alvo.textContent = e.mensagem || e.situacao;
        /* ainda rodando (outra aba pediu, ou a página recarregou no meio):
           volta a acompanhar em vez de deixar a mensagem congelada */
        if (e.situacao === "rodando" && !enriqVigiando) {
          /* pode ter sido a busca que ficou rodando; esta caixa só sabe
             acompanhar a dela, então diz de quem está falando antes. */
          telaDaTarefa = TELA_ENRIQUECER;
          var ir = document.getElementById("enriquecer-ir");
          if (ir) { ir.disabled = true; ir.textContent = "Conferindo…"; }
          acompanharTarefa(ir, "conferir-ficha");
        }
      })
      .catch(function () { /* sem estado, a caixa fica como estava */ });
  }

  /* ── PEDIR UMA TAREFA ──
     Regra 8: a tela executa. O servidor só grava o pedido — quem roda é o
     scripts/vigia.js, e é por isso que a primeira coisa que este código trata
     é o vigia não estar de pé: sem ele, o clique some no silêncio, que é
     exatamente o defeito que a regra existe para matar.

     UMA TAREFA POR VEZ, UMA TELA POR VEZ
     O vigia executa uma de cada vez, então só um lugar da página espera
     resposta em qualquer instante. `telaDaTarefa` é esse lugar: em que
     elemento escrever o recado e que rótulos o botão veste. Antes isso estava
     escrito DENTRO das funções ("enriquecer-estado", "Conferir agora"), e por
     isso só a caixa de enriquecer sabia pedir — enquanto a regra 8 vale para
     todo botão que executa. */
  var TELA_ENRIQUECER = {
    estado: "enriquecer-estado",
    classe: "enriquecer__estado",
    rotulo: "Conferir agora",
    rodando: "Conferindo…",
    denovo: "Conferir de novo"
  };
  var telaDaTarefa = TELA_ENRIQUECER;
  var tarefaPedindo = false;

  /* O QUE A TAREFA CUSTA, DITO ANTES DO CLIQUE.
     A regra 8 exige que o botão diga o preço antes — e o preço não é só
     crédito de IA: o login das conexões ABRE UMA JANELA e fica esperando a
     pessoa. Quem sabe disso é o `precisa` de nucleo/tarefas.js, e ele chega
     aqui pelo catálogo, uma vez por carga de página. Nenhuma tela reescreve
     esse texto: duas cópias divergiriam no primeiro ajuste. */
  var catalogoTarefas = {};

  function carregarCatalogoTarefas() {
    return fetch("/api/tarefa")
      .then(function (r) { return r.json(); })
      .then(function (j) {
        (j.catalogo || []).forEach(function (t) { catalogoTarefas[t.id] = t; });
      })
      .catch(function () { /* sem catálogo, o botão veste o rótulo padrão */ });
  }

  /* O rótulo do botão da busca muda com o tipo do pedido, então a tela dela se
     monta na hora — o modo vem do servidor, que é quem lê o pedido. */
  function telaDaBusca(prog) {
    var rotulo = (prog && prog.modo === "foto")
      ? "Iniciar a busca pela foto" : "Iniciar a busca";
    return {
      estado: "busca-estado", classe: "tarefa__estado",
      rotulo: rotulo, rodando: "Iniciando…", denovo: rotulo
    };
  }

  /* A tela de uma tarefa de CONEXÃO. Dois lugares desenham o mesmo botão — a
     aba Conexões e o portão de pré-voo — e cada um precisa do seu próprio par
     de ids, senão o recado do clique feito no portão vai parar no elemento da
     aba escondida, que tem o mesmo nome e aparece primeiro no documento.

     `aoTerminar` mede as conexões de novo em vez de recarregar o data.js:
     terminar aqui não muda produto nenhum, muda o estado do serviço — e é a
     remedição que apaga o botão, pinta a bolinha de verde e, quando as três
     sobem, abre o portão. Fica declarada no CORPO da função, e não dentro do
     `if` que desenha o botão, porque foi assim que o primeiro botão da busca
     nasceu quebrado.

     A repintura só acontece no fim, de propósito: enquanto a tarefa roda a
     tela fica parada, senão o botão morre embaixo do cursor levando junto o
     recado — a terceira armadilha da regra 8. */
  function telaDaConexao(prefixo, chave, idTarefa) {
    var t = catalogoTarefas[idTarefa] || {};
    var rotulo = t.titulo || "Conectar agora";
    return {
      estado: prefixo + "-estado-" + chave,
      classe: "tarefa__estado",
      rotulo: rotulo,
      rodando: "Abrindo…",
      denovo: rotulo,
      aoTerminar: function () { medirConexoes(true); }
    };
  }

  /* A tela de REMONTAR o painel. DOIS lugares a pedem: a aba Regras da busca,
     depois de salvar, e o aviso de card abaixo do corte, na aba Buscar.

     E por isso ela recebe um PREFIXO. Sem ele os dois botões criavam spans com
     o mesmo id, e o `getElementById` devolve o PRIMEIRO do documento: clicar
     na aba Regras escrevia o recado dentro do aviso da aba Buscar, escondida.
     Na tela ficava o texto do erro anterior, imóvel, enquanto o pedido era
     aceito com 200 e a tarefa rodava até o fim — o botão parecia quebrado
     justamente quando estava funcionando.

     O `telaDaConexao` já avisava disso em comentário, pela mesma razão e com
     a mesma palavra ("aparece primeiro no documento"). Escrevi o defeito
     abaixo do aviso que o descrevia. Medido em 27/08/2026, clicando.

     Não tem `aoTerminar` próprio de propósito: o padrão do pedirTarefa é
     recarregar o data.js no lugar, e é exatamente isso que se quer aqui —
     era essa recarga que a tela antes mandava a pessoa fazer na mão ("e
     recarregue a página"), depois de mandar copiar o comando. */
  function telaDaRemontagem(prefixo) {
    var rotulo = (catalogoTarefas["remontar"] || {}).titulo || "Aplicar aos cards";
    return {
      estado: (prefixo || "regras") + "-remontar-estado",
      classe: "tarefa__estado",
      rotulo: rotulo,
      rodando: "Aplicando…",
      denovo: "Aplicar de novo"
    };
  }

  /* Procura o elemento a cada recado em vez de guardá-lo: a caixa pode ser
     repintada no meio de uma tarefa longa, e um alvo guardado vira um nó
     órfão — a mensagem continua sendo escrita, fora da tela. */
  function alvoDaTarefa() { return document.getElementById(telaDaTarefa.estado); }

  function recado(texto, classe) {
    var alvo = alvoDaTarefa();
    if (!alvo) return;
    alvo.textContent = texto;
    alvo.className = telaDaTarefa.classe +
      (classe ? " " + telaDaTarefa.classe + "--" + classe : "");
  }

  function pedirTarefa(id, botao, tela) {
    if (enriqVigiando || tarefaPedindo) {
      var destino = document.getElementById((tela || TELA_ENRIQUECER).estado);
      if (destino) destino.textContent = "Já há uma tarefa em andamento. Se abriu uma janela de login, termine nela antes de continuar.";
      return;
    }
    if (/^(conferir-ficha|refinar-visao)$/.test(id) && (!capacidadeVisao || !capacidadeVisao.disponivel)) {
      var aviso = document.getElementById((tela || TELA_ENRIQUECER).estado);
      if (aviso) aviso.textContent = avisoDaVisao();
      return;
    }
    tarefaPedindo = true;
    telaDaTarefa = tela || TELA_ENRIQUECER;

    if (botao) { botao.disabled = true; botao.textContent = telaDaTarefa.rodando; }
    recado("pedindo…");

    fetch("/api/tarefa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: id })
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, corpo: j }; }); })
      .then(function (res) {
        tarefaPedindo = false;
        if (!res.ok) {
          if (botao) { botao.disabled = false; botao.textContent = telaDaTarefa.rotulo; }
          recado(res.corpo.erro || "não deu para pedir", "erro");
          return;
        }
        recado("na fila…");
        acompanharTarefa(botao, id);
      })
      .catch(function () {
        tarefaPedindo = false;
        if (botao) { botao.disabled = false; botao.textContent = telaDaTarefa.rotulo; }
        recado("o painel perdeu contato com o servidor", "erro");
      });
  }

  function acompanharTarefa(botao, id) {
    var esperas = 0;
    var inicio = Date.now();
    var login = /^conectar-/.test(id);
    if (enriqVigiando) clearInterval(enriqVigiando);
    enriqVigiando = setInterval(function () {
      fetch("/api/tarefa")
        .then(function (r) { return r.json(); })
        .then(function (j) {
          var e = j.estado && j.estado.id === id ? j.estado : null;
          var aindaPedido = !!(j.pedido && j.pedido.id === id);
          esperas++;

          /* NÃO ESPERE 40 SEGUNDOS PARA DIZER O QUE JÁ SE SABE.
             Desde 27/08/2026 o servidor responde `vigia` junto do estado: se
             ninguém está de pé para executar, a resposta vem na PRIMEIRA
             volta, com o motivo — e cada motivo tem conserto diferente.

             Antes, a tela girava 20 voltas antes de admitir que ninguém ia
             pegar. E o pior caso nem essas 20 voltas revelavam: um vigia vivo
             com o laço travado ficava para sempre em "na fila…", porque o
             pedido era consumido do disco e nunca executado. */
          var orientacaoReiniciar = 'Feche a janela preta IAnalytic (ou o Terminal no Mac/Linux) e abra novamente pelo atalho. Se abriu pelo agente, peça a ele para reiniciar o painel desta pasta. Sem agente nem janela preta, reinicie o computador.';
          var v = j.vigia;
          if (aindaPedido && v && v.dePe === false) {
            pararDeAcompanhar(botao, telaDaTarefa.rotulo);
            recado("ninguém vai pegar este pedido — " +
              (v.motivo || "não há vigia nesta máquina") +
              ". " + orientacaoReiniciar, "erro");
            return;
          }

          /* Rede de segurança para servidor de versão anterior, que não manda
             o campo `vigia`: 20 voltas (~40 s) com o pedido parado no arquivo
             continuam significando que ninguém pegou. */
          if (aindaPedido && esperas > 20) {
            pararDeAcompanhar(botao, telaDaTarefa.rotulo);
            recado("ninguém pegou o pedido — o programa que executa os botões não está rodando nesta máquina. " + orientacaoReiniciar, "erro");
            return;
          }
          if (aindaPedido) return;
          if (!e) {
            if (esperas > 20) { pararDeAcompanhar(botao, "Tentar de novo"); recado("A tarefa não começou. " + orientacaoReiniciar, "erro"); }
            return;
          }
          if (login && e.situacao === "rodando") {
            var desde = Date.parse(e.desde) || inicio;
            if (Date.now() - desde > 5 * 60000) {
              pararDeAcompanhar(botao, telaDaTarefa.rotulo);
              recado("O login passou de 5 minutos. Se a janela não abriu, feche a janela preta IAnalytic (ou o Terminal no Mac/Linux) e abra novamente pelo atalho. Se abriu, conclua o login nela e recarregue esta página.", "erro");
              return;
            }
          }
          recado(login && e.situacao === "rodando" ? "Entre com e-mail e senha na janela aberta. Ela fecha sozinha. Se não apareceu, feche a janela preta IAnalytic (ou o Terminal no Mac/Linux) e abra novamente pelo atalho." : e.mensagem || e.situacao,
            e.situacao === "erro" || e.aviso ? "erro" : e.situacao === "pronto" ? "ok" : "");

          if (e.situacao === "pronto") {
            /* O QUE FAZER COM O RESULTADO depende de quem pediu: a busca e a
               conferência mudam o data.js, uma conexão muda o estado de um
               serviço. Antes disto toda tarefa terminava recarregando o
               data.js — para um login, isso repinta os cards e deixa o cartão
               da conexão exatamente como estava, vermelho. */
            var acabou = telaDaTarefa.aoTerminar || recarregarDadosNoLugar;
            pararDeAcompanhar(botao, telaDaTarefa.denovo);
            acabou();
          } else if (e.situacao === "erro" || e.situacao === "parado") {
            pararDeAcompanhar(botao, "Tentar de novo");
            var alvo = alvoDaTarefa();
            if (alvo && e.linhas && e.linhas.length) {
              var pre = document.createElement("code");
              pre.className = "conex__cmd";
              pre.textContent = e.linhas.join("\n");
              alvo.parentNode.appendChild(pre);
            }
          }
        })
        .catch(function () {
          if (Date.now() - inicio > 40000) {
            pararDeAcompanhar(botao, "Tentar de novo");
            recado("Não foi possível acompanhar a tarefa. Confira se a janela do IAnalytic está aberta e recarregue esta página.", "erro");
          }
        });
    }, 2000);
  }

  function pararDeAcompanhar(botao, texto) {
    if (enriqVigiando) { clearInterval(enriqVigiando); enriqVigiando = null; }
    if (botao) { botao.disabled = false; botao.textContent = texto; }
  }
  function resumoDeTitulos(dados) {
    var n = dados.candidatosSemTitulo || 0;
    var texto = n ? "Não conseguimos ler o nome de " + n + (n === 1 ? " fornecedor encontrado nesta busca." : " fornecedores encontrados nesta busca.") : "";
    if (dados.arquivosDeCandidatosNaoLidos) texto += (texto ? " " : "") + "A contagem de nomes não lidos pode estar incompleta porque alguns resultados não puderam ser abertos.";
    return texto;
  }
  function resumoDosCortes(dados) {
    var partes = [];
    var semConsulta = (dados.falhasFornecedor || []).filter(function (f) { return !f.temFornecedor; }).length;
    if (semConsulta) partes.push(semConsulta + " com falha na consulta de fornecedores");
    if (dados.semCusto) {
      partes.push(dados.semCusto + " sem fornecedor na JoomPro");
    }
    if (dados.ocultadosVisaoReprovou) {
      partes.push(dados.ocultadosVisaoReprovou + " em que a foto do fornecedor não confere");
    }
    if (dados.ocultadosSemMedida) {
      partes.push(dados.ocultadosSemMedida + " sem custo confirmado para a medida do anúncio");
    }
    if (dados.ocultadosSemVariante) {
      partes.push(dados.ocultadosSemVariante + " sem opção de compra confirmada como o produto");
    }
    if (dados.ocultadosSemMargem) {
      partes.push(dados.ocultadosSemMargem + " abaixo de " + (dados.minContribuicaoPct || 25) + "% de margem");
    }
    if (dados.ocultadosPoucaVisita) {
      partes.push(dados.ocultadosPoucaVisita + " com menos de " + (dados.minVisitasDia || 10) + " visitas/dia");
    }
    if (dados.ocultadosSemIdentidade) {
      /* O CORTE MAIS IMPORTANTE VEM PRIMEIRO na frase, porque é o único que
         fala da confiança do resultado e não do tamanho dele. Os outros dizem
         "este produto não vale a pena"; este diz "ninguém sabe se este é o
         produto". */
      partes.unshift(dados.ocultadosSemIdentidade +
        " em que ninguém confirmou que o fornecedor é a mesma peça");
    }
    if (!partes.length) return "";
    return "Fora do painel: " + partes.join(" · ") + ".";
  }

  /* A saída, quando ela existe de fato.
     Só o corte por demanda é ajustável por quem está olhando a tela — ele mora
     na aba Regras. "Sem fornecedor na JoomPro" e "a foto não confere" não têm
     botão que resolva, e mandar o cliente a um lugar onde ele não pode fazer
     nada é pior que ficar calado. Por isso esta função devolve "" para eles. */
  function comoDestravar(dados) {
    /* A SAÍDA DE QUEM FICOU SEM IDENTIDADE vem antes de todas, porque é a
       única cujo conserto está a um clique — e porque um painel vazio por
       este motivo é o estado de quem acabou de ligar o corte certo, não o de
       quem fez uma busca ruim. */
    var semId = dados.ocultadosSemIdentidade || 0;
    if (semId) {
      return "Esses " + semId + " têm preço medido — o que falta é " +
        "alguém confirmar que o fornecedor achado é a mesma peça do anúncio. " +
        (capacidadeVisao && capacidadeVisao.disponivel ? "O botão “Conferir as fotos”, logo acima, faz isso nos produtos desta busca. " : avisoDaVisao() + " ") +
        "Para ver os " + semId + " sem essa confirmação, desligue “só o mesmo produto” " +
        "na aba Regras da busca — sabendo que a margem deles pode ser de outra peça.";
    }
    var n = dados.ocultadosPoucaVisita || 0;
    if (!n) return "";
    return "Esses " + n + " têm custo medido e ficaram abaixo do mínimo nas visitas medidas. " +
      "Confira os registros da busca; a margem não comprova demanda.";
  }

  /* a seçao "Resultados" só aparece quando a TELA mostra o resultado do pedido
     ATUAL — nunca durante o processando, nem exibindo o resultado de uma busca
     ANTERIOR enquanto a nova roda. Regra (vale p/ os dois modos):
       - esconde se nada rodou / foi limpo (data.js sem pedido);
       - esconde se ha um pedido ativo DIFERENTE do que esta na tela (stale — o
         que aparece e de outra busca; espera o reload trazer o novo);
       - esconde se o pedido atual ainda esta "rodando";
       - senao mostra: com card(s), ou com a mensagem de vazio se terminou em 0.
     `p` = estado do servidor (/api/progresso). Sem `p` (chamada do paintResults
     no load), decide só pelo data.js; o 1o poll ajusta em seguida.
     (hidden = display:none pela UA; .results nao tem display proprio) */
  /* O QUE A TELA PODE AFIRMAR SOBRE A BUSCA — uma decisão só, para a seção de
     resultados e a barra de andamento não dizerem coisas opostas.

     Na busca real de 01/10/2026 elas disseram: a barra virou 100% "concluída"
     por uma salvaguarda de 12 min de página aberta, enquanto os 29 cards do
     painel inicial ficavam escondidos porque o pedido seguia "rodando" — e a
     pessoa lia "terminou, nada encontrado" com a conferência trabalhando há
     40 min. Morta a conferência, a tela ficava assim para sempre.

     Agora o servidor diz, pela trava, se a conferência de identidade está
     "rodando" ou "interrompida" (p.conferencia). Nos dois casos o painel deste
     pedido já existe e APARECE — é o resultado do léxico, que o AGENTS.md
     promete na tela em ~40 s. "Concluída" só quando o servidor diz; nunca por
     tempo de página aberta. */
  /* A FRASE DO "SEM-CONFIRMAR" (LUC-511). Só fala dos cards quando o painel
     DESTE pedido existe, e só promete o prazo que a trava devolveu (o TTL se
     configura; o número não mora aqui). Pura: o testar-trava a executa. */
  function fraseSemConfirmar(conf, agora) {
    conf = conf || {};
    var n = conf.painelInicial ? Number(conf.cards) || 0 : 0;
    var vence = Number(conf.venceEm);
    var min = isFinite(vence) && vence > 0 ? Math.max(1, Math.ceil((vence - agora) / 60000)) : null;
    return "Não deu para confirmar se a conferência das fotos terminou. " +
      (n ? (n === 1 ? "1 card abaixo é" : n + " cards abaixo são") + " do painel inicial, sem a conferência. "
         : conf.painelInicial ? "O painel inicial desta busca ficou sem cards. " : "O painel desta busca não está disponível agora. ") +
      "A próxima busca confere se ela terminou antes de começar" +
      (min !== null ? "; no pior caso, a vez é liberada sozinha em até " + min + " min." : ".");
  }

  function situacaoDaBusca(p, d) {
    var rodando = !!(p && p.fase === "rodando");
    var doPedido = !!(p && p.pedido && d && d.pedido === p.pedido);
    var conf = rodando && p.conferencia ? p.conferencia.situacao || null : null;
    return {
      conferencia: conf,
      esconderCards: doPedido && rodando && !conf,
      emAndamento: rodando && conf !== "interrompida",
      concluida: !rodando
    };
  }

  function atualizarResultados(p) {
    if (!el.results) return;
    var d = window.JOOM_DATA;
    var temResultado = !!(d && d.pedido);   // uma busca produziu tela (foto ou keyword)
    var temCard = el.cards.querySelectorAll(".card").length > 0;
    var stale   = !!(p && p.pedido && d && d.pedido && p.pedido !== d.pedido);
    var rodando = situacaoDaBusca(p, d).esconderCards;
    /* apos "Limpar tudo" o data.js em memoria ainda tem o pedido (so zera no
       reload), mas ele fica DISPENSADO no localStorage — nao pode reaparecer.
       (pedidoDispensado e' declaracao hoisted no mesmo escopo → chamavel aqui) */
    var dispensado = !!(d && d.pedido && d.pedido === pedidoDispensado());
    /* Duas condições, e as duas mandam: a seção só aparece se TEM o que mostrar
       E se a aba atual é a de buscar. Sem a segunda, esta função reexibia os
       resultados por cima da navegação — bastava trocar de aba e repintar (o
       que acontece sozinho a cada /api/custos, /api/pesos ou nova busca) para
       os cards voltarem à tela em cima do Histórico. */
    temResultadoNaTela = (temResultado || temCard) && !stale && !rodando && !dispensado;
    el.results.hidden = !(temResultadoNaTela && abaAtual === "buscar");

    /* "LIMPAR TUDO" ESCONDE, NÃO APAGA — e a tela precisa dizer isso.
       O botão dispensa o pedido no localStorage e a seção de resultados some.
       Só que a busca continua inteira: o data.js segue com os produtos e a base
       tem a medição arquivada. Quem clicou sem querer — ou clicou para limpar a
       vista e depois quis conferir um número — fica diante do formulário vazio
       sem nenhum sinal de que o trabalho ainda existe, e o caminho de volta
       (aba Histórico) não é óbvio a partir daí.

       A linha só aparece nesse caso exato: dispensado, mas com resultado vivo. */
    var volta = document.getElementById("busca-dispensada");
    if (volta) {
      var podeVoltar = dispensado && (temResultado || temCard) && !stale;
      volta.hidden = !podeVoltar;
      if (podeVoltar) {
        volta.textContent = "Você limpou a busca" +
          (d.consulta ? " “" + d.consulta + "”" : "") +
          (d.achados && d.achados.length ? " (" + d.achados.length + " produtos)" : "") +
          " — ela continua no histórico. ";
        var link = document.createElement("button");
        link.type = "button";
        link.className = "linkbtn";
        link.textContent = "ver no histórico";
        link.addEventListener("click", function () { irParaAba("historico"); });
        volta.appendChild(link);
      }
    }
  }

  /* Traz o data.js NOVO e repinta os cards SEM recarregar a página — evita o
     "flash" branco do location.reload() e não reseta o office3d (os bonecos que
     caíram durante a busca continuam sentados). data.js é "window.JOOM_DATA = {…}";
     avaliado em escopo global via eval indireto. Fallback seguro p/ reload se algo
     falhar. */
  /* O anel Pulse da Etapa 1 vem de um arquivo À PARTE do data.js
     (dados/pre-analise/ultimo.json), e por isso ele tem vida própria: era
     buscado uma única vez, no load da página.

     Como o painel troca de busca SEM recarregar a página (ver abaixo), o
     `pulsePorId` da busca anterior continuava valendo — e os cards da busca
     nova nasciam com o anel de demanda da busca velha. É o mesmo erro que o
     montar-data.js corrigiu do lado do disco em 12/08/2026, medição de uma
     busca aplicada em outra, aqui do lado da tela.

     Zera ANTES do fetch, de propósito: entre pedir e receber existem alguns
     milissegundos de tela pintada, e nesse intervalo nenhum anel é melhor que
     o anel errado. É a mesma escolha do resto do projeto — na dúvida, não
     mostra. */
  function carregarPulse() {
    Object.keys(pulsePorId).forEach(function (k) { delete pulsePorId[k]; });
    return fetch("dados/pre-analise/ultimo.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (pre) {
        var achou = false;
        if (!pre || pre.pedido !== (window.JOOM_DATA || {}).pedido) return false;
        ((pre && pre.anuncios) || []).forEach(function (an) {
          if (an && !an.erro && an.pulse) { pulsePorId[an.id] = an; achou = true; }
        });
        return achou;
      })
      .catch(function () { return false; });   /* Etapa 1 não rodou — o card não muda */
  }

  function recarregarDadosNoLugar() {
    fetch("data.js", { cache: "no-store" })
      .then(function (r) { return r.text(); })
      .then(function (txt) {
        try { (0, eval)(txt); } catch (e) { location.reload(); return; }  // sem os dados, reload
        preverDemanda();
        /* antes de pintar: descola o Pulse da busca anterior */
        var pulse = carregarPulse();
        try { paintResults(); } catch (e) { /* repinta no próximo poll — NÃO recarrega (sem flash) */ }
        pulse.then(function (achou) {
          if (achou) { try { paintResults(); } catch (e) { /* idem */ } }
        });
      })
      .catch(function () { location.reload(); });   // só se nem buscar o data.js deu
  }

  /* ─────────────  ANDAMENTO  ───────────── */

  var and = {
    box:   document.getElementById("andamento"),
    pct:   document.getElementById("andamento-pct"),
    fill:  document.getElementById("barra-fill"),
    barra: document.getElementById("barra"),
    alerta: document.getElementById("andamento-alerta")
  };

  /* Quem manda é o SERVIDOR: se há pedido ativo, o andamento aparece.
     Antes o controle era um flag em sessionStorage ligado no envio —
     e sessionStorage morre com a aba. Bastava reabrir o localhost
     para o andamento sumir com a esteira rodando (19/07/2026).

     O que guardamos agora é só o oposto: qual pedido o usuário já
     dispensou no "Limpar tudo". Em localStorage, que sobrevive à aba;
     e por ID, para que o próximo pedido reapareça sozinho. */
  var CHAVE_AND = "joompulse:pedido-dispensado";

  function pedidoDispensado() {
    try { return localStorage.getItem(CHAVE_AND) || ""; }
    catch (e) { return desligarAndamento.memoria || ""; }
  }

  function ligarAndamento() {
    /* pedido novo: se havia dispensa, ela não vale mais */
    try { localStorage.removeItem(CHAVE_AND); } catch (e) { desligarAndamento.memoria = ""; }
    buscarAndamento();
  }

  function desligarAndamento() {
    var id = (and.ultimoPedido || "1");
    try { localStorage.setItem(CHAVE_AND, id); } catch (e) { desligarAndamento.memoria = id; }
    and.box.hidden = true;
  }

  /* só a porcentagem: as etapas continuam sendo registradas em
     pedidos/<id>/progresso.json, mas não vão para a tela */
  /* A FRASE DA ESPERA — o que está rodando AGORA, em português.
     Um vendedor cronometrou em 27/08/2026: 4 min 27 s do clique ao primeiro
     movimento, depois ~4 min parados em "55%". Na tela havia um número, uma
     barra e um diagrama de nove etiquetas sem legenda. Nenhum verbo. O resumo
     dele: "o painel nunca escreveu uma frase sobre o que estava rodando".

     Tudo o que falta já vinha do servidor: cada etapa tem título e detalhe. O
     tempo NA ETAPA é o que transforma a frase em informação — "há 4 minutos
     nesta etapa" é a diferença entre esperar tranquilo e achar que travou. */
  function frasePorEtapa(p, rodando, conferencia) {
    var el = document.getElementById("andamento-agora");
    if (!el) return;

    /* A CONFERÊNCIA DE IDENTIDADE NÃO É UMA DAS ETAPAS — e é a mais longa.
       Na busca de 01/10/2026 ela levou 47 min depois de todas as etapas terem
       tique, e a frase dizia "fechando o painel — os cards estão sendo
       montados" o tempo todo. Os cards já estavam montados; o que rodava era a
       comparação das fotos. */
    if (conferencia === "rodando") {
      el.textContent = "";
      el.appendChild(document.createTextNode("Agora: "));
      var fc = document.createElement("strong");
      fc.textContent = "conferindo a identidade pelas fotos";
      el.appendChild(fc);
      var desdeConf = Date.parse((p.conferencia && p.conferencia.desde) || "") ||
        Number(p.conferencia && p.conferencia.desde) || NaN;
      var minConf = isFinite(desdeConf) ? Math.round((Date.now() - desdeConf) / 60000) : null;
      var n = p.conferencia && p.conferencia.cards;
      el.appendChild(document.createTextNode(
        (minConf != null && minConf >= 1 ? " — há " + minConf + " min" : "") +
        ". " + (n ? plural(n, "card abaixo é", "cards abaixo são") + " do painel inicial (léxico); " : "") +
        "a ordem dos fornecedores pode mudar quando ela terminar."));
      el.hidden = false;
      return;
    }
    /* a busca saiu sem conseguir confirmar que a conferência das fotos
       terminou: a vez segue presa, e nada que se saiba está rodando */
    if (conferencia === "sem-confirmar") {
      el.textContent = fraseSemConfirmar(p.conferencia, Date.now());
      el.hidden = false;
      return;
    }

    var atual = null;
    for (var i = 0; i < p.etapas.length; i++) {
      var e = p.etapas[i];
      if (e.estado !== "feito" && e.estado !== "pulado") { atual = e; break; }
    }

    if (!atual) {
      /* Todas feitas. Enquanto a fase ainda for "rodando", falta o fecho —
         montar o painel — e ficar mudo aqui foi metade da queixa: a barra
         chegava a 100% com duas etapas sem tique e nada explicava a espera. */
      el.textContent = "";
      if (rodando) {
        el.appendChild(document.createTextNode("Agora: "));
        var f = document.createElement("strong");
        f.textContent = "fechando o painel";
        el.appendChild(f);
        el.appendChild(document.createTextNode(" — as etapas terminaram e os cards estão sendo montados."));
        el.hidden = false;
      } else {
        el.hidden = true;
      }
      return;
    }

    el.textContent = "";
    el.appendChild(document.createTextNode("Agora: "));
    var forte = document.createElement("strong");
    forte.textContent = atual.titulo || atual.chave || "trabalhando";
    el.appendChild(forte);
    if (atual.detalhe) el.appendChild(document.createTextNode(" — " + atual.detalhe));

    /* `atualizadoEm` é quando o progresso mudou pela última vez, ou seja,
       quando esta etapa começou. Só entra depois de meio minuto: "há 0
       minutos" não informa nada e ainda faz o texto piscar a cada volta. */
    var desde = Date.parse(p.atualizadoEm || "");
    if (isFinite(desde)) {
      var seg = Math.round((Date.now() - desde) / 1000);
      if (seg >= 30) {
        var quanto = seg < 90 ? "há cerca de um minuto"
          : "há " + Math.round(seg / 60) + " minutos";
        var s = document.createElement("span");
        s.textContent = " · " + quanto + " nesta etapa";
        el.appendChild(s);
      }
    }
    el.hidden = false;
  }

  function pintarAndamento(p) {
    /* quem sabe se há busca andando é esta resposta — e é ela que decide se o
       relógio precisa correr ou pode descansar */
    try {
      ajustarRitmo(!!(p && p.etapas && p.fase !== "concluido"));
    } catch (e) { /* antes do relógio existir: segue no ritmo inicial */ }

    /* PRIMEIRO resolve a seçao Resultados (mesmo se o pedido novo ainda nao tem
       etapas): assim, ao clicar numa busca nova, a seçao com o resultado ANTIGO
       some na hora — nao espera a esteira comecar. */
    atualizarResultados(p);

    if (!p || p.vazio || !p.etapas) { and.box.hidden = true; return; }

    and.ultimoPedido = p.pedido || "";
    if (p.pedido && p.pedido === pedidoDispensado()) { and.box.hidden = true; return; }

    /* O andamento é da aba Buscar. A navegação o escondia ao sair, mas este
       polling (2,5s) o trazia de volta sem perguntar em que aba estamos — e
       aí a barra de progresso caía no meio do Histórico, empurrando a tabela
       para baixo enquanto a pessoa lia. Quem manda sobre EXISTIR é o
       servidor; sobre APARECER, a aba.

       Só a VISIBILIDADE muda: a função segue até o fim mesmo fora da aba,
       porque é ela que recarrega os dados quando a busca conclui. Sair para o
       Histórico enquanto a esteira roda não pode custar o resultado. */
    and.box.hidden = (abaAtual !== "buscar");

    var total = p.etapas.length;
    var prontas = p.etapas.filter(function (e) {
      return e.estado === "feito" || e.estado === "pulado";
    }).length;
    /* A PRIMEIRA ETAPA NÃO É TRABALHO — É O RECIBO.
       Ela é marcada pelo próprio servidor no instante em que grava o pedido,
       antes de qualquer processo existir. Contá-la como progresso fazia a barra
       pintar 9% (1 de 11) ao lado do texto "o pedido foi registrado, mas a
       busca ainda não começou" — os dois certos, e juntos formando uma
       contradição. Quem testou em 27/08/2026 registrou exatamente esse par.

       Descontando o recibo dos dois lados da fração, a barra passa a medir o
       que a pessoa está esperando: 0% enquanto ninguém pegou o pedido, 100%
       quando a última etapa de verdade terminou. */
    var pct = total > 1
      ? Math.max(0, Math.round(((prontas - 1) / (total - 1)) * 100))
      : 0;

    /* fase (estado.json via /api/progresso): "rodando" = a pipeline (Fable
       incluso) NAO terminou → esconde os cards e a barra nao chega a 100%.
       "concluido" = terminou → recarrega sozinho se o data.js carregado for de
       OUTRO pedido (pega os cards finais, sem F5). Sem fase = legado (normal). */
    /* A SALVAGUARDA DE 12 MIN SAIU (01/10/2026). Ela soltava a barra para 100%
       quando a fase ficava "rodando" por mais de 12 min de página aberta —
       pensada para "o Fable não subiu", ela disparava também com a conferência
       viva, e a barra afirmava "concluída" com 40 min de trabalho pela frente.
       Os dois casos agora vêm do servidor (situacaoDaBusca): conferência
       rodando continua em andamento; parada, a tela diz que parou. */
    var sit = situacaoDaBusca(p, window.JOOM_DATA);
    var rodando = sit.emAndamento;

    if (!sit.concluida && pct >= 100) pct = 99;
    and.pct.textContent = pct + "%";
    and.fill.style.width = pct + "%";
    /* o aria-valuenow anda junto com a largura: atributo que não acompanha o
       desenho é pior do que atributo nenhum, porque afirma um número errado */
    if (and.barra) and.barra.setAttribute("aria-valuenow", String(Math.round(pct)));
    and.box.classList.toggle("is-completo", pct === 100 && sit.concluida);
    /* Busca terminada: a cena dos escritórios recolhe (styles.css, pela classe
       acima) e o botão que a reabre aparece. Rodando, o botão some e a cena
       volta sozinha — ninguém precisa clicar para ver a busca trabalhar. */
    var btEtapas = document.getElementById("andamento-etapas");
    if (btEtapas) {
      btEtapas.hidden = !(pct === 100 && sit.concluida);
      if (btEtapas.hidden) {
        and.box.classList.remove("is-etapas-abertas");
        btEtapas.setAttribute("aria-expanded", "false");
        btEtapas.textContent = "Ver as etapas da busca";
      }
    }
    /* A BARRA PRECISA DIZER DE QUE BUSCA ELA É, E DE QUANDO.
       Terminada, ela ficava em 100% com as dez etapas em verde, para sempre —
       e quem abrisse o painel depois encontrava um relatório pronto de algo que
       não pediu. Uma pessoa que não tinha clicado em nada leu "100%" com dez
       tiques verdes seguido de "Nenhum produto foi encontrado" e concluiu que o
       programa tentara sozinho e falhado.

       Com nome e hora, deixa de ser um estado do programa e vira o registro de
       um evento. E uma busca terminada há mais de duas horas some: barra velha
       na tela de quem acabou de chegar é ruído que se lê como notícia. O corte
       é por TEMPO e não por sessão de propósito — quem deixou o painel aberto
       durante a busca continua vendo o resultado dela. */
    var quandoBusca = Date.parse(p.recebidoEm || "");
    var terminada = sit.concluida && pct >= 100;
    if (terminada && isFinite(quandoBusca) && Date.now() - quandoBusca > 2 * 3600 * 1000) {
      and.box.hidden = true;
      return;
    }

    var tit = document.getElementById("andamento-h");
    if (tit) {
      var alvo = p.consulta ? "“" + p.consulta + "”" : (p.porFoto ? "pela foto" : null);
      var quando = isFinite(quandoBusca) ? new Date(quandoBusca) : null;
      var hora = quando
        ? (" · " + dataCurta(p.recebidoEm) + " às " +
           String(quando.getHours()).padStart(2, "0") + "h" +
           String(quando.getMinutes()).padStart(2, "0"))
        : "";
      /* presa pela dúvida: nada que se saiba roda, então não é "Buscando" */
      var semConfirmar = sit.conferencia === "sem-confirmar";
      tit.textContent = (rodando && !semConfirmar ? "Buscando " : "Busca ") + (alvo || "") + hora +
        (sit.conferencia === "interrompida" ? " · conferência interrompida" :
         semConfirmar ? " · conferência sem confirmação" : "");
    }


    frasePorEtapa(p, rodando, sit.conferencia);
    pintarAlertaAndamento(p, prontas, pct);

    /* a visibilidade da seçao Resultados ja foi resolvida por atualizarResultados(p)
       no topo. Aqui so falta: concluido e o data.js e de OUTRO pedido → recarrega
       p/ os cards FINAIS (sem F5).
       GUARD ANTI-LOOP: recarrega no MAXIMO 1x por pedido (marca em sessionStorage,
       que sobrevive ao reload). Sem isso, se o data.js nunca passar a ser p.pedido
       — ex.: apos "Limpar tudo" o data.js fica SEM pedido, mas /api/progresso ainda
       reporta o ultimo concluido — a pagina recarregaria pra sempre. Como o
       montar-data grava o data.js ANTES do estado.json=concluido, 1 reload basta. */
    var dataDeOutro = !window.JOOM_DATA || window.JOOM_DATA.pedido !== p.pedido;
    /* SÓ recarrega quando o servidor reporta "concluido" DE VERDADE — nunca na
       salvaguarda (que força rodando=false localmente sem o pedido ter acabado).
       Antes era `!rodando && p.fase`: numa busca lenta (>salvaguarda, ex.: MCP
       fora), a salvaguarda disparava um reload PREMATURO que gastava o marcador
       anti-loop, e aí o reload REAL de conclusão era bloqueado → exigia F5. */
    if (p.fase === "concluido" && dataDeOutro) {
      var CHAVE_RELOAD = "joompulse:reload-feito";
      var jaRecarregou;
      try { jaRecarregou = sessionStorage.getItem(CHAVE_RELOAD); }
      catch (e) { jaRecarregou = pintarAndamento.reloadFeito; }
      if (jaRecarregou !== p.pedido) {
        try { sessionStorage.setItem(CHAVE_RELOAD, p.pedido); }
        catch (e) { pintarAndamento.reloadFeito = p.pedido; }
        recarregarDadosNoLugar();   // re-render NO LUGAR — sem o flash do location.reload()
      }
    }
  }

  /* ── QUANDO A BARRA NÃO ANDA ──
     O painel só GRAVA o pedido; quem o executa é a esteira, por fora. Se ela
     não subir, o progresso.json fica no estado inicial e a barra para em 9%
     — indistinguível de uma busca lenta, e a esteira leva minutos de verdade.
     O resultado era ficar olhando para uma barra parada sem saber que já
     tinha acabado de não acontecer.

     Duas perguntas diferentes, dois limites:
      · nenhuma etapa além da inicial passou → a esteira NÃO COMEÇOU;
      · começou e parou de avançar → travou no meio.
     O primeiro é curto (40s: iniciar é imediato), o segundo é largo (8min:
     o refino de visão sozinho custa ~3,5min e não pode virar falso alarme). */
  var NAO_COMECOU_MS = 40 * 1000;
  var SEM_AVANCO_MS  = 8 * 60 * 1000;

  /* O QUE JÁ ESTÁ ESCRITO NO ALERTA.
     Mora fora da função porque o andamento a chama de 2 em 2 segundos, e é
     entre duas chamadas que a comparação vale. */
  var alertaEscrito = "";

  /* O QUE O /api/tarefa DISSE POR ÚLTIMO.
     O alerta de andamento é desenhado a partir do /api/progresso, que não
     sabe se há um processo executando — só sabe o que já foi gravado em
     disco. Guardar aqui a última resposta do outro lado é o que permite ao
     alerta calar a boca enquanto a busca de fato roda. */
  var ultimaTarefa = null;
  function tarefaRodando() {
    return !!(ultimaTarefa && ultimaTarefa.situacao === "rodando");
  }

  function pintarAlertaAndamento(p, prontas, pct) {
    if (!and.alerta) return;

    /* A ESTEIRA NÃO BUSCA. Ela roda sobre a fila que já está em dados/fila/ —
       mandar rodá-la para um pedido novo reprocessa a busca anterior e publica
       os produtos dela sob a palavra nova, calada. Quem monta a fila é o
       buscar.js (palavra) ou o modo-foto.js (foto), e os dois terminam
       chamando a esteira. O modo vem do servidor, que é quem lê o pedido.json.

       MORA AQUI, no corpo da função, e não dentro do `if` que a usa: declarada
       dentro de um bloco, ela só existe quando AQUELE bloco roda. O botão vive
       em outro caminho desta mesma função, e o clique quebrava com
       "idDaBusca is not defined" — sem nada na tela, que é o defeito exato que
       a regra 8 existe para matar. */
    function idDaBusca(prog) {
      return prog && prog.modo === "foto" ? "buscar-foto" : "buscar";
    }

    /* REESCREVER SÓ QUANDO O TEXTO MUDA.
       O andamento chama isto a cada 2 s, e antes cada volta refazia o
       innerHTML inteiro. Com um <code> para copiar isso não custava nada; com
       um BOTÃO custa tudo: o elemento morria e renascia embaixo do cursor,
       levando junto o listener, o "Iniciando…" e o recado do vigia. Quem
       clicava via a tela voltar ao estado anterior meio segundo depois.

       Comparar o html GERADO com o último gerado resolve na raiz: enquanto a
       situação é a mesma, o DOM fica de pé e o acompanhamento escreve nele em
       paz; quando ela muda de verdade, o alerta muda junto. */
    function escreverAlerta(html) {
      and.alerta.hidden = false;
      and.alerta.className = "andamento__alerta andamento__alerta--parado";
      if (alertaEscrito === html) return false;
      alertaEscrito = html;
      and.alerta.innerHTML = html;
      return true;
    }

    function calado() {
      and.alerta.hidden = true;
      if (alertaEscrito === "") return;
      alertaEscrito = "";
      and.alerta.innerHTML = "";
    }

    if (p.fase === "concluido" || pct >= 100) return calado();

    /* Com a conferência de identidade TRABALHANDO (o dono dela bate na trava),
       "a busca não avança… recomeçar não perde o trabalho" é falso nas duas
       metades: ela avança, e recomeçar atropelaria a conferência. Parada, a
       tela diz que parou e o que ficou — em vez do mesmo alarme de sempre. */
    if (p.fase === "rodando" && p.conferencia && p.conferencia.situacao === "rodando") return calado();
    /* presa pela dúvida: a frase do andamento já diz o que houve; o alarme
       "não avança… recomeçar" a desmentiria ao lado (LUC-511) */
    if (p.fase === "rodando" && p.conferencia && p.conferencia.situacao === "sem-confirmar") return calado();
    if (p.fase === "rodando" && p.conferencia && p.conferencia.situacao === "interrompida") {
      var nCards = p.conferencia.cards || 0;
      /* o botão só é oferecido se estiver na tela: ele aparece quando ainda
         há produto sem veredito, e prometer um botão ausente é outra afirmação
         sem medida */
      var temBotao = !!(el.enriquecer && !el.enriquecer.hidden);
      escreverAlerta(
        "<strong>A conferência das fotos parou antes de terminar</strong> — o processo dela não está mais rodando. " +
        (nCards
          ? plural(nCards, "card abaixo é", "cards abaixo são") + " do painel inicial (léxico), sem a conferência de identidade."
          : "O painel inicial (léxico) ficou sem cards.") +
        (temBotao
          ? '<span class="andamento__alerta-sub">O botão “Conferir as fotos”, acima dos cards, refaz a parte que faltou.</span>'
          : ""));
      return;
    }

    var mexeu = Date.parse(p.atualizadoEm || "");
    if (!mexeu) return calado();
    var parado = Date.now() - mexeu;

    /* "não começou" e "começou e caiu" são situações diferentes e pedem coisas
       diferentes de quem lê. O esteira.js grava fase="rodando" na PRIMEIRA
       linha, antes do primeiro passo: se a fase é "rodando" e mesmo assim
       nenhuma etapa avançou, alguém iniciou a busca e ela morreu no caminho.
       Sem esta distinção o painel mandava rodar de novo exatamente o comando
       que tinha acabado de falhar — foi o que aconteceu no teste de 11/08,
       com a esteira parando por falta da sessão da JoomPro. */
    if (prontas <= 1 && parado > NAO_COMECOU_MS && p.fase === "rodando") {
      escreverAlerta(
        "<strong>A busca começou e parou no primeiro passo.</strong> " +
        "A esteira chegou a ser iniciada, mas nenhuma etapa foi concluída — " +
        "o motivo aparece no terminal em que ela rodou. A causa mais comum é " +
        "uma conexão que caiu no meio." +
        '<span class="andamento__alerta-sub">Confira as conexões antes de ' +
        "tentar de novo: rodar o mesmo comando sem mudar nada dá no mesmo.</span>");
      return;
    }

    /* NÃO ACUSE DE PARADA UMA BUSCA QUE ESTÁ RODANDO.
       O aviso "o pedido foi registrado, mas a busca ainda não começou" saía
       depois de 40 s sem avanço — e a PRIMEIRA etapa de uma busca real leva
       mais que isso. Medido por um usuário novo em 27/08: 1 min 42 s entre o
       clique e a etapa 1 de 11. Ele viu a caixa, clicou em "Iniciar a busca"
       como ela mandava, e recebeu "já tem uma tarefa rodando" — três
       mensagens contraditórias na mesma caixa, e ele sem saber se tinha
       disparado duas buscas.

       Quem sabe se há execução em curso é o /api/tarefa, e o painel já o
       consulta. Enquanto ele disser "rodando", nenhum alarme de parada tem o
       direito de aparecer. */
    if (tarefaRodando()) { calado(); return; }

    /* prontas <= 1: só a etapa que o próprio servidor marca ao gravar o
       pedido. Ninguém tocou no arquivo depois dela. */
    if (prontas <= 1 && parado > NAO_COMECOU_MS) {
      /* REGRA 8: AQUI A TELA EXECUTA.
         Este aviso era o exemplo mais caro do que a regra proíbe. O clique em
         "Procurar produto" registrava o pedido e devolvia um comando para
         copiar — então, para quem não abre terminal, o produto simplesmente
         não produzia nada. Era o primeiro sintoma que o Lucas apontou.

         Sem dependências, a pessoa reabre pelo atalho: abrir-painel.js prepara
         a instalação antes de servir a tela. Não oferecemos uma busca que
         falharia antes de começar. */
      if (p.precisaInstalar) {
        escreverAlerta(
          "<strong>O pedido foi registrado, mas a busca ainda não pode começar.</strong> " +
          AVISO_INSTALACAO + " Depois de reabrir, acompanhe o andamento. " +
          "Se a busca não começar, use o botão de iniciar a busca.");
        return;
      }

      /* Só liga o clique quando o botão é NOVO. Reanexar a cada volta somaria
         um listener por volta no mesmo elemento — e um clique dispararia a
         tarefa uma vez para cada volta desde que o alerta apareceu. */
      var nasceu = escreverAlerta(
        "<strong>O pedido foi registrado, mas a busca ainda não começou.</strong> " +
        "O painel guarda o pedido; quem sai atrás dos dados é a esteira, " +
        "que roda à parte:" +
        '<div class="tarefa__acao">' +
          '<button type="button" class="btn btn--go" id="busca-ir">' +
            esc(telaDaBusca(p).rotulo) +
          "</button>" +
          '<span class="tarefa__estado" id="busca-estado" role="status" aria-live="polite"></span>' +
        "</div>" +
        '<span class="andamento__alerta-sub">Ela leva vários minutos e a barra ' +
        "anda sozinha — não precisa pedir de novo.</span>");

      var irBusca = nasceu && document.getElementById("busca-ir");
      if (irBusca) {
        irBusca.addEventListener("click", function () {
          pedirTarefa(idDaBusca(p), irBusca, telaDaBusca(p));
        });
      }
      return;
    }

    if (parado > SEM_AVANCO_MS) {
      escreverAlerta(
        "<strong>A busca não avança há " + Math.round(parado / 60000) + " min.</strong> " +
        "Ela pode estar num passo demorado ou ter parado no meio — " +
        "o terminal onde a esteira roda diz qual dos dois." +
        '<span class="andamento__alerta-sub">O que já foi medido está guardado: ' +
        "recomeçar não perde o trabalho feito até aqui.</span>");
      return;
    }

    calado();
  }

  function buscarAndamento() {
    /* As DUAS perguntas na mesma volta: o progresso diz o que foi gravado, e
       a tarefa diz se alguém está executando agora. Sem a segunda, a tela
       acusa de parada uma busca que está andando. */
    fetch("/api/tarefa", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (j) { ultimaTarefa = (j && j.estado) || null; mostrarAvisoDaBusca(ultimaTarefa); })
      .catch(function () { /* sem resposta: o alerta volta a decidir sozinho */ })
      .then(function () {
        return fetch("/api/progresso", { cache: "no-store" })
          .then(function (r) { return r.json(); })
          .then(pintarAndamento);
      })
      .catch(function () { /* servidor fora do ar: silencioso */ });
  }

  /* O RELÓGIO ACOMPANHA O QUE ESTÁ ACONTECENDO.
     Era `setInterval(buscarAndamento, 2500)` sem condição de parada nenhuma:
     com a busca concluída e o painel parado numa aba esquecida, ele seguia
     batendo no servidor a cada 2,5 s para sempre. O Lucas viu isso como
     requisição infinita no navegador, e ele estava certo.

     Parar de vez seria pior: uma busca começada em OUTRA aba, ou pelo
     terminal, deixaria esta tela mentindo para sempre. Então o intervalo
     segue o estado — 2,5 s enquanto há busca andando, 20 s quando não há.
     Vinte segundos é o atraso máximo para esta aba perceber que algo começou
     em outro lugar, e é barato: três batidas por minuto em vez de vinte e
     quatro. */
  var RITMO_RODANDO = 2500;
  var RITMO_PARADO = 20000;
  var ritmoAtual = null;
  var relogio = null;

  function ajustarRitmo(rodando) {
    var alvo = rodando ? RITMO_RODANDO : RITMO_PARADO;
    if (ritmoAtual === alvo) return;
    ritmoAtual = alvo;
    if (relogio) clearInterval(relogio);
    relogio = setInterval(buscarAndamento, alvo);
  }

  buscarAndamento();
  ajustarRitmo(true);   /* começa atento; a primeira resposta decide o ritmo */

  /* ─────────────  MEMÓRIA DE CUSTOS  ───────────── */

  /* Percentuais que saem de toda venda. Vêm de config/custos.json via
     /api/custos; até chegarem (ou sem servidor), valem os padrões do
     calculo-ml.js — os mesmos números do arquivo. */
  var custosCfg = null;
  var custosFalharam = false;
  var pesosFalharam = false;
  var custosFalhaMensagem = "";
  var pesosFalhaMensagem = "";

  var cfgEl = {
    form:        document.getElementById("custos-form"),
    imposto:     document.getElementById("custo-imposto"),
    comissao:    document.getElementById("custo-comissao"),
    peso:        document.getElementById("custo-peso"),
    margemMin:   document.getElementById("custo-margem-min"),
    frete:       document.getElementById("custo-frete-categoria"),
    fretePrevia: document.getElementById("custo-frete-previa"),
    salvar:      document.getElementById("custos-salvar"),
    msg:         document.getElementById("custos-msg")
  };
  if (cfgEl.salvar) cfgEl.salvar.disabled = true;

  /* QUANTO ESSA ESCOLHA CUSTA, EM REAIS, ANTES DE SALVAR.
     A tabela de frete do ML tem 29 faixas de peso por 8 de preço — ninguém
     decide olhando para isso. O que decide é ver o próprio bolso: três preços
     típicos, com o peso e a categoria que estão na tela agora. É também o que
     permite conferir contra o painel de vendedor do ML, que é onde o número
     de verdade mora. */
  function previaDoFrete() {
    if (!cfgEl.fretePrevia || !window.CalculoML) return;
    var cat = cfgEl.frete ? cfgEl.frete.value : "default";
    var peso = cfgEl.peso && cfgEl.peso.value !== "" ? Number(cfgEl.peso.value) : null;
    if (!isFinite(peso) || peso == null || peso <= 0) { cfgEl.fretePrevia.textContent = ""; return; }
    var pontos = [40, 90, 130];
    var partes = pontos.map(function (p) {
      var f = window.CalculoML.calcularFrete(p, peso, cat);
      return "R$ " + f.toFixed(2).replace(".", ",") + " num produto de R$ " + p;
    });
    cfgEl.fretePrevia.textContent = "Com " +
      String(peso).replace(".", ",") + " kg, esta tabela cobra de você: " +
      partes.join(" · ") + (cat === "default" ?
        ". (Tabela de Envios do ML, 24/08/2026; reputação verde ou sem reputação.)" :
        ". (Modalidade com tabela de março/2026; valores não atualizados.)");
  }

  /* O NOME QUE A PESSOA VÊ NA TELA, para a recusa poder apontar o campo.
     Dizer "impostoPct fora da faixa" manda quem usa procurar um nome que
     não existe em lugar nenhum da interface. */
  var NOME_DO_CUSTO = {
    impostoPct: "Impostos",
    comissaoMlPct: "Comissão do Mercado Livre",
    pesoPadraoKg: "Peso padrão do pacote",
    margemLucroMinimaPct: "Margem de lucro mínima",
    categoriaFrete: "Como o produto é enviado",
    operacionalPct: "Custo operacional",
    tacosPct: "Verba de anúncio (TACoS)"
  };

  function preencherCustos(cfg) {
    exigirCamposNumericos(cfg, ["impostoPct", "comissaoMlPct", "pesoPadraoKg", "margemLucroMinimaPct"]);
    custosCfg = cfg;
    if (cfgEl.salvar) cfgEl.salvar.disabled = false;
    if (cfgEl.imposto) cfgEl.imposto.value = cfg.impostoPct;
    if (cfgEl.comissao) cfgEl.comissao.value = cfg.comissaoMlPct;
    if (cfgEl.peso) cfgEl.peso.value = cfg.pesoPadraoKg;
    if (cfgEl.margemMin) cfgEl.margemMin.value = cfg.margemLucroMinimaPct;
    /* categoriaFrete não vinha para a tela porque a tela não tinha o campo —
       o servidor já a aceitava e validava. Sem o `||`, uma memória gravada
       antes de 27/08/2026 (que não tem a chave) deixaria o select em branco. */
    if (cfgEl.frete) cfgEl.frete.value = cfg.categoriaFrete || "default";
    previaDoFrete();
  }

  /* A prévia responde enquanto a pessoa mexe, não depois de salvar: é a
     pergunta "quanto muda se eu marcar Full?" sendo respondida na hora. */
  if (cfgEl.frete) cfgEl.frete.addEventListener("change", previaDoFrete);
  if (cfgEl.peso) cfgEl.peso.addEventListener("input", previaDoFrete);

  function avisoCustos(texto, tom) {
    if (!cfgEl.msg) return;
    cfgEl.msg.textContent = texto;
    cfgEl.msg.className = "form__msg" + (tom ? " form__msg--" + tom : "");
    clearTimeout(avisoCustos.t);
    if (tom !== "erro") {
      avisoCustos.t = setTimeout(function () { cfgEl.msg.textContent = ""; }, 6000);
    }
  }

  function atualizarCardsDaConta() {
    paintResults();
    /* O Histórico pode ter aberto antes de custos ou pesos responderem.
       Reusa o estado guardado: falha no histórico continua sendo falha. */
    if (buscaAberta) pintarHistorico(null);
  }

  fetch("/api/custos", { cache: "no-store" })
    .then(lerRespostaPainel)
    .then(function (cfg) {
      preencherCustos(cfg);
      atualizarCardsDaConta();
    })
    .catch(function (e) {
      custosFalharam = true;
      [cfgEl.imposto, cfgEl.comissao, cfgEl.peso, cfgEl.margemMin].forEach(function (campo) {
        if (campo) campo.value = "";
      });
      if (cfgEl.fretePrevia) cfgEl.fretePrevia.textContent = "";
      custosFalhaMensagem = explicarFalhaLeitura(e, "Não foi possível carregar a memória de custos.");
      avisoCustos(custosFalhaMensagem, "erro");
      if (cfgEl.salvar) cfgEl.salvar.disabled = true;
      atualizarCardsDaConta();
    });

  /* peso do pacote por produto — config/pesos.json via /api/pesos */
  var pesosPorId = {};

  /* DE ONDE SAIU O PESO DESTE PRODUTO — e se alguém o mediu.
     O frete do ML muda por faixa de peso, e o frete entra na margem. Produto
     sem peso em config/pesos.json (o seletor do card grava lá) cai no padrão
     da Memória de custos — e até 01/10/2026 a conta dizia "até 300 g" com a
     mesma cara para os dois casos. Naquele dia, 100% dos cards usavam o
     padrão: a coleta não captura o peso do fornecedor e o arquivo estava
     vazio. Uma margem com peso chutado saía com a confiança de uma medida.

     A escolha em si — informado ganha do padrão, e só número positivo vale —
     é do nucleo/conta-do-produto.js, para o card nunca discordar do relatório
     nem do corte. Aqui só se diz ao módulo o que o painel sabe. */
  function pesoDoProduto(id, registro, fornecedor) {
    var p = ContaDoProduto.parametros(custosCfg, ContaDoProduto.medidoDo(registro, id ? pesosPorId[id] : null, fornecedor));
    return { kg: p.pesoKg, estimado: p.pesoEstimado, fonte: p.pesoFonte, ignorado: p.pesoDeclaradoIgnorado, declaradoKg: p.pesoDeclaradoKg };
  }

  /* O QUE ENTRA NA CONTA DESTE CARD: a memória de custos, o peso que alguém
     informou e a comissão medida no anúncio (venda.comissaoPct, que o
     montar-data põe no data.js). A conta aberta, o chip e a coluna de margem
     dos fornecedores partem daqui. Até 01/10/2026 o card montava isso à mão e
     o relatório final montava de outro jeito — a manilha dava 59,6% aqui e
     55,1% lá, porque o relatório tinha esquecido a comissão medida. */
  function contaDoCard(a, fornecedor) {
    return ContaDoProduto.parametros(custosCfg, ContaDoProduto.medidoDo(a, a && a.id ? pesosPorId[a.id] : null, fornecedor));
  }

  /* o peso como a conta aberta o escreve — com a marca quando é chute */
  function dicaDoPeso(peso) {
    if (peso.fonte === "declarado") return "Peso do produto declarado pelo fornecedor; a faixa do pacote foi estimada. Escolha o peso real do pacote para corrigir.";
    if (peso.estimado) return "Peso estimado: padrão da Memória de custos. Escolha o peso do pacote." + (peso.ignorado ? " O peso declarado não pôde ser usado: " + peso.ignorado + "." : "");
    return "Peso do pacote informado por você.";
  }
  function textoDoPeso(peso) {
    return CalculoML.rotuloPeso(peso.kg) +
      (peso.fonte === "declarado" ? ", peso do fornecedor (produto: " + ContaDoProduto.rotuloDoPesoDeclarado(peso.declaradoKg) + "; pacote estimado)" : peso.estimado ? ", peso estimado — padrão da Memória de custos" : ", peso informado por você");
  }

  /* O CHIP DE MARGEM PODE FICAR VERDE?
     Verde é afirmação: a margem bate o corte E a foto confirmou a peça (ver o
     comentário do chip em pick()). Aqui entra a terceira condição, decidida
     em 01/10/2026: a partir do limite do frete grátis quem paga o frete é o
     vendedor, e ali o peso decide a margem — R$ 289 com custo R$ 60 dá 48,5% a
     300 g e 24,2% a 20 kg, atravessando o corte. Abaixo do limite o peso quase
     não mexe (R$ 43,90: 59,6% a 300 g, 58,7% a 2 kg).

     Peso estimado nessa faixa deixa a margem "a confirmar": não sai verde,
     nem vermelha — o corte do painel não muda, ninguém some por isso. O
     limite vem da memória (`freteGratisAPartirDeRs`); sem ele não há como
     dizer que o peso não importa, e a margem fica a confirmar também. */
  /* E A QUANTIDADE POR PACOTE (01/10/2026): quando só uma ponta do kit falou —
     o anúncio diz "kit 10" e a variante não diz quantas peças manda, ou o
     fornecedor vende conjunto e o anúncio não diz quantas peças entrega —, o
     custo da conta é o de uma das pontas e a margem também fica a confirmar.
     Aqui não depende de a margem ser boa: o outro extremo pode ser melhor. A
     decisão é do nucleo/conta-do-produto.js, a mesma do montar-data. */
  function estadoDaMargem(aval, f, peso, precoVenda) {
    /* BOA = a faixa do nucleo/conta-do-produto.js, com a "Contribuição mínima"
       das Regras da busca (decisão de 12/11/2026: o verde segue as Regras, não
       os 20% fixos). Sem as Regras carregadas vale a recomendação da
       calculadora, que era a régua de antes. */
    var boa = typeof corteDeMargem === "function" && aval && typeof aval.margemContribuicaoPct === "number"
      ? ContaDoProduto.faixaDaMargem(aval, corteDeMargem()) === "boa"
      : !!(aval && aval.saudavel && aval.saudavel.margemContribuicao);
    var aConfirmarMedida = !!(f && f.medida && f.medida.status === "sem");
    var limite = custosCfg ? Number(custosCfg.freteGratisAPartirDeRs) : NaN;
    var pesoDecide = !(isFinite(limite) && limite > 0) || precoVenda >= limite;
    /* o aviso do peso vale para toda margem que fecha pela recomendação da
       calculadora, mesmo abaixo do corte das Regras — é o comportamento de
       antes, e o peso continua decidindo se ela passa ou não */
    var recomendada = !!(aval && aval.saudavel && aval.saudavel.margemContribuicao);
    var aConfirmarPeso = (boa || recomendada) && !!(peso && peso.estimado) && pesoDecide;
    var aConfirmarConfiguracao = custosFalharam || pesosFalharam;
    var aConfirmarQuantidade = !!ContaDoProduto.quantidadeDoFornecedor(f).aConfirmar;
    /* a opção de compra escolhida só pelo preço também tira o verde (11/11/2026);
       quem escreve o aviso na tela pergunta ao ContaDoProduto.opcaoAConfirmar */
    var aConfirmarVariante = ContaDoProduto.opcaoAConfirmar(f);
    return {
      verde: boa && !!(f && f.visaoMatch === true) && !aConfirmarPeso && !aConfirmarQuantidade && !aConfirmarMedida && !aConfirmarConfiguracao && !aConfirmarVariante,
      aConfirmarConfiguracao: aConfirmarConfiguracao,
      aConfirmarPeso: aConfirmarPeso,
      aConfirmarQuantidade: aConfirmarQuantidade,
      aConfirmarMedida: aConfirmarMedida
    };
  }

  fetch("/api/pesos", { cache: "no-store" })
    .then(lerRespostaPainel)
    .then(function (mapa) {
      pesosPorId = mapa || {};
      atualizarCardsDaConta();
    })
    .catch(function (e) {
      pesosFalharam = true;
      pesosFalhaMensagem = explicarFalhaLeitura(e, "Não foi possível carregar os pesos informados.");
      atualizarCardsDaConta();
    });

  if (cfgEl.form) {
    cfgEl.form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!custosCfg || cfgEl.salvar.disabled) return;
      cfgEl.salvar.disabled = true;
      avisoCustos("Salvando…");

      fetch("/api/custos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        /* Só vai o campo que existe na tela E tem número: mandar undefined ou
           string vazia faria o servidor descartar (ele valida isFinite), mas
           mandar 0 por engano zeraria a comissão — e uma comissão zerada
           aprova produto que não fecha, em silêncio. */
        body: JSON.stringify((function () {
          var corpo = {};
          function por(chave, el) {
            if (!el || el.value === "") return;
            var v = Number(el.value);
            if (isFinite(v)) corpo[chave] = v;
          }
          por("impostoPct", cfgEl.imposto);
          por("comissaoMlPct", cfgEl.comissao);
          por("pesoPadraoKg", cfgEl.peso);
          por("margemLucroMinimaPct", cfgEl.margemMin);
          /* string, não número: o servidor confere contra CalculoML.FRETES e
             descarta o que não for categoria conhecida. */
          if (cfgEl.frete && cfgEl.frete.value) corpo.categoriaFrete = cfgEl.frete.value;
          return corpo;
        })())
      })
      .then(function (r) {
        if (!r.ok) return r.json().then(function (j) { throw new Error(j.erro || r.status); });
        return r.json();
      })
      .then(function (cfg) {
        preencherCustos(cfg);
        atualizarCardsDaConta();

        /* "SALVO" SOBRE UM VALOR QUE NÃO ENTROU É A PIOR MENSAGEM POSSÍVEL.
           O servidor sempre recusou número fora da faixa — e recusava calado,
           devolvendo a memória inalterada. A tela lia isso como sucesso e
           escrevia "Salvo e já refletem na memória nova.". Quem digitou −9999%
           de imposto em 27/08/2026 leu exatamente isso e foi embora achando
           que a conta dele agora tinha −9999%.

           Agora a resposta traz `_recusados`, e a recusa é dita com o nome do
           campo e o valor que veio — os dois, porque "um campo foi recusado"
           manda a pessoa procurar qual. */
        var fora = cfg._recusados || [];
        if (fora.length) {
          avisoCustos(
            (fora.length === 1 ? "Não aceitei " : "Não aceitei ") +
            fora.map(function (r) {
              return NOME_DO_CUSTO[r.campo] || r.campo;
            }).join(" nem ") +
            ": " + fora.map(function (r) { return String(r.valor); }).join(" / ") +
            " está fora da faixa. O resto foi salvo, e os campos voltaram para o que vale.",
            "erro");
          return;
        }
        avisoCustos("Salvo e já refletem na memória nova.", "ok");
      })
      .catch(function (e) {
        /* O CAMPO NÃO PODE FICAR COM O NÚMERO RECUSADO.
           Um testador digitou −5 no imposto em 27/08/2026. O servidor recusou
           (certo: o disco continuou em 20 e o card não mexeu) — mas o campo
           seguiu exibindo −5, e sobreviveu à troca de aba. Numa aba chamada
           "Memória de custos", mostrar um número que não está na conta é o
           único defeito que ela não pode ter: a pessoa vai embora achando que
           a margem dela foi calculada com −5% de imposto.

           Vale para a queda do servidor pelo mesmo motivo: se não salvou, o
           que está valendo é o de antes. */
        if (custosCfg) preencherCustos(custosCfg);
        avisoCustos("Não salvou: " + porqueFalhou(e) +
          ". Os campos voltaram para o que está valendo.", "erro");
      })
      .then(function () { cfgEl.salvar.disabled = !custosCfg; });
    });
  }

  /* ─────────────  NAVEGAÇÃO ENTRE AS SEÇÕES  ─────────────

     Uma página só com tudo empilhado obrigava a rolar por memória de custos
     para chegar nos resultados. Agora cada assunto é uma aba, e a seção que
     não é da aba ativa sai do fluxo (hidden), não fica escondida por CSS —
     leitor de tela não anuncia o que não está na tela. */

  /* Quem tem conteúdo e quem está na aba são perguntas diferentes, e as duas
     decidem o que fica na tela. Guardadas aqui, no escopo do módulo, porque
     tanto a navegação quanto o paintResults precisam das duas. */
  var abaAtual = "buscar";
  var temResultadoNaTela = false;

  var ABAS = ["buscar", "pesquisa", "historico", "conexoes", "memoria", "regras"];

  function irParaAba(nome, semRolar) {
    abaAtual = nome;
    Array.prototype.forEach.call(document.querySelectorAll(".nav__aba"), function (b) {
      var ativa = b.dataset.aba === nome;
      b.classList.toggle("is-ativa", ativa);
      if (ativa) {
        b.setAttribute("aria-current", "page");
        /* no celular as abas rolam de lado numa linha só (styles.css): a
           escolhida vem para dentro da tela. Só o eixo horizontal — mexer no
           vertical faria a página pular a cada troca de aba. */
        var faixa = b.parentNode;
        if (faixa && faixa.scrollWidth > faixa.clientWidth) {
          faixa.scrollLeft = b.offsetLeft - (faixa.clientWidth - b.offsetWidth) / 2;
        }
      }
      else b.removeAttribute("aria-current");
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-aba]"), function (el) {
      if (el.classList.contains("nav__aba")) return;
      var pertence = el.dataset.aba === nome;
      /* O andamento tem dono: o buscarAndamento() o mostra quando existe busca
         em curso e o esconde quando acaba. A navegação só pode ESCONDER (ao
         sair da aba) — se ela também mostrasse, a barra de progresso apareceria
         parada em 0% para quem só clicou em "Buscar". */
      if (el.id === "andamento") { if (!pertence) el.hidden = true; return; }
      /* Os resultados também têm dono: só existem se uma busca produziu tela.
         Mostrar por estar na aba certa faria aparecer um "Resultados" vazio. */
      if (el.classList.contains("results")) {
        el.hidden = !(pertence && temResultadoNaTela);
        return;
      }
      el.hidden = !pertence;
    });

    /* AS DUAS ABAS DE PREMISSA MOSTRAM O QUE ESTÁ VALENDO, SEMPRE.
       Não basta desfazer no erro: quem digita um número e sai da aba SEM
       salvar também deixa para trás um campo que mente. E o custo de repintar
       é zero — os dois objetos já estão em memória, não há ida ao servidor.

       O que a pessoa digitou e não salvou se perde de propósito: entre
       preservar um rascunho e garantir que a tela nunca minta sobre a conta,
       a segunda ganha. */
    /* Entrar na aba Conexões remede NA HORA, porque o dado pode ter mudado
       desde a última medida. O ritmo de 15 s vale em todas as abas (ver
       acompanharConexoes): o estado das contas está no topo de todas. */
    if (nome === "conexoes") medirConexoes();

    if (nome === "memoria" && custosCfg) preencherCustos(custosCfg);
    if (nome === "regras" && regrasCfg) preencherRegras(regrasCfg);

    /* Trocar de aba tem de levar VOCÊ ao conteúdo. O scroll era condicional
       (`if scrollY > 260`), então quem clicava a partir do topo — que é onde
       a página abre — ficava olhando para o hero enquanto o conteúdo trocava
       fora da vista: a aba parecia não ter funcionado. Agora a régua é a
       própria nav, que sobe para o topo e leva o conteúdo junto. */
    if (!semRolar) {
      var nav = document.querySelector(".nav");
      var alvoY = nav
        ? Math.max(0, window.scrollY + nav.getBoundingClientRect().top - 12)
        : 260;
      if (Math.abs(window.scrollY - alvoY) > 8) {
        window.scrollTo({ top: alvoY, behavior: "smooth" });
      }
    }

    /* A aba vira endereço. Sem isto, o F5 (e o botão voltar do navegador)
       jogava todo mundo de volta em "Buscar" — inclusive quem tinha acabado
       de recarregar justamente para ver o histórico atualizado. */
    if (location.hash.slice(1) !== nome) {
      try { history.replaceState(null, "", "#" + nome); } catch (e) { /* file:// */ }
    }
  }

  Array.prototype.forEach.call(document.querySelectorAll(".nav__aba"), function (b) {
    b.addEventListener("click", function () { irParaAba(b.dataset.aba); });
  });

  window.addEventListener("hashchange", function () {
    var alvo = location.hash.slice(1);
    if (ABAS.indexOf(alvo) >= 0 && alvo !== abaAtual) irParaAba(alvo);
  });

  /* Abrir com #historico entrega a aba pedida já rolada; abrir sem hash abre
     em Buscar e SEM rolar — a primeira visita merece ver o topo inteiro. */
  var abaInicial = location.hash.slice(1);
  var temPedido = ABAS.indexOf(abaInicial) >= 0;
  irParaAba(temPedido ? abaInicial : "buscar", !temPedido);

  /* ─────────────  HISTÓRICO  ─────────────

     A base acumula tudo que já rodou nesta máquina. Aqui ela vira tela, com
     uma regra: nada de número inventado. Onde a medição não existe (custo sem
     esteira, palavra sem margem) sai traço, não zero — zero é uma afirmação. */

  var histEl = {
    meta:     document.getElementById("hist-meta"),
    buscas:   document.getElementById("hist-buscas"),
    palavras: document.getElementById("hist-palavras"),
    produtos: document.getElementById("hist-produtos")
  };

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function dataCurta(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d)) return String(iso).slice(0, 10);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  }

  function tabela(colunas, linhas, vazio) {
    if (!linhas.length) return '<p class="hist__vazio">' + esc(vazio) + "</p>";
    var h = '<div class="hist__rolagem"><table class="hist__tabela"><thead><tr>';
    colunas.forEach(function (c) {
      /* `dica` vira uma segunda linha no cabeçalho, não um tooltip: sigla de
         mercado que só se explica no hover é sigla que não se explica — no
         celular não existe hover, e na tela ninguém adivinha que ali há
         texto escondido. */
      h += '<th class="' + (c.num ? "num" : "") + '">' + esc(c.titulo) +
        (c.dica ? '<span class="hist__th-dica">' + esc(c.dica) + "</span>" : "") + "</th>";
    });
    h += "</tr></thead><tbody>";
    linhas.forEach(function (l) {
      h += "<tr>";
      l.forEach(function (celula, i) {
        /* o título da coluna vai junto na célula: no celular a tabela vira
           uma lista de blocos e o cabeçalho some — cada valor leva o rótulo
           (styles.css). Em 390 px ela tinha 608 px de largura. */
        h += '<td class="' + (colunas[i].num ? "num" : "") + '" data-rotulo="' + esc(colunas[i].titulo || "") + '">' + celula + "</td>";
      });
      h += "</tr>";
    });
    return h + "</tbody></table></div>";
  }

  /* AS TRÊS LISTAS DO HISTÓRICO SÃO CORTADAS, E AS TRÊS DIZEM.
     O servidor manda o começo de cada uma (40 buscas, 60 medições de palavra,
     30 produtos) e o total. Em 27/08/2026 a de produtos passou a avisar o
     corte; as outras duas continuaram cortando caladas — o conserto não chegou
     às irmãs. Uma função só, para a próxima lista nascer avisando. */
  function notaDoRecorte(alvo, texto) {
    if (!alvo || !texto) return;
    var nota = document.createElement("p");
    nota.className = "hist__legenda";
    nota.textContent = texto;
    alvo.appendChild(nota);
  }

  /* Quantos produtos da BASE INTEIRA casam com a palavra — mesma régua de
     "contém" do filtro. Vem do `_porPalavra` do servidor; sem ele (servidor
     antigo), conta no que chegou, que é o que a tela fazia antes. */
  function quantosDaPalavra(d, palavra) {
    var alvo = String(palavra || "").toLowerCase();
    if (d && d._porPalavra) {
      return Object.keys(d._porPalavra).reduce(function (soma, chave) {
        return chave.indexOf(alvo) >= 0 ? soma + d._porPalavra[chave] : soma;
      }, 0);
    }
    return ((d && d.melhores) || []).filter(function (m) {
      return String(m.palavra || "").toLowerCase().indexOf(alvo) >= 0;
    }).length;
  }

  /* Links. Um id de anúncio sem link é um id que o operador tem que copiar,
     colar e procurar — três passos para responder "que produto é esse?". */
  function linkMeli(id) {
    if (!id) return null;
    var limpo = String(id).replace(/^MLB-?/, "");
    return "https://produto.mercadolivre.com.br/MLB-" + limpo + "-_JM";
  }

  function comLink(texto, href, titulo) {
    if (!href) return esc(texto);
    return '<a class="hist__link" href="' + esc(href) + '" target="_blank" rel="noopener"' +
      (titulo ? ' title="' + esc(titulo) + '"' : "") + ">" + esc(texto) + "</a>";
  }

  /* estado do filtro da aba Pesquisa, e o elo dela com o Histórico */
  var histDados = null;
  var filtroPalavra = "";
  var filtroVeredito = "";
  var filtroProdutoPorPalavra = "";
  /* Busca aberta pelo histórico: { quando, consulta, produtos }.
     Vem de /api/base/busca e não do payload geral, porque `melhores` é o
     acumulado deduplicado por produto (a ÚLTIMA medição de cada um). Para
     "o que esta busca publicou" é preciso a fotografia daquele dia — senão
     abrir uma busca de três meses atrás mostraria os preços de hoje. */
  var buscaAberta = null;

  function pintarHistorico(d) {
    if (!histEl.buscas) return;
    if (d) histDados = d;
    d = histDados;
    if (!d || d.erro || !Array.isArray(d.buscas) || !Array.isArray(d.palavras) || !Array.isArray(d.melhores) ||
        !d.resumo || !["buscas", "produtosDistintos", "palavrasDistintas"].every(function (k) { return num(d.resumo[k]); })) {
      var avisoHistorico = !d ? "Carregando histórico e pesquisa…" :
        (typeof d.erro === "string" ? d.erro : explicarFalhaLeitura(null, "Não foi possível carregar o histórico e a pesquisa."));
      if(histEl.meta)histEl.meta.textContent=avisoHistorico;
      var pesqEstado = document.getElementById("pesq-meta");
      if (pesqEstado) { pesqEstado.textContent = avisoHistorico; pesqEstado.title = ""; }
      if (histEl.meta) histEl.meta.title = "";
      [histEl.buscas,histEl.produtos,histEl.palavras].forEach(function(el){if(el)el.textContent=avisoHistorico;});
      return;
    }

    /* Plural de verdade e sem o caminho da pasta: "base em dados\base" é
       endereço de disco — informação de suporte, não de uso — e ainda vazava
       a barra invertida do Windows no meio de uma frase em português. Segue
       acessível no title, que é onde ela serve: quando algo deu errado. */
    var r = d.resumo;
    var linhaResumo = r
      ? (plural(r.buscas, "busca", "buscas") + " · " +
         plural(r.produtosDistintos, "produto", "produtos") + " · " +
         plural(r.palavrasDistintas, "palavra", "palavras"))
      : "a base ainda está vazia";
    var ondeTitulo = r && r.onde ? "os dados ficam nesta máquina, em " + r.onde : "";
    if (histEl.meta) { histEl.meta.textContent = linhaResumo; histEl.meta.title = ondeTitulo; }
    var pesqMeta = document.getElementById("pesq-meta");
    if (pesqMeta) { pesqMeta.textContent = linhaResumo; pesqMeta.title = ondeTitulo; }

    histEl.buscas.innerHTML = tabela(
      [{ titulo: "quando" }, { titulo: "o que buscou" }, { titulo: "modo" },
       /* "PUBLICADOS" ASSUSTOU QUEM VENDE, e com razão.
          Uma vendedora leu "PUBLICADOS 40" e entendeu que o programa tinha
          criado quarenta anúncios na conta dela do Mercado Livre. Aqui a
          palavra sempre quis dizer "entrou no painel" — mas quem chega não
          tem por que saber disso, e "publicar" no vocabulário de quem vende
          significa uma coisa só, que é irreversível e custa dinheiro.
          O IAnalytic NÃO publica nada em lugar nenhum; ele lê. Medido em
          27/08/2026, no primeiro contato com a aba. */
       { titulo: "viraram card", num: true }, { titulo: "ficaram de fora", num: true },
       { titulo: "" }],
      (d.buscas || []).map(function (b) {
        var oc = b.ocultados || {};
        var falhasFornecedor = b.falhasFornecedor || [];
        var semConsulta = falhasFornecedor.filter(function (f) { return !f.temFornecedor; }).length;
        /* o portão da identidade é corte como os outros: sem ele aqui, a aba
           Buscar dizia 13 fora do painel e esta linha, 9 (medido em 01/10/2026) */
        var soma = (oc.semCusto || 0) + (oc.semMargem || 0) + (oc.poucaVisita || 0) +
          (oc.visaoReprovou || 0) + (oc.semIdentidade || 0) + (oc.semMedida || 0) + (oc.semVariante || 0) + semConsulta;
        var detalhe = [];
        if (oc.semIdentidade) detalhe.push(oc.semIdentidade + " sem identidade confirmada");
        if (oc.semCusto) detalhe.push(oc.semCusto + " sem custo");
        if (oc.semMargem) detalhe.push(oc.semMargem + " sem margem");
        if (oc.poucaVisita) detalhe.push(oc.poucaVisita + " pouca visita");
        if (oc.visaoReprovou) detalhe.push(oc.visaoReprovou + " visão reprovou");
        if (oc.semMedida) detalhe.push(oc.semMedida + " sem custo confirmado para a medida");
        if (oc.semVariante) detalhe.push(oc.semVariante + " sem opção de compra confirmada");
        if (semConsulta) detalhe.push(semConsulta + " com falha na consulta de fornecedores");
        return [
          dataCurta(b.quando),
          /* busca arquivada pelo painel inicial cuja conferência não fechou:
             o --final ainda vai substituí-la, ou não vem mais */
          esc(b.consulta || "(por foto)") + (b.conferenciaSituacao
            ? ' <span class="hist__sub">· conferência ' + esc(b.conferenciaSituacao) +
              proximoPassoDaConferencia(b, (window.JOOM_DATA || {}).pedido) + "</span>"
            : "") + (falhasFornecedor.length
            ? ' <span class="hist__sub">· consulta de fornecedores incompleta</span>' : ""),
          esc(b.modo || "—"),
          /* O número vira porta. A base sempre soube QUAIS produtos cada busca
             publicou — faltava um caminho da contagem até eles, e sem isso
             "24 publicados" era um número que não levava a lugar nenhum. */
          b.publicados
            ? '<button class="hist__vinculo hist__abrirbusca" data-quando="' + esc(b.quando) +
              '" data-consulta="' + esc(b.consulta || "(por foto)") +
              '" data-publicados="' + esc(b.publicados) + '">' +
              int(b.publicados) + " ↗</button>"
            : int(b.publicados),
          /* o total sozinho esconde a razão do corte, que é a informação que
             muda o que fazer depois */
          soma ? soma + ' <span class="hist__sub">(' + esc(detalhe.join(" · ")) + ")</span>" : "0",
          '<button class="hist__excluir" title="tirar esta busca do histórico"' +
            ' data-quando="' + esc(b.quando) + '" data-tipo="busca"' +
            ' data-nome="' + esc("a busca de " + (b.consulta || "foto")) + '">excluir</button>'
        ];
      }),
      "Nenhuma busca fechou nesta máquina ainda."
    );
    var tetoB = (d._teto || {}).buscas, totalB = (d._total || {}).buscas;
    if (tetoB != null && totalB > tetoB) {
      notaDoRecorte(histEl.buscas, "Mostrando as " + tetoB + " buscas mais recentes, de " +
        totalB + " nesta máquina. " + (totalB - tetoB === 1
          ? "A que falta é a mais antiga."
          : "As " + (totalB - tetoB) + " que faltam são as mais antigas."));
    }

    /* ── palavras (aba Pesquisa) ── */
    var palavras = (d.palavras || []).filter(function (p) {
      if (filtroVeredito && p.veredito !== filtroVeredito) return false;
      if (!filtroPalavra) return true;
      return String(p.palavra || "").toLowerCase().indexOf(filtroPalavra) >= 0;
    });

    histEl.palavras.innerHTML = tabela(
      /* "GMV" é sigla de quem trabalha com marketplace o dia inteiro. Quem
         abre este painel quer saber se vale vender a palavra — e a resposta
         está em quanto sobra POR VENDEDOR, que é o número que a coluna já
         trazia com o nome errado. */
      [{ titulo: "palavra" },
       { titulo: "por vendedor", dica: "vendas/mês ÷ vendedores", num: true },
       { titulo: "mercado/mês",  dica: "tudo que a palavra vende", num: true },
       { titulo: "vendedores",   dica: "quantos disputam", num: true },
       { titulo: "ticket",       dica: "preço médio", num: true },
       { titulo: "veredito" }, { titulo: "produtos" }],
      palavras.map(function (p) {
        /* mesma régua do filtro do histórico: a busca "berloque separador"
           conta para a palavra "berloque" — e sobre a base inteira, não sobre
           os 30 produtos que a tela carrega */
        var quantos = quantosDaPalavra(d, p.palavra);
        return [
          /* A PALAVRA LEVA AO NOSSO HISTÓRICO, não para fora do painel.
             Ela abria a busca no Mercado Livre — informação útil, mas que
             manda o cliente embora da ferramenta justamente quando ele está
             ligando a pesquisa de mercado ao que já foi medido com custo aqui
             dentro. O mesmo botão que o histórico já usa para vincular palavra
             e produto (`hist__vinculo`) faz o trajeto certo: troca de aba e
             filtra. O link do ML fica ao lado, na setinha. */
          '<button class="hist__vinculo" data-palavra="' + esc(p.palavra) + '"' +
            ' title="ver os produtos desta palavra no histórico">' + esc(p.palavra) + '</button>' +
          ' <a class="hist__fora" href="https://lista.mercadolivre.com.br/' +
            encodeURIComponent(p.palavra) + '" target="_blank" rel="noopener"' +
            ' title="abrir esta busca no Mercado Livre">↗</a>',
          brl(p.gmvPorVendedor),
          brlRound(p.gmvMes),
          int(p.vendedores),
          brl(p.ticket),
          '<span class="hist__selo hist__selo--' + esc(p.veredito || "na") + '">' +
            esc(p.veredito || "—") + "</span>" +
            (p.importavel === false ? ' <span class="hist__sub">não importável</span>' : ""),
          quantos
            ? '<button class="hist__vinculo" data-palavra="' + esc(p.palavra) + '">' +
                quantos + " no histórico ↗</button>"
            : '<span class="hist__sub">nenhum medido</span>'
        ];
      }),
      (filtroPalavra || filtroVeredito)
        ? "Nenhuma palavra com esse filtro."
        /* A ÚLTIMA RECEITA DE TERMINAL DO PAINEL — e a mais teimosa.
           Dizia: "Rode: node scripts/salvar-pesquisa.js <arquivo.json>". Dois
           testadores diferentes bateram nela em 27/08/2026, e um deles resumiu
           o problema: "para mim, que não programo, é a mesma coisa que nenhuma
           mensagem".

           Aqui a regra 8 não se resolve com um botão, e é por isso que a frase
           demorou a cair: NÃO HÁ tarefa para a pessoa disparar. A pesquisa de
           palavra sai de uma conversa com o agente — a curadoria é humana de
           propósito (numa busca por "pulseira" entram pulseiras de smartwatch),
           e o script só registra o que já foi decidido.

           Quando não há botão, a resposta também não é um comando: é dizer o
           que a aba é e como ela se enche. Quem lê isso e quer a pesquisa sabe
           o que pedir ao agente; quem só passou por aqui entende por que está
           vazio. */
        : "Esta aba guarda pesquisas de palavra — quanto se vende de um termo, a que preço e com quanta concorrência. É demanda, não margem: quem responde \"vale a pena?\" é a busca, com o custo do fornecedor. Ainda não há pesquisas salvas neste computador. Para procurar um produto agora, use a aba Buscar. Este filtro só procura nas pesquisas já salvas."
    );
    /* "medições", e não "palavras": o cabeçalho conta palavras DISTINTAS, e a
       mesma palavra medida em duas rodadas é uma palavra e duas linhas */
    var filtroPesquisa = document.getElementById("pesq-filtro");
    if (filtroPesquisa) filtroPesquisa.disabled = !(d.palavras || []).length;
    var tetoP = (d._teto || {}).palavras, totalP = (d._total || {}).palavras;
    if (tetoP != null && totalP > tetoP) {
      notaDoRecorte(histEl.palavras, "Mostrando as " + tetoP +
        " medições de palavra de maior venda por vendedor, de " + totalP + ". " +
        /* "ou sem essa medida": o servidor ordena a palavra sem vendedores
           contados como se valesse zero, e ela cai para o fim */
        (totalP - tetoP === 1
          ? "A que falta é a de menor venda por vendedor (ou sem essa medida)."
          : "As " + (totalP - tetoP) + " que faltam são as de menor venda por vendedor (ou sem essa medida)."));
    }

    /* ── produtos (aba Histórico) ── */
    var produtos = buscaAberta
      ? buscaAberta.produtos
      : (d.melhores || []).filter(function (p) {
          /* CONTÉM, não igualdade. A pesquisa de mercado mede palavras de
             NICHO ("berloque", "grumet", "folheado") e a esteira roda termos
             ESPECÍFICOS ("berloque separador"). Com `===`, clicar em "berloque"
             não achava a busca de "berloque separador" e a tela dizia "nenhum
             produto medido para essa palavra" — com 19 produtos daquele nicho
             na base, logo ali. */
          if (!filtroProdutoPorPalavra) return true;
          var alvo = String(p.palavra || "").toLowerCase();
          return alvo.indexOf(String(filtroProdutoPorPalavra).toLowerCase()) >= 0;
        });

    /* As duas fotos do jeito que o card mostra — mesmas classes, mesmo zoom do
       par (passar o mouse amplia AS DUAS, para dar para comparar de verdade).
       O selo embaixo é o veredito da visão, quando ela rodou: sem ele, uma
       linha com casamento errado e uma com casamento certo têm a mesma cara. */
    function parDeFotos(p) {
      /* `destaque` desde 10/08; `fornecedoresLista` é o formato anterior, que
         as observações já gravadas ainda usam — ler os dois evita ter de
         reprocessar a base para a tela voltar a funcionar. */
      var forn = p.destaque || (p.fornecedoresLista || [])[0];
      if (!p.imagem && !(forn && forn.imagem)) return '<span class="hist__sub">—</span>';

      var selo = "";
      if (forn && forn.visaoMatch === true) selo = '<span class="hist__visao hist__visao--ok">✓ confere</span>';
      else if (forn && forn.visaoMatch === false) selo = '<span class="hist__visao hist__visao--nao">⚠ difere</span>';
      /* O TERCEIRO ESTADO, que ficava mudo: ninguém comparou as fotos. Numa
         busca com a conferência interrompida é a maioria das linhas, e a coluna
         vazia ao lado de "✓ confere" se lia como "não confere" — ou como nada. */
      else if (forn) selo = '<span class="hist__visao hist__visao--sem">não conferido</span>';

      /* A tabela é montada por string, mas o par vem do MESMO construtor dos
         cards — `.outerHTML` faz a ponte. Assim o dia em que o par mudar (uma
         terceira foto, um selo dentro dele) ele muda em um lugar só. */
      return '<span class="hist__par">' +
        parDeFotosEl(p.imagem, forn && forn.imagem).outerHTML + selo +
      "</span>";
    }

    var aviso = document.getElementById("hist-filtroaviso");
    if (aviso) {
      if (buscaAberta) {
        aviso.hidden = false;
        /* A MESMA PALAVRA DA COLUNA, E O PORQUÊ DA DIFERENÇA. A linha da busca
           diz "viraram card: 40" — o número do dia, que a base guarda. Abrir
           mostra os que continuam no histórico; com um excluído pela tela
           eram 39, e o aviso dizia "39 produtos no painel" sem uma palavra
           sobre o 40 (medido em 01/10/2026). */
        var vivos = buscaAberta.produtos.length;
        var naEpoca = Number(buscaAberta.publicados);
        aviso.innerHTML = (vivos === 1 ? "o " : "os ") + "<strong>" + vivos + "</strong> " +
          (vivos === 1 ? "produto que virou card" : "produtos que viraram card") +
          " na busca <strong>" + esc(buscaAberta.consulta) +
          "</strong> de " + esc(dataCurta(buscaAberta.quando)) +
          (naEpoca > vivos
            ? " — eram " + naEpoca + "; " + (naEpoca - vivos === 1
                ? "1 foi excluído" : (naEpoca - vivos) + " foram excluídos") + " do histórico"
            : "") +
          ' · <button class="linkbtn" id="hist-limpafiltro">ver todos</button>';
      } else if (filtroProdutoPorPalavra) {
        aviso.hidden = false;
        aviso.innerHTML = "mostrando só os produtos de <strong>" + esc(filtroProdutoPorPalavra) +
          '</strong> · <button class="linkbtn" id="hist-limpafiltro">ver todos</button>';
      } else {
        aviso.hidden = true;
        aviso.innerHTML = "";
      }
    }

    /* BUSCA ABERTA = CARDS, o mesmo componente da aba Buscar.
       A tabela continua sendo a visão do acumulado — dezenas de linhas de
       buscas diferentes, onde comparar em coluna é o que serve. Mas UMA busca
       é a mesma pergunta que a aba Buscar responde, e responder em outro
       formato obrigava a pessoa a traduzir de cabeça entre duas leituras do
       mesmo dado. Um padrão só, e ele é o card. */
    if (buscaAberta) {
      histEl.produtos.innerHTML = "";
      var grade = document.createElement("div");
      grade.className = "cards";
      var postosDaBusca = [];
      (buscaAberta.produtos || []).forEach(function (p) {
        try {
          var achadoArq = achadoDaBase(p);
          var cardArq = makeCard(achadoArq);
          grade.appendChild(cardArq);
          postosDaBusca.push({ achado: achadoArq, card: cardArq });
        }
        catch (e) { /* registro antigo em formato incompatível: pula, não derruba a lista */ }
      });
      marcarTitulosRepetidos(postosDaBusca);
      if (!grade.children.length) {
        histEl.produtos.innerHTML = '<p class="hist__vazio">Esta busca não deixou produto publicado.</p>';
      } else {
        histEl.produtos.appendChild(grade);
      }
      return;
    }

    /* quantos produtos a palavra do filtro tem na BASE — a tabela só pode
       mostrar os que estão entre os carregados */
    var daPalavra = filtroProdutoPorPalavra ? quantosDaPalavra(d, filtroProdutoPorPalavra) : 0;

    histEl.produtos.innerHTML = tabela(
      [{ titulo: "confere?" }, { titulo: "produto" }, { titulo: "palavra" }, { titulo: "quando" },
       { titulo: "venda", num: true }, { titulo: "custo", num: true },
       { titulo: "contribuição", num: true }, { titulo: "fornecedores", num: true },
       { titulo: "" }],
      produtos.map(function (p) {
        return [
          /* O PAR, e não uma foto solta. A margem de um produto só significa
             alguma coisa se o fornecedor for o produto — e essa é uma pergunta
             que se responde olhando, não lendo. Enquanto a base guardava só a
             CONTAGEM de fornecedores, o histórico deixava passar casamento
             errado sem nenhum sinal: em 09/08 a visão reprovou 34 de 36. */
          parDeFotos(p),
          /* nome → anúncio no ML. O id do anúncio é o que a base guarda desde
             que passou a gravar os dois (anúncio e catálogo). */
          /* o NOME entra no title junto com a ação: a coluna é limitada a 300px
             e o título longo sai com reticências, então sem isto o nome
             completo não existiria em lugar nenhum da tela. */
          comLink(p.nome || p.id, linkMeli(p.id),
            (p.nome ? p.nome + " — " : "") + "abrir o anúncio no Mercado Livre"),
          p.palavra
            ? '<button class="hist__vinculo" data-palavra="' + esc(p.palavra) + '">' + esc(p.palavra) + "</button>"
            : '<span class="hist__sub">—</span>',
          dataCurta(p.quando),
          brl(p.precoVenda),
          brl(ContaDoProduto.custoValido(p.custoEfetivo)),
          margemDoHistorico(p) +
            (ContaDoProduto.custoValido(p.custoEfetivo)==null?'<span class="hist__sub">custo a confirmar</span>':"") +
            (ContaDoProduto.quantidadeDoFornecedor(p.destaque || {}).aConfirmar ? '<span class="hist__sub">quantidade a confirmar</span>' : "") +
            (opcaoPendenteNoHistorico(p.destaque) ? '<span class="hist__sub">opção de compra a confirmar</span>' : "") +
            (p.margemRecalculada ? '<span class="hist__sub" title="calculada depois, a partir do preço e do custo que a base guardou — não foi medida no dia"> *</span>' : ""),
          int(p.fornecedores),
          '<button class="hist__conferir" title="ver os candidatos que a busca trouxe e o veredito de cada um"' +
            ' data-id="' + esc(p.id) + '" data-nome="' + esc(p.nome || p.id) + '">conferência</button>' +
          '<button class="hist__excluir" title="tirar do histórico"' +
            ' data-quando="' + esc(p.quando) + '" data-id="' + esc(p.id) +
            '" data-nome="' + esc(p.nome || p.id) + '">excluir</button>'
        ];
      }),
      !filtroProdutoPorPalavra ? "Nenhum produto na base ainda."
        /* "nenhum medido" era falso quando a palavra tinha produtos na base e
           todos ficavam abaixo do recorte que a tela carrega */
        : daPalavra ? (daPalavra === 1 ? "O produto de “" + filtroProdutoPorPalavra + "” na base ficou"
            : "Os " + daPalavra + " produtos de “" + filtroProdutoPorPalavra + "” na base ficaram") +
            " abaixo dos " + ((d._teto || {}).melhores || "") +
            " de melhor contribuição que a tela carrega."
        : "Nenhum produto medido para essa palavra."
    );

    /* ── LEGENDA ──
       Dois símbolos da tabela só se explicavam por tooltip nativo, que não
       tem como ser descoberto: nada na tela diz que ali há texto escondido, e
       no celular não existe hover. O "⚠ difere" é o caso grave — apareceu em
       22 das 24 linhas, e uma tabela quase toda marcada em vermelho sem
       legenda lê-se como "o painel está quebrado" em vez de "estes números
       são de outro produto". */
    var temDifere = produtos.some(function (p) {
      var f = p.destaque || (p.fornecedoresLista || [])[0];
      return f && f.visaoMatch === false;
    });
    /* a linha sem veredito ganhou selo próprio ("não conferido"); a legenda diz o que ele quer dizer */
    var temSemVeredito = produtos.some(function (p) {
      var f = p.destaque || (p.fornecedoresLista || [])[0];
      return f && f.visaoMatch !== true && f.visaoMatch !== false;
    });
    /* A TABELA MOSTRAVA 30 DE 40, SEM DIZER.
       O corte existe por um bom motivo — três meses de uso viram um JSON de
       megabytes que trava a aba justo em quem mais usou o produto. Cortar
       calado é que era o defeito: o cabeçalho dizia "40 produtos" e a tabela
       trazia 30, sem paginação e sem uma palavra. Quem contou em 27/08/2026
       viu que os 10 ausentes eram exatamente os de MENOR margem, o que torna
       o corte defensável e a omissão indefensável — porque a pessoa acha que
       está vendo tudo e conclui que o resto não existe.

       Só aparece quando de fato cortou: dizer "mostrando 12 de 12" é ruído.

       FILTRADA, A NOTA ERA DE OUTRA TABELA. Com o filtro de uma palavra a
       tela mostrava 17 linhas embaixo de "Mostrando os 30 de melhor
       contribuição, de 52" — e os 22 produtos daquela palavra que ficavam
       abaixo do recorte sumiam calados (medido em 01/10/2026). Filtrada, a
       nota fala da palavra. */
    (function () {
      var teto = (d._teto || {}).melhores;
      var total = (d._total || {}).melhores;
      if (buscaAberta || !histEl.produtos || teto == null) return;
      if (filtroProdutoPorPalavra) {
        if (produtos.length && daPalavra > produtos.length) {
          var faltam = daPalavra - produtos.length;
          notaDoRecorte(histEl.produtos, "Mostrando " + produtos.length + " de " + daPalavra +
            " produtos de “" + filtroProdutoPorPalavra + "”. A tela carrega os " + teto +
            " de melhor contribuição da base; " + (faltam === 1
              ? "o que falta está abaixo deles."
              : "os " + faltam + " que faltam estão abaixo deles."));
        }
        return;
      }
      if (total != null && total > teto) {
        notaDoRecorte(histEl.produtos, "Mostrando os " + teto + " de melhor contribuição, de " +
          total + " produtos na base. Os " + (total - teto) +
          " que faltam são os de contribuição mais baixa.");
      }
    })();

    var temAsterisco = produtos.some(function (p) { return p.margemRecalculada; });

    if (temDifere || temAsterisco || temSemVeredito) {
      var legenda = document.createElement("div");
      legenda.className = "hist__legenda";
      var itens = [];
      if (temDifere) {
        itens.push('<span class="hist__visao hist__visao--nao">⚠ difere</span> ' +
          "a foto do fornecedor não é a mesma peça do anúncio — o custo ao lado " +
          "é de outro produto, e a contribuição com ele. Abra a " +
          "<strong>conferência</strong> da linha para ver os outros candidatos.");
      }
      if (temSemVeredito) {
        itens.push('<span class="hist__visao hist__visao--sem">não conferido</span> ' +
          "esta medição do Histórico não guarda uma confirmação das fotos deste fornecedor. " +
          "A contribuição usa o fornecedor escolhido no dia da busca. Abra a conferência da linha para ver os candidatos guardados; em buscas cuja conferência não terminou aparece a conferência mais recente disponível do anúncio.");
      }
      if (temAsterisco) {
        itens.push('<span class="hist__sub">*</span> contribuição calculada depois, ' +
          "a partir do preço e do custo guardados — não foi medida no dia da busca.");
      }
      legenda.innerHTML = "<p>" + itens.join("</p><p>") + "</p>";
      histEl.produtos.appendChild(legenda);
    }
  }

  /* Clique num vínculo: leva para o Histórico já filtrado por aquela palavra.
     É o que transforma duas tabelas soltas numa coisa só. */
  document.addEventListener("click", function (e) {
    /* ANTES do vínculo por palavra: o botão de abrir a busca também é um
       `.hist__vinculo` (para herdar o visual), e sem este `return` o handler
       de baixo leria um `data-palavra` inexistente e limparia o filtro. */
    var abrir = e.target.closest && e.target.closest(".hist__abrirbusca");
    if (abrir) {
      var quandoBusca = abrir.dataset.quando;
      abrir.disabled = true;
      fetch("/api/base/busca?quando=" + encodeURIComponent(quandoBusca), { cache: "no-store" })
        .then(lerRespostaPainel)
        .then(function (resp) {
          if (!Array.isArray(resp.produtos)) throw new Error("o programa enviou uma busca incompleta");
          buscaAberta = {
            quando: quandoBusca,
            consulta: abrir.dataset.consulta || "(por foto)",
            publicados: Number(abrir.dataset.publicados) || null,
            produtos: resp.produtos
          };
          filtroProdutoPorPalavra = "";
          pintarHistorico(null);
          verSubAba("produtos");
        })
        .catch(function (err) { avisoHistorico("não consegui abrir a busca: " + porqueFalhou(err), true); })
        .then(function () { abrir.disabled = false; });
      return;
    }

    var vinculo = e.target.closest && e.target.closest(".hist__vinculo");
    if (vinculo) {
      buscaAberta = null;
      filtroProdutoPorPalavra = vinculo.dataset.palavra || "";
      pintarHistorico(null);
      irParaAba("historico");
      return;
    }
    if (e.target && e.target.id === "hist-limpafiltro") {
      buscaAberta = null;
      filtroProdutoPorPalavra = "";
      pintarHistorico(null);
    }

    /* Excluir do histórico.
       Sem confirm(): um diálogo do navegador trava a página inteira, e a ação
       aqui é desfazível de propósito — a base é append-only e a exclusão é um
       registro, não um apagão. Em vez de perguntar antes, a linha some e o
       aviso oferece o "desfazer". */
    var btnEx = e.target.closest && e.target.closest(".hist__excluir");
    if (btnEx) {
      /* O mesmo botão serve às duas tabelas: na de produtos vem com `data-id`,
         na de buscas vem com `data-tipo="busca"` e leva a busca inteira junto
         com os produtos dela. */
      /* O ALCANCE VEM DO QUE ESTÁ NA TELA.
         Na tabela de buscas, exclui a busca. Com uma busca ABERTA, exclui
         aquela observação — o usuário está olhando "o que esta busca achou",
         e é de lá que a linha tem que sair. Na lista geral, que mostra a
         última medição de cada produto, exclui o produto inteiro: tirar uma
         observação só o faria reaparecer com os números da busca anterior. */
      var tipoEx = btnEx.dataset.tipo === "busca" ? "busca"
        : (buscaAberta ? "produto" : "produtoTodas");
      var alvo = { tipo: tipoEx, quando: btnEx.dataset.quando };
      if (tipoEx !== "busca") alvo.id = btnEx.dataset.id;
      var nome = btnEx.dataset.nome || alvo.id;
      /* Se a busca aberta é a que está saindo, volta para a lista geral —
         senão a tela ficaria presa mostrando produtos de algo excluído. */
      if (tipoEx === "busca" && buscaAberta && buscaAberta.quando === alvo.quando) buscaAberta = null;
      btnEx.disabled = true;
      fetch("/api/base/excluir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(alvo)
      })
        .then(lerRespostaPainel)
        .then(function (resp) {
          /* Recarregar ANTES de avisar: o `pintarHistorico` reescreve a área
             do aviso, e avisar primeiro fazia a mensagem (com o desfazer)
             sumir no mesmo instante em que aparecia. */
          return atualizarHistoricoAposGravar(resp, function (aviso) { avisarExclusao(nome, alvo, aviso); });
        }, function (err) {
          btnEx.disabled = false;
          avisoHistorico("não consegui excluir: " + porqueFalhou(err), true);
        });
    }
  });

  /* O aviso com o desfazer. Fica na própria aba, acima da tabela. */
  function avisoHistorico(texto, erro) {
    var el = document.getElementById("hist-filtroaviso");
    if (!el) return;
    el.hidden = false;
    el.innerHTML = (erro ? '<strong class="form__msg--erro">' : "<span>") + esc(texto) +
      (erro ? "</strong>" : "</span>");
  }

  /* O POST já confirmou a gravação. Uma leitura posterior não pode desfazer
     essa confirmação nem incentivar a pessoa a repetir a mesma escrita. */
  function atualizarHistoricoAposGravar(resp, concluir) {
    function mensagem(e) { return explicarFalhaLeitura(e, "A alteração foi salva, mas não foi possível atualizar todo o histórico."); }
    return recarregarHistorico().then(function () {
      var aviso = resp.aviso, erro = null;
      if (aviso) {
        erro = new Error("resumo indisponível");
        if (["CONFIG_ILEGIVEL", "BASE_INCOMPLETA", "DADOS_ILEGIVEIS"].indexOf(aviso.codigo) >= 0 &&
            typeof aviso.erro === "string" && typeof aviso.orientacao === "string") {
          erro.message = aviso.erro + " " + aviso.orientacao;
          erro.persistente = true;
        }
      }
      concluir(erro ? mensagem(erro) : "");
    }, function (e) { concluir(mensagem(e)); });
  }

  function avisarExclusao(nome, alvo, aviso) {
    var el = document.getElementById("hist-filtroaviso");
    if (!el) return;
    el.hidden = false;
    el.innerHTML = '<strong>' + esc(nome) + "</strong> saiu do histórico · " +
      '<button class="linkbtn" id="hist-desfazer">desfazer</button>' +
      (aviso ? '<p class="form__msg--erro">' + esc(aviso) + '</p>' : "");
    var btn = document.getElementById("hist-desfazer");
    if (btn) btn.addEventListener("click", function () {
      btn.disabled = true;
      fetch("/api/base/excluir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.assign({ desfazer: true }, alvo))
      })
        .then(lerRespostaPainel)
        .then(function (resp) {
          return atualizarHistoricoAposGravar(resp, function (aviso) {
            avisoHistorico(nome + " foi restaurado no histórico." + (aviso ? " " + aviso : ""), !!aviso);
          });
        }, function (err) { btn.disabled = false; avisoHistorico("não consegui desfazer: " + porqueFalhou(err), true); });
    });
  }

  /* Recarrega o histórico E, se houver uma busca aberta, os produtos dela.
     A busca aberta vem de outra rota e fica numa variável — sem recarregá-la
     junto, excluir uma linha atualizava o resumo lá em cima e deixava a
     tabela idêntica, com a linha excluída ainda na tela. */
  function recarregarHistorico() {
    var pedidos = [
      fetch("/api/historico", { cache: "no-store" }).then(lerRespostaPainel)
    ];
    if (buscaAberta) {
      pedidos.push(
        fetch("/api/base/busca?quando=" + encodeURIComponent(buscaAberta.quando), { cache: "no-store" })
          .then(lerRespostaPainel)
          .then(function (d) {
            if (!Array.isArray(d.produtos)) throw new Error("o programa enviou uma busca incompleta");
            return d;
          })
      );
    }
    return Promise.all(pedidos).then(function (rs) {
      if (rs[1] && rs[1].produtos && buscaAberta) buscaAberta.produtos = rs[1].produtos;
      pintarHistorico(rs[0]);
    }).catch(function (e) { pintarHistorico({ erro: explicarFalhaLeitura(e, "Não foi possível carregar o histórico e a pesquisa.") }); throw e; });
  }

  /* Troca a sub-aba (Produtos / Buscas) reaproveitando o clique real, em vez de
     mexer nas classes na mão: assim o `aria-selected` e o painel escondido
     seguem uma lógica só. Abrir uma busca precisa disto — o clique acontece na
     tabela de Buscas e o resultado aparece na de Produtos; sem a troca, o
     usuário clica e "não acontece nada". */
  function verSubAba(qual) {
    var btn = document.querySelector('.hist__aba[data-alvo="hist-' + qual + '"]');
    if (btn && !btn.classList.contains("is-ativa")) btn.click();
  }

  /* O PLACAR DE UMA CONFERÊNCIA, com o que de fato foi julgado.
     "0 dos 35 candidatos serviram" saía para produtos em que NINGUÉM foi
     julgado: a conferência da busca de 01/10/2026 parou no meio, e 18 dos 79
     botões liam "não conferido" como "reprovado". O detalhe da conferência já
     separava os dois; o botão que leva até ele, não. */
  function proximoPassoDaConferencia(b, pedidoAtual) {
    if (b.conferenciaSituacao === "em andamento" || b.conferenciaSituacao === "com retomada solicitada") return "";
    if (b.conferenciaSituacao === "encerrada sem atualizar o histórico") return (b.publicados ? " · na aba Produtos, abra a conferência de um anúncio para ver os vereditos disponíveis; este registro não foi atualizado" : " · os vereditos disponíveis estão na lista de conferências da aba Buscar; este registro não foi atualizado");
    if (b.pedido === pedidoAtual) return " · para continuar sem refazer a busca, abra Buscar e use o botão de conferir fotos se houver produtos aguardando fotos; ele consome o uso pago da sua conta do Claude (assinatura ou créditos de API) e leva alguns minutos por produto";
    return " · esta linha permanece arquivada; uma nova busca em Buscar gera outro registro, leva minutos na internet e, com Refino de visão ligado, consome o uso pago da sua conta do Claude (assinatura ou créditos de API)";
  }
  function fraseDoPlacar(c) {
    var n = c.candidatos || 0;
    var j = typeof c.julgados === "number" ? c.julgados : n;
    if (!n) return "sem candidatos para conferir";
    if (n === 1) return !j ? "o candidato ainda não foi conferido" : (c.aprovados ? "o candidato serviu" : "o candidato não serviu");
    if (!j) return "nenhum dos " + n + " candidatos foi conferido";
    if (j < n) return c.aprovados + " dos " + j + " conferidos serviram (de " + n + " candidatos)";
    return c.aprovados + " dos " + n + " candidatos serviram";
  }

  /* A FRASE DA FAIXA DE CONFERÊNCIAS — de onde é cada uma, contada uma a uma.
     Dizia "em buscas que não estão mais no histórico" para todas ou para
     nenhuma, conforme a base estivesse vazia. O servidor diz agora, por
     conferência, se o produto está na base e se é da busca de agora. */
  function fraseDaFaixa(lista) {
    var naBase = 0, cortados = 0, aArquivar = 0, fora = 0, desconhecidos = 0;
    lista.forEach(function (c) {
      if (c.naBase) naBase++;
      else if (c.naBase === false && c.daBuscaAtual && c.viraramCard) aArquivar++;
      else if (c.naBase === false && c.daBuscaAtual) cortados++;
      /* "fora do histórico" só quando o servidor DISSE que não está em lugar
         nenhum; sem a informação, a frase não afirma nada sobre esta */
      else if (c.naBase === false && c.daBuscaAtual === false) fora++;
      else desconhecidos++;
    });
    var semJulgados = lista.filter(function (c) { return c.julgados === 0; }).length;
    var cabeca = "<strong>" + lista.length + "</strong> " +
      (lista.length === 1 ? "produto com registro de conferência" : "produtos com registros de conferência") +
      (semJulgados ? " · " + semJulgados + " ainda sem candidatos conferidos" : "");
    if (!cortados && !aArquivar && !fora && !desconhecidos) return cabeca + ": ";
    var partes = [];
    if (naBase) partes.push(naBase + " no histórico");
    if (desconhecidos) partes.push(desconhecidos + " sem saber se ainda estão no histórico (a base não pôde ser lida)");
    if (cortados) partes.push(cortados + " da busca exibida sem card (o histórico guarda só os que viraram)");
    if (aArquivar) partes.push(aArquivar + " da busca exibida, fora do histórico");
    if (fora) partes.push(fora + " fora do histórico (produtos cortados ou de buscas removidas)");
    var juntas = partes.length > 1
      ? partes.slice(0, -1).join(", ") + " e " + partes[partes.length - 1]
      : partes[0];
    return cabeca + " — " + juntas + ": ";
  }

  /* ── A CONFERÊNCIA DE UM PRODUTO ──────────────────────────────────────────
     Mostra a ficha (o que o produto exige) e os candidatos que a busca por
     imagem trouxe, com o veredito de cada um. Lê /api/conferencia, que vai
     direto em dados/resultados/ — de propósito: a conferência é um trabalho
     caro que ficava invisível até a esteira remontar o painel, e não havia
     como voltar a olhá-la depois. */
  /* As conferências já feitas, listadas no topo do Histórico.
     Um produto cortado por pouca visita ou por margem não aparece na lista de
     publicados — e levava junto a conferência dele, que é exatamente onde se vê
     POR QUE ele não deu certo. Esta faixa dá o caminho para todas. */
  var leituraDaLista=document.createElement("p"),consultaDaLista=false;
  leituraDaLista.className="conf__feitas";leituraDaLista.setAttribute("role","status");leituraDaLista.textContent="Lendo as conferências guardadas…";
  var lugarDaLeitura=document.getElementById("hist-filtroaviso");
  if(lugarDaLeitura&&lugarDaLeitura.parentNode)lugarDaLeitura.parentNode.insertBefore(leituraDaLista,lugarDaLeitura);
  var relogioDaLista=setInterval(function(){
    if(consultaDaLista)return;consultaDaLista=true;
    fetch("/api/conferencia-progresso",{cache:"no-store"}).then(function(r){return r.json();}).then(function(p){
      if(p.rodando&&p.total!=null)leituraDaLista.textContent=(p.etapa==="placares"?"Atualizando placares: ":"Lendo arquivos guardados: ")+p.lidos+" de "+p.total+".";
    }).catch(function(){}).then(function(){consultaDaLista=false;});
  },500);
  function encerrarLeituraDaLista(){clearInterval(relogioDaLista);if(leituraDaLista.parentNode)leituraDaLista.parentNode.removeChild(leituraDaLista);}
  fetch("/api/conferencia", { cache: "no-store" })
    .then(lerRespostaPainel)
    /* ESPERA O HISTÓRICO, porque a frase depende dele. As duas rotas partem
       juntas e esta costumava chegar antes: sem a base ainda carregada, ela
       contava zero produtos e afirmava "em buscas que não estão mais no
       histórico" — com a manilha de 28/08 lá, na tabela logo abaixo (medido
       em 01/10/2026). */
    .then(function (d) {
      return Promise.resolve(historicoPronto).then(function () { return d; });
    })
    .then(function (d) {
      if (!Array.isArray(d.conferencias)) throw new Error("conferências incompletas");
      var lista = d.conferencias;
      encerrarLeituraDaLista();
      if (!lista.length) return;
      var alvo = document.getElementById("hist-filtroaviso");
      if (!alvo || !alvo.parentNode) return;
      var faixa = document.createElement("p");
      faixa.className = "conf__feitas";

      /* DUAS FONTES NA MESMA TELA, APRESENTADAS COMO UMA SÓ.
         Esta linha conta os arquivos de conferência em disco; a tabela logo
         abaixo conta a BASE. São coisas diferentes e podem discordar — a base
         pode ter sido limpa, ou vir de outra máquina, enquanto as conferências
         ficam. Quem testou em 27/08/2026 leu, na mesma rolagem: "0 buscas ·
         0 produtos", depois "60 produtos já tiveram os fornecedores conferidos
         um a um", depois "Nenhum produto na base ainda" — e escreveu a frase
         que resume o custo disso: "quando a tela mente uma vez, paro de
         acreditar nas outras".

         Nenhuma das três estava errada. O que faltava era dizer que elas falam
         de arquivos diferentes, e isso só precisa ser dito quando de fato
         divergem. */

      /* O botão dizia "MLB7079083936 · 8 de 35": um código de anúncio e dois
         números sem unidade. As exigências que a própria API já devolve
         dizem QUAL produto é ("par de brincos · argola retangular · cor
         dourada") sem que ninguém precise decorar id de anúncio — e "8 dos 35
         candidatos serviram" diz o que os dois números eram. */
      /* A FRASE NUM SPAN SÓ. A faixa é flex (os botões quebram linha), e
         dentro de um flex o <strong> do número e o texto solto viram dois
         itens: o "61" ficava sozinho numa linha e o resto da frase na de
         baixo (visto na tela em 01/10/2026). */
      faixa.innerHTML = "<span>" + fraseDaFaixa(lista) + "</span>" +
        lista.map(function (c) {
          var quem = (c.exigencias || []).length
            ? c.exigencias.join(" · ")
            : c.id;
          return '<button class="hist__conferir" data-id="' + esc(c.id) +
            '" data-nome="' + esc(quem) + '" title="anúncio ' + esc(c.id) + '">' +
            esc(quem) + " — " + fraseDoPlacar(c) +
            "</button>";
        }).join(" ");
      alvo.parentNode.insertBefore(faixa, alvo);
    })
    .catch(function () {
      encerrarLeituraDaLista();
      var alvo=document.getElementById("hist-filtroaviso");
      if(alvo&&alvo.parentNode){var aviso=document.createElement("p");aviso.className="conf__feitas";aviso.textContent="Não foi possível ler as conferências agora. Recarregue para tentar de novo.";alvo.parentNode.insertBefore(aviso,alvo);}
    });

  document.addEventListener("click", function (e) {
    var btnConf = e.target.closest && e.target.closest(".hist__conferir");
    if (!btnConf) return;
    var idConf = btnConf.dataset.id;
    var painel = document.getElementById("conf-painel");
    if (!painel) return;

    /* O PAINEL DA CONFERÊNCIA MORA NO HISTÓRICO, e o clique agora também vem
       da aba Buscar (da lista de cortados). Abrir sem trocar de aba encheria
       um painel invisível — o dado chegaria e ninguém veria, que é o defeito
       que este botão existe para corrigir. */
    /* A aba do painel de conferência é a que o próprio elemento declara em
       data-aba — perguntar a ele evita chumbar "historico" aqui e sair do ar
       no dia em que a tela mudar de lugar. */
    var abaDoPainel = (painel.closest("[data-aba]") || {}).dataset;
    if (typeof irParaAba === "function" && abaDoPainel && abaDoPainel.aba) {
      irParaAba(abaDoPainel.aba, true);
    }

    btnConf.disabled = true;
    painel.hidden = false;
    painel.innerHTML = '<p class="hist__sub">abrindo a conferência de ' + esc(btnConf.dataset.nome) + "…</p>";
    painel.scrollIntoView({ block: "start", behavior: "smooth" });

    fetch("/api/conferencia?id=" + encodeURIComponent(idConf), { cache: "no-store" })
      .then(lerRespostaPainel)
      .then(function (c) {
        painel.innerHTML = "";

        var topo = document.createElement("div");
        topo.className = "conf__topo";
        var h = document.createElement("h3");
        h.className = "conf__titulo";
        h.textContent = btnConf.dataset.nome;
        topo.appendChild(h);
        var fechar = document.createElement("button");
        fechar.className = "linkbtn";
        fechar.type = "button";
        fechar.textContent = "fechar";
        fechar.addEventListener("click", function () {
          painel.hidden = true; painel.innerHTML = ""; btnConf.disabled = false;
        });
        topo.appendChild(fechar);
        painel.appendChild(topo);

        if (!c.conferencia) {
          /* ERA UMA RECEITA DE TERMINAL, dentro da tela que mais precisa de
             ação: a pessoa abriu a conferência justamente porque quer conferir,
             e recebia um comando para copiar. Agora recebe o botão — e o aviso
             de que ele custa IA e minutos, que é o que a regra 8 exige de todo
             botão que gasta. */
          var caixa = document.createElement("div");
          caixa.className = "hist__sub";
          caixa.appendChild(document.createTextNode(
            "Este produto ainda não passou pela conferência de identidade. " +
            "Ela roda junto com a busca quando o refino está ligado (aba Regras da busca) — " +
            "ou agora, para os produtos desta busca: "));

          var tf = catalogoTarefas["conferir-ficha"] || {};
          var telaFicha = {
            estado: "conf-ficha-estado",
            classe: "tarefa__estado",
            rotulo: tf.titulo || "Conferir a identidade dos fornecedores",
            rodando: "Conferindo…",
            denovo: "Conferir de novo"
          };
          var btF = document.createElement("button");
          btF.type = "button";
          btF.className = "btn btn--ghost";
          btF.textContent = telaFicha.rotulo;
          btF.disabled = !capacidadeVisao || !capacidadeVisao.disponivel;
          if (btF.disabled) caixa.appendChild(document.createTextNode(avisoDaVisao()));
          if (tf.precisa) btF.title = tf.precisa;
          var estF = document.createElement("span");
          estF.id = telaFicha.estado;
          estF.className = telaFicha.classe;
          btF.addEventListener("click", function () {
            pedirTarefa("conferir-ficha", btF, telaFicha);
          });
          caixa.appendChild(btF);
          caixa.appendChild(estF);

          if (tf.precisa) {
            var custo = document.createElement("p");
            custo.className = "hist__sub";
            custo.textContent = "O que ele faz: " + tf.precisa + ".";
            caixa.appendChild(custo);
          }

          painel.appendChild(caixa);
          return;
        }

        /* a ficha, em português, antes de qualquer número: é o critério, e o
           ponto de todo o desenho é que ele seja legível e discutível */
        if (c.ficha) {
          var fichaEl = document.createElement("div");
          fichaEl.className = "conf__ficha";
          fichaEl.appendChild(cell("conf__ficha__oque", "é: " + (c.ficha.oQueE || "—")));
          var ul = document.createElement("ul");
          ul.className = "conf__exig";
          (c.ficha.obrigatorias || []).forEach(function (o) {
            var li = document.createElement("li");
            li.innerHTML = "<strong>" + esc(o.item) + "</strong> — " + esc(o.precisa) +
              (o.porque ? '<span class="hist__sub"> · ' + esc(o.porque) + "</span>" : "");
            ul.appendChild(li);
          });
          fichaEl.appendChild(ul);
          painel.appendChild(fichaEl);
        }

        /* O LADO DA VENDA. Sem ele a tabela é uma lista de preços de fornecedor,
           e a pergunta que se faz aqui é "tem margem?" — que precisa dos dois
           lados: o que o anúncio vende e o que o fornecedor cobra. */
        if (c.produto && c.produto.venda != null) {
          var venda = document.createElement("p");
          venda.className = "conf__venda";
          venda.innerHTML = "vende <strong>" + brl(c.produto.venda) + "</strong> no Mercado Livre" +
            (c.produto.palavra ? ' · achado pela palavra <strong>' + esc(c.produto.palavra) + "</strong>" : "") +
            (c.produto.categoria ? ' <span class="hist__sub">· ' + esc(c.produto.categoria) + "</span>" : "");
          painel.appendChild(venda);
        } else if (c.produto && c.produto.semVenda) {
          /* SEM VENDA, A COLUNA DE MARGEM FICA EM BRANCO — e tem de dizer por quê.
             Até 01/10/2026 esta linha simplesmente não aparecia, e cada candidato
             ganhava um "—" na margem sem explicação: o aprovado de R$ 2,09 de um
             berloque do Histórico parecia não ter margem, quando a venda dele
             (R$ 54) estava guardada na base e só não chegava aqui. A venda agora
             chega; esta linha fica para o caso em que ela de fato não existe. */
          var semVenda = document.createElement("p");
          semVenda.className = "conf__venda conf__semvenda";
          semVenda.textContent = "Sem preço de venda: " + c.produto.semVenda +
            ". Por isso a coluna de margem fica em branco — não é margem ruim, é margem que não dá para calcular.";
          painel.appendChild(semVenda);
        }

        var exig = (c.conferencia.exigencias || []).slice(0, 3);

        /* O PLACAR AFIRMAVA MAIS DO QUE A CONFERÊNCIA CONFERIU.
           Dizia "0 de 77 candidatos cumprem as 3 exigências" — e 57 daquelas 77
           linhas estavam EM BRANCO, sem veredito nenhum. Quem lê "0 de 77"
           entende "olhei os 77 e nenhum serve"; o que aconteceu foi "olhei 20".
           Medido em 27/08/2026 por quem contou linha por linha, e a conclusão
           dele é a que importa: "o placar contamina os 20 bons — se branco vira
           reprovado, não tenho como saber quais números dela valem".

           A célula por exigência SEMPRE soube a diferença: "–" é não conferido,
           "✗" é não cumpre. Era só o resumo que somava os dois no mesmo saco.

           A dúvida entra pelo mesmo motivo. Um candidato com "?" numa exigência
           está aprovado pela esteira, e isso é uma escolha defensável — mas
           esconder que 12 dos 13 aprovados têm dúvida em alguma coluna faz o
           placar valer mais do que ele suporta. */
        var julgados = c.candidatos.filter(function (x) {
          var v = x.veredito;
          return !!v && ((Array.isArray(v.falhou) && Array.isArray(v.duvida)) ||
            typeof v.aprovado === "boolean" || (v.falhou || []).length || (v.duvida || []).length || (v.cumpre || []).length);
        });
        var comDuvida = julgados.filter(function (x) {
          return x.aprovado && ((x.veredito.duvida || []).length > 0);
        }).length;

        var aprovadosAtuais = julgados.filter(function (x) { return x.aprovado; }).length;
        var resumo = document.createElement("p");
        resumo.className = "conf__resumo";
        var frase;
        if (!julgados.length) {
          frase = "Nenhum dos " + c.candidatos.length + " candidatos foi conferido ainda" +
            (exig.length ? " contra as " + exig.length + " exigências" : "");
        } else if (julgados.length < c.candidatos.length) {
          frase = julgados.length + " dos " + c.candidatos.length + " candidatos foram conferidos" +
            (exig.length ? " contra as " + exig.length + " exigências" : "") + " — " +
            (aprovadosAtuais === 0 ? "nenhum cumpre"
              : aprovadosAtuais + " cumpre" + (aprovadosAtuais > 1 ? "m" : "")) +
            ". Os outros " + (c.candidatos.length - julgados.length) + " ficaram sem veredito";
        } else {
          frase = aprovadosAtuais + " de " + c.candidatos.length +
            " candidatos da busca cumprem as " + exig.length + " exigências";
        }
        if (comDuvida) {
          frase += " · " + comDuvida + (comDuvida === 1
            ? " deles passou com dúvida em alguma exigência"
            : " deles passaram com dúvida em alguma exigência");
        }
        /* "cumprem as exigências" é a foto e a ficha. A conta da busca pode ter
           tirado o mesmo fornecedor depois, pela opção de compra ou pela
           medida: o resumo diz isso, senão "1 de 1 cumprem" ficava ao lado de
           uma linha "fora da conta" (LUC-508, revisão de página r2) */
        var foraDaContaN = julgados.filter(function (x) { return x.aprovado && !!x.foraDaConta; }).length;
        if (foraDaContaN) {
          frase += " · " + (foraDaContaN === 1
            ? "1 deles saiu da conta: a opção de compra (ou a medida) dele não foi confirmada como a do produto"
            : foraDaContaN + " deles saíram da conta: a opção de compra (ou a medida) deles não foi confirmada como a do produto");
        }
        resumo.textContent = frase +
          (c.conferencia.quando ? " · " + dataCurta(c.conferencia.quando) : "") +
          (c.conferencia.modelo ? " · " + c.conferencia.modelo : "") +
          (c._fonte ? " · " + c._fonte : "");
        painel.appendChild(resumo);

        /* Quando o custo é o "De R$ X" da vitrine, a margem sai OTIMISTA: a
           vitrine é o piso da faixa de variantes. Dizer isso é a diferença
           entre um número honesto e um número bonito. */
        var temVitrine = c.candidatos.some(function (x) { return x.custoOrigem === "vitrine"; });
        if (temVitrine) {
          painel.appendChild(cell("conf__aviso",
            "⚠ o custo abaixo é o preço de VITRINE da JoomPro — o piso da faixa de variantes. " +
            "A margem sai por cima dele, então é o TETO: o preço que vale a conta é medido por " +
            "variante quando a esteira roda."));
        }

        /* mesma tabela do card: uma coluna por exigência */
        /* `conf__tabela` acrescenta UMA coluna ao grid do card: aqui custo e
           margem são colunas separadas, enquanto no card o custo mora dentro
           da célula do fornecedor. Sem a coluna a mais, a última exigência cai
           para a linha de baixo e o rótulo aparece solto no meio da tabela. */
        var cab = document.createElement("div");
        cab.className = "supp__thead conf__tabela";
        cab.style.setProperty("--reqs", exig.length);
        cab.appendChild(cell("supp__th", "candidato"));
        cab.appendChild(cell("supp__th supp__th--num", "custo"));
        cab.appendChild(cell("supp__th supp__th--num", "margem"));
        exig.forEach(function (nome) { cab.appendChild(cell("supp__th supp__th--req", nome)); });
        painel.appendChild(cab);

        var lista = document.createElement("ul");
        lista.className = "supp__list supp__list--tabela conf__lista";
        lista.style.setProperty("--reqs", exig.length);

        c.candidatos.slice().sort(function (x, y) {
          /* aprovados primeiro, e dentro deles o mais barato — a mesma ordem
             que a esteira usa para escolher o destaque */
          if (x.aprovado !== y.aprovado) return x.aprovado ? -1 : 1;
          return (x.precoVitrine == null ? Infinity : x.precoVitrine) -
                 (y.precoVitrine == null ? Infinity : y.precoVitrine);
        }).forEach(function (cd) {
          var li = document.createElement("li");
          var linha = document.createElement("div");
          /* fornecedor que a conta recusou (opção ou medida): a foto pode ter
             aprovado, mas a linha não fica com o fundo de "serve" (LUC-508) */
          linha.className = "supp__row supp__row--fora" + (cd.aprovado && !cd.foraDaConta ? " conf__ok" : "");

          var head = document.createElement("span");
          head.className = "supp__head supp__head--forn";
          head.appendChild(parDeFotosEl(c.fotoAlvo, cd.imagem,
            { vazioVisivel: true, produtoId: c.id || idConf, fornecedorUrl: cd.url }));
          /* A URL vem PRONTA do servidor (nucleo/links.js). Montar host aqui
             quebraria a trava de CI que existe para o link de afiliado nunca
             escapar do núcleo — e um link montado à mão é um link sem a marca
             de parceria, ou seja, uma venda que não credita ninguém. */
          if (cd.url) {
            var ab = document.createElement("a");
            ab.className = "supp__open";
            ab.href = cd.url;
            ab.target = "_blank"; ab.rel = "noopener";
            ab.textContent = "abrir ↗";
            head.appendChild(ab);
          }
          linha.appendChild(head);

          var custoCel = cell("supp__margem num", cd.custo == null ? "—" : brl(cd.custo));
          /* no celular o cabeçalho some e o número leva o nome ao lado (styles.css, LUC-269) */
          custoCel.setAttribute("data-rotulo", "custo");
          if (cd.custoOrigem) custoCel.title = "custo " + cd.custoOrigem +
            (cd.custoOrigem === "vitrine" ? " — piso da faixa, não o preço medido" : "");
          linha.appendChild(custoCel);

          var margemCel = cell("supp__margem num", cd.margemPct == null ? "—" : pctFmt(cd.margemPct) + (cd.quantidadeAConfirmar ? " · a confirmar" : ""));
          margemCel.setAttribute("data-rotulo", "margem");
          if (cd.foraDaConta) {
            margemCel.title = "sem margem: este fornecedor saiu da conta — a opção de compra (ou a medida) dele não foi confirmada como a do produto";
          } else if (cd.margemPct == null && c.produto && c.produto.semVenda) {
            margemCel.title = "sem preço de venda — " + c.produto.semVenda;
          }
          linha.appendChild(margemCel);

          exig.forEach(function (nome) {
            linha.appendChild(celulaExigencia(nome, cd.veredito));
          });

          if (cd.foraDaConta) {
            linha.appendChild(cell("supp__falta", "fora da conta: " + cd.foraDaConta));
          }
          if (cd.veredito && (cd.veredito.falhou || []).length) {
            linha.appendChild(cell("supp__falta",
              "não serve: " + cd.veredito.falhou.join(" · ") +
              (cd.veredito.nota ? " (" + cd.veredito.nota + ")" : "")));
          }
          li.appendChild(linha);
          lista.appendChild(li);
        });
        painel.appendChild(lista);

        if (c.nota) painel.appendChild(cell("hist__sub", c.nota));
      })
      .catch(function (err) {
        painel.innerHTML = '<p class="form__msg--erro">' +
          esc(explicarFalhaLeitura(err, "Não foi possível abrir a conferência.")) + "</p>";
        btnConf.disabled = false;
      });
  });

  pintarHistorico(null);
  var historicoPronto = fetch("/api/historico", { cache: "no-store" })
    .then(lerRespostaPainel)
    .then(pintarHistorico)
    .catch(function (e) {
      /* sem servidor o painel ainda abre pelo data.js; o histórico é que exige
         o disco, então ele avisa em vez de sumir sem explicação */
      pintarHistorico({ erro: explicarFalhaLeitura(e, "Não foi possível carregar o histórico e a pesquisa.") });
    });

  /* filtro por texto e por veredito na aba Pesquisa */
  var pesqFiltro = document.getElementById("pesq-filtro");
  if (pesqFiltro) {
    pesqFiltro.addEventListener("input", function () {
      filtroPalavra = pesqFiltro.value.trim().toLowerCase();
      pintarHistorico(null);
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll("#pesq-chips .hist__chip"), function (chip) {
    chip.addEventListener("click", function () {
      Array.prototype.forEach.call(document.querySelectorAll("#pesq-chips .hist__chip"), function (o) {
        o.classList.remove("is-ativa");
      });
      chip.classList.add("is-ativa");
      filtroVeredito = chip.dataset.veredito || "";
      pintarHistorico(null);
    });
  });

  /* ─────────────  REGRAS DA BUSCA  ───────────── */

  /* ─────────────  CONEXÕES  ─────────────
     Três serviços, três estados possíveis, e o comando que resolve cada um.
     Sem isso, "o painel está sem demanda" era um mistério que só o log de um
     script respondia. */

  /* O comando do cartão é o do que está FALTANDO. Com a conexão principal de
     pé e um lado secundário caído (a busca por foto da Joom Pulse), `c.comando`
     vem nulo — e sem isto o cartão apontaria o problema sem dizer o que fazer. */
  function cmdDoCartao(c) {
    return c.comando || (c.foto && !c.foto.ligado ? c.foto.comando : null) || null;
  }

  /* REGRA 8: A CONEXÃO QUE TEM CONSERTO AUTOMÁTICO VIRA BOTÃO.
     Mesma leitura de `cmdDoCartao`, um andar acima: o servidor manda um id da
     lista fechada quando existe tarefa capaz de resolver, e manda comando só
     quando NÃO existe. Os dois nunca vêm juntos, então quem tem `tarefa` não
     desenha caixa de copiar — e quem tem `comando` diz por que não é botão.

     Até 27/08/2026 estes dois lugares (a aba e o portão de pré-voo) eram os
     últimos do painel que mandavam copiar `node scripts/…`. Eram também os
     primeiros que alguém recém-instalado via: para entrar na JoomPro era
     preciso descobrir o que é um terminal, achar a pasta e colar a linha. */
  function tarefaDoCartao(c) {
    return c.tarefa || (c.foto && !c.foto.ligado ? c.foto.tarefa : null) || null;
  }

  /* Por que ESTE cartão não oferece uma tarefa. O servidor conhece o motivo;
     a instalação incompleta recebe a orientação própria de reinício, enquanto
     outros casos sem botão mostram o motivo junto do comando. */
  function porqueNaoBotao(c) {
    return c.porqueNaoBotao ||
      (c.foto && !c.foto.ligado ? c.foto.porqueNaoBotao : null) || "";
  }

  /* Comando fica inteiro e em fonte de código, sem quebra no hífen. */
  function comandoInteiro(html) {
    return String(html).replace(/node scripts\/[\w.-]+\.js(?: --[\w-]+)*|--[a-z][\w-]*/g, function (m) {
      return '<span class="conex__trecho-cmd">' + m + "</span>";
    });
  }

  function linkCriarConta(chave) {
    return '<p>Ainda não tem conta? <a class="linkbtn" target="_blank" rel="noopener" href="' +
      (chave === "joomPro" ? '/ir/conta-joompro' : '/ir/assinatura') + '">Criar minha conta ' +
      (chave === "joomPro" ? 'JoomPro' : 'Joom Pulse') + '</a></p>';
  }
  /* O TOPO RECOLHE QUANDO AS DUAS CONTAS ESTÃO LIGADAS (12/11/2026).
     Mesmos três estados dos cartões, e a mesma regra: verde é afirmação. O
     topo só fica compacto quando o servidor ACEITOU as duas sessões — conta
     caída, primeira visita ou resposta que ainda não veio mantêm a
     apresentação e o botão de criar conta abertos, como sempre foram.
     Quem abriu ou fechou a dobra à mão manda nela dali em diante. */
  var sobreMexido = false;
  (function () {
    var resumo = document.querySelector("#sobre > summary");
    if (resumo) resumo.addEventListener("click", function () { sobreMexido = true; });
    var bt = document.getElementById("andamento-etapas");
    if (bt) bt.addEventListener("click", function () {
      var caixa = document.getElementById("andamento");
      if (!caixa) return;
      var aberta = caixa.classList.toggle("is-etapas-abertas");
      bt.setAttribute("aria-expanded", aberta ? "true" : "false");
      bt.textContent = aberta ? "Esconder as etapas da busca" : "Ver as etapas da busca";
    });
  })();
  var ITENS_DO_TOPO = [{ nome: "Joom Pulse", chave: "joomPulse" }, { nome: "JoomPro", chave: "joomPro" }];
  /* `d` nulo = a leitura das conexões FALHOU. O topo aparece em todas as abas:
     se ele ficasse com o último "conectada" em verde enquanto a aba Conexões
     diz "não conseguiu verificar", seria um verde que ninguém mediu. */
  function pintarTopo(itens, d) {
    var estado = document.getElementById("topo-estado");
    var sobre = document.getElementById("sobre");
    var todas = true;
    var html = itens.map(function (i) {
      var c = (d && d[i.chave]) || {};
      /* a Joom Pulse pode estar ligada sem a busca por foto: dizer só
         "conectada" seria afirmar sobre um lado tendo conferido o outro */
      var semFoto = !!(c.ligado && c.foto && !c.foto.ligado);
      var e = !d ? "incerto" : !c.ligado ? "off" : (c.incerto || semFoto) ? "incerto" : "on";
      if (e !== "on") todas = false;
      /* `incerto` cobre dois estados do servidor: medindo agora (`medindo`) e
         "não foi possível confirmar". Só o primeiro é andamento. */
      return '<span class="topo__conexao topo__conexao--' + e + '">' + esc(i.nome) +
        (!d ? ": não verificada" : e === "on" ? " conectada" : e === "off" ? " desconectada"
          : c.incerto ? (c.medindo ? ": verificando…" : ": não confirmada")
          : " conectada, sem a busca por foto") + "</span>";
    }).join("");
    if (estado) { estado.innerHTML = html; estado.hidden = false; }
    document.body.classList.toggle("is-conectado", todas);
    if (sobre && !sobreMexido) sobre.open = !todas;
  }

  function pintarConexoes(d) {
    var grade = document.getElementById("conex-grade");
    var meta = document.getElementById("conex-meta");
    if (!grade) return;

    var itens = [
      { nome: "Joom Pulse", chave: "joomPulse", oque: "demanda, preço e avaliações" },
      { nome: "JoomPro", chave: "joomPro", oque: "custo de importação" }
    ];

    pintarTopo(itens, d);

    grade.innerHTML = itens.map(function (i) {
      var c = d[i.chave] || {};
      var idTarefa = tarefaDoCartao(c);
      var info = catalogoTarefas[idTarefa] || {};
      /* TRÊS ESTADOS, E NÃO DOIS: o servidor aceitou (on), recusou (off), ou
         ainda não respondeu (incerto). O terceiro não bloqueia a busca — o
         portão de pré-voo lê só `ligado` — e não se pinta de verde: verde é
         afirmação, e nada foi medido ainda. */
      var estadoCartao = !c.ligado ? "off" : c.incerto ? "incerto" : "on";
      return '<div class="conex__cartao conex__cartao--' + estadoCartao + '">' +
        '<p class="conex__nome"><span class="conex__ponto" aria-hidden="true"></span>' + esc(i.nome) + "</p>" +
        '<p class="conex__oque">' + esc(i.oque) + "</p>" +
        '<p class="conex__detalhe">' + esc(c.detalhe || "—") + "</p>" + (!c.ligado ? linkCriarConta(i.chave) : "") +
        (c.via ? '<p class="conex__via">' + comandoInteiro(esc(c.via)) + "</p>" : "") +
        /* Uma conexão pode servir a mais de uma coisa e estar de pé só para
           uma delas — é o caso da Joom Pulse, cujo MCP dá demanda mas não faz
           busca por imagem. Dizer só "ligado" ali é afirmar sobre um lado
           tendo conferido o outro. */
        (c.foto && !c.foto.ligado
          ? '<p class="conex__parcial">' + esc(c.foto.detalhe) + "</p>"
          : "") +
        (idTarefa
          ? (info.precisa ? '<p class="conex__aviso">' + esc(info.precisa) + "</p>" : "") +
            '<div class="tarefa__acao">' +
              '<button type="button" class="btn btn--go conex__ir" ' +
                'data-tarefa="' + esc(idTarefa) + '" data-chave="' + esc(i.chave) + '">' +
                esc(info.titulo || "Conectar agora") +
              "</button>" +
              '<span class="tarefa__estado" id="conex-estado-' + esc(i.chave) + '" ' +
                'role="status" aria-live="polite"></span>' +
            "</div>"
          : cmdDoCartao(c) === "npm install"
            ? '<p class="conex__manual">' + AVISO_INSTALACAO + "</p>"
          : cmdDoCartao(c)
            ? '<code class="conex__cmd">' + esc(cmdDoCartao(c)) + "</code>" +
              '<button type="button" class="conex__copiar" data-cmd="' + esc(cmdDoCartao(c)) + '">copiar comando</button>' +
              /* NÃO É BOTÃO QUE FALTOU. Sem esta linha, o cartão que continua
                 mandando ao terminal parece o cartão esquecido — e a próxima
                 pessoa "conserta" transformando num botão que ficaria rodando
                 para sempre à espera de um teclado. */
              (porqueNaoBotao(c)
                ? '<p class="conex__manual">' + comandoInteiro(esc(porqueNaoBotao(c))) + "</p>" : "")
            : "") +
        "</div>";
    }).join("");

    /* O clique da conexão. Cada cartão carrega o id da tarefa no próprio
       elemento, então esta ligação não precisa saber quais conexões existem —
       ela funciona igual no dia em que entrar a quarta. */
    Array.prototype.forEach.call(grade.querySelectorAll(".conex__ir"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-tarefa");
        pedirTarefa(id, b, telaDaConexao("conex", b.getAttribute("data-chave"), id));
      });
    });

    /* Copiar em vez de selecionar à mão: o comando é a única coisa que a pessoa
       precisa levar daqui para o terminal.

       O writeText REJEITA quando o clique não carrega gesto do usuário, e
       http://localhost nem sempre conta como origem segura. Nos dois casos a
       saída é a mesma e não é um beco: seleciona o comando e diz o atalho. */
    Array.prototype.forEach.call(grade.querySelectorAll(".conex__copiar"), function (b) {
      var voltar;
      function diz(texto, ok) {
        b.textContent = texto;
        if (ok) b.setAttribute("data-feito", "1"); else b.removeAttribute("data-feito");
        clearTimeout(voltar);
        voltar = setTimeout(function () {
          b.textContent = "copiar comando";
          b.removeAttribute("data-feito");
        }, 2400);
      }

      function selecionar() {
        var cod = b.previousElementSibling;
        if (!cod || !window.getSelection) { diz("selecione o comando acima"); return; }
        var faixa = document.createRange();
        faixa.selectNodeContents(cod);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(faixa);
        diz("selecionado — Ctrl+C");
      }

      b.addEventListener("click", function () {
        var texto = b.getAttribute("data-cmd") || "";
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(texto).then(function () { diz("copiado", true); }, selecionar);
          return;
        }
        selecionar();
      });
    });

    /* Quando cada número foi medido. É a diferença entre "o painel está errado"
       e "o painel está velho" — duas conversas completamente diferentes. */
    if (meta) {
      var m = d.medicoes || {};
      var partes = [];
      if (m.visitas) partes.push("estado das visitas atualizado " + m.visitas);
      if (m.avaliacoes) partes.push("avaliações " + m.avaliacoes);
      if (m.comissoes) partes.push("comissões " + m.comissoes);
      if (m.painel) partes.push("painel montado " + m.painel);
      meta.textContent = partes.length ? partes.join(" · ") : "nada medido ainda";
    }
  }

  /* ── PRÉ-VOO: as conexões ditas na aba de quem vai buscar ──
     O estado das três conexões já existia, mas só na aba "Conexões".
     Quem estava em "Buscar" — todo mundo, é a aba de entrada — clicava,
     esperava e não recebia nada: a busca não tinha de onde tirar número e a
     tela não dizia isso em lugar nenhum. O aviso vive ONDE a decisão é
     tomada, e some sozinho quando está tudo de pé. */

  /* Qual conexão quebra o quê: a mensagem tem de dizer o que você PERDE, não
     o nome do serviço que caiu. "JoomPro fora" não significa nada para quem
     só quer saber se o produto fecha conta. */
  /* Sem "e" dentro de cada papel: eles entram numa lista que já usa "e" como
     último separador, e "o custo de importação e a demanda e o preço" vira
     uma frase que ninguém consegue ler de primeira. */
  var PAPEL_CONEXAO = {
    joomPro:      "o custo de importação",
    joomPulse:    "a demanda do mercado"
  };

  var NOME_CONEXAO = {
    joomPulse:    "Joom Pulse",
    joomPro:      "JoomPro"
  };

  /* "a, b e c" — o join(" e ") entregava "a e b e c". */
  function listaEmPortugues(itens) {
    if (itens.length <= 1) return itens[0] || "";
    return itens.slice(0, -1).join(", ") + " e " + itens[itens.length - 1];
  }

  /* O pré-voo virou PORTÃO em 19/08. Ele avisava que a busca ia rodar
     incompleta e deixava buscar assim: o resultado vinha sem demanda, ou sem
     custo — e sem custo não existe margem, que é a única pergunta que o painel
     responde. Uma busca gasta minutos de esteira; descobrir no fim que faltava
     conectar é o pior lugar para descobrir. Agora o formulário só aparece com
     as três de pé.

     Falha ao MEDIR não tranca nada: não saber o estado das conexões é
     diferente de saber que elas caíram. */
  /* Erguido pelo botão "já conectei" e consumido na pintura seguinte: sem
     isto, conferir com o estado inalterado redesenha a mesma caixa e o clique
     parece não ter feito nada. */
  var conferidoAgora = false;

  function pintarPrevoo(d, naoDeuParaMedir) {
    function bloquearBusca(bloquear) {
      if (!form) return;
      form.hidden = false;
      var campos = form.querySelectorAll("input, button");
      Array.prototype.forEach.call(campos, function (campo) {
        if (bloquear) { if (!campo.disabled) campo.dataset.travaConexao = "1"; campo.disabled = true; }
        else if (campo.dataset.travaConexao) { campo.disabled = false; delete campo.dataset.travaConexao; }
      });
      var drop = document.getElementById("drop");
      if (drop) { drop.inert = bloquear; drop.setAttribute("aria-disabled", String(bloquear)); }
    }
    conexoesAtuais = naoDeuParaMedir ? null : d;
    var caixa = document.getElementById("prevoo");
    var form = document.getElementById("search-form");
    var titulo = document.getElementById("composer-h");
    if (!caixa) return;

    function liberar() {
      caixa.hidden = true;
      caixa.innerHTML = "";
      bloquearBusca(false);
      if (titulo) titulo.textContent = "Procurar produto";
    }

    if (naoDeuParaMedir) { liberar(); return; }

    var caidas = Object.keys(PAPEL_CONEXAO).filter(function (k) {
      return !(d[k] || {}).ligado;
    });

    if (!caidas.length) { liberar(); return; }

    var precisaInstalar = caidas.some(function (k) { return (d[k] || {}).comando === "npm install"; });
    bloquearBusca(true);
    if (titulo) titulo.textContent = precisaInstalar ? "Conclua a instalação antes de procurar" : "Conecte antes de procurar";

    caixa.hidden = false;
    caixa.className = "prevoo prevoo--trava";
    var papeis = listaEmPortugues(caidas.map(function (k) { return PAPEL_CONEXAO[k]; }));

    /* Com pelo menos uma conexão que o próprio painel liga, o texto de cima
       deixa de mandar a pessoa ao terminal. Ele muda com o que está caído em
       vez de descrever os dois casos de uma vez: "rode o comando (ou clique)"
       é a frase que não ajuda ninguém. */
    var temBotao = caidas.some(function (k) { return (d[k] || {}).tarefa; });
    var soBotao = caidas.every(function (k) { return (d[k] || {}).tarefa; });

    caixa.innerHTML =
      '<p class="prevoo__titulo">' +
        (precisaInstalar ? "A busca aguarda a instalação" : (caidas.length > 1 ? "Faltam " : "Falta ") + esc(papeis)) +
      "</p>" +
      '<p class="prevoo__lead">' +
        (precisaInstalar ? AVISO_INSTALACAO : "Para liberar o campo de busca e o envio de foto abaixo, entre nas contas indicadas. " +
        (soBotao
          ? "Ligue " + (caidas.length > 1 ? "cada uma " : "") + "aqui mesmo — " +
            "leva menos tempo do que descobrir no fim de uma busca que faltava."
          : temBotao
            ? "Ligue aqui o que dá para ligar aqui; o resto está logo abaixo, " +
              "com o motivo de não ser um botão."
            : "Siga a orientação abaixo e confira de novo antes de buscar.")) +
      "</p>" +
      '<ul class="prevoo__lista">' +
        caidas.map(function (k) {
          var c = d[k] || {};
          var idTarefa = c.tarefa || null;
          var info = catalogoTarefas[idTarefa] || {};
          return "<li><strong>" + esc(NOME_CONEXAO[k]) + "</strong> — " +
            esc(c.comando === "npm install" ? "aguardando instalação" : c.detalhe || "fora do ar") + linkCriarConta(k) +
            (idTarefa
              ? (info.precisa ? '<p class="conex__aviso">' + esc(info.precisa) + "</p>" : "") +
                '<div class="tarefa__acao">' +
                  '<button type="button" class="btn btn--go prevoo__ir" ' +
                    'data-tarefa="' + esc(idTarefa) + '" data-chave="' + esc(k) + '">' +
                    esc(info.titulo || "Conectar agora") +
                  "</button>" +
                  '<span class="tarefa__estado" id="prevoo-estado-' + esc(k) + '" ' +
                    'role="status" aria-live="polite"></span>' +
                "</div>"
              : c.comando === "npm install"
                ? ""
              : c.comando
                ? '<code class="conex__cmd">' + esc(c.comando) + "</code>" +
                  (c.porqueNaoBotao
                    ? '<p class="conex__manual">' + comandoInteiro(esc(c.porqueNaoBotao)) + "</p>" : "")
                : "") +
            "</li>";
        }).join("") +
      "</ul>" +
      (conferidoAgora
        ? '<p class="prevoo__nota">conferido agora — o estado acima é o de agora há pouco</p>'
        : "") +
      '<div class="prevoo__acoes">' +
        '<button type="button" class="btn btn--ghost" id="prevoo-conferir">Conferir de novo</button>' +
        '<button type="button" class="linkbtn" id="prevoo-ver">abrir Conexões</button>' +
      "</div>";

    var verBtn = document.getElementById("prevoo-ver");
    if (verBtn) verBtn.addEventListener("click", function () { irParaAba("conexoes"); });

    /* O portão liga a conexão sem sair da aba de quem ia buscar. Quando a
       última subir, `medirConexoes` chama esta função de novo, `caidas` fica
       vazia e o `liberar()` abre o formulário — o botão fecha o próprio
       portão. */
    Array.prototype.forEach.call(caixa.querySelectorAll(".prevoo__ir"), function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-tarefa");
        pedirTarefa(id, b, telaDaConexao("prevoo", b.getAttribute("data-chave"), id));
      });
    });

    /* Sem isto, reconectar exigia F5 — e quem acabou de rodar o comando no
       terminal não tem por que adivinhar que a tela não se atualiza sozinha. */
    conferidoAgora = false;

    var deNovo = document.getElementById("prevoo-conferir");
    if (deNovo) {
      deNovo.addEventListener("click", function () {
        deNovo.disabled = true;
        deNovo.textContent = "conferindo…";
        medirConexoes(true);
      });
    }
  }

  /* O CARTÃO DE CONEXÃO MENTIA ATÉ O F5.
     Medido em teste controlado em 27/08/2026: com a aba Conexões aberta na
     tela, a sessão foi arrancada do disco e o cartão continuou VERDE, dizendo
     "extraída há 9 h", por mais de 40 segundos. Só o F5 contava a verdade.

     O contraste é o que denuncia: a faixa de queda percebe em ~3 s e se limpa
     sozinha; o cartão ao lado não faz nem uma coisa nem outra. Duas partes do
     mesmo painel, dois pesos — e a que fica verde por engano é justamente a
     que a pessoa consulta para saber se pode confiar no resto.

     Remedia só com a aba Conexões aberta. Desde que o topo mostra o estado
     das contas em TODAS as abas (PR #160), isso deixava "conectada" em verde
     para quem ficava em Buscar com a sessão já caída (LUC-412). Agora remede
     em qualquer aba enquanto a página está à vista, e para quando ela fica
     escondida (outra aba do navegador, janela minimizada): aí ninguém está
     olhando, e bater no servidor a cada quinze segundos é gastar a bateria de
     quem deixou o painel aberto num canto. Voltar à página mede na hora.
     Cada volta não pergunta aos serviços: /api/conexoes responde do que já
     mediu e só consulta a JoomPro e a Joom Pulse quando a medida envelhece
     (sessao-medida.js: 10 min aceita, 5 recusada, 1 sem resposta). Com o
     painel à vista fora da aba Conexões, essas consultas passam a acontecer
     onde antes não aconteciam, no máximo uma por serviço nesses intervalos. */
  var CONEX_RITMO = 15000;
  var conexRelogio = null;

  function acompanharConexoes(ligar) {
    if (conexRelogio) { clearInterval(conexRelogio); conexRelogio = null; }
    if (!ligar) return;
    conexRelogio = setInterval(function () {
      /* sem contato com o programa não adianta perguntar: a faixa do topo já
         está dizendo a coisa maior, e o erro daqui viraria ruído em cima dela */
      if (falhasSeguidas >= SEM_CONTATO_APOS) return;
      medirConexoes(false, abaAtual !== "conexoes");
    }, CONEX_RITMO);
  }

  function restaurarLogin() {
    fetch("/api/tarefa").then(function (r) { return r.json(); }).then(function (j) {
      var e = j.estado;
      mostrarAvisoDaBusca(e);
      if (!e || e.situacao !== "rodando" || !/^conectar-/.test(e.id)) return;
      var expirou = e.situacao === "rodando" && Date.now() - Date.parse(e.desde) > 5 * 60000;
      var chave = e.id === "conectar-joompro" ? "joomPro" : "joomPulse";
      ["prevoo", "conex"].forEach(function (prefixo) {
        var alvo = document.getElementById(prefixo + "-estado-" + chave);
        if (alvo) alvo.textContent = expirou
          ? "O login passou de 5 minutos. Conclua a entrada na janela aberta e recarregue esta página. Se a janela não apareceu, feche a janela preta IAnalytic (ou o Terminal no Mac/Linux) e abra novamente pelo atalho."
          : e.situacao === "rodando"
          ? "Login em andamento na janela aberta. Entre com e-mail e senha; a janela fecha sozinha."
          : e.mensagem || e.situacao;
      });
      if (expirou || e.situacao !== "rodando" || enriqVigiando || tarefaPedindo) return;
      var prefixo = abaAtual === "conexoes" ? "conex" : "prevoo";
      var botao = document.querySelector('.' + prefixo + '__ir[data-tarefa="' + e.id + '"]');
      if (!botao) return;
      telaDaTarefa = telaDaConexao(prefixo, chave, e.id);
      botao.disabled = true;
      acompanharTarefa(botao, e.id);
    }).catch(function () {});
  }

  /* O que muda o desenho do portão e dos cartões. Fora da aba Conexões o
     ritmo de 15 s só repinta o topo; o portão de Buscar só é redesenhado
     quando isto muda e nenhuma tarefa está em curso — redesenhar a cada volta
     reabilitava o "Conectar agora" no meio de um login e apagava o motivo de
     um login que falhou (revisão r2 do #166). */
  var ultimaAssinaturaConexoes = null;
  function assinaturaDasConexoes(d) {
    return JSON.stringify(["joomPulse", "joomPro"].map(function (k) {
      var c = d[k] || {};
      return [!!c.ligado, !!c.incerto, !!c.medindo, !!(c.foto && c.foto.ligado), c.tarefa || null, c.comando || null];
    }));
  }

  function medirConexoes(porPedido, silencioso) {
    return fetch("/api/conexoes", { cache: "no-store" })
      .then(lerRespostaPainel)
      .then(function (d) {
        if (!["joomPulse", "joomPro"].every(function (k) { return d[k] && typeof d[k].ligado === "boolean"; })) {
          throw new Error("o programa enviou conexões incompletas");
        }
        var anteriorVisao = capacidadeVisao && capacidadeVisao.disponivel;
        capacidadeVisao = d.visao || null;
        var avisoVisao = document.getElementById("visao-disponibilidade");
        if (avisoVisao) { avisoVisao.hidden = !!(capacidadeVisao && capacidadeVisao.disponivel); avisoVisao.textContent = avisoDaVisao(); }
        if (anteriorVisao !== (capacidadeVisao && capacidadeVisao.disponivel)) {
          pintarEnriquecer(window.JOOM_DATA || {});
          paintResults();
        }
        var assinatura = assinaturaDasConexoes(d);
        var mudou = assinatura !== ultimaAssinaturaConexoes;
        /* a assinatura só vale como "já desenhada" quando o portão foi de fato
           redesenhado: pulada por uma tarefa em curso, a mudança fica pendente
           e a volta seguinte sem tarefa a desenha (revisão r5 do #166) */
        if (silencioso && (!mudou || enriqVigiando || tarefaPedindo)) {
          pintarTopo(ITENS_DO_TOPO, d);
          if (Object.keys(d || {}).some(function (k) { return d[k] && d[k].medindo; })) {
            setTimeout(function () { medirConexoes(false, abaAtual !== "conexoes"); }, 2500);
          }
          return;
        }
        ultimaAssinaturaConexoes = assinatura;
        conferidoAgora = !!porPedido;
        pintarConexoes(d);
        pintarPrevoo(d);
        restaurarLogin();
        /* a sessão está sendo verificada com o servidor agora: a resposta chega
           em segundos, e esperar o ritmo normal (15 s) deixaria o cartão em
           "verificando…" à toa. Só enquanto houver medida em curso. */
        if (Object.keys(d || {}).some(function (k) { return d[k] && d[k].medindo; })) {
          setTimeout(function () { medirConexoes(false, abaAtual !== "conexoes"); }, 2500);
        }
      })
      .catch(function (e) {
        ultimaAssinaturaConexoes = null;
        /* fora da aba Conexões, a falha de uma volta do ritmo só tira o verde
           do topo: repintar cards e portão a cada 15 s não diz nada a mais */
        if (silencioso) { pintarTopo(ITENS_DO_TOPO, null); return; }
        capacidadeVisao = null;
        var avisoVisao = document.getElementById("visao-disponibilidade");
        if (avisoVisao) { avisoVisao.hidden = false; avisoVisao.textContent = avisoDaVisao(); }
        pintarEnriquecer(window.JOOM_DATA || {});
        paintResults();
        var meta = document.getElementById("conex-meta");
        pintarTopo(ITENS_DO_TOPO, null);
        var aviso = explicarFalhaLeitura(e, "O painel não conseguiu verificar as conexões.");
        if (meta) meta.textContent = aviso;
        var grade = document.getElementById("conex-grade");
        if (grade) grade.textContent = aviso;
        /* Servidor fora do ar é problema de quem opera, não motivo para esconder
           o formulário de quem só quer buscar. */
        pintarPrevoo({}, true);
        var prevoo = document.getElementById("prevoo");
        if (prevoo) { prevoo.hidden = false; prevoo.className = "prevoo"; prevoo.textContent = aviso; }
      });
  }

  /* O catálogo ANTES da primeira pintura: é dele que sai o rótulo do botão e o
     aviso de que uma janela vai abrir. Pintar antes desenharia "Conectar
     agora" sem aviso nenhum, e a regra 8 é explícita — executar sozinho não é
     executar às escondidas. Se o catálogo não vier, a pintura acontece do
     mesmo jeito: uma conexão sem cartão é pior que um cartão sem rótulo bom. */
  carregarCatalogoTarefas().then(function () { medirConexoes(); });
  acompanharConexoes(!document.hidden);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) medirConexoes(false, abaAtual !== "conexoes");
    acompanharConexoes(!document.hidden);
  });

  var regEl = {
    form:          document.getElementById("regras-form"),
    contribuicao:  document.getElementById("regra-contribuicao"),
    visitas:       document.getElementById("regra-visitas"),
    fornecedores:  document.getElementById("regra-fornecedores"),
    visao:         document.getElementById("regra-visao"),
    visaoLigada:   document.getElementById("regra-visao-ligada"),
    modelo:        document.getElementById("regra-modelo"),
    salvar:        document.getElementById("regras-salvar"),
    msg:           document.getElementById("regras-msg")
  };

  /* O último conjunto de regras que o servidor CONFIRMOU. É para onde os
     campos voltam quando um valor é recusado — a aba tem de mostrar o que
     está valendo, nunca o que foi tentado. */
  var regrasCfg = null;
  if (regEl.salvar) regEl.salvar.disabled = true;

  /* o nome que aparece na tela, para a recusa poder apontar o campo */
  var NOME_DA_REGRA = {
    minContribuicaoPct: "Contribuição mínima",
    minVisitasDia: "Demanda mínima",
    maxFornecedoresPorCard: "Fornecedores por card"
  };

  function fraseDaVariavelVisao(r) {
    return "Atenção: a conferência por foto está " + (r._visaoEfetiva ? "ligada" : "desligada") +
      " pela variável " + r._visaoVariavel + ", usada ao abrir o painel; a busca segue a variável, não esta opção.";
  }

  /* Os avisos de variável de ambiente que valem para estas regras. Uma função
     só para a carga, o "Salvo" e a recusa de um número: antes, a recusa
     ("Não aceitei…") apagava o aviso da variável (LUC-461). */
  function avisosDeVariavel(r) {
    var env = r._envAtiva || {};
    var fixados = Object.keys(env).map(function (k) {
      return k + " está fixado em " + env[k] + " por variável de ambiente";
    });
    var frases = [];
    if (fixados.length) frases.push("Atenção: " + fixados.join(" · ") + " — a esteira vai usar esse valor, não o daqui.");
    if (typeof r._visaoVariavel === "string" && r._visaoVariavel) frases.push(fraseDaVariavelVisao(r));
    return frases;
  }

  function preencherRegras(r) {
    exigirCamposNumericos(r, ["minContribuicaoPct", "minVisitasDia", "maxFornecedoresPorCard"]);
    if (typeof r.exigirVisaoAprovada !== "boolean" || typeof r.refinoVisao !== "boolean") {
      throw new Error("o programa enviou regras incompletas");
    }
    regrasCfg = r;
    if (regEl.salvar) regEl.salvar.disabled = false;
    /* O GLOBAL ERA ESCRITO SÓ NA CARGA DA PÁGINA.
       `window.JOOM_REGRAS` existe para o card saber quantos fornecedores
       mostrar antes do "ver o restante" — e quem o escrevia era o fetch
       inicial, não esta função. Resultado: salvar 5 na aba Regras deixava
       os cards em 3 até alguém recarregar a página, com a tela dizendo 5.
       Aqui ele é escrito nos dois caminhos, que é o que "uma fonte só"
       queria dizer desde o começo. */
    window.JOOM_REGRAS = r;
    if (regEl.contribuicao) regEl.contribuicao.value = r.minContribuicaoPct;
    if (regEl.visitas) regEl.visitas.value = r.minVisitasDia;
    if (regEl.fornecedores) regEl.fornecedores.value = r.maxFornecedoresPorCard;
    if (regEl.visao) regEl.visao.checked = !!r.exigirVisaoAprovada;
    /* COM A VARIÁVEL MANDANDO, A CAIXINHA MOSTRA O QUE A BUSCA VAI FAZER.
       Antes ela mostrava o valor do arquivo: desmarcada, com a busca
       conferindo (e gastando) por JOOM_VISAO=1. Agora fica travada no valor
       efetivo, com a explicação embaixo; o valor do arquivo continua guardado
       em `regrasCfg` e é ele que o Salvar envia (LUC-461). */
    var visaoPorVariavel = typeof r._visaoVariavel === "string" && r._visaoVariavel && typeof r._visaoEfetiva === "boolean";
    if (regEl.visaoLigada) {
      regEl.visaoLigada.checked = visaoPorVariavel ? r._visaoEfetiva : !!r.refinoVisao;
      regEl.visaoLigada.disabled = !!visaoPorVariavel;
    }
    var notaVisao = document.getElementById("regra-visao-ligada-variavel");
    if (notaVisao) {
      notaVisao.hidden = !visaoPorVariavel;
      notaVisao.innerHTML = visaoPorVariavel
        ? "<strong>" + (r._visaoEfetiva ? "Ligada" : "Desligada") + " pela variável <code>" + esc(r._visaoVariavel) +
          "</code></strong>, usada ao abrir o painel: a busca segue a variável, e esta opção fica travada. Nas suas regras ela está " +
          (r.refinoVisao ? "marcada" : "desmarcada") + ", e é isso que continua salvo. Para mudar aqui, abra o painel sem essa variável."
        : "";
    }
    /* o texto do topo ("Como funciona e o que custa") dizia que dá para
       desligar na aba Regras mesmo com a variável mandando (LUC-461) */
    var topoDesligar = document.getElementById("assine-custo-desligar");
    if (topoDesligar) {
      if (topoDesligar.dataset.original === undefined) topoDesligar.dataset.original = topoDesligar.innerHTML;
      topoDesligar.innerHTML = visaoPorVariavel
        ? "neste painel, porém, ela está " + (r._visaoEfetiva ? "ligada" : "desligada") + " pela variável <code>" + esc(r._visaoVariavel) +
          "</code>, usada ao abrir o painel, e a aba <em>Regras da busca</em> não a muda. Para mudar, abra o painel sem essa variável."
        : topoDesligar.dataset.original;
    }
    /* o custo da conferência, ao lado do botão de buscar. Nasce À VISTA no
       index.html e só some quando a regra chega desligada: se as regras não
       carregarem, o padrão é conferência ligada, e o aviso tem de estar lá */
    var avisoCusto = document.getElementById("form-custo");
    /* `_visaoEfetiva` é o que a esteira vai fazer (a variável JOOM_VISAO vence
       o arquivo); sem ele (servidor antigo), vale a regra do arquivo. LUC-412 */
    var conferenciaVale = typeof r._visaoEfetiva === "boolean" ? r._visaoEfetiva : r.refinoVisao;
    var variavelVisao = typeof r._visaoVariavel === "string" ? r._visaoVariavel : null;
    if (avisoCusto) {
      if (avisoCusto.dataset.original === undefined) avisoCusto.dataset.original = avisoCusto.innerHTML;
      avisoCusto.hidden = conferenciaVale === false;
      /* ligada por variável: a opção da aba Regras não a desliga, então o
         aviso não pode mandar desligar por lá */
      avisoCusto.innerHTML = variavelVisao && conferenciaVale
        ? "A conferência por foto foi ligada pela variável <code>" + esc(variavelVisao) + "</code>, usada ao abrir o painel, e a opção da aba <em>Regras da busca</em> não a desliga. A busca consome o uso pago da sua conta do Claude e pode levar alguns minutos por produto. Para desligar, abra o painel sem essa variável (veja a seção Os ajustes em docs/cliente/LEIA-ME.md)" +
          /* sem a variável vale o arquivo: com a regra ligada lá (o padrão do
             pacote), só tirar a variável não desliga nada (revisão r6 do #166) */
          (r.refinoVisao ? " e desmarque <em>Conferência por foto</em> na aba <em>Regras da busca</em>." : ".")
        : avisoCusto.dataset.original;
    }
    if (regEl.modelo && r.modeloVisao) regEl.modelo.value = r.modeloVisao;

    /* Variável de ambiente vence o arquivo na hora de montar o painel. Salvar
       na tela e a esteira cortar por outro número seria o pior tipo de bug:
       silencioso e com a tela dizendo o contrário. */
    var frases = avisosDeVariavel(r);
    if (regEl.msg && frases.length) {
      regEl.msg.className = "form__msg form__msg--erro";
      regEl.msg.textContent = frases.join(" ");
    }
  }

  /* Leitura da demanda registrada, sem reabrir o ajuste antigo por visitas.
     Ausência de medição não vira zero nem prova demanda para importar. */
  function preverDemanda() {
    var alvo = document.getElementById("regra-visitas-previa");
    if (!alvo || !regEl.visitas) return;
    var d = window.JOOM_DATA;
    var novo = regrasCfg && Number(regrasCfg.minVisitasDia);
    if (!regrasCfg || !d || (!d.consulta && !d.pedido) || !isFinite(novo)) { alvo.textContent = ""; return; }

    /* Estado da medição frente ao mínimo salvo. O ajuste legado permanece
       indisponível: esta mensagem não oferece uma simulação nem aplica corte. */
    function medicao(a) {
      var v = a.venda || {};
      return metricaDemanda(v.demanda || {}, "visitas", a.visitasAferidas != null ? a.visitasAferidas : v.visitas30d);
    }
    var vistos = Object.create(null), todos = [];
    ["achados", "abaixoDaDemanda", "abaixoDaMargem", "semIdentidade", "semMedida", "semVariante", "visaoReprovou", "semFornecedor", "falhasFornecedor"].forEach(function (grupo) {
      (d[grupo] || []).forEach(function (a) {
        if (a.id && vistos[a.id]) return;
        if (a.id) vistos[a.id] = true;
        todos.push(medicao(a));
      });
    });
    /* Superar o mínimo com uma soma parcial não torna a coleta completa. */
    var pendentes = todos.filter(function (m) {
      return m.estado !== "medida" || m.cobertura.medidos < m.cobertura.total;
    }).length;
    var algumaMedida = todos.some(function (m) { return m.valor !== null; });
    var total = todos.filter(function (m) { return window.Demanda.decidirCorte(m, novo * 30).aprovacao === "comprovada"; }).length;

    if (!algumaMedida) {
      alvo.textContent = "Demanda não medida nesta busca. Produtos sem medição não são cortados por visitas.";
      return;
    }
    if (pendentes) {
      alvo.textContent = "Demanda incompleta: " + plural(pendentes, "produto sem medição completa", "produtos sem medição completa") +
        ". Esses produtos não são cortados por visitas.";
      return;
    }

    alvo.textContent = "Demanda medida nesta busca: " + plural(total, "produto atende", "produtos atendem") +
      " ao mínimo salvo de " + novo + " visitas/dia.";
  }

  if (regEl.visitas) {
    regEl.visitas.addEventListener("input", preverDemanda);
  }

  /* ATÉ ONDE ESTE CAMPO MANDA.
     "Comissão do Mercado Livre: 16,5%" parece o percentual que a conta usa em
     todo mundo. Não é, desde que o buscar.js passou a medir a comissão REAL
     por anúncio na API oficial: ela varia com a categoria e o tipo do anúncio
     — nesta busca, de 14% a 19,01% — e o campo só vale para quem ficou sem
     medição. Medido em 13/08/2026: 51 dos 52 produtos usam a comissão medida,
     e o campo decide UM.

     Sem esse aviso, quem quiser corrigir a margem mexe aqui e não vê a conta
     mudar — e o mais provável é concluir que o painel está quebrado, não que o
     campo não era o lugar. */
  function alcanceDaComissao() {
    var alvo = document.getElementById("custo-comissao-alcance");
    if (!alvo) return;
    var d = window.JOOM_DATA;
    if (!d || !d.consulta) { alvo.textContent = ""; return; }
    var todos = (d.achados || []).concat(d.abaixoDaDemanda || []);
    if (!todos.length) { alvo.textContent = ""; return; }
    var medidos = todos.filter(function (a) {
      return a.venda && typeof a.venda.comissaoPct === "number";
    });
    if (!medidos.length) {
      alvo.textContent = "nesta busca todos os produtos usam a comissão padrão — este valor vale para os " +
        todos.length + " produtos.";
      return;
    }
    var pcts = medidos.map(function (a) { return a.venda.comissaoPct; });
    var min = Math.min.apply(null, pcts), max = Math.max.apply(null, pcts);
    var fora = todos.length - medidos.length;
    alvo.textContent = medidos.length + " dos " + todos.length +
      " produtos desta busca usam a comissão da tabela ou, nas buscas antigas, medida no anúncio (" +
      min.toFixed(1).replace(".", ",") + "% a " + max.toFixed(1).replace(".", ",") + "%)" +
      (fora === 0 ? "; este valor não entra na conta de nenhum deles."
        : fora === 1 ? " — este valor decide o outro."
        : " — este valor decide os outros " + fora + ".");
  }

  /* A da comissão sai de imediato — depende só do data.js, que já está
     carregado. A da demanda NÃO: ela lê o campo de visitas, que só é
     preenchido quando o /api/regras responde. Chamada aqui, ela lia o input
     ainda vazio e escrevia "com 0/dia seriam 52 produtos" antes de o usuário
     tocar em nada. Vai no `.then`, depois do preencherRegras. */
  alcanceDaComissao();

  fetch("/api/regras", { cache: "no-store" })
    .then(lerRespostaPainel)
    .then(function (r) {
      /* Também num global: o card usa `maxFornecedoresPorCard` para saber
         quantos fornecedores mostrar antes do "ver o restante", e ele é
         desenhado antes desta resposta chegar. Sem o global, o card cairia
         sempre no padrão 3 e a regra da tela não valeria para nada — que é
         exatamente o defeito que ela tinha até hoje, por outro motivo. */
      preencherRegras(r);
      /* agora o campo de visitas tem o valor em vigor: a prévia pode falar */
      preverDemanda();
      /* e o corte em vigor pode ser comparado com a margem de cada card:
         antes disto, o aviso de "abaixo do seu corte" dependia de o fetch
         das regras vencer a corrida contra o primeiro desenho dos cards. */
      paintResults();
    })
    .catch(function (e) {
      if (regEl.salvar) regEl.salvar.disabled = true;
      if (regEl.msg) {
        regEl.msg.className = "form__msg form__msg--erro";
        regEl.msg.textContent = explicarFalhaLeitura(e, "Não foi possível carregar as regras.");
      }
    });

  if (regEl.form) {
    regEl.form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!regrasCfg || regEl.salvar.disabled) return;
      regEl.salvar.disabled = true;

      fetch("/api/regras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify((function () {
          /* CAMPO VAZIO NÃO É ZERO — e era o que ia daqui.
             `Number("")` é 0, e 0 é um corte válido: esvaziar a Contribuição
             mínima e salvar DESLIGAVA o corte de margem, calado. Quem testou
             em 27/08/2026 salvou com um campo em branco, não recebeu nem erro
             nem confirmação, e ao recarregar viu os valores antigos de volta —
             sem nunca saber o que tinha acontecido.

             Campo em branco agora simplesmente não viaja: o servidor mantém o
             que já valia, e é isso que a pessoa esperava ao não digitar nada. */
          var corpo = {
            exigirVisaoAprovada: !!regEl.visao.checked,
            /* caixinha travada pela variável mostra o valor da variável, não
               o do arquivo: salvar o que ela mostra gravaria a variável nas
               regras. Vai o que o arquivo já tinha (LUC-461). */
            refinoVisao: regEl.visaoLigada && regEl.visaoLigada.disabled && regrasCfg
              ? !!regrasCfg.refinoVisao
              : !!(regEl.visaoLigada && regEl.visaoLigada.checked),
            modeloVisao: regEl.modelo ? regEl.modelo.value : undefined
          };
          function por(chave, el) {
            if (!el || el.value === "") return;
            var v = Number(el.value);
            if (isFinite(v)) corpo[chave] = v;
          }
          por("minContribuicaoPct", regEl.contribuicao);
          por("minVisitasDia", regEl.visitas);
          por("maxFornecedoresPorCard", regEl.fornecedores);
          return corpo;
        })())
      })
      .then(function (r) {
        if (!r.ok) return r.json().then(function (j) { throw new Error(j.erro || r.status); });
        return r.json();
      })
      .then(function (r) {
        preencherRegras(r);
        /* O QUE A REGRA MANDA NA TELA JÁ VALE; o que ela manda no CORTE, não.
           `maxFornecedoresPorCard` é desenho: cinco fornecedores em vez de
           três aparecem agora. O corte por margem e por demanda é da
           montagem, e é por isso que o botão abaixo existe. Repintar aqui
           também é o que faz o aviso "abaixo do seu corte" surgir no instante
           em que a pessoa aperta o corte — antes ele esperava um F5. */
        paintResults();

        /* A RECUSA VEM ANTES DO "SALVO", pelo mesmo motivo da memória de
           custos: dizer "salvo" sobre um valor que o servidor descartou manda
           a pessoa embora com uma premissa que ela não tem. */
        var fora = r._recusados || [];
        if (fora.length && regEl.msg) {
          regEl.msg.className = "form__msg form__msg--erro";
          regEl.msg.textContent = "Não aceitei " +
            fora.map(function (x) { return NOME_DA_REGRA[x.campo] || x.campo; }).join(" nem ") +
            ": " + fora.map(function (x) {
              return String(x.valor) + " está fora de " + x.de + "–" + x.ate;
            }).join(" · ") +
            ". O resto foi salvo, e os campos voltaram para o que vale." +
            /* a recusa não apaga o aviso da variável: os dois valem (LUC-461) */
            avisosDeVariavel(r).map(function (f) { return " " + f; }).join("");
          return;
        }

        if (regEl.msg && !(r._envAtiva && Object.keys(r._envAtiva).length)) {
          regEl.msg.className = "form__msg form__msg--ok";
          /* dizer QUANDO passa a valer evita a pergunta seguinte: os cards na
             tela foram montados com a regra antiga e não mudam sozinhos.

             E dizer COMO evita a pergunta depois dessa, que é a cara: até
             20/08/2026 a tela parava em "vale na próxima montagem", e a leitura
             natural disso é "tenho que rodar a busca inteira de novo" — coleta,
             visitas e, com a visão ligada, tokens, tudo para reaplicar um corte
             sobre número que JÁ está medido. Não precisa: o montar-data.js
             remonta o painel a partir do que está em disco, em segundos.

             ATÉ 27/08/2026 ISSO ERA UM COMANDO PARA COPIAR — e era o último
             lugar do painel que ainda pedia isso (regra 8: na tela, tarefa é
             botão). Pior: um usuário novo copiou, rodou, e o montar-data.js
             respondeu com stack trace — numa instalação nova não há o que
             remontar. A tela dava uma receita que quebrava.

             As duas metades foram consertadas juntas: aqui o botão, e no
             montar-data.js a recusa em uma linha em vez da pilha de chamadas.
             Quem está no painel de DEMONSTRAÇÃO não recebe nem o botão — ali
             não existe busca em disco, e oferecer "aplicar aos cards" para
             cards inventados é a mesma mentira em outra roupa. */
          regEl.msg.textContent = "";
          /* o aviso da variável convive com o "Salvo": as outras regras valeram,
             a conferência por foto segue a variável (revisões r2 e r5 do #166) */
          var avisoVar = typeof r._visaoVariavel === "string" && r._visaoVariavel ? fraseDaVariavelVisao(r) + " " : "";
          if (avisoVar) regEl.msg.className = "form__msg form__msg--erro";
          var demo = !window.JOOM_DATA || window.JOOM_DATA.pedido === "DEMONSTRACAO";
          if (demo) {
            regEl.msg.textContent = avisoVar + "Salvo. Vale na primeira busca que você rodar.";
          } else {
            var tela = telaDaRemontagem("regras");
            regEl.msg.appendChild(document.createTextNode(
              avisoVar + "Salvo. Os cards na tela ainda estão com a regra anterior. "));
            var bt = document.createElement("button");
            bt.type = "button";
            bt.className = "btn btn--ghost";
            bt.textContent = tela.rotulo;
            var est = document.createElement("span");
            est.id = tela.estado;
            est.className = tela.classe;
            bt.addEventListener("click", function () { pedirTarefa("remontar", bt, telaDaRemontagem("regras")); });
            regEl.msg.appendChild(bt);
            regEl.msg.appendChild(est);
          }
        }
      })
      .catch(function (e) {
        /* mesma regra da Memória de custos: recusou, o campo volta */
        preencherRegras(regrasCfg);
        if (regEl.msg) {
          regEl.msg.className = "form__msg form__msg--erro";
          regEl.msg.textContent = "Não salvou: " + porqueFalhou(e) +
            ". Os campos voltaram para o que está valendo.";
        }
      })
      .then(function () { regEl.salvar.disabled = !regrasCfg; });
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll(".hist__aba"), function (aba) {
    aba.addEventListener("click", function () {
      /* O escopo é a SEÇÃO, não o documento. `querySelectorAll(".hist__painel")`
         solto alcançava também o #hist-palavras, que é da aba Pesquisa: bastava
         alternar entre Produtos e Buscas aqui no Histórico para a tabela de
         palavras receber `is-oculto` e nunca mais voltar — o alvo do clique é
         sempre um painel daqui, então ninguém a destravava. A pessoa ia para
         Pesquisa e encontrava a seção vazia, sem relação aparente com o que
         tinha feito. */
      var secao = aba.closest ? aba.closest(".historico") : null;
      if (!secao) secao = document;
      Array.prototype.forEach.call(secao.querySelectorAll(".hist__aba"), function (o) {
        o.classList.remove("is-ativa");
        o.setAttribute("aria-selected", "false");
      });
      Array.prototype.forEach.call(secao.querySelectorAll(".hist__painel"), function (p) {
        p.classList.add("is-oculto");
      });
      aba.classList.add("is-ativa");
      aba.setAttribute("aria-selected", "true");
      var alvo = document.getElementById(aba.dataset.alvo);
      if (alvo) alvo.classList.remove("is-oculto");
    });
  });

  /* o aviso de dados ausentes não pode depender de custos e regras chegarem */
  avisarDadosAusentes();
  /* A saída do aviso é botão (regra 8): a remontagem refaz o data.js a partir
     do que já está medido em disco, e quando termina o recarregarDadosNoLugar
     repinta — e o aviso some sozinho. Os outros botões de remontar ficam
     escondidos sem JOOM_DATA porque lá isso quer dizer demonstração; aqui quer
     dizer falha, e é justamente quando a remontagem resolve. */
  var remontarDaFalha = document.getElementById("dados-falha-remontar");
  if (remontarDaFalha) {
    remontarDaFalha.addEventListener("click", function () {
      pedirTarefa("remontar", remontarDaFalha, {
        estado: "dados-falha-remontar-estado", classe: "tarefa__estado",
        rotulo: "Montar os resultados de novo", rodando: "Montando…", denovo: "Montar de novo"
      });
    });
  }

  /* Pulse Index da Etapa 1 — se a pré-análise da busca atual existe, os cards
     ganham o anel; se não, seguem exatamente como eram. A mesma função é
     chamada a cada troca de busca (recarregarDadosNoLugar), senão o anel fica
     preso à primeira pré-análise que a página viu. */
  carregarPulse().then(function (achou) { if (achou) paintResults(); });

  /* Instalação sem parceria: todo link sai cru e ninguém é creditado. O estado
     vem do servidor e não do data.js porque precisa aparecer ANTES da primeira
     busca — que é justamente quando o cliente ainda vai assinar. */
  fetch("/api/parceria", { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (p) {
      if (!p || !p.semAfiliacao) return;
      var el = document.getElementById("semparceria");
      if (!el) return;
      el.textContent = "Esta cópia está sem parceria configurada: o link de " +
        "assinatura e os de fornecedor saem direto, sem crédito para quem " +
        "entregou o painel. Vale avisar quem te passou o acesso.";
      el.hidden = false;
    })
    .catch(function () { /* servidor fora do ar não é motivo para quebrar o painel */ });

  /* as marcas chegam antes dos cards para os botões já nascerem acesos */
  carregarMarcas(paintResults);
})();
