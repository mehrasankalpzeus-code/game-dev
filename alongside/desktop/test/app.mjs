// Drives the real desktop app (Electron) against the local site: window, bridge, float, screen picker.
import {_electron as electron} from 'playwright-core'
const BASE = process.env.BASE || 'http://localhost:8080/'
const results = []
const ok = (n, p, d = '') => (results.push(p), console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${d ? '  ' + d : ''}`))
const root = new URL('..', import.meta.url).pathname
const app = await electron.launch({executablePath: root + 'node_modules/electron/dist/electron', args: ['.', '--no-sandbox'], cwd: root, env: {...process.env, ALONGSIDE_URL: BASE, ALONGSIDE_PROFILE: '/tmp/alongside-test-' + Date.now()}})
try {
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  ok('App window opens the Alongside site', (await win.title()).includes('Alongside'), await win.title())
  const bridge = await win.evaluate(() => typeof window.alongsideDesktop?.float)
  ok('Desktop bridge is there', bridge === 'function')
  await win.goto(BASE + 'wall.html?demo=1&relay=' + encodeURIComponent('ws://localhost:8883') + '&name=Sam')
  await win.click('.gate button.primary')
  await win.waitForFunction(() => window.__alongside?.hub?.selfId, null, {timeout: 20000})
  ok('Joins a room inside the app', true)
  const before = await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].getBounds())
  await win.click('#d-float')
  await win.waitForTimeout(800)
  const st = await app.evaluate(({BrowserWindow}) => {
    const w = BrowserWindow.getAllWindows()[0]
    return {b: w.getBounds(), top: w.isAlwaysOnTop()}
  })
  ok('Float shrinks the window and keeps it on top', st.top && st.b.width < before.width, JSON.stringify(st))
  console.log('float check', await win.evaluate(() => [document.documentElement.className, getComputedStyle(document.querySelector('#d-float span')).display, [...document.styleSheets].some(s => { try { return [...s.cssRules].some(r => r.cssText.includes('.floating')) } catch { return false } })]))
  await win.screenshot({path: 'test/float.png'})
  await win.click('#d-float')
  await win.waitForTimeout(800)
  const back = await app.evaluate(({BrowserWindow}) => {
    const w = BrowserWindow.getAllWindows()[0]
    return {b: w.getBounds(), top: w.isAlwaysOnTop()}
  })
  ok('Unfloat puts it back', !back.top && back.b.width === before.width, JSON.stringify(back.b))
  // Screen share: our picker opens, pick the first screen.
  const pickerP = app.waitForEvent('window', {timeout: 20000})
  const shareP = win.evaluate(() =>
    navigator.mediaDevices.getDisplayMedia({video: true}).then(
      s => ({ok: true, label: s.getVideoTracks()[0].label, w: s.getVideoTracks()[0].getSettings().width}),
      e => ({ok: false, err: e.name + ' ' + e.message})
    )
  )
  const picker = await pickerP
  await picker.waitForSelector('.s', {timeout: 15000})
  const n = await picker.$$eval('.s', els => els.length)
  ok('Screen picker opens with previews', n > 0, `${n} screen(s)`)
  await picker.screenshot({path: 'test/picker.png'})
  await picker.click('.s')
  await picker.click('#go')
  const share = await shareP
  ok('Picking a screen gives a real screen stream', share.ok, JSON.stringify(share))
  const tray = await app.evaluate(() => process.platform)
  ok('Runs on', true, tray)
} catch (e) {
  ok('Desktop test crashed', false, e.message)
} finally {
  await app.close().catch(() => {})
}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`)
