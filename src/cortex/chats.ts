// What was said in every chat, indexed once and kept up to date, so a search reads an index
// instead of every transcript. One SQLite file with FTS5; each transcript (one agent in one chat)
// is a source with a stamp, and only sources whose stamp changed are read again. A transcript that
// only grew has its new rows added, nothing else touched.

import fs from 'node:fs'
import path from 'node:path'
import { SqliteDb } from './sqlite'
import { fold, plain, queryTerms, words } from './text'

export interface ChatRow {
  itemId: string
  user: boolean
  ts: number
  text: string
}

export interface ChatMatch {
  chatId: string
  accountId: string
  itemId: string
  user: boolean
  ts: number
  text: string
  score: number
}

const SCHEMA = 2
const DAY = 86_400_000

export class ChatIndex {
  private db: SqliteDb
  private st: ReturnType<ChatIndex['prepare']>
  private closed = false

  constructor(dir: string) {
    fs.mkdirSync(dir, { recursive: true })
    this.db = new SqliteDb(path.join(dir, 'chats.sqlite'))
    this.db.pragma('busy_timeout = 5000')
    this.db.pragma('secure_delete = ON')
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('synchronous = NORMAL')
    this.db.exec('create table if not exists meta(key text primary key, value text not null)')
    const version = Number(this.db.prepare<[], string>("select value from meta where key = 'schema'").pluck().get() || 0)
    if (version !== SCHEMA) {
      this.db.exec(`
        drop table if exists src; drop table if exists msgs; drop table if exists msgs_fts;
        insert into meta(key, value) values ('schema', '${SCHEMA}') on conflict(key) do update set value = excluded.value;
      `)
    }
    this.db.exec(`
      create table if not exists src(
        chat_id text not null, account_id text not null, stamp text not null,
        rows integer not null, last_item text, last_len integer not null default 0,
        primary key(chat_id, account_id)
      ) without rowid;
      create table if not exists msgs(
        id integer primary key, chat_id text not null, account_id text not null,
        item_id text not null, user integer not null, ts integer not null, text text not null
      );
      create index if not exists msgs_src on msgs(chat_id, account_id, id);
      create virtual table if not exists msgs_fts using fts5(text, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
    `)
    this.st = this.prepare()
  }

  private prepare() {
    const db = this.db
    return {
      src: db.prepare<[string, string], { stamp: string; rows: number; last_item: string | null; last_len: number }>(
        'select stamp, rows, last_item, last_len from src where chat_id = ? and account_id = ?',
      ),
      srcAll: db.prepare<[], { chat_id: string; account_id: string; stamp: string }>('select chat_id, account_id, stamp from src'),
      setSrc: db.prepare(
        `insert into src(chat_id, account_id, stamp, rows, last_item, last_len) values (?, ?, ?, ?, ?, ?)
         on conflict(chat_id, account_id) do update set stamp = excluded.stamp, rows = excluded.rows, last_item = excluded.last_item, last_len = excluded.last_len`,
      ),
      delSrc: db.prepare('delete from src where chat_id = ? and account_id = ?'),
      ids: db.prepare<[string, string], number>('select id from msgs where chat_id = ? and account_id = ?').pluck(),
      lastId: db.prepare<[string, string], number>('select id from msgs where chat_id = ? and account_id = ? order by id desc limit 1').pluck(),
      delMsg: db.prepare('delete from msgs where id = ?'),
      delFts: db.prepare('delete from msgs_fts where rowid = ?'),
      ins: db.prepare('insert into msgs(chat_id, account_id, item_id, user, ts, text) values (?, ?, ?, ?, ?, ?)'),
      insFts: db.prepare('insert into msgs_fts(rowid, text) values (?, ?)'),
      byId: db.prepare<[number], { chat_id: string; account_id: string; item_id: string; user: number; ts: number; text: string }>(
        'select chat_id, account_id, item_id, user, ts, text from msgs where id = ?',
      ),
      match: db.prepare<[string, number], { id: number; s: number }>('select rowid as id, bm25(msgs_fts) as s from msgs_fts where msgs_fts match ? order by s limit ?'),
      count: db.prepare<[], number>('select count(*) from msgs').pluck(),
    }
  }

  /** How many messages are indexed. */
  get size(): number {
    return this.st.count.get() || 0
  }

  stampOf(chatId: string, accountId: string): string | undefined {
    return this.st.src.get(chatId, accountId)?.stamp
  }

  /** Every transcript the index knows, with the stamp it was read at. */
  sources(): { chatId: string; accountId: string; stamp: string }[] {
    return this.st.srcAll.all().map((r) => ({ chatId: r.chat_id, accountId: r.account_id, stamp: r.stamp }))
  }

