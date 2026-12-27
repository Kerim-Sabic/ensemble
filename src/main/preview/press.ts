// Every button is pressed before the person sees it. In a window nobody sees, everything that can be pressed, typed into
// or chosen is tried the way a person would, those they see first before the rest: does something come of it, or an
// error, or nothing at all? No model is asked. The rooms are those of look.ts: a page has its own folder and nothing
// else, a running program is only ever read, and nothing whose words mean delete, pay, send or publish is pressed there.
//
// What is said has to be certain. A button that did nothing is tried once more on the page as it opens, with a real
// press of the mouse, and again after its neighbours were used and the fields filled in. Whatever the page only cannot
// do here (the web, a server, a right) is no fault, and then nothing is said at all.
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { BrowserWindow, type Session, type WebContents } from 'electron'
import { cleanFindings, LOOK_SIZES, type Finding } from '@shared/look'
import { eyes, inside } from './press-page'
import { type Ear, type Kind, makeRoom, NOWHERE, pause, Watch, within } from './room'
import { type Site, SITE_SCHEME, siteFolder, siteParts, siteUrl } from './site'
import type { Pressed } from './results'

export const PRESS_MS = 10_000
const MOST = 60
/** Of those that are alike, so many. */
const ALIKE = 8
/** What it takes to be sure of one that did nothing. */
const SURE_MS = 900
/** And to play twice, with keys and without. */
const KEYS_MS = 1_800
/** Nothing at all changed for this long: it does nothing. */
const SILENT = 1_000
const WORLD = 1_006
const { desktop: DESK, phone: PHONE } = LOOK_SIZES
/** What must not happen in a program that keeps something: a person's data is behind it. */
export const HANDS_OFF = /\b(delete|remove|erase|clear|empty|reset|wipe|destroy|drop|pay|buy|order|checkout|check out|purchase|subscribe|donate|book|reserve|send|submit|post|publish|deploy|release|share|invite|email|reply|sign ?out|log ?out|log ?off|unsubscribe|deactivate|disable|cancel|archive|approve|confirm|transfer|withdraw|l(ö|oe)schen|entfernen|leeren|zahlen|bezahlen|kaufen|bestellen|buchen|senden|absenden|abschicken|ver(ö|oe)ffentlichen|teilen|einladen|abmelden|k(ü|ue)ndigen|stornieren|obri(š|s)i|izbri(š|s)i|plati|kupi|naru(č|c)i|po(š|s)alji|objavi|odjavi)/i
/** Words of a button that may rightly do nothing where there is nothing to do yet. */
const LATER = /\b(selected|chosen|added|saved|done|current|ausgew(ä|ae)hlt|gew(ä|ae)hlt|odabrano|undo|redo|back|prev|previous|next|clear|reset|stop|pause|cancel|close|remove|delete|refresh|reload|update|save|apply|zur(ü|ue)ck|weiter|speichern|r(ü|ue)ckg|schlie(ß|ss)en|abbrechen|natrag|spremi)\b|^[\s‹›«»<>←→×✕✖=−–-]*$|^\s*[−–-](?=[\s\d])|\b(less|fewer|decrease|minus|weniger|manje)\b/i

/** What these do may well leave everything as it was. */
const SHOWN = /\b(search|find|filter|apply|sort|calculate|compute|convert|update|show|suche|filtern|anwenden|berechnen|umrechnen|aktualisieren|zeigen|tra(ž|z)i|izra(č|c)unaj|prika(ž|z)i)/i

interface Control {
  id: number; kind: 'press' | 'submit' | 'jump' | 'page' | 'away' | 'mail' | 'text' | 'pick' | 'tick' | 'slide'
  text: string; sel: string; way: string; sig: string; y: number; near: boolean; any: boolean; looks: boolean; native: boolean; group: string; chosen: boolean
  href?: string; url?: string; down?: boolean; goal?: string; there?: boolean; home?: boolean; hash?: boolean
  type?: boolean; search?: boolean; form?: string; does?: boolean; action?: string; to?: string; method?: string
}
interface After { changed: boolean; late: boolean; loop: boolean; over: number; wide: number; any: boolean; had: boolean; inside: number; was: number; ms: number; hit: boolean; emptied: boolean; same?: boolean; quiet?: boolean; n?: number; good?: boolean; gone?: boolean }
type Outcome = After & { unclear: boolean }
interface Wrong { far?: number; unseen: string; out: number; sel: string; over: number; any: boolean; had: boolean; inside: number; was: number; opened: number }
interface Ready { loop: boolean; view: boolean; over: number; any: boolean; hash: boolean }
/** How a control was reached: those that were pressed before it was there. */
type Item = Control & { path: Control[] }

const sites = new Map<string, Site & { used: Set<string> }>()
const rooms = new Map<string, Promise<Session>>()
const hidden = new Set<BrowserWindow>()
/** Who listens to which window, and to which site. */
const ears = new Map<number | string, Watch>()
const ear: Ear = { site: (id) => sites.get(id), host: '', watch: null, of: (who) => (who === undefined ? null : ears.get(who) || null) }
/** Pages are strangers to each other by their name. Of a program each hand has a profile of its own. */
const room = (kind: Kind, role: string): Promise<Session> => {
  const name = kind === 'page' ? 'ensemble-press' : `ensemble-press-app-${role}`
  let made = rooms.get(name)
  if (!made) rooms.set(name, (made = makeRoom(kind, name, ear)))
  return made
}

/** Three hands at once: one presses, one fills in fields and forms and plays with the keys, one holds the phone. */
type Role = 'press' | 'write' | 'phone'
/** Where there is much to press, two share it. */
const HANDS: [Role, boolean][] = [['press', false], ['press', true], ['write', false], ['phone', false], ['phone', true]]
/** What the hands on one page know of each other. */
interface Both {
  /** What there is on a wide screen: the phone need not doubt it once more. */
  wide: Set<string>
  /** Boxes to search or filter with that nothing has asked yet. */
  boxes: Map<string, Control>
  /** What one of two hands with the same work has taken. */
  taken: Map<Role, Set<string>>
  /** What answered, whoever pressed it. */
  works: Item[]
}

