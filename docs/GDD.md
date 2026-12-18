# SUPERSTATE (working title) — one-page game plan

Status: prototype plan, Dec 18 2026. Confirmed by Sankalp: world-scale strategy, rival future nations as isometric cities, mini games decide the big moves, start from today's world, win by being the best or taking over the others. Everything else here is a proposal to test.

## Concept
A 20-minute world strategy game for 1–4 friends (bots fill the rest). Four nations start in 2026 and race to 2066. Each turn you pick one big move. Whenever a move is contested, a 10-second mini game settles it, so it plays like Civ with a party-game heartbeat ("strategic Mario Kart").

Player promise: watch your city grow from today's skyline into a wild future capital, and win the world by outplaying friends in quick duels.

## The four nations (isometric capitals)
| Nation | Look | Special move |
|---|---|---|
| Neo-Kyoto Union (Japan) | Cyberpunk: black towers, pink and cyan neon, holo billboards, torii | Ghost Hack: steal credits from any rival |
| Jade Mandate (China) | Tradcyber: pagoda towers, red and gold, jade holo rings, lanterns | Great Firewall: shield every region for one year |
| Brass Albion (England) | Victorian steampunk: brick and brass, clock tower, smokestacks, airships | Airship Fleet: claim a region anywhere, ignoring borders |
| Apex Corporate States (USA) | Megacorporate: glass megatowers, corp holo logo, highways | Hostile Buyout: buy a neutral region with credits |

USA has a second path: the Commons, a made-up grassroots people's movement. Growing it (3 steps) costs corporate income at first, then flips the capital's look (gardens, solar, co-ops) and gives the best income in the game. All nations get equal-strength options; no real people or parties appear.

## Core loop (one turn = one 5-year "era", 8 eras)
1. Income: credits = 3 + regions held + city tier.
2. Every nation picks ONE move:
   - Build: pay 4 × tier, city grows a tier (new buildings appear). Tier adds Power and income.
   - Expand: claim a neutral neighbour region. Contested by the region's locals: win a mini game.
   - Strike: pay 3, take a rival region next to yours. Defender plays the same mini game; higher score wins. Striking a capital needs a stronger score (defender + tier bonus). Taking a capital absorbs that nation.
   - Pact: you and a rival each give up 3 credits (the sacrifice). For 3 eras you both earn +2 and can't strike each other.
   - Special: the nation's special move (cost 5).
3. World Event: a d100 roll hits everyone (solar flare, AI boom, megastorm, trade summit, rogue AI, etc.).
4. Score shows; next era.

Win: highest Power after 2066 (Power = regions × 2 + tier × 3 + credits ÷ 5), or absorb every rival capital for a Total Takeover.

## Mini games (10 seconds, tap or click, one hand on a phone)
- Signal Hack: stop the sweeping needle inside the green zone, 3 times.
- Crowd Rally: tap as fast as you can.
- Cargo Drop: slide the catcher to grab falling crates, dodge bombs.
- Code Lock: repeat a glowing 4–6 step pattern.
Bots get a simulated score based on nation and luck. With two humans, both play in turn on the same device.

## Art direction
Low-poly isometric dioramas under a dusk sky, strong bloom on neon and lights, soft shadows. Each capital is a hex plinth city that visibly grows with each tier. Neutral regions are hex islands with terrain props (ice, desert, jungle, plains). Owned land glows in the owner's colour. UI: dark glass panels, Orbitron headings, Rajdhani body text.

## First 3 scenes to build
1. World board: ocean, 18 hex regions laid out like a stylised world map, 4 capitals.
2. Capital close-up: tap a capital to zoom into its isometric city (tiers 1–5).
3. Duel screen: mini game overlay with both nations' banners and a result splash.

## Tools
Playtest bug catcher: F8 (or the bug button on phones) pauses, keeps the last 30 seconds of frames and events, and lets you pin comments with IDs (B1, B2…) to paste back to Claude.

## Out of scope for this test
Online play, accounts, shop, music score, more nations (India, EU, Brazil are easy adds), saving a game.

## Open questions to test
- Is one move per era enough choice, or does it need two?
- Do 10-second mini games feel fair against bots?
- Is 8 eras the right length for a phone session?
