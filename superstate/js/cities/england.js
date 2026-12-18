// Brass Albion capital: Victorian steampunk Londinium on a river.
// Contract (CONTRACTS.md): buildCity(tier 1..5, opts) -> { group, update(dt, t) }.
// Tiers are cumulative: every random choice is made for every tier, items are only
// emitted when their tier is reached, so tier n is tier n-1 plus more.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const R_MAX = 4.02;      // buildings stay inside this radius (plinth edge stays clear)
const PI = Math.PI;

// ---------- palette (sRGB hex; converted to linear for vertex colours) ----------
const C = {
  brick: [0x6e2d22, 0x5f2a21, 0x7a3426, 0x56302a, 0x6a3b2d, 0x4f2622, 0x7d4030],
  // house fronts: sooty red brick, yellow London stock brick, cream stucco
  front: [0x6e2d22, 0x5f2a21, 0x7a3426, 0x6a3b2d, 0x4f2622, 0x7d4030, 0x8a7a56, 0x7a6b4c, 0x958560, 0xc6bca2, 0xb9ae94],
  soot: 0x33292a, sootB: 0x4a2a24,
  stone: 0x9a8a6c, stoneD: 0x6f624f, stoneL: 0xb7a98d, portland: 0xb3a990,
  slate: [0x3a3f48, 0x444952, 0x343840, 0x4b4848, 0x3f444c],
  lead: 0x5b6268,
  pot: 0x9c5434, darkGlass: 0x1b2027, door: 0x2b1c15,
  verd: 0x62b49c, verdD: 0x468f7b,
  lawn: 0x3d6638, lawnD: 0x34592f, path: 0x8a7f6a,
  leaf: [0x3e6f3a, 0x4b7c3d, 0x355f35, 0x5a7d3a],
  trunk: 0x3b2a1e,
  pave: 0x4c4741, emb: 0x7d725f, embD: 0x5f5648,
  brass: 0xd8a23c, brassD: 0xb0802e, copper: 0xc0703f, iron: 0x34383c, ironG: 0x2f4a42, rust: 0x6d3b27,
  gasT: 0x4b5a52, coal: 0x1c1a19,
  bag: 0x8e3a2b, bagB: 0x6f2a22, cream: 0xddcca4, wood: 0x5a3a24, red: 0x9a2c22, white: 0xd8d2c4, black: 0x1c1b1d,
};

// ---------- tiny deterministic RNG ----------
function mkRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];

// ---------- river ----------
const riverC = x => 1.35 + 0.25 * Math.sin(x * 0.7);
const RIVER_HW = 0.38;
const riverClear = (x, z) => z < riverC(x) - RIVER_HW - 0.13 || z > riverC(x) + RIVER_HW + 0.13;

// ---------- build-time helpers ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

function T(geo, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _m.compose(_p.set(x, y, z), _q, _s.set(1, 1, 1));
  return geo.applyMatrix4(_m);
}

function norm(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

function gableGeo(w, h, d) { // ridge along X, base at y = 0, centred
  const x = w / 2, z = d / 2;
  const p = [
    -x, 0, z, x, 0, z, x, h, 0, -x, 0, z, x, h, 0, -x, h, 0,
    x, 0, -z, -x, 0, -z, -x, h, 0, x, 0, -z, -x, h, 0, x, h, 0,
    x, 0, z, x, 0, -z, x, h, 0,
    -x, 0, -z, -x, 0, z, -x, h, 0,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

class Kit {
  constructor(tier) { this.tier = tier; this.lo = 1; this.hi = 99; this.lists = {}; this.wr = mkRng(1); this.tris = 0; }
  at(lo, hi = 99) { this.lo = lo; this.hi = hi; return this; }
  on() { return this.tier >= this.lo && this.tier <= this.hi; }
  add(key, geo, color = 0xffffff) {
    if (!this.on()) return;
    const g = norm(geo);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    _c.setHex(color);
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    (this.lists[key] || (this.lists[key] = [])).push(g);
  }
  box(key, col, x, y, z, w, h, d, ry = 0) { this.add(key, T(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), x, y, z, ry), col); }
  cyl(key, col, x, y, z, rt, rb, h, seg = 8, ry = 0) { this.add(key, T(new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, h / 2, 0), x, y, z, ry), col); }
  cone(key, col, x, y, z, r, h, seg = 4, ry = 0) { this.add(key, T(new THREE.ConeGeometry(r, h, seg).translate(0, h / 2, 0), x, y, z, ry), col); }
  dome(key, col, x, y, z, r, ws = 10, hs = 4) { this.add(key, T(new THREE.SphereGeometry(r, ws, hs, 0, PI * 2, 0, PI / 2), x, y, z), col); }
  ball(key, col, x, y, z, r, detail = 0) { this.add(key, T(new THREE.IcosahedronGeometry(r, detail), x, y, z), col); }
  gable(key, col, x, y, z, w, h, d, ry = 0) { this.add(key, T(gableGeo(w, h, d), x, y, z, ry), col); }
  plane(key, col, x, y, z, w, h, ry = 0) { this.add(key, T(new THREE.PlaneGeometry(w, h), x, y, z, ry), col); }
  ring(key, col, x, y, z, r, tube, seg = 12, ry = 0, rx = PI / 2) { this.add(key, T(new THREE.TorusGeometry(r, tube, 3, seg), x, y, z, ry, rx), col); }
  beam(key, col, ax, ay, az, bx, by, bz, r, seg = 4) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
    _q.setFromUnitVectors(UP, _p.set(dx / len, dy / len, dz / len));
    _m.compose(_p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _q, _s.set(1, 1, 1));
    this.add(key, g.applyMatrix4(_m), col);
  }
  // A window: lit (glow) or dark glass. Always consumes one rng value so layouts stay stable.
  win(x, y, z, w, h, ry, lit = 0.6) {
    const on = this.wr() < lit;
    if (on) this.plane('glow', 0xffffff, x, y, z, w, h, ry);
    else this.plane('matte', C.darkGlass, x, y, z, w, h, ry);
  }
  mesh(key, mat, cast = true) {
    const l = this.lists[key];
    if (!l || !l.length) return null;
    const g = mergeGeometries(l, false);
    for (const x of l) x.dispose();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast; m.receiveShadow = true;
    m.name = 'albion-' + key;
    return m;
  }
}

// Facing helpers: ry -> outward unit (sin ry, cos ry)
const FX = ry => Math.sin(ry), FZ = ry => Math.cos(ry);

// ---------- reserved lots (landmarks) ----------
// [x0, x1, z0, z1]
const LOTS = {
  clock: [-1.5, -1.1, 0.1, 0.5],
  parl: [-2.92, -1.52, 0.04, 0.58],
  cath: [0.76, 1.84, -2.6, -1.5],
  hero: [-0.87, 0.57, -3.12, -1.48],
  exch: [-2.13, -1.37, -2.23, -1.47],
  obs: [1.58, 2.42, -0.27, 0.57],
  mast: [-2.82, -2.18, -1.22, -0.58],
  gear: [1.88, 2.66, -1.52, -0.78],
  fnd: [-1.68, -0.15, 2.03, 3.12],
  gas: [0.4, 1.62, 2.03, 3.12],
  fnd2: [-2.97, -1.83, 2.03, 2.77],
  gas2: [1.84, 2.86, 2.06, 2.87],
  boil: [-0.12, 0.37, 2.03, 3.15],
};
const LOT_LIST = Object.values(LOTS);
function inLot(x0, x1, z0, z1, pad = 0.04) {
  for (const L of LOT_LIST) if (x1 > L[0] - pad && x0 < L[1] + pad && z1 > L[2] - pad && z0 < L[3] + pad) return true;
  return false;
}
const inside = (x, z, r = R_MAX) => x * x + z * z <= r * r;

