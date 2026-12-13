import { CHAPTERS, FLASK_REFILL_COST, INVENTORY_CAPACITY, MEMORIES, ITEM_POWERS, SKILLS, TALENTS } from '../game/content';
import { getFlaskRefillPrompt, getInteraction } from '../game/interaction';
import { deriveStats, salvageValue, skillCooldown } from '../game/progression';
import { equipmentSet, equippedSetPieces, EQUIPMENT_SETS, wearableDefinition, setEquipBlockedReason, setReforge } from '../game/equipment-sets';
import { ITEM_SLOTS } from '../game/types';
import { equippedPotion, flaskResultText, getLegendaryPotion, potionBlockedReason, potionEquipBlockedReason, potionHealing, POTION_ROLES } from '../game/legendary-potions';
import type { GameEvent, GameState, Item } from '../game/types';
import type { CheckpointInspection, CheckpointResult, PreparedCheckpoint } from '../platform/checkpoint-files';
import { crest, icon, type IconName } from './icons';
import { starterPortrait } from './starter-portraits';
import { hollowCrownGlyph, hollowCrownSeal } from './folio-marks';
import './styles.css';

export interface Settings {
  volume: number;
  quality: 'high' | 'balanced' | 'low';
  reducedMotion: boolean;
  hudScale: number;
  cameraShake: number;
  cameraZoom: number;
}

export interface CheckpointSummary {
  chapter: number;
  level: number;
  memories: number;
  memoryIds: readonly string[];
  bossDefeated: boolean;
  completed: boolean;
}

export interface UIActions {
  start(): void;
  continue(): void;
  pause(): void;
  resume(): void;
  retry(): void;
  advance(): void;
  quit(): void;
  equip(id: string): void;
  salvage(id: string): void;
  reforge(id: string): void;
  toggleItemLock(id: string): void;
  spendTalent(id: string): void;
  refillFlasks(): void;
  exportSave(): CheckpointResult;
  hasLegacyBackup(): boolean;
  exportLegacyBackup(): CheckpointResult;
  inspectSave(file: File): Promise<CheckpointInspection>;
  importSave(serialized: string): CheckpointResult;
  settings(value: Settings): void;
  onPanelChanged?(panel: string | null): void;
}

type Panel = 'inventory' | 'talents' | 'journal' | 'settings' | 'guide' | 'saves' | 'pause' | 'new-game';
type ToastTone = 'info' | 'success' | 'warning';
type InventorySort = 'newest' | 'rarity' | 'level' | 'name';

const skillIcons: Record<string, IconName> = {
  attack: 'sword', lance: 'lance', nova: 'nova', dodge: 'dodge', potion: 'flask',
};
const slotIcons: Record<Item['slot'], IconName> = { weapon: 'sword', helmet: 'helmet', armor: 'shield', boots: 'boots', relic: 'relic' };

function itemArtwork(item: Item | null, slot: Item['slot']): string {
  const portrait = item && starterPortrait(item);
  // Source is a locally rasterized PNG; no persisted text enters the src attribute.
  return portrait ? '<img class="ed-item-art" src="' + portrait + '" alt="" aria-hidden="true" width="160" height="160">' : icon(getLegendaryPotion(item?.power) ? 'flask' : slotIcons[slot]!);
}
const statLabels: Record<string, string> = {
  damage: 'Damage', maxHp: 'Maximum life', armor: 'Armor', critChance: 'Critical chance',
  manaRegen: 'Ember regeneration', moveSpeed: 'Movement speed',
};

