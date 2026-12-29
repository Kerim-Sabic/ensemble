import { useMemo, useState } from 'react'
import { AudioLines, ChevronDown, Clapperboard, Image as Picture, RotateCcw } from 'lucide-react'
import type { Item } from '@shared/types'
import { resumePlan, resumeWords, reviewProgress, standing, unfinishedBefore, type ClipProgress, type ClipStanding, type ReviewProgress, type StreamProgress } from '@shared/review-progress'
import { distinctNames } from '@shared/clip-readiness'
import { coveredThrough, restartWindows, unconfirmedWindows, RESUME_OVERLAP, STOP_REASONS } from '@shared/review-progress'
import type { MediaSpan } from '@shared/media-intervals'
import { api, cn } from '@/lib/util'
import { agentKey, useStore } from '@/store'
import { seedReview } from './Composer'
import { chatReviewRecords } from './reviewRecords'
import './review-checkpoint.css'

// A native review's checkpoint in the transcript: per clip, what came back of pictures and of sound, what is still to
// come or cannot be confirmed, and one deliberate way to carry on. Drawn only from the notice's typed numbers
// (reviewProgress checks them), never from the reply's words or the old text notice. A clip a later review in this
// chat finished is shown as finished and not offered again. Carrying on fills the message box: the engine puts back
// only the very files the person attached then, unchanged and unapproved (Hub.resumeClips), with a short message in
// plain words; nothing is sent or approved until the person does it, and where each clip restarts is worked out by
// the engine from its own record when the message is sent.

type Notice = Extract<Item, { kind: 'notice' }>

const s = (x: number): string => `${Number(x.toFixed(3))}s`
const range = ([a, b]: MediaSpan): string => `${a}–${b}s`

const ENDED: Record<ReviewProgress['ended'], string> = {
  done: 'Reply finished',
  stopped: 'Stopped by request',
  paused: 'Review paused',
  error: 'Reply ended with an error',
  closed: 'Cut off when the app closed',
}

const STATE: Record<ClipProgress['state'], string> = {
  open: 'Still open',
  clear: 'No gap in what came back',
  empty: 'Nothing came back',
  unknown: 'Counts unreadable',
}

/** One stream in words: what an earlier review already had, what came back now, the latest label, and what nothing accounts for. */
function streamWords(kind: 'pictures' | 'sound', st: StreamProgress & { track?: 'none' }, c: ClipProgress): string {
  if (kind === 'sound' && st.track === 'none') return 'No audio track in the file'
  if (st.unknown && !st.carried) return `${kind === 'pictures' ? 'Picture' : 'Sound'} count unreadable (records were shortened)`
  const unit = kind === 'pictures' ? (st.count === 1 ? 'frame' : 'frames') : st.count === 1 ? 'audio block' : 'audio blocks'
  const parts: string[] = []
  if (st.start) parts.push(`track starts at ${s(st.start)}`)
  if (st.carried !== undefined) parts.push(`an earlier review of this file has labels through ${s(st.carried)}`)
  else if (st.began !== undefined) parts.push(`resumed at ${s(st.began)}`)
  if (st.unknown) parts.push('count unreadable this time')
  else if (!st.count) parts.push(st.carried !== undefined ? 'nothing more came back' : kind === 'pictures' ? 'no pictures came back' : 'no sound came back')
  else {
    parts.push(`${st.atLeast ? 'at least ' : ''}${st.count.toLocaleString()} ${unit}${st.carried !== undefined ? ' now' : kind === 'pictures' && c.frames ? ` of ${c.frames.toLocaleString()} in the file` : ''}`)
    if (st.through !== undefined) parts.push(`${kind === 'pictures' ? 'latest frame label' : 'latest sound label ends at'} ${st.through}s`)
  }
  if (st.gap) parts.push(`gap at ${range(st.gap)}`)
  if (st.after?.length) parts.push(st.after.length === 1 ? 'later timestamps saved for resume' : st.after.length + ' later sections saved for resume')
  if (st.unconfirmedFrom !== undefined) parts.push(`timing unconfirmed from ${s(st.unconfirmedFrom)}`)
  const out = parts.join(' · ')
  return out.charAt(0).toUpperCase() + out.slice(1)
}

