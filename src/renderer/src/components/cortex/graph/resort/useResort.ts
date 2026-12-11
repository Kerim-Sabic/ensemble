// Runs a Rewire and keeps its progress: reading, placing, linking, naming (the 'cortex:resort' event).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CortexResortOptions, CortexResortProgress, CortexResortReport } from '@shared/cortex-types'
import { G } from '../graphApi'
import { plainError, wasStopped } from '../plainError'

export const RESORT_PHASE: Record<CortexResortProgress['phase'], string> = {
  reading: 'Reading your notes',
  placing: 'Placing them in regions',
  linking: 'Finding better links',
  naming: 'Naming the topics',
  done: 'Done',
  error: 'Something went wrong',
}

/** One word for the button, which is small. */
export const RESORT_SHORT: Record<CortexResortProgress['phase'], string> = { reading: 'Reading', placing: 'Placing', linking: 'Linking', naming: 'Naming', done: 'Done', error: 'Stopped' }

/** 0..1, or null when the engine has not said how many there are. */
export const fractionOf = (p: { done: number; total: number } | null): number | null => (p && p.total > 0 ? Math.max(0, Math.min(1, p.done / p.total)) : null)

export function useResort(onDone: (report: CortexResortReport, kept: boolean) => void) {
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState<CortexResortProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const run = useRef(0)
  const done = useRef(onDone)
  done.current = onDone

  useEffect(() => {
    const sub = G('onCortexResort')
    return typeof sub === 'function' ? sub((p) => setProgress(p)) : undefined
  }, [])

  const start = useCallback(async (options?: CortexResortOptions) => {
    const id = ++run.current
    setRunning(true)
    setError(null)
    setProgress({ phase: 'reading', done: 0, total: 0 })
    try {
      const report = await G('cortexResort')({ keep: true, ...options })
      if (id === run.current) done.current(report, options?.keep !== false)
    } catch (e) {
      // A stop is not an error. Any other failure says the engine's own sentence.
      if (id === run.current && !wasStopped(e)) setError(plainError(e, 'Rewire did not finish.'))
    } finally {
      if (id === run.current) {
        setRunning(false)
        setProgress(null)
      }
    }
  }, [])

  /** Stops the run: the engine is told to, and a result that still arrives is ignored. */
  const cancel = useCallback(() => {
    run.current++
    setRunning(false)
    setProgress(null)
    const stop = G('cortexResortCancel')
    if (typeof stop === 'function') void Promise.resolve(stop()).catch(() => undefined)
  }, [])

  return { running, progress, error, start, cancel, clearError: () => setError(null) }
}
