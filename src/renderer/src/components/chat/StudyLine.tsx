import { memo, useMemo, useState } from 'react'
import { ArrowUpRight, Brain, Check, X } from 'lucide-react'
import { running, studyLine } from '@shared/live-study'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { useCortex } from '../cortex/cortexStore'
import './study-line.css'

const HIDDEN = 'ensemble.study.hidden'
const hidden = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN) || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** One quiet line above the message box while the team studies, and how it came out until the next message. */
export const StudyLine = memo(function StudyLine({ chatId }: { chatId: string }) {
  // The newest study of this chat, a running one first.
  const all = useStore((s) => s.studies)
  const study = useMemo(() => {
    const mine = all.filter((x) => x.chatId === chatId).sort((a, b) => b.startedAt - a.startedAt)
    return mine.find(running) || mine[0]
  }, [all, chatId])
  const live = !!study && running(study)
  const ended = study?.endedAt
  // The person has moved on to something else.
  const past = useStore((s) => {
    if (live || !ended) return false
    for (const k in s.items) if (k.startsWith(chatId + ':')) for (let i = s.items[k].length - 1; i >= 0 && s.items[k][i].ts > ended; i--) if (s.items[k][i].kind === 'user') return true
    return false
  })
  const [away, setAway] = useState(hidden)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  if (!study || past || (!live && away.includes(study.id))) return null
  const { lead, rest } = studyLine(study)
  const watch = (): void => {
    useCortex.getState().watch(study.id)
    useStore.getState().setView('memory')
  }
  const save = async (library: boolean): Promise<void> => {
    setBusy(true)
    setIssue('')
    const r = await api.liveStudySave(study.id, library).catch(() => ({ ok: false as const, error: 'That did not work. Try again.' }))
    setBusy(false)
    if (r.ok) useCortex.getState().bump()
    else setIssue(r.error || 'That did not work.')
  }
  const dismiss = (): void => {
    const next = [study.id, ...away.filter((x) => x !== study.id)].slice(0, 40)
    localStorage.setItem(HIDDEN, JSON.stringify(next))
    setAway(next)
  }
  return (
    <div className="ws-side mx-auto w-full max-w-[820px] px-7 pb-1.5" data-study-line={study.state}>
      <div className="learning-line">
        {study.state === 'finished' ? <Check size={14} className="shrink-0 text-ok" /> : <Brain size={14} className={cn('shrink-0', live ? 'learning-line-live' : 'text-ink-3')} />}
        <span className="learning-line-text" title={issue || study.why || undefined}>
          <span className="font-medium text-ink">{lead}</span>
          {(issue || rest) && <span className={cn('tabular', issue && 'text-bad')}> · {issue || rest}</span>}
        </span>
        {!live && study.offer && !study.note && <button type="button" className="learning-line-act" data-study-save={study.offer} disabled={busy} onClick={() => void save(study.offer === 'library')}
          title={study.offer === 'library' ? 'Makes a folder of plain notes in your Documents. The team keeps notes there from then on.' : undefined}>
          {study.offer === 'library' ? 'Make a library and save' : 'Save as a note'}
        </button>}
        <button type="button" className="learning-line-act is-link" data-study-watch onClick={watch}>{live ? 'Watch in Cortex' : 'See in Cortex'}<ArrowUpRight size={13} /></button>
        {!live && <button type="button" className="learning-line-hide" aria-label="Hide" onClick={dismiss}><X size={13} /></button>}
      </div>
    </div>
  )
})
