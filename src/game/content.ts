import type { Chapter, Item, MemoryDefinition, RelicPower, Skill, Talent } from './types';
import { LEGENDARY_POTIONS } from './legendary-potions';

export const CHAPTERS: readonly Chapter[] = [
  {
    id: 0, numeral: 'I', title: 'The Ashen Threshold', subtitle: 'Beneath the last cathedral', biome: 'ash',
    bossName: 'Bellkeeper Veyr', bossTitle: 'Warden of the First Seal', accent: '#d8a65c',
    description: 'Cold ash settles in a cathedral that has forgotten the sun.',
    intro: 'The bells have been silent for a hundred years. Tonight, something beneath the cathedral answered them. Bind the three ward-seals. Find the keeper below.',
    revelation: 'Veyr guarded a bell with no clapper. The sound came from the graves. The first Ember Seal remembers a city that refused to mourn.',
    palette: { stone: 0x666c70, secondary: 0x383e48, fog: 0x10181e, light: 0xb8d2e1, emissive: 0xffa14a },
  },
  {
    id: 1, numeral: 'II', title: 'The Drowned Archive', subtitle: 'Where memory goes to drown', biome: 'tide',
    bossName: 'Archivist of Tides', bossTitle: 'Keeper of the Erased', accent: '#6fc9c7',
    description: 'Bronze shelves rise from black water. Their books are still breathing.',
    intro: 'The records say the circuit was built only once. The water carries the ashes of six earlier cities. Follow the dry causeways. Bronze drains hiss before they burst; leave the marked circle.',
    revelation: 'The second seal holds the names of every failed attempt. Vesper did not forget. Its king ordered the memories drowned.',
    palette: { stone: 0x48696d, secondary: 0x203f48, fog: 0x091d25, light: 0x9cdddf, emissive: 0x65e5dd },
  },
  {
    id: 2, numeral: 'III', title: 'The Cinderworks', subtitle: 'The price of eternal fire', biome: 'ember',
    bossName: 'Furnace Saint', bossTitle: 'The Unresting Heart', accent: '#ec8c51',
    description: 'Iron galleries cross furnaces fed by something older than coal.',
    intro: 'A worker scratched a prayer into the gantry: let my hands grow cold. The furnace has kept them warm for centuries. Watch the iron grates. A bright ring warns of a furnace breath; strike in the quiet.',
    revelation: 'The third seal is warm with the hands that made it. The city called their sentence a blessing. The furnaces called it fuel.',
    palette: { stone: 0x61524b, secondary: 0x302727, fog: 0x25130f, light: 0xffc1a0, emissive: 0xff6a28 },
  },
  {
    id: 3, numeral: 'IV', title: 'The Pale Ossuary', subtitle: 'A kingdom without an ending', biome: 'bone',
    bossName: 'The Ossuary Regent', bossTitle: 'Sovereign of Unquiet Bones', accent: '#d6d5bc',
    description: 'The dead have been arranged into the architecture of a second court.',
    intro: 'There are no tombs here, only waiting rooms. The Regent has given every bone a duty. Break the summons before the court grows too crowded.',
    revelation: 'The fourth seal contains no promise of life. Only an order that death must wait. The waiting has become its own kind of hunger.',
    palette: { stone: 0x86857b, secondary: 0x494a48, fog: 0x171d1e, light: 0xe5e3d5, emissive: 0xcad9b3 },
  },
  {
    id: 4, numeral: 'V', title: 'The Viridian Wound', subtitle: 'Even stone can learn to hunger', biome: 'thorn',
    bossName: 'Mother of Thorns', bossTitle: 'The Garden That Remembers', accent: '#9cb872',
    description: 'Roots drink from the circuit and split its carefully buried walls.',
    intro: 'A single seed survived the burial. It has spent a century looking for daylight. The garden reaches for your warmth. Leave yourself a way out.',
    revelation: 'The fifth seal is tangled with living roots. Life found the circuit and the circuit began eating it. Preservation has become a wound.',
    palette: { stone: 0x5b6c55, secondary: 0x2d4231, fog: 0x111f17, light: 0xc4d9a7, emissive: 0x9bdb67 },
  },
  {
    id: 5, numeral: 'VI', title: 'The Astral Bastion', subtitle: 'The sky beneath the world', biome: 'astral',
    bossName: 'The Starless Sentinel', bossTitle: 'Guardian of the False Firmament', accent: '#b4a0e4',
    description: 'An observatory faces a sky that has never held a living star.',
    intro: 'The last astronomer mapped a prison and called it heaven. Six seals sustain its walls. The seventh is a door. The Sentinel will not let you choose.',
    revelation: 'The sixth seal reveals the circuit whole. The king is its prisoner and its power. Restoring the last seal will give him a body.',
    palette: { stone: 0x61617c, secondary: 0x2d2a4b, fog: 0x131326, light: 0xcdc7f5, emissive: 0xb38aff },
  },
  {
    id: 6, numeral: 'VII', title: 'The Hollow Crown', subtitle: 'Nothing remains unbroken', biome: 'crown',
    bossName: 'The Hollow King', bossTitle: 'The Promise at the End of the World', accent: '#dbb26d',
    description: 'All seven furnaces meet beneath a throne that has no shadow.',
    intro: 'I kept them safe, says the voice beneath the crown. Every bell, every furnace, every root answers. End the promise. Let the city rest.',
    revelation: 'The crown falls without a sound. For the first time in a hundred years, the furnaces cool. Far above, morning enters an empty cathedral. Vesper is free to end—and something is free to begin.',
    palette: { stone: 0x66545c, secondary: 0x36252e, fog: 0x200e17, light: 0xf6d4bf, emissive: 0xff5b65 },
  },
];

