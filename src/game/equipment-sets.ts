import type { Random } from '../core/math';
import type { Enemy, GameState, Item, ItemSlot, ItemStats, Player, WearableId } from './types';

export interface WearableDefinition {
  readonly id: WearableId;
  readonly slot: Extract<ItemSlot, 'helmet' | 'armor' | 'boots'>;
  readonly chapter: 0 | 1 | 2;
  readonly name: string;
  readonly description: string;
  readonly stats: Readonly<ItemStats>;
}
export const WEARABLES: readonly WearableDefinition[] = [
  { id: 'vigil-helm', slot: 'helmet', chapter: 0, name: 'Vigilkeeper’s Helm', description: 'A soot-black helm with a narrow brass brow and three notches for the silent watches.', stats: { armor: 2, maxHp: 8 } },
  { id: 'vigil-aegis', slot: 'armor', chapter: 1, name: 'Vigilkeeper’s Aegis', description: 'Overlapping iron plates bear the worn seal of the keepers who refused to leave their posts.', stats: { armor: 4, maxHp: 14 } },
  { id: 'vigil-sabatons', slot: 'boots', chapter: 2, name: 'Vigilkeeper’s Sabatons', description: 'Layered toe plates and ash-dark leather, bound with the same brass as the keeper’s helm.', stats: { armor: 2, moveSpeed: 0.03 } },
  { id: 'ashcloth-hood', slot: 'helmet', chapter: 0, name: 'Ashcloth Hood', description: 'Waxed linen and soft leather keep falling ash from the eyes.', stats: { maxHp: 6, critChance: 0.025 } },
  { id: 'pilgrim-treads', slot: 'boots', chapter: 0, name: 'Pilgrim’s Treads', description: 'Thin iron heels and stitched soles made for long cathedral stairways.', stats: { armor: 1, moveSpeed: 0.035 } },
  { id: 'archive-visor', slot: 'helmet', chapter: 1, name: 'Archive Visor', description: 'A salt-stained bronze faceguard with carefully punched sight holes.', stats: { armor: 3, maxHp: 9 } },
  { id: 'sounding-boots', slot: 'boots', chapter: 1, name: 'Sounding Boots', description: 'Water-darkened hide and narrow bronze buckles for the flooded causeways.', stats: { moveSpeed: 0.05, manaRegen: 0.45 } },
  { id: 'kilnward-coif', slot: 'helmet', chapter: 2, name: 'Kilnward Coif', description: 'A quilted fireclay liner beneath scorched overlapping steel.', stats: { armor: 4, manaRegen: 0.65 } },
  { id: 'furnace-greaves', slot: 'boots', chapter: 2, name: 'Furnace Greaves', description: 'Heavy shin plates with copper rivets and soot packed into every seam.', stats: { armor: 3, maxHp: 10 } },
];
const BY_ID = new Map<string, WearableDefinition>(WEARABLES.map(def => [def.id, def]));
export function wearableDefinition(id: unknown): WearableDefinition | undefined {
  return typeof id === 'string' ? BY_ID.get(id) : undefined;
}
interface SetThreshold {
  readonly pieces: number;
  readonly name: string;
  readonly description: string;
  readonly armor?: number;
  readonly novaCooldownMultiplier?: number;
}
export interface EquipmentSet {
  readonly id: string;
  readonly name: string;
  readonly pieces: readonly WearableId[];
  readonly thresholds: readonly SetThreshold[];
}
export const EQUIPMENT_SETS: readonly EquipmentSet[] = [
  { id: 'last-vigil', name: 'The Last Vigil', pieces: ['vigil-helm', 'vigil-aegis', 'vigil-sabatons'], thresholds: [
    { pieces: 2, name: 'Unbroken Vigil', description: '+3 armor', armor: 3 },
    { pieces: 3, name: 'The Final Bell', description: 'Cinder Nova cooldown reduced by 25% (6.8s → 5.1s)', novaCooldownMultiplier: 0.75 },
  ] },
];
export const SET_COLOR = '#83bba0';
export function equipmentSet(item: Pick<Item, 'wearableId' | 'slot'> | null | undefined): EquipmentSet | undefined {
  const def = wearableDefinition(item?.wearableId);
  return def && def.slot === item?.slot ? EQUIPMENT_SETS.find(set => set.pieces.includes(def.id)) : undefined;
}
export function equippedSetPieces(equipment: Player['equipment'], set: EquipmentSet): WearableId[] {
  return set.pieces.filter(id => {
    const definition = wearableDefinition(id);
    return definition !== undefined && equipment[definition.slot]?.wearableId === id && equipment[definition.slot]?.slot === definition.slot;
  });
}
export function activeSetBonuses(equipment: Player['equipment']): { armor: number; novaCooldownMultiplier: number } {
  let armor = 0, novaCooldownMultiplier = 1;
  for (const set of EQUIPMENT_SETS) {
    const count = equippedSetPieces(equipment, set).length;
    for (const bonus of set.thresholds) if (count >= bonus.pieces) {
      armor += bonus.armor ?? 0;
      novaCooldownMultiplier *= bonus.novaCooldownMultiplier ?? 1;
    }
  }
  return { armor, novaCooldownMultiplier };
}
function wearableStats(def: WearableDefinition, chapter: number, level: number): ItemStats {
  const power = 1 + chapter * 0.35 + level * 0.055;
  const stats: ItemStats = {};
  for (const key of Object.keys(def.stats) as (keyof ItemStats)[]) {
    const base = def.stats[key]!;
    stats[key] = key === 'critChance' || key === 'moveSpeed' ? base
      : key === 'manaRegen' ? Math.round(base * (1 + chapter * 0.12 + level * 0.015) * 10) / 10
      : Math.round(base * power);
  }
  return stats;
}
export function makeWearable(def: WearableDefinition, chapter: number, level: number, id: string): Item {
  const set = equipmentSet({ wearableId: def.id, slot: def.slot });
  return { id, wearableId: def.id, slot: def.slot, name: def.name, description: def.description,
    level, rarity: set ? 'rare' : 'magic', stats: wearableStats(def, chapter, level), locked: Boolean(set) };
}
export function missingSetPieces(state: Pick<GameState, 'chapter' | 'player' | 'loot'>): WearableDefinition[] {
  const owned = new Set([...state.player.inventory.map(item => item.wearableId), ...state.loot.map(drop => drop.item?.wearableId)]);
  return WEARABLES.filter(def => def.chapter <= state.chapter && equipmentSet({ wearableId: def.id, slot: def.slot }) && !owned.has(def.id))
    .sort((a, b) => a.chapter - b.chapter);
}
/** A separate reward stream never consumes the combat/ordinary-loot RNG. */
export function rollWearableReward(random: Random, state: Pick<GameState, 'chapter' | 'player' | 'loot'>, enemy: Pick<Enemy, 'boss' | 'elite'>): WearableDefinition | undefined {
  const missing = missingSetPieces(state);
  if (missing.length && (enemy.boss || random.chance(enemy.elite ? 0.45 : 0.07))) return missing[0];
  if (!enemy.boss && !random.chance(enemy.elite ? 0.45 : 0.12)) return undefined;
  const unlocked = WEARABLES.filter(def => def.chapter <= state.chapter && !equipmentSet({ wearableId: def.id, slot: def.slot }));
  const native = unlocked.filter(def => def.chapter === state.chapter);
  return random.pick(native.length ? native : unlocked);
}

