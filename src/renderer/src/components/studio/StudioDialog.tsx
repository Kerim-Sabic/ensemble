import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Clapperboard, Columns2, CornerDownLeft, Film, FolderOpen, Maximize, Pause, Pencil, Play, Repeat, Sparkles, StepBack, StepForward, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import { VIDEO_EXT } from '@shared/tools'
import { useStore } from '@/store'
import { api, baseName, cn } from '@/lib/util'
import { Button, IconButton, Modal } from '../ui'
import { claim, releaseMedia } from '../Media'
import { composerBus } from '../chat/Composer'
import { markerWindow, readReview, reviewKey, reviewPaths, revisionBrief, timecode, writeReview, type Cue, type Review } from './review'
import { AnalysisPanel } from './AnalysisPanel'
import { CompareRoom } from './CompareRoom'
import { readInspections, validRange, type Inspection } from './inspection'
import { useInspection } from './useInspection'
import { InspectionControls } from './InspectionControls'
import { InspectionReport } from './InspectionReport'

type Director = (chatId: string, path?: string) => void

/**
 * Studio: review a local cut with timed notes, analyze it on this computer, compare two cuts blind, and
 * hand a clip or a fresh plan to the Director (`director`, wired by the app) as a reference.
 */
export function StudioDialog({ director }: { director?: Director } = {}) {
  const modal = useStore(s => s.modal)
  if (modal?.kind !== 'studio') return null
  return <Studio key={modal.chatId} chatId={modal.chatId} initial={modal.path} director={director} />
}

function Studio({ chatId, initial, director }: { chatId: string; initial?: string; director?: Director }) {
  const setModal = useStore(s => s.setModal)
  const [path, choose] = useState(initial)
  const [comparing, setComparing] = useState(false)
  const [savedClips] = useState(() => {
    try {
      return reviewPaths(chatId, Object.keys(localStorage)).filter(p => VIDEO_EXT.test(p)).map(path => {
        const raw = localStorage.getItem(reviewKey(chatId, path))
        const review = readReview(raw)
        return { path, count: review.cues.length, draft: !!review.draft, inspected: readInspections(raw).length > 0 }
      }).filter(c => c.count || c.draft || c.inspected)
    } catch { return [] }
  })
  const [error, warn] = useState('')
  const close = () => setModal(null)
  async function pick() {
    try {
      const files = await api.pickFiles()
      if (!files.length) return
      if (files.length !== 1 || !VIDEO_EXT.test(files[0].path)) {
        warn('Choose one video at a time. Try an MP4 or WebM file.')
        return
      }
      warn('')
      choose(files[0].path)
    } catch { warn('Could not open the file picker. Try again.') }
  }

  return (
    <Modal open bare title={comparing ? 'Studio · Compare cuts' : 'Studio · Review video'} width={path || comparing ? 1150 : 510} onClose={close}>
      <div className="flex min-h-0 flex-col" data-studio>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          {comparing ? (
            <Button size="sm" variant="ghost" onClick={() => setComparing(false)}><ArrowLeft className="size-4" /> Studio</Button>
          ) : <Clapperboard className="size-4 text-ink-2" />}
          <h2 className="ml-1 text-sm font-semibold">{comparing ? 'Blind comparison' : 'Studio'}</h2>
          <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2" title={comparing ? undefined : path}>{comparing ? '' : path ? baseName(path) : 'Video review'}</span>
          {path && !comparing && director && <Button size="sm" variant="ghost" onClick={() => director(chatId, path)}><Sparkles className="size-4" /> Use as reference</Button>}
          {path && !comparing && <Button size="sm" variant="ghost" onClick={() => setComparing(true)}><Columns2 className="size-4" /> Compare</Button>}
          {path && !comparing && <Button size="sm" variant="ghost" onClick={pick}><FolderOpen className="size-4" /> Change clip</Button>}
          <IconButton label="Close Studio" onClick={close}><X className="size-4" /></IconButton>
        </div>
        {error && <p className="px-5 py-2 text-sm text-warn" role="alert">{error}</p>}
        {comparing ? <CompareRoom chatId={chatId} onContinue={(p) => { setComparing(false); warn(''); choose(p) }} /> : path ? <ReviewRoom key={path} path={path} chatId={chatId} close={close} /> : (
          <div className="flex flex-col items-center gap-3 overflow-y-auto px-10 py-10 text-center">
            <Film className="size-8 text-ink-3" strokeWidth={1.5} />
            <h3 className="text-lg font-semibold">Review a cut</h3>
            <p className="max-w-80 text-[13px] leading-relaxed text-ink-2">Play a local video, mark the moments to change and turn your notes into a draft for the team.</p>
            <Button variant="primary" className="mt-2" onClick={pick}>Choose video…</Button>
            <div className="flex flex-wrap justify-center gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => setComparing(true)}><Columns2 className="size-4" /> Compare two cuts</Button>
              {director && <Button size="sm" variant="ghost" onClick={() => director(chatId)}><Sparkles className="size-4" /> Plan a film</Button>}
            </div>
            <span className="text-xs text-ink-3">Opening a clip keeps it on this device.</span>
            {!!savedClips.length && <div className="mt-3 w-full border-t border-line pt-4 text-left">
              <h4 className="mb-2 text-xs font-semibold text-ink-2">Continue a review</h4>
              {savedClips.map(c => <button key={c.path} title={c.path} className="flex w-full items-center gap-3 rounded-lg py-2 text-[13px] hover:bg-active"
                onClick={() => { warn(''); choose(c.path) }}>
                <Film className="size-4 shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 truncate text-left">{baseName(c.path)}</span>
                <span className="shrink-0 text-xs text-ink-2">{c.count} {c.count === 1 ? 'note' : 'notes'}{c.draft && ' · Draft'}{c.inspected && ' · Inspection'}</span>
              </button>)}
            </div>}
          </div>
        )}
      </div>
    </Modal>
  )
}

