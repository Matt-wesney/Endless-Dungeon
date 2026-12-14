import {
  ACESFilmicToneMapping, AdditiveBlending, AmbientLight, BoxGeometry, BufferGeometry,
  Color, DirectionalLight, DoubleSide, Float32BufferAttribute, FogExp2, Group,
  HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, PCFShadowMap,
  PerspectiveCamera, Plane, PlaneGeometry, PMREMGenerator, Points, PointsMaterial,
  Raycaster, RingGeometry, Scene, SphereGeometry, SRGBColorSpace,
  Vector2, Vector3, WebGLRenderer, type Material,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CHAPTERS, RARITY_COLORS } from '../game/content';
import type { Enemy, GameEvent, GameState, LootDrop, Player, Vec2, WorldLayout } from '../game/types';
import { ActorFactory, type ActorVisual } from './actors';
import { WorldVisual } from './world';
import { hash3 } from './voxel';
import { StarterAssetFactory } from './starter-sculpt';
import { starterArt } from '../game/starter-items';
import { getLegendaryPotion } from '../game/legendary-potions';
import { equippedLegendaryWeapon, legendaryWeapon, legendaryWeaponDefinition } from '../game/legendary-weapons';
import { CombatEffectFactory, type EffectVisual } from './combat-effects';

export interface RenderSettings { quality: 'high' | 'balanced' | 'low'; reducedMotion: boolean; cameraShake: number; cameraZoom: number }
interface Particle { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; maxLife: number; size: number; color: Color; gravity: number; stretch: number; drag: number }
interface ParticleStyle { gravity: number; stretch: number; drag: number; lift: number; lifetime: number }
const STANDARD_PARTICLE: ParticleStyle = { gravity: 4, stretch: 1, drag: 0, lift: 1, lifetime: 1 };
// Seven distinct kinetic signatures, not simply recolored explosions.
const SIGNATURE_PARTICLES: Record<string, ParticleStyle> = {
  bellrender: { gravity: 6.0, stretch: 1.9, drag: 1.2, lift: 0.85, lifetime: 0.85 },
  'drowned-fang': { gravity: 1.6, stretch: 3.6, drag: 0.45, lift: 0.35, lifetime: 0.85 },
  furnaceheart: { gravity: -0.8, stretch: 1.2, drag: 2.5, lift: 1.6, lifetime: 1.3 },
  'marrows-due': { gravity: 5.0, stretch: 0.65, drag: 2.1, lift: 0.75, lifetime: 0.9 },
  thornwake: { gravity: 7.5, stretch: 2.8, drag: 2.0, lift: 0.85, lifetime: 0.9 },
  'starless-verdict': { gravity: 0, stretch: 4.0, drag: 0.25, lift: 0.15, lifetime: 1.1 },
  crownfall: { gravity: 0.8, stretch: 1.5, drag: 1.6, lift: 1.1, lifetime: 1.35 },
};

