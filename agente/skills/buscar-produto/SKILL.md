---
name: buscar-produto
description: Use quando pedirem para procurar, buscar ou pesquisar um produto para importar ou vender — "quero vender tesoura de poda", "procura fone bluetooth", "vale a pena importar isso?", uma foto de produto — e quando o painel disser que o pedido ficou registrado sem a busca ter começado.
---

# Buscar um produto

O painel **registra** o pedido e espera. Quem sai atrás dos dados é a busca, que
roda à parte e leva minutos. Quando alguém clica em *Procurar produto* e nada
acontece, não está quebrado: está esperando por você.

## Antes de começar, duas conferências rápidas

1. **Joom Pulse e JoomPro estão ligadas?** `curl -s http://localhost:8777/api/conexoes`.
   Faltando uma das necessárias, resolva primeiro. A busca não pede login no Mercado Livre e segue com visitas indisponíveis — confira os estados (a skill `comecar` tem a tabela de quem resolve o quê).
2. **Já tem uma busca rodando?** Uma por vez, e o programa recusa a segunda com
   o tempo da atual na mensagem. Se recusar, diga quanto falta em vez de tentar
   de novo.

## A busca

```bash
node scripts/buscar.js "tesoura de poda"    # pela palavra
node scripts/buscar.js                      # usa o pedido feito no painel
node scripts/modo-foto.js                   # quando o pedido foi por foto
```

Um comando só faz tudo: pergunta quem vende no Mercado Livre, mede a demanda,
sobe as fotos na JoomPro, traz o custo, monta a conta e reescreve o painel.

**Nunca chame a esteira no lugar da busca.** Ela roda sobre a fila que já está
em disco — a da busca anterior — e publica os produtos de ontem sob a palavra
de hoje, com a barra andando e nenhum erro na tela.

Diga quanto tempo vai levar antes de sair: cerca de **40 segundos** para os
cards aparecerem, e uns **3,5 minutos** quando a comparação de fotos está
ligada. Para várias palavras de uma vez existe `node scripts/busca-lote.js
--adicionar "a, b, c"` e `--rodar`, que respeita a mesma regra de uma por vez.

## Quando terminar

Os cards aparecem sozinhos no painel. Aí o seu trabalho é **ler junto**, não
listar: diga quantos produtos vieram, qual tem a melhor margem de contribuição
e o que na tela ainda precisa de conferência humana.

Três armadilhas valem ser ditas em voz alta quando aparecerem, porque cada uma
já custou uma decisão errada:

- **o preço do card é o mais barato de uma faixa** — a variação que a pessoa
  precisa pode custar várias vezes aquilo; a lista completa está a um clique;
- **a busca por imagem não enxerga tamanho** — a mesma foto serve para o item
  de 125 mm e o de 225 mm; a medida está na ficha do fornecedor;
- **pedido mínimo pequeno no meio de mínimos grandes** quase sempre é leitura
  errada da página, e é o número que mais empolga antes de decepcionar.

A lista inteira dessas regras está no README, na seção *Como ler o painel*.
Aponte para lá em vez de repetir tudo.

Se o resultado vier estranho — nenhum card, produto de outro assunto, margem
boa demais — não tente adivinhar: a skill `destravar` tem a ordem certa das
perguntas.

## Quando a demanda não está disponível

A Joom Pulse informa o mercado e as avaliações; a JoomPro confirma o custo do fornecedor. A comissão vem da tabela oficial por categoria e tipo, sem login do Mercado Livre. O Mercado Livre não informa mais visitas e avaliações. As avaliações obtidas da Joom Pulse mantêm essa fonte identificada.

Quando o Mercado Livre não informa um dado, o painel mostra isso. Dado ausente, antigo ou incompleto nunca vira zero nem aprovação de compra. Confira a fonte, a data e quantos anúncios foram medidos; com demanda pendente, valide o interesse pelo produto antes de comprar. Margem boa e fornecedor correto não comprovam demanda.

Para procurar por foto, conecte a Joom Pulse pela aba Conexões. Uma falha de acesso às visitas não significa que essa sessão caiu.
