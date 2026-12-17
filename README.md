# game-dev

Sankalp's indie game experiments.

## Titan Tumble (3D test build)

The newest test: a 3D party brawler for 2 to 6 players on one screen. A giant robot lands on a floating sky arena;
players carry power cores to its feet to topple it while shoving each other to steal gold. See `titan-tumble/README.md`.

## Vault Night (test build)

A pass-and-play heist race for 1 to 4 people on one screen, with bots filling empty seats. Four crime families race through
one night in the Gilded Hollow casino to steal the Ledger that owns the city of Marrowport. One of you secretly works for the House.

Open `index.html` in any modern browser. No install, no server.

### How a match goes
- **The Toast:** a quick reaction game. First to drink after the signal wins chips and a power-up.
- **Five legs.** On your turn you may visit one table (Blackjack against the Croupier, the High Table duel, the Desperation
  Wheel, or the Back Room for a pact), then pick the Lit route (fast, loud) or the Dark route (slow, quiet) and a power-up.
- **The race** pays out: 1st takes a Ledger page, the rest take bags or a power-up. Then the House rolls a d100 event that anyone can nudge.
- **The Alarm** wakes the Croupier at 5, and it hunts the leader. At 10 the vault locks and the House wins.
- **Trust** rises with pacts and falls with duels and rams. Too cold and the Croupier hits harder. Too cozy and the Inside Man grows strong.
- **The Break** after leg 2 splits the night into the Clean Run or the Long Night.
- **Dawn:** hold 3 Ledger pages to own the city, or have the best score. Then the Inside Man is revealed.

### Source
`src/` holds the parts; `node build.mjs` joins them into the single `index.html`.
- `engine.js`: rules, bots and balance (pure logic, no DOM)
- `ui.js`, `ui.css`: screens, HUD, pass-the-device curtains
- `tables.js`, `tables.css`: blackjack, High Table, Desperation Wheel
- `race.js`, `race.css`: the race and the opening toast
- `audio.js`: all sound, synthesized in the browser (no audio files)
- `docs/SPEC.md`: module contracts

### Tests
```
node tests/engine.sim.mjs 3000   # plays 3,000 bot matches and checks the rules never break
node tests/tables.smoke.mjs
node tests/race.smoke.mjs
node tests/audio.smoke.mjs
node tests/ui.flow.mjs           # clicks through whole matches in jsdom
```
The tests load jsdom from the path set at the top of each file; change it to wherever you install jsdom.
`tests/browser.tour.mjs` plays full matches in headless Chrome and saves screenshots (needs `playwright-core` and a Chrome build).

Play-money chips only. All art is drawn in code; no outside images or sounds.
