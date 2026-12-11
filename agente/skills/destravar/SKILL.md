---
name: destravar
description: Use quando o painel não mostrar o que se esperava — "cliquei em procurar e não aconteceu nada", barra de progresso parada, nenhum card, cards de outro assunto, margem alta demais para ser verdade, ou números que parecem os da busca anterior.
---

# Quando o painel não mostra o que devia

Quatro perguntas, **nesta ordem**. Pular uma faz você depurar o passo errado —
e a primeira responde a maioria dos casos.

## 1. A busca chegou a acontecer?

O sintoma mais caro não é a busca errar: é ela nem ter rodado, e o painel
mostrar a anterior com cara de nova. O painel só grava o pedido; quem busca é o
comando.

```bash
node -e "const j={};new Function('window','globalThis',require('fs').readFileSync('data.js','utf8'))(j,j);console.log('painel  :',j.JOOM_DATA.consulta)"
node -e "console.log('pedido  :',JSON.parse(require('fs').readFileSync('dados/pedidos/ULTIMO.json','utf8')).palavraChave)"
```

**Compare o termo, nunca o id do pedido** — o id bate sempre, por construção.
Termos diferentes significam que a busca não rodou para o pedido novo: rode
`node scripts/buscar.js` e o caso está resolvido.

Se ela estiver rodando agora, `curl -s http://localhost:8777/api/progresso`
mostra em que passo está.

## 2. Os produtos foram achados e cortados?

O painel nunca engole produto em silêncio: ele diz quantos ficaram de fora e
por qual regra. Duas peneiras cortam quase tudo o que "sumiu":

- **contribuição mínima** (vem em 25%) — abaixo disso não vira card;
- **demanda mínima** (vem em 5 visitas/dia) — e esta derruba nicho inteiro sem
  parecer defeito: um nicho legítimo em que o líder tem 8 visitas/dia zera a
  tela num corte de 10. Se nenhum card apareceu, olhe este número **antes** de
  procurar defeito em qualquer outro lugar.

Os dois se ajustam na aba **Regras da busca**, e valem a partir da próxima vez
que a busca montar o painel — não remexem no que já está na tela.

## 3. Vieram produtos de outro assunto?

O filtro é literal: cada palavra do termo precisa aparecer no título do
anúncio. Quando o termo é uma palavra que costuma vir grudada em outra coisa
("berloque" aparecendo em anúncio de pulseira), o que entra é a demanda do
produto vizinho, e a margem sai calculada sobre o produto errado.

O conserto é o termo, não a regra: use a forma que **abre** o título do anúncio
que a pessoa quer vender.

## 4. A margem parece boa demais?

Quase sempre é casamento errado de produto — o candidato da JoomPro não é o
mesmo item do anúncio, e aí o custo é de outra coisa. Confira na aba
**Histórico** o veredito da conferência, e olhe a foto e a ficha do fornecedor
antes de deixar a pessoa decidir por aquele número.

A comparação de fotos (aba *Regras da busca*, em **Refino de visão**) é o que
separa margem real de margem falsa, e ela **vem ligada**. Se as margens estão
vindo boas demais, a primeira coisa a conferir é se alguém a desligou nessa
máquina: `config/regras.json`, campo `refinoVisao`. Com ela desligada, o
*Exigir visão aprovada* também precisa estar desligado — as duas juntas
(exigir a confirmação sem rodar quem confirma) deixam o painel vazio, e o
`montar-data.js` recusa essa combinação dizendo qual das duas resolve.

---

**Se nada disso explicar**, confira as duas conexões Joom
(`curl -s http://localhost:8777/api/conexoes`): sessão da JoomPro vencida faz a
busca voltar pela metade, e é a que cai com mais frequência, porque é login de
navegador e expira sozinha.

## Quando a demanda não está disponível

A Joom Pulse informa o mercado e as avaliações; a JoomPro confirma o custo do fornecedor. A comissão vem da tabela oficial por categoria e tipo, sem login do Mercado Livre. O Mercado Livre não informa mais visitas e avaliações. As avaliações obtidas da Joom Pulse mantêm essa fonte identificada.

Quando o Mercado Livre não informa um dado, o painel mostra isso. Dado ausente, antigo ou incompleto nunca vira zero nem aprovação de compra. Confira a fonte, a data e quantos anúncios foram medidos; com demanda pendente, valide o interesse pelo produto antes de comprar. Margem boa e fornecedor correto não comprovam demanda.

Para procurar por foto, conecte a Joom Pulse pela aba Conexões. Uma falha de acesso às visitas não significa que essa sessão caiu.
