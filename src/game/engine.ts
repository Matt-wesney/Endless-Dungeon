import { clamp, distance, Random, TAU } from '../core/math';
import { findPath, hasLineOfSight, isWalkable, moveWithCollision, nearestWalkable } from '../core/navigation';
import { CHAPTERS, FLASK_REFILL_COST, INVENTORY_CAPACITY, MAX_GROUND_FLASKS, MAX_GROUND_GOLD, MAX_GROUND_ITEMS, MEMORIES, RARITY_COLORS, TALENTS } from './content';
import { createPlayer, createRelic, deriveStats, hasRelicPower, rollItem, salvageValue, skillCooldown, xpRequired } from './progression';
import { decodeSave, encodeSave } from './save';
import { inCombatFootprint } from './combat-footprint';
import { availablePotionPool, equippedPotion, getLegendaryPotion, potionBlockedReason, potionEquipBlockedReason, potionHealing, POTION_DROP_CHANCE, rollLegendaryPotion } from './legendary-potions';
import { cleaveFootprint, createLegendaryWeapon, eliteLegendaryRoll, equippedLegendaryWeapon } from './legendary-weapons';
import type { AreaEffect, Enemy, EnemyKind, GameEvent, GameState, InputFrame, ItemSlot, Player, Projectile, SkillId, Vec2 } from './types';
import { EMPTY_INPUT } from './types';
import { createWorld, regionAt } from './world';
import { getFlaskRefillPrompt, getInteraction } from './interaction';
import { RealmPressure } from './realm-pressure';
import { planKeeperPattern } from './keeper-patterns';
import { isLateKeeperChapter, isOssuaryWitness, KEEPER_TRANSITION_SECONDS, lateKeeperPhase, planLateKeeper } from './late-keeper-patterns';

const STEP = 1 / 60;
const ENEMY_BASE = {
  husk: { hp: 43, damage: 9, speed: 2.55, radius: 0.44, name: 'Ashbound Penitent', xp: 24 },
  stalker: { hp: 34, damage: 10, speed: 3.5, radius: 0.4, name: 'Hollow Stalker', xp: 30 },
  acolyte: { hp: 38, damage: 11, speed: 2.15, radius: 0.43, name: 'Choir Acolyte', xp: 32 },
  brute: { hp: 114, damage: 18, speed: 1.85, radius: 0.72, name: 'Ironbound Mourner', xp: 62 },
  boss: { hp: 2400, damage: 42, speed: 2.2, radius: 1.1, name: 'Seal Keeper', xp: 240 },
} as const;

interface PendingAction {
  sourceId: number; delay: number; type: 'melee' | 'shot' | 'charge' | 'summon';
  angle: number; damage: number; count: number; spread: number; speed: number;
  spawnPoint?: Vec2; straightCharge?: boolean;
}
interface Charge { vx: number; vz: number; remaining: number; hit: boolean; straight?: boolean }
interface Navigation { path: Vec2[]; nextUpdate: number }

/** Authoritative fixed-step gameplay. The renderer observes this state; it never awards damage or loot. */
export class GameEngine {
  state: GameState;
  private random: Random;
  private readonly realmPressure = new RealmPressure();
  private nextId = 1;
  private accumulator = 0;
  private events: GameEvent[] = [];
  private pendingActions: PendingAction[] = [];
  private charges = new Map<number, Charge>();
  private navigation = new Map<number, Navigation>();
  private alerted = new Set<number>();
  private playerPath: Vec2[] = [];
  private playerStuckTime = 0;
  private moveTarget: Vec2 | null = null;
  private dodgeVector: Vec2 = { x: 0, z: -1 };
  private pendingCleave: { delay: number; angle: number } | null = null;
  private echoes: { x: number; z: number; delay: number; radius: number; damage: number; color: number }[] = [];
  private trailPatches = 0;
  private trailDistance = 0;
  private interactHeld = false;
  private lastToast = new Map<string, number>();
  private latched: InputFrame = { ...EMPTY_INPUT };

  constructor(seed = Date.now() >>> 0) {
    this.random = new Random(seed);
    this.state = this.makeState(seed >>> 0);
  }

  private makeState(seed: number): GameState {
    const world = createWorld(0, seed);
    return {
      phase: 'menu', chapter: 0, time: 0, seed, player: createPlayer(), world,
      enemies: [], projectiles: [], effects: [], loot: [],
      objective: { seals: 0, totalSeals: 3, bossAwake: false, bossDefeated: false },
      stats: { kills: 0, damageDealt: 0, damageTaken: 0, itemsFound: 0, sealsBound: 0, elapsed: 0, deaths: 0, chaptersCleared: 0 },
      checkpoint: { ...world.spawn }, journal: [],
      discovery: { currentRegionId: '', visitedRegionIds: [], memoryIds: [], cacheIds: [] },
    };
  }

  startNew(seed = this.state.seed): void {
    this.random = new Random(seed);
    this.nextId = 1;
    this.state = this.makeState(seed >>> 0);
    this.resetTransient();
    this.enterChapter(0);
  }

  private resetTransient(): void {
    this.accumulator = 0;
    this.realmPressure.reset();
    this.pendingActions = [];
    this.charges.clear(); this.navigation.clear(); this.alerted.clear();
    this.playerPath = []; this.playerStuckTime = 0; this.moveTarget = null; this.pendingCleave = null;
    this.echoes = []; this.trailPatches = 0; this.trailDistance = 0;
    this.interactHeld = false; this.latched = { ...EMPTY_INPUT }; this.lastToast.clear();
    this.events = [];
  }

  private enterChapter(chapter: number): void {
    this.resetTransient();
    const state = this.state;
    state.chapter = chapter;
    state.world = createWorld(chapter, state.seed);
    state.phase = 'playing';
    state.enemies = []; state.projectiles = []; state.effects = []; state.loot = [];
    state.objective = { seals: 0, totalSeals: 3, bossAwake: false, bossDefeated: false };
    state.checkpoint = { ...state.world.spawn };
    state.discovery.currentRegionId = '';
    Object.assign(state.player, state.world.spawn);
    state.player.angle = Math.PI;
    state.player.hp = state.player.maxHp; state.player.mana = state.player.maxMana;
    state.player.potions = state.player.maxPotions;
    state.player.invulnerable = 1.5; state.player.dodgeTimer = 0;
    state.player.hurtTimer = 0; state.player.attackTimer = 0;
    for (const key of Object.keys(state.player.cooldowns) as SkillId[]) state.player.cooldowns[key] = 0;
    for (const encounter of state.world.encounters) {
      for (let i = 0; i < encounter.count; i++) {
        const angle = i / encounter.count * TAU + this.random.range(-0.3, 0.3);
        const spread = encounter.count === 1 ? 0 : this.random.range(0.8, 2.2);
        const point = nearestWalkable(state.world, { x: encounter.x + Math.sin(angle) * spread, z: encounter.z + Math.cos(angle) * spread }, ENEMY_BASE[encounter.kind].radius);
        if (point) state.enemies.push(this.createEnemy(encounter.kind, point, encounter.elite ?? false, undefined, encounter.id));
      }
    }
    this.emit({ type: 'chapter', text: CHAPTERS[chapter]!.title, kind: String(chapter) });
    this.updateDiscovery();
    this.emit({ type: 'save' });
  }

  private createEnemy(kind: EnemyKind, point: Vec2, elite = false, id = this.nextId++, encounterId?: string): Enemy {
    const base = ENEMY_BASE[kind];
    const scale = 1 + this.state.chapter * 0.28;
    const hp = Math.round(base.hp * (kind === 'boss' ? 1 + this.state.chapter * 0.65 : scale) * (elite && kind !== 'boss' ? 1.65 : 1));
    return {
      id, kind, ...point, spawnX: point.x, spawnZ: point.z, angle: Math.PI,
      name: kind === 'boss' ? CHAPTERS[this.state.chapter]!.bossName : this.state.world.encounters.find(encounter => encounter.id === encounterId)?.name ?? `${elite ? 'Exalted ' : ''}${base.name}`,
      ...(encounterId ? { encounterId } : {}),
      elite, boss: kind === 'boss', hp, maxHp: hp, radius: base.radius,
      damage: base.damage * (1 + this.state.chapter * 0.16) * (elite ? 1.2 : 1),
      speed: base.speed * (1 + this.state.chapter * 0.018), cooldown: 0.5 + this.random.next() * 0.65,
      hurtTimer: 0, attackTimer: 0, windup: 0, stun: 0, phase: 1, pattern: 0, mode: 'idle',
    };
  }

  pause(): void {
    if (this.state.phase === 'playing') this.state.phase = 'paused';
    this.accumulator = 0;
    this.latched = { ...EMPTY_INPUT };
    this.playerPath = []; this.playerStuckTime = 0; this.moveTarget = null;
  }
  resume(): void {
    if (this.state.phase === 'paused') this.state.phase = 'playing';
    this.interactHeld = false;
    this.accumulator = 0;
  }

