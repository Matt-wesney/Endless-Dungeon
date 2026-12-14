import assert from 'node:assert/strict';
import test from 'node:test';
import { Random, distance } from '../src/core/math';
import { findPath, hasLineOfSight, isWalkable, moveWithCollision } from '../src/core/navigation';
import { GameEngine } from '../src/game/engine';
import { CHAPTERS, MAX_GROUND_ITEMS, MAX_LOOT_DROPS, TALENTS } from '../src/game/content';
import { deriveStats, rollItem } from '../src/game/progression';
import { LEGENDARY_WEAPONS } from '../src/game/legendary-weapons';
import { decodeSave } from '../src/game/save';
import { EMPTY_INPUT, type Enemy, type InputFrame } from '../src/game/types';
import { createWorld } from '../src/game/world';

function advance(game: GameEngine, seconds: number, input: Partial<InputFrame> = {}): void {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) game.tick(1 / 60, { ...EMPTY_INPUT, ...input });
}
function press(game: GameEngine, input: Partial<InputFrame>): void {
  game.tick(1 / 60, { ...EMPTY_INPUT, ...input });
  game.tick(1 / 60, { ...EMPTY_INPUT });
}
function fresh(seed = 12345): GameEngine {
  const game = new GameEngine(seed); game.startNew(); game.drainEvents(); return game;
}
function oneEnemy(game: GameEngine, overrides: Partial<Enemy> = {}): Enemy {
  // Combat fixtures use the established narthex; the authored arrival now starts farther south.
  game.state.player.x = 0; game.state.player.z = 25;
  const base = game.state.enemies[0]!;
  const enemy = { ...base, x: 0, z: 23.4, spawnX: 0, spawnZ: 23.4, hp: 100, maxHp: 100, cooldown: 100, ...overrides };
  game.state.enemies = [enemy];
  game.state.player.critChance = 0;
  return enemy;
}

test('seeded random streams reproduce and can resume exactly', () => {
  const a = new Random(89); const b = new Random(89);
  for (let i = 0; i < 500; i++) assert.equal(a.next(), b.next());
  const resumed = new Random(a.state);
  for (let i = 0; i < 100; i++) assert.equal(a.next(), resumed.next());
});

test('every chapter has reachable wards, boss arena, and exit across representative seeds', () => {
  for (const chapter of CHAPTERS) for (const seed of [1, 90210, 0xffffffff]) {
    const world = createWorld(chapter.id, seed);
    for (const goal of [...world.shrines, world.bossSpawn, world.exit]) {
      const path = findPath(world, world.spawn, goal);
      assert.ok(path.length > 0, `${chapter.title}: objective ${goal.x},${goal.z} must be reachable`);
      let previous = world.spawn;
      for (const waypoint of path) {
        assert.ok(isWalkable(world, waypoint.x, waypoint.z));
        assert.ok(hasLineOfSight(world, previous, waypoint, 0.48), 'smoothed paths cannot cut corners');
        previous = waypoint;
      }
      assert.ok(distance(previous.x, previous.z, goal.x, goal.z) < 0.01);
    }
  }
});

test('swept movement cannot tunnel through walls or a rendered pillar', () => {
  const world = createWorld(0, 1);
  const edge = moveWithCollision(world, world.spawn, 100, 0);
  assert.ok(isWalkable(world, edge.x, edge.z));
  assert.ok(edge.x < 10, 'the expanded arrival courtyard still has a solid outer edge');
  const pillar = world.obstacles.find(obstacle => isWalkable(world, obstacle.x - 3, obstacle.z))!;
  assert.ok(pillar);
  const stop = moveWithCollision(world, { x: pillar.x - 3, z: pillar.z }, 6, 0);
  assert.ok(stop.x < pillar.x - pillar.radius, 'a high-speed sweep must stop before the pillar');
  assert.ok(isWalkable(world, stop.x, stop.z));
});

test('click paths route around the Drowned Archive’s open central gap', () => {
  const game = fresh();
  game.state.world = createWorld(1, 12345);
  game.state.chapter = 1; game.state.enemies = [];
  Object.assign(game.state.player, game.state.world.spawn);
  const target = game.state.world.exit;
  advance(game, 28, { moveTarget: target });
  assert.ok(distance(game.state.player.x, game.state.player.z, target.x, target.z) < 0.35);
  assert.ok(isWalkable(game.state.world, game.state.player.x, game.state.player.z));
});

