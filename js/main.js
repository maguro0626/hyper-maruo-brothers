// ============================================================
// そらしまホップ！ Sky Island Hop
// Portrait-first side-scrolling 3D platformer (Three.js, no build).
// Sim is fixed-step 60Hz and decoupled from rendering; DOM UI over
// canvas; procedural art + audio; data-driven seeded levels.
// Research mapping: see RESEARCH.md.
// ============================================================
import * as THREE from 'three';
import { TUNING, jumpPhysics } from './tuning.js';
import { WORLDS, STAGES_PER_WORLD, generateLevel, dailyLevel, mulberry32 } from './levels.js';
import { loadSave, storeSave, exportSave, importSave, defaultSave, recordClear } from './save.js';
import { GameAudio } from './audio.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const DEBUG = new URLSearchParams(location.search).has('debug');

// ---------- save / settings ----------
let save = loadSave();
const settings = save.settings;
try {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches && !localStorage.getItem('skyhop-motion-set'))
    settings.reducedMotion = true;
} catch {}
const audio = new GameAudio(settings);
const persist = () => storeSave(save);
function haptic(ms) {
  if (settings.haptics && navigator.vibrate) { try { navigator.vibrate(ms); } catch {} }
}
function toast(msg, ms = 2400) {
  const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.add('hidden'), ms);
}

// ---------- error / context-loss handling ----------
addEventListener('error', e => showError(e.message));
addEventListener('unhandledrejection', e => showError(String(e.reason?.message || e.reason)));
function showError(msg) {
  const el = $('error-overlay');
  el.textContent = `⚠ エラーが発生しました\n${msg}\nページを再読み込みしてください。\n(${navigator.userAgent})`;
  el.classList.remove('hidden');
}

// ---------- renderer / scene ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
let dprCap = Math.min(devicePixelRatio || 1, 1.5); // adaptive, capped for mobile GPUs
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  toast('描画コンテキストが失われました。再読み込みしてください。', 6000);
});

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 0.46, 0.1, 220);
const CAM_DIST = 17;
const hemi = new THREE.HemisphereLight(0xd8f3ff, 0x8a7a5a, 1.05);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d8, 2.1);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); // tight frustum follows player
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 12, bottom: -8, near: 1, far: 60 });
sun.shadow.bias = -0.0008;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun, sun.target);

