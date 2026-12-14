import type { Biome, Room, Vec2, WorldLayout } from '../game/types';
import { pressureSites } from '../game/realm-pressure';

/** Quiet, non-emissive ornament. These are presentation marks, not collision or pickups. */
export type DetailSurface = 'darkStone' | 'ash' | 'metal' | 'gold' | 'bone' | 'wood';
export interface SurfaceDetail extends Vec2 {
  surface: DetailSurface;
  kind: 'inlay' | 'wear';
  width: number; depth: number; yaw: number; tint: number;
}
type MotifPiece = readonly [DetailSurface, number, number, number, number, number, number];
type RealmCraft = { trim: DetailSurface; wear: DetailSurface; motif: readonly MotifPiece[] };

export const SURFACE_DETAIL_LIMIT = 1400;
export const SURFACE_DETAIL_Y = 0.022;
export const SURFACE_DETAIL_HEIGHT = 0.008;
export const PRESSURE_DETAIL_CLEARANCE = 0.35;

// [material, local X, local Z, width, depth, yaw, tint].
// Intentionally restrained silhouettes: none use the emissive hazard material.
const CRAFT: Record<Biome, RealmCraft> = {
  ash: { trim: 'gold', wear: 'ash', motif: [
    ['gold', -.16, 0, .065, .48, 0, .64],
    ['gold', .16, 0, .065, .48, 0, .64],
    ['bone', 0, 0, .19, .07, 0, .57],
    ['darkStone', 0, .2, .12, .075, 0, .86],
  ] },
  tide: { trim: 'metal', wear: 'darkStone', motif: [
    ['metal', -.24, 0, .055, .58, 0, .9],
    ['metal', .24, 0, .055, .58, 0, .9],
    ['metal', 0, -.17, .32, .065, 0, .83],
    ['gold', 0, .17, .32, .065, 0, .58],
    ['darkStone', 0, 0, .22, .09, 0, .8],
  ] },
  ember: { trim: 'metal', wear: 'ash', motif: [
    ['metal', 0, -.22, .53, .11, 0, .9],
    ['metal', 0, .22, .53, .11, 0, .9],
    ['metal', -.18, 0, .08, .27, 0, .8],
    ['darkStone', 0, 0, .13, .27, 0, .76],
    ['metal', .18, 0, .08, .27, 0, .8],
  ] },
  bone: { trim: 'bone', wear: 'bone', motif: [
    ['bone', -.16, 0, .12, .43, 0, .58],
    ['bone', .16, 0, .12, .43, 0, .58],
    ['darkStone', 0, -.24, .16, .08, 0, .82],
    ['darkStone', 0, .24, .16, .08, 0, .82],
    ['gold', 0, 0, .065, .22, 0, .52],
  ] },
  thorn: { trim: 'wood', wear: 'wood', motif: [
    ['wood', -.17, -.16, .055, .27, -.68, .94],
    ['wood', .17, -.16, .055, .27, .68, .94],
    ['wood', -.17, .16, .055, .27, .68, .9],
    ['wood', .17, .16, .055, .27, -.68, .9],
    ['bone', 0, 0, .08, .15, 0, .52],
  ] },
  astral: { trim: 'gold', wear: 'metal', motif: [
    ['gold', 0, -.23, .055, .19, 0, .66],
    ['gold', 0, .23, .055, .19, 0, .66],
    ['gold', -.23, 0, .055, .19, Math.PI / 2, .66],
    ['gold', .23, 0, .055, .19, Math.PI / 2, .66],
    ['metal', 0, 0, .13, .13, Math.PI / 4, .93],
  ] },
  crown: { trim: 'gold', wear: 'gold', motif: [
    ['gold', 0, .19, .51, .055, 0, .72],
    ['gold', -.2, -.05, .065, .29, -.16, .65],
    ['gold', 0, -.12, .075, .31, 0, .72],
    ['gold', .2, -.05, .065, .29, .16, .65],
    ['darkStone', 0, .06, .16, .065, 0, .78],
  ] },
};

