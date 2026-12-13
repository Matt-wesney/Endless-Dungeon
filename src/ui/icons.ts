export type IconName =
  | 'sword' | 'lance' | 'nova' | 'dodge' | 'flask' | 'bag' | 'sigil'
  | 'book' | 'settings' | 'arrow' | 'close' | 'sound' | 'check' | 'lock'
  | 'compass' | 'shield' | 'relic' | 'coin' | 'ash' | 'skull' | 'pause'
  | 'spark' | 'chevron' | 'mouse' | 'keyboard' | 'salvage' | 'home'
  | 'helmet' | 'boots' | 'unlock' | 'cache' | 'memory' | 'map' | 'flag' | 'back' | 'eye';

const paths: Record<IconName, string> = {
  sword: '<path d="m5 3 4 1 10 10-5 5L4 9 5 3Z"/><path d="m12 19 7-7M17 17l4 4m-2-1 1-1M7 7l8 8"/>',
  lance: '<path d="m3 21 10-10M13 11l-1-6 9-3-3 9-5 0Z"/><path d="m8 13 3 3M16 5l2 2"/>',
  nova: '<path d="m12 2 2.7 6.7L22 12l-7.3 3.3L12 22l-2.7-6.7L2 12l7.3-3.3L12 2Z"/><path d="m4 4 2.5 2.5M17.5 17.5 20 20M4 20l2.5-2.5M17.5 6.5 20 4"/>',
  dodge: '<path d="m13 3 7 9-7 9M5 3l7 9-7 9M2 12h16"/>',
  flask: '<path d="M9 3h6m-5 0v5L5.5 16a3 3 0 0 0 2.6 4.5h7.8a3 3 0 0 0 2.6-4.5L14 8V3M8 13h8"/><path d="m10 16 1-1m3 3 1-1"/>',
  bag: '<path d="M5 7h14l2 14H3L5 7ZM8 7V5a4 4 0 0 1 8 0v2M8 12h8M9 16h6"/>',
  sigil: '<path d="m12 2 4 6 6 4-6 4-4 6-4-6-6-4 6-4 4-6Z"/><path d="m12 7 5 5-5 5-5-5 5-5ZM12 2v5m0 10v5M2 12h5m10 0h5"/>',
  book: '<path d="M12 5c-3-2-6-2-10-1v16c4-1 7-1 10 1 3-2 6-2 10-1V4c-4-1-7-1-10 1Zm0 0v16M5 8l4 1M5 12l4 1m6-4 4-1m-4 5 4-1"/>',
  settings: '<path d="m9 2-1 4-4 1 1 4-3 2 3 3v4l4 1 3-3 3 3 4-1v-4l3-3-3-2 1-4-4-1-1-4H9Z"/><circle cx="12" cy="12" r="3"/>',
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  sound: '<path d="m11 4-6 5H2v6h3l6 5V4Zm4 4a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  lock: '<path d="M5 11h14v10H5V11Zm3 0V7a4 4 0 0 1 8 0v4M12 15v3"/>',
  compass: '<circle cx="12" cy="12" r="10"/><path d="m16 8-2 6-6 2 2-6 6-2ZM12 1v3m0 16v3M1 12h3m16 0h3"/>',
  helmet: '<path d="M4 19V10a8 8 0 0 1 16 0v9l-4 2v-7H8v7l-4-2Zm0-8h16M12 2v9M8 14l-2 2m10-2 2 2"/>',
  boots: '<path d="M6 3h8l-1 10 7 3 1 4H3v-5l3-3V3Zm-3 14h17M6 7h8M6 10h7"/>',
  shield: '<path d="m12 2 8 3v7c0 5-8 10-8 10S4 17 4 12V5l8-3Z"/><path d="M12 6v11M8 9h8"/>',
  relic: '<path d="M8 2h8l4 7-8 13L4 9l4-7Zm-4 7h16M8 2l4 7 4-7m-4 7v13"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="m12 6 4 6-4 6-4-6 4-6Z"/>',
  ash: '<path d="M12 2c3 5-1 6 3 10 1-2 3-3 4-2 5 8-2 13-7 12C4 23 0 16 6 9c0 4 4 4 4 1 0-4 2-8 2-8Z"/>',
  skull: '<path d="M5 16a9 9 0 1 1 14 0v5H5v-5ZM9 18v3m6-3v3"/><circle cx="8.5" cy="11" r="1.5"/><circle cx="15.5" cy="11" r="1.5"/><path d="m11 16 1-2 1 2"/>',
  pause: '<path d="M7 4v16M17 4v16"/>',
  spark: '<path d="m12 2 2 8 8 2-8 2-2 8-2-8-8-2 8-2 2-8Z"/>',
  chevron: '<path d="m8 4 8 8-8 8"/>',
  mouse: '<rect x="6" y="2" width="12" height="20" rx="6"/><path d="M12 2v8M6 10h12"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M5 9h1m3 0h1m3 0h1m3 0h1M5 13h1m3 0h1m3 0h1m3 0h1M7 16h10"/>',
  salvage: '<path d="m4 20 12-12M14 3l7 7-3 3-7-7 3-3ZM3 17l4 4M3 3l5 5m8 8 5 5M3 7V3h4"/>',
  home: '<path d="m2 11 10-9 10 9M5 9v13h14V9M9 22v-8h6v8"/>',
  unlock: '<path d="M5 11h14v10H5V11Zm3 0V7a4 4 0 0 1 7.5-2M12 15v3"/>',
  cache: '<path d="m3 8 3-5h12l3 5v13H3V8Zm0 0h18M8 3v5m8-5v5M3 12h7m4 0h7M10 10h4v5h-4v-5Z"/>',
  memory: '<path d="M5 3h11l3 3v15H5V3Zm11 0v4h3M8 9h7M8 12h7M8 15h4"/><path d="m14 17 2 1 2-1-2 4-2-4Z"/>',
  map: '<path d="m2 5 6-3 8 3 6-3v17l-6 3-8-3-6 3V5Zm6-3v17m8-14v17"/><path d="m11 8 2 2-2 2"/>',
  flag: '<path d="M5 22V3m0 0c5-4 9 4 15 0v11c-6 4-10-4-15 0"/>',
  back: '<path d="M21 12H4m6-6-6 6 6 6"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
};

/** Original line-art icons, shared by the interface; no external image request. */
export function icon(name: IconName, className = ''): string {
  return `<svg class="ed-icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

export const crest = `<svg class="ed-crest" viewBox="0 0 100 100" fill="none" aria-hidden="true">
  <path d="M50 3 76 24 97 50 76 76 50 97 24 76 3 50 24 24Z" stroke="currentColor" opacity=".28"/>
  <path d="M50 15 67 33 85 50 67 67 50 85 33 67 15 50 33 33Z" stroke="currentColor"/>
  <path d="M50 3v21m0 52v21M3 50h21m52 0h21M24 24l12 12m28 28 12 12M24 76l12-12m28-28 12-12" stroke="currentColor" opacity=".6"/>
  <path d="m50 27 8 16 15 7-15 8-8 15-8-15-15-8 15-7 8-16Z" fill="currentColor" opacity=".16" stroke="currentColor"/>
  <path d="m50 39 11 11-11 11-11-11 11-11Z" fill="currentColor" opacity=".8"/>
</svg>`;
