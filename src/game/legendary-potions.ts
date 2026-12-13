import type { Random } from '../core/math';
import { clamp, distance } from '../core/math';
import { hasLineOfSight } from '../core/navigation';
import type { Enemy, FlaskResult, GameState, Item, Player, RelicPower, SkillId } from './types';
import { inCombatFootprint } from './combat-footprint';

// Stable IDs and explicit chapter/art fields make reordering the catalog safe.
export type PotionRole = 'renewal' | 'ward' | 'ember' | 'tempo' | 'rupture';
type ResettableSkill = Exclude<SkillId, 'attack' | 'potion'>;
interface PotionSpec {
  id: string; name: string; chapter: number; role: PotionRole;
  life: number; critical: number; ember: number; guard: number;
  reset: readonly ResettableSkill[]; recharge: number; burst: number; radius: number;
  shape: number; trim: number; color: number; enamel: number; flavor: string;
}
const POTION_DATA = [
  { id: "last-hearth", name: "Flask of the Last Hearth", chapter: 0, role: 'renewal',
    life: 70, critical: 20, ember: 0, guard: 0, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 0, trim: 0, color: 0xd88b39, enamel: 0xa85e29, flavor: "Mara warmed the last cup over embers that could no longer light a room." },
  { id: "bellkeepers-blood", name: "Bellkeeper’s Blood", chapter: 0, role: 'ward',
    life: 45, critical: 0, ember: 0, guard: 1.1, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 4, trim: 1, color: 0x9f3d36, enamel: 0x792b2d, flavor: "The bell’s bronze lip carries a dark seam where the keeper swore his oath." },
  { id: "penitents-fire", name: "Penitent’s Fire", chapter: 0, role: 'ember',
    life: 40, critical: 0, ember: 55, guard: 0, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 2, trim: 2, color: 0xebae45, enamel: 0xb67523, flavor: "One spark for each name the penitents were forbidden to speak." },
  { id: "vespers-last-light", name: "Vesper’s Last Light", chapter: 0, role: 'rupture',
    life: 45, critical: 0, ember: 0, guard: 0, reset: ["dodge"], recharge: 1.55, burst: 1, radius: 3.2,
    shape: 5, trim: 3, color: 0xf4cb74, enamel: 0xbd8b39, flavor: "A little daylight sealed against the century of dark." },
  { id: "drowned-sun", name: "Tincture of the Drowned Sun", chapter: 1, role: 'renewal',
    life: 65, critical: 15, ember: 25, guard: 0, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 1, trim: 0, color: 0x79a8b2, enamel: 0x446c7b, flavor: "Sunlight caught on a bronze shelf beneath the flood line." },
  { id: "archivists-ink", name: "Archivist’s Living Ink", chapter: 1, role: 'tempo',
    life: 35, critical: 0, ember: 65, guard: 0, reset: ["lance"], recharge: 1.05, burst: 0, radius: 0,
    shape: 2, trim: 1, color: 0x305d9c, enamel: 0x24446f, flavor: "The names return whenever the ink is shaken." },
  { id: "blackwater-pearl", name: "Blackwater Pearl Elixir", chapter: 1, role: 'ward',
    life: 50, critical: 0, ember: 0, guard: 1.25, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 0, trim: 2, color: 0x637d80, enamel: 0x426064, flavor: "A pearl polished by a hundred years of water that never flowed." },
  { id: "tidebreak", name: "Tidebreak Draught", chapter: 1, role: 'rupture',
    life: 40, critical: 0, ember: 0, guard: 0, reset: [], recharge: 0, burst: 1.45, radius: 4,
    shape: 4, trim: 3, color: 0x46aeb1, enamel: 0x247a82, flavor: "A bronze decanter bears the crest of the lost dry causeways." },
  { id: "saints-ichor", name: "Furnace Saint’s Ichor", chapter: 2, role: 'rupture',
    life: 45, critical: 0, ember: 25, guard: 0, reset: [], recharge: 0, burst: 1.25, radius: 2.8,
    shape: 6, trim: 0, color: 0xcb542a, enamel: 0x9d3e21, flavor: "The workers whispered that the Saint’s blood was warmer than the kiln." },
  { id: "molten-oath", name: "Molten Oath", chapter: 2, role: 'tempo',
    life: 35, critical: 0, ember: 0, guard: 0, reset: ["nova"], recharge: 4, burst: 1.1, radius: 3,
    shape: 3, trim: 1, color: 0xff8734, enamel: 0xbd5724, flavor: "A heat-blackened flask welded shut during the final shift." },
  { id: "banked-inferno", name: "Banked Inferno", chapter: 2, role: 'ember',
    life: 30, critical: 0, ember: 100, guard: 0, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 2, trim: 3, color: 0xeea43f, enamel: 0xd08522, flavor: "The flame has no air, yet never runs out of breath." },
  { id: "cold-iron", name: "Cold Iron Cordial", chapter: 2, role: 'ward',
    life: 60, critical: 0, ember: 0, guard: 0.8, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 5, trim: 0, color: 0x8ba2b0, enamel: 0x577483, flavor: "A laborer’s last ration, carried in a cold wrought-iron shell." },
  { id: "regents-mercy", name: "The Regent’s Mercy", chapter: 3, role: 'renewal',
    life: 65, critical: 35, ember: 0, guard: 0, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 4, trim: 0, color: 0xe2d6ac, enamel: 0xbcae86, flavor: "The court granted no other mercy, not even burial." },
  { id: "bone-ward", name: "Bone Ward Tincture", chapter: 3, role: 'ward',
    life: 40, critical: 15, ember: 0, guard: 1.35, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 6, trim: 1, color: 0xb4b5a0, enamel: 0x9c9d88, flavor: "Ivory ribs protect the small vessel like a silent funeral guard." },
  { id: "last-burial", name: "Draught of the Last Burial", chapter: 3, role: 'tempo',
    life: 55, critical: 0, ember: 0, guard: 0, reset: ["dodge","lance"], recharge: 1.55, burst: 0, radius: 0,
    shape: 1, trim: 2, color: 0x9e987f, enamel: 0x777863, flavor: "The undertaker kept one measure for the journey home." },
  { id: "ossuary-choir", name: "Ossuary Choir Distillate", chapter: 3, role: 'rupture',
    life: 35, critical: 0, ember: 35, guard: 0, reset: [], recharge: 0, burst: 1.7, radius: 3.4,
    shape: 3, trim: 3, color: 0xbac6aa, enamel: 0x73866f, flavor: "Seven voices resonate inside the sealed reliquary." },
  { id: "first-seed", name: "Nectar of the First Seed", chapter: 4, role: 'renewal',
    life: 60, critical: 25, ember: 30, guard: 0, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 0, trim: 1, color: 0xa0b655, enamel: 0x78893c, flavor: "The first seed found a crack in the mortar and refused the circuit." },
  { id: "thornblood", name: "Thornblood", chapter: 4, role: 'rupture',
    life: 30, critical: 20, ember: 0, guard: 0, reset: [], recharge: 0, burst: 1.95, radius: 3,
    shape: 6, trim: 2, color: 0x8fa237, enamel: 0x597023, flavor: "Every thorn turned toward the wound at the heart of the garden." },
  { id: "garden-heart", name: "Heart of the Garden", chapter: 4, role: 'ward',
    life: 45, critical: 0, ember: 0, guard: 1, reset: ["dodge"], recharge: 1.55, burst: 0, radius: 0,
    shape: 1, trim: 3, color: 0x61ac73, enamel: 0x34784c, flavor: "A green heart rests in a cage of roots that are no longer growing." },
  { id: "verdant-rebirth", name: "Verdant Rebirth", chapter: 4, role: 'renewal',
    life: 55, critical: 40, ember: 0, guard: 0, reset: ["dodge"], recharge: 1.55, burst: 0, radius: 0,
    shape: 5, trim: 1, color: 0xc4d882, enamel: 0x94ab52, flavor: "The gardener’s final proof that life must be allowed to change." },
  { id: "fallen-star", name: "Fallen Star Elixir", chapter: 5, role: 'tempo',
    life: 35, critical: 0, ember: 55, guard: 0, reset: ["nova"], recharge: 3.5, burst: 0, radius: 0,
    shape: 3, trim: 0, color: 0x9995e1, enamel: 0x6b68ac, flavor: "The astronomer caught a false star in the glass of her sextant." },
  { id: "false-firmament", name: "Tincture of the False Firmament", chapter: 5, role: 'ward',
    life: 50, critical: 0, ember: 0, guard: 1.5, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 2, trim: 0, color: 0x6c75c6, enamel: 0x4a5095, flavor: "Seven etched lines map the prison that the king called heaven." },
  { id: "astral-step", name: "Astral Step", chapter: 5, role: 'tempo',
    life: 40, critical: 0, ember: 20, guard: 0.65, reset: ["dodge","lance"], recharge: 1.55, burst: 0, radius: 0,
    shape: 5, trim: 2, color: 0xb09ce8, enamel: 0x8972b8, flavor: "A traveler marked a step between the fixed constellations." },
  { id: "starless-comet", name: "Starless Comet", chapter: 5, role: 'rupture',
    life: 35, critical: 0, ember: 0, guard: 0, reset: ["lance"], recharge: 1.05, burst: 2.2, radius: 3.6,
    shape: 1, trim: 1, color: 0xbb91d0, enamel: 0x91578e, flavor: "A tail of cold silver follows the vessel’s violet heart." },
  { id: "hollow-ambrosia", name: "Hollow Ambrosia", chapter: 6, role: 'ember',
    life: 60, critical: 40, ember: 70, guard: 0, reset: [], recharge: 0, burst: 0, radius: 0,
    shape: 0, trim: 3, color: 0xe5a950, enamel: 0xb5772a, flavor: "The king’s draught promises a whole world and leaves a hollow crown." },
  { id: "kings-last-vow", name: "The King’s Last Vow", chapter: 6, role: 'ward',
    life: 55, critical: 15, ember: 0, guard: 1.35, reset: ["dodge"], recharge: 1.55, burst: 0, radius: 0,
    shape: 4, trim: 2, color: 0xb66b4f, enamel: 0x91492d, flavor: "An iron crown was folded around a single, impossible promise." },
  { id: "choirs-end", name: "Choir’s End", chapter: 6, role: 'tempo',
    life: 40, critical: 0, ember: 40, guard: 0, reset: ["lance","nova"], recharge: 4.5, burst: 0, radius: 0,
    shape: 6, trim: 3, color: 0xc69c67, enamel: 0x99703d, flavor: "The final chord is written on a seal that will never ring again." },
  { id: "dawn-unbound", name: "Dawn Unbound", chapter: 6, role: 'rupture',
    life: 45, critical: 20, ember: 0, guard: 0, reset: ["dodge","nova"], recharge: 2.6, burst: 1.5, radius: 4,
    shape: 3, trim: 2, color: 0xf4cf87, enamel: 0xc69241, flavor: "The first light of morning enters a city that is finally free." },
] as const satisfies readonly PotionSpec[];

