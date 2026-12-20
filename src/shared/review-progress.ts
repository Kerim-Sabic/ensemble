// A native video review's checkpoint: what a full timeline review returned for each clip, kept on the receipt
// notice as typed, bounded numbers (src/main/providers/video-timeline.ts writes it, the transcript draws it), and
// the message that picks clips up again from there. Numbers, counts, fixed states, the clip's place in that
// review's selection, and a link to where the clip came from in this chat (the person's own message row, the
// attachment's place in it, and a one-way fingerprint of the file): never a path, a file name, a source reference,
// a cursor or anything a model wrote. Nothing here sends or approves anything: files the engine verifies are put
// back in the message box unapproved (Hub.resumeClips), and the person approves them again for that message.

/** Where a clip came from: the person's message in this chat and the attachment's place in it, with a fingerprint of the file then. */
export interface ClipSource {
  item: string
  index: number
  /** sha-256 of the file's path, size and modified time (clipIdentity): an edited, moved or replaced file no longer matches. */
  id: string
}

/** Where a resumed review was asked to start each stream: the person's Resume action, sent with that message. */
export interface ClipStart {
  picture?: number
  sound?: number
}

/** In memory only, for one turn: an approved full timeline clip, where it came from and any resume start. Never persisted. */
export interface NativeClip {
  path: string
  source?: ClipSource
  start?: ClipStart
}

/** One stream of one clip, as returned. Times are media seconds, from labels paired with returned media. */
export interface StreamProgress {
  /** Pictures or audio blocks returned. */
  count: number
  /** Some records were shortened: the count is a lower bound. */
  atLeast?: boolean
  /** No count could be read at all. */
  unknown?: boolean
  /** The latest label returned with media (a frame's time, or where an audio block ends). */
  through?: number
  /** Where this review was asked to start (a resume the person sent): nothing before it is in this record. */
  began?: number
  /** The first stretch (from 0, or from where it was asked to start) that nothing returned accounts for. */
  gap?: [number, number]
  /** From here on, what came back had no timing labels (or its record was shortened): it cannot be placed. */
  unconfirmedFrom?: number
  /** Where the stream ends, from the file's own timing (probed locally), when known. */
  end?: number
}

export interface ClipProgress {
  /** Its place in that review's full timeline selection, from 1. Not a file, and not a slot in any later message. */
  n: number
  /**
   * open: something is still to come back or cannot be confirmed (a gap, pending pages, missing sound, no labels);
   * clear: pictures and sound came back with labels and nothing is missing (still not proof of continuous playback);
   * empty: nothing came back; unknown: the counts could not be read.
   */
  state: 'open' | 'clear' | 'empty' | 'unknown'
  duration?: number
  fps?: number
  frames?: number
  picture: StreamProgress
  /** track: 'none' when the file has no audio track (not the same as sound that did not come back). */
  sound: StreamProgress & { track?: 'none' }
  /** Windows with more pages to come, as requested ranges (never a cursor). */
  pending: [number, number][]
  /** More pending windows than are listed. */
  pendingMore?: number
  /** Some tool records were shortened. */
  shortened?: boolean
  /** Where the clip came from in this chat, when the engine recorded it. */
  source?: ClipSource
}

export interface ReviewProgress {
  v: 1
  clips: ClipProgress[]
  /** Clips beyond those listed (the list is bounded). */
  more?: number
  /** How the reply ended: done, stopped by the person, review paused by a limit, an error, or the app closed. */
  ended: 'done' | 'stopped' | 'paused' | 'error' | 'closed'
}

export const REVIEW_CLIPS_MAX = 32
const PENDING_MAX = 4
/** How far before a gap a resumed stream starts, so picture and sound can be matched across the join. */
export const RESUME_OVERLAP = 0.5

const ms = (s: number): number => Math.round(s * 1000) / 1000
const num = (v: unknown, max = 1e6): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? ms(v) : undefined)
const pair = (v: unknown): [number, number] | undefined => {
  if (!Array.isArray(v) || v.length !== 2) return
  const a = num(v[0])
  const b = num(v[1])
  return a !== undefined && b !== undefined && b >= a ? [a, b] : undefined
}
const flag = (v: unknown): true | undefined => (v === true ? true : undefined)
const ENDED = ['done', 'stopped', 'paused', 'error', 'closed'] as const
const STATES = ['open', 'clear', 'empty', 'unknown'] as const

/** A row id as the app makes them, a small index and a hex fingerprint: anything else is not a source. */
export function clipSource(v: unknown): ClipSource | undefined {
  if (!v || typeof v !== 'object') return
  const o = v as Record<string, unknown>
  if (typeof o.item !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(o.item)) return
  if (typeof o.index !== 'number' || !Number.isInteger(o.index) || o.index < 0 || o.index > 63) return
  if (typeof o.id !== 'string' || !/^[0-9a-f]{32}$/.test(o.id)) return
  return { item: o.item, index: o.index, id: o.id }
}

