# Frete do Mercado Livre

A tabela padrão usa os custos oficiais vigentes desde 24/08/2026 para produtos novos de vendedores MercadoLíderes, com reputação verde ou sem reputação. Fonte: https://www.mercadolivre.com.br/ajuda/custos-envio-reputacao-verde-sem-reputacao_48392, lida no navegador em 17/10/2026.

Inclui a faixa de 9 a 10 kg: a R$ 150, um pacote de 9,5 kg paga R$ 58,75, e acima de 10 kg passa a R$ 62,35. A fórmula permanece a mesma. Os valores esperados dos testes são extraídos do texto oficial preservado em scripts/fixtures/frete-ml-2026-08-24.txt, com 30 linhas, 480 comparações nas bordas de preço e fronteiras de peso.

As outras modalidades conservam as tabelas de março/2026 e a prévia avisa isso. A nova linha de 10 kg nessas modalidades apenas conserva a cobrança anterior de até 11 kg, sem cair no padrão de 300 g. Reputação amarela/laranja/vermelha não faz parte desta tabela.
