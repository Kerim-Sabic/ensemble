import fs from 'node:fs'
import { withTabCheck } from './brave/surface'
import path from 'node:path'
import { z } from 'zod'
import type { BraveTabInfo, HubEvent, Item, PermissionDecision, ScreenFrame, ScreenInput, ScreenKind, ScreenState, Settings } from '@shared/types'
import type { AgentSession } from '../session'
import type { TeamTool, ToolOutput } from '../providers/types'
import { truncate, uid } from '../util'
import { ACCENT } from '@shared/accents'
import { captionLabel, MAX_FRAMES, MAX_LIVE_FRAMES, parseClock, parseYouTube, PROBLEM_WORDS, sampleClock, unavailableTimes, WatchError, watchText } from '@shared/youtube'
import type { BraveDriver, BrowserSurface, DesktopShot, HandsDrivers, PagePoint, PageSnapshot } from './types'

// Gives agents hands: a web browser of their own, the person's own browser when they
// allow it, and the computer's real mouse, keyboard and screen. This file decides what
// they may do and records each step so the person can watch it live and replay it later;
// the drivers do the touching.

export interface HandsHost {
  dataDir: string
  allowVideo?(session: AgentSession): boolean
  settings(): Settings
  updateSettings(patch: Partial<Settings>): void
  emit(ev: HubEvent): void
  frame(f: ScreenFrame): void
  /** Stops an agent, as if the person had pressed Stop. */
  stop(chatId: string, accountId: string): void
  /** Which hands agents can be offered has changed: the person's browser connected, or went away. */
  changed?(): void
}

type ScreenItem = Extract<Item, { kind: 'screen' }>

interface Screen {
  key: string
  state: ScreenState
  surface?: BrowserSurface
  /** How many places show this screen as a small picture, and how many show it live. */
  watchers: number
  full: number
  idle?: NodeJS.Timeout
  /** In the person's own browser: which of their tabs this is. */
  tab?: number
  /** That tab is one the person opened themselves, not one an agent opened: it is let go of when the turn ends. */
  own?: boolean
}

/** How a page tool differs between the agents' own browser and the person's. */
interface PageUse {
  kind: ScreenKind
  /** A line said before everything else, naming whose browser this is. */
  head?(st: { title: string; url: string }): string
  /** Asking the person to sign in is for the agents' own browser: in theirs, they already are. */
  signIn: boolean
  /** Said first in the answer, for something done just before this step (a tab was opened). */
  note?: string
  unknown(action: string): string
}

const levelOf = (scr: { watchers: number; full: number }): 0 | 1 | 2 => (scr.full > 0 ? 2 : scr.watchers > 0 ? 1 : 0)

const BROWSER_IDLE_MS = 20 * 60 * 1000
const DESKTOP_IDLE_MS = 45 * 1000
const SHOT_W = 1280
const SHOT_H = 800

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const quote = (s: string, max = 44): string => `"${truncate(s.replace(/\s+/g, ' ').trim(), max)}"`
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined)
const pair = (v: unknown): [number, number] | undefined => {
  if (!Array.isArray(v) || v.length < 2) return undefined
  const x = num(v[0])
  const y = num(v[1])
  return x === undefined || y === undefined ? undefined : [x, y]
}
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
/**
 * An address as it will be opened in the person's own browser, or null when it is not a web address: a script,
 * a file, one of the browser's own pages. Those are not for an agent to open among the person's sign-ins.
 */
function webAddress(input: string): string | null {
  const typed = input.trim()
  if (typed === 'about:blank') return typed
  // "localhost:5173" and "example.com:8080" are hosts with a port, not schemes.
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) || /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(typed) ? typed : /^(localhost|127\.|\[::1\]|\d+\.\d+\.\d+\.\d+)(?=[:/]|$)/i.test(typed) ? `http://${typed}` : `https://${typed}`
  try {
    const u = new URL(full)
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.host ? full : null
  } catch {
    return null
  }
}
const NOT_WEB = "Only web addresses can be opened in the user's own browser. For a local file or anything else, use the built-in browser."

/** What changes something on a page of the person's, and so is asked about once for each site in a chat. Looking is not. */
const ACTS = new Set(['open', 'click', 'type', 'select', 'press'])
const BARRED = "The user stopped agents from controlling that tab (Cancel on the browser's bar), so it stays theirs in this chat. Open the page in a tab of your own with new_tab, or ask them."

function siteOf(url: string): string {
  try {
    const u = new URL(url)
    return u.protocol === 'file:' ? decodeURIComponent(u.pathname.split('/').pop() || 'a file') : u.host.replace(/^www\./, '')
  } catch {
    return truncate(url, 40)
  }
}

export class Hands {
  private screens = new Map<string, Screen>()
  /** Chats where the person has said yes to computer control. */
  private granted = new Set<string>()
  /** Who has the mouse right now. Only one agent can. */
  private driving: { session: AgentSession; idle?: NodeJS.Timeout; stream?: NodeJS.Timeout } | null = null
  private asks = new Map<string, AbortController>()
  private blocked = new Map<string, number>()
  private scale: { x: number; y: number } | null = null
  /** Chats where the person has said yes to agents using their own browser, and the sites in each they said yes to acting on. */
  private yoursChats = new Set<string>()
  private yoursSites = new Map<string, Set<string>>()
  /** Each agent's current tab in the person's browser, by session. Kept while the tab is let go of, so the next step finds it again. */
  private yoursTab = new Map<string, number>()
  /** A question to the person that is still open, shared by every agent waiting on the same answer. */
  private yoursAsks = new Map<string, Promise<PermissionDecision | 'gone'>>()
  private yoursAsking = new Map<string, Set<AbortController>>()
  /** One step at a time for each agent in the person's browser. */
  private yoursLine = new Map<string, Promise<unknown>>()
  private yoursOff?: () => void
  private browserEpoch = 0
  /** Who each session is, for telling a teammate whose tab it asked for. */
  private yoursWho = new Map<string, string>()
  /** A session whose tab a teammate took over while it was away, and what to tell it at its next step. */
  private yoursLost = new Map<string, string>()
  /** Tabs the person took back from agents (Cancel on the browser's bar), by chat. They stay theirs for the chat. */
  private yoursBarred = new Map<string, Set<number>>()

  /** A replacement profile can reuse a tab number. Neither tab handles nor
   * outstanding approvals are valid past a disconnect or a change of access. */
  revokeBrowser(): void {
    this.browserEpoch++
    this.yoursChats.clear()
    this.yoursSites.clear()
    this.yoursAsks.clear()
    for (const pending of this.yoursAsking.values()) for (const ask of pending) ask.abort()
    for (const tab of new Set(this.yoursTab.values())) this.drivers.brave?.activity(tab, null)
    this.yoursTab.clear()
    this.yoursLost.clear()
    this.yoursBarred.clear()
    for (const scr of [...this.screens.values()]) if (scr.state.kind === 'brave') scr.surface?.close()
  }

  constructor(
    private host: HandsHost,
    private drivers: HandsDrivers,
    /** How long an unused browser stays open (a parameter so a check need not wait for it). */
    private idleMs = BROWSER_IDLE_MS,
  ) {
    const brave = drivers.brave
    if (brave) {
      let usable = this.canUseYours
      this.yoursOff = brave.onStatus((status) => {
        this.host.emit({ type: 'brave', status })
        const now = this.canUseYours
        if (now === usable) return
        usable = now
        if (!now) this.revokeBrowser()
        // Agents are offered the tool only while the browser is there: let the hub build their tools again.
        this.host.changed?.()
      })
    }
  }

  get canBrowse(): boolean {
    return !!this.drivers.browser
  }

  /** YouTube videos can be watched (src/main/hands/video.ts). */
  get canWatch(): boolean {
    return !!this.drivers.video && this.abilities().browser
  }

  get canControl(): boolean {
    return !!this.drivers.desktop?.available()
  }

  /** The person's own browser is connected through the extension right now. */
  get canUseYours(): boolean {
    const status = this.drivers.brave?.status()
    return status?.state === 'connected' && !status.outdated && !status.error
  }

  /** Which hands an agent has right now, for its briefing. */
  abilities(): { browser: boolean; computer: boolean; yourBrowser: boolean } {
    const s = this.host.settings()
    return { browser: this.canBrowse && s.browser, computer: this.canControl && s.computer !== 'off', yourBrowser: this.canUseYours && s.yourBrowser !== 'off' }
  }

  states(): ScreenState[] {
    return [...this.screens.values()].map((s) => ({ ...s.state }))
  }

  private key(chatId: string, accountId: string, kind: ScreenKind): string {
    return `${chatId}:${accountId}:${kind}`
  }

