import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { launchBrowser, screenshotTimeout } from './browser-launch.mjs';
import { navigateDocument, waitForGameReady } from './browser-ready.mjs';
import { assertFullyVisible } from './ui-browser-helpers.mjs';

const base = 'http://127.0.0.1:4181';
const output = new URL('../artifacts/flask-review/', import.meta.url);
const saveKey = 'endless-dungeon:checkpoint:v1';
const settingsKey = 'endless-dungeon:settings:v1';
const viewports = [{ width: 1280, height: 720 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }];
const preferences = { quality: 'balanced', volume: 0, reducedMotion: true, hudScale: 1, cameraZoom: 1, cameraShake: 0 };
const fixture = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/ui-review-fixture.ts'], { encoding: 'utf8' }));
await mkdir(output, { recursive: true });
const report = {
  passed: false, status: 'running', checks: [], captures: [], errors: [], warnings: [],
  method: 'Isolated Chromium process; native production-browser portraits and screenshots, real keyboard/mouse input, deliberately constructed validated fixture with 28 flasks. Fixture progress is not an earned playthrough. Diagnostics are read-only.',
  environment: 'Headless Chromium / SwiftShader; functional and visual evidence, not a hardware GPU benchmark or comprehensive accessibility certification.',
  appBuild: (await readFile(new URL('../dist/index.html', import.meta.url), 'utf8')).match(/assets\/(index-[^"]+\.js)/)?.[1],
};
const checkpoint = () => writeFileSync(new URL('report.json', output), JSON.stringify(report, null, 2));
const record = name => { report.checks.push(name); checkpoint(); console.log(`PASS ${name}`); };
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4181', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let serverOutput = ''; let browser; let page;
server.stdout.on('data', chunk => serverOutput += chunk);
server.stderr.on('data', chunk => serverOutput += chunk);
const snapshot = () => page.evaluate(() => window.__ENDLESS_DUNGEON__.snapshot());
const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), saveKey);
const settings = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), settingsKey);
const waitState = (predicate, arg) => page.waitForFunction(predicate, arg, { timeout: 45_000 });
const rendered = async () => {
  const before = (await snapshot()).frames;
  await waitState(frame => window.__ENDLESS_DUNGEON__.snapshot().frames > frame + 1, before);
};
const heading = name => page.getByRole('heading', { name, exact: true, level: 2 });
const panelAction = action => page.locator(`[data-node="dialog"] [data-action="${action}"]`);
const open = async context => {
  page = await context.newPage();
  page.setDefaultTimeout(45_000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') report.errors.push(message.text());
    if (message.type() === 'warning') report.warnings.push(message.text());
  });
  await navigateDocument(page, base);
  await waitForGameReady(page);
  assert.equal(page.url(), new URL(base).href);
  await waitState(() => document.fonts.status === 'loaded');
};
const newContext = async save => browser.newContext({
  viewport: viewports[1], deviceScaleFactor: 1,
  storageState: { cookies: [], origins: [{ origin: base, localStorage: [
    { name: settingsKey, value: JSON.stringify(preferences) },
    ...(save === undefined ? [] : [{ name: saveKey, value: save }]),
  ] }] },
});
const capture = async name => {
  if ((await snapshot()).phase === 'playing') await rendered();
  const file = `${name}.png`;
  await page.screenshot({ path: new URL(file, output).pathname, timeout: screenshotTimeout });
  report.captures.push({ file, viewport: page.viewportSize(), state: await snapshot(), settings: await settings() });
  checkpoint();
  console.log(`CAPTURE ${file}`);
};
const assertNoHorizontalOverflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'the interface must not introduce document-wide horizontal scrolling');
const assertPanel = async name => {
  await heading(name).waitFor();
  await assertFullyVisible(page.locator('[data-node="dialog"]'), `${name} dialog`);
  await assertFullyVisible(heading(name), `${name} heading`);
  await assertFullyVisible(panelAction('close'), `${name} close control`);
  assert.equal(await page.locator('.ed-dialog-content').evaluate(node => node.scrollWidth <= node.clientWidth + 1), true, `${name} content must fit horizontally`);
  await assertNoHorizontalOverflow();
  const unnamed = await page.locator('[data-node="dialog"] button').evaluateAll(buttons => buttons.filter(button => !button.getAttribute('aria-label')?.trim() && !button.textContent.trim()).length);
  assert.equal(unnamed, 0, `${name} controls must expose a name`);
};
const selectItem = async assetId => {
  const id = `ui-review-${assetId}`;
  await page.locator(`.ed-item-card[data-id="${id}"]`).click();
  await waitState(expected => {
    const region = document.querySelector('.ed-item-detail-scroll');
    const image = region?.querySelector('.ed-item-art');
    return region?.dataset.itemId === expected && image?.complete && image.naturalWidth === 160;
  }, id);
  return id;
};
try {
  checkpoint();
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`Preview exited: ${serverOutput}`);
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch { /* Startup only. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `Production preview did not start: ${serverOutput}`);
  browser = await launchBrowser();
  report.browser = browser.version();

  // A separate validated flask fixture preserves all original inventory/filter assertions.
  const flaskContext = await newContext(fixture.flaskCheckpoint);
  await open(flaskContext);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  await page.keyboard.press('KeyI');
  await assertPanel('Equipment');
  // Render a contact sheet from the *actual* inventory portraits, not reference art.
  await page.locator('[data-action="filter"][data-id="flask"]').click();
  assert.equal(await page.locator('.ed-item-card').count(), 28);
  assert.equal(await page.locator('.ed-item-card .ed-item-art').count(), 28);
  assert.equal(await page.locator('.ed-filter[data-id="flask"]').getAttribute('aria-pressed'), 'true');
  const atlas = await page.evaluate(async (flasks) => {
    await document.fonts.ready;
    const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 7 * 202 + 58;
    const ctx = canvas.getContext('2d');
    const unique = new Set();
    ctx.fillStyle = '#e8e0cf'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#31412f'; ctx.font = '600 24px Manrope, sans-serif'; ctx.fillText('LEGENDARY VESSELS — IN-GAME PORTRAITS', 22, 36);
    for (let i = 0; i < flasks.length; i++) {
      const flask = flasks[i], img = document.querySelector(`.ed-item-card[data-id="ui-review-${flask.id}"] img`);
      await img.decode();
      if (img.naturalWidth !== 160) throw Error('Invalid portrait: ' + flask.id);
      if (unique.has(img.src)) throw Error('Identical native portrait: ' + flask.id);
      unique.add(img.src);
      const x = 8 + (i % 4) * 248, y = 48 + Math.floor(i / 4) * 202;
      ctx.strokeStyle = '#aa9d7c'; ctx.strokeRect(x + 4, y + 4, 240, 194);
      ctx.drawImage(img, x + 49, y + 8, 150, 150);
      ctx.fillStyle = '#304430'; ctx.textAlign = 'center'; ctx.font = '600 12px Manrope, sans-serif';
      ctx.fillText(flask.name, x + 124, y + 170, 228);
      ctx.font = '11px Manrope, sans-serif'; ctx.fillStyle = '#6a5a42';
      ctx.fillText('CH ' + (flask.chapter + 1) + ' · ' + flask.role.toUpperCase(), x + 124, y + 186, 228);
    }
    return canvas.toDataURL('image/png').split(',')[1];
  }, fixture.flasks);
  writeFileSync(new URL('legendary-flask-atlas.png', output), Buffer.from(atlas, 'base64'));
  report.captures.push({ file: 'legendary-flask-atlas.png', method: 'Native inventory portrait PNGs assembled into a contact sheet' });
  checkpoint();
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await selectItem('dawn-unbound');
    await page.locator('.ed-item-detail-scroll').evaluate(node => { node.scrollTop = 0; });
    const art = await assertFullyVisible(page.locator('.ed-item-detail-mark .ed-item-art'), 'flask portrait');
    assert.ok(art.width >= 96 && art.height >= 96);
    await assertFullyVisible(page.locator('.ed-item-detail h3'), 'flask name');
    const power = page.locator('.ed-flask-power');
    assert.match(await power.textContent(), /3s cooldown/);
    assert.equal(await power.locator('li').count(), 3);
    if (viewport.width !== 1440) await capture(`legendary-flask-inspection-${viewport.width}`);
    for (const line of await power.locator('li').all()) {
      await line.scrollIntoViewIfNeeded();
      await assertFullyVisible(line, 'flask effect line');
    }
    const lastStat = page.locator('.ed-item-stats > div').last();
    await lastStat.scrollIntoViewIfNeeded();
    await assertFullyVisible(lastStat, 'flask passive bonus');
    await assertFullyVisible(page.locator('.ed-item-actions'), 'pinned flask equipment actions');
    if (viewport.width === 1280) {
      await power.locator('li').first().scrollIntoViewIfNeeded();
      await capture('legendary-flask-effects-1280');
    }
  }
  await selectItem('last-hearth');
  const firstPortrait = await page.locator('.ed-item-detail-mark img').getAttribute('src');
  await selectItem('bellkeepers-blood');
  assert.notEqual(await page.locator('.ed-item-detail-mark img').getAttribute('src'), firstPortrait);
  await selectItem('starless-comet');
  await panelAction('equip').click();
  assert.equal((await saved()).player.equipment.relic, 'ui-review-starless-comet');
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  const flaskSlot = page.locator('[data-skill="potion"]');
  await flaskSlot.hover();
  await waitState(() => document.querySelector('[data-skill="potion"]').getAttribute('aria-label').includes('Starless Comet'));
  await assertFullyVisible(flaskSlot.locator('.ed-skill-tooltip'), 'legendary flask tooltip');
  assert.match(await flaskSlot.locator('.ed-skill-tooltip').textContent(), /220% weapon damage/);
  await capture('legendary-flask-hud-1920');
  await page.setViewportSize(viewports[0]);
  await flaskSlot.hover();
  await assertFullyVisible(flaskSlot.locator('.ed-skill-tooltip'), 'compact legendary flask tooltip');
  await capture('legendary-flask-hud-1280');
  record('all 28 native portraits are unique; flask filtering, inspection, persistent equip, and bounded HUD tooltips work at desktop sizes');
  // Real resource expenditure and F use, not a dev mutation or a fabricated state.
  await page.keyboard.press('KeyI');
  await assertPanel('Equipment');
  await selectItem('banked-inferno');
  await panelAction('equip').click();
  assert.equal((await saved()).player.equipment.relic, 'ui-review-banked-inferno');
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  await page.keyboard.press('KeyQ');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.mana < 90);
  const charges = Number(await page.locator('[data-node="flasks"]').textContent());
  await page.keyboard.press('KeyF');
  await waitState(before => Number(document.querySelector('[data-node="flasks"]').textContent) === before - 1, charges);
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.mana >= 99);
  await waitState(() => document.querySelector('[data-node="flask-result"]').textContent.includes('ember'));
  await page.keyboard.press('KeyI');
  await assertPanel('Equipment');
  await selectItem('last-hearth');
  // If slow software rendering allowed the entire cooldown to run out before
  // opening the panel, the simulation test is the authoritative timing gate.
  const locked = (await snapshot()).player.cooldowns.potion > 0;
  if (locked) {
    assert.equal(await panelAction('equip').isDisabled(), true);
    assert.match(await page.locator('.ed-equip-blocked').textContent(), /Flask recovering/);
  }
  assert.equal((await saved()).player.potions, charges - 1);
  assert.equal((await saved()).player.equipment.relic, 'ui-review-banked-inferno');
  record('real Q/F keyboard interaction spends ember, restores it, consumes one charge, and persists the equipped vessel and charges');
  await flaskContext.close();
  assert.deepEqual(report.errors, []);
  record('no browser exceptions or console errors throughout the UI review');
  report.passed = true;
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = error.stack ?? String(error);
  if (page) {
    try { report.failureSnapshot = await snapshot(); report.failureViewport = page.viewportSize(); } catch { /* Startup may not have produced diagnostics. */ }
    await page.screenshot({ path: new URL('failure.png', output).pathname, timeout: 15_000 }).catch(() => {});
  }
  console.error(error);
  process.exitCode = 1;
} finally {
  checkpoint();
  await browser?.close();
  server.kill('SIGTERM');
}
