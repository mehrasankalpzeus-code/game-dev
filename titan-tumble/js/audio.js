// Sound effects (Kenney CC0 samples) plus a small synthesized music loop.
import { A } from './assets.js';

let master, sfxBus, musicBus, muted = false;
try { muted = localStorage.getItem('tt-muted') === '1'; } catch (e) {}

export function initAudio() {
  const ctx = A.ctx;
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = 0.32; musicBus.connect(master);
}
export function resumeAudio() { if (A.ctx.state !== 'running') A.ctx.resume().catch(() => {}); }
export function isMuted() { return muted; }
export function setMuted(m) {
  muted = m; try { localStorage.setItem('tt-muted', m ? '1' : '0'); } catch (e) {}
  if (master) master.gain.setTargetAtTime(m ? 0 : 0.9, A.ctx.currentTime, 0.05);
}

const last = {};
export function sfx(name, { vol = 1, rate = 1, jitter = 0.08, gap = 0.04 } = {}) {
  const buf = A.buffers[name]; if (!buf || !sfxBus) return;
  const t = A.ctx.currentTime;
  if (last[name] && t - last[name] < gap) return; last[name] = t;
  const s = A.ctx.createBufferSource(); s.buffer = buf;
  s.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter);
  const g = A.ctx.createGain(); g.gain.value = vol;
  s.connect(g).connect(sfxBus); s.start();
}

function noiseBuf() {
  if (noiseBuf.b) return noiseBuf.b;
  const ctx = A.ctx, b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return (noiseBuf.b = b);
}

// Deep robot roar: detuned saws sweeping down + filtered noise.
export function roar(len = 1.4, pitch = 1) {
  if (!sfxBus) return; const ctx = A.ctx, t = ctx.currentTime;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.55, t + 0.08); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.exponentialRampToValueAtTime(200, t + len);
  g.connect(sfxBus); f.connect(g);
  for (const d of [-9, 0, 7]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(95 * pitch, t); o.frequency.exponentialRampToValueAtTime(38 * pitch, t + len); o.detune.value = d * 10;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 23; lg.gain.value = 9; lfo.connect(lg).connect(o.frequency); lfo.start(t); lfo.stop(t + len);
    o.connect(f); o.start(t); o.stop(t + len);
  }
  const n = ctx.createBufferSource(); n.buffer = noiseBuf(); const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 500; const ng = ctx.createGain(); ng.gain.value = 0.4;
  n.connect(nf).connect(ng).connect(f); n.start(t); n.stop(t + len);
}

// Low boom for heavy impacts.
export function boom(vol = 1) {
  if (!sfxBus) return; const ctx = A.ctx, t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.6);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.9 * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
  o.connect(g).connect(sfxBus); o.start(t); o.stop(t + 0.7);
  const n = ctx.createBufferSource(); n.buffer = noiseBuf(); const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.setValueAtTime(900, t); nf.frequency.exponentialRampToValueAtTime(80, t + 0.5);
  const ng = ctx.createGain(); ng.gain.setValueAtTime(0.6 * vol, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  n.connect(nf).connect(ng).connect(sfxBus); n.start(t); n.stop(t + 0.5);
}

// Rising charge whine (laser / plasma wind-up).
export function charge(len = 1.2) {
  if (!sfxBus) return; const ctx = A.ctx, t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(1400, t + len);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(0.12, t + len * 0.8); g.gain.linearRampToValueAtTime(0, t + len);
  o.connect(f).connect(g).connect(sfxBus); o.start(t); o.stop(t + len);
}

// Laser hum that lasts `len` seconds.
export function laserHum(len = 3) {
  if (!sfxBus) return; const ctx = A.ctx, t = ctx.currentTime;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.1); g.gain.setValueAtTime(0.16, t + len - 0.2); g.gain.linearRampToValueAtTime(0, t + len);
  g.connect(sfxBus);
  for (const fr of [110, 220.6, 331]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; o.connect(f).connect(g); o.start(t); o.stop(t + len); }
}

// Zap for core deliveries.
export function zap() {
  if (!sfxBus) return; const ctx = A.ctx, t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(1200, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.45);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
  o.connect(g).connect(sfxBus); o.start(t); o.stop(t + 0.5);
}

