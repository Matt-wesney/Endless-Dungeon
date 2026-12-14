import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { launchBrowser, screenshotTimeout } from './browser-launch.mjs';
import { navigateDocument, waitForGameReady } from './browser-ready.mjs';

const base = 'http://127.0.0.1:4176';
const evidence = new URL('../artifacts/', import.meta.url);
await mkdir(evidence, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4176', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let serverOutput = '';
server.stdout.on('data', data => serverOutput += data);
server.stderr.on('data', data => serverOutput += data);
const checks = [];
const errors = [];
let browser;
let page;
const record = name => { checks.push(name); console.log(`PASS ${name}`); };
const snapshot = () => page.evaluate(() => window.__ENDLESS_DUNGEON__.snapshot());
const waitState = (predicate, value) => page.waitForFunction(predicate, value, { timeout: 45_000 });
const advance = async seconds => {
  const time = (await snapshot()).time;
  await waitState(end => window.__ENDLESS_DUNGEON__.snapshot().time >= end, time + seconds);
};
const project = point => page.evaluate(p => window.__ENDLESS_DUNGEON__.project(p.x, p.z), point);
const position = state => ({ x: state.player.x, z: state.player.z });
const assertStopped = async expected => {
  await advance(0.4);
  assert.deepEqual(position(await snapshot()), expected, 'the player moved after the click route was cancelled');
};
const startRoute = async () => {
  const start = position(await snapshot());
  // Stay inside the quiet Last Hearth. No fixture edits or gameplay mutation API.
  const point = await project({ x: start.x < 1 ? 5 : -2, z: 43 });
  await page.mouse.click(point.x, point.y);
  await waitState(p => {
    const player = window.__ENDLESS_DUNGEON__.snapshot().player;
    return Math.hypot(player.x - p.x, player.z - p.z) > 0.3;
  }, start);
};
const aimNearby = async () => {
  const player = (await snapshot()).player;
  const point = await project({ x: player.x, z: player.z - 2 });
  await page.mouse.move(point.x, point.y);
};
const waitReleased = async () => {
  await advance(1.3);
  const state = await snapshot();
  assert.equal(state.player.cooldowns.attack, 0, 'released Cleave kept repeating');
  assert.equal(state.player.cooldowns.lance, 0, 'released Ember Lance kept repeating');
  await advance(0.6);
  assert.equal((await snapshot()).player.cooldowns.attack, 0);
  assert.equal((await snapshot()).player.cooldowns.lance, 0);
};

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`Preview server exited: ${serverOutput}`);
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch { /* Starting the preview. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `Production preview did not start: ${serverOutput}`);
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => localStorage.setItem('endless-dungeon:settings:v1', JSON.stringify({ quality: 'low', volume: 0, reducedMotion: true })));
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await navigateDocument(page, base);
  await waitForGameReady(page);
  await page.getByRole('button', { name: 'Begin the descent', exact: true }).click();
  await waitState(() => {
    const state = window.__ENDLESS_DUNGEON__.snapshot();
    return state.phase === 'playing' && state.time > 0.1;
  });

  // Use the existing read-only production diagnostics, with no fixture mutation.
  await startRoute();
  await page.keyboard.press('Z');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.attack > 0);
  await assertStopped(position(await snapshot()));
  await page.keyboard.press('X');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.lance > 0);
  await waitReleased();
  record('keyboard Cleave and Lance execute and release without a mouse attack; Z cancels a click route');

  await startRoute();
  await aimNearby();
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.attack > 0);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await assertStopped(position(await snapshot()));
  record('force attack stops a previous ground-click route');

  await startRoute();
  await aimNearby();
  await page.mouse.down({ button: 'right' });
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.lance > 0);
  await page.mouse.up({ button: 'right' });
  await assertStopped(position(await snapshot()));
  record('Ember Lance stops a previous ground-click route');

  await startRoute();
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'paused');
  const paused = position(await snapshot());
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  await assertStopped(paused);
  record('pause and resume leave the player stationary until new movement input');

  await page.locator('[data-node="hud"] [data-action="inventory"]').click();
  await page.getByRole('heading', { name: 'Equipment', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'world-canvas', 'closing a HUD-opened panel must restore combat focus rather than its launcher button');
  await aimNearby();
  await page.keyboard.press('Space');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.dodge > 0);
  assert.equal((await snapshot()).phase, 'playing', 'Space after closing Equipment must dodge instead of reopening the menu');
  record('mouse-opened panels return keyboard focus to the world, so the next Space performs Ashstep');

  await waitReleased();
  await aimNearby();
  await page.keyboard.down('Shift');
  await page.mouse.down({ button: 'left' });
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.attack > 0);
  await page.mouse.down({ button: 'right' });
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.lance > 0);
  await page.mouse.up({ button: 'left' });
  await page.mouse.up({ button: 'right' });
  await page.keyboard.up('Shift');
  await waitReleased();
  record('chorded mouse buttons release both actions without a stuck attack');

  await aimNearby();
  await page.mouse.down({ button: 'right' });
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.lance > 0);
  await page.mouse.move(-40, 400);
  await page.mouse.up({ button: 'right' });
  await waitReleased();
  record('pointer capture handles a release outside the canvas and viewport');

  // Exercise an actual browser capture revocation; game state remains read-only.
  await aimNearby();
  await page.mouse.down({ button: 'right' });
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.lance > 0);
  await page.evaluate(() => {
    const canvas = document.getElementById('world-canvas');
    canvas.addEventListener('pointermove', event => canvas.releasePointerCapture(event.pointerId), { once: true });
  });
  await page.mouse.move(641, 399);
  await page.mouse.move(642, 399);
  await waitReleased();
  await page.mouse.up({ button: 'right' });
  record('revoked pointer capture clears held actions before another release arrives');

  // Separate validated checkpoint fixture: the preceding pointer suite moves
  // and dodges around the Hearth, so a coordinate-only walk did not reliably
  // put the first vigil inside both the camera and its unobstructed aim range.
  // This loads two real enemies through Continue, without a runtime mutation API.
  const fixture = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/keyboard-review-fixture.ts'], { encoding: 'utf8' }));
  await context.close();
  const targetContext = await browser.newContext({
    viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1,
    storageState: { cookies: [], origins: [{ origin: base, localStorage: [
      { name: 'endless-dungeon:checkpoint:v1', value: fixture.save },
      { name: 'endless-dungeon:settings:v1', value: JSON.stringify({ quality: 'low', volume: 0, reducedMotion: true }) },
    ] }] },
  });
  page = await targetContext.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await navigateDocument(page, base);
  await waitForGameReady(page);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  await advance(0.15);
  const lock = page.locator('.keyboard-target-label');
  const aimStatus = page.locator('[data-node="keyboard-aim"]');
  // Establish a known last movement direction, then put the mouse opposite
  // that direction without clicking. After a pause the lock must be gone,
  // but a stationary keyboard dodge must still use the last movement.
  const initial = (await snapshot()).player;
  await page.keyboard.down('KeyW'); await page.keyboard.down('KeyD');
  try {
    await waitState(z => window.__ENDLESS_DUNGEON__.snapshot().player.z < z - 0.45, initial.z);
  } finally { await page.keyboard.up('KeyD'); await page.keyboard.up('KeyW'); }
  const facing = (await snapshot()).player;
  const staleCursor = await project({ x: facing.x, z: facing.z + 4 });
  await page.mouse.move(staleCursor.x, staleCursor.y);
  await page.keyboard.press('KeyR');
  await lock.waitFor({ state: 'visible', timeout: 45_000 });
  assert.match(await lock.textContent(), /LOCK/);
  assert.match(await aimStatus.textContent(), /Target locked/);
  const firstId = await lock.getAttribute('data-target-id');
  assert.ok(fixture.ids.includes(Number(firstId)), 'a real loaded enemy owns the lock');
  await page.keyboard.press('KeyR');
  await page.waitForFunction(id => {
    const marker = document.querySelector('.keyboard-target-label');
    return marker && !marker.hidden && marker.dataset.targetId !== id;
  }, firstId, { timeout: 45_000 });
  assert.ok(fixture.ids.includes(Number(await lock.getAttribute('data-target-id'))));
  await page.screenshot({ path: new URL('keyboard-target.png', evidence).pathname, timeout: screenshotTimeout });
  await page.setViewportSize({ width: 1024, height: 768 });
  await lock.waitFor({ state: 'visible', timeout: 45_000 });
  assert.ok(await aimStatus.evaluate(node => {
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
  }), 'keyboard aim status must fit a smaller desktop');
  await page.screenshot({ path: new URL('keyboard-target-1024.png', evidence).pathname, timeout: screenshotTimeout });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.keyboard.press('KeyC');
  await lock.waitFor({ state: 'detached', timeout: 45_000 });
  assert.match(await aimStatus.textContent(), /Facing aim/);
  await page.keyboard.press('KeyR');
  await lock.waitFor({ state: 'visible', timeout: 45_000 });
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'paused');
  await lock.waitFor({ state: 'detached', timeout: 45_000 });
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  assert.equal(await lock.count(), 0);
  await page.waitForFunction(() => document.querySelector('[data-node="keyboard-aim"]')?.textContent?.includes('Facing aim'), null, { timeout: 45_000 });
  const beforeDodge = (await snapshot()).player;
  await page.keyboard.press('Space');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.dodge > 0);
  await advance(0.4);
  const afterDodge = (await snapshot()).player;
  assert.ok(afterDodge.z < beforeDodge.z - 2, 'stationary keyboard dodge must follow remembered movement, not the stale cursor');
  record('pause releases target and held input but preserves keyboard-facing dodge; aim status fits smaller desktop');
  await page.keyboard.press('KeyR');
  await lock.waitFor({ state: 'visible', timeout: 45_000 });
  const player = (await snapshot()).player;
  const aimAt = await project({ x: player.x, z: player.z + 2 });
  await page.mouse.click(aimAt.x, aimAt.y, { button: 'right' });
  await lock.waitFor({ state: 'detached', timeout: 45_000 });
  record('loaded real enemies cycle, show their identity, release explicitly, clear on pause and yield to mouse input');

  assert.deepEqual(errors, [], `Runtime errors: ${errors.join('\n')}`);
  await writeFile(new URL('input-review-report.json', evidence), JSON.stringify({ passed: true, checks, errors, browser: browser.version(), renderer: 'software SwiftShader; input regression evidence, not a hardware benchmark', finalSnapshot: await snapshot() }, null, 2));
} catch (error) {
  if (page) await page.screenshot({ path: new URL('input-review-failure.png', evidence).pathname, timeout: 15_000 }).catch(() => {});
  await writeFile(new URL('input-review-report.json', evidence), JSON.stringify({ passed: false, checks, errors, failure: String(error), serverOutput }, null, 2));
  throw error;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
