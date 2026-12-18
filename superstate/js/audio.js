// SUPERSTATE audio: every sound is synthesized with WebAudio, no files.
// audio.init() must run from a user gesture. Everything no-ops safely before init
// or where AudioContext is missing.

const STORE_KEY = 'superstate.sound';

let ctx = null;
let master = null, sfxBus = null, musicBus = null, reverb = null, noiseBuf = null;
let enabled = readPref();
let wantedStyle;           // undefined = never asked; null = title theme; false = silence
let current = null;        // active music player
let timer = null;

function readPref() {
  try { return localStorage.getItem(STORE_KEY) !== 'off'; } catch { return true; }
}
function writePref(v) {
  try { localStorage.setItem(STORE_KEY, v ? 'on' : 'off'); } catch { /* private mode */ }
}

const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[(Math.random() * arr.length) | 0];

// ---------- building blocks ----------

function makeNoise() {
  const len = ctx.sampleRate | 0;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function makeImpulse(seconds) {
  const len = (ctx.sampleRate * seconds) | 0;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
  }
  return buf;
}

// Percussive / plucked oscillator note with exponential decay.
function voice({ type = 'sine', f, t, a = 0.005, d = 0.3, v = 0.2, dest, detune = 0, to = null, lp = null, q = 0.7, send = null }) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + a + d);
  if (detune) o.detune.value = detune;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  let node = o, fl = null;
  if (lp) {
    fl = ctx.createBiquadFilter();
    fl.type = 'lowpass'; fl.frequency.value = lp; fl.Q.value = q;
    o.connect(fl); node = fl;
  }
  node.connect(g);
  g.connect(dest);
  if (send) g.connect(send);
  o.start(t);
  o.stop(t + a + d + 0.05);
  o.onended = () => { g.disconnect(); if (fl) fl.disconnect(); };
}

// Sustained note: linear attack, hold, release.
function pad({ type = 'sawtooth', f, t, dur, a = 1, r = 1.2, v = 0.03, dest, detune = 0, lp = 1200, send = null }) {
  const o = ctx.createOscillator();
  o.type = type; o.frequency.value = f; o.detune.value = detune;
  const fl = ctx.createBiquadFilter();
  fl.type = 'lowpass'; fl.frequency.value = lp; fl.Q.value = 0.5;
  const g = ctx.createGain();
  const end = t + Math.max(dur, a + 0.05);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(v, t + a);
  g.gain.setValueAtTime(v, end);
  g.gain.linearRampToValueAtTime(0, end + r);
  o.connect(fl); fl.connect(g); g.connect(dest);
  if (send) g.connect(send);
  o.start(t); o.stop(end + r + 0.05);
  o.onended = () => { g.disconnect(); fl.disconnect(); };
}

function noise({ t, d = 0.1, a = 0.002, v = 0.1, dest, type = 'highpass', f = 3000, to = null, q = 0.8, send = null }) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const fl = ctx.createBiquadFilter();
  fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
  if (to) fl.frequency.exponentialRampToValueAtTime(to, t + a + d);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  s.connect(fl); fl.connect(g); g.connect(dest);
  if (send) g.connect(send);
  s.start(t, Math.random() * 0.5);
  s.stop(t + a + d + 0.05);
  s.onended = () => { g.disconnect(); fl.disconnect(); };
}

// ---------- sound effects ----------

