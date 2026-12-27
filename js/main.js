// ============================================================
// ハイパーマルオブラザーズ HYPER MARUO BROTHERS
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
import { TIER, ITEMS, applyItem, applyDamage, hitBlock, poundBlock,
  shellTransition, chainScore, flagBonus, addCoinsToBank,
  SCARF_COLORS, P_SWITCH_TIME } from './systems.js';
import { ARCHETYPES } from './levels.js';
import { VoiceSystem } from './voice.js';
import { WEATHERS, assignWeather, calcRank, betterRank, medalFor,
  comboMultiplier, encodeGhost, decodeGhost, EDITOR_W, EDITOR_H, TILES,
  encodeEditor, decodeEditor, validateEditor, ACHIEVEMENTS,
  evaluateAchievements, COSTUMES, BOSS_NAMES, RIVAL, RIVAL_CUTSCENES }
  from './v4.js';
import { BgmSystem, slotForLevel } from './bgm.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { SEMANTIC, atmoOf, toon, addWindSway, initTextures, TEXTURES,
  glowTexture, makeGlow, jitterGeometry, shadeByY, islandUndersideGeometry,
  cloudGeometry, addOutline, makeSkyMaterial, applyAtmosphere,
  makeAuroraMaterial, makeWaterMaterial, sharedTime } from './art.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const DEBUG = new URLSearchParams(location.search).has('debug');
const LOWFX = new URLSearchParams(location.search).has('lowfx');

// ---------- save / settings ----------
let save = loadSave();
const settings = save.settings;
try {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches && !localStorage.getItem('skyhop-motion-set'))
    settings.reducedMotion = true;
} catch {}
const audio = new GameAudio(settings);
const voice = new VoiceSystem(settings, audio);
const bgm = new BgmSystem(settings, audio);
audio.onDuck = () => bgm.applySettings();
function playSceneMusic(slot, level) {
  bgm.play(slot, () => {
    if (level) audio.startMusic(level.theme, level.kind);
    else audio.startMusic(WORLDS[0], 'plains');
  });
}
function playLevelMusic(level) { playSceneMusic(slotForLevel(level), level); }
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
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOWFX, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = !LOWFX;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
let dprCap = LOWFX ? 1 : Math.min(devicePixelRatio || 1, 1.5); // adaptive, capped for mobile GPUs
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault();
  toast('描画コンテキストが失われました。再読み込みしてください。', 6000);
});

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 0.46, 0.1, 260);
const CAM_DIST = 15;
const hemi = new THREE.HemisphereLight(0xbfe9ff, 0x7a6a9e, 0.95);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff3d6, 2.7);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); // tight frustum follows player
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 12, bottom: -8, near: 1, far: 60 });
sun.shadow.bias = -0.0008;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight(0x9fd4ff, 0.55); // cool fill, no shadow
fill.position.set(-9, 4, 14);
scene.add(fill, fill.target);

// gradient sky dome (3-stop shader + sun disc/halo + moon, follows camera)
const skyMat = makeSkyMaterial();
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(160, 24, 16), skyMat);
scene.add(skyDome);
scene.fog = new THREE.Fog(0xd8f6e8, 24, 78); // fog colour == sky horizon
initTextures();

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(dprCap);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // keep horizontal view width constant in portrait (and landscape)
  const tanH = (TUNING.cameraViewWidth / 2) / CAM_DIST;
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tanH / camera.aspect));
  G.baseFov = camera.fov;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 60));

// ---------- shared materials / helpers ----------
// All game materials are toon/cel shaded (see art.js). Legacy
// roughness/metalness opts are accepted and ignored.
const mat = (color, opts = {}) => {
  const { roughness, metalness, ...rest } = opts;
  return toon(color, rest);
};
// Merge helper: normalise to non-indexed position+normal so mixed
// primitive types (capsule/icosahedron/cylinder...) always combine.
function mergeGeo(list) {
  const parts = list.map(g0 => {
    const g = g0.index ? g0.toNonIndexed() : g0;
    for (const name of Object.keys(g.attributes))
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    return g;
  });
  return BufferGeometryUtils.mergeGeometries(parts);
}
const roundedBoxGeoCache = new Map();
function roundedBox(w, h, d, material, radius = 0.09) {
  const key = `${w.toFixed(2)}|${h.toFixed(2)}|${d.toFixed(2)}|${radius}`;
  if (!roundedBoxGeoCache.has(key))
    roundedBoxGeoCache.set(key, new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, h / 2.2)));
  const m = new THREE.Mesh(roundedBoxGeoCache.get(key), material);
  m.castShadow = true; m.receiveShadow = true; return m;
}
function box(w, h, d, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.castShadow = true; m.receiveShadow = true; return m;
}
function ball(r, material, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 22, 18), material);
  m.scale.set(sx, sy, sz); m.castShadow = true; return m;
}

