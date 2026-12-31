// Night Loft: a small 3D loft at night. Everyone has a desk whose monitor shows their screen.
// Walk over to someone to glance, step up to lean in, and voices get louder as you get closer.
import * as THREE from 'three'
import {bootSpace, MOODS, h, $, toast} from './core/ui.js'

const ROOM = {w: 26, d: 20}
const DESK_R = 9.2
const SPEED = 3.4
const NEAR = 2.6

const canvas = h('canvas', {class: 'gl'})
const hud = h('div', {class: 'hud'}, h('span', {class: 'hint'}, 'Click the floor to walk · WASD · drag to turn'))
const lookBtn = h('button', {class: 'btn primary lookbtn'})
const lookBar = h('div', {class: 'lookbar'}, h('b', {}), h('span', {class: 'q'}), h('div', {class: 'spacer'}), h('button', {class: 'btn small'}, '⤢ Full size'), h('button', {class: 'btn small primary'}, '↩ Step back'))
const fullView = h('div', {class: 'fullview'}, h('video', {muted: '', autoplay: '', playsinline: ''}), h('button', {class: 'btn'}, '✕ Close'))
document.body.append(canvas, hud, lookBtn, lookBar, fullView)
$('video', fullView).muted = true

const renderer = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'})
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.15
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap

const scene = new THREE.Scene()
scene.background = new THREE.Color('#0d0b14')
scene.fog = new THREE.Fog('#0d0b14', 18, 42)
const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 100)

function resize() {
  const w = innerWidth
  const hgt = innerHeight
  renderer.setSize(w, hgt, false)
  camera.aspect = w / hgt
  camera.fov = w < 700 ? 62 : 48
  camera.updateProjectionMatrix()
}
addEventListener('resize', resize)
resize()

// ---------- textures made on the fly ----------
function canvasTex(w, hgt, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = hgt
  draw(c.getContext('2d'), w, hgt)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
const cityTex = canvasTex(2048, 768, (g, w, hh) => {
  const sky = g.createLinearGradient(0, 0, 0, hh)
  sky.addColorStop(0, '#120c2a')
  sky.addColorStop(0.55, '#3a1f4d')
  sky.addColorStop(1, '#ff8a6a')
  g.fillStyle = sky
  g.fillRect(0, 0, w, hh)
  for (let i = 0; i < 140; i++) {
    g.fillStyle = `rgba(255,255,255,${Math.random() * 0.7})`
    g.fillRect(Math.random() * w, Math.random() * hh * 0.45, 2, 2)
  }
  g.fillStyle = '#ffe9c7'
  g.shadowColor = '#ffd9a0'
  g.shadowBlur = 60
  g.beginPath()
  g.arc(w * 0.78, hh * 0.2, 46, 0, Math.PI * 2)
  g.fill()
  g.shadowBlur = 0
  const layers = [
    {c: '#2a1a3d', min: 0.35, max: 0.7, lit: 0.08},
    {c: '#1a1129', min: 0.25, max: 0.6, lit: 0.18},
    {c: '#0f0a19', min: 0.15, max: 0.45, lit: 0.28}
  ]
  layers.forEach(L => {
    let x = -20
    while (x < w) {
      const bw = 60 + Math.random() * 140
      const bh = hh * (L.min + Math.random() * (L.max - L.min))
      g.fillStyle = L.c
      g.fillRect(x, hh - bh, bw, bh)
      for (let wy = hh - bh + 14; wy < hh - 10; wy += 18)
        for (let wx = x + 8; wx < x + bw - 8; wx += 14)
          if (Math.random() < L.lit) {
            g.fillStyle = Math.random() < 0.8 ? '#ffcf8a' : '#9fd2ff'
            g.globalAlpha = 0.5 + Math.random() * 0.5
            g.fillRect(wx, wy, 6, 9)
            g.globalAlpha = 1
          }
      x += bw + 6
    }
  })
})
const woodTex = canvasTex(1024, 1024, (g, w, hh) => {
  g.fillStyle = '#2a1c18'
  g.fillRect(0, 0, w, hh)
  const rows = 16
  for (let r = 0; r < rows; r++) {
    let x = (r % 2) * -120
    while (x < w) {
      const pw = 220 + Math.random() * 180
      const l = 16 + Math.random() * 10
      g.fillStyle = `hsl(${18 + Math.random() * 8}, ${30 + Math.random() * 10}%, ${l}%)`
      g.fillRect(x + 2, r * (hh / rows) + 2, pw - 4, hh / rows - 4)
      g.globalAlpha = 0.08
      g.fillStyle = '#000'
      for (let k = 0; k < 6; k++) g.fillRect(x + 2, r * (hh / rows) + 6 + k * 9 + Math.random() * 4, pw - 4, 1)
      g.globalAlpha = 1
      x += pw
    }
  }
})
woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping
woodTex.repeat.set(3, 2.4)
const rugTex = canvasTex(512, 512, (g, w) => {
  const c = w / 2
  const rings = ['#5a2f4a', '#7a3d55', '#c06a5a', '#e9a66b', '#7a3d55', '#4a2640']
  rings.forEach((col, i) => {
    g.fillStyle = col
    g.beginPath()
    g.arc(c, c, c - i * 38, 0, Math.PI * 2)
    g.fill()
  })
})

// ---------- the room ----------
scene.add(new THREE.HemisphereLight('#8d78c9', '#2a1720', 0.55))
const moon = new THREE.DirectionalLight('#b8c4ff', 0.55)
moon.position.set(6, 12, -14)
moon.castShadow = true
moon.shadow.mapSize.set(1024, 1024)
Object.assign(moon.shadow.camera, {left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 40})
scene.add(moon)

const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.d), new THREE.MeshStandardMaterial({map: woodTex, roughness: 0.72, metalness: 0.05}))
floor.rotation.x = -Math.PI / 2
floor.receiveShadow = true
scene.add(floor)

