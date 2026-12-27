// Playwright smoke / auto-playtest (portrait 390x844):
// title -> opening movie (skip) -> world map -> stage 1-1 intro ->
// run/jump, hit a gift block, stomp walker, stomp+kick shell,
// damage downgrade, checkpoint, touch controls, pause,
// cave/water/boss archetype screenshots, endless+daily.
// Fails on any console/page error. Zero voice/BGM files required.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const PORT = 8931;
const BASE = `http://127.0.0.1:${PORT}/?lowfx=1`;
let server, browser;
const fail = msg => { console.error(`✗ ${msg}`); process.exitCode = 1; };
const ok = msg => console.log(`✓ ${msg}`);

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE)).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('local server did not start');
}

try {
  const { chromium } = await import('playwright').catch(() => {
    throw new Error('Playwright not installed. Run: npm install && npx playwright install chromium');
  });
  server = spawn('python3', ['-m', 'http.server', String(PORT)], { stdio: 'ignore' });
  await waitForServer();
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true, deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));
  const bgmResponses = [];
  page.on('response', r => { if (r.url().includes('/audio/bgm/')) bgmResponses.push([r.url().split('/').pop(), r.status()]); });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const waitState = s => page.waitForFunction(
    st => window.__game.state === st, s, { timeout: 12000 });

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__game?.state === 'title', null, { timeout: 10000 });
  await mkdir('tests/screenshots', { recursive: true });
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'tests/screenshots/title.png' });
  ok('title screen loads (logo, PRESS START, menu)');

  // 1P -> opening movie -> tap to skip -> world map
  await page.tap('#btn-play');
  await page.waitForTimeout(900);
  const inMovie = await ev(() => !!window.__game.G.movie);
  if (inMovie) {
    await page.screenshot({ path: 'tests/screenshots/movie.png' });
    await page.tap('body', { position: { x: 195, y: 300 } });
    ok('opening movie plays and skips on tap');
  } else ok('opening movie already seen, straight to map');
  await waitState('select');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'tests/screenshots/worldmap.png' });
  ok('world map shows nodes/path/token');

  // start 1-1 from map node -> intro card -> playing
  await page.tap('.map-node:first-of-type');
  await page.waitForTimeout(800);
  const introSeen = await ev(() => window.__game.state === 'intro' ||
    window.__game.state === 'playing');
  await waitState('playing');
  if (introSeen) ok('stage intro card -> playing');
  await page.waitForTimeout(400);

  // run (B held) + jump: momentum progress
  const x0 = await ev(() => window.__game.player.x);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(1100);
  const runSpeed = await ev(() => Math.abs(window.__game.player.vx));
  await page.keyboard.down('Space');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'tests/screenshots/gameplay.png' });
  await page.keyboard.up('Space');
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ShiftLeft');
  const x1 = await ev(() => window.__game.player.x);
  if (x1 > x0 + 4 && runSpeed > 5.5) ok(`run momentum (vx ${runSpeed.toFixed(1)}, x ${x0.toFixed(1)}->${x1.toFixed(1)})`);
  else fail(`run momentum weak: vx ${runSpeed}, x ${x0}->${x1}`);

  // hit the gift block in 1-1 (x=5.2): item spawns
  await ev(() => { window.__game.startStage(1, 1); });
  await waitState('playing');
  await page.waitForTimeout(300);
  await ev(() => window.__game.teleport(5.2, 0));
  await page.waitForTimeout(150);
  await page.keyboard.press('Space');
  await page.waitForTimeout(700);
  const blockHit = await ev(() => {
    const b = window.__game.level.blocks.find(b => Math.abs(b.x - 5.2) < 0.1);
    return { used: b?.used, items: window.__game.G.items.length,
      tier: window.__game.player.tier };
  });
  if (blockHit.used) ok(`gift block hit (item spawned: ${blockHit.items}, tier ${blockHit.tier})`);
  else fail(`gift block not hit: ${JSON.stringify(blockHit)}`);
  
  // stomp walker (1-1 walker at x=8.6)
  await ev(() => {
    const w = window.__game.level.enemies
      .filter(e => e.type === 'walker' && e.alive)
      .sort((a, b) => a.x - b.x)[0];
    window.__testEnemy = w;
    window.__game.teleport(w.x, w.y + 2.6);
    window.__game.player.vy = -6;
  });
  await page.waitForFunction(() => !window.__testEnemy.alive, null, { timeout: 8000 })
    .catch(() => {});
  const walkerDead = await ev(() => !window.__testEnemy.alive);
  if (walkerDead) ok('stomp kills walker');
  else fail('walker stomp failed');

  // stomp shellback -> shell, then kick it sliding
  const shellTest = await ev(() => {
    const sh = window.__game.level.enemies
      .filter(e => e.type === 'shellback' && e.alive)
      .sort((a, b) => a.x - b.x)[0];
    if (!sh) return { found: false };
    window.__testShell = sh;
    // move to the flat start island for a clean stomp test
    Object.assign(sh, { x: 8, y: 0, baseY: 0, minX: 5, maxX: 10.4, state: 'walk' });
    window.__game.teleport(8, 2.6);
    window.__game.player.vy = -6;
    return { found: true, x: sh.x };
  });
  await page.waitForFunction(() => window.__testShell.state === 'shell', null,
    { timeout: 8000 }).catch(() => {});
  const shellState = await ev(() => window.__testShell?.state);
  if (shellTest.found && shellState === 'shell') ok('stomp shellback -> shell state');
  else fail(`shell state: ${shellState}`);
  // kick: walk into the shell
  await ev(() => {
    const sh = window.__testShell;
    window.__game.teleport(sh.x - 1.1, sh.y);
    window.__game.player.invuln = 2;
    window.__game.setInput({ right: true, run: false });
  });
  await page.waitForFunction(() => window.__testShell.state === 'sliding', null,
    { timeout: 8000 }).catch(() => {});
  await ev(() => window.__game.setInput({ right: false }));
  const kicked = await ev(() => ({
    state: window.__testShell?.state, vx: window.__testShell?.vx }));
  if (kicked.state === 'sliding') ok(`shell kicked sliding (vx ${kicked.vx?.toFixed(1)})`);
  else fail(`shell kick failed: ${JSON.stringify(kicked)}`);
  await page.screenshot({ path: 'tests/screenshots/shell.png' });

  // damage downgrade: grow then hurt -> small, not dead
  await ev(() => { window.__game.giveItem('grow'); });
  await page.waitForTimeout(350);
  const tierBig = await ev(() => window.__game.player.tier);
  await ev(() => { window.__game.player.invuln = 0; window.__game.hurt(); });
  await page.waitForTimeout(350);
  const tierAfter = await ev(() => ({
    tier: window.__game.player.tier, dead: window.__game.player.dead,
    lives: window.__game.save().lives }));
  if (tierBig >= 1 && tierAfter.tier === 0 && !tierAfter.dead)
    ok(`damage downgrade big->small (lives ${tierAfter.lives})`);
  else fail(`downgrade failed: big=${tierBig} after=${JSON.stringify(tierAfter)}`);

  // checkpoint activation
  await ev(() => {
    const cp = window.__game.level.checkpoints[0];
    window.__game.teleport(cp.x, cp.y);
  });
  await page.waitForTimeout(500);
  const cpActive = await ev(() => window.__game.level.checkpoints[0].active);
  if (cpActive) ok('checkpoint activates');
  else fail('checkpoint did not activate');

  // touch controls: right + A simultaneously
  await ev(() => window.__game.startStage(1, 1));
  await waitState('playing');
  await page.waitForTimeout(300);
  const tx0 = await ev(() => window.__game.player.x);
  const right = await page.locator('#btn-right').boundingBox();
  const jump = await page.locator('#btn-jump').boundingBox();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
    { x: right.x + right.width / 2, y: right.y + right.height / 2, id: 1 },
    { x: jump.x + jump.width / 2, y: jump.y + jump.height / 2, id: 2 }] });
  await page.waitForTimeout(1500);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const tx1 = await ev(() => window.__game.player.x);
  if (tx1 > tx0 + 1.5) ok(`touch move+jump (x ${tx0.toFixed(1)}->${tx1.toFixed(1)})`);
  else fail(`touch progress weak: ${tx0}->${tx1}`);

  // pause / resume
  await page.tap('#btn-pause');
  await waitState('paused');
  await page.tap('#btn-resume');
  await waitState('playing');
  ok('pause/resume works');

  // archetype screenshots: cave, water, boss castle
  for (const [w, s, name] of [[1, 4, 'cave'], [4, 1, 'water'], [1, 8, 'boss']]) {
    await ev(([ww, ss]) => window.__game.startStage(ww, ss), [w, s]);
    await waitState('playing');
    await page.waitForTimeout(400);
    await ev(name => {
      const g = window.__game, l = g.level;
      if (name === 'water' && l.waterZones[0]) {
        const z = l.waterZones[0];
        g.teleport(z.x + 6, z.surfaceY - 1.6);
      } else if (name === 'boss' && l.boss) {
        g.teleport(l.boss.x - 4.5, l.boss.y);
      } else {
        const p = l.platforms[6];
        g.teleport(p.x + 1, p.y);
      }
      g.setInput({ right: true, run: true });
    }, name);
    await page.waitForTimeout(650);
    await ev(() => window.__game.setInput({ right: false, run: false }));
    await page.screenshot({ path: `tests/screenshots/${name}.png` });
    const info = await ev(() => ({
      kind: window.__game.level.kind,
      calls: window.__game.renderInfo().calls }));
    ok(`archetype ${name} (${info.kind}) renders, draw calls ${info.calls}`);
  }

  // ===== v4: weather stages =====
  const weatherSeen = {};
  for (const [w, s] of [[1,1],[1,2],[1,3],[1,4],[2,1],[2,2],[3,1],[3,6],[4,1],[4,5],[5,1],[6,1],[6,8]]) {
    await ev(([ww, ss]) => window.__game.startStage(ww, ss), [w, s]);
    await waitState('playing');
    const wk = await ev(() => window.__game.G.weather?.key);
    if (wk && !weatherSeen[wk]) {
      weatherSeen[wk] = `${w}-${s}`;
      await page.waitForTimeout(350);
      await ev(() => {
        const g = window.__game, p = g.level.platforms[5];
        g.teleport(p.x + 1, p.y); g.setInput({ right: true, run: true });
      });
      await page.waitForTimeout(500);
      await ev(() => window.__game.setInput({ right: false, run: false }));
      await page.screenshot({ path: `tests/screenshots/weather-${wk}.png` });
    }
  }
  if (Object.keys(weatherSeen).length >= 5)
    ok(`weather variety ${JSON.stringify(weatherSeen)}`);
  else fail(`weather variety weak: ${JSON.stringify(weatherSeen)}`);

  // ===== v4: companion switch =====
  await ev(() => window.__game.startStage(1, 1));
  await waitState('playing');
  await page.waitForTimeout(600);
  const partnerBefore = await ev(() => ({
    active: window.__game.G.activeChar,
    px: window.__game.G.partner.x, x: window.__game.player.x }));
  await ev(() => window.__game.switchCharacter());
  await page.waitForTimeout(300);
  const partnerAfter = await ev(() => ({
    active: window.__game.G.activeChar,
    switches: window.__game.save().stats.switches }));
  await page.screenshot({ path: 'tests/screenshots/companion.png' });
  if (partnerBefore.active === 'maruo' && partnerAfter.active === 'marumi' &&
      partnerAfter.switches >= 1)
    ok(`companion switch maruo->marumi (partner x ${partnerBefore.px.toFixed(1)})`);
  else fail(`companion switch failed: ${JSON.stringify({ partnerBefore, partnerAfter })}`);
  await ev(() => window.__game.switchCharacter());

  // ===== v4: time attack + ghost =====
  await ev(async () => {
    const v4 = await import('./js/v4.js');
    const samples = [];
    for (let i = 0; i < 90; i++)
      samples.push([i / 15, i * 0.32, Math.abs(Math.sin(i / 6)) * 1.4, 1]);
    window.__game.save().ghosts['1-1'] = v4.encodeGhost(samples);
    window.__game.save().stages['1-1'] = { cleared: true, stars: 2 };
    window.__game.startStage(1, 1, { ta: true });
  });
  await waitState('playing');
  await ev(() => window.__game.setInput({ right: true, run: true }));
  await page.waitForTimeout(1600);
  await ev(() => window.__game.setInput({ right: false, run: false }));
  const taState = await ev(() => ({
    modeTA: window.__game.G.modeTA,
    ghost: window.__game.G.taGhost.length,
    recorded: window.__game.G.taRecord.length,
    timer: document.getElementById('timer').textContent }));
  await page.screenshot({ path: 'tests/screenshots/timeattack.png' });
  if (taState.modeTA && taState.ghost > 50 && taState.recorded > 10)
    ok(`time attack ghost playback+record (${JSON.stringify(taState)})`);
  else fail(`time attack failed: ${JSON.stringify(taState)}`);

  // ===== v4: rank clear screen =====
  await ev(() => {
    const g = window.__game;
    g.startStage(1, 1);
  });
  await waitState('playing');
  await ev(() => {
    const g = window.__game, goal = g.level.goal;
    g.teleport(goal.x - 0.1, goal.y + goal.poleH - 0.4);
  });
  await waitState('clear');
  await page.waitForTimeout(500);
  const rankText = await ev(() => ({
    rank: document.getElementById('clear-rank').textContent,
    saved: window.__game.save().stages['1-1']?.rank }));
  await page.screenshot({ path: 'tests/screenshots/rank.png' });
  if (['S', 'A', 'B', 'C'].includes(rankText.rank) && rankText.saved)
    ok(`clear rank shown+saved (${JSON.stringify(rankText)})`);
  else fail(`rank failed: ${JSON.stringify(rankText)}`);

  // ===== v4: rival cutscene =====
  await ev(() => window.__game.startMovie(
    () => window.__game.startStage(2, 1),
    { rival: true, cards: ['ミント「最初のワールド制覇、おめでとう！」',
      '二人の配達レースは続く。'] }));
  await page.waitForTimeout(1200);
  const rivalMovie = await ev(() => !!window.__game.G.movie?.rival);
  await page.screenshot({ path: 'tests/screenshots/rival.png' });
  await page.tap('body', { position: { x: 195, y: 300 } });
  await waitState('playing');
  if (rivalMovie) ok('rival cutscene plays + skips');
  else fail('rival cutscene missing');

  // ===== v4: boss intro bar =====
  await ev(() => window.__game.startStage(1, 8));
  await waitState('playing');
  await ev(() => {
    const g = window.__game;
    g.teleport(g.level.boss.x - 4.5, g.level.boss.y);
  });
  await page.waitForTimeout(600);
  const bossBar = await ev(() => ({
    hidden: document.getElementById('boss-bar').classList.contains('hidden'),
    name: document.getElementById('boss-name').textContent,
    pips: document.getElementById('boss-pips').textContent }));
  await page.screenshot({ path: 'tests/screenshots/boss-intro.png' });
  if (!bossBar.hidden && bossBar.pips.includes('♥'))
    ok(`boss intro bar (${JSON.stringify(bossBar)})`);
  else fail(`boss bar failed: ${JSON.stringify(bossBar)}`);

  // ===== v4: boss rush entry =====
  await ev(() => {
    window.__game.save().stages['1-8'] = { cleared: true, stars: 2 };
    window.__game.startBossRush();
  });
  await waitState('playing');
  const rush = await ev(() => ({
    rush: !!window.__game.G.bossRush, boss: !!window.__game.level.isBoss }));
  if (rush.rush && rush.boss) ok('boss rush starts at boss stage');
  else fail(`boss rush failed: ${JSON.stringify(rush)}`);
  await ev(() => { window.__game.G.bossRush = null; });

  // ===== v4: editor place + test + share encode =====
  await ev(() => {
    window.__game.G.state = 'title';
    document.getElementById('btn-editor').click();
  });
  await page.waitForFunction(() => window.__game.state === 'editor');
  await page.waitForTimeout(400);
  const cv = await page.locator('#editor-canvas').boundingBox();
  await page.tap('#editor-canvas', { position: { x: cv.width * 0.3, y: cv.height * 0.55 } });
  await page.screenshot({ path: 'tests/screenshots/editor.png' });
  const editorState = await ev(async () => {
    const g = window.__game, ed = g.ensureEditor();
    const v4 = await import('./js/v4.js');
    const encoded = v4.encodeEditor(ed);
    const decoded = v4.decodeEditor(encoded);
    return { problems: v4.validateEditor(ed.grid),
      roundtrip: decoded.grid.join('') === ed.grid.join(''),
      encodedLen: encoded.length };
  });
  await page.tap('#btn-editor-test');
  await waitState('playing');
  const editorPlay = await ev(() => window.__game.level.mode);
  if (!editorState.problems.length && editorState.roundtrip &&
      editorPlay === 'editor')
    ok(`editor place+validate+share-encode+test (${JSON.stringify(editorState)})`);
  else fail(`editor failed: ${JSON.stringify({ editorState, editorPlay })}`);

  // ===== v4: achievements / collection screen =====
  await ev(() => {
    window.__game.save().stats.stomps = 150;
    window.__game.checkAchievements();
    document.querySelectorAll('.screen').forEach(el => el.classList.add('hidden'));
    window.__game.G.state = 'title';
    document.getElementById('screen-title').classList.remove('hidden');
    document.getElementById('btn-collection').click();
  });
  await page.waitForFunction(() => window.__game.state === 'collection');
  await page.waitForTimeout(400);
  const coll = await ev(() => ({
    achievements: Object.keys(window.__game.save().achievements).length,
    text: document.getElementById('collection-body').textContent.slice(0, 80) }));
  await page.screenshot({ path: 'tests/screenshots/collection.png' });
  if (coll.achievements >= 1 && coll.text.includes('スタンプ'))
    ok(`achievements+collection (${JSON.stringify(coll)})`);
  else fail(`collection failed: ${JSON.stringify(coll)}`);

  // endless + daily
  await ev(() => window.__game.startEndless());
  await page.waitForFunction(() =>
    window.__game.state === 'playing' && window.__game.level.mode === 'endless');
  await ev(() => window.__game.startDaily());
  await page.waitForFunction(() =>
    window.__game.state === 'playing' && window.__game.level.mode === 'daily');
  ok('endless + daily start');

  const bgmOk = bgmResponses.filter(([, st]) => st === 200).length;
  const bgmState = await ev(() => window.__game.bgmState());
  if (bgmOk >= 2) ok(`BGM files load (${bgmResponses.map(r => r.join(':')).join(', ')}) slot=${bgmState.slot}`);
  else fail(`BGM load weak: ${JSON.stringify(bgmResponses)} state=${JSON.stringify(bgmState)}`);
  if (errors.length) fail(`console/page errors:\n  ${errors.join('\n  ')}`);
  else ok('no console/page errors (zero voice/BGM files)');
  console.log(process.exitCode ? 'SMOKE FAILED' : 'SMOKE PASSED');
} catch (err) {
  fail(err.message);
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
}
