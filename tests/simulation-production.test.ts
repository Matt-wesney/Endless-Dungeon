import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { distance } from '../src/core/math';
import { findPath, hasLineOfSight, isWalkable } from '../src/core/navigation';
import { MEMORIES, RELIC_POWERS, SAVE_VERSION } from '../src/game/content';
import { GameEngine } from '../src/game/engine';
import { getInteraction } from '../src/game/interaction';
import { decodeSave } from '../src/game/save';
import { EMPTY_INPUT, type Enemy, type InputFrame, type Item, type RelicPowerId, type Vec2 } from '../src/game/types';
import { createWorld } from '../src/game/world';

const advance = (game: GameEngine, seconds: number, input: Partial<InputFrame> = {}): void => {
  for (let frame = 0; frame < Math.ceil(seconds * 60); frame++) game.tick(1 / 60, { ...EMPTY_INPUT, ...input });
};
function press(game: GameEngine, input: Partial<InputFrame>): void { advance(game, 1 / 60, input); advance(game, 1 / 60); }
function fresh(): GameEngine { const game = new GameEngine(84021); game.startNew(); game.drainEvents(); return game; }
function approachFixture(game: GameEngine, target: Vec2): void {
  const path = findPath(game.state.world, game.state.player, target, game.state.player.radius);
  assert.ok(path.length > 0); Object.assign(game.state.player, path.at(-1)!);
}
function enemyFixture(game: GameEngine, overrides: Partial<Enemy> = {}): Enemy {
  game.state.player.x = 0; game.state.player.z = 25; game.state.player.critChance = 0;
  const enemy = { ...game.state.enemies[0]!, x: 0, z: 22.5, hp: 1000, maxHp: 1000, speed: 0, cooldown: 100, ...overrides };
  game.state.enemies = [enemy]; return enemy;
}
function equipPower(game: GameEngine, power: RelicPowerId): Item {
  const item: Item = { id: `fixture-${power}`, name: power, slot: 'relic', rarity: 'legendary', level: 1, description: 'Controlled mechanical test relic', stats: { maxHp: 1 }, power };
  game.state.player.inventory.push(item); assert.equal(game.equipItem(item.id), true); game.state.player.critChance = 0;
  return item;
}

test('the expanded opening has a safe hearth, a paced approach, and a reachable optional reliquary', () => {
  const game = fresh();
  assert.equal(game.state.player.z, 43);
  assert.equal(game.state.world.regions.find(region => region.id === game.state.discovery.currentRegionId)?.name, 'The Last Hearth');
  assert.ok(game.state.world.rooms.length >= 11);
  assert.ok(game.state.enemies.every(enemy => distance(enemy.x, enemy.z, game.state.player.x, game.state.player.z) > 12));
  const before = game.state.player.hp;
  advance(game, 5);
  assert.equal(game.state.player.hp, before, 'the player can read arrival text without spawn aggression');
  const guardian = game.state.enemies.find(enemy => enemy.name === 'Sister Ilyra, the Unburied');
  assert.ok(guardian?.elite);
  const cache = game.state.world.interactables.find(object => object.kind === 'cache')!;
  assert.ok(findPath(game.state.world, game.state.world.spawn, cache).length > 0);
  assert.ok(game.state.world.regions.some(region => region.kind === 'treasure' && region.name === 'Ilyra’s Reliquary'));
});

test('all physical memories and caches have reachable interaction approaches with matching colliders', () => {
  for (let chapter = 0; chapter < 7; chapter++) for (const seed of [1, 84021]) {
    const world = createWorld(chapter, seed);
    assert.equal(world.interactables.filter(object => object.kind === 'memory').length, 2);
    assert.equal(world.interactables.filter(object => object.kind === 'cache').length, 1);
    for (const object of world.interactables) {
      const collider = world.obstacles.find(obstacle => obstacle.id === object.id)!;
      assert.equal(collider.kind, object.kind);
      assert.equal(collider.radius, object.kind === 'cache' ? 0.72 : 0.4);
      assert.equal(isWalkable(world, object.x, object.z), false, 'solid props cannot be walked through');
      const path = findPath(world, world.spawn, object);
      assert.ok(path.length > 0, `${chapter + 1}: ${object.id} needs an approach`);
      const arrival = path.at(-1)!;
      assert.ok(distance(arrival.x, arrival.z, object.x, object.z) < object.radius);
      let previous = world.spawn;
      for (const waypoint of path) { assert.ok(hasLineOfSight(world, previous, waypoint, 0.48)); previous = waypoint; }
    }
  }
});

