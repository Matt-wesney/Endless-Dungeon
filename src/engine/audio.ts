import { getLegendaryPotion } from '../game/legendary-potions';
import type { GameEvent, GameState } from '../game/types';
import { chapterSound, encounterPressure } from './audio-score';

type SoundSource = OscillatorNode | AudioBufferSourceNode;

interface Voice {
  source: SoundSource;
  nodes: AudioNode[];
}

interface SoundShape {
  duration: number;
  gain: number;
  frequency: number;
  endFrequency?: number;
  delay?: number;
  attack?: number;
  pan?: number;
  priority?: number;
  bus?: 'effects' | 'ambience';
}

const PAD_LEVELS = [0.028, 0.012, 0.006, 0.0035, 0] as const;
const PAD_PAN = [0, -0.24, 0.2, -0.16, 0.1] as const;

/**
 * Original, restrained Web Audio synthesis. Audio is presentation-only: it never
 * advances game state, owns a timer, or assumes autoplay permission was granted.
 */
export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private effects: GainNode | null = null;
  private ambience: GainNode | null = null;
  private airFilter: BiquadFilterNode | null = null;
  private airGain: GainNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly ambientSources: SoundSource[] = [];
  private readonly ambientNodes: AudioNode[] = [];
  private readonly drones: OscillatorNode[] = [];
  private readonly droneGains: GainNode[] = [];
  private readonly voices = new Set<Voice>();
  private readonly lastEvent = new Map<string, number>();
  private volume = 0.55;
  private active = false;
  private disposed = false;
  private unlockPending: Promise<void> | null = null;
  private lastPosition: { x: number; z: number } | null = null;
  private stepDistance = 0;
  private stepCooldown = 0;
  private lastChapter = -1;
  private scoreTime = 0;
  private scoreUpdate = 0;
  private phraseCooldown = 7;
  private phraseIndex = 0;
  private pulseCooldown = 1.5;
  private pressure = 0;
  private stepSide = 1;
  private graphReady = false;
  private listenerX = 0;
  private listenerZ = 0;

  /** Call from a user gesture. Unsupported, denied, and suspended audio are safe. */
  async unlock(): Promise<void> {
    if (this.disposed) return;
    if (this.unlockPending) return this.unlockPending;
    this.unlockPending = this.initialize();
    try {
      await this.unlockPending;
    } finally {
      this.unlockPending = null;
    }
  }

  private async initialize(): Promise<void> {
    try {
      if (!this.context) {
        if (typeof window === 'undefined') return;
        const audioWindow = window as Window & {
          webkitAudioContext?: typeof AudioContext;
        };
        const Constructor = window.AudioContext ?? audioWindow.webkitAudioContext;
        if (!Constructor) return;
        const context = new Constructor({ latencyHint: 'interactive' });
        this.context = context;
        this.buildGraph(context);
      }
      if (this.context.state === 'suspended') await this.context.resume();
      if (!this.disposed && this.context.state === 'running') {
        this.applyVolume();
        this.applyAmbience();
      }
    } catch {
      // Playback permission and device availability are not game-fatal errors.
      // A later gesture may retry resuming a suspended context.
      if (!this.graphReady) this.releaseGraph();
    }
  }

  setVolume(value0to1: number): void {
    if (!Number.isFinite(value0to1)) return;
    this.volume = Math.max(0, Math.min(1, value0to1));
    this.applyVolume();
  }

  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    this.stepDistance = 0;
    // A resumed tab/menu starts a fresh phrase, never a backlog of missed beats.
    this.phraseCooldown = Math.max(this.phraseCooldown, 4);
    this.pulseCooldown = 0.8;
    this.applyAmbience();
  }

  private applyVolume(): void {
    if (!this.context || !this.master || this.context.state === 'closed') return;
    const now = this.context.currentTime;
    const gain = this.master.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    // A finite ramp reaches exactly zero: mute is not a merely quiet floor.
    gain.linearRampToValueAtTime(this.volume, now + 0.025);
  }

  private applyAmbience(): void {
    if (!this.context || !this.ambience || this.context.state === 'closed') return;
    const now = this.context.currentTime;
    this.ambience.gain.cancelScheduledValues(now);
    this.ambience.gain.setTargetAtTime(this.active ? 0.7 : 0.22, now, 0.35);
  }

  private buildGraph(context: AudioContext): void {
    this.master = context.createGain();
    this.master.gain.value = 0;
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 10;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.22;
    this.effects = context.createGain();
    this.effects.gain.value = 0.8;
    this.ambience = context.createGain();
    this.ambience.gain.value = this.active ? 0.7 : 0.22;
    this.effects.connect(limiter);
    this.ambience.connect(limiter);
    limiter.connect(this.master);
    this.master.connect(context.destination);
    this.ambientNodes.push(this.master, limiter, this.effects, this.ambience);

    // A single short, original impulse adds room to all cues. Two quiet sends
    // retain the direct attack transients and cap the cost independently of voices.
    const room = context.createConvolver();
    const response = context.createBuffer(2, Math.floor(context.sampleRate * 1.25), context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = response.getChannelData(channel);
      for (let i = 0; i < data.length; i++) {
        const t = i / context.sampleRate;
        data[i] = (Math.random() * 2 - 1) * Math.exp(-t * 6.2) * Math.min(1, t / 0.018);
      }
    }
    room.buffer = response;
    const effectSend = context.createGain(); effectSend.gain.value = 0.065;
    const ambientSend = context.createGain(); ambientSend.gain.value = 0.16;
    const roomHigh = context.createBiquadFilter(); roomHigh.type = 'highpass'; roomHigh.frequency.value = 230;
    const roomLow = context.createBiquadFilter(); roomLow.type = 'lowpass'; roomLow.frequency.value = 2600;
    this.effects.connect(effectSend).connect(room);
    this.ambience.connect(ambientSend).connect(room);
    room.connect(roomHigh).connect(roomLow).connect(limiter);
    this.ambientNodes.push(room, effectSend, ambientSend, roomHigh, roomLow);

    // One shared noise buffer serves every short sound. No fetches or assets.
    this.noiseBuffer = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
    const samples = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    // Exactly six persistent sources: one air bed and five soft pad partials.
    // All note/percussion embellishments share the bounded one-shot voice pool.
    const air = context.createBufferSource();
    air.buffer = this.noiseBuffer;
    air.loop = true;
    const highPass = context.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 90;
    this.airFilter = context.createBiquadFilter();
    this.airFilter.type = 'lowpass';
    this.airFilter.frequency.value = 480;
    this.airFilter.Q.value = 0.4;
    this.airGain = context.createGain();
    this.airGain.gain.value = 0.065;
    air.connect(highPass).connect(this.airFilter).connect(this.airGain).connect(this.ambience);
    this.ambientSources.push(air);
    this.ambientNodes.push(highPass, this.airFilter, this.airGain);
    air.start();

    this.padFilter = context.createBiquadFilter();
    this.padFilter.type = 'lowpass'; this.padFilter.frequency.value = 320; this.padFilter.Q.value = 0.3;
    this.padFilter.connect(this.ambience); this.ambientNodes.push(this.padFilter);
    const sketch = chapterSound(0);
    for (const [index, interval] of sketch.intervals.entries()) {
      const drone = context.createOscillator();
      drone.type = index === 2 ? 'triangle' : 'sine';
      drone.frequency.value = sketch.root * 2 ** (interval / 12);
      drone.detune.value = index === 1 ? -2 : index === 3 ? 2 : 0;
      const gain = context.createGain();
      gain.gain.value = PAD_LEVELS[index];
      const pan = context.createStereoPanner(); pan.pan.value = PAD_PAN[index];
      drone.connect(gain).connect(pan).connect(this.padFilter);
      this.drones.push(drone);
      this.droneGains.push(gain);
      this.ambientSources.push(drone);
      this.ambientNodes.push(gain, pan);
      drone.start();
    }
    this.graphReady = true;
  }

  private get ready(): boolean {
    return !this.disposed && this.volume > 0 && this.context?.state === 'running';
  }

  private allow(key: string, interval: number): boolean {
    if (!this.context) return false;
    const now = this.context.currentTime;
    const previous = this.lastEvent.get(key) ?? -Infinity;
    if (now - previous < interval) return false;
    this.lastEvent.set(key, now);
    return true;
  }

  private pan(event: GameEvent): number {
    if (event.x === undefined || event.z === undefined) return 0;
    // Camera-facing stereo, restrained enough to retain important distant cues.
    return Math.max(-0.65, Math.min(0.65,
      ((event.x - this.listenerX) - (event.z - this.listenerZ)) * 0.045));
  }

  play(event: GameEvent): void {
    if (!this.ready) return;
    const pan = this.pan(event);
    switch (event.type) {
      case 'cast':
        // Legendary flasks have their own chapter-toned relic cue; do not layer
        // the ordinary restorative chime over it.
        if (event.kind !== 'potion' || !event.color) this.cast(event.kind ?? 'attack', pan);
        break;
      case 'hit':
        if (!this.allow('hit', 0.045)) break;
        this.noise({ duration: 0.075, gain: 0.12, frequency: 1800, pan }, 'highpass');
        this.tone({ duration: 0.17, gain: 0.055, frequency: 760, endFrequency: 590, pan }, 'triangle');
        this.tone({ duration: 0.11, gain: 0.035, frequency: 1411, endFrequency: 1050, pan });
        if (event.critical) this.tone({ duration: 0.19, gain: 0.12, frequency: 115, endFrequency: 45, pan, priority: 1 });
        break;
      case 'kill':
        if (this.allow('kill', 0.1)) {
          this.noise({ duration: 0.19, gain: 0.075, frequency: 600, endFrequency: 180, pan }, 'lowpass');
        }
        break;
      case 'player-hit':
        if (!this.allow('player-hit', 0.12)) break;
        this.tone({ duration: 0.28, gain: 0.15, frequency: 95, endFrequency: 36, priority: 2 });
        this.noise({ duration: 0.17, gain: 0.13, frequency: 680, endFrequency: 250, priority: 2 }, 'bandpass');
        break;
      case 'pickup':
        if (!this.allow('pickup', 0.075)) break;
        if (event.kind === 'gold') {
          this.tone({ duration: 0.14, gain: 0.035, frequency: 1850, endFrequency: 1520, pan });
          this.noise({ duration: 0.035, gain: 0.035, frequency: 3600, pan }, 'highpass');
        } else {
          this.tone({ duration: 0.22, gain: 0.045, frequency: 659.25, pan });
          this.tone({ duration: 0.26, gain: 0.032, frequency: 987.77, delay: 0.055, pan });
        }
        break;
      case 'level-up':
        this.chime([329.63, 440, 659.25], 0.095, 0.65, 0.065);
        break;
      case 'seal':
        this.chime([220, 329.63, 440, 659.25], 0.13, 1.1, 0.06);
        this.noise({ duration: 0.9, gain: 0.075, frequency: 950, endFrequency: 270, attack: 0.12, pan, priority: 2 }, 'bandpass');
        break;
      case 'boss-awake':
        this.tone({ duration: 1.1, gain: 0.15, frequency: 49, endFrequency: 41.2, attack: 0.09, priority: 3 });
        this.tone({ duration: 0.9, gain: 0.065, frequency: 73.42, endFrequency: 61.74, attack: 0.1, priority: 3 });
        this.noise({ duration: 1.1, gain: 0.12, frequency: 370, endFrequency: 150, attack: 0.12, priority: 3 }, 'bandpass');
        break;
      case 'boss-kill':
        this.chime([164.81, 220, 329.63, 440], 0.16, 1.4, 0.075);
        this.noise({ duration: 1.2, gain: 0.11, frequency: 1000, endFrequency: 140, attack: 0.08, priority: 3 }, 'lowpass');
        break;
      case 'chapter':
        this.chime([220, 329.63, 493.88], 0.18, 1.3, 0.06);
        this.lastPosition = null;
        this.stepDistance = 0;
        this.phraseIndex = 0;
        this.phraseCooldown = 8;
        this.pressure = 0;
        break;
      case 'region': {
        if (!this.allow('region', 10)) break;
        const root = chapterSound(this.lastChapter).root;
        this.tone({ duration: 1.7, gain: 0.022, frequency: root * 3, attack: 0.18, priority: 1, bus: 'ambience' });
        this.tone({ duration: 1.9, gain: 0.013, frequency: root * 4, delay: 0.22, attack: 0.2, priority: 1, bus: 'ambience' });
        this.phraseCooldown = Math.max(this.phraseCooldown, 6);
        break;
      }
      case 'memory': {
        if (!this.allow('memory', 0.5)) break;
        const root = chapterSound(this.lastChapter).root;
        this.chime([root * 4, root * 6, root * 8], 0.24, 1.55, 0.032);
        this.noise({ duration: 0.8, gain: 0.025, frequency: 1450, endFrequency: 480, attack: 0.14, priority: 1 }, 'bandpass');
        this.phraseCooldown = Math.max(this.phraseCooldown, 7);
        break;
      }
      case 'cache':
        if (!this.allow('cache', 0.5)) break;
        this.noise({ duration: 0.22, gain: 0.07, frequency: 700, endFrequency: 180, pan, priority: 1 }, 'lowpass');
        this.tone({ duration: 0.18, gain: 0.045, frequency: 152, endFrequency: 83, pan, priority: 1 }, 'triangle');
        this.chime([659.25, 987.77], 0.12, 0.6, 0.035);
        break;
      case 'relic': {
        if (!this.allow('relic', 0.3)) break;
        const flask = getLegendaryPotion(event.kind);
        if (flask) {
          const root = chapterSound(flask.chapter).root;
          this.chime([root * 4, root * 6, root * 8], 0.06, 0.42, 0.025);
          if (flask.burst) this.noise({ duration: 0.24, gain: 0.065, frequency: 1000, endFrequency: 180, pan, priority: 1 }, 'lowpass');
        } else if (event.kind === 'nova-echo') {
          this.tone({ duration: 0.37, gain: 0.055, frequency: 147, endFrequency: 45, pan, priority: 1 });
          this.noise({ duration: 0.25, gain: 0.055, frequency: 1100, endFrequency: 200, pan, priority: 1 }, 'lowpass');
        } else if (event.kind === 'lance-chain') {
          this.tone({ duration: 0.16, gain: 0.04, frequency: 880, endFrequency: 1320, pan, priority: 1 });
          this.noise({ duration: 0.07, gain: 0.04, frequency: 2200, pan, priority: 1 }, 'bandpass');
        } else if (event.kind === 'ember-trail') {
          this.noise({ duration: 0.38, gain: 0.055, frequency: 1400, endFrequency: 450, attack: 0.04, pan, priority: 1 }, 'bandpass');
        }
        break;
      }
      case 'weapon':
        if (!this.allow('weapon', 0.22)) break;
        {
          const frequencies: Record<string, readonly [number, number]> = { bellrender: [220, 82], 'drowned-fang': [660, 990], furnaceheart: [147, 49], 'marrows-due': [196, 73], thornwake: [330, 110], 'starless-verdict': [880, 1320], crownfall: [293, 98] };
          const [frequency, endFrequency] = frequencies[event.kind ?? ''] ?? [440, 196];
          this.tone({ duration: 0.19, gain: 0.037, frequency, endFrequency, pan, priority: 1 }, 'triangle');
          this.noise({ duration: 0.12, gain: 0.032, frequency: 1800, endFrequency: 580, pan, priority: 1 }, 'bandpass');
        }
        break;
      case 'death':
        this.tone({ duration: 1.2, gain: 0.12, frequency: 110, endFrequency: 41.2, attack: 0.025, priority: 3 });
        this.tone({ duration: 0.9, gain: 0.055, frequency: 164.81, endFrequency: 61.74, attack: 0.03, priority: 3 });
        this.noise({ duration: 0.55, gain: 0.065, frequency: 380, endFrequency: 90, priority: 3 }, 'lowpass');
        break;
      case 'toast':
      case 'save':
        break;
    }
  }

  private cast(kind: string, pan: number): void {
    switch (kind) {
      case 'bell-toll': {
        if (!this.allow('bell-toll', 0.4)) return;
        const root = chapterSound(this.lastChapter).root * 2;
        // A struck bronze body: inharmonic overtones decay before the low hum.
        this.tone({ duration: 1.55, gain: 0.075, frequency: root, attack: 0.009, pan, priority: 2 });
        this.tone({ duration: 1.1, gain: 0.033, frequency: root * 2.756, attack: 0.006, pan, priority: 2 });
        this.tone({ duration: 0.63, gain: 0.018, frequency: root * 4.07, attack: 0.004, pan, priority: 2 });
        this.noise({ duration: 0.045, gain: 0.035, frequency: 1600, pan, priority: 2 }, 'highpass');
        break;
      }
      case 'archive-keeper':
        if (!this.allow(kind, 0.5)) return;
        this.tone({ duration: 0.8, gain: 0.055, frequency: 196, endFrequency: 147, attack: 0.03, pan, priority: 2 });
        this.noise({ duration: 0.7, gain: 0.055, frequency: 700, endFrequency: 1600, pan, priority: 2 }, 'bandpass');
        break;
      case 'furnace-keeper':
        if (!this.allow(kind, 0.5)) return;
        this.tone({ duration: 0.75, gain: 0.07, frequency: 98, endFrequency: 73, attack: 0.02, pan, priority: 2 });
        this.noise({ duration: 0.55, gain: 0.07, frequency: 1100, endFrequency: 340, pan, priority: 2 }, 'lowpass');
        break;
      case 'archive-pressure':
        if (!this.allow(kind, 0.4)) return;
        this.noise({ duration: 1.05, gain: 0.08, frequency: 650, endFrequency: 2400, attack: 0.12, pan, priority: 2 }, 'bandpass');
        this.tone({ duration: 0.42, gain: 0.035, frequency: 310, endFrequency: 470, pan, priority: 2 }, 'triangle');
        break;
      case 'furnace-pressure':
        if (!this.allow(kind, 0.4)) return;
        this.noise({ duration: 1.15, gain: 0.09, frequency: 240, endFrequency: 1500, attack: 0.15, pan, priority: 2 }, 'bandpass');
        this.tone({ duration: 0.6, gain: 0.04, frequency: 108, endFrequency: 155, pan, priority: 2 }, 'triangle');
        break;
      case 'keeper-regent':
      case 'keeper-thorns':
      case 'keeper-sentinel':
      case 'keeper-king':
      case 'keeper-phase': {
        if (!this.allow(kind, 0.4)) return;
        const root = chapterSound(this.lastChapter).root;
        if (kind === 'keeper-regent') {
          this.tone({ duration: 0.78, gain: 0.08, frequency: root * 2, endFrequency: root, pan, priority: 2 }, 'triangle');
          this.noise({ duration: 0.42, gain: 0.065, frequency: 640, endFrequency: 250, pan, priority: 2 }, 'bandpass');
        } else if (kind === 'keeper-thorns') {
          this.noise({ duration: 0.72, gain: 0.095, frequency: 480, endFrequency: 1450, attack: 0.14, pan, priority: 2 }, 'bandpass');
          this.tone({ duration: 0.5, gain: 0.05, frequency: root * 1.5, endFrequency: root * 2, pan, priority: 2 });
        } else if (kind === 'keeper-sentinel') {
          this.tone({ duration: 0.72, gain: 0.065, frequency: root * 4, endFrequency: root * 6, pan, priority: 2 });
          this.tone({ duration: 0.55, gain: 0.04, frequency: root * 6, delay: 0.16, pan, priority: 2 });
        } else {
          this.tone({ duration: kind === 'keeper-phase' ? 1.3 : 0.9, gain: 0.095, frequency: root, endFrequency: root * 0.75, attack: 0.08, pan, priority: 3 });
          this.tone({ duration: 0.8, gain: 0.045, frequency: root * 2.5, endFrequency: root * 1.5, pan, priority: 2 }, 'triangle');
        }
        break;
      }
      case 'lance':
        this.noise({ duration: 0.34, gain: 0.13, frequency: 1800, endFrequency: 450, attack: 0.018, pan, priority: 1 }, 'bandpass');
        this.tone({ duration: 0.19, gain: 0.055, frequency: 220, endFrequency: 900, pan, priority: 1 });
        break;
      case 'nova':
        this.tone({ duration: 0.55, gain: 0.19, frequency: 130, endFrequency: 32, attack: 0.01, priority: 2 });
        this.noise({ duration: 0.72, gain: 0.22, frequency: 1800, endFrequency: 180, attack: 0.025, priority: 2 }, 'lowpass');
        this.tone({ duration: 0.42, gain: 0.035, frequency: 470, endFrequency: 130, priority: 2 }, 'triangle');
        break;
      case 'dodge':
        this.noise({ duration: 0.19, gain: 0.1, frequency: 1200, endFrequency: 380, attack: 0.025, pan }, 'bandpass');
        break;
      case 'potion':
        this.chime([440, 587.33], 0.065, 0.38, 0.04);
        this.noise({ duration: 0.23, gain: 0.045, frequency: 1150, endFrequency: 400, pan }, 'bandpass');
        break;
      case 'attack':
        if (!this.allow('attack', 0.08)) return;
        this.noise({ duration: 0.17, gain: 0.13, frequency: 1500, endFrequency: 500, attack: 0.025, pan }, 'bandpass');
        this.tone({ duration: 0.13, gain: 0.06, frequency: 160, endFrequency: 70, pan });
        break;
    }
  }

  private chime(notes: number[], spacing: number, duration: number, gain: number): void {
    for (const [i, frequency] of notes.entries()) {
      this.tone({
        duration, gain: gain * (1 - i * 0.12), frequency,
        delay: i * spacing, attack: 0.012, priority: 2,
      });
    }
  }

  ui(): void {
    if (!this.ready || !this.allow('ui', 0.06)) return;
    this.tone({ duration: 0.07, gain: 0.025, frequency: 660, endFrequency: 590 });
    this.noise({ duration: 0.028, gain: 0.025, frequency: 2100 }, 'bandpass');
  }

  update(state: GameState, dt: number): void {
    this.listenerX = state.player.x;
    this.listenerZ = state.player.z;
    const previous = this.lastPosition;
    const dx = previous ? state.player.x - previous.x : 0;
    const dz = previous ? state.player.z - previous.z : 0;
    if (previous) { previous.x = state.player.x; previous.z = state.player.z; }
    else this.lastPosition = { x: state.player.x, z: state.player.z };
    const delta = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
    this.stepCooldown = Math.max(0, this.stepCooldown - delta);
    if (!this.ready || !this.active || state.phase !== 'playing') {
      this.stepDistance = 0;
      this.phraseCooldown = Math.max(this.phraseCooldown, 4);
      return;
    }
    if (state.chapter !== this.lastChapter && this.context) {
      this.lastChapter = state.chapter;
      const sketch = chapterSound(state.chapter);
      this.drones.forEach((drone, i) => {
        drone.frequency.cancelScheduledValues(this.context!.currentTime);
        drone.frequency.setTargetAtTime(sketch.root * 2 ** (sketch.intervals[i] / 12), this.context!.currentTime, 1.1);
      });
      this.phraseIndex = 0;
      this.phraseCooldown = 7;
      this.pressure = 0;
      this.stepDistance = 0;
    }
    this.updateScore(state, delta);
    if (!previous || state.player.dodgeTimer > 0) {
      this.stepDistance = 0;
      return;
    }
    const distance = Math.hypot(dx, dz);
    // Teleports and checkpoint restores do not turn into a burst of footsteps.
    if (distance > 1.25 || distance < 0.0001) {
      if (distance > 1.25) this.stepDistance = 0;
      return;
    }
    this.stepDistance += distance;
    if (this.stepDistance < 1.325 || this.stepCooldown > 0) return;
    this.stepDistance %= 1.325;
    this.stepCooldown = 0.27;
    this.stepSide *= -1;
    const surface = chapterSound(state.chapter).footFilter;
    this.noise({ duration: 0.075, gain: 0.046, frequency: surface, endFrequency: surface * 0.37, pan: this.stepSide * 0.08 }, 'lowpass');
    this.tone({ duration: 0.07, gain: 0.026, frequency: 87 + this.stepSide * 4, endFrequency: 48, pan: this.stepSide * 0.08 });
  }

  private updateScore(state: GameState, dt: number): void {
    const context = this.context;
    if (!context) return;
    this.scoreTime += dt;
    this.phraseCooldown -= dt;
    this.pulseCooldown -= dt;
    this.scoreUpdate -= dt;
    const sketch = chapterSound(state.chapter);
    if (this.scoreUpdate <= 0) {
      this.scoreUpdate = 0.18;
      const target = encounterPressure(state);
      this.pressure += (target - this.pressure) * (target > this.pressure ? 0.24 : 0.1);
      const now = context.currentTime;
      for (let i = 0; i < this.droneGains.length; i++) {
        const breath = 0.92 + 0.08 * Math.sin(this.scoreTime * 0.18 + i * 1.7);
        const level = i === 4 ? this.pressure * 0.0045 : PAD_LEVELS[i] * breath * (1 + this.pressure * 0.22);
        const gain = this.droneGains[i].gain;
        gain.cancelScheduledValues(now); gain.setTargetAtTime(level, now, 0.65);
      }
      const wind = 0.93 + 0.07 * Math.sin(this.scoreTime * 0.11);
      if (this.airFilter) {
        this.airFilter.frequency.cancelScheduledValues(now);
        this.airFilter.frequency.setTargetAtTime(sketch.air * wind + this.pressure * 160, now, 0.8);
      }
      if (this.airGain) {
        this.airGain.gain.cancelScheduledValues(now);
        this.airGain.gain.setTargetAtTime(sketch.airGain * wind + this.pressure * 0.009, now, 0.8);
      }
      if (this.padFilter) {
        this.padFilter.frequency.cancelScheduledValues(now);
        this.padFilter.frequency.setTargetAtTime(300 + this.pressure * 230, now, 0.8);
      }
    }
    if (this.phraseCooldown <= 0) {
      this.phraseCooldown = sketch.phraseGap + (this.phraseIndex % 3) * 1.3;
      const index = this.phraseIndex++ % sketch.motif.length;
      // Two sparse notes leave the wind, architecture, and action in the foreground.
      if (this.pressure < 0.7 && this.voices.size < 12) {
        const inSanctuary = state.world.regions?.some(region => region.id === state.discovery?.currentRegionId && region.kind === 'sanctuary');
        const gain = 0.016 * (1 - this.pressure * 0.65) * (inSanctuary ? 1.1 : 1);
        this.tone({ duration: 2.1, gain, frequency: sketch.root * 2 ** (sketch.motif[index] / 12), attack: 0.16, pan: -0.16, bus: 'ambience' });
        this.tone({ duration: 2.3, gain: gain * 0.58, frequency: sketch.root * 2 ** (sketch.motif[(index + 1) % sketch.motif.length] / 12), delay: 0.7, attack: 0.18, pan: 0.16, bus: 'ambience' });
      }
    }
    if (this.pulseCooldown <= 0) {
      this.pulseCooldown = this.pressure > 0.72 ? 0.92 : 1.38;
      if (this.pressure > 0.35 && this.voices.size < 12) {
        this.tone({ duration: 0.22, gain: 0.025 * this.pressure, frequency: sketch.root * 1.4, endFrequency: sketch.root * 0.55, attack: 0.006, bus: 'ambience' });
        this.noise({ duration: 0.095, gain: 0.022 * this.pressure, frequency: 420, endFrequency: 100, bus: 'ambience' }, 'lowpass');
      }
    }
  }

  private tone(shape: SoundShape, type: OscillatorType = 'sine'): void {
    if (!this.ready || !this.context) return;
    const source = this.context.createOscillator();
    source.type = type;
    const start = this.context.currentTime + (shape.delay ?? 0);
    source.frequency.setValueAtTime(shape.frequency, start);
    if (shape.endFrequency !== undefined) {
      source.frequency.exponentialRampToValueAtTime(Math.max(10, shape.endFrequency), start + shape.duration);
    }
    this.schedule(source, [], shape);
  }

  private noise(shape: SoundShape, type: BiquadFilterType): void {
    if (!this.ready || !this.context || !this.noiseBuffer) return;
    const source = this.context.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.Q.value = 0.65;
    const start = this.context.currentTime + (shape.delay ?? 0);
    filter.frequency.setValueAtTime(shape.frequency, start);
    if (shape.endFrequency !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, shape.endFrequency), start + shape.duration);
    }
    source.connect(filter);
    this.schedule(source, [filter], shape);
  }

  private schedule(source: SoundSource, processing: AudioNode[], shape: SoundShape): void {
    const context = this.context;
    const bus = shape.bus === 'ambience' ? this.ambience : this.effects;
    if (!context || !bus || !this.ready) {
      source.disconnect();
      processing.forEach(node => node.disconnect());
      return;
    }
    const priority = shape.priority ?? 0;
    // Reserve headroom for significant cues. Do not abruptly steal a sounding
    // voice: allowing its release to finish avoids clicks during dense combat.
    const limit = priority >= 2 ? 24 : priority === 1 ? 21 : 18;
    if (this.voices.size >= limit) {
      source.disconnect();
      processing.forEach(node => node.disconnect());
      return;
    }
    const start = context.currentTime + (shape.delay ?? 0);
    const end = start + Math.max(0.025, shape.duration);
    const envelope = context.createGain();
    const pan = context.createStereoPanner();
    pan.pan.value = shape.pan ?? 0;
    const output = processing.at(-1) ?? source;
    output.connect(envelope).connect(pan).connect(bus);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(shape.gain, start + Math.min(shape.attack ?? 0.004, shape.duration * 0.4));
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    envelope.gain.linearRampToValueAtTime(0, end + 0.01);
    const voice: Voice = { source, nodes: [...processing, envelope, pan] };
    this.voices.add(voice);
    source.onended = () => this.finishVoice(voice, false);
    source.start(start);
    source.stop(end + 0.015);
  }

  private finishVoice(voice: Voice, stop: boolean): void {
    if (!this.voices.delete(voice)) return;
    voice.source.onended = null;
    if (stop) {
      try { voice.source.stop(); } catch { /* Already stopped or closed. */ }
    }
    voice.source.disconnect();
    voice.nodes.forEach(node => node.disconnect());
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseGraph();
  }

  private releaseGraph(): void {
    for (const voice of [...this.voices]) this.finishVoice(voice, true);
    for (const source of this.ambientSources) {
      try { source.stop(); } catch { /* Context may already be closed. */ }
      source.disconnect();
    }
    this.ambientNodes.forEach(node => node.disconnect());
    this.ambientNodes.length = 0;
    this.ambientSources.length = 0;
    this.drones.length = 0;
    this.droneGains.length = 0;
    this.lastEvent.clear();
    this.noiseBuffer = null;
    this.master = null;
    this.effects = null;
    this.ambience = null;
    this.airFilter = null;
    this.airGain = null;
    this.padFilter = null;
    this.graphReady = false;
    const context = this.context;
    this.context = null;
    if (context && context.state !== 'closed') void context.close().catch(() => undefined);
  }
}
