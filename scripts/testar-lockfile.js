#!/usr/bin/env node
/* ============================================================
   testar-lockfile.js — o package-lock.json descreve o package.json que está ao lado

       node scripts/testar-lockfile.js

   POR QUE ISTO EXISTE
   Em 29/08/2026 a versão do package.json subiu para 1.2.0 à mão, no mesmo
   commit do CHANGELOG (d32756a, PR #102), e o lock ficou em 1.1.1. Medido em
   01/10/2026: `1.2.0 1.1.1 1.1.1` (package.json, lock, raiz do lock). O
   publicar.js leva o lock junto desde que nasceu (ele é da oficina e não
   acompanha o pacote), mas aquela subida não passou por ele, e nenhuma trava
   olhava o lock.

   O QUE A DIVERGÊNCIA QUEBRA — medido, não suposto
   Ela foi anotada como "o `npm ci` falha de saída". Não falha: com a versão
   divergente, `npm ci` sai 0 no npm 7, 8, 9, 10 e 11. O npm não valida a
   versão do próprio pacote. O que ele valida são as DEPENDÊNCIAS, e aí sim:
   com o package.json pedindo `^1.62.0` e o lock em 1.61.1, `npm ci` sai 1
   com "can only install packages when your package.json and
   package-lock.json are in sync".

   O dano da versão é outro, e é calado: todo `npm install` reescreve o lock
   para bater com o package.json. Cada clone e cada worktree novo nasce com
   `M package-lock.json` antes de alguém tocar em nada (o worktree desta
   correção nasceu assim). O publicar.js exige árvore limpa e para no passo
   2, e uma mudança que ninguém fez fica esperando um `git add` distraído.

   O QUE ELA CONFERE
   Os campos que o npm copia do package.json para a raiz do lock. A lista foi
   medida, não lida: cada campo foi alterado numa cópia, e o
   `npm install --package-lock-only` reescreveu o lock em todos. São nome,
   versão, licença, engines, as quatro listas de dependência e
   `hasInstallScript` (o postinstall).

   O QUE ELA NÃO ALCANÇA
   Ela lê o DISCO, e o `npm install` acerta o disco sem avisar. Numa máquina
   em que ele rodou depois da subida de versão, esta trava passa aqui, e o
   commit sai sem o lock se ninguém fizer o `git add`. Quem pega esse caso é o
   CI, que lê o checkout do commit sem rodar `npm install` antes. Por isso
   nenhum workflow pode rodar `npm install` antes desta trava.

   A PRÓPRIA TRAVA SE TESTA ANTES
   Antes de olhar os arquivos de verdade, a comparação roda contra os dois
   defeitos que já aconteceram (o lock em 1.1.1 de 01/10 e o lock com nome de
   outro projeto de 27/08) e contra uma dependência divergente. Se ela não
   reprovar os três, quem está quebrada é ela, e ela diz isso.
   ============================================================ */

'use strict';

var fs = require('fs');
var path = require('path');

var RAIZ = path.join(__dirname, '..');
var CONSERTO = 'npm install --package-lock-only';

var erros = 0;
var casos = 0;

function conferir(rotulo, ok, detalhe) {
  casos++;
  if (!ok) erros++;
  console.log((ok ? '  ok   ' : '  ERRO ') + rotulo + (ok || !detalhe ? '' : '  → ' + detalhe));
}

/* JSON com as chaves em ordem: `{a,b}` e `{b,a}` são o mesmo pacote. Objeto
   vazio conta como ausente, porque o npm não escreve lista vazia no lock. */
function canonico(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    var chaves = Object.keys(v).sort();
    if (!chaves.length) return undefined;
    return '{' + chaves.map(function (k) {
      return JSON.stringify(k) + ':' + canonico(v[k]);
    }).join(',') + '}';
  }
  return JSON.stringify(v);
}

var ESPELHADOS = ['license', 'engines', 'dependencies', 'devDependencies',
  'optionalDependencies', 'peerDependencies'];

/** Onde o lock diz uma coisa e o package.json, outra. Vazio = os dois batem. */
function divergencias(pkg, lock) {
  var raiz = (lock.packages && lock.packages['']) || {};
  var achadas = [];

  function comparar(campo, noPkg, noLock) {
    if (canonico(noPkg) !== canonico(noLock)) {
      achadas.push({ campo: campo, noPkg: noPkg, noLock: noLock });
    }
  }

  comparar('name', pkg.name, lock.name);
  comparar('version', pkg.version, lock.version);
  comparar('packages[""].name', pkg.name, raiz.name);
  comparar('packages[""].version', pkg.version, raiz.version);
  ESPELHADOS.forEach(function (c) { comparar(c, pkg[c], raiz[c]); });

  var s = pkg.scripts || {};
  comparar('hasInstallScript', !!(s.preinstall || s.install || s.postinstall), !!raiz.hasInstallScript);

  return achadas;
}

