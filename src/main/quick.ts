// The quick ask window: a small window over whatever the person is doing (rules: src/shared/quick.ts, page:
// src/renderer/src/quick). Made the first time it is opened, then kept hidden so it opens at once, and let go
// after ten idle minutes. It is told only about its own chat, and only while it is open.
// Electron is handed in (deps.electron), so the checks can drive this with a stand-in.
import type { BrowserWindow, Display, IpcMainInvokeEvent, WebContents } from 'electron'
import path from 'node:path'
import type { Attachment, Chat, HubEvent } from '@shared/types'
import { concerns, ENDING, IDLE_MS, maxHeight, placement, screenAllowed, type Ending, type QuickShow } from '@shared/quick'

export type QuickElectron = Pick<typeof import('electron'), 'app' | 'BrowserWindow' | 'clipboard' | 'desktopCapturer' | 'ipcMain' | 'nativeImage' | 'nativeTheme' | 'screen' | 'shell'>

export interface QuickDeps {
  electron: QuickElectron
  /** Keeps a page's frames to what the app allows (iui.ts). */
  guard(page: WebContents): void
  preload: string
  icon: string
  /** Loads the bar's page into a new window. */
  load(w: BrowserWindow): void
  /** A test run: nothing is put on screen, and the real screen and clipboard are never read. */
  hidden: boolean
  testing: boolean
  chat(id: string): Chat | undefined
  /** Whether anyone in the chat is still at work, or work in it still waits its turn. */
  busy(id: string): boolean
  /** How the work in a chat ended. */
  ended(id: string): Promise<Ending>
  saveImage(bytes: ArrayBuffer, mime: string): Attachment | null
  notify(title: string, body: string, target: { chatId: string }): void
  /** Opens the main window on a chat. */
  showMain(chatId: string): void
  log(words: string): void
}

/** The demo and test runs never look at the real screen: a drawn desktop with one window on it. */
function madeUpScreen(nativeImage: QuickElectron['nativeImage']): Buffer {
  const width = 960
  const height = 540
  const px = Buffer.alloc(width * height * 4)
  const box = (x: number, y: number, w: number, h: number, rgb: number): void => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px.writeUInt32LE((0xff000000 | rgb) >>> 0, (j * width + i) * 4)
  }
  box(0, 0, width, height, 0x3d5a73)
  box(120, 60, 720, 420, 0xffffff)
  box(120, 60, 720, 34, 0xe8e6e1)
  box(150, 130, 300, 18, 0x2b2d33)
  for (let line = 0; line < 7; line++) box(150, 180 + line * 30, 420 + ((line * 97) % 220), 9, 0xc9c7c2)
  box(150, 410, 130, 36, 0x3156cc)
  box(0, height - 30, width, 30, 0x20242e)
  return nativeImage.createFromBitmap(px, { width, height }).toPNG()
}

export class QuickBar {
  window: BrowserWindow | null = null
  /** Open as far as the person is concerned: a test run never shows the window. */
  open = false
  chatId: string | null = null
  /** An answer is on its way, so a click elsewhere leaves the bar where it is. */
  private answering = false
  private ready = false
  private capturing = false
  private content = 120
  private display: Display | null = null
  private idle: NodeJS.Timeout | null = null
  private seq = 0
  private asked = 0
  private hiddenAt = 0
  /** Chats the person asked to be told about. */
  private readonly tell = new Set<string>()
  private readonly waiting = new Map<string, NodeJS.Timeout>()

  constructor(private readonly deps: QuickDeps) {}

  toggle(): void {
    if (this.open && (this.deps.hidden || this.window?.isFocused())) this.hide()
    else this.show()
  }

  show(): void {
    this.asked = performance.now()
    if (this.idle) clearTimeout(this.idle)
    this.idle = null
    // Already there, or on its way: it only takes the keys again, and what is being asked in it stays.
    if (this.open && this.window && !this.window.isDestroyed()) {
      if (this.ready && !this.deps.hidden) this.front(this.window)
      return
    }
    // Where the person is looking, taken before the bar is there.
    this.display = this.deps.electron.screen.getDisplayNearestPoint(this.deps.electron.screen.getCursorScreenPoint())
    const w = this.window && !this.window.isDestroyed() ? this.window : this.create()
    const away = !this.hiddenAt ? -1 : Date.now() - this.hiddenAt
    this.open = true
    w.setBounds(placement(this.workArea(), this.content))
    // Windows sizes a window moved to a screen with another scaling by the old one: said again, it is right.
    w.setBounds(placement(this.workArea(), this.content))
    // Nothing is waited for: a bar that is ready is on screen with the next frame.
    this.pending = { seq: ++this.seq, away, max: maxHeight(this.workArea().height) }
    if (this.ready) this.present()
  }

  private pending: QuickShow | null = null

