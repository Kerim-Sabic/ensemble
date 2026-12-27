import { cannotOpen, closedEarly, opening, START_CHECK } from './first-start'
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, net, Notification, powerMonitor, powerSaveBlocker, protocol, safeStorage, screen, session, shell, Tray, desktopCapturer } from 'electron'
import { spawnSync } from 'node:child_process'
import { clipSizes } from './clip-sizes'
import { ReviewEstimator } from './review-estimator'
import { Readable } from 'node:stream'
import fs from 'node:fs'
import originalFs from 'original-fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { WISH_METHODS } from '@shared/wishes'
import { KEY_METHODS } from '@shared/keys'
import type { OwnDoc } from '@shared/find'
import { BOT_LINK_MAX, botLink } from '@shared/grok-bot'
import type { Attachment, BraveStatus, HubEvent, UpdateStatus, UpdateWait, RemoteReachPatch, ScreenInput, Settings } from '@shared/types'
import { IMAGE_EXT, MEDIA_EXT } from '@shared/tools'
import { Hub } from './hub'
import { watchPresence } from './presence'
import { projectSignals } from './project-signals'
import { textThen, thingThen } from './undo/thing'
import { PREVIEW_CALLS, previewHandlers, SITE_PRIVILEGES, startPreviews } from './preview'
import { drawLook } from './preview/look'
import { draggable } from './drag-out'
import { chimeFor, taskbarProgress } from '@shared/details'
import { toastXml } from '@shared/notice'
import { saveFilmProject } from './film-project'
import { savePreviewCopy } from './deliverable-preview'
import { FilmJobs } from './film-jobs'
import { scanFilm } from './film-scan'
import { spendOptions } from './spend'
import { cortexApi } from './cortex/ipc'
import { connectApi } from './cortex/connect'
import { cortexImportApi } from './cortex-import'
import { Vault } from './vault'
import { OpenParts } from './open-parts'
import { debounce, exists, programsFromPathOnly, readJson, Saver, writeJson } from './util'
import { openLocal } from './links'
import { electronBrowsers } from './hands/browser'
import { electronVideo } from './hands/video'
import { findHands, WindowsDesktop } from './hands/desktop'
import { DemoDesktop } from './hands/demo-desktop'
import { createBraveBridge, type BraveBridge } from './hands/brave/bridge'
import { createDemoBrave } from './hands/brave/demo'
import { hudHtml, ScreenHud } from './hands/hud'
import { guardFrames, IUI_PRIVILEGES, registerIui } from './iui'
import { QuickBar } from './quick'
import { endingOf } from '@shared/quick'
import { fileNames, saveText } from './box-files'
import { Github } from './github'
import { firstFolders, folderProbe, homeToList, makeAppFolder } from './firstrun'
import { blankFrame, guiPath, here, iconFile, loginShellPath, macInstaller, windowChrome } from './platform'
import { updaterSdk } from './lazy'
import { DUO_CALLS, type DuoCalls } from '@shared/duo'
import { roomShort, startUpdateChecks, type UpdateRoom } from './updates'
import { checkDownloaded, updatePolicy } from './updatesig'
import { MAC_SELF_UPDATE, UPDATE_PUBLIC_KEY } from './release-key'
import { operatorComputer, operatorEngine, operatorRunning, stopOperator } from './operator/runtime'
import { operatorHandlers } from './operator/ipc'
import { packagedSelfTest, selfTestTarget } from './selftest'
import { pageShows, startCheck } from './start-check'
import { HeldBack, makeReady, opened, tidy } from './update-ready'
import { QuietRestart } from './update-quiet'
import { withRoom, type RoomKeeper } from './update-room'

// `__dirname` is supplied by the bundler for the ESM build.

// "Try the demo team": the installed app restarted with --demo. A scripted team, a clean temp folder,
// and a bar that says so. ENSEMBLE_DEMO=1 is the same team for development and screenshot runs.
const TRIAL = process.argv.includes('--demo') || process.env.ENSEMBLE_DEMO_BAR === '1'
const DEMO = process.env.ENSEMBLE_DEMO === '1' || TRIAL
/** From GitHub reads only; in the demo it answers from fixtures. */
const github = new Github(DEMO)
const isDev = !app.isPackaged
// A single-launch recovery option. This must run before Electron is ready.
const softwareGraphics = process.argv.includes('--disable-gpu')
if (softwareGraphics) app.disableHardwareAcceleration()

// Windows 11 22H2 and later can draw the Mica material behind the window.
const build = Number(os.release().split('.')[2] || 0)
const MICA = process.platform === 'win32' && build >= 22621 && process.env.ENSEMBLE_NO_MICA !== '1'

// A test or demo run is its own world, kept apart from the installed app in every way that matters.
const TESTING = !!process.env.ENSEMBLE_DATA || DEMO
if (START_CHECK && !(DEMO && process.env.ENSEMBLE_DATA && process.env.ENSEMBLE_HIDDEN === '1')) process.exit(2)
/** The folder of the packed app on Windows. INSTALLED: the same, but not in a test run: updates are made ready beside it (update-ready.ts). */
const PACKED = process.platform === 'win32' && app.isPackaged ? path.dirname(process.execPath) : null
const INSTALLED = TESTING ? null : PACKED

app.setName('Ensemble')
// Windows re-points Start Menu and taskbar shortcuts at whichever program last ran under an
// identity, so a test copy must not borrow the real one.
if (process.platform === 'win32') app.setAppUserModelId(TESTING ? 'app.ensemble.test' : 'app.ensemble.desktop')
// A Mac app opened from Finder or the Dock starts with a bare PATH: give it (and every agent it
// starts) the login shell's PATH plus the usual tool folders. Windows is left as it is.
if (process.platform === 'darwin') process.env.PATH = guiPath(here(), loginShellPath())
programsFromPathOnly()

const dataDir =
  process.env.ENSEMBLE_DATA || (process.argv.includes('--demo') ? path.join(os.tmpdir(), 'ensemble-try-demo') : DEMO ? path.join(os.tmpdir(), 'ensemble-demo') : path.join(app.getPath('userData'), 'data'))
// Every demo started from the app begins clean. Only ever a folder in temp, never the real data.
if (process.argv.includes('--demo') && !process.env.ENSEMBLE_DATA && dataDir.startsWith(os.tmpdir())) fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataDir, { recursive: true })
// A test or demo run keeps its own browser profile and never answers for the real app.
if (TESTING) app.setPath('userData', path.join(dataDir, 'profile'))
// Test runs can stay off the screen entirely: the window is drawn but never shown.
const HIDDEN = process.env.ENSEMBLE_HIDDEN === '1'

protocol.registerSchemesAsPrivileged([{ scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }, IUI_PRIVILEGES, SITE_PRIVILEGES])

// Voice checks without a person: a scripted test run can hear a recording as if it were the
// microphone (ENSEMBLE_FAKE_MIC names a WAV). Never in normal use.
if (process.env.ENSEMBLE_SCRIPT && process.env.ENSEMBLE_FAKE_MIC) {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream')
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', `${process.env.ENSEMBLE_FAKE_MIC}%noloop`)
}