const wallMat = new THREE.MeshStandardMaterial({color: '#241a33', roughness: 0.95})
const back = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.w, 9), wallMat)
back.position.set(0, 4.5, -ROOM.d / 2)
scene.add(back)
for (const s of [-1, 1]) {
  const side = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.d, 9), wallMat)
  side.position.set((s * ROOM.w) / 2, 4.5, 0)
  side.rotation.y = -s * (Math.PI / 2)
  scene.add(side)
}
// Big window with the city
const win = new THREE.Mesh(new THREE.PlaneGeometry(17, 6.4), new THREE.MeshBasicMaterial({map: cityTex, fog: false}))
win.position.set(0, 4.3, -ROOM.d / 2 + 0.02)
scene.add(win)
const frameMat = new THREE.MeshStandardMaterial({color: '#140f1d', roughness: 0.6})
for (let i = 0; i <= 6; i++) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 6.6, 0.14), frameMat)
  m.position.set(-8.5 + (i * 17) / 6, 4.3, -ROOM.d / 2 + 0.08)
  scene.add(m)
}
for (const y of [1.05, 4.3, 7.55]) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.14, 0.14), frameMat)
  m.position.set(0, y, -ROOM.d / 2 + 0.08)
  scene.add(m)
}
// Window glow on the floor
const glow = new THREE.Mesh(new THREE.PlaneGeometry(17, 8), new THREE.MeshBasicMaterial({color: '#ff9d7a', transparent: true, opacity: 0.06, depthWrite: false}))
glow.rotation.x = -Math.PI / 2
glow.position.set(0, 0.01, -ROOM.d / 2 + 4)
scene.add(glow)

const rug = new THREE.Mesh(new THREE.CircleGeometry(3.4, 64), new THREE.MeshStandardMaterial({map: rugTex, roughness: 1}))
rug.rotation.x = -Math.PI / 2
rug.position.set(0, 0.015, 2.2)
rug.receiveShadow = true
scene.add(rug)

// Hanging bulbs: warm light pools
const bulbs = [
  [-6, 0],
  [0, -2.5],
  [6, 0],
  [-3, 4.5],
  [3.5, 4.5]
]
bulbs.forEach(([x, z], i) => {
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 3), new THREE.MeshBasicMaterial({color: '#000'}))
  cord.position.set(x, 7.2, z)
  scene.add(cord)
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshBasicMaterial({color: '#ffd29a'}))
  b.position.set(x, 5.6, z)
  scene.add(b)
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({map: haloTex(), color: '#ffb86b', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending}))
  halo.scale.set(2.2, 2.2, 1)
  halo.position.copy(b.position)
  scene.add(halo)
  if (i < 3) {
    const pl = new THREE.PointLight('#ffb070', 26, 13, 1.8)
    pl.position.set(x, 5.4, z)
    if (i === 1) {
      pl.castShadow = true
      pl.shadow.mapSize.set(512, 512)
    }
    scene.add(pl)
  }
})
function haloTex() {
  return (haloTex.t ||= canvasTex(128, 128, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
    r.addColorStop(0, 'rgba(255,255,255,1)')
    r.addColorStop(0.25, 'rgba(255,255,255,.35)')
    r.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = r
    g.fillRect(0, 0, w, w)
  }))
}

