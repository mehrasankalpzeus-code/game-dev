// Renderer, sky, light, the floating arena and its decoration.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { A, instanced } from './assets.js';

export const R = 15;            // arena floor radius
export const TILE = 1.5;        // floor tile size
export const WALL_H = 1.5;

const rand = (a, b) => a + Math.random() * (b - a);
const M = (x, y, z, ry = 0, s = 1, sy = s) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, sy, s));

export function createWorld(canvas) {
  const mobile = matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const HORIZON = new THREE.Color('#ffd6b8');
  scene.fog = new THREE.Fog(new THREE.Color('#c9c6f2'), 70, 200);

  const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.5, 600);
  camera.position.set(0, 26, 30);

  // ---- sky dome: gradient with a soft sun
  const sunDir = new THREE.Vector3(-0.55, 0.62, -0.56).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#2f5fd0') }, mid: { value: new THREE.Color('#7fb2ff') }, hor: { value: HORIZON }, low: { value: new THREE.Color('#9fb0ff') }, sun: { value: sunDir } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 vP; uniform vec3 top,mid,hor,low,sun;
      void main(){ float h=vP.y; vec3 c = h>0.0 ? mix(mix(hor,mid,smoothstep(0.0,0.25,h)),top,smoothstep(0.25,0.9,h)) : mix(hor,low,smoothstep(0.0,-0.4,h));
      float s=max(dot(vP,sun),0.0); c += vec3(1.0,0.85,0.6)*(pow(s,600.0)*3.0 + pow(s,12.0)*0.35);
      gl_FragColor = vec4(c,1.0); }`,
  }));
  scene.add(sky);

  // ---- lights
  scene.add(new THREE.HemisphereLight('#cfe3ff', '#8a6a5a', 1.25));
  const sun = new THREE.DirectionalLight('#fff1dc', 3.0);
  sun.position.copy(sunDir).multiplyScalar(60);
  sun.castShadow = true;
  sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
  const sc = sun.shadow.camera; sc.left = -24; sc.right = 24; sc.top = 24; sc.bottom = -24; sc.near = 10; sc.far = 140;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight('#ffb4d0', 0.9); rim.position.set(30, 12, 25); scene.add(rim);

  // ---- arena floor (instanced tiles)
  const floorM = [], detailM = [];
  const n = Math.ceil(R / TILE);
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const x = i * TILE, z = j * TILE;
    if (Math.hypot(x, z) > R - 0.2) continue;
    const ring = Math.hypot(x, z);
    const fancy = (ring < 4.5) || (Math.abs(ring - 10) < 0.8) || Math.random() < 0.06;
    (fancy ? detailM : floorM).push(M(x, 0, z, (Math.floor(Math.random() * 4)) * Math.PI / 2, TILE, fancy ? 1 : TILE));
  }
  scene.add(instanced('floor', floorM, { cast: false }));
  scene.add(instanced('floorDetail', detailM, { cast: false }));

  // ---- rocky underside of the island
  scene.add(makeRock(R + 0.6, 16, '#b9876a', '#6f4b5a'));

  // ---- walls, columns, gaps. Colliders are circles {x,z,r,h}.
  const colliders = [];
  const colM = [], colDM = [], wallM = [], banM = [];
  const segs = 28;
  const gaps = new Set([2, 3, 9, 10, 16, 17, 23, 24]); // open edges you can be shoved through
  for (let k = 0; k < segs; k++) {
    const a = (k / segs) * Math.PI * 2, a2 = ((k + 1) / segs) * Math.PI * 2;
    const x = Math.cos(a) * (R - 0.5), z = Math.sin(a) * (R - 0.5);
    const gap = gaps.has(k) && gaps.has((k + segs - 1) % segs);
    if (!gap) {
      (Math.random() < 0.25 ? colDM : colM).push(M(x, 0, z, 0, 1.6, 2.6));
      colliders.push({ x, z, r: 0.55, h: 2.6 });
    }
    if (!gaps.has(k)) {
      const mx = Math.cos((a + a2) / 2) * (R - 0.5), mz = Math.sin((a + a2) / 2) * (R - 0.5);
      const len = 2 * (R - 0.5) * Math.sin(Math.PI / segs);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(mx, 0, mz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(a + a2) / 2 + Math.PI / 2), new THREE.Vector3(len, WALL_H * 0.6, 1.3));
      wallM.push(m);
      for (let t = 0; t < 3; t++) { const tt = (t + 0.5) / 3, aa = a + (a2 - a) * tt; colliders.push({ x: Math.cos(aa) * (R - 0.5), z: Math.sin(aa) * (R - 0.5), r: 0.5, h: WALL_H * 0.6 }); }
      if (k % 4 === 1) banM.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * (R - 0.15), 0, Math.sin(a) * (R - 0.15)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a - Math.PI / 2), new THREE.Vector3(2.2, 2.6, 2.2)));
    }
  }
  scene.add(instanced('column', colM), instanced('columnDamaged', colDM), instanced('wall', wallM), instanced('banner', banM));

  // ---- raised grassy platforms inside the arena (high ground)
  const plats = [];
  const pm = [];
  for (const ang of [0.5, 2.6, 4.7]) {
    const x = Math.cos(ang) * 9.2, z = Math.sin(ang) * 9.2;
    pm.push(M(x, 0, z, ang, 0.9, 2.0));
    plats.push({ x, z, r: 2.2, top: 1.0 });
  }
  scene.add(instanced('island', pm));
  // trees and grass on the platforms
  const treeM = [], grassM = [];
  for (const p of plats) {
    treeM.push(M(p.x + rand(-0.6, 0.6), p.top, p.z + rand(-0.6, 0.6), rand(0, 6), rand(1.6, 2.1)));
    for (let g = 0; g < 4; g++) grassM.push(M(p.x + rand(-1.8, 1.8), p.top, p.z + rand(-1.8, 1.8), rand(0, 6), rand(1.2, 1.8)));
    colliders.push({ x: treeM[treeM.length - 1].elements[12], z: treeM[treeM.length - 1].elements[14], r: 0.35, h: 4, onTop: p });
  }

  // ---- outer sky islands with statues, trees and flags
  const isleM = [], statueM = [], flagM = [];
  const isles = [];
  for (let k = 0; k < 9; k++) {
    const a = k / 9 * Math.PI * 2 + rand(-0.2, 0.2), d = rand(28, 46), y = rand(-6, 7), s = rand(1.4, 2.8);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    isleM.push(M(x, y, z, rand(0, 6), s, s * 1.4));
    isles.push({ x, y, z, s });
    const top = y + 0.5 * s * 1.4;
    const nt = 1 + Math.floor(Math.random() * 3);
    for (let t = 0; t < nt; t++) treeM.push(M(x + rand(-1.5, 1.5) * s * 0.5, top, z + rand(-1.5, 1.5) * s * 0.5, rand(0, 6), rand(1.8, 3)));
    if (k % 3 === 0) statueM.push(M(x, top, z, -a + Math.PI / 2, 3));
    if (k % 3 === 1) flagM.push(M(x, top, z, rand(0, 6), 2.4));
    for (let g = 0; g < 5; g++) grassM.push(M(x + rand(-2, 2) * s * 0.5, top, z + rand(-2, 2) * s * 0.5, rand(0, 6), rand(1.5, 2.5)));
  }
  scene.add(instanced('island', isleM), instanced('tree', treeM), instanced('grass', grassM, { cast: false }), instanced('statue', statueM), instanced('flag', flagM));
  for (const i of isles) { const rk = makeRock(2.5 * i.s * 0.95, 4 * i.s, '#b9876a', '#6f4b5a', 10); rk.position.set(i.x, i.y + 0.02, i.z); scene.add(rk); }

  // ---- big statues guarding the arena (north)
  scene.add(instanced('statue', [M(-6, 0, -R - 3.2, 0.3, 4.5), M(6, 0, -R - 3.2, -0.3, 4.5)]));
  const ledge = makeRock(4.2, 7, '#b9876a', '#6f4b5a', 10); ledge.position.set(-6, 0.01, -R - 3.2); scene.add(ledge);
  const ledge2 = ledge.clone(); ledge2.position.x = 6; scene.add(ledge2);
  const ledgeTop = instanced('island', [M(-6, -0.5, -R - 3.2, 0, 1.6, 1), M(6, -0.5, -R - 3.2, 0, 1.6, 1)]); scene.add(ledgeTop);

  // ---- cloud sea
  const clouds = new THREE.Group();
  const cm = [];
  for (let k = 0; k < 140; k++) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 150 + 4;
    const s = rand(7, 18);
    cm.push(M(Math.cos(a) * d, rand(-26, -14) - (d < 20 ? 4 : 0), Math.sin(a) * d, rand(0, 6), s, s * 0.45));
  }
  const cloudSea = instanced('cloud', cm, { cast: false, receive: false });
  cloudSea.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.color = new THREE.Color('#fff4f0'); o.material.emissive = new THREE.Color('#ffd8e4'); o.material.emissiveIntensity = 0.25; } });
  clouds.add(cloudSea);
  const hm = [];
  for (let k = 0; k < 26; k++) { const a = Math.random() * Math.PI * 2, d = rand(55, 130); const s = rand(6, 14); hm.push(M(Math.cos(a) * d, rand(4, 30), Math.sin(a) * d, rand(0, 6), s, s * 0.5)); }
  const high = instanced('cloud', hm, { cast: false, receive: false });
  high.traverse(o => { if (o.isMesh) { o.material = cloudSea.children[0].material; } });
  clouds.add(high);
  scene.add(clouds);

  // ---- post-processing
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: mobile ? 2 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.55, 0.55, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amt: { value: 0.32 }, flash: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float amt, flash; varying vec2 vUv;
      void main(){ vec4 c=texture2D(tDiffuse,vUv); vec2 d=vUv-.5; float v=1.-dot(d,d)*amt*2.2;
      c.rgb*=v; c.rgb = mix(c.rgb, c.rgb*vec3(1.04,1.0,0.97), .6); c.rgb += vec3(1.,.95,.85)*flash; gl_FragColor=c; }`,
  });
  composer.addPass(grade);

  function resize() {
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
    composer.setSize(innerWidth, innerHeight);
    camera.fov = camera.aspect < 0.8 ? 58 : camera.aspect < 1.2 ? 50 : 42; camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize); resize();

  // Floor height under (x,z) for a body at height y; -Infinity if nothing.
  function groundAt(x, z, y) {
    let g = -Infinity;
    if (Math.hypot(x, z) < R) g = 0;
    for (const p of plats) if (Math.hypot(x - p.x, z - p.z) < p.r && y >= p.top - 0.35) g = Math.max(g, p.top);
    return g;
  }
  // Push a body out of walls, columns and platform sides.
  function collide(pos, rad) {
    for (const c of colliders) {
      if (pos.y > (c.onTop ? c.onTop.top : 0) + c.h) continue;
      const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), min = c.r + rad;
      if (d < min && d > 1e-4) { pos.x = c.x + dx / d * min; pos.z = c.z + dz / d * min; }
    }
    for (const p of plats) {
      if (pos.y >= p.top - 0.35) continue;
      const dx = pos.x - p.x, dz = pos.z - p.z, d = Math.hypot(dx, dz), min = p.r + rad * 0.6;
      if (d < min && d > 1e-4) { pos.x = p.x + dx / d * min; pos.z = p.z + dz / d * min; }
    }
  }

  return { renderer, scene, camera, composer, bloom, grade, clouds, plats, colliders, groundAt, collide, mobile, sun };
}