function lerJson(nome) {
  var arq = path.join(RAIZ, nome);
  if (!fs.existsSync(arq)) return { falta: true };
  try {
    return { dado: JSON.parse(fs.readFileSync(arq, 'utf8')) };
  } catch (e) {
    return { erro: e.message };
  }
}

console.log('trava do lockfile: o package-lock.json descreve o package.json\n');

var lidoPkg = lerJson('package.json');
var lidoLock = lerJson('package-lock.json');

if (!lidoPkg.dado) {
  console.error('não consegui ler o package.json: ' + (lidoPkg.erro || 'o arquivo não existe'));
  process.exit(1);
}
if (!lidoLock.dado) {
  console.error('não consegui ler o package-lock.json: ' + (lidoLock.erro || 'o arquivo não existe'));
  console.error('Como resolver: ' + CONSERTO + '   (e commite o package-lock.json)');
  process.exit(1);
}

var pkg = lidoPkg.dado;
var lock = lidoLock.dado;

/* ---------------------------------------- 1. a comparação reprova o que já aconteceu */
console.log('a comparação reprova os defeitos que já aconteceram');

function copia(o) { return JSON.parse(JSON.stringify(o)); }

/* O lock alinhado, montado do package.json real: é a base dos três defeitos. */
var alinhado = { name: pkg.name, version: pkg.version, lockfileVersion: 3, packages: { '': {} } };
var raizAlinhada = alinhado.packages[''];
raizAlinhada.name = pkg.name;
raizAlinhada.version = pkg.version;
ESPELHADOS.forEach(function (c) { if (pkg[c] !== undefined) raizAlinhada[c] = copia(pkg[c]); });
var sc = pkg.scripts || {};
if (sc.preinstall || sc.install || sc.postinstall) raizAlinhada.hasInstallScript = true;

function campos(achadas) { return achadas.map(function (d) { return d.campo; }).join(','); }

conferir('o lock montado do próprio package.json passa',
  divergencias(pkg, alinhado).length === 0, campos(divergencias(pkg, alinhado)));

var em111 = copia(alinhado);
em111.version = '1.1.1';
em111.packages[''].version = '1.1.1';
var r111 = campos(divergencias(pkg, em111));
conferir('lock em 1.1.1 contra o package.json (01/10/2026) reprova nas duas versões',
  r111 === 'version,packages[""].version', 'achou [' + r111 + ']');

var outroProjeto = copia(alinhado);
outroProjeto.name = 'JOOM PROJECT';
delete outroProjeto.version;
delete outroProjeto.packages[''].name;
delete outroProjeto.packages[''].version;
var rOutro = campos(divergencias(pkg, outroProjeto));
conferir('lock com nome de outro projeto e sem versão (27/08/2026) reprova',
  /^name,version,/.test(rOutro), 'achou [' + rOutro + ']');

var depOutra = copia(alinhado);
depOutra.packages[''].dependencies = { 'pacote-que-nao-existe': '^9.9.9' };
var rDep = campos(divergencias(pkg, depOutra));
conferir('dependência divergente (a que faz o npm ci sair 1) reprova',
  rDep === 'dependencies', 'achou [' + rDep + ']');

if (erros) {
  console.log('\na própria trava está quebrada: ela não reprovou um caso que já aconteceu.');
  console.log('Conserte a função divergencias() antes de confiar em qualquer verde dela.');
  process.exit(1);
}

/* ---------------------------------------- 2. os arquivos de verdade */
console.log('\no package-lock.json desta cópia');

var achadas = divergencias(pkg, lock);
conferir('package.json ' + pkg.name + '@' + pkg.version + ' e o lock descrevem o mesmo pacote',
  achadas.length === 0, achadas.length + ' campo(s) diferente(s)');

if (achadas.length) {
  console.log('');
  achadas.forEach(function (d) {
    console.log('  ' + d.campo + ': package.json diz ' + JSON.stringify(d.noPkg)
      + ', o lock diz ' + JSON.stringify(d.noLock));
  });
  console.log('');
  console.log('Como resolver: ' + CONSERTO);
  console.log('  Ele reescreve só o package-lock.json, sem tocar no node_modules. Confira com');
  console.log('  `git diff package-lock.json` que só mudaram os campos acima e commite o lock');
  console.log('  JUNTO com o package.json: o `npm install` acerta o disco sem avisar, e o');
  console.log('  commit sai sem o lock se ele não entrar no `git add`.');
  process.exit(1);
}

console.log('\nok: package.json e package-lock.json descrevem ' + pkg.name + ' ' + pkg.version + '.');
