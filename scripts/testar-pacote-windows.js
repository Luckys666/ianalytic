/* Prova o pacote fora do checkout, sem Node no PATH. Só usa dados fictícios. */
const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const assert = require('assert');
const { spawn, execFileSync } = require('child_process');
const pacote = path.resolve(process.argv[2]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ianalytic-limpo-'));
const env = { ...process.env, APPDATA: path.join(tmp, 'perfil'),
  USERPROFILE: tmp, HOME: tmp, LOCALAPPDATA: path.join(tmp, 'local'),
  PATH: path.join(process.env.SystemRoot, 'System32'),
  JOOM_SEM_NAVEGADOR: '1', JOOM_CHROME: '',
  JOOM_SEM_AUTOINSTALL: '1', PLAYWRIGHT_BROWSERS_PATH: path.join(pacote, 'navegadores') };
const node = path.join(pacote, 'runtime', 'node.exe');
const entrada = path.join(pacote, 'abrir-portatil.js');
let filho;
async function main() {
  assert(!env.PATH.toLowerCase().includes('node'));
  // O atalho ainda exige porta explícita; reserva efêmera e identidade na resposta.
  const porta = await new Promise((resolve, reject) => {
    const s = net.createServer(); s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
  env.PORTA = String(porta);
  const endereco = 'http://127.0.0.1:' + porta;
  const raiz = path.join(env.APPDATA, 'IAnalytic');
  filho = spawn('"' + path.join(pacote, 'IAnalytic.cmd') + '"', [], {
    shell: process.env.ComSpec, env, cwd: tmp, stdio: 'inherit'
  });
  filho.on('error', e => console.error(e));
  let respondeu = false;
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(endereco);
      const identidade = require('../nucleo/painel-na-porta').identidadeDaPasta(raiz);
      if (r.ok && r.headers.get('x-ianalytic-pasta') === identidade && (await r.text()).includes('IAnalytic')) { respondeu = true; break; }
    } catch (e) { /* aguarda a cópia e a porta */ }
    await new Promise(r => setTimeout(r, 500));
  }
  assert(respondeu, 'O painel não abriu no perfil limpo');
  const navegador = execFileSync(node, ['-e', 'console.log(require("./nucleo/browser").exigirCaminho())'],
    { cwd: raiz, env, encoding: 'utf8' }).trim();
  assert(navegador.startsWith(pacote), 'O navegador deve vir do pacote');
  const { chromium } = require(path.join(raiz, 'node_modules', 'playwright-core'));
  const perfil = path.join(raiz, '_browser_profile');
  const ctx = await chromium.launchPersistentContext(perfil, { executablePath: navegador, headless: true });
  try {
    const pagina = await ctx.newPage();
    await pagina.goto(endereco);
    assert((await pagina.title()).length > 0);
  } finally { await ctx.close(); }
  fs.writeFileSync(path.join(raiz, 'dados', 'prova-reinstalacao.txt'), 'preservar');
  fs.writeFileSync(path.join(perfil, 'prova-login.txt'), 'preservar perfil');
  // Mesmo preparador usado ao abrir uma instalação nova sobre a anterior.
  execFileSync(node, ['-e', 'require("./app/nucleo/instalacao-portatil").preparar(process.cwd())'],
    { cwd: pacote, env });
  assert.equal(fs.readFileSync(path.join(raiz, 'dados', 'prova-reinstalacao.txt'), 'utf8'), 'preservar');
  assert.equal(fs.readFileSync(path.join(perfil, 'prova-login.txt'), 'utf8'), 'preservar perfil');
  console.log('APROVADO: painel e Chromium do pacote, PATH sem Node, perfil e dados preservados.');
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => {
  if (filho && filho.pid) {
    try { execFileSync('taskkill.exe', ['/pid', String(filho.pid), '/T', '/F'], { stdio: 'ignore' }); }
    catch (e) { /* já terminou */ }
  }
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  } catch (e) {
    // O navegador padrão aberto pelo atalho pode sobreviver ao painel e manter
    // seu perfil temporário ocupado. O runner descarta esse diretório no fim.
    if (!['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e;
    console.warn('Limpeza temporária adiada: navegador padrão ainda usa ' + tmp);
  }
});
