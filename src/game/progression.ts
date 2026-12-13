import { clamp, Random } from '../core/math';
import { SKILLS, STARTER_WEAPON } from './content';
import { rollStarterItem } from './starter-items';
import { activeSetBonuses } from './equipment-sets';
import type { Item, ItemStats, Player, Rarity, RelicPowerId, SkillId } from './types';

const skillDefinitions = new Map(SKILLS.map(skill => [skill.id, skill]));

/** Combat and its cooldown instruments use the same talent-adjusted duration. */
export function skillCooldown(player: Pick<Player, 'talents' | 'equipment'>, id: SkillId): number {
  const base = skillDefinitions.get(id)!.cooldown;
  if (id === 'dodge') return base * (1 - (player.talents.afterimage ?? 0) * 0.1);
  if (id === 'nova') return base * activeSetBonuses(player.equipment).novaCooldownMultiplier;
  return base;
}

export function xpRequired(level: number): number { return Math.round(70 + level * 28 + level * level * 5); }
export function createPlayer(): Player {
  const weapon = structuredClone(STARTER_WEAPON);
  const player: Player = {
    id: 0, kind: 'player', x: 0, z: 25, angle: Math.PI, radius: 0.46,
    hp: 140, maxHp: 140, mana: 100, maxMana: 100, manaRegen: 7,
    level: 1, xp: 0, xpToNext: xpRequired(1), gold: 0, potions: 4, maxPotions: 4,
    talentPoints: 0, inventory: [weapon], equipment: { weapon, helmet: null, armor: null, boots: null, relic: null }, talents: {},
    cooldowns: { attack: 0, lance: 0, nova: 0, dodge: 0, potion: 0 },
    invulnerable: 0, dodgeTimer: 0, hurtTimer: 0, attackTimer: 0,
    damage: 26, armor: 2, critChance: 0.08, moveSpeed: 6.4,
  };
  deriveStats(player);
  return player;
}

/** One calculation path serves combat, item comparison, loading, and the character sheet. */
export function deriveStats(player: Player): void {
  const totals: Required<ItemStats> = { damage: 0, maxHp: 0, armor: 0, critChance: 0, manaRegen: 0, moveSpeed: 0 };
  for (const item of Object.values(player.equipment)) {
    if (!item) continue;
    for (const key of Object.keys(totals) as (keyof ItemStats)[]) totals[key] += item.stats[key] ?? 0;
  }
  const rank = (id: string): number => player.talents[id] ?? 0;
  player.maxHp = 140 + (player.level - 1) * 14 + totals.maxHp + rank('iron-vow') * 18;
  player.maxMana = 100 + rank('deep-coal') * 12;
  player.damage = (20 + (player.level - 1) * 1.8 + totals.damage) * (1 + rank('tempered-edge') * 0.08);
  player.armor = 2 + totals.armor + rank('iron-vow') * 2 + activeSetBonuses(player.equipment).armor;
  player.critChance = clamp(0.08 + totals.critChance + rank('executioner') * 0.04, 0, 0.65);
  player.moveSpeed = 6.4 * (1 + totals.moveSpeed + rank('light-step') * 0.04);
  player.manaRegen = 7 + totals.manaRegen + rank('rekindling') * 1.2;
  player.xpToNext = xpRequired(player.level);
  player.hp = Math.min(player.hp, player.maxHp);
  player.mana = Math.min(player.mana, player.maxMana);
}

const BASES = {
  weapon: ['Warden Blade', 'Cinder Falchion', 'Ritual Cleaver', 'Bellmetal Sword'],
  armor: ['Ashen Hauberk', 'Keeper’s Cuirass', 'Pilgrim Plate', 'Furnace Mantle'],
  relic: ['Ember Reliquary', 'Bronze Prayer', 'Seal Fragment', 'Choir Talisman'],
};
const PREFIXES = ['Searing', 'Unbroken', 'Mournful', 'Resolute', 'Gilded', 'Starless'] as const;
const SUFFIXES = ['of the Last Vigil', 'of Embers', 'of the Deep', 'of Remembrance', 'of the Warden'] as const;
const LEGENDARIES = ['The Bellkeeper’s Answer', 'Memory of the Tide', 'Saint’s Last Labor', 'An End to Waiting', 'The First Seed', 'A Star Remembered', 'The King’s Final Mercy'] as const;

