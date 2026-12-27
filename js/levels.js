// ============================================================
// Data-driven level generation: seeded RNG + hand-authored
// setpiece chunks composed along a guaranteed-path spine.
// 48 stages each get a distinct archetype (plains / athletic /
// cave / water / castle / ghost / autoscroll / vertical ...)
// with introduce -> develop -> twist structure. Mechanics follow
// classic side-scroller grammar; layouts/names are original.
// ============================================================
import { TUNING, jumpPhysics } from './tuning.js';

export const WORLDS = [
  { id: 1, name: 'はじまりの空島', sub: 'Grass Sky', feature: 'ブロックと甲羅の基本',
    sky: [0x7ec8f7, 0xd8f3ff], fog: 0xcfeeff, top: 0x58c96b, side: 0x9a6a44, accent: 0xffd93d,
    tempo: 112, scale: [0, 2, 4, 7, 9], root: 261.63, gravityScale: 1 },
  { id: 2, name: '夕焼けキャニオン', sub: 'Sunset Canyon', feature: '風と上昇気流',
    sky: [0xff9a5c, 0xffe3b3], fog: 0xffd9a8, top: 0xe08a4e, side: 0xa85f3a, accent: 0xffe066,
    tempo: 120, scale: [0, 2, 3, 7, 9], root: 293.66, gravityScale: 1 },
  { id: 3, name: 'こおりの雲海', sub: 'Ice Clouds', feature: '滑る床と崩れる足場',
    sky: [0xa8d8f0, 0xeaf7ff], fog: 0xdff2ff, top: 0xeaf6ff, side: 0x8fc3e8, accent: 0x6fd3ff,
    tempo: 104, scale: [0, 2, 4, 7, 11], root: 246.94, gravityScale: 1 },
  { id: 4, name: 'うみかぜ港', sub: 'Sea Breeze Port', feature: '泳ぎと浮き足場',
    sky: [0x4fb3d9, 0xc9f2e4], fog: 0xbdeeda, top: 0xd9b06c, side: 0x8a6238, accent: 0xff8fa3,
    tempo: 116, scale: [0, 2, 4, 7, 9], root: 220.0, gravityScale: 1 },
  { id: 5, name: '雲の工場', sub: 'Cloud Factory', feature: 'ベルトコンベアと大砲',
    sky: [0x8a93c9, 0xe3dcff], fog: 0xd5cffb, top: 0x9aa3b8, side: 0x5d6478, accent: 0xffb84d,
    tempo: 128, scale: [0, 3, 5, 7, 10], root: 196.0, gravityScale: 1 },
  { id: 6, name: '星ふる遺跡', sub: 'Star Ruins', feature: '低重力と総まとめ',
    sky: [0x2b2a5e, 0x7a6fd0], fog: 0x5a54a8, top: 0x8f86c9, side: 0x4a4478, accent: 0xffe98a,
    tempo: 100, scale: [0, 2, 3, 7, 8], root: 174.61, gravityScale: 0.72 },
];

export const STAGES_PER_WORLD = 8;
export const TOTAL_STAGES = WORLDS.length * STAGES_PER_WORLD;

