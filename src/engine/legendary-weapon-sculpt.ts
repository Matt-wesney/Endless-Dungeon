import type { LegendaryWeaponDefinition } from '../game/legendary-weapons';
import { VoxelVolume } from './voxel';

// IDs 9–14 are deliberately outside the actor's original eight-material palette.
const M = { steel: 9, edge: 10, trim: 11, grip: 12, rune: 13, core: 14 };
export function legendarySurfaces(def: LegendaryWeaponDefinition) {
  return [
    { color: 0x343b46, roughness: 0.55, metalness: 0.86, emission: 0 },
    { color: 0xc5c9cb, roughness: 0.26, metalness: 0.95, emission: 0 },
    { color: 0xa38b63, roughness: 0.40, metalness: 0.85, emission: 0 },
    { color: 0x2a2328, roughness: 0.93, metalness: 0.03, emission: 0 },
    { color: def.color, roughness: 0.39, metalness: 0.35, emission: 1.5 },
    { color: def.accent, roughness: 0.32, metalness: 0.22, emission: 2.1 },
  ];
}

/** Authored blade profiles in weapon-joint space, shared by held, dropped and portrait art. */
export function legendaryWeaponVolume(def: LegendaryWeaponDefinition): VoxelVolume {
  const v = new VoxelVolume([-0.48, -0.26, -0.15], [0.48, 1.46, 0.15], 0.016);
  const abs = Math.abs;
  const bladeStart = 0.16;
  const tAt = (y: number) => (y - bladeStart) / (def.length - bladeStart);
  const center = (t: number) => def.curve * t * t;
  const profile = (t: number) => {
    const tip = Math.max(0, Math.min(1, (1 - t) / (def.id === 'furnaceheart' ? 0.13 : 0.21)));
    if (def.id === 'bellrender') return def.width * (0.88 + 0.12 * Math.sin(t * Math.PI)) * tip;
    if (def.id === 'furnaceheart') return def.width * (0.62 + 0.38 * t) * tip;
    if (def.id === 'marrows-due') return def.width * (0.72 + 0.28 * Math.sin(t * Math.PI)) * tip;
    if (def.id === 'thornwake') return def.width * (0.80 + 0.20 * Math.cos(t * 8 * Math.PI)) * tip;
    if (def.id === 'crownfall') return def.width * (0.75 + 0.25 * Math.cos(t * 5 * Math.PI) ** 2) * tip;
    return def.width * (1 - 0.26 * t) * tip;
  };
  const blade = (x: number, y: number, z: number) => {
    const t = tAt(y);
    if (t < 0 || t > 1) return false;
    const w = profile(t), u = abs(x - center(t));
    return u <= w && abs(z) <= 0.016 + 0.039 * Math.max(0, 1 - u / Math.max(w, 0.001));
  };
  v.box(0, -0.036, 0, 0.083, 0.31, 0.083, M.grip, 0.014);
  for (let y = -0.17; y <= 0.08; y += 0.045) v.box(0, y, 0, 0.093, 0.020, 0.091, M.trim, 0.010);
  v.ellipsoid(0, -0.21, 0, 0.067, 0.041, 0.055, M.trim);
  v.box(0, 0.13, 0, def.guard, 0.065, 0.115, M.trim, 0.018);
  // Swept guard arms, plus a central setting that physically joins the blade.
  for (const side of [-1, 1]) {
    v.fill((x, y, z) => x * side > 0 && abs(x) <= def.guard * 0.52
      && abs(y - (0.13 + abs(x) * (def.id === 'marrows-due' ? -0.34 : 0.34))) <= 0.027
      && abs(z) < 0.048, M.trim);
  }
  v.box(0, 0.18, 0, 0.126, 0.12, 0.116, M.steel, 0.018);
  v.fill(blade, M.steel);
  v.fill((x, y, z) => blade(x, y, z) && profile(tAt(y)) - abs(x - center(tAt(y))) < 0.037, M.edge);
  // Inlaid central channels rather than oversized glowing cubes.
  v.fill((x, y, z) => blade(x, y, z) && abs(z) >= 0.031 && abs(x - center(tAt(y))) < 0.018
    && tAt(y) > 0.08 && tAt(y) < 0.87, M.rune);
  for (let i = 1; i <= 6; i++) {
    const t = i / 8, y = bladeStart + t * (def.length - bladeStart);
    v.fill((x, yy, z) => blade(x, yy, z) && abs(z) > 0.021 && abs(yy - y) < 0.017
      && abs(x - center(tAt(yy))) < Math.min(profile(tAt(yy)) * 0.70, 0.052), M.core);
  }
  if (def.id === 'thornwake' || def.id === 'crownfall') {
    for (let i = 1; i <= 5; i++) {
      const t = i / 7, y = bladeStart + t * (def.length - bladeStart), w = profile(t), c = center(t);
      for (const side of [-1, 1]) v.fill((x, yy, z) => {
        const u = (x - c) * side - w + 0.025;
        return u >= 0 && u < 0.075 && abs(z) <= 0.026 && abs(yy - y + u * 0.55) < 0.045 * (1 - u / 0.075);
      }, M.trim);
    }
  }
  v.ellipsoid(0, 0.14, 0.059, 0.044, 0.052, 0.021, M.core);
  v.ellipsoid(0, 0.14, -0.059, 0.044, 0.052, 0.021, M.core);
  return v;
}
