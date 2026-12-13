import type { LegendaryPotion } from '../game/legendary-potions';
import { VoxelVolume } from './voxel';

// Authored vessel profiles, normalized from foot to shoulder. Seven silhouettes:
// globe, pear, ampoule, hexagonal decanter, reliquary, canteen and bell.
const PROFILES = [
  [0.42, 0.83, 1.00, 0.94, 0.48, 0.28],
  [0.35, 0.87, 1.00, 0.75, 0.39, 0.24],
  [0.56, 0.70, 0.72, 0.68, 0.52, 0.24],
  [0.84, 0.96, 0.96, 0.91, 0.61, 0.24],
  [0.83, 0.87, 0.88, 0.87, 0.74, 0.28],
  [0.54, 0.90, 0.96, 0.89, 0.36, 0.23],
  [0.98, 0.98, 0.78, 0.57, 0.40, 0.24],
] as const;
const WIDTHS = [0.18, 0.19, 0.105, 0.14, 0.195, 0.20, 0.19] as const;
const DEPTH = [0.90, 0.78, 0.95, 0.83, 0.58, 0.44, 0.91] as const;
const HEIGHT = [0.46, 0.50, 0.59, 0.56, 0.48, 0.44, 0.52] as const;
const METALS = [0xbc9560, 0x879d8d, 0x9d6a47, 0x7b7260, 0x7c8351, 0x9ea3b8, 0xb79556] as const;
const DARK_METALS = [0x453626, 0x293f3c, 0x463028, 0x514c40, 0x3b452b, 0x3d3b51, 0x493324] as const;
const M = { enamel: 1, metal: 2, dark: 3, stopper: 4, inlay: 5 } as const;

/** Fine-voxel opaque glazed vessels. The world mesh and inventory portrait share
 * this sculpture. Broad silhouettes and dark medallions stay legible at small sizes;
 * closures and raised fittings remain physically attached to the body. */