// A sofa and plants by the front, so it reads as a place to hang out
function box(w, hh, d, color, x, y, z, rough = 0.9) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), new THREE.MeshStandardMaterial({color, roughness: rough}))
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  scene.add(m)
  return m
}
box(4.2, 0.6, 1.6, '#5b3a63', -7.5, 0.5, 6.5)
box(4.2, 1.2, 0.4, '#5b3a63', -7.5, 0.9, 7.3)
box(0.4, 0.9, 1.6, '#4c3054', -9.6, 0.65, 6.5)
box(0.4, 0.9, 1.6, '#4c3054', -5.4, 0.65, 6.5)
box(1.4, 0.4, 1.4, '#e9a66b', -7.8, 0.95, 6.5).material.color.set('#8a5a6e')
const lampLight = new THREE.PointLight('#ffb070', 10, 7, 2)
lampLight.position.set(-7.5, 2.4, 5.6)
scene.add(lampLight)
function plant(x, z, s = 1) {
  box(0.7 * s, 0.7 * s, 0.7 * s, '#3a2a2a', x, 0.35 * s, z)
  for (let i = 0; i < 7; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.42 * s, 10, 8), new THREE.MeshStandardMaterial({color: i % 2 ? '#2f6b55' : '#3f8a68', roughness: 0.8}))
    leaf.scale.set(1, 1.6, 0.5)
    const a = (i / 7) * Math.PI * 2
    leaf.position.set(x + Math.cos(a) * 0.3 * s, (1 + Math.random() * 0.7) * s, z + Math.sin(a) * 0.3 * s)
    leaf.rotation.set(Math.random() - 0.5, a, Math.random() - 0.5)
    leaf.castShadow = true
    scene.add(leaf)
  }
}
plant(11.5, -8.5, 1.3)
plant(-11.5, -8.5, 1.1)
plant(10.8, 7.8, 1)
// Kettle corner
box(3, 1, 1, '#2b2136', 9, 0.5, 7.6)
const mugs = ['#ffb86b', '#7ef0c8', '#ff7eb6']
mugs.forEach((c, i) => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.24, 16), new THREE.MeshStandardMaterial({color: c}))
  m.position.set(8.2 + i * 0.4, 1.12, 7.5)
  scene.add(m)
})

// ---------- desks ----------
const DESKS = 8
const deskAngles = [...Array(DESKS)].map((_, i) => THREE.MathUtils.degToRad(-168 + (i * 156) / (DESKS - 1)))
const desks = deskAngles.map((a, i) => makeDesk(i, a))
function makeDesk(i, a) {
  const g = new THREE.Group()
  const x = Math.cos(a) * DESK_R
  const z = Math.sin(a) * DESK_R + 1.2
  g.position.set(x, 0, z)
  g.lookAt(0, 0, 2.5) // face the middle of the room
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.1, 1.2), new THREE.MeshStandardMaterial({color: '#3b2a26', roughness: 0.6}))
  top.position.y = 1.1
  top.castShadow = top.receiveShadow = true
  g.add(top)
  for (const sx of [-1.2, 1.2]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.1, 1.1), new THREE.MeshStandardMaterial({color: '#1d1624'}))
    leg.position.set(sx, 0.55, 0)
    g.add(leg)
  }
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.1), new THREE.MeshStandardMaterial({color: '#18131f'}))
  stand.position.set(0, 1.4, -0.35)
  g.add(stand)
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.5, 0.08), new THREE.MeshStandardMaterial({color: '#0b0910', roughness: 0.3, metalness: 0.4}))
  bezel.position.set(0, 2.3, -0.35)
  bezel.castShadow = true
  g.add(bezel)
  const screenMat = new THREE.MeshBasicMaterial({color: '#ffffff', toneMapped: false})
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2.38, 1.38), screenMat)
  screen.position.set(0, 2.3, -0.305)
  screen.userData.desk = i
  g.add(screen)
  // Screen light spilling on the desk
  const spill = new THREE.PointLight('#9fb6ff', 0, 4, 2)
  spill.position.set(0, 2.1, 0.6)
  g.add(spill)
  // Little desk lamp
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({color: '#ffd29a'}))
  lamp.position.set(1.05, 1.5, -0.2)
  g.add(lamp)
  const chair = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.12, 20), new THREE.MeshStandardMaterial({color: '#3d2c4a'}))
  chair.position.set(0, 0.7, 0.95)
  chair.castShadow = true
  g.add(chair)
  const nameplate = new THREE.Sprite(new THREE.SpriteMaterial({transparent: true, depthWrite: false}))
  nameplate.position.set(0, 3.35, -0.35)
  nameplate.scale.set(2.2, 0.42, 1)
  g.add(nameplate)
  scene.add(g)
  const front = new THREE.Vector3(0, 0, 1.9).applyQuaternion(g.quaternion).add(g.position)
  return {i, group: g, screen, screenMat, spill, nameplate, front, owner: null, key: null, video: null, tex: null}
}

