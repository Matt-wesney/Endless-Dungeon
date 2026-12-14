import { distance } from '../core/math';
import { hasLineOfSight } from '../core/navigation';
import { FLASK_REFILL_COST, INVENTORY_CAPACITY } from './content';
import type { GameState, InteractionPrompt, Shrine } from './types';

function shrinePrompt(state: GameState, shrine: Shrine): InteractionPrompt {
  const player = state.player;
  const prompt: InteractionPrompt = { id: shrine.id, kind: 'shrine', x: shrine.x, z: shrine.z, name: shrine.name, action: shrine.activated ? 'Refill flasks' : 'Bind ward', canUse: true };
  const danger = state.enemies.some(enemy => enemy.hp > 0 && distance(enemy.x, enemy.z, shrine.x, shrine.z) < (shrine.activated ? 8 : 7));
  if (danger) { prompt.canUse = false; prompt.reason = 'Clear the ward’s guardians'; }
  else if (shrine.activated) {
    prompt.cost = FLASK_REFILL_COST;
    if (player.potions >= player.maxPotions) { prompt.canUse = false; prompt.reason = 'Flasks full · checkpoint bound'; }
    else if (player.gold < FLASK_REFILL_COST) { prompt.canUse = false; prompt.reason = `Requires ${FLASK_REFILL_COST} gold`; }
  }
  return prompt;
}

export function getFlaskRefillPrompt(state: GameState): InteractionPrompt | null {
  const player = state.player;
  const shrine = state.world.shrines.filter(entry => entry.activated && distance(entry.x, entry.z, player.x, player.z) <= 3 && hasLineOfSight(state.world, player, entry, 0.1))
    .sort((a, b) => distance(a.x, a.z, player.x, player.z) - distance(b.x, b.z, player.x, player.z))[0];
  return shrine ? shrinePrompt(state, shrine) : null;
}

/** A single authoritative context selection serves both the E action and its UI prompt. */
export function getInteraction(state: GameState): InteractionPrompt | null {
  const player = state.player;
  const candidates: InteractionPrompt[] = [];
  for (const object of state.world.interactables) {
    const d = distance(object.x, object.z, player.x, player.z);
    const collider = state.world.obstacles.find(obstacle => obstacle.id === object.id);
    const offset = collider ? collider.radius + 0.15 : 0;
    const edge = d > 0 ? { x: object.x + (player.x - object.x) / d * offset, z: object.z + (player.z - object.z) / d * offset } : object;
    if (object.used || d > object.radius || !hasLineOfSight(state.world, player, edge, 0.1)) continue;
    const prompt: InteractionPrompt = { id: object.id, kind: object.kind, x: object.x, z: object.z, name: object.name, action: object.kind === 'memory' ? 'Remember' : 'Open reliquary', canUse: true };
    if (object.kind === 'cache') {
      const guardian = state.enemies.find(enemy => enemy.hp > 0 && !!enemy.encounterId && object.guardEncounterIds.includes(enemy.encounterId));
      const nearby = state.enemies.some(enemy => enemy.hp > 0 && distance(enemy.x, enemy.z, object.x, object.z) < 6);
      if (guardian) { prompt.canUse = false; prompt.reason = `Defeat ${guardian.name}`; }
      else if (nearby) { prompt.canUse = false; prompt.reason = 'Clear nearby enemies'; }
      else if (player.inventory.length >= INVENTORY_CAPACITY) { prompt.canUse = false; prompt.reason = 'Make room in your pack'; }
    }
    candidates.push(prompt);
  }
  for (const shrine of state.world.shrines) {
    if (distance(shrine.x, shrine.z, player.x, player.z) > 3 || !hasLineOfSight(state.world, player, shrine, 0.1)) continue;
    candidates.push(shrinePrompt(state, shrine));
  }
  const exit = state.world.exit;
  if (distance(exit.x, exit.z, player.x, player.z) <= 3 && hasLineOfSight(state.world, player, exit, 0.1)) {
    const reward = state.loot.find(drop => drop.bossWeapon && drop.item);
    const full = Boolean(reward && player.inventory.length >= INVENTORY_CAPACITY);
    candidates.push({ id: 'exit', kind: 'exit', x: exit.x, z: exit.z, name: 'The Ember Gate',
      action: reward ? (state.chapter === 6 ? 'Recover weapon & release Vesper' : 'Recover weapon & descend') : state.chapter === 6 ? 'Release Vesper' : 'Descend',
      canUse: exit.active && !full,
      ...(!exit.active ? { reason: 'Defeat the chapter’s keeper' } : full ? { reason: 'Make room for the keeper’s legendary weapon' } : reward ? { reason: 'Unclaimed legendary weapon will be recovered' } : {}) });
  }
  return candidates.sort((a, b) => distance(a.x, a.z, player.x, player.z) - distance(b.x, b.z, player.x, player.z))[0] ?? null;
}
