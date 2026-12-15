// One tab of the person's own browser, driven through the Ensemble extension with the same page logic as the
// built-in browser (page-script.ts): an outline with numbered things to act on, real mouse and keyboard events,
// pictures. It reaches the tab only through the bridge's allow-listed DevTools commands. Free of Electron.
//
// Differences from the built-in browser, on purpose:
// - The page is not changed: pop-up boxes (alert, confirm, prompt) are answered through DevTools, not by
//   replacing the page's functions.
// - Only tabs in the agent group may be activated. A covered personal tab may not draw a picture.
// - Only web addresses open; local files belong to the built-in browser.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ScreenInput } from '@shared/types'
import type { BrowserHooks, BrowserSurface, PagePoint, PageSnapshot, Picture } from '../types'
import { withScheme } from '../address'
import { FOCUSED_JS, SNAPSHOT_JS, TEXT_JS, findJs, focusJs, locateJs, scriptClickJs, selectJs } from '../page-script'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
/** Pictures are at most this wide; positions in them are scaled back to the page. */
const MAX_WIDTH = 1280

/** What the surface needs from the bridge: requests to the extension, and the DevTools events of its tab. */
export interface TabLink {
  call<T = unknown>(method: string, params?: unknown, ms?: number): Promise<T>
  /** DevTools events, tab updates and the end of control for one tab. Returns a function that stops listening. */
  listen(tabId: number, fn: (ev: TabEvent) => void): () => void
  /**
   * Runs one step on its own in the tab's window. Each step brings its tab to the front first, so two agents
   * working in tabs of the same window take turns step by step instead of pulling the window from each other.
   */
  exclusive<T>(tabId: number, fn: () => Promise<T>): Promise<T>
}

/** A box raised this soon after an agent's step is still that step's doing (a click whose confirm opens a moment later). */
const STEP_GRACE_MS = 1000
const CLOSED = 'That tab is closed. Open a new one, or switch to another tab.'
const PASSWORD = 'That is a password box. Passwords are for the person to type: ask them to type it in their own browser.'

/** The steps that are taken one at a time per window. */
// Each request keeps its own check, even while queued behind another tab in the same window.
const stepCheck = new AsyncLocalStorage<() => Promise<void>>()
export function withTabCheck<T>(check: () => Promise<void>, run: () => Promise<T>): Promise<T> {
  return stepCheck.run(check, run)
}

const STEPS = ['navigate', 'history', 'snapshot', 'click', 'type', 'select', 'press', 'scroll', 'find', 'text', 'picture'] as const

export type TabEvent =
  | { kind: 'cdp'; method: string; params: Record<string, unknown> }
  | { kind: 'tab'; url: string; title: string; loading: boolean }
  | { kind: 'detached'; reason: string }
  | { kind: 'closed' }
  | { kind: 'stopped' }

interface Located {
  x: number
  y: number
  empty: boolean
  hit: boolean
  label: string
  kind: string
  tag: string
  type: string
  disabled: boolean
  editable: boolean
}

type Mod = 'control' | 'shift' | 'alt' | 'meta'
const MOD_BITS: Record<Mod, number> = { alt: 1, control: 2, meta: 4, shift: 8 }
const MODIFIERS: Record<string, Mod> = { control: 'control', ctrl: 'control', shift: 'shift', alt: 'alt', option: 'alt', meta: 'meta', cmd: 'meta', command: 'meta', win: 'meta', super: 'meta' }

