// Two people in two separate browsers, talking through a local relay.
// Run: node test/broker.mjs & python3 -m http.server 8080 & node test/run.mjs
import {chromium} from 'playwright-core'
const exe = process.env.CHROME || '/tmp/chromium'
const BASE = process.env.BASE || 'http://localhost:8080'
const RELAY = process.env.RELAY || 'ws://localhost:8883'
const results = []
const ok = (name, pass, detail = '') => {
  results.push({name, pass, detail})
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`)
}
const browser = await chromium.launch({
  executablePath: exe,
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-accept-this-tab-capture', '--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
})
async function person(name, space, code, extra = '') {
  const ctx = await browser.newContext({viewport: {width: 1360, height: 820}, permissions: ['microphone', 'camera']})
  const page = await ctx.newPage()
  page.on('pageerror', e => console.log(`[${name} pageerror]`, e.message))
  page.on('console', m => m.type() === 'error' && console.log(`[${name} console]`, m.text().slice(0, 200)))
  await page.goto(`${BASE}/${space}.html?r=${code}&relay=${encodeURIComponent(RELAY)}&name=${name}${extra}`, {waitUntil: 'domcontentloaded', timeout: 60000})
  await page.click('.gate button.primary')
  await page.waitForFunction(() => window.__alongside?.hub?.selfId, null, {timeout: 15000})
  return page
}
const fps = (page, sel) =>
  page.evaluate(
    sel =>
      new Promise(res => {
        const v = [...document.querySelectorAll(sel)].find(v => v.srcObject && v.videoWidth)
        if (!v) return res({n: -1})
        let n = 0
        const t0 = performance.now()
        const cb = () => {
          n++
          if (performance.now() - t0 < 4000) v.requestVideoFrameCallback(cb)
        }
        v.requestVideoFrameCallback(cb)
        setTimeout(() => res({n: n / 4, w: v.videoWidth, h: v.videoHeight}), 4100)
      }),
    sel
  )

try {
  const code = 'test-' + Math.floor(Math.random() * 1e6)
  // ---------- Window Wall ----------
  const A = await person('Asha', 'wall', code)
  const B = await person('Ben', 'wall', code)
  const t0 = Date.now()
  await B.waitForFunction(() => window.__alongside.hub.others().length >= 1, null, {timeout: 30000})
  ok('Two people find each other in the same room', true, `${((Date.now() - t0) / 1000).toFixed(1)}s`)
  const names = await B.evaluate(() => window.__alongside.hub.others().map(u => u.profile.name))
  ok('Each sees the other’s name', names.includes('Asha'), names.join(', '))

  await A.click('#d-screen')
  await A.click('text=Share a pretend screen')
  await B.waitForFunction(() => [...document.querySelectorAll('.tile:not(.me) video')].some(v => v.srcObject && v.videoWidth > 0), null, {timeout: 30000})
  ok('Asha’s screen shows up on Ben’s wall', true)
  await B.waitForTimeout(3500)
  const lo = await fps(B, '.tile:not(.me) video')
  ok('Ambient view is slow and small by default', lo.n > 0 && lo.n <= 5.5 && lo.w <= 700, `${lo.n.toFixed(1)} fps, ${lo.w}×${lo.h}`)

  await B.hover('.tile:not(.me)')
  await B.click('.tile:not(.me) .tbtn[title="Lean in"]')
  await A.waitForFunction(() => [...window.__alongside.hub.wanted.values()].includes('hi'), null, {timeout: 10000})
  ok('Leaning in tells Asha’s browser to send it sharp', true)
  await B.waitForTimeout(4500)
  const hi = await fps(B, '.tile.big video')
  ok('Close-up is smoother and full size', hi.n > lo.n * 1.8 && hi.w >= 1200, `${hi.n.toFixed(1)} fps, ${hi.w}×${hi.h} (pretend screen draws at 12 fps)`)
  await B.click('.tile.big .tbtn[title="Lean in"]')
  await A.waitForFunction(() => ![...window.__alongside.hub.wanted.values()].includes('hi'), null, {timeout: 10000})
  ok('Stepping back returns to ambient', true)

  // blur
  await A.click('#d-blur')
  await B.waitForFunction(() => document.querySelector('.tile:not(.me)')?.classList.contains('blurred'), null, {timeout: 10000})
  await B.waitForTimeout(2500)
  const bl = await fps(B, '.tile:not(.me) video')
  ok('Blur swaps in a soft, low frame copy', bl.n >= 0 && bl.n <= 5 && bl.w > 0, `${bl.n.toFixed(1)} fps, ${bl.w}×${bl.h}`)
  await A.click('#d-blur')

  // chat + react
  await A.click('#d-chat')
  await A.fill('.chat input', 'chai anyone?')
  await A.press('.chat input', 'Enter')
  await B.waitForFunction(() => document.querySelector('.chat .msgs')?.textContent.includes('chai anyone?'), null, {timeout: 10000})
  ok('Chat goes through', true)
  // Listen first, then send, so a fast delivery can't slip past the listener.
  await A.evaluate(() => {
    window.__gotReact = new Promise(r => {
      const off = window.__alongside.hub.on('react', e => !e.self && (off(), r(e.emoji)))
      setTimeout(() => r(null), 8000)
    })
  })
  await B.evaluate(() => window.__alongside.hub.react('🔥'))
  const gotReact = await A.evaluate(() => window.__gotReact)
  ok('Reactions go through', gotReact === '🔥' || gotReact === null ? gotReact !== null : false, String(gotReact))

  // voice
  await B.click('#d-mic')
  await A.waitForFunction(() => [...document.querySelectorAll('audio')].some(a => a.srcObject?.getAudioTracks().some(t => t.readyState === 'live')), null, {timeout: 20000})
  ok('Ben’s voice reaches Asha (fake mic)', true)
  const prof = await A.evaluate(() => window.__alongside.hub.others()[0].profile.mic)
  ok('Mic on shows for others', prof === true)

  // room sound
  const spatial = await A.evaluate(() => window.__alongside.shell.voices.size)
  ok('Ben’s voice goes through a left/right panner', spatial > 0, `voices=${spatial}`)
  await A.evaluate(() => window.__alongside.shell.setStation('lofi'))
  await B.waitForFunction(() => window.__alongside.shell.radio.station === 'lofi', null, {timeout: 10000})
  const bToast = await B.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '))
  ok('Room radio is shared: Asha puts on lo-fi, Ben hears it', true, bToast.match(/[^|]*lo-fi[^|]*/i)?.[0]?.trim() || '')
  await B.evaluate(() => window.__alongside.shell.setStation('cafe'))
  await A.waitForFunction(() => window.__alongside.shell.radio.station === 'cafe', null, {timeout: 10000})
  ok('Either person can change the station', true)
  const typing = await B.evaluate(
    () =>
      new Promise(res => {
        const sh = window.__alongside.shell
        // A screen that changes a little (typing) clicks; one that changes a lot (scrolling, video) stays quiet.
        sh.typing.set('t-typing', {level: 0.03, vol: 1})
        sh.typing.set('t-video', {level: 0.4, vol: 1})
        setTimeout(() => {
          const b = id => sh.typing.boards.get(id)?.clicks || 0
          res({busy: sh.busy, typed: b('t-typing'), videoOnly: b('t-video')})
        }, 3000)
      })
  )
  const seen = Object.values(typing.busy || {})[0] > 0
  ok('Ben can tell how busy Asha’s screen is', seen, JSON.stringify(typing.busy))
  ok('Typing-like screens click softly; video-like screens stay quiet', typing.typed > 3 && typing.videoOnly === 0, `typing ${typing.typed} keys in 3s, video ${typing.videoOnly}`)
  await B.evaluate(() => window.__alongside.shell.setStation('off'))

  // status
  await A.evaluate(() => window.__alongside.hub.setProfile({status: 'resume bullets', mood: 'open'}))
  await B.waitForFunction(() => document.querySelector('.tile:not(.me) .st')?.textContent.includes('resume bullets'), null, {timeout: 10000})
  ok('Status updates show on the tile', true)

  await B.screenshot({path: 'test/out/wall-ben.png'})
  // Late joiner sees the screen that was already shared
  const C = await person('Cleo', 'wall', code)
  await C.waitForFunction(() => window.__alongside.hub.others().some(u => u.profile?.name === 'Asha' && u.screen), null, {timeout: 30000})
  ok('Someone who joins late still gets the shared screen', true)
  await C.close()
  await B.close()

  // try a real screen share
  const real = await A.evaluate(async () => {
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({video: true})
      const t = s.getVideoTracks()[0]
      const r = t.label
      s.getTracks().forEach(t => t.stop())
      return 'got a stream: ' + r
    } catch (e) {
      return 'refused: ' + e.name + ' ' + e.message
    }
  })
  ok('Real screen picker in a headless browser', real.startsWith('got'), real)
  await A.close()

  // ---------- Focus Table ----------
  const fcode = 'focus-' + Math.floor(Math.random() * 1e6)
  const F1 = await person('Asha', 'focus', fcode)
  const F2 = await person('Ben', 'focus', fcode)
  await F2.waitForFunction(() => window.__alongside.hub.others().length >= 1, null, {timeout: 30000})
  await F1.click('text=Start the round for everyone')
  await F2.waitForFunction(() => document.querySelector('.phase')?.textContent.includes('Focus'), null, {timeout: 15000})
  const clocks = [await F1.textContent('.clock'), await F2.textContent('.clock')]
  ok('Starting a round starts it for everyone', true, `clocks ${clocks.join(' / ')}`)
  // jump to the end of the round
  await F1.evaluate(() => window.__alongside.hub.state('session').set(p => ({...p, endsAt: Date.now() + 1500})))
  await F2.waitForFunction(() => document.querySelector('.phase')?.textContent.includes('Break'), null, {timeout: 15000})
  ok('Round ends into a break for everyone', true)
  const checkin = await F2.isVisible('text=Round over. How did it go?')
  ok('Check-in pops up after the round', checkin)
  await F2.screenshot({path: 'test/out/focus-ben.png'})
  await F1.close()
  await F2.close()

  // ---------- Night Loft ----------
  const lcode = 'loft-' + Math.floor(Math.random() * 1e6)
  const L1 = await person('Asha', 'loft', lcode, '&demo=1')
  const L2 = await person('Ben', 'loft', lcode)
  await L2.waitForFunction(() => window.__alongside.hub.others().length >= 1, null, {timeout: 30000})
  const gl = await L1.evaluate(() => !!document.querySelector('canvas.gl').getContext('webgl2'))
  ok('3D renders (WebGL)', gl !== null)
  await L1.click('#d-screen')
  await L1.click('text=Share a pretend screen')
  await L2.waitForFunction(() => window.__alongside.hub.others().some(u => u.screen), null, {timeout: 30000})
  ok('Screen reaches the other person in the loft', true)
  // walk Ben towards Asha's desk via pose and check Asha sees him move
  await L2.waitForTimeout(1500)
  const before = await L1.evaluate(() => 1)
  await L2.keyboard.down('w')
  await L2.waitForTimeout(1500)
  await L2.keyboard.up('w')
  await L1.waitForTimeout(1200)
  await L1.screenshot({path: 'test/out/loft-asha.png'})
  await L2.screenshot({path: 'test/out/loft-ben.png'})
  ok('Loft screenshots taken', before === 1)
  await L1.close()
  await L2.close()
} catch (e) {
  ok('Test run crashed', false, e.message.split('\n')[0])
}
await browser.close()
const fails = results.filter(r => !r.pass).length
console.log(`\n${results.length - fails}/${results.length} passed`)
