// A player character: Kenney soldier, recoloured per player.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { A } from './assets.js';
import { sfx } from './audio.js';

export const COLORS = ['#ff3b5c', '#2f8cff', '#2fd06a', '#ffc21f', '#a55cff', '#16d1c2'];
export const COLOR_NAMES = ['Ruby', 'Azure', 'Lime', 'Gold', 'Violet', 'Teal'];

const SPEED = 7.2, ACCEL = 55, AIR_ACCEL = 22, JUMP_V = 11.5, GRAV = 32;
export const RADIUS = 0.5;
const texCache = {};

function tintedMap(orig, hex) {
  if (texCache[hex]) return texCache[hex];
  const img = orig.image, w = img.width, h = img.height;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
  const d = cx.getImageData(0, 0, w, h), p = d.data;
  const target = new THREE.Color(hex), th = {}; target.getHSL(th);
  const c = new THREE.Color(), hsl = {};
  for (let i = 0; i < p.length; i += 4) {
    c.setRGB(p[i] / 255, p[i + 1] / 255, p[i + 2] / 255); c.getHSL(hsl);
    const hue = hsl.h * 360;
    const reddish = (hue > 340 || hue < 24) && hsl.s > 0.42 && hsl.l > 0.3 && hsl.l < 0.665;
    if (reddish) {
      c.setHSL(th.h, Math.min(1, th.s * 0.95 + 0.05), Math.min(0.72, hsl.l * (th.l / 0.6) * 0.95));
      p[i] = c.r * 255; p[i + 1] = c.g * 255; p[i + 2] = c.b * 255;
    }
  }
  cx.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.flipY = orig.flipY; t.colorSpace = orig.colorSpace; t.magFilter = orig.magFilter; t.minFilter = orig.minFilter; t.wrapS = orig.wrapS; t.wrapT = orig.wrapT;
  return (texCache[hex] = t);
}

