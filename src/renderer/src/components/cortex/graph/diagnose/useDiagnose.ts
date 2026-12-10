// Runs a diagnosis ("what is going wrong?") and acts on its tumors. Progress comes on the 'cortex:diagnose' event.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CortexDiagnoseProgress, CortexDiagnosis, CortexTumor, CortexTumorAction, CortexTumorResult } from '@shared/cortex-types'
import { G } from '../graphApi'
import { plainError, wasStopped } from '../plainError'
import { withTumor } from './model'

export const DIAGNOSE_STEPS: { phase: 'chats' | 'notes' | 'judging'; label: string }[] = [
  { phase: 'chats', label: 'Reading the chats where this went wrong' },
  { phase: 'notes', label: 'Reading the notes about it' },
  { phase: 'judging', label: 'Weighing the evidence' },
]

export interface Acted {
  result: CortexTumorResult | null
  error?: string
}

export function useDiagnose(onTumors: (list: CortexTumor[]) => void) {
  const [phase, setPhase] = useState<'loading' | 'idle' | 'running' | 'done' | 'error'>('loading')
  const [progress, setProgress] = useState<CortexDiagnoseProgress | null>(null)
  const [diagnosis, setDiagnosis] = useState<CortexDiagnosis | null>(null)
  const [tumors, setTumors] = useState<CortexTumor[]>([])
  const [error, setError] = useState<string | null>(null)
  const run = useRef(0)
  const changed = useRef(onTumors)
  changed.current = onTumors
  const current = useRef<CortexTumor[]>([])
  current.current = tumors

  useEffect(() => {
    const sub = G('onCortexDiagnose')
    return typeof sub === 'function' ? sub((p) => setProgress(p)) : undefined
  }, [])

  // The last look is shown when the panel opens.
  useEffect(() => {
    let live = true
    void Promise.resolve(G('cortexDiagnosisLast')())
      .then((d) => {
        if (!live) return
        if (d) {
          setDiagnosis(d)
          setTumors(d.tumors)
          setPhase('done')
        } else setPhase('idle')
      })
      .catch(() => live && setPhase('idle'))
    return () => {
      live = false
    }
  }, [])

  const look = useCallback(async (symptom: string, days?: number) => {
    const text = symptom.trim()
    if (!text) return
    const id = ++run.current
    setPhase('running')
    setError(null)
    setProgress({ phase: 'chats', done: 0, total: 0 })
    try {
      const d = await G('cortexDiagnose')(text, days ? { days } : undefined)
      if (id !== run.current) return
      setDiagnosis(d)
      setTumors(d.tumors)
      setPhase('done')
      changed.current(d.tumors)
    } catch (e) {
      if (id !== run.current) return
      if (wasStopped(e)) {
        setPhase(current.current.length ? 'done' : 'idle')
        return
      }
      setError(plainError(e, 'The look did not finish.'))
      setPhase('error')
    } finally {
      if (id === run.current) setProgress(null)
    }
  }, [])

  const stop = useCallback(() => {
    run.current++
    // The engine is told to stop; nothing is marked when it does. A look that still answers is ignored.
    const cancel = G('cortexDiagnoseCancel')
    if (typeof cancel === 'function') void Promise.resolve(cancel()).catch(() => undefined)
    setProgress(null)
    setPhase(diagnosis ? 'done' : 'idle')
  }, [diagnosis])

  const again = useCallback(() => {
    setPhase('idle')
    setError(null)
  }, [])

  const act = useCallback(async (t: CortexTumor, action: CortexTumorAction): Promise<Acted> => {
    try {
      const result = await G('cortexTumorAct')(t.id, action)
      // A rewire can be partly done: the tumor changed and a sentence says what was not. That still counts.
      const before = current.current.find((t) => t.id === result.tumor.id)
      if (action.do !== 'propose-rewrite' && (!result.refused || (before && before.state !== result.tumor.state))) {
        const next = withTumor(current.current, result.tumor)
        current.current = next
        setTumors(next)
        changed.current(next)
      }
      return { result }
    } catch (e) {
      return { result: null, error: plainError(e, 'That did not work.') }
    }
  }, [])

  return { phase, progress, diagnosis, tumors, error, look, stop, again, act }
}
