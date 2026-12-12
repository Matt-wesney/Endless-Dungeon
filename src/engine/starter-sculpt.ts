import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import type { StarterAssetId, WearableId } from '../game/types';
import { starterDefinition } from '../game/starter-items';
import { meshVoxels, VoxelVolume } from './voxel';
import { getLegendaryPotion, type LegendaryPotionId } from '../game/legendary-potions';
import { createPotionSculpt } from './potion-sculpt';
export type EquipmentArtId = StarterAssetId | LegendaryPotionId | WearableId;

interface Surface { color: number; roughness: number; metalness: number; emission?: number }
// Material IDs follow the one-based VoxelVolume convention. Distinct polished edges,
// worked metal, damp patina and soft goods retain their response to the scene lighting.
const M = {
  iron: 1, edge: 2, brass: 3, leather: 4, linen: 5, bronze: 6, verdigris: 7,
  ceramic: 8, amber: 9, soot: 10, copper: 11, red: 12, fireclay: 13, coal: 14,
  blueSteel: 15, stitch: 16,
} as const;
const SURFACES: readonly Surface[] = [
  { color: 0x555960, roughness: 0.65, metalness: 0.86 },
  { color: 0xc5ced0, roughness: 0.27, metalness: 0.93 },
  { color: 0xb49a61, roughness: 0.39, metalness: 0.85 },
  { color: 0x503b2c, roughness: 0.91, metalness: 0.02 },
  { color: 0x979080, roughness: 0.96, metalness: 0.0 },
  { color: 0x927048, roughness: 0.55, metalness: 0.82 },
  { color: 0x4f7971, roughness: 0.81, metalness: 0.3 },
  { color: 0x57929c, roughness: 0.31, metalness: 0.08 },
  { color: 0xe2a14c, roughness: 0.27, metalness: 0.02, emission: 0.24 },
  { color: 0x2e3031, roughness: 0.86, metalness: 0.38 },
  { color: 0xb47449, roughness: 0.46, metalness: 0.86 },
  { color: 0x783c30, roughness: 0.92, metalness: 0.01 },
  { color: 0xa17b5d, roughness: 0.94, metalness: 0.0 },
  { color: 0xe96c27, roughness: 0.76, metalness: 0.0, emission: 0.48 },
  { color: 0x526b79, roughness: 0.44, metalness: 0.9 },
  { color: 0xbaa58a, roughness: 0.95, metalness: 0.0 },
];

const abs = Math.abs;
const between = (v: number, low: number, high: number) => v >= low && v <= high;
const ring = (v: VoxelVolume, cx: number, cy: number, cz: number, radius: number, thickness: number, material: number) =>
  v.fill((x, y, z) => abs(Math.hypot(x - cx, y - cy) - radius) <= thickness && abs(z - cz) <= thickness, material);

function weaponVolume(): VoxelVolume {
  return new VoxelVolume([-0.4, -0.25, -0.12], [0.44, 1.19, 0.13], 0.014);
}
function hilt(v: VoxelVolume, trim: number, wrap: number = M.leather): void {
  v.box(0, -0.045, 0, 0.079, 0.28, 0.072, wrap, 0.013);
  // Helical overlapping wraps: cut dark valleys without random surface speckling.
  v.fill((x, y, z) => between(y, -0.17, 0.085) && abs(x) < 0.041 && abs(z) < 0.037
    && abs((y + x * 0.38 + z * 0.2 + 0.21) % 0.036 - 0.018) < 0.006, M.soot);
  for (const y of [-0.18, 0.095]) v.box(0, y, 0, 0.104, 0.035, 0.095, trim, 0.012);
  v.ellipsoid(0, -0.198, 0, 0.063, 0.04, 0.05, trim);
}

/** A blade cross-section uses a thicker spine and a physically narrowed cutting bevel.
 * The width function defines each individually authored profile rather than stretching a primitive. */
function blade(v: VoxelVolume, bottom: number, top: number,
  bounds: (y: number) => readonly [number, number], core: number, doubleEdge = true): void {
  v.fill((x, y, z) => {
    if (!between(y, bottom, top)) return false;
    const [left, right] = bounds(y);
    if (!between(x, left, right) || right <= left) return false;
    const edge = doubleEdge ? Math.min(x - left, right - x) : right - x;
    return abs(z) <= 0.010 + Math.min(0.018, Math.max(0, edge) * 0.48);
  }, core);
  v.fill((x, y, z) => {
    if (!between(y, bottom, top)) return false;
    const [left, right] = bounds(y);
    if (!between(x, left, right) || right <= left) return false;
    const edge = doubleEdge ? Math.min(x - left, right - x) : right - x;
    return edge <= 0.027 && abs(z) <= 0.010 + Math.max(0, edge) * 0.48;
  }, M.edge);
}

