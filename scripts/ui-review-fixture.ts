import assert from 'node:assert/strict';
import { CHAPTERS, MEMORIES } from '../src/game/content';
import { GameEngine } from '../src/game/engine';
import type { SavePayload } from '../src/game/save';
import { STARTER_ITEMS } from '../src/game/starter-items';
import { createWorld } from '../src/game/world';
import { LEGENDARY_POTIONS, makeLegendaryPotion } from '../src/game/legendary-potions';

// A deliberately constructed UI fixture, not earned campaign progress. The real
// decoder/load path must accept it before a browser is allowed to use it.
const game = new GameEngine(172);
game.startNew();
const saved: SavePayload = JSON.parse(game.serialize());
saved.player.level = 2;
saved.player.talentPoints = 1;
saved.discovery.memoryIds = MEMORIES.filter(memory => memory.chapter === 0).map(memory => memory.id);
for (const definition of STARTER_ITEMS) {
  saved.player.inventory.push({
    id: `ui-review-${definition.id}`, assetId: definition.id, name: definition.name,
    description: definition.description, slot: definition.slot,
    rarity: definition.id === 'banked-coal' ? 'rare' : 'common', level: 1,
    stats: { ...definition.stats }, locked: false,
  });
}
const save = JSON.stringify(saved);
assert.equal(new GameEngine(42).loadSave(save), true, 'UI fixture must pass the production checkpoint validator');
// A separate validated history fixture exercises the title Chronicle without
// replacing the initialized world or claiming an earned three-chapter journey.
const archive = structuredClone(saved);
const archiveWorld = createWorld(2, archive.seed);
archive.chapter = 2;
archive.phase = 'chapter-complete';
archive.enemies = [];
archive.activatedShrines = archiveWorld.shrines.map(shrine => shrine.id);
archive.bossAwake = true;
archive.bossDefeated = true;
archive.checkpoint = { x: archiveWorld.shrines[0]!.x, z: archiveWorld.shrines[0]!.z };
archive.discovery = { currentRegionId: '', visitedRegionIds: [], cacheIds: [], memoryIds: MEMORIES.filter(memory => memory.chapter <= 2).map(memory => memory.id) };
const archiveSave = JSON.stringify(archive);
assert.equal(new GameEngine(43).loadSave(archiveSave), true, 'title history fixture must pass the complete checkpoint validator');
const flaskSave = structuredClone(saved);
flaskSave.player.inventory = flaskSave.player.inventory.filter(item => item.id === flaskSave.player.equipment.weapon);
for (const potion of LEGENDARY_POTIONS) {
  flaskSave.player.inventory.push(makeLegendaryPotion(potion, 2, `ui-review-${potion.id}`));
}
const flaskCheckpoint = JSON.stringify(flaskSave);
assert.ok(new GameEngine(44).loadSave(flaskCheckpoint));
console.log(JSON.stringify({ flaskCheckpoint, flasks: LEGENDARY_POTIONS.map(potion => ({ id: potion.id, name: potion.name, chapter: potion.chapter, role: potion.role })), save, chapterTitle: CHAPTERS[0]!.title,
  memories: MEMORIES.filter(memory => saved.discovery.memoryIds.includes(memory.id)).map(memory => ({ id: memory.id, title: memory.title })),
  archive: { save: archiveSave, chapter: 2, revelation: CHAPTERS[2]!.revelation, memories: MEMORIES.filter(memory => archive.discovery.memoryIds.includes(memory.id)).map(memory => ({ id: memory.id, title: memory.title })) },
}));
