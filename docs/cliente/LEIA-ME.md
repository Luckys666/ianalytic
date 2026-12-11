# IAnalytic — por dentro da busca

Este documento é para quem quer entender, ou ajustar, o que acontece entre
conectar as duas contas na aba **Conexões**, abrir **Buscar**, clicar em
**Procurar produto** e os resultados aparecerem na tela. O formulário continua
visível, mas fica desabilitado quando o painel identifica Joom Pulse ou JoomPro
desconectada. Se a conferência está em andamento ou fica inconclusiva, ele pode
ficar liberado; isso não confirma que as contas estão conectadas. Para instalar,
veja o [README](../../README.md); para o passo a passo do dia a dia, o
[GUIA](GUIA.md).

Joom Pulse e JoomPro são serviços da Joom: é de lá que vêm, respectivamente, a
demanda do Mercado Livre e o custo de importação. São serviços de terceiros,
com as regras deles.

---

## Quem roda a busca

O painel **registra** o pedido — a palavra-chave ou as fotos que você enviou — e
manda executá-lo no mesmo clique. O servidor inicia o vigia, um processo
separado que aceita somente as tarefas da lista do programa. O painel escolhe
uma tarefa dessa lista, sem enviar comandos para executar.

O trabalho é dividido em três:

    o painel    pede uma tarefa de uma lista fechada
    o servidor  grava o pedido e inicia o vigia
    o vigia     lê o pedido, executa e escreve o andamento

O vigia é um processo à parte, e sobe junto quando o painel é aberto pelo atalho
de duplo clique (`IAnalytic.cmd` / `IAnalytic.command`) ou pelo
`node abrir-painel.js`. O comando `node server.js` também inicia o vigia.

```bash
node abrir-painel.js                        # painel + vigia, em http://localhost:8777
node server.js                              # painel e executor das tarefas
node scripts/buscar.js "tesoura de poda"    # a busca inteira, a partir da palavra
node scripts/buscar.js                      # a mesma coisa, usando o pedido do painel
node scripts/modo-foto.js                   # a busca inteira, a partir da foto do pedido
```

Se a busca ficar na fila e o painel avisar que ninguém pegou o pedido,
feche a janela preta IAnalytic (ou o Terminal no Mac/Linux) que iniciou o
programa e abra novamente pelo atalho. Se abriu pelo agente, peça a ele para
reiniciar o painel desta pasta. Sem agente nem janela preta, reinicie o computador.

**Uma busca por vez, e o programa trava isso.** O pedido ativo, a fila e o
`data.js` são de uma busca só. Começar outra enquanto uma roda é recusado, com o
tempo da atual na mensagem.

Para várias palavras de uma vez, use a fila — ela respeita a mesma regra:

```bash
node scripts/busca-lote.js --adicionar "tesoura de poda, alicate amperímetro"
node scripts/busca-lote.js --rodar
node scripts/busca-lote.js --status
```

---

## A ordem dos passos

Uma busca por palavra-chave faz, nesta ordem:

1. **Pergunta pelo lado da venda.** Pela Joom Pulse, quais anúncios do Mercado
   Livre têm o termo no título — e monta a fila da busca. O filtro é literal:
   cada palavra do termo precisa aparecer no nome do anúncio. Quem responde é a
   sessão do navegador — a mesma que a busca por foto usa. Sem esse login,
   conecte a Joom Pulse pelo IAnalytic. Logins de outros programas não são usados.
2. **Lê a comissão da tabela oficial por categoria e tipo**, com fonte e data, sem login do Mercado Livre. Sem cobertura, usa o percentual da Memória de custos e identifica esse padrão. O Mercado Livre não informa mais visitas e avaliações.
3. **Roda a esteira** — o nome que damos aos passos que trazem o custo e montam
   o painel: sobe as fotos de cada anúncio na JoomPro e traz os candidatos com o
   preço real → monta a conta → escolhe os fornecedores de cada card → gera o
   `data.js`, que é o painel.

São **até três fotos por produto**, e não uma. O índice visual da JoomPro
devolve uma vizinhança diferente para cada foto do mesmo item — ângulo, fundo e
recorte mudam quem aparece —, então uma foto só é uma amostra de um catálogo que
tem mais. A primeira da lista é a principal e nunca muda: no modo foto é a sua,
no modo palavra é a do anúncio alvo; as outras entram como reforço. Três, e não
quatro, porque cada foto a mais é um upload por produto, e a JoomPro começa a
recusar quando a busca satura. `JOOM_FOTOS_POR_PRODUTO` ajusta.