function vigilLongsword(): VoxelVolume {
  const v = weaponVolume();
  const width = (y: number) => 0.086 * Math.min(1, Math.max(0, (1.13 - y) / 0.22)) * (1 - 0.13 * (y - 0.17));
  blade(v, 0.145, 1.13, y => [-width(y), width(y)], M.iron);
  // Recessed fuller, with the near edge of its channel catching the key light.
  v.fill((x, y, z) => between(y, 0.24, 0.88) && abs(x) < 0.017 && abs(z) > 0.014 && abs(z) < 0.033, 0);
  v.fill((x, y, z) => between(y, 0.25, 0.85) && abs(x) > 0.015 && abs(x) < 0.026 && abs(z) < 0.028, M.blueSteel);
  hilt(v, M.brass);
  v.fill((x, y, z) => abs(x) < 0.204 && abs(y - (0.145 - 0.24 * abs(x))) < 0.026 && abs(z) < 0.043, M.iron);
  for (const x of [-0.194, 0.194]) v.ellipsoid(x, 0.10, 0, 0.03, 0.033, 0.043, M.brass);
  for (const y of [-0.107, -0.035, 0.035]) v.box(0, y, 0, 0.089, 0.015, 0.082, M.brass, 0.006);
  return v;
}

function navebreaker(): VoxelVolume {
  const v = weaponVolume();
  const bounds = (y: number): readonly [number, number] => {
    const left = -0.065 - Math.min(0.065, (y - 0.13) * 0.32) + Math.max(0, y - 0.77) * 0.12;
    const right = 0.085 + Math.min(0.145, (y - 0.13) * 0.51) - Math.max(0, y - 0.78) * 0.59;
    return [left, right];
  };
  blade(v, 0.145, 0.94, bounds, M.iron, false);
  // A wide, heavier back with two hammer marks and a clipped chisel point.
  v.fill((x, y, z) => between(y, 0.22, 0.87) && abs(x - (bounds(y)[0] + 0.045)) < 0.041 && abs(z) < 0.038, M.soot);
  for (const y of [0.52, 0.71]) v.fill((x, yy, z) => abs(yy - y) < 0.022 && x < bounds(yy)[0] + 0.035 && abs(z) < 0.06, 0);
  for (const y of [0.32, 0.44]) v.ellipsoid(-0.038, y, 0, 0.025, 0.028, 0.04, M.iron);
  hilt(v, M.iron);
  v.box(0.025, 0.13, 0, 0.255, 0.057, 0.105, M.iron, 0.015);
  v.box(0.13, 0.13, 0, 0.048, 0.064, 0.11, M.brass, 0.01);
  v.box(-0.015, -0.192, 0, 0.132, 0.066, 0.095, M.iron, 0.016);
  return v;
}

function soundingSabre(): VoxelVolume {
  const v = weaponVolume();
  const center = (y: number) => 0.02 + 0.28 * ((y - 0.16) / 0.91) ** 2;
  const width = (y: number) => 0.065 * Math.min(1, Math.max(0, (1.09 - y) / 0.22));
  blade(v, 0.15, 1.09, y => [center(y) - width(y), center(y) + width(y)], M.blueSteel, false);
  v.fill((x, y, z) => between(y, 0.26, 0.86) && abs(x - (center(y) - 0.022)) < 0.009 && abs(z) < 0.03, M.iron);
  hilt(v, M.bronze, M.leather);
  v.fill((x, y, z) => abs(z) < 0.038 && (
    (between(y, -0.17, 0.17) && abs(x - (-0.058 - 0.108 * Math.sin((y + 0.17) / 0.34 * Math.PI))) < 0.021)
    || (abs(y - 0.136) < 0.026 && between(x, -0.09, 0.15))), M.bronze);
  v.fill((x, y, z) => between(y, -0.06, 0.05) && x < -0.13 && abs(z) < 0.04 && abs(x - (-0.058 - 0.108 * Math.sin((y + 0.17) / 0.34 * Math.PI))) < 0.019, M.verdigris);
  v.ellipsoid(0.155, 0.136, 0, 0.033, 0.032, 0.043, M.brass);
  return v;
}

