// A failed check repairs itself. When the lead has answered and the chat is quiet, the app looks at its own record of
// the request. If the work left a failed check, a broken page or an unfinished part behind, the lead goes back to it
// before the person is told that anything is done. It goes on while it gets somewhere, changes the way once when it
// does not, and then ends with what fails, what was tried and what it needs. What it looks for, and every word, is in
// src/shared/repair.ts.

import type { Account, Chat, Item, Repair, Settings, Task } from '@shared/types'
import type { Finding } from '@shared/look'
import { FILE_TOOLS, commandOf, mayChange, type Evidence, type TraceRecord } from '@shared/trace'
import { backNote, endWords, freshBrief, huntingLine, LEAVE_IT, lookOver, Progress, repairAnswer, troubleWords, withoutAnswer, workingLine, type Ending, type Look, type Trouble } from '@shared/repair'
import { saidIn } from '@shared/own-words'
import { culpritNote, type Culprit } from '@shared/culprit'
import type { AgentSession, Pending, TurnEnd } from './session'
import { demoTime, truncate, uid } from './util'

export interface RepairHost {
  demo: boolean
  settings(): Settings
  chats(): Iterable<Chat>
  chat(id: string): Chat | undefined
  lead(chat: Chat): Account | null
  /** Why this agent cannot take a turn right now, and when it can again; null when it can. */
  unavailable(account: Account): { why: string; until?: number } | null
  session(chat: Chat, account: Account): AgentSession
  sessions(chat: Chat): AgentSession[]
  tasks(chat: Chat): Task[]
  /** Nobody in the chat is at work, nothing is handed out, and nothing waits for the lead. */
  quiet(chat: Chat, lead: Account): boolean
  /** Work nobody watches (a watch's run, a chat that runs unattended) is not sent back by itself. */
  unattended(chat: Chat): boolean
  changed(chat: Chat): void
  preface(chat: Chat, account: Account): { text: string; itemIds: string[] }
  records(chatId: string, from: number): Promise<TraceRecord[]>
  evidence(chatId: string, from: number): Promise<Evidence>
  pages(chatId: string, from: number): Promise<{ id: string; title: string; found: Finding[]; paper?: boolean }[]>
  /** Starts a fresh agent under the lead with this brief, in the folder itself. Its name, or null when there is no room for one. */
  fresh(chat: Chat, lead: Account, brief: string): string | null
  /** The next stronger model the lead's account has and the person allows. */
  stronger(chat: Chat, lead: Account): { run: Pending['run']; label: string } | null
  /** What this command found was only now and then: it failed among others and passed alone on the same files (src/main/tests). */
  luck?(chat: Chat, command: string): Promise<boolean>
  /** Tries out in a copy which change broke this check (src/main/culprit). Null: nothing sure was found. */
  culprit?(chat: Chat, lead: Account, command: string, signal: AbortSignal): Promise<Culprit | null>
  /** The work is held to points that are not settled yet (src/main/engine/points.ts). */
  held?(chat: Chat): boolean
  /** Nothing fails. What the lead goes back with for its points, 'wait' while somebody checks them, null when all is settled. */
  points?(chat: Chat): Promise<{ send: string } | 'wait' | null>
  /** The app has looked over what was made, and nothing more is under way. */
  rested?(chatId: string): void
  /** The request is over: what follows from that, and the word to the person. */
  over(session: AgentSession, title: string, body: string): void
}

const MAX_ROUNDS = 8
/** How far back a failure is looked for that was there before the request. */
const BEFORE_MS = 3 * 86_400_000
const RETRY_MS = 60_000
const ADRIFT_MS = 30_000
/** The lead waits this long for the change that broke it. What is found later is handed to them at work. */
const HUNT_MS = 2 * 60_000

type RepairRow = Extract<Item, { kind: 'auto' }>
/** What is known of a repair while it runs. The chat keeps only what the window and a restart need. */
interface Live { began: number; progress: Progress; first: Trouble[]; own: Trouble[]; told: Set<string>; adrift: number; errors: number; retryAt: number; spoke?: boolean; ev?: TurnEnd; hunt?: Hunt }
/** The search for the change that broke a check, once for each repair. `waiting`: the next round begins when it is over. */
interface Hunt { key: string; stop: AbortController; waiting: boolean; found?: Culprit }

