import { useMemo, useState } from 'react'
import { AudioLines, ChevronDown, Clapperboard, Image as Picture, RotateCcw } from 'lucide-react'
import type { Item } from '@shared/types'
import { resumeDraftMany, resumePlan, reviewProgress, type ClipProgress, type ReviewProgress, type StreamProgress } from '@shared/review-progress'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { seedReview } from './Composer'
import './review-checkpoint.css'

// A native review's checkpoint in the transcript: per clip, what came back of pictures and of sound, what is still to
// come or cannot be confirmed, and one deliberate way to carry on. Drawn only from the notice's typed numbers
// (reviewProgress checks them), never from the reply's words or the old text notice. Carrying on fills the message box:
// the engine puts back only the very files the person attached then, unchanged and unapproved (Hub.resumeClips), the
// words say where each stream starts again, and nothing is sent or approved until the person does it.

type Notice = Extract<Item, { kind: 'notice' }>

const s = (x: number): string => `${Number(x.toFixed(3))}s`
const range = ([a, b]: [number, number]): string => `${Number(a.toFixed(3))}–${s(b)}`

const ENDED: Record<ReviewProgress['ended'], string> = {
  done: 'Reply finished',
  stopped: 'Stopped',
  paused: 'Review paused by a limit',
  error: 'Reply ended with an error',
  closed: 'Cut off when the app closed',
}

const STATE: Record<ClipProgress['state'], string> = {
  open: 'Still open',
  clear: 'No gap in what came back',
  empty: 'Nothing came back',
  unknown: 'Counts unreadable',
}

/** One stream in words: what came back, the latest label, and what nothing that came back accounts for. */
function streamWords(kind: 'pictures' | 'sound', st: StreamProgress & { track?: 'none' }, c: ClipProgress): string {
  if (kind === 'sound' && st.track === 'none') return 'No audio track in the file'
  if (st.unknown) return `${kind === 'pictures' ? 'Picture' : 'Sound'} count unreadable (records were shortened)`
  const unit = kind === 'pictures' ? (st.count === 1 ? 'frame' : 'frames') : st.count === 1 ? 'audio block' : 'audio blocks'
  const parts: string[] = []
  if (st.began !== undefined) parts.push(`resumed at ${s(st.began)}`)
  if (!st.count) parts.push(kind === 'pictures' ? 'no pictures came back' : 'no sound came back')
  else {
    parts.push(`${st.atLeast ? 'at least ' : ''}${st.count.toLocaleString()} ${unit}${kind === 'pictures' && c.frames ? ` of ${c.frames.toLocaleString()} in the file` : ''}`)
    if (st.through !== undefined) parts.push(`${kind === 'pictures' ? 'latest frame label' : 'latest sound label ends at'} ${s(st.through)}`)
  }
  if (st.gap) parts.push(`nothing back for ${range(st.gap)}`)
  if (st.unconfirmedFrom !== undefined) parts.push(`timing unconfirmed from ${s(st.unconfirmedFrom)}`)
  const out = parts.join(' · ')
  return out.charAt(0).toUpperCase() + out.slice(1)
}

/** Asks the engine for the verified files of these clips and fills the box: words, files (unapproved), restart times. */
async function carryOn(chatId: string, noticeId: string, clips: ClipProgress[], only?: number[]): Promise<number> {
  const got = await api.resumeClips(chatId, noticeId, only)
  // The words follow the files that came back, in that order; a clip that did not come back is still named.
  const back = got.clips.map((g) => clips.find((c) => c.n === g.n)).filter((c): c is ClipProgress => !!c)
  const left = clips.filter((c) => (only ? only.includes(c.n) : resumePlan(c).needed) && !back.includes(c))
  const words = resumeDraftMany([...back, ...left])
  const starts: Record<string, { picture?: number; sound?: number }> = {}
  got.files.forEach((f, i) => {
    const start = got.clips[i]?.start
    if (start) starts[f.path] = start
  })
  seedReview(chatId, words, { clips: [...back, ...left].map((c) => c.n), files: got.files, starts, left: got.left })
  return got.files.length
}

