import { MAX_GROUND_FLASKS, MAX_GROUND_GOLD, MAX_GROUND_ITEMS, MAX_LOOT_DROPS, MEMORIES, ITEM_POWERS, SAVE_VERSION, TALENTS } from './content';
import type { DiscoveryProgress, EnemyKind, GameState, Item, ItemSlot, ItemStats, LootDrop, RunStats, Vec2 } from './types';
import { createWorld } from './world';
import { starterDefinition } from './starter-items';
import { equipmentSet, validWearableStats, wearableDefinition } from './equipment-sets';
import { ITEM_SLOTS } from './types';
import { getLegendaryPotion } from './legendary-potions';

interface SavedEnemy extends Vec2 { id: number; kind: EnemyKind; elite: boolean; encounterId?: string }
export interface SavePayload {
  version: number; seed: number; chapter: number; rngState: number; nextId: number;
  phase: 'playing' | 'chapter-complete' | 'victory';
  player: { level: number; xp: number; gold: number; potions: number; talentPoints: number; inventory: Item[]; equipment: Record<ItemSlot, string | null>; talents: Record<string, number> };
  enemies: SavedEnemy[]; activatedShrines: string[]; bossAwake: boolean; bossDefeated: boolean;
  checkpoint: Vec2; stats: RunStats; time: number; loot: LootDrop[];
  discovery: DiscoveryProgress;
  /** Decoder-only migration provenance. It is never emitted into a new save payload. */
  migratedFrom?: 1 | 2;
}

export function encodeSave(state: GameState, rngState: number, nextId: number): string {
  const player = state.player;
  const payload: SavePayload = {
    version: SAVE_VERSION, seed: state.seed, chapter: state.chapter, rngState, nextId,
    phase: state.phase === 'victory' ? 'victory' : state.phase === 'chapter-complete' ? 'chapter-complete' : 'playing',
    player: {
      level: player.level, xp: player.xp, gold: player.gold, potions: player.potions, talentPoints: player.talentPoints,
      inventory: player.inventory, equipment: { weapon: player.equipment.weapon?.id ?? null, helmet: player.equipment.helmet?.id ?? null, armor: player.equipment.armor?.id ?? null, boots: player.equipment.boots?.id ?? null, relic: player.equipment.relic?.id ?? null }, talents: player.talents,
    },
    enemies: state.enemies.filter(enemy => enemy.hp > 0).map(enemy => ({ id: enemy.id, kind: enemy.kind, elite: enemy.elite, x: enemy.spawnX, z: enemy.spawnZ, ...(enemy.encounterId ? { encounterId: enemy.encounterId } : {}) })),
    activatedShrines: state.world.shrines.filter(shrine => shrine.activated).map(shrine => shrine.id),
    bossAwake: state.objective.bossAwake, bossDefeated: state.objective.bossDefeated,
    checkpoint: state.checkpoint, stats: state.stats, time: state.time, loot: state.loot,
    discovery: state.discovery,
  };
  return JSON.stringify(payload);
}

type RecordValue = Record<string, unknown>;
const isRecord = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value);
const number = (value: unknown, min: number, max: number, integer = false): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value));
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;
const member = (value: unknown, allowed: readonly string[]): value is string => typeof value === 'string' && allowed.includes(value);
const position = (value: unknown): value is Vec2 => isRecord(value) && number(value.x, -100, 100) && number(value.z, -100, 100);
const slots = ITEM_SLOTS;
const statLimits: Record<keyof ItemStats, number> = { damage: 500, maxHp: 1000, armor: 200, critChance: 0.5, manaRegen: 30, moveSpeed: 0.5 };

function validItem(value: unknown, chapter: number, playerLevel: number): value is Item {
  if (!isRecord(value) || !text(value.id, 100) || !text(value.name, 160) || !text(value.description, 1000)) return false;
  if (!member(value.slot, slots) || !member(value.rarity, ['common', 'magic', 'rare', 'legendary']) || !number(value.level, 1, 30, true) || !isRecord(value.stats)) return false;
  if (value.locked !== undefined && typeof value.locked !== 'boolean') return false;
  if (value.assetId !== undefined) {
    const definition = starterDefinition(value.assetId);
    if (!definition || definition.slot !== value.slot || value.rarity === 'legendary') return false;
  }
  if (value.wearableId !== undefined) {
    const definition = wearableDefinition(value.wearableId);
    if (!definition || definition.chapter > chapter || value.level > playerLevel || definition.slot !== value.slot || value.assetId !== undefined || value.power !== undefined) return false;
    const set = equipmentSet({ wearableId: definition.id, slot: definition.slot });
    if (value.rarity !== (set ? 'rare' : 'magic')) return false;
  } else if (value.slot === 'helmet' || value.slot === 'boots') return false;
  if (value.power !== undefined && (value.slot !== 'relic' || !member(value.power, ITEM_POWERS.map(power => power.id)))) return false;
  if (getLegendaryPotion(value.power) && value.rarity !== 'legendary') return false;
  for (const [key, stat] of Object.entries(value.stats)) {
    if (!Object.hasOwn(statLimits, key) || !number(stat, 0, statLimits[key as keyof ItemStats])) return false;
  }
  if (value.wearableId !== undefined && !validWearableStats(wearableDefinition(value.wearableId)!, value.stats as ItemStats, chapter, value.level)) return false;
  return Object.keys(value.stats).length > 0;
}

