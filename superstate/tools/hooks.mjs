// Node resolve hook: maps the browser importmap ('three', 'three/addons/...') to the vendored copy.
import { pathToFileURL } from 'node:url';
import { resolve as r } from 'node:path';
const V = r(new URL('.', import.meta.url).pathname, '../vendor/three');
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: pathToFileURL(V + '/three.module.js').href, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: pathToFileURL(V + '/addons/' + spec.slice(13)).href, shortCircuit: true };
  return next(spec, ctx);
}
