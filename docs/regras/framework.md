# Regra Zero — isto é um framework, não a sua máquina

> Referência do [AGENTS.md](../../AGENTS.md). Leia antes de dar qualquer
> tarefa por concluída.

Este projeto é distribuído: outras pessoas, em outros computadores, com outras
contas, vão instalar e rodar tudo. **Uma solução que só funciona aqui não é uma
solução — é uma dívida.** Antes de dar qualquer coisa por pronta, ela precisa
passar nesta régua:

1. **Nada de caminho, perfil ou pasta que "existe na minha máquina".**
   Se o código aponta para um lugar específico, ele resolve esse lugar por uma
   ordem de tentativas e explica o que fazer quando não acha. O caso que originou
   esta regra: o `extrair-sessao.js` procurava a sessão só em
   `%LOCALAPPDATA%\ms-playwright-mcp`, pasta que só existe em quem já usou aquele
   MCP. Em 11/08/2026 isso parou uma busca inteira, com o navegador logado na
   JoomPro na aba ao lado. Hoje quem decide é o `nucleo/perfil.js`, e o padrão
   (`_browser_profile/`) nasce com o projeto.

2. **Resolveu à mão? Não terminou.** Toda vez que um agente destravar algo
   clicando, colando ou executando passo a passo, isso vira script — ou vira
   comando único documentado aqui — ANTES de a tarefa ser dada como concluída.
   O próximo que passar não vai ter a conversa do chat, só o repositório.

3. **Pré-requisito não é aviso, é comando.** Toda dependência tem um comando que
   a verifica e um que a instala. "Precisa da sessão da JoomPro" não vale;
   `node scripts/conectar-joompro.js --ver` vale.

4. **Mensagem de erro diz o que fazer.** Sem exceção. Um erro que só descreve o
   sintoma ("sessão não extraída") obriga a pessoa a abrir o código. O erro certo
   entrega a próxima linha de comando.

5. **Registre o que NÃO funcionou.** Quando você descartar um caminho, deixe
   escrito onde a decisão vive (comentário no arquivo ou commit) o que foi testado
   e por que caiu. Sem isso o próximo do time refaz a mesma investigação — e ela
   costuma custar horas.

6. **Menos IA, mais script.** Chamada de modelo é lenta, cara e varia entre
   execuções; script roda igual em toda máquina e é auditável. Use IA para o que
   exige julgamento (a foto é o mesmo produto?) e script para o resto (filtrar
   por material, faixa de preço, lote mínimo). Se um filtro determinístico
   elimina o candidato antes, ele não deve chegar ao modelo.

7. **Teste como quem instala.** A pergunta não é "funciona?", é "funciona num
   clone novo, em outra máquina, sem os arquivos que eu já tenho?". Na dúvida:
   `git status --short` precisa estar limpo e a instalação do zero (abaixo) tem
   de completar.

8. **Na tela, tarefa é BOTÃO — nunca um comando para copiar.** Quem usa o
   painel não abre terminal, e não tem por que abrir. Toda ação que o painel
   sabe explicar, ele tem de saber executar: o botão dispara, a tela mostra o
   andamento e o resultado aparece ali mesmo.

   Uma caixa com `node scripts/…` para a pessoa copiar é o trabalho entregue
   pela metade — e é exatamente o que fazia o painel parecer travado quando
   clicar em *Procurar produto* não produzia nada na tela.

   **Isto não contradiz as regras 3 e 4.** No TERMINAL, erro e pré-requisito
   continuam entregando a próxima linha de comando: quem lê ali já está num
   terminal. Na TELA, a mesma coisa vira botão. O destinatário é outro.

   Como se faz, sem derrubar a fronteira do servidor:

   | quem | faz |
   |---|---|
   | painel | `POST /api/tarefa {id}` — um id da lista fechada |
   | `server.js` | grava o pedido e inicia o vigia, que executa somente a lista fechada de tarefas |
   | `scripts/vigia.js` | lê o pedido, executa, escreve o andamento |
   | painel | `GET /api/tarefa` — mostra andamento, erro e as últimas linhas |

   A lista de tarefas mora em `nucleo/tarefas.js` e é **fechada**: o que chega
   pela rede é um `id`, nunca um comando nem um argumento. Uma rota que
   recebesse "o que rodar" seria execução remota de código na máquina de quem
   usa o painel — mesmo escutando só em `127.0.0.1`.

   E o botão precisa dizer o preço ANTES: a comparação de fotos gasta crédito
   de IA; o tempo varia conforme a quantidade de produtos e fornecedores e a disponibilidade do Claude. Executar sozinho não é executar às
   escondidas.

   **Tarefa que mexe em estado global precisa saber recusar a segunda.** A
   busca escreve na fila, no pedido ativo e no `data.js`: dois cliques
   publicam produtos de uma busca com os custos de outra, sem erro nenhum na
   tela. Por isso `usaAEsteira` na tabela de `nucleo/tarefas.js` — a rota e o
   vigia consultam `nucleo/trava.js` antes de começar, e a recusa chega à tela
   com o motivo e há quanto tempo ("já existe uma busca em andamento (esteira,
   há 3 min)"). Botão que recusa em silêncio não é melhor que o comando que
   não produzia nada.

   **O que continua sendo comando na tela — e não é dívida:** tarefa que só
   termina com alguém digitando no terminal. Tarefas interativas não entram no catálogo.
   Quando falta concluir a instalação, a tela orienta a fechar a janela que
   executa o painel e reabrir pelo atalho, que prepara a instalação antes de
   subir o servidor. Se o agente iniciou o painel, ele precisa concluir a
   instalação e reiniciar o painel desta pasta. Fechar só a aba não encerra o
   servidor; abrir o atalho com ele ainda no ar apenas reabre a mesma tela.
   Num clone sem `node_modules`, um botão de tarefa falharia no primeiro `require`.
   `scripts/testar-tarefas.js` prova o detector com uma fixture interativa e
   confere os scripts alcançados pelas tarefas. O `scripts/testar-comando-da-tela.js`
   reprova ofertas de comando que já têm tarefa disponível.

   **O contrário também vale: o que não pode ser botão precisa DIZER que não
   pode.** Um cartão que só manda ao terminal, calado, parece o cartão que
   ninguém teve tempo de terminar — e a próxima mão o "conserta" com um botão
   que trava esperando teclado. Por isso o servidor manda junto o motivo
   (`porqueNaoBotao`), e a tela o mostra embaixo do comando.

   **Cuidado com a tela que se repinta.** O painel redesenha o andamento de 2
   em 2 segundos. Com um `<code>` para copiar isso não custava nada; com um
   BOTÃO custa tudo — o elemento morre e renasce embaixo do cursor, levando
   junto o listener, o rótulo "Iniciando…" e o recado do vigia, e quem clicou
   vê a tela voltar ao estado anterior meio segundo depois. Reescreva só
   quando o texto mudar de verdade.

   E declare a função do botão no corpo da função, nunca dentro de um `if`:
   declarada num bloco, ela só existe quando AQUELE bloco roda. Foi assim que
   o primeiro botão da busca nasceu quebrado, com `idDaBusca is not defined` e
   nada na tela — o defeito exato que esta regra existe para matar, dentro da
   própria correção dela.