export class Repairs {
  private live = new Map<string, Live>()
  /** Chats whose lead has answered and whose record has not been looked at yet: by chat, how that reply ended. */
  private due = new Map<string, { from: number; cause: string[]; ev: TurnEnd }>()
  /** The latest look of each chat. What an earlier one finds is thrown away. */
  private seq = new Map<string, number>()
  private looking = new Set<string>()
  /** The lead is being changed: whose reply is cut short for it. */
  private handing = new Map<string, { to: string; at: number }>()
  private timer: NodeJS.Timeout | null = null
  private closed = false

  constructor(private host: RepairHost) {}

  start(): void {
    for (const chat of this.host.chats()) if (chat.repair?.state === 'active') this.end(chat, 'closed', false)
  }

  /** The clock runs only while something is owed or under repair. */
  private wake(): void {
    if (this.closed) return
    this.timer ??= setInterval(() => {
      this.tick()
      if (!this.due.size && !this.live.size) this.rest()
    }, this.host.demo ? Math.max(50, Math.min(1000, this.wait(1000))) : 5000)
  }

  private rest(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  dispose(): void {
    this.closed = true
    this.rest()
    for (const l of this.live.values()) l.hunt?.stop.abort()
  }

  drop(chatId: string): void {
    this.live.get(chatId)?.hunt?.stop.abort()
    for (const m of [this.live, this.due, this.seq, this.handing]) m.delete(chatId)
    this.looking.delete(chatId)
  }

  private wait(ms: number): number {
    return demoTime(ms, this.host.demo)
  }

  /** The look is over. Where nothing was wrong no word of the chat follows, and what is said of it still has to change. */
  private looked(chatId: string): void {
    this.looking.delete(chatId)
    setImmediate(() => { if (!this.busy(chatId)) this.host.rested?.(chatId) })
  }

  /** The chat is not finished though nobody may be at work this instant. */
  busy(chatId: string): boolean {
    return this.looking.has(chatId) || this.due.has(chatId) || this.host.chat(chatId)?.repair?.state === 'active'
  }

  private void(chatId: string): number {
    const n = (this.seq.get(chatId) || 0) + 1
    this.seq.set(chatId, n)
    this.looking.delete(chatId)
    return n
  }

  /**
   * Called when any reply in a chat has ended. True: the work may not be over, so what follows from the end of it (the
   * notification, the time that was given) waits for `over`.
   */
  afterTurn(session: AgentSession, pending: Pending, ev: TurnEnd, goesOn: boolean): boolean {
    const chat = session.chat
    const lead = this.host.lead(chat)
    const r = chat.repair?.state === 'active' ? chat.repair : undefined
    if (!lead) return false
    const handing = this.handing.get(chat.id)
    if (handing) {
      if (Date.now() - handing.at < 60_000 && session.account.id !== handing.to) return !!r
      this.handing.delete(chat.id)
    }
    if (session.account.id !== lead.id) {
      // Someone else ended: what waited for quiet may go on now.
      if (this.due.has(chat.id)) setImmediate(() => this.go(chat.id))
      return false
    }
    if (pending.auto?.of === 'repair' || r) this.tidy(session)
    // A goal has a check of its own and sends the lead back itself.
    if (chat.goal?.status === 'active' || pending.auto?.of === 'goal') {
      if (r) this.forget(chat)
      this.due.delete(chat.id)
      return false
    }
    if (chat.watchId || this.host.unattended(chat)) return false
    if (ev.status === 'interrupted') {
      this.due.delete(chat.id)
      this.void(chat.id)
      if (r) this.end(chat, 'stopped')
      return !!r
    }
    if (ev.status === 'error') return r ? this.failed(chat, r, lead, ev) : false
    // The last round of a repair the person has let be, or stopped, ends with nothing owed.
    if (pending.auto?.of === 'repair' && !r) return false
    if (pending.auto?.of === 'loop' || pending.kind === 'ask') return !!r
    const from = r?.from ?? this.due.get(chat.id)?.from ?? this.began(chat, session, pending)
    if (!from || !(r || this.worked(chat, from) || this.host.held?.(chat))) return false
    this.due.set(chat.id, { from, cause: r?.cause || pending.cause || [], ev })
    this.wake()
    if (goesOn || !this.host.quiet(chat, lead)) return !!r
    this.go(chat.id)
    return true
  }

  /** The last line of a repair's reply is for the app: the person's answer ends before it. */
  private tidy(session: AgentSession): void {
    const last = session.items.findLast((i) => i.kind === 'assistant')
    if (last?.kind !== 'assistant') return
    const text = withoutAnswer(last.text)
    if (text !== last.text) session.patch(last.id, { text })
  }

  /** When the request this reply belongs to was sent. */
  private began(chat: Chat, session: AgentSession, pending: Pending): number {
    const ids = new Set([...(pending.cause || []), ...pending.itemIds])
    let from = 0
    for (const s of [session, ...this.host.sessions(chat)]) for (const it of s.items) if (it.kind === 'user' && ids.has(it.id)) from = from ? Math.min(from, it.ts) : it.ts
    return from || session.items.findLast((i) => i.kind === 'user' && !i.withdrawn && !i.unsent)?.ts || 0
  }

  private since(chat: Chat, from: number): Item[] {
    return this.host.sessions(chat).flatMap((s) => {
      let i = s.items.length
      while (i > 0 && s.items[i - 1].ts >= from) i--
      return s.items.slice(i)
    }).sort((a, b) => a.ts - b.ts)
  }

  /** Whether there is anything to look at: something was changed, or a part failed. Anything else is not held up for a moment. */
  private worked(chat: Chat, from: number): boolean {
    return this.since(chat, from).some((i) => i.kind === 'tool' && (FILE_TOOLS.has(i.name) || mayChange(commandOf(i.name, i.input) || ''))) || this.host.tasks(chat).some((t) => t.createdAt >= from && t.status === 'failed')
  }

  /** Looks at the record, once the chat is quiet. */
  private go(chatId: string): void {
    const chat = this.host.chat(chatId)
    const lead = chat && this.host.lead(chat)
    const due = this.due.get(chatId)
    if (!chat || !lead || !due || !this.host.quiet(chat, lead)) return
    this.due.delete(chatId)
    const n = this.void(chatId)
    this.looking.add(chatId)
    const still = (): boolean => this.seq.get(chatId) === n && !!this.host.chat(chatId)
    void this.see(chat, due.from).then(
      (look) => {
        if (!still()) return
        this.looked(chatId)
        // Something new came in while the app was looking: it goes first, and the end of it is looked at instead.
        const now = this.host.lead(chat)
        if (!now || !this.host.quiet(chat, now)) {
          this.due.set(chatId, due)
          return this.wake()
        }
        this.decide(chat, now, due, look)
      },
      (e) => {
        console.error('[repair]', (e as Error).message)
        if (!still()) return
        this.looked(chatId)
        if (chat.repair?.state === 'active') this.forget(chat)
        this.over(chat, lead, due.ev)
      },
    )
  }

  /**
   * "Fix it", pressed by the person: the same rounds as when the app begins by itself, for whatever fails, also when
   * nothing was changed or it failed before. Why not, in a sentence, or '' once it is under way.
   */
  async now(chatId: string): Promise<string> {
    const chat = this.host.chat(chatId)
    const lead = chat && this.host.lead(chat)
    if (!chat || !lead) return 'That chat is no longer there.'
    if (chat.repair?.state === 'active') return ''
    if (!this.host.quiet(chat, lead) || this.looking.has(chatId)) return 'The team is still at work. What fails after that is looked at by itself.'
    const n = this.void(chatId)
    this.looking.add(chatId)
    try {
      const asked = this.host.sessions(chat).flatMap((s) => s.items).filter((i) => i.kind === 'user' && !i.withdrawn && !i.unsent && !i.copyOf).sort((a, b) => a.ts - b.ts)
      // The latest request, or the one before it where that one ran nothing.
      for (const it of asked.slice(-4).reverse()) {
        const look = await this.see(chat, it.ts, true)
        if (this.seq.get(chatId) !== n) return 'Something new came in. It goes first.'
        if (!look.own.length) continue
        const at = this.host.lead(chat)
        if (!at || !this.host.quiet(chat, at)) return 'The team is still at work. What fails after that is looked at by itself.'
        this.begin(chat, at, { from: it.ts, cause: [it.id], ev: { type: 'turn-end', status: 'done' } as TurnEnd }, look.own)
        return ''
      }
      return 'Nothing the app has seen fails now.'
    } finally {
      if (this.seq.get(chatId) === n) this.looked(chatId)
    }
  }

  private async see(chat: Chat, from: number, pressed = false): Promise<Look> {
    const steps = this.since(chat, from)
    const words = steps.flatMap((i) => (i.kind === 'user' && !i.withdrawn && !i.unsent && !i.queued ? [saidIn(i)] : []))
    const [recs, ev, pages] = await Promise.all([this.host.records(chat.id, from - BEFORE_MS), this.host.evidence(chat.id, from), this.host.pages(chat.id, from)])
    const look = lookOver({ recs, from, to: Date.now(), words, runs: ev.runs || [], changed: ev.changed.length > 0, tasks: this.host.tasks(chat), pages, steps, told: this.live.get(chat.id)?.told, pressed })
    if (this.host.luck && !pressed && look.own.length) {
      const luck = await Promise.all(look.own.map((t) => ((t.kind === 'failed' || t.kind === 'busy') && t.command ? this.host.luck!(chat, t.command).catch(() => false) : false)))
      look.own = look.own.filter((_, i) => !luck[i])
    }
    // What a repair could not do, or was stopped at, is still this work's own when the person writes on.
    const open = new Set(chat.repair && chat.repair.state !== 'active' && !chat.repair.left ? chat.repair.keys : [])
    if (open.size && look.hands === 'free') {
      look.own.push(...look.before.filter((t) => open.has(t.key)))
      look.before = look.before.filter((t) => !open.has(t.key))
    }
    if (chat.repair?.state === 'active') look.hands = 'free'
    return look
  }

  private decide(chat: Chat, lead: Account, due: { from: number; cause: string[]; ev: TurnEnd }, look: Look): void {
    const r = chat.repair?.state === 'active' ? chat.repair : undefined
    if (!r) {
      if (look.hands === 'off' || !look.own.length || this.late(chat)) {
        const known = chat.repair?.left && look.before.every((t) => chat.repair!.keys?.includes(t.key))
        if (look.hands === 'free' && !look.own.length && look.before.length) { if (!known) this.name(chat, lead, due, look.before) }
        // An earlier repair that is no longer open takes its say with it.
        else if (chat.repair && look.hands === 'free' && !look.own.length) this.forget(chat)
        return this.over(chat, lead, due.ev)
      }
      return this.begin(chat, lead, due, look.own)
    }
    const live = this.live.get(chat.id)
    if (!live) return this.forget(chat)
    live.ev = due.ev
    live.errors = 0
    if (!look.own.length) {
      const only = (...k: Trouble['kind'][]): boolean => live.first.every((t) => k.includes(t.kind))
      const wrote = look.changedAt > live.began
      // Told for what it was: green without a change is no repair, and a failure met on the way and put right is one.
      const was = only('busy') && r.round === 1 ? 'alone' : only('again') && look.failedAt <= live.began ? (wrote ? 'changed' : 'checked') : only('failed', 'busy', 'again') && !wrote ? 'luck' : 'repaired'
      // What turned out to be there before is named for what it is.
      return look.before.length && was !== 'alone' && look.before.some((t) => r.keys?.includes(t.key)) ? this.end(chat, 'before', true, undefined, look.before) : this.end(chat, was)
    }
    live.own = look.own
    r.keys = look.own.map((t) => t.key)
    const answer = repairAnswer(due.ev.resultText)
    if (answer?.how === 'blocked') return this.end(chat, 'blocked', true, answer.note)
    if (this.hunts(chat, r, lead, live, due)) return
    // What the person wrote in between went first: that reply was no try at the repair.
    const better = live.progress.take(look.own) || !!live.spoke
    live.spoke = false
    // "It failed before" is taken only where the record has not seen it pass.
    if (answer?.how === 'before' && look.own.every((t) => t.kind === 'failed' && !t.passed)) return this.end(chat, 'before', true, answer.note)
    if (this.late(chat)) return this.end(chat, 'time')
    if (r.round >= MAX_ROUNDS) return this.end(chat, 'stuck')
    if (better) return this.back(chat, r, lead, 'on')
    if (r.anew) return this.end(chat, 'stuck')
    r.anew = true
    this.another(chat, r, lead)
  }

  /**
   * It passed once, and the first repair did not help: before the lead tries again the app looks for the change that broke
   * it. True: the next round waits for that, but not for long.
   */
  private hunts(chat: Chat, r: Repair, lead: Account, live: Live, due: { from: number; cause: string[]; ev: TurnEnd }): boolean {
    if (live.hunt) {
      live.hunt.waiting = false
      return false
    }
    const t = live.own.find((x) => x.kind === 'failed' && x.passed && x.command)
    if (!t || !this.host.culprit || this.late(chat)) return false
    const hunt: Hunt = (live.hunt = { key: t.key, stop: new AbortController(), waiting: true })
    const goOn = (): void => {
      clearTimeout(timer)
      if (!hunt.waiting || this.closed || this.live.get(chat.id) !== live) return
      hunt.waiting = false
      if (!this.due.has(chat.id)) this.due.set(chat.id, due)
      this.wake()
      this.go(chat.id)
    }
    const timer = setTimeout(goOn, this.wait(HUNT_MS))
    this.say(chat, r, huntingLine(live.own))
    this.host.changed(chat)
    void this.host.culprit(chat, lead, t.command!, hunt.stop.signal).catch((e: Error) => { console.error('[culprit]', e.message); return null }).then((found) => {
      if (this.live.get(chat.id) !== live) return
      if (found) hunt.found = found
      const waited = hunt.waiting
      goOn()
      // The lead is at it already: it reads it between two steps, and again in the next round.
      const now = this.host.lead(chat)
      if (found && !waited && now && live.own.some((x) => x.key === hunt.key)) this.host.session(chat, now).nudge(culpritNote(found))
    })
    return true
  }

  private broke(live: Live): Culprit | undefined {
    return live.hunt?.found && live.own.some((t) => t.key === live.hunt!.key) ? live.hunt.found : undefined
  }

  /** The first round. */
  private begin(chat: Chat, lead: Account, due: { from: number; cause: string[]; ev: TurnEnd }, own: Trouble[]): void {
    const live: Live = { began: Date.now(), progress: new Progress(), first: own, own, told: new Set(), adrift: 0, errors: 0, retryAt: 0, ev: due.ev }
    live.progress.take(own)
    this.live.set(chat.id, live)
    this.wake()
    const repair: Repair = { id: uid('R'), state: 'active', from: due.from, cause: due.cause, by: lead.id, row: uid('o'), round: 0, keys: own.map((t) => t.key) }
    chat.repair = repair
    this.host.session(chat, lead).add({ id: repair.row, kind: 'auto', ts: Date.now(), of: 'repair', event: 'check', ref: repair.id, title: workingLine(own, false) })
    this.back(chat, repair, lead, 'on')
  }

  /** It failed before this work and nobody asked for it: said, and left alone. */
  private name(chat: Chat, lead: Account, due: { from: number; cause: string[] }, before: Trouble[]): void {
    const e = endWords({ how: 'before', was: before, own: before, rounds: 0 })
    chat.repair = { id: uid('R'), state: 'stopped', how: 'before', at: Date.now(), from: due.from, cause: due.cause, by: lead.id, row: uid('o'), round: 0, title: e.title, text: e.text }
    this.host.session(chat, lead).add({ id: chat.repair.row, kind: 'auto', ts: Date.now(), of: 'repair', event: e.event, ref: chat.repair.id, title: e.title, text: e.text })
    this.host.changed(chat)
  }

  /** The time the person gave is over. */
  private late(chat: Chat): boolean {
    return !!chat.timeBox && Date.now() > chat.timeBox.at && !chat.timeBox.ended
  }

  /** It got nowhere, so the way changes: a fresh agent that gets the facts and none of the opinions, or a stronger model. */
  private another(chat: Chat, r: Repair, lead: Account): void {
    const live = this.live.get(chat.id)!
    const asked = this.host.sessions(chat).flatMap((s) => s.items.filter((i) => i.kind === 'user' && i.ts >= r.from && !i.withdrawn)).map((i) => (i as Extract<Item, { kind: 'user' }>).text)
    // A part, a page or a stale check needs no other head: the lead starts over from the facts.
    const name = live.own.some((t) => t.kind === 'failed') ? this.host.fresh(chat, lead, freshBrief(live.own, asked[0] || '', chat.cwd, this.broke(live))) : null
    if (name) {
      r.round++
      r.fresh = name
      this.say(chat, r, `${troubleWords(live.own, true)}. ${name} is looking at it afresh.`)
      this.host.changed(chat)
      return
    }
    const up = this.host.stronger(chat, lead)
    if (up) r.fresh = up.label
    this.back(chat, r, lead, 'anew', up?.run)
  }

  private say(chat: Chat, r: Repair, title: string, more: Partial<RepairRow> = {}): void {
    const holder = this.host.sessions(chat).find((s) => s.account.id === r.by)
    // `of` and `ref` go with every change, so the record knows whose it is.
    holder?.patch(r.row, { of: 'repair', ref: r.id, event: 'check', title, ...more, ...(r.round ? { round: r.round } : {}) })
  }

  /** Sends the lead back, now or as soon as it can work again. */
  private back(chat: Chat, r: Repair, lead: Account, way: 'on' | 'anew', run?: Pending['run']): void {
    const live = this.live.get(chat.id)
    if (!live) return this.forget(chat)
    r.wait = undefined
    const out = this.host.unavailable(lead)
    if (out) {
      r.wait = 'allowance'
      const when = out.until ? ` Going on at ${new Date(out.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : ' Going on when somebody has allowance.'
      this.say(chat, r, `${troubleWords(live.own, r.round > 0)}.${when}`)
      this.host.changed(chat)
      return
    }
    r.round++
    this.say(chat, r, workingLine(live.own, r.round > 1, this.broke(live)))
    for (const t of live.own) if (t.kind === 'part') live.told.add(t.key)
    this.host.changed(chat)
    const pre = this.host.preface(chat, lead)
    this.host.session(chat, lead).enqueue({ kind: 'auto', auto: { of: 'repair', ref: r.id }, cause: r.cause.length ? r.cause : undefined, text: pre.text + backNote(live.own, r.round, way, this.broke(live)), origin: { kind: 'human' }, itemIds: pre.itemIds, run })
  }

  /** A reply of the repair ended with an error. */
  private failed(chat: Chat, r: Repair, lead: Account, ev: TurnEnd): boolean {
    const live = this.live.get(chat.id)
    if (!live) return false
    live.ev = ev
    if (ev.reason === 'limit') {
      // The app may be about to give the chat a lead with allowance; otherwise it waits for the refill. Neither is a round.
      r.round = Math.max(0, r.round - 1)
      r.wait = 'allowance'
      this.say(chat, r, `${troubleWords(live.own, true)}. Going on when somebody has allowance.`)
      this.host.changed(chat)
      return true
    }
    if (ev.reason !== 'auth' && ++live.errors <= 1) {
      r.round = Math.max(0, r.round - 1)
      live.retryAt = Date.now() + this.wait(RETRY_MS)
      r.wait = 'retry'
      this.say(chat, r, `${troubleWords(live.own, true)}. A reply broke off, so it is tried again in a minute.`)
      this.host.changed(chat)
      return true
    }
    this.end(chat, 'blocked', true, ev.reason === 'auth' ? `${lead.name} is signed out. Sign in again and ask for the rest` : `The replies keep breaking off (${truncate((ev.error || '').replace(/\s+/g, ' '), 100)}). Ask again in a while`)
    return true
  }

  private end(chat: Chat, how: Parameters<typeof endWords>[0]['how'], tell = true, note?: string, named?: Trouble[]): void {
    const r = chat.repair
    if (!r || r.state !== 'active') return
    const live = this.live.get(chat.id)
    this.void(chat.id)
    this.due.delete(chat.id)
    live?.hunt?.stop.abort()
    this.live.delete(chat.id)
    const e: Ending = endWords({ how, was: live?.first || [], own: named || live?.own || [], rounds: r.round, fresh: r.fresh, note })
    r.state = e.event
    r.how = how
    r.at = Date.now()
    r.wait = undefined
    if (e.event === 'met') r.keys = []
    r.title = e.title
    r.text = e.text
    const lead = this.host.lead(chat)
    const holder = this.host.sessions(chat).find((s) => s.account.id === r.by) || (lead ? this.host.session(chat, lead) : undefined)
    holder?.patch(r.row, { of: 'repair', ref: r.id, event: e.event, title: e.title, text: e.text, round: r.round || undefined })
    this.host.changed(chat)
    if (tell && e.event === 'met' && lead && live?.ev && this.host.held?.(chat)) this.over(chat, lead, live.ev)
    else if (tell && how !== 'stopped' && how !== 'closed' && lead) this.host.over(this.host.session(chat, lead), e.event === 'met' ? `${lead.name} finished` : `${lead.name} finished, but not everything holds`, e.event === 'met' ? withoutAnswer(live?.ev?.resultText || '') || e.title : `${e.title}. ${e.text || ''}`)
  }

  /** Nothing is left failed. Work that is held to points is over when those are settled. */
  private over(chat: Chat, lead: Account, ev: TurnEnd): void {
    if (!this.host.points || !this.host.held?.(chat)) return this.done(chat, lead, ev)
    const n = this.void(chat.id)
    this.looking.add(chat.id)
    void this.host.points(chat).then((next) => {
      if (this.seq.get(chat.id) !== n || !this.host.chat(chat.id)) return
      this.looked(chat.id)
      const now = this.host.lead(chat)
      if (next === 'wait' || !now) return
      if (!next) return this.done(chat, now, ev)
      const pre = this.host.preface(chat, now)
      const r = chat.repair
      this.host.session(chat, now).enqueue({ kind: 'auto', auto: { of: 'points', ref: r?.id || chat.id }, text: pre.text + next.send, origin: { kind: 'human' }, itemIds: pre.itemIds })
    }, (e) => {
      console.error('[points]', (e as Error).message)
      if (this.seq.get(chat.id) !== n) return
      this.looked(chat.id)
      this.done(chat, lead, ev)
    })
  }

  private done(chat: Chat, lead: Account, ev: TurnEnd): void {
    this.host.over(this.host.session(chat, lead), `${lead.name} finished`, withoutAnswer(ev.resultText || '') || chat.title)
  }

  private forget(chat: Chat): void {
    this.live.get(chat.id)?.hunt?.stop.abort()
    this.live.delete(chat.id)
    if (!chat.repair) return
    if (chat.repair.state === 'active') return this.end(chat, 'stopped')
    chat.repair = undefined
    this.host.changed(chat)
  }

  /** The person pressed Stop: for the whole chat, or for one agent. */
  userStopped(chat: Chat, accountId?: string): void {
    const lead = this.host.lead(chat)
    if (accountId && accountId !== lead?.id) return
    this.due.delete(chat.id)
    this.void(chat.id)
    if (chat.repair?.state === 'active') this.end(chat, 'stopped')
  }

  /** The person wrote to the lead: that goes first. What is still open is carried on after it, unless they let it be. */
  userSpoke(chat: Chat, text: string, itemId: string): void {
    this.due.delete(chat.id)
    this.void(chat.id)
    const r = chat.repair
    if (!r) return
    if (LEAVE_IT.test(text)) {
      if (r.state === 'active') this.end(chat, 'stopped')
      r.left = true
      this.host.changed(chat)
      return
    }
    if (r.state !== 'active') return
    r.wait = undefined
    const live = this.live.get(chat.id)
    if (live) {
      live.retryAt = 0
      live.spoke = true
    }
    if (!r.cause.includes(itemId)) r.cause = [...r.cause, itemId]
    this.host.changed(chat)
  }

  /** Somebody else leads now: a repair under way goes on with them. */
  leadChanged(chat: Chat, next: Account): void {
    if (chat.repair?.state !== 'active') return
    this.handing.set(chat.id, { to: next.id, at: Date.now() })
    this.void(chat.id)
    this.due.delete(chat.id)
    chat.repair.wait = 'lead'
    this.host.changed(chat)
  }

  private tick(): void {
    const now = Date.now()
    for (const id of [...this.due.keys()]) this.go(id)
    for (const [id, live] of [...this.live]) {
      const chat = this.host.chat(id)
      const r = chat?.repair
      if (!chat || r?.state !== 'active') {
        this.live.delete(id)
        continue
      }
      const lead = this.host.lead(chat)
      if (!lead || !this.host.quiet(chat, lead) || this.looking.has(id) || this.due.has(id)) {
        live.adrift = 0
        continue
      }
      if (this.late(chat)) this.end(chat, 'time')
      // The app itself is at it.
      else if (live.hunt?.waiting) live.adrift = 0
      else if (r.wait === 'retry') {
        if (now >= live.retryAt) this.back(chat, r, lead, 'on')
      } else if (r.wait) {
        if (!this.host.unavailable(lead)) this.back(chat, r, lead, 'on')
      } else if (!live.adrift) live.adrift = now
      // Nothing is under way and nothing is owed: the record says where it stands.
      else if (now - live.adrift > this.wait(ADRIFT_MS)) {
        live.adrift = 0
        this.due.set(id, { from: r.from, cause: r.cause, ev: live.ev || { type: 'turn-end', status: 'done', resultText: '', durationMs: 0 } })
        this.go(id)
      }
    }
  }
}
