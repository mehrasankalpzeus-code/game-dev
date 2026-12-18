# SUPERSTATE build contracts (for everyone working on this prototype)

Game plan: ../docs/GDD.md. Shared data: js/data.js (nations, regions, adjacency, events, mini game list). Read both first.

## Tech rules
- Plain ES modules in the browser, no bundler, no npm installs. three.js r170 is vendored in vendor/three and mapped by an importmap: `import * as THREE from 'three'` and `import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'`.
- No external network assets at runtime. No image files: geometry, colours, CanvasTexture only. Fonts: 'Orbitron' (headings) and 'Rajdhani' (body), loaded by index.html from assets/fonts.
- Must run on an Android phone browser and desktop: touch + mouse (+ keyboard where natural). Keep it light.
- No real people, real brands, real logos, or real political parties anywhere. All names invented.
- Node check: `node --import ./tools/register.mjs <script>` (run from superstate/) lets Node import 'three'. There is no browser in this environment, so verify logic in Node and keep DOM code defensive.
- Only edit the files you own (listed in your brief). Do not run git. Do not publish anything.

## Renderer conventions (set up by main.js)
- WebGLRenderer, ACESFilmic tone mapping, exposure ~1.0, sRGB output, PCF soft shadows (one directional "dusk sun" + hemisphere light). UnrealBloom pass, threshold ~0.85, strength ~0.9: anything meant to glow uses emissive colour with emissiveIntensity 1.5-4 (or MeshBasicMaterial colours above 1 via color.multiplyScalar).
- Isometric orthographic camera. World units: one hex tile has radius 5 (HEX_R).

## js/cities/<style>.js  (japan, china, england, usa)
`export function buildCity(tier, opts = {}) -> { group: THREE.Group, update(dt, t) }`
- tier 1..5. Tiers are cumulative: tier n keeps everything from n-1 and adds more and taller buildings, so growth is visible. Deterministic (seeded RNG).
- Footprint: everything inside radius 4.3 of the origin (the hex plinth under it has radius 5, top surface at y = 0, drawn by world.js). Ground details (roads, plazas, water) as thin slabs at y 0..0.06.
- Height: tier 1 about 1.5-2.5 tall, tier 5 up to about 8-9 (a hero landmark).
- Budget at tier 5: at most ~30 draw objects (merge static geometry per material with mergeGeometries; InstancedMesh for repeats) and at most ~40k triangles.
- Low-poly, flatShading MeshStandardMaterial. castShadow/receiveShadow on solids.
- update(dt, t): cheap animation (flicker, rotating holograms, moving vehicles/airships, smoke). No allocations per frame.
- usa.js also takes opts.commons 0..3 (the Commons path: a made-up grassroots people's movement). 0 = pure megacorp; 1-2 = gardens, solar, co-op markets start appearing; 3 = capital visibly flipped (green roofs, wind and solar, community plazas) while keeping the skyline.

## js/minigames.js
- `export function playMinigame(kind, opts) -> Promise<number>` score 0..100 (higher is better).
  opts: `{ root, player: { name, color }, opponent: { name, color } | null, sfx(name), seed }`. root is an empty full-screen overlay element; draw everything inside it, clean up before resolving.
- `export function botScore(kind, skill, rng) -> number` 0..100, skill 0..1, rng() -> [0,1).
- kinds: 'hack', 'rally', 'cargo', 'code' (see MINIGAMES in data.js). Each: title card with how-to (2s or tap), 3-2-1, ~10s of play, score splash. Human scores for a decent player should land around 50-80.

## js/game.js and js/ai.js (rules, no rendering)
- `export class Game` constructed with `new Game({ seats, seed })`, seats = `[{ nationId, human, name }]` for all 4 nations.
- State: `game.era` (1..8), `game.year`, `game.nations[id]` = `{ id, human, name, alive, credits, tier, commons, pact: { with, eras } | null, shieldEras, incomeBonus, absorbedBy }`, `game.owner[regionId]` = nationId | null, `game.locked[regionId]` (Rogue AI), `game.log` (strings).
- `beginEra()` -> array of `{ nationId, amount }` income.
- `turnOrder()` -> alive nation ids, lowest power first.
- `legalMoves(nid)` -> `{ build, expand, strike, pact, special, commons?, pass }`, each `{ ok, cost, reason, targets }` (targets = regionIds or nationIds when the move needs one).
- `needsDuel(nid, move)` -> null or `{ kind, attacker, defender (nationId or 'locals'), defenderScore (pre-rolled for locals), capitalBonus }`.
- `resolve(nid, move, duel)` (duel = `{ attackerScore, defenderScore }` when needed) -> `{ ok, title, text, changes: [{ region, from, to }], absorbed: nationId|null, flash: 'win'|'lose'|'neutral' }`.
- `rollEvent()` -> `{ roll, event, lines }` (applies it). `endEra()` -> advances. `isOver()` -> `{ over, reason: 'time'|'takeover', winner }`. `power(nid)`, `ranking()`.
- ai.js: `export function chooseMove(game, nid, rng) -> move`. Move = `{ type, target? }`, types build | expand | strike | pact | special | commons | pass.

## js/ui.js, index.html (CSS + DOM), js/audio.js
See the UI brief in index.html comments; main.js calls the exported `ui` object.

## js/bugcatcher.js
`export function installBugCatcher({ canvas, getState, pause, resume })`. F8 or the on-screen bug button.
