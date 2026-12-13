import assert from 'node:assert/strict';
import test from 'node:test';
import { Random } from '../src/core/math';
import { GameEngine } from '../src/game/engine';
import { getInteraction } from '../src/game/interaction';
import { activeSetBonuses, equipmentSet, equippedSetPieces, EQUIPMENT_SETS, makeWearable, missingSetPieces, rollWearableReward, setReforge, wearableDefinition, WEARABLES } from '../src/game/equipment-sets';
import { createPlayer, deriveStats, skillCooldown } from '../src/game/progression';
import { decodeSave, type SavePayload } from '../src/game/save';
import { createWorld } from '../src/game/world';
import { MAX_GROUND_ITEMS, SAVE_VERSION } from '../src/game/content';
import { isWalkable } from '../src/core/navigation';
import { EMPTY_INPUT, type WearableId } from '../src/game/types';

const set = EQUIPMENT_SETS[0]!;
function piece(id: WearableId, chapter = 2) { return makeWearable(wearableDefinition(id)!, chapter, 5, id + '-instance'); }

function freshAt(chapter: number): GameEngine {
  const game = new GameEngine(42); game.startNew();
  const save: SavePayload = JSON.parse(game.serialize());
  save.chapter = chapter;
  save.checkpoint = { ...createWorld(chapter, save.seed).spawn };
  save.enemies = []; save.discovery = { currentRegionId: '', visitedRegionIds: [], memoryIds: [], cacheIds: [] };
  save.player.level = 5;
  assert.ok(game.loadSave(JSON.stringify(save)));
  game.drainEvents();
  return game;
}

test('nine authored wearables have distinct identities and bounded stats', () => {
  assert.equal(WEARABLES.length, 9);
  assert.equal(new Set(WEARABLES.map(def => def.id)).size, 9);
  for (const def of WEARABLES) {
    const item = makeWearable(def, 6, 30, def.id);
    assert.equal(item.slot, def.slot);
    assert.ok(Object.values(item.stats).every(stat => Number.isFinite(stat) && stat > 0));
    assert.equal(item.locked, Boolean(equipmentSet(item)));
  }
  assert.equal(wearableDefinition('__proto__'), undefined);
});

test('only distinct equipped pieces activate cumulative thresholds and replacement removes them', () => {
  const p = createPlayer();
  const [helm, chest, boots] = set.pieces.map(id => piece(id));
  p.inventory.push(helm!, chest!, boots!);
  assert.equal(equippedSetPieces(p.equipment, set).length, 0);
  assert.equal(skillCooldown(p, 'nova'), 6.8);
  p.equipment.helmet = helm!;
  deriveStats(p);
  assert.equal(p.armor, 2 + helm!.stats.armor!);
  p.equipment.armor = chest!;
  deriveStats(p);
  assert.equal(p.armor, 2 + helm!.stats.armor! + chest!.stats.armor! + 3);
  assert.equal(skillCooldown(p, 'nova'), 6.8);
  p.equipment.boots = boots!;
  deriveStats(p);
  assert.equal(equippedSetPieces(p.equipment, set).length, 3);
  assert.ok(Math.abs(skillCooldown(p, 'nova') - 5.1) < 1e-10);
  assert.equal(activeSetBonuses(p.equipment).armor, 3);
  p.equipment.helmet = piece('archive-visor');
  deriveStats(p);
  assert.equal(skillCooldown(p, 'nova'), 6.8);
  assert.equal(activeSetBonuses(p.equipment).armor, 3);
  p.equipment.boots = piece('sounding-boots');
  deriveStats(p);
  assert.equal(activeSetBonuses(p.equipment).armor, 0);
});

test('eligible boss rewards prefer missing set pieces and respect inventory, ground and chapter', () => {
  const p = createPlayer();
  const state = { chapter: 0, player: p, loot: [] as GameEngine['state']['loot'] };
  const boss = { boss: true, elite: true };
  const random = new Random(42);
  assert.equal(rollWearableReward(random, state, boss)?.id, 'vigil-helm');
  const helm = piece('vigil-helm', 0);
  state.loot.push({ id: 12, kind: 'item', x: 0, z: 0, item: helm, amount: 1 });
  assert.equal(missingSetPieces(state).length, 0);
  assert.equal(rollWearableReward(random, state, boss)?.chapter, 0);
  state.chapter = 2;
  assert.equal(rollWearableReward(random, state, boss)?.id, 'vigil-aegis');
  p.inventory.push(piece('vigil-aegis'));
  assert.equal(rollWearableReward(random, state, boss)?.id, 'vigil-sabatons');
  p.inventory.push(piece('vigil-sabatons'));
  assert.equal(missingSetPieces(state).length, 0);
  assert.equal(equipmentSet(makeWearable(rollWearableReward(random, state, boss)!, 2, 5, 'other')), undefined);
  for (let chapter = 0; chapter < 7; chapter++) {
    state.chapter = chapter;
    for (let i = 0; i < 100; i++) {
      const drop = rollWearableReward(random, state, { boss: false, elite: i % 2 === 0 });
      if (drop) assert.ok(drop.chapter <= chapter);
    }
  }
});

