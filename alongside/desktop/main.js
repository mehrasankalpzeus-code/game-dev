// Alongside for Windows (and Mac/Linux): a small desktop shell around the live web app.
// It loads the live site, so every update to the site reaches the app without a new download.
// What the desktop app adds on top of the browser version:
//  - its own window and taskbar icon, and a tray icon
//  - a proper screen picker (screens and windows, with previews)
//  - "Float": shrink to a small window that stays on top of your other apps
const {app, BrowserWindow, Tray, Menu, nativeImage, session, desktopCapturer, ipcMain, shell, screen} = require('electron')
const path = require('path')

const SITE = process.env.ALONGSIDE_URL || 'https://mehrasankalpzeus-code.github.io/game-dev/alongside/'
const ORIGIN = new URL(SITE).origin
const ICON = path.join(__dirname, 'build', 'icon.png')

let win = null
let tray = null
let floating = null // bounds to go back to after floating

// Tests run with a fresh profile so nothing old is cached.
if (process.env.ALONGSIDE_PROFILE) app.setPath('userData', process.env.ALONGSIDE_PROFILE)
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => showWin())

function ours(url) {
  try {
    const u = new URL(url)
    return u.origin === ORIGIN && u.pathname.startsWith(new URL(SITE).pathname)
  } catch {
    return false
  }
}

function showWin() {
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 340,
    minHeight: 420,
    backgroundColor: '#0d0b14',
    title: 'Alongside',
    icon: ICON,
    autoHideMenuBar: true,
    webPreferences: {preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false}
  })
  win.removeMenu()
  win.loadURL(SITE)
  win.webContents.on('did-fail-load', (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3) win.loadFile(path.join(__dirname, 'offline.html'), {query: {to: url || SITE}})
  })
  // Links to other sites open in the normal browser, never inside the app.
  win.webContents.setWindowOpenHandler(({url}) => {
    if (!ours(url) && /^https?:/.test(url)) shell.openExternal(url)
    return {action: 'deny'}
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:')) return
    if (!ours(url)) {
      e.preventDefault()
      if (/^https?:/.test(url)) shell.openExternal(url)
    }
  })
  win.on('closed', () => (win = null))
}

// Screen sharing: show our own picker with live previews of every screen and window.
function setupScreenPicker() {
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    if (!ours(request.frame?.url || request.securityOrigin || '')) return callback({})
    let sources = []
    try {
      sources = await desktopCapturer.getSources({types: ['screen', 'window'], thumbnailSize: {width: 320, height: 200}, fetchWindowIcons: true})
    } catch {}
    sources = sources.filter(s => !/^Alongside( screen picker)?$/.test(s.name))
    if (!sources.length) return callback({})
    const picked = await pickSource(sources)
    if (!picked) return callback({})
    callback({video: picked})
  })
}

function pickSource(sources) {
  return new Promise(resolve => {
    const picker = new BrowserWindow({
      parent: win || undefined,
      modal: !!win,
      width: 760,
      height: 560,
      resizable: false,
      minimizable: false,
      maximizable: false,
      title: 'Alongside screen picker',
      backgroundColor: '#0d0b14',
      icon: ICON,
      autoHideMenuBar: true,
      webPreferences: {preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, sandbox: true}
    })
    picker.removeMenu()
    let done = false
    const finish = id => {
      if (done) return
      done = true
      ipcMain.removeHandler('picker:list')
      ipcMain.removeAllListeners('picker:choose')
      resolve(sources.find(s => s.id === id) || null)
      if (!picker.isDestroyed()) picker.close()
    }
    ipcMain.handle('picker:list', () =>
      sources.map(s => ({id: s.id, name: s.name, screen: s.id.startsWith('screen:'), thumb: s.thumbnail.toDataURL(), icon: s.appIcon?.toDataURL() || null}))
    )
    ipcMain.on('picker:choose', (_e, id) => finish(id))
    picker.on('closed', () => finish(null))
    picker.loadFile(path.join(__dirname, 'picker.html'))
  })
}

// Mic for voice; nothing else, and only for the Alongside site.
function setupPermissions() {
  const allowed = new Set(['media', 'display-capture', 'clipboard-sanitized-write', 'notifications', 'fullscreen'])
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    cb(allowed.has(permission) && ours(details.requestingUrl || wc.getURL()))
  })
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => allowed.has(permission) && (origin === ORIGIN || ours(origin)))
}

// Float: a small window in the corner that stays above your other apps.
function setFloat(on) {
  if (!win) return false
  if (on && !floating) {
    floating = win.getBounds()
    const wa = screen.getDisplayMatching(floating).workArea
    const w = 380
    const h = Math.min(640, wa.height - 40)
    win.setAlwaysOnTop(true, 'floating')
    win.setVisibleOnAllWorkspaces(true)
    win.setBounds({x: wa.x + wa.width - w - 16, y: wa.y + wa.height - h - 16, width: w, height: h}, true)
  } else if (!on && floating) {
    win.setAlwaysOnTop(false)
    win.setVisibleOnAllWorkspaces(false)
    win.setBounds(floating, true)
    floating = null
  }
  updateTray()
  return !!floating
}
ipcMain.handle('desktop:float', (e, on) => (e.sender === win?.webContents ? setFloat(on ?? !floating) : false))
ipcMain.handle('desktop:info', () => ({version: app.getVersion(), floating: !!floating, platform: process.platform}))

function updateTray() {
  if (!tray) return
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {label: 'Open Alongside', click: showWin},
      {label: floating ? 'Stop floating' : 'Float on top of my work', click: () => setFloat(!floating)},
      {type: 'separator'},
      {label: 'Quit Alongside', click: () => app.quit()}
    ])
  )
}

app.whenReady().then(() => {
  app.setAppUserModelId('io.alongside.desktop')
  setupPermissions()
  setupScreenPicker()
  createWindow()
  try {
    tray = new Tray(nativeImage.createFromPath(ICON).resize({width: 16, height: 16}))
    tray.setToolTip('Alongside')
    tray.on('click', showWin)
    updateTray()
  } catch {}
})
app.on('window-all-closed', () => app.quit())
app.on('activate', () => showWin())
