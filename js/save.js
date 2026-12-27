// Versioned localStorage save: defaults-merge + migration, export/import/reset.
// v2 (ハイパーマルオブラザーズ): lives, coin bank, stamps, secret exits,
// scarf cosmetics. v1 saves migrate keeping unlocks/stars/settings.
export const SAVE_KEY = 'sky-island-hop-save'; // unchanged for compatibility
export const SAVE_VERSION = 3;

export function defaultSave() {
  return {
    version: SAVE_VERSION,
    unlocked: 1,
    stages: {}, // "w-s" -> {stars, bestTime, gems, coins, cleared, stamp, secret}
    totalCoins: 0,
    coinBank: 0, // toward 100-coin 1UP
    lives: 5,
    stamps: {}, // "w-s" -> true (hidden stamp per stage)
    secretExits: {}, // "w-s" -> true
    scarf: 0, seenIntro: false, ending: false,
    endlessBest: 0,
    daily: {},
    // v4 systems
    achievements: {}, costume: 0, taBest: {}, ghosts: {},
    editorSlots: [], bossRushBest: 0, seenRival: {}, partnerStars: {},
    stats: { stomps: 0, maxCombo: 0, sRanks: 0, parcels: 0, switches: 0,
      photos: 0, editorMade: 0, editorShared: 0, bossRushClears: 0,
      taGolds: 0, noDamageClears: 0, fastClears: 0, dailyClears: 0 },
    settings: {
      musicVol: 0.7, sfxVol: 0.9, muted: false,
      leftHanded: false, controlSize: 1, controlOpacity: 0.85,
      reducedMotion: false, haptics: true, voiceOn: true, voiceVol: 0.9,
      weatherFx: true, reducedFlash: false, cameraFx: true,
    },
  };
}

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

/** Deep-merge stored data over defaults; unknown/corrupt fields fall back. */
export function mergeSave(raw) {
  const base = defaultSave();
  if (!isObj(raw)) return base;
  if (raw.version === undefined && isObj(raw.stars)) { // v0 shape
    raw = { version: 1, unlocked: raw.unlocked, stages: Object.fromEntries(
      Object.entries(raw.stars).map(([k, v]) => [k, { stars: v, cleared: v > 0 }])) };
  }
  const out = { ...base, ...raw, version: SAVE_VERSION };
  out.unlocked = Math.min(48, Math.max(1, Math.floor(Number(raw.unlocked)) || 1));
  out.totalCoins = Math.max(0, Math.floor(Number(raw.totalCoins)) || 0);
  out.coinBank = Math.min(99, Math.max(0, Math.floor(Number(raw.coinBank)) || 0));
  out.lives = Math.min(99, Math.max(0, raw.lives === undefined ? 5
    : Math.floor(Number(raw.lives)) || 0));
  out.endlessBest = Math.max(0, Math.floor(Number(raw.endlessBest)) || 0);
  out.stages = isObj(raw.stages) ? raw.stages : {};
  out.daily = isObj(raw.daily) ? raw.daily : {};
  out.stamps = isObj(raw.stamps) ? raw.stamps : {};
  out.secretExits = isObj(raw.secretExits) ? raw.secretExits : {};
  out.scarf = Math.min(5, Math.max(0, Math.floor(Number(raw.scarf)) || 0));
  out.achievements = isObj(raw.achievements) ? raw.achievements : {};
  out.costume = Math.min(15, Math.max(0, Math.floor(Number(raw.costume)) || 0));
  out.taBest = isObj(raw.taBest) ? raw.taBest : {};
  out.ghosts = isObj(raw.ghosts) ? raw.ghosts : {};
  out.editorSlots = Array.isArray(raw.editorSlots) ? raw.editorSlots.slice(0, 6) : [];
  out.bossRushBest = Math.max(0, Math.floor(Number(raw.bossRushBest)) || 0);
  out.seenRival = isObj(raw.seenRival) ? raw.seenRival : {};
  out.partnerStars = isObj(raw.partnerStars) ? raw.partnerStars : {};
  out.stats = { ...base.stats, ...(isObj(raw.stats) ? raw.stats : {}) };
  for (const k of Object.keys(base.stats))
    out.stats[k] = Math.max(0, Math.floor(Number(out.stats[k])) || 0);
  out.settings = { ...base.settings, ...(isObj(raw.settings) ? raw.settings : {}) };
  for (const k of ['musicVol', 'sfxVol', 'controlOpacity', 'voiceVol'])
    out.settings[k] = Math.min(1, Math.max(0, Number(out.settings[k]) || 0));
  out.settings.controlSize = Math.min(1.4, Math.max(0.75, Number(out.settings.controlSize) || 1));
  return out;
}

export function loadSave(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(SAVE_KEY);
    return mergeSave(raw ? JSON.parse(raw) : null);
  } catch { return defaultSave(); }
}

export function storeSave(save, storage = globalThis.localStorage) {
  try { storage?.setItem(SAVE_KEY, JSON.stringify(save)); return true; }
  catch { return false; }
}

export function exportSave(save) { return JSON.stringify(save, null, 2); }

export function importSave(text) {
  const parsed = JSON.parse(text);
  if (!isObj(parsed) || (parsed.version !== undefined && parsed.version > SAVE_VERSION))
    throw new Error('対応していないセーブデータです');
  return mergeSave(parsed);
}

/** Record a stage clear; returns stars earned. Secret exit unlocks a shortcut. */
export function recordClear(save, level, result) {
  const key = `${level.world}-${level.stage}`;
  const coinRatio = level.coins.length ? result.coins / level.coins.length : 1;
  let stars = 1;
  if (result.gems >= 2 || coinRatio >= 0.7) stars++;
  if (result.time <= level.parTime || result.damage === 0) stars++;
  const prev = save.stages[key] || {};
  save.stages[key] = {
    stars: Math.max(prev.stars || 0, stars),
    bestTime: prev.bestTime ? Math.min(prev.bestTime, result.time) : result.time,
    gems: Math.max(prev.gems || 0, result.gems),
    coins: Math.max(prev.coins || 0, result.coins),
    cleared: true,
    stamp: !!(prev.stamp || result.stamp),
    secret: !!(prev.secret || result.secret),
    rank: result.rank && (!prev.rank ||
      'CBAS'.indexOf(result.rank) > 'CBAS'.indexOf(prev.rank)) ? result.rank : prev.rank,
  };
  if (result.stamp) save.stamps[key] = true;
  const idx = (level.world - 1) * 8 + level.stage;
  if (level.mode === 'stage') {
    save.unlocked = Math.min(48, Math.max(save.unlocked, idx + 1));
    if (result.secret) { // shortcut: skip ahead two stages
      save.secretExits[key] = true;
      save.unlocked = Math.min(48, Math.max(save.unlocked, idx + 3));
    }
  }
  save.totalCoins += result.coins;
  return stars;
}
