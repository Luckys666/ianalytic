# Registro de mudanças

O que cada versão muda **para quem usa o painel**. Não é a lista de commits:
defeito que ninguém sentiu e arrumação de código ficam de fora, e o que entra é
escrito do lado de quem abre a tela.

A numeração é `MAIOR.MENOR.CORREÇÃO`. Funcionalidade nova sobe o do meio;
correção sozinha sobe o último; só sobe o primeiro o que obriga quem já usa a
mudar de jeito.

---

## 1.2.0 — 29/08/2026

Quarenta e nove entregas desde a 1.1.1, e a maior parte delas é a mesma coisa
dita de jeitos diferentes: **o painel parou de pedir que você fizesse o trabalho
dele — e parou de afirmar mais do que mediu.**

### A busca começa com um clique

Antes, "Procurar produto" gravava o pedido e parava ali. Quarenta segundos
depois aparecia um aviso com um segundo botão — e quem clicou uma vez, achando
que tinha procurado, ficava olhando uma tela parada. Agora o mesmo clique grava
o pedido **e** dispara a busca.

- **O painel nunca mais entrega um comando para você copiar no terminal.**
  Virou regra do projeto (a regra 8, em [docs/regras/framework.md](docs/regras/framework.md)):
  na tela, tarefa é botão. Dois lugares ainda faltam migrar — a aba Conexões e
  a conferência de pré-voo.
- **Segunda busca ao mesmo tempo é recusada com o motivo**: qual busca está
  segurando e há quanto tempo. Antes o botão falhava calado.
- **A barra de andamento diz em que etapa a busca está**, em vez de só andar.
- **O painel fica no ar sozinho.** `node abrir-painel.js` sobe o painel e o
  executor juntos; dois cliques em `IAnalytic.cmd` (Windows) ou
  `IAnalytic.command` (Mac) fazem o mesmo sem abrir terminal nenhum.

### O painel deixou de esconder o que cortou

"Nenhum produto passou. Fora do painel: 1 abaixo de 25% de margem." — e não
havia como ver qual era o produto, nem quanto faltou. A busca tinha achado 35
candidatos e medido o custo de 9; tudo isso ficava atrás de um contador.

- Os cortados **por margem, por falta de fornecedor e pela conferência de
  fotos** voltam à tela atrás de um clique, cada um com o quanto faltou:
  "contribuição de -21,2% (faltaram 46,2 pontos)". Um produto a 24% e um a
  -300% são decisões diferentes, e sem o número os dois pareciam iguais.
- **Quando NENHUM produto passa, os cortados aparecem do mesmo jeito.** Antes a
  tela desenhava a caixa de vazio e desistia ali — justamente na busca em que o
  que ficou de fora é tudo o que existe para ver.

### Cada produto é olhado por mais ângulos na JoomPro

- **Três fotos do mesmo produto por busca, não uma.** Cada foto devolve um
  conjunto diferente de fornecedores; com uma só, fornecedor que existe na
  JoomPro simplesmente não chegava ao painel, e isso nunca apareceu como erro.
  Quem quiser quatro, `JOOM_FOTOS_POR_PRODUTO=4`, e paga o tempo.
- **Botão "Enriquecer resultados"**: confere as fotos de uma busca **já feita**,
  sem refazer a busca. Até aqui a comparação de fotos só dava para ligar antes
  de começar — quem olhasse um resultado pronto e quisesse confirmar tinha de
  rodar tudo de novo.
- **A comparação de fotos estava quebrada, não desligada por custo.** Ligá-la
  devolvia "0 aprovados" em qualquer busca, o que se lê como "nenhum candidato
  serve". Eram quatro defeitos, todos corrigidos.

### Conectar à Joom Pulse: um passo a menos

- **A demanda deixou de depender do token do MCP.** A mesma sessão de navegador
  que a busca por imagem já usava passou a responder também pela demanda:
  `node scripts/conectar-joompulse.js --login` uma vez, e `--testar` confere os
  dois lados. O MCP continua valendo como reserva.
- Por quê: o cofre de token do agente não guarda o token de renovação, e a
  busca parava pedindo uma reautorização **que já tinha sido feita**.
