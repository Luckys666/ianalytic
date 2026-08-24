# Pré-análise de anúncios — regras

Etapa **MODULAR e OPCIONAL** da esteira. Roda por comando manual, nenhum outro
script chama ela e nenhum script lê a saída dela. Para **remover a etapa**,
apague estes arquivos e nada mais quebra:

```
scripts/pre-analise.js
docs/regras/pre-analise.md
config/pre-analise.json
pre-analise/               (saída)
```

Como rodar:

```bash
node scripts/pre-analise.js               # anúncios da busca atual (dados/fila/meli.json)
node scripts/pre-analise.js MLB123 MLB456 # anúncios avulsos, fora da esteira
node scripts/pre-analise.js --mercado 10  # MODO RÁPIDO: top N líderes do MCP viram alvos
```

**Modo rápido (`--mercado N`)**: a entrada é o próprio `mercado-joompulse.json`
(§7) — os N primeiros `lideres` com 2+ palavras em comum com a `palavraChave`
viram alvos, sem depender da esteira. O que o MCP + API cobrem na hora:
título, vendas estimadas, visitas medidas (busca agora para id novo),
oportunidade de palavras e termômetro. **Ficha e descrição ficam PENDENTES**
(selo no card) até rodar a coleta via Chrome (§6) — qualidade sai nula, não
baixa: pendente não é ruim.

Saída: `pre-analise/ultimo.json` (máquina) e `pre-analise/relatorio.html` (humano).

Os **limiares numéricos** vivem em `config/pre-analise.json` — o script lê de lá.
Mudou a regra? Muda AQUI e lá.

---

## 1. Demanda — o produto vende?

Só números **medidos** na API oficial (`dados/fila/visitas.json` / `dados/fila/avaliacoes.json`),
nunca estimativas. Demanda é do **produto** (anúncio alvo + irmãos), porque
anúncios irmãos somam demanda (REGRAS.md §1.4).

| Regra | Limiar (config) |
|---|---|
| **≥ 100 visitas/dia → o produto vende todo dia, sem dúvida.** Ganha o selo "vende todo dia". | `demanda.visitasDiaVendeTodoDia` |
| Avaliações recentes (média dos últimos 3 meses) mostram venda de verdade — visita sem avaliação pode ser tráfego pago. | `demanda.avaliacoesMesAtivo` |
| Nota média ≥ 4,5 soma ponto; abaixo de 4,0 não soma nada (produto com problema). | `demanda.notaBoa` / `demanda.notaMinima` |
| Anúncio sem medição de visitas = demanda **sem nota** (null), nunca zero. Zero é medida, ausência é ausência. | — |

## 2. Qualidade do anúncio — está bem montado?

O mecanismo de busca do Mercado Livre é simples: **tudo que está no título vira
argumento de busca**, e campos da ficha técnica **complementam** essas palavras
(marca, modelo, fabricante, linha, GTIN...). Anúncio mal preenchido aparece menos.

**Título**
- Até 60 caracteres (o ML corta o resto); aproveitar pelo menos 45 é sinal de título trabalhado.
- Sem palavra promocional ("promoção", "oferta", "frete grátis", "imperdível"...) —
  não vira busca de ninguém e desperdiça caractere (`titulo.palavrasProibidas`).
- Sem palavra repetida — repetir não melhora ranking, só gasta espaço.
- Marca ou modelo no título ajuda a casar com buscas específicas.

**Ficha técnica**
- Completude: % dos campos que a categoria aceita que foram preenchidos
  (`ficha.completudeBoa`). Campo vazio = busca que o anúncio não aparece.
- Campos-chave que viram argumento de busca preenchidos:
  `ficha.camposQueViramBusca` (marca, modelo, fabricante, linha, GTIN, MPN).

**Descrição**
- Existe e tem pelo menos `descricao.minChars` caracteres.
- Cita os valores técnicos da ficha (reforça o casamento e reduz pergunta de comprador).

## 3. Oportunidade — palavras que faltam

A pergunta: **existe palavra relevante que o comprador digita e que o anúncio
ainda não usa nem no título nem na ficha?** Cada uma é visibilidade de graça.

Vocabulário de demanda (de onde vêm as palavras, por peso):

1. **Trends da categoria** (`/trends/MLB/{categoria}`) — o que mais se busca, medido
   pelo próprio ML. Só entram termos com pelo menos uma palavra em comum com o
   produto/concorrentes (trend de outra coisa da mesma categoria não conta).