  tick(dt: number, input: InputFrame = { ...EMPTY_INPUT }): void {
    if (this.state.phase !== 'playing' || !Number.isFinite(dt) || dt <= 0) return;
    const previous = this.latched;
    this.latched = {
      moveX: Number.isFinite(input.moveX) ? clamp(input.moveX, -1, 1) : 0,
      moveZ: Number.isFinite(input.moveZ) ? clamp(input.moveZ, -1, 1) : 0,
      aimX: Number.isFinite(input.aimX) ? input.aimX : this.state.player.x,
      aimZ: Number.isFinite(input.aimZ) ? input.aimZ : this.state.player.z - 1,
      attack: previous.attack || input.attack, lance: previous.lance || input.lance,
      nova: previous.nova || input.nova, dodge: previous.dodge || input.dodge,
      potion: previous.potion || input.potion, interact: previous.interact || input.interact,
      ...(input.moveTarget && Number.isFinite(input.moveTarget.x) && Number.isFinite(input.moveTarget.z) ? { moveTarget: input.moveTarget } : {}),
    };
    this.accumulator += Math.min(dt, 0.1);
    while (this.accumulator >= STEP && this.state.phase === 'playing') {
      this.step(STEP, this.latched);
      this.accumulator -= STEP;
      this.latched = { ...this.latched, attack: input.attack, lance: input.lance, nova: input.nova, dodge: input.dodge, potion: input.potion, interact: input.interact };
    }
    // Keep only button edges that have not yet reached a simulation step.
    if (this.accumulator < STEP && dt >= STEP) this.latched = { ...this.latched, attack: false, lance: false, nova: false, dodge: false, potion: false, interact: false };
  }

  private step(dt: number, input: InputFrame): void {
    const state = this.state;
    state.time += dt; state.stats.elapsed += dt;
    const player = state.player;
    for (const key of Object.keys(player.cooldowns) as SkillId[]) player.cooldowns[key] = Math.max(0, player.cooldowns[key] - dt);
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.hurtTimer = Math.max(0, player.hurtTimer - dt);
    player.attackTimer = Math.max(0, player.attackTimer - dt);
    player.mana = Math.min(player.maxMana, player.mana + player.manaRegen * dt);

    if (distance(player.x, player.z, input.aimX, input.aimZ) > 0.1 && player.dodgeTimer <= 0) player.angle = Math.atan2(input.aimX - player.x, input.aimZ - player.z);
    this.movePlayer(dt, input);
    this.updateDiscovery();
    if (input.potion) this.usePotion();
    if (player.dodgeTimer <= 0) {
      if (input.dodge && player.cooldowns.dodge <= 0) this.dodge(input);
      else if (input.nova && player.cooldowns.nova <= 0 && player.mana >= 28) this.castNova();
      else if (input.lance && player.cooldowns.lance <= 0 && player.mana >= 15) this.castLance();
      else if (input.attack) this.cleave();
    }
    if (input.interact && !this.interactHeld) this.interact();
    this.interactHeld = input.interact;
    if (state.phase !== 'playing') return;

    if (this.pendingCleave) {
      this.pendingCleave.delay -= dt;
      if (this.pendingCleave.delay <= 0) { const angle = this.pendingCleave.angle; this.pendingCleave = null; this.resolveCleave(angle); }
    }
    for (const echo of this.echoes) {
      echo.delay -= dt;
      if (echo.delay <= 0) {
        this.novaBurst(echo, echo.radius, echo.damage, 0.35, echo.color);
        this.emit({ type: 'relic', kind: 'nova-echo', x: echo.x, z: echo.z, text: 'The first flame answers.' });
      }
    }
    this.echoes = this.echoes.filter(echo => echo.delay > 0);
    this.updatePending(dt);
    // A lethal contact is a terminal transition for this step. In particular, friendly
    // projectiles or trails must not award a healing kill after the death event.
    if (state.phase === 'playing') this.updateEnemies(dt);
    if (state.phase === 'playing') this.updateProjectiles(dt);
    if (state.phase === 'playing') this.updateEffects(dt);
    if (state.phase === 'playing') this.updateRealmPressure(dt);
    if (state.phase === 'playing') this.collectLoot(1.65);
    state.enemies = state.enemies.filter(enemy => enemy.hp > 0);
    state.projectiles = state.projectiles.filter(projectile => projectile.life > 0);
    state.effects = state.effects.filter(effect => effect.remaining > 0);
  }

  private movePlayer(dt: number, input: InputFrame): void {
    const player = this.state.player;
    let x = input.moveX; let z = input.moveZ;
    // A route is current input, not a command that survives menus or a new combat intent.
    if (Math.hypot(x, z) > 0.05 || !input.moveTarget) { this.playerPath = []; this.playerStuckTime = 0; this.moveTarget = null; }
    else if (input.moveTarget && (!this.moveTarget || distance(input.moveTarget.x, input.moveTarget.z, this.moveTarget.x, this.moveTarget.z) > 0.4)) {
      this.moveTarget = { x: input.moveTarget.x, z: input.moveTarget.z };
      this.playerPath = findPath(this.state.world, player, input.moveTarget, player.radius);
    }
    if (player.dodgeTimer > 0) {
      player.dodgeTimer = Math.max(0, player.dodgeTimer - dt);
      const point = moveWithCollision(this.state.world, player, this.dodgeVector.x * 16 * dt, this.dodgeVector.z * 16 * dt, player.radius);
      this.trailDistance += distance(player.x, player.z, point.x, point.z);
      player.x = point.x; player.z = point.z;
      if (this.trailPatches > 0 && this.trailDistance >= 0.9) { this.leaveEmberTrail(); this.trailDistance -= 0.9; }
      return;
    }
    if (Math.hypot(x, z) <= 0.05 && this.playerPath.length) {
      // Reach a corner before changing direction. A broad arrival radius cuts through collision margins.
      while (this.playerPath.length && distance(player.x, player.z, this.playerPath[0]!.x, this.playerPath[0]!.z) < 0.035) this.playerPath.shift();
      const waypoint = this.playerPath[0];
      if (waypoint) { x = waypoint.x - player.x; z = waypoint.z - player.z; }
    }
    const length = Math.hypot(x, z);
    if (length < 0.001) return;
    const speed = player.moveSpeed * (player.attackTimer > 0 ? 0.7 : 1);
    const travel = Math.min(speed * dt, length < 1 && this.playerPath.length ? length : speed * dt);
    const point = moveWithCollision(this.state.world, player, x / length * travel, z / length * travel, player.radius);
    if (this.playerPath.length && distance(player.x, player.z, point.x, point.z) < travel * 0.2) {
      this.playerStuckTime += dt;
      if (this.playerStuckTime > 0.18 && this.moveTarget) {
        this.playerPath = findPath(this.state.world, player, this.moveTarget, player.radius);
        this.playerStuckTime = 0;
      }
    } else this.playerStuckTime = 0;
    player.x = point.x; player.z = point.z;
  }

  private cleave(): void {
    const player = this.state.player;
    if (player.cooldowns.attack > 0 || player.attackTimer > 0.27) return;
    player.cooldowns.attack = skillCooldown(player, 'attack');
    player.attackTimer = 0.44;
    player.lastAction = 'attack';
    this.pendingCleave = { delay: 0.12, angle: player.angle };
    this.emit({ type: 'cast', kind: 'attack', x: player.x, z: player.z });
  }

  private resolveCleave(angle: number): void {
    const player = this.state.player;
    const weapon = equippedLegendaryWeapon(player);
    const bonus = weapon?.skill === 'attack' ? weapon.bonus : undefined;
    const footprint = cleaveFootprint(player);
    const slash = this.effect('slash', player, footprint.radius, 0.24, weapon?.color ?? 0xecc48a, { angle, arc: footprint.arc });
    let dealt = 0;
    for (const enemy of this.state.enemies) {
      if (enemy.hp <= 0) continue;
      if (!inCombatFootprint(this.state.world, slash, enemy, enemy.radius)) continue;
      dealt += this.damageEnemy(enemy, player.damage, 'attack');
      player.mana = Math.min(player.maxMana, player.mana + 3);
      if (!enemy.boss) {
        const strong = bonus?.stun !== undefined && (enemy.legendaryStaggerCooldown ?? 0) <= 0;
        enemy.stun = Math.max(enemy.stun, strong ? bonus!.stun! : 0.11);
        if (strong) enemy.legendaryStaggerCooldown = bonus!.staggerCooldown ?? 1.5;
      }
    }
    if (bonus?.lifesteal && dealt > 0) {
      const heal = Math.min(15, player.maxHp - player.hp, Math.round(dealt * bonus.lifesteal));
      if (heal > 0) { player.hp += heal; this.effect('heal', player, 0.85, 0.4, weapon!.color); }
    }
    if (weapon?.skill === 'attack') this.emit({ type: 'weapon', kind: weapon.id, x: player.x, z: player.z, angle });
  }

  private castLance(): void {
    const player = this.state.player;
    if (player.cooldowns.lance > 0 || player.mana < 15) return;
    // Spells accept input immediately and replace the sword pose. Cancel its
    // unfinished contact as dodge does, rather than leaving an invisible strike.
    this.pendingCleave = null;
    player.mana -= 15; player.cooldowns.lance = skillCooldown(player, 'lance'); player.attackTimer = 0.25;
    player.lastAction = 'lance';
    const weapon = equippedLegendaryWeapon(player);
    const bonus = weapon?.skill === 'lance' ? weapon.bonus : undefined;
    const damage = player.damage * 1.75 * (1 + (player.talents.conflagration ?? 0) * 0.12) * (bonus?.damage ?? 1);
    const chained = hasRelicPower(player, 'lance-chain');
    const projectile = this.spawnProjectile(player, player.angle, 20 * (bonus?.speed ?? 1), damage, false, 'ember', (chained ? 4 : 3) + (bonus?.pierce ?? 0));
    if (weapon) projectile.color = weapon.color;
    projectile.bouncesRemaining = chained ? 1 : 0;
    this.emit({ type: 'cast', kind: 'lance', x: player.x, z: player.z });
    if (weapon?.skill === 'lance') this.emit({ type: 'weapon', kind: weapon.id, x: player.x, z: player.z, angle: player.angle });
  }

