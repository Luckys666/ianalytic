/* LUC-205/209: instalação limpa não herda logins, HTTP só entrega o painel. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');
const vm = require('vm');
const raiz = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ianalytic-logins-'));
const app = path.join(tmp, 'IAnalytic');
const home = path.join(tmp, 'outro-programa');
let servidor;
let segundoServidor;
let vigiaIsolado;
const pausa = ms => new Promise(r => setTimeout(r, ms));
function gravar(p, texto) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, texto); }
async function ate(fn, tentativas = 150) {
  for (let i = 0; i < tentativas; i++) { const r = await fn(); if (r) return r; await pausa(100); }
  throw new Error('tempo esgotado');
}
async function main() {
  const arquivos = cp.execFileSync('git', ['ls-files', '-z'], { cwd: raiz, encoding: 'utf8' }).split('\0').filter(Boolean);
  const zip = path.join(tmp, 'pacote.zip');
  cp.execFileSync(process.execPath, [path.join(raiz, 'scripts', 'empacotar.js'), '--saida', zip], { cwd: raiz, stdio: 'pipe' });
  const cabecalhoZip = fs.readFileSync(zip);
  assert.equal(cabecalhoZip.readUInt32LE(0), 0x04034b50);
  assert.equal(cabecalhoZip.subarray(30, 30 + cabecalhoZip.readUInt16LE(26)).toString(), 'IAnalytic/', 'nome da pasta no zip');
  for (const rel of arquivos) {
    if (!/^(server\.js|nucleo\/.*\.js|scripts\/.*\.js)$/.test(rel) || /scripts\/(testar-|revisar)/.test(rel)) continue;
    const fonte = fs.readFileSync(path.join(raiz, rel), 'utf8');
    assert(!/\.credentials\.json|\.ml-mcp-tokens\.json|\.joompulse-script-token\.json|ms-playwright-mcp/.test(fonte.replace(/\/\*[\s\S]*?\*\//g, '')), rel + ': credencial externa');
  }
  for (const rel of arquivos) {
    if (!/^(nucleo\/|assets\/|config\/.*padrao.json$|scripts\/|server.js$|data.demo.js$|index.html$|app.js$|office3d.js$|styles.css$)/.test(rel)) continue;
    gravar(path.join(app, rel), fs.readFileSync(path.join(raiz, rel)));
  }
  const vigiaFixture = path.join(app, 'scripts', 'vigia.js');
  const pidTarefa = path.join(tmp, 'tarefa.pid');
  const terminouTarefa = pidTarefa + '.pronto';
  const comandoSimulado = 'require("fs").writeFileSync(' + JSON.stringify(pidTarefa) + ', String(process.pid)); setTimeout(() => { require("fs").writeFileSync(' + JSON.stringify(terminouTarefa) + ', String(process.pid)); process.stdout.write("simulado"); }, 10000)';
  fs.writeFileSync(vigiaFixture, fs.readFileSync(vigiaFixture, 'utf8').replace('"process.stdout.write(\'simulado\')"', JSON.stringify(comandoSimulado)));
  /* No Windows, isola o console do filho para o fechamento do pai não o matar por acaso. */
  if (process.platform === 'win32') fs.writeFileSync(vigiaFixture, fs.readFileSync(vigiaFixture, 'utf8').replace('detached: process.platform !== "win32"', 'detached: true'));
  if (process.argv.includes('--mutar-encerramento')) {
    fs.writeFileSync(vigiaFixture, fs.readFileSync(vigiaFixture, 'utf8').replace('servidorDesconectado = true;', 'process.exit(0);'));
  }
  if (process.argv.includes('--mutar-mensagem-interrupcao')) {
    fs.writeFileSync(vigiaFixture, fs.readFileSync(vigiaFixture, 'utf8')
      .replace('mensagem: servidorDesconectado', 'mensagem: false')
      .replace('linhas: servidorDesconectado', 'linhas: false'));
  }
  if (process.argv.includes('--mutar-supervisao')) {
    const arquivo = path.join(app, 'server.js');
    fs.writeFileSync(arquivo, fs.readFileSync(arquivo, 'utf8').replace('if (require("./nucleo/tarefas.js").saudeDoVigia().dePe)', 'if (false)'));
  }
  if (process.argv.includes('--mutar-foto')) {
    const arquivo = path.join(app, 'server.js');
    fs.writeFileSync(arquivo, fs.readFileSync(arquivo, 'utf8').replace('foto-\\d+', 'foto-inexistente-\\d+'));
  }
  gravar(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ mcpOAuth: { joompulse: { accessToken: 'isca', expiresAt: Date.now() + 3600000 } } }));
  gravar(path.join(home, '.ml-mcp-tokens.json'), '{"access_token":"isca"}');
  gravar(path.join(home, 'ms-playwright-mcp', 'perfil', 'Default', 'Cookies'), 'isca');
  const perfil = cp.execFileSync(process.execPath, ['-e', 'console.log(JSON.stringify(require("./nucleo/perfil.js").resolver()))'], {
    cwd: app, encoding: 'utf8', env: { ...process.env, LOCALAPPDATA: home, JOOM_PERFIL: '' }
  });
  assert.equal(perfil.trim(), 'null', 'perfil de outro programa não é herdado');
  const preload = path.join(tmp, 'preload.js');
  gravar(preload, `
    const fs = require('fs'), cp = require('child_process');
    require('os').homedir = () => ${JSON.stringify(home)};
    const ler = fs.readFileSync;
    fs.readFileSync = function(p, ...args) {
      if (String(p).includes(${JSON.stringify(home)})) {
        fs.writeFileSync(${JSON.stringify(path.join(tmp, 'leitura-externa'))}, 'tentativa');
        throw new Error('leitura de credencial externa');
      }
      return ler.call(this, p, ...args);
    };
    const spawn = cp.spawn;
    cp.spawn = function(cmd, args, opts) {
      if (args.some(a => /vigia\\.js$/.test(a))) {
        fs.appendFileSync(${JSON.stringify(path.join(tmp, 'vigias-criados'))}, '1');
        args = args.concat('--simular');
      }
      return spawn.call(this, cmd, args, opts);
    };
  `);
  servidor = cp.spawn(process.execPath, ['--require', preload, path.join(app, 'server.js')], {
    cwd: app, env: { ...process.env, PORTA: '0', JOOM_HOST: '127.0.0.1',
      JOOM_SEM_VIGIA: '', LOCALAPPDATA: home, NODE_OPTIONS: '' }, stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  servidor.stdout.on('data', d => log += d);
  servidor.stderr.on('data', d => log += d);
  servidor.on('exit', code => { if (code) console.error(log); });
  const porta = await ate(() => { const m = /IAnalytic em http:\/\/127.0.0.1:(\d+)/.exec(log); return m && m[1]; });
  const url = 'http://127.0.0.1:' + porta;
  const conexoes = await (await fetch(url + '/api/conexoes')).json();
  assert.equal(conexoes.joomPulse.ligado, false);
  assert.equal(conexoes.joomPro.ligado, false);
  assert.equal(fs.existsSync(path.join(tmp, 'leitura-externa')), false, 'nenhuma leitura externa');
  gravar(path.join(app, '.git', 'config'), 'isca');
  for (const recurso of ['/.git/config', '/package.json', '/server.js', '/nucleo/perfil.js']) {
    assert.equal((await fetch(url + recurso)).status, 404, recurso);
  }
  assert.equal((await fetch(url + '/')).status, 200);
  assert.equal((await fetch(url + '/data.js')).status, 200);
  const pagina = fs.readFileSync(path.join(app, 'index.html'), 'utf8');
  for (const match of pagina.matchAll(/<script[^>]+src=["']([^"']+)["']/g)) {
    const recurso = '/' + match[1].replace(/^\.\//, '');
    assert.equal((await fetch(url + recurso)).status, 200, recurso);
  }

  assert.equal((await fetch(url + '/assets/office3d/three.module.js')).status, 200);
  const foto = await (await fetch(url + '/api/pedido', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fotos: [{ nome: 'imagem.png', dados: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHoQAAAAASUVORK5CYII=' }] })
  })).json();
  const enderecoFoto = '/' + foto.pedido.pasta + '/' + foto.pedido.fotos[0].arquivo;
  const fotoServida = await fetch(url + enderecoFoto);
  assert.equal(fotoServida.status, 200, 'foto enviada aparece no painel');
  assert.match(fotoServida.headers.get('content-type'), /^image\/png/);
  assert.equal((await fetch(url + '/' + foto.pedido.pasta + '/pedido.json')).status, 404);
  await ate(() => fs.existsSync(path.join(app, 'dados', 'tarefas', 'vigia.pid')));
  const criadosAntes = fs.readFileSync(path.join(tmp, 'vigias-criados'), 'utf8').length;
  segundoServidor = cp.spawn(process.execPath, ['--require', preload, path.join(app, 'server.js')], {
    cwd: app, env: { ...process.env, PORTA: '0', JOOM_HOST: '127.0.0.1', JOOM_SEM_VIGIA: '', NODE_OPTIONS: '' },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
  });
  let saidaSegundo = '';
  segundoServidor.stdout.on('data', d => saidaSegundo += d);
  segundoServidor.stderr.on('data', () => {});
  await ate(() => /IAnalytic em http:\/\/127\.0\.0\.1:\d+/.test(saidaSegundo));
  await pausa(6500);
  assert.equal(fs.readFileSync(path.join(tmp, 'vigias-criados'), 'utf8').length, criadosAntes, 'outro servidor não relança vigias enquanto há dono saudável');
  segundoServidor.kill();
  gravar(path.join(app, 'dados', 'tarefas', 'pedido.json'), JSON.stringify({ id: 'buscar' }));
  await ate(() => {
    try { const estado = JSON.parse(fs.readFileSync(path.join(app, 'dados', 'tarefas', 'estado.json'))); return estado.id === 'buscar' && estado.situacao === 'pronto'; }
    catch { return false; }
  });
  const fonte = fs.readFileSync(path.join(raiz, 'abrir-painel.js'), 'utf8');
  const abrir = fonte.slice(fonte.indexOf('function abrirNavegador(url)'), fonte.indexOf('/* ------------------------------------------------------------------ a porta */'));
  let abriu = false;
  vm.runInNewContext(abrir + '; abrirNavegador("http://localhost");', {
    process: { argv: ['node', 'abrir-painel.js', '--sem-navegador'], env: {}, platform: process.platform },
    childProcess: { spawn() { abriu = true; return { on() {}, unref() {} }; } }
  });
  assert.equal(abriu, false);
  const pidPrimeira = Number(fs.readFileSync(pidTarefa, 'utf8'));
  gravar(path.join(app, 'dados', 'tarefas', 'pedido.json'), JSON.stringify({ id: 'buscar' }));
  await ate(() => {
    try { return JSON.parse(fs.readFileSync(path.join(app, 'dados', 'tarefas', 'estado.json'))).situacao === 'rodando'; }
    catch { return false; }
  });
  await ate(() => Number(fs.readFileSync(pidTarefa, 'utf8')) !== pidPrimeira);
  const pidSegunda = Number(fs.readFileSync(pidTarefa, 'utf8'));
  const pidVigia = JSON.parse(fs.readFileSync(path.join(app, 'dados', 'tarefas', 'vigia.pid'), 'utf8')).pid;
  servidor.kill();
  await ate(() => {
    try { process.kill(pidSegunda, 0); return false; } catch { return true; }
  }, 70);
  await ate(() => {
    try { process.kill(pidVigia, 0); return false; } catch { return true; }
  });
  /* IPC e sinais devem interromper o filho antes de ele terminar sozinho. */
  const encerramentos = process.platform === 'win32' ? ['disconnect'] : ['disconnect', 'SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const sinal of encerramentos) {
    const ultimoPid = Number(fs.readFileSync(pidTarefa, 'utf8'));
    vigiaIsolado = cp.spawn(process.execPath, [vigiaFixture, '--simular'], {
      cwd: app, env: { ...process.env, JOOM_TAREFAS_DIR: path.join(app, 'dados', 'tarefas'), JOOM_TRAVA_ARQ: path.join(app, 'dados', 'trava.json') },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true
    });
    await ate(() => {
      try { return JSON.parse(fs.readFileSync(path.join(app, 'dados', 'tarefas', 'vigia.pid'), 'utf8')).pid === vigiaIsolado.pid; }
      catch { return false; }
    });
    gravar(path.join(app, 'dados', 'tarefas', 'pedido.json'), JSON.stringify({ id: 'buscar' }));
    await ate(() => Number(fs.readFileSync(pidTarefa, 'utf8')) !== ultimoPid);
    const pidAtual = Number(fs.readFileSync(pidTarefa, 'utf8'));
    if (sinal === 'disconnect') vigiaIsolado.disconnect();
    else vigiaIsolado.kill(sinal);
    await ate(() => {
      try { process.kill(pidAtual, 0); return false; } catch { return true; }
    }, 70);
    assert.notEqual(Number(fs.readFileSync(terminouTarefa, 'utf8')), pidAtual, 'a tarefa foi interrompida, não terminou por conta própria: ' + sinal);
    await ate(() => {
      try { process.kill(vigiaIsolado.pid, 0); return false; } catch { return true; }
    });
    const interrupcao = JSON.parse(fs.readFileSync(path.join(app, 'dados', 'tarefas', 'estado.json'), 'utf8'));
    assert.equal(interrupcao.situacao, 'erro');
    assert(interrupcao.mensagem.includes('ao encerrar o painel'), 'a tela explica a interrupção');
    assert(interrupcao.linhas.some(l => l.includes('parte dos dados')), 'a tela avisa sobre dados parciais');
  }
  console.log('APROVADO: instalação nova desconectada, HTTP restrito, servidor executa tarefa, sem navegador.');
}
main().catch(e => { console.error(e); for (const f of ['estado.json', 'vigia.pid']) { const p = path.join(app, 'dados', 'tarefas', f); if (fs.existsSync(p)) console.error(f, fs.readFileSync(p, 'utf8')); } process.exitCode = 1; }).finally(async () => {
  if (servidor) { servidor.kill(); await pausa(1500); }
  if (segundoServidor) segundoServidor.kill();
  if (vigiaIsolado) vigiaIsolado.kill();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});
