import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { distance } from '../src/core/math';
import { hasLineOfSight } from '../src/core/navigation';
import { CHAPTERS, TALENTS } from '../src/game/content';
import { GameEngine } from '../src/game/engine';
import { equipmentSet, equippedSetPieces, EQUIPMENT_SETS } from '../src/game/equipment-sets';
import { EMPTY_INPUT, type InputFrame, type Item, type Shrine } from '../src/game/types';

interface CampaignSnapshot { chapter: number; title: string; save: string }
interface CampaignFixtures {
  chapters: CampaignSnapshot[];
  openingCache: CampaignSnapshot | null;
  firstBoss: CampaignSnapshot | null;
  relicProcs: Record<string, number>;
}

function itemScore(item: Item | null): number {
  if (!item) return 0;
  const stats = item.stats;
  return (stats.damage ?? 0) * 3 + (stats.maxHp ?? 0) * 0.18 + (stats.armor ?? 0) * 1.4
    + (stats.critChance ?? 0) * 100 + (stats.manaRegen ?? 0) * 2 + (stats.moveSpeed ?? 0) * 50;
}

/**
 * This agent has perfect knowledge of nearby simulation state, but uses only ordinary input
 * and public equipment/talent/retry/transition actions. It never edits health, damage, positions,
 * enemies, objective flags, or rewards. It is a progression regression, not a human balance study.
 * To export the same journey for browser review, run from the repository root:
 * ED_EXPORT_CAMPAIGN_FIXTURES=1 node --import tsx --test tests/simulation-campaign.test.ts
 */
const campaignSeeds = process.env.ED_CAMPAIGN_SEED !== undefined || process.env.ED_EXPORT_CAMPAIGN_FIXTURES === '1'
  ? [Number(process.env.ED_CAMPAIGN_SEED ?? 84021)] : [84021, 1937, 20261208];
