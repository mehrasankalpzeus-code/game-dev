// Static GLSL / material lint for the world board and the four capital cities.
// There is no GPU here, so this catches what a real WebGL context would reject or render wrong:
//  - ShaderMaterial: undeclared identifiers, functions used before declaration, int literals mixed
//    into float maths, reversed smoothstep edges, varying mismatches, uniforms declared but not
//    supplied (and the reverse), array-uniform length, custom attributes missing on the geometry.
//  - onBeforeCompile: every string replace() must hit (checked against three r170's real chunks),
//    and the patched shader is checked like a ShaderMaterial.
//  - Built-in materials: vertexColors without a colour attribute, maps without uv, colour maps not
//    in sRGB, mismatched attribute counts, NaN positions, instanced attribute sizes.
// Usage (from superstate/): node --import ./tools/register.mjs tools/shader-lint.mjs
import * as THREE from 'three';

// ---- minimal DOM/canvas stub so the cities take their browser (CanvasTexture) paths ----
const ctxStub = new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
    if (k === 'measureText') return () => ({ width: 10 });
    if (k === 'getImageData') return (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
    if (k === 'canvas') return undefined;
    return () => {};
  },
  set(t, k, v) { t[k] = v; return true; },
});
globalThis.document = {
  createElement: (tag) => (tag === 'canvas' ? { width: 300, height: 150, style: {}, getContext: () => ctxStub } : { style: {}, classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, appendChild() {}, remove() {} }),
  getElementById: () => null,
  head: { appendChild() {} },
};

const { createWorld } = await import('../js/world.js');
const CITY = {};
for (const s of ['japan', 'china', 'england', 'usa']) CITY[s] = (await import(`../js/cities/${s}.js`)).buildCity;