### Instalação do zero — o roteiro que precisa continuar valendo

Após a publicação da versão com instalador e a disponibilização do arquivo na página de downloads, no Windows o usuário baixa **IAnalytic-Setup.exe**,
segue a instalação e abre o atalho **IAnalytic**. Na aba **Conexões**, entra
nas contas JoomPro e Joom Pulse; depois usa o formulário da aba **Buscar**.
A conferência por foto exige Claude Code instalado e logado. Sem ele, não há
aprovação das fotos: com a exigência padrão, produtos sem confirmação ficam fora.

Para instalação pelo código:

```bash
git clone <repo> && cd <repo>
npm install                                  # playwright-core
npx playwright install chromium              # o binário do navegador
node scripts/conectar-joompro.js --login     # login na JoomPro (uma vez)
node scripts/conectar-joompulse.js --login   # login na Joom Pulse (mesma janela)
node server.js                               # painel em :8777
node scripts/buscar.js "fone bluetooth"      # a primeira busca, ponta a ponta
```

Mudou algo que afeta esses passos? Atualize este bloco no mesmo commit.

### Onde a IA entra — e onde não entra

O caminho da busca é script do começo ao fim: `buscar.js` consulta o cubo do
Mercado Livre na Joom Pulse — somente pela sessão criada pelo IAnalytic —
sem agente no meio, monta a fila, e a esteira faz coleta, conta e painel. **Nenhum passo desse caminho depende de um modelo.**

Antes não era assim: o lado da venda era transcrito à mão por um agente a cada
busca — 10-15k tokens, resultado diferente a cada execução e, quando ninguém
fazia o passo, a esteira rodava em cima da fila anterior sem avisar. Foi assim
que em 11/08 um pedido de "berloque de avião" publicou 24 produtos de
"semi joias".

Sobram para a IA duas perguntas, as que não têm regra, e as duas moram no
`conferir-candidatos.js`:

1. **esta foto é o mesmo produto daquela?** — com imagem, para cada candidato
   que as peneiras deixaram passar;
2. **qual opção de compra deste fornecedor é o produto?** — só texto, e só para
   os fornecedores que a foto aprovou (desde 11/11/2026). O fornecedor vende na
   mesma página o produto, o refil e a luva, com nomes em inglês ou traduzidos
   do chinês; escolher só pelo preço pôs o custo de uma esponja avulsa
   (R$ 18,33) num aparelho de R$ 106. Uma lista de palavras ("pad", "head",
   "refil"…) não fecha, por isso é leitura de modelo. O que vem DEPOIS da
   resposta é script: escolher a mais barata entre as confirmadas, tirar da
   conta quem não tem nenhuma, contar (`nucleo/variante.js`).

O modelo só deve ser
chamado para o que o script não conseguiu eliminar antes — material, faixa de
preço, lote mínimo e tipo de produto se resolvem com comparação, não com
julgamento. Todo filtro determinístico que você conseguir pôr ANTES dele é
tempo, dinheiro e variação que somem.

---
