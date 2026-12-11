@echo off
rem  IAnalytic - clique duas vezes para abrir o painel (Windows).
rem
rem  Este arquivo nao faz o trabalho: quem faz e o abrir-painel.js, e e la que
rem  a logica mora. Aqui ficam so as duas coisas que precisam ser resolvidas
rem  ANTES de existir um Node rodando: entrar na pasta certa e dizer o que
rem  fazer quando o Node nao esta instalado.
rem
rem  SEM ACENTOS DE PROPOSITO: o console do Windows abre numa tabela de
rem  caracteres antiga, e acento aqui vira simbolo trocado justamente na
rem  mensagem que alguem precisa entender para se desbloquear.
title IAnalytic
cd /d "%~dp0"

if exist "%~dp0runtime\node.exe" (
  "%~dp0runtime\node.exe" "%~dp0abrir-portatil.js" %*
  if errorlevel 1 pause
  exit /b
)

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Falta o Node.js - a unica coisa que precisa ser instalada a mao.
  echo   Vou abrir a pagina de download: instale a versao LTS, feche esta
  echo   janela e clique aqui de novo.
  echo.
  start "" https://nodejs.org
  pause
  exit /b 1
)

node abrir-painel.js
if errorlevel 1 pause