  private publish(scr: Screen): void {
    if (scr.surface) Object.assign(scr.state, scr.surface.state())
    this.host.emit({ type: 'screen', screen: { ...scr.state } })
  }

  private drop(scr: Screen): void {
    if (!this.screens.delete(scr.key)) return
    if (scr.idle) clearTimeout(scr.idle)
    this.host.emit({ type: 'screen-closed', chatId: scr.state.chatId, accountId: scr.state.accountId, kind: scr.state.kind })
  }

  private shotFile(chatId: string, id: string): string {
    return path.join(this.host.dataDir, 'chats', chatId, 'screens', `${id}.jpg`)
  }

  // ───────────── steps in the transcript ─────────────

  private begin(session: AgentSession, surface: ScreenKind, action: string, doing: string): ScreenItem {
    const item: ScreenItem = { id: uid('s'), kind: 'screen', ts: Date.now(), surface, action, label: doing, status: 'running' }
    session.add(item)
    session.emit({ type: 'status', text: doing })
    if (surface === 'brave') this.yoursMark(session, doing)
    return item
  }

  private finish(session: AgentSession, item: ScreenItem, patch: Partial<ScreenItem>): void {
    session.patch(item.id, { status: 'done', durationMs: Date.now() - item.ts, ...patch })
    if (item.surface === 'brave') this.yoursMark(session, patch.label || item.label)
  }

  private fail(session: AgentSession, item: ScreenItem, error: string): void {
    session.patch(item.id, { status: 'error', error, durationMs: Date.now() - item.ts })
  }

  // ───────────── the browser ─────────────

  private browserFor(chatId: string, accountId: string): Screen {
    const key = this.key(chatId, accountId, 'browser')
    let scr = this.screens.get(key)
    if (scr?.surface) return scr
    if (!this.drivers.browser) throw new Error('This install cannot open a browser.')
    scr = { key, watchers: scr?.watchers || 0, full: scr?.full || 0, state: { chatId, accountId, kind: 'browser', active: false, width: 1280, height: 800 } }
    const mine = scr
    mine.surface = this.drivers.browser.create({
      frame: (jpeg, width, height) => this.host.frame({ key, width, height, data: jpeg }),
      changed: () => this.screens.get(key) === mine && this.publish(mine),
      closed: () => this.screens.get(key) === mine && this.drop(mine),
    })
    mine.state.width = mine.surface.width
    mine.state.height = mine.surface.height
    mine.surface.watch(levelOf(mine))
    this.screens.set(key, mine)
    return mine
  }

  private touch(scr: Screen): void {
    if (scr.idle) clearTimeout(scr.idle)
    scr.idle = setTimeout(() => {
      // A browser nobody has used for a while is closed to free its memory.
      if (!scr.state.active && scr.watchers === 0 && scr.full === 0) scr.surface?.close()
      else this.touch(scr)
    }, this.idleMs)
  }

  private pageText(snap: PageSnapshot, lead: string): string {
    const where =
      snap.scrollMax > 4
        ? `Scrolled ${Math.round((snap.scrollY / snap.scrollMax) * 100)}% of the way down a page about ${(1 + snap.scrollMax / Math.max(1, snap.viewHeight)).toFixed(1)} screens long.`
        : 'The whole page fits in view.'
    return [
      lead,
      ...snap.notes,
      `<page title="${snap.title.replace(/"/g, "'")}" address="${snap.url}">`,
      where,
      snap.moreAbove ? '(More of the page is above this: scroll up to list it.)' : '',
      snap.outline || '(Nothing on the page reads as text. Use the look action to see it.)',
      snap.moreBelow ? '(The page goes on below this: scroll down, or use find, to list more.)' : '',
      '</page>',
    ]
      .filter(Boolean)
      .join('\n')
  }

  private async useBrowser(session: AgentSession, a: Record<string, unknown>): Promise<string | ToolOutput> {
    if (!this.host.settings().browser) return 'The browser is switched off in Settings. Tell the user if the task needs it.'
    const { chat, account } = session
    if (str(a.action) === 'close') {
      const scr = this.screens.get(this.key(chat.id, account.id, 'browser'))
      scr?.surface?.close()
      return 'The browser is closed.'
    }
    return this.onPage(session, a, this.browserFor(chat.id, account.id), {
      kind: 'browser',
      signIn: true,
      unknown: (action) => `"${action}" is not something the browser tool does. Use open, click, type, select, press, scroll, back, forward, reload, find, look, read, wait, sign_in or close.`,
    })
  }

  /**
   * One step on a page: in an agent's own browser, or in a tab of the person's. The page is acted on the
   * same way in both; `use` holds what differs (whose it is, what the step is filed under, what is offered).
   */
  private async onPage(session: AgentSession, a: Record<string, unknown>, scr: Screen, use: PageUse): Promise<string | ToolOutput> {
    const action = str(a.action)
    const { chat } = session
    // A screen that closed while its step was waiting (idle, the chat closed, the tab taken back) is not acted on.
    if (!scr.surface) return { text: 'That did not work: the page was closed before the step could run. Open it again.', isError: true }
    const b = scr.surface as BrowserSurface
    this.touch(scr)
    if (!scr.state.active) {
      scr.state.active = true
      this.publish(scr)
    }
    const ref = num(a.ref)
    const xy = pair(a.coordinate)
    const text = str(a.text)
    const target = ref !== undefined ? { ref } : xy ? { x: xy[0], y: xy[1] } : undefined

    let doing: string
    switch (action) {
      case 'open':
        if (!str(a.url)) return 'Give the address to open in url.'
        doing = `Opening ${siteOf(/^[a-z]+:/i.test(str(a.url)) || /^[a-zA-Z]:[\\/]/.test(str(a.url)) ? str(a.url) : `https://${str(a.url)}`)}`
        break
      case 'click':
        if (!target) return 'Say what to click: a number from the outline in ref, or a position from a picture in coordinate.'
        doing = 'Clicking'
        break
      case 'type':
        doing = text.length > 60 ? `Typing ${text.length} characters` : `Typing ${quote(text)}`
        break
      case 'select':
        if (ref === undefined || !text) return 'For select, give the dropdown in ref and the option in text.'
        doing = `Choosing ${quote(text)}`
        break
      case 'press':
        if (!str(a.key)) return 'Give the key to press in key, for example Enter or Control+A.'
        doing = `Pressing ${str(a.key)}`
        break
      case 'scroll':
        doing = `Scrolling ${str(a.direction) || 'down'}`
        break
      case 'back':
        doing = 'Going back'
        break
      case 'forward':
        doing = 'Going forward'
        break
      case 'reload':
        doing = 'Reloading the page'
        break
      case 'find':
        if (!text) return 'Give the words to look for in text.'
        doing = `Looking for ${quote(text)}`
        break
      case 'look':
        doing = 'Looking at the page'
        break
      case 'read':
        doing = 'Reading the page'
        break
      case 'wait':
        doing = 'Waiting for the page'
        break
      case 'sign_in':
        if (!use.signIn) return use.unknown(action)
        {
          const u = str(a.url)
          // A local file has a name rather than a site.
          const site = !u ? '' : /^[a-zA-Z]:[\\/]/.test(u) ? u.split(/[\\/]/).pop() || '' : siteOf(/^[a-z]+:/i.test(u) ? u : `https://${u}`)
          doing = site ? `Asking you to sign in to ${site}` : 'Asking you to sign in'
        }
        break
      default:
        return use.unknown(action)
    }

    const step = this.begin(session, use.kind, action, doing)
    try {
      let lead = ''
      let did = doing
      let at: PagePoint | null | undefined
      if (a.accept === true) await b.acceptNext()
      switch (action) {
        case 'sign_in': {
          // The page goes up first, so the user lands on it, then the agent waits for them.
          if (str(a.url)) await b.navigate(str(a.url))
          const site = siteOf(b.state().url || str(a.url)) || 'the site'
          const ok = await session.askSignIn(site, b.state().url || str(a.url), text)
          did = ok ? `You signed in to ${site}` : `You did not sign in to ${site}`
          lead = ok
            ? `The user says they have signed in to ${site} in your browser. The sign-in is kept for the whole team, so next time it is already done. Check the page below and carry on.`
            : `The user did not sign in to ${site}. Carry on without it if you can, or say in your reply what you could not do and why.`
          break
        }
        case 'open':
          await b.navigate(str(a.url))
          did = `Opened ${siteOf(b.state().url || str(a.url))}`
          lead = `${did}.`
          break
        case 'click':
          at = await b.click(target as { ref?: number; x?: number; y?: number })
          did = at.label ? `Clicked ${quote(at.label)}` : 'Clicked'
          lead = `${did}.`
          break
        case 'type':
          at = await b.type(text, { ref, append: a.append === true, submit: a.submit === true })
          did = `${text.length > 60 ? `Typed ${text.length} characters` : `Typed ${quote(text)}`}${at?.label ? ` into ${quote(at.label, 30)}` : ''}${a.submit === true ? ' and pressed Enter' : ''}`
          lead = `${did}.`
          break
        case 'select':
          at = await b.select(ref as number, text)
          did = `Chose ${quote(at.label)}`
          lead = `${did}.`
          break
        case 'press':
          await b.press(str(a.key))
          did = `Pressed ${str(a.key)}`
          lead = `${did}.`
          break
        case 'scroll': {
          const dir = (['up', 'down', 'left', 'right'] as const).find((d) => d === a.direction) || 'down'
          await b.scroll(dir, num(a.amount) ?? 1, target)
          did = `Scrolled ${dir}`
          lead = `${did}.`
          break
        }
        case 'back':
        case 'forward':
        case 'reload': {
          const ok = await b.history(action)
          did = action === 'reload' ? 'Reloaded the page' : ok ? `Went ${action}` : `Could not go ${action}`
          lead = ok ? `${did}.` : `There is no page to go ${action} to.`
          break
        }
        case 'find': {
          const ok = await b.find(text)
          did = ok ? `Found ${quote(text)}` : `Did not find ${quote(text)}`
          lead = ok ? `${did} and scrolled to it.` : `${quote(text)} does not appear on this page.`
          break
        }
        case 'wait':
          await sleep(Math.max(0.2, Math.min(30, num(a.amount) ?? 2)) * 1000)
          did = 'Waited'
          lead = 'Waited.'
          break
        case 'look':
          did = 'Looked at the page'
          break
        case 'read':
          did = 'Read the page'
          break
      }
      return await this.shown(session, scr, step, use, { action, did, lead, at, picture: action === 'look', whole: action === 'read' })
    } catch (e) {
      const why = (e as Error).message
      this.fail(session, step, why)
      this.publish(scr)
      return { text: `That did not work: ${why}`, isError: true }
    }
  }

