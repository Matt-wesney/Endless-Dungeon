import { getLegendaryPotion } from './game/legendary-potions';
import '@fontsource/cinzel/latin-400.css';
import '@fontsource/cinzel/latin-500.css';
import '@fontsource/manrope/latin-400.css';
import '@fontsource/manrope/latin-500.css';
import '@fontsource/manrope/latin-600.css';
import './base.css';
import { GameEngine } from './game/engine';
import { CHAPTERS } from './game/content';
import { DungeonRenderer } from './engine/renderer';
import { GameInput } from './engine/input';
import { AudioEngine } from './engine/audio';
import { GameUI, type Settings } from './ui/interface';
import { inspectCheckpointFile, prepareCheckpoint } from './platform/checkpoint-files';

import { SAVE_KEY, persistCheckpoint, readLegacyBackup } from './platform/checkpoint-storage';

// Access localStorage inside the guarded helper, including browsers that deny access.
const checkpointStorage = { getItem: (key: string) => localStorage.getItem(key), setItem: (key: string, value: string) => localStorage.setItem(key, value) };
const SETTINGS_KEY = 'endless-dungeon:settings:v1';

function readStorage(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function writeStorage(key: string, value: string): boolean { try { localStorage.setItem(key, value); return true; } catch { return false; } }

function loadSettings(): Settings {
  const defaults: Settings = { volume: 0.45, quality: 'high', reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches, hudScale: 1, cameraShake: 1, cameraZoom: 1 };
  try {
    const value = JSON.parse(readStorage(SETTINGS_KEY) ?? '{}') as Partial<Settings>;
    if (typeof value.volume === 'number' && Number.isFinite(value.volume)) defaults.volume = Math.min(1, Math.max(0, value.volume));
    if (['high', 'balanced', 'low'].includes(value.quality ?? '')) defaults.quality = value.quality!;
    if (typeof value.reducedMotion === 'boolean') defaults.reducedMotion = value.reducedMotion;
    if (typeof value.hudScale === 'number' && Number.isFinite(value.hudScale)) defaults.hudScale = Math.min(1.2, Math.max(0.85, value.hudScale));
    if (typeof value.cameraShake === 'number' && Number.isFinite(value.cameraShake)) defaults.cameraShake = Math.min(1, Math.max(0, value.cameraShake));
    if (typeof value.cameraZoom === 'number' && Number.isFinite(value.cameraZoom)) defaults.cameraZoom = Math.min(1.25, Math.max(0.85, value.cameraZoom));
  } catch { /* A damaged preference never prevents a new game. */ }
  return defaults;
}

function showFailure(message: string): void {
  document.getElementById('boot')?.remove();
  document.getElementById('interface')?.setAttribute('inert', '');
  document.getElementById('game')?.setAttribute('inert', '');
  const root = document.createElement('div');
  root.className = 'fatal-message';
  root.setAttribute('role', 'alert');
  const title = document.createElement('h1'); title.textContent = 'The fire needs a little help.';
  const copy = document.createElement('p'); copy.textContent = message;
  const button = document.createElement('button'); button.textContent = 'Try again'; button.onclick = () => location.reload();
  root.append(title, copy, button); document.body.append(root); button.focus();
}

async function boot(): Promise<void> {
  const settings = loadSettings();
  const engine = new GameEngine(71931);
  const audio = new AudioEngine();
  audio.setVolume(settings.volume);
  let input: GameInput;
  let ui: GameUI;
  let contextLost = false;
  let frameFailed = false;
  let saveWarningShown = false;
  let settingsWarningShown = false;
  let sessionCheckpoint: string | null = null;
  let sessionCheckpointOnly = false;
  let userStarted = false;
  let raf = 0;
  let fatalCleanupTimer: ReturnType<typeof setTimeout> | undefined;
  let frameCount = 0;
  let lastFrame = performance.now();
  let uiElapsed = 0;
  let saveElapsed = 0;
  const downloads = new Map<string, ReturnType<typeof setTimeout>>();
  const renderer = new DungeonRenderer(document.getElementById('game')!, settings, lost => {
    if (frameFailed) return;
    contextLost = lost;
    if (lost) {
      input?.clear();
      if (engine.state.phase === 'playing' && ui) ui.togglePanel('pause');
      else engine.pause();
      audio.setActive(false);
      ui?.toast('Graphics paused while the browser restores the scene.', 'warning');
    } else {
      // Restoration must never toggle an already-open menu closed or resume combat.
      lastFrame = performance.now();
      if (engine.state.phase === 'playing') engine.pause();
      if (engine.state.phase === 'paused' && !ui?.panelOpen) ui?.togglePanel('pause');
      ui?.toast('Graphics restored. Resume when you are ready.');
    }
  });

  // Persisted checkpoints can change in another tab. Prefer storage unless a
  // failed write left this session with newer progress that storage never kept.
  const availableCheckpoint = (): string | null => sessionCheckpointOnly
    ? sessionCheckpoint : readStorage(SAVE_KEY) ?? sessionCheckpoint;

  const save = (): void => {
    if (frameFailed || !userStarted || engine.state.phase === 'menu') return;
    sessionCheckpoint = engine.serialize();
    const success = persistCheckpoint(checkpointStorage, sessionCheckpoint);
    sessionCheckpointOnly = !success;
    ui.setHasSave(true);
    ui.setSessionOnlyCheckpoint(!success);
    ui.setCheckpointSummary({ chapter: engine.state.chapter, level: engine.state.player.level,
      memories: engine.state.discovery.memoryIds.length, memoryIds: engine.state.discovery.memoryIds,
      bossDefeated: engine.state.objective.bossDefeated, completed: engine.state.phase === 'victory' });
    if (!success && !saveWarningShown) {
      ui.toast('Browser storage is unavailable. This descent is kept for this session only. Download a save before closing this tab.', 'warning');
      saveWarningShown = true;
    }
  };
  const refresh = () => ui.update(engine.state, 0);
  const focusWorld = () => { input?.clear(); if (engine.state.phase === 'playing') renderer.canvas.focus({ preventScroll: true }); };
  ui = new GameUI(document.getElementById('interface')!, {
    start: () => { void audio.unlock(); input?.clear(); engine.startNew(); userStarted = true; save(); refresh(); focusWorld(); },
    continue: () => {
      void audio.unlock();
      const stored = availableCheckpoint();
      if (stored && engine.loadSave(stored)) { sessionCheckpoint = stored; userStarted = true; input?.clear(); refresh(); focusWorld(); }
      else { sessionCheckpoint = null; sessionCheckpointOnly = false; ui.toast('This checkpoint could not be read. Begin a new descent to start safely.', 'warning'); ui.setHasSave(false); ui.setSessionOnlyCheckpoint(false); ui.setCheckpointSummary(null); }
    },
    pause: () => { engine.pause(); input?.clear(); save(); audio.setActive(false); refresh(); },
    resume: () => {
      if (frameFailed) return;
      if (contextLost) { ui.toast('Graphics are still restoring. The descent remains paused.', 'warning'); return; }
      engine.resume(); input?.clear(); refresh(); focusWorld();
    },
    retry: () => { engine.restartCheckpoint(); input?.clear(); save(); refresh(); focusWorld(); },
    advance: () => { engine.advanceChapter(); input?.clear(); save(); refresh(); focusWorld(); },
    quit: () => { save(); input?.clear(); engine.pause(); engine.state.phase = 'menu'; audio.setActive(false); refresh(); },
    exportSave: () => {
      const source = userStarted && engine.state.phase !== 'menu' ? engine.serialize() : availableCheckpoint();
      if (!source) return { ok: false, message: 'Begin a descent before downloading a save.' };
      const inspected = prepareCheckpoint(source);
      if (!inspected.ok) return inspected;
      try {
        const url = URL.createObjectURL(new Blob([inspected.checkpoint.serialized], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `hollow-crown-level-${inspected.checkpoint.level}-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.append(link); link.click(); link.remove();
        downloads.set(url, setTimeout(() => { URL.revokeObjectURL(url); downloads.delete(url); }, 30_000));
        return { ok: true, message: 'Save download started. Keep this file to restore your checkpoint in another browser or site.' };
      } catch {
        return { ok: false, message: 'The download could not start. Allow downloads for this site and try again.' };
      }
    },
    hasLegacyBackup: () => Boolean(readLegacyBackup(checkpointStorage)),
    exportLegacyBackup: () => {
      const source = readLegacyBackup(checkpointStorage);
      if (!source) return { ok: false, message: 'No validated pre-expansion backup is available.' };
      try {
        const url = URL.createObjectURL(new Blob([source], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url; link.download = 'hollow-crown-pre-v3-backup.json';
        document.body.append(link); link.click(); link.remove();
        downloads.set(url, setTimeout(() => { URL.revokeObjectURL(url); downloads.delete(url); }, 30_000));
        return { ok: true, message: 'Original checkpoint download started. It can be imported into a compatible earlier build.' };
      } catch {
        return { ok: false, message: 'The backup download could not start. Allow downloads for this site and try again.' };
      }
    },
    inspectSave: inspectCheckpointFile,
    importSave: serialized => {
      // Revalidate at confirmation; no untrusted preview data is applied to the run.
      if (!engine.loadSave(serialized)) return { ok: false, message: 'This checkpoint could not be restored. Your current descent has not been changed.' };
      userStarted = true;
      input?.clear(); ui.closePanel(false); void audio.unlock();
      sessionCheckpoint = engine.serialize();
      const stored = persistCheckpoint(checkpointStorage, sessionCheckpoint);
      sessionCheckpointOnly = !stored;
      ui.setHasSave(true);
      ui.setSessionOnlyCheckpoint(!stored);
      ui.setCheckpointSummary({ chapter: engine.state.chapter, level: engine.state.player.level,
        memories: engine.state.discovery.memoryIds.length, memoryIds: engine.state.discovery.memoryIds,
        bossDefeated: engine.state.objective.bossDefeated, completed: engine.state.phase === 'victory' });
      if (!stored) saveWarningShown = true;
      refresh(); focusWorld();
      const result = {
        ok: true,
        message: stored ? 'Checkpoint imported. Your descent is saved in this browser.' : 'Checkpoint imported for this session. Browser storage is unavailable; keep your save file and download again before leaving.',
      };
      ui.toast(result.message, stored ? 'success' : 'warning');
      return result;
    },
    equip: id => { engine.equipItem(id); audio.ui(); save(); refresh(); },
    reforge: id => { if (engine.reforgeSetItem(id)) { audio.ui(); save(); refresh(); } },
    salvage: id => { engine.salvageItem(id); audio.ui(); save(); refresh(); },
    toggleItemLock: id => { engine.toggleItemLock(id); audio.ui(); save(); refresh(); },
    spendTalent: id => { engine.spendTalent(id); audio.ui(); save(); refresh(); },
    refillFlasks: () => { engine.refillFlasks(); audio.ui(); save(); refresh(); },
    settings: value => {
      const renderChanged = settings.quality !== value.quality || settings.reducedMotion !== value.reducedMotion || settings.cameraShake !== value.cameraShake || settings.cameraZoom !== value.cameraZoom;
      Object.assign(settings, value);
      if (renderChanged) renderer.setSettings(value);
      audio.setVolume(value.volume); void audio.unlock();
      if (!writeStorage(SETTINGS_KEY, JSON.stringify(value)) && !settingsWarningShown) {
        ui.toast('Settings apply for this session; browser storage is unavailable.', 'warning'); settingsWarningShown = true;
      }
    },
    onPanelChanged: () => { input?.clear(); audio.ui(); },
  }, settings);
  const savedCheckpoint = readStorage(SAVE_KEY);
  const inspectedCheckpoint = savedCheckpoint ? prepareCheckpoint(savedCheckpoint) : null;
  // Preserve legacy provenance so Continue still performs and saves migration.
  sessionCheckpoint = inspectedCheckpoint?.ok ? savedCheckpoint : null;
  ui.setHasSave(inspectedCheckpoint?.ok === true);
  ui.setCheckpointSummary(inspectedCheckpoint?.ok ? inspectedCheckpoint.checkpoint : null);
  refresh();
  input = new GameInput(renderer.canvas, renderer, () => frameFailed || contextLost || ui.isBlockingInput, shortcut => {
    if (frameFailed) return;
    if (shortcut === 'escape') ui.handleEscape();
    else if (engine.state.phase !== 'dead') ui.togglePanel(shortcut);
    refresh();
  }, () => {
    if (engine.state.phase === 'playing') { ui.togglePanel('pause'); refresh(); }
  });

  const visibility = () => {
    input.clear(); lastFrame = performance.now();
    if (document.hidden && engine.state.phase === 'playing') { ui.togglePanel('pause'); save(); refresh(); }
  };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', save);

  const updateFrame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min(0.1, (now - lastFrame) / 1000));
    lastFrame = now;
    if (document.hidden || contextLost) return;
    engine.tick(dt, input.sample(engine.state));
    for (const event of engine.drainEvents()) {
      renderer.handleEvent(event); audio.play(event);
      ui.handleEvent(event);
      if (event.type === 'hit' || event.type === 'player-hit') {
        const point = renderer.project(event.x ?? engine.state.player.x, event.z ?? engine.state.player.z, 2.1);
        if (point.visible && event.amount) ui.damageNumber(point.x, point.y, event.type === 'player-hit' ? `−${Math.round(event.amount)}` : Math.round(event.amount), event.critical);
      }
      if (event.type === 'toast' && event.text) ui.toast(event.text, event.kind === 'set-active' || event.kind === 'set-recovered' || event.kind === 'set-reforged' ? 'success' : 'warning');
      if (['seal', 'boss-kill', 'level-up', 'boss-awake'].includes(event.type) && event.text) ui.toast(event.text, event.type === 'boss-awake' ? 'warning' : 'success');
      if (event.type === 'pickup' && event.kind === 'item' && event.text) {
        const isFlask = Boolean(getLegendaryPotion(event.itemPower));
        ui.toast(`${event.text} · ${isFlask ? 'Legendary flask · Equip to change F' : event.itemSet ? event.itemSet + ' · Set piece collected' : 'Added to your equipment'}`, 'success');
      }
      if (event.type === 'chapter') ui.toast(`Chapter ${CHAPTERS[engine.state.chapter].numeral} · ${event.text}`);
      if (event.type === 'save') save();
    }
    renderer.render(engine.state, dt);
    audio.setActive(engine.state.phase === 'playing'); audio.update(engine.state, dt);
    uiElapsed += dt; saveElapsed += dt;
    if (uiElapsed >= 0.045) { ui.update(engine.state, uiElapsed); uiElapsed = 0; }
    if (saveElapsed >= 20 && engine.state.phase === 'playing') { save(); saveElapsed = 0; }
    frameCount++;
    if (frameCount === 2) { const boot = document.getElementById('boot'); boot?.classList.add('ready'); setTimeout(() => boot?.remove(), 400); }
  };
  const frame = (now: number) => {
    try {
      updateFrame(now);
    } catch (error) {
      frameFailed = true;
      cancelAnimationFrame(raf);
      input.clear(); engine.pause(); audio.setActive(false);
      console.error('Game frame failed:', error);
      showFailure('The game could not continue drawing the scene. Reload to return to your last saved checkpoint. If this happens again, try a current desktop browser with hardware acceleration enabled.');
      // Yield the current frame with recovery ready. A separate task does not
      // depend on another animation frame from the failed graphics pipeline.
      // Lose the context before deleting its resources; saving stays disabled.
      fatalCleanupTimer = setTimeout(() => {
        fatalCleanupTimer = undefined;
        try { renderer.renderer.forceContextLoss(); } catch (cleanupError) { console.warn('Graphics context release after frame failure:', cleanupError); }
        try { renderer.dispose(); } catch (cleanupError) { console.warn('Graphics cleanup after frame failure:', cleanupError); }
      }, 0);
    }
  };

  // Read-only diagnostics support browser smoke checks without shipping a mutation/cheat API.
  Object.defineProperty(window, '__ENDLESS_DUNGEON__', {
    value: Object.freeze({
      snapshot: () => ({ phase: engine.state.phase, chapter: engine.state.chapter, time: engine.state.time, player: { x: engine.state.player.x, z: engine.state.player.z, hp: engine.state.player.hp, mana: engine.state.player.mana, level: engine.state.player.level, cooldowns: { ...engine.state.player.cooldowns } }, enemies: engine.state.enemies.length, seals: engine.state.objective.seals, frames: frameCount, render: renderer.getStats(), wornWearables: renderer.getWornWearables(), atmosphere: renderer.getAtmosphereStats() }),
      project: (x: number, z: number, y = 0) => renderer.project(x, z, y),
    }), configurable: true,
  });
  if (import.meta.env.DEV) Object.defineProperty(window, '__ED_DEV__', { value: { engine, renderer }, configurable: true });
  if (import.meta.hot) import.meta.hot.dispose(() => {
    if (fatalCleanupTimer !== undefined) clearTimeout(fatalCleanupTimer);
    cancelAnimationFrame(raf); input.dispose(); ui.destroy(); renderer.dispose(); audio.dispose();
    document.removeEventListener('visibilitychange', visibility); window.removeEventListener('pagehide', save);
    delete (window as unknown as Record<string, unknown>).__ENDLESS_DUNGEON__;
    delete (window as unknown as Record<string, unknown>).__ED_DEV__;
    for (const [url, timeout] of downloads) { clearTimeout(timeout); URL.revokeObjectURL(url); }
    downloads.clear();
  });
  // Let the loading label paint before creating the first chapter's GPU resources.
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  raf = requestAnimationFrame(frame);
}

boot().catch(error => {
  console.error('Game initialization failed:', error);
  showFailure('The game could not initialize WebGL2. Try a current desktop browser with hardware acceleration enabled. Your saved checkpoint has not been changed.');
});
