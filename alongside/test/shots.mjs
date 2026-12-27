// Screenshots of each space full of pretend friends, on a laptop and a phone size screen.
import {chromium} from 'playwright-core'
const exe = process.env.CHROME || '/tmp/chromium'
const BASE = process.env.BASE || 'http://localhost:8080'
const RELAY = process.env.RELAY || 'ws://localhost:8883'
const b = await chromium.launch({executablePath: exe, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-accept-this-tab-capture', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']})
for (const [tag, vp] of [['laptop', {width: 1440, height: 900}], ['phone', {width: 412, height: 860}]]) {
  const ctx = await b.newContext({viewport: vp, deviceScaleFactor: tag === 'phone' ? 2 : 1, isMobile: tag === 'phone', hasTouch: tag === 'phone'})
  const p = await ctx.newPage()
  p.on('pageerror', e => console.log(tag, 'ERR', e.message))
  await p.goto(`${BASE}/index.html?relay=${encodeURIComponent(RELAY)}`)
  await p.waitForTimeout(800)
  await p.screenshot({path: `test/out/home-${tag}.png`, fullPage: tag === 'laptop'})
  for (const s of ['wall', 'loft', 'focus']) {
    await p.goto(`${BASE}/${s}.html?r=shots-${s}&relay=${encodeURIComponent(RELAY)}&demo=1&name=Sankalp`)
    await p.waitForTimeout(300)
    if (s === 'wall' && tag === 'laptop') await p.screenshot({path: `test/out/gate-${tag}.png`})
    await p.click('.gate button.primary')
    await p.waitForTimeout(500)
    if (tag === 'laptop') {
      await p.click('#d-screen')
      await p.click('text=Share a pretend screen')
    }
    await p.evaluate(() => window.__alongside.hub.setProfile({status: 'Alongside build', mood: 'focus', intent: 'finish the 3 test builds'}))
    if (s === 'focus') await p.click('text=Start the round for everyone')
    await p.waitForTimeout(s === 'loft' ? 3500 : 2500)
    if (s === 'focus') await p.keyboard.press('Escape')
    await p.screenshot({path: `test/out/${s}-${tag}.png`})
    if (s === 'wall' && tag === 'laptop') {
      await p.dblclick('.tile:not(.me) >> nth=1')
      await p.waitForTimeout(1500)
      await p.screenshot({path: `test/out/wall-leanin-${tag}.png`})
    }
    if (s === 'loft' && tag === 'laptop') {
      await p.evaluate(() => document.querySelector('.lookbtn.on')?.click())
      await p.waitForTimeout(200)
      // walk to a desk and look
      await p.keyboard.down('a')
      await p.waitForTimeout(900)
      await p.keyboard.up('a')
      await p.waitForTimeout(600)
      await p.evaluate(() => document.querySelector('.lookbtn.on')?.click())
      await p.waitForTimeout(2500)
      await p.screenshot({path: `test/out/loft-look-${tag}.png`})
    }
  }
  await ctx.close()
}
await b.close()
console.log('shots done')
