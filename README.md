# IAnalytic

**Busca de produto para importar: o que já vende no Mercado Livre e quanto
custa comprar lá fora.**

Você dá uma palavra ou uma foto. O IAnalytic entra nas suas contas e procura o
produto em três lugares: a Joom Pulse diz o quanto se vende daquilo no Mercado
Livre, a JoomPro diz por quanto dá para importar o mesmo item, com fornecedor e
pedido mínimo, e a API do Mercado Livre diz quem já vende, por qual preço e
quantas visitas o anúncio recebe por dia.

O painel põe os três números lado a lado e desconta comissão, frete e imposto
do preço de venda. O que sobra é a margem. É ela que responde se vale a pena
importar, e é o número que costuma faltar na hora de decidir.

As contas são suas e o programa roda na sua máquina. Nada do que ele mede sai
daqui.

Joom Pulse e JoomPro são serviços da Joom, não são nossos.

---

## Por que existe

Achar produto que vende é a parte fácil. O que trava a decisão é o outro lado
da conta: quanto custa lá. Esse número não está em API nenhuma. Está no
catálogo da JoomPro, atrás de login, um produto de cada vez, uma variação de
cada vez.

O programa faz esse cruzamento sozinho. E quando não consegue confirmar o
custo, ele não mostra o produto. Se sobrou coisa de fora, a tela diz quantos
ficaram e por quê.

## Instalar

