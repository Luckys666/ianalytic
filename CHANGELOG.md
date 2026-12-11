# Registro de mudanças

O que cada versão muda **para quem usa o painel**. Não é a lista de commits:
defeito que ninguém sentiu e arrumação de código ficam de fora, e o que entra é
escrito do lado de quem abre a tela.

A numeração é `MAIOR.MENOR.CORREÇÃO`. Funcionalidade nova sobe o do meio;
correção sozinha sobe o último; só sobe o primeiro o que obriga quem já usa a
mudar de jeito.

---

## 1.3.0 — 10/12/2026

**A busca que travou não segura mais a seguinte à toa.**

- Quando a conferência das fotos de uma busca já terminou mas a vez continuava presa por ela, **o botão Procurar produto agora confere e libera sozinho**, quando consegue confirmar que ela terminou (com o computador lento, pode levar alguns minutos), em vez de recusar por até 45 minutos.
- A mensagem de busca recusada **não manda mais apagar um arquivo da pasta `dados`**. No terminal e no aviso da tarefa recusada, ela diz em quanto tempo a vez é liberada sozinha, quando consegue ler isso; a recusa logo no clique ainda diz só que há uma busca em andamento. Ainda não há botão para liberar antes.
- A busca ficou mais cuidadosa ao dar a conferência das fotos por terminada: ao fim da busca, só libera a vez com a confirmação de que os programas da conferência fecharam. Se a própria conferência cair no meio do trabalho, a vez ainda é liberada sem essa confirmação. Quando a vez é liberada só pelo prazo, isso fica anotado em `dados/trava-batidas.log`, quando ainda havia programa da busca aberto.

**Busca por foto mais honesta sobre o que conferiu.**

- O card de uma busca por foto mostra **a foto que você enviou**, no topo e ao lado de cada fornecedor, e diz quantos candidatos cada foto trouxe na JoomPro (a sua e as dos anúncios que casaram com ela). Se a consulta com a sua foto falhar ou voltar vazia, o card avisa e diz como refazer — não aparece como "0 candidatos".
- A conferência por foto passou a **ler o nome da opção de compra** de cada fornecedor aprovado. O mesmo fornecedor costuma vender o produto, o refil e os acessórios na mesma página; antes, a opção era escolhida só pelo preço, e uma peça avulsa podia responder pelo custo do produto. Agora a conta usa a opção mais barata entre as confirmadas como o produto. Fornecedor sem nenhuma opção confirmada sai da conta, com o motivo; produto que ficar sem fornecedor por isso entra na contagem "sem opção de compra confirmada como o produto". Essa leitura usa a sua conta do Claude (algumas chamadas de texto por produto, além da comparação das fotos).
- Em buscas conferidas antes desta versão — as que estão no painel e as reabertas pelo Histórico —, o fornecedor com mais de uma opção (ou cuja busca arquivada não guardou quantas eram) passa a mostrar **"opção de compra a confirmar"** e a margem dele não fica verde. Pelo painel, isso só muda refazendo a busca; o botão de conferir não relê uma busca que já tem o veredito das fotos.
- O fornecedor cuja página na JoomPro **não lista as opções de compra**, só uma faixa de preço (por exemplo, de R$ 20 a R$ 40, ou só "a partir de R$ 20"), também passa a mostrar **"opção de compra a confirmar"**, com a faixa no aviso: a conta usa o menor preço da faixa, que pode ser o de uma peça avulsa. A margem dele não fica verde, e ele não passa na frente de um fornecedor que teve a opção conferida só por ser mais barato. Com um preço só na faixa, nada muda.
- A **tela de conferência** de um produto que saiu do painel (pela foto, pela medida ou pela opção de compra) passa a mostrar o custo e a margem de cada fornecedor pela mesma conta da busca, como já fazia com os produtos que estão no painel. Antes, ela usava o preço do meio entre as opções do fornecedor, e o mesmo fornecedor podia ter um custo ali e outro na conta. Fornecedor que a conta tirou porque nenhuma opção dele foi confirmada como o produto (nenhuma é, não deu para decidir, só tem outra medida ou não tem preço na medida) aparece nessa tela sem margem e com o motivo escrito: o preço dele não é o do produto confirmado. Isso vale também na conferência de produtos que estão no painel; na conferência aberta pelo Histórico, ainda não.
- **A margem tem cor:** verde quando é pelo menos a sua Contribuição mínima (aba Regras da busca; 25% no padrão), com a foto conferida e nada a confirmar; vermelha quando fica abaixo dela e dos 20% recomendados pela calculadora; sem cor no resto — inclusive enquanto a quantidade por pacote, a medida ou a opção de compra estiverem a confirmar, porque aí a conta ainda pode mudar. Antes, o verde começava em 20% fixos. Vale no card, na coluna de margem dos fornecedores, no Histórico e no relatório.
- **A conferência por foto gasta menos do uso pago da sua conta do Claude.** A leitura do nome da opção de compra passou a um modelo mais barato e a pergunta foi enxugada; a ficha do produto também. Opção com a cor errada (quando a cor é exigência do produto) ou com outra medida sai antes de chegar ao modelo. E o teto de gasto da busca, quando ligado, passa a conferir também o custo provável da próxima chamada — antes ele podia ser ultrapassado por uma.
- **A conferência por foto passou ao modelo econômico e olha mais fornecedores por produto.** Ficha, fotos e opção de compra vão ao modelo "Mais rápida e econômica" (aba Regras da busca), e as fotos de cada consulta seguem numa imagem só, com os candidatos numerados. Cada fornecedor conferido custa uma fração do que custava, e a busca passou a conferir até 10 fornecedores por vez (até 20 por produto) em vez de 3. Esse modelo pode errar mais em detalhe fino, como prata × dourado: quem preferir a conferência mais detalhada escolhe "Mais detalhada" na mesma aba, e ela volta a valer.
- A lista de anúncios de referência não sai mais da largura do card, no computador nem no celular. Quando a situação das visitas é a mesma para todos os anúncios, a frase aparece uma vez, acima da lista. A lista dos fornecedores que não servem volta a abrir só pelo botão.

