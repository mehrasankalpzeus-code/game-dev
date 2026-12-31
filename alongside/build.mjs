import {rmSync} from 'node:fs'
import {build} from 'esbuild'
const entries = ['wall', 'loft', 'focus', 'home'].map(n => `src/${n}.js`)
// Start clean so old chunks don't pile up.
rmSync('js', {recursive: true, force: true})
await build({entryPoints: entries, bundle: true, format: 'esm', outdir: 'js', minify: true, sourcemap: false, target: ['chrome110', 'safari16', 'firefox115'], logLevel: 'info', splitting: true, chunkNames: 'chunk-[hash]'})
