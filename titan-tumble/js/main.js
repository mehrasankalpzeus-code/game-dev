// Titan Tumble: game flow, match rules, camera and HUD.
import * as THREE from 'three';
import { loadAll, A, meshParts } from './assets.js';
import { createWorld, R } from './world.js';
import { createFX } from './fx.js';
import { initAudio, resumeAudio, sfx, music, isMuted, setMuted, zap, fanfare, roar, boom } from './audio.js';
import { pollInput, read, startPressed, joinPresses, setupTouch, deviceLabel } from './input.js';
import { Player, COLORS, COLOR_NAMES, makeCrown, RADIUS } from './player.js';
import { Titan } from './titan.js';
import { botControl } from './bot.js';

const $ = id => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
const MATCH_TIME = 150;
const params = new URLSearchParams(location.search);

let W, scene, camera, fx, titan;
const game = {
  state: 'loading', t: 0, timeLeft: MATCH_TIME, timeScale: 1, controlsOn: false, fighting: false,
  players: [], cores: [], coins: [], feet: [], seats: [], want: store.get('tt-want') || 4, win: null, stats: {},
};
window.__tt = { game, ready: false };

// ---------------------------------------------------------------- boot
const canvas = $('gl');
(async function boot() {
  try {
    await loadAll(k => { $('loadbar').style.width = Math.round(k * 100) + '%'; });
  } catch (e) {
    $('loadtxt').textContent = 'Could not load the game files. Try reloading the page.'; console.error(e); return;
  }
  initAudio();
  W = createWorld(canvas); scene = W.scene; camera = W.camera;
  game.world = W;
  fx = createFX(scene, camera); game.fx = fx;
  titan = new Titan(scene, fx); game.titan = titan;
  setupCoins(); setupCores();
  crown = makeCrown(); crown.scale.setScalar(1.25); crown.visible = false; scene.add(crown);
  setupTouch($('touch'));
  bindUI();
  showScreen('title'); game.state = 'title';
  updateMuteBtn();
  window.__tt.ready = true;
  requestAnimationFrame(frame);
})();

// ---------------------------------------------------------------- screens and UI
function showScreen(id) { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id); }
function bindUI() {
  $('bplay').onclick = () => { resumeAudio(); music('menu'); sfx('toggle'); goLobby(); };
  $('bjoin').onclick = () => { resumeAudio(); joinDevice(W.mobile || matchMedia('(pointer:coarse)').matches ? 'touch' : (game.seats.some(s => s.device === 'kb1') ? 'kb2' : 'kb1')); };
  $('bless').onclick = () => { game.want = Math.max(2, game.seats.length, game.want - 1); store.set('tt-want', game.want); renderLobby(); sfx('toggle'); };
  $('bmore').onclick = () => { game.want = Math.min(6, game.want + 1); store.set('tt-want', game.want); renderLobby(); sfx('toggle'); };
  $('bstart').onclick = () => { resumeAudio(); startMatch(); };
  $('bagain').onclick = () => { resumeAudio(); startMatch(); };
  $('blobby').onclick = () => { resumeAudio(); goLobby(); };
  $('mute').onclick = () => { resumeAudio(); setMuted(!isMuted()); updateMuteBtn(); };
}
function updateMuteBtn() { $('mute').textContent = isMuted() ? 'Sound off' : 'Sound on'; }

function goLobby() {
  clearMatch();
  game.state = 'lobby'; showScreen('lobby'); $('hud').classList.remove('on'); $('touch').classList.remove('on');
  titan.reset(); titan.obj.visible = true;
  music('menu'); renderLobby();
}
function joinDevice(dev) {
  if (game.state !== 'lobby' || game.seats.length >= 6 || game.seats.some(s => s.device === dev)) return;
  game.seats.push({ device: dev }); game.want = Math.max(game.want, game.seats.length);
  sfx('coin', { vol: 0.6 }); renderLobby();
}
function renderLobby() {
  const champ = store.get('tt-champ');
  const html = [];
  for (let i = 0; i < 6; i++) {
    const s = game.seats[i];
    const c = COLORS[i], tag = champ && champ.idx === i ? ' <span style="color:#ffcf4a">★ last champ</span>' : '';
    if (s) html.push(`<div class="slot human" style="--c:${c}"><b style="color:${c}">P${i + 1}</b><small>${deviceLabel(s.device)}${tag}</small></div>`);
    else if (i < game.want) html.push(`<div class="slot bot" style="--c:${c}"><b style="color:${c}">${COLOR_NAMES[i]} bot</b><small>Computer${tag}</small></div>`);
    else html.push(`<div class="slot empty"><b>Open</b><small>Press jump to join</small></div>`);
  }
  $('slots').innerHTML = html.join('');
  $('pcount').textContent = game.want + ' players';
}

