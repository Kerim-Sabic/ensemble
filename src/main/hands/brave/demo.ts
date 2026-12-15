import fs from 'node:fs'
import path from 'node:path'
import type { BraveStatus, BraveTabInfo } from '@shared/types'
import type { BraveDriver, BrowserFactory, BrowserHooks, BrowserSurface, PagePoint, PageSnapshot, Picture } from '../types'

// A pretend "your browser" for the demo team and for checks: a Brave that is always connected, with a few
// invented tabs the person "has open" (docs, a shop they are signed in to, a local page). Nothing here
// reaches a real browser or the network. Tabs are kept in memory. A tab's page is either drawn by the app's
// own offscreen browser from a small local file (the demo window, so pictures show something real), or is a
// canned page held in memory (a plain terminal, which has no browser to draw with). Free of Electron.

/** The same shape as the real bridge, so the app can hold either. */
export type DemoBrave = BraveDriver & {
  start(): Promise<void>
  stop(): Promise<void>
  pair(): { code: string; expiresAt: number }
  unpair(): void
  folder: string
  /** For checks: the extension goes away (the browser was closed) or comes back. */
  setConnected(on: boolean): void
  /** For checks: who the browser currently shows as working in each tab, by tab number. */
  marks(): Record<number, { agent: string; doing: string; color?: string }>
}

export interface DemoBraveOptions {
  /** Draws each tab for the demo window. Left out, tabs are canned pages in memory. */
  browser?: BrowserFactory
  /** Where the drawn pages are written (needed with `browser`), and what the extension folder is shown as. */
  dataDir?: string
}

type Part =
  | { kind: 'link'; label: string; to: string }
  | { kind: 'button'; label: string; says: string }
  | { kind: 'textbox'; label: string }
  | { kind: 'password'; label: string }
  | { kind: 'dropdown'; label: string; options: string[] }

interface DemoPage {
  url: string
  file: string
  title: string
  heading: string
  lines: string[]
  parts: Part[]
}

const NORTHWIND = 'https://docs.northwind.example'
const HARBOR = 'https://shop.harboraudio.example'
const LOCAL = 'http://localhost:5173'

const PAGES: DemoPage[] = [
  {
    url: `${NORTHWIND}/pricing`,
    file: 'northwind-pricing.html',
    title: 'Pricing · Northwind docs',
    heading: 'Pricing',
    lines: ['Starter is $9 a month for one person.', 'Team is $29 a month for up to ten people.', 'Scale is $99 a month with no seat limit.', 'Pay for a year and two months are free on every plan.'],
    parts: [
      { kind: 'textbox', label: 'Search the docs' },
      { kind: 'link', label: 'Billing FAQ', to: `${NORTHWIND}/billing-faq` },
      { kind: 'button', label: 'Copy link to this page', says: 'Link copied.' },
    ],
  },
  {
    url: `${NORTHWIND}/billing-faq`,
    file: 'northwind-billing-faq.html',
    title: 'Billing FAQ · Northwind docs',
    heading: 'Billing FAQ',
    lines: ['Invoices are sent on the first of the month.', 'A plan can be changed at any time; the difference is charged or credited the same day.', 'Annual plans renew on the date they were bought.'],
    parts: [{ kind: 'link', label: 'Pricing', to: `${NORTHWIND}/pricing` }],
  },
  {
    url: `${HARBOR}/orders`,
    file: 'harbor-orders.html',
    title: 'Your orders · Harbor Audio',
    heading: 'Your orders',
    lines: ['Signed in as Ada.', 'Order HA-2041 · Tidewater headphones · Shipped, arriving Thursday.', 'Order HA-1987 · Quay desk speakers · Delivered 2 December.'],
    parts: [
      { kind: 'dropdown', label: 'Show', options: ['Last 30 days', 'This year', 'All orders'] },
      { kind: 'button', label: 'Track order HA-2041', says: 'HA-2041 left the depot this morning and arrives Thursday.' },
      { kind: 'link', label: 'Account', to: `${HARBOR}/account` },
    ],
  },
  {
    url: `${HARBOR}/account`,
    file: 'harbor-account.html',
    title: 'Account · Harbor Audio',
    heading: 'Account',
    lines: ['Signed in as Ada.', 'Change your password or your delivery address here.'],
    parts: [
      { kind: 'textbox', label: 'Delivery address' },
      { kind: 'password', label: 'Current password' },
      { kind: 'button', label: 'Save', says: 'Saved.' },
      { kind: 'link', label: 'Your orders', to: `${HARBOR}/orders` },
    ],
  },
  {
    url: `${LOCAL}/`,
    file: 'local-storefront.html',
    title: 'Storefront (local)',
    heading: 'Storefront',
    lines: ['A local preview of the shop the team is building.', 'Tidewater headphones · $129.'],
    parts: [
      { kind: 'textbox', label: 'Coupon code' },
      { kind: 'button', label: 'Add to cart', says: 'Added. The cart holds 1 item.' },
    ],
  },
]