// gradient sky dome (shader, follows camera)
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color(0x7ec8f7) }, bottom: { value: new THREE.Color(0xd8f3ff) } },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 bottom;
    void main(){ float t = clamp(normalize(vP).y * 0.5 + 0.55, 0.0, 1.0);
      gl_FragColor = vec4(mix(bottom, top, pow(t, 0.8)), 1.0); }`,
});
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(160, 24, 16), skyMat);
scene.add(skyDome);
scene.fog = new THREE.Fog(0xcfeeff, 26, 85); // matched to sky horizon

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(dprCap);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // keep horizontal view width constant in portrait (and landscape)
  const tanH = (TUNING.cameraViewWidth / 2) / CAM_DIST;
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tanH / camera.aspect));
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 60));

// ---------- shared materials / helpers ----------
const mat = (color, opts = {}) => new THREE.MeshStandardMaterial(
  { color, roughness: 0.85, metalness: 0.02, ...opts });
function box(w, h, d, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.castShadow = true; m.receiveShadow = true; return m;
}
function ball(r, material, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 16), material);
  m.scale.set(sx, sy, sz); m.castShadow = true; return m;
}

// ---------- player character (procedural: courier kid + scarf) ----------
function buildPlayer() {
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body); // squash pivot at feet
  const suit = mat(0xff7a59), skin = mat(0xffd9b3), capM = mat(0x2e9cca),
    scarfM = mat(0xffd93d), dark = mat(0x2b2b3a), white = mat(0xffffff);
  const torso = ball(0.34, suit, 1, 1.12, 0.9); torso.position.y = 0.52; body.add(torso);
  const belly = ball(0.26, white, 0.9, 1, 0.55); belly.position.set(0, 0.48, 0.2); body.add(belly);
  const head = ball(0.30, skin); head.position.y = 1.02; body.add(head);
  const cap = ball(0.315, capM, 1, 0.62, 1); cap.position.y = 1.14; body.add(cap);
  const brim = box(0.34, 0.06, 0.3, capM); brim.position.set(0.3, 1.1, 0); body.add(brim);
  const pack = box(0.34, 0.44, 0.2, mat(0x58c96b)); pack.position.set(-0.05, 0.58, -0.34); body.add(pack);
  const eyes = [];
  for (const s of [-1, 1]) {
    const eye = ball(0.045, dark); eye.position.set(0.24, 1.04, s * 0.13); body.add(eye); eyes.push(eye);
    const cheek = ball(0.06, mat(0xffb3a7), 0.5, 0.7, 1); cheek.position.set(0.26, 0.93, s * 0.2); body.add(cheek);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 10), suit);
    ear.position.set(-0.08, 1.34, s * 0.16); ear.rotation.x = s * 0.25; ear.castShadow = true; body.add(ear);
  }
  const feet = [], arms = [];
  for (const s of [-1, 1]) {
    const foot = ball(0.13, dark, 1.5, 0.62, 1); foot.position.set(0.03, 0.08, s * 0.17);
    body.add(foot); feet.push(foot);
    const arm = ball(0.11, suit, 1, 1.7, 1); arm.position.set(0, 0.58, s * 0.37);
    body.add(arm); arms.push(arm);
  }
  // scarf: spring chain of segments trailing behind
  const scarfSegs = [];
  for (let i = 0; i < 5; i++) {
    const seg = box(0.24, 0.09, 0.2, scarfM);
    seg.position.set(-0.28 - i * 0.2, 0.9, 0); body.add(seg); scarfSegs.push(seg);
  }
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.78, 24, 18),
    new THREE.MeshStandardMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.28,
      roughness: 0.1, metalness: 0.1, depthWrite: false }));
  bubble.position.y = 0.62; bubble.visible = false; g.add(bubble);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24),
    new THREE.MeshBasicMaterial({ color: 0x14304a, transparent: true, opacity: 0.32, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
  scene.add(g);
  return { group: g, body, feet, arms, scarfSegs, eyes, bubble, shadow };
}
const playerMesh = buildPlayer();

// ---------- particles (pooled Points) ----------
const P_MAX = 700;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(P_MAX * 3), pCol = new Float32Array(P_MAX * 3);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const points = new THREE.Points(pGeo, new THREE.PointsMaterial({
  size: 0.17, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
points.frustumCulled = false; scene.add(points);
const particles = Array.from({ length: P_MAX }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0 }));
let pCursor = 0;
const _c = new THREE.Color();
function burst(x, y, n, color, speed = 3.4, up = 2.4, gravity = -9) {
  if (settings.reducedMotion) n = Math.ceil(n / 3);
  _c.set(color);
  for (let i = 0; i < n; i++) {
    const pi = pCursor; const p = particles[pi]; pCursor = (pCursor + 1) % P_MAX;
    const a = Math.random() * Math.PI * 2, s = speed * (0.35 + Math.random() * 0.85);
    Object.assign(p, { life: 0.45 + Math.random() * 0.5, x, y, z: (Math.random() - 0.5) * 0.7,
      vx: Math.cos(a) * s, vy: Math.abs(Math.sin(a)) * s * 0.7 + up * Math.random(),
      vz: (Math.random() - 0.5) * 1.6, g: gravity });
    const idx = pi * 3;
    pCol[idx] = _c.r; pCol[idx + 1] = _c.g; pCol[idx + 2] = _c.b;
  }
  pGeo.attributes.color.needsUpdate = true;
}
function updateParticles(dt) {
  for (let i = 0; i < P_MAX; i++) {
    const p = particles[i], j = i * 3;
    if (p.life > 0) {
      p.life -= dt; p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      pPos[j] = p.x; pPos[j + 1] = p.life > 0 ? p.y : -999; pPos[j + 2] = p.z;
    } else pPos[j + 1] = -999;
  }
  pGeo.attributes.position.needsUpdate = true;
}

// ---------- DOM popups (pooled) + coin fly-to-HUD ----------
const popupPool = [];
for (let i = 0; i < 12; i++) {
  const el = document.createElement('div'); el.className = 'popup hidden';
  $('popups').appendChild(el); popupPool.push(el);
}
let popupIdx = 0;
const _v = new THREE.Vector3();
function popup(worldX, worldY, text, color = '#fff') {
  _v.set(worldX, worldY, 0).project(camera);
  const el = popupPool[popupIdx++ % popupPool.length];
  el.textContent = text; el.style.color = color;
  el.style.left = `${(_v.x * 0.5 + 0.5) * 100}%`;
  el.style.top = `${(-_v.y * 0.5 + 0.5) * 100}%`;
  el.classList.remove('hidden');
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  setTimeout(() => el.classList.add('hidden'), 920);
}
function flyCoinToHud(worldX, worldY) {
  _v.set(worldX, worldY, 0).project(camera);
  const el = document.createElement('div');
  el.textContent = '🪙';
  el.style.cssText = `position:absolute;z-index:7;font-size:20px;pointer-events:none;
    left:${(_v.x * 0.5 + 0.5) * innerWidth}px;top:${(-_v.y * 0.5 + 0.5) * innerHeight}px;
    transition:all .55s cubic-bezier(.3,-0.2,.3,1);`;
  $('popups').appendChild(el);
  requestAnimationFrame(() => {
    const r = $('coin-count').getBoundingClientRect();
    el.style.left = `${r.left}px`; el.style.top = `${r.top}px`;
    el.style.transform = 'scale(.55)'; el.style.opacity = '0.4';
  });
  setTimeout(() => { el.remove(); $('hud-right').classList.remove('punch');
    void $('hud-right').offsetWidth; $('hud-right').classList.add('punch'); }, 570);
}

// ---------- game state ----------
const G = {
  state: 'title', // title | select | playing | paused | clear
  level: null, stageGroup: null, dynMeshes: [], enemyMeshes: [],
  coinMesh: null, gemMeshes: [], pickupMeshes: [], springMeshes: [],
  checkpointMeshes: [], goalFlag: null, clouds: null, bgIslands: null, water: null,
  time: 0, coins: 0, gems: 0, damage: 0, score: 0,
  checkpoint: null, hitstop: 0, trauma: 0, clearTimer: -1, respawnTimer: -1,
  camX: 0, camY: 2.4, groundCamY: 0, lookX: 0, titlePan: 0,
  fpsEMA: 60, settingsFrom: 'title',
};
const P = { // player sim state (x = centre, y = feet)
  x: 0, y: 0, vx: 0, vy: 0, facing: 1, grounded: false, groundPlat: null,
  coyote: 0, buffer: 0, hearts: 3, invuln: 0, shield: false,
  magnetT: 0, springShoesT: 0, glide: false,
  dashT: 0, dashCd: 0, airDashed: false, squash: 0, runPhase: 0, blinkT: 2,
};
const input = { left: false, right: false, jump: false, jumpQueued: false, dashQueued: false };

function shake(amount) { if (!settings.reducedMotion) G.trauma = Math.min(1, G.trauma + amount); }

// ---------- stage building (instancing for static geometry) ----------
function disposeStage() {
  if (!G.stageGroup) return;
  G.stageGroup.traverse(o => { o.geometry?.dispose?.(); });
  scene.remove(G.stageGroup);
  G.stageGroup = null; G.dynMeshes = []; G.enemyMeshes = [];
  G.gemMeshes = []; G.pickupMeshes = []; G.springMeshes = []; G.checkpointMeshes = [];
}
const DYNAMIC = new Set(['moving', 'buoyant', 'crumble', 'conveyor']);

function buildStage(level) {
  disposeStage();
  const W = level.theme, rng = mulberry32(level.seed ^ 0x9e3779b9);
  const g = new THREE.Group(); G.stageGroup = g; scene.add(g);
  skyMat.uniforms.top.value.set(W.sky[0]);
  skyMat.uniforms.bottom.value.set(W.sky[1]);
  scene.fog.color.set(W.fog);
  hemi.color.set(W.sky[1]); hemi.groundColor.set(W.side);

  const topMat = mat(0xffffff), sideMat = mat(0xffffff);
  const statics = level.platforms.filter(p => !DYNAMIC.has(p.type));
  const bodyIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), sideMat, statics.length);
  const topIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), topMat, statics.length);
  const coneIM = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1, 7), sideMat, statics.length);
  bodyIM.receiveShadow = bodyIM.castShadow = true;
  topIM.receiveShadow = topIM.castShadow = true;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(),
    e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const setInst = (im, i, x, y, z, sx, sy, sz, color, rotZ = 0) => {
    e.set(0, 0, rotZ); q.setFromEuler(e);
    m4.compose(v.set(x, y, z), q, sc.set(sx, sy, sz));
    im.setMatrixAt(i, m4); if (color) im.setColorAt(i, _c.set(color));
  };
  statics.forEach((p, i) => {
    const cx = p.x + p.w / 2, depth = 3.7;
    const thin = p.type === 'oneway';
    setInst(bodyIM, i, cx, p.y - (thin ? 0.16 : 0.62), 0, p.w, thin ? 0.3 : 1.0, depth,
      new THREE.Color(W.side).offsetHSL(0, 0, (rng() - 0.5) * 0.05).getHex());
    setInst(topIM, i, cx, p.y - 0.13, 0, p.w + 0.16, 0.3, depth + 0.16,
      p.type === 'ice' ? 0xdff4ff : new THREE.Color(W.top).offsetHSL(0, 0, (rng() - 0.5) * 0.06).getHex());
    setInst(coneIM, i, cx, p.y - (thin ? 1.5 : 2.15), 0, p.w * 0.92, thin ? 2.4 : 2.2, depth * 0.8,
      new THREE.Color(W.side).offsetHSL(0, 0, -0.07).getHex(), Math.PI);
  });
  g.add(bodyIM, topIM, coneIM);

  // dynamic platforms: individual meshes so they can move/shake/fall
  for (const p of level.platforms) {
    if (!DYNAMIC.has(p.type)) continue;
    const grp = new THREE.Group();
    const bodyC = p.type === 'conveyor' ? 0x4a5064 : W.side;
    const topC = p.type === 'conveyor' ? 0x2e3348 : p.type === 'crumble' ? 0xc9a06c : W.top;
    const body = box(p.w, 0.95, 3.7, mat(bodyC)); body.position.y = -0.6; grp.add(body);
    const top = box(p.w + 0.16, 0.3, 3.86, mat(topC)); top.position.y = -0.13; grp.add(top);
    if (p.type === 'conveyor') { // direction arrows
      for (let i = 0; i < Math.floor(p.w); i++) {
        const arrow = box(0.42, 0.06, 0.5, mat(0xffd93d, { emissive: 0x664d00 }));
        arrow.position.set(-p.w / 2 + 0.6 + i, 0.05, 0);
        arrow.rotation.y = p.dir > 0 ? -0.6 : 0.6; grp.add(arrow);
      }
    }
    if (p.type === 'crumble') { // cracks
      for (let i = 0; i < 3; i++) {
        const crack = box(0.5 + rng() * 0.5, 0.05, 0.09, mat(0x6b4a2a));
        crack.position.set((rng() - 0.5) * p.w * 0.7, 0.04, (rng() - 0.5) * 2.4);
        crack.rotation.y = rng() * 3; grp.add(crack);
      }
    }
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1, 7), mat(W.side));
    cone.scale.set(p.w * 0.92, 2.2, 3.0); cone.rotation.z = Math.PI;
    cone.position.y = -2.15; cone.castShadow = true; grp.add(cone);
    grp.position.set(p.x + p.w / 2, p.y, 0);
    g.add(grp); G.dynMeshes.push({ plat: p, mesh: grp });
  }

  // decorations: trees / flowers / rocks (instanced, deterministic)
  const decoPlats = statics.filter(p => p.type === 'normal' && p.w > 3);
  const treeN = Math.min(90, decoPlats.length * 2);
  const trunkIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.13, 0.7, 7), mat(0x7a5230), treeN);
  const leafIM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.52, 12, 10), mat(0xffffff), treeN);
  leafIM.castShadow = true;
  for (let i = 0; i < treeN; i++) {
    const p = decoPlats[Math.floor(rng() * decoPlats.length)] || statics[0];
    const tx = p.x + 0.5 + rng() * (p.w - 1), tz = -1.25 + rng() * 0.7, s = 0.8 + rng() * 0.7;
    setInst(trunkIM, i, tx, p.y + 0.35 * s, tz, s, s, s);
    setInst(leafIM, i, tx, p.y + (0.95 + rng() * 0.3) * s, tz, s, s * 1.1, s,
      new THREE.Color(level.world === 2 ? 0xe87a4e : level.world === 6 ? 0x7a6fd0 : 0x3fae5a)
        .offsetHSL(0, 0, (rng() - 0.5) * 0.08).getHex());
  }
  g.add(trunkIM, leafIM);
  const flowerIM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6), mat(0xffffff), 160);
  for (let i = 0; i < 160; i++) {
    const p = decoPlats[Math.floor(rng() * decoPlats.length)] || statics[0];
    setInst(flowerIM, i, p.x + rng() * p.w, p.y + 0.1, 1.2 + rng() * 0.6, 1, 1, 1,
      [0xff8fa3, 0xffd93d, 0xffffff, 0xc39bff][Math.floor(rng() * 4)]);
  }
  g.add(flowerIM);

  // coins (instanced, spun each frame), gems, pickups, springs, spikes
  G.coinMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.3, 0.3, 0.09, 20),
    mat(0xffc93d, { emissive: 0x7a5200, metalness: 0.55, roughness: 0.3 }),
    Math.max(1, level.coins.length));
  G.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  g.add(G.coinMesh);
  for (const gem of level.gems) {
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.4),
      mat(0x4fe3c1, { emissive: 0x0a6b52, metalness: 0.3, roughness: 0.15 }));
    mesh.position.set(gem.x, gem.y, 0); mesh.castShadow = true;
    g.add(mesh); G.gemMeshes.push({ gem, mesh });
  }
  const pickupStyle = { shield: [0x9fe8ff, '🫧'], magnet: [0xff5c5c, '🧲'],
    springShoes: [0xffb84d, '👟'], glide: [0xc39bff, '🪶'] };
  for (const pk of level.pickups) {
    const grp = new THREE.Group();
    const orb = ball(0.34, mat(pickupStyle[pk.type][0], { emissive: pickupStyle[pk.type][0], emissiveIntensity: 0.35 }));
    grp.add(orb);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.05, 8, 24),
      mat(0xffffff, { emissive: 0x888888 }));
    ring.rotation.x = Math.PI / 2.4; grp.add(ring);
    grp.position.set(pk.x, pk.y, 0); g.add(grp);
    G.pickupMeshes.push({ pk, mesh: grp });
  }
  for (const s of level.springs) {
    const grp = new THREE.Group();
    const base = box(0.8, 0.18, 0.8, mat(0x4a5064)); base.position.y = 0.09; grp.add(base);
    const pad = box(0.85, 0.16, 0.85, mat(0xff5c5c)); pad.position.y = 0.42; grp.add(pad);
    for (let i = 0; i < 3; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.05, 8, 18), mat(0xb8c4d8, { metalness: 0.6, roughness: 0.35 }));
      coil.rotation.x = Math.PI / 2; coil.position.y = 0.2 + i * 0.1; grp.add(coil);
    }
    grp.position.set(s.x, s.y, 0); g.add(grp);
    G.springMeshes.push({ spring: s, mesh: grp, anim: 0 });
  }
  const spikeCount = level.spikes.reduce((n, s) => n + Math.ceil(s.w / 0.34), 0);
  if (spikeCount) {
    const spikeIM = new THREE.InstancedMesh(new THREE.ConeGeometry(0.17, 0.55, 8),
      mat(0xd8e2f0, { metalness: 0.5, roughness: 0.3 }), spikeCount);
    let idx = 0;
    for (const s of level.spikes)
      for (let x = s.x + 0.17; x < s.x + s.w; x += 0.34)
        setInst(spikeIM, idx++, x, s.y + 0.27, 0, 1, 1, 1);
    spikeIM.count = idx; g.add(spikeIM);
  }

  // wind zones: translucent volume + streaks
  for (const z of level.windZones) {
    const vol = new THREE.Mesh(new THREE.BoxGeometry(z.w, z.h, 3.4),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.10, depthWrite: false }));
    vol.position.set(z.x + z.w / 2, z.y + z.h / 2, 0); g.add(vol);
  }

  // checkpoints + goal flag
  const flagMesh = (x, y, color, big = false) => {
    const grp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, big ? 3.6 : 2.2, 10), mat(0xe8eef8));
    pole.position.y = (big ? 3.6 : 2.2) / 2; pole.castShadow = true; grp.add(pole);
    const flag = box(big ? 1.5 : 0.95, big ? 0.95 : 0.6, 0.06, mat(color, { emissive: color, emissiveIntensity: 0.18 }));
    flag.position.set((big ? 0.78 : 0.5), big ? 3.1 : 1.85, 0); grp.add(flag);
    const knob = ball(big ? 0.17 : 0.12, mat(0xffc93d, { metalness: 0.6, roughness: 0.3 }));
    knob.position.y = big ? 3.68 : 2.28; grp.add(knob);
    grp.position.set(x, y, -0.9); g.add(grp);
    return { grp, flag };
  };
  for (const c of level.checkpoints) {
    const { flag } = flagMesh(c.x, c.y, 0x9aa3b8);
    G.checkpointMeshes.push({ cp: c, flag });
  }
  if (level.goal) G.goalFlag = flagMesh(level.goal.x, level.goal.y, W.accent, true).flag;

  // enemies
  for (const en of level.enemies) {
    const mesh = buildEnemy(en);
    g.add(mesh); G.enemyMeshes.push({ en, mesh });
  }

  // background: clouds + distant islands (instanced, wrap around camera)
  G.clouds = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.72 }), 46);
  G.clouds.userData.seeds = Array.from({ length: 46 }, () => ({
    x: rng() * 160 - 30, y: -8 + rng() * 30, z: -24 - rng() * 20, s: 1.1 + rng() * 2.1 }));
  g.add(G.clouds);
  G.bgIslands = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7),
    new THREE.MeshStandardMaterial({ color: W.side, roughness: 1, transparent: true, opacity: 0.42 }), 22);
  G.bgIslands.userData.seeds = Array.from({ length: 22 }, () => ({
    x: rng() * 180 - 30, y: -6 + rng() * 22, z: -27 - rng() * 18, s: 1.2 + rng() * 2.2 }));
  g.add(G.bgIslands);
  if (level.world === 6) { // stars
    const n = 420, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = rng() * 200 - 30; pos[i * 3 + 1] = rng() * 42 - 6; pos[i * 3 + 2] = -38 - rng() * 20;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.22, fog: false }));
    stars.name = 'stars'; g.add(stars);
  }
  if (level.world === 4) { // sea far below
    G.water = new THREE.Mesh(new THREE.PlaneGeometry(240, 60),
      new THREE.MeshStandardMaterial({ color: 0x1f8ac0, transparent: true, opacity: 0.82, roughness: 0.25 }));
    G.water.rotation.x = -Math.PI / 2; G.water.position.y = -10.5; g.add(G.water);
  } else G.water = null;
}

function buildEnemy(en) {
  const g = new THREE.Group();
  const colors = { walker: 0x8a5cf6, flyer: 0xff8fa3, hopper: 0x58c96b,
    spiky: 0x4a5064, chaser: 0xff7a59, boss: 0xb03a8c };
  const c = colors[en.type] || 0x999999;
  const s = en.type === 'boss' ? 2.15 : 1;
  const body = ball(0.42, mat(c), 1, 0.92, 0.95); body.position.y = 0.42; g.add(body);
  const belly = ball(0.3, mat(0xffffff), 0.85, 0.8, 0.5); belly.position.set(0.12, 0.34, 0.24); g.add(belly);
  for (const sd of [-1, 1]) {
    const eyeW = ball(0.13, mat(0xffffff)); eyeW.position.set(0.3, 0.56, sd * 0.17); g.add(eyeW);
    const pupil = ball(0.06, mat(0x2b2b3a)); pupil.position.set(0.41, 0.56, sd * 0.17); g.add(pupil);
    const foot = ball(0.13, mat(0x2b2b3a), 1.4, 0.6, 1); foot.position.set(0.02, 0.07, sd * 0.2); g.add(foot);
  }
  if (en.type === 'spiky' || en.type === 'boss') {
    for (let i = 0; i < (en.type === 'boss' ? 5 : 7); i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 8),
        mat(0xd8e2f0, { metalness: 0.5, roughness: 0.3 }));
      const a = (i / 6 - 0.5) * 1.9;
      spike.position.set(Math.sin(a) * -0.32, 0.42 + Math.cos(a) * 0.4, (i % 2 ? 0.16 : -0.16));
      spike.rotation.z = a; spike.castShadow = true; g.add(spike);
    }
  }
  if (en.type === 'flyer' || en.type === 'chaser') {
    g.userData.wings = [];
    for (const sd of [-1, 1]) {
      const wing = ball(0.3, mat(0xffffff), 1.25, 0.28, 0.7);
      wing.position.set(-0.12, 0.72, sd * 0.48); g.add(wing); g.userData.wings.push(wing);
    }
  }
  if (en.type === 'boss') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.26, 8),
      mat(0xffc93d, { metalness: 0.65, roughness: 0.25 }));
    crown.position.y = 0.95; crown.castShadow = true; g.add(crown);
  }
  g.scale.setScalar(s);
  g.position.set(en.x, en.y, 0);
  return g;
}

// ---------- level start / respawn ----------
function startLevel(level) {
  G.level = level;
  buildStage(level);
  Object.assign(P, { x: level.start.x, y: level.start.y, vx: 0, vy: 0, facing: 1,
    grounded: true, groundPlat: level.platforms[0], coyote: 0, buffer: 0, hearts: 3,
    invuln: 0, shield: false, magnetT: 0, springShoesT: 0, glide: false,
    dashT: 0, dashCd: 0, airDashed: false, squash: 0 });
  G.time = 0; G.coins = 0; G.gems = 0; G.damage = 0; G.score = 0;
  G.checkpoint = { x: level.start.x, y: level.start.y };
  G.hitstop = 0; G.trauma = 0; G.clearTimer = -1; G.respawnTimer = -1;
  G.camX = P.x + 1.2; G.groundCamY = P.y; G.camY = P.y + 2.4; G.lookX = 0;
  $('stage-name').textContent = level.mode === 'stage'
    ? `${level.name} ${level.theme.name}` : level.name;
  setState('playing');
  audio.unlock(); audio.startMusic(level.theme);
  updateHud();
  if (level.mode === 'endless') toast('♾ どこまで行けるかな？');
  if (level.mode === 'daily') toast('📅 今日のチャレンジ！');
}
const startStage = (w, s) => startLevel(generateLevel({ world: w, stage: s }));
const startEndless = () => startLevel(generateLevel({
  world: 1 + Math.floor(Math.random() * 6), stage: 5, mode: 'endless',
  seed: (Math.random() * 2 ** 31) | 0 }));
const startDaily = () => startLevel(dailyLevel());

function respawn() {
  P.x = G.checkpoint.x; P.y = G.checkpoint.y + 0.05;
  P.vx = 0; P.vy = 0; P.invuln = 1.2; P.dashT = 0;
  G.camX = P.x + 1.2; G.groundCamY = G.checkpoint.y;
  burst(P.x, P.y + 0.6, 16, 0xffffff, 2.4, 2);
}

function hurt(fromX, isFall = false) {
  if (P.invuln > 0 && !isFall) return;
  if (P.shield && !isFall) {
    P.shield = false; P.invuln = TUNING.invulnTime;
    audio.powerup(); popup(P.x, P.y + 1.8, 'バリアが守った！', '#9fe8ff');
    burst(P.x, P.y + 0.7, 18, 0x9fe8ff); updateHud(); return;
  }
  P.hearts--; G.damage++;
  audio.hurt(); haptic(70); shake(0.5);
  G.hitstop = Math.max(G.hitstop, TUNING.hitstopHurt);
  burst(P.x, P.y + 0.7, 16, 0xff5c5c);
  updateHud();
  if (isFall || P.hearts <= 0) {
    if (G.level.mode === 'endless' && isFall) { finishEndless(); return; }
    if (P.hearts <= 0) P.hearts = 3; // no lives: refill at checkpoint
    G.respawnTimer = TUNING.respawnDelay;
    playerMesh.group.visible = false;
  } else {
    P.invuln = TUNING.invulnTime;
    P.vx = (P.x < fromX ? -1 : 1) * TUNING.hurtKnockbackX;
    P.vy = TUNING.hurtKnockbackY; P.grounded = false;
  }
}

// ---------- physics ----------
const platRect = p => ({ left: p.x + (p.ox || 0), right: p.x + p.w + (p.ox || 0),
  top: p.y + (p.oy || 0), bottom: p.y + (p.oy || 0) - p.h });
function nearPlatforms(x, margin = 7) {
  return G.level.platforms.filter(p => p.x + p.w > x - margin && p.x < x + margin);
}

function stepSim(dt) {
  const level = G.level, phys = jumpPhysics(level.gravityScale);
  G.time += dt;
  if (G.respawnTimer > 0) {
    G.respawnTimer -= dt;
    if (G.respawnTimer <= 0) { playerMesh.group.visible = true; respawn(); updateHud(); }
    return;
  }
  if (G.clearTimer > 0) { // celebration: confetti, then clear screen
    G.clearTimer -= dt;
    if (Math.random() < 0.35)
      burst(P.x + (Math.random() - 0.5) * 5, P.y + 2.5 + Math.random() * 2, 10,
        [0xff8fa3, 0xffd93d, 0x58c96b, 0x4fb3d9][Math.floor(Math.random() * 4)], 3, 1, -5);
    P.vx = lerp(P.vx, 0, dt * 6); P.x += P.vx * dt;
    if (G.clearTimer <= 0) showClear();
    return;
  }

  // moving / buoyant / crumble platform offsets (+ carry rider)
  const tNow = G.time;
  for (const p of level.platforms) {
    const prevOx = p.ox || 0, prevOy = p.oy || 0;
    if (p.type === 'moving' || p.type === 'buoyant') {
      const s = Math.sin((tNow / p.movePeriod) * Math.PI * 2 + p.phase) * p.moveAmp;
      p.ox = p.moveAxis === 'x' ? s : 0;
      p.oy = p.moveAxis === 'y' ? s : 0;
    } else if (p.type === 'crumble') {
      p.crumbleT = p.crumbleT ?? 0; p.fallY = p.fallY ?? 0; p.goneT = p.goneT ?? 0;
      if (p.goneT > 0) {
        p.goneT -= dt; p.fallY -= dt * 7;
        if (p.goneT <= 0) { p.fallY = 0; p.crumbleT = 0; }
      } else if (P.groundPlat === p && P.grounded) {
        p.crumbleT += dt;
        if (p.crumbleT > 0.75) { p.goneT = 2.6; audio.crumble(); }
      } else p.crumbleT = Math.max(0, p.crumbleT - dt * 2);
      p.oy = p.fallY;
      p.shakeX = p.crumbleT > 0.25 && p.goneT <= 0 ? (Math.random() - 0.5) * 0.07 : 0;
    }
    if (P.groundPlat === p && P.grounded) {
      P.x += (p.ox || 0) - prevOx;
      P.y += (p.oy || 0) - prevOy;
    }
  }

  // timers
  P.coyote = P.grounded ? TUNING.coyoteTime : Math.max(0, P.coyote - dt);
  P.buffer = input.jumpQueued ? TUNING.jumpBufferTime : Math.max(0, P.buffer - dt);
  input.jumpQueued = false;
  P.invuln = Math.max(0, P.invuln - dt);
  P.dashCd = Math.max(0, P.dashCd - dt);
  P.magnetT = Math.max(0, P.magnetT - dt);
  P.springShoesT = Math.max(0, P.springShoesT - dt);

  // horizontal movement
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (dir) P.facing = dir;
  const onIce = P.grounded && P.groundPlat?.type === 'ice';
  const accel = P.grounded ? (onIce ? TUNING.iceAccel : TUNING.groundAccel) : TUNING.airAccel;
  const decel = P.grounded ? (onIce ? TUNING.iceDecel : TUNING.groundDecel) : TUNING.airDecel;
  if (P.dashT > 0) {
    P.dashT -= dt;
    P.vx = P.facing * TUNING.dashSpeed;
    if (Math.random() < 0.8) burst(P.x - P.facing * 0.4, P.y + 0.55, 1, 0xffffff, 0.5, 0.2, 0);
  } else if (dir) {
    const reversing = Math.sign(P.vx) !== 0 && Math.sign(P.vx) !== dir;
    P.vx += dir * accel * (reversing ? TUNING.turnBoost : 1) * dt;
    P.vx = clamp(P.vx, -TUNING.runSpeed, TUNING.runSpeed);
  } else {
    const s = Math.sign(P.vx);
    P.vx -= s * Math.min(Math.abs(P.vx), decel * dt);
  }
  if (P.grounded && P.groundPlat?.type === 'conveyor')
    P.x += P.groundPlat.dir * 2.6 * dt;

  // dash trigger (ground or once in air)
  if (input.dashQueued) {
    input.dashQueued = false;
    if (P.dashCd <= 0 && (P.grounded || !P.airDashed)) {
      P.dashT = TUNING.dashTime; P.dashCd = TUNING.dashCooldown;
      if (!P.grounded) { P.airDashed = true; P.vy = Math.max(P.vy, 1.2); }
      audio.dash(); haptic(18); shake(0.12);
    }
  }

  // jump (buffered + coyote)
  if (P.buffer > 0 && (P.grounded || P.coyote > 0)) {
    P.vy = phys.jumpVelocity * (P.springShoesT > 0 ? 1.24 : 1);
    P.grounded = false; P.groundPlat = null; P.coyote = 0; P.buffer = 0;
    P.squash = -0.32; audio.jump(panOf(P.x));
    burst(P.x, P.y + 0.08, 7, 0xffffff, 1.7, 0.5);
  }

  // gravity: apex hang + faster fall + glide + wind
  let g = phys.gravity;
  if (P.vy < 0) g *= TUNING.fallGravityMult;
  else if (input.jump && Math.abs(P.vy) < TUNING.apexVyThreshold) g *= TUNING.apexGravityMult;
  P.vy -= g * dt;
  const gliding = P.glide && input.jump && P.vy < 0 && !P.grounded;
  if (gliding) P.vy = Math.max(P.vy, -TUNING.glideFallSpeed);
  for (const z of level.windZones) {
    if (P.x > z.x && P.x < z.x + z.w && P.y > z.y && P.y < z.y + z.h) {
      P.vx = clamp(P.vx + z.ax * dt, -TUNING.runSpeed - 3, TUNING.runSpeed + 3);
      P.vy += z.ay * dt;
      if (Math.random() < 0.25)
        burst(P.x + (Math.random() - 0.5) * 3, P.y + Math.random() * 2, 1, 0xffffff, 0.4,
          z.updraft ? 3.4 : 0.4, 0);
    }
  }
  P.vy = Math.max(P.vy, -TUNING.maxFallSpeed);

  const hw = TUNING.playerW / 2, ph = TUNING.playerH;
  // --- move X, resolve ---
  P.x += P.vx * dt;
  for (const p of nearPlatforms(P.x)) {
    if (p.type === 'oneway' || (p.goneT > 0)) continue;
    const r = platRect(p);
    if (P.x + hw > r.left && P.x - hw < r.right && P.y + ph > r.bottom + 0.02 && P.y < r.top - 0.28) {
      if (P.vx > 0) P.x = r.left - hw; else if (P.vx < 0) P.x = r.right + hw;
      P.vx = 0;
    }
  }
  P.x = Math.max(P.x, -3.4);
  // --- move Y, resolve ---
  const prevBottom = P.y, wasGrounded = P.grounded, fallSpeed = P.vy;
  P.y += P.vy * dt;
  P.grounded = false;
  for (const p of nearPlatforms(P.x)) {
    if (p.goneT > 0) continue;
    const r = platRect(p);
    if (P.x + hw * 0.82 <= r.left || P.x - hw * 0.82 >= r.right) continue;
    if (P.vy <= 0 && prevBottom >= r.top - 0.3 && P.y <= r.top) {
      P.y = r.top; P.vy = 0; P.grounded = true; P.groundPlat = p;
    } else if (P.vy > 0 && p.type !== 'oneway' &&
               prevBottom + ph <= r.bottom + 0.3 && P.y + ph > r.bottom) {
      // corner correction: small horizontal overlap -> nudge around
      const overlapL = (P.x + hw) - r.left, overlapR = r.right - (P.x - hw);
      if (Math.min(overlapL, overlapR) < TUNING.cornerCorrection) {
        P.x += overlapL < overlapR ? -overlapL - 0.01 : overlapR + 0.01;
      } else { P.y = r.bottom - ph; P.vy = 0; }
    }
  }
  if (P.grounded) {
    P.airDashed = false;
    if (!wasGrounded && fallSpeed < -6) {
      P.squash = clamp(-fallSpeed / 42, 0.18, 0.42);
      audio.land(); burst(P.x, P.y + 0.06, 8, 0xffffff, 1.9, 0.45);
    }
    G.groundCamY = P.groundPlat.y + (P.groundPlat.oy || 0);
  } else if (wasGrounded && P.vy <= 0) {
    P.groundPlat = null;
  }

  // springs
  for (const s of level.springs) {
    if (Math.abs(P.x - s.x) < 0.55 && P.y >= s.y - 0.1 && P.y < s.y + 0.75 && P.vy <= 2.5) {
      P.vy = TUNING.springVelocity; P.grounded = false; P.airDashed = false;
      P.squash = -0.45; audio.spring(); haptic(25);
      const sm = G.springMeshes.find(m => m.spring === s); if (sm) sm.anim = 1;
      burst(s.x, s.y + 0.5, 10, 0xff8fa3, 2.2, 2);
    }
  }
  // spikes
  for (const s of level.spikes) {
    if (P.x + hw * 0.6 > s.x && P.x - hw * 0.6 < s.x + s.w &&
        P.y < s.y + 0.42 && P.y + ph > s.y) hurt(s.x + s.w / 2);
  }
  // fall out
  if (P.y < Math.min(level.killY, G.checkpoint.y - 19)) hurt(P.x, true);

  updateEnemies(dt);
  updatePickups(dt);

  // checkpoints
  for (const c of level.checkpoints) {
    if (!c.active && Math.abs(P.x - c.x) < 0.9 && Math.abs(P.y - c.y) < 2.2) {
      c.active = true; G.checkpoint = { x: c.x, y: c.y };
      audio.checkpoint(); popup(c.x, c.y + 2.7, 'チェックポイント！', '#9fe8ff');
      burst(c.x, c.y + 1.6, 14, 0x9fe8ff);
      const cm = G.checkpointMeshes.find(m => m.cp === c);
      if (cm) cm.flag.material = mat(0x58c96b, { emissive: 0x1d6b34, emissiveIntensity: 0.4 });
    }
  }
  // goal
  if (level.goal && G.clearTimer < 0 &&
      Math.abs(P.x - level.goal.x) < 0.85 && Math.abs(P.y - level.goal.y) < 2.4) {
    if (level.boss && level.boss.alive) {
      if (!level._bossWarned || G.time - level._bossWarned > 3) {
        level._bossWarned = G.time;
        popup(level.goal.x, level.goal.y + 3.4, 'ボスをたおしてから！', '#ffb3c7');
      }
    } else {
      G.clearTimer = 1.15; audio.goal(); haptic([30, 60, 30]);
      P.vx = 0;
    }
  }
  // tutorial prompts
  let promptText = '';
  for (const pr of level.prompts) if (P.x > pr.x - 2 && P.x < pr.x + 9) promptText = pr.text;
  const promptEl = $('prompt');
  if (promptText && promptEl.textContent !== promptText) promptEl.textContent = promptText;
  promptEl.classList.toggle('hidden', !promptText);
  // endless score = distance
  if (level.mode === 'endless') G.score = Math.max(G.score, Math.floor(P.x));
  updateTimerHud();
}

function panOf(x) { return clamp((x - G.camX) / (TUNING.cameraViewWidth / 2), -1, 1) * 0.75; }

function updateEnemies(dt) {
  for (const en of G.level.enemies) {
    if (!en.alive) continue;
    en.t = (en.t || 0) + dt;
    const dx = P.x - en.x;
    if (en.type === 'walker' || en.type === 'spiky') {
      en.x += en.dir * 1.15 * dt;
      if (en.x < en.minX || en.x > en.maxX) en.dir *= -1;
      en.x = clamp(en.x, en.minX, en.maxX);
    } else if (en.type === 'flyer') {
      en.x += en.dir * 1.5 * dt;
      if (en.x < en.minX - 1 || en.x > en.maxX + 1) en.dir *= -1;
      en.y = en.baseY + 1.7 + Math.sin(en.t * 2.6 + en.phase) * 0.55;
    } else if (en.type === 'hopper') {
      en.vy -= 30 * dt; en.y += en.vy * dt;
      if (en.y <= en.baseY) {
        en.y = en.baseY;
        if (Math.abs(dx) < 7) { en.vy = 8.5; en.dir = Math.sign(dx) || 1; }
      }
      if (en.y > en.baseY) en.x = clamp(en.x + en.dir * 1.7 * dt, en.minX, en.maxX);
    } else if (en.type === 'chaser') {
      if (Math.abs(dx) < 6.5) en.dir = Math.sign(dx) || en.dir;
      en.x = clamp(en.x + en.dir * 2.1 * dt, en.minX - 1.5, en.maxX + 1.5);
      en.y = en.baseY + 1.55 + Math.sin(en.t * 3.4 + en.phase) * 0.4;
    } else if (en.type === 'boss') {
      en.invulnT = Math.max(0, (en.invulnT || 0) - dt);
      en.vy -= 34 * dt; en.y += en.vy * dt;
      if (en.y <= en.baseY) {
        en.y = en.baseY;
        en.hopT = (en.hopT || 0) - dt;
        if (en.hopT <= 0 && Math.abs(dx) < 11) {
          en.vy = 10.5; en.dir = Math.sign(dx) || -1; en.hopT = 1.15;
          shake(0.18); burst(en.x, en.y + 0.2, 8, 0xffffff, 2, 0.6);
        }
      }
      if (en.y > en.baseY) en.x = clamp(en.x + en.dir * 2.5 * dt, en.minX, en.maxX);
    }
    // collision with player
    const ew = en.type === 'boss' ? 0.95 : 0.42, eh = en.type === 'boss' ? 1.85 : 0.8;
    if (Math.abs(P.x - en.x) < ew + TUNING.playerW / 2 * 0.85 &&
        P.y < en.y + eh && P.y + TUNING.playerH > en.y + 0.08) {
      const stomping = P.vy < -1 && P.y > en.y + eh - 0.5 && en.type !== 'spiky';
      if (stomping && !(en.type === 'boss' && en.invulnT > 0)) {
        en.hp--;
        P.vy = input.jump ? TUNING.stompBounceHeld : TUNING.stompBounce;
        P.airDashed = false; P.squash = -0.3;
        audio.stomp(panOf(en.x)); haptic(30); shake(0.22);
        G.hitstop = Math.max(G.hitstop, TUNING.hitstopStomp);
        burst(en.x, en.y + eh, 16, 0xffd93d);
        if (en.hp <= 0) {
          en.alive = false; G.score += en.type === 'boss' ? 1000 : 100;
          popup(en.x, en.y + eh + 0.7, en.type === 'boss' ? 'ボス撃破！ +1000' : '+100', '#ffd93d');
          if (en.type === 'boss') { shake(0.6); burst(en.x, en.y + 1, 46, 0xff8fa3, 5, 4); }
        } else {
          en.invulnT = 0.9;
          popup(en.x, en.y + eh + 0.7, `あと${en.hp}回！`, '#ffb3c7');
        }
      } else if (!stomping) {
        hurt(en.x);
      }
    }
  }
}

function updatePickups(dt) {
  const level = G.level;
  for (const coin of level.coins) {
    if (coin.taken) continue;
    const dx = P.x - coin.x, dy = (P.y + 0.6) - coin.y, d2 = dx * dx + dy * dy;
    if (P.magnetT > 0 && d2 < 11) { coin.x += dx * dt * 7; coin.y += dy * dt * 7; }
    if (d2 < 0.85) {
      coin.taken = true; G.coins++; G.score += 10;
      audio.coin(panOf(coin.x)); flyCoinToHud(coin.x, coin.y);
      burst(coin.x, coin.y, 6, 0xffc93d, 1.8, 1.2);
      updateHud();
    }
  }
  for (const gem of level.gems) {
    if (gem.taken) continue;
    const dx = P.x - gem.x, dy = (P.y + 0.6) - gem.y;
    if (dx * dx + dy * dy < 1.1) {
      gem.taken = true; G.gems++; G.score += 300;
      audio.gem(panOf(gem.x)); haptic(35);
      G.hitstop = Math.max(G.hitstop, TUNING.hitstopGem);
      popup(gem.x, gem.y + 0.8, '宝石ゲット！ +300', '#4fe3c1');
      burst(gem.x, gem.y, 22, 0x4fe3c1, 3.4, 2.4);
      updateHud();
    }
  }
  const labels = { shield: '🫧 バリア！', magnet: '🧲 コイン磁石！',
    springShoes: '👟 ジャンプ強化！', glide: '🪶 滑空の羽！長押しでゆっくり落下' };
  for (const pk of level.pickups) {
    if (pk.taken) continue;
    const dx = P.x - pk.x, dy = (P.y + 0.6) - pk.y;
    if (dx * dx + dy * dy < 1.2) {
      pk.taken = true; audio.powerup(); haptic(30);
      if (pk.type === 'shield') P.shield = true;
      if (pk.type === 'magnet') P.magnetT = 14;
      if (pk.type === 'springShoes') P.springShoesT = 16;
      if (pk.type === 'glide') P.glide = true;
      popup(pk.x, pk.y + 0.9, labels[pk.type], '#fff');
      burst(pk.x, pk.y, 18, 0xffffff, 3, 2.2);
      updateHud();
    }
  }
}

// ---------- clear / endless end ----------
const fmtTime = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`;
function showClear() {
  const level = G.level;
  let stars = 0;
  if (level.mode === 'stage') {
    stars = recordClear(save, level,
      { coins: G.coins, gems: G.gems, time: G.time, damage: G.damage });
  } else if (level.mode === 'daily') {
    stars = 1 + (G.gems >= 2 || G.coins / Math.max(1, level.coins.length) >= 0.7 ? 1 : 0)
      + (G.time <= level.parTime || G.damage === 0 ? 1 : 0);
    save.daily[level.dailyKey] = { stars, time: G.time };
    save.totalCoins += G.coins;
  }
  persist();
  $('clear-title').textContent = level.isBoss ? '🎉 ボス撃破！クリア！' : '🎉 クリア！';
  $('clear-stars').innerHTML = [1, 2, 3]
    .map(i => `<span class="${i <= stars ? '' : 'off'}">★</span>`).join('');
  const rec = save.stages[`${level.world}-${level.stage}`];
  $('clear-stats').innerHTML =
    `⏱ タイム ${fmtTime(G.time)}（目標 ${fmtTime(level.parTime)}）<br>` +
    `🪙 コイン ${G.coins}/${level.coins.length}　💎 宝石 ${G.gems}/3<br>` +
    `💥 ダメージ ${G.damage}回　🏆 スコア ${G.score}` +
    (rec?.bestTime ? `<br>ベストタイム ${fmtTime(rec.bestTime)}` : '');
  const next = nextStage(level);
  $('btn-next').classList.toggle('hidden', !next);
  setState('clear');
}
function nextStage(level) {
  if (level.mode !== 'stage') return null;
  if (level.stage < STAGES_PER_WORLD) return [level.world, level.stage + 1];
  if (level.world < WORLDS.length) return [level.world + 1, 1];
  return null;
}
function finishEndless() {
  const dist = G.score;
  const isBest = dist > save.endlessBest;
  save.endlessBest = Math.max(save.endlessBest, dist);
  save.totalCoins += G.coins; persist();
  $('clear-title').textContent = '♾ エンドレス終了！';
  $('clear-stars').innerHTML = '';
  $('clear-stats').innerHTML =
    `📏 きょり ${dist}m ${isBest ? '（自己ベスト更新！）' : `（ベスト ${save.endlessBest}m）`}<br>` +
    `🪙 コイン ${G.coins}　⏱ ${fmtTime(G.time)}`;
  $('btn-next').classList.add('hidden');
  audio.goal(); setState('clear');
}