const SFX = {
  click(t, o) {
    voice({ f: 1800, to: 900, t, d: 0.04, v: 0.12, dest: o });
    noise({ t, d: 0.02, v: 0.03, f: 5000, dest: o });
  },
  select(t, o) {
    voice({ type: 'triangle', f: 660, t, d: 0.1, v: 0.13, dest: o });
    voice({ type: 'triangle', f: 990, t: t + 0.06, d: 0.16, v: 0.13, dest: o });
  },
  build(t, o) {
    voice({ type: 'square', f: 110, to: 60, t, d: 0.16, v: 0.2, lp: 700, dest: o });
    noise({ t, d: 0.08, v: 0.08, type: 'lowpass', f: 1200, dest: o });
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      voice({ type: 'triangle', f, t: t + 0.1 + i * 0.07, d: 0.22, v: 0.1, dest: o }));
  },
  claim(t, o) {
    voice({ type: 'sawtooth', f: 330, to: 660, t, a: 0.02, d: 0.25, v: 0.09, lp: 2200, dest: o });
    voice({ f: 1318.5, t: t + 0.12, d: 0.5, v: 0.08, dest: o });
    voice({ f: 1975.5, t: t + 0.18, d: 0.45, v: 0.04, dest: o });
  },
  lose(t, o) {
    voice({ type: 'sawtooth', f: 440, to: 110, t, a: 0.01, d: 0.55, v: 0.12, lp: 1300, dest: o });
    voice({ type: 'sawtooth', f: 294, to: 74, t: t + 0.05, a: 0.01, d: 0.55, v: 0.08, lp: 900, dest: o });
  },
  win(t, o) {
    [523.25, 659.25, 783.99].forEach((f, i) =>
      voice({ type: 'triangle', f, t: t + i * 0.085, d: 0.18, v: 0.12, dest: o }));
    voice({ type: 'triangle', f: 1046.5, t: t + 0.26, d: 0.7, v: 0.13, dest: o });
    voice({ f: 1568, t: t + 0.26, d: 0.8, v: 0.05, dest: o });
    noise({ t: t + 0.26, d: 0.6, v: 0.03, f: 7000, dest: o });
  },
  event(t, o) {
    voice({ f: 196, t, a: 0.01, d: 1.4, v: 0.2, dest: o });
    voice({ f: 196 * 1.503, t, a: 0.01, d: 1.1, v: 0.08, dest: o });
    voice({ f: 196 * 2.76, t, a: 0.005, d: 0.6, v: 0.05, dest: o });
    noise({ t, d: 0.4, v: 0.06, type: 'lowpass', f: 900, dest: o });
  },
  dice(t, o) {
    let tt = t;
    for (let i = 0; i < 6; i++) {
      noise({ t: tt, d: 0.03, v: 0.12 - i * 0.012, type: 'bandpass', f: rand(1800, 3200), q: 4, dest: o });
      tt += rand(0.04, 0.08) + i * 0.012;
    }
  },
  coin(t, o) {
    voice({ type: 'square', f: 987.8, t, d: 0.06, v: 0.05, lp: 5000, dest: o });
    voice({ type: 'square', f: 1318.5, t: t + 0.06, d: 0.28, v: 0.05, lp: 5000, dest: o });
  },
  whoosh(t, o) {
    noise({ t, a: 0.15, d: 0.3, v: 0.16, type: 'bandpass', f: 400, to: 3200, q: 1.2, dest: o });
  },
  error(t, o) {
    voice({ type: 'square', f: 180, t, d: 0.1, v: 0.08, lp: 1100, dest: o });
    voice({ type: 'square', f: 160, t: t + 0.13, d: 0.14, v: 0.08, lp: 1100, dest: o });
  },
  tick(t, o) {
    voice({ f: 2400, t, d: 0.02, v: 0.06, dest: o });
  },
  go(t, o) {
    voice({ type: 'sawtooth', f: 523.25, to: 1046.5, t, a: 0.01, d: 0.35, v: 0.07, lp: 3000, dest: o });
    voice({ type: 'sawtooth', f: 783.99, to: 1568, t, a: 0.01, d: 0.35, v: 0.05, lp: 3000, dest: o });
    voice({ type: 'triangle', f: 1046.5, t: t + 0.05, d: 0.45, v: 0.08, dest: o });
  },
  hit(t, o) {
    noise({ t, d: 0.12, v: 0.26, type: 'lowpass', f: 1600, dest: o });
    voice({ f: 160, to: 48, t, d: 0.16, v: 0.24, dest: o });
  },
  miss(t, o) {
    voice({ type: 'triangle', f: 600, to: 280, t, d: 0.2, v: 0.1, dest: o });
  },
  good(t, o) {
    voice({ type: 'triangle', f: 880, t, d: 0.09, v: 0.11, dest: o });
    voice({ type: 'triangle', f: 1318.5, t: t + 0.07, d: 0.18, v: 0.11, dest: o });
  },
  bad(t, o) {
    voice({ type: 'square', f: 220, to: 185, t, d: 0.26, v: 0.08, lp: 900, dest: o });
  },
};

