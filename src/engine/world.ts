import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide,
  Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  Object3D, PlaneGeometry, PointLight, RingGeometry, ShaderMaterial, TorusGeometry,
} from 'three';
import type { Chapter, WorldLayout } from '../game/types';
import { pressureSites } from '../game/realm-pressure';
import { createMaterials, type MaterialSet } from './materials';
import { hash3, meshVoxels, VoxelVolume } from './voxel';
import { chamferedCell, dressedSlab } from './geometry';
import { RealmLandmarks } from './world-landmarks';
import { planSurfaceDetails, planBoundaryDetails, SURFACE_DETAIL_Y, SURFACE_DETAIL_HEIGHT, BOUNDARY_DETAIL_LIMIT } from './surface-details';
import { OpeningAtmosphere, type AtmosphereQuality, type LandmarkAtmosphereAnchor } from './atmosphere';

interface Block {
  x: number; y: number; z: number; sx: number; sy: number; sz: number;
  ry: number; rz: number; tint: number;
}
type MaterialName = Exclude<keyof MaterialSet, 'dispose'>;
interface LightSource { light: PointLight; base: number; phase: number }

const PORTAL_VERTEX = `varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const PORTAL_FRAGMENT = `
varying vec2 vUv;
uniform float time;
uniform float portalStrength;
uniform vec3 tint;
void main(){
 vec2 p=(vUv-.5)*2.; float r=length(p); float a=atan(p.y,p.x);
 float rim=exp(-pow((r-.82)*18.,2.));
 float curls=pow(max(0.,sin(a*7.+r*22.-time*1.8)),5.)*.24;
 float heart=exp(-r*4.)*.65;
 float aperture=1.-smoothstep(.75,1.,r);
 float energy=(rim+curls*(1.-r)+heart)*aperture;
 gl_FragColor=vec4(tint*(energy*2.2+.02),energy*portalStrength*.82);
}`;

/** Chapter geometry generated from exactly the same floor plan used by collision. */
export class WorldVisual {
  readonly group = new Group();
  readonly materials: MaterialSet;
  readonly shrineCores = new Map<string, Mesh>();
  readonly lights: LightSource[] = [];
  private readonly lightAnchors: { x: number; y: number; z: number; phase: number }[] = [];
  readonly portal: Mesh;
  readonly portalMaterial: ShaderMaterial;
  private readonly geometries = new Set<BufferGeometry>();
  private readonly extraMaterials = new Set<MeshBasicMaterial | MeshStandardMaterial | ShaderMaterial>();
  private readonly batches = new Map<string, { material: MaterialName; smooth: boolean; surfaceDetail: boolean; blocks: Block[] }>();
  private readonly flameMeshes: Mesh[] = [];
  private readonly relics: Mesh[] = [];
  private readonly crystalGeometry: BufferGeometry;
  private readonly details: RealmLandmarks;
  readonly atmosphere: OpeningAtmosphere | null;
  private readonly discoveries = new Map<string, { lid?: Group; glow: MeshStandardMaterial; marker: MeshBasicMaterial; opening: number }>();
  private water: Mesh<PlaneGeometry, MeshPhysicalMaterial> | null = null;
  private lastUpdateTime = 0;

  constructor(readonly layout: WorldLayout, readonly chapter: Chapter) {
    this.materials = createMaterials(chapter.palette.stone, chapter.palette.secondary, chapter.palette.emissive, chapter.biome === 'tide');
    this.group.name = `chapter-${chapter.id + 1}-${chapter.biome}`;
    this.crystalGeometry = this.own(meshVoxels(new VoxelVolume([-0.3, -0.6, -0.3], [0.3, 0.65, 0.3], 0.045)
      .fill((x, y, z) => Math.abs(x) / 0.27 + Math.abs(z) / 0.27 + Math.abs(y) / 0.61 < 1, 1)));
    this.buildFloor();
    this.buildSurfaceDetails();
    this.buildBoundaries();
    this.buildObstacles();
    this.buildLandmarks();
    this.buildDecor();
    this.buildShrines();
    this.buildDiscoveries();
    this.buildPressureSites();
    const landmarkAtmosphere: LandmarkAtmosphereAnchor[] = [];
    this.details = new RealmLandmarks({
      layout, chapter, group: this.group, materials: this.materials,
      geometry: value => this.own(value), material: value => { this.extraMaterials.add(value); return value; },
      block: this.block.bind(this), brazier: this.brazier.bind(this),
      atmosphere: anchor => landmarkAtmosphere.push(anchor),
    });
    this.atmosphere = chapter.id < 3 ? new OpeningAtmosphere(layout, chapter, this.lightAnchors.map(anchor => ({ x: anchor.x, y: anchor.y - 0.48, z: anchor.z })), landmarkAtmosphere) : null;
    if (this.atmosphere) this.group.add(this.atmosphere.group);
    this.portalMaterial = new ShaderMaterial({
      uniforms: { time: { value: 0 }, portalStrength: { value: 0.15 }, tint: { value: new Color(chapter.palette.emissive) } },
      vertexShader: PORTAL_VERTEX, fragmentShader: PORTAL_FRAGMENT,
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    });
    this.extraMaterials.add(this.portalMaterial);
    this.portal = new Mesh(this.own(new PlaneGeometry(4.4, 4.4)), this.portalMaterial);
    this.portal.position.set(layout.exit.x, 2.35, layout.exit.z);
    this.group.add(this.portal);
    for (const radius of [2.18, 2.37]) {
      const rim = new Mesh(this.own(new TorusGeometry(radius, 0.055, 6, 64)), this.materials.gold);
      rim.position.copy(this.portal.position);
      this.group.add(rim);
    }
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      this.block('gold', layout.exit.x + Math.sin(angle) * 2.35, 2.35 + Math.cos(angle) * 2.35, layout.exit.z, 0.13, 0.32, 0.2, 0, -angle);
    }
    this.flushBatches();
  }

  private own<T extends BufferGeometry>(geometry: T): T { this.geometries.add(geometry); return geometry; }

  private block(material: MaterialName, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0, rz = 0, tint = 1, smooth = true, surfaceDetail = false): void {
    const key = surfaceDetail ? `surface-detail:${material}` : `${material}:${smooth}:${Math.floor(x / 14)}:${Math.floor(z / 14)}`;
    if (!this.batches.has(key)) this.batches.set(key, { material, smooth, surfaceDetail, blocks: [] });
    this.batches.get(key)!.blocks.push({ x, y, z, sx, sy, sz, ry, rz, tint });
  }

  private contains(x: number, z: number, margin = 0): boolean {
    return this.layout.rooms.some(r => Math.abs(x - r.x) <= r.w / 2 - margin && Math.abs(z - r.z) <= r.d / 2 - margin);
  }

  private buildFloor(): void {
    const { minX, maxX, minZ, maxZ } = this.layout.bounds;
    const tile = 1;
    for (let z = Math.floor(minZ); z < maxZ; z += tile) for (let x = Math.floor(minX); x < maxX; x += tile) {
      const px = x + 0.5;
      const pz = z + 0.5;
      if (!this.contains(px, pz)) continue;
      const n = hash3(x, z, this.layout.seed);
      const rim = !this.contains(px + 1, pz) || !this.contains(px - 1, pz) || !this.contains(px, pz + 1) || !this.contains(px, pz - 1);
      const pattern = n > 0.97;
      this.block(rim ? 'stone' : pattern ? 'darkStone' : 'floor', px, -0.14 + n * 0.012, pz, 0.975, 0.28, 0.975, 0, 0, 0.88 + n * 0.22, false);
      if (rim) this.block('darkStone', px, -0.9, pz, 1, 1.5, 1, 0, 0, 0.7 + n * 0.2, false);
      if (Math.abs(px) < 0.6 && z % 2 === 0 && n > 0.45) {
        this.block('gold', px, 0.012, pz, 0.035, 0.015, 0.6, 0, 0, 0.55, false);
      }
    }
    // Dark low plane reads as depth below the floating foundations, not walkable ground.
    const abyss = new Mesh(this.own(new PlaneGeometry(maxX - minX + 100, maxZ - minZ + 100)), this.materials.darkStone);
    abyss.rotation.x = -Math.PI / 2;
    abyss.position.y = -3.8;
    abyss.receiveShadow = true;
    this.group.add(abyss);
    if (this.chapter.biome === 'tide') {
      const waterMaterial = new MeshPhysicalMaterial({ color: 0x173b42, metalness: 0, roughness: 0.16, transmission: 0.12, thickness: 0.3, ior: 1.333, transparent: true, opacity: 0.88, envMapIntensity: 1.1 });
      this.extraMaterials.add(waterMaterial);
      const water = new Mesh(this.own(new PlaneGeometry(maxX - minX + 25, maxZ - minZ + 25, 24, 32)), waterMaterial);
      water.rotation.x = -Math.PI / 2;
      water.position.y = -0.45;
      this.group.add(water);
      this.water = water;
    }
  }

  private buildSurfaceDetails(): void {
    for (const detail of planSurfaceDetails(this.layout, this.chapter.biome)) {
      this.block(detail.surface, detail.x, SURFACE_DETAIL_Y, detail.z, detail.width, SURFACE_DETAIL_HEIGHT,
        detail.depth, detail.yaw, 0, detail.tint, false, true);
    }
  }

  private buildBoundaries(): void {
    const { minX, maxX, minZ, maxZ } = this.layout.bounds;
    let edgeId = 0, detailCount = 0;
    for (let z = Math.floor(minZ); z < maxZ; z++) for (let x = Math.floor(minX); x < maxX; x++) {
      if (!this.contains(x + 0.5, z + 0.5)) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (this.contains(x + 0.5 + dx, z + 0.5 + dz)) continue;
        const px = x + 0.5 + dx * 0.5;
        const pz = z + 0.5 + dz * 0.5;
        const n = hash3(x, z, this.chapter.id);
        const rear = dx < 0 || dz < 0;
        const courses = rear ? 7 + Math.floor(n * 5) : 2 + Math.floor(n * 2);
        for (let row = 0; row < courses; row++) {
          const shift = (row % 2) * 0.23;
          for (let b = 0; b < 2; b++) {
            const tangent = -0.25 + b * 0.5 + shift * (b ? -1 : 1);
            this.block('stone', px + dz * tangent, row * 0.27 + 0.14, pz + dx * tangent, dx ? 0.47 : 0.48, 0.255, dx ? 0.48 : 0.47, 0, 0, 0.8 + hash3(x + b, row, z) * 0.3);
          }
        }
        this.block('darkStone', px, 0.12, pz, dx ? 0.68 : 1.02, 0.25, dx ? 1.02 : 0.68);
        if (rear && edgeId % 7 === 0) {
          this.column(px + dx * 0.25, pz + dz * 0.25, 3.8 + n * 1.6, 0.42);
          if (edgeId % 14 === 0) this.brazier(px - dx * 0.35, pz - dz * 0.35, 2.3);
        }
        if (detailCount < BOUNDARY_DETAIL_LIMIT) {
          const details = planBoundaryDetails({ x: px, z: pz, dx, dz, courses, edgeId }, this.chapter.biome, this.layout.seed);
          if (detailCount + details.length <= BOUNDARY_DETAIL_LIMIT) {
            for (const detail of details) this.block(detail.surface, detail.x, detail.y, detail.z, detail.width,
              detail.height, detail.depth, detail.yaw, detail.roll, detail.tint, false, true);
            detailCount += details.length;
          }
        }
        edgeId++;
      }
    }
  }

  private column(x: number, z: number, height: number, radius: number): void {
    this.block('darkStone', x, 0.15, z, radius * 2.8, 0.3, radius * 2.8);
    this.block('stone', x, 0.38, z, radius * 2.45, 0.18, radius * 2.45);
    const rows = Math.floor((height - 0.7) / 0.3);
    for (let i = 0; i < rows; i++) {
      for (let side = 0; side < 6; side++) {
        const angle = (side / 6) * Math.PI * 2 + (i % 2) * Math.PI / 6;
        this.block('stone', x + Math.sin(angle) * radius * 0.43, 0.65 + i * 0.3, z + Math.cos(angle) * radius * 0.43, radius * 0.8, 0.282, radius * 0.8, angle, 0, 0.9 + hash3(i, side, Math.floor(x)) * 0.2);
      }
    }
    this.block('gold', x, height - 0.29, z, radius * 2.2, 0.08, radius * 2.2, 0, 0, 0.8);
    this.block('stone', x, height - 0.12, z, radius * 2.8, 0.25, radius * 2.8);
  }

  private arch(x: number, z: number, span: number, height: number): void {
    this.column(x - span / 2, z, height * 0.57, 0.4);
    this.column(x + span / 2, z, height * 0.57, 0.4);
    for (const side of [-1, 1]) for (let i = 0; i < 18; i++) {
      const t = i / 17;
      const px = x + side * (span / 2) * (1 - t);
      const py = height * 0.56 + Math.sin(t * Math.PI / 2) * height * 0.45;
      const tangent = Math.atan2(height * 0.45 * Math.cos(t * Math.PI / 2) * Math.PI / 2, -side * span / 2);
      this.block('stone', px, py, z, 0.34, 0.4, 0.62, 0, tangent, 0.9 + hash3(i, side, 9) * 0.2);
      this.block('gold', px, py - 0.22, z + 0.14, 0.24, 0.045, 0.12, 0, tangent, 0.72);
    }
  }

  private brazier(x: number, z: number, height = 0.8): void {
    this.block('metal', x, height / 2, z, 0.16, height, 0.16);
    this.block('stone', x, 0.08, z, 0.48, 0.15, 0.48);
    const bowl = new Mesh(this.own(new CylinderGeometry(0.28, 0.12, 0.19, 8)), this.materials.metal);
    bowl.position.set(x, height, z);
    this.group.add(bowl);
    const core = new Mesh(this.crystalGeometry, this.materials.ember);
    // In the opening, the solid emissive core is a bed of hot coals below the shader flame.
    core.position.set(x, height + (this.chapter.id < 3 ? 0.14 : 0.28), z);
    if (this.chapter.id < 3) core.scale.set(0.64, 0.15, 0.64);
    else core.scale.set(0.42, 0.48, 0.42);
    this.flameMeshes.push(core);
    this.group.add(core);
    this.lightAnchors.push({ x, y: height + 0.6, z, phase: x + z });
    // Keep the number of light uniforms bounded; emissive flames remain on all braziers.
    if (this.lights.length < 7) {
      const light = new PointLight(this.chapter.palette.emissive, 19, 9, 2);
      light.position.set(x, height + 0.6, z);
      this.lights.push({ light, base: 19, phase: x + z });
      this.group.add(light);
    }
  }

  private buildObstacles(): void {
    const rockGeometry = this.own(meshVoxels(new VoxelVolume([-0.9, 0, -0.8], [0.9, 1.3, 0.8], 0.11)
      .fill((x, y, z) => (x / 0.83) ** 2 + ((y - 0.24) / 0.82) ** 2 + (z / 0.72) ** 2 < 1 + Math.sin(x * 14 + z * 9) * 0.15, 1)));
    for (const obstacle of this.layout.obstacles) {
      const { x, z, radius } = obstacle;
      if (obstacle.kind === 'memory' || obstacle.kind === 'cache') continue;
      if (obstacle.kind === 'pillar') {
        this.column(x, z, 3.7 + hash3(Math.floor(x), Math.floor(z), 2) * 1.3, radius * 0.77);
      } else if (obstacle.kind === 'sarcophagus') {
        this.block('darkStone', x, 0.25, z, radius * 1.4, 0.5, radius * 1.7);
        this.block('stone', x, 0.6, z, radius * 1.5, 0.2, radius * 1.85);
        this.block('gold', x, 0.71, z, 0.08, 0.03, radius * 1.4);
        this.block('gold', x, 0.71, z - radius * 0.3, radius * 0.7, 0.03, 0.08);
      } else if (obstacle.kind === 'crystal') {
        for (let i = 0; i < 3; i++) {
          const crystal = new Mesh(this.crystalGeometry, this.materials.glass);
          crystal.position.set(x + (i - 1) * radius * 0.43, 0.6, z + (i % 2) * 0.18);
          crystal.scale.set(radius * 1.1, (i === 1 ? 2.4 : 1.5) * radius, radius * 1.1);
          crystal.rotation.z = (i - 1) * 0.3;
          crystal.castShadow = true;
          this.group.add(crystal);
        }
      } else {
        const rock = new Mesh(rockGeometry, this.materials.stone);
        rock.position.set(x, 0, z);
        rock.scale.set(radius * 1.2, radius * 0.85, radius * 1.2);
        rock.rotation.y = hash3(Math.floor(x), Math.floor(z), 9) * Math.PI;
        rock.castShadow = rock.receiveShadow = true;
        this.group.add(rock);
      }
    }
  }

  private buildLandmarks(): void {
    const sanctum = this.layout.rooms.find(room => room.kind === 'sanctum');
    if (sanctum) {
      this.arch(sanctum.x, sanctum.z - sanctum.d / 2 + 0.2, Math.min(9, sanctum.w - 3), 7.8);
      this.arch(sanctum.x - sanctum.w / 2 + 0.4, sanctum.z - sanctum.d / 2 + 1.4, 3.2, 5.8);
      this.arch(sanctum.x + sanctum.w / 2 - 0.4, sanctum.z - sanctum.d / 2 + 1.4, 3.2, 5.8);
      const ring = new Mesh(this.own(new RingGeometry(4.7, 4.76, 96)), this.materials.gold);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(this.layout.bossSpawn.x, 0.026, this.layout.bossSpawn.z);
      this.group.add(ring);
      for (let i = 0; i < 24; i++) {
        const a = i / 24 * Math.PI * 2;
        this.block('gold', this.layout.bossSpawn.x + Math.sin(a) * 5.2, 0.024, this.layout.bossSpawn.z + Math.cos(a) * 5.2, 0.045, 0.02, 0.36, a, 0, 0.65, false);
      }
    }
    const entry = this.layout.rooms.find(room => room.kind === 'entrance' && Math.abs(room.x - this.layout.spawn.x) < room.w / 2 && Math.abs(room.z - this.layout.spawn.z) < room.d / 2) ?? this.layout.rooms.find(room => room.kind === 'entrance');
    if (entry) {
      this.arch(entry.x, entry.z + entry.d / 2 + 0.3, Math.min(6, entry.w - 1), 5.6);
      this.brazier(entry.x - entry.w / 2 + 1, entry.z - entry.d / 2 + 1.2, 1.1);
      this.brazier(entry.x + entry.w / 2 - 1, entry.z - entry.d / 2 + 1.2, 1.1);
    }
    const nave = this.layout.rooms.find(room => room.kind === 'nave');
    if (nave) {
      this.arch(nave.x - nave.w / 2, nave.z - nave.d / 2, 3.6, 6.8);
      this.arch(nave.x + nave.w / 2, nave.z - nave.d / 2, 3.6, 6.8);
    }
  }

  private buildShrines(): void {
    for (const shrine of this.layout.shrines) {
      for (let i = 0; i < 3; i++) this.block('darkStone', shrine.x, 0.09 + i * 0.16, shrine.z, 1.65 - i * 0.32, 0.16, 1.65 - i * 0.32);
      this.block('stone', shrine.x, 0.85, shrine.z, 0.62, 0.82, 0.62);
      this.block('gold', shrine.x, 1.3, shrine.z, 0.86, 0.1, 0.86);
      for (let side = 0; side < 4; side++) {
        const a = side * Math.PI / 2;
        this.block('gold', shrine.x + Math.sin(a) * 0.34, 1.56, shrine.z + Math.cos(a) * 0.34, 0.07, 0.65, 0.07, a);
      }
      const material = new MeshStandardMaterial({ color: 0x987249, emissive: this.chapter.palette.emissive, emissiveIntensity: 0.3, metalness: 0.5, roughness: 0.3 });
      this.extraMaterials.add(material);
      const core = new Mesh(this.crystalGeometry, material);
      core.position.set(shrine.x, 1.85, shrine.z);
      core.scale.setScalar(0.75);
      this.shrineCores.set(shrine.id, core);
      this.group.add(core);
      const ring = new Mesh(this.own(new RingGeometry(1.08, 1.12, 48)), this.materials.gold);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(shrine.x, 0.03, shrine.z);
      this.group.add(ring);
    }
  }

  private buildDecor(): void {
    for (const room of this.layout.rooms) {
      if (room.kind === 'corridor') continue;
      const rearZ = room.z - room.d / 2 + 0.8;
      const x = room.x - room.w / 2 + 0.85;
      const seed = hash3(Math.floor(room.x), Math.floor(room.z), this.chapter.id);
      // Broken stone chips and layers are small at the play camera, never terrain-sized cubes.
      for (let i = 0; i < 35; i++) {
        const px = room.x + (hash3(i, 2, Math.floor(room.z)) - 0.5) * (room.w - 1);
        const pz = room.z + (hash3(i, 3, Math.floor(room.x)) - 0.5) * (room.d - 1);
        const n = hash3(i, 4, this.chapter.id);
        if (this.layout.shrines.some(s => Math.hypot(s.x - px, s.z - pz) < 2)) continue;
        this.block('stone', px, 0.05, pz, 0.08 + n * 0.17, 0.05 + n * 0.09, 0.08 + n * 0.24, n * 6, n * 0.25, 0.75 + n * 0.4, false);
      }
      if (this.chapter.biome === 'tide') {
        this.shelf(x + 1, rearZ);
        this.shelf(room.x + room.w / 2 - 2.2, rearZ);
      } else if (this.chapter.biome === 'ember') {
        for (let i = 0; i < 8; i++) this.block('metal', x + 0.8 + i * 0.17, 0.07, rearZ + 1, 0.07, 0.12, 2.4, 0, 0, 0.75);
        this.block('ember', x + 1.4, -0.04, rearZ + 1, 1.5, 0.04, 2.3, 0, 0, 1, false);
        this.brazier(room.x + room.w / 2 - 1, rearZ + 1, 1.7);
      } else if (this.chapter.biome === 'bone') {
        for (let i = 0; i < 12; i++) {
          this.block('bone', x + i * 0.16, 0.14 + (i % 3) * 0.12, rearZ + seed, 0.15, 0.13, 0.22, i * 0.4);
        }
        this.brazier(room.x + room.w / 2 - 0.8, rearZ + 1.3, 0.55);
      } else if (this.chapter.biome === 'thorn') {
        // Tall continuous roots belong to the exterior landmark assemblies.
        // The combat floor only carries shallow organic litter, never a stack
        // of disconnected solid-looking blocks without collision.
        for (let branch = 0; branch < 4; branch++) for (let i = 0; i < 24; i++) {
          const t = i / 23;
          this.block('wood', x + Math.sin(t * 2.7 + branch) * t * 1.2, 0.025, rearZ + Math.cos(t * 3 + branch) * 0.7, 0.09 * (1.2 - t * 0.7), 0.045, 0.14, t * 2, 0, 0.8 + t * 0.4);
        }
      } else if (this.chapter.biome === 'astral') {
        const relic = new Mesh(this.crystalGeometry, this.materials.glass);
        relic.position.set(x + 0.1, 2.8 + seed, rearZ);
        relic.scale.set(1.2, 2, 1.2);
        this.relics.push(relic);
        this.group.add(relic);
        for (const r of [0.8, 1.2]) {
          const orbit = new Mesh(this.own(new TorusGeometry(r, 0.025, 4, 48)), this.materials.gold);
          orbit.position.copy(relic.position);
          orbit.rotation.set(0.7, r, 0.4);
          this.group.add(orbit);
        }
      } else {
        this.brazier(x + 0.25, rearZ + 0.3, 0.8);
        const bannerMaterial = new MeshStandardMaterial({ color: this.chapter.biome === 'crown' ? 0x5e1d2b : 0x2d363f, roughness: 1, side: DoubleSide });
        this.extraMaterials.add(bannerMaterial);
        const cloth = this.own(new PlaneGeometry(0.85, 2.6, 4, 12));
        const position = cloth.getAttribute('position');
        for (let i = 0; i < position.count; i++) position.setZ(i, Math.sin(position.getX(i) * 8) * 0.07 + Math.cos(position.getY(i) * 3) * 0.03);
        cloth.computeVertexNormals();
        const banner = new Mesh(cloth, bannerMaterial);
        banner.position.set(x + 1.2, 2.3, rearZ - 0.2);
        this.group.add(banner);
        this.block('gold', x + 1.2, 3.65, rearZ - 0.2, 1.1, 0.05, 0.06);
      }
    }
  }

  private shelf(x: number, z: number): void {
    this.block('wood', x, 1.5, z, 2.2, 3, 0.25);
    for (let row = 0; row < 4; row++) {
      this.block('wood', x, 0.4 + row * 0.66, z + 0.22, 2.3, 0.08, 0.5);
      for (let book = 0; book < 13; book++) {
        const n = hash3(row, book, Math.floor(x));
        this.block(book % 3 ? 'darkStone' : 'wood', x - 0.94 + book * 0.15, 0.64 + row * 0.66, z + 0.22, 0.105, 0.36 + n * 0.13, 0.3, n * 0.06, 0, 0.85 + n * 0.6, false);
      }
    }
  }

  private buildDiscoveries(): void {
    const box = this.own(chamferedCell(0.045));
    const lidGeometry = this.own(new CylinderGeometry(0.37, 0.37, 1.13, 16, 1, false, 0, Math.PI));
    const bandGeometry = this.own(new TorusGeometry(0.383, 0.023, 4, 24, Math.PI));
    const markerGeometry = this.own(new RingGeometry(0.8, 0.83, 48));
    for (const item of this.layout.interactables) {
      const glow = new MeshStandardMaterial({ color: 0xe2c98e, emissive: this.chapter.palette.emissive, emissiveIntensity: 0.65, roughness: 0.5, metalness: 0.6 });
      const marker = new MeshBasicMaterial({ color: 0xd9ba79, transparent: true, opacity: 0.25, depthWrite: false, side: DoubleSide });
      this.extraMaterials.add(glow); this.extraMaterials.add(marker);
      const ring = new Mesh(markerGeometry, marker); ring.rotation.x = -Math.PI / 2; ring.position.set(item.x, 0.025, item.z); this.group.add(ring);
      if (item.kind === 'cache') {
        this.block('wood', item.x, 0.28, item.z, 1.13, 0.52, 0.74);
        this.block('darkStone', item.x, 0.53, item.z, 0.99, 0.035, 0.6, 0, 0, 0.7, false);
        for (const side of [-1, 1]) { this.block('metal', item.x + side * 0.42, 0.3, item.z + 0.38, 0.065, 0.58, 0.035); this.block('metal', item.x + side * 0.42, 0.3, item.z - 0.38, 0.065, 0.58, 0.035); }
        this.block('metal', item.x, 0.07, item.z, 1.18, 0.07, 0.8);
        const lid = new Group(); lid.position.set(item.x, 0.58, item.z - 0.37);
        const wood = new Mesh(lidGeometry, this.materials.wood); wood.rotation.z = Math.PI / 2; wood.position.z = 0.37; wood.castShadow = true; lid.add(wood);
        for (const side of [-1, 1]) { const band = new Mesh(bandGeometry, this.materials.metal); band.rotation.y = Math.PI / 2; band.position.set(side * 0.42, 0, 0.37); lid.add(band); }
        const clasp = new Mesh(box, glow); clasp.scale.set(0.16, 0.19, 0.05); clasp.position.set(0, 0.04, 0.74); lid.add(clasp);
        lid.rotation.x = item.used ? -1.35 : 0; this.group.add(lid);
        this.discoveries.set(item.id, { lid, glow, marker, opening: item.used ? 1 : 0 });
      } else {
        this.block('darkStone', item.x, 0.09, item.z, 0.53, 0.18, 0.48);
        this.block('wood', item.x, 0.5, item.z, 0.13, 0.8, 0.16);
        this.block('gold', item.x, 0.82, item.z, 0.43, 0.05, 0.34);
        this.block('wood', item.x, 0.92, item.z, 0.6, 0.06, 0.43);
        for (const side of [-1, 1]) {
          this.block('bone', item.x + side * 0.15, 0.98, item.z, 0.285, 0.045, 0.39, 0, side * 0.1, 0.93);
          for (let line = 0; line < 6; line++) this.block('darkStone', item.x + side * 0.15, 1.008 + Math.abs(side) * 0.004, item.z - 0.13 + line * 0.05, 0.18 + (line % 3) * 0.02, 0.008, 0.009, 0, 0, 0.65, false);
        }
        const sigil = new Mesh(this.crystalGeometry, glow); sigil.scale.setScalar(0.12); sigil.position.set(item.x, 1.23, item.z); this.group.add(sigil);
        this.discoveries.set(item.id, { glow, marker, opening: 0 });
      }
    }
  }

  /** Flush-mounted grates share the authoritative site coordinates. No solid-looking
   * collision-free pillars, animated meshes or lights are needed for the footprint. */
  private buildPressureSites(): void {
    const sites = pressureSites(this.layout.chapter);
    if (!sites.length) return;
    const ringGeometry = this.own(new RingGeometry(0.94, 1, 48));
    for (const site of sites) {
      const archive = site.kind === 'archive-pressure';
      this.block('darkStone', site.x, 0.007, site.z, 1.15, 0.035, 1.15, 0, 0, 0.72, false);
      for (const side of [-1, 1]) {
        this.block(archive ? 'gold' : 'metal', site.x + side * 0.54, 0.029, site.z, 0.075, 0.035, 1.16);
        this.block(archive ? 'gold' : 'metal', site.x, 0.029, site.z + side * 0.54, 1.02, 0.035, 0.075);
      }
      for (let bar = -3; bar <= 3; bar++) {
        this.block('metal', site.x + bar * 0.135, 0.026, site.z, 0.055, 0.035, 1.01, 0, 0, archive ? 0.73 : 0.55);
      }
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        this.block(archive ? 'gold' : 'metal', site.x + Math.sin(a) * 0.78, 0.025,
          site.z + Math.cos(a) * 0.78, 0.08, 0.03, 0.19, a, 0, 0.85, false);
      }
      const ring = new Mesh(ringGeometry, this.materials[archive ? 'gold' : 'metal']);
      ring.name = site.id; ring.rotation.x = -Math.PI / 2;
      ring.position.set(site.x, 0.018, site.z); ring.scale.setScalar(site.radius);
      this.group.add(ring);
    }
  }

  private flushBatches(): void {
    const round = this.own(chamferedCell());
    const box = this.own(new BoxGeometry(1, 1, 1));
    const slab = this.own(dressedSlab());
    const transform = new Object3D();
    const color = new Color();
    for (const [key, batch] of this.batches) {
      const mesh = new InstancedMesh(batch.smooth ? round : batch.material === 'floor' ? slab : box, this.materials[batch.material], batch.blocks.length);
      mesh.name = key;
      mesh.castShadow = !batch.surfaceDetail && batch.material !== 'floor' && batch.material !== 'ember';
      mesh.receiveShadow = true;
      batch.blocks.forEach((b, i) => {
        transform.position.set(b.x, b.y, b.z);
        transform.scale.set(b.sx, b.sy, b.sz);
        transform.rotation.set(0, b.ry, b.rz);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
        color.setRGB(b.tint, b.tint, b.tint);
        mesh.setColorAt(i, color);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
    this.batches.clear();
  }

  update(time: number, motion: boolean, centerX: number, centerZ: number, quality: AtmosphereQuality = 'balanced', viewportHeight = 720, active = true): void {
    this.atmosphere?.update(time, motion, active, centerX, centerZ, quality, viewportHeight);
    const dt = Math.max(0, Math.min(0.1, time - this.lastUpdateTime)); this.lastUpdateTime = time;
    this.details.update(time, motion);
    for (const item of this.layout.interactables) {
      const visual = this.discoveries.get(item.id)!;
      visual.opening += ((item.used ? 1 : 0) - visual.opening) * (motion ? 1 - Math.exp(-dt * 12) : 1);
      if (visual.lid) visual.lid.rotation.x = -1.35 * visual.opening;
      visual.glow.emissiveIntensity = item.used ? 0.06 : 0.65;
      visual.marker.opacity = item.used ? 0.055 : Math.hypot(item.x - centerX, item.z - centerZ) < 4 ? 0.5 : 0.19;
    }
    if (this.water && motion) {
      const position = this.water.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) position.setZ(i, Math.sin(position.getX(i) * 0.33 + time * 0.7) * 0.035 + Math.cos(position.getY(i) * 0.27 - time * 0.49) * 0.018);
      position.needsUpdate = true; this.water.geometry.computeVertexNormals();
    }
    this.portalMaterial.uniforms.time.value = motion ? time : 0;
    this.portalMaterial.uniforms.portalStrength.value = this.layout.exit.active ? 1 : 0.09;
    for (const shrine of this.layout.shrines) {
      const core = this.shrineCores.get(shrine.id)!;
      if (motion) { core.rotation.y = time * 0.4; core.position.y = 1.85 + Math.sin(time * 1.8) * 0.08; }
      const material = core.material as MeshStandardMaterial;
      material.emissiveIntensity = shrine.activated ? 3 : 0.4;
    }
    const nearby = [...this.lightAnchors].sort((a, b) => (a.x - centerX) ** 2 + (a.z - centerZ) ** 2 - (b.x - centerX) ** 2 - (b.z - centerZ) ** 2);
    this.lights.forEach(({ light, base }, index) => {
      const anchor = nearby[index];
      if (!anchor) { light.intensity = 0; return; }
      light.position.set(anchor.x, anchor.y, anchor.z);
      light.intensity = base * (motion ? 0.93 + Math.sin(time * 7 + anchor.phase) * 0.045 + Math.sin(time * 13.1 + anchor.phase) * 0.025 : 1);
    });
    if (!this.atmosphere) this.flameMeshes.forEach((mesh, i) => { if (motion) { mesh.scale.y = 0.48 + Math.sin(time * 9 + i) * 0.08; mesh.rotation.y = time * 1.5 + i; } });
    this.relics.forEach((mesh, i) => { if (motion) mesh.rotation.y = time * 0.2 + i; });
  }

  dispose(): void {
    this.group.traverse(node => { if (node instanceof InstancedMesh) node.dispose(); });
    this.atmosphere?.dispose();
    this.materials.dispose();
    for (const material of this.extraMaterials) material.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    this.group.clear();
  }
}

export function setInstanceTransform(mesh: InstancedMesh, index: number, matrix: Matrix4): void {
  mesh.setMatrixAt(index, matrix);
  mesh.instanceMatrix.needsUpdate = true;
}
