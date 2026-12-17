// jsdom flow test for src/ui.js: clicks whole matches through to the dawn screen by button text.
// Runs: 2 humans + 2 bots, 4 humans, solo (1 human + 3 bots), each with the real race/toast/tables modules
// when they exist, plus a run with those modules removed to exercise ui.js's built-in fallbacks.
// Usage: node tests/ui.flow.mjs   (builds index.html first if it is missing)
import { createRequire } from 'module';
import { readFileSync, existsSync } from 'fs';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import path from 'path';

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '..');
const require = createRequire('/tmp/jsd/node_modules/');
const { JSDOM, VirtualConsole } = require('jsdom');

execSync('node build.mjs', { cwd: rootDir, stdio: 'ignore' });
const html = readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const REASONS_SNIPPETS = ['daughter\u2019s name is written', 'deed to their mother', 'chips will never cover', 'brother\u2019s file'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runMatch(label, { seats, strip = false, seed = 12345, maxSteps = 6000 }) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e.stack || e.message)));
  vc.on('error', (...a) => errors.push('console.error: ' + a.map((x) => (x && x.stack) || String(x)).join(' ')));
  let boot = null;
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, url: 'https://example.test/',
    beforeParse(w) {
      w.__vnFast = true; w.__vnSeed = seed;
      w.claude = { hot: { ready(fn) { boot = fn; }, data: {} } };
      w.addEventListener('error', (e) => errors.push('window error: ' + (e.error && e.error.stack || e.message)));
      w.addEventListener('unhandledrejection', (e) => errors.push('unhandled rejection: ' + (e.reason && e.reason.stack || e.reason)));
    },
  });
  const w = dom.window, d = w.document;
  if (strip) { delete w.VN.Race; delete w.VN.Toast; delete w.VN.Tables; }
  if (!boot) throw new Error('boot was not deferred to claude.hot.ready');
  boot();
  const modules = { race: !!w.VN.Race, toast: !!w.VN.Toast, tables: !!w.VN.Tables };

  const app = () => d.querySelector('.vn-app');
  const S = () => w.VN.UI.getState();
  const buttons = () => [...d.querySelectorAll('button')].filter((b) => !b.disabled);
  const txt = (b) => b.textContent.replace(/\s+/g, ' ').trim();
  const find = (m) => buttons().find((b) => (m instanceof RegExp ? m.test(txt(b)) : txt(b).startsWith(m)));
  const click = (b) => { b.click(); return true; };
  const tryClick = (...ms) => { for (const m of ms) { const b = find(m); if (b) return click(b); } return false; };
  const fail = (msg) => { throw new Error(`[${label}] ${msg}`); };
  const multi = seats.filter((s) => s === 'human').length >= 2;
  const stats = { curtains: 0, turns: 0, pacts: 0, offers: 0, tables: 0, calls: 0, races: 0, events: 0, breaks: 0, nudges: 0, bots: 0 };
  const turnState = {};

  function checkSecrets(where) {
    const body = app().textContent;
    for (const r of REASONS_SNIPPETS) if (body.includes(r)) fail(`secret Reason visible on ${where}`);
    if (/Your role|Rat chips|Make a call|Sellout called/.test(body)) fail(`role info visible on ${where}`);
  }
  function checkHiddenTip() {
    const s = S();
    if (!s || s.phase !== 'turn') return;
    const lines = w.VN.UI._debug.publicLog();
    if (lines.some((l) => l.leg === s.leg && /phone rings/.test(l.text))) fail('a tip-off line leaked into the public log during the turns');
    const hud = d.querySelector('.vn-meter--alarm .vn-meter-val');
    if (hud && +hud.textContent !== w.VN.UI._debug.shownAlarm()) fail('HUD Alarm does not match the public Alarm');
  }

  // title and setup
  await sleep(0);
  if (!tryClick('Start a table')) fail('no Start a table');
  await sleep(0);
  if (seats.filter((s) => s === 'human').length === 1 && seats[0] === 'human' && seats.slice(1).every((s) => s === 'bot')) {
    if (!tryClick('Play solo against 3 bots')) fail('no solo shortcut');
  } else {
    const rows = [...d.querySelectorAll('.vn-seat')];
    seats.forEach((k, i) => { const want = { human: 'Human', bot: 'Bot', empty: 'Empty' }[k]; const b = [...rows[i].querySelectorAll('button')].find((x) => txt(x) === want); b.click(); });
    const fresh = [...d.querySelectorAll('.vn-seat')];
    const nameInput = fresh[0].querySelector('input');
    if (nameInput) { nameInput.value = 'Priya'; nameInput.dispatchEvent(new w.Event('input')); }
    if (!tryClick('Start the night')) fail('no Start the night');
  }

  let step = 0, lastScreen = '', stuck = 0, toastPressed = false;
  for (; step < maxSteps; step++) {
    await sleep(step % 20 === 0 ? 5 : 0);
    if (w.VN.UI.lastError) fail('UI error: ' + (w.VN.UI.lastError.stack || w.VN.UI.lastError));
    if (errors.length) fail(errors.join('\n'));
    const scr = app().getAttribute('data-screen');
    const s = S();
    if (scr !== lastScreen) { stuck = 0; lastScreen = scr; } else stuck++;
    if (stuck > 4000) fail(`stuck on screen ${scr}`);

    const curtainEl = d.querySelector('.vn-curtain');
    if (curtainEl) {
      if (multi) checkSecrets('curtain');
      checkHiddenTip();
      const b = [...curtainEl.querySelectorAll('button')][0];
      stats.curtains++;
      click(b); continue;
    }
    if (scr === 'dawn') {
      if (tryClick('Turn the next card')) continue;
      const text = app().textContent;
      if (!find('Play again')) continue;
      const named = /owns Marrowport|takes the night|The House wins/.test(text);
      if (!named) fail('dawn screen names no winner');
      const winner = (text.match(/([A-Z][a-z]+ [A-Z][a-z]+) (owns Marrowport|takes the night)/) || [])[0] || 'The House wins';
      return { label, modules, winner, legs: s.leg, ending: s.ending.why, steps: step, stats };
    }
    if (scr === 'toast') {
      if (tryClick('Start the toast')) continue;
      if (tryClick('Cut the deck')) continue;
      // real toast: a human drinks when the glass says Drink
      const word = d.querySelector('.toast-word');
      if (word && word.textContent === 'Drink' && !toastPressed) { toastPressed = true; d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'q', bubbles: true })); }
      await sleep(15); continue;
    }
    if (scr === 'toast-result') { if (tryClick('Continue')) continue; }
    if (scr === 'bot') { if (multi) checkSecrets('bot turn'); stats.bots++; await sleep(2); continue; }
    if (scr === 'race') { if (multi) checkSecrets('race'); if (tryClick('Continue')) { stats.races++; continue; } await sleep(10); continue; }
    if (scr === 'event') {
      if (multi) checkSecrets('event');
      if (tryClick('Continue')) { stats.events++; continue; }
      const nudgeKey = `nudge-${s && s.leg}`;
      if (!turnState[nudgeKey] && s && s.leg % 2 === 0) { turnState[nudgeKey] = 1; if (tryClick('+10') || tryClick('\u221210')) { stats.nudges++; continue; } }
      if (tryClick('Let it ride')) continue;
      continue;
    }
    if (scr === 'break') { if (multi) checkSecrets('break'); if (tryClick('Draw the Break card')) { stats.breaks++; continue; } if (tryClick('Continue')) continue; continue; }
    if (scr === 'pact-offer') {
      if (multi) checkSecrets('pact offer');
      stats.offers++;
      if (stats.offers % 3 === 0) { if (tryClick('Refuse')) continue; }
      if (tryClick('Shake on it') || tryClick('Refuse')) continue;
    }
    if (scr === 'pact') {
      if (!d.querySelector('.vn-tgt[aria-pressed="true"]')) { const t = [...d.querySelectorAll('.vn-tgt')].find((b) => !b.disabled); if (t) { click(t); continue; } }
      if (tryClick(/^Offer the pact to/)) { stats.pacts++; continue; }
      if (tryClick('Leave the table')) continue;
    }
    if (scr === 'table') {
      if (tryClick('Back to your turn')) continue;
      const tk = 'tbl-' + step;
      void tk;
      if (stats.tables % 2 === 1 && tryClick('Leave the table')) continue;
      if (tryClick('Stand', /^Bet 1 chip/, 'Deal the cards', 'Draw your card', 'Hold', /^Challenge /, /^Stake /, 'Bet red', 'Leave the table')) continue;
      await sleep(10); continue;
    }
    if (scr === 'turn') {
      const p = w.VN.Engine.currentPlayer(s);
      const key = `${s.leg}-${s.turn}-${p.id}`;
      const st = (turnState[key] = turnState[key] || { tried: false, route: false, pow: false });
      if (!st.tried) {
        st.tried = true; stats.turns++;
        const plan = (stats.turns + s.leg) % 5;
        const opt = (title) => [...d.querySelectorAll('.vn-option')].find((b) => !b.disabled && b.textContent.includes(title));
        const choice = plan === 0 ? opt('Back Room') : plan === 1 ? opt('Blackjack') : plan === 2 ? (opt('Make a call') || opt('High Table')) : plan === 3 ? opt('Desperation Wheel') : null;
        if (choice) { if (choice.textContent.includes('Make a call')) stats.calls++; else stats.tables++; click(choice); continue; }
      }
      if (!st.route) { st.route = true; if (tryClick((stats.turns % 3) ? 'Lit route' : 'Dark route')) continue; }
      if (!st.pow) {
        st.pow = true;
        const ram = d.querySelector('.vn-pow[data-key="pow-ram"]');
        if (ram && s.leg >= 3) { click(ram); await sleep(0); const tgt = d.querySelector('.vn-tgt'); if (tgt) click(tgt); continue; }
        const b = d.querySelector('.vn-pow[data-key="pow-boost"]') || d.querySelector('.vn-pow[data-key="pow-smoke"]');
        if (b) { click(b); continue; }
        const so = d.querySelector('.vn-pow--sellout');
        if (so) { click(so); continue; }
      }
      if (tryClick('Lock in')) continue;
      if (tryClick('Lit route')) continue;
      fail('turn panel with nothing to do');
    }
    if (scr === 'error') fail('error screen: ' + app().textContent);
  }
  fail(`did not reach dawn in ${maxSteps} steps (screen ${app().getAttribute('data-screen')}, phase ${S() && S().phase})`);
}

