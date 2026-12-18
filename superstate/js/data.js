// Shared static data: nations, regions, map layout, events. Pure data, no imports.

export const HEX_R = 5;            // hex tile radius in world units (pointy-top)
export const ERAS = 8;             // 2026 -> 2066, 5 years per era
export const START_YEAR = 2026;
export const YEARS_PER_ERA = 5;

export const NATIONS = [
  {
    id: 'japan', name: 'Neo-Kyoto Union', short: 'Neo-Kyoto', from: 'Japan',
    color: '#ff3d9a', accent: '#29e7ff', capital: 'kyoto', start: ['pacisles'],
    style: 'cyberpunk', tagline: 'Neon towers, ghost hackers, rain that never stops.',
    special: { id: 'hack', name: 'Ghost Hack', cost: 5, text: 'Steal 6 credits from any rival.' },
    skill: { hack: 0.72, rally: 0.6, cargo: 0.65, code: 0.75 },
  },
  {
    id: 'china', name: 'Jade Mandate', short: 'Jade', from: 'China',
    color: '#19e0a0', accent: '#ffcc33', capital: 'jade', start: ['silkroad'],
    style: 'tradcyber', tagline: 'Pagodas of light, dragons of data, a thousand-year plan.',
    special: { id: 'shield', name: 'Great Firewall', cost: 5, text: 'Your lands cannot be struck next era.' },
    skill: { hack: 0.65, rally: 0.7, cargo: 0.72, code: 0.68 },
  },
  {
    id: 'england', name: 'Brass Albion', short: 'Albion', from: 'England',
    color: '#f0a030', accent: '#7fd6c2', capital: 'albion', start: ['nordic'],
    style: 'steampunk', tagline: 'Clockwork empire, airship fleets, tea at 4 sharp.',
    special: { id: 'airship', name: 'Airship Fleet', cost: 5, text: 'Claim any neutral region on the map, no duel.' },
    skill: { hack: 0.6, rally: 0.68, cargo: 0.75, code: 0.66 },
  },
  {
    id: 'usa', name: 'Apex Corporate States', short: 'Apex', from: 'USA',
    color: '#3d8bff', accent: '#ffffff', capital: 'apex', start: ['cascadia'],
    style: 'megacorp', tagline: 'Every skyline has a logo. Every vote has a sponsor.',
    special: { id: 'buyout', name: 'Hostile Buyout', cost: 5, text: 'Buy a neutral region next to you, no duel.' },
    skill: { hack: 0.68, rally: 0.66, cargo: 0.66, code: 0.7 },
    // Second path, unique to Apex: grow the Commons, a made-up grassroots people's movement.
    commons: { steps: 3, costPerStep: 4, text: 'Grow the Commons: a people\'s movement of co-ops, gardens and solar. Costs income now; at 3 it flips your capital and pays the best income in the game.' },
  },
];

// Biomes drive terrain props on neutral tiles.
// ice, forest, desert, isles, jungle, mountains, plains, savanna, coast
// Layout is odd-r offset hex coords (pointy-top), col/row. Map reads Americas left, Asia right.
export const REGIONS = [
  // Americas
  { id: 'northlands', name: 'Northlands', col: 1, row: 0, biome: 'ice' },
  { id: 'cascadia', name: 'Cascadia', col: 0, row: 1, biome: 'forest' },
  { id: 'apex', name: 'Apex City', col: 1, row: 1, capital: 'usa' },
  { id: 'sonora', name: 'Sonora Belt', col: 1, row: 2, biome: 'desert' },
  { id: 'caribbean', name: 'Coral Isles', col: 2, row: 2, biome: 'isles' },
  { id: 'amazonia', name: 'Amazonia', col: 1, row: 3, biome: 'jungle' },
  { id: 'andes', name: 'Andes Spine', col: 1, row: 4, biome: 'mountains' },
  // Europe
  { id: 'nordic', name: 'Nordic Shield', col: 5, row: 0, biome: 'ice' },
  { id: 'albion', name: 'Londinium', col: 4, row: 1, capital: 'england' },
  { id: 'rhine', name: 'Rhine Union', col: 5, row: 1, biome: 'plains' },
  { id: 'steppe', name: 'Great Steppe', col: 6, row: 1, biome: 'plains' },
  { id: 'med', name: 'Mediterra', col: 5, row: 2, biome: 'coast' },
  // Africa
  { id: 'westafrica', name: 'Gold Coast', col: 4, row: 3, biome: 'savanna' },
  { id: 'sahara', name: 'Sahara Solar', col: 5, row: 3, biome: 'desert' },
  { id: 'congo', name: 'Congo Basin', col: 5, row: 4, biome: 'jungle' },
  { id: 'cape', name: 'Cape Reach', col: 5, row: 5, biome: 'savanna' },
  // Asia & Pacific
  { id: 'siberia', name: 'Siberia', col: 8, row: 0, biome: 'ice' },
  { id: 'frontier', name: 'Far East Frontier', col: 9, row: 0, biome: 'forest' },
  { id: 'silkroad', name: 'Silk Road', col: 7, row: 1, biome: 'desert' },
  { id: 'jade', name: 'Jade Capital', col: 8, row: 1, capital: 'china' },
  { id: 'kyoto', name: 'Neo-Kyoto', col: 9, row: 1, capital: 'japan' },
  { id: 'gulf', name: 'Arabian Gulf', col: 6, row: 2, biome: 'desert' },
  { id: 'bharat', name: 'Bharat', col: 7, row: 2, biome: 'plains' },
  { id: 'mekong', name: 'Mekong', col: 8, row: 2, biome: 'jungle' },
  { id: 'pacisles', name: 'Pacific Isles', col: 10, row: 2, biome: 'isles' },
  { id: 'spice', name: 'Spice Isles', col: 8, row: 3, biome: 'isles' },
  { id: 'oceania', name: 'Oceania', col: 9, row: 4, biome: 'desert' },
];

