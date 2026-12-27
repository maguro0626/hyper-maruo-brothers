// Unit tests: jump envelope, power tiers, blocks, shell machine,
// archetypes + reachability (48 stages), save migration, voice/BGM slots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING, jumpPhysics } from '../js/tuning.js';
import { WORLDS, ARCHETYPES, generateLevel, dailyLevel, validateLevel, hashSeed } from '../js/levels.js';
import { defaultSave, mergeSave, importSave, exportSave, recordClear, SAVE_VERSION } from '../js/save.js';
import { TIER, applyItem, applyDamage, giftContents, hitBlock, poundBlock,
  shellTransition, chainScore, flagBonus, addCoinsToBank, unlockedScarves } from '../js/systems.js';
import { BGM_SLOTS, slotForLevel } from '../js/bgm.js';
import { BGM_TRACKS } from '../js/bgm-manifest.js';
import { VOICE_FILES } from '../js/voice-manifest.js';

test('jump envelope: walk/run/spin/triple/long', () => {
  const p = jumpPhysics(1);
  assert.ok(Math.abs(p.timeToApex - 0.36) < 0.01);
  assert.ok(TUNING.walkSpeed < TUNING.runSpeed);
  assert.ok(p.runJumpHeight > TUNING.jumpHeight);
  assert.ok(p.runJumpDistance > p.maxJumpDistance * 1.5);
  assert.ok(p.spinJumpHeight < TUNING.jumpHeight);
  assert.ok(p.tripleJumpHeight > p.runJumpHeight * 1.3);
  assert.ok(p.longJumpDistance > p.runJumpDistance);
  assert.ok(p.maxRunGap >= 4.5);
  assert.ok(jumpPhysics(0.72).airTime > p.airTime);
});

test('power tiers: grow/fire/cape/reserve/downgrade/death', () => {
  assert.equal(applyItem(TIER.SMALL, 'grow').tier, TIER.BIG);
  assert.equal(applyItem(TIER.BIG, 'fire').tier, TIER.FIRE);
  assert.equal(applyItem(TIER.BIG, 'cape').tier, TIER.CAPE);
  assert.equal(applyItem(TIER.SMALL, 'fire').tier, TIER.BIG);
  const stored = applyItem(TIER.FIRE, 'cape');
  assert.equal(stored.tier, TIER.FIRE);
  assert.equal(stored.reserve, 'cape');
  assert.equal(applyDamage(TIER.FIRE).tier, TIER.BIG);
  assert.equal(applyDamage(TIER.BIG).tier, TIER.SMALL);
  assert.equal(applyDamage(TIER.SMALL).dead, true);
  assert.equal(giftContents(TIER.SMALL), 'grow');
  assert.equal(giftContents(TIER.BIG, 0), 'fire');
  assert.equal(giftContents(TIER.BIG, 1), 'cape');
});

test('blocks: gift/coin/multi/brick/hidden/note/pswitch/onoff/pow/cracked', () => {
  const gift = { type: 'gift', variant: 0 };
  assert.deepEqual(hitBlock(gift, TIER.SMALL), { action: 'item', item: 'grow' });
  assert.equal(hitBlock(gift, TIER.BIG).action, 'none');
  assert.equal(hitBlock({ type: 'coin' }, 0).action, 'coin');
  const multi = { type: 'multi' };
  for (let i = 0; i < 8; i++) assert.equal(hitBlock(multi, 0).action, 'coin');
  assert.equal(multi.used, true);
  assert.equal(hitBlock({ type: 'brick' }, TIER.SMALL).action, 'bump');
  const brick = { type: 'brick' };
  assert.equal(hitBlock(brick, TIER.BIG).action, 'break');
  assert.equal(brick.broken, true);
  const hidden = { type: 'hidden', contents: 'oneup' };
  assert.equal(hitBlock(hidden, 0).item, 'oneup');
  assert.equal(hidden.revealed, true);
  assert.equal(hitBlock({ type: 'note' }, 0).action, 'bounce');
  assert.equal(hitBlock({ type: 'pswitch' }, 0).action, 'pswitch');
  assert.equal(hitBlock({ type: 'onoff' }, 0).action, 'onoff');
  assert.equal(hitBlock({ type: 'pow' }, 0).action, 'pow');
  assert.equal(hitBlock({ type: 'cracked' }, TIER.BIG).action, 'bump');
  assert.equal(poundBlock({ type: 'cracked' }).action, 'break');
  assert.equal(poundBlock({ type: 'gift' }).action, 'none');
});

test('shell machine + chain + flag bonus + coin bank + scarves', () => {
  assert.equal(shellTransition('walk', 'stomp'), 'shell');
  assert.equal(shellTransition('shell', 'kick'), 'sliding');
  assert.equal(shellTransition('shell', 'pickup'), 'carried');
  assert.equal(shellTransition('carried', 'throw'), 'sliding');
  assert.equal(shellTransition('sliding', 'stomp'), 'shell');
  assert.equal(shellTransition('shell', 'revive'), 'walk');
  assert.equal(chainScore(0).points, 100);
  assert.equal(chainScore(2).points, 400);
  assert.equal(chainScore(10).oneup, true);
  assert.equal(flagBonus(0.95).points, 5000);
  assert.equal(flagBonus(0.95).fireworks, true);
  assert.equal(flagBonus(0.1).points, 100);
  assert.deepEqual(addCoinsToBank(98, 5), { bank: 3, livesGained: 1 });
  assert.ok(unlockedScarves(48).length >= 5);
});