// =====================================================================
export function buildCity(tier, opts = {}) {
  tier = Math.max(1, Math.min(5, Math.round(tier || 1)));
  const seed = (opts.seed ?? 1851) >>> 0;
  const k = new Kit(tier);
  const group = new THREE.Group();
  group.name = 'albion-city';

  const gears = [];   // { x,y,z, ry, rx, r, speed, tier }
  const clocks = [];  // { x,y,z, ry, r, tier }
  const stacks = [];  // { x,y,z, tier, steam }

  ground(k);
  terraces(k, seed);
  clockTower(k, clocks, seed);
  cathedral(k, seed);
  ironBridge(k);
  foundry(k, stacks, gears, seed, LOTS.fnd, 1, 2);
  lamps(k);
  parliament(k, seed);
  observatory(k, gears, seed);
  gasworks(k, stacks, seed, 1.15, 2.55, 2, true);
  park(k, seed);
  exchange(k, gears, seed);
  towerBridge(k);
  foundry(k, stacks, gears, seed + 7, LOTS.fnd2, 3, 2);
  gasworks(k, stacks, seed + 3, 2.35, 2.47, 3, false);
  mastTower(k, seed);
  gearworks(k, gears, stacks, seed);
  boilerStacks(k, stacks);
  heroSpire(k, gears, clocks, stacks, seed);

  // ---------- materials ----------
  const mats = {
    matte: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.88, metalness: 0.0 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.42, metalness: 0.55, emissive: 0x24170a, emissiveIntensity: 1 }),
    glow: new THREE.MeshStandardMaterial({ color: 0x3a2008, emissive: 0xf0a030, emissiveIntensity: 2.2, flatShading: true, roughness: 0.6 }),
    fire: new THREE.MeshStandardMaterial({ color: 0x401005, emissive: 0xff5a1a, emissiveIntensity: 3, flatShading: true, roughness: 0.6 }),
    clock: new THREE.MeshStandardMaterial({ color: 0xfff0c8, emissive: 0xffbf55, emissiveIntensity: 1.9, flatShading: true, roughness: 0.5 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xa8e8dc, emissive: 0x7fd6c2, emissiveIntensity: 0.45, transparent: true, opacity: 0.42, roughness: 0.08, metalness: 0.2, side: THREE.DoubleSide, depthWrite: false, flatShading: true }),
    water: new THREE.MeshStandardMaterial({ color: 0x22363f, roughness: 0.16, metalness: 0.55, emissive: 0x08161b, flatShading: true }),
  };
  for (const [key, cast] of [['matte', true], ['metal', true], ['glow', false], ['fire', false], ['clock', false], ['glass', false], ['water', false]]) {
    const m = k.mesh(key, mats[key], cast);
    if (m) group.add(m);
  }

  // ---------- gears (instanced, spinning) ----------
  const gList = gears.filter(g => g.tier <= tier);
  const gearMat = new THREE.MeshStandardMaterial({ color: 0xd2a040, metalness: 0.6, roughness: 0.38, emissive: 0x2a1a06, flatShading: true });
  const gearMesh = new THREE.InstancedMesh(gearGeo(), gearMat, Math.max(1, gList.length));
  gearMesh.count = gList.length;
  gearMesh.castShadow = true; gearMesh.frustumCulled = false; gearMesh.name = 'albion-gears';
  const gBase = gList.map(g => {
    _e.set(g.rx || 0, g.ry || 0, 0, 'YXZ'); _q.setFromEuler(_e);
    return new THREE.Matrix4().compose(new THREE.Vector3(g.x, g.y, g.z), _q.clone(), new THREE.Vector3(g.r, g.r, g.r));
  });
  const gSpeed = Float32Array.from(gList.map(g => g.speed));
  if (gList.length) group.add(gearMesh);

  // ---------- clock hands ----------
  const cList = clocks.filter(c => c.tier <= tier);
  const handMat = new THREE.MeshStandardMaterial({ color: 0x1c140c, metalness: 0.5, roughness: 0.5, flatShading: true });
  const handGeo = norm(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const nHands = cList.length * 2;
  const handMesh = new THREE.InstancedMesh(handGeo, handMat, Math.max(1, nHands));
  handMesh.count = nHands; handMesh.frustumCulled = false; handMesh.name = 'albion-hands';
  const hBase = [], hScale = [];
  for (const c of cList) {
    _e.set(0, c.ry, 0, 'YXZ'); _q.setFromEuler(_e);
    const off = 0.012;
    const b = new THREE.Matrix4().compose(new THREE.Vector3(c.x + FX(c.ry) * off, c.y, c.z + FZ(c.ry) * off), _q.clone(), new THREE.Vector3(1, 1, 1));
    hBase.push(b, b);
    hScale.push(new THREE.Matrix4().makeScale(c.r * 0.12, c.r * 0.55, 0.01), new THREE.Matrix4().makeScale(c.r * 0.08, c.r * 0.85, 0.01));
  }
  if (nHands) group.add(handMesh);

  // ---------- smoke puffs ----------
  const sList = stacks.filter(s => s.tier <= tier);
  const PUFFS = 6;
  const nPuff = sList.length * PUFFS;
  const smokeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, transparent: true, opacity: 0.72, depthWrite: false, flatShading: true });
  const smoke = new THREE.InstancedMesh(norm(new THREE.IcosahedronGeometry(1, 0)), smokeMat, Math.max(1, nPuff));
  smoke.count = nPuff; smoke.frustumCulled = false; smoke.name = 'albion-smoke';
  for (let i = 0; i < Math.max(1, nPuff); i++) smoke.setColorAt(i, _c.setRGB(0.3, 0.3, 0.3));
  const sx = Float32Array.from(sList.map(s => s.x)), sy = Float32Array.from(sList.map(s => s.y)), sz = Float32Array.from(sList.map(s => s.z));
  const sSteam = Uint8Array.from(sList.map(s => (s.steam ? 1 : 0)));
  const sPhase = Float32Array.from(sList.map((s, i) => (i * 0.618) % 1));
  if (nPuff) group.add(smoke);

  // ---------- airships ----------
  const SHIPS = [
    { r: 3.45, h: 3.3, w: 0.07, ph: 0.4, s: 0.9 },
    { r: 3.55, h: 4.15, w: -0.055, ph: 2.3, s: 1.0 },
    { r: 3.4, h: 5.1, w: 0.05, ph: 4.1, s: 1.05 },
    { r: 3.6, h: 3.55, w: -0.06, ph: 1.2, s: 0.85 },
    { r: 3.5, h: 6.4, w: 0.045, ph: 5.3, s: 1.1 },
  ];
  const nOrbit = tier;
  const docked = tier >= 5;
  const nShip = nOrbit + (docked ? 1 : 0);
  const hullMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, metalness: 0.25, emissive: 0x140c06 });
  const hull = new THREE.InstancedMesh(shipHullGeo(), hullMat, nShip);
  const shipGlow = new THREE.InstancedMesh(shipGlowGeo(), mats.glow, nShip);
  const propMat = new THREE.MeshStandardMaterial({ color: 0xd2a040, metalness: 0.6, roughness: 0.4, flatShading: true });
  const prop = new THREE.InstancedMesh(propGeo(), propMat, nShip);
  for (const m of [hull, shipGlow, prop]) { m.frustumCulled = false; m.castShadow = m !== shipGlow; group.add(m); }
  hull.name = 'albion-airships'; shipGlow.name = 'albion-airship-lights'; prop.name = 'albion-props';
  const propOff = new THREE.Matrix4().makeTranslation(-0.47, 0, 0);
  const heroX = -0.15, heroZ = -2.3, mastY = 7.95;

  // ---------- paddle steamer on the river (tier 2+) ----------
  let boat = null;
  if (tier >= 2) {
    const bk = new Kit(5);
    bk.box('b', C.black, 0, 0, 0, 0.4, 0.05, 0.11);
    bk.box('b', C.red, 0, 0.0, 0, 0.405, 0.015, 0.112);
    bk.box('b', C.white, -0.03, 0.05, 0, 0.22, 0.05, 0.08);
    bk.box('b', C.wood, -0.03, 0.1, 0, 0.24, 0.01, 0.09);
    bk.cyl('b', C.red, 0.03, 0.05, 0, 0.018, 0.018, 0.14, 6);
    bk.cyl('b', C.black, 0.03, 0.19, 0, 0.02, 0.02, 0.025, 6);
    bk.box('b', C.red, 0.02, 0.01, 0.065, 0.1, 0.07, 0.02);
    bk.box('b', C.red, 0.02, 0.01, -0.065, 0.1, 0.07, 0.02);
    bk.box('b', C.brass, 0.17, 0.05, 0, 0.04, 0.01, 0.05);
    boat = new THREE.Mesh(mergeGeometries(bk.lists.b, false), mats.matte);
    boat.castShadow = true; boat.name = 'albion-steamer';
    group.add(boat);
  }

  // ---------- per-frame (no allocations) ----------
  const mR = new THREE.Matrix4(), mT = new THREE.Matrix4(), mS = new THREE.Matrix4();
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), SC = new THREE.Vector3();
  const nG = gList.length;
  const HOUR0 = -(3.9 / 12) * PI * 2; // the clocks sit near four o'clock

  function update(dt, t) {
    mats.glow.emissiveIntensity = 2.15 + 0.12 * Math.sin(t * 1.3) + 0.05 * Math.sin(t * 4.7);
    mats.fire.emissiveIntensity = 2.7 + 0.6 * Math.sin(t * 7.1) * Math.sin(t * 2.3 + 1);

    for (let i = 0; i < nG; i++) {
      mR.makeRotationZ(t * gSpeed[i]);
      mT.multiplyMatrices(gBase[i], mR);
      gearMesh.setMatrixAt(i, mT);
    }
    if (nG) gearMesh.instanceMatrix.needsUpdate = true;

    const minute = -t * (PI * 2) / 40;
    for (let i = 0; i < nHands; i++) {
      const a = (i & 1) ? minute : HOUR0 + minute / 12;
      mR.makeRotationZ(a);
      mT.multiplyMatrices(hBase[i], mR).multiply(hScale[i]);
      handMesh.setMatrixAt(i, mT);
    }
    if (nHands) handMesh.instanceMatrix.needsUpdate = true;

    const colArr = smoke.instanceColor.array;
    for (let s = 0; s < sList.length; s++) {
      const steam = sSteam[s];
      for (let j = 0; j < PUFFS; j++) {
        const idx = s * PUFFS + j;
        let a = t * 0.22 + j / PUFFS + sPhase[s];
        a -= Math.floor(a);
        const rise = steam ? 0.7 : 1.15;
        const px = sx[s] + a * 0.42 + 0.03 * Math.sin(t * 1.7 + idx);
        const py = sy[s] + a * rise;
        const pz = sz[s] - a * 0.3;
        let sc = (steam ? 0.035 : 0.05) + a * (steam ? 0.12 : 0.19);
        if (a < 0.1) sc *= a / 0.1;
        if (a > 0.72) sc *= (1 - a) / 0.28;
        mS.makeScale(sc, sc * 0.85, sc);
        mS.setPosition(px, py, pz);
        smoke.setMatrixAt(idx, mS);
        const g = steam ? 0.62 + a * 0.3 : 0.12 + a * 0.4;
        colArr[idx * 3] = g; colArr[idx * 3 + 1] = g * 0.97; colArr[idx * 3 + 2] = g * 0.93;
      }
    }
    if (nPuff) { smoke.instanceMatrix.needsUpdate = true; smoke.instanceColor.needsUpdate = true; }

    for (let i = 0; i < nShip; i++) {
      let yaw, sc;
      if (docked && i === nShip - 1) {
        const phi = 0.35 + 0.12 * Math.sin(t * 0.25);
        const d = 0.47 * 1.25;
        P.set(heroX + Math.cos(phi) * d, mastY - 0.04 + 0.02 * Math.sin(t * 0.7), heroZ - Math.sin(phi) * d);
        yaw = phi + PI; sc = 1.25;
        E.set(0, yaw, 0.02 * Math.sin(t * 0.5), 'YXZ');
      } else {
        const S = SHIPS[i];
        const th = S.ph + t * S.w;
        const sg = S.w > 0 ? 1 : -1;
        P.set(S.r * Math.cos(th), S.h + 0.06 * Math.sin(t * 0.6 + i), S.r * Math.sin(th));
        const vx = -Math.sin(th) * sg, vz = Math.cos(th) * sg;
        yaw = Math.atan2(-vz, vx); sc = S.s;
        E.set(-sg * 0.06, yaw, 0.025 * Math.sin(t * 0.8 + i), 'YXZ');
      }
      Q.setFromEuler(E);
      mT.compose(P, Q, SC.set(sc, sc, sc));
      hull.setMatrixAt(i, mT);
      shipGlow.setMatrixAt(i, mT);
      mR.makeRotationX(t * 16 + i);
      mS.multiplyMatrices(mT, propOff).multiply(mR);
      prop.setMatrixAt(i, mS);
    }
    hull.instanceMatrix.needsUpdate = true; shipGlow.instanceMatrix.needsUpdate = true; prop.instanceMatrix.needsUpdate = true;

    if (boat) {
      const ph = t * 0.07;
      const x = 2.85 * Math.sin(ph);
      const dir = Math.cos(ph) >= 0 ? 1 : -1;
      const slope = 0.175 * Math.cos(x * 0.7);
      boat.position.set(x, 0.035, riverC(x));
      boat.rotation.y = Math.atan2(-slope * dir, dir);
    }
  }

  update(0, 0);
  for (const m of [gearMesh, handMesh, smoke, hull, shipGlow, prop]) m.computeBoundingBox && m.computeBoundingBox();
  return { group, update };
}