Você precisa de [Node 18 ou mais novo](https://nodejs.org). O resto o
instalador resolve.

### O caminho mais fácil: peça ao agente

Se você tem o [Claude Code](https://claude.com/claude-code) instalado, não
precisa saber nenhum comando deste README. Clone, abra e peça:

```bash
git clone https://github.com/Luckys666/ianalytic.git
cd ianalytic
claude
```

Dentro dele, em português:

> instale e abra o painel

Ele instala o que falta, sobe o painel, abre no navegador e liga as três
conexões — duas delas vão pedir o seu login, porque as contas são suas. Depois
é conversa: *"procure tesoura de poda"*, *"por que não veio nenhum card?"*.

O manual que ele segue é o [CLAUDE.md](CLAUDE.md), e as instruções de cada
tarefa estão em `agente/skills/`, instaladas na primeira vez. Se preferir
comandos, eles continuam todos aqui embaixo — o agente roda exatamente os
mesmos.

### Sem o Claude Code: dois cliques

Baixe o `.zip` da [última release](../../releases/latest) e extraia. Clique
duas vezes em **`IAnalytic.cmd`** (Windows) ou **`IAnalytic.command`** (Mac e
Linux). Na primeira vez ele instala o que falta, sobe o painel e abre o
navegador sozinho; nas seguintes, só abre. Se o Node não estiver instalado, ele
abre a página de download e explica o que fazer — é a única coisa que ninguém
instala por você.

No Mac a primeira abertura pode ser recusada porque o sistema não conhece quem
assinou o arquivo: clique nele com o botão direito e escolha **Abrir**.

### No terminal, se você prefere

Dentro da pasta:

```bash
npm install
```

O `npm install` baixa as dependências e, se não houver nenhum navegador na
máquina, instala o Chromium por conta própria. Se você já usa Chrome ou Edge,
ele usa o que está aí e não baixa nada. No fim ele mostra o próximo passo.

```bash
node instalar.js              # confere tudo e conserta o que dá para consertar
node instalar.js --conferir   # só diagnostica, não mexe em nada
```

Pode rodar quantas vezes quiser: cada etapa confere antes de agir. Se faltar
mais de uma coisa, ele mostra só a primeira, que é a que destrava as outras.

Os únicos passos que ninguém faz por você são os logins, porque as contas são
suas:

```bash
node scripts/conectar-joompro.js --login     # abre o navegador para você entrar
node scripts/conectar-joompulse.js --login   # a mesma janela, a conta da Joom Pulse
node scripts/conectar-ml.js                  # autoriza a sua conta do Mercado Livre
node abrir-painel.js                         # painel em http://localhost:8777
```

As duas contas Joom entram pela **mesma janela e no mesmo perfil**: você loga
uma vez em cada e o projeto guarda as sessões. A da Joom Pulse responde por
duas coisas — a demanda do mercado e a busca por foto —, e é por isso que ela
ganhou comando próprio em 27/08/2026. Antes o pedido era autorizar o MCP
`joompulse` no Claude Code, e isso saiu: o token daquele caminho não é durável
nesta máquina, e a busca parava pedindo uma reautorização que não resolvia.

Suba o painel pelo `abrir-painel.js` (ou pelo atalho de duplo clique
`IAnalytic.cmd` / `IAnalytic.command`), e não pelo `server.js` direto: ele sobe
junto o processo que EXECUTA as tarefas dos botões. Só o servidor no ar faz o
clique ser gravado e nunca acontecer.

A aba **Conexões** do painel mostra o estado das três a qualquer momento — e,
enquanto alguma faltar, o formulário de busca nem aparece, para você não gastar
minutos numa busca que voltaria pela metade.

Prefere não digitar nada? Abra o Claude Code nesta pasta e peça para ele subir
o painel. O passo a passo está em [docs/cliente/GUIA.md](docs/cliente/GUIA.md).

### As contas que você precisa ter

Este programa é gratuito e não tem assinatura. O que você precisa é de conta em
dois serviços da Joom, que não são nossos: a Joom Pulse, de onde vem a demanda
do Mercado Livre, e a JoomPro, de onde vem o custo de importação. Sem elas a
busca não tem de onde tirar número. A terceira é a sua própria conta do Mercado
Livre, que é gratuita e mede as visitas de cada anúncio.

Crie as contas da Joom pelos botões do painel. O link credita o parceiro que te
entregou esta cópia, em rodízio uniforme, e não te custa nada a mais. É o que
paga o projeto, e mexer nesses links é a primeira coisa que a
[LICENSE](LICENSE) proíbe.

### Se a máquina não pode sair baixando coisa

`JOOM_SEM_AUTOINSTALL=1` desliga toda instalação automática: as conferências
continuam rodando e o que faltar vira instrução na tela, em vez de 150 MB
baixando sem aviso. Se você já tem um navegador guardado num lugar incomum,
aponte com `JOOM_CHROME=/caminho/do/chrome`.

## Usar

Na primeira vez o painel abre com uma demonstração: três produtos inventados,
para você ver o formato antes de gastar a primeira busca. Cada card tem o
rótulo "produto de demonstração", e a sua primeira busca de verdade apaga
tudo isso.

Para buscar, digite a palavra ou suba a foto no painel e clique em **Procurar
produto**. Isso registra o pedido; quem sai atrás dos dados é a busca, que roda
à parte e leva minutos. Peça ao agente para rodá-la, ou digite:

```bash
node scripts/buscar.js      # usa o pedido que você fez no painel
node scripts/modo-foto.js   # quando o pedido foi por foto
```

Os cards aparecem sozinhos quando ela termina — a barra de andamento anda no
painel enquanto isso, e avisa se a busca ainda não começou.

Se você quiser uma lista inteira de uma vez, peça ao agente ("sugira 20
produtos de ferramentas manuais"), aprove a lista, e ele enfileira:

```bash
node scripts/busca-lote.js --adicionar "tesoura de poda, alicate amperímetro"
node scripts/busca-lote.js --rodar
node scripts/busca-lote.js --status
```

Toda busca fica guardada na sua base local, em `dados/base/`, que vai
acumulando histórico de preço e de fornecedor. Nada disso sai da sua máquina.

## Como funciona

```
palavra-chave ou foto
   ↓  Mercado Livre: quem vende, por quanto, com quanta procura
   ↓  conferência: o candidato da JoomPro é mesmo este produto?
   ↓  JoomPro: custo da variação certa, pedido mínimo, peso
   ↓  a conta: tira comissão, frete e imposto do preço de venda
painel + relatório
```

O que sobra dessa conta é a margem de contribuição: o que resta de cada venda
depois dos custos que crescem junto com ela. Custo fixo e verba de anúncio não
entram.

A conferência acontece em duas camadas. Uma lê o título e corta o lixo óbvio em
menos de um milissegundo. Ela não usa IA, então a mesma entrada devolve sempre
a mesma resposta, e existe uma bateria de casos reais para provar isso:
`node scripts/testar-funcao.js`. A outra camada compara a foto do anúncio com a
foto de cada candidato e diz se é o mesmo modelo. Essa vem desligada, porque
consome créditos da sua conta de IA e acrescenta uns 3,5 minutos à busca. Para
ligar: a aba **Regras da busca** do painel, em *Refino de visão*, ou
`JOOM_VISAO=1` numa busca só.

A ordem completa dos passos, os cortes que decidem o que vira card e todos os
ajustes estão em [docs/cliente/LEIA-ME.md](docs/cliente/LEIA-ME.md).

## Como ler o painel

Sete regras que mudam o que você vê. Nenhuma é detalhe: cada uma decide se um
card é oportunidade de verdade.

- **O preço do card é o mais barato de uma faixa.** Um fornecedor pode ter 77
  variações indo de R$ 0,32 a R$ 2,67, e o card mostra R$ 0,56. Abra a lista
  antes de fechar a conta: a variação que você precisa pode custar o quíntuplo.
- **A mesma URL de imagem é o que prova que é o mesmo produto.** Nome, ficha e
  preço parecidos não provam nada — quatro marcas de disco diamantado passam
  por uma só nesses três critérios.
- **A busca por imagem não enxerga tamanho.** Disco de lixa de 125 mm e de
  225 mm são a mesma foto. Confira a medida na ficha do fornecedor.
- **O destaque é o candidato mais parecido, nunca o mais barato.** Ordenar por
  preço promove um ralo de chão de R$ 6,31 a resposta para um anúncio de cuba
  de R$ 258 — com margem de 96% na tela, e nenhuma na vida real.
- **Pedido mínimo pequeno no meio de mínimos grandes pede conferência.** Quase
  sempre é leitura errada da página do fornecedor, e é o número que mais
  empolga antes de decepcionar.
- **O custo publicado é o do que o anúncio entrega.** A mesma página da JoomPro
  costuma ter itens mais baratos que são outra coisa.
- **Na dúvida, o produto fica de fora — e a tela diz quantos ficaram.** Um card
  a menos custa uma oportunidade; um casamento errado custa um pedido. E ficar
  de fora calado custa a sua confiança nos dois números.

## Onde fica cada coisa

```
index.html · app.js · styles.css     o painel
data.js                              o resultado da última busca (gerado)
server.js                            o servidor HTTP
nucleo/                              a conta, os links e a parceria (não mexa)
config/                              seus custos e pesos (mexa à vontade)
scripts/                             a busca, um passo por arquivo
dados/                               tudo que é gerado (nunca vai para o git)
docs/cliente/                        o guia de uso e o que roda por dentro
docs/regras/                         instalação, estrutura e as regras do projeto
```

Onde criar arquivo novo e o que não pode ser tocado: [CLAUDE.md](CLAUDE.md).

## Quem fez

O IAnalytic foi feito por **Lucas dos Santos Sertori**, **Breno da Cunha**,
**Bruno Gontijo** e **Adriana de Lima**.

## Licença

Você pode usar, copiar, modificar e distribuir de graça, com três condições: os
links de indicação ficam onde estão, os dados das buscas não viajam junto com o
programa, e o software não é vendido nem apresentado como produto de outra
pessoa. A [LICENSE](LICENSE) está escrita para ser lida, não para ser aceita
sem ler — começa com um resumo de duas linhas e explica cada condição.

O código está todo aqui para ler, auditar, modificar e redistribuir, mas isto
não é open source pela definição da OSI. O nome disso é *source-available*. A
condição dos links de indicação é uma restrição que nenhuma licença OSI aceita,
e é ela que mantém o programa gratuito para quem usa. Por isso o GitHub mostra
"View license" no canto da página em vez de um nome conhecido.

A JoomPro não tem API pública: o acesso é pela sessão do próprio usuário, em
ritmo de uso humano. As margens e estimativas servem para apoiar a sua decisão,
não para tomá-la.
