import {
  BufferGeometry, Color, Euler, Float32BufferAttribute, Matrix4, Quaternion,
  Uint16BufferAttribute, Vector3,
} from 'three';
import type { EnemyKind, WearableId } from '../game/types';
import { meshVoxels, VoxelVolume } from './voxel';

export type ActorKind = EnemyKind | 'player';
export interface WornWearables { helmet: WearableId | undefined; armor: WearableId | undefined; boots: WearableId | undefined }
type Point = readonly [number, number, number];

export const JOINT = {
  root: 0, spine: 1, chest: 2, neck: 3, head: 4,
  shoulderL: 5, elbowL: 6, handL: 7, shoulderR: 8, elbowR: 9, handR: 10,
  hipL: 11, kneeL: 12, ankleL: 13, hipR: 14, kneeR: 15, ankleR: 16,
  weapon: 17, mantle: 18,
} as const;

export interface JointSpec { name: string; parent: number; position: Point; rotation?: Point }
interface Surface { color: number; roughness: number; metalness: number; emission?: number }

export interface RigProfile {
  scale: number; hipHeight: number; hipWidth: number; shoulderWidth: number;
  torsoWidth: number; torsoDepth: number; upperArm: number; forearm: number;
  thigh: number; shin: number; armWidth: number; legWidth: number;
  chestRise: number; neckRise: number; headRise: number; skull: number;
  cell: number; stride: number; stoop: number; weaponRest: number; mantleLength: number;
}

export interface SculptedRig {
  geometry: BufferGeometry;
  joints: JointSpec[];
  profile: RigProfile;
  triangles: number;
}

const PROFILES: Record<ActorKind, RigProfile> = {
  player: { scale: 1, hipHeight: 0.98, hipWidth: 0.145, shoulderWidth: 0.335, torsoWidth: 0.3, torsoDepth: 0.19, upperArm: 0.29, forearm: 0.285, thigh: 0.43, shin: 0.42, armWidth: 0.095, legWidth: 0.125, chestRise: 0.25, neckRise: 0.19, headRise: 0.15, skull: 1, cell: 0.032, stride: 0.58, stoop: 0.025, weaponRest: 1.92, mantleLength: 0.89 },
  husk: { scale: 1, hipHeight: 0.95, hipWidth: 0.105, shoulderWidth: 0.235, torsoWidth: 0.2, torsoDepth: 0.135, upperArm: 0.34, forearm: 0.34, thigh: 0.43, shin: 0.39, armWidth: 0.061, legWidth: 0.075, chestRise: 0.23, neckRise: 0.16, headRise: 0.125, skull: 0.88, cell: 0.038, stride: 0.48, stoop: 0.22, weaponRest: 2.15, mantleLength: 0.3 },
  stalker: { scale: 1, hipHeight: 1.02, hipWidth: 0.13, shoulderWidth: 0.275, torsoWidth: 0.225, torsoDepth: 0.155, upperArm: 0.33, forearm: 0.36, thigh: 0.47, shin: 0.42, armWidth: 0.072, legWidth: 0.093, chestRise: 0.21, neckRise: 0.14, headRise: 0.13, skull: 0.9, cell: 0.035, stride: 0.72, stoop: 0.37, weaponRest: 2.43, mantleLength: 0.52 },
  acolyte: { scale: 1.04, hipHeight: 1.02, hipWidth: 0.12, shoulderWidth: 0.245, torsoWidth: 0.215, torsoDepth: 0.15, upperArm: 0.29, forearm: 0.31, thigh: 0.46, shin: 0.43, armWidth: 0.075, legWidth: 0.085, chestRise: 0.28, neckRise: 0.19, headRise: 0.16, skull: 0.91, cell: 0.037, stride: 0.4, stoop: 0.08, weaponRest: 0.12, mantleLength: 1.25 },
  brute: { scale: 1.25, hipHeight: 0.94, hipWidth: 0.2, shoulderWidth: 0.43, torsoWidth: 0.38, torsoDepth: 0.26, upperArm: 0.32, forearm: 0.31, thigh: 0.41, shin: 0.4, armWidth: 0.145, legWidth: 0.165, chestRise: 0.26, neckRise: 0.15, headRise: 0.14, skull: 0.96, cell: 0.04, stride: 0.45, stoop: 0.11, weaponRest: 1.76, mantleLength: 0.57 },
  boss: { scale: 1.72, hipHeight: 1.02, hipWidth: 0.165, shoulderWidth: 0.39, torsoWidth: 0.325, torsoDepth: 0.22, upperArm: 0.31, forearm: 0.3, thigh: 0.46, shin: 0.43, armWidth: 0.11, legWidth: 0.135, chestRise: 0.27, neckRise: 0.2, headRise: 0.16, skull: 1.02, cell: 0.034, stride: 0.43, stoop: 0.015, weaponRest: 0.5, mantleLength: 1.23 },
};

