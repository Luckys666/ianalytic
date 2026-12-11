# IAnalytic

## Baixe o instalador

O **IAnalytic-Setup.exe** está nos arquivos da última versão, na página de downloads. Enquanto o repositório for privado, o download exige acesso a ele.

No Windows, abra a [página de downloads](https://github.com/lucassertori/ianalytic/releases/latest)
e baixe **IAnalytic-Setup.exe**. Abra o arquivo, siga a instalação e use o
atalho **IAnalytic** na Área de Trabalho ou no Menu Iniciar.

A primeira tela mostra três produtos inventados para explicar o formato.
Para pesquisar de verdade, abra **Conexões** e entre nas suas contas JoomPro
(fornecedores e custos) e Joom Pulse (informações de mercado). São serviços de
terceiros, com as regras deles. Se o painel identificar uma conta desconectada,
a aba **Buscar** mantém o formulário visível, mas desabilitado, e pede para conectar.
Enquanto o painel confere as contas ou não consegue confirmar a conexão, o formulário pode ficar liberado;
isso não confirma que as contas estão conectadas.

A conferência por foto precisa do **Claude Code instalado e logado** e usa
créditos da sua conta; sem ele, as fotos não são conferidas e, com a exigência
de aprovação ligada por padrão, produtos sem confirmação ficam fora dos cards e são contados entre os cortados.

**Funciona com ChatGPT ou Codex?** A conferência por foto, hoje, só roda com
o Claude Code instalado e logado neste computador, seja qual for o agente com
que você conversa. Sem ele, o painel, a busca e a margem funcionam, e você tem
duas saídas: instalar e logar o Claude Code, ou, na aba **Regras da busca**,
desligar **Exigir visão aprovada** e **Conferência por foto** e clicar em
**Salvar regras**. Se já houver cards de uma busca na tela, clique em seguida
em **Aplicar aos cards que já estão na tela**; senão, a regra vale na próxima
busca. Aí os produtos aparecem, mas sem a confirmação de que o fornecedor
vende o mesmo produto.

Se o Windows avisar que protegeu o computador, confira se baixou o arquivo pelo
link acima; nessa janela, clique em **Mais informações** e depois em
**Executar assim mesmo** para continuar. Se essa opção não aparecer, não altere
as proteções do computador: peça ajuda a quem o administra.

[Veja o passo a passo com os botões do painel](docs/cliente/GUIA.md).



**Busca de produto para importar: o que já vende no Mercado Livre e quanto
custa comprar lá fora.**

Você dá uma palavra ou uma foto. A Joom Pulse traz estimativas de vendas e
preços do Mercado Livre. A JoomPro traz o fornecedor, o custo confirmado e o
pedido mínimo. A comissão usa a tabela oficial do Mercado Livre por categoria
e tipo, com data e sem login; sem cobertura, usa o padrão da Memória de custos.
A tabela cobre parte das categorias; o card identifica quando usou o padrão.

O painel cruza o preço de venda com o custo e desconta comissão, frete e imposto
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

## Para quem é técnico

No **Windows x64**, use o [pacote completo](#windows-pacote-completo): ele já
inclui Node e o navegador da busca.

Para instalar pelo código (Windows, Mac ou Linux), você precisa de
[Node 18 ou mais novo](https://nodejs.org). O resto o instalador resolve.

### Instalar pelo código com o agente

Se você tem o [Claude Code](https://claude.com/claude-code) instalado, não
precisa saber nenhum comando deste README. Clone, abra e peça:

```bash
git clone https://github.com/lucassertori/ianalytic.git
cd ianalytic
claude
```

Se esse endereço responder *repository not found*, confira se você tem acesso:
enquanto o repositório for privado, peça acesso a quem lhe enviou o programa ou
aguarde a disponibilização pública. As releases exigem o mesmo acesso.
Se você clonou por outro endereço, entre na pasta que o
`git clone` criou, seja qual for o nome dela; nada aqui depende disso.

Dentro dele, em português:

> instale e abra o painel

Ele instala o que falta, sobe o painel e abre o navegador para conectar suas contas Joom Pulse e JoomPro. A comissão usa a tabela oficial por categoria e tipo, sem login do Mercado Livre. Depois
é conversa: *"procure tesoura de poda"*, *"por que não veio nenhum card?"*.

O manual que ele segue é o [AGENTS.md](AGENTS.md), e as instruções de cada
tarefa estão em `agente/skills/`, instaladas na primeira vez e atualizadas junto
com o pacote — menos as que você editar, que ficam como estão. Se preferir
comandos, eles continuam todos aqui embaixo — o agente roda exatamente os
mesmos.

### Sem o Claude Code: dois cliques

Baixe o `.zip` da [última release](https://github.com/lucassertori/ianalytic/releases/latest) e extraia. Clique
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
node abrir-painel.js                         # painel em http://localhost:8777
```

As duas contas Joom entram pela **mesma janela e no mesmo perfil**: você loga
uma vez em cada e o projeto guarda as sessões. A da Joom Pulse responde por
duas coisas — a demanda do mercado e a busca por foto —, e é por isso que ela
ganhou comando próprio em 27/08/2026. Antes o pedido era autorizar o MCP
`joompulse` no Claude Code, e isso saiu: o token daquele caminho não é durável
nesta máquina, e a busca parava pedindo uma reautorização que não resolvia.

Suba o painel pelo `abrir-painel.js` (ou pelo atalho de duplo clique
`IAnalytic.cmd` / `IAnalytic.command`). O comando `node server.js` também sobe
o executor das tarefas. Para subir pelo terminal sem abrir uma aba, use
`node abrir-painel.js --sem-navegador`. A variável de ambiente
`JOOM_SEM_NAVEGADOR=1` também desativa a abertura (no PowerShell,
`$env:JOOM_SEM_NAVEGADOR="1"`).

A aba **Conexões** do painel mostra o estado das duas contas Joom. Joom Pulse
e JoomPro são necessárias para procurar. O Mercado Livre não pede login.

Prefere não digitar nada? Abra o Claude Code nesta pasta e peça para ele subir
o painel. O passo a passo está em [docs/cliente/GUIA.md](docs/cliente/GUIA.md).

### As contas que você precisa ter

Este programa é gratuito e não tem assinatura. O que você precisa é de conta em
dois serviços da Joom, que não são nossos: a Joom Pulse, de onde vem a demanda
do Mercado Livre, e a JoomPro, de onde vem o custo de importação. Sem elas a
busca não tem de onde tirar número. A comissão usa tabela oficial por categoria
e tipo, sem conexão com a conta do Mercado Livre. O Mercado Livre não informa mais visitas e avaliações.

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

Para buscar, abra **Buscar**, digite a palavra ou envie a foto e clique em
**Procurar produto**. O painel executa a busca e mostra o andamento. Os cards
aparecem quando a busca termina; confira os avisos quando a
consulta não puder ser concluída.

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
   ↓  JoomPro: custo da variação certa, pedido mínimo
   ↓  a conta: tira comissão, frete e imposto do preço de venda
      (frete pelo peso que você escolhe no card; sem ele, o peso padrão
       da Memória de custos — e o card avisa que é estimado)
painel + relatório
```

O que sobra dessa conta é a margem de contribuição: o que resta de cada venda
depois dos custos que crescem junto com ela. Custo fixo e verba de anúncio não
entram.

A conferência acontece em duas camadas. Uma lê o título e corta o lixo óbvio em
menos de um milissegundo. Ela não usa IA, então a mesma entrada devolve sempre
a mesma resposta, e existe uma bateria de casos reais para provar isso:
`node scripts/testar-funcao.js`. A outra camada compara a foto do anúncio com a
foto de cada candidato e diz se é o mesmo modelo. Essa **vem ligada**: é ela que
separa a margem real da margem de outro produto. Em troca, consome créditos da
sua conta de IA e pode levar vários minutos, conforme a quantidade de fotos
e o tempo de resposta do serviço. Para desligar: a aba **Regras da busca** do painel, em
*Conferência por foto (Refino de visão)* (desligue junto o *Exigir visão aprovada*, que depende dela).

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

Onde criar arquivo novo e o que não pode ser tocado: [AGENTS.md](AGENTS.md).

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

## Quando a demanda não está disponível

A Joom Pulse informa o mercado e as avaliações; a JoomPro confirma o custo do fornecedor. A comissão vem da tabela oficial por categoria e tipo, sem login do Mercado Livre. O Mercado Livre não informa mais visitas e avaliações. As avaliações obtidas da Joom Pulse mantêm essa fonte identificada.

Quando o Mercado Livre não informa um dado, o painel mostra isso. Dado ausente, antigo ou incompleto nunca vira zero nem aprovação de compra. Confira a fonte, a data e quantos anúncios foram medidos; com demanda pendente, valide o interesse pelo produto antes de comprar. Margem boa e fornecedor correto não comprovam demanda.

Para procurar por foto, conecte a Joom Pulse pela aba Conexões. Uma falha de acesso às visitas não significa que essa sessão caiu.

## Windows: pacote completo

[Baixe o instalador na última release](https://github.com/lucassertori/ianalytic/releases/latest):
escolha `IAnalytic-Setup.exe` e clique duas vezes no arquivo baixado.
Enquanto o repositório for privado, o download exige acesso a ele.

O instalador cria atalhos no Menu Iniciar e na Área de Trabalho. Ele já leva
Node e o navegador da busca; você não precisa instalar esses programas.
Se o SmartScreen aparecer: **Editor desconhecido → Mais informações → Executar assim mesmo**.
Como alternativa portátil, extraia `IAnalytic-Windows-x64.zip` e clique duas vezes
em `IAnalytic.cmd`. Mantenha a janela aberta enquanto usa o painel.

Seus dados, configurações e perfil de login ficam em `%APPDATA%\IAnalytic`.
Atualizar, reinstalar e desinstalar preserva essa pasta. Feche o painel e o
navegador da busca antes de atualizar. O primeiro início prepara a cópia de
execução nessa pasta e pode levar alguns segundos.

Para quem usava a pasta antiga: extraia o portátil sobre ela para a migração
automática no primeiro início, sem apagar os originais. Se preferir outra pasta,
execute `IAnalytic.cmd --migrar-de "caminho da pasta antiga"` uma vez, com o
painel e o navegador fechados. Arquivos já existentes no destino são preservados.
Depois conecte suas contas pelos botões do painel, se a sessão tiver expirado.

Plano B (instalação pelo código): instale o Node LTS, extraia o pacote de código,
rode `npm ci` e `node instalar.js`, e abra `IAnalytic.cmd`.
O pacote completo é para Windows x64; no Mac e Linux use a instalação pelo código.