function statusTexture(p) {
  return canvasTex(512, 300, (g, w, hh) => {
    const bg = g.createLinearGradient(0, 0, w, hh)
    bg.addColorStop(0, '#1b1528')
    bg.addColorStop(1, '#2a1d38')
    g.fillStyle = bg
    g.fillRect(0, 0, w, hh)
    g.fillStyle = p.color
    g.globalAlpha = 0.18
    g.beginPath()
    g.arc(w - 60, 40, 140, 0, Math.PI * 2)
    g.fill()
    g.globalAlpha = 1
    g.font = '64px serif'
    g.textAlign = 'center'
    g.fillText(MOODS[p.mood]?.icon || '🙂', w / 2, 120)
    g.font = 'italic 600 34px Fraunces, Georgia, serif'
    g.fillStyle = '#f3efe9'
    g.fillText(p.name || 'Friend', w / 2, 180)
    g.font = '500 22px "Plus Jakarta Sans", sans-serif'
    g.fillStyle = '#a39cb3'
    g.fillText((p.status || MOODS[p.mood]?.label || '').slice(0, 34), w / 2, 220)
    g.fillStyle = p.color
    g.fillText('not sharing a screen', w / 2, 262)
  })
}
function emptyTexture() {
  return (emptyTexture.t ||= canvasTex(512, 300, (g, w, hh) => {
    g.fillStyle = '#100c17'
    g.fillRect(0, 0, w, hh)
    g.fillStyle = '#3a3048'
    g.font = 'italic 28px Fraunces, Georgia, serif'
    g.textAlign = 'center'
    g.fillText('free desk', w / 2, hh / 2 + 8)
  }))
}
function labelTexture(text, color, sub = '') {
  return canvasTex(512, 96, (g, w, hh) => {
    g.font = '700 38px "Plus Jakarta Sans", sans-serif'
    const tw = Math.min(w - 20, g.measureText(text + sub).width + 70)
    g.fillStyle = 'rgba(13,11,20,.72)'
    const x = (w - tw) / 2
    g.beginPath()
    g.roundRect(x, 14, tw, 66, 33)
    g.fill()
    g.fillStyle = color
    g.beginPath()
    g.arc(x + 32, 47, 10, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#f3efe9'
    g.textAlign = 'left'
    g.fillText(text, x + 52, 60)
    if (sub) {
      g.fillStyle = '#a39cb3'
      g.fillText(sub, x + 52 + g.measureText(text).width, 60)
    }
  })
}

// ---------- avatars ----------
const avatars = new Map() // userId -> avatar
function makeAvatar(u) {
  const g = new THREE.Group()
  const col = new THREE.Color(u.profile?.color || '#ffb86b')
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.7, 8, 20), new THREE.MeshStandardMaterial({color: col, roughness: 0.45}))
  body.position.y = 0.85
  body.castShadow = true
  g.add(body)
  const eyeMat = new THREE.MeshBasicMaterial({color: '#1b1020'})
  for (const sx of [-0.14, 0.14]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), eyeMat)
    e.scale.set(1, 1.4, 0.6)
    e.position.set(sx, 1.2, 0.39)
    g.add(e)
  }
  const blush = new THREE.MeshBasicMaterial({color: '#ff7eb6', transparent: true, opacity: 0.5})
  for (const sx of [-0.26, 0.26]) {
    const b = new THREE.Mesh(new THREE.CircleGeometry(0.06, 12), blush)
    b.position.set(sx, 1.06, 0.4)
    b.rotation.y = sx > 0 ? 0.5 : -0.5
    g.add(b)
  }
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({color: '#000', transparent: true, opacity: 0.25, depthWrite: false}))
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.02
  g.add(shadow)
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.68, 32), new THREE.MeshBasicMaterial({color: col, transparent: true, opacity: u.self ? 0.9 : 0, depthWrite: false}))
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.03
  g.add(ring)
  const label = new THREE.Sprite(new THREE.SpriteMaterial({transparent: true, depthWrite: false, depthTest: false}))
  label.position.y = 2.15
  label.scale.set(2.4, 0.45, 1)
  label.renderOrder = 10
  g.add(label)
  const bubble = new THREE.Sprite(new THREE.SpriteMaterial({transparent: true, depthWrite: false, depthTest: false, opacity: 0}))
  bubble.position.y = 2.85
  bubble.scale.set(3.4, 0.85, 1)
  bubble.renderOrder = 11
  g.add(bubble)
  scene.add(g)
  return {g, body, label, bubble, bubbleUntil: 0, pos: new THREE.Vector3(), target: new THREE.Vector3(), ry: 0, walking: false, labelKey: ''}
}