// What went wrong, written where it can be read afterwards. Kept small.
const logFile = path.join(dataDir, 'ensemble.log')
function note(kind: string, detail: unknown): void {
  const text = detail instanceof Error ? detail.stack || detail.message : typeof detail === 'string' ? detail : JSON.stringify(detail)
  console.error(`[${kind}]`, text)
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1_000_000) fs.renameSync(logFile, `${logFile}.old`)
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${kind} ${text.slice(0, 4000)}\n`)
  } catch {
    /* a log that cannot be written is not worth failing over */
  }
}

// An error nobody caught is written down and survived. The team's work lives in this
// process: stopping it over one bad moment would stop everyone.
process.on('uncaughtException', (e) => note('uncaught', e))
process.on('unhandledRejection', (e) => note('unhandled', e))

let win: BrowserWindow | null = null
let hub: Hub
/** Keeps Windows from suspending the app while anyone is in the middle of work. */
let awake: number | null = null
let tray: Tray | null = null
let quitting = false

const HOTKEY = 'Alt+Shift+Space'
// Windows picks the right drawing for each size out of the .ico; a single large picture scaled down is mush at 16 pixels.
const ICON = path.join(__dirname, '../../build', iconFile(process.platform))

/** Long chats on their way to the window. */
const parts = new OpenParts(() => hub!)
// Pictures of screens that were sent to the window and not yet drawn, and screens with a newer one waiting.
const unseen = new Map<string, number>()
const skipped = new Set<string>()

// Which agents are mid-turn, so the taskbar button can show the team is working.
const working = new Set<string>()
/** When the work now under way began: the taskbar counts the tasks of this stretch only. */
let workingSince = 0

const send = (ev: HubEvent): void => {
  if (ev.type === 'agent') {
    const key = `${ev.state.chatId}:${ev.state.accountId}`
    const before = working.size
    if (ev.state.phase === 'idle' || ev.state.phase === 'error') working.delete(key)
    else working.add(key)
    if (before === 0 && working.size) workingSince = Date.now()
    if ((before === 0) !== (working.size === 0)) showActivity()
  }
  if (ev.type === 'task' && working.size) showProgress()
  if (ev.type === 'job' || ev.type === 'run') showActivity()
  toWindow('hub', ev)
  quick.event(ev)
}

/** Sends to the window only while it and its page still exist: work that ends after the window
 * has closed (the team, Cortex, an import) must not throw in the main process. */
function toWindow(channel: string, payload: unknown): void {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload)
}

// Quick ask (quick.ts): a small window of its own, made the first time it is opened.
const quick: QuickBar = new QuickBar({
  electron: { app, BrowserWindow, clipboard, desktopCapturer, ipcMain, nativeImage, nativeTheme, screen, shell },
  guard: guardFrames,
  preload: path.join(__dirname, '../preload/index.cjs'),
  icon: ICON,
  load: (w) => QuickBar.load(w, __dirname, isDev ? process.env.ELECTRON_RENDERER_URL : undefined),
  hidden: HIDDEN,
  testing: TESTING,
  chat: (id) => hub?.chats.get(id),
  busy: (id) => {
    if ([...working].some((k) => k.startsWith(id + ':'))) return true
    const chat = hub.chats.get(id)
    const lead = chat && hub.lead(chat)
    // Between two steps nobody is at work for a moment: a piece handed out, a message that waits, a goal being checked.
    return !!chat && (chat.goal?.status === 'active' || hub.repairs.busy(id) || !!(lead && hub.stateOf(id, lead.id)?.queued) || hub.tasksOf(id).some((t) => t.status === 'running' || t.status === 'queued'))
  },
  ended: async (id) => {
    const lead = hub.lead(hub.chats.get(id))
    return endingOf(lead && (await hub.openAgent(id, lead.id)))
  },
  saveImage: (bytes, mime) => hub.saveImage(bytes, mime),
  // Asked for with a press of its own ("Tell me when it is done"), so it comes also with the app's notices switched off.
  notify: (title, body, target) => notify(title, body, target),
  showMain: (chatId) => {
    reveal()
    if (chatId) toWindow('hub', { type: 'focus-chat', chatId } satisfies HubEvent)
  },
  log: (words) => {
    if (process.env.ENSEMBLE_SCRIPT) console.log('[script]', words)
  },
})

function showActivity(): void {
  // A job can be on its way with nobody at work: a command runs, an account refills.
  const on = !!working.size || !!hub?.engine.awake
  if (on && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension')
  else if (!on && awake !== null) {
    powerSaveBlocker.stop(awake)
    awake = null
  }
  if (!win || win.isDestroyed()) return
  showProgress()
  tray?.setToolTip(working.size ? `Ensemble · ${working.size} working` : 'Ensemble')
}

/** What the bar shows now: Windows takes several milliseconds for every call, also for one that changes nothing. */
let bar = ''
let barDue: NodeJS.Timeout | null = null
function setBar(share: number, mode: 'none' | 'indeterminate' | 'normal'): void {
  const want = `${mode} ${Math.round(share * 100)}`
  if (!win || win.isDestroyed() || want === bar) return
  bar = want
  win.setProgressBar(share, { mode })
}

/** The bar on the taskbar button: how many of the handed-out tasks are over, or just that someone is at work.
 * With a full team tasks change many times a second: it is drawn at most twice a second, and only when it is different. */
function showProgress(): void {
  barDue ??= setTimeout(() => {
    barDue = null
    drawProgress()
  }, 500)
}

function drawProgress(): void {
  if (!win || win.isDestroyed()) return
  if (!working.size) return setBar(-1, 'none')
  const chats = [...new Set([...working].map((k) => k.slice(0, k.indexOf(':'))))]
  const share = taskbarProgress(chats.flatMap((id) => hub?.tasksOf(id) || []), workingSince)
  if (process.env.ENSEMBLE_SCRIPT) console.log('[script]', `taskbar ${share === null ? 'working' : Math.round(share * 100) + '%'}`)
  if (share === null) setBar(2, 'indeterminate')
  else setBar(share, 'normal')
}

function reveal(): void {
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

/** Tray icon, summon shortcut and start-up entry follow the settings. */
function applyDesktop(s: Settings): void {
  if (process.env.ENSEMBLE_SCRIPT || START_CHECK) return
  if (s.keepRunning && !tray) {
    try {
      tray = new Tray(process.platform === 'win32' ? ICON : nativeImage.createFromPath(ICON).resize({ width: 16, height: 16, quality: 'best' }))
      tray.setToolTip('Ensemble')
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Open Ensemble', click: reveal },
          { label: 'Quick ask', click: () => quick.show() },
          {
            label: 'New chat',
            click: () => {
              reveal()
              send({ type: 'summon', fresh: true })
            },
          },
          { type: 'separator' },
          {
            label: 'Quit Ensemble',
            click: () => {
              quitting = true
              app.quit()
            },
          },
        ]),
      )
      tray.on('click', reveal)
    } catch {
      tray = null
    }
  } else if (!s.keepRunning && tray) {
    tray.destroy()
    tray = null
  }

  // Only our own summon key: an agent in control of the computer may be holding Esc.
  globalShortcut.unregister(HOTKEY)
  // A test or demo run never takes the summon key or the start-up entry from the installed app.
  if (s.globalHotkey && !TESTING) {
    try {
      globalShortcut.register(HOTKEY, () => quick.toggle())
    } catch {
      /* another app owns the shortcut */
    }
  }

  if (app.isPackaged && !TESTING) {
    try {
      app.setLoginItemSettings({ openAtLogin: s.launchAtLogin, args: s.launchAtLogin ? ['--hidden'] : [] })
    } catch {
      /* not supported here */
    }
  }
}

/** A picture fills the window: its buttons are drawn quietly on the dark, whatever the theme is. */
let dimmed = false

function symbolColor(): string {
  return dimmed ? '#8B8B92' : nativeTheme.shouldUseDarkColors ? '#ECEBE8' : '#1A1917'
}

function drawWindowButtons(): void {
  if (!win || win.isDestroyed()) return
  try {
    win.setTitleBarOverlay({ color: '#00000000', symbolColor: symbolColor(), height: 44 })
  } catch {
    /* overlay unsupported on this platform */
  }
}

function applyTheme(theme: Settings['theme']): void {
  nativeTheme.themeSource = theme
}

interface Bounds {
  width: number
  height: number
  x?: number
  y?: number
  maximized?: boolean
}

// Only undo fullscreen if this presentation entered it. A renderer reload or
// a stalled animation must never strand the user in fullscreen.
let presentScene = (_active: boolean): void => {}
function createWindow(): void {
  const boundsFile = path.join(dataDir, 'window.json')
  const saved = readJson<Bounds>(boundsFile, { width: 1380, height: 880 })
  const dark = nativeTheme.shouldUseDarkColors

  win = new BrowserWindow({
    width: saved.width,
    height: saved.height,
    x: saved.x,
    y: saved.y,
    minWidth: 960,
    minHeight: 620,
    show: false,
    skipTaskbar: HIDDEN,
    title: 'Ensemble',
    icon: ICON,
    // Windows: our own title bar with Windows' buttons drawn over it (and Mica); macOS: the standard frame.
    ...windowChrome(process.platform, MICA, symbolColor()),
    backgroundColor: MICA ? '#00000000' : dark ? '#090B10' : '#F3F2EF',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
      // Such a window hands every picture over by copying it on this thread. Where time is measured it stays with the graphics card.
      offscreen: HIDDEN && (process.env.ENSEMBLE_NO_COPY === '1' ? { useSharedTexture: true } : true),
    },
  })
  if (saved.maximized && !HIDDEN) win.maximize()
  guardFrames(win.webContents)
  previews?.guard(win.webContents)
  // A page that starts again has no picture open.
  win.webContents.on('did-finish-load', () => {
    if (!dimmed) return
    dimmed = false
    drawWindowButtons()
  })

  const owner = win
  owner.webContents.on('preload-error', () => note('window', 'workspace preload failed'))
  owner.webContents.on('console-message', (event) => {
    // Avoid logging error messages or component props that may contain user text.
    if (event.level === 'error' && event.message.startsWith('Workspace render failed')) {
      note('window', { event: 'workspace-render-failed', platform: process.platform, arch: process.arch })
    }
  })
  owner.webContents.on('did-fail-load', (_e, code, _reason, _url, mainFrame) => {
    if (mainFrame && code !== -3) note('window', { event: 'workspace-load-failed', code })
  })
  // A native dialog still works when the renderer cannot draw. No page
  // pixels leave the process or get stored. Do this only at first display.
  if (process.platform === 'darwin' && !HIDDEN && !process.env.ENSEMBLE_SCRIPT) {
    owner.once('show', () => {
      const visible = () => !quitting && !owner.isDestroyed() && owner.isVisible() && !owner.isMinimized()
      const checkDisplay = async (retried = false) => {
        if (!visible()) return
        const blank = async () => {
          const frame = await owner.webContents.capturePage()
          return frame.isEmpty() || blankFrame(frame.resize({ width: 160, height: 100 }).toBitmap())
        }
        if (!(await blank()) || !visible()) return
        owner.webContents.invalidate()
        await new Promise((resolve) => setTimeout(resolve, 1500))
        if (!visible() || !(await blank()) || !visible()) return
        note('window', { event: 'blank-first-paint', arch: process.arch, softwareGraphics })
        const restart = 'Restart with software graphics'
        const buttons = softwareGraphics ? ['Reload window', 'Cancel'] : ['Reload window', restart, 'Cancel']
        const { response } = await dialog.showMessageBox(owner, {
          type: 'warning', message: 'Ensemble opened a blank window.',
          detail: softwareGraphics || retried ? 'Reload the window to try again. Restarting interrupts active work.' :
            'Try reloading first. If the screen stays blank, restarting without graphics acceleration may help. Restarting interrupts active work.',
          buttons, defaultId: 0, cancelId: buttons.length - 1,
        })
        if (!visible()) return
        if (buttons[response] === restart) {
          app.relaunch({ args: [...process.argv.slice(1).filter(a => a !== '--hidden'), '--disable-gpu'] })
          app.quit()
        } else if (response === 0) {
          owner.webContents.reload()
          if (!retried) setTimeout(() => void checkDisplay(true).catch(() => note('window', 'display check unavailable')), 3200)
        }
      }
      setTimeout(() => void checkDisplay().catch(() => note('window', 'display check unavailable')), 3200)
    })
  }
  let presenting = false
  let deadline: ReturnType<typeof setTimeout> | undefined
  const leave = () => {
    clearTimeout(deadline)
    if (!presenting) return
    presenting = false
    if (!owner.isDestroyed()) owner.setFullScreen(false)
  }
  presentScene = (active) => {
    if (!active) return leave()
    if (owner.isDestroyed() || !owner.isVisible() || !owner.isFocused() || owner.isMinimized()) return
    if (!presenting && owner.isFullScreen()) return
    clearTimeout(deadline)
    deadline = setTimeout(leave, 15000)
    if (!presenting) {
      presenting = true
      owner.setFullScreen(true)
    }
  }
  owner.on('leave-full-screen', () => { presenting = false })
  owner.on('hide', leave)
  owner.on('minimize', leave)
  owner.webContents.on('render-process-gone', leave)

  const remember = debounce(() => {
    if (!win || win.isDestroyed() || win.isMinimized() || presenting || win.isFullScreen()) return
    const maximized = win.isMaximized()
    const b = maximized ? readJson<Bounds>(boundsFile, saved) : win.getBounds()
    writeJson(boundsFile, { ...b, maximized })
  }, 500)
  win.on('resize', remember)
  win.on('move', remember)
  // A program started ahead of typing is not kept for a window that is gone or put away.
  win.on('hide', () => hub?.coolWaiting())
  win.on('close', (e) => {
    remember.flush()
    hub?.coolWaiting()
    // With "keep running" on, closing the window leaves the team working in the tray.
    if (!quitting && tray && hub?.settings.keepRunning) {
      e.preventDefault()
      win?.hide()
    }
  })

  // The page is only the view: the team runs in this process. If the page dies or stops
  // answering, it is loaded again and picks up where things are. Not in a loop, though.
  const reloads: number[] = []
  const reload = (why: string): void => {
    const now = Date.now()
    while (reloads.length && now - reloads[0] > 10 * 60 * 1000) reloads.shift()
    note('window', `${why}; reloading (${reloads.length + 1})`)
    if (reloads.length >= 4 || !win || win.isDestroyed()) return
    reloads.push(now)
    setTimeout(() => win && !win.isDestroyed() && win.webContents.reload(), 400)
  }
  win.webContents.on('render-process-gone', (_e, d) => {
    filmJobs.stopAll()
    estimates.cancel()
    hub?.screenViewersGone()
    if (d.reason !== 'clean-exit') reload(`the page stopped (${d.reason}, exit code ${d.exitCode})`)
  })
  // A page that is replaced (reload, a crash that was reloaded) runs no cleanup, so the viewers it had of the
  // agents' browsers were never taken off: without this, those browsers are never closed when unused.
  win.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      leave()
      filmJobs.stopAll()
      estimates.cancel()
      hub?.screenViewersGone()
    }
  })
  let hung: NodeJS.Timeout | null = null
  win.on('unresponsive', () => {
    if (hung) return
    // Give it a while to come back by itself before giving up on it.
    hung = setTimeout(() => {
      hung = null
      if (!win || win.isDestroyed()) return
      try {
        win.webContents.forcefullyCrashRenderer()
      } catch {
        reload('the page stopped answering')
      }
    }, 25000)
  })
  win.on('responsive', () => {
    if (hung) clearTimeout(hung)
    hung = null
  })

  // Agents' browsers are windows too, hidden ones. When ours is gone for good, so are they.
  win.on('closed', () => {
    // A hidden quick window must not keep the app alive.
    quick.dispose()
    filmJobs.stopAll()
    estimates.cancel()
    win = null
    bar = ''
    void hub?.dispose().finally(() => app.quit())
  })

  const afterUpdate = process.argv.includes('--updated')
  const startHidden = !afterUpdate && process.argv.includes('--hidden') && !!hub?.settings.keepRunning
  const initialWindow = win
  const present = (): void => {
    if (HIDDEN || startHidden || quitting || initialWindow.isDestroyed() || initialWindow.isVisible()) return
    initialWindow.show()
  }
  initialWindow.once('ready-to-show', present)
  // A new version has opened: its installer, which watches for this, may finish. The version before it is kept a minute
  // longer, and then goes.
  if (PACKED && !settled) {
    settled = true
    initialWindow.webContents.once('did-finish-load', () => { opening.loaded = Date.now() })
    void pageShows(initialWindow, 120_000).then(async ({ shows }) => {
      if (!shows) return
      opening.there = true
      await opened(PACKED)
      Saver.logs = true
      if (INSTALLED) setTimeout(() => void tidy(INSTALLED, app.getVersion(), 'old', originalFs).catch((error) => note('update', error)), 60_000).unref()
    }).catch((error) => note('update', error))
  }
  // If Chromium misses the first paint during a restart, still show the loaded window.
  if (afterUpdate) initialWindow.webContents.once('did-finish-load', present)
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    // Asked by a page beside the chat: never, neither here nor in the person's browser (src/main/preview/frame.ts).
    if (previews?.leaves(e.initiator)) return e.preventDefault()
    if (url !== win?.webContents.getURL()) {
      e.preventDefault()
      if (/^https?:/.test(url)) void shell.openExternal(url)
    }
  })

  // The page shown beside the chat has the keys while it is used. The tabs and the question on the side work from there too.
  win.webContents.on('before-input-event', (e, k) => {
    const at = win?.webContents.focusedFrame
    if (k.type !== 'keyDown' || k.isAutoRepeat || k.shift || !at || at === win?.webContents.mainFrame) return
    const ctrl = k.control || k.meta
    if (!(k.alt && !ctrl && k.key === 'Enter') && !(ctrl && !k.alt && /^[0-5]$/.test(k.key))) return
    e.preventDefault()
    toWindow('hub', { type: 'key', key: k.key, ctrl, alt: k.alt } satisfies HubEvent)
  })

  if (isDev && process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'))

  if (process.env.ENSEMBLE_SCRIPT) {
    win.webContents.on('console-message', (e) => {
      if (e.level === 'error' || e.level === 'warning') console.log('[script]', `page ${e.level}:`, e.message.slice(0, 600))
    })
    win.webContents.on('render-process-gone', (_e, d) => console.log('[script]', 'renderer gone:', d.reason))
    void runScript(win, process.env.ENSEMBLE_SCRIPT)
  }
}

/**
 * Development aid: plays a list of steps against the window (run some script in
 * the page, wait, save a screenshot) so the interface can be checked unattended.
 */
async function runScript(w: BrowserWindow, file: string): Promise<void> {
  const steps = readJson<{ quick?: boolean; blurQuick?: boolean; focus?: boolean; gap?: number; js?: string; hover?: string; keys?: string[]; appClick?: string; wait?: number; shot?: string; screen?: string; hud?: string; size?: [number, number]; theme?: Settings['theme'] }[]>(file, [])
  await new Promise<void>((r) => w.webContents.once('did-finish-load', () => r()))
  const outDir = path.dirname(file)
  // A step script can check that a key press did not close the window (Ctrl+W in the default menu).
  let ending = false
  w.on('close', () => !ending && console.log('[script]', 'window: close asked'))
  for (const s of steps) {
    try {
      // As if the person clicked elsewhere while the quick bar was open.
      if (s.blurQuick) quick.window?.emit('blur')
      if (s.size) w.setContentSize(s.size[0], s.size[1])
      if (s.theme) applyTheme(s.theme)
      // A hidden window as one that is being used: Tab moves, and the ring shows where the keys are.
      if (s.focus) {
        if (!w.webContents.debugger.isAttached()) w.webContents.debugger.attach('1.3')
        await w.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
      }
      // Exercise an isolated page without granting the renderer access to its document.
      if (DEMO && s.appClick) {
        const frames = w.webContents.mainFrame.frames.filter(f => f.url.startsWith('ensemble-app://'))
        if (frames.length !== 1) throw new Error('Expected one preview frame')
        await frames[0].executeJavaScript(`document.querySelector(${JSON.stringify(s.appClick)}).click()`)
      }
      // The mouse over something, without a press: what a key is about can depend on it.
      if (s.hover) {
        const at = await w.webContents.executeJavaScript(`(() => { const r = document.querySelector(${JSON.stringify(s.hover)})?.getBoundingClientRect(); return r ? [r.left + r.width / 2, r.top + r.height / 2] : null })()`) as [number, number] | null
        if (!at) throw new Error(`Nothing to point at: ${s.hover}`)
        w.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(at[0]), y: Math.round(at[1]) })
        await new Promise((r) => setTimeout(r, 120))
      }
      if (s.keys) {
        // Real key presses, the way the keyboard sends them ("Ctrl+W", "Ctrl+Shift+Tab", "Escape"): they go
        // through the menu's accelerators and the page alike, which events made in the page do not.
        for (const combo of s.keys) {
          if (w.isDestroyed()) break
          const parts = combo.split(/\+(?=.)/)
          const keyCode = parts.pop() as string
          const mods = parts.map((m) => ({ ctrl: 'control', cmd: 'meta' } as Record<string, string>)[m.toLowerCase()] || m.toLowerCase()) as ('control' | 'shift' | 'alt' | 'meta')[]
          w.webContents.focus()
          w.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: mods })
          // Chromium activates a focused native button on the return character.
          // A synthetic down/up pair alone misses this part of an Enter press.
          const character = keyCode === 'Enter' || keyCode === 'Return' ? '\r' : keyCode
          if (character.length === 1 && !mods.some((m) => m === 'control' || m === 'alt' || m === 'meta')) w.webContents.sendInputEvent({ type: 'char', keyCode: character, modifiers: mods })
          w.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: mods })
          await new Promise((r) => setTimeout(r, s.gap ?? 450))
        }
        console.log('[script]', `keys ${s.keys.join(', ')}: window ${w.isDestroyed() ? 'gone' : w.isVisible() || HIDDEN ? 'open' : 'hidden'}`)
      }
      if (s.js) {
        // `quick: true` plays the step in the quick ask bar.
        const page = s.quick ? quick.window : w
        if (!page) throw new Error('The quick bar is not open')
        const r = await page.webContents.executeJavaScript(`(async () => { ${s.js} })()`, true)
        if (r !== undefined) console.log('[script]', typeof r === 'string' ? r : JSON.stringify(r))
      }
      if (s.wait) await new Promise((r) => setTimeout(r, s.wait))
      if (s.shot) {
        const page = s.quick ? quick.window : w
        if (!page) throw new Error('The quick bar is not open')
        const img = await page.webContents.capturePage()
        if (img.isEmpty() || blankFrame(img.resize({ width: 160, height: 100 }).toBitmap())) console.log('[blank frame]', s.shot)
        fs.writeFileSync(path.join(outDir, s.shot), img.toPNG())
        console.log('[shot]', s.shot)
      }
      if (s.hud) {
        // The notice shown over the display during computer control, drawn off-screen for a look.
        const h = new BrowserWindow({ show: false, width: 1280, height: 720, transparent: true, frame: false, webPreferences: { offscreen: true, sandbox: true } })
        await h.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(hudHtml('Claude 3', 'violet').replace('<body>', '<body style="background:linear-gradient(135deg,#31486b,#6b7f96)">'))}`)
        await h.webContents.executeJavaScript('say("Clicking Save")')
        await new Promise((r) => setTimeout(r, 500))
        fs.writeFileSync(path.join(outDir, s.hud), (await h.webContents.capturePage()).toPNG())
        h.destroy()
        console.log('[shot]', s.hud)
      }
      if (s.screen && !HIDDEN && process.platform === 'win32') {
        // A real grab of the screen, so window materials and the title bar show up too (PowerShell: Windows only).
        const b = w.getBounds()
        const k = screen.getDisplayMatching(b).scaleFactor
        const out = path.join(outDir, s.screen)
        const ps = `Add-Type -AssemblyName System.Drawing; $bmp = New-Object System.Drawing.Bitmap(${Math.round(b.width * k)}, ${Math.round(b.height * k)}); $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen(${Math.round(b.x * k)}, ${Math.round(b.y * k)}, 0, 0, $bmp.Size); $bmp.Save('${out.replace(/'/g, "''")}'); $g.Dispose(); $bmp.Dispose()`
        w.show()
        w.focus()
        w.moveTop()
        await new Promise((r) => setTimeout(r, 350))
        spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true })
        console.log('[shot]', s.screen)
      }
    } catch (e) {
      console.log('[script error]', (e as Error).message)
    }
  }
  ending = true
  if (process.env.ENSEMBLE_SCRIPT_EXIT !== '0') app.quit()
}

