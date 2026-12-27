// ============================================================
// Data-driven level generation: seeded RNG + chunk templates,
// guaranteed-path construction (every required jump is inside the
// validated envelope), reachability validator used by tests.
// 6 worlds x 8 stages = 48 stages + endless + daily challenge.
// ============================================================
import { TUNING, jumpPhysics } from './tuning.js';

export const WORLDS = [
  { id: 1, name: 'はじまりの空島', sub: 'Grass Sky', feature: 'スプリングと動く足場',
    sky: [0x7ec8f7, 0xd8f3ff], fog: 0xcfeeff, top: 0x58c96b, side: 0x9a6a44, accent: 0xffd93d,
    tempo: 112, scale: [0, 2, 4, 7, 9], root: 261.63, gravityScale: 1 },
  { id: 2, name: '夕焼けキャニオン', sub: 'Sunset Canyon', feature: '風と上昇気流',
    sky: [0xff9a5c, 0xffe3b3], fog: 0xffd9a8, top: 0xe08a4e, side: 0xa85f3a, accent: 0xffe066,
    tempo: 120, scale: [0, 2, 3, 7, 9], root: 293.66, gravityScale: 1 },
  { id: 3, name: 'こおりの雲海', sub: 'Ice Clouds', feature: '滑る床と崩れる足場',
    sky: [0xa8d8f0, 0xeaf7ff], fog: 0xdff2ff, top: 0xeaf6ff, side: 0x8fc3e8, accent: 0x6fd3ff,
    tempo: 104, scale: [0, 2, 4, 7, 11], root: 246.94, gravityScale: 1 },
  { id: 4, name: 'うみかぜ港', sub: 'Sea Breeze Port', feature: '浮き沈みする足場',
    sky: [0x4fb3d9, 0xc9f2e4], fog: 0xbdeeda, top: 0xd9b06c, side: 0x8a6238, accent: 0xff8fa3,
    tempo: 116, scale: [0, 2, 4, 7, 9], root: 220.0, gravityScale: 1 },
  { id: 5, name: '雲の工場', sub: 'Cloud Factory', feature: 'ベルトコンベアと磁石',
    sky: [0x8a93c9, 0xe3dcff], fog: 0xd5cffb, top: 0x9aa3b8, side: 0x5d6478, accent: 0xffb84d,
    tempo: 128, scale: [0, 3, 5, 7, 10], root: 196.0, gravityScale: 1 },
  { id: 6, name: '星ふる遺跡', sub: 'Star Ruins', feature: '低重力と総まとめ',
    sky: [0x2b2a5e, 0x7a6fd0], fog: 0x5a54a8, top: 0x8f86c9, side: 0x4a4478, accent: 0xffe98a,
    tempo: 100, scale: [0, 2, 3, 7, 8], root: 174.61, gravityScale: 0.72 },
];

export const STAGES_PER_WORLD = 8;
export const TOTAL_STAGES = WORLDS.length * STAGES_PER_WORLD;

// --- seeded RNG (mulberry32) + string hash for daily seeds ---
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

const PICKUP_TYPES = ['shield', 'magnet', 'springShoes', 'glide'];
const ENEMY_BY_WORLD = [
  ['walker', 'walker', 'flyer'],
  ['walker', 'flyer', 'hopper'],
  ['walker', 'spiky', 'hopper'],
  ['flyer', 'hopper', 'chaser'],
  ['spiky', 'chaser', 'flyer'],
  ['chaser', 'spiky', 'hopper', 'flyer'],
];

function plat(x, y, w, type = 'normal', extra = {}) {
  return { x, y, w, h: 0.95, type, ox: 0, oy: 0, ...extra };
}

/**
 * Generate one stage. mode: 'stage' | 'endless' | 'daily'
 * Guaranteed path: gap <= 3.1u (<=80% max jump), rise <= 1.9u
 * (spring-assisted rise <= 3.4u only where a spring is placed).
 */
