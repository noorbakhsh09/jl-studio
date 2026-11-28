// Renders assets/logo-mark.svg into app icons using Electron's Chromium (no extra deps).
//   build/icon.png   1024px macOS-style: rounded square with transparent margin (dock-correct size)
//   build/icon.icns  via iconutil (macOS only)
//   build/icon.ico   Windows: rounded square, 16..256 px PNG entries
//   assets/icon-*.png, public/favicon.png
// Run: npx electron scripts/make-icons.cjs
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.join(__dirname, '..')
const svg = fs.readFileSync(path.join(root, 'assets/logo-mark.svg'), 'utf8')

async function render(win, size, inset) {
  // inset: fraction of transparent margin on each side (macOS grid uses ~10%)
  const js = `new Promise(res => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = ${size}
      const g = c.getContext('2d')
      const m = ${size} * ${inset}, s = ${size} - 2 * m
      g.shadowColor = 'rgba(0,0,0,${inset > 0 ? 0.35 : 0})'; g.shadowBlur = ${size} * 0.02; g.shadowOffsetY = ${size} * 0.01
      g.drawImage(img, m, m, s, s)
      res(c.toDataURL('image/png').split(',')[1])
    }
    img.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}'
  })`
  return Buffer.from(await win.webContents.executeJavaScript(js), 'base64')
}

function ico(pngs) {
  const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(pngs.length, 4)
  const dir = Buffer.alloc(16 * pngs.length)
  let offset = 6 + dir.length
  pngs.forEach(({ size, data }, i) => {
    const o = i * 16
    dir.writeUInt8(size >= 256 ? 0 : size, o); dir.writeUInt8(size >= 256 ? 0 : size, o + 1)
    dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6)
    dir.writeUInt32LE(data.length, o + 8); dir.writeUInt32LE(offset, o + 12)
    offset += data.length
  })
  return Buffer.concat([header, dir, ...pngs.map(p => p.data)])
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  await win.loadURL('data:text/html,<html><body></body></html>')
  fs.mkdirSync(path.join(root, 'build'), { recursive: true })
  fs.mkdirSync(path.join(root, 'public'), { recursive: true })

  // macOS: 824/1024 artwork on a 1024 canvas (Apple icon grid) -> rounded "squircle" look in the Dock
  const mac = await render(win, 1024, 0.098)
  fs.writeFileSync(path.join(root, 'build/icon.png'), mac)
  fs.writeFileSync(path.join(root, 'assets/icon-mac.png'), mac)
  if (process.platform === 'darwin') {
    const set = path.join(root, 'build/icon.iconset')
    fs.mkdirSync(set, { recursive: true })
    for (const s of [16, 32, 128, 256, 512]) {
      fs.writeFileSync(path.join(set, `icon_${s}x${s}.png`), await render(win, s, 0.098))
      fs.writeFileSync(path.join(set, `icon_${s}x${s}@2x.png`), await render(win, s * 2, 0.098))
    }
    execFileSync('iconutil', ['-c', 'icns', set, '-o', path.join(root, 'build/icon.icns')])
    fs.rmSync(set, { recursive: true })
  }

  // Windows: rounded square with a small margin so corners read as rounded on the taskbar
  const winSizes = [16, 24, 32, 48, 64, 128, 256]
  const pngs = []
  for (const s of winSizes) pngs.push({ size: s, data: await render(win, s, s <= 32 ? 0.02 : 0.04) })
  fs.writeFileSync(path.join(root, 'build/icon.ico'), ico(pngs))
  fs.writeFileSync(path.join(root, 'assets/icon-win.png'), pngs[pngs.length - 1].data)

  // Linux / favicon / README
  fs.writeFileSync(path.join(root, 'build/icon-512.png'), await render(win, 512, 0.04))
  fs.writeFileSync(path.join(root, 'public/favicon.png'), await render(win, 64, 0.02))
  fs.writeFileSync(path.join(root, 'assets/logo-256.png'), await render(win, 256, 0))
  console.log('icons written')
  app.exit(0)
})
