import type { RelicPowerId, Room, Vec2, WorldLayout, WorldRegion } from './types';
import { distance, Random } from '../core/math';
import { MEMORIES } from './content';

type RoomSpec = [Room['kind'], number, number, number, number];
const LAYOUTS: readonly (readonly RoomSpec[])[] = [
  [['entrance', 0, 25, 14, 14], ['nave', 0, 11, 18, 22], ['crossing', 0, -3, 42, 12], ['side', -18, -4, 14, 18], ['side', 18, -4, 14, 18], ['corridor', 0, -16, 12, 18], ['sanctum', 0, -29, 28, 18], ['entrance', 0, 41, 20, 18], ['corridor', 0, 33, 10, 14], ['corridor', -17, 17, 18, 6], ['side', -30, 17, 14, 14]],
  [['entrance', 0, 25, 14, 12], ['nave', 0, 11, 14, 20], ['crossing', 0, 0, 38, 10], ['side', -16, -8, 12, 26], ['side', 16, -8, 12, 26], ['crossing', 0, -18, 38, 10], ['sanctum', 0, -29, 24, 18]],
  [['entrance', 0, 26, 14, 12], ['nave', 0, 12, 16, 22], ['crossing', 0, 0, 44, 10], ['side', -18, 0, 14, 18], ['side', 18, -5, 14, 24], ['crossing', 8, -15, 28, 10], ['corridor', 0, -18, 10, 18], ['sanctum', 0, -28, 30, 18]],
  [['entrance', 0, 25, 14, 12], ['nave', 0, 2, 10, 40], ['side', -14, 11, 22, 14], ['side', 14, 11, 22, 14], ['crossing', 0, -13, 46, 12], ['side', -19, -13, 12, 18], ['side', 19, -13, 12, 18], ['corridor', 0, -21, 10, 16], ['sanctum', 0, -30, 28, 18]],
  [['entrance', 0, 25, 14, 14], ['nave', -6, 12, 20, 20], ['corridor', 10, 12, 20, 8], ['side', 20, 5, 12, 22], ['crossing', 0, -5, 44, 10], ['side', -18, -10, 14, 20], ['corridor', 0, -17, 10, 24], ['sanctum', 0, -30, 30, 18]],
  [['entrance', 0, 26, 12, 12], ['nave', 0, 13, 16, 20], ['crossing', 0, 0, 44, 10], ['side', -18, -8, 12, 24], ['side', 18, -8, 12, 24], ['crossing', 0, -16, 44, 8], ['corridor', 0, -23, 10, 14], ['sanctum', 0, -31, 28, 18]],
  [['entrance', 0, 26, 16, 12], ['nave', 0, 12, 20, 24], ['crossing', 0, -2, 46, 12], ['side', -20, -5, 12, 20], ['side', 20, -5, 12, 20], ['corridor', 0, -17, 14, 22], ['sanctum', 0, -31, 34, 22]],
];