/** A resume start, checked: seconds within a day's length. */
export function clipStart(v: unknown): ClipStart | undefined {
  if (!v || typeof v !== 'object') return
  const o = v as Record<string, unknown>
  const picture = num(o.picture, 86400)
  const sound = num(o.sound, 86400)
  return picture === undefined && sound === undefined ? undefined : { ...(picture !== undefined ? { picture } : {}), ...(sound !== undefined ? { sound } : {}) }
}

function stream(v: unknown): StreamProgress {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out: StreamProgress = { count: Math.floor(num(o.count, 1e7) ?? 0) }
  if (flag(o.atLeast)) out.atLeast = true
  if (flag(o.unknown)) out.unknown = true
  for (const k of ['through', 'began', 'unconfirmedFrom', 'end'] as const) {
    const x = num(o[k])
    if (x !== undefined) out[k] = x
  }
  const gap = pair(o.gap)
  if (gap) out.gap = gap
  return out
}

/**
 * A checkpoint as stored on a notice, checked field by field: what comes back from disk is not trusted. Anything
 * that is not a bounded number, a known state or a well-formed source is dropped; nothing else is ever read.
 */
export function reviewProgress(v: unknown): ReviewProgress | undefined {
  if (!v || typeof v !== 'object') return
  const o = v as Record<string, unknown>
  if (o.v !== 1 || !Array.isArray(o.clips)) return
  const ended = ENDED.find((e) => e === o.ended) ?? 'done'
  const clips: ClipProgress[] = []
  const seen = new Set<number>()
  for (const raw of o.clips.slice(0, REVIEW_CLIPS_MAX)) {
    if (!raw || typeof raw !== 'object') continue
    const c = raw as Record<string, unknown>
    const n = num(c.n, 9999)
    if (n === undefined || !Number.isInteger(n) || n < 1 || seen.has(n)) continue
    const state = STATES.find((s) => s === c.state)
    if (!state) continue
    seen.add(n)
    const clip: ClipProgress = { n, state, picture: stream(c.picture), sound: stream(c.sound), pending: [] }
    if ((c.sound as Record<string, unknown> | undefined)?.track === 'none') clip.sound.track = 'none'
    for (const k of ['duration', 'fps', 'frames'] as const) {
      const x = num(c[k], k === 'frames' ? 1e8 : 1e6)
      if (x !== undefined) clip[k] = x
    }
    if (Array.isArray(c.pending)) for (const p of c.pending.slice(0, 64)) {
      const r = pair(p)
      if (r && clip.pending.length < PENDING_MAX) clip.pending.push(r)
    }
    const more = num(c.pendingMore, 1e5)
    if (more) clip.pendingMore = Math.floor(more)
    if (flag(c.shortened)) clip.shortened = true
    const source = clipSource(c.source)
    if (source) clip.source = source
    clips.push(clip)
  }
  if (!clips.length) return
  const more = num(o.more, 1e5)
  return { v: 1, clips, ended, ...(more ? { more: Math.floor(more) } : {}) }
}

/** Builds one clip's entry, bounded (video-timeline.ts). */
export function clipProgress(c: Omit<ClipProgress, 'pending' | 'pendingMore'> & { pending: [number, number][] }): ClipProgress {
  const pending = [...c.pending].sort((a, b) => a[0] - b[0])
  const out: ClipProgress = { ...c, pending: pending.slice(0, PENDING_MAX) }
  if (pending.length > PENDING_MAX) out.pendingMore = pending.length - PENDING_MAX
  return reviewProgress({ v: 1, clips: [out], ended: 'done' })?.clips[0] ?? { n: c.n, state: 'unknown', picture: { count: 0 }, sound: { count: 0 }, pending: [] }
}

// ───────────── picking clips up again ─────────────

export interface ResumeStream {
  /** Start here (a little before the first gap, for matching across the join), or nothing to do. */
  from?: number
  to?: number
  /** Why, in fixed words. */
  why: 'gap' | 'pending' | 'unconfirmed' | 'nothing-returned' | 'unknown' | 'no-track' | 'clear'
  /** The latest label returned before, for the person and the model; never a claim that what came before was seen. */
  through?: number
  /** The earlier review was itself a resume that started here. */
  began?: number
}

export interface ResumePlan {
  n: number
  picture: ResumeStream
  sound: ResumeStream
  /** Anything to resume at all. */
  needed: boolean
}

const down = (s: number): number => Math.max(0, Math.floor((s + 1e-9) * 10) / 10)