function bubbleTexture(text, color) {
  return canvasTex(640, 160, (g, w) => {
    g.font = '600 34px "Plus Jakarta Sans", sans-serif'
    const t = text.length > 34 ? text.slice(0, 33) + '…' : text
    const tw = Math.min(w - 20, g.measureText(t).width + 60)
    const x = (w - tw) / 2
    g.fillStyle = 'rgba(250,246,240,.96)'
    g.beginPath()
    g.roundRect(x, 20, tw, 84, 28)
    g.fill()
    g.beginPath()
    g.moveTo(w / 2 - 16, 102)
    g.lineTo(w / 2, 130)
    g.lineTo(w / 2 + 16, 102)
    g.fill()
    g.fillStyle = color
    g.fillRect(x + 20, 54, 6, 18)
    g.fillStyle = '#1b1020'
    g.textAlign = 'center'
    g.fillText(t, w / 2 + 6, 74)
  })
}

const floaters = []
function floatAbove(pos, emoji) {
  const t = canvasTex(128, 128, g => {
    g.font = '96px serif'
    g.textAlign = 'center'
    g.fillText(emoji, 64, 100)
  })
  const s = new THREE.Sprite(new THREE.SpriteMaterial({map: t, transparent: true, depthTest: false}))
  s.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 2.6, 0))
  s.scale.set(0.9, 0.9, 1)
  s.renderOrder = 12
  scene.add(s)
  floaters.push({s, born: performance.now()})
}

// ---------- input ----------
const keys = new Set()
addEventListener('keydown', e => {
  if (e.target.matches('input, textarea')) return
  keys.add(e.key.toLowerCase())
  if (e.key === 'Escape') exitLook()
})
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()))
let yaw = 0
let drag = null
const ray = new THREE.Raycaster()
const ndc = new THREE.Vector2()
canvas.addEventListener('pointerdown', e => {
  drag = {x: e.clientX, y: e.clientY, yaw, moved: false}
  canvas.setPointerCapture(e.pointerId)
})
canvas.addEventListener('pointermove', e => {
  if (!drag) return
  const dx = e.clientX - drag.x
  if (Math.abs(dx) > 6) drag.moved = true
  if (drag.moved && !looking) yaw = drag.yaw - dx * 0.006
})
canvas.addEventListener('pointerup', e => {
  const d = drag
  drag = null
  if (!d || d.moved) return
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1)
  ray.setFromCamera(ndc, camera)
  const hit = ray.intersectObjects([...desks.map(d => d.screen), floor], false)[0]
  if (!hit || !app.me) return
  if (hit.object.userData.desk != null) {
    const desk = desks[hit.object.userData.desk]
    if (desk.owner && desk.owner !== app.hub.selfId) {
      if (app.me.pos.distanceTo(desk.front) < NEAR + 0.5) enterLook(desk)
      else {
        app.me.target.copy(desk.front)
        app.pendingLook = desk
      }
    }
    return
  }
  if (looking) exitLook()
  app.me.target.set(THREE.MathUtils.clamp(hit.point.x, -ROOM.w / 2 + 1, ROOM.w / 2 - 1), 0, THREE.MathUtils.clamp(hit.point.z, -ROOM.d / 2 + 2, ROOM.d / 2 - 1))
  app.pendingLook = null
  tapMarker(app.me.target)
})
const marker = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.32, 32), new THREE.MeshBasicMaterial({color: '#ffb86b', transparent: true, opacity: 0}))
marker.rotation.x = -Math.PI / 2
marker.position.y = 0.04
scene.add(marker)
function tapMarker(p) {
  marker.position.set(p.x, 0.04, p.z)
  marker.material.opacity = 0.9
  marker.scale.set(1, 1, 1)
}

