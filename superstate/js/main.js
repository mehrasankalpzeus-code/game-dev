// SUPERSTATE main: renderer, isometric camera, input, and the turn loop that ties
// the world board, rules engine, bots, mini games, UI, audio and bug catcher together.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { NATIONS, nationById } from './data.js';
import { createWorld } from './world.js';
import { chooseMove as botChooseMove } from './ai.js';
import { playMinigame, botScore } from './minigames.js';
import { ui } from './ui.js';
import { audio } from './audio.js';
import { installBugCatcher } from './bugcatcher.js';
import { createFlow } from './flow.js';

// ------------------------------------------------------------------ helpers
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------------ renderer
const canvas = document.getElementById('gl');
const labelRoot = document.getElementById('labels');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
} catch (err) {
  document.getElementById('ui').innerHTML = '<div class="ss-screen" style="display:grid;place-items:center;padding:24px;text-align:center"><p>This browser could not start 3D graphics (WebGL). Try Chrome or another up to date browser.</p></div>';
  throw err;
}
const MAX_DPR = isTouch ? 1.5 : 2;
let dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
renderer.setPixelRatio(dpr);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();

// Isometric orthographic camera looking from the front (+z), a little turned for depth.
const HALF_H = 22;
const YAW = -0.3;
const PITCH = 0.92;
const CAM_DIST = 160;
const camDir = new THREE.Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH)).normalize();
const camera = new THREE.OrthographicCamera(-HALF_H, HALF_H, HALF_H, -HALF_H, 1, 420);
const camRight = new THREE.Vector3(Math.cos(YAW), 0, -Math.sin(YAW));
const camFwd = new THREE.Vector3(-Math.sin(YAW), 0, -Math.cos(YAW)); // ground direction "up the screen"

const view = { target: new THREE.Vector3(0, 1.2, 0), zoom: 1, minZoom: 0.3, maxZoom: 4.5, overview: 1 };
function applyCamera() {
  camera.position.copy(view.target).addScaledVector(camDir, CAM_DIST);
  camera.lookAt(view.target);
  camera.zoom = view.zoom;
  camera.updateProjectionMatrix();
}

// Lights: low dusk sun behind the board (matches the ocean shine), cool fill from the camera side.
const hemi = new THREE.HemisphereLight('#8fa2ff', '#2a1838', 1.05);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffb27a', 2.4);
sun.position.set(-0.55, 0.52, -0.74).multiplyScalar(110);
sun.castShadow = true;
const SHADOW = isTouch ? 1024 : 2048;
sun.shadow.mapSize.set(SHADOW, SHADOW);
Object.assign(sun.shadow.camera, { left: -58, right: 58, top: 44, bottom: -44, near: 10, far: 260 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const fill = new THREE.DirectionalLight('#7fb6ff', 0.75);
fill.position.set(0.4, 0.6, 1).multiplyScalar(100);
scene.add(fill, fill.target);
const rim = new THREE.DirectionalLight('#ff6fb0', 0.35);
rim.position.set(1, 0.3, -0.4).multiplyScalar(100);
scene.add(rim);

// Post: bloom for the neon.
const rt = new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType,
  samples: renderer.capabilities.isWebGL2 ? (isTouch ? 2 : 4) : 0,
});
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.85);
composer.addPass(bloom);
composer.addPass(new OutputPass());
let useBloom = true;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const aspect = w / Math.max(1, h);
  camera.left = -HALF_H * aspect; camera.right = HALF_H * aspect;
  camera.top = HALF_H; camera.bottom = -HALF_H;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(dpr);
  composer.setSize(w, h);
  bloom.resolution.set(w * dpr * 0.5, h * dpr * 0.5);
  // Overview zoom: whole board on landscape; on a portrait phone show about two thirds of the width.
  const fitW = (2 * HALF_H * aspect) / 92;
  const fitH = (2 * HALF_H) / 46;
  const fit = Math.min(fitW, fitH);
  view.overview = aspect < 0.9 ? Math.max(fit, (2 * HALF_H * aspect) / 54) : fit;
  view.minZoom = Math.min(fit, view.overview) * 0.9;
  view.zoom = clamp(view.zoom, view.minZoom, view.maxZoom);
  applyCamera();
}

