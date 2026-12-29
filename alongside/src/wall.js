// Window Wall: everyone's screen as a small, slow, living tile. Glance, don't switch.
import {bootSpace, MOODS, h, $, floatEmoji, timeAgo, toast} from './core/ui.js'

const stage = h('main', {class: 'wall'})
const empty = h(
  'div',
  {class: 'empty'},
  h('div', {class: 'orb'}),
  h('h3', {}, 'The wall is quiet'),
  h('p', {}, 'Tap ✦ Invite and send the link to your friends, or turn on 🎭 Pretend to see how it feels when it’s full.')
)
document.body.append(stage)

const tiles = new Map() // userId -> {el, video, spark, hist}
let focusId = null

bootSpace({
  space: 'wall',
  title: 'Window Wall',
  blurb: 'Everyone’s screen sits on the wall as a postcard that refreshes every 15 seconds, so you can glance over like you would at a desk next to you. Lean in on anyone to see them live.',
  // Postcards by default (light on data). Add ?live=1 to stream every screen as slow video instead.
  postcards: !new URLSearchParams(location.search).has('live'),
  onReady(hub, shell) {
    const render = () => {
      const people = [...hub.users.values()].filter(u => u.profile)
      people.sort((a, b) => (a.self ? 1 : 0) - (b.self ? 1 : 0) || (a.profile.since || 0) - (b.profile.since || 0))
      for (const id of [...tiles.keys()]) if (!hub.users.has(id)) {
        tiles.get(id).el.remove()
        tiles.delete(id)
      }
      for (const u of people) upsertTile(hub, u)
      const others = people.filter(u => !u.self)
      if (!others.length) stage.append(empty)
      else empty.remove()
      people.forEach((u, i) => (tiles.get(u.id).el.style.order = String(i)))
      stage.classList.toggle('focused', !!focusId && tiles.has(focusId))
      stage.dataset.count = String(others.length)
      tiles.forEach((t, id) => {
        t.el.classList.toggle('big', id === focusId)
        const u = hub.users.get(id)
        if (u) updateMeta(t, u)
      })
      layout()
    }
    // Pick the number of columns that makes the tiles as big as possible.
    const layout = () => {
      const n = tiles.size
      const W = stage.clientWidth
      const H = stage.clientHeight
      const gap = 16
      const ratio = 11 / 16 // screen plus the name row
      let best = {cols: 1, tw: W, th: W * ratio}
      if (W < 640) best = {cols: 1, tw: W, th: Math.min(W * ratio, H * 0.62)}
      else
        for (let cols = 1; cols <= n; cols++) {
          const rows = Math.ceil(n / cols)
          const tw = Math.min((W - gap * (cols - 1)) / cols, (H - gap * (rows - 1)) / rows / ratio)
          if (tw > (best.fit || 0)) best = {cols, tw, th: tw * ratio, fit: tw}
        }
      stage.style.setProperty('--cols', best.cols)
      stage.style.setProperty('--tw', `${Math.floor(best.tw)}px`)
      stage.style.setProperty('--th', `${Math.floor(best.th)}px`)
      stage.classList.toggle('tall', Math.ceil(n / best.cols) * (best.th + gap) > H)
    }
    addEventListener('resize', layout)
    shell.onRefresh = render
    hub.on('screen', render)
    hub.on('card', u => {
      const t = tiles.get(u.id)
      if (t) upsertTile(hub, u)
    })
    hub.on('leave', u => {
      if (u.id === focusId) focusId = null
      render()
    })
    hub.on('react', ({from, emoji}) => {
      const t = from && tiles.get(from.id)
      const r = (t?.el || stage).getBoundingClientRect()
      floatEmoji(emoji, r.left + r.width / 2, r.top + r.height / 2)
    })
    stage.setLeanHandler = (id, on) => {
      if (focusId && focusId !== id) hub.leanIn(focusId, false)
      focusId = on ? id : null
      const u = hub.users.get(id)
      if (u && !u.demo && !u.self) hub.leanIn(id, on)
      render()
    }
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && focusId) stage.setLeanHandler(focusId, false)
    })
    setInterval(() => {
      tiles.forEach((t, id) => {
        const u = hub.users.get(id)
        if (u) updateMeta(t, u)
        sampleActivity(t)
      })
    }, 2000)
    render()
  }
})