2. **Autosuggest** — o que os usuários digitam de verdade a partir da palavra-chave.
3. **Títulos dos concorrentes/irmãos**, ponderados pelas vendas de cada um —
   palavra que só os que vendem usam é palavra que importa.
4. **Mercado da Joom Pulse** (`pre-analise/mercado-joompulse.json`, ver §7) —
   títulos de até 100 produtos do mercado, ponderados pelas vendas **estimadas**.
   Só entra produto com 3+ palavras em comum com o alvo ("chicote" também traz
   chicote de moto, de pesca e de ônibus, e "chicote"+"micro" ainda deixa passar
   micro-motor de manicure — filtro obrigatório).

Cobertura: termo está coberto se **todas** as suas palavras significativas
aparecem no título **ou** nos campos da ficha que viram busca.

**Score de oportunidade = % da massa de demanda ainda não coberta** (0–100).
Score alto = tem muita busca real que o anúncio (ou o NOSSO anúncio, quando
importarmos) pode capturar só de escrever melhor.

## 4. Potencial (nota final)

`potencial = média ponderada de demanda e oportunidade` (`pesosPotencial` no
config). A **qualidade fica FORA do potencial** de propósito: ela é régua do
anúncio, não do produto — concorrente com anúncio ruim e demanda alta é
oportunidade boa, não ruim. Ela aparece como nota própria, para contexto.

### Potencial ajustado (a mescla nosso × Joom)

> **potencial ajustado = potencial × fator categoria × fator confiança**

A mescla é **multiplicação com limite, nunca média** — média esconde o
desacordo entre a medida (nossa) e a estimativa (deles), e o desacordo é
exatamente o sinal. O card mostra a conta inteira.

| Fator | De onde vem | Limites |
|---|---|---|
| **categoria** | estrutura do nicho (§7): monopolização baixa vota +, saturação alta vota −, tendência 12m (±5%), receita por vendedor (<R$ 500 − · >R$ 5.000 +). Cada voto vale 1/4 do teto. | ±15% (`potencialAjustado.fatorCategoriaMax`) — estrutura MODULA, não decide |
| **confiança** | veredito do termômetro para o próprio anúncio: consistente ×1 · inflada ×0,9 · tráfego fraco ×0,95 · não se sustenta ×0,8 | `potencialAjustado.confiancaPorVeredito` — mentira detectada vira desconto, não veto |

O veredito (forte / vale olhar / fraco) passa a ler o ajustado. A nota
`oportunidadeJoom` da categoria NÃO entra na conta — é composto fechado
(não auditável); usamos os sub-sinais abertos dela.

| Faixa | Veredito |
|---|---|
| ≥ 70 | forte — olhar primeiro |
| 45–69 | vale olhar |
| < 45 | fraco |

### Pulse Index — os anéis da Etapa 1

O desenho das 3 etapas (Joom Pulse → JoomPro/AI → Relatório) pede o **Pulse
Index** e **seis métricas**, cada uma com nota 0-100 numa barra de progresso
circular. Desde 21/07/2026 o Pulse Index **é a média ponderada dos anéis
medidos**, na ordem de importância definida pelo time (pesos no bloco
`pulse.pesos` do config):

| Ordem | Anel | Peso | Por quê |
|---|---|---|---|
| 1º | Visitas | 0,30 | essencial: diz se o produto ESTÁ vendendo |
| 2º | Avaliações | 0,25 | diz se AINDA vende e se dá problema na mão de quem compra |
| 3º | Vendedores | 0,18 | quanta gente disputa o mesmo produto |
| 4º | Dominância | 0,12 | um vendedor dono do mercado fecha a porta de entrada |
| 5º | Sazonalidade | 0,10 | pode ser determinante dependendo do produto |
| 6º | Palavras-chave | 0,05 | oportunidade de título fecha a conta |

Anel sem medição **sai da conta e os pesos renormalizam** — sem dado não é
nota baixa. Sem nenhum anel medido, o índice cai no **potencial ajustado**
(a mescla demanda + oportunidade × leitura da Joom, que segue registrada em
`scores`), para o card nunca ficar sem número. O veredito (forte / vale
olhar / fraco) segue o índice dos anéis. Limiares no bloco `pulse` do config.

