// Search over the raw record: every chat's own words, returned as the real messages, with the chat,
// the date and who said it. The research behind memory with receipts (a research note on self-improving agents,
// 2026-11-20) found plain retrieval of the original text matching or beating extracted memories, so
// this is the source of truth; notes are only the small part that is always loaded.
//
// Since 4.2 the words are kept in an index on disk (Cortex's chat index, src/cortex/chats.ts): each
// transcript is read once, and again only when it changes, so a search never reads the transcripts
// themselves. Transcripts on disk are read by a worker thread; a transcript that is open (its rows
// may be newer than its file) is indexed from memory, only the rows that are new.
import path from 'node:path'
import type { Chat, HistoryHit, Item } from '@shared/types'
import { scopeKey } from '@shared/memory'
import { ChatSearch } from '../cortex/service'
import { queryTerms } from '../cortex/text'

export interface RecallHost {
  dataDir: string
  chats(): Chat[]
  /** The rows of an agent's transcript while its session is open (they may be newer than the file), else null. */
  liveItems(chatId: string, accountId: string): Item[] | null
  /** Every transcript that is open right now. */
  live?(): { chatId: string; accountId: string; items: Item[] }[]
  nameOf(accountId: string): string
  /** The built Cortex worker, when there is one: transcripts on disk are then read off this thread. */
  worker?: string | null
}

/** Every chat's words, indexed so a search answers in milliseconds however much was said. */
export class Recall {
  private chats: ChatSearch
  /** How long the last search took, and how many rows the index held, for the checks and the report. */
  last = { ms: 0, rows: 0 }

  constructor(private host: RecallHost) {
    this.chats = new ChatSearch({
      chatsDir: path.join(host.dataDir, 'chats'),
      indexDir: path.join(host.dataDir, 'cortex'),
      worker: host.worker,
      live: () => (host.live ? host.live() : []),
    })
  }

  /** Starts reading the transcripts into the index now, so the first search does not wait for it. */
  warm(): void {
    this.chats.warm()
  }

  /** The index has what was said until now (the search for everything reads it beside this thread). */
  fresh(): Promise<void> {
    return this.chats.sync()
  }

  /** Kept for callers from before the index was on disk: there is nothing in memory to drop now. */
  tidy(_now?: number): void {}

  /**
   * The messages that best match a query, best first. Ranked by BM25 over the words (rare words
   * count most), with the words appearing together as a phrase counting extra, the person's own
   * messages a little ahead of the team's, and older messages slowly losing weight (half over a year).
   * `scope` keeps to chats in one project folder; `exclude` leaves one chat out (the one asking).
   */
  async search(query: string, opts: { scope?: string | null; exclude?: string; limit?: number; now?: number } = {}): Promise<HistoryHit[]> {
    const started = performance.now()
    const scope = scopeKey(opts.scope)
    const byId = new Map<string, Chat>()
    for (const c of this.host.chats()) if (c.id !== opts.exclude && (!scope || scopeKey(c.cwd) === scope)) byId.set(c.id, c)
    const q = queryTerms(query)
    const found = await this.chats.search(query, { allow: (id) => byId.has(id), limit: opts.limit ?? 8, now: opts.now })
    this.last = { ms: performance.now() - started, rows: this.chats.last.rows }
    return found.map((m) => ({
      chatId: m.chatId,
      title: byId.get(m.chatId)?.title || '',
      itemId: m.itemId,
      accountId: m.accountId,
      who: m.user ? 'you' : this.host.nameOf(m.accountId),
      ts: m.ts,
      text: snippet(m.text, q),
      score: m.score,
    }))
  }

  /**
   * For the search box: messages that contain every word typed (the last may be the start of a
   * longer word), at most three a chat, the person's own first, then the newest.
   */
  async find(query: string, opts: { exclude?: string } = {}): Promise<{ chatId: string; accountId: string; ts: number; user: boolean; text: string }[]> {
    const known = new Set(this.host.chats().map((c) => c.id))
    return this.chats.find(query, { allow: (id) => id !== opts.exclude && known.has(id), perChat: 3, limit: 40 })
  }

  /** A chat was deleted: its words leave the index. */
  forget(chatId: string): void {
    this.chats.forget(chatId)
  }

  /** Words were scrubbed from the transcripts: the index is emptied, file and all, and filled again. */
  reset(): void {
    this.chats.reset()
  }

  close(): Promise<void> {
    return this.chats.close()
  }
}

/** Up to about 300 characters of a message around its first matching word. */
export function snippet(text: string, q: string[]): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= 300) return flat
  const lower = flat.toLowerCase()
  let at = -1
  for (const t of q) {
    const i = lower.indexOf(t)
    if (i >= 0 && (at < 0 || i < at)) at = i
  }
  const from = Math.max(0, at - 100)
  return `${from > 0 ? '…' : ''}${flat.slice(from, from + 300)}${from + 300 < flat.length ? '…' : ''}`
}

/** One line per hit, for an agent: who said it, when, in which chat, and the words. */
export function historyLines(hits: HistoryHit[], ago: (ts: number) => string, here?: string): string {
  return hits.map((h) => `${h.who === 'you' ? 'You' : h.who}, ${ago(h.ts)}, ${h.chatId === here ? 'earlier in this chat' : `in "${h.title}"`} (row ${h.itemId}):\n${h.text}`).join('\n\n')
}