// =====================================================================
// Ground: paving, river, embankments
function ground(k) {
  k.at(1);
  k.add('matte', T(new THREE.CircleGeometry(4.14, 40).rotateX(-PI / 2), 0, 0.012, 0), C.pave);
  ribbon(k, 'water', 0xffffff, -RIVER_HW, RIVER_HW, 0.034);
  ribbon(k, 'matte', C.emb, -RIVER_HW - 0.13, -RIVER_HW, 0.06);
  ribbon(k, 'matte', C.emb, RIVER_HW, RIVER_HW + 0.13, 0.06);
  // embankment walls (river-side faces) so the bank reads as stone
  wallRibbon(k, C.embD, -RIVER_HW, 0.06);
  wallRibbon(k, C.embD, RIVER_HW, 0.06);
}

function clampR(x, z, r) { const d = Math.hypot(x, z); return d > r ? [x * r / d, z * r / d] : [x, z]; }

function ribbon(k, key, col, oa, ob, y) {
  const p = [];
  const step = 0.2, r = 4.12;
  for (let x = -4.2; x < 4.2 - 1e-6; x += step) {
    const x1 = x + step;
    const [ax, az] = clampR(x, riverC(x) + oa, r), [bx, bz] = clampR(x, riverC(x) + ob, r);
    const [cx, cz] = clampR(x1, riverC(x1) + oa, r), [dx, dz] = clampR(x1, riverC(x1) + ob, r);
    p.push(ax, y, az, bx, y, bz, cx, y, cz, bx, y, bz, dx, y, dz, cx, y, cz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  k.add(key, g, col);
}

function wallRibbon(k, col, off, h) {
  const p = [];
  const step = 0.2, r = 4.12;
  for (let x = -4.2; x < 4.2 - 1e-6; x += step) {
    const x1 = x + step;
    const [ax, az] = clampR(x, riverC(x) + off, r), [bx, bz] = clampR(x1, riverC(x1) + off, r);
    p.push(ax, 0.02, az, bx, 0.02, bz, bx, h, bz, ax, 0.02, az, bx, h, bz, ax, h, az);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  // double sided via mirrored copy so both banks show their faces
  const g2 = g.clone();
  const a = g2.attributes.position.array;
  for (let i = 0; i < a.length; i += 9) { for (let j = 0; j < 3; j++) { const t = a[i + 3 + j]; a[i + 3 + j] = a[i + 6 + j]; a[i + 6 + j] = t; } }
  g2.computeVertexNormals();
  k.add('matte', g, col); k.add('matte', g2, col);
}

// =====================================================================
// Terraced streets
function terraces(k, seed) {
  const r = mkRng(seed ^ 0x51ab3);
  k.wr = mkRng(seed ^ 0x9e37);
  const segs = [[-4.1, -3.05], [-2.85, -1.25], [-1.05, 0.55], [0.75, 2.45], [2.65, 4.1]];
  const rows = [];
  for (const [za, zb] of [[-3.75, -2.93], [-2.73, -1.91], [-1.71, -0.89], [-0.69, 0.13]]) {
    const zm = (za + zb) / 2;
    rows.push({ zb: zm, f: -1, d: zm - za, segs }, { zb: zm, f: 1, d: zb - zm, segs });
  }
  rows.push({ zb: 0.3, f: 1, d: 0.38, segs, tall: true });
  rows.push({ zb: 3.22, f: 1, d: 0.36, segs: [[-1.8, 1.8]], tier: 2, small: true });

  for (const row of rows) for (const [s0, s1] of row.segs) {
    const len = s1 - s0;
    const n = Math.max(1, Math.round(len / 0.3));
    const w = len / n;
    for (let i = 0; i < n; i++) {
      // all random draws first (identical for every tier)
      const floors = row.small ? 2 : (row.tall || r() < 0.35 ? 3 : 2);
      const bc = pick(r, C.front), rc = pick(r, C.slate);
      const shop = r() < 0.2, chim = r() < 0.88, tank = r() < 0.16, tankX = r() - 0.5, jit = r(), roofH = 0.13 + r() * 0.05;
      const pipe = r() < 0.12;
      const hx = s0 + w * (i + 0.5);
      const hz = row.zb + row.f * row.d / 2;
      const x0 = hx - w / 2, x1 = hx + w / 2, z0 = Math.min(row.zb, row.zb + row.f * row.d), z1 = Math.max(row.zb, row.zb + row.f * row.d);
      if (!inside(x0, z0) || !inside(x1, z0) || !inside(x0, z1) || !inside(x1, z1)) continue;
      if (inLot(x0, x1, z0, z1)) continue;
      if (!riverClear(x0, z0) || !riverClear(x1, z0) || !riverClear(x0, z1) || !riverClear(x1, z1)) continue;
      const dist = Math.hypot(hx + 0.4, hz + 0.6);
      const ht = row.tier ?? (dist < 2.85 ? 1 : 2); // contiguous runs, no lonely houses
      void jit;
      k.at(ht);
      house(k, hx, hz, w, row.d, row.f, floors, bc, rc, shop, chim, roofH, i);
      if (tank) {
        k.at(Math.max(3, ht));
        const H = floors * 0.24 + 0.05;
        k.cyl('metal', C.brass, hx + tankX * w * 0.4, H + 0.05, hz, 0.04, 0.045, 0.1, 6);
        k.cone('metal', C.copper, hx + tankX * w * 0.4, H + 0.15, hz, 0.05, 0.04, 6);
      }
      if (pipe) {
        k.at(Math.max(4, ht));
        const H = floors * 0.24 + 0.05;
        const fz = hz + row.f * (row.d / 2 + 0.012);
        k.cyl('metal', C.brassD, x1 - 0.03, 0.02, fz, 0.012, 0.012, H + 0.25, 5);
        k.cyl('metal', C.brass, x1 - 0.03, H + 0.25, fz, 0.022, 0.012, 0.05, 5);
      }
    }
  }
  k.at(1);
}

function house(k, hx, hz, w, d, f, floors, bc, rc, shop, chim, roofH, i) {
  const H = floors * 0.24 + 0.05;
  const ry = f > 0 ? 0 : PI;
  const fz = hz + f * d / 2;
  k.box('matte', bc, hx, 0, hz, w - 0.004, H, d);
  k.box('matte', C.stoneL, hx, H - 0.035, hz, w, 0.035, d + 0.024);
  k.box('matte', C.stoneD, hx, 0, hz, w + 0.002, 0.05, d + 0.012);
  k.gable('matte', rc, hx, H, hz, w + 0.012, roofH, d + 0.05);
  if (chim) {
    const cx = hx - w / 2 + 0.004;
    k.box('matte', C.sootB, cx, H, hz, 0.07, roofH + 0.12, 0.13);
    k.box('matte', C.pot, cx, H + roofH + 0.12, hz, 0.05, 0.035, 0.07);
  }
  for (let fl = 0; fl < floors; fl++) {
    const y = 0.135 + fl * 0.24;
    if (fl === 0) {
      const dx = (i & 1) ? -1 : 1;
      k.plane('matte', C.door, hx + dx * w * 0.25, 0.1, fz + f * 0.003, 0.06, 0.13, ry);
      k.plane('glow', 0xffffff, hx + dx * w * 0.25, 0.185, fz + f * 0.003, 0.06, 0.025, ry);
      if (shop) {
        k.plane('glow', 0xffffff, hx - dx * w * 0.12, 0.12, fz + f * 0.003, w * 0.42, 0.1, ry);
        k.box('metal', C.brass, hx - dx * w * 0.12, 0.19, fz + f * 0.03, w * 0.5, 0.015, 0.05);
      } else {
        k.win(hx - dx * w * 0.22, y, fz + f * 0.003, 0.065, 0.11, ry, 0.55);
      }
    } else {
      k.win(hx - w * 0.24, y, fz + f * 0.003, 0.065, 0.11, ry, 0.55);
      k.win(hx + w * 0.24, y, fz + f * 0.003, 0.065, 0.11, ry, 0.55);
    }
  }
}

// =====================================================================
// Gas lamps along the north embankment
function lamps(k) {
  k.at(1);
  for (let x = -3.3; x <= 3.31; x += 0.55) {
    const z = riverC(x) - RIVER_HW - 0.08;
    if (!inside(x, z, 3.95)) continue;
    if (Math.abs(x - 0.65) < 0.2 || Math.abs(x + 2.45) < 0.2) continue;
    k.box('metal', C.ironG, x, 0.06, z, 0.014, 0.2, 0.014);
    k.box('glow', 0xffffff, x, 0.25, z, 0.03, 0.035, 0.03);
    k.cone('metal', C.ironG, x, 0.285, z, 0.025, 0.025, 4, PI / 4);
  }
}

// =====================================================================
// Gothic clock tower (tier 1)
function clockTower(k, clocks, seed) {
  k.wr = mkRng(seed ^ 0xc10c);
  k.at(1);
  const x = -1.3, z = 0.3;
  k.box('matte', C.stoneD, x, 0, z, 0.32, 0.08, 0.32);
  k.box('matte', C.stone, x, 0, z, 0.26, 1.5, 0.26);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box('matte', C.stoneD, x + dx * 0.13, 0, z + dz * 0.13, 0.05, 1.56, 0.05);
  for (let lv = 0; lv < 4; lv++) for (let f = 0; f < 4; f++) {
    const ry = f * PI / 2;
    k.win(x + FX(ry) * 0.132, 0.3 + lv * 0.3, z + FZ(ry) * 0.132, 0.035, 0.14, ry, 0.7);
  }
  k.box('metal', C.brassD, x, 1.48, z, 0.3, 0.03, 0.3);
  k.box('matte', C.stoneL, x, 1.5, z, 0.32, 0.36, 0.32);
  for (let f = 0; f < 4; f++) {
    const ry = f * PI / 2;
    clockFace(k, clocks, x + FX(ry) * 0.161, 1.68, z + FZ(ry) * 0.161, ry, 0.12, 1);
  }
  k.box('metal', C.brass, x, 1.86, z, 0.34, 0.025, 0.34);
  k.box('matte', C.stone, x, 1.885, z, 0.27, 0.17, 0.27);
  for (let f = 0; f < 4; f++) {
    const ry = f * PI / 2;
    for (const o of [-0.06, 0.06]) k.plane('glow', 0xffffff, x + FX(ry) * 0.136 + FZ(ry) * o, 1.97, z + FZ(ry) * 0.136 - FX(ry) * o, 0.03, 0.1, ry);
  }
  k.cone('matte', C.verdD, x, 2.055, z, 0.205, 0.52, 4, PI / 4);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.cone('metal', C.brass, x + dx * 0.135, 2.055, z + dz * 0.135, 0.022, 0.16, 4);
  k.cyl('metal', C.brass, x, 2.55, z, 0.006, 0.012, 0.12, 4);
  k.ball('metal', C.brass, x, 2.58, z, 0.02);
}

function clockFace(k, clocks, x, y, z, ry, r, tier) {
  k.add('clock', T(new THREE.CircleGeometry(r, 16), x, y, z, ry), 0xffffff);
  k.add('metal', T(new THREE.TorusGeometry(r, r * 0.09, 3, 16), x, y, z, ry), C.brass);
  for (let i = 0; i < 4; i++) {
    const a = i * PI / 2;
    const lx = Math.cos(a) * r * 0.8, ly = Math.sin(a) * r * 0.8;
    k.add('metal', T(new THREE.BoxGeometry(r * 0.1, r * 0.1, 0.006), x + Math.cos(ry) * lx + FX(ry) * 0.004, y + ly, z - Math.sin(ry) * lx + FZ(ry) * 0.004, ry), C.iron);
  }
  clocks.push({ x, y, z, ry, r, tier });
}

// =====================================================================
// Domed cathedral with verdigris dome (tier 1)
function cathedral(k, seed) {
  k.wr = mkRng(seed ^ 0xca7);
  k.at(1);
  const cx = 1.3, cz = -2.05;
  k.box('matte', C.stoneD, cx, 0, cz, 0.98, 0.06, 0.48);
  k.box('matte', C.portland, cx, 0, cz, 0.9, 0.45, 0.4);
  k.gable('matte', C.lead, cx, 0.45, cz, 0.92, 0.15, 0.44);
  k.box('matte', C.portland, cx, 0, cz, 0.38, 0.45, 0.94);
  k.gable('matte', C.lead, cx, 0.45, cz, 0.96, 0.15, 0.4, PI / 2);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const wx = cx - 0.38 + i * 0.1 + (i > 1 ? 0.36 : 0) - (i > 1 ? 0.2 : 0);
    k.win(wx, 0.24, cz + s * 0.202, 0.04, 0.16, s > 0 ? 0 : PI, 0.75);
  }
  for (const s of [-1, 1]) k.win(cx, 0.26, cz + s * 0.472, 0.08, 0.18, s > 0 ? 0 : PI, 1);
  // drum, colonnade, dome
  k.cyl('matte', C.portland, cx, 0.45, cz, 0.24, 0.25, 0.22, 12);
  k.cyl('matte', C.stoneL, cx, 0.45, cz, 0.28, 0.28, 0.035, 12);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * PI * 2;
    k.box('matte', C.stoneL, cx + Math.sin(a) * 0.265, 0.485, cz + Math.cos(a) * 0.265, 0.022, 0.16, 0.022, a);
  }
  k.cyl('matte', C.stoneL, cx, 0.645, cz, 0.285, 0.285, 0.035, 12);
  k.cyl('matte', C.portland, cx, 0.68, cz, 0.22, 0.23, 0.07, 12);
  k.dome('matte', C.verd, cx, 0.75, cz, 0.235, 12, 5);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * PI * 2;
    k.add('matte', T(new THREE.TorusGeometry(0.236, 0.006, 3, 6, PI / 2), cx, 0.75, cz, a, 0, 0).rotateY(0), C.verdD);
  }
  k.cyl('matte', C.portland, cx, 0.975, cz, 0.05, 0.055, 0.1, 8);
  k.plane('glow', 0xffffff, cx, 1.02, cz + 0.052, 0.025, 0.05, 0);
  k.plane('glow', 0xffffff, cx + 0.052, 1.02, cz, 0.025, 0.05, PI / 2);
  k.dome('metal', C.brass, cx, 1.075, cz, 0.05, 8, 3);
  k.cyl('metal', C.brass, cx, 1.115, cz, 0.005, 0.012, 0.14, 4);
  k.ball('metal', C.brass, cx, 1.17, cz, 0.022);
  // west front: two bell towers and a pediment
  for (const s of [-1, 1]) {
    const bx = cx - 0.42, bz = cz + s * 0.13;
    k.box('matte', C.portland, bx, 0, bz, 0.11, 0.66, 0.11);
    k.box('matte', C.stoneL, bx, 0.66, bz, 0.12, 0.02, 0.12);
    k.cyl('matte', C.portland, bx, 0.68, bz, 0.045, 0.05, 0.08, 8);
    k.dome('matte', C.verd, bx, 0.76, bz, 0.05, 8, 3);
    k.cyl('metal', C.brass, bx, 0.8, bz, 0.004, 0.01, 0.08, 4);
  }
  k.gable('matte', C.stoneL, cx - 0.46, 0.4, cz, 0.14, 0.1, 0.3, PI / 2);
  for (let i = 0; i < 4; i++) k.cyl('matte', C.stoneL, cx - 0.48, 0.03, cz - 0.09 + i * 0.06, 0.012, 0.012, 0.37, 5);
  k.plane('glow', 0xffffff, cx - 0.452, 0.12, cz, 0.05, 0.16, -PI / 2);
}

