#!/usr/bin/env node
/* ============================================================
   testar-permissoes.js — a allowlist do agente não fica atrás da suíte

       node scripts/testar-permissoes.js

   POR QUE ISTO EXISTE
   (O arquivo abaixo não acompanha o pacote: é da oficina.)
   O `.claude/settings.json` diz, no próprio `_leia_me`, que a lista de
   `permissions.allow` "saiu de três lugares, não da cabeça: os scripts do
   package.json, TODOS os scripts/testar-*.js, e a contagem dos comandos
   realmente usados". Era verdade quando foi escrita. Em 04/09/2026, medido:
   20 das 29 travas estavam na lista e NOVE não — `testar-foto`,
   `testar-conferencia`, `testar-skills`, `testar-tarefas`,
   `testar-fotos-da-busca`, `testar-pulse-cubo`, `testar-diagnostico`,
   `testar-teto-por-ip` e `testar-comando-da-tela`.

   Nenhuma delas dá erro por isso: quem roda a trava sozinha só recebe um
   pedido de permissão a mais. O problema é o texto — um `_leia_me` que
   afirma cobrir todas e cobre 69% é do mesmo tipo do defeito que este projeto
   persegue: o documento continua confiante depois de o mundo mudar.

   E a razão da defasagem é estrutural: trava nova entra no `package.json` e
   ninguém volta ao `settings.json`. Consertar a lista à mão hoje só marca a
   data da próxima defasagem — daí esta trava, que é a Regra Zero aplicada ao
   próprio arquivo de configuração.

   O QUE ELA NÃO ALCANÇA
   Só confere as travas da suíte. Os outros comandos da allowlist (git, gh,
   npm) mudam por decisão, não por arquivo novo aparecer no disco, e a decisão
   está escrita no `_leia_me` — inclusive o que ficou de fora de propósito.

   NUMA CÓPIA DA RELEASE ELA PASSA DIZENDO QUE PASSOU
   O `.claude/` é `export-ignore`: quem baixa o pacote não tem esse arquivo, e
   não é defeito nenhum. Sem o arquivo a trava aprova, mas AVISANDO — trava que
   passa calada quando não mediu nada é a que ensina o time a confiar em verde.
   ============================================================ */

'use strict';

var fs = require('fs');
var path = require('path');

var RAIZ = path.join(__dirname, '..');
var ARQ_SETTINGS = path.join(RAIZ, '.claude', 'settings.json');

var erros = 0;
var casos = 0;

function conferir(rotulo, ok, detalhe) {
  casos++;
  if (!ok) erros++;
  console.log((ok ? '  ok   ' : '  ERRO ') + rotulo + (ok || !detalhe ? '' : '  → ' + detalhe));
}

console.log('trava das permissões — a allowlist do agente cobre as travas da suíte\n');

/* ---------------------------------------- a lista de travas vem do package.json */
var pkg;
try {
  pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
} catch (e) {
  console.error('não consegui ler o package.json: ' + e.message);
  process.exit(1);
}

var linha = pkg.scripts && pkg.scripts.testar;
if (!linha) {
  console.error('o package.json não tem o script "testar" — sem ele não há o que conferir.');
  process.exit(1);
}

var travas = linha
  .split('&&')
  .map(function (p) { return p.trim(); })
  .filter(function (p) { return /^node\s+scripts[\\/]testar-.+\.js$/.test(p); })
  .map(function (p) { return p.replace(/\\/g, '/'); });

conferir('a suíte lista travas', travas.length > 0, 'nenhuma trava encontrada em scripts.testar');

/* ---------------------------------------- e o settings pode não existir */
if (!fs.existsSync(ARQ_SETTINGS)) {
  console.log('\n.claude/settings.json não existe nesta cópia.');
  console.log('É o esperado numa release: a pasta .claude é export-ignore e não viaja no');
  console.log('pacote. Nada foi conferido — esta trava só tem o que medir no repositório.');
  process.exit(erros ? 1 : 0);
}

var settings;
try {
  settings = JSON.parse(fs.readFileSync(ARQ_SETTINGS, 'utf8'));
} catch (e) {
  console.error('\n.claude/settings.json existe e não é JSON válido: ' + e.message);
  console.error('Um settings quebrado desliga TODAS as configurações do arquivo, em silêncio.');
  process.exit(1);
}

var allow = (settings.permissions && settings.permissions.allow) || [];
conferir('o settings tem permissions.allow', allow.length > 0);

/* ---------------------------------------- toda trava da suíte está na allowlist */
console.log('\ncada trava da suíte tem regra própria');

var faltando = [];
travas.forEach(function (t) {
  var regra = 'Bash(' + t + ':*)';
  if (allow.indexOf(regra) < 0) faltando.push(regra);
});

conferir(
  travas.length + ' travas na suíte, ' + (travas.length - faltando.length) + ' na allowlist',
  faltando.length === 0,
  faltando.length
    ? faltando.length + ' sem regra: ' + faltando.join(', ')
    : null
);

/* ---------------------------------------- e nenhuma regra aponta para trava que morreu */
console.log('\nnenhuma regra sobrando, apontando para trava que já não existe');

var mortas = allow
  .filter(function (r) { return /^Bash\(node scripts\/testar-.+\.js:\*\)$/.test(r); })
  .map(function (r) { return r.replace(/^Bash\(/, '').replace(/:\*\)$/, ''); })
  .filter(function (cmd) {
    var arquivo = path.join(RAIZ, cmd.replace(/^node\s+/, ''));
    return !fs.existsSync(arquivo);
  });

conferir(
  'toda regra de trava aponta para um arquivo que existe',
  mortas.length === 0,
  mortas.length ? mortas.join(', ') : null
);

/* ---------------------------------------- fecha */
console.log('');
if (erros) {
  console.log(erros + ' de ' + casos + ' conferências falharam.');
  console.log('Este arquivo é da oficina e não acompanha o pacote da release:');
  console.log('Conserte o `permissions.allow` do .claude/settings.json — uma linha por trava,');
  console.log('no formato `Bash(node scripts/testar-<nome>.js:*)`. O critério está no _leia_me');
  console.log('daquele arquivo: entra o que LÊ ou VALIDA, e trava é exatamente isso.');
  process.exit(1);
}
console.log('ok — a allowlist do agente acompanha as ' + travas.length + ' travas da suíte.');