// ---------- look mode ----------
let looking = null
const camGoal = {pos: new THREE.Vector3(), look: new THREE.Vector3()}
function enterLook(desk) {
  looking = desk
  app.pendingLook = null
  const u = app.hub.users.get(desk.owner)
  if (u && !u.demo) app.hub.leanIn(u.id, true)
  $('b', lookBar).textContent = u?.profile?.name ? `${u.profile.name}’s screen` : 'Screen'
  $('.q', lookBar).textContent = u?.screen ? (u.demo ? 'pretend screen' : u.profile.blur ? 'blurred by them' : 'close-up, sharp and smooth') : 'not sharing right now'
  lookBar.classList.add('on')
  lookBtn.classList.remove('on')
}
function exitLook() {
  if (!looking) return
  const u = app.hub.users.get(looking.owner)
  if (u && !u.demo) app.hub.leanIn(u.id, false)
  looking = null
  lookBar.classList.remove('on')
  closeFull()
}
lookBar.querySelectorAll('button')[1].onclick = exitLook
lookBar.querySelectorAll('button')[0].onclick = () => {
  const u = looking && app.hub.users.get(looking.owner)
  if (!u?.screen) return toast('They aren’t sharing a screen right now.')
  const v = $('video', fullView)
  v.srcObject = u.screen
  v.play().catch(() => {})
  fullView.classList.add('on')
}
function closeFull() {
  fullView.classList.remove('on')
  $('video', fullView).srcObject = null
}
$('button', fullView).onclick = closeFull
lookBtn.onclick = () => app.nearDesk && enterLook(app.nearDesk)

// ---------- app ----------
const app = {hub: null, shell: null, me: null, nearDesk: null, pendingLook: null, lastPose: 0, lastSent: ''}

function seatOrder() {
  const people = [...app.hub.users.values()].filter(u => u.profile)
  people.sort((a, b) => (a.demo ? 1 : 0) - (b.demo ? 1 : 0) || (a.profile.since || 0) - (b.profile.since || 0) || (a.id < b.id ? -1 : 1))
  return people.slice(0, DESKS)
}

function syncPeople() {
  const hub = app.hub
  const order = seatOrder()
  const seatOf = new Map(order.map((u, i) => [u.id, i]))
  // avatars
  for (const [id, av] of avatars) if (!hub.users.has(id)) {
    scene.remove(av.g)
    avatars.delete(id)
  }
  for (const u of hub.users.values()) {
    if (!u.profile) continue
    let av = avatars.get(u.id)
    if (!av) {
      av = makeAvatar(u)
      avatars.set(u.id, av)
      const d = desks[seatOf.get(u.id) ?? 0]
      av.pos.copy(d.front).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8))
      av.target.copy(av.pos)
      if (u.self) app.me = av
    }
    av.body.material.color.set(u.profile.color)
    const key = `${u.profile.name}|${u.profile.mood}|${u.profile.mic}|${u.self}`
    if (key !== av.labelKey) {
      av.labelKey = key
      av.label.material.map?.dispose()
      av.label.material.map = labelTexture(u.profile.name + (u.self ? ' (you)' : ''), u.profile.color, `  ${MOODS[u.profile.mood]?.icon || ''}${u.profile.mic ? ' 🎙️' : ''}`)
      av.label.material.needsUpdate = true
    }
  }
  // desks
  desks.forEach((d, i) => {
    const u = order[i]
    d.owner = u?.id || null
    const key = !u ? 'empty' : u.screen ? `v:${u.screen.id}` : `s:${u.profile.name}|${u.profile.mood}|${u.profile.status}|${u.profile.color}`
    if (key === d.key) return
    d.key = key
    if (d.video) {
      d.video.srcObject = null
      d.video = null
    }
    if (d.tex && d.tex !== emptyTexture.t) d.tex.dispose()
    if (!u) {
      d.tex = emptyTexture()
      d.spill.intensity = 0
    } else if (u.screen) {
      const v = document.createElement('video')
      v.muted = true
      v.playsInline = true
      v.autoplay = true
      v.srcObject = u.screen
      v.play().catch(() => {})
      d.video = v
      d.tex = new THREE.VideoTexture(v)
      d.tex.colorSpace = THREE.SRGBColorSpace
      d.spill.intensity = 3
      d.spill.color.set(u.profile.color)
    } else {
      d.tex = statusTexture(u.profile)
      d.spill.intensity = 1.2
      d.spill.color.set(u.profile.color)
    }
    d.screenMat.map = d.tex
    d.screenMat.needsUpdate = true
    d.nameplate.material.map?.dispose()
    d.nameplate.material.map = u ? labelTexture(`${u.profile.name}’s desk`, u.profile.color) : null
    d.nameplate.material.opacity = u ? 1 : 0
    d.nameplate.material.needsUpdate = true
  })
}

