import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { launchBrowser, screenshotTimeout } from './browser-launch.mjs';
import { navigateDocument, waitForGameReady } from './browser-ready.mjs';
import { assertFullyVisible, assertModalFocusLoop } from './ui-browser-helpers.mjs';

const base = 'http://127.0.0.1:4182';
const output = new URL('../artifacts/equipment-set-review/', import.meta.url);
const saveKey = 'endless-dungeon:checkpoint:v1';
const fixture = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/equipment-set-review-fixture.ts'], { encoding: 'utf8' }));
const report = { passed: false, checks: [], captures: [], errors: [], warnings: [],
  method: 'Production build with a validated Chapter III checkpoint fixture, actual player pickup and input, native screenshots and read-only diagnostics; not an earned campaign or subjective balance review.' };
await mkdir(output, { recursive: true });
const checkpoint = () => writeFile(new URL('report.json', output), JSON.stringify(report, null, 2));
const record = async name => { report.checks.push(name); console.log('PASS ' + name); await checkpoint(); };
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4182', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let serverOutput = '', browser, page;
server.stdout.on('data', chunk => serverOutput += chunk); server.stderr.on('data', chunk => serverOutput += chunk);
const wait = (predicate, arg) => page.waitForFunction(predicate, arg, { timeout: 45_000 });
const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), saveKey);
const snapshot = () => page.evaluate(() => window.__ENDLESS_DUNGEON__.snapshot());
async function failureSnapshot() {
  let timer;
  try {
    return await Promise.race([
      page.evaluate(() => ({ state: window.__ENDLESS_DUNGEON__?.snapshot(), hidden: document.hidden,
        focused: document.activeElement?.id, boot: Boolean(document.querySelector('#boot')) })).catch(() => null),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 2000); }),
    ]);
  } finally { clearTimeout(timer); }
}
const dialog = () => page.locator('[data-node="dialog"]');
const action = name => dialog().locator('[data-action="' + name + '"]');
const card = id => page.locator('.ed-item-card[data-id="set-review-' + id + '"]');
const bonus = () => page.locator('.ed-set-bonuses');
const select = async id => {
  await card(id).click();
  await page.locator('.ed-item-detail-scroll[data-item-id="set-review-' + id + '"]').waitFor();
};
const equip = async id => { await select(id); await action('equip').click(); };
const openPack = async () => {
  await page.keyboard.press('KeyI');
  await page.getByRole('heading', { name: 'Equipment', exact: true, level: 2 }).waitFor();
  await wait(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'paused');
};
const capture = async name => {
  const file = name + '.png';
  await page.screenshot({ path: new URL(file, output).pathname, timeout: screenshotTimeout });
  report.captures.push({ file, viewport: page.viewportSize(), state: await snapshot() }); await checkpoint();
};
try {
  await checkpoint();
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error('Preview exited: ' + serverOutput);
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch { /* startup */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, serverOutput);
  browser = await launchBrowser(); report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1,
    storageState: { cookies: [], origins: [{ origin: base, localStorage: [{ name: saveKey, value: fixture.save },
      { name: 'endless-dungeon:settings:v1', value: JSON.stringify({ quality: 'balanced', volume: 0, reducedMotion: true, hudScale: 1, cameraZoom: 1, cameraShake: 0 }) }] }] } });
  page = await context.newPage(); page.setDefaultTimeout(45_000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); if (message.type() === 'warning') report.warnings.push(message.text()); });
  await navigateDocument(page, base); await waitForGameReady(page);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await wait(key => JSON.parse(localStorage.getItem(key)).player.inventory.some(item => item.id === 'set-review-vigil-sabatons'), saveKey);
  const collected = await saved();
  assert.equal(collected.loot.length, 0);
  assert.equal(collected.player.equipment.boots, null);
  assert.equal(collected.player.inventory.find(item => item.id === fixture.boots.id).locked, true);
  assert.equal(collected.player.equipment.relic, fixture.flask);
  await record('actual pickup saved the protected piece once without auto-equipping or changing the flask');
  await openPack();
  assert.equal(await page.locator('.ed-equipment-slot').count(), 5);
  await dialog().locator('[data-action="filter"][data-id="set"]').click();
  assert.equal(await page.locator('.ed-item-card').count(), 3);
  await wait(() => [...document.querySelectorAll('.ed-item-card img')].length === 3 && [...document.querySelectorAll('.ed-item-card img')].every(img => img.complete && img.naturalWidth === 160));
  await select('vigil-helm');
  assert.match(await bonus().textContent(), /0\/3 equipped/);
  assert.match(await bonus().textContent(), /In pack/);
  assert.equal(await action('salvage').isDisabled(), true);
  await equip('vigil-helm'); await select('vigil-aegis');
  assert.match(await bonus().textContent(), /gains when equipped/);
  assert.equal(await bonus().locator('[data-set-armor]').textContent(), 'Character armor: ' + fixture.armorWithHelm + ' → ' + fixture.armorWithChest);
  await equip('vigil-aegis'); await select('vigil-sabatons');
  assert.match(await bonus().textContent(), /2\/3 equipped/);
  assert.match(await bonus().locator('[data-set-nova]').textContent(), /6\.8s → 5\.1s/);
  await equip('vigil-sabatons');
  await wait(() => { const w = window.__ENDLESS_DUNGEON__.snapshot().wornWearables; return w?.helmet === 'vigil-helm' && w?.armor === 'vigil-aegis' && w?.boots === 'vigil-sabatons'; });
  assert.match(await bonus().textContent(), /3\/3 equipped/);
  assert.equal(await bonus().locator('.ed-set-active').count(), 2);
  assert.equal((await saved()).player.equipment.boots, fixture.boots.id);
  await record('real equip actions activate both thresholds; item comparison includes authoritative character totals');
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
    await page.setViewportSize(viewport);
    await assertFullyVisible(dialog(), 'equipment dialog');
    await assertFullyVisible(page.locator('.ed-item-actions'), 'pinned item actions');
    await bonus().locator('p').last().scrollIntoViewIfNeeded();
    await assertFullyVisible(bonus().locator('p').last(), 'complete set bonus');
    assert.equal(await page.locator('.ed-inventory-grid').evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
    assert.equal(await page.locator('.ed-dialog-content').evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
    await capture('complete-set-' + viewport.width);
  }
  await assertModalFocusLoop(page);
  await record('complete-set properties, action controls and keyboard focus fit three desktop sizes');
  await dialog().locator('[data-action="filter"][data-id="wearable"]').click();
  assert.equal(await page.locator('.ed-item-card').count(), 5);
  await select('archive-visor');
  assert.match(await bonus().textContent(), /lost when equipped/);
  assert.match(await bonus().locator('[data-set-nova]').textContent(), /5\.1s → 6\.8s/);
  await bonus().locator('[data-set-nova]').scrollIntoViewIfNeeded();
  await capture('set-replacement-preview');
  await equip('archive-visor');
  await wait(() => window.__ENDLESS_DUNGEON__.snapshot().wornWearables?.helmet === 'archive-visor');
  assert.equal((await saved()).player.equipment.helmet, 'set-review-archive-visor');
  await select('vigil-aegis');
  assert.equal(await bonus().locator('.ed-set-active').count(), 1);
  await equip('vigil-helm');
  assert.equal((await saved()).player.equipment.helmet, 'set-review-vigil-helm');
  await page.keyboard.press('Escape'); await wait(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  const nova = page.locator('[data-skill="nova"]');
  await wait(() => document.querySelector('[data-skill="nova"]').getAttribute('aria-label').includes('5.1s cooldown'));
  await page.keyboard.press('KeyQ');
  await wait(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.nova > 0);
  const cast = await snapshot();
  assert.ok(cast.player.cooldowns.nova <= 5.1 + 1e-9);
  assert.ok(cast.player.mana < 100);
  // Check the actual cooldown commitment immediately, before any costly
  // software-rendered screenshot or hover can consume the recovery interval.
  await openPack();
  const recovering = await snapshot();
  assert.equal(recovering.phase, 'paused');
  assert.ok(recovering.player.cooldowns.nova > 0 && recovering.player.cooldowns.nova <= 5.1 + 1e-9);
  report.lockedCooldown = recovering.player.cooldowns.nova;
  await checkpoint();
  await dialog().locator('[data-action="filter"][data-id="wearable"]').click();
  await select('archive-visor');
  assert.equal(await action('equip').isDisabled(), true);
  assert.match(await dialog().locator('.ed-equip-blocked').textContent(), /Nova recovering/);
  await select('vigil-helm');
  const goldBefore = (await saved()).player.gold;
  const beforeHelm = (await saved()).player.inventory.find(item => item.id === 'set-review-vigil-helm');
  await action('reforge').click();
  const reforged = await saved();
  const afterHelm = reforged.player.inventory.find(item => item.id === beforeHelm.id);
  assert.ok(afterHelm.stats.armor > beforeHelm.stats.armor);
  assert.equal(afterHelm.locked, true);
  assert.equal(reforged.player.equipment.helmet, beforeHelm.id);
  assert.ok(reforged.player.gold < goldBefore);
  assert.equal(await action('reforge').count(), 0);
  await capture('reforged-set-piece');
  await record('live worn identity, cooldown commitment and in-place reforging are verified');
  await page.keyboard.press('Escape');
  await record('replacing a piece previews and removes the full-set effect; Q uses the reduced actual cooldown');
  await navigateDocument(page); await waitForGameReady(page);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await wait(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  await openPack();
  await dialog().locator('[data-action="filter"][data-id="set"]').click();
  await select('vigil-sabatons');
  assert.match(await bonus().textContent(), /3\/3 equipped/);
  assert.equal(await bonus().locator('.ed-set-active').count(), 2);
  assert.equal((await saved()).player.equipment.relic, fixture.flask);
  assert.deepEqual((await saved()).player.inventory.find(item => item.id === afterHelm.id), afterHelm);
  await wait(() => window.__ENDLESS_DUNGEON__.snapshot().wornWearables?.helmet === 'vigil-helm');
  // A real Continue restores full mana and clears transient cooldowns by the
  // checkpoint contract. Test the HUD cast independently of the lock check.
  await page.keyboard.press('Escape');
  await wait(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  const readyAfterReload = await snapshot();
  assert.ok(readyAfterReload.player.cooldowns.nova <= 0 && readyAfterReload.player.mana >= 28);
  await page.keyboard.press('KeyQ');
  await wait(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.nova > 0);
  const hudCast = await snapshot();
  assert.ok(hudCast.player.cooldowns.nova <= 5.1 + 1e-9);
  assert.ok(hudCast.player.mana < readyAfterReload.player.mana);
  await nova.hover();
  await assertFullyVisible(nova.locator('.ed-skill-tooltip'), 'Nova tooltip');
  assert.match(await nova.locator('[data-skill-details]').textContent(), /5\.1s COOLDOWN/);
  await capture('active-set-nova-hud');
  await record('real post-reload cast and native HUD verify the reduced Nova cooldown');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.warnings, []);
  await record('reload restores all three equipped set identities and preserves independent relic; no console errors');
  report.passed = true;
  await context.close();
} catch (error) {
  report.failure = error.stack ?? String(error);
  if (page) { report.failureSnapshot = await failureSnapshot(); await checkpoint(); }
  if (page) await page.screenshot({ path: new URL('failure.png', output).pathname, timeout: 15_000 }).catch(() => {});
  console.error(error); process.exitCode = 1;
} finally {
  await checkpoint(); await browser?.close(); server.kill('SIGTERM');
}