const keyOf = (c: Control): string => `${c.kind}|${c.way}|${c.text}`

/** One page while it is tried. */
class Hands {
  found: Finding[] = []
  tried = new Set<string>()
  /** Its own pages that it leads to, and are there. */
  leads = new Set<string>()
  private w!: BrowserWindow
  private wc!: WebContents
  private key = randomBytes(9).toString('hex')
  private script = ''
  private left: string[] = []
  private known = new Set<string>()
  private groups = new Map<string, number>()
  /** The state of the page: which presses it has behind it since it was opened. */
  private trail: Control[] = []
  private seen!: Watch
  private size: { width: number; height: number } = DESK
  /** Something only this window does not give: from here on nothing can be said. */
  unsure = false
  /** An error or a request made it so that nothing more is certain, not even what was found. */
  lost = false
  private now = ''
  get at(): string { return this.now }
  /** There was more to try than there was time. */
  left_ = false
  private me = 0
  private ready: Ready = { loop: false, view: true, over: 0, any: true, hash: false }

  constructor(private kind: Kind, readonly role: Role, private second: boolean, private both: Both, private anew: (was: string) => string, private there: (url: string) => Promise<boolean>, private ses: Session, private end: number) {
    if (role === 'phone') this.size = PHONE
  }
  private get boxes(): Map<string, Control> { return this.both.boxes }