for (const seed of campaignSeeds) test(`an ordinary-action agent completes and saves the full seven-chapter campaign (seed ${seed})`, { timeout: 60_000 }, context => {
  const preferSet = seed !== 84021;
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff, 'Campaign seed must be a uint32');
  const game = new GameEngine(seed);
  game.startNew();
  const fixtures: CampaignFixtures | null = process.env.ED_EXPORT_CAMPAIGN_FIXTURES === '1'
    ? { chapters: [], openingCache: null, firstBoss: null, relicProcs: {} } : null;
  let wardTarget: Shrine | null = null;
  let nextManagement = 0;
  let chapterStart = 0;
  let chapterDeaths = 0;
  let combatTargetId: number | null = null;
  const chapters: { chapter: number; seconds: number; deaths: number; level: number }[] = [];
  const acquisition: Record<string, number> = {};
  let firstFullSet: number | null = null, finalBellCasts = 0, peakPack = 0, salvages = 0;

  for (let frame = 0; frame < 1200 * 60; frame++) {
    const state = game.state;
    const player = state.player;
    peakPack = Math.max(peakPack, player.inventory.length);
    for (const item of player.inventory) if (equipmentSet(item)) acquisition[item.wearableId!] ??= state.chapter + 1;
    if (equippedSetPieces(player.equipment, EQUIPMENT_SETS[0]!).length === 3) firstFullSet ??= state.chapter + 1;
    if (fixtures) {
      if (state.phase === 'playing' && !fixtures.chapters.some(snapshot => snapshot.chapter === state.chapter + 1)) {
        fixtures.chapters.push({ chapter: state.chapter + 1, title: CHAPTERS[state.chapter]!.title, save: game.serialize() });
      }
      if (!fixtures.openingCache && state.chapter === 0 && state.discovery.cacheIds.includes('c1-cache-reliquary')) {
        fixtures.openingCache = { chapter: 1, title: 'Ilyra’s Reliquary claimed', save: game.serialize() };
      }
      if (!fixtures.firstBoss && state.chapter === 0 && state.objective.bossAwake) {
        fixtures.firstBoss = { chapter: 1, title: 'Bellkeeper Veyr awakened', save: game.serialize() };
      }
    }
    if (state.phase === 'dead') {
      chapterDeaths++;
      assert.ok(chapterDeaths <= 15, `Chapter ${state.chapter + 1} repeatedly defeated the ordinary-action agent`);
      game.restartCheckpoint();
      wardTarget = null;
      combatTargetId = null;
    }
    if (state.phase === 'chapter-complete' || state.phase === 'victory') {
      chapters.push({ chapter: state.chapter + 1, seconds: Math.round(state.time - chapterStart), deaths: chapterDeaths, level: player.level });
      chapterStart = state.time; chapterDeaths = 0; wardTarget = null; combatTargetId = null;
      if (state.phase === 'victory') break;
      assert.equal(game.advanceChapter(), true);
      continue;
    }

    if (state.time > nextManagement) {
      nextManagement = state.time + 1;
      for (const slot of ['weapon', 'helmet', 'armor', 'boots', 'relic'] as const) {
        const choices = player.inventory.filter(item => item.slot === slot).sort((a, b) => itemScore(b) - itemScore(a));
        const setPiece = preferSet && choices.find(item => equipmentSet(item));
        if (setPiece) { if (player.equipment[slot]?.id !== setPiece.id) game.equipItem(setPiece.id); }
        else if (choices[0] && itemScore(choices[0]) > itemScore(player.equipment[slot])) game.equipItem(choices[0].id);
      }
      for (const item of [...player.inventory]) {
        if (player.inventory.length > 28 && !Object.values(player.equipment).some(equipped => equipped?.id === item.id) && game.salvageItem(item.id)) salvages++;
      }
      const priorities = ['tempered-edge', 'iron-vow', 'conflagration', 'rekindling', 'executioner', 'mercy', 'afterimage', 'deep-coal', 'light-step'];
      while (player.talentPoints > 0) {
        const id = priorities.find(candidate => (player.talents[candidate] ?? 0) < TALENTS.find(talent => talent.id === candidate)!.maxRank);
        if (!id || !game.spendTalent(id)) break;
      }
    }

    if (!wardTarget || wardTarget.activated) {
      wardTarget = state.world.shrines.filter(shrine => !shrine.activated)
        .sort((a, b) => distance(player.x, player.z, a.x, a.z) - distance(player.x, player.z, b.x, b.z))[0] ?? null;
    }
    const discovery = state.world.interactables.filter(object => !object.used)
      .sort((a, b) => distance(player.x, player.z, a.x, a.z) - distance(player.x, player.z, b.x, b.z))[0];
    const destination = state.objective.bossDefeated ? state.world.exit : discovery ?? wardTarget ?? state.world.bossSpawn;
    const nearby = state.enemies.filter(enemy => enemy.hp > 0 && distance(enemy.x, enemy.z, player.x, player.z) < 13)
      .sort((a, b) => distance(a.x, a.z, player.x, player.z) - distance(b.x, b.z, player.x, player.z));
    // Commit to a visible encounter until it resolves. Re-selecting at a radius boundary can
    // oscillate between an optional destination and an enemy on the far side of a causeway.
    const target = state.enemies.find(enemy => enemy.id === combatTargetId && enemy.hp > 0)
      ?? nearby.find(enemy => hasLineOfSight(state.world, player, enemy, 0.12));
    combatTargetId = target?.id ?? null;
    const targetDistance = target ? distance(player.x, player.z, target.x, target.z) : Infinity;
    const input: InputFrame = {
      ...EMPTY_INPUT, aimX: target?.x ?? destination.x, aimZ: target?.z ?? destination.z,
      potion: player.hp < player.maxHp * 0.48,
      moveTarget: target && targetDistance > 2 ? target : target ? { x: player.x, z: player.z } : destination,
      interact: distance(player.x, player.z, destination.x, destination.z) < 2.8 && frame % 20 === 0,
    };
    if (target) {
      input.attack = targetDistance < 3;
      input.lance = targetDistance < 11 && hasLineOfSight(state.world, player, target, 0.1);
      input.nova = targetDistance < 4 && (nearby.filter(enemy => distance(enemy.x, enemy.z, player.x, player.z) < 4).length >= 3 || target.boss);
    }

    const dangers = state.effects.filter(effect => effect.hostile
      && ((effect.damage > 0 && effect.delay < 0.65) || (effect.kind === 'telegraph' && effect.delay < 0.3))
      && distance(player.x, player.z, effect.x, effect.z) < effect.radius + 0.65
      && distance(player.x, player.z, effect.x, effect.z) > Math.max(0, effect.innerRadius - 0.65));
    if (dangers.length) {
      let best: { dx: number; dz: number; value: number } | null = null;
      for (let i = 0; i < 16; i++) {
        const angle = i * Math.PI / 8;
        const dx = Math.sin(angle); const dz = Math.cos(angle);
        const travel = player.cooldowns.dodge <= 0 ? 4.5 : 2.4;
        const point = { x: player.x + dx * travel, z: player.z + dz * travel };
        if (!hasLineOfSight(state.world, player, point, player.radius)) continue;
        let value = 0;
        for (const danger of dangers) {
          const d = distance(point.x, point.z, danger.x, danger.z);
          value += d > danger.radius + 1 ? 10 : d < danger.innerRadius - 1 ? 12 : -10 + d - danger.radius;
        }
        value -= nearby.reduce((sum, enemy) => sum + Math.max(0, 2 - distance(point.x, point.z, enemy.x, enemy.z)), 0) * 3;
        if (!best || value > best.value) best = { dx, dz, value };
      }
      if (best) {
        input.moveX = best.dx; input.moveZ = best.dz; input.moveTarget = undefined;
        input.dodge = player.cooldowns.dodge <= 0;
      }
    }
    game.tick(1 / 60, input);
    const events = game.drainEvents();
    finalBellCasts += events.filter(event => event.type === 'cast' && event.kind === 'nova' && event.itemSet === 'last-vigil').length;
    if (fixtures) for (const event of events) {
      if (event.type === 'relic' && event.kind) fixtures.relicProcs[event.kind] = (fixtures.relicProcs[event.kind] ?? 0) + 1;
    }
  }

  assert.equal(game.state.phase, 'victory', `Agent stalled in chapter ${game.state.chapter + 1} with ${game.state.objective.seals} wards`);
  assert.equal(game.state.stats.chaptersCleared, 7);
  assert.equal(game.state.stats.sealsBound, 21);
  assert.equal(game.state.discovery.memoryIds.length, 14);
  assert.equal(game.state.discovery.cacheIds.length, 7);
  assert.ok(game.state.stats.kills >= 150);
  assert.ok(game.state.stats.itemsFound > 0);
  assert.ok(game.state.stats.damageTaken > 0);
  assert.ok(game.state.player.level > 10);
  const restored = new GameEngine(1);
  assert.equal(restored.loadSave(game.serialize()), true);
  assert.equal(restored.state.phase, 'victory');
  context.diagnostic(`Ordinary-action campaign trace (seed ${seed}): ${JSON.stringify(chapters)}`);
  context.diagnostic(`Set progression (seed ${seed}): ${JSON.stringify({ acquisition, firstFullSet, finalBellCasts, peakPack, salvages })}`);
  if (preferSet) {
    assert.equal(Object.keys(acquisition).length, 3, 'collect all set pieces during ordinary progression');
    assert.ok(firstFullSet !== null && finalBellCasts > 0, 'use The Final Bell in actual combat');
  }

  // Export is opt-in, observes the successful regression, and never alters its inputs or state.
  if (fixtures) {
    assert.equal(fixtures.chapters.length, 7, 'Fixture export must include every chapter entry');
    assert.ok(fixtures.openingCache, 'The opening relic must have been earned through ordinary actions');
    assert.ok(fixtures.firstBoss, 'The Bellkeeper must have awakened through three bound wards');
    const validations = [...fixtures.chapters, fixtures.openingCache, fixtures.firstBoss].map(snapshot => {
      const restored = new GameEngine(1);
      assert.equal(restored.loadSave(snapshot.save), true, `Review fixture must load: ${snapshot.title}`);
      const state = restored.state;
      return {
        chapter: snapshot.chapter, title: snapshot.title, phase: state.phase,
        x: state.player.x, z: state.player.z, seals: state.objective.seals, bossAwake: state.objective.bossAwake,
        memories: state.discovery.memoryIds.length, caches: state.discovery.cacheIds.length, relic: state.player.equipment.relic?.power,
      };
    });
    const trace = {
      seed, chapters, stats: game.state.stats, memories: game.state.discovery.memoryIds.length,
      caches: game.state.discovery.cacheIds.length, relicProcs: fixtures.relicProcs,
      finalLevel: game.state.player.level, seconds: game.state.time, validations,
    };
    const directory = new URL('../artifacts/', import.meta.url);
    mkdirSync(directory, { recursive: true });
    const files: [string, unknown][] = [
      ['production-chapter-saves.json', fixtures.chapters],
      ['production-opening-cache-save.json', fixtures.openingCache],
      ['production-first-boss-save.json', fixtures.firstBoss],
      ['production-victory-save.json', { save: game.serialize() }],
      ['production-campaign-trace.json', trace],
    ];
    for (const [name, value] of files) writeFileSync(new URL(name, directory), `${JSON.stringify(value, null, 2)}\n`);
    context.diagnostic('Exported five validated ordinary-action campaign review fixtures to artifacts/');
  }
});
