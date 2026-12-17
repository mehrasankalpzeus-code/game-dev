// Vault Night: the race (VN.Race) and the opening toast (VN.Toast).
// Pure DOM + SVG, no images. Positions are computed in JS from parametric curves,
// so nothing depends on getPointAtLength (missing in jsdom).
(function (root) {
  const VN = (root.VN = root.VN || {});
  const NS = 'http://www.w3.org/2000/svg';
  const W = 400, H = 300, CX = 200, CY = 150;
  const LANE_CFG = {
    lit: { a: 168, b: 112, n: 2.7, bump: 20 },
    dark: { a: 118, b: 66, n: 2.7, bump: 10 },
  };
  const SUIT_COLOR = { '\u2665': 'var(--velvet)', '\u2666': 'var(--rust)', '\u2660': 'var(--choir)', '\u2663': 'var(--lantern)' };
  const POWER_NAME = { boost: 'Boost', ram: 'Ram', smoke: 'Smoke' };
  let uid = 0;

  // ---------- small helpers ----------
  function now() { const p = root.performance; return p && typeof p.now === 'function' ? p.now() : Date.now(); }
  function later(fn, ms) { return root.setTimeout(fn, ms); }
  function cancelLater(id) { if (id != null) root.clearTimeout(id); }
  function raf(cb) {
    if (typeof root.requestAnimationFrame === 'function') return { r: root.requestAnimationFrame(cb) };
    return { t: root.setTimeout(() => cb(now()), 16) };
  }
  function caf(h) {
    if (!h) return;
    if (h.r != null && typeof root.cancelAnimationFrame === 'function') root.cancelAnimationFrame(h.r);
    if (h.t != null) root.clearTimeout(h.t);
  }
  function wantsReduced(opts) {
    if (opts && typeof opts.reducedMotion === 'boolean') return opts.reducedMotion;
    try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function sound(opts, name, o) {
    try {
      const s = (opts && opts.sfx) || VN.Sfx;
      if (s && typeof s.play === 'function') s.play(name, o);
    } catch (e) { /* audio must never break play */ }
  }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(e0, e1, x) { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
  function safeColor(c, suit) {
    if (typeof c === 'string' && /^[#a-zA-Z0-9(),.%\s-]+$/.test(c)) return c;
    return SUIT_COLOR[suit] || 'var(--brass)';
  }
  function ordinal(n) { return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : n + 'th'; }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function seeded(seed) {
    let a = seed >>> 0;
    return function () { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function fmt(n) { return Math.round(n * 100) / 100; }

  function mk(doc) {
    return {
      svg(tag, attrs, parent) {
        const e = doc.createElementNS(NS, tag);
        if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
        if (parent) parent.appendChild(e);
        return e;
      },
      el(tag, cls, parent, text) {
        const e = doc.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        if (parent) parent.appendChild(e);
        return e;
      },
    };
  }

  // ---------- lane geometry: a superellipse street loop with a chicane on the far straight ----------
  function makeLane(cfg) {
    const N = 360, pts = [], len = [0];
    const e = 2 / cfg.n;
    for (let k = 0; k <= N; k++) {
      const t = Math.PI / 2 + (2 * Math.PI * k) / N; // start at the bottom centre (the arch), run clockwise on screen
      const c = Math.cos(t), s = Math.sin(t);
      const x = CX + cfg.a * Math.sign(c) * Math.pow(Math.abs(c), e);
      let y = CY + cfg.b * Math.sign(s) * Math.pow(Math.abs(s), e);
      if (s < 0) y += cfg.bump * Math.exp(-Math.pow((x - CX) / 48, 2)) * s * s;
      pts.push([x, y]);
      if (k > 0) len.push(len[k - 1] + Math.hypot(x - pts[k - 1][0], y - pts[k - 1][1]));
    }
    const total = len[N];
    function at(u, lat) {
      u = ((u % 1) + 1) % 1;
      const L = u * total;
      let lo = 0, hi = N;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (len[mid] <= L) lo = mid; else hi = mid; }
      const seg = len[hi] - len[lo] || 1;
      const f = (L - len[lo]) / seg;
      const p0 = pts[lo], p1 = pts[hi];
      let tx = p1[0] - p0[0], ty = p1[1] - p0[1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const nx = -ty, ny = tx; // positive lateral points into the infield
      const l = lat || 0;
      return { x: p0[0] + (p1[0] - p0[0]) * f + nx * l, y: p0[1] + (p1[1] - p0[1]) * f + ny * l, tx, ty };
    }
    const d = 'M' + pts.map((p) => fmt(p[0]) + ' ' + fmt(p[1])).join(' L') + ' Z';
    return { at, d, total };
  }

  // ---------- the race ----------
  function playRace(host, opts) {
    opts = opts || {};
    const doc = host.ownerDocument || root.document;
    const { svg, el } = mk(doc);
    const id = 'race' + ++uid;
    const reduced = wantsReduced(opts);
    const leg = opts.leg || 1, legs = opts.legs || 5;
    const lanes = { lit: makeLane(LANE_CFG.lit), dark: makeLane(LANE_CFG.dark) };

    const racers = (opts.racers || []).map((r, i) => ({
      id: r.id != null ? r.id : 'r' + i,
      name: r.name || 'Family ' + (i + 1),
      suit: r.suit || '\u2663',
      color: safeColor(r.color, r.suit),
      route: r.route === 'lit' ? 'lit' : 'dark',
      speed: typeof r.speed === 'number' ? r.speed : 0,
      place: typeof r.place === 'number' ? r.place : i + 1,
      power: r.power || null,
      target: r.target || null,
      parts: Array.isArray(r.parts) ? r.parts : [],
      got: Array.isArray(r.got) ? r.got : [],
      seat: i,
    }));
    const byPlace = racers.slice().sort((a, b) => a.place - b.place || a.seat - b.seat);
    byPlace.forEach((r, i) => { r.rank = i + 1; }); // strict order even if places tie in bad input
    const byId = {}; racers.forEach((r) => { byId[r.id] = r; });
    const n = racers.length;

    // ----- build DOM -----
    host.textContent = '';
    const rootEl = el('div', 'race-root' + (reduced ? ' race-reduced' : ''), host);
    rootEl.setAttribute('data-phase', 'countdown');
    const stage = el('div', 'race-stage', rootEl);
    const s = svg('svg', { class: 'race-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', preserveAspectRatio: 'xMidYMid meet' }, stage);
    s.setAttribute('aria-label', `Leg ${leg} of ${legs}: the street race around the Gilded Hollow.`);
    const defs = svg('defs', null, s);
    const glow = svg('filter', { id: id + '-glow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    svg('feGaussianBlur', { stdDeviation: '3' }, glow);
    const soft = svg('filter', { id: id + '-soft', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    svg('feGaussianBlur', { stdDeviation: '1.4' }, soft);
    const pool = svg('radialGradient', { id: id + '-pool' }, defs);
    svg('stop', { offset: '0', class: 'race-stop-brass', 'stop-opacity': '0.5' }, pool);
    svg('stop', { offset: '0.55', class: 'race-stop-brass', 'stop-opacity': '0.14' }, pool);
    svg('stop', { offset: '1', class: 'race-stop-brass', 'stop-opacity': '0' }, pool);
    const puffG = svg('radialGradient', { id: id + '-puff' }, defs);
    svg('stop', { offset: '0', class: 'race-stop-smoke', 'stop-opacity': '0.75' }, puffG);
    svg('stop', { offset: '1', class: 'race-stop-smoke', 'stop-opacity': '0' }, puffG);
    const sky = svg('radialGradient', { id: id + '-sky', cx: '0.5', cy: '0.5', r: '0.7' }, defs);
    svg('stop', { offset: '0', class: 'race-stop-felt' }, sky);
    svg('stop', { offset: '1', class: 'race-stop-ink' }, sky);
    const chk = svg('pattern', { id: id + '-chk', width: '8', height: '8', patternUnits: 'userSpaceOnUse' }, defs);
    svg('rect', { width: '8', height: '8', class: 'race-chk-dark' }, chk);
    svg('rect', { width: '4', height: '4', class: 'race-chk-light' }, chk);
    svg('rect', { x: '4', y: '4', width: '4', height: '4', class: 'race-chk-light' }, chk);

    svg('rect', { width: W, height: H, fill: `url(#${id}-sky)` }, s);

    // city blocks: corners, flanks and the Gilded Hollow in the infield
    const city = svg('g', { class: 'race-city' }, s);
    const wrand = seeded(hashStr('marrowport'));
    function block(x, y, w, h, label) {
      svg('rect', { x, y, width: w, height: h, rx: 2.5, class: label ? 'race-hollow' : 'race-block' }, city);
      const cols = Math.max(1, Math.floor((w - 4) / 6)), rows = Math.max(1, Math.floor((h - 4) / 6));
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        if (label && j > 0 && j < rows - 1 && i > 0 && i < cols - 1) continue;
        const on = wrand() < 0.22;
        svg('rect', { x: fmt(x + 3 + i * ((w - 6) / cols) + 0.6), y: fmt(y + 3 + j * ((h - 6) / rows) + 0.6), width: 2.2, height: 2.2,
          class: on ? 'race-window race-window-on' : 'race-window' }, city);
      }
      if (label) {
        const t = svg('text', { x: x + w / 2, y: y + h / 2 + 4, 'text-anchor': 'middle', class: 'race-hollow-name' }, city);
        t.textContent = label;
      }
    }
    block(2, 2, 34, 24); block(364, 2, 34, 24); block(2, 274, 30, 24); block(368, 274, 30, 24);
    block(112, 120, 24, 60); block(264, 120, 24, 60);
    block(146, 124, 108, 52, 'Gilded Hollow');

    // streetlights along the outside of the Lit lane, with wet reflections
    const lamps = svg('g', { class: 'race-lamps' }, s);
    for (let j = 0; j < 14; j++) {
      const u = (j + 0.5) / 14;
      const p = lanes.lit.at(u, -24), q = lanes.lit.at(u, -4);
      svg('circle', { cx: fmt(p.x), cy: fmt(p.y), r: 26, fill: `url(#${id}-pool)` }, lamps);
      svg('ellipse', { cx: fmt(q.x), cy: fmt(q.y + 4), rx: 2.2, ry: 9, class: 'race-reflect' }, lamps);
      svg('circle', { cx: fmt(p.x), cy: fmt(p.y), r: 1.8, class: 'race-lamp' }, lamps);
    }

    // roads
    const roads = svg('g', { class: 'race-roads' }, s);
    const darkD = lanes.dark.d, litD = lanes.lit.d;
    svg('path', { d: darkD, class: 'race-road race-dark-edge' }, roads);
    svg('path', { d: darkD, class: 'race-road race-dark-road' }, roads);
    svg('path', { d: darkD, class: 'race-road race-dark-dash' }, roads);
    svg('path', { d: litD, class: 'race-road race-lit-halo', filter: `url(#${id}-glow)` }, roads);
    svg('path', { d: litD, class: 'race-road race-lit-edge' }, roads);
    svg('path', { d: litD, class: 'race-road race-lit-road' }, roads);
    svg('path', { d: litD, class: 'race-road race-sheen' }, roads);
    svg('path', { d: litD, class: 'race-road race-lit-dash' }, roads);

    // finish arch: a checkered gantry across both lanes, with posts and lamps
    const archTop = lanes.dark.at(0, 15).y, archBot = lanes.lit.at(0, -16).y;
    const arch = svg('g', { class: 'race-arch' }, s);
    svg('rect', { x: CX - 7, y: fmt(archTop - 3), width: 14, height: fmt(archBot - archTop + 6), rx: 3, class: 'race-arch-glow', filter: `url(#${id}-glow)` }, arch);
    svg('rect', { x: CX - 4, y: fmt(archTop), width: 8, height: fmt(archBot - archTop), fill: `url(#${id}-chk)` }, arch);
    svg('rect', { x: CX - 4, y: fmt(archTop), width: 8, height: fmt(archBot - archTop), class: 'race-arch-rail' }, arch);
    svg('circle', { cx: CX, cy: fmt(archTop - 3), r: 4, class: 'race-arch-post' }, arch);
    svg('circle', { cx: CX, cy: fmt(archBot + 3), r: 4, class: 'race-arch-post' }, arch);
    const fin = svg('text', { x: CX, y: H - 5, 'text-anchor': 'middle', class: 'race-arch-label' }, s);
    fin.textContent = 'Finish';

    // Everything that moves lives in a second SVG laid over the scene, so the blurred, static street is
    // painted once and never re-rasterised while the tokens run (software renderers drop to a crawl otherwise).
    const s2 = svg('svg', { class: 'race-svg race-svg-top', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true', preserveAspectRatio: 'xMidYMid meet' }, stage);
    const defs2 = svg('defs', null, s2);
    const archFlash = svg('rect', { x: CX - 12, y: fmt(archTop - 6), width: 24, height: fmt(archBot - archTop + 12), rx: 6, class: 'race-arch-flash', opacity: 0 }, s2);
    // effect + token layers
    const fxLayer = svg('g', { class: 'race-fx' }, s2);
    const tokLayer = svg('g', { class: 'race-tokens' }, s2);
    const topLayer = svg('g', { class: 'race-callouts' }, s2);
    const camFlash = svg('rect', { width: W, height: H, class: 'race-camflash', opacity: 0 }, s2);

    // lateral slots so families on the same lane sit side by side
    const laneCount = { lit: 0, dark: 0 }, laneIdx = {};
    racers.forEach((r) => { laneIdx[r.id] = laneCount[r.route]++; });
    racers.forEach((r) => { const c = laneCount[r.route]; r.lat = (laneIdx[r.id] - (c - 1) / 2) * 7; r.grid = -0.014 * laneIdx[r.id]; });

    racers.forEach((r) => {
      const style = `--race-c:${r.color}`;
      r.trail = svg('g', { class: 'race-trail', style, opacity: 0 }, fxLayer);
      r.streaks = [svg('polyline', { class: 'race-streak race-streak-wide', points: '' }, r.trail),
        svg('polyline', { class: 'race-streak race-streak-mid', points: '' }, r.trail),
        svg('polyline', { class: 'race-streak race-streak-core', points: '' }, r.trail)];
      r.g = svg('g', { class: 'race-token race-token-' + r.route + (r.power === 'smoke' ? ' race-token-smoked' : ''), style, 'data-id': String(r.id) }, tokLayer);
      // a soft halo drawn with a gradient, not a blur filter, so moving it each frame stays cheap
      const halo = svg('radialGradient', { id: `${id}-halo-${r.seat}` }, defs2);
      svg('stop', { offset: '0', 'stop-color': r.power === 'smoke' ? 'var(--smoke)' : r.color, 'stop-opacity': '0.75' }, halo);
      svg('stop', { offset: '0.55', 'stop-color': r.power === 'smoke' ? 'var(--smoke)' : r.color, 'stop-opacity': '0.28' }, halo);
      svg('stop', { offset: '1', 'stop-color': r.power === 'smoke' ? 'var(--smoke)' : r.color, 'stop-opacity': '0' }, halo);
      svg('circle', { r: 20, class: 'race-token-glow', fill: `url(#${id}-halo-${r.seat})` }, r.g);
      svg('circle', { r: 9.5, class: 'race-token-body' }, r.g);
      const t = svg('text', { y: 0.6, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'race-token-suit' }, r.g);
      t.textContent = r.suit;
      r.hist = [];
      r.lastP = 0;
      r.done = false;
    });

    // HUD overlays
    const legBadge = el('div', 'race-leg', stage, `Leg ${leg} of ${legs}`);
    legBadge.setAttribute('aria-hidden', 'true');
    const ticker = el('ol', 'race-ticker', stage);
    ticker.setAttribute('aria-label', 'Running order');
    racers.forEach((r) => {
      r.tick = el('li', 'race-tick', ticker);
      r.tick.setAttribute('style', `--race-c:${r.color}`);
      el('span', 'race-tick-suit', r.tick, r.suit).setAttribute('aria-hidden', 'true');
      r.tickPlace = el('span', 'race-tick-place', r.tick, '');
      el('span', 'race-sr', r.tick, r.name);
    });
    const live = el('p', 'race-sr', rootEl);
    live.setAttribute('aria-live', 'polite');
    const legend = el('div', 'race-legend', rootEl);
    el('span', 'race-legend-lit', legend, 'Lit route: fast and loud');
    el('span', 'race-legend-dark', legend, 'Dark route: slower and quiet');

    // ----- motion plan -----
    const photo = n > 1 && Math.abs(byPlace[0].speed - byPlace[1].speed) <= 1;
    const gap = n > 1 ? Math.min(0.05, 0.16 / (n - 1)) : 0;
    let tAcc = 0.8;
    byPlace.forEach((r, i) => { if (i === 1) tAcc += photo ? 0.014 : gap; else if (i > 1) tAcc += gap; r.T = tAcc; });
    const lastT = byPlace.length ? byPlace[byPlace.length - 1].T : 0.8;
    // pace personalities: a seeded shuffle so the early leader is not always the winner
    const prand = seeded(hashStr(leg + ':' + racers.map((r) => r.id + r.speed).join('|')));
    const paces = [-0.55, 0.6, 0.35, -0.2, 0.15, -0.4];
    for (let i = paces.length - 1; i > 0; i--) { const j = Math.floor(prand() * (i + 1)); const tmp = paces[i]; paces[i] = paces[j]; paces[j] = tmp; }
    byPlace.forEach((r, i) => { r.a = paces[i % paces.length]; r.hits = []; r.lunges = []; });
    const rams = [];
    racers.filter((r) => r.power === 'ram' && r.target != null && byId[r.target] && r.target !== r.id).forEach((r, k) => {
      const tau = Math.min(0.62, 0.4 + 0.11 * k);
      const tgt = byId[r.target];
      rams.push({ by: r, tgt, tau, fired: false });
      tgt.hits.push(tau / tgt.T);
      r.lunges.push(tau / r.T);
    });
    function progress(r, sv) {
      let p = sv + (r.a * Math.sin(Math.PI * sv)) / Math.PI;
      if (r.power === 'boost') p += 0.14 * (smooth(0.38, 0.62, sv) - sv);
      for (let i = 0; i < r.hits.length; i++) p -= 0.1 * (smooth(r.hits[i], r.hits[i] + 0.12, sv) - sv);
      for (let i = 0; i < r.lunges.length; i++) p += 0.05 * (smooth(r.lunges[i] - 0.1, r.lunges[i], sv) - sv);
      return p;
    }
    const WARM = 0.12; // tokens leave the line from rest
    function warp(t) { return t < WARM ? (t * t) / (2 * WARM) : t - WARM / 2; }
    const DUR = 2300;

    // ----- effects -----
    let fx = [];
    function addFx(dur, update, done) { fx.push({ t0: now(), dur, update, done }); }
    function runFx(t, finishAll) {
      const keep = [];
      fx.forEach((f) => {
        const k = finishAll ? 1 : (t - f.t0) / f.dur;
        if (k >= 1) { try { f.update(1); if (f.done) f.done(); } catch (e) { /* ignore */ } }
        else { f.update(Math.max(0, k)); keep.push(f); }
      });
      fx = finishAll ? [] : keep;
    }
    function callout(x, y, text, cls) {
      const t = svg('text', { x: fmt(x), y: fmt(y - 16), 'text-anchor': 'middle', class: 'race-callout ' + (cls || '') }, topLayer);
      t.textContent = text;
      addFx(900, (k) => {
        t.setAttribute('y', fmt(y - 16 - 12 * k));
        t.setAttribute('opacity', fmt(k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85));
      }, () => t.remove());
    }
    function fireRam(rm) {
      rm.fired = true;
      const a = rm.by.pos, b = rm.tgt.pos;
      if (!a || !b) return;
      // a jagged bolt of light from rammer to target
      const pts = [];
      const dx = b.x - a.x, dy = b.y - a.y, dl = Math.hypot(dx, dy) || 1;
      for (let i = 0; i <= 5; i++) {
        const f = i / 5, off = i === 0 || i === 5 ? 0 : (i % 2 ? 4 : -4);
        pts.push(fmt(a.x + dx * f + (-dy / dl) * off) + ',' + fmt(a.y + dy * f + (dx / dl) * off));
      }
      const bolt = svg('polyline', { points: pts.join(' '), class: 'race-ram-bolt', style: `--race-c:${rm.by.color}` }, topLayer);
      const ring = svg('circle', { cx: fmt(b.x), cy: fmt(b.y), r: 8, class: 'race-impact' }, topLayer);
      const core = svg('circle', { cx: fmt(b.x), cy: fmt(b.y), r: 5, class: 'race-impact-core' }, topLayer);
      addFx(520, (k) => {
        bolt.setAttribute('opacity', fmt(1 - k));
        ring.setAttribute('r', fmt(8 + 24 * k));
        ring.setAttribute('opacity', fmt(1 - k));
        core.setAttribute('r', fmt(5 + 9 * k));
        core.setAttribute('opacity', fmt(Math.max(0, 1 - 1.8 * k)));
      }, () => { bolt.remove(); ring.remove(); core.remove(); });
      rm.tgt.shakeAt = now();
      callout(b.x, b.y, 'Ram', 'race-callout-ram');
      sound(opts, 'nudge', { pitch: -7 });
      sound(opts, 'chip');
    }
    function puff(r) {
      const p = r.pos;
      const c = svg('circle', { cx: fmt(p.x), cy: fmt(p.y), r: 4, fill: `url(#${id}-puff)`, class: 'race-puff' }, fxLayer);
      const drift = (r.hist.length % 2 ? 1 : -1) * 3;
      addFx(950, (k) => {
        c.setAttribute('r', fmt(4 + 13 * k));
        c.setAttribute('cx', fmt(p.x + drift * k));
        c.setAttribute('opacity', fmt(0.85 * (1 - k)));
      }, () => c.remove());
    }

    // ----- frame update -----
    const finishOrder = [];
    let tickOrder = '';
    function place(r, eff, t) {
      let u;
      if (eff < r.T) {
        const sv = clamp(eff / r.T, 0, 1);
        const p = Math.max(r.lastP, Math.min(progress(r, sv), 0.9999));
        r.lastP = p;
        u = p + r.grid * (1 - p);
      } else {
        // Past the line each racer rolls on a little, the winner furthest, so the finish reads as an order and not a pile.
        const coast = 0.02 + 0.018 * (n - r.rank);
        u = 1 + coast * (1 - Math.exp(-(eff - r.T) * 18));
      }
      r.u = u;
      const pos = lanes[r.route].at(u, r.lat);
      let jx = 0, jy = 0;
      if (r.shakeAt != null && t != null) {
        const k = (t - r.shakeAt) / 320;
        if (k < 1) { const amp = 2.6 * (1 - k); jx = Math.sin(k * 55) * amp; jy = Math.cos(k * 41) * amp; }
      }
      r.pos = { x: pos.x, y: pos.y };
      r.g.setAttribute('transform', `translate(${fmt(pos.x + jx)} ${fmt(pos.y + jy)})`);
      r.hist.push(fmt(pos.x) + ',' + fmt(pos.y));
      if (r.hist.length > 16) r.hist.shift();
      return eff < r.T ? clamp(eff / r.T, 0, 1) : 1;
    }
    function updateTicker() {
      const order = racers.slice().sort((a, b) => {
        if (a.done && b.done) return a.rank - b.rank;
        if (a.done) return -1; if (b.done) return 1;
        return b.u - a.u;
      });
      const key = order.map((r) => r.id + (r.done ? '*' : '')).join('|');
      if (key === tickOrder) return;
      tickOrder = key;
      order.forEach((r) => { ticker.appendChild(r.tick); r.tickPlace.textContent = r.done ? String(r.rank) : ''; });
      // leaders draw on top
      order.slice().reverse().forEach((r) => tokLayer.appendChild(r.g));
    }
    function cross(r) {
      r.done = true;
      finishOrder.push(r.id);
      r.tick.classList.add('race-tick-done');
      archFlash.setAttribute('style', `--race-c:${r.color}`);
      addFx(420, (k) => archFlash.setAttribute('opacity', fmt(0.9 * (1 - k))));
      if (r.rank === 1) {
        addFx(300, (k) => camFlash.setAttribute('opacity', fmt(0.55 * (1 - k))));
        // A plate over the Gilded Hollow, so the call never collides with the street names or the tokens.
        const banner = el('div', 'race-banner' + (photo ? ' race-banner-photo' : ''), stage);
        banner.setAttribute('aria-hidden', 'true');
        banner.setAttribute('style', `--race-c:${r.color}`);
        el('span', 'race-banner-k', banner, photo ? 'Too close to call' : 'First across the line');
        el('span', 'race-banner-t', banner, photo ? 'Photo finish' : r.name);
        sound(opts, 'race-end');
        stage.classList.add('race-finished');
      } else sound(opts, 'tick', { volume: 0.4 });
    }

    // ----- run -----
    let tau = 0, eff = 0, lastT0 = null, frameH = null, settled = false;
    const timers = [];
    let resolveFn;
    const done = new Promise((res) => { resolveFn = res; });

    racers.forEach((r) => place(r, 0, null));
    updateTicker();

    function showResults() {
      if (settled) return;
      settled = true;
      caf(frameH);
      timers.forEach(cancelLater);
      runFx(now(), true);
      racers.forEach((r) => { r.lastP = 1; if (!r.done) { r.done = true; finishOrder.push(r.id); } r.shakeAt = null; place(r, lastT + 1, null); r.trail.setAttribute('opacity', 0); });
      finishOrder.sort((a, b) => byId[a].rank - byId[b].rank);
      tickOrder = '';
      updateTicker();
      const cd = rootEl.querySelector('.race-count'); if (cd) cd.remove();
      if (skipBtn) skipBtn.remove();
      rootEl.setAttribute('data-phase', 'results');
      rootEl.setAttribute('data-finish-order', finishOrder.join(','));
      renderResults();
      const w = byPlace[0];
      live.textContent = w ? `Leg ${leg}: ${w.name} wins.` + (byPlace.length > 1 ? ' Then ' + byPlace.slice(1).map((r) => r.name).join(', ') + '.' : '') : '';
      resolveFn();
    }

    function renderResults() {
      const box = el('section', 'race-results', rootEl);
      el('h3', 'race-results-title', box, `Leg ${leg} results`);
      const ol = el('ol', 'race-results-list', box);
      byPlace.forEach((r, i) => {
        const li = el('li', 'race-row' + (i === 0 ? ' race-row-win' : ''), ol);
        li.setAttribute('style', `--race-c:${r.color};--race-i:${i}`);
        const pl = el('span', 'race-row-place', li, String(r.rank));
        pl.setAttribute('aria-label', ordinal(r.rank));
        const tok = el('span', 'race-row-token', li, r.suit);
        tok.setAttribute('aria-hidden', 'true');
        const main = el('div', 'race-row-main', li);
        const nm = el('div', 'race-row-name', main, r.name);
        el('span', 'race-tag race-tag-' + r.route, nm, r.route === 'lit' ? 'Lit' : 'Dark');
        if (r.power) {
          let label = POWER_NAME[r.power] || r.power;
          if (r.power === 'ram' && byId[r.target]) label = 'Ram on ' + byId[r.target].name;
          el('span', 'race-tag race-tag-power race-tag-' + r.power, nm, label);
        }
        el('div', 'race-row-parts', main, r.parts.length ? r.parts.join(', ') : 'No modifiers');
        el('div', 'race-row-got', main, r.got.length ? 'Got ' + r.got.join(', ') : 'Nothing this leg');
        const sp = el('div', 'race-row-speed', li);
        el('span', 'race-row-speed-n', sp, String(r.speed));
        el('span', 'race-row-speed-l', sp, 'speed');
      });
    }

    function frame() {
      if (settled) return;
      const t = now();
      const dt = lastT0 == null ? 16 : clamp(t - lastT0, 0, 64);
      lastT0 = t;
      const slow = photo && n > 1 && eff > byPlace[0].T - 0.05 && eff < byPlace[1].T + 0.015;
      tau += (dt / DUR) * (slow ? 0.28 : 1);
      eff = warp(tau);
      for (let i = 0; i < byPlace.length; i++) {
        const r = byPlace[i];
        const sv = place(r, eff, t);
        if (!r.done && eff >= r.T) cross(r);
        // boost streak of light
        if (r.power === 'boost') {
          const vis = smooth(0.33, 0.42, sv) * (1 - smooth(0.62, 0.72, sv));
          r.trail.setAttribute('opacity', fmt(vis));
          if (vis > 0.01) {
            const h = r.hist;
            r.streaks[0].setAttribute('points', h.join(' '));
            r.streaks[1].setAttribute('points', h.slice(-10).join(' '));
            r.streaks[2].setAttribute('points', h.slice(-5).join(' '));
          }
          if (!r.boostCalled && sv >= 0.4) { r.boostCalled = true; callout(r.pos.x, r.pos.y, 'Boost', 'race-callout-boost'); sound(opts, 'whoosh', { pitch: 5 }); }
        }
        // smoke haze trail
        if (r.power === 'smoke' && !r.done && sv > 0.04) {
          if (r.lastPuff == null || t - r.lastPuff > 55) { r.lastPuff = t; puff(r); }
          if (!r.smokeCalled && sv >= 0.3) { r.smokeCalled = true; callout(r.pos.x, r.pos.y, 'Smoke', 'race-callout-smoke'); sound(opts, 'whoosh', { pitch: -6, volume: 0.6 }); }
        }
      }
      rams.forEach((rm) => { if (!rm.fired && eff >= rm.tau) fireRam(rm); });
      runFx(t, false);
      updateTicker();
      if (eff >= lastT + 0.07) {
        rootEl.setAttribute('data-phase', 'finish');
        timers.push(later(showResults, 420));
        return;
      }
      frameH = raf(frame);
    }

    // skip control
    let skipBtn = null;

    if (reduced) {
      showResults();
      return done;
    }

    skipBtn = el('button', 'race-skip', stage, 'Skip to results');
    skipBtn.type = 'button';
    skipBtn.addEventListener('click', showResults);

    // countdown beat: "Leg 3 of 5", three lamps, go
    const count = el('div', 'race-count', stage);
    el('div', 'race-count-leg', count, `Leg ${leg} of ${legs}`);
    const lampRow = el('div', 'race-count-lamps', count);
    const lampEls = [0, 1, 2].map(() => el('span', 'race-count-lamp', lampRow));
    const go = el('div', 'race-count-go', count, 'Go');
    sound(opts, 'whoosh', { volume: 0.5 });
    lampEls.forEach((l, i) => timers.push(later(() => { l.classList.add('race-count-lamp-on'); sound(opts, 'tick', { pitch: i * 2 }); }, 420 + i * 300)));
    timers.push(later(() => {
      count.classList.add('race-count-go-on');
      go.classList.add('race-count-go-show');
      rootEl.setAttribute('data-phase', 'running');
      sound(opts, 'race-start');
      lastT0 = null;
      frameH = raf(frame);
    }, 1320));
    timers.push(later(() => { count.classList.add('race-count-out'); }, 1620));
    timers.push(later(() => { if (count.parentNode) count.remove(); }, 2160));
    return done;
  }

  // ---------- the toast ----------
  function coupeSvg(svg, parent) {
    const s = svg('svg', { viewBox: '0 0 100 100', class: 'toast-coupe', 'aria-hidden': 'true' }, parent);
    svg('path', { d: 'M24 34 Q50 40 76 34 Q73 52 50 55 Q27 52 24 34 Z', class: 'toast-liquid' }, s);
    svg('path', { d: 'M17 28 H83 Q80 55 50 59 Q20 55 17 28 Z', class: 'toast-line toast-bowl' }, s);
    svg('path', { d: 'M50 59 V86', class: 'toast-line' }, s);
    svg('path', { d: 'M32 91 Q50 84 68 91', class: 'toast-line' }, s);
    const bub = svg('g', { class: 'toast-bubbles' }, s);
    [[40, 48, 1.6, 0], [52, 50, 1.2, 1], [60, 46, 1.4, 2], [46, 44, 1, 3]].forEach((b) => {
      svg('circle', { cx: b[0], cy: b[1], r: b[2], class: 'toast-bubble toast-bubble-' + b[3] }, bub);
    });
    svg('path', { d: 'M21 22 l2 -6 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2 Z', class: 'toast-glint' }, s);
    return s;
  }

  function playToast(host, opts) {
    opts = opts || {};
    const doc = host.ownerDocument || root.document;
    const { svg, el } = mk(doc);
    const reduced = wantsReduced(opts);
    const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
    const players = (opts.players || []).slice(0, 4).map((p, i) => ({
      id: p.id != null ? p.id : 'p' + i, name: p.name || 'Seat ' + (i + 1), suit: p.suit || '', color: safeColor(p.color, p.suit),
      human: !!p.human, key: String(p.key || ['q', 'p', 'z', 'm'][i]).toLowerCase(), seat: i,
    }));
    const humans = players.filter((p) => p.human), bots = players.filter((p) => !p.human);

    host.textContent = '';
    const rootEl = el('div', 'toast-root' + (reduced ? ' toast-reduced' : ''), host);
    rootEl.setAttribute('data-phase', 'intro');
    el('h2', 'toast-title', rootEl, 'The toast');
    el('p', 'toast-rule', rootEl, 'Venn raises a glass. When it flashes brass and says Drink, press your key or tap your corner. First to drink wins 2 chips and a power-up. Drink too soon and you pay Venn 1 chip and sit this one out.');
    const stage = el('div', 'toast-stage', rootEl);

    const listeners = [];
    function on(target, type, fn) { target.addEventListener(type, fn); listeners.push([target, type, fn]); }
    function offAll() { listeners.splice(0).forEach(([t, ty, fn]) => t.removeEventListener(ty, fn)); }

    const downType = typeof root.PointerEvent === 'function' ? 'pointerdown' : 'mousedown';
    players.forEach((p) => {
      const z = el(p.human ? 'button' : 'div', 'toast-zone toast-z' + p.seat + (p.human ? '' : ' toast-zone-bot'), stage);
      z.setAttribute('style', `--toast-c:${p.color}`);
      z.setAttribute('data-id', String(p.id));
      z.setAttribute('data-state', 'idle');
      if (p.human) z.type = 'button';
      const key = el('span', 'toast-key', z, p.human ? p.key.toUpperCase() : '');
      key.setAttribute('aria-hidden', 'true');
      const who = el('span', 'toast-who', z);
      el('span', 'toast-token', who, p.suit).setAttribute('aria-hidden', 'true');
      el('span', 'toast-name', who, p.name);
      p.stateEl = el('span', 'toast-state', z, p.human ? `Key ${p.key.toUpperCase()} or tap` : 'Bot');
      if (p.human) z.setAttribute('aria-label', `${p.name}: press ${p.key.toUpperCase()} or tap here to drink`);
      p.zone = z;
      if (p.human) {
        on(z, downType, (e) => { if (e && e.button > 0) return; press(p); });
        on(z, 'click', () => press(p));
      }
    });
    const center = el('div', 'toast-center', stage);
    const ring = el('span', 'toast-ring', center);
    ring.setAttribute('aria-hidden', 'true');
    coupeSvg(svg, center);
    const word = el('p', 'toast-word', center, 'Raise your glass');
    word.setAttribute('aria-live', 'assertive');

    const foot = el('div', 'toast-foot', rootEl);
    const startBtn = el('button', 'toast-start', foot, 'Start the toast');
    startBtn.type = 'button';
    const result = el('p', 'toast-result', foot, '');
    result.setAttribute('aria-live', 'polite');

    let phase = 'intro', winner = null, finished = false, beatFlip = false, resolveFn;
    const early = [];
    const timers = [];
    const done = new Promise((res) => { resolveFn = res; });
    function at(ms, fn) { timers.push(later(fn, ms)); }
    function setPhase(ph) { phase = ph; rootEl.setAttribute('data-phase', ph); }
    function pulse(cls, ms) { center.classList.add(cls); at(ms, () => center.classList.remove(cls)); }

    function press(p) {
      if (finished || !p || !p.human) return;
      if (early.indexOf(p.id) >= 0) return;
      if (phase === 'ready') {
        early.push(p.id);
        p.zone.setAttribute('data-state', 'early');
        p.stateEl.textContent = 'Too soon';
        sound(opts, 'early');
        if (bots.length === 0 && humans.every((h) => early.indexOf(h.id) >= 0)) finish(null, 'Everyone drank too soon. Venn keeps the prize.');
      } else if (phase === 'signal') {
        win(p);
      }
    }
    function win(p) {
      if (finished || winner) return;
      winner = p.id;
      p.zone.setAttribute('data-state', 'win');
      p.stateEl.textContent = 'Drank first';
      sound(opts, 'clink');
      finish(p.id, `${p.name} drinks first and takes 2 chips and a power-up.`);
    }
    function finish(w, line) {
      if (finished) return;
      finished = true;
      winner = w;
      timers.splice(0).forEach(cancelLater);
      offAll();
      setPhase('result');
      players.forEach((p) => {
        if (p.id === w || early.indexOf(p.id) >= 0) return;
        p.zone.setAttribute('data-state', 'out');
        if (p.human) p.stateEl.textContent = 'Too slow';
      });
      const earlyNames = early.map((id) => (players.find((p) => p.id === id) || {}).name).filter(Boolean);
      result.textContent = line + (earlyNames.length && w != null ? ` Too soon: ${earlyNames.join(', ')}, 1 chip each to Venn.` : '');
      word.textContent = w != null ? 'Cheers' : 'No toast';
      sound(opts, w != null ? 'win' : 'lose');
      later(() => resolveFn({ winner: w, early: early.slice() }), 1500);
    }

    function onKey(e) {
      if (!e || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = String(e.key || '').toLowerCase();
      const p = humans.find((h) => h.key === k);
      if (!p) return;
      if (phase === 'ready' || phase === 'signal') { if (e.preventDefault) e.preventDefault(); }
      press(p);
    }

    function begin() {
      if (phase !== 'intro') return;
      sound(opts, 'clink', { volume: 0.5 });
      startBtn.remove();
      on(doc, 'keydown', onKey);
      setPhase('ready');
      word.textContent = 'Get ready';
      result.textContent = humans.length ? 'Hands off until it says Drink.' : 'The bots are watching the glass.';
      const pre = 1500 + rng() * 1700;
      // heartbeat that quickens toward the signal
      let t = 120, step = 680;
      while (t < pre - 180) {
        at(t, () => { beatFlip = !beatFlip; pulse(beatFlip ? 'toast-beat-a' : 'toast-beat-b', 300); sound(opts, 'heartbeat', { volume: 0.55 }); });
        step = Math.max(320, step * 0.86);
        t += step;
      }
      at(900, () => { if (phase === 'ready') word.textContent = 'Wait for it'; });
      // fake-outs: a clink or a flicker that is not the signal
      const fakes = Math.min(2, Math.floor(rng() * 3));
      for (let j = 0; j < fakes; j++) {
        const when = Math.min(pre - 380, pre * (0.38 + 0.3 * j) + rng() * 160);
        const kind = rng() < 0.5 ? 'clink' : 'flicker';
        at(Math.max(300, when), () => {
          if (phase !== 'ready') return;
          if (kind === 'clink') { pulse('toast-fake-clink', 320); sound(opts, 'clink', { volume: 0.7, pitch: 3 }); }
          else { pulse('toast-fake-flicker', 320); sound(opts, 'tick'); }
        });
      }
      at(pre, signal);
    }
    function signal() {
      if (finished) return;
      setPhase('signal');
      word.textContent = 'Drink';
      result.textContent = '';
      sound(opts, 'toast');
      bots.forEach((b) => {
        const ms = 380 + rng() * 370;
        at(ms, () => {
          if (finished || winner) return;
          winner = b.id;
          b.zone.setAttribute('data-state', 'win');
          b.stateEl.textContent = 'Drank first';
          sound(opts, 'clink');
          finish(b.id, `${b.name} drinks first and takes 2 chips and a power-up.`);
        });
      });
      at(2600, () => finish(null, 'Nobody drank. Venn keeps the prize.'));
    }

    startBtn.addEventListener('click', begin);
    try { startBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    return done;
  }

  VN.Race = { play: playRace, _makeLane: makeLane };
  VN.Toast = { play: playToast };
})(typeof window !== 'undefined' ? window : globalThis);
