/* office3d.js — 3D COMPLETO: dois escritórios (JoomPulse/JoomPro), 11 estações,
   4 personas; cadeira vazia quando pendente → boneco CAI do teto ao ativar →
   senta digitando; ✓ ao concluir. Ligado a /api/progresso (mock em scene3d.html). */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const mount = document.getElementById('pixel-cena');
const _st = document.getElementById('status3d'); if (_st) _st.remove();
const W = mount.clientWidth || 1100, H = 380;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W, H); renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
mount.style.position = 'relative';
mount.appendChild(renderer.domElement);

/* camada de etiquetas HTML (sempre nítidas/legíveis) */
const labelLayer = document.createElement('div');
labelLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden';
mount.appendChild(labelLayer);
function makeHtmlLabel(text, emoji) {
  const d = document.createElement('div');
  d.style.cssText = 'position:absolute;transform:translate(-50%,-50%);background:rgba(17,23,31,.9);color:#fff;font:700 11px "Public Sans",system-ui;padding:2px 6px;border-radius:8px;white-space:nowrap;box-shadow:0 1px 5px rgba(0,0,0,.28);display:flex;align-items:center;gap:4px';
  d.innerHTML = '<span style="font-size:12px">' + emoji + '</span><span>' + text + '</span>';
  const chk = document.createElement('span');
  chk.textContent = '✓';
  chk.style.cssText = 'display:none;width:15px;height:15px;border-radius:50%;background:#35a06a;color:#fff;align-items:center;justify-content:center;font-size:10px';
  d.appendChild(chk); d._chk = chk;
  labelLayer.appendChild(d); return d;
}

const scene = new THREE.Scene(); scene.background = new THREE.Color(0xe9edf2);
const camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 200);
const LOOK = new THREE.Vector3(0.4, 1.95, -2.7);
camera.position.set(0.4, 5.26, 9.16); camera.lookAt(LOOK);   // ângulo/zoom escolhido pelo usuário
/* câmera TRAVADA no zoom/ângulo escolhido */
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(LOOK);
controls.enabled = false;

scene.add(new THREE.HemisphereLight(0xffffff, 0xc2c8d2, 0.72));
const key = new THREE.DirectionalLight(0xffffff, 1.9); key.position.set(6, 13, 8); key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 1; key.shadow.camera.far = 60;
key.shadow.camera.left = -18; key.shadow.camera.right = 18; key.shadow.camera.top = 14; key.shadow.camera.bottom = -14;
key.shadow.radius = 5; key.shadow.bias = -0.0004; scene.add(key);
const fill = new THREE.DirectionalLight(0xdfe8ff, 0.4); fill.position.set(-7, 5, 5); scene.add(fill);

