// Keeps work to the time the person gave it (Chat.timeBox). Tells the lead and the teammates how the time goes, in the
// reply under way at its next step and without cutting one short; an idle agent hears it with whatever reaches it next.
// The one thing that wakes a lead is the end of the time with work still out. Nothing is ever stopped because of it.
import { boxEnd, boxLine, changedNote, dueMark, leadNote, marksOf, nextMark, shareChanged, shareMarks, shareNote, shareOf, taskLine, type Mark, type Share, type ShareMark } from '@shared/timebox'
import type { Account, Chat, Task, TimeBox } from '@shared/types'
import type { AgentSession, Pending } from './session'

export interface ClockHost {
  lead(chat: Chat): Account | null
  session(chat: Chat, accountId: string): AgentSession | undefined
  tasks(chatId: string): Task[]
  name(accountId: string): string
  /** Anything under way or waiting besides a reply of the lead's own and the person's next messages. */
  out(chat: Chat, lead: Account): boolean
  /** The chat was stopped, or its lead has no allowance: nobody is told anything now. */
  mute(chat: Chat, lead: Account): boolean
  /** Starts a reply of the lead's. */
  wake(chat: Chat, lead: Account, text: string): void
  changed(chat: Chat): void
}

interface TaskState {
  start: number
  told: Set<ShareMark>
  /** The person changed the time and this agent, which was given one, has not heard. */
  news?: boolean
}
interface State {
  chat: Chat
  box: TimeBox
  /** The lead that knows of this time. */
  knows?: string
  news?: boolean
  told: Set<Mark>
  tasks: Map<string, TaskState>
  /** When the lead last ended a reply well. The time is over once nothing is out as well. */
  delivered?: number
  timer?: NodeJS.Timeout
}

/** What one agent is owed now, and what to remember once it has it. */
interface Owed {
  text: string
  given(): void
  /** It did not reach them after all. */
  back(): void
}

export class Clock {
  /** Replaceable in checks. */
  now: () => number = () => Date.now()
  private readonly all = new Map<string, State>()
  /** Given to a reply that has not ended yet: owed again if it is cut short. */
  private readonly given = new Map<string, Owed[]>()
  constructor(private host: ClockHost) {}

  /** The time was set, changed or taken off. `told`: it goes with a message that says so. */
  set(chat: Chat, told = false): void {
    const was = this.all.get(chat.id)
    clearTimeout(was?.timer)
    const box = chat.timeBox
    if (!box || (box.ended && !was)) return void this.all.delete(chat.id)
    if (box.ended && box.ended !== 'cleared') return void this.all.delete(chat.id)
    const lead = this.host.lead(chat)
    const s: State = { chat, box, told: new Set(), tasks: was?.tasks || new Map(), knows: was?.knows }
    // Only those who were told a time hear that it changed.
    if (told) s.knows = lead?.id
    else s.news = !!was && !!was.knows
    for (const [id, t] of s.tasks) s.tasks.set(id, { start: box.ended ? t.start : this.now(), told: new Set(), news: true })
    // Tasks already at work get their share of it from here on, and hear of it at their next step.
    if (!box.ended) for (const t of this.host.tasks(chat.id)) if (t.status === 'running' && !s.tasks.has(t.id)) s.tasks.set(t.id, { start: this.now(), told: new Set(), news: true })
    this.all.set(chat.id, s)
    this.look(chat)
  }

  forget(chatId: string): void {
    clearTimeout(this.all.get(chatId)?.timer)
    this.all.delete(chatId)
  }

  dispose(): void {
    for (const s of this.all.values()) clearTimeout(s.timer)
    this.all.clear()
  }

  /** After a start of the app: what the disk says still runs. */
  resume(chats: Iterable<Chat>): void {
    for (const chat of chats) if (chat.timeBox && !chat.timeBox.ended) {
      this.all.set(chat.id, { chat, box: chat.timeBox, told: new Set(), tasks: new Map() })
      this.look(chat)
    }
  }

  /** The line for a task that is handed out now. */
  forTask(task: Task): string {
    const s = this.all.get(task.chatId)
    if (!s || s.box.ended) return ''
    const now = this.now()
    s.tasks.set(task.id, { start: now, told: new Set() })
    this.look(s.chat)
    return `\n\nNote from the app: ${taskLine(this.share(s, task), now)}`
  }

