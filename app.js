/* ============================================================
   app.js — arquivos, formulário e resultados
   ============================================================ */

(function () {
  "use strict";

  var MAX_BYTES = 8 * 1024 * 1024;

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
    tituloRes:  document.getElementById("results-h"),
    results:    document.querySelector(".results")
  };

  /* pilha de arquivos em memória — nada sai do computador */
  var shots = [];
  var seq = 0;

  /* ─────────────  moeda e números  ───────────── */

  /* Campo ausente vira traço, NUNCA exceção. Um `vendasMes` faltando
     numa referência derrubava o render inteiro por
     `undefined.toLocaleString` — a página ficava em branco e o único
     sinal era o erro no console (19/07/2026). Dado que falta é normal
     aqui: visitas, avaliação e vendas dependem de scripts opcionais.
     Traço é honesto; página morta não. */
  function num(n) { return typeof n === "number" && isFinite(n); }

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
  function chip(texto, ok) {
    var s = document.createElement("span");
    s.className = "chip num " + (ok ? "chip--ok" : "chip--alerta");
    s.textContent = texto;
    return s;
  }

  function kb(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
    return (bytes / 1024 / 1024).toFixed(1) + " MB";
  }

  /* ─────────────  ÁREA DE ARQUIVOS  ───────────── */

  function addFiles(list) {
    var rejected = [];

    Array.prototype.forEach.call(list, function (file) {
      if (!file.type || file.type.indexOf("image/") !== 0) {
        rejected.push(file.name + " — não é imagem");
        return;
      }
      if (file.size > MAX_BYTES) {
        rejected.push(file.name + " — passa de 8 MB");
        return;
      }
      // evita duplicata pelo par nome+tamanho
      var dup = shots.some(function (s) {
        return s.name === file.name && s.size === file.size;
      });
      if (dup) return;

      shots.push({
        key: "s" + (++seq),
        name: file.name,
        size: file.size,
        file: file,                      // guardado para ir ao servidor
        url: URL.createObjectURL(file)
      });
    });

    if (rejected.length) {
      window.alert("Não deu para adicionar:\n\n" + rejected.join("\n"));
    }
    paintShots();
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
  }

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

  function buildBrief() {
    var kw = el.kw.value.trim();
    var lines = ["Buscar produto no fluxo Joom Pulse.", ""];

    if (kw) lines.push("Palavra-chave: " + kw);

    if (shots.length) {
      lines.push("Fotos enviadas (" + shots.length + "): " +
        shots.map(function (s) { return s.name; }).join(", "));
      lines.push("→ já gravadas na pasta do pedido, junto deste arquivo.");
    }

    lines.push("");
    lines.push("MODO DA BUSCA — o que veio define o critério, nunca misturar:");
    if (shots.length && !kw) {
      lines.push("→ MODO FOTO: o produto tem que ser EXATAMENTE o da foto.");
      lines.push("  Sem o filtro de 120 dias / 20 vendas; a identidade manda.");
      lines.push("  Costuma render 1 alvo.");
    } else if (kw && !shots.length) {
      lines.push("→ MODO PALAVRA-CHAVE: interpretar o termo (sinônimos, categorias,");
      lines.push("  produtos semelhantes) e explorar a base com o FILTRO OBRIGATÓRIO:");
      lines.push("     · daysInAd     ≤ 120 dias  (tempo do anúncio no ar)");
      lines.push("     · orderCount1m ≥ 20        (vendas mensais)");
      lines.push("  Consultar no GRÃO DO ANÚNCIO (incluir 'id' nas dimensions) — são");
      lines.push("  medidas, e agrupar por categoria devolve vazio. Mostrar TODOS os");
      lines.push("  que se encaixarem no filtro.");
    } else {
      lines.push("→ FOTO + PALAVRA-CHAVE: a foto manda no casamento (produto exato);");
      lines.push("  a palavra-chave só ajuda a localizar no Mercado Livre.");
    }
    lines.push("");
    lines.push("LADO DA VENDA — Mercado Livre, via MCP JoomPulse:");
    lines.push("0. CONSULTAR EM LOTE GRANDE. A cota do MCP é diária e acaba rápido: 14");
    lines.push("   subagentes consultando por conta própria queimaram 21% num pedido só.");
    lines.push("   Fazer POUCAS consultas amplas, no grão do anúncio (id nas dimensions),");
    lines.push("   com limite alto, cobrindo a categoria inteira de uma vez. Gravar o");
    lines.push("   resultado bruto em disco. Subagente lê o ARQUIVO, nunca o MCP.");
    lines.push("1. Levantar TODAS as categorias em que a palavra-chave aparece. Um mesmo");
    lines.push("   termo se espalha por várias: 'caixa de som' cai em Áudio Portátil,");
    lines.push("   Caixas Acústicas, Boomboxes e até Informática > Periféricos, com preços");
    lines.push("   médios de R$ 395 a R$ 1.723. Buscar em uma só perde o mercado.");
    lines.push("2. Descartar as categorias que não são o produto (ex.: 'Suportes para");
    lines.push("   Caixas de Som', 'Cabos', 'Luminárias').");
    lines.push("3. Conferir os anúncios pela imagem (campo productImage) antes de usar");
    lines.push("   qualquer um como base. Mesma URL de imagem = mesmo produto — e NÃO");
    lines.push("   existe segundo atalho. Anúncio com imagem diferente só entra depois");
    lines.push("   de OLHAR a foto. Nome igual + especificação igual + preço parecido");
    lines.push("   NÃO basta: foi essa exceção que juntou 4 marcas de disco diamantado");
    lines.push("   num produto só e contaminou a busca inteira na JoomPro.");
    lines.push("4. Preço = o MENOR detectado. Demanda = média mensal dos líderes");
    lines.push("   comparáveis, excluindo variações que são outro produto.");
    lines.push("");
    lines.push("LADO DO CUSTO — JoomPro, SEMPRE POR IMAGEM (igual nos dois modos):");
    lines.push("5. NUNCA buscar por palavra-chave na JoomPro. A busca textual dela é ruim");
    lines.push("   e devolve produto errado. Usar só a busca por foto.");
    lines.push("6. Rodar de 3 a 4 fotos DIFERENTES do mesmo produto, PARA CADA PRODUTO —");
    lines.push("   cada foto devolve um conjunto distinto de fornecedores, e é isso que");
    lines.push("   aumenta a chance de achar preço melhor. No modo palavra-chave são");
    lines.push("   3-4 buscas POR PRODUTO (5 produtos = 15 a 20 buscas). Não cortar.");
    lines.push("   Fotos: os productImage dos anúncios do MeLi já confirmados como o");
    lines.push("   mesmo produto. Foto parecida contamina a busca inteira.");
    lines.push("6b. Se houver imagens escolhidas em dados/fila/imagens-busca.json");
    lines.push("    (até 3 por produto), a busca usa EXATAMENTE essas fotos — o");
    lines.push("    scripts/coleta.js já faz a troca sozinho; não escolher outras");
    lines.push("    no lugar delas.");
    lines.push("7. Abrir cada candidato: o preço do card é o piso de uma faixa. Achar a");
    lines.push("   VARIANTE equivalente e usar o preço dela no lote mínimo.");
    lines.push("8. Conferir na foto. A esteira já faz isso em duas camadas: o LÉXICO");
    lines.push("   (conferir-funcao.js) corta o que não é o mesmo tipo de produto, e a");
    lines.push("   VISÃO (refinar-visao.js, com JOOM_VISAO=1) compara a foto do anúncio");
    lines.push("   com a de cada candidato e reprova quem não é o MESMO MODELO —");
    lines.push("   reprovado não vai ao painel. Produto tem que ser o MESMO, não");
    lines.push("   parecido: pular a conferência já entregou 8 de 11 cards errados.");
    lines.push("   Para conferir o resultado PUBLICADO lado a lado (alvo × referências");
    lines.push("   × fornecedor escolhido), existe scripts/conferir-identidade.js — ele");
    lines.push("   gera folhas em conferencia/ e é a única checagem do que já está no");
    lines.push("   ar. Opcional, e vale a pena antes de decidir uma compra grande.");
    lines.push("9. Até 3 fornecedores POR PRODUTO, ranqueados pelo preço real da");
    lines.push("   variante. O limite de 3 é de fornecedores, nunca de produtos.");
    lines.push("10. Sem custo confirmado, o produto não entra no painel.");
    lines.push("");
    lines.push("QUANTOS PRODUTOS:");
    lines.push("10b. Publicar TODOS os produtos que passarem nas regras — não parar");
    lines.push("     no primeiro bom achado. Uma busca rende de 1 a N produtos, cada");
    lines.push("     um com seu card. Palavra-chave ampla deve gerar vários; foto");
    lines.push("     costuma ter alvo único.");
    lines.push("");
    lines.push("SEMPRE:");
    lines.push("11. Nunca parar por julgar a margem ruim — coletar, publicar, seguir.");
    lines.push("    Decidir se compensa importar é do usuário.");
    lines.push("12. Reescrever data.js por inteiro (uma busca por vez) e apagar as");
    lines.push("    imagens de fornecedor da busca anterior em img/.");
    lines.push("13. EXECUTAR DO ZERO, mesmo que este produto já tenha sido pesquisado.");
    lines.push("    Não reaproveitar resultado, preço, fornecedor nem conclusão de");
    lines.push("    busca anterior: o snapshot do MeLi é diário, o preço da JoomPro");
    lines.push("    muda e a conclusão anterior pode ter sido errada. Refazer as 4");
    lines.push("    buscas por imagem e reabrir cada candidato.");

    return lines.join("\n");
  }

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
        fotos: fotos,
        instrucoes: buildBrief()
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
      .then(function () {
        /* sem mensagem no sucesso (pedido do cliente) — só liga o andamento */
        ligarAndamento();
      })
      .catch(function (e) {
        aviso("Não consegui enviar: " + e.message +
              ". O servidor está rodando? (node server.js)", "erro");
      })
      .then(function () { el.go.disabled = false; });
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
        aviso("Limpei a tela, mas não o servidor: " + e.message +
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
    var p = pre.pulse;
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
    legenda.textContent = "Visitas medidas na API do MeLi; vendedores, sazonalidade e " +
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
        custoEfetivo: f.custoEfetivo != null ? f.custoEfetivo : f.valor,
        imagem: f.imagem || null,
        url: f.url || null,
        variante: f.variante != null ? f.variante : p.variante,
        moqUn: f.moqUn != null ? f.moqUn : p.moqUn,
        conferencia: f.conferencia || null,
        visaoMatch: f.visaoMatch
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
        exigencias: p.exigencias || [],
        descartadosPorFuncao: p.recusadosQtd || 0,
        fornecedores: lista.map(comoFornecedor),
        descartados: (p.recusados || []).map(comoFornecedor)
      }
    };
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
    shot.alt = a.nome;
    shot.loading = "lazy";
    shot.src = a.imagem || placeholder();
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
    top.appendChild(tag);

    body.appendChild(top);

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

    var costLeg = leg("cost", "seu custo seria", "—", "—");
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
    ana.appendChild(anaChips);

    /* conta aberta + peso do pacote — o frete muda por faixa de peso
       e dá um salto no frete grátis (R$ 79+); aqui dá para conferir
       cada parcela e corrigir o peso, que vai para config/pesos.json
       e vale também para a esteira */
    var anaConta = document.createElement("p");
    anaConta.className = "analise__conta";
    var anaContaTxt = document.createElement("span");
    anaConta.appendChild(anaContaTxt);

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
        rhead.appendChild(cell("supp__moq",
          rf.vendasMes != null ? int(rf.vendasMes) + "/mês" : "—"));
        /* A contagem de avaliações e a nota vêm em campos separados do cubo, e
           uma pode chegar sem a outra — o avaliacoes-pulse.js já trata esse par
           assim. Guardar só pela contagem fazia `null.toFixed()` estourar DENTRO
           do makeCard: como paintResults limpa a lista antes do laço e roda
           dentro de um .then() sem catch, a exceção era engolida e a seção
           Resultados ficava em branco — nenhum card, nenhum erro na tela. A
           mesma queda já tinha acontecido com `vendasMes` em 19/07. */
        rhead.appendChild(cell("supp__star",
          rf.avaliacoes
            ? (typeof rf.nota === "number" ? "★ " + rf.nota.toFixed(1) + " · " : "") + int(rf.avaliacoes)
            : "—"));
        /* visitas medidas na API — só quando o anúncio foi coletado,
           pra não encher a linha de traço */
        if (rf.visitas30d != null)
          rend.appendChild(cell("supp__visits", int(rf.visitas30d) + " visitas/30d"));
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
    if (a.venda.demanda) body.appendChild(blocoDemanda(a.venda.demanda));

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

      function margemCell(valor) {
        var m = margemDe(valor);
        var c = cell("supp__margem num", m == null ? "—" : pctFmt(m));
        celulasMargem.push({ el: c, valor: valor });
        return c;
      }

      repintarMargens = function () {
        celulasMargem.forEach(function (c) {
          var m = margemDe(c.valor);
          c.el.textContent = m == null ? "—" : pctFmt(m);
        });
      };

      function margemDe(valor) {
        if (!window.CalculoML || valor == null || !a.venda || !a.venda.preco) return null;
        var pesoKg = (a.id && pesosPorId[a.id]) || CalculoML.taxas(custosCfg).pesoKg;
        var cfg = Object.assign({}, custosCfg || {}, { pesoPadraoKg: pesoKg });
        if (a.venda && typeof a.venda.comissaoPct === "number") cfg.comissaoMlPct = a.venda.comissaoPct;
        try { return CalculoML.avaliar(a.venda.preco, valor, cfg).margemContribuicaoPct; }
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
          head.appendChild(parDeFotosEl(a.imagem, f.imagem, { vazioVisivel: true }));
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
        head.appendChild(cell("supp__moq", int(f.moqUn) + " peças" +
          (f.moqValor ? " · " + brlRound(f.moqValor) : "")));
        /* nota do fornecedor nem sempre é coletada — traço é honesto,
           número inventado não é */
        head.appendChild(cell("supp__star",
          typeof f.notaFornecedor === "number"
            ? "★ " + f.notaFornecedor.toFixed(1)
            : "—"));
        if (f.selo) end.appendChild(cell("supp__flag", f.selo));
        /* badge de conferência removido do card a pedido do cliente (22/07):
           não mostra mais "✓ exato" / "variação" (léxico) nem "✓ foto confere" /
           "⚠ foto difere" (visão Fable). f.funcao/f.visaoMatch seguem no dado. */
        /* abrir este fornecedor na JoomPro — link por LINHA (dentro do botão
           de seleção, então o clique NÃO pode selecionar: stopPropagation) */
        if (f.url) {
          var abrir = document.createElement("span");
          abrir.className = "supp__open";
          abrir.setAttribute("role", "link");
          abrir.tabIndex = 0;
          abrir.textContent = "abrir ↗";
          abrir.title = "Abrir este fornecedor na JoomPro";
          var abrirFn = function (ev) {
            ev.stopPropagation();
            if (ev.preventDefault) ev.preventDefault();
            window.open(f.url, "_blank", "noopener,noreferrer");
          };
          abrir.addEventListener("click", abrirFn);
          abrir.addEventListener("keydown", function (ev) {
            if (ev.key === "Enter" || ev.key === " ") abrirFn(ev);
          });
          end.appendChild(abrir);
        }
        head.appendChild(end);
        btn.appendChild(head);

        /* AS COLUNAS ENTRAM AQUI, logo depois da primeira célula.
           A ordem no DOM é a ordem no grid: se entrassem no fim, cairiam
           depois das faixas de largura total (variante, degraus, motivo) e o
           grid as jogaria para uma segunda linha, desalinhadas do cabeçalho. */
        if (exigencias.length) {
          btn.appendChild(margemCell(f.custoEfetivo != null ? f.custoEfetivo : f.valor));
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
              : "única opção"));
          btn.appendChild(achar);
        }
        if (f.degraus)  btn.appendChild(cell("supp__tier", f.degraus));

        /* O anúncio parece vender kit e a conta assume 1 peça por venda.
           Dizer isso na tela é o oposto de esconder: sem o aviso, o custo sai
           subestimado nessa proporção e a margem parece boa. O número certo
           depende de quantas peças o fornecedor entrega, que só a página dele
           responde — por isso é aviso, não correção automática. */
        if (f.kitSuspeito) {
          btn.appendChild(cell("supp__alerta",
            "⚠ o anúncio parece entregar " + f.kitSuspeito +
            " un. por venda · a conta assume 1, confira na página do fornecedor"));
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
          if (d.imagem) h.appendChild(parDeFotosEl(a.imagem, d.imagem, { vazioVisivel: true }));
          h.appendChild(cell("supp__price num", brl(d.valor)));
          if (d.moqUn) h.appendChild(cell("supp__moq", int(d.moqUn) + " peças"));
          linha.appendChild(h);

          /* MESMAS COLUNAS DOS APROVADOS, inclusive a margem.
             É o que o cliente quer saber ao olhar um recusado barato: "quanto
             eu ganharia se fosse esse?". Mostrar o número e, ao lado, o ✗ da
             exigência que ele não cumpre é mais honesto que esconder a conta —
             a margem existe, ela só é de outro produto. */
          if (exigencias.length) {
            linha.appendChild(margemCell(d.valor));
            exigencias.forEach(function (nome) {
              linha.appendChild(celulaExigencia(nome, d.conferencia));
            });
          }

          linha.appendChild(cell("supp__falta",
            "não serve: " + (((d.conferencia || {}).falhou) || ["não confere com o anúncio"]).join(" · ") +
            ((d.conferencia && d.conferencia.nota) ? " (" + d.conferencia.nota + ")" : "")));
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
        var rotulo = "ver os outros " + quantos + " resultados da busca" +
          (recusados.length ? " (" + recusados.length + " que não servem)" : "");
        maisBtn.textContent = rotulo;
        maisBtn.addEventListener("click", function () {
          var abrindo = ulRec ? ulRec.hidden : escondidos[0].hidden;
          escondidos.forEach(function (li2) { li2.hidden = !abrindo; });
          if (ulRec) ulRec.hidden = !abrindo;
          maisBtn.textContent = abrindo ? "esconder os outros " + quantos : rotulo;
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
      var efetivo = f.custoEfetivo != null ? f.custoEfetivo : f.valor * mult;

      costVal.textContent = brl(efetivo);
      costSub.textContent = mult > 1
        ? brl(f.valor) + " × " + (Math.round(mult * 100) / 100) + " un." +
          (f.entrega > 1 ? " (fornecedor entrega " + int(f.entrega) + " por peça)" : "")
        : "";
      costSub2.textContent = "";

      if (window.CalculoML) {
        atualIdx = idx;

        /* o frete deste produto sai do peso DELE (config/pesos.json),
           não do padrão da memória */
        var pesoKg = (a.id && pesosPorId[a.id]) || CalculoML.taxas(custosCfg).pesoKg;
        var cfgProd = Object.assign({}, custosCfg || {}, { pesoPadraoKg: pesoKg });
        /* Comissão REAL deste anúncio, quando a esteira mediu (API oficial do
           ML, que cobra por categoria e tipo de anúncio). O percentual único da
           memória de custos é o fallback: medido em 08/08, a comissão vai de
           12% a 19% na mesma busca, então um número só erra nos dois sentidos. */
        if (a.venda && typeof a.venda.comissaoPct === "number") {
          cfgProd.comissaoMlPct = a.venda.comissaoPct;
        }

        var aval = CalculoML.avaliar(a.venda.preco, efetivo, cfgProd);

        anaChips.textContent = "";
        anaChips.appendChild(chip("margem de contribuição " + pctFmt(aval.margemContribuicaoPct), aval.saudavel.margemContribuicao));

        /* Só o que ENTRA nesta conta. A margem do card é de CONTRIBUIÇÃO, e
           contribuição não desconta custo fixo — listar "operacional R$ 0,00"
           e "TACoS R$ 0,00" sugeria que eles fazem parte do número e estavam
           zerados por acaso. São duas linhas de ruído numa conta que precisa
           ser lida de relance. */
        anaContaTxt.textContent = "frete ML " + brl(aval.frete) +
          " (" + CalculoML.rotuloPeso(pesoKg) + " · " + CalculoML.rotuloFaixaPreco(a.venda.preco) + ")" +
          " · comissão " + brl(aval.comissaoMl - aval.frete) +
          " · imposto " + brl(aval.impostos);

        if (pesoSel) pesoSel.value = String(pesoKg);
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

    if (a.venda.url) {
      var linkMeli = document.createElement("a");
      linkMeli.href = a.venda.url;
      linkMeli.target = "_blank";
      linkMeli.rel = "noopener noreferrer";
      linkMeli.textContent = "Ver no Mercado Livre ↗";
      lw.appendChild(linkMeli);
    }

    body.appendChild(lw);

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
  function parDeFotosEl(urlML, urlForn, opcoes) {
    opcoes = opcoes || {};
    var par = document.createElement("span");
    par.className = "supp__par";
    par.title = "esquerda: anúncio no Mercado Livre · direita: fornecedor na JoomPro";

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

    par.appendChild(foto(urlML, "supp__pic--ml", "Foto do anúncio no Mercado Livre"));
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
    var marca  = { sem: "–", nao: "✗", duvida: "?", ok: "✓" }[estado];
    var porque = {
      sem: ": não foi conferido",
      nao: ": não cumpre",
      duvida: ": a foto não mostra",
      ok: ": cumpre"
    }[estado];

    var c = cell("supp__req supp__req--" + estado, marca);
    c.title = nome + porque;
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
    var p = iso.split("-");
    return MESES[parseInt(p[1], 10) - 1] + "/" + p[0].slice(2);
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

  function blocoDemanda(d) {
    var wrap = document.createElement("div");
    wrap.className = "demanda";

    var cap = document.createElement("p");
    cap.className = "supp__cap";
    cap.textContent = "Demanda medida no Mercado Livre";
    wrap.appendChild(cap);

    var grade = document.createElement("div");
    grade.className = "demanda__grade";
    wrap.appendChild(grade);

    if (d.visitasPorDia && d.visitasPorDia.length && d.visitasJanela > 0) {
      var pv = painelGrafico("Visitas por dia",
        int(d.visitasJanela) + " <span>em " + d.janelaDias + " dias</span>", null);
      grade.appendChild(pv);
      var dv = function () { desenharVisitas(pv._svg, d); };
      desenhos.push(dv);
      requestAnimationFrame(dv);
    }

    /* A avaliação aparece se HOUVER avaliação — o gráfico é que depende da
       série mensal. Enquanto os dois estavam na mesma condição, um produto com
       2.128 avaliações e nota 4,6 saía SEM NADA na tela só porque a fonte não
       entrega histórico por mês (é o caso do cubo da JoomPulse, que virou a
       fonte desde que /reviews/item passou a devolver 403). Número medido que
       não chega na tela é o mesmo que não ter medido. */
    if (d.avaliacoesTotal > 0) {
      var meses = (d.avaliacoesPorMes && d.avaliacoesPorMes.length)
        ? mesesParaGrafico(d.avaliacoesPorMes) : null;
      var pa = painelGrafico("Avaliações",
        int(d.avaliacoesTotal) + " <span>no total · média " +
          (d.avaliacoesMedia != null ? d.avaliacoesMedia.toFixed(1).replace(".", ",") : "—") +
          " ★</span>",
        null);
      grade.appendChild(pa);
      if (meses) {
        var da = function () { desenharAvaliacoes(pa._svg, meses); };
        desenhos.push(da);
        requestAnimationFrame(da);
      } else if (pa._svg) {
        /* sem série, o quadro do gráfico viraria um retângulo vazio sem
           explicação — dizer por que é melhor do que deixar em branco */
        pa._svg.remove();
        var semSerie = document.createElement("p");
        semSerie.className = "grafico__vazio";
        semSerie.textContent = "sem histórico por mês nesta fonte";
        pa.appendChild(semSerie);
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

  function paintResults() {
    var d = window.JOOM_DATA;
    el.cards.textContent = "";
    esconderTip();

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
      } else {
        titulo.textContent = "Nenhum produto foi encontrado.";
        /* Dizer só "não passou nos filtros" transfere para o cliente o trabalho
           de adivinhar qual. O motivo já está no data.js — basta mostrar. */
        var porque = resumoDosCortes(d || {});
        corpo = porque
          ? "A busca terminou e nenhum produto passou. " + porque
          : "A busca terminou, mas nenhum produto passou nos filtros.";
      }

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
      el.meta.textContent = "";
      /* também quando não sobrou card: a busca ACONTECEU e o termo dela é
         parte da resposta — "nada passou" sem dizer nada de quê não ajuda */
      tituloDaBusca(d);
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
        (naoConf === lista.length
          ? "Nenhum fornecedor foi conferido por foto"
          : naoConf + " de " + lista.length + " fornecedores não foram conferidos por foto") +
        '</p>' +
        '<p class="prevoo__lead">O fornecedor em destaque foi escolhido pelo preço, ' +
        'não por alguém ter confirmado que é o mesmo produto do anúncio — ' +
        'a margem pode ser de outra peça. A aba <em>Regras da busca</em> liga o refino de visão.</p>';
      el.cards.appendChild(faixa);
    }

    lista.forEach(function (a, i) {
      var card = makeCard(a);
      card.style.animationDelay = Math.min(i * 55, 400) + "ms";
      el.cards.appendChild(card);
    });

    /* VER OS QUE O CORTE DE DEMANDA ESCONDEU (13/08/2026, pedido do Lucas).
       O painel dizia "43 com menos de 10 visitas/dia" e não dava como olhar
       nenhum deles: para conferir se o corte estava apertado demais, era
       preciso mexer no config e rodar a busca inteira outra vez — gastando
       coleta e tokens já pagos. Agora eles vêm no data.js e a tela só decide
       se desenha.

       O padrão continua sendo o corte configurado: eles nascem escondidos,
       atrás de um clique, e cada card mostra as visitas que tem. O corte não
       muda — muda só o que dá para ver. */
    var ocultos = (d && d.abaixoDaDemanda) || [];
    if (ocultos.length) {
      var barra = document.createElement("div");
      barra.className = "maisdemanda";

      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "linkbtn";
      btn.textContent = "ver os " + ocultos.length + " abaixo de " +
        (d.minVisitasDia != null ? d.minVisitasDia : "?") + " visitas/dia";
      barra.appendChild(btn);
      el.cards.appendChild(barra);

      var aberto = false;
      btn.addEventListener("click", function () {
        if (aberto) {
          /* fechar: tira só os cards que ESTE botão criou */
          var fora = el.cards.querySelectorAll(".card--pouca-visita");
          for (var k = 0; k < fora.length; k++) fora[k].remove();
          btn.textContent = "ver os " + ocultos.length + " abaixo de " +
            (d.minVisitasDia != null ? d.minVisitasDia : "?") + " visitas/dia";
          aberto = false;
          return;
        }
        ocultos.forEach(function (a) {
          var c = makeCard(a);
          c.className += " card--pouca-visita";
          /* o número que explica o corte, no próprio card — sem ele o produto
             reaparece sem dizer por que estava fora */
          var tag = document.createElement("p");
          tag.className = "card__abaixo";
          tag.textContent = a.visitasAferidas != null
            ? "abaixo do corte · " + a.visitasAferidas + " visitas/30d (" +
              (a.visitasAferidas / 30).toFixed(1).replace(".", ",") + "/dia)"
            : "abaixo do corte de demanda";
          /* o card vem INTEIRO, como o dos publicados; a tarja compacta quando
             alguém está varrendo a lista e quer só passar o olho */
          tag.addEventListener("click", function () { c.classList.toggle("card--compacto"); });
          c.insertBefore(tag, c.firstChild);
          el.cards.appendChild(c);
        });
        btn.textContent = "esconder os " + ocultos.length + " abaixo do corte";
        aberto = true;
      });
    }

    el.meta.textContent = resumoDosCortes(d || {});
    tituloDaBusca(d);
    atualizarResultados();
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
  function resumoDosCortes(dados) {
    var partes = [];
    if (dados.semCusto) {
      partes.push(dados.semCusto + " sem fornecedor na JoomPro");
    }
    if (dados.ocultadosVisaoReprovou) {
      partes.push(dados.ocultadosVisaoReprovou + " em que a foto do fornecedor não confere");
    }
    if (dados.ocultadosSemMargem) {
      partes.push(dados.ocultadosSemMargem + " abaixo de " + (dados.minContribuicaoPct || 25) + "% de margem");
    }
    if (dados.ocultadosPoucaVisita) {
      partes.push(dados.ocultadosPoucaVisita + " com menos de " + (dados.minVisitasDia || 10) + " visitas/dia");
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
    var n = dados.ocultadosPoucaVisita || 0;
    if (!n) return "";
    return "Esses " + n + " têm custo medido — o que faltou foi demanda de " +
      (dados.minVisitasDia || 10) + " visitas/dia por anúncio. Em nicho pequeno " +
      "esse corte derruba a busca inteira: a aba \"Regras da busca\" ajusta o mínimo.";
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
  function atualizarResultados(p) {
    if (!el.results) return;
    var d = window.JOOM_DATA;
    var temResultado = !!(d && d.pedido);   // uma busca produziu tela (foto ou keyword)
    var temCard = el.cards.querySelectorAll(".card").length > 0;
    var stale   = !!(p && p.pedido && d && d.pedido && p.pedido !== d.pedido);
    var rodando = !!(p && p.pedido && d && d.pedido === p.pedido && p.fase === "rodando");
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
  function pintarAndamento(p) {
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
    var pct = Math.round((prontas / total) * 100);

    /* fase (estado.json via /api/progresso): "rodando" = a pipeline (Fable
       incluso) NAO terminou → esconde os cards e a barra nao chega a 100%.
       "concluido" = terminou → recarrega sozinho se o data.js carregado for de
       OUTRO pedido (pega os cards finais, sem F5). Sem fase = legado (normal). */
    var rodando = p.fase === "rodando";
    /* salvaguarda cosmética: se travar em "rodando" (ex.: Fable nao subiu), libera a
       barra em 12min. NÃO dispara reload (esse só sai com fase==="concluido"). */
    if (rodando) {
      pintarAndamento.desde = pintarAndamento.desde || {};
      if (!pintarAndamento.desde[p.pedido]) pintarAndamento.desde[p.pedido] = Date.now();
      if (Date.now() - pintarAndamento.desde[p.pedido] > 12 * 60000) rodando = false;
    }

    if (rodando && pct >= 100) pct = 99;
    and.pct.textContent = pct + "%";
    and.fill.style.width = pct + "%";
    and.box.classList.toggle("is-completo", pct === 100 && !rodando);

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

  function pintarAlertaAndamento(p, prontas, pct) {
    if (!and.alerta) return;

    function calado() { and.alerta.hidden = true; and.alerta.innerHTML = ""; }

    if (p.fase === "concluido" || pct >= 100) return calado();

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
      and.alerta.hidden = false;
      and.alerta.className = "andamento__alerta andamento__alerta--parado";
      /* A ESTEIRA NÃO BUSCA. Ela roda sobre a fila que já está em
         dados/fila/ — mandar rodá-la para um pedido novo reprocessa a busca
         anterior e publica os produtos dela sob a palavra nova, calada.
         Quem monta a fila é o buscar.js (palavra) ou o modo-foto.js (foto),
         e os dois terminam chamando a esteira. O modo vem do servidor, que
         é quem lê o pedido.json. */
      function comandoDaBusca(prog) {
        return prog && prog.modo === "foto"
          ? "node scripts/modo-foto.js"
          : "node scripts/buscar.js";
      }

      and.alerta.innerHTML =
        "<strong>A busca começou e parou no primeiro passo.</strong> " +
        "A esteira chegou a ser iniciada, mas nenhuma etapa foi concluída — " +
        "o motivo aparece no terminal em que ela rodou. A causa mais comum é " +
        "uma conexão que caiu no meio." +
        '<span class="andamento__alerta-sub">Confira as conexões antes de ' +
        "tentar de novo: rodar o mesmo comando sem mudar nada dá no mesmo.</span>";
      return;
    }

    /* prontas <= 1: só a etapa que o próprio servidor marca ao gravar o
       pedido. Ninguém tocou no arquivo depois dela. */
    if (prontas <= 1 && parado > NAO_COMECOU_MS) {
      and.alerta.hidden = false;
      and.alerta.className = "andamento__alerta andamento__alerta--parado";
      /* Num clone sem `npm install`, a esteira estoura em MODULE_NOT_FOUND
         antes do primeiro passo. Mandar a pessoa para um comando que quebra
         gasta a confiança dela no aviso inteiro — e o próximo, que estaria
         certo, ela não segue mais. O servidor diz se falta instalar. */
      and.alerta.innerHTML =
        "<strong>O pedido foi registrado, mas a busca ainda não começou.</strong> " +
        "O painel guarda o pedido; quem sai atrás dos dados é a esteira, " +
        "que roda à parte e precisa ser iniciada:" +
        (p.precisaInstalar
          ? '<code class="conex__cmd">npm install &amp;&amp; ' + comandoDaBusca(p) + '</code>' +
            '<span class="andamento__alerta-sub">As dependências ainda não foram ' +
            "instaladas nesta cópia — sem o <code>npm install</code> a busca para " +
            "no primeiro passo.</span>"
          : '<code class="conex__cmd">' + comandoDaBusca(p) + '</code>' +
            '<span class="andamento__alerta-sub">Assim que ela subir, a barra anda ' +
            "sozinha — não precisa pedir de novo.</span>");
      return;
    }

    if (parado > SEM_AVANCO_MS) {
      and.alerta.hidden = false;
      and.alerta.className = "andamento__alerta andamento__alerta--parado";
      and.alerta.innerHTML =
        "<strong>A busca não avança há " + Math.round(parado / 60000) + " min.</strong> " +
        "Ela pode estar num passo demorado ou ter parado no meio — " +
        "o terminal onde a esteira roda diz qual dos dois." +
        '<span class="andamento__alerta-sub">O que já foi medido está guardado: ' +
        "recomeçar não perde o trabalho feito até aqui.</span>";
      return;
    }

    calado();
  }

  function buscarAndamento() {
    fetch("/api/progresso", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(pintarAndamento)
      .catch(function () { /* servidor fora do ar: silencioso */ });
  }

  buscarAndamento();
  setInterval(buscarAndamento, 2500);

  /* ─────────────  MEMÓRIA DE CUSTOS  ───────────── */

  /* Percentuais que saem de toda venda. Vêm de config/custos.json via
     /api/custos; até chegarem (ou sem servidor), valem os padrões do
     calculo-ml.js — os mesmos números do arquivo. */
  var custosCfg = null;

  var cfgEl = {
    form:        document.getElementById("custos-form"),
    imposto:     document.getElementById("custo-imposto"),
    comissao:    document.getElementById("custo-comissao"),
    peso:        document.getElementById("custo-peso"),
    margemMin:   document.getElementById("custo-margem-min"),
    salvar:      document.getElementById("custos-salvar"),
    msg:         document.getElementById("custos-msg")
  };

  function preencherCustos(cfg) {
    custosCfg = cfg;
    if (cfgEl.imposto) cfgEl.imposto.value = cfg.impostoPct;
    if (cfgEl.comissao) cfgEl.comissao.value = cfg.comissaoMlPct;
    if (cfgEl.peso) cfgEl.peso.value = cfg.pesoPadraoKg;
    if (cfgEl.margemMin) cfgEl.margemMin.value = cfg.margemLucroMinimaPct;
  }

  function avisoCustos(texto, tom) {
    if (!cfgEl.msg) return;
    cfgEl.msg.textContent = texto;
    cfgEl.msg.className = "form__msg" + (tom ? " form__msg--" + tom : "");
    clearTimeout(avisoCustos.t);
    if (tom !== "erro") {
      avisoCustos.t = setTimeout(function () { cfgEl.msg.textContent = ""; }, 6000);
    }
  }

  fetch("/api/custos", { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (cfg) {
      preencherCustos(cfg);
      paintResults();   /* os cards recalculam com a memória gravada */
    })
    .catch(function () { /* servidor fora do ar: seguem os padrões */ });

  /* peso do pacote por produto — config/pesos.json via /api/pesos */
  var pesosPorId = {};

  fetch("/api/pesos", { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (mapa) {
      pesosPorId = mapa || {};
      paintResults();
    })
    .catch(function () { /* sem servidor: padrão para todos */ });

  if (cfgEl.form) {
    cfgEl.form.addEventListener("submit", function (e) {
      e.preventDefault();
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
          return corpo;
        })())
      })
      .then(function (r) {
        if (!r.ok) return r.json().then(function (j) { throw new Error(j.erro || r.status); });
        return r.json();
      })
      .then(function (cfg) {
        preencherCustos(cfg);
        paintResults();
        avisoCustos("Salvo e já refletem na memória nova.", "ok");
      })
      .catch(function (e) {
        avisoCustos("Não salvou: " + e.message + ". O servidor está rodando? (node server.js)", "erro");
      })
      .then(function () { cfgEl.salvar.disabled = false; });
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
      if (ativa) b.setAttribute("aria-current", "page");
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
        h += '<td class="' + (colunas[i].num ? "num" : "") + '">' + celula + "</td>";
      });
      h += "</tr>";
    });
    return h + "</tbody></table></div>";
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
    d = histDados || { buscas: [], palavras: [], melhores: [] };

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
       { titulo: "publicados", num: true }, { titulo: "ocultados", num: true },
       { titulo: "" }],
      (d.buscas || []).map(function (b) {
        var oc = b.ocultados || {};
        var soma = (oc.semCusto || 0) + (oc.semMargem || 0) + (oc.poucaVisita || 0) + (oc.visaoReprovou || 0);
        var detalhe = [];
        if (oc.semCusto) detalhe.push(oc.semCusto + " sem custo");
        if (oc.semMargem) detalhe.push(oc.semMargem + " sem margem");
        if (oc.poucaVisita) detalhe.push(oc.poucaVisita + " pouca visita");
        if (oc.visaoReprovou) detalhe.push(oc.visaoReprovou + " visão reprovou");
        return [
          dataCurta(b.quando),
          esc(b.consulta || "(por foto)"),
          esc(b.modo || "—"),
          /* O número vira porta. A base sempre soube QUAIS produtos cada busca
             publicou — faltava um caminho da contagem até eles, e sem isso
             "24 publicados" era um número que não levava a lugar nenhum. */
          b.publicados
            ? '<button class="hist__vinculo hist__abrirbusca" data-quando="' + esc(b.quando) +
              '" data-consulta="' + esc(b.consulta || "(por foto)") + '">' +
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
           conta para a palavra "berloque" */
        var alvoPal = String(p.palavra || "").toLowerCase();
        var quantos = (d.melhores || []).filter(function (m) {
          return String(m.palavra || "").toLowerCase().indexOf(alvoPal) >= 0;
        }).length;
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
        : "Nenhuma pesquisa de palavra na base. Rode: node scripts/salvar-pesquisa.js <arquivo.json>"
    );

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
        aviso.innerHTML = "os <strong>" + buscaAberta.produtos.length +
          "</strong> " + (buscaAberta.produtos.length === 1 ? "produto publicado" : "produtos publicados") +
          " pela busca <strong>" + esc(buscaAberta.consulta) +
          "</strong> de " + esc(dataCurta(buscaAberta.quando)) +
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
      (buscaAberta.produtos || []).forEach(function (p) {
        try { grade.appendChild(makeCard(achadoDaBase(p))); }
        catch (e) { /* registro antigo em formato incompatível: pula, não derruba a lista */ }
      });
      if (!grade.children.length) {
        histEl.produtos.innerHTML = '<p class="hist__vazio">Esta busca não deixou produto publicado.</p>';
      } else {
        histEl.produtos.appendChild(grade);
      }
      return;
    }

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
          brl(p.custoEfetivo),
          pctFmt(p.margemContribuicaoPct) +
            (p.margemRecalculada ? '<span class="hist__sub" title="calculada depois, a partir do preço e do custo que a base guardou — não foi medida no dia"> *</span>' : ""),
          int(p.fornecedores),
          '<button class="hist__conferir" title="ver os candidatos que a busca trouxe e o veredito de cada um"' +
            ' data-id="' + esc(p.id) + '" data-nome="' + esc(p.nome || p.id) + '">conferência</button>' +
          '<button class="hist__excluir" title="tirar do histórico"' +
            ' data-quando="' + esc(p.quando) + '" data-id="' + esc(p.id) +
            '" data-nome="' + esc(p.nome || p.id) + '">excluir</button>'
        ];
      }),
      filtroProdutoPorPalavra ? "Nenhum produto medido para essa palavra." : "Nenhum produto na base ainda."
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
    var temAsterisco = produtos.some(function (p) { return p.margemRecalculada; });

    if (temDifere || temAsterisco) {
      var legenda = document.createElement("div");
      legenda.className = "hist__legenda";
      var itens = [];
      if (temDifere) {
        itens.push('<span class="hist__visao hist__visao--nao">⚠ difere</span> ' +
          "a foto do fornecedor não é a mesma peça do anúncio — o custo ao lado " +
          "é de outro produto, e a contribuição com ele. Abra a " +
          "<strong>conferência</strong> da linha para ver os outros candidatos.");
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
        .then(function (r) { return r.json(); })
        .then(function (resp) {
          if (resp.erro) throw new Error(resp.erro);
          buscaAberta = {
            quando: quandoBusca,
            consulta: abrir.dataset.consulta || "(por foto)",
            produtos: resp.produtos || []
          };
          filtroProdutoPorPalavra = "";
          pintarHistorico(null);
          verSubAba("produtos");
        })
        .catch(function (err) { avisoHistorico("não consegui abrir a busca: " + err.message, true); })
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
        .then(function (r) { return r.json(); })
        .then(function (resp) {
          if (resp.erro) throw new Error(resp.erro);
          /* Recarregar ANTES de avisar: o `pintarHistorico` reescreve a área
             do aviso, e avisar primeiro fazia a mensagem (com o desfazer)
             sumir no mesmo instante em que aparecia. */
          return recarregarHistorico().then(function () { avisarExclusao(nome, alvo); });
        })
        .catch(function (err) {
          btnEx.disabled = false;
          avisoHistorico("não consegui excluir: " + err.message, true);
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

  function avisarExclusao(nome, alvo) {
    var el = document.getElementById("hist-filtroaviso");
    if (!el) return;
    el.hidden = false;
    el.innerHTML = '<strong>' + esc(nome) + "</strong> saiu do histórico · " +
      '<button class="linkbtn" id="hist-desfazer">desfazer</button>';
    var btn = document.getElementById("hist-desfazer");
    if (btn) btn.addEventListener("click", function () {
      btn.disabled = true;
      fetch("/api/base/excluir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.assign({ desfazer: true }, alvo))
      })
        .then(function () { el.hidden = true; el.innerHTML = ""; return recarregarHistorico(); })
        .catch(function (err) { avisoHistorico("não consegui desfazer: " + err.message, true); });
    });
  }

  /* Recarrega o histórico E, se houver uma busca aberta, os produtos dela.
     A busca aberta vem de outra rota e fica numa variável — sem recarregá-la
     junto, excluir uma linha atualizava o resumo lá em cima e deixava a
     tabela idêntica, com a linha excluída ainda na tela. */
  function recarregarHistorico() {
    var pedidos = [
      fetch("/api/historico", { cache: "no-store" }).then(function (r) { return r.json(); })
    ];
    if (buscaAberta) {
      pedidos.push(
        fetch("/api/base/busca?quando=" + encodeURIComponent(buscaAberta.quando), { cache: "no-store" })
          .then(function (r) { return r.json(); })
          .catch(function () { return null; })
      );
    }
    return Promise.all(pedidos).then(function (rs) {
      if (rs[1] && rs[1].produtos && buscaAberta) buscaAberta.produtos = rs[1].produtos;
      pintarHistorico(rs[0]);
    });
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
  fetch("/api/conferencia", { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      var lista = (d && d.conferencias) || [];
      if (!lista.length) return;
      var alvo = document.getElementById("hist-filtroaviso");
      if (!alvo || !alvo.parentNode) return;
      var faixa = document.createElement("p");
      faixa.className = "conf__feitas";
      /* O botão dizia "MLB7079083936 · 8 de 35": um código de anúncio e dois
         números sem unidade. As exigências que a própria API já devolve
         dizem QUAL produto é ("par de brincos · argola retangular · cor
         dourada") sem que ninguém precise decorar id de anúncio — e "8 dos 35
         candidatos serviram" diz o que os dois números eram. */
      faixa.innerHTML =
        (lista.length === 1
          ? "<strong>1</strong> produto já teve os fornecedores conferidos um a um: "
          : "<strong>" + lista.length + "</strong> produtos já tiveram os fornecedores conferidos um a um: ") +
        lista.map(function (c) {
          var quem = (c.exigencias || []).length
            ? c.exigencias.join(" · ")
            : c.id;
          return '<button class="hist__conferir" data-id="' + esc(c.id) +
            '" data-nome="' + esc(quem) + '" title="anúncio ' + esc(c.id) + '">' +
            esc(quem) + " — " + c.aprovados + " dos " + c.candidatos + " candidatos serviram" +
            "</button>";
        }).join(" ");
      alvo.parentNode.insertBefore(faixa, alvo);
    })
    .catch(function () { /* sem servidor ou sem conferência: a faixa não aparece */ });

  document.addEventListener("click", function (e) {
    var btnConf = e.target.closest && e.target.closest(".hist__conferir");
    if (!btnConf) return;
    var idConf = btnConf.dataset.id;
    var painel = document.getElementById("conf-painel");
    if (!painel) return;

    btnConf.disabled = true;
    painel.hidden = false;
    painel.innerHTML = '<p class="hist__sub">abrindo a conferência de ' + esc(btnConf.dataset.nome) + "…</p>";
    painel.scrollIntoView({ block: "start", behavior: "smooth" });

    fetch("/api/conferencia?id=" + encodeURIComponent(idConf), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (c) {
        if (c.erro) throw new Error(c.erro);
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
          painel.appendChild(cell("hist__sub",
            "Este produto ainda não passou pela conferência por ficha. " +
            "Ela roda com a busca (aba Regras liga o refino) ou pelo comando " +
            "node scripts/conferir-ficha.js " + idConf));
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
        if (c.produto) {
          var venda = document.createElement("p");
          venda.className = "conf__venda";
          venda.innerHTML = "vende <strong>" + brl(c.produto.venda) + "</strong> no Mercado Livre" +
            (c.produto.palavra ? ' · achado pela palavra <strong>' + esc(c.produto.palavra) + "</strong>" : "") +
            (c.produto.categoria ? ' <span class="hist__sub">· ' + esc(c.produto.categoria) + "</span>" : "");
          painel.appendChild(venda);
        }

        var exig = (c.conferencia.exigencias || []).slice(0, 3);
        var resumo = document.createElement("p");
        resumo.className = "conf__resumo";
        resumo.textContent = c.conferencia.aprovados + " de " + c.candidatos.length +
          " candidatos da busca cumprem as " + exig.length + " exigências" +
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
          linha.className = "supp__row supp__row--fora" + (cd.aprovado ? " conf__ok" : "");

          var head = document.createElement("span");
          head.className = "supp__head supp__head--forn";
          head.appendChild(parDeFotosEl(c.fotoAlvo, cd.imagem, { vazioVisivel: true }));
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
          if (cd.custoOrigem) custoCel.title = "custo " + cd.custoOrigem +
            (cd.custoOrigem === "vitrine" ? " — piso da faixa, não o preço medido" : "");
          linha.appendChild(custoCel);

          linha.appendChild(cell("supp__margem num",
            cd.margemPct == null ? "—" : pctFmt(cd.margemPct)));

          exig.forEach(function (nome) {
            linha.appendChild(celulaExigencia(nome, cd.veredito));
          });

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
        painel.innerHTML = '<p class="form__msg--erro">não consegui abrir a conferência: ' +
          esc(err.message) + "</p>";
        btnConf.disabled = false;
      });
  });

  fetch("/api/historico", { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(pintarHistorico)
    .catch(function () {
      /* sem servidor o painel ainda abre pelo data.js; o histórico é que exige
         o disco, então ele avisa em vez de sumir sem explicação */
      if (histEl.meta) histEl.meta.textContent = "histórico indisponível — o servidor está rodando? (node server.js)";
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

  function pintarConexoes(d) {
    var grade = document.getElementById("conex-grade");
    var meta = document.getElementById("conex-meta");
    if (!grade) return;

    var itens = [
      { nome: "Mercado Livre", chave: "mercadoLivre", oque: "visitas e comissão real" },
      { nome: "Joom Pulse", chave: "joomPulse", oque: "demanda, preço e avaliações" },
      { nome: "JoomPro", chave: "joomPro", oque: "custo de importação" }
    ];

    grade.innerHTML = itens.map(function (i) {
      var c = d[i.chave] || {};
      return '<div class="conex__cartao conex__cartao--' + (c.ligado ? "on" : "off") + '">' +
        '<p class="conex__nome"><span class="conex__ponto" aria-hidden="true"></span>' + esc(i.nome) + "</p>" +
        '<p class="conex__oque">' + esc(i.oque) + "</p>" +
        '<p class="conex__detalhe">' + esc(c.detalhe || "—") + "</p>" +
        (c.via ? '<p class="conex__via">' + esc(c.via) + "</p>" : "") +
        (c.comando
          ? '<code class="conex__cmd">' + esc(c.comando) + "</code>" +
            '<button type="button" class="conex__copiar" data-cmd="' + esc(c.comando) + '">copiar comando</button>'
          : "") +
        "</div>";
    }).join("");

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
      if (m.visitas) partes.push("visitas " + m.visitas);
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
    joomPulse:    "a demanda do mercado",
    mercadoLivre: "as visitas do anúncio"
  };

  var NOME_CONEXAO = {
    mercadoLivre: "Mercado Livre",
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
    var caixa = document.getElementById("prevoo");
    var form = document.getElementById("search-form");
    var titulo = document.getElementById("composer-h");
    if (!caixa) return;

    function liberar() {
      caixa.hidden = true;
      caixa.innerHTML = "";
      if (form) form.hidden = false;
      if (titulo) titulo.textContent = "Como você quer procurar";
    }

    if (naoDeuParaMedir) { liberar(); return; }

    var caidas = Object.keys(PAPEL_CONEXAO).filter(function (k) {
      return !(d[k] || {}).ligado;
    });

    if (!caidas.length) { liberar(); return; }

    if (form) form.hidden = true;
    if (titulo) titulo.textContent = "Conecte antes de procurar";

    caixa.hidden = false;
    caixa.className = "prevoo prevoo--trava";
    var papeis = listaEmPortugues(caidas.map(function (k) { return PAPEL_CONEXAO[k]; }));

    caixa.innerHTML =
      '<p class="prevoo__titulo">' +
        (caidas.length > 1 ? "Faltam " : "Falta ") + esc(papeis) +
      "</p>" +
      '<p class="prevoo__lead">' +
        "É disso que a busca tira número. Rode o comando " +
        (caidas.length > 1 ? "de cada uma " : "") +
        "e confira de novo — leva menos tempo do que descobrir no fim de uma busca." +
      "</p>" +
      '<ul class="prevoo__lista">' +
        caidas.map(function (k) {
          var c = d[k] || {};
          return "<li><strong>" + esc(NOME_CONEXAO[k]) + "</strong> — " +
            esc(c.detalhe || "fora do ar") +
            (c.comando ? '<code class="conex__cmd">' + esc(c.comando) + "</code>" : "") +
            "</li>";
        }).join("") +
      "</ul>" +
      (conferidoAgora
        ? '<p class="prevoo__nota">conferido agora — o estado acima é o de agora há pouco</p>'
        : "") +
      '<div class="prevoo__acoes">' +
        '<button type="button" class="btn btn--ghost" id="prevoo-conferir">Já conectei — conferir</button>' +
        '<button type="button" class="linkbtn" id="prevoo-ver">abrir Conexões</button>' +
      "</div>";

    var verBtn = document.getElementById("prevoo-ver");
    if (verBtn) verBtn.addEventListener("click", function () { irParaAba("conexoes"); });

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

  function medirConexoes(porPedido) {
    return fetch("/api/conexoes", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        conferidoAgora = !!porPedido;
        pintarConexoes(d);
        pintarPrevoo(d);
      })
      .catch(function () {
        var meta = document.getElementById("conex-meta");
        if (meta) meta.textContent = "não deu para verificar — o servidor está rodando? (node server.js)";
        /* Servidor fora do ar é problema de quem opera, não motivo para esconder
           o formulário de quem só quer buscar. */
        pintarPrevoo({}, true);
      });
  }

  medirConexoes();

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

  function preencherRegras(r) {
    if (!r) return;
    if (regEl.contribuicao) regEl.contribuicao.value = r.minContribuicaoPct;
    if (regEl.visitas) regEl.visitas.value = r.minVisitasDia;
    if (regEl.fornecedores) regEl.fornecedores.value = r.maxFornecedoresPorCard;
    if (regEl.visao) regEl.visao.checked = !!r.exigirVisaoAprovada;
    if (regEl.visaoLigada) regEl.visaoLigada.checked = !!r.refinoVisao;
    if (regEl.modelo && r.modeloVisao) regEl.modelo.value = r.modeloVisao;

    /* Variável de ambiente vence o arquivo na hora de montar o painel. Salvar
       na tela e a esteira cortar por outro número seria o pior tipo de bug:
       silencioso e com a tela dizendo o contrário. */
    var env = r._envAtiva || {};
    var quais = Object.keys(env);
    if (regEl.msg && quais.length) {
      regEl.msg.className = "form__msg form__msg--erro";
      regEl.msg.textContent = "Atenção: " + quais.map(function (k) {
        return k + " está fixado em " + env[k] + " por variável de ambiente";
      }).join(" · ") + " — a esteira vai usar esse valor, não o daqui.";
    }
  }

  /* O QUE ESTE NÚMERO FARIA COM A BUSCA QUE ESTÁ NA TELA.
     Mexer na demanda mínima é um tiro no escuro: a regra só passa a valer
     quando a esteira montar o painel de novo, e a tela avisa isso — mas não
     responde a pergunta que a pessoa está fazendo enquanto digita, que é
     "quantos produtos eu ganho se baixar para 3?". Sem resposta, o jeito de
     descobrir é rodar a esteira inteira e ver — gastando coleta e tokens já
     pagos para reaplicar um corte sobre número que já está medido.

     A conta sai de graça no cliente: desde 13/08 o data.js carrega os produtos
     cortados por demanda com as visitas de cada um (`abaixoDaDemanda`), então
     é só contar quantos passariam do outro lado da régua.

     É PREVISÃO, NÃO APLICAÇÃO — o texto diz "entrariam", no futuro, e a regra
     continua valendo só na próxima montagem. Prometer que aplicou seria pior
     do que não ter o aviso. */
  function preverDemanda() {
    var alvo = document.getElementById("regra-visitas-previa");
    if (!alvo || !regEl.visitas) return;
    var d = window.JOOM_DATA;
    var fora = (d && d.abaixoDaDemanda) || [];
    var publicados = (d && d.achados || []).length;
    var novo = Number(regEl.visitas.value);
    if (!d || !d.consulta || !isFinite(novo)) { alvo.textContent = ""; return; }
    if (!fora.length && novo >= (d.minVisitasDia || 0)) { alvo.textContent = ""; return; }

    /* A RÉGUA CORTA NOS DOIS SENTIDOS.
       A primeira versão só somava quem ENTRARIA vindo dos cortados, e por isso
       subir o corte para 10/dia dizia "19 entrariam — hoje são 19": ninguém
       entra, e ninguém saía da conta porque os publicados não eram medidos de
       novo. Número que não se mexe quando a régua aperta é pior que número
       nenhum — parece que a mudança não faz efeito. */
    function visitasDe(a) {
      if (a.visitasAferidas != null) return a.visitasAferidas;
      if (a.venda && a.venda.indice && typeof a.venda.indice.visitas30d === "number") {
        return a.venda.indice.visitas30d;
      }
      return (a.venda && a.venda.visitas30d) || 0;
    }
    var minimo = novo * 30;
    var ficam = (d.achados || []).filter(function (a) { return visitasDe(a) >= minimo; }).length;
    var entram = fora.filter(function (a) { return visitasDe(a) >= minimo; }).length;
    var total = ficam + entram;

    if (novo === d.minVisitasDia) {
      alvo.textContent = "é o corte que montou esta busca: " + publicados + " no painel, " +
        fora.length + " fora.";
      return;
    }
    alvo.textContent = "com " + novo + "/dia seriam " + total +
      " produtos nesta busca — hoje são " + publicados +
      (total > publicados ? " (+" + (total - publicados) + ")"
        : total < publicados ? " (−" + (publicados - total) + ")" : "") + ".";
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
      alvo.textContent = "nesta busca nenhuma comissão foi medida — este valor vale para os " +
        todos.length + " produtos.";
      return;
    }
    var pcts = medidos.map(function (a) { return a.venda.comissaoPct; });
    var min = Math.min.apply(null, pcts), max = Math.max.apply(null, pcts);
    var fora = todos.length - medidos.length;
    alvo.textContent = medidos.length + " dos " + todos.length +
      " produtos desta busca usam a comissão medida no anúncio (" +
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
    .then(function (r) { return r.json(); })
    .then(function (r) {
      /* Também num global: o card usa `maxFornecedoresPorCard` para saber
         quantos fornecedores mostrar antes do "ver o restante", e ele é
         desenhado antes desta resposta chegar. Sem o global, o card cairia
         sempre no padrão 3 e a regra da tela não valeria para nada — que é
         exatamente o defeito que ela tinha até hoje, por outro motivo. */
      window.JOOM_REGRAS = r;
      preencherRegras(r);
      /* agora o campo de visitas tem o valor em vigor: a prévia pode falar */
      preverDemanda();
    })
    .catch(function () { /* sem servidor: a aba mostra os padrões do HTML */ });

  if (regEl.form) {
    regEl.form.addEventListener("submit", function (e) {
      e.preventDefault();
      regEl.salvar.disabled = true;

      fetch("/api/regras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minContribuicaoPct: Number(regEl.contribuicao.value),
          minVisitasDia: Number(regEl.visitas.value),
          maxFornecedoresPorCard: Number(regEl.fornecedores.value),
          exigirVisaoAprovada: !!regEl.visao.checked,
          refinoVisao: !!(regEl.visaoLigada && regEl.visaoLigada.checked),
          modeloVisao: regEl.modelo ? regEl.modelo.value : undefined
        })
      })
      .then(function (r) {
        if (!r.ok) return r.json().then(function (j) { throw new Error(j.erro || r.status); });
        return r.json();
      })
      .then(function (r) {
        preencherRegras(r);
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

             O comando vai em <code> e o texto é fixo — nada aqui vem do
             servidor, então não há como um valor virar marcação. */
          regEl.msg.textContent = "Salvo. Os cards na tela continuam com a regra anterior. Para aplicar ao que já está medido, sem repetir a busca, rode ";
          var cmd = document.createElement("code");
          cmd.textContent = "node scripts/montar-data.js";
          regEl.msg.appendChild(cmd);
          regEl.msg.appendChild(document.createTextNode(" e recarregue a página."));
        }
      })
      .catch(function (e) {
        if (regEl.msg) {
          regEl.msg.className = "form__msg form__msg--erro";
          regEl.msg.textContent = "Não salvou: " + e.message + ". O servidor está rodando? (node server.js)";
        }
      })
      .then(function () { regEl.salvar.disabled = false; });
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