  /** A step is done: its picture is kept with it, and the agent is told what the page shows now. */
  private async shown(
    session: AgentSession,
    scr: Screen,
    step: ScreenItem,
    use: PageUse,
    done: { action: string; did: string; lead: string; at?: PagePoint | null; picture?: boolean; whole?: boolean },
  ): Promise<string | ToolOutput> {
    const b = scr.surface as BrowserSurface
    const { at, did } = done
    if (at) scr.state.pointer = { x: at.x / b.width, y: at.y / b.height, action: done.action, label: did, ts: Date.now() }
    const file = this.shotFile(session.chat.id, step.id)
    const pic = await b.picture(file).catch(() => null)
    const st = b.state()
    this.finish(session, step, { label: did, url: st.url || undefined, shot: pic ? file : undefined, x: at ? at.x / b.width : undefined, y: at ? at.y / b.height : undefined })
    this.publish(scr)
    this.touch(scr)

    const head = [use.head?.(st), use.note].filter(Boolean).join('\n')
    const under = (body: string): string => (head ? `${head}\n${body}` : body)
    if (done.whole) {
      const body = truncate((await b.text()).trim(), 30000)
      return under(`<page title="${st.title.replace(/"/g, "'")}" address="${st.url}">\n${body || '(The page has no text.)'}\n</page>`)
    }
    const snap = await b.snapshot()
    const out = under(this.pageText(snap, done.lead))
    if (done.picture && pic) {
      return { text: `${out}\n\nThe picture shows the part of the page in view, ${pic.width} by ${pic.height} pixels. A position in it can be passed as coordinate.`, images: [{ data: pic.data, mime: 'image/jpeg' }] }
    }
    return out
  }

  // ───────────── the person's own browser ─────────────

  /** What the connected browser is called: "Brave", from "Brave 158". */
  private yoursName(): string {
    return (this.drivers.brave?.status().browser || 'Brave').replace(/\s+[\d.]+$/, '') || 'Brave'
  }

  private yoursUse(note?: string): PageUse {
    const name = this.yoursName()
    return {
      kind: 'brave',
      signIn: false,
      note,
      head: (st) => `Your ${name} · ${truncate((st.title || siteOf(st.url) || 'New tab').replace(/\s+/g, ' ').trim(), 80)}`,
      unknown: (action) => `"${action}" is not something the your_browser tool does. Use tabs, new_tab, switch_tab, close_tab, open, click, type, select, press, scroll, back, forward, reload, find, look, read or wait.`,
    }
  }

  /** Asks the person once, however many agents are waiting on the same answer. */
  private async askYours(share: string, session: AgentSession, ask: { title: string; detail: string; canRemember: boolean }): Promise<PermissionDecision> {
    for (;;) {
      const open = this.yoursAsks.get(share)
      if (open) {
        const answer = await open
        if (answer !== 'gone') return answer
        // Whoever asked left before the person answered. Ask again, unless this agent has stopped too.
        if (!session.busy) return 'deny'
        continue
      }
      const ac = new AbortController()
      const mine = this.yoursAsking.get(session.key) || new Set<AbortController>()
      this.yoursAsking.set(session.key, mine.add(ac))
      const asked: Promise<PermissionDecision | 'gone'> = session
        .askPermission({ toolName: 'mcp__team__your_browser', title: ask.title, detail: ask.detail, input: {}, canRemember: ask.canRemember, signal: ac.signal })
        .then(
          ({ decision }) => (ac.signal.aborted ? 'gone' : decision),
          () => 'gone' as const,
        )
        .finally(() => {
          mine.delete(ac)
          if (this.yoursAsks.get(share) === asked) this.yoursAsks.delete(share)
        })
      this.yoursAsks.set(share, asked)
      const answer = await asked
      return answer === 'gone' ? 'deny' : answer
    }
  }

  /** Nothing is asked where the person switched the questions off, or gave the chat full access. */
  private yoursAsksOff(session: AgentSession): boolean {
    return this.host.settings().yourBrowser === 'on' || session.chat.permission === 'full'
  }

  /** The first use in a chat: the person says whether agents may work in their browser here at all. */
  private async mayUseYours(session: AgentSession): Promise<string | null> {
    const epoch = this.browserEpoch
    const chatId = session.chat.id
    if (this.yoursAsksOff(session) || this.yoursChats.has(chatId)) return null
    const name = this.yoursName()
    const decision = await this.askYours(`chat ${chatId}`, session, {
      title: `${session.account.name} wants to use your ${name}`,
      detail: `Agents in this chat can read open tabs with your sign-ins. They ask before acting on each new site. Stop in the extension clears these temporary approvals. “Always allow” skips both prompts for all chats and sites until you choose Ask first in Settings.`,
      canRemember: true,
    })
    if (epoch !== this.browserEpoch || decision === 'deny') return `The user did not allow use of their own browser in this chat. Use the built-in browser, or explain what you need theirs for.`
    if (decision === 'always') this.host.updateSettings({ yourBrowser: 'on' })
    this.yoursChats.add(chatId)
    return null
  }

  /** The first time an agent is about to change something on a site in this chat, the person is asked about that site. */
  private async mayActOn(session: AgentSession, site: string): Promise<string | null> {
    const epoch = this.browserEpoch
    const chatId = session.chat.id
    if (!site || this.yoursAsksOff(session) || this.yoursSites.get(chatId)?.has(site)) return null
    const name = this.yoursName()
    const decision = await this.askYours(`site ${chatId} ${site}`, session, {
      title: `Let ${session.account.name} act on ${site} in your ${name}?`,
      detail: `Agents in this chat can open pages, click and type on ${site} with your sign-in until the chat ends or you press Stop in the extension. They can already read open tabs.`,
      canRemember: false,
    })
    if (epoch !== this.browserEpoch || decision === 'deny') return `The user did not allow you to act on ${site} in their browser. You may still look at it and read it. Do the rest another way, or explain what you need it for.`
    const sites = this.yoursSites.get(chatId) || new Set<string>()
    this.yoursSites.set(chatId, sites.add(site))
    return null
  }

