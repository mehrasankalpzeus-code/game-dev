// Builds the single-file game: node build.mjs -> index.html
import { readFileSync, writeFileSync, existsSync } from 'fs';
const css = ['tokens.css', 'ui.css', 'tables.css', 'race.css'].filter((f) => existsSync('src/' + f)).map((f) => `/* ${f} */\n` + readFileSync('src/' + f, 'utf8')).join('\n');
const js = ['engine.js', 'audio.js', 'race.js', 'tables.js', 'ui.js'].filter((f) => existsSync('src/' + f)).map((f) => `// ---- ${f} ----\n` + readFileSync('src/' + f, 'utf8')).join('\n');
let html = readFileSync('src/shell.html', 'utf8');
html = html.replace('/*@@STYLES@@*/', () => css).replace('/*@@SCRIPTS@@*/', () => js);
writeFileSync('index.html', html);
console.log(`index.html written: ${(html.length / 1024).toFixed(1)} KB`);