**A tela inteira ficou mais fácil de ler.** Mesma informação, melhor arrumada:

- **A margem é o maior número do card**, na mesma faixa de "vendendo por" e "custo do produto". O bloco em volta dela é neutro: a cor da margem fica no número.
- **A conta fica dobrada em "Ver a conta".** Ao lado do botão continua escrito de onde saíram a comissão (padrão da Memória de custos, tabela do Mercado Livre ou medida no anúncio) e o peso, e o seletor de peso do pacote segue à vista.
- **O topo encolhe quando as duas contas estão conectadas:** uma linha com o estado de cada conexão, e a apresentação em "Como funciona e o que custa". Com uma conta desconectada, com a busca por foto fora ou quando o painel não consegue verificar as conexões, a linha deixa de dizer "conectada" e a apresentação abre sozinha — a não ser que você mesmo a tenha aberto ou fechado antes, caso em que ela fica como você deixou. Com a conferência por foto ligada, o aviso de que ela consome o uso pago da conta do Claude aparece também ao lado do botão "Procurar produto". O estado das contas no topo se atualiza sozinho em qualquer aba enquanto o painel está à vista (o painel confere cada conta com o serviço a cada 10 minutos com a conta aceita, mais vezes quando ela foi recusada ou não respondeu; ao conectar ou renovar, muda na hora). Se o painel foi aberto com a variável `JOOM_VISAO=1`, o aviso de custo fica à vista mesmo com a conferência desligada na aba Regras da busca e diz como desligá-la de fato; a aba Regras também avisa. Com uma dessas variáveis (`JOOM_VISAO` ou `JOOM_SEM_VISAO`) mandando, a caixinha "Conferência por foto" da aba Regras mostra o que a busca vai fazer, fica travada e explica por quê, e salvar a aba não grava nas suas regras o valor da variável; o texto de "Como funciona e o que custa" deixa de dizer que dá para desligar por ali; e um número recusado ao salvar não apaga mais o aviso da variável. O `JOOM_SEM_VISAO` ganhou sua linha em "Os ajustes" do LEIA-ME.
- **Busca terminada, a cena dos escritórios recolhe**; "Ver as etapas da busca" a reabre. Durante a busca ela continua aberta.
- **No celular:** as abas ficam numa linha que rola de lado, a lista de fornecedores escreve o nome de cada exigência ao lado da marca (o cabeçalho quebrava no meio da palavra) e o Histórico mostra cada produto num bloco, sem rolar de lado.
- O custo deixa de ser laranja, e o fornecedor que não serve passa a aparecer em cinza, com a margem dele apagada. O pedido mínimo ganha nome: o que aparecia como "600 peças · R$ 10.998" (exemplo) passa a ser "pedido mínimo: 600 peças · R$ 10.998 no total".
- **Pedido mínimo acima de R$ 100 mil vira "a confirmar".** Quando o pedido mínimo informado pela JoomPro passa de R$ 100 mil no total (numa busca de teste apareceu "232.395 peças · R$ 18.026.880 no total"), o número pode ser um valor mínimo da própria JoomPro, e não o lote do fornecedor. Agora o card diz "pedido mínimo: a confirmar na página do fornecedor" e o relatório diz que o lote mínimo está a confirmar. No computador, o número que a JoomPro deu aparece ao passar o mouse sobre o aviso; no celular e no relatório ele não aparece. Um lote real que passe de R$ 100 mil também aparece como "a confirmar".
- **O custo de um kit diz de quantas peças é.** Quando o anúncio vende um kit (por exemplo, "Kit 3") e a opção do fornecedor não diz quantas peças vêm, a conta continua usando o preço de uma peça, como antes. A diferença é que, embaixo do custo e na linha do fornecedor, aparece "a conta usa o preço de 1 unidade da opção: cada venda do anúncio leva 3…", com o custo das 3 se vier 1 peça. Opção de compra escrita como "pack of 3" ou "3-pack" passa a contar como 3 peças: num "Kit 3", a conta fecha sem "a confirmar". Se o nome da opção trouxer outra contagem de peças (por exemplo, "2 Pack 10pcs"), ou se o pacote tiver mais peças que o kit, a quantidade continua a confirmar. Isso vale para buscas feitas a partir desta versão.
- Quando a Joom Pulse responde que ainda está calculando, a busca espera e pergunta de novo, algumas vezes, antes de desistir. Antes, ela parava na primeira resposta com "o cubo recusou a consulta: Continue wait".
- Memória de custos e Regras da busca: uma regra por linha, com o campo à esquerda e a explicação à direita.
- **Tema escuro**, seguindo o do seu sistema.
- Quando os resultados da aba Buscar não carregam, a aba avisa e diz o que fazer, em vez de aparecer vazia, como se não houvesse busca.