// Archetype per stage (distinct for all 48). kind drives generation.
export const ARCHETYPES = [
  // world 1
  ['plains', 'はじまりの平原'], ['blocks', 'ブロックの丘'], ['athletic', '空のアスレチック'],
  ['cave', 'ほらあな探検'], ['shell', '甲羅ボウリング'], ['pipe', '土管の庭'],
  ['vertical', '雲のぼり'], ['castle', 'ボスの砦'],
  // world 2
  ['wind', '風の谷'], ['athletic', '夕焼けアスレチック'], ['cave', '夕闇の洞窟'],
  ['autoscroll', '雲流れの道'], ['thrower', '投げ手の崖'], ['vertical', '峡谷のぼり'],
  ['ghost', 'ゆうれい屋敷'], ['castle', '夕焼けの砦'],
  // world 3
  ['ice', 'つるつる平原'], ['cave', '氷の洞窟'], ['athletic', '氷柱アスレチック'],
  ['water', '氷の下の湖'], ['shell', '氷上ボウリング'], ['autoscroll', '吹雪の道'],
  ['vertical', '氷壁のぼり'], ['castle', '氷の砦'],
  // world 4
  ['water', '港の入り江'], ['athletic', 'マスト渡り'], ['pipe', '土管の港'],
  ['water', '深海ダイブ'], ['ghost', '霧の幽霊船'], ['wind', '海風キャニオン'],
  ['autoscroll', '潮流クルーズ'], ['castle', '海賊の砦'],
  // world 5
  ['factory', 'コンベア工場'], ['cannon', '大砲ライン'], ['cave', '地下プラント'],
  ['athletic', '歯車アスレチック'], ['pswitch', 'Pスイッチ工場'], ['vertical', '煙突のぼり'],
  ['ghost', '廃工場の影'], ['castle', '工場長の砦'],
  // world 6
  ['athletic', '星空アスレチック'], ['ghost', '星ふる屋敷'], ['water', '月明かりの湖'],
  ['castle', '溶岩の回廊'], ['vertical', '天の塔'], ['autoscroll', '流星の道'],
  ['pswitch', '星のPスイッチ'], ['castle', '魔王の城'],
].map(([kind, name], i) => ({ kind, name, world: Math.floor(i / 8) + 1, stage: i % 8 + 1 }));

export function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ENEMY_POOLS = {
  plains: ['walker', 'walker', 'shellback'],
  blocks: ['walker', 'shellback', 'winged'],
  athletic: ['flyer', 'winged', 'hopper'],
  cave: ['walker', 'skeleton', 'plant'],
  shell: ['shellback', 'walker', 'shellback'],
  pipe: ['plant', 'walker', 'shellback'],
  vertical: ['flyer', 'hopper', 'winged'],
  castle: ['walker', 'thrower', 'skeleton'],
  wind: ['flyer', 'chaser', 'winged'],
  autoscroll: ['walker', 'flyer', 'shellback'],
  thrower: ['thrower', 'walker', 'cloud'],
  ghost: ['ghost', 'skeleton', 'ghost'],
  ice: ['walker', 'shellback', 'spiky'],
  water: ['fish', 'fish', 'hopper'],
  factory: ['walker', 'spiky', 'thrower'],
  cannon: ['walker', 'shellback', 'thrower'],
  pswitch: ['walker', 'shellback', 'plant'],
};
const PLAT_POOLS = {
  plains: ['normal', 'normal', 'oneway'],
  blocks: ['normal', 'normal', 'solid'],
  athletic: ['moving', 'oneway', 'donut', 'seesaw'],
  cave: ['normal', 'solid', 'crumble'],
  shell: ['normal', 'normal', 'oneway'],
  pipe: ['normal', 'solid', 'oneway'],
  vertical: ['oneway', 'moving', 'line', 'donut'],
  castle: ['solid', 'normal', 'rotating'],
  wind: ['moving', 'oneway', 'normal'],
  autoscroll: ['normal', 'oneway', 'moving'],
  thrower: ['normal', 'solid', 'oneway'],
  ghost: ['normal', 'oneway', 'crumble'],
  ice: ['ice', 'crumble', 'normal'],
  water: ['buoyant', 'oneway', 'normal'],
  factory: ['conveyor', 'moving', 'solid'],
  cannon: ['solid', 'normal', 'conveyor'],
  pswitch: ['normal', 'solid', 'oneway'],
};

function plat(x, y, w, type = 'normal', extra = {}) {
  return { x, y, w, h: type === 'solid' ? 1.6 : 0.95, type, ox: 0, oy: 0, ...extra };
}

