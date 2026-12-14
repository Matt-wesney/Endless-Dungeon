import assert from 'node:assert/strict';
import test from 'node:test';
import { GameEngine } from '../src/game/engine';
import { cleaveFootprint, createLegendaryWeapon, eliteLegendaryRoll, equippedLegendaryWeapon, LEGENDARY_WEAPONS, legendaryWeaponDefinition } from '../src/game/legendary-weapons';
import { decodeSave } from '../src/game/save';
import { equippedPotion, LEGENDARY_POTIONS, makeLegendaryPotion } from '../src/game/legendary-potions';
import { INVENTORY_CAPACITY } from '../src/game/content';
import { EMPTY_INPUT, type Enemy, type InputFrame } from '../src/game/types';
import { createStarterGeometry, StarterAssetFactory } from '../src/engine/starter-sculpt';
import { ActorFactory } from '../src/engine/actor-motion';
import { SkinnedMesh, Mesh, Vector3 } from 'three';
import { getInteraction } from '../src/game/interaction';

function fixture(chapter: number, z = 23): { game: GameEngine; enemy: Enemy } {
  const game = new GameEngine(84021);
  game.startNew();
  const player = game.state.player;
  const weapon = createLegendaryWeapon(chapter, 1, 'legendary-fixture');
  player.inventory.push(weapon);
  assert.ok(game.equipItem(weapon.id));
  Object.assign(player, { x: 0, z: 25, critChance: 0, hp: 75 });
  const enemy: Enemy = { ...game.state.enemies[0]!, x: 0, z, spawnX: 0, spawnZ: z, hp: 1000, maxHp: 1000, speed: 0, cooldown: 100 };
  game.state.enemies = [enemy];
  game.drainEvents();
  return { game, enemy };
}
function advance(game: GameEngine, seconds: number, input: Partial<InputFrame> = {}): void {
  for (let frame = 0; frame < Math.ceil(seconds * 60); frame++) game.tick(1 / 60, { ...EMPTY_INPUT, ...input });
}

test('seven distinct legendary weapon identities scale and survive version-two save validation', () => {
  assert.equal(LEGENDARY_WEAPONS.length, 7);
  assert.equal(new Set(LEGENDARY_WEAPONS.map(def => def.id)).size, 7);
  assert.equal(legendaryWeaponDefinition('__proto__'), undefined);
  for (const def of LEGENDARY_WEAPONS) {
    const game = new GameEngine(23); game.startNew();
    const item = createLegendaryWeapon(def.chapter, 30, def.id);
    assert.equal(item.rarity, 'legendary'); assert.equal(item.slot, 'weapon');
    assert.ok(item.stats.damage! > createLegendaryWeapon(def.chapter, 1, def.id).stats.damage!);
    game.state.player.inventory.push(item);
    assert.ok(game.equipItem(item.id));
    const saved = game.serialize();
    assert.ok(decodeSave(saved));
    const restored = new GameEngine(55);
    assert.ok(restored.loadSave(saved));
    assert.deepEqual(restored.state.player.equipment.weapon, item);
    assert.equal(equippedLegendaryWeapon(restored.state.player)?.id, def.id);
    for (const bad of ['unknown', null, 7]) {
      const raw = JSON.parse(saved);
      raw.player.inventory.find((entry: { id: string }) => entry.id === item.id).legendaryWeaponId = bad;
      assert.equal(decodeSave(JSON.stringify(raw)), null);
    }
    const raw = JSON.parse(saved);
    raw.player.inventory.find((entry: { id: string }) => entry.id === item.id).rarity = 'rare';
    assert.equal(decodeSave(JSON.stringify(raw)), null);
  }
});