function shiftFalchion(): VoxelVolume {
  const v = weaponVolume();
  const bounds = (y: number): readonly [number, number] => [
    -0.075 - 0.035 * (y - 0.14) + Math.max(0, y - 0.84) * 0.64,
    0.078 + Math.min(0.1, (y - 0.14) * 0.21) - Math.max(0, y - 0.82) * 0.57,
  ];
  blade(v, 0.145, 1.07, bounds, M.blueSteel, false);
  v.fill((x, y, z) => between(y, 0.22, 0.88) && abs(x - (bounds(y)[0] + 0.02)) < 0.023 && abs(z) < 0.031, M.soot);
  v.fill((x, y, z) => between(y, 0.24, 0.82) && abs(x - (bounds(y)[1] - 0.043)) < 0.012 && abs(z) < 0.029, M.iron);
  hilt(v, M.copper, M.red);
  v.box(0.025, 0.135, 0, 0.26, 0.075, 0.105, M.soot, 0.02);
  v.box(0.025, 0.161, 0, 0.21, 0.025, 0.112, M.copper, 0.007);
  v.box(0, -0.12, 0, 0.092, 0.032, 0.09, M.copper, 0.009);
  return v;
}

function armorVolume(): VoxelVolume {
  return new VoxelVolume([-0.49, -0.44, -0.23], [0.49, 0.53, 0.23], 0.017);
}
function torsoWidth(y: number): number {
  return 0.254 + 0.068 * Math.max(0, 1 - abs(y - 0.19) / 0.45) - 0.025 * Math.max(0, -y - 0.15);
}
function torso(v: VoxelVolume, material: number): void {
  v.fill((x, y, z) => {
    if (!between(y, -0.35, 0.36) || abs(x) > torsoWidth(y)) return false;
    // Neck opening and armholes remain real voids.
    if (y > 0.23 && (abs(x) < 0.112 + (y - 0.23) * 0.33 || abs(x) > 0.29 - (y - 0.23) * 0.3)) return false;
    const r = Math.sqrt((x / torsoWidth(y)) ** 2 + (z / (0.139 + 0.025 * Math.max(0, 1 - abs(y - 0.14) / 0.4))) ** 2);
    return between(r, 0.63, 1.01);
  }, material);
}
function belt(v: VoxelVolume, strap: number, buckle: number, y: number): void {
  v.fill((x, yy, z) => abs(yy - y) < 0.034 && between(Math.sqrt((x / 0.285) ** 2 + (z / 0.156) ** 2), 0.83, 1.02), strap);
  v.box(0, y, 0.156, 0.105, 0.083, 0.038, buckle, 0.012);
  v.box(0, y, 0.173, 0.064, 0.044, 0.018, strap, 0.006);
  v.box(0, y, 0.183, 0.016, 0.052, 0.014, buckle);
}
function shoulder(v: VoxelVolume, side: number, material: number, size: number): void {
  v.fill((x, y, z) => {
    const r = ((x - side * 0.265) / size) ** 2 + ((y - 0.245) / 0.16) ** 2 + (z / 0.163) ** 2;
    return y > 0.18 && between(r, 0.45, 1);
  }, material);
}

function pilgrimJack(): VoxelVolume {
  const v = armorVolume(); torso(v, M.leather);
  // Padded chest panels, herringbone quilting and separately stitched side seams.
  v.fill((x, y, z) => between(y, -0.27, 0.245) && abs(x) < 0.244 && abs(z) > 0.075 &&
    between((x / 0.29) ** 2 + (z / 0.168) ** 2, 0.67, 1.02), M.linen);
  v.fill((x, y, z) => between(y, -0.26, 0.24) && abs(x) < 0.24 &&
    between((x / 0.29) ** 2 + (z / 0.169) ** 2, 0.83, 1.04)
    && (abs((y + x * 0.85 + 0.72) % 0.09 - 0.045) < 0.009 || abs((y - x * 0.85 + 0.72) % 0.09 - 0.045) < 0.009), M.stitch);
  for (const s of [-1, 1]) {
    shoulder(v, s, M.leather, 0.118);
    v.fill((x, y, z) => between(y, -0.27, 0.24) && abs(x - s * 0.2) < 0.013 && abs(z) > 0.10 && abs(z) < 0.136 && abs((y + 0.3) % 0.037 - 0.018) < 0.009, M.stitch);
  }
  v.fill((x, y, z) => between(y, -0.23, 0.25) && abs(x) < 0.018 && between(abs(z), 0.13, 0.174), M.leather);
  for (const y of [0.18, 0.06, -0.06]) v.box(0, y, 0.176, 0.072, 0.026, 0.027, M.brass, 0.007);
  belt(v, M.leather, M.brass, -0.245);
  return v;
}