test('a discovered memory persists through an actual death, checkpoint retry, and save/load', () => {
  const game = fresh();
  const memory = game.state.world.interactables.find(object => object.kind === 'memory')!;
  advance(game, 2, { moveTarget: memory });
  assert.equal(getInteraction(game.state)?.id, memory.id);
  press(game, { interact: true });
  assert.deepEqual(game.state.discovery.memoryIds, [memory.id]);
  assert.equal(memory.used, true);
  const memoryEvents = game.drainEvents().filter(event => event.type === 'memory');
  assert.equal(memoryEvents.length, 1);
  press(game, { interact: true });
  assert.equal(game.state.discovery.memoryIds.length, 1);

  const executioner = game.state.enemies.find(enemy => enemy.kind === 'brute')!;
  game.state.player.x = 0; game.state.player.z = 43; game.state.player.hp = 1; game.state.player.invulnerable = 0;
  executioner.x = 0; executioner.z = 41; executioner.damage = 1000; executioner.cooldown = 0;
  advance(game, 1.2);
  assert.equal(game.state.phase, 'dead');
  game.restartCheckpoint();
  assert.equal(game.state.phase, 'playing');
  assert.deepEqual(game.state.discovery.memoryIds, [memory.id]);
  assert.equal(game.state.world.interactables.find(object => object.id === memory.id)?.used, true);
  const restored = new GameEngine(1);
  assert.equal(restored.loadSave(game.serialize()), true);
  assert.deepEqual(restored.state.discovery.memoryIds, [memory.id]);
  assert.equal(restored.state.world.interactables.find(object => object.id === memory.id)?.used, true);
});

test('the named optional guardian gates a one-use cache with a real relic and persistent reward', () => {
  const game = fresh();
  const cache = game.state.world.interactables.find(object => object.kind === 'cache')!;
  assert.equal(cache.kind, 'cache');
  if (cache.kind !== 'cache') return;
  approachFixture(game, cache);
  assert.equal(getInteraction(game.state)?.canUse, false);
  assert.match(getInteraction(game.state)?.reason ?? '', /Defeat/);
  press(game, { interact: true });
  assert.equal(cache.used, false);

  game.state.player.x = cache.x; game.state.player.z = cache.z + 5;
  for (const enemy of game.state.enemies) if (enemy.encounterId && cache.guardEncounterIds.includes(enemy.encounterId)) {
    enemy.x = cache.x; enemy.z = cache.z + 3; enemy.hp = 1; enemy.cooldown = 100;
  }
  advance(game, 0.25, { attack: true, aimX: cache.x, aimZ: cache.z });
  approachFixture(game, cache);
  assert.equal(getInteraction(game.state)?.canUse, true);
  const goldBefore = game.state.player.gold;
  press(game, { interact: true });
  assert.equal(cache.used, true);
  assert.deepEqual(game.state.discovery.cacheIds, [cache.id]);
  assert.ok(game.state.player.gold >= goldBefore + cache.reward.gold);
  const rewards = game.state.player.inventory.filter(item => item.id.startsWith('cache-'));
  assert.equal(rewards.length, 1); assert.equal(rewards[0]!.power, 'nova-echo');
  assert.equal(game.state.player.equipment.relic?.id, rewards[0]!.id);
  press(game, { interact: true });
  assert.equal(game.state.player.inventory.filter(item => item.id.startsWith('cache-')).length, 1);
  const restored = new GameEngine(1);
  assert.equal(restored.loadSave(game.serialize()), true);
  assert.equal(restored.state.world.interactables.find(object => object.id === cache.id)?.used, true);
  assert.equal(restored.state.player.inventory.find(item => item.id === rewards[0]!.id)?.power, 'nova-echo');
});

test('a full pack leaves a cleared cache unopened and its reward available', () => {
  const game = fresh(); game.state.enemies = [];
  const cache = game.state.world.interactables.find(object => object.kind === 'cache')!;
  approachFixture(game, cache);
  while (game.state.player.inventory.length < 36) game.state.player.inventory.push({ ...game.state.player.inventory[0]!, id: `pack-${game.state.player.inventory.length}` });
  assert.equal(getInteraction(game.state)?.canUse, false);
  press(game, { interact: true });
  assert.equal(cache.used, false); assert.equal(game.state.discovery.cacheIds.length, 0);
  assert.equal(game.salvageItem('pack-35'), true);
  press(game, { interact: true });
  assert.equal(cache.used, true); assert.equal(game.state.player.inventory.length, 36);
});

