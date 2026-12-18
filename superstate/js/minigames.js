// SUPERSTATE mini games: four 10-second duels drawn on one canvas inside a glass overlay.
// Contract (CONTRACTS.md): playMinigame(kind, opts) -> Promise<score 0..100>, botScore(kind, skill, rng).
// Pure scoring helpers are exported too so they can be tested in Node without a DOM.
import { MINIGAMES } from './data.js';

const TAU = Math.PI * 2;
const GREEN = [56, 255, 156];
const RED = [255, 59, 82];
const AMBER = [255, 184, 64];
const WHITE = [255, 255, 255];

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut = (k) => 1 - Math.pow(1 - clamp(k, 0, 1), 3);
const easeOutBack = (k) => { const c1 = 1.70158, c3 = c1 + 1, x = clamp(k, 0, 1) - 1; return 1 + c3 * x * x * x + c1 * x * x; };
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a, 0, 1).toFixed(3)})`;
const mix = (a, b, k) => [Math.round(lerp(a[0], b[0], k)), Math.round(lerp(a[1], b[1], k)), Math.round(lerp(a[2], b[2], k))];
const perfNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
const toScore = (v) => Math.round(clamp(Number.isFinite(v) ? v : 0, 0, 100));

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(s) {
  if (typeof s === 'number' && Number.isFinite(s)) return (Math.floor(s) ^ 0x9E3779B9) >>> 0;
  if (typeof s === 'string' && s.length) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  return (Math.random() * 4294967296) >>> 0;
}

export function hexToRgb(hex) {
  if (typeof hex !== 'string') return [41, 231, 255];
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((ch) => ch + ch).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return [41, 231, 255];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rrect(c, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  c.moveTo(x + r, y);
  c.lineTo(x + w - r, y);
  c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r);
  c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r);
  c.quadraticCurveTo(x, y, x + r, y);
}

function glowDot(c, x, y, r, col, a) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(col, a));
  g.addColorStop(1, rgba(col, 0));
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

// ---------------------------------------------------------------------------------------------
// Tuning + pure scoring (exported for tests)
// ---------------------------------------------------------------------------------------------
export const HACK = { tries: 3, half: [26, 19, 14], speed: [190, 250, 315], timeout: 3.6 };
export const RALLY = { duration: 6, minGapMs: 40, curve: [[0, 0], [3, 30], [7, 70], [10, 90], [13, 100]] };
export const CARGO = { duration: 10, bombPenalty: 14 };
export const CODE = { rounds: [4, 5, 6], on: [0.36, 0.32, 0.28], gap: [0.12, 0.1, 0.09], stepLimit: 2.4, firstStepExtra: 0.8 };

// Shortest angular distance in degrees, 0..180.
export function angDist(a, b) {
  const d = ((((a - b) % 360) + 540) % 360) - 180;
  return Math.abs(d);
}

// One Signal Hack stop: inside the zone 70..100 (100 dead centre); just outside 55 falling to 0.
export function hackTryScore(dist, half) {
  if (!(dist >= 0) || !(half > 0)) return 0;
  if (dist <= half) return 70 + 30 * (1 - dist / half);
  return Math.max(0, 55 - (dist - half) * 1.6);
}

export function hackScore(tries) {
  let sum = 0;
  for (let i = 0; i < HACK.tries; i++) sum += Number.isFinite(tries[i]) ? tries[i] : 0;
  return toScore(sum / HACK.tries);
}

export function rallyScore(taps, seconds = RALLY.duration) {
  const tps = Math.max(0, taps) / Math.max(0.5, seconds);
  const cv = RALLY.curve;
  if (tps >= cv[cv.length - 1][0]) return 100;
  for (let i = 1; i < cv.length; i++) {
    if (tps <= cv[i][0]) {
      const [x0, y0] = cv[i - 1], [x1, y1] = cv[i];
      return toScore(y0 + ((tps - x0) / (x1 - x0)) * (y1 - y0));
    }
  }
  return 100;
}

export function cargoScore(caught, totalCrates, bombsHit) {
  if (!(totalCrates > 0)) return 0;
  return toScore((100 * caught) / totalCrates - CARGO.bombPenalty * bombsHit);
}

// Deterministic drop schedule in normalised x (0..1). Every object reaches the catch line before D.
// About 28% bombs (never the first two, never three in a row), so every run is equally fair.
export function cargoSchedule(rng, D = CARGO.duration) {
  const times = [];
  for (let t = 0.35; t + (1.95 - 0.065 * t) <= D - 0.08; t += 0.62 - 0.026 * t + (rng() - 0.5) * 0.14) times.push(t);
  const n = times.length, isBomb = new Array(n).fill(false);
  const want = Math.round(n * 0.28);
  for (let placed = 0, guard = 0; placed < want && guard < 500; guard++) {
    const i = 2 + Math.floor(rng() * Math.max(1, n - 2));
    if (i >= n || isBomb[i] || (isBomb[i - 1] && isBomb[i - 2]) || (isBomb[i - 1] && isBomb[i + 1]) || (isBomb[i + 1] && isBomb[i + 2])) continue;
    isBomb[i] = true; placed++;
  }
  const list = [];
  const clear = (x, t0, other, dtMin, dxMin) => list.every((o) => o.type !== other || Math.abs(o.t - t0) > dtMin || Math.abs(o.x - x) > dxMin);
  let lastCrate = 0.5;
  for (let i = 0; i < n; i++) {
    const t = times[i], f = 1.95 - 0.065 * t;
    let x = 0.5;
    if (isBomb[i]) {
      for (let k = 0; k < 10; k++) { x = 0.08 + rng() * 0.84; if (clear(x, t, 'crate', 0.5, 0.2)) break; }
    } else {
      for (let k = 0; k < 10; k++) { x = clamp(lastCrate + (rng() * 2 - 1) * 0.7, 0.08, 0.92); if (clear(x, t, 'bomb', 0.4, 0.17)) break; }
      lastCrate = x;
    }
    list.push({ t, x, f, type: isBomb[i] ? 'bomb' : 'crate' });
  }
  return list;
}

// Code Lock: 70% from steps right, 30% from rounds fully cleared.
export function codeScore(stepsPerRound, lengths = CODE.rounds) {
  let right = 0, total = 0, cleared = 0;
  for (let i = 0; i < lengths.length; i++) {
    const s = clamp(Number.isFinite(stepsPerRound[i]) ? stepsPerRound[i] : 0, 0, lengths[i]);
    right += s; total += lengths[i];
    if (s >= lengths[i]) cleared++;
  }
  if (!total) return 0;
  return toScore(70 * (right / total) + 30 * (cleared / lengths.length));
}

export function codePattern(rng, len) {
  const p = [];
  let prev = -1;
  for (let i = 0; i < len; i++) {
    let k = Math.floor(rng() * 9);
    if (k === prev) k = (k + 1 + Math.floor(rng() * 8)) % 9;
    p.push(k);
    prev = k;
  }
  return p;
}

const BOT = {
  hack: { spread: 1.25, flub: 0.12, flubCost: 16 },   // needle overshoot
  rally: { spread: 0.75, flub: 0, flubCost: 0 },      // steady, low variance
  cargo: { spread: 1.0, flub: 0.1, flubCost: 10 },    // took a bomb
  code: { spread: 1.15, flub: 0.15, flubCost: 14 },   // forgot a step
};

export function botScore(kind, skill, rng) {
  const r = typeof rng === 'function' ? rng : Math.random;
  const roll = () => { const u = r(); return u >= 0 && u < 1 ? u : 0.5; };
  const sk = clamp(Number.isFinite(skill) ? skill : 0.5, 0, 1);
  const b = BOT[kind] || BOT.hack;
  let s = 30 + sk * 45 + 12.5 + (roll() - 0.5) * 25 * b.spread;
  if (b.flub && roll() < b.flub * (1.2 - sk)) s -= b.flubCost;
  return toScore(s);
}

const VERDICTS = {
  hack: ['Ghost in the wire!', 'Clean hack!', 'Partial access', 'Trace detected!'],
  rally: ['The streets are yours!', 'The crowd roars!', 'Decent turnout', 'Crickets...'],
  cargo: ['Flawless haul!', 'Solid haul!', 'Some cargo lost', 'Cargo in flames!'],
  code: ['Vault cracked!', 'Lock broken!', 'Half the code', 'Locked out!'],
};
export function verdict(kind, score) {
  const v = VERDICTS[kind] || VERDICTS.hack;
  return score >= 85 ? v[0] : score >= 62 ? v[1] : score >= 40 ? v[2] : v[3];
}

const CONTROLS = {
  hack: 'Tap or Space',
  rally: 'Tap fast, or mash Space',
  cargo: 'Drag, or arrow keys',
  code: 'Tap the pads, or keys 1-9',
};

// ---------------------------------------------------------------------------------------------
// Juice: particles, rings, pop text, shake, flash. Fixed pools, no per-frame allocation.
// ---------------------------------------------------------------------------------------------
class FX {
  constructor(reduced) {
    this.reduced = reduced;
    this.parts = [];
    for (let i = 0; i < 280; i++) this.parts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 2, c: WHITE, g: 0, kind: 0, rot: 0, vr: 0 });
    this.pi = 0;
    this.rings = [];
    for (let i = 0; i < 18; i++) this.rings.push({ on: false, x: 0, y: 0, r: 0, max: 1, life: 0, maxLife: 1, c: WHITE, w: 2 });
    this.ri = 0;
    this.pops = [];
    for (let i = 0; i < 10; i++) this.pops.push({ on: false, x: 0, y: 0, text: '', c: WHITE, size: 24, life: 0, max: 1 });
    this.oi = 0;
    this.shakeA = 0;
    this.flashA = 0;
    this.flashC = WHITE;
  }
  burst(x, y, n, c, o = {}) {
    const sp = o.speed ?? 260, life = o.life ?? 0.7, size = o.size ?? 3, g = o.grav ?? 260, spread = o.spread ?? TAU;
    for (let i = 0; i < n; i++) {
      const p = this.parts[this.pi];
      this.pi = (this.pi + 1) % this.parts.length;
      const a = o.dir === undefined ? Math.random() * TAU : o.dir + (Math.random() - 0.5) * spread;
      const v = sp * (0.3 + Math.random() * 0.7);
      p.on = true; p.x = x; p.y = y; p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
      p.max = p.life = life * (0.6 + Math.random() * 0.6);
      p.size = size * (0.6 + Math.random() * 0.8); p.c = c; p.g = g; p.kind = o.kind || 0;
      p.rot = Math.random() * TAU; p.vr = (Math.random() - 0.5) * 14;
    }
  }
  ring(x, y, c, maxR, life = 0.5, w = 3) {
    const r = this.rings[this.ri];
    this.ri = (this.ri + 1) % this.rings.length;
    r.on = true; r.x = x; r.y = y; r.max = maxR; r.life = r.maxLife = life; r.c = c; r.w = w;
  }
  pop(x, y, text, c, size = 28, life = 0.9) {
    const p = this.pops[this.oi];
    this.oi = (this.oi + 1) % this.pops.length;
    p.on = true; p.x = x; p.y = y; p.text = text; p.c = c; p.size = size; p.life = p.max = life;
  }
  shake(a) { this.shakeA = Math.max(this.shakeA, this.reduced ? a * 0.3 : a); }
  flash(c, a) { this.flashC = c; this.flashA = Math.max(this.flashA, a); }
  update(dt) {
    for (const p of this.parts) {
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      const drag = p.kind === 1 ? 2.2 : 1.4;
      p.vx -= p.vx * drag * dt; p.vy -= p.vy * drag * dt;
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    }
    for (const r of this.rings) { if (r.on && (r.life -= dt) <= 0) r.on = false; }
    for (const p of this.pops) { if (p.on && (p.life -= dt) <= 0) p.on = false; }
    this.shakeA = Math.max(0, this.shakeA - dt * (this.shakeA * 7 + 8));
    this.flashA = Math.max(0, this.flashA - dt * 2.2);
  }
  draw(c) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const p of this.parts) {
      if (!p.on) continue;
      const k = p.life / p.max;
      if (p.kind === 1) {
        // confetti: a spinning flat chip
        const w = p.size * 1.6, h = p.size * (0.4 + 0.6 * Math.abs(Math.sin(p.rot)));
        c.fillStyle = rgba(p.c, k);
        c.fillRect(p.x - w / 2, p.y - h / 2, w, h);
      } else {
        const s = p.size * (0.5 + k * 0.7);
        c.fillStyle = rgba(p.c, 0.22 * k);
        c.fillRect(p.x - s * 2, p.y - s * 2, s * 4, s * 4);
        c.fillStyle = rgba(mix(p.c, WHITE, 0.5), k);
        c.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      }
    }
    for (const r of this.rings) {
      if (!r.on) continue;
      const k = 1 - r.life / r.maxLife;
      c.beginPath();
      c.arc(r.x, r.y, Math.max(0.1, r.max * easeOut(k)), 0, TAU);
      c.lineWidth = r.w * (1 - k) + 0.5;
      c.strokeStyle = rgba(r.c, (1 - k) * 0.9);
      c.stroke();
    }
    c.globalCompositeOperation = 'source-over';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const p of this.pops) {
      if (!p.on) continue;
      const age = 1 - p.life / p.max;
      const sc = easeOutBack(Math.min(1, age * 4));
      const a = age > 0.7 ? 1 - (age - 0.7) / 0.3 : 1;
      c.font = `800 ${Math.round(p.size * sc)}px Orbitron, sans-serif`;
      c.shadowColor = rgba(p.c, 0.9);
      c.shadowBlur = 14;
      c.fillStyle = rgba(mix(p.c, WHITE, 0.45), a);
      c.fillText(p.text, p.x, p.y - age * 40);
    }
    c.shadowBlur = 0;
    c.restore();
  }
}

// ---------------------------------------------------------------------------------------------
// Game 1: Signal Hack (dial + needle + green zone, 3 tries)
// ---------------------------------------------------------------------------------------------
function hackGame({ rng, pc, sfx, fx }) {
  const G = { over: false };
  let W = 0, H = 0, cx = 0, cy = 0, R = 100;
  let i = 0, phase = 'idle', angle = rng() * 360, zone = 0, half = HACK.half[0], speed = HACK.speed[0], dir = 1, tt = 0, rt = 0;
  let lockFlash = 0;
  const results = [];
  const marks = [];
  const rad = (deg) => ((deg - 90) * Math.PI) / 180;

  G.layout = (w, h) => { W = w; H = h; cx = w / 2; cy = h * 0.55; R = Math.max(60, Math.min(w * 0.4, h * 0.3)); };

  function begin(k) {
    i = k; half = HACK.half[k]; speed = HACK.speed[k]; dir = k % 2 ? -1 : 1;
    zone = rng() * 360; angle = zone + 140 + rng() * 80; tt = 0; phase = 'spin';
  }
  G.start = () => begin(0);

  function stop(timeout) {
    const d = angDist(angle, zone);
    const s = timeout ? 0 : hackTryScore(d, half);
    results.push(s);
    marks.push({ a: angle, s });
    const tx = cx + Math.cos(rad(angle)) * R * 0.86, ty = cy + Math.sin(rad(angle)) * R * 0.86;
    if (timeout) {
      fx.pop(cx, cy - R * 0.45, 'TIMED OUT', RED, 28); sfx('miss'); fx.shake(10); fx.flash(RED, 0.25);
    } else if (s >= 92) {
      fx.pop(cx, cy - R * 0.45, 'PERFECT', GREEN, 36); sfx('good');
      fx.burst(tx, ty, 46, GREEN, { speed: 440, grav: 120 }); fx.burst(tx, ty, 20, pc, { speed: 300, grav: 120 });
      fx.ring(cx, cy, GREEN, R * 1.3, 0.6, 5); fx.ring(tx, ty, WHITE, R * 0.4, 0.4, 3); fx.flash(GREEN, 0.14); fx.shake(6);
    } else if (d <= half) {
      fx.pop(cx, cy - R * 0.45, 'GOOD', GREEN, 30); sfx('hit');
      fx.burst(tx, ty, 26, GREEN, { speed: 320, grav: 120 }); fx.ring(tx, ty, GREEN, R * 0.45, 0.45, 3); fx.shake(3);
    } else {
      fx.pop(cx, cy - R * 0.45, d - half < 8 ? 'SO CLOSE' : 'MISS', RED, 30); sfx('miss');
      fx.burst(tx, ty, 18, RED, { speed: 260, grav: 300 }); fx.shake(13); fx.flash(RED, 0.22);
    }
    phase = 'result'; rt = 0; lockFlash = 1;
  }

  G.down = () => { if (phase === 'spin') stop(false); };
  G.key = (code, down, rep) => { if (down && !rep && (code === 'Space' || code === 'Enter')) G.down(); };
  G.update = (dt, playing) => {
    lockFlash = Math.max(0, lockFlash - dt * 2.5);
    if (!playing) { if (phase === 'idle') angle += 70 * dt; return; }
    if (phase === 'spin') {
      angle += dir * speed * dt; tt += dt;
      if (tt >= HACK.timeout) stop(true);
    } else if (phase === 'result') {
      rt += dt;
      if (rt >= 0.8) { if (i + 1 < HACK.tries) begin(i + 1); else { phase = 'done'; G.over = true; } }
    }
  };
  G.progress = () => (phase === 'done' ? 1 : phase === 'idle' ? 0 : (i + (phase === 'result' ? 1 : Math.min(1, tt / HACK.timeout))) / HACK.tries);
  G.hud = () => `TRY ${Math.min(i + 1, HACK.tries)}/${HACK.tries}`;
  G.score = () => hackScore(results);

  G.draw = (c, w, h, t) => {
    // halo
    glowDot(c, cx, cy, R * 1.55, pc, 0.2);
    // face
    c.beginPath(); c.arc(cx, cy, R, 0, TAU);
    c.fillStyle = 'rgba(7,10,24,0.72)'; c.fill();
    c.lineWidth = 2; c.strokeStyle = rgba(pc, 0.6); c.stroke();
    c.beginPath(); c.arc(cx, cy, R * 1.06, 0, TAU);
    c.lineWidth = 1; c.strokeStyle = rgba(pc, 0.18); c.stroke();
    // ticks (two batched paths)
    for (let pass = 0; pass < 2; pass++) {
      c.beginPath();
      for (let k = 0; k < 72; k++) {
        const long = k % 6 === 0;
        if (long !== (pass === 1)) continue;
        const a = rad(k * 5), r0 = R * (long ? 0.85 : 0.9), r1 = R * 0.95;
        c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      }
      c.lineWidth = pass ? 2 : 1.2;
      c.strokeStyle = rgba(pc, pass ? 0.6 : 0.28);
      c.stroke();
    }
    // spinning data rings
    if (c.setLineDash) {
      c.setLineDash([R * 0.05, R * 0.09]); c.lineDashOffset = -t * 40;
      c.beginPath(); c.arc(cx, cy, R * 0.62, 0, TAU); c.lineWidth = 2; c.strokeStyle = rgba(pc, 0.28); c.stroke();
      c.setLineDash([R * 0.02, R * 0.04]); c.lineDashOffset = t * 25;
      c.beginPath(); c.arc(cx, cy, R * 0.5, 0, TAU); c.lineWidth = 1; c.strokeStyle = rgba(pc, 0.2); c.stroke();
      c.setLineDash([]);
    }
    // green zone
    if (phase !== 'idle' && phase !== 'done') {
      const a0 = rad(zone - half), a1 = rad(zone + half), pulse = 0.75 + 0.25 * Math.sin(t * 9);
      c.beginPath(); c.arc(cx, cy, R * 0.78, a0, a1);
      c.lineWidth = R * 0.24; c.strokeStyle = rgba(GREEN, 0.08 + 0.08 * pulse); c.stroke();
      c.lineWidth = R * 0.12; c.strokeStyle = rgba(GREEN, 0.5 * pulse); c.stroke();
      c.lineWidth = 3; c.strokeStyle = rgba(mix(GREEN, WHITE, 0.6), 0.95); c.stroke();
      const za = rad(zone);
      c.beginPath();
      c.moveTo(cx + Math.cos(za) * R * 0.66, cy + Math.sin(za) * R * 0.66);
      c.lineTo(cx + Math.cos(za) * R * 0.92, cy + Math.sin(za) * R * 0.92);
      c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,0.85)'; c.stroke();
    }
    // where earlier tries stopped
    for (const m of marks) {
      const a = rad(m.a), mx = cx + Math.cos(a) * R * 1.12, my = cy + Math.sin(a) * R * 1.12;
      const col = m.s >= 70 ? GREEN : RED;
      c.beginPath(); c.moveTo(mx, my - 6); c.lineTo(mx + 5, my); c.lineTo(mx, my + 6); c.lineTo(mx - 5, my); c.closePath();
      c.fillStyle = rgba(col, 0.9); c.fill();
    }
    // needle with motion trail
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.lineCap = 'round';
    if (phase === 'spin') {
      for (let k = 8; k >= 1; k--) {
        const a = rad(angle - dir * k * speed * 0.008);
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * R * 0.9, cy + Math.sin(a) * R * 0.9);
        c.lineWidth = 5; c.strokeStyle = rgba(pc, 0.2 * (1 - k / 9)); c.stroke();
      }
    }
    const na = rad(angle), nx = cx + Math.cos(na) * R * 0.92, ny = cy + Math.sin(na) * R * 0.92;
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(nx, ny);
    c.lineWidth = 8; c.strokeStyle = rgba(pc, 0.45); c.stroke();
    c.lineWidth = 2.5; c.strokeStyle = rgba(mix(pc, WHITE, 0.75), 1); c.stroke();
    glowDot(c, nx, ny, 18, pc, 0.8);
    c.fillStyle = '#fff'; c.fillRect(nx - 2.5, ny - 2.5, 5, 5);
    if (lockFlash > 0) {
      c.beginPath(); c.arc(cx, cy, R * (1 + (1 - lockFlash) * 0.12), 0, TAU);
      c.lineWidth = 4 * lockFlash; c.strokeStyle = rgba(WHITE, lockFlash * 0.8); c.stroke();
    }
    c.restore();
    // hub
    c.beginPath(); c.arc(cx, cy, R * 0.22, 0, TAU);
    c.fillStyle = 'rgba(5,8,18,0.95)'; c.fill();
    c.lineWidth = 2; c.strokeStyle = rgba(pc, 0.8); c.stroke();
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `900 ${Math.round(R * 0.16)}px Orbitron, sans-serif`;
    c.fillStyle = '#fff';
    c.fillText(String(Math.min(i + 1, HACK.tries)), cx, cy - R * 0.02);
    c.font = `700 ${Math.round(R * 0.07)}px Orbitron, sans-serif`;
    c.fillStyle = rgba(pc, 0.9);
    c.fillText(`OF ${HACK.tries}`, cx, cy + R * 0.11);
    // try dots
    for (let k = 0; k < HACK.tries; k++) {
      const dx = cx + (k - 1) * R * 0.14, dy = cy + R * 0.36;
      c.beginPath(); c.arc(dx, dy, R * 0.035, 0, TAU);
      const s = results[k];
      if (s === undefined) { c.lineWidth = 1.5; c.strokeStyle = rgba(pc, 0.6); c.stroke(); }
      else { c.fillStyle = rgba(s >= 92 ? GREEN : s >= 70 ? mix(GREEN, WHITE, 0.4) : RED, 1); c.fill(); }
    }
    // instruction
    c.font = `700 ${Math.round(clamp(w * 0.04, 13, 18))}px Rajdhani, sans-serif`;
    c.fillStyle = rgba(WHITE, 0.6);
    c.fillText(phase === 'spin' ? 'STOP IT IN THE GREEN' : '', cx, cy + R * 1.28);
  };
  return G;
}

// ---------------------------------------------------------------------------------------------
// Game 2: Crowd Rally (tap fast, the crowd swells and waves your flags)
// ---------------------------------------------------------------------------------------------
function rallyGame({ rng, pc, sfx, fx }) {
  const G = { over: false };
  const D = RALLY.duration;
  let W = 0, H = 0, time = 0, taps = 0, lastMs = -1e9, hype = 0, bounce = 0, btn = 0, milestone = 0, rate = 0;
  const recent = new Float64Array(64).fill(-99);
  let ri = 0;
  const seeds = [];
  for (let k = 0; k < 120; k++) seeds.push({ u: rng(), th: rng(), j: rng(), s: rng(), ph: rng() * TAU });
  let rows = [];
  const flagCol = mix(pc, WHITE, 0.15), flagHi = mix(pc, WHITE, 0.6);

  G.layout = (w, h) => {
    W = w; H = h;
    rows = [];
    const defs = [{ sc: 0.68, y: 0.82, sil: [18, 20, 38] }, { sc: 0.85, y: 0.9, sil: [11, 12, 26] }, { sc: 1.05, y: 1.0, sil: [4, 5, 12] }];
    let si = 0;
    const base = clamp(Math.min(w, h * 0.75) / 380, 0.75, 1.6);
    for (let r = 0; r < defs.length; r++) {
      const d = defs[r], sc = d.sc * base;
      const n = clamp(Math.round(w / (30 * sc)), 8, 34);
      const ppl = [];
      for (let k = 0; k < n; k++) {
        const sd = seeds[si++ % seeds.length];
        const x = ((k + 0.5) / n) * w + (sd.u - 0.5) * (w / n) * 0.6;
        const fromMid = Math.abs(x / w - 0.5) * 2;
        ppl.push({
          x, s: sc * (0.85 + sd.s * 0.3), j: sd.j, ph: sd.ph, vis: 0,
          th: clamp(0.04 + 0.5 * fromMid + 0.4 * sd.th - (r === 2 ? 0.05 : 0), 0, 0.97),
          flag: r > 0 && k % 5 === 2,
        });
      }
      rows.push({ y: h * d.y, sil: d.sil, ppl, sc });
    }
  };

  const crowd = () => 0.1 + 0.9 * clamp(taps / (D * 8.5), 0, 1);
  const MS = [[0.35, 'LOUDER!'], [0.6, 'THE STREETS RISE!'], [0.85, 'UNSTOPPABLE!']];

  function tap(x, y) {
    const now = perfNow();
    if (now - lastMs < RALLY.minGapMs) return; // anti-autoclick / double-fire guard
    lastMs = now;
    taps++;
    recent[ri++ % recent.length] = time;
    bounce = 1; btn = 1;
    fx.burst(x, y, 9, pc, { speed: 360, kind: 1, grav: 700, size: 4, life: 0.9 });
    fx.burst(x, y, 4, WHITE, { speed: 220, size: 2.5, life: 0.4, grav: 0 });
    fx.ring(x, y, pc, 54, 0.32, 3);
    sfx('hit');
    const cl = crowd();
    if (milestone < MS.length && cl >= MS[milestone][0]) {
      fx.pop(W / 2, H * 0.28, MS[milestone][1], pc, 30, 1.1);
      fx.burst(W / 2, H * 0.62, 40, pc, { speed: 520, kind: 1, grav: 600, size: 5, life: 1.2, dir: -Math.PI / 2, spread: 1.6 });
      sfx('good'); fx.shake(5);
      milestone++;
    }
  }
  const btnPos = () => ({ x: W / 2, y: H * 0.45, r: Math.max(46, Math.min(W, H) * 0.16) });

  G.start = () => {};
  G.down = (x, y) => tap(x, y);
  G.key = (code, down, rep) => { if (down && !rep) { const b = btnPos(); tap(b.x + (Math.random() - 0.5) * b.r, b.y + (Math.random() - 0.5) * b.r); } };
  G.update = (dt, playing) => {
    bounce = Math.max(0, bounce - dt * 6); btn = Math.max(0, btn - dt * 7);
    if (playing) {
      time += dt;
      let n = 0;
      for (let k = 0; k < recent.length; k++) if (time - recent[k] <= 1) n++;
      rate = n;
      if (time >= D) G.over = true;
    } else if (G.over) rate = Math.max(0, rate - dt * 8);
    hype += (clamp(rate / 11, 0, 1) - hype) * Math.min(1, dt * 6);
    const cl = crowd();
    for (const row of rows) for (const p of row.ppl) p.vis += ((cl >= p.th ? 1 : 0) - p.vis) * Math.min(1, dt * 9);
  };
  G.progress = () => clamp(time / D, 0, 1);
  G.hud = () => `${taps} TAPS`;
  G.score = () => rallyScore(taps, D);

  G.draw = (c, w, h, t) => {
    // ground glow
    const gg = c.createLinearGradient(0, h, 0, h * 0.55);
    gg.addColorStop(0, rgba(pc, 0.12 + 0.3 * hype)); gg.addColorStop(1, rgba(pc, 0));
    c.fillStyle = gg; c.fillRect(0, h * 0.55, w, h * 0.45);
    // searchlights
    if (hype > 0.04) {
      c.save(); c.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 2; k++) {
        const bx = k ? w * 0.92 : w * 0.08, a = -Math.PI / 2 + (k ? -0.35 : 0.35) + Math.sin(t * (1.1 + k * 0.3) + k) * 0.35;
        const len = h * 1.1, sp = 0.09;
        c.beginPath(); c.moveTo(bx, h);
        c.lineTo(bx + Math.cos(a - sp) * len, h + Math.sin(a - sp) * len);
        c.lineTo(bx + Math.cos(a + sp) * len, h + Math.sin(a + sp) * len);
        c.closePath();
        c.fillStyle = rgba(mix(pc, WHITE, 0.4), 0.09 * hype); c.fill();
      }
      c.restore();
    }
    // hype meter
    const mw = Math.min(w * 0.82, 440), mx = (w - mw) / 2, my = h * 0.17, mh = 16, segs = 24;
    c.textBaseline = 'alphabetic';
    c.font = '800 13px Orbitron, sans-serif'; c.textAlign = 'left'; c.fillStyle = rgba(WHITE, 0.75);
    c.fillText('HYPE', mx, my - 8);
    c.textAlign = 'right'; c.fillStyle = rgba(mix(pc, WHITE, 0.5), 1);
    c.fillText(`${rate.toFixed(0)} / SEC`, mx + mw, my - 8);
    const lit = Math.round(hype * segs), sw = mw / segs;
    for (let k = 0; k < segs; k++) {
      const on = k < lit;
      c.fillStyle = on ? rgba(mix(pc, WHITE, (k / segs) * 0.7), 0.95) : 'rgba(255,255,255,0.07)';
      c.fillRect(mx + k * sw + 1, my, sw - 2, mh);
    }
    if (lit > 0) glowDot(c, mx + lit * sw, my + mh / 2, 34, pc, 0.55);
    // tap button
    const b = btnPos(), r = b.r * (1 + btn * 0.09);
    glowDot(c, b.x, b.y, r * 2, pc, 0.25 + 0.35 * hype);
    for (let k = 0; k < 2; k++) {
      const ph = (t * 1.2 + k * 0.5) % 1;
      c.beginPath(); c.arc(b.x, b.y, r * (1 + ph * 0.6), 0, TAU);
      c.lineWidth = 2; c.strokeStyle = rgba(pc, (1 - ph) * 0.5); c.stroke();
    }
    c.beginPath(); c.arc(b.x, b.y, r, 0, TAU);
    c.fillStyle = rgba(pc, 0.16 + 0.3 * btn); c.fill();
    c.lineWidth = 4; c.strokeStyle = rgba(mix(pc, WHITE, 0.3 + 0.5 * btn), 0.95); c.stroke();
    c.beginPath(); c.arc(b.x, b.y, r * 0.8, 0, TAU);
    c.lineWidth = 1.5; c.strokeStyle = rgba(pc, 0.5); c.stroke();
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `900 ${Math.round(r * 0.4)}px Orbitron, sans-serif`;
    c.shadowColor = rgba(pc, 1); c.shadowBlur = 16;
    c.fillStyle = '#fff'; c.fillText('TAP!', b.x, b.y + r * 0.03);
    c.shadowBlur = 0;
    // crowd, back to front
    for (const row of rows) {
      c.beginPath();
      const armPath = [];
      for (const p of row.ppl) {
        if (p.vis < 0.03) continue;
        const s = p.s * (0.4 + 0.6 * p.vis);
        const jump = Math.max(0, Math.sin(t * (7 + 5 * p.j) + p.ph)) * hype * 14 * s + bounce * p.j * 9 * s;
        const by = row.y + (1 - p.vis) * 30 * s, y = by - jump;
        c.moveTo(p.x - 15 * s, by + 4);
        c.lineTo(p.x - 13 * s, y - 24 * s);
        c.quadraticCurveTo(p.x, y - 33 * s, p.x + 13 * s, y - 24 * s);
        c.lineTo(p.x + 15 * s, by + 4);
        c.closePath();
        c.moveTo(p.x + 8.5 * s, y - 41 * s);
        c.arc(p.x, y - 41 * s, 8.5 * s, 0, TAU);
        if (hype > 0.25 + p.j * 0.5) armPath.push(p.x, y, s, p.ph);
      }
      c.fillStyle = `rgb(${row.sil[0]},${row.sil[1]},${row.sil[2]})`; c.fill();
      c.lineWidth = 1.4; c.strokeStyle = rgba(pc, 0.18 + 0.4 * hype); c.stroke();
      if (armPath.length) {
        c.beginPath();
        for (let k = 0; k < armPath.length; k += 4) {
          const x = armPath[k], y = armPath[k + 1], s = armPath[k + 2], wv = Math.sin(t * 9 + armPath[k + 3]) * 4 * s;
          c.moveTo(x - 11 * s, y - 25 * s); c.lineTo(x - 17 * s + wv, y - 54 * s);
          c.moveTo(x + 11 * s, y - 25 * s); c.lineTo(x + 17 * s - wv, y - 54 * s);
        }
        c.lineCap = 'round'; c.lineWidth = 4.5 * row.sc; c.strokeStyle = `rgb(${row.sil[0]},${row.sil[1]},${row.sil[2]})`; c.stroke();
        c.lineWidth = 1; c.strokeStyle = rgba(pc, 0.3 + 0.4 * hype); c.stroke();
        c.lineCap = 'butt';
      }
      // flags
      for (const p of row.ppl) {
        if (!p.flag || p.vis < 0.5) continue;
        const s = p.s, jump = Math.max(0, Math.sin(t * (7 + 5 * p.j) + p.ph)) * hype * 14 * s;
        const px = p.x + 12 * s, y0 = row.y - jump - 30 * s, y1 = y0 - 62 * s;
        c.beginPath(); c.moveTo(px, y0); c.lineTo(px, y1);
        c.lineWidth = 2; c.strokeStyle = 'rgba(200,210,230,0.7)'; c.stroke();
        const fl = 38 * s, fh = 24 * s, segN = 8, amp = (3 + 6 * hype) * s;
        c.beginPath();
        c.moveTo(px, y1);
        for (let k = 1; k <= segN; k++) { const u = k / segN; c.lineTo(px + u * fl, y1 + Math.sin(t * 7 - u * 4 + p.ph) * amp * u); }
        for (let k = segN; k >= 0; k--) { const u = k / segN; c.lineTo(px + u * fl, y1 + fh + Math.sin(t * 7 - u * 4 + p.ph) * amp * u); }
        c.closePath();
        c.fillStyle = rgba(flagCol, 0.92 * p.vis); c.fill();
        c.lineWidth = 1; c.strokeStyle = rgba(flagHi, 0.8); c.stroke();
      }
    }
  };
  return G;
}

// ---------------------------------------------------------------------------------------------
// Game 3: Cargo Drop (catch crates, dodge bombs)
// ---------------------------------------------------------------------------------------------
function cargoGame({ rng, pc, sfx, fx }) {
  const G = { over: false };
  const D = CARGO.duration;
  const objs = cargoSchedule(rng, D).map((o) => ({ ...o, state: 0, p: 0, rot: rng() * TAU, vr: (rng() - 0.5) * 3 }));
  const totalCrates = objs.filter((o) => o.type === 'crate').length;
  const streaks = [];
  for (let k = 0; k < 28; k++) streaks.push({ x: rng(), o: rng(), v: 0.4 + rng() * 0.9, l: 0.04 + rng() * 0.1 });
  let W = 0, H = 0, margin = 20, top = 80, catchY = 500, cw = 120, sz = 36;
  let time = 0, caught = 0, bombs = 0, cx = 0.5, target = 0.5, keyL = false, keyR = false, squash = 0, streak = 0, hurt = 0, scroll = 0;

  G.layout = (w, h) => {
    W = w; H = h; margin = w * 0.06; top = Math.max(70, h * 0.14); catchY = h * 0.84;
    cw = clamp(w * 0.24, 84, 180); sz = clamp(w * 0.085, 28, 50);
  };
  const xpx = (nx) => margin + nx * (W - 2 * margin);
  const ypx = (p) => top - sz + p * (catchY - (top - sz));

  G.start = () => {};
  G.move = (x) => { if (W > 0) target = clamp((x - margin) / (W - 2 * margin), 0, 1); };
  G.down = (x) => G.move(x);
  G.key = (code, down) => {
    if (code === 'ArrowLeft' || code === 'KeyA') keyL = down;
    if (code === 'ArrowRight' || code === 'KeyD') keyR = down;
  };
  G.blur = () => { keyL = keyR = false; };

  function land(o) {
    const x = xpx(o.x), dx = Math.abs(x - xpx(cx)), hit = dx < cw * 0.5 + sz * 0.35;
    if (o.type === 'crate') {
      if (hit) {
        o.state = 2; caught++; streak++; squash = 1;
        fx.burst(x, catchY - 6, 16, AMBER, { speed: 280, grav: 520, size: 3 });
        fx.burst(x, catchY - 6, 8, pc, { speed: 200, grav: 300, size: 2.5 });
        fx.ring(x, catchY - 6, AMBER, sz * 1.4, 0.35, 3);
        fx.pop(x, catchY - 50, streak >= 3 ? `x${streak}` : '+1', streak >= 3 ? pc : AMBER, streak >= 3 ? 30 : 24, 0.7);
        sfx('hit');
        if (streak > 0 && streak % 4 === 0) { sfx('good'); fx.pop(W / 2, H * 0.3, 'COMBO!', pc, 32); fx.shake(4); }
      } else {
        o.state = 3; streak = 0;
        fx.pop(x, catchY - 30, 'MISS', [150, 160, 180], 18, 0.6);
        sfx('miss');
      }
    } else if (hit) {
      o.state = 4; bombs++; streak = 0; hurt = 1;
      fx.burst(x, catchY - 8, 42, RED, { speed: 520, grav: 200, size: 3.5 });
      fx.burst(x, catchY - 8, 22, AMBER, { speed: 340, grav: 200, size: 3 });
      fx.ring(x, catchY - 8, RED, sz * 3, 0.5, 6);
      fx.pop(x, catchY - 60, 'BOOM', RED, 32, 0.8);
      fx.shake(17); fx.flash(RED, 0.32);
      sfx('bad');
    } else {
      o.state = 5;
    }
  }

  G.update = (dt, playing) => {
    squash = Math.max(0, squash - dt * 5); hurt = Math.max(0, hurt - dt * 2.5);
    scroll += dt * (playing ? 1 : 0.35);
    if (!playing) return;
    time += dt;
    if (keyL || keyR) { cx = clamp(cx + ((keyR ? 1 : 0) - (keyL ? 1 : 0)) * 2.1 * dt, 0, 1); target = cx; }
    else cx = clamp(cx + (target - cx) * Math.min(1, dt * 16), 0, 1);
    for (const o of objs) {
      if (o.state === 0 && time >= o.t) o.state = 1;
      if (o.state === 0 || o.state === 2 || o.state === 4 || o.state === 6) continue;
      const u = (time - o.t) / o.f;
      o.p = 0.55 * u + 0.45 * u * u;
      o.rot += o.vr * dt;
      if (o.state === 1 && u >= 1) land(o);
      if ((o.state === 3 || o.state === 5) && u > 1.4) o.state = 6;
    }
    if (time >= D) G.over = true;
  };
  G.progress = () => clamp(time / D, 0, 1);
  G.hud = () => `${caught} CAUGHT`;
  G.score = () => cargoScore(caught, totalCrates, bombs);

  function drawCrate(c, x, y, s, rot) {
    glowDot(c, x, y, s * 1.2, AMBER, 0.28);
    c.save(); c.translate(x, y); c.rotate(Math.sin(rot) * 0.35);
    const h = s / 2;
    c.beginPath(); rrect(c, -h, -h, s, s, s * 0.14);
    c.fillStyle = 'rgb(196,120,30)'; c.fill();
    c.lineWidth = Math.max(2, s * 0.08); c.strokeStyle = 'rgb(255,206,110)'; c.stroke();
    c.fillStyle = 'rgb(240,160,48)'; c.fillRect(-h + s * 0.12, -h + s * 0.12, s * 0.76, s * 0.18);
    c.beginPath(); c.moveTo(-h + s * 0.16, h - s * 0.16); c.lineTo(h - s * 0.16, -h + s * 0.34);
    c.moveTo(-h + s * 0.16, -h + s * 0.34); c.lineTo(h - s * 0.16, h - s * 0.16);
    c.lineWidth = Math.max(1.5, s * 0.07); c.strokeStyle = 'rgba(90,45,5,0.75)'; c.stroke();
    c.fillStyle = rgba(pc, 0.95); c.fillRect(-s * 0.09, -h + s * 0.15, s * 0.18, s * 0.12);
    c.restore();
  }
  function drawBomb(c, x, y, s, t) {
    const pulse = 0.6 + 0.4 * Math.sin(t * 14 + x);
    glowDot(c, x, y, s * 1.5, RED, 0.35 + 0.25 * pulse);
    const r = s * 0.42;
    c.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + t * 1.5;
      c.moveTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9);
      c.lineTo(x + Math.cos(a) * r * 1.38, y + Math.sin(a) * r * 1.38);
    }
    c.lineWidth = 3; c.strokeStyle = 'rgb(255,90,100)'; c.stroke();
    c.beginPath(); c.arc(x, y, r, 0, TAU);
    c.fillStyle = 'rgb(38,6,12)'; c.fill();
    c.lineWidth = 2.5; c.strokeStyle = rgba(RED, 1); c.stroke();
    c.beginPath(); c.arc(x, y, r * 0.32, 0, TAU);
    c.fillStyle = rgba(mix(RED, WHITE, pulse * 0.6), 1); c.fill();
    c.beginPath(); c.moveTo(x + r * 0.4, y - r * 0.85); c.quadraticCurveTo(x + r * 0.9, y - r * 1.5, x + r * 0.6, y - r * 1.75);
    c.lineWidth = 2; c.strokeStyle = 'rgba(220,220,230,0.8)'; c.stroke();
    if (Math.random() < 0.3) fx.burst(x + r * 0.6, y - r * 1.75, 1, AMBER, { speed: 60, life: 0.3, size: 2, grav: -40 });
  }

  G.draw = (c, w, h, t) => {
    // speed streaks
    c.save(); c.globalCompositeOperation = 'lighter';
    c.beginPath();
    for (const s of streaks) {
      const y = ((s.o + scroll * s.v) % 1.2 - 0.1) * h;
      c.moveTo(s.x * w, y); c.lineTo(s.x * w, y + s.l * h);
    }
    c.lineWidth = 1.5; c.strokeStyle = rgba(pc, 0.12); c.stroke();
    c.restore();
    // drop zone line
    c.beginPath(); c.moveTo(0, top - 8); c.lineTo(w, top - 8);
    c.lineWidth = 1; c.strokeStyle = rgba(pc, 0.25); c.stroke();
    // incoming warnings
    for (const o of objs) {
      if (o.state !== 0) continue;
      const lead = o.t - time;
      if (lead > 0.5) break;
      const x = xpx(o.x), a = 1 - lead / 0.5, col = o.type === 'bomb' ? RED : AMBER;
      c.beginPath(); c.moveTo(x - 9, top - 2); c.lineTo(x + 9, top - 2); c.lineTo(x, top + 9); c.closePath();
      c.fillStyle = rgba(col, 0.25 + 0.65 * a); c.fill();
    }
    // landing shadows (aim guide)
    for (const o of objs) {
      if (o.state !== 1) continue;
      const x = xpx(o.x), a = clamp(o.p, 0, 1), col = o.type === 'bomb' ? RED : AMBER;
      c.beginPath(); c.moveTo(x - sz * 0.5 * a, catchY + 14); c.lineTo(x + sz * 0.5 * a, catchY + 14);
      c.lineWidth = 3; c.strokeStyle = rgba(col, 0.15 + 0.5 * a); c.stroke();
    }
    // catch rail
    if (c.setLineDash) c.setLineDash([6, 10]);
    c.beginPath(); c.moveTo(margin * 0.5, catchY + 14); c.lineTo(w - margin * 0.5, catchY + 14);
    c.lineWidth = 1; c.strokeStyle = rgba(pc, 0.3); c.stroke();
    if (c.setLineDash) c.setLineDash([]);
    // falling objects
    for (const o of objs) {
      if (o.state !== 1 && o.state !== 3 && o.state !== 5) continue;
      const x = xpx(o.x), y = ypx(o.p);
      if (o.type === 'crate') drawCrate(c, x, y, sz, o.rot);
      else drawBomb(c, x, y, sz, t);
    }
    // catcher (hover tray)
    const X = xpx(cx), Y = catchY, sq = 1 + squash * 0.25, col = hurt > 0 ? mix(pc, RED, hurt) : pc;
    c.save(); c.globalCompositeOperation = 'lighter';
    const fl = 0.7 + 0.3 * Math.sin(t * 40);
    for (const side of [-0.32, 0.32]) {
      const fx0 = X + side * cw;
      const gr = c.createLinearGradient(0, Y + 8, 0, Y + 8 + 46 * fl);
      gr.addColorStop(0, rgba(mix(col, WHITE, 0.5), 0.7)); gr.addColorStop(1, rgba(col, 0));
      c.fillStyle = gr;
      c.beginPath(); c.moveTo(fx0 - 9, Y + 8); c.lineTo(fx0 + 9, Y + 8); c.lineTo(fx0, Y + 8 + 46 * fl); c.closePath(); c.fill();
    }
    glowDot(c, X, Y, cw * 0.9, col, 0.3);
    c.restore();
    c.save(); c.translate(X, Y); c.scale(sq, 1 / sq);
    const hw = cw / 2;
    c.beginPath();
    c.moveTo(-hw, -12); c.lineTo(-hw + 6, -12); c.lineTo(-hw + 12, 0); c.lineTo(hw - 12, 0); c.lineTo(hw - 6, -12); c.lineTo(hw, -12);
    c.lineTo(hw - 10, 10); c.lineTo(-hw + 10, 10); c.closePath();
    c.fillStyle = 'rgb(10,14,30)'; c.fill();
    c.lineWidth = 2; c.strokeStyle = rgba(mix(col, WHITE, 0.3), 1); c.stroke();
    c.beginPath(); c.moveTo(-hw + 12, 0); c.lineTo(hw - 12, 0);
    c.lineWidth = 7; c.strokeStyle = rgba(col, 0.45); c.stroke();
    c.lineWidth = 2.5; c.strokeStyle = rgba(mix(col, WHITE, 0.7), 1); c.stroke();
    c.fillStyle = rgba(mix(col, WHITE, 0.6), 1);
    c.fillRect(-hw - 2, -15, 6, 6); c.fillRect(hw - 4, -15, 6, 6);
    c.restore();
  };
  return G;
}

// ---------------------------------------------------------------------------------------------
// Game 4: Code Lock (watch the pad flash, repeat it; rounds of 4, 5, 6)
// ---------------------------------------------------------------------------------------------
function codeGame({ rng, pc, sfx, fx }) {
  const G = { over: false };
  const R = CODE.rounds;
  let W = 0, H = 0, gx = 0, gy = 0, cell = 80, gap = 10, size = 240;
  const light = new Float32Array(9), tone = new Uint8Array(9);
  let r = 0, phase = 'idle', pattern = [], showIdx = -1, holdPad = -1, pt = 0, inIdx = 0, stepT = 0, label = 'CODE LOCK', labelCol = WHITE;
  const results = [];

  G.layout = (w, h) => {
    W = w; H = h;
    size = Math.max(150, Math.min(w * 0.84, h * 0.5, 430));
    cell = size / 3; gap = cell * 0.13;
    gx = (w - size) / 2; gy = h * 0.6 - size / 2;
  };
  const padCenter = (k) => [gx + (k % 3) * cell + cell / 2, gy + Math.floor(k / 3) * cell + cell / 2];

  function begin(k) {
    r = k; pattern = codePattern(rng, R[k]); phase = 'pre'; pt = 0; inIdx = 0; showIdx = -1; holdPad = -1;
    label = 'WATCH'; labelCol = WHITE;
  }
  function fail(msg, k) {
    results.push(inIdx);
    phase = 'result'; pt = 0; label = msg; labelCol = RED;
    sfx('miss'); fx.shake(12); fx.flash(RED, 0.22);
    const [x, y] = padCenter(k >= 0 ? k : pattern[inIdx]);
    fx.burst(x, y, 20, RED, { speed: 260, grav: 200 });
    // show the pad that was expected
    const want = pattern[inIdx];
    light[want] = 0.85; tone[want] = 1;
  }
  function press(k) {
    if (phase !== 'input' || k < 0 || k > 8) return;
    const [x, y] = padCenter(k);
    light[k] = 1;
    if (k === pattern[inIdx]) {
      tone[k] = 1; inIdx++; stepT = 0;
      sfx('hit'); fx.ring(x, y, pc, cell * 0.75, 0.35, 3); fx.burst(x, y, 10, pc, { speed: 220, grav: 0, life: 0.45 });
      if (inIdx >= pattern.length) {
        results.push(pattern.length);
        phase = 'result'; pt = 0; label = 'UNLOCKED'; labelCol = GREEN;
        sfx('good'); fx.flash(GREEN, 0.12); fx.shake(4);
        fx.burst(gx + size / 2, gy + size / 2, 44, GREEN, { speed: 520, grav: 160 });
        fx.ring(gx + size / 2, gy + size / 2, GREEN, size * 0.8, 0.55, 5);
        for (let i = 0; i < 9; i++) { light[i] = Math.max(light[i], 0.7); tone[i] = 3; }
      }
    } else {
      tone[k] = 2;
      fail('WRONG', k);
    }
  }

  G.start = () => begin(0);
  G.down = (x, y) => {
    // whole cells count, gutters included: forgiving for thumbs
    const col = Math.floor((x - gx) / cell), row = Math.floor((y - gy) / cell);
    if (col < 0 || col > 2 || row < 0 || row > 2) return;
    press(row * 3 + col);
  };
  G.key = (code, down, rep) => {
    if (!down || rep) return;
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (m) press(Number(m[1]) - 1);
  };
  G.update = (dt, playing) => {
    for (let k = 0; k < 9; k++) if (k !== holdPad) light[k] = Math.max(0, light[k] - dt * 3);
    if (!playing) return;
    pt += dt;
    if (phase === 'pre') {
      if (pt >= 0.45) { phase = 'show'; pt = 0; showIdx = -1; }
    } else if (phase === 'show') {
      const on = CODE.on[r], step = on + CODE.gap[r], idx = Math.floor(pt / step);
      if (idx >= pattern.length) {
        holdPad = -1;
        if (pt >= pattern.length * step + 0.12) { phase = 'input'; stepT = 0; label = 'REPEAT IT'; labelCol = pc; sfx('whoosh'); }
      } else {
        const k = pattern[idx];
        if (idx !== showIdx) {
          showIdx = idx;
          const [x, y] = padCenter(k);
          sfx('tick'); fx.ring(x, y, pc, cell * 0.7, on, 2);
        }
        if (pt - idx * step < on) { holdPad = k; light[k] = 1; tone[k] = 0; } else holdPad = -1;
      }
    } else if (phase === 'input') {
      stepT += dt;
      if (stepT > CODE.stepLimit + (inIdx === 0 ? CODE.firstStepExtra : 0)) fail('TOO SLOW', -1);
    } else if (phase === 'result') {
      if (pt >= 0.75) { if (r + 1 < R.length) begin(r + 1); else { phase = 'done'; G.over = true; } }
    }
  };
  G.progress = () => {
    if (phase === 'done') return 1;
    if (phase === 'idle') return 0;
    const len = pattern.length || 1;
    const f = phase === 'result' ? 1 : phase === 'input' ? 0.35 + 0.65 * (inIdx / len) : phase === 'show' ? 0.35 * clamp(showIdx / len, 0, 1) : 0;
    return (r + f) / R.length;
  };
  G.hud = () => `ROUND ${Math.min(r + 1, R.length)}/${R.length}`;
  G.score = () => codeScore(results, R);

  G.draw = (c, w, h, t) => {
    glowDot(c, gx + size / 2, gy + size / 2, size * 0.95, pc, 0.14);
    // panel
    c.beginPath(); rrect(c, gx - gap, gy - gap, size + gap * 2, size + gap * 2, cell * 0.22);
    c.fillStyle = 'rgba(6,9,22,0.7)'; c.fill();
    c.lineWidth = 1.5; c.strokeStyle = rgba(pc, 0.35); c.stroke();
    // pads
    for (let k = 0; k < 9; k++) {
      const col = k % 3, row = Math.floor(k / 3);
      const x = gx + col * cell + gap / 2, y = gy + row * cell + gap / 2, s = cell - gap;
      const L = light[k];
      const base = tone[k] === 2 ? RED : tone[k] === 3 ? GREEN : tone[k] === 1 ? mix(pc, WHITE, 0.35) : pc;
      if (L > 0.02) {
        c.save(); c.globalCompositeOperation = 'lighter';
        glowDot(c, x + s / 2, y + s / 2, s * 1.05, base, 0.6 * L);
        c.restore();
      }
      c.beginPath(); rrect(c, x, y, s, s, s * 0.18);
      c.fillStyle = rgba(base, 0.07 + 0.03 * Math.sin(t * 2 + k * 0.9) + 0.75 * L); c.fill();
      c.lineWidth = 2; c.strokeStyle = rgba(L > 0.3 ? mix(base, WHITE, 0.6) : base, 0.4 + 0.6 * L); c.stroke();
      // circuit detail
      const mx = x + s / 2, my = y + s / 2;
      c.beginPath(); c.arc(mx, my, s * 0.12, 0, TAU);
      c.moveTo(mx + s * 0.12, my); c.lineTo(mx + s * 0.3, my); c.lineTo(mx + s * 0.36, my - s * 0.08);
      c.moveTo(mx - s * 0.12, my); c.lineTo(mx - s * 0.3, my); c.lineTo(mx - s * 0.36, my + s * 0.08);
      c.lineWidth = 1.5; c.strokeStyle = rgba(WHITE, 0.14 + 0.7 * L); c.stroke();
      c.font = `700 ${Math.round(clamp(s * 0.14, 9, 13))}px Rajdhani, sans-serif`;
      c.textAlign = 'left'; c.textBaseline = 'top'; c.fillStyle = rgba(WHITE, 0.22);
      c.fillText(String(k + 1), x + s * 0.09, y + s * 0.07);
    }
    // label
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const ls = Math.round(clamp(w * 0.065, 20, 32));
    c.font = `800 ${ls}px Orbitron, sans-serif`;
    c.shadowColor = rgba(labelCol, 0.9); c.shadowBlur = 14;
    c.fillStyle = rgba(mix(labelCol, WHITE, 0.4), phase === 'show' || phase === 'pre' ? 0.75 + 0.25 * Math.sin(t * 8) : 1);
    c.fillText(label, w / 2, gy - gap - ls * 2.1);
    c.shadowBlur = 0;
    // step dots
    const len = pattern.length || R[0];
    const done = phase === 'show' ? Math.max(0, showIdx + 1) : phase === 'input' || phase === 'result' ? inIdx : 0;
    for (let k = 0; k < len; k++) {
      const dx = w / 2 + (k - (len - 1) / 2) * 20, dy = gy - gap - ls * 0.8;
      c.beginPath(); c.arc(dx, dy, 5, 0, TAU);
      if (k < done) { c.fillStyle = rgba(phase === 'show' ? WHITE : pc, 1); c.fill(); }
      else { c.lineWidth = 1.5; c.strokeStyle = rgba(WHITE, 0.35); c.stroke(); }
    }
    // step timer
    if (phase === 'input') {
      const lim = CODE.stepLimit + (inIdx === 0 ? CODE.firstStepExtra : 0), k = clamp(1 - stepT / lim, 0, 1);
      const bw = size * k, by = gy + size + gap + 14;
      c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(gx, by, size, 4);
      c.fillStyle = rgba(k < 0.3 ? RED : pc, 0.9); c.fillRect(gx + (size - bw) / 2, by, bw, 4);
    }
  };
  return G;
}

const GAMES = { hack: hackGame, rally: rallyGame, cargo: cargoGame, code: codeGame };

// ---------------------------------------------------------------------------------------------
// Shell: overlay DOM, title card, countdown, loop, input, splash, cleanup
// ---------------------------------------------------------------------------------------------
function ensureStyles(doc) {
  try {
    const links = doc.querySelectorAll ? doc.querySelectorAll('link[rel="stylesheet"]') : [];
    for (const l of links) if (/minigames\.css(\?|$)/.test(l.getAttribute('href') || '')) return;
    if (doc.getElementById && doc.getElementById('mg-css')) return;
    const link = doc.createElement('link');
    link.id = 'mg-css'; link.rel = 'stylesheet';
    link.href = new URL('../css/minigames.css', import.meta.url).href;
    (doc.head || doc.body).appendChild(link);
  } catch { /* styles are a nicety; the game still runs */ }
}

function el(doc, tag, cls, text) {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const KEYS = new Set(['Space', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD']);
for (let i = 1; i <= 9; i++) { KEYS.add('Digit' + i); KEYS.add('Numpad' + i); }
function keyCode(e) {
  if (e.code) return e.code;
  const k = e.key;
  if (k === ' ' || k === 'Spacebar') return 'Space';
  if (/^[1-9]$/.test(k)) return 'Digit' + k;
  if (k === 'a' || k === 'A') return 'KeyA';
  if (k === 'd' || k === 'D') return 'KeyD';
  return k || '';
}

export function playMinigame(kind, opts = {}) {
  return new Promise((resolve) => {
    const offs = [];
    let rafId = 0, rafIsTimer = false, dead = false, settled = false, teardown = () => {};
    const S = {
      on(target, type, fn, o) {
        if (!target || !target.addEventListener) return;
        target.addEventListener(type, fn, o);
        offs.push(() => target.removeEventListener(type, fn, o));
      },
      raf(fn) {
        if (dead) return;
        if (typeof requestAnimationFrame === 'function') { rafIsTimer = false; rafId = requestAnimationFrame(fn); }
        else { rafIsTimer = true; rafId = setTimeout(() => fn(perfNow()), 16); }
      },
      get dead() { return dead; },
    };
    const finish = (score) => {
      if (settled) return;
      settled = true; dead = true;
      for (const off of offs) { try { off(); } catch { /* ignore */ } }
      offs.length = 0;
      try { if (rafId) (rafIsTimer ? clearTimeout : cancelAnimationFrame)(rafId); } catch { /* ignore */ }
      try { teardown(); } catch { /* ignore */ }
      resolve(toScore(score));
    };
    try {
      teardown = run(kind, opts || {}, S, finish) || teardown;
    } catch (err) {
      try { console.error('[minigames] failed to start', err); } catch { /* ignore */ }
      finish(50);
    }
  });
}

function run(kindIn, opts, S, finish) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc || !doc.createElement) { setTimeout(() => finish(50), 0); return null; }
  const kind = GAMES[kindIn] ? kindIn : 'hack';
  if (!GAMES[kindIn]) { try { console.warn('[minigames] unknown kind', kindIn, '- playing hack'); } catch { /* ignore */ } }
  const meta = MINIGAMES.find((m) => m.id === kind) || { name: kind, how: '' };
  const player = opts.player || { name: 'You', color: '#29e7ff' };
  const opp = opts.opponent || null;
  const pc = hexToRgb(player.color);
  const oc = opp ? hexToRgb(opp.color) : [150, 162, 186];
  const sfx = (n) => { try { if (typeof opts.sfx === 'function') opts.sfx(n); } catch { /* ignore */ } };
  const rng = mulberry32(hashSeed(opts.seed));
  let reduced = false;
  try { reduced = !!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { /* ignore */ }
  const win = typeof window !== 'undefined' ? window : null;

  ensureStyles(doc);
  let root = opts.root, ownRoot = false;
  if (!root || typeof root.appendChild !== 'function') {
    root = el(doc, 'div');
    root.style.cssText = 'position:fixed;inset:0;z-index:9000';
    (doc.body || doc.documentElement).appendChild(root);
    ownRoot = true;
  }

  // ---- DOM
  const wrap = el(doc, 'div', `mg mg-${kind}`);
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-label', `${meta.name} mini game`);
  const st = wrap.style;
  st.setProperty('--c', `rgb(${pc.join(',')})`);
  st.setProperty('--cg', rgba(pc, 0.6));
  st.setProperty('--cs', rgba(pc, 0.16));
  st.setProperty('--o', `rgb(${oc.join(',')})`);
  st.setProperty('--og', rgba(oc, 0.6));
  st.setProperty('--os', rgba(oc, 0.16));

  const canvas = el(doc, 'canvas', 'mg-canvas');
  wrap.appendChild(canvas);

  const hud = el(doc, 'div', 'mg-hud');
  const hudL = el(doc, 'div', 'mg-hud-l');
  hudL.appendChild(el(doc, 'div', 'mg-hud-n', meta.name));
  const hudVs = el(doc, 'div', 'mg-hud-vs');
  hudVs.appendChild(el(doc, 'span', 'p', player.name || 'You'));
  hudVs.appendChild(el(doc, 'b', '', ' vs '));
  hudVs.appendChild(el(doc, 'span', 'o', opp ? opp.name || 'Rival' : 'Local resistance'));
  hudL.appendChild(hudVs);
  const hudR = el(doc, 'div', 'mg-hud-r', '');
  hud.appendChild(hudL); hud.appendChild(hudR);
  wrap.appendChild(hud);
  const bar = el(doc, 'div', 'mg-bar');
  const barFill = el(doc, 'i');
  bar.appendChild(barFill);
  wrap.appendChild(bar);

  const cardLayer = el(doc, 'div', 'mg-layer');
  const card = el(doc, 'div', 'mg-card');
  card.appendChild(el(doc, 'div', 'mg-kicker', opp ? 'DUEL' : 'CONTESTED MOVE'));
  card.appendChild(el(doc, 'div', 'mg-title', meta.name));
  card.appendChild(el(doc, 'div', 'mg-how', meta.how));
  card.appendChild(el(doc, 'div', 'mg-ctrl', CONTROLS[kind]));
  const vs = el(doc, 'div', 'mg-vs');
  vs.appendChild(el(doc, 'span', 'p', player.name || 'You'));
  vs.appendChild(el(doc, 'b', '', 'VS'));
  vs.appendChild(el(doc, 'span', 'o', opp ? opp.name || 'Rival' : 'Local resistance'));
  card.appendChild(vs);
  card.appendChild(el(doc, 'div', 'mg-tap', 'Tap to start'));
  const auto = el(doc, 'div', 'mg-auto');
  auto.appendChild(el(doc, 'i'));
  card.appendChild(auto);
  cardLayer.appendChild(card);
  wrap.appendChild(cardLayer);

  const count = el(doc, 'div', 'mg-count', '');
  wrap.appendChild(count);

  const splash = el(doc, 'div', 'mg-splash');
  splash.appendChild(el(doc, 'div', 'mg-splash-l', 'SCORE'));
  const splashScore = el(doc, 'div', 'mg-splash-s', '0');
  splash.appendChild(splashScore);
  const splashVerdict = el(doc, 'div', 'mg-splash-v', '');
  splash.appendChild(splashVerdict);
  wrap.appendChild(splash);

  root.appendChild(wrap);

  const c = canvas.getContext ? canvas.getContext('2d') : null;
  if (!c) { try { console.warn('[minigames] no 2D canvas'); } catch { /* ignore */ } }

  const fx = new FX(reduced);
  const G = GAMES[kind]({ rng, pc, sfx, fx });

  // ---- sizing
  let W = 0, H = 0, dpr = 1, grid = null;
  function buildGrid() {
    grid = null;
    if (!c || W < 2 || H < 2) return;
    try {
      const g = doc.createElement('canvas');
      g.width = Math.round(W * dpr); g.height = Math.round(H * dpr);
      const gc = g.getContext('2d');
      if (!gc) return;
      gc.setTransform(dpr, 0, 0, dpr, 0, 0);
      const step = 34;
      gc.beginPath();
      for (let x = (W / 2) % step; x < W; x += step) { gc.moveTo(x, 0); gc.lineTo(x, H); }
      for (let y = (H / 2) % step; y < H; y += step) { gc.moveTo(0, y); gc.lineTo(W, y); }
      gc.lineWidth = 1; gc.strokeStyle = rgba(pc, 0.06); gc.stroke();
      const v = gc.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.25, W / 2, H * 0.5, Math.max(W, H) * 0.8);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
      gc.fillStyle = v; gc.fillRect(0, 0, W, H);
      grid = g;
    } catch { grid = null; }
  }
  function resize() {
    let w = wrap.clientWidth || root.clientWidth || (win && win.innerWidth) || 360;
    let h = wrap.clientHeight || root.clientHeight || (win && win.innerHeight) || 640;
    const d = Math.min(2, Math.max(1, (win && win.devicePixelRatio) || 1));
    if (w === W && h === H && d === dpr) return;
    W = w; H = h; dpr = d;
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    G.layout(W, H);
    buildGrid();
  }
  resize();
  S.on(win, 'resize', resize);
  S.on(win, 'orientationchange', resize);
  let ro = null;
  try { if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => resize()); ro.observe(wrap); } } catch { ro = null; }

  // ---- clock + scheduler (game clock, so pausing freezes everything)
  let state = 'title', t = 0, last = 0, splashAt = -1, finalScore = 0, splashSoundDone = false;
  const jobs = [];
  const at = (delay, fn) => jobs.push({ at: t + delay, fn });
  const isPaused = () => {
    try { return !!(doc.querySelector && doc.querySelector('.bc-root.bc-open')); } catch { return false; }
  };

  sfx('whoosh');
  at(2.5, () => startCountdown());

  function showCount(text, go) {
    count.textContent = text;
    count.className = 'mg-count';
    void count.offsetWidth; // restart the CSS animation
    count.className = go ? 'mg-count on go' : 'mg-count on';
  }
  function startCountdown() {
    if (state !== 'title') return;
    state = 'count';
    card.classList.add('out');
    sfx('whoosh');
    at(0.35, () => { showCount('3'); sfx('tick'); });
    at(1.0, () => { showCount('2'); sfx('tick'); });
    at(1.65, () => { showCount('1'); sfx('tick'); });
    at(2.3, () => { showCount('GO!', true); sfx('go'); state = 'play'; G.start(); });
  }
  function endGame() {
    state = 'end';
    finalScore = toScore(G.score());
    at(0.35, () => {
      splashAt = t;
      const vcol = finalScore >= 85 ? GREEN : finalScore >= 62 ? mix(pc, WHITE, 0.25) : finalScore >= 40 ? AMBER : RED;
      st.setProperty('--v', `rgb(${vcol.join(',')})`);
      st.setProperty('--vg', rgba(vcol, 0.65));
      splashVerdict.textContent = verdict(kind, finalScore);
      splash.classList.add('on');
      sfx('whoosh');
    });
    at(0.35 + 1.75, () => wrap.classList.add('out'));
    at(0.35 + 2.05, () => finish(finalScore));
  }

  // ---- input
  const pos = (e) => {
    const r = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const nop = (e) => { if (e.cancelable) e.preventDefault(); };
  S.on(wrap, 'pointerdown', (e) => {
    if (e.cancelable) e.preventDefault();
    if (state === 'title') { startCountdown(); return; }
    if (state !== 'play' || isPaused()) return;
    try { if (e.pointerType !== 'touch' && wrap.setPointerCapture) wrap.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const [x, y] = pos(e);
    if (G.down) G.down(x, y);
  }, { passive: false });
  S.on(wrap, 'pointermove', (e) => {
    if (state !== 'play' || !G.move) return;
    const [x, y] = pos(e);
    G.move(x, y);
  });
  for (const type of ['touchstart', 'touchmove', 'touchend', 'gesturestart', 'dblclick', 'contextmenu', 'wheel']) S.on(wrap, type, nop, { passive: false });

  const typing = (e) => {
    const tg = e.target;
    if (!tg || tg === win || tg === doc || tg === doc.body) return false;
    const tag = (tg.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!tg.isContentEditable;
  };
  const onKey = (down) => (e) => {
    if (typing(e) || isPaused()) return;
    const code = keyCode(e);
    if (!KEYS.has(code)) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    if (down && state === 'title' && (code === 'Space' || code === 'Enter')) { if (!e.repeat) startCountdown(); return; }
    if (state === 'play' && G.key) G.key(code, down, !!e.repeat);
  };
  S.on(win, 'keydown', onKey(true), true);
  S.on(win, 'keyup', onKey(false), true);
  S.on(win, 'blur', () => { if (G.blur) G.blur(); });

  // ---- loop
  let hudText = '', barK = -1;
  function frame(now) {
    if (S.dead) return;
    S.raf(frame);
    const tn = Number.isFinite(now) ? now : perfNow();
    let dt = last ? (tn - last) / 1000 : 1 / 60;
    last = tn;
    dt = clamp(dt, 0, 0.05);
    if (isPaused()) return;
    t += dt;
    try {
      for (let i = 0; i < jobs.length; i++) {
        if (jobs[i].at <= t) { const j = jobs[i]; jobs.splice(i--, 1); j.fn(); if (S.dead) return; }
      }
      G.update(dt, state === 'play');
      if (state === 'play' && G.over) endGame();
      fx.update(dt);
      if (c) render();
      const ht = state === 'title' ? '' : G.hud();
      if (ht !== hudText) { hudText = ht; hudR.textContent = ht; }
      const bk = Math.round((state === 'end' ? 1 : G.progress()) * 400) / 400;
      if (bk !== barK) { barK = bk; barFill.style.transform = `scaleX(${bk})`; }
      if (splashAt >= 0) {
        const k = easeOut((t - splashAt) / 0.6);
        splashScore.textContent = String(Math.round(finalScore * k));
        if (k >= 1 && !splashSoundDone) {
          splashSoundDone = true;
          sfx(finalScore >= 62 ? 'win' : finalScore >= 40 ? 'good' : 'bad');
          if (finalScore >= 62) {
            fx.burst(W / 2, H * 0.45, 60, pc, { speed: 620, kind: 1, grav: 500, size: 5, life: 1.4 });
            fx.burst(W / 2, H * 0.45, 30, WHITE, { speed: 420, grav: 200, size: 3, life: 0.9 });
          }
          fx.shake(finalScore >= 85 ? 10 : 4);
        }
      }
    } catch (err) {
      try { console.error('[minigames] crashed mid-game', err); } catch { /* ignore */ }
      let s = 50;
      try { if (state === 'play' || state === 'end') s = G.score(); } catch { /* ignore */ }
      finish(s);
    }
  }
  function render() {
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, W, H);
    if (grid) c.drawImage(grid, 0, 0, W, H);
    if (fx.shakeA > 0.3) c.translate((Math.random() - 0.5) * fx.shakeA, (Math.random() - 0.5) * fx.shakeA);
    c.save();
    G.draw(c, W, H, t);
    c.restore();
    fx.draw(c);
    if (fx.flashA > 0.01) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = rgba(fx.flashC, fx.flashA);
      c.fillRect(0, 0, W, H);
    }
  }
  S.raf(frame);

  return () => {
    try { if (ro) ro.disconnect(); } catch { /* ignore */ }
    try { wrap.remove ? wrap.remove() : wrap.parentNode && wrap.parentNode.removeChild(wrap); } catch { /* ignore */ }
    if (ownRoot) { try { root.remove(); } catch { /* ignore */ } }
  };
}

// Test hook (Node checks only; not part of the contract).
export const _internals = { GAMES, FX };