// Low-poly rock cone hanging under an island.
function makeRock(radius, depth, cTop, cBot, seg = 22) {
  const rings = 6, pos = [], col = [];
  const top = new THREE.Color(cTop), bot = new THREE.Color(cBot);
  const pts = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings, row = [];
    const rad = radius * (1 - Math.pow(t, 1.35)) * (r === 0 ? 1 : rand(0.85, 1.08));
    for (let s = 0; s < seg; s++) {
      const a = s / seg * Math.PI * 2 + (r % 2 ? Math.PI / seg : 0);
      const jr = r === 0 ? 1 : rand(0.82, 1.12);
      row.push(new THREE.Vector3(Math.cos(a) * rad * jr, -t * depth * (r === rings ? 1 : rand(0.9, 1.05)) - 0.02, Math.sin(a) * rad * jr));
    }
    pts.push(row);
  }
  const tip = new THREE.Vector3(rand(-0.5, 0.5), -depth * 1.1, rand(-0.5, 0.5));
  const push = (a, b, c, t) => { pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); const k = top.clone().lerp(bot, t).offsetHSL(0, 0, rand(-0.04, 0.04)); for (let i = 0; i < 3; i++) col.push(k.r, k.g, k.b); };
  for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) {
    const a = pts[r][s], b = pts[r][(s + 1) % seg], c = pts[r + 1][s], d = pts[r + 1][(s + 1) % seg];
    push(a, c, b, r / rings); push(b, c, d, r / rings);
  }
  for (let s = 0; s < seg; s++) push(pts[rings][s], tip, pts[rings][(s + 1) % seg], 1);
  // top cap (dark, hidden mostly)
  for (let s = 0; s < seg; s++) push(new THREE.Vector3(0, -0.03, 0), pts[0][s], pts[0][(s + 1) % seg], 0.1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }));
  m.receiveShadow = true;
  return m;
}
