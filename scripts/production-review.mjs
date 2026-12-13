import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launchBrowser, screenshotTimeout } from './browser-launch.mjs';
import { navigateDocument, waitForGameReady } from './browser-ready.mjs';
import { assertModalFocusLoop } from './ui-browser-helpers.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const targeted = process.argv.includes('--targeted');
const shardArgs = process.argv.slice(2).filter(arg => arg.startsWith('--shard='));
assert.ok(shardArgs.length <= 1, 'Specify at most one production shard');
const shard = shardArgs[0]?.slice('--shard='.length);
assert.ok(shard === undefined || ['opening', 'chapters', 'finale'].includes(shard), 'Unknown production shard');
assert.ok(!(targeted && shard), '--targeted and --shard are mutually exclusive');
const full = !targeted && !shard;
const openingReview = full || shard === 'opening';
const chapterReview = full || targeted || shard === 'chapters';
const finaleReview = full || targeted || shard === 'finale';
// Fixture saves come only from the ordinary-input campaign test, never edited game state.
const generated = spawnSync(process.execPath, ['--import', 'tsx', '--test', 'tests/simulation-campaign.test.ts'], { cwd: repo, env: { ...process.env, ED_EXPORT_CAMPAIGN_FIXTURES: '1' }, stdio: 'inherit' });
assert.equal(generated.status, 0, `Campaign fixture generation failed${generated.error ? `: ${generated.error.message}` : ''}`);
const output = `${repo}/artifacts/production-review`;
const base = 'http://127.0.0.1:4175';
const reportPath = `${output}/${targeted ? 'report-targeted' : shard ? `report-${shard}` : 'report'}.json`;
const chapters = JSON.parse(await readFile(`${repo}/artifacts/production-chapter-saves.json`, 'utf8'));
const opening = JSON.parse(await readFile(`${repo}/artifacts/production-opening-cache-save.json`, 'utf8'));
const boss = JSON.parse(await readFile(`${repo}/artifacts/production-first-boss-save.json`, 'utf8'));
const victory = { ...JSON.parse(await readFile(`${repo}/artifacts/production-victory-save.json`, 'utf8')), chapter: 7 };
const SAVE_KEY = 'endless-dungeon:checkpoint:v1';
const SETTINGS_KEY = 'endless-dungeon:settings:v1';
await mkdir(output, { recursive: true });
const report = {
  passed: false,
  status: 'running',
  mode: targeted ? 'targeted-final-build' : shard ? `production-${shard}` : 'full-production-review',
  scope: shard ? { opening: 'Fresh opening, actual discovery/combat, earned equipment and real reliquary route', chapters: 'Preferences, seven distinct restored chapters and repeated-scene resources', finale: 'Actual Bellkeeper combat, saved victory, journal, reload and focus' }[shard] : targeted ? 'Opened reliquary via real input, chapter V, repeated scene resources, saved victory/journal/reload/focus, and runtime error collection.' : 'Fresh opening and discovery, earned equipment, optional route, preferences, all seven chapters, resource stability, Bellkeeper combat, saved victory/reload, and runtime error collection.',
  appBuild: (await readFile(new URL('../dist/index.html', import.meta.url), 'utf8')).match(/assets\/(index-[^\"]+\.js)/)?.[1],
  method: targeted ? 'Final-build targeted review. Valid ordinary-input campaign fixtures restored through the real Continue button, actual ground navigation to the used reliquary, native full-frame JPEGs, read-only diagnostics. No simulation or renderer mutation API.' : 'Real production dist and native browser JPEG screenshots. Fresh new descent and discovery use actual input. Later chapters, earned equipment, boss checkpoint, and victory use valid version-3 fixtures from the ordinary-input campaign bot, restored via localStorage and the real Continue button. No simulation or renderer mutation API used.',
  environment: 'Headless Chromium with software SwiftShader. Functional and visual evidence, not a hardware GPU benchmark or human campaign playthrough.',
  browser: '', checks: [], captures: [], errors: [], warnings: [], cleanup: {},
};
const server = spawn(process.execPath, [`${repo}/node_modules/vite/bin/vite.js`, 'preview', '--host', '127.0.0.1', '--port', '4175', '--strictPort'], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] });
let serverOutput = '';
server.stdout.on('data', chunk => serverOutput += chunk.toString());
server.stderr.on('data', chunk => serverOutput += chunk.toString());
let browser;
let page;
// Preserve completed evidence even if a runner or interactive review is interrupted.
const checkpointReport = () => writeFileSync(reportPath, JSON.stringify(report, null, 2));
const record = name => { report.checks.push(name); checkpointReport(); console.log(`PASS ${name}`); };
const snapshot = () => page.evaluate(() => window.__ENDLESS_DUNGEON__.snapshot());
async function diagnosticSnapshot() {
  let timer;
  try {
    return await Promise.race([
      snapshot().catch(() => null),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 2000); }),
    ]);
  } finally { clearTimeout(timer); }
}
const waitState = (predicate, arg) => page.waitForFunction(predicate, arg, { timeout: 45_000 });
const settings = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), SETTINGS_KEY);
const storedSave = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), SAVE_KEY);
const rendered = async (count = 3) => { const before = await snapshot(); await waitState(target => window.__ENDLESS_DUNGEON__.snapshot().frames >= target, before.frames + count); };
const capture = async name => {
  const file = `${name}.jpg`;
  const start = Date.now();
  report.captureInProgress = { file, startedAt: new Date(start).toISOString() };
  checkpointReport();
  await page.screenshot({ path: `${output}/${file}`, type: 'jpeg', quality: 86, timeout: screenshotTimeout });
  report.captures.push({ file, viewport: page.viewportSize(), settings: await settings(), state: await snapshot(), wallMs: Date.now() - start });
  delete report.captureInProgress;
  checkpointReport();
  console.log(`CAPTURE ${file}`);
};
async function title() {
  const state = await snapshot();
  if (state.phase === 'menu') return;
  if (state.phase === 'victory') { await page.getByRole('button', { name: 'Return to the surface', exact: false }).click(); }
  else {
    if (state.phase === 'paused') await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.locator('[data-action=quit]').filter({ visible: true }).click();
  }
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'menu');
}
async function restore(fixture, phase = 'playing') {
  await title();
  await page.evaluate(({ key, save }) => localStorage.setItem(key, save), { key: SAVE_KEY, save: fixture.save });
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(expected => { const state = window.__ENDLESS_DUNGEON__.snapshot(); return state.phase === expected.phase && state.chapter === expected.chapter; }, { phase, chapter: fixture.chapter - 1 });
  await rendered();
  return snapshot();
}
async function openSettings() {
  await page.keyboard.press('Escape');
  await page.locator('[data-action=settings]').filter({ visible: true }).click();
}
async function preset(value) {
  await openSettings();
  await page.locator('#ed-quality').selectOption(value);
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  assert.equal((await settings()).quality, value);
  await rendered();
}
// This callback executes in the browser and uses read-only production state.
// A stalled route must not gain extra wall time just because SwiftShader is slow.
function waypointObservation(target) {
  const state = window.__ENDLESS_DUNGEON__.snapshot();
  const distance = Math.hypot(state.player.x - target.x, state.player.z - target.z);
  const elapsed = state.time - target.startTime;
  const status = state.phase !== 'playing' ? 'interrupted'
    : elapsed > target.simulationBudget ? 'simulation-deadline'
    : distance < 1.25 ? 'arrived'
    : distance <= target.previousDistance - 0.45 ? 'progress'
    : null;
  return status ? { status, distance, elapsed, frame: state.frames, phase: state.phase,
    x: state.player.x, z: state.player.z } : false;
}