test('actual equipment actions protect pieces and set cooldown survives checkpoint restoration', () => {
  const game = freshAt(2);
  const p = game.state.player;
  const pieces = set.pieces.map(id => piece(id));
  p.inventory.push(...pieces);
  for (const item of pieces) {
    assert.equal(game.salvageItem(item.id), false);
    assert.equal(game.equipItem(item.id), true);
  }
  assert.ok(game.drainEvents().some(event => event.text?.includes('The Final Bell active')));
  game.tick(1 / 60, { ...EMPTY_INPUT, nova: true });
  assert.ok(p.cooldowns.nova > 5 && p.cooldowns.nova <= 5.1 + 1e-9);
  const serialized = game.serialize();
  const restored = new GameEngine(1);
  assert.equal(restored.loadSave(serialized), true);
  assert.equal(equippedSetPieces(restored.state.player.equipment, set).length, 3);
  assert.ok(Math.abs(skillCooldown(restored.state.player, 'nova') - 5.1) < 1e-10);
  const ordinary = piece('furnace-greaves');
  p.inventory.push(ordinary);
  const remaining = p.cooldowns.nova;
  assert.equal(game.equipItem(ordinary.id), false, 'cannot retain the short cooldown with a different loadout');
  assert.equal(p.cooldowns.nova, remaining);
  assert.equal(skillCooldown(p, 'nova'), 5.1);
  for (let i = 0; i < 420; i++) game.tick(1 / 60, { ...EMPTY_INPUT });
  assert.equal(game.equipItem(ordinary.id), true);
  assert.equal(skillCooldown(p, 'nova'), 6.8);
  assert.ok(game.drainEvents().some(event => event.text?.includes('The Final Bell lost')));
  game.tick(1 / 60, { ...EMPTY_INPUT, nova: true });
  assert.ok(p.cooldowns.nova > 6.7);
  assert.equal(game.equipItem(pieces[2]!.id), false, 'cannot shorten an already-running ordinary cooldown');
  assert.equal(p.equipment.boots?.id, ordinary.id);
});

test('legacy checkpoints default new slots to null and invalid identities/references are rejected', () => {
  const game = freshAt(0);
  const old = JSON.parse(game.serialize());
  old.version = 2;
  delete old.player.equipment.helmet; delete old.player.equipment.boots;
  const migrated = decodeSave(JSON.stringify(old));
  assert.ok(migrated);
  assert.equal(migrated.player.equipment.helmet, null);
  assert.equal(migrated.player.equipment.boots, null);
  const item = piece('vigil-helm', 0);
  game.state.player.inventory.push(item);
  game.equipItem(item.id);
  const valid = JSON.parse(game.serialize());
  for (const mutate of [
    (save: typeof valid) => { save.player.inventory[1].wearableId = 'forged'; },
    (save: typeof valid) => { save.player.inventory[1].wearableId = 'vigil-sabatons'; },
    (save: typeof valid) => { save.player.equipment.boots = item.id; },
    (save: typeof valid) => { delete save.player.inventory[1].wearableId; },
  ]) {
    const invalid = structuredClone(valid); mutate(invalid);
    assert.equal(decodeSave(JSON.stringify(invalid)), null);
  }
});

test('v3 requires all slots; v2 migration retains draft wearables and provenance cannot be forged', () => {
  const game = freshAt(2);
  const item = piece('vigil-helm');
  game.state.player.inventory.push(item);
  assert.ok(game.equipItem(item.id));
  const raw = JSON.parse(game.serialize());
  assert.equal(raw.version, SAVE_VERSION);
  const missing = structuredClone(raw); delete missing.player.equipment.boots;
  assert.equal(decodeSave(JSON.stringify(missing)), null);
  const v2 = structuredClone(missing); v2.version = 2;
  const migrated = decodeSave(JSON.stringify(v2)); assert.ok(migrated);
  assert.equal(migrated.migratedFrom, 2);
  assert.equal(migrated.player.equipment.helmet, item.id);
  assert.equal(migrated.player.equipment.boots, null);
  const restored = new GameEngine(1);
  assert.ok(restored.loadSave(JSON.stringify(v2)));
  assert.equal(restored.state.player.equipment.helmet?.id, item.id);
  assert.equal(JSON.parse(restored.serialize()).version, 3);
  for (const version of [1, 2, 3]) {
    const forged = { ...raw, version, migratedFrom: 1 };
    assert.equal(decodeSave(JSON.stringify(forged)), null);
  }
  const unknown = structuredClone(raw); unknown.player.equipment.ring = null;
  assert.equal(decodeSave(JSON.stringify(unknown)), null);
});