function escape(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

function percent(value: number, max: number): number {
  return Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
}

function formatStat(key: string, value: number): string {
  if (key === 'critChance' || key === 'moveSpeed') return `${Math.round(value * 1000) / 10}%`;
  if (key === 'manaRegen') return `${Math.round(value * 100) / 100} ember/s`;
  return `${Math.round(value)}`;
}

function clock(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  return `${minutes}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`;
}

/** DOM presentation only. All progression and combat remain authoritative in GameEngine. */
export class GameUI {
  private readonly root: HTMLElement;
  private readonly actions: UIActions;
  private state: GameState | null = null;
  private panel: Panel | null = null;
  private panelTrail: { panel: Panel; focusKey?: string; action?: string; scrollTop: number }[] = [];
  private checkpointSummary: CheckpointSummary | null = null;
  private resumeOnClose = false;
  private previousFocus: HTMLElement | null = null;
  private hasSave = false;
  private sessionOnlyCheckpoint = false;
  private settingsValue: Settings;
  private selectedItem: string | null = null;
  private selectedChapter = 0;
  private inventoryFilter = 'all';
  private inventoryRarity = 'all';
  private inventorySort: InventorySort = 'newest';
  private pendingSalvage: string | null = null;
  private journalView: 'chapters' | 'memories' = 'chapters';
  private selectedMemory: string | null = null;
  private previousPhase = '';
  private previousObjectiveIcon = '';
  private panelSignature = '';
  private mapElapsed = 0;
  private mapChapter = -1;
  private revealedRooms = new Set<string>();
  private lastWorld: GameState['world'] | null = null;
  private lastRegionId = '';
  private arrivalTimer: ReturnType<typeof setTimeout> | null = null;
  private hintsDismissed = false;
  private openedEquipment = false;
  private openedTalents = false;
  private hintSignature = '';
  private flaskFeedback: { text: string; until: number } | null = null;
  private pendingImport: PreparedCheckpoint | null = null;
  private importFilename = '';
  private importLoading = false;
  private importRequest = 0;
  private saveFeedback: CheckpointResult | null = null;
  private inventoryNotice = '';
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly nodes = new Map<string, HTMLElement>();
  private readonly skillNodes = new Map<string, { slot: HTMLElement; overlay: HTMLElement; seconds: HTMLElement; details: HTMLElement; status: HTMLElement }>();
  private readonly onClickBound = (event: MouseEvent) => this.onClick(event);
  private readonly onInputBound = (event: Event) => this.onSettingInput(event);
  private readonly onKeyBound = (event: KeyboardEvent) => this.trapFocus(event);
  private readonly onPointerBound = (event: PointerEvent) => event.stopPropagation();

  constructor(root: HTMLElement, actions: UIActions, settings?: Partial<Settings>) {
    this.root = root;
    this.actions = actions;
    this.settingsValue = {
      volume: settings?.volume ?? 0.55,
      quality: settings?.quality ?? 'high',
      reducedMotion: settings?.reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      hudScale: Math.max(0.85, Math.min(1.2, settings?.hudScale ?? 1)),
      cameraShake: Math.max(0, Math.min(1, settings?.cameraShake ?? 1)),
      cameraZoom: Math.max(0.85, Math.min(1.25, settings?.cameraZoom ?? 1)),
    };
    root.classList.add('ed-ui');
    root.innerHTML = this.shell();
    root.querySelectorAll<HTMLElement>('[data-node]').forEach((node) => {
      this.nodes.set(node.dataset.node!, node);
    });
    root.querySelectorAll<HTMLElement>('[data-skill]').forEach((slot) => {
      this.skillNodes.set(slot.dataset.skill!, {
        slot,
        overlay: slot.querySelector<HTMLElement>('.ed-skill-cooldown')!,
        seconds: slot.querySelector<HTMLElement>('.ed-skill-seconds')!,
        details: slot.querySelector<HTMLElement>('[data-skill-details]')!,
        status: slot.querySelector<HTMLElement>('[data-skill-status]')!,
      });
    });
    this.applyPresentationSettings();
    root.addEventListener('click', this.onClickBound);
    root.addEventListener('input', this.onInputBound);
    root.addEventListener('change', this.onInputBound);
    root.addEventListener('keydown', this.onKeyBound);
    root.addEventListener('pointerdown', this.onPointerBound);
  }

  get isBlockingInput(): boolean {
    return this.panel !== null || this.state?.phase !== 'playing';
  }

  get panelOpen(): string | null { return this.panel; }
  get currentSettings(): Settings { return { ...this.settingsValue }; }

  setCheckpointSummary(summary: CheckpointSummary | null): void {
    this.checkpointSummary = summary ? {
      chapter: summary.chapter, level: summary.level, memories: summary.memories,
      memoryIds: [...summary.memoryIds], bossDefeated: summary.bossDefeated, completed: summary.completed,
    } : null;
  }

  /** The title can inspect validated history without loading or changing a run. */
  private get chronicleProgress(): { chapter: number; memoryIds: readonly string[]; currentComplete: boolean } {
    const checkpoint = this.state?.phase === 'menu' && this.hasSave ? this.checkpointSummary : null;
    return checkpoint
      ? { chapter: checkpoint.chapter, memoryIds: checkpoint.memoryIds, currentComplete: checkpoint.bossDefeated }
      : { chapter: this.state?.chapter ?? 0, memoryIds: this.state?.discovery.memoryIds ?? [], currentComplete: this.state?.objective.bossDefeated ?? false };
  }

  setHasSave(value: boolean): void {
    this.hasSave = value;
    this.node('continue').hidden = !value;
    this.node('new-game-label').textContent = value ? 'Begin a new descent' : 'Begin the descent';
    this.node('menu').classList.toggle('ed-has-checkpoint', value);
    this.node('continue').classList.toggle('ed-primary', value);
    this.root.querySelector('[data-action="start"]')?.classList.toggle('ed-primary', !value);
  }

  setSessionOnlyCheckpoint(value: boolean): void { this.sessionOnlyCheckpoint = value; }

  update(state: GameState, delta: number): void {
    this.state = state;
    const isMenu = state.phase === 'menu';
    const chapter = CHAPTERS[state.chapter]!;
    if (this.previousPhase !== state.phase) {
      this.node('menu').hidden = !isMenu;
      this.node('hud').hidden = isMenu;
      this.root.classList.toggle('ed-in-menu', isMenu);
      this.root.classList.toggle('ed-outcome-open', ['dead', 'chapter-complete', 'victory'].includes(state.phase));
      if (state.phase !== 'playing') this.node('arrival').hidden = true;
      if (['dead', 'chapter-complete', 'victory', 'menu'].includes(state.phase) && this.panel) {
        this.closePanel(false);
      }
      this.renderOutcome();
      this.syncInputIsolation();
      this.previousPhase = state.phase;
    }
    if (this.lastWorld !== state.world) {
      this.lastWorld = state.world;
      this.flaskFeedback = null;
      this.revealedRooms.clear();
      this.lastRegionId = '';
      this.pendingSalvage = null;
      if (state.chapter === 0 && state.stats.elapsed < 1) {
        this.openedEquipment = false;
        this.openedTalents = false;
      }
    }
    const region = state.world.regions.find((entry) => entry.id === state.discovery.currentRegionId);
    if (state.phase === 'playing' && region && region.id !== this.lastRegionId) this.showRegion(region.id);
    this.text('chapter-name', chapter.title);
    this.text('chapter-number', `CHAPTER ${chapter.numeral}`);
    this.text('chapter-subtitle', region?.name ?? chapter.subtitle);
    this.text('map-location', region?.name ?? 'The descent');
    const checkpoint = this.hasSave ? this.checkpointSummary : null;
    const menuChapter = checkpoint ? CHAPTERS[checkpoint.chapter]! : CHAPTERS[0]!;
    this.text('menu-location-current', menuChapter.numeral);
    this.text('menu-location-name', menuChapter.title);
    this.text('menu-location-eyebrow', checkpoint ? this.sessionOnlyCheckpoint ? 'SESSION CHECKPOINT' : checkpoint.completed ? 'DESCENT COMPLETE' : 'YOUR CHECKPOINT' : 'THE FIRST THRESHOLD');
    this.text('menu-checkpoint-detail', checkpoint ? `Level ${checkpoint.level} · ${checkpoint.memories} ${checkpoint.memories === 1 ? 'memory' : 'memories'} recovered${this.sessionOnlyCheckpoint ? ' · Download before closing this tab' : ''}` : 'Begin at the Last Hearth');
    this.text('continue-detail', checkpoint ? `${menuChapter.title} · Level ${checkpoint.level}${this.sessionOnlyCheckpoint ? ' · Session only' : ''}` : 'Return to your last checkpoint');
    this.node('menu-seals').querySelectorAll<HTMLElement>('[data-seal]').forEach((mark) => {
      const index = Number(mark.dataset.seal);
      mark.classList.toggle('ed-seal-recovered', Boolean(checkpoint && (index < checkpoint.chapter || checkpoint.completed)));
      mark.classList.toggle('ed-seal-current', !checkpoint?.completed && index === (checkpoint?.chapter ?? 0));
    });
    const player = state.player;
    this.text('level', String(player.level).padStart(2, '0'));
    this.text('hp', String(Math.ceil(player.hp)));
    this.text('hp-max', `/ ${Math.round(player.maxHp)}`);
    this.text('mana', String(Math.floor(player.mana)));
    this.text('mana-max', `/ ${Math.round(player.maxMana)}`);
    this.node('hp-fill').style.height = `${percent(player.hp, player.maxHp)}%`;
    this.node('mana-fill').style.height = `${percent(player.mana, player.maxMana)}%`;
    this.node('xp-fill').style.width = `${percent(player.xp, player.xpToNext)}%`;
    this.node('xp-track').setAttribute('aria-valuenow', String(Math.floor(player.xp)));
    this.node('xp-track').setAttribute('aria-valuemax', String(player.xpToNext));
    this.node('xp-track').setAttribute('aria-label', `Level ${player.level}. ${Math.floor(player.xp)} of ${player.xpToNext} experience`);
    this.node('hp-orb').setAttribute('aria-label', `Life ${Math.ceil(player.hp)} of ${Math.round(player.maxHp)}`);
    this.node('mana-orb').setAttribute('aria-label', `Ember ${Math.floor(player.mana)} of ${Math.round(player.maxMana)}`);
    for (const [name, value, max] of [['hp-orb', player.hp, player.maxHp], ['mana-orb', player.mana, player.maxMana], ['xp-track', player.xp, player.xpToNext]] as const) {
      this.node(name).setAttribute('aria-valuemin', '0');
      this.node(name).setAttribute('aria-valuemax', String(Math.round(max)));
      this.node(name).setAttribute('aria-valuenow', String(Math.floor(value)));
    }
    this.text('talent-count', player.talentPoints ? String(player.talentPoints) : '');
    this.node('talent-count').hidden = player.talentPoints < 1;
    this.text('flasks', String(player.potions));
    this.text('seals', `${state.objective.seals} / ${state.objective.totalSeals}`);
    this.text('objective-title', state.objective.bossDefeated ? 'The way below is open' : state.objective.bossAwake ? `Defeat ${chapter.bossName}` : 'Kindle the three ward-seals');
    this.text('objective-copy', state.objective.bossDefeated ? 'Reach the descent gate and press E.' : state.objective.bossAwake ? 'The guardian has answered your fire.' : 'Clear their guardians. Bind each seal with E.');
    this.node('objective-seals').hidden = state.objective.bossAwake || state.objective.bossDefeated;
    const objectiveIcon = state.objective.bossDefeated ? 'arrow' : state.objective.bossAwake ? 'skull' : 'sigil';
    if (objectiveIcon !== this.previousObjectiveIcon) {
      this.node('objective-icon').innerHTML = icon(objectiveIcon);
      this.previousObjectiveIcon = objectiveIcon;
    }
    this.node('objective').classList.toggle('ed-objective-ready', state.objective.bossDefeated);
    const caches = state.world.interactables.filter((entry) => entry.kind === 'cache');
    const recoveredCaches = caches.filter((entry) => entry.used).length;
    this.node('optional-objective').hidden = caches.length === 0;
    this.text('optional-progress', `${recoveredCaches} / ${caches.length} caches recovered`);
    this.node('optional-objective').classList.toggle('ed-optional-complete', caches.length > 0 && recoveredCaches === caches.length);
    const chapterMemories = MEMORIES.filter((memory) => memory.chapter === state.chapter);
    const recoveredMemories = chapterMemories.filter((memory) => state.discovery.memoryIds.includes(memory.id)).length;
    this.text('memory-progress', `${recoveredMemories} / ${chapterMemories.length} memories`);
    const activePotion = equippedPotion(player);
    for (const skill of SKILLS) {
      const remaining = player.cooldowns[skill.id];
      const nodes = this.skillNodes.get(skill.id);
      if (!nodes) continue;
      const { slot, overlay, seconds, details, status } = nodes;
      const cooldown = skillCooldown(player, skill.id);
      const statusText = remaining > 0 ? `Ready in ${(Math.ceil(remaining * 10) / 10).toFixed(1)}s`
        : player.mana < skill.cost ? `Requires ${skill.cost} ember`
        : skill.id === 'potion' ? potionBlockedReason(state) ?? 'Ready'
        : 'Ready';
      overlay.style.transform = `scaleY(${Math.min(1, remaining / Math.max(0.01, cooldown))})`;
      slot.classList.toggle('ed-skill-unavailable', statusText !== 'Ready');
      const detailText = `${skill.cost ? `${skill.cost} EMBER · ` : ''}${Math.round(cooldown * 100) / 100}s COOLDOWN`;
      if (details.textContent !== detailText) details.textContent = detailText;
      if (status.textContent !== statusText) status.textContent = statusText;
      const name = skill.id === 'potion' ? activePotion?.name ?? skill.name : skill.name;
      const description = skill.id === 'potion' ? activePotion?.description ?? skill.description : skill.description;
      if (skill.id === 'potion') {
        slot.classList.toggle('ed-legendary-flask', Boolean(activePotion));
        const shortName = slot.querySelector<HTMLElement>('.ed-skill-name')!;
        const shortLabel = activePotion ? POTION_ROLES[activePotion.role] : 'Flask';
        slot.classList.toggle('ed-flask-critical', Boolean(activePotion?.criticalBonus && player.hp <= player.maxHp * 0.35));
        if (shortName.textContent !== shortLabel) shortName.textContent = shortLabel;
        const title = slot.querySelector<HTMLElement>('.ed-skill-tooltip strong')!;
        const copy = slot.querySelector<HTMLElement>('.ed-skill-tooltip > span')!;
        if (title.textContent !== name) title.textContent = name;
        if (copy.textContent !== description) copy.textContent = description;
        const preview = this.node('flask-preview');
        const healing = Math.min(player.maxHp - player.hp, player.maxHp * potionHealing(player, activePotion));
        const previewText = activePotion ? `Now: ${Math.max(0, Math.round(healing))} life restored${activePotion.criticalBonus && player.hp <= player.maxHp * 0.35 ? ' · critical bonus' : ''}` : '';
        preview.hidden = !activePotion;
        if (preview.textContent !== previewText) preview.textContent = previewText;
        const tooltip = `${name} · ${skill.key}\n${description}`;
        if (slot.title !== tooltip) slot.title = tooltip;
      }
      if (skill.id === 'nova') {
        const tooltip = `${name} · ${skill.key}\n${description}\n${detailText}${cooldown < skill.cooldown ? ' · The Final Bell active' : ''}`;
        if (slot.title !== tooltip) slot.title = tooltip;
      }
      slot.setAttribute('aria-label', `${name}. ${skill.key}. ${description} ${statusText}. ${detailText.toLowerCase()}.${skill.id === 'nova' && cooldown < skill.cooldown ? ' The Final Bell active.' : ''}`);
      seconds.textContent = remaining > 0.1 ? (remaining > 1 ? Math.ceil(remaining).toString() : remaining.toFixed(1)) : '';
    }
    const ward = state.effects.find(effect => effect.kind === 'potion-ward' && effect.remaining > 0);
    this.node('flask-ward').hidden = !ward || state.phase !== 'playing';
    if (ward) this.text('flask-ward', `Flask ward · ${Math.ceil(ward.remaining * 10) / 10}s`);
    const feedback = this.flaskFeedback;
    this.node('flask-result').hidden = !feedback || feedback.until <= state.time || state.phase !== 'playing';
    if (feedback) this.text('flask-result', feedback.text);
    const boss = state.enemies.find((enemy) => enemy.boss && enemy.hp > 0);
    this.node('boss').hidden = !boss || isMenu;
    if (boss) {
      this.text('boss-name', boss.name);
      this.text('boss-title', chapter.bossTitle);
      this.node('boss-fill').style.width = `${percent(boss.hp, boss.maxHp)}%`;
      this.node('boss-hp').setAttribute('aria-label', `${boss.name}, ${Math.ceil(percent(boss.hp, boss.maxHp))} percent health`);
      this.node('boss-hp').setAttribute('aria-valuemin', '0');
      this.node('boss-hp').setAttribute('aria-valuemax', '100');
      this.node('boss-hp').setAttribute('aria-valuenow', String(Math.ceil(percent(boss.hp, boss.maxHp))));
    }
    const elite = !boss ? state.enemies.filter((enemy) => enemy.elite && !enemy.boss && enemy.hp > 0 && Math.hypot(enemy.x - player.x, enemy.z - player.z) <= 12).sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z))[0] : undefined;
    this.node('elite').hidden = !elite || isMenu;
    if (elite) {
      this.text('elite-name', elite.name);
      const guarding = caches.some((cache) => cache.kind === 'cache' && !cache.used && elite.encounterId && cache.guardEncounterIds.includes(elite.encounterId));
      this.text('elite-title', guarding ? 'RELIQUARY GUARDIAN' : 'ELITE THREAT');
      this.node('elite-fill').style.width = `${percent(elite.hp, elite.maxHp)}%`;
      this.node('elite-hp').setAttribute('aria-valuenow', String(Math.ceil(percent(elite.hp, elite.maxHp))));
      this.node('elite-hp').setAttribute('aria-label', `${elite.name}, ${Math.ceil(percent(elite.hp, elite.maxHp))} percent health`);
    }
    this.updateInteraction();
    this.updateFieldGuide();
    this.node('hurt').style.opacity = this.settingsValue.reducedMotion ? '0' : String(Math.min(0.34, player.hurtTimer * 0.7));
    this.mapElapsed += delta;
    if (this.mapElapsed >= 0.12 && !isMenu) {
      this.drawMap();
      this.mapElapsed = 0;
    }
    if (this.panel && ['inventory', 'talents', 'journal'].includes(this.panel)) {
      const signature = `${this.panel}|${state.chapter}|${player.level}|${player.gold}|${player.potions}|${player.talentPoints}|${player.inventory.map((item) => `${item.id}:${item.level}:${item.locked ? 1 : 0}:${JSON.stringify(item.stats)}`).join(',')}|${Object.values(player.equipment).map((item) => item?.id).join(',')}|${JSON.stringify(player.talents)}|${state.discovery.memoryIds.join(',')}|${recoveredCaches}`;
      if (signature !== this.panelSignature) {
        this.panelSignature = signature;
        this.renderPanel(false);
      }
    }
  }

  togglePanel(panel: Exclude<Panel, 'new-game'>): void {
    if (this.panel === panel) this.closePanel();
    else this.openPanel(panel);
  }

  handleEscape(): void {
    if (this.panelTrail.length) this.backPanel();
    else if (this.panel) this.closePanel();
    else if (this.state?.phase === 'playing' || this.state?.phase === 'paused') this.openPanel('pause');
  }

  closePanel(resume = true): void {
    if (!this.panel) return;
    this.clearSaveImport();
    this.panel = null;
    this.panelTrail = [];
    this.panelSignature = '';
    this.pendingSalvage = null;
    this.node('dialog-layer').hidden = true;
    this.root.classList.remove('ed-panel-open', 'ed-inventory-open');
    this.inventoryNotice = '';
    this.syncInputIsolation();
    this.actions.onPanelChanged?.(null);
    if (resume && this.state?.phase === 'paused') this.actions.resume();
    this.resumeOnClose = false;
    // Resuming returns focus to the world through the app action. Restoring a
    // HUD button here would turn the next Space dodge into a button activation.
    if (this.state?.phase !== 'playing' && this.previousFocus && this.canFocus(this.previousFocus)) this.previousFocus.focus({ preventScroll: true });
    this.previousFocus = null;
  }

  toast(message: string, tone: ToastTone = 'info'): void {
    if (this.panel === 'inventory') {
      this.inventoryNotice = message;
      const notice = this.node('dialog').querySelector<HTMLElement>('.ed-inventory-notice');
      if (notice) notice.textContent = message;
      return;
    }
    const stack = this.node('toasts');
    while (stack.children.length >= 4) stack.firstElementChild?.remove();
    const item = document.createElement('div');
    item.className = `ed-toast ed-toast-${tone}`;
    item.innerHTML = `${icon(tone === 'success' ? 'check' : tone === 'warning' ? 'shield' : 'spark')}<span>${escape(message)}</span>`;
    stack.append(item);
    this.schedule(() => item.remove(), 4300);
  }

  /** Discovery feedback never interrupts combat; reading is an explicit choice. */
  handleEvent(event: GameEvent): void {
    if (event.flaskResult && this.state) {
      const result = flaskResultText(event.flaskResult);
      this.flaskFeedback = { text: result || 'Flask used', until: this.state.time + 2.4 };
    }
    if (event.type === 'region' && event.kind) this.showRegion(event.kind);
    if (event.type === 'cache' && event.text) this.toast(event.text, 'success');
    if (event.type !== 'memory' || !event.kind) return;
    const memory = MEMORIES.find((entry) => entry.id === event.kind);
    if (!memory || !this.state?.discovery.memoryIds.includes(memory.id)) return;
    const stack = this.node('toasts');
    while (stack.children.length >= 4) stack.firstElementChild?.remove();
    const item = document.createElement('div');
    item.className = 'ed-toast ed-memory-toast';
    item.innerHTML = `${icon('memory')}<div><small>MEMORY RECOVERED</small><strong>${escape(memory.title)}</strong><span>Kept in your Chronicle</span></div><button class="ed-text-button" data-action="read-memory" data-id="${escape(memory.id)}">Read ${icon('arrow')}</button>`;
    stack.append(item);
    const remove = () => {
      if (item.contains(document.activeElement)) this.schedule(remove, 2000);
      else item.remove();
    };
    this.schedule(remove, 9000);
  }

  openMemory(id: string): void {
    if (!this.chronicleProgress.memoryIds.includes(id)) return;
    this.journalView = 'memories';
    this.selectedMemory = id;
    this.openPanel('journal');
    requestAnimationFrame(() => this.node('dialog').querySelector<HTMLElement>('[data-memory-title]')?.focus({ preventScroll: true }));
  }

  damageNumber(x: number, y: number, text: string | number, critical = false): void {
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return;
    const holder = this.node('numbers');
    while (holder.children.length >= 48) holder.firstElementChild?.remove();
    const number = document.createElement('span');
    number.className = `ed-damage-number${critical ? ' ed-critical' : ''}${String(text).startsWith('−') ? ' ed-player-damage' : ''}`;
    number.textContent = String(text);
    number.style.left = `${x}px`;
    number.style.top = `${y}px`;
    holder.append(number);
    this.schedule(() => number.remove(), 900);
  }

  destroy(): void {
    this.clearSaveImport();
    this.root.removeEventListener('click', this.onClickBound);
    this.root.removeEventListener('input', this.onInputBound);
    this.root.removeEventListener('change', this.onInputBound);
    this.root.removeEventListener('keydown', this.onKeyBound);
    this.root.removeEventListener('pointerdown', this.onPointerBound);
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.root.replaceChildren();
  }

  private node(name: string): HTMLElement { return this.nodes.get(name)!; }

  private text(name: string, value: string): void {
    const node = this.node(name);
    if (node.textContent !== value) node.textContent = value;
  }

  private schedule(callback: () => void, delay: number): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => { this.timers.delete(timer); callback(); }, delay);
    this.timers.add(timer);
    return timer;
  }

  private applyPresentationSettings(): void {
    this.root.classList.toggle('ed-reduced-motion', this.settingsValue.reducedMotion);
    this.root.style.setProperty('--ed-hud-scale', String(this.settingsValue.hudScale));
  }

  private showRegion(id: string): void {
    if (this.state?.phase !== 'playing' || id === this.lastRegionId) return;
    const region = this.state.world.regions.find((entry) => entry.id === id);
    if (!region) return;
    this.lastRegionId = id;
    this.text('arrival-title', region.name);
    this.text('arrival-subtitle', region.subtitle);
    this.text('arrival-chapter', `CHAPTER ${CHAPTERS[this.state.chapter]!.numeral}`);
    const banner = this.node('arrival');
    banner.hidden = false;
    banner.classList.remove('ed-arrival-visible');
    void banner.offsetWidth;
    banner.classList.add('ed-arrival-visible');
    if (this.arrivalTimer) {
      clearTimeout(this.arrivalTimer);
      this.timers.delete(this.arrivalTimer);
    }
    this.arrivalTimer = this.schedule(() => { banner.hidden = true; this.arrivalTimer = null; }, 4500);
  }

  private updateFieldGuide(): void {
    const state = this.state;
    const hidden = !state || state.phase !== 'playing' || state.chapter !== 0 || this.hintsDismissed;
    this.node('controls-hint').hidden = hidden;
    if (!state || hidden) return;
    let title = 'Find the cathedral path';
    let copy = '<kbd>WASD</kbd> or arrow keys move. Click open ground to walk.';
    const player = state.player;
    if (player.hp < player.maxHp * 0.55 && player.potions > 0) {
      title = 'Keep the fire alive';
      copy = equippedPotion(player) ? '<kbd>F</kbd> invokes your equipped legendary flask. Check its effect and shared charges.' : '<kbd>F</kbd> drinks a restorative flask. Heal before the next blow lands.';
    } else if (player.talentPoints > 0 && !this.openedTalents) {
      title = 'An ember earned';
      copy = '<kbd>T</kbd> opens your talents. Choose Steel, Ember, or Veil to shape your descent.';
    } else if (player.inventory.length > 1 && !this.openedEquipment) {
      title = 'Inspect what you found';
      copy = '<kbd>I</kbd> compares equipment. Protect pieces you want to keep before salvaging.';
    } else if (state.objective.bossDefeated) {
      title = 'Carry the fire onward';
      copy = 'Find the open descent gate and press <kbd>E</kbd> to continue.';
    } else if (state.objective.bossAwake) {
      title = 'Listen for the bell';
      copy = 'Leave the marked ground. Use <kbd>SPACE</kbd> to evade, then strike during recovery.';
    } else if (state.objective.seals > 0) {
      title = 'A ward is a refuge';
      copy = `Bound wards keep your checkpoint. Return to safety and press <kbd>E</kbd> to refill flasks for ${FLASK_REFILL_COST} gold.`;
    } else if (state.stats.kills > 0) {
      title = 'Kindle the first ward';
      copy = 'Clear the guards around a diamond on your map. Approach the ward and press <kbd>E</kbd>.';
    } else if (Math.hypot(player.x - state.world.spawn.x, player.z - state.world.spawn.z) > 3) {
      title = 'Meet the guardians';
      copy = '<kbd>LMB</kbd> attacks a foe; <kbd>RMB</kbd> casts Ember Lance. Step away from marked attacks or dodge with <kbd>SPACE</kbd>.';
    }
    const signature = `${title}|${copy}`;
    if (signature !== this.hintSignature) {
      this.hintSignature = signature;
      this.text('hint-title', title);
      this.node('hint-copy').innerHTML = copy;
    }
  }

  private openPanel(panel: Panel, navigation: 'forward' | 'replace' | 'back' = 'forward'): void {
    const source = this.panel;
    if (source && source !== panel && navigation === 'forward'
      && (source === 'pause' || (source === 'settings' && panel === 'guide'))) {
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.panelTrail.push({
        panel: source, focusKey: active?.dataset.focusKey, action: active?.dataset.action,
        scrollTop: this.node('dialog').querySelector<HTMLElement>('.ed-dialog-content')?.scrollTop ?? 0,
      });
    }
    if (panel !== this.panel) this.clearSaveImport();
    if (!this.panel) {
      this.panelTrail = [];
      this.previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.resumeOnClose = this.state?.phase === 'playing';
      if (this.resumeOnClose) this.actions.pause();
    }
    this.panel = panel;
    if (panel === 'inventory') this.openedEquipment = true;
    if (panel === 'talents') this.openedTalents = true;
    this.panelSignature = '';
    if (panel === 'journal') this.selectedChapter = this.chronicleProgress.chapter;
    this.node('dialog-layer').hidden = false;
    this.root.classList.add('ed-panel-open');
    this.root.classList.toggle('ed-inventory-open', panel === 'inventory');
    if (panel !== 'inventory' || source !== 'inventory') this.inventoryNotice = '';
    this.syncInputIsolation();
    this.actions.onPanelChanged?.(panel);
    this.renderPanel(true);
  }

  private backPanel(): void {
    const previous = this.panelTrail.pop();
    if (!previous) { this.closePanel(); return; }
    this.openPanel(previous.panel, 'back');
    requestAnimationFrame(() => {
      if (this.panel !== previous.panel) return;
      const dialog = this.node('dialog');
      const content = dialog.querySelector<HTMLElement>('.ed-dialog-content');
      if (content) content.scrollTop = previous.scrollTop;
      const controls = [...dialog.querySelectorAll<HTMLElement>('[data-focus-key], [data-action]')];
      const target = controls.find(control => previous.focusKey
        ? control.dataset.focusKey === previous.focusKey
        : previous.action && control.dataset.action === previous.action);
      if (target && this.canFocus(target)) {
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  }

  private canFocus(element: HTMLElement): boolean {
    return element.isConnected && !element.matches(':disabled') && !element.closest('[hidden], [inert]')
      && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
  }

  private focusableWithin(holder: HTMLElement): HTMLElement[] {
    return [...holder.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]')]
      .filter(element => element.tabIndex >= 0 && this.canFocus(element));
  }

  private primaryPanelFocus(dialog: HTMLElement): HTMLElement | undefined {
    const content = dialog.querySelector<HTMLElement>('.ed-dialog-content');
    const preferred = this.panel === 'inventory'
      ? dialog.querySelector<HTMLElement>('.ed-item-card.ed-selected')
      : this.panel === 'talents'
        ? dialog.querySelector<HTMLElement>('[data-action="talent"]:not([disabled])')
        : this.panel === 'guide'
          ? dialog.querySelector<HTMLElement>('[data-focus-key="guide-intro"]')
          : null;
    if (preferred && this.canFocus(preferred)) return preferred;
    return (content ? this.focusableWithin(content)[0] : undefined)
      ?? dialog.querySelector<HTMLElement>('.ed-panel-nav [aria-current="page"]')
      ?? this.focusableWithin(dialog)[0];
  }

  private renderPanel(focus: boolean): void {
    if (!this.panel) return;
    const dialog = this.node('dialog');
    const active = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.focusKey : undefined;
    const contentScroll = dialog.querySelector<HTMLElement>('.ed-dialog-content')?.scrollTop ?? 0;
    const scroll = dialog.querySelector<HTMLElement>('.ed-inventory-grid')?.scrollTop ?? 0;
    const characterScroll = dialog.querySelector<HTMLElement>('.ed-character-column')?.scrollTop ?? 0;
    const previousDetail = dialog.querySelector<HTMLElement>('.ed-item-detail-scroll');
    const detailScroll = previousDetail?.scrollTop ?? 0;
    const detailItem = previousDetail?.dataset.itemId;
    const titles: Record<Panel, [string, string]> = {
      inventory: ['Equipment', 'THE ASHWARDEN’S FIELD FOLIO'],
      talents: ['Talents', 'THE LIVING EMBER'],
      journal: ['Chronicle', 'A CHRONICLE IN SEVEN CHAPTERS'],
      settings: ['Settings', 'ATTUNEMENT'],
      guide: ['How to play', 'THE ASHWARDEN’S FIELD GUIDE'],
      saves: ['Save files', 'CARRY YOUR DESCENT'],
      pause: ['Paused', 'A MOMENT IN THE DARK'],
      'new-game': ['Begin again?', 'A NEW DESCENT'],
    };
    const [title, eyebrow] = titles[this.panel];
    const folios: Partial<Record<Panel, string>> = { inventory: '01', talents: '02', journal: '03', settings: '04', guide: '05', saves: '06' };
    const sectionNav = ['inventory', 'talents', 'journal'].includes(this.panel)
      ? `<nav class="ed-panel-nav" aria-label="Field folio">${([
        ['inventory', 'Equipment', 'bag', 'I'], ['talents', 'Talents', 'sigil', 'T'], ['journal', 'Chronicle', 'book', 'J'],
      ] as const).map(([panel, label, glyph, key]) => `<button data-action="panel-nav" data-id="${panel}" data-focus-key="nav-${panel}" ${this.panel === panel ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span><kbd>${key}</kbd></button>`).join('')}</nav>` : '';
    dialog.className = `ed-dialog ed-dialog-${this.panel}`;
    dialog.innerHTML = `<div class="ed-dialog-header"><div class="ed-dialog-heading">${folios[this.panel] ? `<span class="ed-dialog-index" aria-hidden="true">${folios[this.panel]}</span>` : ''}<div><div class="ed-eyebrow">${eyebrow}</div><h2 id="ed-dialog-title">${title}</h2></div></div><div class="ed-dialog-header-actions">${this.panelTrail.length ? `<button class="ed-panel-back" data-action="back" data-focus-key="back">${icon('chevron')}<span>Back</span><kbd>ESC</kbd></button>` : ''}<button class="ed-icon-button ed-close" data-action="close" aria-label="Close panel" data-focus-key="close">${icon('close')}${this.panelTrail.length ? '' : '<kbd>ESC</kbd>'}</button></div></div>${sectionNav}${this.panel === 'inventory' ? `<div class="ed-inventory-notice" role="status" aria-live="polite">${escape(this.inventoryNotice || 'Equipment changes take effect immediately.')}</div>` : ''}<div class="ed-dialog-content">${this.panelContent()}</div>`;
    if (!focus) dialog.querySelector<HTMLElement>('.ed-dialog-content')!.scrollTop = contentScroll;
    const characterColumn = dialog.querySelector<HTMLElement>('.ed-character-column');
    if (characterColumn && !focus) characterColumn.scrollTop = characterScroll;
    const grid = dialog.querySelector<HTMLElement>('.ed-inventory-grid');
    if (grid) {
      grid.scrollTop = scroll;
      grid.setAttribute('aria-label', 'Equipment. Use arrow keys to inspect items, or Home and End to reach the first and last item.');
      grid.querySelectorAll<HTMLElement>('.ed-item-card').forEach(card => { card.tabIndex = card.classList.contains('ed-selected') ? 0 : -1; });
    }
    const detail = dialog.querySelector<HTMLElement>('.ed-item-detail-scroll');
    if (detail) {
      if (detail.dataset.itemId === detailItem) detail.scrollTop = detailScroll;
      detail.dataset.scrollable = String(detail.scrollHeight > detail.clientHeight + 1);
    }
    if (focus) {
      const openedPanel = this.panel;
      requestAnimationFrame(() => {
        if (this.panel !== openedPanel) return;
        const control = this.primaryPanelFocus(dialog);
        control?.focus({ preventScroll: true });
        if (control?.classList.contains('ed-item-card')) control.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    } else if (active) {
      const equivalent = [...dialog.querySelectorAll<HTMLElement>('[data-focus-key]')].find((node) => node.dataset.focusKey === active);
      (equivalent && this.canFocus(equivalent) ? equivalent : this.primaryPanelFocus(dialog))?.focus({ preventScroll: true });
    }
  }

  private panelContent(): string {
    switch (this.panel) {
      case 'inventory': return this.inventory();
      case 'talents': return this.talents();
      case 'journal': return this.journal();
      case 'settings': return this.settingsPanel();
      case 'guide': return this.guide();
      case 'saves': return this.savesPanel();
      case 'pause': return `<div class="ed-pause-place"><span class="ed-eyebrow">CHAPTER ${CHAPTERS[this.state?.chapter ?? 0]!.numeral}</span><h3>${escape(CHAPTERS[this.state?.chapter ?? 0]!.title)}</h3><p>The world waits for you.</p></div><div class="ed-pause-actions"><button class="ed-button ed-primary" data-action="resume">Return to the descent ${icon('arrow')}</button><button class="ed-button" data-action="guide">How to play ${icon('compass')}</button><button class="ed-button" data-action="journal">Chronicle ${icon('book')}</button><button class="ed-button" data-action="settings">Settings & controls ${icon('settings')}</button><button class="ed-button" data-action="saves">Save files ${icon('ash')}</button><button class="ed-text-button" data-action="quit">Save & return to title</button></div><p class="ed-footnote">Your equipment and progress are kept. Continue restores the last bound ward, or the chapter arrival.</p>`;
      case 'new-game': return `<div class="ed-pause-mark">${crest}</div><p class="ed-panel-intro">Your existing checkpoint will be replaced.<br>A new Ashwarden will enter the cathedral.</p><div class="ed-confirm-actions"><button class="ed-button" data-action="close">Keep my descent</button><button class="ed-button ed-primary" data-action="confirm-start">Begin anew ${icon('arrow')}</button></div>`;
      default: return '';
    }
  }

  private inventory(): string {
    const state = this.state;
    if (!state) return '';
    const player = state.player;
    const rarityOrder = { common: 0, magic: 1, rare: 2, legendary: 3 };
    const items = player.inventory.map((item, index) => ({ item, index }))
      .filter(({ item }) => (this.inventoryFilter === 'all' || item.slot === this.inventoryFilter || (this.inventoryFilter === 'wearable' && (item.slot === 'helmet' || item.slot === 'armor' || item.slot === 'boots')) || (this.inventoryFilter === 'set' && Boolean(equipmentSet(item))) || (this.inventoryFilter === 'flask' && Boolean(getLegendaryPotion(item.power)))) && (this.inventoryRarity === 'all' || item.rarity === this.inventoryRarity))
      .sort((a, b) => {
        if (this.inventorySort === 'newest') return b.index - a.index;
        if (this.inventorySort === 'rarity') return rarityOrder[b.item.rarity] - rarityOrder[a.item.rarity] || b.item.level - a.item.level || a.item.name.localeCompare(b.item.name);
        if (this.inventorySort === 'level') return b.item.level - a.item.level || rarityOrder[b.item.rarity] - rarityOrder[a.item.rarity] || a.item.name.localeCompare(b.item.name);
        return a.item.name.localeCompare(b.item.name) || a.index - b.index;
      }).map(({ item }) => item);
    const selected = items.find((item) => item.id === this.selectedItem) ?? items[0];
    this.selectedItem = selected?.id ?? null;
    const equippedIds = new Set(Object.values(player.equipment).map((item) => item?.id));
    const refill = getFlaskRefillPrompt(state);
    const totals: [IconName, string, string][] = [
      ['sword', String(Math.round(player.damage)), 'Damage'], ['shield', String(Math.round(player.armor)), 'Armor'],
      ['ash', String(Math.round(player.maxHp)), 'Life'], ['spark', formatStat('critChance', player.critChance), 'Critical'],
    ];
    return `<div class="ed-equipment-workbench">
      <aside class="ed-character-column" aria-label="Character and worn equipment">
        <div class="ed-character-identity">${hollowCrownGlyph}<div><span class="ed-eyebrow">The Ashwarden</span><span class="ed-character-level">${String(player.level).padStart(2, '0')}<small>Level</small></span></div></div>
        <div class="ed-character-strip">${totals.map(([mark, value, label]) => `<div class="ed-character-stat">${icon(mark)}<strong>${value}</strong><span>${label}</span></div>`).join('')}</div>
        <div class="ed-section-label">Worn equipment <span>05 slots</span></div>
        <div class="ed-loadout">${ITEM_SLOTS.map((slot) => {
          const item = player.equipment[slot];
          return `<button class="ed-equipment-slot ${item ? `ed-rarity-${item.rarity}${equipmentSet(item) ? ' ed-set-item' : ''}` : 'ed-slot-empty'}" data-action="select-equipped" data-id="${escape(item?.id ?? '')}" data-focus-key="slot-${slot}" ${item ? '' : 'disabled'}><span class="ed-equipment-icon">${itemArtwork(item, slot)}</span><span><small>${getLegendaryPotion(item?.power) ? 'Flask · F' : slot}${equipmentSet(item) ? ' · Set' : ''}</small><strong>${escape(item?.name ?? 'Nothing equipped')}</strong></span>${item ? icon('chevron', 'ed-equipped-check') : ''}</button>`;
        }).join('')}</div>
        ${EQUIPMENT_SETS.filter(set => equippedSetPieces(player.equipment, set).length > 0).map(set => `<div class="ed-set-loadout"><strong>${escape(set.name)} · ${equippedSetPieces(player.equipment, set).length}/${set.pieces.length}</strong>${set.thresholds.map(bonus => `<small>${equippedSetPieces(player.equipment, set).length >= bonus.pieces ? 'Active' : 'Locked'} · ${bonus.pieces} pieces</small>`).join('')}</div>`).join('')}
        <div class="ed-gold">${icon('coin')}<strong>${player.gold.toLocaleString()}</strong><span>gold carried</span></div>
        <div class="ed-inventory-footer"><span>${icon('flask')} <strong>${player.potions} / ${player.maxPotions}</strong> flasks</span><p class="ed-footnote">${escape(refill ? refill.reason ?? 'Replenish at this awakened ward.' : 'Refill at a safe, bound ward.')}</p><button class="ed-button ed-button-small" data-action="refill" ${refill?.canUse ? '' : 'disabled'} data-focus-key="refill">Refill · ${FLASK_REFILL_COST} gold</button></div>
      </aside>
      <div class="ed-inventory-list">
        <div class="ed-pack-heading"><div><span class="ed-eyebrow">Carried on the descent</span><h3>Your pack</h3></div><span class="ed-pack-capacity"><strong>${player.inventory.length}</strong> / ${INVENTORY_CAPACITY}</span></div>
        <div class="ed-inventory-heading"><div class="ed-filters" aria-label="Item filters">${['all', 'weapon', 'armor', 'wearable', 'relic', 'flask', 'set'].map((filter) => `<button class="ed-filter${this.inventoryFilter === filter ? ' ed-selected' : ''}" data-action="filter" data-id="${filter}" data-focus-key="filter-${filter}" aria-pressed="${this.inventoryFilter === filter}">${({ all: 'All items', weapon: 'Weapons', armor: 'Armor', wearable: 'Wearables', relic: 'Relics', flask: 'Flasks', set: 'Sets' } as Record<string, string>)[filter]}</button>`).join('')}</div></div>
        <div class="ed-inventory-controls"><label for="ed-item-rarity"><span>Rarity</span><select id="ed-item-rarity" data-inventory="rarity" data-focus-key="item-rarity">${['all', 'common', 'magic', 'rare', 'legendary'].map((rarity) => `<option value="${rarity}" ${this.inventoryRarity === rarity ? 'selected' : ''}>${rarity === 'all' ? 'All rarities' : rarity[0]!.toUpperCase() + rarity.slice(1)}</option>`).join('')}</select></label><label for="ed-item-sort"><span>Sort</span><select id="ed-item-sort" data-inventory="sort" data-focus-key="item-sort">${([['newest', 'Newest first'], ['rarity', 'Highest rarity'], ['level', 'Highest level'], ['name', 'Name']] as const).map(([value, label]) => `<option value="${value}" ${this.inventorySort === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div>
        <div class="ed-inventory-grid" aria-label="Equipment in your pack">${items.length ? items.map((item) => `<button class="ed-item-card ed-rarity-${item.rarity}${equipmentSet(item) ? ' ed-set-item' : ''}${selected?.id === item.id ? ' ed-selected' : ''}" data-action="select-item" data-id="${escape(item.id)}" data-focus-key="item-${escape(item.id)}" aria-pressed="${selected?.id === item.id}" aria-label="${escape(item.name)}, ${item.rarity}, level ${item.level}${equipmentSet(item) ? ', ' + escape(equipmentSet(item)!.name) + ' set' : ''}${equippedIds.has(item.id) ? ', equipped' : ''}${item.locked ? ', protected' : ''}"><span class="ed-item-card-icon">${itemArtwork(item, item.slot)}</span><span class="ed-item-card-copy"><span class="ed-item-card-name">${escape(item.name)}</span><span class="ed-item-card-meta">${getLegendaryPotion(item.power) ? POTION_ROLES[getLegendaryPotion(item.power)!.role] + ' flask' : escape(item.slot)} · ${escape(item.rarity)} · Lv ${item.level}${equipmentSet(item) ? ' · ' + escape(equipmentSet(item)!.name) : item.power && !getLegendaryPotion(item.power) ? ' · Power' : ''}</span></span><span class="ed-item-state">${equippedIds.has(item.id) ? `<span class="ed-item-equipped" title="Equipped">${icon('check')}<span>Worn</span></span>` : ''}${item.locked ? `<span class="ed-item-protected" title="Protected from salvage">${icon('lock')}</span>` : ''}</span></button>`).join('') : '<div class="ed-empty-state">Nothing in this part of your pack.<button class="ed-text-button" data-action="reset-filters">Show all equipment</button></div>'}</div>
        <div class="ed-pack-help"><span>${items.length} item${items.length === 1 ? '' : 's'} shown</span><span><kbd>↑</kbd><kbd>↓</kbd> Inspect</span></div>
      </div>
      <aside class="ed-item-detail" aria-label="Selected equipment">${selected ? this.itemDetail(selected, equippedIds.has(selected.id)) : `<div class="ed-empty-inspect">${icon('relic')}<p>Select an item to inspect its properties.</p></div>`}</aside>
    </div>`;
  }

  private itemDetail(item: Item, equipped: boolean): string {
    const current = this.state?.player.equipment[item.slot];
    const power = ITEM_POWERS.find((entry) => entry.id === item.power);
    const flask = getLegendaryPotion(item.power);
    const currentFlask = getLegendaryPotion(current?.power);
    const equipBlocked = !equipped && this.state ? potionEquipBlockedReason(this.state.player, item) ?? setEquipBlockedReason(this.state.player, item) : undefined;
    const replacedPower = !equipped && current?.power !== item.power ? ITEM_POWERS.find((entry) => entry.id === current?.power) : undefined;
    const comparison = Boolean(current && !equipped);
    const player = this.state?.player;
    const equipment = player?.equipment;
    const upgrade = player && this.state ? setReforge(item, this.state.chapter, player.level) : undefined;
    const setDetails = player && equipment ? EQUIPMENT_SETS.filter(set => set === equipmentSet(item) || set === equipmentSet(current)).map(set => {
      const worn = equippedSetPieces(equipment, set);
      const nextEquipment = { ...equipment, [item.slot]: item };
      const preview = equippedSetPieces(nextEquipment, set);
      const projected = { ...player, equipment: nextEquipment };
      deriveStats(projected);
      const beforeNova = skillCooldown(player, 'nova');
      const afterNova = skillCooldown(projected, 'nova');
      const cooldownText = (seconds: number) => String(Math.round(seconds * 100) / 100);
      const pieceStatus = (id: typeof set.pieces[number]) => {
        if (worn.includes(id)) return 'Worn';
        if (player.inventory.some(entry => entry.wearableId === id)) return 'In pack';
        const def = wearableDefinition(id)!;
        if (this.state!.chapter < def.chapter) return 'Chapter ' + CHAPTERS[def.chapter]!.numeral;
        return 'Not collected';
      };
      return `<section class="ed-set-bonuses" aria-label="${escape(set.name)} set bonuses"><h4>${escape(set.name)} · ${worn.length}/${set.pieces.length} equipped</h4><ul>${set.pieces.map(id => `<li>${pieceStatus(id)} · ${escape(wearableDefinition(id)?.name)}</li>`).join('')}</ul>${set.thresholds.map(bonus => {
        const active = worn.length >= bonus.pieces;
        const after = preview.length >= bonus.pieces;
        return `<p class="${active ? 'ed-set-active' : ''}"><strong>${bonus.pieces} pieces · ${escape(bonus.name)}</strong><br>${escape(bonus.description)}<br>${active ? 'Active' : 'Inactive'}${!equipped && active !== after ? after ? ' → gains when equipped' : ' → lost when equipped' : ''}</p>`;
      }).join('')}${!equipped ? `<div class="ed-set-projection"><strong>After equipping: ${preview.length}/${set.pieces.length}</strong><span data-set-armor>Character armor: ${Math.round(player.armor)} → ${Math.round(projected.armor)}</span><span data-set-nova>Nova cooldown: ${cooldownText(beforeNova)}s → ${cooldownText(afterNova)}s</span></div>` : ''}</section>`;
    }).join('') : '';
    return `<div class="ed-item-detail-scroll" data-item-id="${escape(item.id)}" tabindex="0" role="region" aria-label="${escape(item.name)} properties and comparison" data-focus-key="item-properties">
      <div class="ed-inspection-label"><span>${escape(item.name)}</span><span>${equipped ? 'Worn' : item.locked ? 'Protected' : 'In your pack'}</span></div>
      <div class="ed-item-detail-heading${item.assetId || item.wearableId || flask ? ' ed-has-art' : ''}${item.wearableId ? ' ed-wearable-art' : ''}"><div class="ed-item-detail-mark ed-rarity-${item.rarity}${equipmentSet(item) ? ' ed-set-item' : ''}">${itemArtwork(item, item.slot)}</div><div><div class="ed-eyebrow ed-rarity-${item.rarity}">${equipmentSet(item) ? 'Set · ' : ''}${escape(item.rarity)} ${flask ? 'flask' : escape(item.slot)} · Lv ${item.level}</div><h3>${escape(item.name)}</h3></div></div>
      ${flask ? `<section class="ed-relic-power ed-flask-power" aria-label="Legendary flask effects"><div>${icon('flask')}<span>${POTION_ROLES[flask.role]} · F · Chapter ${CHAPTERS[flask.chapter]!.numeral}</span></div><ul>${flask.effects.map(effect => `<li>${escape(effect)}</li>`).join('')}</ul><p>1 of 4 shared charges · 3s cooldown<br>${equipped ? 'Active flask · F' : 'Replaces the F ability when equipped'}<br>Ward refills replenish charges.</p>${!equipped ? `<p class="ed-flask-baseline">Current F: <strong>${escape(currentFlask?.name ?? 'Restorative Flask')}</strong> · ${Math.round((currentFlask?.heal ?? 0.6) * 100)}% life${currentFlask?.criticalBonus ? ` (${Math.round((currentFlask.heal + currentFlask.criticalBonus) * 100)}% critical)` : ''}</p>` : ''}</section>` : ''}
      <div class="ed-stats-heading"><span>Item bonuses</span><span>${comparison ? 'Item change' : ''}</span></div>
      <div class="ed-item-stats">${Object.keys({ ...current?.stats, ...item.stats }).filter((key) => ((item.stats as Record<string, number | undefined>)[key] ?? 0) !== 0 || (!equipped && ((current?.stats as Record<string, number | undefined> | undefined)?.[key] ?? 0) !== 0)).map((key) => {
        const number = (item.stats as Record<string, number | undefined>)[key] ?? 0;
        const previous = (current?.stats as Record<string, number | undefined> | undefined)?.[key] ?? 0;
        const difference = number - previous;
        return `<div data-stat="${escape(key)}"><span>${statLabels[key] ?? escape(key)}</span><strong data-stat-value="${number}">+${formatStat(key, number)}</strong>${comparison ? `<small data-stat-delta="${difference}" class="${difference > 0 ? 'ed-positive' : difference < 0 ? 'ed-negative' : ''}">${difference === 0 ? '—' : `${difference > 0 ? '+' : ''}${formatStat(key, difference)}`}</small>` : ''}</div>`;
      }).join('')}</div>
      ${comparison ? `<p class="ed-comparison-note">If equipped, replaces <strong>${escape(current!.name)}</strong>.</p>` : `<p class="ed-comparison-note">${equipped ? 'These bonuses are included in your character totals.' : `Your ${escape(item.slot)} slot is empty.`}</p>`}
      ${setDetails}
      ${equipmentSet(item) ? `<section class="ed-set-reforge" aria-label="Reforge set piece"><h4>Reforge at current depth</h4>${upgrade ? `<p>Keep this piece and its protection. ${Object.keys(upgrade.stats).map(key => { const k = key as keyof Item['stats']; return `${statLabels[key] ?? key}: ${formatStat(key, item.stats[k] ?? 0)} → ${formatStat(key, upgrade.stats[k] ?? 0)}`; }).join(' · ')}</p><button class="ed-button ed-button-small" data-action="reforge" data-id="${escape(item.id)}" data-focus-key="reforge-${escape(item.id)}" ${player!.gold < upgrade.cost ? 'disabled' : ''}>Reforge · ${upgrade.cost} gold</button>${player!.gold < upgrade.cost ? '<small>Not enough gold.</small>' : ''}` : '<p>Already at its current potential. Descend or gain levels for further improvements.</p>'}</section>` : ''}
      ${power && !flask ? `<section class="ed-relic-power"><div>${icon(skillIcons[power.skill]!)}<span>${power.skill === 'potion' ? 'Legendary flask · F' : 'Relic power'}</span></div><h4>${escape(power.name)}</h4><p>${escape(power.description)}</p></section>` : ''}
      ${replacedPower ? `<div class="ed-power-replaced"><strong>Replaces ${escape(replacedPower.name)}</strong><p>${escape(replacedPower.description)}</p><span>${currentFlask && !flask ? 'F returns to the standard 60% restorative heal.' : 'This power is lost when the current relic is removed.'}</span></div>` : ''}
      <p class="ed-item-flavor">${escape(item.description)}</p>
      </div>
      <div class="ed-item-actions">${equipBlocked ? `<p class="ed-equip-blocked" role="status">${escape(equipBlocked)}</p>` : ''}${equipped ? `<div class="ed-equipped-label">${icon('check')} Currently equipped</div>` : `<button class="ed-button ed-primary" data-action="equip" data-id="${escape(item.id)}" data-focus-key="equip-${escape(item.id)}" ${equipBlocked ? 'disabled' : ''}>Equip ${flask ? 'flask' : escape(item.slot)} ${icon('arrow')}</button>`}
      <button class="ed-item-lock${item.locked ? ' ed-is-locked' : ''}" data-action="lock-item" data-id="${escape(item.id)}" data-focus-key="lock-${escape(item.id)}" aria-pressed="${Boolean(item.locked)}">${icon(item.locked ? 'lock' : 'unlock')} ${item.locked ? 'Protected' : 'Protect item'}</button>
      ${!equipped ? this.pendingSalvage === item.id && !item.locked ? `<div class="ed-salvage-confirm" role="group" aria-label="Confirm salvage"><p>Salvage ${escape(item.name)} for <strong>${salvageValue(item)} gold</strong>? This cannot be undone.</p><div><button class="ed-button ed-button-small" data-action="cancel-salvage" data-focus-key="cancel-salvage">Keep item</button><button class="ed-button ed-button-small ed-salvage-accept" data-action="confirm-salvage" data-id="${escape(item.id)}" data-focus-key="confirm-salvage">Salvage</button></div></div>` : `<button class="ed-text-button" data-action="salvage" data-id="${escape(item.id)}" data-focus-key="salvage-${escape(item.id)}" ${item.locked ? 'disabled title="Unprotect this item before salvaging"' : ''}>${icon('salvage')} Salvage · ${salvageValue(item)} gold</button>` : ''}</div>`;
  }

  private talents(): string {
    const player = this.state?.player;
    if (!player) return '';
    const branchLabels = {
      steel: { title: 'Steel', subtitle: 'The will to strike', icon: 'sword' as IconName },
      ember: { title: 'Ember', subtitle: 'The fire within', icon: 'ash' as IconName },
      veil: { title: 'Veil', subtitle: 'The art of survival', icon: 'dodge' as IconName },
    };
    return `<div class="ed-talents-intro"><div><span class="ed-eyebrow">Choose what the fire makes of you</span><h3>Three disciplines. Your descent.</h3><p>Each level earns a point. <strong>Every choice is permanent.</strong></p></div><div class="ed-points"><strong>${player.talentPoints}</strong><span>POINT${player.talentPoints === 1 ? '' : 'S'} TO SPEND</span></div></div><div class="ed-talent-branches">${(['steel', 'ember', 'veil'] as const).map((branch) => {
      const style = branchLabels[branch];
      return `<section class="ed-talent-branch ed-branch-${branch}"><div class="ed-talent-branch-head">${icon(style.icon)}<h3>${style.title}</h3><p>${style.subtitle}</p></div><div class="ed-talent-cards">${TALENTS.filter((talent) => talent.branch === branch).map((talent) => {
        const rank = player.talents[talent.id] ?? 0;
        return `<button class="ed-talent-card${rank ? ' ed-invested' : ''}" data-action="talent" data-id="${escape(talent.id)}" data-focus-key="talent-${escape(talent.id)}" ${rank >= talent.maxRank || player.talentPoints < 1 ? 'disabled' : ''} aria-label="${escape(talent.name)}, rank ${rank} of ${talent.maxRank}. ${escape(talent.effect)}."><span class="ed-talent-card-top"><strong>${escape(talent.name)}</strong><span>${rank}/${talent.maxRank}</span></span><span class="ed-talent-effect">${escape(talent.effect)}</span><span class="ed-talent-description">${escape(talent.description)}</span><span class="ed-talent-ranks">${Array.from({ length: talent.maxRank }, (_, index) => `<i class="${index < rank ? 'ed-filled' : ''}"></i>`).join('')}</span><span class="ed-talent-cost">${rank >= talent.maxRank ? 'Mastered' : player.talentPoints > 0 ? 'Spend 1 point →' : 'Earn a point to invest'}</span></button>`;
      }).join('')}</div></section>`;
    }).join('')}</div><p class="ed-footnote ed-centered">Choose freely across disciplines. Each rank adds its stated bonus.</p>`;
  }

  private journal(): string {
    const memories = this.chronicleProgress.memoryIds.length;
    return `<nav class="ed-journal-views" aria-label="Chronicle sections"><button class="ed-journal-view${this.journalView === 'chapters' ? ' ed-selected' : ''}" data-action="journal-view" data-id="chapters" data-focus-key="journal-chapters" aria-pressed="${this.journalView === 'chapters'}">${icon('map')} The seven chapters</button><button class="ed-journal-view${this.journalView === 'memories' ? ' ed-selected' : ''}" data-action="journal-view" data-id="memories" data-focus-key="journal-memories" aria-pressed="${this.journalView === 'memories'}">${icon('memory')} Recovered memories <span>${memories}</span></button></nav>${this.journalView === 'memories' ? this.memoryJournal() : this.chapterJournal()}`;
  }

  private memoryJournal(): string {
    const memoryIds = this.chronicleProgress.memoryIds;
    const collected = MEMORIES.filter((memory) => memoryIds.includes(memory.id));
    const selected = collected.find((memory) => memory.id === this.selectedMemory) ?? collected.at(-1);
    this.selectedMemory = selected?.id ?? null;
    if (!selected) return `<div class="ed-memory-empty">${icon('memory')}<div class="ed-eyebrow">THE WALLS REMEMBER</div><h3>Fragments of Vesper</h3><p>Look for the parchment sigil along the cathedral route.<br>Approach a memory and press <kbd>E</kbd> to recover it.</p><p class="ed-footnote">Recovered words remain in this Chronicle as you descend.<br>Reading is always your choice, and the game pauses while this panel is open.</p></div>`;
    const chapter = CHAPTERS[selected.chapter]!;
    return `<div class="ed-memory-layout"><nav class="ed-memory-list" aria-label="Recovered memories">${CHAPTERS.map((entry) => {
      const entries = collected.filter((memory) => memory.chapter === entry.id);
      if (!entries.length) return '';
      const total = MEMORIES.filter((memory) => memory.chapter === entry.id).length;
      return `<div class="ed-memory-group"><h3>CHAPTER ${entry.numeral}<span>${entries.length} / ${total}</span></h3>${entries.map((memory) => `<button class="ed-memory-entry${memory.id === selected.id ? ' ed-selected' : ''}" data-action="memory" data-id="${escape(memory.id)}" data-focus-key="memory-${escape(memory.id)}" aria-pressed="${memory.id === selected.id}">${icon('memory')}<span>${escape(memory.title)}</span>${icon('chevron')}</button>`).join('')}</div>`;
    }).join('')}</nav><article class="ed-memory-page" style="--chapter-accent:${escape(chapter.accent)}"><div class="ed-eyebrow">RECOVERED MEMORY · CHAPTER ${chapter.numeral}</div><h3 tabindex="-1" data-memory-title data-focus-key="memory-reader">${escape(selected.title)}</h3><span class="ed-memory-origin">${escape(chapter.title)}</span><div class="ed-memory-rule">${icon('spark')}</div><div class="ed-memory-prose">${selected.text.split(/\n\s*\n/).filter(Boolean).map((paragraph) => `<p>${escape(paragraph).replace(/\n/g, '<br>')}</p>`).join('')}</div><footer>${icon('book')} Preserved in your Chronicle<button class="ed-text-button" data-action="memory-chapter" data-id="${selected.chapter}" data-focus-key="memory-chapter">View chapter ${icon('arrow')}</button></footer></article></div>`;
  }

  private chapterJournal(): string {
    const progress = this.chronicleProgress;
    const current = progress.chapter;
    const chapter = CHAPTERS[this.selectedChapter]!;
    const seen = this.selectedChapter <= current;
    const currentComplete = progress.currentComplete;
    const completed = this.selectedChapter < current || (this.selectedChapter === current && currentComplete);
    const memories = MEMORIES.filter((memory) => memory.chapter === this.selectedChapter);
    const recovered = memories.filter((memory) => progress.memoryIds.includes(memory.id));
    return `<div class="ed-journal-layout"><nav class="ed-chapter-list" aria-label="Campaign chapters">${CHAPTERS.map((entry, index) => `<button class="ed-chapter-tab${index === this.selectedChapter ? ' ed-selected' : ''}${index > current ? ' ed-uncharted' : ''}" data-action="chapter" data-id="${index}" data-focus-key="chapter-${index}" aria-pressed="${index === this.selectedChapter}"><span class="ed-chapter-roman">${entry.numeral}</span><span><small>${index < current || (index === current && currentComplete) ? 'SEAL RECOVERED' : index === current ? 'CURRENT CHAPTER' : 'BEYOND THE VEIL'}</small><strong>${escape(entry.title)}</strong></span>${icon(index < current || (index === current && currentComplete) ? 'check' : index === current ? 'chevron' : 'lock')}</button>`).join('')}</nav><article class="ed-chapter-page" style="--chapter-accent:${escape(chapter.accent)}"><div class="ed-journal-emblem">${crest}<span>${chapter.numeral}</span></div><div class="ed-eyebrow">CHAPTER ${chapter.numeral} · ${completed ? 'REMEMBERED' : seen ? 'THE CURRENT DESCENT' : 'UNCHARTED'}</div><h3>${escape(chapter.title)}</h3><div class="ed-journal-subtitle">${escape(chapter.subtitle)}</div><p class="ed-chapter-description">${escape(chapter.description)}</p><blockquote>${escape(completed ? chapter.revelation : chapter.intro)}</blockquote><div class="ed-chapter-guardian">${icon(seen ? 'skull' : 'lock')}<div><small>GUARDIAN OF THE SEAL</small><strong>${seen ? escape(chapter.bossName) : 'A presence yet unknown'}</strong></div></div>${seen && memories.length ? `<div class="ed-chapter-discoveries">${icon('memory')}<span>${recovered.length} / ${memories.length} memories recovered</span>${recovered[0] ? `<button class="ed-text-button" data-action="read-memory" data-id="${escape(recovered[0].id)}" data-focus-key="read-chapter-memory">Read ${icon('arrow')}</button>` : ''}</div>` : ''}<p class="ed-footnote">${completed ? 'The recovered seal remembers what the city tried to forget.' : seen ? 'Bind the three ward-seals, confront the guardian, and find the descent gate.' : 'Continue the descent to uncover this chapter and its guardian.'}</p></article></div>`;
  }

  private settingsPanel(): string {
    const value = this.settingsValue;
    return `<div class="ed-settings-layout"><section class="ed-settings-options"><h3>Presentation & comfort</h3><label class="ed-setting-row" for="ed-volume"><span><strong>Master volume</strong><small>Ambience, music, and combat</small></span><span class="ed-volume-value" data-volume-value>${value.volume === 0 ? 'Muted' : `${Math.round(value.volume * 100)}%`}</span></label><input id="ed-volume" type="range" min="0" max="100" step="1" value="${Math.round(value.volume * 100)}" data-setting="volume" aria-label="Master volume"/>
      <label class="ed-setting-row" for="ed-quality"><span><strong>Rendering quality</strong><small>Balance atmosphere and frame rate</small></span><select id="ed-quality" data-setting="quality">${(['high', 'balanced', 'low'] as const).map((quality) => `<option value="${quality}" ${value.quality === quality ? 'selected' : ''}>${quality[0]!.toUpperCase()}${quality.slice(1)}</option>`).join('')}</select></label>
      ${this.rangeSetting('hudScale', 'ed-hud-scale', 'HUD size', 'Scale the combat instruments, map, and objectives', 85, 120, value.hudScale)}
      ${this.rangeSetting('cameraZoom', 'ed-camera-zoom', 'Camera zoom', 'Higher values bring the world closer', 85, 125, value.cameraZoom)}
      ${this.rangeSetting('cameraShake', 'ed-camera-shake', 'Camera shake', 'Impact movement; reduced motion always disables it', 0, 100, value.cameraShake)}
      <label class="ed-setting-row ed-toggle-row" for="ed-reduced-motion"><span><strong>Reduced motion</strong><small>Disable shake and reduce idle movement, grain, and UI animation</small></span><input id="ed-reduced-motion" type="checkbox" data-setting="reducedMotion" ${value.reducedMotion ? 'checked' : ''}/><span class="ed-toggle" aria-hidden="true"></span></label><p class="ed-footnote">Settings apply immediately. Audio begins after your first interaction.</p><div class="ed-settings-note">${icon('keyboard')}<p>Designed for a desktop keyboard and mouse.<br><span>Click the world to move, or use WASD.</span></p></div></section><section class="ed-controls-list"><h3>The Ashwarden’s field guide</h3>${this.controls()}<button class="ed-text-button ed-guide-link" data-action="guide">Your first descent ${icon('arrow')}</button></section></div>`;
  }

  private controls(): string {
    return [
      ['WASD / ↑↓←→', 'Move', 'Move relative to the camera'],
      ['LMB', 'Cleave / move', 'Attack a target or move to a location'],
      ['SHIFT + LMB', 'Stand and strike', 'Attack toward the cursor without moving'],
      ['RMB', 'Ember Lance', 'Aim with the cursor and release fire'],
      ['Q', 'Cinder Nova', 'Ignite the ground around you'],
      ['SPACE', 'Ashstep', 'Dodge toward movement or the cursor'],
      ['F', 'Restorative flask', 'Recover life from a limited supply'],
      ['E', 'Interact', 'Bind wards, recover memories, open caches, or enter the gate'],
      ['I / T / J', 'Equipment / talents / chronicle', 'Opening a panel pauses the descent'],
      ['↑↓ / HOME / END', 'Inspect your pack', 'Move between items while equipment is open'],
      ['ESC', 'Pause / back', 'Step back through menus; Close leaves the panel'],
    ].map(([key, title, description]) => `<div class="ed-control"><kbd>${key}</kbd><span><strong>${title}</strong><small>${description}</small></span></div>`).join('');
  }

  private guide(): string {
    return `<div class="ed-guide-intro"><span class="ed-guide-sigil">${icon('sigil')}</span><p tabindex="-1" data-focus-key="guide-intro">You are the Ashwarden. Follow the cathedral path, recover its fire, and descend through seven chapters.</p></div>
      <div class="ed-guide-layout"><section class="ed-guide-journey" aria-labelledby="ed-guide-route"><h3 id="ed-guide-route">Your first descent</h3><ol class="ed-guide-steps">
        <li><span>01</span><div><strong>Leave the Last Hearth</strong><p>Practice moving in the safe arrival. Approach the nearby lectern and press <kbd>E</kbd> to recover a memory, then follow the inlaid path toward the nave.</p></div></li>
        <li><span>02</span><div><strong>Kindle three ward-seals</strong><p>Diamonds on the map mark wards. Defeat their guardians, approach each ward, and press <kbd>E</kbd>. A bound ward becomes your checkpoint.</p></div></li>
        <li><span>03</span><div><strong>Face the keeper</strong><p>Three bound wards wake the chapter’s keeper. Leave marked danger, strike during recovery, then use <kbd>E</kbd> at the open descent gate.</p></div></li>
      </ol><div class="ed-guide-recovery">${icon('flask')}<div><strong>A way back to the fire</strong><p>Press <kbd>F</kbd> to heal. Equip a legendary flask in the relic slot to change this ability; its tooltip shows its effects. At a safe, bound ward, <kbd>E</kbd> refills flasks for ${FLASK_REFILL_COST} gold. Death retains progression and returns you to your checkpoint; encounters reset.</p></div></div><p class="ed-guide-optional">Memories and guarded caches are optional. The western Keeper’s Passage leads to Sister Ilyra’s reliquary.</p></section>
      <section class="ed-controls-list ed-guide-controls" aria-labelledby="ed-guide-controls"><h3 id="ed-guide-controls">Controls</h3>${this.controls()}</section></div>
      <div class="ed-guide-footer"><div><strong>Opening field notes</strong><p>Contextual hints in Chapter I. You can bring them back here after dismissing them.</p></div><button class="ed-button" data-action="toggle-guide" data-focus-key="toggle-guide" aria-pressed="${!this.hintsDismissed}">${this.hintsDismissed ? 'Show field notes' : 'Hide field notes'} ${icon(this.hintsDismissed ? 'eye' : 'close')}</button></div>
      <p class="ed-guide-support">Play in a desktop browser with WebGL2, a keyboard, and a mouse. Touch and controller controls are not available. Progress stays in this browser; use <strong>Save & return to title</strong> before leaving a descent.</p>`;
  }

  private savesPanel(): string {
    const canExport = this.hasSave || (this.state !== null && this.state.phase !== 'menu');
    const pending = this.pendingImport;
    return `<p class="ed-save-intro">${this.sessionOnlyCheckpoint ? '<strong>Browser storage is unavailable. This checkpoint is kept for this session only. Download a save before reloading or closing this tab.</strong>' : 'Your descent is kept in this browser.'} A save file lets you bring it to another browser or to the online game. There is no account or cloud synchronization.</p>
      <div class="ed-save-options"><section class="ed-save-option"><div class="ed-save-option-heading">${icon('ash')}<h3>Keep a copy</h3></div><p>Download your equipment, collected memories, and checkpoint before moving to another browser or replacing a descent.</p><button class="ed-button" data-action="export-save" data-focus-key="export-save" ${canExport ? '' : 'disabled'}>Download save ${icon('arrow')}</button>${canExport ? '' : '<small>Begin a descent or import a save first.</small>'}${this.actions.hasLegacyBackup() ? '<p>Your original pre-expansion checkpoint was preserved. Download it before returning to an earlier game build.</p><button class="ed-button" data-action="export-legacy-backup" data-focus-key="export-legacy-backup">Download original checkpoint</button>' : ''}</section>
      <section class="ed-save-option"><div class="ed-save-option-heading">${icon('home')}<h3>Bring a descent here</h3></div><p id="ed-save-file-help">Choose a checkpoint JSON file. You can review its progress before replacing anything.</p><label class="ed-save-file-label" for="ed-save-file">Choose save file</label><input id="ed-save-file" type="file" accept=".json,application/json" data-save-import data-focus-key="save-file" aria-describedby="ed-save-file-help"/></section></div>
      ${this.importLoading ? '<p class="ed-save-feedback" role="status">Reading checkpoint…</p>' : ''}
      ${this.saveFeedback ? `<p class="ed-save-feedback ${this.saveFeedback.ok ? 'ed-save-success' : 'ed-save-error'}" role="status">${icon(this.saveFeedback.ok ? 'check' : 'shield')}<span>${escape(this.saveFeedback.message)}</span></p>` : ''}
      ${pending ? `<section class="ed-save-preview" aria-labelledby="ed-save-preview-title"><div class="ed-save-preview-heading"><div><span class="ed-eyebrow">CHECKPOINT READY TO IMPORT</span><h3 id="ed-save-preview-title">${escape(pending.chapterName)}</h3><p>${escape(this.importFilename)}</p></div>${icon('sigil')}</div><dl><div><dt>Level</dt><dd>${pending.level}</dd></div><div><dt>Memories</dt><dd>${pending.memories}</dd></div><div><dt>Journey</dt><dd>${pending.completed ? 'Campaign complete' : 'In progress'}</dd></div></dl><p class="ed-save-replace">${canExport ? 'This replaces the descent saved in this browser. Download a copy above if you want to keep it.' : 'This checkpoint will become your descent in this browser.'}</p><div class="ed-save-confirm"><button class="ed-button" data-action="cancel-import" data-focus-key="cancel-import">Cancel</button><button class="ed-button ed-primary" data-action="confirm-import" data-focus-key="confirm-import">${canExport ? 'Replace & continue' : 'Import & continue'} ${icon('arrow')}</button></div></section>` : ''}
      <p class="ed-save-note">Continuing restores the last bound ward, or the chapter arrival. Equipment and discoveries are kept; encounters restart from that checkpoint. Clearing this site’s data removes its local save, so keep a downloaded copy.</p>`;
  }

  private clearSaveImport(): void {
    this.importRequest++;
    this.pendingImport = null;
    this.importFilename = '';
    this.importLoading = false;
    this.saveFeedback = null;
  }

  private async inspectSave(file: File | undefined): Promise<void> {
    if (!file || this.panel !== 'saves') return;
    this.clearSaveImport();
    const request = this.importRequest;
    this.importFilename = file.name;
    this.importLoading = true;
    this.renderPanel(false);
    let result: CheckpointInspection;
    try { result = await this.actions.inspectSave(file); }
    catch { result = { ok: false, message: 'This file could not be read. Choose a checkpoint JSON file and try again.' }; }
    if (request !== this.importRequest || this.panel !== 'saves') return;
    this.importLoading = false;
    if (result.ok) this.pendingImport = result.checkpoint;
    else this.saveFeedback = result;
    this.renderPanel(false);
    if (result.ok) this.node('dialog').querySelector<HTMLElement>('[data-action="cancel-import"]')?.focus();
  }

  private rangeSetting(setting: 'hudScale' | 'cameraZoom' | 'cameraShake', id: string, title: string, description: string, min: number, max: number, value: number): string {
    const display = setting === 'cameraShake' && value === 0 ? 'Off' : `${Math.round(value * 100)}%`;
    return `<div class="ed-setting-range"><label class="ed-setting-row" for="${id}"><span><strong>${title}</strong><small>${description}</small></span><output for="${id}" data-setting-value="${setting}">${display}</output></label><input id="${id}" type="range" min="${min}" max="${max}" step="5" value="${Math.round(value * 100)}" data-setting="${setting}" aria-label="${title}" aria-valuetext="${display}"/></div>`;
  }

  private renderOutcome(): void {
    const state = this.state;
    if (!state) return;
    const layer = this.node('outcome');
    const shown = ['dead', 'chapter-complete', 'victory'].includes(state.phase);
    layer.hidden = !shown;
    if (!shown) return;
    const chapter = CHAPTERS[state.chapter]!;
    const victory = state.phase === 'victory';
    const death = state.phase === 'dead';
    layer.innerHTML = `<div class="ed-outcome-panel" role="dialog" aria-modal="true" aria-labelledby="ed-outcome-title"><div class="ed-outcome-crest">${death ? icon('skull') : crest}</div><div class="ed-eyebrow">${death ? 'THE FIRE FALTERS' : victory ? 'SEVEN SEALS · ONE LAST DAWN' : `CHAPTER ${chapter.numeral} COMPLETE`}</div><h2 id="ed-outcome-title">${death ? 'Ash returns to ash.' : victory ? 'The crown is hollow.' : 'A seal remembered.'}</h2><p>${death ? 'The cathedral has not finished with you.<br>Rise at your last checkpoint and carry the fire onward.' : victory ? 'The Choir falls silent. Beneath a city that has forgotten morning,<br>the last furnace goes dark. At last, something can begin.' : escape(chapter.revelation)}</p><div class="ed-outcome-stats"><span><strong>${state.player.level}</strong>LEVEL</span><span><strong>${state.stats.kills}</strong>FOES VANQUISHED</span><span><strong>${clock(state.stats.elapsed)}</strong>TIME IN THE DEEP</span></div><button class="ed-button ed-primary" data-action="${death ? 'retry' : victory ? 'quit' : 'advance'}">${death ? 'Rekindle at the checkpoint' : victory ? 'Return to the surface' : `Descend to chapter ${CHAPTERS[state.chapter + 1]!.numeral}`} ${icon('arrow')}</button>${!death ? `<button class="ed-text-button" data-action="journal">Read the chronicle ${icon('book')}</button>` : '<button class="ed-text-button" data-action="quit">Save & return to title</button>'}<span class="ed-footnote">${death ? 'Your character progression is retained. Encounters begin anew.' : victory ? 'The Hollow King has fallen. The descent is complete.' : 'The next chapter awaits. Continue when you are ready.'}</span></div>`;
    requestAnimationFrame(() => layer.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }));
  }

  private updateInteraction(): void {
    const state = this.state;
    if (!state || state.phase !== 'playing' || this.panel) {
      this.node('interaction').hidden = true;
      return;
    }
    const prompt = getInteraction(state);
    this.node('interaction').hidden = !prompt;
    this.node('interaction').classList.toggle('ed-interaction-blocked', Boolean(prompt && !prompt.canUse));
    this.text('interaction-text', prompt?.action ?? '');
    this.text('interaction-detail', prompt ? (prompt.reason ?? `${prompt.name}${prompt.cost ? ` · ${prompt.cost} gold` : ''}`) : '');
  }

  private drawMap(): void {
    const state = this.state;
    if (!state) return;
    const canvas = this.node('map') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (this.mapChapter !== state.chapter) {
      this.revealedRooms.clear();
      this.mapChapter = state.chapter;
    }
    const size = 260;
    const { bounds, rooms, shrines, exit } = state.world;
    const visited = new Set(state.discovery.visitedRegionIds);
    const scale = Math.min((size - 36) / (bounds.maxX - bounds.minX), (size - 36) / (bounds.maxZ - bounds.minZ));
    const centerX = (bounds.maxX + bounds.minX) / 2;
    const centerZ = (bounds.maxZ + bounds.minZ) / 2;
    const x = (position: number) => size / 2 + (position - centerX) * scale;
    const z = (position: number) => size / 2 + (position - centerZ) * scale;
    ctx.clearRect(0, 0, size, size);
    for (const room of rooms) {
      if ((room.regionId && visited.has(room.regionId)) || (Math.abs(state.player.x - room.x) < room.w / 2 + 2 && Math.abs(state.player.z - room.z) < room.d / 2 + 2)) this.revealedRooms.add(String(room.id));
      const revealed = this.revealedRooms.has(String(room.id));
      ctx.fillStyle = revealed ? 'rgba(133,128,112,.16)' : 'rgba(133,128,112,.035)';
      ctx.strokeStyle = revealed ? 'rgba(214,201,165,.62)' : 'rgba(194,181,146,.24)';
      ctx.lineWidth = 0.8;
      ctx.fillRect(x(room.x - room.w / 2), z(room.z - room.d / 2), room.w * scale, room.d * scale);
      ctx.strokeRect(x(room.x - room.w / 2), z(room.z - room.d / 2), room.w * scale, room.d * scale);
    }
    for (const shrine of shrines) {
      ctx.save();
      ctx.translate(x(shrine.x), z(shrine.z));
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = shrine.activated ? '#d8bd75' : '#8b7c5c';
      ctx.strokeStyle = '#e0c88c';
      ctx.fillRect(-2.5, -2.5, 5, 5);
      if (shrine.activated) ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();
    }
    for (const entry of state.world.interactables) {
      const nearby = Math.hypot(entry.x - state.player.x, entry.z - state.player.z) <= 12;
      const known = entry.used || nearby || rooms.some((room) => this.revealedRooms.has(room.id) && Math.abs(entry.x - room.x) <= room.w / 2 && Math.abs(entry.z - room.z) <= room.d / 2);
      if (!known) continue;
      ctx.save();
      ctx.translate(x(entry.x), z(entry.z));
      ctx.globalAlpha = entry.used ? 0.4 : 1;
      ctx.strokeStyle = entry.kind === 'cache' ? '#d0ac72' : '#b9ced2';
      ctx.lineWidth = 1.2;
      if (entry.kind === 'cache') {
        ctx.strokeRect(-3.5, -2.5, 7, 5);
        ctx.beginPath(); ctx.moveTo(-3.5, -0.5); ctx.lineTo(3.5, -0.5); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(-2.5, -3.5); ctx.lineTo(2.5, -3.5); ctx.lineTo(2.5, 3.5); ctx.lineTo(-2.5, 3.5); ctx.closePath(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-1, -1); ctx.lineTo(1, -1); ctx.moveTo(-1, 1); ctx.lineTo(1, 1); ctx.stroke();
      }
      ctx.restore();
    }
    for (const enemy of state.enemies) {
      if (enemy.hp <= 0 || Math.hypot(enemy.x - state.player.x, enemy.z - state.player.z) > 15) continue;
      ctx.beginPath();
      ctx.arc(x(enemy.x), z(enemy.z), enemy.boss ? 3 : 1.5, 0, Math.PI * 2);
      ctx.fillStyle = enemy.boss ? '#e19b6e' : '#b77b6f';
      ctx.fill();
    }
    if (exit.active) {
      ctx.beginPath();
      ctx.arc(x(exit.x), z(exit.z), 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = '#e6d6aa';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(x(state.player.x), z(state.player.z));
    ctx.beginPath();
    ctx.arc(0, 0, 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(225,209,169,.13)';
    ctx.fill();
    ctx.rotate(Math.PI - state.player.angle);
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(3.3, 3.4);
    ctx.lineTo(0, 1.6);
    ctx.lineTo(-3.3, 3.4);
    ctx.closePath();
    ctx.fillStyle = '#f4e6be';
    ctx.fill();
    ctx.restore();
    const region = state.world.regions.find((entry) => entry.id === state.discovery.currentRegionId);
    canvas.setAttribute('aria-label', `Map of ${region?.name ?? CHAPTERS[state.chapter]!.title}. ${state.objective.seals} of ${state.objective.totalSeals} wards bound. Diamonds are wards, boxes are caches, and parchment marks are memories. Your facing direction is shown by the arrow.`);
  }

  private onClick(event: MouseEvent): void {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-action]');
    if (!button || button.disabled) return;
    event.stopPropagation();
    const id = button.dataset.id ?? '';
    switch (button.dataset.action) {
      case 'start': if (this.hasSave) this.openPanel('new-game'); else this.actions.start(); break;
      case 'confirm-start': this.closePanel(false); this.actions.start(); break;
      case 'continue': this.actions.continue(); break;
      case 'close': case 'resume': this.closePanel(); break;
      case 'back': this.backPanel(); break;
      case 'panel-nav':
        if (id === 'inventory' || id === 'talents' || id === 'journal') this.openPanel(id, 'replace');
        break;
      case 'inventory': case 'talents': case 'journal': case 'settings': case 'guide': case 'saves': case 'pause': this.togglePanel(button.dataset.action); break;
      case 'memories': this.journalView = 'memories'; this.openPanel('journal'); break;
      case 'retry': this.closePanel(false); this.actions.retry(); break;
      case 'advance': this.closePanel(false); this.actions.advance(); break;
      case 'quit': this.closePanel(false); this.actions.quit(); break;
      case 'select-item': this.selectedItem = id; this.pendingSalvage = null; this.renderPanel(false); break;
      case 'select-equipped': this.selectedItem = id; this.inventoryFilter = 'all'; this.inventoryRarity = 'all'; this.pendingSalvage = null; this.renderPanel(false); break;
      case 'filter': this.inventoryFilter = id; this.pendingSalvage = null; this.renderPanel(false); break;
      case 'reset-filters': this.inventoryFilter = 'all'; this.inventoryRarity = 'all'; this.pendingSalvage = null; this.renderPanel(false); break;
      case 'equip': this.pendingSalvage = null; this.actions.equip(id); this.renderPanel(false); break;
      case 'lock-item': this.pendingSalvage = null; this.actions.toggleItemLock(id); this.renderPanel(false); break;
      case 'reforge': this.pendingSalvage = null; this.actions.reforge(id); this.renderPanel(false); break;
      case 'salvage': this.salvageItem(id, false); break;
      case 'confirm-salvage': if (this.pendingSalvage === id) this.salvageItem(id, true); break;
      case 'cancel-salvage': this.pendingSalvage = null; this.renderPanel(false); break;
      case 'refill': this.actions.refillFlasks(); this.renderPanel(false); break;
      case 'talent': this.actions.spendTalent(id); this.renderPanel(false); break;
      case 'chapter': this.selectedChapter = Number(id); this.renderPanel(false); break;
      case 'journal-view': if (id === 'chapters' || id === 'memories') this.journalView = id; this.renderPanel(false); break;
      case 'read-memory': this.openMemory(id); break;
      case 'memory': this.selectedMemory = id; this.renderPanel(false); break;
      case 'memory-chapter': this.selectedChapter = Number(id); this.journalView = 'chapters'; this.renderPanel(false); break;
      case 'dismiss-hint': this.hintsDismissed = true; this.node('controls-hint').hidden = true; break;
      case 'toggle-guide': this.hintsDismissed = !this.hintsDismissed; this.updateFieldGuide(); this.renderPanel(false); break;
      case 'export-save': this.saveFeedback = this.actions.exportSave(); this.renderPanel(false); break;
      case 'export-legacy-backup': this.saveFeedback = this.actions.exportLegacyBackup(); this.renderPanel(false); break;
      case 'cancel-import': this.clearSaveImport(); this.saveFeedback = { ok: true, message: 'Import canceled. Your descent was not changed.' }; this.renderPanel(false); break;
      case 'confirm-import': {
        if (!this.pendingImport || this.importLoading) break;
        const result = this.actions.importSave(this.pendingImport.serialized);
        if (!result.ok) { this.saveFeedback = result; this.renderPanel(false); }
        break;
      }
    }
  }

  private salvageItem(id: string, confirmed: boolean): void {
    const player = this.state?.player;
    const item = player?.inventory.find((entry) => entry.id === id);
    if (!player || !item || item.locked || Object.values(player.equipment).some((entry) => entry?.id === id)) return;
    if (!confirmed && (item.rarity === 'rare' || item.rarity === 'legendary')) {
      this.pendingSalvage = id;
      this.renderPanel(false);
      this.node('dialog').querySelector<HTMLElement>('[data-action="cancel-salvage"]')?.focus();
      return;
    }
    this.pendingSalvage = null;
    this.actions.salvage(id);
    this.renderPanel(false);
  }

  private onSettingInput(event: Event): void {
    const input = event.target as HTMLInputElement | HTMLSelectElement;
    if (input.dataset.saveImport !== undefined) {
      if (event.type === 'change' && input instanceof HTMLInputElement) void this.inspectSave(input.files?.[0]);
      return;
    }
    if (input.dataset.inventory) {
      if (input.dataset.inventory === 'rarity') this.inventoryRarity = input.value;
      if (input.dataset.inventory === 'sort') this.inventorySort = input.value as InventorySort;
      this.pendingSalvage = null;
      this.renderPanel(false);
      return;
    }
    if (!input.dataset.setting) return;
    const previous = JSON.stringify(this.settingsValue);
    switch (input.dataset.setting) {
      case 'volume': this.settingsValue.volume = Number(input.value) / 100; break;
      case 'quality': this.settingsValue.quality = input.value as Settings['quality']; break;
      case 'reducedMotion': this.settingsValue.reducedMotion = (input as HTMLInputElement).checked; break;
      case 'hudScale': this.settingsValue.hudScale = Math.max(0.85, Math.min(1.2, Number(input.value) / 100)); break;
      case 'cameraShake': this.settingsValue.cameraShake = Math.max(0, Math.min(1, Number(input.value) / 100)); break;
      case 'cameraZoom': this.settingsValue.cameraZoom = Math.max(0.85, Math.min(1.25, Number(input.value) / 100)); break;
    }
    if (JSON.stringify(this.settingsValue) === previous) return;
    this.applyPresentationSettings();
    const volume = this.root.querySelector<HTMLElement>('[data-volume-value]');
    if (volume) volume.textContent = this.settingsValue.volume === 0 ? 'Muted' : `${Math.round(this.settingsValue.volume * 100)}%`;
    for (const setting of ['hudScale', 'cameraZoom', 'cameraShake'] as const) {
      const output = this.root.querySelector<HTMLOutputElement>(`[data-setting-value="${setting}"]`);
      const value = this.settingsValue[setting];
      const text = setting === 'cameraShake' && value === 0 ? 'Off' : `${Math.round(value * 100)}%`;
      if (output) output.textContent = text;
      this.root.querySelector<HTMLInputElement>(`[data-setting="${setting}"]`)?.setAttribute('aria-valuetext', text);
    }
    this.actions.settings(this.currentSettings);
  }

  private trapFocus(event: KeyboardEvent): void {
    if (this.navigateInventory(event)) return;
    if (event.key !== 'Tab') return;
    const holder = this.panel ? this.node('dialog') : !this.node('outcome').hidden ? this.node('outcome') : null;
    if (!holder) return;
    const focusable = this.focusableWithin(holder);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || !holder.contains(document.activeElement))) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !holder.contains(document.activeElement))) {
      event.preventDefault(); first.focus();
    }
  }

  private navigateInventory(event: KeyboardEvent): boolean {
    if (this.panel !== 'inventory' || event.altKey || event.ctrlKey || event.metaKey
      || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return false;
    const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('.ed-item-card') : null;
    if (!target) return false;
    const cards = [...this.node('dialog').querySelectorAll<HTMLElement>('.ed-inventory-grid .ed-item-card')];
    const current = cards.indexOf(target);
    if (current < 0) return false;
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = cards.length - 1;
    else if (event.key === 'ArrowLeft') next = Math.max(0, current - 1);
    else if (event.key === 'ArrowRight') next = Math.min(cards.length - 1, current + 1);
    else {
      // Follow the actual responsive grid, including a partly filled final row.
      const rect = target.getBoundingClientRect();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const rows = cards.map((card, index) => ({ rect: card.getBoundingClientRect(), index }))
        .filter(entry => (entry.rect.top - rect.top) * direction > 1)
        .sort((a, b) => (a.rect.top - b.rect.top) * direction || Math.abs(a.rect.left - rect.left) - Math.abs(b.rect.left - rect.left));
      if (rows.length) next = rows[0]!.index;
    }
    event.preventDefault();
    event.stopPropagation();
    if (next === current) return true;
    this.selectedItem = cards[next]!.dataset.id ?? null;
    this.pendingSalvage = null;
    this.renderPanel(false);
    const selected = this.node('dialog').querySelector<HTMLElement>('.ed-item-card.ed-selected');
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }

  private syncInputIsolation(): void {
    const modalOpen = this.panel !== null;
    const outcomeOpen = ['dead', 'chapter-complete', 'victory'].includes(this.state?.phase ?? '');
    this.node('menu').inert = modalOpen;
    this.node('hud').inert = modalOpen || outcomeOpen;
    this.node('outcome').inert = modalOpen;
    this.node('toasts').inert = modalOpen || outcomeOpen;
  }

  private shell(): string {
    return `<div class="ed-vignette"></div><div class="ed-hurt" data-node="hurt"></div>
      <section class="ed-menu" data-node="menu" aria-label="Main menu">
        <header class="ed-menu-header"><div class="ed-studio-mark">${hollowCrownGlyph}<span>ENDLESS DUNGEON<small>An Ashwarden chronicle</small></span></div><span class="ed-build-label">Single player <i>·</i> Keyboard & mouse</span></header>
        <div class="ed-menu-content"><div class="ed-menu-eyebrow"><span></span>Vesper has forgotten the morning.</div>
          <h1><span class="ed-title-the">The</span> <span>Hollow</span> <span>Crown</span></h1>
          <p class="ed-menu-description">Seven seals hold a buried kingdom together.<br>Carry its last fire into the dark.</p>
          <div class="ed-menu-actions">
            <button class="ed-button ed-primary ed-continue" data-action="continue" data-node="continue" aria-label="Continue your descent" hidden><span><strong>Continue your descent</strong><small data-node="continue-detail">Return to your last checkpoint</small></span>${icon('arrow')}</button>
            <button class="ed-button ed-primary ed-begin" data-action="start"><span data-node="new-game-label">Begin the descent</span>${icon('arrow')}</button>
            <div class="ed-menu-secondary"><button class="ed-text-button" data-action="guide">How to play</button><button class="ed-text-button" data-action="settings">Settings</button><button class="ed-text-button" data-action="saves">Save files</button><button class="ed-text-button" data-action="journal">Chronicle</button></div>
          </div>
        </div>
        <div class="ed-menu-engraving" aria-hidden="true">${hollowCrownSeal}</div>
        <aside class="ed-menu-location"><div class="ed-menu-location-heading"><span class="ed-menu-location-number" data-node="menu-location-current">I</span><div><span data-node="menu-location-eyebrow">THE FIRST THRESHOLD</span><strong data-node="menu-location-name">The Ashen Threshold</strong><p data-node="menu-checkpoint-detail">Begin at the Last Hearth</p></div></div><div class="ed-menu-seals" data-node="menu-seals" aria-label="The seven chapters">${CHAPTERS.map((entry, index) => `<span data-seal="${index}" title="Chapter ${entry.numeral}: ${escape(entry.title)}">${entry.numeral}</span>`).join('')}</div></aside>
        <footer class="ed-menu-footer"><span>SEVEN SEALS. ONE LAST FIRE.</span><span>Keep a copy of your descent in Save files.</span></footer>
      </section>
      <section class="ed-hud" data-node="hud" aria-label="Game interface" hidden><div class="ed-hud-left"><div class="ed-character-badge">${icon('sigil')}<div><span>ASHWARDEN</span><strong>LEVEL <b data-node="level">01</b></strong></div><div class="ed-hud-tools"><button class="ed-icon-button" data-action="inventory" aria-label="Equipment (I)" title="Equipment · I">${icon('bag')}<span class="ed-tool-name">Equipment</span><kbd>I</kbd></button><button class="ed-icon-button" data-action="talents" aria-label="Talents (T)" title="Talents · T">${icon('sigil')}<span class="ed-tool-name">Talents</span><kbd>T</kbd><span class="ed-button-badge" data-node="talent-count" hidden></span></button><button class="ed-icon-button" data-action="journal" aria-label="Chronicle (J)" title="Chronicle · J">${icon('book')}<span class="ed-tool-name">Chronicle</span><kbd>J</kbd></button></div></div><div class="ed-location-heading"><span data-node="chapter-number">CHAPTER I</span><h2 data-node="chapter-name">The Ashen Threshold</h2><p data-node="chapter-subtitle"></p></div><div class="ed-objective" data-node="objective"><div class="ed-objective-mark" data-node="objective-icon">${icon('sigil')}</div><div><strong data-node="objective-title">Kindle the three ward-seals</strong><p data-node="objective-copy">Clear their guardians. Bind each seal with E.</p><span class="ed-objective-progress" data-node="objective-seals"><i></i><span data-node="seals">0 / 3</span> WARD-SEALS BOUND</span></div></div><div class="ed-exploration-progress"><div data-node="optional-objective">${icon('cache')}<span><small>OPTIONAL</small><strong data-node="optional-progress"></strong></span></div><button data-action="memories" aria-label="Open recovered memories">${icon('memory')}<span data-node="memory-progress"></span>${icon('chevron')}</button></div></div><div class="ed-hud-right"><div class="ed-map-frame"><span class="ed-map-north">N</span><canvas class="ed-map" data-node="map" width="260" height="260" aria-label="Map showing rooms, ward-seals, nearby enemies, and your position"></canvas><span class="ed-map-caption">${icon('compass')}<span data-node="map-location">The descent</span></span><div class="ed-map-legend"><span>${icon('sigil')} Ward</span><span>${icon('cache')} Cache</span><span>${icon('memory')} Memory</span></div></div><button class="ed-pause-button" data-action="pause" aria-label="Pause (Escape)">${icon('pause')}<kbd>ESC</kbd></button></div><div class="ed-boss" data-node="boss" hidden><span data-node="boss-title"></span><h3 data-node="boss-name"></h3><div class="ed-boss-hp" data-node="boss-hp" role="meter"><i data-node="boss-fill"></i></div><b>${icon('spark')}</b></div><div class="ed-elite" data-node="elite" hidden><span data-node="elite-title">ELITE THREAT</span><h3 data-node="elite-name"></h3><div data-node="elite-hp" class="ed-elite-hp" role="meter" aria-valuemin="0" aria-valuemax="100"><i data-node="elite-fill"></i></div></div><div class="ed-area-arrival" data-node="arrival" role="status" aria-live="polite" aria-atomic="true" hidden><span data-node="arrival-chapter"></span><h2 data-node="arrival-title"></h2><div class="ed-arrival-rule">${icon('spark')}</div><p data-node="arrival-subtitle"></p></div><div class="ed-context-prompt" data-node="interaction" hidden><kbd>E</kbd><div><strong data-node="interaction-text"></strong><small data-node="interaction-detail"></small></div></div><aside class="ed-controls-hint" data-node="controls-hint" aria-label="Contextual field guide"><button data-action="dismiss-hint" aria-label="Dismiss field guide">${icon('close')}</button><span class="ed-hint-eyebrow">${icon('compass')} FIELD NOTES</span><strong data-node="hint-title"></strong><p data-node="hint-copy"></p></aside><div class="ed-action-bar"><div class="ed-orb ed-health" data-node="hp-orb" role="meter"><div class="ed-orb-frame"><div class="ed-orb-bowl"><div class="ed-orb-liquid" data-node="hp-fill"></div></div><div class="ed-orb-shine"></div><div class="ed-orb-values"><strong data-node="hp">100</strong><span data-node="hp-max">/ 100</span></div></div><span class="ed-orb-label">VITALITY</span></div><div class="ed-skills-wrap"><div class="ed-skill-row">${SKILLS.map((skill) => `<div class="ed-skill-slot" data-skill="${skill.id}" tabindex="0" role="img" aria-label="${escape(skill.name)}. ${escape(skill.key)}. ${escape(skill.description)}" title="${escape(skill.name)} · ${escape(skill.key)}\n${escape(skill.description)}${skill.cost ? `\n${skill.cost} ember` : ''}"><div class="ed-skill-cooldown"></div><div class="ed-skill-icon">${icon(skillIcons[skill.id]!)}</div><span class="ed-skill-seconds"></span><span class="ed-skill-name">${({ attack: 'Cleave', lance: 'Lance', nova: 'Nova', dodge: 'Ashstep', potion: 'Flask' })[skill.id]}</span><kbd>${escape(skill.key)}</kbd>${skill.id === 'potion' ? '<span class="ed-flask-count" data-node="flasks">3</span>' : ''}<span class="ed-skill-tooltip"><strong>${escape(skill.name)}</strong><span>${escape(skill.description)}</span><small data-skill-details>${skill.cost ? `${skill.cost} EMBER · ` : ''}${skill.cooldown}s COOLDOWN</small><small data-skill-status>Ready</small>${skill.id === 'potion' ? '<small class="ed-flask-preview" data-node="flask-preview" hidden></small>' : ''}</span></div>`).join('')}</div><div class="ed-xp-track" data-node="xp-track" role="meter" aria-label="Experience"><span data-node="xp-fill"></span></div><span class="ed-skill-bar-caption">${icon('keyboard')} Abilities · aim in the world</span><span class="ed-flask-ward" data-node="flask-ward" hidden></span><span class="ed-flask-result" data-node="flask-result" role="status" aria-live="polite" hidden></span></div><div class="ed-orb ed-mana" data-node="mana-orb" role="meter"><div class="ed-orb-frame"><div class="ed-orb-bowl"><div class="ed-orb-liquid" data-node="mana-fill"></div></div><div class="ed-orb-shine"></div><div class="ed-orb-values"><strong data-node="mana">100</strong><span data-node="mana-max">/ 100</span></div></div><span class="ed-orb-label">EMBER</span></div></div></section>
      <div class="ed-world-numbers" data-node="numbers" aria-hidden="true"></div><div class="ed-toasts" data-node="toasts" role="status" aria-live="polite" aria-atomic="false"></div><div class="ed-outcome" data-node="outcome" hidden></div><div class="ed-dialog-layer" data-node="dialog-layer" hidden><section class="ed-dialog" data-node="dialog" role="dialog" aria-modal="true" aria-labelledby="ed-dialog-title"></section></div>`;
  }
}
