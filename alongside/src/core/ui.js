// Shared shell for every space: join card, top bar, dock, status, chat,
// reactions, voice playback and "Float the room" (a window over your other apps).
import {Hub, params, randomCode, loadMe, saveMe, COLORS} from './room.js'
import {demoScreen, addDemoCrew} from './demo.js'
import {Typing, Radio, STATIONS, spatialVoice, busyness} from './ambience.js'

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {})

export const MOODS = {
  focus: {label: 'Deep focus', icon: '🎧'},
  open: {label: 'Open to chat', icon: '👋'},
  chill: {label: 'Chilling', icon: '☕'},
  away: {label: 'Away', icon: '🌙'}
}
const EMOJI = ['🔥', '😂', '👀', '🫡', '💜', '🎉', '🙌', '😭', '☕', '🍕', '👏', '💀']
const BROKERS_NOTE = 'Signal goes through public relays; screens and voice go straight between you.'

export const $ = (sel, el = document) => el.querySelector(sel)
export const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v)
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (v !== false && v != null) el.setAttribute(k, v)
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)))
  return el
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c])

export function toast(text) {
  let box = $('.toasts')
  if (!box) document.body.append((box = h('div', {class: 'toasts'})))
  const t = h('div', {class: 'toast'}, text)
  box.append(t)
  setTimeout(() => t.remove(), 4100)
}

export function floatEmoji(emoji, x, y) {
  const el = h('div', {class: 'floatmoji', style: {left: `${x}px`, top: `${y}px`}}, emoji)
  document.body.append(el)
  setTimeout(() => el.remove(), 2300)
}

