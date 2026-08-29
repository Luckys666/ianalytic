# IAnalytic — por dentro da busca

Este documento é para quem quer entender, ou ajustar, o que acontece entre
clicar em **Procurar produto** e os cards aparecerem na tela. Para instalar,
veja o [README](../../README.md); para o passo a passo do dia a dia, o
[GUIA](GUIA.md).

Joom Pulse e JoomPro são serviços da Joom: é de lá que vêm, respectivamente, a
demanda do Mercado Livre e o custo de importação.

---

## Quem roda a busca

O painel **registra** o pedido — a palavra-chave ou as fotos que você enviou — e
manda executá-lo no mesmo clique. Quem executa não é o servidor: essa fronteira
é de propósito, porque um servidor HTTP que roda comandos é um servidor HTTP que
roda comandos, mesmo escutando só em `127.0.0.1`.

O trabalho é dividido em três:

    o painel    pede uma tarefa de uma lista fechada
    o servidor  grava o pedido, e não executa nada
    o vigia     lê o pedido, executa e escreve o andamento

O vigia é um processo à parte, e sobe junto quando o painel é aberto pelo atalho
de duplo clique (`IAnalytic.cmd` / `IAnalytic.command`) ou pelo
`node abrir-painel.js`. Subir só o `server.js` deixa o painel sem braço: o
pedido é gravado e ninguém o pega.

```bash
node abrir-painel.js                        # painel + vigia, em http://localhost:8777
node server.js                              # só o painel — os botões pedem e ninguém executa
node scripts/buscar.js "tesoura de poda"    # a busca inteira, a partir da palavra
node scripts/buscar.js                      # a mesma coisa, usando o pedido do painel
node scripts/modo-foto.js                   # a busca inteira, a partir da foto do pedido
```

Se você clicar em Procurar produto e a barra de andamento não sair do lugar por
uns quarenta segundos, o próprio painel explica: o pedido ficou guardado e
ninguém o pegou. O aviso vem com um botão que inicia a busca — é o plano B de
quando não há vigia de pé, não o caminho normal.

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
   sessão do navegador — a mesma que a busca por foto usa. Em máquina que ainda
   não fez esse login, o MCP `joompulse` do Claude Code serve de reserva.
2. **Mede a demanda**, três coisas nesta ordem: a comissão real daquele anúncio
   (ela varia por categoria e por tipo de anúncio, não é um número fixo), as
   avaliações e as visitas.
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
margem falsa.

Essa segunda camada **vem desligada** neste pacote, porque ela consome créditos
da sua conta de IA e acrescenta uns 3,5 minutos à busca. Para ligar, há dois
caminhos:

- na aba **Regras da busca** do painel, em *Refino de visão* — fica ligada para
  as próximas buscas;
- só numa busca: `JOOM_VISAO=1 node scripts/buscar.js "tesoura de poda"`.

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
| Demanda mínima | 5 visitas/dia | só é aplicada quando alguma visita foi medida; sem a conta do ML conectada o corte não roda e o painel diz isso |
| Fornecedores por card | 3 | quantos aparecem de cara; o resto fica atrás de um clique |
| Exigir visão aprovada | desligado | só entra fornecedor que a comparação de fotos confirmou — exige ter rodado com o refino ligado |
| Refino de visão | desligado | a comparação de fotos descrita acima |

Corte não é sumiço. Os produtos que ficaram abaixo da margem ou da demanda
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
| `JOOM_VISAO=1` | liga a comparação de fotos nessa busca |
| `JOOM_MIN_CONTRIBUICAO_PCT` | piso de margem de contribuição |
| `JOOM_MIN_VISITAS_DIA` | piso de demanda, em visitas por dia |
| `JOOM_TETO_FORNECEDORES` | quantos candidatos ficam guardados por produto (padrão 60) |
| `JOOM_FOTOS_POR_PRODUTO` | quantas fotos do mesmo produto vão à JoomPro (padrão 3, teto 8) |
| `JOOM_RELATORIO=1` | gera o relatório em HTML e PDF no fim da busca |
| `JOOM_POOL=N` | quantas sessões anônimas sobem fotos na JoomPro ao mesmo tempo |
| `JOOM_CHROME` | caminho do navegador, se ele não estiver onde procuramos |
| `PORTA` / `JOOM_HOST` | porta e interface do painel (padrão `8777` e `127.0.0.1`) |

Quanto sai de cada venda — imposto, comissão padrão, custo operacional, peso — é
outro assunto e fica na aba **Memória de custos**, em `config/custos.json`.
Regra é o que você aceita; custo é o que a conta desconta.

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
qualquer um na mesma rede baixar esses arquivos pela porta 8777.

---

## Tempo

A busca leva minutos, e quem manda no relógio é o passo que sobe fotos na
JoomPro: são até três consultas por produto, e quantos produtos entram depende da
palavra. Uma busca por foto costuma ter alvo único e termina bem antes de uma
palavra ampla.

O painel não espera o fim de tudo para aparecer: ele sobe assim que a esteira
monta o resultado com a peneira do título aplicada, e se remonta sozinho quando
a comparação de fotos termina. Ligada, ela acrescenta cerca de **3,5 minutos** e
roda em segundo plano — os cards já estão na tela enquanto isso.