export function makeCrown() {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: '#ffc83a', metalness: 0.35, roughness: 0.3, emissive: '#8a5200', emissiveIntensity: 0.5 });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.27, 0.18, 10, 1, true), gold); band.material.side = THREE.DoubleSide; g.add(band);
  const gem = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.4, 0.6), toneMapped: false });
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2;
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.22, 4), gold); sp.position.set(Math.cos(a) * 0.28, 0.19, Math.sin(a) * 0.28); g.add(sp);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), gem); b.position.set(Math.cos(a) * 0.28, 0.32, Math.sin(a) * 0.28); g.add(b);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export class Player {
  constructor(scene, idx, name, device, isBot) {
    this.idx = idx; this.name = name; this.device = device; this.bot = isBot ? {} : null;
    this.color = COLORS[idx]; this.colorObj = new THREE.Color(this.color);
    const g = A.gltf.soldier;
    this.model = SkeletonUtils.clone(g.scene);
    this.model.scale.setScalar(2.1);
    this.model.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        o.material = o.material.clone(); o.material.map = tintedMap(o.material.map, this.color);
        o.material.emissive = new THREE.Color(0); this.mat = o.material; (this.mats ||= []).push(o.material);
      }
    });
    this.obj = new THREE.Group(); this.obj.add(this.model); scene.add(this.obj);
    // colour ring at the feet
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: this.colorObj.clone().multiplyScalar(1.4), transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false }));
    this.ring.position.y = 0.04; this.obj.add(this.ring);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const c of g.animations) this.actions[c.name] = this.mixer.clipAction(c);
    for (const n of ['jump', 'attack-kick-right', 'pick-up', 'die', 'emote-yes', 'emote-no']) { const a = this.actions[n]; a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
    this.cur = null; this.play('idle');
    this.pos = this.obj.position; this.vel = new THREE.Vector3(); this.yaw = 0;
    this.reset();
  }
  reset() {
    this.coins = 0; this.cores = 0; this.finalBlow = false;
    this.grounded = true; this.coyote = 0; this.stun = 0; this.dash = 0; this.cool = 0; this.inv = 0;
    this.carry = null; this.dead = false; this.respawn = 0; this.fell = 0; this.groundY = 0; this.wasAir = false;
    this.vel.set(0, 0, 0); this.obj.visible = true; this.model.visible = true;
  }
  play(name, fade = 0.15, speed = 1) {
    const a = this.actions[name]; if (!a) return;
    a.timeScale = speed;
    if (this.cur === a) return;
    a.reset().fadeIn(fade).play();
    if (this.cur) this.cur.fadeOut(fade);
    this.cur = a;
  }
  setFacing(dx, dz) { if (dx * dx + dz * dz > 0.001) this.targetYaw = Math.atan2(dx, dz); }

  // control: {x,z,jumpEdge,jump,shoveEdge}
  update(dt, ctl, game) {
    const { world } = game;
    if (this.dead) {
      this.respawn -= dt;
      if (this.pos.y > -40) { this.vel.y -= GRAV * dt; this.pos.addScaledVector(this.vel, dt); }
      if (this.respawn <= 0) game.respawnPlayer(this);
      this.mixer.update(dt); return;
    }
    this.cool = Math.max(0, this.cool - dt); this.inv = Math.max(0, this.inv - dt);
    this.stun = Math.max(0, this.stun - dt); this.dash = Math.max(0, this.dash - dt);
    const canCtl = this.stun <= 0 && game.controlsOn;
    let ix = canCtl ? ctl.x || 0 : 0, iz = canCtl ? ctl.z || 0 : 0;
    const il = Math.hypot(ix, iz); if (il > 1) { ix /= il; iz /= il; }
    const spd = SPEED * (this.carry ? 0.8 : 1);
    if (this.dash > 0) {
      // keep dash velocity
    } else {
      const acc = (this.grounded ? ACCEL : AIR_ACCEL) * (this.stun > 0 ? 0.15 : 1) * dt;
      const tx = ix * spd, tz = iz * spd;
      const dx = tx - this.vel.x, dz = tz - this.vel.z, dl = Math.hypot(dx, dz);
      if (dl > acc) { this.vel.x += dx / dl * acc; this.vel.z += dz / dl * acc; } else { this.vel.x = tx; this.vel.z = tz; }
      if (il > 0.1) this.setFacing(ix, iz);
    }
    // jump
    if (canCtl && ctl.jumpEdge && (this.grounded || this.coyote > 0)) {
      this.vel.y = JUMP_V; this.grounded = false; this.coyote = 0;
      this.play('jump', 0.05, 1.2); sfx('jump', { vol: 0.5 });
      game.fx.dust(this.pos, 4, 0.6, 0.5);
    }
    if (canCtl && !ctl.jump && this.vel.y > 4 && !this.grounded) this.vel.y -= GRAV * 0.9 * dt; // short hop
    // shove / throw
    if (canCtl && ctl.shoveEdge && this.cool <= 0) {
      const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      if (il > 0.1) f.set(ix, 0, iz).normalize();
      this.yaw = this.targetYaw = Math.atan2(f.x, f.z);
      if (this.carry) { game.throwCore(this, f); this.cool = 0.5; this.play('attack-melee-right', 0.05, 1.4); }
      else {
        this.dash = 0.2; this.cool = 0.85; this.vel.x = f.x * 17; this.vel.z = f.z * 17;
        this.hitList = new Set();
        this.play('attack-kick-right', 0.05, 1.6); sfx('skid', { vol: 0.35, rate: 1.6 });
        game.fx.dust(this.pos, 3, 0.5, 0.45);
      }
    }
    // gravity + integrate
    this.vel.y -= GRAV * dt;
    this.pos.addScaledVector(this.vel, dt);
    world.collide(this.pos, RADIUS);
    game.collideTitan(this);
    const gy = world.groundAt(this.pos.x, this.pos.z, this.pos.y);
    if (gy > -Infinity && this.pos.y <= gy && this.vel.y <= 0) {
      if (!this.grounded && this.vel.y < -6) { sfx('land', { vol: 0.35 }); game.fx.dust(this.pos, 4, 0.7, 0.5); }
      this.pos.y = gy; this.vel.y = 0; this.grounded = true; this.coyote = 0.1; this.groundY = gy;
    } else {
      if (this.grounded) this.coyote = 0.1;
      this.grounded = false; this.coyote = Math.max(0, this.coyote - dt);
    }
    if (this.grounded && this.dash <= 0 && this.stun > 0) { this.vel.x *= 1 - 6 * dt; this.vel.z *= 1 - 6 * dt; }
    if (this.pos.y < -3) game.playerFell(this);
    // facing
    if (this.targetYaw !== undefined) {
      let d = this.targetYaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 14);
    }
    this.model.rotation.y = this.yaw;
    // animation
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.stun > 0) this.play('fall', 0.1);
    else if (this.dash > 0) { /* kick plays */ }
    else if (!this.grounded) { if (this.vel.y < -2) this.play('fall', 0.2); }
    else if (this.cur === this.actions['attack-kick-right'] && this.cur.isRunning()) { /* finish */ }
    else if (this.cur === this.actions['attack-melee-right'] && this.cur.isRunning()) { }
    else if (hs > 5) this.play('sprint', 0.15, hs / 7);
    else if (hs > 0.6) this.play('walk', 0.15, Math.max(0.8, hs / 3.5));
    else this.play(this.carry ? 'holding-both' : 'idle', 0.2);
    // invulnerable blink
    this.model.visible = this.inv > 0 ? (Math.floor(this.inv * 14) % 2 === 0) : true;
    this.ring.visible = this.grounded;
    this.mixer.update(dt);
  }
  hit(dir, power, up, stun = 0.8) {
    this.vel.x = dir.x * power; this.vel.z = dir.z * power; this.vel.y = up;
    this.grounded = false; this.stun = stun; this.dash = 0; this.inv = 1.0;
    for (const m of this.mats) { m.emissive.setRGB(1, 1, 1); }
    setTimeout(() => { for (const m of this.mats) m.emissive.setRGB(0, 0, 0); }, 90);
  }
  get head() { return new THREE.Vector3(this.pos.x, this.pos.y + 2.0, this.pos.z); }
}
