// SUPERSTATE world board: hex island regions on an animated dusk ocean, four capital cities,
// owner rims and banners, highlights, domes, pact arcs and pooled effects.
// export function createWorld(scene, { labelRoot }) -> world   (see CONTRACTS.md / brief)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { REGIONS, NATIONS, SEA_LANES, hexToWorld, nationById } from './data.js';
import { buildCity as buildJapan } from './cities/japan.js';
import { buildCity as buildChina } from './cities/china.js';
import { buildCity as buildEngland } from './cities/england.js';
import { buildCity as buildUsa } from './cities/usa.js';

const CITY_BUILDERS = { japan: buildJapan, china: buildChina, england: buildEngland, usa: buildUsa };

// ---------------------------------------------------------------- constants
const N = REGIONS.length;
const TILE_R = 4.85;          // outer hex radius (centre spacing is for radius 5, so thin gaps)
const TOP_R = 4.55;           // flat top radius (bevel runs TOP_R -> TILE_R)
const BEVEL = 0.22;
const H_TILE = 1.2;           // top surface height of a normal tile
const H_CAP = 1.65;           // capital plinth top
const BASE_Y = -1.8;          // slab bottom (under water)
const SQ3 = Math.sqrt(3);
const BANNER_POS = [-2.1, -1.9]; // local x,z of the owner banner on a tile
const LABEL_DZ = 3.25;        // label anchor offset toward the front edge

const BIOME_TOP = {
  ice: '#e6f1fa', forest: '#3d7b49', desert: '#e0b36b', isles: '#e9d49b', jungle: '#2c7639',
  mountains: '#7b8a73', plains: '#9cc35d', savanna: '#cdaa5c', coast: '#7db45e', capital: '#454a57',
};
const BIOME_EARTH = {
  ice: '#8fa5bb', forest: '#5d4631', desert: '#b0703f', isles: '#a8895a', jungle: '#4b3725',
  mountains: '#6d6761', plains: '#6c5037', savanna: '#8b5e35', coast: '#7a6957', capital: '#3b3e49',
};
const FX_COLORS = { claim: '#7ff6ff', strike: '#ff5533', build: '#ffd45c', absorb: '#ff7ad9', shield: '#7fe8ff', event: '#c38bff' };

// ---------------------------------------------------------------- small helpers
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
function hash2(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function corner(k, r) { const a = Math.PI / 2 + k * Math.PI / 3; return [r * Math.cos(a), r * Math.sin(a)]; }
function inHex(x, z, R) { const ax = Math.abs(x), az = Math.abs(z); return ax <= R * SQ3 / 2 && az + ax / SQ3 <= R; }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
// signed distance to a pointy-top (vertex along z) hex with apothem r
function sdHex(px, pz, r) {
  const kx = -0.866025404, ky = 0.5, kz = 0.577350269;
  let x = Math.abs(pz), y = Math.abs(px);
  const d = 2 * Math.min(kx * x + ky * y, 0); x -= d * kx; y -= d * ky;
  x -= clamp(x, -kz * r, kz * r); y -= r;
  return Math.hypot(x, y) * Math.sign(y);
}
const _c = new THREE.Color();
function lin(hex) { return new THREE.Color(hex); }

// Apply ops in order, colour every vertex, drop uv: ready for mergeGeometries.
function part(geo, color, ops = []) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  geo !== g && geo.dispose();
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.uv1) g.deleteAttribute('uv1');
  for (const op of ops) {
    const [k, a, b, c] = op;
    if (k === 't') g.translate(a, b, c);
    else if (k === 's') g.scale(a, b ?? a, c ?? a);
    else if (k === 'rx') g.rotateX(a);
    else if (k === 'ry') g.rotateY(a);
    else if (k === 'rz') g.rotateZ(a);
  }
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  _c.set(color);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
function merge(parts) { const g = mergeGeometries(parts); parts.forEach(p => p.dispose()); return g; }

function makeGeo(pos, col, extra) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (extra) for (const k in extra) g.setAttribute(k, new THREE.Float32BufferAttribute(extra[k][0], extra[k][1]));
  g.computeVertexNormals();
  return g;
}
// push a triangle, flipping it so its normal agrees with ref (x,y,z)
function pushTri(pos, a, b, c, rx, ry, rz) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * rx + ny * ry + nz * rz < 0) pos.push(...a, ...c, ...b); else pos.push(...a, ...b, ...c);
}
// Revolve a (r, y) profile around the 6 hex sides. prof: [[r, y, shadeOrColor, dir], ...]
// dir of a segment ('up' | 'out' | 'in') orients its faces. Returns colour as grey shade or colour string.
function hexRevolve(prof, extraAlpha) {
  const pos = [], col = [], al = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0, c0, dir] = prof[i], [r1, y1] = prof[i + 1];
    if (typeof c0 === 'number') _c.setRGB(c0, c0, c0); else _c.set(c0);
    for (let s = 0; s < 6; s++) {
      const [ax, az] = corner(s, r0), [bx, bz] = corner(s + 1, r0);
      const [cx, cz] = corner(s + 1, r1), [dx, dz] = corner(s, r1);
      const A = [ax, y0, az], B = [bx, y0, bz], C = [cx, y1, cz], D = [dx, y1, dz];
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const ref = dir === 'up' ? [0, 1, 0] : dir === 'in' ? [-mx, 0, -mz] : [mx, 0, mz];
      const start = pos.length / 3;
      pushTri(pos, A, B, C, ...ref); pushTri(pos, A, C, D, ...ref);
      for (let v = start; v < pos.length / 3; v++) {
        col.push(_c.r, _c.g, _c.b);
        if (extraAlpha) {
          const y = pos[v * 3 + 1], r = Math.hypot(pos[v * 3], pos[v * 3 + 2]);
          const d0 = Math.abs(y - y0) + Math.abs(r - r0), d1 = Math.abs(y - y1) + Math.abs(r - r1);
          al.push(d0 <= d1 ? prof[i][4] : prof[i + 1][4]);
        }
      }
    }
  }
  return makeGeo(pos, col, extraAlpha ? { aA: [al, 1] } : null);
}

// ---------------------------------------------------------------- tile geometry
function buildTopGeometry() {
  const NS = 3, pos = [], col = [];
  const P = (k, s, j) => {
    if (k === 0) return [0, (hash2(0, 0) - 0.5) * 0.05, 0];
    const [ax, az] = corner(s, TOP_R * k / NS), [bx, bz] = corner(s + 1, TOP_R * k / NS);
    const f = j / k, x = ax + (bx - ax) * f, z = az + (bz - az) * f;
    const y = k === NS ? 0 : (hash2(Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000) - 0.5) * 0.05;
    return [x, y, z];
  };
  const tri = (a, b, c, shade) => {
    const st = pos.length / 3;
    pushTri(pos, a, b, c, 0, 1, 0);
    for (let v = st; v < st + 3; v++) col.push(shade, shade, shade);
  };
  for (let s = 0; s < 6; s++) {
    for (let k = 1; k <= NS; k++) {
      for (let j = 0; j < k; j++) {
        const a = P(k, s, j), b = P(k, s, j + 1), c = P(k - 1, s, j);
        tri(a, b, c, 0.9 + 0.14 * hash2((a[0] + b[0] + c[0]) * 3.1, (a[2] + b[2] + c[2]) * 1.7));
      }
      for (let j = 0; j < k - 1; j++) {
        const a = P(k - 1, s, j), b = P(k, s, j + 1), c = P(k - 1, s, j + 1);
        tri(a, b, c, 0.9 + 0.14 * hash2((a[0] + b[0] + c[0]) * 2.3, (a[2] + b[2] + c[2]) * 4.1));
      }
    }
  }
  // bevel
  for (let s = 0; s < 6; s++) {
    const [ax, az] = corner(s, TOP_R), [bx, bz] = corner(s + 1, TOP_R);
    const [cx, cz] = corner(s + 1, TILE_R), [dx, dz] = corner(s, TILE_R);
    const A = [ax, 0, az], B = [bx, 0, bz], C = [cx, -BEVEL, cz], D = [dx, -BEVEL, dz];
    tri(A, B, C, 0.78); tri(A, C, D, 0.78);
  }
  return makeGeo(pos, col);
}
// unit-height side band: y 0..1, scaled per instance
function buildSideGeometry() {
  return hexRevolve([
    [TILE_R, 1, 1.0, 'out'], [4.88, 0.86, 0.8, 'out'], [4.85, 0.66, 0.95, 'out'],
    [4.8, 0.42, 0.72, 'out'], [4.7, 0.2, 0.6, 'out'], [4.55, 0],
  ]);
}
function buildCrownGeometry() {
  const wall = hexRevolve([
    [4.34, -0.05, '#5d6270', 'in'], [4.34, 0.26, '#a7adb8', 'up'], [4.8, 0.26, '#6a707d', 'out'], [4.88, -0.21],
  ]);
  const parts = [wall];
  for (let k = 0; k < 6; k++) {
    const [x, z] = corner(k, 4.58);
    parts.push(part(new THREE.CylinderGeometry(0.2, 0.24, 0.52, 6), '#c7b27a', [['t', x, 0.26, z]]));
    parts.push(part(new THREE.CylinderGeometry(0.26, 0.26, 0.06, 6), '#e3d3a0', [['t', x, 0.53, z]]));
  }
  return merge(parts);
}
// owner glow rim profile (additive): r, y, alpha
function buildRimGeometry() {
  return hexRevolve([
    [3.55, 0.06, 0, 'up', 0.0], [4.5, 0.065, 0, 'up', 0.5], [4.89, -0.185, 0, 'out', 0.9],
    [4.92, -0.24, 0, 'out', 1.0], [4.92, -0.55, 0, 'out', 0.0],
  ], true);
}

