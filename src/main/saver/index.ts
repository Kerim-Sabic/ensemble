// The saver's part of the hub: the work gets no worse and uses less. See Saver.md in the 10.0 plan for the numbers.
import fs from 'node:fs'
import path from 'node:path'
import type { Item, Task } from '@shared/types'
import type { MemoryStore } from '../memory'
import type { SaverHost } from './claude-hooks'
import { ownNotesLine, takeOver } from './claude-notes'
import { ProjectKnowledge } from './known'
import { handBack, notesFrom, type Notes, type NotesInput } from './notes'
import { OutsideStore } from './outside'

/** After this long without a request the provider has let the conversation go, and the next one writes all of it again at the dearest price. */
const COLD_MS = 60 * 60_000
/** Under this many tokens a conversation is kept: what a fresh one would read again costs as much. */
const LARGE = 120_000

export class HubSaver {
  readonly outside: OutsideStore
  /** What the team learned about each project. For briefs: `known.forWork(cwd, text, notes)`, or Hub.knownFor. */
  readonly known: ProjectKnowledge
  private looked = new Map<string, { at: number; safe: boolean }>()
  constructor(private dataDir: string) {
    this.outside = new OutsideStore(dataDir)
    this.known = new ProjectKnowledge(path.join(dataDir, 'known'))
  }

  /** Claude Code's own notes for a folder are in the team's memory, all of them. Looked at again after a minute. */
  hasOwnNotes(cwd: string, configDirs: string[], store: MemoryStore): boolean {
    const was = this.looked.get(cwd)
    if (was && Date.now() - was.at < 60_000) return was.safe
    const safe = takeOver({ cwd, configDirs, store, ledger: path.join(this.dataDir, 'claude-notes.json') })
    this.looked.set(cwd, { at: Date.now(), safe })
    return safe
  }

  ownNotesLine(store: MemoryStore, cwd: string): string {
    return ownNotesLine(store.notes, cwd)
  }

  /** What an agent's program gets. The folder is there from the start: the program is told that it may read in it. */
  hostFor(chatId: string, agentId: string, record: () => NotesInput): SaverHost | undefined {
    const folder = this.outside.folder(chatId, agentId)
    try {
      fs.mkdirSync(folder, { recursive: true })
    } catch {
      return undefined
    }
    return { folder, keep: this.outside.keepFor(chatId, agentId), handBack: () => handBack(this.notes(record())) }
  }

  notes(i: NotesInput): Notes {
    return notesFrom({ stat: changedAt, ...i })
  }

  /** The checks of the latest work, for what is known about the project. Only the end of a long conversation is read. */
  checksOf(items: Item[]): Notes['checks'] {
    return notesFrom({ items: items.slice(-400), person: [] }).checks
  }

  /** What a fresh conversation is told of the one before it, without the task, which follows in full. */
  before(i: NotesInput): string {
    return handBack({ ...this.notes(i), task: undefined, open: [] }, 6000)
  }
}

function changedAt(file: string): number | null {
  try {
    return fs.statSync(file).mtimeMs
  } catch (e) {
    // Not there is an answer; not allowed to look is not.
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : 0
  }
}

/**
 * Whether a task is better begun in a fresh conversation: the old one is large, has gone cold (so all of it would be
 * written again), and the task has nothing to do with it. Only then: from real steps, a fresh start for every task
 * saves 3 % at best and nothing once an agent has to read 30,000 tokens again.
 */
export function betterFresh(i: { items: Item[]; tokens: number | undefined; now?: number; next: Pick<Task, 'title' | 'brief' | 'after'>; earlier: Pick<Task, 'id' | 'title' | 'brief'>[] }): boolean {
  if (!i.tokens || i.tokens < LARGE) return false
  let last = 0
  for (let k = i.items.length - 1; k >= 0 && !last; k--) if (i.items[k].kind === 'turn') last = i.items[k].ts
  return !!last && (i.now ?? Date.now()) - last > COLD_MS && unrelated(i.next, i.earlier)
}

/** Words that say a task goes on from something. */
const GOES_ON = /\b(continue|continues|carry on|go on|follow[- ]?up|the rest|as before|again|earlier|previous(?:ly)?|your (?:last|report|branch|work|change|changes|findings|commit)|you (?:built|wrote|found|made|did|reported|left)|still open|fix(?:es)? from|review of your|weiter|nochmal|wieder|nastavi|opet)\b/i
const wordsOf = (t: Pick<Task, 'title' | 'brief'>): Set<string> => new Set((`${t.title} ${t.brief}`.toLowerCase().match(/[\p{L}\d][\p{L}\d_./\\-]{4,}/gu) || []).map((w) => w.replace(/[.\\/-]+$/, '')))

/** In doubt a task belongs to the work before it, and the conversation is kept. */
export function unrelated(next: Pick<Task, 'title' | 'brief' | 'after'>, earlier: Pick<Task, 'id' | 'title' | 'brief'>[]): boolean {
  if (!earlier.length) return false
  const text = `${next.title} ${next.brief}`
  if (GOES_ON.test(text)) return false
  if (earlier.some((t) => next.after?.includes(t.id) || new RegExp(`\\b${t.id}\\b`).test(text))) return false
  const mine = wordsOf(next)
  // Too few words to tell.
  if (mine.size < 12) return false
  return earlier.slice(-4).every((t) => {
    const theirs = wordsOf(t)
    let same = 0
    for (const w of mine) if (theirs.has(w)) same++
    return same / Math.min(mine.size, Math.max(1, theirs.size)) < 0.15
  })
}