const steel = (color: number, roughness = 0.46, metalness = 0.82): Surface => ({ color, roughness, metalness });
const matte = (color: number, roughness = 0.94): Surface => ({ color, roughness, metalness: 0.015 });
const ember = (color: number, emission = 1.4): Surface => ({ color, roughness: 0.6, metalness: 0.1, emission });
const PALETTES: Record<ActorKind, Surface[]> = {
  player: [steel(0x53636e), steel(0xb8a17a, 0.43), matte(0x532b32), matte(0x1d252b), matte(0x8b8170), steel(0xbdc6c9, 0.32, 0.9), ember(0xce6835, 0.7), ember(0xffbd68, 2), steel(0x34383a, 0.66, 0.78), steel(0xb49a61, 0.39, 0.85), matte(0x979080), steel(0x927048, 0.55), steel(0x4f7971, 0.81, 0.3), steel(0xb47449, 0.46), matte(0xa17b5d), matte(0x503b2c)],
  husk: [matte(0x727669), matte(0x5a493a), matte(0x373531), matte(0x202829), matte(0xb3b39c, 0.85), steel(0x6c7778, 0.76, 0.35), ember(0x73372c, 0.35), ember(0xea9054, 1.4)],
  stalker: [steel(0x414e54, 0.66, 0.5), steel(0x82765f, 0.65), matte(0x2e3940), matte(0x172126), matte(0x8e9184), steel(0xa7b9ba, 0.35, 0.75), ember(0x507b79, 0.4), ember(0x9ccec8, 1.7)],
  acolyte: [steel(0x5a5669, 0.64, 0.22), steel(0xa59675, 0.58), matte(0x433d55), matte(0x24212d), matte(0xaba796), steel(0x99a8ad, 0.5), ember(0x8c75ba, 0.9), ember(0xbcb0ea, 1.8)],
  brute: [steel(0x444f53, 0.68), steel(0x9b7e55, 0.6), matte(0x4a3130), matte(0x242b2e), matte(0x9b998b), steel(0x919d9d, 0.56), ember(0xb45630, 0.6), ember(0xe7a35c, 1.6)],
  boss: [steel(0x59666d, 0.52), steel(0xb4a077, 0.48), matte(0x562d39), matte(0x252c32), matte(0xb3afa0, 0.82), steel(0xc0c8c5, 0.36), ember(0xc48543, 0.7), ember(0xf4cd8a, 1.8)],
};

function joints(p: RigProfile): JointSpec[] {
  return [
    { name: 'pelvis', parent: -1, position: [0, p.hipHeight, 0] },
    { name: 'lumbar', parent: JOINT.root, position: [0, 0.17, 0] },
    { name: 'chest', parent: JOINT.spine, position: [0, p.chestRise, 0] },
    { name: 'neck', parent: JOINT.chest, position: [0, p.neckRise, 0] },
    { name: 'head', parent: JOINT.neck, position: [0, p.headRise, 0.015] },
    { name: 'shoulder-left', parent: JOINT.chest, position: [-p.shoulderWidth, 0.025, 0] },
    { name: 'elbow-left', parent: JOINT.shoulderL, position: [0, -p.upperArm, 0] },
    { name: 'hand-left', parent: JOINT.elbowL, position: [0, -p.forearm, 0] },
    { name: 'shoulder-right', parent: JOINT.chest, position: [p.shoulderWidth, 0.025, 0] },
    { name: 'elbow-right', parent: JOINT.shoulderR, position: [0, -p.upperArm, 0] },
    { name: 'hand-right', parent: JOINT.elbowR, position: [0, -p.forearm, 0] },
    { name: 'hip-left', parent: JOINT.root, position: [-p.hipWidth, -0.03, 0] },
    { name: 'knee-left', parent: JOINT.hipL, position: [0, -p.thigh, 0] },
    { name: 'ankle-left', parent: JOINT.kneeL, position: [0, -p.shin, 0] },
    { name: 'hip-right', parent: JOINT.root, position: [p.hipWidth, -0.03, 0] },
    { name: 'knee-right', parent: JOINT.hipR, position: [0, -p.thigh, 0] },
    { name: 'ankle-right', parent: JOINT.kneeR, position: [0, -p.shin, 0] },
    { name: 'weapon', parent: JOINT.handR, position: [0, -0.055, 0.015], rotation: [p.weaponRest, 0, 0] },
    { name: 'mantle', parent: JOINT.chest, position: [0, 0.11, -p.torsoDepth * 0.85] },
  ];
}

interface Part { geometry: BufferGeometry; joint: number }