test('nova echo is delayed, remains at the cast position, and spends no second resource cost', () => {
  const game = fresh(); const enemy = enemyFixture(game); equipPower(game, 'nova-echo');
  press(game, { nova: true });
  assert.equal(enemy.hp, 953);
  advance(game, 0.5);
  assert.equal(enemy.hp, 953);
  game.state.player.x = 4;
  advance(game, 0.25);
  assert.equal(enemy.hp, 930, 'the echo hits at the original position even after the player leaves');
  assert.ok(game.state.player.mana > 72);
  const procs = game.drainEvents().filter(event => event.type === 'relic' && event.kind === 'nova-echo');
  assert.equal(procs.length, 1);
  advance(game, 1);
  assert.equal(enemy.hp, 930, 'echoes cannot recursively trigger themselves');
});

test('the resonant lance redirects toward a distinct target and applies its stated damage reduction', () => {
  const game = fresh(); const first = enemyFixture(game); equipPower(game, 'lance-chain');
  const second = { ...first, id: 2, x: 3, z: 22.5 };
  game.state.enemies.push(second);
  press(game, { lance: true, aimX: 0, aimZ: 20 });
  assert.equal(game.state.projectiles[0]?.pierce, 4);
  advance(game, 0.5);
  assert.equal(first.hp, 954);
  assert.equal(second.hp, 966, 'a ricochet deals 75% of the original lance damage');
  assert.equal(game.drainEvents().filter(event => event.type === 'relic' && event.kind === 'lance-chain').length, 1);
});

test('ember trail creates bounded damaging ground patches along an actual dodge', () => {
  const game = fresh(); const enemy = enemyFixture(game, { x: 0, z: 43.7, hp: 200, maxHp: 200 });
  game.state.player.z = 43; equipPower(game, 'ember-trail');
  press(game, { dodge: true, moveX: 1, aimX: 10, aimZ: 43 });
  advance(game, 0.33);
  const patches = game.state.effects.filter(effect => effect.kind === 'hazard' && !effect.hostile);
  assert.equal(patches.length, 6);
  assert.ok(game.state.player.x > 4);
  assert.ok(enemy.hp < 200);
  assert.equal(game.state.player.hp, 140, 'friendly ember patches cannot damage the player');
  advance(game, 1.7);
  assert.equal(game.state.effects.filter(effect => effect.kind === 'hazard' && !effect.hostile).length, 0);
});

test('a wall-stopped ember dodge cannot leave trail patches after switching relics', () => {
  const game = fresh();
  const otherRelic = equipPower(game, 'nova-echo');
  equipPower(game, 'ember-trail');
  advance(game, 0.7, { moveZ: 1 });
  const beforeDodge = game.state.player.z;
  press(game, { dodge: true, moveZ: 1, aimX: 0, aimZ: 60 });
  advance(game, 0.33);
  const patches = game.state.effects.filter(effect => effect.kind === 'hazard' && !effect.hostile);
  assert.ok(patches.length > 0 && patches.length < 6, 'the wall must interrupt the trail before all six patches emit');
  assert.ok(game.state.player.z - beforeDodge < 3, 'the first dodge must actually stop at the courtyard wall');
  assert.equal(game.equipItem(otherRelic.id), true);
  assert.equal(game.state.player.equipment.relic?.power, 'nova-echo');
  advance(game, 2);
  assert.equal(game.state.player.cooldowns.dodge, 0);
  assert.equal(game.state.effects.filter(effect => effect.kind === 'hazard' && !effect.hostile).length, 0);
  const wallPosition = game.state.player.z;
  press(game, { dodge: true, moveZ: -1, aimX: 0, aimZ: 40 });
  advance(game, 0.33);
  assert.ok(wallPosition - game.state.player.z > 4, 'the second ordinary dodge must travel far enough to expose stale trail state');
  assert.equal(game.state.effects.filter(effect => effect.kind === 'hazard' && !effect.hostile).length, 0, 'a different equipped relic cannot emit leftover ember patches');
});

test('item protection is authoritative, persistent, and prevents salvage until explicitly unlocked', () => {
  const game = fresh();
  const first = equipPower(game, 'nova-echo'); equipPower(game, 'ember-trail');
  assert.equal(game.toggleItemLock(first.id), true);
  assert.equal(first.locked, true);
  assert.equal(game.salvageItem(first.id), false);
  const restored = new GameEngine(1); assert.equal(restored.loadSave(game.serialize()), true);
  assert.equal(restored.state.player.inventory.find(item => item.id === first.id)?.locked, true);
  assert.equal(restored.salvageItem(first.id), false);
  assert.equal(restored.toggleItemLock(first.id), true);
  assert.equal(restored.salvageItem(first.id), true);
});