  private castNova(): void {
    const player = this.state.player;
    if (player.cooldowns.nova > 0 || player.mana < 28) return;
    this.pendingCleave = null;
    player.mana -= 28; player.cooldowns.nova = skillCooldown(player, 'nova'); player.attackTimer = 0.36;
    player.lastAction = 'nova';
    const rank = player.talents.conflagration ?? 0;
    const weapon = equippedLegendaryWeapon(player);
    const bonus = weapon?.skill === 'nova' ? weapon.bonus : undefined;
    const radius = 4.2 + rank * 0.25 + (bonus?.radius ?? 0);
    const damage = player.damage * 1.8 * (1 + rank * 0.12) * (bonus?.damage ?? 1);
    this.novaBurst(player, radius, damage, 0.85, weapon?.color);
    if (hasRelicPower(player, 'nova-echo')) this.echoes.push({ x: player.x, z: player.z, delay: 0.7, radius: radius * 0.8, damage: damage * 0.5, color: weapon?.color ?? 0xffbd73 });
    this.emit({ type: 'cast', kind: 'nova', x: player.x, z: player.z, weaponId: weapon?.id });
    if (weapon?.skill === 'nova') this.emit({ type: 'weapon', kind: weapon.id, x: player.x, z: player.z });
  }

  private novaBurst(point: Vec2, radius: number, damage: number, stun: number, color = 0xffbd73, kind = 'nova'): number {
    this.effect('nova', point, radius, 0.65, color);
    let hits = 0;
    for (const enemy of this.state.enemies) {
      if (enemy.hp <= 0 || distance(point.x, point.z, enemy.x, enemy.z) > radius + enemy.radius || !hasLineOfSight(this.state.world, point, enemy, 0.1)) continue;
      this.damageEnemy(enemy, damage, kind); hits++;
      if (!enemy.boss) enemy.stun = Math.max(enemy.stun, stun);
    }
    return hits;
  }

  private dodge(input: InputFrame): void {
    const player = this.state.player;
    if (player.cooldowns.dodge > 0) return;
    this.trailPatches = 0; this.trailDistance = 0;
    const movement = Math.hypot(input.moveX, input.moveZ);
    this.dodgeVector = movement > 0.1 ? { x: input.moveX / movement, z: input.moveZ / movement } : { x: Math.sin(player.angle), z: Math.cos(player.angle) };
    player.dodgeTimer = 0.32; player.invulnerable = Math.max(player.invulnerable, 0.28);
    player.lastAction = 'dodge';
    player.cooldowns.dodge = skillCooldown(player, 'dodge');
    player.attackTimer = 0; this.pendingCleave = null;
    this.effect('dodge', player, 0.8, 0.4, 0xb6c9cd);
    if (hasRelicPower(player, 'ember-trail')) { this.trailPatches = 6; this.leaveEmberTrail(); this.emit({ type: 'relic', kind: 'ember-trail', x: player.x, z: player.z }); }
    this.emit({ type: 'cast', kind: 'dodge', x: player.x, z: player.z });
  }

  private leaveEmberTrail(): void {
    this.trailPatches--;
    this.effect('hazard', this.state.player, 0.85, 1.6, 0xffb05a, { damage: this.state.player.damage * 0.2, interval: 0.5, sourceId: 0 });
  }

  private usePotion(): void {
    const player = this.state.player;
    if (player.cooldowns.potion > 0 || potionBlockedReason(this.state)) return;
    const potion = equippedPotion(player);
    const before = player.hp;
    const beforeMana = player.mana;
    player.potions--; player.cooldowns.potion = skillCooldown(player, 'potion');
    // A flask is an instant off-hand action. Do not replace an active attack pose/facing.
    if (player.attackTimer <= 0 && player.dodgeTimer <= 0) player.lastAction = 'potion';
    player.hp = Math.min(player.maxHp, player.hp + player.maxHp * potionHealing(player, potion));
    const healed = player.hp - before;
    if (potion) {
      player.mana = Math.min(player.maxMana, player.mana + player.maxMana * potion.ember);
      const ember = player.mana - beforeMana;
      let ward = 0, recovered = 0;
      if (potion.guard > player.invulnerable) {
        player.invulnerable = potion.guard; ward = potion.guard;
        // The visual is advanced later in this very step; compensate its first tick
        // so the last visible ward frame matches actual protection.
        this.effect('potion-ward', player, 0.95, potion.guard, 0xe8dab1, { remaining: potion.guard + STEP });
      }
      for (const skill of potion.reset) {
        const beforeCooldown = player.cooldowns[skill];
        player.cooldowns[skill] = Math.max(0, beforeCooldown - potion.recharge);
        recovered += beforeCooldown - player.cooldowns[skill];
      }
      const targets = potion.burst ? this.novaBurst(player, potion.radius, player.damage * potion.burst, 0.5, potion.color, 'potion-burst') : 0;
      this.emit({ type: 'relic', kind: potion.id, text: potion.name, x: player.x, z: player.z,
        flaskResult: { healed, ember, ward, recovered, targets } });
    }
    if (healed > 0) this.effect('heal', player, 1.5, 0.7, 0xa9d8a3);
    this.emit({ type: 'cast', kind: 'potion', x: player.x, z: player.z, ...(potion ? { color: '#' + potion.color.toString(16).padStart(6, '0') } : {}) });
  }

  private effect(kind: AreaEffect['kind'], point: Vec2, radius: number, duration: number, color: number, values: Partial<AreaEffect> = {}): AreaEffect {
    const effect: AreaEffect = {
      id: this.nextId++, kind, x: point.x, z: point.z, radius, innerRadius: 0, angle: 0, arc: TAU,
      duration, remaining: duration, delay: 0, hostile: false, damage: 0, color,
      sourceId: 0, pulse: 0, interval: 0, triggered: false, ...values,
    };
    this.state.effects.push(effect);
    return effect;
  }

  private updateRealmPressure(dt: number): void {
    for (const site of this.realmPressure.tick(this.state.world, this.state.player, dt)) {
      this.effect('telegraph', site, site.radius, site.warning + 0.38, site.color, {
        delay: site.warning, damage: site.damage, hostile: true, environmental: site.kind,
      });
      this.emit({ type: 'cast', kind: site.kind, x: site.x, z: site.z });
    }
  }

  private markDanger(enemy: Enemy, point: Vec2, radius: number, delay: number, damage: number, linger = 0, innerRadius = 0, shape: { angle?: number; arc?: number } = {}): void {
    const duration = delay + Math.max(0.35, linger);
    this.effect('telegraph', point, radius, duration, CHAPTERS[this.state.chapter]!.palette.emissive, {
      delay, damage, sourceId: enemy.id, hostile: true, interval: linger > 0 ? 0.75 : 0,
      innerRadius, angle: enemy.angle, ...shape,
    });
  }

  private spawnProjectile(source: Player | Enemy, angle: number, speed: number, damage: number, hostile: boolean, kind: Projectile['kind'], pierce = 1): Projectile {
    const projectile: Projectile = {
      id: this.nextId++, kind, x: source.x + Math.sin(angle) * (source.radius + 0.2), z: source.z + Math.cos(angle) * (source.radius + 0.2),
      vx: Math.sin(angle) * speed, vz: Math.cos(angle) * speed, radius: hostile ? 0.28 : 0.22,
      life: hostile ? 4 : 1.7, damage, hostile, sourceId: source.id, pierce, hitIds: [],
      color: hostile ? CHAPTERS[this.state.chapter]!.palette.emissive : 0xffb967,
    };
    this.state.projectiles.push(projectile);
    return projectile;
  }