const GRADE = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, grain: { value: 0.002 } },
  vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse;uniform float time;uniform float grain;varying vec2 vUv;
  void main(){vec4 c=texture2D(tDiffuse,vUv);float d=distance(vUv,vec2(.5));c.rgb*=1.-smoothstep(.27,.76,d)*.22;
  float n=fract(sin(dot(vUv+fract(time*.01),vec2(12.9898,78.233)))*43758.5453);c.rgb+=(n-.5)*grain;gl_FragColor=c;}`,
};

/** A bounded WebGL presentation layer. Simulation has no dependency on this class. */
export class DungeonRenderer {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly ssao: SSAOPass;
  private readonly grade: ShaderPass;
  private readonly output: OutputPass;
  private readonly sunlight: DirectionalLight;
  private readonly fillLight: DirectionalLight;
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0);
  private readonly target = new Vector3();
  private readonly desiredTarget = new Vector3();
  private readonly rayPoint = new Vector3();
  private readonly projectPoint = new Vector3();
  private readonly factory = new ActorFactory();
  private readonly starterAssets = new StarterAssetFactory();
  private readonly actors = new Map<number, ActorVisual>();
  private readonly actorStates = new Map<number, Player | Enemy>();
  private readonly corpses: { visual: ActorVisual; actor: Enemy; age: number }[] = [];
  private readonly effects = new Map<number, EffectVisual>();
  private readonly projectiles = new Map<number, Mesh>();
  private readonly loot = new Map<number, Group>();
  private readonly labels = new Map<string, HTMLElement>();
  private readonly labelsRoot: HTMLDivElement;
  private world: WorldVisual | null = null;
  private worldReference: WorldLayout | null = null;
  private settings: RenderSettings;
  private width = 1;
  private height = 1;
  private totalTime = 0;
  private disposed = false;
  private currentPhase = '';
  private shake = 0;
  private framing = 1;
  private readonly dust: Points;
  private readonly cursor: Mesh;
  private cursorPoint: Vec2 | null = null;
  private readonly particleMesh: InstancedMesh;
  private readonly particles: Particle[];
  private particleCursor = 0;
  private readonly weaponTip = new Vector3();
  private nextWeaponTrail = 0;
  private readonly transform = new Object3D();
  private readonly projectileGeometry = new SphereGeometry(0.14, 6, 4);
  private readonly effectFactory = new CombatEffectFactory();
  private readonly lootGeometry = new BoxGeometry(0.27, 0.17, 0.2);
  private readonly beamGeometry = new PlaneGeometry(0.1, 2.5);
  private readonly environmentTarget;
  private readonly resizeHandler = () => this.resize();
  private readonly contextLostHandler: (event: Event) => void;
  private readonly contextRestoredHandler: () => void;

  constructor(container: HTMLElement, settings: RenderSettings, onContextLost: (lost: boolean) => void) {
    this.settings = settings;
    this.renderer = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-label', 'The Hollow Crown. Use WASD to move; mouse to aim.');
    this.canvas.setAttribute('tabindex', '0');
    this.canvas.id = 'world-canvas';
    container.append(this.canvas);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.28;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.scene.background = new Color(0x10181e);
    this.scene.fog = new FogExp2(0x10181e, 0.021);
    this.camera = new PerspectiveCamera(39, 1, 0.15, 180);
    this.camera.position.set(24, 27, 32);
    this.camera.lookAt(0, 0, 0);

    const pmrem = new PMREMGenerator(this.renderer);
    const studio = new RoomEnvironment();
    this.environmentTarget = pmrem.fromScene(studio, 0.05);
    this.scene.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = 0.34;
    studio.dispose();
    pmrem.dispose();
    this.scene.add(new HemisphereLight(0xb7ced7, 0x18202b, 1.55));
    this.scene.add(new AmbientLight(0x6c8196, 0.2));
    this.sunlight = new DirectionalLight(0xc4dbe7, 3.6);
    this.sunlight.position.set(-12, 28, -7);
    this.sunlight.castShadow = true;
    Object.assign(this.sunlight.shadow.camera, { left: -23, right: 23, top: 23, bottom: -23, near: 1, far: 75 });
    this.sunlight.shadow.normalBias = 0.035;
    this.sunlight.shadow.bias = -0.00015;
    this.scene.add(this.sunlight, this.sunlight.target);
    this.fillLight = new DirectionalLight(0xe9bd85, 0.8);
    this.fillLight.position.set(16, 8, 18);
    this.scene.add(this.fillLight);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ssao = new SSAOPass(this.scene, this.camera, 1, 1, 12);
    this.ssao.kernelRadius = 0.85;
    this.ssao.minDistance = 0.002;
    this.ssao.maxDistance = 0.035;
    this.composer.addPass(this.ssao);
    this.bloom = new UnrealBloomPass(new Vector2(1, 1), 0.32, 0.6, 0.95);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    this.output = new OutputPass();
    this.composer.addPass(this.output);

    const dustPositions: number[] = [];
    for (let i = 0; i < 260; i++) dustPositions.push((hash3(i, 3, 7) - 0.5) * 50, hash3(i, 4, 7) * 9, (hash3(i, 5, 7) - 0.5) * 50);
    const dustGeometry = new BufferGeometry();
    dustGeometry.setAttribute('position', new Float32BufferAttribute(dustPositions, 3));
    this.dust = new Points(dustGeometry, new PointsMaterial({ color: 0xadb9bc, size: 0.035, transparent: true, opacity: 0.35, depthWrite: false }));
    this.scene.add(this.dust);
    const cursorMaterial = new MeshBasicMaterial({ color: 0xe4c58c, transparent: true, opacity: 0.48, side: DoubleSide, depthWrite: false });
    this.cursor = new Mesh(new RingGeometry(0.29, 0.32, 4), cursorMaterial);
    this.cursor.rotation.x = -Math.PI / 2;
    this.cursor.position.y = 0.05;
    this.scene.add(this.cursor);

    this.particles = Array.from({ length: 360 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size: 0.05, color: new Color(), gravity: 4, stretch: 1, drag: 0 }));
    this.particleMesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), this.particles.length);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.instanceMatrix.setUsage(35048); // DYNAMIC_DRAW
    this.scene.add(this.particleMesh);
    this.labelsRoot = document.createElement('div');
    this.labelsRoot.className = 'world-labels';
    this.labelsRoot.setAttribute('aria-hidden', 'true');
    container.append(this.labelsRoot);
    this.contextLostHandler = (event) => { event.preventDefault(); onContextLost(true); };
    this.contextRestoredHandler = () => onContextLost(false);
    this.canvas.addEventListener('webglcontextlost', this.contextLostHandler);
    this.canvas.addEventListener('webglcontextrestored', this.contextRestoredHandler);
    window.addEventListener('resize', this.resizeHandler);
    this.setSettings(settings);
  }

  setSettings(settings: RenderSettings): void {
    const resizeRequired = this.width === 1 || this.height === 1 || settings.quality !== this.settings.quality;
    if (this.currentPhase === 'paused' && settings.cameraZoom !== this.settings.cameraZoom) this.framing = settings.cameraZoom;
    this.settings = { ...settings };
    const quality = settings.quality;
    this.ssao.enabled = quality === 'high';
    this.bloom.enabled = quality !== 'low';
    this.grade.uniforms.grain.value = settings.reducedMotion ? 0 : 0.002;
    const shadowSize = quality === 'high' ? 2048 : quality === 'balanced' ? 1024 : 512;
    if (this.sunlight.shadow.mapSize.x !== shadowSize) {
      this.sunlight.shadow.mapSize.set(shadowSize, shadowSize);
      this.sunlight.shadow.map?.dispose();
      this.sunlight.shadow.map = null;
    }
    if (resizeRequired) this.resize();
  }

  private resize(): void {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    const scale = this.settings.quality === 'low' ? 0.75 : this.settings.quality === 'balanced' ? 1 : 1.25;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5) * scale);
    this.renderer.setSize(this.width, this.height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(this.width, this.height);
  }

  groundPoint(clientX: number, clientY: number): Vec2 | null {
    this.pointer.set((clientX / this.width) * 2 - 1, -(clientY / this.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.ground, this.rayPoint)) return null;
    this.cursorPoint = { x: this.rayPoint.x, z: this.rayPoint.z };
    return this.cursorPoint;
  }

  project(x: number, z: number, y = 1.5): { x: number; y: number; visible: boolean } {
    this.projectPoint.set(x, y, z).project(this.camera);
    return { x: (this.projectPoint.x * 0.5 + 0.5) * this.width, y: (-this.projectPoint.y * 0.5 + 0.5) * this.height, visible: this.projectPoint.z > -1 && this.projectPoint.z < 1 && Math.abs(this.projectPoint.x) < 1.1 && Math.abs(this.projectPoint.y) < 1.1 };
  }

  private loadWorld(state: GameState): void {
    if (this.world) { this.scene.remove(this.world.group); this.world.dispose(); }
    for (const actor of this.actors.values()) { this.scene.remove(actor.group); actor.dispose(); }
    this.actors.clear();
    this.actorStates.clear();
    for (const corpse of this.corpses) { this.scene.remove(corpse.visual.group); corpse.visual.dispose(); }
    this.corpses.length = 0;
    for (const effect of this.effects.values()) this.disposeEffect(effect);
    this.effects.clear();
    for (const projectile of this.projectiles.values()) { this.scene.remove(projectile); (projectile.material as Material).dispose(); }
    this.projectiles.clear();
    for (const loot of this.loot.values()) this.disposeLoot(loot);
    this.loot.clear();
    for (const label of this.labels.values()) label.remove();
    this.labels.clear();
    this.particles.forEach(p => p.life = 0);
    this.nextWeaponTrail = 0;
    this.world = new WorldVisual(state.world, CHAPTERS[state.chapter]);
    this.worldReference = state.world;
    this.scene.add(this.world.group);
    this.dust.visible = !this.world.atmosphere;
    const chapter = CHAPTERS[state.chapter];
    (this.scene.background as Color).setHex(chapter.palette.fog);
    (this.scene.fog as FogExp2).color.setHex(chapter.palette.fog);
    this.sunlight.color.setHex(chapter.palette.light);
    this.fillLight.color.setHex(chapter.palette.emissive).lerp(new Color(0xffffff), 0.65);
    this.target.set(state.player.x, 0, state.player.z);
    this.renderer.renderLists.dispose();
  }

  render(state: GameState, dt: number, keyboardTargetId?: number, keyboardAiming = false): void {
    if (this.worldReference !== state.world) this.loadWorld(state);
    // Pause the entire presentation clock, not only the simulation/atmosphere.
    // This preserves frozen windups, particles, corpses, water, and light phases.
    if (state.phase === 'paused') dt = 0;
    this.totalTime += dt;
    const motion = !this.settings.reducedMotion;
    const menu = state.phase === 'menu';
    const titleTransition = this.currentPhase !== state.phase && (this.currentPhase === '' || this.currentPhase === 'menu' || menu);
    this.currentPhase = state.phase;
    const desired = menu ? this.desiredTarget.set(state.world.spawn.x - 1, 0.5, state.world.spawn.z - 11) : this.desiredTarget.set(state.player.x, 0.4, state.player.z - 0.8);
    // Compose title transitions immediately, while pausing preserves the exact
    // camera position instead of snapping an unfinished follow movement.
    if (titleTransition) this.target.copy(desired);
    else this.target.lerp(desired, 1 - Math.exp(-dt * (menu ? 1.3 : 7)));
    const orbit = menu && motion ? Math.sin(this.totalTime * 0.055) * 2 : 0;
    this.framing = motion ? this.framing + (this.settings.cameraZoom - this.framing) * (1 - Math.exp(-dt * 8)) : this.settings.cameraZoom;
    const distance = menu ? 1.12 : 0.95 / this.framing;
    this.camera.position.set(this.target.x + (18.5 + orbit) * distance, this.target.y + 24 * distance, this.target.z + (21 - orbit) * distance);
    this.shake = Math.max(0, this.shake - dt * 0.7);
    if (motion && this.shake > 0 && this.settings.cameraShake > 0 && state.phase === 'playing') {
      this.camera.position.x += Math.sin(this.totalTime * 107) * this.shake * this.settings.cameraShake;
      this.camera.position.z += Math.cos(this.totalTime * 83) * this.shake * this.settings.cameraShake;
    }
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
    this.sunlight.position.set(this.target.x - 14, 29, this.target.z - 12);
    this.sunlight.target.position.set(this.target.x, 0, this.target.z);
    this.sunlight.target.updateMatrixWorld();
    this.world!.update(this.totalTime, motion, this.target.x, this.target.z,
      this.settings.quality, this.height * this.renderer.getPixelRatio(), menu || state.phase === 'playing');
    this.dust.position.set(this.target.x, motion ? Math.sin(this.totalTime * 0.09) * 1.5 : 0, this.target.z);
    this.dust.rotation.y = motion ? this.totalTime * 0.003 : 0;
    this.cursor.visible = !menu && !keyboardAiming && state.phase === 'playing' && this.cursorPoint !== null;
    if (this.cursorPoint) this.cursor.position.set(this.cursorPoint.x, 0.05, this.cursorPoint.z);
    this.syncActors(state, dt);
    this.syncEffects(state);
    this.syncProjectiles(state);
    this.syncLoot(state);
    this.updateParticles(dt);
    this.updateLabels(state, keyboardTargetId);
    this.grade.uniforms.time.value = motion ? this.totalTime : 0;
    this.renderer.info.reset();
    this.composer.render(dt);
  }

  private syncActors(state: GameState, dt: number): void {
    const alive = new Set<number>();
    for (const actor of [state.player, ...state.enemies]) {
      alive.add(actor.id);
      this.actorStates.set(actor.id, actor);
      let visual = this.actors.get(actor.id);
      if (!visual) {
        visual = this.factory.create(actor.kind);
        this.actors.set(actor.id, visual);
        this.scene.add(visual.group);
      }
      const weapon = actor.kind === 'player' ? equippedLegendaryWeapon(actor) : undefined;
      if (actor.kind === 'player') visual.setLegendaryWeapon(weapon, this.factory, this.starterAssets);
      visual.update(actor, dt, this.totalTime, !this.settings.reducedMotion);
      if (weapon && actor.hp > 0 && state.phase === 'playing' && dt > 0 && !this.settings.reducedMotion && this.settings.quality !== 'low' && this.totalTime >= this.nextWeaponTrail) {
        const swinging = actor.kind === 'player' && actor.lastAction === 'attack' && actor.attackTimer > 0;
        this.nextWeaponTrail = this.totalTime + (swinging ? 0.055 : 0.20);
        visual.weaponTip(this.weaponTip, weapon);
        this.emit(this.weaponTip.x, this.weaponTip.y, this.weaponTip.z, swinging ? 3 : 1, weapon.color, swinging ? 1.35 : 0.35);
      }
      visual.group.visible = actor.hp > 0 || actor.kind === 'player';
    }
    for (const [id, visual] of this.actors) if (!alive.has(id)) {
      const actor = this.actorStates.get(id);
      if (actor && actor.kind !== 'player' && actor.hp <= 0) {
        visual.group.visible = true;
        this.corpses.push({ visual, actor: { ...actor, windup: 0, attackTimer: 0, hurtTimer: 0, mode: 'idle' }, age: 0 });
      } else { this.scene.remove(visual.group); visual.dispose(); }
      this.actorStates.delete(id);
      this.actors.delete(id);
    }
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const corpse = this.corpses[i]; corpse.age += dt;
      if (corpse.age > 5.5 || i < this.corpses.length - 16) {
        this.emit(corpse.actor.x, 0.12, corpse.actor.z, 5, 0x827c71, 0.45);
        this.scene.remove(corpse.visual.group); corpse.visual.dispose(); this.corpses.splice(i, 1); continue;
      }
      corpse.visual.update(corpse.actor, dt, this.totalTime, !this.settings.reducedMotion);
      corpse.visual.group.position.y -= Math.max(0, corpse.age - 3.8) * 0.42;
    }
  }

  private syncEffects(state: GameState): void {
    const active = new Set<number>();
    for (const effect of state.effects) {
      active.add(effect.id);
      let visual = this.effects.get(effect.id);
      if (!visual) { visual = this.effectFactory.create(effect); this.effects.set(effect.id, visual); this.scene.add(visual.group); }
      this.effectFactory.update(visual, effect);
    }
    for (const [id, visual] of this.effects) if (!active.has(id)) { this.disposeEffect(visual); this.effects.delete(id); }
  }

  private disposeEffect(visual: EffectVisual): void {
    this.effectFactory.disposeVisual(visual);
  }

  private syncProjectiles(state: GameState): void {
    const active = new Set<number>();
    for (const projectile of state.projectiles) {
      active.add(projectile.id);
      let mesh = this.projectiles.get(projectile.id);
      if (!mesh) {
        mesh = new Mesh(this.projectileGeometry, new MeshBasicMaterial({ color: projectile.color, toneMapped: false }));
        this.projectiles.set(projectile.id, mesh);
        this.scene.add(mesh);
      }
      mesh.position.set(projectile.x, 0.95, projectile.z);
      mesh.scale.set(1, 1, projectile.hostile ? 1.8 : 3.5);
      mesh.rotation.y = Math.atan2(projectile.vx, projectile.vz);
      if (state.phase === 'playing' && !this.settings.reducedMotion && hash3(projectile.id, Math.floor(this.totalTime * 60), 3) > 0.5) this.emit(projectile.x, 0.95, projectile.z, 1, projectile.color, 0.3);
    }
    for (const [id, mesh] of this.projectiles) if (!active.has(id)) {
      this.scene.remove(mesh);
      (mesh.material as Material).dispose();
      this.projectiles.delete(id);
    }
  }

  private makeLoot(drop: LootDrop): Group {
    const group = new Group();
    const color = drop.item ? new Color(RARITY_COLORS[drop.item.rarity]) : new Color(drop.kind === 'gold' ? 0xd3ad69 : 0xb85b4e);
    const potion = getLegendaryPotion(drop.item?.power);
    const artId = potion?.id ?? (drop.item && (legendaryWeapon(drop.item) ?? starterArt(drop.item))?.id);
    if (artId) {
      const object = this.starterAssets.create(artId);
      object.rotation.z = 0.45 + (drop.id % 7) * 0.19;
      group.add(object);
    } else {
      // Legacy and later generic loot retains the familiar marker.
      const object = new Mesh(this.lootGeometry, new MeshBasicMaterial({ color }));
      object.position.y = 0.16;
      object.rotation.y = 0.4;
      group.add(object);
    }
    if (drop.kind === 'item') {
      const material = new MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
      const beam = new Mesh(this.beamGeometry, material);
      beam.position.y = 1.28;
      group.add(beam);
      const crossing = new Mesh(this.beamGeometry, material);
      crossing.rotation.y = Math.PI / 2;
      crossing.position.y = 1.28;
      group.add(crossing);
    }
    this.scene.add(group);
    return group;
  }

  private syncLoot(state: GameState): void {
    const active = new Set<number>();
    for (const drop of state.loot) {
      active.add(drop.id);
      let group = this.loot.get(drop.id);
      if (!group) { group = this.makeLoot(drop); this.loot.set(drop.id, group); }
      group.position.set(drop.x, 0, drop.z);
    }
    for (const [id, group] of this.loot) if (!active.has(id)) { this.disposeLoot(group); this.loot.delete(id); }
  }

  private disposeLoot(group: Group): void {
    const materials = new Set<Material>();
    group.children.forEach(child => {
      if (!child.userData.sharedStarterSurface) materials.add((child as Mesh).material as Material);
    });
    materials.forEach(material => material.dispose());
    this.scene.remove(group);
  }

  private emit(x: number, y: number, z: number, count: number, color: number, speed: number, direction?: { angle: number; arc: number }, style = STANDARD_PARTICLE): void {
    if (this.settings.reducedMotion) count = Math.min(count, 5);
    for (let i = 0; i < count; i++) {
      const particle = this.particles[this.particleCursor++ % this.particles.length];
      const fraction = hash3(this.particleCursor, 1, 9);
      const a = direction ? Math.PI / 2 - direction.angle + (fraction - 0.5) * direction.arc : fraction * Math.PI * 2;
      const velocity = (0.25 + hash3(this.particleCursor, 3, 9) * 0.75) * speed;
      Object.assign(particle, { x, y, z, vx: Math.cos(a) * velocity, vy: velocity * (0.3 + hash3(this.particleCursor, 4, 9) * 0.6) * style.lift, vz: Math.sin(a) * velocity, life: (0.35 + hash3(this.particleCursor, 2, 9) * 0.4) * style.lifetime, size: 0.028 + hash3(this.particleCursor, 5, 9) * 0.05, gravity: style.gravity, stretch: style.stretch, drag: style.drag });
      particle.maxLife = particle.life;
      particle.color.setHex(color);
    }
  }

  private updateParticles(dt: number): void {
    this.particles.forEach((particle, index) => {
      particle.life -= dt;
      if (particle.life <= 0) { this.transform.scale.setScalar(0); this.transform.position.set(0, -100, 0); }
      else {
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;
        particle.z += particle.vz * dt;
        particle.vy -= dt * particle.gravity;
        const drag = Math.max(0, 1 - dt * particle.drag);
        particle.vx *= drag; particle.vz *= drag;
        this.transform.position.set(particle.x, Math.max(0.035, particle.y), particle.z);
        const size = particle.size * Math.min(1, particle.life * 4);
        this.transform.scale.set(size, size, size * particle.stretch);
        if (particle.stretch > 1.5) this.transform.rotation.set(-Math.atan2(particle.vy, Math.hypot(particle.vx, particle.vz)), Math.atan2(particle.vx, particle.vz), 0, 'YXZ');
        else this.transform.rotation.set(particle.life * 3, particle.life * 5, 0, 'XYZ');
      }
      this.transform.updateMatrix();
      this.particleMesh.setMatrixAt(index, this.transform.matrix);
      this.particleMesh.setColorAt(index, particle.color);
    });
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
  }

  handleEvent(event: GameEvent): void {
    const x = event.x ?? 0;
    const z = event.z ?? 0;
    if (event.type === 'hit') this.emit(x, 1, z, event.critical ? 24 : 12, event.critical ? 0xffdd96 : 0xcca484, 3.5);
    if (event.type === 'kill') this.emit(x, 0.7, z, 24, 0x756d61, 2.6);
    if (event.type === 'player-hit') { this.shake = 0.12; this.emit(x, 1, z, 10, 0xc8826b, 2.2); }
    if (event.type === 'cast') {
      if (event.kind === 'nova') {
        const weapon = legendaryWeaponDefinition(event.weaponId);
        // A signature Nova has its own burst. Do not double the particle budget or paint orange over it.
        if (weapon?.skill !== 'nova') this.emit(x, 0.2, z, 80, weapon?.color ?? 0xffb35b, 6);
        this.shake = 0.16;
      }
      if (event.kind === 'dodge') this.emit(x, 0.2, z, 18, 0xa7b2b5, 1.5);
      if (event.kind === 'potion' && !event.color) this.emit(x, 0.7, z, 20, 0xb7c58d, 1.1);
      if (event.kind === 'archive-pressure' || event.kind === 'furnace-pressure') this.emit(x, 0.15, z, 10, event.kind === 'archive-pressure' ? 0x86cdd0 : 0xf4b275, 0.8);
    }
    if (['seal', 'boss-kill', 'level-up'].includes(event.type)) this.emit(x, 0.9, z, 90, 0xecc577, 4);
    if (event.type === 'memory' || event.type === 'cache') this.emit(x, 0.9, z, 24, 0xe1c58a, 1.2);
    if (event.type === 'relic') {
      const potion = getLegendaryPotion(event.kind);
      this.emit(x, 0.6, z, potion ? 24 : 20, potion?.color ?? (event.kind === 'lance-chain' ? 0x91d4e2 : 0xf1ba70), potion ? 1.7 : 2.5);
    }
    if (event.type === 'pickup' && event.weaponId) {
      const weapon = legendaryWeaponDefinition(event.weaponId);
      if (weapon) this.emit(x, 0.5, z, this.settings.quality === 'low' ? 10 : 24, weapon.accent, 1.8);
    }
    if (event.type === 'weapon') {
      const weapon = legendaryWeaponDefinition(event.kind);
      if (!weapon) return;
      const scale = this.settings.quality === 'low' ? 0.35 : this.settings.quality === 'balanced' ? 0.65 : 1;
      const direction = weapon.skill === 'nova' ? undefined : { angle: event.angle ?? 0, arc: weapon.skill === 'attack' ? 2.3 + (weapon.bonus.arc ?? 0) : 0.42 };
      const count = weapon.skill === 'nova' ? 64 : weapon.skill === 'attack' ? 28 : 24;
      const speed = weapon.skill === 'nova' ? 5.4 : weapon.skill === 'attack' ? 4.0 : 6.2;
      const style = this.settings.reducedMotion ? STANDARD_PARTICLE : SIGNATURE_PARTICLES[weapon.id] ?? STANDARD_PARTICLE;
      this.emit(x, weapon.skill === 'nova' ? 0.22 : 0.72, z, Math.ceil(count * scale), weapon.color, speed, direction, style);
      if (!this.settings.reducedMotion) this.emit(x, 0.65, z, Math.ceil(count * scale * 0.25), weapon.accent, speed * 0.65, direction, style);
    }
  }

  private label(id: string, className: string): HTMLElement {
    let element = this.labels.get(id);
    if (!element) {
      element = document.createElement('div');
      element.className = className;
      this.labelsRoot.append(element);
      this.labels.set(id, element);
    }
    return element;
  }

  private updateLabels(state: GameState, keyboardTargetId?: number): void {
    const active = new Set<string>();
    if (state.phase === 'menu') { this.labelsRoot.hidden = true; return; }
    this.labelsRoot.hidden = false;
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0 || enemy.boss || Math.hypot(enemy.x - state.player.x, enemy.z - state.player.z) > 14) continue;
      if (enemy.hp >= enemy.maxHp && enemy.mode === 'idle' && !enemy.elite) continue;
      const id = `enemy-${enemy.id}`;
      active.add(id);
      const point = this.project(enemy.x, enemy.z, enemy.kind === 'brute' ? 2.95 : 2.3);
      const label = this.label(id, `enemy-health${enemy.elite ? ' elite' : ''}`);
      label.style.transform = `translate(${point.x}px,${point.y}px)`;
      label.hidden = !point.visible;
      if (!label.firstChild) label.innerHTML = '<span></span>';
      (label.firstChild as HTMLElement).style.width = `${Math.max(0, enemy.hp / enemy.maxHp) * 100}%`;
      if (enemy.elite) {
        let name = label.querySelector('b'); if (!name) { name = document.createElement('b'); label.append(name); }
        name.textContent = enemy.name;
      }
    }
    const keyboardTarget = state.phase === 'playing' && keyboardTargetId !== undefined
      ? state.enemies.find(enemy => enemy.id === keyboardTargetId && enemy.hp > 0) : undefined;
    if (keyboardTarget) {
      const id = 'keyboard-target'; active.add(id);
      const point = this.project(keyboardTarget.x, keyboardTarget.z, 0.1);
      const label = this.label(id, 'keyboard-target-label');
      if (!label.firstChild) label.append(document.createElement('span'));
      const copy = `◆ LOCK · ${keyboardTarget.name}`;
      if (label.firstChild!.textContent !== copy) label.firstChild!.textContent = copy;
      label.dataset.targetId = String(keyboardTarget.id);
      label.hidden = !point.visible;
      label.style.transform = `translate(${point.x}px,${point.y}px)`;
    }
    const nearbyLoot = state.loot.filter(drop => drop.item && Math.hypot(drop.x - state.player.x, drop.z - state.player.z) <= 11)
      .sort((a, b) => Number(Boolean(getLegendaryPotion(b.item?.power))) - Number(Boolean(getLegendaryPotion(a.item?.power))) || a.id - b.id);
    const placed: { x: number; y: number; height: number }[] = [];
    for (const drop of nearbyLoot) {
      const item = drop.item!;
      const id = `loot-${drop.id}`; active.add(id);
      const point = this.project(drop.x, drop.z, 0.7);
      const flask = getLegendaryPotion(item.power);
      const label = this.label(id, 'loot-label');
      label.classList.toggle('legendary-flask-label', Boolean(flask));
      const copy = flask ? `${item.name} · Flask` : item.name;
      if (label.textContent !== copy) label.textContent = copy;
      label.style.color = RARITY_COLORS[item.rarity];
      // Four bounded candidate rows; preserve the flask's position first rather
      // than drawing two illegible labels over one another. Beams remain visible.
      const height = flask ? 26 : 18;
      const y = [0, -24, -48, -72].map(offset => point.y + offset)
        .find(candidate => candidate >= height && !placed.some(other =>
          Math.abs(other.x - point.x) < 204 && Math.abs(other.y - candidate) < Math.max(height, other.height)));
      label.hidden = !point.visible || y === undefined;
      if (point.visible && y !== undefined) {
        label.style.transform = `translate(${point.x}px,${y}px)`;
        placed.push({ x: point.x, y, height });
      }
    }
    for (const item of state.world.interactables) {
      if (item.used || Math.hypot(item.x - state.player.x, item.z - state.player.z) > 9) continue;
      const id = `discovery-${item.id}`; active.add(id);
      const point = this.project(item.x, item.z, item.kind === 'memory' ? 1.6 : 1.1);
      const label = this.label(id, `discovery-label ${item.kind}`); label.textContent = item.name;
      label.style.transform = `translate(${point.x}px,${point.y}px)`; label.hidden = !point.visible;
    }
    for (const [id, element] of this.labels) if (!active.has(id)) { element.remove(); this.labels.delete(id); }
  }

  enemyAt(point: Vec2, enemies: readonly Enemy[]): Enemy | null {
    let result: Enemy | null = null;
    let distance = Infinity;
    for (const enemy of enemies) {
      const d = Math.hypot(enemy.x - point.x, enemy.z - point.z);
      if (enemy.hp > 0 && d < enemy.radius + 0.8 && d < distance) { result = enemy; distance = d; }
    }
    return result;
  }

  getAtmosphereStats() { return this.world?.atmosphere?.getStats() ?? null; }

  getStats(): { calls: number; triangles: number; geometries: number; textures: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, ...this.renderer.info.memory };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.resizeHandler);
    this.canvas.removeEventListener('webglcontextlost', this.contextLostHandler);
    this.canvas.removeEventListener('webglcontextrestored', this.contextRestoredHandler);
    this.world?.dispose();
    this.actors.forEach(actor => actor.dispose());
    this.corpses.forEach(corpse => corpse.visual.dispose()); this.corpses.length = 0; this.actorStates.clear();
    this.factory.dispose();
    this.effects.forEach(effect => this.disposeEffect(effect));
    this.projectiles.forEach(mesh => (mesh.material as Material).dispose());
    this.loot.forEach(group => this.disposeLoot(group));
    this.starterAssets.dispose();
    for (const geometry of [this.projectileGeometry, this.lootGeometry, this.beamGeometry, this.dust.geometry, this.particleMesh.geometry, this.cursor.geometry]) geometry.dispose();
    for (const object of [this.dust, this.particleMesh, this.cursor]) (object.material as Material).dispose();
    this.effectFactory.dispose();
    this.particleMesh.dispose();
    this.sunlight.shadow.dispose();
    this.environmentTarget.dispose();
    this.ssao.dispose(); this.bloom.dispose(); this.grade.dispose(); this.output.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.canvas.remove();
    this.labelsRoot.remove();
  }
}
