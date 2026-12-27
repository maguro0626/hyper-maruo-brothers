// v4 pure logic: weather, ranks/medals, ghost replay codec, stage editor
// codec, achievements, costumes, boss/rival flavour text, partner stars.
// No THREE / DOM access here so everything is unit-testable in Node.
// Japanese UI strings are intentional (the game UI is Japanese).

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

// ---------------------------------------------------------------- weather
// sky: [zenith, mid, horizon] hex colours. fog/sun/particleColor: hex.
// tint: CSS rgba overlay. wind: signed strength (roughly -1.5..1.5).
export const WEATHERS = {
  clear: {
    label: 'はれ', icon: '☀️',
    sky: [0x2f7fe0, 0x7ec8f7, 0xd8f3ff], fog: 0xcfeeff, fogNear: 55, fogFar: 160,
    sun: 0xfff2cc, sunI: 2.6, hemiI: 0.95, exposure: 1.05,
    tint: 'rgba(255,244,200,0.04)', particle: 'motes', particleColor: 0xfff6c9,
    wind: 0.1, dark: false,
  },
  sunset: {
    label: 'ゆうやけ', icon: '🌇',
    sky: [0x4a4e9e, 0xff8a5c, 0xffe3b3], fog: 0xffc9a0, fogNear: 45, fogFar: 140,
    sun: 0xffa04d, sunI: 2.2, hemiI: 0.75, exposure: 1.0,
    tint: 'rgba(255,140,60,0.10)', particle: 'embers', particleColor: 0xffb066,
    wind: 0.25, dark: false,
  },
  night: {
    label: 'よる', icon: '🌙',
    sky: [0x070b2e, 0x1c2456, 0x3d4478], fog: 0x232a52, fogNear: 35, fogFar: 115,
    sun: 0xaFC4ff, sunI: 0.7, hemiI: 0.42, exposure: 0.92,
    tint: 'rgba(30,40,110,0.16)', particle: 'fireflies', particleColor: 0xd8ff9a,
    wind: 0.05, dark: true,
  },
  rain: {
    label: 'あめ', icon: '🌧️',
    sky: [0x3d4c63, 0x64788f, 0x9db2c4], fog: 0x8ba3b8, fogNear: 32, fogFar: 105,
    sun: 0xc8d6e8, sunI: 1.1, hemiI: 0.62, exposure: 0.95,
    tint: 'rgba(70,100,140,0.14)', particle: 'rain', particleColor: 0xbcd9ff,
    wind: 0.45, dark: false,
  },
  snow: {
    label: 'ゆき', icon: '❄️',
    sky: [0x7fa8cc, 0xbcdcf2, 0xeaf7ff], fog: 0xdff2ff, fogNear: 36, fogFar: 120,
    sun: 0xffffff, sunI: 1.9, hemiI: 0.9, exposure: 1.08,
    tint: 'rgba(220,240,255,0.08)', particle: 'snow', particleColor: 0xffffff,
    wind: 0.35, dark: false,
  },
  petals: {
    label: 'はなふぶき', icon: '🌸',
    sky: [0x5aa9e6, 0xa8dcf7, 0xffe9f2], fog: 0xf6e3ee, fogNear: 50, fogFar: 150,
    sun: 0xfff0d6, sunI: 2.4, hemiI: 0.92, exposure: 1.05,
    tint: 'rgba(255,183,213,0.08)', particle: 'petals', particleColor: 0xffb7d5,
    wind: 0.55, dark: false,
  },
  fog: {
    label: 'きり', icon: '🌫️',
    sky: [0x8b98a8, 0xb6c2cc, 0xdde6ea], fog: 0xc4d0d8, fogNear: 12, fogFar: 62,
    sun: 0xe8eef2, sunI: 1.2, hemiI: 0.7, exposure: 0.98,
    tint: 'rgba(200,212,220,0.18)', particle: 'motes', particleColor: 0xe6eef2,
    wind: 0.05, dark: false,
  },
  storm: {
    label: 'あらし', icon: '⛈️',
    sky: [0x141c33, 0x2c3a57, 0x54677f], fog: 0x3c4c63, fogNear: 24, fogFar: 88,
    sun: 0x9fb4d8, sunI: 0.85, hemiI: 0.5, exposure: 0.9,
    tint: 'rgba(40,55,95,0.20)', particle: 'rain', particleColor: 0xa9c8ff,
    wind: 1.25, dark: true,
  },
};

