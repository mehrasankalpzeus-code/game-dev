// Apex Corporate States: procedural capital (megacorporate glass skyline) with the Commons path.
// Contract: buildCity(tier 1..5, { commons 0..3 }) -> { group, update(dt, t) }. See CONTRACTS.md.
// Everything is invented: no real brands, logos, people or parties.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HAS_DOM = typeof document !== 'undefined';
const CELL = 0.8;          // downtown grid spacing
const RING_R = 3.62;       // freeway ring centre radius
const RING_W = 0.34;
const DECK_Y = 0.2;

// ---------- small helpers ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lerp = (a, b, f) => a + (b - a) * f;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const _e = new THREE.Euler(), _q = new THREE.Quaternion();
// Build-time transform: position, scale, rotation (yaw, then pitch/roll applied first).
function T(x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q, new THREE.Vector3(sx, sy, sz));
}

// Collects geometry with per-vertex colours, merged into one mesh per material.
class Bucket {
  constructor() { this.list = []; this.tris = 0; }
  add(geo, color, matrix) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.morphAttributes = {};
    g.clearGroups();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (matrix) g.applyMatrix4(matrix);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    const col = color.isColor ? color : new THREE.Color(color);
    for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.list.push(g);
    this.tris += n / 3;
    return this;
  }
  mesh(material, { cast = false, receive = false } = {}) {
    if (!this.list.length) return null;
    const g = mergeGeometries(this.list, false);
    for (const x of this.list) x.dispose();
    this.list = [];
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    m.castShadow = cast; m.receiveShadow = receive;
    return m;
  }
}

// Ensure a 2D (x,z) profile winds so prism sides face outward.
function orient(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a > 0 ? pts.slice().reverse() : pts;
}
function polygon(n, rot = 0) {
  const p = []; for (let i = 0; i < n; i++) { const a = rot + (i / n) * Math.PI * 2; p.push([Math.cos(a), Math.sin(a)]); }
  return orient(p);
}
function chamferRect(ax = 1, az = 1, c = 0.3) {
  return orient([[ax, -az + c], [ax, az - c], [ax - c, az], [-ax + c, az], [-ax, az - c], [-ax, -az + c], [-ax + c, -az], [ax - c, -az]]);
}
function triLobe() { // rounded triangle, 9 points
  const p = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 2;
    for (const d of [-0.32, 0, 0.32]) { const r = d === 0 ? 1 : 0.86; p.push([Math.cos(a + d) * r, Math.sin(a + d) * r]); }
  }
  return orient(p);
}
const SQUARE = orient([[1, 1], [-1, 1], [-1, -1], [1, -1]]);
const CHAMFER = chamferRect(1, 1, 0.32);
const OCTO = polygon(8, Math.PI / 8);
const HEXA = polygon(6, Math.PI / 6);
const TRI = triLobe();

