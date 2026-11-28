const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('jl', {
  platform: process.platform,
  openFile: (filters, multi) => ipcRenderer.invoke('open-file', filters, multi),
  saveFile: (name, filters, data, path) => ipcRenderer.invoke('save-file', name, filters, data, path),
  setTitle: t => ipcRenderer.send('set-title', t),
  onMenu: cb => {
    const h = (_e, cmd) => cb(cmd)
    const f = (_e, file) => cb({ type: 'open-file', file })
    ipcRenderer.on('menu', h)
    ipcRenderer.on('open-file', f)
    return () => { ipcRenderer.off('menu', h); ipcRenderer.off('open-file', f) }
  },
  confirmClose: dirty => ipcRenderer.send('close-answer', dirty),
  smoke: result => ipcRenderer.send('smoke', result),
  isSmoke: !!process.env.JL_SMOKE
})
