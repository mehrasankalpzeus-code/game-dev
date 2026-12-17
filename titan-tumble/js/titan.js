// The Titan: a giant robot (Quaternius RobotExpressive, CC0) with three attacks.
import * as THREE from 'three';
import { A } from './assets.js';
import { R } from './world.js';
import { sfx, roar, boom, charge, laserHum } from './audio.js';

const S = 2.3;
const rand = (a, b) => a + Math.random() * (b - a);
const v3 = () => new THREE.Vector3();

export class Titan {
  constructor(scene, fx) {
    this.scene = scene; this.fx = fx;
    const g = A.gltf.titan;
    this.obj = g.scene; this.obj.scale.setScalar(S);
    this.mats = [];
    this.obj.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      const ms = [].concat(o.material).map(m => {
        const n = m.clone();
        if (m.name === 'Main') { n.color.set('#d9493b'); n.metalness = 0.35; n.roughness = 0.45; }
        if (m.name === 'Grey') { n.color.set('#3a3f55'); n.metalness = 0.5; n.roughness = 0.4; }
        if (m.name === 'Black') { n.color.set('#000'); n.emissive = new THREE.Color('#ffd23a'); n.emissiveIntensity = 2.2; n.toneMapped = false; this.eyeMat = n; }
        this.mats.push(n); return n;
      });
      o.material = Array.isArray(o.material) ? ms : ms[0];
    });
    scene.add(this.obj);
    this.mixer = new THREE.AnimationMixer(this.obj);
    this.actions = {};
    for (const c of g.animations) this.actions[c.name] = this.mixer.clipAction(c);
    for (const n of ['Jump', 'Punch', 'Death', 'No', 'Yes', 'ThumbsUp', 'Wave', 'WalkJump']) { this.actions[n].setLoop(THREE.LoopOnce); this.actions[n].clampWhenFinished = true; }
    this.bones = {};
    this.obj.traverse(o => { if (o.isBone) this.bones[o.name] = o; });
    this.pos = this.obj.position;
    this.yaw = 0; this.cur = null;
    // laser parts
    const lm = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.1, 0.22), toneMapped: false });
    this.bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.32, 0.32).translate(0.5, 0, 0), lm);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 1, 8, 1, true).translate(0, 0.5, 0).rotateX(Math.PI / 2), lm);
    this.bar.visible = this.beam.visible = false; scene.add(this.bar, this.beam);
    this.orbGeo = new THREE.IcosahedronGeometry(0.7, 1);
    this.orbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.9, 0.3), toneMapped: false });
    this.reset();
  }
  reset() {
    this.pos.set(0, 0, -1); this.yaw = 0; this.obj.rotation.set(0, 0, 0);
    this.state = 'idle'; this.t = 0; this.cool = 3; this.hp = this.maxHp = 10; this.rage = false;
    this.attack = null; this.orbs?.forEach(o => this.scene.remove(o.m)); this.orbs = [];
    this.waves = []; this.walkTo = null; this.flinch = 0; this.lastAttack = '';
    this.bar.visible = this.beam.visible = false;
    if (this.eyeMat) { this.eyeMat.emissive.set('#ffd23a'); this.eyeMat.emissiveIntensity = 2.2; }
    this.mixer.stopAllAction(); this.cur = null; this.play('Idle');
  }
  play(name, fade = 0.25, speed = 1) {
    const a = this.actions[name]; if (!a) return; a.timeScale = speed;
    if (this.cur === a && name !== 'Punch' && name !== 'Jump' && name !== 'No') return;
    a.reset().fadeIn(fade).play(); if (this.cur && this.cur !== a) this.cur.fadeOut(fade); this.cur = a;
  }
  bonePos(name) { this.obj.updateMatrixWorld(); return this.bones[name].getWorldPosition(v3()); }
  feet() { const l = this.bonePos('FootL'), r = this.bonePos('FootR'); return [l, r]; }
  faceTo(x, z, dt, rate = 3) {
    const ty = Math.atan2(x - this.pos.x, z - this.pos.z);
    let d = ty - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * rate); this.obj.rotation.y = this.yaw;
  }

  // Intro: falls out of the sky and lands at center.
  startDrop() { this.state = 'drop'; this.t = 0; this.pos.set(0, 70, -1); this.play('Jump', 0.01, 0.0001); }

  damage(game, by) {
    if (this.state === 'dead' || this.hp <= 0) return;
    this.hp--; this.flinch = 0.18;
    for (const m of this.mats) { m.userData.e ??= m.emissive.clone(); m.emissive.setRGB(1.4, 1.4, 1.6); }
    setTimeout(() => this.mats.forEach(m => m.emissive.copy(m.userData.e)), 110);
    if (this.hp <= 0) return game.titanDown(by);
    if (!this.attack) { this.play('No', 0.1, 1.6); this.state = 'flinch'; this.t = 0; }
    if (!this.rage && this.hp <= this.maxHp / 2) {
      this.rage = true; roar(1.8, 0.8); game.announce('It\'s angry!', 'The Titan is in a rage'); game.fx.shake(0.6);
      this.eyeMat.emissive.set('#ff2b4a'); this.eyeMat.emissiveIntensity = 3.4;
      game.setMusic('rage');
    }
  }

  update(dt, game) {
    const fx = this.fx;
    this.t += dt; this.flinch = Math.max(0, this.flinch - dt);
    switch (this.state) {
      case 'drop': {
        const T = 1.3, k = Math.min(1, this.t / T);
        this.pos.y = 70 * (1 - k * k);
        if (Math.random() < 0.8) fx.sparks(this.bonePos('FootL'), 2, '#ffb347', 3, 0.4, 1.4), fx.sparks(this.bonePos('FootR'), 2, '#ffb347', 3, 0.4, 1.4);
        if (k >= 1) {
          this.pos.y = 0; this.state = 'landed'; this.t = 0;
          boom(1.4); sfx('break', { vol: 1, rate: 0.6 }); fx.shake(1.1); fx.flash(0.5);
          fx.burst(this.pos.x, 0.3, this.pos.z, 2, R + 4, 0.9, '#fff3d6', 3);
          fx.dust(this.pos, 26, 4, 3); fx.debris(this.pos, 22, 9);
          this.play('Idle', 0.3);
        }
        break;
      }
      case 'landed':
        if (this.t > 0.6 && !this.roared) { this.roared = true; this.play('Yes', 0.2, 0.8); roar(1.6); fx.shake(0.5); }
        if (this.t > 2.4) { this.roared = false; this.state = 'idle'; this.t = 0; this.play('Idle'); }
        break;
      case 'flinch':
        if (this.t > 0.7) { this.state = 'idle'; this.t = 0; this.play('Idle'); }
        break;
      case 'idle':
      case 'walk':
        if (!game.fighting) break;
        this.cool -= dt;
        if (!this.walkTo || this.t > 3) {
          const c = game.crowdCenter(); const to = new THREE.Vector3(c.x, 0, c.z);
          if (to.length() > 5) to.setLength(5);
          to.x += rand(-2, 2); to.z += rand(-2, 2);
          this.walkTo = to; this.t = 0;
        }
        {
          const dx = this.walkTo.x - this.pos.x, dz = this.walkTo.z - this.pos.z, d = Math.hypot(dx, dz);
          if (d > 0.6) { this.state = 'walk'; this.play('Walking', 0.3, 0.55); this.faceTo(this.walkTo.x, this.walkTo.z, dt, 2); const sp = (this.rage ? 2.6 : 1.9) * dt; this.pos.x += dx / d * sp; this.pos.z += dz / d * sp; if (Math.random() < dt * 2.2) { sfx('land', { vol: 0.5, rate: 0.4 }); fx.shake(0.06); } }
          else { this.state = 'idle'; this.play('Idle', 0.3); }
        }
        if (this.cool <= 0) this.startAttack(game);
        break;
      case 'attack': this.updateAttack(dt, game); break;
      case 'dead': break;
      case 'win': break;
    }
    // orbs and waves keep running regardless of state
    this.updateOrbs(dt, game); this.updateWaves(dt, game);
    this.mixer.update(dt * (this.state === 'dead' ? 0.42 : 1));
  }

  startAttack(game) {
    const opts = ['punch', 'punch', 'stomp', 'laser'].filter(a => !(a === 'laser' && this.lastAttack === 'laser'));
    const kind = opts[Math.floor(Math.random() * opts.length)];
    this.lastAttack = kind;
    this.state = 'attack'; this.t = 0; this.attack = { kind, fired: 0 };
    const a = this.attack;
    if (kind === 'punch') {
      const n = this.rage ? 3 : 1;
      a.targets = game.pickTargets(n).map((p, i) => {
        const aim = new THREE.Vector3(p.pos.x + p.vel.x * 0.35, 0, p.pos.z + p.vel.z * 0.35);
        if (aim.length() > R - 1.5) aim.setLength(R - 1.5);
        return { aim, at: 0.55 + i * 0.4, tel: this.fx.telegraph(aim.x, aim.z, 2.6, 1.5 + i * 0.4) };
      });
      charge(0.6);
    } else if (kind === 'stomp') {
      a.tel = this.fx.telegraph(this.pos.x, this.pos.z, 4.5, 0.95, '#ffcf3a');
      charge(0.9); this.play('Idle', 0.2, 2.5);
    } else if (kind === 'laser') {
      const c = game.crowdCenter();
      a.ang = Math.atan2(c.z - this.pos.z, c.x - this.pos.x) + (Math.random() < 0.5 ? 1 : -1) * 1.2;
      a.dir = Math.random() < 0.5 ? 1 : -1;
      a.speed = (Math.PI * 2) / (this.rage ? 3.4 : 4.4);
      a.len = (this.rage ? 1.25 : 1) * Math.PI * 2;
      charge(1.1); this.play('Standing', 0.3, 0.5);
      game.announce('', 'Jump the laser!', 1);
    }
  }

  updateAttack(dt, game) {
    const a = this.attack, fx = this.fx, t = this.t;
    if (a.kind === 'punch') {
      const tg = a.targets[Math.min(a.fired, a.targets.length - 1)];
      this.faceTo(tg.aim.x, tg.aim.z, dt, 5);
      for (let i = a.fired; i < a.targets.length; i++) {
        const tt = a.targets[i];
        if (t >= tt.at - 0.25 && !tt.swung) { tt.swung = true; this.play('Punch', 0.08, 1.3); }
        if (t >= tt.at && i === a.fired) {
          a.fired++; sfx('blaster', { vol: 0.8, rate: 0.6 });
          const from = this.bonePos('Palm2R');
          const m = new THREE.Mesh(this.orbGeo, this.orbMat); m.position.copy(from); this.scene.add(m);
          this.orbs.push({ m, from, to: tt.aim, t: 0, dur: 1.5 + (i * 0.4) - tt.at, tel: tt.tel });
        }
      }
      if (a.fired >= a.targets.length && t > a.targets[a.targets.length - 1].at + 0.8) this.endAttack();
    } else if (a.kind === 'stomp') {
      if (t < 0.95) { this.obj.scale.y = S * (1 - 0.08 * Math.min(1, t / 0.95)); }
      else {
        const jt = t - 0.95, J = 1.0;
        if (!a.jumped) { a.jumped = true; this.obj.scale.y = S; this.play('Jump', 0.05, 0.75); sfx('enemy_attack', { vol: 0.9, rate: 0.5 }); }
        if (jt < J) this.pos.y = 6 * 4 * (jt / J) * (1 - jt / J);
        else if (!a.landed) {
          a.landed = true; this.pos.y = 0;
          boom(1.2); sfx('break', { vol: 0.9, rate: 0.55 }); fx.shake(0.9); fx.flash(0.25);
          fx.dust(this.pos, 20, 3.5, 2.6); fx.debris(this.pos, 12, 7);
          this.spawnWave(game, 0);
          if (this.rage) a.second = 0.55;
          this.play('Idle', 0.3);
        } else {
          if (a.second && jt - J > a.second) { a.second = 0; this.spawnWave(game, 0); boom(0.7); fx.shake(0.4); }
          if (jt > J + 1.2) this.endAttack();
        }
      }
    } else if (a.kind === 'laser') {
      const CH = 1.1;
      this.eyeMat.emissiveIntensity = (this.rage ? 3.4 : 2.2) + Math.min(1, t / CH) * 1.6;
      if (t < CH) {
        const tx = this.pos.x + Math.cos(a.ang) * 5, tz = this.pos.z + Math.sin(a.ang) * 5;
        this.faceTo(tx, tz, dt, 6);
        if (Math.random() < 0.5) fx.sparks(this.bonePos('Head').add(new THREE.Vector3(0, 0.5, 0)), 1, '#ff6b7a', 2, 0.3, 1);
      } else {
        if (!a.on) { a.on = true; laserHum(a.len / a.speed); a.swept = 0; this.bar.visible = this.beam.visible = true; }
        const step = a.speed * dt; a.swept += step; a.ang += step * a.dir;
        const L = R + 3, base = 1.6;
        const cx = Math.cos(a.ang), cz = Math.sin(a.ang);
        this.yaw = Math.atan2(cx, cz); this.obj.rotation.y = this.yaw;
        this.bar.position.set(this.pos.x + cx * base, 0.42, this.pos.z + cz * base);
        this.bar.scale.set(L, 1 + Math.sin(this.t * 40) * 0.15, 1 + Math.sin(this.t * 33) * 0.15);
        this.bar.rotation.set(0, -a.ang, 0);
        const head = this.bonePos('Head'); head.y += 1.2 * S * 0.4;
        const hitP = new THREE.Vector3(this.pos.x + cx * 6, 0.42, this.pos.z + cz * 6);
        this.beam.position.copy(head); this.beam.lookAt(hitP); this.beam.scale.set(1, 1, head.distanceTo(hitP));
        if (Math.random() < 0.7) fx.sparks(hitP, 2, '#ff8a6a', 5, 0.35, 1);
        if (Math.random() < 0.4) { const r = rand(2, L); fx.sparks(new THREE.Vector3(this.pos.x + cx * r, 0.3, this.pos.z + cz * r), 1, '#ffb08a', 4, 0.3, 0.8); }
        // hit test
        for (const p of game.players) {
          if (p.dead || p.inv > 0) continue;
          if (p.pos.y - p.groundY > 0.75 || !p.grounded && p.pos.y > 0.75) continue;
          const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z;
          const along = dx * cx + dz * cz, perp = Math.abs(-dx * cz + dz * cx);
          if (along > base - 0.3 && along < base + L && perp < 0.55) {
            const side = Math.sign(-dx * cz + dz * cx) || 1;
            game.hurtPlayer(p, new THREE.Vector3(-cz * side * a.dir * -1, 0, cx * side * a.dir * -1).add(new THREE.Vector3(cx, 0, cz).multiplyScalar(0.4)).normalize(), 10, 8, 0.3, 'laser');
          }
        }
        if (a.swept >= a.len) { this.bar.visible = this.beam.visible = false; this.eyeMat.emissiveIntensity = this.rage ? 3.4 : 2.2; this.endAttack(); }
      }
    }
  }
  endAttack() {
    if (this.attack && this.attack.tel) this.fx.removeDecal(this.attack.tel);
    this.attack = null; this.state = 'idle'; this.t = 0; this.cool = this.rage ? rand(1.4, 2.3) : rand(2.4, 3.6); this.play('Idle', 0.3); this.obj.scale.setScalar(S);
  }
  spawnWave(game, delay) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.28, 6, 72).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.6), toneMapped: false, transparent: true }));
    m.position.set(this.pos.x, 0.32, this.pos.z); this.scene.add(m);
    const inner = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff1c4', transparent: true, opacity: 0.5, depthWrite: false }));
    inner.position.set(this.pos.x, 0.05, this.pos.z); this.scene.add(inner);
    this.waves.push({ m, inner, r: 2.2, x: this.pos.x, z: this.pos.z, hit: new Set(), delay });
  }
  updateWaves(dt, game) {
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.r += (this.rage ? 12.5 : 10.5) * dt;
      w.m.scale.set(w.r, 1.6, w.r); w.inner.scale.setScalar(w.r);
      const k = w.r / (R + 4); w.m.material.opacity = 1 - k * 0.6; w.inner.material.opacity = 0.5 * (1 - k);
      if (Math.random() < 0.9) { const a = Math.random() * 6.28; this.fx.dust(new THREE.Vector3(w.x + Math.cos(a) * w.r, 0, w.z + Math.sin(a) * w.r), 1, 0.4, 0.8); }
      for (const p of game.players) {
        if (p.dead || p.inv > 0 || w.hit.has(p)) continue;
        if (p.pos.y - p.groundY > 0.55 || p.pos.y > 1.6) continue;
        const dx = p.pos.x - w.x, dz = p.pos.z - w.z, d = Math.hypot(dx, dz);
        if (Math.abs(d - w.r) < 0.6) { w.hit.add(p); game.hurtPlayer(p, new THREE.Vector3(dx / d, 0, dz / d), 11, 9, 0.3, 'wave'); }
      }
      if (w.r > R + 4) { this.scene.remove(w.m, w.inner); this.waves.splice(i, 1); }
    }
  }
  updateOrbs(dt, game) {
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i]; o.t += dt; const k = Math.min(1, o.t / Math.max(0.3, o.dur));
      o.m.position.lerpVectors(o.from, o.to, k); o.m.position.y = o.from.y * (1 - k) + Math.sin(k * Math.PI) * 6;
      o.m.rotation.x += dt * 8; o.m.rotation.y += dt * 6; o.m.scale.setScalar(1 + Math.sin(o.t * 30) * 0.12);
      if (Math.random() < 0.9) this.fx.sparks(o.m.position, 2, '#ffae42', 2.5, 0.35, 1.2);
      if (k >= 1) {
        this.scene.remove(o.m); this.orbs.splice(i, 1); this.fx.removeDecal(o.tel);
        boom(0.9); sfx('impact', { vol: 0.8, rate: 0.7 }); this.fx.shake(0.55); this.fx.flash(0.15);
        this.fx.burst(o.to.x, 0.25, o.to.z, 0.5, 3.6, 0.45, '#ffcf8a', 2);
        this.fx.sparks(new THREE.Vector3(o.to.x, 0.4, o.to.z), 26, '#ff9a3c', 11, 0.7, 1.4);
        this.fx.dust(o.to, 10, 2, 1.6); this.fx.debris(o.to, 8, 6);
        for (const p of game.players) {
          if (p.dead || p.inv > 0) continue;
          const dx = p.pos.x - o.to.x, dz = p.pos.z - o.to.z, d = Math.hypot(dx, dz);
          if (d < 2.9 && p.pos.y < 3) { const dir = d > 0.01 ? new THREE.Vector3(dx / d, 0, dz / d) : new THREE.Vector3(1, 0, 0); game.hurtPlayer(p, dir, 13, 10, 0.35, 'punch'); }
        }
      }
    }
  }
  topple() {
    this.state = 'dead'; this.t = 0; this.bar.visible = this.beam.visible = false;
    this.attack && this.attack.tel && this.fx.removeDecal(this.attack.tel); this.attack = null;
    this.orbs.forEach(o => { this.scene.remove(o.m); this.fx.removeDecal(o.tel); }); this.orbs = [];
    this.obj.scale.setScalar(S); this.pos.y = 0;
    this.play('Death', 0.1, 1); this.eyeMat.emissiveIntensity = 0.3;
  }
  celebrate() { this.state = 'win'; this.bar.visible = this.beam.visible = false; this.attack && this.attack.tel && this.fx.removeDecal(this.attack.tel); this.attack = null; this.obj.scale.setScalar(S); this.pos.y = 0; this.play('Dance', 0.3, 1); }
}