const BLANK: DemoPage = { url: 'about:blank', file: 'new-tab.html', title: 'New tab', heading: '', lines: [], parts: [] }

/** A page for an address the demo does not know: it says so, and loads nothing. */
function otherPage(url: string): DemoPage {
  let host = url
  try {
    host = new URL(url).host || url
  } catch {
    /* shown as typed */
  }
  const file = `other-${Buffer.from(url).toString('hex').slice(0, 40)}.html`
  return { url, file, title: host, heading: host, lines: ['This is the demo browser. A scripted demo loads no real site, so this page stands in for', url], parts: [] }
}

function address(input: string): string {
  const url = input.trim()
  if (!url || url === 'about:blank') return 'about:blank'
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url
  return /^(localhost|127\.|\[::1\]|\d+\.\d+\.\d+\.\d+)/i.test(url) ? `http://${url}` : `https://${url}`
}

const same = (a: string, b: string): boolean => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase()
const pageFor = (url: string): DemoPage => (url === 'about:blank' ? BLANK : PAGES.find((p) => same(p.url, url)) || otherPage(url))

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The page as a small file of its own, for the app's offscreen browser to draw. Links go to the other files. */
function html(p: DemoPage): string {
  const part = (x: Part): string => {
    if (x.kind === 'link') return `<p><a href="${esc(pageFor(x.to).file)}">${esc(x.label)}</a></p>`
    if (x.kind === 'button') return `<p><button onclick="document.getElementById('said').textContent=this.dataset.says" data-says="${esc(x.says)}">${esc(x.label)}</button></p>`
    if (x.kind === 'dropdown') return `<p><label>${esc(x.label)} <select aria-label="${esc(x.label)}">${x.options.map((o) => `<option>${esc(o)}</option>`).join('')}</select></label></p>`
    return `<p><input type="${x.kind === 'password' ? 'password' : 'text'}" aria-label="${esc(x.label)}" placeholder="${esc(x.label)}"></p>`
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(p.title)}</title><style>
body{margin:0;font-family:'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;color:#202127;background:#f6f5f1}
header{height:54px;display:flex;align-items:center;padding:0 40px;background:#fff;border-bottom:1px solid #e6e2d9;font-weight:600;font-size:15px}
main{max-width:760px;margin:44px auto;padding:36px 44px;background:#fff;border-radius:16px;box-shadow:0 0 0 1px rgba(24,20,12,.08),0 12px 40px -18px rgba(24,20,12,.25)}
h1{margin:0 0 18px;font-size:30px}p{margin:10px 0;font-size:16px;line-height:1.55}
a{color:#2f62e0}button{font:inherit;padding:8px 16px;border-radius:9px;border:1px solid #d5d1c7;background:#f8f7f4;cursor:pointer}
input,select{font:inherit;padding:8px 12px;border-radius:9px;border:1px solid #d5d1c7;min-width:280px}#said{color:#1c9a55;min-height:24px}
</style></head><body><header>${esc(p.title.split(' · ').pop() || p.title)}</header><main>${p.heading ? `<h1>${esc(p.heading)}</h1>` : ''}${p.lines.map((l) => `<p>${esc(l)}</p>`).join('')}${p.parts.map(part).join('')}<p id="said"></p></main></body></html>`
}

interface Tab extends BraveTabInfo {
  /** Whoever is driving the tab now. Closing the tab tells them. */
  held: Set<{ gone(): void }>
}

const PASSWORD = 'That is a password box. Passwords are for the person to type: ask them to type it in their own browser.'

/** A tab as a canned page: enough of a browser for a terminal check to open, click, type and read. */
class CannedTab implements BrowserSurface {
  readonly width = 1280
  readonly height = 800
  private page: DemoPage
  private values = new Map<number, string>()
  private said = ''
  private past: string[] = []
  private ahead: string[] = []
  private closed = false
  private handle = { gone: (): void => this.close() }

  constructor(private tab: Tab, private hooks: BrowserHooks, private changed: () => void) {
    this.page = pageFor(tab.url)
    tab.held.add(this.handle)
  }

  private alive(): void {
    if (this.closed) throw new Error('That tab is no longer open.')
  }

  private show(url: string): void {
    this.page = pageFor(url)
    this.values.clear()
    this.said = ''
    this.tab.url = this.page.url
    this.tab.title = this.page.title
    this.changed()
    this.hooks.changed()
  }

  private part(ref: number | undefined): Part {
    const p = ref === undefined ? undefined : this.page.parts[ref - 1]
    if (!p) throw new Error(ref === undefined ? 'Say which element, by its number in the outline.' : `Nothing on the page has the number ${ref}. Use the numbers from the latest outline.`)
    return p
  }

  private at(ref: number, label: string): PagePoint {
    return { x: 200, y: 160 + ref * 44, label }
  }

  async navigate(url: string): Promise<void> {
    this.alive()
    if (!url.trim()) throw new Error('Give an address to open.')
    if (this.page.url !== 'about:blank') this.past.push(this.page.url)
    this.ahead = []
    this.show(address(url))
  }

  async history(dir: 'back' | 'forward' | 'reload'): Promise<boolean> {
    this.alive()
    if (dir === 'reload') {
      this.show(this.page.url)
      return true
    }
    const from = dir === 'back' ? this.past : this.ahead
    const to = from.pop()
    if (!to) return false
    ;(dir === 'back' ? this.ahead : this.past).push(this.page.url)
    this.show(to)
    return true
  }

  async snapshot(): Promise<PageSnapshot> {
    this.alive()
    const lines = [this.page.heading ? `# ${this.page.heading}` : '', ...this.page.lines]
    this.page.parts.forEach((p, i) => {
      const n = i + 1
      const value = this.values.get(n) || ''
      if (p.kind === 'link') lines.push(`[${n}] link ${JSON.stringify(p.label)}`)
      else if (p.kind === 'button') lines.push(`[${n}] button ${JSON.stringify(p.label)}`)
      else if (p.kind === 'dropdown') lines.push(`[${n}] dropdown ${JSON.stringify(p.label)} (set to ${JSON.stringify(value || p.options[0])}, options: ${p.options.join(' / ')})`)
      else if (p.kind === 'password') lines.push(`[${n}] textbox ${JSON.stringify(p.label)} (empty)`)
      else lines.push(`[${n}] textbox ${JSON.stringify(p.label)} (${value ? `contains ${JSON.stringify(value)}` : 'empty'})`)
    })
    if (this.said) lines.push(this.said)
    return { url: this.page.url, title: this.page.title, outline: lines.filter(Boolean).join('\n'), refs: this.page.parts.length, scrollY: 0, scrollMax: 0, viewHeight: this.height, moreAbove: false, moreBelow: false, notes: [] }
  }

  async acceptNext(): Promise<void> {
    this.alive()
  }

  async click(target: { ref?: number; x?: number; y?: number }): Promise<PagePoint> {
    this.alive()
    if (target.ref === undefined) return { x: target.x ?? 0, y: target.y ?? 0, label: '' }
    const p = this.part(target.ref)
    const at = this.at(target.ref, p.label)
    if (p.kind === 'link') {
      this.past.push(this.page.url)
      this.ahead = []
      this.show(p.to)
    } else if (p.kind === 'button') this.said = p.says
    return at
  }

  async type(text: string, opts: { ref?: number; append?: boolean; submit?: boolean }): Promise<PagePoint | null> {
    this.alive()
    const p = this.part(opts.ref)
    if (p.kind === 'password') throw new Error(PASSWORD)
    if (p.kind !== 'textbox') throw new Error(`${JSON.stringify(p.label)} is not something to type into.`)
    const n = opts.ref as number
    this.values.set(n, (opts.append ? this.values.get(n) || '' : '') + text)
    if (opts.submit) this.said = `Showing results for ${JSON.stringify(this.values.get(n))}.`
    return this.at(n, p.label)
  }

  async select(ref: number, option: string): Promise<PagePoint> {
    this.alive()
    const p = this.part(ref)
    if (p.kind !== 'dropdown') throw new Error(`${JSON.stringify(p.label)} is not a dropdown.`)
    const hit = p.options.find((o) => o.toLowerCase() === option.trim().toLowerCase()) || p.options.find((o) => o.toLowerCase().includes(option.trim().toLowerCase()))
    if (!hit) throw new Error(`${JSON.stringify(p.label)} has no option ${JSON.stringify(option)}. It offers: ${p.options.join(' / ')}`)
    this.values.set(ref, hit)
    return this.at(ref, hit)
  }

  async press(): Promise<void> {
    this.alive()
  }

  async scroll(): Promise<void> {
    this.alive()
  }

  async find(text: string): Promise<boolean> {
    this.alive()
    return (await this.text()).toLowerCase().includes(text.trim().toLowerCase())
  }

  async text(): Promise<string> {
    this.alive()
    return [this.page.heading, ...this.page.lines, ...this.page.parts.map((p) => p.label), this.said].filter(Boolean).join('\n')
  }

  /** No browser draws this tab, so there is no picture of it. */
  async picture(): Promise<Picture | null> {
    return null
  }

  state(): { url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean } {
    return { url: this.page.url, title: this.page.title, loading: false, canGoBack: this.past.length > 0, canGoForward: this.ahead.length > 0 }
  }

  input(): void {}

  watch(): void {}

  close(): void {
    if (this.closed) return
    this.closed = true
    this.tab.held.delete(this.handle)
    this.hooks.closed()
  }
}

/**
 * A tab drawn by the app's own offscreen browser from the demo's local files. To the agent and in the chat it
 * carries the invented address, never the file's: the address shown is worked out from the file on screen.
 */
function drawnTab(tab: Tab, hooks: BrowserHooks, factory: BrowserFactory, dir: string, changed: () => void): BrowserSurface {
  const files = new Map<string, DemoPage>()
  const write = (p: DemoPage): string => {
    const file = path.join(dir, p.file)
    files.set(p.file.toLowerCase(), p)
    if (!fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(file, html(p))
    }
    return file
  }
  // Every page a link can lead to has to be on disk before it is clicked.
  for (const p of [BLANK, ...PAGES]) write(p)
  const shown = (fileUrl: string): DemoPage | undefined => files.get(decodeURIComponent(fileUrl.split(/[\\/]/).pop() || '').split(/[?#]/)[0].toLowerCase())
  let closed = false
  // The browser may report a change while it is still being made.
  let made: BrowserSurface | null = null
  const handle = { gone: (): void => made?.close() }
  const sync = (): void => {
    if (!made) return
    const st = made.state()
    const page = shown(st.url)
    const next = { url: page?.url ?? tab.url, title: st.title || page?.title || tab.title }
    if (next.url === tab.url && next.title === tab.title) return
    tab.url = next.url
    tab.title = next.title
    changed()
  }
  const inner = factory.create({
    frame: hooks.frame,
    changed: () => {
      if (closed) return
      sync()
      hooks.changed()
    },
    closed: () => {
      closed = true
      tab.held.delete(handle)
      hooks.closed()
    },
  })
  made = inner
  tab.held.add(handle)
  // The tab shows its page as soon as it is driven, like a tab that was already open.
  const ready = inner.navigate(write(pageFor(tab.url))).then(sync, () => undefined)
  const after = <T>(fn: () => Promise<T>): Promise<T> => ready.then(fn)
  const state = (): ReturnType<BrowserSurface['state']> => {
    const st = inner.state()
    return { ...st, url: shown(st.url)?.url ?? tab.url, title: st.title || tab.title }
  }
  return {
    width: inner.width,
    height: inner.height,
    navigate: (url) => after(() => inner.navigate(write(pageFor(address(url))))).then(sync),
    history: (d) => after(() => inner.history(d)).then((ok) => (sync(), ok)),
    snapshot: () => after(() => inner.snapshot()).then((s) => ({ ...s, url: state().url })),
    acceptNext: () => after(() => inner.acceptNext()),
    click: (t, o) => after(() => inner.click(t, o)).then((p) => (sync(), p)),
    // The app's own browser words its refusal for a browser the person can take over in the app. Here they type in their own.
    type: (text, o) =>
      after(() => inner.type(text, o)).catch((e: Error) => {
        throw /password box/i.test(e.message) ? new Error(PASSWORD) : e
      }),
    select: (ref, option) => after(() => inner.select(ref, option)),
    press: (keys) => after(() => inner.press(keys)),
    scroll: (d, n, at) => after(() => inner.scroll(d, n, at)),
    find: (text) => after(() => inner.find(text)),
    text: () => after(() => inner.text()),
    picture: (file) => after(() => inner.picture(file)),
    state,
    // The person works in their own browser, not through the app's picture of it.
    input: () => undefined,
    watch: (level) => inner.watch(level),
    close: () => inner.close(),
  }
}

export function createDemoBrave(opts: DemoBraveOptions = {}): DemoBrave {
  const tabs = new Map<number, Tab>()
  /** The glow and pill the real extension draws on a tab an agent is working in: here only remembered. */
  const marked = new Map<number, { agent: string; doing: string; color?: string }>()
  const listeners = new Set<(s: BraveStatus) => void>()
  let state: BraveStatus['state'] = 'connected'
  let nextId = 201
  const folder = path.join(opts.dataDir || '', 'brave-extension')
  const pagesDir = path.join(opts.dataDir || '', 'brave-demo')
  const add = (url: string, ours: boolean, active: boolean): Tab => {
    const page = pageFor(url)
    const tab: Tab = { id: ours ? nextId++ : 101 + tabs.size, windowId: 1, url: page.url, title: page.title, active, ours, held: new Set() }
    tabs.set(tab.id, tab)
    return tab
  }
  // What the person "has open": some docs, a shop they are signed in to, and a local page.
  add(`${NORTHWIND}/pricing`, false, true)
  add(`${HARBOR}/orders`, false, false)
  add(`${LOCAL}/`, false, false)

  const status = (): BraveStatus => ({
    state,
    port: 47118,
    ...(state === 'connected' ? { browser: 'Brave 158', extensionVersion: '1.0.0' } : {}),
    tabs: state === 'connected' ? tabs.size : 0,
    agentTabs: state === 'connected' ? [...tabs.values()].filter((t) => t.ours).length : 0,
    folder,
  })
  const tell = (): void => {
    const s = status()
    for (const cb of listeners) cb(s)
  }
  const connected = (): void => {
    if (state !== 'connected') throw new Error('Your browser is not connected: it is closed, or the Ensemble extension is stopped.')
  }
  const info = (t: Tab): BraveTabInfo => ({ id: t.id, windowId: t.windowId, url: t.url, title: t.title, active: t.active, ours: t.ours })
  const front = (tab: Tab): void => {
    for (const t of tabs.values()) if (t.windowId === tab.windowId) t.active = t === tab
  }
  const need = (tabId: number): Tab => {
    const tab = tabs.get(tabId)
    if (!tab) throw new Error('That tab is no longer open.')
    return tab
  }

  return {
    folder,
    status,
    onStatus(cb) {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    },
    async tabs() {
      connected()
      return [...tabs.values()].map(info)
    },
    async newTab(url, o) {
      connected()
      const tab = add(url ? address(url) : 'about:blank', true, false)
      if (o?.active !== false) front(tab)
      tell()
      return info(tab)
    },
    async activate(tabId) {
      connected()
      front(need(tabId))
    },
    async close(tabId) {
      connected()
      const tab = need(tabId)
      tabs.delete(tabId)
      marked.delete(tabId)
      for (const h of [...tab.held]) h.gone()
      if (tab.active) {
        const next = [...tabs.values()].find((t) => t.windowId === tab.windowId)
        if (next) next.active = true
      }
      tell()
    },
    surface(tabId, hooks) {
      connected()
      const tab = need(tabId)
      return opts.browser ? drawnTab(tab, hooks, opts.browser, pagesDir, tell) : new CannedTab(tab, hooks, tell)
    },
    activity(tabId, who) {
      if (state !== 'connected' || !tabs.has(tabId)) return
      if (who) marked.set(tabId, { ...who })
      else marked.delete(tabId)
    },
    marks: () => Object.fromEntries(marked),
    async start() {},
    async stop() {
      for (const tab of tabs.values()) for (const h of [...tab.held]) h.gone()
    },
    // The demo pairs with nothing: the code is only there for the Settings card to show.
    pair: () => ({ code: 'K7M2QX4DBJ5MVEZ6A2PV7CR4EF63', expiresAt: Date.now() + 10 * 60_000 }),
    unpair() {
      state = 'waiting'
      for (const tab of tabs.values()) for (const h of [...tab.held]) h.gone()
      tell()
    },
    setConnected(on) {
      const next = on ? 'connected' : 'paired'
      if (state === next) return
      state = next
      if (!on) marked.clear()
      if (!on) for (const tab of tabs.values()) for (const h of [...tab.held]) h.gone()
      tell()
    },
  }
}
