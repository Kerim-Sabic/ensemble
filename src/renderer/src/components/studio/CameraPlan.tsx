import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react'
import { animatic, clampFrame, playhead, timecode } from '@shared/animatic'
import { directions, storyboard, type FilmIdea } from '@shared/director'
import { cn } from '@/lib/util'
import { IconButton } from '../ui'
import { TimeLane, Viewfinder } from './Animatic'

/**
 * The camera plan, with a planning preview that plays it: each shot's framing, move, cut and sound
 * cue in the plan's own time, to judge the timing before anything is rendered. Play, pause, seek
 * and replay; the shot buttons jump to a shot. Nothing here is a render or stands in for footage.
 */
export function CameraPlan({ idea, include, onInclude }: { idea: FilmIdea; include: boolean; onInclude(on: boolean): void }) {
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const plan = useMemo(() => animatic(idea), [idea])
  const shots = plan.shots
  const beats = storyboard(idea)
  const cursor = clampFrame(plan, frame)
  // Where playback counts from: moved by a seek, so a seek while playing carries on from there.
  const origin = useRef({ frame: 0, at: 0 })
  const now = useRef(cursor)
  now.current = cursor

  // A change to the plan's length or rate stops playback: the frames no longer mean the same moments.
  useEffect(() => setPlaying(false), [plan.frames, plan.fps])
  useEffect(() => {
    if (!playing) return
    origin.current = { frame: now.current, at: performance.now() }
    let raf = 0
    // The frame is read off the clock, never counted: a late or dropped tick cannot slow the film down.
    const step = (): boolean => {
      const p = playhead(plan, origin.current.frame, performance.now() - origin.current.at)
      setFrame(p.frame)
      if (p.ended) setPlaying(false)
      return !p.ended
    }
    const loop = (): void => {
      if (step()) raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    // A window that is covered stops getting frames to draw; the clock is still read.
    const guard = window.setInterval(step, 250)
    return () => {
      cancelAnimationFrame(raf)
      window.clearInterval(guard)
    }
  }, [playing, plan])

  const index = shots.findIndex(s => cursor >= s.from && cursor < s.to)
  const current = shots[index]
  if (!current) return null
  const seek = (to: number) => {
    const f = clampFrame(plan, to)
    origin.current = { frame: f, at: performance.now() }
    setFrame(f)
  }
  // Play from the start again once the end has been reached.
  const toggle = () => {
    if (!playing && cursor >= plan.frames - 1) seek(0)
    setPlaying(!playing)
  }
  const replay = () => {
    seek(0)
    setPlaying(true)
  }
  const time = (n: number) => timecode(n, idea.fps)
  const accent = directions[idea.direction].accent
  const cue = current.cue
  return <div className="flex min-w-0 flex-1 flex-col gap-2.5" data-camera>
    <div className="flex items-center gap-1">
      <span className="min-w-0 flex-1 truncate font-medium">{beats[current.beat].name} <span className="ml-1 text-xs font-normal text-ink-2">Shot {index + 1} of {shots.length}</span></span>
      <span className="font-mono text-xs text-ink-2">{time(current.from)} – {time(current.to)}</span>
      <IconButton label="Previous shot" disabled={!index} onClick={() => seek(shots[index - 1].from)}><ChevronLeft className="size-4" /></IconButton>
      <IconButton label="Next shot" disabled={index === shots.length - 1} onClick={() => seek(shots[index + 1].from)}><ChevronRight className="size-4" /></IconButton>
    </div>
    <Viewfinder a={plan} frame={cursor} playing={playing} onToggle={toggle} />
    <div className="flex items-center gap-1">
      <IconButton label={playing ? 'Pause preview' : 'Play preview'} kbd="Space" onClick={toggle} className="bg-active text-ink">
        {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
      </IconButton>
      <IconButton label="Replay from the start" onClick={replay}><RotateCcw className="size-4" /></IconButton>
      <span className="ml-1 font-mono text-xs tabular-nums" data-time>{time(cursor)} <span className="text-ink-2">/ {time(plan.frames)}</span></span>
      <span className="min-w-0 flex-1 truncate text-right text-xs text-ink-2" data-sound>{plan.silent ? 'Silent. No sound cues.' : cue
        ? cue.label + (cue.kind === 'tail' ? ' from ' : ' at ') + time(cue.frame) : 'No cue in this shot'}</span>
      <span className="w-[74px] shrink-0 text-right font-mono text-xs text-ink-2 tabular-nums">frame {cursor}</span>
    </div>
    <div className="flex flex-col gap-1">
      <div className="flex gap-0.5" role="group" aria-label="Camera shots">
        {shots.map((shot, i) => <button key={shot.from} type="button" aria-pressed={i === index}
          aria-label={'Select shot ' + (i + 1) + ', ' + beats[shot.beat].name + ' at ' + time(shot.from)}
          onClick={() => seek(shot.from)} title={shot.framing}
          style={{flex: shot.to - shot.from, background: i === index ? accent : undefined}}
          className={cn('h-7 min-w-3 rounded-[4px] text-[11px] tabular-nums outline-offset-2 hover:ring-1 hover:ring-ink-2',
            i === index ? 'font-semibold text-black' : 'bg-active text-ink-2')} >{i+1}</button>)}
      </div>
      <TimeLane a={plan} frame={cursor} accent={accent} onSeek={seek} onToggle={toggle} />
    </div>
    <dl className="flex flex-1 flex-col justify-evenly gap-1.5 rounded-xl border border-line bg-raised p-3 text-xs leading-snug">
      {[['Framing',current.framing],['Movement',current.motion],['Transition',current.transition],['Sound',current.audio || 'Silent. No audio track.']].map(([label, value]) =>
        <div key={label} className="grid grid-cols-[72px_1fr] gap-2"><dt className="text-ink-2">{label}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd></div>)}
    </dl>
    <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-2">
      <input type="checkbox" checked={include} onChange={e => onInclude(e.target.checked)} />Include camera notes in the team draft
    </label>
  </div>
}
