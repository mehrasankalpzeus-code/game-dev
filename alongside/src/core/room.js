// Alongside core: one room, presence, chat, reactions, screens and voice.
// Peer to peer over WebRTC (Trystero). Public MQTT brokers only carry the
// encrypted handshake; screens and voice go straight between browsers.
import {joinRoom} from '@trystero-p2p/mqtt'
import {Emitter} from './emitter.js'

const APP_ID = 'alongside.mehrasankalpzeus-code/v1'

// Ambient = what everyone sees by default: a few frames a second, half size.
// Close-up = when someone leans in on your screen: smooth and sharp.
// Postcard mode (Window Wall): no video at all by default. Everyone gets a small
// still picture of your screen every 15 s, and live video goes only to a friend
// who leans in. That keeps a 6-person room to a few MB an hour instead of hundreds.
const QUALITY = {
  lo: {maxFramerate: 3, scaleResolutionDownBy: 2, maxBitrate: 300_000},
  hi: {maxFramerate: 24, scaleResolutionDownBy: 1, maxBitrate: 2_500_000}
}
export const POSTCARD = {every: 15_000, width: 640, quality: 0.6, maxBytes: 200_000}

export {params, randomCode} from './util.js'
import {params, randomCode} from './util.js'

export const COLORS = ['#ffb86b', '#ff7eb6', '#7ef0c8', '#8fb8ff', '#c9a0ff', '#ffe36e', '#ff8a7a', '#6ee7ff']

export function loadMe() {
  try {
    return JSON.parse(localStorage.getItem('alongside:me')) || {}
  } catch {
    return {}
  }
}
export function saveMe(me) {
  localStorage.setItem('alongside:me', JSON.stringify(me))
}

export class Hub extends Emitter {
  constructor({space, code, profile, relayUrls, postcards = false}) {
    super()
    this.space = space
    this.code = code
    this.users = new Map() // userId -> {id, profile, screen, mic, self}
    this.wanted = new Map() // userId -> 'lo' | 'hi' (what they want from my screen)
    this.leaning = new Set() // userIds whose screen I am leaning in on
    this.applied = new WeakMap() // RTCRtpSender -> quality key
    this.screenStream = null
    this.rawScreen = null
    this.micStream = null
    this.blurJob = null
    this.postcards = postcards
    this.cardJob = null
    this.lastCard = null // my latest postcard (ArrayBuffer), for friends who join late
    this.sentBytes = 0 // postcard bytes sent, for the data meter
    this.room = joinRoom(
      {
        appId: APP_ID,
        password: `alongside:${space}:${code}`,
        maxUsers: 8,
        ...(relayUrls ? {relayConfig: {urls: relayUrls}} : {})
      },
      `${space}-${code}`
    )
    this.profileState = this.room.makeUserState('profile', {
      name: 'Friend',
      color: COLORS[0],
      status: '',
      mood: 'focus',
      screen: false,
      mic: false,
      blur: false,
      since: Date.now(),
      ...profile
    })
    this.actChat = this.room.makeAction('chat')
    this.actReact = this.room.makeAction('react')
    this.actFocus = this.room.makeAction('focus')
    this.actPose = this.room.makeAction('pose')
    this.actCard = this.room.makeAction('card')
    this.#wire()
  }