// =====================================================================
// Iron through-arch bridge (tier 1)
function ironBridge(k) {
  k.at(1);
  const x = 0.65, c = riverC(x);
  const z0 = c - RIVER_HW - 0.2, z1 = c + RIVER_HW + 0.2, dy = 0.24;
  // ramps + deck
  const len = z1 - z0;
  k.box('matte', C.stoneD, x, 0, z0 + 0.06, 0.24, dy, 0.12);
  k.box('matte', C.stoneD, x, 0, z1 - 0.06, 0.24, dy, 0.12);
  k.box('metal', C.ironG, x, dy, (z0 + z1) / 2, 0.22, 0.03, len - 0.04);
  k.box('matte', C.pave, x, dy + 0.03, (z0 + z1) / 2, 0.18, 0.006, len - 0.04);
  for (const s of [-1, 1]) {
    k.box('metal', C.ironG, x + s * 0.1, dy + 0.03, (z0 + z1) / 2, 0.012, 0.05, len - 0.04);
    // arch
    k.add('metal', T(new THREE.TorusGeometry(0.5, 0.022, 3, 12, PI), x + s * 0.11, 0.0, c, PI / 2), C.ironG);
    k.add('metal', T(new THREE.TorusGeometry(0.44, 0.01, 3, 12, PI), x + s * 0.11, 0.0, c, PI / 2), C.brassD);
    for (let i = -3; i <= 3; i++) {
      const zz = c + i * 0.12;
      const top = Math.sqrt(Math.max(0, 0.5 * 0.5 - (zz - c) * (zz - c)));
      if (top > dy + 0.04) k.box('metal', C.ironG, x + s * 0.11, dy, zz, 0.01, top - dy, 0.01);
    }
    for (const zz of [z0 + 0.05, z1 - 0.05]) {
      k.box('metal', C.ironG, x + s * 0.11, dy, zz, 0.016, 0.16, 0.016);
      k.box('glow', 0xffffff, x + s * 0.11, dy + 0.16, zz, 0.032, 0.035, 0.032);
    }
  }
  k.box('metal', C.brass, x, 0.5, c, 0.24, 0.02, 0.06);
}