// ---------------------------------------------------------------- coins
let coinMeshes = [];
const COIN_MAX = 260;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
function setupCoins() {
  for (const part of meshParts('coin')) {
    const mat = part.mat.clone(); mat.emissive = new THREE.Color('#5a3a00'); mat.emissiveIntensity = 0.6;
    const im = new THREE.InstancedMesh(part.geo, mat, COIN_MAX); im.castShadow = true; im.count = 0; im.frustumCulled = false;
    scene.add(im); coinMeshes.push(im);
  }
}
function spawnCoin(x, y, z, vx = 0, vy = 0, vz = 0, ttl = 14) {
  if (game.coins.length >= COIN_MAX) return;
  game.coins.push({ pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(vx, vy, vz), t: 0, ttl, spin: rand(0, 6), gone: false });
}
function sprinkleCoin() {
  for (let k = 0; k < 8; k++) {
    const a = rand(0, Math.PI * 2), r = rand(3, R - 1.8);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x - titan.pos.x, z - titan.pos.z) < 3) continue;
    spawnCoin(x, rand(7, 11), z, 0, 0, 0, 40); return;
  }
}
function dropCoins(p, n, power = 5) {
  n = Math.min(n, p.coins); if (n <= 0) return 0;
  p.coins -= n; cardPop(p);
  for (let i = 0; i < n; i++) { const a = rand(0, Math.PI * 2), s = rand(0.4, 1) * power; spawnCoin(p.pos.x, p.pos.y + 1, p.pos.z, Math.cos(a) * s, rand(5, 9), Math.sin(a) * s, 12); }
  sfx('coin', { vol: 0.5, rate: 0.7 });
  return n;
}
function updateCoins(dt) {
  const cs = game.coins;
  for (let i = cs.length - 1; i >= 0; i--) {
    const c = cs[i]; c.t += dt; c.spin += dt * 4;
    c.vel.y -= 26 * dt; c.pos.addScaledVector(c.vel, dt);
    const g = W.groundAt(c.pos.x, c.pos.z, c.pos.y + 0.3);
    if (g > -Infinity && c.pos.y < g + 0.3) { c.pos.y = g + 0.3; c.vel.y = Math.abs(c.vel.y) > 3 ? -c.vel.y * 0.35 : 0; c.vel.x *= 0.82; c.vel.z *= 0.82; }
    W.collide(c.pos, 0.2);
    let take = null;
    if (c.t > 0.35) for (const p of game.players) {
      if (p.dead) continue;
      const dx = p.pos.x - c.pos.x, dy = p.pos.y + 0.8 - c.pos.y, dz = p.pos.z - c.pos.z, d = Math.hypot(dx, dy, dz);
      if (d < 0.95) { take = p; break; }
      if (d < 2.3) { c.pos.x += dx / d * dt * 9; c.pos.y += dy / d * dt * 9; c.pos.z += dz / d * dt * 9; }
    }
    if (take) { take.coins++; c.gone = true; cs.splice(i, 1); sfx('coin', { vol: 0.35, gap: 0.03 }); fx.sparks(c.pos, 3, '#ffe066', 3, 0.3, 0.7); cardPop(take); continue; }
    if (c.t > c.ttl || c.pos.y < -8) { c.gone = true; cs.splice(i, 1); }
  }
}
function drawCoins() {
  const cs = game.coins;
  for (let i = 0; i < cs.length; i++) {
    const c = cs[i], blink = c.ttl - c.t < 2.5 && Math.floor(c.t * 10) % 2 === 0;
    _q.setFromAxisAngle(_up, c.spin);
    _m.compose(_v.set(c.pos.x, c.pos.y + Math.sin(c.spin * 0.7) * 0.06, c.pos.z), _q, _s.setScalar(blink ? 0.001 : 1.7));
    for (const im of coinMeshes) im.setMatrixAt(i, _m);
  }
  for (const im of coinMeshes) { im.count = cs.length; im.instanceMatrix.needsUpdate = true; }
}

