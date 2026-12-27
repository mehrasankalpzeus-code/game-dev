// Focus Table: timed rounds together. Say what you'll do, work side by side, check in, take a break and talk.
import {bootSpace, MOODS, h, $, toast, floatEmoji} from './core/ui.js'

const PRESETS = [
  {f: 25, b: 5, label: '25 / 5'},
  {f: 50, b: 10, label: '50 / 10'},
  {f: 90, b: 15, label: '90 / 15'}
]
const R = 118
const CIRC = 2 * Math.PI * R

const table = h('main', {class: 'table-wrap'})
const ring = h(
  'div',
  {class: 'table'},
  h(
    'svg',
    {class: 'ringsvg', viewBox: '0 0 280 280'},
  ),
  h('div', {class: 'center'}, h('div', {class: 'phase'}), h('div', {class: 'clock'}), h('div', {class: 'sub'}), h('div', {class: 'ctl'}))
)
ring.querySelector('svg').innerHTML = `
  <defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#ffb86b"/><stop offset="1" stop-color="#ff7eb6"/></linearGradient>
  <linearGradient id="gb" x1="0" x2="1"><stop offset="0" stop-color="#7ef0c8"/><stop offset="1" stop-color="#8fb8ff"/></linearGradient></defs>
  <circle cx="140" cy="140" r="${R}" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="10"/>
  <circle class="prog" cx="140" cy="140" r="${R}" fill="none" stroke="url(#g)" stroke-width="10" stroke-linecap="round"
    stroke-dasharray="${CIRC}" stroke-dashoffset="${CIRC}" transform="rotate(-90 140 140)"/>`
const seats = h('div', {class: 'seats'})
table.append(seats, ring)
document.body.append(table)

const streak = () => JSON.parse(localStorage.getItem('alongside:streak') || '{"days":[],"rounds":0}')
function bumpStreak() {
  const s = streak()
  const today = new Date().toISOString().slice(0, 10)
  if (!s.days.includes(today)) s.days.push(today)
  s.rounds++
  localStorage.setItem('alongside:streak', JSON.stringify(s))
  return s
}
function streakDays() {
  const s = streak()
  let n = 0
  const d = new Date()
  for (;;) {
    const k = d.toISOString().slice(0, 10)
    if (!s.days.includes(k)) break
    n++
    d.setDate(d.getDate() - 1)
  }
  return n
}

// Soft rain made from filtered noise, so the room has a sound even when it's quiet.
let rain = null
function toggleRain() {
  if (rain) {
    rain.ctx.close()
    rain = null
    return false
  }
  const ctx = new AudioContext()
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const d = buf.getChannelData(0)
  let last = 0
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1
    last = (last + 0.02 * w) / 1.02
    d[i] = last * 3.5
  }
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.loop = true
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 1100
  const g = ctx.createGain()
  g.gain.value = 0.35
  src.connect(lp).connect(g).connect(ctx.destination)
  src.start()
  rain = {ctx}
  return true
}
function chime(up = true) {
  const ctx = new AudioContext()
  const notes = up ? [523, 659, 784] : [784, 659, 523]
  notes.forEach((f, i) => {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'sine'
    o.frequency.value = f
    g.gain.setValueAtTime(0, ctx.currentTime + i * 0.16)
    g.gain.linearRampToValueAtTime(0.18, ctx.currentTime + i * 0.16 + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.16 + 1.2)
    o.connect(g).connect(ctx.destination)
    o.start(ctx.currentTime + i * 0.16)
    o.stop(ctx.currentTime + i * 0.16 + 1.3)
  })
  setTimeout(() => ctx.close(), 2200)
}