// =====================================================================
// Foundry hall with sawtooth roof, furnace doors and smokestacks
function foundry(k, stacks, gears, seed, L, tier, nStacks) {
  const r = mkRng(seed ^ 0xf0d);
  k.wr = mkRng(seed ^ 0xf0e);
  k.at(tier);
  const [x0, x1, z0, z1] = L;
  const hx0 = x0 + 0.03, hx1 = x1 - 0.03, hz0 = z0 + 0.06, hz1 = z0 + 0.06 + 0.58;
  const W = hx1 - hx0, D = hz1 - hz0, cx = (hx0 + hx1) / 2, cz = (hz0 + hz1) / 2;
  const H = 0.36 + r() * 0.06;
  k.box('matte', C.brick[5], cx, 0, cz, W, H, D);
  k.box('matte', C.stoneD, cx, 0, cz, W + 0.01, 0.05, D + 0.01);
  const nT = Math.max(3, Math.round(W / 0.27));
  const tw = W / nT;
  for (let i = 0; i < nT; i++) {
    const tx = hx0 + tw * (i + 0.5);
    k.gable('matte', C.slate[2], tx, H, cz, D + 0.04, 0.17, tw, PI / 2);
    k.plane('glow', 0xffffff, tx, H + 0.06, hz1 + 0.026, tw * 0.6, 0.05, 0);
  }
  // furnace doors + upper windows on the street face (+z)
  for (let i = 0; i < nT; i++) {
    const tx = hx0 + tw * (i + 0.5);
    if (i % 2 === 0) {
      k.plane('fire', 0xffffff, tx, 0.1, hz1 + 0.003, 0.11, 0.17, 0);
      k.box('matte', C.stoneL, tx, 0.19, hz1, 0.13, 0.02, 0.02);
    } else k.win(tx, 0.24, hz1 + 0.003, 0.08, 0.1, 0, 0.8);
  }
  for (let i = 0; i < nT; i++) k.win(hx0 + tw * (i + 0.5), 0.24, hz0 - 0.003, 0.08, 0.1, PI, 0.6);
  gears.push({ x: hx1 - 0.12, y: H * 0.62, z: hz1 + 0.016, ry: 0, r: 0.085, speed: 1.1, tier });
  gears.push({ x: hx1 - 0.215, y: H * 0.62 + 0.06, z: hz1 + 0.012, ry: 0, r: 0.055, speed: -1.7, tier });
  // coal heaps
  for (let i = 0; i < 3; i++) k.cone('matte', C.coal, hx0 + 0.15 + i * 0.13, 0.012, z1 - 0.12, 0.07, 0.07, 5, r() * 3);
  // stacks
  for (let s = 0; s < nStacks; s++) {
    const sxp = hx0 + W * (0.25 + 0.5 * s), szp = Math.min(z1 - 0.1, hz1 + 0.18);
    const h = 1.55 + r() * 0.35 + (tier - 1) * 0.15;
    k.box('matte', C.brick[3], sxp, 0, szp, 0.24, 0.22, 0.24);
    k.cyl('matte', C.brick[s % 2 ? 0 : 6], sxp, 0.22, szp, 0.065, 0.1, h - 0.22, 8);
    k.cyl('metal', C.iron, sxp, h - 0.16, szp, 0.075, 0.075, 0.035, 8);
    k.cyl('matte', C.soot, sxp, h - 0.04, szp, 0.08, 0.07, 0.06, 8);
    stacks.push({ x: sxp, y: h + 0.04, z: szp, tier });
  }
}

// =====================================================================
// Gasholder (iron frame + tank) with a retort house and stack
function gasworks(k, stacks, seed, gx, gz, tier, withHouse) {
  const r = mkRng(seed ^ 0x9a5);
  k.at(tier);
  const R = 0.34;
  k.box('matte', C.stoneD, gx, 0, gz, R * 2 + 0.08, 0.04, R * 2 + 0.08);
  k.cyl('metal', C.gasT, gx, 0.04, gz, R, R, 0.42 + r() * 0.1, 14);
  k.cyl('metal', C.rust, gx, 0.46, gz, R * 0.92, R, 0.06, 14);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * PI * 2;
    k.box('metal', C.ironG, gx + Math.sin(a) * (R + 0.04), 0.04, gz + Math.cos(a) * (R + 0.04), 0.03, 0.74, 0.03, a);
  }
  for (const y of [0.38, 0.76]) k.ring('metal', C.ironG, gx, y, gz, R + 0.04, 0.014, 16);
  if (withHouse) {
    const hx = 0.62, hz = 2.42;
    k.box('matte', C.brick[1], hx, 0, hz, 0.34, 0.36, 0.56);
    k.gable('matte', C.slate[0], hx, 0.36, hz, 0.6, 0.14, 0.38, PI / 2);
    k.plane('fire', 0xffffff, hx + 0.172, 0.1, hz, 0.1, 0.14, PI / 2);
    k.win(hx + 0.172, 0.26, hz - 0.16, 0.06, 0.08, PI / 2, 0.9);
    k.win(hx + 0.172, 0.26, hz + 0.16, 0.06, 0.08, PI / 2, 0.9);
    const sxp = 0.62, szp = 2.92, h = 1.45;
    k.box('matte', C.brick[3], sxp, 0, szp, 0.2, 0.2, 0.2);
    k.cyl('matte', C.brick[2], sxp, 0.2, szp, 0.055, 0.085, h - 0.2, 8);
    k.cyl('metal', C.brass, sxp, h - 0.12, szp, 0.065, 0.065, 0.03, 8);
    stacks.push({ x: sxp, y: h + 0.03, z: szp, tier });
  }
}

// =====================================================================
// Park (tiers 1-4) that the tier-5 spire rises from
function park(k, seed) {
  const r = mkRng(seed ^ 0x9a7c);
  const [x0, x1, z0, z1] = LOTS.hero;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  k.at(1);
  k.box('matte', C.lawn, cx, 0.012, cz, x1 - x0, 0.02, z1 - z0);
  k.box('matte', C.path, cx, 0.012, cz, x1 - x0, 0.026, 0.07);
  k.box('matte', C.path, cx, 0.012, cz, 0.07, 0.026, z1 - z0);
  // railings
  for (const zz of [z0, z1]) k.box('metal', C.ironG, cx, 0.03, zz, x1 - x0, 0.05, 0.01);
  for (const xx of [x0, x1]) k.box('metal', C.ironG, xx, 0.03, cz, 0.01, 0.05, z1 - z0);
  // fountain + bandstand (removed when the spire arrives)
  k.at(1, 4);
  k.cyl('matte', C.stoneL, cx, 0.03, cz, 0.13, 0.14, 0.05, 10);
  k.cyl('water', 0xffffff, cx, 0.08, cz, 0.11, 0.11, 0.005, 10);
  k.cyl('matte', C.stoneL, cx, 0.03, cz, 0.025, 0.035, 0.16, 6);
  k.at(2, 4);
  const bx = cx + 0.36, bz = cz - 0.42;
  k.cyl('matte', C.stoneL, bx, 0.03, bz, 0.13, 0.14, 0.05, 8);
  for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2; k.box('metal', C.ironG, bx + Math.sin(a) * 0.11, 0.08, bz + Math.cos(a) * 0.11, 0.012, 0.16, 0.012); }
  k.cone('metal', C.copper, bx, 0.24, bz, 0.15, 0.1, 8);
  k.ball('metal', C.brass, bx, 0.35, bz, 0.02);
  // trees: those inside the future glass cross are gone at tier 5
  for (let i = 0; i < 26; i++) {
    const tx = x0 + 0.08 + r() * (x1 - x0 - 0.16), tz = z0 + 0.08 + r() * (z1 - z0 - 0.16);
    const s = 0.75 + r() * 0.5, lc = pick(r, C.leaf);
    if (Math.abs(tx - cx) < 0.06 || Math.abs(tz - cz) < 0.06) continue;
    if (Math.abs(tx - bx) < 0.2 && Math.abs(tz - bz) < 0.2) continue;
    if (Math.hypot(tx - cx, tz - cz) < 0.2) continue;
    const inCross = Math.abs(tz - cz) < 0.36 || Math.abs(tx - cx) < 0.42;
    k.at(1, inCross ? 4 : 99);
    tree(k, tx, tz, s, lc);
  }
  k.at(1);
}

function tree(k, x, z, s, col) {
  k.cyl('matte', C.trunk, x, 0.03, z, 0.012 * s, 0.018 * s, 0.12 * s, 4);
  k.ball('matte', col, x, 0.03 + 0.17 * s, z, 0.085 * s);
  k.ball('matte', col, x + 0.03 * s, 0.03 + 0.24 * s, z - 0.02 * s, 0.06 * s);
}

// =====================================================================
// Parliament hall with lancet windows and a ceremonial tower (tier 2)
function parliament(k, seed) {
  k.wr = mkRng(seed ^ 0x9a41);
  k.at(2);
  const hx0 = -2.58, hx1 = -1.55, z0 = 0.12, z1 = 0.46, H = 0.55;
  const cx = (hx0 + hx1) / 2, cz = (z0 + z1) / 2, W = hx1 - hx0, D = z1 - z0;
  k.box('matte', C.stoneD, cx, 0, cz, W + 0.04, 0.06, D + 0.04);
  k.box('matte', C.stone, cx, 0, cz, W, H, D);
  k.gable('matte', C.slate[1], cx, H, cz, W, 0.2, D);
  k.box('metal', C.brassD, cx, H - 0.02, cz, W + 0.01, 0.02, D + 0.01);
  for (let x = hx0 + 0.05; x <= hx1 - 0.04; x += 0.1) {
    for (const s of [-1, 1]) {
      const zz = s > 0 ? z1 : z0;
      k.box('matte', C.stoneD, x, 0, zz, 0.025, H + 0.02, 0.025);
      k.cone('matte', C.stone, x, H + 0.02, zz, 0.018, 0.12, 4, PI / 4);
    }
    if (x < hx1 - 0.08) for (const y of [0.17, 0.39]) {
      k.win(x + 0.05, y, z1 + 0.003, 0.04, 0.15, 0, 0.8);
      k.win(x + 0.05, y, z0 - 0.003, 0.04, 0.15, PI, 0.5);
    }
  }
  // central fleche
  k.box('matte', C.stone, cx, H + 0.08, cz, 0.1, 0.16, 0.1);
  k.cone('matte', C.verdD, cx, H + 0.24, cz, 0.07, 0.4, 4, PI / 4);
  k.cyl('metal', C.brass, cx, H + 0.62, cz, 0.004, 0.01, 0.1, 4);
  // ceremonial west tower
  const tx = -2.74, tz = 0.3;
  k.box('matte', C.stoneD, tx, 0, tz, 0.34, 0.07, 0.34);
  k.box('matte', C.stone, tx, 0, tz, 0.3, 1.28, 0.3);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    k.box('matte', C.stoneD, tx + dx * 0.15, 0, tz + dz * 0.15, 0.05, 1.34, 0.05);
    k.cone('matte', C.stone, tx + dx * 0.15, 1.34, tz + dz * 0.15, 0.03, 0.16, 4, PI / 4);
  }
  for (let lv = 0; lv < 3; lv++) for (let f = 0; f < 4; f++) {
    const ry = f * PI / 2;
    k.win(tx + FX(ry) * 0.152, 0.4 + lv * 0.3, tz + FZ(ry) * 0.152, 0.05, 0.18, ry, 0.75);
  }
  k.box('metal', C.brass, tx, 1.26, tz, 0.32, 0.025, 0.32);
  k.cone('matte', C.slate[0], tx, 1.285, tz, 0.2, 0.26, 4, PI / 4);
  k.cyl('metal', C.brass, tx, 1.54, tz, 0.006, 0.006, 0.3, 4);
  k.add('matte', T(new THREE.PlaneGeometry(0.12, 0.07), tx + 0.06, 1.79, tz, 0), 0xf0a030);
}