test('Bellrender extends actual contact and the displayed slash footprint; unequipping removes it', () => {
  const { game, enemy } = fixture(0, 21.6);
  advance(game, 0.2, { attack: true, aimZ: 20 });
  assert.ok(enemy.hp < 1000);
  const slash = game.state.effects.find(effect => effect.kind === 'slash')!;
  assert.ok(Math.abs(slash.radius - 3.2) < 1e-8); assert.ok(Math.abs(slash.arc - 2.75) < 1e-8);
  assert.equal(slash.color, LEGENDARY_WEAPONS[0]!.color);
  assert.ok(game.drainEvents().some(event => event.type === 'weapon' && event.kind === 'bellrender'));
  assert.ok(game.equipItem(game.state.player.inventory[0]!.id));
  game.state.player.cooldowns.attack = 0; game.state.player.attackTimer = 0;
  const hp = enemy.hp;
  advance(game, 0.2, { attack: true, aimZ: 20 });
  assert.equal(enemy.hp, hp);
});

test('Drowned Fang modifies lance travel/pierce and Starless Verdict modifies damage/pierce', () => {
  for (const chapter of [1, 5]) {
    const { game } = fixture(chapter, 20);
    const damage = game.state.player.damage;
    advance(game, 1 / 60, { lance: true, aimZ: 20 });
    const projectile = game.state.projectiles.find(p => !p.hostile)!;
    assert.ok(projectile);
    assert.equal(projectile.pierce, chapter === 1 ? 5 : 4);
    assert.ok(Math.abs(Math.hypot(projectile.vx, projectile.vz) - (chapter === 1 ? 25 : 20)) < 1e-8);
    assert.ok(Math.abs(projectile.damage - damage * 1.75 * (chapter === 5 ? 1.30 : 1)) < 1e-8);
  }
});

test('Furnaceheart and Crownfall modify Nova damage and exact footprint', () => {
  for (const chapter of [2, 6]) {
    const { game, enemy } = fixture(chapter);
    const damage = game.state.player.damage;
    advance(game, 1 / 60, { nova: true, aimZ: 20 });
    assert.equal(enemy.hp, 1000 - Math.round(damage * 1.8 * (chapter === 2 ? 1.35 : 1.15)));
    const nova = game.state.effects.find(effect => effect.kind === 'nova')!;
    assert.ok(Math.abs(nova.radius - (chapter === 2 ? 4.2 : 5.4)) < 1e-8);
  }
});

test('Marrow heals from actual contact with a bounded total; Thornwake staggers non-boss targets', () => {
  const marrow = fixture(3);
  const damage = marrow.game.state.player.damage;
  advance(marrow.game, 0.2, { attack: true, aimZ: 20 });
  assert.equal(marrow.game.state.player.hp, 75 + Math.min(15, Math.round(Math.round(damage) * 0.12)));
  const thorn = fixture(4);
  advance(thorn.game, 0.2, { attack: true, aimZ: 20 });
  assert.ok(thorn.enemy.stun > 0.4);
  assert.ok((thorn.enemy.legendaryStaggerCooldown ?? 0) > 1);
  advance(thorn.game, 0.6, { attack: true, aimZ: 20 });
  assert.equal(thorn.enemy.stun, 0, 'holding Cleave must leave a recovery window instead of indefinitely chaining strong stagger');
});