function archiveLamellar(): VoxelVolume {
  const v = armorVolume(); torso(v, M.verdigris);
  // Offset rows of individual scales, their bottom lips stand proud of the row below.
  for (let row = 0; row < 6; row++) {
    const cy = -0.245 + row * 0.09;
    for (let col = -3; col <= 3; col++) {
      const cx = col * 0.077 + (row % 2 ? 0.033 : 0);
      if (abs(cx) > 0.264 || (row === 5 && abs(cx) < 0.105)) continue;
      const z = 0.17 * Math.sqrt(Math.max(0.09, 1 - (cx / 0.315) ** 2));
      for (const s of [-1, 1]) {
        v.box(cx, cy, s * z, 0.068, 0.098, 0.034, M.bronze, 0.012);
        v.box(cx, cy - 0.035, s * (z + 0.011), 0.062, 0.022, 0.028, M.brass, 0.008);
        v.ellipsoid(cx, cy + 0.025, s * (z + 0.018), 0.012, 0.011, 0.013, M.soot);
      }
    }
  }
  for (const s of [-1, 1]) { shoulder(v, s, M.bronze, 0.135); v.ellipsoid(s * 0.29, 0.29, 0.13, 0.04, 0.025, 0.026, M.verdigris); }
  belt(v, M.leather, M.bronze, -0.29);
  return v;
}

function diverHalfplate(): VoxelVolume {
  const v = armorVolume(); torso(v, M.leather);
  v.fill((x, y, z) => between(y, -0.24, 0.28) && abs(x) < 0.292 &&
    between(Math.sqrt((x / (0.288 + 0.022 * Math.max(0, 1 - abs(y - 0.13) / 0.35))) ** 2 + (z / 0.19) ** 2), 0.74, 1.02), M.bronze);
  // Six raised pressure ribs and vertical spine, not a texture painted onto a flat plate.
  for (let i = 0; i < 5; i++) {
    const cy = -0.19 + i * 0.096;
    v.fill((x, y, z) => abs(x) < 0.275 && abs(y - (cy + 0.048 * (abs(x) / 0.27) ** 2)) < 0.018 &&
      between((x / 0.305) ** 2 + (z / 0.204) ** 2, 0.8, 1.05), M.brass);
  }
  v.fill((x, y, z) => between(y, 0.265, 0.46) && between(Math.sqrt((x / 0.155) ** 2 + (z / 0.135) ** 2), 0.7, 1.05), M.bronze);
  v.fill((x, y, z) => between(y, 0.425, 0.46) && between(Math.sqrt((x / 0.162) ** 2 + (z / 0.142) ** 2), 0.77, 1.06), M.brass);
  for (const s of [-1, 1]) {
    shoulder(v, s, M.bronze, 0.145);
    v.fill((x, y, z) => between(y, -0.21, 0.24) && abs(x - s * (0.21 - y * 0.13)) < 0.024 && between(abs(z), 0.115, 0.18), M.leather);
    v.ellipsoid(s * 0.244, -0.11, 0.107, 0.029, 0.044, 0.027, M.verdigris);
  }
  belt(v, M.leather, M.brass, -0.29);
  return v;
}

function kilnwardCuirass(): VoxelVolume {
  const v = armorVolume(); torso(v, M.soot);
  for (let i = 0; i < 4; i++) {
    const cy = -0.18 + i * 0.12;
    const width = 0.275 + i * 0.009;
    v.fill((x, y, z) => abs(x) < width && abs(y - (cy + 0.055 * abs(x) / width)) < 0.073 &&
      between((x / width) ** 2 + (z / (0.171 + i * 0.009)) ** 2, 0.72, 1.04), M.iron);
    v.fill((x, y, z) => abs(x) < width && abs(y - (cy - 0.062 + 0.055 * abs(x) / width)) < 0.018 &&
      between((x / width) ** 2 + (z / (0.183 + i * 0.009)) ** 2, 0.8, 1.06), M.blueSteel);
    for (const s of [-1, 1]) v.ellipsoid(s * 0.18, cy + 0.04, 0.15, 0.021, 0.02, 0.029, M.copper);
  }
  shoulder(v, 1, M.iron, 0.119);
  shoulder(v, -1, M.iron, 0.19);
  v.fill((x, y, z) => x < -0.22 && y > 0.15 && between(((x + 0.285) / 0.19) ** 2 + ((y - 0.26) / 0.18) ** 2 + (z / 0.178) ** 2, 0.82, 1.03), M.copper);
  v.fill((x, y, z) => between(y, -0.23, 0.26) && abs(x) < 0.032 && between(abs(z), 0.17, 0.207), M.soot);
  for (const y of [-0.13, 0.02, 0.17]) v.ellipsoid(0, y, 0.205, 0.027, 0.022, 0.015, M.copper);
  belt(v, M.red, M.copper, -0.29);
  return v;
}

