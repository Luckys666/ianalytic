const path = require('path');
const { spawn } = require('child_process');
const { preparar } = require('./app/nucleo/instalacao-portatil');

try {
  const i = process.argv.indexOf('--migrar-de');
  const raiz = preparar(__dirname, undefined, i >= 0 ? process.argv[i + 1] : undefined);
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(__dirname, 'navegadores');
  process.env.PATH = path.dirname(process.execPath) + path.delimiter + (process.env.PATH || '');
  const filho = spawn(process.execPath, [path.join(raiz, 'abrir-painel.js')], {
    cwd: raiz, stdio: 'inherit', env: process.env
  });
  filho.on('error', e => { console.error(e.message); process.exitCode = 1; });
  filho.on('exit', codigo => { process.exitCode = codigo === null ? 1 : codigo; });
} catch (e) {
  console.error('Não foi possível preparar o IAnalytic: ' + e.message);
  console.error('Feche o painel e o navegador da busca e tente novamente. A pasta antiga foi preservada.');
  process.exitCode = 1;
}