// ---------------------------------------------------------------- power cores
const coreGeo = new THREE.IcosahedronGeometry(0.34, 0);
const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.8, 3.2), toneMapped: false });
const shellMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 1.4, 1.8), wireframe: true, toneMapped: false, transparent: true, opacity: 0.6 });
const beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 1.5, 1.9), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
const beamGeo = new THREE.CylinderGeometry(0.22, 0.22, 40, 12, 1, true).translate(0, 20, 0);
const padGeo = new THREE.RingGeometry(0.55, 0.85, 32).rotateX(-Math.PI / 2);
function setupCores() {
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(coreGeo, coreMat); const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), shellMat);
    const beam = new THREE.Mesh(beamGeo, beamMat); const pad = new THREE.Mesh(padGeo, beamMat);
    g.add(core, shell, beam, pad); g.visible = false; scene.add(g);
    game.cores.push({ g, core, shell, beam, pad, pos: g.position, vel: new THREE.Vector3(), state: 'off', timer: 0, t: 0, carrier: null, thrower: null });
  }
}
function coreSpot() {
  if (Math.random() < 0.25) { const pl = W.plats[Math.floor(Math.random() * W.plats.length)]; return new THREE.Vector3(pl.x + rand(-1, 1), pl.top, pl.z + rand(-1, 1)); }
  for (let k = 0; k < 20; k++) {
    const a = rand(0, Math.PI * 2), r = rand(5, R - 2.5), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x - titan.pos.x, z - titan.pos.z) > 7.5 && !W.plats.some(p => Math.hypot(x - p.x, z - p.z) < p.r + 0.5)) return new THREE.Vector3(x, 0, z);
  }
  return new THREE.Vector3(0, 0, R - 4);
}
function spawnCore(c) {
  const s = coreSpot(); c.pos.set(s.x, s.y + 14, s.z); c.vel.set(0, -4, 0); c.state = 'thrown'; c.thrower = null; c.carrier = null; c.t = 1; c.g.visible = true;
  sfx('placement-a', { vol: 0.5 });
}
function dropCore(p, vx = rand(-3, 3), vz = rand(-3, 3)) {
  const c = p.carry; if (!c) return; p.carry = null;
  c.state = 'thrown'; c.thrower = null; c.carrier = null; c.t = 0; c.vel.set(vx, 7, vz); c.pos.copy(p.head);
}
game.throwCore = (p, dir) => {
  const c = p.carry; if (!c) return; p.carry = null;
  c.state = 'thrown'; c.thrower = p; c.carrier = null; c.t = 0;
  c.pos.copy(p.head); c.vel.set(dir.x * 13, 6, dir.z * 13);
  sfx('blaster', { vol: 0.5, rate: 1.4 });
};
function updateCores(dt) {
  const max = game.players.length >= 5 ? 3 : 2;
  game.cores.forEach((c, i) => {
    c.t += dt;
    c.core.rotation.x += dt * 2; c.core.rotation.y += dt * 3; c.shell.rotation.y -= dt * 1.2; c.shell.rotation.z += dt * 0.7;
    const pulse = 1 + Math.sin(c.t * 8) * 0.08; c.core.scale.setScalar(pulse);
    c.beam.visible = c.pad.visible = c.state === 'ground';
    if (c.state === 'off') {
      if (i < max && game.fighting) { c.timer -= dt; if (c.timer <= 0) spawnCore(c); }
      return;
    }
    if (c.state === 'gone') { c.g.visible = false; c.timer -= dt; if (c.timer <= 0) c.state = 'off'; return; }
    if (c.state === 'ground') {
      c.core.position.y = 0.7 + Math.sin(c.t * 3) * 0.15; c.shell.position.y = c.core.position.y;
      c.pad.position.y = 0.06; c.beam.material.opacity = 0.25 + Math.sin(c.t * 5) * 0.08;
      tryPickup(c);
    } else if (c.state === 'carried') {
      const p = c.carrier;
      if (!p || p.dead || p.carry !== c) { if (p && p.carry === c) dropCore(p); else { c.state = 'thrown'; c.vel.set(0, 4, 0); c.t = 0; } return; }
      c.pos.copy(p.head); c.pos.y += 0.6; c.core.position.y = 0; c.shell.position.y = 0;
      if (game.fighting && titan.state !== 'dead') for (const f of game.feet) {
        if (Math.hypot(p.pos.x - f.x, p.pos.z - f.z) < 2.0 && p.pos.y < f.y + 2.5) { deliver(c, p, f); break; }
      }
    } else if (c.state === 'thrown') {
      c.vel.y -= 22 * dt; c.pos.addScaledVector(c.vel, dt); c.core.position.y = 0; c.shell.position.y = 0;
      if (c.thrower && game.fighting && titan.state !== 'dead') for (const f of game.feet) {
        if (Math.hypot(c.pos.x - f.x, c.pos.z - f.z) < 1.8 && c.pos.y < f.y + 3.4) { deliver(c, c.thrower, f); return; }
      }
      if (c.t > 0.25) for (const p of game.players) {
        if (p === c.thrower || p.dead || p.carry || p.stun > 0) continue;
        if (Math.hypot(p.pos.x - c.pos.x, p.pos.z - c.pos.z) < 1.0 && Math.abs(p.pos.y + 1.3 - c.pos.y) < 1.2) { grab(c, p); feed(`${nm(p)} caught a core`); return; }
      }
      const g = W.groundAt(c.pos.x, c.pos.z, c.pos.y);
      if (g > -Infinity && c.pos.y <= g + 0.1 && c.vel.y <= 0) { c.pos.y = g; c.state = 'ground'; c.thrower = null; c.t = 0; fx.sparks(c.pos, 8, '#7ef9ff', 4, 0.4, 0.8); sfx('land', { vol: 0.4, rate: 1.4 }); }
      if (c.pos.y < -10) { c.state = 'gone'; c.timer = 1.5; }
    }
  });
}
function tryPickup(c) {
  for (const p of game.players) {
    if (p.dead || p.carry || p.stun > 0) continue;
    if (Math.hypot(p.pos.x - c.pos.x, p.pos.z - c.pos.z) < 1.0 && Math.abs(p.pos.y - c.pos.y) < 1.4) { grab(c, p); return; }
  }
}
function grab(c, p) { c.state = 'carried'; c.carrier = p; c.thrower = null; p.carry = c; sfx('toggle', { vol: 0.6, rate: 1.3 }); fx.sparks(p.head, 10, '#7ef9ff', 4, 0.4, 0.8); cardPop(p); }
function deliver(c, p, foot) {
  if (p.carry === c) p.carry = null;
  c.state = 'gone'; c.timer = 4; c.carrier = null; c.thrower = null; c.g.visible = false;
  p.coins += 10; p.cores++; game.stats.deliveries = (game.stats.deliveries || 0) + 1; cardPop(p);
  zap(); sfx('enemy_hurt', { vol: 0.9, rate: 0.6 });
  const at = new THREE.Vector3(foot.x, foot.y + 0.6, foot.z);
  fx.sparks(at, 40, '#7ef9ff', 12, 0.6, 1.4); fx.sparks(at, 16, '#ffffff', 8, 0.4, 1); fx.burst(foot.x, 0.4, foot.z, 0.5, 4, 0.5, '#7ef9ff', 2); fx.shake(0.35); fx.flash(0.12);
  popText(at, '+10', '#7ef9ff');
  feed(`${nm(p)} zapped the Titan! +10`, p.color);
  titan.damage(game, p);
  updateHP();
}