/** Decode is deliberately strict: malformed saves never partially mutate a running game. */
export function decodeSave(serialized: string): SavePayload | null {
  if (serialized.length > 180_000) return null;
  let value: unknown;
  try { value = JSON.parse(serialized); } catch { return null; }
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2 && value.version !== SAVE_VERSION)) return null;
  const sourceVersion = value.version;
  if (value.migratedFrom !== undefined) return null;
  if (!number(value.seed, 0, 0xffffffff, true) || !number(value.rngState, 0, 0xffffffff, true) || !number(value.nextId, 1, 1_000_000_000, true)) return null;
  if (!number(value.chapter, 0, 6, true) || !number(value.time, 0, 100_000_000) || !position(value.checkpoint)) return null;
  const chapter = value.chapter;
  const world = createWorld(chapter, value.seed);
  if (!member(value.phase, ['playing', 'chapter-complete', 'victory'])) return null;
  if (!isRecord(value.player)) return null;
  const player = value.player;
  if (!number(player.level, 1, 30, true) || !number(player.xp, 0, 100_000) || !number(player.gold, 0, 10_000_000, true) || !number(player.potions, 0, 4, true) || !number(player.talentPoints, 0, 29, true)) return null;
  const playerLevel = player.level;
  if (!Array.isArray(player.inventory) || player.inventory.length > 36 || !player.inventory.every(item => validItem(item, chapter, playerLevel))) return null;
  const inventory: Item[] = player.inventory;
  const itemIds = new Set(inventory.map(item => item.id));
  if (itemIds.size !== inventory.length || !isRecord(player.equipment) || !isRecord(player.talents)) return null;
  // All five slots are mandatory in v3; v1/v2 acquire empty new slots without
  // discarding earned items. Accept early v2 feature-branch saves as well.
  if (Object.keys(player.equipment).some(key => !member(key, slots))) return null;
  for (const slot of slots) {
    if (sourceVersion < SAVE_VERSION && (slot === 'helmet' || slot === 'boots') && player.equipment[slot] === undefined) player.equipment[slot] = null;
    const id = player.equipment[slot];
    if (id !== null && (!text(id, 100) || !inventory.some(item => item.id === id && item.slot === slot))) return null;
  }
  const setIdentities = new Set<string>();
  const registerSet = (item: Item): boolean => {
    if (!equipmentSet(item)) return true;
    if (setIdentities.has(item.wearableId!)) return false;
    setIdentities.add(item.wearableId!);
    return true;
  };
  if (!inventory.every(registerSet)) return null;
  let spent = 0;
  for (const [id, rank] of Object.entries(player.talents)) {
    const talent = TALENTS.find(entry => entry.id === id);
    if (!talent || !number(rank, 0, talent.maxRank, true)) return null;
    spent += rank;
  }
  if (spent + player.talentPoints > player.level - 1) return null;
  if (!Array.isArray(value.activatedShrines) || value.activatedShrines.length > 3 || !value.activatedShrines.every(id => member(id, ['seal-0', 'seal-1', 'seal-2'])) || new Set(value.activatedShrines).size !== value.activatedShrines.length) return null;
  if (typeof value.bossAwake !== 'boolean' || typeof value.bossDefeated !== 'boolean') return null;
  if (value.bossAwake !== (value.activatedShrines.length === 3) || (value.bossDefeated && !value.bossAwake)) return null;
  if ((value.phase === 'chapter-complete' && (value.chapter === 6 || !value.bossDefeated)) || (value.phase === 'victory' && (value.chapter !== 6 || !value.bossDefeated))) return null;
  if (!Array.isArray(value.enemies) || value.enemies.length > 80) return null;
  const ids = new Set<number>();
  let bosses = 0;
  for (const enemy of value.enemies) {
    if (!isRecord(enemy) || !number(enemy.id, 1, 1_000_000_000, true) || !position(enemy) || !member(enemy.kind, ['husk', 'stalker', 'acolyte', 'brute', 'boss']) || typeof enemy.elite !== 'boolean') return null;
    if (ids.has(enemy.id) || enemy.id >= value.nextId) return null;
    if (enemy.encounterId !== undefined && (!text(enemy.encounterId, 100) || !world.encounters.some(encounter => encounter.id === enemy.encounterId && encounter.kind === enemy.kind))) return null;
    ids.add(enemy.id);
    if (enemy.kind === 'boss') bosses++;
  }
  if (bosses !== (value.bossAwake && !value.bossDefeated ? 1 : 0)) return null;
  if (!Array.isArray(value.loot) || value.loot.length > MAX_LOOT_DROPS) return null;
  let groundItems = 0; let groundGold = 0; let groundFlasks = 0;
  for (const drop of value.loot) {
    if (!isRecord(drop) || !position(drop) || !number(drop.id, 1, value.nextId - 1, true) || ids.has(drop.id) || !number(drop.amount, 1, 10_000_000, true)) return null;
    if (!member(drop.kind, ['item', 'gold', 'flask']) || (drop.kind === 'item' && !validItem(drop.item, chapter, playerLevel))) return null;
    if (drop.kind !== 'item' && drop.item !== undefined) return null;
    if (drop.kind === 'item') {
      const item = drop.item as Item;
      if (itemIds.has(item.id) || drop.amount !== 1 || !registerSet(item)) return null;
      itemIds.add(item.id); groundItems++;
    } else if (drop.kind === 'gold') groundGold++;
    else { if (drop.amount !== 1) return null; groundFlasks++; }
    ids.add(drop.id);
  }
  if (groundItems > MAX_GROUND_ITEMS + (value.bossDefeated ? 1 : 0) || groundGold > MAX_GROUND_GOLD || groundFlasks > MAX_GROUND_FLASKS) return null;
  if (!isRecord(value.stats)) return null;
  for (const key of ['kills', 'damageDealt', 'damageTaken', 'itemsFound', 'sealsBound', 'elapsed', 'deaths', 'chaptersCleared']) {
    if (!number(value.stats[key], 0, 1_000_000_000)) return null;
  }
  let discovery: DiscoveryProgress;
  if (sourceVersion === 1) {
    // Version 1 did not contain discoveries or authored encounter identities. Do not invent collected lore.
    discovery = { currentRegionId: '', visitedRegionIds: [], memoryIds: [], cacheIds: [] };
  } else {
    if (!isRecord(value.discovery)) return null;
    const progress = value.discovery;
    const worlds = Array.from({ length: value.chapter + 1 }, (_, chapter) => createWorld(chapter, 0));
    const regionIds = worlds.flatMap(entry => entry.regions.map(region => region.id));
    const cacheIds = worlds.flatMap(entry => entry.interactables.filter(object => object.kind === 'cache').map(object => object.id));
    const memoryIds = MEMORIES.filter(memory => memory.chapter <= (value.chapter as number)).map(memory => memory.id);
    const validIds = (candidate: unknown, allowed: string[]): candidate is string[] => Array.isArray(candidate)
      && candidate.length <= allowed.length && candidate.every(id => member(id, allowed)) && new Set(candidate).size === candidate.length;
    if (!validIds(progress.visitedRegionIds, regionIds) || !validIds(progress.memoryIds, memoryIds) || !validIds(progress.cacheIds, cacheIds)) return null;
    if (typeof progress.currentRegionId !== 'string' || (progress.currentRegionId !== '' && (!world.regions.some(region => region.id === progress.currentRegionId) || !progress.visitedRegionIds.includes(progress.currentRegionId)))) return null;
    discovery = progress as unknown as DiscoveryProgress;
  }
  // Stable power identity owns the vessel's name and lore. Older draft checkpoints
  // keep their rolled stats, instance ID and protection while their copy is refreshed.
  const restoreAuthoredCopy = (item: Item) => {
    const potion = getLegendaryPotion(item.power);
    if (potion) { item.name = potion.name; item.description = potion.flavor; }
    const wearable = wearableDefinition(item.wearableId);
    if (wearable) { item.name = wearable.name; item.description = wearable.description; }
  };
  inventory.forEach(restoreAuthoredCopy);
  for (const drop of value.loot) if (drop.kind === 'item') restoreAuthoredCopy(drop.item as Item);
  return { ...value, version: SAVE_VERSION, discovery, ...(sourceVersion !== SAVE_VERSION ? { migratedFrom: sourceVersion } : {}) } as unknown as SavePayload;
}
