// Pretend screens and pretend friends, so the room can be felt alone
// (and so screen sharing can be tested on machines that can't capture a screen).

const W = 1280
const H = 720

const CODE = [
  ['kw', 'import'], ['tx', ' { useRoom } '], ['kw', 'from'], ['st', " './room'"], null,
  ['kw', 'export function'], ['fn', ' Desk'], ['tx', '({ friend }) {'], null,
  ['tx', '  '], ['kw', 'const'], ['tx', ' [lean, setLean] = '], ['fn', 'useState'], ['tx', '('], ['nu', 'false'], ['tx', ')'], null,
  ['tx', '  '], ['kw', 'const'], ['tx', ' fps = lean ? '], ['nu', '24'], ['tx', ' : '], ['nu', '3'], null,
  ['cm', '  // ambient by default, sharp when you lean in'], null,
  ['tx', '  '], ['fn', 'useEffect'], ['tx', '(() => room.'], ['fn', 'leanIn'], ['tx', '(friend.id, lean), [lean])'], null,
  ['tx', '  '], ['kw', 'return'], ['tx', ' <'], ['fn', 'Tile'], ['tx', ' stream={friend.screen} fps={fps} />'], null,
  ['tx', '}'], null, null,
  ['kw', 'async function'], ['fn', ' ship'], ['tx', '() {'], null,
  ['tx', '  '], ['kw', 'await'], ['fn', ' test'], ['tx', '('], ['st', "'presence'"], ['tx', ')'], null,
  ['tx', '  '], ['kw', 'await'], ['fn', ' deploy'], ['tx', '({ preview: '], ['nu', 'true'], ['tx', ' })'], null,
  ['tx', '}'], null
]
const COLORS = {kw: '#c9a0ff', tx: '#d8dbe8', st: '#7ef0c8', fn: '#8fb8ff', nu: '#ffb86b', cm: '#6b7090'}

function codeScene(ctx, t) {
  ctx.fillStyle = '#16161f'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#1d1d29'
  ctx.fillRect(0, 0, 220, H)
  ctx.fillStyle = '#22222f'
  ctx.fillRect(0, 0, W, 36)
  ;['#ff6b6b', '#ffd36b', '#6bff9a'].forEach((c, i) => {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.arc(20 + i * 20, 18, 6, 0, 7)
    ctx.fill()
  })
  ctx.font = '15px ui-monospace, Menlo, monospace'
  ctx.fillStyle = '#9aa0bd'
  ;['src', '  room.js', '  desk.jsx', '  tile.jsx', 'public', 'package.json'].forEach((f, i) => ctx.fillText(f, 24, 80 + i * 28))
  ctx.fillStyle = '#2b2b3d'
  ctx.fillRect(220, 36, 180, 34)
  ctx.fillStyle = '#d8dbe8'
  ctx.fillText('desk.jsx', 240, 58)
  // typed code
  const shown = Math.floor((t * 9) % (CODE.length + 30))
  let x = 280
  let y = 110
  let line = 1
  ctx.font = '18px ui-monospace, Menlo, monospace'
  ctx.fillStyle = '#4a4e66'
  ctx.fillText(String(line), 236, y)
  for (let i = 0; i < Math.min(shown, CODE.length); i++) {
    const tok = CODE[i]
    if (!tok) {
      y += 30
      line++
      x = 280
      ctx.fillStyle = '#4a4e66'
      ctx.fillText(String(line), 236, y)
      continue
    }
    ctx.fillStyle = COLORS[tok[0]]
    ctx.fillText(tok[1], x, y)
    x += ctx.measureText(tok[1]).width
  }
  if (Math.floor(t * 2) % 2) {
    ctx.fillStyle = '#ffb86b'
    ctx.fillRect(x + 2, y - 16, 2, 20)
  }
  // terminal
  ctx.fillStyle = '#101018'
  ctx.fillRect(220, H - 170, W - 220, 170)
  ctx.font = '15px ui-monospace, Menlo, monospace'
  const logs = ['$ npm run dev', '  ready on :5173', '  ✓ 42 tests passed', '  hmr update desk.jsx', '  ✓ built in 312ms']
  logs.slice(0, 1 + (Math.floor(t / 2) % logs.length)).forEach((l, i) => {
    ctx.fillStyle = l.includes('✓') ? '#7ef0c8' : '#9aa0bd'
    ctx.fillText(l, 240, H - 135 + i * 24)
  })
}