  private share(s: State, task: Task): Share {
    let depth = 1
    const list = this.host.tasks(task.chatId)
    for (let p = task.parentTaskId; p && depth < 6; depth++) p = list.find((t) => t.id === p)?.parentTaskId
    return shareOf(s.box, s.tasks.get(task.id)?.start ?? task.startedAt ?? s.box.from, depth)
  }

  /** What this agent is owed on the turn it is on (`taskId`), or about to begin. */
  private owed(session: AgentSession, taskId?: string): Owed | null {
    const s = this.all.get(session.chat.id)
    if (!s) return null
    const now = this.now()
    const task = taskId ? this.host.tasks(s.chat.id).find((t) => t.id === taskId) : undefined
    if (task) {
      const t = s.tasks.get(task.id)
      if (!t) return null
      if (s.box.ended) return t.news ? { text: shareChanged(null, now), given: () => { s.tasks.delete(task.id); this.tidy(s) }, back: () => { s.tasks.set(task.id, t) } } : null
      const share = this.share(s, task)
      const mark = dueMark(shareMarks(share), t.told, now)
      if (!mark && !t.news) return null
      const news = t.news
      return {
        text: mark ? shareNote(mark, share, now) : shareChanged(share, now),
        given: () => { t.news = false; if (mark) t.told.add(mark) },
        back: () => { t.news = news; if (mark) t.told.delete(mark) },
      }
    }
    const lead = this.host.lead(s.chat)
    if (!lead || lead.id !== session.account.id) return null
    if (s.box.ended) return s.news && s.knows === lead.id ? { text: changedNote(null, now), given: () => { s.news = false; this.tidy(s) }, back: () => { s.news = true } } : null
    const mark = dueMark(marksOf(s.box), s.told, now)
    const knew = s.knows
    const news = s.news
    const fresh = knew !== lead.id
    if (!mark && !fresh && !news) return null
    const text = mark ? leadNote(mark, s.box, now, this.stillOut(s.chat, lead)) : fresh ? boxLine(s.box, now) : changedNote(s.box, now)
    return {
      text: mark && fresh && mark !== 'over' ? `${boxLine(s.box, now)}\n${text}` : text,
      given: () => { s.knows = lead.id; s.news = false; if (mark) s.told.add(mark) },
      back: () => { s.knows = knew; s.news = news; if (mark) s.told.delete(mark) },
    }
  }

  private stillOut(chat: Chat, lead: Account): string[] {
    return this.host.tasks(chat.id).filter((t) => (t.status === 'running' || t.status === 'queued') && t.from === lead.id).slice(0, 8)
      .map((t) => `${t.id} "${t.title.slice(0, 60)}" (${this.host.name(t.to)}${t.status === 'queued' ? ', not begun' : ''})`)
  }

  /** Nothing is left to say about a time that was taken off. */
  private tidy(s: State): void {
    if (s.box.ended && !s.news && ![...s.tasks.values()].some((t) => t.news) && this.all.get(s.chat.id) === s) this.forget(s.chat.id)
  }

  private give(session: AgentSession, o: Owed): string {
    o.given()
    this.given.set(session.key, [...(this.given.get(session.key) || []), o])
    return o.text
  }

  /** The message that brought the time is still in the line: the reply under way is about something else. */
  private unread(s: State, session: AgentSession): boolean {
    if (!s.box.itemId || s.knows !== session.account.id) return false
    const row = session.items.find((i) => i.id === s.box.itemId)
    return row?.kind === 'user' && !!row.queued
  }

  /** A turn begins: what it has to know about the time goes ahead of what it is for. */
  turnStart(session: AgentSession, pending: Pending): void {
    const s = this.all.get(session.chat.id)
    if (!s) return
    if (this.host.lead(s.chat)?.id === session.account.id) {
      s.delivered = undefined
      // The person has spoken to it again since they stopped it.
      if (pending.kind === 'user' && s.box.hush === 'stopped') s.box.hush = undefined
    }
    const t = pending.taskId ? s.tasks.get(pending.taskId) : undefined
    // Handed out before there was a time, or since the app was started: its share counts from now.
    if (pending.taskId && !t && !s.box.ended) s.tasks.set(pending.taskId, { start: this.now(), told: new Set() })
    // Nothing is sent with a turn the program began itself, and a question is answered as it was put.
    if (!pending.own && pending.kind !== 'ask' && !pending.jsonOnly && !pending.run?.quick && !pending.run?.briefReply) {
      const o = this.owed(session, pending.taskId)
      if (o) pending.text = `${this.give(session, o)}\n\n${pending.text}`
    }
    this.look(session.chat)
  }