// ---------- HUD ----------
function updateHud() {
  $('hearts').textContent = '❤️'.repeat(Math.max(0, P.hearts)) + '🤍'.repeat(Math.max(0, 3 - P.hearts));
  $('coin-count').textContent = `🪙 ${G.coins}`;
  $('gem-count').textContent = '💎 ' + [0, 1, 2].map(i => i < G.gems ? '●' : '○').join('');
  const badges = [];
  if (P.shield) badges.push('🫧バリア');
  if (P.magnetT > 0) badges.push('🧲磁石');
  if (P.springShoesT > 0) badges.push('👟強化');
  if (P.glide) badges.push('🪶滑空');
  const badge = $('powerup-badge');
  badge.textContent = badges.join(' ');
  badge.classList.toggle('hidden', !badges.length);
}
function updateTimerHud() {
  $('timer').textContent = G.level?.mode === 'endless'
    ? `${G.score}m` : fmtTime(G.time);
  if ((P.magnetT > 0 || P.springShoesT > 0) && Math.floor(G.time * 2) !== updateTimerHud._b) {
    updateTimerHud._b = Math.floor(G.time * 2); updateHud();
  }
}

// ---------- screens / state machine ----------
const SCREENS = ['title', 'select', 'pause', 'clear', 'settings', 'howto', 'credits'];
function showScreen(name) {
  for (const s of SCREENS) $(`screen-${s}`).classList.toggle('hidden', s !== name);
}
function setState(state) {
  G.state = state;
  const playing = state === 'playing' || state === 'paused' || state === 'clear';
  $('hud').classList.toggle('hidden', !playing);
  $('controls').classList.toggle('hidden', state !== 'playing');
  if (state === 'title') { showScreen('title'); refreshTitleStats(); }
  else if (state === 'select') showScreen('select');
  else if (state === 'paused') showScreen('pause');
  else if (state === 'clear') showScreen('clear');
  else showScreen(null);
  if (state !== 'playing') { input.left = input.right = input.jump = false; syncControlVisuals(); }
}
function refreshTitleStats() {
  const stars = Object.values(save.stages).reduce((n, s) => n + (s.stars || 0), 0);
  const cleared = Object.values(save.stages).filter(s => s.cleared).length;
  $('title-stats').textContent =
    `クリア ${cleared}/48　★ ${stars}/144　🪙 ${save.totalCoins}` +
    (save.endlessBest ? `　♾ ベスト ${save.endlessBest}m` : '');
}

