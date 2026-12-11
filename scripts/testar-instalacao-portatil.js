const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { raizDados, migrar, preparar } = require('../nucleo/instalacao-portatil');
const Config = require('../nucleo/config');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ianalytic-portatil-'));
function gravar(rel, texto) {
  const p = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, texto);
}
try {
  const antiga = path.join(tmp, 'antiga');
  const destino = raizDados({ APPDATA: path.join(tmp, 'perfil com espaço') });
  assert.equal(destino, path.join(tmp, 'perfil com espaço', 'IAnalytic'));
  assert.throws(() => raizDados({}), /APPDATA/);
  const configAntiga = Config.naRaiz(antiga).par('custos');
  const configDestino = Config.naRaiz(destino).par('custos');
  const configPacote = Config.naRaiz(path.join(tmp, 'pacote', 'app')).par('custos');
  const relConfig = path.relative(antiga, configAntiga.ARQ);
  const relPadrao = path.relative(antiga, configAntiga.ARQ_PADRAO);
  const mutaveis = ['dados/pedidos/teste.json', relConfig,
    '_browser_profile/Default/Network/Cookies', 'scripts/sessao.json', 'data.js', 'img/foto.png'];
  for (const rel of mutaveis) gravar('antiga/' + rel, 'meu estado');
  gravar(path.relative(tmp, configAntiga.ARQ_PADRAO), 'padrão antigo');
  migrar(antiga, destino);
  for (const rel of mutaveis) assert.equal(fs.readFileSync(path.join(destino, rel), 'utf8'), 'meu estado');
  assert(!fs.existsSync(configDestino.ARQ_PADRAO));
  gravar('pacote/app/abrir-painel.js', 'versão nova');
  gravar(path.relative(tmp, configPacote.ARQ_PADRAO), 'padrão novo');
  gravar('pacote/manifesto.json', JSON.stringify(['abrir-painel.js', relPadrao]));
  preparar(path.join(tmp, 'pacote'), destino, antiga);
  fs.writeFileSync(configDestino.ARQ, 'preferência atual');
  gravar('pacote/app/abrir-painel.js', 'versão seguinte');
  preparar(path.join(tmp, 'pacote'), destino, antiga);
  assert.equal(fs.readFileSync(configDestino.ARQ, 'utf8'), 'preferência atual');
  assert.equal(fs.readFileSync(path.join(destino, 'abrir-painel.js'), 'utf8'), 'versão seguinte');
  for (const rel of mutaveis.filter(p => p !== relConfig)) {
    assert.equal(fs.readFileSync(path.join(destino, rel), 'utf8'), 'meu estado');
  }
  fs.unlinkSync(path.join(destino, 'scripts', 'sessao.json'));
  migrar(antiga, destino);
  assert(!fs.existsSync(path.join(destino, 'scripts', 'sessao.json')), 'Sessão apagada não deve ressuscitar');
  gravar('outra/_browser_profile/arquivo-de-outro-perfil', 'não misturar');
  migrar(path.join(tmp, 'outra'), destino);
  assert(!fs.existsSync(path.join(destino, '_browser_profile', 'arquivo-de-outro-perfil')));
  gravar('pacote/app/arquivo-antigo.js', 'antigo');
  gravar('pacote/manifesto.json', JSON.stringify(['abrir-painel.js', relPadrao, 'arquivo-antigo.js']));
  preparar(path.join(tmp, 'pacote'), destino);
  gravar('pacote/manifesto.json', JSON.stringify(['abrir-painel.js', relPadrao]));
  preparar(path.join(tmp, 'pacote'), destino);
  assert(!fs.existsSync(path.join(destino, 'arquivo-antigo.js')), 'Arquivo retirado do pacote deve sair');
  assert(fs.existsSync(configDestino.ARQ), 'Configuração do usuário deve ficar');
  gravar('pacote/manifesto.json', JSON.stringify(['../fora.js']));
  assert.throws(() => preparar(path.join(tmp, 'pacote'), destino), /Manifesto/);
  console.log('ok: APPDATA, migração, dados, perfil, atualização e reinstalação preservados');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