// ---------------------------------------------------------------- props
const PI = Math.PI;
const PROP_GEO = {
  conifer: () => merge([
    part(new THREE.CylinderGeometry(0.07, 0.1, 0.4, 5), '#6b4a2e', [['t', 0, 0.2, 0]]),
    part(new THREE.ConeGeometry(0.55, 0.75, 6), '#2b683b', [['t', 0, 0.65, 0]]),
    part(new THREE.ConeGeometry(0.43, 0.65, 6), '#347944', [['ry', 0.5], ['t', 0, 1.0, 0]]),
    part(new THREE.ConeGeometry(0.3, 0.55, 6), '#438f4f', [['ry', 1], ['t', 0, 1.32, 0]]),
  ]),
  roundTree: () => merge([
    part(new THREE.CylinderGeometry(0.07, 0.09, 0.55, 5), '#6b4a2e', [['t', 0, 0.27, 0]]),
    part(new THREE.IcosahedronGeometry(0.5, 0), '#3f8a3a', [['s', 1, 0.9, 1], ['t', 0, 0.85, 0]]),
    part(new THREE.IcosahedronGeometry(0.32, 0), '#58a646', [['t', 0.22, 1.12, 0.05]]),
  ]),
  jungleTree: () => merge([
    part(new THREE.CylinderGeometry(0.08, 0.12, 0.6, 5), '#5a3d26', [['t', 0, 0.3, 0]]),
    part(new THREE.IcosahedronGeometry(0.62, 0), '#226a2f', [['t', 0, 0.95, 0]]),
    part(new THREE.IcosahedronGeometry(0.42, 0), '#2f8b3b', [['t', -0.25, 1.3, 0.1]]),
    part(new THREE.IcosahedronGeometry(0.36, 0), '#1c5a29', [['t', 0.32, 1.12, -0.2]]),
  ]),
  palm: () => {
    const p = [
      part(new THREE.CylinderGeometry(0.06, 0.08, 0.52, 5), '#8a6a42', [['rz', -0.08], ['t', 0.02, 0.26, 0]]),
      part(new THREE.CylinderGeometry(0.055, 0.065, 0.5, 5), '#9a7a4e', [['rz', -0.18], ['t', 0.08, 0.74, 0]]),
      part(new THREE.CylinderGeometry(0.05, 0.058, 0.48, 5), '#8a6a42', [['rz', -0.28], ['t', 0.18, 1.18, 0]]),
    ];
    for (let k = 0; k < 6; k++) {
      p.push(part(new THREE.BoxGeometry(0.8, 0.035, 0.2), k % 2 ? '#3f9a46' : '#56b04f',
        [['t', 0.38, 0, 0], ['rz', -0.5], ['ry', k * PI / 3 + 0.2], ['t', 0.26, 1.42, 0]]));
    }
    p.push(part(new THREE.IcosahedronGeometry(0.09, 0), '#6b4a2e', [['t', 0.26, 1.38, 0]]));
    return merge(p);
  },
  acacia: () => merge([
    part(new THREE.CylinderGeometry(0.05, 0.08, 1.0, 5), '#6b4a2e', [['rz', 0.08], ['t', 0, 0.5, 0]]),
    part(new THREE.CylinderGeometry(0.03, 0.04, 0.5, 4), '#6b4a2e', [['rz', -0.7], ['t', 0.18, 0.85, 0]]),
    part(new THREE.CylinderGeometry(0.85, 0.62, 0.18, 7), '#6d8f39', [['t', -0.05, 1.05, 0]]),
    part(new THREE.CylinderGeometry(0.5, 0.42, 0.14, 7), '#80a044', [['t', 0.4, 1.12, 0.12]]),
  ]),
  grass: () => merge([
    part(new THREE.ConeGeometry(0.07, 0.45, 4), '#b8b24e', [['rz', 0.25], ['t', 0, 0.2, 0]]),
    part(new THREE.ConeGeometry(0.06, 0.38, 4), '#a6a843', [['rz', -0.3], ['t', 0.1, 0.17, 0.05]]),
    part(new THREE.ConeGeometry(0.06, 0.34, 4), '#c9c05a', [['rx', 0.3], ['t', -0.05, 0.15, 0.1]]),
  ]),
  shard: () => merge([
    part(new THREE.ConeGeometry(0.22, 1.5, 4), '#c4ecff', [['t', 0, 0.72, 0]]),
    part(new THREE.ConeGeometry(0.15, 0.9, 4), '#a3d9ff', [['rz', 0.35], ['t', 0.25, 0.4, 0]]),
    part(new THREE.ConeGeometry(0.12, 0.7, 4), '#d8f4ff', [['rz', -0.4], ['t', -0.2, 0.3, 0.1]]),
  ]),
  berg: () => merge([
    part(new THREE.DodecahedronGeometry(0.8, 0), '#eaf6ff', [['s', 1, 0.7, 0.85]]),
    part(new THREE.DodecahedronGeometry(0.45, 0), '#d2eaff', [['t', 0.15, 0.48, 0.05]]),
  ]),
  mound: () => merge([part(new THREE.IcosahedronGeometry(0.6, 0), '#f3f8ff', [['s', 1, 0.36, 1]])]),
  dune: () => merge([
    part(new THREE.SphereGeometry(1, 7, 3, 0, PI * 2, 0, PI / 2), '#ebc47d', [['s', 1.5, 0.4, 0.75]]),
    part(new THREE.SphereGeometry(1, 6, 3, 0, PI * 2, 0, PI / 2), '#f2cf8a', [['s', 0.8, 0.28, 0.5], ['t', 0.95, 0, 0.35]]),
  ]),
  mesa: () => merge([
    part(new THREE.CylinderGeometry(0.8, 1.0, 0.35, 7), '#b55e38', [['t', 0, 0.175, 0]]),
    part(new THREE.CylinderGeometry(0.72, 0.8, 0.3, 7), '#d4824b', [['t', 0, 0.5, 0]]),
    part(new THREE.CylinderGeometry(0.66, 0.72, 0.25, 7), '#bf6a3d', [['t', 0, 0.775, 0]]),
    part(new THREE.CylinderGeometry(0.66, 0.66, 0.04, 7), '#e3a46a', [['t', 0, 0.92, 0]]),
  ]),
  solar: () => merge([
    part(new THREE.BoxGeometry(0.06, 0.32, 0.06), '#4d525e', [['t', 0, 0.16, 0]]),
    part(new THREE.BoxGeometry(0.9, 0.04, 0.5), '#8cc4ff', [['rx', -0.5], ['t', 0, 0.34, 0]]),
  ]),
  peak: () => merge([
    part(new THREE.ConeGeometry(1.2, 2.4, 6), '#7a746f', [['t', 0, 1.2, 0]]),
    part(new THREE.ConeGeometry(0.56, 1.05, 6), '#f5f8ff', [['t', 0, 2.4 - 0.525, 0]]),
    part(new THREE.ConeGeometry(0.75, 1.5, 5), '#68635e', [['ry', 0.4], ['t', 0.9, 0.75, 0.4]]),
    part(new THREE.ConeGeometry(0.36, 0.7, 5), '#eef2fb', [['ry', 0.4], ['t', 0.9, 1.5 - 0.35, 0.4]]),
  ]),
  rock: () => merge([part(new THREE.DodecahedronGeometry(0.3, 0), '#8a8580', [['s', 1, 0.7, 1]])]),
  field: () => merge(['#d9b44a', '#8db04a', '#c9a03e', '#a3c257'].map((c, i) =>
    part(new THREE.BoxGeometry(2.1, 0.05, 0.4), c, [['t', 0, 0.025, -0.66 + i * 0.44]]))),
  farm: () => merge([
    part(new THREE.BoxGeometry(0.5, 0.38, 0.42), '#efe6d6', [['t', 0, 0.19, 0]]),
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.56, 3), '#b5452f', [['rz', PI / 2], ['rx', -PI / 2], ['t', 0, 0.53, 0]]),
    part(new THREE.BoxGeometry(0.45, 0.48, 0.6), '#a83a2a', [['t', 0.62, 0.24, 0.1]]),
    part(new THREE.CylinderGeometry(0.33, 0.33, 0.5, 3), '#6f6a66', [['rx', -PI / 2], ['t', 0.62, 0.64, 0.1]]),
    part(new THREE.CylinderGeometry(0.13, 0.13, 0.75, 6), '#cfd4da', [['t', -0.45, 0.37, 0.32]]),
  ]),
  village: () => merge([
    part(new THREE.BoxGeometry(0.34, 0.3, 0.3), '#f2ede2', [['t', 0, 0.15, 0]]),
    part(new THREE.ConeGeometry(0.3, 0.25, 4), '#c8643a', [['ry', PI / 4], ['t', 0, 0.425, 0]]),
    part(new THREE.BoxGeometry(0.26, 0.24, 0.24), '#e8dfcf', [['t', 0.42, 0.12, 0.18]]),
    part(new THREE.ConeGeometry(0.23, 0.2, 4), '#b8553a', [['ry', PI / 4], ['t', 0.42, 0.34, 0.18]]),
  ]),
  cliff: () => merge([
    part(new THREE.BoxGeometry(0.9, 0.8, 0.6), '#8b7d6b', [['ry', 0.3], ['t', 0, 0.4, 0]]),
    part(new THREE.BoxGeometry(0.6, 0.5, 0.5), '#9a8c78', [['ry', -0.2], ['t', 0.55, 0.25, 0.3]]),
    part(new THREE.BoxGeometry(0.94, 0.08, 0.64), '#7db45e', [['ry', 0.3], ['t', 0, 0.83, 0]]),
  ]),
  islet: () => merge([
    part(new THREE.ConeGeometry(1, 0.42, 8), '#ead29a', [['t', 0, 0.21, 0]]),
    part(new THREE.CylinderGeometry(0.5, 0.62, 0.14, 8), '#5fae55', [['t', 0, 0.3, 0]]),
  ]),
  lagoon: () => merge([part(new THREE.CylinderGeometry(3.6, 3.6, 0.05, 14), '#ffffff', [['t', 0, 0.025, 0]])]),
  pole: () => merge([
    part(new THREE.CylinderGeometry(0.05, 0.065, 2.3, 6), '#3a3e49', [['t', 0, 1.15, 0]]),
    part(new THREE.CylinderGeometry(0.28, 0.35, 0.18, 6), '#6b6f7a', [['t', 0, 0.09, 0]]),
    part(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 6), '#c7b27a', [['t', 0, 2.3, 0]]),
  ]),
};

