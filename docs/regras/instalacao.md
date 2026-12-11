# Instalação e conexões

> Referência do [AGENTS.md](../../AGENTS.md). O que precisa estar ligado
> para o painel responder com número de verdade.

O IAnalytic depende de uma assinatura ativa da **Joom Pulse** e de acesso à
**JoomPro**. Assine pelos links que o painel oferece — é o que mantém este
framework de pé e o que garante que sua conta fique vinculada ao parceiro que te
atendeu.

Na máquina: Node.js 18+, um Chromium (`npx playwright install chromium`), e as
sessões da JoomPro e da Joom Pulse conectadas uma vez
(`node scripts/conectar-joompro.js --login` e
`node scripts/conectar-joompulse.js --login`, na mesma janela). O MCP JoomPulse
no Claude Code não é usado como reserva: os logins pertencem somente ao IAnalytic. O agente conduz cada passo — peça
"conferir instalação" e ele checa o que falta.

A sessão da JoomPro mora num perfil de navegador do próprio projeto,
`_browser_profile/` (fora do git). É perfil dedicado de propósito: o Chrome
pessoal mantém o banco de cookies com lock exclusivo enquanto está aberto —
nenhum modo de compartilhamento o abre, e o `esentutl` também não —, então ler
dele exigiria fechar o navegador. O perfil do projeto nunca fica aberto e é
lido sempre. Quando a sessão cair, `node scripts/conectar-joompro.js` a renova
sem novo login; se ela tiver expirado de vez, `--login` de novo.

**A comissão usa a tabela oficial por categoria e tipo, sem login do Mercado Livre.** O Mercado Livre não informa mais visitas e avaliações. Joom Pulse e JoomPro seguem necessárias para
mercado e custo; a falta de visitas aparece como aviso, sem esconder o
formulário. Avaliações Joom Pulse não são apresentadas como API oficial.

---

## Quando a demanda não está disponível

A Joom Pulse informa o mercado e as avaliações; a JoomPro confirma o custo do fornecedor. A comissão vem da tabela oficial por categoria e tipo, sem login do Mercado Livre. O Mercado Livre não informa mais visitas e avaliações. As avaliações obtidas da Joom Pulse mantêm essa fonte identificada.

Quando o Mercado Livre não informa um dado, o painel mostra isso. Dado ausente, antigo ou incompleto nunca vira zero nem aprovação de compra. Confira a fonte, a data e quantos anúncios foram medidos; com demanda pendente, valide o interesse pelo produto antes de comprar. Margem boa e fornecedor correto não comprovam demanda.

Para procurar por foto, conecte a Joom Pulse pela aba Conexões. Uma falha de acesso às visitas não significa que essa sessão caiu.