test('all 48 stages: distinct archetypes, deterministic, reachable', () => {
  const names = new Set();
  for (const w of WORLDS) for (let s = 1; s <= 8; s++) {
    const a = generateLevel({ world: w.id, stage: s });
    const b = generateLevel({ world: w.id, stage: s });
    assert.equal(a.length, b.length, `${w.id}-${s} deterministic`);
    assert.deepEqual(validateLevel(a), [], `${w.id}-${s}: ${validateLevel(a).join('; ')}`);
    names.add(a.archetype.name);
    assert.equal(a.gems.length, 3);
    assert.ok(a.goal && a.goal.poleH >= 6);
    assert.ok(a.blocks.some(x => x.type === 'gift'));
    assert.ok(a.bonus && a.pipes.some(p => p.warp === 'bonus'));
    assert.ok(a.stamp && a.timeLimit > a.parTime);
    assert.ok(a.enemies.length >= 5);
    if (s === 8) assert.ok(a.isBoss && a.boss.hp === 3);
    if (s % 2 === 1 && s !== 8) assert.ok(a.parcel && a.mailbox);
    if ([3, 5, 6].includes(s)) assert.ok(a.key && a.keyhole);
  }
  assert.equal(names.size, 48);
  assert.equal(ARCHETYPES.length, 48);
});

test('archetype features + enemy roster', () => {
  const byKind = kind => {
    for (let w = 1; w <= 6; w++) for (let s = 1; s <= 8; s++) {
      const l = generateLevel({ world: w, stage: s });
      if (l.kind === kind) return l;
    }
  };
  assert.ok(byKind('water').waterZones.length > 0);
  assert.ok(byKind('water').enemies.some(e => e.type === 'fish'));
  assert.ok(byKind('castle').firebars.length + byKind('castle').lavaZones.length > 0);
  assert.ok(byKind('ghost').doors.length >= 2);
  assert.ok(byKind('ghost').enemies.some(e => e.type === 'ghost'));
  assert.equal(byKind('autoscroll').autoscroll, true);
  assert.ok(Math.max(...byKind('vertical').platforms.map(p => p.y)) > 18);
  assert.ok(byKind('cannon').cannons.length > 0);
  const types = new Set();
  for (let w = 1; w <= 6; w++) for (let s = 1; s <= 8; s++)
    generateLevel({ world: w, stage: s }).enemies.forEach(e => types.add(e.type));
  for (const t of ['walker','shellback','winged','plant','thrower','cloud',
                   'ghost','skeleton','crusher','fish','spiky','boss'])
    assert.ok(types.has(t), `enemy ${t}`);
});

test('endless and daily validate', () => {
  for (let i = 0; i < 20; i++) {
    const e = generateLevel({ world: 1 + (i % 6), stage: 5, mode: 'endless', seed: hashSeed('e' + i) });
    assert.deepEqual(validateLevel(e), [], `endless ${i}`);
  }
  for (let d = 1; d <= 28; d++)
    assert.deepEqual(validateLevel(dailyLevel(new Date(2026, 0, d))), [], `daily ${d}`);
});

test('save v1 -> v2 migration', () => {
  const merged = mergeSave({ version: 1, unlocked: 13, totalCoins: 500,
    stages: { '1-1': { stars: 3, cleared: true } }, settings: { muted: true } });
  assert.equal(merged.version, SAVE_VERSION);
  assert.equal(merged.unlocked, 13);
  assert.equal(merged.stages['1-1'].stars, 3);
  assert.equal(merged.lives, 5);
  assert.deepEqual(merged.stamps, {});
  assert.equal(merged.settings.voiceOn, true);
  assert.deepEqual(mergeSave(null), defaultSave());
  assert.equal(mergeSave({ version: 2, lives: 0 }).lives, 0);
  assert.equal(importSave(exportSave(merged)).unlocked, 13);
  assert.throws(() => importSave(JSON.stringify({ version: 99 })));
});

test('recordClear stamp + secret shortcut', () => {
  const level = generateLevel({ world: 1, stage: 3 });
  const save = defaultSave(); save.unlocked = 3;
  const stars = recordClear(save, level,
    { coins: 10, gems: 3, time: 30, damage: 0, stamp: true, secret: true });
  assert.equal(stars, 3);
  assert.equal(save.stamps['1-3'], true);
  assert.equal(save.secretExits['1-3'], true);
  assert.ok(save.unlocked >= 6);
});

test('voice/BGM manifests valid with zero files', () => {
  assert.ok(BGM_SLOTS.includes('title') && BGM_SLOTS.includes('boss'));
  assert.equal(slotForLevel(generateLevel({ world: 1, stage: 8 })), 'boss');
  assert.equal(slotForLevel(generateLevel({ world: 4, stage: 1 })), 'water');
  assert.equal(slotForLevel(null), 'title');
  for (const [slot, track] of Object.entries(BGM_TRACKS)) {
    assert.ok(BGM_SLOTS.includes(slot));
    assert.ok(track.file && track.licence);
  }
  for (const [id, files] of Object.entries(VOICE_FILES)) {
    assert.ok(Number(id) >= 1 && Number(id) <= 50);
    for (const f of [].concat(files)) assert.match(f, /voice_\d+[a-c]?\.mp3$/);
  }
});
