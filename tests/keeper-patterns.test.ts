import assert from 'node:assert/strict';
import test from 'node:test';
import { GameEngine } from '../src/game/engine';
import { keeperPatternName, planKeeperPattern } from '../src/game/keeper-patterns';
import { EMPTY_INPUT, type Enemy, type InputFrame } from '../src/game/types';
import { createWorld } from '../src/game/world';

function advance(game: GameEngine, seconds: number, input: Partial<InputFrame> = {}): void {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) game.tick(1 / 60, { ...EMPTY_INPUT, ...input });
}
function fixture(chapter: 1 | 2, pattern: number): { game: GameEngine; boss: Enemy } {
  const game = new GameEngine(84021); game.startNew();
  for (let i = 0; i < chapter; i++) {
    game.state.phase = 'chapter-complete'; game.state.objective.bossDefeated = true;
    assert.equal(game.advanceChapter(), true);
  }
  game.state.enemies = [];
  for (const shrine of game.state.world.shrines) {
    Object.assign(game.state.player, { x: shrine.x, z: shrine.z });
    advance(game, 1 / 60, { interact: true }); advance(game, 1 / 60);
  }
  const boss = game.state.enemies.find(enemy => enemy.boss)!; assert.ok(boss);
  Object.assign(game.state.player, { x: boss.x, z: boss.z + 1.5, invulnerable: 0 });
  Object.assign(boss, { cooldown: 0, windup: 0, attackTimer: 0, pattern, speed: 0 });
  game.state.effects = []; game.drainEvents();
  return { game, boss };
}

test('all six keeper patterns are bounded, named, deterministic and have actual recovery', () => {
  for (const chapter of [1, 2] as const) {
    const world = createWorld(chapter, 84021);
    const names = new Set<string>();
    for (let pattern = 0; pattern < 3; pattern++) for (const phaseTwo of [false, true]) {
      const player = { x: 0, z: world.bossSpawn.z + 3 };
      const plan = planKeeperPattern(world, chapter, pattern, phaseTwo, world.bossSpawn, player, 0);
      names.add(plan.name);
      assert.equal(keeperPatternName(chapter, pattern + 3), plan.name);
      assert.deepEqual(plan, planKeeperPattern(world, chapter, pattern, phaseTwo, world.bossSpawn, player, 0));
      assert.ok(plan.strikes.length >= 1 && plan.strikes.length <= 4);
      assert.ok(plan.cooldown - plan.windup >= 1.4);
      for (const strike of plan.strikes) {
        assert.ok(strike.delay >= 0.9 && strike.delay <= plan.windup);
        if (strike.kind === 'area') {
          assert.ok(strike.innerRadius >= 0 && strike.innerRadius < strike.radius);
          assert.ok(strike.damageScale > 0 && strike.damageScale <= 1.5);
          assert.ok(strike.arc > 0 && strike.arc <= Math.PI * 2);
        } else assert.ok(strike.count >= 5 && strike.count <= 7);
      }
      const frozen = structuredClone(plan);
      player.x += 5; player.z += 5;
      assert.deepEqual(plan, frozen, 'warning positions must not reference mutable player coordinates');
    }
    assert.equal(names.size, 3);
  }
  assert.equal(keeperPatternName(0, 0), undefined);
  assert.equal(keeperPatternName(1, -1), undefined);
});

test('phase two changes the actual volley, pool arrangement and rotated vent array', () => {
  const world = createWorld(1, 1), player = { x: 0, z: -25 };
  const make = (index: number, phaseTwo: boolean) => planKeeperPattern(world, 1, index, phaseTwo, world.bossSpawn, player, 0);
  assert.equal(make(0, false).strikes.length, 2);
  assert.equal(make(0, true).strikes.length, 3);
  assert.ok(make(1, false).strikes.some(strike => strike.kind === 'fan' && strike.count === 5));
  assert.ok(make(1, true).strikes.some(strike => strike.kind === 'fan' && strike.count === 7));
  assert.equal(make(2, false).strikes.length, 1);
  assert.equal(make(2, true).strikes.length, 2);
  const furnace = createWorld(2, 1);
  const first = planKeeperPattern(furnace, 2, 0, false, furnace.bossSpawn, player, 0);
  const second = planKeeperPattern(furnace, 2, 0, true, furnace.bossSpawn, player, 0);
  assert.equal(first.strikes.length, 4); assert.equal(second.strikes.length, 4);
  assert.notDeepEqual(first.strikes, second.strikes);
});

test('the Archivist announces a real annulus that leaves its inner refuge safe', () => {
  const { game, boss } = fixture(1, 2); const health = game.state.player.hp;
  advance(game, 0.1);
  const ring = game.state.effects.find(effect => effect.sourceId === boss.id && effect.damage > 0)!;
  assert.ok(ring); assert.equal(ring.innerRadius, 2.55); assert.equal(ring.radius, 6.1);
  assert.ok(game.drainEvents().some(event => event.kind === 'archive-keeper' && event.text === 'Receding Tide'));
  advance(game, 1.6); assert.equal(game.state.player.hp, health);
});

test('the Saint commits both sweeps; either lateral flank remains safe', () => {
  const { game, boss } = fixture(2, 2); const health = game.state.player.hp;
  advance(game, 0.1);
  const sweeps = game.state.effects.filter(effect => effect.sourceId === boss.id && effect.damage > 0);
  assert.equal(sweeps.length, 2); assert.ok(sweeps.every(effect => effect.arc < Math.PI));
  Object.assign(game.state.player, { x: boss.x + 3, z: boss.z });
  advance(game, 2.1); assert.equal(game.state.player.hp, health);
});

test('strong stagger cancels an untriggered keeper ground strike without a delayed hit', () => {
  const { game, boss } = fixture(2, 1); const health = game.state.player.hp;
  advance(game, 0.1);
  assert.ok(game.state.effects.some(effect => effect.sourceId === boss.id && effect.damage > 0));
  boss.stun = 0.8;
  advance(game, 0.1);
  assert.ok(!game.state.effects.some(effect => effect.sourceId === boss.id && effect.damage > 0));
  advance(game, 1.65); assert.equal(game.state.player.hp, health);
});