/** A key as DevTools wants it: its name, its physical code, its Windows key code, and the text it types. */
interface KeyDef {
  key: string
  code: string
  vk: number
  text?: string
}
const NAMED: Record<string, KeyDef> = {
  enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  return: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  tab: { key: 'Tab', code: 'Tab', vk: 9 },
  escape: { key: 'Escape', code: 'Escape', vk: 27 },
  esc: { key: 'Escape', code: 'Escape', vk: 27 },
  backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  delete: { key: 'Delete', code: 'Delete', vk: 46 },
  del: { key: 'Delete', code: 'Delete', vk: 46 },
  insert: { key: 'Insert', code: 'Insert', vk: 45 },
  space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
  ' ': { key: ' ', code: 'Space', vk: 32, text: ' ' },
  arrowup: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  arrowdown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  arrowright: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  up: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  down: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  left: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  right: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  home: { key: 'Home', code: 'Home', vk: 36 },
  end: { key: 'End', code: 'End', vk: 35 },
  pageup: { key: 'PageUp', code: 'PageUp', vk: 33 },
  pagedown: { key: 'PageDown', code: 'PageDown', vk: 34 },
  page_up: { key: 'PageUp', code: 'PageUp', vk: 33 },
  page_down: { key: 'PageDown', code: 'PageDown', vk: 34 },
  plus: { key: '+', code: 'Equal', vk: 187, text: '+' },
}

/** A key name the person or an agent wrote ("Enter", "a", "F5"), as DevTools wants it. */
export function keyDef(name: string): KeyDef | null {
  const k = name.trim()
  if (!k) return null
  const named = NAMED[k.toLowerCase()]
  if (named) return named
  const f = /^f(\d{1,2})$/i.exec(k)
  if (f && +f[1] >= 1 && +f[1] <= 12) return { key: `F${f[1]}`, code: `F${f[1]}`, vk: 111 + +f[1] }
  if (k.length !== 1) return null
  // A letter is its lower-case key; Shift (in a combination) makes the capital.
  if (/[a-z]/i.test(k)) return { key: k.toLowerCase(), code: `Key${k.toUpperCase()}`, vk: k.toUpperCase().charCodeAt(0), text: k.toLowerCase() }
  if (/[0-9]/.test(k)) return { key: k, code: `Digit${k}`, vk: k.charCodeAt(0), text: k }
  return { key: k, code: '', vk: 0, text: k }
}

/** Parses "Control+A Enter" into key presses. Throws a plain message for a key it does not know. */
export function parseKeys(keys: string): { def: KeyDef; mods: Mod[] }[] {
  const out: { def: KeyDef; mods: Mod[] }[] = []
  for (const combo of keys.split(/\s+/).filter(Boolean)) {
    const parts = combo === '+' ? ['plus'] : combo.split('+').filter(Boolean)
    const mods: Mod[] = []
    let def: KeyDef | null = null
    for (const p of parts) {
      const m = MODIFIERS[p.toLowerCase()]
      if (m) mods.push(m)
      else if (def || !(def = keyDef(p))) {
        def = null
        break
      }
    }
    if (!def) throw new Error(`"${combo}" is not a key this browser knows. Use names like Enter, Escape, Tab, ArrowDown, PageDown, or combinations like Control+A.`)
    out.push({ def, mods })
  }
  return out
}

/** Only web pages open in the person's browser. Returns the address to open, or throws a plain message. */
export function webAddress(input: string): string {
  let url = input.trim()
  if (!url) throw new Error('Give an address to open.')
  if (/^[a-zA-Z]:[\\/]/.test(url) || /^file:/i.test(url)) throw new Error("Local files open in the built-in browser, not in the person's own.")
  url = withScheme(url)
  if (!/^https?:/i.test(url) && url !== 'about:blank') throw new Error('Only web addresses (http and https) can be opened in the person\'s browser.')
  return url
}

export class BraveTabSurface implements BrowserSurface {
  /** The page's visible size in its own pixels, and how much pictures are scaled from it. */
  private view = { w: 1280, h: 800, k: 1 }
  private notes: string[] = []
  private current = { url: '', title: '', loading: false, canGoBack: false, canGoForward: false }
  private closed = false
  private ready: Promise<void> | null = null
  private accept = false
  private stopListening: () => void
  private level: 0 | 1 | 2 = 0
  private frameTimer: NodeJS.Timeout | null = null
  /** Steps under way, and when the last one ended: only then are the page's boxes the agent's to answer. */
  private stepping = 0
  private steppedAt = 0
  /** A box the page raised while no agent was at work: it is the person's, and stays open for them. */
  private theirs: string | null = null
  /** Set once the person took this tab back (Cancel on the browser's bar). Nothing re-attaches after that. */
  refused: string | null = null

