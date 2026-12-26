// When a transcript's whole file is written again. Every change is on disk within seconds, in the file's log
// (row-log.ts); making the file whole again only keeps that log short. So all transcripts share one amount of writing:
// it does not grow with the number of agents at work.
//
// Who goes next: a log that is nearly full, then the whole file that is the oldest. A log that is full does not wait.

/** What all whole files together may write: 100 KB a second, 6 MB a minute. */
export const WHOLE_BYTES_PER_MS = 100
/** A whole file stays at least this long, however much there is to spend. */
export const WHOLE_GAP_MS = 120_000
/** A log never grows past this, or half the whole file. */
const LOG_MAX = 4 * 1024 * 1024
/** Small files need not stand in line behind the last large one for this much of the budget. */
const SLACK_MS = 60_000
/** One very large file, or many at once at the start, never uses up more than this much of what is to come. */
const DEBT_MS = 30 * 60_000

/** One transcript with something in its log. */
export interface Whole {
  /** Bytes in the whole file and in its log, and when the whole file was written. Null size: it has to be whole now. */
  size: number | null
  bytes: number
  wholeAt: number
}

const full = (w: Whole): number => w.bytes / Math.max(LOG_MAX, (w.size || 0) / 2)

export class WholeBudget {
  private waiting = new Map<Whole, () => void>()
  /** Everything written so far is paid for by then. */
  private paid = 0
  private timer: NodeJS.Timeout | null = null

  /** `go` is called when it is this one's turn: it saves, and asks mayWrite() again with everything up to date. */
  wait(w: Whole, go: () => void): void {
    this.waiting.set(w, go)
    this.plan()
  }
  leave(w: Whole): void {
    if (this.waiting.delete(w)) this.plan()
  }
  /** Whether this one is written whole now. A yes is paid for at once, so two never start on the same allowance. */
  mayWrite(w: Whole, now = Date.now()): boolean {
    if (w.size !== null && full(w) <= 1 && !(w.bytes && now >= this.dueAt(w) && this.next(now, w) === w)) return false
    this.waiting.delete(w)
    this.spend((w.size || 0) + w.bytes, now)
    return true
  }
  spend(bytes: number, now = Date.now()): void {
    this.paid = Math.min(Math.max(this.paid, now) + bytes / WHOLE_BYTES_PER_MS, now + DEBT_MS)
    this.plan()
  }

  private dueAt(w: Whole): number {
    return Math.max(w.wholeAt + WHOLE_GAP_MS, this.paid - SLACK_MS)
  }
  private next(now: number, also: Whole): Whole {
    let best = also
    const before = (a: Whole, b: Whole): boolean => {
      const [x, y] = [full(a), full(b)]
      return x > 0.75 || y > 0.75 ? x > y : a.wholeAt < b.wholeAt
    }
    for (const w of this.waiting.keys()) if (w.bytes && now >= w.wholeAt + WHOLE_GAP_MS && before(w, best)) best = w
    return best
  }
  private plan(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    let at = Infinity
    for (const w of this.waiting.keys()) at = Math.min(at, this.dueAt(w))
    if (at === Infinity) return
    this.timer = setTimeout(() => {
      this.timer = null
      const now = Date.now()
      const [any] = [...this.waiting.keys()].filter((w) => now >= this.dueAt(w))
      const w = any && this.next(now, any)
      const go = w && this.waiting.get(w)
      if (w) this.waiting.delete(w)
      go?.()
      this.plan()
    }, Math.max(0, at - Date.now()))
    this.timer.unref()
  }
}
