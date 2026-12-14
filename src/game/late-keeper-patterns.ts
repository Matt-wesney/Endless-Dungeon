import { distance, TAU } from '../core/math';
import { hasLineOfSight, nearestWalkable } from '../core/navigation';
import type { Enemy, Vec2, WorldLayout } from './types';

export type LateKeeperChapter = 3 | 4 | 5 | 6;
interface Strike { kind: 'area'; point: Vec2; radius: number; innerRadius: number; angle: number; arc: number; delay: number; damageScale: number; linger: number }
interface Volley { kind: 'fan'; angle: number; spread: number; count: number; delay: number; speed: number; damageScale: number }
interface Rush { kind: 'charge'; angle: number; delay: number; speed: number; warnings: Vec2[]; warningRadius: number }
interface Summon { kind: 'summon'; point: Vec2; delay: number }
export type KeeperAction = Strike | Volley | Rush | Summon;
export interface LateKeeperPlan { name: string; cue: string; actions: KeeperAction[]; windup: number; cooldown: number }

/** The last king changes lessons at 65% and 30%; the other keepers at half life. */
export function lateKeeperPhase(chapter: LateKeeperChapter, fraction: number): number {
  return chapter === 6 ? fraction <= 0.30 ? 3 : fraction <= 0.65 ? 2 : 1 : fraction <= 0.50 ? 2 : 1;
}

export function isLateKeeperChapter(chapter: number): chapter is LateKeeperChapter {
  return Number.isInteger(chapter) && chapter >= 3 && chapter <= 6;
}

export const KEEPER_TRANSITION_SECONDS = 1.8;

/** A chapter-IV acolyte created without an authored encounter is a witness.
 * This identity already survives the checkpoint's encounterId convention. */
export function isOssuaryWitness(chapter: number, enemy: Pick<Enemy, 'kind' | 'encounterId'>): boolean {
  return chapter === 3 && enemy.kind === 'acolyte' && !enemy.encounterId;
}

/** The HUD describes real simulation state, never just the absence of a tell. */
export function lateKeeperStatus(enemy: Pick<Enemy, 'phase' | 'intent' | 'windup' | 'mode' | 'cooldown' | 'keeperTransition'>): string {
  const phase = ['I', 'II', 'III'][enemy.phase - 1] ?? 'I';
  const label = enemy.keeperTransition && enemy.cooldown > 0 ? 'Seal breaking'
    : enemy.mode === 'stunned' ? 'Staggered'
    : enemy.intent && (enemy.windup > 0 || enemy.mode === 'attack') ? enemy.intent
    : enemy.intent && enemy.cooldown > 0 ? 'Recovery'
    : enemy.mode === 'move' ? 'Pursuing'
    : 'Awaiting challenger';
  return 'Phase ' + phase + ' · ' + label;
}

const NAMES: Record<LateKeeperChapter, readonly [string, string, string]> = {
  3: ['Court of Witnesses', 'Silver Judgment', 'Ashen Verdict'],
  4: ['Rootfall', 'Thorn Corridor', 'Bramble Crown'],
  5: ['Meridian Volley', 'Starfall Passage', 'False Constellation'],
  6: ['Crown’s Edict', 'The Unpaid Debt', 'Mercy’s End'],
};
const CUES: Record<LateKeeperChapter, string> = { 3: 'keeper-regent', 4: 'keeper-thorns', 5: 'keeper-sentinel', 6: 'keeper-king' };

function offset(point: Vec2, angle: number, length: number): Vec2 {
  return { x: point.x + Math.sin(angle) * length, z: point.z + Math.cos(angle) * length };
}

/** A deterministic plan commits all positions and directions at warning time.
 * The engine remains responsible for damage, collision, pause and recovery. */