// ---------- player character (chibi courier, ~2.2 heads tall) ----------
function buildPlayer(opts = {}) {
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body); // squash pivot at feet
  const suit = mat(opts.suit ?? 0xff7a59, { ramp: 'character', rim: 0.5 }),
    skin = mat(opts.skin ?? 0xffd9b3, { ramp: 'character', rim: 0.45 }),
    capM = mat(opts.cap ?? 0x2e9cca, { ramp: 'character', rim: 0.5 }),
    scarfM = mat(opts.scarf ?? 0xffd93d, { ramp: 'character', rim: 0.45 }),
    dark = mat(0x2b2b3a, { ramp: 'character', rim: 0.25 }),
    white = mat(0xffffff, { ramp: 'character', rim: 0.4 });
  // torso: round belly suit + cream front + belt
  const torso = ball(0.37, suit, 1, 1.08, 0.92); torso.position.y = 0.54; body.add(torso);
  addOutline(torso, 1.07);
  const belly = ball(0.28, mat(0xfff3e0, { ramp: 'character', rim: 0.4 }), 0.92, 1.02, 0.58);
  belly.position.set(0.04, 0.5, 0.2); body.add(belly);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.055, 8, 24), dark);
  belt.rotation.x = Math.PI / 2; belt.scale.set(1, 0.92, 1); belt.position.y = 0.34;
  belt.castShadow = true; body.add(belt);
  const buckle = roundedBox(0.14, 0.11, 0.05, mat(SEMANTIC.gold, { ramp: 'character', rim: 0.6 }), 0.02);
  buckle.position.set(0.16, 0.34, 0.3); body.add(buckle);
  // big head + face cheated toward camera (+x/+z quadrant)
  const head = ball(0.37, skin, 1, 0.96, 0.98); head.position.y = 1.12; body.add(head);
  addOutline(head, 1.06);
  const hair = ball(0.375, mat(opts.hair ?? 0x6b4230, { ramp: 'character', rim: 0.4 }), 1, 0.72, 1);
  hair.position.set(-0.05, 1.24, -0.03); body.add(hair);
  const cap = ball(0.39, capM, 1, 0.58, 1); cap.position.set(-0.02, 1.3, 0); body.add(cap);
  addOutline(cap, 1.05);
  const brim = roundedBox(0.42, 0.07, 0.36, capM, 0.03);
  brim.position.set(0.36, 1.24, 0.02); brim.rotation.z = -0.1; body.add(brim);
  const capBadge = ball(0.085, mat(SEMANTIC.gold, { ramp: 'character', rim: 0.7 }), 0.55, 1, 1);
  capBadge.position.set(0.3, 1.38, 0.12); body.add(capBadge);
  for (const sd of [-1, 1]) { // hair tufts / ears
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 8),
      mat(opts.hair ?? 0x6b4230, { ramp: 'character', rim: 0.4 }));
    tuft.position.set(-0.14, 1.5, sd * 0.2); tuft.rotation.x = sd * 0.35;
    tuft.castShadow = true; body.add(tuft);
  }
  const eyes = [], brows = [];
  for (const sd of [-1, 1]) {
    const eyeW = ball(0.085, white, 0.62, 1.25, 1);
    eyeW.position.set(0.3, 1.14, sd * 0.16); body.add(eyeW);
    const pupil = ball(0.048, dark, 0.55, 1.3, 1);
    pupil.position.set(0.345, 1.15, sd * 0.16); body.add(pupil); eyes.push(pupil);
    const glint = ball(0.018, mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.9, rim: 0 }));
    glint.position.set(0.37, 1.2, sd * 0.14); body.add(glint);
    const cheek = ball(0.075, mat(0xff9e9e, { ramp: 'character', rim: 0.3 }), 0.45, 0.65, 1);
    cheek.position.set(0.31, 1.0, sd * 0.24); body.add(cheek);
    const brow = roundedBox(0.05, 0.035, 0.13, dark, 0.015);
    brow.position.set(0.33, 1.3, sd * 0.16); brow.rotation.x = sd * 0.15; body.add(brow); brows.push(brow);
  }
  const nose = ball(0.04, mat(0xf2b98a, { ramp: 'character', rim: 0.4 }), 1, 0.8, 0.8);
  nose.position.set(0.38, 1.05, 0.02); body.add(nose);
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.02, 6, 14, Math.PI),
    mat(0x8a4a3a, { ramp: 'character', rim: 0.2 }));
  mouth.position.set(0.345, 0.97, 0.02); mouth.rotation.set(0, Math.PI / 2.6, Math.PI);
  body.add(mouth);
  // backpack with flap + letter
  const pack = roundedBox(0.4, 0.52, 0.26, mat(0x2fae7a, { ramp: 'character', rim: 0.5 }), 0.09);
  pack.position.set(-0.1, 0.62, -0.36); body.add(pack); addOutline(pack, 1.06);
  const flap = roundedBox(0.42, 0.2, 0.28, mat(0x1f8a5e, { ramp: 'character', rim: 0.5 }), 0.07);
  flap.position.set(-0.1, 0.86, -0.36); body.add(flap);
  const letter = roundedBox(0.24, 0.16, 0.03, white, 0.01);
  letter.position.set(-0.1, 0.6, -0.51); letter.rotation.z = 0.18; body.add(letter);
  const stamp = ball(0.045, mat(0xff5c5c, { ramp: 'character', rim: 0.5 }), 1, 1, 0.4);
  stamp.position.set(-0.02, 0.66, -0.53); body.add(stamp);
  // arms (capsules) + hands, legs + oversized shoes
  const feet = [], arms = [], legs = [];
  for (const sd of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.14, 4, 10), mat(0x3a5a8a, { ramp: 'character', rim: 0.4 }));
    leg.position.set(0, 0.22, sd * 0.17); leg.castShadow = true; body.add(leg); legs.push(leg);
    const shoe = roundedBox(0.42, 0.17, 0.24, mat(opts.shoe ?? 0xe94f4f, { ramp: 'character', rim: 0.55 }), 0.07);
    shoe.position.set(0.07, 0.09, sd * 0.18); body.add(shoe); addOutline(shoe, 1.07);
    const sole = roundedBox(0.44, 0.06, 0.26, white, 0.025);
    sole.position.set(0.07, 0.03, sd * 0.18); body.add(sole);
    feet.push(shoe);
    const armPivot = new THREE.Group(); armPivot.position.set(0, 0.78, sd * 0.38);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.3, 4, 10), suit);
    arm.position.y = -0.2; arm.castShadow = true; armPivot.add(arm);
    const hand = ball(0.105, skin); hand.position.y = -0.44; armPivot.add(hand);
    body.add(armPivot); arms.push(armPivot);
  }
  // scarf: knot + ribbon segments (spring chain in syncVisuals)
  const knot = ball(0.13, scarfM, 1.15, 0.8, 1); knot.position.set(0.18, 0.9, 0.1); body.add(knot);
  const scarfSegs = [];
  for (let i = 0; i < 6; i++) {
    const seg = roundedBox(0.26 - i * 0.018, 0.1, 0.22 - i * 0.014,
      i % 2 ? mat(0xffb340, { ramp: 'character', rim: 0.45 }) : scarfM, 0.04);
    seg.position.set(-0.24 - i * 0.19, 0.92, 0); body.add(seg); scarfSegs.push(seg);
  }
  const cape = roundedBox(0.12, 0.95, 0.72, mat(0x2e9cca, { ramp: 'character', rim: 0.55 }), 0.05);
  cape.position.set(-0.42, 0.52, 0); cape.rotation.z = 0.22; cape.visible = false; body.add(cape);
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.92, 24, 18),
    new THREE.MeshToonMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.26,
      depthWrite: false }));
  bubble.position.y = 0.72; bubble.visible = false; g.add(bubble);
  const bubbleGlow = makeGlow(0x9fe8ff, 2.4, 0.35);
  bubbleGlow.position.y = 0.72; bubbleGlow.visible = false; g.add(bubbleGlow);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.48, 24),
    new THREE.MeshBasicMaterial({ color: 0x241a3d, transparent: true, opacity: 0.34, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; scene.add(shadow);
  g.scale.setScalar(1.24 * (opts.scale ?? 1)); // hero reads bigger in the portrait frame
  scene.add(g);
  return { group: g, body, feet, arms, legs, brows, mouth, head, scarfSegs, scarfM, eyes, bubble, bubbleGlow, shadow, cape, suit, capM, baseScale: opts.scale ?? 1, baseSuit: opts.suit ?? 0xff7a59, baseCap: opts.cap ?? 0x2e9cca };
}
const playerMesh = buildPlayer();
// v4: companion sibling マルミ (teal/pink, smaller) + rival ミント + TA ghost
const companionMesh = buildPlayer({ suit: 0x2ec4b6, cap: 0xff8fa3, scarf: 0xfff3e0,
  hair: 0x3a2a4a, shoe: 0x7a5fd0, scale: 0.9 });
const rivalMesh = buildPlayer({ suit: 0x1f8a6e, cap: 0x14532d, scarf: 0x2ee6a8,
  hair: 0x1c2a1e, shoe: 0x2b2b3a, scale: 1.06 });
rivalMesh.group.visible = false; rivalMesh.shadow.visible = false;
const ghostMesh = (() => {
  const g = new THREE.Group();
  const gm = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true,
    opacity: 0.38, depthWrite: false });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.55, 4, 12), gm);
  body.position.y = 0.62; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), gm);
  head.position.y = 1.28; g.add(head);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.39, 16, 10), gm);
  cap.scale.y = 0.55; cap.position.y = 1.46; g.add(cap);
  g.scale.setScalar(1.2); g.visible = false; scene.add(g);
  return g;
})();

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
function confetti(x, y, n = 42) {
  const cols = [0xff8fa3, 0xffd93d, 0x2ee6a8, 0x4fb3d9, 0xc39bff, 0xff7a59];
  for (let i = 0; i < n; i++)
    burst(x + (Math.random() - 0.5) * 1.6, y + Math.random() * 0.8, 1,
      cols[i % cols.length], 2.6 + Math.random() * 2.4, 3.4, -5.5);
}
function ringBurst(x, y, color = 0xffffff) { // flat stomp/landing ring
  if (settings.reducedMotion) return;
  _c.set(color);
  for (let i = 0; i < 16; i++) {
    const pi = pCursor; const p = particles[pi]; pCursor = (pCursor + 1) % P_MAX;
    const a = i / 16 * Math.PI * 2;
    Object.assign(p, { life: 0.34, x, y: y + 0.06, z: Math.sin(a) * 0.5,
      vx: Math.cos(a) * 3.6, vy: 0.5, vz: Math.sin(a) * 1.4, g: -3 });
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
  parallax: [], ambient: null, aurora: null, godRays: null, sunGlow: null,
  coinGlow: null, atmo: null,
  time: 0, coins: 0, gems: 0, damage: 0, score: 0, timeLeft: 0, hurryWarned: false,
  checkpoint: null, hitstop: 0, trauma: 0, clearTimer: -1, respawnTimer: -1,
  reserve: null, items: [], fireballs: [], projectiles: [], pSwitchT: 0, onoff: true,
  blockMeshes: [], pipeMeshes: [], dynMeshes2: [], entityMeshes: [], firebarMeshes: [],
  cannonMeshes: [], ringMeshes: [], parcelMesh: null, mailboxMesh: null,
  stampMesh: null, keyMesh: null, keyholeMesh: null, waterMeshes: [], lavaMeshes: [],
  doorMeshes: [], vineMeshes: [], pBlockMeshes: [], itemMeshes: [], fireballMeshes: [],
  goalState: null, deathTimer: -1, introTimer: -1, pendingLevel: null,
  movie: null, attract: false, attractT: 0, titleIdleT: 0, mapWorld: 1, mapStage: 1,
  listView: false, secretClear: false, stampGot: false, parcelDelivered: false,
  clearTally: null, bird: { x: -2, y: 3, t: 0, fetchT: 0 }, autoCamX: 0,
  camX: 0, camY: 2.4, groundCamY: 0, lookX: 0, titlePan: 0,
  fpsEMA: 60, settingsFrom: 'title',
  // v4 state
  weather: null, weatherFx: null, lightShafts: null, lightningT: 0,
  combo: 0, comboT: 0, bestComboRun: 0, nearMissCd: 0,
  activeChar: 'maruo', partner: { x: -2, y: 0, vx: 0, vy: 0, facing: 1,
    grounded: true, bubble: false, runPhase: 0, blinkT: 2 },
  partnerStarMeshes: [], rival: null, raceResult: null,
  modeTA: false, taGhost: [], taRecord: [], taSampleT: 0, bossRush: null,
  bossIntroShown: false, camZoom: 0, camDip: 0, camTilt: 0, flyover: 0,
  editor: null, mapTA: false, lastRank: null, hurtFaceT: 0, victoryT: 0,
};
const P = { // player sim state (x = centre, y = feet)
  x: 0, y: 0, vx: 0, vy: 0, facing: 1, grounded: false, groundPlat: null,
  coyote: 0, buffer: 0, hearts: 3, invuln: 0, shield: false,
  magnetT: 0, springShoesT: 0, glide: false,
  dashT: 0, dashCd: 0, airDashed: false, squash: 0, runPhase: 0, blinkT: 2,
  tier: 0, starT: 0, crouch: false, skidding: false, spinning: false,
  wallDir: 0, poundState: 0, poundT: 0, tripleChain: 0, landT: 9,
  carry: null, carryKind: null, hasKey: false, swimming: false,
  glideStamina: 100, gliding: false, climbing: false, chain: 0,
  growAnimT: 0, dead: false, lookPan: 0,
};
const input = { left: false, right: false, jump: false, jumpQueued: false,
  dashQueued: false, run: false, runQueued: false, runReleased: false,
  down: false, up: false, spinQueued: false };
const playerHeight = () => P.tier >= TIER.BIG ? TUNING.playerHBig : TUNING.playerH;

function shake(amount) { if (!settings.reducedMotion) G.trauma = Math.min(1, G.trauma + amount); }

// ---------- stage building (instancing for static geometry) ----------
function disposeStage() {
  if (!G.stageGroup) return;
  G.stageGroup.traverse(o => { o.geometry?.dispose?.(); });
  scene.remove(G.stageGroup);
  G.stageGroup = null; G.dynMeshes = []; G.enemyMeshes = [];
  G.gemMeshes = []; G.pickupMeshes = []; G.springMeshes = []; G.checkpointMeshes = [];
  G.parallax = []; G.ambient = null; G.aurora = null; G.lanterns = []; G.shards = null; G.wisps = null;
  G.blockMeshes = []; G.pipeMeshes = []; G.entityMeshes = []; G.firebarMeshes = [];
  G.cannonMeshes = []; G.ringMeshes = []; G.doorMeshes = []; G.vineMeshes = [];
  G.pBlockMeshes = []; G.itemMeshes = []; G.fireballMeshes = []; G.waterMeshes = [];
  G.lavaMeshes = []; G.parcelMesh = null; G.mailboxMesh = null; G.stampMesh = null;
  G.keyMesh = null; G.keyholeMesh = null;
  G.weatherFx = null; G.lightShafts = null; G.partnerStarMeshes = [];
}
const DYNAMIC = new Set(['moving', 'buoyant', 'crumble', 'conveyor', 'donut', 'seesaw', 'rotating', 'line']);

function buildStage(level) {
  disposeStage();
  const W = level.theme, A = atmoOf(level.world), rng = mulberry32(level.seed ^ 0x9e3779b9);
  G.atmo = A;
  const g = new THREE.Group(); G.stageGroup = g; scene.add(g);
  // atmosphere: sky / fog / lights / exposure / CSS tint
  applyAtmosphere(skyMat, A);
  scene.fog.color.set(A.fog);
  scene.fog.near = 30; scene.fog.far = A.night ? 82 : 98;
  hemi.color.set(A.hemiSky); hemi.groundColor.set(A.hemiGround); hemi.intensity = A.hemiI;
  sun.color.set(A.sun); sun.intensity = A.sunI;
  fill.color.set(A.fill);
  renderer.toneMappingExposure = A.exposure;
  if (level.kind === 'cave' || level.kind === 'ghost') {
    scene.fog.color.set(0x2a2440); hemi.intensity = 0.6; sun.intensity = 1.25;
    renderer.toneMappingExposure = 0.95;
    skyMat.uniforms.uZenith.value.set(0x1c1838);
    skyMat.uniforms.uMid.value.set(0x332c58);
    skyMat.uniforms.uHorizon.value.set(0x4a4070);
    skyMat.uniforms.uSunColor.value.set(0x8a7fd0);
    document.documentElement.style.setProperty('--world-tint', 'rgba(40,30,90,.18)');
  } else if (level.kind === 'castle') {
    scene.fog.color.set(0x4a2438); renderer.toneMappingExposure = 1.02;
    skyMat.uniforms.uZenith.value.set(0x3a2038);
    skyMat.uniforms.uMid.value.set(0x6b3450);
    skyMat.uniforms.uHorizon.value.set(0xa85a4a);
  }
  document.documentElement.style.setProperty('--world-tint', A.tint);
  document.documentElement.style.setProperty('--world-accent',
    '#' + new THREE.Color(A.accent).getHexString());
  document.documentElement.style.setProperty('--world-sky',
    '#' + new THREE.Color(A.mid).getHexString());

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(),
    e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const setInst = (im, i, x, y, z, sx, sy, sz, color, rotZ = 0, rotY = 0) => {
    e.set(0, rotY, rotZ); q.setFromEuler(e);
    m4.compose(v.set(x, y, z), q, sc.set(sx, sy, sz));
    im.setMatrixAt(i, m4); if (color !== undefined && color !== null) im.setColorAt(i, _c.set(color));
  };
  const jitterCol = (hex, amt = 0.045) =>
    new THREE.Color(hex).offsetHSL((rng() - 0.5) * 0.012, 0, (rng() - 0.5) * amt).getHex();
  const depth = 3.9;

  // ----- platforms: rounded body + overhanging slab + trim + underside -----
  const statics = level.platforms.filter(p => !DYNAMIC.has(p.type));
  const bodyMat = mat(0xffffff, { map: TEXTURES[A.bodyTex], ramp: 'soft', rim: 0.12 });
  const topMat = mat(0xffffff, { map: TEXTURES[A.surface], ramp: 'soft', rim: 0.16 });
  const underMat = mat(0xffffff, { vertexColors: true, ramp: 'soft', rim: 0.1, flatShading: true });
  const trimMat = mat(0xffffff, { ramp: 'soft', rim: 0.08 });
  const bodyIM = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 1, 0.09), bodyMat, statics.length);
  const topIM = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 1, 0.16), topMat, statics.length);
  const trimIM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), trimMat, statics.length);
  const underIM = new THREE.InstancedMesh(islandUndersideGeometry(), underMat, statics.length);
  bodyIM.receiveShadow = bodyIM.castShadow = true;
  topIM.receiveShadow = topIM.castShadow = true;
  underIM.castShadow = true;
  statics.forEach((p, i) => {
    const cx = p.x + p.w / 2, thin = p.type === 'oneway';
    const topCol = p.type === 'ice' ? 0xdff4ff : jitterCol(A.top, 0.05);
    // slab top == collision top (p.y) exactly; slab overhangs the body
    setInst(topIM, i, cx, p.y - 0.17, 0, p.w + 0.34, 0.34, depth + 0.34, topCol);
    setInst(bodyIM, i, cx, p.y - (thin ? 0.42 : 0.78), 0, p.w, thin ? 0.34 : 0.95, depth,
      jitterCol(A.side, 0.05));
    // dark trim lip under the slab's front edge
    setInst(trimIM, i, cx, p.y - 0.4, depth / 2 + 0.1, p.w + 0.2, 0.13, 0.16,
      jitterCol(A.under, 0.03));
    setInst(underIM, i, cx, p.y - (thin ? 0.55 : 1.18), 0,
      p.w * 0.84, thin ? 1.7 : 2.05 + rng() * 0.55, depth * 0.74,
      jitterCol(A.side, 0.04), 0, rng() * Math.PI);
  });
  g.add(bodyIM, topIM, trimIM, underIM);

  // hanging vines / icicles / chains on the front lip + floating shards
  const vineN = statics.length * 3;
  const vineIM = new THREE.InstancedMesh(
    jitterGeometry(new THREE.ConeGeometry(0.11, 0.62, 6), 0.05),
    mat(0xffffff, { ramp: 'soft', rim: 0.1, flatShading: true }), vineN);
  for (let i = 0; i < vineN; i++) {
    const p = statics[Math.floor(rng() * statics.length)];
    const s = 0.7 + rng() * 1.1;
    setInst(vineIM, i, p.x + 0.3 + rng() * (p.w - 0.6), p.y - 0.62 * s, depth / 2 + 0.14,
      s, s, s, jitterCol(level.world === 3 ? 0xbdeaff : A.leaf, 0.07), Math.PI);
  }
  g.add(vineIM);
  const shardIM = new THREE.InstancedMesh(
    jitterGeometry(new THREE.OctahedronGeometry(0.4, 0), 0.12),
    mat(0xffffff, { ramp: 'soft', rim: 0.18, flatShading: true }), 44);
  const shardSeeds = [];
  for (let i = 0; i < 44; i++) {
    const p = statics[Math.floor(rng() * statics.length)];
    shardSeeds.push({ x: p.x + rng() * p.w, y: p.y - 3.4 - rng() * 3.4,
      z: -4.5 + rng() * 4.5, s: 0.22 + rng() * 0.5, ph: rng() * 6.28 });
    setInst(shardIM, i, 0, -999, 0, 1, 1, 1, jitterCol(A.under, 0.06));
  }
  shardIM.userData.seeds = shardSeeds;
  g.add(shardIM); G.shards = shardIM;

  // ----- dynamic platforms (individual groups, same recipe) -----
  for (const p of level.platforms) {
    if (!DYNAMIC.has(p.type)) continue;
    const grp = new THREE.Group();
    const bodyC = p.type === 'conveyor' ? 0x4a5064 : A.side;
    const topC = p.type === 'conveyor' ? 0x2e3348 : p.type === 'crumble' ? 0xc9a06c : A.top;
    const body = roundedBox(p.w, 0.95, depth, mat(bodyC, { map: TEXTURES[A.bodyTex], ramp: 'soft' }), 0.09);
    body.position.y = -0.78; grp.add(body);
    const top = roundedBox(p.w + 0.34, 0.34, depth + 0.34,
      mat(topC, { map: TEXTURES[p.type === 'conveyor' ? 'metal' : A.surface], ramp: 'soft' }), 0.15);
    top.position.y = -0.17; grp.add(top);
    const trim = box(p.w + 0.2, 0.13, 0.16, mat(A.under, { ramp: 'soft' }));
    trim.position.set(0, -0.4, depth / 2 + 0.1); grp.add(trim);
    if (p.type === 'conveyor') {
      for (let i = 0; i < Math.floor(p.w); i++) {
        const arrow = roundedBox(0.44, 0.07, 0.52,
          mat(SEMANTIC.gold, { emissive: 0x7a5200, emissiveIntensity: 0.55, ramp: 'soft' }), 0.03);
        arrow.position.set(-p.w / 2 + 0.6 + i, 0.04, 0);
        arrow.rotation.y = p.dir > 0 ? -0.6 : 0.6; grp.add(arrow);
      }
    }
    if (p.type === 'crumble') {
      for (let i = 0; i < 4; i++) {
        const crack = box(0.5 + rng() * 0.6, 0.05, 0.1, mat(0x6b4a2a, { ramp: 'soft' }));
        crack.position.set((rng() - 0.5) * p.w * 0.7, 0.03, (rng() - 0.5) * 2.6);
        crack.rotation.y = rng() * 3; grp.add(crack);
      }
    }
    if (p.type === 'moving' || p.type === 'buoyant') { // little propeller / balloon
      const prop = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const blade = roundedBox(0.12, 0.62, 0.05, mat(A.accent, { ramp: 'soft' }), 0.04);
        blade.position.y = 0.3;
        const holder = new THREE.Group(); holder.rotation.z = i * Math.PI * 2 / 3;
        holder.add(blade); prop.add(holder);
      }
      prop.position.set(0, -1.75, depth / 2 - 0.4);
      grp.add(prop); grp.userData.prop = prop;
    }
    const under = new THREE.Mesh(islandUndersideGeometry(),
      mat(A.side, { vertexColors: true, ramp: 'soft', flatShading: true }));
    under.scale.set(p.w * 0.84, 2.1, depth * 0.74);
    under.position.y = -1.18; under.castShadow = true; grp.add(under);
    grp.position.set(p.x + p.w / 2, p.y, 0);
    g.add(grp); G.dynMeshes.push({ plat: p, mesh: grp });
  }

  // ----- scatter: grass, flowers, pebbles, mushrooms/crystals -----
  const decoPlats = statics.filter(p => p.type === 'normal' && p.w > 2.6 && !p.bonus);
  const pickPlat = () => decoPlats[Math.floor(rng() * decoPlats.length)] || statics[0];
  // decor ALWAYS behind the play plane (z<0): foreground objects occluded the hero
  const edgeZ = () => -1.15 - rng() * 0.75;
  // grass tuft = 3 merged faceted blades, wind-sway shader
  const blade = new THREE.ConeGeometry(0.07, 0.55, 5); blade.translate(0, 0.27, 0);
  const tuftGeo = mergeGeo([0, 1, 2].map(i => {
    const b = blade.clone();
    b.applyMatrix4(new THREE.Matrix4().makeRotationZ((i - 1) * 0.38));
    b.translate((i - 1) * 0.09, 0, (i % 2) * 0.07);
    return b;
  }));
  const grassMat = addWindSway(mat(0xffffff, { ramp: 'soft', rim: 0.12, flatShading: true }), 0.1);
  const grassN = 380;
  const grassIM = new THREE.InstancedMesh(tuftGeo, grassMat, grassN);
  for (let i = 0; i < grassN; i++) {
    const p = pickPlat(), s = 0.75 + rng() * 0.9;
    setInst(grassIM, i, p.x + 0.25 + rng() * (p.w - 0.5), p.y - 0.02, edgeZ(),
      s, s * (0.85 + rng() * 0.5), s,
      jitterCol(level.world === 3 ? 0xdff4ff : A.leaf, 0.09), 0, rng() * 3.14);
  }
  g.add(grassIM);
  // flowers: stem + head
  const flowerN = 150;
  const stemIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.03, 0.34, 5),
    mat(0x2f8a4a, { ramp: 'soft' }), flowerN);
  const headIM = new THREE.InstancedMesh(jitterGeometry(new THREE.IcosahedronGeometry(0.11, 0), 0.03),
    mat(0xffffff, { ramp: 'soft', rim: 0.25, flatShading: true }), flowerN);
  const flowerCols = [0xff8fa3, 0xffd93d, 0xffffff, 0xc39bff, 0xff7a59];
  for (let i = 0; i < flowerN; i++) {
    const p = pickPlat(), fx = p.x + 0.3 + rng() * (p.w - 0.6), fz = edgeZ(), s = 0.8 + rng() * 0.7;
    setInst(stemIM, i, fx, p.y + 0.16 * s, fz, s, s, s);
    setInst(headIM, i, fx, p.y + 0.38 * s, fz, s, s * 0.8, s,
      flowerCols[Math.floor(rng() * flowerCols.length)]);
  }
  g.add(stemIM, headIM);
  // pebbles + mushrooms / crystals
  const pebIM = new THREE.InstancedMesh(
    jitterGeometry(new THREE.DodecahedronGeometry(0.16, 0), 0.05),
    mat(0xffffff, { ramp: 'soft', flatShading: true }), 130);
  pebIM.castShadow = true;
  for (let i = 0; i < 130; i++) {
    const p = pickPlat(), s = 0.6 + rng() * 1.3;
    setInst(pebIM, i, p.x + 0.3 + rng() * (p.w - 0.6), p.y + 0.05, edgeZ(),
      s, s * 0.65, s, jitterCol(A.side, 0.1), 0, rng() * 3.14);
  }
  g.add(pebIM);
  const shroomN = 60;
  const shroomIM = new THREE.InstancedMesh(
    jitterGeometry(new THREE.ConeGeometry(0.2, 0.3, 8), 0.04),
    mat(0xffffff, { ramp: 'soft', rim: 0.35, flatShading: true,
      emissive: A.night ? 0x2a6b8a : 0x000000, emissiveIntensity: 0.7 }), shroomN);
  for (let i = 0; i < shroomN; i++) {
    const p = pickPlat(), s = 0.7 + rng() * 1.2;
    setInst(shroomIM, i, p.x + 0.35 + rng() * (p.w - 0.7), p.y + 0.16 * s,
      -1.55 - rng() * 0.35, s, s, s,
      jitterCol(level.world === 6 || level.world === 3 ? 0x7fe8ff : 0xff8fa3, 0.06));
  }
  g.add(shroomIM);

  // ----- trees (archetype per world) + props -----
  const treeN = Math.min(84, decoPlats.length * 2 + 12);
  const trunkIM = new THREE.InstancedMesh(
    jitterGeometry(new THREE.CylinderGeometry(0.1, 0.17, 1.05, 7), 0.03),
    mat(0xffffff, { map: TEXTURES.wood, ramp: 'soft', flatShading: true }), treeN);
  trunkIM.castShadow = true;
  let canopyGeo;
  if (level.world === 3 || level.world === 6) { // pine / crystal spire
    canopyGeo = mergeGeo([0, 1, 2].map(i => {
      const c = jitterGeometry(new THREE.ConeGeometry(0.78 - i * 0.19, 0.95, 8), 0.06);
      c.translate(0, i * 0.52, 0); return c;
    }));
  } else if (level.world === 2) { // cactus arms
    const main = new THREE.CapsuleGeometry(0.3, 0.95, 4, 10); main.translate(0, 0.45, 0);
    const armL = new THREE.CapsuleGeometry(0.17, 0.45, 4, 8);
    armL.applyMatrix4(new THREE.Matrix4().makeRotationZ(0.5)); armL.translate(-0.48, 0.62, 0);
    const armR = new THREE.CapsuleGeometry(0.17, 0.38, 4, 8);
    armR.applyMatrix4(new THREE.Matrix4().makeRotationZ(-0.5)); armR.translate(0.48, 0.85, 0);
    canopyGeo = mergeGeo([main, armL, armR]);
  } else { // broadleaf / palm-ish puff canopy: 4 jittered blobs
    canopyGeo = mergeGeo(
      [[0, 0.35, 0, 0.72], [-0.5, 0.05, 0.12, 0.5], [0.5, 0.08, -0.1, 0.54], [0.05, 0.05, 0.42, 0.46]]
        .map(([x, y, z, r]) => {
          const b = jitterGeometry(new THREE.IcosahedronGeometry(r, 1), 0.09);
          b.translate(x, y, z); return b;
        }));
  }
  const canopyIM = new THREE.InstancedMesh(canopyGeo,
    mat(0xffffff, { ramp: 'soft', rim: 0.22, flatShading: true }), treeN);
  canopyIM.castShadow = true;
  for (let i = 0; i < treeN; i++) {
    const p = pickPlat();
    const tx = p.x + 0.55 + rng() * (p.w - 1.1);
    const tz = -1.5 - rng() * 0.45;
    const s = 0.95 + rng() * 0.85;
    setInst(trunkIM, i, tx, p.y + 0.5 * s, tz, s, s, s, jitterCol(A.trunk, 0.05),
      level.world === 4 ? (rng() - 0.5) * 0.22 : 0);
    setInst(canopyIM, i, tx, p.y + (level.world === 2 ? 0.95 : 1.35) * s, tz,
      s, s * (level.world === 4 ? 0.72 : 1.05), s,
      jitterCol(level.world === 2 ? (rng() < 0.4 ? 0x3fbf8a : 0x2e9e7a)
        : rng() < 0.35 ? A.leaf2 : A.leaf, 0.07), 0, rng() * 3.14);
  }
  g.add(trunkIM, canopyIM);
  // crates / barrels / signs at platform edges
  const crateIM = new THREE.InstancedMesh(new RoundedBoxGeometry(0.62, 0.62, 0.62, 2, 0.06),
    mat(0xffffff, { map: TEXTURES.wood, ramp: 'soft' }), 42);
  crateIM.castShadow = crateIM.receiveShadow = true;
  for (let i = 0; i < 42; i++) {
    const p = pickPlat(), s = 0.8 + rng() * 0.55;
    setInst(crateIM, i, p.x + 0.5 + rng() * (p.w - 1), p.y + 0.31 * s,
      -1.55 - rng() * 0.3, s, s, s, jitterCol(0xd9a86c, 0.06), 0, rng() * 0.7);
  }
  g.add(crateIM);
  const barrelIM = new THREE.InstancedMesh(
    jitterGeometry(new THREE.CylinderGeometry(0.3, 0.34, 0.72, 10), 0.02),
    mat(0xffffff, { map: TEXTURES.wood, ramp: 'soft', flatShading: true }), 36);
  barrelIM.castShadow = true;
  for (let i = 0; i < 36; i++) {
    const p = pickPlat(), s = 0.85 + rng() * 0.5;
    setInst(barrelIM, i, p.x + 0.5 + rng() * (p.w - 1), p.y + 0.36 * s,
      -1.6 - rng() * 0.3, s, s, s, jitterCol(level.world === 5 ? 0xb8a6d9 : 0xa87a4e, 0.06));
  }
  g.add(barrelIM);
  // lanterns: posts + emissive orbs + glow sprites (few, culled in sync)
  G.lanterns = [];
  const lanternPlats = decoPlats.filter((_, i) => i % 3 === 0).slice(0, 14);
  for (const p of lanternPlats) {
    const grp = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.25, 7),
      mat(0x3a3555, { ramp: 'soft' }));
    post.position.y = 0.62; post.castShadow = true; grp.add(post);
    const orb = ball(0.17, mat(0xffe9b8, { emissive: 0xffb340, emissiveIntensity: 1.15, ramp: 'soft', rim: 0 }));
    orb.position.y = 1.36; grp.add(orb);
    const capTop = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.22, 8),
      mat(A.accent, { ramp: 'soft' }));
    capTop.position.y = 1.58; grp.add(capTop);
    const glow = makeGlow(0xffc978, 1.7, A.night ? 0.85 : 0.4);
    glow.position.y = 1.36; grp.add(glow);
    grp.position.set(p.x + 0.55 + rng() * (p.w - 1.1), p.y, -1.55);
    g.add(grp); G.lanterns.push(grp);
  }

  // ----- coins (+glow halos), gems, pickups, springs, spikes -----
  const coinGeo = mergeGeo([
    new THREE.CylinderGeometry(0.3, 0.3, 0.09, 22).rotateX(Math.PI / 2),
    new THREE.TorusGeometry(0.3, 0.055, 8, 24),
  ]);
  G.coinMesh = new THREE.InstancedMesh(coinGeo,
    mat(SEMANTIC.gold, { emissive: 0x8a5a00, emissiveIntensity: 0.55, ramp: 'character', rim: 0.55 }),
    Math.max(1, level.coins.length));
  G.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  g.add(G.coinMesh);
  G.coinGlow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.35, 1.35),
    new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xffd968, transparent: true,
      opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
    Math.max(1, level.coins.length));
  G.coinGlow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  g.add(G.coinGlow);
  for (const gem of level.gems) {
    const grp = new THREE.Group();
    const mesh = new THREE.Mesh(jitterGeometry(new THREE.OctahedronGeometry(0.42, 0), 0.03),
      mat(0x4fe3c1, { emissive: 0x0a8a68, emissiveIntensity: 0.8, ramp: 'character', rim: 0.65, flatShading: true }));
    mesh.castShadow = true; addOutline(mesh, 1.1); grp.add(mesh);
    const glow = makeGlow(0x4fe3c1, 2.1, 0.65); grp.add(glow);
    grp.position.set(gem.x, gem.y, 0);
    g.add(grp); G.gemMeshes.push({ gem, mesh: grp, inner: mesh });
  }
  for (const s of level.springs) {
    const grp = new THREE.Group();
    const base = roundedBox(0.86, 0.2, 0.86, mat(0x3a3555, { ramp: 'soft' }), 0.06);
    base.position.y = 0.1; grp.add(base);
    const pad = roundedBox(0.92, 0.18, 0.92,
      mat(SEMANTIC.mint, { emissive: 0x0a7a55, emissiveIntensity: 0.5, ramp: 'character', rim: 0.5 }), 0.07);
    pad.position.y = 0.46; grp.add(pad); addOutline(pad, 1.06);
    for (let i = 0; i < 3; i++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.055, 8, 20),
        mat(0xd8e2f0, { ramp: 'soft', rim: 0.4 }));
      coil.rotation.x = Math.PI / 2; coil.position.y = 0.22 + i * 0.1; grp.add(coil);
    }
    const glow = makeGlow(SEMANTIC.mint, 1.5, 0.4); glow.position.y = 0.5; grp.add(glow);
    grp.position.set(s.x, s.y, 0); g.add(grp);
    G.springMeshes.push({ spring: s, mesh: grp, anim: 0 });
  }
  const spikeCount = level.spikes.reduce((n, s) => n + Math.ceil(s.w / 0.34), 0);
  if (spikeCount) {
    const spikeIM = new THREE.InstancedMesh(
      jitterGeometry(new THREE.ConeGeometry(0.18, 0.58, 7), 0.03),
      mat(SEMANTIC.danger, { emissive: 0x7a1010, emissiveIntensity: 0.35, ramp: 'soft', flatShading: true }),
      spikeCount);
    let idx = 0;
    for (const s of level.spikes)
      for (let x = s.x + 0.17; x < s.x + s.w; x += 0.34)
        setInst(spikeIM, idx++, x, s.y + 0.28, 0, 1, 1, 1, jitterCol(0xff8a7a, 0.05));
    spikeIM.count = idx; g.add(spikeIM);
    const spikeBase = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      mat(0x3a3555, { ramp: 'soft' }), level.spikes.length);
    level.spikes.forEach((s, i) =>
      setInst(spikeBase, i, s.x + s.w / 2, s.y + 0.04, 0, s.w + 0.15, 0.1, 0.85));
    g.add(spikeBase);
  }

  // wind zones: translucent volume + streaks
  for (const z of level.windZones) {
    const vol = new THREE.Mesh(new THREE.BoxGeometry(z.w, z.h, 3.4),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, depthWrite: false }));
    vol.position.set(z.x + z.w / 2, z.y + z.h / 2, 0); g.add(vol);
  }

  // ----- checkpoints + goal (flags, rings, light pillars) -----
  const flagMesh = (x, y, color, big = false) => {
    const grp = new THREE.Group();
    const hgt = big ? 6.2 : 2.3;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, hgt, 10),
      mat(0xf2f5ff, { ramp: 'soft', rim: 0.4 }));
    pole.position.y = hgt / 2; pole.castShadow = true; grp.add(pole);
    const flagGeo = new THREE.PlaneGeometry(big ? 1.55 : 1.0, big ? 0.95 : 0.62, 8, 3);
    const flag = new THREE.Mesh(flagGeo,
      mat(color, { emissive: color, emissiveIntensity: 0.22, ramp: 'soft',
        side: THREE.DoubleSide }));
    flag.position.set((big ? 0.82 : 0.54), big ? 5.55 : 1.92, 0);
    flag.castShadow = true; grp.add(flag);
    const knob = ball(big ? 0.18 : 0.13, mat(SEMANTIC.gold, { emissive: 0x7a5200, emissiveIntensity: 0.5, ramp: 'character', rim: 0.6 }));
    knob.position.y = hgt + 0.08; grp.add(knob);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(big ? 0.85 : 0.6, 0.05, 8, 30),
      mat(color, { emissive: color, emissiveIntensity: 0.55, ramp: 'soft' }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.06; grp.add(ring);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 7, 14, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    pillar.position.y = 3.5; grp.add(pillar);
    const glow = makeGlow(color, big ? 3.2 : 2.0, big ? 0.6 : 0.25);
    glow.position.y = hgt - 0.4; grp.add(glow);
    grp.position.set(x, y, -0.9); g.add(grp);
    return { grp, flag, pillar, ring };
  };
  for (const c of level.checkpoints) {
    const f = flagMesh(c.x, c.y, 0x9aa3b8);
    G.checkpointMeshes.push({ cp: c, flag: f.flag, pillar: f.pillar, ring: f.ring, grp: f.grp });
  }
  if (level.goal) {
    const f = flagMesh(level.goal.x, level.goal.y, A.accent, true);
    G.goalFlag = f.flag; G.goalGrp = f.grp; f.pillar.material.opacity = 0.16;
  } else { G.goalFlag = null; G.goalGrp = null; }

  // ----- blocks / pipes / doors / vines / hazards / originals -----
  const blockTex = kind => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const bg = { gift: '#f5a623', coin: '#f5a623', multi: '#f5a623', brick: '#c65b39',
      hidden: '#f5a623', note: '#fff3e0', pswitch: '#4fb3d9', onoff: '#ff5c5c',
      pow: '#7a6fd0', cracked: '#9a8a7a', used: '#a87a4e', onoffSolid: '#ff8a7a',
      solid: '#b8a6d9' }[kind] || '#f5a623';
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#2e2440'; ctx.lineWidth = 9; ctx.strokeRect(5, 5, 118, 118);
    ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.fillRect(9, 9, 110, 26);
    ctx.fillStyle = '#2e2440'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (['gift', 'coin', 'multi', 'hidden'].includes(kind)) {
      ctx.font = '900 74px sans-serif'; ctx.fillStyle = '#fff8ea';
      ctx.fillText('?', 64, 70);
      ctx.fillStyle = '#2e2440';
      for (const [rx, ry] of [[16, 16], [112, 16], [16, 112], [112, 112]]) {
        ctx.beginPath(); ctx.arc(rx, ry, 6, 0, 7); ctx.fill();
      }
    } else if (kind === 'brick') {
      ctx.strokeStyle = '#7a3420'; ctx.lineWidth = 6;
      for (const yy of [42, 85]) { ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(128, yy); ctx.stroke(); }
      for (const [xx, yy] of [[64, 0], [32, 42], [96, 42], [64, 85]]) {
        ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx, yy + 42); ctx.stroke();
      }
    } else if (kind === 'note') {
      ctx.font = '900 72px sans-serif'; ctx.fillStyle = '#e94f4f'; ctx.fillText('♪', 64, 68);
    } else if (kind === 'pswitch') {
      ctx.font = '900 70px sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText('P', 64, 68);
    } else if (kind === 'onoff' || kind === 'onoffSolid') {
      ctx.font = '900 34px sans-serif'; ctx.fillStyle = '#fff';
      ctx.fillText(kind === 'onoff' ? 'ON' : '■', 64, 68);
    } else if (kind === 'pow') {
      ctx.font = '900 40px sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText('POW', 64, 68);
    } else if (kind === 'cracked') {
      ctx.strokeStyle = '#4a3a2a'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(20, 10); ctx.lineTo(55, 50); ctx.lineTo(40, 85);
      ctx.lineTo(75, 118); ctx.moveTo(55, 50); ctx.lineTo(105, 65); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  const blockMats = {};
  const blockGeo = new RoundedBoxGeometry(1, 1, 1, 2, 0.07);
  for (const b of level.blocks) {
    if (!blockMats[b.type]) blockMats[b.type] =
      mat(0xffffff, { map: blockTex(b.type), ramp: 'character', rim: 0.35 });
    const mesh = new THREE.Mesh(blockGeo, blockMats[b.type]);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.set(b.x, b.y, 0);
    if (b.type === 'hidden') mesh.visible = false;
    if (b.type === 'gift') mesh.add(makeGlow(0xffc93d, 1.9, 0.4));
    g.add(mesh);
    G.blockMeshes.push({ block: b, mesh, usedMat: null });
  }
  G._usedBlockMat = mat(0xffffff, { map: blockTex('used'), ramp: 'soft', rim: 0.15 });
  // pipes (green mail tubes)
  for (const pipe of level.pipes) {
    const grp = new THREE.Group();
    const tubeM = mat(0x2fae5f, { ramp: 'character', rim: 0.45 });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.56, pipe.h, 18), tubeM);
    tube.position.y = pipe.h / 2; tube.castShadow = tube.receiveShadow = true; grp.add(tube);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.42, 18),
      mat(0x37c96e, { ramp: 'character', rim: 0.5 }));
    lip.position.y = pipe.h - 0.1; lip.castShadow = true; grp.add(lip);
    addOutline(lip, 1.05);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.54, 18),
      new THREE.MeshBasicMaterial({ color: 0x12351f }));
    hole.rotation.x = -Math.PI / 2; hole.position.y = pipe.h + 0.12; grp.add(hole);
    if (pipe.warp) {
      const glow = makeGlow(0x2ee6a8, 2.0, 0.5); glow.position.y = pipe.h + 0.4; grp.add(glow);
      const sign = roundedBox(0.7, 0.42, 0.08, mat(0xfff3e0, { ramp: 'soft' }), 0.04);
      sign.position.set(0, pipe.h * 0.55, 0.62); grp.add(sign);
    }
    grp.position.set(pipe.x, pipe.y, 0);
    g.add(grp); G.pipeMeshes.push({ pipe, mesh: grp });
  }
  for (const door of level.doors) {
    const grp = new THREE.Group();
    const frame = roundedBox(1.15, 2.0, 0.24, mat(0x5a4478, { ramp: 'soft' }), 0.06);
    frame.position.y = 1.0; grp.add(frame);
    const inner = roundedBox(0.9, 1.75, 0.1, mat(0x2a2440,
      { emissive: 0x4a3a8a, emissiveIntensity: 0.6, ramp: 'soft' }), 0.05);
    inner.position.set(0, 0.92, 0.1); grp.add(inner);
    const knob = ball(0.07, mat(SEMANTIC.gold, { ramp: 'character', rim: 0.6 }));
    knob.position.set(0.32, 0.95, 0.2); grp.add(knob);
    grp.add(makeGlow(0x9a7fff, 2.2, 0.4)).children;
    grp.children[grp.children.length - 1].position.y = 1.1;
    grp.position.set(door.x, door.y, -0.7);
    g.add(grp); G.doorMeshes.push({ door, mesh: grp });
  }
  for (const vine of level.vines) {
    const grp = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, vine.h, 8),
      mat(0x2f8a4a, { ramp: 'soft' }));
    stem.position.y = vine.h / 2; grp.add(stem);
    for (let i = 0; i < 7; i++) {
      const leaf = ball(0.17, mat(0x58c96b, { ramp: 'soft', rim: 0.3 }), 1.3, 0.5, 0.8);
      leaf.position.set((i % 2 ? 0.22 : -0.22), 0.5 + i * (vine.h / 7.5), 0.1);
      grp.add(leaf);
    }
    grp.position.set(vine.x, vine.y, -0.4);
    g.add(grp); G.vineMeshes.push({ vine, mesh: grp });
  }
  for (const wz of level.waterZones) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(wz.w, wz.h, 3.6),
      new THREE.MeshToonMaterial({ color: 0x2e9cca, transparent: true, opacity: 0.42,
        depthWrite: false }));
    mesh.position.set(wz.x + wz.w / 2, wz.y + wz.h / 2, 0);
    g.add(mesh); G.waterMeshes.push({ zone: wz, mesh });
    const surf = new THREE.Mesh(new THREE.PlaneGeometry(wz.w, 3.8), makeWaterMaterial(0x35c4dc));
    surf.rotation.x = -Math.PI / 2;
    surf.position.set(wz.x + wz.w / 2, wz.surfaceY, 0);
    g.add(surf);
  }
  for (const lz of level.lavaZones) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(lz.w, lz.h, 3.8),
      mat(0xff5a2a, { emissive: 0xb02a00, emissiveIntensity: 0.95, ramp: 'soft' }));
    mesh.position.set(lz.x + lz.w / 2, lz.y + lz.h / 2, 0);
    mesh.add(makeGlow(0xff7a3a, 4.5, 0.55));
    g.add(mesh); G.lavaMeshes.push({ zone: lz, mesh });
  }
  for (const fb of level.firebars) {
    const grp = new THREE.Group();
    const hub = ball(0.3, mat(0x3a3555, { ramp: 'character', rim: 0.4 }));
    grp.add(hub); addOutline(hub, 1.08);
    const balls = [];
    for (let i = 1; i <= 5; i++) {
      const b = ball(0.24, mat(0xff7a3a,
        { emissive: 0xb02a00, emissiveIntensity: 0.9, ramp: 'character', rim: 0.5 }));
      b.add(makeGlow(0xff8a4a, 1.15, 0.6));
      grp.add(b); balls.push(b);
    }
    grp.position.set(fb.x, fb.y, 0);
    g.add(grp); G.firebarMeshes.push({ fb, mesh: grp, balls });
  }
  for (const cn of level.cannons) {
    const grp = new THREE.Group();
    const base = roundedBox(0.95, 1.15, 0.95, mat(0x3a3555, { ramp: 'soft', rim: 0.3 }), 0.08);
    base.position.y = 0.58; grp.add(base); addOutline(base, 1.05);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.85, 14),
      mat(0x22223a, { ramp: 'character', rim: 0.45 }));
    barrel.rotation.z = Math.PI / 2; barrel.position.set(-0.55, 0.85, 0);
    barrel.castShadow = true; grp.add(barrel);
    const ringM = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.07, 8, 18),
      mat(SEMANTIC.gold, { ramp: 'character', rim: 0.5 }));
    ringM.rotation.y = Math.PI / 2; ringM.position.set(-0.95, 0.85, 0); grp.add(ringM);
    grp.position.set(cn.x, cn.y, 0);
    g.add(grp); G.cannonMeshes.push({ cannon: cn, mesh: grp });
  }
  for (const ring of level.rings) {
    const grp = new THREE.Group();
    const tor = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.11, 10, 28),
      mat(0x7fe8ff, { emissive: 0x1a7a9e, emissiveIntensity: 0.8, ramp: 'character', rim: 0.6 }));
    grp.add(tor); grp.add(makeGlow(0x7fe8ff, 2.6, 0.5));
    grp.position.set(ring.x, ring.y, 0);
    g.add(grp); G.ringMeshes.push({ ring, mesh: grp });
  }
  for (const pb of level.pBlocks) {
    const mesh = new THREE.Mesh(blockGeo,
      new THREE.MeshToonMaterial({ color: 0x4fb3d9, transparent: true, opacity: 0.3,
        depthWrite: false }));
    mesh.position.set(pb.x, pb.y, 0);
    g.add(mesh); G.pBlockMeshes.push({ pb, mesh });
  }
  // parcel + mailbox + stamp + key/keyhole (originals)
  const parcelMeshOf = () => {
    const grp = new THREE.Group();
    const boxM = roundedBox(0.72, 0.56, 0.56, mat(0xd9a86c, { map: TEXTURES.wood, ramp: 'character', rim: 0.45 }), 0.06);
    boxM.position.y = 0.28; grp.add(boxM); addOutline(boxM, 1.06);
    const tape = roundedBox(0.74, 0.14, 0.58, mat(0xe94f4f, { ramp: 'character', rim: 0.4 }), 0.03);
    tape.position.y = 0.5; grp.add(tape);
    const label = roundedBox(0.34, 0.22, 0.04, mat(0xffffff, { ramp: 'soft' }), 0.02);
    label.position.set(0, 0.3, 0.3); grp.add(label);
    return grp;
  };
  G._parcelMeshOf = parcelMeshOf;
  if (level.parcel) {
    const mesh = parcelMeshOf();
    mesh.position.set(level.parcel.x, level.parcel.y, 0);
    g.add(mesh); G.parcelMesh = mesh;
  }
  if (level.mailbox) {
    const grp = new THREE.Group();
    const post = roundedBox(0.16, 1.0, 0.16, mat(0x5a4632, { ramp: 'soft' }), 0.04);
    post.position.y = 0.5; grp.add(post);
    const boxM = roundedBox(0.95, 0.72, 0.7, mat(0xe94f4f, { ramp: 'character', rim: 0.5 }), 0.14);
    boxM.position.y = 1.3; grp.add(boxM); addOutline(boxM, 1.05);
    const slot = roundedBox(0.6, 0.1, 0.06, mat(0x2b2b3a, { ramp: 'soft' }), 0.03);
    slot.position.set(0, 1.45, 0.37); grp.add(slot);
    const flagM = roundedBox(0.08, 0.55, 0.3, mat(SEMANTIC.gold, { ramp: 'character', rim: 0.5 }), 0.03);
    flagM.position.set(0.55, 1.75, 0); grp.add(flagM);
    grp.add(makeGlow(0xff8fa3, 2.4, 0.45));
    grp.children[grp.children.length - 1].position.y = 1.3;
    grp.position.set(level.mailbox.x, level.mailbox.y, -0.6);
    g.add(grp); G.mailboxMesh = grp;
  }
  if (level.stamp) {
    const grp = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.1, 24),
      mat(0xfff3e0, { emissive: 0x8a6a2a, emissiveIntensity: 0.35, ramp: 'character', rim: 0.55 }));
    disc.rotation.x = Math.PI / 2; grp.add(disc); addOutline(disc, 1.07);
    const star = ball(0.24, mat(0xe94f4f, { emissive: 0x7a1010, emissiveIntensity: 0.5, ramp: 'character', rim: 0.5 }),
      1, 1, 0.45);
    star.position.z = 0.08; grp.add(star);
    grp.add(makeGlow(0xffd93d, 2.2, 0.6));
    grp.position.set(level.stamp.x, level.stamp.y, 0);
    g.add(grp); G.stampMesh = grp;
  }
  if (level.key) {
    const grp = new THREE.Group();
    const ringK = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.08, 8, 20),
      mat(SEMANTIC.gold, { emissive: 0x7a5200, emissiveIntensity: 0.6, ramp: 'character', rim: 0.6 }));
    grp.add(ringK);
    const shaft = roundedBox(0.62, 0.13, 0.13, mat(SEMANTIC.gold, { ramp: 'character', rim: 0.6 }), 0.04);
    shaft.position.x = 0.5; grp.add(shaft);
    const tooth = roundedBox(0.13, 0.3, 0.13, mat(SEMANTIC.gold, { ramp: 'character', rim: 0.6 }), 0.04);
    tooth.position.set(0.72, -0.16, 0); grp.add(tooth);
    grp.add(makeGlow(0xffd93d, 2.0, 0.6));
    grp.position.set(level.key.x, level.key.y, 0);
    g.add(grp); G.keyMesh = grp;
  }
  if (level.keyhole) {
    const grp = new THREE.Group();
    const frame = roundedBox(1.3, 2.3, 0.3, mat(0x2e9cca, { ramp: 'character', rim: 0.5 }), 0.1);
    frame.position.y = 1.15; grp.add(frame); addOutline(frame, 1.04);
    const hole = ball(0.3, mat(0x12304a, { ramp: 'soft' }), 1, 1.25, 0.4);
    hole.position.set(0, 1.35, 0.17); grp.add(hole);
    grp.add(makeGlow(0x7fe8ff, 2.8, 0.5));
    grp.children[grp.children.length - 1].position.y = 1.3;
    grp.position.set(level.keyhole.x, level.keyhole.y, -0.8);
    g.add(grp); G.keyholeMesh = grp;
  }

  // enemies
  for (const en of level.enemies) {
    const mesh = buildEnemy(en);
    g.add(mesh); G.enemyMeshes.push({ en, mesh });
  }

  // ----- sky dressing: puff clouds (3 layers + cloud sea) -----
  const cloudN = 168;
  G.clouds = new THREE.InstancedMesh(cloudGeometry(),
    mat(0xffffff, { vertexColors: true, ramp: 'soft', rim: 0.14, flatShading: true }), cloudN);
  G.clouds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  G.clouds.frustumCulled = false;
  G.clouds.userData.seeds = Array.from({ length: cloudN }, (_, i) => {
    const layer = i % 10;
    if (layer < 4) return { x: rng() * 190 - 35, y: -12.3 - rng() * 2.2, z: -11 - rng() * 14,
      s: 1.45 + rng() * 1.5, par: 0.82, drift: 0.14, col: A.cloudShade };
    if (layer < 7) return { x: rng() * 190 - 35, y: 7.6 + rng() * 4.6, z: -19 - rng() * 16,
      s: 1.15 + rng() * 1.5, par: 0.5, drift: 0.3, col: rng() < 0.5 ? A.cloudLit : A.cloudMid };
    if (layer < 9) return { x: rng() * 190 - 35, y: -1.5 + rng() * 7.5, z: -27 - rng() * 18,
      s: 0.95 + rng() * 1.3, par: 0.34, drift: 0.42, col: A.cloudMid };
    return { x: rng() * 190 - 35, y: -3 + rng() * 10, z: -38 - rng() * 20,
      s: 1.9 + rng() * 2.3, par: 0.2, drift: 0.55, col: A.cloudShade };
  });
  G.clouds.userData.seeds.forEach((sd, i) => G.clouds.setColorAt(i, _c.set(sd.col)));
  g.add(G.clouds);

  // ----- parallax silhouette layers (world motifs, fog-blended) -----
  G.parallax = [];
  const fogCol = new THREE.Color(A.mid);
  const silCol = (hex, fogAmt) => new THREE.Color(hex).lerp(fogCol, fogAmt).getHex();
  const motifGeo = kind => {
    if (kind === 'mesa') return mergeGeo([
      jitterGeometry(new THREE.CylinderGeometry(1.5, 2.1, 2.6, 8), 0.14).translate(0, 1.3, 0),
      jitterGeometry(new THREE.ConeGeometry(1.1, 2.4, 8), 0.12).rotateZ(Math.PI).translate(0, -1.2, 0)]);
    if (kind === 'peak') return mergeGeo([
      jitterGeometry(new THREE.ConeGeometry(2.0, 4.6, 7), 0.2).translate(0, 2.0, 0),
      jitterGeometry(new THREE.ConeGeometry(1.3, 2.6, 7), 0.16).rotateZ(Math.PI).translate(0, -1.3, 0)]);
    if (kind === 'lighthouse') return mergeGeo([
      new THREE.CylinderGeometry(0.42, 0.62, 3.6, 9).translate(0, 1.8, 0),
      new THREE.ConeGeometry(0.66, 0.8, 9).translate(0, 3.95, 0),
      jitterGeometry(new THREE.ConeGeometry(1.25, 2.4, 8), 0.12).rotateZ(Math.PI).translate(0, -1.2, 0)]);
    if (kind === 'chimney') return mergeGeo([
      new THREE.BoxGeometry(2.4, 1.7, 1.6).translate(0, 0.8, 0),
      new THREE.CylinderGeometry(0.34, 0.44, 2.6, 9).translate(-0.7, 2.6, 0),
      new THREE.CylinderGeometry(0.28, 0.38, 2.0, 9).translate(0.55, 2.3, 0),
      jitterGeometry(new THREE.ConeGeometry(1.3, 2.4, 8), 0.12).rotateZ(Math.PI).translate(0, -1.2, 0)]);
    if (kind === 'arch') return mergeGeo([
      new THREE.TorusGeometry(1.9, 0.42, 8, 18, Math.PI).translate(0, 0.6, 0),
      new THREE.BoxGeometry(0.8, 1.6, 0.9).translate(-1.9, -0.2, 0),
      new THREE.BoxGeometry(0.8, 1.6, 0.9).translate(1.9, -0.2, 0),
      jitterGeometry(new THREE.ConeGeometry(1.2, 2.4, 8), 0.12).rotateZ(Math.PI).translate(0, -2.0, 0)]);
    return mergeGeo([ // floating island
      jitterGeometry(new THREE.CylinderGeometry(1.9, 1.55, 0.7, 9), 0.1).translate(0, 0.35, 0),
      jitterGeometry(new THREE.ConeGeometry(1.5, 2.9, 8), 0.14).rotateZ(Math.PI).translate(0, -1.45, 0),
      jitterGeometry(new THREE.IcosahedronGeometry(0.75, 1), 0.1).translate(-0.6, 1.25, 0),
      jitterGeometry(new THREE.IcosahedronGeometry(0.55, 1), 0.09).translate(0.55, 1.05, 0.2)]);
  };
  const motifs = { 1: 'island', 2: 'mesa', 3: 'peak', 4: 'lighthouse', 5: 'chimney', 6: 'arch' };
  const layers = [
    { n: 16, z: -54, par: 0.16, sMin: 1.7, sMax: 3.0, fogAmt: 0.52, yBase: -7, yVar: 6 },
    { n: 14, z: -40, par: 0.3, sMin: 1.15, sMax: 2.1, fogAmt: 0.4, yBase: -8, yVar: 7 },
    { n: 11, z: -28, par: 0.48, sMin: 0.8, sMax: 1.35, fogAmt: 0.26, yBase: -9, yVar: 7.5 },
  ];
  for (const L of layers) {
    const im = new THREE.InstancedMesh(motifGeo(motifs[level.world]),
      mat(0xffffff, { ramp: 'soft', rim: 0.06, flatShading: true }), L.n);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.frustumCulled = false;
    im.userData.seeds = Array.from({ length: L.n }, () => ({
      x: rng() * 200 - 40, y: L.yBase + rng() * L.yVar, z: L.z - rng() * 7,
      s: L.sMin + rng() * (L.sMax - L.sMin), par: L.par, rot: rng() * 3.14 }));
    im.userData.seeds.forEach((sd, i) =>
      im.setColorAt(i, _c.set(silCol(rng() < 0.35 ? A.under : A.side, L.fogAmt + rng() * 0.08))));
    g.add(im); G.parallax.push(im);
  }
  G.bgIslands = G.parallax[0];
  G.wisps = null; // no foreground layer: it occluded gameplay (user feedback)

  // sun / moon glow sprite + god-ray planes
  G.sunGlow = makeGlow(A.sun, A.night ? 10 : 11, A.night ? 0.42 : 0.45);
  g.add(G.sunGlow);
  G.godRays = new THREE.Group();
  if (!A.night) {
    const rayMat = new THREE.MeshBasicMaterial({ color: A.sun, transparent: true,
      opacity: 0.012, blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, fog: false });
    for (let i = 0; i < 4; i++) {
      const ray = new THREE.Mesh(new THREE.PlaneGeometry(1.6 + i * 0.6, 46), rayMat);
      ray.position.set(-14 + i * 7.5, 8, -34);
      ray.rotation.z = 0.42;
      G.godRays.add(ray);
    }
  }
  g.add(G.godRays);

  // stars (night + ice) and aurora ribbons
  if (A.night || level.world === 3) {
    const n = A.night ? 650 : 260, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = rng() * 220 - 40; pos[i * 3 + 1] = rng() * 46 - 8; pos[i * 3 + 2] = -52 - rng() * 24;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xffffff, size: A.night ? 0.3 : 0.22, fog: false,
      transparent: true, opacity: A.night ? 0.95 : 0.55 }));
    stars.name = 'stars'; stars.frustumCulled = false; g.add(stars);
    G.aurora = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const rib = new THREE.Mesh(new THREE.PlaneGeometry(150, 15 + i * 6, 1, 1),
        makeAuroraMaterial());
      rib.material.uniforms.uStrength.value = A.night ? 1.25 - i * 0.4 : 0.65 - i * 0.2;
      rib.position.set(0, 17 + i * 6, -58 - i * 8);
      rib.rotation.z = -0.12 + i * 0.07;
      G.aurora.add(rib);
    }
    g.add(G.aurora);
  } else G.aurora = null;

  // ambient particles (pollen / snow / fireflies / petals / embers)
  {
    const n = 240, pos = new Float32Array(n * 3);
    const seeds = Array.from({ length: n }, () => ({
      x: rng() * 30 - 15, y: rng() * 24 - 12, z: -6 + rng() * 5,
      ph: rng() * 6.28, sp: 0.4 + rng() * 0.9 }));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      color: A.ambient, size: A.ambientKind === 'snow' ? 0.14 : 0.11,
      map: glowTexture(), transparent: true,
      opacity: A.night ? 0.95 : 0.65, depthWrite: false,
      blending: A.night || A.ambientKind === 'embers'
        ? THREE.AdditiveBlending : THREE.NormalBlending }));
    pts.frustumCulled = false;
    pts.userData.seeds = seeds;
    g.add(pts); G.ambient = pts;
  }

  // sea far below (port world; shader sheen)
  if (level.world === 4) {
    G.water = new THREE.Mesh(new THREE.PlaneGeometry(280, 90), makeWaterMaterial(A.water));
    G.water.rotation.x = -Math.PI / 2; G.water.position.y = -10.8; g.add(G.water);
  } else G.water = null;

  // ===== v4 weather + time-of-day (per stage) =====
  const wKey = level.weather || assignWeather(level.world, level.stage, level.kind);
  const Wx = WEATHERS[wKey] || WEATHERS.clear;
  G.weather = { key: wKey, ...Wx };
  const fxOn = settings.weatherFx !== false;
  if (fxOn && level.kind !== 'cave') {
    skyMat.uniforms.uZenith.value.set(Wx.sky[0]);
    skyMat.uniforms.uMid.value.set(Wx.sky[1]);
    skyMat.uniforms.uHorizon.value.set(Wx.sky[2]);
    skyMat.uniforms.uSunColor.value.set(Wx.sun);
    scene.fog.color.set(Wx.fog);
    scene.fog.near = Wx.fogNear; scene.fog.far = Wx.fogFar;
    sun.color.set(Wx.sun); sun.intensity = Wx.sunI;
    hemi.intensity = Wx.hemiI;
    renderer.toneMappingExposure = Wx.exposure;
    document.documentElement.style.setProperty('--world-tint', Wx.tint);
    if (G.sunGlow) { G.sunGlow.material.color.set(Wx.sun);
      G.sunGlow.material.opacity = Wx.dark ? 0.3 : 0.5; }
    if (G.water?.material?.uniforms?.uColor)
      G.water.material.uniforms.uColor.value.set(Wx.dark ? 0x14586e : 0x35c4dc);
  }
  G.weatherFx = null; G.lightShafts = null;
  if (fxOn && !LOWFX && Wx.particle !== 'none') {
    const n = Wx.particle === 'rain' ? 170 : 240;
    const seeds = Array.from({ length: n }, () => ({
      x: rng() * 26 - 13, y: rng() * 26 - 13, z: -3.5 + rng() * 3.2,
      ph: rng() * 6.28, sp: 0.7 + rng() * 0.9 }));
    if (Wx.particle === 'rain') {
      const pos = new Float32Array(n * 6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
        color: Wx.particleColor, transparent: true, opacity: 0.55 }));
      lines.frustumCulled = false; lines.userData.seeds = seeds;
      g.add(lines); G.weatherFx = lines;
    } else {
      const pos = new Float32Array(n * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({
        color: Wx.particleColor, size: Wx.particle === 'petals' ? 0.17 : 0.13,
        map: glowTexture(), transparent: true, depthWrite: false,
        opacity: Wx.particle === 'fireflies' ? 0.95 : 0.8,
        blending: Wx.particle === 'fireflies'
          ? THREE.AdditiveBlending : THREE.NormalBlending }));
      pts.frustumCulled = false; pts.userData.seeds = seeds;
      g.add(pts); G.weatherFx = pts;
    }
  }
  // light shafts behind play plane (clear / sunset / petals)
  if (fxOn && !LOWFX && ['clear', 'sunset', 'petals'].includes(wKey)) {
    const grp = new THREE.Group();
    const shaftMat = new THREE.MeshBasicMaterial({ color: Wx.sun, transparent: true,
      opacity: wKey === 'sunset' ? 0.07 : 0.045, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false });
    for (let i = 0; i < 5; i++) {
      const shaft = new THREE.Mesh(new THREE.PlaneGeometry(1.1 + i * 0.5, 34), shaftMat);
      shaft.position.set(-11 + i * 5.4, 6, -16 - i * 2);
      shaft.rotation.z = 0.38; grp.add(shaft);
    }
    g.add(grp); G.lightShafts = grp;
  }
  // night sky dressing for night/storm even outside world 6
  if (fxOn && Wx.dark && !g.getObjectByName('stars')) {
    const n = 420, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = rng() * 220 - 40; pos[i * 3 + 1] = rng() * 46 - 8;
      pos[i * 3 + 2] = -52 - rng() * 24;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xffffff, size: 0.27, fog: false, transparent: true, opacity: 0.9 }));
    stars.name = 'stars'; stars.frustumCulled = false; g.add(stars);
  }

  // ===== v4 partner stars (マルミ only) =====
  G.partnerStarMeshes = [];
  if (level.mode === 'stage' || level.mode === 'editor') {
    const plats = level.platforms.filter(pp => !pp.bonus && pp.w > 2.4);
    for (const frac of [0.38, 0.72]) {
      const pp = plats[Math.min(plats.length - 1,
        Math.max(1, Math.floor(plats.length * frac)))];
      if (!pp) continue;
      const star = { x: pp.x + pp.w / 2, y: pp.y + 3.1, taken: false, frac };
      const grp = new THREE.Group();
      const core = new THREE.Mesh(jitterGeometry(new THREE.OctahedronGeometry(0.34, 0), 0.02),
        mat(0x2ec4b6, { emissive: 0x0a7a6e, emissiveIntensity: 0.9,
          ramp: 'character', rim: 0.65, flatShading: true }));
      core.castShadow = true; addOutline(core, 1.12); grp.add(core);
      grp.add(makeGlow(0x2ec4b6, 1.9, 0.6));
      grp.position.set(star.x, star.y, 0);
      g.add(grp);
      G.partnerStarMeshes.push({ star, mesh: grp, inner: core });
    }
    level.partnerStars = G.partnerStarMeshes.map(m => m.star);
  }
}