// Pretend friends wander a little.
function wanderDemo(now) {
  for (const u of app.hub.users.values()) {
    if (!u.demo) continue
    const av = avatars.get(u.id)
    if (!av) continue
    if (!av.nextWander) av.nextWander = now + 2000 + Math.random() * 6000
    if (now > av.nextWander) {
      av.nextWander = now + 6000 + Math.random() * 9000
      const seat = desks.find(d => d.owner === u.id)
      if (Math.random() < 0.55 && seat) av.target.copy(seat.front)
      else av.target.set((Math.random() - 0.5) * 14, 0, (Math.random() - 0.3) * 10)
    }
  }
}

const clock = new THREE.Clock()
const tmp = new THREE.Vector3()
let volTick = 0
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05)
  const now = performance.now()
  if (app.hub) {
    const me = app.me
    if (me && !looking) {
      const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
      const r = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
      const mv = new THREE.Vector3()
      if (keys.has('w') || keys.has('arrowup')) mv.add(f)
      if (keys.has('s') || keys.has('arrowdown')) mv.sub(f)
      if (keys.has('d') || keys.has('arrowright')) mv.add(r)
      if (keys.has('a') || keys.has('arrowleft')) mv.sub(r)
      if (keys.has('q')) yaw += dt * 1.8
      if (keys.has('e')) yaw -= dt * 1.8
      if (mv.lengthSq()) {
        me.target.copy(me.pos).addScaledVector(mv.normalize(), SPEED * 0.35)
        app.pendingLook = null
      }
    }
    wanderDemo(now)
    for (const [id, av] of avatars) {
      tmp.subVectors(av.target, av.pos)
      tmp.y = 0
      const dist = tmp.length()
      const isMe = av === me
      const speed = isMe || app.hub.users.get(id)?.demo ? SPEED : SPEED * 1.4
      av.walking = dist > 0.05
      if (av.walking) {
        const step = Math.min(dist, speed * dt)
        av.pos.addScaledVector(tmp.normalize(), step)
        const want = Math.atan2(tmp.x, tmp.z)
        let diff = want - av.ry
        diff = Math.atan2(Math.sin(diff), Math.cos(diff))
        av.ry += diff * Math.min(1, dt * 10)
      }
      av.pos.x = THREE.MathUtils.clamp(av.pos.x, -ROOM.w / 2 + 0.8, ROOM.w / 2 - 0.8)
      av.pos.z = THREE.MathUtils.clamp(av.pos.z, -ROOM.d / 2 + 1.2, ROOM.d / 2 - 0.8)
      av.g.position.copy(av.pos)
      av.g.rotation.y = av.ry
      const bob = av.walking ? Math.abs(Math.sin(now * 0.012)) * 0.12 : Math.sin(now * 0.002 + av.pos.x) * 0.02
      av.body.position.y = 0.85 + bob
      av.body.scale.y = av.walking ? 1 - bob * 0.3 : 1
      if (av.bubbleUntil) {
        const left = av.bubbleUntil - now
        av.bubble.material.opacity = Math.max(0, Math.min(1, left / 400))
        if (left <= 0) av.bubbleUntil = 0
      }
    }
    // Keep everyone from standing inside each other.
    const list = [...avatars.values()]
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        tmp.subVectors(list[i].pos, list[j].pos)
        tmp.y = 0
        const d = tmp.length()
        if (d < 1 && d > 0.0001) {
          tmp.multiplyScalar(((1 - d) / d) * 0.5)
          list[i].pos.add(tmp)
          list[j].pos.sub(tmp)
          for (const a of [list[i], list[j]]) if (!a.walking) a.target.copy(a.pos)
        }
      }
    if (me && app.pendingLook && me.pos.distanceTo(app.pendingLook.front) < 0.3) enterLook(app.pendingLook)
    // Who's desk am I near?
    let near = null
    if (me && !looking)
      for (const d of desks) if (d.owner && d.owner !== app.hub.selfId && me.pos.distanceTo(d.front) < NEAR) near = d
    if (near !== app.nearDesk) {
      app.nearDesk = near
      if (near) {
        const u = app.hub.users.get(near.owner)
        lookBtn.textContent = `👀 Look at ${u?.profile?.name || 'their'}’s screen`
      }
      lookBtn.classList.toggle('on', !!near)
    }
    // Send my position a few times a second while moving, and now and then while still.
    if (me) {
      const pose = `${me.pos.x.toFixed(2)},${me.pos.z.toFixed(2)},${me.ry.toFixed(2)}`
      if ((pose !== app.lastSent && now - app.lastPose > 120) || now - app.lastPose > 3000) {
        app.lastPose = now
        app.lastSent = pose
        app.hub.pose({x: +me.pos.x.toFixed(2), z: +me.pos.z.toFixed(2), ry: +me.ry.toFixed(2)})
      }
    }
    // Voices get louder as you walk closer, and come from their side.
    if (me && now - volTick > 250) {
      volTick = now
      for (const [id, av] of avatars) {
        if (av === me) continue
        const d = av.pos.distanceTo(me.pos)
        // Left or right of where you're looking, so voices and keys come from their side of the room.
        const rel = av.pos.clone().applyMatrix4(camera.matrixWorldInverse)
        const pan = Math.max(-0.85, Math.min(0.85, rel.x / Math.max(1.5, Math.hypot(rel.x, rel.z))))
        app.shell.place(id, {vol: d < 3 ? 1 : Math.max(0.04, 1 - (d - 3) / 10), pan})
      }
    }
    // Camera
    if (looking) {
      const sp = new THREE.Vector3()
      looking.screen.getWorldPosition(sp)
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(looking.group.quaternion)
      const dist = innerWidth < 700 ? 3.6 : 2.6
      camGoal.pos.copy(sp).addScaledVector(n, dist)
      camGoal.look.copy(sp)
    } else if (me) {
      const back = innerWidth < 700 ? 11 : 9
      camGoal.pos.set(me.pos.x + Math.sin(yaw) * back, 6.2, me.pos.z + Math.cos(yaw) * back)
      camGoal.look.set(me.pos.x - Math.sin(yaw) * 3, 1.6, me.pos.z - Math.cos(yaw) * 3)
    }
    const k = 1 - Math.pow(0.002, dt)
    camera.position.lerp(camGoal.pos, k)
    app.camLook ||= camGoal.look.clone()
    app.camLook.lerp(camGoal.look, k)
    camera.lookAt(app.camLook)
  } else {
    // Before joining: a slow drift around the room
    const t = now * 0.00005
    camera.position.set(Math.sin(t) * 12, 7, 10 + Math.cos(t) * 2)
    camera.lookAt(0, 2, -4)
  }
  marker.material.opacity *= 0.95
  marker.scale.multiplyScalar(1.01)
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i]
    const age = (now - f.born) / 2000
    f.s.position.y += dt * 0.9
    f.s.material.opacity = 1 - age
    if (age >= 1) {
      scene.remove(f.s)
      f.s.material.map.dispose()
      floaters.splice(i, 1)
    }
  }
  renderer.render(scene, camera)
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
window.__loft = {app, desks, enterLook, exitLook} // for tests