/** Sculpt once per archetype. The visible surface, not the volume, reaches the GPU. */
export function sculptRig(kind: ActorKind, wearables?: WornWearables): SculptedRig {
  // Enemies never receive hero equipment or its extra palette indices.
  const worn = kind === 'player' ? wearables : undefined;
  const p = PROFILES[kind];
  const skeleton = joints(p);
  const parts: Part[] = [];
  const armored = kind === 'player' || kind === 'brute' || kind === 'boss';
  const add = (joint: number, volume: VoxelVolume): void => { parts.push({ joint, geometry: meshVoxels(volume) }); };
  const volume = (min: Point, max: Point, detail = 1): VoxelVolume => new VoxelVolume(min, max, p.cell * detail);

  // A tapered ribcage, narrow waist, layered breastplate, and a separate pelvis
  // give the hero a human silhouette before trim or surface detail is added.
  const chest = volume([-0.53, -0.48, -0.36], [0.53, 0.22, 0.37])
    .ellipsoid(0, -0.1, 0, p.torsoWidth, 0.29, p.torsoDepth, 3)
    .ellipsoid(0, -0.31, 0, p.torsoWidth * 0.72, 0.16, p.torsoDepth * 0.85, 4)
    .ellipsoid(0, 0.02, -0.005, p.torsoWidth * 0.92, 0.15, p.torsoDepth * 0.9, 3);
  if (worn?.armor === 'vigil-aegis') {
    // Fitted lamellar bands follow the ribcage; they do not move shoulder joints.
    chest.ellipsoid(0, -0.07, 0.035, 0.30, 0.27, 0.20, 9);
    for (let row = 0; row < 5; row++) {
      const cy = -0.275 + row * 0.079;
      chest.fill((x,y,z) => Math.abs(y - cy - Math.abs(x) * 0.18) < 0.047
        && z > 0.035 && ((x/0.306)**2+((z-0.035)/0.207)**2) < 1.03
        && ((x/0.306)**2+((z-0.035)/0.207)**2) > 0.64, 9);
      chest.fill((x,y,z) => Math.abs(y - cy + 0.033 - Math.abs(x) * 0.18) < 0.018
        && z > 0.06 && ((x/0.31)**2+((z-0.035)/0.214)**2) < 1.05
        && ((x/0.31)**2+((z-0.035)/0.214)**2) > 0.82, 10);
    }
    chest.ellipsoid(0, 0.035, 0.228, 0.072, 0.085, 0.035, 10)
      .box(0, 0.048, 0.256, 0.065, 0.074, 0.022, 9, 0.012)
      .box(0, -0.003, 0.258, 0.105, 0.022, 0.024, 9, 0.008)
      .box(0, 0.135, 0, 0.40, 0.065, 0.29, 10, 0.023)
      .ellipsoid(0, 0.14, 0.02, 0.13, 0.085, 0.12, 4);
  } else if (armored) {
    chest.ellipsoid(0, -0.055, 0.045, p.torsoWidth * 0.99, 0.265, p.torsoDepth, 1)
      .ellipsoid(0, -0.08, 0.075, p.torsoWidth * 0.87, 0.215, p.torsoDepth * 0.9, 1)
      .fill((x, y, z) => y > -0.29 && y < 0.09 && z > p.torsoDepth * 0.66 && Math.abs(x) < 0.025 + (0.12 - y) * 0.04, 2)
      .fill((x, y, z) => z > 0.075 && Math.abs(y + 0.04 + Math.abs(x) * 0.38) < 0.023 && Math.abs(x) < p.torsoWidth * 0.86, 2);
    for (let i = 0; i < 3; i++) {
      chest.box(0, -0.28 - i * 0.049, 0.04, p.torsoWidth * (1.68 - i * 0.13), 0.045, p.torsoDepth * 1.5, 1, 0.014);
    }
    chest.box(0, 0.135, 0, p.torsoWidth * 1.4, 0.075, p.torsoDepth * 1.35, 2, 0.028)
      .ellipsoid(0, 0.14, 0.02, 0.13, 0.085, 0.12, 4);
  } else if (kind === 'husk') {
    chest.ellipsoid(0, -0.08, 0, 0.18, 0.28, 0.12, 1)
      .box(0, -0.1, 0.12, 0.042, 0.38, 0.035, 5);
    for (let i = 0; i < 5; i++) {
      const y = 0.055 - i * 0.073;
      chest.fill((x, yy, z) => Math.abs(yy - y + Math.abs(x) * 0.22) < 0.018 && Math.abs(x) < 0.19 - i * 0.008 && z > 0.02 && ((x / 0.20) ** 2 + (z / 0.15) ** 2) < 1.15, 5);
    }
    chest.ellipsoid(0.035, -0.12, 0.145, 0.045, 0.068, 0.022, 7);
  } else {
    chest.ellipsoid(0, -0.07, -0.02, p.torsoWidth * 1.04, 0.29, p.torsoDepth, 3)
      .box(-0.045, -0.1, p.torsoDepth * 0.88, 0.035, 0.46, 0.035, 2)
      .box(0.045, -0.1, p.torsoDepth * 0.88, 0.035, 0.46, 0.035, 2);
    if (kind === 'stalker') chest.ellipsoid(0, 0.035, -0.1, 0.21, 0.15, 0.14, 1)
      .box(0, -0.12, 0.14, 0.095, 0.36, 0.06, 1, 0.025);
    else chest.ellipsoid(0, -0.19, 0.17, 0.07, 0.095, 0.035, 2)
      .ellipsoid(0, -0.19, 0.195, 0.03, 0.048, 0.02, 7);
  }
  add(JOINT.chest, chest);

  const pelvis = volume([-0.45, -0.38, -0.3], [0.45, 0.16, 0.31])
    .ellipsoid(0, -0.025, 0, p.hipWidth + 0.095, 0.145, p.torsoDepth * 0.9, 3)
    .box(0, 0.045, 0, (p.hipWidth + 0.11) * 2, 0.075, p.torsoDepth * 1.9, 4, 0.025)
    .box(0, 0.04, p.torsoDepth, 0.115, 0.085, 0.045, 2, 0.015);
  if (armored) for (const side of [-1, 1]) {
    pelvis.box(side * (p.hipWidth + 0.055), -0.135, 0.04, 0.18, 0.26, p.torsoDepth * 1.7, 1, 0.045)
      .box(side * (p.hipWidth + 0.055), -0.255, 0.11, 0.16, 0.04, p.torsoDepth * 1.3, 2, 0.012);
  }
  if (kind === 'player' || kind === 'boss') pelvis.fill((x, y, z) => Math.abs(x) < 0.095 && y < -0.04 && y > -0.35 + Math.abs(x) * 0.3 && z > 0.13 && z < 0.19, 3);
  add(JOINT.root, pelvis);

  // Smaller human skulls, inset faces and authored helmets replace the previous
  // oversized head cube. Negative cells carve openings rather than painting them.
  const head = volume([-0.29, -0.24, -0.27], [0.29, 0.4, 0.29], kind === 'player' || kind === 'boss' ? 0.73 : 0.82)
    .ellipsoid(0, 0.005, -0.005, 0.14 * p.skull, 0.17 * p.skull, 0.14 * p.skull, armored ? 1 : 5)
    .ellipsoid(0, -0.105, 0.035, 0.11 * p.skull, 0.085, 0.105, armored ? 1 : 5);
  if (worn?.helmet === 'vigil-helm') {
    head.ellipsoid(0, 0.02, -0.005, 0.167, 0.196, 0.157, 9)
      .box(0, 0.042, 0.145, 0.31, 0.045, 0.075, 10, 0.012)
      .box(0, -0.056, 0.155, 0.043, 0.18, 0.047, 9, 0.009)
      .box(0, 0.157, -0.015, 0.037, 0.105, 0.21, 1, 0.011);
    for (const x of [-0.075, 0, 0.075]) head.box(x, 0.044, 0.185, 0.022, 0.032, 0.019, 9);
    for (const s of [-1,1]) head.box(s*0.125,-0.09,0.103,0.067,0.17,0.13,9,0.016)
      .box(s*0.125,-0.163,0.14,0.065,0.024,0.045,10);
    head.box(-0.067, -0.001, 0.166, 0.065, 0.022, 0.025, 8)
      .box(0.067, -0.001, 0.166, 0.065, 0.022, 0.025, 8);
  } else if (worn?.helmet === 'ashcloth-hood') {
    head.ellipsoid(0, 0.025, -0.04, 0.19, 0.22, 0.18, 11)
      .fill((x,y,z) => z > 0.075 && Math.abs(x) < 0.115 && y > -0.13 && y < 0.065, 4)
      .box(-0.057, 0.0, 0.139, 0.042, 0.022, 0.019, 8)
      .box(0.057, 0.0, 0.139, 0.042, 0.022, 0.019, 8)
      .fill((x,y,z) => Math.abs(x) < 0.017 && y > 0.10 && ((y-0.025)/0.226)**2+((z+0.04)/0.183)**2 > 0.86 && ((y-0.025)/0.226)**2+((z+0.04)/0.183)**2 < 1.08, 16);
    for (const s of [-1,1]) head.box(s*0.135,-0.128,0.038,0.076,0.18,0.19,16,0.023);
  } else if (worn?.helmet === 'archive-visor') {
    head.ellipsoid(0, 0.012, -0.015, 0.179, 0.177, 0.172, 13)
      .box(0, -0.047, 0.15, 0.30, 0.23, 0.11, 12, 0.028);
    for (const x of [-0.077,0.077]) head.box(x,0.025,0.207,0.105,0.038,0.042,4,0.008)
      .box(x,0.025,0.208,0.062,0.018,0.02,8);
    for (const x of [-0.083,-0.028,0.028,0.083]) head.box(x,-0.105,0.207,0.022,0.062,0.028,4);
    for(const s of [-1,1]) head.ellipsoid(s*0.166,0.05,0.105,0.03,0.029,0.033,10);
  } else if (worn?.helmet === 'kilnward-coif') {
    head.ellipsoid(0,0.018,-0.02,0.17,0.206,0.163,15);
    for (const cy of [-0.115,-0.037,0.04,0.12]) {
      head.fill((x,y,z) => Math.abs(y-cy-0.032*(Math.abs(x)/0.17)**2)<0.035
        && (x/0.177)**2+((y-0.018)/0.211)**2+((z+0.02)/0.173)**2<1.08
        && !(z>0.075&&Math.abs(x)<0.107&&y<0.055&&y>-0.06),9);
    }
    head.box(0,0.061,0.143,0.28,0.032,0.046,14,0.009)
      .box(-0.06,0.003,0.148,0.055,0.022,0.025,8)
      .box(0.06,0.003,0.148,0.055,0.022,0.025,8);
    for(const s of [-1,1]) head.box(s*0.128,-0.107,0.087,0.068,0.15,0.12,9,0.016)
      .ellipsoid(s*0.13,-0.04,0.153,0.02,0.02,0.02,14);
  } else if (armored) {
    head.fill((x, y, z) => z > 0.1 && Math.abs(x) < 0.128 && y > -0.025 && y < 0.025, 4)
      .box(0, 0.045, 0.128, 0.29 * p.skull, 0.035, 0.075, 2, 0.01)
      .box(0, -0.055, 0.145, 0.04, 0.19, 0.035, 2)
      .box(-0.07, 0.002, 0.142, 0.066, 0.021, 0.016, 8)
      .box(0.07, 0.002, 0.142, 0.066, 0.021, 0.016, 8);
    for (const side of [-1, 1]) head.box(side * 0.115, -0.09, 0.065, 0.05, 0.16, 0.11, 1, 0.018);
    if (kind === 'player') head.box(0, 0.13, -0.02, 0.045, 0.12, 0.23, 2, 0.014);
    if (kind === 'brute') head.box(0, -0.10, 0.125, 0.25, 0.12, 0.07, 1, 0.015)
      .fill((x, y, z) => z > 0.14 && y < -0.07 && y > -0.13 && Math.abs(x) < 0.1 && Math.sin(x * 120) > 0.35, 4);
    if (kind === 'boss') {
      head.fill((x, y, z) => y > 0.08 && y < 0.14 && Math.abs(x) < 0.2 && Math.abs(z) < 0.17, 2);
      for (const x of [-0.17, -0.085, 0, 0.085, 0.17]) {
        const height = 0.13 + (1 - Math.abs(x) / 0.18) * 0.12;
        head.fill((xx, y, z) => y > 0.11 && y < 0.11 + height && Math.abs(xx - x) < 0.027 * (1 - (y - 0.11) / (height + 0.05)) && Math.abs(z + 0.055) < 0.055, 2);
      }
    }
  } else if (kind === 'acolyte') {
    head.ellipsoid(0, 0.025, -0.045, 0.225, 0.26, 0.21, 3)
      .fill((x, y, z) => z > 0.095 && Math.abs(x) < 0.115 * (1 - Math.abs(y + 0.015) * 2) && y > -0.15 && y < 0.13, 0)
      .box(0, -0.025, 0.09, 0.18, 0.2, 0.028, 4)
      .box(-0.046, 0.0, 0.112, 0.035, 0.018, 0.012, 8)
      .box(0.046, 0.0, 0.112, 0.035, 0.018, 0.012, 8)
      .fill((x, y, z) => Math.abs(x) < 0.026 && y > 0.15 && y < 0.285 && z < 0.0 && z > -0.12, 2);
  } else {
    head.ellipsoid(-0.062, 0.03, 0.115, 0.049, 0.047, 0.049, 4)
      .ellipsoid(0.062, 0.03, 0.115, 0.049, 0.047, 0.049, 4)
      .ellipsoid(0, -0.04, 0.13, 0.025, 0.045, 0.028, 4)
      .box(-0.06, 0.026, 0.15, 0.03, 0.016, 0.015, 8)
      .box(0.06, 0.026, 0.15, 0.03, 0.016, 0.015, 8);
    if (kind === 'stalker') head.ellipsoid(0, 0.085, -0.035, 0.17, 0.15, 0.17, 1)
      .box(0, 0.02, 0.16, 0.035, 0.22, 0.06, 6, 0.012)
      .ellipsoid(0, -0.1, 0.115, 0.1, 0.055, 0.065, 4);
    else {
      head.box(0, -0.105, 0.125, 0.16, 0.035, 0.035, 4);
      for (const x of [-0.065, -0.032, 0.002, 0.037, 0.067]) head.box(x, -0.085, 0.148, 0.018, 0.035, 0.025, 5);
    }
  }
  add(JOINT.head, head);
  add(JOINT.neck, volume([-0.11, -0.08, -0.11], [0.11, 0.18, 0.12]).ellipsoid(0, 0.045, 0, 0.075, 0.15, 0.075, kind === 'husk' ? 5 : 4));

  for (const [side, shoulder, elbow, hand, hip, knee, ankle] of [
    [-1, JOINT.shoulderL, JOINT.elbowL, JOINT.handL, JOINT.hipL, JOINT.kneeL, JOINT.ankleL],
    [1, JOINT.shoulderR, JOINT.elbowR, JOINT.handR, JOINT.hipR, JOINT.kneeR, JOINT.ankleR],
  ]) {
    const a = p.armWidth;
    const upper = volume([-0.28, -p.upperArm - 0.07, -0.25], [0.28, 0.19, 0.25])
      .ellipsoid(0, -p.upperArm * 0.45, 0, a, p.upperArm * 0.62, a, kind === 'husk' ? 1 : 3);
    if (armored) {
      upper.ellipsoid(side * 0.018, 0.015, 0, a * 1.7, 0.155, a * 1.68, 1)
        .fill((x, y, z) => y > -0.045 && y < -0.012 && ((x - side * 0.018) / (a * 1.75)) ** 2 + (z / (a * 1.73)) ** 2 < 1, 2);
      if (kind === 'boss' || kind === 'brute') upper.box(side * a * 0.7, 0.10, 0, a * 1.5, 0.12, a * 2.7, 2, 0.03);
    } else if (kind === 'acolyte') upper.ellipsoid(0, -p.upperArm * 0.45, 0, a * 1.8, p.upperArm * 0.64, a * 1.65, 3);
    else if (kind === 'stalker') upper.ellipsoid(0, 0.0, -0.02, a * 1.5, 0.12, a * 1.3, 1);
    add(shoulder, upper);

    const lower = volume([-0.23, -p.forearm - 0.055, -0.21], [0.23, 0.08, 0.23])
      .ellipsoid(0, -p.forearm * 0.43, 0, a * 0.83, p.forearm * 0.61, a * 0.88, kind === 'husk' ? 1 : 4)
      .ellipsoid(0, 0, 0, a * 0.9, 0.065, a * 0.95, kind === 'husk' ? 5 : 1);
    if (armored || kind === 'stalker') lower.box(0, -p.forearm * 0.48, 0.02, a * 2.05, p.forearm * 0.68, a * 2.05, 1, a * 0.35)
      .box(0, -p.forearm * 0.79, 0.02, a * 2.1, 0.04, a * 2.1, 2, 0.013);
    if (kind === 'acolyte') lower.fill((x, y, z) => y < 0.03 && y > -p.forearm && x * x / (a * a * 4) + z * z / (a * a * 3.1) < 1 + (-y / p.forearm) * 0.9, 3)
      .box(0, -p.forearm + 0.025, 0, a * 4, 0.035, a * 3.2, 2, 0.015);
    add(elbow, lower);

    const glove = volume([-0.14, -0.18, -0.12], [0.14, 0.04, 0.15], 0.84)
      .ellipsoid(0, -0.045, 0.015, a * 0.78, 0.1, a * 0.78, kind === 'husk' ? 5 : 4)
      .box(0, -0.042, 0.04, a * 1.4, 0.09, a, armored ? 1 : 5, 0.02);
    for (let finger = 0; finger < 3; finger++) glove.ellipsoid((finger - 1) * a * 0.44, -0.11, 0.06, a * 0.20, 0.052, a * 0.22, kind === 'husk' ? 5 : 4);
    add(hand, glove);

    const leg = p.legWidth;
    const thigh = volume([-0.25, -p.thigh - 0.05, -0.24], [0.25, 0.08, 0.25])
      .ellipsoid(0, -p.thigh * 0.4, 0, leg, p.thigh * 0.62, leg * 0.95, kind === 'husk' ? 1 : 3);
    if (armored) thigh.ellipsoid(0, -p.thigh * 0.4, 0.025, leg * 1.02, p.thigh * 0.45, leg, 1)
      .box(side * leg * 0.64, -p.thigh * 0.38, 0.02, 0.035, p.thigh * 0.56, leg * 1.15, 2);
    add(hip, thigh);
    const shin = volume([-0.23, -p.shin - 0.045, -0.23], [0.23, 0.10, 0.25])
      .ellipsoid(0, -p.shin * 0.4, -0.015, leg * 0.71, p.shin * 0.61, leg * 0.79, kind === 'husk' ? 5 : 4)
      .ellipsoid(0, -0.005, 0.07, leg * 0.82, 0.085, 0.075, armored ? 2 : kind === 'husk' ? 5 : 1);
    if (worn?.boots === 'vigil-sabatons') shin.ellipsoid(0,-p.shin*0.42,0.018,leg*0.91,p.shin*0.45,leg*1.03,9)
      .box(0,-p.shin*0.42,leg*1.02,0.039,p.shin*0.68,0.033,10,0.01)
      .box(0,-0.067,0.093,0.18,0.043,0.064,10,0.015);
    else if (worn?.boots === 'pilgrim-treads') shin.ellipsoid(0,-p.shin*0.60,-0.006,leg*0.80,p.shin*0.35,leg*0.88,16)
      .box(0,-0.27,0.08,0.13,0.028,0.038,11,0.007);
    else if (worn?.boots === 'sounding-boots') {
      shin.ellipsoid(0,-p.shin*0.47,0,leg*0.92,p.shin*0.49,leg*0.96,13);
      for(const y of [-0.12,-0.24,-0.35]) shin.box(0,y,0,leg*1.94,0.041,leg*1.85,16,0.02)
        .box(0,y,0.123,0.073,0.055,0.035,12,0.011);
    } else if (worn?.boots === 'furnace-greaves') {
      shin.ellipsoid(0,-p.shin*0.43,0.035,leg*1.0,p.shin*0.47,leg*1.04,9)
        .box(0,-0.17,0.153,0.042,0.32,0.035,14,0.01);
      for(const x of [-0.073,0.073]) for(const y of [-0.083,-0.20,-0.31]) shin.ellipsoid(x,y,0.128,0.02,0.02,0.023,14);
    } else if (armored || kind === 'stalker') shin.ellipsoid(0, -p.shin * 0.4, 0.015, leg * 0.85, p.shin * 0.44, leg * 0.96, 1)
      .box(0, -p.shin * 0.4, leg * 0.91, 0.033, p.shin * 0.66, 0.028, 2);
    add(knee, shin);
    const foot = volume([-0.21, -0.115, -0.15], [0.21, 0.10, 0.34], 0.93)
      .ellipsoid(0, -0.028, 0.075, leg * 0.86, 0.075, kind === 'husk' ? 0.16 : 0.21, kind === 'husk' ? 5 : 4)
      .box(0, -0.075, 0.08, leg * 1.7, 0.04, 0.37, kind === 'husk' ? 1 : 4, 0.018);
    if (worn?.boots === 'vigil-sabatons') {
      for(let plate=0;plate<4;plate++) foot.box(0,0.006-plate*0.009,0.065+plate*0.052,leg*(1.82-plate*0.13),0.052,0.077,plate===0?10:9,0.014);
    } else if (worn?.boots === 'pilgrim-treads') {
      foot.ellipsoid(0,-0.026,0.078,leg*0.90,0.079,0.205,16);
      for(const z of [0.045,0.09,0.135]) foot.box(0,0.044,z,0.125,0.021,0.022,11,0.006);
      foot.box(0,-0.076,-0.045,0.205,0.042,0.12,1,0.012);
    } else if (worn?.boots === 'sounding-boots') {
      foot.ellipsoid(0,-0.028,0.078,leg*0.92,0.083,0.212,13)
        .box(0,0.028,0.045,0.18,0.04,0.09,16,0.015)
        .box(0,0.054,0.045,0.075,0.025,0.06,12,0.007);
    } else if (worn?.boots === 'furnace-greaves') {
      foot.ellipsoid(0,-0.018,0.15,leg*0.95,0.081,0.16,9)
        .box(0,0.041,0.16,0.04,0.036,0.13,14,0.008);
    } else if (armored) for (let plate = 0; plate < 3; plate++) foot.box(0, 0.003 - plate * 0.01, 0.07 + plate * 0.065, leg * (1.62 - plate * 0.13), 0.047, 0.09, plate === 0 ? 2 : 1, 0.015);
    add(ankle, foot);
  }

  // Drapery is a shaped surface with readable folds and a restrained torn hem.
  // It is a single cached part, articulated from the upper back.
  if (p.mantleLength > 0) {
    const length = p.mantleLength;
    const width = kind === 'boss' ? 0.49 : kind === 'acolyte' ? 0.4 : p.shoulderWidth * 0.97;
    const cape = volume([-0.58, -length - 0.03, -0.38], [0.58, 0.07, 0.08], kind === 'boss' || kind === 'player' ? 1.12 : 1.18)
      .fill((x, y, z) => {
        const t = Math.max(0, -y / length);
        const half = width * (0.84 + t * 0.16);
        const surface = -0.035 - t * 0.16 + Math.cos(x * 21) * (0.017 + t * 0.017);
        const hem = -length + 0.045 * (0.5 + Math.sin(x * 31 + 0.8));
        return y <= 0.035 && y > hem && Math.abs(x) < half && Math.abs(z - surface) < 0.027;
      }, 3)
      .fill((x, y, z) => {
        const t = Math.max(0, -y / length);
        const half = width * (0.84 + t * 0.16);
        const surface = -0.035 - t * 0.16 + Math.cos(x * 21) * (0.017 + t * 0.017);
        return y < 0 && y > -length + 0.08 && Math.abs(Math.abs(x) - (half - 0.035)) < 0.018 && Math.abs(z - surface) < 0.032;
      }, kind === 'husk' ? 4 : 2);
    add(JOINT.mantle, cape);
  }
  if (kind === 'acolyte') {
    const robe = volume([-0.44, -0.94, -0.34], [0.44, 0.06, 0.35], 1.08).fill((x, y, z) => {
      const t = Math.max(0, -y / 0.9);
      const r = 0.22 + t * 0.15;
      const radial = Math.sqrt((x / r) ** 2 + (z / (r * 0.76)) ** 2);
      const folds = Math.sin(Math.atan2(z, x) * 9) * 0.05;
      return y < 0.035 && y > -0.87 + 0.04 * Math.cos(x * 18) && radial < 1 + folds && radial > 0.77 + folds && !(z > 0.05 && Math.abs(x) < 0.08 && y < -0.3);
    }, 3);
    add(JOINT.root, robe);
  }

  const weapon = volume([-0.48, -0.28, -0.20], [0.48, kind === 'acolyte' ? 1.6 : kind === 'boss' ? 1.5 : 1.25, 0.21], kind === 'player' ? 0.75 : 0.9);
  if (kind === 'acolyte') {
    weapon.box(0, 0.56, 0, 0.055, 1.65, 0.055, 4)
      .box(0, 1.20, 0, 0.075, 0.4, 0.07, 2)
      .fill((x, y, z) => Math.abs(z) < 0.04 && Math.abs(Math.hypot(x, y - 1.31) - 0.17) < 0.035 && y > 1.16, 2)
      .ellipsoid(0, 1.31, 0, 0.045, 0.10, 0.045, 8);
  } else if (kind === 'brute') {
    weapon.box(0, 0.4, 0, 0.09, 1.22, 0.09, 4)
      .box(0, 0.92, 0, 0.63, 0.28, 0.31, 1, 0.055)
      .box(-0.28, 0.92, 0, 0.09, 0.32, 0.35, 2, 0.024)
      .box(0.28, 0.92, 0, 0.09, 0.32, 0.35, 2, 0.024);
  } else if (kind === 'boss') {
    weapon.box(0, 0.54, 0, 0.075, 1.6, 0.075, 4)
      .box(0, 1.23, 0, 0.09, 0.45, 0.09, 2)
      .fill((x, y, z) => Math.abs(z) < 0.055 && y > 1.03 && y < 1.38 && Math.abs(x) < 0.32 - Math.abs(y - 1.16) * 0.65 && (Math.abs(x) > 0.13 || y > 1.23), 2)
      .ellipsoid(0, 1.2, 0, 0.065, 0.14, 0.06, 7);
  } else if (kind === 'stalker') {
    weapon.box(0, 0.03, 0, 0.06, 0.24, 0.06, 4)
      .fill((x, y, z) => y > 0.11 && y < 0.73 && Math.abs(z) < 0.022 && Math.abs(x - Math.sin((y - 0.1) * 2.6) * 0.11) < 0.06 * (1 - (y - 0.1) / 0.76), 6);
  } else {
    const length = kind === 'husk' ? 0.64 : 1.05;
    weapon.box(0, 0.02, 0, 0.065, 0.29, 0.065, 4)
      .box(0, 0.16, 0, kind === 'husk' ? 0.2 : 0.32, 0.045, 0.09, 2, 0.012)
      .fill((x, y, z) => y > 0.17 && y < length && Math.abs(z) < 0.026 && Math.abs(x) < 0.085 * Math.min(1, (length - y) / 0.16), 6)
      .box(0, 0.52, -0.026, 0.022, kind === 'husk' ? 0.2 : 0.59, 0.02, 1)
      .ellipsoid(0, -0.14, 0, 0.055, 0.06, 0.04, 2);
  }
  add(JOINT.weapon, weapon);
  if (kind === 'stalker') {
    const claw = volume([-0.16, -0.43, -0.08], [0.16, 0.02, 0.16], 0.9);
    for (const x of [-0.075, 0, 0.075]) claw.fill((xx, y, z) => y < -0.07 && y > -0.37 && Math.abs(xx - x) < 0.018 && Math.abs(z - (0.055 - y * 0.15)) < 0.022, 6);
    add(JOINT.handL, claw);
  }

  const geometry = mergeRigidParts(parts, skeleton, PALETTES[kind]);
  return { geometry, joints: skeleton, profile: p, triangles: (geometry.index?.count ?? 0) / 3 };
}

