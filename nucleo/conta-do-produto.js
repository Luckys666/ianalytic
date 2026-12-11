/* ============================================================
   conta-do-produto.js — o que entra na conta de UM produto

   A conta é uma só: nucleo/calculo-ml.js (zona travada). O que muda de um
   produto para outro são dois parâmetros dela, e os dois têm uma versão
   MEDIDA e um padrão para quando ninguém mediu:

     · o peso do pacote, que decide a faixa de frete — medido quando alguém
       o informou em config/pesos.json (o seletor do card grava lá); sem
       isso, o pesoPadraoKg da Memória de custos;
     · a comissão do Mercado Livre, que é POR ANÚNCIO (Clássico x Premium,
       14% x 19% na mesma categoria) — medida pela API oficial
       (scripts/comissao-ml.js → venda.comissaoPct); sem isso, o percentual
       único da Memória de custos.

   POR QUE ISTO É UM ARQUIVO
   Até 01/10/2026 cada consumidor da conta montava esses parâmetros à sua
   maneira — o card, o montar-data, o relatório final, o reparar-base e a
   tela de conferência —, e o relatório tinha esquecido a comissão. A manilha
   saía com 55,1% no relatório e 59,6% no card: um usava os 16,5% da memória,
   o outro os 12% medidos no anúncio. Duas margens para o mesmo produto, as
   duas com a marca do Joom Pulse. Agora todos perguntam aqui, e a fórmula
   continua sendo a do calculo-ml.js — este arquivo não faz conta nenhuma.

   Uso (Node e navegador; no painel, carregado depois do calculo-ml.js):

       ContaDoProduto.parametros(custos, { pesoKg: 2, comissaoPct: 12 })
       → { cfg, pesoKg, pesoEstimado, comissaoPct, comissaoMedida }

       ContaDoProduto.venda(registroDoCard)
       → { preco, comissaoPct }   (o lado da venda, do mesmo registro do card)

       ContaDoProduto.custoDeEntrega(valor, unidadesDoAnuncio, quantidadeDaVariante)
       → { custo, multiplicador, entrega, aConfirmar, alternativa }
                                  (o custo de entregar o que o anúncio vende)

   `cfg` vai direto para CalculoML.avaliar(preco, custo, cfg).
   ============================================================ */

