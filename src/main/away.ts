// "While you were away" in the main process: keeps when the person was last at Ensemble, puts the page together
// from the stored record, and decides once per absence whether to offer it. The rules are in src/shared/away.ts.
import fs from 'node:fs'
import path from 'node:path'
import {
  freshPresence,
  lastFinished,
  look,
  orderStories,
  readPresence,
  storyOf,
  workersOf,
  worthOffering,
  countsOf,
  type Absence,
  type AwayDigest,
  type AwayOffer,
  type AwayStory,
  type Look,
  type Presence,
} from '../shared/away'
import { reviewsIn } from '../shared/work-copies'
import type { TraceRecord } from '../shared/trace'
import type { Account, Chat, Task } from '../shared/types'
import { readJson, writeJson } from './util'

const HOUR = 3_600_000
/** Presence is written at most this often while nothing special happens. */
const SAVE_MS = 60_000
/** How much of one chat's record is read, newest first. */
const READ_BYTES = 6 * 1024 * 1024
/** On a quiet night: how far back the last finished chats are looked for, in how many chats, and how much of each is read. */
const BEFORE = { span: 30 * 24 * HOUR, chats: 8, bytes: 512 * 1024 }
/** An offer nobody answered is still worth making after a restart for this long. */
const OFFER_FOR = 12 * HOUR

export interface AwayHost {
  /** Where presence is kept. */
  dataDir: string
  now?(): number
  /** The chats the window lists, no others: what Mission control may show, this page may show. */
  chats(): Chat[]
  tasks(chatId: string): Task[]
  lead(chat: Chat): string | undefined
  /** Agents at work in a chat now, and those of them that wait for the person. */
  atWork(chatId: string): { busy: string[]; waiting: string[] }
  read(chatId: string, from: number, budget: number): Promise<{ recs: TraceRecord[]; partial: boolean }>
  /** When a chat's record was last written to. */
  writtenAt(chatId: string): Promise<number>
  who(id: string): { name: string; accent?: Account['accent'] } | undefined
  base(id: string): string
  offer(offer: AwayOffer | null): void
}

/** A chat whose work waits for the person's own decision. */
/** What was cut short in a wish's chat goes on by itself. */
export const waitsForPerson = (chat: Chat, waiting: number, tasks: Task[]): boolean =>
  waiting > 0 || (!!chat.recovery && !chat.wish) || chat.goal?.status === 'blocked' || !!reviewsIn(tasks)

export class Away {
  private presence: Presence
  private saved = 0
  private pending: AwayOffer | null = null
  private closed = false

  constructor(private host: AwayHost) {
    const now = this.now()
    // First run: there is nothing to have been away from.
    this.presence = readPresence(readJson<unknown>(this.file, null), now) || freshPresence(now)
  }

  private get file(): string {
    return path.join(this.host.dataDir, 'presence.json')
  }

  private now(): number {
    return this.host.now?.() ?? Date.now()
  }

  /** After a restart: the last absence is offered again only when its offer was never answered. */
  async start(): Promise<void> {
    const a = this.presence.absence
    if (a && this.presence.answered !== a.id && this.now() - a.to < OFFER_FOR) await this.consider(a)
  }

  /** One look at the computer. Resolves to the absence that ended with it, once its page is known to hold something or not. */
  async see(l: Look): Promise<Absence | undefined> {
    if (this.closed) return undefined
    const { presence, back } = look(this.presence, l)
    this.presence = presence
    if (back) {
      // An offer from an earlier absence gives way to this one.
      this.clear()
      this.save()
      await this.consider(back)
    } else if (l.now - this.saved >= SAVE_MS) this.save()
    return back
  }

  save(): void {
    this.saved = this.now()
    writeJson(this.file, this.presence)
  }

  dispose(): void {
    if (this.closed) return
    this.save()
    this.closed = true
  }

  /** The person's last own touch of this computer. */
  get inputAt(): number {
    return this.presence.inputAt
  }

  current(): AwayOffer | null {
    return this.pending
  }

  /** The person opened the page or waved the offer away. Either way it does not come back. */
  answered(id: string): void {
    if (this.presence.absence?.id !== id) return
    this.presence = { ...this.presence, answered: id }
    this.clear()
    this.save()
  }

  /** Takes the offer back, in the window too. */
  private clear(): void {
    if (!this.pending) return
    this.pending = null
    this.host.offer(null)
  }

  /** A deleted chat is in no count and in no name any more, also not in an offer that is already standing. */
  chatGone(chatId: string): void {
    const p = this.pending
    if (!p?.chats.some((c) => c.chatId === chatId)) return
    const chats = p.chats.filter((c) => c.chatId !== chatId)
    if (!worthOffering(countsOf(chats, new Set(chats.filter((c) => this.waits(c.chatId)).map((c) => c.chatId))))) return this.clear()
    this.pending = { ...p, chats }
    this.host.offer(this.pending)
  }