test('the movement controller follows objective routes through narrow corners in all seven layouts', () => {
  for (const chapter of CHAPTERS) {
    const game = fresh(84021);
    game.state.world = createWorld(chapter.id, 84021); game.state.chapter = chapter.id;
    game.state.enemies = [];
    Object.assign(game.state.player, game.state.world.spawn);
    for (const target of [...game.state.world.shrines, game.state.world.exit]) {
      let frames = 0;
      while (distance(game.state.player.x, game.state.player.z, target.x, target.z) > 0.3 && frames++ < 30 * 60) {
        game.tick(1 / 60, { ...EMPTY_INPUT, moveTarget: target });
      }
      assert.ok(frames < 30 * 60, `${chapter.title}: controller must reach ${target.x},${target.z}`);
      assert.ok(isWalkable(game.state.world, game.state.player.x, game.state.player.z));
    }
  }
});

test('fixed-step movement and combat are independent of render frame rate', () => {
  const a = fresh(144); const b = fresh(144);
  const input: InputFrame = { ...EMPTY_INPUT, moveZ: -1, aimX: 0, aimZ: -20, attack: true };
  for (let i = 0; i < 180; i++) a.tick(1 / 60, input);
  for (let i = 0; i < 90; i++) b.tick(1 / 30, input);
  assert.deepEqual(a.state, b.state);
});

test('paused simulation cannot advance damage, resources, cooldowns, or time; long frames are bounded', () => {
  const game = fresh(); press(game, { lance: true }); game.pause();
  const before = structuredClone(game.state);
  game.tick(500, { ...EMPTY_INPUT, attack: true, moveZ: -1 });
  assert.deepEqual(game.state, before);
  game.resume(); const time = game.state.time;
  game.tick(500, { ...EMPTY_INPUT });
  assert.ok(game.state.time - time <= 0.101);
});

test('cleave has anticipation, facing, range, and enforced recovery', () => {
  const game = fresh(); const enemy = oneEnemy(game);
  game.tick(1 / 60, { ...EMPTY_INPUT, attack: true, aimZ: 20 });
  assert.equal(enemy.hp, 100, 'contact is delayed until the active frame');
  advance(game, 0.15, { aimZ: 20 });
  assert.equal(enemy.hp, 74);
  advance(game, 0.2, { attack: true, aimZ: 20 });
  assert.equal(enemy.hp, 74, 'holding attack cannot bypass recovery');
  enemy.x = 0; enemy.z = 27;
  advance(game, 0.7, { attack: true, aimZ: 20 });
  assert.equal(enemy.hp, 74, 'enemies behind the player are outside the cleave arc');
  enemy.z = 20;
  advance(game, 0.7, { attack: true, aimZ: 20 });
  assert.equal(enemy.hp, 74, 'enemies outside range are not hit');
});

test('lance spends ember once per cooldown, pierces distinct enemies, and cannot hit one enemy repeatedly', () => {
  const game = fresh(); const enemy = oneEnemy(game, { hp: 300, maxHp: 300 });
  press(game, { lance: true, aimX: 0, aimZ: 20 });
  advance(game, 0.45, { lance: true, aimX: 0, aimZ: 20 });
  assert.equal(enemy.hp, 254);
  assert.ok(game.state.player.mana > 85 && game.state.player.mana < 90);
  assert.ok(game.state.player.cooldowns.lance > 0.4);
  game.state.player.mana = 0;
  advance(game, 0.6, { lance: true, aimZ: 20 });
  assert.equal(enemy.hp, 254, 'insufficient resources prevent a second cast');
});

test('nova deals actual area damage and staggers ordinary enemies', () => {
  const game = fresh(); const enemy = oneEnemy(game, { x: 3, z: 25 });
  press(game, { nova: true });
  assert.equal(enemy.hp, 53);
  assert.ok(enemy.stun > 0.7);
  assert.ok(game.state.effects.some(effect => effect.kind === 'nova' && effect.radius === 4.2));
  assert.ok(game.state.player.cooldowns.nova > 6.7);
  assert.ok(game.state.player.mana < 73);
});