// Scatter props for one tile. Returns [{ type, x, z, y?, ry, s, tilt }]
function scatter(region, idx, rng, isWater) {
  const out = [], pts = [];
  const free = (x, z, r) => {
    if (!inHex(x, z, 4.1 - r)) return false;
    if (Math.hypot(x - BANNER_POS[0], z - BANNER_POS[1]) < 0.7 + r) return false;
    for (const p of pts) if (Math.hypot(p[0] - x, p[1] - z) < (p[2] + r) * 0.85) return false;
    return true;
  };
  const place = (type, n, r, sMin, sMax, opts = {}) => {
    for (let i = 0, tries = 0; i < n && tries < n * 30; tries++) {
      let x, z;
      if (opts.near) { const a = rng() * PI * 2, d = rng() * opts.near[2]; x = opts.near[0] + Math.cos(a) * d; z = opts.near[1] + Math.sin(a) * d; }
      else { x = (rng() * 2 - 1) * 4.2; z = (rng() * 2 - 1) * 4.6; }
      const s = sMin + rng() * (sMax - sMin);
      if (!free(x, z, r * s)) continue;
      pts.push([x, z, r * s]);
      out.push({ type, x, z, ry: rng() * PI * 2, s, tilt: opts.tilt ? (rng() - 0.5) * opts.tilt : 0 });
      i++;
    }
  };
  const b = region.biome;
  if (b === 'ice') {
    place('shard', 7, 0.35, 0.7, 1.3, { tilt: 0.3 }); place('mound', 6, 0.6, 0.7, 1.4); place('rock', 2, 0.3, 0.8, 1.2);
    // bergs in the water around the tile
    for (let i = 0, tries = 0; i < 4 && tries < 60; tries++) {
      const a = rng() * PI * 2, d = 5.6 + rng() * 2.4, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (!isWater(x, z)) continue;
      out.push({ type: 'berg', x, z, y: -0.12, ry: rng() * PI * 2, s: 0.6 + rng() * 0.6, tilt: 0 }); i++;
    }
  } else if (b === 'forest') {
    place('conifer', 22, 0.5, 0.7, 1.25, { tilt: 0.08 }); place('rock', 3, 0.3, 0.8, 1.4);
  } else if (b === 'desert') {
    const fx = (rng() - 0.5) * 2, fz = 1.2 + rng() * 0.8;
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
      const x = fx - 1.5 + c * 1.0, z = fz + r * 0.7;
      if (free(x, z, 0.45)) { pts.push([x, z, 0.4]); out.push({ type: 'solar', x, z, ry: 0, s: 1, tilt: 0 }); }
    }
    place('mesa', 2, 0.95, 0.8, 1.2); place('dune', 5, 1.1, 0.7, 1.1); place('rock', 2, 0.3, 0.8, 1.2);
  } else if (b === 'isles') {
    out.push({ type: 'lagoon', x: 0, z: 0, y: 0.005, ry: 0, s: 1, tilt: 0 });
    const isl = [];
    for (let i = 0, tries = 0; i < 4 && tries < 80; tries++) {
      const a = rng() * PI * 2, d = rng() * 2.5, x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.65 + rng() * 0.5;
      if (isl.some(p => Math.hypot(p[0] - x, p[1] - z) < (p[2] + s) * 1.05)) continue;
      if (!inHex(x, z, 3.6 - s)) continue;
      isl.push([x, z, s]); out.push({ type: 'islet', x, z, y: 0.02, ry: rng() * PI, s, tilt: 0 }); i++;
    }
    for (const [x, z, s] of isl) {
      const n = 1 + Math.floor(rng() * 2.5);
      for (let k = 0; k < n; k++) {
        const a = rng() * PI * 2, d = rng() * 0.35 * s;
        out.push({ type: 'palm', x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, y: 0.34 * s, ry: rng() * PI * 2, s: 0.7 + rng() * 0.35, tilt: 0.15 });
      }
    }
  } else if (b === 'jungle') {
    place('jungleTree', 26, 0.55, 0.75, 1.25, { tilt: 0.1 });
  } else if (b === 'mountains') {
    place('peak', 5, 1.1, 0.75, 1.35); place('rock', 4, 0.3, 0.8, 1.5); place('conifer', 6, 0.5, 0.55, 0.8);
  } else if (b === 'plains') {
    place('field', 4, 1.1, 0.85, 1.05); place('farm', 3, 0.7, 0.9, 1.1); place('roundTree', 6, 0.5, 0.7, 1.1);
  } else if (b === 'savanna') {
    place('acacia', 7, 0.85, 0.8, 1.2); place('grass', 16, 0.25, 0.8, 1.4); place('rock', 2, 0.3, 0.8, 1.3);
  } else if (b === 'coast') {
    const a0 = rng() * PI * 2;
    for (let k = 0; k < 4; k++) {
      const a = a0 + (k - 1.5) * 0.42, x = Math.cos(a) * 2.85, z = Math.sin(a) * 2.85;
      if (free(x, z, 0.5)) { pts.push([x, z, 0.5]); out.push({ type: 'cliff', x, z, ry: -a, s: 0.9 + rng() * 0.3, tilt: 0 }); }
    }
    const vx = -Math.cos(a0) * 1.2, vz = -Math.sin(a0) * 1.2;
    place('village', 9, 0.42, 0.85, 1.15, { near: [vx, vz, 1.9] }); place('roundTree', 5, 0.5, 0.7, 1.0);
  }
  return out;
}

// ---------------------------------------------------------------- shared shader bits
const GLSL_HASH = `
float hash1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash1(i), hash1(i+vec2(1,0)), f.x), mix(hash1(i+vec2(0,1)), hash1(i+vec2(1,1)), f.x), f.y); }`;
const FRAG_TAIL = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