export function generateLevel({ world = 1, stage = 1, mode = 'stage', seed = null } = {}) {
  const W = WORLDS[world - 1];
  const isBoss = mode === 'stage' && stage === STAGES_PER_WORLD;
  const arch = mode === 'stage' ? ARCHETYPES[(world - 1) * 8 + stage - 1]
    : ARCHETYPES[((seed ?? 7) % 48 + 48) % 48];
  const kind = isBoss ? 'castle' : arch.kind;
  const rng = mulberry32(seed ?? hashSeed(`maruo-w${world}-s${stage}-${mode}`));
  const diff = mode === 'endless' ? 0.55
    : ((world - 1) / 5) * 0.6 + ((stage - 1) / 7) * 0.4;
  const count = mode === 'endless' ? 300
    : isBoss ? 24 + world * 2
    : 27 + stage * 2 + world * 2;

  const platforms = [], coins = [], gems = [], enemies = [], blocks = [],
    springs = [], spikes = [], checkpoints = [], windZones = [], prompts = [],
    pipes = [], doors = [], vines = [], waterZones = [], lavaZones = [],
    firebars = [], cannons = [], rings = [], pBlocks = [], items = [];
  const addCoin = (x, y, extra = {}) => coins.push({ x, y, taken: false, ...extra });
  const addBlock = (x, y, type, extra = {}) =>
    blocks.push({ x, y, type, used: false, broken: false, bumpT: 0, ...extra });
  const addEnemy = (type, x, y, minX, maxX, extra = {}) => enemies.push({
    type, x, y, baseY: y, minX, maxX, dir: -1, phase: rng() * 6.28,
    hp: 1, alive: true, vx: 0, vy: 0, state: 'walk', t: rng() * 2, ...extra });

  // start island (long flat runway: teaches run)
  let x = -4, y = 0;
  platforms.push(plat(x, y, 11));
  const start = { x: 0, y: 0 };
  x += 11;
  let sinceCheckpoint = 0, springNext = false, variant = 0;
  const spine = [platforms[0]];

  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    let gap = 1.3 + rng() * (0.9 + 1.2 * diff);
    let dy = (rng() * 2 - 1) * (1.1 + 0.9 * diff);
    if (kind === 'vertical') { dy = 0.7 + rng() * 1.15; gap = 1.1 + rng() * 1.1; }
    if (kind === 'athletic' || kind === 'autoscroll') gap += 0.35;
    if (springNext) { dy = 2.6 + rng() * 0.8; gap = 1.2 + rng() * 0.8; }
    else {
      dy = Math.max(-2.4, Math.min(1.9, dy));
      if (dy > 1.1) gap = Math.min(gap, 2.3);
    }
    gap = Math.min(gap, 3.15);
    if (world === 1 && stage === 1 && mode === 'stage' && i < 5) {
      gap = 1.15 + i * 0.22; dy = [0, 0.4, -0.2, 0.5, 0][i];
    }
    const w = last ? 11 : Math.max(2.4, 4.1 - diff * 1.2 + rng() * 1.6);
    const nx = x + gap;
    let ny = y + dy;
    if (kind !== 'vertical') ny = Math.max(-6, Math.min(13, ny));
    else ny = Math.min(60, ny);

    let type = 'normal'; const extra = {};
    const featureOn = !(world === 1 && stage === 1 && i < 6);
    if (!last && sinceCheckpoint >= 7) type = 'normal';
    else if (!last && featureOn && rng() < 0.42) {
      const pool = PLAT_POOLS[kind] || PLAT_POOLS.plains;
      type = pool[Math.floor(rng() * pool.length)];
      if (world === 3 && rng() < 0.3) type = rng() < 0.5 ? 'ice' : 'crumble';
      if (world === 5 && rng() < 0.25) type = 'conveyor';
      if (world === 4 && rng() < 0.2) type = 'buoyant';
    }
    if (type === 'moving' || type === 'buoyant' || type === 'line') Object.assign(extra, {
      moveAxis: type === 'line' ? (rng() < 0.5 ? 'x' : 'y') : (rng() < 0.55 ? 'y' : 'x'),
      moveAmp: 0.9 + rng() * 0.9, movePeriod: 2.6 + rng() * 1.6, phase: rng() * 6.28 });
    if (type === 'conveyor') extra.dir = rng() < 0.7 ? 1 : -1;
    if (type === 'seesaw') extra.tilt = 0;
    if (type === 'rotating') Object.assign(extra, { rotR: 1.6, rotSpeed: 0.9, phase: rng() * 6.28 });

    const p = plat(nx, ny, type === 'normal' && sinceCheckpoint >= 7 ? Math.max(w, 4.8) : w, type, extra);
    platforms.push(p); spine.push(p);
    springNext = false;
    const cx = nx + p.w / 2;

    // coin arc over gap (guides jump trajectory) or line / ring
    const coinRoll = rng();
    if (coinRoll < 0.62) {
      const n = 3 + Math.floor(rng() * 2);
      for (let c = 0; c < n; c++) {
        const t = n === 1 ? 0.5 : c / (n - 1);
        addCoin(x + gap * (0.15 + 0.7 * t), Math.max(y, ny) + 1.2 + Math.sin(t * Math.PI) * 1.2);
      }
    } else if (coinRoll < 0.8 && p.w > 3) {
      for (let c = 0; c < 4; c++) addCoin(nx + 0.7 + c * 0.75, ny + 1.0);
    } else if (coinRoll < 0.88) { // coin ring (risk detour)
      for (let c = 0; c < 8; c++) {
        const a = c / 8 * Math.PI * 2;
        addCoin(cx + Math.cos(a) * 1.15, ny + 2.6 + Math.sin(a) * 1.15);
      }
    }

    sinceCheckpoint++;
    if (sinceCheckpoint >= 8 && !last) {
      checkpoints.push({ x: cx, y: ny, id: checkpoints.length, active: false });
      sinceCheckpoint = 0;
    }

    // ---- setpiece chunks (introduce -> develop -> twist) ----
    const phase = i / count;
    const chunkRoll = rng();
    if (!last && i > 1 && type === 'normal' && p.w > 3.4 && chunkRoll < 0.30) {
      const which = Math.floor(rng() * 6);
      const by = ny + 2.85; // block row height (head-hit)
      if (which === 0) { // gift + bricks row
        addBlock(cx - 1.05, by, 'brick'); addBlock(cx, by, 'gift', { variant: variant++ });
        addBlock(cx + 1.05, by, 'brick');
        if (phase > 0.4) addBlock(cx, by + 2.1, 'coin');
      } else if (which === 1) { // staircase up + coin trail
        for (let sIdx = 0; sIdx < 3; sIdx++)
          platforms.push(plat(nx + 0.4 + sIdx * 0.95, ny + 0.85 * (sIdx + 1), 0.95, 'solid', { deco: true }));
        addCoin(cx + 0.6, ny + 3.6); addCoin(cx + 1.5, ny + 3.9);
      } else if (which === 2) { // pipe with plant
        pipes.push({ x: cx, y: ny, h: 1.5 + (i % 3) * 0.55, warp: null });
        if (phase > 0.25 && kind !== 'plains')
          addEnemy('plant', cx, ny + 1.5 + (i % 3) * 0.55, cx, cx);
      } else if (which === 3) { // note block + high coins
        addBlock(cx, ny + 1.05, 'note');
        for (let c = 0; c < 3; c++) addCoin(cx - 0.8 + c * 0.8, ny + 4.6);
      } else if (which === 4) { // multi-coin / hidden / pow rotation
        const t = ['multi', 'hidden', 'pow', 'onoff', 'pswitch'][Math.floor(rng() * 5)];
        addBlock(cx, by, t, t === 'hidden' ? { contents: rng() < 0.5 ? 'oneup' : 'star' } : {});
        if (t === 'pswitch' || kind === 'pswitch') {
          for (let c = 0; c < 5; c++) addCoin(cx - 2 + c, ny + 1.0, { pCoin: true });
          for (let c = 0; c < 4; c++) pBlocks.push({ x: cx - 1.5 + c, y: ny + 3.9, taken: false });
        }
        if (t === 'onoff') for (let c = 0; c < 3; c++)
          addBlock(cx + 2.2 + c * 1.05, ny + 2.85, 'onoffSolid', { on: true });
      } else { // cracked floor over coin pit (ground-pound secret)
        addBlock(cx, ny + 0.5, 'cracked');
        addBlock(cx + 1.05, ny + 0.5, 'cracked');
        addCoin(cx + 0.5, ny + 2.2);
      }
    }
    // vine to a high coin ledge
    if (!last && i > 3 && rng() < 0.07 && type === 'normal') {
      vines.push({ x: cx, y: ny, h: 4.6 });
      platforms.push(plat(cx - 1.1, ny + 4.6, 2.6, 'oneway', { deco: true }));
      addCoin(cx - 0.5, ny + 5.6); addCoin(cx + 0.5, ny + 5.6);
    }
    // updraft ring (scarf system)
    if (!last && (kind === 'wind' || kind === 'athletic' || world === 2) && rng() < 0.16)
      rings.push({ x: x + gap / 2, y: Math.max(y, ny) + 2.4, taken: false });

    if (!last && rng() < 0.09 && type === 'normal' && stage >= 2 || (!last && kind === 'athletic' && rng() < 0.06)) {
      springs.push({ x: nx + p.w - 0.55, y: ny });
      springNext = true;
    }
    if (!last && type === 'normal' && p.w > 4.2 && sinceCheckpoint !== 0 && diff > 0.15 && rng() < 0.22)
      spikes.push({ x: cx - 0.5, y: ny, w: 1.0 });

    // ---- enemies in designed patterns ----
    const pool = ENEMY_POOLS[kind] || ENEMY_POOLS.plains;
    if (!last && i > 1 && sinceCheckpoint !== 0 && rng() < 0.40 + diff * 0.2) {
      const et = pool[Math.floor(rng() * pool.length)];
      if (et === 'shellback' && rng() < 0.5 && p.w > 4.6) {
        // shell bowling setup: shellback + walker line
        addEnemy('shellback', nx + 1.0, ny, nx + 0.45, nx + p.w - 0.45);
        addEnemy('walker', nx + p.w - 1.4, ny, nx + 0.45, nx + p.w - 0.45);
        if (p.w > 5.4) addEnemy('walker', nx + p.w - 2.3, ny, nx + 0.45, nx + p.w - 0.45);
      } else if (et === 'walker' && rng() < 0.35 && p.w > 4.4) {
        addEnemy('walker', nx + 1.2, ny, nx + 0.45, nx + p.w - 0.45);
        addEnemy('walker', nx + p.w - 1.2, ny, nx + 0.45, nx + p.w - 0.45, { dir: 1 });
      } else if (et === 'plant') {
        pipes.push({ x: cx, y: ny, h: 1.6, warp: null });
        addEnemy('plant', cx, ny + 1.6, cx, cx);
      } else if (et === 'cloud') {
        addEnemy('cloud', cx, ny + 3.4, nx - 2, nx + p.w + 2);
      } else if (et === 'fish') {
        addEnemy('fish', cx, ny - 1.2, nx, nx + p.w);
      } else if (et === 'ghost' || et === 'skeleton' || et === 'thrower' ||
                 et === 'spiky' || et === 'chaser' || et === 'flyer' ||
                 et === 'hopper' || et === 'winged' || et === 'shellback' || et === 'walker') {
        addEnemy(et, cx, et === 'flyer' || et === 'chaser' ? ny : ny,
          nx + 0.45, nx + p.w - 0.45);
      }
    }
    // crusher / cannon / firebar hazards by archetype
    if (!last && (kind === 'castle' || kind === 'factory') && rng() < 0.16)
      addEnemy('crusher', cx, ny + 4.4, cx, cx, { baseY: ny + 4.4, floorY: ny });
    if (!last && (kind === 'cannon' || kind === 'factory' || world === 5) && rng() < 0.18)
      cannons.push({ x: nx + p.w - 0.5, y: ny, t: rng() * 2.4, dir: -1 });
    if (!last && kind === 'castle' && rng() < 0.20)
      firebars.push({ x: cx, y: ny + 1.7, len: 2.1, speed: (rng() < 0.5 ? 1 : -1) * (0.9 + diff * 0.5), phase: rng() * 6.28 });

    // wind zones
    if ((world === 2 || world === 6 || kind === 'wind') && i % 9 === 4 && !last) {
      const updraft = rng() < 0.45;
      windZones.push({ x: nx - gap, y: ny - 1, w: gap + p.w + 2, h: 7,
        ax: updraft ? 0 : (rng() < 0.75 ? 5.5 : -4.5), ay: updraft ? 26 : 0, updraft });
    }
    x = nx + p.w; y = ny;
  }

  const goalPlat = spine[spine.length - 1];
  const goal = mode === 'endless' ? null
    : { x: goalPlat.x + goalPlat.w - 2.2, y: goalPlat.y, poleH: 6.2 };
  let boss = null;
  if (isBoss) {
    boss = { type: 'boss', x: goalPlat.x + 4.6, y: goalPlat.y, baseY: goalPlat.y,
      minX: goalPlat.x + 0.8, maxX: goalPlat.x + goalPlat.w - 0.8, dir: -1,
      phase: 0, hp: 3, alive: true, vx: 0, vy: 0, state: 'walk', t: 0 };
    enemies.push(boss);
    checkpoints.push({ x: goalPlat.x + 0.7, y: goalPlat.y, id: checkpoints.length, active: false });
    // boss arena blocks: gift + pow help
    addBlock(goalPlat.x + 1.6, goalPlat.y + 2.85, 'gift', { variant: 0 });
  }

  // water / lava bodies by archetype
  if (kind === 'water') {
    const midY = spine[Math.floor(spine.length / 2)].y;
    waterZones.push({ x: spine[3].x, y: midY - 3.4, w: x - spine[3].x, h: 4.6, surfaceY: midY + 1.2 });
    for (let i = 0; i < 6; i++) {
      const p = spine[4 + Math.floor(rng() * (spine.length - 8))];
      addEnemy('fish', p.x + p.w / 2, midY - 1.6, p.x - 3, p.x + p.w + 3);
    }
  }
  if (kind === 'castle') {
    for (let i = 6; i < spine.length - 2; i += 7) {
      const p = spine[i];
      lavaZones.push({ x: p.x + p.w + 0.2, y: p.y - 3.2, w: 3.4, h: 1.6 });
    }
  }
  // cave ceiling (solid slabs overhead, gaps for jumps)
  if (kind === 'cave' || kind === 'ghost') {
    for (let i = 2; i < spine.length - 1; i += 2) {
      const p = spine[i];
      platforms.push(plat(p.x - 0.4, p.y + 5.4, p.w + 0.8, 'solid', { ceiling: true, h: 1.2 }));
    }
  }
  // ghost doors (teleport pairs) + fake-wall shortcut
  if (kind === 'ghost') {
    for (const frac of [0.3, 0.62]) {
      const p = spine[Math.floor(spine.length * frac)];
      const q = spine[Math.min(spine.length - 2, Math.floor(spine.length * (frac + 0.18)))];
      doors.push({ x: p.x + p.w / 2, y: p.y, tx: q.x + q.w / 2, ty: q.y });
      doors.push({ x: q.x + q.w / 2, y: q.y, tx: p.x + p.w / 2, ty: p.y });
    }
  }

  // ---- bonus sub-area (pipe warp): coin room far below ----
  let bonus = null;
  if (mode !== 'endless') {
    const bx = 4000 + world * 100 + stage, by = -60;
    bonus = { x: bx, y: by };
    platforms.push(plat(bx - 2, by, 17, 'solid', { bonus: true, h: 1.2 }));
    platforms.push(plat(bx - 2, by + 6.4, 17, 'solid', { bonus: true, ceiling: true, h: 1.2 }));
    platforms.push(plat(bx - 3.2, by + 3, 1.2, 'solid', { bonus: true, h: 7 }));
    platforms.push(plat(bx + 15, by + 3, 1.2, 'solid', { bonus: true, h: 7 }));
    for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++)
      addCoin(bx + 1.5 + c * 1.35, by + 1.3 + r * 1.25, { bonus: true });
    addBlock(bx + 4, by + 2.85, 'gift', { variant: 1, bonus: true });
    addBlock(bx + 8, by + 2.85, 'multi', { bonus: true });
    pipes.push({ x: bx + 12.6, y: by, h: 1.6, warp: 'exit', bonus: true });
    // entrance pipe on the main route (~35%)
    const ep = spine[Math.floor(spine.length * 0.35)];
    pipes.push({ x: ep.x + ep.w - 0.9, y: ep.y, h: 1.7, warp: 'bonus' });
    bonus.entrance = { x: ep.x + ep.w - 0.9, y: ep.y };
    bonus.spawn = { x: bx + 1.2, y: by };
  }

  // ---- originals: parcel + mailbox, stamp, key/secret exit ----
  let parcel = null, mailbox = null, stamp = null, key = null, keyhole = null;
  if (mode === 'stage' && stage % 2 === 1 && !isBoss) {
    const pp = spine[Math.floor(spine.length * 0.18)];
    parcel = { x: pp.x + pp.w / 2, y: pp.y, state: 'idle', vx: 0, vy: 0 };
    mailbox = { x: goalPlat.x + 1.4, y: goalPlat.y, delivered: false };
  }
  if (mode !== 'endless') {
    const sp = spine[Math.floor(spine.length * 0.72)];
    stamp = { x: sp.x + sp.w / 2, y: sp.y + 3.9, taken: false }; // high risk detour
    platforms.push(plat(sp.x + sp.w / 2 - 0.8, sp.y + 2.7, 1.6, 'oneway', { deco: true }));
  }
  const hasSecret = mode === 'stage' && [3, 5, 6].includes(stage) && !isBoss;
  if (hasSecret) {
    const kp = spine[Math.floor(spine.length * 0.55)];
    key = { x: kp.x + kp.w / 2, y: kp.y + 2.6, taken: false };
    const dp = spine[Math.floor(spine.length * 0.86)];
    keyhole = { x: dp.x + dp.w / 2, y: dp.y };
  }
  // star item hidden in a block on some stages + 1UP gift variant
  if (mode === 'stage' && stage % 3 === 0) {
    const p = spine[Math.floor(spine.length * 0.45)];
    addBlock(p.x + p.w / 2, p.y + 2.85, 'gift', { variant: 0, contents: 'star' });
  }

  // 3 gems (star coins) at risk/reward spots
  if (mode !== 'endless') {
    for (const frac of [0.25, 0.55, 0.85]) {
      const p = spine[Math.min(spine.length - 2, Math.max(1, Math.floor(spine.length * frac)))];
      gems.push({ x: p.x + p.w / 2, y: p.y + 2.5, taken: false });
    }
  }

  // 1-1 teaching setpieces (first 30s: run, block, stomp, shell, pipe)
  if (world === 1 && stage === 1 && mode === 'stage') {
    addBlock(5.2, 2.85, 'gift', { variant: 0 });
    addBlock(13.6, spine[1].y + 2.85, 'brick');
    addBlock(14.65, spine[1].y + 2.85, 'coin');
    addBlock(15.7, spine[1].y + 2.85, 'brick');
    addEnemy('walker', 8.6, 0, 6.5, 10.4);
    const p3 = spine[3];
    addEnemy('shellback', p3.x + 1.4, p3.y, p3.x + 0.4, p3.x + p3.w - 0.4);
    prompts.push(
      { x: 1.5, text: '◀ ▶ あるく／Bボタン長押しでダッシュ！' },
      { x: 4.2, text: 'ブロックを下からたたこう！' },
      { x: 8.0, text: '敵は上からふめるよ' },
      { x: 13.0, text: 'れんがは大きくなると壊せる' },
      { x: 20.0, text: '甲羅はふんで→蹴る／Bで持てる' },
      { x: 34.0, text: '土管の上で▼＝ボーナス部屋' },
      { x: 60.0, text: '旗のてっぺんをねらおう！' });
  } else if (mode === 'stage') {
    prompts.push({ x: 6, text: `${arch.name}：${W.feature}` });
    if (kind === 'water') prompts.push({ x: 16, text: '水中はジャンプ連打で泳ぐ' });
    if (kind === 'ghost') prompts.push({ x: 16, text: 'ドアの前で▲／おばけは背を向けると動く' });
    if (kind === 'autoscroll') prompts.push({ x: 10, text: '画面が進む！置いていかれないで' });
  }

  const length = x;
  const parTime = Math.round(length / 5.0);
  return {
    world, stage, mode, seed: seed ?? hashSeed(`maruo-w${world}-s${stage}-${mode}`),
    name: mode === 'endless' ? 'エンドレス' : mode === 'daily' ? 'デイリーチャレンジ'
      : `${world}-${stage}${isBoss ? ' ボス' : ''}`,
    archetype: arch, kind, theme: W, gravityScale: W.gravityScale, isBoss,
    autoscroll: kind === 'autoscroll' && mode !== 'endless',
    platforms, coins, gems, enemies, blocks, springs, spikes, checkpoints,
    windZones, prompts, pipes, doors, vines, waterZones, lavaZones, firebars,
    cannons, rings, pBlocks, items, parcel, mailbox, stamp, key, keyhole, bonus,
    start, goal, boss, length, parTime,
    timeLimit: mode === 'endless' ? 0 : Math.round(parTime * 2.4 + 90),
    killY: -16,
  };
}