  private insert(chatId: string, accountId: string, r: ChatRow): void {
    const id = Number(this.st.ins.run(chatId, accountId, r.itemId, r.user ? 1 : 0, r.ts, r.text).lastInsertRowid)
    this.st.insFts.run(id, fold(r.text))
  }

  private clear(chatId: string, accountId: string): void {
    for (const id of this.st.ids.all(chatId, accountId)) {
      this.st.delFts.run(id)
      this.st.delMsg.run(id)
    }
  }

  /**
   * Brings one transcript up to date from all its rows. When the rows are the ones already indexed
   * plus more at the end, only the new ones are written (and the last old one again, since a reply
   * still being written grows in place); otherwise the transcript is indexed afresh.
   */
  put(chatId: string, accountId: string, stamp: string, rows: ChatRow[]): 'same' | 'extended' | 'replaced' {
    const had = this.st.src.get(chatId, accountId)
    if (had && had.stamp === stamp) return 'same'
    const last = rows[rows.length - 1]
    let how: 'extended' | 'replaced' = 'replaced'
    this.db.transaction(() => {
      const grew = had && had.rows > 0 && rows.length >= had.rows && rows[had.rows - 1]?.itemId === had.last_item
      if (grew) {
        how = 'extended'
        const tailFrom = rows[had.rows - 1].text.length === had.last_len ? had.rows : had.rows - 1
        if (tailFrom === had.rows - 1) {
          const id = this.st.lastId.get(chatId, accountId)
          if (id !== undefined) {
            this.st.delFts.run(id)
            this.st.delMsg.run(id)
          }
        }
        for (let i = tailFrom; i < rows.length; i++) this.insert(chatId, accountId, rows[i])
      } else {
        this.clear(chatId, accountId)
        for (const r of rows) this.insert(chatId, accountId, r)
      }
      this.st.setSrc.run(chatId, accountId, stamp, rows.length, last?.itemId ?? null, last?.text.length ?? 0)
    })()
    return how
  }

  /** Forgets one transcript, or every transcript of a chat. */
  drop(chatId: string, accountId?: string): void {
    this.db.transaction(() => {
      const list = accountId ? [accountId] : this.st.srcAll.all().filter((s) => s.chat_id === chatId).map((s) => s.account_id)
      for (const a of list) {
        this.clear(chatId, a)
        this.st.delSrc.run(chatId, a)
      }
    })()
  }