export function createPotionSculpt(potion: LegendaryPotion) {
  const shape = potion.shape;
  const profile = PROFILES[shape]!;
  const h = HEIGHT[shape]!, w = WIDTHS[shape]!, depth = DEPTH[shape]!;
  const volume = new VoxelVolume([-0.24, 0, -0.23], [0.24, 0.64, 0.23], 0.012);
  const cross = (x: number, z: number) => {
    const a = Math.abs(x), b = Math.abs(z / depth);
    return shape === 3 || shape === 4 ? Math.max(a, b, (a + b) * (shape === 3 ? 0.79 : 0.60)) : Math.hypot(a, b);
  };
  const bodyRadius = (t: number) => {
    const u = Math.max(0, Math.min(5, (t - 0.07) / 0.72 * 5));
    const i = Math.min(4, Math.floor(u));
    return w * (profile[i]! + (profile[i + 1]! - profile[i]!) * (u - i));
  };
  volume.fill((x, y, z) => y >= h * 0.07 && y <= h * 0.79 && cross(x, z) <= bodyRadius(y / h), M.enamel);
  // Foot, shoulder, continuous neck and broad lip.
  volume.fill((x, y, z) => y >= h * 0.025 && y <= h * 0.13 && cross(x, z) <= w * Math.max(0.52, profile[0]!), M.dark);
  volume.fill((x, y, z) => y >= h * 0.09 && y <= h * 0.15 && cross(x, z) <= bodyRadius(y / h) + 0.009, M.metal);
  volume.fill((x, y, z) => y >= h * 0.75 && y <= h * 0.91 && cross(x, z) <= w * 0.30, M.dark);
  volume.fill((x, y, z) => y >= h * 0.82 && y <= h * 0.86 && cross(x, z) <= w * 0.35, M.metal);
  volume.fill((x, y, z) => y >= h * 0.865 && y <= h * 0.925 && cross(x, z) <= w * 0.42, M.metal);
  const trim = potion.trim;
  // Four closures create real silhouette changes rather than identical recolored corks.
  if (trim === 0) {
    volume.fill((x, y, z) => ((x / (w * 0.34)) ** 2 + ((y / h - 0.938) / 0.065) ** 2 + (z / (depth * w * 0.34)) ** 2 <= 1) && y >= h * 0.90, M.metal);
    volume.fill((x, y, z) => y >= h * 0.98 && y <= h * 1.015 && cross(x, z) <= w * 0.18, M.inlay);
  } else if (trim === 1) {
    volume.fill((x, y, z) => y >= h * 0.91 && y <= h * 0.99 && cross(x, z) <= w * 0.31, M.dark);
    volume.fill((x, y, z) => y >= h * 0.96 && y <= h * 1.03 && cross(x, z) <= w * 0.22, M.metal);
  } else if (trim === 2) {
    volume.fill((x, y, z) => y >= h * 0.91 && y <= h * 1.01 && cross(x, z) <= w * 0.27, M.stopper);
    volume.fill((x, y, z) => y >= h * 0.965 && y <= h * 0.99 && cross(x, z) <= w * 0.30, M.metal);
  } else {
    volume.fill((x, y, z) => y >= h * 0.91 && y <= h * 0.97 && cross(x, z) <= w * 0.44, M.metal);
    volume.fill((x, y, z) => y >= h * 0.95 && y <= h * 1.02 && cross(x, z) <= w * 0.43 &&
      (Math.abs(Math.sin(Math.atan2(z / depth, x) * 3)) < 0.52 || cross(x, z) <= w * 0.20), M.metal);
  }
  // Four distinct fittings: raised girdle, ribbed cage, shoulder bands or double clasp.
  volume.fill((x, y, z) => {
    const t = y / h, r = cross(x, z);
    if (t < 0.16 || t > 0.76 || r < bodyRadius(t) - 0.02 || r > bodyRadius(t) + 0.012) return false;
    if (trim === 0) return Math.abs(t - 0.29) < 0.045 || Math.abs(t - 0.64) < 0.035;
    if (trim === 1) return Math.abs(Math.sin(Math.atan2(z / depth, x) * 4)) < 0.23 || Math.abs(t - 0.24) < 0.035;
    if (trim === 2) return Math.abs(t - 0.22) < 0.035 || Math.abs(t - 0.69) < 0.055;
    return Math.abs(t - 0.41) < 0.034 || Math.abs(t - 0.59) < 0.034;
  }, M.metal);
  // Dark relief medallion separates the light hallmark from every glaze, including bone and gold.
  const onPlaque = (x: number, y: number, z: number) => {
    const t = y / h, r = cross(x, z);
    if (t < 0.29 || t > 0.64 || r < bodyRadius(t) - 0.017 || r > bodyRadius(t) + 0.006 || Math.abs(z) < depth * bodyRadius(t) * 0.78) return false;
    return (Math.abs(x) / w / 0.40) ** 2 + (Math.abs(t - 0.46) / 0.175) ** 2 <= 1;
  };
  volume.fill(onPlaque, M.dark);
  volume.fill((x, y, z) => {
    if (!onPlaque(x, y, z)) return false;
    const t = y / h, u = Math.abs(x) / w, v = Math.abs(t - 0.46);
    if (potion.role === 'renewal') return (u < 0.07 && v < 0.11) || (u < 0.26 && v < 0.025);
    if (potion.role === 'ward') return u + v * 2.5 > 0.27 && u + v * 2.5 < 0.36;
    if (potion.role === 'ember') return u < (0.11 - v * 0.62) || (t < 0.45 && u < 0.23 - v * 1.2);
    if (potion.role === 'tempo') return Math.abs(u - v * 2.3) < 0.075;
    return Math.abs(u + v * 2.4 - 0.24) < 0.06 || u < 0.05;
  }, M.inlay);
  const surfaces = [
    { color: potion.enamel, roughness: 0.28, metalness: 0.06, emission: 0.035 },
    { color: METALS[potion.chapter]!, roughness: 0.32, metalness: 0.82, emission: 0 },
    { color: DARK_METALS[potion.chapter]!, roughness: 0.58, metalness: 0.76, emission: 0 },
    { color: 0x69513a, roughness: 0.92, metalness: 0.02, emission: 0 },
    { color: 0xf3df9e, roughness: 0.38, metalness: 0.58, emission: 0.13 },
  ];
  return { volume, surfaces };
}