test('enemy area attacks warn before damage, and a timely dodge escapes them', () => {
  const standing = fresh();
  oneEnemy(standing, { kind: 'brute', radius: 0.72, x: 0, z: 23, hp: 1000, maxHp: 1000, cooldown: 0, damage: 20 });
  standing.state.player.invulnerable = 0;
  advance(standing, 0.8);
  assert.equal(standing.state.player.hp, standing.state.player.maxHp);
  assert.ok(standing.state.effects.some(effect => effect.kind === 'telegraph' && effect.delay > 0));
  advance(standing, 0.3);
  assert.ok(standing.state.player.hp < standing.state.player.maxHp);

  const dodging = fresh();
  oneEnemy(dodging, { kind: 'brute', radius: 0.72, x: 0, z: 23, hp: 1000, maxHp: 1000, cooldown: 0, damage: 20 });
  dodging.state.player.invulnerable = 0;
  advance(dodging, 0.8);
  advance(dodging, 0.35, { dodge: true, moveZ: 1, aimZ: 30 });
  assert.equal(dodging.state.player.hp, dodging.state.player.maxHp);
  assert.ok(dodging.state.player.cooldowns.dodge > 1);
});

test('flasks, equipment, talents, and salvage change authoritative state without duplicating equipped items', () => {
  const game = fresh(); game.state.enemies = [];
  const player = game.state.player;
  player.hp = 10; press(game, { potion: true });
  assert.equal(player.potions, 3); assert.equal(player.hp, 94);
  press(game, { potion: true }); assert.equal(player.potions, 3);
  const weapon = rollItem(new Random(5), 1, 2, 'fixture-weapon');
  weapon.slot = 'weapon'; weapon.stats = { damage: 20, maxHp: 25 };
  player.inventory.push(weapon);
  assert.equal(game.equipItem(weapon.id), true);
  assert.equal(player.damage, 40); assert.equal(player.maxHp, 165);
  assert.equal(game.salvageItem(weapon.id), false);
  assert.equal(game.salvageItem('warden-blade'), true);
  assert.ok(player.gold > 0); assert.equal(player.inventory.length, 1);
  player.level = 2; player.talentPoints = 1; deriveStats(player);
  const before = player.damage;
  assert.equal(game.spendTalent('tempered-edge'), true);
  assert.ok(Math.abs(player.damage - before * 1.08) < 0.00001);
  assert.equal(game.spendTalent('tempered-edge'), false);
  assert.equal(game.spendTalent('missing-talent'), false);
});

test('checkpoint restoration preserves progression and drops while rejecting malformed saves atomically', () => {
  const original = fresh(76);
  const enemy = oneEnemy(original, { hp: 1, maxHp: 43, x: 0, z: 23 });
  advance(original, 0.2, { attack: true, aimZ: enemy.z });
  const serialized = original.serialize();
  const restored = fresh(99);
  assert.equal(restored.loadSave(serialized), true);
  assert.equal(restored.state.seed, 76); assert.equal(restored.state.stats.kills, 1);
  assert.deepEqual(restored.state.loot, original.state.loot);
  assert.equal(restored.state.player.hp, restored.state.player.maxHp);
  assert.equal(restored.state.player.x, restored.state.checkpoint.x);
  assert.ok(decodeSave(serialized));

  const baseline = restored.state;
  const corruptions: ((value: any) => void)[] = [
    value => { value.version = 999; },
    value => { value.seed = null; },
    value => { value.player.level = -2; },
    value => { value.player.inventory[0].stats.damage = 1e30; },
    value => { value.player.inventory.push(value.player.inventory[0]); },
    value => { value.player.equipment.weapon = 'does-not-exist'; },
    value => { value.player.talents = { impossible: 2 }; },
    value => { value.player.talents = { [TALENTS[0]!.id]: 6 }; },
    value => { value.checkpoint = { x: 99, z: 99 }; },
    value => { value.activatedShrines = ['seal-0', 'seal-0']; },
    value => { value.phase = 'victory'; },
    value => { value.stats.damageDealt = 'many'; },
  ];
  for (const corrupt of corruptions) {
    const value = JSON.parse(serialized); corrupt(value);
    assert.equal(restored.loadSave(JSON.stringify(value)), false);
    assert.equal(restored.state, baseline, 'a failed load cannot partially replace live state');
  }
  assert.equal(restored.loadSave('{truncated'), false);
  assert.equal(restored.loadSave('x'.repeat(180001)), false);
});