bootSpace({
  space: 'focus',
  title: 'Focus Table',
  blurb: 'Sit down, say what you’ll get done, and work side by side on a shared timer. Screens stay soft while you focus. On the break, voices open and you check in.',
  dockExtras: [{id: 'd-rain', icon: '🌧️', label: 'Rain', onclick: () => $('#d-rain').classList.toggle('on', toggleRain())}],
  onReady(hub, shell) {
    const session = hub.state('session', {phase: 'idle', endsAt: 0, focusMin: 25, breakMin: 5, round: 0})
    let lastPhase = session.get()?.phase || 'idle'
    let preset = 0
    const tiles = new Map()

    const startRound = p =>
      session.set(prev => ({phase: 'focus', endsAt: Date.now() + p.f * 60000, focusMin: p.f, breakMin: p.b, round: (prev?.round || 0) + 1}))
    const endNow = () => session.set(prev => ({...prev, phase: 'idle', endsAt: 0}))

    function intentPop() {
      const p = hub.profileState.get()
      const input = h('input', {class: 'field', placeholder: 'This round I’ll… (e.g. finish 3 resume bullets)', maxlength: 70, value: p.intent || ''})
      const el = shell.pop(
        'intent',
        h('h4', {}, 'What will you get done this round?'),
        h(
          'form',
          {
            onsubmit: async e => {
              e.preventDefault()
              await hub.setProfile({intent: input.value.trim().slice(0, 70), check: null})
              shell.closePop()
              render()
            }
          },
          input
        ),
        h('p', {class: 'muted', style: {margin: '10px 2px 0', fontSize: '13px'}}, 'Everyone at the table sees it. Saying it out loud is half the trick.')
      )
      if (el) setTimeout(() => input.focus(), 30)
    }
    shell.intentPop = intentPop

    function checkInPop() {
      const opts = [
        ['done', '✅', 'Did it'],
        ['part', '🌗', 'Got partway'],
        ['nope', '🌧️', 'Got pulled away']
      ]
      shell.pop(
        'check',
        h('h4', {}, 'Round over. How did it go?'),
        h(
          'div',
          {class: 'menu'},
          opts.map(([k, ic, label]) =>
            h(
              'button',
              {
                onclick: async () => {
                  await hub.setProfile({check: k})
                  shell.closePop()
                  if (k !== 'nope') {
                    const s = bumpStreak()
                    toast(`Nice. ${s.rounds} rounds so far, ${streakDays()} day streak.`)
                  }
                  hub.react(ic)
                  render()
                }
              },
              h('span', {style: {fontSize: '26px'}}, ic),
              h('div', {}, label)
            )
          )
        )
      )
    }

    function seatFor(u, i, n) {
      let t = tiles.get(u.id)
      if (!t) {
        const video = h('video', {class: 'screen-live', muted: '', autoplay: '', playsinline: ''})
        video.muted = true
        const el = h(
          'div',
          {class: `seat ${u.self ? 'me' : ''}`},
          h('div', {class: 'mini'}, video, h('div', {class: 'ava'})),
          h('div', {class: 'who'}, h('i', {class: 'mood-dot'}), h('b', {})),
          h('div', {class: 'intent'}),
          h('div', {class: 'check'})
        )
        if (u.self) el.addEventListener('click', intentPop)
        t = {el, video}
        tiles.set(u.id, t)
        seats.append(el)
      }
      const p = u.profile
      const a = Math.PI / 2 + ((i + 0.5) / Math.max(n, 1)) * Math.PI * 2 // two people sit left and right
      t.el.style.setProperty('--x', Math.cos(a).toFixed(3))
      t.el.style.setProperty('--y', Math.sin(a).toFixed(3))
      t.el.style.setProperty('--c', p.color)
      if (t.video.srcObject !== (u.screen || null)) {
        t.video.srcObject = u.screen || null
        if (u.screen) t.video.play().catch(() => {})
      }
      t.el.classList.toggle('live', !!u.screen)
      $('.ava', t.el).textContent = (p.name || '?')[0].toUpperCase()
      $('.who b', t.el).textContent = u.self ? `${p.name} (you)` : p.name
      $('.mood-dot', t.el).className = `mood-dot mood-${p.mood}`
      $('.intent', t.el).textContent = p.intent || (u.self ? 'Tap to say what you’ll do' : p.status || MOODS[p.mood]?.label || '')
      $('.intent', t.el).classList.toggle('empty', !p.intent)
      $('.check', t.el).textContent = {done: '✅ did it', part: '🌗 partway', nope: '🌧️ pulled away'}[p.check] || ''
    }

    function render() {
      const people = [...hub.users.values()].filter(u => u.profile)
      people.sort((a, b) => (b.self ? 1 : 0) - (a.self ? 1 : 0) || (a.profile.since || 0) - (b.profile.since || 0))
      for (const id of [...tiles.keys()]) if (!hub.users.has(id)) {
        tiles.get(id).el.remove()
        tiles.delete(id)
      }
      people.forEach((u, i) => seatFor(u, i, people.length))
      seats.dataset.n = String(people.length)
      tick()
    }
    shell.onRefresh = render
    hub.on('screen', render)
    hub.on('react', ({from, emoji}) => {
      const t = from && tiles.get(from.id)
      const r = (t?.el || ring).getBoundingClientRect()
      floatEmoji(emoji, r.left + r.width / 2, r.top + 10)
    })

    function controls(s) {
      const ctl = $('.ctl', ring)
      ctl.replaceChildren()
      if (s.phase === 'idle') {
        ctl.append(
          h(
            'div',
            {class: 'presets'},
            PRESETS.map((p, i) =>
              h(
                'button',
                {
                  class: `chip ${i === preset ? 'sel' : ''}`,
                  onclick: () => {
                    preset = i
                    controls(session.get())
                  }
                },
                p.label
              )
            )
          ),
          h('button', {class: 'btn primary', onclick: () => startRound(PRESETS[preset])}, 'Start the round for everyone')
        )
      } else {
        ctl.append(h('button', {class: 'btn ghost small', onclick: endNow}, s.phase === 'focus' ? 'End round' : 'Stop for now'))
      }
    }

    let shownPhase = null
    function tick() {
      const s = session.get() || {phase: 'idle'}
      const now = Date.now()
      // Anyone can move the table on when time is up. Everyone computes the same next state.
      if (s.phase === 'focus' && s.endsAt && now >= s.endsAt) {
        session.set(prev => (prev.phase === 'focus' && Date.now() >= prev.endsAt ? {...prev, phase: 'break', endsAt: prev.endsAt + prev.breakMin * 60000} : prev))
      } else if (s.phase === 'break' && s.endsAt && now >= s.endsAt + 60000) {
        session.set(prev => (prev.phase === 'break' && Date.now() >= prev.endsAt + 60000 ? {...prev, phase: 'idle', endsAt: 0} : prev))
      }
      const left = Math.max(0, (s.endsAt || 0) - now)
      const total = (s.phase === 'focus' ? s.focusMin : s.breakMin) * 60000 || 1
      const frac = s.phase === 'idle' ? 0 : 1 - left / total
      const prog = $('.prog', ring)
      prog.style.strokeDashoffset = String(CIRC * (1 - frac))
      prog.setAttribute('stroke', s.phase === 'break' ? 'url(#gb)' : 'url(#g)')
      const mm = Math.floor(left / 60000)
      const ss = Math.floor((left % 60000) / 1000)
      $('.clock', ring).textContent = s.phase === 'idle' ? '☕' : `${mm}:${String(ss).padStart(2, '0')}`
      $('.phase', ring).textContent = s.phase === 'focus' ? `Focus · round ${s.round}` : s.phase === 'break' ? (left ? 'Break · talk, stretch' : 'Ready for another?') : 'Waiting to start'
      const n = hub.others().length + 1
      $('.sub', ring).textContent =
        s.phase === 'focus' ? `${n} at the table · screens stay soft` : s.phase === 'break' ? 'Voices are open' : `${n} at the table · ${streakDays() ? `${streakDays()} day streak` : 'first round today'}`
      document.body.dataset.phase = s.phase
      if (shownPhase !== s.phase) {
        shownPhase = s.phase
        controls(s)
      }
    }
    setInterval(tick, 500)

    session.onChange(async s => {
      if (!s) return
      if (s.phase !== lastPhase) {
        const was = lastPhase
        lastPhase = s.phase
        if (s.phase === 'focus') {
          chime(true)
          if (hub.profileState.get().mic) {
            await hub.setMic(false)
            toast('Round started. I muted you so everyone can focus.')
          } else toast('Round started. Heads down.')
          if (!hub.profileState.get().intent) intentPop()
          await hub.setProfile({check: null, mood: 'focus'})
        }
        if (s.phase === 'break' && was === 'focus') {
          chime(false)
          checkInPop()
          await hub.setProfile({mood: 'open'})
          toast('Break. Turn on 🎙️ Voice to talk.')
          // Pretend friends check in too.
          hub.others().filter(u => u.demo).forEach(u => (u.profile.check = ['done', 'done', 'part'][Math.floor(Math.random() * 3)]))
        }
        if (s.phase === 'idle' && was !== 'idle') await hub.setProfile({intent: '', check: null})
      }
      render()
    })
    render()
    // Pretend friends get intentions.
    hub.on('join', u => {
      if (u?.demo) u.profile.intent = {Riya: 'ship the login screen', Kabir: 'clear 20 emails', Dev: 'score 6 suppliers', Tara: 'hero section copy'}[u.profile.name] || ''
      render()
    })
    hub.others().filter(u => u.demo).forEach(u => hub.emit('join', u))
  }
})
