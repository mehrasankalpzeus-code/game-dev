// jsdom smoke test for src/tables.js: drives Blackjack, High Table and the Desperation Wheel to completion
// through their real buttons and checks the engine state after each path.
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import assert from 'assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire('/tmp/jsd/node_modules/');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body><main id="app"></main></body></html>', { runScripts: 'outside-only' });
const w = dom.window;
// Fast timers and a fake animation clock (50 ms per frame) so a 3.3 s spin takes ~66 frames.
let clock = 1000;
w.setTimeout = (fn) => setImmediate(fn);
w.requestAnimationFrame = (fn) => setImmediate(() => { clock += 50; fn(clock); });
w.eval(readFileSync(join(here, '../src/engine.js'), 'utf8'));
w.eval(readFileSync(join(here, '../src/tables.js'), 'utf8'));
const E = w.VN.Engine, T = w.VN.Tables;
assert.equal(typeof T.blackjack, 'function');
assert.equal(typeof T.highTable, 'function');
assert.equal(typeof T.wheel, 'function');

const played = [];
const sfx = { play: (n) => played.push(n) };
const allText = [];
const tick = () => new Promise((r) => setImmediate(r));
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

function fresh(seed) {
  const s = E.create({ seed, seats: E.FAMILY_ORDER.map((f) => ({ fam: f, human: true })) });
  E.resolveToast(s, { winner: null, early: [] });
  return s;
}
function host() { const d = w.document.createElement('div'); w.document.getElementById('app').replaceChildren(d); return d; }
async function waitAny(h, sels, tries = 4000) {
  for (let i = 0; i < tries; i++) {
    for (const sel of sels) { const el = h.querySelector(sel); if (el && !el.disabled) return [sel, el]; }
    await tick();
  }
  throw new Error('timed out waiting for ' + sels.join(' | ') + '\n' + h.textContent.slice(0, 400));
}
async function click(h, sel) { const [, el] = await waitAny(h, [sel]); el.click(); }
async function finish(h, promise) {
  await click(h, '[data-act="done"]');
  allText.push(h.textContent);
  return promise;
}
const snap = (s) => JSON.stringify(s);

