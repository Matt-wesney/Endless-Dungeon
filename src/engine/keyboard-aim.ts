import { hasLineOfSight } from '../core/navigation';
import type { Enemy, GameState, Vec2 } from '../game/types';

export const KEYBOARD_TARGET_RANGE = 12;

/** Presentation-side aim assistance only. Damage, collision, range and cooldown
 * are still resolved by the ordinary simulation InputFrame. */
export class KeyboardAim {
  private world: GameState['world'] | undefined;
  private selectedId: number | undefined;
  private direction: Vec2 | undefined;

  /** Input isolation releases a target, but does not forget facing. */
  release(): void { this.selectedId = undefined; }

  clear(): void {
    this.world = undefined;
    this.release();
    this.direction = undefined;
  }

  target(state: GameState): Enemy | undefined {
    if (state.phase !== 'playing' || this.world !== state.world || this.selectedId === undefined) return undefined;
    return state.enemies.find(enemy => enemy.id === this.selectedId && enemy.hp > 0);
  }

  update(state: GameState, movement: Vec2, cycle: boolean, release: boolean, visible: (enemy: Enemy) => boolean): Vec2 {
    if (this.world !== state.world) {
      this.clear();
      this.world = state.world;
    }
    if (state.phase !== 'playing') this.release();
    const player = state.player;
    const distance = (enemy: Enemy): number => Math.hypot(enemy.x - player.x, enemy.z - player.z);
    const eligible = (enemy: Enemy): boolean => enemy.hp > 0 && distance(enemy) <= KEYBOARD_TARGET_RANGE
      && visible(enemy) && hasLineOfSight(state.world, player, enemy, 0.18);
    const length = Math.hypot(movement.x, movement.z);
    if (length > 0.05) this.direction = { x: movement.x / length, z: movement.z / length };
    let target = this.target(state);
    if (target && !eligible(target)) target = undefined;
    if (state.phase !== 'playing' || release) target = undefined;
    else if (cycle) {
      const candidates = state.enemies.filter(eligible).sort((a, b) => distance(a) - distance(b) || a.id - b.id);
      const index = target ? candidates.findIndex(enemy => enemy.id === target!.id) : -1;
      target = candidates[(index + 1) % Math.max(1, candidates.length)];
    }
    this.selectedId = target?.id;
    if (target) return { x: target.x, z: target.z };
    const direction = this.direction ?? { x: Math.sin(player.angle), z: Math.cos(player.angle) };
    return { x: player.x + direction.x * 5, z: player.z + direction.z * 5 };
  }
}
