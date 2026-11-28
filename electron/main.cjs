// Electron main process. Kept tiny for fast startup.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')

const isDev = !!process.env.VITE_DEV_SERVER_URL
let win = null
let pendingOpen = null

app.commandLine.appendSwitch('enable-features', 'AudioServiceOutOfProcess')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')

function send(cmd) { win?.webContents.send('menu', cmd) }

function buildMenu() {
  const mac = process.platform === 'darwin'
  const item = (label, accelerator, cmd) => ({ label, accelerator, click: () => send(cmd) })
  const template = [
    ...(mac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        item('New', 'CmdOrCtrl+N', 'new'),
        item('Open…', 'CmdOrCtrl+O', 'open'),
        item('Save', 'CmdOrCtrl+S', 'save'),
        item('Save As…', 'CmdOrCtrl+Shift+S', 'saveAs'),
        { type: 'separator' },
        item('Import Audio…', 'CmdOrCtrl+I', 'import'),
        item('Export WAV…', 'CmdOrCtrl+R', 'exportWav'),
        item('Export MIDI…', 'CmdOrCtrl+Shift+M', 'exportMidi'),
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [item('Undo', 'CmdOrCtrl+Z', 'undo'), item('Redo', 'CmdOrCtrl+Shift+Z', 'redo'), { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }]
    },
    {
      label: 'View',
      submenu: [
        item('Playlist', 'F5', 'win:playlist'), item('Channel Rack', 'F6', 'win:channelRack'),
        item('Piano Roll', 'F7', 'win:pianoRoll'), item('Mixer', 'F9', 'win:mixer'), item('Browser', 'Alt+F8', 'browser'),
        { type: 'separator' }, { role: 'togglefullscreen' }, ...(isDev ? [{ role: 'toggleDevTools' }, { role: 'reload' }] : [])
      ]
    },
    { label: 'Help', submenu: [{ label: 'Project on GitHub', click: () => shell.openExternal('https://github.com/noorbakhsh09/jl-studio') }] }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

async function readFileForRenderer(p) {
  const data = await fs.readFile(p)
  return { path: p, name: path.basename(p), data: new Uint8Array(data) }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 560,
    backgroundColor: '#1d2328', title: 'JL Studio', show: false,
    // Packaged builds use the .icns/.ico embedded by electron-builder; this covers dev runs on Windows/Linux.
    icon: path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon-512.png'),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false, spellcheck: false
    }
  })
  win.once('ready-to-show', () => win.show())
  if (process.env.JL_SMOKE) win.webContents.on('console-message', e => { if (e.level === 'error' || e.level === 'warning') console.log('[renderer]', e.message) })
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', e => e.preventDefault())
  let allowClose = false
  ipcMain.removeAllListeners('close-answer')
  ipcMain.on('close-answer', (_e, dirty) => {
    if (dirty) {
      const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Discard changes', 'Cancel'], defaultId: 1, message: 'You have unsaved changes. Quit anyway?' })
      if (r !== 0) return
    }
    allowClose = true
    win.close()
  })
  win.on('close', e => { if (!allowClose && !process.env.JL_SMOKE) { e.preventDefault(); send('close-request') } })
  win.on('closed', () => { win = null })
  if (isDev) win.loadURL(process.env.VITE_DEV_SERVER_URL)
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  win.webContents.once('did-finish-load', async () => {
    const arg = pendingOpen ?? process.argv.find(a => a.endsWith('.jlsp'))
    if (arg) { try { win.webContents.send('open-file', await readFileForRenderer(arg)) } catch { /* ignore */ } }
  })
}

ipcMain.handle('open-file', async (_e, filters, multi) => {
  const r = await dialog.showOpenDialog(win, { properties: multi ? ['openFile', 'multiSelections'] : ['openFile'], filters })
  if (r.canceled) return null
  return Promise.all(r.filePaths.map(readFileForRenderer))
})

ipcMain.handle('save-file', async (_e, defaultName, filters, data, existing) => {
  let target = existing
  if (!target) {
    const r = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters })
    if (r.canceled || !r.filePath) return null
    target = r.filePath
  }
  await fs.writeFile(target, typeof data === 'string' ? data : Buffer.from(data))
  return target
})

ipcMain.on('set-title', (_e, t) => win?.setTitle(String(t)))

app.on('open-file', async (e, p) => {
  e.preventDefault()
  if (win) win.webContents.send('open-file', await readFileForRenderer(p))
  else pendingOpen = p
})

app.setName('JL Studio')
if (process.platform === 'win32') app.setAppUserModelId('io.github.jlstudio.app')

app.whenReady().then(() => {
  if (process.platform === 'darwin' && !app.isPackaged) { try { app.dock.setIcon(path.join(__dirname, '..', 'build', 'icon.png')) } catch { /* ignore */ } }
  buildMenu()
  createWindow()
  if (process.env.JL_SMOKE) {
    // Smoke test: wait for the renderer to report ready, then exit with its status.
    ipcMain.once('smoke', async (_e, result) => {
      console.log('SMOKE_RESULT ' + JSON.stringify(result))
      if (process.env.JL_SMOKE_SHOT && win) {
        const img = await win.webContents.capturePage()
        await fs.writeFile(process.env.JL_SMOKE_SHOT, img.toPNG())
      }
      app.exit(result && result.ok ? 0 : 1)
    })
    setTimeout(() => { console.log('SMOKE_RESULT timeout'); app.exit(2) }, 30000)
  }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin' || process.env.JL_SMOKE) app.quit() })
