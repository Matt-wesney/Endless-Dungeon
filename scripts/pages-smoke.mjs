import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser, screenshotTimeout } from './browser-launch.mjs';
import { navigateDocument, waitForGameReady } from './browser-ready.mjs';

// Serve only the distributable at a project subdirectory. Unlike Vite preview,
// this server never falls back to index.html for a missing asset or route.
// PAGES_URL optionally runs the same player journey against the deployed site.
// The fast CI lane runs every functional assertion but avoids costly GPU readback.
// The default (full review) still captures the original native screenshot.
const args = process.argv.slice(2);
assert.ok(args.every(arg => arg === '--quick') && args.length <= 1, 'Unknown Pages smoke option: ' + args.join(' '));
const quick = args.includes('--quick');
const projectPath = '/Endless-Dungeon/';
const dist = resolve(fileURLToPath(new URL('../dist/', import.meta.url)));
const evidence = new URL('../artifacts/', import.meta.url);
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.md': 'text/plain; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
};
const checks = [];
const errors = [];
const warnings = [];
const responses = new Map();
let server;
let browser;
let page;
let base;
const record = name => { checks.push(name); console.log(`PASS ${name}`); };
const snapshot = () => page.evaluate(() => window.__ENDLESS_DUNGEON__.snapshot());
const waitState = (predicate, arg) => page.waitForFunction(predicate, arg, { timeout: 45_000 });
const checkBundledFonts = async () => {
  await page.waitForFunction(() => document.fonts.status === 'loaded', undefined, { timeout: 45_000 });
  const fonts = await page.evaluate(() => Array.from(document.fonts).filter(font => font.status === 'loaded').map(font => font.family));
  assert.ok(fonts.some(family => family.includes('Cinzel')), 'Title font must load from the project path.');
  assert.ok(fonts.some(family => family.includes('Manrope')), 'Interface font must load from the project path.');
};

