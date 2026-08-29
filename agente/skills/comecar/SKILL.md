---
name: comecar
description: Use na primeira vez que alguém abrir esta pasta, e sempre que pedirem para instalar, configurar, preparar, "me ajuda a começar", "não sei por onde começar", "isso aqui funciona como?" — instala o que falta, liga as três conexões e deixa o painel aberto na tela.
---

# Começar do zero

Quem está do outro lado pode nunca ter aberto um terminal. **Faça, não ensine:**
rode os comandos você mesmo e conte o que aconteceu em uma linha. Só peça
alguma coisa quando ela for mesmo impossível de fazer no lugar da pessoa — que
aqui são exatamente dois momentos: o login da JoomPro e o do Mercado Livre, que
são contas dela.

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

## 3. Conferir as três conexões

O painel só busca com as três ligadas. Pergunte a ele mesmo:

```bash
curl -s http://localhost:8777/api/conexoes
```

A resposta traz `mercadoLivre`, `joomPulse` e `joomPro`, cada uma com `ligado`,
um `detalhe` e, quando falta algo, o `comando` que resolve. Trate as que
estiverem desligadas, nesta ordem — a lista abaixo diz quem pode fazer o quê:

| conexão | quem resolve | como |
|---|---|---|
| **Joom Pulse** | você, o agente | use a ferramenta MCP `joompulse` uma vez nesta conversa; a autorização fica guardada na máquina e a busca passa a usá-la sozinha |
| **JoomPro** | a pessoa | rode `node scripts/conectar-joompro.js --login`: abre uma janela do navegador para ela entrar na conta dela. Avise antes que a janela vai abrir |
| **Mercado Livre** | a pessoa | rode `node scripts/conectar-ml.js` e peça para ela autorizar na tela que abrir |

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
