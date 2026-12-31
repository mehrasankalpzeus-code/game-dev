# Alongside

Be in the same room while you each do your thing. Three test spaces that share one core:

- **Window Wall** (`wall.html`): everyone's screen as a small, slow tile on one wall. Lean in on a tile to see it sharp.
- **Night Loft** (`loft.html`): a cozy 3D loft. Everyone gets a desk with their screen on the monitor. Walk over to glance, step up to see it sharp. Voices get louder as you get closer.
- **Focus Table** (`focus.html`): a round table with one shared focus timer. Screens stay soft while you focus, voices open on the break.

Add `?demo=1` to any space to try it alone with pretend friends.

## How it works

- Screens, voice and chat go straight between browsers over WebRTC (peer to peer). Public MQTT relays only help people find each other, through [Trystero](https://github.com/dmotz/trystero). Nothing is recorded or stored.
- Each viewer asks for the quality they need. A screen is sent at 3 fps and half size by default, and at 24 fps full size only to the person who leans in (`RTCRtpSender.setParameters`).
- Blur sends a soft, 4 fps canvas copy instead of the real screen.
- Room sound (`src/core/ambience.js`), all made live with Web Audio, no sound files:
  - Soft keyboard clicks when a friend's screen changes a little, like typing. A screen that changes a lot (scrolling, video) stays quiet.
  - Voices and keys come from where the friend sits: their tile, their seat, or their spot in the loft.
  - One shared room radio (café, lo-fi or rain). Anyone can change it, everyone hears it, each person sets their own volume.
- Installs as an app (PWA) from Chrome or Edge.

## Run it

```
npm install
npm run build              # bundles src/ into js/
python3 -m http.server 8080
```

Open http://localhost:8080/.

## Test it

`test/run.mjs` starts two headless Chromium browsers in separate contexts against a local MQTT broker (`node test/broker.mjs`) and checks that they find each other, that screens, chat, reactions and voice arrive, that lean-in raises the frame rate, and that the focus timer and the 3D loft stay in sync. `test/shots.mjs` takes laptop and phone screenshots of every space.

## Limits

- No TURN server yet, so very strict networks (some phone hotspots, office firewalls) may not connect.
- Mesh networking: works up to about 8 people a room. More needs a media server (SFU).
- Phones can join, watch and talk, but phone browsers can't share a screen.

## Windows app (free)

`desktop/` wraps the live site in a small Electron app: its own window, a tray icon, a screen picker, and Float, which pins a narrow window on top of your work. It loads the site, so site updates reach the app without a reinstall.

- Build: `cd desktop && npm install && npm run dist` (needs `nsis`). Output: `dist/Alongside-Setup.exe`.
- Test: `xvfb-run -a node test/app.mjs` with the site served on port 8080 and the test broker running.
- It isn't code-signed (signing costs money), so Windows shows "Windows protected your PC" once. Click More info, then Run anyway.