// Ocean routes that count as borders (drawn as glowing arcs on the map).
export const SEA_LANES = [
  ['apex', 'albion'],
  ['amazonia', 'westafrica'],
  ['caribbean', 'westafrica'],
  ['kyoto', 'pacisles'],
];

// World position of a hex (x, z). Pointy-top, odd-r offset. Centered roughly on the map.
export function hexToWorld(col, row) {
  const x = HEX_R * Math.sqrt(3) * (col + 0.5 * (row & 1));
  const z = HEX_R * 1.5 * row;
  return { x: x - 45, z: z - 18 };
}

function neighborsOf(col, row) {
  const odd = row & 1;
  const d = odd
    ? [[1, 0], [-1, 0], [0, -1], [1, -1], [0, 1], [1, 1]]
    : [[1, 0], [-1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]];
  return d.map(([dc, dr]) => [col + dc, row + dr]);
}

// id -> Set(ids) of bordering regions (land hex neighbours + sea lanes).
export const ADJ = (() => {
  const byPos = new Map(REGIONS.map(r => [r.col + ',' + r.row, r.id]));
  const adj = Object.fromEntries(REGIONS.map(r => [r.id, new Set()]));
  for (const r of REGIONS) {
    for (const [c, rw] of neighborsOf(r.col, r.row)) {
      const n = byPos.get(c + ',' + rw);
      if (n) { adj[r.id].add(n); adj[n].add(r.id); }
    }
  }
  for (const [a, b] of SEA_LANES) { adj[a].add(b); adj[b].add(a); }
  return adj;
})();

export const MINIGAMES = [
  { id: 'hack', name: 'Signal Hack', how: 'Tap when the needle is in the green zone. 3 tries.' },
  { id: 'rally', name: 'Crowd Rally', how: 'Tap as fast as you can.' },
  { id: 'cargo', name: 'Cargo Drop', how: 'Slide to catch crates. Dodge the bombs.' },
  { id: 'code', name: 'Code Lock', how: 'Watch the pattern, then repeat it.' },
];

// d100 world events. Rolled once per era after moves. `effect` is interpreted by game.js.
export const EVENTS = [
  { min: 1, max: 8, id: 'flare', name: 'Solar Flare', text: 'Grids fry worldwide. Every nation loses 3 credits.', effect: { allCredits: -3 } },
  { min: 9, max: 18, id: 'aiboom', name: 'AI Boom', text: 'Automation pays off. Every nation gains 3 credits.', effect: { allCredits: 3 } },
  { min: 19, max: 27, id: 'storm', name: 'Megastorm', text: 'A superstorm hits the poorest nation. It loses 2 credits; the richest pays 2 in aid.', effect: { storm: true } },
  { min: 28, max: 36, id: 'summit', name: 'Trade Summit', text: 'Nations in a pact gain 4 credits each.', effect: { pactBonus: 4 } },
  { min: 37, max: 45, id: 'rogue', name: 'Rogue AI', text: 'An old AI wakes up and seizes the richest neutral land. Nobody can claim it next era.', effect: { rogue: true } },
  { min: 46, max: 54, id: 'boom', name: 'Construction Boom', text: 'Building costs 2 less next era.', effect: { buildDiscount: 2 } },
  { min: 55, max: 63, id: 'unrest', name: 'Street Unrest', text: 'The leading nation loses 4 credits.', effect: { leaderCredits: -4 } },
  { min: 64, max: 72, id: 'underdog', name: 'Underdog Spirit', text: 'The last-place nation gains 5 credits.', effect: { lastCredits: 5 } },
  { min: 73, max: 81, id: 'quiet', name: 'Quiet Year', text: 'Nothing happens. Enjoy it.', effect: {} },
  { min: 82, max: 90, id: 'fusion', name: 'Fusion Breakthrough', text: 'Every capital gets +1 income for the rest of the game.', effect: { incomeAll: 1 } },
  { min: 91, max: 100, id: 'jackpot', name: 'Crypto Crash Jackpot', text: 'A random nation finds 8 credits in an old wallet.', effect: { randomCredits: 8 } },
];

export const nationById = Object.fromEntries(NATIONS.map(n => [n.id, n]));
export const regionById = Object.fromEntries(REGIONS.map(r => [r.id, r]));
