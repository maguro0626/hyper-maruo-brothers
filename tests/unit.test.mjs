// Unit tests: level generation/validation (all 48 stages + endless/daily),
// physics tuning envelope, save merge/migration/export-import, star rules.
// Run: npm test   (node --test, no dependencies)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUNING, jumpPhysics } from '../js/tuning.js';
import { WORLDS, generateLevel, dailyLevel, validateLevel, hashSeed } from '../js/levels.js';
import { defaultSave, mergeSave, importSave, exportSave, recordClear } from '../js/save.js';

test('jump physics matches research envelope', () => {
  const p = jumpPhysics(1);
  assert.ok(Math.abs(p.timeToApex - 0.36) < 0.01, `timeToApex ${p.timeToApex}`);
  assert.ok(TUNING.jumpHeight >= 3.0 && TUNING.jumpHeight <= 3.3);
  assert.ok(TUNING.coyoteTime >= 0.1 && TUNING.coyoteTime <= 0.14);
  assert.ok(TUNING.jumpBufferTime >= 0.12 && TUNING.jumpBufferTime <= 0.16);
  assert.ok(TUNING.jumpCutMult >= 0.4 && TUNING.jumpCutMult <= 0.55);
  assert.ok(p.maxRequiredGap >= 3.2, `maxRequiredGap ${p.maxRequiredGap}`);
  // low-gravity world keeps the same jump height, longer air time
  const low = jumpPhysics(0.72);
  assert.ok(low.airTime > p.airTime);
  assert.ok(Math.abs(low.jumpVelocity ** 2 / (2 * low.gravity) - TUNING.jumpHeight) < 1e-9);
});

test('all 48 stages generate deterministically and validate', () => {
  for (const w of WORLDS) {
    for (let s = 1; s <= 8; s++) {
      const a = generateLevel({ world: w.id, stage: s });
      const b = generateLevel({ world: w.id, stage: s });
      assert.equal(a.length, b.length, `${w.id}-${s} not deterministic`);
      assert.equal(a.platforms.length, b.platforms.length);
      const problems = validateLevel(a);
      assert.deepEqual(problems, [], `${w.id}-${s}: ${problems.join('; ')}`);
      assert.equal(a.gems.length, 3);
      assert.ok(a.goal, `${w.id}-${s} has goal`);
      assert.ok(a.checkpoints.length >= 3, `${w.id}-${s} checkpoints`);
      assert.ok(a.coins.length >= 40, `${w.id}-${s} coins ${a.coins.length}`);
      assert.ok(a.parTime >= 40 && a.parTime <= 110, `${w.id}-${s} par ${a.parTime}`);
      if (s === 8) {
        assert.ok(a.isBoss && a.boss && a.boss.hp === 3, `${w.id}-8 boss`);
      }
    }
  }
});

test('world features appear', () => {
  const types = w => new Set(generateLevel({ world: w, stage: 6 }).platforms.map(p => p.type));
  assert.ok(types(1).has('moving'));
  assert.ok(generateLevel({ world: 2, stage: 6 }).windZones.length > 0, 'wind zones');
  assert.ok(types(3).has('ice') || types(3).has('crumble'));
  assert.ok(types(4).has('buoyant') || types(4).has('oneway'));
  assert.ok(types(5).has('conveyor') || types(5).has('moving'));
  const springs = WORLDS.some(w => generateLevel({ world: w.id, stage: 5 }).springs.length > 0);
  assert.ok(springs, 'springs exist somewhere');
  const enemyTypes = new Set();
  for (const w of WORLDS) for (let s = 1; s <= 8; s++)
    generateLevel({ world: w.id, stage: s }).enemies.forEach(e => enemyTypes.add(e.type));
  for (const t of ['walker', 'flyer', 'hopper', 'spiky', 'chaser', 'boss'])
    assert.ok(enemyTypes.has(t), `enemy type ${t}`);
  const pickupTypes = new Set();
  for (const w of WORLDS) generateLevel({ world: w.id, stage: 6 }).pickups.forEach(p => pickupTypes.add(p.type));
  assert.ok(pickupTypes.size >= 3, `pickups ${[...pickupTypes]}`);
});

test('endless and daily seeds validate across many seeds', () => {
  for (let i = 0; i < 25; i++) {
    const e = generateLevel({ world: 1 + (i % 6), stage: 5, mode: 'endless', seed: hashSeed('e' + i) });
    assert.deepEqual(validateLevel(e), [], `endless seed ${i}`);
    assert.ok(e.length > 1200, 'endless is long');
  }
  for (let d = 1; d <= 28; d++) {
    const daily = dailyLevel(new Date(2026, 0, d));
    assert.deepEqual(validateLevel(daily), [], `daily Jan ${d}`);
    assert.equal(daily.dailyKey, `2026-1-${d}`);
  }
  // same date => same daily level
  assert.equal(dailyLevel(new Date(2026, 11, 27)).length,
    dailyLevel(new Date(2026, 11, 27)).length);
});

test('save merge / migration / corrupt data', () => {
  assert.deepEqual(mergeSave(null), defaultSave());
  assert.deepEqual(mergeSave('garbage'), defaultSave());
  assert.deepEqual(mergeSave({ version: 1, unlocked: 999 }).unlocked, 48);
  const merged = mergeSave({ version: 1, unlocked: 5, settings: { muted: true, musicVol: 5 } });
  assert.equal(merged.unlocked, 5);
  assert.equal(merged.settings.muted, true);
  assert.equal(merged.settings.musicVol, 1); // clamped
  assert.equal(merged.settings.sfxVol, defaultSave().settings.sfxVol); // default kept
  const migrated = mergeSave({ unlocked: 3, stars: { '1-1': 3, '1-2': 1 } }); // v0 shape
  assert.equal(migrated.version, 1);
  assert.equal(migrated.stages['1-1'].stars, 3);
  assert.equal(migrated.stages['1-1'].cleared, true);
});

test('save export/import round-trip and rejection', () => {
  const save = defaultSave();
  save.unlocked = 12; save.totalCoins = 345;
  const back = importSave(exportSave(save));
  assert.equal(back.unlocked, 12);
  assert.equal(back.totalCoins, 345);
  assert.throws(() => importSave('{nope'));
  assert.throws(() => importSave(JSON.stringify({ version: 99 })));
});

test('star rules and unlocking', () => {
  const level = generateLevel({ world: 1, stage: 1 });
  const save = defaultSave();
  // slow, no gems, damage => 1 star, unlocks 1-2
  let stars = recordClear(save, level,
    { coins: 0, gems: 0, time: level.parTime + 60, damage: 2 });
  assert.equal(stars, 1);
  assert.equal(save.unlocked, 2);
  // gems + no damage => 3 stars, best time kept
  stars = recordClear(save, level,
    { coins: 10, gems: 3, time: level.parTime + 30, damage: 0 });
  assert.equal(stars, 3);
  assert.equal(save.stages['1-1'].stars, 3);
  assert.equal(save.stages['1-1'].bestTime, level.parTime + 30);
  // final stage does not overflow unlock
  const last = generateLevel({ world: 6, stage: 8 });
  recordClear(save, last, { coins: 0, gems: 0, time: 999, damage: 1 });
  assert.equal(save.unlocked, 48);
});