// stage select
let selectWorld = 1;
function buildSelect() {
  const tabs = $('world-tabs'); tabs.innerHTML = '';
  WORLDS.forEach(w => {
    const b = document.createElement('button');
    b.textContent = w.id; b.setAttribute('role', 'tab');
    b.className = w.id === selectWorld ? 'sel' : '';
    b.onclick = () => { audio.unlock(); audio.ui(); selectWorld = w.id; buildSelect(); };
    tabs.appendChild(b);
  });
  const w = WORLDS[selectWorld - 1];
  $('world-info').innerHTML = `ワールド${w.id}「${w.name}」<br><small>${w.feature}</small>`;
  const grid = $('stage-grid'); grid.innerHTML = '';
  for (let s = 1; s <= STAGES_PER_WORLD; s++) {
    const idx = (w.id - 1) * STAGES_PER_WORLD + s;
    const rec = save.stages[`${w.id}-${s}`];
    const locked = idx > save.unlocked;
    const b = document.createElement('button');
    if (locked) b.classList.add('locked');
    if (s === STAGES_PER_WORLD) b.classList.add('boss');
    b.innerHTML = locked ? '🔒' :
      `${s === STAGES_PER_WORLD ? '👑' : s}<span class="stars">${'★'.repeat(rec?.stars || 0)}${'☆'.repeat(3 - (rec?.stars || 0))}</span>` +
      (rec?.bestTime ? `<span class="best">${fmtTime(rec.bestTime)}</span>` : '');
    b.setAttribute('aria-label', `ステージ ${w.id}-${s}${locked ? '（ロック中）' : ''}`);
    b.onclick = () => {
      audio.unlock();
      if (locked) { toast('前のステージをクリアすると開くよ'); return; }
      audio.ui(); startStage(w.id, s);
    };
    grid.appendChild(b);
  }
}

