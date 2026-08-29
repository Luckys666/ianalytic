#!/bin/sh
# IAnalytic — clique duas vezes para abrir o painel (Mac e Linux).
#
# Este arquivo não faz o trabalho: quem faz é o abrir-painel.js, e é lá que a
# lógica mora. Aqui ficam só as duas coisas que precisam ser resolvidas ANTES
# de existir um Node rodando: entrar na pasta certa e dizer o que fazer quando
# o Node não está instalado.
#
# No Mac, na primeira vez, o sistema pode recusar por não conhecer quem
# assinou: clique com o botão direito no arquivo e escolha "Abrir".

cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Falta o Node.js — a única coisa que precisa ser instalada à mão."
  echo "  Baixe a versão LTS em https://nodejs.org, feche esta janela e"
  echo "  clique aqui de novo."
  echo ""
  if command -v open >/dev/null 2>&1; then open https://nodejs.org; fi
  echo "  (pressione Enter para fechar)"
  read -r _
  exit 1
fi

node abrir-painel.js
