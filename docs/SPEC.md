# Vault Night test build: module contracts

One self-contained `index.html` built by `node build.mjs` from `src/`. No other files are served.
Read `src/engine.js` (rules, already written and balance-tested) before writing anything.

## Hard limits (all modules)
- Runs as one HTML page inside a sandboxed iframe. No network except Google Fonts CSS already in `src/shell.html`.
  No images, no fetch, no external audio files, no localStorage reliance (it may throw; wrap in try/catch if used).
- `alert`, `confirm`, `prompt` are blocked. Build in-page dialogs.
- No `<form>` submission. Buttons are `<button type="button">`.
- Play-money chips only. No real money, prices, or purchase language anywhere.
- No illustrated characters or faces. The look is abstract and iconic: felt, brass rails, card suits, chips, light, type.
  The owner disliked earlier code-drawn character art. Suits (♥ ♦ ♠ ♣), geometric chips, playing cards, neon lines are fine.
- Original work only. Do not imitate any existing game's look, names, or assets.
- Accessibility floor: 44px touch targets, visible `:focus-visible` (2px var(--brass-hi) outline), `prefers-reduced-motion`
  respected (animations collapse to instant or short fades), text contrast AA on felt.
- Must work at 360px wide (phone, portrait) up to 1440px (Windows laptop). Pointer and keyboard both.
- Each JS file is a single IIFE in this form so it runs both in the page and in Node tests:
  ```js
  (function (root) { const VN = (root.VN = root.VN || {}); /* ... */ VN.Thing = {...}; })(typeof window !== 'undefined' ? window : globalThis);
  ```
  No top-level `const` outside the IIFE (files are concatenated into one `<script>` block).
- CSS: only the variables in `src/tokens.css`. Prefix every class with your module prefix (below). No global element
  selectors except inside your own root class. No `!important`.
- Copy: plain, sentence case, active voice. No ALL CAPS labels, no `→` on buttons, no emoji, no em-dashes.

## Visual direction (shared)
A private casino at 3 a.m. in a city called Marrowport. Deep bottle-green felt, brass rails, ivory cards, oxblood for
danger. Type: Limelight (art-deco marquee) for titles, big numbers and the leg counter; Instrument Sans for everything else.
The one bold element is the Croupier's eye (UI module): a red iris that opens as the Alarm rises. Everything else stays quiet,
precise and tactile: chips that clack into place, cards that flip, a ball that settles. Motion answers actions; ambient motion
is limited to the eye and the race.
Families are card suits with colors: Velvet Hands ♥ var(--velvet), Rust Saints ♦ var(--rust), Quiet Choir ♠ var(--choir),
Lantern Street ♣ var(--lantern). A family token = a circle in its color with its suit glyph in var(--ink).

## Modules

### `src/audio.js` (prefix: none, no CSS) owner: audio agent
`VN.Sfx` synthesized with WebAudio only (no files). Must be silent and never throw when AudioContext is missing (Node/jsdom).
```
VN.Sfx.unlock()            // call on first user gesture; creates/resumes the context
VN.Sfx.play(name, opts?)   // fire and forget. opts: {volume?:0..1, pitch?:number semitones}
VN.Sfx.setMuted(bool); VN.Sfx.isMuted()
VN.Sfx.ambience(on:boolean) // low room tone + distant slot murmur, very quiet, loops until off
VN.Sfx.names               // array of all supported names
```
Required names: click, chip, chips (a stack), card (deal), flip, shuffle, win, lose, bust, push, spin (wheel start),
tick (wheel/ball tick), ball (ball drop), clink (glasses), toast (signal sting), early (false start buzz), pact,
race-start, race-end, page (Ledger page won), alarm (one short alarm step), wake (Croupier wakes, low ominous swell),
hunt (Croupier takes something), power-down, nudge, event, reveal (dawn reveal sting), crown (winner fanfare, short),
heartbeat (tension pulse), whoosh (screen change), betray.
Keep total master volume modest; nothing longer than 2.5s except ambience.

