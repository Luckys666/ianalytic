---
name: comecar
description: Use na primeira vez que alguém abrir esta pasta, e sempre que pedirem para instalar, configurar, preparar, "me ajuda a começar", "não sei por onde começar", "isso aqui funciona como?" — instala o que falta, liga as conexões necessárias e deixa o painel aberto na tela.
---

# Começar do zero

Quem está do outro lado pode nunca ter aberto um terminal. **Faça, não ensine:**
rode os comandos você mesmo e conte o que aconteceu em uma linha. Só peça
alguma coisa quando ela for mesmo impossível de fazer no lugar da pessoa — que
aqui são exatamente dois momentos: o login da JoomPro e o da Joom Pulse, que são contas dela.

Se algum passo falhar, pare nele e diga o que falta em português comum. Não
siga para o próximo fingindo que deu certo — o custo de descobrir isso lá na
frente, no meio de uma busca de minutos, é muito maior.

## 1. Preparar a máquina

```bash
node instalar.js
```

Ele instala dependências, navegador e pastas, e diz o que falta. Pode rodar
quantas vezes quiser: cada etapa confere antes de agir.

Se ele reclamar da versão do Node, é o único caso em que a pessoa precisa
instalar algo à mão — mande baixar a versão LTS em nodejs.org e diga que é a
única coisa assim.

## 2. Subir o painel

Antes de subir, veja se já não está no ar — dois servidores na mesma porta dão
erro sem motivo:

```bash
curl -s -o /dev/null -w "%{http_code}" http://localhost:8777/
```

Respondeu `200`? Já está de pé, use esse. Senão, suba **em segundo plano** (ele
não termina sozinho — é um servidor) e abra o navegador:

```bash
node abrir-painel.js
```

## 3. Conferir as duas conexões Joom

Joom Pulse e JoomPro são necessárias. O Mercado Livre não pede login. Pergunte a ele mesmo:

```bash
curl -s http://localhost:8777/api/conexoes
```

A resposta traz `mercadoLivre` apenas com métricas, e `joomPulse` e `joomPro` com `ligado`,
um `detalhe` e, quando falta algo, o `comando` que resolve. Trate Joom Pulse e JoomPro quando estiverem desligadas, nesta ordem — a lista abaixo diz quem pode fazer o quê:

| conexão | quem resolve | como |
|---|---|---|
| **Joom Pulse** | a pessoa | rode `node scripts/conectar-joompulse.js --login`: abre a mesma janela da JoomPro para ela entrar na conta da Joom Pulse, e a busca passa a usar essa sessão. Avise antes que a janela vai abrir. Use somente esse login do IAnalytic; logins do MCP de outros programas não são usados |
| **JoomPro** | a pessoa | rode `node scripts/conectar-joompro.js --login`: abre uma janela do navegador para ela entrar na conta dela. Avise antes que a janela vai abrir |

Se ela ainda não tiver conta na Joom Pulse ou na JoomPro, diga que os botões do
painel criam as duas — e use os botões do painel, nunca um link que você
escreveu, porque só os do painel creditam quem entregou esta cópia.

## 4. Dizer qual é o próximo passo

Termine sempre dizendo o que fazer agora, com exemplo:

> Pronto. O painel está em http://localhost:8777 — na primeira vez ele mostra
> três produtos de demonstração, só para você ver o formato. Quando quiser um
> de verdade, é só me dizer: *"procure tesoura de poda"*.

Quando essa hora chegar, a busca tem skill própria — `buscar-produto`. Se
alguma coisa vier estranha, `destravar`.

## Quando a demanda não está disponível

A Joom Pulse informa o mercado e as avaliações; a JoomPro confirma o custo do fornecedor. A comissão vem da tabela oficial por categoria e tipo, sem login do Mercado Livre. O Mercado Livre não informa mais visitas e avaliações. As avaliações obtidas da Joom Pulse mantêm essa fonte identificada.

Quando o Mercado Livre não informa um dado, o painel mostra isso. Dado ausente, antigo ou incompleto nunca vira zero nem aprovação de compra. Confira a fonte, a data e quantos anúncios foram medidos; com demanda pendente, valide o interesse pelo produto antes de comprar. Margem boa e fornecedor correto não comprovam demanda.

Para procurar por foto, conecte a Joom Pulse pela aba Conexões. Uma falha de acesso às visitas não significa que essa sessão caiu.


## Reiniciar o painel desta pasta

Use este procedimento quando a pessoa pedir o reinício ou seguir o aviso de
que ninguém executou o pedido. Trabalhe na raiz de execução: no pacote Windows,
`%APPDATA%/IAnalytic`; na cópia de código, a pasta em que o programa foi iniciado.

1. Informe que uma tarefa em andamento será interrompida e pode deixar dados
   parciais. Confira a porta em `PORTA` (padrão 8777).
2. Rode `node scripts/subir-painel.js --so-ver`. Só prossiga se ele identificar
   o painel **desta pasta**. Se a porta estiver livre e o painel fora do ar,
   pule para a etapa 5. Se for de outra pasta ou outro programa, não o encerre.
3. Faça `GET /` nessa porta local e leia `X-IAnalytic-Pid` e `X-IAnalytic-Pasta`.
   Compare a pasta com `require('./nucleo/painel-na-porta.js').identidadeDaPasta(process.cwd())`.
   O PID precisa ser um inteiro positivo. Reconfira os mesmos cabeçalhos imediatamente
   antes de encerrar: eles precisam continuar iguais.
4. Somente após essa confirmação, encerre **aquele PID** com SIGTERM pelo Node
   (`process.kill(pid, 'SIGTERM')`). Nunca encerre todos os processos Node,
   navegadores ou um PID escolhido só pelo nome/porta.
5. Espere a porta ficar livre. Suba `node abrir-painel.js --sem-navegador` em
   segundo plano (no Windows, processo sem janela). Aguarde a identificação da
   mesma pasta e confira em `GET /api/tarefa` que `vigia.dePe` é verdadeiro.
   Se outro programa tomar a porta durante o reinício, pare e informe o conflito.

O agente executa essas etapas; a pessoa não precisa copiar comandos nem encerrar
processos manualmente.
