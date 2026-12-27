// What was saved, in one calm line: at the end of a long job, and on the usage page. Only what was measured; where
// nothing was, nothing stands there.
import { useEffect, useState } from 'react'
import { buttonsLine, jobUse, savedLine, savedPart } from '@shared/saver'
import type { LedgerRow } from '@shared/usage-report'
import { api } from '@/lib/util'
import { startButtons, useButtons } from '../buttons/state'

/** Shorter work has nothing worth a word. */
export const LONG_JOB = 5 * 60_000
/** A reply is written down when it ends, and the note under it is drawn at that moment. */
const SLACK = 5_000

export function SavedOnJob({ chatId, since, until }: { chatId: string; since: number; until: number }) {
  const [pct, setPct] = useState(0)
  useEffect(() => {
    let on = true
    const days = Math.max(2, Math.ceil((Date.now() - since) / 86_400_000) + 1)
    void api.usageLedger(days).then((rows) => { if (on) setPct(savedPart(jobUse(rows.filter((r) => r.chatId === chatId && r.ts >= since && r.ts <= until + SLACK)))) }, () => undefined)
    return () => { on = false }
  }, [chatId, since, until])
  if (!pct) return null
  return <p className="fin-saved" title="An estimate from the tokens that were left out, at list prices. The full output is kept and can be opened at any time.">About {pct}% less allowance used: long output stayed outside the conversation.</p>
}

export function SavedInUse({ rows, days }: { rows: LedgerRow[] | null; days: number }) {
  startButtons()
  const buttons = useButtons((s) => s.buttons)
  const since = Date.now() - days * 86_400_000
  const lines = rows ? [savedLine(jobUse(rows.filter((r) => r.ts >= since && r.src !== 'history'))), buttonsLine(buttons, since)].filter(Boolean) : []
  if (!lines.length) return null
  return <div className="mt-3 space-y-1 text-[12.5px] leading-[1.5] text-ink-3" data-part="saved">{lines.map((l) => <p key={l} className="m-0">{l}</p>)}</div>
}