function relicVolume(): VoxelVolume {
  return new VoxelVolume([-0.32, -0.37, -0.23], [0.32, 0.38, 0.23], 0.012);
}
function hearthLantern(): VoxelVolume {
  const v = relicVolume();
  v.ellipsoid(0, -0.02, 0, 0.115, 0.155, 0.105, M.amber);
  v.ellipsoid(0, -0.1, 0, 0.064, 0.079, 0.064, M.coal);
  for (const y of [-0.192, 0.145]) {
    v.ellipsoid(0, y, 0, 0.163, 0.041, 0.146, M.bronze);
    v.fill((x, yy, z) => abs(yy - y) < 0.017 && between(Math.hypot(x, z * 1.12), 0.124, 0.163), M.brass);
  }
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    v.fill((x, y, z) => between(y, -0.183, 0.16) && Math.hypot(x - Math.cos(a) * (0.136 - 0.013 * (1 - abs(y) / 0.19)), z - Math.sin(a) * 0.122) < 0.018, M.bronze);
  }
  v.ellipsoid(0, 0.182, 0, 0.086, 0.046, 0.078, M.brass);
  ring(v, 0, 0.268, 0, 0.076, 0.016, M.iron);
  v.box(0, 0.20, 0, 0.07, 0.044, 0.06, M.brass, 0.01);
  return v;
}
function soundingWeight(): VoxelVolume {
  const v = relicVolume();
  const radius = (y: number) => y < -0.11 ? 0.157 * Math.max(0, (y + 0.32) / 0.21) : 0.157 - Math.max(0, y - 0.06) * 0.45;
  v.fill((x, y, z) => {
    const r = radius(y);
    return between(y, -0.32, 0.20) && abs(x) <= r && abs(z) <= r * 0.72 && abs(x) + abs(z) * 1.18 < r * 1.48;
  }, M.bronze);
  for (const y of [-0.09, 0.02, 0.13]) v.fill((x, yy, z) => abs(yy - y) < 0.015 && abs(x) <= radius(yy) && abs(z) <= radius(yy) * 0.72 && abs(x) + abs(z) * 1.18 < radius(yy) * 1.48, M.brass);
  v.ellipsoid(0, 0.025, 0.108, 0.059, 0.085, 0.025, M.ceramic);
  v.fill((x, y, z) => abs(x) < 0.055 && abs(y - 0.025) < 0.085 && abs(x) + abs(y - 0.025) * 0.65 < 0.064 && between(z, 0.121, 0.136), M.ceramic);
  for (const y of [-0.06, 0.045, 0.15]) v.ellipsoid(-0.101, y, 0.074, 0.023, 0.02, 0.017, M.verdigris);
  v.box(0, 0.21, 0, 0.082, 0.058, 0.072, M.bronze, 0.012);
  ring(v, 0, 0.284, 0, 0.058, 0.016, M.brass);
  return v;
}
function shiftBell(): VoxelVolume {
  const v = relicVolume();
  const r = (y: number) => 0.075 + 0.135 * ((0.13 - y) / 0.39) ** 2;
  // Open bell mouth and hanging clapper are modeled as actual void/solid geometry.
  v.fill((x, y, z) => between(y, -0.25, 0.13) && between(Math.hypot(x, z), Math.max(0, r(y) - 0.026), r(y)), M.iron);
  v.fill((x, y, z) => between(y, -0.253, -0.21) && between(Math.hypot(x, z), 0.157, 0.211), M.copper);
  v.fill((x, y, z) => between(y, -0.258, -0.172) && x > 0.04 && abs(z - x * 0.24) < 0.012, 0);
  v.ellipsoid(0, 0.125, 0, 0.079, 0.04, 0.079, M.iron);
  // The hanging stem overlaps the crown after 12 mm voxel sampling.
  v.box(0, -0.102, 0, 0.029, 0.40, 0.029, M.iron, 0.006);
  v.ellipsoid(0, -0.237, 0, 0.048, 0.061, 0.048, M.copper);
  v.box(0, 0.207, 0, 0.07, 0.15, 0.065, M.leather, 0.014);
  for (const y of [0.175, 0.23, 0.27]) v.box(0, y, 0, 0.079, 0.022, 0.074, M.red, 0.008);
  v.ellipsoid(0, 0.302, 0, 0.063, 0.034, 0.053, M.copper);
  return v;
}
function bankedCoal(): VoxelVolume {
  const v = relicVolume();
  v.box(0, 0, 0, 0.34, 0.37, 0.19, M.fireclay, 0.032);
  // Cut viewing windows front and back; the coal sits inside its own iron lattice.
  v.box(0, 0.015, 0, 0.225, 0.245, 0.22, 0, 0.018);
  v.ellipsoid(0, -0.038, 0, 0.098, 0.105, 0.073, M.soot);
  v.fill((x, y, z) => ((x + 0.022) / 0.07) ** 2 + ((y + 0.015) / 0.083) ** 2 + (z / 0.078) ** 2 < 1 &&
    (abs(y - x * 0.75) < 0.019 || abs(x + y * 0.55 + 0.018) < 0.014), M.coal);
  for (const x of [-0.16, 0.16]) v.box(x, 0, 0, 0.044, 0.38, 0.218, M.iron, 0.013);
  for (const y of [-0.18, 0.18]) v.box(0, y, 0, 0.36, 0.047, 0.219, M.iron, 0.012);
  for (const s of [-1, 1]) {
    for (const x of [-0.073, 0, 0.073]) v.box(x, 0, s * 0.105, 0.019, 0.32, 0.027, M.iron, 0.005);
    v.box(0, -0.03, s * 0.112, 0.31, 0.019, 0.026, M.copper, 0.004);
    for (const x of [-0.16, 0.16]) for (const y of [-0.15, 0.15]) v.ellipsoid(x, y, s * 0.112, 0.019, 0.018, 0.014, M.copper);
  }
  v.box(0.175, 0.11, 0, 0.048, 0.073, 0.09, M.copper, 0.009);
  v.box(-0.175, -0.02, 0, 0.041, 0.093, 0.09, M.bronze, 0.008);
  ring(v, 0, 0.27, 0, 0.067, 0.019, M.iron);
  v.box(0, 0.20, 0, 0.073, 0.041, 0.06, M.copper, 0.008);
  return v;
}

