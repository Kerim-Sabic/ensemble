// The spend report's main-process side: the ledger's turns, the earlier history read from the
// programs' own session files, and the team's accounts, handed to the pure sums in src/shared/spend.ts.
//
// History is read in the background and never on the window's time: a first read goes through every
// session file once (a stream, a slice at a time, so the app stays responsive), later reads take only
// what was added to the files. What was found is kept in the data folder (usage-history.json, with
// the ids of the replies already counted in usage-history.ids) and is only ever sums: no message.
import fs from 'node:fs'
import path from 'node:path'
import { spendCsv, spendReport, type SpendAccountInfo, type SpendHistory, type SpendInput, type SpendOptions, type SpendReport } from '@shared/spend'
import type { LedgerRow } from '@shared/usage-report'
import { emptyHistory, findConfigFolders, folderId, loadSeen, saveSeen, scanHistory, type HistoryCache, type HistorySource } from './spend-history'

export interface SpendHost {
  dataDir: string
  /** Every turn the ledger has. */
  ledger(): LedgerRow[]
  /** The team's accounts now, agents started inside chats included (with the account they run on), each with its plan and config folder. */
  accounts(): (SpendAccountInfo & { configDir?: string | null })[]
  planPrices(): Record<string, number | null> | undefined
  /** The person's home folder, where the two programs keep their default config folders. Null: read nothing (the demo team). */
  home: string | null
  /** Invented history for the demo team, so every part of the page has something to show. */
  demoHistory?(): LedgerRow[]
}

/** History is looked at again at most this often when the page asks (reading what was added is cheap, listing the files is not free). */
const AGAIN_MS = 6 * 3_600_000

export class Spend {
  private cache: HistoryCache | null = null
  private seen: Set<number> | null = null
  private reading: { abort: AbortController; progress: { done: number; total: number; label: string } } | null = null
  private error: string | undefined
  private file: string
  private idsFile: string

  constructor(private host: SpendHost) {
    this.file = path.join(host.dataDir, 'usage-history.json')
    this.idsFile = path.join(host.dataDir, 'usage-history.ids')
  }

  private load(): HistoryCache {
    if (this.cache) return this.cache
    try {
      const c = JSON.parse(fs.readFileSync(this.file, 'utf8')) as HistoryCache
      this.cache = c && c.version === 1 && Array.isArray(c.rows) ? c : emptyHistory()
    } catch {
      this.cache = emptyHistory()
    }
    return this.cache
  }

  /** The config folders to read: each account's own, the programs' default ones, and any other of theirs in the home folder. */
  private sources(): HistorySource[] {
    const home = this.host.home
    if (!home) return []
    const out = new Map<string, HistorySource>()
    const put = (provider: 'claude' | 'chatgpt', dir: string): void => {
      const sub = path.join(dir, provider === 'claude' ? 'projects' : 'sessions')
      if (fs.existsSync(sub)) out.set(folderId(dir), { provider, dir })
    }
    for (const a of this.host.accounts()) {
      if (a.base || (a.provider !== 'claude' && a.provider !== 'chatgpt')) continue
      put(a.provider, a.configDir || path.join(home, a.provider === 'claude' ? '.claude' : '.codex'))
    }
    for (const f of findConfigFolders(home)) if (!out.has(folderId(f.dir))) out.set(folderId(f.dir), f)
    return [...out.values()]
  }

  private accountsWithFolders(): SpendAccountInfo[] {
    const home = this.host.home
    return this.host.accounts().map(({ configDir, ...a }) => ({
      ...a,
      ...(home && !a.base && (a.provider === 'claude' || a.provider === 'chatgpt') ? { folder: folderId(configDir || path.join(home, a.provider === 'claude' ? '.claude' : '.codex')) } : {}),
    }))
  }

  private historyState(): SpendHistory {
    if (this.host.demoHistory) return { state: 'done', at: Date.now() - 3_600_000, sources: [] }
    const c = this.load()
    const names = new Map(this.accountsWithFolders().filter((a) => a.folder).map((a) => [a.folder as string, a]))
    const sources = c.sources.map((s) => {
      const a = names.get(folderId(s.dir))
      return { label: a?.name || path.basename(s.dir), provider: s.provider, ...(a ? { accountId: a.id } : {}), files: s.files, bytes: s.bytes, requests: s.requests, from: s.from, to: s.to }
    })
    if (this.reading) return { state: 'reading', at: c.at || undefined, progress: { ...this.reading.progress }, sources }
    if (this.error) return { state: 'failed', at: c.at || undefined, sources, error: this.error }
    return c.at ? { state: 'done', at: c.at, sources } : { state: 'never', sources }
  }

  private input(): SpendInput {
    const accounts = this.accountsWithFolders()
    // History rows are named when the report is made, so a folder that an account now uses shows under that account.
    const label = new Map(accounts.filter((a) => a.folder).map((a) => [a.folder as string, a.name]))
    const history = this.host.demoHistory ? this.host.demoHistory() : this.load().rows.map((r) => ({ ...r, account: label.get(r.accountId) || path.basename(r.accountId.replace(/^folder:/, '')) }))
    return { ledger: this.host.ledger(), history, accounts, planPrices: this.host.planPrices(), historyState: this.historyState() }
  }

