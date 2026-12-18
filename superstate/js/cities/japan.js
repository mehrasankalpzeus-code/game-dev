// Neo-Kyoto Union: procedural cyberpunk capital (rainy neon megacity at dusk).
// Contract: buildCity(tier 1..5, opts) -> { group, update(dt, t) }. See CONTRACTS.md.
// Tier 1 reads as a modest present-day city (concrete blocks, houses, a station tower, a shrine);
// every tier adds density, height and neon; tier 5 is a hologram-crowned arcology ~8.7 tall.
// Everything is invented: glyphs are made-up katakana-like strokes, no real brands, logos or people.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const HAS_DOM = typeof document !== 'undefined';
const PINK = 0xff3d9a, CYAN = 0x29e7ff, VIOLET = 0x9b6bff, WARM = 0xffa64d;

// ---------- layout constants ----------
const P = 0.7;           // lot pitch
const LS = 0.58;         // lot size
const TA = 1.4;          // maglev loop half side (runs over the avenues around the hero block)
const TRC = 0.5;         // loop corner radius
const TS = 2 * (TA - TRC), TARC = Math.PI * TRC / 2, TPIECE = TS + TARC, TL = 4 * TPIECE;
const TRACK_Y = 1.72;    // top of the maglev beam

// ---------- window texture layout (emissive map shared by every solid) ----------
const WT_W = 256, WT_H = 512, STRIPE_PX = 64, FLOORS_TEX = 32, FLOOR_H = 0.105;
const DARK_U = 60 / WT_W, DARK_V = 0.5;   // black margin column: roofs and props sample this
const stripeU = s => [(s * STRIPE_PX + 1) / WT_W, (s * STRIPE_PX + 50) / WT_W];

const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];          // +z, +x, -z, -x
const DIR_RY = [0, Math.PI / 2, Math.PI, -Math.PI / 2];   // yaw that turns local +z to that dir

const CONCRETE = [0x8e8a84, 0x9c968c, 0x7d838b, 0xaaa294, 0x6f757e, 0x8a8f96];
const HOUSE = [0xc8bfae, 0xa9b0b4, 0xbca88f, 0xd3cbbd, 0x9c958a];
const ROOF = [0x3a414f, 0x5b3b35, 0x2e3a40, 0x4a4a52];
const MID = [0x4b515e, 0x5a616e, 0x3f4552, 0x535866];
const DARK = [0x1b2234, 0x222a3e, 0x171c29, 0x2a2f42, 0x1f2739, 0x261f36];
const GLASS = [0x13223a, 0x1a2a44, 0x0f1b2e, 0x20203f];
const AWNING = [0xa8323a, 0x2f5f8a, 0xc9822a, 0x3a7a5a, 0x7a3a8a];
const BLOSSOM = [0xffb7d0, 0xff9fc4, 0xffd0e2, 0xf78fb8];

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
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

// Build-time transform: scale, then roll/pitch, then yaw, then move.
function T(g, x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
  return g.applyMatrix4(_m);
}

function geoFrom(pos, nor, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

// Box with base at y = 0, no bottom face. stripe >= 0 maps the window texture onto the sides
// (wide faces are split so windows keep a sensible size); otherwise everything samples black.
function boxGeo(w, h, d, stripe = -1, voff = 0) {
  const pos = [], nor = [], uv = [];
  const hw = w / 2, hd = d / 2;
  let u0 = DARK_U, u1 = DARK_U, v0 = DARK_V, v1 = DARK_V;
  if (stripe >= 0) { [u0, u1] = stripeU(stripe); v0 = voff; v1 = voff + h / FLOOR_H / FLOORS_TEX; }
  const sides = [[-hw, hd, hw, hd, 0, 1, w], [hw, hd, hw, -hd, 1, 0, d], [hw, -hd, -hw, -hd, 0, -1, w], [-hw, -hd, -hw, hd, -1, 0, d]];
  for (const [x0, z0, x1, z1, nx, nz, len] of sides) {
    const n = stripe >= 0 ? Math.max(1, Math.round(len / 0.42)) : 1;
    for (let k = 0; k < n; k++) {
      const ax = lerp(x0, x1, k / n), az = lerp(z0, z1, k / n), bx = lerp(x0, x1, (k + 1) / n), bz = lerp(z0, z1, (k + 1) / n);
      pos.push(ax, 0, az, bx, 0, bz, bx, h, bz, ax, 0, az, bx, h, bz, ax, h, az);
      for (let i = 0; i < 6; i++) nor.push(nx, 0, nz);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    }
  }
  pos.push(-hw, h, hd, hw, h, hd, hw, h, -hd, -hw, h, hd, hw, h, -hd, -hw, h, -hd);
  for (let i = 0; i < 6; i++) { nor.push(0, 1, 0); uv.push(DARK_U, DARK_V); }
  const g = geoFrom(pos, nor, uv);
  g.userData.keepUV = stripe >= 0;
  return g;
}

// Quad centred on the origin in the XY plane, facing +z, with its own UV rectangle.
function quadGeo(w, h, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
  const x = w / 2, y = h / 2;
  const g = geoFrom(
    [-x, -y, 0, x, -y, 0, x, y, 0, -x, -y, 0, x, y, 0, -x, y, 0],
    [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    [u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1]);
  g.userData.keepUV = true;
  return g;
}
// Flat quad on the ground (faces up), len along local z.
function groundQuad(w, len) { return quadGeo(w, len).rotateX(-Math.PI / 2); }

// Gable roof: ridge along local x, base at y = 0.
function prismGeo(len, dep, h) {
  const L = len / 2, D = dep / 2;
  const pos = [
    -L, 0, D, L, 0, D, L, h, 0, -L, 0, D, L, h, 0, -L, h, 0,
    L, 0, -D, -L, 0, -D, -L, h, 0, L, 0, -D, -L, h, 0, L, h, 0,
    L, 0, D, L, 0, -D, L, h, 0,
    -L, 0, -D, -L, 0, D, -L, h, 0,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 2).fill(0.5), 2));
  return g;
}

// Square frustum, base at y = 0, half widths hb (bottom) / ht (top).
function frustumGeo(hb, ht, h) {
  return new THREE.CylinderGeometry(ht * Math.SQRT2, hb * Math.SQRT2, h, 4, 1).rotateY(Math.PI / 4).translate(0, h / 2, 0);
}

// Faceted tower with the window texture mapped per facet.
function windowCyl(rt, rb, h, seg, stripe, voff) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, false).toNonIndexed();
  g.translate(0, h / 2, 0);
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  const [u0, u1] = stripeU(stripe);
  for (let t = 0; t < pos.count; t += 3) {
    if (Math.abs(nor.getY(t)) > 0.99) { for (let v = t; v < t + 3; v++) uv.setXY(v, DARK_U, DARK_V); continue; }
    const k = Math.floor(Math.min(uv.getX(t), uv.getX(t + 1), uv.getX(t + 2)) * seg + 1e-4);
    for (let v = t; v < t + 3; v++) uv.setXY(v, u0 + (uv.getX(v) * seg - k) * (u1 - u0), voff + pos.getY(v) / FLOOR_H / FLOORS_TEX);
  }
  g.rotateY(Math.PI / seg);
  g.userData.keepUV = true;
  return g;
}

// Normalise any geometry to non-indexed position/normal/uv/color so a batch can merge.
function prepare(src, color) {
  const keep = !!src.userData.keepUV;
  const g = src.index ? src.toNonIndexed() : src;
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.attributes.position);
  out.setAttribute('normal', g.attributes.normal);
  if (keep && g.attributes.uv) out.setAttribute('uv', g.attributes.uv);
  else {
    const a = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { a[i * 2] = DARK_U; a[i * 2 + 1] = DARK_V; }
    out.setAttribute('uv', new THREE.BufferAttribute(a, 2));
  }
  _c.set(color);
  const ca = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { ca[i * 3] = _c.r; ca[i * 3 + 1] = _c.g; ca[i * 3 + 2] = _c.b; }
  out.setAttribute('color', new THREE.BufferAttribute(ca, 3));
  return out;
}

// ---------- canvas textures (browser only; cached, generated from a fixed seed) ----------
let TEX;
function glyph(ctx, x, y, s, R) {
  ctx.lineWidth = Math.max(2, s * 0.12);
  ctx.lineCap = 'square'; ctx.lineJoin = 'miter';
  ctx.beginPath();
  const L = (a, b, c, d) => { ctx.moveTo(x + a * s, y + b * s); ctx.lineTo(x + c * s, y + d * s); };
  const n = 2 + Math.floor(R() * 3);
  for (let k = 0; k < n; k++) {
    switch (Math.floor(R() * 7)) {
      case 0: { const yy = [0.2, 0.5, 0.8][Math.floor(R() * 3)]; L(0.15, yy, 0.85, yy); break; }
      case 1: { const xx = [0.3, 0.5, 0.7][Math.floor(R() * 3)]; L(xx, 0.15, xx, 0.85); break; }
      case 2: L(0.78, 0.18, 0.22, 0.85); break;
      case 3: ctx.moveTo(x + 0.2 * s, y + 0.25 * s); ctx.lineTo(x + 0.8 * s, y + 0.25 * s); ctx.lineTo(x + 0.45 * s, y + 0.85 * s); break;
      case 4: L(0.3, 0.3, 0.45, 0.48); break;
      case 5: ctx.moveTo(x + 0.3 * s, y + 0.18 * s); ctx.lineTo(x + 0.3 * s, y + 0.82 * s); ctx.lineTo(x + 0.82 * s, y + 0.82 * s); break;
      default: L(0.25, 0.2, 0.75, 0.6);
    }
  }
  ctx.stroke();
}
function glyphRow(ctx, x, y, s, n, gap, color, R, glow = 0) {
  ctx.strokeStyle = color; ctx.shadowColor = color; ctx.shadowBlur = glow;
  for (let i = 0; i < n; i++) glyph(ctx, x + i * (s + gap), y, s, R);
  ctx.shadowBlur = 0;
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function canvasTex(c, wrapT = THREE.ClampToEdgeWrapping) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = wrapT;
  t.anisotropy = 4;
  return t;
}

