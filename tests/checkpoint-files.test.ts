import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GameEngine } from '../src/game/engine';
import { decodeSave } from '../src/game/save';
import { inspectCheckpointFile, MAX_CHECKPOINT_FILE_BYTES, prepareCheckpoint } from '../src/platform/checkpoint-files';

test('portable checkpoints validate through the complete load contract and preserve progression', () => {
  const engine = new GameEngine(71931);
  engine.startNew();
  const source = engine.serialize();
  const result = prepareCheckpoint(source);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const restored = new GameEngine(1);
  assert.equal(restored.loadSave(result.checkpoint.serialized), true);
  assert.deepEqual(restored.state.player.inventory, engine.state.player.inventory);
  assert.deepEqual(restored.state.checkpoint, engine.state.checkpoint);
  assert.equal(result.checkpoint.level, 1);
  assert.equal(result.checkpoint.memories, 0);
  assert.deepEqual(result.checkpoint.memoryIds, []);
  assert.equal(result.checkpoint.bossDefeated, false);
  assert.equal(result.checkpoint.completed, false);
  assert.match(result.checkpoint.chapterName, /Ashen Threshold/);
  assert.equal(engine.serialize(), source, 'inspection must leave the original simulation untouched');
});

test('portable legacy checkpoints migrate before confirmation and round-trip as version 3', () => {
  const legacy = readFileSync(new URL('./fixtures/save-v1-progress.json', import.meta.url), 'utf8');
  const result = prepareCheckpoint('\uFEFF' + legacy);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const original = JSON.parse(legacy);
  const migrated = JSON.parse(result.checkpoint.serialized);
  assert.equal(migrated.version, 3);
  assert.equal(migrated.migratedFrom, undefined);
  assert.equal(migrated.player.level, original.player.level);
  assert.deepEqual(migrated.player.inventory, original.player.inventory);
  assert.equal(result.checkpoint.memories, 0);
  assert.equal(prepareCheckpoint(result.checkpoint.serialized).ok, true);
});

test('checkpoint inspection rejects a shape-valid unreachable checkpoint and malformed data', () => {
  const engine = new GameEngine(71931);
  engine.startNew();
  const forged = JSON.parse(engine.serialize());
  forged.checkpoint = { x: 90, z: 90 };
  const source = JSON.stringify(forged);
  assert.ok(decodeSave(source), 'fixture should pass schema checks to exercise full simulation validation');
  assert.equal(prepareCheckpoint(source).ok, false);
  for (const invalid of ['', '{}', 'null', 'broken', ' '.repeat(180_001)]) {
    assert.equal(prepareCheckpoint(invalid).ok, false);
  }
});

test('file inspection bounds reads and reports unavailable files without throwing', async () => {
  let reads = 0;
  const text = async () => { reads++; return '{}'; };
  assert.equal((await inspectCheckpointFile({ size: 0, text })).ok, false);
  assert.equal((await inspectCheckpointFile({ size: MAX_CHECKPOINT_FILE_BYTES + 1, text })).ok, false);
  assert.equal(reads, 0, 'oversized files must be rejected before being read');
  const unreadable = await inspectCheckpointFile({ size: 10, text: async () => { throw new Error('device disconnected'); } });
  assert.equal(unreadable.ok, false);
  if (!unreadable.ok) assert.match(unreadable.message, /could not be read/);
  const engine = new GameEngine(7);
  engine.startNew();
  const source = engine.serialize();
  assert.equal((await inspectCheckpointFile({ size: source.length, text: async () => source })).ok, true);
});
