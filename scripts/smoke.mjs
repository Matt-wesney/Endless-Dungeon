import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { launchBrowser, screenshotTimeout } from './browser-launch.mjs';
import { navigateDocument, waitForGameReady } from './browser-ready.mjs';
import { assertFullyVisible, assertModalFocusLoop } from './ui-browser-helpers.mjs';

const suite = process.argv[2] ?? 'all';
assert.ok(['all', '--baseline-only', '--starter-only'].includes(suite), 'Unknown browser suite: ' + suite);
const runBaseline = suite !== '--starter-only';
const runStarter = suite !== '--baseline-only';
const reportName = runBaseline ? 'smoke-report.json' : 'starter-smoke-report.json';
const failureName = runBaseline ? 'failure.png' : 'starter-failure.png';
const base = 'http://127.0.0.1:4173';
const evidence = new URL('../artifacts/', import.meta.url);
await mkdir(evidence, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let serverOutput = '';
server.stdout.on('data', data => serverOutput += data);
server.stderr.on('data', data => serverOutput += data);
const errors = [];
const warnings = [];
const checks = [];
let browser;
let page;
const record = name => { checks.push(name); console.log(`PASS ${name}`); };
const observePage = page => {
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
    if (message.type() === 'warning') warnings.push(message.text());
  });
};
const snapshot = () => page.evaluate(() => window.__ENDLESS_DUNGEON__.snapshot());
const waitState = (predicate, arg) => page.waitForFunction(predicate, arg, { timeout: 45_000 });
const openGameDocument = async url => {
  await navigateDocument(page, url);
  await waitForGameReady(page);
  assert.equal(page.url(), new URL(base).href);
  await waitState(() => document.fonts.status === 'loaded');
  const fonts = await page.evaluate(() => Array.from(document.fonts).filter(font => font.status === 'loaded').map(font => font.family));
  assert.ok(fonts.some(family => family.includes('Cinzel')), 'The bundled title font must load.');
  assert.ok(fonts.some(family => family.includes('Manrope')), 'The bundled interface font must load.');
};

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`Preview server exited: ${serverOutput}`);
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch { /* Server is still booting. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `Production preview did not start: ${serverOutput}`);
  browser = await launchBrowser();
  let context;
  if (runBaseline) {
    context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    await context.addInitScript(() => {
      if (localStorage.getItem('endless-dungeon:settings:v1') === null) {
        localStorage.setItem('endless-dungeon:settings:v1', JSON.stringify({ quality: 'balanced', volume: 0, reducedMotion: true }));
      }
    });
    page = await context.newPage();
    observePage(page);
    await openGameDocument(base);
    assert.equal((await snapshot()).phase, 'menu');
    await page.screenshot({ path: new URL('title.png', evidence).pathname, timeout: screenshotTimeout });
    record('production title renders and initializes WebGL2');

    await page.getByRole('button', { name: 'How to play', exact: true }).click();
    await page.getByRole('heading', { name: 'How to play', exact: true }).waitFor();
    assert.deepEqual(await page.locator('.ed-guide-controls .ed-control > kbd').allTextContents(), [
      'WASD / ↑↓←→', 'LMB', 'SHIFT + LMB', 'RMB', 'Z / X', 'R / C', 'Q', 'SPACE', 'F', 'E',
      'I / T / J', '↑↓ / HOME / END', 'ESC',
    ], 'the guide must document every gameplay, panel, and pack-navigation control');
    assert.equal(await page.locator('[data-node="menu"]').evaluate(node => node.inert), true);
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-focus-key') === 'guide-intro');
    await assertFullyVisible(page.locator('[data-focus-key="guide-intro"]'), 'initial guide reading focus');
    assert.equal(await page.locator('.ed-dialog-content').evaluate(node => node.scrollTop), 0, 'the guide must open at its introduction');
    await assertModalFocusLoop(page);
    await page.keyboard.press('Escape');
    assert.equal((await snapshot()).phase, 'menu');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'guide');
    record('How to play is available before starting, traps focus, and returns to the title');

    await page.getByRole('button', { name: 'Begin the descent', exact: true }).click();
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().time > 0.15);
    const first = await snapshot();
    assert.ok(first.enemies > 0);
    assert.ok(await page.evaluate(() => localStorage.getItem('endless-dungeon:checkpoint:v1')));
    await page.screenshot({ path: new URL('gameplay.png', evidence).pathname, timeout: screenshotTimeout });
    record('new descent spawns a real encounter and writes a checkpoint');

    await page.getByRole('button', { name: 'Dismiss field guide', exact: true }).click();
    assert.equal(await page.locator('[data-node="controls-hint"]').isVisible(), false);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'How to play', exact: true }).filter({ visible: true }).click();
    const guidePause = await snapshot();
    await page.keyboard.press('KeyQ');
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(250);
    await page.keyboard.up('KeyD');
    assert.equal((await snapshot()).time, guidePause.time);
    assert.equal((await snapshot()).player.mana, guidePause.player.mana);
    assert.equal((await snapshot()).player.x, guidePause.player.x);
    await page.getByRole('button', { name: 'Show field notes', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Hide field notes', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.screenshot({ path: new URL('how-to-play-1440.png', evidence).pathname, timeout: screenshotTimeout });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.locator('.ed-dialog-content').evaluate(node => { node.scrollTop = 0; });
    await page.screenshot({ path: new URL('how-to-play-1280.png', evidence).pathname, timeout: screenshotTimeout });
    assert.ok(await page.locator('.ed-dialog-content').evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    assert.ok(await page.locator('[data-node="dialog"]').evaluate(node => {
      const rect = node.getBoundingClientRect();
      return rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth;
    }));
    await page.getByRole('button', { name: 'Hide field notes', exact: true }).scrollIntoViewIfNeeded();
    const guideScroll = await page.locator('.ed-dialog-content').evaluate(node => node.scrollTop);
    await page.getByRole('button', { name: 'Hide field notes', exact: true }).click();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-focus-key')), 'toggle-guide');
    assert.equal(await page.locator('.ed-dialog-content').evaluate(node => node.scrollTop), guideScroll);
    await page.getByRole('button', { name: 'Show field notes', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('heading', { name: 'Paused', exact: true }).waitFor();
    assert.equal((await snapshot()).time, guidePause.time);
    await page.keyboard.press('Escape');
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    await page.locator('[data-node="controls-hint"]').waitFor({ state: 'visible' });
    await page.setViewportSize({ width: 1440, height: 900 });
    record('pause guide isolates gameplay, restores dismissed field notes, and fits smaller desktops');

    await page.keyboard.down('KeyD');
    await waitState(start => { const state = window.__ENDLESS_DUNGEON__.snapshot(); return Math.hypot(state.player.x - start.x, state.player.z - start.z) > 0.6; }, first.player);
    await page.keyboard.up('KeyD');
    record('keyboard movement changes the authoritative player position');

    const beforeMove = await snapshot();
    const destination = await page.evaluate(p => window.__ENDLESS_DUNGEON__.project(p.x - 1.2, p.z - 1.3), beforeMove.player);
    await page.mouse.click(destination.x, destination.y);
    await waitState(start => { const state = window.__ENDLESS_DUNGEON__.snapshot(); return Math.hypot(state.player.x - start.x, state.player.z - start.z) > 0.4; }, beforeMove.player);
    record('ground click routes the player through the navigation system');

    await page.keyboard.press('KeyQ');
    await waitState(() => { const state = window.__ENDLESS_DUNGEON__.snapshot(); return state.player.cooldowns.nova > 0 && state.player.mana < 90; });
    await page.keyboard.press('Space');
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.dodge > 0);
    record('nova consumes ember and dodge starts its real cooldown');

    await page.keyboard.press('KeyI');
    await page.getByRole('heading', { name: 'Equipment', exact: true }).waitFor();
    const pausedTime = (await snapshot()).time;
    await page.waitForTimeout(350);
    assert.equal((await snapshot()).time, pausedTime);
    assert.equal((await snapshot()).phase, 'paused');
    await page.screenshot({ path: new URL('equipment.png', evidence).pathname, timeout: screenshotTimeout });
    await page.keyboard.press('Escape');
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    record('equipment is real, modal input pauses simulation, and Escape resumes');

    await page.keyboard.press('KeyT');
    await page.getByRole('heading', { name: 'Talents', exact: true }).waitFor();
    assert.equal(await page.locator('.ed-talent-card').count(), 9);
    await page.keyboard.press('Escape');
    await page.keyboard.press('KeyJ');
    assert.equal(await page.locator('.ed-chapter-tab').count(), 7);
    await page.screenshot({ path: new URL('chronicle.png', evidence).pathname, timeout: screenshotTimeout });
    await page.keyboard.press('Escape');
    record('talents and all seven chapter entries are reachable');

    await page.keyboard.press('Escape');
    await page.locator('[data-action="settings"]').filter({ visible: true }).click();
    await page.locator('#ed-quality').selectOption('low');
    await page.locator('#ed-reduced-motion').check();
    const settings = await page.evaluate(() => JSON.parse(localStorage.getItem('endless-dungeon:settings:v1')));
    assert.equal(settings.quality, 'low'); assert.equal(settings.reducedMotion, true);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({ path: new URL('settings-1280.png', evidence).pathname, timeout: screenshotTimeout });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.keyboard.press('Escape');
    await page.getByRole('heading', { name: 'Paused', exact: true }).waitFor();
    assert.equal((await snapshot()).phase, 'paused');
    record('quality and reduced motion settings persist; smaller desktop layout fits');

    await page.locator('[data-action="quit"]').filter({ visible: true }).click();
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'menu');
    assert.deepEqual(page.viewportSize(), { width: 1280, height: 720 });
    for (const action of ['start', 'continue', 'saves']) {
      const control = page.locator(`[data-node="menu"] [data-action="${action}"]`);
      assert.equal(await control.isVisible(), true, `${action} must remain visible on the smaller title screen`);
      assert.ok(await control.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth;
      }), `${action} must fit on the smaller title screen`);
    }
    await page.screenshot({ path: new URL('title-continue-1280.png', evidence).pathname, timeout: screenshotTimeout });
    await page.getByRole('button', { name: 'Begin a new descent', exact: true }).click();
    await page.getByRole('button', { name: 'Keep my descent', exact: true }).click();
    await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    assert.equal((await snapshot()).chapter, 0);
    record('return to title preserves the save; new game is protected; continue restores it');

    await openGameDocument();
    assert.equal((await snapshot()).phase, 'menu');
    assert.ok(await page.evaluate(() => localStorage.getItem('endless-dungeon:checkpoint:v1')));
    await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    assert.equal((await snapshot()).chapter, first.chapter);
    record('checkpoint survives a full page reload');
  }

  if (runStarter) {
    // A generated checkpoint exercises the twelve production meshes and their inventory
    // portraits through the normal load path. This is a fixture, not an earned playthrough.
    const equipmentFixture = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/starter-review-fixture.ts'], { encoding: 'utf8' }));
    // The previous live page saves on pagehide, visibilitychange, and during play.
    // Writing a fixture into its localStorage before reload races those real saves.
    // Close that session and seed a fresh isolated browser context before boot instead.
    if (context) await context.close();
    const reviewContext = await browser.newContext({
      viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1,
      storageState: { cookies: [], origins: [{ origin: base, localStorage: [
        { name: 'endless-dungeon:checkpoint:v1', value: equipmentFixture.save },
        { name: 'endless-dungeon:settings:v1', value: JSON.stringify({ quality: 'balanced', volume: 0, reducedMotion: true }) },
      ] }] },
    });
    page = await reviewContext.newPage();
    observePage(page);
    await openGameDocument(base);
    assert.equal((await snapshot()).phase, 'menu');
    assert.equal(await page.evaluate(() => localStorage.getItem('endless-dungeon:checkpoint:v1')), equipmentFixture.save,
      'the exact starter fixture must still be present after boot and before Continue');
    await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    try {
      await page.waitForFunction(() => document.querySelectorAll('.loot-label').length === 12, null, { timeout: 45_000 });
    } catch (error) {
      console.error('Starter fixture ground-label mismatch:', {
        actual: await page.locator('.loot-label').allTextContents(),
        expected: equipmentFixture.names,
        state: await snapshot(),
        errors,
      });
      throw error;
    }
    assert.deepEqual((await page.locator('.loot-label').allTextContents()).sort(), equipmentFixture.names.slice().sort());
    await page.locator('[data-node="arrival"]').waitFor({ state: 'hidden' });
    await waitState(() => document.querySelectorAll('.ed-toast').length === 0);
    await waitState(frame => window.__ENDLESS_DUNGEON__.snapshot().frames > frame + 2, (await snapshot()).frames);
    await page.screenshot({ path: new URL('starter-loot-world.png', evidence).pathname, timeout: screenshotTimeout });
    await page.keyboard.press('KeyI');
    const artwork = page.locator('.ed-item-card .ed-item-art');
    await artwork.first().waitFor({ state: 'visible', timeout: 45_000 });
    assert.equal(await artwork.count(), 12);
    await page.waitForFunction(() => [...document.querySelectorAll('.ed-item-card .ed-item-art')].every(image => image.complete && image.naturalWidth === 160), null, { timeout: 45_000 });
    const sources = await artwork.evaluateAll(images => images.map(image => image.getAttribute('src')));
    assert.equal(new Set(sources).size, 12, 'every portrait is a unique rasterization');
    const fixtureSave = JSON.parse(equipmentFixture.save);
    const starterItems = fixtureSave.player.inventory.filter(item => item.assetId);
    assert.equal(starterItems.length, 12);
    const starter = assetId => starterItems.find(item => item.assetId === assetId);
    const savedCheckpoint = () => page.evaluate(() => JSON.parse(localStorage.getItem('endless-dungeon:checkpoint:v1')));
    const selectItem = async item => {
      await page.locator('.ed-item-card[data-id="' + item.id + '"]').click();
      await waitState(id => {
        const detail = document.querySelector('.ed-item-detail-scroll');
        const image = detail?.querySelector('.ed-item-art');
        return detail?.dataset.itemId === id && image?.complete && image.naturalWidth === 160;
      }, item.id);
      const detail = await page.locator('.ed-item-detail').evaluate(node => {
        const region = node.querySelector('.ed-item-detail-scroll');
        const image = node.querySelector('.ed-item-detail-mark .ed-item-art');
        const selected = document.querySelector('.ed-item-card.ed-selected');
        const clip = region.getBoundingClientRect();
        const visible = element => {
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1;
        };
        const insideScroll = element => {
          const rect = element.getBoundingClientRect();
          return visible(element) && rect.left >= clip.left - 1 && rect.right <= clip.right + 1 && rect.top >= clip.top - 1 && rect.bottom <= clip.bottom + 1;
        };
        return {
          id: selected.dataset.id, selected: selected.getAttribute('aria-pressed'), name: node.querySelector('h3').textContent,
          source: image.getAttribute('src'), cardSource: selected.querySelector('.ed-item-art').getAttribute('src'),
          width: image.getBoundingClientRect().width, height: image.getBoundingClientRect().height,
          artVisible: insideScroll(image), nameVisible: insideScroll(node.querySelector('h3')),
          actionsVisible: [...node.querySelectorAll('.ed-item-actions, .ed-item-actions > button')].every(visible),
          fits: region.scrollWidth <= region.clientWidth + 1,
          stats: Object.fromEntries([...node.querySelectorAll('.ed-item-stats > div')].map(row => [row.querySelector('span').textContent, {
            value: row.querySelector('[data-stat-value]').textContent, difference: row.querySelector('[data-stat-delta]')?.textContent ?? null,
          }])),
        };
      });
      assert.equal(detail.id, item.id); assert.equal(detail.selected, 'true'); assert.equal(detail.name, item.name);
      assert.equal(detail.source, detail.cardSource, 'the selected portrait must represent the selected item');
      assert.ok(detail.width >= 96 && detail.height >= 96, 'inspection artwork must remain large enough to read');
      assert.ok(detail.artVisible && detail.nameVisible && detail.actionsVisible && detail.fits,
        `${item.name} at ${page.viewportSize().width}×${page.viewportSize().height}: art=${detail.artVisible}, name=${detail.nameVisible}, actions=${detail.actionsVisible}, horizontalFit=${detail.fits}`);
      return detail;
    };
    const expectStat = (detail, label, value, difference) => {
      assert.equal(detail.stats[label]?.value, value, `${detail.name}: ${label}`);
      if (difference !== undefined) assert.equal(detail.stats[label]?.difference, difference, `${detail.name}: ${label} comparison`);
    };
    const checkScrollableStats = async () => {
      const lastStat = page.locator('.ed-item-stats > div').last();
      await lastStat.scrollIntoViewIfNeeded();
      assert.ok(await lastStat.evaluate(node => {
        const rect = node.getBoundingClientRect();
        const clip = node.closest('.ed-item-detail-scroll').getBoundingClientRect();
        const actions = document.querySelector('.ed-item-actions').getBoundingClientRect();
        return rect.top >= clip.top - 1 && rect.bottom <= clip.bottom + 1 && actions.bottom <= innerHeight + 1;
      }), 'the final property can be scrolled into view while item actions remain available');
      await page.locator('.ed-item-detail-scroll').evaluate(node => { node.scrollTop = 0; });
    };
    const captureStarter = async filename => {
      await waitState(() => document.querySelectorAll('.ed-toast').length === 0);
      await waitState(frame => window.__ENDLESS_DUNGEON__.snapshot().frames > frame + 1, (await snapshot()).frames);
      await page.screenshot({ path: new URL(filename, evidence).pathname, timeout: screenshotTimeout });
    };
    const filterSlot = async slot => {
      await page.locator('[data-action="filter"][data-id="' + slot + '"]').click();
      assert.equal(await artwork.count(), slot === 'all' ? 12 : 4);
    };
    const equipStarter = async assetId => {
      const item = starter(assetId);
      await selectItem(item);
      await page.locator('[data-action="equip"][data-id="' + item.id + '"]').click();
      assert.equal((await savedCheckpoint()).player.equipment[item.slot], item.id);
      assert.equal(await page.locator('.ed-equipment-slot[data-id="' + item.id + '"]').count(), 1);
      assert.equal(await page.locator('.ed-item-detail .ed-equipped-label').isVisible(), true);
    };
    const details = new Map();
    for (const item of starterItems) details.set(item.assetId, await selectItem(item));
    expectStat(details.get('vigil-longsword'), 'Critical chance', '+2.5%');
    expectStat(details.get('pilgrim-jack'), 'Movement speed', '+2.5%');
    expectStat(details.get('sounding-sabre'), 'Critical chance', '+5.5%');
    expectStat(details.get('sounding-sabre'), 'Movement speed', '+1.5%');
    expectStat(details.get('hearth-lantern'), 'Ember regeneration', '+1.4 ember/s');
    expectStat(details.get('kilnward-cuirass'), 'Ember regeneration', '+0.55 ember/s');
    record('all twelve authored ground items, distinct portraits, and readable selected artwork match their real item identities');

    await filterSlot('weapon');
    await equipStarter('vigil-longsword');
    assert.equal(await page.locator('.ed-character-stat').filter({ has: page.getByText('Critical', { exact: true }) }).locator('strong').textContent(), '10.5%');
    let detail = await selectItem(starter('sounding-sabre'));
    expectStat(detail, 'Critical chance', '+5.5%', '+3%');
    expectStat(detail, 'Movement speed', '+1.5%', '+1.5%');
    expectStat(detail, 'Damage', '+8', '-1');
    await page.locator('[data-action="lock-item"][data-id="' + starter('sounding-sabre').id + '"]').click();
    assert.equal(await page.locator('[data-action="lock-item"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-action="salvage"]').isDisabled(), true);
    await checkScrollableStats();
    await captureStarter('starter-loot-weapon.png');

    await filterSlot('armor');
    await equipStarter('pilgrim-jack');
    detail = await selectItem(starter('archive-lamellar'));
    expectStat(detail, 'Movement speed', '+4%', '+1.5%');
    detail = await selectItem(starter('kilnward-cuirass'));
    expectStat(detail, 'Ember regeneration', '+0.55 ember/s', '+0.55 ember/s');
    expectStat(detail, 'Movement speed', '+0%', '-2.5%');
    await checkScrollableStats();
    await captureStarter('starter-loot-armor.png');

    await filterSlot('relic');
    await equipStarter('hearth-lantern');
    detail = await selectItem(starter('banked-coal'));
    expectStat(detail, 'Ember regeneration', '+1.8 ember/s', '+0.4 ember/s');
    expectStat(detail, 'Movement speed', '+2%', '+2%');
    await checkScrollableStats();
    await captureStarter('starter-loot-relic.png');

    await filterSlot('all');
    await page.setViewportSize({ width: 1920, height: 1080 });
    for (const assetId of ['sounding-sabre', 'kilnward-cuirass', 'banked-coal']) {
      await selectItem(starter(assetId));
      await checkScrollableStats();
    }
    await captureStarter('starter-loot-1920.png');
    await page.setViewportSize({ width: 1280, height: 720 });
    for (const assetId of ['sounding-sabre', 'kilnward-cuirass', 'banked-coal']) {
      await selectItem(starter(assetId));
      await checkScrollableStats();
    }
    assert.ok(await page.locator('.ed-inventory-grid').evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'inventory retains its horizontal bounds');
    await captureStarter('starter-loot-1280.png');
    record('fractional equipment values and comparisons retain their units; selected art, scrolling properties and actions fit all three desktop sizes');

    const equippedSave = await savedCheckpoint();
    assert.equal(equippedSave.player.inventory.find(item => item.id === starter('sounding-sabre').id).locked, true);
    await openGameDocument();
    assert.deepEqual((await savedCheckpoint()).player, equippedSave.player);
    await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    await page.keyboard.press('KeyI');
    await page.getByRole('heading', { name: 'Equipment', exact: true }).waitFor();
    for (const assetId of ['vigil-longsword', 'pilgrim-jack', 'hearth-lantern']) {
      assert.equal(await page.locator('.ed-equipment-slot[data-id="' + starter(assetId).id + '"] .ed-item-art').count(), 1);
    }
    assert.equal(await artwork.count(), 12);
    await selectItem(starter('sounding-sabre'));
    assert.equal(await page.locator('[data-action="lock-item"]').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('[data-action="salvage"]').isDisabled(), true);
    assert.equal(await page.locator('.ed-character-stat').filter({ has: page.getByText('Critical', { exact: true }) }).locator('strong').textContent(), '10.5%');
    record('UI equips update the character sheet and all authored identities, equipped portraits and protection survive a real reload and Continue');

    await page.keyboard.press('Escape');
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    await waitState(frame => window.__ENDLESS_DUNGEON__.snapshot().frames > frame + 2, (await snapshot()).frames);
    const ground = fixtureSave.loot.find(drop => drop.item?.assetId === 'sounding-sabre');
    const groundPoint = await page.evaluate(point => window.__ENDLESS_DUNGEON__.project(point.x, point.z, 0), ground);
    assert.ok(groundPoint.visible, 'the pickup target must be visible in the actual game camera');
    await page.mouse.click(groundPoint.x, groundPoint.y);
    await waitState(point => {
      const player = window.__ENDLESS_DUNGEON__.snapshot().player;
      return Math.hypot(player.x - point.x, player.z - point.z) < 1.5;
    }, ground);
    await page.keyboard.press('KeyI');
    await page.getByRole('heading', { name: 'Equipment', exact: true }).waitFor();
    const pickedSave = await savedCheckpoint();
    assert.deepEqual(pickedSave.player.inventory.find(item => item.id === ground.item.id), ground.item);
    assert.equal(pickedSave.loot.some(drop => drop.id === ground.id), false);
    await selectItem(ground.item);
    assert.equal(await page.locator('[data-action="salvage"]').isEnabled(), true);
    await page.locator('[data-action="salvage"][data-id="' + ground.item.id + '"]').click();
    const salvagedSave = await savedCheckpoint();
    assert.equal(salvagedSave.player.inventory.some(item => item.id === ground.item.id), false);
    assert.ok(salvagedSave.player.gold > pickedSave.player.gold);
    assert.equal(salvagedSave.player.inventory.find(item => item.id === starter('sounding-sabre').id).locked, true,
      'salvaging the acquired instance must preserve its protected inventory twin');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('[data-action="quit"]').filter({ visible: true }).click();
    await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    await page.keyboard.press('KeyI');
    await page.getByRole('heading', { name: 'Equipment', exact: true }).waitFor();
    assert.equal(await page.locator('.ed-item-card[data-id="' + ground.item.id + '"]').count(), 0);
    const continuedSave = await savedCheckpoint();
    assert.equal(continuedSave.loot.some(drop => drop.id === ground.id), false);
    assert.equal(continuedSave.player.gold, salvagedSave.player.gold);
    assert.equal(continuedSave.player.inventory.find(item => item.id === starter('sounding-sabre').id).locked, true);
    await page.keyboard.press('Escape');
    record('ordinary navigation picks up an authored ground item; UI salvage grants gold and stays removed after save and Continue');
  }

  assert.deepEqual(errors, [], `Runtime errors: ${errors.join('\n')}`);
  record('no page exceptions or WebGL shader errors');
  await writeFile(new URL(reportName, evidence), JSON.stringify({ passed: true, suite, checks, warnings, errors, browser: browser.version(), renderPreset: runBaseline ? 'balanced then low' : 'balanced', renderer: 'software SwiftShader; functional evidence, not a hardware performance benchmark', finalSnapshot: await snapshot() }, null, 2));
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: new URL(failureName, evidence).pathname, timeout: 15_000 }).catch(() => {});
  await writeFile(new URL(reportName, evidence), JSON.stringify({ passed: false, suite, checks, errors, warnings, failure: String(error), serverOutput }, null, 2));
  throw error;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
