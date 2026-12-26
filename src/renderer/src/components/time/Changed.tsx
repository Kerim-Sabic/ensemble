import { useEffect, useState } from 'react'
import type { UndoDiff } from '@shared/undo'
import { api, errorText } from '@/lib/util'
import { DiffTable } from '../Inspector'
import { linesOf } from './blocks'

/** One file, then against now. */
export function Changed({ chatId, moment, path }: { chatId: string; moment: string; path: string }) {
  const [diff, setDiff] = useState<UndoDiff | null>(null)
  useEffect(() => {
    let live = true
    void api.timeText(chatId, moment, path).then((d) => live && setDiff(d), (e) => live && setDiff({ ok: false, error: errorText(e), before: '', after: '' }))
    return () => { live = false }
  }, [chatId, moment, path])
  if (!diff) return <p className="tm-quiet">Reading</p>
  if (!diff.ok) return <p className="tm-quiet">{diff.error}</p>
  if (diff.binary) return <p className="tm-quiet">Not a text file, or too long to show.</p>
  if (diff.before === diff.after) return <p className="tm-quiet">No change in its text.</p>
  return (
    <div className="tm-diff" tabIndex={0} role="region" aria-label={`From then to now in ${path}`}>
      <DiffTable lines={linesOf(diff)} />
    </div>
  )
}
