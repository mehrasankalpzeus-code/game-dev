// Smoke test for src/audio.js.
// (a) Plain Node, no AudioContext: every call is a silent no-op and never throws.
// (b) A strict fake AudioContext that records nodes and rejects bad WebAudio usage
//     (non-finite values, exponential ramps to <= 0, double start/stop, missing targets).
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import vm from 'vm';
import assert from 'assert/strict';

const here = new URL('.', import.meta.url);
const SRC = readFileSync(new URL('../src/audio.js', here), 'utf8');
const SPEC = readFileSync(new URL('../docs/SPEC.md', here), 'utf8');

// Required names, parsed straight from SPEC.md
const req = SPEC.split('Required names:')[1].split('Keep total master volume')[0]
  .replace(/\([^)]*\)/g, '').split(',').map((s) => s.trim().replace(/\.$/, '')).filter(Boolean);
assert.ok(req.length >= 30, 'parsed required names from SPEC.md: ' + req.length);

let passed = 0;
const ok = (msg) => { passed++; console.log('  ok  ' + msg); };

// ---------- (a) no AudioContext ----------
console.log('(a) plain Node, no AudioContext');
{
  const require = createRequire(import.meta.url);
  assert.equal(typeof globalThis.AudioContext, 'undefined');
  const Sfx = require('../src/audio.js');
  assert.equal(globalThis.VN.Sfx, Sfx);
  for (const k of ['unlock', 'play', 'setMuted', 'isMuted', 'ambience']) assert.equal(typeof Sfx[k], 'function', k);
  assert.ok(Array.isArray(Sfx.names));
  assert.equal(Sfx.unlock(), false);
  for (const n of Sfx.names) Sfx.play(n);
  Sfx.play(n0());
  Sfx.play('no-such-sound', { volume: 2, pitch: 'x' });
  Sfx.play();
  Sfx.ambience(true); Sfx.ambience(false);
  Sfx.setMuted(true); assert.equal(Sfx.isMuted(), true);
  Sfx.setMuted(false); assert.equal(Sfx.isMuted(), false);
  assert.equal(Sfx._diag().errors, 0);
  ok('every call is a silent no-op, nothing throws');
  for (const n of req) assert.ok(Sfx.names.includes(n), 'missing required name: ' + n);
  ok(`all ${req.length} required names present`);
}
function n0() { return 'click'; }

// ---------- (b) strict fake AudioContext ----------
console.log('(b) fake AudioContext');
const log = { created: {}, starts: [], maxStop: 0, connectsToParam: 0 };
function bad(msg) { throw new Error('WebAudio misuse: ' + msg); }
const fin = (x, what) => { if (typeof x !== 'number' || !Number.isFinite(x)) bad(what + ' not finite: ' + x); };
class Param {
  constructor(v) { this._v = v; this.events = []; }
  get value() { return this._v; }
  set value(v) { fin(v, 'param.value'); this._v = v; }
  setValueAtTime(v, t) { fin(v, 'setValueAtTime v'); fin(t, 'setValueAtTime t'); if (t < 0) bad('negative time'); this.events.push(['set', v, t]); return this; }
  linearRampToValueAtTime(v, t) { fin(v, 'linRamp v'); fin(t, 'linRamp t'); this.events.push(['lin', v, t]); return this; }
  exponentialRampToValueAtTime(v, t) { fin(v, 'expRamp v'); fin(t, 'expRamp t'); if (v <= 0) bad('exponential ramp to ' + v); this.events.push(['exp', v, t]); return this; }
  setTargetAtTime(v, t, c) { fin(v, 'target v'); fin(t, 'target t'); fin(c, 'target c'); this.events.push(['tgt', v, t]); return this; }
  cancelScheduledValues(t) { fin(t, 'cancel t'); this.events = []; return this; }
}
class Node {
  constructor(ctx, kind) { this.context = ctx; this.kind = kind; this.outs = []; log.created[kind] = (log.created[kind] || 0) + 1; }
  connect(d) {
    if (!d) bad(this.kind + '.connect(undefined)');
    if (d instanceof Param) log.connectsToParam++;
    else if (!(d instanceof Node)) bad(this.kind + '.connect(non-node)');
    this.outs.push(d); return d;
  }
  disconnect() { this.outs = []; }
}
class Source extends Node {
  start(t = 0, off = 0) { fin(t, 'start t'); fin(off, 'start offset'); if (this._s) bad(this.kind + ' started twice'); this._s = true; this.t0 = t; log.starts.push(this); }
  stop(t = 0) { fin(t, 'stop t'); if (!this._s) bad(this.kind + ' stopped before start'); if (this._e) bad(this.kind + ' stopped twice'); this._e = true; this.t1 = t; }
}
class Osc extends Source { constructor(c) { super(c, 'oscillator'); this.type = 'sine'; this.frequency = new Param(440); this.detune = new Param(0); } }
class Buf { constructor(ch, len, sr) { if (!(len > 0)) bad('buffer length ' + len); this.numberOfChannels = ch; this.length = len; this.sampleRate = sr; this._d = Array.from({ length: ch }, () => new Float32Array(len)); } getChannelData(i) { return this._d[i]; } }
class BufSrc extends Source { constructor(c) { super(c, 'bufferSource'); this.buffer = null; this.loop = false; this.playbackRate = new Param(1); }
  start(t, off) { if (!this.buffer) bad('bufferSource without buffer'); super.start(t, off); } }