// ---------- generative music ----------
// Each style returns a player: { stepDur, play(step, t) }, wired to its own gain for crossfades.

function chordAt(prog, bar) { return prog[bar % prog.length]; }

const STYLES = {
  // Title theme: slow D minor pads with a sparse bell.
  title(out, wet) {
    const prog = [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]];
    const steps = 8;
    const stepDur = 60 / 64 / 2;
    return {
      stepDur,
      play(step, t) {
        const bar = Math.floor(step / steps), s = step % steps;
        const ch = chordAt(prog, bar);
        if (s === 0) {
          for (const m of ch) {
            pad({ f: mtof(m), t, dur: steps * stepDur, a: 1.6, r: 1.8, v: 0.022, lp: 900, detune: rand(-8, 8), dest: out, send: wet });
          }
          pad({ type: 'sine', f: mtof(ch[0] - 12), t, dur: steps * stepDur, a: 1, r: 1.2, v: 0.05, lp: 400, dest: out });
        }
        if (s % 2 === 1 && Math.random() < 0.45) {
          voice({ f: mtof(pick(ch) + 24), t, a: 0.004, d: 1.6, v: 0.035, dest: out, send: wet });
        }
      },
    };
  },

  // Neo-Kyoto: filtered saw arps over a soft pulse, A minor.
  cyberpunk(out, wet) {
    const prog = [[57, 60, 64, 69], [53, 57, 60, 65], [48, 52, 55, 60], [55, 59, 62, 67]];
    const pat = [0, 1, 2, 1, 3, 2, 1, 2, 0, 2, 3, 1, 2, 3, 1, 2];
    const stepDur = 60 / 104 / 4;
    return {
      stepDur,
      play(step, t) {
        const bar = Math.floor(step / 16), s = step % 16;
        const ch = chordAt(prog, bar);
        const sweep = 1000 + 1400 * (0.5 + 0.5 * Math.sin(step * 0.04));
        if (Math.random() < 0.9) {
          voice({ type: 'sawtooth', f: mtof(ch[pat[s]] + 12), t, a: 0.004, d: 0.15, v: 0.038, lp: sweep, q: 4, dest: out, send: wet });
        }
        if (s % 4 === 0) voice({ type: 'square', f: mtof(ch[0] - 12), t, a: 0.005, d: 0.22, v: 0.06, lp: 420, dest: out });
        if (s % 4 === 2) noise({ t, d: 0.03, v: 0.018, f: 7500, dest: out });
        if (s === 0 || s === 8) voice({ f: 95, to: 42, t, a: 0.002, d: 0.28, v: 0.09, dest: out });
        if (s === 0) pad({ f: mtof(ch[1]), t, dur: 16 * stepDur, a: 0.8, r: 1, v: 0.012, lp: 700, dest: out, send: wet });
      },
    };
  },

  // Jade Mandate: pentatonic plucks with a bend, low drone, distant gong.
  tradcyber(out, wet) {
    const scale = [55, 57, 59, 62, 64, 67, 69, 71, 74, 76, 79];
    let idx = 4;
    const stepDur = 60 / 84 / 2;
    return {
      stepDur,
      play(step, t) {
        const bar = Math.floor(step / 8), s = step % 8;
        if (s === 0 && bar % 2 === 0) {
          pad({ type: 'sine', f: mtof(43), t, dur: 16 * stepDur, a: 1.5, r: 2, v: 0.045, lp: 500, dest: out });
          pad({ type: 'triangle', f: mtof(50), t, dur: 16 * stepDur, a: 2, r: 2, v: 0.018, lp: 800, dest: out, send: wet });
        }
        if (s === 0 && bar % 4 === 3) {
          voice({ f: 98, t, a: 0.01, d: 3, v: 0.05, dest: out, send: wet });
          voice({ f: 98 * 2.41, t, a: 0.01, d: 2, v: 0.02, dest: out, send: wet });
        }
        if (Math.random() < (s % 2 === 0 ? 0.6 : 0.3)) {
          idx = Math.max(0, Math.min(scale.length - 1, idx + pick([-2, -1, -1, 1, 1, 2])));
          const f = mtof(scale[idx]);
          voice({ type: 'triangle', f: f * 1.018, to: f, t, a: 0.003, d: 0.7, v: 0.05, dest: out, send: wet });
          voice({ f: f * 2, t, a: 0.003, d: 0.35, v: 0.015, dest: out });
        }
      },
    };
  },

  // Brass Albion: waltz with a soft organ and a music box.
  steampunk(out, wet) {
    const prog = [[48, 52, 55], [45, 52, 57], [41, 48, 53], [43, 50, 55]];
    const stepDur = 60 / 112;
    const organ = (f, t, d, v) => {
      pad({ type: 'sine', f, t, dur: d, a: 0.04, r: 0.25, v, lp: 3000, dest: out, send: wet });
      pad({ type: 'sine', f: f * 2, t, dur: d, a: 0.04, r: 0.2, v: v * 0.45, lp: 3000, dest: out });
      pad({ type: 'sine', f: f * 3, t, dur: d, a: 0.04, r: 0.15, v: v * 0.2, lp: 3000, dest: out });
    };
    const box = (f, t) => {
      voice({ f, t, a: 0.002, d: 0.9, v: 0.04, dest: out, send: wet });
      voice({ f: f * 2.756, t, a: 0.002, d: 0.25, v: 0.012, dest: out });
    };
    return {
      stepDur,
      play(step, t) {
        const bar = Math.floor(step / 3), s = step % 3;
        const ch = chordAt(prog, bar);
        if (s === 0) organ(mtof(ch[0] - 12), t, stepDur * 0.8, 0.05);
        else for (const m of ch) organ(mtof(m + 12), t, stepDur * 0.45, 0.012);
        if (Math.random() < 0.65) box(mtof(pick(ch) + 36 + (Math.random() < 0.3 ? 2 : 0)), t);
        if (s === 2 && Math.random() < 0.4) box(mtof(pick(ch) + 36), t + stepDur / 2);
      },
    };
  },

  // Apex: glossy detuned pads, glassy plucks, high shimmer.
  megacorp(out, wet) {
    const prog = [[53, 57, 60, 64], [57, 60, 64, 67], [50, 57, 60, 64], [46, 53, 57, 62]];
    const stepDur = 60 / 70 / 2;
    return {
      stepDur,
      play(step, t) {
        const bar = Math.floor(step / 8), s = step % 8;
        const ch = chordAt(prog, bar);
        if (s === 0) {
          for (const m of ch) {
            pad({ f: mtof(m), t, dur: 8 * stepDur, a: 1.4, r: 1.6, v: 0.016, lp: 1500, detune: -9, dest: out, send: wet });
            pad({ f: mtof(m), t, dur: 8 * stepDur, a: 1.4, r: 1.6, v: 0.016, lp: 1500, detune: 9, dest: out, send: wet });
          }
          pad({ type: 'sine', f: mtof(ch[0] - 12), t, dur: 8 * stepDur, a: 0.6, r: 1, v: 0.05, lp: 300, dest: out });
        }
        if (s === 3 || s === 6) voice({ type: 'triangle', f: mtof(pick(ch) + 12), t, a: 0.004, d: 0.45, v: 0.04, dest: out, send: wet });
        if (Math.random() < 0.22) voice({ f: mtof(pick(ch) + 24), t, a: 0.05, d: 1.4, v: 0.02, dest: out, send: wet });
      },
    };
  },
};

