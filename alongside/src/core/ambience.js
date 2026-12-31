// Room sound: the bits that make it feel like you're actually in a room with people.
//  - Soft keyboard clicks from friends whose screens are busy.
//  - Voices that come from where a friend sits (left or right).
//  - A shared room radio (café murmur or lo-fi) that everyone hears together.
// Everything here is made in the browser with Web Audio. No sound files, nothing downloaded.

let ctx = null
export function audioCtx() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext
    if (!C) return null
    ctx = new C()
    const wake = () => ctx.state === 'suspended' && ctx.resume().catch(() => {})
    addEventListener('pointerdown', wake)
    addEventListener('keydown', wake)
    wake()
  }
  return ctx
}

function noiseBuffer(ac, seconds, kind = 'white') {
  const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * seconds), ac.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1
    if (kind === 'brown') {
      last = (last + 0.02 * w) / 1.02
      d[i] = last * 3.5
    } else d[i] = w
  }
  return buf
}

// ---------- Typing ----------
// Each friend gets a little "keyboard" that clicks faster when their screen is busier.
export class Typing {
  constructor() {
    this.on = localStorage.getItem('alongside.typing') !== 'off'
    this.boards = new Map() // id -> {level, pan, vol, next, out}
    this.clicks = 0
    this.timer = setInterval(() => this.#tick(), 40)
  }
  setOn(v) {
    this.on = v
    localStorage.setItem('alongside.typing', v ? 'on' : 'off')
  }
  // level 0..1 = how busy their screen looks. pan -1..1. vol 0..1.
  set(id, {level, pan, vol}) {
    let b = this.boards.get(id)
    if (!b) {
      b = {level: 0, pan: 0, vol: 1, next: 0, burst: 0}
      this.boards.set(id, b)
    }
    if (level != null) b.level = level
    if (pan != null) b.pan = pan
    if (vol != null) b.vol = vol
  }
  drop(id) {
    const b = this.boards.get(id)
    if (b?.out) b.out.disconnect()
    this.boards.delete(id)
  }
  #out(b) {
    const ac = audioCtx()
    if (!b.out) {
      const g = ac.createGain()
      const p = ac.createStereoPanner ? ac.createStereoPanner() : null
      if (p) g.connect(p).connect(ac.destination)
      else g.connect(ac.destination)
      b.out = g
      b.panner = p
    }
    b.out.gain.value = b.vol
    if (b.panner) b.panner.pan.value = Math.max(-1, Math.min(1, b.pan))
    return b.out
  }
  #tick() {
    if (!this.on) return
    const ac = audioCtx()
    if (!ac || ac.state !== 'running') return
    if (!this.click) this.click = noiseBuffer(ac, 0.05)
    const now = performance.now()
    for (const b of this.boards.values()) {
      // Typing changes a screen a little (a few letters at a time). A still screen means nobody's typing,
      // and a screen changing a lot means they're scrolling or watching something, so no keys then either.
      const k = b.level > 0.2 ? 0 : Math.min(1, (b.level - 0.002) / 0.04)
      if (k <= 0 || b.vol < 0.03) continue
      if (now < b.next) continue
      const out = this.#out(b)
      const t = ac.currentTime + Math.random() * 0.02
      const space = Math.random() < 0.12
      this.#key(ac, out, t, space)
      b.clicks = (b.clicks || 0) + 1
      // People type in little bursts with pauses, not like a metronome.
      if (b.burst <= 0) b.burst = 3 + Math.floor(Math.random() * 9)
      b.burst--
      const rate = 3 + k * 8 // keys per second
      b.next = now + (b.burst === 0 ? 350 + Math.random() * 900 : (1000 / rate) * (0.6 + Math.random() * 0.8))
    }
  }
  #key(ac, out, t, space) {
    this.clicks++
    const src = ac.createBufferSource()
    src.buffer = this.click
    src.playbackRate.value = space ? 0.55 : 0.85 + Math.random() * 0.4
    const bp = ac.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.value = space ? 700 : 1700 + Math.random() * 1600
    bp.Q.value = space ? 1.2 : 2.5
    const g = ac.createGain()
    const peak = (space ? 0.09 : 0.06) * (0.7 + Math.random() * 0.6)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(peak, t + 0.002)
    g.gain.exponentialRampToValueAtTime(0.0001, t + (space ? 0.07 : 0.035))
    src.connect(bp).connect(g).connect(out)
    src.start(t)
    src.stop(t + 0.08)
  }
}

// Tells how busy a screen is from tiny frame differences (0 = still, 1 = lots moving).
const probe = document.createElement('canvas')
probe.width = 32
probe.height = 18
const pctx = probe.getContext('2d', {willReadFrequently: true})
export function busyness(video, prevRef) {
  if (!video?.srcObject || !video.videoWidth) return 0
  pctx.drawImage(video, 0, 0, 32, 18)
  const d = pctx.getImageData(0, 0, 32, 18).data
  let val = 0
  if (prevRef.prev) {
    let s = 0
    for (let i = 0; i < d.length; i += 4) s += Math.abs(d[i] - prevRef.prev[i]) + Math.abs(d[i + 1] - prevRef.prev[i + 1])
    val = Math.min(1, s / (32 * 18 * 18))
  }
  prevRef.prev = d.slice()
  return val
}