// Per-world palettes (stage 1..8). Cave/ghost and castle-boss overrides
// below take precedence, so the effective mix still keeps >=3 weathers
// per world and all 8 weathers appear across the 48 stages.
const WEATHER_PALETTES = {
  1: ['clear', 'petals', 'rain', 'clear', 'petals', 'sunset', 'clear', 'sunset'],
  2: ['sunset', 'petals', 'sunset', 'sunset', 'clear', 'petals', 'sunset', 'sunset'],
  3: ['snow', 'snow', 'snow', 'clear', 'fog', 'snow', 'clear', 'storm'],
  4: ['rain', 'clear', 'sunset', 'rain', 'fog', 'clear', 'fog', 'storm'],
  5: ['fog', 'rain', 'fog', 'clear', 'fog', 'rain', 'fog', 'night'],
  6: ['night', 'night', 'night', 'storm', 'fog', 'night', 'storm', 'storm'],
};
// Boss (castle stage 8) weather by world: dramatic finale skies.
const BOSS_WEATHER = { 1: 'sunset', 2: 'sunset', 3: 'storm', 4: 'storm', 5: 'night', 6: 'storm' };

/**
 * Deterministic weather key for a stage.
 * cave/ghost kinds are always night or fog; a castle stage 8 (boss)
 * gets storm/night/sunset depending on the world.
 */
export function assignWeather(world, stage, kind) {
  const w = clamp(Math.round(num(world)) || 1, 1, 6);
  const s = clamp(Math.round(num(stage)) || 1, 1, 8);
  const k = String(kind || '').toLowerCase();
  if (s === 8 && (k === '' || k.includes('castle') || k.includes('boss')))
    return BOSS_WEATHER[w];
  if (k.includes('cave') || k.includes('ghost'))
    return (w + s) % 2 === 1 ? 'night' : 'fog';
  return WEATHER_PALETTES[w][s - 1];
}

// ------------------------------------------------------------- rank/medal
const TIME_POINTS = [[0, 40], [0.8, 40], [1, 32], [1.35, 20], [1.8, 8], [2.2, 0]];
function timePoints(ratio) {
  if (!Number.isFinite(ratio)) return 20;
  for (let i = 1; i < TIME_POINTS.length; i++) {
    const [x1, y1] = TIME_POINTS[i];
    if (ratio <= x1) {
      const [x0, y0] = TIME_POINTS[i - 1];
      return y0 + (y1 - y0) * ((ratio - x0) / (x1 - x0 || 1));
    }
  }
  return 0;
}

/**
 * Score a clear 0..100. Parts are point contributions summing to score:
 * time 40, coins 25, gems(+stamp/parcel) 20, damage 15.
 * S additionally requires fast (<= par), decent collecting and <=1 damage,
 * so a slow coin-farm or a battered speedrun caps at A.
 */
export function calcRank(input = {}) {
  const { time, parTime, coins, totalCoins, gems, damage, stamp, parcel } = input || {};
  const par = num(parTime);
  const ratio = par > 0 && num(time) > 0 ? num(time) / par : NaN;

  const coinTotal = num(totalCoins);
  const coinRatio = coinTotal > 0
    ? clamp(num(coins) / coinTotal, 0, 1)
    : (coins === undefined && totalCoins === undefined ? 0.5 : 1);

  // Collectibles: gems are the core; stamp/parcel each take a 4-point
  // slice only when the stage actually has them (not undefined).
  const gemCount = clamp(Array.isArray(gems) ? gems.length : num(gems), 0, 3);
  const extras = [stamp, parcel].filter(v => v !== undefined);
  const gemSlice = 20 - extras.length * 4;
  const gemsPts = gemSlice * (gemCount / 3)
    + extras.reduce((sum, v) => sum + (v ? 4 : 0), 0);

  const dmg = Math.max(0, Math.floor(num(damage)));
  const damagePts = [15, 10, 6, 3][dmg] ?? 0;

  const parts = {
    time: Math.round(timePoints(ratio)),
    coins: Math.round(25 * Math.pow(coinRatio, 0.8)),
    gems: Math.round(gemsPts),
    damage: damagePts,
  };
  const score = clamp(parts.time + parts.coins + parts.gems + parts.damage, 0, 100);

  const fast = Number.isFinite(ratio) && ratio <= 1;
  const collected = coinRatio >= 0.55 || gemCount >= 2 || (!!stamp && !!parcel);
  const clean = dmg <= 1;
  let rank = 'C';
  if (score >= 85 && fast && collected && clean) rank = 'S';
  else if (score >= 68) rank = 'A';
  else if (score >= 45) rank = 'B';
  return { rank, score, parts };
}

export function rankValue(rank) {
  return { S: 4, A: 3, B: 2, C: 1 }[String(rank || '').toUpperCase()] || 0;
}

/** The better of two ranks (invalid ranks lose; both invalid -> 'C'). */
export function betterRank(a, b) {
  const va = rankValue(a), vb = rankValue(b);
  if (!va && !vb) return 'C';
  return va >= vb ? String(a).toUpperCase() : String(b).toUpperCase();
}

export function medalFor(time, parTime) {
  const par = num(parTime), t = num(time);
  if (par <= 0 || t <= 0) return null;
  if (t <= par * 0.85) return 'gold';
  if (t <= par * 1.05) return 'silver';
  if (t <= par * 1.35) return 'bronze';
  return null;
}