function buildEnemy(en) {
  const g = new THREE.Group();
  const colors = { walker: 0x8a5cf6, flyer: 0xff8fa3, hopper: 0x58c96b,
    spiky: 0x4a5064, chaser: 0xff7a59, boss: 0xb03a8c, shellback: 0xf2d492,
    winged: 0xf2d492, plant: 0x58c96b, thrower: 0x58c96b, cloud: 0xffb3d9,
    ghost: 0xf2f0ff, skeleton: 0xf2eee2, crusher: 0x8a93a8, fish: 0xff8a5c,
    bullet: 0x2b2b3a, spikyball: 0x4a5064 };
  const c = colors[en.type] || 0x999999;
  const s = en.type === 'boss' ? 2.15 : 1;
  const bodyM = mat(c, { ramp: 'character', rim: 0.5 });
  const dark = mat(0x2b2b3a, { ramp: 'character', rim: 0.25 });
  const white = mat(0xffffff, { ramp: 'character', rim: 0.4 });
  const body = ball(0.44, bodyM, 1, 0.94, 0.96); body.position.y = 0.44; g.add(body);
  addOutline(body, 1.08);
  const belly = ball(0.31, mat(0xfff3e0, { ramp: 'character', rim: 0.4 }), 0.85, 0.82, 0.52);
  belly.position.set(0.13, 0.35, 0.25); g.add(belly);
  // big readable eyes cheated toward camera + angry brows (telegraph)
  for (const sd of [-1, 1]) {
    const eyeW = ball(0.14, white, 0.7, 1.2, 1); eyeW.position.set(0.32, 0.6, sd * 0.18); g.add(eyeW);
    const pupil = ball(0.065, dark, 0.6, 1.25, 1); pupil.position.set(0.41, 0.6, sd * 0.18); g.add(pupil);
    const glint = ball(0.02, mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.9, rim: 0 }));
    glint.position.set(0.45, 0.66, sd * 0.16); g.add(glint);
    const brow = roundedBox(0.06, 0.045, 0.17, dark, 0.02);
    brow.position.set(0.36, 0.79, sd * 0.18); brow.rotation.x = sd * -0.55; g.add(brow);
    const foot = roundedBox(0.34, 0.13, 0.2, dark, 0.05);
    foot.position.set(0.04, 0.07, sd * 0.21); g.add(foot);
    const cheek = ball(0.07, mat(0xff9e9e, { ramp: 'character', rim: 0.3 }), 0.45, 0.6, 1);
    cheek.position.set(0.34, 0.42, sd * 0.27); g.add(cheek);
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.022, 6, 14, Math.PI), dark);
  mouth.position.set(0.4, 0.38, 0.02); mouth.rotation.set(0, Math.PI / 2.6, 0); g.add(mouth);
  if (en.type === 'walker') { // mushroom cap
    const capTop = ball(0.5, mat(0xe94f4f, { ramp: 'character', rim: 0.5 }), 1.05, 0.55, 1.05);
    capTop.position.y = 0.86; g.add(capTop); addOutline(capTop, 1.06);
    for (const [x, z] of [[-0.2, 0.18], [0.16, -0.22], [0.3, 0.24], [-0.34, -0.1]]) {
      const spot = ball(0.09, white, 1, 0.45, 1); spot.position.set(x, 1.06, z); g.add(spot);
    }
  }
  if (en.type === 'hopper') { // long ears + spring legs
    for (const sd of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.42, 4, 10), bodyM);
      ear.position.set(-0.08, 1.14, sd * 0.17); ear.rotation.x = sd * 0.18;
      ear.castShadow = true; g.add(ear);
      const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.3, 4, 8),
        mat(0xffc9d9, { ramp: 'character', rim: 0.4 }));
      inner.position.set(-0.02, 1.14, sd * 0.2); inner.rotation.x = sd * 0.18; g.add(inner);
    }
  }
  if (en.type === 'spiky' || en.type === 'boss') {
    for (let i = 0; i < (en.type === 'boss' ? 6 : 8); i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 8),
        mat(0xe8eef8, { ramp: 'character', rim: 0.5, flatShading: true }));
      const a = (i / 7 - 0.5) * 2.1;
      spike.position.set(Math.sin(a) * -0.36, 0.44 + Math.cos(a) * 0.42, (i % 2 ? 0.18 : -0.18));
      spike.rotation.z = a; spike.castShadow = true; g.add(spike);
    }
  }
  if (en.type === 'flyer' || en.type === 'chaser') {
    g.userData.wings = [];
    for (const sd of [-1, 1]) {
      const wingPivot = new THREE.Group(); wingPivot.position.set(-0.1, 0.72, sd * 0.3);
      const wing = ball(0.34, mat(0xffffff, { ramp: 'character', rim: 0.5 }), 1.3, 0.24, 0.78);
      wing.position.z = sd * 0.3; wingPivot.add(wing);
      const tip = ball(0.2, mat(en.type === 'chaser' ? 0xffd93d : 0xffc9d9,
        { ramp: 'character', rim: 0.5 }), 1.25, 0.2, 0.7);
      tip.position.set(-0.14, 0.02, sd * 0.58); wingPivot.add(tip);
      g.add(wingPivot); g.userData.wings.push(wingPivot);
    }
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.3, 8),
      mat(0xffb340, { ramp: 'character', rim: 0.5 }));
    beak.rotation.z = -Math.PI / 2; beak.position.set(0.52, 0.5, 0.02);
    beak.castShadow = true; g.add(beak);
    if (en.type === 'chaser') { // head fin = danger silhouette
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 6),
        mat(SEMANTIC.danger, { emissive: 0x7a1010, emissiveIntensity: 0.4, ramp: 'character', rim: 0.5, flatShading: true }));
      fin.position.set(-0.06, 1.0, 0); fin.rotation.z = 0.35; fin.castShadow = true; g.add(fin);
    }
  }
  if (en.type === 'boss') {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.37, 0.28, 8),
      mat(SEMANTIC.gold, { emissive: 0x7a5200, emissiveIntensity: 0.45, ramp: 'character', rim: 0.65 }));
    crown.position.y = 1.0; crown.castShadow = true; g.add(crown);
    for (let i = 0; i < 5; i++) {
      const point = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.24, 6),
        mat(SEMANTIC.gold, { ramp: 'character', rim: 0.6 }));
      const a = i / 5 * Math.PI * 2;
      point.position.set(Math.cos(a) * 0.3, 1.24, Math.sin(a) * 0.3); g.add(point);
    }
    const cape = roundedBox(0.14, 0.95, 0.78, mat(0x6b2a8a, { ramp: 'character', rim: 0.45 }), 0.05);
    cape.position.set(-0.46, 0.48, 0); cape.rotation.z = 0.16; g.add(cape);
    const gem = ball(0.11, mat(0x4fe3c1, { emissive: 0x0a8a68, emissiveIntensity: 0.9, ramp: 'character', rim: 0.6 }));
    gem.position.set(0.42, 0.62, 0.02); g.add(gem);
  }
  if (en.type === 'shellback' || en.type === 'winged') { // domed shell + rim
    const shell = ball(0.5, mat(0x2fae5f, { ramp: 'character', rim: 0.55 }), 1.02, 0.82, 1.02);
    shell.position.y = 0.52; g.add(shell); addOutline(shell, 1.06);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.09, 8, 22),
      mat(0xfff3e0, { ramp: 'character', rim: 0.4 }));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.3; g.add(rim);
    for (const [sx, sz] of [[-0.2, 0.15], [0.18, -0.2], [0.05, 0.3]]) {
      const spot = ball(0.11, mat(0x1f8a4a, { ramp: 'character', rim: 0.4 }), 1, 0.5, 1);
      spot.position.set(sx, 0.86, sz); g.add(spot);
    }
    g.userData.shellParts = [shell, rim];
    if (en.type === 'winged') {
      g.userData.wings = [];
      for (const sd of [-1, 1]) {
        const wp = new THREE.Group(); wp.position.set(-0.15, 0.85, sd * 0.3);
        const wing = ball(0.32, mat(0xffffff, { ramp: 'character', rim: 0.5 }), 1.25, 0.22, 0.75);
        wing.position.z = sd * 0.3; wp.add(wing); g.add(wp); g.userData.wings.push(wp);
      }
    }
  }
  if (en.type === 'plant') { // chomping flower head on stem
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.8, 8),
      mat(0x2f8a4a, { ramp: 'character', rim: 0.4 }));
    stem.position.y = 0.1; g.add(stem);
    const head = ball(0.42, mat(0xe94f6e, { ramp: 'character', rim: 0.55 }), 1, 0.92, 1);
    head.position.y = 0.72; g.add(head); addOutline(head, 1.07);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 6), white);
      tooth.position.set(0.34, 0.72 + Math.sin(a) * 0.2, Math.cos(a) * 0.24);
      tooth.rotation.z = -Math.PI / 2; g.add(tooth);
    }
    for (const [sx, sz] of [[-0.15, 0.2], [0.1, -0.25]]) {
      const spot = ball(0.09, white, 1, 0.5, 1); spot.position.set(sx, 1.02, sz); g.add(spot);
    }
    g.userData.plantHead = head;
  }
  if (en.type === 'thrower') { // helmet + throwing arm
    const helmet = ball(0.46, mat(0x4fb3d9, { ramp: 'character', rim: 0.55 }), 1, 0.62, 1);
    helmet.position.y = 0.82; g.add(helmet); addOutline(helmet, 1.06);
    const armT = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.34, 4, 8), bodyM);
    armT.position.set(0.42, 0.75, 0.25); armT.rotation.z = -0.9; armT.castShadow = true;
    g.add(armT); g.userData.throwArm = armT;
  }
  if (en.type === 'cloud') { // rider on a puff cloud
    const puff = new THREE.Mesh(cloudGeometry(),
      mat(0xffffff, { vertexColors: true, ramp: 'soft', rim: 0.2, flatShading: true }));
    puff.scale.set(1.5, 0.75, 1.0); puff.position.y = -0.25; g.add(puff);
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.55, 10),
      mat(0xffb340, { ramp: 'character', rim: 0.5 }));
    hat.position.y = 1.05; hat.castShadow = true; g.add(hat);
  }
  if (en.type === 'ghost') { // translucent sheet ghost
    body.material = new THREE.MeshToonMaterial({ color: 0xf2f0ff, transparent: true,
      opacity: 0.78, emissive: 0x5a54a8, emissiveIntensity: 0.35 });
    body.scale.set(1, 1.25, 0.96); body.position.y = 0.55;
    for (let i = 0; i < 4; i++) {
      const wisp = ball(0.16, body.material, 1, 1.4, 1);
      wisp.position.set(-0.3 + i * 0.2, 0.02, (i % 2 ? 0.18 : -0.18)); g.add(wisp);
    }
  }
  if (en.type === 'skeleton') { // bone-white + ribs
    body.material = mat(0xf2eee2, { ramp: 'character', rim: 0.4 });
    for (let i = 0; i < 3; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.34 - i * 0.04, 0.035, 6, 18),
        mat(0xd8d2c2, { ramp: 'soft' }));
      rib.rotation.x = Math.PI / 2; rib.position.y = 0.3 + i * 0.16; g.add(rib);
    }
  }
  if (en.type === 'crusher') { // angry stone block
    const stone = roundedBox(1.5, 1.5, 1.5, mat(0x8a93a8,
      { map: TEXTURES.stone, ramp: 'character', rim: 0.35 }), 0.12);
    stone.position.y = 0.75; g.add(stone); addOutline(stone, 1.04);
    g.userData.crusherStone = stone;
  }
  if (en.type === 'fish') { // round fish + tail fin
    body.scale.set(1.15, 0.9, 0.8);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.55, 4),
      mat(0xffb340, { ramp: 'character', rim: 0.5, flatShading: true }));
    tail.rotation.z = Math.PI / 2; tail.position.set(-0.62, 0.44, 0);
    tail.castShadow = true; g.add(tail); g.userData.tail = tail;
    const finTop = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 4),
      mat(0xffb340, { ramp: 'character', rim: 0.5, flatShading: true }));
    finTop.position.set(-0.05, 0.92, 0); g.add(finTop);
  }
  if (en.type === 'bullet') { // cannon bullet with angry face
    body.scale.set(1.5, 0.85, 0.85); body.position.y = 0.4;
    const nose = ball(0.3, mat(0xd8e2f0, { ramp: 'character', rim: 0.5 }), 1, 0.9, 0.9);
    nose.position.set(0.55, 0.4, 0); g.add(nose);
    const finB = roundedBox(0.3, 0.5, 0.08, mat(0xe94f4f, { ramp: 'character', rim: 0.45 }), 0.03);
    finB.position.set(-0.6, 0.62, 0); g.add(finB);
  }
  if (en.type === 'spikyball') {
    body.scale.setScalar(0.8);
    for (let i = 0; i < 8; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 6),
        mat(0xe8eef8, { ramp: 'character', rim: 0.5, flatShading: true }));
      const a = i / 8 * Math.PI * 2;
      spike.position.set(Math.cos(a) * 0.36, 0.44 + Math.sin(a) * 0.36, (i % 2 ? 0.15 : -0.15));
      spike.rotation.z = a - Math.PI / 2; g.add(spike);
    }
  }
  // blob shadow (snapped in syncVisuals via group position; cheap circle)
  const blob = new THREE.Mesh(new THREE.CircleGeometry(0.44, 20),
    new THREE.MeshBasicMaterial({ color: 0x241a3d, transparent: true, opacity: 0.26, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.03; blob.name = 'blob';
  g.add(blob);
  g.scale.setScalar(s);
  g.position.set(en.x, en.y, 0);
  return g;
}

// ---------- solids (platforms + blocks + pipes + switch blocks) ----------
const platRect = p => ({ left: p.x + (p.ox || 0), right: p.x + p.w + (p.ox || 0),
  top: p.y + (p.oy || 0), bottom: p.y + (p.oy || 0) - p.h });
function blockActive(b) {
  if (b.broken) return false;
  if (b.type === 'hidden' && !b.revealed) return false;
  if (b.type === 'onoffSolid' && !G.onoff) return false;
  return true;
}
function solidsNear(x, margin = 8) {
  const out = [];
  for (const p of G.level.platforms) {
    if (p.goneT > 0) continue;
    if (p.x + p.w < x - margin || p.x > x + margin) continue;
    out.push({ ...platRect(p), ref: p, kind: 'plat', type: p.type });
  }
  for (const b of G.level.blocks) {
    if (Math.abs(b.x - x) > margin) continue;
    if (!blockActive(b) && b.type !== 'hidden') continue;
    out.push({ left: b.x - 0.5, right: b.x + 0.5, top: b.y + 0.5, bottom: b.y - 0.5,
      ref: b, kind: 'block', type: b.type });
  }
  for (const pipe of G.level.pipes) {
    if (Math.abs(pipe.x - x) > margin) continue;
    out.push({ left: pipe.x - 0.62, right: pipe.x + 0.62, top: pipe.y + pipe.h,
      bottom: pipe.y, ref: pipe, kind: 'pipe', type: 'pipe' });
  }
  if (G.pSwitchT > 0) for (const c of G.level.coins) {
    if (!c.pCoin || c.taken || Math.abs(c.x - x) > margin) continue;
    out.push({ left: c.x - 0.45, right: c.x + 0.45, top: c.y + 0.45, bottom: c.y - 0.45,
      ref: c, kind: 'pcoin', type: 'solid' });
  }
  return out;
}
function nearPlatforms(x, margin = 7) {
  return G.level.platforms.filter(p => p.x + p.w > x - margin && p.x < x + margin);
}
const panOf = x => clamp((x - G.camX) / (TUNING.cameraViewWidth / 2), -1, 1) * 0.75;

function addScore(points, x, y, label) {
  G.score += points;
  if (x !== undefined) popup(x, y, label || `+${points}`, '#ffd93d');
  updateHud();
}
function gainLife(x, y) {
  save.lives = Math.min(99, save.lives + 1); persist();
  audio.oneup(); voice.play(28);
  popup(x ?? P.x, (y ?? P.y) + 2.0, '1UP！', '#2ee6a8');
  updateHud();
}
function collectCoin(coin) {
  coin.taken = true; G.coins++; G.score += 100;
  if (G.attract) { audio.coin(panOf(coin.x)); updateHud(); return; }
  const bank = addCoinsToBank(save.coinBank, 1);
  save.coinBank = bank.bank;
  if (bank.livesGained) gainLife(coin.x, coin.y);
  audio.coin(panOf(coin.x)); flyCoinToHud(coin.x, coin.y);
  burst(coin.x, coin.y, 9, 0xffc93d, 2, 1.4); burst(coin.x, coin.y, 4, 0xffffff, 1.2, 1.8, -3);
  updateHud();
}

// ---------- items / power tiers ----------
function spawnItem(kind, x, y, opts = {}) {
  const item = { kind, x, y, vx: 0, vy: 0, state: opts.state || 'rise', t: 0,
    dir: opts.dir || 1, taken: false };
  G.items.push(item);
  const mesh = buildItemMesh(kind);
  mesh.position.set(x, y, 0);
  G.stageGroup.add(mesh);
  G.itemMeshes.push({ item, mesh });
  return item;
}
function buildItemMesh(kind) {
  const grp = new THREE.Group();
  const colors = { grow: 0xe94f6e, fire: 0xff7a3a, cape: 0x2e9cca, star: 0xffd93d,
    oneup: 0x2ee6a8, shield: 0x9fe8ff, magnet: 0xff5c5c };
  const c = colors[kind] || 0xffffff;
  if (kind === 'grow' || kind === 'oneup') { // berry with leaf
    const body = ball(0.36, mat(c, { emissive: c, emissiveIntensity: 0.25, ramp: 'character', rim: 0.55 }), 1, 0.95, 1);
    grp.add(body); addOutline(body, 1.08);
    const leaf = ball(0.2, mat(0x2fae5f, { ramp: 'character', rim: 0.45 }), 1.3, 0.45, 0.8);
    leaf.position.y = 0.36; grp.add(leaf);
    for (const sd of [-1, 1]) {
      const eye = ball(0.055, mat(0x2b2b3a, { ramp: 'character' }));
      eye.position.set(0.3, 0.05, sd * 0.14); grp.add(eye);
    }
  } else if (kind === 'fire') { // flame flower-like original bloom
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      const petal = ball(0.2, mat(0xff7a3a, { emissive: 0x8a3400, emissiveIntensity: 0.5, ramp: 'character', rim: 0.5 }), 1, 0.7, 0.7);
      petal.position.set(Math.cos(a) * 0.26, Math.sin(a) * 0.26, 0); grp.add(petal);
    }
    const core = ball(0.22, mat(0xfff3e0, { ramp: 'character', rim: 0.5 }));
    core.position.z = 0.12; grp.add(core);
  } else if (kind === 'cape') {
    const cloth = roundedBox(0.14, 0.8, 0.66, mat(c, { ramp: 'character', rim: 0.55 }), 0.05);
    cloth.rotation.z = 0.3; grp.add(cloth); addOutline(cloth, 1.06);
    const clasp = ball(0.12, mat(SEMANTIC.gold, { ramp: 'character', rim: 0.6 }));
    clasp.position.set(0.16, 0.34, 0); grp.add(clasp);
  } else if (kind === 'star') {
    const core = new THREE.Mesh(jitterGeometry(new THREE.OctahedronGeometry(0.4, 0), 0.02),
      mat(c, { emissive: 0x8a6a00, emissiveIntensity: 0.85, ramp: 'character', rim: 0.65, flatShading: true }));
    core.castShadow = true; grp.add(core); addOutline(core, 1.1);
    grp.userData.spin = core;
  } else {
    const orb = ball(0.34, mat(c, { emissive: c, emissiveIntensity: 0.45, ramp: 'character', rim: 0.6 }));
    grp.add(orb); addOutline(orb, 1.09);
  }
  grp.add(makeGlow(c, 1.8, 0.55));
  return grp;
}
function giveItem(kind, x, y) {
  const res = applyItem(P.tier, kind, G.reserve);
  const label = `${ITEMS[kind]?.icon || ''} ${ITEMS[kind]?.label || kind}`;
  if (res.effect === 'grow' || res.effect === 'power') {
    P.tier = res.tier; P.growAnimT = 0.55; G.hitstop = Math.max(G.hitstop, 0.22);
    audio.powerup(); voice.play(res.effect === 'grow' ? 27 : 26);
    popup(x, y + 1.2, label + '！', '#fff');
    burst(x, y + 0.6, 22, 0xffd93d, 3, 2.6);
    addScore(1000, x, y + 1.9);
  } else if (res.effect === 'store') {
    G.reserve = res.reserve;
    audio.powerup(); popup(x, y + 1.2, `ストック！ ${label}`, '#9fe8ff');
    addScore(1000, x, y + 1.9);
  } else if (res.effect === 'star') {
    P.starT = TUNING.starTime; audio.starJingle(); voice.play(29);
    popup(x, y + 1.2, '🌟 むてき！', '#ffd93d'); addScore(1000, x, y + 1.9);
  } else if (res.effect === 'oneup') {
    gainLife(x, y);
  } else if (res.effect === 'shield') {
    P.shield = true; audio.powerup(); popup(x, y + 1.2, label + '！', '#9fe8ff');
  } else if (res.effect === 'magnet') {
    P.magnetT = 14; audio.powerup(); popup(x, y + 1.2, label + '！', '#ffb3c7');
  }
  haptic(30); updateHud();
}
function dropReserve() {
  if (!G.reserve || G.state !== 'playing') return;
  const kind = G.reserve; G.reserve = null;
  spawnItem(kind, P.x, P.y + 2.6, { state: 'fall' });
  audio.sprout(); updateHud();
}

// ---------- v4 helpers: achievements / combo / companion / rival ----------
const charJumpMult = () => G.activeChar === 'marumi' ? 1.13 : 1;
const charSpeedMult = () => G.activeChar === 'marumi' ? 0.92 : 1;
function checkAchievements() {
  try {
    const fresh = evaluateAchievements(save, save.stats);
    for (const id of fresh) {
      save.achievements[id] = Date.now();
      const a = ACHIEVEMENTS.find(x => x.id === id);
      if (a) setTimeout(() => toast(`🏆 実績解除！ ${a.icon} ${a.name}`, 3400), 1150);
      audio.fanfare?.();
    }
    if (fresh.length) persist();
    return fresh;
  } catch { return []; }
}
function bumpCombo(x, y) {
  G.combo++; G.comboT = 2.6;
  G.bestComboRun = Math.max(G.bestComboRun, G.combo);
  save.stats.maxCombo = Math.max(save.stats.maxCombo, G.combo);
  const el = $('combo-meter');
  if (G.combo >= 2) {
    el.textContent = `🔥 ${G.combo}コンボ ×${comboMultiplier(G.combo).toFixed(1)}`;
    el.classList.remove('hidden', 'punch'); void el.offsetWidth; el.classList.add('punch');
    popup(x, y + 0.7, `${G.combo}コンボ！`, '#ffb340');
  }
  if (G.combo >= 5) checkAchievements();
}
function switchCharacter() {
  if (G.state !== 'playing' || P.dead || G.goalState) return;
  const q = G.partner;
  [P.x, q.x] = [q.x, P.x]; [P.y, q.y] = [q.y, P.y];
  [P.vx, q.vx] = [q.vx, P.vx]; [P.vy, q.vy] = [q.vy, P.vy];
  P.grounded = q.grounded; q.bubble = false;
  G.activeChar = G.activeChar === 'maruo' ? 'marumi' : 'maruo';
  save.stats.switches++; persist();
  burst(P.x, P.y + 0.8, 18, 0x2ec4b6, 2.6, 2.2); ringBurst(P.x, P.y, 0x2ec4b6);
  popup(P.x, P.y + 2.1, G.activeChar === 'marumi' ? 'マルミに交代！' : 'マルオに交代！', '#7fe8d8');
  audio.warp(); haptic(25); voice.play(8, { throttleMs: 3000 });
  G.camX = P.x + 1.2; G.groundCamY = P.y;
  checkAchievements(); updateHud();
}
function groundTopAt(x, yMax) {
  let best = null;
  for (const r of solidsNear(x, 3))
    if (x > r.left - 0.15 && x < r.right + 0.15 && r.top <= yMax + 0.4)
      best = Math.max(best ?? -999, r.top);
  return best;
}
function updatePartner(dt) {
  const q = G.partner, level = G.level;
  if (!level || G.state !== 'playing') return;
  const tx = P.x - P.facing * 1.25, ty = P.y;
  if (q.bubble) { // rescue bubble floats back to hero
    q.x = lerp(q.x, P.x - P.facing * 0.9, dt * 2.6);
    q.y = lerp(q.y, P.y + 0.4, dt * 2.6);
    if (Math.hypot(q.x - P.x, q.y - P.y) < 1.3) {
      q.bubble = false; q.vy = 0; burst(q.x, q.y + 0.7, 12, 0x9fe8ff, 2, 1.4);
      popup(q.x, q.y + 1.9, 'ただいま！', '#9fe8ff');
    }
    return;
  }
  const dx = tx - q.x;
  const wantVx = clamp(dx * 3.2, -8.6, 8.6);
  q.vx = lerp(q.vx, Math.abs(dx) < 0.25 ? 0 : wantVx, dt * 7);
  if (Math.abs(q.vx) > 0.4) q.facing = Math.sign(q.vx);
  q.vy -= 34 * dt;
  const topHere = groundTopAt(q.x + q.facing * 0.7, q.y + 0.5);
  if (q.grounded && (ty > q.y + 1.1 || topHere === null || topHere < q.y - 2.2) &&
      Math.abs(dx) > 0.8) { q.vy = 12.5; q.grounded = false; }
  q.x += q.vx * dt; q.y += q.vy * dt;
  const top = groundTopAt(q.x, q.y + 0.6);
  if (top !== null && q.vy <= 0 && q.y <= top + 0.05 && q.y > top - 1.6) {
    q.y = top; q.vy = 0; q.grounded = true;
  } else q.grounded = false;
  if (Math.abs(q.vx) > 0.5 && q.grounded) q.runPhase += dt * (6 + Math.abs(q.vx));
  if (q.y < Math.min(level.killY, P.y - 15) || Math.hypot(q.x - P.x, q.y - P.y) > 17) {
    q.bubble = true; q.x = P.x - P.facing * 3.4; q.y = P.y - 2.5;
    popup(q.x, q.y + 1.8, '🫧 たすけて〜', '#9fe8ff');
  }
  // partner stars: only マルミ (active) can collect
  for (const { star } of G.partnerStarMeshes) {
    if (star.taken) continue;
    if (Math.abs(P.x - star.x) < 0.85 && Math.abs(P.y + 0.8 - star.y) < 1.15) {
      if (G.activeChar === 'marumi') {
        star.taken = true;
        const key = `${level.world}-${level.stage}-${star.frac}`;
        if (!save.partnerStars[key]) save.partnerStars[key] = true;
        addScore(1500, star.x, star.y + 0.8, '★ マルミスター +1500');
        confetti(star.x, star.y, 26); audio.fanfare(); voice.play(27);
        persist(); checkAchievements();
      } else if (!star._hinted) {
        star._hinted = true;
        popup(star.x, star.y + 0.9, 'マルミで取れるよ ⇄', '#7fe8d8');
      }
    }
  }
}
function updateRival(dt) {
  const r = G.rival;
  if (!r || G.state !== 'playing') return;
  if (r.mode === 'race' && !r.finished) {
    r.x += r.speed * dt;
    const top = groundTopAt(r.x, r.y + 2.2);
    if (top !== null) r.y = lerp(r.y, top, dt * 10);
    r.runPhase += dt * 11;
    if (G.level.goal && r.x >= G.level.goal.x - 1) {
      r.finished = true;
      if (!G.goalState) { G.raceResult = 'lose';
        popup(r.x, r.y + 2.4, `${RIVAL.name}「${RIVAL.lines.lose[0]}」`, '#7fe8d8'); }
    }
  } else if (r.mode === 'taunt' && !r.taunted &&
             Math.abs(P.x - r.x) < 6 && Math.abs(P.y - r.y) < 4) {
    r.taunted = true;
    popup(r.x, r.y + 2.5, `${RIVAL.name}「${RIVAL.lines.taunt[(G.level.world + G.level.stage) % RIVAL.lines.taunt.length]}」`, '#7fe8d8');
    voice.play(8, { throttleMs: 6000 });
  }
}

// ---------- level start / intro / respawn / death ----------
function startLevel(level, opts = {}) {
  G.level = level;
  buildStage(level);
  Object.assign(P, { x: level.start.x, y: level.start.y, vx: 0, vy: 0, facing: 1,
    grounded: true, groundPlat: level.platforms[0], coyote: 0, buffer: 0,
    invuln: 0, shield: false, magnetT: 0, springShoesT: 0, glide: false,
    dashT: 0, dashCd: 0, airDashed: false, squash: 0, tier: opts.keepTier ? P.tier : 0,
    starT: 0, crouch: false, skidding: false, spinning: false, wallDir: 0,
    poundState: 0, tripleChain: 0, carry: null, carryKind: null, hasKey: false,
    swimming: false, glideStamina: 100, gliding: false, climbing: false,
    chain: 0, dead: false, lookPan: 0 });
  G.time = 0; G.coins = 0; G.gems = 0; G.damage = 0; G.score = 0;
  G.timeLeft = level.timeLimit; G.hurryWarned = false; bgm.setHurry(false);
  G.checkpoint = { x: level.start.x, y: level.start.y };
  G.hitstop = 0; G.trauma = 0; G.clearTimer = -1; G.respawnTimer = -1;
  G.items = []; G.fireballs = []; G.projectiles = [];
  G.pSwitchT = 0; G.onoff = true; G.goalState = null; G.deathTimer = -1;
  G.secretClear = false; G.stampGot = false; G.parcelDelivered = false;
  G.camX = P.x + 1.2; G.groundCamY = P.y; G.camY = P.y + 2.4; G.lookX = 0;
  G.autoCamX = G.camX;
  G.bird = { x: P.x - 2, y: P.y + 3, t: 0, fetchT: 0 };
  // v4 init: companion, combo, TA ghost, rival, boss intro
  G.activeChar = 'maruo';
  G.partner = { x: P.x - 1.6, y: P.y, vx: 0, vy: 0, facing: 1,
    grounded: true, bubble: false, runPhase: 0, blinkT: 2 };
  G.combo = 0; G.comboT = 0; G.bestComboRun = 0; G.nearMissCd = 0;
  G.bossIntroShown = false; G.victoryT = 0; G.hurtFaceT = 0;
  $('combo-meter').classList.add('hidden');
  $('boss-bar').classList.add('hidden');
  G.modeTA = !!opts.ta;
  G.taRecord = []; G.taSampleT = 0;
  G.taGhost = G.modeTA
    ? decodeGhost(save.ghosts[`${level.world}-${level.stage}`] || '') : [];
  ghostMesh.visible = false;
  const banner = $('mode-banner');
  if (G.modeTA) {
    const best = save.taBest[`${level.world}-${level.stage}`];
    banner.textContent = `⏱ タイムアタック${best ? `　ベスト ${fmtTime(best)}` : ''}　ゴーストと競争！`;
    banner.classList.remove('hidden');
  } else if (G.bossRush) {
    banner.textContent = `👑 ボスラッシュ ${G.bossRush.idx + 1}/${G.bossRush.worlds.length}`;
    banner.classList.remove('hidden');
  } else banner.classList.add('hidden');
  // rival: race on some stages, taunt near goal on others
  G.rival = null; G.raceResult = null; rivalMesh.group.visible = false;
  if (level.mode === 'stage' && !level.isBoss && !G.modeTA) {
    const raceStage = (level.stage === 4 || level.stage === 6);
    const gx = level.goal ? level.goal.x : level.length;
    G.rival = raceStage
      ? { mode: 'race', x: P.x + 2.5, y: P.y, speed: 3.1 + level.world * 0.32,
          runPhase: 0, finished: false }
      : { mode: 'taunt', x: gx - 5.5, y: level.goal?.y ?? P.y,
          runPhase: 0, taunted: false };
    rivalMesh.group.visible = true;
  }
  $('stage-name').textContent = level.name;
  applyScarfColor();
  updateHud();
  if (opts.intro && level.mode === 'stage') {
    G.pendingLevel = level;
    G.flyover = settings.reducedMotion ? 0 : 1;
    G.introTimer = G.flyover ? 1.9 : 1.5;
    $('intro-world').textContent = `WORLD ${level.world}-${level.stage}`;
    $('intro-name').textContent = level.archetype.name;
    $('intro-lives').textContent = `🧢 マルオ × ${save.lives}　🧣 マルミ同行中`;
    $('intro-weather').textContent = G.weather
      ? `${G.weather.icon} ${G.weather.label}` : '';
    const bossEl = $('intro-boss');
    if (level.isBoss && BOSS_NAMES[level.world]) {
      bossEl.textContent = `👑 ${BOSS_NAMES[level.world].name}「${BOSS_NAMES[level.world].title}」 HP ${'♥'.repeat(level.boss?.hp || 3)}`;
      bossEl.classList.remove('hidden');
    } else bossEl.classList.add('hidden');
    if (G.flyover) { G.camX = Math.min(level.length * 0.55, P.x + 26); G.camY = P.y + 5; }
    setState('intro');
    voice.play(4);
  } else {
    setState('playing');
    audio.unlock(); playLevelMusic(level);
    voice.play(3, { throttleMs: 4000 });
  }
  if (level.mode === 'endless') toast('♾ どこまで行けるかな？');
  if (level.mode === 'daily') toast('📅 今日のチャレンジ！');
}
const startStage = (w, s, opts = {}) =>
  startLevel(generateLevel({ world: w, stage: s }), { intro: true, ...opts });
const startEndless = () => startLevel(generateLevel({
  world: 1 + Math.floor(Math.random() * 6), stage: 5, mode: 'endless',
  seed: (Math.random() * 2 ** 31) | 0 }));
const startDaily = () => startLevel(dailyLevel());

function respawn() {
  P.x = G.checkpoint.x; P.y = G.checkpoint.y + 0.05;
  P.vx = 0; P.vy = 0; P.invuln = 1.6; P.dead = false; P.tier = 0;
  P.carry = null; P.carryKind = null; P.poundState = 0; P.spinning = false;
  G.camX = P.x + 1.2; G.autoCamX = G.camX; G.groundCamY = G.checkpoint.y;
  G.timeLeft = Math.max(G.timeLeft, 90);
  playerMesh.group.visible = true;
  G.partner.x = P.x - 1.6; G.partner.y = P.y; G.partner.bubble = false;
  G.partner.vx = G.partner.vy = 0;
  burst(P.x, P.y + 0.6, 16, 0xffffff, 2.4, 2);
  playLevelMusic(G.level);
  updateHud();
}
function die(cause = 'damage') {
  if (G.attract) { stopAttract(); return; }
  if (P.dead || G.clearTimer > 0 || G.goalState) return;
  if (G.level.mode === 'endless') { finishEndless(); return; }
  if (G.level.mode === 'editor') { // test play: free respawn, no lives lost
    P.x = G.checkpoint.x; P.y = G.checkpoint.y + 0.05; P.vx = P.vy = 0;
    P.invuln = 1.6; G.camX = P.x + 1.2; G.groundCamY = P.y;
    G.partner.x = P.x - 1.6; G.partner.y = P.y; G.partner.bubble = false;
    burst(P.x, P.y + 0.6, 14, 0xffffff, 2.2, 1.8); toast('🛠 テストプレイ：スタートに戻ったよ');
    return;
  }
  P.dead = true; G.damage++;
  if (!G.modeTA) save.lives--;
  persist();
  P.carry = null; P.carryKind = null;
  audio.death(); haptic([60, 40, 60]);
  voice.play(cause === 'fall' ? 36 : 37);
  if (cause !== 'fall') { P.vy = 11; P.vx = 0; }
  G.deathTimer = cause === 'fall' ? 0.7 : 1.5;
  updateHud();
}
function hurt(fromX, isFall = false) {
  if (P.dead || G.goalState) return;
  if (isFall) { die('fall'); return; }
  if (P.starT > 0 || P.invuln > 0) return;
  if (P.shield) {
    P.shield = false; P.invuln = 1.6;
    audio.powerup(); popup(P.x, P.y + 1.8, 'バリアが守った！', '#9fe8ff');
    burst(P.x, P.y + 0.7, 18, 0x9fe8ff); updateHud(); return;
  }
  G.damage++; G.hurtFaceT = 0.9; G.combo = 0; $('combo-meter').classList.add('hidden');
  { const f = $('damage-flash'); f.classList.remove('flash'); void f.offsetWidth; f.classList.add('flash'); }
  const res = applyDamage(P.tier);
  if (res.dead) { die('damage'); return; }
  P.tier = res.tier; P.growAnimT = 0.5; P.invuln = TUNING.invulnTime;
  P.carry = null; P.carryKind = null;
  audio.hurt(); audio.shrink(); voice.play(35); haptic(70); shake(0.5);
  G.hitstop = Math.max(G.hitstop, TUNING.hitstopHurt);
  burst(P.x, P.y + 0.7, 16, 0xff5c5c);
  P.vx = (P.x < fromX ? -1 : 1) * TUNING.hurtKnockbackX;
  P.vy = TUNING.hurtKnockbackY; P.grounded = false;
  updateHud();
}

// ---------- main simulation ----------
function hitBlockFromBelow(b) {
  const res = hitBlock(b, P.tier);
  b.bumpT = 1;
  // enemies standing on top get flipped by the bump
  for (const en of G.level.enemies) {
    if (en.alive && Math.abs(en.x - b.x) < 0.7 && Math.abs(en.y - (b.y + 0.5)) < 0.4 &&
        en.type !== 'boss' && en.type !== 'crusher')
      killEnemy(en, 'bump');
  }
  if (res.action === 'item') {
    audio.sprout();
    spawnItem(b.contents || res.item, b.x, b.y + 0.55);
  } else if (res.action === 'coin') {
    audio.coin(panOf(b.x));
    G.coins++; G.score += 200;
    const bank = addCoinsToBank(save.coinBank, 1); save.coinBank = bank.bank;
    if (bank.livesGained) gainLife(b.x, b.y);
    popup(b.x, b.y + 1.1, '🪙 +200', '#ffd93d');
    burst(b.x, b.y + 0.8, 10, 0xffc93d, 2, 2.6);
    if (b.type === 'multi' && !b.multiT) b.multiT = 4;
    updateHud();
  } else if (res.action === 'break') {
    audio.breakBlock(); shake(0.3); addScore(50, b.x, b.y + 0.9);
    burst(b.x, b.y, 18, 0xc65b39, 3.6, 2.6);
  } else if (res.action === 'pswitch') {
    G.pSwitchT = P_SWITCH_TIME; audio.key();
    popup(b.x, b.y + 1.2, 'Pスイッチ！コイン⇄ブロック', '#7fe8ff');
    toast('🟦 Pスイッチ発動中！');
  } else if (res.action === 'onoff') {
    G.onoff = !G.onoff; audio.checkpoint();
    popup(b.x, b.y + 1.2, G.onoff ? 'ON！' : 'OFF！', G.onoff ? '#2ee6a8' : '#ff8a7a');
  } else if (res.action === 'pow') {
    audio.pound(); shake(0.85);
    popup(b.x, b.y + 1.2, 'POW！', '#c39bff');
    for (const en of G.level.enemies)
      if (en.alive && Math.abs(en.x - P.x) < 8 && en.grounded !== false &&
          !['boss', 'crusher', 'plant', 'ghost', 'cloud', 'fish'].includes(en.type) &&
          en.state !== 'shell')
        killEnemy(en, 'pow');
  } else if (res.action === 'bounce') {
    audio.spring();
  } else {
    audio.bump();
  }
  if (b.used && b.type !== 'multi') {
    const bm = G.blockMeshes.find(m => m.block === b);
    if (bm) { bm.mesh.material = G._usedBlockMat; bm.mesh.visible = true; }
  }
  if (b.type === 'hidden') {
    const bm = G.blockMeshes.find(m => m.block === b);
    if (bm) bm.mesh.visible = true;
  }
}

function killEnemy(en, how = 'stomp') {
  if (!en.alive) return;
  en.alive = false;
  let pts = en.type === 'boss' ? 5000 : chainScore(Math.min(P.chain, 10)).points || 100;
  if (how === 'shell' || how === 'stomp') P.chain++;
  if (!G.attract) {
    save.stats.stomps++;
    bumpCombo(en.x, en.y + 1.2);
    pts = Math.round(pts * comboMultiplier(G.combo));
    if (how === 'stomp') ringBurst(en.x, en.y + 0.15, 0xffd93d);
  }
  addScore(pts, en.x, en.y + 1.3, en.type === 'boss' ? `ボス撃破！ +${pts}` : `+${pts}`);
  burst(en.x, en.y + 0.6, en.type === 'boss' ? 52 : 16,
    en.type === 'boss' ? 0xff8fa3 : 0xffd93d, 4, 3);
  if (en.type === 'boss') {
    shake(0.7); audio.fanfare(); voice.play(34);
    G.hitstop = Math.max(G.hitstop, 0.12);
  }
}

function stepSim(dt) {
  const level = G.level, phys = jumpPhysics(level.gravityScale);
  // attract-mode AI (title demo): run right, hop gaps/enemies
  if (G.attract) {
    input.right = true; input.run = true; input.left = false;
    const aheadX = P.x + 1.5;
    const groundAhead = solidsNear(aheadX, 3).some(r =>
      aheadX > r.left && aheadX < r.right && Math.abs(r.top - P.y) < 1.6);
    const enemyAhead = level.enemies.some(en => en.alive &&
      en.x > P.x && en.x < P.x + 1.7 && Math.abs(en.y - P.y) < 1.2);
    if (P.grounded && (!groundAhead || enemyAhead) && !input.jump) {
      input.jump = true; input.jumpQueued = true;
    } else if (!P.grounded && P.vy < -2) input.jump = false;
    if (P.x > 95 || P.dead) { stopAttract(); return; }
  }
  G.time += dt;
  if (G.deathTimer > 0) {
    G.deathTimer -= dt;
    P.vy -= phys.gravity * 0.85 * dt; P.y += P.vy * dt; P.x += P.vx * dt;
    if (G.deathTimer <= 0) {
      if (save.lives < 0) showGameOver();
      else respawn();
    }
    return;
  }
  if (G.goalState) { // flagpole slide -> walk off -> tally
    const gs = G.goalState;
    gs.t += dt;
    if (gs.phase === 'slide') {
      P.y = Math.max(level.goal.y, P.y - dt * 4.6);
      P.x = level.goal.x - 0.42;
      if (P.y <= level.goal.y + 0.01) { gs.phase = 'walk'; gs.t = 0; audio.fanfare(); }
    } else if (gs.phase === 'walk') {
      P.facing = 1; P.vx = 3.4; P.x += P.vx * dt;
      P.runPhase += dt * 9;
      if (gs.t > 1.15) { G.goalState = null; showClear(); }
    }
    return;
  }
  if (G.clearTimer > 0) {
    G.clearTimer -= dt;
    if (Math.random() < 0.4)
      burst(P.x + (Math.random() - 0.5) * 5, P.y + 2.5 + Math.random() * 2, 10,
        [0xff8fa3, 0xffd93d, 0x58c96b, 0x4fb3d9][Math.floor(Math.random() * 4)], 3, 1, -5);
    if (G.clearTimer <= 0) showClear();
    return;
  }
  // stage timer countdown
  if (level.mode !== 'endless' && level.mode !== 'editor' && !G.attract && !G.modeTA) {
    G.timeLeft -= dt;
    if (G.timeLeft <= 60 && !G.hurryWarned) {
      G.hurryWarned = true; bgm.setHurry(true); audio.hurryWarn(); voice.play(39);
      toast('⏱ いそいで！');
    }
    if (G.timeLeft <= 0) { G.timeLeft = 0; die('time'); return; }
  }
  if (G.pSwitchT > 0) G.pSwitchT -= dt;
  for (const b of level.blocks) {
    b.bumpT = Math.max(0, (b.bumpT || 0) - dt * 6);
    if (b.multiT > 0) {
      b.multiT -= dt;
      if (b.multiT <= 0 && !b.used) {
        b.used = true;
        const bm = G.blockMeshes.find(m => m.block === b);
        if (bm) bm.mesh.material = G._usedBlockMat;
      }
    }
  }

  // dynamic platform offsets (+ carry rider)
  const tNow = G.time;
  for (const p of level.platforms) {
    const prevOx = p.ox || 0, prevOy = p.oy || 0;
    if (p.type === 'moving' || p.type === 'buoyant' || p.type === 'line') {
      const s = Math.sin((tNow / p.movePeriod) * Math.PI * 2 + p.phase) * p.moveAmp;
      p.ox = p.moveAxis === 'x' ? s : 0;
      p.oy = p.moveAxis === 'y' ? s : 0;
    } else if (p.type === 'rotating') {
      p.ox = Math.cos(tNow * p.rotSpeed + p.phase) * p.rotR;
      p.oy = Math.sin(tNow * p.rotSpeed + p.phase) * p.rotR * 0.7;
    } else if (p.type === 'donut') {
      p.donutT = p.donutT ?? 0; p.fallY = p.fallY ?? 0; p.goneT = p.goneT ?? 0;
      if (p.goneT > 0) {
        p.goneT -= dt; p.fallY -= dt * 8;
        if (p.goneT <= 0) { p.fallY = 0; p.donutT = 0; }
      } else if (P.groundPlat === p && P.grounded) {
        p.donutT += dt;
        if (p.donutT > 0.55) { p.goneT = 2.4; audio.crumble(); }
      } else p.donutT = Math.max(0, p.donutT - dt * 2);
      p.oy = p.fallY;
      p.shakeX = p.donutT > 0.15 && p.goneT <= 0 ? (Math.random() - 0.5) * 0.06 : 0;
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
    } else if (p.type === 'seesaw') {
      const target = (P.groundPlat === p && P.grounded)
        ? clamp((P.x - (p.x + p.w / 2)) / (p.w / 2), -1, 1) * 0.55 : 0;
      p.tilt = lerp(p.tilt || 0, target, dt * 5);
      p.oy = 0; p.ox = 0;
      if (P.groundPlat === p && P.grounded) P.y = p.y - p.tilt * (P.x - (p.x + p.w / 2)) * 0.6;
    }
    if (P.groundPlat === p && P.grounded && p.type !== 'seesaw') {
      P.x += (p.ox || 0) - prevOx;
      P.y += (p.oy || 0) - prevOy;
    }
  }

  // timers
  P.coyote = P.grounded ? TUNING.coyoteTime : Math.max(0, P.coyote - dt);
  P.buffer = input.jumpQueued ? TUNING.jumpBufferTime : Math.max(0, P.buffer - dt);
  input.jumpQueued = false;
  P.invuln = Math.max(0, P.invuln - dt);
  P.starT = Math.max(0, P.starT - dt);
  P.magnetT = Math.max(0, P.magnetT - dt);
  P.growAnimT = Math.max(0, P.growAnimT - dt);
  P.landT += dt;
  if (P.grounded) {
    P.glideStamina = Math.min(100, P.glideStamina + dt * 42);
    P.chain = 0;
  }

  // water check
  const inWater = level.waterZones.some(z =>
    P.x > z.x && P.x < z.x + z.w && P.y > z.y && P.y < z.surfaceY);
  if (inWater && !P.swimming) { P.swimming = true; audio.swim(); burst(P.x, P.y + 0.4, 20, 0x7fe8ff, 2.6, 2.2); ringBurst(P.x, P.y + 0.35, 0x7fe8ff); }
  if (!inWater && P.swimming) { P.swimming = false; voice.play(21); }

  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const wasIdle = Math.abs(P.vx) < 0.2 && P.grounded && !dir;
  G.idleT = wasIdle && !input.jump && !input.run ? (G.idleT || 0) + dt : 0;
  if (G.idleT > 20 && !G.slept) { G.slept = true; voice.play(47); }
  if (G.slept && (dir || input.jump)) { G.slept = false; voice.play(48); }
  P.crouch = input.down && P.grounded && !P.swimming;
  // look up/down camera pan while standing
  P.lookPan = lerp(P.lookPan, P.grounded && !dir ? (input.up ? 2.2 : input.down ? -2.0 : 0) : 0, dt * 4);

  // ---- B button: pickup / fireball on press, throw on release ----
  if (input.runQueued) {
    input.runQueued = false;
    if (!P.carry && !P.crouch) {
      const shellNear = level.enemies.find(en => en.alive && en.type === 'shellback' &&
        en.state === 'shell' && Math.abs(en.x - P.x) < 1.15 && Math.abs(en.y - P.y) < 1.2);
      const parcelNear = level.parcel && level.parcel.state === 'idle' &&
        Math.abs(level.parcel.x - P.x) < 1.2 && Math.abs(level.parcel.y - P.y) < 1.3;
      if (shellNear) {
        shellNear.state = shellTransition('shell', 'pickup');
        P.carry = shellNear; P.carryKind = 'shell'; voice.play(23);
        audio.kick();
      } else if (parcelNear) {
        level.parcel.state = 'carried';
        P.carry = level.parcel; P.carryKind = 'parcel'; voice.play(23);
        audio.kick(); popup(P.x, P.y + 2, '📦 配達しよう！ポストへ', '#fff');
      } else if (P.tier === TIER.FIRE && G.fireballs.length < TUNING.fireballMax) {
        G.fireballs.push({ x: P.x + P.facing * 0.55, y: P.y + 0.85,
          vx: P.facing * TUNING.fireballSpeed, vy: -1, t: 0 });
        audio.fireball(); voice.play(25, { throttleMs: 1200 });
      }
    }
  }
  if (input.runReleased) {
    input.runReleased = false;
    if (P.carry) {
      const c = P.carry;
      if (P.carryKind === 'shell') {
        c.state = 'sliding'; c.vx = P.facing * TUNING.shellSpeed;
        c.x = P.x + P.facing * 0.75; c.y = P.y; c.chain = 0;
        audio.kick();
      } else {
        c.state = 'thrown'; c.vx = P.facing * 7.5; c.vy = 6.5;
        c.x = P.x + P.facing * 0.6; c.y = P.y + 1.2;
        audio.kick();
      }
      voice.play(24);
      P.carry = null; P.carryKind = null;
    }
  }

  // ---- horizontal movement: momentum, walk/run, skid ----
  if (dir && !P.crouch) P.facing = dir;
  const onIce = P.grounded && P.groundPlat?.type === 'ice';
  const maxSpeed = (P.swimming ? TUNING.swimSpeed
    : (input.run || P.starT > 0) ? TUNING.runSpeed * (P.starT > 0 ? 1.18 : 1)
    : TUNING.walkSpeed) * charSpeedMult();
  P.skidding = false;
  if (P.climbing) {
    P.vx = 0;
  } else if (dir && !P.crouch) {
    const reversing = Math.sign(P.vx) !== 0 && Math.sign(P.vx) !== dir && Math.abs(P.vx) > 2.2;
    if (reversing && P.grounded) {
      P.skidding = true;
      P.vx -= Math.sign(P.vx) * TUNING.skidDecel * dt;
      if (Math.random() < 0.7) burst(P.x, P.y + 0.08, 2, 0xffffff, 1.1, 0.4);
      audio.skid(); voice.play(40, { throttleMs: 2500 });
    } else {
      const accel = P.grounded
        ? (onIce ? TUNING.iceAccel : Math.abs(P.vx) < TUNING.walkSpeed ? TUNING.groundAccel : TUNING.runAccel)
        : TUNING.airAccel;
      if (Math.sign(P.vx) === dir && Math.abs(P.vx) >= maxSpeed) {
        // momentum above cap (long jump etc.) decays, no extra accel
        P.vx = dir * Math.max(maxSpeed, Math.abs(P.vx) - TUNING.airDecel * dt * 2);
      } else {
        P.vx += dir * accel * (reversing ? TUNING.turnBoost : 1) * dt;
        if (Math.sign(P.vx) === dir) P.vx = dir * Math.min(Math.abs(P.vx), maxSpeed);
      }
    }
  } else {
    const decel = P.grounded ? (onIce ? TUNING.iceDecel : TUNING.groundDecel) : TUNING.airDecel;
    const s = Math.sign(P.vx);
    P.vx -= s * Math.min(Math.abs(P.vx), decel * (P.crouch ? 1.6 : 1) * dt);
  }
  if (P.grounded && P.groundPlat?.type === 'conveyor')
    P.x += P.groundPlat.dir * 2.6 * dt;
  if (P.grounded && Math.abs(P.vx) > 6.4 && Math.random() < 0.35)
    burst(P.x - P.facing * 0.3, P.y + 0.06, 1, 0xffffff, 0.7, 0.3);
  if (input.run && dir && P.grounded && Math.abs(P.vx) > 5 && !G._dashVoiced) {
    G._dashVoiced = true; voice.play(17);
  }
  if (!input.run) G._dashVoiced = false;

  // ---- vine climbing ----
  const vineNear = level.vines.find(v =>
    Math.abs(v.x - P.x) < 0.55 && P.y >= v.y - 0.4 && P.y < v.y + v.h);
  if (!P.climbing && vineNear && (input.up || input.down) && !P.grounded) {
    P.climbing = true; P.vx = 0; P.vy = 0; voice.play(22, { throttleMs: 3000 });
  }
  if (P.climbing) {
    if (!vineNear) P.climbing = false;
    else {
      P.x = lerp(P.x, vineNear.x, dt * 10);
      P.vy = (input.up ? 3.4 : 0) - (input.down ? 3.8 : 0);
      P.y += P.vy * dt;
      if (P.buffer > 0) {
        P.climbing = false; P.buffer = 0;
        P.vy = phys.jumpVelocity * charJumpMult() * 0.92; P.vx = (dir || P.facing) * 4.4;
        audio.jump(panOf(P.x));
      }
      if (P.y <= vineNear.y) { P.climbing = false; P.grounded = true; }
    }
  }

  // ---- jumps: normal / triple / long / spin / wall / swim stroke ----
  const speedRatio = clamp(Math.abs(P.vx) / TUNING.runSpeed, 0, 1);
  if (input.spinQueued) {
    input.spinQueued = false;
    if ((P.grounded || P.coyote > 0) && !P.swimming && !P.climbing) {
      P.vy = phys.jumpVelocity * charJumpMult() * TUNING.spinJumpMult * (1 + speedRatio * 0.1);
      P.spinning = true; P.grounded = false; P.groundPlat = null; P.coyote = 0;
      P.squash = -0.3; audio.spin(); audio.jump(panOf(P.x)); voice.play(13);
      burst(P.x, P.y + 0.1, 8, 0x7fe8ff, 2, 0.6);
    }
  }
  if (P.buffer > 0 && P.swimming) {
    P.buffer = 0;
    const surfY = level.waterZones[0]?.surfaceY ?? -999;
    P.vy = P.y > surfY - 0.9 ? 8.2 : TUNING.swimStrokeVy; // leap out at surface
    audio.swim(); voice.play(20);
    burst(P.x, P.y + 0.5, 5, 0x7fe8ff, 1.4, 0.8);
  } else if (P.buffer > 0 && !P.climbing) {
    if (P.grounded || P.coyote > 0) {
      P.buffer = 0; P.coyote = 0;
      const running = Math.abs(P.vx) > TUNING.tripleMinSpeed;
      if (P.crouch || (input.down && Math.abs(P.vx) > 3.4)) { // long jump
        P.vx = P.facing * TUNING.longJumpVx;
        P.vy = phys.jumpVelocity * charJumpMult() * TUNING.longJumpMult;
        P.tripleChain = 0; voice.play(12);
        popup(P.x, P.y + 1.8, '幅跳び！', '#7fe8ff');
      } else if (running && P.landT < TUNING.tripleWindow && P.tripleChain >= 1) {
        P.tripleChain++;
        if (P.tripleChain >= 3) {
          P.vy = phys.jumpVelocity * charJumpMult() * (1 + TUNING.runJumpBoost) * TUNING.tripleJumpMult;
          P.tripleChain = 0; voice.play(11);
          popup(P.x, P.y + 1.9, '三段跳び！', '#ffd93d');
          burst(P.x, P.y + 0.1, 12, 0xffd93d, 2.4, 0.8);
        } else {
          P.vy = phys.jumpVelocity * charJumpMult() * (1 + speedRatio * TUNING.runJumpBoost) * 1.08;
          voice.play(10);
        }
      } else {
        P.tripleChain = running ? 1 : 0;
        P.vy = phys.jumpVelocity * charJumpMult() * (1 + speedRatio * TUNING.runJumpBoost) *
          (P.springShoesT > 0 ? 1.24 : 1);
        voice.play(9);
      }
      P.grounded = false; P.groundPlat = null; P.spinning = false;
      P.squash = -0.32; audio.jump(panOf(P.x));
      burst(P.x, P.y + 0.08, 7, 0xffffff, 1.7, 0.5);
    } else if (P.wallDir !== 0) { // wall jump
      P.buffer = 0;
      P.vy = phys.jumpVelocity * charJumpMult() * TUNING.wallJumpMult;
      P.vx = -P.wallDir * TUNING.wallJumpVx;
      P.facing = -P.wallDir; P.spinning = false;
      audio.wallJump(); voice.play(14);
      burst(P.x + P.wallDir * 0.4, P.y + 0.6, 7, 0xffffff, 1.6, 0.6);
    }
  }
  // ground pound trigger
  if (input.down && !P.grounded && !P.swimming && !P.climbing &&
      P.poundState === 0 && P.vy < 3) {
    P.poundState = 1; P.poundT = TUNING.poundStall;
    P.vx = 0; P.vy = 0; P.spinning = false;
    voice.play(15); audio.spin();
  }

  // ---- gravity / glide / swim / wind ----
  if (P.poundState === 1) {
    P.poundT -= dt; P.vy = 0;
    if (P.poundT <= 0) { P.poundState = 2; P.vy = -TUNING.poundSpeed; }
  } else if (P.climbing) {
    // handled above
  } else if (P.swimming) {
    P.vy -= TUNING.swimGravity * dt;
    P.vy = Math.max(P.vy, -TUNING.swimSink);
    if (input.jump && P.y > (level.waterZones[0]?.surfaceY ?? 0) - 0.4)
      P.vy = Math.max(P.vy, 2.2); // bob at surface
  } else {
    let g = phys.gravity;
    if (P.vy < 0) g *= TUNING.fallGravityMult;
    else if (input.jump && Math.abs(P.vy) < TUNING.apexVyThreshold) g *= TUNING.apexGravityMult;
    P.vy -= g * dt;
    // scarf glide (all tiers, stamina) / cape glide (stronger, dive/rise)
    const wantGlide = input.jump && P.vy < -0.6 && !P.grounded && P.poundState === 0;
    P.gliding = false;
    if (wantGlide && P.tier === TIER.CAPE) {
      P.gliding = true;
      const target = dir === P.facing && dir !== 0 ? -TUNING.capeGlideFall - 1.6
        : dir === -P.facing && dir !== 0 ? -0.7 : -TUNING.capeGlideFall;
      P.vy = Math.max(P.vy, target);
      P.vx += P.facing * 6 * dt;
      P.vx = clamp(P.vx, -9.5, 9.5);
      if (!G._glideVoiced) { G._glideVoiced = true; voice.play(18); }
    } else if (wantGlide && P.glideStamina > 0 && P.vy < -2.2) {
      P.gliding = true;
      P.vy = Math.max(P.vy, -TUNING.glideFallSpeed);
      P.glideStamina = Math.max(0, P.glideStamina - TUNING.glideDrain * dt);
      if (Math.random() < 0.4) burst(P.x, P.y + 0.9, 1, 0x7fe8ff, 0.5, 0.2, 0);
      if (!G._glideVoiced) { G._glideVoiced = true; voice.play(18); }
    }
    if (!wantGlide) G._glideVoiced = false;
    if (P.spinning && P.vy < -TUNING.spinFallSpeed) P.vy = -TUNING.spinFallSpeed;
    // wall slide
    if (P.wallDir !== 0 && dir === P.wallDir && P.vy < -TUNING.wallSlideSpeed) {
      P.vy = -TUNING.wallSlideSpeed;
      if (Math.random() < 0.5) burst(P.x + P.wallDir * 0.4, P.y + 0.5, 1, 0xffffff, 0.6, 0.2);
    }
  }
  for (const z of level.windZones) {
    if (P.x > z.x && P.x < z.x + z.w && P.y > z.y && P.y < z.y + z.h) {
      P.vx = clamp(P.vx + z.ax * dt, -TUNING.runSpeed - 3, TUNING.runSpeed + 3);
      P.vy += z.ay * dt;
      if (z.updraft) voice.play(19, { throttleMs: 6000 });
      if (Math.random() < 0.25)
        burst(P.x + (Math.random() - 0.5) * 3, P.y + Math.random() * 2, 1, 0xffffff, 0.4,
          z.updraft ? 3.4 : 0.4, 0);
    }
  }
  P.vy = Math.max(P.vy, -TUNING.maxFallSpeed);

  // ---- move X, resolve (wall detection) ----
  const hw = TUNING.playerW / 2, ph = playerHeight();
  const prevWallDir = P.wallDir;
  P.wallDir = 0;
  P.x += P.vx * dt;
  for (const r of solidsNear(P.x)) {
    if (r.type === 'oneway') continue;
    if (P.x + hw > r.left && P.x - hw < r.right &&
        P.y + ph > r.bottom + 0.02 && P.y < r.top - 0.28) {
      if (P.vx > 0) { P.x = r.left - hw; P.wallDir = 1; }
      else if (P.vx < 0) { P.x = r.right + hw; P.wallDir = -1; }
      else if (prevWallDir) P.wallDir = prevWallDir;
      if (Math.abs(P.vx) > 0.1) P.vx = 0;
    }
  }
  P.x = Math.max(P.x, -3.4);
  // autoscroll push
  if (level.autoscroll) {
    G.autoCamX += TUNING.autoscrollSpeed * dt;
    const leftEdge = G.autoCamX - TUNING.cameraViewWidth / 2 + 0.6;
    if (P.x < leftEdge) P.x = leftEdge;
  }

  // ---- move Y, resolve (land / head-hit blocks) ----
  const prevBottom = P.y, prevTop = P.y + ph, wasGrounded = P.grounded, fallSpeed = P.vy;
  P.y += P.vy * dt;
  P.grounded = false;
  for (const r of solidsNear(P.x)) {
    if (P.x + hw * 0.82 <= r.left || P.x - hw * 0.82 >= r.right) continue;
    if (P.vy <= 0 && prevBottom >= r.top - 0.32 && P.y <= r.top) {
      // note block bounce / pound break
      if (r.kind === 'block' && r.type === 'note' && P.poundState === 0) {
        P.y = r.top; P.vy = TUNING.noteBounce; P.spinning = false;
        r.ref.bumpT = 1; audio.spring();
        burst(P.x, r.top, 8, 0xffd93d, 2, 1.6);
        continue;
      }
      if (P.poundState === 2 && r.kind === 'block') {
        const res = poundBlock(r.ref);
        if (res.action === 'break') {
          audio.breakBlock(); shake(0.5); addScore(100, r.ref.x, r.ref.y + 1);
          burst(r.ref.x, r.ref.y, 20, 0x9a8a7a, 3.6, 2.6);
          P.poundState = 0; P.vy = -2;
          continue;
        }
      }
      if (P.spinning && r.kind === 'block' && (r.type === 'brick' || r.type === 'cracked')) {
        r.ref.broken = true; audio.breakBlock(); shake(0.35);
        burst(r.ref.x, r.ref.y, 16, 0xc65b39, 3.4, 2.4);
        continue;
      }
      P.y = r.top; P.vy = 0; P.grounded = true;
      P.groundPlat = r.kind === 'plat' ? r.ref : null;
      P.groundRef = r.ref;
    } else if (P.vy > 0 && r.type !== 'oneway' &&
               prevTop <= r.bottom + 0.32 && P.y + ph > r.bottom) {
      const overlapL = (P.x + hw) - r.left, overlapR = r.right - (P.x - hw);
      if (r.kind === 'block' && Math.min(overlapL, overlapR) > 0.12) {
        P.y = r.bottom - ph; P.vy = 0;
        hitBlockFromBelow(r.ref);
      } else if (Math.min(overlapL, overlapR) < TUNING.cornerCorrection) {
        P.x += overlapL < overlapR ? -overlapL - 0.01 : overlapR + 0.01;
      } else { P.y = r.bottom - ph; P.vy = 0; }
    }
  }
  if (P.grounded) {
    if (!wasGrounded) {
      P.landT = 0;
      if (P.poundState === 2) { // pound landing shockwave
        P.poundState = 0;
        audio.pound(); voice.play(16); shake(0.55); haptic(45);
        burst(P.x, P.y + 0.1, 22, 0xffffff, 4.2, 0.8);
        ringBurst(P.x, P.y, 0xffd93d); G.camDip = 0.3;
        for (const en of level.enemies)
          if (en.alive && Math.abs(en.x - P.x) < 2.1 && Math.abs(en.y - P.y) < 0.8 &&
              !['boss', 'crusher', 'plant', 'ghost'].includes(en.type))
            killEnemy(en, 'pound');
      } else if (fallSpeed < -6) {
        P.squash = clamp(-fallSpeed / 42, 0.18, 0.42);
        audio.land(); burst(P.x, P.y + 0.06, 10, 0xffffff, 2.1, 0.5);
        if (fallSpeed < -11) { ringBurst(P.x, P.y, 0xffffff); G.camDip = 0.22; }
      }
      P.spinning = false;
    }
    if (P.groundPlat) G.groundCamY = P.groundPlat.y + (P.groundPlat.oy || 0);
    else if (P.groundRef) G.groundCamY = P.y;
  } else if (wasGrounded && P.vy <= 0) {
    P.groundPlat = null;
  }

  // springs
  for (const s of level.springs) {
    if (Math.abs(P.x - s.x) < 0.55 && P.y >= s.y - 0.1 && P.y < s.y + 0.75 && P.vy <= 2.5) {
      P.vy = TUNING.springVelocity; P.grounded = false; P.spinning = false;
      P.squash = -0.45; audio.spring(); haptic(25);
      const sm = G.springMeshes.find(m => m.spring === s); if (sm) sm.anim = 1;
      burst(s.x, s.y + 0.5, 10, 0xff8fa3, 2.2, 2);
    }
  }
  // spikes / lava
  for (const s of level.spikes) {
    if (P.x + hw * 0.6 > s.x && P.x - hw * 0.6 < s.x + s.w &&
        P.y < s.y + 0.42 && P.y + ph > s.y) hurt(s.x + s.w / 2);
  }
  for (const lz of level.lavaZones) {
    if (P.x > lz.x && P.x < lz.x + lz.w && P.y < lz.y + lz.h && P.y > lz.y - 1)
      die('fall');
  }
  // firebars
  for (const fb of level.firebars) {
    if (Math.abs(fb.x - P.x) > 4) continue;
    const a = tNow * fb.speed + fb.phase;
    for (let i = 1; i <= 5; i++) {
      const fx = fb.x + Math.cos(a) * i * 0.42, fy = fb.y + Math.sin(a) * i * 0.42;
      if (Math.abs(P.x - fx) < 0.55 && P.y < fy + 0.3 && P.y + ph > fy - 0.3)
        hurt(fb.x);
    }
  }
  // pipe warp / door teleport
  if (input.down && P.grounded) {
    const pipe = level.pipes.find(pp => pp.warp &&
      Math.abs(pp.x - P.x) < 0.6 && Math.abs(P.y - (pp.y + pp.h)) < 0.3);
    if (pipe) warpPipe(pipe);
  }
  if (input.up && P.grounded) {
    const door = level.doors.find(d =>
      Math.abs(d.x - P.x) < 0.7 && Math.abs(d.y - P.y) < 1.2);
    if (door) {
      audio.warp(); burst(P.x, P.y + 1, 18, 0x9a7fff, 2.6, 2);
      P.x = door.tx; P.y = door.ty + 0.05; P.vx = 0;
      G.camX = P.x + 1.2; G.groundCamY = P.y;
    }
  }
  // fall out (bonus room has its own floor; use checkpoint-relative)
  if (P.y < Math.min(level.killY, G.checkpoint.y - 19) && P.y > -200) hurt(P.x, true);
  if (P.y < -80 && !(level.bonus && P.x > 3000)) hurt(P.x, true);

  // v4 per-step: combo decay, companion, rival, ghost record, juice
  if (G.comboT > 0) { G.comboT -= dt;
    if (G.comboT <= 0) { G.combo = 0; $('combo-meter').classList.add('hidden'); } }
  G.nearMissCd = Math.max(0, G.nearMissCd - dt);
  G.hurtFaceT = Math.max(0, G.hurtFaceT - dt);
  updatePartner(dt);
  updateRival(dt);
  if (G.modeTA && !P.dead) {
    G.taSampleT -= dt;
    if (G.taSampleT <= 0) { G.taSampleT = 1 / 15;
      G.taRecord.push([G.time, P.x, P.y, P.facing]); }
  }
  if (P.grounded && Math.abs(P.vx) > 5.4 && Math.random() < 0.55)
    burst(P.x - P.facing * 0.35, P.y + 0.07, 1, 0xffffff, 0.7, 0.35, -1.5);
  if (P.skidding && Math.random() < 0.8)
    burst(P.x + P.facing * 0.4, P.y + 0.07, 2, 0xffe9c9, 1.1, 0.5, -2);
  if (!P.grounded && P.vy < -3 && G.nearMissCd <= 0 && P.invuln <= 0) {
    for (const en of level.enemies) {
      if (!en.alive || en.type === 'boss') continue;
      const ddx = Math.abs(en.x - P.x), ddy = P.y - en.y;
      if (ddx > 0.55 && ddx < 1.05 && ddy > 0.7 && ddy < 1.5) {
        G.nearMissCd = 1.6;
        addScore(150, P.x, P.y + 1.9, 'ニアミス！ +150');
        burst(P.x, P.y + 0.5, 8, 0x7fe8ff, 2, 1.2);
        break;
      }
    }
  }
  // boss intro + HP bar when arena reached
  if (level.boss?.alive && Math.abs(P.x - level.boss.x) < 11) {
    if (!G.bossIntroShown) {
      G.bossIntroShown = true;
      const bn = BOSS_NAMES[level.world];
      if (bn) popup(level.boss.x, level.boss.y + 3.6,
        `👑 ${bn.name}「${bn.title}」`, '#ffb3c7');
      audio.sting?.(); shake(0.35);
    }
    const bar = $('boss-bar');
    bar.classList.remove('hidden');
    $('boss-name').textContent = BOSS_NAMES[level.world]
      ? `👑 ${BOSS_NAMES[level.world].name}` : '👑 ボス';
    $('boss-pips').textContent = '♥'.repeat(Math.max(0, level.boss.hp)) +
      '♡'.repeat(Math.max(0, 3 - level.boss.hp));
  } else if (!level.boss?.alive) $('boss-bar').classList.add('hidden');

  updateEnemies(dt);
  updateItems(dt);
  if (level.boss?.alive && level.boss.hp <= 1 && bgm.currentSlot === 'boss')
    playSceneMusic('boss_climax', level);

  // checkpoints
  for (const c of level.checkpoints) {
    if (!c.active && Math.abs(P.x - c.x) < 0.9 && Math.abs(P.y - c.y) < 2.2) {
      c.active = true; G.checkpoint = { x: c.x, y: c.y };
      audio.checkpoint(); voice.play(33);
      popup(c.x, c.y + 2.7, 'チェックポイント！', '#9fe8ff');
      burst(c.x, c.y + 1.6, 14, 0x9fe8ff);
      const cm = G.checkpointMeshes.find(m => m.cp === c);
      if (cm) { cm.flag.material = mat(SEMANTIC.mint, { emissive: SEMANTIC.mint, emissiveIntensity: 0.35, ramp: 'soft', side: THREE.DoubleSide }); cm.pillar.material.color.set(SEMANTIC.mint); cm.ring.material = mat(SEMANTIC.mint, { emissive: SEMANTIC.mint, emissiveIntensity: 0.7, ramp: 'soft' }); }
    }
  }
  // flagpole goal
  if (level.goal && !G.goalState && G.clearTimer < 0 &&
      P.x >= level.goal.x - 0.25 && P.x < level.goal.x + 1.2 &&
      P.y >= level.goal.y - 0.5 && P.y < level.goal.y + level.goal.poleH + 1) {
    if (level.boss && level.boss.alive) {
      if (!level._bossWarned || G.time - level._bossWarned > 3) {
        level._bossWarned = G.time;
        popup(level.goal.x, level.goal.y + 3.4, 'ボスをたおしてから！', '#ffb3c7');
        P.x = level.goal.x - 0.6;
      }
    } else {
      const frac = clamp((P.y - level.goal.y) / level.goal.poleH, 0, 1);
      const bonus = flagBonus(frac);
      G.goalState = { phase: 'slide', t: 0, bonus, frac };
      if (G.rival?.mode === 'race' && !G.rival.finished) G.raceResult = 'win';
      G.victoryT = 2.4; confetti(P.x, P.y + 1.6, 36);
      addScore(bonus.points, level.goal.x, P.y + 1.6,
        bonus.label ? `${bonus.label} +${bonus.points}` : `+${bonus.points}`);
      audio.goal(); haptic([30, 60, 30]);
      voice.play(bonus.fireworks ? 43 : 42);
      if (bonus.fireworks)
        for (let i = 0; i < 5; i++)
          setTimeout(() => burst(level.goal.x + (Math.random() - 0.5) * 6,
            level.goal.y + 5 + Math.random() * 2.5, 26,
            [0xff8fa3, 0xffd93d, 0x2ee6a8, 0x7fe8ff][i % 4], 4.4, 2.2, -4), i * 220);
      P.vx = 0; P.vy = 0;
    }
  }
  // tutorial prompts: exactly one, nearest upcoming, short window (no stacking)
  let promptText = '', bestD = Infinity;
  if (G.state === 'playing') for (const pr of level.prompts) {
    const d = pr.x - P.x;
    if (d > -3.5 && d < 4.5 && Math.abs(d) < bestD) { bestD = Math.abs(d); promptText = pr.text; }
  }
  const promptEl = $('prompt');
  if (promptText && promptEl.textContent !== promptText) promptEl.textContent = promptText;
  promptEl.classList.toggle('hidden', !promptText);
  if (level.mode === 'endless') G.score = Math.max(G.score, Math.floor(P.x));
  updateTimerHud();
}

function warpPipe(pipe) {
  const level = G.level;
  audio.warp(); haptic(30);
  burst(P.x, P.y + 0.6, 18, 0x2ee6a8, 2.6, 2);
  if (pipe.warp === 'bonus' && level.bonus) {
    G._returnPos = { x: pipe.x, y: pipe.y + pipe.h };
    P.x = level.bonus.spawn.x; P.y = level.bonus.spawn.y + 0.05;
    toast('🎁 ボーナス部屋！');
  } else if (pipe.warp === 'exit' && G._returnPos) {
    P.x = G._returnPos.x; P.y = G._returnPos.y + 0.05;
  }
  P.vx = 0; P.vy = 0;
  G.camX = P.x + 1.2; G.autoCamX = G.camX; G.groundCamY = P.y;
  G.checkpoint = { x: P.x, y: P.y };
}

// ---------- enemies ----------
const ENEMY_SIZE = {
  walker: [0.42, 0.85], shellback: [0.46, 0.8], winged: [0.46, 0.95],
  plant: [0.44, 1.15], thrower: [0.42, 0.95], cloud: [0.5, 0.9],
  ghost: [0.44, 1.05], skeleton: [0.42, 0.9], crusher: [0.78, 1.5],
  fish: [0.46, 0.75], bullet: [0.55, 0.65], spikyball: [0.4, 0.75],
  flyer: [0.44, 0.8], hopper: [0.42, 0.95], spiky: [0.44, 0.9],
  chaser: [0.46, 0.85], boss: [0.98, 1.95],
};
function enemyGroundY(en) {
  let best = null;
  for (const r of solidsNear(en.x, 3)) {
    if (en.x > r.left - 0.2 && en.x < r.right + 0.2 && r.top <= en.y + 0.6)
      best = Math.max(best ?? -999, r.top);
  }
  return best;
}
function updateEnemies(dt) {
  const level = G.level;
  // cannons fire bullets
  for (const cn of level.cannons) {
    cn.t -= dt;
    const dx = P.x - cn.x;
    if (cn.t <= 0) {
      cn.t = 2.6;
      if (dx < -1.6 && dx > -11 && Math.abs(P.y - cn.y) < 3.4) {
        const bullet = { type: 'bullet', x: cn.x - 1.0, y: cn.y + 0.55, baseY: cn.y + 0.55,
          minX: cn.x - 30, maxX: cn.x, dir: -1, phase: 0, hp: 1, alive: true,
          vx: -5.6, vy: 0, state: 'walk', t: 0 };
        level.enemies.push(bullet);
        const mesh = buildEnemy(bullet);
        G.stageGroup.add(mesh);
        G.enemyMeshes.push({ en: bullet, mesh });
        audio.kick(); burst(cn.x - 1, cn.y + 0.9, 8, 0xffffff, 1.8, 0.8);
      }
    }
  }
  for (const en of level.enemies) {
    if (!en.alive) continue;
    en.t = (en.t || 0) + dt;
    const dx = P.x - en.x;
    if (Math.abs(dx) > 16 && en.type !== 'boss') continue; // sleep off-screen
    en.grounded = true;
    switch (en.type) {
      case 'walker': case 'spiky': case 'thrower': case 'skeleton': {
        if (en.state === 'collapsed') {
          en.rebuildT -= dt;
          if (en.rebuildT <= 0) { en.state = 'walk'; burst(en.x, en.y + 0.5, 10, 0xf2eee2, 2, 1.6); }
          break;
        }
        const speed = en.type === 'thrower' ? 0.75 : 1.18;
        en.x += en.dir * speed * dt;
        if (en.x < en.minX || en.x > en.maxX) en.dir *= -1;
        en.x = clamp(en.x, en.minX, en.maxX);
        if (en.type === 'thrower') {
          en.throwT = (en.throwT ?? 1.6) - dt;
          if (en.throwT <= 0 && Math.abs(dx) < 8.5) {
            en.throwT = 2.3;
            en.dir = Math.sign(dx) || en.dir;
            G.projectiles.push({ kind: 'hammer', x: en.x, y: en.y + 1.1,
              vx: clamp(dx * 0.85, -4.6, 4.6), vy: 7.6, t: 0 });
            audio.kick();
          }
        }
        break;
      }
      case 'shellback': case 'winged': {
        if (en.state === 'walk') {
          if (en.type === 'winged') {
            en.x += en.dir * 1.5 * dt;
            if (en.x < en.minX || en.x > en.maxX) en.dir *= -1;
            en.x = clamp(en.x, en.minX, en.maxX);
            en.y = en.baseY + Math.abs(Math.sin(en.t * 3.1 + en.phase)) * 1.25;
          } else {
            en.x += en.dir * 1.05 * dt;
            if (en.x < en.minX || en.x > en.maxX) en.dir *= -1;
            en.x = clamp(en.x, en.minX, en.maxX);
            en.y = en.baseY;
          }
        } else if (en.state === 'shell') {
          en.shellT = (en.shellT ?? TUNING.shellReviveTime) - dt;
          en.shaking = en.shellT < 2;
          if (en.shellT <= 0) {
            en.state = 'walk'; en.shellT = TUNING.shellReviveTime; en.shaking = false;
            en.dir = P.x < en.x ? 1 : -1;
            burst(en.x, en.y + 0.6, 8, 0x2fae5f, 2, 1.4);
          }
        } else if (en.state === 'sliding') {
          en.x += en.vx * dt;
          const gy = enemyGroundY(en);
          if (gy !== null && gy > en.y - 2.2) en.y = gy;
          else { en.vy = (en.vy || 0) - 30 * dt; en.y += en.vy * dt; en.grounded = false; }
          if (en.y < en.baseY - 14) { en.alive = false; break; }
          // wall bounce
          for (const r of solidsNear(en.x, 2)) {
            if (r.type === 'oneway') continue;
            if (en.x + 0.42 > r.left && en.x - 0.42 < r.right &&
                en.y + 0.6 > r.bottom + 0.05 && en.y < r.top - 0.3) {
              en.vx = en.vx > 0 ? -Math.abs(en.vx) : Math.abs(en.vx);
              en.x += Math.sign(en.vx) * 0.12;
              audio.bump(); burst(en.x, en.y + 0.4, 6, 0xffffff, 1.6, 0.8);
              break;
            }
          }
          // shell kills other enemies (chain)
          for (const other of level.enemies) {
            if (other === en || !other.alive || other.type === 'boss' ||
                other.type === 'crusher' || other.state === 'collapsed') continue;
            if (Math.abs(other.x - en.x) < 0.85 && Math.abs(other.y - en.y) < 1.1) {
              en.chain = (en.chain || 0) + 1;
              const cs = chainScore(en.chain);
              if (cs.oneup) gainLife(other.x, other.y);
              else addScore(cs.points, other.x, other.y + 1.3);
              other.alive = false;
              audio.kick(); shake(0.18);
              burst(other.x, other.y + 0.6, 16, 0xffd93d, 3.4, 2.4);
            }
          }
        } else if (en.state === 'carried') {
          en.x = P.x + P.facing * 0.55;
          en.y = P.y + playerHeight() + 0.15;
        }
        break;
      }
      case 'plant': {
        const cycle = (en.t + en.phase) % 3.6;
        const near = Math.abs(dx) < 1.7 && Math.abs(P.y - en.baseY) < 2.4;
        const target = !near && cycle < 1.9 ? 1 : 0;
        en.rise = lerp(en.rise ?? 0, target, dt * 3.2);
        en.y = en.baseY - 1.25 + en.rise * 1.25;
        en.grounded = false;
        break;
      }
      case 'flyer': {
        en.x += en.dir * 1.5 * dt;
        if (en.x < en.minX - 1 || en.x > en.maxX + 1) en.dir *= -1;
        en.y = en.baseY + 1.7 + Math.sin(en.t * 2.6 + en.phase) * 0.55;
        en.grounded = false;
        break;
      }
      case 'chaser': {
        if (Math.abs(dx) < 6.5) en.dir = Math.sign(dx) || en.dir;
        en.x = clamp(en.x + en.dir * 2.1 * dt, en.minX - 1.5, en.maxX + 1.5);
        en.y = en.baseY + 1.55 + Math.sin(en.t * 3.4 + en.phase) * 0.4;
        en.grounded = false;
        break;
      }
      case 'hopper': {
        en.vy -= 30 * dt; en.y += en.vy * dt;
        if (en.y <= en.baseY) {
          en.y = en.baseY;
          if (Math.abs(dx) < 7) { en.vy = 8.5; en.dir = Math.sign(dx) || 1; }
        }
        if (en.y > en.baseY) en.x = clamp(en.x + en.dir * 1.7 * dt, en.minX, en.maxX);
        break;
      }
      case 'cloud': {
        en.grounded = false;
        const targetX = P.x + Math.sin(en.t * 0.8) * 1.6;
        en.x = lerp(en.x, clamp(targetX, en.minX, en.maxX), dt * 0.85);
        en.y = P.y + 3.6 + Math.sin(en.t * 2.2) * 0.3;
        en.dir = dx > 0 ? 1 : -1;
        en.dropT = (en.dropT ?? 2.2) - dt;
        if (en.dropT <= 0 && Math.abs(dx) < 2.2) {
          en.dropT = 3.0;
          G.projectiles.push({ kind: 'spikyball', x: en.x, y: en.y - 0.4, vx: 0, vy: 0, t: 0 });
        }
        break;
      }
      case 'ghost': {
        en.grounded = false;
        const facingAway = Math.sign(dx) !== 0 && Math.sign(dx) !== P.facing;
        en.frozen = !facingAway;
        if (facingAway && Math.abs(dx) < 10) {
          en.x += Math.sign(dx) * 1.55 * dt;
          en.y = lerp(en.y, P.y + 0.5 + Math.sin(en.t * 2.4) * 0.35, dt * 2.2);
          en.dir = Math.sign(dx);
        }
        break;
      }
      case 'crusher': {
        en.grounded = false;
        en.state = en.state === 'walk' ? 'wait' : en.state;
        if (en.state === 'wait') {
          en.y = en.baseY + Math.sin(en.t * 2) * 0.08;
          if (Math.abs(dx) < 1.15 && P.y < en.y - 1) {
            en.state = 'telegraph'; en.stateT = 0.42;
            voice.play(41, { throttleMs: 5000 });
          }
        } else if (en.state === 'telegraph') {
          en.stateT -= dt;
          en.shakeX = (Math.random() - 0.5) * 0.09;
          if (en.stateT <= 0) { en.state = 'drop'; en.vy = 0; en.shakeX = 0; }
        } else if (en.state === 'drop') {
          en.vy -= 55 * dt; en.y += en.vy * dt;
          if (en.y <= en.floorY) {
            en.y = en.floorY; en.state = 'landed'; en.stateT = 0.85;
            audio.pound(); shake(0.45);
            burst(en.x, en.y + 0.15, 18, 0xffffff, 3.6, 0.9);
          }
        } else if (en.state === 'landed') {
          en.stateT -= dt;
          if (en.stateT <= 0) en.state = 'rise';
        } else if (en.state === 'rise') {
          en.y += 1.7 * dt;
          if (en.y >= en.baseY) { en.y = en.baseY; en.state = 'wait'; }
        }
        break;
      }
      case 'fish': {
        en.grounded = false;
        const inWaterZone = level.waterZones.length > 0;
        if (inWaterZone) {
          en.x += en.dir * 1.7 * dt;
          if (en.x < en.minX || en.x > en.maxX) en.dir *= -1;
          en.y = en.baseY + Math.sin(en.t * 2.8 + en.phase) * 0.55;
        } else { // leaping fish arcs
          en.vy -= 26 * dt; en.y += en.vy * dt;
          if (en.y < en.baseY - 1.6) { en.y = en.baseY - 1.6; en.vy = 10.5; }
          en.dir = en.vy > 0 ? 1 : -1;
        }
        break;
      }
      case 'bullet': {
        en.grounded = false;
        en.x += en.vx * dt;
        if (en.x < P.x - 18) en.alive = false;
        break;
      }
      case 'boss': {
        en.invulnT = Math.max(0, (en.invulnT || 0) - dt);
        const speedMul = 1 + (3 - en.hp) * 0.45;
        en.stateT = (en.stateT ?? 1.2) - dt;
        en.vy -= 34 * dt; en.y += en.vy * dt;
        if (en.y <= en.baseY) {
          en.y = en.baseY; en.vy = 0;
          if (en.state === 'jump' && en.stateT <= 0) {
            en.state = 'walk'; en.stateT = 1.5 / speedMul;
            shake(0.4); audio.pound();
            burst(en.x, en.y + 0.2, 20, 0xffffff, 3.6, 1);
            if (en.hp <= 2) { // summon phase
              const minion = { type: 'walker', x: en.x - 1.6, y: en.baseY, baseY: en.baseY,
                minX: en.minX, maxX: en.maxX, dir: -1, phase: 0, hp: 1, alive: true,
                vx: 0, vy: 0, state: 'walk', t: 0 };
              level.enemies.push(minion);
              const mesh = buildEnemy(minion);
              G.stageGroup.add(mesh);
              G.enemyMeshes.push({ en: minion, mesh });
            }
          }
        }
        if (en.state === 'walk' || en.state === 'walk' || !en.state || en.state === 'shell') {
          en.state = 'walk';
          en.dir = Math.sign(dx) || en.dir;
          en.x = clamp(en.x + en.dir * 1.5 * speedMul * dt, en.minX, en.maxX);
          if (en.stateT <= 0 && Math.abs(dx) < 11) {
            const roll = Math.random();
            if (roll < 0.4) { en.state = 'chargeTele'; en.stateT = 0.55; }
            else if (roll < 0.72) {
              en.state = 'jump'; en.stateT = 0.9;
              en.vy = 11.5; en.dir = Math.sign(dx) || -1;
            } else {
              en.state = 'spit'; en.stateT = 0.8;
              for (let i = 0; i < (en.hp <= 1 ? 3 : 2); i++)
                G.projectiles.push({ kind: 'spit', x: en.x, y: en.y + 1.7,
                  vx: clamp(dx * 0.7, -5, 5) + (i - 1) * 1.6, vy: 6.5 + i, t: 0 });
              audio.kick();
            }
          }
        } else if (en.state === 'chargeTele') {
          en.shakeX = (Math.random() - 0.5) * 0.08;
          if (en.stateT <= 0) { en.state = 'charge'; en.stateT = 0.85; en.shakeX = 0; }
        } else if (en.state === 'charge') {
          en.x = clamp(en.x + en.dir * 6.4 * speedMul * dt, en.minX, en.maxX);
          if (Math.random() < 0.6) burst(en.x, en.y + 0.15, 2, 0xffffff, 1.6, 0.6);
          if (en.stateT <= 0) { en.state = 'walk'; en.stateT = 1.3 / speedMul; }
        } else if (en.state === 'jump') {
          en.x = clamp(en.x + en.dir * 2.9 * speedMul * dt, en.minX, en.maxX);
        } else if (en.state === 'spit') {
          if (en.stateT <= 0) { en.state = 'walk'; en.stateT = 1.2 / speedMul; }
        }
        break;
      }
    }

    // ---- player collision ----
    if (P.dead || G.goalState) continue;
    if (en.state === 'carried' || en.state === 'collapsed') continue;
    if (en.type === 'plant' && (en.rise ?? 0) < 0.35) continue;
    const [ew, eh] = ENEMY_SIZE[en.type] || [0.42, 0.85];
    const overlap = Math.abs(P.x - en.x) < ew + TUNING.playerW / 2 * 0.85 &&
      P.y < en.y + eh && P.y + playerHeight() > en.y + 0.08;
    if (!overlap) continue;
    if (P.starT > 0 && en.type !== 'crusher') { killEnemy(en, 'star'); continue; }
    const stomping = P.vy < -0.8 && P.y > en.y + eh - 0.52;
    if (en.type === 'crusher' && stomping && en.state !== 'drop') {
      P.y = en.y + eh; P.vy = 0; P.grounded = true; P.spinning = false;
      continue;
    }
    const spinStomp = stomping && P.spinning;
    const unstompable = ['spiky', 'plant', 'crusher', 'ghost'].includes(en.type);
    if (stomping && (!unstompable || spinStomp)) {
      if (en.type === 'boss') {
        if (en.invulnT > 0) { /* bounce only */ }
        else {
          en.hp--; en.invulnT = 1.1;
          audio.stomp(panOf(en.x)); shake(0.35);
          G.hitstop = Math.max(G.hitstop, TUNING.hitstopStomp);
          if (en.hp <= 0) killEnemy(en, 'stomp');
          else popup(en.x, en.y + eh + 0.7, `あと${en.hp}回！`, '#ffb3c7');
        }
      } else if (en.type === 'shellback' || en.type === 'winged') {
        if (en.state === 'walk') {
          if (en.type === 'winged') en.type = 'shellback';
          en.state = 'shell'; en.shellT = TUNING.shellReviveTime; en.y = en.baseY;
          audio.stomp(panOf(en.x)); addScore(100, en.x, en.y + 1.2);
        } else if (en.state === 'sliding') {
          en.state = 'shell'; en.vx = 0; en.shellT = TUNING.shellReviveTime;
          audio.stomp(panOf(en.x)); addScore(100, en.x, en.y + 1.2);
        } else if (en.state === 'shell') {
          en.state = 'sliding';
          en.vx = (P.x <= en.x ? 1 : -1) * TUNING.shellSpeed; en.chain = 0;
          audio.kick();
        }
      } else if (en.type === 'skeleton') {
        en.state = 'collapsed'; en.rebuildT = 4.2;
        audio.stomp(panOf(en.x)); addScore(200, en.x, en.y + 1.2);
        burst(en.x, en.y + 0.4, 12, 0xf2eee2, 2.6, 1.8);
      } else if (unstompable && spinStomp) {
        // spin bounce off spiky/plant/ghost without killing (crusher still hurts)
        if (en.type === 'crusher') { hurt(en.x); continue; }
        audio.stomp(panOf(en.x));
      } else {
        killEnemy(en, 'stomp');
        audio.stomp(panOf(en.x));
      }
      P.vy = P.spinning ? TUNING.spinBounce
        : input.jump ? TUNING.stompBounceHeld : TUNING.stompBounce;
      P.grounded = false; P.squash = -0.3; P.poundState = 0;
      haptic(30); shake(0.2);
      G.hitstop = Math.max(G.hitstop, TUNING.hitstopStomp);
    } else if (en.type === 'shellback' && en.state === 'shell') {
      if (input.run && !P.carry) { // pick up by walking in with B held
        en.state = 'carried'; P.carry = en; P.carryKind = 'shell';
        voice.play(23); audio.kick();
      } else { // kick
        en.state = 'sliding';
        en.vx = (P.x <= en.x ? 1 : -1) * TUNING.shellSpeed; en.chain = 0;
        audio.kick(); voice.play(24, { throttleMs: 1500 });
        P.x += (P.x <= en.x ? -0.18 : 0.18);
      }
    } else if (en.type === 'shellback' && en.state === 'sliding' &&
               Math.abs(en.vx) > 0 && Math.sign(en.vx) !== Math.sign(P.x - en.x)) {
      hurt(en.x); // shell running into player
    } else if (!stomping) {
      hurt(en.x);
    }
  }
  // projectiles (hammers / spiky balls / boss spit)
  for (const pr of G.projectiles) {
    pr.t += dt;
    pr.vy -= (pr.kind === 'spikyball' ? 22 : 19) * dt;
    pr.x += pr.vx * dt; pr.y += pr.vy * dt;
    if (!pr.mesh) {
      pr.mesh = buildEnemy({ type: pr.kind === 'spikyball' ? 'spikyball' : 'walker',
        x: pr.x, y: pr.y, dir: 1, phase: 0 });
      if (pr.kind !== 'spikyball') {
        pr.mesh.scale.setScalar(0.55);
        pr.mesh.traverse(o => { if (o.material?.color) o.material = mat(0xffb340, { ramp: 'character', rim: 0.5 }); });
      }
      G.stageGroup.add(pr.mesh);
    }
    pr.mesh.position.set(pr.x, pr.y - 0.4, 0);
    pr.mesh.rotation.z -= dt * 9;
    if (Math.abs(P.x - pr.x) < 0.62 && P.y < pr.y + 0.35 && P.y + playerHeight() > pr.y - 0.35) {
      if (P.starT <= 0) hurt(pr.x);
      pr.t = 99;
    }
    if (pr.y < P.y - 16 || pr.t > 6) {
      pr.dead = true;
      if (pr.mesh) { G.stageGroup.remove(pr.mesh); pr.mesh = null; }
    }
  }
  G.projectiles = G.projectiles.filter(pr => !pr.dead);
}

// ---------- items / pickups / fireballs / parcel / bird ----------
function updateItems(dt) {
  const level = G.level;
  for (const coin of level.coins) {
    if (coin.taken) continue;
    if (coin.pCoin && G.pSwitchT > 0) continue; // currently a block
    const dx = P.x - coin.x, dy = (P.y + 0.6) - coin.y, d2 = dx * dx + dy * dy;
    if (P.magnetT > 0 && d2 < 11) { coin.x += dx * dt * 7; coin.y += dy * dt * 7; }
    if (d2 < 0.85) collectCoin(coin);
  }
  if (G.pSwitchT > 0) for (const pb of level.pBlocks) {
    if (pb.taken) continue;
    const dx = P.x - pb.x, dy = (P.y + 0.6) - pb.y;
    if (dx * dx + dy * dy < 0.9) {
      pb.taken = true; G.coins++; G.score += 100;
      audio.coin(panOf(pb.x)); updateHud();
    }
  }
  for (const gem of level.gems) {
    if (gem.taken) continue;
    const dx = P.x - gem.x, dy = (P.y + 0.6) - gem.y;
    if (dx * dx + dy * dy < 1.1) {
      gem.taken = true; G.gems++;
      audio.gem(panOf(gem.x)); haptic(35);
      G.hitstop = Math.max(G.hitstop, TUNING.hitstopGem);
      addScore(1000, gem.x, gem.y + 0.8, '💎 スターコイン！ +1000');
      burst(gem.x, gem.y, 22, 0x4fe3c1, 3.4, 2.4);
      updateHud();
    }
  }
  // stamp / key / keyhole / rings
  if (level.stamp && !level.stamp.taken) {
    const dx = P.x - level.stamp.x, dy = (P.y + 0.7) - level.stamp.y;
    if (dx * dx + dy * dy < 1.2) {
      level.stamp.taken = true; G.stampGot = true;
      audio.stamp(); voice.play(30);
      popup(level.stamp.x, level.stamp.y + 0.9, '📮 かくしスタンプ！', '#ffd93d');
      addScore(2000, level.stamp.x, level.stamp.y + 1.6);
      burst(level.stamp.x, level.stamp.y, 26, 0xffd93d, 3.6, 2.6);
    }
  }
  if (level.key && !level.key.taken) {
    const dx = P.x - level.key.x, dy = (P.y + 0.7) - level.key.y;
    if (dx * dx + dy * dy < 1.1) {
      level.key.taken = true; P.hasKey = true;
      audio.key(); popup(level.key.x, level.key.y + 0.9, '🔑 かぎゲット！', '#ffd93d');
      updateHud();
    }
  }
  if (level.keyhole && P.hasKey && !G.goalState &&
      Math.abs(P.x - level.keyhole.x) < 0.9 && Math.abs(P.y - level.keyhole.y) < 1.6) {
    P.hasKey = false; G.secretClear = true;
    audio.fanfare(); voice.play(31);
    popup(level.keyhole.x, level.keyhole.y + 2.6, '🔑 ひみつの出口！', '#2ee6a8');
    G.clearTimer = 1.3;
  }
  for (const ring of level.rings) {
    if (ring.taken) continue;
    const dx = P.x - ring.x, dy = (P.y + 0.7) - ring.y;
    if (dx * dx + dy * dy < 1.5) {
      ring.taken = true;
      P.glideStamina = 100;
      P.vy = Math.max(P.vy, 5.2);
      audio.checkpoint(); voice.play(19, { throttleMs: 3000 });
      popup(ring.x, ring.y + 1.0, '🍃 風の輪！', '#7fe8ff');
      burst(ring.x, ring.y, 16, 0x7fe8ff, 3, 1.6);
      updateHud();
    }
  }
  // dynamic items from blocks
  for (const item of G.items) {
    if (item.taken) continue;
    item.t += dt;
    if (item.state === 'rise') {
      item.y += dt * 1.5;
      if (item.t > 0.62) { item.state = 'move'; item.vx = item.dir * 1.9; }
    } else if (item.state === 'fall') {
      item.vy -= 24 * dt; item.y += item.vy * dt;
      const gy = enemyGroundY({ x: item.x, y: item.y + 0.4 });
      if (gy !== null && item.y <= gy + 0.35) { item.y = gy + 0.35; item.state = 'move'; item.vx = 1.6; }
    } else {
      if (item.kind === 'star') {
        item.vy -= 30 * dt; item.y += item.vy * dt;
        const gy = enemyGroundY({ x: item.x, y: item.y + 0.4 });
        if (gy !== null && item.y <= gy + 0.35) { item.y = gy + 0.35; item.vy = 9.5; }
        item.x += item.vx * dt;
      } else if (item.kind === 'shield' || item.kind === 'magnet') {
        item.y += Math.sin(item.t * 3) * dt * 0.5;
      } else {
        item.x += item.vx * dt;
        const gy = enemyGroundY({ x: item.x, y: item.y + 0.4 });
        if (gy !== null) item.y = lerp(item.y, gy + 0.35, dt * 14);
        else { item.vy -= 24 * dt; item.y += item.vy * dt; }
        for (const r of solidsNear(item.x, 2)) {
          if (r.type === 'oneway') continue;
          if (item.x + 0.34 > r.left && item.x - 0.34 < r.right &&
              item.y > r.bottom && item.y < r.top - 0.25)
            item.vx = item.x < (r.left + r.right) / 2 ? -Math.abs(item.vx) : Math.abs(item.vx);
        }
      }
    }
    if (item.y < P.y - 20) { item.taken = true; continue; }
    const dx = P.x - item.x, dy = (P.y + 0.65) - item.y;
    if (item.state !== 'rise' && dx * dx + dy * dy < 1.15) {
      item.taken = true;
      giveItem(item.kind, item.x, item.y);
    }
  }
  G.items = G.items.filter(i => !i.taken);
  // fireballs
  for (const fb of G.fireballs) {
    fb.t += dt;
    fb.vy -= 26 * dt;
    fb.x += fb.vx * dt; fb.y += fb.vy * dt;
    if (!fb.mesh) {
      fb.mesh = new THREE.Group();
      const core = ball(0.24, mat(0xff7a3a,
        { emissive: 0xb02a00, emissiveIntensity: 1.0, ramp: 'character', rim: 0.6 }));
      fb.mesh.add(core); fb.mesh.add(makeGlow(0xff8a4a, 1.3, 0.7));
      G.stageGroup.add(fb.mesh);
    }
    fb.mesh.position.set(fb.x, fb.y, 0);
    if (Math.random() < 0.7) burst(fb.x, fb.y, 1, 0xff8a4a, 0.5, 0.4, 0);
    for (const r of solidsNear(fb.x, 2)) {
      if (fb.x > r.left && fb.x < r.right && fb.y - 0.22 < r.top && fb.y > r.top - 0.5 && fb.vy < 0) {
        fb.y = r.top + 0.22; fb.vy = TUNING.fireballBounce;
      } else if (r.type !== 'oneway' && fb.x + 0.22 > r.left && fb.x - 0.22 < r.right &&
                 fb.y > r.bottom + 0.1 && fb.y < r.top - 0.2) {
        fb.dead = true;
      }
    }
    for (const en of level.enemies) {
      if (!en.alive || en.state === 'collapsed' || en.state === 'carried') continue;
      const [ew, eh] = ENEMY_SIZE[en.type] || [0.42, 0.85];
      if (Math.abs(en.x - fb.x) < ew + 0.25 && fb.y > en.y - 0.2 && fb.y < en.y + eh + 0.2) {
        if (en.type === 'boss') {
          if ((en.invulnT || 0) <= 0) {
            en.hp--; en.invulnT = 0.8;
            if (en.hp <= 0) killEnemy(en, 'fire');
            else popup(en.x, en.y + eh + 0.6, `あと${en.hp}回！`, '#ffb3c7');
          }
        } else if (en.type !== 'crusher' && en.type !== 'ghost') {
          killEnemy(en, 'fire');
        }
        fb.dead = true;
        break;
      }
    }
    if (fb.t > 3.2 || Math.abs(fb.x - P.x) > 13) fb.dead = true;
    if (fb.dead && fb.mesh) {
      burst(fb.x, fb.y, 8, 0xff8a4a, 2, 1.2);
      G.stageGroup.remove(fb.mesh); fb.mesh = null;
    }
  }
  G.fireballs = G.fireballs.filter(f => !f.dead);
  // parcel physics / delivery
  const parcel = level.parcel;
  if (parcel) {
    if (parcel.state === 'carried') {
      parcel.x = P.x + P.facing * 0.55;
      parcel.y = P.y + playerHeight() + 0.1;
    } else if (parcel.state === 'thrown') {
      parcel.vy -= 26 * dt;
      parcel.x += parcel.vx * dt; parcel.y += parcel.vy * dt;
      for (const b of level.blocks) {
        if (!b.broken && Math.abs(b.x - parcel.x) < 0.85 && Math.abs(b.y - parcel.y) < 0.85) {
          if (b.type === 'cracked' || b.type === 'brick') {
            b.broken = true; audio.breakBlock(); shake(0.35);
            burst(b.x, b.y, 16, 0x9a8a7a, 3.4, 2.4);
            addScore(100, b.x, b.y + 1);
          } else if (['gift', 'coin', 'pswitch', 'onoff', 'pow'].includes(b.type) && !b.used) {
            hitBlockFromBelow(b);
          }
          parcel.vx *= -0.35; parcel.vy = 3;
        }
      }
      const gy = enemyGroundY({ x: parcel.x, y: parcel.y + 0.4 });
      if (gy !== null && parcel.y <= gy) {
        parcel.y = gy; parcel.state = 'idle'; parcel.vx = 0; parcel.vy = 0;
        burst(parcel.x, parcel.y + 0.2, 6, 0xd9a86c, 1.6, 0.8);
      }
      if (parcel.y < P.y - 18) { // lost parcel returns to start spot
        parcel.state = 'idle'; parcel.x = G.checkpoint.x + 1.5; parcel.y = G.checkpoint.y;
        toast('📦 荷物が戻ってきた');
      }
    }
    if (level.mailbox && !level.mailbox.delivered &&
        (parcel.state === 'carried' || parcel.state === 'thrown' || parcel.state === 'idle') &&
        Math.abs(parcel.x - level.mailbox.x) < 1.15 &&
        Math.abs(parcel.y - level.mailbox.y) < 2.0) {
      level.mailbox.delivered = true; G.parcelDelivered = true;
      save.stats.parcels++; checkAchievements();
      parcel.state = 'delivered';
      if (P.carryKind === 'parcel') { P.carry = null; P.carryKind = null; }
      audio.fanfare(); voice.play(32);
      popup(level.mailbox.x, level.mailbox.y + 2.6, '📮 配達完了！ +2000', '#2ee6a8');
      G.score += 2000;
      burst(level.mailbox.x, level.mailbox.y + 1.6, 30, 0x2ee6a8, 3.6, 3);
      updateHud();
    }
  }
  // companion bird: follows, hints hidden blocks, fetches coins
  const bird = G.bird;
  bird.t += dt;
  const hiddenNear = level.blocks.find(b => b.type === 'hidden' && !b.revealed &&
    Math.abs(b.x - P.x) < 5.5);
  let tx = P.x - P.facing * 1.7, ty = P.y + 2.5 + Math.sin(bird.t * 3.2) * 0.3;
  if (hiddenNear) {
    tx = hiddenNear.x + Math.cos(bird.t * 4.5) * 0.85;
    ty = hiddenNear.y + 0.9 + Math.sin(bird.t * 4.5) * 0.4;
    if (!bird.hinted || bird.hinted !== hiddenNear) {
      bird.hinted = hiddenNear; voice.play(49, { throttleMs: 8000 });
      popup(hiddenNear.x, hiddenNear.y + 1.6, '🐦 なにかあるよ！', '#9fe8ff');
    }
  }
  bird.x = lerp(bird.x, tx, dt * 3.4);
  bird.y = lerp(bird.y, ty, dt * 3.4);
  bird.fetchT -= dt;
  if (bird.fetchT <= 0) {
    bird.fetchT = 2.8;
    const coin = level.coins.find(c => !c.taken && !c.pCoin &&
      Math.abs(c.x - P.x) > 1.2 && Math.abs(c.x - P.x) < 4.2 &&
      Math.abs(c.y - (P.y + 0.6)) < 2.6);
    if (coin && Math.random() < 0.65) {
      bird.x = coin.x; bird.y = coin.y;
      collectCoin(coin);
      voice.play(49, { throttleMs: 9000 });
    }
  }
}

// ---------- clear / game over / ending ----------
const fmtTime = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`;
function showClear() {
  const level = G.level;
  bgm.setHurry(false);
  bgm.jingle('clear');
  G.victoryT = 2.2;
  confetti(P.x, P.y + 2.2, 46);
  setTimeout(() => confetti(P.x + 2, P.y + 3, 34), 420);
  // editor test play clear -> back to editor
  if (level.mode === 'editor') {
    toast(`🛠 「${level.name}」クリア！ 工房に戻るよ`, 3000);
    audio.fanfare(); voice.play(43);
    setTimeout(() => { loadTitleBackdrop(); setState('editor'); }, 1400);
    setState('clear');
    $('clear-title').textContent = '🛠 テストクリア！';
    $('clear-rank').textContent = '';
    $('clear-stars').innerHTML = '';
    $('clear-stats').innerHTML = `⏱ ${fmtTime(G.time)}　🪙 ${G.coins}/${level.coins.length}`;
    $('btn-next').classList.add('hidden');
    return;
  }
  const rankRes = calcRank({ time: G.time, parTime: level.parTime,
    coins: G.coins, totalCoins: Math.max(1, level.coins.length),
    gems: G.gems, damage: G.damage, stamp: G.stampGot,
    parcel: G.parcelDelivered });
  G.lastRank = rankRes.rank;
  let stars = 0;
  const timeBonus = G.modeTA ? 0 : Math.max(0, Math.floor(G.timeLeft)) * 10;
  const coinBonus = G.coins * 100;
  const raceBonus = G.raceResult === 'win' ? 3000 : 0;
  const total = G.score + timeBonus + coinBonus + raceBonus;
  const key = `${level.world}-${level.stage}`;
  let taLine = '';
  if (G.modeTA && level.mode === 'stage') {
    stars = recordClear(save, level, { coins: G.coins, gems: G.gems,
      time: G.time, damage: G.damage, stamp: G.stampGot,
      secret: G.secretClear, rank: rankRes.rank });
    const prevBest = save.taBest[key];
    const medal = medalFor(G.time, level.parTime);
    if (!prevBest || G.time < prevBest) {
      save.taBest[key] = G.time;
      save.ghosts[key] = encodeGhost(G.taRecord);
      taLine = `⏱ 自己ベスト更新！ ${fmtTime(G.time)}（ゴースト保存）`;
    } else taLine = `⏱ ${fmtTime(G.time)}（ベスト ${fmtTime(prevBest)}）`;
    if (medal) {
      taLine += `　${medal === 'gold' ? '🥇' : medal === 'silver' ? '🥈' : '🥉'}`;
      if (medal === 'gold') save.stats.taGolds++;
    }
  } else if (level.mode === 'stage') {
    stars = recordClear(save, level, { coins: G.coins, gems: G.gems, time: G.time,
      damage: G.damage, stamp: G.stampGot, secret: G.secretClear,
      rank: rankRes.rank });
  } else if (level.mode === 'daily') {
    stars = 1 + (G.gems >= 2 || G.coins / Math.max(1, level.coins.length) >= 0.7 ? 1 : 0)
      + (G.time <= level.parTime || G.damage === 0 ? 1 : 0);
    save.daily[level.dailyKey] = { stars, time: G.time, rank: rankRes.rank };
    save.totalCoins += G.coins;
    save.stats.dailyClears++;
  }
  if (rankRes.rank === 'S') save.stats.sRanks++;
  if (G.damage === 0) save.stats.noDamageClears++;
  if (G.time <= level.parTime * 0.7) save.stats.fastClears++;
  persist();
  checkAchievements();
  const isEnding = level.mode === 'stage' && level.world === 6 && level.stage === 8
    && !G.bossRush;
  if (isEnding) { showEnding(total); return; }
  // boss rush progression
  if (G.bossRush) {
    G.bossRush.time += G.time;
    const last = G.bossRush.idx >= G.bossRush.worlds.length - 1;
    if (last) {
      const prev = save.bossRushBest;
      if (!prev || G.bossRush.time < prev) save.bossRushBest = G.bossRush.time;
      save.stats.bossRushClears++; persist(); checkAchievements();
      $('clear-title').textContent = '👑 ボスラッシュ制覇！';
      $('clear-rank').textContent = rankRes.rank;
      $('clear-rank').className = `rank-${rankRes.rank}`;
      $('clear-stars').innerHTML = '👑'.repeat(G.bossRush.worlds.length);
      $('clear-stats').innerHTML =
        `⏱ 合計 ${fmtTime(G.bossRush.time)}（ベスト ${fmtTime(save.bossRushBest)}）<br>` +
        `🏆 スコア ${total.toLocaleString()}`;
      $('btn-next').classList.add('hidden');
      G.bossRush = null;
      setState('clear');
      return;
    }
    $('clear-title').textContent =
      `👑 ボス撃破！ 次は ${G.bossRush.idx + 2}/${G.bossRush.worlds.length}`;
    $('clear-rank').textContent = rankRes.rank;
    $('clear-rank').className = `rank-${rankRes.rank}`;
    $('clear-stars').innerHTML = '';
    $('clear-stats').innerHTML =
      `⏱ ${fmtTime(G.time)}　合計 ${fmtTime(G.bossRush.time)}<br>🧢 残機 ${save.lives}`;
    $('btn-next').classList.remove('hidden');
    $('btn-next').textContent = '▶ つぎのボスへ';
    setState('clear');
    return;
  }
  $('btn-next').textContent = '▶ つぎのステージ';
  $('clear-title').textContent = G.modeTA ? '⏱ タイムアタック完走！'
    : G.secretClear ? '🔑 ひみつの出口クリア！'
    : level.isBoss ? '🎉 ボス撃破！ワールドクリア！' : '🎉 コースクリア！';
  if (level.isBoss) voice.play(44);
  $('clear-rank').textContent = rankRes.rank;
  $('clear-rank').className = `rank-${rankRes.rank}`;
  $('clear-stars').innerHTML = [1, 2, 3]
    .map(i => `<span class="${i <= stars ? '' : 'off'}">★</span>`).join('');
  const rec = save.stages[key];
  const lines = [
    `ランク <b>${rankRes.rank}</b>（${rankRes.score}点）　⏱ ${fmtTime(G.time)}（目標 ${fmtTime(level.parTime)}）`,
    `🪙 コイン ${G.coins}/${level.coins.length}　💎 ${G.gems}/3` +
      (G.stampGot ? '　📮 スタンプ！' : '') + (G.parcelDelivered ? '　📦 配達済' : ''),
    `💥 ダメージ ${G.damage}回　🔥 最大コンボ ${G.bestComboRun}`,
    `スコア <span id="tally-score">0</span>`,
    `<small>タイムボーナス +${timeBonus} ／ コインボーナス +${coinBonus}` +
      (raceBonus ? ` ／ ${RIVAL.name}に勝利 +${raceBonus}` : '') + '</small>',
  ];
  if (taLine) lines.push(taLine);
  if (G.raceResult === 'win') lines.push(`🏁 ${RIVAL.name}「${RIVAL.lines.lose[1] || RIVAL.lines.lose[0]}」`);
  else if (G.raceResult === 'lose') lines.push(`🏁 ${RIVAL.name}に先を越された…`);
  if (rec?.bestTime) lines.push(`ベストタイム ${fmtTime(rec.bestTime)}`);
  $('clear-stats').innerHTML = lines.join('<br>');
  let shown = 0;
  const tallyEl = $('tally-score');
  const step = Math.max(10, Math.ceil(total / 45));
  const iv = setInterval(() => {
    shown = Math.min(total, shown + step);
    if (tallyEl) tallyEl.textContent = shown.toLocaleString();
    if (shown >= total) clearInterval(iv);
  }, 30);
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
  const dist = Math.floor(P.x);
  const isBest = dist > save.endlessBest;
  save.endlessBest = Math.max(save.endlessBest, dist);
  save.totalCoins += G.coins; persist();
  $('clear-title').textContent = '♾ エンドレス終了！';
  $('clear-stars').innerHTML = '';
  $('clear-stats').innerHTML =
    `📏 きょり ${dist}m ${isBest ? '（自己ベスト更新！）' : `（ベスト ${save.endlessBest}m）`}<br>` +
    `🪙 コイン ${G.coins}　⏱ ${fmtTime(G.time)}　🏆 ${G.score}`;
  $('btn-next').classList.add('hidden');
  audio.goal(); setState('clear');
}
function showGameOver() {
  bgm.stop(); bgm.jingle('gameover');
  audio.gameOver(); voice.play(38);
  const cleared = Object.values(save.stages).filter(s => s.cleared).length;
  $('gameover-stats').textContent =
    `クリア ${cleared}/48　🪙 ${save.totalCoins}　📮 スタンプ ${Object.keys(save.stamps).length}/48`;
  setState('gameover');
}
function showEnding(total) {
  save.ending = true; persist();
  bgm.play('ending', () => audio.startMusic(WORLDS[5], 'castle'));
  audio.fanfare(); voice.play(45);
  setTimeout(() => voice.play(46), 2600);
  const stars = Object.values(save.stages).reduce((n, s) => n + (s.stars || 0), 0);
  const cleared = Object.values(save.stages).filter(s => s.cleared).length;
  $('ending-roll').innerHTML =
    '魔王に盗まれた手紙とスタンプを取り戻し、<br>空島じゅうに配達が完了した！<br><br>' +
    `クリア ${cleared}/48　★ ${stars}/144<br>` +
    `📮 スタンプ ${Object.keys(save.stamps).length}/48　🪙 ${save.totalCoins}<br>` +
    `🏆 最終スコア ${total.toLocaleString()}<br><br>` +
    '🎁 ごほうび：にじいろマフラー解禁！<br>' +
    '<small>スタッフ：マルオ配達便（プログラム生成のオリジナル作品）</small>';
  setState('ending');
  for (let i = 0; i < 6; i++)
    setTimeout(() => burst(P.x + (Math.random() - 0.5) * 8, P.y + 4 + Math.random() * 3,
      30, [0xff8fa3, 0xffd93d, 0x2ee6a8, 0x7fe8ff][i % 4], 4.6, 2.4, -4), i * 350);
}

// ---------- HUD ----------
function updateHud() {
  $('score-count').textContent = G.score.toLocaleString();
  $('lives-count').textContent = Math.max(0, save.lives);
  $('lives-line').firstChild.textContent =
    G.activeChar === 'marumi' ? 'マルミ × ' : 'マルオ × ';
  $('coin-count').textContent = `🪙×${String(save.coinBank).padStart(2, '0')}`;
  $('gem-count').textContent = '💎 ' + [0, 1, 2].map(i => i < G.gems ? '●' : '○').join('');
  const rb = $('reserve-box');
  rb.textContent = G.reserve ? ITEMS[G.reserve].icon : '🎁';
  rb.classList.toggle('full', !!G.reserve);
  const badges = [];
  if (P.tier === TIER.BIG) badges.push('🍒でか');
  if (P.tier === TIER.FIRE) badges.push('🔥ほのお');
  if (P.tier === TIER.CAPE) badges.push('🧣かぜ');
  if (P.starT > 0) badges.push(`🌟むてき${Math.ceil(P.starT)}`);
  if (P.shield) badges.push('🫧バリア');
  if (P.magnetT > 0) badges.push('🧲磁石');
  if (P.hasKey) badges.push('🔑かぎ');
  if (P.carryKind === 'parcel') badges.push('📦配達中');
  const badge = $('powerup-badge');
  badge.textContent = badges.join(' ');
  badge.classList.toggle('hidden', !badges.length || G.state !== 'playing');
}
function updateTimerHud() {
  const el = $('timer');
  if (G.modeTA) el.textContent = `⏱ ${fmtTime(G.time)}`;
  else if (G.level?.mode === 'endless') el.textContent = `${Math.floor(P.x)}m`;
  else {
    el.textContent = `⏱ ${Math.max(0, Math.ceil(G.timeLeft))}`;
    el.classList.toggle('hurry', G.timeLeft <= 60 && G.state === 'playing');
  }
  const sw = $('stamina-wrap');
  const showStamina = P.gliding || P.glideStamina < 60;
  sw.classList.toggle('hidden', !showStamina);
  if (showStamina) $('stamina-bar').style.width = `${P.glideStamina}%`;
  if ((P.magnetT > 0 || P.starT > 0) && Math.floor(G.time * 2) !== updateTimerHud._b) {
    updateTimerHud._b = Math.floor(G.time * 2); updateHud();
  }
  $('score-count').textContent = G.score.toLocaleString();
}

// ---------- screens / state machine ----------
const SCREENS = ['title', 'select', 'pause', 'clear', 'settings', 'howto', 'credits',
  'collection', 'intro', 'gameover', 'ending', 'editor'];
function showScreen(name) {
  for (const s of SCREENS) $(`screen-${s}`).classList.toggle('hidden', s !== name);
}
function setState(state) {
  G.state = state;
  const inGame = ['playing', 'paused', 'clear', 'intro'].includes(state);
  $('hud').classList.toggle('hidden', !inGame);
  $('controls').classList.toggle('hidden', state !== 'playing');
  if (state !== 'playing') $('powerup-badge').classList.add('hidden');
  if (state === 'title') { showScreen('title'); refreshTitleStats(); G.titleIdleT = 0; }
  else if (state === 'select') { showScreen('select'); buildMap(); }
  else if (state === 'paused') showScreen('pause');
  else if (state === 'clear') showScreen('clear');
  else if (state === 'collection') { showScreen('collection'); buildCollection(); }
  else if (state === 'editor') { showScreen('editor'); buildEditorUI(); }
  else if (state === 'intro') showScreen('intro');
  else if (state === 'gameover') showScreen('gameover');
  else if (state === 'ending') showScreen('ending');
  else showScreen(null);
  if (state !== 'playing' && window.__clearAllInput) window.__clearAllInput();
}
function refreshTitleStats() {
  const stars = Object.values(save.stages).reduce((n, s) => n + (s.stars || 0), 0);
  const cleared = Object.values(save.stages).filter(s => s.cleared).length;
  $('title-stats').textContent =
    `クリア ${cleared}/48　★ ${stars}/144　📮 ${Object.keys(save.stamps).length}/48　🪙 ${save.totalCoins}` +
    (save.endlessBest ? `　♾ ${save.endlessBest}m` : '') +
    `　🏆 ${Object.keys(save.achievements || {}).length}/${ACHIEVEMENTS.length}`;
  $('btn-continue').textContent = save.unlocked > 1
    ? `つづきから ${Math.floor((save.unlocked - 1) / 8) + 1}-${(save.unlocked - 1) % 8 + 1}`
    : 'つづきから';
}

// ---------- world map (SMB3/SMW grammar, original art) ----------
const MAP_NODES = [ // winding path positions (% of map)
  [12, 78], [30, 62], [18, 42], [38, 30], [56, 44], [70, 26], [84, 44], [88, 16],
];
const MAP_DECO = {
  1: ['🌳', '🌷', '☁️', '🏠'], 2: ['🌵', '🌇', '☁️', '⛰️'], 3: ['⛄', '🌲', '❄️', '☁️'],
  4: ['⛵', '🌴', '🐚', '☁️'], 5: ['🏭', '⚙️', '☁️', '🔩'], 6: ['⭐', '🌙', '☁️', '🔭'],
};
let selectWorld = 1;
function buildMap() {
  selectWorld = G.mapWorld;
  const tabs = $('world-tabs'); tabs.innerHTML = '';
  WORLDS.forEach(w => {
    const b = document.createElement('button');
    b.textContent = w.id; b.setAttribute('role', 'tab');
    const a = atmoOf(w.id);
    b.style.background = `linear-gradient(160deg,#${new THREE.Color(a.mid).getHexString()},#${new THREE.Color(a.top).getHexString()})`;
    b.className = w.id === selectWorld ? 'sel' : '';
    const worldLocked = (w.id - 1) * 8 + 1 > save.unlocked;
    if (worldLocked) b.style.opacity = '0.45';
    b.onclick = () => {
      audio.unlock();
      if (worldLocked) { toast('前のワールドをクリアすると開くよ'); return; }
      if (w.id !== selectWorld) travelToWorld(w.id);
    };
    tabs.appendChild(b);
  });
  const w = WORLDS[selectWorld - 1];
  $('map-title').textContent = `ワールド${w.id}`;
  $('world-info').innerHTML = `「${w.name}」<br><small>${w.feature}</small>`;
  $('map-hud').textContent =
    `🧢 マルオ × ${save.lives}　🪙×${String(save.coinBank).padStart(2, '0')}　📮 ${Object.keys(save.stamps).length}/48`;
  const map = $('world-map');
  map.innerHTML = '';
  const a = atmoOf(w.id);
  map.style.background = `linear-gradient(180deg,#${new THREE.Color(a.mid).getHexString()},#${new THREE.Color(a.horizon).getHexString()} 55%,#${new THREE.Color(a.top).getHexString()})`;
  // winding path (SVG) + secret alternate path
  const pts = MAP_NODES.map(([px, py]) => `${px},${py}`).join(' ');
  const secretFound = [3, 5, 6].some(s => save.secretExits[`${w.id}-${s}`]);
  map.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none">
    <polyline points="${pts}" fill="none" stroke="#fff8ea" stroke-width="3.2"
      stroke-linecap="round" stroke-linejoin="round" opacity="0.95"/>
    <polyline points="${pts}" fill="none" stroke="#2e2440" stroke-width="1.1"
      stroke-dasharray="2.4 2" stroke-linecap="round"/>
    ${secretFound ? `<path d="M ${MAP_NODES[2][0]} ${MAP_NODES[2][1]} Q 60 12 ${MAP_NODES[6][0]} ${MAP_NODES[6][1]}"
      fill="none" stroke="#2ee6a8" stroke-width="1.6" stroke-dasharray="2 1.6"/>` : ''}
  </svg>`;
  for (let i = 0; i < 7; i++) {
    const deco = document.createElement('span');
    deco.className = 'map-deco';
    deco.textContent = MAP_DECO[w.id][i % 4];
    deco.style.left = `${6 + (i * 37) % 86}%`;
    deco.style.top = `${8 + (i * 29) % 80}%`;
    map.appendChild(deco);
  }
  for (let s = 1; s <= STAGES_PER_WORLD; s++) {
    const idx = (w.id - 1) * STAGES_PER_WORLD + s;
    const rec = save.stages[`${w.id}-${s}`];
    const locked = idx > save.unlocked;
    const b = document.createElement('button');
    b.className = 'map-node' + (s === 8 ? ' castle' : '') +
      (rec?.cleared ? ' cleared' : '') + (locked ? ' locked' : '') +
      (save.secretExits[`${w.id}-${s}`] ? ' secret-path' : '');
    b.style.left = `${MAP_NODES[s - 1][0]}%`;
    b.style.top = `${MAP_NODES[s - 1][1]}%`;
    b.innerHTML = locked ? '🔒'
      : `${s === 8 ? '🏰' : s}<span class="stars">${'★'.repeat(rec?.stars || 0)}${rec?.stamp ? '📮' : ''}</span>` +
        (rec?.rank ? `<span class="rank">${rec.rank}</span>` : '');
    b.setAttribute('aria-label', `ステージ ${w.id}-${s}`);
    b.onclick = () => selectMapNode(w.id, s, locked);
    map.appendChild(b);
  }
  const token = document.createElement('div');
  token.id = 'map-token'; token.textContent = '🧢';
  const cur = clamp(G.mapStage, 1, 8);
  token.style.left = `${MAP_NODES[cur - 1][0]}%`;
  token.style.top = `${MAP_NODES[cur - 1][1]}%`;
  map.appendChild(token);
  updateMapPlate();
  // list view (accessible alternative)
  const grid = $('stage-grid');
  grid.classList.toggle('hidden', !G.listView);
  map.classList.toggle('hidden', G.listView);
  grid.innerHTML = '';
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
    b.onclick = () => selectMapNode(w.id, s, locked);
    grid.appendChild(b);
  }
}
function updateMapPlate() {
  const w = G.mapWorld, s = G.mapStage;
  const arch = ARCHETYPES[(w - 1) * 8 + s - 1];
  const rec = save.stages[`${w}-${s}`];
  const wx = WEATHERS[assignWeather(w, s, arch.kind)];
  const taBest = save.taBest[`${w}-${s}`];
  $('map-plate').textContent =
    `${w}-${s} ${arch.name} ${wx ? wx.icon : ''}${rec?.cleared ? `　★${rec.stars}` : ''}` +
    `${rec?.rank ? ` ランク${rec.rank}` : ''}${rec?.stamp ? '　📮' : ''}` +
    (G.mapTA ? (rec?.cleared
      ? `　⏱ TA${taBest ? ` ベスト${fmtTime(taBest)}` : ''} ▶ スタート`
      : '　⏱ TAはクリア後に解放')
    : '　▶ タップでスタート');
  $('btn-mode-normal').classList.toggle('sel', !G.mapTA);
  $('btn-mode-ta').classList.toggle('sel', G.mapTA);
}
function selectMapNode(w, s, locked) {
  audio.unlock();
  if (locked) { toast('前のステージをクリアすると開くよ'); return; }
  audio.ui(); voice.play(5, { throttleMs: 2000 });
  const token = $('map-token');
  G.mapWorld = w; G.mapStage = s;
  if (token && !G.listView) {
    token.style.left = `${MAP_NODES[s - 1][0]}%`;
    token.style.top = `${MAP_NODES[s - 1][1]}%`;
  }
  updateMapPlate();
  if (G.mapTA && !save.stages[`${w}-${s}`]?.cleared) {
    toast('⏱ タイムアタックはクリアしたステージで遊べるよ'); return;
  }
  setTimeout(() => startStage(w, s, G.mapTA ? { ta: true } : {}),
    G.listView ? 60 : 620);
}
function travelToWorld(w) {
  // airship-style travel: token flies across, then map rebuilds
  voice.play(8);
  audio.warp();
  const map = $('world-map');
  const ship = document.createElement('div');
  ship.textContent = '🎈🧢';
  ship.style.cssText = 'position:absolute;z-index:5;font-size:38px;left:-12%;top:16%;' +
    'transition:left .85s ease-in-out, top .85s ease-in-out;pointer-events:none;';
  map.appendChild(ship);
  requestAnimationFrame(() => { ship.style.left = '86%'; ship.style.top = '6%'; });
  setTimeout(() => {
    G.mapWorld = w;
    G.mapStage = clamp(save.unlocked - (w - 1) * 8, 1, 8);
    buildMap();
    playSceneMusic('map', null);
  }, 880);
}

// ---------- collection (stamps + scarf colours) ----------
function buildCollection() {
  const stampCount = Object.keys(save.stamps).length;
  const achCount = Object.keys(save.achievements || {}).length;
  const partnerCount = Object.keys(save.partnerStars || {}).length;
  let html = `<p><b>📮 かくしスタンプ ${stampCount}/48</b>　<b>★ マルミスター ${partnerCount}/96</b></p>`;
  html += '<div class="stamp-grid">';
  for (let w = 1; w <= 6; w++) for (let s = 1; s <= 8; s++)
    html += `<span class="${save.stamps[`${w}-${s}`] ? 'got' : ''}" title="${w}-${s}">${save.stamps[`${w}-${s}`] ? '📮' : '・'}</span>`;
  html += '</div><p><b>🧣 マフラーの色</b>（スタンプで解禁）</p><div class="scarf-row">';
  SCARF_COLORS.forEach((c, i) => {
    const unlocked = stampCount >= c.need || (i === 5 && save.ending);
    html += `<button class="scarf-chip ${save.scarf === i ? 'sel' : ''} ${unlocked ? '' : 'locked'}"
      data-scarf="${i}" ${unlocked ? '' : 'disabled'}
      style="background:#${c.hex.toString(16).padStart(6, '0')}">${unlocked ? c.name : `🔒 ${c.need}個`}</button>`;
  });
  html += '</div><p><b>👕 衣装</b>（実績・ランク等で解禁）</p><div class="costume-row">';
  COSTUMES.forEach((c, i) => {
    let unlocked = false;
    try { unlocked = !!c.unlock(save, save.stats); } catch {}
    html += `<button class="costume-chip ${save.costume === i ? 'sel' : ''} ${unlocked ? '' : 'locked'}"
      data-costume="${i}" ${unlocked ? '' : 'disabled'}
      style="background:linear-gradient(135deg,#${c.suit.toString(16).padStart(6, '0')} 55%,#${c.cap.toString(16).padStart(6, '0')} 55%)">
      ${unlocked ? c.name : `🔒 ${c.name}`}<br><small>${c.need}</small></button>`;
  });
  html += `</div><p><b>🏆 実績 ${achCount}/${ACHIEVEMENTS.length}</b></p><div class="ach-grid">`;
  for (const a of ACHIEVEMENTS) {
    const got = !!save.achievements?.[a.id];
    html += `<div class="ach ${got ? 'got' : 'locked'}"><b>${got ? a.icon : '🔒'} ${a.name}</b><br>${a.desc}</div>`;
  }
  html += '</div><p><b>📖 図鑑</b></p><div class="zukan-grid">';
  const zukan = [
    ['🟣', 'あるき'], ['🐢', '甲羅'], ['🪽', 'はね甲羅'], ['🌱', '土管草'],
    ['🦔', 'トゲ'], ['👻', 'ゆうれい'], ['💀', 'ほね'], ['🐟', 'さかな'],
    ['☁️', '雲なげ'], ['👑', 'ボス'], ['🍒', 'ベリー'], ['🔥', 'ほのお'],
    ['🧣', 'マント'], ['🌟', 'ひかり'], ['📦', '荷物'], ['🏁', '旗'],
  ];
  for (const [icon, name] of zukan)
    html += `<div class="zukan"><span>${icon}</span>${name}</div>`;
  html += '</div>';
  $('collection-body').innerHTML = html;
  $('collection-body').querySelectorAll('[data-scarf]').forEach(b => {
    b.onclick = () => {
      save.scarf = Number(b.dataset.scarf); persist();
      applyScarfColor(); audio.ui(); buildCollection();
    };
  });
  $('collection-body').querySelectorAll('[data-costume]').forEach(b => {
    b.onclick = () => {
      save.costume = Number(b.dataset.costume); persist();
      audio.ui(); toast(`👕 ${COSTUMES[save.costume].name}に着替えた！`);
      buildCollection();
    };
  });
}
function applyScarfColor() {
  const c = SCARF_COLORS[save.scarf] || SCARF_COLORS[0];
  const costume = COSTUMES[save.costume];
  if (costume && save.costume > 0 && costume.scarf) {
    playerMesh.scarfM.color.set(costume.scarf);
    playerMesh.scarfSegs.forEach(seg => seg.material.color.set(costume.scarf));
    return;
  }
  playerMesh.scarfM.color.set(c.hex);
  playerMesh.scarfSegs.forEach((seg, i) => {
    if (save.scarf === 5) seg.material.color.setHSL(i / 6, 0.85, 0.62);
    else if (i % 2 === 0) seg.material.color.set(c.hex);
  });
}

// ---------- companion bird + movie villain meshes ----------
function buildBird() {
  const g = new THREE.Group();
  const body = ball(0.2, mat(0x4fb3d9, { ramp: 'character', rim: 0.55 }), 1.1, 0.95, 0.95);
  g.add(body); addOutline(body, 1.09);
  const belly = ball(0.14, mat(0xfff3e0, { ramp: 'character', rim: 0.4 }), 0.9, 0.9, 0.6);
  belly.position.set(0.08, -0.05, 0.12); g.add(belly);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 8),
    mat(0xffb340, { ramp: 'character', rim: 0.5 }));
  beak.rotation.z = -Math.PI / 2; beak.position.set(0.28, 0.03, 0.02); g.add(beak);
  for (const sd of [-1, 1]) {
    const eye = ball(0.04, mat(0x2b2b3a, { ramp: 'character' }));
    eye.position.set(0.16, 0.08, sd * 0.11); g.add(eye);
  }
  g.userData.wings = [];
  for (const sd of [-1, 1]) {
    const wp = new THREE.Group(); wp.position.set(-0.05, 0.1, sd * 0.16);
    const wing = ball(0.2, mat(0x2e9cca, { ramp: 'character', rim: 0.5 }), 1.3, 0.25, 0.8);
    wing.position.z = sd * 0.18; wp.add(wing); g.add(wp); g.userData.wings.push(wp);
  }
  const tail = ball(0.13, mat(0x2e9cca, { ramp: 'character', rim: 0.45 }), 1.4, 0.4, 0.8);
  tail.position.set(-0.26, 0.02, 0); g.add(tail);
  scene.add(g);
  return g;
}
const birdMesh = buildBird();
let villainMesh = null;
function ensureVillain() {
  if (villainMesh) return villainMesh;
  villainMesh = buildEnemy({ type: 'boss', x: 0, y: 0, dir: -1, phase: 0 });
  villainMesh.visible = false;
  scene.add(villainMesh);
  return villainMesh;
}

// ---------- opening movie (in-engine, skippable, ~16s) ----------
const MOVIE_CARDS = [
  { t: 0, text: 'そらしま配達便の朝。マルオに一通の手紙が届いた。' },
  { t: 3.6, text: '「たいへん！ 魔王が空島じゅうのスタンプと手紙を盗んでいった！」' },
  { t: 7.4, text: '盗まれた配達物を取り戻すため、マルオは旅立つ——' },
  { t: 11.2, text: '6つのワールド、48のステージ。旗のてっぺんを目指せ！' },
];
function startMovie(after, opts = {}) {
  ensureVillain();
  loadTitleBackdrop();
  G.movie = { t: 0, after, card: -1, rival: !!opts.rival,
    cards: opts.cards
      ? opts.cards.map((text, i) => ({ t: i * 3.4, text }))
      : MOVIE_CARDS,
    dur: opts.cards ? opts.cards.length * 3.4 + 0.6 : 15.5 };
  setState('movie');
  showScreen(null);
  $('letterbox-top').classList.remove('hidden');
  $('letterbox-bottom').classList.remove('hidden');
  $('movie-text').classList.remove('hidden');
  $('movie-skip').classList.remove('hidden');
  audio.unlock(); audio.sting();
  playSceneMusic('title', null);
  villainMesh.visible = false;
  rivalMesh.group.visible = !!opts.rival;
}
function endMovie() {
  if (!G.movie) return;
  const after = G.movie.after;
  G.movie = null;
  $('letterbox-top').classList.add('hidden');
  $('letterbox-bottom').classList.add('hidden');
  $('movie-text').classList.add('hidden');
  $('movie-skip').classList.add('hidden');
  if (villainMesh) villainMesh.visible = false;
  rivalMesh.group.visible = false;
  save.seenIntro = true; persist();
  after?.();
}
function updateMovie(dt, tNow) {
  const m = G.movie;
  if (!m) return;
  m.t += dt;
  const t = m.t;
  let card = -1;
  m.cards.forEach((c, i) => { if (t >= c.t) card = i; });
  if (card !== m.card && card >= 0) {
    m.card = card;
    $('movie-text').textContent = m.cards[card].text;
  }
  if (m.rival) { // rival courier races alongside the hero
    const groundY2 = G.level.platforms[0].y;
    P.facing = 1; P.x = 2 + t * 2.6;
    const plat2 = G.level.platforms.find(p => P.x > p.x && P.x < p.x + p.w);
    P.y = plat2 ? plat2.y + Math.abs(Math.sin(t * 9)) * 0.14 : groundY2;
    P.vx = 5; P.runPhase += dt * 11;
    G.camX = P.x + 3.4; G.camY = P.y + 2.6;
    animateSidekick(rivalMesh,
      { x: P.x + 2.3 + Math.sin(t * 0.9) * 0.8, y: P.y, vx: 5, vy: 0,
        facing: 1, grounded: true, runPhase: t * 11, blinkT: 2 },
      Math.max(dt, 0.001), tNow);
    rivalMesh.group.position.z = -0.5;
    if (Math.random() < 0.35) burst(P.x - 0.3, P.y + 0.08, 1, 0xffffff, 0.8, 0.4);
    playerMesh.group.position.set(P.x, P.y, 0);
    G.bird.x = P.x - 1.6; G.bird.y = P.y + 2.4 + Math.sin(tNow * 3.4) * 0.3;
    if (t > m.dur) endMovie();
    return;
  }
  // camera pans across islands; hero walks, villain steals & flees
  G.camX = lerp(2, 26, clamp(t / 15, 0, 1));
  G.camY = 2.4 + Math.sin(t * 0.5) * 0.7;
  const groundY = G.level.platforms[0].y;
  if (t < 3.6) { // hero receives letter, idle bounce
    P.x = 1.5; P.y = groundY + Math.abs(Math.sin(t * 3)) * 0.12; P.facing = 1;
    P.runPhase += dt * 2;
  } else if (t < 7.4) { // villain swoops in, grabs stamps, flees
    P.x = 3.2; P.y = groundY; P.facing = 1;
    villainMesh.visible = true;
    const vt = (t - 3.6) / 3.8;
    villainMesh.position.set(lerp(14, 4.6, Math.min(1, vt * 2.2)) +
      (vt > 0.55 ? (vt - 0.55) * 26 : 0),
      groundY + 2.6 - Math.sin(Math.min(1, vt * 2) * Math.PI) * 1.4 + (vt > 0.55 ? (vt - 0.55) * 6 : 0), 0);
    villainMesh.rotation.y = vt > 0.55 ? -0.4 : Math.PI + 0.4;
    if (Math.random() < 0.3)
      burst(villainMesh.position.x, villainMesh.position.y + 1.4, 2, 0xffd93d, 1.6, 1);
  } else { // hero sets off running right
    villainMesh.visible = false;
    P.facing = 1;
    P.x = 3.2 + (t - 7.4) * 3.1;
    const plat = G.level.platforms.find(p => P.x > p.x && P.x < p.x + p.w);
    P.y = plat ? plat.y + Math.abs(Math.sin(t * 9)) * 0.16 : groundY;
    P.vx = 5.4; P.runPhase += dt * 11;
    if (Math.random() < 0.4) burst(P.x - 0.3, P.y + 0.08, 1, 0xffffff, 0.8, 0.4);
  }
  playerMesh.group.position.set(P.x, P.y, 0);
  G.bird.x = P.x - 1.6; G.bird.y = P.y + 2.4 + Math.sin(tNow * 3.4) * 0.3;
  if (t > m.dur) endMovie();
}

// ---------- attract / demo mode ----------
function startAttract() {
  G.attract = true; G.attractT = 0;
  startLevel(generateLevel({ world: 1, stage: 1 }));
  toast('🎬 デモプレイ中（タップでタイトルへ）');
}
function stopAttract() {
  G.attract = false;
  input.left = input.right = input.jump = input.run = false;
  audio.stopMusic(); bgm.stop();
  loadTitleBackdrop();
  setState('title');
  playSceneMusic('title', null);
  voice.play(50, { throttleMs: 20000 });
}

// ---------- settings UI ----------
function applySettings() {
  document.documentElement.style.setProperty('--ctl-size', settings.controlSize);
  $('controls').style.setProperty('--ctl-opacity', settings.controlOpacity);
  $('controls').classList.toggle('lefty', settings.leftHanded);
  audio.applySettings(); bgm.applySettings(); persist();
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
  $('set-voice').checked = settings.voiceOn !== false;
  $('set-voicevol').value = (settings.voiceVol ?? 0.9) * 100;
  $('set-weather').checked = settings.weatherFx !== false;
  $('set-flash').checked = !!settings.reducedFlash;
  $('set-camera').checked = settings.cameraFx !== false;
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
  $('set-voice').onchange = e => { settings.voiceOn = e.target.checked; applySettings(); if (settings.voiceOn) voice.play(5); };
  $('set-voicevol').oninput = e => { settings.voiceVol = e.target.value / 100; applySettings(); };
  $('set-weather').onchange = e => { settings.weatherFx = e.target.checked; applySettings();
    toast(settings.weatherFx ? '🌦 天候エフェクトON（次のステージから）' : '🌦 天候エフェクトOFF'); };
  $('set-flash').onchange = e => { settings.reducedFlash = e.target.checked; applySettings(); };
  $('set-camera').onchange = e => { settings.cameraFx = e.target.checked; applySettings(); };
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
      persist(); syncSettingsUI(); applySettings(); refreshTitleStats();
      toast('セーブを読み込んだよ');
    } catch (err) { toast(`読み込めなかった: ${err.message}`); }
  };
  $('btn-reset-save').onclick = () => {
    if (!confirm('セーブを全部消しますか？')) return;
    save = defaultSave(); Object.assign(settings, save.settings);
    persist(); syncSettingsUI(); applySettings(); refreshTitleStats();
    toast('セーブを消去したよ');
  };
}

// ---------- input: keyboard + touch (A jump / B run-carry-fire / spin / ▼) ----------
const keyHeld = { left: false, right: false, jump: false, run: false, down: false, up: false };
const pointers = new Map(); // pointerId -> { action, last } (last = event time, watchdog)
// Stuck-button hardening: EVERY exit path clears pointers + keys + visuals.
function clearAllInput() {
  for (const padId of ['move-pad', 'action-pad']) {
    const pad = $(padId);
    for (const id of pointers.keys())
      try { if (pad.hasPointerCapture?.(id)) pad.releasePointerCapture(id); } catch {}
  }
  pointers.clear();
  for (const k of Object.keys(keyHeld)) keyHeld[k] = false;
  input.left = input.right = input.jump = input.run = input.down = input.up = false;
  input.jumpQueued = input.runQueued = input.spinQueued = false;
  syncControlVisuals();
}
window.__clearAllInput = clearAllInput;
// Watchdog: a pointer with no events for 20s is assumed lost (iOS gesture
// takeover etc.) and force-released so nothing stays pressed forever.
setInterval(() => {
  const now = performance.now(); let changed = false;
  for (const [id, v] of pointers)
    if (now - v.last > 20000) { pointers.delete(id); changed = true; }
  if (changed) recomputeInput();
}, 1000);
// Nearest-button hit test: pads are large invisible zones, so there are
// no dead gaps; sliding a thumb switches action, multi-touch is per-pointer.
function padAction(pad, x, y) {
  let best = null, bestScore = Infinity;
  for (const btn of pad.querySelectorAll('.ctl')) {
    const r = btn.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const d = Math.hypot(x - cx, y - cy) - Math.max(r.width, r.height) / 2;
    if (d < bestScore) { bestScore = d; best = btn.id.replace('btn-', ''); }
  }
  return bestScore < 44 ? best : null; // generous slop beyond the visual circle
}
function recomputeInput() {
  const actions = new Set([...pointers.values()].map(v => v.action));
  const prev = { jump: input.jump, run: input.run };
  input.left = actions.has('left') || keyHeld.left;
  input.right = actions.has('right') || keyHeld.right;
  input.jump = actions.has('jump') || keyHeld.jump;
  input.run = actions.has('run') || keyHeld.run;
  input.down = actions.has('down') || keyHeld.down;
  input.up = keyHeld.up;
  if (input.jump && !prev.jump) input.jumpQueued = true;
  if (input.run && !prev.run) input.runQueued = true;
  if (!input.run && prev.run) input.runReleased = true;
  if (!input.jump && prev.jump && G.state === 'playing' && P.vy > 0 && !P.grounded &&
      P.poundState === 0)
    P.vy *= TUNING.jumpCutMult;
  syncControlVisuals();
}
function syncControlVisuals() {
  $('btn-left').classList.toggle('active', input.left);
  $('btn-right').classList.toggle('active', input.right);
  $('btn-down').classList.toggle('active', input.down);
  $('btn-jump').classList.toggle('active', input.jump);
  $('btn-run').classList.toggle('active', input.run);
  $('btn-spin').classList.toggle('active', [...pointers.values()].some(v => v.action === 'spin'));
  $('btn-switch').classList.toggle('active', G.activeChar === 'marumi');
}
const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowDown: 'down', KeyS: 'down', ArrowUp: 'up', KeyW: 'up' };
addEventListener('keydown', e => {
  audio.unlock(); voice.preload();
  if (G.movie) { endMovie(); return; }
  if (G.attract) { stopAttract(); return; }
  G.titleIdleT = 0;
  if (KEYMAP[e.code] || ['Space', 'KeyZ'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (KEYMAP[e.code]) keyHeld[KEYMAP[e.code]] = true;
  else if (['Space', 'KeyZ'].includes(e.code)) keyHeld.jump = true;
  else if (['KeyX', 'ShiftLeft', 'ShiftRight', 'KeyK'].includes(e.code)) keyHeld.run = true;
  else if (e.code === 'KeyC' || e.code === 'KeyL') input.spinQueued = true;
  else if (e.code === 'KeyV' || e.code === 'Tab') { e.preventDefault(); switchCharacter(); }
  else if (e.code === 'KeyM') {
    settings.muted = !settings.muted; syncSettingsUI(); applySettings();
    toast(settings.muted ? '🔇 ミュート' : '🔊 音ON');
  } else if (['KeyP', 'Escape'].includes(e.code)) togglePause();
  recomputeInput();
});
addEventListener('keyup', e => {
  if (KEYMAP[e.code]) keyHeld[KEYMAP[e.code]] = false;
  if (['Space', 'KeyZ'].includes(e.code)) keyHeld.jump = false;
  if (['KeyX', 'ShiftLeft', 'ShiftRight', 'KeyK'].includes(e.code)) keyHeld.run = false;
  recomputeInput();
});
function togglePause() {
  if (G.state === 'playing') { setState('paused'); audio.stopMusic(); bgm.stop(); }
  else if (G.state === 'paused') { setState('playing'); playLevelMusic(G.level); }
}
document.addEventListener('visibilitychange', () => {
  clearAllInput();
  if (document.hidden && G.state === 'playing') togglePause();
});
addEventListener('blur', () => { clearAllInput(); if (G.state === 'playing') togglePause(); });
addEventListener('pagehide', clearAllInput);
addEventListener('orientationchange', clearAllInput);
addEventListener('touchcancel', clearAllInput, { passive: true });

for (const padId of ['move-pad', 'action-pad']) {
  const pad = $(padId);
  const press = (e, action) => {
    const prev = pointers.get(e.pointerId)?.action;
    if (action === 'spin' && prev !== 'spin') input.spinQueued = true;
    if (action === 'switch' && prev !== 'switch') switchCharacter();
    if (action && prev !== action) haptic(8);
    pointers.set(e.pointerId, { action, last: performance.now() });
    recomputeInput();
  };
  pad.addEventListener('pointerdown', e => {
    e.preventDefault(); audio.unlock(); voice.preload();
    if (G.attract) { stopAttract(); return; }
    try { pad.setPointerCapture(e.pointerId); } catch {}
    press(e, padAction(pad, e.clientX, e.clientY));
  });
  pad.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    e.preventDefault();
    const action = padAction(pad, e.clientX, e.clientY);
    if (action !== pointers.get(e.pointerId)?.action) press(e, action);
    else pointers.get(e.pointerId).last = performance.now();
  });
  const release = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    try { if (pad.hasPointerCapture?.(e.pointerId)) pad.releasePointerCapture(e.pointerId); } catch {}
    recomputeInput();
  };
  pad.addEventListener('pointerup', release);
  pad.addEventListener('pointercancel', release);
  pad.addEventListener('lostpointercapture', release);
  // leave/out only matter if capture failed (with capture, slide keeps working)
  const leave = e => { try { if (!pad.hasPointerCapture?.(e.pointerId)) release(e); } catch { release(e); } };
  pad.addEventListener('pointerleave', leave);
  pad.addEventListener('pointerout', leave);
  // iOS: stop touch scrolling/callout/double-fire; pointer events drive input
  for (const t of ['touchstart', 'touchmove'])
    pad.addEventListener(t, e => e.preventDefault(), { passive: false });
}
addEventListener('contextmenu', e => { e.preventDefault(); clearAllInput(); });
document.addEventListener('gesturestart', e => e.preventDefault());
addEventListener('pointerdown', e => {
  audio.unlock(); voice.preload();
  if (G.state === 'intro') { G.introTimer = Math.min(G.introTimer, 0.05); return; }
  if (G.state === 'title' && !G._titleVoiced) {
    G._titleVoiced = true; voice.play(1);
    playSceneMusic('title', null);
  }
  G.titleIdleT = 0;
  if (G.movie) { endMovie(); return; }
  if (G.attract && G.state === 'playing') stopAttract();
});

// ---------- v4 stage editor ----------
const EDITOR_TOOLS = [
  ['#', '🟩', '地面'], ['?', '❓', 'ブロック'], ['B', '🧱', 'レンガ'],
  ['o', '🪙', 'コイン'], ['w', '🟣', '敵'], ['k', '🐢', '甲羅'],
  ['^', '🔺', 'トゲ'], ['S', '🌀', 'バネ'], ['*', '💎', '宝石'],
  ['P', '🚩', 'スタート'], ['G', '🏁', 'ゴール'], ['.', '🧽', '消す'],
];
function defaultEditorGrid() {
  const grid = Array.from({ length: EDITOR_H }, () => '.'.repeat(EDITOR_W));
  const put = (x, y, ch) => { // y from bottom
    const row = EDITOR_H - 1 - y;
    grid[row] = grid[row].substring(0, x) + ch + grid[row].substring(x + 1);
  };
  for (let x = 0; x < 14; x++) put(x, 0, '#');
  for (let x = 17; x < 30; x++) put(x, 0, '#');
  for (let x = 33; x < 46; x++) put(x, 1, '#');
  for (let x = 49; x < 64; x++) put(x, 0, '#');
  put(2, 1, 'P'); put(60, 1, 'G');
  put(6, 4, '?'); put(8, 4, 'B'); put(10, 4, '?');
  put(20, 2, 'o'); put(21, 3, 'o'); put(22, 2, 'o');
  put(24, 1, 'w'); put(38, 2, 'k'); put(44, 3, '*'); put(47, 1, 'S');
  return grid;
}
function ensureEditor() {
  if (!G.editor)
    G.editor = { name: 'わたしのステージ', world: 1,
      grid: defaultEditorGrid(), tool: '#' };
  return G.editor;
}
function drawEditor() {
  const ed = ensureEditor();
  const cv = $('editor-canvas'), ctx = cv.getContext('2d');
  const cw = cv.width / EDITOR_W, ch = cv.height / EDITOR_H;
  const skyGrad = ctx.createLinearGradient(0, 0, 0, cv.height);
  skyGrad.addColorStop(0, '#7ec8f7'); skyGrad.addColorStop(1, '#d8f3ff');
  ctx.fillStyle = skyGrad; ctx.fillRect(0, 0, cv.width, cv.height);
  const glyph = { '#': null, '?': '❓', 'B': '🧱', 'o': '🪙', 'w': '🟣',
    'k': '🐢', '^': '🔺', 'S': '🌀', '*': '💎', 'P': '🚩', 'G': '🏁' };
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let r = 0; r < EDITOR_H; r++) for (let c = 0; c < EDITOR_W; c++) {
    const tile = ed.grid[r][c];
    if (tile === '#') {
      ctx.fillStyle = '#58c96b'; ctx.fillRect(c * cw, r * ch, cw, ch * 0.4);
      ctx.fillStyle = '#9a6a44'; ctx.fillRect(c * cw, r * ch + ch * 0.4, cw, ch * 0.6);
    } else if (glyph[tile]) {
      ctx.font = `${Math.floor(ch * 0.92)}px sans-serif`;
      ctx.fillText(glyph[tile], c * cw + cw / 2, r * ch + ch / 2);
    }
  }
  ctx.strokeStyle = 'rgba(46,36,64,.14)'; ctx.lineWidth = 1;
  for (let c = 0; c <= EDITOR_W; c += 4) {
    ctx.beginPath(); ctx.moveTo(c * cw, 0); ctx.lineTo(c * cw, cv.height); ctx.stroke();
  }
  for (let r = 0; r <= EDITOR_H; r += 2) {
    ctx.beginPath(); ctx.moveTo(0, r * ch); ctx.lineTo(cv.width, r * ch); ctx.stroke();
  }
}
function buildEditorUI() {
  const ed = ensureEditor();
  $('editor-name').value = ed.name;
  $('editor-world').value = String(ed.world);
  const pal = $('editor-palette');
  pal.innerHTML = '';
  for (const [tile, icon, label] of EDITOR_TOOLS) {
    const b = document.createElement('button');
    b.innerHTML = `${icon}<small>${label}</small>`;
    b.className = ed.tool === tile ? 'sel' : '';
    b.onclick = () => { ed.tool = tile; audio.ui(); buildEditorUI(); };
    pal.appendChild(b);
  }
  drawEditor();
  const slots = $('editor-slots');
  slots.innerHTML = save.editorSlots.length ? '<p><b>💾 保存スロット</b></p>' : '';
  save.editorSlots.forEach((slot, i) => {
    const row = document.createElement('div'); row.className = 'slot-row';
    const name = document.createElement('span');
    try { name.textContent = `🛠 ${decodeEditor(slot).name}`; }
    catch { name.textContent = '🛠 （壊れたデータ）'; }
    const load = document.createElement('button'); load.textContent = '読込';
    load.onclick = () => {
      try {
        const d = decodeEditor(slot);
        G.editor = { name: d.name, world: d.world, grid: d.grid, tool: '#' };
        audio.ui(); buildEditorUI(); toast('読み込んだよ');
      } catch { toast('読み込めなかった'); }
    };
    const del = document.createElement('button'); del.textContent = '削除';
    del.onclick = () => {
      save.editorSlots.splice(i, 1); persist(); buildEditorUI();
    };
    row.append(name, load, del); slots.appendChild(row);
  });
}
function editorLevel(ed) {
  const platforms = [], coins = [], gems = [], enemies = [], blocks = [],
    springs = [], spikes = [];
  let start = { x: 1, y: 1 }, goal = null;
  const cellY = r => (EDITOR_H - 1 - r); // grid row -> world y (tile top = y)
  for (let r = 0; r < EDITOR_H; r++) {
    let runStart = -1;
    for (let c = 0; c <= EDITOR_W; c++) {
      const tile = c < EDITOR_W ? ed.grid[r][c] : '.';
      if (tile === '#' && runStart < 0) runStart = c;
      if (tile !== '#' && runStart >= 0) {
        platforms.push({ x: runStart, y: cellY(r) + 1, w: c - runStart,
          h: 0.95, type: 'normal', ox: 0, oy: 0 });
        runStart = -1;
      }
      if (c >= EDITOR_W) continue;
      const x = c + 0.5, y = cellY(r);
      if (tile === '?') blocks.push({ x, y: y + 0.5, type: 'gift', variant: 0, used: false, broken: false, bumpT: 0 });
      else if (tile === 'B') blocks.push({ x, y: y + 0.5, type: 'brick', used: false, broken: false, bumpT: 0 });
      else if (tile === 'o') coins.push({ x, y: y + 0.6, taken: false });
      else if (tile === '*') gems.push({ x, y: y + 0.7, taken: false });
      else if (tile === 'w' || tile === 'k') enemies.push({
        type: tile === 'w' ? 'walker' : 'shellback', x, y, baseY: y,
        minX: x - 2.4, maxX: x + 2.4, dir: -1, phase: c, hp: 1, alive: true,
        vx: 0, vy: 0, state: 'walk', t: 0, speed: 1.15 });
      else if (tile === '^') spikes.push({ x: c, y, w: 1 });
      else if (tile === 'S') springs.push({ x, y });
      else if (tile === 'P') start = { x, y };
      else if (tile === 'G') goal = { x, y, poleH: 6.5 };
    }
  }
  while (gems.length < 3) gems.push({ x: -99, y: -99, taken: true });
  const W = WORLDS[ed.world - 1] || WORLDS[0];
  return {
    world: ed.world, stage: 1, mode: 'editor', seed: 42,
    name: ed.name || 'わたしのステージ',
    archetype: { kind: 'plains', name: ed.name || '自作ステージ' },
    kind: 'plains', theme: W, gravityScale: W.gravityScale, isBoss: false,
    autoscroll: false, platforms, coins, gems: gems.slice(0, 3), enemies,
    blocks, springs, spikes, checkpoints: [], windZones: [],
    prompts: [{ x: start.x + 1, text: '🛠 テストプレイ中（ミスしても残機は減らない）' }],
    pipes: [], doors: [], vines: [], waterZones: [], lavaZones: [],
    firebars: [], cannons: [], rings: [], pBlocks: [], items: [],
    parcel: null, mailbox: null, stamp: null, key: null, keyhole: null,
    bonus: null, start, goal, boss: null, length: EDITOR_W,
    parTime: 45, timeLimit: 300, killY: -8,
  };
}
function startEditorTest() {
  const ed = ensureEditor();
  ed.name = $('editor-name').value.trim() || 'わたしのステージ';
  ed.world = Number($('editor-world').value) || 1;
  const problems = validateEditor(ed.grid);
  if (problems.length) { toast(`⚠ ${problems[0]}`, 3200); return; }
  save.stats.editorMade++; persist(); checkAchievements();
  startLevel(editorLevel(ed));
  toast('🛠 テストプレイ！');
}
async function shareEditor() {
  const ed = ensureEditor();
  ed.name = $('editor-name').value.trim() || 'わたしのステージ';
  ed.world = Number($('editor-world').value) || 1;
  const problems = validateEditor(ed.grid);
  if (problems.length) { toast(`⚠ ${problems[0]}`, 3200); return; }
  const url = `${location.origin}${location.pathname}#edit=${encodeEditor(ed)}`;
  save.stats.editorShared++; persist(); checkAchievements();
  try {
    await navigator.clipboard.writeText(url);
    toast('🔗 共有URLをコピーしたよ！', 3400);
  } catch { prompt('共有URL（コピーして送ってね）', url); }
}
function wireEditor() {
  const cv = $('editor-canvas');
  let painting = false;
  const paint = e => {
    const ed = ensureEditor();
    const r = cv.getBoundingClientRect();
    const c = Math.floor((e.clientX - r.left) / r.width * EDITOR_W);
    const row = Math.floor((e.clientY - r.top) / r.height * EDITOR_H);
    if (c < 0 || c >= EDITOR_W || row < 0 || row >= EDITOR_H) return;
    if (ed.tool === 'P' || ed.tool === 'G') { // unique tiles
      ed.grid = ed.grid.map(line => line.split(ed.tool).join('.'));
    }
    const line = ed.grid[row];
    ed.grid[row] = line.substring(0, c) + ed.tool + line.substring(c + 1);
    drawEditor();
  };
  cv.addEventListener('pointerdown', e => {
    e.preventDefault(); painting = true;
    try { cv.setPointerCapture(e.pointerId); } catch {}
    paint(e);
  });
  cv.addEventListener('pointermove', e => { if (painting) paint(e); });
  const stop = () => { painting = false; };
  cv.addEventListener('pointerup', stop);
  cv.addEventListener('pointercancel', stop);
  cv.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  cv.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  $('editor-name').oninput = e => { ensureEditor().name = e.target.value; };
  $('editor-world').onchange = e => { ensureEditor().world = Number(e.target.value); };
  $('btn-editor-test').onclick = () => { audio.unlock(); audio.ui(); startEditorTest(); };
  $('btn-editor-share').onclick = () => { audio.unlock(); audio.ui(); shareEditor(); };
  $('btn-editor-save').onclick = () => {
    const ed = ensureEditor();
    ed.name = $('editor-name').value.trim() || 'わたしのステージ';
    ed.world = Number($('editor-world').value) || 1;
    save.editorSlots.unshift(encodeEditor(ed));
    save.editorSlots = save.editorSlots.slice(0, 6);
    save.stats.editorMade++; persist(); checkAchievements();
    audio.ui(); toast('💾 スロットに保存したよ'); buildEditorUI();
  };
  $('btn-editor-clear').onclick = () => {
    if (!confirm('まっさらにしますか？')) return;
    ensureEditor().grid = defaultEditorGrid(); drawEditor();
  };
}