  private updateEnemies(dt: number): void {
    const player = this.state.player;
    for (const enemy of this.state.enemies) {
      if (this.state.phase !== 'playing') break;
      if (enemy.hp <= 0) continue;
      enemy.cooldown = Math.max(0, enemy.cooldown - dt);
      enemy.hurtTimer = Math.max(0, enemy.hurtTimer - dt);
      enemy.attackTimer = Math.max(0, enemy.attackTimer - dt);
      enemy.windup = Math.max(0, enemy.windup - dt);
      enemy.stun = Math.max(0, enemy.stun - dt);
      if (enemy.legendaryStaggerCooldown) enemy.legendaryStaggerCooldown = Math.max(0, enemy.legendaryStaggerCooldown - dt);
      if (enemy.stun > 0) {
        // Strong stagger interrupts a committed charge; it must not resume without
        // a fresh tell when the stun pose ends. Light sword flinches retain recovery.
        if (enemy.stun > 0.3) this.charges.delete(enemy.id);
        enemy.mode = 'stunned'; continue;
      }
      const charge = this.charges.get(enemy.id);
      if (charge) {
        const travelDt = charge.straight ? Math.min(dt, charge.remaining) : dt;
        const destination = { x: enemy.x + charge.vx * travelDt, z: enemy.z + charge.vz * travelDt };
        // A committed Starfall lane never slides sideways around a pillar.
        if (charge.straight && !hasLineOfSight(this.state.world, enemy, destination, enemy.radius)) {
          this.charges.delete(enemy.id); enemy.mode = 'idle'; continue;
        }
        const point = charge.straight ? destination : moveWithCollision(this.state.world, enemy, charge.vx * dt, charge.vz * dt, enemy.radius);
        enemy.x = point.x; enemy.z = point.z; enemy.mode = 'attack';
        if (!charge.hit && distance(enemy.x, enemy.z, player.x, player.z) < enemy.radius + player.radius + 0.2) {
          this.damagePlayer(enemy.damage * 1.25, 'charge'); charge.hit = true;
        }
        charge.remaining -= dt;
        if (charge.remaining <= 0) this.charges.delete(enemy.id);
        continue;
      }
      if (enemy.windup > 0) { enemy.mode = 'windup'; continue; }
      if (enemy.attackTimer > 0.12) { enemy.mode = 'attack'; continue; }
      const d = distance(enemy.x, enemy.z, player.x, player.z);
      if (d < (enemy.boss ? 28 : 12) && hasLineOfSight(this.state.world, enemy, player, 0.12)) this.alerted.add(enemy.id);
      if (!this.alerted.has(enemy.id)) { enemy.mode = 'idle'; continue; }
      enemy.angle = Math.atan2(player.x - enemy.x, player.z - enemy.z);
      if (enemy.boss) { this.updateBoss(enemy, d, dt); continue; }

      if (enemy.kind === 'acolyte') {
        if (d < 4) {
          this.moveEnemy(enemy, { x: enemy.x - Math.sin(enemy.angle) * 2, z: enemy.z - Math.cos(enemy.angle) * 2 }, dt, false);
        } else if (d > 9 || !hasLineOfSight(this.state.world, enemy, player, 0.15)) this.moveEnemy(enemy, player, dt);
        else enemy.mode = 'idle';
        if (enemy.cooldown <= 0 && d < 12 && hasLineOfSight(this.state.world, enemy, player, 0.15)) {
          enemy.windup = 0.68; enemy.cooldown = 2.25; enemy.mode = 'windup';
          this.pendingActions.push({ sourceId: enemy.id, delay: 0.68, type: 'shot', angle: enemy.angle, damage: enemy.damage, count: enemy.elite ? 3 : 1, spread: 0.38, speed: 8.5 });
          this.effect('telegraph', enemy, 0.9, 0.68, 0xe38874, { sourceId: enemy.id, delay: 0.68, hostile: true, angle: enemy.angle });
        }
      } else if (enemy.kind === 'brute') {
        if (d > 2.6) this.moveEnemy(enemy, player, dt);
        if (enemy.cooldown <= 0 && d < 3.2) {
          enemy.windup = 0.95; enemy.cooldown = 2.65; enemy.mode = 'windup';
          this.markDanger(enemy, enemy, 2.7, 0.95, enemy.damage);
        }
      } else if (enemy.kind === 'stalker' && enemy.cooldown <= 0 && d > 3.2 && d < 8 && hasLineOfSight(this.state.world, enemy, player, enemy.radius)) {
        enemy.windup = 0.7; enemy.cooldown = 2.6; enemy.mode = 'windup';
        this.effect('telegraph', { x: player.x, z: player.z }, 1.3, 0.7, 0xe38874, { delay: 0.7, sourceId: enemy.id, hostile: true });
        this.pendingActions.push({ sourceId: enemy.id, delay: 0.7, type: 'charge', angle: enemy.angle, damage: enemy.damage, count: 0, spread: 0, speed: 12 });
      } else {
        if (d > enemy.radius + player.radius + 0.65) this.moveEnemy(enemy, player, dt);
        if (enemy.cooldown <= 0 && d < enemy.radius + player.radius + 1.15) {
          enemy.windup = 0.58; enemy.cooldown = enemy.kind === 'stalker' ? 1.5 : 1.65; enemy.mode = 'windup';
          this.effect('telegraph', enemy, 1.65, 0.58, 0xe38874, { delay: 0.58, sourceId: enemy.id, hostile: true, angle: enemy.angle, arc: Math.PI * 0.95 });
          this.pendingActions.push({ sourceId: enemy.id, delay: 0.58, type: 'melee', angle: enemy.angle, damage: enemy.damage, count: 0, spread: 0, speed: 0 });
        }
      }
    }
  }

  private moveEnemy(enemy: Enemy, target: Vec2, dt: number, route = true): void {
    let waypoint = target;
    if (route && !hasLineOfSight(this.state.world, enemy, target, enemy.radius)) {
      let nav = this.navigation.get(enemy.id);
      if (!nav || nav.nextUpdate < this.state.time) {
        nav = { path: findPath(this.state.world, enemy, target, enemy.radius), nextUpdate: this.state.time + 0.75 + enemy.id % 5 * 0.08 };
        this.navigation.set(enemy.id, nav);
      }
      while (nav.path.length && distance(enemy.x, enemy.z, nav.path[0]!.x, nav.path[0]!.z) < 0.5) nav.path.shift();
      if (!nav.path.length) { enemy.mode = 'idle'; return; }
      waypoint = nav.path[0]!;
    }
    let dx = waypoint.x - enemy.x; let dz = waypoint.z - enemy.z;
    const magnitude = Math.hypot(dx, dz);
    if (magnitude < 0.05) { enemy.mode = 'idle'; return; }
    dx /= magnitude; dz /= magnitude;
    for (const other of this.state.enemies) {
      if (other.id === enemy.id || other.hp <= 0) continue;
      const d = distance(enemy.x, enemy.z, other.x, other.z);
      const personalSpace = enemy.radius + other.radius + 0.2;
      if (d < personalSpace && d > 0.001) {
        const strength = (personalSpace - d) / personalSpace * 1.3;
        dx += (enemy.x - other.x) / d * strength;
        dz += (enemy.z - other.z) / d * strength;
      }
    }
    const length = Math.hypot(dx, dz) || 1;
    const point = moveWithCollision(this.state.world, enemy, dx / length * enemy.speed * dt, dz / length * enemy.speed * dt, enemy.radius);
    enemy.x = point.x; enemy.z = point.z; enemy.mode = 'move';
  }

  private updatePending(dt: number): void {
    for (const action of this.pendingActions) {
      if (this.state.phase !== 'playing') break;
      action.delay -= dt;
      const enemy = this.state.enemies.find(entry => entry.id === action.sourceId && entry.hp > 0);
      if (!enemy || enemy.stun > 0.3) { action.delay = -1; continue; }
      if (action.delay > 0) continue;
      enemy.attackTimer = 0.35;
      if (action.type === 'melee') {
        const player = this.state.player;
        const slash = this.effect('slash', enemy, 1.65, 0.25, 0xe29a82, { angle: action.angle, arc: Math.PI * 0.95 });
        if (inCombatFootprint(this.state.world, slash, player, player.radius)) this.damagePlayer(action.damage, 'melee');
      } else if (action.type === 'shot') {
        const kind: Projectile['kind'] = this.state.chapter === 1 ? 'tide' : this.state.chapter === 4 ? 'thorn' : this.state.chapter > 4 ? 'star' : 'bolt';
        for (let i = 0; i < action.count; i++) {
          const offset = action.count === 1 ? 0 : (i / (action.count - 1) - 0.5) * action.spread;
          this.spawnProjectile(enemy, action.angle + offset, action.speed, action.damage, true, kind);
        }
      } else if (action.type === 'charge') {
        this.charges.set(enemy.id, { vx: Math.sin(action.angle) * action.speed, vz: Math.cos(action.angle) * action.speed, remaining: enemy.boss ? 0.55 : 0.42, hit: false, straight: action.straightCharge });
        enemy.angle = action.angle;
      } else if (action.spawnPoint) {
        // Authored Regent witnesses use the exact announced floor position.
        // Restored witnesses also count against the cap; no repeated spawn loop.
        const point = action.spawnPoint;
        if (this.state.enemies.length < 54 && this.livingWitnesses() < 2 && isWalkable(this.state.world, point.x, point.z, ENEMY_BASE.acolyte.radius)
          && distance(point.x, point.z, this.state.player.x, this.state.player.z) > 1.5) {
          const summoned = this.createEnemy('acolyte', point);
          summoned.name = 'Ossuary Witness'; this.state.enemies.push(summoned); this.alerted.add(summoned.id);
          this.effect('seal', point, 1, 0.7, 0xc1bdaa);
        }
      } else {
        for (let i = 0; i < action.count && this.state.enemies.length < 54; i++) {
          const angle = this.random.range(0, TAU);
          const point = nearestWalkable(this.state.world, { x: enemy.x + Math.sin(angle) * 3, z: enemy.z + Math.cos(angle) * 3 }, 0.44);
          if (point) { const summoned = this.createEnemy(i % 2 === 0 ? 'husk' : 'stalker', point); this.state.enemies.push(summoned); this.alerted.add(summoned.id); this.effect('seal', point, 1, 0.7, 0xc1bdaa); }
        }
      }
    }
    this.pendingActions = this.pendingActions.filter(action => action.delay > 0);
  }

  private livingWitnesses(): number {
    return this.state.enemies.filter(enemy => isOssuaryWitness(this.state.chapter, enemy) && enemy.hp > 0).length;
  }