export function generateLevel({ world = 1, stage = 1, mode = 'stage', seed = null } = {}) {
  const W = WORLDS[world - 1];
  const isBoss = mode === 'stage' && stage === STAGES_PER_WORLD;
  const rng = mulberry32(seed ?? hashSeed(`skyhop-w${world}-s${stage}-${mode}`));
  const diff = mode === 'endless' ? 0.55
    : ((world - 1) / 5) * 0.6 + ((stage - 1) / 7) * 0.4; // 0..1 sawtooth-ish ramp
  const count = mode === 'endless' ? 320
    : isBoss ? 26 + world * 2
    : 30 + stage * 3 + world * 2; // ~35..62 platforms => 45–100s stages

  const platforms = [], coins = [], gems = [], enemies = [], pickups = [],
    springs = [], spikes = [], checkpoints = [], windZones = [], prompts = [];

  let x = -4, y = 0;
  platforms.push(plat(x, y, 9)); // start island
  const start = { x: 0, y: 0 };
  x += 9;
  let sinceCheckpoint = 0, pickupIdx = Math.floor(rng() * PICKUP_TYPES.length);
  let springNext = false;

  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    // --- gap & height (validated envelope) ---
    let gap = 1.3 + rng() * (0.9 + 1.15 * diff);
    let dy = (rng() * 2 - 1) * (1.1 + 0.9 * diff);
    if (springNext) { dy = 2.6 + rng() * 0.8; gap = 1.2 + rng() * 0.8; }
    else {
      dy = Math.max(-2.3, Math.min(1.9, dy));
      if (dy > 1.1) gap = Math.min(gap, 2.3); // high jump => shorter gap
    }
    gap = Math.min(gap, 3.1);
    // gentle intro: first jumps are tiny (teach by doing)
    if (world === 1 && stage === 1 && i < 4) { gap = 1.2 + i * 0.25; dy = i % 2 ? 0.5 : -0.3; }
    const w = last ? 10 : Math.max(2.3, 3.9 - diff * 1.25 + rng() * 1.5);
    const nx = x + gap, ny = Math.max(-6, Math.min(14, y + dy));

    // --- platform type by world feature (introduced gradually) ---
    let type = 'normal'; const extra = {};
    const featureOn = stage >= 2 || world > 1 || mode !== 'stage';
    const roll = rng();
    if (!last && sinceCheckpoint >= 7) {
      type = 'normal'; // checkpoint island is always safe & wide
    } else if (!last && featureOn && roll < 0.30) {
      if (world === 1) { type = roll < 0.15 ? 'moving' : 'oneway'; }
      else if (world === 2) { type = roll < 0.15 ? 'moving' : 'oneway'; }
      else if (world === 3) { type = roll < 0.16 ? 'crumble' : 'ice'; }
      else if (world === 4) { type = roll < 0.18 ? 'buoyant' : 'oneway'; }
      else if (world === 5) { type = roll < 0.18 ? 'conveyor' : 'moving'; }
      else { type = ['moving', 'crumble', 'conveyor', 'oneway'][Math.floor(rng() * 4)]; }
    }
    if (type === 'moving') Object.assign(extra, {
      moveAxis: rng() < 0.55 ? 'y' : 'x', moveAmp: 0.9 + rng() * 0.9,
      movePeriod: 2.6 + rng() * 1.6, phase: rng() * Math.PI * 2 });
    if (type === 'buoyant') Object.assign(extra, {
      moveAxis: 'y', moveAmp: 0.45 + rng() * 0.35,
      movePeriod: 2.2 + rng() * 1.2, phase: rng() * Math.PI * 2 });
    if (type === 'conveyor') extra.dir = rng() < 0.7 ? 1 : -1;

    const p = plat(nx, ny, type === 'normal' && sinceCheckpoint >= 7 ? Math.max(w, 4.6) : w, type, extra);
    platforms.push(p);
    springNext = false;

    // --- coins: arc over the gap or a line on the platform ---
    if (rng() < 0.75) {
      const n = 3 + Math.floor(rng() * 3);
      for (let c = 0; c < n; c++) {
        const t = n === 1 ? 0.5 : c / (n - 1);
        coins.push({ x: x + gap * (0.15 + 0.7 * t),
          y: Math.max(y, ny) + 1.15 + Math.sin(t * Math.PI) * 1.15, taken: false });
      }
    } else if (w > 3) {
      for (let c = 0; c < 4; c++) coins.push({ x: nx + 0.7 + c * 0.75, y: ny + 1.0, taken: false });
    }

    // --- checkpoint every ~8 platforms (~20s of play) ---
    sinceCheckpoint++;
    if (sinceCheckpoint >= 8 && !last) {
      checkpoints.push({ x: nx + p.w / 2, y: ny, id: checkpoints.length, active: false });
      sinceCheckpoint = 0;
    }

    // --- spring: sets up a tall rise to the next island ---
    if (!last && (world === 1 ? stage >= 3 : true) && rng() < 0.10 && type === 'normal') {
      springs.push({ x: nx + p.w - 0.55, y: ny });
      springNext = true;
    }

    // --- spikes on wide safe platforms (never on checkpoint islands) ---
    if (!last && type === 'normal' && p.w > 4.2 && sinceCheckpoint !== 0 && diff > 0.18 && rng() < 0.30) {
      spikes.push({ x: nx + p.w / 2 - 0.5, y: ny, w: 1.0 });
    }

    // --- enemies ---
    if (!last && i > 2 && sinceCheckpoint !== 0 && rng() < 0.34 + diff * 0.18) {
      const types = ENEMY_BY_WORLD[world - 1];
      const et = types[Math.floor(rng() * types.length)];
      enemies.push({ type: et, x: nx + p.w / 2, y: ny, baseY: ny,
        minX: nx + 0.45, maxX: nx + p.w - 0.45, dir: rng() < 0.5 ? -1 : 1,
        phase: rng() * Math.PI * 2, hp: 1, alive: true, vy: 0 });
    }

    // --- power-up pickup every ~11 platforms, rotating kinds ---
    if (!last && i > 0 && i % 11 === 5) {
      pickups.push({ type: PICKUP_TYPES[pickupIdx++ % PICKUP_TYPES.length],
        x: nx + p.w / 2, y: ny + 1.5, taken: false });
    }

    // --- wind / updraft zones (world 2 signature, returns in 6) ---
    if ((world === 2 || world === 6) && i % 9 === 4 && !last) {
      const updraft = rng() < 0.45;
      windZones.push({ x: nx - gap, y: ny - 1, w: gap + p.w + 2, h: 7,
        ax: updraft ? 0 : (rng() < 0.75 ? 5.5 : -4.5), ay: updraft ? 26 : 0, updraft });
    }

    x = nx + p.w; y = ny;
  }

  // --- goal island extras / boss arena ---
  const goalPlat = platforms[platforms.length - 1];
  const goal = mode === 'endless' ? null : { x: goalPlat.x + goalPlat.w - 1.6, y: goalPlat.y };
  let boss = null;
  if (isBoss) {
    boss = { type: 'boss', x: goalPlat.x + 4.2, y: goalPlat.y, baseY: goalPlat.y,
      minX: goalPlat.x + 0.8, maxX: goalPlat.x + goalPlat.w - 0.8, dir: -1,
      phase: 0, hp: 3, alive: true, vy: 0 };
    enemies.push(boss);
    checkpoints.push({ x: goalPlat.x + 0.7, y: goalPlat.y, id: checkpoints.length, active: false });
  }

  // --- 3 gems at ~25/55/85% along the route, jump-reachable height ---
  if (mode !== 'endless') {
    for (const frac of [0.25, 0.55, 0.85]) {
      const p = platforms[Math.min(platforms.length - 2,
        Math.max(1, Math.floor(platforms.length * frac)))];
      gems.push({ x: p.x + p.w / 2, y: p.y + 2.45, taken: false });
    }
  }

  // --- tutorial prompts (teach by doing, stage 1-1 + feature intros) ---
  if (world === 1 && stage === 1 && mode === 'stage') {
    prompts.push(
      { x: 1.5, text: '◀ ▶ で あるこう' },
      { x: 9.5, text: 'ジャンプボタンで とぼう！' },
      { x: 26, text: '敵は 上から ふめるよ' },
      { x: 44, text: 'コインと 宝石を あつめよう' },
      { x: 70, text: '旗まで たどりつこう！' });
  } else if (stage === 1 && mode === 'stage') {
    prompts.push({ x: 6, text: `この世界のしかけ：${W.feature}` });
  }

  const length = x;
  return {
    world, stage, mode, seed: seed ?? hashSeed(`skyhop-w${world}-s${stage}-${mode}`),
    name: mode === 'endless' ? 'エンドレス' : mode === 'daily' ? 'デイリーチャレンジ'
      : `${world}-${stage}${isBoss ? ' ボス' : ''}`,
    theme: W, gravityScale: W.gravityScale, isBoss,
    platforms, coins, gems, enemies, pickups, springs, spikes,
    checkpoints, windZones, prompts, start, goal, boss,
    length, parTime: Math.round(length / 4.3),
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
  const plats = [...level.platforms].sort((a, b) => a.x - b.x);
  if (!plats.length) problems.push('no platforms');
  let lastCheckpointX = level.start.x;
  const springXs = level.springs.map(s => s.x);
  for (let i = 1; i < plats.length; i++) {
    const a = plats[i - 1], b = plats[i];
    const gap = b.x - (a.x + a.w);
    const rise = b.y - a.y;
    const hasSpring = springXs.some(sx => sx >= a.x && sx <= a.x + a.w);
    const moveHelp = (a.moveAmp || 0) + (b.moveAmp || 0);
    if (gap - moveHelp > phys.maxRequiredGap + 0.05)
      problems.push(`gap ${gap.toFixed(2)} too wide before platform ${i} (x=${b.x.toFixed(1)})`);
    const maxRise = hasSpring ? 3.6 : TUNING.jumpHeight * 0.68;
    if (rise - moveHelp > maxRise)
      problems.push(`rise ${rise.toFixed(2)} too high before platform ${i} (x=${b.x.toFixed(1)})`);
    if (b.w < 2.2) problems.push(`platform ${i} too narrow (${b.w})`);
  }
  for (const c of level.checkpoints) {
    if (c.x - lastCheckpointX > 110) problems.push(`checkpoint gap too large at x=${c.x.toFixed(1)}`);
    lastCheckpointX = c.x;
  }
  if (level.mode !== 'endless') {
    if (!level.goal) problems.push('no goal');
    if (level.gems.length !== 3) problems.push(`expected 3 gems, got ${level.gems.length}`);
    if (level.isBoss && !level.boss) problems.push('boss stage without boss');
  }
  return problems;
}
