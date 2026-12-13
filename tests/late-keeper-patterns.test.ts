import assert from 'node:assert/strict';
import test from 'node:test';
import { inCombatFootprint } from '../src/game/combat-footprint';
import { isWalkable } from '../src/core/navigation';
import { GameEngine } from '../src/game/engine';
import { isLateKeeperChapter, lateKeeperPhase, planLateKeeper } from '../src/game/late-keeper-patterns';
import { EMPTY_INPUT, type Enemy, type GameState, type Vec2 } from '../src/game/types';
import { createWorld } from '../src/game/world';

const advance = (game: GameEngine, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 60); i++) game.tick(1 / 60, { ...EMPTY_INPUT });
};
function encounter(chapter: number): { game: GameEngine; boss: Enemy; state: GameState } {
  const game = new GameEngine(71931);
  game.startNew();
  // Controlled fixture jumps through chapter boundaries, then binds real wards.
  for (let c = 0; c < chapter; c++) {
    game.state.phase = 'chapter-complete'; game.state.objective.bossDefeated = true;
    assert.equal(game.advanceChapter(), true);
  }
  const state = game.state;
  state.enemies = [];
  for (const shrine of state.world.shrines) {
    state.player.x = shrine.x; state.player.z = shrine.z + 1;
    game.tick(1 / 60, { ...EMPTY_INPUT, interact: true });
    game.tick(1 / 60, { ...EMPTY_INPUT });
  }
  const boss = state.enemies.find(enemy => enemy.boss)!;
  assert.ok(boss, 'all three real wards must awaken their keeper');
  Object.assign(state.player, { x: boss.x, z: boss.z + 3, invulnerable: 0 });
  boss.cooldown = 0; state.effects = []; game.drainEvents();
  return { game, boss, state };
}

test('all twelve late keeper patterns are deterministic, bounded, committed and have a recovery interval', () => {
  for (const chapter of [3, 4, 5, 6]) {
    assert.ok(isLateKeeperChapter(chapter));
    for (const seed of [0, 71931, 24601, 4294967295]) {
      const world = createWorld(chapter, seed);
      const boss = { ...world.bossSpawn, radius: 1.1 };
      const player = { x: boss.x, z: boss.z + 3 };
      const names = new Set<string>();
      for (const phase of chapter === 6 ? [1, 2, 3] : [1, 2]) for (let index = 0; index < 3; index++) {
        const plan = planLateKeeper(world, chapter, index, phase, boss, player, 0, 2);
        names.add(plan.name);
        assert.deepEqual(plan, planLateKeeper(world, chapter, index, phase, boss, player, 0, 2));
        assert.ok(plan.actions.length >= 1 && plan.actions.length <= 5);
        assert.ok(plan.windup >= 1 && plan.cooldown >= plan.windup + 1.25);
        for (const action of plan.actions) {
          assert.ok(action.delay >= 1 && action.delay <= 2.5);
          if (action.kind === 'area' || action.kind === 'summon') assert.ok(isWalkable(world, action.point.x, action.point.z, action.kind === 'summon' ? 0.43 : 0.12));
          if (action.kind === 'area') assert.ok(action.innerRadius < action.radius && action.damageScale > 0 && action.damageScale <= 1.1);
          if (action.kind === 'fan') assert.ok(action.count <= 11 && action.count >= 3);
        }
      }
      assert.ok(names.size >= 3);
    }
  }
});

test('the Regent schedules witnesses only once per phase, respects restored living count, and announces exact floor sites', () => {
  const { game, boss, state } = encounter(3);
  advance(game, 0.05);
  assert.equal(boss.intent, 'Court of Witnesses');
  const sites = state.effects.filter(effect => effect.hostile && effect.radius === 1.1 && effect.damage === 0).map(({ x, z }) => ({ x, z }));
  assert.equal(sites.length, 2);
  advance(game, 1.05);
  assert.equal(state.enemies.length, 1);
  advance(game, 0.2);
  const witnesses = state.enemies.filter(enemy => enemy.kind === 'acolyte');
  assert.equal(witnesses.length, 2);
  for (const witness of witnesses) assert.ok(sites.some(site => site.x === witness.spawnX && site.z === witness.spawnZ));
  const world = state.world;
  const full = planLateKeeper(world, 3, 0, 2, boss, state.player, 0, 0);
  assert.equal(full.actions.filter(action => action.kind === 'summon').length, 0);
  assert.equal(planLateKeeper(world, 3, 3, 1, boss, state.player, 0, 2).actions.filter(action => action.kind === 'summon').length, 0);
});

test('Regent sectors commit to their initial direction, pause and hit only after the warning', () => {
  const { game, boss, state } = encounter(3);
  boss.pattern = 1;
  advance(game, 0.05);
  const first = state.effects.find(effect => effect.hostile && effect.damage > 0)!;
  assert.ok(first && first.delay > 0.95);
  assert.equal(boss.intent, 'Silver Judgment');
  assert.ok(inCombatFootprint(state.world, first, state.player, state.player.radius));
  const hp = state.player.hp, time = state.time;
  game.pause(); advance(game, 2); assert.equal(state.time, time); assert.equal(state.player.hp, hp);
  game.resume(); advance(game, 0.85); assert.equal(state.player.hp, hp);
  advance(game, 0.25); assert.ok(state.player.hp < hp);
  assert.equal(first.angle, 0);
});