// ---------------------------------------------------------------- three r170 program prefix
const SRC = (await import('node:fs')).readFileSync(new URL('../vendor/three/three.module.js', import.meta.url), 'utf8');
function prefixStrings(marker, nth) {
  let at = -1;
  for (let i = 0; i < nth; i++) at = SRC.indexOf(marker, at + 1);
  const end = SRC.indexOf('].filter( filterEmptyLine )', at);
  const body = SRC.slice(at, end);
  const out = [];
  for (const m of body.matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (!/ShaderChunk\[ $/.test(body.slice(0, m.index))) out.push(m[1].replace(/\\t/g, '\t').replace(/\\n/g, '\n'));
  for (const m of body.matchAll(/ShaderChunk\[ '(\w+)' \]/g)) out.push(THREE.ShaderChunk[m[1]]);
  return out.join('\n');
}
const GLSL3_DEFS = '\n#define attribute in\n#define varying out\n#define texture2D texture\n#define textureCube texture\n#define texture2DProj textureProj\n#define texture2DLodEXT textureLod\n#define texture2DProjLodEXT textureProjLod\n#define textureCubeLodEXT textureLod\n#define texture2DGradEXT textureGrad\n#define texture2DProjGradEXT textureProjGrad\n#define textureCubeGradEXT textureGrad\n';
// replaced by WebGLProgram.replaceLightNums / replaceClippingPlaneNums before compiling
const LIGHT_NUMS = '\n' + 'NUM_DIR_LIGHTS NUM_SPOT_LIGHTS NUM_SPOT_LIGHT_MAPS NUM_SPOT_LIGHT_COORDS NUM_RECT_AREA_LIGHTS NUM_POINT_LIGHTS NUM_HEMI_LIGHTS NUM_DIR_LIGHT_SHADOWS NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS NUM_SPOT_LIGHT_SHADOWS NUM_POINT_LIGHT_SHADOWS NUM_CLIPPING_PLANES UNION_CLIPPING_PLANES'.split(' ').map(n => '#define ' + n + ' 1').join('\n') + '\n';
const PRE_V = GLSL3_DEFS + LIGHT_NUMS + prefixStrings('prefixVertex = [', 2) + '\nuniform mat4 bindMatrix;';
const PRE_F = prefixStrings('prefixFragment = [', 2) +
  '\nvec3 toneMapping( vec3 color ) { return color; }\nvec4 linearToOutputTexel( vec4 value ) { return value; }\nfloat luminance( const in vec3 rgb ) { return 0.0; }\n' +
  '#define varying in\nlayout(location = 0) out highp vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\n' + GLSL3_DEFS + LIGHT_NUMS;

function resolveIncludes(s, depth = 0) {
  return s.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (m, name) => {
    const c = THREE.ShaderChunk[name];
    if (c === undefined) { problems.push(`#include <${name}> does not exist in three r170`); return ''; }
    return depth > 8 ? c : resolveIncludes(c, depth + 1);
  });
}

// ---------------------------------------------------------------- GLSL scanning
const TYPES = new Set('void bool int uint float vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4 mat2 mat3 mat4 mat2x2 mat2x3 mat2x4 mat3x2 mat3x3 mat3x4 mat4x2 mat4x3 mat4x4 sampler2D sampler3D samplerCube sampler2DShadow sampler2DArray isampler2D usampler2D samplerCubeShadow'.split(' '));
const KEYWORDS = new Set('attribute const uniform varying in out inout layout location centroid flat smooth break continue do for while switch case default if else true false discard return struct precision highp mediump lowp invariant'.split(' '));
const BUILTINS = new Set(('radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log exp2 log2 sqrt inversesqrt abs sign floor trunc round roundEven ceil fract mod modf min max clamp mix step smoothstep isnan isinf floatBitsToInt floatBitsToUint intBitsToFloat uintBitsToFloat packSnorm2x16 unpackSnorm2x16 packUnorm2x16 unpackUnorm2x16 packHalf2x16 unpackHalf2x16 length distance dot cross normalize faceforward reflect refract matrixCompMult outerProduct transpose determinant inverse lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual any all not textureSize texture textureProj textureLod textureOffset texelFetch texelFetchOffset textureProjOffset textureLodOffset textureProjLod textureProjLodOffset textureGrad textureGradOffset textureProjGrad textureProjGradOffset dFdx dFdy fwidth ' +
  'gl_Position gl_FragColor gl_FragCoord gl_FrontFacing gl_PointSize gl_VertexID gl_InstanceID gl_FragDepth gl_PointCoord').split(' '));
const CTOR = /^(?:float|int|uint|bool|[iub]?vec[234]|mat[234](?:x[234])?)$/;

function stripComments(s) { return s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' '); }
function tokenize(s) {
  const defines = new Set(), lines = [];
  for (const line of stripComments(s).split('\n')) {
    const m = line.match(/^\s*#\s*define\s+(\w+)/); if (m) defines.add(m[1]);
    if (/^\s*#/.test(line)) { lines.push(''); continue; }
    lines.push(line);
  }
  const toks = [];
  const re = /([A-Za-z_]\w*)|((?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?[uUfF]?)|(<<=|>>=|\+\+|--|<=|>=|==|!=|&&|\|\||\+=|-=|\*=|\/=|[-+*/%<>=!&|^?:;,.(){}\[\]~])/g;
  let m;
  const text = lines.join('\n');
  while ((m = re.exec(text))) toks.push(m[1] ? { k: 'id', v: m[1] } : m[2] ? { k: 'num', v: m[2] } : { k: 'op', v: m[3] });
  return { toks, defines };
}

// Returns { declared:Set, funcs:Map(name->first def index), calls:[{name,i}], used:[{name,i}], intVars:Set }
function scan(toks) {
  const types = new Set(TYPES);
  for (let i = 0; i < toks.length - 1; i++) if (toks[i].v === 'struct' && toks[i + 1].k === 'id') types.add(toks[i + 1].v);
  const declared = new Set(), funcs = new Map(), protos = new Map(), intVars = new Set(), calls = [], used = [];
  let depth = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.v === '{') depth++; else if (t.v === '}') depth--;
    if (t.k !== 'id') continue;
    if (types.has(t.v)) {
      // type [array] name ...
      let j = i + 1;
      if (toks[j]?.v === '[') { while (j < toks.length && toks[j].v !== ']') j++; j++; }
      if (toks[j]?.k === 'id' && !types.has(toks[j].v)) {
        const name = toks[j].v;
        if (toks[j + 1]?.v === '(') {
          // function definition or prototype
          let k = j + 1, pd = 0;
          for (; k < toks.length; k++) { if (toks[k].v === '(') pd++; else if (toks[k].v === ')' && --pd === 0) break; }
          if (toks[k + 1]?.v === '{') { if (!funcs.has(name)) funcs.set(name, i); } else if (!protos.has(name)) protos.set(name, i);
          declared.add(name);
        } else {
          declared.add(name); if (t.v === 'int' || t.v === 'uint') intVars.add(name);
          // comma-separated declarators at the same paren depth
          let k = j + 1, pd = 0;
          for (; k < toks.length; k++) {
            const v = toks[k].v;
            if (v === '(' || v === '[') pd++;
            else if (v === ')' || v === ']') { if (--pd < 0) break; }
            else if (v === ';' || v === '{') break;
            else if (v === ',' && pd === 0 && toks[k + 1]?.k === 'id') { declared.add(toks[k + 1].v); if (t.v === 'int') intVars.add(toks[k + 1].v); }
          }
        }
      }
      continue;
    }
    if (toks[i - 1]?.v === '.') continue; // swizzle / member
    if (toks[i + 1]?.v === '(') calls.push({ name: t.v, i });
    used.push({ name: t.v, i });
  }
  for (const [n, i] of protos) if (!funcs.has(n) || i < funcs.get(n)) funcs.set(n, i);
  return { declared, funcs, calls, used, intVars, types };
}

const problems = [];
const ARITH = new Set(['*', '/', '+', '-', '<', '>', '<=', '>=', '==', '!=', '=', '+=', '-=', '*=', '/=', '?', ':']);
function lintStage(label, prefix, body, userText) {
  const out = [];
  const full = resolveIncludes(prefix + '\n' + body);
  const { toks, defines } = tokenize(full);
  const sc = scan(toks);
  const known = (n) => sc.declared.has(n) || defines.has(n) || BUILTINS.has(n) || KEYWORDS.has(n) || sc.types.has(n);
  const seen = new Set();
  for (const u of sc.used) if (!known(u.name) && !seen.has(u.name)) { seen.add(u.name); out.push(`${label}: undeclared identifier '${u.name}'`); }
  for (const c of sc.calls) {
    const d = sc.funcs.get(c.name);
    if (d !== undefined && c.i < d) out.push(`${label}: function '${c.name}' used before it is declared`);
  }
  // user code only: int literals in float maths, reversed smoothstep, vecN = vecM(
  const ut = tokenize(userText).toks, us = scan(ut);
  let br = 0, forDepth = -1, pd = 0;
  for (let i = 0; i < ut.length; i++) {
    const t = ut[i];
    if (t.v === '[') br++; else if (t.v === ']') br--;
    if (t.v === 'for') forDepth = pd;
    if (t.v === '(') pd++; else if (t.v === ')') { pd--; if (pd === forDepth) forDepth = -1; }
    if (t.k !== 'num' || /[.eE]/.test(t.v) || br > 0 || forDepth >= 0) continue;
    const prev = ut[i - 1], next = ut[i + 1];
    const adj = (prev && ARITH.has(prev.v) && prev) || (next && ARITH.has(next.v) && next);
    if (!adj) continue;
    const other = adj === prev ? ut[i - 2] : ut[i + 2];
    if (other && (us.intVars.has(other.v) || /^(int|uint)$/.test(other.v))) continue;
    if (other && other.k === 'num' && !/[.eE]/.test(other.v)) continue;
    // `int x = 3` style
    let s = i; while (s > 0 && ![';', '{', '}'].includes(ut[s - 1].v)) s--;
    if (ut[s] && /^(int|uint|ivec[234])$/.test(ut[s].v)) continue;
    out.push(`${label}: int literal '${t.v}' next to '${adj.v}' (GLSL ES 3.0 has no implicit int->float): ...${ut.slice(Math.max(0, i - 4), i + 5).map(x => x.v).join(' ')}...`);
  }
  for (const m of stripComments(userText).matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)) {
    if (parseFloat(m[1]) >= parseFloat(m[2])) out.push(`${label}: smoothstep(${m[1]}, ${m[2]}, x) has edge0 >= edge1 (undefined in GLSL; use 1.0 - smoothstep(${m[2]}, ${m[1]}, x))`);
  }
  for (const m of stripComments(userText).matchAll(/smoothstep\(\s*([\w.]+)\s*\+\s*([\d.]+)\s*,\s*\1\s*-\s*\2\s*,/g)) {
    out.push(`${label}: smoothstep(${m[1]} + ${m[2]}, ${m[1]} - ${m[2]}, x) has edge0 > edge1 (undefined in GLSL)`);
  }
  for (const m of stripComments(userText).matchAll(/\b(float|vec[234])\s+\w+\s*=\s*(float|vec[234])\s*\(/g)) {
    if (m[1] !== m[2]) out.push(`${label}: ${m[1]} initialised from ${m[2]}(...)`);
  }
  return { out, sc, toks, defines, full };
}

function declsOf(text, qual) { // [{type, name, arr}]
  const res = [];
  const re = new RegExp(`\\b${qual}\\s+(?:(?:highp|mediump|lowp)\\s+)?(\\w+)\\s+([^;]+);`, 'g');
  for (const m of stripComments(text).matchAll(re)) {
    for (const part of m[2].split(',')) {
      const mm = part.trim().match(/^(\w+)\s*(?:\[\s*(\d+)\s*\])?/); if (mm) res.push({ type: m[1], name: mm[1], arr: mm[2] ? +mm[2] : 0 });
    }
  }
  return res;
}
const SIZE = { float: 1, vec2: 2, vec3: 3, vec4: 4, mat4: 16 };

// ---------------------------------------------------------------- collect materials
const recs = new Map(); // material -> { where:Set, objs:Set }
function collect(root, where) {
  root.traverse(o => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      let r = recs.get(m); if (!r) recs.set(m, r = { where: new Set(), objs: new Set() });
      r.where.add(where); r.objs.add(o);
    }
  });
}