/** Rigid part weights retain voxel topology while joints animate in one draw. */
function mergeRigidParts(parts: Part[], specs: JointSpec[], palette: Surface[]): BufferGeometry {
  const transforms: Matrix4[] = [];
  for (const spec of specs) {
    const matrix = new Matrix4().compose(new Vector3(...spec.position), new Quaternion().setFromEuler(new Euler(...(spec.rotation ?? [0, 0, 0]))), new Vector3(1, 1, 1));
    if (spec.parent >= 0) matrix.premultiply(transforms[spec.parent]);
    transforms.push(matrix);
  }
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], params: number[] = [];
  const skinIndices: number[] = [], skinWeights: number[] = [], indices: number[] = [];
  const paletteColors = palette.map(surface => new Color(surface.color));
  for (const part of parts) {
    const geometry = part.geometry;
    geometry.applyMatrix4(transforms[part.joint]);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const occlusion = geometry.getAttribute('color');
    const sourceIndices = geometry.index!;
    const materialIds = new Uint8Array(position.count);
    for (const group of geometry.groups) for (let i = group.start; i < group.start + group.count; i++) materialIds[sourceIndices.getX(i)] = group.materialIndex ?? 0;
    const offset = positions.length / 3;
    for (let i = 0; i < position.count; i++) {
      const material = materialIds[i];
      const color = paletteColors[material];
      const surface = palette[material];
      const ao = occlusion.getX(i);
      positions.push(position.getX(i), position.getY(i), position.getZ(i));
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      colors.push(color.r * ao, color.g * ao, color.b * ao);
      params.push(surface.roughness, surface.metalness, surface.emission ?? 0);
      skinIndices.push(part.joint, 0, 0, 0);
      skinWeights.push(1, 0, 0, 0);
    }
    for (let i = 0; i < sourceIndices.count; i++) indices.push(offset + sourceIndices.getX(i));
    geometry.dispose();
  }
  const result = new BufferGeometry();
  result.setAttribute('position', new Float32BufferAttribute(positions, 3));
  result.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  result.setAttribute('color', new Float32BufferAttribute(colors, 3));
  result.setAttribute('surfaceParams', new Float32BufferAttribute(params, 3));
  result.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndices, 4));
  result.setAttribute('skinWeight', new Float32BufferAttribute(skinWeights, 4));
  result.setIndex(indices);
  result.computeBoundingBox();
  result.computeBoundingSphere();
  result.userData = { jointCount: specs.length, sculptedParts: parts.length, triangles: indices.length / 3 };
  return result;
}
