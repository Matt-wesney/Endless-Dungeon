import assert from 'node:assert/strict';
import test from 'node:test';
import { inCombatFootprint } from '../src/game/combat-footprint';
import { isWalkable } from '../src/core/navigation';
import { GameEngine } from '../src/game/engine';
import { isLateKeeperChapter, lateKeeperPhase, lateKeeperStatus, planLateKeeper } from '../src/game/late-keeper-patterns';
import { EMPTY_INPUT, type Enemy, type GameState, type Vec2 } from '../src/game/types';
import { createWorld } from '../src/game/world';

const advance = (game: GameEngine, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * 60); i++) game.tick(1 / 60, { ...EMPTY_INPUT });
};
function encounter(chapter: number): { game: GameEngine; boss: Enemy; state: GameState; spare: Enemy } {
  const game = new GameEngine(71931);
  game.startNew();
  // Controlled fixture jumps through chapter boundaries, then binds real wards.
  for (let c = 0; c < chapter; c++) {
    game.state.phase = 'chapter-complete'; game.state.objective.bossDefeated = true;
    assert.equal(game.advanceChapter(), true);
  }
  const state = game.state;
  const spare = state.enemies[0]!;
  assert.ok(spare && !spare.boss);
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
  return { game, boss, state, spare };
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

test('Hollow King crosses both thresholds under a real Nova without skipping a surviving phase', () => {
  const { game, boss, state, spare } = encounter(6);
  assert.equal(lateKeeperPhase(6, 0.651), 1);
  assert.equal(lateKeeperPhase(6, 0.65), 2);
  assert.equal(lateKeeperPhase(6, 0.30), 3);
  // A genuine unrelated enemy and its live hazards must survive the phase transition.
  spare.cooldown = 100;
  state.enemies.push(spare);
  const unrelated = { id: 900001, kind: 'telegraph' as const, x: spare.x, z: spare.z, radius: 1, innerRadius: 0,
    angle: 0, arc: Math.PI * 2, duration: 30, remaining: 30, delay: 20, hostile: true, damage: 1,
    color: 0xffddcc, sourceId: spare.id, pulse: 0, interval: 0, triggered: false };
  state.effects.push(unrelated);
  state.projectiles.push({ id: 900002, kind: 'star', x: spare.x, z: spare.z, vx: 0, vz: 0,
    radius: 0.12, life: 30, damage: 1, hostile: true, sourceId: spare.id, pierce: 1, hitIds: [], color: 0xffddcc });
  state.player.invulnerable = 25; // Controlled health safety, not a balance claim.
  advance(game, 0.05);
  assert.equal(boss.intent, 'Crown’s Edict');
  assert.ok(boss.windup > 0);
  // Controlled burst strength; actual Nova and damage path, no mutation of boss timers or HP.
  state.player.damage = boss.maxHp * 0.43; state.player.critChance = 0;
  game.tick(1 / 60, { ...EMPTY_INPUT, nova: true, aimX: boss.x, aimZ: boss.z });
  assert.ok(boss.hp > 0 && boss.hp < boss.maxHp * 0.30);
  assert.equal(boss.phase, 1, 'a committed tell is not cut off');
  const waitForPhase = (phase: number): void => {
    for (let i = 0; i < 360 && boss.phase < phase; i++) advance(game, 1 / 60);
    assert.equal(boss.phase, phase);
  };
  waitForPhase(2);
  assert.equal(boss.pattern, 0); assert.equal(boss.intent, undefined);
  assert.equal(lateKeeperStatus(boss), 'Phase II · Seal breaking');
  assert.ok(state.effects.every(effect => !effect.hostile || effect.sourceId !== boss.id));
  assert.ok(state.effects.some(effect => effect.id === unrelated.id));
  assert.ok(state.projectiles.some(projectile => projectile.id === 900002));
  assert.ok(boss.cooldown > 1.75);
  const position = { x: boss.x, z: boss.z };
  advance(game, 1.5);
  assert.deepEqual({ x: boss.x, z: boss.z }, position);
  assert.equal(boss.phase, 2); assert.equal(boss.pattern, 0);
  advance(game, 0.5);
  assert.equal(boss.phase, 2);
  assert.equal(boss.intent, 'Crown’s Edict');
  assert.equal(boss.pattern, 1);
  assert.ok(boss.windup > 0);
  waitForPhase(3);
  assert.equal(lateKeeperStatus(boss), 'Phase III · Seal breaking');
  assert.equal(boss.pattern, 0);
  advance(game, 1.9);
  assert.equal(boss.intent, 'Crown’s Edict');
  assert.equal(state.effects.filter(effect => effect.hostile && effect.sourceId === boss.id && effect.damage > 0).length, 3);
  const serialized = game.serialize();
  const restored = new GameEngine(5);
  assert.equal(restored.loadSave(serialized), true);
  const restoredBoss = restored.state.enemies.find(enemy => enemy.boss)!;
  assert.equal(restoredBoss.phase, 1); assert.equal(restoredBoss.intent, undefined);
  assert.deepEqual(restored.state.effects, []);
});

test('late keeper status distinguishes pursuit, actual recovery, waiting, intent and transition', () => {
  const { game, boss, state } = encounter(6);
  // The newly awakened keeper has already taken a real movement step after
  // ward activation. A restored keeper, by contrast, starts idle at his spawn.
  assert.equal(lateKeeperStatus(boss), 'Phase I · Pursuing');
  const restored = new GameEngine(1);
  assert.equal(restored.loadSave(game.serialize()), true);
  const waitingBoss = restored.state.enemies.find(enemy => enemy.boss)!;
  assert.equal(lateKeeperStatus(waitingBoss), 'Phase I · Awaiting challenger');
  advance(game, 0.05);
  assert.equal(lateKeeperStatus(boss), 'Phase I · Crown’s Edict');
  state.player.invulnerable = 20;
  advance(game, 2.4);
  assert.equal(lateKeeperStatus(boss), 'Phase I · Recovery');
  // Move outside the arena, and let the real remaining cooldown expire.
  Object.assign(state.player, state.world.spawn);
  advance(game, 2.0);
  assert.ok(boss.cooldown <= 0);
  assert.ok(!lateKeeperStatus(boss).includes('Recovery'));
  assert.match(lateKeeperStatus(boss), /Pursuing|Awaiting challenger/);
});

test('Ossuary witnesses cannot be farmed for rewards, including after checkpoint restore', () => {
  const { game, boss, state } = encounter(3);
  state.player.invulnerable = 20;
  advance(game, 1.3);
  const witnesses = state.enemies.filter(enemy => enemy.name === 'Ossuary Witness');
  assert.equal(witnesses.length, 2);
  const restored = new GameEngine(1);
  assert.equal(restored.loadSave(game.serialize()), true);
  for (const targetGame of [game, restored]) {
    const current = targetGame.state;
    const keeper = current.enemies.find(enemy => enemy.boss)!;
    const summoned = current.enemies.filter(enemy => enemy.name === 'Ossuary Witness');
    assert.equal(summoned.length, 2);
    const player = current.player;
    // Place the player in Nova range and lower fixture HP; use real Nova to kill.
    Object.assign(player, { x: keeper.x, z: keeper.z, mana: player.maxMana, hp: 40, invulnerable: 20 });
    player.talents.mercy = 1;
    for (const witness of summoned) witness.hp = 1;
    const before = { xp: player.xp, gold: player.gold, level: player.level, hp: player.hp,
      kills: current.stats.kills, items: player.inventory.length, loot: current.loot.length };
    targetGame.tick(1 / 60, { ...EMPTY_INPUT, nova: true, aimX: keeper.x, aimZ: keeper.z });
    assert.ok(current.enemies.every(enemy => enemy.name !== 'Ossuary Witness'));
    assert.deepEqual({ xp: player.xp, gold: player.gold, level: player.level, hp: player.hp,
      kills: current.stats.kills, items: player.inventory.length, loot: current.loot.length }, before);
    assert.ok(keeper.hp > 0);
  }
  assert.ok(boss.hp > 0);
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