const scene = new THREE.Scene();
const world = createWorld(scene, {});
const ids = world.regionIds;
const nations = ['japan', 'china', 'england', 'usa'];
for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) world.setPact(nations[a], nations[b], true);
world.setShield('japan', true); world.setLocked(ids[3], true); world.setOwner(ids[2], 'japan', true);
world.highlight(ids.slice(0, 5), '#ffcc00');
for (const k of ['claim', 'strike', 'build', 'absorb', 'shield', 'event']) world.fx(ids[1], k);
const cam = new THREE.OrthographicCamera(-40, 40, 30, -30, 0.1, 500); cam.position.set(60, 60, 60); cam.lookAt(0, 0, 0);
for (let i = 0; i < 30; i++) world.update(0.016, i * 0.016, cam);
// rebuild every capital through every tier (exercises the dispose path)
for (const n of nations) for (let tier = 1; tier <= 5; tier++) world.setCapital(n, tier, n === 'usa' ? { commons: tier % 4 } : {});
for (let i = 0; i < 5; i++) world.update(0.016, 1 + i * 0.016, cam);
collect(scene, 'world');
for (const s of nations) {
  const variants = s === 'usa' ? [0, 1, 2, 3] : [0];
  for (const c of variants) for (let tier = 1; tier <= 5; tier++) {
    const city = CITY[s](tier, s === 'usa' ? { commons: c } : {});
    city.update(0.016, 0.5); city.update(0.016, 3.2);
    collect(city.group, `${s}${s === 'usa' ? '/c' + c : ''} t${tier}`);
  }
}

