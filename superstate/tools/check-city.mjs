// Builds every tier of one city style in Node and reports meshes, triangles and size.
// Usage (from superstate/): node --import ./tools/register.mjs tools/check-city.mjs japan
import * as THREE from 'three';
const style = process.argv[2];
const mod = await import(`../js/cities/${style}.js`);
const variants = style === 'usa' ? [{}, { commons: 1 }, { commons: 3 }] : [{}];
for (const opts of variants) for (let tier = 1; tier <= 5; tier++) {
  const t0 = Date.now();
  const city = mod.buildCity(tier, opts);
  let meshes = 0, tris = 0;
  city.group.updateMatrixWorld(true);
  city.group.traverse(o => {
    if (o.isMesh || o.isPoints || o.isLine) {
      meshes++;
      const g = o.geometry; const n = g.index ? g.index.count : g.attributes.position.count;
      tris += (n / 3) * (o.isInstancedMesh ? o.count : 1);
    }
  });
  const box = new THREE.Box3().setFromObject(city.group);
  const rad = Math.max(...[box.min.x, box.max.x, box.min.z, box.max.z].map(Math.abs));
  for (let i = 0; i < 10; i++) city.update(0.016, i * 0.016);
  console.log(`${style} ${JSON.stringify(opts)} tier ${tier}: draw objects ${meshes}, tris ${Math.round(tris)}, max |x|,|z| ${rad.toFixed(2)}, height ${box.max.y.toFixed(2)}, minY ${box.min.y.toFixed(2)}, ${Date.now() - t0}ms`);
}