export type LegendaryPotionId = typeof POTION_DATA[number]['id'];
export const CRITICAL_LIFE = 0.35;
export const POTION_DROP_CHANCE = { ordinary: 0.08, elite: 0.35, boss: 1 } as const;
export interface LegendaryPotion extends RelicPower {
  id: LegendaryPotionId;
  skill: 'potion';
  chapter: number;
  role: PotionRole;
  heal: number;
  criticalBonus: number;
  ember: number;
  guard: number;
  reset: readonly ResettableSkill[];
  recharge: number;
  burst: number;
  radius: number;
  shape: number;
  trim: number;
  color: number;
  enamel: number;
  flavor: string;
  effects: readonly string[];
}
const SKILL_NAMES = { dodge: 'Ashstep', lance: 'Ember Lance', nova: 'Cinder Nova' } as const;
export const POTION_ROLES: Record<PotionRole, string> = {
  renewal: 'Renewal', ward: 'Ward', ember: 'Ember', tempo: 'Tempo', rupture: 'Rupture',
};
export const LEGENDARY_POTIONS: readonly LegendaryPotion[] = POTION_DATA.map(
  ({ id, name, chapter, role, life: heal, critical: bonus, ember, guard, reset, recharge, burst, radius, shape, trim, color, enamel, flavor }) => {
    const effects = [
      `Restore ${heal}% maximum life${bonus ? ` (${heal + bonus}% at or below 35% life)` : ''}.`,
      ember ? `Restore ${ember}% maximum ember.` : '',
      guard ? `Gain ${guard}s damage immunity; never shortens existing immunity.` : '',
      reset.length ? `Reduce ${reset.map(skill => SKILL_NAMES[skill]).join(' and ')} cooldowns by ${recharge}s.` : '',
      burst ? `${radius}m burst for ${Math.round(burst * 100)}% weapon damage; staggers non-bosses for 0.5s. Requires line of sight.` : '',
    ].filter(Boolean);
    return { id, name, skill: 'potion', chapter, role, heal: heal / 100,
      criticalBonus: bonus / 100, ember: ember / 100, guard, reset, recharge, burst, radius, shape,
      trim, color, enamel, flavor, effects, description: effects.join(' ') };
  },
);
const byId = new Map<string, LegendaryPotion>(LEGENDARY_POTIONS.map(potion => [potion.id, potion]));
export function getLegendaryPotion(power: unknown): LegendaryPotion | undefined {
  return typeof power === 'string' ? byId.get(power) : undefined;
}
export function equippedPotion(player: Player): LegendaryPotion | undefined {
  return getLegendaryPotion(player.equipment.relic?.power);
}
export function potionHealing(player: Player, potion?: LegendaryPotion): number {
  return potion ? potion.heal + (player.hp <= player.maxHp * CRITICAL_LIFE ? potion.criticalBonus : 0) : 0.6;
}
export function potionCanReach(state: GameState, enemy: Enemy, radius: number): boolean {
  const p = state.player;
  return enemy.hp > 0 && distance(p.x, p.z, enemy.x, enemy.z) <= radius + enemy.radius
    && hasLineOfSight(state.world, p, enemy, 0.1);
}