function upsertTile(hub, u) {
  let t = tiles.get(u.id)
  if (!t) {
    const video = h('video', {class: 'screen-live', muted: '', autoplay: '', playsinline: ''})
    const card = h('img', {class: 'screen-card', alt: ''})
    video.muted = true
    const spark = h('canvas', {class: 'spark', width: 60, height: 18})
    const lean = h('button', {class: 'tbtn', title: 'Lean in', onclick: () => stage.setLeanHandler(u.id, t.el.classList.contains('big') ? false : true)}, '⤢')
    const poke = h('button', {class: 'tbtn', title: 'Poke', onclick: () => hub.react('👋', u.id)}, '👋')
    const pip = h(
      'button',
      {
        class: 'tbtn hide-sm',
        title: 'Float this screen over your apps',
        onclick: () => (video.srcObject ? video.requestPictureInPicture().catch(() => toast('Floating needs Chrome or Edge.')) : toast('They aren’t sharing a screen.'))
      },
      '🪟'
    )
    const el = h(
      'article',
      {class: `tile ${u.self ? 'me' : ''}`},
      h('div', {class: 'glass'}, card, video, h('div', {class: 'nosig'}, h('div', {class: 'ava'}), h('div', {class: 'nmood'}))),
      h(
        'footer',
        {},
        h('i', {class: 'mood-dot'}),
        h('b', {class: 'nm'}),
        h('span', {class: 'st'}),
        h('span', {class: 'spacer'}),
        spark,
        h('span', {class: 'q'})
      ),
      h('div', {class: 'tools'}, u.self ? null : [lean, poke], pip)
    )
    el.addEventListener('dblclick', () => !u.self && stage.setLeanHandler(u.id, !el.classList.contains('big')))
    t = {el, video, card, spark, hist: [], prev: null}
    tiles.set(u.id, t)
    stage.append(el)
  }
  const p = u.profile
  t.el.style.setProperty('--c', p.color)
  if (t.video.srcObject !== (u.screen || null)) {
    t.video.srcObject = u.screen || null
    if (u.screen) t.video.play().catch(() => {})
  }
  t.el.classList.toggle('live', !!u.screen)
  if (t.cardUrl !== u.card) {
    t.cardUrl = u.card
    if (u.card) t.card.src = u.card
    else t.card.removeAttribute('src')
  }
  t.el.classList.toggle('carded', !!u.card && !u.screen)
  t.el.classList.toggle('blurred', !!p.blur)
  updateMeta(t, u)
}

function updateMeta(t, u) {
  const p = u.profile
  const m = MOODS[p.mood] || MOODS.focus
  $('.nm', t.el).textContent = u.self ? `${p.name} (you)` : p.name
  $('.st', t.el).textContent = p.status ? `· ${p.status}` : `· ${m.label.toLowerCase()}`
  $('.mood-dot', t.el).className = `mood-dot mood-${p.mood}`
  $('.ava', t.el).textContent = (p.name || '?').slice(0, 1).toUpperCase()
  $('.nmood', t.el).textContent = `${m.icon} ${p.status || m.label} · here ${timeAgo(p.since || Date.now())}`
  const big = t.el.classList.contains('big')
  $('.q', t.el).textContent = !u.screen ? (u.card ? `postcard · ${timeAgo(u.cardAt || Date.now())}` : '') : u.self ? 'you' : p.blur ? 'blurred' : big ? 'live' : 'ambient'
}

// How busy a screen looks, from tiny frame differences. Shown as a soft sparkline.
const probe = document.createElement('canvas')
probe.width = 32
probe.height = 18
const pctx = probe.getContext('2d', {willReadFrequently: true})
function sampleActivity(t) {
  const v = t.video
  let val = 0
  if (v.srcObject && v.videoWidth) {
    pctx.drawImage(v, 0, 0, 32, 18)
    const d = pctx.getImageData(0, 0, 32, 18).data
    if (t.prev) {
      let s = 0
      for (let i = 0; i < d.length; i += 4) s += Math.abs(d[i] - t.prev[i]) + Math.abs(d[i + 1] - t.prev[i + 1])
      val = Math.min(1, s / (32 * 18 * 18))
    }
    t.prev = d.slice()
  }
  t.hist.push(val)
  if (t.hist.length > 30) t.hist.shift()
  const c = t.spark.getContext('2d')
  c.clearRect(0, 0, 60, 18)
  c.strokeStyle = getComputedStyle(t.el).getPropertyValue('--c') || '#fff'
  c.lineWidth = 1.5
  c.beginPath()
  t.hist.forEach((y, i) => c.lineTo(i * 2, 16 - y * 14))
  c.stroke()
}
