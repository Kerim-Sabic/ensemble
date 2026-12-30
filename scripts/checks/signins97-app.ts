// One start of the app's own browser in a real, hidden Electron, for signins97.ts: does what it is told and ends.
// The quit hook is the one in src/main/index.ts. Everything here is invented and on this computer.
import { app, BrowserWindow, safeStorage, session } from 'electron'
import fs from 'node:fs'
import * as browser from '../../src/main/hands/browser'

interface Run {
  /** The data folder of this start, and the file the sign-ins are kept in. */
  data: string
  file: string
  out: string
  steps: [string, ...any[]][]
  /** quit: as the app quits. exit: without any of the quit hooks. kill: ended by the system, on the spot. */
  end: 'quit' | 'exit' | 'kill'
  /** This computer cannot encrypt. */
  plain?: boolean
}

const run = JSON.parse(process.env.SIGNINS_RUN!) as Run
// Loose on purpose: without the keeper (the version before) the same start must still run, and show what it lacks.
const own = browser as unknown as Record<string, any>
const told: Record<string, unknown> = {}
const tell = (label: string, value: unknown): void => {
  told[label] = value
  fs.writeFileSync(run.out, JSON.stringify(told))
}

app.setPath('userData', run.data)
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.example.test 127.0.0.1')
app.commandLine.appendSwitch('no-proxy-server')
app.on('window-all-closed', () => undefined)
app.on('before-quit', (event) => {
  const last = own.signInsBeforeQuit?.() as Promise<void> | null | undefined
  if (!last) return
  event.preventDefault()
  void last.then(() => app.quit())
})

let line: BrowserWindow | null = null
/** The profile's cookies as the engine holds them, read through a window of the harness's own. */
async function engine(method: string, params?: object): Promise<any> {
  if (!line) {
    line = new BrowserWindow({ show: false, webPreferences: { session: session.fromPartition('persist:ensemble-browser'), sandbox: true } })
    line.webContents.debugger.attach('1.3')
  }
  return line.webContents.debugger.sendCommand(method, params)
}

async function main(): Promise<void> {
  await app.whenReady()
  if (run.plain) safeStorage.isEncryptionAvailable = () => false
  own.keepSignInsIn?.(run.file)
  const jar = (): Electron.Cookies => session.fromPartition('persist:ensemble-browser').cookies
  const others = [session.defaultSession, session.fromPartition('persist:ensemble-other')]
  let page: browser.ElectronBrowser | null = null
  for (const [step, a, b] of run.steps) {
    if (step === 'open') {
      page ||= new browser.ElectronBrowser({ frame: () => undefined, changed: () => undefined, closed: () => undefined })
      await page.navigate(a)
    } else if (step === 'dump') {
      await own.signIns?.()
      tell(a, (await engine('Network.getAllCookies')).cookies)
    } else if (step === 'set') {
      // A cookie only ever changes through a page, and no page loads before the keeper is there.
      await own.signIns?.()
      await jar().set(a)
    } else if (step === 'many') {
      await own.signIns?.()
      await engine('Network.setCookies', { cookies: a })
    } else if (step === 'forget') await own.forgetSite?.(a)
    else if (step === 'wait') await new Promise((r) => setTimeout(r, a))
    else if (step === 'elsewhere') for (const s of others) await s.cookies.set({ url: a, name: b, value: b })
    else if (step === 'elsewhere?') tell(a, (await Promise.all(others.map((s) => s.cookies.get({})))).flat().length)
  }
  tell('done', true)
  if (run.end === 'kill') process.kill(process.pid)
  else if (run.end === 'exit') app.exit(0)
  else app.quit()
}

void main().catch((e) => {
  tell('error', String(e?.stack || e))
  app.exit(1)
})