  /**
   * Reads the transcript files under <dataDir>/chats that changed since they were indexed, and
   * forgets the ones that are gone. `skip` leaves a transcript to its owner (an open session whose
   * rows are newer than its file). Gives way between files when `pause` is given.
   */
  async syncFiles(
    chatsDir: string,
    opts: { skip?: (chatId: string, accountId: string) => boolean; pause?: () => Promise<void>; only?: Set<string> } = {},
  ): Promise<{ read: number; unchanged: number; dropped: number; bytes: number }> {
    const out = { read: 0, unchanged: 0, dropped: 0, bytes: 0 }
    const seen = new Set<string>()
    let chatIds: string[] = []
    try {
      chatIds = fs.readdirSync(chatsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
    } catch {
      return out
    }
    for (const chatId of chatIds) {
      if (this.closed) return out
      if (opts.only && !opts.only.has(chatId)) continue
      let files: string[] = []
      try {
        files = fs.readdirSync(path.join(chatsDir, chatId)).filter((f) => /^[^.]+\.json$/.test(f) && f !== 'tasks.json')
      } catch {
        continue
      }
      for (const f of files) {
        const accountId = f.slice(0, -5)
        seen.add(`${chatId}\n${accountId}`)
        if (opts.skip?.(chatId, accountId)) continue
        const file = path.join(chatsDir, chatId, f)
        let stamp: string
        let size = 0
        try {
          const st = fs.statSync(file)
          size = st.size
          stamp = `${st.size}:${st.mtimeMs}`
        } catch {
          continue
        }
        if (this.stampOf(chatId, accountId) === stamp) {
          out.unchanged++
          continue
        }
        let rows: ChatRow[] = []
        try {
          const all = JSON.parse(await fs.promises.readFile(file, 'utf8')) as { id: string; kind: string; ts: number; text?: string }[]
          if (Array.isArray(all)) rows = rowsOf(all)
        } catch {
          // Half-written or not a transcript: leave what is indexed and look again next time.
          continue
        }
        if (this.closed) return out
        this.put(chatId, accountId, stamp, rows)
        out.read++
        out.bytes += size
        await opts.pause?.()
      }
    }
    if (!opts.only) {
      for (const s of this.sources()) {
        if (seen.has(`${s.chatId}\n${s.accountId}`) || opts.skip?.(s.chatId, s.accountId)) continue
        this.drop(s.chatId, s.accountId)
        out.dropped++
      }
    }
    return out
  }

  /**
   * The messages that best match a query, best first: BM25 over the words (rare words count most),
   * a phrase match counting extra, the person's own messages a little ahead of the team's, and
   * older messages slowly losing weight (half over a year). `allow` narrows to some chats.
   */
  search(query: string, opts: { allow?: (chatId: string) => boolean; limit?: number; now?: number } = {}): ChatMatch[] {
    const terms = queryTerms(query)
    if (!terms.length) return []
    const limit = opts.limit ?? 8
    const now = opts.now ?? Date.now()
    // A plural matches its singular and the other way round: the word's stem as a prefix.
    const stems = terms.map((w) => (w.length > 4 && !/\d/.test(w) ? (w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w) : null))
    const expr = terms.map((w, i) => (stems[i] ? `"${stems[i]}" *` : `"${w}"`)).join(' OR ')
    const phrase = plain(query).replace(/\s+/g, ' ').trim()
    // How many of the query's words a message has: one with all of them comes before a shorter or newer
    // one with some (BM25 alone lets a short message with two of three words win).
    const share = (text: string): number => {
      const have = new Set(words(text))
      const list = [...have]
      let n = 0
      for (let i = 0; i < terms.length; i++) {
        const st = stems[i]
        if (st ? list.some((x) => x.startsWith(st)) : have.has(terms[i])) n++
      }
      return n / terms.length
    }
    const out: ChatMatch[] = []
    for (const depth of [400, 20000]) {
      out.length = 0
      const rows = this.st.match.all(expr, depth)
      for (const r of rows) {
        const m = this.st.byId.get(r.id)
        if (!m || (opts.allow && !opts.allow(m.chat_id))) continue
        let s = -r.s
        if (terms.length > 1) s *= 0.5 + 0.5 * share(m.text)
        if (phrase.length > 3 && terms.length > 1 && plain(m.text).includes(phrase)) s *= 1.6
        if (m.user) s *= 1.15
        s *= 0.5 + 0.5 * Math.pow(0.5, Math.max(0, now - m.ts) / (365 * DAY))
        out.push({ chatId: m.chat_id, accountId: m.account_id, itemId: m.item_id, user: !!m.user, ts: m.ts, text: m.text, score: s })
      }
      // Enough survived the filter, or there was nothing more to fetch.
      if (out.length >= limit || rows.length < depth) break
    }
    out.sort((a, b) => b.score - a.score || b.ts - a.ts)
    return out.slice(0, limit)
  }

  /**
   * Messages that contain every word (a word may be the start of a longer one, as when typing),
   * newest first, the person's own ahead: for the search box, which lists chats.
   */
  find(query: string, opts: { allow?: (chatId: string) => boolean; perChat?: number; limit?: number } = {}): ChatMatch[] {
    const terms = plain(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    if (!terms.length) return []
    const expr = terms.map((w) => `"${w}" *`).join(' AND ')
    const perChat = opts.perChat ?? 3
    const limit = opts.limit ?? 40
    const seen = new Map<string, number>()
    const hits: ChatMatch[] = []
    for (const r of this.st.match.all(expr, 5000)) {
      const m = this.st.byId.get(r.id)
      if (!m || (opts.allow && !opts.allow(m.chat_id))) continue
      hits.push({ chatId: m.chat_id, accountId: m.account_id, itemId: m.item_id, user: !!m.user, ts: m.ts, text: m.text, score: m.user ? 3 : 2 })
    }
    hits.sort((a, b) => b.score - a.score || b.ts - a.ts)
    const out: ChatMatch[] = []
    for (const h of hits) {
      const n = seen.get(h.chatId) || 0
      if (n >= perChat) continue
      seen.set(h.chatId, n + 1)
      out.push(h)
      if (out.length >= limit) break
    }
    return out
  }

  /**
   * Forgets everything, and makes sure the words are gone from the file too (free pages and the
   * write-ahead log included). The index is filled again from the transcripts afterwards.
   */
  reset(): void {
    this.db.exec("delete from msgs; delete from src; insert into msgs_fts(msgs_fts) values('delete-all');")
    this.db.exec('vacuum')
    this.db.exec('pragma wal_checkpoint(truncate)')
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.db.close()
  }
}

/** The rows of a transcript that are somebody's words. */
export function rowsOf(items: { id: string; kind: string; ts: number; text?: string }[]): ChatRow[] {
  const rows: ChatRow[] = []
  for (const it of items) {
    if ((it.kind !== 'user' && it.kind !== 'assistant') || !it.text?.trim()) continue
    rows.push({ itemId: it.id, user: it.kind === 'user', ts: it.ts, text: it.text })
  }
  return rows
}