function startPlayer(styleId) {
  const key = styleId && STYLES[styleId] ? styleId : 'title';
  const now = ctx.currentTime;
  const fade = (dest) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(1, now + 2.5);
    g.connect(dest);
    return g;
  };
  const gain = fade(musicBus);    // dry path
  const wet = fade(reverb);       // reverb send, fades with the dry path
  const inner = ctx.createGain(); inner.connect(gain);
  const send = ctx.createGain(); send.gain.value = 0.7; send.connect(wet);
  const p = STYLES[key](inner, send);
  return { key, fades: [gain, wet], nodes: [inner, send, gain, wet], p, step: 0, next: now + 0.12 };
}

function stopPlayer(pl, fade = 2.2) {
  if (!pl) return;
  const now = ctx.currentTime;
  for (const g of pl.fades) {
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(g.gain.value, now);
    g.gain.linearRampToValueAtTime(0, now + fade);
  }
  setTimeout(() => { for (const n of pl.nodes) { try { n.disconnect(); } catch { /* gone */ } } }, (fade + 4) * 1000);
}

function tick() {
  if (!ctx || !current || ctx.state === 'closed') return;
  const horizon = ctx.currentTime + 0.35;
  if (!enabled) { current.next = Math.max(current.next, ctx.currentTime + 0.05); return; }
  if (current.next < ctx.currentTime - 1) current.next = ctx.currentTime + 0.05;  // after a stall
  let guard = 0;
  while (current.next < horizon && guard++ < 64) {
    try { current.p.play(current.step, current.next); } catch { /* keep the loop alive */ }
    current.step++;
    current.next += current.p.stepDur;
  }
}

