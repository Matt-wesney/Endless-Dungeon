import assert from 'node:assert/strict';
import test from 'node:test';
import { createStarterGeometry } from '../src/engine/starter-sculpt';
import { WEARABLES } from '../src/game/equipment-sets';

test('all nine wearable sculptures are distinct, bounded and carry the shared material attributes', () => {
  const signatures = new Set<string>();
  for (const def of WEARABLES) {
    const geometry = createStarterGeometry(def.id);
    try {
      const positions = geometry.getAttribute('position');
      assert.equal(geometry.userData.assetId, def.id);
      assert.ok(positions.count > 500 && positions.count < 180000);
      assert.equal(geometry.getAttribute('color').count, positions.count);
      assert.equal(geometry.getAttribute('surfaceParams').count, positions.count);
      const size = geometry.boundingBox!.max.clone().sub(geometry.boundingBox!.min);
      assert.ok([size.x, size.y, size.z].every(n => Number.isFinite(n) && n > 0.05 && n < 1.1));
      signatures.add([positions.count, size.x, size.y, size.z].join(':'));
    } finally { geometry.dispose(); }
  }
  assert.equal(signatures.size, WEARABLES.length);
});
