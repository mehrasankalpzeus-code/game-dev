# SUPERSTATE (working title)

A 3D isometric world strategy game for the browser. Four invented future nations race from 2026 to 2066:
Neo-Kyoto Union (cyberpunk), Jade Mandate (tradcyber), Brass Albion (Victorian steampunk) and the
Apex Corporate States (megacorporate, with a made-up grassroots "Commons" movement you can grow).
Contested moves are settled by 10-second mini games. Up to 4 people play pass-and-play on one device; bots fill the rest.

Plan: [../docs/GDD.md](../docs/GDD.md). All names, factions and art are invented and procedural (no real people, brands or parties).

## Run it
Serve this folder with any static server (`python3 -m http.server` from `superstate/`) and open `index.html`.
No build step: plain ES modules, three.js r170 vendored in `vendor/three` (MIT, see its LICENSE). Fonts: Orbitron and Rajdhani (SIL OFL, in `assets/fonts`).

## Code map
- `js/main.js` renderer, isometric camera, input, boot. `js/flow.js` the turn loop.
- `js/world.js` hex board, ocean, effects. `js/cities/*.js` the four procedural capitals (5 tiers each).
- `js/game.js` rules, `js/ai.js` bots, `js/minigames.js` Hack / Rally / Cargo / Code Lock.
- `js/ui.js` + `css/ui.css` screens and HUD, `js/audio.js` synth sound and music.
- `js/bugcatcher.js` F8 (or the Bug button): freezes the last 30 seconds, pin numbered notes on frames, copy a report.

## Checks (Node, no browser needed)
```
cd superstate
node --import ./tools/register.mjs tools/sim.mjs          # 500 bot games, balance stats
node --import ./tools/register.mjs tools/flow-test.mjs    # turn loop end to end with fake UI, 700 games
node --import ./tools/register.mjs tools/shader-lint.mjs  # every shader the board and cities build
node --import ./tools/register.mjs tools/check-city.mjs   # city draw-call and triangle budgets
```
Not yet tested on a real phone or GPU.
