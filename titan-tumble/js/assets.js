// Loads every model and sound, reporting progress.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODELS = {
  soldier: 'assets/models/character-soldier.glb',
  titan: 'assets/models/titan.glb',
  floor: 'assets/models/floor.glb',
  floorDetail: 'assets/models/floor-detail.glb',
  column: 'assets/models/column.glb',
  columnDamaged: 'assets/models/column-damaged.glb',
  wall: 'assets/models/wall.glb',
  wallGate: 'assets/models/wall-gate.glb',
  banner: 'assets/models/banner.glb',
  statue: 'assets/models/statue.glb',
  tree: 'assets/models/tree.glb',
  trophy: 'assets/models/trophy.glb',
  block: 'assets/models/block.glb',
  stairs: 'assets/models/stairs.glb',
  coin: 'assets/models/pk/coin.glb',
  cloud: 'assets/models/pk/cloud.glb',
  dust: 'assets/models/pk/dust.glb',
  grass: 'assets/models/pk/grass.glb',
  grassSmall: 'assets/models/pk/grass-small.glb',
  island: 'assets/models/pk/platform-grass-large-round.glb',
  platform: 'assets/models/pk/platform.glb',
  debris: 'assets/models/pk/brick-particle.glb',
  flag: 'assets/models/pk/flag.glb',
};
const SOUNDS = ['coin', 'jump', 'land', 'fall', 'break', 'impact', 'skid', 'enemy_attack', 'enemy_destroy', 'enemy_hurt', 'blaster', 'toggle', 'placement-a', 'ambience', 'walking'];

export const A = { gltf: {}, buffers: {} };

export async function loadAll(onProgress) {
  const loader = new GLTFLoader();
  const keys = Object.keys(MODELS);
  const total = keys.length + SOUNDS.length;
  let done = 0;
  const tick = () => onProgress(++done / total);
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  A.ctx = ctx;
  await Promise.all([
    ...keys.map(k => loader.loadAsync(MODELS[k]).then(g => { A.gltf[k] = g; tick(); })),
    ...SOUNDS.map(s => fetch('assets/sounds/' + s + '.mp3').then(r => r.arrayBuffer())
      .then(b => new Promise(res => ctx.decodeAudioData(b, res, () => res(null))))
      .then(buf => { A.buffers[s] = buf; tick(); })
      .catch(() => tick())),
  ]);
  // shadows on every static model
  for (const k of keys) A.gltf[k].scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return A;
}

// A geometry+material list for instancing a static model.
export function meshParts(key) {
  const parts = [];
  const root = A.gltf[key].scene;
  root.updateMatrixWorld(true);
  root.traverse(o => { if (o.isMesh) parts.push({ geo: o.geometry.clone().applyMatrix4(o.matrixWorld), mat: o.material }); });
  return parts;
}

// Many copies of one model as InstancedMeshes; matrices is an array of Matrix4.
export function instanced(key, matrices, { cast = true, receive = true } = {}) {
  const g = new THREE.Group();
  for (const p of meshParts(key)) {
    const im = new THREE.InstancedMesh(p.geo, p.mat, matrices.length);
    matrices.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = cast; im.receiveShadow = receive;
    g.add(im);
  }
  return g;
}