// =====================================================================
// Brass observatory on a brick tower (tier 2)
function observatory(k, gears, seed) {
  k.wr = mkRng(seed ^ 0x0b5);
  k.at(2);
  const x = 2.0, z = 0.15;
  k.box('matte', C.stoneD, x, 0, z, 0.76, 0.32, 0.76);
  k.box('matte', C.stoneL, x, 0.32, z, 0.8, 0.03, 0.8);
  k.box('matte', C.brick[2], x, 0.35, z, 0.52, 1.25, 0.52);
  for (let lv = 0; lv < 4; lv++) for (let f = 0; f < 4; f++) {
    const ry = f * PI / 2;
    for (const o of [-0.12, 0.12]) k.win(x + FX(ry) * 0.262 + FZ(ry) * o, 0.55 + lv * 0.27, z + FZ(ry) * 0.262 - FX(ry) * o, 0.06, 0.13, ry, 0.6);
  }
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box('metal', C.brassD, x + dx * 0.26, 0.35, z + dz * 0.26, 0.035, 1.27, 0.035);
  k.box('metal', C.brass, x, 1.6, z, 0.58, 0.04, 0.58);
  k.cyl('matte', C.stoneL, x, 1.64, z, 0.27, 0.28, 0.16, 12);
  for (let i = 0; i < 12; i++) { const a = i / 12 * PI * 2; k.plane('glow', 0xffffff, x + Math.sin(a) * 0.272, 1.72, z + Math.cos(a) * 0.272, 0.05, 0.06, a); }
  k.dome('metal', C.brass, x, 1.8, z, 0.28, 12, 5);
  for (let i = 0; i < 6; i++) k.add('metal', T(new THREE.TorusGeometry(0.282, 0.006, 3, 6, PI / 2), x, 1.8, z, i / 6 * PI * 2), C.copper);
  // telescope
  k.beam('metal', C.copper, x - 0.02, 1.95, z + 0.02, x - 0.32, 2.62, z + 0.3, 0.045, 8);
  k.beam('metal', C.brass, x - 0.3, 2.58, z + 0.28, x - 0.36, 2.71, z + 0.34, 0.055, 8);
  k.ball('metal', C.brass, x, 2.08, z, 0.03);
  gears.push({ x: x + 0.268, y: 1.05, z, ry: PI / 2, r: 0.12, speed: 0.6, tier: 2 });
  gears.push({ x: x + 0.268, y: 1.24, z: z + 0.15, ry: PI / 2, r: 0.07, speed: -1.03, tier: 2 });
}

// =====================================================================
// Engine Exchange: brick and brass tower with a verdigris dome (tier 3)
function exchange(k, gears, seed) {
  k.wr = mkRng(seed ^ 0xe8c);
  k.at(3);
  const x = -1.75, z = -1.85;
  k.box('matte', C.stoneD, x, 0, z, 0.68, 0.08, 0.68);
  k.box('matte', C.brick[0], x, 0, z, 0.6, 1.3, 0.6);
  k.box('matte', C.stoneL, x, 1.3, z, 0.66, 0.05, 0.66);
  for (let lv = 0; lv < 4; lv++) for (let f = 0; f < 4; f++) {
    const ry = f * PI / 2;
    for (const o of [-0.17, 0, 0.17]) k.win(x + FX(ry) * 0.302 + FZ(ry) * o, 0.18 + lv * 0.29, z + FZ(ry) * 0.302 - FX(ry) * o, 0.07, 0.16, ry, 0.65);
  }
  k.box('matte', C.brick[6], x, 1.35, z, 0.46, 1.4, 0.46);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.box('metal', C.brass, x + dx * 0.23, 1.35, z + dz * 0.23, 0.04, 1.42, 0.04);
  for (let lv = 0; lv < 5; lv++) for (let f = 0; f < 4; f++) {
    const ry = f * PI / 2;
    for (const o of [-0.12, 0, 0.12]) k.win(x + FX(ry) * 0.232 + FZ(ry) * o, 1.52 + lv * 0.25, z + FZ(ry) * 0.232 - FX(ry) * o, 0.07, 0.14, ry, 0.65);
  }
  k.box('metal', C.brass, x, 2.75, z, 0.52, 0.04, 0.52);
  k.cyl('matte', C.stoneL, x, 2.79, z, 0.2, 0.21, 0.22, 12);
  for (let i = 0; i < 12; i++) { const a = i / 12 * PI * 2; k.plane('glow', 0xffffff, x + Math.sin(a) * 0.202, 2.9, z + Math.cos(a) * 0.202, 0.04, 0.1, a); }
  k.dome('matte', C.verd, x, 3.01, z, 0.22, 12, 5);
  for (let i = 0; i < 8; i++) k.add('matte', T(new THREE.TorusGeometry(0.222, 0.006, 3, 6, PI / 2), x, 3.01, z, i / 8 * PI * 2), C.verdD);
  k.cyl('matte', C.stoneL, x, 3.22, z, 0.05, 0.055, 0.1, 8);
  k.dome('metal', C.brass, x, 3.32, z, 0.055, 8, 3);
  k.cyl('metal', C.brass, x, 3.36, z, 0.006, 0.015, 0.5, 4);
  k.ball('metal', C.brass, x, 3.6, z, 0.025);
  // brass steam pipes up two corners
  for (const [dx, dz] of [[1, 1], [-1, 1]]) {
    k.cyl('metal', C.brassD, x + dx * 0.33, 0.05, z + dz * 0.33, 0.022, 0.022, 2.4, 6);
    k.cyl('metal', C.copper, x + dx * 0.33, 2.45, z + dz * 0.33, 0.035, 0.022, 0.08, 6);
    for (const y of [0.6, 1.4, 2.2]) k.box('metal', C.iron, x + dx * 0.31, y, z + dz * 0.31, 0.05, 0.02, 0.05);
  }
  gears.push({ x: x + 0.31, y: 0.95, z: z - 0.08, ry: PI / 2, r: 0.14, speed: 0.5, tier: 3 });
  gears.push({ x: x + 0.31, y: 1.12, z: z + 0.13, ry: PI / 2, r: 0.085, speed: -0.82, tier: 3 });
  gears.push({ x, y: 2.15, z: z + 0.245, ry: 0, r: 0.12, speed: -0.4, tier: 3 });
}

// =====================================================================
// Tower bridge with bascule deck and high walkway (tier 3)
function towerBridge(k) {
  k.at(3);
  const x = -2.45, c = riverC(x);
  const zA = c - 0.24, zB = c + 0.24;
  const dy = 0.3;
  for (const zz of [zA, zB]) {
    k.box('matte', C.stoneD, x, 0.02, zz, 0.26, 0.12, 0.26);
    k.box('matte', C.stone, x, 0.1, zz, 0.2, 1.0, 0.2);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      k.box('matte', C.stoneD, x + dx * 0.1, 0.1, zz + dz * 0.1, 0.04, 1.04, 0.04);
      k.cone('matte', C.stone, x + dx * 0.1, 1.14, zz + dz * 0.1, 0.025, 0.14, 4, PI / 4);
    }
    k.cone('matte', C.slate[0], x, 1.1, zz, 0.15, 0.28, 4, PI / 4);
    k.cyl('metal', C.brass, x, 1.38, zz, 0.005, 0.01, 0.1, 4);
    for (let f = 0; f < 4; f++) {
      const ry = f * PI / 2;
      for (const y of [0.5, 0.78]) k.plane('glow', 0xffffff, x + FX(ry) * 0.102, y, zz + FZ(ry) * 0.102, 0.04, 0.12, ry);
    }
  }
  // bascule deck between towers, side spans to banks
  k.box('metal', C.ironG, x, dy, c, 0.2, 0.03, zB - zA);
  for (const [za, zb] of [[c - RIVER_HW - 0.2, zA - 0.1], [zB + 0.1, c + RIVER_HW + 0.2]]) {
    k.box('metal', C.ironG, x, dy, (za + zb) / 2, 0.2, 0.03, zb - za);
    for (const s of [-1, 1]) {
      const zt = za < zA ? zA - 0.08 : zB + 0.08, zl = za < zA ? za : zb;
      k.beam('metal', C.brassD, x + s * 0.09, 0.95, zt, x + s * 0.09, dy + 0.03, zl, 0.012);
    }
  }
  k.box('matte', C.stoneD, x, 0, c - RIVER_HW - 0.14, 0.22, dy, 0.12);
  k.box('matte', C.stoneD, x, 0, c + RIVER_HW + 0.14, 0.22, dy, 0.12);
  // high walkways
  for (const s of [-1, 1]) k.box('metal', C.ironG, x + s * 0.06, 0.86, c, 0.05, 0.07, zB - zA - 0.2);
  k.box('metal', C.brass, x, 0.93, c, 0.18, 0.012, zB - zA - 0.2);
}