(function (raiz) {
  "use strict";

  var CalculoML = (typeof module !== "undefined" && module.exports)
    ? require("./calculo-ml.js")
    : raiz.CalculoML;

  /* peso informado só vale se for um número positivo: 0, vazio ou lixo no
     arquivo contam como "ninguém informou", e o card diz que é estimado */
  function pesoInformado(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : null;
  }

  /* O PESO QUE O FORNECEDOR DECLARA — e só quando ele diz a unidade.
     Desde o #127 a coleta grava, por candidato, `pesoDeclarado` =
     { gramas, fonte, rotulo, valor }, vindo dos atributos da rota de produto
     da JoomPro. O `gramas` sai do normalizarGramas do peso-parser.js, que
     ADIVINHA quando não há unidade: "2.4" vira 2,4 kg (abaixo de 10 é kg),
     "260" vira 260 g, e "2 lb" vira 2 kg. A fixture do próprio #127 é assim:
     "Peso líquido: 2.4", sem unidade.

     Aqui só entra o que é inequívoco:
       · `valor` com a unidade escrita ("1.2 kg", "850g", "1,2 quilos"), ou
       · `valor` só com o número e a unidade no RÓTULO ("Peso (kg)"), ou
     Texto livre de descrição não confirma a variante escolhida.
     O resto volta null com o motivo, para o card e a trava contarem. A conta
     é refeita a partir do texto, não do `gramas` adivinhado. */
  var UNIDADE = { kg: 1000, quilo: 1000, quilos: 1000, kilo: 1000, kilos: 1000,
    g: 1, gr: 1, grama: 1, gramas: 1, gram: 1, grams: 1 };
  var RE_COM_UNIDADE = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|quilos?|kilos?|gramas?|grams?|gr|g)\s*$/i;
  var RE_SO_NUMERO = /^\s*(\d+(?:[.,]\d+)?)\s*$/;
  var RE_UNIDADE_NO_ROTULO = /\(\s*(kg|g|gramas?|quilos?)\s*\)/i;

  function lerPesoDeclarado(pd) {
    if (!pd || typeof pd !== "object") return { kg: null, motivo: null };
    if (/capacid|suport|carga|m[aá]xim|capacity|load|usu[aá]rio/i.test(String(pd.rotulo || ""))) return {kg:null,motivo:"capacidade de carga não é peso do produto"};
    if (pd.fonte === "descrição") return {kg:null,motivo:"peso em texto livre não confirma o peso do produto escolhido"};
    var gramas = null;
    var valor = pd.valor != null ? String(pd.valor) : null;
    var m;
    if (valor && /[.,]\d{3}(?:\s*(?:kg|quilos?|kilos?|gramas?|grams?|gr|g)\s*)?$/i.test(valor)) return {kg:null,motivo:"formato ambíguo"};
    if (valor && (m = RE_COM_UNIDADE.exec(valor))) {
      gramas = parseFloat(m[1].replace(",", ".")) * UNIDADE[m[2].toLowerCase()];
    } else if (valor && RE_SO_NUMERO.test(valor) && (m = RE_UNIDADE_NO_ROTULO.exec(String(pd.rotulo || "")))) {
      gramas = parseFloat(valor.replace(",", ".")) * UNIDADE[m[1].toLowerCase()];
    } else {
      return { kg: null, motivo: "sem unidade" };
    }
    if (!isFinite(gramas) || gramas < 1 || gramas > 50000) return { kg: null, motivo: "fora da faixa" };
    return { kg: gramas / 1000, motivo: null };
  }

  /* do peso do PRODUTO para o do PACOTE despachado — é por ele que o ML cobra
     o frete: pacote ≈ declarado × 1,3 + 50 g de embalagem, arredondado para
     cima até a faixa da tabela. A regra morava no scripts/pesos-joompro.js
     (faixaPacote do peso-parser.js), que gravava o resultado em
     config/pesos.json; veio para cá junto com a decisão do peso. */
  function pacoteDoDeclarado(kgProduto) {
    var pacoteKg = kgProduto * 1.3 + 0.05;
    var faixas = CalculoML.FAIXAS_PESO;
    for (var i = 0; i < faixas.length; i++) {
      if (pacoteKg <= faixas[i].kg) return faixas[i].kg;
    }
    return faixas[faixas.length - 1].kg;
  }

  /* MEDIDO, SENÃO PADRÃO — e medido tem duas fontes, nesta ordem:
       1. o peso que a PESSOA informou (seletor do card → config/pesos.json);
       2. o peso que o FORNECEDOR em destaque declarou, com unidade;
       3. o padrão da Memória de custos — este é o "estimado".
     O declarado conta como medido (o card deixa de dizer "a confirmar"), mas
     a fonte vai junto: a tela diz de onde o número saiu, e o seletor continua
     corrigindo — o que a pessoa informa ganha de tudo. */
  function parametros(custos, medido) {
    medido = medido || {};
    var cfg = Object.assign({}, custos || {});

    var informado = pesoInformado(medido.pesoKg);
    var declarado = lerPesoDeclarado(medido.pesoDeclarado);
    if ((Number(medido.kitSuspeito) > 1 || medido.quantidadeAConfirmar || (medido.multiplicador != null && Number(medido.multiplicador) !== 1)) && declarado.kg != null) declarado = {kg:null, motivo:"quantidade da venda não confirmada para este peso"};
    var fonte = "padrao";
    if (informado != null) {
      cfg.pesoPadraoKg = informado;
      fonte = "informado";
    } else if (declarado.kg != null) {
      cfg.pesoPadraoKg = pacoteDoDeclarado(declarado.kg);
      fonte = "declarado";
    }

    var comissaoMedida = typeof medido.comissaoPct === "number" && isFinite(medido.comissaoPct);
    if (comissaoMedida) cfg.comissaoMlPct = medido.comissaoPct;

    var t = CalculoML.taxas(cfg);
    return {
      cfg: cfg,
      pesoKg: t.pesoKg,
      pesoEstimado: fonte === "padrao",
      pesoFonte: fonte,
      /* o peso do PRODUTO, como o fornecedor declarou — o pesoKg acima é o do
         pacote */
      pesoDeclaradoKg: declarado.kg,
      /* havia peso declarado e ele não pôde ser usado ("sem unidade") */
      pesoDeclaradoIgnorado: declarado.motivo,
      comissaoPct: comissaoMedida ? medido.comissaoPct : t.ml * 100,
      comissaoMedida: comissaoMedida
    };
  }

  /* O FORNECEDOR QUE VIRA O CUSTO é o destaque — o primeiro da lista, que a
     esteira ordena por identidade e que nenhum consumidor reordena. O registro
     tem as mesmas duas formas da `venda` abaixo: o achado do data.js
     (`custo.fornecedores[0]`) e a linha da base (`destaque`). */
  function pesoDeclaradoDo(registro) {
    if (!registro) return null;
    var f = registro.custo && registro.custo.fornecedores && registro.custo.fornecedores[0];
    if (!f && registro.destaque) f = registro.destaque;
    return (f && f.pesoDeclarado) || null;
  }

  /* O QUE FOI MEDIDO PARA ESTE PRODUTO, tirado do próprio registro — a porta
     única dos consumidores da conta. O peso informado vem de fora (é o
     config/pesos.json de quem opera); o declarado e a comissão vêm do registro.
     Card, montar-data, relatório, reparar-base e conferência chamam isto, e
     por isso não podem discordar. */
  function medidoDo(registro, pesoInformadoKg, fornecedor) {
    var f = fornecedor || (registro && registro.custo && registro.custo.fornecedores && registro.custo.fornecedores[0]) || (registro && registro.destaque) || {};
    return {
      multiplicador: f.multiplicador,
      kitSuspeito: f.kitSuspeito,
      quantidadeAConfirmar: !!(f.quantidade && f.quantidade.aConfirmar),
      pesoKg: pesoInformadoKg,
      pesoDeclarado: fornecedor ? fornecedor.pesoDeclarado || null : pesoDeclaradoDo(registro),
      comissaoPct: venda(registro).comissaoPct
    };
  }

  /* A VENDA DE UM PRODUTO — o preço do anúncio e a comissão medida nele —,
     lida do MESMO registro que o card mostra. Ele tem duas formas, e as duas
     carregam o mesmo número:
       · o achado do data.js (`venda.preco`, `venda.comissaoPct`), que é o card
         da busca de agora;
       · a linha da base de uma busca arquivada (`precoVenda`, `comissaoPct`),
         que o nucleo/banco.js grava a partir daquele mesmo achado — e é o que
         o cartão do Histórico mostra.
     Até 01/10/2026 a tela de conferência lia a venda de um terceiro lugar, o
     dados/fila/meli.json da busca de AGORA: coincidia com o card quando o
     produto era da busca atual, e para um produto do Histórico não havia
     venda nenhuma — a margem saía "—" sem explicação, com o preço guardado na
     base a um arquivo de distância. Preço ausente ou que não é número
     positivo volta null: "não há venda" é diferente de "venda zero". */
  function venda(registro) {
    if (!registro) return { preco: null, comissaoPct: null };
    var v = registro.venda && typeof registro.venda === "object" ? registro.venda : null;
    var preco = v ? v.preco : registro.precoVenda;
    var comissao = v ? v.comissaoPct : registro.comissaoPct;
    return {
      preco: typeof preco === "number" && isFinite(preco) && preco > 0 ? preco : null,
      comissaoPct: typeof comissao === "number" && isFinite(comissao) ? comissao : null
    };
  }

  /* O CUSTO DE ENTREGAR O QUE O ANÚNCIO VENDE — o terceiro insumo da conta.

     O preço do fornecedor é o da VARIANTE dele, e a venda do Mercado Livre é a
     do ANÚNCIO. Quando um entrega uma peça e o outro dez, a conta de "uma peça
     contra uma venda" erra em 10×, e erra para o lado que engana: margem de
     70% num kit de 10 vendido a preço de kit, com o custo de uma peça.

     Só multiplica quando as DUAS pontas disseram quantas são:
       · anuncio  — unidades que UMA venda entrega (scripts/kit-parser.js,
                    unidadesPorVenda, sobre o título do anúncio); null = o título
                    não diz, o que NÃO é o mesmo que "1": o parser perdia 8 de
                    32 kits na busca "disco de corte" de 01/10/2026;
       · variante — o que a variante do fornecedor é (kit-parser,
                    quantidadeDaVariante): "embalagem" (caixa de N com preço por
                    peça — "800 pieces/box"), "conjunto" (N peças a um preço só —
                    "9pcs set"), "unidade" ("1 pc"), ou null quando não diz.

     Quando só uma fala, NÃO chuta: o custo fica o da variante, o motivo vai
     para o card ("quantidade por pacote não confirmada") e a margem fica a
     confirmar — o mesmo âmbar do peso estimado. Junto vai o OUTRO EXTREMO,
     calculado, porque "pode estar errado" não se compara com nada.

     ANÚNCIO SEM KIT CONTRA CONJUNTO: não divide. Dividir baixaria o custo e
     subiria a margem — a direção que engana — apoiado num "o anúncio vende uma
     peça" que ninguém leu. E o lote mínimo que o card mostra é contado em
     CONJUNTOS: com o preço do conjunto, custo e lote ficam na mesma unidade.

     Devolve { custo, multiplicador, entrega, aConfirmar, alternativa }:
       custo         o que sai do bolso para atender UMA venda (null sem valor)
       multiplicador anuncio ÷ entrega quando as duas falam; senão 1
       entrega       peças que UMA unidade da variante entrega (null = não diz)
       aConfirmar    o motivo, quando uma ponta falta; senão null
       alternativa   { custo, rotulo } — o outro extremo, quando aConfirmar */
  function custoValido(valor) {
    return typeof valor === "number" && isFinite(valor) && valor > 0 ? valor : null;
  }

  function custoDoFornecedor(f, unidades) {
    if (!f) return null;
    if (f.custoEfetivo != null) return custoValido(f.custoEfetivo);
    var valor = custoValido(f.valor);
    var mult = f.multiplicador != null ? f.multiplicador : (unidades || 1);
    return valor != null ? custoValido(valor * mult) : null;
  }

  function custoDeEntrega(valor, anuncio, variante, ambigua) {
    var r = { custo: null, multiplicador: 1, entrega: null, aConfirmar: null, alternativa: null };
    if (!(typeof valor === "number" && isFinite(valor) && valor > 0)) return r;
    r.custo = valor;
    if (variante && variante.tipo === "incerta") {
      r.aConfirmar = "o fornecedor informa pares; confirme quantas peças do produto o preço compra antes de comparar a venda";
      return r;
    }
    if (ambigua) {
      r.aConfirmar = "o título menciona um kit ou quantidade, mas não ficou claro quantas peças do produto compõem a venda";
      return r;
    }

    var n = (typeof anuncio === "number" && isFinite(anuncio) && anuncio > 1) ? anuncio : null;
    var v = variante && typeof variante === "object" ? variante : null;
    if (v && v.tipo === "conjunto" && v.n > 1) r.entrega = v.n;
    else if (v && (v.tipo === "embalagem" || v.tipo === "unidade")) r.entrega = 1;

    if (n && r.entrega > 1 && n < r.entrega) {
      r.aConfirmar = "o conjunto pode conter peças diferentes; confirme o custo da quantidade que a venda entrega";
      return r;
    }
    if (n && r.entrega) {
      r.multiplicador = n / r.entrega;
      r.custo = valor * r.multiplicador;
      return r;
    }
    if (n) {
      r.aConfirmar = "o anúncio entrega " + n + " peças por venda e a variante do fornecedor " +
        "não tem quantidade disponível nesta busca — a conta usa o preço de uma";
      r.alternativa = { custo: valor * n, rotulo: "se a variante for uma peça só (× " + n + ")" };
      return r;
    }
    if (r.entrega > 1) {
      r.aConfirmar = "o fornecedor vende em conjunto de " + r.entrega + " e o título do anúncio " +
        "não diz quantas peças a venda entrega — a conta usa o preço do conjunto";
      r.alternativa = { custo: valor / r.entrega, rotulo: "se a venda levar 1 peça (÷ " + r.entrega + ")" };
      return r;
    }
    return r;   /* nenhuma ponta fala em kit: uma peça contra uma venda */
  }

  /* O ESTADO DE QUANTIDADE DE UM FORNECEDOR, como o card e o relatório o leem.
     O montar-data grava `quantidade` ({ aConfirmar, alternativa }) desde
     01/10/2026; um data.js montado antes só tinha o kit do anúncio
     (`kitSuspeito`) — e a resposta para ele sai da MESMA decisão, com a
     variante desconhecida, em vez de uma segunda regra no painel. */
  function quantidadeDoFornecedor(f) {
    if (!f) return { aConfirmar: null, alternativa: null };
    if (f.quantidade && typeof f.quantidade === "object") {
      return { aConfirmar: f.quantidade.aConfirmar || null, alternativa: f.quantidade.alternativa || null };
    }
    var d = custoDeEntrega(f.valor, Number(f.kitSuspeito) || null, null);
    return { aConfirmar: d.aConfirmar, alternativa: d.alternativa };
  }

  function reais(v) {
    return "R$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /* DE QUANTAS PEÇAS É O CUSTO, quando a quantidade está a confirmar.
     Busca de prova de 10/12/2026: o "Kit 3 Escova" saía com R$ 4,58 no custo
     do card — o preço de UMA peça — e o aviso de quantidade ficava longe do
     número. A conta continua a mesma (a decisão é a do custoDeEntrega: sem a
     quantidade da variante, não se multiplica por suposição, e o outro extremo
     vai num chip ao lado); o que muda é o número dizer o que ele é, ali mesmo.
     null quando não há o que dizer (quantidade confirmada, ou dúvida de outro
     tipo, que tem o seu próprio aviso).

     A LEGENDA SAI DA MESMA DECISÃO DA CONTA, não dos campos soltos (revisão
     do PR #178): só os dois ramos do custoDeEntrega que ASSUMEM uma
     quantidade devolvem `alternativa` — "variante sem quantidade" (× n) e
     "anúncio sem quantidade" (÷ conjunto). Título ambíguo e variante em pares
     não assumem nada e não têm `alternativa`: lá a variante pode ter dito
     "4pcs set" ou "1 pair", e "custo de 1 peça" seria falso. E a frase diz
     que é a CONTA que assume — ninguém mediu que a variante é uma peça. */
  function legendaDaQuantidade(f) {
    if (!f) return null;
    var q = quantidadeDoFornecedor(f);
    if (!q.aConfirmar || !q.alternativa || custoValido(q.alternativa.custo) == null) return null;
    var n = Number(f.kitSuspeito);
    var entrega = Number(f.entrega);
    var alt = q.alternativa.custo;
    if (n > 1 && !(entrega > 1) && Math.abs(alt - n * custoValido(f.valor)) < 0.01) {
      return "a conta usa o preço de 1 unidade da opção: cada venda do anúncio leva " + n +
        " e a opção não diz quantas peças vêm (se vier 1 peça, as " + n + " custam " + reais(alt) + ")";
    }
    if (entrega > 1 && !(n > 1)) {
      return "a conta usa o preço do conjunto de " + entrega + ": o anúncio não diz quantas peças cada venda leva";
    }
    return null;
  }

  /* O PEDIDO MÍNIMO SÓ É DITO QUANDO É PLAUSÍVEL.
     O lote que a JoomPro devolve (`minQuantity`/`minTotalQuantity`) às vezes
     não é o lote do fornecedor: é um piso de VALOR dividido pelo preço. A
     busca de prova de 10/12/2026 publicou "pedido mínimo: 232.395 peças ·
     R$ 18.026.880 no total" num destaque. Medido nos 2.732 candidatos daquela
     máquina: 976 tinham lote × preço igual a R$ 250 mil ou R$ 1,155 milhão
     (± o arredondamento), ou um pouco abaixo pelo preço de outra variante; e
     entre R$ 72.300 e R$ 122.257 não havia nenhum. O corte fica no meio do
     vazio. Acima dele o número não vira pedido mínimo na tela: vira "a
     confirmar", com o que a JoomPro disse no motivo — o dado bruto continua
     no arquivo, para quem for investigar.
     Limite conhecido: o vazio foi medido numa máquina e numa busca; e um piso
     dividido pelo preço de uma opção cara, multiplicado pelo de uma barata,
     pode cair abaixo do corte e voltar a aparecer como lote.

     Devolve { un, valor, confiavel, texto, motivo }. `texto` é a linha que o
     card mostra ("" quando não há lote nenhum). */
  var TETO_PEDIDO_MINIMO_REAIS = 100000;
  function pedidoMinimo(f) {
    var un = f && typeof f.moqUn === "number" && isFinite(f.moqUn) && f.moqUn > 0 ? f.moqUn : null;
    if (un == null) return { un: null, valor: null, confiavel: false, texto: "", motivo: null };
    var valor = custoValido(f.moqValor);
    if (valor == null && custoValido(f.valor) != null) valor = un * f.valor;
    var pecas = un.toLocaleString("pt-BR") + (un === 1 ? " peça" : " peças");
    if (valor != null && valor >= TETO_PEDIDO_MINIMO_REAIS) {
      /* hipótese, não fato: o que esse número significa na JoomPro não foi
         descoberto (revisão do PR #178). O total é lote × preço da opção. */
      return { un: un, valor: valor, confiavel: false,
        texto: "pedido mínimo: a confirmar na página do fornecedor",
        motivo: "a JoomPro informou " + pecas + ", cerca de " + reais(valor) + " no total ao preço desta opção. " +
          "Acima de R$ 100 mil esse número pode ser um valor mínimo da JoomPro, e não o lote do fornecedor: " +
          "confira na página dele" };
    }
    return { un: un, valor: valor, confiavel: true,
      texto: "pedido mínimo: " + pecas + (custoValido(f.moqValor) != null
        ? " · R$ " + Math.round(f.moqValor).toLocaleString("pt-BR") + " no total" : ""),
      motivo: null };
  }

  /* A COR DA MARGEM — "boa", "ruim", "neutra" ou "desconhecida" (11/11/2026).
     Nenhum corte novo: são as duas réguas que o projeto já tinha.
       · boa   = no mínimo a "Contribuição mínima" de quem opera
                 (`minContribuicaoPct` das Regras da busca, 25% no padrão — o
                 mesmo corte que decide se o produto vira card). Decisão de
                 12/11/2026: o verde segue as Regras, não os 20% fixos;
       · neutra = abaixo do corte de quem opera, mas dentro da recomendação
                 da calculadora (CalculoML.RECOMENDADO.margemContribuicaoMinPct,
                 20%, via `saudavel`);
       · ruim  = abaixo das duas, com custo conhecido;
       · desconhecida = sem custo, sem preço ou sem conta — nunca verde.
     Sem o corte de quem opera (data.js antigo, regras não carregadas), "boa"
     é só a recomendação — que é o que o chip do card já usava.
     Isto diz a faixa do NÚMERO. Se a cor pode ir para a tela é outra pergunta
     (fornecedor conferido? peso, quantidade e opção confirmados?), e quem a
     responde é quem pinta: margem boa de fornecedor que ninguém conferiu fica
     neutra, não verde. */
  function faixaDaMargem(aval, cortePct) {
    if (!aval || !aval.custoConhecido || typeof aval.margemContribuicaoPct !== "number" ||
        !isFinite(aval.margemContribuicaoPct) || !(aval.preco > 0)) return "desconhecida";
    var recomendada = !!(aval.saudavel && aval.saudavel.margemContribuicao);
    var corte = typeof cortePct === "number" && isFinite(cortePct) ? cortePct : null;
    if (corte == null) return recomendada ? "boa" : "ruim";
    if (aval.margemContribuicaoPct >= corte - 0.01) return "boa";
    return recomendada ? "neutra" : "ruim";
  }

  /* A OPÇÃO DE COMPRA ESTÁ A CONFIRMAR quando o fornecedor tem mais de uma e a
     leitura dos nomes não disse qual é o produto (`varianteConferida` vem do
     nucleo/variante.js pela esteira; ausente = ninguém leu). Com uma opção só
     não há escolha a errar. Mora aqui porque o card, o Histórico e o
     relatório fazem a mesma pergunta. */
  function opcaoAConfirmar(f) {
    if (!f) return false;
    /* card reaberto de uma busca arquivada antes de 11/11/2026: a base não
       guardou quantas opções o fornecedor tinha — ninguém sabe, logo ninguém
       confirmou (ver achadoDaBase no app.js) */
    if (f.opcoesNaoRegistradas) return true;
    /* a JoomPro não listou as opções, e a faixa tem mais de um preço: há
       opção que ninguém viu (LUC-508, ver escolhas-da-funcao.js) */
    if (f.opcoesSemLista) return true;
    if (!(Number(f.varianteDe) > 1)) return false;
    return !(f.varianteConferida && f.varianteConferida.status === "confirmada");
  }

  function rotuloComissao(registro) {
    var v = registro && (registro.venda || registro) || {};
    if (typeof v.comissaoPct !== "number" || !isFinite(v.comissaoPct))
      return "comissão padrão da Memória de custos" + (v.comissaoAviso ? " — " + v.comissaoAviso : "");
    if (v.comissaoOrigem === "tabela-mercadolivre")
      return "comissão da tabela do ML (" + (/^\d{4}-\d{2}-\d{2}$/.test(v.comissaoData || "") ?
        v.comissaoData.split("-").reverse().join("/") : "data não informada") + ")" +
        (v.comissaoTipo === "gold_special" ? " — Clássico" : v.comissaoTipo === "gold_pro" ? " — Premium" : "") +
        (v.comissaoAviso ? " — " + v.comissaoAviso : "");
    return "medida neste anúncio";
  }
  function rotuloDoPesoDeclarado(kg) {
    return kg < 1 ? (kg * 1000).toLocaleString("pt-BR", {maximumFractionDigits:3}) + " g" : kg.toLocaleString("pt-BR", {maximumFractionDigits:3}) + " kg";
  }
  var ContaDoProduto = { faixaDaMargem: faixaDaMargem, opcaoAConfirmar: opcaoAConfirmar, rotuloDoPesoDeclarado: rotuloDoPesoDeclarado, parametros: parametros, venda: venda, rotuloComissao: rotuloComissao, medidoDo: medidoDo, pesoDeclaradoDo: pesoDeclaradoDo, lerPesoDeclarado: lerPesoDeclarado, pacoteDoDeclarado: pacoteDoDeclarado, custoDeEntrega:custoDeEntrega, quantidadeDoFornecedor:quantidadeDoFornecedor, legendaDaQuantidade:legendaDaQuantidade, pedidoMinimo:pedidoMinimo, TETO_PEDIDO_MINIMO_REAIS:TETO_PEDIDO_MINIMO_REAIS, custoValido:custoValido, custoDoFornecedor:custoDoFornecedor };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = ContaDoProduto;
  } else {
    raiz.ContaDoProduto = ContaDoProduto;
  }
})(typeof window !== "undefined" ? window : this);
