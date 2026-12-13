import { prepareCheckpoint } from './checkpoint-files';

export const SAVE_KEY = 'endless-dungeon:checkpoint:v1';
export const LEGACY_BACKUP_KEY = 'endless-dungeon:checkpoint:pre-v3';
type CheckpointStorage = Pick<Storage, 'getItem' | 'setItem'>;

function legacyCheckpoint(source: string | null): string | null {
  if (!source) return null;
  try {
    const version = JSON.parse(source).version;
    return (version === 1 || version === 2) && prepareCheckpoint(source).ok ? source : null;
  } catch { return null; }
}

/** Preserve the exact pre-migration bytes, not a re-encoded v3 checkpoint.
 * If backup fails, do not overwrite the only compatible copy. */
export function persistCheckpoint(storage: CheckpointStorage, serialized: string): boolean {
  try {
    const previous = legacyCheckpoint(storage.getItem(SAVE_KEY));
    if (previous && storage.getItem(LEGACY_BACKUP_KEY) !== previous) {
      storage.setItem(LEGACY_BACKUP_KEY, previous);
      if (storage.getItem(LEGACY_BACKUP_KEY) !== previous) return false;
    }
    storage.setItem(SAVE_KEY, serialized);
    return true;
  } catch { return false; }
}

export function readLegacyBackup(storage: Pick<Storage, 'getItem'>): string | null {
  try { return legacyCheckpoint(storage.getItem(LEGACY_BACKUP_KEY)); }
  catch { return null; }
}