// ---------- settings UI ----------
function applySettings() {
  document.documentElement.style.setProperty('--ctl-size', settings.controlSize);
  $('controls').style.setProperty('--ctl-opacity', settings.controlOpacity);
  $('controls').classList.toggle('lefty', settings.leftHanded);
  audio.applySettings(); persist();
}
function syncSettingsUI() {
  $('set-music').value = settings.musicVol * 100;
  $('set-sfx').value = settings.sfxVol * 100;
  $('set-muted').checked = settings.muted;
  $('set-lefty').checked = settings.leftHanded;
  $('set-ctlsize').value = settings.controlSize * 100;
  $('set-ctlopacity').value = settings.controlOpacity * 100;
  $('set-motion').checked = settings.reducedMotion;
  $('set-haptics').checked = settings.haptics;
}
function wireSettings() {
  $('set-music').oninput = e => { settings.musicVol = e.target.value / 100; applySettings(); };
  $('set-sfx').oninput = e => { settings.sfxVol = e.target.value / 100; applySettings(); audio.ui(); };
  $('set-muted').onchange = e => { settings.muted = e.target.checked; applySettings(); };
  $('set-lefty').onchange = e => { settings.leftHanded = e.target.checked; applySettings(); };
  $('set-ctlsize').oninput = e => { settings.controlSize = e.target.value / 100; applySettings(); };
  $('set-ctlopacity').oninput = e => { settings.controlOpacity = e.target.value / 100; applySettings(); };
  $('set-motion').onchange = e => {
    settings.reducedMotion = e.target.checked;
    try { localStorage.setItem('skyhop-motion-set', '1'); } catch {} applySettings();
  };
  $('set-haptics').onchange = e => { settings.haptics = e.target.checked; applySettings(); haptic(30); };
  $('btn-export').onclick = async () => {
    const text = exportSave(save);
    try { await navigator.clipboard.writeText(text); toast('セーブをクリップボードにコピーしたよ'); }
    catch { prompt('セーブデータ（コピーして保管してね）', text); }
  };
  $('btn-import').onclick = () => {
    const text = prompt('セーブデータを貼り付けてね');
    if (!text) return;
    try {
      save = importSave(text); Object.assign(settings, save.settings);
      persist(); syncSettingsUI(); applySettings(); buildSelect(); refreshTitleStats();
      toast('セーブを読み込んだよ');
    } catch (err) { toast(`読み込めなかった: ${err.message}`); }
  };
  $('btn-reset-save').onclick = () => {
    if (!confirm('セーブを全部消しますか？')) return;
    save = defaultSave(); Object.assign(settings, save.settings);
    persist(); syncSettingsUI(); applySettings(); buildSelect(); refreshTitleStats();
    toast('セーブを消去したよ');
  };
}

