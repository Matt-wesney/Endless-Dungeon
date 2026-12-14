import { Random } from '../core/math';
import type { Item, ItemStats, LegendaryWeaponId, Player } from './types';

export interface LegendaryWeaponDefinition {
  readonly id: LegendaryWeaponId;
  readonly chapter: number;
  readonly slot: 'weapon';
  readonly name: string;
  readonly lore: string;
  readonly stats: Readonly<ItemStats>;
  readonly skill: 'attack' | 'lance' | 'nova';
  readonly powerName: string;
  readonly description: string;
  readonly bonus: Readonly<{ radius?: number; arc?: number; pierce?: number; speed?: number; damage?: number; stun?: number; staggerCooldown?: number; lifesteal?: number }>;
  readonly color: number;
  readonly accent: number;
  readonly length: number;
  readonly width: number;
  readonly curve: number;
  readonly guard: number;
}

export const LEGENDARY_WEAPONS: readonly LegendaryWeaponDefinition[] = [
  { id: 'bellrender', chapter: 0, slot: 'weapon', name: 'Bellrender, the Silent Toll',
    lore: 'The first keeper forged its broad edge from the bell that would not stop ringing.',
    stats: { damage: 18, critChance: 0.08, armor: 3 }, skill: 'attack',
    powerName: 'Cathedral Breaker', description: 'Cleave reaches 0.65 m farther and sweeps an additional 0.45 radians (26°).',
    bonus: { radius: 0.65, arc: 0.45 }, color: 0xffb85f, accent: 0xffe6b5, length: 1.32, width: 0.16, curve: 0, guard: 0.43 },
  { id: 'drowned-fang', chapter: 1, slot: 'weapon', name: 'Drowned Fang',
    lore: 'A curved sliver of archive bronze, with a current of cold light flowing down its spine.',
    stats: { damage: 16, critChance: 0.12, manaRegen: 2 }, skill: 'lance',
    powerName: 'Undertow', description: 'Ember Lance pierces 2 additional enemies and travels 25% faster. Stacks with the Resonant Clapper’s extra pierce.',
    bonus: { pierce: 2, speed: 1.25 }, color: 0x48e8dc, accent: 0xc9fffa, length: 1.23, width: 0.105, curve: 0.17, guard: 0.29 },
  { id: 'furnaceheart', chapter: 2, slot: 'weapon', name: 'Furnaceheart, the Unresting Edge',
    lore: 'A slab of black furnace steel holds a seam of molten copper where a saint’s prayer was broken.',
    stats: { damage: 22, manaRegen: 2.5, maxHp: 12 }, skill: 'nova',
    powerName: 'Furnace Unbound', description: 'Cinder Nova deals 35% more damage, including the relic echo when equipped.',
    bonus: { damage: 1.35 }, color: 0xff642e, accent: 0xffdf78, length: 1.17, width: 0.195, curve: -0.04, guard: 0.36 },
  { id: 'marrows-due', chapter: 3, slot: 'weapon', name: 'Marrow’s Due',
    lore: 'Ivory ribs clasp a blood-red seam. Its maker swore that no life should be taken without a debt paid.',
    stats: { damage: 19, maxHp: 24, critChance: 0.09 }, skill: 'attack',
    powerName: 'Blood Debt', description: 'Cleave restores 12% of actual damage dealt as life, up to 15 life per swing.',
    bonus: { lifesteal: 0.12 }, color: 0xd94269, accent: 0xffb4cb, length: 1.27, width: 0.135, curve: -0.21, guard: 0.37 },
  { id: 'thornwake', chapter: 4, slot: 'weapon', name: 'Thornwake, the Living Blade',
    lore: 'Spines of dark metal surround a heart of luminous sap. No whetstone can tame its teeth.',
    stats: { damage: 20, critChance: 0.10, moveSpeed: 0.055 }, skill: 'attack',
    powerName: 'Grasping Thorns', description: 'Cleave reaches 0.35 m farther. Its strong stagger lasts 0.60 seconds, at most once per enemy every 1.5 seconds; bosses are immune.',
    bonus: { radius: 0.35, stun: 0.60, staggerCooldown: 1.5 }, color: 0x9bdf52, accent: 0xe5ffa6, length: 1.34, width: 0.12, curve: 0.05, guard: 0.40 },
  { id: 'starless-verdict', chapter: 5, slot: 'weapon', name: 'Starless Verdict',
    lore: 'A narrow blade forged from the Sentinel’s false firmament. Tiny stars burn in the dark metal.',
    stats: { damage: 21, critChance: 0.16, manaRegen: 1.8 }, skill: 'lance',
    powerName: 'Astral Rupture', description: 'Ember Lance deals 30% more damage and pierces 1 additional enemy.',
    bonus: { damage: 1.30, pierce: 1 }, color: 0xa894ff, accent: 0xeae1ff, length: 1.39, width: 0.072, curve: 0, guard: 0.34 },
  { id: 'crownfall', chapter: 6, slot: 'weapon', name: 'Crownfall, End of the Promise',
    lore: 'The king’s crown was folded into a blade, its seven broken points turned against the oath that bound the city.',
    stats: { damage: 25, critChance: 0.13, maxHp: 28 }, skill: 'nova',
    powerName: 'The Last Dawn', description: 'Cinder Nova reaches 1.2 m farther and deals 15% more damage, including its relic echo.',
    bonus: { radius: 1.2, damage: 1.15 }, color: 0xff4565, accent: 0xffd591, length: 1.37, width: 0.18, curve: 0, guard: 0.46 },
];
const BY_ID = new Map<string, LegendaryWeaponDefinition>(LEGENDARY_WEAPONS.map(def => [def.id, def]));

