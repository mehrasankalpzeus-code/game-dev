// Vault Night: sound. Every sound is synthesized with the WebAudio API (no files, no network).
// Silent no-op wherever AudioContext is missing (Node, jsdom). Nothing sounds until unlock()
// is called from a user gesture. Mute state lives in memory (localStorage is best effort).
(function (root) {
  const VN = (root.VN = root.VN || {});

  const NAMES = [
    'click', 'chip', 'chips', 'card', 'flip', 'shuffle', 'win', 'lose', 'bust', 'push',
    'spin', 'tick', 'ball', 'clink', 'toast', 'early', 'pact', 'race-start', 'race-end', 'page',
    'alarm', 'wake', 'hunt', 'power-down', 'nudge', 'event', 'reveal', 'crown', 'heartbeat', 'whoosh', 'betray',
  ];

  const MASTER_LEVEL = 0.5;
  const MAX_VOICES = 22;
  const MAX_LEN = 2.45; // seconds; every voice stops by this point
  const STORE_KEY = 'vn.sfx.muted';

  let ctx = null;
  let bus = null; // all voices sum here
  let master = null; // master gain after the compressor
  let roomIn = null; // reverb send
  let noiseBuf = null;
  let brownBuf = null;
  let muted = false;
  let unlocked = false;
  let ambWanted = false;
  let amb = null; // { nodes, gain, timer }
  const lastAt = Object.create(null);
  let voices = []; // end times (ctx clock)
  const diag = { errors: 0, lastError: null, played: 0, skipped: 0 };

  try {
    const s = root.localStorage && root.localStorage.getItem(STORE_KEY);
    if (s === '1') muted = true;
  } catch (e) { /* storage blocked: memory only */ }

  // ---------- tiny utils ----------
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const EPS = 0.0001;
  function later(fn, ms) {
    if (typeof root.setTimeout !== 'function') return null;
    const id = root.setTimeout(fn, ms);
    if (id && typeof id.unref === 'function') id.unref();
    return id;
  }
  function note(e) { diag.errors++; diag.lastError = e; }

  function Ctor() { return root.AudioContext || root.webkitAudioContext || null; }

  // ---------- graph setup ----------
  function makeNoise(seconds, brown) {
    const sr = ctx.sampleRate || 44100;
    const len = Math.max(1, Math.floor(sr * seconds));
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    if (brown) { // fade the loop seam
      const f = Math.min(len >> 1, Math.floor(sr * 0.05));
      for (let i = 0; i < f; i++) { const k = i / f; d[i] *= k; d[len - 1 - i] *= k; }
    }
    return buf;
  }

  function makeRoomIR() {
    // Short, dark room: a carpeted private salon. Stereo decaying noise, softened by a one-pole lowpass.
    const sr = ctx.sampleRate || 44100;
    const secs = 1.4;
    const len = Math.max(1, Math.floor(sr * secs));
    const buf = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 2.6) * Math.exp(-t * 3);
        lp += 0.28 * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * env * (i < sr * 0.008 ? i / (sr * 0.008) : 1);
      }
    }
    return buf;
  }

  function build() {
    const C = Ctor();
    if (!C) return false;
    ctx = new C();
    const comp = ctx.createDynamicsCompressor();
    setP(comp.threshold, -18); setP(comp.knee, 12); setP(comp.ratio, 3);
    setP(comp.attack, 0.006); setP(comp.release, 0.25);
    const tone = ctx.createBiquadFilter(); // take the glare off the top
    tone.type = 'lowpass'; setP(tone.frequency, 9500); setP(tone.Q, 0.5);
    bus = ctx.createGain(); setP(bus.gain, 1);
    master = ctx.createGain(); setP(master.gain, muted ? 0 : MASTER_LEVEL);
    bus.connect(tone); tone.connect(comp); comp.connect(master); master.connect(ctx.destination);

    // room: convolver if available, else a soft feedback delay
    roomIn = ctx.createGain(); setP(roomIn.gain, 1);
    const roomOut = ctx.createGain(); setP(roomOut.gain, 0.55);
    if (typeof ctx.createConvolver === 'function') {
      const conv = ctx.createConvolver();
      try { conv.normalize = true; } catch (e) { /* ignore */ }
      conv.buffer = makeRoomIR();
      roomIn.connect(conv); conv.connect(roomOut);
    } else if (typeof ctx.createDelay === 'function') {
      const dl = ctx.createDelay(1); setP(dl.delayTime, 0.11);
      const fb = ctx.createGain(); setP(fb.gain, 0.32);
      const damp = ctx.createBiquadFilter(); damp.type = 'lowpass'; setP(damp.frequency, 2200);
      roomIn.connect(dl); dl.connect(damp); damp.connect(fb); fb.connect(dl); damp.connect(roomOut);
    }
    roomOut.connect(bus);

    noiseBuf = makeNoise(1.5, false);
    return true;
  }

  function setP(p, v) { if (p) { try { p.value = v; } catch (e) { /* ignore */ } } }

  // ---------- building blocks ----------
  // v = { t, out, pf }  (voice: start time, output node, pitch factor)
  function env(g, t, a, peak, hold, rel) {
    peak = Math.max(EPS * 2, peak);
    g.setValueAtTime(EPS, t);
    g.exponentialRampToValueAtTime(peak, t + Math.max(0.001, a));
    if (hold > 0) g.setValueAtTime(peak, t + a + hold);
    g.exponentialRampToValueAtTime(EPS, t + a + hold + Math.max(0.005, rel));
    return t + a + hold + rel;
  }

  function filt(type, f, q) {
    const b = ctx.createBiquadFilter();
    b.type = type; setP(b.frequency, f); setP(b.Q, q == null ? 0.7 : q);
    return b;
  }

  // Oscillator tone. o: {type,f,f2,glide,t,a,hold,rel,peak,lp,lp2,q,detune,vib,dest}
  function tone(v, o) {
    const t = Math.max(v.t, o.t == null ? v.t : o.t);
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    const f = o.f * v.pf;
    osc.frequency.setValueAtTime(f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2 * v.pf), t + (o.glide || 0.1));
    if (o.detune) setP(osc.detune, o.detune);
    let node = osc;
    if (o.lp) {
      const b = filt('lowpass', o.lp, o.q);
      if (o.lp2) {
        b.frequency.setValueAtTime(o.lp, t);
        b.frequency.exponentialRampToValueAtTime(o.lp2, t + (o.lpTime || 0.2));
      }
      node.connect(b); node = b;
    }
    const g = ctx.createGain();
    const end = env(g.gain, t, o.a || 0.002, o.peak || 0.3, o.hold || 0, o.rel || 0.1);
    node.connect(g); g.connect(o.dest || v.out);
    let lfo = null;
    if (o.vib) { // subtle vibrato in cents
      lfo = ctx.createOscillator(); setP(lfo.frequency, o.vib.rate || 5);
      const lg = ctx.createGain(); setP(lg.gain, o.vib.depth || 4);
      lfo.connect(lg); lg.connect(osc.detune);
      lfo.start(t); lfo.stop(Math.min(end + 0.05, v.t + MAX_LEN));
    }
    osc.start(t);
    osc.stop(Math.min(end + 0.05, v.t + MAX_LEN));
    return g;
  }

  // Filtered noise burst. o: {t,a,hold,rel,peak,type,f,f2,sweep,q,rate}
  function noise(v, o) {
    const t = Math.max(v.t, o.t == null ? v.t : o.t);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    if (o.rate) setP(src.playbackRate, o.rate);
    const b = filt(o.type || 'bandpass', o.f * v.pf, o.q);
    if (o.f2) {
      b.frequency.setValueAtTime(o.f * v.pf, t);
      b.frequency.exponentialRampToValueAtTime(o.f2 * v.pf, t + (o.sweep || 0.1));
      if (o.f3) b.frequency.exponentialRampToValueAtTime(o.f3 * v.pf, t + (o.sweep3 || 0.3));
    }
    const g = ctx.createGain();
    const end = env(g.gain, t, o.a || 0.001, o.peak || 0.3, o.hold || 0, o.rel || 0.02);
    src.connect(b); b.connect(g); g.connect(o.dest || v.out);
    const offset = Math.random() * 0.9;
    src.start(t, offset);
    src.stop(Math.min(end + 0.03, v.t + MAX_LEN));
    return g;
  }

  // Warm brass: two detuned saws + a quiet square through an enveloped lowpass.
  function brass(v, f, t, dur, peak, o) {
    o = o || {};
    const bright = o.bright || 5;
    const dark = o.dark || 2.6;
    const fr = f * v.pf;
    const g = ctx.createGain();
    const end = env(g.gain, t, o.a || 0.03, peak, Math.max(0, dur - 0.03), o.rel || 0.28);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; setP(lp.Q, 0.9);
    lp.frequency.setValueAtTime(fr * 1.2, t);
    lp.frequency.exponentialRampToValueAtTime(Math.min(9000, fr * bright), t + 0.045);
    lp.frequency.exponentialRampToValueAtTime(Math.min(9000, fr * dark), t + 0.045 + Math.max(0.08, dur * 0.6));
    lp.connect(g); g.connect(o.dest || v.out);
    const stopAt = Math.min(end + 0.05, v.t + MAX_LEN);
    const parts = [['sawtooth', -7, 0.5], ['sawtooth', 7, 0.5], ['square', 0, 0.12]];
    const lfo = ctx.createOscillator(); setP(lfo.frequency, 5.2);
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(o.vib == null ? 4 : o.vib, t + 0.35);
    lfo.connect(lg);
    for (const [type, cents, lvl] of parts) {
      const osc = ctx.createOscillator(); osc.type = type;
      osc.frequency.setValueAtTime(fr, t);
      if (o.sag) osc.frequency.exponentialRampToValueAtTime(fr * o.sag, t + dur + (o.rel || 0.28));
      setP(osc.detune, cents);
      lg.connect(osc.detune);
      const pg = ctx.createGain(); setP(pg.gain, lvl);
      osc.connect(pg); pg.connect(lp);
      osc.start(t); osc.stop(stopAt);
    }
    lfo.start(t); lfo.stop(stopAt);
    return end;
  }

  // Glass / bell: inharmonic sine partials with staggered decays.
  function bell(v, f, t, amp, o) {
    o = o || {};
    const ratios = o.ratios || [1, 2.32, 4.25, 6.63];
    const peaks = o.peaks || [0.5, 0.25, 0.14, 0.07];
    const rels = o.rels || [1.2, 0.8, 0.45, 0.25];
    for (let i = 0; i < ratios.length; i++) {
      tone(v, { type: 'sine', f: f * ratios[i], t, a: 0.0015, rel: rels[i], peak: amp * peaks[i], detune: o.detune || 0 });
    }
  }

  function thump(v, t, amp, f) {
    f = f || 90;
    tone(v, { type: 'sine', f: f * 1.6, f2: f * 0.6, glide: 0.14, t, a: 0.003, rel: 0.22, peak: amp });
    noise(v, { t, type: 'lowpass', f: 260, q: 0.5, a: 0.002, rel: 0.05, peak: amp * 0.5 });
  }

  function chipHit(v, t, amp, k) {
    noise(v, { t, type: 'bandpass', f: 3400 * k, q: 2.4, a: 0.0008, rel: 0.018, peak: amp });
    tone(v, { type: 'triangle', f: 2250 * k, t, a: 0.0008, rel: 0.03, peak: amp * 0.45 });
    tone(v, { type: 'sine', f: 5200 * k, t, a: 0.0006, rel: 0.014, peak: amp * 0.16 });
    noise(v, { t, type: 'lowpass', f: 900, q: 0.6, a: 0.001, rel: 0.022, peak: amp * 0.32 });
  }

  function snap(v, t, amp) {
    noise(v, { t, type: 'highpass', f: 2600, q: 0.7, a: 0.0006, rel: 0.012, peak: amp });
    noise(v, { t, type: 'lowpass', f: 700, q: 0.5, a: 0.001, rel: 0.03, peak: amp * 0.45 });
  }

  function tickHit(v, t, amp, k) {
    noise(v, { t, type: 'bandpass', f: 4300 * k, q: 3, a: 0.0005, rel: 0.007, peak: amp });
    tone(v, { type: 'sine', f: 3100 * k, t, a: 0.0005, rel: 0.012, peak: amp * 0.35 });
  }

  // ---------- the sounds ----------
  // lvl: base gain, send: room amount, gap: min seconds between repeats, dur: voice length
  const S = {
    click: { lvl: 0.45, send: 0.04, gap: 0.03, dur: 0.05, fn(v) {
      noise(v, { type: 'highpass', f: 3200, q: 0.7, a: 0.0005, rel: 0.01, peak: 0.3 });
      tone(v, { type: 'sine', f: 1800, a: 0.0008, rel: 0.025, peak: 0.22 });
    } },
    chip: { lvl: 0.6, send: 0.12, gap: 0.035, dur: 0.12, fn(v) {
      const k = rnd(0.95, 1.05);
      chipHit(v, v.t, 0.9, k);
      chipHit(v, v.t + rnd(0.024, 0.032), 0.45, k * 0.96);
    } },
    chips: { lvl: 0.55, send: 0.14, gap: 0.08, dur: 0.45, fn(v) {
      let t = v.t;
      const n = 6;
      for (let i = 0; i < n; i++) {
        chipHit(v, t, 0.85 - i * 0.08, rnd(0.93, 1.07));
        t += rnd(0.03, 0.058);
      }
      chipHit(v, t + 0.02, 0.2, 0.9); // the stack settles
    } },
    card: { lvl: 0.55, send: 0.08, gap: 0.04, dur: 0.18, fn(v) {
      noise(v, { type: 'bandpass', f: 1200, f2: 4200, sweep: 0.06, q: 0.8, a: 0.02, rel: 0.05, peak: 0.22 });
      snap(v, v.t + 0.07, 0.55);
    } },
    flip: { lvl: 0.55, send: 0.08, gap: 0.04, dur: 0.18, fn(v) {
      noise(v, { type: 'bandpass', f: 3000, q: 1, a: 0.0006, rel: 0.01, peak: 0.4 });
      noise(v, { t: v.t + 0.01, type: 'bandpass', f: 900, f2: 3000, sweep: 0.05, q: 0.7, a: 0.02, rel: 0.03, peak: 0.12 });
      snap(v, v.t + 0.065, 0.4);
    } },
    shuffle: { lvl: 0.5, send: 0.1, gap: 0.3, dur: 0.95, fn(v) {
      const n = 26;
      for (let i = 0; i < n; i++) {
        const t = v.t + 0.55 * Math.pow(i / n, 0.85);
        noise(v, { t, type: 'bandpass', f: rnd(2600, 4200), q: 1.6, a: 0.0006, rel: 0.007, peak: rnd(0.16, 0.28) });
      }
      noise(v, { t: v.t + 0.6, type: 'bandpass', f: 1900, f2: 800, sweep: 0.25, q: 0.8, a: 0.04, rel: 0.22, peak: 0.16 });
      snap(v, v.t + 0.85, 0.3);
    } },
    win: { lvl: 0.42, send: 0.3, gap: 0.25, dur: 1.3, fn(v) {
      const t = v.t;
      brass(v, 261.63, t, 0.1, 0.42);
      brass(v, 329.63, t + 0.11, 0.1, 0.42);
      brass(v, 392.0, t + 0.22, 0.6, 0.5);
      brass(v, 196.0, t + 0.22, 0.6, 0.22, { bright: 3.5 });
    } },
    lose: { lvl: 0.4, send: 0.25, gap: 0.25, dur: 1.0, fn(v) {
      brass(v, 196.0, v.t, 0.14, 0.35, { bright: 2.6, dark: 1.6, vib: 0 });
      brass(v, 155.56, v.t + 0.18, 0.45, 0.35, { bright: 2.4, dark: 1.4, vib: 0, sag: 0.985 });
    } },
    bust: { lvl: 0.45, send: 0.2, gap: 0.25, dur: 0.95, fn(v) {
      thump(v, v.t, 0.7, 85);
      brass(v, 110.0, v.t + 0.03, 0.22, 0.26, { bright: 3, dark: 1.5, vib: 0, sag: 0.94 });
      brass(v, 116.54, v.t + 0.03, 0.22, 0.2, { bright: 3, dark: 1.5, vib: 0, sag: 0.94 });
      chipHit(v, v.t + 0.12, 0.25, 0.85);
    } },
    push: { lvl: 0.45, send: 0.12, gap: 0.2, dur: 0.35, fn(v) {
      tone(v, { type: 'sine', f: 520, a: 0.002, rel: 0.1, peak: 0.35 });
      tone(v, { type: 'triangle', f: 1040, a: 0.002, rel: 0.04, peak: 0.08 });
      tone(v, { type: 'sine', f: 520, t: v.t + 0.13, a: 0.002, rel: 0.12, peak: 0.3 });
      tone(v, { type: 'triangle', f: 1040, t: v.t + 0.13, a: 0.002, rel: 0.04, peak: 0.06 });
    } },
    spin: { lvl: 0.45, send: 0.2, gap: 0.4, dur: 1.7, fn(v) {
      // rotor whir with a slow ripple, plus the ball's thin zing as it leaves the hand
      const g = noise(v, { type: 'bandpass', f: 420, f2: 950, sweep: 0.35, f3: 600, sweep3: 1.5, q: 3.5, a: 0.25, hold: 0.55, rel: 0.75, peak: 0.22 });
      const lfo = ctx.createOscillator(); lfo.type = 'sine';
      lfo.frequency.setValueAtTime(16, v.t); lfo.frequency.exponentialRampToValueAtTime(5, v.t + 1.6);
      const depth = ctx.createGain(); setP(depth.gain, 0.4);
      const trem = ctx.createGain(); setP(trem.gain, 0.6);
      lfo.connect(depth); depth.connect(trem.gain);
      g.disconnect(); g.connect(trem); trem.connect(v.out);
      lfo.start(v.t); lfo.stop(v.t + 1.65);
      tone(v, { type: 'sine', f: 1650, f2: 1150, glide: 0.5, a: 0.01, rel: 0.5, peak: 0.045 });
      chipHit(v, v.t, 0.2, 1.2);
    } },
    tick: { lvl: 0.32, send: 0.08, gap: 0.045, dur: 0.03, fn(v) {
      tickHit(v, v.t, 0.5, rnd(0.94, 1.06));
    } },
    ball: { lvl: 0.4, send: 0.15, gap: 0.3, dur: 0.85, fn(v) {
      const steps = [0, 0.14, 0.25, 0.33, 0.39, 0.44, 0.48, 0.51];
      steps.forEach((d, i) => tickHit(v, v.t + d, 0.8 - i * 0.07, rnd(0.85, 1.1)));
      const t = v.t + 0.58; // settles into the pocket
      tone(v, { type: 'sine', f: 720, f2: 520, glide: 0.05, t, a: 0.001, rel: 0.08, peak: 0.35 });
      noise(v, { t, type: 'lowpass', f: 1500, q: 0.6, a: 0.001, rel: 0.035, peak: 0.3 });
      tickHit(v, t + 0.06, 0.14, 0.9);
    } },
    clink: { lvl: 0.4, send: 0.35, gap: 0.12, dur: 1.4, fn(v) {
      noise(v, { type: 'highpass', f: 5000, q: 0.7, a: 0.0005, rel: 0.006, peak: 0.25 });
      bell(v, 1900, v.t, 0.5);
      bell(v, 1900 * 1.06, v.t + 0.035, 0.38, { detune: 8 });
    } },
    toast: { lvl: 0.45, send: 0.3, gap: 0.2, dur: 1.0, fn(v) {
      // the signal: a bright, unmistakable ping with a short brass lift under it
      bell(v, 2600, v.t, 0.55, { rels: [0.9, 0.6, 0.35, 0.2] });
      brass(v, 523.25, v.t, 0.1, 0.28, { a: 0.012, bright: 6 });
      brass(v, 783.99, v.t, 0.1, 0.2, { a: 0.012, bright: 6 });
    } },
    early: { lvl: 0.4, send: 0.05, gap: 0.2, dur: 0.4, fn(v) {
      tone(v, { type: 'square', f: 98, f2: 90, glide: 0.25, a: 0.01, hold: 0.16, rel: 0.08, peak: 0.2, lp: 650, q: 2 });
      tone(v, { type: 'square', f: 103.8, f2: 95, glide: 0.25, a: 0.01, hold: 0.16, rel: 0.08, peak: 0.16, lp: 650, q: 2 });
    } },
    pact: { lvl: 0.42, send: 0.35, gap: 0.3, dur: 1.4, fn(v) {
      thump(v, v.t, 0.45, 70);
      const chord = [146.83, 220.0, 261.63, 349.23];
      chord.forEach((f, i) => tone(v, { type: 'triangle', f, t: v.t + 0.02 + i * 0.03, a: 0.25, hold: 0.25, rel: 0.6, peak: 0.13 - i * 0.015, lp: 1400 }));
      bell(v, 1900, v.t + 0.06, 0.18);
    } },
    'race-start': { lvl: 0.45, send: 0.22, gap: 0.4, dur: 1.05, fn(v) {
      noise(v, { type: 'bandpass', f: 300, f2: 2600, sweep: 0.42, q: 1.1, a: 0.38, rel: 0.06, peak: 0.2 });
      const t = v.t + 0.42;
      thump(v, t, 0.5, 80);
      brass(v, 293.66, t, 0.12, 0.34, { a: 0.015 });
      brass(v, 369.99, t, 0.12, 0.28, { a: 0.015 });
      brass(v, 440.0, t, 0.12, 0.28, { a: 0.015 });
    } },
    'race-end': { lvl: 0.42, send: 0.28, gap: 0.4, dur: 1.15, fn(v) {
      noise(v, { type: 'bandpass', f: 2400, f2: 500, sweep: 0.35, q: 1, a: 0.04, rel: 0.3, peak: 0.12 });
      brass(v, 440.0, v.t, 0.12, 0.34);
      brass(v, 293.66, v.t + 0.15, 0.55, 0.38);
      brass(v, 220.0, v.t + 0.15, 0.55, 0.2, { bright: 3.5 });
    } },
    page: { lvl: 0.45, send: 0.3, gap: 0.25, dur: 1.4, fn(v) {
      for (let i = 0; i < 7; i++) { // paper flutter
        noise(v, { t: v.t + i * 0.028, type: 'bandpass', f: rnd(1800, 2800), q: 0.9, a: 0.004, rel: 0.022, peak: 0.2 - i * 0.02 });
      }
      bell(v, 783.99, v.t + 0.2, 0.32, { ratios: [1, 2, 3.01], peaks: [0.6, 0.18, 0.06], rels: [1.0, 0.5, 0.25] });
      bell(v, 1046.5, v.t + 0.32, 0.26, { ratios: [1, 2, 3.01], peaks: [0.6, 0.16, 0.05], rels: [0.95, 0.45, 0.2] });
    } },
    alarm: { lvl: 0.32, send: 0.18, gap: 0.2, dur: 0.5, fn(v) {
      // one muted siren pulse: up and back down, rounded off
      const t = v.t;
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(620 * v.pf, t);
      o.frequency.exponentialRampToValueAtTime(880 * v.pf, t + 0.18);
      o.frequency.exponentialRampToValueAtTime(600 * v.pf, t + 0.38);
      const sub = ctx.createOscillator(); sub.type = 'sine';
      sub.frequency.setValueAtTime(310 * v.pf, t);
      sub.frequency.exponentialRampToValueAtTime(440 * v.pf, t + 0.18);
      sub.frequency.exponentialRampToValueAtTime(300 * v.pf, t + 0.38);
      const lfo = ctx.createOscillator(); setP(lfo.frequency, 7);
      const lg = ctx.createGain(); setP(lg.gain, 14);
      lfo.connect(lg); lg.connect(o.detune);
      const lp = filt('lowpass', 1600, 0.8);
      const sg = ctx.createGain(); setP(sg.gain, 0.4);
      const g = ctx.createGain();
      env(g.gain, t, 0.03, 0.3, 0.27, 0.1);
      o.connect(lp); sub.connect(sg); sg.connect(lp); lp.connect(g); g.connect(v.out);
      [o, sub, lfo].forEach((n) => { n.start(t); n.stop(t + 0.46); });
    } },
    wake: { lvl: 0.5, send: 0.4, gap: 1.0, dur: 2.45, prio: true, fn(v) {
      // low swelling drone, two voices a hair apart so it beats slowly, with a pulse under it
      const t = v.t;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; setP(lp.Q, 1.2);
      lp.frequency.setValueAtTime(90, t);
      lp.frequency.exponentialRampToValueAtTime(560, t + 1.6);
      lp.frequency.exponentialRampToValueAtTime(180, t + 2.35);
      const g = ctx.createGain();
      g.gain.setValueAtTime(EPS, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 1.5);
      g.gain.setValueAtTime(0.5, t + 1.7);
      g.gain.exponentialRampToValueAtTime(EPS, t + 2.4);
      const trem = ctx.createGain(); setP(trem.gain, 0.75);
      const lfo = ctx.createOscillator(); setP(lfo.frequency, 1.4);
      const lg = ctx.createGain(); setP(lg.gain, 0.25);
      lfo.connect(lg); lg.connect(trem.gain);
      lp.connect(trem); trem.connect(g); g.connect(v.out);
      const parts = [['sawtooth', 55, 0.5], ['sawtooth', 55.8, 0.5], ['sawtooth', 110.4, 0.22], ['sine', 41.2, 0.6]];
      const all = [lfo];
      for (const [type, f, lvl] of parts) {
        const o = ctx.createOscillator(); o.type = type;
        o.frequency.setValueAtTime(f * v.pf, t);
        const pg = ctx.createGain(); setP(pg.gain, lvl);
        o.connect(pg); pg.connect(lp); all.push(o);
      }
      all.forEach((n) => { n.start(t); n.stop(t + MAX_LEN); });
      [0.35, 1.05, 1.75].forEach((d, i) => thump(v, t + d, 0.32 + i * 0.08, 60));
    } },
    hunt: { lvl: 0.45, send: 0.3, gap: 0.4, dur: 1.05, fn(v) {
      noise(v, { type: 'bandpass', f: 5000, f2: 600, sweep: 0.25, q: 0.8, a: 0.01, rel: 0.2, peak: 0.22 });
      snap(v, v.t, 0.4);
      brass(v, 73.42, v.t + 0.04, 0.12, 0.34, { bright: 4, dark: 1.6, vib: 0, rel: 0.5, sag: 0.97 });
      brass(v, 77.78, v.t + 0.04, 0.12, 0.3, { bright: 4, dark: 1.6, vib: 0, rel: 0.5, sag: 0.97 });
      for (let i = 0; i < 3; i++) chipHit(v, v.t + 0.18 + i * 0.04, 0.35 - i * 0.08, rnd(0.9, 1.0));
    } },
    'power-down': { lvl: 0.42, send: 0.25, gap: 0.5, dur: 1.15, fn(v) {
      tone(v, { type: 'sawtooth', f: 320, f2: 40, glide: 0.9, a: 0.01, hold: 0.5, rel: 0.4, peak: 0.22, lp: 2000, lp2: 140, lpTime: 0.9, q: 1.5 });
      tone(v, { type: 'sine', f: 160, f2: 22, glide: 0.9, a: 0.01, hold: 0.5, rel: 0.4, peak: 0.3 });
      tone(v, { type: 'sine', f: 1200, t: v.t + 0.97, a: 0.0006, rel: 0.012, peak: 0.1 });
    } },
    nudge: { lvl: 0.42, send: 0.1, gap: 0.06, dur: 0.22, fn(v) {
      tone(v, { type: 'triangle', f: 587.33, a: 0.002, rel: 0.08, peak: 0.3 });
      tone(v, { type: 'triangle', f: 783.99, t: v.t + 0.07, a: 0.002, rel: 0.1, peak: 0.3 });
      tickHit(v, v.t, 0.15, 1);
    } },
    event: { lvl: 0.42, send: 0.35, gap: 0.4, dur: 1.6, fn(v) {
      thump(v, v.t, 0.4, 70);
      bell(v, 329.63, v.t, 0.4, { ratios: [1, 2.76, 5.4], peaks: [0.55, 0.22, 0.08], rels: [1.4, 0.7, 0.3] });
      tone(v, { type: 'sine', f: 82.41, a: 0.3, hold: 0.3, rel: 0.8, peak: 0.25 });
    } },
    reveal: { lvl: 0.45, send: 0.4, gap: 1.0, dur: 2.0, prio: true, fn(v) {
      noise(v, { type: 'bandpass', f: 800, f2: 5000, sweep: 0.55, q: 1.4, a: 0.5, rel: 0.1, peak: 0.07 });
      const t = v.t + 0.55;
      thump(v, t, 0.35, 70);
      brass(v, 130.81, t, 0.45, 0.3, { a: 0.04, bright: 4 });
      brass(v, 196.0, t, 0.45, 0.25, { a: 0.04, bright: 4 });
      brass(v, 329.63, t, 0.45, 0.2, { a: 0.05, bright: 4 });
      brass(v, 493.88, t, 0.45, 0.12, { a: 0.06, bright: 4 });
      bell(v, 2093, t, 0.12, { rels: [1.0, 0.6, 0.3, 0.2] });
    } },
    crown: { lvl: 0.45, send: 0.35, gap: 1.0, dur: 1.75, prio: true, fn(v) {
      const t = v.t;
      brass(v, 392.0, t, 0.09, 0.36, { a: 0.015 });
      brass(v, 523.25, t + 0.1, 0.09, 0.38, { a: 0.015 });
      brass(v, 659.25, t + 0.2, 0.09, 0.38, { a: 0.015 });
      const s = t + 0.32;
      brass(v, 783.99, s, 0.85, 0.42);
      brass(v, 261.63, s, 0.85, 0.2, { bright: 3.5 });
      brass(v, 329.63, s, 0.85, 0.16, { bright: 3.5 });
      brass(v, 392.0, s, 0.85, 0.16, { bright: 3.5 });
      bell(v, 2637, s, 0.1, { rels: [1.0, 0.6, 0.3, 0.2] });
    } },
    heartbeat: { lvl: 0.55, send: 0.05, gap: 0.35, dur: 0.5, fn(v) {
      tone(v, { type: 'sine', f: 95, f2: 50, glide: 0.12, a: 0.005, rel: 0.16, peak: 0.7 });
      noise(v, { type: 'lowpass', f: 160, q: 0.5, a: 0.002, rel: 0.04, peak: 0.3 });
      tone(v, { type: 'sine', f: 88, f2: 48, glide: 0.12, t: v.t + 0.2, a: 0.005, rel: 0.18, peak: 0.45 });
    } },
    whoosh: { lvl: 0.4, send: 0.12, gap: 0.1, dur: 0.45, fn(v) {
      noise(v, { type: 'bandpass', f: 350, f2: 2400, sweep: 0.18, f3: 900, sweep3: 0.38, q: 1.2, a: 0.12, hold: 0.05, rel: 0.2, peak: 0.22 });
    } },
    betray: { lvl: 0.45, send: 0.35, gap: 0.5, dur: 1.5, fn(v) {
      snap(v, v.t, 0.5);
      tone(v, { type: 'sine', f: 1479.98, a: 0.002, rel: 0.35, peak: 0.07 });
      tone(v, { type: 'sine', f: 2093.0, a: 0.002, rel: 0.3, peak: 0.06 });
      brass(v, 110.0, v.t + 0.05, 0.25, 0.3, { a: 0.06, bright: 3, dark: 1.5, vib: 0, rel: 0.9, sag: 0.976 });
      brass(v, 155.56, v.t + 0.05, 0.25, 0.26, { a: 0.06, bright: 3, dark: 1.5, vib: 0, rel: 0.9, sag: 0.976 });
    } },
  };

  // ---------- ambience ----------
  function murmur() {
    if (!amb || !ctx) return;
    try {
      if (!muted && ctx.state === 'running') {
        const v = { t: ctx.currentTime + 0.02, out: amb.far, pf: 1 };
        if (Math.random() < 0.7) { // a distant machine's little melody
          const scale = [1046.5, 1174.66, 1318.51, 1567.98, 1760.0];
          const n = 3 + Math.floor(Math.random() * 3);
          for (let i = 0; i < n; i++) {
            tone(v, { type: 'triangle', f: scale[Math.floor(Math.random() * scale.length)], t: v.t + i * 0.09, a: 0.004, rel: 0.25, peak: 0.05, lp: 2200 });
          }
        } else { // someone stacking chips across the room
          for (let i = 0; i < 3; i++) chipHit(v, v.t + i * rnd(0.03, 0.06), 0.12, rnd(0.9, 1.05));
        }
      }
    } catch (e) { note(e); }
    amb.timer = later(murmur, rnd(2200, 5800));
  }

  function startAmbience() {
    if (amb || !ctx || !unlocked) return;
    try {
      if (!brownBuf) brownBuf = makeNoise(4, true);
      const t = ctx.currentTime;
      const out = ctx.createGain();
      out.gain.setValueAtTime(EPS, t);
      out.gain.exponentialRampToValueAtTime(1, t + 2);
      out.connect(bus);
      const room = ctx.createBufferSource(); room.buffer = brownBuf; room.loop = true;
      const lp = filt('lowpass', 380, 0.5);
      const rg = ctx.createGain(); setP(rg.gain, 0.08);
      room.connect(lp); lp.connect(rg); rg.connect(out);
      const air = ctx.createBufferSource(); air.buffer = noiseBuf; air.loop = true;
      const bp = filt('bandpass', 1200, 0.5);
      const ag = ctx.createGain(); setP(ag.gain, 0.006);
      air.connect(bp); bp.connect(ag); ag.connect(out);
      const far = ctx.createGain(); setP(far.gain, 0.35); // distant layer: mostly room
      const farLp = filt('lowpass', 2400, 0.5);
      far.connect(farLp); farLp.connect(out);
      const farSend = ctx.createGain(); setP(farSend.gain, 0.8);
      farLp.connect(farSend); farSend.connect(roomIn);
      room.start(t); air.start(t, Math.random());
      amb = { out, srcs: [room, air], far, timer: null };
      amb.timer = later(murmur, rnd(1500, 3500));
    } catch (e) { note(e); amb = null; }
  }

  function stopAmbience() {
    if (!amb) return;
    const a = amb; amb = null;
    try {
      if (a.timer != null && typeof root.clearTimeout === 'function') root.clearTimeout(a.timer);
      const t = ctx.currentTime;
      a.out.gain.cancelScheduledValues(t);
      a.out.gain.setValueAtTime(Math.max(EPS, a.out.gain.value || EPS), t);
      a.out.gain.exponentialRampToValueAtTime(EPS, t + 1.2);
      a.srcs.forEach((s) => s.stop(t + 1.3));
      later(() => { try { a.out.disconnect(); } catch (e) { /* ignore */ } }, 1500);
    } catch (e) { note(e); }
  }

  // ---------- public API ----------
  function resume() {
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed' && typeof ctx.resume === 'function') {
      try { const p = ctx.resume(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch (e) { note(e); }
    }
  }

  function unlock() {
    try {
      if (!ctx && !build()) return false;
      resume();
      if (!unlocked) {
        unlocked = true;
        try { // a silent blip some mobile browsers need to open the output
          const b = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
          const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0);
        } catch (e) { /* ignore */ }
      }
      if (ambWanted) startAmbience();
      return true;
    } catch (e) { note(e); return false; }
  }

  function play(name, opts) {
    try {
      if (!ctx || !unlocked || muted) return;
      const def = S[name];
      if (!def) return;
      if (ctx.state !== 'running') { resume(); diag.skipped++; return; }
      const now = ctx.currentTime;
      if (lastAt[name] != null && now - lastAt[name] < def.gap && now >= lastAt[name]) { diag.skipped++; return; }
      voices = voices.filter((e) => e > now);
      if (voices.length >= MAX_VOICES && !def.prio) { diag.skipped++; return; }
      lastAt[name] = now;
      opts = opts || {};
      const vol = clamp(opts.volume == null ? 1 : Number(opts.volume) || 0, 0, 1);
      if (vol <= 0) return;
      const pitch = clamp(Number(opts.pitch) || 0, -24, 24);
      const out = ctx.createGain(); setP(out.gain, def.lvl * vol);
      out.connect(bus);
      if (def.send && roomIn) {
        const sg = ctx.createGain(); setP(sg.gain, def.send);
        out.connect(sg); sg.connect(roomIn);
      }
      const v = { t: now + 0.005, out, pf: Math.pow(2, pitch / 12) };
      def.fn(v);
      voices.push(now + def.dur);
      diag.played++;
      later(() => { try { out.disconnect(); } catch (e) { /* ignore */ } }, (MAX_LEN + 1.6) * 1000);
    } catch (e) { note(e); }
  }

  function setMuted(m) {
    muted = !!m;
    try { if (root.localStorage) root.localStorage.setItem(STORE_KEY, muted ? '1' : '0'); } catch (e) { /* ignore */ }
    try {
      if (ctx && master) {
        const t = ctx.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, t, 0.04);
      }
    } catch (e) { note(e); }
  }

  function isMuted() { return muted; }

  function ambience(on) {
    try {
      ambWanted = !!on;
      if (ambWanted) startAmbience(); else stopAmbience();
    } catch (e) { note(e); }
  }

  VN.Sfx = { unlock, play, setMuted, isMuted, ambience, names: Object.freeze(NAMES.slice()) };
  Object.defineProperty(VN.Sfx, '_diag', { value: () => ({ ...diag, ready: !!ctx, unlocked, ambience: !!amb }), enumerable: false });
  if (typeof module !== 'undefined' && module.exports) module.exports = VN.Sfx;
})(typeof window !== 'undefined' ? window : globalThis);
