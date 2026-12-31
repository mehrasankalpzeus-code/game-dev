// Home: pick a space, start a room, or join a friend's code.
import {randomCode, params} from './core/util.js'

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {})

const $ = s => document.querySelector(s)
let code = params().code || randomCode()
const codeEl = $('#code')
const relay = params().relay
const extra = relay ? `&relay=${encodeURIComponent(relay)}` : ''
function paint() {
  codeEl.value = code
  document.querySelectorAll('[data-space]').forEach(a => {
    a.href = `${a.dataset.space}.html?r=${encodeURIComponent(code)}${extra}`
  })
  document.querySelectorAll('[data-demo]').forEach(a => {
    a.href = `${a.dataset.demo}.html?r=${encodeURIComponent(randomCode())}&demo=1${extra}`
  })
}
codeEl.addEventListener('input', () => {
  code = codeEl.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32) || randomCode()
  paint()
})
$('#shuffle').onclick = () => {
  code = randomCode()
  paint()
}
paint()

let deferred = null
addEventListener('beforeinstallprompt', e => {
  e.preventDefault()
  deferred = e
  $('#install').hidden = false
})
$('#install').onclick = async () => {
  if (!deferred) return
  deferred.prompt()
  await deferred.userChoice
  deferred = null
  $('#install').hidden = true
}
if (matchMedia('(display-mode: standalone)').matches) $('#install').hidden = true

// On a Windows computer (and not already in the app), offer the free desktop app.
// The button only shows once a GitHub release with the installer exists.
if (/Windows/.test(navigator.userAgent) && !window.alongsideDesktop && !matchMedia('(display-mode: standalone)').matches) {
  fetch('https://api.github.com/repos/mehrasankalpzeus-code/game-dev/releases/latest')
    .then(r => (r.ok ? r.json() : null))
    .then(rel => {
      if (rel?.assets?.some(a => a.name === 'Alongside-Setup.exe')) $('#winapp').hidden = false
    })
    .catch(() => {})
}
