// jsdom smoke test for src/race.js: VN.Race.play and VN.Toast.play run to completion on a fake clock.
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import assert from 'assert/strict';

const require = createRequire('/tmp/jsd/node_modules/');
const { JSDOM } = require('jsdom');
const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, '../src/race.js'), 'utf8');

function makeWorld() {
  const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { runScripts: 'outside-only' });
  const w = dom.window;
  // fake clock: one queue for timeouts and animation frames
  const clock = { now: 0, seq: 0, q: [] };
  w.setTimeout = (cb, ms) => { const id = ++clock.seq; clock.q.push({ id, t: clock.now + Math.max(0, ms || 0), cb }); return id; };
  w.clearTimeout = (id) => { const i = clock.q.findIndex((x) => x.id === id); if (i >= 0) clock.q.splice(i, 1); };
  w.requestAnimationFrame = (cb) => w.setTimeout(() => cb(clock.now), 16);
  w.cancelAnimationFrame = (id) => w.clearTimeout(id);
  Object.defineProperty(w.performance, 'now', { value: () => clock.now, configurable: true });
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  // count document key listeners so we can check cleanup
  const keyListeners = new Set();
  const add = w.document.addEventListener.bind(w.document), rem = w.document.removeEventListener.bind(w.document);
  w.document.addEventListener = (type, fn, o) => { if (type === 'keydown') keyListeners.add(fn); return add(type, fn, o); };
  w.document.removeEventListener = (type, fn, o) => { if (type === 'keydown') keyListeners.delete(fn); return rem(type, fn, o); };
  w.eval(code);
  const sounds = [];
  const sfx = { play: (name) => sounds.push(name) };
  return { w, clock, keyListeners, sounds, sfx, host: w.document.getElementById('host') };
}

// advance the fake clock until the promise settles; onTick runs after every timer
async function drive(world, promise, onTick, maxMs = 30000) {
  let settled = false, value, error;
  promise.then((v) => { settled = true; value = v; }, (e) => { settled = true; error = e; });
  const flush = () => new Promise((r) => setImmediate(r));
  await flush();
  while (!settled) {
    const { clock } = world;
    if (!clock.q.length) throw new Error('timer queue empty before the promise settled');
    clock.q.sort((a, b) => a.t - b.t || a.id - b.id);
    const next = clock.q.shift();
    clock.now = next.t;
    if (clock.now > maxMs) throw new Error('ran past ' + maxMs + 'ms of fake time');
    next.cb();
    if (onTick) onTick(clock.now);
    await flush();
  }
  if (error) throw error;
  return value;
}

const FAM = {
  velvet: { name: 'Velvet Hands', suit: '\u2665', color: '#e0567a' },
  rust: { name: 'Rust Saints', suit: '\u2666', color: '#e09a3a' },
  choir: { name: 'Quiet Choir', suit: '\u2660', color: '#4fc3c0' },
  lantern: { name: 'Lantern Street', suit: '\u2663', color: '#9bd06a' },
};
const racer = (id, o) => ({ id, ...FAM[id], ...o });