test('rootfall locks ground coordinates and corridor preserves a traversable center', () => {
  const { game, boss, state } = encounter(4);
  boss.phase = 2; boss.hp = boss.maxHp * 0.4;
  const initial = { x: state.player.x, z: state.player.z };
  advance(game, 0.05);
  const marked = state.effects.filter(effect => effect.hostile && effect.damage > 0);
  assert.equal(marked.length, 3);
  state.player.x += 1;
  advance(game, 0.2);
  assert.deepEqual({ x: marked[0]!.x, z: marked[0]!.z }, initial);
  const plan = planLateKeeper(state.world, 4, 1, 1, boss, initial, 0, 2);
  const pools = plan.actions.filter(action => action.kind === 'area');
  assert.equal(pools.length, 2);
  for (const pool of pools) assert.ok(Math.hypot(pool.point.x - initial.x, pool.point.z - initial.z) > pool.radius + state.player.radius);
});

test('Starfall warning covers its straight charge, and an obstructed route uses the fallback', () => {
  const { game, boss, state } = encounter(5);
  boss.pattern = 1;
  const start = { x: boss.x, z: boss.z };
  const plan = planLateKeeper(state.world, 5, 1, 1, boss, state.player, 0, 2);
  const charge = plan.actions.find(action => action.kind === 'charge');
  assert.ok(charge);
  for (let z = 0; z <= 5.5; z += 0.1) for (const x of [-1.76, 0, 1.76]) {
    assert.ok(charge.warnings.some(point => Math.hypot(point.x - start.x - x, point.z - start.z - z) <= charge.warningRadius));
  }
  advance(game, 0.05);
  assert.equal(boss.intent, 'Starfall Passage');
  assert.equal(state.effects.filter(effect => effect.hostile && effect.damage === 0).length, 4);
  advance(game, 0.95);
  assert.deepEqual({ x: boss.x, z: boss.z }, start);
  advance(game, 0.55);
  assert.ok(boss.z > start.z + 3 && Math.abs(boss.x - start.x) < 1e-6);
  state.world.obstacles.push({ id: 'fixture-block', kind: 'pillar', x: start.x, z: start.z + 2.5, radius: 0.7 });
  const blocked = planLateKeeper(state.world, 5, 1, 1, { ...start, radius: boss.radius }, state.player, 0, 2);
  assert.equal(blocked.name, 'Broken Meridian');
  assert.equal(blocked.actions[0]!.kind, 'fan');
});

test('Hollow King thresholds clear old threats and reset intent; final phase has a third committed warning', () => {
  const { game, boss, state } = encounter(6);
  assert.equal(lateKeeperPhase(6, 0.651), 1);
  assert.equal(lateKeeperPhase(6, 0.65), 2);
  assert.equal(lateKeeperPhase(6, 0.30), 3);
  advance(game, 0.05);
  assert.ok(state.effects.some(effect => effect.hostile));
  boss.hp = boss.maxHp * 0.64; boss.windup = 0; boss.attackTimer = 0;
  advance(game, 0.05);
  assert.equal(boss.phase, 2);
  assert.equal(boss.pattern, 0); assert.equal(boss.intent, undefined);
  assert.ok(state.effects.every(effect => !effect.hostile));
  assert.ok(boss.cooldown > 1.6);
  boss.hp = boss.maxHp * 0.29;
  advance(game, 0.05);
  assert.equal(boss.phase, 3);
  boss.cooldown = 0;
  advance(game, 0.05);
  assert.equal(boss.intent, 'Crown’s Edict');
  assert.equal(state.effects.filter(effect => effect.hostile && effect.damage > 0).length, 3);
  const serialized = game.serialize();
  const restored = new GameEngine(5);
  assert.equal(restored.loadSave(serialized), true);
  const restoredBoss = restored.state.enemies.find(enemy => enemy.boss)!;
  assert.equal(restoredBoss.phase, 1); assert.equal(restoredBoss.intent, undefined);
  assert.deepEqual(restored.state.effects, []);
});

test('late keeper cannot cast through distant rooms and death clears committed actions', () => {
  const { game, boss, state } = encounter(6);
  Object.assign(state.player, state.world.spawn);
  advance(game, 0.05);
  assert.equal(boss.pattern, 0);
  assert.ok(state.effects.every(effect => !effect.hostile));
  Object.assign(state.player, { x: boss.x, z: boss.z + 3 });
  boss.hp = 1; boss.phase = 3; boss.cooldown = 0; boss.windup = 0;
  advance(game, 0.05);
  assert.ok(state.effects.some(effect => effect.hostile));
  // Use the ordinary Cleave action (facing and range, no direct damage API).
  const point: Vec2 = { x: boss.x, z: boss.z + 1.4 };
  Object.assign(state.player, point);
  game.tick(1 / 60, { ...EMPTY_INPUT, aimX: boss.x, aimZ: boss.z, attack: true });
  advance(game, 0.25);
  assert.equal(state.objective.bossDefeated, true);
  assert.equal(state.world.exit.active, true);
  assert.ok(state.effects.every(effect => !effect.hostile));
  advance(game, 3);
  assert.ok(state.projectiles.every(projectile => !projectile.hostile));
});