  constructor(
    private link: TabLink,
    readonly tabId: number,
    private hooks: BrowserHooks,
  ) {
    this.stopListening = link.listen(tabId, (ev) => this.on(ev))
    const self = this as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
    for (const name of STEPS) {
      const step = self[name].bind(this)
      self[name] = (...a: unknown[]) =>
        link.exclusive(tabId, async () => {
          this.alive()
          await this.theirBox()
          if (name === 'click' || name === 'press' || name === 'select' || name === 'type') {
            await stepCheck.getStore()?.()
            this.alive()
          }
          this.stepping++
          try {
            return await step(...a)
          } finally {
            this.stepping--
            this.steppedAt = Date.now()
          }
        })
    }
  }

  get width(): number {
    return Math.round(this.view.w * this.view.k)
  }

  get height(): number {
    return Math.round(this.view.h * this.view.k)
  }

  note(text: string): void {
    if (this.notes.length < 12) this.notes.push(text)
  }

  private on(ev: TabEvent): void {
    if (this.closed) return
    if (ev.kind === 'tab') {
      this.current = { ...this.current, url: ev.url, title: ev.title, loading: ev.loading }
      this.hooks.changed()
    } else if (ev.kind === 'cdp') {
      if (ev.method === 'Page.javascriptDialogOpening') {
        // Between steps the tab is the person's again: a box they raise is theirs to read and answer.
        if (this.stepping > 0 || Date.now() - this.steppedAt < STEP_GRACE_MS) void this.dialog(ev.params)
        else this.theirs = JSON.stringify(String(ev.params.message || '').slice(0, 120))
      } else if (ev.method === 'Page.javascriptDialogClosed') this.theirs = null
      else if (ev.method === 'Page.frameNavigated' || ev.method === 'Page.loadEventFired') this.hooks.changed()
    } else if (ev.kind === 'detached') {
      this.ready = null
      this.theirs = null
      if (ev.reason === 'canceled_by_user') {
        this.refused = "The user stopped agents from controlling this tab (Cancel on the browser's bar). Leave it to them: open the page in a tab of your own with new_tab, or ask them."
        this.note(this.refused)
      }
    } else if (ev.kind === 'stopped') {
      this.ready = null
      this.note('The person pressed Stop in the Ensemble extension.')
    } else if (ev.kind === 'closed') this.end()
  }

  /** A box the page raised. Answered at once, so the page never waits on a person who is not looking. */
  private async dialog(p: Record<string, unknown>): Promise<void> {
    const type = String(p.type || '')
    const message = JSON.stringify(String(p.message || '').slice(0, 300))
    let accept = true
    if (type === 'alert') this.note(`The page showed a message: ${message}`)
    else if (type === 'confirm') {
      accept = this.accept
      this.note(`The page asked to confirm: ${message}${accept ? ' It was answered OK.' : ' It was answered Cancel. Repeat the action with accept set to true to answer OK.'}`)
    } else if (type === 'prompt') {
      accept = false
      this.note(`The page asked for input: ${message} It was dismissed.`)
    } else if (type === 'beforeunload') this.note('The page asked whether to leave; it was left.')
    this.accept = false
    await this.cdp('Page.handleJavaScriptDialog', { accept }).catch(() => undefined)
  }

  private alive(): void {
    if (this.closed) throw new Error(CLOSED)
  }

  /**
   * A box the person raised while no agent was at work is still theirs when the next step comes. While it is
   * open the page answers nothing, so the step waits for them instead of answering it or timing out on it.
   */
  private async theirBox(): Promise<void> {
    if (!this.theirs) return
    const open = this.ready ? await this.cdp('Runtime.evaluate', { expression: '1', returnByValue: true }, 1500).then(() => false, () => !this.closed) : false
    if (open) throw new Error(`The page is showing the user a box (${this.theirs}) that is theirs to answer. Ask them to answer it, or work in another tab.`)
    this.theirs = null
  }