A medição de demanda vem **antes** da esteira, nunca ao mesmo tempo. Quem escreve
o painel é o último passo da esteira, e ele publica o que existir no momento em
que roda — por isso a demanda precisa estar medida antes, e não chegando junto.

Pela foto o caminho é o mesmo, com uma diferença: a **mesma** foto resolve os dois
lados — acha os anúncios no Mercado Livre e procura o fornecedor na JoomPro. Aqui
manda a identidade, não o volume de vendas, e costuma sair um alvo só.

---

## A conferência, em duas camadas

Antes de um fornecedor virar linha no card, ele passa por duas peneiras.

**Pelo título.** Corta o lixo óbvio em menos de um milissegundo. Não usa IA,
então a mesma entrada devolve sempre a mesma resposta — e existe uma bateria de
casos reais para provar isso: `node scripts/testar-funcao.js`.

**Pela foto.** Compara a foto do anúncio com a de cada candidato e confirma se é
o **mesmo modelo**, não só a mesma categoria. É o que separa margem real de
margem falsa. A conferência por foto precisa do **Claude Code instalado e
logado** e usa créditos da sua conta; sem ele, as fotos não são conferidas e,
com a exigência de aprovação ligada por padrão, produtos sem confirmação
ficam fora dos cards e são contados entre os cortados.

Essa segunda camada **vem ligada** neste pacote. Precisa do Claude Code instalado e com sua conta conectada neste computador.
Consome o uso pago da conta do Claude (assinatura ou créditos de API). O tempo varia conforme a quantidade de produtos e fornecedores
e a disponibilidade do Claude. Vem ligada mesmo assim porque é ela que sustenta a
promessa do painel: sem a conferência por foto, o fornecedor mais barato que
"parece" o produto entra no card, e a margem que você lê é de outra peça.

Se quiser desligar — para uma busca rápida, ou para poupar créditos:

- na aba **Regras da busca** do painel, em *Conferência por foto (Refino de visão)* — vale para as
  próximas buscas, e o ajuste é seu (fica em `config/regras.json`);
- ou, deixando a regra desligada, ligar só numa busca:
  `JOOM_VISAO=1 node scripts/buscar.js "tesoura de poda"`.

Com o refino desligado, desligue também *Exigir visão aprovada* — ela depende
dele: sem conferência, não há fornecedor conferido para aprovar.

A mesma aba escolhe qual modelo de IA faz a comparação. O padrão é o mais
preciso, e foi escolhido por um caso concreto: distinguir prata de dourado na
mesma peça. Modelo mais rápido erra mais nesse tipo de detalhe, que é justamente
o que muda a margem.

O resultado da comparação não aparece como selo no card. Ele decide a **ordem**:
o destaque de cada card é o candidato que a conferência confirmou, nunca o mais
barato. Na aba **Histórico** o veredito fica visível, como "✓ confere" ou
"⚠ difere".

---

## Os ajustes

A aba **Regras da busca** decide o que vira card. Ela grava em
`config/regras.json` — um arquivo **seu**, que nasce na primeira vez que você
salva pela aba. Enquanto ele não existe valem os padrões, que estão em
`config/regras.padrao.json` e vêm no pacote. Nunca sobrescrevemos o seu: uma
atualização do painel troca o `regras.padrao.json`, e o que você ajustou fica.
Como vem de fábrica:

| regra | como vem | o que faz |
|---|---|---|
| Contribuição mínima | 25% | abaixo disso o produto não vira card — vai para a lista de "sem margem", nunca some calado |
| Fornecedores por card | 3 | quantos aparecem de cara; o resto fica atrás de um clique |
| Conferência por foto (Refino de visão) | **ligado** | a comparação de fotos descrita acima. O tempo varia conforme a quantidade de produtos e fornecedores e a disponibilidade do Claude e consome o uso pago da conta do Claude (assinatura ou créditos de API) — mas é o que separa margem real de margem de outro produto |
| Exigir visão aprovada | **ligado** | O produto só aparece se o fornecedor em destaque foi aprovado pela comparação de fotos ou pela ficha. Fornecedores ainda não conferidos podem aparecer abaixo dele. Sem essa aprovação, o produto fica de fora. |

Corte não é sumiço. Os produtos que ficaram abaixo da margem
aparecem no painel atrás de um clique, com o quanto faltou em cada um — e isso
vale também quando NENHUM passou e a tela diz "nenhum produto foi encontrado".
É por ali que se vê se o corte é que está apertado demais para o nicho: um
produto a 24% e um a -300% são decisões diferentes, e sem o número os dois têm
a mesma aparência.