/**
 * Restarts the app into the demo team (on) or back into the real app (off). The demo is the same
 * program started with --demo: its own temp folder, no update checks, no summon key, no start-up entry,
 * and it never holds the single-instance lock, so it cannot wake or block the real app.
 */
function switchDemo(on: boolean): void {
  if (updateStatus?.state === 'installing') return
  updates?.stop()
  const args = process.argv.slice(1).filter((a) => a !== '--demo' && a !== '--hidden')
  app.relaunch({ args: on ? [...args, '--demo'] : args })
  quitting = true
  // Everything under way is stopped and on disk first; then exit rather than quit, so nothing
  // (a tray that keeps running, a close that hides, an update waiting to install) delays the restart.
  const done = (): void => app.exit(0)
  setTimeout(done, 4000)
  void (hub ? hub.dispose() : Promise.resolve()).catch(() => undefined).finally(done)
}

const filmJobs = new FilmJobs(scanFilm)
const estimates = new ReviewEstimator()
// The person's own browser, through the Ensemble extension. Made once the app is ready: the real bridge, a pretend
// one for the demo team, and none at all for a test run on real accounts (which must not open a port or pair).
let brave: BraveBridge | null = null
/** Pages and programs open beside the chat (src/main/preview). */
let previews: ReturnType<typeof startPreviews> | null = null
const BRAVE_OFF: BraveStatus = { state: 'off', port: 0, tabs: 0, agentTabs: 0, folder: '' }
function registerIpc(): void {
  const handlers: Record<string, (...args: never[]) => unknown> = {
    ...hub.engine.api,
    ...hub.nowRunning.api,
    // The list of wishes: made when first asked for.
    ...Object.fromEntries(KEY_METHODS.map((m) => [m, async (...a: never[]) => ((await hub.keys.part())[m] as (this: unknown, ...a: never[]) => unknown).call(await hub.keys.part(), ...a)])),
    ...Object.fromEntries(WISH_METHODS.map((m) => [m, (...a: never[]) => (hub.wishes[m] as (this: unknown, ...a: never[]) => unknown).call(hub.wishes, ...a)])),
    ...cortexApi({
      skills: hub.skills,
      vaultPath: () => hub.vaultInfo()?.path ?? null,
      stateDir: path.join(dataDir, 'cortex'),
      send: (channel, payload) => toWindow(channel, payload),
      find: (query, opts) => hub.vaultFind(query, opts),
      noted: (rel) => hub.vaultNoted(rel),
      // Diagnose: what the agents read in each chat, the chat index, and one capped model call.
      chatsDir: path.join(dataDir, 'chats'),
      chats: (query, limit) => hub.cortexChats(query, limit),
      ask: (system, prompt) => hub.cortexAsk(system, prompt),
      demo: DEMO,
      // Rewire: the vectors the index already has, and the lobes' phrases as vectors of the same model.
      engine: () => hub.vaultEngine(),
      embed: (texts) => hub.vaultEmbed(texts),
      // Time travel: which chat, study and teammate a note came from. A chat others are in, or were, is only called shared.
      time: {
        chat: (id) => {
          const c = hub.chats.get(id)
          return c ? { title: c.title, shared: !!c.shared || !!c.everShared || hub.rooms.list().some((r) => r.chatId === id), unsure: c.everShared === undefined } : null
        },
        // Changes the moment a chat is shared, renamed or deleted: an answer from before is not given again.
        stamp: () => JSON.stringify([[...hub.chats.values()].map((c) => [c.id, c.title, !!c.shared, c.everShared]), hub.rooms.list().map((r) => r.chatId)]),
        who: (id) => hub.accounts.get(id)?.name,
        studies: () => hub.studies.list().flatMap((s) => hub.studies.get(s.id) ?? []),
      },
    }),
    liveStudy: (id: string) => hub.studies.get(String(id)),
    liveStudySave: (id: string, makeLibrary?: boolean) => hub.studies.saveNote(id, makeLibrary === true),
    liveStudyUndo: (id: string) => hub.studies.undoNote(id),
    // Cortex in Claude Code and Claude Desktop. A test or demo run gets a home of its own, so it never
    // touches the real Claude config of the computer it runs on.
    ...connectApi(() => ({
      home: TESTING ? path.join(dataDir, 'claude-home') : os.homedir(),
      appData: TESTING ? path.join(dataDir, 'claude-home', 'AppData') : app.getPath('appData'),
      platform: process.platform,
      exe: process.execPath,
      script: path.join(import.meta.dirname, 'cortex-mcp.js'),
      dataDir,
    })),
    // The Operator's calls: main talks to its engine, the window never gets its port or token.
    ...(operatorHandlers(() => hub?.operator ?? null) as Record<string, (...args: never[]) => unknown>),
    bootstrap: () => ({ ...hub.bootstrap(), update: updateSaid() }),
    checkUpdates: () => beginUpdates?.()?.check(),
    switchDemo: (on: boolean) => switchDemo(!!on),
    updateSettings: (patch: Partial<Settings>) => {
      if (patch.theme) applyTheme(patch.theme)
      const next = hub.updateSettings(patch)
      if (patch.keepRunning !== undefined || patch.globalHotkey !== undefined || patch.launchAtLogin !== undefined) applyDesktop(next)
      return next
    },

    discoverAccounts: () => hub.accounts.discover(),
    setupStatus: () => hub.setupStatus(),
    installClaude: () => hub.installClaude(),
    addAccount: (input: Parameters<typeof hub.accounts.add>[0]) => hub.accounts.add(input),
    updateAccount: (id: string, patch: Parameters<typeof hub.updateAccount>[1]) => hub.updateAccount(id, patch),
    removeAccount: (id: string) => hub.removeAccount(id),
    refreshAccounts: (id?: string) => hub.accounts.refresh(id),
    refreshModels: (id: string) => hub.accounts.refreshModels(id),
    geminiAllowance: (id: string, again?: boolean) => hub.accounts.geminiAllowance(String(id), again === true),
    grokBot: () => hub.grokBot.status(),
    grokBotSave: (input: { url: string; key: string }) => hub.grokBot.save(input),
    grokBotForget: () => hub.grokBot.forget(),
    grokBotSend: (text: string) => hub.grokBot.send(text),
    grokBotOpen: async (text: string) => {
      const said = String(text || '').trim().slice(0, BOT_LINK_MAX)
      // The demo opens nothing outside itself.
      if (DEMO) return null
      if (!app.getApplicationNameForProtocol('grokbot://')) return { ok: false as const, message: 'Grok Bot is not installed on this computer.' }
      await shell.openExternal(botLink(said))
      return null
    },
    login: (id: string) => hub.accounts.login(id),
    submitLoginCode: (id: string, code: string) => hub.accounts.submitLoginCode(id, code),
    cancelLogin: (id: string) => hub.accounts.cancelLogin(id),
    logout: (id: string) => hub.accounts.logout(id),

    createChat: (input: { cwd?: string | null; title?: string; folderId?: string | null }) => hub.createChat(input || {}, { adopt: true }),
    createFolder: (name: string) => hub.createFolder(String(name || '')),
    updateFolder: (id: string, patch: Parameters<typeof hub.updateFolder>[1]) => hub.updateFolder(id, patch || {}),
    deleteFolder: (id: string) => hub.deleteFolder(id),
    importScan: () => hub.importScan(),
    importRun: (ids: string[], mode?: 'continue' | 'summary', file?: boolean) => hub.importRun(Array.isArray(ids) ? ids.map(String) : [], mode === 'summary' ? 'summary' : 'continue', file !== false),
    connectors: () => hub.connectorViews(),
    connectorsFound: () => hub.connectorsFound(),
    connectorSave: (input: Parameters<typeof hub.connectorSave>[0]) => hub.connectorSave(input),
    connectorRemove: (id: string) => hub.connectorRemove(String(id)),
    connectorTest: (id: string) => hub.connectorTest(String(id)),
    connectorSignIn: (id: string) => hub.connectorSignIn(String(id)),
    connectorCancelSignIn: () => hub.connectors.cancelSignIn(),
    connectorSignOut: (id: string) => hub.connectorSignOut(String(id)),
    browserSites: async () => {
      const ses = session.fromPartition('persist:ensemble-browser')
      const count = new Map<string, number>()
      for (const c of await ses.cookies.get({})) {
        const site = (c.domain || '').replace(/^\./, '').replace(/^www\./, '')
        if (site) count.set(site, (count.get(site) || 0) + 1)
      }
      return [...count].map(([site, cookies]) => ({ site, cookies })).sort((a, b) => a.site.localeCompare(b.site))
    },
    browserForget: async (site: string) => {
      const ses = session.fromPartition('persist:ensemble-browser')
      const s = String(site || '').toLowerCase()
      for (const c of await ses.cookies.get({})) {
        const d = (c.domain || '').replace(/^\./, '').replace(/^www\./, '').toLowerCase()
        if (d !== s) continue
        const url = `http${c.secure ? 's' : ''}://${(c.domain || '').replace(/^\./, '')}${c.path || '/'}`
        await ses.cookies.remove(url, c.name).catch(() => undefined)
      }
    },
    learning: () => hub.learning.list(),
    resetLearning: () => hub.resetLearning(),
    tuned: () => hub.tuner.lines(),
    forgetTuned: (id: string) => hub.tuner.forget(String(id)),
    paceFor: (ask: Parameters<typeof hub.paceFor>[0]) => hub.paceFor(ask),
    roomFor: (chatId: string | null, leadId?: string | null) => hub.roomFor(chatId, leadId),
    waysFor: (chatId: string | null, cwd: string | null) => hub.waysFor(chatId, cwd),
    paceKnown: () => hub.pace.log.count,
    removeAgent: (chatId: string, agentId: string) => hub.removeAgent(chatId, agentId).then(() => undefined),
    openChat: (id: string, first?: string) => {
      const about = hub.aboutChat(id)
      hub.knowProject(about.chat, hub.lead(about.chat))
      return parts.begin(about, first)
    },
    openChatPart: (key: string) => parts.next(key),
    checkActivity: (chatId: string, accountId: string, includeSettled?: boolean) => hub.checkActivity(chatId, accountId, includeSettled === true),
    updateChat: (id: string, patch: Parameters<typeof hub.updateChat>[1]) => {
      const chat = hub.updateChat(id, patch)
      // The person's own press in the window is the one thing that gives a running job more access.
      if (patch.permission !== undefined) hub.engine.raised(chat.id)
      return chat
    },
    deleteChat: (id: string) => hub.deleteChat(id),
    searchChats: (q: string) => hub.search(q),
    findOpen: (own: OwnDoc[], chatId?: string | null) => hub.finds.open(Array.isArray(own) ? own : [], chatId),
    findAll: (typed: string, chatId?: string | null) => hub.finds.ask(String(typed || ''), chatId),
    usageLedger: async (days?: number) => hub.usageLedger(typeof days === 'number' ? days : 90),
    // What everything cost (src/main/spend.ts).
    usageSpend: async (opts?: { days?: number | 'all' }) => hub.spend.report(spendOptions(opts)),
    // Steps decided for the user at Full access (src/main/fullaccess.ts).
    approvedForYou: async (limit?: number) => hub.fullAccess.recent(typeof limit === 'number' ? limit : 60),
    usageSpendCsv: async (opts?: { days?: number | 'all' }) => hub.spend.csv(spendOptions(opts)),
    usageSpendSave: async (opts?: { days?: number | 'all' }): Promise<{ path: string } | null> => {
      if (!win) return null
      const r = await dialog.showSaveDialog(win, {
        title: 'Save what the team has used',
        defaultPath: path.join(app.getPath('documents'), `ensemble-spend-${new Date().toISOString().slice(0, 10)}.csv`),
        filters: [{ name: 'CSV', extensions: ['csv'] }],
      })
      if (r.canceled || !r.filePath) return null
      // A byte-order mark, so a spreadsheet opens the names in it as UTF-8.
      fs.writeFileSync(r.filePath, `﻿${hub.spend.csv(spendOptions(opts))}`, 'utf8')
      return { path: r.filePath }
    },
    usageSpendHistory: async (action: 'read' | 'cancel') => hub.spend.history(action === 'cancel' ? 'cancel' : 'read'),

    setChatLead: async (id: string, accountId: string, retry?: boolean) => {
      const chat = await hub.setChatLead(id, accountId, !!retry)
      // Their own press: whoever they put in charge may work on the job that runs.
      hub.engine.raised(chat.id, accountId)
      return chat
    },
    setYouDecide: (id: string, on: boolean) => hub.setYouDecide(String(id), on === true),
    dequeue: async (chatId: string, accountId: string, itemId: string) => hub.takeBack(String(chatId), String(accountId), String(itemId)),
    sendNow: async (chatId: string, accountId: string, itemId: string, allowStop?: boolean) => hub.sendNow(String(chatId), String(accountId), String(itemId), allowStop === true),
    remoteInfo: async () => hub.remote.info(),
    remotePair: async () => hub.remote.pair(),
    remoteRemove: async (deviceId: string) => hub.remote.remove(String(deviceId)),
    remoteReach: async () => hub.remote.reach(),
    remoteReachSet: async (patch: RemoteReachPatch) => hub.remote.setReach(patch && typeof patch === 'object' ? patch : {}),
    remoteTailscaleCert: async () => hub.remote.tailscaleCert(),
    roomInfo: async (chatId: string) => hub.rooms.info(String(chatId)),
    roomShare: async (chatId: string, myName: string, projectName?: string) => hub.rooms.share(String(chatId), String(myName || ''), projectName ? String(projectName) : undefined),
    roomJoin: async (code: string, myName: string) => hub.rooms.join(String(code || ''), String(myName || '')),
    roomRemove: async (chatId: string, memberId: string) => hub.rooms.removeMember(String(chatId), String(memberId)),
    roomStop: async (chatId: string) => hub.rooms.stop(String(chatId)),
    roomLeave: async (chatId: string) => hub.rooms.leave(String(chatId)),
    roomNote: async (chatId: string, title: string, body: string) => hub.rooms.addNote(String(chatId), { title: String(title || ''), body: String(body || '') }),
    space: async (what: string, ...args: unknown[]) => {
      if (!DUO_CALLS.includes(what as never)) throw new Error('Unknown call.')
      // A project that arrives goes beside the person's other projects, unless they chose a place.
      if (what === 'join') args[1] = { into: TESTING ? path.join(dataDir, 'Documents') : app.getPath('documents'), ...(args[1] as object) }
      return (hub.duo.calls[what as keyof DuoCalls] as (...a: unknown[]) => Promise<unknown>)(...args)
    },
    trace: (chatId: string, q?: Parameters<typeof hub.trace>[1]) => hub.trace(String(chatId), q),
    evidence: (chatId: string, ref: Parameters<typeof hub.evidence>[1]) => hub.evidence(String(chatId), ref),
    unattendedToday: () => hub.guard.today(),
    tracePath: async (chatId: string) => hub.tracePath(String(chatId)),
    steer: async (req: Parameters<typeof hub.steer>[0]) => hub.steer(req?.marks ? await hub.results.marked(req) : req),
    resumeChat: (id: string) => hub.resumeChat(id).then(() => undefined),
    dismissRecovery: (id: string) => hub.dismissRecovery(id),
    homeFacts: (cwd: string, recent?: string[]) => hub.next.home(String(cwd || ''), Array.isArray(recent) ? recent.map(String).slice(0, 12) : []),
    things: (ids?: string[]) => hub.things.of(Array.isArray(ids) ? ids.map(String) : undefined),
    dismissNextStep: (id: string) => hub.next.dismiss(String(id || '')),
    resumeClips: async (chatId: string, noticeId: string, clips?: number[]) => hub.resumeClips(String(chatId), String(noticeId), Array.isArray(clips) ? clips.filter((n) => Number.isInteger(n)).slice(0, 64) : undefined),
    olderClips: async (chatId: string, noticeId: string) => hub.olderClips(String(chatId), String(noticeId)),
    repairNow: async (chatId: string) => hub.repairs.now(String(chatId)),
    reuseClips: async (chatId: string, accountId: string, itemId: string) => hub.reuseClips(String(chatId), String(accountId), String(itemId)),
    folderChanges: (id: string) => hub.folderChanges(id),
    folderProbe: (dir: string | null) => folderProbe(dir),
    // Demo and test runs never write into the person's real Documents, nor list the projects of the real home.
    firstFolders: () => firstFolders(homeToList(TESTING, dataDir, os.homedir()), TESTING ? path.join(dataDir, 'Documents') : app.getPath('documents')),
    makeFirstFolder: async () => makeAppFolder(os.homedir(), TESTING ? path.join(dataDir, 'Documents') : app.getPath('documents')),
    fileDiff: (id: string, rel: string) => hub.fileDiff(id, rel),
    previewDeliverable: (id: string, rel: string) => hub.previewDeliverable(id, rel),
    openDoc: (id: string, href: string, words: string) => hub.openDoc(String(id), String(href), String(words || '')),
    saveDeliverableCopy: async (id: string, folder: string, name: string, text: string) => {
      const file = await savePreviewCopy(name, text, async (filename, ext) => {
        if (!win) return null
        const cwd = hub.chats.get(id)?.cwd
        const r = await dialog.showSaveDialog(win, {
          title: 'Save a new copy',
          defaultPath: path.join(cwd && cwd === folder ? cwd : app.getPath('documents'), filename),
          filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
          buttonLabel: 'Save copy',
        })
        return r.canceled ? null : r.filePath ?? null
      })
      if (!file) return null
      // Saving elsewhere is allowed. Only copies under this project's root can be reopened here.
      if (hub.chats.get(id)?.cwd === folder) {
        const root = await hub.previewRoot(id).catch(() => null)
        if (root && hub.chats.get(id)?.cwd === folder) {
          const rel = path.relative(root, file)
          if (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))
            return { file, relative: rel.split(path.sep).join('/') }
        }
      }
      return { file }
    },
    videoCapability: (id: string) => hub.videoCapability(id),
    previewPlacement: (id: string) => hub.previewPlacement(id),
    ...previewHandlers(() => hub.results),
    side: (chatId: string) => hub.side.thread(String(chatId)),
    sidePrepare: (chatId: string) => hub.side.prepare(String(chatId)),
    figuresRead: (chatId: string, source: string) => hub.figures.read(String(chatId), String(source || '')),
    figuresAge: (chatId: string, file: string) => hub.figures.age(String(chatId), String(file || '')),
    forkPick: (chatId: string, itemId: string, option: number) => hub.forks.pick(chatId, itemId, option),
    forkPage: (chatId: string, itemId: string, option: number) => hub.forks.page(chatId, itemId, option),
    sideAsk: (chatId: string, question: string) => hub.side.ask(String(chatId), String(question || '')),
    sideStop: (chatId: string, id?: string) => hub.side.stop(String(chatId), id ? String(id) : undefined),
    sideClear: (chatId: string) => hub.side.clear(String(chatId)),
    sideTold: (chatId: string, id: string) => hub.side.passedOn(String(chatId), String(id)),
    clipSizes: (paths: string[]) => clipSizes(paths),
    estimateClips: (id: string, paths: string[]) => estimates.start(id, paths),
    cancelEstimate: (id: string) => estimates.cancel(id),
    soundReach: async (id: string, model?: string) => hub.soundReach(String(id), typeof model === 'string' ? model : undefined),
    rewind: (chatId: string, accountId: string, turnId: string, apply: boolean, previewId?: string) =>
      hub.rewind(chatId, accountId, turnId, !!apply, apply ? previewId || '' : undefined),
    listImages: () => hub.listImages(),
    outboxView: () => hub.outbox.view(),
    outboxSend: (presses: Parameters<typeof hub.outbox.send>[0]) => hub.outbox.send(presses),
    outboxDrop: (ids: string[]) => hub.outbox.drop(Array.isArray(ids) ? ids.map(String) : []),
    outboxAllow: (press: Parameters<typeof hub.outbox.allow>[0]) => hub.outbox.allow(press),
    outboxForbid: (service: string, tool: string, accountId?: string, what?: string) => hub.outbox.forbid(String(service), String(tool), typeof accountId === 'string' ? accountId : undefined, typeof what === 'string' ? what : undefined),
    outboxClear: () => hub.outbox.clear(),
    keptList: (chatId?: string) => hub.kept.view(chatId ? String(chatId) : undefined),
    keptBack: (id: string) => hub.kept.putBack(String(id)),
    wayBack: (cwd: string) => hub.wayBack(String(cwd)),
    undoList: (chatId: string) => hub.undo.list(String(chatId)),
    undoPreview: (chatId: string, reqId: string) => hub.undo.preview(String(chatId), String(reqId)),
    undoDiff: (chatId: string, reqId: string, file: string) => hub.undo.diff(String(chatId), String(reqId), String(file)),
    undoApply: (chatId: string, reqId: string, paths: string[]) => hub.undoApply(String(chatId), String(reqId), Array.isArray(paths) ? paths.map(String) : [], 'undo'),
    undoRedo: (chatId: string, reqId: string) => hub.undoApply(String(chatId), String(reqId), null, 'redo'),
    whyLine: (chatId: string, file: string, at: Parameters<typeof hub.whyLine>[2]) => hub.whyLine(String(chatId), String(file), 'text' in at ? { text: String(at.text).slice(0, 2000) } : { line: Number(at.line) || 1, col: Number(at.col) || 0 }),
    timeLine: (chatId: string) => hub.timeLine(String(chatId)),
    joinedLook: async (chatId: string, id: string) => (await import('./joins/log')).joinsOf(hub.dataDir, String(chatId)).find((j) => j.id === String(id)) || null,
    timePlan: (chatId: string, moment: string) => hub.undo.plan(String(chatId), String(moment)),
    timeGo: (chatId: string, moment: string, maybe: boolean) => hub.timeGo(String(chatId), String(moment), maybe === true),
    timeThing: (chatId: string, moment: string, shownId: string) => thingThen(hub.undo, hub.results, String(chatId), String(moment), String(shownId)),
    timeText: (chatId: string, moment: string, file: string) => textThen(hub.undo, String(chatId), String(moment), String(file)),
    timeDiffer: (chatId: string, then: string[], now: string, shownId: string, size: { w: number; h: number }) => import('./differ').then((m) => m.timeDiffer(hub.undo, hub.results, String(chatId), Array.isArray(then) ? then.map(String) : [], String(now || ''), String(shownId), { w: Number(size?.w) || 1100, h: Number(size?.h) || 800 })),

    screenWatch: (key: string, on: boolean, full?: boolean) => hub.screenWatch(String(key), !!on, !!full),
    screenInput: (chatId: string, accountId: string, input: ScreenInput) => hub.screenInput(chatId, accountId, input),
    screenGo: (chatId: string, accountId: string, to: string) => hub.screenGo(chatId, accountId, String(to)),
    screenOpen: (chatId: string, accountId: string, url?: string) => hub.screenOpen(chatId, accountId, url),
    screenClose: (chatId: string, accountId: string) => hub.screenClose(chatId, accountId),

    vaultList: () => hub.vaultList(),
    createVault: () => hub.createVault(),
    vaultSearch: (q: string) => hub.vaultSearch(String(q || '')),
    vaultRead: (ref: string) => hub.vaultRead(String(ref || '')),
    vaultOpen: async (ref: string) => {
      const file = hub.vaultPathOf(String(ref || ''))
      if (!file) return
      // Obsidian opens the note in place when it is installed; otherwise the file's own app does.
      try {
        await shell.openExternal(`obsidian://open?path=${encodeURIComponent(file)}`)
      } catch {
        await shell.openPath(file)
      }
    },
    saveImage: (bytes: ArrayBuffer, mime: string) => hub.saveImage(bytes, mime),
    saveText: (text: string) => saveText(hub.dataDir, String(text || '')),
    fileNames: (cwd: string) => fileNames(String(cwd || '')),
    exportChat: async (id: string): Promise<string | null> => {
      if (!win) return null
      const chat = hub.chats.get(id)
      if (!chat) return null
      const safe = chat.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'chat'
      const r = await dialog.showSaveDialog(win, {
        title: 'Save this chat',
        defaultPath: path.join(app.getPath('documents'), `${safe}.md`),
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      })
      if (r.canceled || !r.filePath) return null
      fs.writeFileSync(r.filePath, hub.chatMarkdown(id), 'utf8')
      return r.filePath
    },

    send: async (req: Parameters<typeof hub.send>[0]) => hub.send(req?.marks ? await hub.results.marked(req) : req),
    // No chat yet: the program is started for the one Send will make (hub prepareNew).
    prepareChat: (chatId: string, to: string, draft: string, fresh?: { cwd?: string | null; folderId?: string | null }) =>
      chatId ? hub.prepare(String(chatId), String(to), String(draft || ''))
        : hub.prepareNew({ cwd: fresh?.cwd ? String(fresh.cwd) : null, folderId: fresh?.folderId ? String(fresh.folderId) : null }, String(to), String(draft || '')),
    stop: (chatId: string, accountId?: string) => hub.stop(chatId, accountId),
    setGoal: (chatId: string, input: Parameters<typeof hub.setGoal>[1]) => hub.setGoal(chatId, input || null),
    goalAction: (chatId: string, action: Parameters<typeof hub.goalAction>[1]) => hub.goalAction(chatId, action),
    addLoop: (chatId: string, input: Parameters<typeof hub.addLoop>[1]) => hub.addLoop(chatId, input),
    updateLoop: (chatId: string, loopId: string, patch: Parameters<typeof hub.updateLoop>[2]) => hub.updateLoop(chatId, loopId, patch),
    removeLoop: (chatId: string, loopId: string) => hub.removeLoop(chatId, loopId),
    runLoop: (chatId: string, loopId: string) => hub.runLoop(chatId, loopId),
    enhance: (text: string, chatId?: string | null) => hub.enhance(String(text || ''), chatId || null),
    setUltra: (chatId: string, on: boolean) => hub.setUltra(chatId, !!on),
    // Task worktrees: each coding task's own checkout, reviewed and merged from the window (src/main/worktrees.ts).
    setChatWorktrees: (chatId: string, on: boolean) => hub.setChatWorktrees(String(chatId), !!on),
    setPace: (chatId: string, pace: 'fast' | 'fastest' | null) => hub.setPace(String(chatId), pace),
    setTimeBox: (chatId: string, minutes: number | null) => hub.setTimeBox(String(chatId), minutes === null ? null : Number(minutes)),
    worktreeReview: (chatId: string, taskId: string) => hub.worktreeReview(String(chatId), String(taskId)),
    worktreeDiff: (chatId: string, taskId: string, rel: string, stamp?: string) => hub.worktreeDiff(String(chatId), String(taskId), String(rel || ''), stamp),
    worktreeMerge: (chatId: string, taskId: string, stamp?: string) => hub.worktreeMerge(String(chatId), String(taskId), stamp),
    worktreeChanges: (chatId: string, taskId: string, feedback: string) => hub.worktreeChanges(String(chatId), String(taskId), String(feedback || '')),
    worktreeLoss: (chatId: string, taskId: string) => hub.worktreeLoss(String(chatId), String(taskId)),
    worktreeDiscard: (chatId: string, taskId: string, stamp?: string) => hub.worktreeDiscard(String(chatId), String(taskId), typeof stamp === 'string' ? stamp : undefined),
    worktreeSummary: () => hub.worktreeSummary(),
    newProject: (words: string, make: boolean) => hub.newProject(String(words), make === true),
    storageView: (again?: boolean) => hub.disk.view(again === true),
    storageLine: async () => hub.disk.line(),
    storageClean: (id: string) => hub.disk.clean(String(id)),
    storageAlways: async (id: string, on: boolean) => hub.disk.always(String(id), on === true),
    storageTrash: (id: string) => hub.disk.trash(String(id)),
    storageMove: (id: string, drive: string) => hub.disk.moveTo(String(id), String(drive)),
    recordsView: async (again?: boolean) => (await hub.records()).view(again === true),
    recordsPack: async () => (await hub.records()).pack(),
    recordsUnpack: async () => (await hub.records()).unpackAll(),
    recordsDays: async (days: number) => (await hub.records()).setDays(Number(days)),
    workCopies: async (refresh?: boolean) => hub.copies.show(refresh === true),
    cleanWorkCopies: (only?: string[]) => hub.copies.clean('button', Array.isArray(only) ? only.map(String) : undefined),
    bringBackCopy: (id: string, anew?: boolean) => hub.copies.back(String(id), anew === true),
    deleteSetAside: (ids: string[]) => hub.copies.drop(Array.isArray(ids) ? ids.map(String) : []),
    workCopiesOffer: async () => hub.copies.offer(),
    workCopiesAnswered: async () => hub.copies.answered(),
    githubList: (q: { cwd?: string | null; address?: string | null }) => github.list({ cwd: q?.cwd ? String(q.cwd) : null, address: q?.address ? String(q.address) : null }),
    // Watches and the inbox. The window speaks for the user: a watch saved here is the user's own.
    buttons: () => hub.buttons.list(),
    keepButton: (o: { chatId: string; accountId: string; turnId: string; replaces?: string }) => hub.keepButton(o),
    checkButton: (id: string, inputs: Record<string, string>) => hub.buttons.check(String(id), inputs || {}),
    runButton: (id: string, inputs: Record<string, string>) => hub.buttons.run(String(id), inputs || {}),
    stopButton: (id: string) => hub.buttons.stop(String(id)),
    handButton: (id: string, runId: string) => hub.buttons.handOver(String(id), String(runId)) ?? null,
    buttonSteps: (id: string) => hub.buttons.steps(String(id)),
    renameButton: (id: string, name: string) => hub.buttons.rename(String(id), String(name)),
    removeButton: (id: string) => hub.buttons.remove(String(id)),
    stays: () => hub.stay.list(),
    stayOffer: (o: { chatId: string; turnId: string; made: string[] }) => hub.stayOffer(o),
    keepCurrent: (o: { chatId: string; accountId: string; turnId: string; made: string[] }) => hub.keepCurrent(o),
    checkStay: (id: string) => hub.stay.check(String(id)),
    repairStay: (id: string) => hub.stay.repair(String(id)),
    removeStay: (id: string) => hub.stay.remove(String(id)),
    watches: () => hub.watches.list(),
    saveWatch: (input: Parameters<typeof hub.watches.saveWatch>[0]) => hub.watches.saveWatch(input, 'user'),
    removeWatch: (id: string) => hub.watches.remove(String(id)),
    runWatch: (id: string) => hub.watches.runNow(String(id)),
    inbox: () => hub.watches.inbox(),
    moveMessage: (chatId, accountId, itemId, to) => hub.moveMessage(chatId, accountId, itemId, to),
    openMoves: () => hub.openMoves(),
    settleMoves: (ids: string[], how: 'placed' | 'kept' | 'gone') => {
      hub.moves.settle(Array.isArray(ids) ? ids.map(String) : [], how === 'placed' || how === 'kept' ? how : 'gone')
      // The window's own storage is written out some seconds later by itself. Asked for now, there is less to put right after a crash.
      if (how === 'placed') void session.defaultSession.flushStorageData()
    },
    awayOffer: () => hub.away.current(),
    awayDigest: (scope) => hub.away.digest(scope === 'day' ? 'day' : 'last'),
    awayAnswered: (id) => hub.away.answered(String(id)),
    markInbox: (id: string, patch: { read?: boolean; done?: boolean }) => hub.watches.mark(String(id), { read: patch?.read, done: patch?.done }),
    githubItem: (q: { repo: string; kind: 'issue' | 'pull' | 'run'; number: number }) => github.item({ repo: String(q?.repo || ''), kind: q?.kind === 'pull' || q?.kind === 'run' ? q.kind : 'issue', number: Number(q?.number) }),
    respondPermission: (id: string, decision: Parameters<typeof hub.respondPermission>[1], note?: string) => hub.respondPermission(id, decision, note),
    respondSocial: (id: string, approve: boolean) => hub.respondSocial(String(id), approve === true),
    // Your browser (the Ensemble extension). Changes of status reach the window as the hub's 'brave' event.
    braveStatus: () => brave?.status() ?? BRAVE_OFF,
    bravePair: () => {
      if (!brave) throw new Error('Your browser cannot be connected in a test run.')
      return brave.pair()
    },
    braveUnpair: () => {
      brave?.unpair()
      return brave?.status() ?? BRAVE_OFF
    },
    // The folder is what the person picks in the browser ("Load unpacked"), so it is shown selected, not opened.
    braveOpenFolder: () => {
      if (brave && exists(brave.folder)) shell.showItemInFolder(brave.folder)
    },
    respondQuestion: (id: string, answers: Record<string, string> | null) => hub.respondQuestion(id, answers),
    respondParallel: (id: string, count: number) => hub.respondParallel(String(id), count),
    cancelTask: (chatId: string, id: string) => hub.cancelTask(chatId, id, true).then(() => undefined),

    saveMemory: (note: { id?: string; title: string; body: string; kind?: 'preference' | 'fact' | 'decision' | 'lesson'; scope?: string | null }) =>
      hub.memory.save({ id: note?.id, title: String(note?.title || ''), body: String(note?.body || ''), kind: note?.kind, scope: note?.scope ?? null, trust: 'user', source: { by: 'you', at: Date.now() } }, 'you'),
    deleteMemory: (id: string) => void hub.memory.delete(String(id)),
    forgetMemory: (id: string) => hub.forgetMemory(String(id)),
    undoMemory: (id: string) => hub.undoMemory(String(id)),
    decideMemory: (id: string, yes: boolean) => hub.decideMemory(String(id), !!yes),
    toldMemory: (ids: string[]) => hub.memory.told((Array.isArray(ids) ? ids : []).map(String)),
    memoryCore: (chatId?: string | null) => hub.memoryCore(chatId ? String(chatId) : null),
    reviewMemory: (chatId: string) => hub.reviewMemory(String(chatId)),
    skillText: async (name: string, which?: 'use' | 'proposed') => hub.skills.text(String(name), which === 'proposed' ? 'proposed' : 'use'),
    skillSet: async (name: string, on: boolean) => hub.skills.setEnabled(String(name), !!on),
    skillRemove: async (name: string) => hub.skills.remove(String(name)),
    skillVersions: async (name: string) => hub.skills.versions(String(name)),
    skillRestore: async (name: string, n: number) => hub.skills.restore(String(name), Number(n)),
    skillProblems: async () => hub.skills.problemLines(),

    pickFolder: async () => {
      if (!win) return null
      const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a project folder' })
      return r.canceled ? null : r.filePaths[0]
    },
    scanFilm: (path: string, id: string) => filmJobs.start(path, id),
    cancelFilmScan: (id: string) => filmJobs.cancel(id),
    saveFilmProject: async (idea: unknown) => {
      if (!win) return null
      const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Choose where to create a new film folder' })
      return r.canceled || !r.filePaths.length ? null : saveFilmProject(r.filePaths[0], idea)
    },
    pickFiles: async (): Promise<Attachment[]> => {
      if (!win) return []
      const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], title: 'Attach files' })
      if (r.canceled) return []
      return r.filePaths.map((p) => ({ path: p, name: path.basename(p), kind: IMAGE_EXT.test(p) ? 'image' : 'file' }))
    },
    openPath: async (p: string) => {
      if (exists(p)) await shell.openPath(p)
    },
    openLocal: (p: string, how: 'open' | 'copy') => openLocal(String(p || ''), how === 'copy' ? 'copy' : 'open', { openPath: async (x) => (HIDDEN ? (console.log('[script]', `opened outside: ${x}`), '') : shell.openPath(x)), showItemInFolder: (x) => (HIDDEN ? console.log('[script]', `shown in its folder: ${x}`) : shell.showItemInFolder(x)), writeText: (t) => clipboard.writeText(t) }),
    showInFolder: (p: string) => {
      if (exists(p)) shell.showItemInFolder(p)
    },
    copyImage: async (p: string) => {
      const img = exists(p) ? nativeImage.createFromPath(p) : null
      if (!img || img.isEmpty()) throw new Error('That picture cannot be copied.')
      await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' }) })])
    },
    dimWindowButtons: (on: boolean) => {
      dimmed = on === true
      drawWindowButtons()
    },
    presentLaunch: (active: boolean) => presentScene(active === true),
    installUpdate: (when?: 'now' | 'quiet' | 'stay') => {
      if (when === 'quiet') return void (updateStatus?.state === 'ready' && quietRestart.ask())
      quietRestart.forget()
      return when === 'stay' ? undefined : updates?.install()
    },
    openExternal: async (url: string) => {
      if (/^https?:\/\//.test(url)) await shell.openExternal(url)
    },

    // Bring your knowledge to Cortex: detect, preview, transfer, update, verify, report, and the "should we ask?" signal.
    ...cortexImportApi({
      settings: () => hub.settings,
      updateSettings: (patch) => hub.updateSettings(patch),
      send: (channel, payload) => toWindow(channel, payload),
      pickFolder: async () => {
        if (!win) return null
        const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a folder for your notes' })
        return r.canceled ? null : r.filePaths[0]
      },
      // Build the words-only index of the new library now, so it opens fast later. Never fails the transfer.
      afterImport: async ({ destination, progress }) => {
        if (DEMO || TESTING) return
        const v = new Vault(destination, { dataDir, semantic: false, onState: (st) => progress(st.vectors ?? 0, st.total ?? 0, 'Building the search index') })
        try {
          await v.warm()
        } catch {
          /* the library is copied and checked; the index is rebuilt when it is opened */
        } finally {
          v.dispose()
        }
      },
    }),
  }

  ipcMain.handle('ensemble', async (_e, method: string, ...args: unknown[]) => {
    if (PREVIEW_CALLS.has(method) && (!win || _e.senderFrame !== win.webContents.mainFrame)) throw new Error('Use the main window for this action.')
    if (['estimateClips', 'cancelEstimate', 'scanFilm', 'cancelFilmScan', 'saveFilmProject', 'previewDeliverable', 'openDoc', 'saveDeliverableCopy'].includes(method) &&
        (!win || _e.sender !== win.webContents || _e.senderFrame !== win.webContents.mainFrame)) throw new Error('Use the main window for this action.')
    const fn = handlers[method]
    // A press that sends counts only in the app's own window: never from a page shown inside it.
    if (/^outbox(?!View)/.test(method) && (!win || _e.senderFrame !== win.webContents.mainFrame)) throw new Error('Use the main window for this action.')
    if (!fn) throw new Error(`Unknown method ${method}`)
    return await fn(...(args as never[]))
  })
}