function applyMusic() {
  if (!ctx || wantedStyle === undefined) return;
  const key = wantedStyle === false ? null : (wantedStyle && STYLES[wantedStyle] ? wantedStyle : 'title');
  if (current && current.key === key) return;
  stopPlayer(current);
  current = key ? startPlayer(key) : null;
}

// ---------- public API ----------

export const audio = {
  get enabled() { return enabled; },

  init() {
    if (ctx) {
      // 'suspended' after a tab switch, 'interrupted' after a call on some phones
      if (ctx.state !== 'running' && ctx.state !== 'closed') { try { ctx.resume().catch(() => {}); } catch { /* ignore */ } }
      return true;
    }
    if (typeof window === 'undefined') return false;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
    } catch { ctx = null; return false; }
    try {
      master = ctx.createGain();
      master.gain.value = enabled ? 0.9 : 0;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4;
      comp.attack.value = 0.004; comp.release.value = 0.2;
      master.connect(comp); comp.connect(ctx.destination);
      sfxBus = ctx.createGain(); sfxBus.gain.value = 0.6; sfxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = 0.2; musicBus.connect(master);
      reverb = ctx.createConvolver(); reverb.buffer = makeImpulse(2.6);
      const ret = ctx.createGain(); ret.gain.value = 0.6;
      reverb.connect(ret); ret.connect(musicBus);
      noiseBuf = makeNoise();
      // Unlock on iOS / Android: play one silent frame.
      const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate); s.connect(ctx.destination); s.start(0);
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      timer = setInterval(tick, 90);
      document.addEventListener('visibilitychange', () => {
        if (!ctx || ctx.state === 'closed') return;
        try {
          if (document.hidden) ctx.suspend().catch(() => {});
          else ctx.resume().catch(() => {});
        } catch { /* ignore */ }
      });
      applyMusic();
    } catch {
      ctx = null;
      return false;
    }
    return true;
  },

  sfx(name) {
    if (!ctx || !enabled || ctx.state === 'closed') return;
    const fn = SFX[name];
    if (!fn) return;
    try { fn(ctx.currentTime + 0.005, sfxBus); } catch { /* ignore */ }
  },

  // styleId: 'cyberpunk' | 'tradcyber' | 'steampunk' | 'megacorp' | null (title theme) | false (silence)
  music(styleId) {
    wantedStyle = styleId === undefined ? null : styleId;
    applyMusic();
  },

  setEnabled(on) {
    enabled = !!on;
    writePref(enabled);
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(enabled ? 0.9 : 0, now + 0.25);
    if (enabled && ctx.state === 'suspended') ctx.resume().catch(() => {});
  },
};