// ---------- v4 boss rush + photo ----------
function startBossRush() {
  const worlds = [1, 2, 3, 4, 5, 6]
    .filter(w => save.stages[`${w}-8`]?.cleared);
  if (!worlds.length) {
    toast('👑 ボスを1体倒すとボスラッシュが開くよ', 3200); return;
  }
  G.bossRush = { worlds, idx: 0, time: 0 };
  toast(`👑 ボスラッシュ開始！ 全${worlds.length}体`, 3000);
  startStage(worlds[0], 8);
}
function takePhoto() {
  // hide UI, render one clean frame, download PNG
  const hud = $('hud'), ctl = $('controls'), pause = $('screen-pause');
  hud.classList.add('hidden'); ctl.classList.add('hidden');
  pause.classList.add('hidden');
  syncVisuals(0, performance.now() / 1000);
  renderer.render(scene, camera);
  const url = canvas.toDataURL('image/png');
  hud.classList.remove('hidden');
  save.stats.photos++; persist(); checkAchievements();
  const a = document.createElement('a');
  a.href = url;
  a.download = `hyper-maruo-${Date.now()}.png`;
  a.click();
  toast('📸 写真を保存したよ！');
  setState('paused');
}

// ---------- buttons ----------
function goMap(world, stage) {
  if (world) G.mapWorld = world;
  if (stage) G.mapStage = stage;
  setState('select');
  playSceneMusic('map', null);
}
function wireButtons() {
  const click = (id, fn) => $(id).onclick = () => {
    audio.unlock(); voice.preload(); audio.ui(); fn();
  };
  click('btn-play', () => {
    voice.play(1); voice.play(2, { throttleMs: 3000 });
    if (!save.seenIntro) startMovie(() => goMap(1, 1));
    else goMap(clamp(Math.floor((save.unlocked - 1) / 8) + 1, 1, 6),
      clamp((save.unlocked - 1) % 8 + 1, 1, 8));
  });
  click('btn-continue', () => {
    voice.play(6);
    const idx = clamp(save.unlocked, 1, 48);
    startStage(Math.floor((idx - 1) / 8) + 1, (idx - 1) % 8 + 1);
  });
  click('btn-endless', startEndless);
  click('btn-daily', startDaily);
  click('btn-collection', () => setState('collection'));
  click('btn-bossrush', startBossRush);
  click('btn-editor', () => setState('editor'));
  click('btn-mode-normal', () => { G.mapTA = false; buildMap(); });
  click('btn-mode-ta', () => { G.mapTA = true; buildMap();
    toast('⏱ タイムアタック：クリア済みステージでゴーストと競争'); });
  click('btn-photo', takePhoto);
  click('btn-settings', () => { G.settingsFrom = 'title'; syncSettingsUI(); showScreen('settings'); });
  click('btn-credits', () => { renderCredits(); showScreen('credits'); });
  click('btn-howto', () => showScreen('howto'));
  click('btn-pause', togglePause);
  click('btn-resume', togglePause);
  click('btn-restart', () => startLevel(G.level.mode === 'stage'
    ? generateLevel({ world: G.level.world, stage: G.level.stage })
    : G.level.mode === 'daily' ? dailyLevel()
    : generateLevel({ world: G.level.world, stage: 5, mode: 'endless', seed: G.level.seed })));
  click('btn-pause-settings', () => { G.settingsFrom = 'paused'; syncSettingsUI(); showScreen('settings'); });
  click('btn-quit', () => {
    audio.stopMusic(); bgm.stop(); G.bossRush = null;
    if (G.level.mode === 'editor') { loadTitleBackdrop(); setState('editor'); return; }
    loadTitleBackdrop(); goMap(G.level.world, G.level.stage);
  });
  click('btn-next', () => {
    if (G.bossRush) {
      G.bossRush.idx++;
      const w = G.bossRush.worlds[G.bossRush.idx];
      if (w) { startStage(w, 8); return; }
      G.bossRush = null;
    }
    const n = nextStage(G.level);
    if (!n) return;
    // rival cutscene between worlds (once per world)
    if (G.level.isBoss && G.level.world < 6 && !G.modeTA &&
        !save.seenRival[G.level.world] && RIVAL_CUTSCENES[G.level.world]) {
      save.seenRival[G.level.world] = true; persist();
      startMovie(() => startStage(n[0], n[1]),
        { rival: true, cards: RIVAL_CUTSCENES[G.level.world] });
      return;
    }
    startStage(n[0], n[1], G.modeTA ? { ta: true } : {});
  });
  click('btn-retry', () => {
    if (G.level.mode === 'editor') { startEditorTest(); return; }
    if (G.modeTA) { startStage(G.level.world, G.level.stage, { ta: true }); return; }
    $('btn-restart').click();
  });
  click('btn-clear-select', () => {
    audio.stopMusic(); bgm.stop(); loadTitleBackdrop();
    const n = nextStage(G.level);
    goMap(n ? n[0] : G.level.world, n ? n[1] : G.level.stage);
  });
  click('btn-continue-play', () => {
    save.lives = 5; persist(); voice.play(6);
    const idx = clamp(save.unlocked, 1, 48);
    startStage(Math.floor((idx - 1) / 8) + 1, (idx - 1) % 8 + 1);
  });
  click('btn-gameover-title', () => { loadTitleBackdrop(); setState('title'); playSceneMusic('title', null); });
  click('btn-ending-map', () => { loadTitleBackdrop(); goMap(6, 8); });
  click('btn-listview', () => { G.listView = !G.listView; buildMap(); });
  $('reserve-box').onclick = e => { e.preventDefault(); dropReserve(); };
  document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => {
    audio.ui();
    if (G.state === 'paused') showScreen('pause');
    else if (G.state === 'editor') {
      loadTitleBackdrop(); setState('title'); playSceneMusic('title', null);
    }
    else if (G.state === 'select' || G.state === 'collection') {
      loadTitleBackdrop(); setState('title'); playSceneMusic('title', null);
    } else { loadTitleBackdrop(); setState('title'); playSceneMusic('title', null); }
  });
}
function renderCredits() {
  const el = document.querySelector('#screen-credits .credits');
  if (!el || el.dataset.done) return;
  el.dataset.done = '1';
  const bgmCredits = bgm.credits();
  const bgmHtml = bgmCredits.length
    ? '<p><strong>BGM</strong></p>' + bgmCredits.map(t =>
        `<p>${t.slot}: 「${t.title || t.file}」${t.composer ? ` / ${t.composer}` : ''}` +
        `${t.licence ? `（${t.licence}）` : ''}` +
        `${t.source ? ` <a href="${t.source}" target="_blank" rel="noopener">出典</a>` : ''}</p>`).join('')
    : '<p>BGM・効果音はプログラム生成のオリジナルです（ファイルBGMスロット未使用）。</p>';
  el.insertAdjacentHTML('beforeend',
    bgmHtml + '<p>ボイス：ユーザー本人の録音（未収録の間は無音）。</p>');
}