/* util */
function at(o, x, y, z) { o.position.set(x, y, z); return o; }
function rbox(w, h, d, color, r = 0.05, rough = 0.72, metal = 0) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
  m.castShadow = true; m.receiveShadow = true; return m;
}
function roundRectC(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
function labelSprite(text, emoji) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 84; const x = c.getContext('2d');
  x.fillStyle = 'rgba(20,26,34,0.86)'; roundRectC(x, 4, 12, 312, 60, 14); x.fill();
  x.textBaseline = 'middle'; x.textAlign = 'left';
  x.font = '40px system-ui'; x.fillText(emoji, 18, 44);
  x.fillStyle = '#fff'; x.font = '600 30px Public Sans, system-ui'; x.fillText(text, 72, 45);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false }));
  s.scale.set(1.4, 0.37, 1); return s;   // rótulo menor
}
function checkSprite() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#35a06a'; x.beginPath(); x.arc(32, 32, 28, 0, 7); x.fill();
  x.strokeStyle = '#fff'; x.lineWidth = 7; x.lineCap = 'round'; x.beginPath(); x.moveTo(20, 33); x.lineTo(29, 43); x.lineTo(45, 22); x.stroke();
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false }));
  s.scale.set(0.5, 0.5, 1); return s;
}
function signTexture(text, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 150; const x = c.getContext('2d');
  x.fillStyle = color; roundRectC(x, 6, 6, 500, 138, 22); x.fill();
  x.fillStyle = '#fff'; x.font = '800 78px Schibsted Grotesk, system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 256, 78);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------- personagem ---------- */
function makeCharacter({ skin = 0xf0c9a6, hair = 0x141414, shirt = 0xd64541, pants = 0x2f3a4a, glasses = null, longHair = false }) {
  const g = new THREE.Group();
  g.add(at(rbox(0.6, 0.34, 0.5, pants), 0, 0.72, 0));
  [-0.16, 0.16].forEach(x => {
    g.add(at(rbox(0.22, 0.2, 0.5, pants), x, 0.62, 0.28));
    g.add(at(rbox(0.2, 0.5, 0.2, pants), x, 0.3, 0.5));
    g.add(at(rbox(0.22, 0.14, 0.3, 0x2a2320), x, 0.08, 0.6));
  });
  g.add(at(rbox(0.64, 0.68, 0.4, shirt), 0, 1.18, 0));
  g.add(at(rbox(0.2, 0.14, 0.2, skin), 0, 1.56, 0));
  const head = at(rbox(0.5, 0.52, 0.48, skin, 0.14), 0, 1.86, 0.02); g.add(head);
  g.add(at(rbox(0.54, 0.22, 0.52, hair, 0.12), 0, 2.06, 0));
  g.add(at(rbox(0.54, longHair ? 0.56 : 0.24, 0.2, hair, 0.1), 0, longHair ? 1.74 : 1.94, -0.22));
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 0.4 });
  [-0.11, 0.11].forEach(x => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 12), eyeMat); e.position.set(x, 1.92, 0.25); g.add(e); });
  // orelhas
  const skinDark = new THREE.Color(skin).multiplyScalar(0.9).getHex();
  [-0.27, 0.27].forEach(x => g.add(at(rbox(0.07, 0.15, 0.14, skin, 0.03), x, 1.86, 0.0)));
  // nariz
  g.add(at(rbox(0.09, 0.12, 0.08, skinDark, 0.03), 0, 1.82, 0.27));
  // boca
  g.add(at(rbox(0.18, 0.045, 0.03, 0x9c4f45, 0.02), 0, 1.71, 0.25));
  // sobrancelhas
  [-0.11, 0.11].forEach(x => g.add(at(rbox(0.12, 0.03, 0.03, hair, 0.01), x, 1.99, 0.25)));
  if (glasses) {
    const fr = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.5, metalness: 0.3 });
    [-0.11, 0.11].forEach(x => {
      const lens = glasses === 'redondo' ? new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 8, 20), fr) : new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.13, 0.02), fr);
      lens.position.set(x, 1.9, 0.27); g.add(lens);
    });
    g.add(at(rbox(0.1, 0.02, 0.02, 0x20242c, 0.01), 0, 1.9, 0.28));
  }
  function arm(side) {
    const pivot = new THREE.Group(); pivot.position.set(side * 0.4, 1.42, 0.06);
    pivot.add(at(rbox(0.16, 0.16, 0.44, shirt), 0, -0.02, 0.2));
    pivot.add(at(rbox(0.14, 0.14, 0.4, skin), 0, -0.14, 0.42));
    pivot.add(at(rbox(0.15, 0.1, 0.16, skin, 0.04), 0, -0.24, 0.6));
    pivot.rotation.x = 0.15; g.add(pivot); return pivot;
  }
  const aL = arm(-1), aR = arm(1);
  g.userData.update = (t, typing) => {
    const s = typing ? Math.max(0, Math.sin(t * 16)) * 0.16 : 0, s2 = typing ? Math.max(0, Math.sin(t * 16 + 1.6)) * 0.16 : 0;
    aL.rotation.x = 0.15 + s; aR.rotation.x = 0.15 + s2; head.rotation.x = typing ? 0.06 : 0;
  };
  return g;
}