export function fanfare() {
  if (!sfxBus) return; const ctx = A.ctx, t = ctx.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
    const g = ctx.createGain(); const st = t + i * 0.12; g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(0.25, st + 0.02); g.gain.exponentialRampToValueAtTime(0.001, st + (i === 3 ? 1.2 : 0.3));
    o.connect(g).connect(sfxBus); o.start(st); o.stop(st + 1.3);
  });
}

// ---------- Music: a small step sequencer ----------
// Am - F - C - G, 124 bpm. mode 'menu' = pads and arp, 'fight' = full band, 'rage' = faster hats.
const BPM = 124, STEP = 60 / BPM / 4;
const ROOTS = [57, 53, 48, 55]; // A3 F3 C3 G3
const CHORDS = [[0, 3, 7], [0, 4, 7], [0, 4, 7], [0, 4, 7]];
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
let seq = null;

export function music(mode) {
  if (!musicBus) return;
  if (!seq) { seq = { step: 0, next: A.ctx.currentTime + 0.1, mode }; setInterval(schedule, 50); }
  seq.mode = mode;
}
function schedule() {
  if (!seq || seq.mode === 'off') { if (seq) seq.next = A.ctx.currentTime + 0.1; return; }
  const ctx = A.ctx;
  if (seq.next < ctx.currentTime - 0.2) seq.next = ctx.currentTime + 0.05;
  while (seq.next < ctx.currentTime + 0.15) { playStep(seq.step, seq.next, seq.mode); seq.step = (seq.step + 1) % 64; seq.next += STEP; }
}
function playStep(s, t, mode) {
  const bar = Math.floor(s / 16), b = s % 16, root = ROOTS[bar], ch = CHORDS[bar];
  const fight = mode !== 'menu';
  if (b === 0) pad(root, ch, t, STEP * 16, fight ? 0.05 : 0.08);
  const arp = [0, 1, 2, 1, 2, 0, 2, 1];
  if (b % 2 === 0 || mode === 'rage') pluck(mtof(root + 12 + ch[arp[(b >> (mode === 'rage' ? 0 : 1)) % 8]] + (b > 11 ? 12 : 0)), t, fight ? 0.07 : 0.06);
  if (!fight) return;
  if (b % 4 === 0) kick(t);
  if (b === 4 || b === 12) clap(t);
  if (b % 2 === 1 || mode === 'rage') hat(t, b % 4 === 2 ? 0.05 : 0.03);
  if ([0, 3, 6, 8, 10, 14].includes(b)) bass(mtof(root - 12 + (b === 14 ? 7 : 0)), t);
}
function env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + d); }
function kick(t) { const ctx = A.ctx, o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); env(g, t, 0.002, 0.9, 0.25); o.connect(g).connect(musicBus); o.start(t); o.stop(t + 0.3); }
function clap(t) { const ctx = A.ctx, n = ctx.createBufferSource(); n.buffer = noiseBuf(); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.8; const g = ctx.createGain(); env(g, t, 0.002, 0.45, 0.18); n.connect(f).connect(g).connect(musicBus); n.start(t, Math.random() * 0.5); n.stop(t + 0.2); }
function hat(t, v) { const ctx = A.ctx, n = ctx.createBufferSource(); n.buffer = noiseBuf(); const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000; const g = ctx.createGain(); env(g, t, 0.001, v * 3, 0.05); n.connect(f).connect(g).connect(musicBus); n.start(t, Math.random() * 0.5); n.stop(t + 0.06); }
function bass(fr, t) { const ctx = A.ctx, o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(160, t + 0.2); const g = ctx.createGain(); env(g, t, 0.005, 0.35, 0.22); o.connect(f).connect(g).connect(musicBus); o.start(t); o.stop(t + 0.25); }
function pluck(fr, t, v) { const ctx = A.ctx, o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = fr; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(400, t + 0.15); const g = ctx.createGain(); env(g, t, 0.003, v, 0.2); o.connect(f).connect(g).connect(musicBus); o.start(t); o.stop(t + 0.22); }
function pad(root, ch, t, len, v) {
  const ctx = A.ctx, g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.6); g.gain.setValueAtTime(v, t + len - 0.4); g.gain.linearRampToValueAtTime(0, t + len);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1200; f.connect(g).connect(musicBus);
  for (const iv of ch) for (const d of [-6, 6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(root + iv); o.detune.value = d; o.connect(f); o.start(t); o.stop(t + len + 0.05); }
}