// ---------------- Blackjack ----------------
async function playBlackjack(s, pid, bet, strategy, extra) {
  const h = host();
  const p = T.blackjack(h, Object.assign({ state: s, pid, E, sfx, reducedMotion: true }, extra || {}));
  await click(h, `[data-act="bet-${bet}"]`);
  await click(h, '[data-act="deal"]');
  for (;;) {
    const [sel, el] = await waitAny(h, ['[data-act="hit"]', '[data-act="done"]']);
    if (sel.includes('done')) break;
    if (strategy === 'stand') { await click(h, '[data-act="stand"]'); break; }
    el.click();
  }
  const res = await finish(h, p);
  const v = h.querySelector('.tb-verdict-word');
  return { res, h, verdict: v ? v.textContent : '' };
}
{ // leave before staking
  const s = fresh(11); const pid = s.order[0]; const before = snap(s);
  const h = host();
  const p = T.blackjack(h, { state: s, pid, E, sfx, reducedMotion: true });
  ok(h.querySelector('.tb-felt') && h.querySelector('.tb-purse'), 'blackjack renders felt and purse');
  ok(/raises the Alarm by 1/.test(h.textContent), 'bust warning shown before the deal');
  ok(/still asleep/.test(h.textContent), 'croupier state explained');
  await click(h, '[data-act="leave"]');
  ok((await p) === null, 'leave resolves null');
  ok(snap(s) === before, 'leave changes nothing');
}
{ // bet buttons are capped by chips
  const s = fresh(12); const pid = s.order[0]; E.player(s, pid).chips = 2;
  const h = host(); const p = T.blackjack(h, { state: s, pid, E, reducedMotion: true });
  ok(h.querySelector('[data-act="bet-3"]').disabled && !h.querySelector('[data-act="bet-2"]').disabled, 'bet 3 disabled with 2 chips');
  await click(h, '[data-act="leave"]'); await p;
}
let bust = null;
for (let seed = 1; seed < 400 && !bust; seed++) { // always hit until bust or 21
  const s = fresh(seed); const pid = s.order[0]; const p0 = E.player(s, pid);
  const chips = p0.chips, alarm = s.alarm;
  const r = await playBlackjack(s, pid, 2, 'hit');
  if (r.res.outcome === 'bust') {
    bust = r;
    ok(r.res.chipsDelta === -2 && p0.chips === chips - 2, 'bust costs the bet');
    ok(s.alarm === alarm + 1, 'bust raises the Alarm by 1');
    ok(p0.tableUsed === true, 'table marked used');
    ok(r.verdict === 'Bust', 'bust verdict shown');
    ok(/busted/.test(r.res.summary), 'bust summary');
    ok(r.h.querySelectorAll('.tb-card').length >= 5, 'cards were dealt');
  }
}
ok(!!bust, 'found a blackjack bust');
let knock = null;
for (let seed = 1; seed < 400 && !knock; seed++) { // croupier awake, 1 win banked: next win knocks a stack
  const s = fresh(seed); const pid = s.order[0];
  s.croupier.awake = true; s.croupier.wins = 1; s.alarm = 5;
  const r = await playBlackjack(s, pid, 1, 'stand');
  if (r.res.outcome === 'win' || r.res.outcome === 'blackjack') {
    knock = r;
    ok(s.croupier.wins === 2 && s.croupier.stacks === 1, 'two wins knock a stack');
    ok(r.res.knocked && r.res.knocked.knocked, 'result reports the knock');
    ok(/chip stack/.test(r.h.textContent), 'knock explained in the verdict');
    ok(r.res.chipsDelta > 0, 'win pays');
  }
}
ok(!!knock, 'found a blackjack win with the Croupier awake');
{ // full motion path once (deal/flip waits, no reduced motion)
  const s = fresh(77); const pid = s.order[1];
  const r = await playBlackjack(s, pid, 1, 'stand', { reducedMotion: false });
  ok(['win', 'blackjack', 'lose', 'push', 'bust'].includes(r.res.outcome), 'blackjack with motion completes: ' + r.res.outcome);
}
{ // no chips: only Leave
  const s = fresh(13); const pid = s.order[0]; E.player(s, pid).chips = 0;
  const h = host(); const p = T.blackjack(h, { state: s, pid, E, reducedMotion: true });
  ok(!h.querySelector('[data-act="deal"]'), 'no deal button without chips');
  await click(h, '[data-act="leave"]'); ok((await p) === null, 'no-chip leave null');
}
{ // table already used this turn
  const s = fresh(14); const pid = s.order[0]; E.player(s, pid).tableUsed = true;
  const h = host(); const p = T.blackjack(h, { state: s, pid, E, reducedMotion: true });
  ok(/already played a table/.test(h.textContent), 'used-table notice');
  await click(h, '[data-act="leave"]'); ok((await p) === null, 'used-table leave null');
}