/** Wearable sculptures share the existing material/portrait pipeline. Every family
 * has an authored silhouette, trim, and construction details, not a slot glyph. */
function helmetShell(rx: number, ry: number, rz: number, material: number, hood = false): VoxelVolume {
  const v = new VoxelVolume([-0.38, -0.34, -0.34], [0.38, 0.43, 0.36], 0.014);
  v.fill((x, y, z) => {
    const r = (x / rx) ** 2 + ((y - 0.045) / ry) ** 2 + (z / rz) ** 2;
    return y > -0.25 && between(r, 0.64, 1) && !(z > 0 && abs(x) < rx * (hood ? 0.72 : 0.62) && y < 0.07 && y > -0.17);
  }, material);
  return v;
}
function vigilHelm(): VoxelVolume {
  const v = helmetShell(0.245, 0.29, 0.22, M.soot);
  v.box(0, 0.095, 0.19, 0.38, 0.062, 0.085, M.brass, 0.015);
  v.box(0, -0.065, 0.195, 0.067, 0.24, 0.08, M.iron, 0.013);
  for (const s of [-1, 1]) {
    v.box(s * 0.16, -0.105, 0.15, 0.09, 0.23, 0.13, M.iron, 0.022);
    v.box(s * 0.16, -0.19, 0.19, 0.08, 0.025, 0.035, M.brass);
  }
  for (const x of [-0.085, 0, 0.085]) v.box(x, 0.096, 0.237, 0.018, 0.04, 0.018, M.soot);
  v.fill((x,y,z) => abs(x) < 0.023 && y > 0.12 && between(((y - 0.045) / 0.304) ** 2 + (z / 0.23) ** 2, 0.88, 1.05), M.iron);
  return v;
}
function ashclothHood(): VoxelVolume {
  const v = helmetShell(0.235, 0.27, 0.213, M.linen, true);
  v.fill((x,y,z) => y < -0.13 && y > -0.31 && between((x / (0.25 - (y + 0.13) * 0.25)) ** 2 + (z / 0.23) ** 2, 0.67, 1.01) && !(z > 0 && abs(x) < 0.14), M.leather);
  v.fill((x,y,z) => y > 0.08 && abs(x) < 0.018 && between(((y-0.045)/0.28)**2+(z/0.225)**2, 0.83,1.02), M.stitch);
  for (const x of [-0.17,0.17]) v.box(x, -0.17, 0.15, 0.04, 0.16, 0.055, M.stitch, 0.009);
  return v;
}
function archiveVisor(): VoxelVolume {
  const v = helmetShell(0.26, 0.23, 0.25, M.verdigris);
  v.box(0, -0.045, 0.22, 0.42, 0.24, 0.11, M.bronze, 0.035);
  for (const x of [-0.12,0.12]) v.box(x, 0.017, 0.275, 0.14, 0.045, 0.09, 0, 0.01);
  for (const x of [-0.09,-0.03,0.03,0.09]) v.box(x,-0.105,0.275,0.023,0.065,0.10,0);
  for (const x of [-0.2,0.2]) v.ellipsoid(x, 0.06, 0.19, 0.04, 0.04, 0.04, M.brass);
  return v;
}
function kilnwardCoif(): VoxelVolume {
  const v = helmetShell(0.255, 0.285, 0.215, M.fireclay);
  for (const y of [-0.13,-0.03,0.07,0.17]) {
    v.fill((x,yy,z) => abs(yy-y-0.035*(abs(x)/0.26)**2)<0.032 && between((x/0.27)**2+((yy-0.045)/0.30)**2+(z/0.235)**2,0.79,1.04) && !(z>0&&abs(x)<0.12&&yy<0.08), M.iron);
  }
  v.box(0,0.1,0.21,0.34,0.04,0.07,M.copper,0.012);
  for (const s of [-1,1]) v.box(s*0.17,-0.13,0.12,0.095,0.22,0.12,M.soot,0.02);
  return v;
}
function bootProfile(height: number, width: number, toe: number, upper: number, sole: number): VoxelVolume {
  const v = new VoxelVolume([-0.25,-0.31,-0.26],[0.25,0.51,0.42],0.014);
  v.box(0,-0.25,0.07,width*2.12,0.075,toe+0.24,sole,0.034);
  v.ellipsoid(0,-0.16,0.08,width,0.12,toe,upper);
  v.fill((x,y,z)=>between(y,-0.18,height)&&between((x/(width*(1-0.15*y)))**2+((z+0.055)/(width*1.05))**2,0.53,1.05),upper);
  v.fill((x,y,z)=>abs(y-height)<0.026&&between((x/width)**2+((z+0.055)/(width*1.1))**2,0.58,1.12),sole);
  return v;
}
function vigilSabatons(): VoxelVolume {
  const v=bootProfile(0.27,0.134,0.28,M.soot,M.leather);
  for (const z of [0.055,0.135,0.215,0.29]) {
    v.fill((x,y,zz)=>abs(zz-z)<0.04&&y>-0.16&&y<-0.055&&between((x/0.143)**2+((y+0.16)/0.13)**2+((zz-0.08)/0.3)**2,0.58,1.1),M.iron);
  }
  v.box(0,0.08,0.066,0.18,0.28,0.09,M.iron,0.025);
  v.box(0,0.2,0.11,0.16,0.035,0.035,M.brass,0.008);
  v.box(0,0.08,0.119,0.035,0.18,0.026,M.brass,0.006);
  return v;
}
function pilgrimTreads(): VoxelVolume {
  const v=bootProfile(0.06,0.12,0.23,M.leather,M.iron);
  for (const y of [-0.06,-0.015,0.03]) {
    v.box(0,y,0.067,0.12,0.018,0.038,M.stitch,0.004);
  }
  v.box(0,-0.19,-0.135,0.23,0.07,0.12,M.iron,0.014);
  return v;
}
function soundingBoots(): VoxelVolume {
  const v=bootProfile(0.31,0.126,0.24,M.verdigris,M.leather);
  for (const y of [-0.06,0.08,0.22]) {
    v.fill((x,yy,z)=>abs(yy-y)<0.027&&between((x/0.135)**2+((z+0.055)/0.147)**2,0.68,1.1),M.leather);
    v.box(0,y,0.09,0.096,0.067,0.038,M.bronze,0.012);
    v.box(0,y,0.113,0.052,0.035,0.015,M.soot);
  }
  return v;
}
function furnaceGreaves(): VoxelVolume {
  const v=bootProfile(0.38,0.15,0.25,M.leather,M.soot);
  v.box(0,0.08,0.064,0.235,0.49,0.105,M.iron,0.045);
  v.box(0,0.09,0.126,0.044,0.43,0.038,M.copper,0.012);
  for(const x of [-0.075,0.075]) for(const y of [-0.09,0.1,0.27]) v.ellipsoid(x,y,0.124,0.021,0.021,0.019,M.copper);
  v.box(0,-0.14,0.23,0.25,0.12,0.19,M.iron,0.035);
  return v;
}
function vigilAegis(): VoxelVolume {
  const v=armorVolume(); torso(v,M.soot);
  for (let i=0;i<5;i++) {
    const cy=-0.24+i*0.098;
    v.fill((x,y,z)=>abs(y-cy-0.055*(abs(x)/0.32)**2)<0.055&&between((x/0.315)**2+(z/0.183)**2,0.70,1.03)&&!(y>0.23&&abs(x)<0.11),M.iron);
    v.fill((x,y,z)=>abs(y-cy+0.04-0.055*(abs(x)/0.32)**2)<0.013&&between((x/0.319)**2+(z/0.19)**2,0.81,1.04),M.brass);
  }
  for (const s of [-1,1]) { shoulder(v,s,M.iron,0.15); v.ellipsoid(s*0.27,0.30,0.14,0.04,0.038,0.026,M.brass); }
  belt(v,M.leather,M.brass,-0.28);
  v.ellipsoid(0,0.11,0.18,0.093,0.099,0.036,M.brass);
  v.box(0,0.125,0.218,0.085,0.075,0.018,M.soot,0.01);
  v.box(0,0.068,0.218,0.115,0.025,0.018,M.soot,0.006);
  return v;
}

