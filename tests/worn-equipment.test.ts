import assert from 'node:assert/strict';
import test from 'node:test';
import { SkinnedMesh } from 'three';
import { ActorFactory } from '../src/engine/actors';
import { createPlayer } from '../src/game/progression';
import { WEARABLES, makeWearable } from '../src/game/equipment-sets';
import { sculptRig } from '../src/engine/actor-sculpt';

test('each fitted wearable changes the hero rig without changing its joint contract', () => {
  const baseline = sculptRig('player');
  try {
    for (const def of WEARABLES) {
      const worn = { helmet: undefined, armor: undefined, boots: undefined, [def.slot]: def.id };
      const rig = sculptRig('player', worn);
      try {
        assert.deepEqual(rig.joints, baseline.joints);
        assert.ok(rig.triangles > 0 && rig.triangles < baseline.triangles * 1.35);
        const color = rig.geometry.getAttribute('color'), original = baseline.geometry.getAttribute('color');
        const changed = color.count !== original.count || color.array.some((v, i) => v !== original.array[i]);
        assert.ok(changed, def.id);
        const skin = rig.geometry.getAttribute('skinIndex');
        assert.ok(skin.count === rig.geometry.getAttribute('position').count && skin.array.every(n => n >= 0 && n < 19));
      } finally { rig.geometry.dispose(); }
    }
  } finally { baseline.geometry.dispose(); }
});

test('live actor swaps dispose only owned variants, keep the skeleton and use one surface draw', () => {
  const factory = new ActorFactory(), visual = factory.create('player'), player = createPlayer();
  const mesh = visual.body.children[0] as SkinnedMesh, base = mesh.geometry, skeleton = mesh.skeleton;
  let disposed = 0;
  try {
    const [helm] = WEARABLES;
    player.equipment.helmet = makeWearable(helm!, 0, 1, 'helm');
    visual.update(player, 0, 0, false);
    const first = mesh.geometry; assert.notEqual(first, base);
    first.addEventListener('dispose', () => disposed++);
    assert.equal(visual.wornWearables.helmet, 'vigil-helm');
    visual.update(player, 0, 0, false);
    assert.equal(mesh.geometry, first);
    player.equipment.helmet = null;
    visual.update(player, 0, 0, false);
    assert.equal(disposed, 1);
    assert.equal(mesh.geometry, base);
    assert.equal(mesh.skeleton, skeleton);
    assert.equal(visual.group.userData.surfaceDraws, 1);
    assert.equal(visual.wornWearables.helmet, undefined);
  } finally { visual.dispose(); factory.dispose(); }
});
