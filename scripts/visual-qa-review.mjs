import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launchBrowser, screenshotTimeout } from './browser-launch.mjs';
import { navigateDocument, waitForGameReady } from './browser-ready.mjs';

const shardArg = process.argv.slice(2).find(arg => arg.startsWith('--shard='));
const shard = shardArg ? shardArg.slice('--shard='.length) : 'all';
assert.ok(['all', 'core', 'arsenal-pressure', 'keepers'].includes(shard), 'Unknown visual review shard: ' + shard);
const repo = fileURLToPath(new URL('../', import.meta.url));
const output = new URL('../artifacts/visual-qa-review/', import.meta.url);
await mkdir(output, { recursive: true });
const report = {
  passed: false, shard, startedAt: new Date().toISOString(),
  method: 'Controlled presentation fixtures in the real Vite development application. Uses the development-only engine/renderer harness to isolate annular danger, sector contact, particles, corpse, projectile, and material cases. Canvas captures hide the interface and labels; separate late-keeper HUD captures retain them. This is not an earned player journey or a production-build smoke test. Native Chromium captures; SwiftShader is not target-GPU performance evidence.',
  checks: [], captures: [], errors: [], warnings: [],
};
const persist = () => writeFile(new URL('report.json', output), JSON.stringify(report, null, 2));
const record = async name => { report.checks.push(name); await persist(); console.log('PASS', name); };
await persist();
const generated = spawnSync(process.execPath, ['--import', 'tsx', '--test', 'tests/simulation-campaign.test.ts'], {
  cwd: repo, env: { ...process.env, ED_EXPORT_CAMPAIGN_FIXTURES: '1' }, stdio: 'inherit',
});
assert.equal(generated.status, 0, 'Campaign checkpoint generation must pass.');
const chapters = JSON.parse(await readFile(new URL('../artifacts/production-chapter-saves.json', import.meta.url), 'utf8'));
const base = 'http://127.0.0.1:4181';
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '4181', '--strictPort'], { cwd: repo, stdio: ['ignore', 'pipe', 'pipe'] });
let serverOutput = '';
server.stdout.on('data', chunk => serverOutput += chunk.toString());
server.stderr.on('data', chunk => serverOutput += chunk.toString());
let browser, page;
const snapshot = () => page.evaluate(() => window.__ENDLESS_DUNGEON__.snapshot());
const canvasOnly = '#interface, .world-labels { visibility: hidden !important; }';
const rendered = async (count = 3) => {
  const before = await snapshot();
  await page.waitForFunction(frames => window.__ENDLESS_DUNGEON__.snapshot().frames >= frames, before.frames + count, { timeout: 45_000 });
};
async function capture(name, fixture) {
  const file = name + '.png';
  report.captureAttempt = { file, fixture, state: await snapshot() }; await persist();
  const image = await page.locator('#world-canvas').screenshot({ path: fileURLToPath(new URL(file, output)), style: canvasOnly, timeout: screenshotTimeout });
  report.captures.push({ file, fixture, viewport: page.viewportSize(), state: await snapshot() }); await persist();
  return image;
}
async function freezeCheck(name, fixture) {
  await rendered(2);
  const state = await page.evaluate(() => JSON.stringify(window.__ED_DEV__.engine.state));
  const first = await capture(name, fixture);
  await rendered(5);
  const second = await page.locator('#world-canvas').screenshot({ style: canvasOnly, timeout: screenshotTimeout });
  assert.ok(first.equals(second), `${name}: paused canvas must be pixel-identical across rendered frames`);
  assert.equal(await page.evaluate(() => JSON.stringify(window.__ED_DEV__.engine.state)), state, 'Pause preserves authoritative state');
  await record(`${name}: simulation and the complete rendered canvas remain frozen across five frames`);
}