const SCULPTS: Record<StarterAssetId | WearableId, () => VoxelVolume> = {
  'vigil-longsword': vigilLongsword, navebreaker, 'pilgrim-jack': pilgrimJack, 'hearth-lantern': hearthLantern,
  'sounding-sabre': soundingSabre, 'archive-lamellar': archiveLamellar, 'diver-halfplate': diverHalfplate,
  'sounding-weight': soundingWeight, 'shift-falchion': shiftFalchion, 'kilnward-cuirass': kilnwardCuirass,
  'shift-bell': shiftBell, 'banked-coal': bankedCoal,
  'vigil-helm': vigilHelm, 'vigil-aegis': vigilAegis, 'vigil-sabatons': vigilSabatons,
  'ashcloth-hood': ashclothHood, 'pilgrim-treads': pilgrimTreads, 'archive-visor': archiveVisor,
  'sounding-boots': soundingBoots, 'kilnward-coif': kilnwardCoif, 'furnace-greaves': furnaceGreaves,
};

/** Geometry and portrait share the same source, face occlusion and material data.
 * Bake per-face material parameters to keep a sculpt to one color-pass draw. */
export function createStarterGeometry(id: EquipmentArtId): BufferGeometry {
  const potion = getLegendaryPotion(id);
  const sculpt = potion ? createPotionSculpt(potion) : undefined;
  const surfaces: readonly Surface[] = sculpt?.surfaces ?? SURFACES;
  const geometry = meshVoxels(sculpt?.volume ?? SCULPTS[id as StarterAssetId | WearableId]());
  const color = geometry.getAttribute('color');
  const indices = geometry.index!;
  const materialIds = new Uint8Array(color.count);
  for (const group of geometry.groups) {
    for (let i = group.start; i < group.start + group.count; i++) materialIds[indices.getX(i)] = group.materialIndex ?? 0;
  }
  const colors = new Float32Array(color.count * 3);
  const params = new Float32Array(color.count * 3);
  const palette = surfaces.map(surface => new Color(surface.color));
  const position = geometry.getAttribute('position');
  for (let i = 0; i < color.count; i++) {
    const material = materialIds[i];
    const surface = surfaces[material];
    const c = palette[material];
    // Subtle kiln-glaze tonal variation, continuous in metres instead of cell noise.
    const glaze = potion && material === 0 ? 0.78 + 0.22 * Math.max(0, Math.min(1, position.getY(i) / 0.6)) : 1;
    const ao = color.getX(i) * glaze;
    colors.set([c.r * ao, c.g * ao, c.b * ao], i * 3);
    params.set([surface.roughness, surface.metalness, surface.emission ?? 0], i * 3);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setAttribute('surfaceParams', new Float32BufferAttribute(params, 3));
  geometry.clearGroups();
  geometry.center();
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  geometry.userData.assetId = id;
  return geometry;
}

/** Shared GPU resources are bounded to forty-nine authored IDs for the renderer lifetime.
 * Individual drops never own or dispose these materials or meshes' geometry. */
export class StarterAssetFactory {
  private readonly geometries = new Map<EquipmentArtId, BufferGeometry>();
  private readonly surface = new MeshStandardMaterial({ vertexColors: true, color: 0xffffff, roughness: 1, metalness: 1 });
  private disposed = false;

  constructor() {
    this.surface.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 surfaceParams;\nvarying vec3 vSurfaceParams;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurfaceParams = surfaceParams;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSurfaceParams;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vSurfaceParams.x;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vSurfaceParams.y;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vSurfaceParams.z;');
    };
    this.surface.customProgramCacheKey = () => 'starter-voxel-surface-v1';
  }

  create(id: EquipmentArtId): Mesh<BufferGeometry, MeshStandardMaterial> {
    if (this.disposed) throw new Error('Starter asset factory has been disposed.');
    let geometry = this.geometries.get(id);
    if (!geometry) { geometry = createStarterGeometry(id); this.geometries.set(id, geometry); }
    const mesh = new Mesh(geometry, this.surface);
    mesh.name = 'starter-loot-' + id;
    mesh.userData.sharedStarterSurface = true;
    // Small relics get a modest presentation scale; combat/pickup collision is unchanged.
    const scale = getLegendaryPotion(id) ? 1.65 : starterDefinition(id)?.slot === 'relic' ? 1.25 : 0.9;
    mesh.scale.setScalar(scale);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -geometry.boundingBox!.min.z * scale + 0.045;
    mesh.receiveShadow = true;
    return mesh;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const geometry of this.geometries.values()) geometry.dispose();
    this.geometries.clear();
    this.surface.dispose();
  }
}
