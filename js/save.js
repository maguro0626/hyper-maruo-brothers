// Versioned localStorage save: defaults-merge + migration, export/import/reset.
export const SAVE_KEY = 'sky-island-hop-save';
export const SAVE_VERSION = 1;

export function defaultSave() {
  return {
    version: SAVE_VERSION,
    unlocked: 1, // highest stage index (1-based across 48) available
    stages: {}, // "w-s" -> {stars, bestTime, gems, coins, cleared}
    totalCoins: 0,
    endlessBest: 0,
    daily: {}, // "2026-12-27" -> {stars, time}
    settings: {
      musicVol: 0.7, sfxVol: 0.9, muted: false,
      leftHanded: false, controlSize: 1, controlOpacity: 0.85,
      reducedMotion: false, haptics: true,
    },
  };
}

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }

/** Deep-merge stored data over defaults; unknown/corrupt fields fall back. */
export function mergeSave(raw) {
  const base = defaultSave();
  if (!isObj(raw)) return base;
  // v0 (pre-versioning) had flat {unlocked, stars:{}} — migrate it.
  if (raw.version === undefined && isObj(raw.stars)) {
    raw = { version: 1, unlocked: raw.unlocked, stages: Object.fromEntries(
      Object.entries(raw.stars).map(([k, v]) => [k, { stars: v, cleared: v > 0 }])) };
  }
  const out = { ...base, ...raw, version: SAVE_VERSION };
  out.unlocked = Math.min(48, Math.max(1, Math.floor(Number(raw.unlocked)) || 1));
  out.totalCoins = Math.max(0, Math.floor(Number(raw.totalCoins)) || 0);
  out.endlessBest = Math.max(0, Math.floor(Number(raw.endlessBest)) || 0);
  out.stages = isObj(raw.stages) ? raw.stages : {};
  out.daily = isObj(raw.daily) ? raw.daily : {};
  out.settings = { ...base.settings, ...(isObj(raw.settings) ? raw.settings : {}) };
  for (const k of ['musicVol', 'sfxVol', 'controlOpacity'])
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
  const parsed = JSON.parse(text); // throws on invalid JSON — caller reports
  if (!isObj(parsed) || (parsed.version !== undefined && parsed.version > SAVE_VERSION))
    throw new Error('対応していないセーブデータです');
  return mergeSave(parsed);
}

/** Record a stage clear; returns stars earned (1 clear, +1 gems/coins, +1 time/no-damage). */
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
  };
  const idx = (level.world - 1) * 8 + level.stage;
  if (level.mode === 'stage') save.unlocked = Math.min(48, Math.max(save.unlocked, idx + 1));
  save.totalCoins += result.coins;
  return stars;
}