test('set identities are unique across pack and floor, and future chapter wearables are invalid', () => {
  const game = freshAt(0);
  const p = game.state.player;
  p.inventory.push(piece('vigil-helm', 0));
  const original = JSON.parse(game.serialize());
  const duplicate = structuredClone(original);
  duplicate.player.inventory.push({ ...duplicate.player.inventory[1], id: 'second-instance' });
  assert.equal(decodeSave(JSON.stringify(duplicate)), null);
  const floor = structuredClone(original);
  floor.loot.push({ id: floor.nextId++, kind: 'item', x: p.x, z: p.z, amount: 1,
    item: { ...floor.player.inventory[1], id: 'duplicate-on-floor' } });
  assert.equal(decodeSave(JSON.stringify(floor)), null);
  const future = structuredClone(original);
  future.player.inventory.push(piece('vigil-sabatons'));
  assert.equal(decodeSave(JSON.stringify(future)), null);
  const untouched = game.state;
  assert.equal(game.loadSave(JSON.stringify(floor)), false);
  assert.equal(game.state, untouched);
});

test('real loot pickup reserves the last pack slot for a set piece and persists it without auto-equip', () => {
  const game = freshAt(0);
  const p = game.state.player;
  while (p.inventory.length < 35) p.inventory.push({ ...p.inventory[0]!, id: 'filler-' + p.inventory.length });
  const save: SavePayload = JSON.parse(game.serialize());
  const helm = piece('vigil-helm', 0);
  const ordinary = piece('ashcloth-hood', 0);
  for (const item of [ordinary, helm]) save.loot.push({ id: save.nextId++, kind: 'item', x: p.x, z: p.z, amount: 1, item });
  assert.ok(game.loadSave(JSON.stringify(save))); game.drainEvents();
  game.tick(1 / 60, { ...EMPTY_INPUT });
  assert.equal(game.state.player.inventory.length, 36);
  assert.ok(game.state.player.inventory.some(item => item.id === helm.id && item.locked));
  assert.equal(game.state.player.equipment.helmet, null);
  assert.ok(game.state.loot.some(drop => drop.item?.id === ordinary.id));
  assert.equal(game.drainEvents().filter(event => event.type === 'save' && event.kind === 'equipment-set').length, 1);
  const restored = new GameEngine(1); assert.ok(restored.loadSave(game.serialize()));
  assert.equal(restored.state.loot.find(drop => drop.item?.id === ordinary.id)?.item?.wearableId, ordinary.wearableId);
  assert.equal(restored.state.player.equipment.helmet, null);
});

test('unclaimed unique pieces travel through chapter completion, even with a full pack', () => {
  const game = freshAt(0);
  const p = game.state.player;
  while (p.inventory.length < 36) p.inventory.push({ ...p.inventory[0]!, id: 'filler-' + p.inventory.length });
  const save: SavePayload = JSON.parse(game.serialize());
  save.activatedShrines = game.state.world.shrines.map(shrine => shrine.id);
  save.checkpoint = { x: game.state.world.shrines[0]!.x, z: game.state.world.shrines[0]!.z };
  save.phase = 'chapter-complete'; save.bossAwake = true; save.bossDefeated = true;
  const helm = piece('vigil-helm', 0);
  for (const item of [helm, piece('ashcloth-hood', 0)]) save.loot.push({ id: save.nextId++, kind: 'item', x: save.checkpoint.x, z: save.checkpoint.z, amount: 1, item });
  assert.ok(game.loadSave(JSON.stringify(save)));
  assert.ok(game.advanceChapter());
  assert.equal(game.state.chapter, 1);
  assert.equal(game.state.loot.length, 1);
  assert.deepEqual(game.state.loot[0]!.item, helm);
  assert.equal(game.state.loot[0]!.id, save.loot[0]!.id);
  assert.ok(isWalkable(game.state.world, game.state.loot[0]!.x, game.state.loot[0]!.z, 0.18));
  game.tick(1 / 60, { ...EMPTY_INPUT });
  assert.equal(game.state.player.inventory.length, 36);
  assert.equal(game.state.loot.length, 1, 'full pack never discards transferred set loot');
  assert.ok(new GameEngine(1).loadSave(game.serialize()));
  assert.ok(game.salvageItem('filler-1'));
  game.tick(1 / 60, { ...EMPTY_INPUT });
  assert.equal(game.state.loot.length, 0);
  assert.ok(game.state.player.inventory.some(item => item.id === helm.id));
  assert.equal(game.state.player.equipment.helmet, null);
});

