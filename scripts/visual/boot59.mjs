// Run with the development Electron binary after pnpm build. No account or app data.
import { app, BrowserWindow, nativeTheme, ipcMain } from 'electron'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
app.setPath('userData', mkdtempSync(resolve(tmpdir(), 'opening-test-')))
app.disableHardwareAcceleration()
const dir = resolve('.shots', 'boot59')
mkdirSync(dir, {recursive:true})
let calls = 0, fail = false
ipcMain.handle('ensemble', (_, method) => {
  if (method !== 'bootstrap') return null
  calls++
  if (fail) throw Error('fixture')
  return new Promise(() => {})
})
app.on('window-all-closed', () => {})
app.whenReady().then(async () => {
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme
    fail = false
    const [width,height] = theme === 'light' ? [960,620] : [1440,900]
    const w = new BrowserWindow({ width,height, show:false,useContentSize:true,
      webPreferences:{backgroundThrottling:false,preload:resolve('out/preload/index.cjs')} })
    const wc = w.webContents
    const js = script => wc.executeJavaScript(script)
    const shot = async name => {
      await js('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))')
      await delay(250)
      writeFileSync(resolve(dir, theme+'-'+name+'.png'), (await wc.capturePage()).toPNG())
    }
    const start = calls
    await w.loadFile(resolve('out/renderer/index.html'))
    await delay(650)
    assert.equal(calls, start+1)
    assert(await js('document.querySelector("#opening img").naturalWidth > 0'))
    const visible = 'getComputedStyle(document.querySelector("#opening a")).visibility === "visible"'
    assert(!await js(visible))
    await shot('start')
    await delay(10200)
    assert(await js(visible))
    await shot('slow')
    fail = true
    await js('document.querySelector("#opening a").click()')
    await delay(1200)
    assert.equal(calls,start+2)
    assert(await js('document.querySelector("#opening[data-failed] .failure").offsetHeight > 0 && '+visible))
    await shot('retry')
    console.log(theme,'startup, slow fallback, reload and failed bootstrap passed')
    w.destroy()
  }
  app.exit(0)
}).catch(e => { console.error(e); app.exit(1) })
