import { distance } from '../core/math';
import { hasLineOfSight } from '../core/navigation';
import type { Vec2, WorldLayout } from './types';

export type PressureKind = 'archive-pressure' | 'furnace-pressure';
export interface PressureSite extends Vec2 {
  readonly id: string; readonly kind: PressureKind; readonly name: string;
  readonly radius: number; readonly warning: number; readonly damage: number;
  readonly recharge: number; readonly color: number;
}

// Stable authored sites on existing floor. They are not collision obstacles and
// never change the checkpoint or encounter identifiers in older saves.
const archive = (id: string, name: string, x: number, z: number): PressureSite =>
  ({ id, kind: 'archive-pressure', name, x, z, radius: 1.65, warning: 1.4, damage: 18, recharge: 8, color: 0x80e4e6 });
const furnace = (id: string, name: string, x: number, z: number): PressureSite =>
  ({ id, kind: 'furnace-pressure', name, x, z, radius: 1.8, warning: 1.5, damage: 23, recharge: 8.5, color: 0xffa365 });

const ARCHIVE: readonly PressureSite[] = Object.freeze([
  archive('c2-pressure-roster', 'Leaking census drain', -3.5, 9),
  archive('c2-pressure-stacks', 'Inkbound sluice', -16, 1),
  archive('c2-pressure-index', 'Bronze index outlet', 16, 1),
  archive('c2-pressure-causeway', 'Upper causeway drain', -8, -18),
]);
const FURNACE: readonly PressureSite[] = Object.freeze([
  furnace('c3-pressure-roster', 'Roster exhaust', -4, 10),
  furnace('c3-pressure-crucible', 'Quenched crucible vent', -18, -5),
  furnace('c3-pressure-workshop', 'Workshop exhaust', 17, 0),
  furnace('c3-pressure-gallery', 'Gallery relief valve', 8, -15),
]);
const NONE: readonly PressureSite[] = Object.freeze([]);

export function pressureSites(chapter: number): readonly PressureSite[] {
  return chapter === 1 ? ARCHIVE : chapter === 2 ? FURNACE : NONE;
}

/** Fixed-step proximity mechanism, independent of rendering and random rolls.
 * Reset on chapter entry, checkpoint retry and load: no hidden resumed attack.
 * Only a nearby visible player can prime a site; once warned, its location is
 * committed. Returning later always requires a new complete warning.
 */
export class RealmPressure {
  private readonly recharge = new Map<string, number>();

  reset(): void { this.recharge.clear(); }

  tick(world: WorldLayout, player: Vec2, dt: number): PressureSite[] {
    const ready: PressureSite[] = [];
    for (const site of pressureSites(world.chapter)) {
      const remaining = Math.max(0, (this.recharge.get(site.id) ?? 0) - dt);
      if (remaining > 0) { this.recharge.set(site.id, remaining); continue; }
      this.recharge.delete(site.id);
      if (distance(site.x, site.z, player.x, player.z) > site.radius + 0.65
          || !hasLineOfSight(world, site, player, 0.1)) continue;
      this.recharge.set(site.id, site.warning + site.recharge);
      ready.push(site);
    }
    return ready;
  }
}
