# Pré-análise de anúncios — regras

Etapa **MODULAR e OPCIONAL** da esteira. Roda por comando manual, nenhum outro
script chama ela e nenhum script lê a saída dela. Para **remover a etapa**,
apague estes arquivos e nada mais quebra:

```
scripts/pre-analise.js
docs/regras/pre-analise.md
config/pre-analise.padrao.json  (e o config/pre-analise.json, se já nasceu)
pre-analise/               (saída)
```

As consultas ao Mercado Livre usam somente rotas públicas, sem conta ou token. Falhas aparecem no terminal, no JSON e no relatório; descrição ou ficha indisponíveis deixam a qualidade pendente.

Como rodar:

```bash
node scripts/pre-analise.js               # anúncios da busca atual (dados/fila/meli.json)
node scripts/pre-analise.js MLB123 MLB456 # anúncios avulsos, fora da esteira
node scripts/pre-analise.js --mercado 10  # MODO RÁPIDO: top N líderes da Joom Pulse viram alvos
```

**Modo rápido (`--mercado N`)**: a entrada é o próprio `mercado-joompulse.json`
(§7) — os N primeiros `lideres` com 2+ palavras em comum com a `palavraChave`
viram alvos, sem depender da esteira. O que a Joom Pulse + API cobrem na hora:
título e vendas estimadas; visitas oficiais indisponíveis,
oportunidade de palavras e termômetro. **Ficha e descrição ficam PENDENTES**
(selo no card) até rodar a coleta via Chrome (§6) — qualidade sai nula, não
baixa: pendente não é ruim.

Saída: `pre-analise/ultimo.json` (máquina) e `pre-analise/relatorio.html` (humano).

Os **limiares numéricos** vivem em `config/pre-analise.json` — o script lê de lá.
O arquivo é **seu**: nasce do `config/pre-analise.padrao.json` (o ponto de
partida que vem no pacote) na primeira vez que o painel sobe ou a pré-análise
roda, e nenhuma atualização passa por cima dele. O que você não tem no seu — um
anel novo que uma versão seguinte trouxer — vem do padrão. Mudou a regra? Muda
AQUI e lá; mudar o ponto de partida de todo mundo é no `.padrao.json`.

---

## 1. Demanda pendente

O Mercado Livre não informa mais visitas e avaliações. A ausência nunca é zero, nem comprova venda. Sem medição válida, demanda, potencial e recomendação ficam pendentes; a oportunidade de título não substitui demanda. Medições antigas conservam a fonte e a data, sem aprovar uma compra atual. Avaliações obtidas da Joom Pulse são identificadas como Joom Pulse.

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

### Pulse Index

Sem demanda válida, o índice não é apresentado como nota confirmada. As informações da Joom Pulse sobre vendedores, concentração de vendas, sazonalidade e palavras-chave continuam separadas das visitas oficiais indisponíveis. O painel mostra fonte e data, sem transformar falta de informação em aprovação.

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

## 6. Coleta de detalhes públicos no navegador

O ML devolve **403 no `/items` de terceiros** para apps não certificados, e a
página do anúncio via fetch simples cai em bot-wall. O receptor `scripts/pre-analise-chrome.js` recebe **título, ficha e descrição coletados de uma página do anúncio no navegador** (o agente navega no anúncio e extrai do DOM). O Mercado Livre não informa mais visitas e avaliações. Outros dados podem estar restritos; a consulta de categoria não comprova acesso ao anúncio.

A coleta não pede login ao IAnalytic. Se a página do Mercado Livre exigir autenticação, registre o dado como indisponível. Se a página restringir o acesso, registre a indisponibilidade e mantenha os detalhes pendentes, sem pedir autenticação.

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

O cubo da Joom Pulse enriquece a pré-análise, respeitando a regra de cota do
REGRAS.md §3: consultas em LOTE (poucas, grandes), resultado em
`pre-analise/mercado-joompulse.json`, e o `pre-analise.js` lê o arquivo —
nunca o cubo.

**O arquivo é gerado por script, sem gastar token de agente:**

```bash
node scripts/mercado-joompulse.js "eixo flexível para micro retifica" \
  --contem "eixo flex,chicote" --contem2 "retifica,dremel,micro"
```

O script consulta o cubo pela sessão do navegador (`scripts/sessao-pulse.json`,
criada por `node scripts/conectar-joompulse.js --login`). Sem essa sessão,
conecte a Joom Pulse pelo IAnalytic. Nenhum login de outro programa é lido.
Ele descobre a categoria dominante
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

### Limite da estimativa de mercado

O Mercado Livre não informa mais visitas e avaliações oficiais. As vendas estimadas da Joom Pulse são estimativas e não podem ser confirmadas por uma conversão calculada sobre visitas ausentes. O relatório não aprova demanda nem recomenda compra com esses dados faltando.

`MlbListingsScores` traz o score competitivo pronto por anúncio. Ele **não** é
restrito à loja de quem está logado: medido em 12/11/2026, a mesma consulta
sem filtro, agrupada por loja, devolve pelo menos 100 lojas. Sem agrupar, as
primeiras 100 linhas podem ser todas de uma loja só e parecer a conta logada —
não são. Para usar o score da loja do cliente,
filtre pelo vendedor — quem sabe qual é a loja conectada é o
`nucleo/loja-pulse.js`.