  private async consider(a: Absence): Promise<void> {
    const { stories } = await this.gather(a.from, a.to)
    if (this.closed || this.presence.absence?.id !== a.id || this.presence.answered === a.id) return
    const waiting = new Set(stories.filter((s) => this.waits(s.chatId)).map((s) => s.chatId))
    if (!worthOffering(countsOf(stories, waiting))) return
    this.pending = { ...a, chats: stories.map((s) => ({ chatId: s.chatId, title: s.title, state: s.state, ...(s.short ? { short: true } : {}), ...(s.tasks.some((t) => t.review) ? { review: true } : {}) })) }
    this.host.offer(this.pending)
  }

  private waits(chatId: string): boolean {
    const chat = this.host.chats().find((c) => c.id === chatId)
    return !!chat && waitsForPerson(chat, this.host.atWork(chatId).waiting.length, this.host.tasks(chatId))
  }

  /** The page: the last absence, or the last 24 hours when that was asked for or no absence is on record. */
  async digest(scope: 'last' | 'day' = 'last'): Promise<AwayDigest> {
    const absence = (scope === 'last' && this.presence.absence) || null
    const now = this.now()
    const [from, to] = absence ? [absence.from, absence.to] : [now - 24 * HOUR, now]
    const { stories, names } = await this.gather(from, to)
    // A picture that has been deleted since is said to be gone, not shown broken.
    await Promise.all(
      stories.flatMap((s) =>
        s.made.map(async (m) => {
          const file = path.isAbsolute(m.path) ? m.path : path.join(s.cwd, m.path)
          m.path = file
          if (!(await fs.promises.access(file).then(() => true, () => false))) m.gone = true
        }),
      ),
    )
    const before = stories.length ? [] : await this.before(from, names)
    return { from, to, absence, stories, ...(before.length ? { before } : {}), workers: workersOf(stories, (id) => names[id]?.name || this.host.who(id)?.name || 'An account that has been removed'), names }
  }

  /** What was finished last before a quiet stretch, as it stood when that began. */
  private async before(to: number, names: AwayDigest['names']): Promise<AwayDigest['before'] & object> {
    const got = await this.gather(to - BEFORE.span, to, BEFORE)
    const last = lastFinished(got.stories, new Set(got.stories.filter((s) => this.waits(s.chatId)).map((s) => s.chatId)))
    for (const b of last) if (b.words) names[b.words.agent] ||= got.names[b.words.agent]
    return last
  }

  private async gather(from: number, to: number, only?: { chats: number; bytes: number }): Promise<{ stories: AwayStory[]; names: AwayDigest['names'] }> {
    const names: AwayDigest['names'] = {}
    const stories: AwayStory[] = []
    const chats = this.host.chats()
    const wrote = await Promise.all(chats.map((c) => this.host.writtenAt(c.id)))
    const touched = chats
      .map((chat, k) => ({ chat, at: Math.max(wrote[k], chat.recovery?.at || 0) }))
      .filter(({ chat, at }) => at >= from || this.host.atWork(chat.id).busy.length > 0 || this.host.tasks(chat.id).some((t) => (t.finishedAt || 0) >= from))
      .sort((a, b) => b.at - a.at)
      .slice(0, only?.chats)
    for (const { chat } of touched) {
      // One chat at a time, so a long night does not hold up the rest of the app while it is read.
      const { recs, partial } = await this.host.read(chat.id, from, only?.bytes ?? READ_BYTES)
      const called = new Map<string, string>()
      for (const r of recs) if (r.t === 'turn-start') called.set(r.agent, r.name)
      const name = (id: string): string => this.host.who(id)?.name || called.get(id) || 'A teammate'
      // Deleted while its record was being read: it is not told about.
      if (!this.host.chats().some((c) => c.id === chat.id)) continue
      const story = storyOf({
        chat,
        lead: this.host.lead(chat),
        recs,
        tasks: this.host.tasks(chat.id),
        busy: new Set(this.host.atWork(chat.id).busy),
        from,
        to,
        now: this.now(),
        base: (id) => this.host.base(id),
        name,
        partial,
      })
      if (!story) continue
      stories.push(story)
      for (const id of new Set([...story.agents, ...story.runs.map((r) => r.base), ...story.tasks.map((t) => t.agent), ...story.made.map((m) => m.agent), ...(story.words ? [story.words.agent] : [])])) {
        const accent = this.host.who(id)?.accent ?? this.host.who(this.host.base(id))?.accent
        names[id] ||= { name: name(id), base: this.host.base(id), ...(accent ? { accent } : {}) }
      }
    }
    return { stories: orderStories(stories), names }
  }
}
