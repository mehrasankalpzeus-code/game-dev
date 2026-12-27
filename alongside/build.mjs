import {build} from 'esbuild'
const entries = ['wall', 'loft', 'focus', 'home'].map(n => `src/${n}.js`)
await build({entryPoints: entries, bundle: true, format: 'esm', outdir: 'js', minify: true, sourcemap: false, target: ['chrome110', 'safari16', 'firefox115'], logLevel: 'info', splitting: true, chunkNames: 'chunk-[hash]'})
