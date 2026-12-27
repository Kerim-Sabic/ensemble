// Everything that runs for this chat in one place: a line for each command and helper that takes longer than ten
// seconds, with its time beside what it usually takes, and the two things a person may want to do about it.
import { useState } from 'react'
import type { Running as Row } from '@shared/running'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { useNow } from '../auto/shared'
import { Orb } from '../Orb'
import { Button } from '../ui'
import { timeWords, useRunning } from './state'
import './running.css'

/** From one more than this the rest folds away. */
const SHOWN = 3

export function Running({ chatId }: { chatId: string }) {
  const list = useRunning(chatId)
  const [all, setAll] = useState(false)
  const now = useNow(list.length > 0)
  if (!list.length) return null
  // What holds somebody up comes first; among equals, what has run longest.
  const rows = [...list].sort((a, b) => Number(b.waited) - Number(a.waited) || a.since - b.since)
  const shown = all || rows.length <= SHOWN + 1 ? rows : rows.slice(0, SHOWN)
  const more = rows.length - shown.length
  return (
    <section className="rn" aria-label="Running now">
      <ul>
        {shown.map((r) => <Line key={r.id} row={r} now={now} />)}
      </ul>
      {(more > 0 || (all && rows.length > SHOWN + 1)) && (
        <button type="button" className="rn-more" aria-expanded={all} onClick={() => setAll((x) => !x)}>
          {all ? 'Show fewer' : `${more} more running`}
        </button>
      )}
    </section>
  )
}

function Line({ row, now }: { row: Row; now: number }) {
  const account = useStore((s) => s.members[row.by])
  const toast = useStore((s) => s.toast)
  const [busy, setBusy] = useState(false)
  const name = account?.name || (row.by ? 'A teammate' : 'Ensemble')
  const press = (what: Promise<{ ok: boolean; why?: string }>): void => {
    setBusy(true)
    void what.then((r) => { if (!r.ok) toast(r.why || 'That did not work. Try again.', 'error') }, () => toast('That did not work. Try again.', 'error')).finally(() => setBusy(false))
  }
  const late = row.state === 'running' && !!row.usual && now - row.since > row.usual.hi
  return (
    <li className="rn-row" data-late={late || undefined}>
      {account ? <Orb account={account} size={16} /> : <i className="rn-dot" aria-hidden />}
      <span className="rn-words" title={row.command || row.what}>
        <b>{name}</b> <span>{row.what}</span>
      </span>
      <span className="rn-time">{timeWords(row, now)}</span>
      {(row.canPass || row.canStop) && (
        <span className="rn-acts">
          {row.canPass && (
            <Button size="sm" variant="ghost" disabled={busy} title={`${name} goes on at once. This runs on, and its result comes when it ends.`} onClick={() => press(api.runningPass(row.chatId, row.id))}>
              Go on without waiting
            </Button>
          )}
          {row.canStop && (
            <Button size="sm" variant="ghost" disabled={busy} aria-label={`Stop: ${row.what}`} onClick={() => press(api.runningStop(row.chatId, row.id))}>Stop</Button>
          )}
        </span>
      )}
    </li>
  )
}