// ---------- render sync ----------
// Procedural character animation shared by companion / rival.
function animateSidekick(mesh, q, dt, tNow) {
  mesh.group.position.set(q.x, q.y, -0.55);
  const sr = clamp(Math.abs(q.vx || 0) / TUNING.runSpeed, 0, 1);
  mesh.group.scale.setScalar(1.16 * mesh.baseScale);
  mesh.body.scale.set(1, 1, 1);
  mesh.body.rotation.y = lerp(mesh.body.rotation.y,
    q.facing > 0 ? -0.4 : Math.PI + 0.4, dt * 12);
  const bob = q.grounded ? Math.abs(Math.sin(q.runPhase)) * 0.09 * sr : 0;
  mesh.body.position.y = bob + (q.bubble ? Math.sin(tNow * 3) * 0.12 : 0);
  mesh.body.rotation.z = q.bubble ? Math.sin(tNow * 2.4) * 0.14
    : q.grounded ? -q.facing * sr * 0.14
    : clamp(-(q.vy || 0) * 0.014, -0.26, 0.3) * -q.facing;
  mesh.feet.forEach((foot, i) => {
    const ph = q.runPhase + i * Math.PI;
    foot.position.x = q.grounded ? Math.sin(ph) * 0.3 * sr + 0.07 : (i ? 0.18 : -0.06);
    foot.position.y = 0.09 + (q.grounded ? Math.max(0, Math.cos(ph)) * 0.17 * sr : 0.06);
    foot.rotation.z = q.grounded ? Math.cos(ph) * 0.35 * sr : (i ? -0.25 : 0.3);
  });
  mesh.legs?.forEach((leg, i) => {
    leg.rotation.z = q.grounded
      ? Math.sin(q.runPhase + i * Math.PI) * 0.55 * sr : (i ? -0.4 : 0.45);
  });
  mesh.arms.forEach((arm, i) => {
    arm.rotation.z = q.bubble ? -2.6 + Math.sin(tNow * 6 + i) * 0.3
      : q.grounded ? Math.sin(q.runPhase + i * Math.PI) * 0.8 * sr
      : (q.vy > 0 ? -2.5 : -0.8) * (i ? 1 : 0.8);
  });
  mesh.scarfSegs.forEach((seg, i) => {
    seg.position.y = lerp(seg.position.y,
      0.92 + Math.sin(tNow * 7 - i * 0.9) * 0.055 * (1 + sr), dt * (10 - i));
    seg.position.x = -0.24 - i * (0.16 + sr * 0.07);
    seg.rotation.z = Math.sin(tNow * 7 - i) * 0.18;
  });
  q.blinkT = (q.blinkT ?? 2) - dt;
  if (q.blinkT < -0.12) q.blinkT = 1.8 + Math.random() * 2.4;
  mesh.eyes.forEach(eye => eye.scale.y = q.blinkT < 0 ? 0.12 : 1);
  mesh.bubble.visible = !!q.bubble;
  if (mesh.bubbleGlow) mesh.bubbleGlow.visible = !!q.bubble;
  mesh.cape.visible = false;
}
function syncWeatherFx(dt, tNow) {
  const fx = G.weatherFx, Wx = G.weather;
  if (G.lightShafts) {
    G.lightShafts.position.set(G.camX, G.camY, 0);
    G.lightShafts.children.forEach((shaft, i) => {
      shaft.material.opacity = (Wx?.key === 'sunset' ? 0.07 : 0.045) *
        (0.75 + Math.sin(tNow * 0.6 + i * 1.7) * 0.25);
    });
  }
  // lightning (storm): brief flash, respects reduced-flash / reduced-motion
  if (Wx?.key === 'storm' && settings.weatherFx !== false &&
      !settings.reducedFlash && !settings.reducedMotion && G.state === 'playing') {
    G.lightningT -= dt;
    if (G.lightningT <= 0) {
      G.lightningT = 3.5 + Math.random() * 5;
      const f = $('weather-flash');
      f.classList.remove('flash'); void f.offsetWidth; f.classList.add('flash');
      sun.intensity = (Wx.sunI || 1.4) + 2.2;
      setTimeout(() => { if (G.weather) sun.intensity = G.weather.sunI; }, 160);
      audio.thunder?.();
    }
  }
  if (!fx || !Wx) return;
  const pos = fx.geometry.attributes.position;
  const wind = Wx.wind || 0;
  fx.userData.seeds.forEach((sd, i) => {
    if (Wx.particle === 'rain') {
      const fall = (tNow * 15 * sd.sp) % 26;
      const x = G.camX + sd.x + wind * fall * 0.12;
      const y = G.camY + 13 - fall;
      pos.setXYZ(i * 2, x, y, sd.z);
      pos.setXYZ(i * 2 + 1, x - wind * 0.06, y - 0.55, sd.z);
      if (Math.random() < 0.004) // splash where rain lands near hero
        burst(G.camX + (Math.random() - 0.5) * 12, P.y + 0.05, 2, 0xbfe8ff, 0.9, 0.9, -6);
    } else if (Wx.particle === 'snow') {
      const fall = (tNow * sd.sp * 1.15) % 26;
      pos.setXYZ(i,
        G.camX + sd.x + Math.sin(tNow * 0.9 + sd.ph) * 0.9 + wind * fall * 0.1,
        G.camY + 13 - fall, sd.z);
    } else if (Wx.particle === 'petals') {
      const fall = (tNow * sd.sp * 0.85) % 26;
      pos.setXYZ(i,
        G.camX + sd.x + Math.sin(tNow * 1.6 + sd.ph) * 1.5 + fall * 0.35,
        G.camY + 13 - fall, sd.z);
    } else { // fireflies / motes / embers drift
      pos.setXYZ(i,
        G.camX + sd.x + Math.sin(tNow * 0.55 * sd.sp + sd.ph) * 1.6,
        G.camY + sd.y * 0.55 + Math.sin(tNow * 1.3 + sd.ph) * 0.9, sd.z);
    }
  });
  pos.needsUpdate = true;
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(),
  _e = new THREE.Euler(), _v3 = new THREE.Vector3(), _s3 = new THREE.Vector3();
const wrapX = (x, camX, par, span = 190) => {
  const rel = x + camX * par - camX;
  return ((rel % span) + span) % span - span / 2 + camX;
};
function syncVisuals(dt, tNow) {
  const level = G.level;
  if (!level) return;
  sharedTime.value = tNow;
  const nearCam = x => Math.abs(x - G.camX) < 13;
  // dynamic platforms (+ propeller spin, off-screen culling)
  for (const { plat: p, mesh } of G.dynMeshes) {
    mesh.position.set(p.x + p.w / 2 + (p.ox || 0) + (p.shakeX || 0), p.y + (p.oy || 0), 0);
    mesh.rotation.z = p.type === 'seesaw' ? -(p.tilt || 0) * 0.55 : 0;
    mesh.visible = nearCam(p.x + p.w / 2) && !(p.goneT > 0 && p.fallY < -7);
    if (mesh.userData.prop) mesh.userData.prop.rotation.z = tNow * 14;
  }
  // coins spin + glow halos (billboarded to camera)
  if (G.coinMesh) {
    level.coins.forEach((coin, i) => {
      const s = coin.taken || (coin.pCoin && G.pSwitchT > 0) ? 0 : 1;
      const cy = coin.y + Math.sin(tNow * 2.4 + i) * 0.07;
      _e.set(0, tNow * 3.4 + i * 0.35, 0); _q.setFromEuler(_e);
      _m4.compose(_v3.set(coin.x, cy, 0), _q, _s3.set(s, s, s));
      G.coinMesh.setMatrixAt(i, _m4);
      const gs = s * (1 + Math.sin(tNow * 3 + i * 1.3) * 0.16);
      _m4.compose(_v3.set(coin.x, cy, -0.12), camera.quaternion, _s3.set(gs, gs, gs));
      G.coinGlow.setMatrixAt(i, _m4);
    });
    G.coinMesh.instanceMatrix.needsUpdate = true;
    G.coinGlow.instanceMatrix.needsUpdate = true;
  }
  for (const { gem, mesh, inner } of G.gemMeshes) {
    mesh.visible = !gem.taken && nearCam(gem.x);
    if (inner) inner.rotation.y = tNow * 2.2;
    mesh.position.y = gem.y + Math.sin(tNow * 2 + gem.x) * 0.14;
  }
  for (const { pk, mesh } of G.pickupMeshes) {
    mesh.visible = !pk.taken && nearCam(pk.x);
    mesh.position.y = pk.y + Math.sin(tNow * 2.6 + pk.x) * 0.16;
    mesh.rotation.y = tNow * 1.8;
  }
  for (const sm of G.springMeshes) {
    sm.mesh.visible = nearCam(sm.spring.x);
    sm.anim = Math.max(0, sm.anim - dt * 5);
    sm.mesh.scale.y = 1 + Math.sin(sm.anim * Math.PI) * 0.55;
  }
  // flags wave (vertex ripple) + checkpoint pillar pulse
  const waveFlag = (flag, ph) => {
    if (!flag) return;
    const pos = flag.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setZ(i, Math.sin(tNow * 7 + ph + x * 3.2) * 0.09 * (x / 0.8 + 0.5));
    }
    pos.needsUpdate = true;
  };
  waveFlag(G.goalFlag, 0);
  if (G.goalGrp) G.goalGrp.visible = nearCam(level.goal?.x ?? 0);
  for (const { cp, flag, pillar, ring, grp } of G.checkpointMeshes) {
    grp.visible = nearCam(cp.x);
    waveFlag(flag, cp.x);
    if (cp.active) {
      pillar.material.opacity = 0.13 + Math.sin(tNow * 3.2) * 0.045;
      ring.scale.setScalar(1 + Math.sin(tNow * 3.2) * 0.12);
    }
  }
  for (const grp of G.lanterns || []) grp.visible = nearCam(grp.position.x);
  // enemies (culled off-screen; telegraph squash for chaser/boss)
  for (const { en, mesh } of G.enemyMeshes) {
    mesh.visible = en.alive && nearCam(en.x);
    if (!mesh.visible) continue;
    mesh.position.set(en.x + (en.shakeX || 0) +
      (en.shaking ? (Math.random() - 0.5) * 0.07 : 0), en.y, 0);
    mesh.rotation.y = en.dir > 0 ? -0.38 : Math.PI + 0.38;
    if (en.type === 'shellback' && (en.state === 'shell' || en.state === 'sliding' || en.state === 'carried'))
      mesh.rotation.z = en.state === 'sliding' ? tNow * 9 * Math.sign(en.vx || 1) : 0;
    else if (en.type === 'ghost' && en.frozen)
      mesh.rotation.z = Math.sin(tNow * 26) * 0.05;
    else mesh.rotation.z = 0;
    const bob = en.type === 'walker' || en.type === 'spiky' ||
        en.type === 'shellback' || en.type === 'thrower' || en.type === 'skeleton'
      ? Math.abs(Math.sin(tNow * 9 + en.phase)) * 0.07
      : en.type === 'ghost' ? Math.sin(tNow * 2.6 + en.phase) * 0.16
      : en.type === 'flyer' || en.type === 'winged' || en.type === 'cloud'
      ? Math.sin(tNow * 5 + en.phase) * 0.1 : 0;
    mesh.position.y += bob;
    if (en.type === 'walker' || en.type === 'spiky' || en.type === 'skeleton')
      mesh.rotation.z = Math.sin(tNow * 9 + en.phase) * 0.09;
    if (en.type === 'ghost') mesh.rotation.z = Math.sin(tNow * 2.2 + en.phase) * 0.13;
    const baseS = en.type === 'boss' ? 2.15 : 1;
    if (en.type === 'hopper') {
      const sq = en.y <= en.baseY + 0.02 ? 0.82 : 1.12;
      mesh.scale.set(baseS / Math.sqrt(sq), baseS * sq, baseS / Math.sqrt(sq));
    } else if (en.type === 'chaser' && Math.abs(P.x - en.x) < 6.5) {
      const pulse = 1 + Math.sin(tNow * 11) * 0.06;
      mesh.scale.set(baseS * pulse, baseS / pulse, baseS * pulse);
    } else if (en.state === 'collapsed') {
      mesh.scale.set(baseS * 1.15, baseS * 0.32, baseS * 1.15);
    } else if ((en.type === 'shellback') &&
               (en.state === 'shell' || en.state === 'sliding' || en.state === 'carried')) {
      mesh.scale.set(baseS, baseS * 0.72, baseS);
    } else if (en.type === 'plant') {
      const r = 0.55 + (en.rise ?? 0) * 0.45;
      mesh.scale.set(baseS * r, baseS, baseS * r);
    } else mesh.scale.setScalar(baseS);
    if (en.type === 'boss' && en.invulnT > 0)
      mesh.visible = Math.floor(tNow * 14) % 2 === 0;
    if (en.type === 'plant') { // chomp
      const chomp = 1 + Math.max(0, Math.sin(tNow * 6 + en.phase)) * 0.16;
      mesh.scale.x *= chomp; mesh.scale.z *= chomp;
    }
    if (en.type === 'boss' && (en.state === 'chargeTele' || en.state === 'spit')) {
      const tele = 1 + Math.sin(tNow * 26) * 0.05; // telegraph shake/pulse
      mesh.scale.x *= tele; mesh.scale.y /= tele;
      mesh.position.x += (Math.random() - 0.5) * 0.06;
    }
    for (const wing of mesh.userData.wings || [])
      wing.rotation.x = Math.sin(tNow * 22 + en.phase) * 0.65;
  }
  // floating shards bob
  if (G.shards) {
    G.shards.userData.seeds.forEach((sd, i) => {
      _e.set(tNow * 0.4 + sd.ph, sd.ph, 0); _q.setFromEuler(_e);
      _m4.compose(
        _v3.set(sd.x, sd.y + Math.sin(tNow * 0.9 + sd.ph) * 0.35, sd.z),
        _q, _s3.set(sd.s, sd.s * 1.5, sd.s));
      G.shards.setMatrixAt(i, _m4);
    });
    G.shards.instanceMatrix.needsUpdate = true;
  }
  // clouds / parallax / wisps wrap around camera (y relative to camera
  // so the portrait frame stays filled top and bottom)
  const wrapLayer = (im, squashY, driftScale = 1) => {
    if (!im) return;
    im.userData.seeds.forEach((sd, i) => {
      const x = wrapX(sd.x + tNow * (sd.drift || 0) * driftScale, G.camX, sd.par);
      _e.set(0, sd.rot || 0, 0); _q.setFromEuler(_e);
      _m4.compose(_v3.set(x, G.camY + sd.y, sd.z), _q,
        _s3.set(sd.s * 1.65, sd.s * squashY, sd.s));
      im.setMatrixAt(i, _m4);
    });
    im.instanceMatrix.needsUpdate = true;
  };
  wrapLayer(G.clouds, 0.52);
  if (G.wisps) wrapLayer(G.wisps, 0.42);
  for (const im of G.parallax) {
    im.userData.seeds.forEach((sd, i) => {
      const x = wrapX(sd.x, G.camX, sd.par, 200);
      _e.set(0, sd.rot, 0); _q.setFromEuler(_e);
      _m4.compose(_v3.set(x, G.camY + sd.y, sd.z), _q, _s3.set(sd.s, sd.s, sd.s));
      im.setMatrixAt(i, _m4);
    });
    im.instanceMatrix.needsUpdate = true;
  }
  if (G.water) { G.water.position.x = G.camX; G.water.position.y = -10.8 + Math.sin(tNow * 0.9) * 0.16; }
  const stars = G.stageGroup?.getObjectByName('stars');
  if (stars) { stars.position.x = G.camX * 0.9; stars.position.y = G.camY * 0.55; }
  if (G.aurora) { G.aurora.position.x = G.camX; G.aurora.position.y = G.camY * 0.6; }
  if (G.sunGlow) G.sunGlow.position.set(G.camX + 13, G.camY + 12, -58);
  if (G.godRays) G.godRays.position.set(G.camX, G.camY, 0);
  // ambient particles drift in a box around the camera
  if (G.ambient) {
    const pos = G.ambient.geometry.attributes.position;
    const kind = G.atmo?.ambientKind;
    G.ambient.userData.seeds.forEach((sd, i) => {
      const fall = kind === 'snow' ? (tNow * sd.sp * 0.55) % 24
        : kind === 'embers' ? -((tNow * sd.sp * 0.4) % 24) : Math.sin(tNow * sd.sp + sd.ph) * 0.8;
      pos.setXYZ(i,
        G.camX + sd.x + Math.sin(tNow * 0.5 * sd.sp + sd.ph) * 1.1,
        G.camY + sd.y - fall + (kind === 'fireflies' ? Math.sin(tNow * 1.7 + sd.ph) * 0.7 : 0),
        sd.z);
    });
    pos.needsUpdate = true;
  }

  // ----- gameplay entities: blocks, pipes, hazards, originals -----
  for (const { block: b, mesh } of G.blockMeshes) {
    mesh.visible = !b.broken && nearCam(b.x) && (b.type !== 'hidden' || b.revealed) &&
      (b.type !== 'onoffSolid' || G.onoff);
    if (!mesh.visible) continue;
    const bump = Math.sin((b.bumpT || 0) * Math.PI) * 0.32;
    mesh.position.set(b.x, b.y + bump, 0);
    const pulse = b.type === 'gift' && !b.used ? 1 + Math.sin(tNow * 5 + b.x) * 0.045 : 1;
    mesh.scale.setScalar(pulse);
  }
  for (const { pipe, mesh } of G.pipeMeshes) mesh.visible = nearCam(pipe.x);
  for (const { door, mesh } of G.doorMeshes) mesh.visible = nearCam(door.x);
  for (const { vine, mesh } of G.vineMeshes) mesh.visible = nearCam(vine.x);
  for (const { cannon, mesh } of G.cannonMeshes) mesh.visible = nearCam(cannon.x);
  for (const { ring, mesh } of G.ringMeshes) {
    mesh.visible = !ring.taken && nearCam(ring.x);
    mesh.rotation.y = tNow * 2.4;
    mesh.position.y = ring.y + Math.sin(tNow * 2.6 + ring.x) * 0.14;
  }
  for (const { pb, mesh } of G.pBlockMeshes) {
    mesh.visible = nearCam(pb.x);
    mesh.material.opacity = G.pSwitchT > 0 ? (pb.taken ? 0 : 0.95) : 0.28;
    mesh.material.color.set(G.pSwitchT > 0 ? 0xffc93d : 0x4fb3d9);
    mesh.scale.setScalar(G.pSwitchT > 0 ? 0.72 : 1);
  }
  for (const { zone, mesh } of G.waterMeshes) {
    mesh.visible = Math.abs(zone.x + zone.w / 2 - G.camX) < zone.w / 2 + 14;
    mesh.position.y = zone.y + zone.h / 2 + Math.sin(tNow * 1.4) * 0.05;
  }
  for (const { zone, mesh } of G.lavaMeshes) {
    mesh.visible = nearCam(zone.x + zone.w / 2);
    mesh.position.y = zone.y + zone.h / 2 + Math.sin(tNow * 2.2 + zone.x) * 0.07;
    if (mesh.visible && Math.random() < 0.12)
      burst(zone.x + Math.random() * zone.w, zone.y + zone.h, 1, 0xff8a4a, 0.8, 1.8);
  }
  for (const { fb, mesh, balls } of G.firebarMeshes) {
    mesh.visible = nearCam(fb.x);
    if (!mesh.visible) continue;
    const a = tNow * fb.speed + fb.phase;
    balls.forEach((b, i) => {
      b.position.set(Math.cos(a) * (i + 1) * 0.42, Math.sin(a) * (i + 1) * 0.42, 0);
    });
  }
  for (const { item, mesh } of G.itemMeshes) {
    mesh.visible = !item.taken && nearCam(item.x);
    mesh.position.set(item.x, item.y + Math.sin(tNow * 4 + item.x) * 0.05, 0);
    mesh.rotation.y = tNow * 2.6;
    if (mesh.userData.spin) mesh.userData.spin.rotation.y = tNow * 5;
  }
  G.itemMeshes = G.itemMeshes.filter(m => !m.item.taken || (G.stageGroup?.remove(m.mesh), false));
  if (G.parcelMesh && level.parcel) {
    G.parcelMesh.visible = level.parcel.state !== 'delivered' && nearCam(level.parcel.x);
    G.parcelMesh.position.set(level.parcel.x, level.parcel.y, 0);
    G.parcelMesh.rotation.z = level.parcel.state === 'thrown' ? tNow * 7 : 0;
  }
  if (G.mailboxMesh && level.mailbox) G.mailboxMesh.visible = nearCam(level.mailbox.x);
  if (G.stampMesh && level.stamp) {
    G.stampMesh.visible = !level.stamp.taken && nearCam(level.stamp.x);
    G.stampMesh.rotation.y = tNow * 2.8;
    G.stampMesh.position.y = level.stamp.y + Math.sin(tNow * 2.4) * 0.16;
  }
  if (G.keyMesh && level.key) {
    G.keyMesh.visible = !level.key.taken && nearCam(level.key.x);
    G.keyMesh.rotation.z = Math.sin(tNow * 3) * 0.3;
    G.keyMesh.position.y = level.key.y + Math.sin(tNow * 2.8) * 0.14;
  }
  if (G.keyholeMesh && level.keyhole) G.keyholeMesh.visible = nearCam(level.keyhole.x);
  // goal flag slides down when grabbed
  if (G.goalGrp && level.goal) {
    if (G.goalState) {
      const flagY = Math.max(1.1, P.y - level.goal.y + 0.6);
      if (G.goalFlag) G.goalFlag.position.y = flagY;
    }
  }
  // companion bird
  birdMesh.visible = G.state === 'playing' || G.state === 'title' || !!G.movie;
  birdMesh.position.set(G.bird.x, G.bird.y, 0.5);
  birdMesh.rotation.y = P.facing > 0 ? -0.35 : Math.PI + 0.35;
  for (const wing of birdMesh.userData.wings || [])
    wing.rotation.x = Math.sin(tNow * 20) * 0.75;

  // v4: weather, partner stars, companion, rival, ghost
  syncWeatherFx(dt, tNow);
  for (const { star, mesh, inner } of G.partnerStarMeshes) {
    mesh.visible = !star.taken && nearCam(star.x);
    mesh.position.y = star.y + Math.sin(tNow * 2.6 + star.x) * 0.15;
    if (inner) inner.rotation.y = tNow * 3;
  }
  const inPlay = ['playing', 'paused', 'clear', 'intro'].includes(G.state);
  companionMesh.group.visible = inPlay || G.state === 'title';
  if (companionMesh.group.visible) {
    const q = G.state === 'title'
      ? { x: P.x - 1.7, y: P.y, vx: P.vx, vy: 0, facing: P.facing,
          grounded: true, runPhase: P.runPhase, blinkT: G.partner.blinkT }
      : G.partner;
    // partner identity flips with active character
    const partnerIsMaruo = G.activeChar === 'marumi' && G.state !== 'title';
    const cst = COSTUMES[save.costume] || COSTUMES[0];
    companionMesh.suit.color.set(partnerIsMaruo ? cst.suit : 0x2ec4b6);
    companionMesh.capM.color.set(partnerIsMaruo ? cst.cap : 0xff8fa3);
    animateSidekick(companionMesh, q, Math.max(dt, 0.001), tNow);
    companionMesh.shadow.visible = false;
  }
  if (G.rival) rivalMesh.group.visible =
    Math.abs(G.rival.x - G.camX) < 15 && inPlay;
  if (G.rival && rivalMesh.group.visible) {
    animateSidekick(rivalMesh,
      { x: G.rival.x, y: G.rival.y, vx: G.rival.mode === 'race' ? G.rival.speed : 0,
        vy: 0, facing: G.rival.mode === 'race' ? 1 : -1, grounded: true,
        runPhase: G.rival.runPhase || 0, blinkT: 2 }, Math.max(dt, 0.001), tNow);
    rivalMesh.group.position.z = -0.4;
    rivalMesh.shadow.visible = false;
    if (G.rival.mode === 'race' && Math.random() < 0.3)
      burst(G.rival.x - 0.4, G.rival.y + 0.08, 1, 0xffffff, 0.7, 0.4, -2);
  }
  if (G.modeTA && G.taGhost.length && G.state === 'playing') {
    const gh = G.taGhost;
    let lo = 0, hi = gh.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1;
      if (gh[mid][0] < G.time) lo = mid + 1; else hi = mid; }
    const cur = gh[Math.min(lo, gh.length - 1)];
    const prev = gh[Math.max(0, lo - 1)];
    const span = Math.max(0.001, cur[0] - prev[0]);
    const f = clamp((G.time - prev[0]) / span, 0, 1);
    ghostMesh.visible = G.time <= gh[gh.length - 1][0] + 0.5;
    ghostMesh.position.set(lerp(prev[1], cur[1], f), lerp(prev[2], cur[2], f), -0.3);
    ghostMesh.rotation.y = (cur[3] > 0 ? -0.4 : Math.PI + 0.4);
    ghostMesh.position.y += Math.abs(Math.sin(tNow * 9)) * 0.05;
  } else ghostMesh.visible = false;

  // --- player animation: squash & stretch (feet-anchored), run cycle,
  //     air tilt, scarf spring, blink, invuln flicker ---
  const pm = playerMesh;
  pm.group.position.set(P.x, P.y, 0);
  const tierScale = P.tier >= TIER.BIG ? 1.42 : 1.16;
  const growPulse = P.growAnimT > 0 ? Math.sin(P.growAnimT * 22) * 0.16 : 0;
  pm.group.scale.setScalar((tierScale + growPulse) * (G.activeChar === 'marumi' ? 0.92 : 1));
  pm.cape.visible = P.tier === TIER.CAPE;
  const costume = COSTUMES[save.costume] || COSTUMES[0];
  const activeMesh = G.activeChar === 'marumi' ? companionMesh : playerMesh;
  const idleMesh = G.activeChar === 'marumi' ? playerMesh : companionMesh;
  // controlled character uses playerMesh visuals at P; swap colours so the
  // active sibling looks right (マルミ teal/pink, マルオ costume colours)
  if (G.activeChar === 'marumi') {
    pm.suit.color.set(P.tier === TIER.FIRE ? 0xffffff : 0x2ec4b6);
    pm.capM.color.set(P.tier === TIER.FIRE ? 0xe94f4f : 0xff8fa3);
  } else {
    pm.suit.color.set(P.tier === TIER.FIRE ? 0xffffff : costume.suit);
    pm.capM.color.set(P.tier === TIER.FIRE ? 0xe94f4f : costume.cap);
  }
  void activeMesh; void idleMesh;
  if (P.starT > 0) pm.suit.color.setHSL((tNow * 2.4) % 1, 0.85, 0.62);
  P.squash = lerp(P.squash, 0, dt * 13);
  const stretch = clamp(P.vy * 0.008, -0.16, 0.2) * (P.grounded ? 0 : 1);
  const crouchSquash = P.crouch ? 0.34 : 0;
  const sy = 1 - P.squash - crouchSquash + stretch, sx = 1 + P.squash * 0.75 + crouchSquash * 0.7 - stretch * 0.5;
  pm.body.scale.set(sx, sy, sx);
  pm.body.rotation.y = lerp(pm.body.rotation.y, P.facing > 0 ? -0.4 : Math.PI + 0.4, dt * 14); // face cheated toward camera
  const speedRatio = clamp(Math.abs(P.vx) / TUNING.runSpeed, 0, 1);
  if (P.grounded && speedRatio > 0.08) P.runPhase += dt * (6 + speedRatio * 9);
  const bob = P.grounded ? Math.abs(Math.sin(P.runPhase)) * 0.09 * speedRatio : 0;
  pm.body.position.y = bob;
  G.victoryT = Math.max(0, G.victoryT - dt);
  pm.body.rotation.z = P.spinning ? tNow * 16
    : P.poundState > 0 ? Math.PI
    : P.swimming ? -P.facing * 0.85 + Math.sin(tNow * 6) * 0.12
    : P.climbing ? Math.sin(tNow * 8) * 0.1
    : P.wallDir && !P.grounded ? P.wallDir * 0.32
    : P.skidding ? P.facing * 0.38
    : P.gliding ? -P.facing * 0.5
    : G.victoryT > 0 ? Math.sin(tNow * 10) * 0.12
    : P.grounded
    ? -P.facing * speedRatio * 0.16
    : clamp(-P.vy * 0.012, -0.24, 0.3) * P.facing * -1;
  if (G.victoryT > 0 && P.grounded)
    pm.body.position.y += Math.abs(Math.sin(tNow * 9)) * 0.16;
  pm.feet.forEach((foot, i) => {
    const ph = P.runPhase + i * Math.PI;
    foot.position.x = P.grounded ? Math.sin(ph) * 0.3 * speedRatio + 0.07 : (i ? 0.18 : -0.06);
    foot.position.y = 0.09 + (P.grounded ? Math.max(0, Math.cos(ph)) * 0.17 * speedRatio : 0.06);
    foot.rotation.z = P.grounded ? Math.cos(ph) * 0.35 * speedRatio : (i ? -0.25 : 0.3);
  });
  pm.arms.forEach((arm, i) => {
    arm.rotation.z = P.carry ? -2.9
      : G.victoryT > 0 ? -2.9 + Math.sin(tNow * 12 + i * 2) * 0.35
      : P.swimming ? Math.sin(tNow * 7 + i * Math.PI) * 2.4 - 0.6
      : P.climbing ? Math.sin(tNow * 9 + i * Math.PI) * 1.1 - 2.2
      : P.wallDir && !P.grounded ? (i ? -2.4 : 0.6)
      : P.gliding ? (i ? -1.5 : 1.5)
      : P.grounded
      ? Math.sin(P.runPhase + i * Math.PI) * 0.85 * speedRatio
      : (P.vy > 0 ? -2.5 : -0.75) * (i ? 1 : 0.8);
    arm.rotation.x = (i ? 1 : -1) * (P.grounded ? 0.12 : 0.4);
  });
  pm.legs?.forEach((leg, i) => {
    leg.rotation.z = P.swimming ? Math.sin(tNow * 10 + i * Math.PI) * 0.6
      : P.climbing ? Math.sin(tNow * 9 + i * Math.PI) * 0.5
      : P.crouch ? 0.7
      : P.grounded ? Math.sin(P.runPhase + i * Math.PI) * 0.6 * speedRatio
      : (i ? -0.45 : 0.5);
    leg.position.x = P.crouch ? -0.08 : Math.sin(P.runPhase + i * Math.PI) * 0.14 * speedRatio;
  });
  // face: brows + mouth + head tilt by state
  const determined = speedRatio > 0.72 && P.grounded;
  pm.brows?.forEach((brow, i) => {
    const sd = i ? 1 : -1;
    brow.rotation.x = sd * (G.hurtFaceT > 0 ? -0.5 : determined ? 0.62 : 0.15);
    brow.position.y = G.victoryT > 0 ? 1.34 : 1.3;
  });
  if (pm.mouth) {
    const ms = G.hurtFaceT > 0 ? 0.55 : G.victoryT > 0 ? 1.5
      : determined ? 0.8 : 1;
    pm.mouth.scale.set(ms, ms, ms);
    pm.mouth.rotation.z = G.hurtFaceT > 0 ? 0.5 : Math.PI;
  }
  if (pm.head) pm.head.rotation.z = P.crouch ? 0.18
    : determined ? -0.1 : Math.sin(tNow * 2.2) * 0.03;
  pm.scarfSegs.forEach((seg, i) => {
    const targetY = 0.92 + Math.sin(tNow * 7 - i * 0.9) * 0.055 * (1 + speedRatio)
      + clamp(P.vy * -0.012, -0.14, 0.2) * (i + 1) * 0.55;
    seg.position.y = lerp(seg.position.y, targetY, dt * (10 - i));
    seg.position.x = -0.24 - i * (0.16 + speedRatio * 0.07 + (P.dashT > 0 ? 0.1 : 0));
    seg.rotation.z = Math.sin(tNow * 7 - i) * 0.18;
  });
  P.blinkT -= dt;
  if (P.blinkT < -0.12) P.blinkT = 1.8 + Math.random() * 2.4;
  pm.eyes.forEach(eye => eye.scale.y = P.blinkT < 0 ? 0.12
    : G.hurtFaceT > 0 ? 0.3 : G.victoryT > 0 ? 0.45 : 1);
  pm.bubble.visible = P.shield;
  if (pm.bubbleGlow) pm.bubbleGlow.visible = P.shield;
  if (P.shield) pm.bubble.scale.setScalar(1 + Math.sin(tNow * 4) * 0.05);
  pm.group.visible = G.respawnTimer <= 0 &&
    !(P.invuln > 0 && G.state === 'playing' && Math.floor(tNow * 16) % 2 === 0);
  // blob shadow snapped to the platform below
  let shadowY = null;
  for (const p of nearPlatforms(P.x, 3)) {
    const r = platRect(p);
    if (P.x > r.left - 0.2 && P.x < r.right + 0.2 && r.top <= P.y + 0.05)
      shadowY = Math.max(shadowY ?? -999, r.top);
  }
  if (shadowY !== null && P.y - shadowY < 9) {
    pm.shadow.visible = true;
    pm.shadow.position.set(P.x, shadowY + 0.04, 0.45);
    const hgt = clamp(1 - (P.y - shadowY) / 9, 0.25, 1);
    pm.shadow.scale.setScalar(hgt * 1.15);
    pm.shadow.material.opacity = 0.36 * hgt;
  } else pm.shadow.visible = false;

  // --- camera: lookahead, Y anchored to grounded platform, trauma shake ---
  let targetX, targetY;
  if (G.state === 'title' || G.state === 'select') {
    G.titlePan += dt * 1.1;
    targetX = 6 + Math.sin(G.titlePan * 0.16) * 9;
    targetY = 0.9 + Math.sin(G.titlePan * 0.11) * 0.6;
    P.x = G.camX - 2.7; P.y = level.platforms[0].y; P.facing = 1;
    P.runPhase += dt * 3;
    G.bird.x = P.x + 1.7; G.bird.y = P.y + 2.3 + Math.sin(tNow * 3.2) * 0.3;
    pm.group.position.set(P.x, P.y + Math.abs(Math.sin(tNow * 2.2)) * 0.06, 0);
  } else if (G.state === 'intro' && G.flyover) {
    // stage intro flyover: sweep from ahead back to hero (skippable by tap)
    targetX = P.x + 1.2; targetY = P.y + 2.4;
  } else {
    G.lookX = lerp(G.lookX, P.facing * TUNING.cameraLookahead * (0.35 + speedRatio * 0.65), dt * 2.6);
    targetX = P.x + TUNING.cameraViewWidth * (0.5 - TUNING.cameraPlayerScreenX) * 0.55 + G.lookX;
    if (level.autoscroll) targetX = Math.max(targetX, G.autoCamX);
    const anchorY = G.groundCamY + 1.9 + (P.lookPan || 0);
    targetY = Math.abs(P.y + 1.9 - anchorY) > 4.6 ? P.y + 1.9 : anchorY;
  }
  if (G.movie) { /* updateMovie drives camX/camY */ }
  else {
    G.camX = lerp(G.camX, targetX, 1 - Math.exp(-dt * (G.state === 'intro' ? 2.1 : 5.2)));
    if (level.autoscroll && G.state === 'playing') G.camX = Math.max(G.camX, G.autoCamX);
    G.camY = lerp(G.camY, targetY, 1 - Math.exp(-dt * 3.4));
  }
  G.trauma = Math.max(0, G.trauma - dt * TUNING.shakeDecay);
  const shakeAmp = G.trauma * G.trauma * 0.55;
  const shX = (Math.random() * 2 - 1) * shakeAmp, shY = (Math.random() * 2 - 1) * shakeAmp;
  // dynamic camera: speed/height zoom, fall tilt, landing dip, dash FOV kick
  const camFx = settings.cameraFx !== false && !settings.reducedMotion;
  const bossNear = G.level?.boss?.alive && Math.abs(P.x - G.level.boss.x) < 11;
  const zoomTarget = !camFx ? 0
    : bossNear ? 2.6
    : speedRatio * 1.15 + clamp(-P.vy, 0, 14) * 0.05
      + (P.gliding ? 1.2 : 0) - (P.crouch ? 0.7 : 0);
  G.camZoom = lerp(G.camZoom, zoomTarget, dt * 2.2);
  G.camDip = Math.max(0, G.camDip - dt * 1.4);
  const tiltTarget = camFx && !P.grounded ? clamp(P.vy * 0.0035, -0.045, 0.035) : 0;
  G.camTilt = lerp(G.camTilt, tiltTarget, dt * 3);
  const dipY = Math.sin(Math.min(1, G.camDip / 0.3) * Math.PI) * -0.34;
  camera.position.set(G.camX + shX, G.camY + 2.7 + shY + dipY, CAM_DIST + G.camZoom);
  camera.lookAt(G.camX + shX, G.camY + shY + dipY * 0.6, 0);
  camera.rotation.z += G.camTilt;
  const fovTarget = (G.baseFov || camera.fov) +
    (camFx && speedRatio > 0.85 && P.grounded ? 3.2 : 0) +
    (camFx && Math.abs(P.vx) > 10 ? 4.5 : 0);
  if (Math.abs(camera.fov - fovTarget) > 0.05) {
    camera.fov = lerp(camera.fov, fovTarget, dt * 4);
    camera.updateProjectionMatrix();
  }
  skyDome.position.set(G.camX, G.camY, -40);
  sun.position.set(G.camX + 7, G.camY + 15, 11);
  sun.target.position.set(G.camX, G.camY - 2, 0);
  fill.position.set(G.camX - 9, G.camY + 4, 14);
  fill.target.position.set(G.camX, G.camY, 0);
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
    const maxDpr = LOWFX ? 1 : Math.min(devicePixelRatio || 1, 1.5);
    if (G.fpsEMA < 45 && dprCap > 1) { dprCap = Math.max(1, dprCap - 0.25); resize(); }
    else if (G.fpsEMA > 58 && dprCap < maxDpr) { dprCap = Math.min(maxDpr, dprCap + 0.25); resize(); }
  }
  const tNow = ts / 1000;
  if (G.state === 'intro') {
    G.introTimer -= dt;
    if (G.introTimer <= 0) {
      setState('playing');
      audio.unlock(); playLevelMusic(G.level);
    }
  }
  if (G.movie) updateMovie(dt, tNow);
  if (G.state === 'title' && !G.movie) {
    G.titleIdleT = (G.titleIdleT || 0) + dt;
    if (G.titleIdleT > 25) { G.titleIdleT = 0; startAttract(); }
    // living backdrop: hero strolls, walkers patrol
    const stroll = Math.sin(tNow * 0.45);
    P.x = 7.6 + stroll * 1.6;
    P.facing = Math.cos(tNow * 0.45) >= 0 ? 1 : -1;
    P.vx = P.facing * 1.4; P.grounded = true;
    for (const en of G.level.enemies) {
      if (!en.alive || (en.type !== 'walker' && en.type !== 'shellback')) continue;
      en.x += en.dir * en.speed * dt * 0.7;
      if (en.x < en.minX) { en.x = en.minX; en.dir = 1; }
      if (en.x > en.maxX) { en.x = en.maxX; en.dir = -1; }
    }
  }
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
      `fps ${G.fpsEMA.toFixed(0)} dpr ${dprCap.toFixed(2)} calls ${renderer.info.render.calls} tris ${renderer.info.render.triangles}\n` +
      `pos ${P.x.toFixed(2)},${P.y.toFixed(2)} vel ${P.vx.toFixed(2)},${P.vy.toFixed(2)}\n` +
      `grounded ${P.grounded} coyote ${P.coyote.toFixed(3)} buffer ${P.buffer.toFixed(3)}\n` +
      `state ${G.state} tier ${P.tier} lives ${save.lives} coins ${G.coins} score ${G.score} timeLeft ${Math.ceil(G.timeLeft)}`;
  }
}