export function planLateKeeper(world: WorldLayout, chapter: LateKeeperChapter, sequence: number, phase: number,
  boss: Vec2 & { radius: number }, player: Vec2, angle: number, witnessesAvailable: number): LateKeeperPlan {
  const index = sequence % 3;
  const harder = phase >= 2;
  const final = phase >= 3;
  const actions: KeeperAction[] = [];
  let name = NAMES[chapter][index]!;
  const origin = { x: boss.x, z: boss.z };
  const target = { x: player.x, z: player.z };
  const area = (point: Vec2, radius: number, delay: number, damageScale: number, linger = 0, innerRadius = 0, direction = angle, arc = TAU): void => {
    const ground = nearestWalkable(world, point, 0.12, 0.7);
    if (ground) actions.push({ kind: 'area', point: ground, radius, innerRadius, angle: direction, arc, delay, damageScale, linger });
  };
  const fan = (count: number, spread: number, delay: number, direction = angle, speed = 8.5, damageScale = 0.70): void => {
    actions.push({ kind: 'fan', angle: direction, spread, count, delay, speed, damageScale });
  };
  switch (chapter) {
    case 3:
      if (index === 0) {
        // At most two living witnesses, and only the first cycle of each phase
        // can call them. Their arrival sites are the sites shown by the rings.
        let remaining = sequence === 0 ? Math.min(2, Math.max(0, witnessesAvailable)) : 0;
        for (const side of [-1, 1]) {
          if (remaining <= 0) break;
          const point = nearestWalkable(world, offset(offset(origin, angle, -1.0), angle + side * Math.PI / 2, 3.0), 0.43, 0.7);
          if (point && distance(point.x, point.z, player.x, player.z) > 2.5) {
            actions.push({ kind: 'summon', point, delay: 1.2 }); remaining--;
          }
        }
        fan(harder ? 5 : 3, 1.15, 1.65, angle, 7.6, 0.68);
      } else if (index === 1) {
        area(origin, harder ? 5.0 : 4.6, 1.05, 1.05, 0, 0, angle, Math.PI * 0.85);
        area(origin, harder ? 5.0 : 4.6, 1.7, 0.9, 0, 0, angle + Math.PI, Math.PI * 0.85);
      } else {
        area(origin, 5.8, 1.2, 0.95, 0, 2.2);
        fan(harder ? 5 : 3, 1.1, 1.95, angle, 8.3, 0.65);
      }
      break;
    case 4:
      if (index === 0) {
        area(target, 1.65, 1.05, 0.64, harder ? 2.0 : 1.5);
        area(offset(target, angle + Math.PI / 2, 3.4), 1.65, 1.45, 0.64, 1.5);
        if (harder) area(offset(target, angle - Math.PI / 2, 3.4), 1.65, 1.85, 0.64, 1.5);
      } else if (index === 1) {
        // Parallel pools leave a clear central lane even with player radius.
        for (const side of [-1, 1]) area(offset(target, angle + side * Math.PI / 2, 3.8), 1.9, 1.1, 0.62, 2.1);
        if (harder) fan(3, 0.55, 1.9, angle, 8.8, 0.62);
      } else {
        area(origin, harder ? 6.7 : 6.1, 1.15, 0.76, 1.25, 3.0);
        area(target, 1.65, 1.95, 0.84);
      }
      break;
    case 5:
      if (index === 0) {
        const count = harder ? 7 : 5, spread = 1.5;
        fan(count, spread, 1.0, angle, 7.6, 0.64);
        fan(count, spread, 1.7, angle + spread / (count - 1) / 2, 7.6, 0.64);
      } else if (index === 1) {
        // Straight charge: the union of four 2.4m rings contains the
        // swept 1.76m player-contact capsule for the entire 5.5m route.
        const travel = 5.5;
        const end = offset(origin, angle, travel);
        if (hasLineOfSight(world, origin, end, boss.radius)) {
          actions.push({ kind: 'charge', angle, delay: 1.1, speed: 10,
            warnings: [0, 1.8, 3.6, travel].map(length => offset(origin, angle, length)), warningRadius: 2.4 });
          if (harder) area(target, 1.85, 2.05, 0.82);
        } else {
          name = 'Broken Meridian';
          fan(harder ? 7 : 5, 1.4, 1.1, angle, 8.4, 0.72);
        }
      } else {
        fan(harder ? 11 : 9, TAU - 0.8, 1.15, angle, 7.2, 0.64);
        fan(harder ? 5 : 3, 0.95, 1.95, angle + 0.22, 8.2, 0.68);
      }
      break;
    case 6:
      if (index === 0) {
        area(origin, 6.3, 1.15, 1.02, 0, 2.7);
        area(origin, 4.2, 1.85, 0.9, 0, 0, angle + (harder ? Math.PI : 0), Math.PI * 0.85);
        if (final) area(origin, 8.4, 2.5, 0.86, 0, 6.4);
      } else if (index === 1) {
        area(target, 1.85, 1.05, 0.8, harder ? 1.45 : 0);
        area(offset(target, angle + Math.PI / 2, 3.6), 1.7, 1.5, 0.8);
        if (final) area(offset(target, angle - Math.PI / 2, 3.6), 1.7, 1.85, 0.8);
        fan(harder ? 5 : 3, 1.25, final ? 2.35 : 2.05, angle, 8.5, 0.62);
      } else {
        fan(harder ? 9 : 7, 1.85, 1.05, angle, 8.5, 0.68);
        area(origin, 5.4, 1.75, 0.95, 0, 2.1);
        if (final) fan(5, 1.2, 2.4, angle + 0.25, 7.8, 0.65);
      }
      break;
  }
  // A ground point may be obstructed, but an encounter always has a valid
  // fallback rather than showing a named attack with no committed action.
  if (!actions.length) fan(3, 0.85, 1.1);
  const windup = Math.max(...actions.map(action => action.delay));
  const contactEnd = Math.max(...actions.map(action => action.delay + (action.kind === 'charge' ? 0.55 : 0.35)));
  // Persistent pools may linger during recovery, but no new attack begins
  // until the committed contact sequence has finished plus a response window.
  const cooldown = Math.max(chapter === 4 ? 3.5 : 3.2, contactEnd + (harder ? 0.95 : 1.15));
  return { name, cue: CUES[chapter], actions, windup, cooldown };
}