// ---------- race: 4 racers with ram, boost and smoke ----------
{
  const world = makeWorld();
  const racers = [
    racer('velvet', { route: 'lit', speed: 11, place: 2, power: 'ram', target: 'choir', parts: ['Lit 7 + die 4'], got: ['1 bag grabbed on the Lit route', '2 bags', 'stole a bag from Quiet Choir'] }),
    racer('rust', { route: 'dark', speed: 12, place: 1, power: 'boost', target: null, parts: ['Dark 4 + die 4', 'Boost +4'], got: ['a Ledger page'] }),
    racer('choir', { route: 'lit', speed: 6, place: 4, power: null, target: null, parts: ['Lit 7 + die 2', 'rammed \u22123'], got: ['1 bag grabbed on the Lit route', 'a Smoke'] }),
    racer('lantern', { route: 'lit', speed: 9, place: 3, power: 'smoke', target: null, parts: ['Lit 7 + die 3', 'no safehouse \u22121'], got: ['1 bag grabbed on the Lit route', '1 bag'] }),
  ];
  const seen = { count: false, impact: false, boostVisible: false, puffs: 0, finishPhase: false, nan: false, maxTokens: 0 };
  const host = world.host;
  const p = world.w.VN.Race.play(host, { leg: 3, legs: 5, racers, sfx: world.sfx });
  const t0 = Date.now();
  await drive(world, p, () => {
    const cd = host.querySelector('.race-count-leg');
    if (cd && cd.textContent === 'Leg 3 of 5') seen.count = true;
    if (host.querySelector('.race-impact')) seen.impact = true;
    const trail = host.querySelector('.race-token[data-id="rust"]') && [...host.querySelectorAll('.race-trail')].some((t) => Number(t.getAttribute('opacity')) > 0.5);
    if (trail) seen.boostVisible = true;
    seen.puffs = Math.max(seen.puffs, host.querySelectorAll('.race-puff').length);
    if (host.querySelector('.race-root')?.getAttribute('data-phase') === 'finish') seen.finishPhase = true;
    for (const g of host.querySelectorAll('[transform]')) if (/NaN/.test(g.getAttribute('transform'))) seen.nan = true;
  });
  const rootEl = host.querySelector('.race-root');
  assert.equal(rootEl.getAttribute('data-phase'), 'results');
  assert.equal(rootEl.getAttribute('data-finish-order'), 'rust,velvet,lantern,choir', 'tokens cross the line in place order');
  assert.ok(seen.count, 'countdown shows Leg 3 of 5');
  assert.ok(seen.impact, 'ram impact flash appeared');
  assert.ok(seen.boostVisible, 'boost streak was visible');
  assert.ok(seen.puffs > 3, 'smoke left a haze trail');
  assert.ok(seen.finishPhase, 'race reached the photo finish beat on its own');
  assert.ok(!seen.nan, 'no NaN positions');
  const rows = [...host.querySelectorAll('.race-row')];
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((r) => r.querySelector('.race-row-name').firstChild.textContent), ['Rust Saints', 'Velvet Hands', 'Lantern Street', 'Quiet Choir']);
  assert.match(rows[0].textContent, /Boost \+4/);
  assert.match(rows[1].textContent, /Ram on Quiet Choir/);
  assert.match(rows[3].textContent, /rammed \u22123/);
  assert.match(rows[0].textContent, /Got a Ledger page/);
  assert.ok(!host.querySelector('.race-count'), 'countdown overlay removed');
  assert.ok(!host.querySelector('.race-skip'), 'skip button removed');
  for (const s of ['race-start', 'race-end', 'whoosh', 'nudge']) assert.ok(world.sounds.includes(s), 'sfx ' + s);
  // the last token parked past the arch, all positions finite
  for (const g of host.querySelectorAll('.race-token')) assert.match(g.getAttribute('transform'), /^translate\(-?[\d.]+ -?[\d.]+\)$/);
  console.log(`race: ok in ${world.clock.now} ms of fake time (${Date.now() - t0} ms real), order ${rootEl.getAttribute('data-finish-order')}`);
}

// ---------- race: skip button and reduced motion, no sfx at all ----------
{
  const world = makeWorld();
  const racers = [racer('choir', { route: 'dark', speed: 5, place: 2 }), racer('rust', { route: 'dark', speed: 6, place: 1, power: 'ram', target: 'choir' })];
  const p = world.w.VN.Race.play(world.host, { leg: 1, legs: 5, racers });
  await drive(world, p, (t) => { if (t > 1600) { const b = world.host.querySelector('.race-skip'); if (b) b.click(); } });
  assert.equal(world.host.querySelector('.race-root').getAttribute('data-finish-order'), 'rust,choir');
  const world2 = makeWorld();
  const p2 = world2.w.VN.Race.play(world2.host, { leg: 5, legs: 5, racers, reducedMotion: true });
  await drive(world2, p2);
  assert.equal(world2.clock.now, 0, 'reduced motion resolves at once');
  assert.equal(world2.host.querySelectorAll('.race-row').length, 2);
  console.log('race: skip and reduced motion ok');
}

// ---------- toast: 2 humans + 2 bots, one early press, human wins ----------
{
  const world = makeWorld();
  let r = 0.37; const rng = () => { r = (r * 9301 + 49297) % 233280 / 233280; return r; };
  const players = [
    { id: 'velvet', ...FAM.velvet, human: true, key: 'q' },
    { id: 'rust', ...FAM.rust, human: true, key: 'p' },
    { id: 'choir', ...FAM.choir, human: false, key: 'z' },
    { id: 'lantern', ...FAM.lantern, human: false, key: 'm' },
  ];
  const host = world.host;
  const key = (k) => world.w.document.dispatchEvent(new world.w.KeyboardEvent('keydown', { key: k, bubbles: true }));
  const p = world.w.VN.Toast.play(host, { players, rng, sfx: world.sfx });
  assert.match(host.querySelector('.toast-rule').textContent, /Drink/);
  key('q'); // before start: ignored
  host.querySelector('.toast-start').click();
  let pressedEarly = false, signalAt = null, phases = new Set();
  const out = await drive(world, p, (t) => {
    const ph = host.querySelector('.toast-root').getAttribute('data-phase');
    phases.add(ph);
    if (!pressedEarly && ph === 'ready' && t > 200) { pressedEarly = true; key('Q'); }
    if (ph === 'signal' && signalAt == null) { signalAt = t; world.w.setTimeout(() => key('p'), 120); }
  });
  assert.deepEqual(JSON.parse(JSON.stringify(out)), { winner: 'rust', early: ['velvet'] });
  assert.ok(phases.has('ready') && phases.has('signal') && phases.has('result'));
  assert.equal(host.querySelector('.toast-zone[data-id="velvet"]').getAttribute('data-state'), 'early');
  assert.equal(host.querySelector('.toast-zone[data-id="rust"]').getAttribute('data-state'), 'win');
  assert.match(host.querySelector('.toast-result').textContent, /Rust Saints drinks first/);
  assert.equal(world.keyListeners.size, 0, 'keyboard listener removed when the toast resolves');
  for (const s of ['early', 'toast', 'heartbeat', 'clink']) assert.ok(world.sounds.includes(s), 'sfx ' + s);
  console.log(`toast: ok, signal at ${Math.round(signalAt)} ms, result ${JSON.stringify(out)}`);
}