function makeWindowTex() {
  const c = canvas(WT_W, WT_H), x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, WT_W, WT_H);
  const R = mulberry32(911);
  const pal = [
    { p: 0.55, cols: ['#ffd59a', '#ffc878', '#fff0d0'] },              // warm office
    { p: 0.62, cols: ['#cfefff', '#a8e4ff', '#ffffff', '#8fd8ff'] },   // cool office
    { p: 0.5, cols: ['#ff6fb5', '#5ff0ff', '#c9a6ff', '#ffffff'] },    // neon tower
    { p: 0.38, cols: ['#ffcf8f', '#ffb870', '#ffe2b0'] },              // residential
  ];
  for (let s = 0; s < 4; s++) for (let f = 0; f < FLOORS_TEX; f++) {
    const rowLit = R() < 0.86;
    for (let k = 0; k < 6; k++) {
      const lit = rowLit && R() < pal[s].p;
      x.globalAlpha = lit ? 0.6 + R() * 0.4 : 1;
      x.fillStyle = lit ? pal[s].cols[Math.floor(R() * pal[s].cols.length)] : '#0c1524';
      x.fillRect(s * STRIPE_PX + 2 + k * 8, f * 16 + 3, 5, 9);
    }
    x.globalAlpha = 1;
    if (s === 2 && R() < 0.14) { x.fillStyle = R() < 0.5 ? '#ff3d9a' : '#29e7ff'; x.fillRect(s * STRIPE_PX + 2, f * 16 + 13, 45, 2); }
  }
  // keep the margin columns pure black
  x.fillStyle = '#000';
  for (let s = 0; s < 4; s++) x.fillRect(s * STRIPE_PX + 50, 0, 14, WT_H);
  return canvasTex(c, THREE.RepeatWrapping);
}

function makeAtlasTex() {
  const W = 256, H = 128, c = canvas(512, 512), x = c.getContext('2d');
  const R = mulberry32(4242);
  const bgs = [['#ff2d8f', '#6a0840'], ['#06131e', '#0b2c3d'], ['#ffb21f', '#ff5a00'], ['#3a1a8a', '#090933'],
    ['#19d6ff', '#0a4f8a'], ['#0b0b0b', '#2a0a14'], ['#ff4fa8', '#5a2aff'], ['#020a08', '#06261d']];
  const borders = ['#29e7ff', '#ff3d9a', '#ffffff', '#ff3d9a', '#ff3d9a', '#ff2a2a', '#29e7ff', '#3dffb0'];
  for (let k = 0; k < 8; k++) {
    const px = (k % 2) * W, py = Math.floor(k / 2) * H;
    x.save(); x.translate(px, py);
    const gr = x.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, bgs[k][0]); gr.addColorStop(1, bgs[k][1]);
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    x.strokeStyle = borders[k]; x.lineWidth = 6; x.shadowColor = borders[k]; x.shadowBlur = 8;
    x.strokeRect(7, 7, W - 14, H - 14); x.shadowBlur = 0;
    switch (k) {
      case 0: glyphRow(x, 22, 26, 46, 4, 10, '#ffffff', R, 6); glyphRow(x, 30, 86, 18, 8, 6, '#29e7ff', R); break;
      case 1:
        glyphRow(x, 20, 20, 34, 4, 6, '#29e7ff', R, 8); glyphRow(x, 20, 70, 34, 4, 6, '#29e7ff', R, 8);
        x.fillStyle = '#ff3d9a'; x.shadowColor = '#ff3d9a'; x.shadowBlur = 12;
        x.beginPath(); x.arc(208, 64, 30, 0, Math.PI * 2); x.fill(); x.shadowBlur = 0; break;
      case 2:
        glyphRow(x, 26, 18, 56, 3, 18, '#2a0800', R);
        x.fillStyle = '#c8102e'; x.fillRect(14, 92, W - 28, 20); glyphRow(x, 30, 94, 16, 9, 7, '#ffffff', R); break;
      case 3: {
        x.fillStyle = '#ffd6ea'; x.shadowColor = '#ff6fb5'; x.shadowBlur = 14;
        x.beginPath(); x.ellipse(82, 64, 46, 20, -0.2, 0, Math.PI * 2); x.fill();
        x.beginPath(); x.moveTo(124, 52); x.lineTo(150, 34); x.lineTo(146, 80); x.closePath(); x.fill();
        x.fillStyle = '#ff5a3c'; x.beginPath(); x.ellipse(70, 60, 14, 8, -0.2, 0, Math.PI * 2); x.fill(); x.shadowBlur = 0;
        glyphRow(x, 170, 20, 28, 2, 8, '#ffffff', R, 6); glyphRow(x, 170, 70, 28, 2, 8, '#ffffff', R, 6); break;
      }
      case 4:
        glyphRow(x, 20, 30, 44, 3, 10, '#04121c', R);
        x.fillStyle = '#ff3d9a'; x.beginPath(); x.moveTo(210, 30); x.lineTo(236, 64); x.lineTo(210, 98); x.lineTo(184, 64); x.closePath(); x.fill(); break;
      case 5:
        x.fillStyle = 'rgba(255,42,42,0.35)';
        for (let i = -4; i < 16; i++) { x.beginPath(); x.moveTo(i * 22, H); x.lineTo(i * 22 + 11, H); x.lineTo(i * 22 + 60, 0); x.lineTo(i * 22 + 49, 0); x.fill(); }
        glyphRow(x, 24, 20, 58, 2, 14, '#ff2a2a', R, 10); glyphRow(x, 160, 30, 20, 3, 6, '#ffffff', R); glyphRow(x, 160, 72, 20, 3, 6, '#ffffff', R); break;
      case 6:
        glyphRow(x, 24, 34, 40, 4, 12, '#ffffff', R, 6);
        x.strokeStyle = '#29e7ff'; x.lineWidth = 5;
        for (let i = 0; i < 6; i++) { x.beginPath(); x.moveTo(30 + i * 34, 92); x.lineTo(44 + i * 34, 104); x.lineTo(30 + i * 34, 116); x.stroke(); } break;
      default:
        for (let col = 0; col < 11; col++) for (let row = 0; row < 5; row++) if (R() < 0.75) glyphRow(x, 18 + col * 20, 14 + row * 21, 14, 1, 0, row === 4 ? '#ffffff' : '#3dffb0', R, 4);
    }
    x.restore();
  }
  return canvasTex(c);
}

function makeBannerTex() {
  const c = canvas(256, 512), x = c.getContext('2d');
  const R = mulberry32(777);
  const bg = ['#ff2d8f', '#19d6ff', '#ffb21f', '#f4f1ec'], fg = ['#ffffff', '#03111c', '#2a0a00', '#d0103a'];
  for (let k = 0; k < 4; k++) {
    x.fillStyle = bg[k]; x.fillRect(k * 64, 0, 64, 512);
    x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(k * 64, 0, 3, 512); x.fillRect(k * 64 + 61, 0, 3, 512);
    for (let g = 0; g < 8; g++) glyphRow(x, k * 64 + 11, g * 64 + 10, 42, 1, 0, fg[k], R, k === 0 ? 6 : 0);
  }
  return canvasTex(c, THREE.RepeatWrapping);
}

function getTextures() {
  if (TEX !== undefined) return TEX;
  if (!HAS_DOM) { TEX = null; return TEX; }
  try { TEX = { windows: makeWindowTex(), atlas: makeAtlasTex(), banner: makeBannerTex() }; } catch (err) { TEX = null; }
  return TEX;
}

function makeMaterials(tex) {
  const std = o => new THREE.MeshStandardMaterial(Object.assign({ flatShading: true }, o));
  const neon = (c, i) => std({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.4, metalness: 0 });
  const add = (c, o = {}) => new THREE.MeshBasicMaterial(Object.assign({
    color: new THREE.Color(c).multiplyScalar(1.8), transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }, o));
  return {
    ground: std({ vertexColors: true, roughness: 0.3, metalness: 0.45 }),
    solid: tex
      ? std({ vertexColors: true, roughness: 0.62, metalness: 0.22, emissive: 0xffffff, emissiveMap: tex.windows, emissiveIntensity: 1.2 })
      : std({ vertexColors: true, roughness: 0.62, metalness: 0.22 }),
    glass: std({ vertexColors: true, roughness: 0.18, metalness: 0.6 }),
    pink: neon(PINK, 3.0), cyan: neon(CYAN, 3.0), violet: neon(VIOLET, 2.6), warm: neon(WARM, 2.0), blink: neon(0xff2a2a, 3),
    blossom: std({ vertexColors: true, roughness: 0.85, emissive: 0xff5fa8, emissiveIntensity: 0.28 }),
    board: tex ? std({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex.atlas, emissiveIntensity: 2.3, roughness: 0.5 }) : neon(0xff7ac0, 2.3),
    banner: tex ? std({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex.banner, emissiveIntensity: 2.1, roughness: 0.5, side: THREE.DoubleSide }) : neon(0x7af3ff, 2.1),
    refl: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }),
    train: std({ color: 0xe6eaf2, roughness: 0.3, metalness: 0.45 }),
    car: std({ color: 0x2b3040, roughness: 0.35, metalness: 0.6 }),
    light: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    holo: add(CYAN, { opacity: 0.7 }),
    holoBand: tex ? add(0xffffff, { map: tex.banner, opacity: 0.55, color: new THREE.Color(1.3, 0.9, 1.5) }) : add(PINK, { opacity: 0.45 }),
    koi: add(0xffffff, { opacity: 0.85, color: new THREE.Color(1, 1, 1) }),
    rain: new THREE.LineBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.22, depthWrite: false }),
  };
}