export function comboMultiplier(combo) {
  const c = clamp(Math.floor(num(combo)), 0, 20);
  return Math.round((1 + c * 0.1) * 10) / 10;
}

// ------------------------------------------------------- varint (base18)
// Unsigned varint over a base36 alphabet: digits 0..17 mean "continue"
// (little-endian, base 18), digits 18..35 terminate. Small values stay
// 1 char, which keeps ghost/editor strings compact and URL-safe.
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
function encodeU(n) {
  let v = Math.max(0, Math.round(num(n)));
  let out = '';
  do {
    const digit = v % 18;
    v = Math.floor(v / 18);
    out += B36[v > 0 ? digit : digit + 18];
  } while (v > 0);
  return out;
}
const zigzag = n => (n >= 0 ? n * 2 : -n * 2 - 1);
const unzigzag = u => (u % 2 === 0 ? u / 2 : -(u + 1) / 2);
const encodeS = n => encodeU(zigzag(Math.round(num(n))));

function makeReader(str) {
  let pos = 0;
  return {
    get done() { return pos >= str.length; },
    readU() {
      let value = 0, place = 1;
      while (pos < str.length) {
        const digit = B36.indexOf(str[pos++]);
        if (digit < 0) throw new Error('bad char');
        if (digit >= 18) return value + (digit - 18) * place;
        value += digit * place;
        place *= 18;
        if (place > 18 ** 8) throw new Error('overflow');
      }
      throw new Error('truncated');
    },
    readS() { return unzigzag(this.readU()); },
  };
}

// ------------------------------------------------------------------ ghost
// Samples are [t, x, y, facing]. x/y quantize to 0.05 (error <= 0.025),
// deltas are zigzag-varint encoded, dt quantizes to 1/15s steps and a
// missing t defaults to one 1/15s step per sample.
const GHOST_Q = 20; // 1 / 0.05
const GHOST_FPS = 15;

function facingCode(f) {
  if (typeof f === 'string') {
    const s = f.toLowerCase();
    if (s.startsWith('l') || s === '←' || s === '-1') return 0;
    if (s.startsWith('r') || s === '→' || s === '1') return 1;
    return 1;
  }
  if (f === undefined || f === null) return 1;
  return num(f) < 0 ? 0 : num(f) > 0 ? 1 : 2;
}
const CODE_FACING = [-1, 1, 0];

function parseSample(sample) {
  if (Array.isArray(sample)) {
    if (sample.length >= 4)
      return { t: sample[0], x: num(sample[1]), y: num(sample[2]), f: sample[3] };
    if (sample.length === 3) // [x, y, facing], t missing
      return { t: undefined, x: num(sample[0]), y: num(sample[1]), f: sample[2] };
    return { t: undefined, x: num(sample[0]), y: num(sample[1]), f: 1 };
  }
  if (sample && typeof sample === 'object')
    return {
      t: sample.t ?? sample.time, x: num(sample.x), y: num(sample.y),
      f: sample.facing ?? sample.dir ?? sample.f ?? 1,
    };
  return { t: undefined, x: 0, y: 0, f: 1 };
}

export function encodeGhost(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return '';
  const parsed = samples.map(parseSample);
  const first = parsed[0];
  const t0 = Number.isFinite(Number(first.t)) && first.t !== null && first.t !== undefined
    ? Math.round(Number(first.t) * GHOST_FPS) : 0;
  let prevT = t0 / GHOST_FPS;
  let prevX = Math.round(first.x * GHOST_Q);
  let prevY = Math.round(first.y * GHOST_Q);
  let out = 'g1.' + encodeS(t0) + encodeS(prevX) + encodeS(prevY)
    + encodeU(facingCode(first.f));
  for (let i = 1; i < parsed.length; i++) {
    const s = parsed[i];
    const hasT = s.t !== undefined && s.t !== null && Number.isFinite(Number(s.t));
    const dtUnits = hasT ? Math.round((Number(s.t) - prevT) * GHOST_FPS) : 1;
    prevT = hasT ? Number(s.t) : prevT + dtUnits / GHOST_FPS;
    const qx = Math.round(s.x * GHOST_Q);
    const qy = Math.round(s.y * GHOST_Q);
    out += encodeU(zigzag(dtUnits) * 3 + facingCode(s.f))
      + encodeS(qx - prevX) + encodeS(qy - prevY);
    prevX = qx; prevY = qy;
  }
  return out;
}