test('real enemy projectile damage includes the two-piece armor bonus', () => {
  const game = freshAt(2);
  const p = game.state.player;
  const helm = piece('vigil-helm'), chest = piece('vigil-aegis');
  // Same item-local stats isolate the threshold rather than the replacement's own armor.
  const alternative = { ...piece('archive-visor'), stats: { ...helm.stats } };
  p.inventory.push(helm, chest, alternative);
  assert.ok(game.equipItem(helm.id)); assert.ok(game.equipItem(chest.id));
  const hit = () => {
    p.hp = p.maxHp; p.invulnerable = 0;
    game.state.projectiles = [{ id: 999, kind: 'bolt', x: p.x, z: p.z, vx: 0, vz: 0,
      radius: 0.2, life: 1, damage: 100, hostile: true, sourceId: 1000, pierce: 1, hitIds: [], color: 0xffffff }];
    game.tick(1 / 60, { ...EMPTY_INPUT });
    return p.maxHp - p.hp;
  };
  const armorWithSet = 2 + helm.stats.armor! + chest.stats.armor! + 3;
  assert.equal(p.armor, armorWithSet);
  const withSet = hit();
  assert.equal(withSet, Math.round(10000 / (100 + armorWithSet * 2)));
  assert.ok(game.equipItem(alternative.id));
  assert.equal(p.armor, armorWithSet - 3);
  const withoutSet = hit();
  assert.equal(withoutSet, Math.round(10000 / (100 + (armorWithSet - 3) * 2)));
  assert.ok(withoutSet > withSet);
});

test('real boss kill guarantees eligible missing set gear when space exists and preserves the reserved relic at saturation', () => {
  for (const saturated of [false, true]) {
    const game = freshAt(0);
    const p = game.state.player;
    for (const shrine of game.state.world.shrines) {
      p.x = shrine.x; p.z = shrine.z;
      game.tick(1 / 60, { ...EMPTY_INPUT, interact: true });
      game.tick(1 / 60, { ...EMPTY_INPUT });
    }
    assert.ok(game.state.objective.bossAwake);
    if (saturated) {
      const save: SavePayload = JSON.parse(game.serialize());
      for (let i = 0; i < MAX_GROUND_ITEMS; i++) save.loot.push({
        id: save.nextId++, kind: 'item', ...game.state.world.spawn, amount: 1,
        item: { ...p.inventory[0]!, id: 'cap-' + i },
      });
      assert.ok(game.loadSave(JSON.stringify(save)));
    }
    const player = game.state.player;
    const boss = game.state.enemies.find(enemy => enemy.boss)!;
    boss.hp = 1; boss.cooldown = 100;
    player.x = boss.x; player.z = boss.z + 2;
    player.mana = player.maxMana; player.invulnerable = 100;
    game.tick(1 / 60, { ...EMPTY_INPUT, nova: true, aimX: boss.x, aimZ: boss.z });
    assert.ok(game.state.objective.bossDefeated);
    const items = [...player.inventory, ...game.state.loot.flatMap(drop => drop.item ? [drop.item] : [])];
    assert.ok(items.some(item => item.rarity === 'legendary' && item.power === 'lance-chain'), 'mandatory boss relic survives');
    assert.equal(items.filter(item => item.wearableId === 'vigil-helm').length, saturated ? 0 : 1);
    assert.ok(game.state.loot.filter(drop => drop.kind === 'item').length <= MAX_GROUND_ITEMS + 1);
    assert.ok(new GameEngine(1).loadSave(game.serialize()));
  }
});

test('seeded wearable probabilities and earlier-family recovery stay bounded', () => {
  const state = { chapter: 0, player: createPlayer(), loot: [] as GameEngine['state']['loot'] };
  const random = new Random(0x46243);
  for (const elite of [false, true]) {
    let sets = 0, solo = 0;
    for (let i = 0; i < 8000; i++) {
      const def = rollWearableReward(random, state, { boss: false, elite });
      if (!def) continue;
      assert.equal(def.chapter, 0);
      if (def.id === 'vigil-helm') sets++; else solo++;
    }
    assert.ok(elite ? sets > 3300 && sets < 3900 : sets > 450 && sets < 670);
    assert.ok(elite ? solo > 1750 && solo < 2250 : solo > 740 && solo < 1060);
  }
  state.chapter = 6;
  assert.equal(rollWearableReward(random, state, { boss: true, elite: false })?.id, 'vigil-helm');
  state.player.inventory.push(piece('vigil-helm', 0), piece('vigil-aegis', 1));
  assert.equal(rollWearableReward(random, state, { boss: true, elite: false })?.id, 'vigil-sabatons');
});

