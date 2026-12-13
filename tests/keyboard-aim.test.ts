import assert from 'node:assert/strict';
import test from 'node:test';
import { KeyboardAim, KEYBOARD_TARGET_RANGE } from '../src/engine/keyboard-aim';
import { GameEngine } from '../src/game/engine';
import type { Enemy, GameState, Vec2 } from '../src/game/types';

const still = { x: 0, z: 0 };
const visible = () => true;
function enemy(id: number, x: number, z: number): Enemy {
  return { id, x, z, angle: 0, radius: 0.44, hp: 43, maxHp: 43, hurtTimer: 0, attackTimer: 0,
    kind: 'husk', name: 'Guardian ' + id, elite: false, boss: false, damage: 9, speed: 2.55,
    cooldown: 1, windup: 0, stun: 0, spawnX: x, spawnZ: z, phase: 1, pattern: 0, mode: 'idle' };
}
function fixture(): GameState {
  const game = new GameEngine(71931);
  game.startNew();
  const state = game.state;
  Object.assign(state.player, { x: 0, z: 0, angle: Math.PI });
  state.world.rooms = [{ id: 'aim-room', kind: 'nave', x: 0, z: 0, w: 40, d: 40 }];
  state.world.obstacles = [];
  state.enemies = [enemy(3, 4, 0), enemy(2, 0, -4), enemy(5, 0, -8)];
  return state;
}
function cycle(aim: KeyboardAim, state: GameState): Vec2 { return aim.update(state, still, true, false, visible); }

test('keyboard target cycles nearest first, breaks ties by identity, wraps, and never mutates enemy order', () => {
  const state = fixture(), aim = new KeyboardAim();
  assert.deepEqual(cycle(aim, state), { x: 0, z: -4 });
  assert.equal(aim.target(state)?.id, 2);
  assert.equal(cycle(aim, state).x, 4);
  assert.equal(aim.target(state)?.id, 3);
  cycle(aim, state); assert.equal(aim.target(state)?.id, 5);
  cycle(aim, state); assert.equal(aim.target(state)?.id, 2);
  assert.deepEqual(state.enemies.map(entry => entry.id), [3, 2, 5]);
});

test('selection excludes dead, off-screen, distant and occluded enemies', () => {
  const state = fixture(), aim = new KeyboardAim();
  state.enemies = [enemy(1, 0, -2), enemy(2, 2, 0), enemy(3, -3, 0),
    enemy(4, 0, KEYBOARD_TARGET_RANGE + 1), enemy(5, 0, 6), enemy(6, 5, 0)];
  state.enemies[0]!.hp = 0;
  state.world.obstacles.push({ id: 'pillar', kind: 'pillar', x: -1.5, z: 0, radius: 0.6 });
  aim.update(state, still, true, false, entry => entry.id !== 2 && entry.id !== 6);
  assert.equal(aim.target(state)?.id, 5);
});

test('a lock tracks live coordinates, survives movement and clears without automatic reacquisition', () => {
  const state = fixture(), aim = new KeyboardAim();
  cycle(aim, state);
  const selected = state.enemies[1]!;
  selected.x = 1;
  assert.deepEqual(aim.update(state, { x: 1, z: 0 }, false, false, visible), { x: 1, z: -4 });
  selected.hp = 0;
  assert.deepEqual(aim.update(state, still, false, false, visible), { x: 5, z: 0 });
  assert.equal(aim.target(state), undefined);
  cycle(aim, state); assert.equal(aim.target(state)?.id, 3);
  state.world.obstacles.push({ id: 'pillar', kind: 'pillar', x: 2, z: 0, radius: 0.6 });
  aim.update(state, still, false, false, visible);
  assert.equal(aim.target(state), undefined);
});

test('release, pause, out-of-range, off-screen and world replacement invalidate a lock', () => {
  const state = fixture(), aim = new KeyboardAim();
  cycle(aim, state);
  aim.update(state, { x: 0, z: 1 }, true, true, visible);
  assert.equal(aim.target(state), undefined, 'release wins a simultaneous cycle');
  cycle(aim, state);
  aim.update(state, still, false, false, () => false);
  assert.equal(aim.target(state), undefined);
  cycle(aim, state);
  state.enemies[1]!.z = -KEYBOARD_TARGET_RANGE - 1;
  aim.update(state, still, false, false, visible);
  assert.equal(aim.target(state), undefined);
  cycle(aim, state);
  state.phase = 'paused';
  aim.update(state, still, true, false, visible);
  state.phase = 'playing';
  assert.equal(aim.target(state), undefined);
  cycle(aim, state);
  state.world = { ...state.world };
  assert.equal(aim.target(state), undefined);
  aim.update(state, still, false, false, visible);
  assert.equal(aim.target(state), undefined);
  cycle(aim, state); aim.clear();
  assert.equal(aim.target(state), undefined);
});

test('unlocked keyboard aim follows the last nonzero movement rather than a stale cursor', () => {
  const state = fixture(), aim = new KeyboardAim();
  const point = aim.update(state, { x: 2, z: -2 }, false, false, visible);
  assert.ok(Math.abs(point.x - 5 / Math.SQRT2) < 1e-9);
  assert.ok(Math.abs(point.z + 5 / Math.SQRT2) < 1e-9);
  state.player.x = 1;
  assert.deepEqual(aim.update(state, still, false, false, visible), { x: 1 + point.x, z: point.z });
});

test('releasing a lock during input isolation preserves movement-facing until a new world', () => {
  const state = fixture(), aim = new KeyboardAim();
  aim.update(state, { x: 1, z: 0 }, true, false, visible);
  assert.ok(aim.target(state));
  aim.release();
  assert.equal(aim.target(state), undefined);
  state.phase = 'paused';
  aim.update(state, still, false, false, visible);
  state.phase = 'playing';
  assert.deepEqual(aim.update(state, still, false, false, visible), { x: 5, z: 0 });
  state.world = { ...state.world };
  const fallback = aim.update(state, still, false, false, visible);
  assert.ok(Math.abs(fallback.x) < 1e-9 && Math.abs(fallback.z + 5) < 1e-9);
});