async function clickGround(x, z) {
  const initial = await page.evaluate(({ x, z }) => {
    const game = window.__ENDLESS_DUNGEON__;
    const state = game.snapshot(), point = game.project(x, z);
    const hit = document.elementFromPoint(point.x, point.y);
    return { point, hit: hit?.id || hit?.tagName || null, phase: state.phase,
      x: state.player.x, z: state.player.z, time: state.time, frame: state.frames };
  }, { x, z });
  const { point } = initial;
  const attempt = { target: { x, z }, initial, samples: [], status: 'projected' };
  (report.navigationAttempts ??= []).push(attempt);
  checkpointReport();
  console.log(`ROUTE start ${JSON.stringify({ target: attempt.target, initial })}`);
  assert.equal(initial.phase, 'playing', 'Ground navigation requires an active descent');
  assert.ok(point.visible && point.x > 0 && point.x < page.viewportSize().width && point.y > 0 && point.y < page.viewportSize().height, `Ground point (${x},${z}) is visible`);
  assert.equal(initial.hit, 'world-canvas', 'Projected ground click must reach the real canvas, not an overlay');
  const started = Date.now();
  await page.mouse.click(point.x, point.y);
  attempt.status = 'clicked'; checkpointReport();
  let previousDistance = Math.hypot(initial.x - x, initial.z - z);
  // Keep the previous 45s no-progress gate; only actual progress earns another
  // window. Hard bounds: six simulation seconds and 150 wall seconds total.
  // Arrival tolerance, quality, native input and all route waypoints are unchanged.
  try {
    for (;;) {
      const remaining = 150_000 - (Date.now() - started);
      assert.ok(remaining > 0, 'Ground route exceeded its absolute wall deadline');
      const observation = await page.waitForFunction(waypointObservation, {
        x, z, startTime: initial.time, previousDistance, simulationBudget: 6,
      }, { timeout: Math.min(45_000, remaining) });
      let sample;
      try { sample = await observation.jsonValue(); } finally { await observation.dispose(); }
      attempt.samples.push({ ...sample, wallMs: Date.now() - started });
      attempt.status = sample.status; checkpointReport();
      console.log(`ROUTE sample ${JSON.stringify(attempt.samples.at(-1))}`);
      assert.ok(sample.status === 'arrived' || sample.status === 'progress',
        `Ground route (${x},${z}) failed: ${JSON.stringify(sample)}`);
      if (sample.status === 'arrived') break;
      previousDistance = sample.distance;
    }
  } catch (error) {
    attempt.status = 'failed'; attempt.error = String(error); attempt.wallMs = Date.now() - started;
    checkpointReport();
    attempt.finalSnapshot = await diagnosticSnapshot();
    checkpointReport();
    throw error;
  }
  // Finish the remaining path and camera follow before projecting another click.
  await rendered(3);
}