// ------------------------------------------------------------------ world
let world = null;
const BOUNDS = { minX: -44, maxX: 44, minZ: -22, maxZ: 24 };
function clampTarget() {
  view.target.x = clamp(view.target.x, BOUNDS.minX, BOUNDS.maxX);
  view.target.z = clamp(view.target.z, BOUNDS.minZ, BOUNDS.maxZ);
}

// camera flights
// A flight's promise always settles: when it lands, when a newer flight replaces it, or when
// the player grabs the camera (cancelFlight). The turn loop awaits these, so a lost promise
// would freeze the game.
let flight = null;
function cancelFlight() {
  if (!flight) return;
  const r = flight.resolve;
  flight = null;
  r();
}
function flyTo(target, zoom, ms = 900) {
  cancelFlight();
  const from = { t: view.target.clone(), z: view.zoom };
  const tx = Number.isFinite(target?.x) ? clamp(target.x, BOUNDS.minX, BOUNDS.maxX) : from.t.x;
  const tz = Number.isFinite(target?.z) ? clamp(target.z, BOUNDS.minZ, BOUNDS.maxZ) : from.t.z;
  const z = Number.isFinite(zoom) ? zoom : view.zoom;
  const to = { t: new THREE.Vector3(tx, 1.2, tz), z: clamp(z, view.minZoom, view.maxZoom) };
  if (reduceMotion) ms = Math.min(ms, 150);
  return new Promise(resolve => {
    flight = { from, to, start: performance.now(), ms: Math.max(1, ms), resolve };
  });
}
function stepFlight(now) {
  if (!flight) return;
  const k = clamp((now - flight.start) / flight.ms, 0, 1);
  const e = ease(k);
  view.target.lerpVectors(flight.from.t, flight.to.t, e);
  // zoom in log space feels even
  view.zoom = Math.exp(THREE.MathUtils.lerp(Math.log(flight.from.z), Math.log(flight.to.z), e));
  applyCamera();
  if (k >= 1) { const r = flight.resolve; flight = null; r(); }
}
function regionPos(id) { return world ? world.center(id, new THREE.Vector3()) : new THREE.Vector3(); }
function capitalPos(nid) { return regionPos(nationById[nid].capital); }

// Fit a set of regions on screen.
function fitRegions(ids, ms = 700, maxZoom = 1.6) {
  if (!ids || !ids.length) return Promise.resolve();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const id of ids) {
    const p = regionPos(id);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const w = maxX - minX + 18, d = maxZ - minZ + 18;
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  // leave room for the HUD (top) and the prompt (bottom)
  const zw = (2 * HALF_H * aspect) / w;
  const zh = (2 * HALF_H * 0.7) / (d * Math.sin(PITCH) + 6);
  return flyTo({ x: cx, z: cz + 1.5 }, Math.min(maxZoom, zw, zh), ms);
}

// ------------------------------------------------------------------ input (pan, pinch, wheel, tap)
const pointers = new Map();
const TAP_SLOP = 8; // px a finger may wander and still count as a tap
let gesture = null;
const ndcOf = (x, y) => ({ x: (x / window.innerWidth) * 2 - 1, y: -(y / window.innerHeight) * 2 + 1 });
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.2);
const _ray = new THREE.Raycaster();
function groundAt(x, y) {
  const n = ndcOf(x, y);
  _ray.setFromCamera(new THREE.Vector2(n.x, n.y), camera);
  const p = new THREE.Vector3();
  return _ray.ray.intersectPlane(groundPlane, p) ? p : null;
}
function zoomAround(x, y, factor) {
  const before = groundAt(x, y);
  view.zoom = clamp(view.zoom * factor, view.minZoom, view.maxZoom);
  applyCamera();
  const after = groundAt(x, y);
  if (before && after) { view.target.x += before.x - after.x; view.target.z += before.z - after.z; }
  clampTarget();
  applyCamera();
}
function panBy(dx, dy) {
  const upp = (2 * HALF_H / view.zoom) / window.innerHeight; // world units per pixel
  view.target.addScaledVector(camRight, -dx * upp);
  view.target.addScaledVector(camFwd, dy * upp / Math.sin(PITCH));
  clampTarget();
  applyCamera();
}

