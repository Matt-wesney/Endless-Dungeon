import type { LegendaryPotionId } from './legendary-potions';

/** The simulation contract. Coordinates are meters on the X/Z ground plane. */
export interface Vec2 { x: number; z: number }
export type Phase = 'menu' | 'playing' | 'paused' | 'dead' | 'chapter-complete' | 'victory';
export type EnemyKind = 'husk' | 'stalker' | 'acolyte' | 'brute' | 'boss';
export type Biome = 'ash' | 'tide' | 'ember' | 'bone' | 'thorn' | 'astral' | 'crown';
export type SkillId = 'attack' | 'lance' | 'nova' | 'dodge' | 'potion';
export type ItemSlot = 'weapon' | 'armor' | 'relic';
export type Rarity = 'common' | 'magic' | 'rare' | 'legendary';
/** Stable art identities are independent of the unique, persisted item instance ID. */
export type StarterAssetId =
  | 'vigil-longsword' | 'navebreaker' | 'pilgrim-jack' | 'hearth-lantern'
  | 'sounding-sabre' | 'archive-lamellar' | 'diver-halfplate' | 'sounding-weight'
  | 'shift-falchion' | 'kilnward-cuirass' | 'shift-bell' | 'banked-coal';
export type LegendaryWeaponId = 'bellrender' | 'drowned-fang' | 'furnaceheart' | 'marrows-due' | 'thornwake' | 'starless-verdict' | 'crownfall';
export type RelicPowerId = 'nova-echo' | 'lance-chain' | 'ember-trail';

export interface InputFrame {
  moveX: number; moveZ: number; aimX: number; aimZ: number;
  attack: boolean; lance: boolean; nova: boolean; dodge: boolean;
  potion: boolean; interact: boolean;
  /** Current click-to-move intent. Keep supplying it while active; omission cancels the route. */
  moveTarget?: Vec2;
}
export const EMPTY_INPUT: Readonly<InputFrame> = Object.freeze({
  moveX: 0, moveZ: 0, aimX: 0, aimZ: -1, attack: false, lance: false,
  nova: false, dodge: false, potion: false, interact: false,
});