// ---------------- High Table ----------------
async function playHigh(s, pid, rival, stakeKey, move) {
  const h = host();
  const p = T.highTable(h, { state: s, pid, E, sfx, reducedMotion: true });
  await click(h, `[data-act="rival-${rival}"]`);
  await click(h, `[data-act="stake-${stakeKey}"]`);
  ok(/Trust drops by 1/.test(h.textContent) && /tie/.test(h.textContent), 'high table stakes explained');
  await click(h, '[data-act="draw"]');
  await click(h, `[data-act="${move}"]`);
  const res = await finish(h, p);
  return { res, h };
}
{ // leave + reasons for missing stakes
  const s = fresh(21); const pid = s.order[0]; const rival = s.order[1]; const before = snap(s);
  const h = host(); const p = T.highTable(h, { state: s, pid, E, sfx, reducedMotion: true });
  await click(h, `[data-act="rival-${rival}"]`);
  const page = h.querySelector('[data-act="stake-page"]');
  ok(page.disabled && /neither of you has pages/.test(page.textContent), 'page stake disabled with reason');
  await click(h, '[data-act="leave"]');
  ok((await p) === null && snap(s) === before, 'high table leave changes nothing');
}
{ // they have no pages
  const s = fresh(22); const pid = s.order[0]; const rival = s.order[1];
  E.player(s, pid).pages = 1; s.pagesLeft = 4;
  const h = host(); const p = T.highTable(h, { state: s, pid, E, reducedMotion: true });
  await click(h, `[data-act="rival-${rival}"]`);
  ok(/they have no pages/.test(h.querySelector('[data-act="stake-page"]').textContent), 'they-have-no-pages reason');
  await click(h, '[data-act="leave"]'); await p;
}
let tie = null, decisive = null;
for (let seed = 1; seed < 600 && !(tie && decisive); seed++) {
  const s = fresh(seed * 31); const pid = s.order[0]; const rival = s.order[2];
  const a = E.player(s, pid), b = E.player(s, rival);
  const ca = a.chips, cb = b.chips, trust = s.trust;
  const move = seed % 2 ? 'hold' : 'swap';
  const r = await playHigh(s, pid, rival, 'c2', move);
  ok(s.trust === trust - 1, 'High Table costs 1 Trust');
  if (r.res.winner === null && !tie) {
    tie = r;
    ok(a.chips === ca - 2 && b.chips === cb - 2, 'tie sends both stakes to the House');
    ok(/tie/i.test(r.h.querySelector('.tb-verdict').textContent), 'tie verdict');
  } else if (r.res.winner && move === 'swap' && !decisive) {
    decisive = r;
    ok(a.chips + b.chips === ca + cb, 'decisive duel conserves chips');
    ok(r.res.label === '2 chips', 'label from engine');
    ok(Math.abs(a.chips - ca) === 2, 'winner takes 2');
    ok(r.h.querySelector('.tb-card-win'), 'winning card marked');
  }
}
ok(!!tie, 'found a High Table tie');
ok(!!decisive, 'found a decisive High Table duel after a swap');

