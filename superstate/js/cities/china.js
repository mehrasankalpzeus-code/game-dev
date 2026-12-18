// Jade Mandate capital: "tradcyber" China. Imperial red lacquer, gold and jade.
// Contract: buildCity(tier 1..5, opts) -> { group, update(dt, t) }. See CONTRACTS.md.
// Layout (hero centre at 0,-0.6): walled jade precinct with the pagoda arcology, a canal
// across the south with arched bridges, an old water town south of the canal, modern
// blocks that sprout pagoda storeys as tiers rise, five pagoda megatowers, a hex city wall.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2;
const HX = 0, HZ = -0.6;          // hero tower centre
const WALL_R = 3.95;              // city wall hex circumradius (plinth is 5)

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- palette (sRGB hex -> linear THREE.Color) ----------
const C = (h) => new THREE.Color(h);
const G = (r, g, b) => new THREE.Color(r, g, b);   // linear, may exceed 1 (bloom)
const PAL = {
  red: C('#b3141b'), redDeep: C('#7d0f12'), redShop: C('#a3221c'),
  gold: C('#ffffff'),
  jadeRoof: C('#138a62'), jadeRoof2: C('#0f6e52'), slate: C('#353b42'), slateGreen: C('#2b4a43'),
  yellowTile: C('#e0a526'),
  white: C('#ece5d6'), marble: C('#d8d2c5'), stone: C('#8b857c'), stoneDark: C('#6a655e'),
  paving: C('#4d4946'), plaza: C('#9c9284'), lane: C('#625c56'),
  wood: C('#3a2a22'), pine: C('#2f6b3a'), leaf: C('#4f8a45'), plum: C('#e58fb0'), rock: C('#7e7a74'),
  conc: [C('#8a8580'), C('#a39a8c'), C('#6f6d73'), C('#b5a993'), C('#5d5a5e'), C('#94877a')],
  glass: [C('#1b3a46'), C('#23303d'), C('#2e4a4f'), C('#1f2c3a')],
  pillarRed: C('#9e1218'),
};
const GLOW = {
  warm: G(1.0, 0.68, 0.38), warmDim: G(0.8, 0.55, 0.32),
  jade: G(0.12, 2.4, 1.5), red: G(2.6, 0.22, 0.14), gold: G(2.5, 1.6, 0.35),
  cyan: G(0.3, 1.9, 2.4), lantern: G(2.8, 0.38, 0.16), lanternGold: G(2.6, 1.5, 0.35),
  skyLantern: G(2.6, 1.05, 0.3), pearl: G(2.4, 2.6, 1.9),
};

// ---------- geometry helpers ----------
function prep(g) {
  const n = g.index ? g.toNonIndexed() : g;
  if (n.attributes.uv) n.deleteAttribute('uv');
  if (n.attributes.uv1) n.deleteAttribute('uv1');
  n.computeVertexNormals();
  return n;
}
let PROTO = null;
function protos() {
  if (PROTO) return PROTO;
  PROTO = {
    box: prep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)),
    cyl8: prep(new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0)),
    cyl6: prep(new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0)),
    cone6: prep(new THREE.CylinderGeometry(0, 1, 1, 6, 1, true).translate(0, 0.5, 0)),
    cone4: prep(new THREE.CylinderGeometry(0, 1, 1, 4, 1, true).translate(0, 0.5, 0)),
    oct: prep(new THREE.OctahedronGeometry(1, 0)),
    ico: prep(new THREE.IcosahedronGeometry(1, 0)),
    dode: prep(new THREE.DodecahedronGeometry(1, 0)),
  };
  return PROTO;
}

function paint(g, c) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

function xform(g, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z); _s.set(sx, sy, sz);
  _m.compose(_p, _q, _s); g.applyMatrix4(_m); return g;
}

// Generic placement: proto origin is base-centre for box/cylinders, centre for polyhedra.
function add(L, key, proto, col, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) {
  const g = xform(proto.clone(), x, y, z, sx, sy, sz, ry, rx, rz);
  L[key].push(paint(g, col));
}
// Box with base at y0, full sizes w,h,d.
function box(L, key, col, x, y0, z, w, h, d, ry = 0) {
  add(L, key, protos().box, col, x, y0, z, w, h, d, ry);
}
// Oriented box between two points (centre line), e.g. bridge decks, wall runs.
function beam(L, key, col, ax, ay, az, bx, by, bz, w, h) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz), hl = Math.hypot(dx, dz);
  const ry = -Math.atan2(dz, dx), rz = Math.atan2(dy, hl);
  // proto box base at y=0: shift so the beam centre line passes through the points
  const g = protos().box.clone().translate(0, -0.5, 0);
  _e.set(0, ry, rz, 'YXZ'); _q.setFromEuler(_e);
  _p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2); _s.set(len, h, w);
  _m.compose(_p, _q, _s); g.applyMatrix4(_m);
  L[key].push(paint(g, col));
}

function triGeo(arr) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3));
  g.computeVertexNormals();
  return g;
}

// ---------- flared, upswept eave roof ----------
// n=4: rectangle with half extents ax/az (top tx/tz); n=6/8: regular polygon, ax=az=circumradius.
// Concave profile (y = h*s^1.6) with corners lifted and pushed out (the classic upturned eave).
const UPATS = { 2: [0, 0.5], 4: [0, 0.16, 0.5, 0.84], 6: [0, 0.1, 0.28, 0.5, 0.72, 0.9] };
function roof(L, o) {
  const n = o.n || 4, rot = n === 4 ? Math.PI / 4 : (o.rot || 0);
  const us = UPATS[o.seg || 4], R = o.rings || 2, k = n === 4 ? Math.SQRT2 : 1;
  const h = o.h, lift = o.lift ?? h * 0.4, fascia = o.fascia ?? 0.03;
  const tx = o.tx ?? 0.02, tz = o.tz ?? tx;
  const pts = [];
  for (let c = 0; c < n; c++) {
    const a0 = rot + TAU * c / n, a1 = rot + TAU * (c + 1) / n;
    const x0 = Math.cos(a0), z0 = Math.sin(a0), x1 = Math.cos(a1), z1 = Math.sin(a1);
    for (const u of us) pts.push([x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, Math.pow(Math.abs(2 * u - 1), 2.2)]);
  }
  const P = pts.length;
  const ring = (s, drop) => {
    const ex = (o.ax + (tx - o.ax) * s) * k, ez = (o.az + (tz - o.az) * s) * k;
    return pts.map(([cx, cz, w]) => {
      const f = 1 + 0.13 * w * (1 - s) * (1 - s);
      return [cx * ex * f, h * Math.pow(s, 1.6) + lift * w * Math.pow(1 - s, 2.2) - drop, cz * ez * f];
    });
  };
  const top = [], trim = [];
  const quad = (out, A, B) => {
    for (let i = 0; i < P; i++) {
      const j = (i + 1) % P, a = A[i], b = A[j], c = B[j], d = B[i];
      out.push(...a, ...c, ...b, ...a, ...d, ...c);
    }
  };
  let prev = ring(0, 0);
  const eave = prev;
  for (let r = 1; r <= R; r++) { const cur = ring(r / R, 0); quad(top, prev, cur); prev = cur; }
  if (o.cap !== false) {
    const T = [0, h + (o.capRaise ?? 0.004), 0];
    for (let i = 0; i < P; i++) { const j = (i + 1) % P; top.push(...prev[i], ...T, ...prev[j]); }
  }
  quad(trim, ring(0, fascia), eave);
  const gTop = xform(triGeo(top), o.x, o.y, o.z, 1, 1, 1, o.ry || 0);
  const gTrim = xform(triGeo(trim), o.x, o.y, o.z, 1, 1, 1, o.ry || 0);
  L[o.key || 'glaze'].push(paint(gTop, o.col));
  L.gold.push(paint(gTrim, PAL.gold));
  if (o.ridge) {   // ridge beam with upturned end ornaments
    const ry = o.ry || 0, cs = Math.cos(ry), sn = Math.sin(ry);
    const rl = Math.max(tx, 0.03), ry0 = o.y + h - 0.01;
    const rc = o.ridgeCol || PAL.gold;
    add(L, 'glaze', protos().box, rc, o.x, ry0, o.z, rl * 2 + 0.02, 0.03, 0.035, ry);
    for (const sgn of [-1, 1]) {
      const ex = o.x + cs * sgn * (rl + 0.01), ez = o.z - sn * sgn * (rl + 0.01);
      add(L, 'glaze', protos().box, rc, ex, ry0, ez, 0.025, 0.07, 0.03, ry, 0, -sgn * 0.35);
    }
  }
  if (o.finial) finial(L, o.x, o.y + h, o.z, o.finial);
}