As mudanças valem a partir da **próxima** vez que a esteira montar o painel: elas
não remexem no que já está na tela.

Também dá para mandar por variável de ambiente, que serve para rodar uma busca
pontual com outro corte sem alterar o arquivo. **A variável ganha do arquivo**, e
o painel avisa na tela quando isso está acontecendo.

| variável | efeito |
|---|---|
| `JOOM_VISAO=1` | liga a comparação de fotos nessa busca; com o painel aberto com ela, vale para todas as buscas dele. Para desligar, abra o painel sem a variável e, se a conferência estiver marcada na aba Regras da busca, desmarque lá também |
| `JOOM_SEM_VISAO=1` | desliga a comparação de fotos por cima de tudo: vale mais que `JOOM_VISAO` e que a aba Regras da busca. Com o painel aberto com ela, a caixinha da conferência fica travada em desligada; para voltar, abra o painel sem a variável |
| `JOOM_MIN_CONTRIBUICAO_PCT` | piso de margem de contribuição |
| `JOOM_TETO_FORNECEDORES` | quantos candidatos ficam guardados por produto (padrão 60) |
| `JOOM_FOTOS_POR_PRODUTO` | quantas fotos do mesmo produto vão à JoomPro (padrão 3, teto 8) |
| `JOOM_RELATORIO=1` | gera o relatório em HTML e PDF no fim da busca |
| `JOOM_POOL=N` | quantas sessões anônimas sobem fotos na JoomPro ao mesmo tempo |
| `JOOM_CHROME` | caminho do navegador, se ele não estiver onde procuramos |
| `PORTA` / `JOOM_HOST` | porta e interface do painel (padrão `8777` e `127.0.0.1`) |

Quanto sai de cada venda — imposto, comissão padrão, custo operacional, peso — é
outro assunto e fica na aba **Memória de custos**, em `config/custos.json`.
Regra é o que você aceita; custo é o que a conta desconta.

Os custos seguem o mesmo trato das regras: `config/custos.json` é **seu**, e o
peso que você escolhe no card de cada produto vai para `config/pesos.json`, que
também é seu. Os dois nascem dos padrões que vêm no pacote
(`config/custos.padrao.json` e `config/pesos.padrao.json`) quando o painel sobe,
e uma atualização troca só os padrões: o imposto e os pesos que você informou
ficam.

Vale o mesmo para os limiares e pesos do Pulse Index, que a pré-análise
(`node scripts/pre-analise.js`) usa e que se ajustam à mão: o seu é o
`config/pre-analise.json`, que nasce do `config/pre-analise.padrao.json` — e a
atualização não passa por cima dele.

---

## Onde os dados ficam

Tudo que a busca gera fica na sua máquina, e nada disso vai para lugar nenhum.

```
data.js                 o painel da última busca (na raiz do projeto)
dados/pedidos/          cada pedido feito no painel, com as fotos enviadas
dados/fila/             o que a esteira está processando agora
dados/resultados/       um arquivo por produto, com os candidatos encontrados
dados/calculado/        a conta pronta
dados/base/             o seu histórico, que vai acumulando busca após busca
```

`scripts/sessao.json` guarda a sua sessão logada da JoomPro, e
`scripts/sessao-pulse.json` a da Joom Pulse. São credenciais: não mande para
ninguém e não coloque no git — o `.gitignore` que vem no pacote já protege esses
arquivos, e é por isso que ele acompanha a distribuição.

O painel escuta só em `127.0.0.1`, de propósito. Trocar por `0.0.0.0` deixa
qualquer um na mesma rede acessar os dados do painel, as fotos enviadas e os
botões de tarefa pela porta 8777.

---

## Tempo

A busca leva minutos, e quem manda no relógio é o passo que sobe fotos na
JoomPro: são até três consultas por produto, e quantos produtos entram depende da
palavra. Uma busca por foto costuma ter alvo único e termina bem antes de uma
palavra ampla.

O painel não espera o fim de tudo para aparecer: ele sobe assim que a esteira
monta o resultado com a peneira do título aplicada, e se remonta sozinho quando
a comparação de fotos termina. O tempo varia conforme a quantidade de produtos e fornecedores e a disponibilidade do Claude.
Ela roda em segundo plano — os cards já estão na tela enquanto isso.
