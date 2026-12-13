import assert from 'node:assert/strict';
import { GameEngine } from '../src/game/engine';
import { deriveStats } from '../src/game/progression';
import { isWalkable, hasLineOfSight } from '../src/core/navigation';

const game = new GameEngine(71931);
game.startNew();
const state = game.state, player = state.player;
const foes = state.enemies.filter(enemy => enemy.kind === 'husk').slice(0, 2);
assert.equal(foes.length, 2);
for (const [index, enemy] of foes.entries()) {
  const point = { x: player.x + (index === 0 ? -2.8 : 2.8), z: player.z - 5.0 };
  assert.ok(isWalkable(state.world, point.x, point.z, enemy.radius));
  assert.ok(hasLineOfSight(state.world, player, point, 0.18));
  Object.assign(enemy, point, { spawnX: point.x, spawnZ: point.z });
}
state.enemies = foes;
// A durable fixture tolerates software-rendered CI without disabling damage.
player.level = 15; deriveStats(player); player.hp = player.maxHp;
const save = game.serialize();
const loaded = new GameEngine(1);
assert.ok(loaded.loadSave(save), 'target review uses a genuinely validated checkpoint');
console.log(JSON.stringify({ save, ids: foes.map(enemy => enemy.id) }));