test('all seven chapters enforce ward, boss, reward, exit, and final completion transitions through combat', () => {
  const game = fresh(2026);
  for (let chapter = 0; chapter < 7; chapter++) {
    assert.equal(game.state.chapter, chapter);
    assert.equal(game.advanceChapter(), false);
    const player = game.state.player;
    const firstWard = game.state.world.shrines[0]!;
    player.x = firstWard.x; player.z = firstWard.z;
    press(game, { interact: true });
    assert.equal(game.state.objective.seals, 0, 'living guards block binding');

    // Controlled encounter fixture: use the real attack/kill pipeline for all guardians.
    player.x = 0; player.z = 25; player.invulnerable = 100;
    for (const enemy of game.state.enemies) { enemy.x = 0; enemy.z = 23.5; enemy.hp = 1; enemy.cooldown = 100; }
    advance(game, 0.25, { attack: true, aimX: 0, aimZ: 20 });
    assert.equal(game.state.enemies.length, 0, 'cleave must actually kill each guardian');
    for (const shrine of game.state.world.shrines) {
      player.x = shrine.x; player.z = shrine.z;
      press(game, { interact: true });
      assert.equal(shrine.activated, true);
    }
    assert.equal(game.state.objective.seals, 3);
    assert.equal(game.state.objective.bossAwake, true);
    const boss = game.state.enemies.find(enemy => enemy.boss)!;
    assert.ok(boss); assert.equal(boss.name, CHAPTERS[chapter]!.bossName);
    player.x = game.state.world.exit.x; player.z = game.state.world.exit.z;
    press(game, { interact: true });
    assert.equal(game.state.phase, 'playing', 'an undefeated boss keeps the exit closed');
    player.x = boss.x; player.z = boss.z + 2;
    boss.cooldown = 0;
    advance(game, 0.25);
    assert.ok(game.state.effects.some(effect => effect.hostile), 'each boss must execute its real encounter behavior');
    boss.hp = 1; player.cooldowns.attack = 0; player.attackTimer = 0;
    advance(game, 0.25, { attack: true, aimX: boss.x, aimZ: boss.z });
    assert.equal(game.state.objective.bossDefeated, true);
    assert.equal(game.state.world.exit.active, true);
    assert.equal(game.state.phase, 'playing', 'boss death is followed by an intentional exit interaction');
    assert.ok(game.state.loot.some(drop => drop.item?.rarity === 'legendary') || player.inventory.some(item => item.rarity === 'legendary'));
    const weaponId = LEGENDARY_WEAPONS[chapter]!.id;
    assert.ok(game.state.loot.some(drop => drop.bossWeapon && drop.item?.legendaryWeaponId === weaponId) || player.inventory.some(item => item.legendaryWeaponId === weaponId), 'keeper also awards its chapter weapon');
    assert.ok(!game.state.effects.some(effect => effect.hostile), 'boss death removes pending lethal hazards');
    player.x = game.state.world.exit.x; player.z = game.state.world.exit.z;
    // The new guaranteed arsenal reward is collected at the gate if necessary.
    // This fixture teleports among ward fights without salvaging ordinary loot.
    if (player.inventory.length >= 36) {
      const spare = player.inventory.find(item => !Object.values(player.equipment).some(worn => worn?.id === item.id));
      assert.ok(spare && game.salvageItem(spare.id));
    }
    press(game, { interact: true });
    if (chapter < 6) {
      assert.equal(game.state.phase, 'chapter-complete');
      assert.equal(game.advanceChapter(), true);
    } else {
      assert.equal(game.state.phase, 'victory');
      assert.equal(game.advanceChapter(), false);
      assert.equal(game.state.stats.chaptersCleared, 7);
      assert.equal(game.state.journal.length, 7);
      const saved = game.serialize();
      const restored = new GameEngine(0);
      assert.equal(restored.loadSave(saved), true);
      assert.equal(restored.state.phase, 'victory');
    }
  }
});

test('death recovery resets living encounters, preserves bound wards, and provides a valid safe position', () => {
  const game = fresh(); const enemy = oneEnemy(game, { kind: 'brute', radius: 0.72, x: 0, z: 23, damage: 1000, cooldown: 0 });
  game.state.player.invulnerable = 0; game.state.player.hp = 1;
  advance(game, 1.2);
  assert.equal(game.state.phase, 'dead'); assert.equal(game.state.stats.deaths, 1);
  enemy.hp = 20;
  game.restartCheckpoint();
  assert.equal(game.state.phase, 'playing');
  assert.equal(enemy.hp, enemy.maxHp); assert.equal(enemy.x, enemy.spawnX);
  assert.equal(game.state.player.hp, game.state.player.maxHp);
  assert.ok(isWalkable(game.state.world, game.state.player.x, game.state.player.z));
  assert.equal(game.state.effects.length, 0);
});

