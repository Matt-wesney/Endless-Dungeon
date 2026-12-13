import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { launchBrowser, screenshotTimeout } from './browser-launch.mjs';
import { navigateDocument, waitForGameReady } from './browser-ready.mjs';

const base = 'http://127.0.0.1:4177';
const alternateOrigin = 'http://localhost:4177';
const saveKey = 'endless-dungeon:checkpoint:v1';
const evidence = new URL('../artifacts/', import.meta.url);
await mkdir(evidence, { recursive: true });
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4177', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let serverOutput = '';
server.stdout.on('data', data => serverOutput += data);
server.stderr.on('data', data => serverOutput += data);
const checks = [];
const errors = [];
const warnings = [];
const expectedFaults = [];
let browser;
let page;
let fatalRecovery;
let fatalTimings;
let failureDiagnostics;
const record = name => { checks.push(name); console.log(`PASS ${name}`); };
const snapshot = () => page.evaluate(() => window.__ENDLESS_DUNGEON__.snapshot());
const waitState = (predicate, arg) => page.waitForFunction(predicate, arg, { timeout: 45_000 });
const stored = () => page.evaluate(key => localStorage.getItem(key), saveKey);
const saveFiles = async () => page.locator('[data-action="saves"]').filter({ visible: true }).click();
const file = (name, content) => ({ name, mimeType: 'application/json', buffer: Buffer.from(content) });

async function makeContext(extra) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, acceptDownloads: true });
  await context.addInitScript(() => {
    localStorage.setItem('endless-dungeon:settings:v1', JSON.stringify({ quality: 'low', volume: 0, reducedMotion: true }));
  });
  if (extra) await context.addInitScript(extra);
  return context;
}

async function open(context, url = base, expectedError) {
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'warning') warnings.push(message.text());
    if (message.type() !== 'error') return;
    if (expectedError?.test(message.text())) expectedFaults.push(message.text());
    else errors.push(message.text());
  });
  await navigateDocument(page, url);
  if (!expectedError) await waitForGameReady(page);
}