test('all seven original weapon volumes expose emissive surfaces and can be cached in the existing actor rig', () => {
  const factory = new ActorFactory();
  const actor = factory.create('player');
  const assets = new StarterAssetFactory();
  const original = actor.body.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
  const originalGeometry = original.geometry;
  const skeleton = original.skeleton;
  const signatures = new Set<string>();
  try {
    for (const def of LEGENDARY_WEAPONS) {
      const geometry = createStarterGeometry(def.id);
      try {
        const position = geometry.getAttribute('position');
        const params = geometry.getAttribute('surfaceParams');
        assert.ok(position.count > 100 && position.count === params.count);
        assert.ok(geometry.boundingSphere && geometry.boundingSphere.radius < 1.1);
        assert.ok(Array.from({ length: params.count }, (_, i) => params.getZ(i)).some(value => value > 1));
        signatures.add(position.count + ':' + geometry.boundingBox!.max.x.toFixed(3) + ':' + geometry.boundingBox!.max.y.toFixed(3));
        actor.setLegendaryWeapon(def, factory, assets);
        assert.equal(original.geometry, factory.unarmedPlayerRig().geometry);
        assert.equal(original.skeleton, skeleton, 'weapon swaps must not reset articulation');
        const held = actor.group.getObjectByName('held-legendary-' + def.id) as Mesh;
        const floor = assets.create(def.id);
        assert.equal(held.geometry, floor.geometry);
        assert.equal(held.material, floor.material);
        assert.equal(held.parent?.name, 'weapon');
        const tip = actor.weaponTip(new Vector3(), def);
        assert.ok(Number.isFinite(tip.x + tip.y + tip.z));
        assert.equal(actor.group.userData.surfaceDraws, 2);
        assert.equal(actor.group.getObjectsByProperty('isMesh', true).length, 2);
      } finally { geometry.dispose(); }
    }
    assert.equal(signatures.size, 7);
    actor.setLegendaryWeapon(undefined, factory, assets);
    assert.equal(original.geometry, originalGeometry);
    assert.equal(actor.group.getObjectsByProperty('isMesh', true).length, 1);
  } finally { actor.dispose(); factory.dispose(); assets.dispose(); }
});

test('elite bonus loot uses a reproducible independent roll at the documented frequency', () => {
  let drops = 0;
  for (let i = 1; i <= 10000; i++) {
    const result = eliteLegendaryRoll(84021, i % 7, i);
    assert.equal(result, eliteLegendaryRoll(84021, i % 7, i));
    if (result) drops++;
  }
  assert.ok(drops > 1050 && drops < 1350, 'observed rate must remain near 12%');
});

test('equipped range, cast-time relic synergy, and canceled windup remain authoritative', () => {
  const bell = fixture(0);
  assert.ok(Math.abs(cleaveFootprint(bell.game.state.player).radius - 3.2) < 1e-8);
  advance(bell.game, 1 / 60, { attack: true, aimZ: 20 });
  assert.ok(bell.game.equipItem(bell.game.state.player.inventory[0]!.id));
  advance(bell.game, 0.2);
  assert.equal(bell.enemy.hp, 1000, 'swapping cannot leave invisible windup damage');
  assert.equal(cleaveFootprint(bell.game.state.player).radius, 2.55);

  const { game, enemy } = fixture(2);
  const player = game.state.player;
  const relic = { id: 'echo-relic', name: 'Echo fixture', description: 'Controlled relic', slot: 'relic' as const, rarity: 'legendary' as const, level: 1, stats: { maxHp: 1 }, power: 'nova-echo' as const };
  player.inventory.push(relic);
  assert.ok(game.equipItem(relic.id));
  player.critChance = 0;
  const raw = player.damage * 1.8 * 1.35;
  advance(game, 1 / 60, { nova: true });
  assert.equal(enemy.hp, 1000 - Math.round(raw));
  assert.ok(game.equipItem(player.inventory[0]!.id));
  player.critChance = 0;
  advance(game, 0.75);
  assert.equal(enemy.hp, 1000 - Math.round(raw) - Math.round(raw * 0.5));
  assert.ok(game.state.effects.some(effect => effect.kind === 'nova' && Math.abs(effect.radius - 3.36) < 1e-8 && effect.color === LEGENDARY_WEAPONS[2]!.color));
});