function additive(vertexShader, fragmentShader, uniforms, side = THREE.FrontSide) {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, side,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// ================================================================ createWorld
export function createWorld(scene, { labelRoot = null } = {}) {
  const group = new THREE.Group();
  group.name = 'world';
  scene.add(group);

  const U = {
    time: { value: 0 },
    dim: { value: new Float32Array(N).fill(1) },
    glow: { value: new Float32Array(N) },
    glowColor: { value: new THREE.Color(0, 0, 0) },
  };
  const patchTile = (mat) => {
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uDim = U.dim; sh.uniforms.uGlow = U.glow; sh.uniforms.uGlowColor = U.glowColor;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
attribute float aTile; uniform float uDim[${N}]; uniform float uGlow[${N}]; varying float vTDim; varying float vTGlow;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  { int ti = int(aTile + 0.5); vTDim = uDim[ti]; vTGlow = uGlow[ti]; }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying float vTDim; varying float vTGlow; uniform vec3 uGlowColor;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb *= vTDim;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance = totalEmissiveRadiance * vTDim + uGlowColor * vTGlow;`);
    };
    mat.customProgramCacheKey = () => 'ss-tile-' + N;
    return mat;
  };

  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  // ---- region layout
  const tiles = REGIONS.map((r, i) => {
    const { x, z } = hexToWorld(r.col, r.row);
    return { i, id: r.id, r, x, z, cap: r.capital || null, h: r.capital ? H_CAP : H_TILE, owner: null };
  });
  const byId = Object.fromEntries(tiles.map(t => [t.id, t]));
  const capTile = {}; for (const t of tiles) if (t.cap) capTile[t.cap] = t;

  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const t of tiles) {
    bounds.minX = Math.min(bounds.minX, t.x - 5); bounds.maxX = Math.max(bounds.maxX, t.x + 5);
    bounds.minZ = Math.min(bounds.minZ, t.z - 5); bounds.maxZ = Math.max(bounds.maxZ, t.z + 5);
  }
  const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minZ + bounds.maxZ) / 2;
  const minTileDist = (x, z) => { let d = Infinity; for (const t of tiles) d = Math.min(d, sdHex(x - t.x, z - t.z, TILE_R * SQ3 / 2)); return d; };

  const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), E = new THREE.Euler();
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

  // ---- materials
  const matTop = keep(patchTile(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0 })));
  const matSide = keep(patchTile(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 })));
  const matProp = keep(patchTile(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0 })));
  const matIce = keep(patchTile(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.25, metalness: 0.1, emissive: lin('#3aa8d8'), emissiveIntensity: 0.32 })));
  const matSolar = keep(patchTile(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.22, metalness: 0.6, emissive: lin('#2d5f9e'), emissiveIntensity: 0.55 })));
  const matLagoon = keep(patchTile(new THREE.MeshStandardMaterial({ vertexColors: true, color: lin('#33d3cb'), roughness: 0.15, metalness: 0.1, emissive: lin('#0e6670'), emissiveIntensity: 0.7 })));
  const matCrown = keep(patchTile(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5, metalness: 0.45 })));
  const PROP_MAT = { shard: matIce, berg: matIce, mound: matIce, solar: matSolar, lagoon: matLagoon };

  const setTileAttr = (mesh, tileIdx) => {
    mesh.geometry.setAttribute('aTile', new THREE.InstancedBufferAttribute(Float32Array.from(tileIdx), 1));
  };

  // ---- tops & sides (one InstancedMesh each)
  const topMesh = new THREE.InstancedMesh(keep(buildTopGeometry()), matTop, N);
  const sideMesh = new THREE.InstancedMesh(keep(buildSideGeometry()), matSide, N);
  topMesh.receiveShadow = true; topMesh.castShadow = true;
  sideMesh.receiveShadow = true; sideMesh.castShadow = true;
  const topBase = tiles.map(t => lin(t.cap ? BIOME_TOP.capital : BIOME_TOP[t.r.biome] || '#888'));
  for (const t of tiles) {
    const rot = (hashStr(t.id) % 6) * PI / 3;
    Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
    M.compose(P.set(t.x, t.h, t.z), Q, S.set(1, 1, 1)); topMesh.setMatrixAt(t.i, M);
    M.compose(P.set(t.x, BASE_Y, t.z), Q, S.set(1, t.h - BEVEL - BASE_Y, 1)); sideMesh.setMatrixAt(t.i, M);
    topMesh.setColorAt(t.i, topBase[t.i]);
    sideMesh.setColorAt(t.i, lin(t.cap ? BIOME_EARTH.capital : BIOME_EARTH[t.r.biome] || '#555'));
  }
  setTileAttr(topMesh, tiles.map(t => t.i)); setTileAttr(sideMesh, tiles.map(t => t.i));
  group.add(sideMesh, topMesh);

  // ---- capital crowns + lamps
  const capTiles = tiles.filter(t => t.cap);
  const crownMesh = new THREE.InstancedMesh(keep(buildCrownGeometry()), matCrown, capTiles.length);
  crownMesh.castShadow = true; crownMesh.receiveShadow = true;
  capTiles.forEach((t, k) => { M.makeTranslation(t.x, t.h, t.z); crownMesh.setMatrixAt(k, M); });
  setTileAttr(crownMesh, capTiles.map(t => t.i));
  group.add(crownMesh);
  const lampMat = keep(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const lampMesh = new THREE.InstancedMesh(keep(new THREE.OctahedronGeometry(0.17, 0)), lampMat, capTiles.length * 6);
  capTiles.forEach((t, k) => {
    for (let j = 0; j < 6; j++) {
      const [lx, lz] = corner(j, 4.58);
      M.makeTranslation(t.x + lx, t.h + 0.74, t.z + lz); lampMesh.setMatrixAt(k * 6 + j, M);
      lampMesh.setColorAt(k * 6 + j, _c.set(nationById[t.cap].color).multiplyScalar(3));
    }
  });
  group.add(lampMesh);

  // ---- props (one InstancedMesh per type)
  const propItems = {};
  for (const t of tiles) {
    if (t.cap) continue;
    const rng = mulberry(hashStr(t.id) ^ 0x9e3779b9);
    const isWater = (lx, lz) => minTileDist(t.x + lx, t.z + lz) > 0.7;
    for (const it of scatter(t.r, t.i, rng, isWater)) (propItems[it.type] ||= []).push({ ...it, tile: t });
  }
  const propMeshes = {};
  for (const type in propItems) {
    const items = propItems[type];
    const mesh = new THREE.InstancedMesh(keep(PROP_GEO[type]()), PROP_MAT[type] || matProp, items.length);
    items.forEach((it, k) => {
      E.set(it.tilt, it.ry, it.tilt * 0.7);
      Q.setFromEuler(E);
      M.compose(P.set(it.tile.x + it.x, (it.y ?? -0.03) + it.tile.h, it.tile.z + it.z), Q, S.set(it.s, it.s, it.s));
      mesh.setMatrixAt(k, M);
    });
    setTileAttr(mesh, items.map(it => it.tile.i));
    mesh.castShadow = type !== 'lagoon' && type !== 'field';
    mesh.receiveShadow = true;
    mesh.name = 'prop-' + type;
    propMeshes[type] = mesh;
    group.add(mesh);
  }

  // ---- owner rims (additive, one InstancedMesh)
  const rimGeo = keep(buildRimGeometry());
  const rimColor = new Float32Array(N * 3), rimSweep = new Float32Array(N).fill(1), rimBoost = new Float32Array(N);
  rimGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(rimColor, 3));
  rimGeo.setAttribute('aSweep', new THREE.InstancedBufferAttribute(rimSweep, 1));
  rimGeo.setAttribute('aBoost', new THREE.InstancedBufferAttribute(rimBoost, 1));
  rimGeo.setAttribute('aTile', new THREE.InstancedBufferAttribute(Float32Array.from(tiles.map(t => t.i)), 1));
  const rimMat = keep(additive(`
attribute float aA; attribute vec3 aColor; attribute float aSweep; attribute float aBoost; attribute float aTile;
uniform float uDim[${N}];
varying float vA; varying vec3 vCol; varying vec3 vLocal; varying float vSweep; varying float vBoost; varying float vDim;
void main(){
  vA = aA; vCol = aColor; vLocal = position; vSweep = aSweep; vBoost = aBoost; vDim = uDim[int(aTile + 0.5)];
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`, `
uniform float uTime;
varying float vA; varying vec3 vCol; varying vec3 vLocal; varying float vSweep; varying float vBoost; varying float vDim;
void main(){
  float ang = atan(vLocal.x, vLocal.z) / 6.2831853 + 0.5;
  float show = step(ang, vSweep);
  float lead = vSweep < 0.999 ? (1.0 - smoothstep(0.0, 0.08, abs(ang - vSweep))) : 0.0;
  float shimmer = 0.82 + 0.18 * sin(uTime * 2.2 + ang * 31.4159);
  vec3 c = vCol * vA * show * (1.0 + vBoost) * shimmer * mix(0.4, 1.0, vDim) + vec3(1.0, 0.95, 0.88) * lead * vA * 3.0;
  gl_FragColor = vec4(c, 1.0);
  ${FRAG_TAIL}
}`, { uTime: U.time, uDim: U.dim }, THREE.DoubleSide));
  const rimMesh = new THREE.InstancedMesh(rimGeo, rimMat, N);
  for (const t of tiles) { M.makeTranslation(t.x, t.h, t.z); rimMesh.setMatrixAt(t.i, M); }
  rimMesh.frustumCulled = false; rimMesh.renderOrder = 2;
  group.add(rimMesh);

  // ---- banners (pole + waving flag/orb)
  const poleMesh = new THREE.InstancedMesh(keep(PROP_GEO.pole()), matProp, N);
  setTileAttr(poleMesh, tiles.map(t => t.i));
  poleMesh.castShadow = true; poleMesh.frustumCulled = false;
  const flagGeo = (() => {
    const fl = new THREE.PlaneGeometry(1.1, 0.66, 8, 2).toNonIndexed();
    fl.translate(0.6, 1.88, 0);
    const n1 = fl.attributes.position.count;
    const orb = new THREE.OctahedronGeometry(0.15, 0); orb.translate(0, 2.5, 0);
    for (const g of [fl, orb]) { g.deleteAttribute('uv'); }
    const g = mergeGeometries([fl, orb]); fl.dispose(); orb.dispose();
    const n = g.attributes.position.count, wave = new Float32Array(n), glow = new Float32Array(n);
    for (let v = 0; v < n; v++) {
      if (v < n1) { wave[v] = clamp((g.attributes.position.getX(v) - 0.05) / 1.1, 0, 1); glow[v] = 1; }
      else { wave[v] = 0; glow[v] = 2.6; }
    }
    g.setAttribute('aWave', new THREE.BufferAttribute(wave, 1));
    g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 1));
    return g;
  })();
  keep(flagGeo);
  const flagColor = new Float32Array(N * 3);
  flagGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(flagColor, 3));
  const flagMat = keep(new THREE.ShaderMaterial({
    uniforms: { uTime: U.time },
    side: THREE.DoubleSide,
    vertexShader: `
attribute float aWave; attribute float aGlow; attribute vec3 aColor;
uniform float uTime; varying vec3 vCol; varying float vShade; varying float vGlow;
void main(){
  vec3 p = position;
  float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
  float w = sin(p.x * 5.0 - uTime * 6.0 + ph);
  p.z += w * 0.13 * aWave;
  p.y += cos(p.x * 4.0 - uTime * 5.0 + ph) * 0.03 * aWave;
  vShade = 0.72 + 0.28 * cos(p.x * 5.0 - uTime * 6.0 + ph) * step(0.001, aWave) + (1.0 - step(0.001, aWave)) * 0.28;
  vCol = aColor; vGlow = aGlow;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
}`,
    fragmentShader: `
varying vec3 vCol; varying float vShade; varying float vGlow;
void main(){
  gl_FragColor = vec4(vCol * vShade * vGlow * 1.15, 1.0);
  ${FRAG_TAIL}
}`,
  }));
  const flagMesh = new THREE.InstancedMesh(flagGeo, flagMat, N);
  flagMesh.frustumCulled = false;
  const bannerScale = new Float32Array(N), bannerTarget = new Float32Array(N);
  const setBannerMatrix = (i) => {
    const t = tiles[i], s = bannerScale[i];
    if (s <= 0.001) { poleMesh.setMatrixAt(i, ZERO); flagMesh.setMatrixAt(i, ZERO); return; }
    Q.setFromAxisAngle(_Y, -0.7);
    M.compose(P.set(t.x + BANNER_POS[0], t.h - 0.03, t.z + BANNER_POS[1]), Q, S.set(1, s, 1));
    poleMesh.setMatrixAt(i, M); flagMesh.setMatrixAt(i, M);
  };
  const _Y = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < N; i++) setBannerMatrix(i);
  group.add(poleMesh, flagMesh);

  // ---- ocean (one big plane, shader waves + distance-field foam)
  const distRect = { x: bounds.minX - 40, z: bounds.minZ - 40, w: bounds.maxX - bounds.minX + 80, h: bounds.maxZ - bounds.minZ + 80 };
  const DW = 320, DH = Math.round(DW * distRect.h / distRect.w);
  const distData = new Uint8Array(DW * DH);
  const apo = TILE_R * SQ3 / 2;
  for (let j = 0; j < DH; j++) {
    const z = distRect.z + (j + 0.5) / DH * distRect.h;
    for (let i = 0; i < DW; i++) {
      const x = distRect.x + (i + 0.5) / DW * distRect.w;
      let d = 99;
      for (const t of tiles) {
        const dx = x - t.x, dz = z - t.z;
        if (dx * dx + dz * dz > (d + 6) * (d + 6)) continue;
        d = Math.min(d, sdHex(dx, dz, apo));
      }
      distData[j * DW + i] = Math.round(clamp(d / 24, 0, 1) * 255);
    }
  }
  const distTex = keep(new THREE.DataTexture(distData, DW, DH, THREE.RedFormat, THREE.UnsignedByteType));
  distTex.magFilter = THREE.LinearFilter; distTex.minFilter = THREE.LinearFilter; distTex.needsUpdate = true;

  const oceanGeo = keep(new THREE.PlaneGeometry(440, 440, 120, 120));
  oceanGeo.rotateX(-PI / 2);
  const oceanMat = keep(new THREE.ShaderMaterial({
    uniforms: {
      uTime: U.time, uDist: { value: distTex },
      uRect: { value: new THREE.Vector4(distRect.x, distRect.z, distRect.w, distRect.h) },
      uCenter: { value: new THREE.Vector2(cx, cz) },
      cShallow: { value: lin('#2fc6b8') }, cMid: { value: lin('#137b8c') }, cDeep: { value: lin('#0c3a5e') },
      cFar: { value: lin('#081733') }, cFoam: { value: lin('#e9fbff') }, cSky: { value: lin('#5a4f93') },
      cSun: { value: lin('#ffb37a') }, uSun: { value: new THREE.Vector3(-0.55, 0.38, -0.74).normalize() },
    },
    vertexShader: `
uniform float uTime; varying vec3 vW;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float w = sin(wp.x * 0.19 + uTime * 0.9) * 0.5 + sin(wp.z * 0.23 - uTime * 0.7) * 0.35 + sin((wp.x + wp.z) * 0.11 + uTime * 1.3) * 0.4;
  wp.y += w * 0.16;
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
    fragmentShader: `
uniform float uTime; uniform sampler2D uDist; uniform vec4 uRect; uniform vec2 uCenter;
uniform vec3 cShallow, cMid, cDeep, cFar, cFoam, cSky, cSun; uniform vec3 uSun;
varying vec3 vW;
${GLSL_HASH}
void main(){
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW))); if (n.y < 0.0) n = -n;
  vec2 uv = (vW.xz - uRect.xy) / uRect.zw;
  float d = texture2D(uDist, uv).r * 24.0;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) d = 24.0;
  float far = length(vW.xz - uCenter);
  float nz = vnoise(vW.xz * 0.35 + uTime * 0.15);
  vec3 col = mix(cShallow, cMid, smoothstep(0.2, 4.5, d + nz * 0.8));
  col = mix(col, cDeep, smoothstep(4.0, 17.0, d));
  col = mix(col, cFar, smoothstep(70.0, 190.0, far));
  vec3 V = isOrthographic ? normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])) : normalize(cameraPosition - vW);
  float diff = 0.78 + 0.22 * clamp(dot(n, uSun) * 2.0, -1.0, 1.0);
  col *= diff;
  float fres = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 3.0);
  col = mix(col, cSky, fres * 0.45);
  float spec = pow(max(dot(reflect(-uSun, n), V), 0.0), 48.0);
  col += cSun * spec * 0.9;
  // sparkles
  vec2 sp = vW.xz * 1.4; vec2 cell = floor(sp); float h = hash1(cell);
  float tw = sin(uTime * (1.5 + h * 3.0) + h * 40.0);
  float dot1 = (1.0 - smoothstep(0.0, 0.16, length(fract(sp) - 0.5)));
  col += vec3(2.6, 2.5, 2.2) * step(0.988, h) * smoothstep(0.55, 1.0, tw) * dot1 * (1.0 - smoothstep(30.0, 120.0, far));
  // foam: shoreline + rings drifting outward
  float shore = 1.0 - smoothstep(0.05, 0.4 + nz * 0.25, d);
  float rp = fract(d * 0.5 - uTime * 0.22);
  float ring = (1.0 - smoothstep(0.0, 0.1, abs(rp - 0.5))) * exp(-d * 0.5) * smoothstep(0.25, 0.6, d) * smoothstep(0.35, 0.65, vnoise(vW.xz * 0.9 + uTime * 0.1));
  col = mix(col, cFoam, clamp(shore * 0.85 + ring * 0.6, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  ${FRAG_TAIL}
}`,
  }));
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.set(cx, 0, cz);
  ocean.name = 'ocean';
  ocean.frustumCulled = false;
  ocean.renderOrder = -1;
  group.add(ocean);

  // ---- sky background (dark dusk gradient with faint stars)
  {
    const W = 512, H = 512, data = new Uint8Array(W * H * 4), rng = mulberry(777);
    const stops = [[0, [74, 44, 92]], [0.18, [44, 30, 78]], [0.45, [17, 22, 60]], [1, [4, 6, 16]]];
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1); let k = 0; while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
      const [v0, c0] = stops[k], [v1, c1] = stops[k + 1], f = clamp((v - v0) / (v1 - v0), 0, 1);
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) data[o + c] = c0[c] + (c1[c] - c0[c]) * f;
        data[o + 3] = 255;
      }
    }
    for (let s = 0; s < 420; s++) {
      const x = Math.floor(rng() * W), y = Math.floor(H * (0.35 + 0.65 * rng())), b = 90 + rng() * 165 * (y / H);
      const o = (y * W + x) * 4;
      data[o] = Math.min(255, data[o] + b); data[o + 1] = Math.min(255, data[o + 1] + b); data[o + 2] = Math.min(255, data[o + 2] + b * 1.05);
    }
    const sky = keep(new THREE.DataTexture(data, W, H, THREE.RGBAFormat));
    sky.colorSpace = THREE.SRGBColorSpace; sky.magFilter = THREE.LinearFilter; sky.minFilter = THREE.LinearFilter; sky.needsUpdate = true;
    scene.background = sky;
  }

  // ---- sea lanes (merged dashed tubes)
  const laneCurve = (a, b) => {
    const A = new THREE.Vector3(a.x, 0, a.z), B = new THREE.Vector3(b.x, 0, b.z);
    const dist = A.distanceTo(B), dir = B.clone().sub(A).normalize();
    let s, e, h;
    if (dist < 12) { s = A.clone().addScaledVector(dir, 3.6).setY(a.h + 0.35); e = B.clone().addScaledVector(dir, -3.6).setY(b.h + 0.35); h = 2.2; }
    else { s = A.clone().addScaledVector(dir, 4.95).setY(0.3); e = B.clone().addScaledVector(dir, -4.95).setY(0.3); h = Math.min(1.4 + dist * 0.05, 4); }
    const mid = s.clone().add(e).multiplyScalar(0.5); mid.y += h * 2;
    return new THREE.QuadraticBezierCurve3(s, mid, e);
  };
  {
    const parts = [];
    for (const [a, b] of SEA_LANES) {
      const ta = byId[a], tb = byId[b]; if (!ta || !tb) continue;
      const curve = laneCurve(ta, tb), len = curve.getLength();
      const g = new THREE.TubeGeometry(curve, Math.max(20, Math.round(len * 1.6)), 0.13, 5, false);
      const uv = g.attributes.uv, tA = new Float32Array(uv.count);
      for (let v = 0; v < uv.count; v++) { tA[v] = uv.getX(v); uv.setX(v, uv.getX(v) * len); }
      g.setAttribute('aT', new THREE.BufferAttribute(tA, 1));
      parts.push(g);
    }
    if (parts.length) {
      const laneGeo = keep(mergeGeometries(parts)); parts.forEach(p => p.dispose());
      const laneMat = keep(additive(`
attribute float aT; varying vec2 vUv; varying float vT;
void main(){ vUv = uv; vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, `
uniform float uTime; uniform vec3 uColor; varying vec2 vUv; varying float vT;
void main(){
  float dash = (1.0 - smoothstep(0.5, 0.62, fract(vUv.x / 1.5 - uTime * 0.55)));
  float ends = smoothstep(0.0, 0.08, vT) * (1.0 - smoothstep(0.92, 1.0, vT));
  gl_FragColor = vec4(uColor * (0.25 + dash * 1.7) * ends, 1.0);
  ${FRAG_TAIL}
}`, { uTime: U.time, uColor: { value: lin('#8ff6ff') } }));
      const lanes = new THREE.Mesh(laneGeo, laneMat);
      lanes.name = 'sea-lanes'; lanes.renderOrder = 3;
      group.add(lanes);
    }
  }

  // ---- clouds
  const cloudGeo = (() => {
    const puffs = [[0, 0, 0, 1.6], [1.6, -0.25, 0.3, 1.2], [-1.5, -0.3, -0.2, 1.1], [0.5, 0.45, -0.5, 1.1], [-0.6, 0.3, 0.7, 0.9], [2.6, -0.4, -0.2, 0.75]];
    const g = merge(puffs.map(([x, y, z, s]) => part(new THREE.IcosahedronGeometry(1, 0), '#ffffff', [['s', s, s * 0.62, s], ['t', x, y, z]])));
    const pos = g.attributes.position, col = g.attributes.color, top = lin('#ffe6ee'), bot = lin('#7d77ad');
    for (let v = 0; v < pos.count; v++) { _c.copy(bot).lerp(top, clamp((pos.getY(v) + 0.9) / 1.8, 0, 1)); col.setXYZ(v, _c.r, _c.g, _c.b); }
    return g;
  })();
  keep(cloudGeo);
  const cloudMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, transparent: true, opacity: 0.78, depthWrite: false }));
  const CLOUDS = 9, cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUDS);
  cloudMesh.frustumCulled = false; cloudMesh.renderOrder = 5;
  const cloudState = [];
  {
    const rng = mulberry(4242), lanesZ = [bounds.minZ - 8, bounds.minZ + 6, cz - 2, bounds.maxZ - 4, bounds.maxZ + 9];
    for (let k = 0; k < CLOUDS; k++) cloudState.push({
      x0: bounds.minX - 30 + rng() * (bounds.maxX - bounds.minX + 60), z: lanesZ[k % lanesZ.length] + (rng() - 0.5) * 6,
      y: 13 + rng() * 5, v: 0.6 + rng() * 0.9, s: 1.1 + rng() * 1.1, ry: rng() * PI,
    });
  }
  group.add(cloudMesh);

  // ---- highlight columns
  const colGeo = keep(new THREE.CylinderGeometry(4.75, 4.75, 1, 6, 1, true)); colGeo.translate(0, 0.5, 0);
  const colMat = keep(additive(`
varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`, `
uniform vec3 uColor; uniform float uTime; varying vec2 vUv;
void main(){
  float y = vUv.y;
  float a = pow(1.0 - y, 2.2) * (0.55 + 0.25 * sin(uTime * 4.5));
  float band = (1.0 - smoothstep(0.0, 0.07, abs(fract(y - uTime * 0.6) - 0.5))) * (1.0 - y);
  gl_FragColor = vec4(uColor * (a * 1.3 + band * 1.8), 1.0);
  ${FRAG_TAIL}
}`, { uTime: U.time, uColor: { value: new THREE.Color(1, 1, 1) } }, THREE.DoubleSide));
  const colMesh = new THREE.InstancedMesh(colGeo, colMat, N);
  colMesh.count = 0; colMesh.visible = false; colMesh.frustumCulled = false; colMesh.renderOrder = 4;
  group.add(colMesh);

  // ---- domes (shield + rogue-AI lock), one InstancedMesh
  const DOMES = N * 2;
  const domeGeo = keep(new THREE.SphereGeometry(1, 18, 8, 0, PI * 2, 0, PI / 2));
  const domeColor = new Float32Array(DOMES * 3), domeKind = new Float32Array(DOMES), domeSeed = new Float32Array(DOMES);
  domeGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(domeColor, 3));
  domeGeo.setAttribute('aKind', new THREE.InstancedBufferAttribute(domeKind, 1));
  domeGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(domeSeed, 1));
  const domeMat = keep(additive(`
attribute vec3 aColor; attribute float aKind; attribute float aSeed;
uniform float uTime;
varying vec3 vCol; varying float vKind; varying vec3 vN; varying vec2 vUv; varying float vY; varying float vSeed;
${GLSL_HASH}
void main(){
  vec3 p = position;
  float slice = floor(p.y * 9.0) + floor(uTime * 14.0) * 7.0 + aSeed * 13.0;
  float g = step(0.9, hash1(vec2(slice, aSeed))) * (hash1(vec2(slice * 1.7, 3.1)) - 0.5) * 0.28;
  p.x += g * aKind; p.z += g * 0.5 * aKind;
  vCol = aColor; vKind = aKind; vUv = uv; vY = position.y; vSeed = aSeed;
  // domes are scaled non-uniformly (r, height, r): transform the normal by the inverse transpose
  mat3 im = mat3(instanceMatrix);
  vN = normalize(normalMatrix * (im * (normal / vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2])))));
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
}`, `
uniform float uTime;
varying vec3 vCol; varying float vKind; varying vec3 vN; varying vec2 vUv; varying float vY; varying float vSeed;
${GLSL_HASH}
void main(){
  float fres = pow(1.0 - abs(normalize(vN).z), 2.0);
  float grid = max(step(0.93, fract(vUv.x * 36.0)), step(0.9, fract(vUv.y * 9.0)));
  vec3 c;
  if (vKind < 0.5) {
    float band = (1.0 - smoothstep(0.0, 0.06, abs(fract(vY - uTime * 0.35 + vSeed) - 0.5)));
    c = vCol * (0.06 + fres * 0.85 + grid * 0.22 * (0.4 + fres) + band * 0.6);
  } else {
    float scan = 0.5 + 0.5 * step(0.5, fract(vY * 26.0 - uTime * 3.0));
    float flick = 0.65 + 0.35 * step(0.35, hash1(vec2(floor(uTime * 18.0), vSeed)));
    c = vCol * (0.1 + fres * 0.9 + grid * 0.35) * scan * flick;
  }
  gl_FragColor = vec4(c, 1.0);
  ${FRAG_TAIL}
}`, { uTime: U.time }, THREE.DoubleSide));
  const domeMesh = new THREE.InstancedMesh(domeGeo, domeMat, DOMES);
  domeMesh.count = 0; domeMesh.visible = false; domeMesh.frustumCulled = false; domeMesh.renderOrder = 6;
  group.add(domeMesh);
  const locked = new Set(), shielded = new Set();
  const cityHeight = {};
  const rebuildDomes = () => {
    let k = 0;
    const add = (t, kind, color) => {
      const hgt = t.cap ? Math.max(3.2, (cityHeight[t.cap] || 3) + 1.4) : (kind ? 3.4 : 3.0);
      const r = kind ? 4.65 : 4.8;
      M.compose(P.set(t.x, t.h - 0.05, t.z), Q.identity(), S.set(r, hgt, r));
      domeMesh.setMatrixAt(k, M);
      _c.set(color); domeColor[k * 3] = _c.r; domeColor[k * 3 + 1] = _c.g; domeColor[k * 3 + 2] = _c.b;
      domeKind[k] = kind; domeSeed[k] = (t.i * 0.137) % 1; k++;
    };
    for (const t of tiles) {
      if (t.owner && shielded.has(t.owner)) add(t, 0, _shieldCol(t.owner));
      if (locked.has(t.id)) add(t, 1, '#ff2a3c');
    }
    domeMesh.count = k; domeMesh.visible = k > 0;
    domeMesh.instanceMatrix.needsUpdate = true;
    for (const a of ['aColor', 'aKind', 'aSeed']) domeGeo.attributes[a].needsUpdate = true;
  };
  const _shieldTmp = new THREE.Color();
  const _shieldCol = (nid) => '#' + _shieldTmp.set(nationById[nid]?.color || '#7fe8ff').lerp(new THREE.Color('#9feaff'), 0.5).getHexString();

  // ---- pact arcs (lazy, one mesh per pair)
  const pactMeshes = {};
  const pactGeoFor = (ta, tb) => {
    const A = new THREE.Vector3(ta.x, ta.h + 1.2, ta.z), B = new THREE.Vector3(tb.x, tb.h + 1.2, tb.z);
    const d = A.distanceTo(B), mid = A.clone().add(B).multiplyScalar(0.5);
    mid.y += Math.min(4 + d * 0.32, 22) * 2;
    return new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(A, mid, B), 64, 0.22, 6, false);
  };
  const makePact = (a, b) => {
    const ta = capTile[a], tb = capTile[b]; if (!ta || !tb) return null;
    const geo = pactGeoFor(ta, tb);
    const mat = additive(`
varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`, `
uniform float uTime; uniform vec3 cA; uniform vec3 cB; uniform float uOn; varying vec2 vUv;
void main(){
  float x = vUv.x;
  vec3 c = mix(cA, cB, x);
  float p1 = (1.0 - smoothstep(0.0, 0.12, abs(fract(x * 3.0 - uTime * 0.45) - 0.5)));
  float p2 = (1.0 - smoothstep(0.0, 0.12, abs(fract(x * 3.0 + uTime * 0.45 + 0.25) - 0.5)));
  float ends = smoothstep(0.0, 0.05, x) * (1.0 - smoothstep(0.95, 1.0, x));
  float reveal = (1.0 - smoothstep(uOn - 0.02, uOn + 0.02, abs(x - 0.5) * 2.0));
  gl_FragColor = vec4(c * (0.55 + (p1 + p2) * 1.8) * ends * reveal * 1.6, 1.0);
  ${FRAG_TAIL}
}`, { uTime: U.time, cA: { value: lin(nationById[a].color) }, cB: { value: lin(nationById[b].color) }, uOn: { value: 0 } });
    const m = new THREE.Mesh(geo, mat); m.renderOrder = 3; m.visible = false; m.name = 'pact-' + a + '-' + b;
    m.userData.on = 0; m.userData.target = 0;
    group.add(m);
    return m;
  };

  // ---- fx pools
  const RING_MAX = 16, BEAM_MAX = 10, SHARD_MAX = 260;
  const ringGeo = keep(new THREE.RingGeometry(0.86, 1, 6, 1, PI / 6)); ringGeo.rotateX(-PI / 2);
  const ringCol = new Float32Array(RING_MAX * 3), ringLife = new Float32Array(RING_MAX);
  ringGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(ringCol, 3));
  ringGeo.setAttribute('aLife', new THREE.InstancedBufferAttribute(ringLife, 1));
  const ringMat = keep(additive(`
attribute vec3 aColor; attribute float aLife; varying vec3 vCol; varying float vLife; varying vec2 vUv;
void main(){ vCol = aColor; vLife = aLife; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`, `
varying vec3 vCol; varying float vLife;
void main(){ if (vLife <= 0.0 || vLife >= 1.0) discard; float a = pow(1.0 - vLife, 1.4); gl_FragColor = vec4(vCol * a * 2.6, 1.0);
  ${FRAG_TAIL}
}`, {}, THREE.DoubleSide));
  const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, RING_MAX);
  ringMesh.frustumCulled = false; ringMesh.renderOrder = 7; ringMesh.visible = false;
  const beamGeo = keep(new THREE.CylinderGeometry(1, 1, 1, 12, 1, true)); beamGeo.translate(0, 0.5, 0);
  const beamCol = new Float32Array(BEAM_MAX * 3), beamLife = new Float32Array(BEAM_MAX);
  beamGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(beamCol, 3));
  beamGeo.setAttribute('aLife', new THREE.InstancedBufferAttribute(beamLife, 1));
  const beamMat = keep(additive(`
attribute vec3 aColor; attribute float aLife; varying vec3 vCol; varying float vLife; varying vec2 vUv;
void main(){ vCol = aColor; vLife = aLife; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`, `
uniform float uTime; varying vec3 vCol; varying float vLife; varying vec2 vUv;
void main(){
  if (vLife <= 0.0 || vLife >= 1.0) discard;
  float env = smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.35, 1.0, vLife));
  float fade = pow(1.0 - vUv.y, 1.3);
  float stripes = 0.72 + 0.28 * sin(vUv.y * 40.0 - uTime * 14.0);
  gl_FragColor = vec4((vCol * stripes * 2.2 + vec3(0.5)) * env * fade, 1.0);
  ${FRAG_TAIL}
}`, { uTime: U.time }, THREE.DoubleSide));
  const beamMesh = new THREE.InstancedMesh(beamGeo, beamMat, BEAM_MAX);
  beamMesh.frustumCulled = false; beamMesh.renderOrder = 7; beamMesh.visible = false;
  const shardMat = keep(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const shardMesh = new THREE.InstancedMesh(keep(new THREE.OctahedronGeometry(0.2, 0)), shardMat, SHARD_MAX);
  shardMesh.frustumCulled = false; shardMesh.visible = false;
  for (let i = 0; i < RING_MAX; i++) ringMesh.setMatrixAt(i, ZERO);
  for (let i = 0; i < BEAM_MAX; i++) beamMesh.setMatrixAt(i, ZERO);
  for (let i = 0; i < SHARD_MAX; i++) { shardMesh.setMatrixAt(i, ZERO); shardMesh.setColorAt(i, _c.setRGB(1, 1, 1)); }
  group.add(ringMesh, beamMesh, shardMesh);

  const ringS = { on: new Uint8Array(RING_MAX), t0: new Float32Array(RING_MAX), dur: new Float32Array(RING_MAX), x: new Float32Array(RING_MAX), y: new Float32Array(RING_MAX), z: new Float32Array(RING_MAX), s: new Float32Array(RING_MAX) };
  const beamS = { on: new Uint8Array(BEAM_MAX), t0: new Float32Array(BEAM_MAX), dur: new Float32Array(BEAM_MAX), x: new Float32Array(BEAM_MAX), y: new Float32Array(BEAM_MAX), z: new Float32Array(BEAM_MAX), r: new Float32Array(BEAM_MAX), h: new Float32Array(BEAM_MAX) };
  const sh = { on: new Uint8Array(SHARD_MAX), p: new Float32Array(SHARD_MAX * 3), v: new Float32Array(SHARD_MAX * 3), life: new Float32Array(SHARD_MAX), max: new Float32Array(SHARD_MAX), g: new Float32Array(SHARD_MAX), swirl: new Float32Array(SHARD_MAX), s: new Float32Array(SHARD_MAX), spin: new Float32Array(SHARD_MAX) };
  let ringNext = 0, beamNext = 0, shardNext = 0, fxActive = 0;
  let now = 0;
  const spawnRing = (x, y, z, col, scale, dur, delay = 0) => {
    const i = ringNext; ringNext = (ringNext + 1) % RING_MAX;
    ringS.on[i] = 1; ringS.t0[i] = now + delay; ringS.dur[i] = dur; ringS.x[i] = x; ringS.y[i] = y; ringS.z[i] = z; ringS.s[i] = scale;
    ringCol[i * 3] = col.r; ringCol[i * 3 + 1] = col.g; ringCol[i * 3 + 2] = col.b; ringGeo.attributes.aColor.needsUpdate = true;
  };
  const spawnBeam = (x, y, z, col, r, h, dur, delay = 0) => {
    const i = beamNext; beamNext = (beamNext + 1) % BEAM_MAX;
    beamS.on[i] = 1; beamS.t0[i] = now + delay; beamS.dur[i] = dur; beamS.x[i] = x; beamS.y[i] = y; beamS.z[i] = z; beamS.r[i] = r; beamS.h[i] = h;
    beamCol[i * 3] = col.r; beamCol[i * 3 + 1] = col.g; beamCol[i * 3 + 2] = col.b; beamGeo.attributes.aColor.needsUpdate = true;
  };
  const _sc = new THREE.Color();
  const spawnShards = (x, y, z, col, n, mode, rng) => {
    for (let k = 0; k < n; k++) {
      const i = shardNext; shardNext = (shardNext + 1) % SHARD_MAX;
      const a = rng() * PI * 2, o = i * 3;
      let px = x, pz = z, vx, vy, vz, g = 9, swirl = 0;
      if (mode === 'burst') { const sp = 4 + rng() * 7; vx = Math.cos(a) * sp; vz = Math.sin(a) * sp; vy = 3 + rng() * 6; g = 14; }
      else if (mode === 'spiral') { const rr = 1.2 + rng() * 2.6; px += Math.cos(a) * rr; pz += Math.sin(a) * rr; vx = -Math.sin(a) * 2.2; vz = Math.cos(a) * 2.2; vy = 2.5 + rng() * 3.5; g = -1.2; swirl = 2.2; }
      else { const sp = rng() * 2.6; vx = Math.cos(a) * sp; vz = Math.sin(a) * sp; vy = 6 + rng() * 6; g = 9; }
      sh.on[i] = 1; sh.p[o] = px; sh.p[o + 1] = y + 0.2; sh.p[o + 2] = pz; sh.v[o] = vx; sh.v[o + 1] = vy; sh.v[o + 2] = vz;
      sh.life[i] = 0; sh.max[i] = 0.8 + rng() * 0.9; sh.g[i] = g; sh.swirl[i] = swirl; sh.s[i] = 0.6 + rng() * 0.9; sh.spin[i] = (rng() - 0.5) * 14;
      _sc.copy(col).lerp(_WHITE, rng() * 0.35).multiplyScalar(2.2 + rng() * 1.5);
      shardMesh.setColorAt(i, _sc);
    }
    shardMesh.instanceColor.needsUpdate = true;
  };
  const _WHITE = new THREE.Color(1, 1, 1);
  const fxRng = mulberry(99);
  const _fxCol = new THREE.Color();

  // ---- cities
  const cities = {};
  const cityRefs = (grp) => { const set = new Set(); grp.traverse(o => { if (o.geometry) set.add(o.geometry); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => set.add(x)); }); return set; };
  function setCapital(nationId, tier = 1, opts = {}) {
    const t = capTile[nationId], build = CITY_BUILDERS[nationId];
    if (!t || !build) return;
    const city = build(tier, opts);
    city.group.position.set(t.x, t.h, t.z);
    city.group.name = 'city-' + nationId;
    city.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(city.group);
    cityHeight[nationId] = isFinite(box.max.y) ? box.max.y - t.h : 3;
    const old = cities[nationId];
    group.add(city.group);
    cities[nationId] = city;
    if (old) {
      group.remove(old.group);
      const keepSet = cityRefs(city.group);
      old.group.traverse(o => {
        if (o.isInstancedMesh) o.dispose(); // frees the instanceMatrix / instanceColor GPU buffers
        if (o.geometry && !keepSet.has(o.geometry)) o.geometry.dispose();
        const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => { if (!keepSet.has(x)) x.dispose(); });
      });
    }
    rebuildDomes();
  }

  // ---- labels
  const labels = [];
  let canDOM = !!labelRoot && typeof document !== 'undefined';
  if (canDOM) {
    if (!document.getElementById('world-css')) {
      try {
        const link = document.createElement('link');
        link.id = 'world-css'; link.rel = 'stylesheet'; link.href = new URL('../css/world.css', import.meta.url).href;
        document.head.appendChild(link);
      } catch (e) { /* ignore */ }
    }
    for (const t of tiles) {
      const el = document.createElement('div');
      el.className = 'region-label' + (t.cap ? ' capital' : '');
      el.textContent = t.r.name;
      el.style.display = 'none';
      labelRoot.appendChild(el);
      labels[t.i] = { el, x: -1e9, y: -1e9, s: -1, vis: false };
    }
  }
  const updateLabelOwner = (t) => {
    const L = labels[t.i]; if (!L) return;
    if (t.owner) { L.el.dataset.owner = t.owner; L.el.style.setProperty('--c', nationById[t.owner]?.color || '#fff'); }
    else { delete L.el.dataset.owner; L.el.style.removeProperty('--c'); }
  };

  // ---- ownership
  const ownerColorOf = (nid) => nid && nationById[nid] ? nationById[nid].color : null;
  const NEUTRAL_RIM = 0.05;
  const sweepAnim = new Float32Array(N).fill(-1); // -1 idle, else progress start time
  let rimDirty = true, bannersAnimating = false;
  function setOwner(regionId, nationId = null, animate = false) {
    const t = byId[regionId]; if (!t) return;
    const nid = nationId && nationById[nationId] ? nationId : null;
    t.owner = nid;
    const oc = ownerColorOf(nid);
    if (oc) { _c.set(oc).multiplyScalar(2.4); } else { _c.setRGB(NEUTRAL_RIM, NEUTRAL_RIM, NEUTRAL_RIM * 1.2); }
    rimColor[t.i * 3] = _c.r; rimColor[t.i * 3 + 1] = _c.g; rimColor[t.i * 3 + 2] = _c.b;
    // top tint
    _c.copy(topBase[t.i]); if (oc) _c.lerp(_fxCol.set(oc), t.cap ? 0.08 : 0.13);
    topMesh.setColorAt(t.i, _c); topMesh.instanceColor.needsUpdate = true;
    // capital lamps follow the owner (absorbed capitals show the conqueror's colour)
    if (t.cap) {
      const k = capTiles.indexOf(t);
      _c.set(oc || nationById[t.cap].color).multiplyScalar(3);
      for (let j = 0; j < 6; j++) lampMesh.setColorAt(k * 6 + j, _c);
      lampMesh.instanceColor.needsUpdate = true;
    }
    // banner
    bannerTarget[t.i] = nid && !t.cap ? 1 : 0;
    if (nid && !t.cap) {
      _c.set(oc);
      flagColor[t.i * 3] = _c.r; flagColor[t.i * 3 + 1] = _c.g; flagColor[t.i * 3 + 2] = _c.b;
      flagGeo.attributes.aColor.needsUpdate = true;
    }
    if (!animate) { bannerScale[t.i] = bannerTarget[t.i]; setBannerMatrix(t.i); poleMesh.instanceMatrix.needsUpdate = true; flagMesh.instanceMatrix.needsUpdate = true; }
    else { bannersAnimating = true; if (bannerTarget[t.i] > 0) bannerScale[t.i] = 0.001; }
    if (animate && nid) { rimSweep[t.i] = 0; rimBoost[t.i] = 2.5; sweepAnim[t.i] = now; }
    else { rimSweep[t.i] = 1; rimBoost[t.i] = 0; sweepAnim[t.i] = -1; }
    rimDirty = true;
    updateLabelOwner(t);
    if (shielded.size) rebuildDomes();
  }

  // ---- highlight
  const dimTarget = new Float32Array(N).fill(1), glowTarget = new Float32Array(N), glowCur = new Float32Array(N);
  const highlightSet = new Set();
  function highlight(regionIds, colorHex = '#ffffff') {
    highlightSet.clear();
    for (const id of regionIds || []) if (byId[id]) highlightSet.add(id);
    const c = lin(colorHex);
    colMat.uniforms.uColor.value.copy(c);
    U.glowColor.value.copy(c).multiplyScalar(0.9);
    let k = 0;
    for (const t of tiles) {
      const on = highlightSet.has(t.id);
      dimTarget[t.i] = on ? 1 : 0.55; glowTarget[t.i] = on ? 1 : 0;
      if (on) { M.compose(P.set(t.x, t.h + 0.02, t.z), Q.identity(), S.set(1, 6.5, 1)); colMesh.setMatrixAt(k++, M); }
      const L = labels[t.i]; if (L) { L.el.classList.toggle('target', on); L.el.classList.toggle('dim', !on); }
    }
    colMesh.count = k; colMesh.visible = k > 0; colMesh.instanceMatrix.needsUpdate = true;
  }
  function clearHighlight() {
    highlightSet.clear();
    dimTarget.fill(1); glowTarget.fill(0);
    colMesh.count = 0; colMesh.visible = false;
    for (const L of labels) if (L) { L.el.classList.remove('target'); L.el.classList.remove('dim'); }
  }

  // ---- picking (analytic: ray vs hex tops, plus city volume on capitals)
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(ndcX, ndcY, camera) {
    if (!camera) return null;
    camera.updateMatrixWorld();
    ndc.set(ndcX, ndcY);
    raycaster.setFromCamera(ndc, camera);
    const o = raycaster.ray.origin, d = raycaster.ray.direction;
    let best = null, bestT = Infinity;
    for (const t of tiles) {
      if (Math.abs(d.y) > 1e-6) {
        const tt = (t.h - o.y) / d.y;
        if (tt > 0 && tt < bestT) {
          const x = o.x + d.x * tt - t.x, z = o.z + d.z * tt - t.z;
          if (inHex(x, z, TILE_R)) { bestT = tt; best = t.id; }
        }
      }
      if (t.cap && cities[t.cap]) {
        // vertical cylinder r=3.6 from t.h to t.h + city height
        const R = 3.6, hgt = cityHeight[t.cap] || 3;
        const ox = o.x - t.x, oz = o.z - t.z;
        const a = d.x * d.x + d.z * d.z, b = 2 * (ox * d.x + oz * d.z), c = ox * ox + oz * oz - R * R;
        const disc = b * b - 4 * a * c;
        if (a > 1e-9 && disc >= 0) {
          const t1 = (-b - Math.sqrt(disc)) / (2 * a);
          const y = o.y + d.y * t1;
          if (t1 > 0 && t1 < bestT && y >= t.h && y <= t.h + hgt) { bestT = t1; best = t.id; }
        }
      }
    }
    return best;
  }
  function center(regionId, target = new THREE.Vector3()) {
    const t = byId[regionId]; if (!t) return target.set(0, 0, 0);
    return target.set(t.x, t.h, t.z);
  }

  // ---- fx
  function fx(regionId, kind = 'claim') {
    const t = byId[regionId]; if (!t) return;
    const x = t.x, y = t.h, z = t.z;
    const own = ownerColorOf(t.owner);
    const col = new THREE.Color((kind === 'claim' || kind === 'absorb') && own ? own : (FX_COLORS[kind] || '#ffffff'));
    const hc = t.cap ? (cityHeight[t.cap] || 3) : 0;
    fxActive = 3;
    switch (kind) {
      case 'strike':
        spawnBeam(x, y, z, col, 1.5, 26, 0.45); spawnRing(x, y + 0.1, z, col, 7.5, 0.55); spawnRing(x, y + 0.1, z, _fxCol.set('#ffd27a'), 5, 0.9, 0.1);
        spawnShards(x, y, z, col, 60, 'burst', fxRng); break;
      case 'build':
        spawnRing(x, y + 0.1, z, col, 5, 0.8); spawnBeam(x, y, z, col, 2.2, 16 + hc, 1.2); spawnShards(x, y, z, col, 46, 'spiral', fxRng); break;
      case 'absorb':
        spawnRing(x, y + 0.1, z, col, 9, 1.2); spawnRing(x, y + 0.1, z, col, 7, 1.0, 0.2); spawnRing(x, y + 0.1, z, col, 5, 0.8, 0.4);
        spawnBeam(x, y, z, col, 4.2, 30 + hc, 1.6); spawnShards(x, y, z, col, 90, 'burst', fxRng); break;
      case 'shield':
        spawnRing(x, y + 0.1, z, col, 6.5, 1.0); spawnRing(x, y + 0.1, z, col, 5, 1.0, 0.25);
        spawnBeam(x, y, z, col, 4.4, 6 + hc, 0.8); spawnShards(x, y, z, col, 30, 'fountain', fxRng); break;
      case 'event':
        spawnBeam(x, y, z, col, 4.6, 34 + hc, 1.4); spawnRing(x, y + 0.1, z, col, 10, 1.4); spawnShards(x, y, z, col, 40, 'fountain', fxRng); break;
      case 'claim': default:
        spawnRing(x, y + 0.1, z, col, 6.5, 0.9); spawnRing(x, y + 0.1, z, col, 4.5, 0.7, 0.15);
        spawnBeam(x, y, z, col, 3.6, 12 + hc, 1.0); spawnShards(x, y, z, col, 36, 'fountain', fxRng); break;
    }
  }

  // ---- locks, shields, pacts
  function setLocked(regionId, on) { if (!byId[regionId]) return; on ? locked.add(regionId) : locked.delete(regionId); rebuildDomes(); }
  function setShield(nationId, on) { if (!nationById[nationId]) return; on ? shielded.add(nationId) : shielded.delete(nationId); rebuildDomes(); }
  function setPact(a, b, on) {
    if (!nationById[a] || !nationById[b] || a === b) return;
    const [p, q] = [a, b].sort(), key = p + '|' + q;
    let m = pactMeshes[key];
    if (!m) { if (!on) return; m = pactMeshes[key] = makePact(p, q); if (!m) return; }
    m.userData.target = on ? 1 : 0;
    if (on) m.visible = true;
  }

  // ---- update
  const _v = new THREE.Vector3();
  function update(dt = 0.016, t = 0, camera = null) {
    dt = Math.min(dt, 0.1);
    now = t;
    U.time.value = t;

    // dim + glow
    const pulse = 0.55 + 0.45 * Math.sin(t * 4.5);
    const kk = Math.min(1, dt * 6);
    for (let i = 0; i < N; i++) {
      U.dim.value[i] += (dimTarget[i] - U.dim.value[i]) * kk;
      glowCur[i] += (glowTarget[i] - glowCur[i]) * kk;
      U.glow.value[i] = glowCur[i] * (0.12 + 0.22 * pulse);
    }

    // rim sweep / boost
    for (let i = 0; i < N; i++) {
      if (sweepAnim[i] >= 0) {
        const p = (t - sweepAnim[i]) / 0.9;
        if (p >= 1) { rimSweep[i] = 1; sweepAnim[i] = -1; } else rimSweep[i] = p < 0 ? 0 : 1 - (1 - p) * (1 - p);
        rimDirty = true;
      }
      if (rimBoost[i] > 0) { rimBoost[i] = Math.max(0, rimBoost[i] - dt * 2.2); rimDirty = true; }
    }
    if (rimDirty) {
      rimGeo.attributes.aColor.needsUpdate = true; rimGeo.attributes.aSweep.needsUpdate = true; rimGeo.attributes.aBoost.needsUpdate = true;
      rimDirty = false;
    }

    // banners rising
    if (bannersAnimating) {
      let any = false;
      for (let i = 0; i < N; i++) {
        const tg = bannerTarget[i], s = bannerScale[i];
        if (Math.abs(tg - s) > 0.002) {
          bannerScale[i] = tg > s ? Math.min(tg, s + dt * 2.2) : Math.max(0, s - dt * 3);
          setBannerMatrix(i); any = true;
        }
      }
      poleMesh.instanceMatrix.needsUpdate = true; flagMesh.instanceMatrix.needsUpdate = true;
      bannersAnimating = any;
    }

    // clouds
    const span = bounds.maxX - bounds.minX + 80;
    for (let k = 0; k < CLOUDS; k++) {
      const c = cloudState[k];
      let x = c.x0 + c.v * t - (bounds.minX - 40); x = ((x % span) + span) % span + bounds.minX - 40;
      E.set(0, c.ry, 0); Q.setFromEuler(E);
      M.compose(P.set(x, c.y + Math.sin(t * 0.3 + k) * 0.3, c.z), Q, S.set(c.s, c.s, c.s));
      cloudMesh.setMatrixAt(k, M);
    }
    cloudMesh.instanceMatrix.needsUpdate = true;

    // pacts
    for (const key in pactMeshes) {
      const m = pactMeshes[key]; if (!m) continue;
      const u = m.material.uniforms.uOn;
      u.value += (m.userData.target - u.value) * Math.min(1, dt * 2.5);
      if (m.userData.target === 0 && u.value < 0.01) { u.value = 0; m.visible = false; }
    }

    // fx
    if (fxActive > 0) {
      let alive = false;
      for (let i = 0; i < RING_MAX; i++) {
        if (!ringS.on[i]) continue;
        const l = (t - ringS.t0[i]) / ringS.dur[i];
        if (l >= 1) { ringS.on[i] = 0; ringLife[i] = 0; ringMesh.setMatrixAt(i, ZERO); continue; }
        alive = true;
        if (l < 0) { ringLife[i] = 0; ringMesh.setMatrixAt(i, ZERO); continue; }
        const s = ringS.s[i] * (1 - (1 - l) * (1 - l) * (1 - l)) + 0.3;
        M.makeScale(s, 1, s); M.setPosition(ringS.x[i], ringS.y[i], ringS.z[i]);
        ringMesh.setMatrixAt(i, M); ringLife[i] = Math.max(0.001, l);
      }
      for (let i = 0; i < BEAM_MAX; i++) {
        if (!beamS.on[i]) continue;
        const l = (t - beamS.t0[i]) / beamS.dur[i];
        if (l >= 1) { beamS.on[i] = 0; beamLife[i] = 0; beamMesh.setMatrixAt(i, ZERO); continue; }
        alive = true;
        if (l < 0) { beamLife[i] = 0; beamMesh.setMatrixAt(i, ZERO); continue; }
        const r = beamS.r[i] * (0.6 + 0.4 * Math.min(1, l * 5));
        M.makeScale(r, beamS.h[i], r); M.setPosition(beamS.x[i], beamS.y[i], beamS.z[i]);
        beamMesh.setMatrixAt(i, M); beamLife[i] = Math.max(0.001, l);
      }
      for (let i = 0; i < SHARD_MAX; i++) {
        if (!sh.on[i]) continue;
        sh.life[i] += dt;
        const l = sh.life[i] / sh.max[i];
        if (l >= 1) { sh.on[i] = 0; shardMesh.setMatrixAt(i, ZERO); continue; }
        alive = true;
        const o = i * 3;
        if (sh.swirl[i]) {
          const a = sh.swirl[i] * dt, ca = Math.cos(a), sa = Math.sin(a), vx = sh.v[o], vz = sh.v[o + 2];
          sh.v[o] = vx * ca - vz * sa; sh.v[o + 2] = vx * sa + vz * ca;
        }
        sh.v[o + 1] -= sh.g[i] * dt;
        sh.p[o] += sh.v[o] * dt; sh.p[o + 1] += sh.v[o + 1] * dt; sh.p[o + 2] += sh.v[o + 2] * dt;
        const s = sh.s[i] * (1 - l * l);
        E.set(sh.spin[i] * sh.life[i], sh.spin[i] * 0.7 * sh.life[i], 0); Q.setFromEuler(E);
        M.compose(P.set(sh.p[o], sh.p[o + 1], sh.p[o + 2]), Q, S.set(s, s, s));
        shardMesh.setMatrixAt(i, M);
      }
      ringMesh.instanceMatrix.needsUpdate = true; ringGeo.attributes.aLife.needsUpdate = true;
      beamMesh.instanceMatrix.needsUpdate = true; beamGeo.attributes.aLife.needsUpdate = true;
      shardMesh.instanceMatrix.needsUpdate = true;
      ringMesh.visible = beamMesh.visible = shardMesh.visible = alive;
      if (!alive) fxActive--; // linger a couple of frames so the last clears render
    }

    // cities
    for (const nid in cities) cities[nid].update(dt, t);

    // labels + zoom-based cloud fade
    if (camera) {
      let ppu = 10;
      const h = canDOM ? (labelRoot.clientHeight || 1) : 800, w = canDOM ? (labelRoot.clientWidth || 1) : 1200;
      if (camera.isOrthographicCamera) ppu = h * camera.zoom / Math.max(1e-6, camera.top - camera.bottom);
      cloudMat.opacity = 0.78 * clamp(1.7 - ppu / 16, 0.12, 1);
      if (canDOM) {
        camera.updateMatrixWorld();
        const sc = clamp(ppu / 11, 0.6, 1.5);
        for (const tl of tiles) {
          const L = labels[tl.i];
          _v.set(tl.x, tl.h + (tl.cap ? 0.3 : 0.1), tl.z + (tl.cap ? LABEL_DZ + 1.2 : LABEL_DZ)).project(camera);
          const vis = _v.x > -1.15 && _v.x < 1.15 && _v.y > -1.15 && _v.y < 1.15 && _v.z < 1;
          if (vis !== L.vis) { L.el.style.display = vis ? '' : 'none'; L.vis = vis; }
          if (!vis) continue;
          const px = (_v.x * 0.5 + 0.5) * w, py = (-_v.y * 0.5 + 0.5) * h;
          if (Math.abs(px - L.x) > 0.4 || Math.abs(py - L.y) > 0.4 || Math.abs(sc - L.s) > 0.01) {
            L.x = px; L.y = py; L.s = sc;
            L.el.style.transform = `translate3d(${px.toFixed(1)}px,${py.toFixed(1)}px,0) translate(-50%,-50%) scale(${sc.toFixed(3)})`;
          }
        }
      }
    }
  }

  // ---- init: capitals owned by their nation, tier-1 cities
  for (const t of tiles) setOwner(t.id, t.cap || null, false);
  for (const nid of Object.keys(capTile)) setCapital(nid, 1, {});
  rebuildDomes();

  function dispose() {
    scene.remove(group);
    for (const d of disposables) d.dispose && d.dispose();
    for (const k in pactMeshes) { const m = pactMeshes[k]; if (m) { m.geometry.dispose(); m.material.dispose(); } }
    for (const nid in cities) cities[nid].group.traverse(o => {
      o.geometry?.dispose();
      const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => x.dispose());
    });
    group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
    for (const L of labels) L?.el.remove();
    if (scene.background && disposables.includes(scene.background)) scene.background = null;
  }

  return {
    group, bounds,
    setOwner, setCapital, highlight, clearHighlight, pick, center, fx,
    setLocked, setShield, setPact, update, dispose,
    regionIds: tiles.map(t => t.id),
  };
}