- **A busca por foto voltou a funcionar.** Com as três conexões verdes na tela,
  ela morria no primeiro passo mandando rodar um extrator de sessão que lê a
  pasta de outro programa — pasta que na maioria das máquinas nunca existiu.

### O painel, legível

Seis passadas na tela, sem mexer em estrutura nem em informação — mesma tela,
mesmos elementos, melhor executados:

- a foto do produto de referência cobria o preço;
- "abrir" era um link que não parecia clicável, e virou botão;
- o campo de busca ganhou borda: dava para não achar onde clicar;
- o tamanho do texto parou de derivar de um card para o outro;
- "margem de contribuição" saiu escrito em fonte de código;
- o rodapé morto saiu.

### Quem baixa chega ao painel sem terminal

- **`IAnalytic.cmd` e `IAnalytic.command`**: dois cliques abrem o painel.
- **Três roteiros para o agente** em `agente/skills/` — começar, buscar produto
  e destravar. Quem clona abre o Claude Code e pede em português; o
  `node instalar.js` instala os três.

### Correções que mudam número na tela

- **O link do fornecedor levava à vitrine.** Na aba de conferência, o link que
  já era o nosso era embrulhado outra vez e caía na página inicial da JoomPro
  em vez da do fornecedor. Creditava do mesmo jeito, que é por isso que ninguém
  tinha visto.
- **A busca em lote rodava sempre a mesma fila.** Cada termo agora vira a busca
  dele; antes o segundo e o terceiro publicavam os produtos do primeiro, com
  contagem plausível e nenhum erro.
- **O aviso do painel mandava rodar a esteira** — e a esteira não busca, ela
  remói a fila anterior. Seguir o aviso ao pé da letra publicava a busca
  ANTERIOR sob a palavra nova.
- **Os seus cortes eram os cortes de todo mundo.** `config/regras.json` era
  distribuído *e* editado pela aba Regras ao mesmo tempo. Um ajuste feito numa
  máquina — visitas mínimas de 10 para 5 — pegou carona no pacote e virou o
  corte de quem baixou a 1.0.0, a 1.1.0 e a 1.1.1. Agora o arquivo é seu, nasce
  na primeira vez que você salva, e o que vem no pacote é
  [config/regras.padrao.json](config/regras.padrao.json).
- **A aba Regras diz COMO aplicar.** Ao salvar, ela entrega o passo que remonta
  o painel a partir do que já está medido, em segundos. Antes parava em "vale
  na próxima montagem", que se lê como "refaça a busca inteira".

### Licença, documentação e parceria

- **LICENSE v4**: quatro titulares, o texto abre com "EM UMA FRASE" e a isenção
  de garantia saiu da caixa alta — continua dizendo o mesmo, em português de
  gente.
- **README e os guias de `docs/cliente/` reescritos**, com cada afirmação
  conferida contra o código.
- **Os três parceiros da distribuição ficaram iguais**: o terceiro link passou a
  levar desconto como os outros dois. O rodízio já dividia por igual; o que não
  era igual era a oferta que cada cliente via.

### O painel parou de afirmar o que não mediu

Três rodadas de teste com gente usando o produto de verdade encontraram sempre
a **mesma forma** de defeito: a tela dava um número confiante sobre uma coisa
que ninguém tinha conferido. Nenhum deles dava erro.

- **A margem mais bonita da tela era a menos confiável — e agora ela diz isso.**
  O fornecedor em destaque era escolhido pelo preço, não por alguém ter
  confirmado que é a peça do anúncio. O selo de margem só fica verde com a
  identidade confirmada; sem ela fica âmbar e escrito "não conferido", e o topo
  da tela avisa quando nenhum produto da busca foi confirmado.
- **O portão da identidade existia só no papel — agora vale por padrão.** A
  regra "só o mesmo produto" vinha ligada, mas o passo que produz a confirmação
  vinha desligado: combinação que garante painel vazio sem explicação. As duas
  agora andam juntas, e a combinação impossível é recusada com o motivo.