function grain(x: number, z: number, seed: number, salt: number): number {
  let h = Math.imul(x + 137, 374761393) ^ Math.imul(z + 291, 668265263)
    ^ Math.imul(seed ^ salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function inside(room: Room, x: number, z: number, inset = 0): boolean {
  return Math.abs(x - room.x) <= room.w / 2 - inset && Math.abs(z - room.z) <= room.d / 2 - inset;
}

function tileKey(x: number, z: number): string {
  return Math.floor(x) + ':' + Math.floor(z);
}

/**
 * Static, seed-stable floor dressing. Broad paired rhythms establish a room's
 * architecture; smaller wear clusters tell how the realm was used.
 * Restrict every mark to an individual existing paving tile, reserve gameplay
 * landmarks, and cap work independently of simulation and frame rate.
 */
export function planSurfaceDetails(layout: WorldLayout, biome: Biome): SurfaceDetail[] {
  const craft = CRAFT[biome];
  const details: SurfaceDetail[] = [];
  const ornamentTiles = new Set<string>();
  const wearTiles = new Set<string>();
  const reserved = [
    { ...layout.spawn, radius: 1.4 },
    { ...layout.bossSpawn, radius: 6.1 },
    { ...layout.exit, radius: 2.8 },
    ...layout.shrines.map(s => ({ ...s, radius: 1.65 })),
    ...layout.interactables.map(s => ({ ...s, radius: 1.5 })),
    // Reserve the entire authored machinery warning ring plus a quiet margin.
    ...pressureSites(layout.chapter).map(site => ({ ...site, radius: site.radius + PRESSURE_DETAIL_CLEARANCE })),
    // Generated pillar radii vary between .60 and .75. Reserve their full envelope
    // so an architectural inlay does not disappear when only the wear seed changes.
    ...layout.obstacles.map(o => ({ ...o, radius: Math.max(.75, o.radius) + .45 })),
  ];
  // Same narrow-room precedence as regionAt; do not lay two floors over thresholds.
  const rooms = [...layout.rooms].sort((a, b) => a.w * a.d - b.w * b.d);
  const owner = (x: number, z: number) => rooms.find(room => inside(room, x, z));
  let roomCount = 0;
  function add(room: Room, detail: SurfaceDetail): boolean {
    if (details.length >= SURFACE_DETAIL_LIMIT || roomCount >= 112) return false;
    const { x, z, width, depth, yaw } = detail;
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    const ex = (c * width + s * depth) / 2, ez = (s * width + c * depth) / 2;
    const radius = Math.hypot(ex, ez);
    // Leave the existing central guide, ward and boss circles, and gates legible.
    if (Math.abs(x) < .62 + ex || reserved.some(p => Math.hypot(x - p.x, z - p.z) < p.radius + radius)) return false;
    if (!inside(room, x, z, .35 + radius) || owner(x, z) !== room) return false;
    // Stay on the dressed slab's flat top; do not bridge grout or unsupported edges.
    const tileX = Math.floor(x) + .5, tileZ = Math.floor(z) + .5;
    if (Math.abs(x - tileX) + ex > .46 || Math.abs(z - tileZ) + ez > .46) return false;
    if (!inside(room, tileX, tileZ)) return false;
    details.push(detail); roomCount++;
    return true;
  }
  function stamp(room: Room, x: number, z: number, yaw: number, piece: MotifPiece): boolean {
    const [surface, dx, dz, width, depth, angle, tint] = piece;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return add(room, { surface, kind: 'inlay', x: x + c * dx + s * dz, z: z - s * dx + c * dz,
      width, depth, yaw: yaw + angle, tint });
  }

  for (const room of rooms) {
    roomCount = 0;
    const acrossX = room.d >= room.w;
    const along = acrossX ? room.d : room.w;
    const across = acrossX ? room.w : room.d;
    const yaw = acrossX ? 0 : Math.PI / 2;
    // Broad aisles receive paired inlays; side chapels and sanctums shift them
    // toward the margins, framing the action rather than painting the combat floor.
    const lane = Math.min(across / 2 - 1.5, room.kind === 'sanctum' || room.kind === 'side' ? across * .34 : 2.5);
    for (let step = 0; step < Math.floor(along - 2); step++) {
      if (roomCount >= 76) break;
      const longitudinal = -along / 2 + 1.5 + step;
      for (const side of [-1, 1]) {
        const x = Math.floor(room.x + (acrossX ? side * lane : longitudinal)) + .5;
        const z = Math.floor(room.z + (acrossX ? longitudinal : side * lane)) + .5;
        const key = tileKey(x, z);
        if (ornamentTiles.has(key) || owner(x, z) !== room) continue;
        let added = false;
        if (step % 4 === 1) {
          // An entire emblem must be safe. Do not clip recognizable motifs at ward boundaries.
          const start = details.length, count = roomCount;
          for (const piece of craft.motif) {
            if (!stamp(room, x, z, yaw, piece)) {
              details.length = start; roomCount = count; break;
            }
          }
          added = details.length > start;
        } else if (step % 4 !== 3) {
          added = stamp(room, x, z, yaw, [craft.trim, 0, 0, .055, .62, 0, .59]);
        }
        if (added) ornamentTiles.add(key);
      }
    }
    const beforeWear = roomCount;
    // Fine chips and repair scars cluster near walls, where traffic and water
    // collect, with occasional smaller interior marks. No scatter in the protected
    // interaction zones, no per-frame particles, and no independent material allocation.
    const candidates: { ix: number; iz: number; order: number }[] = [];
    for (let iz = Math.ceil(room.z - room.d / 2); iz < room.z + room.d / 2; iz++) {
      for (let ix = Math.ceil(room.x - room.w / 2); ix < room.x + room.w / 2; ix++) {
        const x = ix + .5, z = iz + .5, key = tileKey(x, z);
        if (ornamentTiles.has(key) || wearTiles.has(key) || owner(x, z) !== room) continue;
        const edge = Math.min(room.w / 2 - Math.abs(x - room.x), room.d / 2 - Math.abs(z - room.z));
        const n = grain(ix, iz, layout.seed, 51);
        if (n > (edge < 2.25 ? .24 : .065)) continue;
        candidates.push({ ix, iz, order: grain(ix, iz, layout.seed, 191) });
      }
    }
    // Rank candidates before enforcing the cap so wear is not biased toward the
    // first scanned wall. The same coordinate hash keeps reloads stable.
    candidates.sort((a, b) => a.order - b.order || a.iz - b.iz || a.ix - b.ix);
    for (const { ix, iz } of candidates) {
      if (roomCount - beforeWear >= 36) break;
      const x = ix + .5, z = iz + .5, key = tileKey(x, z);
      const n = grain(ix, iz, layout.seed, 51);
      const angle = grain(ix, iz, layout.seed, 81) * Math.PI;
      const side = grain(ix, iz, layout.seed, 103) < .5 ? -1 : 1;
      const added = add(room, { x, z, surface: 'darkStone', kind: 'wear', width: .045 + n * .09,
        depth: .23 + grain(ix, iz, layout.seed, 133) * .25, yaw: angle, tint: .75 + n * .35 });
      if (!added) continue;
      wearTiles.add(key);
      const offset = .21;
      if (roomCount - beforeWear < 36) add(room, { x: x + Math.cos(angle) * side * offset, z: z - Math.sin(angle) * side * offset,
        surface: craft.wear, kind: 'wear', width: .075, depth: .12 + n * .3,
        yaw: angle + .28, tint: .56 + grain(ix, iz, layout.seed, 167) * .23 });
    }
  }
  return details;
}

export interface BoundaryDetailInput extends Vec2 {
  dx: number; dz: number; courses: number; edgeId: number;
}
export interface BoundaryDetail extends Vec2 {
  surface: DetailSurface; y: number; width: number; height: number; depth: number;
  yaw: number; roll: number; tint: number;
}
export const BOUNDARY_DETAIL_LIMIT = 420;

/**
 * Masons' course bands, low-wall cap joints and occasional realm-specific
 * cartouches. These fit the existing wall thickness and are not new obstacles.
 * The caller owns the chapter-wide cap and uses the same wall enumeration.
 */
export function planBoundaryDetails(edge: BoundaryDetailInput, biome: Biome, seed: number): BoundaryDetail[] {
  const { x, z, dx, dz, courses, edgeId } = edge;
  const craft = CRAFT[biome];
  const result: BoundaryDetail[] = [];
  const rear = dx < 0 || dz < 0;
  const yaw = dx ? Math.PI / 2 : 0;
  const n = grain(Math.floor(x), Math.floor(z), seed, 283 + (dx + 1) * 7 + (dz + 1));
  if (!rear) {
    // The wall's existing top is courses * .27 - .0025.
    if (edgeId % 3 === 1) result.push({ surface: craft.trim, x, z, y: courses * .27 + .004,
      width: .57, height: .012, depth: .055, yaw, roll: 0, tint: .58 + n * .08 });
    return result;
  }
  // Keep the existing buttresses and their practical lamps clear.
  if (edgeId % 7 === 0) return result;
  const faceX = x - dx * .244, faceZ = z - dz * .244;
  function face(surface: DetailSurface, tangent: number, y: number, width: number, height: number, roll: number, tint: number): void {
    result.push({ surface, x: faceX + Math.cos(yaw) * tangent, z: faceZ - Math.sin(yaw) * tangent,
      y, width, height, depth: .012, yaw, roll, tint });
  }
  if (edgeId % 5 === 2) {
    for (const [surface, tx, ty, width, height, angle, tint] of craft.motif) {
      face(surface, tx, 1.12 + ty, width, height, angle, tint);
    }
  } else if (edgeId % 3 === 1) {
    face(craft.trim, 0, .68, .54, .05, 0, .58 + n * .1);
    // A quiet offset repair tie, not an arbitrary random color on every brick.
    if (n > .55) face('darkStone', -.13, 1.48, .14, .055, 0, .81);
  }
  return result;
}