canvas.addEventListener('pointerdown', (e) => {
  audio.init();
  canvas.setPointerCapture?.(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  cancelFlight();
  if (pointers.size === 1) gesture = { type: 'pan', sx: e.clientX, sy: e.clientY, t: performance.now(), moved: 0 };
  else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    gesture = { type: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, moved: 99 };
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (!gesture) return;
  if (gesture.type === 'pan' && pointers.size === 1) {
    gesture.moved += Math.abs(dx) + Math.abs(dy);
    if (gesture.moved > TAP_SLOP) panBy(dx, dy);
  } else if (gesture.type === 'pinch' && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (gesture.dist > 0) zoomAround(mx, my, dist / gesture.dist);
    panBy(mx - gesture.mx, my - gesture.my);
    gesture.dist = dist; gesture.mx = mx; gesture.my = my;
  }
});
function endPointer(e) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (gesture && gesture.type === 'pan' && pointers.size === 0) {
    const quick = performance.now() - gesture.t < 500;
    if (gesture.moved <= TAP_SLOP && quick) {
      const n = ndcOf(e.clientX, e.clientY);
      const id = world ? world.pick(n.x, n.y, camera) : null;
      flow.tap(id);
    }
  }
  if (pointers.size === 0) gesture = null;
  else if (pointers.size === 1) {
    const [a] = [...pointers.values()];
    gesture = { type: 'pan', sx: a.x, sy: a.y, t: 0, moved: 99 };
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  cancelFlight();
  // deltaMode 1 = lines (Firefox), 2 = pages
  const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
  zoomAround(e.clientX, e.clientY, Math.exp(-clamp(dy, -240, 240) * 0.0016));
}, { passive: false });
window.addEventListener('keydown', (e) => {
  if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  const step = 60;
  if (e.key === 'ArrowLeft') panBy(step, 0);
  else if (e.key === 'ArrowRight') panBy(-step, 0);
  else if (e.key === 'ArrowUp') panBy(0, step);
  else if (e.key === 'ArrowDown') panBy(0, -step);
  else if (e.key === '+' || e.key === '=') zoomAround(innerWidth / 2, innerHeight / 2, 1.15);
  else if (e.key === '-' || e.key === '_') zoomAround(innerWidth / 2, innerHeight / 2, 1 / 1.15);
});
window.addEventListener('pointerdown', () => audio.init(), { capture: true });
window.addEventListener('keydown', () => audio.init(), { capture: true });

// ------------------------------------------------------------------ render loop + auto quality
const clock = new THREE.Clock();
let simTime = 0;
let paused = false;      // bug catcher pause
let renderHold = false;  // mini game on top: skip 3D work
let bug = null;
const perf = { frames: 0, acc: 0, checked: 0, slow: 0 };

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.1);
  if (renderHold) return;
  const now = performance.now();
  stepFlight(now);
  if (!paused) {
    simTime += dt;
    if (attract) stepAttract(dt);
    world && world.update(dt, simTime, camera);
  }
  if (useBloom) composer.render(); else renderer.render(scene, camera);
  bug && bug.captureFrame();
  autoQuality(dt);
}

// Drop resolution, then bloom, if the phone can't keep up. Checked over the first ~10 seconds of play.
function autoQuality(dt) {
  if (perf.checked >= 3) return;
  perf.frames++; perf.acc += dt;
  if (perf.acc < 3) return;
  const fps = perf.frames / perf.acc;
  perf.frames = 0; perf.acc = 0; perf.checked++;
  if (fps < 40) {
    if (dpr > 1.01) { dpr = Math.max(1, dpr - 0.5); resize(); }
    else if (useBloom) { useBloom = false; renderer.toneMapping = THREE.ACESFilmicToneMapping; }
    else if (sun.castShadow) { sun.castShadow = false; renderer.shadowMap.enabled = false; }
  }
}

// Title-screen drift across the capitals.
let attract = null;
function startAttract() {
  const stops = ['apex', 'albion', 'jade', 'kyoto'];
  attract = { i: 0, t: 0, stops };
  view.zoom = clamp(view.overview * 2.1, view.minZoom, view.maxZoom);
}
function stepAttract(dt) {
  if (flight) return;
  attract.t += dt;
  if (attract.t > 0.1) {
    attract.t = -6;
    const id = attract.stops[attract.i++ % attract.stops.length];
    const p = regionPos(id);
    flyTo({ x: p.x, z: p.z + 2 }, clamp(view.overview * 2.3, view.minZoom, 2.2), 5200);
  }
}
function stopAttract() { attract = null; cancelFlight(); }