  private present(): void {
    const w = this.window
    if (!w || w.isDestroyed() || !this.pending) return
    w.webContents.send('quick-show', this.pending)
    this.pending = null
    if (!this.deps.hidden) this.front(w)
  }

  private front(w: BrowserWindow): void {
    w.show()
    w.focus()
    w.webContents.focus()
  }

  hide(): void {
    const w = this.window
    if (!this.open) return
    this.open = false
    this.hiddenAt = Date.now()
    this.pending = null
    if (w && !w.isDestroyed()) {
      w.webContents.send('quick-hidden')
      // What the hidden window costs, for the script log.
      if (this.deps.hidden) setTimeout(() => this.deps.log(`quick bar hidden, ${this.memory()}`), 300).unref?.()
      // Windows hands the focus back to the window that had it before.
      if (!this.deps.hidden) w.hide()
    }
    if (this.idle) clearTimeout(this.idle)
    this.idle = setTimeout(() => this.release(), IDLE_MS)
    this.idle.unref?.()
  }

  /** Lets the window go; the next opening makes a new one. */
  private release(): void {
    this.idle = null
    if (this.window && !this.window.isDestroyed()) this.window.destroy()
    this.window = null
    this.ready = false
  }

  dispose(): void {
    if (this.idle) clearTimeout(this.idle)
    for (const t of this.waiting.values()) clearTimeout(t)
    this.waiting.clear()
    this.tell.clear()
    this.open = false
    this.release()
  }

  private workArea(): Electron.Rectangle {
    return (this.display || this.deps.electron.screen.getPrimaryDisplay()).workArea
  }