/** What a later review of the same file left, in a line: finished, or how far it is accounted for now. */
function sinceWords(st: ClipStanding): string {
  if (!st.needed) return 'A later review in this chat has all of it: no gap in what came back.'
  const p = resumePlan(st.latest)
  const one = (name: string, x: typeof p.picture): string =>
    x.why === 'no-track' ? '' : x.why === 'clear' ? `${name} to the end` : x.covered ? `${name} through ${s(x.covered)}` : `no ${name} yet`
  return `Picked up again later in this chat, still open: ${[one('pictures', p.picture), one('sound', p.sound)].filter(Boolean).join(', ')}.`
}

/**
 * Asks the engine for the verified files of these clips and fills the box: plain words and the files, unapproved.
 * Resolves with how many files came back, or -1 when a later review already has all of what was asked.
 */
async function carryOn(chatId: string, noticeId: string, by: string | undefined, standings: ClipStanding[], only?: number[]): Promise<number> {
  const got = await api.resumeClips(chatId, noticeId, only)
  const open = got.left.filter((l) => l.why !== 'finished since')
  if (!got.files.length && !open.length && got.left.length) return -1
  // Clips the engine could not see at all (a checkpoint this window alone holds) are still named, to attach by hand.
  const asked = standings.filter((x) => (only ? only.includes(x.clip.n) : x.needed)).map((x) => x.clip.n)
  const clips = got.files.length || open.length ? [...got.clips.map((c) => c.n), ...open.map((l) => l.n)] : asked
  // Where one clip restarts, to show beside the box: the engine works it out again from its own record on sending.
  const sole = clips.length === 1 ? standings.find((x) => x.clip.n === clips[0]) : undefined
  const plan = sole ? resumePlan(sole.latest) : undefined
  seedReview(chatId, resumeWords(got.files.length || clips.length), {
    clips, files: got.files, left: open, by,
    ...(plan?.needed ? { from: { picture: plan.picture.from, sound: plan.sound.from } } : {}),
  })
  return got.files.length
}

/** The box announces a successful restore inline. No second message over the controls. */
const told = (n: number): [string, 'info' | 'warn'] =>
  n < 0 ? ['A later review in this chat already has all of those clips.', 'info']
    : ['The files could not be put back. Attach them yourself.', 'warn']

/** The open clips of one checkpoint, put back in the box: for a move made away from the card (the Work bar). Nothing is sent. */
export async function resumeOpenClips(chatId: string, noticeId: string, by?: string): Promise<void> {
  const st = useStore.getState()
  try {
    const n = await carryOn(chatId, noticeId, by, standing(chatReviewRecords(st.items, chatId), noticeId))
    if (n <= 0) st.toast(...told(n))
  } catch {
    st.toast('Could not prepare the clips. Attach them yourself.', 'warn')
  }
}

/** Both tracks share a timescale. A returned count alone never paints an interval.
 * Text alongside the diagram includes holes too short to draw at this zoom. */
function RepairPlan({ clip, resume }: { clip: ClipProgress; resume: boolean }) {
  const duration = Math.max(clip.duration ?? 0, clip.picture.end ?? 0, clip.sound.end ?? 0)
  const recorded = [clip.picture, clip.sound].some(t => t.requested || t.delivered || t.requestUnknown)
  if (!recorded && (!resume || !duration || !clip.picture.after && !clip.sound.after)) return null
  const gaps = restartWindows(clip)
  const tracks = clip.sound.track === 'none' && !clip.sound.requested ? ['picture'] as const : ['picture', 'sound'] as const
  const percent = (t: number) => Math.min(100, 100 * t / duration) + '%'
  const ranges = (spans: MediaSpan[] | undefined, more?: boolean) => spans?.length
    ? spans.map(range).join(', ') + (more ? ' + more' : '') : 'None recorded'
  return (
    <details className="review-plan">
      <summary>{recorded ? 'Requested and returned times' : 'Where the review will resume'}</summary>
      {duration > 0 && <div className="review-plan-legend">
        <span><i aria-hidden /> Labelled across replies</span>
        <span><i aria-hidden /> Still to check</span>
      </div>}
      {tracks.map(kind => {
        const track = clip[kind]
        const start = track.start ?? 0
        const end = kind === 'sound' && clip.sound.track === 'none' ? 0 : track.end ?? duration
        const at = coveredThrough(clip, kind)
        const unconfirmed = unconfirmedWindows(clip, kind)
        const received: MediaSpan[] = [...(at > start ? [[start, at] as MediaSpan] : []), ...track.after ?? []]
        return (
          <div key={kind} className="review-plan-row">
            <span className="font-medium">{kind === 'picture' ? 'Picture' : 'Sound'}</span>
            <span className="review-plan-axis" aria-hidden>
              {end > start && <span className="review-plan-track" style={{ left: percent(start), width: percent(end - start) }} />}
              {received.map(([a,b],i) => b > start && a < end && <i key={i} style={{ left: percent(Math.max(a,start)), width: percent(Math.min(end,b) - Math.max(a,start)) }} />)}
            </span>
            <span>{end ? s(end) : '—'}</span>
            {recorded && <dl className="review-range-list">
              <dt>Requested</dt>
              <dd>{ranges(track.requested, track.requestedMore)}{track.requestUnknown && ' · some settings unknown'}</dd>
              <dt>Returned</dt>
              <dd>{track.delivered ? ranges(track.delivered, track.deliveredMore)
                : track.count || track.unknown ? 'Timing unconfirmed' : 'No timed media'}</dd>
              {!!unconfirmed.length && <><dt>Unconfirmed</dt><dd>{ranges(unconfirmed)}</dd></>}
            </dl>}
            {resume && !!gaps[kind].length && <span className="review-plan-times">Check {gaps[kind].map(range).join(', ')}</span>}
          </div>
        )
      })}
      {recorded && <p>Requests and returns cover this reply. The bars and unconfirmed times include earlier replies.
        {clip.picture.indexed && ' Each matched picture counts for its full display time in the file.'}</p>}
      {resume && <p>Resume needs fresh approval. Checks overlap by about {s(RESUME_OVERLAP)} at each join for sync.</p>}
    </details>
  )
}