const REGION_NAMES: readonly (readonly string[])[] = [
  ['Narthex of Ash', 'The Broken Nave', 'Memorial Transept', 'Chapel of the Nameless', 'The Cantor’s Walk', 'Veyr’s Procession', 'The Silent Belfry', 'The Last Hearth', 'Pilgrim’s Steps', 'The Keeper’s Passage', 'Ilyra’s Reliquary'],
  ['The Dry Landing', 'Hall of Erased Names', 'The Lower Causeway', 'The Inkbound Stacks', 'The Bronze Index', 'The Upper Causeway', 'The Drowned Scriptorium'],
  ['The Cold Gantry', 'The Furnace Roster', 'Iron Crossing', 'The Quenched Crucible', 'The Saint’s Workshop', 'The Exhaust Gallery', 'The Furnace Throat', 'The Unresting Heart'],
  ['The Mourner’s Landing', 'The Processional Spine', 'The Waiting Chamber', 'The Regent’s Treasury', 'Court of Quiet Bones', 'The Unfinished Graves', 'The Silvered Vault', 'The Last Procession', 'The Regent’s Court'],
  ['The Garden Gate', 'The Split Masonry', 'The Root Bridge', 'The Sunless Orchard', 'The Living Crossing', 'The Seedbed', 'The Green Throat', 'The Mother’s Bower'],
  ['The Fallen Watch', 'The Meridian Hall', 'The Lower Firmament', 'The Moonless Treasury', 'The Empty Observatory', 'The Star Bridge', 'The Sentinel’s Approach', 'The False Heaven'],
  ['The Last Petition', 'The Gilded Aisle', 'The Sevenfold Crossing', 'The King’s Reliquary', 'The Hall of Promises', 'The Final Procession', 'The Hollow Throne'],
];
const LOCAL_REGION_SUBTITLES: Readonly<Record<number, readonly string[]>> = {
  1: ['Dry ground · The last surviving entry record', 'Leaking census drains · Leave marked ground', 'Open crossing · Watch ranged threats', 'Inkbound sluice · The erased names', 'Bronze outlet · A guarded reliquary', 'Upper drains · Space to evade', 'The Archivist · Move between volleys'],
  2: ['Cold iron · A moment before the heat', 'Roster exhaust · Watch the floor grates', 'Open gantries · Make room to evade', 'Quenched vents · Do not linger', 'Workshop exhaust · A guarded relic', 'Relief valves · Watch their warning rings', 'The furnace throat · Prepare for heavy slams', 'The Saint · Strike between the breaths'],
};
const MEMORY_POSITIONS: readonly (readonly Vec2[])[] = [
  [{ x: -5, z: 43 }, { x: -30, z: 21 }],
  [{ x: -4, z: 27 }, { x: -19, z: -5 }],
  [{ x: -4, z: 27 }, { x: -21, z: -4 }],
  [{ x: -4, z: 27 }, { x: -20, z: 12 }],
  [{ x: -4, z: 27 }, { x: -22, z: -5 }],
  [{ x: -3, z: 28 }, { x: 20, z: -3 }],
  [{ x: -5, z: 28 }, { x: 23, z: -3 }],
];
const CACHE_POSITIONS: readonly Vec2[] = [{ x: -32, z: 14 }, { x: 19, z: -5 }, { x: 22, z: -2 }, { x: 20, z: 12 }, { x: 22, z: 9 }, { x: -20, z: -5 }, { x: -23, z: -3 }];
const CACHE_GUARDIANS = ['Sister Ilyra, the Unburied', 'The Inkbound Notary', 'Master of the Seventh Shift', 'The Regent’s Treasurer', 'The Orchard’s Last Keeper', 'The Moonless Astrologer', 'Keeper of the King’s Regrets'] as const;
const CACHE_POWERS: readonly RelicPowerId[] = ['nova-echo', 'ember-trail', 'lance-chain', 'nova-echo', 'ember-trail', 'lance-chain', 'nova-echo'];

export function regionAt(world: WorldLayout, point: Vec2): WorldRegion | undefined {
  // The narrowest containing space owns overlapping thresholds, making the route naming deterministic.
  const room = world.rooms.filter(entry => Math.abs(point.x - entry.x) <= entry.w / 2 && Math.abs(point.z - entry.z) <= entry.d / 2)
    .sort((a, b) => a.w * a.d - b.w * b.d)[0];
  return world.regions.find(region => region.id === room?.regionId);
}
const SEALS: readonly (readonly Vec2[])[] = [
  [{ x: -18, z: -7 }, { x: 18, z: -7 }, { x: 0, z: -17 }],
  [{ x: -16, z: -12 }, { x: 16, z: -12 }, { x: 0, z: -19 }],
  [{ x: -19, z: 2 }, { x: 19, z: -11 }, { x: -8, z: -26 }],
  [{ x: -19, z: -15 }, { x: 19, z: -15 }, { x: 0, z: 3 }],
  [{ x: 20, z: 1 }, { x: -19, z: -14 }, { x: 0, z: -19 }],
  [{ x: -18, z: -11 }, { x: 18, z: -11 }, { x: 0, z: -17 }],
  [{ x: -20, z: -10 }, { x: 20, z: -10 }, { x: 0, z: -18 }],
];