// ---------- Voices from where people sit ----------
// The <audio> element stays (Chrome needs it for a friend's call audio to flow), but it's muted
// and the sound goes through a panner instead, so a friend on your left sounds like they're on your left.
export function spatialVoice(audioEl, stream) {
  const ac = audioCtx()
  if (!ac || !ac.createStereoPanner) return null
  try {
    const src = ac.createMediaStreamSource(stream)
    const g = ac.createGain()
    const p = ac.createStereoPanner()
    src.connect(g).connect(p).connect(ac.destination)
    audioEl.muted = true
    return {
      setVolume: v => (g.gain.value = Math.max(0, Math.min(1, v))),
      setPan: v => (p.pan.value = Math.max(-1, Math.min(1, v))),
      stop() {
        try {
          src.disconnect()
          p.disconnect()
        } catch {}
      }
    }
  } catch {
    return null
  }
}

// ---------- Room radio ----------
export const STATIONS = {
  off: {label: 'Off', icon: '🔈'},
  cafe: {label: 'Café', icon: '☕', blurb: 'Murmur, cups, a busy little café'},
  lofi: {label: 'Lo-fi', icon: '🎧', blurb: 'Slow chords and soft drums'},
  rain: {label: 'Rain', icon: '🌧️', blurb: 'Rain on the window'}
}

