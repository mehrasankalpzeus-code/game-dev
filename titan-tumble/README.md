# Titan Tumble (3D test build)

A giant robot crash-lands on a floating sky arena. 2 to 6 players on one screen work together to topple it,
and rob each other blind while they do it. Whoever is richest when it falls takes the crown.

## How a match goes
- **Topple it:** glowing power cores drop onto the arena. Pick one up and run it into the Titan's feet,
  or shove while carrying to throw it. Each hit is +10 gold and knocks off a chunk of health.
- **Rob them:** shove anyone to knock gold out of them. Shove a core carrier to steal the core.
  Knock someone off the edge for +5.
- **Survive:** the Titan lobs plasma punches at red circles (often at the leader), stomps out shockwaves you
  jump over, and sweeps an eye laser you also jump over. At half health it gets angry and attacks faster.
- **The end:** the final blow is worth +25. If the 2:30 clock runs out first, the Titan wins and everyone drops half their gold.
  The richest player wears a crown during the match, and the winner is remembered as the last champion.

Controls: Keyboard 1 is WASD, Space to jump, F or Left Shift to shove. Keyboard 2 is the arrows, / to jump, . to shove.
Gamepads use the stick, A to jump, X to shove. On a phone you get a touch stick with Jump and Shove buttons.
Empty seats are filled by bots.

## Run it
It uses ES modules, so it needs to be served rather than opened as a file:
```
cd titan-tumble
python3 -m http.server 8123
# then open http://localhost:8123
```

## Code
- `js/main.js`: game flow, match rules, scoring, cores, coins, camera, HUD
- `js/titan.js`: the Titan, its three attacks and rage phase
- `js/player.js`: player movement, jump, shove and throw, per-player recolour
- `js/bot.js`: bots (dodge, grab cores, deliver, rob)
- `js/world.js`: renderer, sky, lighting, post effects, the arena and islands
- `js/fx.js`: particles, telegraphs, shockwaves, camera shake
- `js/audio.js`: sound effects plus a synthesized music loop
- `js/input.js`: keyboards, gamepads, touch
- `vendor/three`: three.js r170 (MIT), loaded locally

Test hook: in the browser console, `__tt.botMatch(4)` plays a full bot match instantly and returns the result.

## Credits and licences
All third-party content is free for commercial use.
- 3D models and sound effects: Kenney (www.kenney.nl), CC0. Taken from Kenney's official GitHub starter kits
  (Starter Kit 3D Platformer, Starter Kit Basic Scene with the Mini Arena pack (additional credit Tony Schär),
  Starter Kit City Builder, Starter Kit FPS, Starter Kit Racing; the skid sound is by Landeplage, also CC0).
  Sounds were converted from OGG to MP3.
- The Titan: "RobotExpressive" by Tomás Laulhé (Quaternius), CC0, with modifications by Don McCurdy,
  from the three.js examples. Recoloured in code.
- Font: Lilita One by Juan Montoreano, SIL Open Font License 1.1 (`assets/fonts/OFL.txt`).
- three.js: MIT licence (`vendor/three/LICENSE`).
- Music is synthesized in code; no music files.

## Path to a real release (rough notes)
Two realistic routes. Prices are rough and worth re-checking before spending anything.

**1. Stay on the web first (cheapest, fastest to test with real players)**
- Host free on Cloudflare Pages or GitHub Pages; a domain is about $10 to $15 a year.
- Put it on itch.io (free, you set the revenue share) and pitch it to web portals like CrazyGames or Poki,
  which pay a share of ad revenue.
- Online play would need a small server for rooms (for example Cloudflare Workers with Durable Objects,
  roughly $5 a month to start).

**2. Steam (the "proper release" look)**
- Steam Direct costs $100 per game, paid back to you after the game earns $1,000.
- Port to a game engine: Godot is free and open source with no royalties; Unity Personal is free below a revenue limit.
  A three.js build can also be wrapped as a desktop app, but Godot gives better performance, controller support and Steam features.
- Couch party games get online play almost for free through Steam Remote Play Together.
- Budget beyond the fee: custom hero characters and a custom Titan from a freelance 3D artist (a few hundred to
  a couple of thousand dollars), music ($100 to $500 or CC0 tracks), capsule art for the store page, and a trailer.
- Suggested order: get 10 to 20 friend groups to play the web build, fix what they hate, then port to Godot for Steam.

## Not in this build yet
Online play, character select and skins, more arenas and bosses, a settings menu, and proper testing on real phones.