/** Exact shared full-life eligibility, avoiding accidental spending on negligible resource deficits.
 * At injured life any flask can heal. At full life a tactical flask needs a real benefit. */
/** Read actual incoming threats; harmless impact remnants, the safe hole of a ring
 * and a projectile flying away do not justify spending a full-health ward. */
export function potionWardThreat(state: GameState, duration: number): boolean {
  const p = state.player;
  if (state.enemies.some(enemy => enemy.stun < duration && potionCanReach(state, enemy, 8))) return true;
  if (state.projectiles.some(projectile => {
    if (!projectile.hostile || projectile.damage <= 0 || projectile.life <= 0) return false;
    const dx = p.x - projectile.x, dz = p.z - projectile.z;
    const speed2 = projectile.vx ** 2 + projectile.vz ** 2;
    const nearestTime = speed2 > 0 ? clamp((dx * projectile.vx + dz * projectile.vz) / speed2, 0, Math.min(duration, projectile.life)) : 0;
    const contact = { x: projectile.x + projectile.vx * nearestTime, z: projectile.z + projectile.vz * nearestTime };
    return distance(p.x, p.z, contact.x, contact.z) < projectile.radius + p.radius
      && hasLineOfSight(state.world, projectile, contact, 0.12);
  })) return true;
  return state.effects.some(effect => {
    if (!effect.hostile || effect.damage <= 0 || effect.remaining <= 0 || effect.delay >= effect.remaining) return false;
    if (effect.delay > 0) {
      const source = state.enemies.find(enemy => enemy.id === effect.sourceId && enemy.hp > 0);
      if (!source || source.stun > 0.3) return false;
    }
    if (effect.triggered && effect.interval <= 0) return false;
    const contact = Math.max(effect.delay, effect.triggered ? effect.pulse : 0, 0);
    return contact <= duration && contact < effect.remaining && inCombatFootprint(state.world, effect, p, p.radius);
  });
}