// ---------------- Desperation Wheel ----------------
async function playWheel(s, pid, stakeKey, color, extra) {
  const h = host();
  const p = T.wheel(h, Object.assign({ state: s, pid, E, sfx, reducedMotion: true }, extra || {}));
  ok(h.querySelector('[data-act="spin"]').disabled, 'spin locked until stake and color chosen');
  await click(h, `[data-act="stake-${stakeKey}"]`);
  await click(h, `[data-act="bet-${color}"]`);
  ok(/win 6 chips/.test(h.textContent) && /green 0/.test(h.textContent), 'wheel stakes explained');
  await click(h, '[data-act="spin"]');
  const res = await finish(h, p);
  return { res, h };
}
{ // leave
  const s = fresh(31); const pid = s.order[0]; const before = snap(s);
  const h = host(); const p = T.wheel(h, { state: s, pid, E, sfx, reducedMotion: true });
  await click(h, '[data-act="stake-business"]');
  await click(h, '[data-act="leave"]');
  ok((await p) === null && snap(s) === before, 'wheel leave changes nothing');
}
let lostRun = null;
for (let seed = 1; seed < 200 && !lostRun; seed++) {
  const s = fresh(seed * 7); const pid = s.order[0]; const p0 = E.player(s, pid); const chips = p0.chips;
  const r = await playWheel(s, pid, 'safehouse', 'red');
  if (!r.res.won) {
    lostRun = r;
    ok(p0.holdings.safehouse === false && r.res.lost === 'safehouse', 'losing spin takes the staked Holding');
    ok(p0.chips === chips && r.res.chipsDelta === 0, 'loss pays nothing');
    ok(r.res.color !== 'red' && E.pocketColor(r.res.pocket) === r.res.color, 'pocket color matches engine');
    ok(r.h.querySelector('.tb-holding-lost'), 'lost holding struck through live');
    ok(/lost your Safehouse/.test(r.res.summary), 'wheel loss summary');
  }
}
ok(!!lostRun, 'found a wheel loss');
let winRun = null;
for (let seed = 1; seed < 200 && !winRun; seed++) { // win back a lost Safehouse by staking 2 bags
  const s = fresh(seed * 13); const pid = s.order[0]; const p0 = E.player(s, pid);
  p0.holdings.safehouse = false; p0.bags = 2; const chips = p0.chips;
  const r = await playWheel(s, pid, 'bags', 'black');
  if (r.res.won) {
    winRun = r;
    ok(p0.chips === chips + 6 && r.res.restored === 'safehouse' && p0.holdings.safehouse, 'win pays 6 and restores the Holding');
    ok(p0.bags === 2, 'winning stake is kept');
  }
}
ok(!!winRun, 'found a wheel win');
{ // full motion: the ball must come to rest in the engine's pocket
  const s = fresh(4242); const pid = s.order[0];
  const r = await playWheel(s, pid, 'business', 'red', { reducedMotion: false });
  const svg = r.h.querySelector('.tb-wheel-svg');
  const rot = +/rotate\(([-\d.]+)/.exec(svg.querySelector('.tb-rotor').getAttribute('transform'))[1];
  const ball = svg.querySelector('.tb-ball');
  const x = +ball.getAttribute('cx') - 160, y = +ball.getAttribute('cy') - 160;
  const abs = (Math.atan2(x, -y) * 180) / Math.PI;
  const rel = (((abs - rot) % 360) + 360) % 360;
  const idx = T._wheelOrder.indexOf(r.res.pocket);
  const want = (idx * 360) / 13;
  const diff = Math.min(Math.abs(rel - want), 360 - Math.abs(rel - want));
  ok(diff < 1, `ball rests in pocket ${r.res.pocket} (off by ${diff.toFixed(2)} deg)`);
  ok(svg.querySelector('.tb-pk-hit .tb-pk-num').textContent === String(r.res.pocket), 'landed pocket highlighted');
  ok(played.includes('spin') && played.includes('ball') && played.includes('tick'), 'spin, ball and tick sounds fired');
}
{ // nothing to stake
  const s = fresh(32); const pid = s.order[0]; const p0 = E.player(s, pid);
  p0.holdings = { relative: false, safehouse: false, business: false }; p0.bags = 1;
  const h = host(); const p = T.wheel(h, { state: s, pid, E, reducedMotion: true });
  ok(/neither left to stake/.test(h.textContent), 'nothing-to-stake notice');
  await click(h, '[data-act="leave"]'); ok((await p) === null, 'nothing-to-stake leave null');
}

// ---------------- bot mode (spectator) ----------------
for (const [name, fn] of [['blackjack', T.blackjack], ['highTable', T.highTable], ['wheel', T.wheel]]) {
  const s = fresh(900 + name.length); const pid = s.order[3]; const p0 = E.player(s, pid);
  if (name === 'wheel') p0.holdings.business = false;
  const h = host();
  const res = await fn(h, { state: s, pid, E, reducedMotion: false, isBot: true });
  ok(res && typeof res.summary === 'string' && p0.tableUsed, `bot ${name} plays itself: ${res.summary}`);
  allText.push(h.textContent);
}

// ---------------- copy rules ----------------
const text = allText.join('\n');
ok(!/[\u2014\u2192]/.test(text), 'no em-dashes or arrows in table copy');
ok(!/\$|price|buy|purchase/i.test(text), 'no purchase language');
ok(played.includes('card') && played.includes('flip') && played.includes('bust'), 'card, flip and bust sounds fired');

console.log(`tables smoke: ${checks} checks passed`);
console.log(`  blackjack bust: ${bust.res.summary}`);
console.log(`  blackjack knock: ${knock.res.summary}`);
console.log(`  high table tie: ${tie.res.summary}`);
console.log(`  high table swap: ${decisive.res.summary}`);
console.log(`  wheel loss: ${lostRun.res.summary}`);
console.log(`  wheel win: ${winRun.res.summary}`);
process.exit(0);