// ---------------------------------------------------------------- match
function clearMatch() {
  for (const p of game.players) scene.remove(p.obj);
  game.players = []; game.coins.length = 0; $('labels').innerHTML = ''; labelEls = [];
  for (const c of game.cores) { c.state = 'off'; c.g.visible = false; c.carrier = c.thrower = null; }
  crown.visible = false;
}
function startMatch() {
  clearMatch();
  if (!game.seats.length && !params.has('bots')) game.seats.push({ device: W.mobile ? 'touch' : 'kb1' });
  const n = Math.max(2, game.want, game.seats.length);
  const champ = store.get('tt-champ');
  for (let i = 0; i < n; i++) {
    const s = game.seats[i];
    const p = new Player(scene, i, s ? 'P' + (i + 1) : COLOR_NAMES[i], s ? s.device : null, !s);
    const a = Math.PI / 2 + (i - (n - 1) / 2) * (Math.PI * 1.3 / Math.max(1, n - 1));
    p.pos.set(Math.cos(a) * 9, 0, Math.sin(a) * 9); p.yaw = p.targetYaw = Math.atan2(-p.pos.x, -p.pos.z);
    p.champ = champ && champ.idx === i;
    if (p.champ) p.ring.material.color.set(new THREE.Color('#ffcf4a').multiplyScalar(1.6));
    game.players.push(p);
  }
  for (let i = 0; i < 12; i++) sprinkleCoin();
  game.cores.forEach((c, i) => { c.state = 'off'; c.timer = 0.4 + i * 1.6; });
  titan.reset(); titan.maxHp = titan.hp = 10 + 3 * n; titan.obj.visible = false; titan.pos.y = 70;
  game.state = 'intro'; game.t = 0; game.timeLeft = MATCH_TIME; game.timeScale = 1; game.controlsOn = false; game.fighting = false; game.win = null; game.endT = 0; game.coinTimer = 0; game.dropped = game.ann1 = false; game.thud = false;
  game.stats = { deliveries: 0, shoves: 0, falls: 0, hits: 0 };
  camState.intro = true;
  showScreen('none'); $('hud').classList.add('on');
  $('touch').classList.toggle('on', game.players.some(p => p.device === 'touch'));
  buildCards(); updateHP(); buildLabels();
  music('off'); roar(1.2, 0.6);
}
function matchStep(dt) {
  game.t += dt;
  if (game.state === 'intro') {
    if (game.t > 0.4) game.controlsOn = true;
    if (game.t > 0.8 && titan.state !== 'drop' && titan.state !== 'landed' && !game.dropped) { game.dropped = true; titan.obj.visible = true; titan.startDrop(); }
    if (game.t > 2.7 && !game.ann1) { game.ann1 = true; announce('Topple it!', 'Carry cores to its feet'); }
    if (game.t > 4.4) { game.state = 'play'; game.fighting = true; game.dropped = game.ann1 = false; announce('GO!', ''); music('fight'); sfx('enemy_attack', { vol: 0.6 }); }
  } else if (game.state === 'play') {
    game.timeLeft -= dt;
    if (game.timeLeft <= 0) { game.timeLeft = 0; titanWins(); }
    game.coinTimer -= dt;
    if (game.coinTimer <= 0) { game.coinTimer = 0.9; if (game.coins.filter(c => c.ttl > 20).length < 14) sprinkleCoin(); }
  } else if (game.state === 'end') {
    game.endT += dt / Math.max(0.05, game.timeScale);
    if (game.win === 'topple') {
      game.timeScale = game.endT < 1.6 ? 0.3 : Math.min(1, game.timeScale + dt * 2);
      if (game.endT > 2.0 && !game.thud) { game.thud = true; boom(1.6); sfx('break', { vol: 1, rate: 0.5 }); fx.shake(1.2); fx.flash(0.35); fx.dust(titan.pos, 34, 6, 3.4); fx.debris(titan.pos, 26, 10); fx.burst(titan.pos.x, 0.3, titan.pos.z, 3, R + 6, 1.1, '#fff1d0', 3); fanfare(); }
      if (game.endT > 2.6 && Math.random() < 0.4) fx.sparks(new THREE.Vector3(rand(-6, 6), rand(6, 10), rand(-6, 6)), 6, ['#ffcf4a', '#ff4d6d', '#7ef9ff', '#a55cff'][Math.floor(rand(0, 4))], 7, 1.1, 1.2);
    }
    if (game.endT > 5.2 && game.state === 'end') showResults();
  }
  game.feet = titan.state === 'drop' ? [] : titan.feet();
  titan.update(dt, game);
  for (const p of game.players) {
    const ctl = p.bot ? botControl(p, game, dt) : (read(p.device) || { x: 0, z: 0 });
    p.update(dt, ctl, game);
  }
  resolveShoves();
  updateCores(dt);
  updateCoins(dt);
  updateCrown(dt);
}
function resolveShoves() {
  for (const a of game.players) {
    if (a.dead || a.dash <= 0 || !a.hitList) continue;
    for (const b of game.players) {
      if (b === a || b.dead || a.hitList.has(b) || b.inv > 0) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
      if (d > RADIUS * 2 + 0.4 || Math.abs(b.pos.y - a.pos.y) > 1.2) continue;
      a.hitList.add(b);
      const dir = d > 0.01 ? new THREE.Vector3(dx / d, 0, dz / d) : new THREE.Vector3(Math.sin(a.yaw), 0, Math.cos(a.yaw));
      b.hit(dir, 13, 6, 0.75); b.lastHitBy = a; b.lastHitT = game.t;
      game.stats.shoves++;
      a.dash = Math.min(a.dash, 0.04); a.vel.x *= 0.3; a.vel.z *= 0.3;
      const mid = new THREE.Vector3((a.pos.x + b.pos.x) / 2, a.pos.y + 1, (a.pos.z + b.pos.z) / 2);
      sfx('impact', { vol: 0.8 }); fx.sparks(mid, 14, '#fff2b0', 7, 0.4, 0.9); fx.shake(0.18);
      const lost = dropCoins(b, Math.min(10, Math.max(1, Math.ceil(b.coins * 0.25))), 5);
      if (b.carry) {
        const c = b.carry;
        if (!a.carry) { b.carry = null; grab(c, a); feed(`${nm(a)} stole a core from ${nm(b)}!`, a.color); }
        else dropCore(b, dir.x * 4, dir.z * 4);
      } else if (lost >= 4) feed(`${nm(a)} knocked ${lost} gold out of ${nm(b)}`, a.color);
    }
  }
}
game.collideTitan = p => {
  if (titan.state === 'drop' || !titan.obj.visible) return;
  for (const f of game.feet) {
    if (p.pos.y > f.y + 2.2) continue;
    const dx = p.pos.x - f.x, dz = p.pos.z - f.z, d = Math.hypot(dx, dz), min = 1.1 + RADIUS;
    if (d < min && d > 1e-4) { p.pos.x = f.x + dx / d * min; p.pos.z = f.z + dz / d * min; }
  }
};
game.playerFell = p => {
  if (p.dead) return;
  p.dead = true; p.respawn = 2.2; game.stats.falls++;
  if (p.carry) { const c = p.carry; p.carry = null; c.state = 'gone'; c.timer = 1.5; c.carrier = null; }
  const lose = Math.ceil(p.coins * 0.2); p.coins -= lose; cardPop(p);
  sfx('fall', { vol: 0.7 });
  const k = p.lastHitBy;
  if (k && game.t - p.lastHitT < 4 && !k.dead) { k.coins += 5; cardPop(k); feed(`${nm(k)} knocked ${nm(p)} off the arena! +5`, k.color); popText(k.head, '+5', '#ffcf4a'); }
  else feed(`${nm(p)} fell off!`);
};
game.respawnPlayer = p => {
  const a = rand(0, Math.PI * 2);
  p.pos.set(Math.cos(a) * 8, 10, Math.sin(a) * 8); p.vel.set(0, 0, 0);
  p.dead = false; p.stun = 0; p.dash = 0; p.inv = 2; p.grounded = false; p.lastHitBy = null;
};
game.hurtPlayer = (p, dir, power, up, stun, kind) => {
  if (p.dead || p.inv > 0) return;
  p.hit(dir, power, up, stun); p.lastHitBy = null; game.stats.hits++;
  if (p.carry) dropCore(p, dir.x * 5, dir.z * 5);
  if (p.coins > 0) dropCoins(p, Math.min(12, Math.max(1, Math.ceil(p.coins * 0.25))), 6);
  sfx('enemy_hurt', { vol: 0.7 }); fx.sparks(p.head, 12, '#ff8a5a', 6, 0.5, 1);
};
game.crowdCenter = () => {
  const al = game.players.filter(p => !p.dead); if (!al.length) return new THREE.Vector3();
  const c = new THREE.Vector3(); for (const p of al) c.add(p.pos); return c.multiplyScalar(1 / al.length).setY(0);
};
game.pickTargets = n => {
  let al = game.players.filter(p => !p.dead); if (!al.length) al = game.players;
  const lead = al.reduce((a, b) => (b.coins > a.coins ? b : a), al[0]);
  const out = [];
  for (let i = 0; i < n; i++) out.push(Math.random() < 0.6 && i === 0 ? lead : al[Math.floor(Math.random() * al.length)]);
  return out;
};
game.announce = (big, small, dur) => { if (!big) feed(small, '#ffcf4a'); else announce(big, small); };
game.setMusic = m => music(m);
game.titanDown = by => {
  if (game.state !== 'play') return;
  game.state = 'end'; game.win = 'topple'; game.fighting = false; game.controlsOn = false; game.endT = 0; game.thud = false;
  by.coins += 25; by.finalBlow = true; cardPop(by); popText(by.head, '+25', '#ffcf4a');
  for (const c of game.cores) if (c.state !== 'off') { if (c.carrier) c.carrier.carry = null; c.state = 'gone'; c.timer = 99; c.g.visible = false; }
  titan.topple(); roar(2.4, 0.55); boom(1.2); fx.flash(0.7); fx.shake(1); music('off');
  announce('TOPPLED!', `${nm(by)} lands the final blow +25`);
  updateHP();
};
function titanWins() {
  game.state = 'end'; game.win = 'titan'; game.fighting = false; game.controlsOn = false; game.endT = 0;
  for (const c of game.cores) if (c.state !== 'off') { if (c.carrier) c.carrier.carry = null; c.state = 'gone'; c.timer = 99; c.g.visible = false; }
  titan.celebrate(); roar(1.8, 1.1); music('off');
  for (const p of game.players) if (!p.dead) dropCoins(p, Math.floor(p.coins / 2), 7); else p.coins -= Math.floor(p.coins / 2);
  announce('TIME UP!', 'The Titan wins. Everyone drops half their gold.');
}
function showResults() {
  game.state = 'results';
  const ranked = [...game.players].sort((a, b) => b.coins - a.coins || b.cores - a.cores);
  const topple = game.win === 'topple';
  if (topple) {
    const w = ranked[0]; store.set('tt-champ', { idx: w.idx, name: nm(w) });
    $('rtitle').innerHTML = `<span style="color:${w.color}">${nm(w)}</span> takes the crown`;
  } else $('rtitle').textContent = 'The Titan wins';
  $('rlist').innerHTML = ranked.map((p, i) => {
    const ex = [p.cores ? `${p.cores} core${p.cores > 1 ? 's' : ''} delivered` : '', p.finalBlow ? 'final blow' : ''].filter(Boolean).join(', ');
    return `<div class="rank" style="--c:${p.color}"><span class="p">${i === 0 && topple ? '👑' : i + 1}</span><span class="sw"></span><span class="nm">${nm(p)}${p.bot ? '' : ' <small style="opacity:.7">(you)</small>'}<span class="ex">${ex || '&nbsp;'}</span></span><span class="sc">${p.coins} gold</span></div>`;
  }).join('');
  showScreen('results'); $('touch').classList.remove('on'); $('hud').classList.remove('on'); for (const el of labelEls) el.style.display = 'none';
  if (topple) { const w = ranked[0]; crown.visible = true; w.play('emote-yes', 0.2); }
  music('menu');
}
const nm = p => p.bot ? p.name : p.name;

