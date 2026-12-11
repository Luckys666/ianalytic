# Comissão e frete do Mercado Livre

O frete padrão usa a tabela de 24/08/2026 para produtos novos de vendedores
MercadoLíderes, com reputação verde ou sem reputação. Fonte: [ajuda oficial](https://www.mercadolivre.com.br/ajuda/custos-envio-reputacao-verde-sem-reputacao_48392),
coletada no navegador em 17/10/2026. A faixa de 9 a 10 kg está incluída.
As outras modalidades conservam as tabelas anteriores e a prévia avisa isso.

A comissão vem da referência oficial mais recente, com URL e data, entre
`config/comissoes-ml.json` e `config/comissoes-ml.padrao.json`. O arquivo
local nasce dele e fica fora do git, como os outros pares de configuração.
Os caminhos continuam centralizados em `nucleo/config.js`. Não contém preço
nem resultado de busca de cliente. A cópia local é preservada em disco, mas a
leitura escolhe a referência completa com coleta mais recente. Em empate,
prefere o padrão distribuído, que pode corrigir a interpretação da mesma captura.
Uma atualização nova do aplicativo substitui na leitura uma cópia local velha;
uma atualização local mais recente continua valendo. Listas nunca são mescladas.

A coleta inicial do [buscador oficial de tarifas](https://www.mercadolivre.com.br/landing/custos-de-venda/tarifas-de-venda)
tem 403 folhas, uma por categoria de nível 2. Outras 11 categorias foram
consultadas pelo ID exato na mesma rota pública, incluindo categorias-pai,
totalizando 414 entradas. Uma taxa amostrada não é atribuída
a todas as folhas irmãs. O script consulta a categoria exata e depois a
ascendência conhecida, da mais próxima à raiz. A taxa de um pai só entra na
conta quando a categoria constar em `descendentesConfirmados`, com comprovação
da mesma taxa e desconto. Nenhum pai da coleta inicial tem essa comprovação:
seu valor aparece apenas no aviso como sugestão, sem percentual na conta.
As capturas mostram filhos com taxas diferentes do pai. Sem categoria ou tipo confirmado, grava
`pct: null` e a conta usa a comissão padrão da Memória de custos.

Para categorias na [lista oficial de descontos](https://www.mercadolivre.com.br/ajuda/51251),
o desconto em pontos percentuais vale de R$ 150 a R$ 700, inclusive. A ajuda
é a fonte do desconto; a calculadora pública retorna a tarifa base. O rótulo
mostra quantos pontos foram descontados e pede conferir o valor cobrado no ML.
O tipo Clássico/Premium também acompanha a comissão.
A ajuda
omite alguns níveis intermediários da árvore: a importação exige os nomes na
mesma ordem, com raiz e folha iguais, e recusa descontos conflitantes.

Os valores de custo fixo que aparecem em variáveis internas da landing não
foram confirmados para esta logística. A fórmula mantém o custo por peso e
preço da tabela de Envios e a comissão percentual. As respostas novas com
preços de R$ 149,99 a R$ 700,01 trouxeram `fixed_fee: 0`; abaixo de R$ 79 essa
rota não foi medida. Não foi introduzida uma tarifa fixa adicional sem fonte.

O card, o Histórico e o relatório preservam a origem e a data da comissão:
taxa de tabela é identificada como “comissão da tabela do ML (data)”. Arquivos
antigos medidos com token mantêm seu rótulo histórico.

## Atualizar

O atualizador é uma ferramenta de manutenção. As capturas citadas abaixo
não acompanham o pacote; foram fornecidas pela equipe em navegador e não
precisam ser recriadas para usar a tabela distribuída. A primeira coleta ao
vivo ainda requer validação por quem mantém o projeto, antes de distribuir
qualquer atualização gerada por ela.

Somente para quem mantém essas capturas:
`npm run atualizar-comissoes -- --fontes <pasta>` lê as capturas oficiais
`comissao-por-categoria.json`, `faixa-reduzida-tabela.json` e, se presente,
`comissao-11-categorias.json`, e mostra as inclusões,
remoções e alterações. Confira a prévia; só a repetição com `--gravar` substitui
a referência. A importação valida fonte, data, percentuais e duplicatas.

Até a primeira validação ao vivo, o modo sem `--fontes` deve ser
usado apenas por quem mantém o projeto. Ele abre a página oficial em Chromium e consulta a mesma
rota que o buscador usa, no contexto do navegador, com pelo menos 2,1 segundos
entre pedidos. A API dá o percentual base mesmo com preço entre R$ 150 e R$ 700;
o desconto vem da ajuda 51251. O coletor lê os grupos de desconto na própria
página e recusa gravar se o formato mudar ou se faltar algum grupo.
`--cdp <URL local>` conecta a um navegador dedicado à coleta e cria contexto
isolado, sem herdar a sessão existente. Não aponte para navegador compartilhado
em uso por outro agente. Nenhum login é feito;
se houver captcha, bloqueio ou token do formulário ausente, a coleta para.
Quem mantém o projeto pode usar as capturas oficiais com `--fontes`. Não salva cookies, cabeçalhos ou HTML
com tokens. HTTP 403/429 encerra a operação sem repetir. Não chama a API
autenticada `listing_prices`.

Na busca, a rota pública de categorias só é consultada se a referência puder
conter categorias-pai. Referências que contêm apenas folhas dispensam esse
pedido, pois uma folha não pode ser ancestral de outra categoria.
Sem pai com descendente confirmado, não faz nova consulta de ascendência:
o pedido só produziria uma sugestão. Quando necessário, há no máximo um pedido a cada dois segundos, com progresso
e interrupção no primeiro 403/429. Falha de metadados, bloqueio de consulta e falta
de cobertura têm avisos diferentes. O cache de ascendência fica em
`dados/fila/categorias-ml.json`. Categoria e tipo de cada anúncio são consultados
novamente a cada execução: o snapshot de metadados da busca anterior não é reutilizado.

Quem mantém o projeto pode atualizar o padrão distribuído acrescentando
`--padrao` à prévia e depois à gravação; sem essa opção, só a cópia local é alterada.
A data exibida é o dia civil da coleta em Brasília.

Os testes de frete leem o texto oficial preservado em `scripts/fixtures/`,
independentemente da matriz de produção, e verificam as 30 linhas nas bordas
de preço. Os de comissão cobrem categoria exata, pai, ausência, limites de
preço e falha de fonte sem reaproveitar a taxa de uma rodada anterior.

`node scripts/comparar-comissoes.js --medidas <arquivo>` compara a tabela com
medições privadas já salvas, sem rede, e grava o relatório em `dados/`.
A cobertura de uma busca nova depende das categorias existentes na referência;
a amostra inicial não representa todas as categorias do Mercado Livre.