  /** The agent's screen onto one tab of the person's browser. Changing tab lets go of the one before. */
  private yoursScreen(session: AgentSession, tabId: number, ours: boolean): Screen {
    const brave = this.drivers.brave as BraveDriver
    const { chat, account } = session
    const key = this.key(chat.id, account.id, 'brave')
    const had = this.screens.get(key)
    if (had?.surface && had.tab === tabId) return had
    // Letting go of a tab does not close it: it is the person's browser.
    if (had?.tab !== undefined) this.yoursMark(session, null, had.tab)
    had?.surface?.close()
    const scr: Screen = { key, tab: tabId, own: !ours, watchers: had?.watchers || 0, full: had?.full || 0, state: { chatId: chat.id, accountId: account.id, kind: 'brave', active: false, width: 1280, height: 800 } }
    scr.surface = brave.surface(tabId, {
      frame: (jpeg, width, height) => this.host.frame({ key, width, height, data: jpeg }),
      changed: () => this.screens.get(key) === scr && this.publish(scr),
      closed: () => this.screens.get(key) === scr && this.drop(scr),
    })
    scr.state.width = scr.surface.width
    scr.state.height = scr.surface.height
    scr.surface.watch(levelOf(scr))
    this.screens.set(key, scr)
    this.yoursTab.set(session.key, tabId)
    this.yoursWho.set(session.key, account.name)
    this.yoursLost.delete(session.key)
    return scr
  }

  /**
   * One agent to a tab. The numbers an agent clicks by live in the page, so a second agent looking at the same
   * tab would renumber it under the first, which would then click the wrong thing. Returns the name of a
   * teammate at work in the tab; one that is away from it (its turn ended) hands it over and is told so.
   */
  private tabHolder(session: AgentSession, tabId: number): string | null {
    for (const [k, id] of [...this.yoursTab]) {
      if (id !== tabId || k === session.key) continue
      const scr = this.screens.get(`${k}:brave`)
      if (scr?.state.active || this.yoursLine.has(k)) return this.yoursWho.get(k) || 'A teammate'
      this.yoursTab.delete(k)
      this.yoursLost.set(k, `${session.account.name} took over tab ${tabId} while you were away from it.`)
      scr?.surface?.close()
    }
    return null
  }

  /** The person pressed Cancel on the browser's bar for this tab: agents in this chat leave it alone from here on. */
  private barRefused(session: AgentSession, scr: Screen): void {
    const why = (scr.surface as { refused?: string | null } | undefined)?.refused
    if (!why || scr.tab === undefined) return
    const barred = this.yoursBarred.get(session.chat.id) || new Set<number>()
    this.yoursBarred.set(session.chat.id, barred.add(scr.tab))
    this.yoursMark(session, null, scr.tab)
    this.forgetTab(scr.tab)
    scr.surface?.close()
  }

  private forgetTab(tabId: number): void {
    for (const [k, id] of this.yoursTab) if (id === tabId) this.yoursTab.delete(k)
  }

  /**
   * The person's browser shows on the tab itself who is working in it and what they are doing (the extension
   * draws it). `doing` null takes the mark off: the agent is done there, unless a teammate is still on that tab.
   */
  private yoursMark(session: AgentSession, doing: string | null, tabId = this.yoursTab.get(session.key)): void {
    if (tabId === undefined) return
    if (doing === null) {
      for (const [k, id] of this.yoursTab) if (id === tabId && k !== session.key && this.screens.get(`${k}:brave`)?.state.active) return
      this.drivers.brave?.activity(tabId, null)
      return
    }
    this.drivers.brave?.activity(tabId, { agent: session.account.name, doing, color: ACCENT[session.account.accent]?.to })
  }

  private tabLine(t: BraveTabInfo, mine: number | undefined): string {
    const marks = [t.ours ? 'opened by agents' : "the user's own", t.active ? 'in front' : '', t.id === mine ? 'your current tab' : ''].filter(Boolean).join(', ')
    return `[tab ${t.id}] ${JSON.stringify(truncate(t.title.replace(/\s+/g, ' ').trim() || 'Untitled', 70))} ${truncate(t.url, 120)} (${marks})`
  }

  /** One step at a time for each agent: two calls at once would otherwise ask twice and act on a page mid-change. */
  private useYours(session: AgentSession, a: Record<string, unknown>): Promise<string | ToolOutput> {
    const before = this.yoursLine.get(session.key) || Promise.resolve()
    const epoch = this.browserEpoch
    const next = () => epoch === this.browserEpoch ? this.yours(session, a) : 'Browser access changed. The queued step was cancelled.'
    const run = before.then(next, next)
    const settled = run.catch(() => undefined)
    this.yoursLine.set(session.key, settled)
    void settled.then(() => this.yoursLine.get(session.key) === settled && this.yoursLine.delete(session.key))
    return run
  }

