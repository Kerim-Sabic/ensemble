import fs from 'node:fs'
import path from 'node:path'
import type { SummaryRow } from '@shared/saver'
import { ownShare, type LedgerRow } from '@shared/usage-report'

// One line per finished turn that reported usage: when, in which chat and task, who, which model, and what it used.
// Append-only, so a turn that is recorded stays recorded when the chat or the task is deleted, and the usage page
// reads history without opening a transcript. The file is the app's own; a line it cannot read is skipped.

/** Older lines are not read (and are never needed: the page shows 90 days at most). */
const KEEP_MS = 400 * 86_400_000

export class UsageLedger {
  private file: string
  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'usage.jsonl')
  }

  /** A turn, or the note that a conversation was summarised: that one has no usage, so `read` never takes it for a turn. */
  add(row: LedgerRow | SummaryRow): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.appendFileSync(this.file, `${JSON.stringify(row)}\n`, 'utf8')
    } catch {
      /* the page loses a line, the work goes on */
    }
  }

  /** Rows from the last `days` days (at most 400), oldest first. */
  read(days = 90, now = Date.now()): LedgerRow[] {
    let text = ''
    try {
      text = fs.readFileSync(this.file, 'utf8')
    } catch {
      return []
    }
    const since = now - Math.min(Math.max(1, days), 400) * 86_400_000 - 86_400_000
    const out: LedgerRow[] = []
    for (const line of text.split('\n')) {
      if (!line) continue
      try {
        const r = JSON.parse(line) as LedgerRow
        if (typeof r.ts === 'number' && r.ts >= now - KEEP_MS && r.usage && typeof r.usage === 'object') out.push(r)
      } catch {
        /* half a line from a crash */
      }
    }
    // Old lines of ChatGPT turns hold a running total; each is given its own share back before anything is cut off (ownShare).
    return ownShare(out).filter((r) => r.ts >= since)
  }
}
