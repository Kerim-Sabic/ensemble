import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/util'
import { scanId } from './analysis'
import { overlaps, sameCut, seconds, tracks, type Cut, type Playback, type Range } from './inspection'
import { playSelection } from './play-selection'

/** One open cut per Studio. A late probe or recheck must never apply to another file or window. */
export function useInspection(path: string, video: HTMLVideoElement | null, duration: number, resetPlayer: () => void) {
  const [active, show] = useState(false)
  const [cut, setCut] = useState<(Cut & { id: string })>()
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const [range, select] = useState<Range>()
  const [playback, setPlayback] = useState<Playback>()
  const [reviewer, setReviewer] = useState('')
  const [running, setRunning] = useState(false)
  const [message, say] = useState('')
  const job = useRef<string | undefined>(undefined)
  const stop = useRef<(() => void) | undefined>(undefined)
  const span: Range = range || [0, seconds(duration)]

  function cancelJob() {
    const id = job.current
    job.current = undefined
    if (id) void api.cancelCutInspection(id).catch(() => {})
  }
  function halt() {
    stop.current?.()
    stop.current = undefined
    setRunning(false)
  }
  useEffect(() => () => {
    cancelJob()
    stop.current?.()
  }, [])

  function choose(next?: Range) {
    halt()
    select(next)
    setPlayback(undefined)
    say('')
  }

  function identify(name: string) {
    choose(range)
    setReviewer(name)
  }

  function play() {
    if (!video || !cut || error || busy) return
    if (running) {
      halt()
      say('Stopped before the end of the selection.')
      return
    }
    setRunning(true)
    setPlayback(undefined)
    say('Playing selection…')
    stop.current = playSelection(video, cut.sha256, span, reviewer, r => {
      stop.current = undefined
      setRunning(false)
      const { paired } = tracks(cut.timing, duration)
      if (r.playback && (!cut.timing || !paired || !overlaps(paired, span))) {
        say('Selection ended. No confirmed picture and sound overlap in this range.')
        return
      }
      say(r.message)
      setPlayback(r.playback)
    })
  }

  function close() {
    cancelJob()
    setReviewer('')
    choose()
    if (cut) resetPlayer()
    setCut(undefined)
    setBusy(false)
    warn('')
    show(false)
  }

  async function verify(after?: () => void) {
    if (!cut || job.current || error) return
    const id = scanId()
    job.current = id
    setBusy(true)
    try {
      const result = await api.inspectCut(path, id, true)
      if (job.current !== id) return
      if (sameCut(cut, result)) after?.()
      else warn(result.ok ? 'This file changed. Reload it before reviewing the new version.' : result.error)
    } catch {
      if (job.current === id) warn('Could not verify this file. Reload it before saving.')
    } finally {
      if (job.current === id) {
        job.current = undefined
        setBusy(false)
      }
    }
  }

  useEffect(() => {
    if (!cut) return
    const focus = () => { void verify() }
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [cut, error])

  useEffect(() => {
    if (error) {
      halt()
      video?.pause()
    }
  }, [error, video])

  async function open() {
    cancelJob()
    choose()
    video?.pause()
    show(true)
    warn('')
    const id = scanId()
    job.current = id
    setBusy(true)
    try {
      const result = await api.inspectCut(path, id)
      if (job.current !== id) return
      if (result.ok) {
        resetPlayer()
        setCut({ ...result, id })
      } else warn(result.error)
    } catch {
      if (job.current === id) warn('Could not inspect this file. Try reopening the cut.')
    } finally {
      if (job.current === id) {
        job.current = undefined
        setBusy(false)
      }
    }
  }

  const src = api.fileUrl(path) + (cut ? '?studio=' + cut.revision + '&load=' + cut.id : '')
  return { active, cut, src, busy, error, open, close, verify, reviewer, identify, span, choose, play, playback, running, message }
}

export type Inspector = ReturnType<typeof useInspection>