**Também nesta versão:**

**Primeiro uso mais claro:** a busca continua visível enquanto você conecta as
contas, os produtos de demonstração são identificados como inventados e há
um caminho para criar conta na JoomPro. O login mostra o próprio andamento,
inclusive após recarregar a página. A conferência por foto informa a necessidade
do Claude Code e seu custo; sem o programa instalado, não oferece iniciar a
conferência. Os cards explicam o custo do fornecedor e os dados ainda não medidos.

- Conexões só confirma o login depois que o serviço reconhece uma conta conectada. Abrir a JoomPro como visitante não conecta sua conta; use **Entrar na JoomPro**. Quando não consegue confirmar a conexão, o painel informa que confere de novo automaticamente, sem mostrar erros técnicos.
- O passo a passo começa pelo instalador e explica como entrar nas contas e preparar a conferência por foto. O formulário pode ficar liberado com a conexão ainda em conferência; isso não confirma o login.

- A busca de fornecedores voltou a funcionar tanto por palavra quanto pela foto, após uma mudança no site da JoomPro. Quando a consulta fica incompleta, o painel avisa que não confirmou todos os fornecedores e preços. Falhas persistentes em três produtos seguidos interrompem as consultas restantes. Não há limite de tempo total do lote: cada produto com fornecedor renova a janela de cinco minutos sem progresso. Cada produto tem limite de um minuto; produtos não consultados ficam identificados no resultado.