// ---------------------------------------------------------------- per material checks
let nShader = 0, nPatched = 0, nBuiltin = 0;
const lintedPrograms = new Map(); // cache key -> label
const lim = (set) => { const a = [...set]; return a.length > 3 ? a.slice(0, 3).join(', ') + ` (+${a.length - 3})` : a.join(', '); };

function geoChecks(label, mat, o) {
  const g = o.geometry; if (!g) return;
  const out = [];
  const pos = g.attributes.position;
  if (!pos) { out.push('no position attribute'); }
  else {
    const n = pos.count;
    for (const [k, a] of Object.entries(g.attributes)) {
      if (a.isInstancedBufferAttribute || a.isInterleavedBufferAttribute) continue;
      if (a.count !== n) out.push(`attribute '${k}' count ${a.count} != position count ${n}`);
    }
    const arr = pos.array; for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) { out.push('NaN/Infinity in positions'); break; }
    if (g.index) { const ia = g.index.array; for (let i = 0; i < ia.length; i++) if (ia[i] >= n) { out.push('index out of range'); break; } }
  }
  if (o.isInstancedMesh) {
    if (o.count > o.instanceMatrix.count) out.push(`count ${o.count} > instanceMatrix capacity ${o.instanceMatrix.count}`);
    for (const [k, a] of Object.entries(g.attributes)) if (a.isInstancedBufferAttribute && a.count < o.count) out.push(`instanced attribute '${k}' has ${a.count} < count ${o.count}`);
    const im = o.instanceMatrix.array; for (let i = 0; i < Math.min(im.length, o.count * 16); i++) if (!Number.isFinite(im[i])) { out.push('NaN in instanceMatrix'); break; }
  } else {
    for (const [k, a] of Object.entries(g.attributes)) if (a.isInstancedBufferAttribute) out.push(`InstancedBufferAttribute '${k}' on a non-instanced ${o.type}`);
  }
  if (!mat.isShaderMaterial) {
    if (mat.vertexColors && !g.attributes.color) out.push('vertexColors on but geometry has no colour attribute (renders black)');
    for (const slot of ['map', 'emissiveMap', 'alphaMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'aoMap', 'lightMap', 'bumpMap']) {
      const tx = mat[slot]; if (!tx) continue;
      const ch = tx.channel ?? 0; const uvName = ch === 0 ? 'uv' : 'uv' + ch;
      if (!g.attributes[uvName]) out.push(`${slot} set but geometry has no '${uvName}'`);
      if ((slot === 'map' || slot === 'emissiveMap') && tx.colorSpace !== THREE.SRGBColorSpace) out.push(`${slot} colorSpace is '${tx.colorSpace}', colour textures should be SRGBColorSpace`);
    }
    if ((o.isMesh) && !mat.isMeshBasicMaterial && !g.attributes.normal && !mat.flatShading) out.push('lit material without normals (and not flatShading)');
  }
  for (const s of out) problems.push(`${label} [${o.name || o.type}]: ${s}`);
}