test('reforge improves an early set instance in place, charges gold once, and survives reload', () => {
  const game = freshAt(3), p = game.state.player;
  const early = makeWearable(wearableDefinition('vigil-helm')!, 0, 2, 'early-helm');
  p.inventory.push(early); assert.ok(game.equipItem(early.id));
  const originalArmor = p.armor;
  const upgrade = setReforge(early, game.state.chapter, p.level)!;
  assert.ok(upgrade);
  p.gold = upgrade.cost - 1;
  assert.equal(game.reforgeSetItem(early.id), false);
  assert.equal(p.armor, originalArmor);
  p.gold = upgrade.cost + 17;
  assert.ok(game.reforgeSetItem(early.id));
  assert.equal(p.gold, 17);
  assert.equal(p.equipment.helmet, early);
  assert.equal(early.locked, true);
  assert.equal(early.id, 'early-helm');
  assert.deepEqual(early.stats, upgrade.stats);
  assert.ok(p.armor > originalArmor);
  assert.equal(game.reforgeSetItem(early.id), false);
  assert.equal(p.gold, 17);
  const restored = new GameEngine(1); assert.ok(restored.loadSave(game.serialize()));
  assert.deepEqual(restored.state.player.equipment.helmet, early);
});

test('wearable saves accept legitimate historical stats but reject forged attributes and values', () => {
  const game = freshAt(5), p = game.state.player;
  const early = makeWearable(wearableDefinition('vigil-helm')!, 0, 2, 'early-helm');
  p.inventory.push(early); assert.ok(game.equipItem(early.id));
  const raw = JSON.parse(game.serialize());
  assert.ok(decodeSave(JSON.stringify(raw)));
  for (const mutate of [
    (item: typeof early) => { item.stats.damage = 500; },
    (item: typeof early) => { Object.assign(item, makeWearable(wearableDefinition('vigil-helm')!, 0, 30, item.id)); },
    (item: typeof early) => { item.stats.armor = 200; },
    (item: typeof early) => { delete item.stats.maxHp; },
    (item: typeof early) => { item.stats.maxHp = makeWearable(wearableDefinition('vigil-helm')!, 6, 2, 'future').stats.maxHp; },
  ]) {
    const invalid = structuredClone(raw); mutate(invalid.player.inventory[1]);
    assert.equal(decodeSave(JSON.stringify(invalid)), null);
  }
  const forgedGround = structuredClone(raw);
  const boots = makeWearable(wearableDefinition('vigil-sabatons')!, 2, 5, 'ground-boots');
  boots.stats.manaRegen = 10;
  forgedGround.loot.push({ id: forgedGround.nextId++, kind: 'item', x: p.x, z: p.z, amount: 1, item: boots });
  assert.equal(decodeSave(JSON.stringify(forgedGround)), null);
});

test('the final gate warns about unclaimed set gear before completing the journey', () => {
  const game = freshAt(6);
  const save: SavePayload = JSON.parse(game.serialize());
  save.activatedShrines = game.state.world.shrines.map(shrine => shrine.id);
  save.checkpoint = { x: game.state.world.shrines[0]!.x, z: game.state.world.shrines[0]!.z };
  save.bossAwake = true; save.bossDefeated = true;
  const helm = piece('vigil-helm', 0);
  save.loot.push({ id: save.nextId++, kind: 'item', ...save.checkpoint, amount: 1, item: helm });
  assert.ok(game.loadSave(JSON.stringify(save)));
  const p = game.state.player, exit = game.state.world.exit;
  p.x = exit.x; p.z = exit.z;
  const prompt = getInteraction(game.state);
  assert.equal(prompt?.kind, 'exit');
  assert.equal(prompt?.canUse, true);
  assert.match(prompt?.reason ?? '', /Unclaimed set equipment will be left behind/);
  game.tick(1/60, { ...EMPTY_INPUT, interact: true });
  assert.equal(game.state.phase, 'victory');
  assert.ok(!p.inventory.some(item => item.id === helm.id));
  assert.ok(new GameEngine(1).loadSave(game.serialize()));
});