export function potionEquipBlockedReason(player: Player, item: Item): string | undefined {
  if (item.slot !== 'relic' || player.equipment.relic?.id === item.id) return undefined;
  if (!equippedPotion(player) && !getLegendaryPotion(item.power)) return undefined;
  return player.cooldowns.potion > 0.000001
    ? 'Flask recovering. Resume play to finish its cooldown before changing relics.' : undefined;
}

/** Feedback is based on actual direct gains (not the theoretical max or subsequent kills). */
export function flaskResultText(result: FlaskResult): string {
  const units = (n: number) => n < 1 ? n.toFixed(1) : String(Math.round(n));
  return [
    result.healed > 0.001 ? '+' + units(result.healed) + ' life' : '',
    result.ember > 0.001 ? '+' + units(result.ember) + ' ember' : '',
    result.ward > 0 ? result.ward + 's ward' : '',
    result.recovered > 0.001 ? '−' + result.recovered.toFixed(1) + 's skill recovery' : '',
    result.targets > 0 ? result.targets + (result.targets === 1 ? ' enemy struck' : ' enemies struck') : '',
  ].filter(Boolean).join(' · ');
}

export function potionBlockedReason(state: GameState): string | undefined {
  const p = state.player;
  if (p.potions <= 0) return 'No flasks remaining';
  if (p.hp < p.maxHp) return undefined;
  const potion = equippedPotion(p);
  if (!potion) return 'Life is full';
  if (potion.ember > 0 && p.maxMana - p.mana >= p.maxMana * 0.1) return undefined;
  if (potion.reset.some(skill => p.cooldowns[skill] >= 0.25)) return undefined;
  if (potion.burst && state.enemies.some(enemy => potionCanReach(state, enemy, potion.radius))) return undefined;
  if (potion.guard > p.invulnerable + 0.15 && potionWardThreat(state, potion.guard)) return undefined;
  return 'Life is full; no useful tactical effect';
}