export const SKILLS: readonly Skill[] = [
  { id: 'attack', name: 'Cleave', key: 'LMB / Z', description: 'Sweep a broad arc in front of you. Generates a little ember on contact.', cooldown: 0.48, cost: 0 },
  { id: 'lance', name: 'Ember Lance', key: 'RMB / X', description: 'Launch a piercing lance of furnace fire. Hits up to three enemies.', cooldown: 1.05, cost: 15 },
  { id: 'nova', name: 'Cinder Nova', key: 'Q', description: 'Release an expanding blast, damaging and staggering nearby enemies.', cooldown: 6.8, cost: 28 },
  { id: 'dodge', name: 'Ashstep', key: 'SPACE', description: 'Dodge in your movement direction. Briefly evade incoming damage.', cooldown: 1.55, cost: 0 },
  { id: 'potion', name: 'Restorative Flask', key: 'F', description: 'Restore 60% of maximum health. Replenish at bound ward-seals.', cooldown: 3, cost: 0 },
];

export const TALENTS: readonly Talent[] = [
  { id: 'tempered-edge', name: 'Tempered Edge', branch: 'steel', description: 'Every weapon strike carries more of the old furnace’s strength.', maxRank: 5, effect: '+8% damage per rank' },
  { id: 'iron-vow', name: 'Iron Vow', branch: 'steel', description: 'The Ashwarden’s armor holds where other oaths have broken.', maxRank: 5, effect: '+18 health and +2 armor per rank' },
  { id: 'executioner', name: 'Last Rites', branch: 'steel', description: 'Find the weakness in an enemy’s fading guard.', maxRank: 3, effect: '+4% critical chance per rank' },
  { id: 'deep-coal', name: 'Deep Coal', branch: 'ember', description: 'Bank the fire until the right moment.', maxRank: 5, effect: '+12 ember capacity per rank' },
  { id: 'rekindling', name: 'Rekindling', branch: 'ember', description: 'A furnace survives by learning to breathe.', maxRank: 5, effect: '+1.2 ember regeneration per second per rank' },
  { id: 'conflagration', name: 'Conflagration', branch: 'ember', description: 'Give the fire room to remember what it was.', maxRank: 3, effect: '+12% spell damage and +0.25m nova radius per rank' },
  { id: 'light-step', name: 'Light Step', branch: 'veil', description: 'Cross the spaces between the bells.', maxRank: 5, effect: '+4% movement speed per rank' },
  { id: 'afterimage', name: 'Afterimage', branch: 'veil', description: 'Leave the enemy striking at an empty promise.', maxRank: 3, effect: '−10% dodge cooldown per rank' },
  { id: 'mercy', name: 'Ember Mercy', branch: 'veil', description: 'Carry a little warmth back from each victory.', maxRank: 3, effect: 'Recover 2 health on kill per rank' },
];

export const STARTER_WEAPON: Item = {
  id: 'warden-blade', name: 'Ashwarden’s Oath', slot: 'weapon', rarity: 'common', level: 1,
  description: 'A service blade, worn smooth by generations of keepers.', stats: { damage: 6 },
};

export const RARITY_COLORS = { common: '#c7c5ba', magic: '#7cb6d7', rare: '#e1bd6b', legendary: '#ed995b' } as const;
export const INVENTORY_CAPACITY = 36;
export const FLASK_REFILL_COST = 20;
export const SAVE_VERSION = 2;
export const MAX_GROUND_ITEMS = 96;
export const MAX_GROUND_GOLD = 64;
export const MAX_GROUND_FLASKS = 12;
// Two reserved item slots guarantee both unique boss rewards, even on a full floor.
export const BOSS_REWARD_SLOTS = 2;
export const MAX_LOOT_DROPS = MAX_GROUND_ITEMS + BOSS_REWARD_SLOTS + MAX_GROUND_GOLD + MAX_GROUND_FLASKS;