  async start() {
    const self = await this.room.getSelf()
    this.selfId = self.userId
    // Publish my profile so others see me (the starting value is only a local default).
    await this.profileState.set(prev => ({...prev, since: prev.since || Date.now()})).catch(() => {})
    this.#upsert(this.selfId, {self: true, profile: this.profileState.get()})
    this.emit('ready', this.selfId)
    this.tick = setInterval(() => this.#applyQuality(), 1500)
    addEventListener('pagehide', () => this.leave())
    return this
  }

  #wire() {
    const room = this.room
    this.profileState.onChange((value, ctx) => {
      if (ctx.removed) {
        this.#drop(ctx.userId)
        return
      }
      const u = this.#upsert(ctx.userId, {profile: value, self: ctx.self})
      if (!value.screen && (u.screen || u.card)) {
        u.screen = null
        this.#setCard(u, null)
        this.emit('screen', u)
      }
      this.emit('profile', u)
    })
    room.onUserJoin(({userId}) => {
      this.#upsert(userId, {})
      if (this.postcards) {
        if (this.lastCard) this.actCard.send(this.lastCard, {target: userId}).catch(() => {})
      } else if (this.screenStream) room.addStream(this.screenStream, {target: userId, metadata: {type: 'screen'}}).catch(() => {})
      if (this.micStream) room.addStream(this.micStream, {target: userId, metadata: {type: 'mic'}}).catch(() => {})
      this.emit('join', this.users.get(userId))
    })
    room.onUserLeave(({userId}) => this.#drop(userId))
    room.onPeerStream((stream, {userId, metadata}) => {
      const u = this.#upsert(userId, {})
      if (metadata?.type === 'screen') {
        u.screen = stream
        this.emit('screen', u)
      } else if (metadata?.type === 'mic') {
        u.mic = stream
        this.emit('mic', u)
      }
    })
    this.actChat.onMessage((data, {userId}) => this.emit('chat', {from: this.users.get(userId), text: String(data?.text || '').slice(0, 500), at: Date.now()}))
    this.actReact.onMessage((data, {userId}) => this.emit('react', {from: this.users.get(userId), emoji: String(data?.emoji || '').slice(0, 8), to: data?.to || null}))
    this.actCard.onMessage((data, {userId}) => {
      const u = this.#upsert(userId, {})
      const buf = data instanceof ArrayBuffer ? data : ArrayBuffer.isView(data) ? data.buffer : null
      this.#setCard(u, buf && buf.byteLength > 0 && buf.byteLength <= POSTCARD.maxBytes ? buf : null)
      this.emit('card', u)
    })
    this.actFocus.onMessage((data, {userId}) => {
      const on = !!data?.on
      this.wanted.set(userId, on ? 'hi' : 'lo')
      if (this.postcards && this.screenStream) {
        // Live video only for the friend who is leaning in.
        if (on) this.room.addStream(this.screenStream, {target: userId, metadata: {type: 'screen'}}).catch(() => {})
        else this.room.removeStream(this.screenStream, {target: userId})
      }
      this.#applyQuality()
      this.emit('watched', {by: this.users.get(userId), on: !!data?.on})
    })
    this.actPose.onMessage((data, {userId}) => this.emit('pose', {id: userId, ...data}))
    room.onError(err => this.emit('error', err))
  }

  #upsert(id, patch) {
    let u = this.users.get(id)
    if (!u) {
      u = {id, profile: null, screen: null, mic: null, self: id === this.selfId}
      this.users.set(id, u)
    }
    Object.assign(u, patch)
    return u
  }

