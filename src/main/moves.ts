// "Move to another chat", kept on disk until it is over. A message on its way is written down here before anything is
// taken from the chat it leaves, so there is no moment at which its words and files exist nowhere: they stand in the
// chat it came from until this is saved, and from then on the window can always put them where they were going.
//
//   saved     the draft for the other chat is written here
//   left      the message is withdrawn where it came from (finished at the next start if the app ended before that)
//   placed    the window has the draft. Its own storage reaches the disk some time later, so the entry stays
//   over      a later start read the draft back from a place the person can open (settleMoved in drafts.ts), or it was
//             sent, emptied or discarded by the person
//
// Sending goes by the id alone, whether or not its entry is over: it is written down before the message is saved in
// its chat, looked for there at the next start if the app ended in between, and remembered once it stands there. A
// draft of it that the window reads back after a crash is then not kept, and it is never sent a second time.
import path from 'node:path'
import type { Attachment, MovedMessage, OpenMove } from '../shared/types'
import { readJson, writeJson } from './util'

export interface MoveEntry extends OpenMove {
  at: number
  /** The chat it left, and its rows there: the one that was moved first, then copies with other leads. */
  from: string
  rows: { agent: string; item: string }[]
  /** The other chat's name, for the note that stays. */
  title: string
  how: MovedMessage['how']
  note: string
  /** A reply had begun on it. */
  ran?: boolean
  /** What was called off with it, by id. */
  tasks: string[]
  goal?: string
  loops?: string[]
  /** Withdrawn where it came from. Until then it stands there, and only there. */
  left?: boolean
}

const sound = (e: unknown): e is MoveEntry => {
  const m = e as MoveEntry
  return !!m && typeof m === 'object' && typeof m.id === 'string' && typeof m.from === 'string' && typeof m.text === 'string' && Array.isArray(m.files) && Array.isArray(m.rows) && Array.isArray(m.tasks)
}

/** Ids of sent ones that are remembered: far more than could still stand in a window's storage. */
const SENT_KEPT = 200

export class Moves {
  private list: MoveEntry[] = []
  private sent: string[] = []
  /** Being sent right now, and in which chat: by id, as those that were sent are. */
  private going = new Map<string, string>()
  /** Placed before this start: a draft found in the window now was read from the disk. */
  private older = new Set<string>()
  private asked = false

  constructor(private file: string) {
    const raw = readJson<{ open?: unknown; sent?: unknown; going?: unknown } | null>(file, null)
    this.list = Array.isArray(raw?.open) ? raw.open.filter(sound) : []
    this.sent = Array.isArray(raw?.sent) ? raw.sent.filter((x): x is string => typeof x === 'string') : []
    this.going = new Map((Array.isArray(raw?.going) ? raw.going : []).filter((x): x is [string, string] => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string'))
    this.older = new Set(this.list.map((e) => e.id))
  }

  static in(dataDir: string): Moves {
    return new Moves(path.join(dataDir, 'moves.json'))
  }

  all(): readonly MoveEntry[] {
    return this.list
  }

  private save(next: MoveEntry[]): boolean {
    if (!writeJson(this.file, { open: next, sent: this.sent, going: [...this.going] })) return false
    this.list = next
    return true
  }

  /** Written down, or nothing has happened. */
  add(e: MoveEntry): void {
    if (!this.save([...this.list, e])) throw new Error('The move could not be saved, so your message stays here. Check free space and try again.')
  }

  /** Changes what is known of one. When that cannot be saved it still holds until the app closes; the next start works it out again. */
  mark(id: string, patch: Partial<MoveEntry>): void {
    const next = this.list.map((e) => (e.id === id ? { ...e, ...patch } : e))
    if (!this.save(next)) this.list = next
  }

  drop(ids: string[]): void {
    const next = this.list.filter((e) => !ids.includes(e.id))
    if (next.length === this.list.length) return
    if (!this.save(next)) this.list = next
  }

  /** These are being sent in this chat, or (null) that came to nothing and they are drafts as before. */
  sending(ids: string[], chatId: string | null): void {
    for (const id of ids) if (chatId) this.going.set(id, chatId)
    else this.going.delete(id)
    this.save(this.list)
  }

  /** Which are on their way, and where to. */
  onTheWay(): [string, string][] {
    return [...this.going]
  }

  /** These stand in their chat as sent messages: whatever else is known of them is over. */
  arrived(ids: string[]): void {
    if (!ids.length) return
    for (const id of ids) this.going.delete(id)
    this.sent = [...this.sent.filter((id) => !ids.includes(id)), ...ids].slice(-SENT_KEPT)
    const next = this.list.filter((e) => !ids.includes(e.id))
    if (!this.save(next)) this.list = next
  }

  /** These were taken back before anyone read them. */
  notSent(ids: string[]): void {
    if (!ids.length) return
    this.sent = this.sent.filter((id) => !ids.includes(id))
    this.save(this.list)
  }

  wasSent(id: string): boolean {
    return this.sent.includes(id)
  }

  /** What the window has to hold: everything that has left its chat and has not arrived for good. And what it must not hold any more. */
  open(): { open: OpenMove[]; sent: string[] } {
    // A window that opens again in the same run may read its drafts from memory: that says nothing about the disk.
    if (this.asked) this.older.clear()
    this.asked = true
    const open = this.list.filter((e) => e.left && !this.going.has(e.id)).map(({ id, to, cwd, text, files }) => ({ id, to, cwd, text, files: files.map((f: Attachment) => ({ path: f.path, name: f.name, kind: f.kind })) }))
    return { open, sent: [...this.sent] }
  }

  settle(ids: string[], how: 'placed' | 'kept' | 'gone'): void {
    if (how === 'placed') ids.forEach((id) => this.older.delete(id))
    else this.drop(how === 'gone' ? ids : ids.filter((id) => this.older.has(id)))
  }
}