// ---------- title backdrop + init ----------
function loadTitleBackdrop() {
  G.level = generateLevel({ world: 1, stage: 1 });
  buildStage(G.level);
  Object.assign(P, { x: 7.6, y: 0, vx: 0, vy: 0, tier: 1, dead: false, carry: null,
    carryKind: null, spinning: false, poundState: 0, starT: 0, invuln: 0 });
  G.goalState = null; G.clearTimer = -1; G.deathTimer = -1; G.items = [];
  G.fireballs = []; G.projectiles = []; G.pSwitchT = 0;
  G.camX = 4; G.camY = 0.9; G.titlePan = 0;
  G.bird = { x: 9.2, y: 2.4, t: 0, fetchT: 0 };
  applyScarfColor();
}
resize();
wireButtons();
wireSettings();
wireEditor();
syncSettingsUI();
applySettings();
loadTitleBackdrop();
setState('title');
requestAnimationFrame(frame);
// shared editor stage via URL hash (#edit=...)
if (location.hash.startsWith('#edit=')) {
  try {
    const d = decodeEditor(decodeURIComponent(location.hash.slice(6)));
    if (!validateEditor(d.grid).length) {
      G.editor = { name: d.name, world: d.world, grid: d.grid, tool: '#' };
      setTimeout(() => {
        toast(`🛠 共有ステージ「${d.name}」を開いたよ！`, 3600);
        startLevel(editorLevel(G.editor));
      }, 350);
    }
  } catch {}
}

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
  version: '4.0.0',
  renderer, scene, camera,
  get state() { return G.state; },
  get player() { return P; },
  get level() { return G.level; },
  get coins() { return G.coins; },
  get gems() { return G.gems; },
  get time() { return G.time; },
  get input() { return input; },
  get pointerCount() { return pointers.size; },
  save: () => save,
  startStage, startEndless, startDaily, startMovie, endMovie, startAttract, stopAttract,
  switchCharacter, startBossRush, startEditorTest, shareEditor, takePhoto,
  editorLevel, ensureEditor, buildEditorUI, checkAchievements,
  get G() { return G; },
  giveItem: kind => giveItem(kind, P.x, P.y),
  setTier: t => { P.tier = t; updateHud(); },
  teleport: (x, y) => { P.x = x; P.y = y; P.vx = 0; P.vy = 0; G.camX = x + 1.2; G.groundCamY = y; },
  hurt: () => hurt(P.x + 1),
  bgmState: () => ({ slot: bgm.currentSlot, playing: !!bgm.current, hurry: bgm.hurry }),
  renderInfo: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles }),
  setInput(patch) {
    if (patch.left !== undefined) keyHeld.left = patch.left;
    if (patch.right !== undefined) keyHeld.right = patch.right;
    if (patch.jump !== undefined) keyHeld.jump = patch.jump;
    if (patch.run !== undefined) keyHeld.run = patch.run;
    if (patch.down !== undefined) keyHeld.down = patch.down;
    if (patch.up !== undefined) keyHeld.up = patch.up;
    if (patch.spin) input.spinQueued = true;
    recomputeInput();
  },
};
