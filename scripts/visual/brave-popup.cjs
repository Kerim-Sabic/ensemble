// Pictures of the Ensemble extension's popup in each state, light and dark. The real popup.html, popup.css and
// popup.js are loaded; only chrome.runtime is stood in for, answering with a made-up view (invented names).
//   node_modules/electron/dist/electron.exe scripts/visual/brave-popup.cjs <out folder>
const { app, BrowserWindow, nativeTheme } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const out = path.resolve(process.argv.find((a, i) => i > 1 && !a.startsWith('-') && !a.endsWith('.cjs')) || '.shots/brave-popup')
fs.mkdirSync(out, { recursive: true })
const popup = path.resolve(__dirname, '../../extension/popup.html')
const preload = path.join(out, 'stub-preload.cjs')
fs.writeFileSync(
  preload,
  `const view = JSON.parse(Buffer.from((process.argv.find(a => a.startsWith('--view=')) || '--view=e30=').slice(7), 'base64').toString());
window.__listeners = [];
window.chrome = { runtime: { sendMessage: async () => ({ view }), onMessage: { addListener(fn) { window.__listeners.push(fn) } } } };`,
)

const working = [
  { agent: 'Main', color: '#e8603c', doing: 'Clicking “Send order”', title: 'Northwind Supplies · Checkout' },
  { agent: 'Studio', color: '#7a5cff', doing: 'Reading the shipping options', title: 'Harbor Audio · Shipping and returns' },
]
const STATES = [
  { name: 'unpaired', view: { state: 'unpaired' } },
  { name: 'typed', view: { state: 'unpaired' }, code: 'K7M2QX4DBJ5MVEZ6A2PV7CR4EF63' },
  { name: 'connecting', view: { state: 'connecting', message: 'Connecting to Ensemble…' }, code: 'K7M2QX4DBJ5MVEZ6A2PV7CR4EF63' },
  { name: 'error', view: { state: 'error', message: 'That code did not work, or it ran out. Get a new one in Ensemble and try again.' }, code: 'K7M2QX4DBJ5MVEZ6A2PV7CR4EF69' },
  { name: 'connected-ready', view: { state: 'connected', browser: 'Brave 158', agentTabs: 0, activity: [] } },
  { name: 'connected-working', view: { state: 'connected', browser: 'Brave 158', agentTabs: 2, activity: working } },
  { name: 'connected-one', view: { state: 'connected', browser: 'Brave 158', agentTabs: 1, activity: working.slice(0, 1) } },
  { name: 'stopped', view: { state: 'stopped', agentTabs: 2, message: 'Agents cannot use this browser until you press Resume.' } },
]

app.commandLine.appendSwitch('force-device-scale-factor', '2')
app.whenReady().then(async () => {
  // One window: a second load of the same file in a new window fails here (ERR_FAILED), and the page follows
  // the theme live through prefers-color-scheme anyway.
  const win = new BrowserWindow({
    width: 320,
    height: 600,
    show: false,
    useContentSize: true,
    webPreferences: { preload, contextIsolation: false, sandbox: false },
  })
  await win.loadFile(popup)
  for (const theme of ['light', 'dark']) {
    nativeTheme.themeSource = theme
    await new Promise((r) => setTimeout(r, 300))
    for (const s of STATES) {
      // The background script's own message, state-changed, makes popup.js draw the view (as in the extension).
      await win.webContents.executeJavaScript(
        `(async () => { window.__listeners.forEach((f) => f({ t: 'state-changed', view: ${JSON.stringify(s.view)} })); const c = document.getElementById('code'); c.value = ${JSON.stringify(s.code || '')}; c.blur(); await new Promise(r => setTimeout(r, 200)); return true })()`,
      )
      win.setContentSize(320, 600)
      await new Promise((r) => setTimeout(r, 120))
      const h = await win.webContents.executeJavaScript('Math.ceil(document.body.getBoundingClientRect().height)')
      win.setContentSize(320, h)
      await new Promise((r) => setTimeout(r, 450))
      const img = await win.webContents.capturePage()
      const file = path.join(out, `popup-${s.name}-${theme}.png`)
      fs.writeFileSync(file, img.toPNG())
      const state = await win.webContents.executeJavaScript('document.body.dataset.state + "/" + document.body.dataset.working')
      console.log('[shot]', path.basename(file), state, `${h}px`)
    }
  }
  win.destroy()
  app.quit()
})