  private async yours(session: AgentSession, a: Record<string, unknown>): Promise<string | ToolOutput> {
    const epoch = this.browserEpoch
    const changed = 'Browser access changed. The step was cancelled.'
    const brave = this.drivers.brave
    if (!brave || this.host.settings().yourBrowser === 'off') return "Use of the user's own browser is switched off in Settings. Use the built-in browser, or tell the user the task needs theirs."
    const name = this.yoursName()
    if (!this.canUseYours) return `The user's ${name} is not connected right now: it is closed, or the Ensemble extension in it is stopped. Use the built-in browser, or tell the user what you need theirs for.`
    const refusal = await this.mayUseYours(session)
    if (epoch !== this.browserEpoch) return changed
    if (refusal) return refusal
    const action = str(a.action)
    const want = num(a.tab)
    const skey = session.key
    const said = (text: string): string => `Your ${name} · ${text}`
    const failed = (step: ScreenItem, e: unknown): ToolOutput => {
      const why = (e as Error).message
      this.fail(session, step, why)
      return { text: `That did not work: ${why}`, isError: true }
    }
    const NO_TAB = `You have no current tab in the user's ${name}. Use new_tab to open one of your own (with a url if you know where to go), or tabs and then switch_tab to work in one that is already open.`

    switch (action) {
      case 'tabs': {
        const step = this.begin(session, 'brave', action, 'Looking at the open tabs')
        try {
          const tabs = await brave.tabs()
          const mine = this.yoursTab.get(skey)
          this.finish(session, step, { label: tabs.length === 1 ? 'Looked at the open tab' : `Looked at ${tabs.length} open tabs` })
          return [
            said(tabs.length === 1 ? '1 tab is open' : `${tabs.length} tabs are open`),
            ...tabs.slice(0, 80).map((t) => this.tabLine(t, mine)),
            tabs.length > 80 ? `(and ${tabs.length - 80} more)` : '',
            'Work in a tab with switch_tab and its number, or open one of your own with new_tab. Only tabs opened by agents can be closed with close_tab.',
          ]
            .filter(Boolean)
            .join('\n')
        } catch (e) {
          return failed(step, e)
        }
      }
      case 'new_tab': {
        const typed = str(a.url).trim()
        const url = typed ? webAddress(typed) : ''
        if (url === null) return NOT_WEB
        if (url) {
          const no = await this.mayActOn(session, siteOf(url))
          if (epoch !== this.browserEpoch) return changed
          if (no) return no
        }
        const step = this.begin(session, 'brave', action, 'Opening a new tab')
        let scr: Screen
        try {
          const tab = await brave.newTab(undefined, { active: true })
          if (epoch !== this.browserEpoch) throw new Error(changed)
          scr = this.yoursScreen(session, tab.id, true)
          const note = `Opened a new tab, number ${tab.id}. It is your current tab.`
          // The page itself is opened as its own step, which waits for it to load like any other open.
          if (url) {
            this.finish(session, step, { label: 'Opened a new tab' })
            return await this.onPage(session, { action: 'open', url }, scr, this.yoursUse(note))
          }
          if (!scr.state.active) scr.state.active = true
          return await this.shown(session, scr, step, this.yoursUse(), { action, did: 'Opened a new tab', lead: `${note} Use open to go somewhere.` })
        } catch (e) {
          return failed(step, e)
        }
      }
      case 'switch_tab': {
        if (want === undefined) return "Give the tab's number in tab. The tabs action lists them."
        const step = this.begin(session, 'brave', action, 'Switching tab')
        try {
          const tab = (await brave.tabs()).find((t) => t.id === want)
          if (epoch !== this.browserEpoch) throw new Error(changed)
          if (!tab) throw new Error(`No open tab has the number ${want}. Use the tabs action to list them.`)
          if (this.yoursBarred.get(session.chat.id)?.has(tab.id)) throw new Error(BARRED)
          const busy = (): string | null => {
            const who = this.tabHolder(session, tab.id)
            return who && `${who} is working in tab ${tab.id} right now, and a tab takes one agent at a time. Use another tab, or open the same page in a tab of your own with new_tab.`
          }
          const taken = busy()
          if (taken) throw new Error(taken)
          await brave.activate(tab.id)
          if (epoch !== this.browserEpoch) throw new Error(changed)
          // A teammate may have taken the tab while the browser was switching to it.
          const late = busy()
          if (late) throw new Error(late)
          const scr = this.yoursScreen(session, tab.id, tab.ours)
          if (!scr.state.active) scr.state.active = true
          const title = quote(tab.title || siteOf(tab.url) || 'Untitled', 40)
          return await this.shown(session, scr, step, this.yoursUse(), { action, did: `Switched to ${title}`, lead: `Switched to tab ${tab.id}. It is your current tab${tab.ours ? '' : ", and it is one of the user's own: act in it with care"}.` })
        } catch (e) {
          return failed(step, e)
        }
      }
      case 'close_tab': {
        const id = want ?? this.yoursTab.get(skey)
        if (id === undefined) return 'Say which tab to close in tab, or switch to it first.'
        const tab = (await brave.tabs().catch(() => [] as BraveTabInfo[])).find((t) => t.id === id)
        if (epoch !== this.browserEpoch) return changed
        if (!tab) {
          this.forgetTab(id)
          return `No open tab has the number ${id}. It may have been closed already.`
        }
        if (!tab.ours) return "That tab is the user's own, not one an agent opened, so it stays open. Ask the user to close it if it should go."
        const title = quote(tab.title || siteOf(tab.url) || 'Untitled', 40)
        const step = this.begin(session, 'brave', action, `Closing ${title}`)
        try {
          const mine = this.yoursTab.get(skey) === id
          await brave.close(id)
          this.forgetTab(id)
          this.finish(session, step, { label: `Closed ${title}` })
          return said(`Closed the tab ${title}.${mine ? ' You have no current tab now: use new_tab or switch_tab before the next step.' : ''}`)
        } catch (e) {
          return failed(step, e)
        }
      }
    }

    // Everything else happens on the agent's current tab.
    if (action === 'open' && str(a.url).trim()) {
      const url = webAddress(str(a.url))
      if (url === null) return NOT_WEB
      a = { ...a, url }
    }
    let id = this.yoursTab.get(skey)
    // Only a tab known to be an agent's is kept hold of between turns; one that cannot be looked up counts as the person's.
    let ours = false
    if (id !== undefined && !this.screens.get(this.key(session.chat.id, session.account.id, 'brave'))?.surface) {
      // The tab was let go of a while ago, or the person closed it. See that it is still there before taking it up again.
      const open = await brave.tabs().catch(() => null)
      if (epoch !== this.browserEpoch) return changed
      // The wait above let other things happen: the tab may have gone to a teammate meanwhile.
      id = this.yoursTab.get(skey)
      if (id !== undefined && open && !open.some((t) => t.id === id)) {
        this.forgetTab(id)
        id = undefined
        if (action !== 'open') return `Your current tab was closed. ${NO_TAB}`
      }
      ours = !!open?.find((t) => t.id === id)?.ours
    }
    if (id !== undefined && this.yoursBarred.get(session.chat.id)?.has(id)) {
      this.forgetTab(id)
      return BARRED
    }
    if (id === undefined) {
      // Opening an address with no tab yet means a tab of the agent's own, never one of the person's.
      if (action === 'open' && str(a.url).trim()) return this.yours(session, { ...a, action: 'new_tab' })
      const lost = this.yoursLost.get(skey)
      this.yoursLost.delete(skey)
      return lost ? `${lost} ${NO_TAB}` : NO_TAB
    }
    let scr: Screen
    try {
      scr = this.yoursScreen(session, id, ours)
    } catch (e) {
      this.forgetTab(id)
      return { text: `That did not work: ${(e as Error).message}`, isError: true }
    }
    let recheck: (() => Promise<void>) | undefined
    if (ACTS.has(action)) {
      // While a question is open, the person can take the tab elsewhere.
      // Re-read the live location instead of acting on the previous snapshot.
      const location = async () => (await brave.tabs().catch(() => [] as BraveTabInfo[])).find(t => t.id === id)?.url
      const url = action === 'open' ? str(a.url) : await location()
      if (!url || epoch !== this.browserEpoch) return changed
      const site = siteOf(url)
      const no = await this.mayActOn(session, site)
      if (no) return no
      if (action !== 'open') {
        const moved = 'The tab moved to another page. Read it again before acting.'
        if (url !== await location()) return moved
        recheck = async () => {
          if (url !== await location() || epoch !== this.browserEpoch || this.screens.get(scr.key) !== scr) throw new Error(moved)
        }
      }
      if (epoch !== this.browserEpoch) return changed
    }
    // The person may have been asked just now, and the tab let go of, closed or handed to a teammate meanwhile.
    if (!scr.surface || this.screens.get(scr.key) !== scr || this.yoursTab.get(skey) !== id) {
      const lost = this.yoursLost.get(skey)
      this.yoursLost.delete(skey)
      return `${lost || 'Your current tab was let go of while you waited.'} ${NO_TAB}`
    }
    try {
      const act = () => this.onPage(session, a, scr, this.yoursUse())
      return await (recheck ? withTabCheck(recheck, act) : act())
    } finally {
      this.barRefused(session, scr)
    }
  }

  // ───────────── the computer ─────────────

  private async mayControl(session: AgentSession): Promise<string | null> {
    const s = this.host.settings()
    const name = session.account.name
    if (s.computer === 'off') return 'Control of the computer is switched off in Settings. Do the task another way, or tell the user it needs that switched on.'
    if ((this.blocked.get(session.key) || 0) > Date.now()) return 'The user stopped you. Do not touch the computer again until they ask.'
    const other = this.driving
    if (other && other.session !== session) {
      if (other.session.busy) return `${other.session.account.name} is using the computer right now, and only one teammate can at a time. Carry on with something else, or try again when they are done.`
      this.letGo()
    }
    if (s.computer === 'on' || this.granted.has(session.chat.id)) return null
    const ac = new AbortController()
    this.asks.set(session.key, ac)
    try {
      const { decision } = await session.askPermission({
        toolName: 'mcp__team__computer',
        title: `${name} wants to use your mouse and keyboard`,
        detail: 'It will see your main display and work in your apps for the rest of this chat. A notice stays on screen while it is in control, and pressing Esc stops it.',
        input: {},
        canRemember: true,
        signal: ac.signal,
      })
      if (decision === 'deny') return 'The user did not allow control of the computer. Do the task another way, or explain what you need it for.'
      if (decision === 'always') this.host.updateSettings({ computer: 'on' })
      this.granted.add(session.chat.id)
      return null
    } finally {
      this.asks.delete(session.key)
    }
  }

  private desktopScreen(session: AgentSession): Screen {
    const key = this.key(session.chat.id, session.account.id, 'desktop')
    let scr = this.screens.get(key)
    if (!scr) {
      scr = { key, watchers: 0, full: 0, state: { chatId: session.chat.id, accountId: session.account.id, kind: 'desktop', active: false, width: SHOT_W, height: 720 } }
      this.screens.set(key, scr)
    }
    return scr
  }

  private take(session: AgentSession): Screen {
    const scr = this.desktopScreen(session)
    if (this.driving?.session !== session) {
      this.letGo()
      this.driving = { session }
      this.drivers.control?.begin({ name: session.account.name, accent: session.account.accent }, () => {
        this.blocked.set(session.key, Date.now() + 6000)
        this.host.stop(session.chat.id, session.account.id)
        this.letGo()
      })
      this.stream()
    }
    const d = this.driving as NonNullable<Hands['driving']>
    if (d.idle) clearTimeout(d.idle)
    // Hands the screen back when the agent has moved on to other work.
    d.idle = setTimeout(() => this.driving?.session === session && this.letGo(), DESKTOP_IDLE_MS)
    if (!scr.state.active) {
      scr.state.active = true
      this.publish(scr)
    }
    return scr
  }

  private letGo(): void {
    const d = this.driving
    if (!d) return
    this.driving = null
    if (d.idle) clearTimeout(d.idle)
    if (d.stream) clearInterval(d.stream)
    this.drivers.control?.end()
    // Nobody is in control any more, so there is no live screen to show: only the recording remains.
    const scr = this.screens.get(this.key(d.session.chat.id, d.session.account.id, 'desktop'))
    if (scr) this.drop(scr)
  }

  /** While someone is watching the computer's screen in the app, keep the picture fresh. */
  private stream(): void {
    const d = this.driving
    if (!d) return
    if (d.stream) clearInterval(d.stream)
    d.stream = undefined
    const scr = this.screens.get(this.key(d.session.chat.id, d.session.account.id, 'desktop'))
    if (!scr || scr.full <= 0 || !this.drivers.desktop) return
    const file = path.join(this.host.dataDir, 'chats', d.session.chat.id, 'screens', 'live.jpg')
    let busy = false
    d.stream = setInterval(() => {
      if (busy || this.driving !== d) return
      busy = true
      void this.drivers.desktop
        ?.shot(file, SHOT_W, SHOT_H, 60)
        .then((s) => this.sendShot(scr, s))
        .catch(() => undefined)
        .finally(() => (busy = false))
    }, 700)
  }