try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw Error('Development server exited: ' + serverOutput);
    try { if ((await fetch(base)).ok) { ready = true; break; } } catch { /* Server startup. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, 'Development server must start');
  browser = await launchBrowser(); report.browser = browser.version();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => localStorage.setItem('endless-dungeon:settings:v1', JSON.stringify({ quality: 'high', volume: 0, reducedMotion: false, cameraShake: 0, cameraZoom: 1 })));
  page = await context.newPage();
  page.on('pageerror', error => report.errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') report.errors.push(message.text());
    if (message.type() === 'warning') report.warnings.push(message.text());
  });
  await navigateDocument(page, base); await waitForGameReady(page);
  await page.getByRole('button', { name: 'Begin the descent', exact: true }).click();
  await page.waitForFunction(() => window.__ENDLESS_DUNGEON__.snapshot().phase === 'playing', null, { timeout: 45_000 });
  await rendered();
  assert.equal(await page.evaluate(() => !!window.__ED_DEV__?.renderer), true, 'Fixture requires the explicitly development-only harness');
  if (shard === 'all' || shard === 'core') {
    await page.evaluate(() => window.__ED_DEV__.renderer.setSettings({ quality: 'high', reducedMotion: false, cameraShake: 0, cameraZoom: 1.25 }));
    await rendered(2);
    const cameraAtPause = await page.evaluate(() => {
      window.__ED_DEV__.engine.pause();
      return window.__ED_DEV__.renderer.camera.position.toArray();
    });
    await rendered(3);
    assert.deepEqual(await page.evaluate(() => window.__ED_DEV__.renderer.camera.position.toArray()), cameraAtPause, 'Pause preserves an unfinished camera-zoom transition');
    await page.evaluate(() => window.__ED_DEV__.renderer.setSettings({ quality: 'high', reducedMotion: false, cameraShake: 0, cameraZoom: 1 }));
    await record('Opening pause freezes the current camera composition without snapping zoom');

    // An already-rendered actor is removed just as a real simulation death would
    // remove it. Its corpse, particles and live projectile must all freeze.
    await page.evaluate(() => {
      const { engine } = window.__ED_DEV__;
      engine.pause();
      const p = engine.state.player, enemy = engine.state.enemies[0];
      enemy.x = p.x + 2; enemy.z = p.z - 1; enemy.angle = Math.PI;
      engine.state.enemies = [enemy]; engine.state.projectiles = []; engine.state.effects = [];
    });
    await rendered(2);
    await page.evaluate(() => {
      const { engine, renderer } = window.__ED_DEV__, state = engine.state, p = state.player;
      state.enemies[0].hp = 0; state.enemies = [];
      state.projectiles = [{ id: 90001, kind: 'ember', x: p.x + 1, z: p.z - 2, vx: 0, vz: -8, radius: 0.22, life: 2, damage: 20, hostile: false, sourceId: p.id, pierce: 1, hitIds: [], color: 0xffbd73 }];
      state.effects = [{ id: 90002, kind: 'telegraph', x: p.x, z: p.z, radius: 5.7, innerRadius: 2.6, angle: 0, arc: Math.PI * 2,
        duration: 1.5, remaining: 1.5, delay: 1.15, hostile: true, damage: 20, color: 0xe38874, sourceId: 90003, pulse: 0, interval: 0, triggered: false }];
      renderer.handleEvent({ type: 'cast', kind: 'nova', x: p.x, z: p.z });
      p.attackTimer = 0.3; p.lastAction = 'attack';
    });
    await rendered(2);
    await page.evaluate(() => {
      const effect = window.__ED_DEV__.engine.state.effects[0];
      effect.remaining = 0.45; effect.delay = 0.1;
    });
    await freezeCheck('01-paused-annulus', 'Controlled Bellkeeper-sized 5.7m danger ring with a 2.6m safe hole; frozen particles, projectile, actor pose and new corpse.');
    await page.evaluate(() => {
      const effect = window.__ED_DEV__.engine.state.effects[0];
      effect.kind = 'shockwave'; effect.delay = 0; effect.remaining = 0.35;
    });
    await rendered(2);
    const contactCue = await page.evaluate(() => {
      const { engine, renderer } = window.__ED_DEV__, effect = engine.state.effects[0];
      // Inspect the live scene, so a correct isolated factory is not enough if
      // the renderer fails to update the cue when its warning becomes contact.
      const groups = renderer.scene.children.filter(object => object.isGroup
        && object.position.x === effect.x && object.position.z === effect.z
        && object.position.y === 0.06 && object.scale.x === effect.radius);
      return groups.map(group => ({ outline: group.children[0]?.material?.opacity, fill: group.children[1]?.material?.opacity }));
    });
    assert.equal(contactCue.length, 1, 'Exactly one live cue represents the controlled impact');
    assert.ok(contactCue[0].outline >= 0.85 && contactCue[0].fill >= 0.22, 'Contact must remain readable after its long warning');
    await record('The live impact cue retains strong outline and fill at contact after its warning');
    await capture('02-annulus-contact', 'The same controlled ring at contact; its committed outer radius and safe hole must not shrink.');
    await page.evaluate(() => {
      const { engine } = window.__ED_DEV__, p = engine.state.player;
      engine.state.effects = [{ id: 90004, kind: 'telegraph', x: p.x, z: p.z, radius: 4.5, innerRadius: 0, angle: Math.PI / 2, arc: Math.PI * 0.8,
        duration: 1.3, remaining: 0.55, delay: 0.2, hostile: true, damage: 20, color: 0xe38874, sourceId: 90003, pulse: 0, interval: 0, triggered: false }];
      engine.state.projectiles = [];
    });
    await rendered(2);
    await capture('03-committed-sector', 'Controlled 4.5m Bellkeeper sweep facing +X; both committed side edges should read at the game camera.');
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.evaluate(() => window.__ED_DEV__.renderer.setSettings({ quality: 'low', reducedMotion: true, cameraShake: 0, cameraZoom: 1 }));
    await rendered(3);
    await capture('03b-sector-low-1024', 'The same controlled sweep at 1024×768, Low quality and reduced motion; danger geometry must remain legible without bloom or animation.');
    await page.setViewportSize({ width: 1280, height: 720 });

    await page.evaluate(() => {
      const { engine, renderer } = window.__ED_DEV__;
      engine.startNew(1937); engine.pause(); engine.state.enemies = [];
      engine.state.player.x = -6; engine.state.player.z = 38;
      renderer.setSettings({ quality: 'high', reducedMotion: false, cameraShake: 0, cameraZoom: 1.25 });
    });
    await rendered(3);
    await capture('04-stone-metal-detail', 'Controlled close view at the supported 1.25 camera zoom: original stone memorial, brass tracery, masonry and floor maps.');
    const maps = await page.evaluate(() => {
      const surfaces = new Map();
      window.__ED_DEV__.renderer.scene.traverse(object => {
        if (!object.isMesh) return;
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (!material?.map || !material?.normalMap || !material?.roughnessMap) continue;
          surfaces.set(material.uuid, { albedo: material.map.colorSpace, normal: material.normalMap.colorSpace, roughness: material.roughnessMap.colorSpace, flipY: material.normalMap.flipY });
        }
      });
      return [...surfaces.values()];
    });
    assert.ok(maps.length >= 4);
    assert.ok(maps.every(map => map.albedo === 'srgb' && map.normal === '' && map.roughness === '' && map.flipY === true));
    report.materials = { checkedSurfaces: maps.length, colorSpaces: 'sRGB albedo; linear normal and roughness; canvas V orientation verified by unit regression.' };
    await record('Live PBR material instances retain correct color spaces and canvas orientation');

    await page.evaluate(save => {
      const { engine, renderer } = window.__ED_DEV__;
      if (!engine.loadSave(save)) throw Error('Valid chapter II fixture failed to restore');
      engine.pause();
      renderer.setSettings({ quality: 'high', reducedMotion: false, cameraShake: 0, cameraZoom: 1 });
    }, chapters[1].save);
    await freezeCheck('05-archive-paused', 'Earned Chapter II checkpoint used as a controlled paused fixture; water, portal, practical lights and sculpture must all remain stationary.');
  }

  if (shard === 'all' || shard === 'arsenal-pressure') {
    // Authoritative pressure triggers, not hand-constructed telegraphs. Verify all
    // four static rings per realm and the actual moving danger cue in the live scene.
    for (const [chapter, name] of [[1, 'archive-drain'], [2, 'furnace-vent']]) {
      const fixture = await page.evaluate(async ({ chapter, save }) => {
        const { engine, renderer } = window.__ED_DEV__;
        const { pressureSites } = await import('/src/game/realm-pressure.ts');
        if (!engine.loadSave(save)) throw Error('Valid realm checkpoint failed to restore');
        engine.state.enemies = [];
        const sites = pressureSites(chapter);
        const site = sites[0];
        Object.assign(engine.state.player, { x: site.x, z: site.z, invulnerable: 0 });
        engine.resume();
        engine.tick(1 / 60);
        const warning = engine.state.effects.find(effect => effect.environmental === site.kind);
        if (!warning || warning.kind !== 'telegraph') throw Error('Pressure warning did not activate through simulation');
        for (const event of engine.drainEvents()) renderer.handleEvent(event);
        engine.pause();
        renderer.setSettings({ quality: 'balanced', reducedMotion: true, cameraShake: 0, cameraZoom: 1 });
        return { site, sites, warning };
      }, { chapter, save: chapters[chapter].save });
      await rendered(3);
      const geometry = await page.evaluate(({ sites, warning }) => {
        const { engine, renderer } = window.__ED_DEV__;
        return {
          rings: sites.map(site => {
            const mesh = renderer.scene.getObjectByName(site.id);
            return mesh ? { id: mesh.name, x: mesh.position.x, z: mesh.position.z, radius: mesh.scale.x } : null;
          }),
          cues: renderer.scene.children.filter(object => object.isGroup
            && object.position.x === warning.x && object.position.z === warning.z
            && object.position.y === 0.06 && object.scale.x === warning.radius)
            .map(group => ({ radius: group.scale.x, outline: group.children[0]?.material?.opacity })),
          remaining: engine.state.effects.find(effect => effect.id === warning.id)?.delay,
        };
      }, fixture);
      assert.deepEqual(geometry.rings, fixture.sites.map(({ id, x, z, radius }) => ({ id, x, z, radius })));
      assert.equal(geometry.cues.length, 1, 'Exactly one rendered warning represents the active machinery');
      assert.equal(geometry.cues[0].radius, fixture.site.radius);
      assert.ok(geometry.cues[0].outline > 0.5, 'Warning outline remains visible with reduced motion');
      assert.equal(geometry.remaining, fixture.warning.delay, 'Paused warning does not count down');
      await capture('08-' + name, 'Controlled checkpoint with a genuine proximity-triggered pressure warning; all four static footprints and the active live cue match simulation coordinates.');
      const damage = await page.evaluate(({ site }) => {
        const { engine } = window.__ED_DEV__;
        const player = engine.state.player;
        const before = player.hp;
        const expected = Math.max(1, Math.round(site.damage * 100 / (100 + player.armor * 2)));
        engine.resume();
        for (let i = 0; i < Math.ceil((site.warning + 0.1) * 60); i++) engine.tick(1 / 60);
        engine.pause();
        return { actual: before - player.hp, expected };
      }, fixture);
      assert.equal(damage.actual, damage.expected, 'Visible pressure warning resolves to one armor-adjusted hit');
      await record(name + ': four world meshes, live reduced-motion warning, paused timer and one authoritative damage burst');
    }

    // Controlled weapon fixtures use the real item factory and equipment API; only
    // placement and enemy setup are artificial. Inspect the actual held geometry and
    // capture signature particles from genuine skill events, not mocked screenshots.
    await page.evaluate(async () => {
      const { engine, renderer } = window.__ED_DEV__;
      const { createLegendaryWeapon } = await import('/src/game/legendary-weapons.ts');
      engine.startNew(84021); engine.pause(); engine.state.enemies = [];
      Object.assign(engine.state.player, { x: 0, z: 43, angle: Math.PI });
      for (let i = 0; i < 7; i++) engine.state.player.inventory.push(createLegendaryWeapon(i, 12, 'visual-weapon-' + i));
      renderer.setSettings({ quality: 'balanced', reducedMotion: false, cameraShake: 0, cameraZoom: 1.25 });
    });
    await rendered(2);
    for (const [index, id] of ['bellrender', 'drowned-fang', 'furnaceheart', 'marrows-due', 'thornwake', 'starless-verdict', 'crownfall'].entries()) {
      await page.evaluate(index => {
        const { engine } = window.__ED_DEV__;
        if (!engine.equipItem('visual-weapon-' + index)) throw Error('Equipment swap failed');
      }, index);
      await rendered(2);
      const held = await page.evaluate(id => {
        const { renderer } = window.__ED_DEV__;
        const actor = renderer.scene.getObjectByName('actor-player');
        const weapon = actor?.getObjectByName('held-legendary-' + id);
        return { identity: weapon?.name, joint: weapon?.parent?.name, heldCount: actor?.getObjectsByProperty('isMesh', true).length,
          emissive: weapon?.geometry?.getAttribute('surfaceParams')?.array.some((value, i) => i % 3 === 2 && value > 1) };
      }, id);
      assert.equal(held.identity, 'held-legendary-' + id);
      assert.equal(held.joint, 'weapon'); assert.equal(held.heldCount, 2); assert.equal(held.emissive, true);
      // Two representative silhouettes at the game camera; every identity is structurally inspected.
      if (index === 0 || index === 6) await capture('06-weapon-' + id, 'Controlled equipped legendary blade at the supported gameplay zoom.');
    }
    await record('All seven live legendary meshes bind to the weapon joint with one body and one emissive blade');
    await page.evaluate(() => {
      const { engine, renderer } = window.__ED_DEV__;
      const p = engine.state.player;
      engine.resume();
      engine.tick(1 / 60, { moveX: 0, moveZ: 0, aimX: p.x, aimZ: p.z - 1, attack: false, lance: false, nova: true, dodge: false, potion: false, interact: false });
      for (const event of engine.drainEvents()) renderer.handleEvent(event);
      engine.pause();
    });
    await freezeCheck('07-crownfall-signature', 'Actual Crownfall Nova contact and signature particles from a controlled equipped weapon, frozen on contact.');
    await page.evaluate(() => {
      const { engine, renderer } = window.__ED_DEV__;
      if (!engine.equipItem('warden-blade')) throw Error('Ordinary weapon restore failed');
      renderer.setSettings({ quality: 'low', reducedMotion: true, cameraShake: 0, cameraZoom: 1 });
    });
    await rendered(2);
    assert.equal(await page.evaluate(() => window.__ED_DEV__.renderer.scene.getObjectByName('actor-player').getObjectsByProperty('isMesh', true).length), 1);
    await record('Restoring ordinary equipment removes the held mesh without leaving duplicate actor geometry');
  }

  if (shard === 'all' || shard === 'keepers') {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => window.__ED_DEV__.renderer.setSettings({ quality: 'high', reducedMotion: false, cameraShake: 0, cameraZoom: 1 }));
    // Generate the actual attack plans through the authoritative engine, then
    // pause for inspection; never hand-construct a new boss warning.
    for (const fixture of [
      { chapter: 3, pattern: 1, phase: 1, name: 'Silver Judgment', count: 2, file: '06-regent-judgment' },
      { chapter: 4, pattern: 1, phase: 2, name: 'Thorn Corridor', count: 3, file: '07-thorn-corridor' },
      { chapter: 5, pattern: 1, phase: 1, name: 'Starfall Passage', count: 4, file: '08-starfall-passage' },
      { chapter: 6, pattern: 0, phase: 3, name: 'Crown’s Edict', count: 3, file: '09-final-edict' },
    ]) {
      const planned = await page.evaluate(({ save, pattern, phase }) => {
        const { engine } = window.__ED_DEV__;
        if (!engine.loadSave(save)) throw Error('Valid late chapter checkpoint failed to restore');
        engine.resume();
        const state = engine.state;
        state.enemies = [];
        const input = { moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, attack: false, lance: false, nova: false, dodge: false, potion: false, interact: false };
        for (const ward of state.world.shrines) {
          state.player.x = ward.x; state.player.z = ward.z + 1;
          engine.tick(1 / 60, { ...input, interact: true }); engine.tick(1 / 60, input);
        }
        const boss = state.enemies.find(enemy => enemy.boss);
        if (!boss) throw Error('Fixture could not bind the wards');
        Object.assign(state.player, { x: boss.x, z: boss.z + 3 });
        Object.assign(boss, { cooldown: 0, windup: 0, attackTimer: 0, pattern, phase, hp: boss.maxHp * (phase === 3 ? 0.25 : phase === 2 ? 0.4 : 1) });
        state.effects = [];
        engine.tick(1 / 60, input); engine.pause();
        return { name: boss.intent, effects: state.effects.filter(effect => effect.hostile).map(effect => ({ x: effect.x, z: effect.z, radius: effect.radius, delay: effect.delay })) };
      }, { save: chapters[fixture.chapter].save, pattern: fixture.pattern, phase: fixture.phase });
      assert.equal(planned.name, fixture.name);
      assert.equal(planned.effects.length, fixture.count);
      assert.ok(planned.effects.every(effect => effect.delay > 0));
      await rendered(3);
      await capture(fixture.file, 'Actual ' + fixture.name + ' simulation warning from a controlled late-chapter encounter; paused before contact.');
      await page.waitForFunction(name => document.querySelector('[data-node="boss-title"]')?.textContent?.includes(name), fixture.name, { timeout: 45_000 });
      if (fixture.chapter === 6) {
        await page.screenshot({ path: fileURLToPath(new URL('09b-final-edict-hud.png', output)), timeout: screenshotTimeout });
        await page.setViewportSize({ width: 1024, height: 768 });
        await page.evaluate(() => window.__ED_DEV__.renderer.setSettings({ quality: 'low', reducedMotion: true, cameraShake: 0, cameraZoom: 1 }));
        await rendered(3);
        const titleFits = await page.locator('[data-node="boss-title"]').evaluate(node => {
          const r = node.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
        });
        assert.ok(titleFits, 'Named phase-three intent fits the smaller desktop viewport');
        await page.screenshot({ path: fileURLToPath(new URL('09c-final-edict-hud-1024.png', output)), timeout: screenshotTimeout });
      }
      await record(fixture.name + ': authoritative warning count and native scene capture');
    }
  }

  assert.deepEqual(report.errors, [], 'No runtime or WebGL shader errors');
  report.passed = true;
} catch (error) {
  report.failure = String(error); report.serverOutput = serverOutput;
  throw error;
} finally {
  report.finishedAt = new Date().toISOString(); await persist();
  await browser?.close(); server.kill('SIGTERM');
}
