import { useEffect, useState } from 'react'
import { ArrowLeftToLine, ArrowRightToLine, Pause, Play, StepBack, StepForward } from 'lucide-react'
import { Button, IconButton } from '../ui'
import { exactTime, frameIndex, frameStep, rangeLabel, seconds, selectedFrames, validRange } from './inspection'
import type { Inspector } from './useInspection'
import './inspection.css'

interface Props {
  inspector: Inspector
  video: HTMLVideoElement
  at: number
  duration: number
  jump(t: number): void
}

/** The frame sent to the compositor and the requested playhead time can differ. Label both. */
export function InspectionControls({ inspector, video, at, duration, jump }: Props) {
  const { cut, span, choose, play, running, message, busy } = inspector
  const [presented, setPresented] = useState<number>()
  const frames = cut?.timing?.presentation ?? []
  const index = frameIndex(frames, at)
  const frame = frames[index]
  const before = frameStep(frames, at, -1)
  const after = frameStep(frames, at, 1)
  const valid = validRange(span, duration)
  const selected = valid && selectedFrames(frames, span)
  useEffect(() => {
    if (typeof video.requestVideoFrameCallback !== 'function') return
    let id = 0
    const next = (_: number, meta: VideoFrameCallbackMetadata) => {
      setPresented(meta.mediaTime)
      id = video.requestVideoFrameCallback(next)
    }
    id = video.requestVideoFrameCallback(next)
    return () => video.cancelVideoFrameCallback(id)
  }, [video])

  const mark = (i: number, value: number) => choose(i ? [span[0], seconds(value)] : [seconds(value), span[1]])
  return (
    <section aria-label="Selection playback" className="cut-controls mx-4 mb-3 rounded-xl border border-line bg-raised p-3 text-xs text-ink-2">
      <div className="flex flex-wrap items-center gap-1">
        <IconButton label="Previous source frame" disabled={before === undefined || running} onClick={() => before !== undefined && jump(before)}><StepBack className="size-4" /></IconButton>
        <IconButton label="Next source frame" disabled={after === undefined || running} onClick={() => after !== undefined && jump(after)}><StepForward className="size-4" /></IconButton>
        <span className="text-ink tabular-nums" title="Source frame at the playhead">{frame && at < frame[1] ? 'Playhead · Frame ' + (index + 1) + ' · ' + rangeLabel(frame)
          : frames.length ? 'Outside the picture track' : 'Source frame times unavailable'}</span>
        <span className="ml-auto tabular-nums" title="Timestamp of the last frame the player submitted for display">
          {presented !== undefined ? 'Last presented ' + exactTime(presented) + ' s' : 'No presentation time yet'}
        </span>
      </div>
      <fieldset disabled={busy && !running} className="mt-2 flex min-w-0 flex-wrap items-end gap-2">
        {['In', 'Out'].map((label, i) => (
          <div className="flex min-w-0 flex-1 items-end gap-0.5" style={{ minWidth: '8rem' }} key={label}>
            <label className="min-w-0 flex-1">
              <span className="mb-1 block">{label} (seconds)</span>
              <input className="cut-field tabular-nums" type="number" min={0} max={duration} step="any"
                value={Number.isFinite(span[i]) ? span[i] : ''} aria-invalid={!valid}
                onChange={e => mark(i, e.currentTarget.valueAsNumber)} />
            </label>
            <IconButton label={'Set ' + label.toLowerCase() + ' at playhead'} onClick={() => mark(i, video.currentTime)}>
              {i ? <ArrowRightToLine className="size-4" /> : <ArrowLeftToLine className="size-4" />}
            </IconButton>
          </div>
        ))}
        <Button size="sm" variant="soft" onClick={() => choose()}>Whole cut</Button>
        <Button size="sm" variant="primary" disabled={!running && (!valid || busy)} onClick={play}>
          {running ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          {running ? 'Stop selection' : 'Play selection'}
        </Button>
      </fieldset>
      {valid && <button type="button" disabled={running} className="mt-2 text-[var(--link)] tabular-nums hover:underline" onClick={() => jump(span[0])}>
        Go to in point{selected && <> · {selected.count} {selected.count === 1 ? 'frame' : 'frames'} · First frame at {exactTime(selected.first)} s</>}
      </button>}
      <p className="mt-2 leading-relaxed" role="status">
        {!valid ? 'Choose an in point before the out point, both inside the cut.'
          : message || 'Set the range here or mark the playhead. Playback uses the original tracks and current volume.'}
      </p>
    </section>
  )
}