  private sendShot(scr: Screen, s: DesktopShot): void {
    try {
      this.host.frame({ key: scr.key, width: s.width, height: s.height, data: fs.readFileSync(s.file) })
    } catch {
      /* the picture is still saved for the replay */
    }
    if (scr.state.width !== s.width || scr.state.height !== s.height) {
      scr.state.width = s.width
      scr.state.height = s.height
    }
  }

  private async useComputer(session: AgentSession, a: Record<string, unknown>): Promise<string | ToolOutput> {
    const desk = this.drivers.desktop
    if (!desk?.available()) return 'This computer cannot be controlled from here. Do the task another way.'
    const refusal = await this.mayControl(session)
    if (refusal) return refusal
    const scr = this.take(session)
    const action = str(a.action)
    const text = str(a.text)
    const { chat } = session

    // Positions arrive in the pixels of the picture the agent last saw.
    if (!this.scale) {
      const probe = await desk.shot(this.shotFile(chat.id, 'probe'), SHOT_W, SHOT_H, 40)
      this.scale = { x: probe.screenWidth / probe.width, y: probe.screenHeight / probe.height }
      scr.state.width = probe.width
      scr.state.height = probe.height
      fs.rmSync(probe.file, { force: true })
    }
    const sc = this.scale
    const real = (p: [number, number]): [number, number] => [p[0] * sc.x, p[1] * sc.y]
    const xy = pair(a.coordinate)
    const from = pair(a.start_coordinate)

    let doing: string
    let settle = 700
    switch (action) {
      case 'screenshot':
        doing = 'Looking at the screen'
        settle = 0
        break
      case 'left_click':
      case 'right_click':
      case 'middle_click':
      case 'double_click':
      case 'triple_click':
        if (!xy) return 'Give the position to click in coordinate, as [x, y] pixels of the latest screenshot.'
        doing = action === 'right_click' ? 'Right-clicking' : action === 'double_click' ? 'Double-clicking' : 'Clicking'
        break
      case 'mouse_move':
        if (!xy) return 'Give the position in coordinate.'
        doing = 'Moving the pointer'
        settle = 350
        break
      case 'left_click_drag':
        if (!xy || !from) return 'A drag needs start_coordinate and coordinate.'
        doing = 'Dragging'
        break
      case 'type':
        if (!text) return 'Give the text to type in text.'
        doing = text.length > 60 ? `Typing ${text.length} characters` : `Typing ${quote(text)}`
        settle = 450
        break
      case 'key':
        if (!text) return 'Give the key or combination in text, for example "ctrl+s" or "Return".'
        doing = `Pressing ${text}`
        break
      case 'scroll':
        doing = `Scrolling ${str(a.scroll_direction) || 'down'}`
        settle = 500
        break
      case 'wait':
        doing = 'Waiting'
        settle = 0
        break
      case 'open':
        if (!text) return 'Say what to open in text: a program name, a file path or a web address.'
        doing = `Opening ${truncate(text, 40)}`
        settle = 2200
        break
      case 'windows':
        doing = 'Checking which windows are open'
        settle = 0
        break
      case 'focus_window':
        if (!text) return 'Give part of the window title in text.'
        doing = `Bringing ${quote(text, 30)} to the front`
        settle = 500
        break
      default:
        return `"${action}" is not something the computer tool does. Use screenshot, left_click, right_click, double_click, mouse_move, left_click_drag, type, key, scroll, wait, open, windows or focus_window.`
    }

    this.drivers.control?.say(doing)
    const step = this.begin(session, 'desktop', action, doing)
    try {
      let did = doing
      let note = ''
      let at: [number, number] | undefined
      switch (action) {
        case 'left_click':
        case 'right_click':
        case 'middle_click':
        case 'double_click':
        case 'triple_click': {
          at = xy as [number, number]
          const [x, y] = real(at)
          await desk.click(x, y, action === 'right_click' ? 'right' : action === 'middle_click' ? 'middle' : 'left', action === 'double_click' ? 2 : action === 'triple_click' ? 3 : 1)
          did = `${action === 'right_click' ? 'Right-clicked' : action === 'double_click' ? 'Double-clicked' : 'Clicked'} at ${Math.round(at[0])}, ${Math.round(at[1])}`
          break
        }
        case 'mouse_move': {
          at = xy as [number, number]
          const [x, y] = real(at)
          await desk.move(x, y)
          did = 'Moved the pointer'
          break
        }
        case 'left_click_drag': {
          at = xy as [number, number]
          const [x1, y1] = real(from as [number, number])
          const [x2, y2] = real(at)
          await desk.drag(x1, y1, x2, y2)
          did = 'Dragged'
          break
        }
        case 'type':
          await desk.type(text)
          did = text.length > 60 ? `Typed ${text.length} characters` : `Typed ${quote(text)}`
          break
        case 'key': {
          const run = (): Promise<void> => desk.key(text)
          // Esc is also how the person stops the agent, so ours must not count as theirs.
          if (/\b(esc|escape)\b/i.test(text) && this.drivers.control) await this.drivers.control.pause(run)
          else await run()
          did = `Pressed ${text}`
          break
        }
        case 'scroll': {
          const dir = str(a.scroll_direction) || 'down'
          const n = Math.max(1, Math.min(30, Math.round(num(a.scroll_amount) ?? 3)))
          const c = await desk.cursor()
          const [x, y] = xy ? real(xy) : [c.x, c.y]
          at = xy
          await desk.scroll(x, y, dir === 'left' ? -n : dir === 'right' ? n : 0, dir === 'up' ? n : dir === 'down' ? -n : 0)
          did = `Scrolled ${dir}`
          break
        }
        case 'wait':
          await sleep(Math.max(0.2, Math.min(30, num(a.duration) ?? 2)) * 1000)
          did = 'Waited'
          break
        case 'screenshot':
          did = 'Looked at the screen'
          break
        case 'windows':
          did = 'Checked which windows are open'
          break
        case 'open':
          await desk.open(text)
          did = `Opened ${truncate(text, 40)}`
          break
        case 'focus_window': {
          const want = text.toLowerCase()
          const all = await desk.windows()
          const w = all.find((x) => x.title.toLowerCase().includes(want)) || all.find((x) => x.app.toLowerCase() === want)
          if (!w) throw new Error(`No open window has "${text}" in its title. Open windows: ${all.map((x) => x.title).slice(0, 12).join(' | ') || 'none'}`)
          await desk.focus(w.id)
          did = `Brought ${quote(w.title, 30)} to the front`
          break
        }
      }
      if (action === 'screenshot' || action === 'windows' || action === 'focus_window' || action === 'open') {
        if (settle) await sleep(settle)
        settle = 0
        const all = await desk.windows().catch(() => [])
        if (all.length) note = `\nOpen windows, front first: ${all.slice(0, 14).map((w) => `${w.title}${w.minimized ? ' (minimized)' : ''}`).join(' | ')}`
      }
      if (settle) await sleep(settle)
      const shot = await desk.shot(this.shotFile(chat.id, step.id), SHOT_W, SHOT_H)
      this.scale = { x: shot.screenWidth / shot.width, y: shot.screenHeight / shot.height }
      this.sendShot(scr, shot)
      const px = at ? at[0] / shot.width : shot.cursorX / shot.screenWidth
      const py = at ? at[1] / shot.height : shot.cursorY / shot.screenHeight
      scr.state.pointer = { x: px, y: py, action, label: did, ts: Date.now() }
      this.finish(session, step, { label: did, shot: shot.file, x: at ? px : undefined, y: at ? py : undefined })
      this.publish(scr)
      this.drivers.control?.say(did)
      return {
        text: `${did}. This is the screen now, ${shot.width} by ${shot.height} pixels; positions are counted from its top-left corner.${note}`,
        images: [{ data: fs.readFileSync(shot.file).toString('base64'), mime: 'image/jpeg' }],
      }
    } catch (e) {
      const why = (e as Error).message
      this.fail(session, step, why)
      return { text: `That did not work: ${why}`, isError: true }
    }
  }

  // ───────────── watching a video ─────────────

  /** Sampled pictures from a separate signed-out, muted browser and any captions the player returned. */
  private readonly watching = new Map<AbortController, AgentSession>()