const POSTS = [
  ['🐸', 'me pretending the bug fixed itself', '#2a2140'],
  ['🍜', 'midnight maggi > any 5 star', '#3a2a1c'],
  ['🦆', 'rubber duck said "skill issue"', '#1c2a3a'],
  ['🚌', 'bus wifi in 2026: still no', '#23301f'],
  ['🐈', 'cat sat on keyboard, shipped to prod', '#3a1c2a'],
  ['📈', 'my sleep schedule as a stock chart', '#1f2b33']
]
function feedScene(ctx, t) {
  ctx.fillStyle = '#0b0b10'
  ctx.fillRect(0, 0, W, H)
  const pw = 400
  const px = (W - pw) / 2
  ctx.fillStyle = '#000'
  ctx.fillRect(px, 0, pw, H)
  const card = 560
  const off = (t * 70) % (card * POSTS.length)
  for (let i = -1; i < 3; i++) {
    const idx = (Math.floor(off / card) + i + POSTS.length) % POSTS.length
    const y = i * card - (off % card) + 40
    const [emoji, cap, bg] = POSTS[idx]
    const g = ctx.createLinearGradient(px, y, px + pw, y + card)
    g.addColorStop(0, bg)
    g.addColorStop(1, '#111')
    ctx.fillStyle = g
    ctx.fillRect(px + 10, y, pw - 20, card - 30)
    ctx.font = '150px serif'
    ctx.textAlign = 'center'
    ctx.fillText(emoji, W / 2, y + 260)
    ctx.font = 'bold 22px system-ui, sans-serif'
    ctx.fillStyle = '#fff'
    ctx.fillText(cap, W / 2, y + 380)
    ctx.font = '18px system-ui'
    ctx.fillStyle = '#ff7eb6'
    ctx.fillText('♥ ' + (1200 + idx * 317), W / 2 - 60, y + 440)
    ctx.fillStyle = '#9aa0bd'
    ctx.fillText('💬 ' + (40 + idx * 13), W / 2 + 60, y + 440)
    ctx.textAlign = 'left'
  }
  ctx.fillStyle = '#16161f'
  ctx.fillRect(0, 0, px, H)
  ctx.fillRect(px + pw, 0, W - px - pw, H)
}

function sheetScene(ctx, t) {
  ctx.fillStyle = '#f6f4ef'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#1f7a4d'
  ctx.fillRect(0, 0, W, 44)
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 18px system-ui'
  ctx.fillText('Supplier scorecard · Q1', 20, 29)
  const cols = ['Supplier', 'On time %', 'Lead days', 'Cost Δ', 'Score']
  const names = ['Apex Castings', 'Nova Steel', 'Pune Forge', 'Delta Wire', 'Ridge Plastics', 'Orbit Seals', 'Kite Motors', 'Bay Fasteners']
  ctx.font = 'bold 16px system-ui'
  ctx.fillStyle = '#333'
  cols.forEach((c, i) => ctx.fillText(c, 30 + i * 230, 84))
  ctx.font = '16px system-ui'
  names.forEach((n, r) => {
    const y = 124 + r * 44
    ctx.fillStyle = r % 2 ? '#efece5' : '#f6f4ef'
    ctx.fillRect(16, y - 26, W - 32, 44)
    ctx.fillStyle = '#333'
    ctx.fillText(n, 30, y)
    const wob = Math.sin(t * 0.7 + r) * 3
    const ot = (88 + ((r * 7) % 10) + wob).toFixed(1)
    ctx.fillText(ot, 260, y)
    ctx.fillText(String(12 + ((r * 5) % 20)), 490, y)
    const d = ((r % 3) - 1) * 2.4 + wob / 3
    ctx.fillStyle = d > 0 ? '#c0392b' : '#1f7a4d'
    ctx.fillText((d > 0 ? '+' : '') + d.toFixed(1) + '%', 720, y)
    const s = Math.max(0, Math.min(100, 70 + ((r * 9) % 25) + wob))
    ctx.fillStyle = '#ddd'
    ctx.fillRect(950, y - 14, 200, 14)
    ctx.fillStyle = s > 85 ? '#1f7a4d' : s > 75 ? '#e0a100' : '#c0392b'
    ctx.fillRect(950, y - 14, s * 2, 14)
  })
  // selection cursor wanders
  const r = Math.floor(t / 1.5) % names.length
  ctx.strokeStyle = '#1a73e8'
  ctx.lineWidth = 3
  ctx.strokeRect(246, 124 + r * 44 - 26, 220, 44)
}