  /** Its time was up while something was still under way. */
  private get gone(): boolean { return this.w.isDestroyed() }
  private run<T>(code: string, ms = 2_500): Promise<T | null> {
    if (this.gone) return Promise.resolve(null)
    return within(this.wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }], true) as Promise<T>, ms)
  }
  private eye<T>(call: string, ms?: number): Promise<T | null> { return this.run<T>(`__press.${call}`, ms) }
  private cdp<T>(method: string, p?: object, ms = 1_500): Promise<T | null> { return this.gone ? Promise.resolve(null) : within(this.wc.debugger.sendCommand(method, p) as Promise<T>, ms) }
  private get over(): boolean { return Date.now() > this.end || this.w.isDestroyed() }

  async start(): Promise<void> {
    const w = (this.w = new BrowserWindow({
      show: false, frame: false, skipTaskbar: true, useContentSize: true, ...this.size,
      webPreferences: { offscreen: true, session: this.ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, disableDialogs: true, spellcheck: false },
    }))
    const wc = (this.wc = w.webContents)
    wc.setAudioMuted(true)
    wc.setFrameRate(60)
    wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    wc.setWindowOpenHandler((d) => { this.left.push(d.url); return { action: 'deny' } })
    // Nothing leaves the page: where it wanted to go is enough.
    const leave = (e: Electron.Event<{ url: string; isMainFrame?: boolean }>): void => { if (e.isMainFrame !== false) { e.preventDefault(); this.left.push(e.url) } }
    wc.on('will-navigate', leave)
    wc.on('will-redirect', leave)
    wc.on('will-prevent-unload', (e) => e.preventDefault())
    // The app's own window is closed: these keep nothing alive.
    hidden.add(w)
    w.once('closed', () => hidden.delete(w))
    for (const o of BrowserWindow.getAllWindows()) if (!hidden.has(o)) o.once('closed', () => { if (!w.isDestroyed() && BrowserWindow.getAllWindows().every((x) => hidden.has(x))) w.destroy() })
    wc.debugger.attach('1.3')
    this.me = wc.id
    wc.debugger.on('message', (_e, method, p) => this.seen?.hear(method, p))
    await within(wc.loadURL('about:blank'), 2_000)
    await this.cdp('Runtime.enable')
    await this.cdp('Page.enable')
    await this.clock(false)
  }

  private async clock(on: boolean): Promise<void> {
    if (this.script) await this.cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.script })
    this.script = (await this.cdp<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: inside(this.key, on, this.kind === 'page') }))?.identifier || ''
  }

  stop(): void { ears.delete(this.me); if (this.now) ears.delete(new URL(this.now).hostname); if (this.w && !this.w.isDestroyed()) this.w.destroy() }

  /** The page as it opens, with nothing pressed and nothing kept. */
  private async fresh(quick = false): Promise<boolean> {
    if (this.kind === 'app') await within(this.ses.clearStorageData(), 800)
    if (this.boxes.size && this.now) await this.asked()
    if (this.now) ears.delete(new URL(this.now).hostname)
    const first = !this.now, url = (this.now = this.anew(this.now))
    this.seen = new Watch(this.kind, url, ear)
    ears.set(this.me, this.seen)
    if (this.kind === 'page') ears.set(new URL(url).hostname, this.seen)
    this.left = []
    this.trail = []
    if (this.gone) return false
    if ((await within(this.wc.loadURL(url).then(() => true, () => false), 4_000)) !== true) return false
    if (!(await this.run<boolean>(eyes(this.key), 1_500))) return false
    if (!quick) {
      // What it does by itself is known from the first time.
      const r = await this.eye<Ready>(first ? 'ready()' : `ready(${this.ready.loop})`, 1_500)
      if (!r) return false
      if (first) this.ready = r
    }
    return true
  }

  /** The errors since the last question. `ours`: something was asked for that is not to be had here. */
  private async news(): Promise<{ errors: Finding[]; ours: boolean }> {
    await this.cdp('Runtime.evaluate', { expression: '1' }, 800)
    const ours = this.seen.web || this.seen.server || this.seen.odd
    return { errors: this.seen.take(), ours }
  }

  /** Brings the page to where this control is. */
  private async reach(c: Item): Promise<Control | null> {
    const same = c.path.length === 0 || this.trail.some((t) => keyOf(t) === keyOf(c.path[c.path.length - 1]))
    let at = same ? await this.eye<Control>(`find(${JSON.stringify(c.way)})`) : null
    if (at && at.text === c.text && at.kind === c.kind && (await this.eye<boolean>(`see(${at.id},${this.trail.length > c.path.length})`))) return at
    if (!(await this.fresh())) return null
    if (!(await this.replay(c.path))) return null
    at = await this.eye<Control>(`find(${JSON.stringify(c.way)})`)
    return at && at.kind === c.kind && at.text === c.text && (await this.eye<boolean>(`see(${at.id})`)) ? at : null
  }

  private async replay(way: Control[]): Promise<boolean> {
    for (const p of way) {
      const at = await this.eye<Control>(`find(${JSON.stringify(p.way)})`)
      if (!at) return false
      const r = at.kind === 'submit' && at.form !== undefined ? await this.eye<After>(`form(${JSON.stringify(at.form)},${at.id},700)`) : await this.eye<After>(`go(${at.id},700)`)
      if (!r) return false
      this.trail.push(p)
    }
    return true
  }

  /** What there is to try, that was not there before. */
  private async more(way: Control[]): Promise<Item[]> {
    const all = (await this.eye<Control[]>('list()')) || []
    const out = all.filter((c) => !this.known.has(keyOf(c))).map((c) => ({ ...c, path: way }))
    for (const c of out) { this.known.add(keyOf(c)); if (c.kind === 'press') this.groups.set(c.group, (this.groups.get(c.group) || 0) + 1) }
    return out
  }

  private spots(kind: 'dead' | 'nowhere', c: Control, to?: string): void {
    this.found.push({ kind, spots: [{ text: c.text, selector: c.sel, ...(to ? { to } : {}) }] })
  }

  async all(): Promise<void> {
    if (!(await this.fresh())) { this.unsure = this.lost = true; return }
    const first = await this.news()
    // A page that breaks while it opens: its buttons are dead because of that, and that is said already (look.ts).
    if (first.ours || first.errors.length) { this.unsure = this.lost = true; return }
    const start = await this.more([])
    if (this.second && start.length < 14) return
    if (this.role === 'phone') {
      // A page that says nothing about phones is not tried on one: that is said already.
      if (this.ready.view) await this.round(start.filter((c) => c.kind === 'press' || c.kind === 'jump' || c.kind === 'submit' || (c.kind === 'page' && c.any)))
      return
    }
    const writes = (c: Item): boolean => /^(text|pick|slide|submit)$/.test(c.kind)
    if (this.role === 'press') {
      for (const c of start) this.both.wide.add(keyOf(c))
      for (const c of start) if ((c.kind === 'pick' || c.kind === 'text') && c.search && !c.type && c.form === undefined) this.boxes.set(keyOf(c), c)
      this.said = keysIn((await this.eye<string>('says()')) || '')
      if (!this.second) await this.links(start)
      await this.round(start.filter((c) => !writes(c)))
      return
    }
    // Forms first: what is written there is lost when nothing comes of it.
    const mine = start.filter(writes)
    if (mine.length) {
      await this.round([...mine.filter((c) => c.kind === 'submit'), ...mine.filter((c) => c.kind !== 'submit')])
      // Once more with the fields filled in: a sum is only worked out where there is something to work out.
      if (!this.over && !this.unsure && mine.some((c) => c.kind === 'text' && c.form === undefined)) await this.filled(start.filter((c) => c.kind === 'press' && c.near).slice(0, 8))
    }
    let keys = keysIn((await this.eye<string>('says()')) || '')
    // Whoever has a button for every figure or letter means those by "your keyboard"; anyone else means that it can be used without a mouse.
    if (start.filter((c) => c.kind === 'press' && /^\S$/.test(c.text)).length < 8) keys = keys.filter((k) => k !== 'typing')
    if (keys.length && !this.over && !this.unsure) await this.keys(keys, start)
  }

  // ----- links -----

  private async links(all: Control[]): Promise<void> {
    await Promise.all(all.slice(0, 120).map(async (c) => {
      if (c.kind === 'away' && !goodWeb(c)) this.spots('nowhere', c)
      if (c.kind !== 'page' || (this.kind === 'app' && HANDS_OFF.test(`${c.text} ${c.url}`))) return
      const there = await this.there(c.url!)
      if (there && !c.down && /\.x?html?$|\/[^.]*$/i.test(new URL(c.url!).pathname)) this.leads.add(new URL(c.url!).pathname)
      if (c.any) return
      this.tried.add(keyOf(c))
      if (!there) this.spots('nowhere', c, this.name(c.url!))
    }))
    for (const c of all) if (c.kind === 'away' || c.kind === 'mail') this.tried.add(keyOf(c))
  }

  private name(url: string): string {
    try {
      const p = decodeURIComponent(new URL(url).pathname).replace(/^\//, '')
      const dir = decodeURIComponent(new URL('.', this.now).pathname).replace(/^\//, '')
      return this.kind === 'page' && dir && p.startsWith(dir) ? p.slice(dir.length) : p
    } catch { return '' }
  }

  // ----- one after the other -----

  private async round(start: Item[]): Promise<void> {
    const queue: Item[] = []
    const seen = new Map<string, number>()
    const doubt: Item[] = []
    const hushed: Item[] = []
    const works = this.both.works
    let n = 0
    // Nothing listens, and the browser itself does nothing with it: that needs no press, and so no time.
    const plain = (all: Item[]): Item[] => all.filter((c) => {
      if (this.kind === 'app' && HANDS_OFF.test(c.text || c.sel)) return false
      if (c.kind === 'away' || c.kind === 'mail' || (c.kind === 'page' && !c.any)) return false
      if (c.kind === 'press' && !c.any && !c.native && !/^javascript:(?!\s*(void\b|;|$))/i.test(c.href || '')) this.spots(c.href ? 'nowhere' : 'dead', c)
      else if (c.kind === 'jump' && !c.any && !(c.goal && c.hash)) { if (c.goal ? !c.there : !c.home) this.spots('nowhere', c) }
      else return true
      this.tried.add(keyOf(c))
      return false
    })
    queue.push(...plain(start))
    const time = (): number => this.end - Math.min(doubt.length + Math.min(hushed.length, 3), 6) * SURE_MS - (this.named ? KEYS_MS : 0)
    while (queue.length && n < MOST && Date.now() < time() && !this.over && !this.unsure) {
      const c = queue.shift()!
      // Of many that are alike, a few.
      const alike = (seen.get(c.sig) || 0) + 1
      seen.set(c.sig, alike)
      if (alike > ALIKE && (c.kind === 'press' || c.kind === 'jump')) continue
      if (c.kind !== 'submit' && this.taken.has(keyOf(c))) continue
      if (c.kind !== 'submit') this.taken.add(keyOf(c))
      const at = await this.reach(c)
      if (!at) { if (!c.path.length && c.looks && (c.kind === 'press' || c.kind === 'submit' || c.kind === 'page') && (await this.covered(c))) this.spots('dead', c); continue }
      n++
      this.tried.add(keyOf(c))
      const now = { ...at, path: c.path }
      const r = c.kind === 'submit' ? await this.submit(now) : await this.press(now)
      if (!r) { await this.fresh(); continue }
      if (!r.hit && !c.path.length && c.looks && (c.kind === 'press' || c.kind === 'page') && !(this.role === 'phone' && this.both.wide.has(keyOf(c)))) { if (await this.covered(c)) this.spots('dead', c); continue }
      if (r.changed && r.quiet && r.same && !r.late && !r.loop && !r.unclear && c.kind === 'press' && c.looks && !c.chosen && !LATER.test(c.text) && !(this.role === 'phone' && this.both.wide.has(keyOf(c)))) hushed.push(now)
      if (r.changed) {
        if (!r.quiet) works.push(now)
        if (this.role === 'press' && !this.named) await this.names(now)
        const way = [...c.path, at]
        if (way.length < 4) {
          const more = (await this.more(way)).slice(0, 16)
          // What the press brought up leads somewhere too.
          if (this.role === 'press' && more.some((x) => x.kind === 'page' || x.kind === 'away')) await this.links(more)
          queue.unshift(...plain(more))
        }
      } else if (!r.late && !r.loop && !r.unclear && c.looks && (c.kind === 'press' || c.kind === 'jump' || (c.kind === 'page' && c.any)) && !(this.role === 'phone' && this.both.wide.has(keyOf(c)))) doubt.push(now)
    }
    if (queue.length) this.left_ = true
    for (const c of doubt) {
      if (this.unsure) return
      if (this.over) { this.left_ = true; return }
      await this.sure(c, works)
    }
    for (const c of hushed.slice(0, 3)) {
      if (this.unsure || this.over) break
      if (!this.found.some((f) => f.kind === 'breaks' && f.text === c.text) && (await this.unseen(c, works))) this.spots('dead', c)
    }
    await this.asked()
    if (this.named && !this.over && !this.unsure) await this.keys(this.named.keys, [], this.named.item)
  }

  private get taken(): Set<string> { let t = this.both.taken.get(this.role); if (!t) this.both.taken.set(this.role, (t = new Set())); return t }
  /** Something nobody sees lies on it, and a real press of the mouse there does nothing. */
  private async covered(c: Item): Promise<boolean> {
    if (this.trail.length && !(await this.fresh())) return false
    const at = await this.eye<Control>(`find(${JSON.stringify(c.way)})`)
    if (!at || at.text !== c.text || !(await this.eye<boolean>(`cover(${at.id})`))) return false
    const r = await this.click(at)
    const { errors, ours } = await this.news()
    return !!r && !r.changed && !r.late && !errors.length && !ours && !this.left.splice(0).length
  }
  /** With the real mouse. */
  private async click(at: Control): Promise<After | null> {
    const spot = await this.eye<{ x: number; y: number; hit: boolean }>(`aim(${at.id})`)
    if (!spot) return null
    const mouse = (type: string, more = {}): Promise<unknown> => this.cdp('Input.dispatchMouseEvent', { type, x: Math.round(spot.x), y: Math.round(spot.y), ...more }, 800)
    await mouse('mouseMoved')
    await pause(90)
    await this.eye(`mark(${at.id})`)
    await mouse('mousePressed', { button: 'left', clickCount: 1, buttons: 1 })
    await mouse('mouseReleased', { button: 'left', clickCount: 1 })
    return this.eye<After>(`after(${SILENT})`)
  }

  /** Something changed, and none of it can be seen: the two pictures are the same to the last dot, also when the page was used. */
  private async unseen(c: Item, works: Item[]): Promise<boolean> {
    const near = works.filter((o) => keyOf(o) !== keyOf(c) && !o.path.length), mine = near.filter((o) => o.group === c.group)
    // It has neighbours, and none of them was seen to do anything yet: it may be the one that is chosen.
    if (!mine.length && (this.groups.get(c.group) || 0) > 1) return false
    // On a pad of figures what a key does depends on all that was typed before.
    if (mine.filter((o) => /^\S{0,2}$/.test(o.text)).length > 7) return false
    // Not only its neighbours: three from all over its group.
    const three = mine.length ? [mine[0], mine[mine.length >> 1], mine[mine.length - 1]] : near.slice(0, 2)
    for (const used of [false, true]) {
      if (!(await this.fresh()) || !(await this.replay(c.path)) || this.ready.loop) return false
      if (used) {
        for (const o of new Set(three)) { const it = await this.eye<Control>(`find(${JSON.stringify(o.way)})`); if (it) await this.eye(`go(${it.id},300)`) }
        await this.eye('fill()')
        await this.news()
      }
      const at = await this.eye<Control>(`find(${JSON.stringify(c.way)})`)
      if (!at || at.text !== c.text || at.kind !== c.kind || !(await this.eye<boolean>(`see(${at.id})`))) return false
      const shot = async (): Promise<Buffer | null> => { await this.eye('off()'); await this.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }, 500); await pause(140); return this.gone ? null : (await within(this.wc.capturePage(), 1_500))?.toBitmap() || null }
      const before = await shot()
      const r = await this.eye<After>(`go(${at.id},${SILENT},true)`, 5_000)
      const { errors, ours } = await this.news()
      if (!before?.length || !r?.quiet || !r.hit || errors.length || ours || this.left.splice(0).length) return false
      const after = await shot()
      if (!after || !before.equals(after)) return false
    }
    return true
  }

  /** What was opened says that keys do something in it. */
  private named: { item: Item; keys: string[] } | null = null
  private said: string[] | null = null
  private async names(c: Item): Promise<void> {
    const all = keysIn((await this.eye<string>('says()')) || ''), more = all.filter((k) => !this.said?.includes(k))
    if (this.said && more.length) this.named = { item: c, keys: more }
  }

  /** One press, and what became of it. */
  private async press(c: Item): Promise<Outcome | null> {
    // A place in the page that is not there: does anything at all come of it that can be seen?
    const lost = c.kind === 'jump' && !!c.goal && !c.there && !c.chosen
    if (lost && this.trail.length > c.path.length) {
      // What an earlier press still has going on would pass for an answer.
      const at = (await this.fresh()) && (await this.replay(c.path)) ? await this.eye<Control>(`find(${JSON.stringify(c.way)})`) : null
      if (!at || at.text !== c.text) return null
      c = { ...c, id: at.id }
    }
    const r = await this.eye<After>(`go(${c.id},${SILENT},${lost || (c.kind === 'press' && c.looks && !c.native)})`, 5_000)
    const out = r && (await this.weigh(c, r))
    if (lost && r?.same && r.hit && out && !out.unclear && (await this.fresh()) && (await this.replay(c.path))) {
      const at = await this.eye<Control>(`find(${JSON.stringify(c.way)})`)
      const again = at && (await this.eye<After>(`go(${at.id},${SILENT},true)`, 5_000))
      this.trail.push(c)
      if (again?.same && again.hit) this.spots('nowhere', c)
    }
    return out
  }

  private async weigh(c: Item, r: After, how?: 'filled'): Promise<Outcome | null> {
    const { errors, ours } = await this.news()
    const went = this.left.splice(0)
    if (r.changed || went.length) this.trail.push(c)
    const out = { ...r, changed: r.changed || went.length > 0, unclear: ours || !r.hit }
    if (ours) {
      // It asked for something that is not to be had here. What comes after that is no fault of the page.
      if (this.kind === 'page' && this.seen.web) this.unsure = true
      this.seen.take()
      await this.fresh()
      return { ...out, changed: true }
    }
    if (errors.length && r.hit) await this.wrongly(c, errors, how)
    if (errors.length) out.unclear = true
    for (const url of went) if (this.own(url) && !(await this.there(url))) this.spots('nowhere', c, this.name(url))
    if (r.changed && !errors.length && !went.length) await this.shape(c)
    return out
  }

  private own(url: string): boolean {
    try { return new URL(url).host === new URL(this.now).host } catch { return false }
  }

  /** An error after a press is only told when it comes again on the page as it opens. */
  private async wrongly(c: Item, errors: Finding[], how?: 'filled'): Promise<void> {
    const f: Finding = { ...errors[0], after: c.text || c.sel, ...(c.kind === 'text' || c.kind === 'pick' || c.kind === 'slide' ? { typed: true } : {}) }
    if (this.found.some((x) => x.kind === 'error' && x.file === f.file && x.line === f.line && x.text === f.text)) return
    if (this.trail.length > c.path.length + 1 || how) {
      if (!(await this.fresh()) || !(await this.replay(c.path))) return
      if (how) await this.eye('fill()')
      const at = await this.eye<Control>(`find(${JSON.stringify(c.way)})`)
      const again = at && (c.kind === 'submit' && c.form !== undefined && how ? await this.eye<After>(`form(${JSON.stringify(c.form)},${at.id},${SILENT})`) : await this.eye<After>(`go(${at.id},${SILENT})`))
      const { errors: more, ours } = await this.news()
      this.trail.push(c)
      if (!again?.hit || ours || !more.some((x) => x.text === f.text)) return
    }
    this.found.push(f)
  }

  /** What a press did to the page as a whole. Looked at closely only where something seems off. */
  private slides = new Set<string>()
  private async shape(c: Item, again = false): Promise<boolean> {
    const at = this.size === PHONE ? 'phone' : 'desk'
    const off = (w: Wrong): Finding | null =>
      !w.any ? { kind: 'breaks', how: 'empty' }
        : w.far ? { kind: 'breaks', how: 'wide', over: w.far, selector: w.sel }
        : w.unseen ? { kind: 'breaks', how: 'unseen', selector: w.sel }
          : w.over >= 24 && w.over > this.ready.over + 20 ? { kind: 'breaks', how: 'wide', over: w.over }
            : w.out >= 24 ? { kind: 'breaks', how: 'wide', over: w.out, selector: w.sel }
              : w.inside < 0.35 && w.was > 0.85 ? { kind: 'breaks', how: 'gone' } : null
    let w = await this.eye<Wrong>('quick()')
    if (!w) return false
    const opened = w.opened > 0
    if (!w.had || !off(w)) return opened
    // What slides in and is well once it is there needs no second wait.
    const first = off(w)!, mark = `${this.size.width}|${first.how}|${w.sel}`
    if (this.slides.has(mark)) return opened
    w = await this.eye<Wrong>('wrong()')
    const f = w && off(w)
    if (!f) { if (w) this.slides.add(mark); return opened }
    if (!again && this.trail.length > c.path.length + 1) {
      // Only what one press does to the page as it opens counts, not what is left of the presses before.
      if (!(await this.fresh()) || !(await this.replay(c.path))) return opened
      const now = await this.eye<Control>(`find(${JSON.stringify(c.way)})`)
      const r = now && (await this.eye<After>(`go(${now.id},${SILENT})`))
      this.trail.push(c)
      if (!r?.changed || !r.hit) return opened
      return this.shape(c, true)
    }
    const kept = { ...f, text: c.text || c.sel, at: at as 'desk' | 'phone' }
    if (!this.found.some((x) => x.kind === 'breaks' && x.text === kept.text)) this.found.push(kept)
    await this.fresh()
    return opened
  }

  /** A form is sent empty, and then filled in the way a person would. */
  private async submit(c: Item): Promise<Outcome | null> {
    const empty = await this.press(c)
    if (!empty || empty.unclear || c.form === undefined || (this.kind === 'app' && c.method !== 'get')) return empty
    const send = async (): Promise<{ r: Outcome; mute: boolean; clear: boolean } | null> => {
      const now = await this.eye<Control>(`find(${JSON.stringify(c.way)})`)
      if (now?.kind !== 'submit' || now.form === undefined) return null
      const raw = await this.eye<After>(`form(${JSON.stringify(now.form)},${now.id},${SILENT})`, 5_000)
      if (!raw || raw.gone) return null
      const went = [...this.left]
      const r = await this.weigh({ ...c, ...now }, raw, 'filled')
      if (!r) return null
      // Sent the old way to a page that is only a file: it opens anew, and what was written is gone without a word.
      const round = went.length > 0 && !c.does && !c.action && went.every((u) => this.own(u) && u.replace(/[?#].*$/, '') === this.now.replace(/[?#].*$/, '')) && !(await this.eye<boolean>('params()'))
      return { r, mute: round || (!went.length && (!r.changed || raw.emptied || (!!raw.same && !SHOWN.test(c.text)))), clear: !r.unclear && raw.good !== false && !raw.late && !raw.loop && !!raw.n }
    }
    // What it said to the empty form would be gone with the next press, and that is no answer.
    if (empty.changed && (!(await this.fresh()) || !(await this.replay(c.path)))) return empty
    const one = await send()
    if (!one) return empty
    if (one.mute && one.clear) {
      if (!(await this.fresh()) || !(await this.replay(c.path))) return empty
      const two = await send()
      if (two?.mute && two.clear && !this.found.some((f) => f.kind === 'silent' && f.text === c.text)) this.found.push({ kind: 'silent', text: c.text || c.sel, selector: c.sel })
      return { ...one.r, changed: false, unclear: true }
    }
    return { ...one.r, changed: one.r.changed || empty.changed }
  }

  private async filled(works: Item[]): Promise<void> {
    if (!works.length || !(await this.fresh())) return
    await this.eye('fill()')
    // What typing alone brings about was heard when each box was tried.
    await this.news()
    for (const c of works) {
      if (this.over || this.unsure) return
      const at = await this.eye<Control>(`find(${JSON.stringify(c.way)})`)
      if (!at || at.kind !== c.kind || at.text !== c.text) continue
      const r = await this.eye<After>(`go(${at.id},300)`)
      if (r) await this.weigh({ ...at, path: [] }, r, 'filled')
    }
  }

  /** It listens, and nothing came of it. Pressed with the mouse on the page as it opens, and again when the page was used. */
  private async sure(c: Item, works: Item[]): Promise<void> {
    if (c.chosen || c.down || LATER.test(c.text) || (c.kind === 'jump' && c.goal && c.there) || (c.kind === 'jump' && c.home)) return
    if (!(await this.fresh()) || !(await this.replay(c.path)) || this.ready.loop) return
    const here = async (): Promise<Control | null> => {
      const at = await this.eye<Control>(`find(${JSON.stringify(c.way)})`)
      return at && at.text === c.text && at.kind === c.kind ? at : null
    }
    let at = await here()
    const spot = at && (await this.eye<{ x: number; y: number; hit: boolean }>(`aim(${at.id})`))
    if (!at || !spot?.hit) return
    const quiet = async (r: After | null): Promise<boolean> => {
      const { errors, ours } = await this.news()
      return !!r && !r.changed && !r.late && !r.loop && !errors.length && !ours && !this.left.splice(0).length
    }
    if (!(await quiet(await this.click(at)))) return
    for (const o of [...works.filter((o) => o.group === c.group), ...works.filter((o) => o.group !== c.group)].filter((o) => keyOf(o) !== keyOf(c) && !o.path.length).slice(0, 3)) {
      const it = await this.eye<Control>(`find(${JSON.stringify(o.way)})`)
      if (it) await this.eye(`go(${it.id},300)`)
    }
    await this.news()
    this.left = []
    at = await here()
    const gone = !at || !(await this.eye<boolean>(`see(${at.id})`))
    if (!gone && !(await quiet(await this.eye<After>(`go(${at!.id},${SILENT})`)))) return
    // The others led away from it.
    if (gone && (!(await this.fresh()) || !(await this.replay(c.path)))) return
    await this.eye('fill()')
    await this.news()
    at = await here()
    if (!at || !(await quiet(await this.eye<After>(`go(${at.id},${SILENT})`)))) return
    this.spots(c.kind === 'jump' ? 'nowhere' : 'dead', c)
  }

  /** Which of the boxes to search, sort or filter with were read by now. */
  private async asked(): Promise<void> {
    for (const [k, c] of this.boxes) {
      const at = await this.eye<Control>(`find(${JSON.stringify(c.way)})`, 500)
      if (at && at.kind === c.kind && (await this.eye<boolean>(`read(${at.id})`, 500))) this.boxes.delete(k)
    }
  }

  // ----- keys -----

  /** The same game twice, once with its keys and once without: is there any difference at all? */
  private async keys(said: string[], all: Item[], opened?: Item): Promise<void> {
    await this.clock(true)
    try {
      const starts = all.filter((c) => c.kind === 'press' && c.any && !c.native)
      const go = starts.filter((c) => START.test(c.text))
      const ways: (Item | null)[] = opened ? [opened] : go.length ? [go[0], null] : [null]
      if (!opened) ways.push(...starts.filter((c) => !go.includes(c)).slice(0, 4))
      const still = new Map<Item | null, number | null>()
      const play = async (first: Item | null, keys: string[]): Promise<number | null> => {
        if (this.over || !(await this.fresh(true))) return null
        const step = (n: number): Promise<number | null> => this.cdp<{ result?: { value?: number } }>('Runtime.evaluate', { expression: `window[Symbol.for(${JSON.stringify(this.key)})](${n})`, awaitPromise: true, returnByValue: true }, 2_500).then((r) => r?.result?.value ?? null)
        await pause(60)
        await step(12)
        for (const p of first ? [...first.path, first] : []) {
          const at = await this.eye<Control>(`find(${JSON.stringify(p.way)})`)
          if (!at || !(await this.eye(`go(${at.id},60)`))) return null
          await step(30)
        }
        await this.eye('board()')
        await step(20)
        for (const k of keys) {
          const p = KEYS[k]
          await this.cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...p })
          await step(8)
          await this.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...p, text: undefined })
          await step(5)
        }
        if (!keys.length) for (const n of said.flatMap((g) => GROUPS[g])) { void n; await step(8); await step(5) }
        const h = await step(6)
        const { errors, ours } = await this.news()
        if (ours) this.unsure = true
        if (errors.length && !ours && !this.found.some((f) => f.kind === 'error' && f.text === errors[0].text)) this.found.push({ ...errors[0], after: keys.length ? NAMES[said[0]] : first?.text || '', ...(keys.length ? { typed: true } : {}) })
        return errors.length ? null : h
      }
      const every = said.flatMap((g) => GROUPS[g])
      for (const first of ways) {
        const a = await play(first, [])
        const b = a === null ? null : await play(first, every)
        // Not to be compared: an error, or it did not come up.
        if (a === null || b === null) return
        still.set(first, a)
        if (a === b) continue
        // It listens. To each of the ways it names?
        if (said.includes('arrows') && said.includes('wasd')) for (const g of ['arrows', 'wasd']) {
          const alone = GROUPS[g]
          const with_ = await play(first, alone)
          const without = with_ === null ? null : await play(first, alone.map(() => 'none'))
          if (with_ !== null && with_ === without) this.found.push({ kind: 'keys', text: NAMES[g] })
        }
        return
      }
      if (still.size && !this.over) this.found.push({ kind: 'keys', text: said.map((g) => NAMES[g]).join(' and ') })
    } finally {
      await this.clock(false)
      this.tried.add('keys')
    }
  }
}

