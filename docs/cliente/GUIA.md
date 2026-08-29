# IAnalytic — como usar

Este painel responde uma pergunta: vale a pena importar este produto? Ele pega
um produto que vende no Mercado Livre e compara o preço de venda de lá com o
custo de importar o mesmo item pela JoomPro. O que sobra é a margem.

Joom Pulse e JoomPro são serviços da Joom, de onde saem a demanda e o custo.

Você decide tudo clicando no painel, e isso inclui começar a busca. O que ainda
precisa de terminal são os logins das suas contas — e o agente Claude desta
pasta roda por você: fale com ele em português normal. Os comandos estão aqui
para quem preferir digitar.

Quer entender o que acontece por dentro, ou ajustar os cortes da busca?
[LEIA-ME.md](LEIA-ME.md).

---

## 1. Subir o painel

Clique duas vezes em **`IAnalytic.cmd`** (Windows) ou **`IAnalytic.command`**
(Mac e Linux). Na primeira vez ele instala o que falta; depois só abre. Ou peça
ao agente Claude desta pasta. Se preferir digitar, é a mesma coisa:

```bash
node abrir-painel.js
```

O painel abre em **http://localhost:8777** e fica no ar enquanto essa janela
estiver aberta.

Vale abrir por um desses caminhos, e não só pelo `server.js`: junto com o painel
sobe o processo que executa o que os botões pedem. Sem ele, clicar em Procurar
produto grava o pedido e ninguém sai atrás dos dados.

---

## 2. Conferir as conexões

O painel puxa dado de três lugares, e cada um traz uma coisa:

| conexão | o que ela traz |
|---|---|
| JoomPro | o custo de importação |
| Joom Pulse | a demanda do mercado, e a busca por foto |
| Mercado Livre | as visitas de cada anúncio |

Enquanto faltar alguma, o formulário de busca nem aparece: no lugar dele fica
um aviso dizendo qual caiu, o que você perde sem ela e o comando que resolve.
Foi feito assim de propósito, porque buscar com uma conexão fora gasta o seu
tempo e devolve uma resposta pela metade.

Duas delas são login seu — as duas contas da Joom:

```bash
node scripts/conectar-joompro.js --login
node scripts/conectar-joompulse.js --login
```

Cada comando abre uma janela do navegador para você entrar. É a mesma janela nas
duas vezes: quem já entrou numa das contas não entra de novo. Depois, clique em
**Já conectei — conferir** no painel.

A aba **Conexões** mostra o estado das três a qualquer momento, com o comando
que resolve a que estiver faltando.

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

São dois caminhos diferentes, não um complemento do outro: se você preencher os
dois, vale a palavra-chave.

Clique em **Procurar produto**.

---

## 5. Começar a busca

Esse clique já começa a busca. O painel registra o pedido e manda executá-lo na
mesma hora: a barra de andamento anda sozinha e os cards aparecem no fim. Não
precisa pedir de novo, nem abrir terminal.

Só uma busca por vez. Se você tentar começar outra com uma em andamento, o
painel recusa e diz há quanto tempo a atual está no ar.

Se depois de uns quarenta segundos a barra não sair do lugar, o painel avisa na
tela que o pedido ficou guardado e ninguém pegou — é o que acontece quando o
painel subiu sem o processo que executa as tarefas. No aviso vem um botão
**Iniciar a busca**, e ele resolve. Se o próprio botão responder que ninguém vai
pegar o pedido, feche o painel e abra de novo pelo atalho do passo 1.

Quem preferir digitar:

```bash
node scripts/buscar.js      # usa o pedido que você acabou de fazer no painel
node scripts/modo-foto.js   # quando o pedido foi por foto
```

---

## 6. O que acontece enquanto você espera

1. O painel procura o produto no Mercado Livre e vê quem vende, por quanto e
   com quanta procura.
2. Corta o que não é o mesmo produto.
3. Procura o custo de importação na JoomPro pela foto — até três fotos do mesmo
   produto, porque cada ângulo devolve um conjunto diferente de fornecedores. É
   o passo mais demorado, e é ele que decide quanto a busca leva.
4. Os cards aparecem sozinhos no fim, com preço de venda, custo, margem e os
   fornecedores.

Na cena 3D, um boneco cai do teto e senta a cada etapa que começa, e ganha um
sinal de concluído quando ela acaba. É por ali que dá para acompanhar o
andamento sem olhar terminal.

Se aparecer **"Nenhum produto foi encontrado"**, não acabou aí. A tela diz
quantos produtos ficaram de fora e por qual corte, e os cortados continuam ali,
atrás de um clique: o link abre a lista com o quanto faltou em cada um. Um
produto que parou em 24% de margem é conversa sobre preço; um que parou em
-300% não é, e sem o número os dois têm a mesma cara.

O que o painel não faz é mostrar como card um fornecedor que ele não conseguiu
confirmar. Ele prefere a lista do que ficou de fora a um palpite que você
levaria para um pedido — e a aba **Regras da busca** é onde se afrouxa o corte
que derrubou a busca.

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
- A sessão da **Joom Pulse** conectada, pelo comando do passo 2. É por ela que
  chega a demanda do Mercado Livre, e é ela que responde à busca por foto.
  Quando cair, o mesmo comando reconecta.
- A sessão da **JoomPro** conectada, pelo comando do passo 2.
- A sua **conta do Mercado Livre** conectada, pelo comando do passo 3.

Qualquer dúvida, pergunte ao agente.