class FakeAudioContext {
  constructor() { this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 8000; this.destination = new Node(this, 'destination'); FakeAudioContext.instances++; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  createGain() { const n = new Node(this, 'gain'); n.gain = new Param(1); return n; }
  createOscillator() { return new Osc(this); }
  createBufferSource() { return new BufSrc(this); }
  createBuffer(ch, len, sr) { return new Buf(ch, len, sr); }
  createBiquadFilter() { const n = new Node(this, 'biquad'); n.type = 'lowpass'; n.frequency = new Param(350); n.Q = new Param(1); n.gain = new Param(0); return n; }
  createDynamicsCompressor() { const n = new Node(this, 'compressor'); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(0); return n; }
  createConvolver() { const n = new Node(this, 'convolver'); n.buffer = null; n.normalize = true; return n; }
  createDelay() { const n = new Node(this, 'delay'); n.delayTime = new Param(0); return n; }
}
FakeAudioContext.instances = 0;

const warnings = [];
// Timers are captured so the test can run ambience murmurs and cleanups on demand.
let timers = new Map(); let tid = 0;
const fakeSetTimeout = (fn, ms) => { const id = ++tid; timers.set(id, fn); return id; };
const fakeClearTimeout = (id) => timers.delete(id);
function flush() { const fns = [...timers.values()]; timers = new Map(); fns.forEach((f) => f()); return fns.length; }
const sandbox = {
  AudioContext: FakeAudioContext, setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout, console: { ...console, warn: (...a) => warnings.push(a) },
  localStorage: { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } },
  Math, Object, Array, Number, Promise, Error,
};
vm.createContext(sandbox);
vm.runInContext(SRC, sandbox, { filename: 'audio.js' });
const Sfx = sandbox.VN.Sfx;
const total = () => Object.values(log.created).reduce((a, b) => a + b, 0);

// nothing before unlock
Sfx.play('chip'); Sfx.ambience(true);
assert.equal(FakeAudioContext.instances, 0, 'no context before unlock');
assert.equal(total(), 0);
ok('silent before unlock(): no context, no nodes (autoplay safe)');

assert.equal(Sfx.unlock(), true);
assert.equal(FakeAudioContext.instances, 1);
const ctx = log.starts[0].context;
assert.equal(ctx.state, 'running', 'unlock resumes a suspended context');
assert.ok(log.created.compressor === 1 && log.created.convolver === 1, 'master compressor and room');
const amb = Sfx._diag().ambience;
assert.equal(amb, true, 'ambience requested before unlock starts on unlock');
const loops = log.starts.filter((s) => s.buffer && s.loop);
assert.ok(loops.length >= 1, 'ambience loops a buffer');
Sfx.unlock(); assert.equal(FakeAudioContext.instances, 1, 'unlock twice reuses the context');
ok('unlock() creates and resumes one context; pending ambience starts');