test('real version 1 journeys migrate to version 3 without losing progression or item identities', () => {
  for (const name of ['save-v1-start.json', 'save-v1-progress.json']) {
    const serialized = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
    const legacy = JSON.parse(serialized);
    assert.equal(legacy.version, 1);
    const game = new GameEngine(0);
    assert.equal(game.loadSave(serialized), true);
    assert.equal(game.state.chapter, legacy.chapter);
    assert.equal(game.state.seed, legacy.seed);
    assert.equal(game.state.player.level, legacy.player.level);
    assert.equal(game.state.player.gold, legacy.player.gold);
    assert.deepEqual(game.state.player.talents, legacy.player.talents);
    assert.deepEqual(game.state.player.inventory.map(item => item.id), legacy.player.inventory.map((item: Item) => item.id));
    assert.deepEqual(game.state.stats, legacy.stats);
    assert.equal(game.state.discovery.memoryIds.length, 0, 'migration does not invent discovered lore');
    for (const enemy of legacy.enemies) assert.ok(game.state.enemies.some(current => current.id === enemy.id));
    if (legacy.chapter === 0) assert.deepEqual(game.state.checkpoint, { x: 0, z: 43 });
    const updated = game.serialize(); assert.equal(JSON.parse(updated).version, SAVE_VERSION);
    assert.ok(decodeSave(updated));
    const reloaded = new GameEngine(0); assert.equal(reloaded.loadSave(updated), true);
    assert.deepEqual(reloaded.state.enemies.map(enemy => enemy.id), game.state.enemies.map(enemy => enemy.id), 'new optional guardians are introduced once');
  }
});

test('current version rejects unknown powers, invalid locks, impossible discovery IDs, and forged migration flags', () => {
  const game = fresh(); equipPower(game, 'nova-echo');
  const valid = JSON.parse(game.serialize());
  const corruptions: ((value: any) => void)[] = [
    value => { value.player.inventory[1].power = 'invented-power'; },
    value => { value.player.inventory[0].power = RELIC_POWERS[0]!.id; },
    value => { value.player.inventory[1].locked = 'true'; },
    value => { value.discovery.memoryIds = [MEMORIES[2]!.id]; },
    value => { value.discovery.cacheIds = ['c99-cache-reliquary']; },
    value => { value.discovery.visitedRegionIds.push(value.discovery.visitedRegionIds[0]); },
    value => { value.discovery.currentRegionId = 'unknown-region'; },
    value => { value.migratedFrom = 1; },
    value => { value.enemies[0].encounterId = 'not-an-encounter'; },
  ];
  const unchanged = game.state;
  for (const corrupt of corruptions) {
    const value = structuredClone(valid); corrupt(value);
    assert.equal(game.loadSave(JSON.stringify(value)), false);
    assert.equal(game.state, unchanged);
  }
});

test('Bellkeeper sweeps respect their locked arcs and bell rings preserve their inner safe space', () => {
  const game = fresh(); game.state.enemies = [];
  for (const shrine of game.state.world.shrines) { game.state.player.x = shrine.x; game.state.player.z = shrine.z + 1; press(game, { interact: true }); }
  const boss = game.state.enemies.find(enemy => enemy.boss)!; assert.ok(boss);
  game.state.player.x = boss.x; game.state.player.z = boss.z + 3; game.state.player.invulnerable = 0;
  boss.cooldown = 0; boss.pattern = 1; game.state.effects = [];
  advance(game, 0.1);
  assert.equal(game.state.effects.filter(effect => effect.hostile && effect.arc < Math.PI * 2).length, 2);
  game.state.player.x = boss.x + 3; game.state.player.z = boss.z;
  const health = game.state.player.hp;
  advance(game, 1.6);
  assert.equal(game.state.player.hp, health, 'crossing the flank evades both locked sweeps');
  boss.cooldown = 0; boss.windup = 0; boss.attackTimer = 0; boss.pattern = 0; game.state.effects = [];
  game.state.player.x = boss.x; game.state.player.z = boss.z + 1.5;
  advance(game, 2);
  assert.equal(game.state.player.hp, health, 'the inner space is safe from both outward bell rings');
  assert.ok(game.drainEvents().some(event => event.type === 'cast' && event.kind === 'bell-toll'));
});