/* ---------- estação (cadeira + boneco + mesa + monitor de frente) ---------- */
function makeStation(persona) {
  const grp = new THREE.Group();
  grp.add(at(rbox(0.6, 0.12, 0.56, 0x3a4453), 0, 0.66, 0.05));
  grp.add(at(rbox(0.58, 0.7, 0.1, 0x323b49), 0, 1.05, -0.24));
  [[-0.24, -0.16], [0.24, -0.16], [-0.24, 0.26], [0.24, 0.26]].forEach(([x, z]) => grp.add(at(rbox(0.07, 0.62, 0.07, 0x2a3038), x, 0.33, z)));
  const ch = makeCharacter(persona); ch.position.set(0, 0.02, 0.05); grp.add(ch);
  const desk = new THREE.Group();
  desk.add(at(rbox(1.5, 0.1, 0.7, 0x9b6b3f, 0.03, 0.6), 0, 0.94, 0.95));
  [[-0.65, 0.66], [0.65, 0.66], [-0.65, 1.24], [0.65, 1.24]].forEach(([x, z]) => desk.add(at(rbox(0.09, 0.94, 0.09, 0x6f4a28), x, 0.47, z)));
  desk.add(at(rbox(0.62, 0.04, 0.22, 0xd3d8de, 0.02), 0, 1.0, 0.74));
  desk.add(at(rbox(0.08, 0.04, 0.12, 0xc2c8d0, 0.02), 0.45, 1.0, 0.74));
  desk.add(at(rbox(0.1, 0.22, 0.1, 0x33383f), 0, 1.11, 1.15));
  const monitor = new THREE.Group(); monitor.position.set(0, 1.42, 1.16); monitor.rotation.x = 0.22;
  monitor.add(rbox(0.82, 0.5, 0.05, 0x22262d, 0.03));
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x0b0e12, emissive: 0x0b0e12, emissiveIntensity: 1, roughness: 0.35 });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.42), screenMat); screen.position.set(0, 0, -0.03); screen.rotation.y = Math.PI; monitor.add(screen);
  desk.add(monitor); grp.add(desk);
  const glow = new THREE.PointLight(0x59d69a, 0, 2.2, 2); glow.position.set(0, 1.5, 0.5); grp.add(glow);
  grp.userData = { ch, screenMat, glow, anim: { shown: false, drop: -1, init: false } };
  return grp;
}

/* ---------- etapas / personas ---------- */
const PERSONAS = [
  { hair: 0x141414, shirt: 0xd64541, pants: 0x2f3a4a, glasses: null, longHair: true },
  { hair: 0xd23b28, shirt: 0x2a9d8f, pants: 0x33384a, glasses: null, longHair: true },
  { hair: 0x141414, shirt: 0xe08a2e, pants: 0x2f3a4a, glasses: 'quad' },
  { hair: 0x3a2a1a, shirt: 0x8257d6, pants: 0x2f3a4a, glasses: 'redondo' },
];
const ET = [
  { chave: 'recebido', sala: 'pulse', rot: 'Pedido', emoji: '📥', p: 0 },
  { chave: 'modo', sala: 'pulse', rot: 'Modo', emoji: '🧭', p: 1 },
  { chave: 'filtro', sala: 'pulse', rot: 'Filtro', emoji: '🔎', p: 2 },
  { chave: 'anuncios', sala: 'pulse', rot: 'Anúncios', emoji: '🏷️', p: 3 },
  { chave: 'venda', sala: 'pulse', rot: 'Preço & demanda', emoji: '💰', p: 0 },
  { chave: 'viabilidade', sala: 'pro', rot: 'Custo-teto', emoji: '🎯', p: 1 },
  { chave: 'imagem', sala: 'pro', rot: 'Busca imagem', emoji: '🖼️', p: 2 },
  { chave: 'identidade', sala: 'pro', rot: 'Conferência', emoji: '🧐', p: 3 },
  { chave: 'variantes', sala: 'pro', rot: 'Variantes', emoji: '🎨', p: 0 },
  { chave: 'painel', sala: 'pro', rot: 'Painel', emoji: '📊', p: 1 },
];
/* obs: a chave 'roi' do /api/progresso é IGNORADA de propósito (não é etapa real —
   era só o "cálculo de custo pronto" com nome legado). Ver etapas-lista.js. */