/** Prefer missing native vessels, then missing earlier vessels. Never replace normal equipment,
 * leak future chapters, or create duplicate copies already carried/on the floor. */
export function availablePotionPool(state: GameState): readonly LegendaryPotion[] {
  const owned = new Set([
    ...state.player.inventory.map(item => item.power),
    ...state.loot.map(drop => drop.item?.power),
  ]);
  const missing = LEGENDARY_POTIONS.filter(potion => potion.chapter <= state.chapter && !owned.has(potion.id));
  const native = missing.filter(potion => potion.chapter === state.chapter);
  return native.length ? native : missing;
}

export function makeLegendaryPotion(potion: LegendaryPotion, level: number, id: string): Item {
  const tier = 1 + potion.chapter * 0.28 + level * 0.055;
  const stats = {
    renewal: { maxHp: Math.round(13 * tier) },
    ward: { armor: Math.round(3 * tier), maxHp: Math.round(5 * tier) },
    ember: { manaRegen: Math.round(8 * tier) / 10 },
    tempo: { moveSpeed: Math.round(25 * tier) / 1000 },
    rupture: { damage: Math.round(3 * tier) },
  }[potion.role];
  return { id, name: potion.name, slot: 'relic', rarity: 'legendary', level, power: potion.id,
    stats, description: potion.flavor };
}

export function rollLegendaryPotion(random: Random, chapter: number, level: number, id: string,
  pool = LEGENDARY_POTIONS.filter(potion => potion.chapter === chapter)): Item {
  if (!pool.length) throw new RangeError('Empty legendary flask loot pool');
  return makeLegendaryPotion(random.pick(pool), level, id);
}