### `src/race.js` + `src/race.css` (prefix `race-`, `toast-`) owner: race agent
```
VN.Race.play(host:HTMLElement, opts) -> Promise<void>
  opts = { leg:number, legs:number, racers:[{ id, name, suit, color, route:'lit'|'dark', speed:number, place:1..4,
           power:null|'boost'|'ram'|'smoke', target:null|id, parts:string[], got:string[] }], reducedMotion?:bool,
           sfx?:VN.Sfx }
```
Draws a race scene into `host` (replace its contents): a stylised top-down night street circuit as SVG: two lanes,
the Lit lane (brass/neon glow, faster) and the Dark lane (dim, shorter-looking but slower). Family tokens move along
their lane; final order must match `place`. Show power-up moments (Boost streak, Ram hit flash on the target,
Smoke trail) as abstract light effects. ~4s total, then a results strip: place, family, speed with its parts, what they got.
Resolve when the results strip is shown (UI adds its own Continue button). Reduced motion: skip to results.
Must not crash in jsdom: SVGPathElement.getPointAtLength may be missing, so compute positions yourself
(e.g. build lanes from simple parametric curves in JS) rather than relying on it.

```
VN.Toast.play(host, opts) -> Promise<{ winner:id|null, early:id[] }>
  opts = { players:[{ id, name, suit, color, human:boolean, key:string }], rng:()=>number, sfx?, reducedMotion? }
```
"The Toast" reaction game for Chapter 0. Screen shows Venn raising a glass (abstract: a champagne coupe line icon,
not a person). Each human gets a corner zone (tap) and a key (keys given: q, p, z, m by seat). After an "Get ready" beat
there are 0-2 fake-outs (a flicker/clink that is NOT the signal) then the real signal (the glass flashes brass, word "Drink").
First human to press after the signal wins. Pressing before the signal = early (that player is out of this toast).
Bots press 380-750 ms after the signal (rng). If everyone is early, winner null. Show the result for ~1.5s, then resolve.
Include an on-screen line explaining the rule before it starts, and a "Start the toast" button.

### `src/tables.js` + `src/tables.css` (prefix `tb-`) owner: tables agent
Three casino table mini games. Each renders into `host` (replace contents), runs its own interaction, calls the engine
to apply the outcome, and resolves with the engine result plus a short `summary` string for the UI log/toast.
Each has a "Leave the table" button before anything is staked (resolves `null`, nothing applied, table not used).
```
VN.Tables.blackjack(host, ctx) -> Promise<null | {outcome, chipsDelta, knocked, summary}>
VN.Tables.highTable(host, ctx) -> Promise<null | {winner, label, summary}>
VN.Tables.wheel(host, ctx)     -> Promise<null | {won, pocket, color, restored, lost, chipsDelta, summary}>
ctx = { state, pid, E: VN.Engine, sfx: VN.Sfx, reducedMotion?:bool, isBot?:boolean }
```
- Use `E.rng(ctx.state)` for all randomness (keeps saved games consistent). Never Math.random.
- Blackjack vs the Croupier: bet 1-3 chips (not more than the player has). Real deck play: hit/stand; dealer hits below 17;
  aces 1 or 11; natural 21 on two cards = 'blackjack'. Bust = 'bust'. Then `E.applyBlackjack(state,pid,bet,outcome)`.
  Show that a bust raises the Alarm, and (when `E.croupierActive(state)`) that every 2 table wins knock a Croupier chip stack
  (`state.croupier.wins`, `state.croupier.stacks` of `E.STACKS_TO_DOWN`).
- High Table: pick a rival (any other player), pick a stake from `E.highTableStakeOptions(state,pid,rival)`
  (show why options are missing, e.g. "they have no pages"). Draw your card face up; choose Hold or Swap once (swap = new
  card, must keep). Then the rival's card flips. Cards 2..14 (J Q K A = 11..14). Call `E.applyHighTable(state,pid,rival,stake,aCard,bCard)`.
  Note that it costs 1 Trust either way, and a tie sends both stakes to the House.
- Desperation Wheel: European-style wheel with 13 pockets: 0 green, odd red, even black. Stake from
  `E.wheelStakeOptions(state,pid)` (a Holding by name, or 2 bags). Bet red or black. Spin with ball animation (~3s).
  `E.applyWheel(state,pid,stake,bet,pocket)`. Explain stakes plainly: win = 6 chips and your first lost Holding back
  (or 2 bags); lose = the stake is gone. Holding names/effects in `E.HOLDINGS`.
- Bot mode (`ctx.isBot`): the UI will NOT call these for bots normally, but if `isBot` is true play automatically with
  `E.Bot.hitBlackjack` and short delays so a spectator can watch.
- Inside each table show the player's chips/bags/pages live.

