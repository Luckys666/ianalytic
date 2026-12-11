/* A instalação mantém o programa original intacto e executa uma cópia por usuário.
 * Assim todos os scripts legados continuam usando a mesma raiz para seus dados. */
const fs = require('fs');
const path = require('path');

function raizDados(env = process.env) {
  if (!env.APPDATA) throw new Error('APPDATA não definido. Entre em uma sessão Windows para abrir o IAnalytic.');
  return path.join(env.APPDATA, 'IAnalytic');
}

function copiarAusentes(origem, destino) {
  if (!fs.existsSync(origem)) return;
  const stat = fs.lstatSync(origem);
  if (stat.isSymbolicLink()) return;
  if (stat.isDirectory()) {
    fs.mkdirSync(destino, { recursive: true });
    for (const nome of fs.readdirSync(origem)) copiarAusentes(path.join(origem, nome), path.join(destino, nome));
  } else if (!fs.existsSync(destino)) {
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.copyFileSync(origem, destino, fs.constants.COPYFILE_EXCL);
  }
}

function migrar(origem, destino) {
  if (path.resolve(origem) === path.resolve(destino)) return;
  const marca = path.join(destino, '.migracoes.json');
  const chave = path.resolve(origem).toLowerCase();
  const feitas = fs.existsSync(marca) ? JSON.parse(fs.readFileSync(marca, 'utf8')) : [];
  if (feitas.includes(chave)) return;
  const fontes = ['dados', '_browser_profile', 'img', 'data.js', 'config', 'scripts/sessao.json',
    'scripts/sessao-pulse.json', 'scripts/pool-sessoes.json'];
  if (!fontes.some(nome => fs.existsSync(path.join(origem, nome)))) return;
  fs.mkdirSync(destino, { recursive: true });
  for (const nome of ['dados', 'img', 'data.js']) {
    copiarAusentes(path.join(origem, nome), path.join(destino, nome));
  }
  const perfilOrigem = path.join(origem, '_browser_profile');
  const perfilDestino = path.join(destino, '_browser_profile');
  if (fs.existsSync(perfilOrigem)) {
    if (fs.existsSync(perfilDestino)) {
      console.log('Migração: o perfil atual foi preservado; o perfil antigo não foi misturado.');
    } else {
      const temporario = fs.mkdtempSync(path.join(destino, '.perfil-migracao-'));
      try {
        copiarAusentes(perfilOrigem, temporario);
        fs.renameSync(temporario, perfilDestino);
      } finally { fs.rmSync(temporario, { recursive: true, force: true }); }
    }
  }
  const config = path.join(origem, 'config');
  if (fs.existsSync(config)) for (const nome of fs.readdirSync(config)) {
    if (nome.endsWith('.json') && !nome.endsWith('.padrao.json')) {
      copiarAusentes(path.join(config, nome), path.join(destino, 'config', nome));
    }
  }
  for (const nome of ['sessao.json', 'sessao-pulse.json', 'pool-sessoes.json']) {
    copiarAusentes(path.join(origem, 'scripts', nome), path.join(destino, 'scripts', nome));
  }
  feitas.push(chave);
  const temporaria = marca + '.tmp';
  fs.writeFileSync(temporaria, JSON.stringify(feitas));
  fs.renameSync(temporaria, marca);
  console.log('Migração concluída: dados, imagens, configurações e sessões existentes preservados. Origem: ' + origem);
}

function preparar(pacote, destino = raizDados(), antiga) {
  const app = path.join(pacote, 'app');
  const arquivos = JSON.parse(fs.readFileSync(path.join(pacote, 'manifesto.json'), 'utf8'));
  console.log('Preparando o IAnalytic em ' + destino + '…');
  fs.mkdirSync(destino, { recursive: true });
  // Migração antes da cópia dos padrões, sem sobrescrever arquivos do usuário.
  migrar(pacote, destino);
  // O zip tem uma pasta IAnalytic: ao extrair na versão antiga, ela fica no pai.
  const pai = path.dirname(pacote);
  try {
    if (JSON.parse(fs.readFileSync(path.join(pai, 'package.json'), 'utf8')).name === 'ianalytic') {
      migrar(pai, destino);
    }
  } catch (e) {
    if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
  }
  if (antiga) migrar(antiga, destino);
  const listaAnterior = path.join(destino, '.arquivos-pacote.json');
  const anteriores = fs.existsSync(listaAnterior) ? JSON.parse(fs.readFileSync(listaAnterior, 'utf8')) : [];
  function validar(rel) {
    if (typeof rel !== 'string' || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..') ||
        /^(data\.js$|dados[\\/](?!\.gitkeep$)|img[\\/]|_browser_profile[\\/])/.test(rel) ||
        /(^|[\\/])(sessao|sessao-pulse|pool-sessoes)\.json$/.test(rel) ||
        (/^config[\\/]/.test(rel) && !rel.endsWith('.padrao.json'))) {
      throw new Error('Manifesto inválido: caminho de usuário ou fora do pacote');
    }
  }
  arquivos.forEach(validar);
  anteriores.forEach(validar);
  // Só remove arquivos que o pacote anterior gerenciava, nunca arquivos do usuário.
  for (const rel of anteriores) {
    if (!arquivos.includes(rel)) {
      const antigo = path.join(destino, rel);
      if (fs.existsSync(antigo) && !fs.lstatSync(antigo).isDirectory()) fs.unlinkSync(antigo);
    }
  }
  for (const rel of arquivos) {
    const alvo = path.join(destino, rel);
    fs.mkdirSync(path.dirname(alvo), { recursive: true });
    fs.copyFileSync(path.join(app, rel), alvo);
  }
  fs.writeFileSync(listaAnterior, JSON.stringify(arquivos));
  return destino;
}

module.exports = { raizDados, copiarAusentes, migrar, preparar };