function ClipRow({ c, chatId, noticeId, all }: { c: ClipProgress; chatId: string; noticeId: string; all: ClipProgress[] }) {
  const plan = resumePlan(c)
  const toast = useStore((st) => st.toast)
  return (
    <li className="review-clip" data-state={c.state}>
      <div className="review-clip-head">
        <span className="review-clip-name">Clip {c.n}</span>
        {c.duration !== undefined && <span className="text-ink-3">{s(c.duration)}</span>}
        <span className={cn('review-state', `review-state-${c.state}`)}>{STATE[c.state]}</span>
        <span className="flex-1" />
        {plan.needed && (
          <button type="button" className="review-resume" aria-label={`Resume clip ${c.n}: fills the message box for you to check and approve`}
            onClick={() => void carryOn(chatId, noticeId, all, [c.n]).catch(() => toast('Could not prepare that clip. Attach it yourself.', 'warn'))}>
            <RotateCcw aria-hidden className="size-3" /> Resume clip {c.n}
          </button>
        )}
      </div>
      <div className="review-line">
        <Picture aria-hidden className="size-3.5 shrink-0 text-ink-3" />
        <span className="review-label">Pictures</span>
        <span className="min-w-0 text-ink-2">{streamWords('pictures', c.picture, c)}</span>
      </div>
      <div className="review-line">
        <AudioLines aria-hidden className="size-3.5 shrink-0 text-ink-3" />
        <span className="review-label">Sound</span>
        <span className="min-w-0 text-ink-2">{streamWords('sound', c.sound, c)}</span>
      </div>
      {c.pending.length > 0 && (
        <div className="review-line text-ink-3">
          <span className="size-3.5 shrink-0" />
          <span className="review-label">Pending</span>
          <span className="min-w-0">More pages were still to come for {c.pending.map(range).join(', ')}{c.pendingMore ? ` and ${c.pendingMore} more` : ''}</span>
        </div>
      )}
    </li>
  )
}

/** The checkpoint card. Null when the notice carries no readable checkpoint (older chats keep the plain notice). */
export function ReviewCheckpoint({ item, chatId }: { item: Notice; chatId: string }) {
  const progress = useMemo(() => reviewProgress(item.review), [item.review])
  const toast = useStore((st) => st.toast)
  const [all, setAll] = useState(false)
  const [raw, setRaw] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!progress) return null
  const open = progress.clips.filter((c) => c.state !== 'clear')
  const resumable = progress.clips.filter((c) => resumePlan(c).needed)
  const total = progress.clips.length + (progress.more || 0)
  // Long sets start folded: the clips still open first, three of them.
  const shown = all ? progress.clips : (open.length ? open : progress.clips).slice(0, 3)
  const hidden = progress.clips.length - shown.length
  return (
    <section className="review-card my-2 animate-rise" data-open={open.length > 0 || undefined} aria-label="Native review checkpoint">
      <div className="flex flex-wrap items-start gap-x-2.5 gap-y-2">
        <Clapperboard aria-hidden className={cn('mt-px size-4 shrink-0', open.length ? 'text-warn' : 'text-ink-3')} strokeWidth={2} />
        <div className="min-w-0 flex-[1_1_240px]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold text-ink">Native review checkpoint</span>
            <span className="text-[12px] text-ink-3">{ENDED[progress.ended]}</span>
          </div>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-2">
            {total === 1 ? '1 clip' : `${total} clips`}
            {open.length ? ` · ${open.length} still open` : ' · nothing missing from what came back'}. Counted and labelled as it came back; not a record of continuous playback.
          </p>
        </div>
        {resumable.length > 1 && (
          <button type="button" className="review-resume review-resume-all" disabled={busy}
            aria-label={`Resume the ${resumable.length} open clips: puts the same files back in the message box, unapproved, for you to check`}
            onClick={() => {
              setBusy(true)
              void carryOn(chatId, item.id, progress.clips)
                .then((n) => toast(n ? `${n === 1 ? 'The file is' : `${n} files are`} back in the box, unapproved. Approve them for this message to send.` : 'The files could not be put back. Attach them yourself.', n ? 'info' : 'warn'))
                .catch(() => toast('Could not prepare the clips. Attach them yourself.', 'warn'))
                .finally(() => setBusy(false))
            }}>
            <RotateCcw aria-hidden className="size-3" /> Resume the {resumable.length} open clips
          </button>
        )}
      </div>
      <ul className="review-clips">
        {shown.map((c) => <ClipRow key={c.n} c={c} chatId={chatId} noticeId={item.id} all={progress.clips} />)}
      </ul>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-[26px] text-[12px]">
        {(hidden > 0 || all) && progress.clips.length > 3 && (
          <button type="button" className="review-more" aria-expanded={all} onClick={() => setAll((a) => !a)}>
            <ChevronDown aria-hidden className={cn('size-3 transition-transform', all && 'rotate-180')} />
            {all ? 'Show fewer' : `Show all ${progress.clips.length} clips`}
          </button>
        )}
        {progress.more ? <span className="text-ink-3">{progress.more} more clips are not listed.</span> : null}
        <button type="button" className="review-more" aria-expanded={raw} onClick={() => setRaw((r) => !r)}>
          {raw ? 'Hide the receipt' : 'Show the receipt as text'}
        </button>
      </div>
      {raw && <div className="selectable mt-2 ml-[26px] rounded-[8px] bg-surface-2 px-2.5 py-1.5 font-mono text-[11.5px] leading-snug whitespace-pre-wrap break-words text-ink-2">{item.text}</div>}
    </section>
  )
}