// every name
const per = {};
for (const n of Sfx.names) {
  ctx.currentTime += 3; // let previous voices finish
  const before = log.starts.length, nb = total();
  Sfx.play(n, { volume: 0.8, pitch: 0 });
  const mine = log.starts.slice(before);
  assert.ok(mine.length > 0, n + ' started no sources');
  for (const s of mine) {
    assert.ok(s._e, n + ': a ' + s.kind + ' was never stopped');
    assert.ok(s.t0 >= ctx.currentTime - 1e-9, n + ': starts in the past');
    assert.ok(s.t1 - ctx.currentTime <= 2.5 + 1e-6, n + ': runs past 2.5s (' + (s.t1 - ctx.currentTime).toFixed(2) + ')');
  }
  per[n] = { nodes: total() - nb, len: Math.max(...mine.map((s) => s.t1)) - ctx.currentTime };
}
for (const n of req) assert.ok(per[n], 'required name did not play: ' + n);
ok(`played all ${Sfx.names.length} names; every source stops within 2.5s`);
console.log('       ' + Object.entries(per).map(([n, p]) => `${n} ${p.len.toFixed(2)}s`).join(', '));

// pitch and volume options, odd input
ctx.currentTime += 3;
Sfx.play('win', { pitch: 12, volume: 0.3 }); Sfx.play('card', { pitch: -40 }); Sfx.play('chips', { volume: 'loud' });
Sfx.play('nope'); Sfx.play(undefined); Sfx.play('tick', null);
ok('pitch/volume options and unknown names are safe');

// throttle
ctx.currentTime += 3;
let b = log.starts.length; Sfx.play('tick'); const one = log.starts.length - b;
b = log.starts.length; for (let i = 0; i < 10; i++) Sfx.play('tick'); assert.equal(log.starts.length - b, 0, 'rapid ticks are throttled');
ctx.currentTime += 0.05; b = log.starts.length; Sfx.play('tick'); assert.equal(log.starts.length - b, one, 'tick plays again after its gap');
ok('rapid repeats of the same sound are throttled');

// voice cap
ctx.currentTime += 3;
b = log.starts.length;
for (let i = 0; i < 60; i++) { ctx.currentTime += 0.081; Sfx.play('chips'); }
const capped = Sfx._diag().skipped;
assert.ok(capped > 0, 'voice cap drops excess voices');
ok('voice cap keeps a pile-up from getting harsh');

// mute
ctx.currentTime += 3;
Sfx.setMuted(true); assert.equal(Sfx.isMuted(), true);
b = total(); Sfx.play('win'); assert.equal(total(), b, 'muted play creates nothing');
Sfx.setMuted(false); ctx.currentTime += 3; b = total(); Sfx.play('win'); assert.ok(total() > b, 'unmuted plays again');
ok('setMuted/isMuted work with localStorage blocked');

// ambience on/off
Sfx.ambience(false); assert.equal(Sfx._diag().ambience, false);
assert.ok(loops.every((s) => s._e), 'ambience loops stopped');
Sfx.ambience(true); Sfx.ambience(true); assert.equal(Sfx._diag().ambience, true);
b = log.starts.length;
for (let i = 0; i < 12; i++) { ctx.currentTime += 4; flush(); }
assert.ok(log.starts.length > b + 3, 'distant slot murmurs keep scheduling while ambience is on');
Sfx.ambience(false); Sfx.ambience(false);
flush(); flush(); assert.equal(timers.size, 0, 'no murmur timer left after ambience(false)');
ok('ambience(true/false) starts and stops cleanly, idempotent');

// suspended again (tab backgrounded): play resumes instead of piling sounds up
ctx.state = 'suspended'; ctx.currentTime += 3; b = log.starts.length; Sfx.play('chip');
assert.equal(log.starts.length, b); assert.equal(ctx.state, 'running');
ok('a suspended context is resumed, nothing queued meanwhile');

const d = Sfx._diag();
assert.equal(d.errors, 0, 'internal errors: ' + (d.lastError && d.lastError.stack));
assert.ok(log.connectsToParam > 0);
console.log(`\n${passed} checks passed. nodes created: ${total()}, internal errors: ${d.errors}`);
