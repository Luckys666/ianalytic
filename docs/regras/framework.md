# Regra Zero — isto é um framework, não a sua máquina

> Referência do [CLAUDE.md](../../CLAUDE.md). Leia antes de dar qualquer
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

### Instalação do zero — o roteiro que precisa continuar valendo

```bash
git clone <repo> && cd <repo>
npm install                                  # playwright-core
npx playwright install chromium              # o binário do navegador
node scripts/conectar-joompro.js --login     # login na JoomPro (uma vez)
node scripts/conectar-ml.js --simples        # opcional: demanda do ML
node server.js                               # painel em :8777
node scripts/buscar.js "fone bluetooth"      # a primeira busca, ponta a ponta
```

Mudou algo que afeta esses passos? Atualize este bloco no mesmo commit.

### Onde a IA entra — e onde não entra

O caminho da busca é script do começo ao fim: `buscar.js` consulta o cubo do
Mercado Livre pelo MCP (sem agente no meio), monta a fila, e a esteira faz
coleta, conta e painel. **Nenhum passo desse caminho depende de um modelo.**

Antes não era assim: o lado da venda era transcrito à mão por um agente a cada
busca — 10-15k tokens, resultado diferente a cada execução e, quando ninguém
fazia o passo, a esteira rodava em cima da fila anterior sem avisar. Foi assim
que em 11/08 um pedido de "berloque de avião" publicou 24 produtos de
"semi joias".

Sobra para a IA exatamente uma pergunta, a que não tem regra: **esta foto é o
mesmo produto daquela?** É o `conferir-candidatos.js`, e ele só deve ser
chamado para o que o script não conseguiu eliminar antes — material, faixa de
preço, lote mínimo e tipo de produto se resolvem com comparação, não com
julgamento. Todo filtro determinístico que você conseguir pôr ANTES dele é
tempo, dinheiro e variação que somem.

---