export class Radio {
  constructor() {
    this.station = 'off'
    this.mine = localStorage.getItem('alongside.radio.mute') === '1' ? 0 : +(localStorage.getItem('alongside.radio.vol') || 0.6)
    this.nodes = null
  }
  setVolume(v) {
    this.mine = v
    localStorage.setItem('alongside.radio.vol', String(v))
    localStorage.setItem('alongside.radio.mute', v === 0 ? '1' : '0')
    if (this.nodes) this.nodes.master.gain.setTargetAtTime(v * 0.55, audioCtx().currentTime, 0.2)
  }
  play(station) {
    if (station === this.station) return
    this.stop()
    this.station = station
    if (station === 'off' || !STATIONS[station]) return
    const ac = audioCtx()
    if (!ac) return
    const master = ac.createGain()
    master.gain.value = 0
    master.gain.setTargetAtTime(this.mine * 0.55, ac.currentTime, 0.8)
    master.connect(ac.destination)
    this.nodes = {master, stops: []}
    if (station === 'cafe') this.#cafe(ac, master)
    if (station === 'lofi') this.#lofi(ac, master)
    if (station === 'rain') this.#rain(ac, master)
  }
  stop() {
    const n = this.nodes
    this.station = 'off'
    if (!n) return
    this.nodes = null
    const ac = audioCtx()
    n.master.gain.setTargetAtTime(0, ac.currentTime, 0.3)
    setTimeout(() => {
      n.stops.forEach(f => f())
      n.master.disconnect()
    }, 1500)
  }
  #loopNoise(ac, kind, seconds = 4) {
    const s = ac.createBufferSource()
    s.buffer = noiseBuffer(ac, seconds, kind)
    s.loop = true
    s.start()
    this.nodes.stops.push(() => s.stop())
    return s
  }
  #every(ms, fn) {
    const id = setInterval(fn, ms)
    this.nodes.stops.push(() => clearInterval(id))
  }

  #rain(ac, out) {
    const lp = ac.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 1100
    const g = ac.createGain()
    g.gain.value = 0.7
    this.#loopNoise(ac, 'brown').connect(lp).connect(g).connect(out)
    // Drops tapping on the glass.
    const tick = noiseBuffer(ac, 0.03)
    this.#every(90, () => {
      if (Math.random() > 0.35) return
      const t = ac.currentTime + Math.random() * 0.08
      const s = ac.createBufferSource()
      s.buffer = tick
      const bp = ac.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 2500 + Math.random() * 3000
      bp.Q.value = 6
      const dg = ac.createGain()
      dg.gain.setValueAtTime(0.05 * Math.random(), t)
      dg.gain.exponentialRampToValueAtTime(0.0001, t + 0.03)
      s.connect(bp).connect(dg).connect(out)
      s.start(t)
    })
  }

  #cafe(ac, out) {
    // Room tone.
    const lp = ac.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 380
    const tone = ac.createGain()
    tone.gain.value = 0.55
    this.#loopNoise(ac, 'brown', 6).connect(lp).connect(tone).connect(out)
    // Murmur of people talking: band-passed noise that swells and fades like voices.
    for (let i = 0; i < 3; i++) {
      const bp = ac.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 350 + i * 220
      bp.Q.value = 1.4
      const g = ac.createGain()
      g.gain.value = 0.0
      const p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain()
      if (p.pan) p.pan.value = (i - 1) * 0.6
      this.#loopNoise(ac, 'white', 5).connect(bp).connect(g).connect(p).connect(out)
      this.#every(180, () => {
        const target = Math.random() < 0.55 ? 0.05 + Math.random() * 0.1 : 0.01
        g.gain.setTargetAtTime(target, ac.currentTime, 0.12)
      })
    }
    // Cups and spoons now and then.
    this.#every(1200, () => {
      if (Math.random() > 0.3) return
      const t = ac.currentTime + Math.random() * 0.5
      const f = 1800 + Math.random() * 2200
      for (const [mult, amp] of [[1, 0.05], [2.76, 0.02], [5.4, 0.01]]) {
        const o = ac.createOscillator()
        o.frequency.value = f * mult
        const g = ac.createGain()
        g.gain.setValueAtTime(amp, t)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5)
        const p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain()
        if (p.pan) p.pan.value = Math.random() * 1.6 - 0.8
        o.connect(g).connect(p).connect(out)
        o.start(t)
        o.stop(t + 0.55)
      }
    })
  }

  #lofi(ac, out) {
    const bus = ac.createGain()
    bus.gain.value = 2.2
    const warm = ac.createBiquadFilter()
    warm.type = 'lowpass'
    warm.frequency.value = 1500
    bus.connect(warm).connect(out)
    // Vinyl hiss and crackle.
    const hissF = ac.createBiquadFilter()
    hissF.type = 'highpass'
    hissF.frequency.value = 3000
    const hiss = ac.createGain()
    hiss.gain.value = 0.012
    this.#loopNoise(ac, 'white').connect(hissF).connect(hiss).connect(out)
    const pop = noiseBuffer(ac, 0.01)
    this.#every(70, () => {
      if (Math.random() > 0.12) return
      const s = ac.createBufferSource()
      s.buffer = pop
      const g = ac.createGain()
      g.gain.value = 0.03 * Math.random()
      s.connect(g).connect(out)
      s.start(ac.currentTime + Math.random() * 0.05)
    })
    // Four slow jazzy chords, 70 bpm, with a soft kick, snare brush and hats.
    const chords = [
      [53, 57, 60, 64], // Fmaj7
      [52, 55, 59, 62], // Em7
      [50, 53, 57, 60], // Dm7
      [48, 52, 55, 59] // Cmaj7
    ]
    const hz = m => 440 * Math.pow(2, (m - 69) / 12)
    const beat = 60 / 70
    const snareBuf = noiseBuffer(ac, 0.25)
    let nextBeat = ac.currentTime + 0.2
    let n = 0
    const pad = (t, notes) => {
      for (const m of notes) {
        for (const det of [-6, 6]) {
          const o = ac.createOscillator()
          o.type = 'triangle'
          o.frequency.value = hz(m)
          o.detune.value = det
          const g = ac.createGain()
          g.gain.setValueAtTime(0, t)
          g.gain.linearRampToValueAtTime(0.022, t + 0.25)
          g.gain.setTargetAtTime(0.0001, t + beat * 3.6, 0.35)
          o.connect(g).connect(bus)
          o.start(t)
          o.stop(t + beat * 4 + 1.5)
        }
      }
      // Bass on the root.
      const b = ac.createOscillator()
      b.type = 'sine'
      b.frequency.value = hz(notes[0] - 24)
      const bg = ac.createGain()
      bg.gain.setValueAtTime(0, t)
      bg.gain.linearRampToValueAtTime(0.12, t + 0.03)
      bg.gain.setTargetAtTime(0.0001, t + beat * 1.5, 0.3)
      b.connect(bg).connect(bus)
      b.start(t)
      b.stop(t + beat * 4)
    }
    const kick = t => {
      const o = ac.createOscillator()
      o.frequency.setValueAtTime(110, t)
      o.frequency.exponentialRampToValueAtTime(45, t + 0.15)
      const g = ac.createGain()
      g.gain.setValueAtTime(0.22, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3)
      o.connect(g).connect(bus)
      o.start(t)
      o.stop(t + 0.32)
    }
    const brush = (t, amp, len, freq) => {
      const s = ac.createBufferSource()
      s.buffer = snareBuf
      const f = ac.createBiquadFilter()
      f.type = 'bandpass'
      f.frequency.value = freq
      f.Q.value = 0.8
      const g = ac.createGain()
      g.gain.setValueAtTime(amp, t)
      g.gain.exponentialRampToValueAtTime(0.0001, t + len)
      s.connect(f).connect(g).connect(bus)
      s.start(t)
    }
    this.#every(100, () => {
      while (nextBeat < ac.currentTime + 0.5) {
        const t = nextBeat
        const inBar = n % 4
        if (inBar === 0) pad(t, chords[Math.floor(n / 4) % chords.length])
        if (inBar === 0 || (inBar === 2 && Math.random() < 0.7)) kick(t)
        if (inBar === 1 || inBar === 3) brush(t, 0.07, 0.18, 1800)
        // Swung hats.
        brush(t, 0.02, 0.05, 7000)
        brush(t + beat * 0.62, 0.014, 0.04, 7000)
        nextBeat += beat
        n++
      }
    })
  }
}