// Point and tangent on the maglev loop (rounded square over the avenues). Writes into o.
function trackAt(s, o) {
  s %= TL; if (s < 0) s += TL;
  let q = Math.floor(s / TPIECE); const u = s - q * TPIECE; q &= 3;
  const th = q * Math.PI / 2, c = Math.cos(th), sn = Math.sin(th);
  let lx, lz, ltx, ltz;
  if (u < TS) { lx = TA; lz = -(TA - TRC) + u; ltx = 0; ltz = 1; }
  else { const ph = (u - TS) / TRC; lx = TA - TRC + TRC * Math.cos(ph); lz = TA - TRC + TRC * Math.sin(ph); ltx = -Math.sin(ph); ltz = Math.cos(ph); }
  o.x = lx * c - lz * sn; o.z = lx * sn + lz * c;
  o.tx = ltx * c - ltz * sn; o.tz = ltx * sn + ltz * c;
  o.straight = u < TS;
  return o;
}

// =====================================================================================
export function buildCity(tier, opts = {}) {
  const TIER = Math.max(1, Math.min(5, Math.round(tier || 1)));
  const rng = mulberry32((opts.seed ?? 0x5EC7) >>> 0);
  const tex = getTextures();
  const M = makeMaterials(tex);
  const group = new THREE.Group();
  group.name = 'city-japan';

  const B = { ground: [], solid: [], glass: [], pink: [], cyan: [], violet: [], warm: [], blink: [], blossom: [], board: [], banner: [], refl: [] };
  // Every generator always runs (same RNG stream for every tier); put() only keeps pieces whose tier tag fits.
  const put = (name, g, tag, color = 0xffffff) => { if (tag <= TIER) B[name].push(prepare(g, color)); else g.dispose(); };
  const pick = a => a[Math.floor(rng() * a.length)];
  const shade = (hex, f) => new THREE.Color(hex).multiplyScalar(f);
  const NEONS = ['pink', 'cyan'];
  const NEON_HEX = { pink: PINK, cyan: CYAN, violet: VIOLET, warm: WARM };

  // ---------- reusable pieces ----------
  const face = (b, dir) => {
    const [nx, nz] = DIRS[dir], dist = nx ? b.w / 2 : b.d / 2;
    return { fx: b.x + nx * dist, fz: b.z + nz * dist, nx, nz, tx: nz, tz: -nx, half: nx ? b.d / 2 : b.w / 2, ry: DIR_RY[dir] };
  };
  // geometry built in a face's local frame (x = along the wall, y = up, z = outward)
  const onFace = (g, F, lat, y, out) => T(g.translate(lat, y, out), F.fx, 0, F.fz, F.ry);
  const refl = (x, z, ry, w, len, hex, f, tag) => put('refl', T(groundQuad(w, len), x, 0.058, z, ry), tag, shade(hex, f));

  const ring = (x, z, w, d, y, name, tag) => {
    put(name, T(boxGeo(w + 0.03, 0.026, 0.022), x, y, z + d / 2 + 0.006), tag);
    put(name, T(boxGeo(w + 0.03, 0.026, 0.022), x, y, z - d / 2 - 0.006), tag);
    put(name, T(boxGeo(0.022, 0.026, d + 0.008), x + w / 2 + 0.006, y, z), tag);
    put(name, T(boxGeo(0.022, 0.026, d + 0.008), x - w / 2 - 0.006, y, z), tag);
  };
  const cornerStrip = (x, z, w, d, corner, y0, len, name, tag) => {
    const sx = corner & 1 ? 1 : -1, sz = corner & 2 ? 1 : -1;
    put(name, T(boxGeo(0.024, len, 0.024), x + sx * (w / 2 + 0.002), y0, z + sz * (d / 2 + 0.002)), tag);
  };
  const blinkTip = (x, y, z, tag) => put('blink', T(boxGeo(0.026, 0.026, 0.026), x, y, z), tag);
  const antenna = (x, y, z, h, tag) => {
    put('solid', T(new THREE.CylinderGeometry(0.006, 0.011, h, 4).translate(0, h / 2, 0), x, y, z), tag, 0x6a707a);
    blinkTip(x, y + h, z, tag);
  };
  const storefront = (b, dir, tag) => {
    const F = face(b, dir), w = F.half * 2 * 0.86;
    put('warm', onFace(boxGeo(w, 0.07, 0.012), F, 0, 0.06, 0.006), tag);
    put('solid', onFace(boxGeo(w, 0.018, 0.05), F, 0, 0.15, 0.025), tag, pick(AWNING));
    refl(F.fx + F.nx * 0.16, F.fz + F.nz * 0.16, F.ry, w * 0.8, 0.22, WARM, 0.35, tag);
  };
  const panelUV = p => { const col = p % 2, row = p >> 1; return [col * 0.5 + 0.004, 1 - (row + 1) * 0.25 + 0.004, col * 0.5 + 0.496, 1 - row * 0.25 - 0.004]; };
  const flushBoard = (b, dir, lat, y, w, tag, open) => {
    const F = face(b, dir), h = w / 2, [u0, v0, u1, v1] = panelUV(Math.floor(rng() * 8));
    put('solid', onFace(boxGeo(w + 0.03, h + 0.03, 0.012), F, lat, y - h / 2 - 0.015, 0), tag, 0x1a1d24);
    put('board', onFace(quadGeo(w, h, u0, v0, u1, v1), F, lat, y, 0.0135), tag);
    if (open && y < 2.2) refl(F.fx + F.nx * 0.3 + F.tx * lat, F.fz + F.nz * 0.3 + F.tz * lat, F.ry, w * 0.7, 0.4, pick([PINK, CYAN]), 0.4, tag);
  };
  const bannerUV = (col, w, h) => { const v0 = rng(); return [(col * 64 + 4) / 256, v0, (col * 64 + 60) / 256, v0 + h / (w * 8)]; };
  const sideSign = (b, dir, lat, y0, hs, tag, open) => {
    const F = face(b, dir), col = Math.floor(rng() * 4);
    put('solid', onFace(boxGeo(0.02, hs + 0.02, 0.13), F, lat, y0 - 0.01, 0.068), tag, 0x20232c);
    const [u0, v0, u1, v1] = bannerUV(col, 0.11, hs);
    put('banner', onFace(quadGeo(0.11, hs, u0, v0, u1, v1).rotateY(Math.PI / 2), F, lat + 0.0115, y0 + hs / 2, 0.068), tag);
    put('banner', onFace(quadGeo(0.11, hs, u0, v0, u1, v1).rotateY(-Math.PI / 2), F, lat - 0.0115, y0 + hs / 2, 0.068), tag);
    if (open) refl(F.fx + F.nx * 0.28 + F.tx * lat, F.fz + F.nz * 0.28 + F.tz * lat, F.ry, 0.06, 0.34, [PINK, CYAN, WARM, 0xffffff][col], 0.45, tag);
  };
  const roofBoard = (x, y, z, w, dir, tag) => {
    const F = { fx: x, fz: z, ry: DIR_RY[dir] }, h = w / 2;
    put('solid', onFace(boxGeo(0.02, 0.1, 0.02), F, -w * 0.35, 0, 0), tag, 0x2a2e36);
    put('solid', onFace(boxGeo(0.02, 0.1, 0.02), F, w * 0.35, 0, 0), tag, 0x2a2e36);
    put('solid', onFace(boxGeo(w + 0.03, h + 0.03, 0.02), F, 0, 0.085, -0.01), tag, 0x1a1d24);
    let [u0, v0, u1, v1] = panelUV(Math.floor(rng() * 8));
    put('board', onFace(quadGeo(w, h, u0, v0, u1, v1), F, 0, 0.1 + h / 2, 0.0015), tag);
    [u0, v0, u1, v1] = panelUV(Math.floor(rng() * 8));
    put('board', onFace(quadGeo(w, h, u0, v0, u1, v1).rotateY(Math.PI), F, 0, 0.1 + h / 2, -0.0215), tag);
  };
  const roofClutter = (x, y, z, w, d, tag, old) => {
    const n = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const s = 0.05 + rng() * 0.05;
      put('solid', T(boxGeo(s, 0.035 + rng() * 0.03, s * 0.8), x + (rng() - 0.5) * (w - 0.14), y, z + (rng() - 0.5) * (d - 0.14)), tag, 0x6b7079);
    }
    if (old && rng() < 0.45) put('solid', T(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 7).translate(0, 0.075, 0), x + (rng() - 0.5) * (w - 0.16), y, z + (rng() - 0.5) * (d - 0.16)), tag, 0x7d8188);
    put('solid', T(boxGeo(w + 0.012, 0.025, d + 0.012), x, y - 0.005, z), tag, 0x40444c);
  };
  const helipad = (x, y, z, r, tag) => {
    put('solid', T(new THREE.CylinderGeometry(r, r, 0.03, 12).translate(0, 0.015, 0), x, y, z), tag, 0x353a46);
    put('cyan', T(new THREE.TorusGeometry(r * 0.8, 0.008, 3, 16), x, y + 0.034, z, 0, Math.PI / 2), tag);
    put('solid', T(boxGeo(0.016, 0.006, r * 0.8), x - r * 0.2, y + 0.03, z), tag, 0xd8d8d8);
    put('solid', T(boxGeo(0.016, 0.006, r * 0.8), x + r * 0.2, y + 0.03, z), tag, 0xd8d8d8);
    put('solid', T(boxGeo(r * 0.4, 0.006, 0.016), x, y + 0.03, z), tag, 0xd8d8d8);
  };
  const cherry = (x, z, s, tag) => {
    put('solid', T(new THREE.CylinderGeometry(0.018 * s, 0.028 * s, 0.24 * s, 5).translate(0, 0.12 * s, 0), x, 0, z), tag, 0x4a2e26);
    for (let i = 0; i < 3; i++) {
      const a = rng() * Math.PI * 2, rr = i ? 0.07 * s : 0;
      put('blossom', T(new THREE.IcosahedronGeometry((0.1 + rng() * 0.03) * s, 0), x + Math.cos(a) * rr, (0.27 + rng() * 0.05) * s, z + Math.sin(a) * rr, rng() * 3, 0, 0, 1, 0.78, 1), tag, pick(BLOSSOM));
    }
  };
  const torii = (x, z, ry, s, tag, neonName) => {
    const F = { fx: x, fz: z, ry };
    const red = neonName || 'solid', blk = neonName || 'solid';
    const ph = 0.5 * s, sp = 0.21 * s;
    for (const sx of [-1, 1]) put(red, onFace(new THREE.CylinderGeometry(0.026 * s, 0.032 * s, ph, 8).translate(0, ph / 2, 0), F, sx * sp, 0, 0), tag, 0xd8261c);
    put(blk, onFace(boxGeo(0.64 * s, 0.045 * s, 0.075 * s), F, 0, ph, 0), tag, 0x16161a);
    for (const sx of [-1, 1]) put(blk, onFace(boxGeo(0.09 * s, 0.035 * s, 0.075 * s).rotateZ(sx * 0.28), F, sx * 0.31 * s, ph + 0.03 * s, 0), tag, 0x16161a);
    put(red, onFace(boxGeo(0.58 * s, 0.03 * s, 0.06 * s), F, 0, ph - 0.03 * s, 0), tag, 0xd8261c);
    put(red, onFace(boxGeo(0.52 * s, 0.03 * s, 0.045 * s), F, 0, ph * 0.74, 0), tag, 0xd8261c);
    put(red, onFace(boxGeo(0.04 * s, ph * 0.2, 0.035 * s), F, 0, ph * 0.77, 0), tag, 0xd8261c);
  };

  // ---------- ground ----------
  put('ground', new THREE.CylinderGeometry(4.22, 4.22, 0.02, 48).translate(0, 0.01, 0), 1, 0x15181f);
  put('ground', boxGeo(1.98, 0.025, 1.98), 1, 0x3c4049);                         // hero plaza
  for (const sgn of [-1, 1]) for (const ax of [0, 1]) {                           // avenue lane dashes
    const zmax = Math.sqrt(4.0 * 4.0 - TA * TA);
    for (const off of [-0.29, 0.29]) for (let u = -zmax + 0.1; u < zmax - 0.1; u += 0.26) {
      if (Math.abs(Math.abs(u) - TA) < 0.45) continue;
      const g = groundQuad(ax ? 0.12 : 0.012, ax ? 0.012 : 0.12);
      put('ground', ax ? T(g, u, 0.022, sgn * TA + off) : T(g, sgn * TA + off, 0.022, u), 1, 0xa9aaa4);
    }
  }
  for (const X of [-TA, TA]) for (const Z of [-TA, TA]) {                         // zebra crossings
    for (let k = -5; k <= 5; k++) {
      const o = k * 0.068;
      put('ground', T(groundQuad(0.036, 0.13), X + o, 0.022, Z + 0.5), 1, 0xd4d4cc);
      put('ground', T(groundQuad(0.036, 0.13), X + o, 0.022, Z - 0.5), 1, 0xd4d4cc);
      put('ground', T(groundQuad(0.13, 0.036), X + 0.5, 0.022, Z + o), 1, 0xd4d4cc);
      put('ground', T(groundQuad(0.13, 0.036), X - 0.5, 0.022, Z + o), 1, 0xd4d4cc);
    }
  }
  for (let k = -4; k <= 4; k++) for (const sg of [-1, 1]) {                       // scramble diagonals at the front crossing
    put('ground', T(groundQuad(0.034, 0.11), TA + k * 0.066, 0.023, TA + sg * k * 0.066, sg * Math.PI / 4), 1, 0xd4d4cc);
  }

  // ---------- lots ----------
  const key = (i, j) => i + ',' + j;
  const PARK = new Set(['3,3', '4,3', '3,4']);
  const lots = [], lotSet = new Set();
  for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
    if (Math.abs(i) === 2 || Math.abs(j) === 2) continue;
    if (Math.abs(i) <= 1 && Math.abs(j) <= 1) continue;
    if (PARK.has(key(i, j))) continue;
    const cx = i * P, cz = j * P;
    if (Math.hypot(Math.abs(cx) + LS / 2, Math.abs(cz) + LS / 2) > 4.12) continue;
    lots.push({ i, j, cx, cz, r: Math.hypot(cx, cz), proj: (cx + cz) / Math.SQRT2 });
    lotSet.add(key(i, j));
  }
  for (const L of lots) L.open = [0, 1, 2, 3].filter(d => !lotSet.has(key(L.i + DIRS[d][0], L.j + DIRS[d][1])));

  // Tier per lot: outer/front lots fill first (low), inner/back lots wait for the tall towers.
  const FORCED = { '-3,0': { t: 4, kind: 'setback', h: 5.1 }, '0,-3': { t: 5, kind: 'octa', h: 6.3 }, '-3,-3': { t: 5, kind: 'setback', h: 5.9 } };
  const pool = [];
  for (const L of lots) {
    const f = FORCED[key(L.i, L.j)];
    if (f) { L.t = f.t; L.kind = f.kind; L.h = f.h; } else { L.pr = rng() + (L.r - 2.1) / 1.8 * 0.9 + L.proj / 3.9 * 0.35; pool.push(L); }
  }
  pool.sort((a, b) => b.pr - a.pr);
  const N = pool.length, cut = [0.5, 0.7, 0.83, 0.93].map(f => Math.round(N * f));
  const HR = { 1: [0.5, 1.45], 2: [1.45, 2.5], 3: [2.3, 3.7], 4: [3.3, 4.8], 5: [4.2, 5.8] };
  pool.forEach((L, idx) => {
    L.t = idx < cut[0] ? 1 : idx < cut[1] ? 2 : idx < cut[2] ? 3 : idx < cut[3] ? 4 : 5;
    const radial = 1 - (L.r - 2.1) * 0.26, front = 1 - 0.2 * (L.proj / 3.9);
    L.h = lerp(HR[L.t][0], HR[L.t][1], rng()) * radial * front;
    const k = rng();
    L.kind = L.t === 1 ? (L.r > 3.1 && k < 0.6 ? 'houses' : 'block')
      : L.t === 2 ? (k < 0.55 ? 'block' : 'setback')
      : L.t === 3 ? (k < 0.5 ? 'setback' : k < 0.75 ? 'octa' : 'slab')
      : L.t === 4 ? (k < 0.45 ? 'setback' : k < 0.75 ? 'octa' : 'slab')
      : (k < 0.5 ? 'setback' : 'octa');
  });

  // lot pads (and little pocket parks on lots that are still empty at tier 1)
  for (const L of lots) {
    put('ground', T(boxGeo(0.66, 0.025, 0.66), L.cx, 0.02, L.cz), 1, 0x30343c);
    if (L.t > 1) {
      put('ground', T(boxGeo(0.54, 0.012, 0.54), L.cx, 0.045, L.cz), 1, 0x26362b);
      put('solid', T(new THREE.IcosahedronGeometry(0.12, 0), L.cx, 0.16, L.cz, rng() * 3), 1, 0x2f5a3a);
    }
  }

  // ---------- buildings ----------
  const genHouses = (L, t) => {
    const alongX = rng() < 0.5;
    let top = 0;
    for (const k of [-1, 1]) {
      const a = LS * 0.42, bb = LS * (0.6 + rng() * 0.3);
      const x = L.cx + (alongX ? k * LS * 0.24 : 0), z = L.cz + (alongX ? 0 : k * LS * 0.24);
      const w = alongX ? a : bb, d = alongX ? bb : a, hh = 0.2 + rng() * 0.16;
      put('solid', T(boxGeo(w, hh, d, 3, rng()), x, 0, z), t, pick(HOUSE));
      const longX = w >= d;
      put('solid', T(prismGeo((longX ? w : d) + 0.03, (longX ? d : w) + 0.04, 0.1), x, hh, z, longX ? 0 : Math.PI / 2), t, pick(ROOF));
      top = Math.max(top, hh + 0.1);
      if (L.open.length && rng() < 0.4) {
        const b = { x, z, w, d }, F = face(b, L.open[0]);
        put('warm', onFace(boxGeo(0.04, 0.08, 0.03), F, (rng() - 0.5) * F.half, 0, 0.016), t);
      }
    }
    L.top = top; L.box = null;
  };

  const genBlock = (L, t) => {
    const w = LS * (0.74 + rng() * 0.2), d = LS * (0.74 + rng() * 0.2), h = L.h;
    const col = t === 1 ? pick(CONCRETE) : pick(MID), stripe = t === 1 ? (rng() < 0.5 ? 0 : 3) : (rng() < 0.5 ? 0 : 1);
    const x = L.cx + (LS - w) * (rng() - 0.5) * 0.6, z = L.cz + (LS - d) * (rng() - 0.5) * 0.6;
    put('solid', T(boxGeo(w, h, d, stripe, rng()), x, 0, z), t, col);
    let top = h;
    if (rng() < 0.35) {
      const w2 = w * (0.5 + rng() * 0.25), d2 = d * (0.5 + rng() * 0.25), h2 = 0.12 + rng() * 0.25;
      put('solid', T(boxGeo(w2, h2, d2, stripe, rng()), x + (w - w2) * (rng() - 0.5) * 0.8, h, z + (d - d2) * (rng() - 0.5) * 0.8), t, shade(col, 0.85));
      top = h + h2;
    }
    roofClutter(x, h, z, w, d, t, true);
    const b = { x, z, w, d, h };
    for (const dir of L.open) if (rng() < 0.75) storefront(b, dir, t);
    // signage: a little at tier 1, then older buildings get neon-ified as the city grows
    const od = L.open.length ? pick(L.open) : -1;
    if (od >= 0 && h > 0.55 && rng() < (t === 1 ? 0.35 : 0.6)) sideSign(b, od, (rng() < 0.5 ? -1 : 1) * (face(b, od).half - 0.05), 0.22, Math.min(0.6, h - 0.3), t, true);
    if (od >= 0 && h > 0.7 && rng() < 0.55) sideSign(b, od, (rng() < 0.5 ? -1 : 1) * (face(b, od).half - 0.05) * 0.2, 0.25, Math.min(0.75, h - 0.35), Math.max(t, 2), true);
    if (rng() < 0.45) { const dir = rng() < 0.65 ? pick([0, 1]) : Math.floor(rng() * 4); const F = face(b, dir); flushBoard(b, dir, 0, Math.min(h - 0.2, 0.35 + rng() * 0.4), Math.min(F.half * 1.6, 0.42), Math.max(t, 2 + (rng() < 0.4 ? 1 : 0)), L.open.includes(dir)); }
    if (h < 2.4 && rng() < 0.4) roofBoard(x, top, z, Math.min(w, 0.48) * 0.9, pick([0, 1, 0, 1, 2, 3]), 3);
    if (rng() < 0.5) cornerStrip(x, z, w, d, Math.floor(rng() * 4), 0.12, h * 0.85, pick(['pink', 'cyan', 'violet']), 4);
    if (rng() < 0.3) ring(x, z, w, d, h - 0.03, pick(NEONS), 4);
    L.top = top; L.box = b;
  };

  const roofTall = (x, y, z, w, d, t) => {
    const k = rng();
    if (t >= 4 && k < 0.3 && Math.min(w, d) > 0.3) helipad(x, y, z, Math.min(w, d) * 0.42, t);
    else if (k < 0.6) {
      put('solid', T(frustumGeo(w / 2 * 0.9, w / 2 * 0.35, 0.2 + rng() * 0.2), x, y, z), t, 0x1a1f2c);
      antenna(x, y + 0.25, z, 0.25 + rng() * 0.35, t);
    } else {
      const n = 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) antenna(x + (rng() - 0.5) * w * 0.6, y, z + (rng() - 0.5) * d * 0.6, 0.25 + rng() * 0.5, t);
      roofClutter(x, y, z, w, d, t, false);
    }
  };

  const genSetback = (L, t, stepsIn) => {
    const steps = stepsIn || (t <= 2 ? 2 : t === 3 ? 2 + Math.floor(rng() * 2) : 3 + Math.floor(rng() * 2));
    let w = LS * (0.8 + rng() * 0.15), d = LS * (0.8 + rng() * 0.15), y = 0, x = L.cx, z = L.cz;
    const fr = steps === 2 ? [0.62, 0.38] : steps === 3 ? [0.46, 0.32, 0.22] : [0.36, 0.27, 0.21, 0.16];
    const col = t === 2 ? pick(MID) : pick(DARK), stripe = pick([1, 2, 1, 0]);
    const na = pick(NEONS), nb = na === 'pink' ? 'cyan' : 'pink', crown = t >= 4 && rng() < 0.4 ? 'violet' : na;
    let base = null;
    for (let k = 0; k < steps; k++) {
      const hk = L.h * fr[k], glass = t >= 3 && k === steps - 1 && rng() < 0.35;
      put(glass ? 'glass' : 'solid', T(boxGeo(w, hk, d, glass ? -1 : stripe, rng()), x, y, z), t, glass ? pick(GLASS) : (k ? shade(col, 0.85 + rng() * 0.3) : col));
      ring(x, z, w, d, y + hk - 0.035, k === steps - 1 ? crown : (k % 2 ? nb : na), t);
      if (k === 0) {
        base = { x, z, w, d, h: hk };
        if (t >= 3 || rng() < 0.5) cornerStrip(x, z, w, d, Math.floor(rng() * 4), 0.1, hk * 0.9, nb, t);
        if (t >= 4) cornerStrip(x, z, w, d, Math.floor(rng() * 4), 0.1, hk * 0.9, na, t);
      } else if (t >= 3 && rng() < 0.5) cornerStrip(x, z, w, d, Math.floor(rng() * 4), y + 0.05, hk * 0.85, na, t);
      y += hk;
      if (k < steps - 1) {
        const nw = w * (0.76 + rng() * 0.1), nd = d * (0.76 + rng() * 0.1);
        x += (w - nw) / 2 * (rng() * 2 - 1) * 0.7; z += (d - nd) / 2 * (rng() * 2 - 1) * 0.7; w = nw; d = nd;
      }
    }
    roofTall(x, y, z, w, d, t);
    const od = L.open.length ? pick(L.open) : -1;
    if (rng() < 0.7) { const dir = rng() < 0.6 ? pick([0, 1]) : Math.floor(rng() * 4), F = face(base, dir); flushBoard(base, dir, (rng() - 0.5) * F.half * 0.4, Math.max(0.5, base.h * (0.45 + rng() * 0.3)), Math.min(F.half * 1.7, 0.46), t, L.open.includes(dir)); }
    if (od >= 0) sideSign(base, od, (rng() < 0.5 ? -1 : 1) * (face(base, od).half - 0.05), 0.3 + rng() * 0.3, Math.min(0.9, base.h * 0.6), t, true);
    if (od >= 0 && t <= 3) storefront(base, od, t);
    L.top = y; L.topX = x; L.topZ = z; L.box = base;
  };

  const genOcta = (L, t) => {
    const r = LS * (0.38 + rng() * 0.07), two = rng() < 0.65, h1 = two ? L.h * 0.72 : L.h;
    const col = pick(DARK), na = pick(NEONS), nb = na === 'pink' ? 'cyan' : 'pink';
    put('solid', T(windowCyl(r * 0.93, r, h1, 8, pick([1, 2]), rng()), L.cx, 0, L.cz), t, col);
    const nBands = Math.max(1, Math.floor(h1 / 0.85));
    for (let bI = 1; bI <= nBands; bI++) {
      const yb = h1 * bI / (nBands + 1) + 0.15, rr = lerp(r, r * 0.93, yb / h1) + 0.012;
      put(bI % 2 ? na : nb, T(new THREE.CylinderGeometry(rr, rr, 0.028, 8, 1, true).rotateY(Math.PI / 8).translate(0, 0.014, 0), L.cx, yb, L.cz), t);
    }
    put(na, T(new THREE.CylinderGeometry(r * 0.93 + 0.012, r * 0.93 + 0.012, 0.03, 8, 1, true).rotateY(Math.PI / 8), L.cx, h1 - 0.03, L.cz), t);
    let top = h1, rt = r * 0.93;
    if (two) {
      const r2 = r * 0.64, h2 = L.h - h1;
      if (rng() < 0.4) put('glass', T(new THREE.CylinderGeometry(r2 * 0.9, r2, h2, 8).rotateY(Math.PI / 8).translate(0, h2 / 2, 0), L.cx, h1, L.cz), t, pick(GLASS));
      else put('solid', T(windowCyl(r2 * 0.9, r2, h2, 8, 2, rng()), L.cx, h1, L.cz), t, shade(col, 1.15));
      put(nb, T(new THREE.CylinderGeometry(r2 * 0.9 + 0.012, r2 * 0.9 + 0.012, 0.03, 8, 1, true).rotateY(Math.PI / 8), L.cx, L.h - 0.035, L.cz), t);
      top = L.h; rt = r2 * 0.9;
    }
    if (rng() < 0.6) {
      const sh = 0.35 + rng() * 0.45;
      put('solid', T(new THREE.ConeGeometry(rt * 0.75, sh, 8).rotateY(Math.PI / 8).translate(0, sh / 2, 0), L.cx, top, L.cz), t, 0x1d2230);
      put(nb, T(new THREE.CylinderGeometry(0.012, 0.012, sh * 0.7, 4).translate(0, sh * 0.35, 0), L.cx + rt * 0.42, top, L.cz), t);
      blinkTip(L.cx, top + sh, L.cz, t);
    } else roofTall(L.cx, top, L.cz, rt * 1.4, rt * 1.4, t);
    const box = { x: L.cx, z: L.cz, w: 2 * r * 0.924, d: 2 * r * 0.924, h: h1 };
    const od = L.open.length ? pick(L.open) : -1;
    if (od >= 0) sideSign(box, od, 0, 0.3 + rng() * 0.4, Math.min(1.0, h1 * 0.5), t, true);
    L.top = top; L.topX = L.cx; L.topZ = L.cz; L.box = box;
  };

  const genSlab = (L, t) => {
    const rot = rng() < 0.5 ? Math.PI / 2 : 0, w = LS * 0.9, d = LS * (0.42 + rng() * 0.1), h = L.h;
    const col = pick(DARK), na = pick(NEONS), fin = shade(col, 0.7);
    const P2 = (g, lx, ly, lz) => T(g.translate(lx, ly, lz), L.cx, 0, L.cz, rot);
    put('solid', P2(boxGeo(w, h, d, pick([0, 1, 2]), rng()), 0, 0, 0), t, col);
    for (const s of [-1, 1]) {
      for (const f of [-0.38, -0.19, 0.19, 0.38]) put('solid', P2(boxGeo(0.018, h * 0.97, 0.03), f * w, 0, s * (d / 2 + 0.014)), t, fin);
      put(na, P2(boxGeo(0.026, h * 0.78, 0.02), 0, h * 0.16, s * (d / 2 + 0.012)), t);
    }
    put(na === 'pink' ? 'cyan' : 'pink', P2(boxGeo(w + 0.03, 0.03, d + 0.03), 0, h - 0.04, 0), t);
    const n = 2 + Math.floor(rng() * 2);
    for (let i = 0; i < n; i++) {
      const lx = (i / (n - 1) - 0.5) * w * 0.6, ah = 0.2 + rng() * 0.4;
      put('solid', P2(new THREE.CylinderGeometry(0.006, 0.011, ah, 4).translate(0, ah / 2, 0), lx, h, 0), t, 0x6a707a);
      put('blink', P2(boxGeo(0.026, 0.026, 0.026), lx, h + ah, 0), t);
    }
    put('solid', P2(boxGeo(w * 0.5, 0.08, d * 0.6), 0, h, 0), t, 0x30343e);
    const box = rot ? { x: L.cx, z: L.cz, w: d, d: w, h } : { x: L.cx, z: L.cz, w, d, h };
    const od = L.open.length ? pick(L.open) : -1;
    if (od >= 0) sideSign(box, od, (rng() < 0.5 ? -1 : 1) * (face(box, od).half - 0.06), 0.3, Math.min(1.0, h * 0.4), t, true);
    if (rng() < 0.6) { const dir = pick([0, 1, 2, 3]), F = face(box, dir); flushBoard(box, dir, 0, h * (0.3 + rng() * 0.3), Math.min(F.half * 1.6, 0.4), t, L.open.includes(dir)); }
    L.top = h; L.topX = L.cx; L.topZ = L.cz; L.box = box;
  };

  for (const L of lots) {
    if (L.kind === 'houses') genHouses(L, L.t);
    else if (L.kind === 'block') genBlock(L, L.t);
    else if (L.kind === 'setback') genSetback(L, L.t, L.t >= 5 ? 4 : 0);
    else if (L.kind === 'octa') genOcta(L, L.t);
    else genSlab(L, L.t);
  }

  // ---------- hero: station tower that telescopes into the arcology ----------
  {
    const hb = { x: 0, z: 0, w: 1.6, d: 1.6, h: 0.7 };
    put('solid', boxGeo(1.6, 0.7, 1.6, 0, 0.13), 1, 0x7d8189);
    put('solid', T(boxGeo(1.64, 0.05, 1.64), 0, 0.7, 0), 1, 0x5d6169);
    for (let dir = 0; dir < 4; dir++) {
      const F = face(hb, dir);
      put('warm', onFace(boxGeo(1.5, 0.08, 0.012), F, 0, 0.055, 0.006), 1);
      refl(F.fx + F.nx * 0.22, F.fz + F.nz * 0.22, F.ry, 1.1, 0.28, WARM, 0.3, 1);
    }
    flushBoard(hb, 0, 0.32, 0.42, 0.78, 1, true);                 // corner big screens
    flushBoard(hb, 1, -0.32, 0.42, 0.78, 1, true);
    sideSign(hb, 2, -0.7, 0.18, 0.42, 1, true);
    sideSign(hb, 3, 0.7, 0.18, 0.42, 1, true);
    put('solid', T(boxGeo(1.0, 1.4, 1.0, 0, 0.41), 0, 0.7, 0), 1, 0x8a8e96);  // office block, top 2.1
    roofClutter(0, 2.1, 0, 1.0, 1.0, 1, true);
    antenna(0.32, 2.1, -0.3, 0.32, 1);
    const ob = { x: 0, z: 0, w: 1.0, d: 1.0, h: 2.1 };
    sideSign(ob, 0, -0.44, 0.95, 0.75, 2, false);
    sideSign(ob, 1, 0.44, 0.95, 0.75, 2, false);
    flushBoard(ob, 3, 0, 1.5, 0.55, 3, false);
    // tier 2
    put('solid', T(boxGeo(0.84, 1.1, 0.84, 1, 0.7), 0, 2.1, 0), 2, 0x3a4152);
    ring(0, 0, 0.84, 0.84, 3.165, 'pink', 2);
    for (let c = 0; c < 4; c++) cornerStrip(0, 0, 0.84, 0.84, c, 2.15, 1.0, 'cyan', 2);
    // tier 3
    put('solid', T(boxGeo(0.72, 1.2, 0.72, 2, 0.2), 0, 3.2, 0), 3, 0x252c3d);
    ring(0, 0, 0.72, 0.72, 4.365, 'cyan', 3);
    roofBoard(0.25, 3.2, 0.28, 0.32, 0, 3);
    roofBoard(0.28, 3.2, -0.25, 0.32, 1, 3);
    put('cyan', T(boxGeo(1.62, 0.012, 1.62), 0, 0.16, 0), 3);       // lobby glow line
    for (const s of [-1, 1]) {
      put('cyan', T(boxGeo(1.96, 0.008, 0.02), 0, 0.046, s * 0.985), 3);
      put('cyan', T(boxGeo(0.02, 0.008, 1.96), s * 0.985, 0.046, 0), 3);
    }
    // tier 4
    put('solid', T(boxGeo(0.6, 1.4, 0.6, 1, 0.55), 0, 4.4, 0), 4, 0x1c2232);
    ring(0, 0, 0.6, 0.6, 5.765, 'pink', 4);
    for (let c = 0; c < 4; c++) cornerStrip(0, 0, 0.6, 0.6, c, 4.45, 1.3, c % 2 ? 'violet' : 'pink', 4);
    for (const [sx, sz] of [[1, 1], [-1, -1]]) antenna(sx * 0.24, 5.8, sz * 0.24, 0.3, 4);
    // tier 5: crown, spire, pylons, decks, sky bridges
    put('solid', T(boxGeo(0.46, 1.4, 0.46, 2, 0.9), 0, 5.8, 0), 5, 0x171c2a);
    for (let c = 0; c < 4; c++) cornerStrip(0, 0, 0.46, 0.46, c, 5.85, 1.3, 'pink', 5);
    ring(0, 0, 0.46, 0.46, 7.165, 'cyan', 5);
    put('solid', T(frustumGeo(0.24, 0.08, 0.36), 0, 7.2, 0), 5, 0x1a1f2c);
    put('solid', T(new THREE.CylinderGeometry(0.008, 0.05, 1.15, 6).translate(0, 0.575, 0), 0, 7.55, 0), 5, 0x9aa0ab);
    put('cyan', T(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6).translate(0, 0.25, 0), 0, 7.62, 0), 5);
    blinkTip(0, 8.7, 0, 5);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      put('glass', T(boxGeo(0.22, 4.1, 0.22), sx * 0.62, 0.7, sz * 0.62), 5, pick(GLASS));
      put('cyan', T(boxGeo(0.022, 3.9, 0.022), sx * 0.735, 0.8, sz * 0.735), 5);
      put('pink', T(boxGeo(0.25, 0.04, 0.25), sx * 0.62, 4.8, sz * 0.62), 5);
      blinkTip(sx * 0.62, 4.84, sz * 0.62, 5);
    }
    for (const dy of [2.55, 4.55]) for (const s of [-1, 1]) {
      put('solid', T(boxGeo(1.02, 0.09, 0.12), 0, dy, s * 0.62), 5, 0x262c3b);
      put('solid', T(boxGeo(0.12, 0.09, 1.02), s * 0.62, dy, 0), 5, 0x262c3b);
      put('cyan', T(boxGeo(1.02, 0.014, 0.13), 0, dy - 0.012, s * 0.62), 5);
      put('cyan', T(boxGeo(0.13, 0.014, 1.02), s * 0.62, dy - 0.012, 0), 5);
    }
    for (const [dx, dz] of [[-1, 0], [0, -1]]) {             // sky bridges to the two tall back towers
      const len = 1.75, mx = dx * (0.3 + len / 2), mz = dz * (0.3 + len / 2);
      put('glass', T(boxGeo(dx ? len : 0.16, 0.09, dz ? len : 0.16), mx, 3.92, mz), 5, 0x1a2a44);
      put('cyan', T(boxGeo(dx ? len : 0.04, 0.012, dz ? len : 0.04), mx, 3.905, mz), 5);
      put('pink', T(boxGeo(dx ? len : 0.17, 0.01, dz ? len : 0.17), mx, 4.012, mz), 5);
    }
  }

  // ---------- shrine park (front corner) ----------
  {
    const hx = 2.02, hz = 2.02, ry = Math.PI / 4, dx = Math.SQRT1_2, dz = Math.SQRT1_2;
    const at = d => [hx + dx * d, hz + dz * d];
    put('ground', T(boxGeo(1.22, 0.03, 1.22), 2.39, 0.02, 2.39), 1, 0x6f6c66);
    put('ground', T(boxGeo(0.15, 0.012, 1.35), 2.44, 0.05, 2.44, ry), 1, 0x9a968e);
    const F = { fx: hx, fz: hz, ry };
    put('solid', onFace(boxGeo(0.56, 0.06, 0.44), F, 0, 0.045, 0), 1, 0x8d8a84);
    put('solid', onFace(boxGeo(0.4, 0.2, 0.28), F, 0, 0.105, 0), 1, 0x5a2418);
    for (const s of [-1, 1]) put('solid', onFace(boxGeo(0.03, 0.2, 0.03), F, s * 0.17, 0.105, 0.145), 1, 0xd8261c);
    put('solid', onFace(prismGeo(0.6, 0.44, 0.17), F, 0, 0.3, 0), 1, 0x2d5a52);
    put('solid', onFace(boxGeo(0.62, 0.025, 0.04), F, 0, 0.465, 0), 1, 0x1d2a28);
    for (const s of [-1, 1]) put('warm', onFace(boxGeo(0.035, 0.05, 0.035), F, s * 0.12, 0.2, 0.17), 1);
    torii(...at(1.18), ry, 1, 1);
    for (const d of [0.42, 0.56, 0.7, 0.84]) torii(...at(d), ry, 0.62, 2);
    torii(...at(-0.3), ry, 1.5, 4, 'pink');                    // neon gate behind the hall
    for (const d of [0.38, 0.98]) for (const s of [-1, 1]) {   // stone lanterns
      const [x, z] = at(d), lx = x - dz * s * 0.17, lz = z + dx * s * 0.17;
      put('solid', T(boxGeo(0.045, 0.09, 0.045), lx, 0.04, lz, ry), 1, 0x8a877f);
      put('warm', T(boxGeo(0.036, 0.04, 0.036), lx, 0.13, lz, ry), 1);
      put('solid', T(boxGeo(0.07, 0.02, 0.07), lx, 0.17, lz, ry), 1, 0x77746d);
    }
    for (const [d, s, sc] of [[0.15, 1, 1.1], [0.15, -1, 1.05], [0.75, 1, 0.95], [0.75, -1, 1], [1.05, 1, 0.9], [-0.05, 0, 0.0]]) {
      if (!sc) continue;
      const [x, z] = at(d);
      cherry(x - dz * s * 0.42, z + dx * s * 0.42, sc, 1);
    }
  }

  // ---------- maglev loop over the avenues ----------
  const TP = { x: 0, z: 0, tx: 0, tz: 0, straight: true }, TQ = { x: 0, z: 0, tx: 0, tz: 0, straight: true };
  {
    const NS = 72;
    for (let i = 0; i < NS; i++) {
      trackAt(i * TL / NS, TP); trackAt((i + 1) * TL / NS, TQ);
      const ddx = TQ.x - TP.x, ddz = TQ.z - TP.z, len = Math.hypot(ddx, ddz), ryS = Math.atan2(-ddz, ddx);
      const mx = (TP.x + TQ.x) / 2, mz = (TP.z + TQ.z) / 2, nx = -ddz / len, nz = ddx / len;
      put('solid', T(boxGeo(len + 0.012, 0.07, 0.17), mx, TRACK_Y - 0.07, mz, ryS), 2, 0x545c6c);
      put('pink', T(boxGeo(len + 0.004, 0.014, 0.014), mx + nx * 0.08, TRACK_Y - 0.075, mz + nz * 0.08, ryS), 3);
      put('cyan', T(boxGeo(len + 0.004, 0.014, 0.014), mx - nx * 0.08, TRACK_Y - 0.075, mz - nz * 0.08, ryS), 3);
      if (TP.straight && i % 3 === 0) refl(mx, mz, ryS + Math.PI / 2, 0.05, len * 3, CYAN, 0.28, 3);
      if (i % 6 === 3) {
        put('solid', T(new THREE.CylinderGeometry(0.035, 0.05, TRACK_Y - 0.06, 6).translate(0, (TRACK_Y - 0.06) / 2, 0), TP.x, 0, TP.z), 2, 0x4a5160);
        put('solid', T(boxGeo(0.12, 0.04, 0.22), TP.x, TRACK_Y - 0.11, TP.z, ryS), 2, 0x4a5160);
      }
      if (i % 6 === 0 && TP.straight) cherry(TP.x, TP.z, 0.85, 1);   // cherry median under the line
    }
  }

  // ---------- street lamps and light trails ----------
  for (const sgn of [-1, 1]) for (const ax of [0, 1]) for (let u = -3.5; u <= 3.5; u += 0.7) {
    const a = sgn * (TA + 0.38), x = ax ? u + 0.35 : a, z = ax ? a : u + 0.35;
    if (Math.hypot(x, z) > 3.95 || (x > 1.7 && z > 1.7)) continue;
    put('solid', T(new THREE.CylinderGeometry(0.008, 0.01, 0.26, 4).translate(0, 0.13, 0), x, 0, z), 1, 0x3a3f48);
    put('warm', T(boxGeo(0.03, 0.02, 0.03), x, 0.26, z), 1);
  }
  for (const sgn of [-1, 1]) for (const ax of [0, 1]) for (const [off, hex] of [[-0.15, 0xff4040], [0.15, 0xfff0d8]]) {
    let u = -3.7;
    while (u < 3.6) {
      const len = 0.4 + rng() * 0.9, mid = u + len / 2, tag = rng() < 0.5 ? 2 : 3;
      const x = ax ? mid : sgn * TA + off, z = ax ? sgn * TA + off : mid;
      if (Math.hypot(x, z) < 3.85 - len / 2) refl(x, z, ax ? Math.PI / 2 : 0, 0.014, len, hex, 0.9, tag);
      u += len + 0.15 + rng() * 0.4;
    }
  }

  // ---------- static meshes ----------
  const mk = (name, mat, cast = true, receive = true) => {
    if (!B[name].length) return null;
    const geo = mergeGeometries(B[name], false);
    for (const g of B[name]) g.dispose();
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast; m.receiveShadow = receive; m.name = 'japan-' + name;
    group.add(m);
    return m;
  };
  mk('ground', M.ground, false, true);
  mk('solid', M.solid);
  mk('glass', M.glass);
  mk('blossom', M.blossom);
  for (const n of ['pink', 'cyan', 'violet', 'warm', 'blink', 'board', 'banner']) mk(n, M[n], false, false);
  const reflMesh = mk('refl', M.refl, false, false);
  if (reflMesh) reflMesh.renderOrder = 1;

  const box0 = new THREE.Box3().setFromObject(group);
  const cityTop = isFinite(box0.max.y) ? box0.max.y : 2;

  // ---------- dynamic: train ----------
  const dummy = new THREE.Object3D();
  let train = null, trainGlow = null;
  const TRAIN_CARS = 5;
  if (TIER >= 2) {
    train = new THREE.InstancedMesh(boxGeo(0.3, 0.075, 0.1), M.train, TRAIN_CARS);
    trainGlow = new THREE.InstancedMesh(boxGeo(0.304, 0.018, 0.104).translate(0, 0.036, 0), M.cyan, TRAIN_CARS);
    for (const m of [train, trainGlow]) { m.frustumCulled = false; m.castShadow = m === train; group.add(m); }
  }

  // ---------- dynamic: drones and flying cars ----------
  const V = [];
  {
    const tall = lots.filter(L => L.t >= 3 && L.top > 2).sort((a, b) => a.i - b.i || a.j - b.j);
    const heights = [2.35, 2.8, 3.3, 4.55, 5.1, 3.55, 2.55, 4.8];
    const spec = [[3, 3, 2], [4, 2, 4], [5, 2, 4]];   // [tier, hover drones, loop cars]
    for (const [tg, nh, nl] of spec) {
      for (let i = 0; i < nh; i++) {
        const okL = tall.filter(Lx => Lx.t <= tg), L = okL.length ? okL[Math.floor(rng() * okL.length)] : null;
        const bx = L ? L.cx : 2.5, bz = L ? L.cz : 0, by = L ? Math.min(L.top, 6) + 0.3 + rng() * 0.3 : 2.5;
        V.push({ tag: tg, loop: false, x: bx + (rng() - 0.5) * 0.3, y: by, z: bz + (rng() - 0.5) * 0.3, rad: 0.12 + rng() * 0.12, sp: (0.8 + rng() * 0.8) * (rng() < 0.5 ? -1 : 1), ph: rng() * 6.28, sc: 0.55 });
      }
      for (let i = 0; i < nl; i++) {
        V.push({ tag: tg, loop: true, y: heights[Math.floor(rng() * heights.length)], off: (rng() < 0.5 ? -1 : 1) * (0.12 + rng() * 0.12), sp: (0.7 + rng() * 0.6) * (rng() < 0.5 ? -1 : 1), ph: rng() * TL, sc: 1 });
      }
    }
  }
  const VA = V.filter(v => v.tag <= TIER);
  let cars = null, carLights = null;
  if (VA.length) {
    const cg = mergeGeometries([boxGeo(0.15, 0.035, 0.07).translate(0, -0.0175, 0), boxGeo(0.07, 0.026, 0.056).translate(-0.02, 0.0175, 0)], false);
    cars = new THREE.InstancedMesh(cg, M.car, VA.length);
    carLights = new THREE.InstancedMesh(boxGeo(0.024, 0.02, 0.024).translate(0, -0.01, 0), M.light, VA.length * 2);
    const col = new THREE.Color();
    for (let k = 0; k < VA.length; k++) {
      carLights.setColorAt(k * 2, col.set(k % 3 === 0 ? PINK : CYAN).multiplyScalar(2.5));
      carLights.setColorAt(k * 2 + 1, col.set(0xff2020).multiplyScalar(2.5));
    }
    for (const m of [cars, carLights]) { m.frustumCulled = false; group.add(m); }
  }

  // ---------- dynamic: holograms (tier 4 gem, tier 5 rings, ad band, koi) ----------
  let gem = null, gemY = 0, rings = null, band = null, koi = null;
  const KOI = [];
  for (let k = 0; k < 7; k++) KOI.push({ ph: rng() * 6.28, rad: 0.9 + rng() * 0.3, y: 5.6 + rng() * 1.8, sp: 0.35 + rng() * 0.25 });
  if (TIER >= 4) {
    const Lg = lots.find(L => L.i === -3 && L.j === 0);
    gemY = (Lg ? Lg.top : 5) + 0.42;
    gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), M.holo);
    gem.position.set(Lg ? Lg.topX ?? Lg.cx : -2.1, gemY, Lg ? Lg.topZ ?? Lg.cz : 0);
    group.add(gem);
  }
  if (TIER >= 5) {
    const rg = mergeGeometries([
      new THREE.TorusGeometry(0.62, 0.012, 3, 40).rotateX(Math.PI / 2 + 0.25),
      new THREE.TorusGeometry(0.8, 0.01, 3, 48).rotateX(Math.PI / 2 - 0.18).rotateZ(0.12),
      new THREE.TorusGeometry(0.98, 0.008, 3, 48).rotateX(Math.PI / 2),
    ], false);
    rings = new THREE.Mesh(rg, M.holo);
    rings.position.set(0, 6.65, 0);
    group.add(rings);
    const bg = new THREE.CylinderGeometry(0.55, 0.55, 0.3, 28, 1, true);
    const uv = bg.attributes.uv;
    for (let i = 0; i < uv.count; i++) { const ux = uv.getX(i), vy = uv.getY(i); uv.setXY(i, (4 + vy * 56) / 256, ux * 6); }
    band = new THREE.Mesh(bg, M.holoBand);
    band.position.set(0, 6.05, 0);
    group.add(band);
    const body = new THREE.OctahedronGeometry(1, 0).scale(0.09, 0.028, 0.036);
    const fins = new THREE.BufferGeometry();
    fins.setAttribute('position', new THREE.Float32BufferAttribute([-0.07, 0, 0, -0.16, 0, 0.04, -0.16, 0, -0.04, 0.02, 0, 0.02, -0.02, 0, 0.07, -0.03, 0, 0.02, 0.02, 0, -0.02, -0.03, 0, -0.02, -0.02, 0, -0.07], 3));
    fins.computeVertexNormals();
    fins.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(18).fill(0.5), 2));
    koi = new THREE.InstancedMesh(mergeGeometries([body, fins], false), M.koi, KOI.length);
    const col = new THREE.Color(), kc = [0xff7a3c, 0xffffff, 0xff3d9a, 0xffb070, 0xff5a5a, 0xffffff, 0xff9ad0];
    for (let k = 0; k < KOI.length; k++) koi.setColorAt(k, col.set(kc[k]).multiplyScalar(2.2));
    koi.frustumCulled = false;
    group.add(koi);
  }

  // ---------- rain ----------
  const RAIN_N = 240, rainH = Math.min(9, cityTop + 0.3), RAIN_LEN = 0.17, RAIN_SLANT = 0.03;
  const rainPos = new Float32Array(RAIN_N * 6);
  for (let i = 0; i < RAIN_N; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 3.85, x = Math.cos(a) * r, z = Math.sin(a) * r, y = rng() * (rainH - RAIN_LEN);
    rainPos.set([x, y, z, x + RAIN_SLANT, y + RAIN_LEN, z], i * 6);
  }
  const rainGeo = new THREE.BufferGeometry();
  const rainAttr = new THREE.BufferAttribute(rainPos, 3);
  rainAttr.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainAttr);
  rainGeo.computeBoundingSphere();
  const rain = new THREE.LineSegments(rainGeo, M.rain);
  rain.name = 'japan-rain';
  group.add(rain);

  // ---------- animation ----------
  function update(dt = 0.016, t = 0) {
    dt = Math.min(Math.max(dt, 0), 0.1);
    // neon breathing and the odd billboard flicker
    M.pink.emissiveIntensity = 3.0 + 0.35 * Math.sin(t * 2.1);
    M.cyan.emissiveIntensity = 3.0 + 0.35 * Math.sin(t * 1.7 + 1.3);
    M.violet.emissiveIntensity = 2.6 + 0.4 * Math.sin(t * 2.6 + 0.4);
    M.board.emissiveIntensity = (Math.sin(t * 23.0) * Math.sin(t * 7.3) > 0.93) ? 0.9 : 2.3;
    M.blink.emissiveIntensity = (t % 1.6) < 0.2 ? 5 : 0.25;
    M.refl.opacity = 0.55 + 0.08 * Math.sin(t * 1.3);
    if (tex) tex.banner.offset.y = (t * 0.06) % 1;

    // rain
    const fall = 3.4 * dt;
    for (let i = 0; i < RAIN_N; i++) {
      let y = rainPos[i * 6 + 1] - fall;
      if (y < 0) y += rainH - RAIN_LEN;
      rainPos[i * 6 + 1] = y; rainPos[i * 6 + 4] = y + RAIN_LEN;
    }
    rainAttr.needsUpdate = true;

    if (train) {
      const s0 = t * 0.85;
      for (let c = 0; c < TRAIN_CARS; c++) {
        trackAt(s0 - c * 0.335, TP);
        dummy.position.set(TP.x, TRACK_Y + 0.005, TP.z);
        dummy.rotation.set(0, Math.atan2(-TP.tz, TP.tx), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        train.setMatrixAt(c, dummy.matrix); trainGlow.setMatrixAt(c, dummy.matrix);
      }
      train.instanceMatrix.needsUpdate = true; trainGlow.instanceMatrix.needsUpdate = true;
    }

    if (cars) {
      for (let k = 0; k < VA.length; k++) {
        const v = VA[k];
        let px, py, pz, ry;
        if (v.loop) {
          trackAt(v.ph + v.sp * t, TP);
          px = TP.x + TP.tz * v.off; pz = TP.z - TP.tx * v.off; py = v.y + 0.03 * Math.sin(t * 1.7 + k);
          ry = v.sp > 0 ? Math.atan2(-TP.tz, TP.tx) : Math.atan2(TP.tz, -TP.tx);
        } else {
          const a = v.ph + t * v.sp;
          px = v.x + Math.cos(a) * v.rad; pz = v.z + Math.sin(a) * v.rad; py = v.y + 0.05 * Math.sin(t * 2 + k);
          ry = v.sp > 0 ? Math.atan2(-Math.cos(a), -Math.sin(a)) : Math.atan2(Math.cos(a), Math.sin(a));
        }
        dummy.position.set(px, py, pz); dummy.rotation.set(0, ry, 0); dummy.scale.setScalar(v.sc); dummy.updateMatrix();
        cars.setMatrixAt(k, dummy.matrix);
        const cr = Math.cos(ry) * 0.08 * v.sc, sr = Math.sin(ry) * 0.08 * v.sc;
        dummy.position.set(px + cr, py, pz - sr); dummy.updateMatrix(); carLights.setMatrixAt(k * 2, dummy.matrix);
        const on = ((t * 1.4 + k * 0.37) % 1) < 0.45;
        dummy.position.set(px - cr, py, pz + sr); dummy.scale.setScalar(on ? v.sc : 0.0001); dummy.updateMatrix(); carLights.setMatrixAt(k * 2 + 1, dummy.matrix);
      }
      cars.instanceMatrix.needsUpdate = true; carLights.instanceMatrix.needsUpdate = true;
    }

    if (gem) { gem.rotation.y = t * 1.2; gem.rotation.x = 0.3 * Math.sin(t * 0.8); gem.position.y = gemY + 0.06 * Math.sin(t * 1.5); }
    if (rings) { rings.rotation.y = t * 0.55; }
    if (band) { band.rotation.y = -t * 0.3; }
    if (koi) {
      for (let k = 0; k < KOI.length; k++) {
        const q = KOI[k], a = q.ph + t * q.sp, R = q.rad + 0.06 * Math.sin(t * 0.9 + k);
        dummy.position.set(Math.cos(a) * R, q.y + 0.22 * Math.sin(t * 0.6 + k * 1.3), Math.sin(a) * R);
        dummy.rotation.set(0, Math.atan2(-Math.cos(a), -Math.sin(a)) + 0.25 * Math.sin(t * 6 + k), 0.18 * Math.cos(t * 0.6 + k * 1.3));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        koi.setMatrixAt(k, dummy.matrix);
      }
      koi.instanceMatrix.needsUpdate = true;
    }
  }
  update(0, 0);
  return { group, update };
}