  /** A step ended, or the time moved on: a reply under way is told now if it can be, and otherwise at its next step. */
  step(session: AgentSession): void {
    const s = this.all.get(session.chat.id)
    if (!s || !session.busy || !session.takesNotes || this.unread(s, session)) return
    const o = this.owed(session, session.currentTaskId || undefined)
    if (o && session.nudge(o.text)) this.give(session, o)
  }

  /** With a team tool's answer, for a program that takes no words while it works. */
  late(session: AgentSession): string {
    const s = this.all.get(session.chat.id)
    if (!s || !session.busy || session.takesNotes || this.unread(s, session)) return ''
    const o = this.owed(session, session.currentTaskId || undefined)
    return o ? `\n\n${this.give(session, o)}` : ''
  }

  /** A reply ended. Cut short: whoever goes on hears again what it was told. */
  turnOver(session: AgentSession, ok: boolean): void {
    if (!ok) for (const g of (this.given.get(session.key) || []).reverse()) g.back()
    this.given.delete(session.key)
  }

  /** Everything that follows from the end of a reply is done. `delivered`: the lead's, ended well, and nothing of its own runs. */
  turnEnd(session: AgentSession, delivered: boolean): void {
    const s = this.all.get(session.chat.id)
    if (!s) return
    if (delivered && this.host.lead(s.chat)?.id === session.account.id && !this.unread(s, session)) s.delivered = this.now()
    this.look(s.chat)
  }

  /** The person stopped the whole chat: there is nothing left to be in time with. */
  stopped(chatId: string): void {
    const s = this.all.get(chatId)
    if (s && !s.box.ended) this.end(s, 'cleared')
  }

  /** The person stopped the lead's reply: the end of the time does not set it going again. */
  halted(chatId: string): void {
    const s = this.all.get(chatId)
    if (!s || s.box.ended || s.box.hush) return
    s.box.hush = 'stopped'
    this.host.changed(s.chat)
  }

  private end(s: State, how: NonNullable<TimeBox['ended']>): void {
    s.chat.timeBox = { ...s.box, ended: how, endedAt: this.now() }
    this.forget(s.chat.id)
    this.host.changed(s.chat)
  }

  /** Tells whoever is at work what has come due, and sets the clock for what comes next. */
  look(chat: Chat): void {
    const s = this.all.get(chat.id)
    if (!s) return
    clearTimeout(s.timer)
    const now = this.now()
    const lead = this.host.lead(chat)
    const list = this.host.tasks(chat.id)
    for (const id of [...s.tasks.keys()]) if (!list.some((t) => t.id === id && (t.status === 'running' || t.status === 'queued'))) s.tasks.delete(id)
    this.tidy(s)
    if (this.all.get(chat.id) !== s) return
    for (const id of new Set([...(lead ? [lead.id] : []), ...[...s.tasks.keys()].flatMap((k) => list.find((t) => t.id === k)?.to || [])])) {
      const at = this.host.session(chat, id)
      if (at) this.step(at)
    }
    if (s.box.ended) return
    const mine = lead ? this.host.session(chat, lead.id) : undefined
    const how = lead && s.delivered ? boxEnd(s.box, { delivered: !mine?.busy, out: this.host.out(chat, lead) || (!s.box.itemId && !!mine?.linedUp((p) => p.kind === 'user')) }, s.delivered) : null
    if (how) return this.end(s, how)
    if (now >= s.box.at && lead && !mine?.busy && !s.told.has('over')) {
      // The end of the time, and the lead sits waiting. With work still out it is time to deliver; with nothing under way
      // (stopped, or never begun) there is nobody to tell and nothing to be in time with.
      if (!this.host.out(chat, lead)) return this.end(s, 'cleared')
      // Once for each time given, however that reply ends (kept with the chat, so also after a restart). The words about the
      // time go ahead of these when the reply begins (turnStart).
      if (mine && !s.box.hush && !mine.state.queued && !this.host.mute(chat, lead)) {
        s.box.hush = 'told'
        this.host.changed(chat)
        return this.host.wake(chat, lead, 'Some of the work is still out. Answer the person now.')
      }
    }
    const next = [nextMark(marksOf(s.box), now), ...list.filter((t) => s.tasks.has(t.id)).map((t) => nextMark(shareMarks(this.share(s, t)), now))].filter((x): x is number => x !== null)
    if (!next.length) return
    s.timer = setTimeout(() => this.look(chat), Math.min(Math.min(...next) - now + 20, 2 ** 31 - 1))
    s.timer.unref?.()
  }
}