- **"0 de 77 candidatos cumprem" contava como reprovado quem nunca foi
  examinado.** Só 20 dos 77 tinham sido julgados; os 57 em branco entravam na
  conta como se tivessem falhado.
- **Um produto podia mostrar duas margens diferentes** em duas telas — a
  diferença era a comissão do anúncio, que uma das telas não usava.
- **O Histórico mostrava 30 de 40 produtos sem dizer** que estava mostrando
  parte.
- **O "Kit 7" tinha a margem de uma peça.** A conta usava o preço de uma
  unidade num anúncio que entrega sete.

### Agora uma pessoa pode confirmar, e o painel para de fingir que está vivo

- **Botão de confirmação manual**: você olha as duas fotos lado a lado e diz se
  é a mesma peça. O veredito fica gravado, e deixou de depender de um arquivo
  descartável que a busca seguinte apagava.
- **O programa morria e a tela continuava bonita** — tabela, margens e botões,
  com o servidor fora do ar havia minutos. Agora a tela percebe e avisa.
- **O cartão de conexão ficava verde com a sessão já arrancada.**
- **A barra dizia "9%" ao lado de "a busca ainda não começou"**, e não dizia de
  que busca era nem de quando. Agora diz as duas coisas.
- **O silêncio de quatro minutos** durante a conferência de fotos virou
  andamento na tela.

### O primeiro minuto de quem instala

- **Os três sustos de quem vai até o resultado** e **o primeiro minuto de quem
  instala** viraram correções de nome e de recado: o que a tela chama de cada
  coisa, e o que ela responde quando algo falta.
- **O atalho ficava pendurado** numa janela preta eterna quando não tinha o que
  fazer — quem clicava duas vezes no `IAnalytic.cmd` tinha de fechar na mão.
- **O campo de foto travava a página**, e a recusa de um arquivo inválido não
  avisava ninguém.
- **As conexões viraram botão**, e a que não pode virar botão diz por quê.

### A busca por foto voltava sem completar

- **O lote era grande demais para o servidor da Joom Pulse.** Uma busca com 39
  candidatos mandava os 39 de uma vez e levava uma recusa (HTTP 403) no meio do
  caminho: a busca morria sem publicar nada. Medido: passa até 37, recusa de 38
  em diante. Agora vai de 25 em 25.
- **E o diagnóstico culpava a sessão.** A mensagem mandava refazer um login que
  estava perfeito, escondendo a causa real. Agora ela diz as duas
  possibilidades, com a barata primeiro.

### Por baixo

- **Teto por IP nos links de parceria**: o rodízio deixa de poder ser lotado por
  uma origem só.
- **As medidas do cubo voltaram a ser número.** Uma troca de porta mudou o tipo
  de tudo que vinha de lá, e número virado texto entra em conta sem reclamar.

### Se você já usava a 1.1.1

1. `node scripts/conectar-joompulse.js --login` — é o que substitui a
   autorização do MCP para a medição de demanda.
2. `config/regras.json` **deixou de vir no pacote**. Na primeira execução ele
   nasce a partir do padrão versionado; se você tinha ajustes ali, confira os
   valores antes da primeira busca.
3. Se o painel já estava no ar, reinicie: o botão da busca e o executor entram
   quando o servidor sobe.

---

## 1.1.1 — 19/08/2026

- **O pacote deixou de citar o que não leva.** Oito instruções apontavam para
  documentos que só existem no repositório de desenvolvimento — uma delas
  dentro de uma mensagem de erro, outra no rodapé do relatório. Quem baixava
  seguia o texto até um arquivo que não estava lá.

## 1.1.0 — 19/08/2026

- **A marca IAnalytic na tela.**
- **As conexões ganharam aba própria**, e o formulário de busca só aparece com
  as três de pé — antes dava para procurar sem ter o que medir.

## 1.0.0 — 18/08/2026

- **Primeira versão distribuída.** O painel cruza o preço de venda no Mercado
  Livre com o custo de importação na JoomPro e mostra a margem que sobra.
- O pacote passou a sair do que está versionado, e não do disco: sessão logada,
  perfil de navegador e base de buscas não viajam junto.
