# IAnalytic — como usar

Este painel responde uma pergunta: vale a pena importar este produto? Ele pega
um produto que vende no Mercado Livre e compara o preço de venda de lá com o
custo de importar o mesmo item pela JoomPro. O que sobra é a margem.

Joom Pulse e JoomPro são serviços da Joom, de onde saem a demanda e o custo.

Você começa pelos botões do painel. Os logins também começam ali: você digita
seus dados na janela do serviço, nunca no chat. Joom Pulse e JoomPro são
serviços de terceiros, com as regras deles.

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

Quer entender o que acontece por dentro, ou ajustar os cortes da busca?
[LEIA-ME.md](LEIA-ME.md).

---

## 1. Abrir o painel

O **IAnalytic-Setup.exe** está nos arquivos da última versão, na página de downloads. Enquanto o repositório for privado, o download exige acesso a ele.

No Windows, [baixe o instalador](https://github.com/lucassertori/ianalytic/releases/latest)
**IAnalytic-Setup.exe**, abra o arquivo e siga a instalação. Depois, abra o
atalho **IAnalytic** na Área de Trabalho ou no Menu Iniciar. Os programas
necessários para abrir o painel já vêm incluídos.

Se o Windows mostrar que protegeu o computador, confira se o arquivo veio do
link acima. Clique em **Mais informações** e em **Executar assim mesmo**.
Se não houver essa opção, peça ajuda a quem administra o computador.

Mantenha a janela do IAnalytic aberta enquanto usa o painel no navegador.
Se baixou o pacote portátil, extraia e abra **IAnalytic.cmd**. Para Mac/Linux
ou instalação pelo código, veja o [README](../../README.md).

---

## 2. Conferir as conexões

O painel puxa dado de três lugares, e cada um traz uma coisa:

| fonte | o que ela traz |
|---|---|
| JoomPro | o custo de importação |
| Joom Pulse | a demanda do mercado, e a busca por foto |
| Tabela do Mercado Livre | comissão por categoria e tipo, sem login |

Quando falta Joom Pulse ou JoomPro, o painel oferece a ação para conectar.
Na aba **Conexões**, clique em **Entrar na JoomPro** e faça login na janela
que abrir; repita com **Entrar na Joom Pulse**. Se ainda não tem conta Joom Pulse,
use **Criar minha conta Joom Pulse** no painel. Para criar uma conta JoomPro,
use **Criar minha conta JoomPro**, junto da conexão desse serviço. Depois de
entrar nas contas, aguarde a confirmação no painel.
Só abrir o site não conecta sua conta.
O Mercado Livre não pede login.

---

## 3. Comissão pela tabela oficial

A comissão vem da tabela oficial por categoria e tipo, com fonte e data. Não
é preciso conectar a conta do Mercado Livre. Sem categoria confirmada, vale
a comissão padrão da Memória de custos, com aviso. Para anúncios de outros
vendedores, o Mercado Livre não informa mais visitas e avaliações.
Essa tabela cobre parte das categorias; o card diz quando usou o padrão.
Avaliações da busca vêm da Joom Pulse com fonte identificada.

Quem conectou antes pode apagar `dados/ml-conta.json` da pasta de dados do IAnalytic (no instalador Windows, `%APPDATA%/IAnalytic`). Pode também revogar a autorização do aplicativo que usou: IAnalytic no modo padrão, ou seu próprio app no DevCenter. A autorização continua válida até ser revogada. O painel não usa mais essas credenciais e não as apaga automaticamente.

A busca não pede login no Mercado Livre. Consultas públicas indisponíveis aparecem como dado não informado; isso não significa zero.

---

## 4. Buscar um produto

Na primeira vez o painel vem com três produtos inventados, marcados como
"produto de demonstração", só para você ver o formato. A sua primeira busca
apaga todos.

Abra a aba **Buscar**. Se o painel identificar que falta conectar uma das
contas do passo 2, aparece **Conecte antes de procurar**. O formulário continua
visível abaixo do aviso, mas os campos e o botão **Procurar produto** ficam
desabilitados. Se a conferência ainda não terminou ou não conseguiu confirmar
as conexões, o formulário pode ficar liberado; isso não confirma o login.
No formulário, escolha um caminho:

- **Palavra-chave**: digite o nome do produto, por exemplo `tesoura de poda`
- **Foto do Produto**: arraste uma ou mais fotos (JPG, PNG ou WEBP, até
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
| Conexões | estado das duas contas Joom, com a ação oferecida para conectar |
| Memória de custos | quanto sai de cada venda: imposto, comissão, frete, peso |
| Regras da busca | o que você aceita: margem mínima e quantos fornecedores por card |

Vale conhecer uma opção de **Regras da busca**: a *Conferência por foto (Refino de visão)*. Ligada, ela
compara a foto do anúncio com a de cada candidato da JoomPro e confirma se é o
mesmo modelo, não só a mesma categoria. É o que separa margem real de margem
falsa — e vem **ligado**. O tempo varia conforme a quantidade de produtos e fornecedores e a disponibilidade do Claude. Consome
o uso pago da conta do Claude (assinatura ou créditos de API). Precisa do Claude Code
instalado e com sua conta conectada neste computador.

---

## O que precisa ter na máquina

- No Windows, o instalador já inclui os programas para abrir o painel.
  Pelo código (inclusive Mac/Linux), é necessário **Node.js** 18 ou mais novo.
- Uma **conta na Joom Pulse** ativa. O botão "Criar minha conta Joom Pulse", no
  topo do painel, leva para o lugar certo. O painel é gratuito; a conta é um
  serviço da Joom e segue as regras dela.
- A sessão da **Joom Pulse** conectada, pela ação do passo 2. É por ela que
  chega a demanda do Mercado Livre, e é ela que responde à busca por foto.
  Quando cair, use a ação de conexão do painel.
- A sessão da **JoomPro** conectada, pela ação do passo 2.

Qualquer dúvida, pergunte ao agente.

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
