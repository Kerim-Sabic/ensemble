// Renders the app icon (build/icon.png, build/icon.ico) from the artwork below.
//   node_modules\electron\dist\electron.exe scripts/make-icon.mjs [--sizes=<folder>]
// With --sizes it also saves each size as its own picture, for checking by eye.
import { app, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'build')
fs.mkdirSync(out, { recursive: true })

// Keep the taskbar and the in-app mark on one source of truth.
const artwork = fs.readFileSync(path.join(root, 'src/renderer/src/ensemble.svg'), 'utf8')
// Trim the outer margin on small Windows taskbar icons.
const svg = (size, small = false) => artwork.replace('0 0 1024 1024', small ? '64 64 896 896' : '0 0 1024 1024').replace('width="512" height="512"', `width="${size}" height="${size}"`)

async function capture(html, width, height) {
  const win = new BrowserWindow({ width, height, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } })
  const page = path.join(out, `.icon-${Date.now()}.html`)
  fs.writeFileSync(page, html)
  await win.loadFile(page)
  await new Promise((r) => setTimeout(r, 600))
  const img = await win.webContents.capturePage()
  win.destroy()
  fs.rmSync(page, { force: true })
  return img
}

function ico(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  const dir = Buffer.alloc(16 * images.length)
  let offset = 6 + dir.length
  images.forEach(({ size, png }, i) => {
    const e = i * 16
    dir.writeUInt8(size >= 256 ? 0 : size, e)
    dir.writeUInt8(size >= 256 ? 0 : size, e + 1)
    dir.writeUInt8(0, e + 2)
    dir.writeUInt8(0, e + 3)
    dir.writeUInt16LE(1, e + 4)
    dir.writeUInt16LE(32, e + 6)
    dir.writeUInt32LE(png.length, e + 8)
    dir.writeUInt32LE(offset, e + 12)
    offset += png.length
  })
  return Buffer.concat([header, dir, ...images.map((i) => i.png)])
}

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  try {
    // Both versions are drawn once, large and side by side in a single picture (a second
    // capture in the same run is unreliable), then cut apart and scaled down for each size.
    const ids = (art, p) => art.replace(/id="(\w+)"/g, `id="${p}$1"`).replace(/url\(#(\w+)\)/g, `url(#${p}$1)`)
    // Each drawing is exactly half the window wide and as tall as it is wide, whatever size the window ends up.
    const cell = (art) => `<div style="width:50vw;height:50vw;flex:none">${art.replace(/ width="\d+" height="\d+"/, ' width="100%" height="100%"')}</div>`
    const both = await capture(`<html><body style="margin:0;background:transparent;overflow:hidden;display:flex;align-items:flex-start">${cell(ids(svg(1024), 'm'))}${cell(ids(svg(1024, true), 's'))}</body></html>`, 1600, 800)
    const side = Math.floor(both.getSize().width / 2)
    const cut = (i) => both.crop({ x: i * side, y: 0, width: side, height: side })
    const master = cut(0)
    const compact = cut(1)
    const at = (size) => (size <= 32 ? compact : master).resize({ width: size, height: size, quality: 'best' }).toPNG()
    const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    const images = sizes.map((size) => ({ size, png: at(size) }))
    fs.writeFileSync(path.join(out, 'icon.ico'), ico(images))
    fs.writeFileSync(path.join(out, 'icon.png'), master.resize({ width: 512, height: 512, quality: 'best' }).toPNG())
    fs.writeFileSync(path.join(root, 'resources/remote/icon.png'), compact.resize({ width: 180, height: 180, quality: 'best' }).toPNG())
    console.log('icon written', sizes.join(','), 'master', JSON.stringify(master.getSize()))

    const dir = process.argv.find((a) => a.startsWith('--sizes='))?.slice('--sizes='.length)
    if (dir) {
      fs.mkdirSync(dir, { recursive: true })
      for (const i of images) fs.writeFileSync(path.join(dir, `${i.size}.png`), i.png)
      // Small sizes again, enlarged without smoothing, so the pixels can be judged.
      for (const s of [16, 24, 32]) fs.writeFileSync(path.join(dir, `${s}-x8.png`), compact.resize({ width: s, height: s, quality: 'best' }).resize({ width: s * 8, height: s * 8, quality: 'good' }).toPNG())
      console.log('sizes written')
    }
  } catch (e) {
    console.log('icon Error', e.message)
  }
  app.quit()
})