/** What a picture is by its first bytes. Not one of these: undefined. */
function pictureType(b: Uint8Array): string | undefined {
  const head = String.fromCharCode(...b.subarray(0, 12))
  return head.startsWith('\xff\xd8') ? 'image/jpeg' : head.startsWith('\x89PNG') ? 'image/png' : head.startsWith('GIF8') ? 'image/gif' : head.startsWith('BM') ? 'image/bmp' : /^RIFF[^]{4}WEBP/.test(head) ? 'image/webp' : undefined
}
function mimeOfMedia(p: string): string {
  const ext = path.extname(p).toLowerCase().slice(1)
  const map: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', opus: 'audio/ogg', weba: 'audio/webm', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', ogv: 'video/ogg' }
  return map[ext] || 'application/octet-stream'
}

/**
 * Updates come from the project's GitHub releases. A new version is downloaded in the
 * background and installed the next time Ensemble closes, so it never restarts in the middle
 * of the team's work; the window offers a restart for whoever wants it sooner.
 */
let updates: ReturnType<typeof startUpdateChecks> | undefined
/** Starts the checks, once. They begin a moment after the window: their library takes a while to read, and the first look for a new version is 20 seconds away anyway. */
let beginUpdates: (() => typeof updates) | undefined
let updateStatus: UpdateStatus | undefined
/** What the window is told of it: with what a restart at the next quiet moment waits for. */
let updateWait: UpdateWait | null = null
const updateSaid = (): UpdateStatus | undefined => (updateStatus?.state === 'ready' && updateWait ? { ...updateStatus, wait: updateWait } : updateStatus)
/** "When the team is done" (update-quiet.ts). */
const quietRestart = new QuietRestart({
  now: () => ({ ...hub.underWayNow(), idle: powerMonitor.getSystemIdleTime() * 1000 }),
  ready: () => updateStatus?.state === 'ready',
  restart: () => {
    note('update', 'nothing is at work: restarting into the new version, as asked')
    return updates?.install()
  },
  show: (wait) => {
    updateWait = wait
    const said = updateSaid()
    if (said) send({ type: 'update', ...said })
  },
  log: (error) => note('update', error),
})
/** Whether this start has told the installer that it opened. */
let settled = false