const key = (key: string, code: string, n: number, text?: string): object => ({ key, code, windowsVirtualKeyCode: n, nativeVirtualKeyCode: n, ...(text ? { text } : {}) })
const KEYS: Record<string, object> = {
  ArrowLeft: key('ArrowLeft', 'ArrowLeft', 37), ArrowUp: key('ArrowUp', 'ArrowUp', 38), ArrowRight: key('ArrowRight', 'ArrowRight', 39), ArrowDown: key('ArrowDown', 'ArrowDown', 40),
  w: key('w', 'KeyW', 87, 'w'), a: key('a', 'KeyA', 65, 'a'), s: key('s', 'KeyS', 83, 's'), d: key('d', 'KeyD', 68, 'd'), ' ': key(' ', 'Space', 32, ' '), none: key('F15', 'F15', 126), Escape: key('Escape', 'Escape', 27), Enter: key('Enter', 'Enter', 13, '\r'), '7': key('7', 'Digit7', 55, '7'), '8': key('8', 'Digit8', 56, '8'), '1': key('1', 'Digit1', 49, '1'), '+': key('+', 'NumpadAdd', 107, '+'),
}
const GROUPS: Record<string, string[]> = { arrows: ['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'], wasd: ['d', 'w', 'a', 's', 'd'], space: [' ', ' '], esc: ['Escape'], typing: ['7', '8', '+', '1', 'a', 'Enter'] }
const NAMES: Record<string, string> = { arrows: 'the arrow keys', wasd: 'W, A, S and D', space: 'the space bar', esc: 'Esc', typing: 'the keyboard' }
const START = /\b(start|play|begin|new game|go|launch|spielen|starten|los|neues spiel|igraj|po(č|c)ni)\b|^\s*▶/i