// ---------- toast: humans stay still, a bot wins in the 380 to 750 ms window; tap zone early ----------
{
  const world = makeWorld();
  const players = [
    { id: 'velvet', ...FAM.velvet, human: true, key: 'q' },
    { id: 'rust', ...FAM.rust, human: true, key: 'p' },
    { id: 'choir', ...FAM.choir, human: false, key: 'z' },
    { id: 'lantern', ...FAM.lantern, human: false, key: 'm' },
  ];
  const rng = () => 0.5;
  const host = world.host;
  const p = world.w.VN.Toast.play(host, { players, rng });
  host.querySelector('.toast-start').click();
  let tapped = false, signalAt = null, wonAt = null;
  const out = await drive(world, p, (t) => {
    const ph = host.querySelector('.toast-root').getAttribute('data-phase');
    if (!tapped && ph === 'ready') { tapped = true; host.querySelector('.toast-zone[data-id="rust"]').click(); }
    if (ph === 'signal' && signalAt == null) signalAt = t;
    if (ph === 'result' && wonAt == null) wonAt = t;
  });
  assert.equal(out.winner, 'choir');
  assert.deepEqual([...out.early], ['rust']);
  assert.ok(wonAt - signalAt >= 380 && wonAt - signalAt <= 750, 'bot reaction in range: ' + (wonAt - signalAt));
  assert.equal(world.keyListeners.size, 0);
  console.log(`toast: bot win ok (${Math.round(wonAt - signalAt)} ms)`);
}

// ---------- toast: everyone early with no bots ----------
{
  const world = makeWorld();
  const players = [
    { id: 'velvet', ...FAM.velvet, human: true, key: 'q' },
    { id: 'rust', ...FAM.rust, human: true, key: 'p' },
  ];
  const host = world.host;
  const key = (k) => world.w.document.dispatchEvent(new world.w.KeyboardEvent('keydown', { key: k, bubbles: true }));
  const p = world.w.VN.Toast.play(host, { players, rng: () => 0.9, reducedMotion: true });
  host.querySelector('.toast-start').click();
  let n = 0;
  const out = await drive(world, p, () => { if (n++ === 1) { key('q'); key('p'); } });
  assert.deepEqual(JSON.parse(JSON.stringify(out)), { winner: null, early: ['velvet', 'rust'] });
  assert.equal(world.keyListeners.size, 0);
  console.log('toast: all early ok');
}
// ---------- race fed by the real engine's state.lastRace.rows ----------
{
  const world = makeWorld();
  world.w.eval(readFileSync(join(here, '../src/engine.js'), 'utf8'));
  const E = world.w.VN.Engine;
  for (const seed of [3, 11, 42]) {
    const st = E.create({ seed, seats: E.FAMILY_ORDER.map((f) => ({ fam: f, human: false })) });
    E.resolveToast(st, { winner: st.players[0].id, early: [] });
    st.players.forEach((pl) => { if (!pl.powerups.includes('ram')) pl.powerups = ['ram']; });
    let guard = 0;
    while (st.phase === 'turn' && guard++ < 20) {
      const pl = E.currentPlayer(st);
      const c = E.Bot.choose(st, pl.id);
      E.lockChoice(st, pl.id, c);
    }
    const lr = E.runRace(st);
    const racers = lr.rows.map((row) => { const f = E.FAMILIES[E.player(st, row.id).fam];
      return { id: row.id, name: f.name, suit: f.suit, color: f.color, route: row.route, speed: row.speed, place: row.place,
        power: row.power, target: row.target, parts: row.parts, got: row.got }; });
    world.host.textContent = '';
    const p = world.w.VN.Race.play(world.host, { leg: lr.leg, legs: E.LEGS, racers });
    await drive(world, p, null, world.clock.now + 30000);
    const want = lr.rows.slice().sort((a, b) => a.place - b.place).map((r) => r.id).join(',');
    assert.equal(world.host.querySelector('.race-root').getAttribute('data-finish-order'), want);
  }
  console.log('race: engine rows ok for 3 seeds');
}
console.log('race.smoke: all passed');