function lintProgram(label, vs, fs, uniforms, mat, objs, userV, userF) {
  const out = [];
  const v = lintStage(label + ' vertex', PRE_V, vs, userV);
  const f = lintStage(label + ' fragment', PRE_F, fs, userF);
  out.push(...v.out, ...f.out);
  // varyings
  // (declarations inside #if branches are all collected, so a name may have several types)
  const vv = new Map(); for (const d of declsOf(resolveIncludes(vs), 'varying')) (vv.get(d.name) || vv.set(d.name, new Set()).get(d.name)).add(d.type);
  const fv = new Map(); for (const d of declsOf(resolveIncludes(fs), 'varying')) (fv.get(d.name) || fv.set(d.name, new Set()).get(d.name)).add(d.type);
  for (const [n, ts] of fv) {
    if (!vv.has(n)) out.push(`${label}: varying '${n}' read in fragment but not declared in vertex`);
    else if (![...ts].some(t => vv.get(n).has(t))) out.push(`${label}: varying '${n}' is ${[...vv.get(n)]} in vertex, ${[...ts]} in fragment`);
  }
  // uniforms
  const PRE_U = new Set([...declsOf(PRE_V, 'uniform'), ...declsOf(PRE_F, 'uniform')].map(d => d.name));
  const userUniforms = [...declsOf(userV, 'uniform'), ...declsOf(userF, 'uniform')];
  for (const d of userUniforms) {
    if (PRE_U.has(d.name)) continue;
    const u = uniforms[d.name];
    if (!u) { out.push(`${label}: uniform '${d.name}' declared but not in material.uniforms`); continue; }
    if (d.arr) {
      const len = u.value?.length;
      if (d.type === 'float' && len !== d.arr) out.push(`${label}: uniform float ${d.name}[${d.arr}] gets an array of length ${len}`);
    } else if (u.value === undefined || u.value === null) out.push(`${label}: uniform '${d.name}' has no value`);
    else if (d.type === 'vec3' && !(u.value.isColor || u.value.isVector3)) out.push(`${label}: uniform vec3 '${d.name}' value is not Color/Vector3`);
    else if (d.type === 'vec2' && !u.value.isVector2) out.push(`${label}: uniform vec2 '${d.name}' value is not Vector2`);
    else if (d.type === 'vec4' && !u.value.isVector4) out.push(`${label}: uniform vec4 '${d.name}' value is not Vector4`);
    else if (d.type === 'sampler2D' && !u.value.isTexture) out.push(`${label}: uniform sampler2D '${d.name}' value is not a texture`);
    else if (d.type === 'float' && typeof u.value !== 'number') out.push(`${label}: uniform float '${d.name}' value is not a number`);
  }
  const declaredU = new Set(userUniforms.map(d => d.name));
  if (mat.isShaderMaterial) for (const k in uniforms) if (!declaredU.has(k)) out.push(`${label}: material.uniforms.${k} is never declared in the shader (harmless)`);
  // attributes vs geometry
  const attrs = declsOf(userV, 'attribute');
  const usesInst = /\binstanceMatrix\b/.test(stripComments(resolveIncludes(userV)));
  const usesUv = /\buv\b/.test(stripComments(userV)), usesNormal = /\bnormal\b/.test(stripComments(userV));
  for (const o of objs) {
    const g = o.geometry, nm = o.name || o.type;
    for (const d of attrs) {
      const a = g.attributes[d.name];
      if (!a) out.push(`${label} [${nm}]: attribute '${d.name}' declared but missing on geometry (reads a constant 0)`);
      else if (SIZE[d.type] && a.itemSize !== SIZE[d.type]) out.push(`${label} [${nm}]: attribute '${d.name}' is ${d.type} but itemSize ${a.itemSize}`);
    }
    if (mat.isShaderMaterial && usesInst && !o.isInstancedMesh) out.push(`${label} [${nm}]: shader uses instanceMatrix but mesh is not an InstancedMesh (undeclared there)`);
    if (mat.isShaderMaterial && usesUv && !g.attributes.uv) out.push(`${label} [${nm}]: shader reads uv but geometry has none`);
    if (mat.isShaderMaterial && usesNormal && !g.attributes.normal) out.push(`${label} [${nm}]: shader reads normal but geometry has none`);
  }
  if (mat.isShaderMaterial && !/gl_FragColor|pc_fragColor/.test(stripComments(fs))) out.push(`${label}: fragment never writes gl_FragColor`);
  return out;
}