bootSpace({
  space: 'loft',
  title: 'Night Loft',
  blurb: 'A little loft at night. Everyone gets a desk, and their monitor shows their screen. Walk over to glance at what friends are doing, step up to see it sharp, and voices get louder as you get closer.',
  onReady(hub, shell) {
    app.hub = hub
    app.shell = shell
    document.body.classList.add('in')
    shell.onRefresh = syncPeople
    hub.on('screen', syncPeople)
    hub.on('leave', u => {
      if (looking?.owner === u.id) exitLook()
      syncPeople()
    })
    hub.on('pose', ({id, x, z, ry}) => {
      const av = avatars.get(id)
      if (!av || av === app.me) return
      if (typeof x === 'number' && typeof z === 'number') av.target.set(x, 0, z)
      if (av.pos.distanceTo(av.target) > 8) av.pos.copy(av.target)
    })
    hub.on('chat', ({from, text}) => {
      const av = from && avatars.get(from.id)
      if (!av) return
      av.bubble.material.map?.dispose()
      av.bubble.material.map = bubbleTexture(text, from.profile?.color || '#ffb86b')
      av.bubble.material.needsUpdate = true
      av.bubbleUntil = performance.now() + 6000
    })
    hub.on('react', ({from, emoji}) => {
      const av = from && avatars.get(from.id)
      if (av) floatAbove(av.pos, emoji)
    })
    syncPeople()
    document.fonts?.ready.then(() => {
      desks.forEach(d => (d.key = null))
      avatars.forEach(a => (a.labelKey = ''))
      syncPeople()
    })
    setTimeout(() => $('.hint', hud).classList.add('fade'), 9000)
  }
})