// =====================================================================
// Mooring & telegraph mast: iron lattice with a glowing lift shaft (tier 4)
function mastTower(k, seed) {
  k.at(4);
  const x = -2.5, z = -0.9;
  k.box('matte', C.stoneD, x, 0, z, 0.56, 0.08, 0.56);
  k.box('matte', C.brick[4], x, 0, z, 0.48, 0.9, 0.48);
  k.box('matte', C.stoneL, x, 0.9, z, 0.54, 0.04, 0.54);
  k.wr = mkRng(seed ^ 0x3a57);
  for (let f = 0; f < 4; f++) {
    const ry = f * PI / 2;
    k.plane('glow', 0xffffff, x + FX(ry) * 0.242, 0.14, z + FZ(ry) * 0.242, 0.12, 0.22, ry);
    for (const o of [-0.14, 0.14]) k.win(x + FX(ry) * 0.242 + FZ(ry) * o, 0.55, z + FZ(ry) * 0.242 - FX(ry) * o, 0.06, 0.18, ry, 0.7);
  }
  const y0 = 0.94, y1 = 5.05, b0 = 0.2, b1 = 0.07;
  const wAt = y => b0 + (b1 - b0) * (y - y0) / (y1 - y0);
  for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.beam('metal', C.iron, x + dx * b0, y0, z + dz * b0, x + dx * b1, y1, z + dz * b1, 0.022);
  const N = 5;
  for (let i = 0; i < N; i++) {
    const ya = y0 + (y1 - y0) * i / N, yb = y0 + (y1 - y0) * (i + 1) / N, wa = wAt(ya), wb = wAt(yb);
    const crn = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let f = 0; f < 4; f++) {
      const [ax, az] = crn[f], [bx, bz] = crn[(f + 1) % 4];
      k.beam('metal', C.ironG, x + ax * wa, ya, z + az * wa, x + bx * wb, yb, z + bz * wb, 0.008);
      k.beam('metal', C.ironG, x + bx * wa, ya, z + bz * wa, x + ax * wb, yb, z + az * wb, 0.008);
    }
  }
  for (const y of [2.5, 4.0]) {
    const w = wAt(y) * 2 + 0.16;
    k.box('metal', C.brass, x, y, z, w, 0.04, w);
    k.box('metal', C.brassD, x, y + 0.04, z, w, 0.04, 0.01);
    k.plane('glow', 0xffffff, x, y - 0.002, z + w / 2 + 0.001, w * 0.8, 0.02, 0);
  }
  k.box('glow', 0xffffff, x, y0, z, 0.04, y1 - y0, 0.04);
  k.cyl('metal', C.brass, x, y1, z, 0.12, 0.08, 0.22, 8);
  k.ring('metal', C.copper, x, y1 + 0.24, z, 0.15, 0.018, 12);
  k.cyl('metal', C.brass, x, y1 + 0.22, z, 0.01, 0.03, 0.72, 5);
  k.ball('fire', 0xffffff, x, y1 + 0.96, z, 0.04, 0);
}

// =====================================================================
// Gearworks: tall brick tower with a giant clockwork face and its own stack (tier 4)
function gearworks(k, gears, stacks, seed) {
  k.wr = mkRng(seed ^ 0x9ea5);
  k.at(4);
  const x = 2.25, z = -1.15;
  const W = 0.56, D = 0.5, H = 3.4;
  k.box('matte', C.stoneD, x, 0, z, W + 0.08, 0.1, D + 0.08);
  k.box('matte', C.brick[6], x, 0, z, W, H, D);
  for (const y of [0.9, 1.8, 2.7]) k.box('matte', C.stoneL, x, y, z, W + 0.03, 0.04, D + 0.03);
  for (let lv = 0; lv < 11; lv++) {
    const y = 0.25 + lv * 0.29;
    for (const o of [-0.17, 0, 0.17]) {
      if (!(lv >= 6 && lv <= 9 && Math.abs(o) < 0.2)) k.win(x + o, y, z + D / 2 + 0.003, 0.07, 0.15, 0, 0.6);
      k.win(x + W / 2 + 0.003, y, z + o * 0.8, 0.07, 0.15, PI / 2, 0.55);
      k.win(x - W / 2 - 0.003, y, z + o * 0.8, 0.07, 0.15, -PI / 2, 0.55);
    }
  }
  // brass mansard and cupola
  k.add('metal', T(new THREE.CylinderGeometry(0.26, 0.4, 0.42, 4, 1).translate(0, 0.21, 0), x, H, z, PI / 4).scale(1, 1, 1), C.copper);
  k.cyl('metal', C.brass, x, H + 0.42, z, 0.1, 0.12, 0.16, 8);
  for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2; k.plane('glow', 0xffffff, x + Math.sin(a) * 0.112, H + 0.5, z + Math.cos(a) * 0.112, 0.04, 0.08, a); }
  k.dome('matte', C.verd, x, H + 0.58, z, 0.12, 8, 4);
  k.cyl('metal', C.brass, x, H + 0.68, z, 0.006, 0.014, 0.35, 4);
  // giant clockwork face on the street side
  k.cyl('metal', C.brassD, x, 2.4, z + D / 2, 0.3, 0.3, 0.02, 16, 0);
  k.add('metal', T(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 16).rotateX(PI / 2), x, 2.4, z + D / 2 + 0.005), C.brassD);
  gears.push({ x, y: 2.4, z: z + D / 2 + 0.035, ry: 0, r: 0.24, speed: 0.3, tier: 4 });
  gears.push({ x: x - 0.2, y: 2.0, z: z + D / 2 + 0.03, ry: 0, r: 0.12, speed: -0.6, tier: 4 });
  gears.push({ x: x + 0.17, y: 2.75, z: z + D / 2 + 0.045, ry: 0, r: 0.09, speed: -0.8, tier: 4 });
  gears.push({ x: x + W / 2 + 0.02, y: 3.05, z, ry: PI / 2, r: 0.14, speed: 0.45, tier: 4 });
  // attached stack at the back corner
  const sxp = x + 0.2, szp = z - 0.33;
  k.box('matte', C.brick[3], sxp, 0, szp, 0.22, 0.4, 0.22);
  k.cyl('matte', C.brick[0], sxp, 0.4, szp, 0.075, 0.11, 4.4, 8);
  for (const y of [1.6, 3.0, 4.55]) k.cyl('metal', C.brass, sxp, y, szp, 0.095, 0.095, 0.04, 8);
  k.cyl('matte', C.soot, sxp, 4.8, szp, 0.09, 0.08, 0.06, 8);
  stacks.push({ x: sxp, y: 4.9, z: szp, tier: 4 });
}

// =====================================================================
// Boiler house with three tall brass-banded stacks (tier 4)
function boilerStacks(k, stacks) {
  k.at(4);
  const x = 0.12;
  k.box('matte', C.brick[1], x, 0, 2.64, 0.4, 0.5, 1.0);
  k.gable('matte', C.slate[3], x, 0.5, 2.64, 1.02, 0.14, 0.42, PI / 2);
  k.plane('fire', 0xffffff, x, 0.1, 3.142, 0.12, 0.17, 0);
  k.plane('fire', 0xffffff, x + 0.202, 0.1, 2.45, 0.1, 0.15, PI / 2);
  k.plane('fire', 0xffffff, x + 0.202, 0.1, 2.85, 0.1, 0.15, PI / 2);
  const hs = [2.4, 2.75, 2.45];
  [2.3, 2.64, 2.98].forEach((zz, i) => {
    const h = hs[i];
    k.cyl('matte', C.brick[i * 2], x, 0.6, zz, 0.06, 0.09, h - 0.6, 8);
    for (const y of [1.2, h - 0.15]) k.cyl('metal', C.brass, x, y, zz, 0.08, 0.08, 0.035, 8);
    stacks.push({ x, y: h + 0.02, z: zz, tier: 4 });
  });
  k.beam('metal', C.brassD, x - 0.12, 0.52, 2.3, x - 0.12, 0.52, 2.98, 0.025, 6);
}