  #setCard(u, buf) {
    if (u.card) URL.revokeObjectURL(u.card)
    u.card = buf ? URL.createObjectURL(new Blob([buf], {type: 'image/jpeg'})) : null
    u.cardAt = buf ? Date.now() : 0
  }

  #drop(id) {
    const u = this.users.get(id)
    if (!u || u.self) return
    this.#setCard(u, null)
    this.users.delete(id)
    this.wanted.delete(id)
    this.leaning.delete(id)
    this.emit('leave', u)
  }

  // Pretend friends (local only, never sent anywhere).
  injectUser(u) {
    this.users.set(u.id, u)
    this.emit('join', u)
    this.emit('profile', u)
    this.emit('screen', u)
  }
  removeUser(id) {
    const u = this.users.get(id)
    if (!u) return
    this.users.delete(id)
    this.emit('leave', u)
  }

  get me() {
    return this.users.get(this.selfId)
  }

  others() {
    return [...this.users.values()].filter(u => !u.self && u.profile)
  }

  setProfile(patch) {
    return this.profileState.set(prev => ({...prev, ...patch}))
  }

  // ---------- screen ----------
  async shareScreen({demoStream} = {}) {
    let stream = demoStream
    if (!stream) {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {frameRate: {ideal: 24, max: 30}, width: {max: 1920}},
        audio: false,
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include'
      })
    }
    const track = stream.getVideoTracks()[0]
    if (track) {
      track.contentHint = 'detail'
      track.addEventListener('ended', () => this.stopScreen())
    }
    await this.stopScreen(true)
    this.rawScreen = stream
    await this.#publishScreen(this.profileState.get().blur)
    await this.setProfile({screen: true})
    this.#upsert(this.selfId, {screen: this.rawScreen})
    this.emit('screen', this.me)
  }

  async #publishScreen(blur) {
    if (this.screenStream) this.room.removeStream(this.screenStream)
    if (this.blurJob) this.blurJob.stop()
    this.blurJob = null
    let out = this.rawScreen
    if (blur) {
      this.blurJob = blurredCopy(this.rawScreen)
      out = this.blurJob.stream
    }
    this.screenStream = out
    if (this.postcards) {
      for (const [id, key] of this.wanted) if (key === 'hi') await this.room.addStream(out, {target: id, metadata: {type: 'screen'}}).catch(() => {})
      this.#startCards()
    } else await this.room.addStream(out, {metadata: {type: 'screen'}}).catch(() => {})
    setTimeout(() => this.#applyQuality(true), 400)
  }

  async setBlur(on) {
    await this.setProfile({blur: on})
    if (this.rawScreen) await this.#publishScreen(on)
  }

  async stopScreen(silent) {
    if (this.screenStream) this.room.removeStream(this.screenStream)
    if (this.blurJob) this.blurJob.stop()
    this.cardJob?.stop()
    this.cardJob = null
    if (this.lastCard) {
      this.lastCard = null
      this.actCard.send(new ArrayBuffer(0)).catch(() => {})
    }
    this.rawScreen?.getTracks().forEach(t => t.stop())
    this.screenStream = this.rawScreen = this.blurJob = null
    if (!silent) {
      await this.setProfile({screen: false})
      this.#upsert(this.selfId, {screen: null})
      this.emit('screen', this.me)
    }
  }

  // Ask a friend's browser to send me their screen smooth and sharp (or go back to ambient).
  leanIn(userId, on) {
    if (on) this.leaning.add(userId)
    else this.leaning.delete(userId)
    if (!on && this.postcards) {
      // Back to their postcard: drop the live video on my side right away.
      const u = this.users.get(userId)
      if (u?.screen && !u.demo) {
        u.screen = null
        this.emit('screen', u)
      }
    }
    return this.actFocus.send({on}, {target: userId}).catch(() => {})
  }

  #applyQuality(force) {
    if (!this.screenStream) return
    const tracks = new Set(this.screenStream.getVideoTracks())
    const peers = this.room.getPeers()
    for (const info of Object.values(peers)) {
      const pc = info.connection
      if (!pc) continue
      const key = this.wanted.get(info.userId) || 'lo'
      for (const sender of pc.getSenders()) {
        if (!sender.track || !tracks.has(sender.track)) continue
        if (!force && this.applied.get(sender) === key) continue
        const p = sender.getParameters()
        if (!p.encodings || !p.encodings.length) p.encodings = [{}]
        Object.assign(p.encodings[0], QUALITY[key])
        p.degradationPreference = 'maintain-resolution'
        sender
          .setParameters(p)
          .then(() => this.applied.set(sender, key))
          .catch(() => {})
      }
    }
  }

  // Every 15 s, a small JPEG of my screen (blurred if I chose blur) to everyone.
  #startCards() {
    this.cardJob?.stop()
    const source = this.rawScreen
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = source
    video.play().catch(() => {})
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    let stopped = false
    const snap = async () => {
      if (stopped || !video.videoWidth) return
      canvas.width = POSTCARD.width
      canvas.height = Math.round((POSTCARD.width * video.videoHeight) / video.videoWidth) || 360
      ctx.filter = this.profileState.get().blur ? 'blur(16px) saturate(1.3)' : 'none'
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', POSTCARD.quality))
      if (!blob || stopped) return
      const buf = await blob.arrayBuffer()
      this.lastCard = buf
      this.sentBytes += buf.byteLength * this.others().filter(u => !u.demo).length
      this.actCard.send(buf).catch(() => {})
      this.emit('cardsent', buf.byteLength)
    }
    const first = setTimeout(snap, 800)
    const timer = setInterval(snap, POSTCARD.every)
    this.cardJob = {
      snap,
      stop() {
        stopped = true
        clearTimeout(first)
        clearInterval(timer)
        video.srcObject = null
      }
    }
  }

  // ---------- voice ----------
  async setMic(on) {
    if (on && !this.micStream) {
      this.micStream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true}, video: false})
      await this.room.addStream(this.micStream, {metadata: {type: 'mic'}}).catch(() => {})
    }
    this.micStream?.getAudioTracks().forEach(t => (t.enabled = on))
    await this.setProfile({mic: on})
    this.emit('micself', on)
  }

  // ---------- messages ----------
  chat(text) {
    const t = text.trim().slice(0, 500)
    if (!t) return
    this.actChat.send({text: t}).catch(() => {})
    this.emit('chat', {from: this.me, text: t, at: Date.now(), self: true})
  }
  react(emoji, to = null) {
    this.actReact.send({emoji, to}).catch(() => {})
    this.emit('react', {from: this.me, emoji, to, self: true})
  }
  pose(data) {
    this.actPose.send(data).catch(() => {})
  }
  state(name, initial) {
    return this.room.makeState(name, initial)
  }

  async leave() {
    clearInterval(this.tick)
    try {
      await this.stopScreen(true)
      this.micStream?.getTracks().forEach(t => t.stop())
      await this.room.leave()
    } catch {}
  }
}

// A low frame rate, blurred copy of a screen, for "show I'm here, hide what I'm doing".
function blurredCopy(stream) {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = stream
  video.play().catch(() => {})
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 360
  const ctx = canvas.getContext('2d')
  const draw = () => {
    if (video.videoWidth) {
      const r = video.videoHeight / video.videoWidth
      canvas.height = Math.round(640 * r) || 360
      ctx.filter = 'blur(16px) saturate(1.3)'
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      ctx.filter = 'none'
    }
  }
  const timer = setInterval(draw, 250)
  draw()
  const out = canvas.captureStream(4)
  return {
    stream: out,
    stop() {
      clearInterval(timer)
      out.getTracks().forEach(t => t.stop())
      video.srcObject = null
    }
  }
}