const runs = [
  ['2 humans + 2 bots', { seats: ['human', 'bot', 'human', 'bot'], seed: 101 }],
  ['4 humans', { seats: ['human', 'human', 'human', 'human'], seed: 202 }],
  ['solo vs 3 bots', { seats: ['human', 'bot', 'bot', 'bot'], seed: 303 }],
  ['3 seats, 2 humans', { seats: ['human', 'empty', 'bot', 'human'], seed: 404 }],
  ['fallbacks, 2 humans + 2 bots', { seats: ['bot', 'human', 'bot', 'human'], strip: true, seed: 505 }],
  ['fallbacks, 4 humans', { seats: ['human', 'human', 'human', 'human'], strip: true, seed: 606 }],
];
let failed = 0;
for (const [label, opts] of runs) {
  const t0 = Date.now();
  try {
    const r = await runMatch(label, opts);
    console.log(`ok  ${label}: ${r.winner} (${r.ending}, leg ${r.legs}) in ${((Date.now() - t0) / 1000).toFixed(1)}s, modules ${JSON.stringify(r.modules)}, ${JSON.stringify(r.stats)}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${label}: ${e.stack || e}`);
  }
}
// many quick seeds, solo and 2-human, to shake out rare branches (lockdown, sellout, power-down)
let extra = 0;
for (let i = 0; i < 16; i++) {
  const seats = i % 2 ? ['human', 'bot', 'bot', 'bot'] : ['bot', 'human', 'human', 'bot'];
  try { await runMatch('seed ' + (1000 + i), { seats, seed: 1000 + i * 37, strip: i % 4 === 3 }); extra++; } catch (e) { failed++; console.log(`FAIL seed ${1000 + i}: ${e.stack || e}`); }
}
console.log(`${extra} of 16 extra seeds reached dawn`);
if (failed) { console.log(`${failed} run(s) failed`); process.exit(1); }
console.log('all ui flow runs passed');
process.exit(0);