/** Authored spatial grammar with seeded dressing; generation never invents disconnected rooms. */
export function createWorld(chapter: number, seed: number): WorldLayout {
  const rooms: Room[] = LAYOUTS[chapter]!.map(([kind, x, z, w, d], index) => ({ id: `room-${chapter}-${index}`, kind, x, z, w, d, regionId: `c${chapter + 1}-region-${index}` }));
  const sanctum = rooms.find(room => room.kind === 'sanctum')!;
  const spawn = { x: 0, z: chapter === 0 ? 43 : 25 };
  const bossSpawn = { x: 0, z: sanctum.z };
  const world: WorldLayout = {
    chapter, seed, rooms, spawn, bossSpawn,
    exit: { x: 0, z: sanctum.z - sanctum.d / 2 + 3, active: false },
    bounds: {
      minX: Math.min(...rooms.map(room => room.x - room.w / 2)), maxX: Math.max(...rooms.map(room => room.x + room.w / 2)),
      minZ: Math.min(...rooms.map(room => room.z - room.d / 2)), maxZ: Math.max(...rooms.map(room => room.z + room.d / 2)),
    },
    shrines: SEALS[chapter]!.map((position, index) => ({ ...position, id: `seal-${index}`, name: ['Ward of Memory', 'Ward of Sacrifice', 'Ward of Silence'][index]!, activated: false })),
    obstacles: [], encounters: [], regions: [], interactables: [],
  };
  world.regions = rooms.map((room, index) => ({
    id: room.regionId!, name: REGION_NAMES[chapter]![index]!, x: room.x, z: room.z, roomIds: [room.id],
    kind: chapter === 0 && index === 7 ? 'sanctuary' : chapter === 0 && index === 10 ? 'treasure' : room.kind === 'sanctum' ? 'boss' : room.kind === 'corridor' ? 'passage' : 'combat',
    subtitle: chapter === 0 && index === 7 ? 'A final warmth before the descent' : chapter === 0 && index === 10 ? 'Optional guardian · A forgotten relic' : LOCAL_REGION_SUBTITLES[chapter]?.[index] ?? (room.kind === 'sanctum' ? 'The keeper of the Ember Seal' : 'Beneath the buried city'),
  }));
  const memories = MEMORIES.filter(memory => memory.chapter === chapter);
  memories.forEach((memory, index) => world.interactables.push({ id: memory.id, kind: 'memory', memoryId: memory.id, ...MEMORY_POSITIONS[chapter]![index]!, name: memory.title, description: 'A fragment of Vesper’s past. Remember it in your journal.', radius: 2.5, used: false }));
  const cachePosition = CACHE_POSITIONS[chapter]!;
  world.interactables.push({
    id: `c${chapter + 1}-cache-reliquary`, kind: 'cache', ...cachePosition,
    name: chapter === 0 ? 'Ilyra’s Reliquary' : chapter === 1 ? 'The Notary’s Strongbox' : chapter === 2 ? 'The Seventh Shift’s Reliquary' : 'Sealed Reliquary', description: 'A guarded relic with a power that changes one of your skills.', radius: 2.5, used: false,
    reward: { gold: 45 + chapter * 20, power: CACHE_POWERS[chapter]! },
    guardEncounterIds: [`c${chapter + 1}-cache-guardian`, ...(chapter === 0 ? ['c1-cache-retinue'] : [])],
  });
  const random = new Random(seed ^ (chapter * 9719));
  for (const room of rooms) {
    if (room.kind === 'crossing' || room.kind === 'corridor') continue;
    const offsets = room.kind === 'nave' ? [-room.d * 0.28, room.d * 0.28] : [0];
    for (const dz of offsets) for (const side of [-1, 1]) {
      const position = { x: room.x + side * (room.w / 2 - 1.7), z: room.z + dz };
      if ([spawn, bossSpawn, ...world.shrines, ...world.interactables].some(point => distance(point.x, point.z, position.x, position.z) < 3)) continue;
      if (world.obstacles.some(obstacle => distance(position.x, position.z, obstacle.x, obstacle.z) < 2.5)) continue;
      world.obstacles.push({ ...position, id: `prop-${world.obstacles.length}`, radius: 0.6 + random.next() * 0.15, kind: chapter === 5 ? 'crystal' : room.kind === 'side' && chapter === 3 ? 'sarcophagus' : 'pillar' });
    }
  }
  if (chapter === 0) {
    world.encounters.push({ id: 'c1-first-vigil', x: 0, z: 28, kind: 'husk', count: 1 });
    world.encounters.push({ id: 'c1-narthex', x: 2, z: 22, kind: 'husk', count: 2 });
    world.encounters.push({ id: 'c1-broken-nave', x: -2, z: 10, kind: 'husk', count: 3 });
    world.encounters.push({ id: 'c1-nave-cantor', x: 3, z: 7, kind: 'acolyte', count: 1 });
  } else {
    world.encounters.push({ id: `c${chapter + 1}-arrival`, x: chapter === 4 ? -3 : 0, z: 14, kind: 'husk', count: 3, ...(chapter === 1 ? { name: 'Drowned Record-Keeper' } : chapter === 2 ? { name: 'Bound Furnace Laborer' } : {}) });
    world.encounters.push({ id: `c${chapter + 1}-crossing`, x: chapter === 4 ? -2 : 0, z: chapter === 3 ? 11 : 4, kind: chapter >= 2 ? 'stalker' : 'husk', count: 3, ...(chapter === 1 ? { name: 'Inkbound Penitent' } : chapter === 2 ? { name: 'Cinder Runner' } : {}) });
  }
  world.shrines.forEach((shrine, index) => {
    world.encounters.push({ id: `c${chapter + 1}-ward-${index}-guard`, x: shrine.x, z: shrine.z + 2.5, kind: index === 1 ? 'stalker' : 'husk', count: 3 + (chapter > 2 ? 1 : 0) });
    world.encounters.push({ id: `c${chapter + 1}-ward-${index}-support`, x: shrine.x + (index % 2 ? -1.8 : 1.8), z: shrine.z - 2, kind: chapter === 0 && index === 0 ? 'husk' : 'acolyte', count: 1 + (chapter > 3 ? 1 : 0), ...(chapter === 1 ? { name: 'Archive Scribe' } : chapter === 2 ? { name: 'Furnace Cantor' } : {}) });
    if (index === 2 || chapter > 1) world.encounters.push({ id: `c${chapter + 1}-ward-${index}-elite`, x: shrine.x - 2, z: shrine.z, kind: 'brute', elite: index === 2, count: 1 });
  });
  world.encounters.push({ id: `c${chapter + 1}-cache-guardian`, x: cachePosition.x + (chapter === 0 ? 2 : -1), z: cachePosition.z + 2.2, kind: chapter % 2 === 0 ? 'brute' : 'acolyte', count: 1, elite: true, name: CACHE_GUARDIANS[chapter] });
  if (chapter === 0) world.encounters.push({ id: 'c1-cache-retinue', x: -27, z: 16, kind: 'stalker', count: 2 });
  for (const object of world.interactables) world.obstacles.push({ id: object.id, kind: object.kind, x: object.x, z: object.z, radius: object.kind === 'cache' ? 0.72 : 0.4 });
  return world;
}
