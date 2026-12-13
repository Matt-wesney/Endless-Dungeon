import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { launchBrowser, screenshotTimeout } from './browser-launch.mjs';
import { navigateDocument, waitForGameReady } from './browser-ready.mjs';
import { assertFullyVisible, assertModalFocusLoop } from './ui-browser-helpers.mjs';

const base = 'http://127.0.0.1:4179';
const output = new URL('../artifacts/ui-review/', import.meta.url);
const saveKey = 'endless-dungeon:checkpoint:v1';
const settingsKey = 'endless-dungeon:settings:v1';
const viewports = [{ width: 1280, height: 720 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }];
const preferences = { quality: 'balanced', volume: 0, reducedMotion: true, hudScale: 1, cameraZoom: 1, cameraShake: 0 };
const fixture = JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', 'scripts/ui-review-fixture.ts'], { encoding: 'utf8' }));
const fixtureSave = JSON.parse(fixture.save);
await mkdir(output, { recursive: true });
const report = {
  passed: false, status: 'running', checks: [], captures: [], errors: [], warnings: [],
  method: 'Native production-browser PNGs and ordinary keyboard/mouse input. A fresh session, an explicitly constructed, validated level-2 checkpoint with twelve starter items (one given a rare test rarity), two memories, and one talent point, and a separate validated Chapter III history fixture. Fixture progress is not an earned playthrough. Diagnostics are read-only.',
  environment: 'Headless Chromium / SwiftShader; functional and visual evidence, not a hardware GPU benchmark or comprehensive accessibility certification.',
  appBuild: (await readFile(new URL('../dist/index.html', import.meta.url), 'utf8')).match(/assets\/(index-[^"]+\.js)/)?.[1],
};
const checkpoint = () => writeFileSync(new URL('report.json', output), JSON.stringify(report, null, 2));
const record = name => { report.checks.push(name); checkpoint(); console.log(`PASS ${name}`); };
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4179', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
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
  await rendered();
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
const assertTitle = async hasSave => {
  await page.getByRole('heading', { name: 'The Hollow Crown', exact: true, level: 1 }).waitFor();
  const menu = page.locator('[data-node="menu"]');
  const actions = await menu.locator('button:visible').evaluateAll(buttons => buttons.map(button => ({ action: button.dataset.action, primary: button.classList.contains('ed-primary') })));
  const expected = hasSave ? 'continue' : 'start';
  assert.equal(actions[0].action, expected, `${expected} must be the first visible title action`);
  assert.deepEqual(actions.filter(action => action.primary).map(action => action.action), [expected]);
  assert.equal(await menu.locator('[data-action="continue"]').isVisible(), hasSave);
  for (const button of await menu.locator('button:visible').all()) await assertFullyVisible(button, 'title action');
  await assertNoHorizontalOverflow();
};
const assertHud = async () => {
  for (const selector of ['.ed-hud-left', '.ed-hud-right', '.ed-action-bar']) await assertFullyVisible(page.locator(selector), selector);
  const meters = await page.evaluate(() => {
    const state = window.__ENDLESS_DUNGEON__.snapshot();
    const read = name => ({ value: Number(document.querySelector(`[data-node="${name}-orb"]`).getAttribute('aria-valuenow')), text: Number(document.querySelector(`[data-node="${name}"]`).textContent) });
    return { state, hp: read('hp'), mana: read('mana') };
  });
  assert.equal(meters.hp.value, Math.floor(meters.state.player.hp));
  assert.equal(meters.hp.text, Math.ceil(meters.state.player.hp));
  assert.equal(meters.mana.value, Math.floor(meters.state.player.mana));
  assert.equal(meters.mana.text, Math.floor(meters.state.player.mana));
  assert.equal(await page.locator('.ed-skill-slot').count(), 5);
  for (const control of await page.locator('[data-node="hud"] button:visible').all()) await assertFullyVisible(control, 'HUD control');
  await assertNoHorizontalOverflow();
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
const assertSelection = async id => {
  await waitState(expected => document.activeElement?.dataset.id === expected && document.activeElement?.classList.contains('ed-selected'), id);
  assert.equal(await page.locator('.ed-item-card[tabindex="0"]').count(), 1);
  assert.equal(await page.locator('.ed-item-card[tabindex="0"]').getAttribute('data-id'), id);
  assert.equal(await page.locator('.ed-item-card[aria-pressed="true"]').getAttribute('data-id'), id);
  assert.equal(await page.locator('.ed-item-detail-scroll').getAttribute('data-item-id'), id);
  await assertFullyVisible(page.locator(`.ed-item-card[data-id="${id}"]`), 'keyboard-selected pack row');
};
const assertInspection = async () => {
  const art = await assertFullyVisible(page.locator('.ed-item-detail-mark .ed-item-art'), 'selected equipment portrait');
  assert.ok(art.width >= 96 && art.height >= 96, 'selected artwork must remain large enough to inspect');
  await assertFullyVisible(page.locator('.ed-item-detail h3'), 'selected item name');
  await assertFullyVisible(page.locator('.ed-item-stats > div').first(), 'first working item bonus');
  assert.equal(await page.locator('.ed-item-stats').evaluate(node => Boolean(node.compareDocumentPosition(document.querySelector('.ed-item-flavor')) & Node.DOCUMENT_POSITION_FOLLOWING)), true, 'working statistics must precede flavor text');
  for (const action of await page.locator('.ed-item-actions > button').all()) await assertFullyVisible(action, 'pinned equipment action');
  const lastStat = page.locator('.ed-item-stats > div').last();
  await lastStat.scrollIntoViewIfNeeded();
  await assertFullyVisible(lastStat, 'last working item bonus');
  await assertFullyVisible(page.locator('.ed-item-actions'), 'equipment actions while properties are scrolled');
  await page.locator('.ed-item-detail-scroll').evaluate(node => { node.scrollTop = 0; });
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

  const fresh = await newContext();
  await open(fresh);
  await assertTitle(false);
  await page.locator('[data-node="menu"] [data-action="start"]').focus();
  await page.keyboard.press('Enter');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  assert.equal((await saved()).player.level, 1);
  record('a fresh title prioritizes Begin; keyboard activation starts a real descent and saves it');
  await fresh.close();

  const archiveContext = await newContext(fixture.archive.save);
  await open(archiveContext);
  await assertTitle(true);
  const titleState = await snapshot();
  // Observe the actual heading created by the opening click, and ensure an
  // unchanged frame does not replace it or invalidate its measured bounds.
  await page.evaluate(() => {
    window.__chronicleHeading = null;
    const dialog = document.querySelector('[data-node="dialog"]');
    const observer = new MutationObserver(() => {
      const heading = dialog.querySelector('#ed-dialog-title');
      if (heading?.textContent === 'Chronicle') { window.__chronicleHeading = heading; observer.disconnect(); }
    });
    observer.observe(dialog, { childList: true, subtree: true });
  });
  await page.locator('[data-node="menu"] [data-action="journal"]').click();
  await assertPanel('Chronicle');
  await rendered();
  assert.equal(await page.evaluate(() => window.__chronicleHeading === document.querySelector('#ed-dialog-title')), true,
    'an unchanged frame must not replace the newly opened Chronicle heading');
  await assertPanel('Chronicle');
  assert.equal(await page.locator('.ed-chapter-tab[aria-pressed="true"]').getAttribute('data-id'), String(fixture.archive.chapter));
  assert.match(await page.locator('.ed-chapter-tab[aria-pressed="true"]').textContent(), /SEAL RECOVERED/);
  assert.match(await page.locator('.ed-chapter-page .ed-eyebrow').textContent(), /REMEMBERED/);
  assert.equal(await page.locator('.ed-chapter-page blockquote').textContent(), fixture.archive.revelation);
  await page.locator('[data-action="journal-view"][data-id="memories"]').click();
  assert.equal(await page.locator('.ed-memory-entry').count(), fixture.archive.memories.length);
  const latestMemory = fixture.archive.memories.at(-1);
  await page.locator(`[data-action="memory"][data-id="${latestMemory.id}"]`).click();
  assert.equal(await page.locator('[data-memory-title]').textContent(), latestMemory.title);
  await capture('checkpoint-chronicle-before-continue-1440');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), saveKey), fixture.archive.save, 'reading saved history must never rewrite its checkpoint');
  const afterTitleReading = await snapshot();
  assert.equal(afterTitleReading.phase, 'menu');
  assert.equal(afterTitleReading.chapter, titleState.chapter);
  assert.equal(afterTitleReading.time, titleState.time);
  record('the title Chronicle reads saved later-chapter seals and memories without loading gameplay or changing the checkpoint');
  await archiveContext.close();

  const context = await newContext(fixture.save);
  await open(context);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), saveKey), fixture.save);
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await assertTitle(true);
    assert.equal(await page.locator('[data-node="menu-location-name"]').textContent(), fixture.chapterTitle);
    assert.match(await page.locator('[data-node="menu-checkpoint-detail"]').textContent(), /Level 2.*2 memories recovered/);
    await capture(`title-${viewport.width}`);
  }
  record('validated checkpoint details and primary Continue remain usable at 1280, 1440, and 1920');
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  await waitState(() => document.querySelector('[data-node="arrival"]').hidden && document.querySelector('[data-node="toasts"]').children.length === 0);
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await rendered();
    await assertHud();
    await capture(`hud-${viewport.width}`);
  }
  record('combat instruments expose authoritative life and ember values and fit all three desktop sizes');
  assert.equal(await page.locator('[data-skill="potion"]').evaluate(node => node.classList.contains('ed-skill-unavailable')), true);
  assert.equal(await page.locator('[data-skill="potion"] [data-skill-status]').textContent(), 'Life is full');
  assert.match(await page.locator('[data-skill="potion"]').getAttribute('aria-label'), /Life is full/);
  record('a full-life flask is visibly unavailable and explains its actual condition in the tooltip and accessible name');

  await page.setViewportSize(viewports[1]);
  await page.keyboard.press('Escape');
  await assertPanel('Paused');
  const paused = await snapshot();
  await capture('paused-1440');
  await page.setViewportSize(viewports[0]);
  await assertPanel('Paused');
  for (const control of await page.locator('.ed-pause-actions button').all()) await assertFullyVisible(control, 'pause action at 1280');
  await panelAction('settings').click();
  await assertPanel('Settings');
  await waitState(() => document.activeElement?.id === 'ed-volume');
  await assertModalFocusLoop(page);
  const hudSize = page.getByRole('slider', { name: 'HUD size', exact: true });
  await hudSize.focus();
  await page.keyboard.press('End');
  assert.equal((await settings()).hudScale, 1.2);
  await page.keyboard.press('Home');
  assert.equal((await settings()).hudScale, 0.85);
  await hudSize.fill('100');
  for (const name of ['Master volume', 'HUD size', 'Camera zoom', 'Camera shake']) {
    const slider = page.getByRole('slider', { name, exact: true });
    await slider.scrollIntoViewIfNeeded();
    await assertFullyVisible(slider, `${name} setting at 1280`);
  }
  await page.setViewportSize(viewports[1]);
  await page.locator('.ed-dialog-content').evaluate(node => { node.scrollTop = 0; });
  await assertPanel('Settings');
  await capture('settings-1440');
  record('named settings controls remain reachable at 1280; keyboard range endpoints apply and persist; modal Tab wraps safely');
  const guideLink = panelAction('guide');
  await guideLink.scrollIntoViewIfNeeded();
  const settingsScroll = await page.locator('.ed-dialog-content').evaluate(node => node.scrollTop);
  await guideLink.click();
  await assertPanel('How to play');
  await waitState(() => document.activeElement?.dataset.focusKey === 'guide-intro');
  await assertFullyVisible(page.locator('[data-focus-key="guide-intro"]'), 'nested guide reading focus');
  assert.equal(await page.locator('.ed-dialog-content').evaluate(node => node.scrollTop), 0, 'the nested guide must open at its introduction');
  await page.keyboard.press('KeyQ');
  await page.keyboard.press('KeyD');
  await rendered();
  assert.equal((await snapshot()).time, paused.time);
  assert.deepEqual((await snapshot()).player, paused.player);
  await page.keyboard.press('Escape');
  await assertPanel('Settings');
  await waitState(() => document.activeElement?.dataset.action === 'guide');
  assert.equal(await page.locator('.ed-dialog-content').evaluate(node => node.scrollTop), settingsScroll, 'Back must restore the parent settings scroll position');
  await assertFullyVisible(guideLink, 'restored settings guide link');
  await panelAction('back').click();
  await assertPanel('Paused');
  await waitState(() => document.activeElement?.dataset.action === 'settings');
  await assertFullyVisible(panelAction('settings'), 'restored pause settings control');
  assert.equal((await snapshot()).time, paused.time);
  await panelAction('settings').click();
  await panelAction('guide').click();
  await panelAction('close').click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  record('nested Settings and How to play return one level with focus restored; Close exits the chain; no gameplay input leaks');

  await page.keyboard.press('KeyI');
  await assertPanel('Equipment');
  const equipmentTime = (await snapshot()).time;
  const equipmentBefore = (await saved()).player.equipment;
  const ids = await page.locator('.ed-item-card').evaluateAll(cards => cards.map(card => card.dataset.id));
  assert.equal(ids.length, fixtureSave.player.inventory.length);
  await waitState(() => document.activeElement?.classList.contains('ed-item-card') && document.activeElement.classList.contains('ed-selected'));
  await page.keyboard.press('End'); await assertSelection(ids.at(-1));
  await page.keyboard.press('Home'); await assertSelection(ids[0]);
  await page.keyboard.press('ArrowDown'); await assertSelection(ids[1]);
  await page.keyboard.press('ArrowUp'); await assertSelection(ids[0]);
  await page.keyboard.press('ArrowRight'); await assertSelection(ids[1]);
  await page.keyboard.press('ArrowLeft'); await assertSelection(ids[0]);
  await page.keyboard.press('Enter'); await assertSelection(ids[0]);
  assert.deepEqual((await saved()).player.equipment, equipmentBefore, 'inspecting with arrows and Enter must not equip an item');
  await assertModalFocusLoop(page);
  await page.locator('[data-action="filter"][data-id="armor"]').click();
  await page.locator('#ed-item-sort').selectOption('name');
  const sortedNames = await page.locator('.ed-item-card-name').allTextContents();
  assert.equal(sortedNames.length, 4);
  assert.deepEqual(sortedNames, [...sortedNames].sort((a, b) => a.localeCompare(b)));
  await page.locator('.ed-item-card.ed-selected').focus();
  await page.keyboard.press('End');
  const lastArmor = await page.locator('.ed-item-card').last().getAttribute('data-id');
  await assertSelection(lastArmor);
  await page.locator('#ed-item-rarity').selectOption('legendary');
  assert.equal(await page.locator('.ed-item-card').count(), 0);
  await panelAction('reset-filters').click();
  assert.equal(await page.locator('.ed-item-card').count(), fixtureSave.player.inventory.length);
  record('pack arrow/Home/End navigation, roving focus, sorting, filtering, and empty-filter recovery inspect without equipping');

  const rare = await selectItem('banked-coal');
  const beforeSalvage = (await saved()).player;
  await panelAction('salvage').click();
  await page.getByRole('group', { name: 'Confirm salvage', exact: true }).waitFor();
  await waitState(() => document.activeElement?.dataset.action === 'cancel-salvage');
  assert.deepEqual((await saved()).player, beforeSalvage, 'salvage preview must not remove an item or award gold');
  await panelAction('cancel-salvage').click();
  assert.equal(await panelAction('confirm-salvage').count(), 0);
  assert.deepEqual((await saved()).player, beforeSalvage, 'Keep item must preserve the whole player checkpoint');
  await panelAction('salvage').click();
  await panelAction('confirm-salvage').click();
  assert.equal((await saved()).player.inventory.some(item => item.id === rare), false);
  assert.ok((await saved()).player.gold > beforeSalvage.gold);
  assert.deepEqual((await saved()).player.equipment, beforeSalvage.equipment);
  record('rare-item salvage defaults to Keep; cancel preserves progress; explicit confirmation removes the item and grants gold');

  const vigil = await selectItem('vigil-longsword');
  await page.locator(`[data-action="equip"][data-id="${vigil}"]`).focus();
  await page.keyboard.press('Enter');
  assert.equal((await saved()).player.equipment.weapon, vigil);
  const sabre = await selectItem('sounding-sabre');
  const crit = page.locator('[data-stat="critChance"]');
  assert.equal(await crit.locator('[data-stat-value]').textContent(), '+5.5%');
  assert.equal(Number(await crit.locator('[data-stat-value]').getAttribute('data-stat-value')), 0.055);
  assert.equal(await crit.locator('[data-stat-delta]').textContent(), '+3%');
  assert.ok(Math.abs(Number(await crit.locator('[data-stat-delta]').getAttribute('data-stat-delta')) - 0.03) < 1e-9);
  await panelAction('lock-item').click();
  assert.equal(await panelAction('salvage').isDisabled(), true);
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await assertPanel('Equipment');
    await selectItem('sounding-sabre');
    await assertInspection();
    await capture(`equipment-${viewport.width}`);
  }
  assert.equal((await snapshot()).time, equipmentTime);
  record('working comparisons precede flavor; readable art, properties, and pinned actions fit all sizes; keyboard equip and protection persist');

  await page.setViewportSize(viewports[1]);
  await page.locator('[data-action="panel-nav"][data-id="talents"]').click();
  await assertPanel('Talents');
  assert.equal(await page.locator('.ed-panel-nav [aria-current="page"]').getAttribute('data-id'), 'talents');
  assert.equal(await panelAction('back').count(), 0, 'folio tabs replace the current section instead of creating a route stack');
  assert.equal(await page.locator('.ed-talent-card').count(), 9);
  for (const choice of await page.locator('.ed-talent-card').all()) await assertFullyVisible(choice, 'complete talent choice at 1440');
  await waitState(() => document.activeElement?.dataset.action === 'talent' && !document.activeElement.disabled);
  const talentId = 'afterimage';
  await capture('talents-1440');
  await page.setViewportSize(viewports[0]);
  await assertPanel('Talents');
  const invest = page.locator(`[data-action="talent"][data-id="${talentId}"]`);
  await invest.scrollIntoViewIfNeeded();
  await assertFullyVisible(invest, 'talent investment at 1280');
  await invest.focus();
  await page.keyboard.press('Enter');
  assert.equal((await saved()).player.talentPoints, 0);
  assert.equal((await saved()).player.talents[talentId], 1);
  await waitState(() => document.querySelector('[data-node="dialog"]').contains(document.activeElement) && document.activeElement !== document.body && !document.activeElement.matches(':disabled'));
  assert.equal(await page.locator('.ed-talent-card:not([disabled])').count(), 0);
  await assertModalFocusLoop(page);
  record('spending the last real talent point updates the saved rank and retains enabled modal keyboard focus');

  await page.locator('[data-action="panel-nav"][data-id="journal"]').click();
  await assertPanel('Chronicle');
  assert.equal(await page.locator('.ed-chapter-tab').count(), 7);
  await page.locator('[data-action="chapter"][data-id="6"]').click();
  assert.equal(await page.locator('.ed-chapter-tab[aria-pressed="true"]').getAttribute('data-id'), '6');
  assert.match(await page.locator('.ed-chapter-guardian').textContent(), /A presence yet unknown/);
  await page.locator('[data-action="chapter"][data-id="0"]').click();
  await page.setViewportSize(viewports[1]);
  await assertPanel('Chronicle');
  await capture('chronicle-1440');
  await page.locator('[data-action="journal-view"][data-id="memories"]').click();
  assert.equal(await page.locator('.ed-memory-entry').count(), fixture.memories.length);
  for (const memory of fixture.memories) {
    await page.locator(`[data-action="memory"][data-id="${memory.id}"]`).click();
    assert.equal(await page.locator('[data-memory-title]').textContent(), memory.title);
    assert.ok((await page.locator('.ed-memory-prose').textContent()).length > 80);
  }
  await page.setViewportSize(viewports[0]);
  await assertPanel('Chronicle');
  await page.locator('[data-action="memory-chapter"]').scrollIntoViewIfNeeded();
  await assertFullyVisible(page.locator('[data-action="memory-chapter"]'), 'memory return action at 1280');
  await page.locator('[data-action="memory-chapter"]').click();
  assert.equal(await page.locator('.ed-chapter-tab[aria-pressed="true"]').getAttribute('data-id'), '0');
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  record('Chronicle chapters and recovered memory navigation show real content; one Escape closes the folio after tab changes');

  await page.keyboard.press('Escape');
  await panelAction('settings').click();
  await page.getByRole('slider', { name: 'HUD size', exact: true }).focus();
  await page.keyboard.press('End');
  await panelAction('close').click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  await rendered();
  await assertHud();
  const finalSettings = await settings();
  const finalPlayer = (await saved()).player;
  await navigateDocument(page);
  await waitForGameReady(page);
  await waitState(() => document.fonts.status === 'loaded');
  assert.equal(page.url(), new URL(base).href);
  await assertTitle(true);
  assert.deepEqual(await settings(), finalSettings);
  assert.deepEqual((await saved()).player, finalPlayer);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  await page.keyboard.press('KeyI');
  await assertPanel('Equipment');
  assert.equal(await page.locator(`.ed-equipment-slot[data-id="${vigil}"]`).count(), 1);
  assert.equal((await saved()).player.inventory.find(item => item.id === sabre).locked, true);
  assert.equal((await saved()).player.talents[talentId], 1);
  record('120% HUD fits 1280; settings, keyboard-equipped item, protection, and last-point talent survive reload and Continue');
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  const dodge = page.locator('[data-skill="dodge"]');
  assert.equal(await dodge.locator('[data-skill-details]').textContent(), '1.4s COOLDOWN');
  await page.keyboard.press('Space');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.dodge > 0
    && parseFloat(document.querySelector('[data-skill="dodge"] .ed-skill-cooldown').style.transform.slice(7)) > 0);
  const cooldownPresentation = await page.evaluate(() => ({
    remaining: window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.dodge,
    fill: parseFloat(document.querySelector('[data-skill="dodge"] .ed-skill-cooldown').style.transform.slice(7)),
    description: document.querySelector('[data-skill="dodge"]').getAttribute('aria-label'),
  }));
  assert.ok(Math.abs(cooldownPresentation.fill - cooldownPresentation.remaining / (1.55 * 0.9)) < 0.05, 'Ashstep mask must use the actual Afterimage cooldown rather than its untalented duration');
  assert.match(cooldownPresentation.description, /Ready in [\d.]+s/);
  record('Afterimage updates the live Ashstep cooldown tooltip, mask, and remaining-time description');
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
