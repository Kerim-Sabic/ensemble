// The speech model has to be fetched once: the card that asks for it and shows how far it is, and the bars that follow
// the voice. The message box and pointing at a result show the same ones.
import { Mic } from 'lucide-react'
import { cn } from '@/lib/util'
import { Button, Spinner } from '../../ui'
import { VOICE_MODELS, type VoiceTier } from './voice-protocol'

export type Getting = { kind: 'asking'; tier: VoiceTier; upgrade: boolean } | { kind: 'downloading'; loaded: number; total: number }

const mb = (n: number): string => `${Math.round(n / 1e6)}`
/** A download size as a person reads it: "105 MB", "1.6 GB". */
const size = (megabytes: number): string => (megabytes >= 1000 ? `${(megabytes / 1000).toFixed(1)} GB` : `${megabytes} MB`)

/** `className`: where it stands. Over the button that asked for it, unless told otherwise. */
export function VoiceCard({ is, label, className = 'right-0 mb-3 z-20', onDownload, onKeepSmall, onLater }: { is: Getting; label: string; className?: string; onDownload(tier: VoiceTier): void; onKeepSmall(): void; onLater(): void }) {
  if (is.kind === 'asking')
    return (
      <div role="dialog" aria-label={label} className={cn('absolute bottom-full w-[300px] animate-pop rounded-[14px] bg-raised p-3.5 text-[12.5px] leading-snug shadow-pop', className)}>
        <div className="mb-1 flex items-center gap-2 font-semibold text-ink">
          <Mic className="size-3.5" strokeWidth={2} /> {is.upgrade ? 'A more accurate speech model' : 'Speak instead of typing'}
        </div>
        <p className="m-0 text-ink-2">
          {is.upgrade
            ? `This computer's graphics card can run a larger speech model that mishears far fewer words. It is a one-time download of about ${size(VOICE_MODELS.large.mb)}. What you say never leaves this computer.`
            : `Speech is turned into text on this computer${is.tier === 'large' ? ', on its graphics card' : ''}. The first time, Ensemble downloads a speech model of about ${size(VOICE_MODELS[is.tier].mb)}. What you say never leaves this computer.`}
        </p>
        {is.tier === 'large' && !is.upgrade && (
          <button type="button" className="mt-1.5 text-left text-[11.5px] text-ink-3 underline-offset-2 hover:text-ink-2 hover:underline" onClick={() => onDownload('small')}>
            Or use the small model: {size(VOICE_MODELS.small.mb)}, less accurate
          </button>
        )}
        <div className="mt-3 flex justify-end gap-1.5">
          {is.upgrade ? (
            <Button size="sm" variant="ghost" onClick={onKeepSmall}>
              Keep the small one
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={onLater}>
              Not now
            </Button>
          )}
          <Button size="sm" variant="primary" autoFocus onClick={() => onDownload(is.tier)}>
            Download and start
          </Button>
        </div>
      </div>
    )
  return (
    <div role="status" className={cn('absolute bottom-full w-[300px] animate-pop rounded-[14px] bg-raised p-3.5 text-[12.5px] shadow-pop', className)}>
      <div className="mb-2 flex items-center gap-2 text-ink">
        <Spinner className="size-3" /> Getting the speech model
        <span className="tabular ml-auto text-ink-3">
          {mb(is.loaded)} of {mb(is.total)} MB
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-hover">
        <div className="h-full rounded-full bg-ink transition-[width] duration-300" style={{ width: `${Math.min(100, (is.loaded / (is.total || 1)) * 100)}%` }} />
      </div>
      <div className="mt-2 text-[11.5px] text-ink-3">Only this once. After that, voice works offline.</div>
    </div>
  )
}

/** The light that says the microphone is on. */
export function Light() {
  return (
    <span className="relative flex size-2.5 shrink-0 items-center justify-center" aria-hidden>
      <span className="absolute inset-0 animate-ping rounded-full bg-bad opacity-40" />
      <span className="relative size-2 rounded-full bg-bad" />
    </span>
  )
}

/** Five soft bars that follow the voice. */
export function Level({ level }: { level: number }) {
  const shape = [0.45, 0.8, 1, 0.75, 0.5]
  return (
    <span className="flex h-3.5 shrink-0 items-center gap-[2px]" aria-hidden>
      {shape.map((s, i) => (
        <span key={i} className="w-[3px] rounded-full bg-ink-2 transition-[height] duration-100" style={{ height: `${Math.max(3, Math.min(14, 3 + level * s * 22))}px` }} />
      ))}
    </span>
  )
}
