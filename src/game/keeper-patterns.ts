import { distance, TAU } from '../core/math';
import { nearestWalkable } from '../core/navigation';
import type { Vec2, WorldLayout } from './types';

type RealmKeeper = 1 | 2;
interface AreaStrike {
  readonly kind: 'area'; readonly point: Vec2; readonly radius: number;
  readonly delay: number; readonly damageScale: number; readonly linger: number;
  readonly innerRadius: number; readonly angle: number; readonly arc: number;
}
interface FanStrike {
  readonly kind: 'fan'; readonly count: number; readonly spread: number;
  readonly delay: number; readonly angle: number; readonly speed: number;
}
export type KeeperStrike = AreaStrike | FanStrike;
export interface KeeperPattern {
  readonly name: string; readonly cue: 'archive-keeper' | 'furnace-keeper';
  readonly cooldown: number; readonly windup: number; readonly strikes: readonly KeeperStrike[];
}
const NAMES = {
  1: ['Catalogue Flood', 'Index Volley', 'Receding Tide'],
  2: ['Cross Vent', 'Hammerfall', 'Exhaust Sweep'],
} as const;

export function keeperPatternName(chapter: number, pattern: number): string | undefined {
  if ((chapter !== 1 && chapter !== 2) || pattern < 0 || !Number.isInteger(pattern)) return undefined;
  return NAMES[chapter][pattern % 3];
}

const offset = (origin: Vec2, angle: number, meters: number): Vec2 =>
  ({ x: origin.x + Math.sin(angle) * meters, z: origin.z + Math.cos(angle) * meters });

/** An authored immutable commitment, generated once when a keeper begins its tell.
 * All targets are copies of current positions: the player can evade after reading
 * them. Bad floor positions are omitted rather than relocated across a wall.
 */
export function planKeeperPattern(world: WorldLayout, chapter: RealmKeeper, index: number,
  phaseTwo: boolean, keeper: Vec2, player: Vec2, facing: number): KeeperPattern {
  const strikes: KeeperStrike[] = [];
  const pattern = index % 3;
  const area = (point: Vec2, radius: number, delay: number, damageScale: number,
      linger = 0, innerRadius = 0, angle = facing, arc = TAU, ground = false): void => {
    const floor = ground ? nearestWalkable(world, point, 0.2, 0.9) : point;
    if (!floor) return;
    // Relocation must never pile several vents into a single inescapable spot.
    if (ground && strikes.some(strike => strike.kind === 'area'
      && Math.abs(strike.delay - delay) < 0.4 && distance(strike.point.x, strike.point.z, floor.x, floor.z) < 1.8)) return;
    strikes.push({ kind: 'area', point: { x: floor.x, z: floor.z }, radius, delay, damageScale, linger, innerRadius, angle, arc });
  };
  const fan = (count: number, spread: number, delay: number): void => {
    strikes.push({ kind: 'fan', count, spread, delay, angle: facing, speed: 7.5 });
  };
  let cooldown: number;
  if (chapter === 1) {
    if (pattern === 0) {
      // Pools occupy flank space but never track a moving Ashwarden.
      area(player, 2.0, 1.05, 0.78, 1.8, 0, facing, TAU, true);
      area(offset(player, facing + Math.PI / 2, 4.2), 1.85, 1.35, 0.72, 1.65, 0, facing, TAU, true);
      if (phaseTwo) area(offset(player, facing - Math.PI / 2, 4.2), 1.85, 1.65, 0.72, 1.65, 0, facing, TAU, true);
      cooldown = phaseTwo ? 3.9 : 3.7;
    } else if (pattern === 1) {
      fan(phaseTwo ? 7 : 5, phaseTwo ? 1.5 : 1.3, 0.95);
      area(player, 2.0, 1.65, 0.8, 1.4, 0, facing, TAU, true);
      cooldown = phaseTwo ? 3.65 : 3.8;
    } else {
      // A true annulus: standing inside its inner rim or outside the outer
      // rim avoids the first pulse. Phase two asks for a later reposition.
      area(keeper, 6.1, 1.25, 0.95, 0, 2.55);
      if (phaseTwo) area(player, 1.75, 2.05, 0.85, 0, 0, facing, TAU, true);
      cooldown = phaseTwo ? 3.7 : 3.4;
    }
  } else if (pattern === 0) {
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI / 2 + (phaseTwo ? Math.PI / 4 : 0);
      area(offset(keeper, angle, 4.4), 1.95, 1.15 + i * 0.18, 0.75, 1.4, 0, facing, TAU, true);
    }
    cooldown = phaseTwo ? 3.65 : 3.8;
  } else if (pattern === 1) {
    area(keeper, 4.4, 1.3, 1.42);
    if (phaseTwo) area(player, 1.8, 2.05, 0.85, 0, 0, facing, TAU, true);
    cooldown = phaseTwo ? 3.7 : 3.45;
  } else {
    // Two committed opposite sectors leave both lateral flanks open.
    area(keeper, 5.1, 1.1, 1.0, 0, 0, facing, Math.PI * 0.68);
    area(keeper, 5.1, 1.85, phaseTwo ? 1.05 : 0.9, 0, 0, facing + Math.PI, Math.PI * 0.68);
    cooldown = phaseTwo ? 3.55 : 3.75;
  }
  // In the unlikely case that every projected vent lies outside the floor,
  // substitute a warned centered slam, not an empty or hidden attack cycle.
  if (strikes.length === 0) area(keeper, 2.8, 1.25, 0.75);
  const windup = Math.max(...strikes.map(strike => strike.delay));
  return { name: NAMES[chapter][pattern]!, cue: chapter === 1 ? 'archive-keeper' : 'furnace-keeper',
    cooldown, windup, strikes };
}
