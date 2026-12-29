import { useEffect, useRef, useState } from 'react'
import { reviewCuts } from '@shared/cut-review'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { composerBus } from '../chat/Composer'
import { Button } from '../ui'
import { scanId } from './analysis'
import { ExampleChooser } from './ExampleChooser'
import { fileName, noteDrafted, type CreativeExample } from './examples'
import { revisionDraft } from './revision-draft'
import { useExamples } from './useExamples'

/**
 * Mounted only after the viewer locks the blind verdict. The project's examples that fit are offered
 * here too; one goes into the draft only when the viewer ticks it, as the words they see.
 */
export function RevisionCheck({ chatId, chosen, other, reason, criteria, comparisonId, onReplace }: {
  chatId: string
  chosen: string
  other: string
  reason: string
  /** The criteria the preferred cut won, to find examples won on the same. */
  criteria?: readonly string[]
  /** The comparison this verdict came from: examples kept from it are not offered back. */
  comparisonId?: string
  /** The viewer wants the choice made now to replace an example. */
  onReplace?(example: CreativeExample): void
}) {
  const setModal = useStore(s => s.setModal)
  const examples = useExamples(chatId)
  const job = useRef<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [report, setReport] = useState<ReturnType<typeof reviewCuts>>()
  const [extra, setExtra] = useState<{ text: string; ids: string[] }>({ text: '', ids: [] })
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
    const text = revisionDraft(chosen, other, reason, report.draft, extra.text)
    const event = new CustomEvent('studio-review', { cancelable: true, detail: { chatId, text } })
    if (!composerBus.dispatchEvent(event)) {
      // Counted as put into a draft, not as sent: the person may still change or drop it there.
      if (extra.text.trim() && extra.ids.length) examples.run((s) => noteDrafted(s, extra.ids, Date.now()), true)
      setModal(null)
    }
    else setError('Return to the original chat to draft revisions.')
  }
  const adds = extra.text.trim() ? extra.ids.length : 0
  return <section aria-label="Revision check" className="mx-5 mb-4 border-t border-line pt-3 text-xs text-ink-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="status">{busy ? 'Checking both files locally…' : report ? 'Review before editing' : 'Compare timing, picture and sound locally.'}</span>
      {busy ? <Button onClick={() => { stop(); setBusy(false) }}>Cancel</Button>
        : report ? <Button onClick={draft} title={adds ? `Add notes, both file paths and the ${adds === 1 ? 'example' : `${adds} examples`} you ticked to your draft without sending` : 'Add notes and both file paths to your draft without sending'}>Draft revisions</Button>
        : <Button onClick={check}>Check both cuts</Button>}
    </div>
    {error && <p role="alert" className="mt-2 text-warn">{error}</p>}
    {report && <ul className="mt-2 max-h-36 list-disc space-y-1 overflow-y-auto pl-4 leading-relaxed" tabIndex={0} aria-label="Measurements">
      {report.observations.map(note => <li key={note}>{note}</li>)}
    </ul>}
    <ExampleChooser
      chatId={chatId}
      names={[fileName(chosen), fileName(other)]}
      text={reason}
      criteria={criteria}
      comparisonId={comparisonId}
      onBlock={(text, ids) => setExtra({ text, ids })}
      onReplace={onReplace}
    />
  </section>
}
