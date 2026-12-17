// Bot brains: grab cores, run them to the Titan's feet, rob people, dodge attacks.
import { R } from './world.js';

const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

export function botControl(p, game, dt) {
  const b = p.bot;
  if (!b.init) Object.assign(b, { init: true, skill: rand(0.72, 0.93), aggro: rand(0.3, 1), think: 0, target: null, waves: new WeakMap(), stuck: 0, hold: 0, lroll: null, patience: rand(0.6, 1.4) });
  const ctl = { x: 0, z: 0, jump: false, jumpEdge: false, shove: false, shoveEdge: false };
  if (p.dead || p.stun > 0 || !game.controlsOn) return ctl;
  const titan = game.titan, pos = p.pos;
  const dist = (a, c) => Math.hypot(a.x - c.x, a.z - c.z);
  let goal = null;

  // ---- pick what to do
  if (p.carry) {
    let best = null, bd = 1e9;
    for (const f of game.feet) { const d = dist(pos, f); if (d < bd) { bd = d; best = f; } }
    goal = best;
    // sometimes lob it in from range
    if (best && bd > 3.6 && bd < 7.5 && p.cool <= 0 && Math.random() < dt * 0.9 * b.skill) {
      const dx = best.x - pos.x, dz = best.z - pos.z, l = Math.hypot(dx, dz);
      ctl.x = dx / l; ctl.z = dz / l; ctl.shoveEdge = ctl.shove = true; return ctl;
    }
  } else {
    b.think -= dt;
    if (b.think <= 0 || !validTarget(b.target, p)) {
      b.think = rand(0.35, 0.8);
      let best = null, bs = -1;
      for (const c of game.cores) {
        if (c.state !== 'ground' && !(c.state === 'thrown' && c.thrower !== p)) continue;
        const d = dist(pos, c.pos), s = 3.2 / (d + 2) * (c.pos.y > 0.5 ? 0.8 : 1);
        if (s > bs) { bs = s; best = { kind: 'core', ref: c }; }
      }
      for (const o of game.players) {
        if (o === p || o.dead) continue;
        const d = dist(pos, o.pos);
        const s = (o.carry ? 2.6 : 0) * b.aggro / (d + 2) + (o.coins > 8 ? 0.25 * b.aggro * o.coins / 40 / (d + 3) : 0);
        if (s > bs) { bs = s; best = { kind: 'player', ref: o }; }
      }
      for (const c of game.coins) {
        if (c.t < 0.3) continue;
        const d = dist(pos, c.pos), s = 1.1 / (d + 1.2);
        if (s > bs) { bs = s; best = { kind: 'coin', ref: c }; }
      }
      b.target = best;
    }
    if (b.target) goal = b.target.ref.pos;
  }

  // ---- steering
  let mx = 0, mz = 0;
  if (goal) { const dx = goal.x - pos.x, dz = goal.z - pos.z, l = Math.hypot(dx, dz); if (l > 0.3) { mx = dx / l; mz = dz / l; } }
  else { mx = -pos.x / (Math.hypot(pos.x, pos.z) + 1); mz = -pos.z / (Math.hypot(pos.x, pos.z) + 1); }
  const flee = (x, z, r, w) => { const dx = pos.x - x, dz = pos.z - z, d = Math.hypot(dx, dz); if (d < r) { const k = w * (1 - d / r) + 0.6; mx += dx / (d || 1) * k * 2; mz += dz / (d || 1) * k * 2; } };
  const a = titan.attack;
  if (a && a.kind === 'punch') for (let i = a.fired; i < a.targets.length; i++) flee(a.targets[i].aim.x, a.targets[i].aim.z, 3.6, 3 * b.skill);
  for (const o of titan.orbs) flee(o.to.x, o.to.z, 3.6, 3 * b.skill);
  if (a && a.kind === 'stomp' && !a.landed) flee(titan.pos.x, titan.pos.z, 5.8, 2 * b.skill);
  if (!p.carry) flee(titan.pos.x, titan.pos.z, 2.8, 1);
  const r = Math.hypot(pos.x, pos.z);
  if (r > R - 2.4) { const k = (r - (R - 2.4)) * 1.6; mx -= pos.x / r * k; mz -= pos.z / r * k; }
  const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  ctl.x = mx; ctl.z = mz;

  // ---- jumps
  let jump = false;
  for (const w of titan.waves) {
    const gap = Math.hypot(pos.x - w.x, pos.z - w.z) - w.r;
    if (gap > 0.1 && gap < 1.5) { if (!b.waves.has(w)) b.waves.set(w, Math.random() < b.skill); if (b.waves.get(w)) jump = true; }
  }
  if (a && a.kind === 'laser' && a.on) {
    const pa = Math.atan2(pos.z - titan.pos.z, pos.x - titan.pos.x);
    let diff = ((pa - a.ang) * a.dir) % TAU; if (diff < 0) diff += TAU;
    const tt = diff / a.speed;
    const pass = Math.floor((a.swept + diff) / TAU);
    if (!b.lroll || b.lroll.a !== a || b.lroll.pass !== pass) b.lroll = { a, pass, ok: Math.random() < b.skill };
    if (tt < 0.16 && b.lroll.ok) jump = true;
  }
  // climb onto a raised platform when the goal is up there
  if (goal && goal.y > 0.6 && p.grounded && p.pos.y < 0.5) {
    for (const pl of game.world.plats) if (Math.hypot(goal.x - pl.x, goal.z - pl.z) < pl.r && Math.hypot(pos.x - pl.x, pos.z - pl.z) < pl.r + 1.2) jump = true;
  }
  // unstick
  const hs = Math.hypot(p.vel.x, p.vel.z);
  if (ml > 0.5 && hs < 1.2 && p.grounded) b.stuck += dt; else b.stuck = 0;
  if (b.stuck > 0.5) { jump = true; b.stuck = 0; }
  if (jump && p.grounded) { ctl.jumpEdge = true; b.hold = 0.35; }
  if (b.hold > 0) { b.hold -= dt; ctl.jump = true; }

  // ---- shoves
  if (!p.carry && p.cool <= 0) {
    for (const o of game.players) {
      if (o === p || o.dead || o.inv > 0) continue;
      const dx = o.pos.x - pos.x, dz = o.pos.z - pos.z, d = Math.hypot(dx, dz);
      if (d < 2.8 && Math.abs(o.pos.y - pos.y) < 1) {
        const want = o.carry ? 6 : (o.coins > 3 ? 1.6 * b.aggro : 0.4 * b.aggro);
        if (Math.random() < dt * want) { ctl.x = dx / d; ctl.z = dz / d; ctl.shoveEdge = ctl.shove = true; break; }
      }
    }
  }
  return ctl;
}

function validTarget(t, p) {
  if (!t) return false;
  if (t.kind === 'core') return t.ref.state === 'ground' || (t.ref.state === 'thrown' && t.ref.thrower !== p);
  if (t.kind === 'coin') return !t.ref.gone;
  if (t.kind === 'player') return !t.ref.dead;
  return false;
}
