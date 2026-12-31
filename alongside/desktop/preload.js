// Gives the web app a tiny, safe bridge to the desktop window (float on top, version).
const {contextBridge, ipcRenderer} = require('electron')
contextBridge.exposeInMainWorld('alongsideDesktop', {
  float: on => ipcRenderer.invoke('desktop:float', on),
  info: () => ipcRenderer.invoke('desktop:info')
})
