import { angleDifference, clamp, distance, TAU } from '../core/math';
import { hasLineOfSight } from '../core/navigation';
import type { AreaEffect, Vec2, WorldLayout } from './types';

/** Authoritative visible damage footprint, shared by damage and tactical flask readiness. */
export function inCombatFootprint(world: WorldLayout, effect: AreaEffect, point: Vec2, radius: number): boolean {
  const d = distance(point.x, point.z, effect.x, effect.z);
  if (d > effect.radius + radius || d < Math.max(0, effect.innerRadius - radius)) return false;
  if (effect.arc < TAU - 0.01) {
    const angle = Math.atan2(point.x - effect.x, point.z - effect.z);
    if (Math.abs(angleDifference(angle, effect.angle)) > effect.arc / 2) {
      // Outside the sector angle, the closest point lies on one of its radial
      // edges. Test the actual segment, including its inner/outer corners: adding
      // separate angular and radial padding otherwise hits beyond the drawn tell.
      let touchesEdge = false;
      for (let side = -1; side <= 1; side += 2) {
        const edgeAngle = effect.angle + side * effect.arc / 2;
        const ux = Math.sin(edgeAngle); const uz = Math.cos(edgeAngle);
        const projection = clamp((point.x - effect.x) * ux + (point.z - effect.z) * uz, effect.innerRadius, effect.radius);
        if (distance(point.x, point.z, effect.x + ux * projection, effect.z + uz * projection) <= radius) { touchesEdge = true; break; }
      }
      if (!touchesEdge) return false;
    }
  }
  return hasLineOfSight(world, effect, point, 0.1);
}