function designScene(ctx, t) {
  ctx.fillStyle = '#1e1e1e'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#2c2c2c'
  ctx.fillRect(0, 0, 240, H)
  ctx.fillRect(W - 260, 0, 260, H)
  ctx.font = '14px system-ui'
  ctx.fillStyle = '#bbb'
  ;['Frame · Home', '  Hero', '  Card / Lounge', '  Card / Wall', '  Button'].forEach((l, i) => ctx.fillText(l, 20, 40 + i * 26))
  ;['Fill #FFB86B', 'Radius 24', 'Shadow 0 8 32', 'Blur 12'].forEach((l, i) => ctx.fillText(l, W - 240, 40 + i * 26))
  const fx = 340
  const fy = 60
  const fw = 600
  const fh = 600
  const g = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh)
  g.addColorStop(0, '#2a1f3d')
  g.addColorStop(1, '#0f1a2a')
  ctx.fillStyle = g
  ctx.fillRect(fx, fy, fw, fh)
  const bob = Math.sin(t) * 10
  ctx.fillStyle = '#ffb86b'
  roundRect(ctx, fx + 60, fy + 80 + bob, 220, 140, 24)
  ctx.fillStyle = '#ff7eb6'
  roundRect(ctx, fx + 320, fy + 80 - bob, 220, 140, 24)
  ctx.fillStyle = '#7ef0c8'
  roundRect(ctx, fx + 60, fy + 260, 480, 90, 24)
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 34px system-ui'
  ctx.fillText('Alongside', fx + 60, fy + 440)
  ctx.font = '18px system-ui'
  ctx.fillStyle = '#c8c8d8'
  ctx.fillText('be in the same room, from anywhere', fx + 60, fy + 476)
  // moving cursor
  const cx = fx + 300 + Math.cos(t * 0.8) * 200
  const cy = fy + 300 + Math.sin(t * 1.1) * 150
  ctx.fillStyle = '#8fb8ff'
  ctx.beginPath()
  ctx.moveTo(cx, cy)
  ctx.lineTo(cx + 18, cy + 30)
  ctx.lineTo(cx + 8, cy + 26)
  ctx.lineTo(cx, cy + 36)
  ctx.closePath()
  ctx.fill()
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fill()
}

export const DEMO_KINDS = {code: codeScene, feed: feedScene, sheet: sheetScene, design: designScene}

export function demoScreen(kind = 'code', fps = 12) {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  const scene = DEMO_KINDS[kind] || codeScene
  const t0 = performance.now()
  const draw = () => scene(ctx, (performance.now() - t0) / 1000)
  draw()
  const timer = setInterval(draw, 1000 / fps)
  const stream = canvas.captureStream(fps)
  return {
    stream,
    canvas,
    stop() {
      clearInterval(timer)
      stream.getTracks().forEach(tr => tr.stop())
    }
  }
}

const CREW = [
  {name: 'Riya', color: '#ff7eb6', status: 'fixing the login bug', mood: 'focus', kind: 'code'},
  {name: 'Kabir', color: '#7ef0c8', status: 'memes, ask me anything', mood: 'chill', kind: 'feed'},
  {name: 'Dev', color: '#8fb8ff', status: 'vendor scorecards 📊', mood: 'focus', kind: 'sheet'},
  {name: 'Tara', color: '#c9a0ff', status: 'landing page v3', mood: 'open', kind: 'design'}
]

const CHATTER = ['lol', 'anyone want chai?', 'ok this finally works', 'brb 5', 'look at this 👀', 'pushing now', 'who broke main 😭']
const EMOJI = ['🔥', '😂', '👀', '🫡', '💜', '🎉']

// Adds pretend friends into a hub. They share demo screens and now and then chat or react.
export function addDemoCrew(hub, n = 3) {
  const crew = CREW.slice(0, n).map((c, i) => {
    const scr = demoScreen(c.kind, 8)
    const u = {
      id: `demo-${i}`,
      demo: true,
      self: false,
      screen: scr.stream,
      mic: null,
      profile: {name: c.name, color: c.color, status: c.status, mood: c.mood, screen: true, mic: false, blur: false, since: Date.now() - (i + 1) * 600000, seat: i + 1}
    }
    hub.injectUser(u)
    return {u, scr}
  })
  const timer = setInterval(() => {
    const pick = crew[Math.floor(Math.random() * crew.length)]
    if (!pick) return
    if (Math.random() < 0.5) hub.emit('chat', {from: pick.u, text: CHATTER[Math.floor(Math.random() * CHATTER.length)], at: Date.now()})
    else hub.emit('react', {from: pick.u, emoji: EMOJI[Math.floor(Math.random() * EMOJI.length)], to: null})
  }, 9000)
  return {
    crew,
    stop() {
      clearInterval(timer)
      crew.forEach(({u, scr}) => {
        scr.stop()
        hub.removeUser(u.id)
      })
    }
  }
}