export function dailyLevel(date = new Date()) {
  const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  const world = 1 + (hashSeed(key) % WORLDS.length);
  return { ...generateLevel({ world, stage: 5, mode: 'daily', seed: hashSeed('daily-' + key) }),
    dailyKey: key };
}

/** Reachability / fairness validation. Returns list of problems ([] = ok). */
export function validateLevel(level) {
  const problems = [];
  const phys = jumpPhysics(level.gravityScale);
  const plats = level.platforms.filter(p => !p.bonus && !p.ceiling && !p.deco)
    .sort((a, b) => a.x - b.x);
  if (!plats.length) problems.push('no platforms');
  const springXs = level.springs.map(s => s.x);
  for (let i = 1; i < plats.length; i++) {
    const a = plats[i - 1], b = plats[i];
    const gap = b.x - (a.x + a.w);
    const rise = b.y - a.y;
    if (gap < -0.01) continue; // overlapping deco/solid chunk
    const hasSpring = springXs.some(sx => sx >= a.x && sx <= a.x + a.w);
    const moveHelp = (a.moveAmp || 0) + (b.moveAmp || 0);
    if (gap - moveHelp > phys.maxRunGap + 0.05)
      problems.push(`gap ${gap.toFixed(2)} too wide before platform ${i} (x=${b.x.toFixed(1)})`);
    const maxRise = hasSpring ? 3.6 : TUNING.jumpHeight * 0.68;
    if (rise - moveHelp > maxRise)
      problems.push(`rise ${rise.toFixed(2)} too high before platform ${i} (x=${b.x.toFixed(1)})`);
    if (b.w < 2.2) problems.push(`platform ${i} too narrow (${b.w})`);
  }
  if (level.mode !== 'endless') {
    if (!level.goal) problems.push('no goal');
    if (level.gems.length !== 3) problems.push(`expected 3 gems, got ${level.gems.length}`);
    if (!level.stamp) problems.push('no stamp');
    if (!level.bonus) problems.push('no bonus sub-area');
    if (!level.blocks.some(b => b.type === 'gift')) problems.push('no gift block');
    if (level.isBoss && !level.boss) problems.push('boss stage without boss');
    if (!(level.timeLimit > level.parTime)) problems.push('time limit too tight');
  }
  const arch = ARCHETYPES[(level.world - 1) * 8 + level.stage - 1];
  if (level.mode === 'stage' && level.archetype !== arch) problems.push('archetype mismatch');
  return problems;
}