export const RELIC_POWERS: readonly RelicPower[] = [
  { id: 'nova-echo', name: 'Echo of the First Flame', skill: 'nova', description: 'Cinder Nova echoes at its original position after 0.7 seconds, dealing 50% of its damage in 80% of its radius. The echo costs no ember.' },
  { id: 'lance-chain', name: 'The Bell’s Second Voice', skill: 'lance', description: 'Ember Lance can pierce four enemies. Its first impact redirects it once toward an unhit enemy within 6 meters; damage after the ricochet is reduced by 25%.' },
  { id: 'ember-trail', name: 'Footsteps of the Furnace', skill: 'dodge', description: 'Ashstep leaves up to six short-lived ember patches along your path. Each burns enemies for 20% weapon damage every 0.5 seconds for 1.6 seconds.' },
];

export const ITEM_POWERS: readonly RelicPower[] = [...RELIC_POWERS, ...LEGENDARY_POTIONS];

export const MEMORIES: readonly MemoryDefinition[] = [
  { id: 'c1-memory-hearth', chapter: 0, title: 'The Last Hearth', text: 'Keeper Mara left a cup beside the cold brazier. “If the bells answer, do not follow their sound. Follow the names we kept.” Beneath the cup: three wards, drawn in ash, and one name crossed out—Veyr.' },
  { id: 'c1-memory-ilyra', chapter: 0, title: 'Ilyra’s Unfinished Vigil', text: 'Sister Ilyra refused to leave the reliquary when the lower chapels sank. Her final ledger contains no treasure: only names, one for every person denied a burial. The last page has room for one more.' },
  { id: 'c2-memory-ink', chapter: 1, title: 'Ink That Would Not Dry', text: 'The archivists were ordered to erase the first failure. Every morning the same names returned beneath the new ink. The king replaced ink with water, and then replaced the archivists.' },
  { id: 'c2-memory-boat', chapter: 1, title: 'The Paper Boat', text: 'A child folded a royal decree into a boat and set it on the archive flood. Someone has kept it afloat for a century. Its cargo is a single sentence: Mother, I remember.' },
  { id: 'c3-memory-shift', chapter: 2, title: 'The Shift That Never Ended', text: 'The furnace roster promises one day of rest after seven days of labor. Under the final column, a worker added: “Tell my daughter I kept my promise. I came home in every spark.”' },
  { id: 'c3-memory-hands', chapter: 2, title: 'Cold Hands', text: 'The Saint blessed every worker by name before the circuit closed. The workers believed the blessing would protect them from the fire. Their hands are still turning its wheels.' },
  { id: 'c4-memory-chair', chapter: 3, title: 'An Empty Chair', text: 'A small chair waits outside a burial chamber. Its occupant wore the same hollow into the stone floor for sixty years, waiting for permission to say goodbye.' },
  { id: 'c4-memory-regent', chapter: 3, title: 'The Regent’s Courtesy', text: '“No citizen shall be left alone,” reads the funerary law. The Regent obeyed so carefully that even a finger bone must be given a neighbor, a station, and a duty.' },
  { id: 'c5-memory-seed', chapter: 4, title: 'One Seed', text: 'The gardener hid a seed in the mortar before the city folded. She did not know what would become of it. She only knew the king had forgotten that living things must be allowed to change.' },
  { id: 'c5-memory-thirst', chapter: 4, title: 'The Garden’s Thirst', text: 'The roots followed warmth into the circuit. For a season, the sealed city smelled of spring. Then the furnaces learned to draw their strength from everything that grew.' },
  { id: 'c6-memory-chart', chapter: 5, title: 'The False Firmament', text: 'The astronomer marked a star that never moved. Then another. Then every star. Her last chart is not a map of the sky. It is a diagram of the prison beneath it.' },
  { id: 'c6-memory-sentinel', chapter: 5, title: 'A Watch Without Dawn', text: 'The Sentinel was ordered to hold its post until sunrise. The king buried the fortress where no sun could reach it. The oath has outlived the voice that spoke it.' },
  { id: 'c7-memory-promise', chapter: 6, title: 'A Father’s Promise', text: 'Before the crown was hollow, its wearer buried a child. The first furnace was built beside that grave. Every law and every wound that followed began with a promise made there.' },
  { id: 'c7-memory-silence', chapter: 6, title: 'Permission to Rest', text: 'The Choir’s voices do not agree on what they were. They agree on one thing now. They are tired. Beneath the endless prayer, the smallest voice asks the Ashwarden to turn out the lights.' },
];