function plan(s: StreamProgress, pending: [number, number][], end: number | undefined, kind: 'picture' | 'sound', clip: ClipProgress): ResumeStream {
  if (kind === 'sound' && clip.sound.track === 'none') return { why: 'no-track' }
  const base = { through: s.through, began: s.began, to: end }
  const firstPending = pending[0]?.[0]
  if (s.unknown || (clip.state === 'unknown' && !s.count)) return { ...base, why: 'unknown', from: down(firstPending ?? s.began ?? 0) }
  if (!s.count) return { ...base, why: 'nothing-returned', from: down(s.began ?? 0) }
  // The first place nothing accounts for: a gap, or where what came back can no longer be placed by its labels.
  // Pages still to come inside a window are after its returned labels, so the gap is where they start.
  const at = [s.gap?.[0], s.unconfirmedFrom].filter((x): x is number => x !== undefined)
  if (at.length) {
    const first = Math.min(...at)
    const why = s.unconfirmedFrom === first && (!s.gap || s.gap[0] > first) ? 'unconfirmed'
      : pending.some(([a, b]) => first >= a && first < b) ? 'pending' : 'gap'
    return { ...base, why, from: down(first - (why === 'unconfirmed' ? 0 : RESUME_OVERLAP)) }
  }
  if (firstPending !== undefined) return { ...base, why: 'pending', from: down(firstPending) }
  return { ...base, why: 'clear' }
}

/** Where each stream of one clip picks up again, from its checkpoint alone. */
export function resumePlan(c: ClipProgress): ResumePlan {
  const picture = plan(c.picture, c.pending, c.picture.end ?? c.duration, 'picture', c)
  const sound = plan(c.sound, c.pending, c.sound.end ?? c.duration, 'sound', c)
  return { n: c.n, picture, sound, needed: picture.from !== undefined || sound.from !== undefined }
}

/** The starts the person's Resume action sends with the message, so the next receipt counts from there. */
export function resumeStart(p: ResumePlan): ClipStart | undefined {
  return clipStart({ picture: p.picture.from, sound: p.sound.from })
}

const t = (s: number): string => `${Number(s.toFixed(3))}s`

function streamLine(name: 'Pictures' | 'Sound', s: ResumeStream, fps?: number): string {
  const to = s.to !== undefined ? ` through the end at ${t(s.to)}` : ' through the end'
  const began = s.began !== undefined ? ` That review was itself resumed at ${t(s.began)}.` : ''
  const what = name === 'Sound' ? 'sound' : 'pictures'
  switch (s.why) {
    case 'no-track':
      return `${name}: the file has no audio track.`
    case 'clear':
      return `${name}: the earlier record shows no gap${s.through !== undefined ? ` (labels through ${t(s.through)})` : ''}. Ask for ${what} only around the restart, to match the two.${began}`
    case 'unknown':
      return `${name}: the earlier record could not be read in full, so it cannot say where ${what} stopped. Start at ${t(s.from ?? 0)}${to}.`
    case 'nothing-returned':
      return `${name}: nothing came back earlier. Start at ${t(s.from ?? 0)}${to}.`
    case 'unconfirmed':
      return `${name}: from ${t(s.from ?? 0)} on, what came back earlier had no timing labels, so it cannot be confirmed. Start at ${t(s.from ?? 0)}${to}.${began}`
    default:
      return `${name}: the earlier record has ${name === 'Sound' ? 'sound labels' : `${fps ? `${Number(fps.toFixed(3))} fps ` : ''}picture labels`}${s.through !== undefined ? ` through ${t(s.through)}` : ''}${s.why === 'pending' ? ' and pages still to come' : ''}. Start at ${t(s.from ?? 0)}${to}.${began}`
  }
}

const CLOSING = `The ${RESUME_OVERLAP}s before each restart is only there to match picture and sound across the join. Nothing before those times counts as reviewed because of this message. Keep pictures and sound apart, and tell me the last time you actually received for each.`

/**
 * The message that picks one clip up again: fixed words and the checkpoint's numbers only, for the person to read,
 * change and send with the clip attached and approved again. It never says the earlier parts were seen.
 */
export function resumeDraft(c: ClipProgress): string {
  const p = resumePlan(c)
  const length = c.duration !== undefined ? `, ${t(c.duration)} long` : ''
  return [
    `Resume the full timeline review of the clip attached to this message (clip ${c.n} of my earlier review${length}), with sound.`,
    streamLine('Pictures', p.picture, c.fps),
    streamLine('Sound', p.sound),
    CLOSING,
  ].join('\n')
}

/** The same for several clips, attached in this order: one short block for each. */
export function resumeDraftMany(clips: ClipProgress[]): string {
  if (clips.length === 1) return resumeDraft(clips[0])
  const blocks = clips.map((c, i) => {
    const p = resumePlan(c)
    const length = c.duration !== undefined ? `, ${t(c.duration)}` : ''
    return [`Attached clip ${i + 1} (clip ${c.n} of my earlier review${length}):`, streamLine('Pictures', p.picture, c.fps), streamLine('Sound', p.sound)].join('\n')
  })
  return [
    `Resume the full timeline review of the ${clips.length} clips attached to this message, one at a time, in the order attached, with sound. They are clips ${clips.map((c) => c.n).join(', ')} of my earlier review.`,
    ...blocks,
    CLOSING,
  ].join('\n\n')
}