function startUpdates(): void {
  const policy = updatePolicy(process.platform, UPDATE_PUBLIC_KEY, MAC_SELF_UPDATE)
  if (!app.isPackaged || TESTING || DEMO || process.env.ENSEMBLE_NO_UPDATES === '1' || !policy.run) {
    updateStatus = process.platform === 'darwin' && !policy.run
      ? { state: 'unavailable', macInstaller: macInstaller(process.arch, app.runningUnderARM64Translation) }
      : { state: 'unavailable' }
    send({ type: 'update', ...updateStatus })
    return
  }
  note('update', policy.log)
  const held = INSTALLED ? new HeldBack(path.join(dataDir, 'update-held.json'), app.getVersion(), process.argv,
    // Beside the updater's own files, where the installer keeps its log.
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ensemble-updater', 'not-installed.txt') : undefined) : undefined
  if (held?.news) {
    note('update', `${held.news.version} ${held.news.why === 'undone' ? 'did not open and was taken back' : `was not installed: ${held.news.why}`}`)
    updateStatus = { state: 'failed', reason: held.news.why, version: held.news.version }
    send({ type: 'update', ...updateStatus })
  }
  // What an earlier update left beside the app, before the next one is put there.
  const tidied = INSTALLED ? tidy(INSTALLED, app.getVersion(), 'next', originalFs).catch((error) => note('update', error)) : undefined
  // Windows: the installer unpacks in %TEMP% and beside Ensemble.exe; both drives need room (updates.ts).
  const room = async (file: string | undefined): Promise<UpdateRoom | null> => {
    // An installer that cannot be found is judged at about 7.0.0's size (380 MB), not as nothing.
    const size = (file ? await fs.promises.stat(file).then(s => s.size, () => 0) : 0) || 400e6
    const drives = await Promise.all([path.dirname(process.execPath), os.tmpdir()].map(async place => {
      const s = await fs.promises.statfs(place)
      return { drive: path.parse(place).root, free: s.bavail * s.bsize }
    }))
    return roomShort(size, drives)
  }
  beginUpdates = () => updates ??= startUpdateChecks(updaterSdk().autoUpdater, {
    createToken: () => new (updaterSdk().CancellationToken)(),
    prepareInstall: async () => {
      await stopOperator()
      if (operatorRunning()) throw new Error('Operator shutdown is still in progress')
      hub.flushBeforeUpdate()
    },
    verify: policy.verify ? info => checkDownloaded(UPDATE_PUBLIC_KEY, info) : undefined,
    ready: INSTALLED ? async info => {
      await tidied
      let free = (): void => {}
      return makeReady({
        installer: info.downloadedFile, version: info.version, dir: INSTALLED,
        room: () => withRoom((hub as { storage?: RoomKeeper }).storage, () => room(info.downloadedFile), `getting Ensemble ${info.version} ready`, room => { free = room }), log: what => note('update', what),
        fs: originalFs, argv: process.argv,
      }).finally(() => free())
    } : undefined,
    held,
    room: process.platform === 'win32' ? room : undefined,
    log: error => note('update', error),
    current: () => send({ type: 'toast', level: 'info', text: 'Ensemble ' + app.getVersion() + ' is up to date.' }),
    show: status => {
      updateStatus = status
      // A look at the feed in between, or a newer version on its way, leaves the person's wish as it is.
      if (status.state === 'failed' || status.state === 'installing') quietRestart.forget()
      send({ type: 'update', ...updateSaid()! })
    },
  })
  // On a clock of its own, whatever becomes of the window: a version whose window is broken must still find the next one.
  setTimeout(() => { if (!quitting) beginUpdates?.() }, 1500)
}

/** The top of a picture, in the shape Windows gives to the picture of a notice, as a file of its own. '' where that cannot be made. */
function noticePicture(look: string): string {
  try {
    const whole = nativeImage.createFromPath(look)
    if (whole.isEmpty()) return ''
    const { width, height } = whole.getSize()
    const tall = Math.min(height, Math.round(width * (180 / 364)))
    const file = path.join(app.getPath('temp'), `ensemble-notice-${process.pid}.png`)
    fs.writeFileSync(file, whole.crop({ x: 0, y: 0, width, height: tall }).resize({ width: Math.min(width, 728), quality: 'good' }).toPNG())
    return file
  } catch {
    return ''
  }
}

function notify(title: string, body: string, target: { chatId: string; accountId?: string }, more: { look?: string; done?: boolean } = {}): void {
  if (quick.told(target.chatId)) return
  if (!Notification.isSupported() || HIDDEN) return
  // Our own soft sound, played by the window, in place of the system's; with sounds off the notice is silent.
  const soft = !!win && !win.isDestroyed()
  if (soft && hub.settings.sounds !== false) win!.webContents.send('chime', more.done ? 'done' : chimeFor(title))
  const show = (picture: string): void => {
    const n = new Notification({ title, body, silent: soft || hub.settings.sounds === false, ...(!picture ? {} : process.platform === 'darwin' ? { icon: picture } : { toastXml: toastXml({ title, body }, pathToFileURL(picture).href, soft || hub.settings.sounds === false) }) })
    n.on('click', () => {
      if (!win) return
      reveal()
      send({ type: 'focus-chat', chatId: target.chatId, accountId: target.accountId })
    })
    // The system would not draw it with the picture: then the words alone, never no notice at all.
    if (picture) n.on('failed', () => show(''))
    n.show()
  }
  show(process.platform !== 'linux' && more.look ? noticePicture(more.look) : '')
  if (win && !win.isFocused()) win.flashFrame(true)
}

// A test or demo run is its own world: it must never wake the real app that may be open.
if (!(TESTING || app.requestSingleInstanceLock())) {
  app.quit()
} else {
  app.on('second-instance', () => reveal())
  if (!TESTING) {
    note('lifecycle', { event: 'start', pid: process.pid, version: app.getVersion() })
    app.on('quit', (_event, code) => note('lifecycle', { event: 'quit', pid: process.pid, code }))
    app.on('child-process-gone', (_event, child) => {
      if (child.reason !== 'clean-exit' && !quitting) note('child', { type: child.type, reason: child.reason, code: child.exitCode })
    })
  }
  // A result dragged out of the window: the system takes the drag over, with a copy of the file, never a move.
  ipcMain.on('drag-out', (e, named: unknown) => {
    if (!win || e.sender !== win.webContents || e.senderFrame !== win.webContents.mainFrame) return
    const file = draggable(named)
    if (!file) return
    const picture = IMAGE_EXT.test(file) ? nativeImage.createFromPath(file) : null
    const icon = picture && !picture.isEmpty() ? picture.resize({ width: 96, quality: 'good' }) : nativeImage.createFromPath(ICON).resize({ width: 48, quality: 'best' })
    // A step script has no hand on the mouse: a real drag would hold the app until somebody pressed it.
    if (process.env.ENSEMBLE_SCRIPT) return console.log('[script]', `drag ${file}`)
    e.sender.startDrag({ file, icon })
  })
  ipcMain.on('frame-seen', (_e, key: string) => {
    unseen.delete(key)
    // A picture was held back while the last one was being drawn: send the current one now.
    if (skipped.delete(key)) hub?.hands.refresh(key)
  })

  app.on('before-quit', (event) => {
    quick.dispose()
    filmJobs.stopAll()
    hub?.results.dev.endNow()
    estimates.cancel()
    if (!quitting && !TESTING) note('lifecycle', { event: 'quitting', pid: process.pid })
    try { hub?.flushBeforeUpdate() } catch (error) { note('shutdown', error) }
    if (updateStatus?.state === 'installing') {
      try { hub?.markUpdateRestart() } catch (error) { note('update', error) }
    }
    quitting = true
    closedEarly()
    // The extension is told the app has gone, and the local port is given back.
    void brave?.stop().catch(() => undefined)
    // The Operator's database is stopped cleanly before the app goes: no PostgreSQL is left behind.
    if (operatorRunning()) {
      event.preventDefault()
      void stopOperator().then(() => app.quit(), () => app.quit())
    }
  })
  app.on('will-quit', () => globalShortcut.unregisterAll())
  const desktop = new WindowsDesktop(findHands([path.join(__dirname, '../../resources/hands.exe')]))

  void app.whenReady().then(async () => {
    opening.begun = true
    // A packed or installed copy checks its Cortex and Operator parts and quits (src/main/selftest.ts).
    const selfTest = selfTestTarget(process.argv)
    if (selfTest) return app.exit((await packagedSelfTest({ out: selfTest, dataDir, log: (kind, detail) => console.log(kind, detail) })) ? 0 : 1)
    // Local pictures, sound and video (what agents make, attachments) reach the page through
    // this scheme. It serves media files only. Sound and video are sent in pieces when asked,
    // which is what lets a player show its length and jump to any point.
    // Mini apps in answers: served from memory, locked down (see iui.ts).
    registerIui()
    // Voice: the window may use the microphone (sound only, never the camera), and nothing else may.
    // Other permissions are answered as Electron always did here.
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
      // A page beside the chat (src/main/preview) or a mini app gets no rights at all.
      if (permission !== 'media') return cb(!previews?.asks(wc, details))
      // Only the app's own page asks: not a mini app's frame inside it, not a web page.
      const url = details.requestingUrl || ''
      const page = url.startsWith('file:') || (isDev && !!process.env.ELECTRON_RENDERER_URL && url.startsWith(process.env.ELECTRON_RENDERER_URL))
      const ours = ((!!win && !win.isDestroyed() && wc === win.webContents) || (!!quick.window && !quick.window.isDestroyed() && wc === quick.window.webContents)) && details.isMainFrame && page
      const sound = (details as { mediaTypes?: string[] }).mediaTypes?.every((t) => t === 'audio') ?? false
      cb(ours && sound)
    })
    protocol.handle('media', async (req) => {
      try {
        const u = new URL(req.url)
        if (u.host === 'doc') {
          // A copy of a PDF with a passage marked, or a picture with words (src/main/docs/folder.ts). It may do nothing but be looked at.
          const bytes = hub.docs.copy(u.pathname.split('/')[1] || '')
          return new Response(bytes ? new Blob([bytes as Uint8Array<ArrayBuffer>]) : 'Not found', { status: bytes ? 200 : 404, headers: { 'Content-Type': bytes ? pictureType(bytes) || 'application/pdf' : 'text/plain', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
        }
        const p = decodeURIComponent(u.pathname.replace(/^\//, ''))
        if (!MEDIA_EXT.test(p) || !path.isAbsolute(p)) return new Response('Not found', { status: 404 })
        if (IMAGE_EXT.test(p)) return net.fetch(pathToFileURL(p).toString())
        const size = (await fs.promises.stat(p)).size
        const type = mimeOfMedia(p)
        const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '')
        if (!range) {
          const body = Readable.toWeb(fs.createReadStream(p)) as unknown as ReadableStream<Uint8Array>
          return new Response(body, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } })
        }
        const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2] || 0))
        const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
        if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
        const body = Readable.toWeb(fs.createReadStream(p, { start, end })) as unknown as ReadableStream<Uint8Array>
        return new Response(body, {
          status: 206,
          headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' },
        })
      } catch {
        return new Response('Not found', { status: 404 })
      }
    })

    const sealer = safeStorage.isEncryptionAvailable()
      ? { seal: (s: string) => `dpapi:${safeStorage.encryptString(s).toString('base64')}`, open: (s: string) => (s.startsWith('dpapi:') ? safeStorage.decryptString(Buffer.from(s.slice(6), 'base64')) : s.startsWith('plain:') ? s.slice(6) : s) }
      : undefined
    brave = DEMO ? createDemoBrave({ browser: electronBrowsers, dataDir }) : TESTING ? null : createBraveBridge({
      dataDir, log: note, appVersion: app.getVersion(), sealer,
      source: path.join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'extension'),
    })
    const relay = path.join(app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources'), 'team-stdio.cjs')
    // An installer still watching a first start may bring the version before back, which reads whole transcripts only.
    if (PACKED && exists(path.join(PACKED, 'first-start.txt'))) Saver.logs = false
    hub = new Hub({
      geminiRelay: !TESTING && exists(relay) ? relay : undefined,
      projectSignals: DEMO ? undefined : projectSignals,
      projectMap: !DEMO || process.env.ENSEMBLE_DEMO_DOCS === '1',
      dataDir,
      version: app.getVersion(),
      demo: DEMO,
      // Only to build against: the scripted team, asked for by hand.
      engine: process.env.ENSEMBLE_ENGINE !== '0',
      outside: () => ({ ...(process.platform === 'win32' || process.platform === 'darwin' ? { battery: powerMonitor.isOnBatteryPower() } : {}), update: updateStatus?.state === 'ready' }),
      trial: TRIAL,
      mica: MICA,
      emit: send,
      notify,
      trash: (at) => shell.trashItem(at),
      // Connector keys are encrypted with the Windows account's own key, so a copied data folder does not give them away.
      // The Operator's real engine; the demo team gets the scripted stand-in instead (src/main/operator/demo.ts).
      operator: DEMO
        ? undefined
        : {
            engine: operatorEngine({ dataDir, log: note }),
            computer: operatorComputer({ dataDir, log: note }),
            roots: [app.getAppPath(), process.resourcesPath],
            openExternal: (url: string) => void shell.openExternal(url),
          },
      sealer,
      // A Linux without a keyring locks with a word everybody knows: that is no lock for a key.
      keyLock: () => (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text' ? undefined : sealer),
      isFocused: () => !!win && !win.isDestroyed() && win.isFocused(),
      hands: {
        browser: electronBrowsers,
        // A scripted demo never touches the real mouse, keyboard or screen: it gets a drawn one.
        desktop: DEMO ? new DemoDesktop() : desktop,
        control: DEMO ? undefined : new ScreenHud(() => win),
        brave: brave || undefined,
        video: electronVideo,
      },
      frame: (f) => {
        if (!win || win.isDestroyed()) return
        // A window that is busy must not be buried in pictures: the next one goes out when
        // the last was drawn, or after a moment if we never hear back.
        const sent = unseen.get(f.key)
        if (sent && Date.now() - sent < 1500) {
          skipped.add(f.key)
          return
        }
        unseen.set(f.key, Date.now())
        toWindow('frame', f)
      },
    })
    applyTheme(hub.settings.theme)
    previews = startPreviews(() => hub.results, { window: () => win })
    hub.results.draw = drawLook
    hub.results.press = async (...a) => (await import('./preview/press')).pressAll(...a)
    registerIpc()
    quick.register((e) => !!win && !win.isDestroyed() && e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame)
    createWindow()
    if (START_CHECK) return app.exit(await startCheck(win!, hub.start(), START_CHECK, app.getVersion()))
    applyDesktop(hub.settings)
    hub.connectors.opener = (url) => void shell.openExternal(url)
    startUpdates()
    await hub.start()
    // Listening starts once the app is up. A port that cannot be had is said in the status, not here.
    void brave?.start().catch((error) => note('brave', error))

    nativeTheme.on('updated', () => {
      if (!win || win.isDestroyed()) return
      drawWindowButtons()
      if (!MICA) win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#090B10' : '#F3F2EF')
      quick.window?.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#171A22' : '#FFFFFF')
      send({ type: 'theme', dark: nativeTheme.shouldUseDarkColors })
    })
    win?.on('focus', () => win?.flashFrame(false))
    powerMonitor.on('resume', () => hub.engine.woke())
    // A scripted or hidden run has nobody at the keyboard to come back.
    if (win && !TESTING) watchPresence(win, (l) => (void (hub.pace.sleep(l.slept), hub.away.see(l)).catch((e) => note('away', e)), void hub.seeWishes()), { driven: () => hub.hands.states().some((s) => s.kind === 'desktop' && s.active) })
  }).catch((e) => { note('unhandled', e); cannotOpen() })

  app.on('window-all-closed', () => {
    tray?.destroy()
    tray = null
    void hub?.dispose().finally(() => app.quit())
  })
  // macOS: clicking the Dock icon brings back a window that "keep working" only hid. Never fires on Windows.
  app.on('activate', () => reveal())
}


