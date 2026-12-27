// Playwright smoke test (automated playtest, per RESEARCH.md):
// serves the game, loads it in a portrait phone viewport (390x844),
// starts stage 1-1, moves/jumps via keyboard AND touch, asserts the
// player actually progresses via window.__game, screenshots title +
// gameplay, and fails on any console/page error.
//
// Setup:  npm install && npx playwright install chromium
// Run:    npm run smoke        (or: node tests/smoke.mjs)
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

const PORT = 8931;
const BASE = `http://127.0.0.1:${PORT}/`;
let server, browser;
const fail = msg => { console.error(`✗ ${msg}`); process.exitCode = 1; };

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
    viewport: { width: 390, height: 844 }, // portrait phone
    hasTouch: true, isMobile: true, deviceScaleFactor: 2,
  });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(String(e)));

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__game?.state === 'title', null, { timeout: 10000 });
  await mkdir('tests/screenshots', { recursive: true });
  await page.screenshot({ path: 'tests/screenshots/title.png' });
  console.log('✓ title screen loads (portrait 390x844)');

  // start via UI: あそぶ -> stage 1-1
  await page.tap('#btn-play');
  await page.waitForSelector('#stage-grid button');
  await page.tap('#stage-grid button:first-child');
  await page.waitForFunction(() => window.__game.state === 'playing');
  console.log('✓ stage 1-1 started via touch UI');

  // keyboard: run right + jump repeatedly, assert progress
  const x0 = await page.evaluate(() => window.__game.player.x);
  await page.keyboard.down('ArrowRight');
  // Headless frame timing varies; keep hopping (with an occasional dash)
  // until the player has clearly progressed, bounded by a timeout.
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(420);
    await page.keyboard.down('Space');
    await page.waitForTimeout(240);
    await page.keyboard.up('Space');
    if (i % 5 === 4) await page.keyboard.press('KeyX');
    const x = await page.evaluate(() => window.__game.player.x);
    if (x > x0 + 20) break;
  }
  await page.keyboard.up('ArrowRight');
  const afterKeys = await page.evaluate(() => ({
    x: window.__game.player.x, coins: window.__game.coins, state: window.__game.state }));
  console.log(`  keyboard run: x ${x0.toFixed(1)} -> ${afterKeys.x.toFixed(1)}, coins ${afterKeys.coins}`);
  if (!(afterKeys.x > x0 + 18)) fail('player did not progress with keyboard input');
  else console.log('✓ player progresses with keyboard (move + jump)');
  await page.screenshot({ path: 'tests/screenshots/gameplay.png' });

  // touch controls: hold right button + tap jump simultaneously
  const x1 = await page.evaluate(() => window.__game.player.x);
  const right = await page.locator('#btn-right').boundingBox();
  const jump = await page.locator('#btn-jump').boundingBox();
  await page.touchscreen.tap(jump.x + jump.width / 2, jump.y + jump.height / 2);
  // sustained touch via CDP for multi-touch move+jump
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [
    { x: right.x + right.width / 2, y: right.y + right.height / 2, id: 1 },
    { x: jump.x + jump.width / 2, y: jump.y + jump.height / 2, id: 2 }] });
  await page.waitForTimeout(1600);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const x2 = await page.evaluate(() => window.__game.player.x);
  console.log(`  touch run: x ${x1.toFixed(1)} -> ${x2.toFixed(1)}`);
  if (!(x2 > x1 + 2)) fail('player did not progress with touch controls');
  else console.log('✓ player progresses with simultaneous touch move+jump');

  // pause / resume
  await page.tap('#btn-pause');
  await page.waitForFunction(() => window.__game.state === 'paused');
  await page.tap('#btn-resume');
  await page.waitForFunction(() => window.__game.state === 'playing');
  console.log('✓ pause/resume works');

  // debug hook sanity: endless + daily start
  await page.evaluate(() => window.__game.startEndless());
  await page.waitForFunction(() => window.__game.state === 'playing' && window.__game.level.mode === 'endless');
  await page.evaluate(() => window.__game.startDaily());
  await page.waitForFunction(() => window.__game.state === 'playing' && window.__game.level.mode === 'daily');
  console.log('✓ endless + daily modes start');

  if (errors.length) fail(`console/page errors:\n  ${errors.join('\n  ')}`);
  else console.log('✓ no console/page errors');
  console.log(process.exitCode ? 'SMOKE FAILED' : 'SMOKE PASSED');
} catch (err) {
  fail(err.message);
} finally {
  await browser?.close().catch(() => {});
  server?.kill();
}
