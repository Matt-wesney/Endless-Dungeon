import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAPTERS } from '../src/game/content';
import { createWorld } from '../src/game/world';
import { pressureSites } from '../src/game/realm-pressure';
import { planSurfaceDetails, planBoundaryDetails, BOUNDARY_DETAIL_LIMIT, PRESSURE_DETAIL_CLEARANCE, SURFACE_DETAIL_HEIGHT, SURFACE_DETAIL_LIMIT, SURFACE_DETAIL_Y } from '../src/engine/surface-details';

test('every realm has deterministic, bounded inlays and seeded wear independent of progression state', () => {
  const identities = new Set<string>();
  for (const chapter of CHAPTERS) {
    const world = createWorld(chapter.id, 24601);
    const original = JSON.stringify(world);
    const first = planSurfaceDetails(world, chapter.biome);
    assert.deepEqual(planSurfaceDetails(world, chapter.biome), first);
    assert.equal(JSON.stringify(world), original, 'presentation never mutates the layout');
    assert.ok(first.length > 80 && first.length <= SURFACE_DETAIL_LIMIT);
    assert.ok(first.some(d => d.kind === 'inlay'));
    assert.ok(first.some(d => d.kind === 'wear'));
    const next = planSurfaceDetails(createWorld(chapter.id, 24602), chapter.biome);
    assert.deepEqual(next.filter(d => d.kind === 'inlay'), first.filter(d => d.kind === 'inlay'));
    assert.notDeepEqual(next.filter(d => d.kind === 'wear'), first.filter(d => d.kind === 'wear'));
    world.shrines.forEach(s => { s.activated = true; });
    world.interactables.forEach(s => { s.used = true; });
    world.exit.active = true;
    assert.deepEqual(planSurfaceDetails(world, chapter.biome), first);
    identities.add(JSON.stringify([...new Set(first.filter(d => d.kind === 'inlay').map(d => d.surface))].sort()));
  }
  assert.ok(identities.size >= 5, 'architectural palettes distinguish the realms');
});

test('surface marks fit real paving tops, reserve interaction space and never become solid obstacles', () => {
  assert.ok(SURFACE_DETAIL_Y - SURFACE_DETAIL_HEIGHT / 2 > .012);
  assert.ok(SURFACE_DETAIL_Y + SURFACE_DETAIL_HEIGHT / 2 < .035);
  for (const chapter of CHAPTERS) for (const seed of [0, 17, 24601, 0xffffffff]) {
    const world = createWorld(chapter.id, seed);
    const details = planSurfaceDetails(world, chapter.biome);
    assert.ok(details.length <= SURFACE_DETAIL_LIMIT);
    for (const detail of details) {
      const { x, z, width, depth, yaw, tint } = detail;
      assert.ok([x, z, width, depth, yaw, tint].every(Number.isFinite));
      assert.ok(width > 0 && depth > 0 && tint > 0 && tint <= 1);
      const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
      const ex = (c * width + s * depth) / 2, ez = (s * width + c * depth) / 2;
      const radius = Math.hypot(ex, ez);
      assert.ok(Math.abs(x - Math.floor(x) - .5) + ex <= .460001);
      assert.ok(Math.abs(z - Math.floor(z) - .5) + ez <= .460001);
      assert.ok(world.rooms.some(r => Math.abs(x-r.x)+ex <= r.w/2 && Math.abs(z-r.z)+ez <= r.d/2));
      assert.ok(Math.abs(x) >= .62 + ex - .000001);
      for (const p of [
        { ...world.spawn, radius: 1.4 }, { ...world.bossSpawn, radius: 6.1 }, { ...world.exit, radius: 2.8 },
        ...world.shrines.map(s => ({ ...s, radius: 1.65 })),
        ...world.interactables.map(s => ({ ...s, radius: 1.5 })),
        ...world.obstacles.map(o => ({ ...o, radius: Math.max(.75, o.radius) + .45 })),
      ]) assert.ok(Math.hypot(x-p.x, z-p.z) + .000001 >= p.radius + radius);
    }
    const tiles = new Map<string, string>();
    for (const d of details) {
      const key = Math.floor(d.x) + ':' + Math.floor(d.z);
      assert.ok(!tiles.has(key) || tiles.get(key) === d.kind, 'wear and ornament do not overlap');
      tiles.set(key, d.kind);
    }
  }
});

test('wall fittings stay on existing faces or caps in every orientation and realm', () => {
  for (const chapter of CHAPTERS) for (const [dx, dz] of [[-1,0],[1,0],[0,-1],[0,1]]) {
    const rear = dx < 0 || dz < 0;
    const courses = rear ? 7 : 2;
    let total = 0;
    for (let edgeId = 0; edgeId < 70; edgeId++) {
      const edge = { x: 5, z: -5, dx, dz, courses, edgeId };
      const details = planBoundaryDetails(edge, chapter.biome, 19);
      assert.deepEqual(planBoundaryDetails(edge, chapter.biome, 19), details);
      assert.ok(details.length <= 5);
      if (rear && edgeId % 7 === 0) assert.equal(details.length, 0, 'clear buttresses');
      for (const d of details) {
        assert.ok([d.x, d.y, d.z, d.width, d.height, d.depth, d.yaw, d.roll, d.tint].every(Number.isFinite));
        assert.ok(d.width > 0 && d.height > 0 && d.depth > 0 && d.tint > 0 && d.tint <= 1);
        const normalOffset = (d.x - edge.x) * dx + (d.z - edge.z) * dz;
        if (rear) {
          assert.ok(Math.abs(normalOffset + .244) < .000001);
          const vertical = (Math.abs(Math.sin(d.roll)) * d.width + Math.abs(Math.cos(d.roll)) * d.height) / 2;
          assert.ok(d.y - vertical > .25 && d.y + vertical < courses * .27);
          const tangent = Math.abs((d.x - edge.x) * dz - (d.z - edge.z) * dx);
          const halfWidth = (Math.abs(Math.cos(d.roll)) * d.width + Math.abs(Math.sin(d.roll)) * d.height) / 2;
          assert.ok(tangent + halfWidth < .49);
        } else {
          assert.equal(normalOffset, 0);
          assert.ok(d.y - d.height / 2 >= courses * .27 - .0025);
          assert.ok(d.y + d.height / 2 < courses * .27 + .02);
        }
      }
      total += details.length;
    }
    assert.ok(total > 0 && total < BOUNDARY_DETAIL_LIMIT);
  }
});

test('floor details leave all eight authored pressure grates and their warning rings clear', () => {
  assert.equal(PRESSURE_DETAIL_CLEARANCE, .35);
  let sitesChecked = 0;
  for (const chapter of CHAPTERS) {
    const sites = pressureSites(chapter.id);
    sitesChecked += sites.length;
    for (const seed of [0, 17, 24601, 24602, 0xffffffff]) {
      const details = planSurfaceDetails(createWorld(chapter.id, seed), chapter.biome);
      for (const detail of details) {
        const c = Math.abs(Math.cos(detail.yaw)), s = Math.abs(Math.sin(detail.yaw));
        const ex = (c * detail.width + s * detail.depth) / 2;
        const ez = (s * detail.width + c * detail.depth) / 2;
        for (const site of sites) {
          assert.ok(Math.hypot(detail.x - site.x, detail.z - site.z) + .000001 >=
            site.radius + PRESSURE_DETAIL_CLEARANCE + Math.hypot(ex, ez), site.id);
        }
      }
    }
  }
  assert.equal(sitesChecked, 8);
});
