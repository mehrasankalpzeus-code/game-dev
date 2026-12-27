// Renders the PNG app icons from icons/icon.svg with headless Chromium.
import {chromium} from 'playwright-core'
import {readFileSync} from 'fs'
const exe = process.env.CHROME || '/tmp/chromium'
const b = await chromium.launch({executablePath: exe, args: ['--no-sandbox']})
const svg = readFileSync('icons/icon.svg', 'utf8')
for (const s of [192, 512]) {
  const p = await b.newPage({viewport: {width: s, height: s}})
  await p.setContent(`<style>html,body{margin:0}svg{width:${s}px;height:${s}px;display:block}</style>${svg}`)
  await p.screenshot({path: `icons/icon-${s}.png`})
}
await b.close()
console.log('icons done')