const SHADERLIB_OF = { MeshStandardMaterial: 'standard', MeshPhysicalMaterial: 'physical', MeshBasicMaterial: 'basic', MeshLambertMaterial: 'lambert', MeshPhongMaterial: 'phong' };
for (const [mat, r] of recs) {
  const names = new Set([...r.objs].map(o => o.name).filter(Boolean));
  const label = `${mat.type}${mat.name ? ' ' + mat.name : ''} @ ${lim(r.where)}${names.size ? ' {' + lim(names) + '}' : ''}`;
  for (const o of r.objs) geoChecks(label, mat, o);
  if (mat.isRawShaderMaterial) { problems.push(`${label}: RawShaderMaterial not linted`); continue; }
  if (mat.isShaderMaterial) {
    nShader++;
    const key = mat.vertexShader + '\0' + mat.fragmentShader;
    const extra = lintProgram(label, mat.vertexShader, mat.fragmentShader, mat.uniforms, mat, r.objs, mat.vertexShader, mat.fragmentShader);
    if (lintedPrograms.has(key)) { problems.push(...extra.filter(s => / \[/.test(s))); continue; }
    lintedPrograms.set(key, label);
    problems.push(...extra);
    continue;
  }
  nBuiltin++;
  if (mat.onBeforeCompile && mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile && mat.onBeforeCompile.toString() !== '() => {}') {
    nPatched++;
    const lib = THREE.ShaderLib[SHADERLIB_OF[mat.type]];
    if (!lib) { problems.push(`${label}: onBeforeCompile on ${mat.type}, no ShaderLib to test against`); continue; }
    const sh = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: THREE.UniformsUtils.clone(lib.uniforms), defines: {} };
    const misses = [];
    const orig = String.prototype.replace;
    String.prototype.replace = function (a, b) {
      if (typeof a === 'string' && !this.includes(a)) misses.push(a);
      return orig.call(this, a, b);
    };
    try { mat.onBeforeCompile(sh, null); } catch (e) { problems.push(`${label}: onBeforeCompile threw ${e.message}`); }
    finally { String.prototype.replace = orig; }
    for (const s of misses) problems.push(`${label}: onBeforeCompile replace() search string not found in r170 chunks: ${JSON.stringify(s)}`);
    if (sh.vertexShader === lib.vertexShader && sh.fragmentShader === lib.fragmentShader) problems.push(`${label}: onBeforeCompile changed nothing`);
    // injected text = what is not in the stock shader
    const inj = (a, b) => { let s = a; for (const line of b.split('\n')) s = s.replace(line, ''); return s; };
    const key = 'patched:' + sh.vertexShader + '\0' + sh.fragmentShader;
    const injV = sh.vertexShader.split('\n').filter(l => !lib.vertexShader.split('\n').includes(l)).join('\n');
    const injF = sh.fragmentShader.split('\n').filter(l => !lib.fragmentShader.split('\n').includes(l)).join('\n');
    void inj;
    const extra = lintProgram(label + ' (patched)', sh.vertexShader, sh.fragmentShader, sh.uniforms, mat, r.objs, injV, injF);
    if (lintedPrograms.has(key)) { problems.push(...extra.filter(s => / \[/.test(s))); continue; }
    lintedPrograms.set(key, label);
    problems.push(...extra);
  }
}

// ---------------------------------------------------------------- self-test: the checks must fire on known-bad code
{
  const bad = `uniform float uT; varying vec2 vUv;
void main(){ float a = uT * 2; vec3 c = vec4(1.0); float b = later(a) + missingVar; float e = smoothstep(0.5, 0.1, a); gl_FragColor = vec4(c, b); }
float later(float x){ return x; }`;
  const r = lintStage('selftest', PRE_F, bad, bad).out.join('\n');
  const want = ["undeclared identifier 'missingVar'", "'later' used before", "int literal '2'", 'vec3 initialised from vec4', 'smoothstep(0.5, 0.1'];
  const miss = want.filter(w => !r.includes(w));
  if (miss.length) problems.push('lint self-test failed to detect: ' + miss.join('; '));
  else console.log('self-test: detector fires on undeclared ids, use-before-declare, int literals, vecN mismatch, reversed smoothstep');
}

// ---------------------------------------------------------------- report
const uniq = [...new Set(problems)];
const harmless = uniq.filter(s => /\(harmless\)/.test(s));
const real = uniq.filter(s => !/\(harmless\)/.test(s));
console.log(`shader-lint: ${recs.size} materials (${nShader} ShaderMaterial, ${nPatched} onBeforeCompile-patched, ${nBuiltin} built-in), ${lintedPrograms.size} distinct programs checked`);
for (const s of real) console.log('  PROBLEM ' + s);
for (const s of harmless) console.log('  note    ' + s);
console.log(real.length ? `${real.length} problem(s)` : 'OK: no problems found');
world.dispose();
process.exitCode = real.length ? 1 : 0;