// =====================================================================
// Tier 5: the Clockwork Spire rising from a crystal palace, airship moored at its mast
function heroSpire(k, gears, clocks, stacks, seed) {
  k.wr = mkRng(seed ^ 0x5b1e);
  k.at(5);
  const cx = -0.15, cz = -2.3;
  // plinths
  k.box('matte', C.stoneL, cx, 0.02, cz, 1.32, 0.06, 0.64);
  k.box('matte', C.stoneL, cx, 0.02, cz, 0.76, 0.06, 1.56);
  // nave (along x) and transept (along z): glass walls + barrel vaults with brass ribs
  const naveL = 1.26, naveR = 0.27, naveH = 0.3;
  const trL = 1.5, trR = 0.33, trH = 0.42;
  k.box('glass', 0xffffff, cx, 0.08, cz, naveL, naveH, naveR * 2);
  k.box('glass', 0xffffff, cx, 0.08, cz, trR * 2, trH, trL);
  k.add('glass', T(new THREE.CylinderGeometry(naveR, naveR, naveL, 10, 1, true, 0, PI), cx, 0.08 + naveH, cz, 0, 0, PI / 2), 0xffffff);
  k.add('glass', T(new THREE.CylinderGeometry(trR, trR, trL, 10, 1, true, PI / 2, PI), cx, 0.08 + trH, cz, 0, PI / 2, 0), 0xffffff);
  for (const s of [-1, 1]) {
    k.add('glass', T(new THREE.CircleGeometry(naveR, 10, 0, PI), cx + s * naveL / 2, 0.08 + naveH, cz, s * PI / 2), 0xffffff);
    k.add('glass', T(new THREE.CircleGeometry(trR, 10, 0, PI), cx, 0.08 + trH, cz + s * trL / 2, s > 0 ? 0 : PI), 0xffffff);
  }
  for (let i = 0; i <= 8; i++) {
    const xx = cx - naveL / 2 + naveL * i / 8;
    k.add('metal', T(new THREE.TorusGeometry(naveR + 0.004, 0.01, 3, 10, PI), xx, 0.08 + naveH, cz, PI / 2), C.brass);
    for (const s of [-1, 1]) k.box('metal', C.brass, xx, 0.08, cz + s * naveR, 0.014, naveH, 0.014);
  }
  for (let i = 0; i <= 8; i++) {
    const zz = cz - trL / 2 + trL * i / 8;
    k.add('metal', T(new THREE.TorusGeometry(trR + 0.004, 0.011, 3, 10, PI), cx, 0.08 + trH, zz, 0), C.brass);
    for (const s of [-1, 1]) k.box('metal', C.brass, cx + s * trR, 0.08, zz, 0.014, trH, 0.014);
  }
  for (const s of [-1, 1]) {
    k.box('metal', C.brassD, cx, 0.08 + naveH, cz + s * naveR, naveL, 0.016, 0.016);
    k.box('metal', C.brassD, cx + s * trR, 0.08 + trH, cz, 0.016, 0.016, trL);
  }
  // greenhouse interior: trees and warm lamps under the glass
  for (const [dx, dz] of [[-0.45, 0.08], [0.42, -0.1], [-0.05, 0.6], [0.06, -0.58], [-0.3, -0.1], [0.3, 0.12]]) tree(k, cx + dx, cz + dz, 0.8, C.leaf[1]);
  for (const [dx, dz] of [[-0.55, 0], [0.55, 0], [0, 0.66], [0, -0.66]]) k.box('glow', 0xffffff, cx + dx, 0.08, cz + dz, 0.04, 0.12, 0.04);
  // the spire
  const s1y = 0.08, s1h = 2.3;
  k.cyl('matte', C.brick[0], cx, s1y, cz, 0.34, 0.4, s1h, 8);
  for (const y of [0.9, 1.6, 2.3]) k.cyl('metal', C.brass, cx, y, cz, 0.37 - (y - 0.08) * 0.026, 0.39 - (y - 0.08) * 0.026, 0.05, 8);
  for (let i = 0; i < 8; i++) {
    const a = i * PI / 4 + PI / 8, ap = 0.37 * Math.cos(PI / 8) + 0.004;
    for (let lv = 0; lv < 5; lv++) {
      const y = 1.05 + lv * 0.25, rr = ap - (y - 0.08) * 0.026;
      k.win(cx + Math.sin(a) * rr, y, cz + Math.cos(a) * rr, 0.07, 0.15, a, 0.75);
    }
    k.plane('glow', 0xffffff, cx + Math.sin(a) * (ap + 0.012), 0.62, cz + Math.cos(a) * (ap + 0.012), 0.08, 0.16, a);
  }
  // horizontal clockwork rings
  k.cyl('metal', C.iron, cx, 2.38, cz, 0.5, 0.5, 0.03, 16);
  gears.push({ x: cx, y: 2.44, z: cz, rx: -PI / 2, ry: 0, r: 0.56, speed: 0.25, tier: 5 });
  // stage 2: brass drum with four clock bays
  k.add('metal', T(new THREE.CylinderGeometry(0.28, 0.32, 1.6, 8).translate(0, 0.8, 0), cx, 2.5, cz, -PI / 8), C.copper);
  for (let f = 0; f < 4; f++) {
    const ry = f * PI / 2;
    const bx = cx + FX(ry) * 0.27, bz = cz + FZ(ry) * 0.27;
    k.box('matte', C.stoneL, bx, 3.08, bz, 0.34, 0.36, 0.1, ry);
    k.gable('matte', C.verdD, bx, 3.44, bz, 0.36, 0.12, 0.12, ry);
    clockFace(k, clocks, cx + FX(ry) * 0.322, 3.26, cz + FZ(ry) * 0.322, ry, 0.14, 5);
    k.plane('glow', 0xffffff, cx + FX(ry + PI / 4) * 0.285, 2.85, cz + FZ(ry + PI / 4) * 0.285, 0.06, 0.4, ry + PI / 4);
    k.plane('glow', 0xffffff, cx + FX(ry + PI / 4) * 0.265, 3.65, cz + FZ(ry + PI / 4) * 0.265, 0.05, 0.4, ry + PI / 4);
  }
  k.cyl('metal', C.brass, cx, 4.08, cz, 0.33, 0.3, 0.05, 8);
  gears.push({ x: cx, y: 4.16, z: cz, rx: -PI / 2, ry: 0, r: 0.44, speed: -0.38, tier: 5 });
  for (let i = 0; i < 4; i++) {
    const a = i * PI / 2 + PI / 4;
    k.cone('metal', C.brass, cx + Math.sin(a) * 0.36, 4.08, cz + Math.cos(a) * 0.36, 0.03, 0.4, 4);
    k.beam('metal', C.brassD, cx + Math.sin(a) * 0.36, 4.1, cz + Math.cos(a) * 0.36, cx + Math.sin(a) * 0.16, 5.2, cz + Math.cos(a) * 0.16, 0.012);
  }
  // stage 3: verdigris taper with glowing slits
  k.cyl('matte', C.verdD, cx, 4.13, cz, 0.16, 0.24, 1.7, 8);
  for (let i = 0; i < 8; i++) {
    const a = i * PI / 4 + PI / 8;
    k.plane('glow', 0xffffff, cx + Math.sin(a) * 0.192, 5.0, cz + Math.cos(a) * 0.192, 0.035, 0.9, a);
  }
  k.ring('metal', C.brass, cx, 5.83, cz, 0.2, 0.018, 12);
  k.dome('matte', C.verd, cx, 5.83, cz, 0.19, 10, 4);
  k.cyl('glow', 0xffffff, cx, 6.0, cz, 0.06, 0.07, 0.16, 8);
  k.cone('metal', C.brass, cx, 6.16, cz, 0.08, 0.1, 8);
  // mooring mast
  k.cyl('metal', C.brass, cx, 6.26, cz, 0.022, 0.035, 2.2, 6);
  for (const y of [6.8, 7.4]) k.ring('metal', C.copper, cx, y, cz, 0.05, 0.01, 8);
  k.ring('metal', C.brass, cx, 7.95, cz, 0.08, 0.014, 10);
  k.cyl('metal', C.copper, cx, 7.92, cz, 0.05, 0.05, 0.06, 8);
  k.ball('fire', 0xffffff, cx, 8.5, cz, 0.06, 1);
  // steam vents above the glass
  stacks.push({ x: cx + 0.3, y: 0.9, z: cz + 0.05, tier: 5, steam: true });
  stacks.push({ x: cx - 0.05, y: 2.5, z: cz - 0.46, tier: 5, steam: true });
  k.cyl('metal', C.brass, cx + 0.3, 0.6, cz + 0.05, 0.025, 0.025, 0.3, 6);
}

// =====================================================================
// Instanced geometries
function gearGeo() {
  const parts = [];
  parts.push(norm(new THREE.CylinderGeometry(1, 1, 0.16, 14).rotateX(PI / 2)));
  const teeth = 10;
  for (let i = 0; i < teeth; i++) parts.push(norm(new THREE.BoxGeometry(0.28, 0.3, 0.16).translate(0, 1.08, 0).rotateZ(i * PI * 2 / teeth)));
  parts.push(norm(new THREE.CylinderGeometry(0.28, 0.28, 0.3, 8).rotateX(PI / 2)));
  for (let i = 0; i < 4; i++) parts.push(norm(new THREE.BoxGeometry(0.1, 1.6, 0.2).rotateZ(i * PI / 4)));
  return mergeGeometries(parts, false);
}

function shipHullGeo() {
  const k = new Kit(5);
  k.add('h', new THREE.SphereGeometry(1, 12, 7).scale(0.42, 0.15, 0.15), C.bag);
  for (const bx of [-0.22, 0, 0.22]) {
    const rr = 0.15 * Math.sqrt(1 - (bx / 0.42) ** 2) + 0.004;
    k.add('h', new THREE.TorusGeometry(rr, 0.008, 3, 12).rotateY(PI / 2).translate(bx, 0, 0), C.brass);
  }
  k.add('h', new THREE.SphereGeometry(0.035, 6, 4).translate(0.42, 0, 0), C.brass);
  k.add('h', new THREE.BoxGeometry(0.14, 0.12, 0.008).translate(-0.37, 0.06, 0), C.bagB);
  k.add('h', new THREE.BoxGeometry(0.14, 0.12, 0.008).translate(-0.37, -0.06, 0), C.bagB);
  k.add('h', new THREE.BoxGeometry(0.14, 0.008, 0.24).translate(-0.37, 0, 0), C.bagB);
  k.add('h', new THREE.BoxGeometry(0.24, 0.06, 0.08).translate(0, -0.205, 0), C.wood);
  k.add('h', new THREE.BoxGeometry(0.26, 0.012, 0.09).translate(0, -0.238, 0), C.brass);
  k.add('h', new THREE.BoxGeometry(0.06, 0.04, 0.06).translate(0.11, -0.2, 0), C.brassD);
  for (const sx of [-0.09, 0.09]) for (const sz of [-0.03, 0.03]) k.add('h', new THREE.BoxGeometry(0.008, 0.06, 0.008).translate(sx, -0.15, sz), C.iron);
  return mergeGeometries(k.lists.h, false);
}

function shipGlowGeo() {
  const parts = [];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    parts.push(norm(new THREE.PlaneGeometry(0.03, 0.022).rotateY(s > 0 ? 0 : PI).translate(-0.08 + i * 0.055, -0.2, s * 0.0415)));
  }
  parts.push(norm(new THREE.PlaneGeometry(0.02, 0.02).rotateY(PI / 2).translate(0.141, -0.2, 0)));
  return mergeGeometries(parts, false);
}

function propGeo() {
  const parts = [
    norm(new THREE.BoxGeometry(0.01, 0.2, 0.03)),
    norm(new THREE.BoxGeometry(0.01, 0.03, 0.2)),
    norm(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 6).rotateZ(PI / 2)),
  ];
  return mergeGeometries(parts, false);
}