  /** Nothing is sent to a tab that was let go of: a step that was under way when it closed stops there. */
  private cdp<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}, ms = 20000): Promise<T> {
    if (this.closed) return Promise.reject(new Error(CLOSED))
    return this.link.call<T>('cdp.send', { tabId: this.tabId, method, params }, ms)
  }

  /** Takes hold of the tab (once), brings it to the front of its window, and measures it. */
  private async prepare(): Promise<void> {
    this.alive()
    if (this.refused) throw new Error(this.refused)
    if (!this.ready) {
      this.ready = (async () => {
        await this.link.call('cdp.attach', { tabId: this.tabId })
      })()
      this.ready.catch(() => {
        this.ready = null
      })
    }
    await this.ready
    // Closed while it was being taken hold of: let go again, whichever of the two reached the browser last.
    if (this.closed) {
      void this.link.call('cdp.detach', { tabId: this.tabId }).catch(() => undefined)
      throw new Error(CLOSED)
    }
    await this.link.call('tabs.activate', { tabId: this.tabId, focus: false })
    await this.measure()
  }

  private async measure(): Promise<void> {
    const v = await this.evaluate<{ w: number; h: number }>('({ w: window.innerWidth, h: window.innerHeight })', 5000).catch(() => null)
    if (v && v.w > 0 && v.h > 0) this.view = { w: v.w, h: v.h, k: Math.min(1, MAX_WIDTH / v.w) }
  }

  private async evaluate<T>(code: string, ms = 8000): Promise<T> {
    const r = await this.cdp<{ result?: { value?: unknown }; exceptionDetails?: { text?: string; exception?: { description?: string } } }>(
      'Runtime.evaluate',
      { expression: code, returnByValue: true, awaitPromise: true, userGesture: true },
      ms,
    )
    if (r.exceptionDetails) throw new Error(`The page refused that: ${(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'an error').split('\n')[0]}`)
    return r.result?.value as T
  }

  private async run<T>(code: string, ms = 8000): Promise<T> {
    await this.prepare()
    return this.evaluate<T>(code, ms)
  }

  /** Waits for the page to finish loading and settle. */
  private async settle(max = 8000): Promise<void> {
    await sleep(170)
    const t0 = Date.now()
    while (!this.closed && Date.now() - t0 < max) {
      const state = await this.evaluate<string>('document.readyState', 2000).catch(() => 'loading')
      if (state === 'complete') break
      await sleep(120)
    }
    await sleep(260)
    await this.refresh()
  }

  private async refresh(): Promise<void> {
    const h = await this.cdp<{ currentIndex: number; entries: { id: number; url: string; title: string }[] }>('Page.getNavigationHistory', {}, 5000).catch(() => null)
    if (!h) return
    const e = h.entries[h.currentIndex]
    this.current = { url: e?.url || this.current.url, title: e?.title || this.current.title, loading: false, canGoBack: h.currentIndex > 0, canGoForward: h.currentIndex < h.entries.length - 1 }
    this.hooks.changed()
  }

  // ───────────── moving around ─────────────

  async navigate(input: string): Promise<void> {
    const url = webAddress(input)
    await this.prepare()
    const r = await this.cdp<{ errorText?: string }>('Page.navigate', { url }, 30000).catch((e: Error) => ({ errorText: e.message }))
    if (r.errorText && !/ERR_ABORTED/.test(r.errorText)) throw new Error(`The page could not be opened (${r.errorText}).`)
    await this.settle(12000)
    await this.measure()
  }

  async history(dir: 'back' | 'forward' | 'reload'): Promise<boolean> {
    await this.prepare()
    if (dir === 'reload') {
      await this.cdp('Page.reload', {})
      await this.settle()
      return true
    }
    const h = await this.cdp<{ currentIndex: number; entries: { id: number }[] }>('Page.getNavigationHistory')
    const to = h.entries[h.currentIndex + (dir === 'back' ? -1 : 1)]
    if (!to) return false
    await this.cdp('Page.navigateToHistoryEntry', { entryId: to.id })
    await this.settle()
    return true
  }

  state(): { url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean } {
    return { ...this.current }
  }

  async snapshot(): Promise<PageSnapshot> {
    const r = await this.run<Omit<PageSnapshot, 'notes'> & { notes?: string[] }>(SNAPSHOT_JS)
    this.current = { ...this.current, url: r.url || this.current.url, title: r.title || this.current.title }
    return { ...r, notes: [...this.notes.splice(0), ...(r.notes || [])] }
  }

  async acceptNext(): Promise<void> {
    this.accept = true
  }

  // ───────────── acting ─────────────

  /** A position in a picture, as a position on the page. */
  private toPage(x: number, y: number): { x: number; y: number } {
    return { x: x / this.view.k, y: y / this.view.k }
  }

  /** A position on the page, as a position in a picture. */
  private toPicture(x: number, y: number): { x: number; y: number } {
    return { x: Math.round(x * this.view.k), y: Math.round(y * this.view.k) }
  }

  private async mouse(x: number, y: number, opts: { double?: boolean; button?: 'left' | 'right' | 'middle' } = {}): Promise<void> {
    const button = opts.button || 'left'
    const at = { x: Math.round(x), y: Math.round(y) }
    await this.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at })
    await sleep(40)
    await this.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button, clickCount: 1 })
    await this.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button, clickCount: 1 })
    if (opts.double) {
      await sleep(60)
      await this.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button, clickCount: 2 })
      await this.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button, clickCount: 2 })
    }
  }

  private async locate(ref: number): Promise<Located> {
    const loc = await this.run<Located & { error?: string }>(locateJs(ref))
    if (!loc || loc.error) throw new Error(`Number ${ref} is no longer on the page. Look at the page again for fresh numbers.`)
    return loc
  }

  async click(target: { ref?: number; x?: number; y?: number }, opts: { double?: boolean; button?: 'left' | 'right' | 'middle' } = {}): Promise<PagePoint> {
    await this.prepare()
    let point: PagePoint
    if (target.ref !== undefined) {
      const loc = await this.locate(target.ref)
      if (loc.disabled) throw new Error(`"${loc.label}" is switched off on the page and cannot be clicked right now.`)
      if (loc.tag === 'SELECT') throw new Error(`"${loc.label}" is a dropdown. Use the select action with the option you want.`)
      point = { ...this.toPicture(loc.x, loc.y), label: loc.label || loc.kind }
      if (loc.empty) await this.evaluate(scriptClickJs(target.ref))
      else {
        if (!loc.hit) this.note(`Something else on the page sits on top of "${loc.label}", so the click may have landed on that. Look again to check.`)
        await this.mouse(loc.x, loc.y, opts)
      }
    } else if (typeof target.x === 'number' && typeof target.y === 'number') {
      const px = Math.max(0, Math.min(this.width - 1, target.x))
      const py = Math.max(0, Math.min(this.height - 1, target.y))
      const at = this.toPage(px, py)
      const label = await this.evaluate<string>(
        `(function(){var e=document.elementFromPoint(${Math.round(at.x)},${Math.round(at.y)});if(!e)return '';var t=(e.getAttribute('aria-label')||e.innerText||e.value||e.alt||'');return String(t).replace(/\\s+/g,' ').trim().slice(0,60)})()`,
      ).catch(() => '')
      point = { x: px, y: py, label }
      await this.mouse(at.x, at.y, opts)
    } else throw new Error('Say what to click: a number from the outline (ref) or a position (coordinate).')
    await this.settle()
    return point
  }

  async type(text: string, opts: { ref?: number; append?: boolean; submit?: boolean }): Promise<PagePoint | null> {
    await this.prepare()
    let point: PagePoint | null = null
    const refuse = PASSWORD
    if (opts.ref !== undefined) {
      const loc = await this.locate(opts.ref)
      if (loc.type === 'password') throw new Error(refuse)
      if (loc.disabled) throw new Error(`"${loc.label}" is switched off on the page and cannot be typed into right now.`)
      if (!loc.editable) throw new Error(`"${loc.label}" is not something you can type into.`)
      point = { ...this.toPicture(loc.x, loc.y), label: loc.label || loc.kind }
      if (!loc.empty) await this.mouse(loc.x, loc.y)
      await sleep(70)
      await this.evaluate(focusJs(opts.ref, !opts.append))
    } else {
      const f = await this.evaluate<{ editable: boolean; password: boolean }>(FOCUSED_JS)
      if (f.password) throw new Error(refuse)
      if (!f.editable) throw new Error('Nothing on the page is ready to take text. Click a text box first, or pass its number as ref.')
    }
    if (text) await this.cdp('Input.insertText', { text })
    else if (!opts.append) await this.key(NAMED.backspace, [])
    if (opts.submit) {
      await sleep(80)
      await this.key(NAMED.enter, [])
    }
    await this.settle(opts.submit ? 8000 : 1500)
    return point
  }

  async select(ref: number, option: string): Promise<PagePoint> {
    const r = await this.run<{ error?: string; options?: string[]; x: number; y: number; label: string; chosen: string }>(selectJs(ref, option))
    if (r.error === 'gone') throw new Error(`Number ${ref} is no longer on the page. Look at the page again for fresh numbers.`)
    if (r.error === 'notselect') throw new Error('That is not a plain dropdown. Click it to open it, look again, then click the option you want.')
    if (r.error === 'nooption') throw new Error(`There is no option like "${option}". The options are: ${(r.options || []).join(' / ')}`)
    await this.settle(1500)
    return { ...this.toPicture(r.x, r.y), label: `${r.label}: ${r.chosen}` }
  }

  private async key(def: KeyDef, mods: Mod[]): Promise<void> {
    const modifiers = mods.reduce((n, m) => n | MOD_BITS[m], 0)
    const shortcut = mods.some((m) => m === 'control' || m === 'meta' || m === 'alt')
    const base = { key: def.key, code: def.code, windowsVirtualKeyCode: def.vk, nativeVirtualKeyCode: def.vk, modifiers }
    if (def.text && !shortcut) {
      const text = mods.includes('shift') && def.text.length === 1 ? def.text.toUpperCase() : def.text
      await this.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...base, text, unmodifiedText: def.text })
    } else await this.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base })
    await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }

  async press(keys: string): Promise<void> {
    const list = parseKeys(keys)
    await this.prepare()
    for (const k of list) {
      // A key that types a character is typing: never into a password box, wherever the keys before it moved the focus.
      const types = !!k.def.text && k.def.key !== 'Enter' && k.def.key !== 'Tab' && !k.mods.some((m) => m === 'control' || m === 'meta' || m === 'alt')
      // A page that cannot say what is focused is treated as a password box: the key is not typed.
      if (types) {
        const focused = await this.evaluate<{ password: boolean }>(FOCUSED_JS).catch((e: Error) => {
          if (this.closed) throw e
          return { password: true }
        })
        if (focused.password) throw new Error(PASSWORD)
      }
      await this.key(k.def, k.mods)
      await sleep(60)
    }
    await this.settle()
  }

  async scroll(dir: 'up' | 'down' | 'left' | 'right', screens: number, at?: { ref?: number; x?: number; y?: number }): Promise<void> {
    await this.prepare()
    let x = this.view.w / 2
    let y = this.view.h / 2
    if (at?.ref !== undefined) {
      const loc = await this.locate(at.ref)
      x = loc.x
      y = loc.y
    } else if (typeof at?.x === 'number' && typeof at?.y === 'number') ({ x, y } = this.toPage(at.x, at.y))
    const n = Math.max(0.1, Math.min(10, screens || 1))
    const amount = Math.round((dir === 'up' || dir === 'down' ? this.view.h : this.view.w) * 0.85 * n)
    // A covered window can drop compositor wheel events. For a whole-page move,
    // scroll the viewport directly. Leave targeted and nested panes to the wheel.
    if (at?.ref === undefined && at?.x === undefined) {
      const dx = dir === 'left' ? -amount : dir === 'right' ? amount : 0
      const dy = dir === 'up' ? -amount : dir === 'down' ? amount : 0
      const moved = await this.evaluate<boolean>(`(() => {
        const {scrollX:x, scrollY:y} = window
        window.scrollBy({left:${dx}, top:${dy}, behavior:"instant"})
        return window.scrollX !== x || window.scrollY !== y
      })()`)
      if (moved) { await sleep(180); return }
    }
    const steps = Math.max(1, Math.round(n * 3))
    const d = Math.round(amount / steps)
    for (let i = 0; i < steps; i++) {
      await this.cdp('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: Math.round(x),
        y: Math.round(y),
        deltaX: dir === 'left' ? -d : dir === 'right' ? d : 0,
        deltaY: dir === 'up' ? -d : dir === 'down' ? d : 0,
      })
      await sleep(45)
    }
    await sleep(420)
  }

  async find(text: string): Promise<boolean> {
    const ok = await this.run<boolean>(findJs(text))
    await sleep(200)
    return ok
  }

  async text(): Promise<string> {
    return this.run<string>(TEXT_JS)
  }

  async picture(file?: string): Promise<Picture | null> {
    await this.prepare()
    const shot = await this.capture()
    if (!shot) return null
    if (file) {
      const fs = await import('node:fs')
      const path = await import('node:path')
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'))
    }
    return shot
  }

  /** The visible part of the page, scaled so it is at most MAX_WIDTH wide and its pixels match page positions. */
  private async capture(retry = true): Promise<Picture | null> {
    const m = await this.cdp<{ cssVisualViewport?: { pageX: number; pageY: number; clientWidth: number; clientHeight: number } }>('Page.getLayoutMetrics').catch(() => null)
    const vv = m?.cssVisualViewport
    const w = vv?.clientWidth || this.view.w
    const h = vv?.clientHeight || this.view.h
    const k = Math.min(1, MAX_WIDTH / w)
    const r = await this.cdp<{ data?: string }>(
      'Page.captureScreenshot',
      { format: 'jpeg', quality: 72, fromSurface: true, clip: { x: vv?.pageX || 0, y: vv?.pageY || 0, width: w, height: h, scale: k } },
      15000,
    ).catch(() => null)
    if (!r?.data) {
      // A window hidden behind others is not drawn, so it cannot be pictured: bring it forward once and try again.
      if (!retry) return null
      await this.link.call('tabs.activate', { tabId: this.tabId, focus: true }).catch(() => undefined)
      await sleep(350)
      return this.capture(false)
    }
    this.view = { w, h, k }
    return { data: r.data, width: Math.round(w * k), height: Math.round(h * k) }
  }

  // ───────────── watching ─────────────

  input(_ev: ScreenInput): void {
    // The person has the real browser in front of them: they use it directly, not through Ensemble.
  }

  watch(level: 0 | 1 | 2): void {
    this.level = level
    if (this.frameTimer) clearInterval(this.frameTimer)
    this.frameTimer = null
    if (!level || this.closed) return
    const send = async (): Promise<void> => {
      if (this.closed || !this.ready) return
      const shot = await this.capture().catch(() => null)
      if (shot) this.hooks.frame(Buffer.from(shot.data, 'base64'), shot.width, shot.height)
    }
    this.frameTimer = setInterval(() => void send(), level === 2 ? 1000 : 5000)
    void send()
  }

  /** Lets go of the tab. The tab itself stays open: it is the person's browser. */
  close(): void {
    if (this.closed) return
    void this.link.call('cdp.detach', { tabId: this.tabId }).catch(() => undefined)
    this.end()
  }

  private end(): void {
    if (this.closed) return
    this.closed = true
    this.ready = null
    this.theirs = null
    if (this.frameTimer) clearInterval(this.frameTimer)
    this.frameTimer = null
    this.stopListening()
    this.hooks.closed()
  }
}
