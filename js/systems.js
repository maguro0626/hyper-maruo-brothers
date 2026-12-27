// ============================================================
// systems.js — pure, testable gameplay rules (no THREE / DOM).
// Power tiers, block contents, shell state machine, P-switch,
// score chains, flagpole bonus. Mechanics follow classic
// side-scroller grammar; names/expression are original.
// ============================================================

// Power tiers: 0 small, 1 big, 2 fire (ほのお), 3 cape (かぜマント)
export const TIER = { SMALL: 0, BIG: 1, FIRE: 2, CAPE: 3 };
export const TIER_NAMES = ['ちびマルオ', 'でかマルオ', 'ほのおマルオ', 'かぜマルオ'];

// Item kinds that can come out of blocks / be stored in reserve box.
export const ITEMS = {
  grow:   { label: 'ふくらみベリー', icon: '🍒' },
  fire:   { label: 'ほのおの実',     icon: '🔥' },
  cape:   { label: 'かぜのマント',   icon: '🧣' },
  star:   { label: 'ひかりの実',     icon: '🌟' },
  oneup:  { label: 'そらチケット',   icon: '🎫' },
  shield: { label: 'バリアの実',     icon: '🫧' },
  magnet: { label: '磁石の実',       icon: '🧲' },
};

/** Applying an item to a tier. Returns {tier, reserve, effect}. */
export function applyItem(tier, item, reserve = null) {
  switch (item) {
    case 'grow':
      if (tier === TIER.SMALL) return { tier: TIER.BIG, reserve, effect: 'grow' };
      return { tier, reserve: reserve || 'grow', effect: 'store' };
    case 'fire':
      if (tier === TIER.SMALL) return { tier: TIER.BIG, reserve, effect: 'grow' };
      if (tier === TIER.BIG) return { tier: TIER.FIRE, reserve, effect: 'power' };
      return { tier, reserve: reserve || 'fire', effect: 'store' };
    case 'cape':
      if (tier === TIER.SMALL) return { tier: TIER.BIG, reserve, effect: 'grow' };
      if (tier === TIER.BIG) return { tier: TIER.CAPE, reserve, effect: 'power' };
      return { tier, reserve: reserve || 'cape', effect: 'store' };
    case 'star': return { tier, reserve, effect: 'star' };
    case 'oneup': return { tier, reserve, effect: 'oneup' };
    case 'shield': return { tier, reserve, effect: 'shield' };
    case 'magnet': return { tier, reserve, effect: 'magnet' };
    default: return { tier, reserve, effect: 'none' };
  }
}

/** Damage: downgrade one tier. Returns {tier, dead}. */
export function applyDamage(tier) {
  if (tier === TIER.SMALL) return { tier: 0, dead: true };
  if (tier === TIER.BIG) return { tier: TIER.SMALL, dead: false };
  return { tier: TIER.BIG, dead: false }; // fire/cape -> big
}

/** What a gift block gives, based on current tier (classic rule). */
export function giftContents(tier, variant = 0) {
  if (tier === TIER.SMALL) return 'grow';
  return variant % 2 === 0 ? 'fire' : 'cape';
}

// ---- blocks -------------------------------------------------
// type: gift|coin|multi|brick|hidden|note|pswitch|onoff|pow|cracked|used|solid
export function hitBlock(block, tier) {
  if (!block || block.used && block.type !== 'multi') return { action: 'none' };
  switch (block.type) {
    case 'gift':
      block.used = true;
      return { action: 'item', item: giftContents(tier, block.variant || 0) };
    case 'coin':
      block.used = true;
      return { action: 'coin' };
    case 'multi': {
      block.hits = (block.hits || 0) + 1;
      if (block.hits >= 8) block.used = true;
      return { action: 'coin', multi: true };
    }
    case 'brick':
      if (tier >= TIER.BIG) { block.broken = true; return { action: 'break' }; }
      return { action: 'bump' }; // shakes enemies standing on top
    case 'hidden':
      block.used = true; block.revealed = true;
      return { action: 'item', item: block.contents || 'oneup' };
    case 'note':
      return { action: 'bounce' };
    case 'pswitch':
      block.used = true;
      return { action: 'pswitch' };
    case 'onoff':
      return { action: 'onoff' };
    case 'pow':
      block.used = true; block.broken = true;
      return { action: 'pow' };
    case 'cracked':
      return { action: 'bump' }; // only ground-pound / parcel breaks it
    default:
      return { action: 'bump' };
  }
}

/** Ground-pound landing on a block from above. */
export function poundBlock(block) {
  if (block && (block.type === 'cracked' || block.type === 'brick')) {
    block.broken = true;
    return { action: 'break' };
  }
  return { action: 'none' };
}

// ---- shell state machine ------------------------------------
// states: walk -> shell (still) -> sliding -> shell ... -> revive walk
export function shellTransition(state, event) {
  const table = {
    walk:    { stomp: 'shell', fireball: 'dead', shellHit: 'dead', star: 'dead' },
    shell:   { stomp: 'sliding', kick: 'sliding', pickup: 'carried', revive: 'walk',
               fireball: 'dead', shellHit: 'dead', star: 'dead' },
    sliding: { stomp: 'shell', wall: 'sliding', fireball: 'dead', shellHit: 'dead', star: 'dead' },
    carried: { throw: 'sliding', drop: 'shell' },
  };
  return table[state]?.[event] ?? state;
}

// ---- score chains (stomp/shell consecutive kills) ------------
export const CHAIN_SCORES = [100, 200, 400, 500, 800, 1000, 2000, 4000, 5000, 8000];
export function chainScore(chainIndex) {
  if (chainIndex >= CHAIN_SCORES.length) return { points: 0, oneup: true };
  return { points: CHAIN_SCORES[chainIndex], oneup: false };
}

// ---- P-switch: coins <-> blocks ------------------------------
export function pSwitchState(active, tLeft) {
  return { coinsAreBlocks: active, blocksAreCoins: active, tLeft };
}
export const P_SWITCH_TIME = 11;

// ---- flagpole grab bonus by height fraction (0 bottom..1 top)
export function flagBonus(frac) {
  if (frac >= 0.92) return { points: 5000, fireworks: true, label: 'てっぺん！' };
  if (frac >= 0.7) return { points: 2000, fireworks: false, label: 'すごい！' };
  if (frac >= 0.45) return { points: 800, fireworks: false, label: 'いいね！' };
  if (frac >= 0.2) return { points: 400, fireworks: false, label: '' };
  return { points: 100, fireworks: false, label: '' };
}

// ---- 100 coins = 1UP ------------------------------------------
export function addCoinsToBank(bank, coins) {
  const total = bank + coins;
  return { bank: total % 100, livesGained: Math.floor(total / 100) };
}

// ---- scarf colours unlocked by stamp count --------------------
export const SCARF_COLORS = [
  { name: 'そらいろ', hex: 0xffd93d, need: 0 },
  { name: 'さくら', hex: 0xff9ecb, need: 4 },
  { name: 'みんと', hex: 0x2ee6a8, need: 10 },
  { name: 'ゆうやけ', hex: 0xff7a59, need: 18 },
  { name: 'ほしぞら', hex: 0x7a6fd0, need: 28 },
  { name: 'にじいろ', hex: 0xffffff, need: 40 },
];
export function unlockedScarves(stampCount) {
  return SCARF_COLORS.filter(c => stampCount >= c.need);
}