// ---------- input: keyboard ----------
const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
addEventListener('keydown', e => {
  if (e.repeat) return;
  audio.unlock();
  if (KEYMAP[e.code] || ['Space', 'KeyZ', 'ArrowUp', 'KeyW'].includes(e.code)) e.preventDefault();
  else if (['KeyX', 'ShiftLeft', 'ShiftRight', 'KeyK'].includes(e.code)) input.dashQueued = true;
  else if (e.code === 'KeyM') { settings.muted = !settings.muted; syncSettingsUI(); applySettings(); toast(settings.muted ? '🔇 ミュート' : '🔊 音ON'); }
  else if (['KeyP', 'Escape'].includes(e.code)) togglePause();
  syncControlVisuals();
});
// (keyup movement handling lives with keyHeld/recomputeInput below)
function togglePause() {
  if (G.state === 'playing') { setState('paused'); audio.stopMusic(); }
  else if (G.state === 'paused') { setState('playing'); audio.startMusic(G.level.theme); }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.state === 'playing') togglePause();
});
addEventListener('blur', () => { if (G.state === 'playing') togglePause(); });

// ---------- input: touch pads (Pointer Events, slide-between, multi-touch) ----------
const pointers = new Map(); // pointerId -> action
function padAction(pad, x, y) {
  for (const btn of pad.querySelectorAll('.ctl')) {
    const r = btn.getBoundingClientRect();
    if (x >= r.left - 14 && x <= r.right + 14 && y >= r.top - 18 && y <= r.bottom + 18)
      return btn.id.replace('btn-', '');
  }
  return null;
}
function recomputeInput() {
  const actions = new Set(pointers.values());
  const prevJump = input.jump;
  // keyboard state is OR-ed in via keyHeld flags
  input.left = actions.has('left') || keyHeld.left;
  input.right = actions.has('right') || keyHeld.right;
  input.jump = actions.has('jump') || keyHeld.jump;
  if (input.jump && !prevJump) input.jumpQueued = true;
  if (!input.jump && prevJump && G.state === 'playing' && P.vy > 0 && !P.grounded)
    P.vy *= TUNING.jumpCutMult;
  syncControlVisuals();
}
const keyHeld = { left: false, right: false, jump: false };
// route keyboard through keyHeld so touch+keys combine cleanly
addEventListener('keydown', e => {
  if (KEYMAP[e.code]) keyHeld[KEYMAP[e.code]] = true;
  if (['Space', 'KeyZ', 'ArrowUp', 'KeyW'].includes(e.code)) keyHeld.jump = true;
  recomputeInput();
});
addEventListener('keyup', e => {
  if (KEYMAP[e.code]) keyHeld[KEYMAP[e.code]] = false;
  if (['Space', 'KeyZ', 'ArrowUp', 'KeyW'].includes(e.code)) keyHeld.jump = false;
  recomputeInput();
});
function syncControlVisuals() {
  $('btn-left').classList.toggle('active', input.left);
  $('btn-right').classList.toggle('active', input.right);
  $('btn-jump').classList.toggle('active', input.jump);
}
for (const padId of ['move-pad', 'action-pad']) {
  const pad = $(padId);
  pad.addEventListener('pointerdown', e => {
    e.preventDefault(); audio.unlock();
    pad.setPointerCapture(e.pointerId);
    const action = padAction(pad, e.clientX, e.clientY);
    if (action === 'dash') { input.dashQueued = true; $('btn-dash').classList.add('active'); }
    pointers.set(e.pointerId, action);
    recomputeInput();
  });
  pad.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    const action = padAction(pad, e.clientX, e.clientY);
    if (action !== pointers.get(e.pointerId)) {
      if (action === 'dash' && pointers.get(e.pointerId) !== 'dash') input.dashQueued = true;
      pointers.set(e.pointerId, action);
      recomputeInput();
    }
  });
  const release = e => {
    pointers.delete(e.pointerId);
    $('btn-dash').classList.remove('active');
    recomputeInput();
  };
  pad.addEventListener('pointerup', release);
  pad.addEventListener('pointercancel', release);
}
addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault());
addEventListener('pointerdown', () => audio.unlock(), { once: false });