/** The keys a page says it is used with. */
export function keysIn(says: string): string[] {
  const out: string[] = []
  if (/\barrow[ -]?keys?\b|\b(use|with|press) (the )?arrows\b|\barrows (to|or|\/|and)\b|\b(or|\/) arrows\b|pfeiltasten|strelic(e|ama)|cursor keys|[←→↑↓⬅➡⬆⬇]\s*[/,·|]?\s*[←→↑↓⬅➡⬆⬇]/i.test(says)) out.push('arrows')
  if (/\bWASD\b|\bW[\s,/·]*A[\s,/·]*S[\s,/·]*D\b/.test(says)) out.push('wasd')
  if (/\bspace ?bar\b|\b(press|hit|tap|use|or) space\b|\bspace (to|jumps?|shoots?|fires?|starts?|pauses?)\b|\bspace\s*[=:–—-]\s*\w|leertaste|razmaknic/i.test(says)) out.push('space')
  if (/\besc(ape)?\b(?: key)? (?:to|closes?|cancels?|stops?|pauses?)\b|\b(press|hit|or|use) esc(ape)?\b/i.test(says)) out.push('esc')
  if (/\bkeyboard works\b|\b(use|using|type on|type with|play with|works? with|or) (the|your|a) keyboard\b|tastatur (geht|funktioniert)|mit der tastatur/i.test(says)) out.push('typing')
  return out
}