| Anel | Fonte | Como vira nota 0-100 |
|---|---|---|
| **Visitas** | API do Mercado Livre (medido) | "anúncio com vida" (contraprova das avaliações, não medida de escala): média de visitas/dia **no período com dados** — do 1º dia com visita ao fim da janela medida, zeros antes da vida não contam — linear até `pulse.visitasDiaNota100` (10/dia = 100) |
| **Avaliações** | medido + snapshot Joom Pulse | até 70 pts pela velocidade (`pulse.avaliacoesMesNota70`/mês = 70) + até 30 pela nota média (≥4,5 → 30 · ≥4,0 → 18 · abaixo → 5) |
| **Vendedores** | Joom Pulse (categoria) | saturação low 85 · medium 55 · high 25; receita por vendedor >R$ 5.000 +10 · <R$ 500 −15 |
| **Sazonalidade** | Joom Pulse (série mensal) | variação mês a mês dos pedidos: ≤15% → 95 · ≤30% → 80 · ≤50% → 60 · acima → 40; sem série usa o rótulo (não sazonal 85 · sazonal 50) |
| **Dominância** | Joom Pulse (categoria) | 100 − % do top vendedor; saturação high −15 / low +5; tendência 12m ±8; >3 vendedores no buy box −8 (canibalização) |
| **Palavras-chave** | Joom Pulse + IA (§3) | o próprio score de oportunidade de palavras |

Anel sem medição fica cinza com "—" — **sem dado não é nota baixa**, é
ausência declarada (mesmo princípio do §1). O tooltip de cada anel diz a
fonte e a medida crua que gerou a nota.

## 5. Instruções para o agente (a parte qualitativa)

O script é determinístico. O que precisa de julgamento fica com o agente que
roda a etapa, SEMPRE seguindo este documento:

1. **Revisar as palavras faltantes** antes de recomendar: o script lista por
   peso, mas não sabe se "dremel" cabe num produto que não é compatível com
   Dremel. Corte o que for mentira no anúncio — palavra enganosa gera
   devolução, não venda.
2. **Julgar o título**: além do checklist, ele descreve o produto como um
   comprador buscaria? Ordem boa: produto + marca/modelo + especificação + uso.
3. **Julgar a descrição**: responde as perguntas óbvias do comprador
   (medida, compatibilidade, o que vem na caixa)?
4. **Escrever o parecer** em 2–3 frases por anúncio: importa ou não, e o que
   faríamos melhor no nosso anúncio.
5. Na dúvida sobre limiar, **não muda o número na mão** — propõe a mudança
   aqui e em `config/pre-analise.json`.

## 6. Coleta do anúncio nesta máquina (Chrome logado)

O ML devolve **403 no `/items` de terceiros** para apps não certificados, e a
página do anúncio via fetch simples cai em bot-wall. Mesma saída do
`coleta-chrome.js`: **título, ficha e descrição saem de uma aba do Chrome
logado** (o agente navega no anúncio e extrai do DOM). Visitas, avaliações,
trends e campos da categoria continuam vindo da API oficial normalmente.

O agente grava `pre-analise/anuncios-brutos.json` neste contrato, e o script
usa ele como fonte quando existe (senão tenta a API e avisa):

```json
{
  "geradoEm": "ISO",
  "itens": {
    "MLB123": {
      "titulo": "…",
      "url": "https://produto.mercadolivre.com.br/MLB-123-…",
      "preco": 29.9,
      "categoriaId": "MLB271599",
      "atributos": [{ "nome": "Marca", "valor": "Dremax" }],
      "descricao": "texto puro da descrição"
    }
  }
}
```

Os nomes dos atributos vêm em português na página ("Marca", "Modelo"...) — o
script casa por nome (`ficha.nomesQueViramBusca`) além de casar por id da API.

## 7. Dados da Joom Pulse (vocabulário de mercado)

O MCP JoomPulse enriquece a pré-análise, respeitando a regra de cota do
REGRAS.md §3: consultas em LOTE (poucas, grandes), resultado em
`pre-analise/mercado-joompulse.json`, e o `pre-analise.js` lê o arquivo —
nunca o MCP.

**O arquivo é gerado por script, sem gastar token de agente:**

```bash
node scripts/mercado-joompulse.js "eixo flexível para micro retifica" \
  --contem "eixo flex,chicote" --contem2 "retifica,dremel,micro"
```

