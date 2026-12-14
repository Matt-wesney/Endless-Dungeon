import assert from 'node:assert/strict';
import test from 'node:test';
import { LEGENDARY_POTIONS } from '../src/game/legendary-potions';
import { createPotionSculpt } from '../src/engine/potion-sculpt';
import { createStarterGeometry, StarterAssetFactory } from '../src/engine/starter-sculpt';

test('all 28 vessels have distinct closed fine-voxel silhouettes/materials and connected physical fittings', () => {
  const fingerprints = new Set<string>();
  for (const potion of LEGENDARY_POTIONS) {
    const { volume } = createPotionSculpt(potion);
    const start = volume.data.findIndex(value => value !== 0);
    const seen = new Set<number>([start]); const queue = [start];
    while (queue.length) {
      const i = queue.pop()!;
      const x = i % volume.nx, y = Math.floor(i / volume.nx) % volume.ny, z = Math.floor(i / (volume.nx * volume.ny));
      for (const [a,b,c] of [[x+1,y,z],[x-1,y,z],[x,y+1,z],[x,y-1,z],[x,y,z+1],[x,y,z-1]]) {
        if (!volume.get(a,b,c)) continue;
        const next = a + volume.nx * (b + volume.ny * c);
        if (!seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }
    assert.equal(seen.size, volume.data.filter(Boolean).length, potion.name + ': fittings must be physically connected');
    const geometry = createStarterGeometry(potion.id);
    const positions = geometry.getAttribute('position'), params = geometry.getAttribute('surfaceParams');
    assert.ok(positions.count > 1000 && positions.count < 100000, potion.name + ': bounded fine voxel geometry');
    assert.equal(params.count, positions.count);
    assert.ok(Array.from(positions.array).every(Number.isFinite));
    // Hash physical material placement without palette: a recolor alone cannot pass.
    let layoutHash = 2166136261;
    for (const material of volume.data) layoutHash = Math.imul(layoutHash ^ material, 16777619);
    const fingerprint = [layoutHash, ...geometry.boundingBox!.min.toArray(), ...geometry.boundingBox!.max.toArray(), positions.count, seen.size].join('/');
    assert.ok(!fingerprints.has(fingerprint), potion.name + ': distinct material/silhouette identity');
    fingerprints.add(fingerprint);
    geometry.dispose();
  }
  assert.equal(fingerprints.size, 28);
});

test('world drops share one cached geometry per flask and dispose it at renderer teardown', () => {
  const factory = new StarterAssetFactory();
  const first = factory.create('last-hearth');
  const second = factory.create('last-hearth');
  const other = factory.create('thornblood');
  assert.equal(first.geometry, second.geometry);
  assert.notEqual(first.geometry, other.geometry);
  assert.ok(first.userData.sharedStarterSurface);
  assert.ok(first.position.y + first.geometry.boundingBox!.min.z * first.scale.x >= 0);
  let disposed = 0;
  first.geometry.addEventListener('dispose', () => disposed++);
  factory.dispose(); factory.dispose();
  assert.equal(disposed, 1);
});