export function decodeGhost(str) {
  if (typeof str !== 'string' || !str) return [];
  const body = str.replace(/^#/, '');
  if (!body.startsWith('g1.') || body.length <= 3) return [];
  try {
    const r = makeReader(body.slice(3));
    let tUnits = r.readS();
    let qx = r.readS();
    let qy = r.readS();
    const samples = [[tUnits / GHOST_FPS, qx / GHOST_Q, qy / GHOST_Q,
      CODE_FACING[r.readU()] ?? 1]];
    while (!r.done) {
      const packed = r.readU();
      tUnits += unzigzag(Math.floor(packed / 3));
      const f = CODE_FACING[packed % 3] ?? 1;
      qx += r.readS();
      qy += r.readS();
      samples.push([tUnits / GHOST_FPS, qx / GHOST_Q, qy / GHOST_Q, f]);
    }
    return samples;
  } catch {
    return [];
  }
}

// ----------------------------------------------------------------- editor
export const EDITOR_W = 64;
export const EDITOR_H = 16;
export const TILES = {
  '.': 'empty', '#': 'ground', '?': 'gift', B: 'brick', o: 'coin',
  w: 'walker', k: 'shellback', '^': 'spikes', S: 'spring', P: 'start',
  G: 'goal', '*': 'gem',
};
const TILE_KEYS = Object.keys(TILES);

function normalizeGrid(grid) {
  const rows = Array.isArray(grid) ? grid : [];
  const out = [];
  for (let y = 0; y < EDITOR_H; y++) {
    const row = typeof rows[y] === 'string' ? rows[y]
      : Array.isArray(rows[y]) ? rows[y].join('') : '';
    let line = '';
    for (let x = 0; x < EDITOR_W; x++) {
      const ch = row[x];
      line += ch && TILES[ch] ? ch : '.';
    }
    out.push(line);
  }
  return out;
}

function encodeName(name) {
  return encodeURIComponent(String(name ?? ''))
    .replace(/[.!~*'()]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

/**
 * Encode {name, world, grid} as a URL-hash-safe string: e1.<world>.<name>.<rle>
 * Grid rows are top->bottom; short rows/grids are padded with '.'.
 * RLE packs each run as (runLength-1)*12 + tileIndex in the varint above.
 */
export function encodeEditor(input = {}) {
  const { name = '', world = 1, grid = [] } = input || {};
  const w = clamp(Math.round(num(world)) || 1, 1, 6);
  const flat = normalizeGrid(grid).join('');
  let rle = '';
  for (let i = 0; i < flat.length;) {
    let j = i + 1;
    while (j < flat.length && flat[j] === flat[i]) j++;
    rle += encodeU((j - i - 1) * TILE_KEYS.length + TILE_KEYS.indexOf(flat[i]));
    i = j;
  }
  return `e1.${w}.${encodeName(name)}.${rle}`;
}

export function decodeEditor(str) {
  const empty = { name: '', world: 1, grid: normalizeGrid([]) };
  if (typeof str !== 'string' || !str) return empty;
  const body = str.replace(/^#/, '');
  if (!body.startsWith('e1.')) return empty;
  const parts = body.split('.');
  if (parts.length !== 4) return empty;
  try {
    const world = clamp(Math.round(num(parts[1])) || 1, 1, 6);
    let name = '';
    try { name = decodeURIComponent(parts[2]); } catch { name = parts[2]; }
    const r = makeReader(parts[3]);
    let flat = '';
    while (!r.done && flat.length < EDITOR_W * EDITOR_H) {
      const v = r.readU();
      const tile = TILE_KEYS[v % TILE_KEYS.length];
      const run = Math.floor(v / TILE_KEYS.length) + 1;
      flat += tile.repeat(Math.min(run, EDITOR_W * EDITOR_H - flat.length));
    }
    flat = flat.padEnd(EDITOR_W * EDITOR_H, '.');
    const grid = [];
    for (let y = 0; y < EDITOR_H; y++)
      grid.push(flat.slice(y * EDITOR_W, (y + 1) * EDITOR_W));
    return { name, world, grid };
  } catch {
    return empty;
  }
}

/** Problem strings (Japanese); [] means playable. Accepts a grid or {grid}. */
export function validateEditor(gridOrObj) {
  const grid = Array.isArray(gridOrObj) ? gridOrObj : gridOrObj?.grid;
  const rows = (Array.isArray(grid) ? grid : [])
    .map(r => (typeof r === 'string' ? r : Array.isArray(r) ? r.join('') : ''));
  const flat = rows.join('');
  const count = ch => [...flat].filter(c => c === ch).length;
  const problems = [];
  if (count('P') < 1) problems.push('スタート（P）がありません');
  if (count('G') < 1) problems.push('ゴール（G）がありません');
  if (count('#') < 1) problems.push('地面（#）がありません');
  const unknown = [...new Set([...flat].filter(c => !TILES[c]))];
  if (unknown.length) problems.push(`使えないタイルがあります: ${unknown.join(' ')}`);
  return problems;
}

// ------------------------------------------------- save/stats field access
// Achievements/costumes read from several possible homes for a value:
// the stats argument, save.stats, and save top level. Numeric fields take
// the max across sources so a per-run stats object never hides cumulative
// totals (and vice versa). Everything is defensive about missing fields.
function countValue(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === 'object')
    return Object.values(v).filter(x => x === true || (x && typeof x === 'object' && x.cleared !== false) || (typeof x === 'number' && x > 0)).length;
  return v ? 1 : 0;
}
function sourcesOf(stats, save) {
  return [stats, save?.stats, save].filter(s => s && typeof s === 'object');
}
function numField(stats, save, keys) {
  let best = 0;
  for (const src of sourcesOf(stats, save))
    for (const k of keys)
      if (src[k] !== undefined) best = Math.max(best, countValue(src[k]));
  return best;
}
function boolField(stats, save, keys) {
  return sourcesOf(stats, save).some(src => keys.some(k => !!src[k]));
}
function stageMap(stats, save) {
  const out = {};
  for (const src of [stats?.stages, save?.stages])
    if (src && typeof src === 'object' && !Array.isArray(src)) Object.assign(out, src);
  return out;
}
const stageCleared = e => !!(e && (e.cleared || e.stars > 0 || e.rank));
function clearedCount(stats, save) {
  const fromStages = Object.values(stageMap(stats, save)).filter(stageCleared).length;
  return Math.max(fromStages, numField(stats, save, ['clears', 'clearCount', 'stagesCleared']));
}
function stampCount(stats, save) {
  const fromStages = Object.values(stageMap(stats, save)).filter(e => e?.stamp).length;
  return Math.max(fromStages, numField(stats, save, ['stamps', 'stampCount', 'totalStamps']));
}
function sRankCount(stats, save) {
  const fromStages = Object.values(stageMap(stats, save))
    .filter(e => String(e?.rank || '').toUpperCase() === 'S').length;
  return Math.max(fromStages, numField(stats, save, ['sRanks', 'sRankCount', 'rankS']));
}
function gemsTotal(stats, save) {
  const fromStages = Object.values(stageMap(stats, save))
    .reduce((sum, e) => sum + num(e?.gems), 0);
  return Math.max(fromStages, numField(stats, save, ['totalGems', 'gemsTotal', 'gems']));
}
function partnerStarCount(stats, save) {
  return numField(stats, save,
    ['partnerStars', 'partnerStarCount', 'partnerStar', 'companionStars']);
}
function achievementCount(stats, save) {
  return numField(stats, save, ['achievements', 'achievementCount']);
}
function bossRushCleared(stats, save) {
  if (boolField(stats, save, ['bossRushClear', 'bossRushCleared', 'bossRushDone']))
    return true;
  return sourcesOf(stats, save).some(src =>
    src.bossRush && typeof src.bossRush === 'object' && !!src.bossRush.cleared);
}
function worldCleared(stats, save) {
  if (boolField(stats, save, ['worldClear', 'worldCleared'])) return true;
  if (numField(stats, save, ['worldsCleared', 'worldClearCount']) >= 1) return true;
  const stages = stageMap(stats, save);
  for (let w = 1; w <= 6; w++) {
    if (stageCleared(stages[`${w}-8`])) return true;
    let n = 0;
    for (let s = 1; s <= 8; s++) if (stageCleared(stages[`${w}-${s}`])) n++;
    if (n >= 8) return true;
  }
  return false;
}
function dailyCleared(stats, save) {
  if (boolField(stats, save, ['dailyClear', 'dailyCleared'])) return true;
  if (numField(stats, save, ['dailyClears', 'dailyClearCount']) >= 1) return true;
  const daily = save?.daily ?? stats?.daily;
  if (daily && typeof daily === 'object')
    return Object.values(daily).some(v => v === true || v?.cleared);
  return false;
}
function secretExitCount(stats, save) {
  return Math.max(
    numField(stats, save, ['secretExits', 'secretExitCount']),
    boolField(stats, save, ['secretExit', 'foundSecret']) ? 1 : 0,
    Object.values(stageMap(stats, save)).filter(e => e?.secret).length);
}

// ------------------------------------------------------------ achievements
// check(stats, save): stats may be per-run or cumulative; save is the
// persisted object (stages/totalCoins/stamps/ending/stats/...).
export const ACHIEVEMENTS = [
  { id: 'first_clear', icon: '🏁', name: 'はじめの一歩', desc: 'ステージを1つクリアする',
    check: (stats, save) => clearedCount(stats, save) >= 1 || boolField(stats, save, ['firstClear', 'cleared']) },
  { id: 'world_clear', icon: '🌍', name: 'ワールド制覇', desc: 'ワールドを1つクリアする',
    check: (stats, save) => worldCleared(stats, save) },
  { id: 'all_clear', icon: '👑', name: 'ぜんぶクリア！', desc: '全48ステージをクリアする',
    check: (stats, save) => clearedCount(stats, save) >= 48 || !!save?.ending || boolField(stats, save, ['allClear', 'ending']) },
  { id: 'coins_100', icon: '🪙', name: 'コインあつめ', desc: 'コインを累計100枚あつめる',
    check: (stats, save) => numField(stats, save, ['totalCoins', 'coinsTotal']) >= 100 },
  { id: 'coins_1000', icon: '💰', name: 'コイン大富豪', desc: 'コインを累計1000枚あつめる',
    check: (stats, save) => numField(stats, save, ['totalCoins', 'coinsTotal']) >= 1000 },
  { id: 'stamps_10', icon: '📮', name: 'スタンプラリー', desc: '隠しスタンプを10個あつめる',
    check: (stats, save) => stampCount(stats, save) >= 10 },
  { id: 'stamps_48', icon: '🎴', name: 'スタンプコンプリート', desc: '隠しスタンプを48個すべてあつめる',
    check: (stats, save) => stampCount(stats, save) >= 48 },
  { id: 'rank_s', icon: '⭐', name: 'Sランク配達員', desc: 'Sランクでクリアする',
    check: (stats, save) => sRankCount(stats, save) >= 1
      || String(stats?.rank || '').toUpperCase() === 'S' },
  { id: 'rank_s_10', icon: '🌟', name: 'Sランクの常連', desc: 'Sランクを10ステージで取る',
    check: (stats, save) => sRankCount(stats, save) >= 10 },
  { id: 'no_damage', icon: '🛡️', name: '無傷の配達', desc: 'ダメージを受けずにクリアする',
    check: (stats, save) => boolField(stats, save, ['noDamageClear', 'noDamage', 'flawlessClear'])
      || numField(stats, save, ['noDamageClears']) >= 1
      || (!!stats?.cleared && num(stats?.damage) === 0 && stats?.damage !== undefined) },
  { id: 'speed_clear', icon: '💨', name: '音速配達', desc: 'パータイムの70%未満でクリアする',
    check: (stats, save) => boolField(stats, save, ['speedClear', 'fastClear', 'speedrunClear'])
      || numField(stats, save, ['speedClears']) >= 1
      || [stats?.timeRatio, stats?.bestTimeRatio, save?.stats?.bestTimeRatio]
        .some(r => r !== undefined && num(r) > 0 && num(r) < 0.7)
      || (!!stats?.cleared && num(stats?.parTime) > 0 && num(stats?.time) > 0
        && num(stats.time) < num(stats.parTime) * 0.7) },
  { id: 'stomps_100', icon: '👟', name: 'ふみふみ名人', desc: '敵を累計100回ふむ',
    check: (stats, save) => numField(stats, save, ['stomps', 'totalStomps', 'stompCount']) >= 100 },
  { id: 'combo_10', icon: '🔥', name: 'コンボマスター', desc: '10コンボを達成する',
    check: (stats, save) => numField(stats, save, ['maxCombo', 'bestCombo', 'combo']) >= 10 },
  { id: 'ta_gold', icon: '🥇', name: 'タイムアタック金メダル', desc: 'タイムアタックで金メダルを取る',
    check: (stats, save) => boolField(stats, save, ['taGold', 'timeAttackGold'])
      || numField(stats, save, ['taGoldCount', 'timeAttackGolds']) >= 1
      || [stats?.taMedal, stats?.timeAttackMedal, save?.stats?.taMedal].includes('gold')
      || (Array.isArray(stats?.taMedals) && stats.taMedals.includes('gold'))
      || stats?.ta?.medal === 'gold' || stats?.ta?.gold === true },
  { id: 'boss_rush', icon: '⚔️', name: 'ボスラッシュ制覇', desc: 'ボスラッシュをクリアする',
    check: (stats, save) => bossRushCleared(stats, save) },
  { id: 'editor_created', icon: '🛠️', name: 'コース職人', desc: 'エディタでコースを作る',
    check: (stats, save) => boolField(stats, save, ['editorCreated', 'createdCourse'])
      || numField(stats, save, ['editorStages', 'editorCount', 'coursesCreated']) >= 1 },
  { id: 'editor_shared', icon: '🔗', name: 'コースをシェア', desc: '作ったコースを共有する',
    check: (stats, save) => boolField(stats, save, ['editorShared', 'sharedCourse'])
      || numField(stats, save, ['editorShares', 'shareCount', 'coursesShared']) >= 1 },
  { id: 'companion_switch', icon: '🔄', name: '相棒チェンジ', desc: '相棒を切り替える',
    check: (stats, save) => boolField(stats, save, ['companionSwitched', 'switchedCompanion', 'partnerSwitched'])
      || numField(stats, save, ['companionSwitches', 'partnerSwitches', 'companionSwitchCount']) >= 1 },
  { id: 'partner_stars_10', icon: '💫', name: '相棒の星あつめ', desc: '相棒スターを10個あつめる',
    check: (stats, save) => partnerStarCount(stats, save) >= 10 },
  { id: 'photo', icon: '📸', name: '記念撮影', desc: 'フォトモードで写真を撮る',
    check: (stats, save) => boolField(stats, save, ['photoTaken', 'tookPhoto'])
      || numField(stats, save, ['photos', 'photoCount', 'photosTaken']) >= 1 },
  { id: 'endless_500', icon: '♾️', name: 'エンドレスランナー', desc: 'エンドレスで500点に到達する',
    check: (stats, save) => numField(stats, save,
      ['endlessBest', 'endlessScore', 'endlessBestScore', 'endlessDistance']) >= 500 },
  { id: 'daily_clear', icon: '📅', name: '今日の配達', desc: 'デイリーチャレンジをクリアする',
    check: (stats, save) => dailyCleared(stats, save) },
  { id: 'secret_exit', icon: '🚪', name: '秘密の出口', desc: '隠しゴールを見つける',
    check: (stats, save) => secretExitCount(stats, save) >= 1 },
  { id: 'parcels_10', icon: '📦', name: '配達のプロ', desc: '荷物を累計10個届ける',
    check: (stats, save) => Math.max(
      numField(stats, save, ['parcelDeliveries', 'parcelsDelivered', 'parcelCount', 'deliveries']),
      Object.values(stageMap(stats, save)).filter(e => e?.parcel).length) >= 10 },
  { id: 'lives_10', icon: '💚', name: '残機もりもり', desc: '残機を10以上にする',
    check: (stats, save) => numField(stats, save, ['lives', 'maxLives']) >= 10 },
  { id: 'gems_50', icon: '💎', name: '宝石コレクター', desc: '宝石を累計50個あつめる',
    check: (stats, save) => gemsTotal(stats, save) >= 50 },
  { id: 'gems_10', icon: '🔷', name: 'きらきら配達', desc: '宝石を累計10個あつめる',
    check: (stats, save) => gemsTotal(stats, save) >= 10 },
  { id: 'boss_defeated', icon: '🏰', name: '砦陥落', desc: 'ボスを倒す',
    check: (stats, save) => boolField(stats, save, ['bossDefeated', 'bossClear'])
      || numField(stats, save, ['bossesDefeated', 'bossWins']) >= 1
      || worldCleared(stats, save) },
];

/**
 * Ids newly earned by (save, stats), excluding anything already recorded
 * in save.achievements (array of ids/objects, or an id->true map).
 * Pure: does not mutate save; the caller records the returned ids.
 */
export function evaluateAchievements(save, stats) {
  const owned = new Set();
  const recorded = save?.achievements;
  if (Array.isArray(recorded))
    for (const a of recorded) owned.add(typeof a === 'string' ? a : a?.id);
  else if (recorded && typeof recorded === 'object')
    for (const [id, v] of Object.entries(recorded)) if (v) owned.add(id);
  const earned = [];
  for (const a of ACHIEVEMENTS) {
    if (owned.has(a.id)) continue;
    try { if (a.check(stats || {}, save || {})) earned.push(a.id); } catch { /* defensive */ }
  }
  return earned;
}

// ---------------------------------------------------------------- costumes
// unlock(save, stats) — note the argument order differs from achievements.
export const COSTUMES = [
  { id: 'default', name: 'いつもの配達服', suit: 0x2b6cb0, cap: 0xe53e3e, scarf: 0xffd93d,
    need: '最初から使える', unlock: () => true },
  { id: 'sakura', name: 'さくら配達服', suit: 0xf7a8c4, cap: 0xfff0f5, scarf: 0xe75480,
    need: '隠しスタンプを10個あつめる',
    unlock: (save, stats) => stampCount(stats, save) >= 10 },
  { id: 'starlight', name: 'ほしぞらスーツ', suit: 0x1c2456, cap: 0x2b3a8f, scarf: 0xffe98a,
    need: '実績を10個解除する',
    unlock: (save, stats) => achievementCount(stats, save) >= 10 },
  { id: 'gold_runner', name: 'ゴールドランナー', suit: 0xd4a017, cap: 0xffd93d, scarf: 0xfff3b0,
    need: 'Sランクを5ステージで取る',
    unlock: (save, stats) => sRankCount(stats, save) >= 5 },
  { id: 'mint', name: 'ミントグリーン', suit: 0x14b8a6, cap: 0x0f766e, scarf: 0xa7f3d0,
    need: '相棒スターを10個あつめる',
    unlock: (save, stats) => partnerStarCount(stats, save) >= 10 },
  { id: 'boss_buster', name: 'ボスバスター', suit: 0x4a2020, cap: 0x8b1e1e, scarf: 0xff8a3d,
    need: 'ボスラッシュをクリアする',
    unlock: (save, stats) => bossRushCleared(stats, save) },
  { id: 'royal', name: 'おうさまマント', suit: 0x6b21a8, cap: 0xf5c542, scarf: 0xe9d5ff,
    need: 'エンディングを見る',
    unlock: (save, stats) => !!save?.ending || boolField(stats, save, ['ending', 'allClear']) },
  { id: 'treasure', name: 'トレジャーハンター', suit: 0x8a5a2b, cap: 0x5d3a17, scarf: 0x53d8fb,
    need: 'コインを累計1000枚あつめる',
    unlock: (save, stats) => numField(stats, save, ['totalCoins', 'coinsTotal']) >= 1000 },
  { id: 'rainbow', name: 'にじいろコレクター', suit: 0xff6b9d, cap: 0x53d8fb, scarf: 0xffe93d,
    need: '隠しスタンプを48個すべてあつめる',
    unlock: (save, stats) => stampCount(stats, save) >= 48 },
  { id: 'legend', name: 'レジェンド配達員', suit: 0xf8fafc, cap: 0xe53e3e, scarf: 0x14b8a6,
    need: 'Sランクを10ステージで取る',
    unlock: (save, stats) => sRankCount(stats, save) >= 10 },
];

// ------------------------------------------------------------ boss / rival
export const BOSS_NAMES = {
  1: { name: 'どんぐり大将ポコロン', title: 'はじまりの空島の番人' },
  2: { name: 'サボテン頭領トゲマル', title: '夕焼けキャニオンの荒くれ者' },
  3: { name: 'こおりの魔女フリージア', title: '雲海を凍らせる冷たい女王' },
  4: { name: '海賊船長タコスケ', title: 'うみかぜ港を荒らす八本腕' },
  5: { name: '大工場長カラクリン', title: '雲の工場の歯車支配者' },
  6: { name: '星喰い魔王ゼノバース', title: '星ふる遺跡の最深部に眠る者' },
};

// Original rival courier: teal/green, competitive but good-natured.
export const RIVAL = {
  name: 'ミント',
  title: '風まかせのライバル配達員',
  color: 0x14b8a6,
  lines: {
    intro: [
      'やっほー！ あたしはミント。空いちばん速い配達員…になる予定！',
      'その荷物、あたしより先に届けられるかな？',
      'ミントグリーンのマフラーが見えたら、それがあたしの合図だよ！',
    ],
    taunt: [
      'へへっ、そのペースじゃ夕焼けに追いつかれちゃうよ？',
      'お先に失礼〜！ でも、置いていくつもりはないからね。',
      'コインばっかり拾ってると、ゴールが遠くなるよ？',
    ],
    race: [
      'よーい、どん！ 先にポストに着いた方が勝ち！',
      '風向きはあたしの味方。負けないからね！',
      'ショートカットは内緒。…まあ、ついてこられたら見せてあげる。',
    ],
    lose: [
      'うわっ、やられた…！ でも次は絶対に勝つから！',
      'すごいじゃん。あたしの負け、素直に認めるよ。',
      '悔しいけど、いい配達だったね。次はあたしの番！',
    ],
  },
};

// Short cutscene cards shown between worlds (keys: world just cleared).
export const RIVAL_CUTSCENES = {
  1: [
    '夕焼けの空に、ミントグリーンのマフラーがひらりと舞った。',
    'ミント「最初のワールド制覇、おめでとう！ でも本番はここからだよ」',
    '二人の配達レースは、夕焼けキャニオンへ続く。',
  ],
  2: [
    'キャニオンの風が止み、遠くに雪の雲海が見えてきた。',
    'ミント「寒いのは苦手なんだよね…。でも、荷物は待ってくれない！」',
    '白い世界で、速さと慎重さが試される。',
  ],
  3: [
    '氷を抜けると、潮風とカモメの声が迎えてくれた。',
    'ミント「港のポストは船の上だって。面白くなってきたね！」',
    'うみかぜ港の波間を、二つの影が駆けていく。',
  ],
  4: [
    '工場の煙突から、歯車の回る音が響いてくる。',
    'ミント「機械仕掛けのコースは得意分野。ついてこられるかな？」',
    'コンベアの上でも、配達員の意地は止まらない。',
  ],
  5: [
    '星ふる遺跡の入口で、ミントが珍しく真剣な顔をした。',
    'ミント「最後の荷物は、みんなの願いが詰まってる。絶対に届けよう」',
    'ライバルから相棒へ。最終決戦の空が、静かに光っていた。',
  ],
};

/**
 * Deterministic partner-star spot for a stage: one spot, frac is the
 * fraction along the stage length (0.3..0.8), dy is tiles above ground.
 */
export function partnerStarSpots(world, stage) {
  const w = clamp(Math.round(num(world)) || 1, 1, 6);
  const s = clamp(Math.round(num(stage)) || 1, 1, 8);
  const frac = 0.3 + ((w * 7 + s * 13) % 51) / 100;
  const dy = 2 + ((w * 3 + s) % 4);
  return [{ frac: Math.round(frac * 100) / 100, dy }];
}