O script fala o protocolo MCP direto com https://joompulse.com/mcp reusando
o token OAuth do cofre local do Claude (`~/.claude/.credentials.json`) e
**renova sozinho** com o refresh token quando expira (cache próprio em
`~/.joompulse-script-token.json`; o arquivo do Claude nunca é alterado —
token JAMAIS versionado ou impresso). Ele descobre a categoria dominante
pela moda dos líderes e faz as 6 consultas abaixo numa passada. Fluxo
completo do modo rápido: `mercado-joompulse.js` → `pre-analise.js --mercado N`.
O bloco `reviews` (consulta 6 da lista) é o único ainda manual — opcional.

Consultas por busca (todas em lote, ~7 no total):

1. `MercadoProductsWeekly` — top ~100 produtos ativos do mercado da
   palavra-chave (nome, `orderCountMax1m`, preço). Usar `orderCountMax1m`
   (agregador max), que não infla com a duplicação por data do snapshot.
2. `MlbCategoryKeywords` — keywords da categoria com posição e `numProducts`
   (demanda **e** oferta por keyword). Quando presente, o script usa este
   bloco e poupa a chamada `/trends` da API.
3. `MlbCategoriesMonthly` — a **ficha da categoria** (partição `isCurrent`):
   `opportunityLevel` (nota de entrada da própria Joom), monopolização (share
   do top vendedor), saturação, sazonalidade, pedidos/GMV/ticket, receita por
   vendedor, tendência 12/24m + série mensal → bloco `categoria`.
4. `MlbProductsSortedByItemId` — flags dos líderes (Full, frete grátis,
   catálogo, medalha, nº de fotos, dias no ar, faixa de preço histórica,
   vendedores no buy box) → bloco `lideresDetalhe` (raio-X: o que precisa
   ter para competir; linha "mercado" em cada card que for líder).
5. `MlbShopCategory` — top vendedores da categoria por receita estimada →
   bloco `topVendedores` (concentração do nicho).
6. `MlbProductReviewsDaily` — `reviewsCount` em 2 cortes de data → bloco
   `reviews` (`totalAtual` + `velocidadeMes`). É contagem REAL da página
   (não estimativa), então PODE preencher avaliações no score de demanda
   quando a fila não mediu — sempre com a fonte anotada no card. Cobertura
   do snapshot é esparsa: nem todo anúncio tem os 2 cortes.

Contrato do arquivo:

```json
{
  "geradoEm": "ISO",
  "consultas": ["descrição de cada query"],
  "produtos": [{ "nome": "…", "vendasMes": 134, "preco": 48.1 }],
  "keywordsCategoria": { "MLB263729": [{ "keyword": "…", "posicao": 1, "numProducts": 337 }] }
}
```

**Vendas da Joom Pulse são ESTIMATIVAS** (REGRAS.md §3): entram como peso de
vocabulário e como contexto no card ("~N vendas/mês (estimativa)"), NUNCA no
score de demanda — esse continua só com visitas/avaliações **medidas**.

### Aterrar a estimativa na medida (o ponto central)

A visita dá para **medir em qualquer anúncio** pela API oficial — e é ela que
faz a estimativa da Joom Pulse fazer sentido:

> **conversão implícita = vendas estimadas ÷ visitas medidas (30 dias)**

| Conversão | Leitura |
|---|---|
| 0,5%–15% (`estimativas.conversaoMinPct/MaxPct`) | estimativa consistente com o tráfego |
| > 15% | **estimativa provavelmente inflada** — selo "estimativa suspeita" no card |
| < 0,5% | estimativa baixa ou tráfego fraco (visita sem venda) |
| visitas = 0 com venda estimada | estimativa não se sustenta — **OU** o id é de catálogo (visitas de catálogo dão zero, REGRAS.md §3): confira o anúncio antes de descartar |

Isso roda em dois níveis: no **card** (vendasMes da fila × visitas do produto)
e no **termômetro do mercado** — os `lideres` do arquivo (nível anúncio, com
id) têm as visitas medidas na hora (`estimativas.lideresParaMedir` primeiros;
reusa `dados/fila/visitas.json` quando o anúncio já foi medido). O termômetro abre o
relatório: antes de confiar no tamanho do mercado estimado, olhe quais líderes
se sustentam.

`MlbListingsScores` (score competitivo pronto por anúncio) só cobre lojas
conectadas à Joom Pulse — quando a loja do cliente conectar, vale plugar aqui.
