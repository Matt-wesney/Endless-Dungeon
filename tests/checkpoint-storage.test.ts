import assert from 'node:assert/strict';
import test from 'node:test';
import { GameEngine } from '../src/game/engine';
import { LEGACY_BACKUP_KEY, SAVE_KEY, persistCheckpoint, readLegacyBackup } from '../src/platform/checkpoint-storage';

function checkpoints() {
  const engine = new GameEngine(42); engine.startNew();
  const current = engine.serialize();
  const older = JSON.parse(current); older.version = 2;
  delete older.player.equipment.helmet; delete older.player.equipment.boots;
  return { current, older: JSON.stringify(older) };
}
function fakeStorage(older: string, failKey?: string) {
  const values = new Map([[SAVE_KEY, older]]);
  return { values, getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { if (key === failKey) throw Error('quota'); values.set(key, value); } };
}
test('migration retains exact original bytes and later saves do not replace the backup', () => {
  const { current, older } = checkpoints();
  const storage = fakeStorage(older);
  assert.equal(persistCheckpoint(storage, current), true);
  assert.equal(storage.values.get(SAVE_KEY), current);
  assert.equal(readLegacyBackup(storage), older);
  assert.equal(persistCheckpoint(storage, current), true);
  assert.equal(storage.values.get(LEGACY_BACKUP_KEY), older);
  assert.ok(new GameEngine(1).loadSave(readLegacyBackup(storage)!));
});
test('a backup write failure leaves the older active checkpoint untouched', () => {
  const { current, older } = checkpoints();
  const storage = fakeStorage(older, LEGACY_BACKUP_KEY);
  assert.equal(persistCheckpoint(storage, current), false);
  assert.equal(storage.values.get(SAVE_KEY), older);
  assert.equal(storage.values.has(LEGACY_BACKUP_KEY), false);
});
test('a primary write failure preserves both compatible copies', () => {
  const { current, older } = checkpoints();
  const storage = fakeStorage(older, SAVE_KEY);
  assert.equal(persistCheckpoint(storage, current), false);
  assert.equal(storage.values.get(SAVE_KEY), older);
  assert.equal(storage.values.get(LEGACY_BACKUP_KEY), older);
});