/** A link to somewhere else is not followed, only read: could it be an address at all? */
function goodWeb(c: Control): boolean {
  const raw = (c.href || '').trim()
  if (!raw) return true
  try {
    const u = new URL(raw, 'https://a.invalid')
    if (!/^https?:$/.test(u.protocol)) return /^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^h?t?tp?s?:/i.test(raw)
    return u.hostname === 'localhost' || /^[\d.]+$/.test(u.hostname) || u.hostname.startsWith('[') || (u.hostname.includes('.') && !/^\.|\.$|\.\./.test(u.hostname) && u.hostname !== 'a.invalid')
  } catch { return false }
}

/** Of a small site, as many more of its pages are tried, as long as the time lasts. */
const BESIDES = 5

async function tryAll(kind: Kind, address: (page: string | undefined, was: string) => string, there: (url: string) => Promise<boolean>): Promise<Pressed> {
  const t = Date.now(), end = t + PRESS_MS - 1_300
  const found: Finding[] = []
  const done = new Set<string>()
  const queue: (string | undefined)[] = [undefined]
  let tried = 0, unsure = false, whole = true
  while (queue.length && done.size <= BESIDES && (!done.size || Date.now() < end - 1_800)) {
    const page = queue.shift()
    const both: Both = { wide: new Set(), boxes: new Map(), taken: new Map(), works: [] }
    const hands = await Promise.all(HANDS.map(async ([role, second]) => new Hands(kind, role, second, both, (was) => address(page, was), there, await room(kind, second ? `${role}2` : role), end)))
    try {
      await Promise.all(hands.map(async (h) => {
        if (!(await within(h.start().then(() => h.all()).then(() => true), Math.max(1, end + 400 - Date.now())))) h.left_ = true
      }))
      if (!done.size) done.add(new URL(hands[0].at).pathname)
      done.add(page || '')
      const lost = hands.some((h) => h.lost), wary = hands.some((h) => h.unsure)
      tried += new Set(hands.flatMap((h) => [...h.tried])).size
      unsure ||= wary
      whole &&= !hands.some((h) => h.left_)
      if (lost) { if (!page) return { tried: 0, ms: Date.now() - t }; continue }
      // Boxes to search with that nothing has ever asked, whatever was pressed.
      const mute: Finding[] = both.boxes.size && !wary && !hands.some((h) => h.left_) ? [{ kind: 'dead', spots: [...both.boxes.values()].map((c) => ({ text: c.text, selector: c.sel })) }] : []
      const name = page && decodeURIComponent(page).replace(/^\//, '')
      for (const f of [...hands.flatMap((h) => h.found), ...mute]) {
        // What every page has (its menu, its foot) is said once.
        const spots = f.spots?.filter((x) => !found.some((o) => o.kind === f.kind && o.spots?.some((y) => y.text === x.text && y.to === x.to)))
        if (spots ? spots.length : !found.some((o) => o.kind === f.kind && o.text === f.text && o.file === f.file && o.line === f.line)) found.push({ ...f, ...(spots ? { spots } : {}), ...(name ? { page: name } : {}) })
      }
      for (const p of hands[0].leads) if (!done.has(p) && !queue.includes(p)) queue.push(p)
    } finally {
      for (const h of hands) h.stop()
    }
  }
  if (queue.length) whole = false
  const said = cleanFindings(found)
  return { tried, whole, ms: Date.now() - t, ...(said.length || !unsure ? { found: said } : {}) }
}

let line: Promise<unknown> = Promise.resolve()
/** One page at a time. */
const inLine = <T>(job: () => Promise<T>): Promise<T> => { const next = line.then(job, job); line = next.catch(() => undefined); return next }

/** `target` is a file, or the address of a running program. Null when it cannot be opened here. */
export const pressAll = (kind: Kind, target: string, bound: string): Promise<Pressed | null> => inLine(async () => {
  if (kind === 'page') {
    const from = await siteFolder(target, bound)
    if (!from) return null
    const mine = new Set<string>()
    // Another name each time: nothing one press left behind is there for the next.
    const address = (page: string | undefined, was: string): string => {
      if (was) sites.delete(new URL(was).hostname)
      const site: Site & { used: Set<string> } = { id: randomBytes(12).toString('hex'), ...from, online: true, asked: new Set<string>(), used: new Set<string>() }
      sites.set(site.id, site)
      mine.add(site.id)
      return page ? new URL(page, siteUrl(site)).href : siteUrl(site)
    }
    const top = path.resolve(bound)
    try {
      return await tryAll('page', address, async (url) => {
        const u = new URL(url)
        if (u.protocol !== `${SITE_SCHEME}:`) return true
        const parts = siteParts(u.pathname)
        if (!parts?.length) return true
        for (let d = path.dirname(path.join(from.root, from.page)); ; d = path.dirname(d)) {
          const st = await fs.promises.stat(path.join(d, ...parts)).catch(() => null)
          if (st?.isFile() || (st && (await fs.promises.stat(path.join(d, ...parts, 'index.html')).catch(() => null)))) return true
          if (d === from.root || path.relative(top, d).startsWith('..') || d === path.dirname(d)) return false
        }
      })
    } finally {
      for (const id of mine) sites.delete(id)
    }
  }
  const u = new URL(target)
  if (u.protocol !== 'http:' || !/^(localhost|127\.0\.0\.1)$/.test(u.hostname) || u.username || u.password) return null
  const all = await Promise.all(HANDS.map(([r, second]) => room('app', second ? `${r}2` : r))), ses = all[0]
  ear.host = u.host
  for (const s of all) await s.setProxy({ mode: 'fixed_servers', proxyRules: NOWHERE, proxyBypassRules: `<-loopback>;${ear.host}` })
  try {
    return await tryAll('app', (page) => (page ? new URL(page, u).href : u.href), async (url) => {
      const r = await within(ses.fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(1_500) }), 1_600)
      void r?.body?.cancel().catch(() => undefined)
      return !(r && (r.status === 404 || r.status === 410))
    })
  } finally {
    ear.host = ''
    await Promise.all(all.flatMap((s) => [s.clearStorageData(), s.clearCache(), s.closeAllConnections()])).catch(() => undefined)
  }
})