function finial(L, x, y, z, s = 1) {
  const p = protos();
  add(L, 'gold', p.cyl6, PAL.gold, x, y, z, 0.02 * s, 0.16 * s, 0.02 * s);
  add(L, 'gold', p.oct, PAL.gold, x, y + 0.1 * s, z, 0.045 * s, 0.05 * s, 0.045 * s);
  add(L, 'gold', p.oct, PAL.gold, x, y + 0.19 * s, z, 0.028 * s, 0.04 * s, 0.028 * s);
}

// Pagoda-style storey stack used by modern plots that grow.
// ---------- canal ----------
const CZ = (x) => 1.45 + 0.2 * Math.sin(0.9 * x + 0.5);
const CZd = (x) => 0.18 * Math.cos(0.9 * x + 0.5);
const CANAL_W = 0.24, CANAL_X = 3.48;

function insideHex(x, z, R) {   // pointy-top hex (vertices at +-z)
  const ax = Math.abs(x), az = Math.abs(z);
  return ax <= R * 0.8660254 && az + ax * 0.5773503 <= R;
}

// ---------- glyph texture for holo signs (browser only) ----------
let SIGN_TEX;   // undefined = not made yet, null = no DOM / failed
function glyphTexture(seed) {
  if (typeof document === 'undefined') return null;
  try {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
    const ctx = cv.getContext('2d'); if (!ctx) return null;
    const r = mulberry32(seed);
    const themes = [['#2a0507', '#ff4a3a', '#ffcf5a'], ['#03241b', '#2dffc0', '#eafff6'],
      ['#2a1a02', '#ffcc33', '#fff3c0'], ['#061a26', '#46e0ff', '#c8f6ff']];
    for (let c = 0; c < 4; c++) {
      const [bg, fg, hi] = themes[c], x0 = c * 64;
      ctx.fillStyle = bg; ctx.fillRect(x0, 0, 64, 256);
      ctx.strokeStyle = fg; ctx.lineWidth = 3; ctx.strokeRect(x0 + 3, 3, 58, 250);
      ctx.lineCap = 'square';
      for (let gI = 0; gI < 5; gI++) {
        const gx = x0 + 14, gy = 12 + gI * 48, S = 36;
        ctx.strokeStyle = gI === 0 ? hi : fg; ctx.lineWidth = 4;
        const strokes = 3 + Math.floor(r() * 4);
        ctx.beginPath();
        for (let s = 0; s < strokes; s++) {
          const kind = r();
          if (kind < 0.35) { const y = gy + Math.round(r() * 4) * S / 4; const a = r() * 0.4, b = 0.6 + r() * 0.4; ctx.moveTo(gx + a * S, y); ctx.lineTo(gx + b * S, y); }
          else if (kind < 0.65) { const x = gx + Math.round(r() * 4) * S / 4; const a = r() * 0.4, b = 0.6 + r() * 0.4; ctx.moveTo(x, gy + a * S); ctx.lineTo(x, gy + b * S); }
          else if (kind < 0.8) { const x = gx + r() * S * 0.5, y = gy + r() * S * 0.5; ctx.moveTo(x, y); ctx.lineTo(x + S * 0.45, y + S * 0.45 * (r() < 0.5 ? 1 : -0.6)); }
          else if (kind < 0.92) { const x = gx + r() * S * 0.4, y = gy + r() * S * 0.4, w = S * (0.3 + r() * 0.3); ctx.rect(x, y, w, w * 0.8); }
          else { const x = gx + r() * S, y = gy + r() * S; ctx.moveTo(x, y); ctx.lineTo(x + 3, y + 3); }
        }
        ctx.stroke();
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping; tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 2;
    return tex;
  } catch (e) { return null; }
}

// =====================================================================
export function buildCity(tier, opts = {}) {
  tier = Math.max(1, Math.min(5, Math.round(tier || 1)));
  const rng = mulberry32((opts.seed ?? 0x1ade5eed) >>> 0);
  const p = protos();
  const L = { matte: [], glaze: [], gold: [], glass: [], glow: [], water: [] };
  const lan = [];      // lanterns: x, y, z, kind (0 red, 1 gold)
  const signs = [];    // [x, y, z, w, h, facing ('z'|'x'), column]
  const ringDefs = []; // holo rings: { x, y, z, r, tilt, speed, phase }
  const lantern = (x, y, z, kind = 0) => lan.push(x, y, z, kind);
  const jadeOn = tier >= 3;

  // ---------------- ground ----------------
  add(L, 'matte', p.cyl6, PAL.paving, 0, 0, 0, 4.28, 0.035, 4.28);
  // precinct floor and front plaza
  box(L, 'matte', PAL.plaza, HX, 0.035, HZ, 2.5, 0.01, 2.5);
  box(L, 'matte', PAL.plaza, 0, 0.035, 1.0, 1.7, 0.01, 0.75);
  // old town lane along the south bank
  {
    const pts = [];
    for (let i = 0; i <= 22; i++) { const x = -3.2 + 6.4 * i / 22; pts.push([x, CZ(x) + CANAL_W + 0.2]); }
    for (let i = 0; i < pts.length - 1; i++) beam(L, 'matte', PAL.lane, pts[i][0], 0.04, pts[i][1], pts[i + 1][0], 0.04, pts[i + 1][1], 0.22, 0.01);
  }

  // ---------------- canal ----------------
  {
    const seg = 26, water = [];
    for (let i = 0; i < seg; i++) {
      const x0 = -CANAL_X + 2 * CANAL_X * i / seg, x1 = -CANAL_X + 2 * CANAL_X * (i + 1) / seg;
      const z0 = CZ(x0), z1 = CZ(x1), y = 0.047;
      water.push(x0, y, z0 - CANAL_W, x0, y, z0 + CANAL_W, x1, y, z1 + CANAL_W,
        x0, y, z0 - CANAL_W, x1, y, z1 + CANAL_W, x1, y, z1 - CANAL_W);
      for (const sgn of [-1, 1]) {
        beam(L, 'matte', PAL.stone, x0, 0.06, z0 + sgn * (CANAL_W + 0.03), x1, 0.06, z1 + sgn * (CANAL_W + 0.03), 0.06, 0.05);
      }
    }
    // fix winding (want +y normal)
    const g = triGeo(water);
    if (g.attributes.normal.getY(0) < 0) { const a = g.attributes.position.array; for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; } g.computeVertexNormals(); }
    L.water.push(paint(g, C('#ffffff')));
    // lantern posts and willows along the banks
    for (let x = -3.0; x <= 3.01; x += 0.5) {
      if (Math.abs(x) < 0.55 || Math.abs(x + 1.6) < 0.3 || Math.abs(x - 2.1) < 0.3) continue;
      const zN = CZ(x) - CANAL_W - 0.09, zS = CZ(x) + CANAL_W + 0.09;
      box(L, 'matte', PAL.wood, x, 0.04, zS, 0.025, 0.24, 0.025);
      lantern(x, 0.27, zS, 0);
      if ((Math.round(x * 2) & 1) === 0) {
        if (x > -2.9 && x < -1.75) continue;  // garden wall
        add(L, 'matte', p.cyl6, PAL.wood, x + 0.12, 0.04, zN, 0.022, 0.16, 0.022);
        add(L, 'matte', p.ico, PAL.leaf, x + 0.12, 0.27, zN, 0.12, 0.15, 0.12);
      }
    }
  }

  // ---------------- bridges ----------------
  const archBridge = (bx, rise, width, col, railCol) => {
    const zc = CZ(bx), z0 = zc - 0.44, z1 = zc + 0.44, K = 8;
    const yAt = (s) => 0.07 + rise * Math.sin(Math.PI * s);
    for (let k = 0; k < K; k++) {
      const s0 = k / K, s1 = (k + 1) / K;
      const za = z0 + (z1 - z0) * s0, zb = z0 + (z1 - z0) * s1;
      beam(L, 'matte', col, bx, yAt(s0), za, bx, yAt(s1), zb, width, 0.05);
      for (const sgn of [-1, 1]) beam(L, 'glaze', railCol, bx + sgn * (width / 2 - 0.01), yAt(s0) + 0.06, za, bx + sgn * (width / 2 - 0.01), yAt(s1) + 0.06, zb, 0.018, 0.05);
    }
    for (const sgn of [-1, 1]) for (const zz of [z0, z1]) {
      box(L, 'gold', PAL.gold, bx + sgn * (width / 2 - 0.01), 0.04, zz, 0.035, 0.16, 0.035);
    }
    return { z0, z1 };
  };
  archBridge(0, 0.28, 0.34, PAL.marble, PAL.red);   // moon bridge on the palace axis
  archBridge(-1.6, 0.17, 0.26, PAL.stone, PAL.red);
  archBridge(2.1, 0.17, 0.26, PAL.stone, PAL.red);
  lantern(-0.17, 0.27, CZ(0) - 0.44); lantern(0.17, 0.27, CZ(0) - 0.44);
  lantern(-0.17, 0.27, CZ(0) + 0.44); lantern(0.17, 0.27, CZ(0) + 0.44);

  // ---------------- city wall (hex ring) ----------------
  {
    const V = [];
    for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; V.push([Math.cos(a) * WALL_R, Math.sin(a) * WALL_R]); }
    const run = (ax, az, bx, bz) => {
      beam(L, 'matte', PAL.stoneDark, ax, 0.135, az, bx, 0.135, bz, 0.13, 0.2);
      beam(L, 'glaze', PAL.slate, ax, 0.245, az, bx, 0.245, bz, 0.17, 0.03);
      const len = Math.hypot(bx - ax, bz - az), n = Math.floor(len / 0.3);
      const nx = -(bz - az) / len, nz = (bx - ax) / len;   // outward-ish normal (sign checked below)
      for (let i = 1; i < n; i++) {
        const t = i / n, mx = ax + (bx - ax) * t, mz = az + (bz - az) * t;
        const sgn = (mx * nx + mz * nz) > 0 ? 1 : -1;
        box(L, 'matte', PAL.stoneDark, mx + nx * sgn * 0.055, 0.26, mz + nz * sgn * 0.055, 0.1, 0.07, 0.1, -Math.atan2(bz - az, bx - ax));
      }
    };
    for (let k = 0; k < 6; k++) {
      const [ax, az] = V[k], [bx, bz] = V[(k + 1) % 6];
      if (Math.abs(ax - bx) < 1e-3) {           // vertical side edge: the canal crosses it
        const cz = CZ(ax), lo = Math.min(az, bz), hi = Math.max(az, bz);
        run(ax, lo, ax, cz - 0.32); run(ax, cz + 0.32, ax, hi);
        // water gate lintel with a little roof
        box(L, 'matte', PAL.stoneDark, ax, 0.2, cz, 0.16, 0.08, 0.66);
        roof(L, { x: ax, y: 0.28, z: cz, ax: 0.1, az: 0.36, tx: 0.02, tz: 0.3, h: 0.08, lift: 0.04, seg: 2, col: PAL.slate, ry: 0 });
      } else run(ax, az, bx, bz);
    }
    // gate towers on the vertices: S and N at tier 2, all six from tier 3
    const order = [1, 4, 0, 2, 3, 5];   // indices into V: 1 = (0,+R) south, 4 = north
    const nGates = tier >= 3 ? 6 : tier >= 2 ? 2 : 0;
    for (let i = 0; i < nGates; i++) {
      const [vx, vz] = V[order[i]];
      const ry = Math.atan2(vx, vz);
      box(L, 'matte', PAL.stoneDark, vx, 0.035, vz, 0.36, 0.34, 0.36, ry);
      box(L, 'glaze', PAL.red, vx, 0.375, vz, 0.26, 0.2, 0.26, ry);
      box(L, 'glow', GLOW.warm, vx, 0.44, vz, 0.27, 0.04, 0.27, ry);
      roof(L, { x: vx, y: 0.575, z: vz, ry, ax: 0.2, az: 0.2, tx: 0.1, tz: 0.02, h: 0.17, lift: 0.08, seg: 4, col: PAL.slateGreen, ridge: true });
      lantern(vx + 0.16, 0.5, vz + 0.16 * (vz > 0 ? 1 : -1));
    }
  }

  // ---------------- hero precinct (walls, moon gate) ----------------
  {
    const half = 1.25, wh = 0.34, wt = 0.08;
    const zs = HZ + half, zn = HZ - half;
    // south wall with a moon gate (extruded shape with a round hole)
    const sh = new THREE.Shape();
    sh.moveTo(-half, 0); sh.lineTo(half, 0); sh.lineTo(half, wh); sh.lineTo(-half, wh); sh.lineTo(-half, 0);
    const hole = new THREE.Path(); hole.absarc(0, 0.165, 0.14, 0, TAU, true); sh.holes.push(hole);
    const eg = prep(new THREE.ExtrudeGeometry(sh, { depth: wt, bevelEnabled: false, curveSegments: 14 }));
    L.glaze.push(paint(xform(eg, HX, 0.035, zs - wt / 2, 1, 1, 1), PAL.redDeep));
    const tor = prep(new THREE.TorusGeometry(0.145, 0.014, 3, 18));
    L.gold.push(paint(xform(tor, HX, 0.2, zs + wt / 2 + 0.005, 1, 1, 1), PAL.gold));
    box(L, 'glaze', PAL.redDeep, HX, 0.035, zn, half * 2, wh, wt);
    box(L, 'glaze', PAL.redDeep, HX - half, 0.035, HZ, wt, wh, half * 2);
    box(L, 'glaze', PAL.redDeep, HX + half, 0.035, HZ, wt, wh, half * 2);
    // golden glazed copings
    const cop = { y: 0.035 + wh, h: 0.06, lift: 0.03, seg: 2, rings: 1, col: PAL.yellowTile, fascia: 0.02 };
    roof(L, { ...cop, x: HX, z: zs, ax: half + 0.04, az: 0.08, tx: half, tz: 0.01 });
    roof(L, { ...cop, x: HX, z: zn, ax: half + 0.04, az: 0.08, tx: half, tz: 0.01 });
    roof(L, { ...cop, x: HX - half, z: HZ, ax: 0.08, az: half + 0.04, tx: 0.01, tz: half });
    roof(L, { ...cop, x: HX + half, z: HZ, ax: 0.08, az: half + 0.04, tx: 0.01, tz: half });
    // corner pavilions from tier 2
    if (tier >= 2) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = HX + sx * half, z = HZ + sz * half, y = 0.035 + wh;
      box(L, 'matte', PAL.marble, x, y, z, 0.2, 0.05, 0.2);
      box(L, 'glaze', PAL.red, x, y + 0.05, z, 0.14, 0.16, 0.14);
      roof(L, { x, y: y + 0.21, z, ax: 0.15, az: 0.15, h: 0.16, lift: 0.07, seg: 4, col: PAL.yellowTile, finial: 0.7 });
      lantern(x + sx * 0.14, y + 0.17, z + sz * 0.14, 1);
    }
    // ceremonial columns (huabiao) on the front plaza
    for (const sx of [-1, 1]) {
      add(L, 'matte', p.cyl6, PAL.marble, sx * 0.45, 0.04, 0.95, 0.04, 0.62, 0.04);
      add(L, 'gold', p.cyl6, PAL.gold, sx * 0.45, 0.62, 0.95, 0.06, 0.04, 0.06);
      lantern(sx * 0.45, 0.72, 0.95, 1);
    }
  }

  // ---------------- hero: jade pagoda (grows into an arcology) ----------------
  const LEVELS = [2, 4, 6, 8, 10][tier - 1];
  const heroR = (i) => 1.0 - 0.58 * i / 9;
  const heroY = (i) => (i === 0 ? 0.285 : 1.085 + (i - 1) * 0.62);
  let heroTop = 0;
  {
    box(L, 'matte', PAL.marble, HX, 0.045, HZ, 2.2, 0.12, 2.2);
    box(L, 'matte', PAL.marble, HX, 0.165, HZ, 1.86, 0.12, 1.86);
    box(L, 'gold', PAL.gold, HX, 0.155, HZ, 2.22, 0.012, 2.22);
    for (let i = 0; i < LEVELS; i++) {
      const r = heroR(i), rb = r * 0.74, y = heroY(i);
      const bh = i === 0 ? 0.56 : 0.41, last = i === LEVELS - 1;
      const rh = last ? 0.42 : 0.21;
      const rbNext = heroR(i + 1) * 0.74;
      const glass = i >= 2 && (i & 1) === 0;
      if (i === 0) {
        add(L, 'glaze', p.cyl8, PAL.redDeep, HX, y, HZ, rb * 0.82, bh, rb * 0.82, Math.PI / 8);
        for (let c = 0; c < 8; c++) {   // veranda columns
          const a = c * TAU / 8 + Math.PI / 8;
          add(L, 'glaze', p.cyl6, PAL.red, HX + Math.cos(a) * rb * 1.08, y, HZ + Math.sin(a) * rb * 1.08, 0.035, bh, 0.035);
        }
      } else {
        add(L, glass ? 'glass' : 'glaze', p.cyl8, glass ? PAL.glass[0] : PAL.red, HX, y, HZ, rb, bh, rb, Math.PI / 8);
      }
      const bandCol = jadeOn ? (glass ? GLOW.jade : GLOW.gold) : GLOW.warm;
      add(L, 'glow', p.cyl8, bandCol, HX, y + bh * 0.42, HZ, rb * (i === 0 ? 0.84 : 1.02), 0.07, rb * (i === 0 ? 0.84 : 1.02), Math.PI / 8);
      add(L, 'gold', p.cyl8, PAL.gold, HX, y + bh - 0.035, HZ, rb * 1.05, 0.035, rb * 1.05, Math.PI / 8);
      if (tier >= 4 && i > 0) {   // jade light ribs on the octagon corners
        for (let c = 0; c < 8; c += 2) {
          const a = c * TAU / 8;
          add(L, 'glow', p.box, GLOW.jade, HX + Math.cos(a) * rb * 0.99, y + 0.02, HZ + Math.sin(a) * rb * 0.99, 0.03, bh - 0.06, 0.03, -a);
        }
      }
      const ex = i === 0 ? r * 1.18 : r * 1.04 + 0.03;
      roof(L, {
        n: 8, rot: 0, x: HX, y: y + bh, z: HZ, ax: ex, az: ex,
        tx: last ? 0.03 : rbNext * 1.0, h: rh, lift: last ? 0.16 : 0.13, seg: 2, rings: last ? 3 : 2,
        col: i % 2 ? PAL.jadeRoof : PAL.jadeRoof2, cap: last, fascia: 0.04,
      });
      for (let c = (i & 1); c < 8; c += 2) {   // lanterns under upswept corners
        const a = c * TAU / 8, rr = ex * 1.1;
        lantern(HX + Math.cos(a) * rr, y + bh + 0.04, HZ + Math.sin(a) * rr, (i % 3 === 2) ? 1 : 0);
      }
      heroTop = y + bh + rh;
    }
    if (tier < 5) {
      finial(L, HX, heroTop, HZ, 1.3 + tier * 0.15);
      heroTop += 0.3;
    } else {
      // crown spire: stacked golden discs and the dragon's pearl
      let y = heroTop;
      const discs = [0.2, 0.16, 0.13, 0.1, 0.08, 0.06];
      for (let d = 0; d < discs.length; d++) {
        add(L, 'gold', p.cyl8, PAL.gold, HX, y, HZ, discs[d], 0.05, discs[d], Math.PI / 8);
        add(L, 'glow', p.cyl8, GLOW.jade, HX, y + 0.05, HZ, discs[d] * 0.7, 0.07, discs[d] * 0.7, Math.PI / 8);
        y += 0.12;
      }
      add(L, 'gold', p.cyl6, PAL.gold, HX, y, HZ, 0.025, 0.55, 0.025);
      heroTop = y + 0.55 + 0.18;
      // four light obelisks on the podium corners
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = HX + sx * 1.0, z = HZ + sz * 1.0;
        add(L, 'gold', p.cone4, PAL.gold, x, 0.285, z, 0.07, 1.25, 0.07, Math.PI / 4);
        add(L, 'glow', p.oct, GLOW.jade, x, 1.6, z, 0.05, 0.1, 0.05);
      }
    }
    // holo ring plan
    const ringLv = [[], [2], [2, 4], [2, 4, 6], [2, 5, 8]][tier - 1];
    ringLv.forEach((li, k) => ringDefs.push({ x: HX, y: heroY(li) + 0.2, z: HZ, r: heroR(li) * 1.04 + 0.4, tilt: 0.22 + 0.08 * k, speed: (k & 1 ? -1 : 1) * (0.5 + 0.2 * k), phase: k * 1.7 }));
  }

  // ---------------- garden courtyard with moon gate (west) ----------------
  {
    const gx = -2.35, gz = 0.42, hx = 0.55, hz = 0.4, wh = 0.24, wt = 0.06;
    const sh = new THREE.Shape();
    sh.moveTo(-hx, 0); sh.lineTo(hx, 0); sh.lineTo(hx, wh); sh.lineTo(-hx, wh); sh.lineTo(-hx, 0);
    const hole = new THREE.Path(); hole.absarc(0.12, 0.12, 0.1, 0, TAU, true); sh.holes.push(hole);
    const eg = prep(new THREE.ExtrudeGeometry(sh, { depth: wt, bevelEnabled: false, curveSegments: 12 }));
    L.matte.push(paint(xform(eg, gx, 0.035, gz + hz - wt / 2, 1, 1, 1), PAL.white));
    box(L, 'matte', PAL.white, gx, 0.035, gz - hz, hx * 2, wh, wt);
    box(L, 'matte', PAL.white, gx - hx, 0.035, gz, wt, wh, hz * 2);
    box(L, 'matte', PAL.white, gx + hx, 0.035, gz, wt, wh, hz * 2);
    const cop = { y: 0.035 + wh, h: 0.05, lift: 0.025, seg: 2, rings: 1, col: PAL.slate, fascia: 0.015 };
    roof(L, { ...cop, x: gx, z: gz + hz, ax: hx + 0.03, az: 0.06, tx: hx, tz: 0.01 });
    roof(L, { ...cop, x: gx, z: gz - hz, ax: hx + 0.03, az: 0.06, tx: hx, tz: 0.01 });
    roof(L, { ...cop, x: gx - hx, z: gz, ax: 0.06, az: hz + 0.03, tx: 0.01, tz: hz });
    roof(L, { ...cop, x: gx + hx, z: gz, ax: 0.06, az: hz + 0.03, tx: 0.01, tz: hz });
    box(L, 'water', C('#ffffff'), gx + 0.15, 0.036, gz - 0.08, 0.4, 0.014, 0.3);
    // hexagonal pavilion on red posts
    const px = gx - 0.25, pz = gz - 0.1;
    box(L, 'matte', PAL.marble, px, 0.035, pz, 0.32, 0.04, 0.32);
    for (let c = 0; c < 6; c++) { const a = c * TAU / 6; add(L, 'glaze', p.cyl6, PAL.red, px + Math.cos(a) * 0.12, 0.075, pz + Math.sin(a) * 0.12, 0.016, 0.2, 0.016); }
    roof(L, { n: 6, x: px, y: 0.275, z: pz, ax: 0.2, az: 0.2, h: 0.17, lift: 0.07, seg: 2, rings: 2, col: PAL.jadeRoof, finial: 0.6 });
    lantern(px + 0.2, 0.25, pz, 0);
    for (const [tx, tz, c] of [[gx + 0.38, gz + 0.22, PAL.plum], [gx + 0.05, gz + 0.25, PAL.plum], [gx + 0.4, gz - 0.25, PAL.pine]]) {
      add(L, 'matte', p.cyl6, PAL.wood, tx, 0.04, tz, 0.02, 0.14, 0.02);
      add(L, 'matte', p.ico, c, tx, 0.24, tz, 0.11, 0.1, 0.11);
    }
    add(L, 'matte', p.dode, PAL.rock, gx - 0.05, 0.08, gz + 0.12, 0.07, 0.09, 0.06);
  }

  // ---------------- megatowers: pagoda-skyscraper hybrids ----------------
  const MEGA = [
    { x: 2.3, z: -0.85, H: 3.3, t: 2, glass: 0 },
    { x: -2.35, z: -1.45, H: 4.6, t: 3, glass: 1 },
    { x: 1.35, z: -2.8, H: 4.2, t: 3, glass: 2 },
    { x: -1.15, z: -2.95, H: 5.8, t: 4, glass: 3 },
    { x: 2.8, z: 0.3, H: 3.7, t: 4, glass: 0 },
  ];
  for (const M of MEGA) {
    const { x, z, H } = M;
    // podium mall exists from tier 1; the tower rises out of it at tier M.t
    box(L, 'matte', PAL.stone, x, 0.035, z, 0.84, 0.1, 0.84);
    box(L, 'glaze', PAL.red, x, 0.135, z, 0.7, 0.22, 0.7);
    box(L, 'glow', GLOW.warm, x, 0.2, z, 0.712, 0.05, 0.712);
    if (tier < M.t) {
      roof(L, { x, y: 0.355, z, ax: 0.44, az: 0.44, tx: 0.3, tz: 0.3, h: 0.1, lift: 0.07, seg: 4, col: PAL.jadeRoof2 });
      box(L, 'matte', PAL.conc[2], x, 0.455, z, 0.4, 0.3, 0.34);
      box(L, 'glow', GLOW.warmDim, x, 0.57, z, 0.412, 0.03, 0.352);
      continue;
    }
    roof(L, { x, y: 0.355, z, ax: 0.44, az: 0.44, tx: 0.3, tz: 0.3, h: 0.1, lift: 0.07, seg: 4, col: PAL.jadeRoof2, cap: false });
    const nLv = Math.max(3, Math.round((H - 1.25) / 0.72)), lh = (H - 1.25) / nLv;
    let y = 0.455;
    const bw = (i) => 0.3 * (1 - 0.055 * i);
    for (let i = 0; i < nLv; i++) {
      const b = bw(i), bh = lh - 0.11;
      box(L, 'glass', PAL.glass[(M.glass + i) % 4], x, y, z, b * 2, bh, b * 2);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(L, 'glaze', PAL.pillarRed, x + sx * (b - 0.012), y, z + sz * (b - 0.012), 0.05, bh, 0.05);
      const band = jadeOn ? (i % 2 ? GLOW.jade : GLOW.gold) : GLOW.warm;
      box(L, 'glow', band, x, y + bh * 0.33, z, b * 2 + 0.012, 0.035, b * 2 + 0.012);
      box(L, 'glow', jadeOn ? GLOW.warm : GLOW.warmDim, x, y + bh * 0.68, z, b * 2 + 0.012, 0.03, b * 2 + 0.012);
      box(L, 'gold', PAL.gold, x, y + bh - 0.025, z, b * 2 + 0.03, 0.025, b * 2 + 0.03);
      const ex = b + 0.12;
      roof(L, { x, y: y + bh, z, ax: ex, az: ex, tx: bw(i + 1), tz: bw(i + 1), h: 0.11, lift: 0.075, seg: 4, col: i % 2 ? PAL.jadeRoof : PAL.slateGreen, cap: false, fascia: 0.03 });
      if (i % 2 === 0) for (const sx of [-1, 1]) for (const sz of [-1, 1]) lantern(x + sx * ex * 1.12, y + bh + 0.02, z + sz * ex * 1.12, i % 4 === 2 ? 1 : 0);
      y += lh;
    }
    // crown pavilion
    const bt = bw(nLv) * 0.85;
    box(L, 'glaze', PAL.red, x, y, z, bt * 2, 0.3, bt * 2);
    box(L, 'glow', jadeOn ? GLOW.jade : GLOW.warm, x, y + 0.12, z, bt * 2 + 0.01, 0.05, bt * 2 + 0.01);
    roof(L, { x, y: y + 0.3, z, ax: bt + 0.14, az: bt + 0.14, h: 0.3, lift: 0.1, seg: 4, rings: 3, col: PAL.jadeRoof, finial: 1.1 });
    signs.push([x, y - lh * 1.5, z + bw(nLv - 2) + 0.015, 0.11, Math.min(0.9, lh * 1.6), 'z', (M.glass + 1) % 4]);
    if (tier >= 3) ringDefs.push({ x, y: y + 0.35, z, r: bt + 0.42, tilt: 0.3, speed: 0.8, phase: x * 3 });
    M.top = y + 0.6;
  }
  // sky bridges from the arcology to the towers (tier 5)
  if (tier >= 5) for (const M of MEGA) {
    const dx = M.x - HX, dz = M.z - HZ, D = Math.hypot(dx, dz), ux = dx / D, uz = dz / D;
    const yb = M.H >= 4 ? 3.1 : 1.8;
    const a0 = 0.62, a1 = D - 0.3;
    beam(L, 'glass', PAL.glass[2], HX + ux * a0, yb, HZ + uz * a0, HX + ux * a1, yb, HZ + uz * a1, 0.11, 0.09);
    beam(L, 'glow', GLOW.jade, HX + ux * a0, yb - 0.055, HZ + uz * a0, HX + ux * a1, yb - 0.055, HZ + uz * a1, 0.05, 0.02);
    beam(L, 'gold', PAL.gold, HX + ux * a0, yb + 0.05, HZ + uz * a0, HX + ux * a1, yb + 0.05, HZ + uz * a1, 0.12, 0.015);
  }

  // ---------------- maglev ring (tier 4+) ----------------
  const MAG = { r: 1.78, y: 2.5 };
  if (tier >= 4) {
    const tor = prep(new THREE.TorusGeometry(MAG.r, 0.035, 4, 64).rotateX(Math.PI / 2));
    L.gold.push(paint(xform(tor, HX, MAG.y, HZ, 1, 0.7, 1), PAL.gold));
    const tg = prep(new THREE.TorusGeometry(MAG.r, 0.012, 3, 64).rotateX(Math.PI / 2));
    L.glow.push(paint(xform(tg, HX, MAG.y - 0.03, HZ, 1, 1, 1), GLOW.jade));
    for (let k = 0; k < 6; k++) {
      const a = k * TAU / 6;
      const x = HX + Math.cos(a) * MAG.r, z = HZ + Math.sin(a) * MAG.r;
      add(L, 'matte', p.cyl6, PAL.marble, x, 0.035, z, 0.03, MAG.y - 0.05, 0.03);
      add(L, 'glow', p.cyl6, GLOW.jade, x, 0.6, z, 0.034, 0.05, 0.034);
      box(L, 'gold', PAL.gold, x, MAG.y - 0.08, z, 0.14, 0.04, 0.14);
    }
  }

  // ---------------- plots: modern blocks (north) and old water town (south) ----------------
  const SP = 0.46;
  const avoid = [
    ...MEGA.map(m => [m.x, m.z, 0.66]),
    ...[0, 1, 2, 3, 4, 5].map(k => [HX + Math.cos(k * TAU / 6) * 1.78, HZ + Math.sin(k * TAU / 6) * 1.78, 0.3]),
    ...[[0, WALL_R], [0, -WALL_R], [3.42, 1.975], [3.42, -1.975], [-3.42, 1.975], [-3.42, -1.975]].map(v => [v[0] * 0.97, v[1] * 0.97, 0.5]),
  ];
  const signCols = [0, 1, 2, 3];
  for (let row = 0, gz = -3.7; gz <= 3.71; gz += SP, row++) {
    for (let gx = -3.7 + (row & 1) * SP * 0.5; gx <= 3.71; gx += SP) {
      const R = []; for (let i = 0; i < 14; i++) R.push(rng());   // fixed draws per cell
      const x = gx + (R[0] - 0.5) * 0.08, z = gz + (R[1] - 0.5) * 0.08;
      if (!insideHex(x, z, 3.58)) continue;
      const dc = z - CZ(x);
      if (Math.abs(dc) < CANAL_W + 0.3) continue;
      if (Math.hypot(x - HX, z - HZ) < 1.9) continue;
      if (Math.abs(x - HX) < 1.52 && Math.abs(z - HZ) < 1.52) continue;
      if (x > -3.15 && x < -1.55 && z > -0.2 && z < 1.05) continue;   // garden
      if (avoid.some(([ax, az, ar]) => Math.hypot(x - ax, z - az) < ar)) continue;
      const nearBridge = [0, -1.6, 2.1].some(bx => Math.abs(x - bx) < 0.36 && Math.abs(dc) < 0.95);
      if (nearBridge) continue;
      const south = dc > 0;
      if (south) {
        // ---- old town house: whitewash or red shop, dark tile roof ----
        const w = 0.14 + R[2] * 0.04, d = 0.11 + R[3] * 0.03;
        const shop = R[4] < 0.32, two = R[5] < 0.4;
        const wallC = shop ? PAL.redShop : PAL.white;
        const roofC = shop ? PAL.jadeRoof2 : PAL.slate;
        const ry = -Math.atan(CZd(x)) * 0.8;
        const h1 = 0.2 + R[6] * 0.06;
        box(L, 'matte', PAL.stoneDark, x, 0.035, z, w * 2 + 0.02, 0.03, d * 2 + 0.02, ry);
        box(L, shop ? 'glaze' : 'matte', wallC, x, 0.065, z, w * 2, h1, d * 2, ry);
        const cs = Math.cos(ry), sn = Math.sin(ry);
        // shop window glow on the canal side (-z local)
        const fx = x + sn * (d + 0.004), fz = z - cs * (d + 0.004);
        box(L, 'glow', shop ? GLOW.warm : GLOW.warmDim, fx, 0.09, fz, w * 1.3, 0.07, 0.01, ry);
        let y = 0.065 + h1;
        if (two) {
          roof(L, { x, y, z, ry, ax: w + 0.06, az: d + 0.06, tx: w * 0.8, tz: d * 0.75, h: 0.08, lift: 0.05, seg: 4, rings: 1, col: roofC, cap: false, fascia: 0.02 });
          y += 0.08;
          box(L, 'matte', PAL.white, x, y, z, w * 1.6, 0.16, d * 1.5, ry);
          box(L, 'glow', GLOW.warmDim, x + sn * (d * 0.75 + 0.004), y + 0.05, z - cs * (d * 0.75 + 0.004), w * 1.0, 0.05, 0.01, ry);
          y += 0.16;
          roof(L, { x, y, z, ry, ax: w * 0.8 + 0.06, az: d * 0.75 + 0.06, tx: w * 0.55, tz: 0.012, h: 0.13, lift: 0.05, seg: 4, rings: 2, col: roofC, ridge: true, ridgeCol: PAL.slate });
        } else {
          roof(L, { x, y, z, ry, ax: w + 0.06, az: d + 0.06, tx: w * 0.65, tz: 0.012, h: 0.15, lift: 0.06, seg: 4, rings: 2, col: roofC, ridge: true, ridgeCol: shop ? PAL.gold : PAL.slate });
        }
        // two lanterns hanging on the canal side eave
        if (R[7] < 0.8) for (const s of [-0.6, 0.6]) {
          const lx = x + cs * s * w + sn * (d + 0.07), lz = z - sn * s * w - cs * (d + 0.07);
          lantern(lx, 0.065 + h1 - 0.04, lz, shop && s > 0 ? 1 : 0);
        }
        // neon strip under the eave as the city modernises
        const neonTier = 3 + Math.floor(R[8] * 3);
        if (tier >= neonTier) {
          const nc = R[9] < 0.4 ? GLOW.red : R[9] < 0.75 ? GLOW.jade : GLOW.gold;
          box(L, 'glow', nc, x + sn * (d + 0.05), 0.065 + h1 - 0.015, z - cs * (d + 0.05), w * 2 + 0.06, 0.018, 0.018, ry);
        }
        continue;
      }
      // ---- modern block (north side) ----
      const kindR = R[2];
      const kind = kindR < 0.11 ? 'trad' : kindR < 0.24 ? 'tall' : 'block';
      const w = 0.12 + R[3] * 0.06, d = 0.12 + R[4] * 0.06;
      if (kind === 'trad') {
        // a surviving traditional hall among the blocks
        const red = R[5] < 0.6;
        box(L, 'matte', PAL.marble, x, 0.035, z, w * 2 + 0.06, 0.05, d * 2 + 0.06);
        box(L, red ? 'glaze' : 'matte', red ? PAL.red : PAL.white, x, 0.085, z, w * 2, 0.26, d * 2);
        box(L, 'glow', GLOW.warm, x, 0.15, z + d + 0.004, w * 1.2, 0.08, 0.01);
        roof(L, { x, y: 0.345, z, ax: w + 0.08, az: d + 0.08, tx: w * 0.6, tz: 0.015, h: 0.2, lift: 0.08, seg: 4, rings: 2, col: red ? PAL.yellowTile : PAL.slateGreen, ridge: true });
        lantern(x - w * 0.6, 0.3, z + d + 0.07, 0); lantern(x + w * 0.6, 0.3, z + d + 0.07, 0);
        continue;
      }
      const tall = kind === 'tall';
      const h = tall ? 1.35 + R[5] * 0.7 : 0.32 + R[5] * R[5] * 0.85;
      const glassBody = tall || R[6] < 0.25;
      const col = glassBody ? PAL.glass[Math.floor(R[7] * 4)] : PAL.conc[Math.floor(R[7] * 6)];
      box(L, glassBody ? 'glass' : 'matte', col, x, 0.035, z, w * 2, h, d * 2);
      // window bands
      const nb = Math.floor(h / 0.2);
      const wc = R[8] < 0.75 ? GLOW.warmDim : GLOW.warm;
      for (let b = 0; b < nb; b++) box(L, 'glow', (jadeOn && tall && b === nb - 1) ? GLOW.jade : wc, x, 0.035 + 0.11 + b * 0.2, z, w * 2 + 0.012, 0.03, d * 2 + 0.012);
      // signs
      if (h > 0.5 && R[9] < 0.5) {
        const sTier = R[10] < 0.4 ? 1 : R[10] < 0.75 ? 2 : 3;
        if (tier >= sTier) {
          const sh2 = Math.min(0.5, h * 0.55), facing = R[11] < 0.5 ? 'z' : 'x';
          const sy = 0.035 + h - sh2 - 0.05;
          if (facing === 'z') signs.push([x + (R[12] - 0.5) * w, sy, z + d + 0.012, 0.09, sh2, 'z', signCols[Math.floor(R[13] * 4)]]);
          else signs.push([x + w + 0.012, sy, z + (R[12] - 0.5) * d, 0.09, sh2, 'x', signCols[Math.floor(R[13] * 4)]]);
        }
      }
      // growth: pagoda storeys stacked on top as tiers rise
      const gR = R[12];
      const g = tall ? (gR < 0.5 ? 3 : 5) : gR < 0.22 ? 2 : gR < 0.45 ? 3 : gR < 0.65 ? 4 : gR < 0.82 ? 5 : 99;
      const nLv = tier >= g ? Math.min(tall ? 1 : 3, tier - g + 1) : 0;
      let y = 0.035 + h, hw = w, hd = d;
      if (nLv === 0) {
        if (!tall) box(L, 'matte', PAL.stoneDark, x + w * 0.35, y, z - d * 0.3, w * 0.5, 0.06, d * 0.5);
        else box(L, 'gold', PAL.gold, x, y, z, w * 1.4, 0.03, d * 1.4);
        continue;
      }
      const roofC = R[13] < 0.35 ? PAL.jadeRoof : R[13] < 0.5 ? PAL.yellowTile : PAL.slateGreen;
      for (let k = 1; k <= nLv; k++) {
        const nw = hw * 0.8, nd = hd * 0.8;
        roof(L, { x, y, z, ax: hw + 0.07, az: hd + 0.07, tx: nw, tz: nd, h: 0.1, lift: 0.06, seg: 2, rings: 1, col: roofC, cap: false, fascia: 0.025 });
        y += 0.1;
        const bh = 0.36 + ((R[6] * 7 + k * 3.1) % 1) * 0.3;
        const redBody = (k + Math.floor(R[11] * 2)) % 2 === 0;
        box(L, redBody ? 'glaze' : 'glass', redBody ? PAL.red : PAL.glass[(k + 1) % 4], x, y, z, nw * 2, bh, nd * 2);
        box(L, 'glow', jadeOn ? (redBody ? GLOW.gold : GLOW.jade) : GLOW.warm, x, y + bh * 0.5, z, nw * 2 + 0.01, 0.03, nd * 2 + 0.01);
        y += bh; hw = nw; hd = nd;
      }
      roof(L, { x, y, z, ax: hw + 0.08, az: hd + 0.08, tx: hw * 0.35, tz: 0.015, h: 0.2, lift: 0.08, seg: 2, rings: 2, col: roofC, ridge: false, finial: 0.55 });
      if (R[10] < 0.5) { lantern(x + hw + 0.1, y - 0.02, z + hd + 0.1, 0); lantern(x - hw - 0.1, y - 0.02, z + hd + 0.1, 0); }
    }
  }

  // =================== assemble ===================
  const group = new THREE.Group();
  group.name = 'city-china';
  const glowK = [0.8, 0.92, 1.0, 1.08, 1.18][tier - 1];
  const MAT = {
    matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.02, flatShading: true }),
    glaze: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.18, flatShading: true }),
    gold: new THREE.MeshStandardMaterial({ color: 0xf0b93c, roughness: 0.3, metalness: 0.85, emissive: 0x5a3800, emissiveIntensity: 0.45, flatShading: true }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.65, emissive: 0x06141a, emissiveIntensity: 1, flatShading: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    water: new THREE.MeshStandardMaterial({ color: 0x0d4352, roughness: 0.12, metalness: 0.4, emissive: 0x031c22, emissiveIntensity: 1, flatShading: true }),
  };
  MAT.glaze.shadowSide = THREE.DoubleSide;
  MAT.gold.shadowSide = THREE.DoubleSide;
  MAT.glow.color.setScalar(glowK);
  for (const key of Object.keys(L)) {
    if (!L[key].length) continue;
    const geo = mergeGeometries(L[key], false);
    for (const gg of L[key]) gg.dispose();
    const mesh = new THREE.Mesh(geo, MAT[key]);
    mesh.name = 'china-' + key;
    const solid = key !== 'glow';
    mesh.castShadow = solid && key !== 'water';
    mesh.receiveShadow = solid;
    group.add(mesh);
  }

  // lanterns (instanced, flicker)
  const nLan = lan.length / 4;
  const lanGeo = new THREE.SphereGeometry(0.036, 6, 3);
  lanGeo.scale(1, 1.2, 1);
  const lanMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lanMesh = new THREE.InstancedMesh(lanGeo, lanMat, nLan);
  lanMesh.name = 'china-lanterns';
  for (let i = 0; i < nLan; i++) {
    _p.set(lan[i * 4], lan[i * 4 + 1], lan[i * 4 + 2]); _q.identity(); _s.set(1, 1, 1);
    _m.compose(_p, _q, _s); lanMesh.setMatrixAt(i, _m);
    lanMesh.setColorAt(i, lan[i * 4 + 3] ? GLOW.lanternGold : GLOW.lantern);
  }
  group.add(lanMesh);

  // holo signs (CanvasTexture in the browser, plain emissive colour in Node)
  let signTex = null;
  if (signs.length) {
    // cached at module level: setCapital rebuilds the city on every tier change, and a fresh
    // CanvasTexture per build would never be disposed (material.dispose() leaves maps alone)
    if (SIGN_TEX === undefined) SIGN_TEX = glyphTexture(0x5e11);
    signTex = SIGN_TEX;
    const pos = [], uv = [];
    for (const [x, y, z, w, h, f, col] of signs) {
      const u0 = col / 4 + 0.004, u1 = (col + 1) / 4 - 0.004;
      let q;
      if (f === 'z') q = [[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z]];
      else q = [[x, y, z + w / 2], [x, y, z - w / 2], [x, y + h, z - w / 2], [x, y + h, z + w / 2]];
      const v0 = 0, v1 = Math.min(1, h / 0.5);
      const U = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...q[k]); uv.push(...U[k]); }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const sm = signTex
      ? new THREE.MeshBasicMaterial({ map: signTex, color: new THREE.Color(1.6, 1.6, 1.6), side: THREE.DoubleSide })
      : new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 2.0, 1.3), side: THREE.DoubleSide });
    const signMesh = new THREE.Mesh(sg, sm);
    signMesh.name = 'china-signs';
    group.add(signMesh);
  }

  // jade holo rings (one instanced mesh, each ring precesses)
  let ringMesh = null;
  if (ringDefs.length) {
    const rg = new THREE.TorusGeometry(1, 0.032, 3, 48).rotateX(Math.PI / 2);
    const rm = new THREE.MeshStandardMaterial({ color: 0x0b3d2e, emissive: 0x19e0a0, emissiveIntensity: 3.2, transparent: true, opacity: 0.85, depthWrite: false, flatShading: true });
    ringMesh = new THREE.InstancedMesh(rg, rm, ringDefs.length);
    ringMesh.name = 'china-holo-rings';
    ringMesh.frustumCulled = false;
    group.add(ringMesh);
  }

  // holographic dragon ribbon (tier 3+)
  let dragon = null;
  if (tier >= 3) {
    const N = 60;
    const span = [0, 0, 3.6, 4.6, 5.4][tier - 1];
    const wk = [0, 0, 0.8, 1.0, 1.2][tier - 1];
    const yc = [0, 0, 3.7, 4.7, 6.0][tier - 1], amp = [0, 0, 0.75, 1.0, 1.35][tier - 1];
    const Rd = [0, 0, 1.32, 1.38, 1.5][tier - 1];
    const posA = new Float32Array(N * 4 * 3), colA = new Float32Array(N * 4 * 3), idx = [];
    const widths = new Float32Array(N), spikes = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      let w;
      if (u < 0.035) w = 0.06 + (u / 0.035) * 0.1;
      else if (u < 0.085) w = 0.16 - (u - 0.035) / 0.05 * 0.065;
      else w = 0.11 * Math.pow(1 - (u - 0.085) / 0.915, 0.8) + 0.008;
      widths[i] = w * wk;
      spikes[i] = u < 0.06 ? 2.4 : (i & 1 ? 1.0 : 1.9);
      const fade = Math.pow(1 - u, 0.35);
      const head = u < 0.085, band = i % 6 === 0;
      const body = head ? GLOW.gold : band ? G(0.6, 2.8, 1.9) : G(0.12, 2.0, 1.2);
      const cols = [body, head ? GLOW.gold : G(1.8, 2.0, 0.7), body, G(0.05, 0.7, 0.45)];
      for (let v = 0; v < 4; v++) { const o = (i * 4 + v) * 3; colA[o] = cols[v].r * fade; colA[o + 1] = cols[v].g * fade; colA[o + 2] = cols[v].b * fade; }
      if (i < N - 1) for (let v = 0; v < 4; v++) {
        const a = i * 4 + v, b = i * 4 + (v + 1) % 4, c = (i + 1) * 4 + (v + 1) % 4, d = (i + 1) * 4 + v;
        idx.push(a, b, c, a, c, d);
      }
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(posA, 3).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('color', new THREE.BufferAttribute(colA, 3));
    dg.setIndex(idx);
    const dm = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(dg, dm);
    mesh.name = 'china-dragon'; mesh.frustumCulled = false;
    group.add(mesh);
    dragon = { mesh, N, span, yc, amp, Rd, widths, spikes, spine: new Float32Array(N * 3), pos: posA };
  }

  // pearl atop the arcology (tier 5)
  let pearl = null;
  if (tier >= 5) {
    pearl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 1), new THREE.MeshBasicMaterial({ color: GLOW.pearl }));
    pearl.position.set(HX, heroTop, HZ);
    pearl.name = 'china-pearl';
    group.add(pearl);
  }

  // canal boats (instanced)
  const BOATS = 3;
  let boats;
  {
    const parts = [];
    const hull = protos().box.clone(); xform(hull, 0, 0, 0, 0.24, 0.04, 0.075); parts.push(paint(hull, PAL.wood));
    const bow = protos().box.clone(); xform(bow, 0.12, 0.01, 0, 0.06, 0.035, 0.05, 0, 0, 0.4); parts.push(paint(bow, PAL.wood));
    const can = protos().box.clone(); xform(can, -0.02, 0.04, 0, 0.1, 0.05, 0.07); parts.push(paint(can, PAL.red));
    const top = protos().box.clone(); xform(top, -0.02, 0.09, 0, 0.13, 0.015, 0.09); parts.push(paint(top, PAL.yellowTile));
    const bg = mergeGeometries(parts, false);
    boats = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, flatShading: true }), BOATS);
    boats.name = 'china-boats'; boats.frustumCulled = false; boats.castShadow = true;
    group.add(boats);
  }

  // drones (tier 2+)
  const nDr = [0, 6, 10, 14, 18][tier - 1];
  let drones = null; const drDef = [];
  if (nDr) {
    drones = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.035, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }), nDr);
    drones.name = 'china-drones'; drones.frustumCulled = false;
    for (let i = 0; i < nDr; i++) {
      const d = { r: 2.0 + rng() * 1.3, y: Math.max(1.2, heroTop * (0.45 + rng() * 0.5)), w: (rng() < 0.5 ? -1 : 1) * (0.25 + rng() * 0.25), ph: rng() * TAU };
      drDef.push(d);
      drones.setColorAt(i, i % 3 === 0 ? GLOW.red : i % 3 === 1 ? GLOW.jade : GLOW.gold);
    }
    group.add(drones);
  }

  // sky lanterns drifting up (tier 3+)
  const nSky = [0, 0, 14, 22, 30][tier - 1];
  let sky = null; const skyDef = [];
  if (nSky) {
    const sg = new THREE.CylinderGeometry(0.03, 0.022, 0.065, 5);
    sky = new THREE.InstancedMesh(sg, new THREE.MeshBasicMaterial({ color: GLOW.skyLantern }), nSky);
    sky.name = 'china-sky-lanterns'; sky.frustumCulled = false;
    for (let i = 0; i < nSky; i++) {
      const a = rng() * TAU, r = 2.1 + rng() * 1.5;
      skyDef.push({ x: Math.cos(a) * r, z: Math.sin(a) * r * 0.9 - 0.3, v: 0.08 + rng() * 0.1, off: rng() * 10, ph: rng() * TAU });
    }
    group.add(sky);
  }
  const skyTop = heroTop + 0.4;

  // maglev train (tier 4+)
  let train = null;
  const CARS = 4;
  if (tier >= 4) {
    const parts = [];
    const body = protos().box.clone(); xform(body, 0, -0.035, 0, 0.26, 0.07, 0.085); parts.push(paint(body, C('#e9e6e0')));
    const stripe = protos().box.clone(); xform(stripe, 0, -0.005, 0, 0.262, 0.015, 0.087); parts.push(paint(stripe, PAL.red));
    const tg = mergeGeometries(parts, false);
    train = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.3, emissive: 0x19e0a0, emissiveIntensity: 0.35, flatShading: true }), CARS);
    train.name = 'china-maglev'; train.frustumCulled = false;
    group.add(train);
  }

  // =================== update (no allocations) ===================
  function update(dt, t) {
    lanMat.color.setScalar(0.92 + 0.08 * Math.sin(t * 3.1) + 0.05 * Math.sin(t * 7.3));
    if (signTex) signTex.offset.y = (t * 0.04) % 1;

    if (ringMesh) {
      for (let i = 0; i < ringDefs.length; i++) {
        const R = ringDefs[i];
        _e.set(R.tilt, R.phase + t * R.speed, 0, 'YXZ'); _q.setFromEuler(_e);
        _p.set(R.x, R.y + 0.04 * Math.sin(t * 1.3 + R.phase), R.z); _s.set(R.r, R.r, R.r);
        _m.compose(_p, _q, _s); ringMesh.setMatrixAt(i, _m);
      }
      ringMesh.instanceMatrix.needsUpdate = true;
      ringMesh.material.emissiveIntensity = 2.8 + 0.6 * Math.sin(t * 2.0);
    }

    if (dragon) {
      const { N, span, yc, amp, Rd, widths, spikes, spine, pos } = dragon;
      const head = t * 0.5;
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1), pp = head - u * span;
        const r = Rd + 0.16 * Math.sin(1.7 * pp);
        spine[i * 3] = HX + r * Math.cos(pp);
        spine[i * 3 + 1] = yc + amp * Math.sin(0.55 * pp) + 0.18 * Math.sin(2.3 * pp) + 0.05 * Math.sin(pp * 9 + t * 2);
        spine[i * 3 + 2] = HZ + r * Math.sin(pp);
      }
      for (let i = 0; i < N; i++) {
        const a = i > 0 ? i - 1 : i, b = i < N - 1 ? i + 1 : i;
        let tx = spine[a * 3] - spine[b * 3], ty = spine[a * 3 + 1] - spine[b * 3 + 1], tz = spine[a * 3 + 2] - spine[b * 3 + 2];
        const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        let sx = -tz, sz = tx; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
        let ux = -sz * ty, uy = sz * tx - sx * tz, uz = sx * ty; const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
        const w = widths[i], cx = spine[i * 3], cy = spine[i * 3 + 1], cz = spine[i * 3 + 2], o = i * 12;
        const top = w * spikes[i], bot = w * 0.55;
        pos[o] = cx + sx * w; pos[o + 1] = cy; pos[o + 2] = cz + sz * w;
        pos[o + 3] = cx + ux * top; pos[o + 4] = cy + uy * top; pos[o + 5] = cz + uz * top;
        pos[o + 6] = cx - sx * w; pos[o + 7] = cy; pos[o + 8] = cz - sz * w;
        pos[o + 9] = cx - ux * bot; pos[o + 10] = cy - uy * bot; pos[o + 11] = cz - uz * bot;
      }
      dragon.mesh.geometry.attributes.position.needsUpdate = true;
    }

    if (pearl) { const k = 1 + 0.12 * Math.sin(t * 2.6); pearl.scale.set(k, k, k); pearl.rotation.y = t * 0.7; }

    for (let i = 0; i < BOATS; i++) {
      const span = 2 * 3.25, x = -3.25 + (((t * (0.12 + i * 0.03) + i * 2.2) % span) + span) % span;
      const z = CZ(x);
      _q.setFromAxisAngle(_up, -Math.atan(CZd(x))); _p.set(x, 0.06, z); _s.set(1, 1, 1);
      _m.compose(_p, _q, _s); boats.setMatrixAt(i, _m);
    }
    boats.instanceMatrix.needsUpdate = true;

    if (drones) {
      for (let i = 0; i < drDef.length; i++) {
        const d = drDef[i], a = d.ph + t * d.w;
        _p.set(HX + Math.cos(a) * d.r, d.y + 0.1 * Math.sin(t * 1.7 + d.ph), HZ + Math.sin(a) * d.r * 0.85);
        _q.setFromAxisAngle(_up, t * 2 + d.ph); _s.set(1, 1, 1);
        _m.compose(_p, _q, _s); drones.setMatrixAt(i, _m);
      }
      drones.instanceMatrix.needsUpdate = true;
    }

    if (sky) {
      const span = skyTop - 0.9;
      for (let i = 0; i < skyDef.length; i++) {
        const d = skyDef[i], y = 0.9 + (((t * d.v + d.off) % span) + span) % span;
        _p.set(d.x + 0.06 * Math.sin(t * 0.7 + d.ph), y, d.z + 0.06 * Math.cos(t * 0.6 + d.ph));
        _q.identity(); const sc = 1 - 0.4 * (y - 0.9) / span; _s.set(sc, sc, sc);
        _m.compose(_p, _q, _s); sky.setMatrixAt(i, _m);
      }
      sky.instanceMatrix.needsUpdate = true;
    }

    if (train) {
      const base = t * 0.45;
      for (let i = 0; i < CARS; i++) {
        const a = base - i * 0.155;
        _p.set(HX + Math.cos(a) * MAG.r, MAG.y, HZ + Math.sin(a) * MAG.r);
        _q.setFromAxisAngle(_up, -a - Math.PI / 2); _s.set(1, 1, 1);
        _m.compose(_p, _q, _s); train.setMatrixAt(i, _m);
      }
      train.instanceMatrix.needsUpdate = true;
    }
  }

  update(0, 0);
  // bounds for dynamic parts (after first update)
  for (const o of group.children) {
    if (o.isInstancedMesh) { o.computeBoundingBox(); o.computeBoundingSphere(); }
  }
  if (dragon) { dragon.mesh.geometry.computeBoundingBox(); dragon.mesh.geometry.computeBoundingSphere(); }
  return { group, update };
}