/* ---------- escritórios ---------- */
const SIGNS = [];
function loadLogoSign(sign, url, bg, cropFrac) {
  const img = new Image();
  img.onload = () => {
    const iw = img.width, ih = img.height, cy = Math.round(ih * cropFrac), ch2 = ih - cy * 2;
    const cw = 620, sh = Math.round(cw * ch2 / iw), pad = 30;
    const c = document.createElement('canvas'); c.width = cw + pad * 2; c.height = sh + pad * 2;
    const x = c.getContext('2d');
    x.fillStyle = bg; roundRectC(x, 4, 4, c.width - 8, c.height - 8, 30); x.fill();
    x.drawImage(img, 0, cy, iw, ch2, pad, pad, cw, sh);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    sign.material.map = t; sign.material.needsUpdate = true;
    const ar = c.width / c.height, hh = 1.75; sign.scale.set(hh * ar, hh, 1);
  };
  img.src = url;
}
function room(cx, w, floorColor, wallColor, logoUrl, bg, cropFrac) {
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(w, 12), new THREE.MeshStandardMaterial({ color: floorColor, roughness: 0.96 }));
  fl.rotation.x = -Math.PI / 2; fl.position.set(cx, 0, -2.6); fl.receiveShadow = true; scene.add(fl);
  const wall = at(rbox(w, 6.2, 0.4, wallColor, 0.02, 1), cx, 3.1, -7.7); scene.add(wall);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true }));
  sign.position.set(cx, 3.75, -7.48); scene.add(sign); SIGNS.push(sign);
  loadLogoSign(sign, logoUrl, bg, cropFrac);
}
room(-5.0, 9.8, 0xd8b578, 0xf0e6cf, 'assets/office3d/logos/joompulse.png', '#ffffff', 0.04);
room(5.0, 10.2, 0xaebfe6, 0xe8edf6, 'assets/office3d/logos/joompro.jpg', '#1f1f1f', 0.30);
scene.add(at(rbox(0.3, 6.2, 12, 0xdfe3ea, 0.05, 1), 0.0, 3.1, -2.6));       // divisória central
// paredes laterais (fecham o fundo branco)
scene.add(at(rbox(0.4, 6.2, 12, 0xeadfc7, 0.05, 1), -9.9, 3.1, -2.6));       // esquerda (JoomPulse)
scene.add(at(rbox(0.4, 6.2, 12, 0xe0e5ed, 0.05, 1), 10.1, 3.1, -2.6));       // direita (JoomPro)

/* posições das estações */
const layout = {
  pulse: [[-8.4, 0], [-5.0, 0], [-1.6, 0], [-6.7, -4.6], [-3.3, -4.6]],
  pro: [[1.6, 0], [5.0, 0], [8.4, 0], [3.3, -4.6], [6.7, -4.6]],
};
const idxBy = { pulse: 0, pro: 0 };
const stations = {};
ET.forEach(e => {
  const pos = layout[e.sala][idxBy[e.sala]++];
  const s = makeStation(PERSONAS[e.p]); s.position.set(pos[0], 0, pos[1]); scene.add(s);
  const lab = makeHtmlLabel(e.rot, e.emoji);
  stations[e.chave] = { grp: s, etapa: e, label: lab, anchor: new THREE.Vector3(pos[0], 2.42, pos[1] + 0.1) };
});