// ------------------------------------------------------------------ turn flow (js/flow.js)
// Mini game layer: full-screen host inside #overlay, 3D rendering paused while it is up.
const minigameHost = {
  open() {
    const root = document.createElement('div');
    root.className = 'mg-host';
    root.style.cssText = 'position:fixed;inset:0;z-index:20';
    const overlay = document.getElementById('overlay');
    overlay.querySelectorAll('.ui-modal').forEach(el => el.remove());
    overlay.append(root);
    renderHold = true;
    return root;
  },
  close(root) {
    root.remove();
    renderHold = false;
    clock.getDelta();
  },
};

// Waits that also hold while the bug catcher has the game paused.
async function gameSleep(ms) {
  await sleep(ms);
  while (paused) await sleep(120);
}

const flow = createFlow({
  ui, audio, playMinigame, botScore, chooseMove: botChooseMove,
  getWorld: () => world,
  cam: {
    flyTo, fitRegions, regionPos,
    get overview() { return view.overview; },
    get zoom() { return view.zoom; },
    get minZoom() { return view.minZoom; },
    // World-units to push the camera target so a spot sits above the move sheet (portrait phones).
    sheetLift(zoom) {
      const aspect = window.innerWidth / Math.max(1, window.innerHeight);
      const frac = aspect < 0.9 ? 0.2 : 0.08;
      return (frac * 2 * HALF_H) / Math.max(0.05, zoom) / Math.sin(PITCH);
    },
  },
  host: minigameHost,
  sleep: gameSleep,
  reduceMotion,
  log: (ev) => { bug && bug.record(ev); },
  onRestart: () => location.reload(),
  onGameStart: () => stopAttract(),
});

// My City: zoom to the (current or first) human player's capital, tap again to see the whole map.
let myCityOn = false;
function onMyCity() {
  const game = flow.game, humans = flow.humans;
  const who = (game && humans.find(id => game.nations[id].alive)) || humans[0] || 'japan';
  if (myCityOn) { myCityOn = false; flyTo({ x: 0, z: 1 }, view.overview, 900); return; }
  myCityOn = true;
  const p = capitalPos(who);
  flyTo({ x: p.x, z: p.z + 1.5 }, 3.1, 1000);
}

// ------------------------------------------------------------------ boot
async function boot() {
  ui.showLoading(0.08, 'Loading fonts');
  try { await Promise.race([document.fonts.ready, sleep(2500)]); } catch { /* ignore */ }
  ui.showLoading(0.3, 'Raising the cities');
  await nextFrame();
  resize();
  world = createWorld(scene, { labelRoot });
  if (world.bounds && isFinite(world.bounds.minX)) {
    BOUNDS.minX = world.bounds.minX - 4; BOUNDS.maxX = world.bounds.maxX + 4;
    BOUNDS.minZ = world.bounds.minZ - 4; BOUNDS.maxZ = world.bounds.maxZ + 6;
  }
  ui.showLoading(0.75, 'Lighting the neon');
  await nextFrame();
  try { renderer.compile(scene, camera); } catch { /* ignore */ }
  ui.showLoading(1, 'Ready');
  view.zoom = view.overview;
  applyCamera();
  requestAnimationFrame(frame);
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));

  bug = installBugCatcher({
    canvas,
    getState: () => (flow.game ? { seed: flow.game.seed, ...flow.game.snapshot() } : { screen: 'title' }),
    pause: () => { paused = true; },
    resume: () => { paused = false; clock.getDelta(); },
    log: () => (flow.game ? flow.game.log.slice(-30) : []),
  });

  ui.setHandlers({
    onMyCity,
    onMenuRestart: () => location.reload(),
    onBug: () => bug && bug.toggle(),
    onToggleSound: (next) => { audio.init(); audio.setEnabled(next); },
  });

  startAttract();
  audio.music(null);
  await sleep(250);
  ui.showTitle({
    onPlay: () => {
      audio.init();
      ui.showSetup({
        nations: NATIONS,
        onStart: ({ seats }) => { flow.runGame(seats).catch(err => { console.error(err); ui.toast('Something broke. Press F8 or the bug button to report it.'); }); },
      });
    },
  });
}

boot().catch(err => {
  console.error(err);
  ui.toast('The world failed to load. Try reloading the page.');
});

// Exposed for quick debugging in the console (and the bug catcher).
window.__superstate = { get game() { return flow.game; }, scene, camera, view, flyTo, flow };