**Instalador para Windows:** baixe `IAnalytic-Setup.exe`, instale e abra pelo
atalho. O Node e o navegador da busca já vêm no pacote. Seus dados ficam em
`%APPDATA%\IAnalytic` e são preservados ao atualizar ou desinstalar.
Quem usava a versão em pasta precisa migrar os dados uma vez: siga
[Windows: pacote completo](README.md#windows-pacote-completo). Não apague a
pasta antiga antes de confirmar que seus dados aparecem no painel.
Se o SmartScreen aparecer: **Editor desconhecido → Mais informações → Executar assim mesmo**.

Esta versão melhora as contas de kits, medidas e frete e deixa mais claro
quando uma informação ainda precisa ser confirmada antes da compra.
A busca não pede mais login do Mercado Livre. Visitas e avaliações oficiais
não são mais consultadas; sem medição, o painel não corta produtos por visitas.

- Uma consulta interrompida na JoomPro aparece como falha ou consulta incompleta, com o próximo passo. Ela não conta como produto sem fornecedor. Os fornecedores já lidos continuam visíveis, e o relatório identifica as consultas parciais.
- Histórico, Pesquisa e Conexões mostram falhas de leitura do painel. Custos e regras só permitem salvar depois de carregar; se seus custos ou pesos não carregarem, a margem fica a confirmar e o aviso pede conferir essa configuração antes de decidir.
- Arquivos locais ilegíveis são preservados. A mensagem informa o arquivo afetado e orienta a recuperação; peça ao agente que corrija o arquivo mantendo seus dados antes de recarregar. Uma linha incompleta na base não impede o arquivamento de uma busca concluída.
- Na aba Regras, demanda não medida continua identificada como não medida. Sem medição completa, o produto não é cortado por visitas; o painel não inventa um total previsto nem reativa o ajuste antigo de visitas.

- No celular, o preço do lote fica separado da margem na tabela de fornecedores. O Histórico avisa enquanto carrega e mostra quando não consegue ler os dados. O botão de resultados usa singular quando resta um fornecedor.
- Quando falta concluir a instalação, Buscar e Conexões explicam qual janela fechar e como reabrir pelo atalho; o aviso também diz o que pedir ao agente. A tela deixa de pedir um comando de instalação.

- Uma variante de 100 ml não confirma um anúncio de 500 ml pelo título do fornecedor. Espessura ou furo sem diâmetro confirmado continua pendente; o título não transforma essa informação parcial em medida confirmada.

- Se não houver variante compatível com preço seguro, o fornecedor é descartado com motivo, sem usar o custo de acessório ou de outra medida. O anúncio sai do painel quando não sobra fornecedor utilizável; medida pendente não deixa a margem verde.

- No relatório, medidas pendentes ficam ao fim do ranking, com aviso na conta e no selo. Os indicadores de margem se referem a produtos sem medida pendente; a recomendação pede confirmar a medida antes de comprar quando a margem e a demanda permitem.

- Quando a leitura da medida permite uma escolha segura, a conta escolhe a variante compatível. Sem medida no nome da variante, ela continua escolhida pelo preço e a medida fica a confirmar. Os candidatos restantes em outra medida ficam fora da conta com motivo e contagem.
- As conexões Joom usam somente o login feito pelo IAnalytic. Se a conexão
  aparecia ligada apenas porque você entrou por outro programa, conecte novamente
  pelos botões da aba Conexões. Os logins dos outros programas ficam intocados.
- `node server.js` também inicia o processo que executa os botões. Depois de
  atualizar, feche a janela preta IAnalytic (Terminal no Mac/Linux) e abra
  novamente pelo atalho. Se iniciou pelo agente, peça a ele para reiniciar o
  painel desta pasta. Sem agente nem janela preta, reinicie o computador.
- O endereço do painel mostra somente os arquivos que a tela usa. Para abrir
  um relatório, abra o arquivo `dados/relatorio-final/relatorio.html` na pasta
  de dados do IAnalytic (no pacote Windows, `%APPDATA%\IAnalytic`);
  esse arquivo não é mais entregue pelo servidor do painel.
- Versões antigas do IAnalytic guardavam `~/.joompulse-script-token.json` na
  sua pasta de usuário. Ele não é mais usado e você pode apagar esse arquivo.
- `node abrir-painel.js --sem-navegador` sobe o painel sem abrir uma aba.
- O arquivo `ianalytic-<versão>.zip` gerado para a release extrai na pasta `IAnalytic/`. Para atualizar uma cópia antiga,
  copie o conteúdo dessa pasta por cima da pasta antiga, substituindo os arquivos
  do programa. Mantenha seus arquivos de `dados/`, `data.js`, `img/`, os ajustes
  `config/*.json` sem `.padrao`, `scripts/sessao*.json`, `scripts/pool-sessoes.json`
  e `_browser_profile/`. Não execute a nova pasta ao lado esperando que seus
  dados apareçam nela: esse zip não os transfere automaticamente.
- Durante a primeira leitura do histórico de conferências, o painel mostra quantos arquivos e placares já leu. Falha de acesso é apresentada como indisponibilidade, com orientação para tentar novamente; não como histórico vazio.

- Os aprovados dos botões são contados nos candidatos com veredito; buscas antigas concluídas usam os mesmos candidatos do detalhe arquivado. A contagem pode mudar em relação à versão anterior. Conferências parciais continuam visíveis depois de abrir outra busca, com aviso de que podem ser de outra busca.

- Uma busca cuja conferência parou agora aparece no Histórico, com o estado e o selo “não conferido”. Os botões das conferências distinguem candidatos julgados dos que ainda não têm veredito.
- Custo efetivo inválido continua desconhecido ao reabrir um card do Histórico. A conferência arquivada também conserva essa ausência, em vez de usar um custo de outra leitura do anúncio.
- Um fornecedor reprovado não interrompe a montagem dos outros cards. O custo e a quantidade dele seguem para a lista de recusados e para a conferência guardada.
- Sem custo válido, a margem aparece como “—”, com aviso para conferir o preço. Os recusados usam o custo da venda inteira e mostram quantidade pendente; essa pendência também acompanha o peso usado na conferência.

- O custo de kits usa as quantidades escritas no título do anúncio e no nome da variante, inclusive em títulos como “5 Discos”. O card mostra a multiplicação; se faltar uma quantidade, a margem fica a confirmar. Preço zero fica sem custo conhecido e sai do relatório com contagem. Cards do painel atual que guardaram a indicação de kit ficam a confirmar quando a quantidade da variante não foi lida. Registros antigos do Histórico sem essa informação mantêm os valores arquivados. O relatório separa margens a confirmar, pede confirmação, exceto quando os dois cenários ficam abaixo do mínimo e conta produtos com preço de fornecedor.
- O atributo de peso declarado com unidade pelo fornecedor escolhido entra na conta de frete; a tela identifica a origem e a estimativa da embalagem. O peso informado pela pessoa continua tendo prioridade. O antigo comando de consolidar pesos não grava mais. Pesos preenchidos automaticamente antes voltam ao padrão com aviso quando não há declaração válida na busca atual; você pode escolher o peso real no card. A declaração compatível substitui o aviso do peso padrão, mas a embalagem continua identificada como estimada. Kits sem peso da venda confirmado continuam a confirmar, inclusive nas buscas antigas que guardaram só a indicação de kit. Capacidade de carga e peso em texto livre não são usados como peso confirmado do produto.

- Repetir a conferência de fotos mantém as decisões feitas por uma pessoa. Refazer o corte por tipo de produto preserva os cortes por assunto; o corte por assunto considera só os produtos da busca atual. Quando não consegue ler o nome de um fornecedor, a busca tenta o nome em inglês e a página; nomes ainda não lidos aparecem em uma frase própria, sem entrar na contagem de produtos fora do painel.
- O botão de conferir fotos usa a mesma lista e contagem da tarefa, mostra quando está rodando e impede outra busca de começar ao mesmo tempo.

- Visitas e avaliações oficiais deixam de ser consultadas, inclusive em anúncios próprios. Sem medição válida, o corte por visitas não se aplica; as avaliações da Joom Pulse continuam identificadas.
- A busca não pede mais login do Mercado Livre, e o cartão do ML saiu de Conexões.
  Quem conectou antes pode apagar `dados/ml-conta.json` da pasta de dados do IAnalytic (no instalador Windows, `%APPDATA%/IAnalytic`). Pode também revogar a autorização do aplicativo que usou: IAnalytic no modo padrão, ou seu próprio app no DevCenter. A autorização continua válida até ser revogada. O painel não usa mais essas credenciais e não as apaga automaticamente.

- Comissão pela tabela oficial do Mercado Livre, por categoria e tipo, com
  fonte e data no card e no relatório, sem login. Se faltar categoria confirmada,
  vale a comissão padrão da Memória de custos, com aviso.
  A tabela cobre parte das categorias, sem garantia de cobertura numa busca nova.
  Quem já tinha conectado o ML passa a usar a tabela; buscas antigas conservam
  o rótulo da comissão medida no anúncio. Desconto aplicado e tipo do anúncio
  são informados junto à taxa. Em categorias fora da tabela, quem antes recebia
  comissão medida passa a usar o padrão da sua Memória de custos, com aviso.
- Frete padrão usa a tabela do ML com vigência em 24/08/2026, incluindo a faixa de 9 a 10 kg.

## 1.2.0 — 29/08/2026

Quarenta e nove entregas desde a 1.1.1, e a maior parte delas é a mesma coisa
dita de jeitos diferentes: **o painel parou de pedir que você fizesse o trabalho
dele — e parou de afirmar mais do que mediu.**

### A busca começa com um clique

Antes, "Procurar produto" gravava o pedido e parava ali. Quarenta segundos
depois aparecia um aviso com um segundo botão — e quem clicou uma vez, achando
que tinha procurado, ficava olhando uma tela parada. Agora o mesmo clique grava
o pedido **e** dispara a busca.

- **O painel nunca mais entrega um comando para você copiar no terminal.**
  Virou regra do projeto (a regra 8, em [docs/regras/framework.md](docs/regras/framework.md)):
  na tela, tarefa é botão. Dois lugares ainda faltam migrar — a aba Conexões e
  a conferência de pré-voo.
- **Segunda busca ao mesmo tempo é recusada com o motivo**: qual busca está
  segurando e há quanto tempo. Antes o botão falhava calado.
- **A barra de andamento diz em que etapa a busca está**, em vez de só andar.
- **O painel fica no ar sozinho.** `node abrir-painel.js` sobe o painel e o
  executor juntos; dois cliques em `IAnalytic.cmd` (Windows) ou
  `IAnalytic.command` (Mac) fazem o mesmo sem abrir terminal nenhum.

### O painel deixou de esconder o que cortou

"Nenhum produto passou. Fora do painel: 1 abaixo de 25% de margem." — e não
havia como ver qual era o produto, nem quanto faltou. A busca tinha achado 35
candidatos e medido o custo de 9; tudo isso ficava atrás de um contador.

- Os cortados **por margem, por falta de fornecedor e pela conferência de
  fotos** voltam à tela atrás de um clique, cada um com o quanto faltou:
  "contribuição de -21,2% (faltaram 46,2 pontos)". Um produto a 24% e um a
  -300% são decisões diferentes, e sem o número os dois pareciam iguais.
- **Quando NENHUM produto passa, os cortados aparecem do mesmo jeito.** Antes a
  tela desenhava a caixa de vazio e desistia ali — justamente na busca em que o
  que ficou de fora é tudo o que existe para ver.

### Cada produto é olhado por mais ângulos na JoomPro

- **Três fotos do mesmo produto por busca, não uma.** Cada foto devolve um
  conjunto diferente de fornecedores; com uma só, fornecedor que existe na
  JoomPro simplesmente não chegava ao painel, e isso nunca apareceu como erro.
  Quem quiser quatro, `JOOM_FOTOS_POR_PRODUTO=4`, e paga o tempo.
- **Botão "Enriquecer resultados"**: confere as fotos de uma busca **já feita**,
  sem refazer a busca. Até aqui a comparação de fotos só dava para ligar antes
  de começar — quem olhasse um resultado pronto e quisesse confirmar tinha de
  rodar tudo de novo.
- **A comparação de fotos estava quebrada, não desligada por custo.** Ligá-la
  devolvia "0 aprovados" em qualquer busca, o que se lê como "nenhum candidato
  serve". Eram quatro defeitos, todos corrigidos.

### Conectar à Joom Pulse: um passo a menos

- **A demanda deixou de depender do token do MCP.** A mesma sessão de navegador
  que a busca por imagem já usava passou a responder também pela demanda:
  `node scripts/conectar-joompulse.js --login` uma vez, e `--testar` confere os
  dois lados. O MCP continua valendo como reserva.
- Por quê: o cofre de token do agente não guarda o token de renovação, e a
  busca parava pedindo uma reautorização **que já tinha sido feita**.
- **A busca por foto voltou a funcionar.** Com as três conexões verdes na tela,
  ela morria no primeiro passo mandando rodar um extrator de sessão que lê a
  pasta de outro programa — pasta que na maioria das máquinas nunca existiu.

### O painel, legível

Seis passadas na tela, sem mexer em estrutura nem em informação — mesma tela,
mesmos elementos, melhor executados:

- a foto do produto de referência cobria o preço;
- "abrir" era um link que não parecia clicável, e virou botão;
- o campo de busca ganhou borda: dava para não achar onde clicar;
- o tamanho do texto parou de derivar de um card para o outro;
- "margem de contribuição" saiu escrito em fonte de código;
- o rodapé morto saiu.

### Quem baixa chega ao painel sem terminal

- **`IAnalytic.cmd` e `IAnalytic.command`**: dois cliques abrem o painel.
- **Três roteiros para o agente** em `agente/skills/` — começar, buscar produto
  e destravar. Quem clona abre o Claude Code e pede em português; o
  `node instalar.js` instala os três.

### Correções que mudam número na tela

- **O link do fornecedor levava à vitrine.** Na aba de conferência, o link que
  já era o nosso era embrulhado outra vez e caía na página inicial da JoomPro
  em vez da do fornecedor. Creditava do mesmo jeito, que é por isso que ninguém
  tinha visto.
- **A busca em lote rodava sempre a mesma fila.** Cada termo agora vira a busca
  dele; antes o segundo e o terceiro publicavam os produtos do primeiro, com
  contagem plausível e nenhum erro.
- **O aviso do painel mandava rodar a esteira** — e a esteira não busca, ela
  remói a fila anterior. Seguir o aviso ao pé da letra publicava a busca
  ANTERIOR sob a palavra nova.
- **Os seus cortes eram os cortes de todo mundo.** `config/regras.json` era
  distribuído *e* editado pela aba Regras ao mesmo tempo. Um ajuste feito numa
  máquina — visitas mínimas de 10 para 5 — pegou carona no pacote e virou o
  corte de quem baixou a 1.0.0, a 1.1.0 e a 1.1.1. Agora o arquivo é seu, nasce
  na primeira vez que você salva, e o que vem no pacote é
  [config/regras.padrao.json](config/regras.padrao.json).
- **A aba Regras diz COMO aplicar.** Ao salvar, ela entrega o passo que remonta
  o painel a partir do que já está medido, em segundos. Antes parava em "vale
  na próxima montagem", que se lê como "refaça a busca inteira".

### Licença, documentação e parceria

- **LICENSE v4**: quatro titulares, o texto abre com "EM UMA FRASE" e a isenção
  de garantia saiu da caixa alta — continua dizendo o mesmo, em português de
  gente.
- **README e os guias de `docs/cliente/` reescritos**, com cada afirmação
  conferida contra o código.
- **Os três parceiros da distribuição ficaram iguais**: o terceiro link passou a
  levar desconto como os outros dois. O rodízio já dividia por igual; o que não
  era igual era a oferta que cada cliente via.

### O painel parou de afirmar o que não mediu

Três rodadas de teste com gente usando o produto de verdade encontraram sempre
a **mesma forma** de defeito: a tela dava um número confiante sobre uma coisa
que ninguém tinha conferido. Nenhum deles dava erro.

- **A margem mais bonita da tela era a menos confiável — e agora ela diz isso.**
  O fornecedor em destaque era escolhido pelo preço, não por alguém ter
  confirmado que é a peça do anúncio. O selo de margem só fica verde com a
  identidade confirmada; sem ela fica âmbar e escrito "não conferido", e o topo
  da tela avisa quando nenhum produto da busca foi confirmado.
- **O portão da identidade existia só no papel — agora vale por padrão.** A
  regra "só o mesmo produto" vinha ligada, mas o passo que produz a confirmação
  vinha desligado: combinação que garante painel vazio sem explicação. As duas
  agora andam juntas, e a combinação impossível é recusada com o motivo.
- **"0 de 77 candidatos cumprem" contava como reprovado quem nunca foi
  examinado.** Só 20 dos 77 tinham sido julgados; os 57 em branco entravam na
  conta como se tivessem falhado.
- **Um produto podia mostrar duas margens diferentes** em duas telas — a
  diferença era a comissão do anúncio, que uma das telas não usava.
- **O Histórico mostrava 30 de 40 produtos sem dizer** que estava mostrando
  parte.
- **O "Kit 7" tinha a margem de uma peça.** A conta usava o preço de uma
  unidade num anúncio que entrega sete.

### Agora uma pessoa pode confirmar, e o painel para de fingir que está vivo

- **Botão de confirmação manual**: você olha as duas fotos lado a lado e diz se
  é a mesma peça. O veredito fica gravado, e deixou de depender de um arquivo
  descartável que a busca seguinte apagava.
- **O programa morria e a tela continuava bonita** — tabela, margens e botões,
  com o servidor fora do ar havia minutos. Agora a tela percebe e avisa.
- **O cartão de conexão ficava verde com a sessão já arrancada.**
- **A barra dizia "9%" ao lado de "a busca ainda não começou"**, e não dizia de
  que busca era nem de quando. Agora diz as duas coisas.
- **O silêncio de quatro minutos** durante a conferência de fotos virou
  andamento na tela.

### O primeiro minuto de quem instala

- **Os três sustos de quem vai até o resultado** e **o primeiro minuto de quem
  instala** viraram correções de nome e de recado: o que a tela chama de cada
  coisa, e o que ela responde quando algo falta.
- **O atalho ficava pendurado** numa janela preta eterna quando não tinha o que
  fazer — quem clicava duas vezes no `IAnalytic.cmd` tinha de fechar na mão.
- **O campo de foto travava a página**, e a recusa de um arquivo inválido não
  avisava ninguém.
- **As conexões viraram botão**, e a que não pode virar botão diz por quê.

### A busca por foto voltava sem completar

- **O lote era grande demais para o servidor da Joom Pulse.** Uma busca com 39
  candidatos mandava os 39 de uma vez e levava uma recusa (HTTP 403) no meio do
  caminho: a busca morria sem publicar nada. Medido: passa até 37, recusa de 38
  em diante. Agora vai de 25 em 25.
- **E o diagnóstico culpava a sessão.** A mensagem mandava refazer um login que
  estava perfeito, escondendo a causa real. Agora ela diz as duas
  possibilidades, com a barata primeiro.

### Por baixo

- **Teto por IP nos links de parceria**: o rodízio deixa de poder ser lotado por
  uma origem só.
- **As medidas do cubo voltaram a ser número.** Uma troca de porta mudou o tipo
  de tudo que vinha de lá, e número virado texto entra em conta sem reclamar.

### Se você já usava a 1.1.1

1. `node scripts/conectar-joompulse.js --login` — é o que substitui a
   autorização do MCP para a medição de demanda.
2. `config/regras.json` **deixou de vir no pacote**. Na primeira execução ele
   nasce a partir do padrão versionado; se você tinha ajustes ali, confira os
   valores antes da primeira busca.
3. Se o painel já estava no ar, reinicie: o botão da busca e o executor entram
   quando o servidor sobe.

---

## 1.1.1 — 19/08/2026

- **O pacote deixou de citar o que não leva.** Oito instruções apontavam para
  documentos que só existem no repositório de desenvolvimento — uma delas
  dentro de uma mensagem de erro, outra no rodapé do relatório. Quem baixava
  seguia o texto até um arquivo que não estava lá.

## 1.1.0 — 19/08/2026

- **A marca IAnalytic na tela.**
- **As conexões ganharam aba própria**, e o formulário de busca só aparece com
  as três de pé — antes dava para procurar sem ter o que medir.

## 1.0.0 — 18/08/2026

- **Primeira versão distribuída.** O painel cruza o preço de venda no Mercado
  Livre com o custo de importação na JoomPro e mostra a margem que sobra.
- O pacote passou a sair do que está versionado, e não do disco: sessão logada,
  perfil de navegador e base de buscas não viajam junto.