// ---------- buttons ----------
function wireButtons() {
  const click = (id, fn) => $(id).onclick = () => { audio.unlock(); audio.ui(); fn(); };
  click('btn-play', () => { buildSelect(); setState('select'); });
  click('btn-endless', startEndless);
  click('btn-daily', startDaily);
  click('btn-settings', () => { G.settingsFrom = 'title'; syncSettingsUI(); showScreen('settings'); });
  click('btn-credits', () => showScreen('credits'));
  click('btn-howto', () => showScreen('howto'));
  click('btn-pause', togglePause);
  click('btn-resume', togglePause);
  click('btn-restart', () => startLevel(G.level.mode === 'stage'
    ? generateLevel({ world: G.level.world, stage: G.level.stage })
    : G.level.mode === 'daily' ? dailyLevel()
    : generateLevel({ world: G.level.world, stage: 5, mode: 'endless', seed: G.level.seed })));
  click('btn-pause-settings', () => { G.settingsFrom = 'paused'; syncSettingsUI(); showScreen('settings'); });
  click('btn-quit', () => { audio.stopMusic(); loadTitleBackdrop(); setState('title'); });
  click('btn-next', () => { const n = nextStage(G.level); if (n) startStage(n[0], n[1]); });
  click('btn-retry', () => $('btn-restart').click());
  click('btn-clear-select', () => { audio.stopMusic(); buildSelect(); setState('select'); });
  document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => {
    audio.ui();
    if (G.state === 'paused') showScreen('pause');
    else if (G.state === 'select') { loadTitleBackdrop(); setState('title'); }
    else { loadTitleBackdrop(); setState('title'); }
  });
}

// ---------- render sync ----------
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(),
  _e = new THREE.Euler(), _v3 = new THREE.Vector3(), _s3 = new THREE.Vector3();