// Prism from a profile: optional twist (radians over full height) and taper (0..1 shrink at top).
function prismGeo(profile, h, segs = 1, twist = 0, taper = 0, cap = true, flip = false) {
  const n = profile.length, pos = [];
  const ring = (k) => {
    const f = k / segs, a = twist * f, s = 1 - taper * f, c = Math.cos(a), sn = Math.sin(a), y = h * f;
    return profile.map(([x, z]) => [(x * c + z * sn) * s, y, (-x * sn + z * c) * s]);
  };
  const tri = (a, b, c) => { if (flip) pos.push(...a, ...c, ...b); else pos.push(...a, ...b, ...c); };
  let prev = ring(0), cur = prev;
  for (let k = 1; k <= segs; k++) {
    cur = ring(k);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tri(prev[i], prev[j], cur[j]); tri(prev[i], cur[j], cur[i]);
    }
    prev = cur;
  }
  if (cap) { const c = [0, h, 0]; for (let i = 0; i < n; i++) tri(c, cur[i], cur[(i + 1) % n]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
// Flat annulus slab (top + both walls).
function annulusGeo(rIn, rOut, h, segs = 48) {
  const pos = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    const p = (r, a, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
    const o0 = p(rOut, a0, h), o1 = p(rOut, a1, h), i0 = p(rIn, a0, h), i1 = p(rIn, a1, h);
    pos.push(...i0, ...o1, ...o0, ...i0, ...i1, ...o1); // top (+y)
    const ob0 = p(rOut, a0, 0), ob1 = p(rOut, a1, 0), ib0 = p(rIn, a0, 0), ib1 = p(rIn, a1, 0);
    pos.push(...ob0, ...o0, ...o1, ...ob0, ...o1, ...ob1); // outer wall
    pos.push(...ib0, ...i1, ...i0, ...ib0, ...ib1, ...i1); // inner wall
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// Shared unit primitives (base at y = 0 unless noted).
const BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const BOXC = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0);
const CYL16 = new THREE.CylinderGeometry(1, 1, 1, 16).translate(0, 0.5, 0);
const CONE = new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0);
const ICO = new THREE.IcosahedronGeometry(1, 0);
const OCT = new THREE.OctahedronGeometry(1, 0);
const PLANE = new THREE.PlaneGeometry(1, 1);
const DISC8 = new THREE.CircleGeometry(1, 8);
const BAND_SQ = prismGeo(SQUARE, 0.03, 1, 0, 0, false);
const bandCache = new Map();
function bandGeo(profile, hgt = 0.028) {
  const key = profile; let m = bandCache.get(key);
  if (!m) { m = new Map(); bandCache.set(key, m); }
  let g = m.get(hgt); if (!g) { g = prismGeo(profile, hgt, 1, 0, 0, false); m.set(hgt, g); }
  return g;
}

// Palette
const COL = {
  asphalt: '#1b1e26', pad: '#4a4f5c', padLight: '#6c7280', stone: '#9aa0ab', stoneWarm: '#b8ad9c',
  concrete: '#b9b2a6', tan: '#c9a77c', brick: '#99573f', gray: '#8a8f99', steel: '#3a4150', dark: '#232833',
  glassA: '#2c5a9e', glassB: '#3b78c6', glassC: '#1f3e73', glassD: '#5a8fd0', glassDark: '#1b2638', silver: '#8fb0d8',
  accent: '#3d8bff', accentHot: '#7fb8ff', white: '#ffffff', warm: '#ffcf8a', warmDim: '#ffb766', cool: '#a9d2ff',
  red: '#ff3b30', leaf: '#4d9a3e', leaf2: '#6fbf4a', leaf3: '#3a7d3a', trunk: '#6b4a32', grass: '#3f7a36', grass2: '#5a9440',
  soil: '#6a4a33', solar: '#16284f', gold: '#ffd166', sunGreen: '#9fe870', water: '#2d6fb0',
};
const MURAL = ['#ff7a59', '#ffd166', '#ef476f', '#06d6a0', '#7b61ff', '#f78c6b', '#ffe29a', '#43aa8b'];
const STALL = ['#e4572e', '#f3a712', '#29bf12', '#3fa7d6', '#e85d75', '#ffcb47'];

// ---------- billboard atlas ----------
const PANELS = 8;
const BOARD_TEX = new Map();   // commons -> CanvasTexture | null
function drawAtlas(commons) {
  const cv = document.createElement('canvas');
  cv.width = 128 * PANELS; cv.height = 128;
  const g = cv.getContext('2d');
  const nCommunity = commons >= 3 ? PANELS : commons === 2 ? 3 : commons === 1 ? 1 : 0;
  const rng = mulberry32(777);
  for (let p = 0; p < PANELS; p++) {
    const x0 = p * 128;
    const community = p >= PANELS - nCommunity;
    g.save(); g.translate(x0, 0); g.beginPath(); g.rect(0, 0, 128, 128); g.clip();
    if (!community) {
      const pal = [['#071a3d', '#3d8bff'], ['#1a0533', '#c33dff'], ['#04141f', '#00e5ff'], ['#200a0a', '#ff4f6d'], ['#101010', '#ffd166']][p % 5];
      const gr = g.createLinearGradient(0, 0, 128, 128); gr.addColorStop(0, pal[0]); gr.addColorStop(1, pal[1]);
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      g.globalAlpha = 0.9;
      const kind = p % 4;
      g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff'; g.lineWidth = 6;
      if (kind === 0) { // stacked chevrons
        for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(24, 92 - k * 22); g.lineTo(64, 52 - k * 22); g.lineTo(104, 92 - k * 22); g.stroke(); }
      } else if (kind === 1) { // concentric rings
        for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(64, 60, 12 + k * 12, 0, Math.PI * 2); g.globalAlpha = 0.9 - k * 0.18; g.stroke(); }
      } else if (kind === 2) { // rising bars
        for (let k = 0; k < 5; k++) { const hh = 18 + k * 14 + rng() * 8; g.fillRect(16 + k * 20, 100 - hh, 14, hh); }
      } else { // diamond burst
        g.beginPath(); g.moveTo(64, 14); g.lineTo(98, 60); g.lineTo(64, 106); g.lineTo(30, 60); g.closePath(); g.fill();
        g.fillStyle = pal[1]; g.beginPath(); g.arc(64, 60, 14, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1; g.fillStyle = '#ffffff';
      g.font = 'bold 20px Orbitron, Arial, sans-serif'; g.textAlign = 'center';
      g.fillText(['APEX', 'ASCEND', 'MORE', 'NOW', 'APEX+', 'RISE', 'MAX+', 'UPGRADE'][p], 64, 122);
    } else {
      const pal = [['#1f4d2b', '#ffd166'], ['#2b5d34', '#ff9f5a'], ['#174a46', '#a8e05f']][p % 3];
      const gr = g.createLinearGradient(0, 128, 0, 0); gr.addColorStop(0, pal[0]); gr.addColorStop(1, pal[1]);
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const kind = p % 3;
      if (kind === 0) { // sun over hills
        g.fillStyle = '#fff2b3'; g.beginPath(); g.arc(64, 64, 22, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#fff2b3'; g.lineWidth = 4;
        for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; g.beginPath(); g.moveTo(64 + Math.cos(a) * 30, 64 + Math.sin(a) * 30); g.lineTo(64 + Math.cos(a) * 40, 64 + Math.sin(a) * 40); g.stroke(); }
        g.fillStyle = '#2f7a3a'; g.beginPath(); g.ellipse(40, 120, 60, 26, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#3f9a48'; g.beginPath(); g.ellipse(100, 124, 54, 22, 0, 0, Math.PI * 2); g.fill();
      } else if (kind === 1) { // leaves
        for (let k = 0; k < 5; k++) {
          g.save(); g.translate(64, 70); g.rotate(-1.2 + k * 0.6);
          g.fillStyle = ['#b6f07a', '#7fd36a', '#ffe08a', '#9fe870', '#d8f5a2'][k];
          g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(16, -26, 0, -54); g.quadraticCurveTo(-16, -26, 0, 0); g.fill(); g.restore();
        }
      } else { // linked circles
        const cs = ['#ffd166', '#ff9f5a', '#a8e05f', '#7fd3c8'];
        g.lineWidth = 7;
        for (let k = 0; k < 4; k++) { g.strokeStyle = cs[k]; g.beginPath(); g.arc(34 + k * 20, 60, 18, 0, Math.PI * 2); g.stroke(); }
      }
      g.fillStyle = '#fffbe8'; g.font = 'bold 20px Orbitron, Arial, sans-serif'; g.textAlign = 'center';
      g.fillText(['GROW', 'SHARE', 'OURS', 'TOGETHER', 'CO-OP', 'BLOOM', 'COMMONS', 'HELLO'][p], 64, 122);
    }
    g.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 2;
  return tex;
}

// ---------- the city ----------
export function buildCity(tier, opts = {}) {
  tier = clamp(Math.round(tier || 1), 1, 5);
  const commons = clamp(Math.round(opts.commons || 0), 0, 3);
  const group = new THREE.Group();
  group.name = 'city-usa';

  // Separate random streams so tier and commons never reshuffle the base layout.
  const rngLots = mulberry32(0xA9E7);
  const rngDeco = mulberry32(0x51CA);
  const rngCom = mulberry32(0xC0FFEE);

  const solid = new Bucket(), glass = new Bucket(), glow = new Bucket(), accent = new Bucket(), beacon = new Bucket();
  const boards = []; // { geo, matrix, panel, color }
  const roofs = [];  // flat roofs for gardens / solar: { x, z, y, hx, hz, big }
  const walls = [];  // wall faces facing +x or +z: { x, z, y0, y1, w, ry, used }
  const towers = []; // glass towers: { x, z, half, sx, sz, h, profile, twist, taper, ry, kind }
  const accentCol = new THREE.Color(COL.accent);
  const warmAccent = new THREE.Color(COL.gold);
  const greenAccent = new THREE.Color(COL.sunGreen);

  const tree = (x, z, s = 1, kind = 0, y = 0) => {
    const r = rngDeco();
    solid.add(BOX, COL.trunk, T(x, y, z, 0.03 * s, 0.1 * s, 0.03 * s));
    const leaf = [COL.leaf, COL.leaf2, COL.leaf3][Math.floor(r * 3)];
    if (kind === 1) solid.add(CONE, leaf, T(x, y + 0.06 * s, z, 0.09 * s, 0.26 * s, 0.09 * s, r * 3));
    else solid.add(ICO, leaf, T(x, y + 0.17 * s, z, 0.1 * s, 0.12 * s, 0.1 * s, r * 3));
  };
  const bush = (x, y, z, s = 1) => solid.add(ICO, rngCom() < 0.5 ? COL.leaf2 : COL.leaf, T(x, y + 0.03 * s, z, 0.05 * s, 0.045 * s, 0.05 * s, rngCom() * 3));

  // ---------- ground ----------
  solid.add(CYL16, COL.asphalt, T(0, 0, 0, 4.22, 0.02, 4.22));
  // Downtown grid cells
  const cells = [];
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    const x = i * CELL, z = j * CELL, r = Math.hypot(x, z);
    if (Math.abs(i) <= 1 && Math.abs(j) <= 1) continue; // hero district
    if (r > 3.0) continue;
    cells.push({ i, j, x, z, r });
  }
  const isPlaza = (c) => (c.i === 2 && c.j === 2) || (c.i === 3 && c.j === 2) || (c.i === 2 && c.j === 3);
  const isStadium = (c) => (c.i === 2 && c.j === -2) || (c.i === 3 && c.j === -2) || (c.i === 2 && c.j === -3);
  const lots = cells.filter(c => !isPlaza(c) && !isStadium(c));
  const PLAZA = { x: 1.87, z: 1.87 }, STAD = { x: 1.87, z: -1.87 };

  // ---------- assign lot tiers (all tiers generated, only <= tier built) ----------
  const deco = lots.find(c => c.i === -2 && c.j === -1);
  deco.tier = 1; deco.kind = 'deco';
  let pool = lots.filter(c => c !== deco).map(c => ({ c, k: rngLots() }));
  const take = (n, score) => { pool.sort((a, b) => score(a) - score(b)); const out = pool.slice(0, n); pool = pool.slice(n); return out.map(o => o.c); };
  take(11, o => o.c.r * 0.3 + o.k).forEach(c => (c.tier = 1));
  take(6, o => -o.c.r * 0.6 + o.k).forEach(c => (c.tier = 2));
  take(5, o => -o.c.r * 0.6 + o.k).forEach(c => (c.tier = 3));
  take(4, o => o.c.r + o.k * 0.3).forEach(c => (c.tier = 4));
  pool.forEach(o => (o.c.tier = 5));
  const MAXH = [0, 1.9, 3.0, 4.1, 4.9, 5.7];
  const CAPH = [0, 2.0, 3.2, 4.4, 5.1, 6.0];
  for (const c of lots) {
    const r1 = rngLots(), r2 = rngLots(), r3 = rngLots(), r4 = rngLots();
    c.rnd = [r1, r2, r3, r4];
    const fall = 1.12 - 0.27 * (c.r - 1.6) / 1.4;
    const back = 1 + 0.1 * (-(c.x + c.z)) / 3.4;
    c.h = clamp(MAXH[c.tier] * (0.62 + 0.38 * r1) * fall * back, 0.55, CAPH[c.tier]);
    c.half = 0.24 + 0.07 * r2;
    if (!c.kind) {
      if (c.tier === 1) c.kind = r3 < 0.25 ? 'darkbox' : 'office';
      else if (c.tier === 2) c.kind = r3 < 0.5 ? 'glass' : 'slab';
      else if (c.tier === 3) c.kind = r3 < 0.55 ? 'twist' : 'taper';
      else c.kind = r3 < 0.5 ? 'twistTri' : (r3 < 0.8 ? 'twist' : 'glass');
    }
  }

  // ---------- builders ----------
  function windowBands(x, z, profile, sx, sz, h, twist, taper, ry, from, warmFrac, spacing = 0.2) {
    for (let y = from; y < h - 0.1; y += spacing) {
      const r = rngDeco();
      if (r < 0.22) continue;
      const f = y / h, s = (1 - taper * f) * 1.03;
      const warm = rngDeco() < warmFrac;
      const col = new THREE.Color(warm ? COL.warm : COL.cool).multiplyScalar(0.25 + 0.7 * rngDeco());
      glow.add(bandGeo(profile), col, T(x, y, z, sx * s, 1, sz * s, ry + twist * f));
    }
  }
  function spire(x, y, z, len, r = 0.018) {
    solid.add(CYL, COL.steel, T(x, y, z, r, len, r));
    beacon.add(OCT, COL.red, T(x, y + len + 0.02, z, 0.035, 0.05, 0.035));
  }
  function crownLight(x, y, z, profile, sx, sz, ry, col) {
    accent.add(bandGeo(profile, 0.05), col, T(x, y, z, sx * 1.05, 1, sz * 1.05, ry));
  }
  function crownColor(seed) {
    if (commons >= 3 && seed < 0.6) return seed < 0.3 ? greenAccent : warmAccent;
    return seed < 0.25 ? new THREE.Color(COL.accentHot) : accentCol;
  }

  function office(c) {
    const [r1, r2, r3, r4] = c.rnd;
    const hx = c.half, hz = c.half * (0.8 + 0.2 * r4);
    const col = [COL.concrete, COL.tan, COL.brick, COL.gray][Math.floor(r2 * 4)];
    const h1 = c.h * (0.62 + 0.15 * r3);
    solid.add(BOX, col, T(c.x, 0, c.z, hx * 2, h1, hz * 2));
    windowBands(c.x, c.z, SQUARE, hx, hz, h1, 0, 0, 0, 0.14, 0.8, 0.16);
    walls.push({ x: c.x + hx, z: c.z, y0: 0.04, y1: Math.min(h1 - 0.05, 0.75), w: hz * 1.7, ry: Math.PI / 2, used: false });
    walls.push({ x: c.x, z: c.z + hz, y0: 0.04, y1: Math.min(h1 - 0.05, 0.75), w: hx * 1.7, ry: 0, used: false });
    let top = h1, tx = hx, tz = hz;
    if (c.h - h1 > 0.15) {
      tx = hx * 0.72; tz = hz * 0.72;
      roofs.push({ x: c.x + hx * 0.12, z: c.z + hz * 0.12, y: h1, hx: hx * 0.9, hz: hz * 0.9, ledge: true });
      solid.add(BOX, col, T(c.x - hx * 0.15, h1, c.z - hz * 0.15, tx * 2, c.h - h1, tz * 2));
      const g0 = glow.list.length;
      windowBands(c.x - hx * 0.15, c.z - hz * 0.15, SQUARE, tx, tz, c.h - h1, 0, 0, 0, 0.1, 0.8, 0.16);
      liftGlow(g0, h1);
      top = c.h;
    }
    solid.add(BOX, COL.steel, T(c.x - (top > h1 ? hx * 0.15 : 0), top, c.z - (top > h1 ? hz * 0.15 : 0), tx * 2 + 0.02, 0.025, tz * 2 + 0.02));
    const rx = c.x - (top > h1 ? hx * 0.15 : 0), rz = c.z - (top > h1 ? hz * 0.15 : 0);
    roofs.push({ x: rx, z: rz, y: top + 0.025, hx: tx * 0.9, hz: tz * 0.9, ledge: false });
    // rooftop clutter: HVAC + classic water tower
    solid.add(BOX, COL.gray, T(rx + tx * 0.4, top + 0.025, rz - tz * 0.4, 0.1, 0.06, 0.08));
    if (r4 < 0.45) {
      const wx = rx - tx * 0.35, wz = rz + tz * 0.3, wy = top + 0.025;
      for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) solid.add(BOX, COL.dark, T(wx + dx * 0.04, wy, wz + dz * 0.04, 0.012, 0.09, 0.012));
      solid.add(CYL, '#7a4a32', T(wx, wy + 0.09, wz, 0.06, 0.09, 0.06));
      solid.add(CONE, '#5a3524', T(wx, wy + 0.18, wz, 0.065, 0.05, 0.065));
    }
    c.roofTop = top;
  }

  function darkbox(c) {
    const [, r2, r3] = c.rnd;
    const hx = c.half, hz = c.half * (0.75 + 0.25 * r3);
    glass.add(BOX, COL.glassDark, T(c.x, 0, c.z, hx * 2, c.h, hz * 2));
    windowBands(c.x, c.z, SQUARE, hx, hz, c.h, 0, 0, 0, 0.12, 0.35, 0.15);
    solid.add(BOX, COL.steel, T(c.x, c.h, c.z, hx * 2 + 0.02, 0.04, hz * 2 + 0.02));
    roofs.push({ x: c.x, z: c.z, y: c.h + 0.04, hx: hx * 0.9, hz: hz * 0.9, ledge: false });
    walls.push({ x: c.x + hx, z: c.z, y0: 0.04, y1: Math.min(c.h - 0.1, 0.7), w: hz * 1.7, ry: Math.PI / 2, used: false, glassy: true });
    if (r2 < 0.5) solid.add(BOX, COL.gray, T(c.x - hx * 0.4, c.h + 0.04, c.z + hz * 0.3, 0.1, 0.05, 0.1));
    c.roofTop = c.h + 0.04;
  }

  function decoTower(c) {
    // Invented art-deco classic: stone setbacks, warm crown lights, spire.
    const steps = [[0.32, 1.05], [0.25, 1.55], [0.18, 1.9], [0.1, 2.05]];
    let y = 0;
    for (const [hs, top] of steps) {
      solid.add(BOX, COL.stoneWarm, T(c.x, y, c.z, hs * 2, top - y, hs * 2));
      windowBands(c.x, c.z, SQUARE, hs, hs, top - y, 0, 0, 0, 0.1, 0.9, 0.14);
      // vertical piers
      for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) solid.add(BOX, '#d8cbb3', T(c.x + dx * hs, y, c.z + dz * hs, 0.035, top - y + 0.02, 0.035));
      accent.add(bandGeo(SQUARE, 0.025), new THREE.Color(COL.warm).multiplyScalar(0.8), T(c.x, top - 0.04, c.z, hs * 1.04, 1, hs * 1.04));
      y = top;
    }
    roofs.push({ x: c.x, z: c.z, y: 1.05, hx: 0.29, hz: 0.29, ledge: true });
    spire(c.x, 2.05, c.z, 0.32, 0.02);
    walls.push({ x: c.x, z: c.z + 0.32, y0: 0.04, y1: 0.7, w: 0.5, ry: 0, used: false });
    c.roofTop = 2.05;
  }

  // Offsets every glow band added by windowBands after index `start` up by dy (used for stacked blocks).
  function liftGlow(start, dy) { for (let k = start; k < glow.list.length; k++) glow.list[k].translate(0, dy, 0); }

  function glassTower(c, o) {
    const { profile, twist = 0, taper = 0, segs = 1, sx = c.half, sz = c.half, ry = 0, col, crown = true, fins = false, spireLen = 0 } = o;
    glass.add(prismGeo(profile, c.h, segs, twist, taper), col, T(c.x, 0, c.z, sx, 1, sz, ry));
    windowBands(c.x, c.z, profile, sx, sz, c.h, twist, taper, ry, 0.15, commons >= 3 ? 0.35 : 0.06);
    const topS = 1 - taper;
    const cc = crownColor(c.rnd ? c.rnd[3] : 0.5);
    if (crown) {
      crownLight(c.x, c.h - 0.07, c.z, profile, sx * topS, sz * topS, ry + twist, cc);
      solid.add(prismGeo(profile, 0.05), COL.steel, T(c.x, c.h, c.z, sx * topS * 0.96, 1, sz * topS * 0.96, ry + twist));
    }
    if (fins && !twist && !taper) {
      // vertical light lines on the chamfer faces
      const d = 1 - 0.16;
      for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const lx = dx * d * sx, lz = dz * d * sz, ca = Math.cos(ry), sa = Math.sin(ry);
        accent.add(BOX, cc.clone().multiplyScalar(0.7), T(c.x + lx * ca + lz * sa, 0.1, c.z - lx * sa + lz * ca, 0.018, c.h - 0.18, 0.018, ry + Math.PI / 4));
      }
    }
    if (spireLen > 0) spire(c.x, c.h + 0.05, c.z, spireLen);
    accent.add(bandGeo(profile, 0.06), new THREE.Color(COL.accentHot).multiplyScalar(0.5), T(c.x, 0.04, c.z, sx * 1.02, 1, sz * 1.02, ry)); // lobby glow
    const rec = { x: c.x, z: c.z, half: Math.max(sx, sz), sx, sz, h: c.h, profile, twist, taper, ry, roofY: c.h + 0.05, topS };
    towers.push(rec);
    c.roofTop = c.h + 0.05;
    c.tower = rec;
    if (!taper && !twist) roofs.push({ x: c.x, z: c.z, y: c.h + 0.05, hx: sx * 0.6, hz: sz * 0.6, ledge: false, tower: true });
    return rec;
  }

  function buildLot(c) {
    const [r1, r2, r3, r4] = c.rnd;
    const glassCol = [COL.glassA, COL.glassB, COL.glassC, COL.glassD, COL.silver][Math.floor(r4 * 5)];
    // lot pad
    solid.add(BOX, COL.pad, T(c.x, 0, c.z, 0.7, 0.035, 0.7));
    switch (c.kind) {
      case 'deco': decoTower(c); break;
      case 'office': office(c); break;
      case 'darkbox': darkbox(c); break;
      case 'glass':
        glassTower(c, { profile: CHAMFER, col: glassCol, fins: true, spireLen: c.h > 3 ? 0.35 : 0 });
        break;
      case 'slab': {
        const ry = r2 < 0.5 ? 0 : Math.PI / 2;
        glassTower(c, { profile: chamferRect(1, 0.55, 0.2), col: glassCol, sx: c.half * 1.05, sz: c.half * 1.05, ry, fins: false });
        // accent fin on the slab's face
        accent.add(BOX, accentCol, T(c.x, 0.1, c.z, ry ? 0.6 * c.half : 0.02, c.h - 0.15, ry ? 0.02 : 0.6 * c.half, ry));
        break;
      }
      case 'twist':
        glassTower(c, { profile: CHAMFER, col: glassCol, twist: (0.6 + 0.7 * r1) * (r2 < 0.5 ? 1 : -1), taper: 0.12, segs: 8, spireLen: c.h > 4 ? 0.45 : 0 });
        break;
      case 'taper':
        glassTower(c, { profile: HEXA, col: glassCol, taper: 0.38, segs: 1, spireLen: 0.5 });
        break;
      case 'twistTri':
        glassTower(c, { profile: TRI, col: glassCol, sx: c.half * 1.15, sz: c.half * 1.15, twist: 1.2 + r1 * 0.8, taper: 0.22, segs: 9, spireLen: 0.55 });
        break;
    }
  }

  function parking(c, forceGarden = false) {
    const garden = forceGarden || (commons >= 3) || (commons === 2 && c.rnd[1] < 0.45) || (commons === 1 && c.rnd[1] < 0.15);
    if (!garden) {
      solid.add(BOX, '#2c313c', T(c.x, 0, c.z, 0.7, 0.03, 0.7));
      for (let k = -2; k <= 2; k++) solid.add(BOX, '#c9ccd2', T(c.x + k * 0.13, 0.03, c.z, 0.01, 0.003, 0.56));
      for (let k = 0; k < 6; k++) {
        const r = rngDeco();
        if (r < 0.35) continue;
        const px = c.x - 0.26 + (k % 5) * 0.13 + 0.065, pz = c.z + (k < 3 ? -0.17 : 0.17);
        solid.add(BOX, ['#c23b3b', '#e0e0e0', '#3b6ec2', '#222831', '#d9a93a'][Math.floor(r * 5)], T(px, 0.03, pz, 0.05, 0.035, 0.09));
      }
    } else if (commons >= 3) {
      // pocket park
      solid.add(BOX, COL.grass, T(c.x, 0, c.z, 0.7, 0.04, 0.7));
      solid.add(BOX, COL.stoneWarm, T(c.x, 0.04, c.z, 0.08, 0.005, 0.66));
      for (let k = 0; k < 4; k++) tree(c.x + (k % 2 ? 0.2 : -0.2), c.z + (k < 2 ? 0.2 : -0.2), 0.9 + rngCom() * 0.3, k % 2, 0.04);
    } else {
      // community garden plots
      solid.add(BOX, COL.grass2, T(c.x, 0, c.z, 0.7, 0.035, 0.7));
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b += 2) {
        solid.add(BOX, COL.soil, T(c.x + a * 0.2, 0.035, c.z + b * 0.13, 0.15, 0.02, 0.16));
        bush(c.x + a * 0.2 - 0.03, 0.05, c.z + b * 0.13, 0.7); bush(c.x + a * 0.2 + 0.04, 0.05, c.z + b * 0.13 + 0.03, 0.6);
      }
      solid.add(BOX, '#8a6a4a', T(c.x + 0.27, 0.035, c.z - 0.27, 0.1, 0.08, 0.08)); // tool shed
    }
  }

  // ---------- hero district (centre 3x3 cells) ----------
  const hero = { top: 2.0, emblemY: 2.3, emblemScale: 0.28 };
  function heroDistrict() {
    const green3 = commons >= 3;
    solid.add(BOX, green3 ? COL.grass : COL.stone, T(0, 0, 0, 2.3, 0.04, 2.3));
    // paved cross paths
    solid.add(BOX, green3 ? COL.stoneWarm : COL.padLight, T(0, 0.04, 0, 2.3, 0.006, 0.22));
    solid.add(BOX, green3 ? COL.stoneWarm : COL.padLight, T(0, 0.04, 0, 0.22, 0.006, 2.3));
    // corner trees
    const tc = green3 ? 4 : 2;
    for (const [dx, dz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      for (let k = 0; k < tc; k++) tree(dx * (0.85 + (k % 2) * 0.17), dz * (0.85 + (k >> 1) * 0.17), 0.9, 0, 0.04);
    }
    if (tier >= 3) { // searchlight housings at the plaza corners
      const corners = [[-0.98, -0.98], [0.98, -0.98], [-0.98, 0.98], [0.98, 0.98]];
      for (let k = 0; k < (tier === 3 ? 2 : 4); k++) {
        solid.add(CYL, COL.steel, T(corners[k][0], 0.04, corners[k][1], 0.07, 0.08, 0.07));
        glow.add(CYL, new THREE.Color(COL.cool).multiplyScalar(1.3), T(corners[k][0], 0.12, corners[k][1], 0.05, 0.012, 0.05));
      }
    }
    if (tier <= 4) {
      // reflecting pool + jets at the front
      glass.add(CYL16, COL.water, T(0.0, 0.04, 0.92, 0.2, 0.012, 0.16));
      for (let k = 0; k < 3; k++) glow.add(CYL, new THREE.Color(COL.cool).multiplyScalar(0.9), T(-0.1 + k * 0.1, 0.05, 0.92, 0.012, 0.08 + (k === 1 ? 0.06 : 0), 0.012));
    }
    if (tier <= 4) {
      solid.add(BOX, COL.steel, T(0, 0.04, 0, 1.3, 0.3, 1.3));
      windowBands(0, 0, SQUARE, 0.65, 0.65, 0.3, 0, 0, 0, 0.1, 0.4, 0.12);
      roofs.push({ x: 0.42, z: 0.42, y: 0.34, hx: 0.18, hz: 0.18, ledge: true, podium: true });
      roofs.push({ x: -0.42, z: 0.42, y: 0.34, hx: 0.18, hz: 0.18, ledge: true, podium: true });
    }
    const hc = { x: 0, z: 0, half: 0.4, rnd: [0.5, 0.5, 0.5, 0.2] };
    if (tier === 1) {
      hc.h = 1.95;
      glass.add(BOX, COL.glassC, T(0, 0.34, 0, 0.72, hc.h - 0.34, 0.72));
      const g0 = glow.list.length;
      windowBands(0, 0, SQUARE, 0.36, 0.36, hc.h - 0.34, 0, 0, 0, 0.12, 0.2, 0.16);
      liftGlow(g0, 0.34);
      solid.add(BOX, COL.steel, T(0, hc.h, 0, 0.74, 0.05, 0.74));
      accent.add(bandGeo(SQUARE, 0.04), accentCol, T(0, hc.h - 0.06, 0, 0.375, 1, 0.375));
      towers.push({ x: 0, z: 0, half: 0.36, sx: 0.36, sz: 0.36, h: hc.h, profile: SQUARE, twist: 0, taper: 0, ry: 0, roofY: hc.h + 0.05, topS: 1, hero: true });
      hero.top = hc.h + 0.05; hero.emblemY = hero.top + 0.22; hero.emblemScale = 0.26;
    } else if (tier === 2) {
      hc.h = 3.6;
      glassTower(hc, { profile: CHAMFER, col: COL.glassB, sx: 0.44, sz: 0.44, taper: 0.14, segs: 1, fins: false });
      spire(0, hc.h + 0.05, 0, 0.35);
      towers[towers.length - 1].hero = true;
      hero.top = hc.h + 0.4; hero.emblemY = hc.h + 0.75; hero.emblemScale = 0.42;
    } else if (tier === 3) {
      hc.h = 5.0;
      glassTower(hc, { profile: CHAMFER, col: COL.glassB, sx: 0.5, sz: 0.5, twist: 1.3, taper: 0.26, segs: 10 });
      towers[towers.length - 1].hero = true;
      spire(0, hc.h + 0.05, 0, 0.4);
      hero.top = hc.h + 0.45; hero.emblemY = hc.h + 0.85; hero.emblemScale = 0.5;
    } else if (tier === 4) {
      hc.h = 6.4;
      glassTower(hc, { profile: TRI, col: COL.glassB, sx: 0.62, sz: 0.62, twist: 1.9, taper: 0.36, segs: 12 });
      towers[towers.length - 1].hero = true;
      // crown halo
      accent.add(new THREE.TorusGeometry(0.42, 0.025, 4, 24), crownColor(0.1), T(0, hc.h - 0.4, 0, 1, 1, 1, 0, Math.PI / 2));
      spire(0, hc.h + 0.05, 0, 0.55);
      hero.top = hc.h + 0.6; hero.emblemY = hc.h + 1.05; hero.emblemScale = 0.56;
    } else {
      arcology();
    }
  }

  function arcology() {
    const g3 = commons >= 3;
    // terraced octagonal podium
    const steps = [[1.12, 0.28], [0.96, 0.56], [0.8, 0.82]];
    let y = 0.04;
    for (const [r, top] of steps) {
      glass.add(prismGeo(OCTO, top - y), COL.glassC, T(0, y, 0, r, 1, r));
      accent.add(bandGeo(OCTO, 0.03), accentCol, T(0, top - 0.06, 0, r * 1.02, 1, r * 1.02));
      solid.add(prismGeo(OCTO, 0.02), g3 ? COL.grass : COL.steel, T(0, top, 0, r * 1.01, 1, r * 1.01));
      if (g3) for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; bush(Math.cos(a) * r * 0.88, top + 0.02, Math.sin(a) * r * 0.88, 1.1); }
      y = top;
    }
    // central core
    const core = { x: 0, z: 0, h: 8.0, half: 0.42, rnd: [0.5, 0.5, 0.5, 0.15] };
    // build manually starting at podium top
    const H = 8.0 - 0.82;
    glass.add(prismGeo(TRI, H, 14, 2.2, 0.45), COL.glassB, T(0, 0.82, 0, 0.5, 1, 0.5));
    for (let yy = 0.15; yy < H - 0.1; yy += 0.2) {
      if (rngDeco() < 0.2) continue;
      const f = yy / H, s = (1 - 0.45 * f) * 1.03;
      const warm = rngDeco() < (g3 ? 0.4 : 0.05);
      glow.add(bandGeo(TRI), new THREE.Color(warm ? COL.warm : COL.cool).multiplyScalar(0.3 + 0.7 * rngDeco()), T(0, 0.82 + yy, 0, 0.5 * s, 1, 0.5 * s, 2.2 * f));
    }
    // three leaning legs
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * Math.PI * 2 + Math.PI / 6;
      const bx = Math.cos(a) * 1.0, bz = Math.sin(a) * 1.0, tx = Math.cos(a) * 0.28, tz = Math.sin(a) * 0.28;
      const y0 = 0.82, y1 = 7.0, L = Math.hypot(bx - tx, y1 - y0, bz - tz);
      const lean = Math.atan2(Math.hypot(bx - tx, bz - tz), y1 - y0);
      // rotate a vertical prism: tilt about the horizontal axis perpendicular to the radial direction
      const m = new THREE.Matrix4().makeTranslation(bx, y0, bz)
        .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)), lean))
        .multiply(new THREE.Matrix4().makeScale(0.27, 1, 0.27));
      glass.add(prismGeo(HEXA, L, 1, 0, 0.4), '#7aa6e0', m);
      for (let s = 0.4; s < L - 0.3; s += 0.32) {
        const f = s / L;
        const mm = new THREE.Matrix4().makeTranslation(bx, y0, bz)
          .multiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)), lean))
          .multiply(new THREE.Matrix4().makeTranslation(0, s, 0))
          .multiply(new THREE.Matrix4().makeScale(0.27 * (1 - 0.4 * f) * 1.05, 1, 0.27 * (1 - 0.4 * f) * 1.05));
        glow.add(bandGeo(HEXA), new THREE.Color(COL.cool).multiplyScalar(0.4 + 0.5 * rngDeco()), mm);
        if (g3 && s > 1 && Math.round(s / 0.32) % 4 === 0) {
          const ff = (s * Math.cos(lean)) / (y1 - y0), px = lerp(bx, tx, ff), pz = lerp(bz, tz, ff);
          solid.add(BOX, COL.grass, T(px * 1.12, y0 + s * Math.cos(lean), pz * 1.12, 0.16, 0.04, 0.16, -a));
          bush(px * 1.15, y0 + s * Math.cos(lean) + 0.04, pz * 1.15, 1.1);
        }
      }
      // sky bridges from legs to core
      for (const by of [2.4, 4.2, 6.0]) {
        const f = (by - y0) / (y1 - y0);
        const lx = lerp(bx, tx, f), lz = lerp(bz, tz, f), len = Math.hypot(lx, lz);
        glass.add(BOX, COL.glassC, T(lx / 2, by, lz / 2, len, 0.07, 0.09, -a));
        accent.add(BOX, accentCol, T(lx / 2, by - 0.012, lz / 2, len, 0.012, 0.1, -a));
      }
    }
    // crown
    accent.add(new THREE.TorusGeometry(0.42, 0.03, 4, 28), crownColor(0.1), T(0, 7.15, 0, 1, 1, 1, 0, Math.PI / 2));
    accent.add(new THREE.TorusGeometry(0.3, 0.025, 4, 24), accentCol, T(0, 7.55, 0, 1, 1, 1, 0, Math.PI / 2));
    solid.add(CONE, COL.steel, T(0, 7.95, 0, 0.12, 0.35, 0.12));
    beacon.add(OCT, COL.red, T(0, 8.32, 0, 0.04, 0.06, 0.04));
    towers.push({ x: 0, z: 0, half: 0.5, sx: 0.5, sz: 0.5, h: 8.0, profile: TRI, twist: 2.2, taper: 0.45, ry: 0, roofY: 8.0, topS: 0.55, hero: true, arcology: true });
    hero.top = 8.3; hero.emblemY = 8.5; hero.emblemScale = 0.6;
  }

  // ---------- build lots, hero, reserved sites ----------
  heroDistrict();
  for (const c of lots) { if (c.tier <= tier) buildLot(c); else parking(c); }

  // Stadium (tier 2+) or parking
  const stadCells = cells.filter(isStadium);
  if (tier >= 2) {
    const sx = STAD.x, sz = STAD.z;
    solid.add(CYL16, COL.padLight, T(sx, 0, sz, 0.66, 0.035, 0.66));
    solid.add(prismGeo(polygon(20), 0.3), '#cfd5df', T(sx, 0.035, sz, 0.6, 1, 0.52, Math.PI / 4));
    solid.add(prismGeo(polygon(20), 0.27, 1, 0, -0.45, false, true), '#7d8795', T(sx, 0.065, sz, 0.4, 1, 0.33, Math.PI / 4));
    solid.add(CYL16, '#3f8f3a', T(sx, 0.035, sz, 0.38, 0.04, 0.31, Math.PI / 4));
    solid.add(BOX, '#e8f0e8', T(sx, 0.075, sz, 0.01, 0.003, 0.5, Math.PI / 4));
    accent.add(new THREE.TorusGeometry(1, 0.03, 3, 24), commons >= 3 ? warmAccent : accentCol, T(sx, 0.34, sz, 0.6, 0.52, 1, Math.PI / 4, Math.PI / 2));
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + k * Math.PI / 2 + 0.6;
      const px = sx + Math.cos(a) * 0.58, pz = sz + Math.sin(a) * 0.5;
      solid.add(BOX, COL.steel, T(px, 0, pz, 0.025, 0.55, 0.025));
      glow.add(BOX, new THREE.Color(COL.white).multiplyScalar(1.2), T(px, 0.55, pz, 0.08, 0.04, 0.03, -a));
    }
    if (commons >= 3) { // solar canopy ring on the stadium roof
      for (let k = 0; k < 10; k++) {
        const a = k / 10 * Math.PI * 2;
        glass.add(BOX, COL.solar, T(sx + Math.cos(a) * 0.5, 0.33, sz + Math.sin(a) * 0.43, 0.16, 0.012, 0.09, -a, 0, 0.35));
      }
    }
    // stadium screen
    boards.push({ geo: PLANE, m: T(sx - 0.25, 0.62, sz + 0.25, 0.42, 0.24, 1, Math.PI / 4), panel: 2 });
    solid.add(BOX, COL.steel, T(sx - 0.27, 0.3, sz + 0.27, 0.03, 0.32, 0.03));
  } else {
    stadCells.forEach(c => { c.rnd = [0.5, 0.9, 0.5, 0.5]; parking(c, false); });
  }

  // Plaza (corporate plaza; Commons markets; at commons 3 a big community plaza)
  const plazaCells = cells.filter(isPlaza);
  function stall(x, z, ry, colr) {
    const ca = Math.cos(ry), sa = Math.sin(ry);
    solid.add(BOX, '#8a5a3a', T(x, 0.04, z, 0.14, 0.06, 0.08, ry));
    for (const [dx, dz] of [[-0.065, -0.04], [0.065, -0.04], [-0.065, 0.04], [0.065, 0.04]]) solid.add(BOX, '#5a3b26', T(x + dx * ca + dz * sa, 0.04, z - dx * sa + dz * ca, 0.008, 0.13, 0.008, ry));
    solid.add(BOX, colr, T(x, 0.17, z, 0.17, 0.012, 0.12, ry, 0.25));
    for (let k = 0; k < 3; k++) solid.add(BOX, MURAL[(k * 3 + Math.floor(x * 10)) & 7], T(x - 0.04 + k * 0.04, 0.1, z, 0.03, 0.02, 0.05, ry));
  }
  function stringLights(x0, y0, z0, x1, y1, z1, n = 9, sag = 0.06) {
    solid.add(BOX, COL.dark, T(x0, 0.04, z0, 0.01, y0 - 0.04, 0.01));
    solid.add(BOX, COL.dark, T(x1, 0.04, z1, 0.01, y1 - 0.04, 0.01));
    for (let k = 1; k < n; k++) {
      const f = k / n, y = lerp(y0, y1, f) - sag * 4 * f * (1 - f);
      const col = new THREE.Color(k % 3 === 0 ? COL.gold : (k % 3 === 1 ? COL.warm : '#ff9e6b')).multiplyScalar(1.1);
      glow.add(OCT, col, T(lerp(x0, x1, f), y, lerp(z0, z1, f), 0.012, 0.014, 0.012));
    }
  }
  function plaza() {
    if (commons < 3) {
      for (const c of plazaCells) solid.add(BOX, COL.stone, T(c.x, 0, c.z, 0.78, 0.04, 0.78));
      // corporate fountain + abstract chevron sculpture
      glass.add(CYL16, COL.water, T(1.6, 0.04, 1.6, 0.24, 0.02, 0.24));
      solid.add(prismGeo(polygon(16), 0.04, 1, 0, 0, false), COL.padLight, T(1.6, 0.04, 1.6, 0.25, 1, 0.25));
      glow.add(CYL, new THREE.Color(COL.cool).multiplyScalar(1.0), T(1.6, 0.05, 1.6, 0.02, 0.16, 0.02));
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; glow.add(CYL, new THREE.Color(COL.cool).multiplyScalar(0.7), T(1.6 + Math.cos(a) * 0.14, 0.05, 1.6 + Math.sin(a) * 0.14, 0.01, 0.08, 0.01)); }
      solid.add(BOX, COL.silver, T(2.4, 0.04, 1.6, 0.06, 0.38, 0.06, Math.PI / 4, 0, 0.5));
      solid.add(BOX, COL.silver, T(2.4, 0.04, 1.6, 0.06, 0.38, 0.06, Math.PI / 4, 0, -0.5));
      accent.add(OCT, accentCol, T(2.4, 0.4, 1.6, 0.05, 0.07, 0.05));
      for (const [x, z] of [[1.3, 2.2], [1.9, 2.7], [2.1, 1.35], [2.7, 1.9]]) { solid.add(BOX, COL.padLight, T(x, 0.04, z, 0.14, 0.05, 0.14)); tree(x, z, 0.9, 0, 0.09); }
      if (commons >= 1) {
        // co-op market stalls with warm string lights
        const n = commons === 1 ? 4 : 7;
        const spots = [[1.4, 2.42], [1.62, 2.5], [1.84, 2.42], [1.62, 2.22], [2.35, 1.35], [2.58, 1.45], [2.4, 1.85]];
        for (let k = 0; k < n; k++) stall(spots[k][0], spots[k][1], k < 4 ? 0 : Math.PI / 2, STALL[k % STALL.length]);
        stringLights(1.3, 0.28, 2.28, 1.95, 0.28, 2.28);
        stringLights(1.3, 0.28, 2.62, 1.95, 0.28, 2.62);
        if (commons >= 2) { stringLights(2.25, 0.28, 1.3, 2.25, 0.28, 1.95); stringLights(2.7, 0.28, 1.3, 2.7, 0.28, 1.95); }
      }
    } else {
      // Big community plaza: lawns, trees, amphitheatre, market, solar pergola, garden beds.
      for (const c of plazaCells) solid.add(BOX, COL.grass, T(c.x, 0, c.z, 0.78, 0.04, 0.78));
      solid.add(BOX, COL.stoneWarm, T(1.6, 0.04, 2.0, 0.12, 0.006, 1.2));
      solid.add(BOX, COL.stoneWarm, T(2.0, 0.04, 1.6, 1.2, 0.006, 0.12));
      // amphitheatre steps (semicircle) at the C cell
      for (let k = 0; k < 4; k++) solid.add(prismGeo(polygon(16), 0.03 * (k + 1), 1, 0, 0), k % 2 ? COL.stoneWarm : '#c9bda8', T(1.6, 0.04, 2.55, 0.34 - k * 0.07, 1, 0.24 - k * 0.05));
      solid.add(CYL16, '#d9c9a8', T(1.6, 0.04, 2.38, 0.1, 0.03, 0.06));
      // solar pergola over seating at A
      for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) solid.add(BOX, '#7a5a3a', T(1.6 + dx * 0.26, 0.04, 1.6 + dz * 0.26, 0.02, 0.3, 0.02));
      for (let k = 0; k < 4; k++) glass.add(BOX, COL.solar, T(1.6, 0.34, 1.6 - 0.21 + k * 0.14, 0.6, 0.012, 0.12, 0, 0.3));
      for (let k = 0; k < 3; k++) solid.add(BOX, '#9a7a52', T(1.6 + (k - 1) * 0.16, 0.04, 1.6, 0.1, 0.04, 0.04));
      // market at B
      const spots = [[2.25, 1.38], [2.48, 1.38], [2.71, 1.45], [2.25, 1.82], [2.48, 1.85]];
      spots.forEach(([x, z], k) => stall(x, z, 0, STALL[k % STALL.length]));
      stringLights(2.15, 0.3, 1.6, 2.8, 0.3, 1.6);
      stringLights(1.3, 0.3, 1.3, 1.95, 0.3, 1.3);
      stringLights(1.3, 0.3, 2.75, 1.9, 0.3, 2.75, 9);
      // ring of trees
      const treeSpots = [[1.25, 1.85], [1.25, 2.2], [1.95, 2.2], [1.95, 2.75], [2.2, 2.05], [2.85, 1.25], [2.75, 1.85], [2.05, 1.25], [1.3, 2.8], [1.95, 1.95]];
      treeSpots.forEach(([x, z], k) => tree(x, z, 1.0 + (k % 3) * 0.15, k % 4 === 0 ? 1 : 0, 0.04));
      // garden beds
      for (let k = 0; k < 3; k++) { solid.add(BOX, COL.soil, T(2.25 + k * 0.2, 0.04, 2.2, 0.14, 0.03, 0.1)); bush(2.25 + k * 0.2, 0.07, 2.2, 0.8); }
    }
  }
  plaza();

  // ---------- freeway ring ----------
  const ringY = DECK_Y;
  solid.add(annulusGeo(RING_R - RING_W / 2, RING_R + RING_W / 2, 0.05, 64), '#2a2f3a', T(0, ringY - 0.05, 0));
  solid.add(annulusGeo(RING_R - 0.006, RING_R + 0.006, 0.008, 64), '#d7c28a', T(0, ringY, 0));
  accent.add(annulusGeo(RING_R + RING_W / 2 - 0.018, RING_R + RING_W / 2, 0.03, 64), commons >= 3 ? greenAccent.clone().multiplyScalar(0.7) : accentCol.clone().multiplyScalar(0.8), T(0, ringY, 0));
  accent.add(annulusGeo(RING_R - RING_W / 2, RING_R - RING_W / 2 + 0.018, 0.03, 64), commons >= 3 ? greenAccent.clone().multiplyScalar(0.7) : accentCol.clone().multiplyScalar(0.8), T(0, ringY, 0));
  for (let k = 0; k < 20; k++) {
    const a = k / 20 * Math.PI * 2;
    solid.add(BOX, '#5a6070', T(Math.cos(a) * RING_R, 0, Math.sin(a) * RING_R, 0.1, ringY - 0.05, 0.14, -a));
    if (k % 2 === 0) glow.add(BOX, new THREE.Color(COL.warm).multiplyScalar(1.1), T(Math.cos(a) * (RING_R + RING_W / 2 + 0.01), ringY + 0.12, Math.sin(a) * (RING_R + RING_W / 2 + 0.01), 0.02, 0.015, 0.05, -a));
  }

  // ---------- outer land (radius 3.85-4.2): low only ----------
  const outerTrees = [0.4, 0.9, 1.3, 2.1, 2.6, 3.0, 3.5, 4.0, 4.5, 5.1, 5.6, 6.0];
  outerTrees.forEach((a, k) => tree(Math.cos(a) * 4.0, Math.sin(a) * 4.0, 0.8 + (k % 3) * 0.1, k % 3 === 0 ? 1 : 0, 0.02));
  // classic highway billboards (front quadrant, facing out)
  const hwBoards = [0.25, 1.15, ...(tier >= 3 ? [0.7] : []), ...(tier >= 4 ? [1.55] : [])];
  hwBoards.forEach((a, k) => {
    const r = 3.98, x = Math.cos(a) * r, z = Math.sin(a) * r, ry = Math.atan2(Math.cos(a), Math.sin(a));
    solid.add(BOX, COL.steel, T(x, 0, z, 0.025, 0.42, 0.025));
    solid.add(BOX, COL.dark, T(x - Math.cos(a) * 0.012, 0.4, z - Math.sin(a) * 0.012, 0.44, 0.26, 0.015, ry));
    boards.push({ geo: PLANE, m: T(x + Math.cos(a) * 0.002, 0.53, z + Math.sin(a) * 0.002, 0.4, 0.22, 1, ry), panel: (k * 3) % PANELS });
  });
  // low warehouses / suburbs behind (back side)
  for (const a of [3.9, 4.3, 4.75, 5.3]) {
    const x = Math.cos(a) * 4.02, z = Math.sin(a) * 4.02;
    solid.add(BOX, '#7d838e', T(x, 0.02, z, 0.24, 0.1, 0.16, -a));
    solid.add(BOX, '#5a606b', T(x, 0.12, z, 0.25, 0.015, 0.17, -a));
    roofs.push({ x, z, y: 0.135, hx: 0.1, hz: 0.06, ledge: false, ry: -a, low: true });
  }

  // ---------- sky bridges between neighbouring glass towers ----------
  if (tier >= 3) {
    const tall = lots.filter(c => c.tier <= tier && c.tower && c.h > 2.4);
    let n = 0; const maxB = tier * 2 - 3;
    for (let a = 0; a < tall.length && n < maxB; a++) for (let b = a + 1; b < tall.length && n < maxB; b++) {
      const A = tall[a], B = tall[b], d = Math.hypot(A.x - B.x, A.z - B.z);
      if (d > CELL * 1.01) continue;
      const y = Math.min(A.h, B.h) * (0.45 + 0.2 * A.rnd[0]);
      const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, ry = Math.atan2(-(B.z - A.z), B.x - A.x);
      glass.add(BOX, COL.glassC, T(mx, y, mz, d, 0.08, 0.1, ry));
      accent.add(BOX, accentCol, T(mx, y - 0.012, mz, d * 0.98, 0.012, 0.11, ry));
      glow.add(BOX, new THREE.Color(COL.cool).multiplyScalar(0.8), T(mx, y + 0.03, mz, d * 0.9, 0.015, 0.105, ry));
      n++;
    }
    if (tier === 4) {
      for (const c of lots.filter(c => c.tier <= tier && c.tower && c.h > 3.5 && c.r < 1.7)) {
        const y = 3.2 + c.rnd[2] * 0.6, d = c.r;
        const ry = Math.atan2(-c.z, c.x);
        glass.add(BOX, COL.glassC, T(c.x / 2, y, c.z / 2, d, 0.08, 0.1, ry));
        accent.add(BOX, accentCol, T(c.x / 2, y - 0.012, c.z / 2, d, 0.012, 0.11, ry));
      }
    }
  }

  // ---------- facade billboards on lower buildings and towers ----------
  const boardWalls = walls.filter(w => !w.glassy);
  const nWallBoards = [0, 1, 3, 4, 5, 6][tier];
  let placed = 0;
  for (const w of boardWalls) {
    if (placed >= nWallBoards) break;
    if (w.y1 - w.y0 < 0.4) continue;
    w.used = true;
    const off = 0.014, nx = Math.sin(w.ry), nz = Math.cos(w.ry);
    boards.push({ geo: PLANE, m: T(w.x + nx * off, w.y1 - 0.13, w.z + nz * off, w.w * 0.8, 0.2, 1, w.ry), panel: (placed * 5 + 1) % PANELS });
    placed++;
  }
  if (tier >= 3) {
    // big screens on straight glass towers' flat faces
    let k = 0;
    for (const c of lots) {
      if (c.tier > tier || !c.tower || c.tower.twist || c.tower.taper || c.kind !== 'glass' || k >= tier - 1) continue;
      const sx = c.tower.sx, y = c.h * 0.55;
      boards.push({ geo: PLANE, m: T(c.x + sx + 0.012, y, c.z, sx * 1.1, 0.42, 1, Math.PI / 2), panel: (k * 3 + 4) % PANELS });
      k++;
    }
  }

  // ---------- grid street lights ----------
  for (let k = -3; k <= 3; k++) {
    for (const [x, z] of [[k * 0.8, 1.2], [-1.2, k * 0.8]]) {
      if (Math.hypot(x, z) > 3.2) continue;
      glow.add(BOX, new THREE.Color(COL.warm).multiplyScalar(1.0), T(x + 0.075, 0.1, z + 0.075, 0.018, 0.018, 0.018));
      solid.add(BOX, COL.dark, T(x + 0.075, 0, z + 0.075, 0.008, 0.1, 0.008));
    }
  }

  // ---------- Commons additions on roofs and walls ----------
  const solarRoof = (r) => {
    const nx = Math.max(1, Math.floor((r.hx * 2) / 0.12)), nz = Math.max(1, Math.floor((r.hz * 2) / 0.1));
    const ca = Math.cos(r.ry || 0), sa = Math.sin(r.ry || 0);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const lx = -r.hx + 0.06 + i * 0.12, lz = -r.hz + 0.05 + j * 0.1;
      glass.add(BOX, COL.solar, T(r.x + lx * ca + lz * sa, r.y + 0.01, r.z - lx * sa + lz * ca, 0.1, 0.01, 0.07, r.ry || 0, -0.4));
    }
  };
  const greenRoof = (r, trees = 2) => {
    solid.add(BOX, COL.grass, T(r.x, r.y, r.z, r.hx * 2, 0.025, r.hz * 2, r.ry || 0));
    for (let k = 0; k < trees; k++) {
      const lx = (rngCom() - 0.5) * r.hx * 1.4, lz = (rngCom() - 0.5) * r.hz * 1.4;
      if (k === 0 && r.hx > 0.15) tree(r.x + lx, r.z + lz, 0.6, 0, r.y + 0.02); else bush(r.x + lx, r.y + 0.02, r.z + lz, 0.9);
    }
  };
  if (commons >= 1) {
    const flat = roofs.filter(r => !r.tower);
    const order = flat.map((r, i) => ({ r, k: mulberry32(1000 + i)() })).sort((a, b) => a.k - b.k).map(o => o.r);
    const nGarden = commons >= 3 ? order.length : commons === 2 ? 6 : 3;
    const nSolar = commons >= 3 ? order.length : commons === 2 ? 5 : 2;
    order.forEach((r, i) => {
      if (commons >= 3) { if (i % 2 === 0) greenRoof(r, 3); else { solarRoof({ ...r, hx: r.hx * 0.55, x: r.x - r.hx * 0.4 }); greenRoof({ ...r, hx: r.hx * 0.4, x: r.x + r.hx * 0.55 }, 1); } }
      else if (i < nGarden) greenRoof(r, 2);
      else if (i < nGarden + nSolar) solarRoof(r);
    });
    // murals
    const nMural = commons === 1 ? 2 : commons === 2 ? 4 : 7;
    let m = 0;
    for (const w of walls) {
      if (m >= nMural) break;
      if (w.used || w.y1 - w.y0 < 0.3) continue;
      w.used = true; m++;
      const nx = Math.sin(w.ry), nz = Math.cos(w.ry), tx = Math.cos(w.ry), tz = -Math.sin(w.ry);
      const hgt = Math.min(0.5, w.y1 - w.y0), wd = w.w;
      const at = (u, v, off) => [w.x + nx * off + tx * u, w.y0 + v, w.z + nz * off + tz * u];
      const base = MURAL[(m * 3) % 8];
      let p = at(0, hgt / 2, 0.012); solid.add(PLANE, base, T(p[0], p[1], p[2], wd, hgt, 1, w.ry));
      p = at(-wd * 0.18, hgt * 0.55, 0.016); solid.add(DISC8, MURAL[(m * 3 + 1) % 8], T(p[0], p[1], p[2], hgt * 0.32, hgt * 0.32, 1, w.ry));
      p = at(wd * 0.2, hgt * 0.45, 0.016); solid.add(new THREE.CircleGeometry(1, 3), MURAL[(m * 3 + 2) % 8], T(p[0], p[1], p[2], hgt * 0.3, hgt * 0.3, 1, w.ry, 0, Math.PI / 2));
      p = at(0, hgt * 0.12, 0.018); solid.add(PLANE, MURAL[(m * 3 + 4) % 8], T(p[0], p[1], p[2], wd * 0.9, hgt * 0.1, 1, w.ry));
    }
  }
  // Tower terraces (commons 3): green planter rings with bushes climbing the glass towers.
  const turbineSpots = []; // { x, y, z, s }
  if (commons >= 3) {
    for (const tw of towers) {
      if (tw.arcology) continue;
      const step = tw.hero ? 1.1 : 1.3;
      for (let y = 0.9; y < tw.h - 0.4; y += step) {
        const f = y / tw.h, s = 1 - tw.taper * f, a = tw.ry + tw.twist * f;
        solid.add(prismGeo(tw.profile, 0.07), COL.grass, T(tw.x, y, tw.z, tw.sx * s * 1.16, 1, tw.sz * s * 1.16, a));
        solid.add(bandGeo(tw.profile, 0.05), COL.leaf3, T(tw.x, y - 0.05, tw.z, tw.sx * s * 1.1, 1, tw.sz * s * 1.1, a)); // hanging greenery
        const pr = tw.profile, nb = Math.min(pr.length, 4);
        for (let k = 0; k < nb; k++) {
          const [px, pz] = pr[Math.floor(k * pr.length / nb)], ca = Math.cos(a), sa = Math.sin(a);
          const lx = px * tw.sx * s * 1.05, lz = pz * tw.sz * s * 1.05;
          bush(tw.x + lx * ca + lz * sa, y + 0.07, tw.z - lx * sa + lz * ca, 1.15);
        }
      }
    }
    // turbines on the tallest non-hero rooftops
    const tops = towers.filter(t => !t.hero).sort((a, b) => b.h - a.h).slice(0, Math.min(6, 1 + tier));
    for (const t of tops) turbineSpots.push({ x: t.x, y: t.roofY, z: t.z, mast: 0.3, s: 0.26 });
    for (const r of roofs.filter(r => !r.tower && !r.ledge && !r.low).slice(0, 3)) turbineSpots.push({ x: r.x + r.hx * 0.5, y: r.y + 0.02, z: r.z - r.hz * 0.5, mast: 0.22, s: 0.13 });
    // small turbines along the back of the outer ring land
    for (const a of [3.6, 4.05, 4.55, 5.0, 5.45]) turbineSpots.push({ x: Math.cos(a) * 3.98, y: 0.02, z: Math.sin(a) * 3.98, mast: 0.75, s: 0.18 });
    turbineSpots.push({ x: 2.3, y: 0.02, z: 2.3, mast: 0.6, s: 0.15 });
    // solar canopies over the front ring land
    for (const a of [0.0, 0.5, 1.0, 1.45]) {
      const x = Math.cos(a + 0.22) * 4.03, z = Math.sin(a + 0.22) * 4.03;
      solid.add(BOX, COL.steel, T(x, 0.02, z, 0.015, 0.12, 0.015));
      glass.add(BOX, COL.solar, T(x, 0.14, z, 0.26, 0.012, 0.14, -a - 0.22 + Math.PI / 2, 0.3));
    }
    for (const t of turbineSpots) {
      solid.add(CYL, '#e8ecf2', T(t.x, t.y, t.z, 0.012 + t.s * 0.04, t.mast, 0.012 + t.s * 0.04));
      solid.add(BOXC, '#e8ecf2', T(t.x, t.y + t.mast, t.z, 0.05 * t.s / 0.2, 0.04 * t.s / 0.2, 0.09 * t.s / 0.2, Math.PI / 4));
    }
  } else if (commons === 2) {
    // a first pair of small community turbines out back
    for (const a of [4.3, 5.0]) turbineSpots.push({ x: Math.cos(a) * 3.98, y: 0.02, z: Math.sin(a) * 3.98, mast: 0.6, s: 0.15 });
    for (const t of turbineSpots) {
      solid.add(CYL, '#e8ecf2', T(t.x, t.y, t.z, 0.018, t.mast, 0.018));
      solid.add(BOXC, '#e8ecf2', T(t.x, t.y + t.mast, t.z, 0.04, 0.03, 0.07, Math.PI / 4));
    }
  }

  // ---------- materials + static meshes ----------
  const matSolid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.05, flatShading: true });
  const matGlass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.55, flatShading: true, emissive: new THREE.Color('#0d2c66'), emissiveIntensity: 0.55 });
  const matGlow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: true });
  matGlow.color.setScalar(2.2);
  const matAccent = new THREE.MeshBasicMaterial({ vertexColors: true });
  matAccent.color.setScalar(2.6);
  const matBeacon = new THREE.MeshBasicMaterial({ vertexColors: true });
  const add = (m) => { if (m) group.add(m); return m; };
  add(solid.mesh(matSolid, { cast: true, receive: true }));
  add(glass.mesh(matGlass, { cast: true, receive: true }));
  add(glow.mesh(matGlow));
  add(accent.mesh(matAccent));
  add(beacon.mesh(matBeacon));

  // Billboards: one mesh, atlas texture in the browser, flat emissive colours in Node.
  let boardTex = null;
  if (boards.length) {
    const geos = boards.map((b, i) => {
      const g = b.geo.clone();
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (b.panel + uv.getX(k)) / PANELS);
      g.applyMatrix4(b.m);
      const col = new THREE.Color(['#3d8bff', '#c33dff', '#00e5ff', '#ff4f6d', '#ffd166', '#9fe870', '#ff9f5a', '#7fd3c8'][(b.panel + i) % 8]);
      const c = new Float32Array(g.attributes.position.count * 3);
      for (let k = 0; k < c.length; k += 3) { c[k] = col.r; c[k + 1] = col.g; c[k + 2] = col.b; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return g;
    });
    const g = mergeGeometries(geos, false);
    let mat;
    if (HAS_DOM) {
      // cached per Commons level: setCapital rebuilds on every tier change and material.dispose()
      // does not free maps, so a new CanvasTexture per build would leak GPU memory
      if (!BOARD_TEX.has(commons)) { let tx = null; try { tx = drawAtlas(commons); } catch (e) { tx = null; } BOARD_TEX.set(commons, tx); }
      boardTex = BOARD_TEX.get(commons);
    }
    if (boardTex) { mat = new THREE.MeshBasicMaterial({ map: boardTex }); mat.color.setScalar(1.5); }
    else { mat = new THREE.MeshBasicMaterial({ vertexColors: true }); mat.color.setScalar(1.6); }
    add(new THREE.Mesh(g, mat));
  }

  // ---------- holographic emblem above the hero ----------
  const emblem = new THREE.Group();
  emblem.position.set(0, hero.emblemY, 0);
  emblem.scale.setScalar(hero.emblemScale);
  const embCore = new Bucket(), embRing = new Bucket();
  if (commons < 3) {
    // Invented "apex chevron" mark: three stacked chevrons around a diamond.
    const chev = (w, t, hgt) => {
      const s = new THREE.Shape();
      s.moveTo(-w, 0); s.lineTo(0, hgt); s.lineTo(w, 0); s.lineTo(w - t, 0); s.lineTo(0, hgt - t * hgt / w); s.lineTo(-(w - t), 0); s.closePath();
      return new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false, curveSegments: 1 }).translate(0, 0, -0.04);
    };
    embCore.add(chev(0.62, 0.16, 0.62), '#dbeaff', T(0, 0.05, 0));
    embCore.add(chev(0.46, 0.13, 0.46), COL.accent, T(0, -0.22, 0));
    embCore.add(chev(0.3, 0.1, 0.3), '#6fb0ff', T(0, -0.45, 0));
    embCore.add(OCT, '#ffffff', T(0, 0.36, 0, 0.07, 0.1, 0.07));
    embRing.add(new THREE.TorusGeometry(0.82, 0.03, 4, 6), COL.accent, T(0, -0.05, 0, 1, 1, 1, 0, 0, Math.PI / 6));
    embRing.add(new THREE.TorusGeometry(0.95, 0.018, 3, 32), '#9fc8ff', T(0, -0.05, 0, 1, 1, 1, 0, Math.PI / 2));
  } else {
    // Invented sun-and-leaf mark of the Commons, warm green-gold.
    embCore.add(new THREE.CircleGeometry(0.28, 20), COL.gold, T(0, 0.08, -0.02));
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2;
      embCore.add(new THREE.CircleGeometry(1, 3), '#ffb84d', T(Math.cos(a) * 0.43, 0.08 + Math.sin(a) * 0.43, -0.02, 0.07, 0.12, 1, 0, 0, a - Math.PI / 2));
    }
    const leaf = new THREE.Shape();
    leaf.moveTo(0, -0.42); leaf.quadraticCurveTo(0.34, -0.06, 0, 0.42); leaf.quadraticCurveTo(-0.34, -0.06, 0, -0.42);
    embCore.add(new THREE.ExtrudeGeometry(leaf, { depth: 0.06, bevelEnabled: false, curveSegments: 5 }), COL.sunGreen, T(0.1, -0.12, 0.02, 1, 1, 1, 0, 0, -0.5));
    embCore.add(BOXC, '#e9ffd0', T(0.1, -0.12, 0.09, 0.02, 0.62, 0.01, 0, 0, -0.5));
    embRing.add(new THREE.TorusGeometry(0.85, 0.03, 4, 32), '#ffd166', T(0, 0, 0));
    embRing.add(new THREE.TorusGeometry(0.98, 0.016, 3, 32), COL.sunGreen, T(0, 0, 0, 1, 1, 1, 0, Math.PI / 2));
  }
  const matHolo = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  matHolo.color.setScalar(2.4);
  const embCoreMesh = embCore.mesh(matHolo), embRingMesh = embRing.mesh(matHolo);
  emblem.add(embCoreMesh); emblem.add(embRingMesh);
  // tier 1: mounted as a rooftop sign (no spin)
  group.add(emblem);
  const emblemBaseY = hero.emblemY;

  // Data ring circling the hero (tier 4+)
  let dataRing = null;
  if (tier >= 4) {
    const b = new Bucket();
    const R = tier === 5 ? 1.05 : 0.95, y = tier === 5 ? 3.3 : 3.0;
    for (let k = 0; k < 28; k++) {
      if (k % 7 === 3) continue;
      const a = k / 28 * Math.PI * 2;
      b.add(BOXC, commons >= 3 ? (k % 2 ? COL.gold : COL.sunGreen) : (k % 3 ? COL.accent : '#bfe0ff'), T(Math.cos(a) * R, 0, Math.sin(a) * R, 0.16, 0.025, 0.012, -a + Math.PI / 2));
    }
    dataRing = b.mesh(matHolo);
    dataRing.position.y = y;
    group.add(dataRing);
  }

  // ---------- moving traffic (instanced) ----------
  const paths = [];
  const nRing = [0, 22, 28, 34, 40, 46][tier];
  const laneIn = RING_R - 0.08, laneOut = RING_R + 0.08;
  for (let k = 0; k < nRing; k++) {
    const out = k % 2 === 0;
    paths.push({ ring: true, R: out ? laneOut : laneIn, y: ringY + 0.02, dir: out ? 1 : -1, v: 0.55 + (k % 5) * 0.05, a0: (k / nRing) * Math.PI * 2 + (k % 3) * 0.13, col: out ? '#ffe7c2' : '#ff3b2f', s: 1 });
  }
  const avenues = [[-3.2, 1.2 - 0.035, 3.2, 1.2 - 0.035], [3.2, 1.2 + 0.035, -3.2, 1.2 + 0.035], [-1.2 - 0.035, 3.2, -1.2 - 0.035, -3.2], [-1.2 + 0.035, -3.2, -1.2 + 0.035, 3.2]];
  const nAve = [0, 3, 4, 4, 5, 5][tier];
  avenues.forEach((p, i) => {
    for (let k = 0; k < nAve; k++) paths.push({ ring: false, x0: p[0], z0: p[1], x1: p[2], z1: p[3], y: 0.035, v: 0.4 + (k % 3) * 0.06, s0: k / nAve + i * 0.11, col: i % 2 ? '#ff3b2f' : '#ffe7c2', s: 0.85 });
  });
  // sky rings around the hero (tier 3+), air-taxi lane above the skyline (tier 4+)
  const skyRings = [];
  if (tier >= 3) skyRings.push({ R: tier === 5 ? 1.13 : 1.02, y: tier === 5 ? 2.8 : 2.6, n: 8 });
  if (tier >= 5) skyRings.push({ R: 0.98, y: 5.2, n: 7 });
  for (const sr of skyRings) {
    for (let k = 0; k < sr.n; k++) paths.push({ ring: true, R: sr.R, y: sr.y + 0.03, dir: 1, v: 0.9, a0: k / sr.n * Math.PI * 2, col: commons >= 3 ? '#b9f58a' : '#7fc2ff', s: 1.6 });
  }
  if (tier >= 4) {
    const y = tier === 5 ? 7.55 : 6.5, R = 2.25;
    for (let k = 0; k < (tier === 5 ? 10 : 7); k++) paths.push({ ring: true, R: R + (k % 2) * 0.12, y: y + (k % 3) * 0.12, dir: k % 2 ? -1 : 1, v: 0.7, a0: k * 0.9, col: k % 3 ? '#9fd0ff' : '#ffffff', s: 1.3 });
  }
  if (skyRings.length) {
    const b = new Bucket();
    for (const sr of skyRings) {
      b.add(new THREE.TorusGeometry(sr.R, 0.03, 4, 40), commons >= 3 ? COL.sunGreen : COL.accent, T(0, sr.y, 0, 1, 1, 1, 0, Math.PI / 2));
      for (let k = 0; k < 3; k++) {
        const a = k / 3 * Math.PI * 2 + 0.5;
        b.add(BOXC, COL.accentHot, T(Math.cos(a) * sr.R * 0.7, sr.y, Math.sin(a) * sr.R * 0.7, sr.R * 0.6, 0.02, 0.025, -a));
      }
    }
    const ringMat = new THREE.MeshBasicMaterial({ vertexColors: true }); ringMat.color.setScalar(2.4);
    add(b.mesh(ringMat));
  }

  const carGeo = new THREE.BoxGeometry(0.09, 0.026, 0.04);
  const carMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  carMat.color.setScalar(2.0);
  const cars = new THREE.InstancedMesh(carGeo, carMat, paths.length);
  cars.frustumCulled = false;
  const tmpCol = new THREE.Color();
  paths.forEach((p, i) => {
    cars.setColorAt(i, tmpCol.set(p.col));
    p.sv = new THREE.Vector3(p.s, p.s, p.s);
    if (!p.ring) { p.L = Math.hypot(p.x1 - p.x0, p.z1 - p.z0); p.rot = Math.atan2(-(p.z1 - p.z0), p.x1 - p.x0); }
  });
  if (cars.instanceColor) cars.instanceColor.needsUpdate = true;
  group.add(cars);

  // ---------- searchlights (tier 3+) ----------
  let beams = null; const beamDefs = [];
  if (tier >= 3) {
    const corners = [[-0.98, -0.98], [0.98, -0.98], [-0.98, 0.98], [0.98, 0.98]];
    const n = tier === 3 ? 2 : 4;
    for (let k = 0; k < n; k++) beamDefs.push({ x: corners[k][0], y: 0.13, z: corners[k][1], ph: k * 1.7, sp: 0.35 + k * 0.07, tilt: 0.3, len: 5.2 });
    if (tier >= 4) for (let k = 0; k < 2; k++) beamDefs.push({ x: STAD.x + (k ? 0.3 : -0.3), y: 0.3, z: STAD.z + (k ? 0.3 : -0.3), ph: 3 + k, sp: 0.5, tilt: 0.12, len: 4.4 });
    const bg = new THREE.CylinderGeometry(0.32, 0.025, 1, 10, 3, true).translate(0, 0.5, 0);
    { const p = bg.attributes.position, c = new Float32Array(p.count * 3);
      for (let k = 0; k < p.count; k++) { const f = Math.pow(1 - p.getY(k), 1.5); c[k * 3] = c[k * 3 + 1] = c[k * 3 + 2] = f; }
      bg.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
    const bm = new THREE.MeshBasicMaterial({ color: commons >= 3 ? 0xfff0c0 : 0xa8ccff, vertexColors: true, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    beams = new THREE.InstancedMesh(bg, bm, beamDefs.length);
    beams.frustumCulled = false;
    beamDefs.forEach(d => { d.pos = new THREE.Vector3(d.x, d.y, d.z); d.sc = new THREE.Vector3(1, d.len, 1); });
    group.add(beams);
  }

  // ---------- wind turbine rotors (Commons 2-3) ----------
  let rotors = null;
  if (turbineSpots.length) {
    const rg = new Bucket();
    for (let k = 0; k < 3; k++) rg.add(BOX, '#f4f6fa', T(0, 0, 0, 0.07, 1, 0.02, 0, 0, k * Math.PI * 2 / 3));
    rg.add(OCT, '#dde3ea', T(0, 0, 0.02, 0.08, 0.08, 0.08));
    const rgeo = mergeGeometries(rg.list, false);
    const rmat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1, flatShading: true });
    rotors = new THREE.InstancedMesh(rgeo, rmat, turbineSpots.length);
    rotors.castShadow = true;
    rotors.frustumCulled = false;
    const fwd = 0.05;
    turbineSpots.forEach((t, i) => { t.pos = new THREE.Vector3(t.x + Math.SQRT1_2 * fwd * t.s / 0.2, t.y + t.mast, t.z + Math.SQRT1_2 * fwd * t.s / 0.2); t.sc = new THREE.Vector3(t.s, t.s, t.s); t.ph = i * 0.9; t.sp = 2.2 + (i % 3) * 0.4; });
    group.add(rotors);
  }

  // ---------- animation ----------
  const _m4 = new THREE.Matrix4(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion();
  const AX_Y = new THREE.Vector3(0, 1, 0), AX_Z = new THREE.Vector3(0, 0, 1), AX_X = new THREE.Vector3(1, 0, 0);
  const yawQ = new THREE.Quaternion().setFromAxisAngle(AX_Y, Math.PI / 4);
  let lastPanel = -1;
  const spin = tier >= 2;

  function update(dt, t) {
    // emblem
    if (spin) { emblem.rotation.y = t * 0.6; embRingMesh.rotation.y = -t * 1.1; embRingMesh.rotation.z = Math.sin(t * 0.5) * 0.15; }
    else { emblem.rotation.y = Math.sin(t * 0.4) * 0.35; }
    emblem.position.y = emblemBaseY + Math.sin(t * 1.3) * 0.04 * hero.emblemScale;
    matHolo.opacity = 0.78 + 0.12 * Math.sin(t * 3.1) + (Math.sin(t * 23.0) > 0.97 ? -0.3 : 0);
    if (dataRing) dataRing.rotation.y = -t * 0.45;
    // beacons blink, accent lights breathe
    const blink = (Math.sin(t * 3.2) > 0.6) ? 3.0 : 0.25;
    matBeacon.color.setScalar(blink);
    matAccent.color.setScalar(2.4 + 0.35 * Math.sin(t * 1.7));
    // traffic
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      let x, z, rot;
      if (p.ring) {
        const a = p.a0 + p.dir * (p.v / p.R) * t;
        const ca = Math.cos(a), sa = Math.sin(a);
        x = p.R * ca; z = p.R * sa;
        rot = Math.atan2(-(p.dir * ca), -p.dir * sa); // heading = dir * (-sin, cos)
      } else {
        let s = (p.s0 + (p.v * t) / p.L) % 1; if (s < 0) s += 1;
        x = p.x0 + (p.x1 - p.x0) * s; z = p.z0 + (p.z1 - p.z0) * s; rot = p.rot;
      }
      _m4.makeRotationY(rot); _m4.scale(p.sv); _m4.setPosition(x, p.y, z);
      cars.setMatrixAt(i, _m4);
    }
    cars.instanceMatrix.needsUpdate = true;
    // searchlights sweep
    if (beams) {
      for (let i = 0; i < beamDefs.length; i++) {
        const d = beamDefs[i];
        _qa.setFromAxisAngle(AX_Y, d.ph + t * d.sp);
        _qb.setFromAxisAngle(AX_Z, d.tilt + 0.08 * Math.sin(t * 0.7 + d.ph));
        _qc.multiplyQuaternions(_qa, _qb);
        _m4.compose(d.pos, _qc, d.sc);
        beams.setMatrixAt(i, _m4);
      }
      beams.instanceMatrix.needsUpdate = true;
    }
    // turbines
    if (rotors) {
      for (let i = 0; i < turbineSpots.length; i++) {
        const s = turbineSpots[i];
        _qb.setFromAxisAngle(AX_Z, s.ph + t * s.sp);
        _qc.multiplyQuaternions(yawQ, _qb);
        _m4.compose(s.pos, _qc, s.sc);
        rotors.setMatrixAt(i, _m4);
      }
      rotors.instanceMatrix.needsUpdate = true;
    }
    // billboards change ads every few seconds
    if (boardTex) {
      const panel = Math.floor(t / 4) % PANELS;
      if (panel !== lastPanel) { lastPanel = panel; boardTex.offset.x = panel / PANELS; }
    }
    void dt; void AX_X;
  }
  update(0, 0);
  if (cars.computeBoundingBox) { cars.computeBoundingBox(); cars.computeBoundingSphere(); }
  if (beams && beams.computeBoundingBox) { beams.computeBoundingBox(); beams.computeBoundingSphere(); }
  if (rotors && rotors.computeBoundingBox) { rotors.computeBoundingBox(); rotors.computeBoundingSphere(); }

  return { group, update };
}