function ClipRow({ st, name, chatId, noticeId, by, all }: { st: ClipStanding; name?: string; chatId: string; noticeId: string; by?: string; all: ClipStanding[] }) {
  const c = st.clip
  const toast = useStore((x) => x.toast)
  const state = st.later ? (st.needed ? 'open' : 'clear') : c.state
  return (
    <li className="review-clip" data-state={state} data-later={st.later ? (st.needed ? 'open' : 'done') : undefined}>
      <div className="review-clip-head">
        <span className="review-clip-name">Clip {c.n}</span>
        {name && <span className="review-clip-file" title={name}>{name}</span>}
        {c.duration !== undefined && <span className="shrink-0 text-ink-3">{s(c.duration)}</span>}
        <span className={cn('review-state', `review-state-${state}`)}>{st.later ? (st.needed ? 'Picked up later, still open' : 'Finished in a later review') : STATE[c.state]}</span>
        <span className="flex-1" />
        {st.needed && (
          <button type="button" className="review-resume" aria-label={`Resume clip ${c.n}${name ? `, ${name}` : ''}: puts the file back in the message box, unapproved, for you to check`}
            onClick={() => void carryOn(chatId, noticeId, by, all, [c.n])
              .then((n) => { if (n < 0) toast('A later review in this chat already has all of that clip.', 'info') })
              .catch(() => toast('Could not prepare that clip. Attach it yourself.', 'warn'))}>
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
      {c.pending.length > 0 && c.state !== 'clear' && !st.later && (
        <div className="review-line text-ink-3">
          <span className="size-3.5 shrink-0" />
          <span className="review-label">Pending</span>
          <span className="min-w-0">More pages were still to come for {c.pending.map(range).join(', ')}{c.pendingMore ? ` and ${c.pendingMore} more` : ''}</span>
        </div>
      )}
      <RepairPlan clip={c} resume={st.needed && !st.later} />
      {st.later && (
        <div className="review-line text-ink-3" data-since>
          <span className="size-3.5 shrink-0" />
          <span className="review-label">Since</span>
          <span className="min-w-0">{sinceWords(st)}</span>
        </div>
      )}
    </li>
  )
}

/** The checkpoint card. Null when the notice carries no readable checkpoint (older chats keep the plain notice). */
export function ReviewCheckpoint({ item, chatId, accountId }: { item: Notice; chatId: string; accountId?: string }) {
  const progress = useMemo(() => reviewProgress(item.review), [item.review])
  const toast = useStore((st) => st.toast)
  // Every checkpoint in this chat: the same list until one is added, so a reply streaming does not redraw the card.
  const records = useStore((st) => chatReviewRecords(st.items, chatId))
  const [all, setAll] = useState(false)
  const [raw, setRaw] = useState(false)
  const [busy, setBusy] = useState(false)
  const standings = useMemo<ClipStanding[]>(() => {
    if (!progress) return []
    const known = standing(records, item.id)
    // A checkpoint the list does not hold yet stands by itself.
    return known.length ? known : progress.clips.map((clip) => ({ clip, latest: clip, needed: resumePlan(clip).needed }))
  }, [records, item.id, progress])
  // The person's own names for the clips, from their message row in this transcript: shown, never stored in the checkpoint.
  const names = useMemo(() => {
    const out = new Map<number, string>()
    if (!progress || !accountId) return out
    const rows = new Map((useStore.getState().items[agentKey(chatId, accountId)] || []).flatMap((i) => (i.kind === 'user' ? [[i.id, i] as const] : [])))
    const found = progress.clips.flatMap((c) => {
      const a = c.source && rows.get(c.source.item)?.attachments?.[c.source.index]
      return a ? [{ n: c.n, name: a.name, path: a.path }] : []
    })
    distinctNames(found).forEach((label, i) => out.set(found[i].n, label))
    return out
  }, [progress, chatId, accountId])
  const rest = useMemo(() => unfinishedBefore(records, item.id), [records, item.id])
  if (!progress) return null
  const open = standings.filter((x) => x.needed)
  const stillOpen = standings.filter((x) => (x.later ? x.needed : x.clip.state !== 'clear'))
  const finishedLater = standings.filter((x) => x.later && !x.needed).length
  const total = progress.clips.length + (progress.more || 0)
  // Long sets start folded: the clips still open first, three of them.
  const shown = all ? standings : (stillOpen.length ? stillOpen : standings).slice(0, 3)
  const hidden = standings.length - shown.length
  const resume = (noticeId: string, list: ClipStanding[]): void => {
    setBusy(true)
    void carryOn(chatId, noticeId, accountId, list)
      .then((n) => { if (n <= 0) toast(...told(n)) })
      .catch(() => toast('Could not prepare the clips. Attach them yourself.', 'warn'))
      .finally(() => setBusy(false))
  }
  return (
    <section className="review-card my-2 animate-rise" data-open={stillOpen.length > 0 || undefined} aria-label="Native review checkpoint">
      <div className="flex flex-wrap items-start gap-x-2.5 gap-y-2">
        <Clapperboard aria-hidden className={cn('mt-px size-4 shrink-0', stillOpen.length ? 'text-warn' : 'text-ink-3')} strokeWidth={2} />
        <div className="min-w-0 flex-[1_1_240px]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold text-ink">Native review checkpoint</span>
            <span className="text-[12px] text-ink-3">{progress.reason ? STOP_REASONS[progress.reason] : ENDED[progress.ended]}</span>
          </div>
          <p className="mt-0.5 text-[12px] leading-snug text-ink-2">
            {total === 1 ? '1 clip' : `${total} clips`}
            {stillOpen.length ? ` · ${stillOpen.length} still open` : ' · nothing missing from what came back'}
            {finishedLater ? ` · ${finishedLater} finished in a later review` : ''}. Timestamps record delivery. Viewing, listening and sync remain unverified.
          </p>
        </div>
        {open.length > 1 && (
          <button type="button" className="review-resume review-resume-all" disabled={busy}
            aria-label={`Resume the ${open.length} open clips: puts the same files back in the message box, unapproved, for you to check`}
            onClick={() => resume(item.id, standings)}>
            <RotateCcw aria-hidden className="size-3" /> Resume the {open.length} open clips
          </button>
        )}
      </div>
      <ul className="review-clips">
        {shown.map((x) => <ClipRow key={x.clip.n} st={x} name={names.get(x.clip.n)} chatId={chatId} noticeId={item.id} by={accountId} all={standings} />)}
      </ul>
      {rest && (
        <div className="review-rest" data-review-rest>
          <span className="min-w-0 flex-[1_1_220px]">{rest.open} of the original {rest.total} clips still need review.</span>
          <button type="button" className="review-resume" disabled={busy}
            aria-label={`Resume the ${rest.open} clips still open in the earlier review: puts the same files back in the message box, in that review's order, unapproved`}
            onClick={() => resume(rest.id, standing(records, rest.id))}>
            <RotateCcw aria-hidden className="size-3" /> Resume {rest.open === 1 ? 'that clip' : `those ${rest.open} clips`}
          </button>
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-[26px] text-[12px]">
        {(hidden > 0 || all) && standings.length > 3 && (
          <button type="button" className="review-more" aria-expanded={all} onClick={() => setAll((a) => !a)}>
            <ChevronDown aria-hidden className={cn('size-3 transition-transform', all && 'rotate-180')} />
            {all ? 'Show fewer' : `Show all ${standings.length} clips`}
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
