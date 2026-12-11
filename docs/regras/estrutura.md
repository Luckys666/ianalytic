# Estrutura do projeto — o mapa antes de mexer

> Referência do [AGENTS.md](../../AGENTS.md). **Leia antes de adicionar,
> trocar ou remover qualquer passo.** Este arquivo existe porque em 11/08/2026
> um passo foi trocado por outro que parecia equivalente e não era: o
> `avaliacoes.js` entrou no fluxo no lugar do `avaliacoes-pulse.js` e as
> avaliações do painel foram a zero, sem erro nenhum aparecer.

## O fluxo, de ponta a ponta

```
node scripts/buscar.js "<termo>"
        │
        ├── consulta o cubo do ML (mercado-joompulse.js → sessão criada pelo IAnalytic)
        ├── montar-meli-do-mcp.js  → dados/fila/meli-bruto.json, meli.json,
        │                            referencias.json, jobs.json
        ├── comissao-ml.js         → dados/fila/comissoes.json     (JoomPulse + API ML)
        ├── avaliacoes-pulse.js    → dados/fila/avaliacoes.json    (JoomPulse)
        ├── visitas.js             → dados/fila/visitas.json       (indisponível; não converter em zero)
        │
        └── esteira.js
              ├── coleta.js        → resultados/<MLB>.json   (JoomPro, por imagem)
              │     ├── conferir-funcao.js   corta por função e material
              │     ├── conferir-tema.js     corta por assunto
              │     └── (opcional) conferir-ficha.js → refino de VISÃO
              ├── calcular.js      → calculado/<MLB>.json
              ├── escolhas-da-funcao.js → dados/fila/escolhas.json
              └── montar-data.js   → data.js  +  base/ (arquivo permanente)
```

## Quem produz cada arquivo — e quem depende dele

| Arquivo | Produtor | Consumidores |
|---|---|---|
| `dados/fila/meli.json` | `montar-meli-do-mcp.js` | coleta, calcular, montar-data |
| `dados/fila/referencias.json` | `montar-meli-do-mcp.js` | montar-data (bloco de referências do card) |
| `dados/fila/jobs.json` | `montar-meli-do-mcp.js` | coleta |
| `dados/fila/comissoes.json` | **`comissao-ml.js`** | montar-data → `venda.comissaoPct` |
| `dados/fila/avaliacoes.json` | **`avaliacoes-pulse.js`** | montar-data → `venda.avaliacoes` / `nota` |
| `dados/fila/visitas.json` | **`visitas.js`** | montar-data → estado indisponível; histórico conserva a medição antiga |
| `resultados/<MLB>.json` | `coleta.js` | calcular, conferir-*, /api/conferencia |
| `calculado/<MLB>.json` | `calcular.js` | escolhas, montar-data |
| `data.js` | `montar-data.js` | o navegador |
| `base/*.jsonl` | `montar-data.js` | histórico do painel, /api/historico |

**Os três em negrito são opcionais por desenho**: sem eles a esteira roda e o
painel avisa o que ficou sem medir. Isso é uma escolha, não um bug — mas
significa que uma falha neles é SILENCIOSA. Confira o conteúdo, não o exit code.

## As duas fontes de dado do lado da venda, e quando usar cada uma

Este é o ponto que mais confunde, e o que causou o incidente de 11/08.

| | Fontes oficiais do ML | Cubo da JoomPulse |
|---|---|---|
| visitas | o Mercado Livre não informa mais | — |
| comissão por tabela | tabela oficial por categoria e tipo, sem login (`comissao-ml.js`); padrão com aviso se faltar categoria | categoria e tipo do anúncio |
| **avaliações** | o Mercado Livre não informa mais | Joom Pulse, quando disponível, com fonte identificada |
| título, ficha, descrição | ❌ 403 para item de terceiro | ✅ |

O 403 das avaliações é restrição de aplicação não certificada, não credencial
vencida: no mesmo minuto, `/visits/items` responde 200 e `/reviews/item/<id>`
responde 403. **`scripts/avaliacoes.js` está mantido só como registro
histórico** — ele não funciona e não deve entrar em fluxo automático.

## Antes de trocar um passo por outro

1. **Os dois escrevem o mesmo arquivo?** Se sim, olhe o CONTEÚDO gerado pelos
   dois, não o nome. `avaliacoes.js` e `avaliacoes-pulse.js` escrevem o mesmo
   `dados/fila/avaliacoes.json` — um com dados, o outro vazio.
2. **O consumidor sabe distinguir vazio de ausente?** O `montar-data` trata
   arquivo ausente como "não medido" e avisa; arquivo VAZIO ele aceita como
   medição legítima de zero. Vazio é pior que ausente.
3. **Rode e confira o conteúdo.** `exit 0` não prova nada quando o passo é
   opcional por desenho:
   ```bash
   node -e "var j=require('./dados/fila/avaliacoes.json');console.log(Object.keys(j.itens||j).length)"
   ```

## O painel tem UM padrão — não recrie componente

O mesmo dado chegou a ser desenhado de quatro formas diferentes. Quando isso
acontece elas divergem em silêncio (uma ganha `title`, outra perde o `alt`) e,
pior, um conserto passa a exigir N edições iguais — foi assim que a correção do
veredito precisou ser feita três vezes na mesma tarde.

| Componente | Função única | Quem usa |
|---|---|---|
| card de produto | `makeCard(achado)` | aba Buscar **e** busca arquivada no Histórico |
| registro da base → card | `achadoDaBase(p)` | Histórico, ao abrir uma busca |
| par anúncio × fornecedor | `parDeFotosEl(urlML, urlForn)` | escolhíveis, descartados, tabela, conferência |
| coluna ✓/✗ da ficha | `celulaExigencia(nome, veredito)` | escolhíveis, descartados, conferência |
| célula de margem | `margemCell(valor)` | escolhíveis e descartados (repinta com o peso) |

**Card x tabela — a regra:** UMA busca é a pergunta que a aba Buscar responde, e
se mostra em **card**. O ACUMULADO (várias buscas, uma linha por produto) é
outra pergunta, e se mostra em **tabela**, onde comparar em coluna serve. Rever
uma busca antiga em tabela obrigava a traduzir de cabeça entre dois formatos do
mesmo dado.

O que NÃO é duplicação: escolhível (interativo, `role=radio`), descartado
(só-leitura, mostra o motivo) e candidato da conferência (só-leitura, mostra
custo e margem) montam linhas diferentes com as MESMAS peças. Fundir os três
numa função com flags seria pior que a repetição.

## Onde a IA entra

Um lugar só: **`conferir-ficha.js` / `conferir-candidatos.js`** — "esta foto é
o mesmo produto daquela?" e, para os fornecedores que a foto aprovou, "qual
opção de compra dele é o produto?" (só texto, desde 11/11/2026). Todo o resto
do caminho é script. O que puder ser
decidido por título (material, tipo, tema, faixa de preço, lote mínimo) deve
morrer antes dele, nas peneiras do `coleta.js`.