async function upload(content, name = 'checkpoint.json') {
  await page.locator('#ed-save-file').setInputFiles(file(name, content));
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(`Preview server exited: ${serverOutput}`);
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch { /* Preview is still booting. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, `Production preview did not start: ${serverOutput}`);
  browser = await launchBrowser();

  const sourceContext = await makeContext();
  await open(sourceContext);
  await saveFiles();
  assert.equal(await page.getByRole('button', { name: 'Download save', exact: true }).isEnabled(), false);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Begin the descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  await page.keyboard.press('Escape');
  await saveFiles();
  assert.equal((await snapshot()).phase, 'paused');
  const before = await stored();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download save', exact: true }).click();
  const download = await downloadPromise;
  assert.match(download.suggestedFilename(), /^hollow-crown-level-1-\d{4}-\d{2}-\d{2}\.json$/);
  const downloadedPath = new URL('checkpoint-export.json', evidence).pathname;
  await download.saveAs(downloadedPath);
  const exported = await readFile(downloadedPath, 'utf8');
  const payload = JSON.parse(exported);
  assert.equal(payload.version, 3);
  assert.deepEqual(payload.player.inventory, JSON.parse(before).player.inventory);
  assert.equal(await stored(), before, 'downloading must not replace the browser checkpoint');
  record('a real new descent downloads a validated checkpoint without changing the save');

  const invalidPosition = JSON.stringify({ ...payload, checkpoint: { x: 90, z: 90 } });
  for (const [name, invalid] of [['broken.json', '{'], ['bad-position.json', invalidPosition], ['oversized.json', 'x'.repeat(720_001)]]) {
    await upload(invalid, name);
    await page.locator('.ed-save-error').waitFor();
    assert.equal(await page.locator('[data-action="confirm-import"]').count(), 0);
    assert.equal(await stored(), before);
    assert.equal((await snapshot()).phase, 'paused');
  }
  record('malformed, unreachable, and oversized imports preserve the active and stored descent');

  const legacy = await readFile(new URL('../tests/fixtures/save-v1-progress.json', import.meta.url), 'utf8');
  await upload(legacy, 'earlier-journey.json');
  await page.locator('.ed-save-preview').waitFor();
  assert.equal(await stored(), before, 'a validated preview must not replace a checkpoint');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'cancel-import');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await page.locator('.ed-save-preview').count(), 0);
  assert.equal(await stored(), before);
  await upload(legacy);
  await page.locator('.ed-save-preview').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: 'Paused', exact: true }).waitFor();
  assert.equal((await snapshot()).phase, 'paused');
  await saveFiles();
  assert.equal(await page.locator('.ed-save-preview').count(), 0);
  const afterCancel = JSON.parse(await stored());
  const originalSave = JSON.parse(before);
  for (const key of ['seed', 'chapter', 'player', 'checkpoint', 'discovery']) {
    assert.deepEqual(afterCancel[key], originalSave[key], `Escape must preserve ${key} while returning to Paused`);
  }
  record('legacy preview, Cancel, and Escape require deliberate replacement and clear pending files');
  await sourceContext.close();

  const destinationContext = await makeContext();
  await open(destinationContext, alternateOrigin);
  assert.equal(await stored(), null, 'another origin must begin without the original checkpoint');
  await saveFiles();
  await upload(exported, 'my-descent.json');
  await page.locator('.ed-save-preview').waitFor();
  assert.equal(await stored(), null);
  await page.screenshot({ path: new URL('release-save-preview.jpg', evidence).pathname, type: 'jpeg', quality: 86, timeout: screenshotTimeout });
  await page.getByRole('button', { name: 'Import & continue', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  const imported = JSON.parse(await stored());
  assert.deepEqual(imported.player.inventory, payload.player.inventory);
  assert.deepEqual(imported.discovery, payload.discovery);
  assert.deepEqual(imported.checkpoint, payload.checkpoint);
  assert.equal(imported.chapter, payload.chapter);
  assert.equal(await page.locator('[role="dialog"]').filter({ visible: true }).count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'world-canvas');
  await navigateDocument(page);
  await waitForGameReady(page);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  const continued = await snapshot();
  assert.equal(continued.chapter, payload.chapter);
  assert.ok(Math.hypot(continued.player.x - payload.checkpoint.x, continued.player.z - payload.checkpoint.z) < 0.01);
  record('a downloaded checkpoint imports into another origin and survives reload and Continue');

  await page.keyboard.press('Escape');
  await saveFiles();
  await upload(legacy);
  await page.locator('.ed-save-preview').waitFor();
  await page.getByRole('button', { name: 'Replace & continue', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  const migrated = JSON.parse(await stored());
  assert.equal(migrated.version, 3);
  assert.equal(migrated.player.level, JSON.parse(legacy).player.level);
  assert.deepEqual(migrated.player.inventory, JSON.parse(legacy).player.inventory);
  record('explicit replacement imports and migrates a real version 1 progression fixture');

  await page.keyboard.press('Escape');
  await page.locator('[data-action="settings"]').filter({ visible: true }).click();
  const frozen = (await snapshot()).time;
  await page.evaluate(() => {
    const canvas = document.querySelector('#world-canvas');
    const loss = canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    if (!loss) throw new Error('WEBGL_lose_context is required for the recovery test.');
    window.__releaseContextLoss = loss;
    loss.loseContext();
  });
  await page.getByText('Graphics paused while the browser restores the scene.', { exact: true }).waitFor();
  assert.equal((await snapshot()).phase, 'paused');
  await page.evaluate(() => window.__releaseContextLoss.restoreContext());
  await page.getByText('Graphics restored. Resume when you are ready.', { exact: true }).waitFor({ timeout: 45_000 });
  assert.equal((await snapshot()).phase, 'paused');
  assert.equal((await snapshot()).time, frozen);
  assert.equal(await page.getByRole('heading', { name: 'Settings', exact: true }).isVisible(), true);
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { name: 'Paused', exact: true }).waitFor();
  assert.equal((await snapshot()).time, frozen);
  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  record('native graphics loss preserves an open settings panel and stays paused after restoration');

  await page.evaluate(() => window.__releaseContextLoss.loseContext());
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'paused');
  await page.keyboard.press('Escape');
  assert.equal((await snapshot()).phase, 'paused', 'resume must be denied while graphics are unavailable');
  await page.evaluate(() => window.__releaseContextLoss.restoreContext());
  await page.locator('[data-action="resume"]').filter({ visible: true }).waitFor({ timeout: 45_000 });
  assert.equal((await snapshot()).phase, 'paused');
  await page.locator('[data-action="resume"]').filter({ visible: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  record('trying to resume during graphics loss cannot restart combat automatically on recovery');
  await destinationContext.close();

  // Test returning-player migration after the transfer/recovery browser has
  // closed. A fresh browser process isolates both storage and software WebGL.
  await browser.close();
  browser = await launchBrowser();
  const rollbackContext = await makeContext();
  await rollbackContext.addInitScript(({ key, legacy }) => {
    if (!sessionStorage.getItem('seeded-legacy')) { localStorage.setItem(key, legacy); sessionStorage.setItem('seeded-legacy', '1'); }
  }, { key: saveKey, legacy });
  await open(rollbackContext, base);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => JSON.parse(localStorage.getItem('endless-dungeon:checkpoint:v1')).version === 3);
  const preserved = await page.evaluate(() => localStorage.getItem('endless-dungeon:checkpoint:pre-v3'));
  assert.equal(preserved, legacy);
  await page.keyboard.press('Escape'); await saveFiles();
  const originalDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download original checkpoint', exact: true }).click();
  const originalFile = await originalDownload;
  assert.equal(originalFile.suggestedFilename(), 'hollow-crown-pre-v3-backup.json');
  const backupPath = new URL('checkpoint-pre-v3-backup.json', evidence).pathname;
  await originalFile.saveAs(backupPath);
  assert.equal(await readFile(backupPath, 'utf8'), legacy);
  assert.equal(JSON.parse(await stored()).version, 3);
  record('Continue migrates stored v1 once and exports the unchanged compatible rollback backup');
  await rollbackContext.close();


  const unavailableContext = await makeContext(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'endless-dungeon:checkpoint:v1') throw new DOMException('Test quota exhausted', 'QuotaExceededError');
      return set.call(this, key, value);
    };
  });
  await open(unavailableContext);
  await saveFiles();
  await upload(exported);
  await page.locator('.ed-save-preview').waitFor();
  await page.getByRole('button', { name: 'Import & continue', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  assert.equal(await stored(), null);
  await page.getByText('Checkpoint imported for this session. Browser storage is unavailable; keep your save file and download again before leaving.', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await saveFiles();
  const emergencyDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download save', exact: true }).click();
  const emergency = await emergencyDownload;
  await emergency.saveAs(new URL('checkpoint-storage-unavailable.json', evidence).pathname);
  assert.equal(JSON.parse(await readFile(new URL('checkpoint-storage-unavailable.json', evidence), 'utf8')).version, 3);
  record('unavailable browser storage still permits play and portable save recovery with an explicit warning');
  await page.locator('[data-node="dialog"] [data-action="close"]').click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save & return to title', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'menu');
  assert.equal(await stored(), null);
  assert.equal(await page.getByRole('button', { name: 'Continue your descent', exact: true }).isVisible(), true);
  assert.match(await page.locator('[data-node="continue-detail"]').textContent(), /Session only/);
  await saveFiles();
  assert.match(await page.locator('.ed-save-intro').textContent(), /Download a save before reloading or closing this tab/);
  const titleDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download save', exact: true }).click();
  await (await titleDownload).saveAs(new URL('checkpoint-session-title.json', evidence).pathname);
  const recoveredAtTitle = JSON.parse(await readFile(new URL('checkpoint-session-title.json', evidence), 'utf8'));
  assert.deepEqual(recoveredAtTitle.player.inventory, payload.player.inventory);
  assert.deepEqual(recoveredAtTitle.discovery, payload.discovery);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  assert.equal((await snapshot()).chapter, payload.chapter);
  assert.equal(await stored(), null, 'session recovery must not pretend that browser storage succeeded');
  record('returning to title with unavailable storage retains a labeled session checkpoint, downloadable save, and working Continue');
  await unavailableContext.close();

  const unsupportedContext = await makeContext();
  await unsupportedContext.addInitScript(({ key, value }) => {
    localStorage.setItem(key, value);
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : original.call(this, kind, ...args);
    };
  }, { key: saveKey, value: exported });
  await open(unsupportedContext, base, /WebGLRenderer|Game initialization failed|Error creating WebGL context/);
  await page.getByRole('heading', { name: 'The fire needs a little help.', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Try again', exact: true }).isVisible(), true);
  assert.equal(await page.locator('#boot').count(), 0);
  assert.equal(await stored(), exported);
  record('unsupported WebGL shows a usable recovery screen and preserves the checkpoint');
  await unsupportedContext.close();

  const frameFailureContext = await makeContext();
  await frameFailureContext.addInitScript(({ key, value }) => {
    localStorage.setItem(key, value);
    const original = WebGL2RenderingContext.prototype.drawElements;
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      if (window.__ENDLESS_DUNGEON__) throw new Error('Deliberate release-test render fault');
      return original.apply(this, args);
    };
  }, { key: saveKey, value: exported });
  await open(frameFailureContext, base, /Game frame failed:.*Deliberate release-test render fault/s);
  await page.getByText(/The game could not continue drawing the scene/).waitFor();
  assert.equal(await page.locator('#boot').count(), 0);
  assert.equal(await stored(), exported);
  assert.equal((await snapshot()).frames, 0);
  assert.equal(await page.locator('#interface').evaluate(node => node.inert), true);
  assert.equal(await page.getByRole('button', { name: 'Try again', exact: true }).evaluate(node => node === document.activeElement), true);
  record('a first-frame render exception stops the loop and gives recovery instead of an endless loader');
  await frameFailureContext.close();

  const midRunFailureContext = await makeContext();
  await midRunFailureContext.addInitScript(({ key, value }) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    window.__releaseFaultTimings = {};
    const recordTeardown = operation => {
      if (!window.__releaseFaultThrown || window.__releaseTeardown) return;
      window.__releaseFaultTimings.teardownStartedAt = performance.now();
      const recovery = document.querySelector('.fatal-message');
      const button = recovery?.querySelector('button');
      const bounds = recovery?.getBoundingClientRect();
      window.__releaseTeardown = {
        operation,
        recoveryVisible: Boolean(bounds?.width && bounds?.height),
        recoveryFocused: Boolean(button && button === document.activeElement),
      };
    };
    // Observe real context release and resource deletion without replacing any
    // native teardown behavior. Only record operations after the injected fault.
    const wrappedExtensions = new WeakSet();
    const getExtension = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (...args) {
      const extension = getExtension.apply(this, args);
      if (args[0] === 'WEBGL_lose_context' && extension && !wrappedExtensions.has(extension)) {
        wrappedExtensions.add(extension);
        const loseContext = extension.loseContext;
        extension.loseContext = function (...lossArgs) {
          recordTeardown('loseContext');
          return loseContext.apply(this, lossArgs);
        };
      }
      return extension;
    };
    for (const operation of ['deleteBuffer', 'deleteFramebuffer', 'deleteProgram', 'deleteRenderbuffer', 'deleteShader', 'deleteTexture', 'deleteVertexArray']) {
      const remove = WebGL2RenderingContext.prototype[operation];
      WebGL2RenderingContext.prototype[operation] = function (...args) {
        recordTeardown(operation);
        return remove.apply(this, args);
      };
    }
    const original = WebGL2RenderingContext.prototype.drawElements;
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      if (window.__releaseForceFault) {
        window.__releaseFaultThrown = true;
        window.__releaseFaultTimings.thrownAt = performance.now();
        throw new Error('Deliberate release-test mid-run render fault');
      }
      return original.apply(this, args);
    };
  }, { key: saveKey, value: exported });
  await open(midRunFailureContext, base, /Game frame failed:.*Deliberate release-test mid-run render fault/s);
  await waitForGameReady(page);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(time => window.__ENDLESS_DUNGEON__.snapshot().time > time + 0.15, payload.time);
  const goodCheckpoint = await stored();
  // Frame delivery and recovery visibility are separate gates. A busy software
  // GPU can delay the next draw after the fault is armed; do not spend the
  // recovery locator's deadline waiting for that draw to occur.
  await Promise.all([
    page.waitForEvent('console', {
      predicate: message => message.type() === 'error' && /Game frame failed:.*Deliberate release-test mid-run render fault/s.test(message.text()),
      timeout: 45_000,
    }),
    page.evaluate(() => {
      window.__releaseFaultTimings.requestedAt = performance.now();
      window.__releaseForceFault = true;
    }),
  ]);
  await page.getByText(/The game could not continue drawing the scene/).waitFor({ timeout: 30_000 });
  assert.equal(await stored(), goodCheckpoint);
  await page.locator('#world-canvas').waitFor({ state: 'detached', timeout: 30_000 });
  fatalRecovery = await page.evaluate(() => window.__releaseTeardown);
  fatalTimings = await page.evaluate(() => ({ ...window.__releaseFaultTimings, recoveryVerifiedAt: performance.now() }));
  assert.deepEqual(fatalRecovery, { operation: 'loseContext', recoveryVisible: true, recoveryFocused: true }, 'Fatal GPU teardown must begin with context release after the recovery screen is visible and focused.');
  record('fatal recovery is visible and focused before native GPU teardown, which removes the failed canvas');
  // Same cold-document allowance as navigateDocument; retain the real user
  // click, successful HTTP response, rendered readiness and checkpoint checks.
  // Attach both promises immediately so a navigation error is reported normally.
  const [reloaded] = await Promise.all([
    page.waitForNavigation({ waitUntil: 'commit', timeout: 90_000 }),
    page.getByRole('button', { name: 'Try again', exact: true }).click(),
  ]);
  assert.ok(reloaded?.ok(), 'Recovery reload must return a successful HTTP navigation response.');
  await waitForGameReady(page);
  assert.equal(await stored(), goodCheckpoint, 'pagehide after a fatal frame must not overwrite the last good checkpoint');
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  record('fatal-frame reload preserves the last good save and can Continue the descent');
  await midRunFailureContext.close();

  assert.deepEqual(errors, [], `Unexpected runtime errors: ${errors.join('\n')}`);
  await writeFile(new URL('release-report.json', evidence), JSON.stringify({ passed: true, checks, errors, warnings, expectedFaults, fatalRecovery, fatalTimings, browser: browser.version(), renderer: 'software SwiftShader; functional recovery and save tests, not a hardware benchmark' }, null, 2));
} catch (error) {
  // Preserve partial teardown evidence even when disposal never reaches the
  // canvas-removal assertion. A blocked page must not delay failure reporting.
  if (page && !page.isClosed()) {
    let diagnosticsTimer;
    try {
      failureDiagnostics = await Promise.race([
        page.evaluate(() => {
          const canvas = document.querySelector('#world-canvas');
          const recovery = document.querySelector('.fatal-message');
          const button = recovery?.querySelector('button');
          const bounds = recovery?.getBoundingClientRect();
          let contextLost = null;
          let contextError;
          let gameState;
          let snapshotError;
          try { contextLost = canvas?.getContext('webgl2')?.isContextLost() ?? null; } catch (error) { contextError = String(error); }
          try { gameState = window.__ENDLESS_DUNGEON__?.snapshot(); } catch (error) { snapshotError = String(error); }
          return {
            nativeTeardown: window.__releaseTeardown ?? null,
            faultTimings: { ...window.__releaseFaultTimings, observedAt: performance.now() },
            faultThrown: Boolean(window.__releaseFaultThrown),
            canvasConnected: Boolean(canvas?.isConnected),
            recoveryVisible: Boolean(bounds?.width && bounds?.height),
            recoveryFocused: Boolean(button && button === document.activeElement),
            activeElement: { tag: document.activeElement?.tagName, id: document.activeElement?.id },
            documentHidden: document.hidden,
            documentReadyState: document.readyState,
            bootPresent: Boolean(document.querySelector('#boot')),
            location: location.href,
            contextLost, contextError, gameState, snapshotError,
          };
        }),
        new Promise((_, reject) => { diagnosticsTimer = setTimeout(() => reject(new Error('Failure diagnostics exceeded 2000ms.')), 2_000); }),
      ]);
    } catch (diagnosticError) {
      failureDiagnostics = { failure: String(diagnosticError) };
    } finally {
      clearTimeout(diagnosticsTimer);
    }
  }
  if (page && !page.isClosed()) await page.screenshot({ path: new URL('release-failure.png', evidence).pathname, timeout: 15_000 }).catch(() => {});
  await writeFile(new URL('release-report.json', evidence), JSON.stringify({ passed: false, checks, errors, warnings, expectedFaults, fatalRecovery, fatalTimings, failureDiagnostics, failure: String(error), serverOutput }, null, 2));
  throw error;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