// ---------------------------------------------------------------- HUD
let cardEls = [], labelEls = [];
function buildCards() {
  $('cards').innerHTML = game.players.map(p => `<div class="card" style="--c:${p.color}"><span class="dot">${p.bot ? 'B' : p.idx + 1}</span><span><div class="n">${p.name}${p.champ ? ' ★' : ''}</div><div class="g">0</div></span><span class="core"></span></div>`).join('');
  cardEls = [...$('cards').children];
  game.players.forEach(p => { p._shown = -1; });
}
function cardPop(p) { const el = cardEls[game.players.indexOf(p)]; if (!el) return; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
function updateCards() {
  const lead = leader();
  game.players.forEach((p, i) => {
    const el = cardEls[i]; if (!el) return;
    if (p._shown !== p.coins) { el.querySelector('.g').textContent = p.coins; p._shown = p.coins; }
    el.classList.toggle('lead', p === lead); el.classList.toggle('carry', !!p.carry);
  });
  const t = Math.ceil(game.timeLeft), tx = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  const te = $('timer'); if (te.textContent !== tx) { te.textContent = tx; te.style.color = t <= 20 ? '#ff6b7a' : ''; }
}
let lastHp = -1;
function updateHP() {
  $('hp').style.width = Math.max(0, titan.hp / titan.maxHp * 100) + '%';
  if (lastHp !== -1 && titan.hp < lastHp) { const w = $('hpwrap'); w.classList.remove('hit'); void w.offsetWidth; w.classList.add('hit'); }
  lastHp = titan.hp;
}
function buildLabels() {
  $('labels').innerHTML = game.players.map(p => `<div style="color:${p.color}">${p.bot ? p.name : '<b>' + p.name + '</b>'}${p.champ ? ' <i>★</i>' : ''}</div>`).join('');
  labelEls = [...$('labels').children];
}
const _p = new THREE.Vector3();
function updateLabels() {
  game.players.forEach((p, i) => {
    const el = labelEls[i]; if (!el) return;
    _p.copy(p.pos); _p.y += 2.7 + (p.carry ? 0.9 : 0) + (crown.visible && crownOwner === p ? 0.6 : 0); _p.project(camera);
    const vis = !p.dead && _p.z < 1;
    el.style.display = vis ? '' : 'none';
    if (vis) el.style.transform = `translate(${(_p.x * 0.5 + 0.5) * innerWidth}px,${(-_p.y * 0.5 + 0.5) * innerHeight}px) translate(-50%,-100%)`;
  });
}
function popText(pos, text, color) {
  if (!camera) return;
  _p.copy(pos).project(camera); if (_p.z > 1) return;
  const d = document.createElement('div'); d.className = 'pt'; d.textContent = text; d.style.color = color;
  d.style.left = (_p.x * 0.5 + 0.5) * innerWidth + 'px'; d.style.top = (-_p.y * 0.5 + 0.5) * innerHeight + 'px';
  document.body.appendChild(d); setTimeout(() => d.remove(), 1100);
}
function feed(text, color) {
  const d = document.createElement('div'); d.textContent = text; if (color) d.style.borderLeft = `4px solid ${color}`;
  const f = $('feed'); f.appendChild(d); while (f.children.length > 4) f.firstChild.remove(); setTimeout(() => d.remove(), 3300);
}
function announce(big, small) {
  const b = $('banner'); b.innerHTML = `${big}${small ? `<small>${small}</small>` : ''}`; b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
}

// ---------------------------------------------------------------- crown on the leader
let crown, crownOwner = null;
function leader() {
  let best = null; for (const p of game.players) if (p.coins > 0 && (!best || p.coins > best.coins)) best = p;
  if (best && game.players.some(p => p !== best && p.coins === best.coins)) return crownOwner && crownOwner.coins === best.coins ? crownOwner : null;
  return best;
}
function updateCrown(dt) {
  const l = game.state === 'results' ? crownOwner : leader();
  if (l !== crownOwner && l && crownOwner && game.state === 'play') feed(`${nm(l)} takes the lead`, l.color);
  crownOwner = l;
  crown.visible = !!l && !l.dead && (game.state !== 'results' || game.win === 'topple');
  if (crown.visible) { const h = l.head; crown.position.set(h.x, h.y + 0.55 + Math.sin(performance.now() / 300) * 0.05, h.z); crown.rotation.y += dt * 1.5; }
}

// ---------------------------------------------------------------- camera
const camState = { pos: new THREE.Vector3(0, 40, 50), look: new THREE.Vector3(0, 2, 0), intro: false };
function updateCamera(dt) {
  let tp = new THREE.Vector3(), tl = new THREE.Vector3();
  const s = game.state;
  if (s === 'title' || s === 'lobby' || s === 'loading') {
    const a = performance.now() / 1000 * 0.07;
    tp.set(Math.sin(a) * 36, 15, Math.cos(a) * 36); tl.set(0, 5.5, 0);
    camState.pos.lerp(tp, 1 - Math.exp(-2 * dt)); camState.look.lerp(tl, 1 - Math.exp(-2 * dt));
  } else if (s === 'end' && game.win === 'topple' || s === 'results') {
    const tgt = s === 'results' && crownOwner ? crownOwner.pos : titan.pos;
    if (s === 'results') { tl.set(tgt.x, tgt.y - 1.2, tgt.z); tp.set(tgt.x + 2.5, tgt.y + 5, tgt.z + 9); }
    else { tl.set(tgt.x, 3, tgt.z); tp.set(tgt.x + 6, 12, tgt.z + 22); }
    camState.pos.lerp(tp, 1 - Math.exp(-1.6 * dt)); camState.look.lerp(tl, 1 - Math.exp(-2.5 * dt));
  } else {
    const al = game.players.filter(p => !p.dead);
    const c = new THREE.Vector3(); for (const p of al) c.add(p.pos); if (al.length) c.multiplyScalar(1 / al.length);
    c.lerp(titan.pos, 0.3); c.y = 0;
    let spread = 6; for (const p of al) spread = Math.max(spread, Math.hypot(p.pos.x - c.x, p.pos.z - c.z));
    spread = Math.max(spread, Math.hypot(titan.pos.x - c.x, titan.pos.z - c.z) + 2);
    const vf = THREE.MathUtils.degToRad(camera.fov) / 2, hf = Math.atan(Math.tan(vf) * camera.aspect);
    const half = spread + 4.5;
    let d = Math.max(half / Math.tan(hf), half * 0.85 / Math.tan(vf)) * 1.08;
    if (camera.aspect < 1) d *= 0.82;
    d = THREE.MathUtils.clamp(d, camera.aspect < 1 ? 26 : 30, 70);
    if (s === 'intro' && game.t < 2.6) d *= 1.25;
    tl.set(c.x * 0.85, 1.2, c.z * 0.85 + 1);
    tp.set(tl.x, d * 0.85, tl.z + d * 0.54);
    const k = camState.intro ? 1 : 1 - Math.exp(-2.4 * dt); camState.intro = false;
    camState.pos.lerp(tp, k); camState.look.lerp(tl, k);
  }
  camera.position.copy(camState.pos).add(fx.shakeOffset);
  camera.lookAt(camState.look);
}

// ---------------------------------------------------------------- loop
function step(dt) {
  const sdt = dt * game.timeScale;
  if (game.state === 'title' || game.state === 'lobby') { titan.update(dt, game); if (game.state === 'title' && titan.cur !== titan.actions.Dance && Math.random() < dt * 0.15) titan.play('Wave', 0.3); }
  else if (game.state === 'results') { titan.update(dt, game); for (const p of game.players) { p.mixer.update(dt); } updateCrown(dt); updateCoins(dt); }
  else matchStep(sdt);
  fx.update(sdt, camera);
}
function uiInput() {
  if (game.state === 'title' && (startPressed() || joinPresses().length)) { resumeAudio(); music('menu'); goLobby(); return; }
  if (game.state === 'lobby') { for (const d of joinPresses()) joinDevice(d); if (startPressed()) startMatch(); }
  else if (game.state === 'results' && startPressed()) startMatch();
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  pollInput(); uiInput();
  step(dt);
  render(dt);
}
function render(dt) {
  drawCoins();
  updateCamera(dt);
  if (game.state === 'intro' || game.state === 'play' || game.state === 'end') { updateLabels(); updateCards(); }
  else if (game.state !== 'results') for (const el of labelEls) el.style.display = 'none';
  W.grade.uniforms.flash.value = fx.flashAmt * 0.6;
  W.composer.render();
}

// ---------------------------------------------------------------- test hook (headless bot matches)
window.__tt.botMatch = (n = 4, seconds = 170) => {
  game.seats = []; game.want = n; params.set('bots', '1');
  startMatch();
  const dt = 1 / 30; let s = 0;
  while (s < seconds && game.state !== 'results') { step(dt); s += dt; }
  return {
    state: game.state, win: game.win, simSeconds: Math.round(s), timeLeft: Math.round(game.timeLeft), hp: titan.hp, maxHp: titan.maxHp,
    stats: game.stats, players: game.players.map(p => ({ name: p.name, coins: p.coins, cores: p.cores, final: p.finalBlow })),
  };
};
window.__tt.render = () => { render(0.016); };
window.__tt.goLobby = goLobby;
window.__tt.startMatch = startMatch;
window.__tt.step = (sec, dt = 1 / 30) => { for (let s = 0; s < sec; s += dt) step(dt); render(dt); };
window.__tt.snap = () => { camState.intro = true; render(0.016); };
window.__tt.pump = (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) { pollInput(); uiInput(); step(dt); } };
