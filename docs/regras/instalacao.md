# Instalação e conexões

> Referência do [CLAUDE.md](../../CLAUDE.md). O que precisa estar ligado
> para o painel responder com número de verdade.

O Joom Pulse depende de uma assinatura ativa da **Joom Pulse** e de acesso à
**JoomPro**. Assine pelos links que o painel oferece — é o que mantém este
framework de pé e o que garante que sua conta fique vinculada ao parceiro que te
atendeu.

Na máquina: Node.js 18+, um Chromium (`npx playwright install chromium`), o MCP
JoomPulse autorizado no seu Claude Code, e a sessão da JoomPro conectada uma vez
(`node scripts/conectar-joompro.js --login`). O agente conduz cada passo — peça
"conferir instalação" e ele checa o que falta.

A sessão da JoomPro mora num perfil de navegador do próprio projeto,
`_browser_profile/` (fora do git). É perfil dedicado de propósito: o Chrome
pessoal mantém o banco de cookies com lock exclusivo enquanto está aberto —
nenhum modo de compartilhamento o abre, e o `esentutl` também não —, então ler
dele exigiria fechar o navegador. O perfil do projeto nunca fica aberto e é
lido sempre. Quando a sessão cair, `node scripts/conectar-joompro.js` a renova
sem novo login; se ela tiver expirado de vez, `--login` de novo.

**A conta do Mercado Livre é obrigatória desde a v1.1.0**
(`node scripts/conectar-ml.js`). Ela acrescenta a DEMANDA — visitas e avaliações
por anúncio, da API oficial — e é ela que liga o corte por visitas/dia.

Até a v1.1.0 ela era opcional, e o texto acima dizia isso: o painel rodava sem
ela, sem aplicar o corte por visitas, avisando na tela em vez de fingir que
mediu. O portão de conexões mudou a regra — hoje o formulário de busca fica
escondido enquanto qualquer uma das três conexões estiver fora, então não há
mais o caminho de "buscar sem demanda".

Há dois jeitos de conectar, e o script escolhe sozinho:

**Um clique** (`--simples`), quando `nucleo/parceria.json` → `redirect.base` está
preenchido. Você autoriza no navegador e acabou. O `client_secret` e o
`refresh_token` ficam no nosso servidor — a sua máquina guarda só o token de
acesso, que dura 6 horas e se renova sozinho.

**Manual**, quando não está. Aí o app do Mercado Livre é seu: o ML exige o
`client_secret` na troca do código por token (inclusive com PKCE), e um app nosso
embutido no código distribuiria esse segredo para todo mundo que baixasse o
projeto. Dá mais trabalho — criar o app, cadastrar uma URL HTTPS, colar o retorno
— mas a chave é sua e não passa por ninguém.

Nos dois casos a **sua senha nunca passa por nós**: quem autentica é o Mercado
Livre, na tela dele. O que fica aqui vai para `dados/ml-conta.json`, que o git
ignora e o servidor local recusa servir por HTTP.

---