  cancelVideo(chatId?: string, owner?: AgentSession): void {
    for (const [controller, session] of this.watching) {
      if ((!chatId || chatId === session.chat.id) && (!owner || owner === session)) controller.abort()
    }
  }

  private async watchVideo(session: AgentSession, a: Record<string, unknown>, caller?: AbortSignal): Promise<string | ToolOutput> {
    const video = this.drivers.video
    if (!video) return { text: 'Watching videos is not available in this install.', isError: true }
    const allowed = (): boolean => this.canWatch && !session.chat.videoOffline && (this.host.allowVideo?.(session) ?? true)
    if (!allowed() || caller?.aborted) return { text: 'YouTube playback is disabled for this request. No video was opened.', isError: true }
    const link = parseYouTube(typeof a.url === 'string' ? a.url : '')
    if (!link) return { text: 'watch_video takes a link to one YouTube video: youtube.com/watch?v=…, youtube.com/shorts/…, youtu.be/…, or youtube.com/live/…. A channel or playlist link is not a video. For other sites, use the browser.', isError: true }
    const times = (v: unknown): number | undefined => parseClock(v)
    const at = Array.isArray(a.at) ? (a.at as unknown[]).map(times).filter((t): t is number => t !== undefined) : undefined
    const ask = { at, from: times(a.from), to: times(a.to), frames: typeof a.frames === 'number' ? a.frames : undefined }
    const where = at?.length ? ` at ${at.slice(0, 4).map(sampleClock).join(', ')}` : ask.from !== undefined ? ` from ${sampleClock(ask.from)}` : link.start ? ` from ${sampleClock(link.start)}` : ''
    session.emit({ type: 'status', text: `Sampling a muted YouTube video${where}` })
    const controller = new AbortController()
    const signal = caller ? AbortSignal.any([caller, controller.signal]) : controller.signal
    this.watching.set(controller, session)
    try {
      const w = await video.watch({ link, ask, captions: a.captions !== false, signal })
      if (signal.aborted || !allowed()) return { text: 'Video review stopped. No pictures returned.', isError: true }
      if (!w.frames.length) throw new WatchError('unplayable', 'no frame could be read')
      // The frames side by side, each with its moment, as a picture in the chat: the person sees what the agent saw.
      if (w.sheet) {
        const file = path.join(this.host.dataDir, 'chats', session.chat.id, 'screens', `youtube-${link.id}-${uid('w')}.jpg`)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, Buffer.from(w.sheet, 'base64'))
        const times = w.frames.map(f => f.t)
        const span = w.live ? 'live' : times.length === 1 ? `at ${sampleClock(times[0])}` : `from ${sampleClock(Math.min(...times))} to ${sampleClock(Math.max(...times))}`
        const gaps = w.unavailable?.length ? ` · Unavailable ${w.unavailable.map(sampleClock).join(', ')}` : ''
        const caption = `Sampled "${truncate(w.title, 80)}" · ${times.length} frame${times.length === 1 ? '' : 's'} ${span} · Muted · ${captionLabel(w)}${gaps}`
        session.add({ id: uid('i'), kind: 'image', ts: Date.now(), path: file, caption })
      }
      return { text: watchText(w), images: w.frames.map((f) => ({ data: f.data, mime: 'image/jpeg' })) }
    } catch (e) {
      if (signal.aborted) return { text: 'Video review stopped. No pictures returned.', isError: true }
      const why = e instanceof WatchError ? e.message : PROBLEM_WORDS.unplayable
      const requests = at?.length ? at : [ask.from ?? link.start, ask.to].filter((t): t is number => t !== undefined)
      const gaps = requests.length ? unavailableTimes([...new Set(requests)].slice(0, MAX_FRAMES)) + ' ' : ''
      return { text: `Could not sample ${link.watch}: ${why} ${gaps}Nothing of the video was seen, so do not describe its footage. Say what failed. The user can attach the video file instead, or send another link.`, isError: true }
    } finally {
      this.watching.delete(controller)
    }
  }

  // ───────────── what agents are offered ─────────────

  toolsFor(session: AgentSession): TeamTool[] {
    const can = this.abilities()
    const tools: TeamTool[] = []
    if (can.browser) {
      tools.push({
        name: 'browser',
        description:
          'Use a real web browser that is yours in this chat: open pages, click, type, scroll and read. The user can watch it live and can take the mouse themselves, for example to sign in. Each call returns an outline of the page with a number in brackets before everything you can click or type into; pass that number as ref. The look action also returns a picture, for when layout or images matter; pictures cost more allowance than the outline, so look when you need to see. For reading a public page or searching the web, your own web tools are quicker. Use the browser when a page needs interaction or a signed-in session, or to check how something looks, such as a site the team is building.',
        schema: {
          action: z
            .enum(['open', 'click', 'type', 'select', 'press', 'scroll', 'back', 'forward', 'reload', 'find', 'look', 'read', 'wait', 'sign_in', 'close'])
            .describe(
              'open (needs url) · click (ref or coordinate) · type (text, optional ref; replaces what the box held unless append is true) · select (ref and text: choose a dropdown option) · press (key) · scroll (direction, amount in screens) · back · forward · reload · find (text: scroll to where it appears) · look (outline plus a picture) · read (the whole page as text) · wait (amount in seconds) · sign_in (url of the sign-in page, text saying why you need it: asks the user to sign in in your browser and waits until they have) · close',
            ),
          url: z.string().optional().describe('For open: the address, a localhost address, or a path to a local HTML file'),
          ref: z.number().optional().describe('The number in brackets of the element to act on, from the latest outline'),
          coordinate: z.array(z.number()).optional().describe('[x, y] in the picture from look, for something that has no number'),
          text: z.string().optional().describe('For type: the text. For select: the option. For find: the words to look for. For sign_in: why you need the user signed in, in a sentence'),
          key: z.string().optional().describe('For press: a key or combination, such as Enter, Escape, Tab, ArrowDown, PageDown, Control+A'),
          direction: z.enum(['up', 'down', 'left', 'right']).optional().describe('For scroll'),
          amount: z.number().optional().describe('For scroll: screens to move (default 1). For wait: seconds (default 2)'),
          submit: z.boolean().optional().describe('For type: press Enter afterwards'),
          append: z.boolean().optional().describe('For type: add to what the box holds instead of replacing it'),
          accept: z.boolean().optional().describe('Answer OK if the page asks "are you sure?" during this action. Without it, such a question is answered Cancel'),
        },
        run: (a) => this.useBrowser(session, a),
      })
    }
    if (this.canWatch && !session.chat.videoOffline) {
      tools.push({
        name: 'watch_video',
        description:
          `Sample a public YouTube video using its link (youtube.com/watch, /shorts, youtu.be, /live). A separate signed-out, muted browser returns real frames with requested and decoded times, gaps and any captions the player loads. With no times it gives an overview across the video or 15 seconds from the link's timestamp. Look closer with from and to, or at for exact moments. Up to ${MAX_FRAMES} frames per call. Live streams return up to ${MAX_LIVE_FRAMES} current frames with relative times and no captions. In functions.exec pass each returned image block to image(block). If you receive no pictures, say so. The sound itself is not heard. Try this for visual review before declining. If native review is required, use an approved attached video instead. Never substitute samples for uninterrupted playback. If access is blocked, report the reason and do not describe unseen footage.`,
        schema: {
          url: z.string().describe('The YouTube video link, as the user gave it'),
          at: z.array(z.union([z.number(), z.string()])).optional().describe('Exact moments to look at: seconds, or m:ss / h:mm:ss'),
          from: z.union([z.number(), z.string()]).optional().describe('Start of a stretch to look at closely: seconds or m:ss'),
          to: z.union([z.number(), z.string()]).optional().describe('End of that stretch: seconds or m:ss'),
          frames: z.number().optional().describe(`How many frames across the video or stretch (default 8, at most ${MAX_FRAMES}) or live stream (default 6, at most ${MAX_LIVE_FRAMES})`),
          captions: z.boolean().optional().describe('Include the captions for these moments (default true)'),
        },
        run: (a, signal) => this.watchVideo(session, a, signal),
      })
    }
    if (can.yourBrowser) {
      const name = this.yoursName()
      tools.push({
        name: 'your_browser',
        description: `Work in the user's own ${name}, through the Ensemble extension: it has their sign-ins and the tabs they have open. Prefer${can.browser ? ' your built-in `browser`' : ' your other tools'} for anything that does not need the user's own sessions. Act carefully here: every step happens in their real browser and their real accounts, and they see it as it happens. List what is open with tabs, open a tab of your own with new_tab (it goes into a tab group called Ensemble), or work in one of theirs with switch_tab; the page actions then act on your current tab and return the same numbered outline as the browser tool. You can close only tabs that agents opened. The user may be asked before your first use in a chat and before you first act on each site. Passwords are for the user to type.`,
        schema: {
          action: z
            .enum(['tabs', 'new_tab', 'switch_tab', 'close_tab', 'open', 'click', 'type', 'select', 'press', 'scroll', 'back', 'forward', 'reload', 'find', 'look', 'read', 'wait'])
            .describe(
              'tabs (list every open tab with its number) · new_tab (optional url; it becomes your current tab) · switch_tab (tab: the number; it becomes your current tab) · close_tab (tab, or your current tab; only tabs agents opened) · then, on your current tab: open (needs url) · click (ref or coordinate) · type (text, optional ref; replaces what the box held unless append is true) · select (ref and text) · press (key) · scroll (direction, amount in screens) · back · forward · reload · find (text) · look (outline plus a picture) · read (the whole page as text) · wait (amount in seconds)',
            ),
          tab: z.number().optional().describe('For switch_tab and close_tab: the number of the tab, from the tabs action'),
          url: z.string().optional().describe('For open and new_tab: the address'),
          ref: z.number().optional().describe('The number in brackets of the element to act on, from the latest outline'),
          coordinate: z.array(z.number()).optional().describe('[x, y] in the picture from look, for something that has no number'),
          text: z.string().optional().describe('For type: the text. For select: the option. For find: the words to look for'),
          key: z.string().optional().describe('For press: a key or combination, such as Enter, Escape, Tab, ArrowDown, PageDown, Control+A'),
          direction: z.enum(['up', 'down', 'left', 'right']).optional().describe('For scroll'),
          amount: z.number().optional().describe('For scroll: screens to move (default 1). For wait: seconds (default 2)'),
          submit: z.boolean().optional().describe('For type: press Enter afterwards'),
          append: z.boolean().optional().describe('For type: add to what the box holds instead of replacing it'),
          accept: z.boolean().optional().describe('Answer OK if the page asks "are you sure?" during this action. Without it, such a question is answered Cancel'),
        },
        run: (a) => this.useYours(session, a),
      })
    }
    if (can.computer) {
      tools.push({
        name: 'computer',
        description:
          "See and control this computer's screen with the mouse and keyboard, the way the user would. Every action returns a fresh picture of the main display; positions are pixels in that picture, counted from its top-left corner. The user sees a notice while you are in control and can stop you with Esc. It is slow, and each picture costs allowance, so when a command or a file edit does the same job, do that instead; use this for what only exists in an app's window. Check the picture after each step before taking the next. Only one teammate can use the computer at a time.",
        schema: {
          action: z
            .enum(['screenshot', 'left_click', 'right_click', 'middle_click', 'double_click', 'triple_click', 'mouse_move', 'left_click_drag', 'type', 'key', 'scroll', 'wait', 'open', 'windows', 'focus_window'])
            .describe(
              'screenshot · left_click, right_click, middle_click, double_click, triple_click, mouse_move (coordinate) · left_click_drag (start_coordinate and coordinate) · type (text) · key (text, such as "ctrl+s", "alt+tab", "Return", "win") · scroll (scroll_direction, scroll_amount, optional coordinate) · wait (duration) · open (text: a program name, file path or web address) · windows (list the open windows) · focus_window (text: part of a window title)',
            ),
          coordinate: z.array(z.number()).optional().describe('[x, y] in pixels of the latest picture'),
          start_coordinate: z.array(z.number()).optional().describe('For left_click_drag: where the drag starts'),
          text: z.string().optional().describe('The text to type, the key to press, what to open, or part of a window title'),
          scroll_direction: z.enum(['up', 'down', 'left', 'right']).optional(),
          scroll_amount: z.number().optional().describe('Notches of the mouse wheel (default 3)'),
          duration: z.number().optional().describe('For wait: seconds'),
        },
        run: (a) => this.useComputer(session, a),
      })
    }
    return tools
  }

  // ───────────── what the person does ─────────────

  /** Someone started or stopped looking at a screen. `full` is the live view; otherwise a small picture that only needs an occasional frame. */
  watch(key: string, on: boolean, full = false): void {
    const scr = this.screens.get(key)
    if (!scr) return
    if (full) scr.full = Math.max(0, scr.full + (on ? 1 : -1))
    else scr.watchers = Math.max(0, scr.watchers + (on ? 1 : -1))
    scr.surface?.watch(levelOf(scr))
    if (scr.state.kind === 'desktop') this.stream()
  }

  /**
   * The window's page was reloaded or died: every viewer it had is gone, and none of them could say so (a page
   * that is gone runs no cleanup). Their count is cleared, or a browser would be held open for good by viewers
   * that no longer exist: an unused browser closes only while nobody is counted as watching it. Pages that mount
   * again after the reload count themselves in again.
   */
  viewersGone(): void {
    for (const scr of this.screens.values()) {
      if (scr.watchers === 0 && scr.full === 0) continue
      scr.watchers = 0
      scr.full = 0
      scr.surface?.watch(0)
      if (scr.state.kind === 'desktop') this.stream()
    }
  }

  /** Sends the current picture of a screen again, for a viewer that missed the last one. */
  refresh(key: string): void {
    const scr = this.screens.get(key)
    if (scr?.surface) scr.surface.watch(levelOf(scr))
  }

  input(chatId: string, accountId: string, ev: ScreenInput): void {
    this.screens.get(this.key(chatId, accountId, 'browser'))?.surface?.input(ev)
  }

  async go(chatId: string, accountId: string, to: string): Promise<void> {
    const scr = this.browserFor(chatId, accountId)
    const b = scr.surface as BrowserSurface
    this.touch(scr)
    if (to === 'back' || to === 'forward' || to === 'reload') await b.history(to)
    else await b.navigate(to)
    this.publish(scr)
  }

  async open(chatId: string, accountId: string, url?: string): Promise<void> {
    if (!this.host.settings().browser) throw new Error('The browser is switched off in Settings.')
    const scr = this.browserFor(chatId, accountId)
    this.touch(scr)
    this.publish(scr)
    if (url) await this.go(chatId, accountId, url)
  }

  close(chatId: string, accountId: string): void {
    this.screens.get(this.key(chatId, accountId, 'browser'))?.surface?.close()
  }

  // ───────────── lifecycle ─────────────

  /** A turn ended: the agent's screens go quiet and the computer is handed back. */
  release(session: AgentSession): void {
    this.cancelVideo(session.chat.id, session)
    this.asks.get(session.key)?.abort()
    for (const ask of this.yoursAsking.get(session.key) || []) ask.abort()
    this.yoursMark(session, null)
    if (this.driving?.session === session) this.letGo()
    const desk = this.screens.get(this.key(session.chat.id, session.account.id, 'desktop'))
    if (desk) this.drop(desk)
    for (const kind of ['browser', 'brave'] as const) {
      const scr = this.screens.get(this.key(session.chat.id, session.account.id, kind))
      if (scr?.state.active) {
        scr.state.active = false
        this.publish(scr)
      }
      if (kind === 'brave' && scr?.surface) {
        this.barRefused(session, scr)
        // A tab of the person's own goes back to them when the turn ends: nothing stays attached to it, so
        // nothing of theirs is answered or watched there afterwards. The agent finds it again at its next step.
        if (scr.own) scr.surface?.close()
      }
    }
  }

  closeChat(chatId: string): void {
    this.cancelVideo(chatId)
    this.granted.delete(chatId)
    // The person's tabs stay as they are; only what the chat was allowed, and which tab each agent was on, goes.
    this.yoursChats.delete(chatId)
    this.yoursSites.delete(chatId)
    this.yoursBarred.delete(chatId)
    for (const k of [...this.yoursLost.keys(), ...this.yoursWho.keys()]) {
      if (!k.startsWith(`${chatId}:`)) continue
      this.yoursLost.delete(k)
      this.yoursWho.delete(k)
    }
    for (const [k, id] of [...this.yoursTab]) {
      if (!k.startsWith(`${chatId}:`)) continue
      this.drivers.brave?.activity(id, null)
      this.yoursTab.delete(k)
    }
    if (this.driving?.session.chat.id === chatId) this.letGo()
    for (const scr of [...this.screens.values()]) {
      if (scr.state.chatId !== chatId) continue
      if (scr.surface) scr.surface.close()
      else this.drop(scr)
    }
  }

  dispose(): void {
    this.cancelVideo()
    this.yoursOff?.()
    this.letGo()
    for (const scr of [...this.screens.values()]) scr.surface?.close()
    this.screens.clear()
    this.drivers.desktop?.dispose()
  }
}
