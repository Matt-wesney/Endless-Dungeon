import assert from 'node:assert/strict';
import test from 'node:test';
import { distance } from '../src/core/math';
import { findPath, isWalkable } from '../src/core/navigation';
import { GameEngine } from '../src/game/engine';
import { pressureSites, RealmPressure } from '../src/game/realm-pressure';
import { EMPTY_INPUT, type Vec2 } from '../src/game/types';
import { createWorld } from '../src/game/world';

function advance(game: GameEngine, seconds: number): void {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) game.tick(1 / 60, { ...EMPTY_INPUT });
}
function fixture(chapter = 1): GameEngine {
  const game = new GameEngine(84021); game.startNew();
  for (let i = 0; i < chapter; i++) {
    game.state.phase = 'chapter-complete'; game.state.objective.bossDefeated = true;
    assert.equal(game.advanceChapter(), true);
  }
  game.state.enemies = []; game.state.player.invulnerable = 0;
  game.drainEvents(); return game;
}
function place(game: GameEngine, point: Vec2): void {
  game.state.player.x = point.x; game.state.player.z = point.z;
}

test('pressure sites are bounded, reachable and clear of all checkpoint and reward objects', () => {
  const ids = new Set<string>();
  for (let chapter = 0; chapter < 7; chapter++) {
    const sites = pressureSites(chapter);
    assert.equal(sites.length, chapter === 1 || chapter === 2 ? 4 : 0);
    for (const site of sites) {
      assert.ok(!ids.has(site.id)); ids.add(site.id);
      assert.ok(site.warning >= 1.4 && site.recharge >= 8);
      for (const seed of [0, 1, 84021, 0xffffffff]) {
        const world = createWorld(chapter, seed);
        assert.ok(isWalkable(world, site.x, site.z, 0.48), site.id);
        assert.ok(findPath(world, world.spawn, site).length, site.id);
        for (const point of [world.spawn, world.exit, world.bossSpawn, ...world.shrines, ...world.interactables]) {
          assert.ok(distance(site.x, site.z, point.x, point.z) > site.radius + 1, site.id);
        }
      }
    }
  }
  assert.equal(ids.size, 8);
});

test('a grate commits only in proximity, then recharges with a full new warning', () => {
  const world = createWorld(1, 84021); const site = pressureSites(1)[0]!;
  const pressure = new RealmPressure();
  assert.deepEqual(pressure.tick(world, world.spawn, 1 / 60), []);
  assert.deepEqual(pressure.tick(world, site, 1 / 60), [site]);
  for (let i = 0; i < 8 * 60; i++) assert.deepEqual(pressure.tick(world, site, 1 / 60), []);
  assert.deepEqual(pressure.tick(world, site, 2), [site]);
  pressure.reset();
  assert.deepEqual(pressure.tick(world, site, 1 / 60), [site]);
});

for (const chapter of [1, 2]) {
  test('chapter ' + (chapter + 1) + ' machinery warns, hits once, and can be escaped', () => {
    const game = fixture(chapter); const site = pressureSites(chapter)[0]!;
    place(game, site); const hp = game.state.player.hp;
    advance(game, 1 / 60);
    const warning = game.state.effects.find(effect => effect.environmental);
    assert.ok(warning); assert.equal(warning.kind, 'telegraph');
    assert.equal(warning.radius, site.radius); assert.equal(warning.delay, site.warning);
    assert.equal(warning.x, site.x); assert.equal(warning.z, site.z);
    assert.ok(game.drainEvents().some(event => event.type === 'cast' && event.kind === site.kind));
    advance(game, site.warning - 0.15); assert.equal(game.state.player.hp, hp);
    advance(game, 0.35);
    const after = game.state.player.hp;
    assert.equal(after, hp - Math.max(1, Math.round(site.damage * 100 / (100 + game.state.player.armor * 2))));
    advance(game, 2); assert.equal(game.state.player.hp, after);
    const escape = fixture(chapter); place(escape, site); advance(escape, 0.1);
    place(escape, escape.state.world.spawn); advance(escape, 3);
    assert.equal(escape.state.player.hp, escape.state.player.maxHp);
  });
}

test('pausing preserves warning time; death retry discards it and starts safe', () => {
  const game = fixture(); const site = pressureSites(1)[0]!;
  place(game, site); advance(game, 0.1);
  const effect = game.state.effects.find(entry => entry.environmental)!;
  const delay = effect.delay;
  game.pause(); advance(game, 10); assert.equal(effect.delay, delay);
  game.resume(); advance(game, 0.2); assert.ok(effect.delay < delay);
  game.state.player.hp = 1; advance(game, 2); assert.equal(game.state.phase, 'dead');
  game.restartCheckpoint(); assert.equal(game.state.phase, 'playing');
  assert.equal(game.state.effects.length, 0); assert.equal(game.state.player.x, game.state.checkpoint.x);
  advance(game, 3); assert.equal(game.state.player.hp, game.state.player.maxHp);
  place(game, site); advance(game, 0.1);
  assert.ok(game.state.effects.some(entry => entry.environmental && entry.delay > 1));
});

test('checkpoint load never resumes an environmental attack or mutates the saved world identity', () => {
  const game = fixture(); const site = pressureSites(1)[0]!;
  place(game, site); advance(game, 0.1);
  const saved = game.serialize(); const restored = new GameEngine(2);
  assert.equal(restored.loadSave(saved), true);
  assert.equal(restored.state.effects.length, 0);
  assert.equal(restored.state.chapter, 1);
  assert.deepEqual(restored.state.world.encounters, game.state.world.encounters);
  advance(restored, 3); assert.equal(restored.state.player.hp, restored.state.player.maxHp);
  place(restored, site); advance(restored, 0.1);
  assert.ok(restored.state.effects.some(entry => entry.environmental && entry.delay > 1));
});