async function reviewReliquary() {
  assert.equal((await settings()).quality, 'high');
  assert.match(await page.locator('[data-node=optional-progress]').textContent(), /1 \/ 1/);
  await preset('balanced');
  report.reliquary = { method: 'Real ground navigation from a legitimately earned, already opened cache save; waypoints avoid the actual seeded pillar colliders', navigationPreset: 'balanced', capturePreset: 'high', waypoints: [] };
  for (const [x, z] of [[0, 35], [0, 28], [0, 20], [-6, 20], [-8, 19], [-10, 18], [-17, 17], [-24, 19], [-30, 17]]) {
    await clickGround(x, z);
    const state = await snapshot();
    report.reliquary.waypoints.push({ x, z, actual: state.player, time: state.time });
    checkpointReport();
    console.log(`WAYPOINT reliquary (${x}, ${z})`);
  }
  await waitState(() => document.querySelector('[data-node=chapter-subtitle]').textContent === 'Ilyra’s Reliquary');
  await preset('high');
  await waitState(() => document.querySelector('[data-node=toasts]').children.length === 0);
  await capture('opened-reliquary-high');
  record('Actual authored-route navigation reaches the genuinely opened reliquary; High native capture');
}

try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(`Preview exited: ${serverOutput}`);
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch { /* Startup only. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'Production preview started');
  browser = await launchBrowser();
  report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await context.addInitScript(key => { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ quality: 'high', volume: 0, reducedMotion: false, hudScale: 1, cameraShake: 1, cameraZoom: 1 })); }, SETTINGS_KEY);
  // The fresh title reads save availability at startup, so seed each independent shard before navigation.
  const initialFixture = targeted || shard === 'chapters' ? opening : shard === 'finale' ? boss : null;
  if (initialFixture) await context.addInitScript(({ key, save }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, save); }, { key: SAVE_KEY, save: initialFixture.save });
  page = await context.newPage();
  page.setDefaultTimeout(45_000);
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); if (message.type() === 'warning') report.warnings.push(message.text()); });
  await navigateDocument(page, base);
  await waitForGameReady(page);
  assert.equal((await snapshot()).phase, 'menu');
  await page.getByRole('heading', { name: 'The Hollow Crown', exact: true, level: 1 }).waitFor();
  assert.equal(await page.locator('.ed-build-label').textContent(), 'Single player · Keyboard & mouse');
  record('Production application initializes with its expected title, supported controls, and real read-only diagnostics');
  if (openingReview) {
    await capture('title-high');
    record('Fresh High title initializes at 1440×900 with production-pass identity');

    await page.getByRole('button', { name: 'Begin the descent', exact: true }).click();
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    await rendered();
    assert.equal(await page.locator('[data-node=chapter-subtitle]').textContent(), 'The Last Hearth');
    assert.ok((await snapshot()).enemies > 0);
    assert.equal((await storedSave()).version, 3);
    await capture('opening-high');
    record('Fresh descent reaches authored Last Hearth, real encounters and version-3 checkpoint');

    await preset('balanced');
    const beforeMove = await snapshot();
    await page.keyboard.down('KeyD');
    await waitState(start => { const p = window.__ENDLESS_DUNGEON__.snapshot().player; return Math.hypot(p.x - start.x, p.z - start.z) > .65; }, beforeMove.player);
    await page.keyboard.up('KeyD');
    await clickGround(-3.1, 43);
    await waitState(() => document.querySelector('[data-node=interaction-text]').textContent === 'Remember');
    await capture('hearth-memory-prompt');
    await page.keyboard.press('KeyE');
    const readMemory = page.locator('.ed-memory-toast [data-action=read-memory]');
    // Focus keeps the timed toast available while software rendering processes the checks.
    await readMemory.focus();
    await waitState(() => document.querySelector('[data-node=memory-progress]').textContent.startsWith('1 /'));
    assert.equal((await snapshot()).phase, 'playing');
    await readMemory.press('Enter');
    assert.equal((await snapshot()).phase, 'paused');
    assert.equal(await page.locator('[data-memory-title]').textContent(), 'The Last Hearth');
    const paused = (await snapshot()).time;
    await rendered(3);
    assert.equal((await snapshot()).time, paused);
    await capture('memory-reader');
    await page.keyboard.press('Escape');
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
    assert.ok((await storedSave()).discovery.memoryIds.includes('c1-memory-hearth'));
    record('Actual WASD and ground click reach a lectern; E preserves memory; optional reading pauses and resumes');

    await page.keyboard.press('KeyQ');
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.nova > 0);
    assert.ok((await snapshot()).player.mana < 100);
    await page.locator('#world-canvas').focus();
    await page.keyboard.press('Space');
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.dodge > 0);
    record('Actual nova and dodge update authoritative resource and cooldown state');

    await restore(opening);
    assert.match(await page.locator('[data-node=optional-progress]').textContent(), /1 \/ 1/);
    assert.match(await page.locator('[data-node=memory-progress]').textContent(), /2 \/ 2/);
    await page.keyboard.press('KeyI');
    await page.getByRole('heading', { name: 'Equipment', exact: true }).waitFor();
    const cacheItem = JSON.parse(opening.save).player.inventory.find(item => item.power === 'nova-echo');
    await page.locator(`[data-action=select-item][data-id="${cacheItem.id}"]`).click();
    assert.match(await page.locator('.ed-relic-power p').textContent(), /Cinder Nova/);
    await page.locator('[data-action=lock-item]').click();
    assert.equal(await page.locator('[data-action=salvage]').isDisabled(), true);
    assert.equal((await storedSave()).player.inventory.find(item => item.id === cacheItem.id).locked, true);
    await page.locator('[data-action=equip]').click();
    assert.match(await page.locator('.ed-equipped-label').textContent(), /Currently equipped/);
    await page.keyboard.press('Escape');
    await preset('high');
    await page.keyboard.press('KeyI');
    await page.locator('.ed-relic-power').scrollIntoViewIfNeeded();
    await waitState(() => document.querySelector('[data-node=toasts]').children.length === 0);
    await capture('earned-relic-equipment-high');
    await page.keyboard.press('Escape');
    await page.keyboard.press('KeyJ');
    await page.locator('[data-action=journal-view][data-id=memories]').click();
    assert.equal(await page.locator('.ed-memory-entry').count(), 2);
    await page.keyboard.press('Escape');
    record('Valid post-cache checkpoint shows optional completion, earned relic power, persistent protection/equip and two memories');

  } else if (targeted || shard === 'chapters') {
    await restore(opening);
  }
  if (openingReview || targeted) await reviewReliquary();

  if (full || shard === 'chapters') {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openSettings();
    await page.locator('#ed-hud-scale').fill('120');
    await page.locator('#ed-camera-zoom').fill('125');
    await page.locator('#ed-camera-shake').fill('0');
    await page.locator('#ed-reduced-motion').check();
    const preferences = await settings();
    assert.equal(preferences.hudScale, 1.2); assert.equal(preferences.cameraZoom, 1.25); assert.equal(preferences.cameraShake, 0); assert.equal(preferences.reducedMotion, true);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture('settings-1280');
    await assertModalFocusLoop(page);
    await page.getByRole('button', { name: 'Close panel', exact: true }).click();
    await rendered();
    await capture('hud-zoom-1280');
    await openSettings();
    await page.locator('#ed-hud-scale').fill('100');
    await page.locator('#ed-camera-zoom').fill('100');
    await page.locator('#ed-camera-shake').fill('100');
    await page.locator('#ed-reduced-motion').uncheck();
    await page.getByRole('button', { name: 'Close panel', exact: true }).click();
    await preset('high');
    await capture('high-after-preset-1280');
    record('1280×720 HUD/zoom/shake/motion controls persist; focus traps and High preset round trip remain functional');

  }

  if (chapterReview) {
  await preset('balanced');
  await page.setViewportSize({ width: 1280, height: 800 });
  const baseline = await restore(chapters[0]);
  for (const fixture of (targeted ? [chapters[4]] : chapters)) {
    const state = fixture.chapter === 1 ? baseline : await restore(fixture);
    assert.equal(await page.locator('[data-node=chapter-name]').textContent(), fixture.title);
    assert.ok(state.enemies > 0 && state.render.triangles > 1000);
    await capture(`chapter-${fixture.chapter}`);
    record(`Chapter ${fixture.chapter} restores its valid version-3 checkpoint and distinct live scene`);
  }
  await restore(chapters[0]); await rendered(); const firstRepeat = await snapshot();
  await restore(chapters[0]); await rendered(); const secondRepeat = await snapshot();
  assert.equal(firstRepeat.render.geometries, secondRepeat.render.geometries);
  assert.equal(firstRepeat.render.textures, secondRepeat.render.textures);
  report.cleanup = { sequence: targeted ? 'I → V → I → I' : 'I → seven-chapter tour → I → I', first: baseline.render, afterChapterReview: firstRepeat.render, repeatedAgain: secondRepeat.render, note: 'Shared actor and physical-material caches are expected to warm. Repeated identical scenes must stop accumulating geometries/textures.' };
  record('Chapter replacement stabilizes live geometry and texture counts after cache warmup');
  }

  if (full || shard === 'finale') {
    if (shard === 'finale') await page.setViewportSize({ width: 1280, height: 800 });
    await restore(boss);
    if (shard === 'finale') await preset('balanced');
    assert.equal(await page.locator('[data-node=boss-name]').textContent(), 'Bellkeeper Veyr');
    // Walk the existing east-wing corridor and central nave using normal navigation.
    for (const point of [[12, -7], [5, -7], [0, -10], [0, -17], [0, -23]]) await clickGround(...point);
    const aim = await page.evaluate(() => window.__ENDLESS_DUNGEON__.project(0, -29));
    await page.mouse.move(aim.x, aim.y);
    await page.keyboard.press('KeyQ');
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.nova > 0);
    await page.mouse.down({ button: 'right' });
    await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.lance > 0);
    await capture('bellkeeper-combat');
    await page.mouse.up({ button: 'right' });
    report.combat = { method: 'Valid third-ward checkpoint, actual ground navigation, Q and RMB; earned nova-echo relic equipped by campaign simulation', snapshot: await snapshot(), bossHealth: await page.locator('[data-node=boss-hp]').getAttribute('aria-valuenow') };
    record('Real Bellkeeper combat follows actual movement, nova and Ember Lance from an earned checkpoint');

  }

  if (finaleReview) {
  await restore(victory, 'victory');
  assert.equal(await page.locator('#ed-outcome-title').textContent(), 'The crown is hollow.');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'quit');
  await page.getByRole('button', { name: 'Read the chronicle', exact: false }).click();
  await page.locator('[data-action=journal-view][data-id=memories]').click();
  assert.equal(await page.locator('.ed-memory-entry').count(), 14);
  await page.keyboard.press('Escape');
  assert.equal((await snapshot()).phase, 'victory');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'journal');
  await capture('victory');
  record('Valid completed campaign preserves victory, all fourteen memories and modal return focus');

  await title();
  await page.getByRole('button', { name: 'Begin a new descent', exact: true }).click();
  await page.getByRole('button', { name: 'Keep my descent', exact: true }).click();
  assert.equal((await snapshot()).phase, 'menu');
  await navigateDocument(page);
  await waitForGameReady(page);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'victory');
  // Continue restores state immediately; the outcome deliberately receives focus
  // on its next animation frame. Require that visible control, within the same
  // bounded UI deadline, before evaluating the focus contract.
  await waitState(() => {
    const target = document.querySelector('[data-node="outcome"] [data-action="quit"]');
    return target instanceof HTMLElement && target.getClientRects().length > 0 && document.activeElement === target;
  });
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), 'quit');
  report.completedReload = { state: await snapshot(), focusedAction: await page.evaluate(() => document.activeElement.dataset.action) };
  record('Protected new-descent cancellation and full page reload retain the completed save');
  }
  assert.deepEqual(report.errors, []);
  report.passed = true;
  record('No browser exceptions or WebGL shader errors across the production review');
} catch (error) {
  report.failure = String(error);
  if (page) { report.failureSnapshot = await diagnosticSnapshot(); checkpointReport(); await page.screenshot({ path: `${output}/failure.jpg`, type: 'jpeg', quality: 86, timeout: 15_000 }).catch(() => {}); }
  console.error(error);
  process.exitCode = 1;
} finally {
  report.status = report.passed ? 'passed' : 'failed';
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  await browser?.close(); server.kill('SIGTERM');
  console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, errors: report.errors, warnings: report.warnings, report: reportPath }));
}