  /** The report. The first time anyone asks, and every few hours after, the history is brought up to date in the background. */
  report(opts: SpendOptions = {}): SpendReport {
    if (this.host.home && !this.reading && !this.error && Date.now() - (this.load().at || 0) > AGAIN_MS) void this.read()
    return spendReport(this.input(), opts)
  }

  csv(opts: SpendOptions = {}): string {
    return spendCsv(this.input(), opts)
  }

  /** Reads the session files (all of them the first time, then only what was added). One read at a time. */
  async read(): Promise<SpendHistory> {
    if (this.reading || !this.host.home) return this.historyState()
    const abort = new AbortController()
    this.reading = { abort, progress: { done: 0, total: 0, label: '' } }
    this.error = undefined
    try {
      const earlier = this.load()
      this.seen ??= loadSeen(this.idsFile)
      const names = new Map(this.accountsWithFolders().filter((a) => a.folder).map((a) => [a.folder as string, a.name]))
      const done = await scanHistory(this.sources(), {
        earlier,
        seen: this.seen || undefined,
        signal: abort.signal,
        onProgress: (p) => {
          if (this.reading) this.reading.progress = { done: p.done, total: p.total, label: names.get(folderId(p.dir)) || path.basename(p.dir) }
        },
      })
      if (done) {
        this.cache = done.cache
        this.seen = done.seen
        fs.mkdirSync(this.host.dataDir, { recursive: true })
        fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(done.cache))
        fs.renameSync(`${this.file}.tmp`, this.file)
        saveSeen(this.idsFile, done.seen)
      }
    } catch (e) {
      this.error = `The earlier history could not be read: ${(e as Error).message}`
    } finally {
      this.reading = null
    }
    return this.historyState()
  }

  cancel(): SpendHistory {
    this.reading?.abort.abort()
    return this.historyState()
  }

  history(action: 'read' | 'cancel'): SpendHistory {
    if (action === 'cancel') return this.cancel()
    void this.read()
    return this.historyState()
  }
}

/** What the window sent as options, made safe: a number of days, or everything. */
export function spendOptions(opts: unknown): SpendOptions {
  const d = (opts as { days?: unknown } | null | undefined)?.days
  const n = Number(d)
  return { days: typeof d === 'number' && Number.isFinite(n) && n >= 1 ? Math.min(400, Math.round(n)) : 'all' }
}

/**
 * Invented earlier history for the demo team: eight weeks of working days for each account, the
 * same every time it is asked for, ending the day before yesterday so it never meets the demo's own
 * turns. One model in it has no list price, so that part of the page has something to show too.
 */
export function demoSpendHistory(accounts: { id: string; provider: string }[], now = Date.now()): LedgerRow[] {
  const rows: LedgerRow[] = []
  const today = new Date(now)
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()
  let seed = 20261210
  const rnd = (): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  const models: Record<string, string[]> = { claude: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'], chatgpt: ['gpt-6.2-sol', 'gpt-6.1-terra'] }
  accounts.forEach((a, index) => {
    const list = models[a.provider]
    if (!list) return
    for (let back = 58; back >= 2; back--) {
      const day = midnight - back * 86_400_000
      const weekday = new Date(day).getDay()
      if (weekday === 0 || weekday === 6 || rnd() < 0.18) continue
      const busy = 0.4 + rnd() * 1.2 + (58 - back) / 90
      for (const hour of [9, 11, 14, 16].slice(0, 2 + Math.floor(rnd() * 3))) {
        const model = list[Math.floor(rnd() * rnd() * list.length)]
        const requests = Math.round(20 + rnd() * 60 * busy)
        const read = Math.round(requests * (90_000 + rnd() * 160_000))
        const write = Math.round(read * (0.012 + rnd() * 0.02))
        const output = Math.round(requests * (350 + rnd() * 900))
        rows.push({
          ts: day + hour * 3_600_000,
          chatId: '',
          chat: '',
          accountId: a.id,
          account: '',
          model,
          usage: { input: Math.round(requests * 40), cacheWrite: write, cacheRead: read, output, ...(a.provider === 'claude' ? { cacheWrite1h: Math.round(write * 0.8) } : {}), reasoning: Math.round(output * 0.35) },
          src: 'history',
          provider: a.provider,
          requests,
        })
      }
    }
    // A few hours on an older model the price pages no longer list.
    if (a.provider === 'claude' && index === 0)
      for (const back of [51, 44, 37]) rows.push({ ts: midnight - back * 86_400_000 + 10 * 3_600_000, chatId: '', chat: '', accountId: a.id, account: '', model: 'claude-3-5-haiku-20241022', usage: { input: 2400, cacheWrite: 61_000, cacheRead: 1_900_000, output: 21_000 }, src: 'history', provider: 'claude', requests: 34 })
  })
  return rows.sort((x, y) => x.ts - y.ts)
}