### `src/ui.js` + `src/ui.css` (prefix `vn-`) owner: UI agent
`VN.UI.start(rootEl)` boots everything else: title, seat setup, flow, HUD, overlays. Hot reload:
```
// at the very end of ui.js (inside its IIFE):
function boot(){ const data = (root.claude && root.claude.hot && root.claude.hot.data) || {}; VN.UI.start(document.getElementById('app'), data.state || null);
  root.claude?.hot?.snapshot?.(() => ({ state: VN.UI.getState() })); }
if (typeof document !== 'undefined') { if (root.claude?.hot?.ready) root.claude.hot.ready(boot); else boot(); }
```
Flow (engine phases): title -> setup -> `toast` (VN.Toast) -> `turn` x players -> `race` (VN.Race) -> `event` (nudge screen)
-> `break` after leg 2 -> ... -> `dawn` (reveal). Use only engine functions to change state.
- Title: "Vault Night" marquee, one-line premise, Start a table, How to play.
- Setup: 4 seats (families), each Human or Bot (default: 4 humans; a "Play solo against 3 bots" shortcut). Optional
  short names. 2+ humans means hidden info is shown only after a pass-the-device curtain.
- Pass-the-device curtain: full screen, "Hand the device to Rust Saints", a hold-to-reveal or tap button "I'm Rust Saints".
  Only for human turns when 2+ humans; after locking in, a "Hide and pass" curtain before the next human.
- Private turn panel: your role card (Crew, or Inside Man with their Reason and Rat chips x/3, and Sellout available on the
  last leg if `E.canSellout`). Stats. Step 1 (optional, once): visit a table: Blackjack, High Table, Desperation Wheel,
  Back Room (pact), and only for the Inside Man "Make a call" (tip-off, `E.canTipOff`). Step 2: choose route
  Lit (7+d6, +1 bag, raises the Alarm) or Dark (4+d6, quiet), optional power-up (Ram needs a target), then Lock in.
- Back Room pact: choose a partner and what you give (`E.pactGiveOptions`). If partner is human (and 2+ humans), curtain to
  them, they see the offer (who, what they gave, what they must give, the effect) and accept with their own give, or refuse;
  curtain back. Bots answer with `E.Bot.acceptPact`. Then `E.applyPact`. Never reveal `res.rat` publicly.
- Bots take their turns automatically with a short visible beat ("Quiet Choir is at the blackjack table...") using `E.Bot.*`.
  For bot table play you may call engine apply functions directly (no table UI), mirroring tests/engine.sim.mjs.
- Race screen: `VN.Race.play`, then Continue. Show Croupier hunt / wake / betrayal callouts from `state.lastRace`.
- Event screen (shared, public): big d100 roll, the 7 event bands as a strip with the marker, each family's nudge
  buttons (-10 / +10, cost shown, `E.canNudge`), bots nudge via `E.Bot.nudge`, then "Let it ride" -> `E.resolveEvent`.
- Break screen after leg 2 (`phase==='break'`): `E.drawBreak` card reveal, Croupier wakes, path name; Continue.
- HUD always visible in play: leg x/5 in Limelight, Alarm meter 0-10 (with wake at 5 and lockdown at 10 marked), Trust meter 0-10
  with zones cold (0-2) / uneasy / cozy (7-10) and what each zone does, the Croupier eye (closed, watching, awake, powered
  down; stacks knocked x/3), Ledger pages left, and each family's public chips/bags/pages/holdings/power-up count.
- Dawn: dramatic reveal sequence: who owns Marrowport (or "The House wins" on lockdown), the Inside Man flip with their Reason,
  the Sellout if called, the twist line, each family's survival line, final standings, a "Gilded Crown" badge for the winner
  (abstract crown mark, not a character), Play again.
- Rules overlay "How to play" reachable from title and HUD: short, scannable.
- Mute toggle (VN.Sfx). Call `VN.Sfx.unlock()` on first click.
- Log drawer with `state.log` (public lines only; engine never logs secret info).

## Testing
No real browser is available. Use Node 22 and jsdom at `/tmp/jsd/node_modules/jsdom` (already installed; import with
`createRequire` from that path). Logic tests: see `tests/engine.sim.mjs`. Each module must have a jsdom smoke test in
`tests/` that loads its file(s) and exercises its main function to completion without throwing (stub
requestAnimationFrame/timers as needed). Run `node build.mjs` at the end to check concatenation, and
`node --check` on the extracted script if useful.
