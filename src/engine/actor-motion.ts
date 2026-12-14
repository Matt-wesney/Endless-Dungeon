import { Bone, Box3, Group, Mesh, MeshStandardMaterial, Skeleton, SkinnedMesh, Sphere, Vector3 } from 'three';
import type { Actor, Enemy, Player, SkillId } from '../game/types';
import { JOINT, sculptRig, type ActorKind, type SculptedRig } from './actor-sculpt';
import type { LegendaryWeaponDefinition } from '../game/legendary-weapons';
import type { LegendaryWeaponId } from '../game/types';
import type { StarterAssetFactory } from './starter-sculpt';

const TAU = Math.PI * 2;
const clamp = (v: number, min = 0, max = 1): number => Math.max(min, Math.min(max, v));
const ease = (v: number): number => { const t = clamp(v); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const LIMBS = [
  { side: -1, hip: JOINT.hipL, knee: JOINT.kneeL, ankle: JOINT.ankleL, shoulder: JOINT.shoulderL, elbow: JOINT.elbowL, hand: JOINT.handL },
  { side: 1, hip: JOINT.hipR, knee: JOINT.kneeR, ankle: JOINT.ankleR, shoulder: JOINT.shoulderR, elbow: JOINT.elbowR, hand: JOINT.handR },
] as const;

/** One draw contains armor, articulated limbs, cloth, weapon and emissive detail. */
export class ActorVisual {
  readonly group = new Group();
  readonly body = new Group();
  private readonly mesh: SkinnedMesh;
  private readonly bones: Bone[];
  private heldWeapon: Mesh | undefined;
  private heldWeaponId: LegendaryWeaponId | undefined;
  private lastX = 0;
  private lastZ = 0;
  private gait = 0;
  private locomotion = 0;
  private initialized = false;
  private deathTime = 0;
  private previousAttack = 0;
  private previousWindup = 0;
  private windupDuration = 1;
  private attackDuration = 0.44;
  private attackFacing = 0;
  private action: SkillId = 'attack';
  private disposed = false;

  constructor(private readonly kind: ActorKind, private readonly rig: SculptedRig, material: MeshStandardMaterial) {
    this.group.name = `actor-${kind}`;
    this.body.name = 'articulated-body';
    this.group.add(this.body);
    this.bones = rig.joints.map(spec => {
      const bone = new Bone(); bone.name = spec.name; bone.position.set(...spec.position);
      if (spec.rotation) bone.rotation.set(...spec.rotation);
      return bone;
    });
    for (const [i, spec] of rig.joints.entries()) if (spec.parent >= 0) this.bones[spec.parent].add(this.bones[i]);
    this.mesh = new SkinnedMesh(rig.geometry, material);
    this.mesh.name = `${kind}-sculpt`; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.add(this.bones[JOINT.root]); this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new Skeleton(this.bones));
    // Conservative local bounds include raised weapons and crouches without
    // recomputing every deformed vertex for every render pass.
    this.mesh.boundingSphere = new Sphere(new Vector3(0, 1.25, 0), 3);
    this.mesh.boundingBox = new Box3(new Vector3(-2.3, -0.7, -2.3), new Vector3(2.3, 3.8, 2.3));
    this.body.add(this.mesh); this.group.scale.setScalar(rig.profile.scale);
    this.group.userData = { actorKind: kind, sculptTriangles: rig.triangles, articulatedJoints: rig.joints.length, surfaceDraws: 1 };
  }

  update(actor: Actor, dt: number, time: number, motion: boolean): void {
    if (this.disposed) return;
    const p = this.rig.profile;
    const delta = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const dx = this.initialized ? actor.x - this.lastX : 0;
    const dz = this.initialized ? actor.z - this.lastZ : 0;
    const distance = Math.hypot(dx, dz);
    const travel = distance < 1.5 ? distance : 0;
    this.initialized = true; this.lastX = actor.x; this.lastZ = actor.z;
    const desired = clamp(travel / Math.max(0.001, delta) / (this.kind === 'player' ? 3.6 : 1.9));
    this.locomotion += (desired - this.locomotion) * (1 - Math.exp(-delta * 13));
    this.gait += travel * TAU / (2.65 * p.scale);
    const player = this.kind === 'player' ? actor as Player & { lastAction?: SkillId } : null;
    const enemy = this.kind !== 'player' ? actor as Enemy : null;
    const windup = enemy?.windup ?? 0;
    if (windup > this.previousWindup + 0.04) this.windupDuration = windup;
    const requested = player?.lastAction;
    const combatAction = requested === 'attack' || requested === 'lance' || requested === 'nova' ? requested : null;
    // A lance can replace a longer cleave timer. The actual action ID, not only
    // a timer increase, must release its facing lock and choose the new pose.
    if (actor.attackTimer > this.previousAttack + 0.04 || (combatAction && combatAction !== this.action && actor.attackTimer > 0)) {
      this.action = combatAction ?? 'attack';
      this.attackDuration = player ? this.action === 'lance' ? 0.25 : this.action === 'nova' ? 0.36 : 0.44 : 0.35;
      this.attackFacing = actor.angle;
    }
    this.previousWindup = windup; this.previousAttack = actor.attackTimer;
    this.group.position.set(actor.x, 0.018, actor.z);
    this.group.rotation.set(0, player && this.action === 'attack' && actor.attackTimer > 0 ? this.attackFacing : actor.angle, 0);
    this.group.scale.setScalar(p.scale * (enemy?.elite && !enemy.boss ? 1.06 : 1));
    this.body.position.set(0, 0, 0); this.body.rotation.set(0, 0, 0);
    for (let i = 0; i < this.bones.length; i++) {
      const spec = this.rig.joints[i]; this.bones[i].position.set(...spec.position);
      if (spec.rotation) this.bones[i].rotation.set(...spec.rotation);
      else this.bones[i].rotation.set(0, 0, 0);
    }
    const forward = travel > 0.0001 ? (dx * Math.sin(actor.angle) + dz * Math.cos(actor.angle)) / travel : 1;
    const lateral = travel > 0.0001 ? (dx * Math.cos(actor.angle) - dz * Math.sin(actor.angle)) / travel : 0;
    this.poseLocomotion(forward, lateral, time, motion);
    if (windup > 0 && enemy) this.poseWindup(ease(1 - windup / Math.max(0.05, this.windupDuration)));
    else if (actor.attackTimer > 0) {
      const progress = clamp(1 - actor.attackTimer / this.attackDuration);
      if (player) this.posePlayerAction(progress); else this.poseEnemyStrike(progress);
    }
    if (player && player.dodgeTimer > 0) this.poseDodge(1 - player.dodgeTimer / 0.32);
    if (enemy && enemy.stun > 0 && actor.hp > 0) {
      this.bones[JOINT.chest].rotation.x -= 0.12; this.bones[JOINT.head].rotation.z += 0.12;
      this.bones[JOINT.shoulderL].rotation.x -= 0.15;
    }
    if (actor.hurtTimer > 0 && actor.hp > 0) {
      const intensity = Math.sin(clamp(actor.hurtTimer / (player ? 0.3 : 0.18)) * Math.PI) * (motion ? 1 : 0.35);
      this.bones[JOINT.spine].rotation.x -= intensity * 0.12;
      this.bones[JOINT.chest].rotation.z += intensity * (actor.id % 2 ? -0.075 : 0.075);
      this.bones[JOINT.head].rotation.x += intensity * 0.08;
    }
    if (actor.hp <= 0) {
      this.deathTime += delta;
      const fall = ease(this.deathTime / 0.65);
      this.group.rotation.x = -fall * 1.48; this.bones[JOINT.root].position.y -= fall * 0.45;
      this.bones[JOINT.kneeL].rotation.x += fall * 0.7; this.bones[JOINT.kneeR].rotation.x += fall * 0.45;
      this.bones[JOINT.shoulderR].rotation.z -= fall * 0.45; this.bones[JOINT.head].rotation.y += fall * 0.2;
    } else this.deathTime = 0;
  }

  /** Swap a single grip-bound mesh while retaining the original skeleton and motion.
   * One unarmed body is shared by every legendary identity. Held and loot art share resources. */
  setLegendaryWeapon(definition: LegendaryWeaponDefinition | undefined, factory: ActorFactory, assets: StarterAssetFactory): void {
    if (this.kind !== 'player' || this.disposed || definition?.id === this.heldWeaponId) return;
    this.heldWeapon?.removeFromParent(); this.heldWeapon = undefined;
    this.heldWeaponId = definition?.id;
    const rig = definition ? factory.unarmedPlayerRig() : this.rig;
    this.mesh.geometry = rig.geometry;
    if (definition) {
      this.heldWeapon = assets.createHeldWeapon(definition.id);
      this.bones[JOINT.weapon].add(this.heldWeapon);
    }
    this.group.userData.sculptTriangles = rig.triangles + (this.heldWeapon?.geometry.index?.count ?? 0) / 3;
    this.group.userData.surfaceDraws = definition ? 2 : 1;
  }

  weaponTip(target: Vector3, definition: LegendaryWeaponDefinition): Vector3 {
    return this.bones[JOINT.weapon].localToWorld(target.set(definition.curve, definition.length - 0.035, 0));
  }

  private poseLocomotion(forward: number, lateral: number, time: number, motion: boolean): void {
    const p = this.rig.profile, b = this.bones, amount = this.locomotion;
    const left = Math.sin(this.gait), right = Math.sin(this.gait + Math.PI);
    const sway = motion ? left * 0.018 * amount : 0;
    const breath = motion ? Math.sin(time * (this.kind === 'husk' ? 1.5 : 1.8)) * 0.006 : 0;
    b[JOINT.root].position.y += motion ? Math.abs(Math.sin(this.gait * 2)) * 0.025 * amount : 0;
    b[JOINT.root].rotation.y = left * 0.075 * amount * forward; b[JOINT.spine].rotation.z = -sway;
    b[JOINT.chest].rotation.set(p.stoop + amount * 0.07 * forward + breath, -left * 0.055 * amount * forward, sway);
    b[JOINT.head].rotation.x = -p.stoop * 0.7 - amount * 0.035; b[JOINT.head].rotation.y = lateral * amount * 0.08;
    b[JOINT.mantle].rotation.x = 0.05 + amount * 0.18 + (motion ? Math.sin(this.gait - 0.7) * 0.025 * amount : 0);
    b[JOINT.mantle].rotation.z = -lateral * amount * 0.1;
    for (const { side, hip, knee, ankle, shoulder, elbow, hand } of LIMBS) {
      const wave = side < 0 ? left : right;
      const swing = wave * p.stride * amount * forward, bend = Math.max(0, -wave) * 0.85 * amount;
      b[hip].rotation.x = swing; b[hip].rotation.z = -lateral * wave * 0.23 * amount - side * 0.025;
      b[knee].rotation.x = bend + amount * 0.055; b[ankle].rotation.x = -swing * 0.48 - bend * 0.52;
      b[shoulder].rotation.x = -swing * 0.52 - 0.09; b[shoulder].rotation.z = side * -0.095;
      b[elbow].rotation.x = -0.15 - amount * 0.16; b[hand].rotation.z = side * 0.035;
    }
    if (this.kind === 'husk') {
      b[JOINT.root].position.y -= 0.045; b[JOINT.head].rotation.z = 0.11;
      b[JOINT.shoulderL].rotation.x += 0.16; b[JOINT.elbowL].rotation.x += 0.14; b[JOINT.elbowR].rotation.x -= 0.16;
    } else if (this.kind === 'stalker') {
      b[JOINT.root].position.y -= 0.15;
      for (const joint of [JOINT.hipL, JOINT.hipR]) b[joint].rotation.x -= 0.22;
      for (const joint of [JOINT.kneeL, JOINT.kneeR]) b[joint].rotation.x += 0.49;
      for (const joint of [JOINT.ankleL, JOINT.ankleR]) b[joint].rotation.x -= 0.27;
      b[JOINT.shoulderL].rotation.x += 0.16; b[JOINT.shoulderR].rotation.x += 0.16;
    } else if (this.kind === 'acolyte') {
      b[JOINT.shoulderR].rotation.x = -0.15; b[JOINT.elbowR].rotation.x = -0.36;
      b[JOINT.shoulderL].rotation.z = 0.13; b[JOINT.elbowL].rotation.x = -0.62;
    } else if (this.kind === 'brute') {
      b[JOINT.shoulderL].rotation.z += 0.12; b[JOINT.shoulderR].rotation.z -= 0.12; b[JOINT.elbowR].rotation.x = -0.22;
    } else if (this.kind === 'boss') {
      b[JOINT.shoulderR].rotation.x = -0.13; b[JOINT.elbowR].rotation.x = -0.38; b[JOINT.shoulderL].rotation.z = 0.17;
    }
  }

  private poseWindup(progress: number): void {
    const b = this.bones, intensity = 0.3 + progress * 0.7;
    if (this.kind === 'acolyte') {
      b[JOINT.shoulderL].rotation.set(-0.9 * intensity, -0.25, 0.45); b[JOINT.elbowL].rotation.x = -0.6;
      b[JOINT.shoulderR].rotation.x = -0.35 * intensity; b[JOINT.elbowR].rotation.x = -0.8 * intensity;
      b[JOINT.weapon].rotation.x = 0.35; b[JOINT.head].rotation.x = -0.08;
    } else if (this.kind === 'brute' || this.kind === 'boss') {
      b[JOINT.chest].rotation.x = -0.12 * intensity; b[JOINT.chest].rotation.y = -0.18 * intensity;
      b[JOINT.shoulderR].rotation.set(-1.25 * intensity, -0.2, -0.18); b[JOINT.elbowR].rotation.x = -intensity;
      b[JOINT.shoulderL].rotation.set(-0.8 * intensity, 0.3, 0.25); b[JOINT.elbowL].rotation.x = -0.85 * intensity;
      b[JOINT.weapon].rotation.x = this.kind === 'boss' ? 0.1 : 0.65;
      b[JOINT.kneeL].rotation.x += 0.16 * intensity; b[JOINT.kneeR].rotation.x += 0.16 * intensity;
      b[JOINT.root].position.y -= 0.05 * intensity;
    } else if (this.kind === 'stalker') {
      b[JOINT.chest].rotation.x = 0.5; b[JOINT.root].position.y -= 0.08 * intensity;
      b[JOINT.shoulderL].rotation.x = 0.48 * intensity; b[JOINT.shoulderR].rotation.x = 0.6 * intensity;
      b[JOINT.elbowL].rotation.x = -0.85; b[JOINT.elbowR].rotation.x = -0.75; b[JOINT.head].rotation.x = -0.35;
    } else {
      b[JOINT.chest].rotation.y = -0.36 * intensity;
      b[JOINT.shoulderR].rotation.set(-0.65 * intensity, -0.55 * intensity, -0.22); b[JOINT.elbowR].rotation.x = -0.95 * intensity;
      b[JOINT.shoulderL].rotation.x = -0.32 * intensity; b[JOINT.head].rotation.y = 0.12;
    }
  }

  private posePlayerAction(progress: number): void {
    const b = this.bones;
    if (this.action === 'lance') {
      const extension = Math.sin((1 - progress) * Math.PI * 0.75);
      b[JOINT.shoulderL].rotation.set(-1.27 * extension, -0.08, 0.08); b[JOINT.elbowL].rotation.x = -0.12;
      b[JOINT.handL].rotation.x = -0.3; b[JOINT.chest].rotation.y = -0.18 * extension; b[JOINT.shoulderR].rotation.x = 0.12;
      return;
    }
    if (this.action === 'nova') {
      const release = Math.sin((1 - progress) * Math.PI * 0.85);
      b[JOINT.shoulderL].rotation.set(-0.52 * release, 0, 0.9 * release); b[JOINT.shoulderR].rotation.set(-0.52 * release, 0, -0.9 * release);
      b[JOINT.elbowL].rotation.x = b[JOINT.elbowR].rotation.x = -0.3; b[JOINT.chest].rotation.x = -0.12 * release;
      b[JOINT.root].position.y -= release * 0.055; b[JOINT.kneeL].rotation.x += release * 0.19; b[JOINT.kneeR].rotation.x += release * 0.19;
      return;
    }
    if (this.action !== 'attack') return;
    // Contact starts at 0.12 s, matching simulation. Remaining time is recovery.
    const anticipation = ease(progress / (0.12 / 0.44));
    const contact = ease((progress - 0.12 / 0.44) / 0.19);
    const recovery = ease((progress - 0.5) / 0.5), weight = 1 - recovery;
    b[JOINT.chest].rotation.y = mix(-0.36 * anticipation, 0.43, contact) * weight;
    b[JOINT.chest].rotation.x += contact * 0.085 * weight;
    b[JOINT.shoulderR].rotation.set(mix(-0.78 * anticipation, -0.27, contact) * weight - 0.09, mix(-0.65 * anticipation, 0.86, contact) * weight, -0.24 * weight);
    b[JOINT.elbowR].rotation.x = mix(-1.03 * anticipation, -0.13, contact) * weight - 0.15;
    b[JOINT.weapon].rotation.x = mix(1.35, 1.76, contact) * weight + this.rig.profile.weaponRest * recovery;
    b[JOINT.shoulderL].rotation.set(-0.4 * weight, 0.3 * weight, 0.24 * weight); b[JOINT.elbowL].rotation.x = -0.6 * weight - 0.15;
    b[JOINT.head].rotation.y = -b[JOINT.chest].rotation.y * 0.5; b[JOINT.root].rotation.y -= 0.12 * weight * anticipation;
  }

  private poseEnemyStrike(progress: number): void {
    const b = this.bones, release = 1 - ease(progress);
    if (this.kind === 'acolyte') {
      b[JOINT.shoulderL].rotation.x = -1.2 * release; b[JOINT.elbowL].rotation.x = -0.1;
      b[JOINT.shoulderR].rotation.x = -0.45 * release; b[JOINT.elbowR].rotation.x = -0.5;
    } else if (this.kind === 'brute' || this.kind === 'boss') {
      b[JOINT.chest].rotation.x = 0.32 * release; b[JOINT.chest].rotation.y = 0.18 * release;
      b[JOINT.shoulderR].rotation.set(-0.7 * release, 0.38 * release, -0.14); b[JOINT.elbowR].rotation.x = -0.05;
      b[JOINT.weapon].rotation.x = mix(this.rig.profile.weaponRest, 1.8, release); b[JOINT.root].position.y -= 0.08 * release;
      b[JOINT.kneeL].rotation.x += 0.25 * release; b[JOINT.kneeR].rotation.x += 0.25 * release;
    } else {
      b[JOINT.chest].rotation.y = 0.5 * release; b[JOINT.chest].rotation.x += 0.1 * release;
      b[JOINT.shoulderR].rotation.set(-0.38 * release, 0.85 * release, -0.18); b[JOINT.elbowR].rotation.x = -0.12;
      b[JOINT.shoulderL].rotation.x = -0.55 * release;
    }
  }

  private poseDodge(progress: number): void {
    const b = this.bones, crouch = Math.sin(clamp(progress) * Math.PI) * 0.7 + 0.3;
    b[JOINT.root].position.y -= 0.28 * crouch; b[JOINT.chest].rotation.x = 0.52 * crouch; b[JOINT.head].rotation.x = -0.3 * crouch;
    b[JOINT.hipL].rotation.x = -0.65 * crouch; b[JOINT.hipR].rotation.x = 0.25 * crouch;
    b[JOINT.kneeL].rotation.x = 1.1 * crouch; b[JOINT.kneeR].rotation.x = 0.9 * crouch;
    b[JOINT.ankleL].rotation.x = -0.5 * crouch; b[JOINT.ankleR].rotation.x = -0.3 * crouch;
    b[JOINT.shoulderL].rotation.set(-0.3, 0.2, 0.25); b[JOINT.shoulderR].rotation.set(0.2, -0.1, -0.18);
    b[JOINT.elbowL].rotation.x = -1; b[JOINT.elbowR].rotation.x = -0.85; b[JOINT.mantle].rotation.x = 0.4 * crouch;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.heldWeapon?.removeFromParent(); this.mesh.skeleton.dispose(); this.group.clear();
  }
}

/** Geometry is cached by six archetypes. Skeleton textures have per-actor lifetime. */
export class ActorFactory {
  private readonly rigs = new Map<ActorKind, SculptedRig>();
  private unarmedRig: SculptedRig | undefined;
  private readonly surface = new MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 1 });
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
    this.surface.customProgramCacheKey = () => 'articulated-voxel-surface-v2';
  }

  unarmedPlayerRig(): SculptedRig {
    if (this.disposed) throw new Error('An ActorFactory cannot create rigs after disposal.');
    return this.unarmedRig ??= sculptRig('player', true);
  }

  create(kind: ActorKind): ActorVisual {
    if (this.disposed) throw new Error('An ActorFactory cannot create actors after disposal.');
    let rig = this.rigs.get(kind);
    if (!rig) { rig = sculptRig(kind); this.rigs.set(kind, rig); }
    return new ActorVisual(kind, rig, this.surface);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const rig of this.rigs.values()) rig.geometry.dispose();
    this.rigs.clear();
    this.unarmedRig?.geometry.dispose(); this.unarmedRig = undefined; this.surface.dispose();
  }
}
