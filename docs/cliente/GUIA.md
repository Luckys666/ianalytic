# Joom Pulse — como usar

Este painel responde uma pergunta: vale a pena importar este produto? Ele pega
um produto que vende no Mercado Livre e compara o preço de venda de lá com o
custo de importar o mesmo item pela JoomPro. O que sobra é a margem.

Na tela ele se chama IAnalytic. Joom Pulse e JoomPro são os serviços da Joom de
onde saem a demanda e o custo.

Você decide tudo clicando no painel. Os poucos passos que precisam de terminal
— conectar as contas e disparar a busca — o agente Claude desta pasta roda por
você: fale com ele em português normal. Os comandos estão aqui para quem
preferir digitar.

Quer entender o que acontece por dentro, ou ajustar os cortes da busca?
[LEIA-ME.md](LEIA-ME.md).

---

## 1. Subir o painel

Abra o agente Claude nesta pasta e peça para ele subir o painel. Ou digite você
mesmo:

```bash
node server.js
```

O painel abre em **http://localhost:8777** e fica no ar até você fechar.

---

## 2. Conferir as conexões

O painel puxa dado de três lugares, e cada um traz uma coisa:

| conexão | o que ela traz |
|---|---|
| JoomPro | o custo de importação |
| Joom Pulse | a demanda do mercado |
| Mercado Livre | as visitas de cada anúncio |

Enquanto faltar alguma, o formulário de busca nem aparece: no lugar dele fica
um aviso dizendo qual caiu, o que você perde sem ela e o comando que resolve.
Foi feito assim de propósito, porque buscar com uma conexão fora gasta o seu
tempo e devolve uma resposta pela metade.

A que quase sempre precisa de você é a JoomPro, porque o login é da sua conta:

```bash
node scripts/conectar-joompro.js --login
```

Isso abre uma janela do navegador para você entrar. Depois, clique em **Já
conectei — conferir** no painel. A aba **Conexões** mostra o estado das três a
qualquer momento.

---

## 3. Ligar a sua conta do Mercado Livre

É uma das três conexões do passo 2, e é ela que traz a demanda real: quantas
visitas cada anúncio recebe e como ele está avaliado, direto da API oficial do
Mercado Livre. Com ela o painel deixa de fora produto que ninguém procura.

Peça ao agente para conectar a sua conta, ou rode:

```bash
node scripts/conectar-ml.js
```

O comando abre a autorização do Mercado Livre no seu navegador. Você entra na
sua conta e autoriza — a sua senha não passa por aqui em momento nenhum. No fim,
a chave de acesso fica em `dados/ml-conta.json`, na sua máquina: o git a ignora
e o painel se recusa a servi-la pela porta 8777. O segredo da aplicação usada na
autorização não vem junto, e nem precisa.

```bash
node scripts/conectar-ml.js --status   # ver se está conectada
node scripts/conectar-ml.js --sair     # desconectar e apagar a chave daqui
```

---

## 4. Buscar um produto

Na primeira vez o painel vem com três produtos inventados, marcados como
"produto de demonstração", só para você ver o formato. A sua primeira busca
apaga todos.

No formulário, escolha um caminho:

- **Por nome**: digite o produto, por exemplo `tesoura de poda`
- **Por foto**: arraste uma ou mais fotos do produto (JPG, PNG ou WEBP, até
  8 MB cada)

Clique em **Procurar produto**.

---

## 5. Começar a busca

Clicar em Procurar produto **registra** o pedido. Quem sai atrás dos dados é a
busca, que roda à parte e leva minutos — peça ao agente para rodá-la, ou digite:

```bash
node scripts/buscar.js      # usa o pedido que você acabou de fazer no painel
node scripts/modo-foto.js   # quando o pedido foi por foto
```

Se a barra de andamento ficar parada, é isso: o painel avisa na tela que o
pedido está guardado e a busca ainda não começou. Enquanto ela roda, a barra
anda sozinha — não precisa pedir de novo.

Só uma busca por vez. Se você tentar começar outra com uma em andamento, o
programa recusa e diz há quanto tempo a atual está no ar.

---

## 6. O que acontece enquanto você espera

1. O painel procura o produto no Mercado Livre e vê quem vende, por quanto e
   com quanta procura.
2. Corta o que não é o mesmo produto.
3. Procura o custo de importação na JoomPro pela foto.
4. Os cards aparecem sozinhos no fim, com preço de venda, custo, margem e os
   fornecedores.

Na cena 3D, um boneco cai do teto e senta a cada etapa que começa, e ganha um
sinal de concluído quando ela acaba. É por ali que dá para acompanhar o
andamento sem olhar terminal.

Se aparecer **"Nenhum produto foi encontrado"**, não é defeito. O painel só
mostra o que ele conseguiu confirmar, e prefere ficar calado a chutar um
fornecedor errado.

---

## 7. As abas do painel

| aba | para quê |
|---|---|
| Buscar | o formulário, o andamento e os cards do resultado |
| Pesquisa | o mercado antes do custo — quanta procura existe naquele nicho |
| Histórico | o que já rodou, busca por busca |
| Conexões | se o dado está chegando, e o comando que resolve o que caiu |
| Memória de custos | quanto sai de cada venda: imposto, comissão, frete, peso |
| Regras da busca | o que você aceita: margem mínima, demanda mínima, quantos fornecedores por card |

Vale conhecer uma opção de **Regras da busca**: o *refino de visão*. Ligado, ele
compara a foto do anúncio com a de cada candidato da JoomPro e confirma se é o
mesmo modelo, não só a mesma categoria. É o que separa margem real de margem
falsa — e vem **desligado**, porque acrescenta uns 3,5 minutos à busca e consome
créditos da sua conta de IA.

---

## O que precisa ter na máquina

- **Node.js** 18 ou mais novo.
- Uma **conta na Joom Pulse** ativa. O botão "Criar minha conta Joom Pulse", no
  topo do painel, leva para o lugar certo. O painel é gratuito; a conta é um
  serviço da Joom e segue as regras dela.
- O **agente Claude** com o `joompulse` autorizado. O MCP é a ponte que dá
  acesso à Joom Pulse, e é por ela que chega a consulta ao Mercado Livre. Basta
  autorizar uma vez no Claude Code desta máquina; depois disso a busca usa essa
  autorização sozinha, sem passar por conversa. Quando o acesso expira, as
  ferramentas do `joompulse` somem da sessão — use o MCP uma vez e ele renova.
- A sessão da **JoomPro** conectada, pelo comando do passo 2.
- A sua **conta do Mercado Livre** conectada, pelo comando do passo 3.

Qualquer dúvida, pergunte ao agente.
