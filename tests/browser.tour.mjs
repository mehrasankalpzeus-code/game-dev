// Real-browser tour of Vault Night: plays whole matches in headless Chrome, clicking like a player,
// and saves a screenshot of every distinct screen to /tmp/shots/<run>-NN-<name>.png.
// Fails on any page error, console error, UI error screen, race/result mismatch or leaked secret.
// Usage: node tests/browser.tour.mjs [run-name ...]   (runs: solo, phone, four)
// Needs @sparticuz/chromium in /tmp/jsd and playwright-core in /opt/node-tools.
import { createRequire } from 'module';
import { execSync } from 'child_process';
import { mkdirSync, readdirSync, unlinkSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '..');
const SHOTS = '/tmp/shots';
const chromium = (await import('/tmp/jsd/node_modules/@sparticuz/chromium/build/index.js')).default;
const { chromium: pw } = createRequire('/opt/node-tools/node_modules/')('playwright-core');

execSync('node build.mjs', { cwd: rootDir, stdio: 'ignore' });
mkdirSync(SHOTS, { recursive: true });
const URL = 'file://' + path.join(rootDir, 'index.html');
const REASONS = ['daughter\u2019s name is written', 'deed to their mother', 'chips will never cover', 'brother\u2019s file'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const RUNS = {
  solo: { viewport: { width: 1280, height: 800 }, seats: 'solo', seed: 7101 },
  phone: { viewport: { width: 390, height: 844 }, seats: ['human', 'bot', 'human', 'bot'], seed: 7202, mobile: true },
  four: { viewport: { width: 1280, height: 800 }, seats: ['human', 'human', 'human', 'human'], seed: 7303 },
};

async function tour(name, cfg, browser) {
  for (const f of readdirSync(SHOTS)) if (f.startsWith(name + '-')) unlinkSync(path.join(SHOTS, f));
  const ctx = await browser.newContext({ viewport: cfg.viewport, deviceScaleFactor: cfg.mobile ? 2 : 1, hasTouch: !!cfg.mobile, isMobile: !!cfg.mobile });
  const page = await ctx.newPage();
  const errors = [], warnings = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  await page.addInitScript((seed) => { window.__vnSeed = seed; }, cfg.seed);
  await page.goto(URL);
  await page.waitForFunction(() => document.fonts && document.fonts.status === 'loaded', null, { timeout: 8000 }).catch(() => warnings.push('fonts did not finish loading'));

  let n = 0;
  const count = {};
  const shots = [];
  const multi = Array.isArray(cfg.seats) && cfg.seats.filter((s) => s === 'human').length >= 2;
  const fail = (msg) => { throw new Error(`[${name}] ${msg}`); };

  async function layoutCheck(label) {
    const issues = await page.evaluate(() => {
      const out = [];
      const W = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > W + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${W})`);
      const seen = new Set();
      document.querySelectorAll('.vn-app *').forEach((e) => {
        const cs = getComputedStyle(e);
        if (cs.display === 'none' || cs.visibility === 'hidden' || e.closest('svg') && e.tagName !== 'svg') return;
        if (/(^|\s|-)sr(\s|$)/.test(String(e.className)) || e.closest('[class*="-sr"]')) return; // screen-reader-only text
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height) return;
        if (r.right > W + 1.5 || r.left < -1.5) {
          let clipped = false;
          for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
            const s = getComputedStyle(a);
            if (/(hidden|auto|scroll|clip)/.test(s.overflowX)) { const ar = a.getBoundingClientRect(); if (ar.right <= W + 1.5 && ar.left >= -1.5) { clipped = true; break; } }
          }
          const key = (e.className && e.className.baseVal != null ? e.className.baseVal : e.className) || e.tagName;
          if (!clipped && !seen.has(key)) { seen.add(key); out.push(`${key} spills out of the viewport (${Math.round(r.left)}..${Math.round(r.right)})`); }
        }
        // text that overflows its own box
        if (e.children.length === 0 && e.textContent.trim() && /(hidden|clip)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1 && cs.textOverflow !== 'ellipsis') {
          const key = 'clip:' + e.className;
          if (!seen.has(key)) { seen.add(key); out.push(`${e.className} text is clipped: "${e.textContent.trim().slice(0, 40)}"`); }
        }
      });
      return out;
    });
    issues.forEach((i) => warnings.push(`${label}: ${i}`));
  }
  async function shot(label, opts = {}) {
    const lim = opts.limit || 1;
    count[label] = (count[label] || 0) + 1;
    if (count[label] > lim) return;
    if (opts.settle !== 0) await sleep(opts.settle || 350);
    const file = `${SHOTS}/${name}-${String(++n).padStart(2, '0')}-${label}${lim > 1 ? '-' + count[label] : ''}.png`;
    await page.screenshot({ path: file, fullPage: !!opts.full });
    shots.push(file);
    await layoutCheck(path.basename(file));
  }
  async function click(sel, opts = {}) {
    const loc = typeof sel === 'string' ? page.locator(sel) : sel;
    await loc.first().click({ timeout: opts.timeout || 4000 });
  }
  const btnText = (re) => page.locator('button:not([disabled])', { hasText: re });
  async function has(re) { return (await btnText(re).count()) > 0; }
  async function tryClick(...res) { for (const re of res) { if (await has(re)) { await click(btnText(re)); return true; } } return false; }

  async function info() {
    return page.evaluate(() => {
      const app = document.querySelector('.vn-app');
      const S = window.VN && window.VN.UI && window.VN.UI.getState();
      const E = window.VN.Engine;
      const cur = S && S.phase === 'turn' ? E.currentPlayer(S) : null;
      return {
        screen: app && app.getAttribute('data-screen'), phase: S && S.phase, leg: S && S.leg, turn: S && S.turn,
        cur: cur && { id: cur.id, human: cur.human, role: cur.role, tableUsed: cur.tableUsed, powerups: cur.powerups.slice(), seat: cur.seat },
        curtain: !!document.querySelector('.vn-curtain'), overlay: !!document.querySelector('.vn-overlay'),
        uiErr: window.VN.UI.lastError ? String(window.VN.UI.lastError.stack || window.VN.UI.lastError) : null,
        text: app ? app.innerText : '',
      };
    });
  }
  function checkSecrets(text, where) {
    if (!multi) return;
    for (const r of REASONS) if (text.includes(r)) fail(`secret Reason visible on ${where}`);
    if (/Your role|Rat chips|Make a call|Sellout called/.test(text)) fail(`role info visible on ${where}`);
  }

  // ---------- title ----------
  await shot('title', { settle: 900 });
  await click(btnText(/^How to play$/));
  await shot('rules');
  await page.keyboard.press('Escape');
  await click(btnText(/^Start a table$/));
  await shot('setup');
  if (cfg.seats === 'solo') {
    await click(btnText(/^Play solo against 3 bots$/));
  } else {
    const rows = page.locator('.vn-seat');
    for (let i = 0; i < cfg.seats.length; i++) {
      const want = { human: 'Human', bot: 'Bot', empty: 'Empty' }[cfg.seats[i]];
      await click(page.locator('.vn-seat').nth(i).locator('button', { hasText: new RegExp('^' + want + '$') }));
    }
    const inputs = rows.locator('input');
    if (await inputs.count()) await inputs.first().fill('Priya');
    await shot('setup-seated');
    await click(btnText(/^Start the night$/));
  }

  // ---------- the match ----------
  const plans = ['blackjack', 'high', 'wheel', 'pact', 'call'];
  let planIx = 0, toastDone = false, lastKey = '', stuck = 0, nudged = {};
  const turnSeen = {};
  const stats = { turns: 0, tables: {}, pacts: 0, offers: 0, rams: 0, races: 0, events: 0, nudges: 0, breaks: 0, curtains: 0 };
  const t0 = Date.now();
  for (let step = 0; step < 4000; step++) {
    if (Date.now() - t0 > 12 * 60 * 1000) fail('took longer than 12 minutes');
    if (errors.length) fail(errors.join('\n'));
    const s = await info();
    if (s.uiErr) fail('UI error: ' + s.uiErr);
    if (s.screen === 'error') fail('error screen: ' + s.text);
    const key = `${s.screen}|${s.phase}|${s.leg}|${s.turn}|${s.curtain}`;
    if (key === lastKey) { if (++stuck > 300) fail('stuck on ' + key); } else { stuck = 0; lastKey = key; }

    if (s.curtain) {
      if (multi) checkSecrets(s.text, 'curtain');
      stats.curtains++;
      await shot('curtain', { limit: 2 });
      await click('.vn-curtain button');
      await sleep(120);
      continue;
    }
    if (s.screen === 'toast') {
      if (await has(/^Start the toast$/)) { await shot('toast-rules'); await click(btnText(/^Start the toast$/)); continue; }
      const word = await page.locator('.toast-word').textContent().catch(() => '');
      if (word === 'Drink' && !toastDone) {
        toastDone = true;
        if (cfg.mobile) await page.locator('.toast-zone.toast-z0, button.toast-zone').first().tap().catch(() => page.locator('button.toast-zone').first().click());
        else await page.keyboard.press('q');
        await shot('toast-drink', { settle: 120 });
        continue;
      }
      if (!toastDone) await shot('toast-wait', { settle: 0 });
      await sleep(40); continue;
    }
    if (s.screen === 'toast-result') { await shot('toast-result'); await click(btnText(/^Continue$/)); continue; }
    if (s.screen === 'bot') { if (multi) checkSecrets(s.text, 'bot turn'); await shot('bot-turn', { limit: 2, settle: 900 }); await sleep(300); continue; }

    if (s.screen === 'turn') {
      const tk = `${s.leg}-${s.turn}`;
      const st = (turnSeen[tk] = turnSeen[tk] || { table: false, route: false, pow: false });
      if (!st.table) {
        st.table = true; stats.turns++;
        await shot(s.cur.role === 'inside' ? 'turn-inside' : 'turn', { limit: 2, full: false });
        if (s.cur.role === 'inside') await shot('turn-inside-full', { full: true });
        // pick the next table in the plan that is open; every fourth turn skips the table to keep it brisk
        if (!s.cur.tableUsed && stats.turns % 4 !== 0) {
          for (let k = 0; k < plans.length; k++) {
            const which = plans[(planIx + k) % plans.length];
            const opt = page.locator(`.vn-option[data-key="opt-${which}"]:not([disabled])`);
            if (await opt.count()) {
              // the panel re-renders after each pick, so a stale option is retried on the next pass instead of failing
              try { await click(opt); } catch (e) { break; }
              planIx = (planIx + k + 1) % plans.length; stats.tables[which] = (stats.tables[which] || 0) + 1; break;
            }
          }
          continue;
        }
      }
      if (!st.route) { st.route = true; await click(page.locator(`.vn-route--${stats.turns % 3 ? 'lit' : 'dark'}`)); continue; }
      if (!st.pow) {
        st.pow = true;
        const ram = page.locator('.vn-pow[data-key="pow-ram"]');
        if (await ram.count() && s.leg >= 2) {
          await click(ram);
          await shot('turn-ram-pick');
          await click(page.locator('.vn-tgt').first());
          stats.rams++;
          await shot('turn-ram-set');
          continue;
        }
        const pick = page.locator('.vn-pow[data-key="pow-boost"], .vn-pow[data-key="pow-smoke"]');
        if (await pick.count()) { await click(pick); continue; }
        const so = page.locator('.vn-pow--sellout');
        if (await so.count()) { await click(so); await shot('turn-sellout'); continue; }
      }
      await shot('turn-ready', { limit: 1 });
      if (await tryClick(/^Lock in$/)) { await sleep(150); continue; }
      fail('turn panel with nothing to press');
    }

    if (s.screen === 'table') {
      const kind = await page.locator('.tb-root').getAttribute('class').catch(() => '');
      const tb = /\btb-bj\b/.test(kind) ? 'bj' : /\btb-ht\b/.test(kind) ? 'high' : /\btb-wh\b/.test(kind) ? 'wheel' : 'table';
      if (await has(/^Back to your turn/)) { await shot(`${tb}-result`, { settle: 500 }); await click(btnText(/^Back to your turn/)); continue; }
      if (tb === 'bj') {
        if (await has(/^Deal the cards/)) {
          const two = page.locator('.tb-chipbtn[data-act="bet-2"]:not([disabled])');
          if (await two.count()) await click(two);
          await shot('bj-bet');
          await click(btnText(/^Deal the cards/)); continue;
        }
        if (await has(/^Hit/)) {
          const total = await page.locator('.tb-seat-you .tb-total').textContent().catch(() => '20');
          const t = Math.max(...(total.match(/\d+/g) || ['20']).map(Number));
          await shot('bj-hand');
          await click(btnText(t <= 13 ? /^Hit/ : /^Stand/)); continue;
        }
      }
      if (tb === 'high') {
        if (await has(/^Draw your card/)) {
          const rival = page.locator('.tb-opt-rival:not([disabled])');
          if (await rival.count() && (await page.locator('.tb-opt-rival[aria-pressed="true"]').count()) === 0) { await click(rival); continue; }
          await shot('high-setup');
          await click(btnText(/^Draw your card/)); continue;
        }
        if (await has(/^Hold/)) { await shot('high-card'); await click(btnText(/^Hold/)); continue; }
      }
      if (tb === 'wheel') {
        if (await page.locator('button[data-act="spin"]').count()) {
          if (await has(/^Spin the Wheel/)) { await shot('wheel-setup'); await click(btnText(/^Spin the Wheel/)); await shot('wheel-spin', { settle: 1300 }); continue; }
          const stake = page.locator('.tb-wh .tb-opt:not(.tb-color):not([disabled])');
          if ((await page.locator('.tb-wh .tb-opt:not(.tb-color)[aria-pressed="true"]').count()) === 0 && await stake.count()) { await click(stake.last()); continue; }
          const colors = page.locator('.tb-color-red:not([disabled]), .tb-color-black:not([disabled])');
          if (await colors.count()) { await click(colors.first()); continue; }
          await sleep(150); continue; // the ball is still rolling
        }
      }
      if (await has(/^Leave the table/) && !(await page.locator('.tb-locked').count())) { await click(btnText(/^Leave the table/)); continue; }
      await sleep(120); continue;
    }

    if (s.screen === 'pact') {
      if ((await page.locator('.vn-tgt[aria-pressed="true"]').count()) === 0) {
        // prefer a human partner so the private offer screen gets exercised
        const humanTgt = page.locator('.vn-tgt:not([disabled])', { hasText: 'Decides in private' });
        await click((await humanTgt.count()) ? humanTgt : page.locator('.vn-tgt:not([disabled])'));
        continue;
      }
      await shot('pact');
      if (await tryClick(/^Offer the pact to/)) { stats.pacts++; continue; }
      await tryClick(/^Leave the table/); continue;
    }
    if (s.screen === 'pact-offer') {
      if (multi) checkSecrets(s.text, 'pact offer');
      stats.offers++;
      await shot('pact-offer');
      if (await tryClick(/^Shake on it/, /^Refuse/)) continue;
    }

    if (s.screen === 'race') {
      if (multi) checkSecrets(s.text, 'race');
      const phase = await page.locator('.race-root').first().getAttribute('data-phase').catch(() => null);
      if (phase === 'running' && (count['race-mid'] || 0) < 2) { await sleep(900); await shot('race-mid', { limit: 2, settle: 0 }); continue; }
      if (await has(/^Continue$/)) {
        // the drawn finish order must match the engine's result
        const order = await page.locator('[data-finish-order]').first().getAttribute('data-finish-order').catch(() => null);
        const want = await page.evaluate(() => window.VN.UI.getState().lastRace.rows.map((r) => r.id).join(','));
        if (order && order !== want) fail(`race finish order ${order} does not match engine ${want}`);
        const listed = await page.locator('.race-row .race-row-name').allTextContents().catch(() => []);
        const names = await page.evaluate(() => { const S = window.VN.UI.getState(); return S.lastRace.rows.map((r) => window.VN.Engine.FAMILIES[r.id].name); });
        if (listed.length && listed.some((t, i) => !t.startsWith(names[i]))) fail(`results strip ${listed} does not match ${names}`);
        stats.races++;
        await shot('race-results', { limit: 2, settle: 600 });
        if (s.leg === 1) await shot('race-results-full', { full: true });
        await click(btnText(/^Continue$/)); continue;
      }
      await sleep(150); continue;
    }

    if (s.screen === 'event') {
      if (multi) checkSecrets(s.text, 'event');
      if (await has(/^Continue$/)) { stats.events++; await shot('event-outcome', { limit: 2 }); await click(btnText(/^Continue$/)); continue; }
      if (await has(/^Let it ride$/)) {
        await shot('event', { limit: 2 });
        if (!nudged[s.leg] && s.leg % 2 === 1) {
          nudged[s.leg] = true;
          if (await tryClick(/^\+10$/, /^\u221210$/)) { stats.nudges++; await shot('event-nudged'); continue; }
        }
        await click(btnText(/^Let it ride$/)); continue;
      }
      await sleep(150); continue;
    }

    if (s.screen === 'break') {
      if (multi) checkSecrets(s.text, 'break');
      if (await has(/^Draw the Break card$/)) { await shot('break'); await click(btnText(/^Draw the Break card$/)); continue; }
      if (await has(/^Continue$/)) { stats.breaks++; await shot('break-card', { settle: 900 }); await click(btnText(/^Continue$/)); continue; }
      await sleep(150); continue;
    }

    if (s.screen === 'dawn') {
      if (await has(/^Turn the next card$/)) { await shot('dawn', { limit: 6, settle: 900 }); await click(btnText(/^Turn the next card$/)); continue; }
      if (await has(/^Play again$/)) {
        await shot('dawn-end', { settle: 900 });
        await shot('dawn-full', { full: true });
        const text = s.text;
        if (!/owns Marrowport|takes the night|The House wins/.test(text)) fail('dawn names no winner');
        // the log drawer and How to play from the HUD
        await click(btnText(/^Log$/));
        await shot('log');
        await page.keyboard.press('Escape');
        const fin = await page.evaluate(() => { const S = window.VN.UI.getState(); return { why: S.ending.why, winner: S.ending.winner, leg: S.leg }; });
        await ctx.close();
        return { name, ...fin, stats, shots: shots.length, warnings, secs: Math.round((Date.now() - t0) / 1000) };
      }
      await sleep(150); continue;
    }
    await sleep(100);
  }
  fail('never reached dawn');
}

const want = process.argv.slice(2);
const browser = await pw.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
let failed = 0;
for (const [name, cfg] of Object.entries(RUNS)) {
  if (want.length && !want.includes(name)) continue;
  try {
    const r = await tour(name, cfg, browser);
    console.log(`ok  ${name}: ${r.why}, winner ${r.winner || 'House'}, leg ${r.leg}, ${r.shots} shots, ${r.secs}s, ${JSON.stringify(r.stats)}`);
    const uniq = [...new Set(r.warnings)];
    if (uniq.length) console.log('    layout notes:\n    ' + uniq.slice(0, 40).join('\n    '));
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.stack || e}`);
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