export interface Chapter {
  id: number; numeral: string; title: string; subtitle: string; biome: Biome;
  bossName: string; bossTitle: string; description: string; intro: string; revelation: string;
  accent: string;
  palette: { stone: number; secondary: number; fog: number; light: number; emissive: number };
}
export interface Room extends Vec2 {
  id: string; w: number; d: number;
  kind: 'entrance' | 'nave' | 'crossing' | 'sanctum' | 'side' | 'corridor';
  regionId?: string;
}
export interface Obstacle extends Vec2 {
  id: string; radius: number; kind: 'pillar' | 'rubble' | 'sarcophagus' | 'crystal' | 'cache' | 'memory';
}
export interface Shrine extends Vec2 { id: string; name: string; activated: boolean }
export interface Encounter extends Vec2 { kind: EnemyKind; elite?: boolean; count: number; id?: string; name?: string }
export interface WorldRegion extends Vec2 {
  id: string; name: string; subtitle: string; roomIds: string[];
  kind: 'sanctuary' | 'passage' | 'combat' | 'treasure' | 'boss';
}
interface InteractableBase extends Vec2 { id: string; name: string; description: string; radius: number; used: boolean }
export interface MemoryInteractable extends InteractableBase { kind: 'memory'; memoryId: string }
export interface CacheInteractable extends InteractableBase {
  kind: 'cache'; reward: { gold: number; power?: RelicPowerId }; guardEncounterIds: string[];
}
export type WorldInteractable = MemoryInteractable | CacheInteractable;
export interface MemoryDefinition { id: string; chapter: number; title: string; text: string }
export interface RelicPower { id: RelicPowerId | LegendaryPotionId; name: string; description: string; skill: 'nova' | 'lance' | 'dodge' | 'potion' }
export interface DiscoveryProgress {
  currentRegionId: string; visitedRegionIds: string[]; memoryIds: string[]; cacheIds: string[];
}
export interface InteractionPrompt extends Vec2 {
  id: string; kind: 'memory' | 'cache' | 'shrine' | 'exit'; name: string;
  action: string; canUse: boolean; reason?: string; cost?: number;
}
export interface WorldLayout {
  chapter: number; seed: number; rooms: Room[]; obstacles: Obstacle[];
  spawn: Vec2; bossSpawn: Vec2; exit: Vec2 & { active: boolean };
  shrines: Shrine[]; encounters: Encounter[];
  regions: WorldRegion[]; interactables: WorldInteractable[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}
export interface ItemStats {
  damage?: number; maxHp?: number; armor?: number;
  critChance?: number; manaRegen?: number; moveSpeed?: number;
}
export interface Item {
  id: string; name: string; slot: ItemSlot; rarity: Rarity;
  level: number; description: string; stats: ItemStats;
  power?: RelicPowerId | LegendaryPotionId; locked?: boolean; assetId?: StarterAssetId; legendaryWeaponId?: LegendaryWeaponId;
}
export interface Talent {
  id: string; name: string; branch: 'steel' | 'ember' | 'veil';
  description: string; maxRank: number; effect: string;
}
export interface Skill {
  id: SkillId; name: string; key: string; description: string; cooldown: number; cost: number;
}
export interface Actor extends Vec2 {
  id: number; angle: number; radius: number; hp: number; maxHp: number;
  hurtTimer: number; attackTimer: number;
}
export interface Player extends Actor {
  kind: 'player'; mana: number; maxMana: number; manaRegen: number;
  level: number; xp: number; xpToNext: number; gold: number;
  potions: number; maxPotions: number; talentPoints: number;
  inventory: Item[]; equipment: Record<ItemSlot, Item | null>; talents: Record<string, number>;
  cooldowns: Record<SkillId, number>; invulnerable: number; dodgeTimer: number;
  damage: number; armor: number; critChance: number; moveSpeed: number;
  lastAction?: SkillId;
}
export interface Enemy extends Actor {
  kind: EnemyKind; name: string; elite: boolean; boss: boolean;
  damage: number; speed: number; cooldown: number; windup: number; stun: number;
  spawnX: number; spawnZ: number; phase: number; pattern: number;
  /** Transient, authoritative name of the committed keeper action. */
  intent?: string;
  /** True during the stationary, preparation-free phase transition. */
  keeperTransition?: boolean;
  mode: 'idle' | 'move' | 'windup' | 'attack' | 'stunned';
  encounterId?: string;
  /** Transient recovery between strong legendary staggers. */
  legendaryStaggerCooldown?: number;
}
export interface Projectile extends Vec2 {
  id: number; kind: 'ember' | 'bolt' | 'tide' | 'thorn' | 'star';
  vx: number; vz: number; radius: number; life: number; damage: number;
  hostile: boolean; sourceId: number; pierce: number; hitIds: number[]; color: number;
  bouncesRemaining?: number;
}
export type EffectKind = 'slash' | 'nova' | 'telegraph' | 'impact' | 'heal' | 'seal' | 'dodge' | 'shockwave' | 'hazard' | 'potion-ward';
export interface AreaEffect extends Vec2 {
  id: number; kind: EffectKind; radius: number; innerRadius: number;
  angle: number; arc: number; duration: number; remaining: number; delay: number;
  hostile: boolean; damage: number; color: number; sourceId: number;
  pulse: number; interval: number; triggered: boolean;
  /** Authored ground machinery has no living enemy source to interrupt. */
  environmental?: 'archive-pressure' | 'furnace-pressure';
}
export interface LootDrop extends Vec2 {
  id: number; kind: 'item' | 'gold' | 'flask'; item?: Item; amount: number;
  /** A keeper's unique arsenal reward is recovered at the gate if still on the floor. */
  bossWeapon?: true;
}
export interface Objective { seals: number; totalSeals: number; bossAwake: boolean; bossDefeated: boolean }
export interface RunStats {
  kills: number; damageDealt: number; damageTaken: number; itemsFound: number;
  sealsBound: number; elapsed: number; deaths: number; chaptersCleared: number;
}
export interface GameState {
  phase: Phase; chapter: number; time: number; seed: number;
  player: Player; enemies: Enemy[]; projectiles: Projectile[]; effects: AreaEffect[];
  loot: LootDrop[]; world: WorldLayout; objective: Objective; stats: RunStats;
  checkpoint: Vec2; journal: string[];
  discovery: DiscoveryProgress;
}
export type GameEventType = 'hit' | 'kill' | 'player-hit' | 'cast' | 'pickup' | 'level-up' | 'seal' | 'boss-awake' | 'boss-kill' | 'chapter' | 'death' | 'toast' | 'save' | 'region' | 'memory' | 'cache' | 'relic' | 'weapon';
export interface FlaskResult {
  healed: number; ember: number; ward: number; recovered: number; targets: number;
}
export interface GameEvent {
  type: GameEventType; x?: number; z?: number; amount?: number; text?: string;
  flaskResult?: FlaskResult; itemPower?: Item['power'];
  color?: string; critical?: boolean; kind?: string; angle?: number; weaponId?: LegendaryWeaponId;
}
