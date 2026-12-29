import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { api } from '@/lib/util'
import { IconButton } from '../ui'
import { claim, releaseMedia } from '../Media'
import { timecode } from './review'
import type { CreativeExample, ExampleCut } from './examples'

/**
 * The two moments of an example, played from the files on this computer: each loops its own moment and
 * only one plays at a time. Nothing is copied or sent.
 */
export function ExamplePair({ example }: { example: CreativeExample }) {
  return (
    <div role="group" aria-label="The pair, played from this computer" className="mt-2 grid gap-2 min-[560px]:grid-cols-2">
      <Moment cut={example.won} role="Preferred" />
      <Moment cut={example.lost} role="Over" />
    </div>
  )
}

function Moment({ cut, role }: { cut: ExampleCut; role: 'Preferred' | 'Over' }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    const v = ref.current
    return () => {
      if (v) releaseMedia(v)
    }
  }, [])

  function toggle(): void {
    const v = ref.current
    if (!v || missing) return
    if (!v.paused) return v.pause()
    if (v.currentTime < cut.start || v.currentTime >= cut.end - 0.05) v.currentTime = cut.start
    claim(v)
    void v.play().catch(() => setPlaying(false))
  }

  const span = `${timecode(cut.start)}–${timecode(cut.end)}`
  const what = role === 'Preferred' ? 'preferred moment' : 'moment it was preferred over'
  return (
    <figure className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface">
      <div className="relative aspect-video bg-black">
        <video
          ref={ref}
          className="absolute inset-0 size-full object-contain"
          aria-label={`${role === 'Preferred' ? 'Preferred' : 'Preferred over'}: ${cut.name}, ${span}`}
          playsInline
          preload="metadata"
          src={api.fileUrl(cut.path)}
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = cut.start
          }}
          onError={() => setMissing(true)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => {
            // The moment loops: at its end it starts again.
            const v = e.currentTarget
            if (v.currentTime >= cut.end - 0.05) v.currentTime = cut.start
          }}
          onEnded={(e) => {
            // A moment that ends with the file starts again too.
            const v = e.currentTarget
            v.currentTime = cut.start
            claim(v)
            void v.play().catch(() => setPlaying(false))
          }}
        />
        {missing && (
          <span className="absolute inset-0 grid place-items-center px-4 text-center text-xs text-white">This file isn’t where it was when the example was kept, so the moment can’t play.</span>
        )}
      </div>
      <figcaption className="flex min-w-0 items-center gap-1.5 px-1.5 py-1 text-xs">
        <IconButton label={playing ? `Pause the ${what}` : `Play the ${what}`} disabled={missing} onClick={toggle}>
          {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </IconButton>
        <span className="min-w-0 flex-1 truncate" title={cut.name}>
          <span className="text-ink-3">{role} · </span>
          {cut.name}
        </span>
        <span className="shrink-0 font-mono tabular-nums text-ink-2">{span}</span>
      </figcaption>
    </figure>
  )
}
