// Particles, telegraph decals, shockwaves, camera shake.
import * as THREE from 'three';
import { A, meshParts } from './assets.js';

const rand = (a, b) => a + Math.random() * (b - a);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();

class Pool {
  constructor(scene, geo, mat, max) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    if (mat.vertexColors !== undefined) this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.items = []; this.max = max; scene.add(this.mesh);
  }
  spawn(o) { if (this.items.length >= this.max) this.items.shift(); this.items.push(o); return o; }
  update(dt, g = -18) {
    const it = this.items; let n = 0;
    for (let i = it.length - 1; i >= 0; i--) {
      const p = it[i]; p.t += dt;
      if (p.t >= p.life) { it.splice(i, 1); continue; }
    }
    for (const p of it) {
      p.vel.y += g * p.grav * dt; p.vel.multiplyScalar(1 - p.drag * dt);
      p.pos.addScaledVector(p.vel, dt);
      if (p.floor !== undefined && p.pos.y < p.floor) { p.pos.y = p.floor; p.vel.y *= -0.35; p.vel.x *= 0.7; p.vel.z *= 0.7; }
      p.rot.x += p.spin.x * dt; p.rot.y += p.spin.y * dt; p.rot.z += p.spin.z * dt;
      const k = p.t / p.life;
      const sc = p.size * (p.grow ? (0.4 + k * p.grow) : 1) * (k > 0.7 ? (1 - (k - 0.7) / 0.3) : 1);
      _m.compose(p.pos, _q.setFromEuler(_e.set(p.rot.x, p.rot.y, p.rot.z)), _s.set(sc, sc, sc));
      this.mesh.setMatrixAt(n, _m);
      if (this.mesh.instanceColor) this.mesh.instanceColor.setXYZ(n, p.color.r, p.color.g, p.color.b);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

export function createFX(scene, camera) {
  const sparkMat = new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: false });
  const sparks = new Pool(scene, new THREE.OctahedronGeometry(0.12, 0), sparkMat, 500);
  const dustParts = meshParts('dust');
  const dustMat = new THREE.MeshStandardMaterial({ color: '#fff1e6', roughness: 1, flatShading: true });
  const dust = new Pool(scene, dustParts[0].geo, dustMat, 160);
  const debrisParts = meshParts('debris');
  const debris = new Pool(scene, debrisParts[0].geo, debrisParts[0].mat, 160);
  debris.mesh.castShadow = true;

  const decals = [];
  const ringGeo = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  const torusGeo = new THREE.TorusGeometry(1, 0.08, 6, 64).rotateX(Math.PI / 2);

  let trauma = 0, flash = 0;
  const shakeOffset = new THREE.Vector3();

  const fx = {
    shakeOffset,
    shake(a) { trauma = Math.min(1.2, trauma + a); },
    flash(a) { flash = Math.max(flash, a); },
    get flashAmt() { return flash; },
    sparks(pos, n, color, speed = 8, life = 0.6, size = 1) {
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3(rand(-1, 1), rand(0.2, 1.4), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.4, 1));
        sparks.spawn({ pos: pos.clone(), vel: v, rot: new THREE.Vector3(), spin: new THREE.Vector3(rand(-9, 9), rand(-9, 9), 0), t: 0, life: life * rand(0.6, 1.2), size: size * rand(0.6, 1.4), grav: 0.6, drag: 1.2, color: new THREE.Color(color), floor: 0.05 });
      }
    },
    dust(pos, n = 6, spread = 1, size = 1) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        dust.spawn({ pos: new THREE.Vector3(pos.x + Math.cos(a) * spread * 0.3, pos.y + 0.1, pos.z + Math.sin(a) * spread * 0.3), vel: new THREE.Vector3(Math.cos(a) * spread * rand(1.5, 3), rand(0.5, 2), Math.sin(a) * spread * rand(1.5, 3)), rot: new THREE.Vector3(0, a, 0), spin: new THREE.Vector3(0, rand(-2, 2), 0), t: 0, life: rand(0.5, 0.9), size: size * rand(1.2, 2.2), grow: 1.4, grav: -0.05, drag: 3, color: new THREE.Color('#fff') });
      }
    },
    debris(pos, n = 10, speed = 8) {
      for (let i = 0; i < n; i++) {
        debris.spawn({ pos: pos.clone().add(new THREE.Vector3(rand(-0.5, 0.5), 0.3, rand(-0.5, 0.5))), vel: new THREE.Vector3(rand(-1, 1) * speed, rand(0.6, 1.6) * speed, rand(-1, 1) * speed), rot: new THREE.Vector3(rand(0, 6), rand(0, 6), 0), spin: new THREE.Vector3(rand(-12, 12), rand(-12, 12), rand(-12, 12)), t: 0, life: rand(1, 1.8), size: rand(1.2, 2.4), grav: 1.4, drag: 0.3, color: new THREE.Color('#fff'), floor: 0.05 });
      }
    },
    // Ground telegraph that fills up over `dur` seconds.
    telegraph(x, z, radius, dur, color = '#ff2b4a') {
      const g = new THREE.Group(); g.position.set(x, 0.06, z);
      const edge = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, toneMapped: false, depthWrite: false }));
      const fill = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false }));
      const base = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, depthWrite: false }));
      edge.scale.setScalar(radius); base.scale.setScalar(radius); fill.position.y = 0.01; edge.position.y = 0.02;
      g.add(base, fill, edge); scene.add(g);
      const d = { g, t: 0, dur, update(dt) { this.t += dt; const k = Math.min(1, this.t / dur); fill.scale.setScalar(Math.max(0.01, radius * k)); edge.material.opacity = 0.6 + 0.4 * Math.sin(this.t * 22); return this.t < dur; }, kill() { scene.remove(g); } };
      decals.push(d); return d;
    },
    // Expanding flat ring that fades (pure visual).
    burst(x, y, z, r0, r1, dur, color = '#fff5d6', thick = 1) {
      const m = new THREE.Mesh(torusGeo, new THREE.MeshBasicMaterial({ color, transparent: true, toneMapped: false, depthWrite: false }));
      m.position.set(x, y, z); m.scale.set(r0, thick, r0); scene.add(m);
      decals.push({ t: 0, update(dt) { this.t += dt; const k = this.t / dur; const r = r0 + (r1 - r0) * (1 - Math.pow(1 - k, 2)); m.scale.set(r, thick * (1 - k) + 0.2, r); m.material.opacity = 1 - k; return k < 1; }, kill() { scene.remove(m); } });
    },
    update(dt, camera) {
      sparks.update(dt); dust.update(dt); debris.update(dt, -22);
      for (let i = decals.length - 1; i >= 0; i--) { if (!decals[i].update(dt)) { decals[i].kill(); decals.splice(i, 1); } }
      trauma = Math.max(0, trauma - dt * 1.6);
      const s = trauma * trauma, t = performance.now() / 1000;
      shakeOffset.set(Math.sin(t * 61) * s * 0.9, Math.sin(t * 47 + 1) * s * 0.7, Math.sin(t * 53 + 2) * s * 0.6);
      flash = Math.max(0, flash - dt * 3);
    },
    removeDecal(d) { const i = decals.indexOf(d); if (i >= 0) { decals[i].kill(); decals.splice(i, 1); } },
  };
  return fx;
}