export function rollItem(random: Random, chapter: number, level: number, id: string, legendary = false): Item {
  // The authored opening families replace ordinary rolls only. Bosses and caches
  // keep their existing named legendary rewards and powers.
  if (!legendary) {
    const starter = rollStarterItem(random, chapter, level, id);
    if (starter) return starter;
  }
  const slot = legendary ? 'relic' : random.pick(['weapon', 'armor', 'relic'] as const);
  const roll = random.next();
  const rarity: Rarity = legendary ? 'legendary' : roll < 0.16 ? 'rare' : roll < 0.58 ? 'magic' : 'common';
  const tier = { common: 1, magic: 1.2, rare: 1.5, legendary: 1.85 }[rarity];
  const power = 1 + chapter * 0.35 + level * 0.055;
  const stats: ItemStats = {};
  if (slot === 'weapon') stats.damage = Math.round((6 + random.range(1, 5)) * power * tier);
  if (slot === 'armor') { stats.armor = Math.round((3 + random.range(0, 3)) * power * tier); stats.maxHp = Math.round(9 * power * tier); }
  if (slot === 'relic') { stats.maxHp = Math.round((8 + random.range(0, 8)) * power * tier); stats.manaRegen = Math.round((0.5 + chapter * 0.15) * tier * 10) / 10; }
  if (rarity !== 'common') {
    const affix = random.pick(['maxHp', 'critChance', 'manaRegen', 'moveSpeed'] as const);
    if (affix === 'maxHp') stats.maxHp = (stats.maxHp ?? 0) + Math.round(10 * power * tier);
    if (affix === 'critChance') stats.critChance = Math.round((0.025 + chapter * 0.005) * tier * 1000) / 1000;
    if (affix === 'manaRegen') stats.manaRegen = (stats.manaRegen ?? 0) + Math.round(0.6 * tier * 10) / 10;
    if (affix === 'moveSpeed') stats.moveSpeed = Math.round(0.025 * tier * 1000) / 1000;
  }
  if (rarity === 'rare' || rarity === 'legendary') stats.damage = (stats.damage ?? 0) + Math.round(2 * power);
  if (legendary) stats.critChance = (stats.critChance ?? 0) + 0.035;
  const base = random.pick(BASES[slot]);
  const name = legendary ? LEGENDARIES[chapter]! : rarity === 'rare' ? `${random.pick(PREFIXES)} ${base} ${random.pick(SUFFIXES)}` : rarity === 'magic' ? `${random.pick(PREFIXES)} ${base}` : base;
  const powers: readonly RelicPowerId[] = ['lance-chain', 'ember-trail', 'nova-echo'];
  return { id, name, slot, rarity, level, stats, locked: false, ...(legendary ? { power: powers[chapter % powers.length]! } : {}), description: legendary ? 'A memory carried from the heart of a broken seal.' : 'Recovered from the buried city. Its maker’s mark has almost worn away.' };
}

export function createRelic(random: Random, chapter: number, level: number, id: string, power: RelicPowerId): Item {
  const item = rollItem(random, chapter, level, id, true);
  item.power = power;
  item.name = { 'nova-echo': 'Ilyra’s Refrain', 'lance-chain': 'The Resonant Clapper', 'ember-trail': 'The Wayfarer’s Coal' }[power];
  item.description = 'An intact relic recovered from a guarded reliquary. Its old purpose survives.';
  return item;
}

export function hasRelicPower(player: Player, power: RelicPowerId): boolean { return player.equipment.relic?.power === power; }

export function salvageValue(item: Item): number {
  return Math.round((4 + item.level * 1.5) * { common: 1, magic: 1.8, rare: 3, legendary: 6 }[item.rarity]);
}