function ReviewRoom({ path, chatId, close }: { path: string; chatId: string; close(): void }) {
  const media = useRef<HTMLVideoElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const storage = reviewKey(chatId, path)
  const [review, setReview] = useState<Review>(() => {
    try { return readReview(localStorage.getItem(storage)) } catch { return readReview(null) }
  })
  const { cues, draft, editing } = review
  const [records, setRecords] = useState<Inspection[]>(() => {
    try { return readInspections(localStorage.getItem(storage)) } catch { return [] }
  })
  const [saved, setSaved] = useState(true)
  const [at, setAt] = useState(0)
  const [duration, setDuration] = useState(0)
  const [failed, setFailed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [loop, setLoop] = useState<Cue | null>(null)
  const [message, say] = useState('')
  const [removed, undo] = useState<Cue | null>(null)
  const name = baseName(path)
  const video = media.current
  const resumeAt = useRef(0)
  const restoring = useRef(false)
  const inspector = useInspection(path, video, duration, () => {
    resumeAt.current = video?.currentTime || 0
    restoring.current = false
    video?.pause()
    setLoop(null)
    setFailed(false)
    setDuration(0)
    setAt(0)
  })
  const outOfRange = duration > 0 && (cues.some(c => c.at > duration) || (draft?.at ?? 0) > duration)
  const ready = duration > 0 && !failed && (!inspector.active || (!!inspector.cut && !inspector.error))

  function persist(next: Review, inspections: Inspection[]) {
    try {
      if (!next.cues.length && !next.draft && !inspections.length) localStorage.removeItem(storage)
      else localStorage.setItem(storage, inspections.length
        ? JSON.stringify({ ...JSON.parse(writeReview(next)), inspections }) : writeReview(next))
      setSaved(true)
      return true
    } catch { setSaved(false); return false }
  }
  function update(next: Review) {
    setReview(next)
    persist(next, records)
  }
  function saveInspection(record: Inspection) {
    const list = [record, ...records.filter(r => r.sha256 !== record.sha256)]
    if (!persist(review, list)) return false
    setRecords(list)
    return true
  }
  function jump(pos: number) {
    if (!video || !ready) return
    setLoop(null)
    video.pause()
    video.currentTime = Math.min(duration, Math.max(0, pos))
    setAt(video.currentTime)
  }
  function annotate() {
    if (!video || !ready) return
    jump(video.currentTime)
    field.current?.focus()
  }
  function playPause() {
    if (!video || !ready) return
    if (!video.paused) video.pause()
    else void video.play().catch(() => say('Playback stopped. Try reopening the clip.'))
  }
  function saveNote() {
    if (!draft?.note.trim()) return
    const next = [...cues.filter(c => c !== editing), { ...draft, note: draft.note.trim() }].sort((a, b) => a.at - b.at)
    update({ cues: next, draft: null, editing: null })
    say('')
  }
  function repeat(cue: Cue) {
    if (!video || !ready) return
    if (loop === cue) { jump(cue.at); return }
    setLoop(cue)
    video.currentTime = markerWindow(cue.at, duration)[0]
    void video.play().catch(() => { setLoop(null); say('Press play to start the clip.') })
  }
  function handoff() {
    const detail = { chatId, text: revisionBrief(name, cues), file: { path, name, kind: 'file' } }
    if (composerBus.dispatchEvent(new CustomEvent('studio-review', { detail, cancelable: true }))) {
      say('Open this chat’s message box first. Your notes are still here.')
    } else close()
  }
  useEffect(() => {
    const el = media.current
    return () => { if (el) releaseMedia(el) }
  }, [])
  useEffect(() => {
    const fullscreen = () => {
      if (video) video.controls = document.fullscreenElement === video
    }
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type !== 'range') || document.fullscreenElement) return
      if (!inspector.active && e.key.toLowerCase() === 'm') { e.preventDefault(); annotate() }
      if (e.code === 'Space' && !e.repeat && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLSelectElement)) {
        e.preventDefault()
        playPause()
      }
    }
    window.addEventListener('keydown', key)
    document.addEventListener('fullscreenchange', fullscreen)
    return () => {
      window.removeEventListener('keydown', key)
      document.removeEventListener('fullscreenchange', fullscreen)
    }
  }, [video, ready, duration, inspector.active])

  return (
    <div className="grid min-h-0 overflow-y-auto min-[840px]:grid-cols-[minmax(0,1fr)_310px]" data-inspecting={inspector.active || undefined}>
      <div className="flex min-w-0 flex-col bg-surface-2 min-[840px]:max-h-[calc(86vh-60px)] min-[840px]:overflow-y-auto">
        <div className="relative flex min-h-44 grow items-center justify-center bg-black" style={{ height: 'clamp(180px, min(51vh, 53vw - 174px), 472px)' }}>
          <video ref={media} className="absolute inset-0 size-full cursor-pointer object-contain" aria-label={name} playsInline preload="auto" src={inspector.src}
            onClick={() => { if (!document.fullscreenElement) playPause() }}
            onVolumeChange={e => setMuted(e.currentTarget.muted)}
            onError={() => setFailed(true)}
            onLoadedMetadata={e => {
              const v = e.currentTarget
              if (!Number.isFinite(v.duration) || !v.duration || !v.videoWidth) setFailed(true)
              else {
                if (resumeAt.current) v.currentTime = Math.min(v.duration, resumeAt.current)
                resumeAt.current = 0
                // When switching to the verified URL, wait for the old playhead to land before
                // showing the frame, marker buttons or enabling a new selection.
                restoring.current = v.seeking
                if (!restoring.current) {
                  setAt(v.currentTime)
                  setDuration(v.duration)
                }
              }
            }}
            onSeeked={e => {
              const v = e.currentTarget
              if (v.seeking || !restoring.current) return
              restoring.current = false
              setAt(v.currentTime)
              setDuration(v.duration)
            }}
            onPlay={e => { claim(e.currentTarget); setPlaying(true) }}
            onPause={() => setPlaying(false)}
            onTimeUpdate={e => {
              const v = e.currentTarget
              setAt(v.currentTime)
              if (!loop || v.paused) return
              const [start, end] = markerWindow(loop.at, duration)
              if (v.currentTime >= end || v.currentTime < start - .05) v.currentTime = start
            }}
            onEnded={() => { if (loop && video) { video.currentTime = markerWindow(loop.at, duration)[0]; void video.play().catch(() => setLoop(null)) } }} />
          {failed && <p role="alert" className="absolute inset-0 grid place-items-center bg-black px-10 text-center text-sm text-white">Can’t play this file. Check its location or try an MP4 or WebM version.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1 px-4 py-3 text-xs text-ink-2">
          <IconButton label={playing ? 'Pause' : 'Play'} disabled={!ready} onClick={playPause}>{playing ? <Pause className="size-4" /> : <Play className="size-4" />}</IconButton>
          <IconButton label="Back 0.1 seconds" disabled={!ready} onClick={() => jump((video?.currentTime ?? at) - .1)}><StepBack className="size-4" /></IconButton>
          <IconButton label="Forward 0.1 seconds" disabled={!ready} onClick={() => jump((video?.currentTime ?? at) + .1)}><StepForward className="size-4" /></IconButton>
          <span className="font-mono tabular-nums text-ink">{timecode(at)} <span className="text-ink-3">/ {timecode(duration)}</span></span>
          <span className="ml-auto">{ready && !loop && <>{video?.videoWidth} × {video?.videoHeight}</>}</span>
          {loop && <Button variant="soft" size="sm" onClick={() => jump(loop.at)}>Stop loop</Button>}
          <select aria-label="Playback speed" className="ml-1 cursor-pointer rounded-md bg-raised px-1 py-1" disabled={!ready} defaultValue="1" onChange={e => { if (video) video.defaultPlaybackRate = video.playbackRate = Number(e.target.value) }}>
            {[0.25, 0.5, 0.75, 1, 1.5, 2].map(s => <option key={s} value={s}>{s}×</option>)}
          </select>
          <IconButton label={muted ? 'Unmute' : 'Mute'} disabled={!ready} onClick={() => { if (video) video.muted = !video.muted }}>{muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}</IconButton>
          <IconButton label="Full screen" disabled={!ready} onClick={() => void video?.requestFullscreen().catch(() => say('Full screen is unavailable.'))}><Maximize className="size-4" /></IconButton>
        </div>
        <div className="relative mx-5 mb-4 h-5 shrink-0">
          {inspector.active && ready && validRange(inspector.span, duration) && <span className="pointer-events-none absolute -bottom-1 h-0.5 rounded-full bg-[var(--link)]"
            style={{ left: 100 * inspector.span[0] / duration + '%', width: 100 * (inspector.span[1] - inspector.span[0]) / duration + '%' }} />}
          <input aria-label="Seek video" aria-valuetext={timecode(at)} className="absolute inset-0 w-full cursor-pointer accent-[var(--link)]" type="range" min={0} max={duration || 1} step="0.001" disabled={!ready} value={at} onChange={e => jump(e.currentTarget.valueAsNumber)} />
          {cues.map((c, i) => c.at <= duration && ready && (
            <button key={i} className="absolute -top-1 h-3 w-2 -translate-x-1/2 rounded-sm border border-raised bg-ink-2 hover:bg-ink" title={c.note}
              aria-label={`Go to note ${i + 1} at ${timecode(c.at)}`} style={{ left: c.at / duration * 100 + '%' }} onClick={() => jump(c.at)} />
          ))}
        </div>
        {inspector.active ? ready && video && <InspectionControls key={inspector.cut?.id} inspector={inspector} video={video} at={at} duration={duration} jump={jump} /> :
        <AnalysisPanel chatId={chatId} path={path} ready={ready} canNote={!draft} onJump={jump}
          onNote={(pos, text) => {
            jump(pos)
            update({ cues, editing: null, draft: { at: Math.min(duration, Math.max(0, pos)), note: text } })
            say('')
            requestAnimationFrame(() => field.current?.focus())
          }} />}
      </div>
      <section className="flex min-h-72 min-w-0 flex-col border-line bg-raised min-[840px]:max-h-[calc(86vh-68px)] min-[840px]:border-l">
        {inspector.active ? <>
          <div className="flex shrink-0 items-center justify-between gap-1 p-3">
            <Button variant="ghost" size="sm" onClick={inspector.close}><ArrowLeft className="size-4" /> Notes</Button>
            <h3 className="mr-1 text-[13px] font-semibold">Inspect cut</h3>
          </div>
          {inspector.error || failed ? <div className="px-4 text-xs">
            <p role="alert" className="mb-2 text-warn">{inspector.error || 'Playback failed or this cut changed. Recheck the current file.'}</p>
            <Button size="sm" disabled={inspector.busy} onClick={() => void inspector.open()}>Reload cut</Button>
          </div> : !ready ? <p className="px-4 text-xs text-ink-2" role="status">Checking this version on your computer…</p> :
            <InspectionReport key={inspector.cut?.id} inspector={inspector} duration={duration} records={records} save={saveInspection} jump={jump} />}
        </> : <>
        <div className="flex items-center justify-between px-4 pt-4">
          <h3 className="text-[13px] font-semibold">Notes <span className="ml-1 text-ink-3">{cues.length}</span></h3>
          <Button size="sm" variant="soft" disabled={!ready} onClick={() => { setLoop(null); void inspector.open() }}>Inspect cut</Button>
        </div>
        <span className={cn('mt-1 px-4 text-xs', saved ? 'text-ink-3' : 'text-warn')}>{saved ? 'Local to this chat' : 'Storage full · unsaved'}</span>
        <div className="mx-4 my-3 rounded-xl border border-line bg-surface p-2 focus-within:border-ink-3">
          <textarea ref={field} className="block w-full resize-none bg-transparent px-1 py-0.5 text-[13px] outline-none" rows={2} maxLength={2000}
            aria-label="Note at playhead" placeholder="What should change here?" disabled={!ready} value={draft?.note || ''}
            onFocus={() => { video?.pause(); setLoop(null) }}
            onChange={e => {
              const note = e.target.value
              update({ cues, editing, draft: note || editing ? { at: draft?.at ?? editing?.at ?? video?.currentTime ?? at, note } : null })
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); saveNote() }
            }} />
          <div className="flex items-center gap-1 pt-1">
            <span className="mr-auto px-1 font-mono text-xs text-ink-2">{timecode(draft?.at ?? editing?.at ?? at)}</span>
            {draft && <Button variant="ghost" size="sm" onClick={() => update({ cues, editing: null, draft: null })}>Cancel</Button>}
            <Button variant="soft" size="sm" disabled={!draft?.note.trim() || !ready} onClick={saveNote}>{editing ? 'Save' : 'Add note'} <CornerDownLeft className="size-3" /></Button>
          </div>
        </div>
        <div className="min-h-12 flex-1 overflow-y-auto px-4 pb-3">
          {!cues.length && <p className="text-[13px] leading-relaxed text-ink-3">Pause at a cut or press M to start a note. Select a timestamp to jump back.</p>}
          {cues.map((c, i) => (
            <div key={i} className="group border-t border-line py-2">
              <div className="flex items-center gap-0.5">
                <button className="mr-auto font-mono text-xs text-[var(--link)] hover:underline" disabled={!ready || c.at > duration} onClick={() => jump(c.at)}>{timecode(c.at)}</button>
                <IconButton label={loop === c ? 'Stop loop' : 'Loop around note'} disabled={!ready || c.at > duration} onClick={() => repeat(c)} className={loop === c ? 'bg-active' : ''}><Repeat className="size-3.5" /></IconButton>
                <IconButton label="Edit note" disabled={!!draft || !ready} onClick={() => { jump(c.at); update({ cues, draft: c, editing: c }); field.current?.focus() }}><Pencil className="size-3.5" /></IconButton>
                <IconButton label="Remove note" disabled={editing === c} onClick={() => { if (loop === c) jump(c.at); undo(c); update({ ...review, cues: cues.filter(x => x !== c) }) }}><Trash2 className="size-3.5" /></IconButton>
              </div>
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink">{c.note}</p>
            </div>
          ))}
          {removed && <Button variant="ghost" size="sm" onClick={() => { update({ ...review, cues: [...cues, removed].sort((a,b) => a.at - b.at) }); undo(null) }}>Undo removal</Button>}
        </div>
        <div className="border-t border-line p-4">
          {message && <p role="status" className="mb-2 text-xs text-warn">{message}</p>}
          <p className="mb-2 text-xs leading-relaxed text-ink-2">{outOfRange ? 'A note is beyond this cut. Check the file and notes.' : draft ? 'Save your note to include it in the draft.' : 'Adds the clip and request to your message for you to review before sending.'}</p>
          <Button variant="primary" className="w-full" disabled={!ready || !!draft || outOfRange} onClick={handoff}>{cues.length ? 'Draft revisions' : 'Draft a review request'} <ArrowUpRight className="size-4" /></Button>
        </div>
        </>}
      </section>
    </div>
  )
}