/** Historical wearables retain their original rolls. The catalog has a deterministic
 * stat formula, so an imported item must match some eligible acquisition depth. */
export function validWearableStats(def: WearableDefinition, stats: ItemStats, chapter: number, level: number): boolean {
  for (let depth = def.chapter; depth <= chapter; depth++) {
    const expected = wearableStats(def, depth, level);
    const keys = Object.keys(expected) as (keyof ItemStats)[];
    if (Object.keys(stats).length === keys.length && keys.every(key => Object.hasOwn(stats, key) && stats[key] === expected[key])) return true;
  }
  return false;
}

/** The full-set cooldown is a loadout commitment for the duration of recovery. */
export function setEquipBlockedReason(player: Pick<Player, 'equipment' | 'cooldowns'>, item: Item): string | undefined {
  if (player.cooldowns.nova <= 0.000001) return undefined;
  const before = activeSetBonuses(player.equipment).novaCooldownMultiplier;
  const after = activeSetBonuses({ ...player.equipment, [item.slot]: item }).novaCooldownMultiplier;
  return before !== after ? 'Nova recovering. Resume play to finish its cooldown before changing The Final Bell.' : undefined;
}

export interface SetReforge { stats: ItemStats; level: number; cost: number }
/** Upgrade the original instance instead of destroying it to farm a new copy. */
export function setReforge(item: Item, chapter: number, level: number): SetReforge | undefined {
  const def = wearableDefinition(item.wearableId);
  if (!def || !equipmentSet(item) || chapter < def.chapter || level < item.level) return undefined;
  const stats = wearableStats(def, chapter, level);
  const keys = Object.keys(stats) as (keyof ItemStats)[];
  if (!keys.every(key => stats[key]! >= (item.stats[key] ?? 0)) || !keys.some(key => stats[key]! > (item.stats[key] ?? 0))) return undefined;
  return { stats, level, cost: 20 + chapter * 5 + level * 2 };
}
