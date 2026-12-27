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
import { WEATHERS, assignWeather, calcRank, rankValue, betterRank, medalFor,
  comboMultiplier, encodeGhost, decodeGhost, EDITOR_W, EDITOR_H, TILES,
  encodeEditor, decodeEditor, validateEditor, ACHIEVEMENTS,
  evaluateAchievements, COSTUMES, BOSS_NAMES, RIVAL, RIVAL_CUTSCENES,
  partnerStarSpots } from '../js/v4.js';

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

test('v4 weather: shape, coverage, distinct per world, kind overrides', () => {
  const keys = ['clear', 'sunset', 'night', 'rain', 'snow', 'petals', 'fog', 'storm'];
  assert.deepEqual(Object.keys(WEATHERS).sort(), [...keys].sort());
  for (const w of Object.values(WEATHERS)) {
    assert.ok(w.label && w.icon);
    assert.equal(w.sky.length, 3);
    for (const c of [...w.sky, w.fog, w.sun, w.particleColor])
      assert.ok(Number.isInteger(c) && c >= 0 && c <= 0xffffff);
    assert.ok(w.fogNear < w.fogFar && w.sunI > 0 && w.hemiI > 0 && w.exposure > 0);
    assert.match(w.tint, /^rgba\(/);
    assert.ok(['none', 'rain', 'snow', 'petals', 'fireflies', 'motes', 'embers']
      .includes(w.particle));
    assert.equal(typeof w.wind, 'number');
    assert.equal(typeof w.dark, 'boolean');
  }
  const all = new Set();
  for (let world = 1; world <= 6; world++) {
    const perWorld = new Set();
    for (let stage = 1; stage <= 8; stage++) {
      const kind = ARCHETYPES[(world - 1) * 8 + stage - 1].kind;
      const weather = assignWeather(world, stage, kind);
      assert.ok(keys.includes(weather), `${world}-${stage} ${weather}`);
      assert.equal(weather, assignWeather(world, stage, kind), 'deterministic');
      perWorld.add(weather); all.add(weather);
      if (kind === 'cave' || kind === 'ghost')
        assert.ok(['night', 'fog'].includes(weather), `${world}-${stage} ${kind}`);
      if (stage === 8 && kind === 'castle')
        assert.ok(['storm', 'night', 'sunset'].includes(weather), `${world}-8 boss`);
    }
    assert.ok(perWorld.size >= 3, `world ${world} distinct: ${[...perWorld]}`);
  }
  assert.ok(all.size >= 6, `distinct overall: ${[...all]}`);
  // Fitting palettes: icy world leans snow, final world leans night/storm/fog.
  const w3 = Array.from({ length: 8 }, (_, i) =>
    assignWeather(3, i + 1, ARCHETYPES[16 + i].kind));
  assert.ok(w3.filter(x => x === 'snow').length >= 3);
  const w6 = Array.from({ length: 8 }, (_, i) =>
    assignWeather(6, i + 1, ARCHETYPES[40 + i].kind));
  assert.ok(w6.every(x => ['night', 'storm', 'fog'].includes(x)));
  assert.ok(['night', 'fog'].includes(assignWeather(1, 4, 'cave')));
  assert.ok(['storm', 'night', 'sunset'].includes(assignWeather(6, 8, 'castle')));
});

test('v4 rank ordering S vs C, gates, medal, combo', () => {
  const perfect = calcRank({ time: 40, parTime: 60, coins: 50, totalCoins: 50,
    gems: 3, damage: 0, stamp: true, parcel: true });
  assert.equal(perfect.rank, 'S');
  assert.ok(perfect.score >= 85 && perfect.score <= 100);
  assert.equal(perfect.parts.time + perfect.parts.coins
    + perfect.parts.gems + perfect.parts.damage, perfect.score);
  const poor = calcRank({ time: 180, parTime: 60, coins: 2, totalCoins: 50,
    gems: 0, damage: 4, stamp: false, parcel: false });
  assert.equal(poor.rank, 'C');
  assert.ok(poor.score < perfect.score);
  // Fast but battered / slow but thorough must not reach S.
  assert.notEqual(calcRank({ time: 35, parTime: 60, coins: 50, totalCoins: 50,
    gems: 3, damage: 3, stamp: true, parcel: true }).rank, 'S');
  assert.notEqual(calcRank({ time: 90, parTime: 60, coins: 50, totalCoins: 50,
    gems: 3, damage: 0, stamp: true, parcel: true }).rank, 'S');
  assert.deepEqual([rankValue('S'), rankValue('A'), rankValue('B'), rankValue('C')],
    [4, 3, 2, 1]);
  assert.equal(betterRank('B', 'S'), 'S');
  assert.equal(betterRank('A', 'C'), 'A');
  assert.equal(medalFor(85, 100), 'gold');
  assert.equal(medalFor(86, 100), 'silver');
  assert.equal(medalFor(105, 100), 'silver');
  assert.equal(medalFor(135, 100), 'bronze');
  assert.equal(medalFor(136, 100), null);
  assert.equal(medalFor(10, 0), null);
  assert.equal(comboMultiplier(0), 1);
  assert.equal(comboMultiplier(1), 1.1);
  assert.equal(comboMultiplier(10), 2);
  assert.equal(comboMultiplier(99), 3);
});

test('v4 ghost roundtrip, facing, empty, compact', () => {
  assert.equal(encodeGhost([]), '');
  assert.deepEqual(decodeGhost(''), []);
  assert.deepEqual(decodeGhost('not-a-ghost'), []);
  const samples = [];
  for (let i = 0; i < 120; i++)
    samples.push([i / 15, i * 0.53, Math.sin(i / 6) * 2.37, i < 60 ? 1 : -1]);
  const encoded = encodeGhost(samples);
  assert.ok(encoded.startsWith('g1.'));
  assert.match(encoded, /^g1\.[0-9a-z]+$/);
  assert.ok(encoded.length < JSON.stringify(samples).length / 2, 'compact');
  const decoded = decodeGhost(encoded);
  assert.equal(decoded.length, samples.length);
  samples.forEach(([t, x, y, f], i) => {
    assert.ok(Math.abs(decoded[i][0] - t) <= 0.06, `t ${i}`);
    assert.ok(Math.abs(decoded[i][1] - x) <= 0.06, `x ${i}`);
    assert.ok(Math.abs(decoded[i][2] - y) <= 0.06, `y ${i}`);
    assert.equal(decoded[i][3], f, `facing ${i}`);
  });
  // Missing t defaults to 1/15s steps.
  const noTime = decodeGhost(encodeGhost([[0, 0, 1], [1.02, 0.5, 1], [2.04, 0, -1]]));
  assert.equal(noTime.length, 3);
  assert.ok(Math.abs(noTime[1][0] - 1 / 15) < 0.001);
  assert.ok(Math.abs(noTime[2][0] - 2 / 15) < 0.001);
  assert.equal(noTime[2][3], -1);
});

test('v4 editor roundtrip, padding, validate', () => {
  assert.equal(EDITOR_W, 64);
  assert.equal(EDITOR_H, 16);
  assert.equal(TILES['#'], 'ground');
  assert.equal(TILES.P, 'start');
  assert.equal(TILES.G, 'goal');
  const grid = Array.from({ length: EDITOR_H }, () => '.'.repeat(EDITOR_W));
  grid[14] = '..P....o?wBk^S*....................G......................';
  grid[15] = '#'.repeat(EDITOR_W);
  const encoded = encodeEditor({ name: 'テスト コース!', world: 3, grid });
  assert.ok(encoded.startsWith('e1.'));
  assert.match(encoded, /^e1\.[0-9A-Za-z%._-]+$/);
  const decoded = decodeEditor(encoded);
  assert.equal(decoded.name, 'テスト コース!');
  assert.equal(decoded.world, 3);
  assert.deepEqual(decoded.grid, grid.map(r => r.padEnd(EDITOR_W, '.')));
  assert.deepEqual(validateEditor(decoded), []);
  assert.deepEqual(validateEditor(grid), []);
  // Short grids are padded to full size.
  const short = decodeEditor(encodeEditor({ name: '', world: 1, grid: ['P.G', '###'] }));
  assert.equal(short.grid.length, EDITOR_H);
  assert.ok(short.grid.every(r => r.length === EDITOR_W));
  assert.ok(short.grid[0].startsWith('P.G'));
  // Validation reports missing start/goal/ground in Japanese.
  const problems = validateEditor(['....', '.oo.']);
  assert.equal(problems.length, 3);
  assert.ok(problems.every(p => typeof p === 'string' && p.length > 0));
  assert.ok(validateEditor({ grid: ['P..', '###'] }).length >= 1); // no goal
  assert.deepEqual(decodeEditor('garbage').grid.length, EDITOR_H);
});

test('v4 achievements evaluate + costumes locked/unlocked', () => {
  assert.ok(ACHIEVEMENTS.length >= 24);
  assert.equal(new Set(ACHIEVEMENTS.map(a => a.id)).size, ACHIEVEMENTS.length);
  for (const a of ACHIEVEMENTS) {
    assert.ok(a.id && a.icon && a.name && a.desc);
    assert.equal(a.check(null, null), false, `${a.id} defensive`);
    assert.equal(a.check({}, {}), false, `${a.id} empty`);
  }
  assert.deepEqual(evaluateAchievements({}, {}), []);
  const stages = {};
  for (let w = 1; w <= 6; w++) for (let s = 1; s <= 8; s++)
    stages[`${w}-${s}`] = { cleared: true, stars: 3, gems: 3, rank: 'S', stamp: true };
  const stamps = Object.fromEntries(Object.keys(stages).map(k => [k, true]));
  const richSave = { stages, stamps, totalCoins: 1500, ending: true, lives: 12,
    endlessBest: 800, secretExits: { '1-3': true }, daily: { '2026-12-28': true },
    achievements: ['first_clear'] };
  const richStats = { stomps: 150, maxCombo: 12, noDamageClear: true,
    speedClear: true, taGold: true, bossRushClear: true, editorCreated: true,
    editorShared: true, companionSwitches: 2, partnerStars: 12,
    photosTaken: 1, parcelDeliveries: 12 };
  const earned = evaluateAchievements(richSave, richStats);
  for (const id of ['world_clear', 'all_clear', 'coins_100', 'coins_1000',
    'stamps_10', 'stamps_48', 'rank_s', 'rank_s_10', 'no_damage', 'speed_clear',
    'stomps_100', 'combo_10', 'ta_gold', 'boss_rush', 'editor_created',
    'editor_shared', 'companion_switch', 'partner_stars_10', 'photo',
    'endless_500', 'daily_clear', 'secret_exit', 'parcels_10', 'lives_10',
    'gems_50'])
    assert.ok(earned.includes(id), `earned ${id}`);
  assert.ok(!earned.includes('first_clear'), 'already owned excluded');

  assert.ok(COSTUMES.length >= 8);
  assert.equal(COSTUMES[0].unlock({}, {}), true, 'first always unlocked');
  assert.equal(COSTUMES[0].unlock(null, null), true);
  for (const c of COSTUMES.slice(1)) {
    assert.ok(c.id && c.name && c.need);
    for (const hex of [c.suit, c.cap, c.scarf])
      assert.ok(Number.isInteger(hex) && hex >= 0 && hex <= 0xffffff);
    assert.equal(c.unlock({}, {}), false, `${c.id} locked on empty save`);
    assert.equal(c.unlock(null, null), false, `${c.id} defensive`);
  }
  const costumeSave = { ...richSave,
    achievements: Array.from({ length: 12 }, (_, i) => `a${i}`) };
  for (const c of COSTUMES)
    assert.equal(c.unlock(costumeSave, richStats), true, `${c.id} unlocked when rich`);
});

test('v4 boss names, rival, cutscenes, partner stars', () => {
  for (let w = 1; w <= 6; w++)
    assert.ok(BOSS_NAMES[w].name && BOSS_NAMES[w].title);
  assert.equal(RIVAL.name, 'ミント');
  assert.ok(RIVAL.title);
  for (const key of ['intro', 'taunt', 'race', 'lose'])
    assert.ok(RIVAL.lines[key].length >= 2 && RIVAL.lines[key].every(l => l.length > 0));
  for (let w = 1; w <= 5; w++)
    assert.ok(RIVAL_CUTSCENES[w].length >= 2);
  for (let w = 1; w <= 6; w++) for (let s = 1; s <= 8; s++) {
    const spots = partnerStarSpots(w, s);
    assert.equal(spots.length, 1);
    assert.ok(spots[0].frac >= 0.3 && spots[0].frac <= 0.8);
    assert.equal(typeof spots[0].dy, 'number');
    assert.deepEqual(spots, partnerStarSpots(w, s), 'deterministic');
  }
});