  private create(): BrowserWindow {
    const w = new this.deps.electron.BrowserWindow({
      ...placement(this.workArea(), this.content),
      show: false,
      frame: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: 'Quick ask',
      icon: this.deps.icon,
      backgroundColor: this.deps.electron.nativeTheme.shouldUseDarkColors ? '#171A22' : '#FFFFFF',
      webPreferences: {
        preload: this.deps.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: true,
        offscreen: this.deps.hidden,
      },
    })
    this.window = w
    this.ready = false
    w.setAlwaysOnTop(true, 'pop-up-menu')
    this.deps.guard(w.webContents)
    if (process.env.ENSEMBLE_SCRIPT) {
      w.webContents.on('console-message', (e) => {
        if (e.level === 'error' || e.level === 'warning') console.log('[script]', 'quick ' + e.level + ':', e.message.slice(0, 600))
      })
      w.webContents.on('preload-error', (_e, _p, error) => console.log('[script]', 'quick preload:', error.message))
    }
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/.test(url)) void this.deps.electron.shell.openExternal(url)
      return { action: 'deny' }
    })
    w.webContents.on('will-navigate', (e, url) => {
      if (url === w.webContents.getURL()) return
      e.preventDefault()
      if (/^https?:/.test(url)) void this.deps.electron.shell.openExternal(url)
    })
    w.webContents.on('render-process-gone', () => {
      this.open = false
      this.release()
    })
    w.on('blur', () => {
      if (!this.open || this.capturing) return
      if (this.answering) w.webContents.send('quick-blur')
      else this.hide()
    })
    // Alt+F4 puts the bar away like Esc does.
    w.on('close', (e) => {
      if (!this.open) return
      e.preventDefault()
      this.hide()
    })
    w.on('closed', () => {
      if (this.window !== w) return
      this.window = null
      this.ready = false
      this.open = false
    })
    this.deps.load(w)
    return w
  }

  /** What was copied. Read only when the person presses the button for it, never when the bar opens. */
  private async readClip(): Promise<string> {
    if (this.deps.testing) return 'Delivery days move to Tuesday and Friday from March. Orders placed after 2 pm go out the next delivery day.'
    try {
      // Password managers mark what they copy as not to be picked up.
      const items = await this.deps.electron.clipboard.read()
      if (items.some((i) => i.types.some((t) => /ExcludeClipboardContentFromMonitorProcessing|concealed|password/i.test(t)))) return ''
      return (await this.deps.electron.clipboard.readText()).slice(0, 20_000)
    } catch {
      return ''
    }
  }

  /** A picture of the screen the person was looking at, without the bar in it. Only ever after a click. */
  private async grab(text: string): Promise<Attachment | null> {
    const w = this.window
    if (!w || !this.open || !screenAllowed(this.chatId ? this.deps.chat(this.chatId) : null, text)) return null
    this.capturing = true
    try {
      let png: Buffer
      if (this.deps.testing) png = madeUpScreen(this.deps.electron.nativeImage)
      else {
        const d = this.display || this.deps.electron.screen.getPrimaryDisplay()
        w.setOpacity(0)
        // Two frames are not always enough for Windows to take the bar off the picture.
        await new Promise((r) => setTimeout(r, 180))
        const sources = await this.deps.electron.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) } })
        const source = sources.find((s) => s.display_id === String(d.id)) || (sources.length === 1 ? sources[0] : undefined)
        if (!source || source.thumbnail.isEmpty()) return null
        png = source.thumbnail.toPNG()
      }
      if (!png.length) return null
      return this.deps.saveImage(new Uint8Array(png).buffer, 'image/png')
    } finally {
      this.capturing = false
      if (!w.isDestroyed()) w.setOpacity(1)
    }
  }

  /** Every event of the app comes by here; the bar gets what concerns it, and only while it is open. */
  event(ev: HubEvent): void {
    if (this.tell.size) {
      if (ev.type === 'agent') this.settle(ev.state.chatId)
      else if (ev.type === 'task') this.settle(ev.task.chatId)
      // A goal that is reached or stopped changes only its chat.
      else if (ev.type === 'chat') this.settle(ev.chat.id)
    }
    if (ev.type === 'chat-removed') this.tell.delete(ev.chatId)
    const w = this.window
    if (!this.open || !this.ready || !w || w.isDestroyed() || !concerns(ev, this.chatId)) return
    w.webContents.send('hub', ev)
  }

  /**
   * The app is telling the person about a chat itself. Said at the end, the bar does not say it again; an OK it asks
   * for in between is not the end, and the promise to tell stands.
   */
  told(chatId: string): boolean {
    if (!this.deps.busy(chatId)) this.tell.delete(chatId)
    // The person is looking at this chat in the bar: nothing to tell them.
    return this.open && this.chatId === chatId && !!this.window?.isFocused()
  }

  private settle(chatId: string): void {
    if (!this.tell.has(chatId)) return
    const was = this.waiting.get(chatId)
    if (was) clearTimeout(was)
    this.waiting.set(chatId, setTimeout(() => {
      this.waiting.delete(chatId)
      // Still at work, or the app already said so itself.
      if (this.deps.busy(chatId) || !this.tell.delete(chatId)) return
      void this.deps.ended(chatId).catch((): Ending => 'unknown').then((how) => {
        const chat = this.deps.chat(chatId)
        if (!chat) return
        this.deps.log(`quick bar tells: ${ENDING[how]}`)
        this.deps.notify(chat.title, ENDING[how], { chatId })
      })
    }, 2500))
  }

  /** The bar's own calls. Each is answered only to the bar's window, except the one that opens it. */
  register(isMain: (e: IpcMainInvokeEvent) => boolean): void {
    const only = <A extends unknown[], R>(channel: string, fn: (...args: A) => R): void => {
      this.deps.electron.ipcMain.handle(channel, (e, ...args) => {
        const w = this.window
        if (!w || w.isDestroyed() || e.sender !== w.webContents || e.senderFrame !== w.webContents.mainFrame) throw new Error('Only the quick ask bar can do that.')
        return fn(...(args as A))
      })
    }
    this.deps.electron.ipcMain.handle('quick-open', (e) => {
      if (!isMain(e)) throw new Error('Use the main window for this action.')
      this.show()
    })
    only('quick-ready', () => {
      this.ready = true
      if (this.open) this.present()
    })
    only('quick-shown', (seq: number) => {
      if (seq !== this.seq) return
      this.deps.log(`quick bar open in ${Math.round(performance.now() - this.asked)} ms, ${this.memory()}`)
    })
    only('quick-hide', () => this.hide())
    only('quick-size', (height: number) => {
      const w = this.window!
      if (!Number.isFinite(height) || height < 1) return
      this.content = height
      const next = placement(this.workArea(), height)
      const now = w.getBounds()
      if (Math.abs(now.height - next.height) > 1) w.setBounds({ x: now.x, y: now.y, width: next.width, height: next.height })
    })
    only('quick-watch', (chatId: string | null, answering: boolean) => {
      this.chatId = typeof chatId === 'string' && chatId ? chatId : null
      this.answering = !!answering
    })
    only('quick-screen', (text: string) => this.grab(String(text || '')))
    only('quick-clip', () => (this.open ? this.readClip() : ''))
    only('quick-main', (chatId: string) => {
      this.hide()
      this.deps.showMain(String(chatId || ''))
    })
    only('quick-tell', (chatId: string) => {
      if (!this.deps.chat(String(chatId))) return
      this.tell.add(String(chatId))
      this.hide()
      this.settle(String(chatId))
    })
  }

  private memory(): string {
    const pid = this.window && !this.window.isDestroyed() ? this.window.webContents.getOSProcessId() : 0
    const m = this.deps.electron.app.getAppMetrics().find((x) => x.pid === pid)
    return m ? `its page uses ${Math.round(m.memory.workingSetSize / 1024)} MB` : 'memory unknown'
  }

  /** The bar's page, beside the main one. */
  static load(w: BrowserWindow, dir: string, devUrl: string | undefined): void {
    if (devUrl) void w.loadURL(`${devUrl.replace(/\/$/, '')}/quick.html`)
    else void w.loadFile(path.join(dir, '../renderer/quick.html'))
  }
}