  private updateBoss(enemy: Enemy, d: number, dt: number): void {
    const player = this.state.player;
    const chapter = this.state.chapter;
    const late = isLateKeeperChapter(chapter);
    if (late) {
      // Phase changes occur at an action boundary, not by cancelling a
      // currently committed windup or charge. Damage still resolves normally.
      if (enemy.keeperTransition) {
        if (enemy.cooldown > 0) { enemy.mode = 'idle'; return; }
        enemy.keeperTransition = false;
      }
      const targetPhase = lateKeeperPhase(chapter, enemy.hp / enemy.maxHp);
      // A surviving King crossing both thresholds gets the intermediate
      // transition and at least one phase-II pattern before phase III.
      // Lethal damage always wins; there are no invisible HP gates.
      const needsIntermediatePattern = chapter === 6 && enemy.phase === 2 && enemy.pattern === 0;
      if (targetPhase > enemy.phase && !needsIntermediatePattern) {
        const nextPhase = enemy.phase + 1;
        enemy.phase = nextPhase; enemy.pattern = 0; enemy.intent = undefined;
        enemy.windup = 0; enemy.attackTimer = 0; enemy.cooldown = KEEPER_TRANSITION_SECONDS;
        enemy.keeperTransition = true; enemy.mode = 'idle';
        // Give a clean phase-transition interval; unrelated enemies and their
        // projectiles remain genuine threats.
        this.pendingActions = this.pendingActions.filter(action => action.sourceId !== enemy.id);
        this.state.effects = this.state.effects.filter(effect => !effect.hostile || effect.sourceId !== enemy.id);
        this.state.projectiles = this.state.projectiles.filter(projectile => !projectile.hostile || projectile.sourceId !== enemy.id);
        this.charges.delete(enemy.id);
        this.effect('nova', enemy, 3.4, 0.8, CHAPTERS[chapter]!.palette.emissive);
        this.toast(nextPhase === 3 ? 'The Hollow King breaks his final oath.' : enemy.name + ' draws on the broken seal.', 'boss-phase-' + nextPhase);
        this.emit({ type: 'cast', kind: 'keeper-phase', x: enemy.x, z: enemy.z });
        return;
      }
    } else if (enemy.phase === 1 && enemy.hp <= enemy.maxHp * 0.5) {
      enemy.phase = 2;
      enemy.cooldown = 1.6;
      this.effect('nova', enemy, 3.4, 0.8, CHAPTERS[this.state.chapter]!.palette.emissive);
      this.toast(`${enemy.name} draws on the broken seal.`, 'boss-phase');
      if (this.state.chapter === 0) this.pendingActions.push({ sourceId: enemy.id, delay: 0.9, type: 'summon', angle: 0, damage: 0, count: 2, spread: 0, speed: 0 });
    }
    // Late keepers cannot mark a distant player through other rooms.
    const blocked = late && (d > 12 || !hasLineOfSight(this.state.world, enemy, player, 0.12));
    if (enemy.cooldown > 0 || blocked) {
      if (d > 5.5 || blocked) {
        const sanctum = this.state.world.rooms.find(room => room.kind === 'sanctum')!;
        const target = { x: clamp(player.x, sanctum.x - sanctum.w / 2 + 2, sanctum.x + sanctum.w / 2 - 2), z: clamp(player.z, sanctum.z - sanctum.d / 2 + 2, sanctum.z + sanctum.d / 2 - 2) };
        this.moveEnemy(enemy, target, dt);
      } else enemy.mode = 'idle';
      return;
    }
    const pattern = enemy.pattern++;
    if (late) {
      const plan = planLateKeeper(this.state.world, chapter, pattern, enemy.phase, enemy, player, enemy.angle, 2 - this.livingWitnesses());
      const color = CHAPTERS[chapter]!.palette.emissive;
      enemy.intent = plan.name; enemy.windup = plan.windup; enemy.cooldown = plan.cooldown; enemy.mode = 'windup';
      for (const action of plan.actions) {
        if (action.kind === 'area') this.markDanger(enemy, action.point, action.radius, action.delay, enemy.damage * action.damageScale,
          action.linger, action.innerRadius, { angle: action.angle, arc: action.arc });
        else if (action.kind === 'fan') {
          this.pendingActions.push({ sourceId: enemy.id, delay: action.delay, type: 'shot', angle: action.angle, damage: enemy.damage * action.damageScale,
            count: action.count, spread: action.spread, speed: action.speed });
          this.effect('telegraph', enemy, 2.25, action.delay, color, { delay: action.delay, sourceId: enemy.id, hostile: true, angle: action.angle, arc: action.spread });
        } else if (action.kind === 'charge') {
          this.pendingActions.push({ sourceId: enemy.id, delay: action.delay, type: 'charge', angle: action.angle, damage: enemy.damage, count: 0, spread: 0, speed: action.speed, straightCharge: true });
          for (const point of action.warnings) this.effect('telegraph', point, action.warningRadius, action.delay + 0.55, color, { delay: action.delay, sourceId: enemy.id, hostile: true });
        } else {
          this.pendingActions.push({ sourceId: enemy.id, delay: action.delay, type: 'summon', angle: 0, damage: 0, count: 1, spread: 0, speed: 0, spawnPoint: action.point });
          this.effect('telegraph', action.point, 1.1, action.delay, 0xc1bdaa, { delay: action.delay, sourceId: enemy.id, hostile: true });
        }
      }
      this.emit({ type: 'cast', kind: plan.cue, text: plan.name, x: enemy.x, z: enemy.z });
      return;
    }
    const harder = enemy.phase === 2;
    enemy.windup = 1.15; enemy.mode = 'windup';
    enemy.cooldown = harder ? 2.55 : 3.1;
    const fan = (count: number, spread: number, delay = 0.85, angle = enemy.angle, speed = 8.5): void => {
      this.pendingActions.push({ sourceId: enemy.id, delay, type: 'shot', angle, damage: enemy.damage * 0.72, count, spread, speed });
      this.effect('telegraph', enemy, 1.7, delay, CHAPTERS[this.state.chapter]!.palette.emissive, { delay, sourceId: enemy.id, hostile: true, angle, arc: spread });
    };
    switch (this.state.chapter) {
      case 0:
        // Veyr teaches three spatial answers: move inward, cross his flank, then leave marked ground.
        if (pattern % 3 === 0) {
          this.markDanger(enemy, enemy, 5.7, 1.15, enemy.damage * 1.1, 0, 2.6);
          this.markDanger(enemy, enemy, 8.4, 1.75, enemy.damage * 0.95, 0, 6.1);
          enemy.cooldown = 3.4;
          this.emit({ type: 'cast', kind: 'bell-toll', x: enemy.x, z: enemy.z });
        } else if (pattern % 3 === 1) {
          this.markDanger(enemy, enemy, 4.5, 0.95, enemy.damage * 1.15, 0, 0, { angle: enemy.angle, arc: Math.PI * 0.8 });
          this.markDanger(enemy, enemy, 4.5, 1.55, enemy.damage, 0, 0, { angle: enemy.angle + Math.PI, arc: Math.PI * 0.8 });
          enemy.cooldown = 3.1;
        } else {
          const strikes = [{ x: player.x, z: player.z }, { x: player.x - 2.7, z: player.z + 1.2 }, { x: player.x + 2.7, z: player.z - 1.2 }];
          strikes.forEach((point, index) => this.markDanger(enemy, point, 1.8, 0.9 + index * 0.4, enemy.damage * 0.9));
          if (harder) this.markDanger(enemy, enemy, 8.6, 2.05, enemy.damage * 0.9, 0, 6.2);
          enemy.cooldown = 3.5;
        }
        break;
      case 1:
      case 2: {
        const plan = planKeeperPattern(this.state.world, this.state.chapter, pattern, harder, enemy, player, enemy.angle);
        for (const strike of plan.strikes) {
          if (strike.kind === 'fan') fan(strike.count, strike.spread, strike.delay, strike.angle, strike.speed);
          else this.markDanger(enemy, strike.point, strike.radius, strike.delay, enemy.damage * strike.damageScale,
            strike.linger, strike.innerRadius, { angle: strike.angle, arc: strike.arc });
        }
        enemy.windup = plan.windup;
        enemy.cooldown = plan.cooldown;
        this.emit({ type: 'cast', kind: plan.cue, text: plan.name, x: enemy.x, z: enemy.z });
        break;
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (const projectile of this.state.projectiles) {
      if (this.state.phase !== 'playing') break;
      if (projectile.life <= 0) continue;
      projectile.life -= dt;
      const steps = Math.max(1, Math.ceil(Math.hypot(projectile.vx, projectile.vz) * dt / 0.17));
      for (let i = 0; i < steps && projectile.life > 0; i++) {
        projectile.x += projectile.vx * dt / steps; projectile.z += projectile.vz * dt / steps;
        if (!isWalkable(this.state.world, projectile.x, projectile.z, 0.12)) { projectile.life = 0; break; }
        if (projectile.hostile) {
          const player = this.state.player;
          if (distance(projectile.x, projectile.z, player.x, player.z) < projectile.radius + player.radius) {
            this.damagePlayer(projectile.damage, 'projectile'); projectile.life = 0;
            this.effect('impact', projectile, 0.6, 0.3, projectile.color);
          }
        } else {
          for (const enemy of this.state.enemies) {
            if (enemy.hp <= 0 || projectile.hitIds.includes(enemy.id) || distance(projectile.x, projectile.z, enemy.x, enemy.z) >= projectile.radius + enemy.radius) continue;
            projectile.hitIds.push(enemy.id);
            this.damageEnemy(enemy, projectile.damage, 'lance');
            this.effect('impact', projectile, 0.7, 0.32, projectile.color);
            projectile.pierce--;
            if (projectile.pierce <= 0) { projectile.life = 0; break; }
            if ((projectile.bouncesRemaining ?? 0) > 0) {
              projectile.bouncesRemaining = 0;
              const next = this.state.enemies.filter(candidate => candidate.hp > 0 && !projectile.hitIds.includes(candidate.id)
                && distance(projectile.x, projectile.z, candidate.x, candidate.z) <= 6
                && hasLineOfSight(this.state.world, projectile, candidate, 0.12))
                .sort((a, b) => distance(projectile.x, projectile.z, a.x, a.z) - distance(projectile.x, projectile.z, b.x, b.z))[0];
              if (next) {
                const angle = Math.atan2(next.x - projectile.x, next.z - projectile.z);
                const speed = Math.hypot(projectile.vx, projectile.vz);
                projectile.vx = Math.sin(angle) * speed; projectile.vz = Math.cos(angle) * speed;
                projectile.damage *= 0.75;
                this.emit({ type: 'relic', kind: 'lance-chain', x: projectile.x, z: projectile.z });
              }
            }
          }
        }
      }
    }
  }

  private updateEffects(dt: number): void {
    for (const effect of this.state.effects) {
      if (this.state.phase !== 'playing') break;
      effect.remaining -= dt;
      if (effect.kind === 'potion-ward') {
        const player = this.state.player;
        effect.x = player.x; effect.z = player.z;
        effect.remaining = Math.min(effect.remaining, player.invulnerable);
        continue;
      }
      if (effect.remaining <= 0) continue;
      if (effect.damage <= 0) {
        if (effect.hostile && effect.delay > 0 && effect.sourceId !== 0) {
          const source = this.state.enemies.find(enemy => enemy.id === effect.sourceId && enemy.hp > 0);
          if (!source || source.stun > 0.3) { effect.remaining = 0; continue; }
        }
        effect.delay = Math.max(0, effect.delay - dt); continue;
      }
      if (effect.delay > 0) {
        const source = effect.hostile ? this.state.enemies.find(enemy => enemy.id === effect.sourceId && enemy.hp > 0) : null;
        if (effect.hostile && !effect.environmental && (!source || source.stun > 0.3)) { effect.remaining = 0; continue; }
        effect.delay = Math.max(0, effect.delay - dt);
        if (effect.delay > 0) continue;
        effect.kind = effect.interval > 0 ? 'hazard' : 'shockwave';
        if (source) source.attackTimer = 0.35;
      }
      effect.pulse -= dt;
      if (effect.triggered && (effect.interval <= 0 || effect.pulse > 0)) continue;
      effect.triggered = true; effect.pulse = effect.interval;
      if (effect.hostile) {
        if (inCombatFootprint(this.state.world, effect, this.state.player, this.state.player.radius)) this.damagePlayer(effect.damage, effect.kind);
      } else {
        for (const enemy of this.state.enemies) if (enemy.hp > 0 && inCombatFootprint(this.state.world, effect, enemy, enemy.radius)) this.damageEnemy(enemy, effect.damage, 'ember-trail');
      }
    }
  }


  private damageEnemy(enemy: Enemy, raw: number, kind: string): number {
    if (this.state.phase !== 'playing' || enemy.hp <= 0) return 0;
    const critical = this.random.chance(this.state.player.critChance);
    const damage = Math.round(raw * (critical ? 1.65 : 1));
    const dealt = Math.min(enemy.hp, damage);
    enemy.hp = Math.max(0, enemy.hp - damage); enemy.hurtTimer = 0.18;
    this.alerted.add(enemy.id);
    this.state.stats.damageDealt += dealt;
    this.emit({ type: 'hit', x: enemy.x, z: enemy.z, amount: damage, critical, kind });
    if (enemy.hp <= 0) this.enemyKilled(enemy);
    return dealt;
  }

  private damagePlayer(raw: number, kind: string): void {
    const player = this.state.player;
    if (this.state.phase !== 'playing' || player.invulnerable > 0 || player.hp <= 0) return;
    const damage = Math.max(1, Math.round(raw * 100 / (100 + player.armor * 2)));
    const dealt = Math.min(player.hp, damage);
    player.hp = Math.max(0, player.hp - damage); player.hurtTimer = 0.3; player.invulnerable = 0.24;
    this.state.stats.damageTaken += dealt;
    this.emit({ type: 'player-hit', x: player.x, z: player.z, amount: damage, kind });
    if (player.hp <= 0) {
      this.state.phase = 'dead'; this.state.stats.deaths++;
      this.pendingCleave = null; this.playerPath = [];
      this.emit({ type: 'death', x: player.x, z: player.z });
    }
  }

  private enemyKilled(enemy: Enemy): void {
    const state = this.state; const player = state.player;
    this.navigation.delete(enemy.id); this.charges.delete(enemy.id); this.alerted.delete(enemy.id);
    this.emit({ type: 'kill', x: enemy.x, z: enemy.z, kind: enemy.kind });
    // Witnesses can return on checkpoint recovery, so they are encounter
    // pressure rather than renewable progression: no XP, loot, gold, mercy
    // healing or recorded reward-bearing kill. Their removal still resolves.
    if (isOssuaryWitness(state.chapter, enemy)) return;
    state.stats.kills++;
    player.hp = Math.min(player.maxHp, player.hp + (player.talents.mercy ?? 0) * 2);
    this.awardExperience(Math.round(ENEMY_BASE[enemy.kind].xp * (1 + state.chapter * 0.15) * (enemy.elite ? 1.6 : 1)));
    const gold = enemy.boss ? 90 + state.chapter * 30 : this.random.int(3, 9) + state.chapter * 2;
    const goldDrops = state.loot.filter(drop => drop.kind === 'gold');
    const nearbyGold = goldDrops.find(drop => distance(drop.x, drop.z, enemy.x, enemy.z) < 3)
      ?? (goldDrops.length >= MAX_GROUND_GOLD ? goldDrops.reduce((nearest, drop) => distance(drop.x, drop.z, enemy.x, enemy.z) < distance(nearest.x, nearest.z, enemy.x, enemy.z) ? drop : nearest) : undefined);
    if (nearbyGold) nearbyGold.amount = Math.min(10_000_000, nearbyGold.amount + gold);
    else {
      const point = nearestWalkable(state.world, { x: enemy.x + 0.35, z: enemy.z }, 0.18) ?? { x: enemy.x, z: enemy.z };
      state.loot.push({ id: this.nextId++, kind: 'gold', ...point, amount: gold });
    }
    const itemRoom = state.loot.filter(drop => drop.kind === 'item').length < MAX_GROUND_ITEMS;
    if (enemy.boss || (itemRoom && (enemy.elite || this.random.chance(0.27)))) {
      const id = this.nextId++;
      const item = rollItem(this.random, state.chapter, player.level, `relic-${state.seed}-${id}`, enemy.boss);
      const point = nearestWalkable(state.world, { x: enemy.x - 0.4, z: enemy.z + 0.25 }, 0.18) ?? { x: enemy.x, z: enemy.z };
      state.loot.push({ id, kind: 'item', ...point, item, amount: 1 });
    }
    // The ordinary drop (including the existing boss relic) is never replaced.
    // An elite can leave an additional weapon only within the ordinary floor budget.
    if (enemy.boss || (enemy.elite && state.loot.filter(drop => drop.kind === 'item').length < MAX_GROUND_ITEMS && eliteLegendaryRoll(state.seed, state.chapter, enemy.id))) {
      const id = this.nextId++;
      const item = createLegendaryWeapon(state.chapter, player.level, `weapon-${state.seed}-${id}`);
      const point = nearestWalkable(state.world, { x: enemy.x + 0.65, z: enemy.z - 0.5 }, 0.18) ?? { x: enemy.x, z: enemy.z };
      state.loot.push({ id, kind: 'item', ...point, item, amount: 1, ...(enemy.boss ? { bossWeapon: true as const } : {}) });
    }
    if (!enemy.boss && state.loot.filter(drop => drop.kind === 'flask').length < MAX_GROUND_FLASKS && this.random.chance(0.09)) {
      const point = nearestWalkable(state.world, { x: enemy.x, z: enemy.z - 0.4 }, 0.18) ?? { x: enemy.x, z: enemy.z };
      state.loot.push({ id: this.nextId++, kind: 'flask', ...point, amount: 1 });
    }
    // Independent bonus loot: original equipment, flask charges and the combat RNG
    // stay intact. The ordinary cap still reserves the mandatory boss relic.
    if (state.loot.filter(drop => drop.kind === 'item').length < MAX_GROUND_ITEMS) {
      const potionRandom = new Random(this.random.state ^ enemy.id ^ 0x9e3779b9);
      const chance = enemy.boss ? POTION_DROP_CHANCE.boss : enemy.elite ? POTION_DROP_CHANCE.elite : POTION_DROP_CHANCE.ordinary;
      if (potionRandom.chance(chance)) {
        const pool = availablePotionPool(state);
        if (pool.length) {
          const id = this.nextId++;
          const item = rollLegendaryPotion(potionRandom, state.chapter, player.level, `flask-${state.seed}-${id}`, [...pool]);
          const point = nearestWalkable(state.world, { x: enemy.x + 0.7, z: enemy.z + 0.55 }, 0.18) ?? { x: enemy.x, z: enemy.z };
          state.loot.push({ id, kind: 'item', ...point, item, amount: 1 });
        }
      }
    }
    if (enemy.boss) {
      state.objective.bossDefeated = true; state.world.exit.active = true;
      for (const projectile of state.projectiles) if (projectile.hostile) projectile.life = 0;
      for (const effect of state.effects) if (effect.hostile) effect.remaining = 0;
      state.projectiles = state.projectiles.filter(projectile => !projectile.hostile);
      state.effects = state.effects.filter(effect => !effect.hostile);
      this.pendingActions = this.pendingActions.filter(action => action.sourceId !== enemy.id);
      state.journal.push(CHAPTERS[state.chapter]!.revelation);
      player.potions = Math.min(player.maxPotions, player.potions + 1);
      player.hp = Math.min(player.maxHp, player.hp + player.maxHp * 0.25);
      this.emit({ type: 'boss-kill', x: enemy.x, z: enemy.z, text: `${CHAPTERS[state.chapter]!.bossName} has fallen. The descent is open.` });
      this.emit({ type: 'save' });
    }
  }

  private awardExperience(amount: number): void {
    const player = this.state.player;
    if (player.level >= 30) return;
    player.xp += amount;
    while (player.xp >= player.xpToNext && player.level < 30) {
      player.xp -= player.xpToNext; player.level++; player.talentPoints++;
      deriveStats(player);
      player.hp = Math.min(player.maxHp, player.hp + 40); player.mana = player.maxMana;
      this.effect('heal', player, 2.8, 1, 0xf2dc9b);
      this.emit({ type: 'level-up', text: `Level ${player.level} · A new talent awaits`, amount: player.level, x: player.x, z: player.z });
    }
    if (player.level === 30) player.xp = 0;
  }

  private collectLoot(radius: number): void {
    const player = this.state.player;
    // A single free slot should not be taken by a common item while a nearby
    // legendary vessel is collected in the same step. Never discard either reward.
    const close = (drop: GameState['loot'][number]) => distance(drop.x, drop.z, player.x, player.z) <= radius
      && hasLineOfSight(this.state.world, player, drop, 0.1);
    const priority = this.state.loot.filter(drop => getLegendaryPotion(drop.item?.power) && close(drop));
    const preferred = new Set(priority.map(drop => drop.id));
    const ordered = priority.length ? [...priority, ...this.state.loot.filter(drop => !preferred.has(drop.id))] : this.state.loot;
    let collectedFlask = false;
    let collectedWeapon = false;
    this.state.loot = ordered.filter(drop => {
      if (!close(drop)) return true;
      if (drop.kind === 'gold') {
        player.gold = Math.min(10_000_000, player.gold + drop.amount);
        this.emit({ type: 'pickup', kind: 'gold', amount: drop.amount, x: drop.x, z: drop.z });
      } else if (drop.kind === 'flask') {
        if (player.potions >= player.maxPotions) return true;
        player.potions = Math.min(player.maxPotions, player.potions + 1);
        this.emit({ type: 'pickup', kind: 'flask', text: 'Restorative flask replenished', x: drop.x, z: drop.z });
      } else if (drop.item) {
        if (player.inventory.length >= INVENTORY_CAPACITY) { this.toast('Your pack is full. Salvage an unequipped item to make room.', 'full-pack', 5); return true; }
        this.receiveItem(drop.item, drop);
        if (getLegendaryPotion(drop.item.power)) collectedFlask = true;
        if (drop.item.legendaryWeaponId) collectedWeapon = true;
      }
      return false;
    });
    // Save after the full filter, never while an item exists both on the floor and in the pack.
    if (collectedFlask) this.emit({ type: 'save', kind: 'legendary-flask' });
    if (collectedWeapon) this.emit({ type: 'save', kind: 'legendary-weapon' });
  }

  private receiveItem(item: import('./types').Item, point: Vec2): void {
    const player = this.state.player;
    player.inventory.push(item); this.state.stats.itemsFound++;
    // A flask changes F; never silently equip one. Gate recovery uses this same
    // helper, with its save emitted only after the ground item has been removed.
    if (!player.equipment[item.slot] && !getLegendaryPotion(item.power)) { player.equipment[item.slot] = item; deriveStats(player); }
    this.emit({ type: 'pickup', kind: 'item', text: item.name, color: RARITY_COLORS[item.rarity], x: point.x, z: point.z,
      weaponId: item.legendaryWeaponId, ...(item.power ? { itemPower: item.power } : {}) });
  }

  private interact(): void {
    const state = this.state; const player = state.player;
    const prompt = getInteraction(state);
    if (!prompt) { this.collectLoot(3); return; }
    if (!prompt.canUse) { this.toast(prompt.reason ?? 'This cannot be used yet.', `interaction-${prompt.id}`); return; }
    if (prompt.kind === 'memory' || prompt.kind === 'cache') {
      const object = state.world.interactables.find(entry => entry.id === prompt.id)!;
      if (object.used) return;
      if (object.kind === 'memory') {
        const memory = MEMORIES.find(entry => entry.id === object.memoryId)!;
        if (!state.discovery.memoryIds.includes(memory.id)) state.discovery.memoryIds.push(memory.id);
        object.used = true;
        this.effect('seal', object, 1.3, 0.8, 0xa7cfd3);
        this.emit({ type: 'memory', kind: memory.id, text: memory.title, x: object.x, z: object.z });
      } else {
        const id = this.nextId++;
        const item = object.reward.power
          ? createRelic(this.random, state.chapter, player.level, `cache-${state.seed}-${id}`, object.reward.power)
          : rollItem(this.random, state.chapter, player.level, `cache-${state.seed}-${id}`, true);
        player.inventory.push(item); state.stats.itemsFound++;
        if (!player.equipment[item.slot]) { player.equipment[item.slot] = item; deriveStats(player); }
        player.gold = Math.min(10_000_000, player.gold + object.reward.gold);
        object.used = true;
        if (!state.discovery.cacheIds.includes(object.id)) state.discovery.cacheIds.push(object.id);
        this.effect('seal', object, 2, 1, 0xf4c87d);
        this.emit({ type: 'cache', kind: object.id, text: `${item.name} · +${object.reward.gold} gold`, amount: object.reward.gold, x: object.x, z: object.z });
        this.emit({ type: 'pickup', kind: 'item', text: item.name, color: RARITY_COLORS[item.rarity], x: object.x, z: object.z });
      }
      this.emit({ type: 'save' });
      return;
    }
    if (prompt.kind === 'exit') {
      // Recover the unique keeper reward even after a distant ranged kill.
      // The shared interaction prompt has already checked pack capacity.
      const reward = state.loot.find(drop => drop.bossWeapon && drop.item);
      if (reward?.item) {
        this.receiveItem(reward.item, player);
        state.loot = state.loot.filter(drop => drop.id !== reward.id);
      }
      state.stats.chaptersCleared = Math.max(state.stats.chaptersCleared, state.chapter + 1);
      state.phase = state.chapter === 6 ? 'victory' : 'chapter-complete';
      state.projectiles = []; state.effects = []; this.pendingActions = []; this.playerPath = []; this.echoes = [];
      this.emit({ type: 'chapter', text: state.phase === 'victory' ? 'The city is free to rest.' : 'Ember Seal recovered', kind: 'complete' });
      this.emit({ type: 'save' });
      return;
    }
    const shrine = state.world.shrines.find(entry => entry.id === prompt.id);
    if (shrine) {
      if (shrine.activated) {
        if (player.potions < player.maxPotions) this.refillFlasks();
        else this.toast('Ward bound. Your checkpoint is safe.', 'bound-ward');
        return;
      }
      shrine.activated = true; state.objective.seals++; state.stats.sealsBound++;
      state.checkpoint = { x: shrine.x, z: shrine.z };
      player.hp = player.maxHp; player.mana = player.maxMana;
      player.potions = Math.min(player.maxPotions, player.potions + 1);
      this.effect('seal', shrine, 3.5, 1.2, CHAPTERS[state.chapter]!.palette.emissive);
      this.emit({ type: 'seal', x: shrine.x, z: shrine.z, text: `${shrine.name} bound · ${state.objective.seals}/3`, amount: state.objective.seals });
      if (state.objective.seals === 3) {
        state.objective.bossAwake = true;
        const boss = this.createEnemy('boss', state.world.bossSpawn);
        boss.cooldown = 2.5;
        state.enemies.push(boss);
        this.alerted.add(boss.id);
        this.effect('seal', boss, 4, 1.6, CHAPTERS[state.chapter]!.palette.emissive);
        this.emit({ type: 'boss-awake', x: boss.x, z: boss.z, text: CHAPTERS[state.chapter]!.bossName });
      }
      this.emit({ type: 'save' });
      return;
    }
    this.collectLoot(3);
  }

  private updateDiscovery(): void {
    const region = regionAt(this.state.world, this.state.player);
    if (!region || region.id === this.state.discovery.currentRegionId) return;
    this.state.discovery.currentRegionId = region.id;
    if (!this.state.discovery.visitedRegionIds.includes(region.id)) {
      this.state.discovery.visitedRegionIds.push(region.id);
      this.emit({ type: 'region', kind: region.id, text: region.name, x: region.x, z: region.z });
      this.emit({ type: 'save' });
    }
  }

  advanceChapter(): boolean {
    if (this.state.phase !== 'chapter-complete' || this.state.chapter >= 6 || !this.state.objective.bossDefeated) return false;
    this.enterChapter(this.state.chapter + 1);
    return true;
  }

  restartCheckpoint(): void {
    if (this.state.phase !== 'dead') return;
    const state = this.state;
    this.resetTransient();
    state.phase = 'playing'; state.projectiles = []; state.effects = [];
    Object.assign(state.player, state.checkpoint);
    state.player.hp = state.player.maxHp; state.player.mana = state.player.maxMana;
    state.player.potions = Math.max(2, state.player.potions);
    state.player.invulnerable = 2; state.player.dodgeTimer = 0; state.player.attackTimer = 0; state.player.hurtTimer = 0;
    for (const key of Object.keys(state.player.cooldowns) as SkillId[]) state.player.cooldowns[key] = 0;
    for (const enemy of state.enemies) {
      enemy.x = enemy.spawnX; enemy.z = enemy.spawnZ; enemy.hp = enemy.maxHp;
      enemy.windup = 0; enemy.attackTimer = 0; enemy.hurtTimer = 0; enemy.stun = 0; enemy.legendaryStaggerCooldown = 0;
      enemy.cooldown = 1.5; enemy.phase = 1; enemy.pattern = 0; enemy.intent = undefined; enemy.keeperTransition = false; enemy.mode = 'idle';
    }
    this.toast('Returned to the last bound ward. Your progress is intact.', 'checkpoint');
    this.updateDiscovery();
    this.emit({ type: 'save' });
  }

  equipItem(id: string): boolean {
    const player = this.state.player;
    const item = player.inventory.find(entry => entry.id === id);
    if (!item || player.equipment[item.slot]?.id === item.id) return false;
    const blocked = potionEquipBlockedReason(player, item);
    if (blocked) { this.toast(blocked, 'flask-recovery'); return false; }
    // A weapon swap cannot retroactively change a cleave already in windup.
    if (item.slot === 'weapon') this.pendingCleave = null;
    player.equipment[item.slot] = item;
    deriveStats(player);
    this.emit({ type: 'toast', text: `${item.name} equipped`, color: RARITY_COLORS[item.rarity] });
    this.emit({ type: 'save' });
    return true;
  }

  salvageItem(id: string): boolean {
    const player = this.state.player;
    if (Object.values(player.equipment).some(item => item?.id === id)) return false;
    const index = player.inventory.findIndex(item => item.id === id);
    const item = player.inventory[index];
    if (index < 0 || !item || item.locked) return false;
    const value = salvageValue(item);
    player.inventory.splice(index, 1); player.gold = Math.min(10_000_000, player.gold + value);
    this.emit({ type: 'toast', text: `Salvaged ${item.name} · +${value} gold` });
    this.emit({ type: 'save' });
    return true;
  }

  toggleItemLock(id: string): boolean {
    const item = this.state.player.inventory.find(entry => entry.id === id);
    if (!item) return false;
    item.locked = !item.locked;
    this.emit({ type: 'toast', text: `${item.name} ${item.locked ? 'protected from salvage' : 'unlocked'}` });
    this.emit({ type: 'save' });
    return true;
  }

  spendTalent(id: string): boolean {
    const player = this.state.player;
    const talent = TALENTS.find(entry => entry.id === id);
    if (!talent || player.talentPoints <= 0 || (player.talents[id] ?? 0) >= talent.maxRank) return false;
    const oldHealth = player.maxHp; const oldMana = player.maxMana;
    player.talents[id] = (player.talents[id] ?? 0) + 1;
    player.talentPoints--; deriveStats(player);
    player.hp = Math.min(player.maxHp, player.hp + player.maxHp - oldHealth);
    player.mana = Math.min(player.maxMana, player.mana + player.maxMana - oldMana);
    this.emit({ type: 'toast', text: `${talent.name} · Rank ${player.talents[id]}` });
    this.emit({ type: 'save' });
    return true;
  }

  refillFlasks(): boolean {
    const state = this.state; const player = state.player;
    const prompt = getFlaskRefillPrompt(state);
    if (!prompt) { this.toast('Return to a bound ward to replenish your flasks.', 'refill-location'); return false; }
    if (!prompt.canUse) { this.toast(prompt.reason ?? 'Your flasks cannot be replenished here.', 'refill-blocked'); return false; }
    player.gold -= FLASK_REFILL_COST; player.potions = player.maxPotions;
    this.emit({ type: 'toast', text: `Flasks replenished · −${FLASK_REFILL_COST} gold` });
    this.emit({ type: 'save' });
    return true;
  }

  serialize(): string { return encodeSave(this.state, this.random.state, this.nextId); }

  loadSave(serialized: string): boolean {
    const saved = decodeSave(serialized);
    if (!saved || saved.player.xp >= xpRequired(saved.player.level)) return false;
    const world = createWorld(saved.chapter, saved.seed);
    if (saved.migratedFrom === 1 && saved.chapter === 0 && saved.activatedShrines.length === 0) {
      if (distance(saved.checkpoint.x, saved.checkpoint.z, 0, 25) >= 0.1) return false;
      saved.checkpoint = { ...world.spawn };
    }
    const checkpoint = saved.activatedShrines.length ? world.shrines.filter(shrine => saved.activatedShrines.includes(shrine.id)) : [world.spawn];
    if (!checkpoint.some(point => distance(point.x, point.z, saved.checkpoint.x, saved.checkpoint.z) < 0.1) || !isWalkable(world, saved.checkpoint.x, saved.checkpoint.z)) return false;
    if (saved.migratedFrom === 1) {
      // Added physical discoveries may occupy a legacy spawn/drop. Move only to nearby valid floor.
      for (const enemy of saved.enemies) {
        const point = nearestWalkable(world, enemy, ENEMY_BASE[enemy.kind].radius, 2);
        if (!point) return false;
        enemy.x = point.x; enemy.z = point.z;
        const encounter = world.encounters.filter(entry => entry.kind === enemy.kind && distance(entry.x, entry.z, enemy.x, enemy.z) <= 4)
          .sort((a, b) => distance(a.x, a.z, enemy.x, enemy.z) - distance(b.x, b.z, enemy.x, enemy.z))[0];
        if (encounter?.id) enemy.encounterId = encounter.id;
      }
      for (const drop of saved.loot) {
        const point = nearestWalkable(world, drop, 0.18, 2);
        if (!point) return false;
        drop.x = point.x; drop.z = point.z;
      }
    }
    if (!saved.enemies.every(enemy => isWalkable(world, enemy.x, enemy.z, ENEMY_BASE[enemy.kind].radius))) return false;
    if (!saved.loot.every(drop => isWalkable(world, drop.x, drop.z, 0.12))) return false;
    const candidate = this.makeState(saved.seed);
    candidate.chapter = saved.chapter; candidate.world = world; candidate.phase = saved.phase;
    candidate.time = saved.time; candidate.stats = { ...saved.stats }; candidate.checkpoint = { ...saved.checkpoint };
    candidate.objective = { seals: saved.activatedShrines.length, totalSeals: 3, bossAwake: saved.bossAwake, bossDefeated: saved.bossDefeated };
    candidate.world.exit.active = saved.bossDefeated;
    candidate.discovery = structuredClone(saved.discovery);
    candidate.discovery.currentRegionId = '';
    for (const shrine of world.shrines) shrine.activated = saved.activatedShrines.includes(shrine.id);
    for (const object of world.interactables) object.used = object.kind === 'memory' ? candidate.discovery.memoryIds.includes(object.memoryId) : candidate.discovery.cacheIds.includes(object.id);
    const player = candidate.player;
    player.level = saved.player.level; player.xp = saved.player.xp; player.gold = saved.player.gold;
    player.potions = Math.max(2, saved.player.potions); player.talentPoints = saved.player.talentPoints;
    player.inventory = structuredClone(saved.player.inventory); player.talents = { ...saved.player.talents };
    for (const slot of ['weapon', 'armor', 'relic'] as ItemSlot[]) player.equipment[slot] = player.inventory.find(item => item.id === saved.player.equipment[slot]) ?? null;
    deriveStats(player); player.hp = player.maxHp; player.mana = player.maxMana; player.invulnerable = 2;
    player.x = saved.checkpoint.x; player.z = saved.checkpoint.z;
    candidate.journal = CHAPTERS.slice(0, saved.chapter + (saved.bossDefeated ? 1 : 0)).map(chapter => chapter.revelation);
    this.resetTransient();
    this.state = candidate;
    this.nextId = saved.nextId;
    this.random = new Random(saved.rngState);
    candidate.enemies = saved.enemies.map(enemy => this.createEnemy(enemy.kind, { x: enemy.x, z: enemy.z }, enemy.elite, enemy.id, enemy.encounterId));
    for (const enemy of candidate.enemies) if (isOssuaryWitness(saved.chapter, enemy)) enemy.name = 'Ossuary Witness';
    // Restored encounters receive fresh, fair windups without consuming the saved future random stream.
    for (const enemy of candidate.enemies) enemy.cooldown = 1.5;
    this.random.state = saved.rngState;
    candidate.loot = structuredClone(saved.loot);
    if (saved.migratedFrom === 1 && saved.phase === 'playing') {
      // New optional reliquaries get their authored guardians once. Cleared legacy encounters stay cleared.
      const optionalGuards = new Set(world.interactables.flatMap(object => object.kind === 'cache' ? object.guardEncounterIds : []));
      for (const encounter of world.encounters) {
        if (!encounter.id || !optionalGuards.has(encounter.id)) continue;
        const existing = candidate.enemies.filter(enemy => enemy.encounterId === encounter.id).length;
        for (let index = existing; index < encounter.count; index++) {
          const angle = index / encounter.count * TAU;
          const point = nearestWalkable(world, { x: encounter.x + Math.sin(angle) * (encounter.count > 1 ? 1.2 : 0), z: encounter.z + Math.cos(angle) * (encounter.count > 1 ? 1.2 : 0) }, ENEMY_BASE[encounter.kind].radius);
          if (point) candidate.enemies.push(this.createEnemy(encounter.kind, point, encounter.elite ?? false, undefined, encounter.id));
        }
      }
    }
    this.updateDiscovery();
    this.emit({ type: 'chapter', text: CHAPTERS[saved.chapter]!.title, kind: 'continue' });
    this.toast(saved.migratedFrom === 1 ? 'Your earlier journey has been preserved and updated. New memories await.' : 'Journey restored at your last bound ward.', 'loaded');
    if (saved.migratedFrom === 1) this.emit({ type: 'save', kind: 'migration' });
    return true;
  }

  drainEvents(): GameEvent[] { const events = this.events; this.events = []; return events; }
  private emit(event: GameEvent): void { if (this.events.length < 2000) this.events.push(event); }
  private toast(text: string, key = text, interval = 2.5): void {
    if ((this.lastToast.get(key) ?? -Infinity) + interval > this.state.time) return;
    this.lastToast.set(key, this.state.time); this.emit({ type: 'toast', text });
  }
}