export function legendaryWeaponDefinition(id: unknown): LegendaryWeaponDefinition | undefined {
  return typeof id === 'string' ? BY_ID.get(id) : undefined;
}

export function legendaryWeapon(item: Pick<Item, 'legendaryWeaponId' | 'rarity' | 'slot'> | null | undefined): LegendaryWeaponDefinition | undefined {
  return item?.slot === 'weapon' && item.rarity === 'legendary' ? legendaryWeaponDefinition(item.legendaryWeaponId) : undefined;
}

export function equippedLegendaryWeapon(player: Pick<Player, 'equipment'>): LegendaryWeaponDefinition | undefined {
  return legendaryWeapon(player.equipment.weapon);
}

/** Shared geometry for contact, input targeting and feedback. */
export function cleaveFootprint(player: Pick<Player, 'equipment'>): { radius: number; arc: number } {
  const weapon = equippedLegendaryWeapon(player);
  const bonus = weapon?.skill === 'attack' ? weapon.bonus : undefined;
  return { radius: 2.55 + (bonus?.radius ?? 0), arc: 2.3 + (bonus?.arc ?? 0) };
}

/** Independent, repeatable loot roll: adding a drop cannot consume combat RNG. */
export function eliteLegendaryRoll(seed: number, chapter: number, enemyId: number): boolean {
  return new Random((seed ^ Math.imul(chapter + 1, 0x9e3779b9) ^ Math.imul(enemyId, 0x85ebca6b)) >>> 0).chance(0.12);
}

/** One chapter identity, scaled to the actual depth and level. Bosses and elites share the profile. */
export function createLegendaryWeapon(chapter: number, level: number, id: string): Item {
  const def = LEGENDARY_WEAPONS[chapter];
  if (!def || !Number.isInteger(chapter) || !Number.isInteger(level) || level < 1 || level > 30) throw new RangeError('Invalid legendary weapon depth or level');
  const power = 1 + chapter * 0.35 + level * 0.055;
  const stats: ItemStats = {};
  for (const key of Object.keys(def.stats) as (keyof ItemStats)[]) {
    const base = def.stats[key]!;
    stats[key] = key === 'critChance' || key === 'moveSpeed' ? base
      : key === 'manaRegen' ? Math.round(base * (1 + chapter * 0.12) * 10) / 10
      : Math.round(base * power);
  }
  return { id, name: def.name, slot: 'weapon', rarity: 'legendary', level, stats, description: def.lore, legendaryWeaponId: def.id, locked: false };
}
