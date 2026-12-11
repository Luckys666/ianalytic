# Onde cada arquivo mora — e por quê

> Referência do [AGENTS.md](../../AGENTS.md). Consulte **antes** de criar
> arquivo novo. A pergunta não é "onde fica bom?", é "quem é o dono disto?".

## O método — a primeira resposta "sim" decide

| Pergunta | Sim → | Por quê |
|---|---|---|
| Algum script **gera** este arquivo? | `dados/` | `dados/` é ignorado por inteiro. Arquivo gerado fora dele acaba commitado. |
| Guarda **sessão logada** ou token? | `scripts/sessao*.json` ou `_browser_profile/` | É credencial. Já ignorado; nunca por HTTP, nunca no chat. |
| Monta URL Joom, faz a conta ou define parceria? | `nucleo/links.js`, `nucleo/calculo-ml.js`, `nucleo/parceria.json` | Zona travada — só estes três: erro aqui sai com a nossa marca. |
| É peça que mais de um script, ou o painel, usa — e não um passo que se roda? | `nucleo/` | Contrato num lugar só (trava, tarefas, regras, pedido…). Fora daqueles três arquivos, o `nucleo/` NÃO é travado. |
| O cliente vai querer ajustar o valor? | `config/` | Precisa sobreviver a uma atualização do framework. |
| É passo da esteira (roda por linha de comando)? | `scripts/` | Um passo por arquivo. |
| Ensina um agente a operar o projeto? | `.claude/skills/<nome>/SKILL.md` | Carregado sob demanda, não a cada sessão. |
| É explicação para o cliente? | `docs/cliente/` | Vai distribuído. |
| É regra que o AGENTS.md referencia? | `docs/regras/` | Mantém o manual curto (ver "Por que referência", abaixo). |
| O navegador carrega direto? | raiz | `index.html`, `app.js`, `styles.css`, `data.js`. |

## O mapa

```
AGENTS.md  README.md  LICENSE      o manual, o convite, a licença
CLAUDE.md                          só `@AGENTS.md`: o Claude Code lê o manual por ele
index.html  app.js  styles.css     painel (o navegador lê da raiz)
data.js                            payload do painel — GERADO, versionado vazio
server.js                          HTTP, stdlib pura

nucleo/     peças compartilhadas   trava · tarefas · regras · pedido · banco · visao · …
            └ ZONA TRAVADA         só calculo-ml.js · links.js · parceria.json
config/     ZONA LIVRE             custos · pesos · pre-analise · regras
scripts/    a esteira              um passo por arquivo
dados/      TUDO que é gerado      ignorado inteiro pelo git
docs/       cliente/ · time/ · time/regras/
.claude/    skills do projeto      versionado: é conhecimento, não configuração
_browser_profile/                  perfil com a sessão da JoomPro — NUNCA versionado
assets/     three.js e logos (locais)
```

## As três exceções, e o motivo de cada uma

**`data.js` é gerado e mora na raiz.** Quem o consome é o navegador, não a
esteira. Vai versionado **vazio** para o painel não quebrar no primeiro acesso,
antes da primeira busca.

**`.claude/` entra no git; `_browser_profile/` não.** Skill é conhecimento do
projeto e serve a todo mundo que clonar. Perfil de navegador é a sua sessão
logada — é credencial, e credencial não se distribui.

**Nada em `config/` é versionado como o arquivo de quem opera — só o padrão
dele.** `config/regras.json`, `config/custos.json` e `config/pesos.json` o
painel escreve (pela aba Regras, pela Memória de custos e pelo seletor de peso
do card); `config/pre-analise.json` o cliente ajusta à mão. Os quatro são
ajustados por quem opera, e por isso NÃO são versionados. O que fica no git é o
`.padrao.json` de cada um, o padrão do framework — mesmo par que `data.js`
(ignorado) e `data.demo.js` (versionado). O arquivo de quem opera nasce do
padrão quando o painel sobe, e o caminho de todos é montado num lugar só: o
`nucleo/config.js`.

Desde 17/10/2026, `config/comissoes-ml.json` segue o mesmo par: a referência
oficial distribuída é `config/comissoes-ml.padrao.json`, e a atualização local
fica fora do git. Só a opção explícita `--padrao` do atualizador altera a
referência para quem mantém o projeto.

A regra é a mesma dos dois casos: **arquivo que a máquina de quem opera escreve
não entra no git.** Quando `config/regras.json` era versionado, o preço
apareceu — em 12/08/2026 o `minVisitasDia` foi baixado de 10 para 5 pela aba
Regras de UMA máquina, o arquivo pegou carona num commit, e aquele corte virou
o corte de todo mundo que baixou v1.0.0, v1.1.0 e v1.1.1. Ninguém percebeu
porque o código seguiu dizendo 10: quem lia concluía 300 visitas/30d, quem
instalava recebia 150. `scripts/testar-regras.js` agora reprova se o último
recurso do código discordar do arquivo de padrão.

O conserto ficou no `regras.json` e não chegou aos irmãos: até 01/10/2026 o
`custos.json` e o `pesos.json` seguiram versionados, e quem descompactava a
release nova por cima perdia o imposto e os pesos que tinha informado — a
margem seguinte saía com o imposto de fábrica, sem erro nenhum. E o
`pre-analise.json` ficou mais um pouco como exceção, com a mesma perda: o
limiar do Pulse Index ajustado à mão voltava ao de fábrica na release seguinte.
Por isso `scripts/testar-distribuicao.js` confere a classe, e não os casos —
todo arquivo versionado em `config/` é um `.padrao.json`, sem exceção —, e
`scripts/testar-config.js` reprova quem montar caminho de `config/` por fora
do `nucleo/config.js`.

## Dentro de `dados/` também há ordem

```
dados/pedidos/<id>/     o que o painel pediu — pedido.json, progresso.json, estado.json
dados/pedidos/ULTIMO.json   qual pedido está ativo AGORA (várias etapas leem isto)
dados/fila/             o que a esteira vai processar — jobs, escolhas, fichas
dados/resultados/       um JSON por produto, com os candidatos
dados/calculado/        a conta pronta
dados/base/             a base do cliente (JSONL append-only) + snapshots/
dados/pre-analise/      o Pulse Index
dados/custo-ia/         uma linha por chamada de IA (etapa, produto, tokens, US$), um arquivo por busca
```

`ULTIMO.json` é o contrato entre o painel e a esteira: **quem grava estado ou
data.js carimba com o pedido daí**, nunca com o que veio junto dos dados. Ignorar
isso já fez o painel esconder 24 cards prontos, achando que eram de outra busca.

## Instalações descartáveis dos testes

Os testes de banco, configuração inválida e falha de fornecedor usam
`dados/testes/<tipo>/<data>/` por padrão. Desde 26/10/2026, `JOOM_TESTES_DIR`
permite escolher outra base quando a máquina impõe regras locais de limpeza.
Cada teste valida o caminho da própria instalação antes de removê-la.

Evidências da tela só são
gravadas quando o comando recebe `--evidencias`.

## Por que referência, e não tudo no AGENTS.md

O `AGENTS.md` é lido inteiro em toda sessão de agente (o Claude Code chega a
ele pelo `@AGENTS.md` do `CLAUDE.md`). Cada linha nele custa
contexto que faltará para o trabalho de verdade. Então ele guarda **a decisão e
o ponteiro**; o desenvolvimento vive aqui, e é lido só por quem precisa.

Regra prática: se a seção passou de ~30 linhas e não é consultada toda sessão,
ela vira arquivo em `docs/regras/` e o manual fica com o resumo de três
linhas mais o link.
