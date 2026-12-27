// The phone of the proof, played by a browser of its own on this computer: a window of 390 by 844 with touch, nothing
// remembered from one result to the next. It is told what to do line by line and answers with how long it took.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const net = require('node:net')
const [data, port] = process.argv.slice(-2)
app.setPath('userData', data)
app.disableHardwareAcceleration()
let w = null, n = 0
// A window's program has no line to type into on Windows: the orders come over a connection inside this computer.
const line = net.connect({ host: '127.0.0.1', port: Number(port) })
const answer = (x) => line.write(`${JSON.stringify(x)}\n`)
const nap = (ms) => new Promise((r) => setTimeout(r, ms))
/** Asked of the page until it is so. While the page is being read again there is nobody to ask. */
async function until(js, from, most = 10_000) {
  for (;;) {
    const v = await Promise.race([w.webContents.executeJavaScript(`Promise.resolve().then(()=>(${js})).catch(()=>false)`).catch(() => false), nap(700)])
    const ms = performance.now() - from
    if (v) return Math.round(ms)
    if (ms > most) return null
    await nap(15)
  }
}
const does = {
  async open({ url, ready, then }) {
    w?.destroy()
    w = new BrowserWindow({ show: false, width: 390, height: 844, webPreferences: { offscreen: true, partition: `phone${++n}`, sandbox: true } })
    // Before its first page there is nobody to take the orders below.
    await w.loadURL('about:blank')
    w.webContents.debugger.attach()
    await w.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    await w.webContents.debugger.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true })
    const from = performance.now()
    w.loadURL(url).catch(() => undefined)
    if (then) { await until(`document.readyState!=='loading'&&!!document.querySelector('a[href]')&&!/\\/r\\//.test(location.pathname)`, from); await w.webContents.executeJavaScript(`${then};0`, true).catch(() => 0) }
    return { ms: await until(ready, from), at: w.webContents.getURL() }
  },
  async seen({ js, since }) { return { ms: await until(js, performance.now() - (Date.now() - since)) } },
  async ask({ js }) { return { v: await w.webContents.executeJavaScript(js, true).catch((e) => String(e)) } },
  async shot({ file }) { fs.writeFileSync(file, (await w.webContents.capturePage()).toPNG()); return {} },
}
app.on('window-all-closed', () => undefined)
app.whenReady().then(() => {
  answer({ ready: 1 })
  let rest = '', turn = Promise.resolve()
  line.on('data', (d) => {
    rest += d
    const l = rest.split('\n')
    rest = l.pop()
    for (const x of l) turn = turn.then(async () => { const c = JSON.parse(x); answer({ id: c.id, ...(await does[c.do](c).catch((e) => ({ error: String(e) }))) }) })
  })
  line.on('close', () => app.quit())
  line.on('error', () => app.quit())
})