export function timeAgo(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

function gate({spaceTitle, blurb}) {
  return new Promise(resolve => {
    const me = loadMe()
    let color = me.color || COLORS[Math.floor(Math.random() * COLORS.length)]
    const nameIn = h('input', {class: 'field', placeholder: 'Your name', maxlength: 24, value: params().name || me.name || ''})
    const sw = h(
      'div',
      {class: 'swatches'},
      COLORS.map(c =>
        h('button', {
          type: 'button',
          class: c === color ? 'sel' : '',
          style: {background: c},
          'aria-label': `colour ${c}`,
          onclick: e => {
            color = c
            sw.querySelectorAll('button').forEach(b => b.classList.remove('sel'))
            e.currentTarget.classList.add('sel')
          }
        })
      )
    )
    const demo = h('input', {type: 'checkbox', checked: params().demo ? '' : false})
    const form = h(
      'form',
      {
        class: 'card',
        onsubmit: e => {
          e.preventDefault()
          const name = nameIn.value.trim().slice(0, 24) || 'Friend'
          saveMe({...me, name, color})
          el.remove()
          resolve({name, color, demo: demo.checked})
        }
      },
      h('h2', {}, spaceTitle),
      h('p', {}, blurb),
      h('label', {}, 'Name'),
      nameIn,
      h('div', {style: {marginTop: '14px'}}, h('label', {}, 'Your colour')),
      sw,
      h('label', {class: 'check'}, demo, 'Fill the room with pretend friends (to try it alone)'),
      h('button', {class: 'btn primary', style: {width: '100%', padding: '14px'}}, 'Walk in')
    )
    const el = h('div', {class: 'gate grain'}, form)
    document.body.append(el)
    setTimeout(() => nameIn.focus(), 50)
  })
}

export async function bootSpace({space, title, blurb, dockExtras = [], onReady}) {
  let {code, relay} = params()
  if (!code) {
    code = randomCode()
    const u = new URL(location.href)
    u.searchParams.set('r', code)
    history.replaceState(null, '', u)
  }
  const choice = await gate({spaceTitle: title, blurb})
  const hub = new Hub({
    space,
    code,
    relayUrls: relay ? relay.split(',') : null,
    profile: {name: choice.name, color: choice.color, mood: 'focus', status: '', since: Date.now()}
  })
  await hub.start()
  const shell = new Shell(hub, {title, code, dockExtras})
  if (choice.demo) shell.toggleDemo(true)
  window.__alongside = {hub, shell} // handy for testing in the console
  onReady?.(hub, shell)
  return {hub, shell}
}

export class Shell {
  constructor(hub, {title, code, dockExtras}) {
    this.hub = hub
    this.code = code
    this.audio = new Map()
    this.unread = 0
    this.demo = null
    this.demoScreenJob = null
    this.voices = new Map()
    this.places = new Map()
    this.typing = new Typing()
    this.radio = new Radio()
    this.#topbar(title)
    this.#dock(dockExtras)
    this.#chat()
    this.#roomSound()
    hub.on('mic', u => this.#playMic(u))
    hub.on('leave', u => {
      this.audio.get(u.id)?.remove()
      this.audio.delete(u.id)
      this.voices.get(u.id)?.stop()
      this.voices.delete(u.id)
      this.typing.drop(u.id)
      this.places.delete(u.id)
      if (!u.demo) toast(`${u.profile?.name || 'Someone'} stepped out`)
      this.refresh()
    })
    hub.on('join', () => this.refresh())
    hub.on('profile', () => this.refresh())
    hub.on('watched', ({by, on}) => {
      if (on && by?.profile) toast(`👀 ${by.profile.name} is leaning in on your screen`)
    })
    hub.on('error', err => {
      if (err.code === 'room-full') toast('This room is full (8 people max).')
      else if (err.code === 'relay-failed') this.setLink('warn', 'Relay trouble, retrying…')
      else if (err.code === 'peer-connect-failed') toast('Couldn’t reach one friend directly (their network may block it).')
    })
    this.refresh()
  }

  setLink(kind, text) {
    const p = $('#linkpill')
    p.className = `pill ${kind}`
    p.innerHTML = text
  }

  refresh() {
    const n = this.hub.others().length
    this.setLink('live', n ? `<b>${n + 1}</b> here` : 'Just you, for now')
    const shareBtn = $('#d-screen')
    const p = this.hub.me?.profile || this.hub.profileState.get()
    shareBtn?.classList.toggle('on', !!p.screen)
    if (shareBtn) shareBtn.querySelector('span').textContent = p.screen ? 'Sharing' : 'Screen'
    $('#d-blur')?.classList.toggle('hot', !!p.blur)
    const micBtn = $('#d-mic')
    micBtn?.classList.toggle('on', !!p.mic)
    if (micBtn) micBtn.querySelector('.ic').textContent = p.mic ? '🎙️' : '🔇'
    const mood = MOODS[p.mood] || MOODS.focus
    const sb = $('#d-status')
    if (sb) sb.querySelector('.ic').textContent = mood.icon
    this.onRefresh?.()
  }

  #topbar(title) {
    const invite = () => {
      const u = new URL(location.href)
      u.search = `?r=${this.code}`
      return u.toString()
    }
    const bar = h(
      'div',
      {class: 'topbar'},
      h('a', {class: 'brand', href: './'}, h('i', {class: 'dot'}), h('b', {}, 'Alongside'), h('span', {}, title)),
      h('div', {class: 'pill live', id: 'linkpill'}, 'Connecting…'),
      h('div', {class: 'spacer'}),
      h('div', {class: 'pill hide-sm', title: BROKERS_NOTE}, 'Room ', h('b', {}, this.code)),
      h(
        'button',
        {
          class: 'btn primary',
          onclick: async () => {
            const link = invite()
            try {
              if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({title: 'Come hang in Alongside', url: link})
              else {
                await navigator.clipboard.writeText(link)
                toast('Invite link copied. Send it to your friends.')
              }
            } catch {
              prompt('Copy this invite link', link)
            }
          }
        },
        '✦ Invite'
      )
    )
    document.body.append(bar)
  }

  #dock(extras) {
    const btn = (id, icon, label, onclick, cls = '') => h('button', {id, class: cls, onclick, title: label}, h('i', {class: 'ic'}, icon), h('span', {}, label))
    const dock = h(
      'div',
      {class: 'dock'},
      btn('d-screen', '🖥️', 'Screen', () => this.screenMenu()),
      btn('d-blur', '🌫️', 'Blur', () => this.toggleBlur()),
      btn('d-mic', '🔇', 'Voice', () => this.toggleMic()),
      h('i', {class: 'sep'}),
      btn('d-status', '🎧', 'Status', () => this.statusPop()),
      btn('d-react', '✨', 'React', () => this.reactPop()),
      btn('d-chat', '💬', 'Chat', () => this.toggleChat()),
      ...extras.map(x => btn(x.id, x.icon, x.label, x.onclick, x.cls || '')),
      btn('d-sound', '🔈', 'Sound', () => this.soundPop()),
      h('i', {class: 'sep'}),
      btn('d-float', '🪟', 'Float', () => this.floatRoom(), window.alongsideDesktop ? '' : 'hide-sm'),
      btn('d-demo', '🎭', 'Pretend', () => this.toggleDemo())
    )
    document.body.append(dock)
    document.addEventListener('keydown', e => {
      if (e.target.matches('input, textarea')) return
      if (e.key === 'm') this.toggleMic()
      if (e.key === 'Escape') this.closePop()
    })
  }

  closePop() {
    document.querySelectorAll('.pop').forEach(p => p.remove())
  }
  pop(...kids) {
    const was = $('.pop')
    this.closePop()
    if (was && was.dataset.kind === kids[0]) return null
    const el = h('div', {class: 'pop', 'data-kind': kids[0]}, ...kids.slice(1))
    document.body.append(el)
    setTimeout(() => {
      const off = e => {
        if (!el.contains(e.target) && !e.target.closest('.dock')) {
          el.remove()
          document.removeEventListener('pointerdown', off)
        }
      }
      document.addEventListener('pointerdown', off)
    })
    return el
  }

  screenMenu() {
    const p = this.hub.profileState.get()
    if (p.screen) {
      this.hub.stopScreen()
      this.demoScreenJob?.stop()
      this.demoScreenJob = null
      this.refresh()
      return
    }
    const can = !!navigator.mediaDevices?.getDisplayMedia
    this.pop(
      'screen',
      h('h4', {}, 'Put your screen on the wall'),
      h(
        'div',
        {class: 'menu'},
        can &&
          h(
            'button',
            {onclick: () => this.share()},
            h('span', {style: {fontSize: '26px'}}, '🖥️'),
            h('div', {}, 'Share my screen or a window', h('small', {}, 'Friends see it small and slow, until they lean in.'))
          ),
        h(
          'button',
          {onclick: () => this.share(true)},
          h('span', {style: {fontSize: '26px'}}, '🎬'),
          h('div', {}, 'Share a pretend screen', h('small', {}, can ? 'A fake code editor, for testing.' : 'Phones can’t share screens, so here’s a fake one.'))
        )
      )
    )
  }

  async share(demo) {
    this.closePop()
    try {
      if (demo) {
        const kinds = ['code', 'sheet', 'design', 'feed']
        this.demoScreenJob = demoScreen(kinds[Math.floor(Math.random() * kinds.length)])
        await this.hub.shareScreen({demoStream: this.demoScreenJob.stream})
      } else await this.hub.shareScreen()
      toast('You’re sharing. Friends see a small, slow view until they lean in.')
    } catch (e) {
      if (e?.name !== 'NotAllowedError') toast('Screen share didn’t start: ' + (e?.message || e))
    }
    this.refresh()
  }

  async toggleBlur() {
    const on = !this.hub.profileState.get().blur
    await this.hub.setBlur(on)
    toast(on ? 'Blurred: friends see that you’re working, not what.' : 'Unblurred.')
    this.refresh()
  }

  async toggleMic() {
    try {
      await this.hub.setMic(!this.hub.profileState.get().mic)
    } catch (e) {
      toast('Mic not available: ' + (e?.message || e))
    }
    this.refresh()
  }

  statusPop() {
    const p = this.hub.profileState.get()
    const input = h('input', {class: 'field', placeholder: 'What are you up to? (e.g. resume bullets)', maxlength: 60, value: p.status || ''})
    const el = this.pop(
      'status',
      h('h4', {}, 'How are you showing up?'),
      h(
        'div',
        {class: 'row'},
        Object.entries(MOODS).map(([k, m]) =>
          h(
            'button',
            {
              class: `chip ${p.mood === k ? 'sel' : ''}`,
              onclick: async () => {
                await this.hub.setProfile({mood: k})
                this.closePop()
                this.refresh()
              }
            },
            `${m.icon} ${m.label}`
          )
        )
      ),
      h(
        'form',
        {
          onsubmit: async e => {
            e.preventDefault()
            await this.hub.setProfile({status: input.value.trim().slice(0, 60)})
            this.closePop()
            this.refresh()
          }
        },
        input
      )
    )
    if (el) setTimeout(() => input.focus(), 30)
  }

  reactPop() {
    this.pop(
      'react',
      h('h4', {}, 'Send the room a vibe'),
      h(
        'div',
        {class: 'emojis'},
        EMOJI.map(e =>
          h(
            'button',
            {
              onclick: () => {
                this.hub.react(e)
                this.closePop()
              }
            },
            e
          )
        )
      )
    )
  }

  #chat() {
    const msgs = h('div', {class: 'msgs'})
    const input = h('input', {class: 'field', placeholder: 'Say something…', maxlength: 500})
    this.chatEl = h(
      'aside',
      {class: 'chat'},
      h('header', {}, 'Room chat', h('button', {onclick: () => this.toggleChat(false)}, '✕')),
      msgs,
      h(
        'form',
        {
          onsubmit: e => {
            e.preventDefault()
            this.hub.chat(input.value)
            input.value = ''
          }
        },
        input
      )
    )
    document.body.append(this.chatEl)
    this.hub.on('chat', ({from, text, at, self}) => {
      const p = from?.profile || {}
      msgs.append(h('div', {class: 'msg'}, h('b', {style: {color: p.color}}, p.name || 'Someone'), text, h('time', {}, new Date(at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}))))
      msgs.scrollTop = msgs.scrollHeight
      if (!self && !this.chatEl.classList.contains('open')) {
        this.unread++
        this.#badge()
        toast(`${p.name || 'Someone'}: ${text}`)
      }
      this.pipChat?.(p, text)
    })
  }

  #badge() {
    const b = $('#d-chat')
    b.querySelector('.badge')?.remove()
    if (this.unread) b.append(h('i', {class: 'badge'}, this.unread))
  }

  toggleChat(force) {
    const open = force ?? !this.chatEl.classList.contains('open')
    this.chatEl.classList.toggle('open', open)
    if (open) {
      this.unread = 0
      this.#badge()
      setTimeout(() => $('input', this.chatEl).focus(), 200)
    }
  }

  #playMic(u) {
    let a = this.audio.get(u.id)
    if (!a) {
      a = h('audio', {autoplay: ''})
      a.style.display = 'none'
      document.body.append(a)
      this.audio.set(u.id, a)
    }
    a.srcObject = u.mic
    a.play().catch(() => toast('Tap anywhere to hear your friends'))
    addEventListener('pointerdown', () => a.play().catch(() => {}), {once: true})
    // Route the voice through a panner so it comes from where they sit.
    this.voices.get(u.id)?.stop()
    this.voices.delete(u.id)
    if (u.mic?.getAudioTracks().length) {
      const v = spatialVoice(a, u.mic)
      if (v) {
        this.voices.set(u.id, v)
        this.#applyPlace(u.id)
      }
    }
  }

  setVolume(id, v) {
    this.place(id, {vol: v})
  }

  // Where a friend is, from your point of view: pan -1 (left) to 1 (right), vol 0 to 1.
  // Spaces call this; voice and keyboard sounds both follow it.
  place(id, patch) {
    const p = {pan: 0, vol: 1, ...this.places.get(id), ...patch}
    this.places.set(id, p)
    this.#applyPlace(id)
  }
  #applyPlace(id) {
    const p = this.places.get(id) || {pan: 0, vol: 1}
    const v = this.voices.get(id)
    if (v) {
      v.setVolume(p.vol)
      v.setPan(p.pan)
    } else {
      const a = this.audio.get(id)
      if (a) a.volume = Math.max(0, Math.min(1, p.vol))
    }
    this.typing.set(id, {pan: p.pan, vol: p.vol})
  }

  // Keyboard clicks and the shared room radio.
  #roomSound() {
    // Watch each friend's screen quietly to hear how busy they are.
    const eyes = new Map()
    setInterval(() => {
      const seen = new Set()
      for (const u of this.hub.others()) {
        if (!u.screen) continue
        seen.add(u.id)
        let e = eyes.get(u.id)
        if (!e) {
          const v = document.createElement('video')
          v.muted = true
          v.playsInline = true
          e = {v, ref: {}, smooth: 0}
          eyes.set(u.id, e)
        }
        if (e.v.srcObject !== u.screen) {
          e.v.srcObject = u.screen
          e.v.play().catch(() => {})
          e.ref = {}
        }
        const raw = busyness(e.v, e.ref)
        e.smooth = e.smooth * 0.6 + raw * 0.4
        this.typing.set(u.id, {level: e.smooth})
      }
      for (const [id, e] of eyes)
        if (!seen.has(id)) {
          e.v.srcObject = null
          eyes.delete(id)
          this.typing.set(id, {level: 0})
        }
      this.busy = Object.fromEntries([...eyes].map(([id, e]) => [id, +e.smooth.toFixed(3)]))
    }, 300)

    // One station for the whole room. Anyone can change it; each person sets their own volume.
    this.radioState = this.hub.state('radio', {station: 'off', by: ''})
    const apply = (s, fromOther) => {
      const st = STATIONS[s?.station] ? s.station : 'off'
      if (st === this.radio.station) return
      this.radio.play(st)
      $('#d-sound')?.classList.toggle('on', st !== 'off')
      const ic = $('#d-sound .ic')
      if (ic) ic.textContent = st === 'off' ? '🔈' : STATIONS[st].icon
      if (fromOther && s.by) toast(st === 'off' ? `${s.by} turned the room sound off` : `${s.by} put on ${STATIONS[st].label} for the room`)
    }
    this.radioState.onChange(s => apply(s, true))
    apply(this.radioState.get(), false)
    this.setStation = st => {
      const s = {station: st, by: this.hub.profileState.get().name || ''}
      this.radioState.set(s)
      apply(s, false)
    }
  }

  soundPop() {
    const cur = this.radio.station
    const vol = h('input', {type: 'range', min: 0, max: 1, step: 0.05, value: this.radio.mine, class: 'slider'})
    vol.oninput = () => this.radio.setVolume(+vol.value)
    const label = () => (this.typing.on ? '⌨️ Friends typing: on' : '⌨️ Friends typing: off')
    const typingBtn = h(
      'button',
      {
        class: `chip ${this.typing.on ? 'sel' : ''}`,
        id: 'typing-toggle',
        onclick: () => {
          this.typing.setOn(!this.typing.on)
          typingBtn.classList.toggle('sel', this.typing.on)
          typingBtn.textContent = label()
        }
      },
      label()
    )
    this.pop(
      'sound',
      h('h4', {}, 'Room sound'),
      h('p', {class: 'muted small'}, 'Everyone in the room hears the same one.'),
      h(
        'div',
        {class: 'row'},
        Object.entries(STATIONS).map(([k, s]) =>
          h(
            'button',
            {
              class: `chip ${cur === k ? 'sel' : ''}`,
              'data-station': k,
              onclick: () => {
                this.setStation(k)
                this.closePop()
              }
            },
            `${s.icon} ${s.label}`
          )
        )
      ),
      h('label', {class: 'vol'}, h('span', {}, 'Volume, just for you'), vol),
      h('div', {class: 'row'}, typingBtn),
      h('p', {class: 'muted small'}, 'You hear soft keys when a friend’s screen is busy.')
    )
  }

  toggleDemo(force) {
    const on = force ?? !this.demo
    if (on && !this.demo) {
      this.demo = addDemoCrew(this.hub, 3)
      toast('Three pretend friends walked in. Their screens are fake.')
    } else if (!on && this.demo) {
      this.demo.stop()
      this.demo = null
    }
    $('#d-demo')?.classList.toggle('on', !!this.demo)
    this.refresh()
  }

  // A small always-on-top window with everyone's screens, for while you work in other apps.
  async floatRoom() {
    const hub = this.hub
    // In the desktop app, the window itself shrinks to a corner and stays on top of your work.
    if (window.alongsideDesktop) {
      const on = await window.alongsideDesktop.float()
      $('#d-float')?.classList.toggle('on', on)
      document.documentElement.classList.toggle('floating', on)
      const lab = $('#d-float span')
      if (lab) lab.textContent = on ? 'Unfloat' : 'Float'
      if (on) toast('Floating on top of your work. Tap Unfloat to go back.')
      return
    }
    if (!('documentPictureInPicture' in window)) {
      // Fallback: float one friend's screen with classic picture-in-picture.
      const v = document.querySelector('video.screen-live')
      if (v && document.pictureInPictureEnabled) {
        await v.requestPictureInPicture().catch(() => toast('Your browser blocked the floating window.'))
      } else toast('Floating the room needs Chrome or Edge on a computer.')
      return
    }
    const pip = await documentPictureInPicture.requestWindow({width: 340, height: 520}).catch(() => null)
    if (!pip) return
    const d = pip.document
    d.head.innerHTML = `<style>
      body{margin:0;background:#0d0b14;color:#f3efe9;font:13px 'Plus Jakarta Sans',system-ui,sans-serif;display:flex;flex-direction:column;height:100vh}
      .strip{flex:1;overflow:auto;padding:8px;display:grid;grid-template-columns:1fr;gap:8px}
      .t{position:relative;border-radius:14px;overflow:hidden;background:#1a1626;aspect-ratio:16/10;border:2px solid transparent}
      .t video{width:100%;height:100%;object-fit:cover;display:block}
      .t .n{position:absolute;left:8px;bottom:8px;padding:3px 9px;border-radius:99px;background:rgba(0,0,0,.6);backdrop-filter:blur(6px);font-weight:600}
      .t .s{position:absolute;left:8px;top:8px;right:8px;color:#d8d2e6;text-shadow:0 1px 4px #000}
      .t .em{position:absolute;inset:0;display:grid;place-items:center;font-size:44px}
      .bar{display:flex;gap:6px;padding:8px;border-top:1px solid rgba(255,255,255,.1)}
      .bar button{flex:1;padding:9px;border-radius:12px;border:0;background:rgba(255,255,255,.08);color:inherit;font:inherit;cursor:pointer}
      .bar button.on{background:rgba(126,240,200,.18);color:#7ef0c8}
      .last{padding:6px 10px;color:#a39cb3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:16px}
      .wide{grid-template-columns:1fr 1fr}
    </style>`
    const strip = d.createElement('div')
    strip.className = 'strip'
    const last = d.createElement('div')
    last.className = 'last'
    const bar = d.createElement('div')
    bar.className = 'bar'
    d.body.append(strip, last, bar)
    const mic = d.createElement('button')
    const hi = d.createElement('button')
    hi.textContent = '👋 Wave'
    hi.onclick = () => hub.react('👋')
    const back = d.createElement('button')
    back.textContent = '↩ Back'
    back.onclick = () => pip.close()
    bar.append(mic, hi, back)
    const render = () => {
      strip.className = `strip ${pip.innerWidth > 520 ? 'wide' : ''}`
      const people = [...hub.users.values()].filter(u => u.profile && !u.self)
      mic.textContent = hub.profileState.get().mic ? '🎙️ On' : '🔇 Voice'
      mic.className = hub.profileState.get().mic ? 'on' : ''
      strip.replaceChildren(
        ...(people.length
          ? people.map(u => {
              const t = d.createElement('div')
              t.className = 't'
              t.style.borderColor = u.profile.color
              if (u.screen) {
                const v = d.createElement('video')
                v.muted = true
                v.autoplay = true
                v.playsInline = true
                v.srcObject = u.screen
                v.play().catch(() => {})
                t.append(v)
              } else {
                const em = d.createElement('div')
                em.className = 'em'
                em.textContent = MOODS[u.profile.mood]?.icon || '🙂'
                t.append(em)
              }
              const n = d.createElement('div')
              n.className = 'n'
              n.textContent = u.profile.name
              const s = d.createElement('div')
              s.className = 's'
              s.textContent = u.profile.status || ''
              t.append(n, s)
              return t
            })
          : [Object.assign(d.createElement('div'), {className: 'last', textContent: 'Nobody else here yet. Send the invite link.'})])
      )
    }
    mic.onclick = async () => {
      await this.toggleMic()
      render()
    }
    render()
    const offs = ['join', 'leave', 'screen', 'profile'].map(ev => hub.on(ev, render))
    this.pipChat = (p, text) => (last.textContent = `${p.name}: ${text}`)
    pip.addEventListener('resize', render)
    pip.addEventListener('pagehide', () => {
      offs.forEach(f => f())
      this.pipChat = null
    })
    toast('The room is floating. Drag it next to your work.')
  }
}