await mkdir(evidence, { recursive: true });
try {
  if (process.env.PAGES_URL) {
    base = new URL(process.env.PAGES_URL);
    assert.ok(['http:', 'https:'].includes(base.protocol), 'PAGES_URL must be an HTTP(S) URL.');
    assert.ok(base.pathname.endsWith('/'), 'PAGES_URL must include the trailing slash.');
    assert.equal(base.search + base.hash, '', 'PAGES_URL must name the site root without a query or fragment.');
  } else {
    await access(resolve(dist, 'index.html'));
    server = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (url.pathname === projectPath.slice(0, -1)) {
        response.writeHead(301, { location: projectPath + url.search }).end();
        return;
      }
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); }
      catch { response.writeHead(400).end('Bad path'); return; }
      if (!pathname.startsWith(projectPath)) { response.writeHead(404).end('Not found'); return; }
      const file = resolve(dist, pathname.slice(projectPath.length) || 'index.html');
      if (!file.startsWith(dist + sep)) { response.writeHead(404).end('Not found'); return; }
      try {
        const bytes = await readFile(file);
        response.writeHead(200, {
          'content-type': contentTypes[extname(file)] ?? 'application/octet-stream',
          'cache-control': 'no-store',
        }).end(request.method === 'HEAD' ? undefined : bytes);
      } catch (error) {
        if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) response.writeHead(404).end('Not found');
        else { errors.push(`Static server: ${String(error)}`); response.writeHead(500).end('Server error'); }
      }
    });
    await new Promise((ready, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', ready); });
    base = new URL(`http://127.0.0.1:${server.address().port}${projectPath}`);
    assert.equal((await fetch(new URL('/assets/missing.js', base))).status, 404);
    assert.equal((await fetch(new URL('assets/missing.js', base))).status, 404);
    assert.equal((await fetch(new URL('missing-route', base))).status, 404);
    const redirect = await fetch(`${base.href.slice(0, -1)}?source=pages`, { redirect: 'manual' });
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.get('location'), `${projectPath}?source=pages`);
    record('strict static hosting redirects the project root and rejects missing paths');
  }

  const index = await fetch(base.href);
  assert.ok(index.ok, `Project index returned ${index.status}.`);
  assert.match(index.headers.get('content-type') ?? '', /text\/html/);
  const html = await index.text();
  const bundled = new Map();
  const verifyAsset = async (reference, parent) => {
    const url = new URL(reference, parent);
    assert.equal(url.origin, base.origin, `Asset is not bundled: ${url.href}`);
    assert.ok(url.pathname.startsWith(base.pathname), `Asset escaped the project directory: ${url.href}`);
    const response = await fetch(url);
    assert.ok(response.ok, `${url.href} returned ${response.status}.`);
    const expectedType = contentTypes[extname(url.pathname)]?.split(';')[0];
    const actualType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (extname(url.pathname) === '.js') {
      assert.ok(['text/javascript', 'application/javascript'].includes(actualType), `Incorrect JavaScript MIME type for ${url.href}.`);
    } else if (expectedType) assert.equal(actualType, expectedType, `Incorrect MIME type for ${url.href}.`);
    const bytes = await response.arrayBuffer();
    assert.ok(bytes.byteLength > 0, `Empty asset: ${url.href}`);
    bundled.set(url.href, extname(url.pathname));
    return { url, css: extname(url.pathname) === '.css' ? new TextDecoder().decode(bytes) : '' };
  };
  for (const match of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)="([^"]+)"/g)) {
    const { url, css } = await verifyAsset(match[1], base);
    if (extname(url.pathname) !== '.css') continue;
    for (const font of css.matchAll(/url\(\s*["']?([^"')\s]+)["']?\s*\)/g)) {
      if (!font[1].startsWith('data:')) await verifyAsset(font[1], url);
    }
  }
  for (const extension of ['.js', '.css', '.svg', '.woff2']) {
    assert.ok([...bundled.values()].includes(extension), `Built HTML/CSS did not reference a ${extension} asset.`);
  }
  const noticeResponse = await fetch(new URL('THIRD_PARTY_NOTICES.md', base));
  assert.ok(noticeResponse.ok);
  assert.match(await noticeResponse.text(), /Three\.js/i);
  record('built HTML, script and stylesheet references, CSS font files, favicon, and notices return correct static resources');

  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    if (localStorage.getItem('endless-dungeon:settings:v1') === null) {
      localStorage.setItem('endless-dungeon:settings:v1', JSON.stringify({ quality: 'low', volume: 0, reducedMotion: true }));
    }
  });
  page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => errors.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => {
    responses.set(response.url(), { status: response.status(), type: response.request().resourceType() });
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
    if (message.type() === 'warning') warnings.push(message.text());
  });

  // Use the same bounded HTTP and rendered readiness checks as the other
  // browser gates, rather than a network-idle heuristic on software WebGL.
  await navigateDocument(page, base.href);
  await waitForGameReady(page);
  assert.equal((await snapshot()).phase, 'menu');
  await checkBundledFonts();
  for (const type of ['script', 'stylesheet', 'font']) {
    assert.ok([...responses.values()].some(response => response.type === type && response.status === 200), `No ${type} loaded.`);
  }
  for (const [url, response] of responses) {
    if (!['script', 'stylesheet', 'font', 'image'].includes(response.type)) continue;
    const resource = new URL(url);
    assert.equal(resource.origin, base.origin, `Runtime asset is not bundled: ${url}`);
    assert.ok(resource.pathname.startsWith(base.pathname), `Runtime asset escaped the project directory: ${url}`);
  }
  const faviconURL = await page.locator('link[rel="icon"]').evaluate(link => link.href);
  assert.ok(new URL(faviconURL).pathname.startsWith(base.pathname));
  const favicon = await context.request.get(faviconURL);
  assert.ok(favicon.ok());
  assert.match(favicon.headers()['content-type'], /image\/svg\+xml/);
  const notices = await context.request.get(new URL('THIRD_PARTY_NOTICES.md', base).href);
  assert.ok(notices.ok());
  assert.match(await notices.text(), /Three\.js/i);
  record('project-path title, JavaScript, CSS, bundled fonts, favicon, and license notices load');

  await page.getByRole('button', { name: 'Begin the descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  const first = await snapshot();
  assert.equal(first.chapter, 0);
  assert.ok(first.enemies > 0);
  await page.keyboard.down('KeyD');
  try {
    await waitState(start => {
      const state = window.__ENDLESS_DUNGEON__.snapshot();
      return Math.hypot(state.player.x - start.x, state.player.z - start.z) > 0.6;
    }, first.player);
  } finally { await page.keyboard.up('KeyD'); }
  await page.keyboard.press('KeyQ');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().player.cooldowns.nova > 0);
  record('the published-path build starts a real encounter and accepts movement and combat input');

  await page.keyboard.press('Escape');
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'paused');
  const pausedTime = (await snapshot()).time;
  await page.waitForTimeout(200);
  assert.equal((await snapshot()).time, pausedTime);
  await page.locator('[data-action="quit"]').filter({ visible: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'menu');
  assert.ok(await page.evaluate(() => localStorage.getItem('endless-dungeon:checkpoint:v1')));
  // A real same-page reload must commit successfully and render the new game.
  // Allow the shared cold-document budget; gameplay deadlines stay unchanged.
  await navigateDocument(page);
  await waitForGameReady(page);
  await checkBundledFonts();
  assert.equal(page.url(), base.href);
  await page.getByRole('button', { name: 'Continue your descent', exact: true }).click();
  await waitState(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing');
  assert.equal((await snapshot()).chapter, first.chapter);
  record('pause, save, a direct project-path reload, and continue restore a playable checkpoint');

  if (!quick) await page.screenshot({ path: new URL('pages-gameplay.png', evidence).pathname, timeout: screenshotTimeout });
  assert.deepEqual(errors, [], `Runtime or resource errors: ${errors.join('\n')}`);
  record('no page exceptions, missing resources, or WebGL shader errors');
  await writeFile(new URL('pages-report.json', evidence), JSON.stringify({
    passed: true, mode: quick ? 'quick' : 'full', target: base.href, hosting: server ? 'strict local static project subdirectory' : 'deployed site',
    checks, warnings, errors, browser: browser.version(),
    renderer: 'software SwiftShader; functional evidence, not a hardware performance benchmark',
    resources: [...responses].map(([url, response]) => ({ url, ...response })), finalSnapshot: await snapshot(),
  }, null, 2));
} catch (error) {
  await writeFile(new URL('pages-report.json', evidence), JSON.stringify({ passed: false, mode: quick ? 'quick' : 'full', target: base?.href, checks, warnings, errors, failure: String(error) }, null, 2));
  throw error;
} finally {
  await browser?.close();
  if (server) await new Promise(resolveClose => server.close(resolveClose));
}