/* zona RECEPÇÃO (dentro do JoomPulse): demarca Pedido + Modo */
const rug = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 4.4), new THREE.MeshStandardMaterial({ color: 0xc79350, roughness: 0.92 }));
rug.rotation.x = -Math.PI / 2; rug.position.set(-6.7, 0.02, 0.35); rug.receiveShadow = true; scene.add(rug);
const recLabel = document.createElement('div');
recLabel.style.cssText = 'position:absolute;transform:translate(-50%,-50%);background:#1f7ae0;color:#fff;font:800 13px "Schibsted Grotesk",system-ui;padding:4px 13px;border-radius:20px;white-space:nowrap;box-shadow:0 2px 9px rgba(0,0,0,.32);display:flex;align-items:center;gap:5px;letter-spacing:.3px';
recLabel.innerHTML = '<span style="font-size:14px">🛎️</span>RECEPÇÃO';
labelLayer.appendChild(recLabel);
const recAnchor = new THREE.Vector3(-8.4, 3.15, 0.2);   // acima do Pedido (recepção), canto esq., sem tampar

/* ---------- estado ---------- */
const estado = { fase: null, porChave: {}, ativa: null };
let booted = false, bootSeated = false;   // 1o poll: se o pedido JA veio concluido, senta os bonecos (sem re-cair)
function aplicar(p) {
  estado.porChave = {}; (p && p.etapas || []).forEach(e => estado.porChave[e.chave] = e.estado || 'pendente');
  estado.fase = p && p.fase || null; let a = null;
  for (const e of ET) if (estado.porChave[e.chave] === 'rodando') { a = e.chave; break; }
  if (!a && estado.fase === 'rodando') for (const e of ET) { const s = estado.porChave[e.chave]; if (s !== 'feito' && s !== 'pulado') { a = e.chave; break; } }
  estado.ativa = a;
  if (!booted && p && p.etapas) { booted = true; bootSeated = (estado.fase !== 'rodando'); }
}
function poll() { fetch('/api/progresso', { cache: 'no-store' }).then(r => r.json()).then(aplicar).catch(() => { }); }
function modo(ch) { const s = estado.porChave[ch] || 'pendente'; if (s === 'rodando' || ch === estado.ativa) return 'type'; if (s === 'feito') return 'done'; if (s === 'pulado') return 'skip'; return 'wait'; }
poll(); setInterval(poll, 2500);