test('save enums reject coercible objects and arrays without throwing or softlocking the simulation', () => {
  const game = fresh();
  const baseline = game.state;
  for (const replacement of [['playing'], { toString: null }, {}, true, 1, null]) {
    const value = JSON.parse(game.serialize()); value.phase = replacement;
    assert.doesNotThrow(() => assert.equal(game.loadSave(JSON.stringify(value)), false));
    assert.equal(game.state, baseline);
  }
  for (const field of ['rarity', 'slot']) {
    const value = JSON.parse(game.serialize()); value.player.inventory[0][field] = [value.player.inventory[0][field]];
    assert.equal(game.loadSave(JSON.stringify(value)), false);
  }
  const enemy = JSON.parse(game.serialize()); enemy.enemies[0].kind = ['husk'];
  assert.equal(game.loadSave(JSON.stringify(enemy)), false);
  const ward = JSON.parse(game.serialize()); ward.activatedShrines = [['seal-0']];
  assert.equal(game.loadSave(JSON.stringify(ward)), false);
});

test('save inventory and ground rewards share one unique item identity namespace', () => {
  const game = fresh();
  const duplicate = JSON.parse(game.serialize());
  duplicate.loot.push({ id: duplicate.nextId++, x: 0, z: 25, kind: 'item', amount: 1, item: structuredClone(duplicate.player.inventory[0]) });
  assert.equal(game.loadSave(JSON.stringify(duplicate)), false);
  duplicate.loot[0].item.id = 'unique-ground-reward';
  assert.equal(game.loadSave(JSON.stringify(duplicate)), true);
  const groundDuplicate = structuredClone(duplicate.loot[0]); groundDuplicate.id = duplicate.nextId++;
  duplicate.loot.push(groundDuplicate);
  assert.equal(game.loadSave(JSON.stringify(duplicate)), false);
  duplicate.loot.pop(); duplicate.loot[0].kind = ['item'];
  assert.equal(game.loadSave(JSON.stringify(duplicate)), false);
});

test('long encounters keep ground rewards bounded and preserve a loadable save', () => {
  const game = fresh(); const template = { ...game.state.enemies[0]! };
  game.state.player.x = 0; game.state.player.z = 25;
  for (let i = 0; i < 240; i++) {
    game.state.enemies = [{ ...template, x: 0, z: 23, hp: 1, elite: true, cooldown: 100 }];
    advance(game, 0.5, { attack: true, aimZ: 20 });
  }
  assert.equal(game.state.stats.kills, 240);
  assert.ok(game.state.loot.length <= MAX_LOOT_DROPS);
  assert.ok(game.state.loot.filter(drop => drop.kind === 'item').length <= MAX_GROUND_ITEMS);
  assert.ok(game.state.loot.some(drop => drop.kind === 'gold' && drop.amount > 100));
  const save = game.serialize();
  assert.ok(decodeSave(save), 'a naturally growing encounter cannot exceed the save schema');
  assert.equal(new GameEngine(2).loadSave(save), true);
});

test('rewards from enemies beside pillars are snapped onto collectible floor', () => {
  const game = fresh(123);
  const pillar = game.state.world.obstacles.find(obstacle => obstacle.z === 25 && obstacle.x > 0)!;
  const enemyX = pillar.x + pillar.radius + 0.401;
  const enemy = oneEnemy(game, { kind: 'stalker', radius: 0.4, x: enemyX, z: 25, elite: true, hp: 1, spawnX: enemyX, spawnZ: 25 });
  game.state.player.x = enemyX; game.state.player.z = 29;
  advance(game, 0.4, { lance: true, aimX: enemy.x, aimZ: enemy.z });
  const item = game.state.loot.find(drop => drop.kind === 'item');
  assert.ok(item);
  assert.ok(item.item?.assetId, 'an opening elite drops a real authored equipment family');
  for (const drop of game.state.loot) assert.ok(isWalkable(game.state.world, drop.x, drop.z, 0.12));
  const path = findPath(game.state.world, game.state.player, item);
  assert.ok(path.length > 0);
  advance(game, 2, { moveTarget: item });
  assert.ok(game.state.player.inventory.some(entry => entry.id === item.item!.id));
});

test('holding an unavailable spell does not suppress an available basic attack', () => {
  const game = fresh(); const enemy = oneEnemy(game);
  game.state.player.cooldowns.lance = 10;
  advance(game, 0.2, { attack: true, lance: true, aimZ: 20 });
  assert.equal(enemy.hp, 74);
});
