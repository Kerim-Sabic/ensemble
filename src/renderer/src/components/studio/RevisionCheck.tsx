import { useEffect, useRef, useState } from 'react'
import { reviewCuts } from '@shared/cut-review'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { composerBus } from '../chat/Composer'
import { Button } from '../ui'
import { scanId } from './analysis'

/** Mounted only after the viewer locks the blind verdict. */
export function RevisionCheck({ chatId, chosen, other, reason }: { chatId: string; chosen: string; other: string; reason: string }) {
  const setModal = useStore(s => s.setModal)
  const job = useRef<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [report, setReport] = useState<ReturnType<typeof reviewCuts>>()
  function stop() {
    const ids = job.current
    job.current = []
    for (const id of ids) void api.cancelFilmScan(id).catch(() => {})
  }
  useEffect(() => stop, [])

  async function check() {
    if (job.current.length) return
    const ids = [scanId(), scanId()]
    job.current = ids
    setBusy(true)
    setError('')
    try {
      const [a,b] = await Promise.all([api.scanFilm(chosen, ids[0]), api.scanFilm(other, ids[1])])
      if (job.current !== ids) return
      if (!a.ok) setError('Preferred cut: ' + a.error)
      else if (!b.ok) setError('Other cut: ' + b.error)
      else setReport(reviewCuts(a.scan, b.scan))
    } catch {
      if (job.current !== ids) return
      stop()
      setBusy(false)
      setError('Could not compare the files. Check that both are available locally.')
    } finally {
      if (job.current === ids) {
        job.current = []
        setBusy(false)
      }
    }
  }

  function draft() {
    if (!report) return
    const text = ['Preferred file: ' + JSON.stringify(chosen), 'Comparison only: ' + JSON.stringify(other),
      reason.trim() && 'Viewer note: ' + JSON.stringify(reason.trim()), report.draft].filter(Boolean).join('\n')
    const event = new CustomEvent('studio-review', { cancelable: true, detail: { chatId, text } })
    if (!composerBus.dispatchEvent(event)) setModal(null)
    else setError('Return to the original chat to draft revisions.')
  }
  return <section aria-label="Revision check" className="mx-5 mb-4 border-t border-line pt-3 text-xs text-ink-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="status">{busy ? 'Checking both files locally…' : report ? 'Review before editing' : 'Compare timing, picture and sound locally.'}</span>
      {busy ? <Button onClick={() => { stop(); setBusy(false) }}>Cancel</Button>
        : report ? <Button onClick={draft} title="Add notes and both file paths to your draft without sending">Draft revisions</Button>
        : <Button onClick={check}>Check both cuts</Button>}
    </div>
    {error && <p role="alert" className="mt-2 text-warn">{error}</p>}
    {report && <ul className="mt-2 max-h-36 list-disc space-y-1 overflow-y-auto pl-4 leading-relaxed" tabIndex={0} aria-label="Measurements">
      {report.observations.map(note => <li key={note}>{note}</li>)}
    </ul>}
  </section>
}