/* ---------- loop ---------- */
const clock = new THREE.Clock(); let t = 0;
const STAGGER = 0.75;  // atraso entre a queda de um boneco e o próximo (bem espaçado, um a um)
const DROP = 0.55;     // duração da queda de cada boneco
const WORK = 0.85;     // trabalha um tempo DEPOIS de cair, ANTES de dar aprovado (✓)
let nextDrop = 0;      // relógio de escalonamento das quedas
function animate() {
  /* ESCONDIDO, NÃO DESENHA. A seção Andamento só aparece com uma busca no ar,
     e o laço desenhava a cena (sombra suave + antialias) a cada quadro mesmo
     assim — em todas as abas. Com GPU isso não se nota; com WebGL por
     software (navegador de agente, VM, máquina sem aceleração) os quadros
     enfileiram e a tela para de pintar: em 27/08/2026 um testador anotou "a
     conferência leva ~34 s para abrir, toda vez, sem nada na tela", e em
     01/10 o mesmo clique levou de 3 s a 212 s com o 3D escondido e ~0,1 s
     sem ele. `offsetParent` é null quando a seção (ou a aba) está escondida.
     O relógio fica parado enquanto isso: ao voltar, a cena segue de onde
     estava, em vez de pular a cascata das quedas. */
  if (!mount.offsetParent) { clock.getDelta(); requestAnimationFrame(animate); return; }
  const dt = clock.getDelta(); t += dt;
  for (const k in stations) {
    const stn = stations[k], u = stn.grp.userData, a = u.anim, m = modo(k), present = (m === 'type' || m === 'done');
    /* init só APÓS o 1o poll (booted). Se o pedido veio concluido (bootSeated), os
       presentes aparecem SENTADOS e já aprovados — sem re-cair (mata o "reload
       visual"). Se rodando, todos caem em cascata conforme as etapas fecham. */
    if (!a.init) {
      if (!booted) { u.ch.visible = false; stn.label.style.opacity = '0'; continue; }  // esconde a etiqueta até o 1o poll (sem flash de label desalinhada)
      if (bootSeated && present) { a.shown = true; a.drop = -1; a.landed = -1e9; }
      else { a.shown = false; a.drop = -1; a.landed = -1; }
      a.init = true;
    }
    /* escalonar a queda: várias etapas fechando juntas caem UMA a UMA, espaçadas */
    if (present && !a.shown && a.drop < 0) { a.drop = Math.max(t, nextDrop); nextDrop = a.drop + STAGGER; }
    if (!present) { a.shown = false; a.drop = -1; a.landed = -1; }
    let dropping = false, p = 1, waiting = false;
    if (present && !a.shown) {
      if (t < a.drop) waiting = true;                          // ainda não chegou a vez dele
      else { p = (t - a.drop) / DROP; if (p >= 1) { a.shown = true; p = 1; a.landed = t; } else dropping = true; }
    }
    u.ch.visible = present && !waiting;                        // fica escondido até a sua vez de cair
    u.ch.position.y = dropping ? (7 * (1 - p * p) + 0.02 * p * p) : 0.02;
    if (present && !waiting) u.ch.userData.update(t + stn.etapa.p * 0.7, !dropping);
    const on = present && !dropping && !waiting, gv = 0.55 + Math.sin(t * 6) * 0.12;
    u.screenMat.color.setRGB(on ? 0.14 : 0.05, on ? gv : 0.06, on ? 0.3 : 0.07);
    u.screenMat.emissive.copy(u.screenMat.color); u.glow.intensity = on ? 0.8 : 0;
    /* ✓ só DEPOIS de cair E trabalhar (WORK). Cai → trabalha → aprova. Sentado no
       boot (landed=-1e9) já entra aprovado. */
    const approved = (m === 'done') && a.shown && ((t - a.landed) > WORK);
    stn.label._chk.style.display = approved ? 'inline-flex' : 'none';
    const cw = renderer.domElement.clientWidth, chh = renderer.domElement.clientHeight;
    const v = stn.anchor.clone().project(camera);
    stn.label.style.left = ((v.x * 0.5 + 0.5) * cw) + 'px';
    stn.label.style.top = ((-v.y * 0.5 + 0.5) * chh) + 'px';
    stn.label.style.opacity = present ? '1' : '0.6';
  }
  // cartaz da Recepção
  {
    const cw = renderer.domElement.clientWidth, chh = renderer.domElement.clientHeight;
    const v = recAnchor.clone().project(camera);
    recLabel.style.left = ((v.x * 0.5 + 0.5) * cw) + 'px';
    recLabel.style.top = ((-v.y * 0.5 + 0.5) * chh) + 'px';
  }
  controls.update(); renderer.render(scene, camera); requestAnimationFrame(animate);
}
animate();
function onResize() { const w = mount.clientWidth; if (!w) return; renderer.setSize(w, H); camera.aspect = w / H; camera.updateProjectionMatrix(); }
window.addEventListener('resize', onResize);
if (window.ResizeObserver) new ResizeObserver(onResize).observe(mount);   // re-mede quando a seção Andamento aparece
window.OFFICE3D = { scene, camera, controls, stations, estado };
/* pega os números da câmera atual (pra fixar) */
window.pegarCamera = function () {
  const p = camera.position, t = controls.target;
  const f = n => Math.round(n * 100) / 100;
  return `LOOK(${f(t.x)}, ${f(t.y)}, ${f(t.z)}) · position.set(${f(p.x)}, ${f(p.y)}, ${f(p.z)})`;
};