test('unclaimed boss weapon survives checkpoint reload and is recovered before chapter departure; full pack cannot silently lose it', () => {
  const game = new GameEngine(84021); game.startNew();
  const state = game.state;
  state.enemies = [];
  for (const ward of state.world.shrines) ward.activated = true;
  state.objective.seals = 3; state.objective.bossAwake = true; state.objective.bossDefeated = true; state.world.exit.active = true;
  state.checkpoint = { ...state.world.shrines[0]! };
  const raw = JSON.parse(game.serialize());
  const reward = createLegendaryWeapon(0, 1, 'unclaimed-boss-weapon');
  raw.loot = [{ id: raw.nextId++, ...state.world.spawn, kind: 'item', amount: 1, item: reward, bossWeapon: true }];
  const saved = JSON.stringify(raw);
  assert.ok(game.loadSave(saved));
  const loaded = game.state, hero = loaded.player;
  Object.assign(hero, loaded.world.exit);
  while (hero.inventory.length < 36) hero.inventory.push({ ...hero.inventory[0]!, id: 'filler-' + hero.inventory.length });
  assert.equal(getInteraction(loaded)?.canUse, false);
  advance(game, 1 / 60, { interact: true });
  assert.equal(loaded.phase, 'playing');
  assert.ok(loaded.loot.some(drop => drop.bossWeapon));
  assert.ok(game.salvageItem(hero.inventory.at(-1)!.id));
  advance(game, 1 / 60);
  advance(game, 1 / 60, { interact: true });
  assert.equal(loaded.phase, 'chapter-complete');
  assert.equal(hero.inventory.filter(item => item.id === reward.id).length, 1);
  assert.ok(!loaded.loot.some(drop => drop.bossWeapon));
  assert.ok(game.advanceChapter());
  assert.ok(game.state.player.inventory.some(item => item.id === reward.id));
  const invalid = JSON.parse(saved); invalid.loot[0].bossWeapon = 'true';
  assert.equal(decodeSave(JSON.stringify(invalid)), null);
});

test('legendary flask priority and weapon pickup preserve both item identities and valid checkpoints', () => {
  const game = new GameEngine(8); game.startNew(); game.state.enemies = [];
  const p = game.state.player;
  while (p.inventory.length < INVENTORY_CAPACITY - 1) p.inventory.push({ ...p.inventory[0]!, id: 'combined-filler-' + p.inventory.length });
  const save = JSON.parse(game.serialize());
  const flask = makeLegendaryPotion(LEGENDARY_POTIONS[0]!, 1, 'combined-flask');
  const weapon = createLegendaryWeapon(0, 1, 'combined-weapon');
  save.loot = [{ id: save.nextId++, kind: 'item', x: p.x, z: p.z, amount: 1, item: weapon },
    { id: save.nextId++, kind: 'item', x: p.x, z: p.z, amount: 1, item: flask }];
  assert.ok(game.loadSave(JSON.stringify(save)));
  game.drainEvents();
  advance(game, 1 / 60);
  assert.ok(game.state.player.inventory.some(item => item.id === flask.id));
  assert.ok(game.state.loot.some(drop => drop.item?.id === weapon.id));
  assert.equal(equippedPotion(game.state.player), undefined);
  assert.equal(game.drainEvents().filter(event => event.type === 'save' && event.kind === 'legendary-flask').length, 1);
  assert.ok(decodeSave(game.serialize()));

  // Free exactly one slot through the normal inventory action, then allow the
  // still-present weapon to be collected. The save event follows floor removal.
  const filler = game.state.player.inventory.find(item => item.id.startsWith('combined-filler-'))!;
  assert.ok(game.salvageItem(filler.id));
  game.drainEvents();
  advance(game, 1 / 60);
  assert.ok(game.state.player.inventory.some(item => item.id === weapon.id));
  assert.ok(!game.state.loot.some(drop => drop.item?.id === weapon.id));
  assert.equal(game.drainEvents().filter(event => event.type === 'save' && event.kind === 'legendary-weapon').length, 1);
  const restored = new GameEngine(9);
  assert.ok(restored.loadSave(game.serialize()));
  assert.ok(restored.state.player.inventory.some(item => item.id === flask.id));
  assert.ok(restored.state.player.inventory.some(item => item.id === weapon.id));
});