function syncVisuals(dt, tNow) {
  const level = G.level;
  if (!level) return;
  // dynamic platforms
  for (const { plat: p, mesh } of G.dynMeshes) {
    mesh.position.set(p.x + p.w / 2 + (p.ox || 0) + (p.shakeX || 0), p.y + (p.oy || 0), 0);
    mesh.visible = !(p.goneT > 0 && p.fallY < -7);
  }
  // coins spin (only near camera updated fully; far ones hidden by fog anyway)
  if (G.coinMesh) {
    level.coins.forEach((coin, i) => {
      const s = coin.taken ? 0 : 1;
      _e.set(Math.PI / 2, 0, tNow * 3.4 + i * 0.35); _q.setFromEuler(_e);
      _m4.compose(_v3.set(coin.x, coin.y + Math.sin(tNow * 2.4 + i) * 0.07, 0), _q, _s3.set(s, s, s));
      G.coinMesh.setMatrixAt(i, _m4);
    });
    G.coinMesh.instanceMatrix.needsUpdate = true;
  }
  for (const { gem, mesh } of G.gemMeshes) {
    mesh.visible = !gem.taken;
    mesh.rotation.y = tNow * 2.2;
    mesh.position.y = gem.y + Math.sin(tNow * 2 + gem.x) * 0.14;
  }
  for (const { pk, mesh } of G.pickupMeshes) {
    mesh.visible = !pk.taken;
    mesh.position.y = pk.y + Math.sin(tNow * 2.6 + pk.x) * 0.16;
    mesh.rotation.y = tNow * 1.8;
  }
  for (const sm of G.springMeshes) {
    sm.anim = Math.max(0, sm.anim - dt * 5);
    sm.mesh.scale.y = 1 + Math.sin(sm.anim * Math.PI) * 0.55;
  }
  if (G.goalFlag) G.goalFlag.rotation.y = Math.sin(tNow * 5) * 0.22;
  for (const { cp, flag } of G.checkpointMeshes)
    flag.rotation.y = Math.sin(tNow * 4 + cp.x) * 0.18;
  // enemies
  for (const { en, mesh } of G.enemyMeshes) {
    mesh.visible = en.alive;
    if (!en.alive) continue;
    mesh.position.set(en.x, en.y, 0);
    mesh.rotation.y = en.dir > 0 ? 0.35 : Math.PI - 0.35;
    const bob = en.type === 'walker' || en.type === 'spiky'
      ? Math.abs(Math.sin(tNow * 9 + en.phase)) * 0.07 : 0;
    mesh.position.y += bob;
    if (en.type === 'boss' && en.invulnT > 0)
      mesh.visible = Math.floor(tNow * 14) % 2 === 0;
    for (const wing of mesh.userData.wings || [])
      wing.rotation.x = Math.sin(tNow * 22 + en.phase) * 0.65;
    // telegraph: chaser flashes eyes-range by scaling slightly when close
    if (en.type === 'chaser' && Math.abs(P.x - en.x) < 6.5)
      mesh.scale.setScalar(1 + Math.sin(tNow * 10) * 0.05);
  }
  // background wrap
  const wrap = (im, seeds, par) => {
    if (!im) return;
    seeds.forEach((sd, i) => {
      const span = 170;
      let x = sd.x + G.camX * par;
      x = ((x - G.camX + span / 2) % span + span) % span + G.camX - span / 2;
      _e.set(0, 0, im === G.bgIslands ? Math.PI : 0); _q.setFromEuler(_e);
      _m4.compose(_v3.set(x, sd.y, sd.z), _q,
        _s3.set(sd.s * (im === G.clouds ? 1.7 : 1), sd.s * (im === G.clouds ? 0.55 : 1.5), sd.s));
      im.setMatrixAt(i, _m4);
    });
    im.instanceMatrix.needsUpdate = true;
  };
  wrap(G.clouds, G.clouds?.userData.seeds || [], 0.55);
  wrap(G.bgIslands, G.bgIslands?.userData.seeds || [], 0.35);
  if (G.water) { G.water.position.x = G.camX; G.water.position.y = -10.5 + Math.sin(tNow * 0.9) * 0.18; }
  const stars = G.stageGroup?.getObjectByName('stars');
  if (stars) stars.position.x = G.camX * 0.85;

  // --- player animation: squash & stretch (feet-anchored), run cycle,
  //     air tilt, scarf spring, blink, invuln flicker ---
  const pm = playerMesh;
  pm.group.position.set(P.x, P.y, 0);
  P.squash = lerp(P.squash, 0, dt * 13);
  const stretch = clamp(P.vy * 0.008, -0.16, 0.2) * (P.grounded ? 0 : 1);
  const sy = 1 - P.squash + stretch, sx = 1 + P.squash * 0.75 - stretch * 0.5;
  pm.body.scale.set(sx, sy, sx);
  pm.body.rotation.y = lerp(pm.body.rotation.y, P.facing > 0 ? 0.32 : Math.PI - 0.32, dt * 14);
  const speedRatio = clamp(Math.abs(P.vx) / TUNING.runSpeed, 0, 1);
  if (P.grounded && speedRatio > 0.08) P.runPhase += dt * (6 + speedRatio * 9);
  const bob = P.grounded ? Math.abs(Math.sin(P.runPhase)) * 0.09 * speedRatio : 0;
  pm.body.position.y = bob;
  pm.body.rotation.z = P.grounded
    ? -P.facing * speedRatio * 0.13
    : clamp(-P.vy * 0.012, -0.24, 0.3) * P.facing * -1;
  pm.feet.forEach((foot, i) => {
    const ph = P.runPhase + i * Math.PI;
    foot.position.x = P.grounded ? Math.sin(ph) * 0.3 * speedRatio + 0.03 : (i ? 0.14 : -0.1);
    foot.position.y = 0.08 + (P.grounded ? Math.max(0, Math.cos(ph)) * 0.16 * speedRatio : 0.05);
  });
  pm.arms.forEach((arm, i) => {
    arm.rotation.z = P.grounded
      ? Math.sin(P.runPhase + i * Math.PI) * 0.7 * speedRatio
      : (P.vy > 0 ? -2.4 : -0.7) * (i ? 1 : 0.8);
  });
  pm.scarfSegs.forEach((seg, i) => {
    const targetY = 0.9 + Math.sin(tNow * 7 - i * 0.9) * 0.05 * (1 + speedRatio)
      + clamp(P.vy * -0.012, -0.14, 0.2) * (i + 1) * 0.55;
    seg.position.y = lerp(seg.position.y, targetY, dt * (10 - i));
    seg.position.x = -0.28 - i * (0.17 + speedRatio * 0.07 + (P.dashT > 0 ? 0.1 : 0));
    seg.rotation.z = Math.sin(tNow * 7 - i) * 0.16;
  });
  P.blinkT -= dt;
  if (P.blinkT < -0.12) P.blinkT = 1.8 + Math.random() * 2.4;
  pm.eyes.forEach(eye => eye.scale.y = P.blinkT < 0 ? 0.12 : 1);
  pm.bubble.visible = P.shield;
  if (P.shield) pm.bubble.scale.setScalar(1 + Math.sin(tNow * 4) * 0.05);
  pm.group.visible = G.respawnTimer <= 0 &&
    !(P.invuln > 0 && G.state === 'playing' && Math.floor(tNow * 16) % 2 === 0);
  // blob shadow on platform below
  let shadowY = null;
  for (const p of nearPlatforms(P.x, 3)) {
    const r = platRect(p);
    if (P.x > r.left - 0.2 && P.x < r.right + 0.2 && r.top <= P.y + 0.05)
      shadowY = Math.max(shadowY ?? -999, r.top);
  }
  if (shadowY !== null && P.y - shadowY < 9) {
    pm.shadow.visible = true;
    pm.shadow.position.set(P.x, shadowY + 0.04, 0.4);
    const hgt = clamp(1 - (P.y - shadowY) / 9, 0.25, 1);
    pm.shadow.scale.setScalar(hgt);
    pm.shadow.material.opacity = 0.34 * hgt;
  } else pm.shadow.visible = false;

  // --- camera: lookahead, Y anchored to grounded platform, trauma shake ---
  let targetX, targetY;
  if (G.state === 'title' || G.state === 'select') {
    G.titlePan += dt * 1.1;
    targetX = 6 + Math.sin(G.titlePan * 0.16) * 9;
    targetY = 3.1 + Math.sin(G.titlePan * 0.11) * 1.1;
    P.x = 0; P.y = level.platforms[0].y; P.facing = 1;
    pm.group.position.set(P.x, P.y + Math.abs(Math.sin(tNow * 2.2)) * 0.06, 0);
  } else {
    G.lookX = lerp(G.lookX, P.facing * TUNING.cameraLookahead * (0.35 + speedRatio * 0.65), dt * 2.6);
    targetX = P.x + TUNING.cameraViewWidth * (0.5 - TUNING.cameraPlayerScreenX) * 0.55 + G.lookX;
    const anchorY = G.groundCamY + 2.35;
    targetY = Math.abs(P.y + 2.35 - anchorY) > 4.6 ? P.y + 2.35 : anchorY;
  }
  G.camX = lerp(G.camX, targetX, 1 - Math.exp(-dt * 5.2));
  G.camY = lerp(G.camY, targetY, 1 - Math.exp(-dt * 3.4));
  G.trauma = Math.max(0, G.trauma - dt * TUNING.shakeDecay);
  const shakeAmp = G.trauma * G.trauma * 0.55;
  const shX = (Math.random() * 2 - 1) * shakeAmp, shY = (Math.random() * 2 - 1) * shakeAmp;
  camera.position.set(G.camX + shX, G.camY + 3.1 + shY, CAM_DIST);
  camera.lookAt(G.camX + shX, G.camY + shY, 0);
  skyDome.position.set(G.camX, G.camY, -40);
  sun.position.set(G.camX + 7, G.camY + 15, 11);
  sun.target.position.set(G.camX, G.camY - 2, 0);
}

// ---------- main loop: fixed-step sim, decoupled render, adaptive DPR ----------
let lastTs = performance.now(), accumulator = 0, fpsCheckT = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  let dt = Math.min((ts - lastTs) / 1000, TUNING.maxFrameDt);
  lastTs = ts;
  if (dt > 0) G.fpsEMA = lerp(G.fpsEMA, 1 / Math.max(dt, 1e-4), 0.04);
  fpsCheckT += dt;
  if (fpsCheckT > 2.5) { // adaptive resolution: protect 60fps on weak GPUs
    fpsCheckT = 0;
    const maxDpr = Math.min(devicePixelRatio || 1, 1.5);
    if (G.fpsEMA < 45 && dprCap > 1) { dprCap = Math.max(1, dprCap - 0.25); resize(); }
    else if (G.fpsEMA > 58 && dprCap < maxDpr) { dprCap = Math.min(maxDpr, dprCap + 0.25); resize(); }
  }
  const tNow = ts / 1000;
  if (G.state === 'playing') {
    if (G.hitstop > 0) { G.hitstop -= dt; } // freeze sim briefly (juice)
    else {
      accumulator += dt;
      const step = 1 / TUNING.simHz;
      let guard = 0;
      while (accumulator >= step && guard++ < 8) { stepSim(step); accumulator -= step; }
      if (guard >= 8) accumulator = 0;
    }
  }
  updateParticles(G.state === 'paused' ? 0 : dt);
  syncVisuals(G.state === 'paused' ? 0 : dt, tNow);
  renderer.render(scene, camera);
  if (DEBUG) {
    $('debug').classList.remove('hidden');
    $('debug').textContent =
      `fps ${G.fpsEMA.toFixed(0)} dpr ${dprCap.toFixed(2)} calls ${renderer.info.render.calls}\n` +
      `pos ${P.x.toFixed(2)},${P.y.toFixed(2)} vel ${P.vx.toFixed(2)},${P.vy.toFixed(2)}\n` +
      `grounded ${P.grounded} coyote ${P.coyote.toFixed(3)} buffer ${P.buffer.toFixed(3)}\n` +
      `state ${G.state} hearts ${P.hearts} coins ${G.coins} gems ${G.gems}`;
  }
}

// ---------- title backdrop + init ----------
function loadTitleBackdrop() {
  G.level = generateLevel({ world: 1, stage: 1 });
  buildStage(G.level);
  P.x = 0; P.y = 0; P.vx = P.vy = 0; P.hearts = 3;
  G.camX = 4; G.camY = 2.6; G.titlePan = 0;
}
resize();
wireButtons();
wireSettings();
syncSettingsUI();
applySettings();
buildSelect();
loadTitleBackdrop();
setState('title');
requestAnimationFrame(frame);

// PWA: cache shell for offline play; prompt-free safe update (SW skipWaiting)
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(reg => {
    if (!hadController) return; // first install is not an "update"
    reg.addEventListener('updatefound', () =>
      toast('新しいバージョンがあります。再読み込みで更新されます。', 4000));
  }).catch(() => {});
}

// debug / test hook (used by tests/smoke.mjs)
window.__game = {
  version: '1.0.0',
  get state() { return G.state; },
  get player() { return P; },
  get level() { return G.level; },
  get coins() { return G.coins; },
  get gems() { return G.gems; },
  get time() { return G.time; },
  save: () => save,
  startStage, startEndless, startDaily,
  setInput(patch) {
    if (patch.left !== undefined) keyHeld.left = patch.left;
    if (patch.right !== undefined) keyHeld.right = patch.right;
    if (patch.jump !== undefined) keyHeld.jump = patch.jump;
    if (patch.dash) input.dashQueued = true;
    recomputeInput();
  },
};
