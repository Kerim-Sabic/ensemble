import { earlierJoin, missingWindows, reachesEnd, spanList, type MediaSpan } from './media-intervals'

// A native video review's checkpoint: what a full timeline review returned for each clip, kept on the receipt
// notice as typed, bounded numbers (src/main/providers/video-timeline.ts writes it, the transcript draws it), and
// what picks clips up again from there. Numbers, counts, fixed states, the clip's place in that review's selection,
// and a link to where the clip came from in this chat (the person's own message row, the attachment's place in it,
// and a one-way fingerprint of the file): never a path, a file name, a source reference, a cursor or anything a
// model wrote. Nothing here sends or approves anything: files the engine verifies are put back in the message box
// unapproved (Hub.resumeClips), and the person approves them again for that message. Where a clip restarts is never
// taken from the window: the engine finds the same unchanged file's own record when the message is sent
// (Hub.timelineClips) and counts what came back across both reviews.

/** Where a clip came from: the person's message in this chat and the attachment's place in it, with a fingerprint of the file then. */
export interface ClipSource {
  item: string
  index: number
  /** A bounded fingerprint of the file's path, identity, timestamps, length and sample bytes. */
  id: string
}

/**
 * What the app's own record already holds for a clip approved again: how far from the start of each stream labelled
 * media accounts for it without a gap, from the latest review of this same unchanged file in this chat with this
 * account. Worked out by the engine when the message is sent, never by the window.
 */
export interface ClipEarlier {
  edgeLabels?: true
  /** Preserve the source clock when a second probe of this same file fails. */
  pictureStart?: number
  soundStart?: number
  pictureIndexed?: true
  picture?: number
  sound?: number
  pictureAfter?: MediaSpan[]
  soundAfter?: MediaSpan[]
}

/** In memory only, for one turn: an approved full timeline clip, where it came from and what is already on record for it. Never persisted. */
export interface NativeClip {
  path: string
  source?: ClipSource
  earlier?: ClipEarlier
  /** The main process derives this from the request. A new pass never inherits coverage. */
  resume?: boolean
  /**
   * No record applies, and the model is told so in case the person's words ask to resume: the file 'changed' since
   * its earlier review here, or that review was with another account ('elsewhere') and nothing of it reached this one.
   */
  fresh?: 'changed' | 'elsewhere' | 'again'
}

export function resumesReview(text: string): boolean {
  const request = text.replaceAll('’', "'")
  if (/\b(?:do not|don't|never|no|without)\s+(?:resume|resuming|continue|continuing|reuse|carry)\b|\b(?:from (?:scratch|zero|the (?:start|beginning))|start (?:it |them )?(?:over|again)|fresh (?:pass|review)|(?:whole|full|entire) (?:clip|video|review|timeline)s? again|ispočetka)\b/i.test(request)) return false
  return /\b(?:resume|resuming|continue|continuing|go on|pick (?:it |them )?up|where (?:we|you|it|they) (?:stopped|paused|left off)|(?:missing|remaining|unfinished|pending) (?:audio|sound|frames?|picture|clips?|footage|gaps?|windows?|sections?)|(?:fill|close|check|finish) (?:in )?(?:the |any )?(?:gaps?|remainder)|nastavi|preostale)\b/i.test(request)
}

/** One stream of one clip, as returned. Times are media seconds, from labels paired with returned media. */
export interface StreamProgress {
  /** Pictures or audio blocks returned in this reply. */
  count: number
  /** File time of the first playable unit. Never derived from a provider response. */
  start?: number
  /** Picture intervals use source packet timestamps, without CFR rounding tolerance. */
  indexed?: true
  /** Current reply only. Requests and returns are distinct from cumulative coverage. */
  requested?: MediaSpan[]
  delivered?: MediaSpan[]
  requestedMore?: true
  deliveredMore?: true
  /** The request did not specify an explicit window or list of streams. */
  requestUnknown?: true
  /** Some records were shortened: the count is a lower bound. */
  atLeast?: boolean
  /** No count could be read at all. */
  unknown?: boolean
  /** The latest label returned with media (a frame's time, or where an audio block ends). */
  through?: number
  /** Labels from the start through here came back in an earlier review of this same file in this chat, not in this reply. */
  carried?: number
  /** Labels account for the stream from its start through here without a gap, counting what was carried in. */
  covered?: number
  /** Additional timed intervals after a hole. Requests and counts cannot add to this list. */
  after?: MediaSpan[]
  /** A record made before the engine carried coverage: it was asked to start here, and its gap counts from here. */
  began?: number
  /** The first stretch that nothing returned (or carried in) accounts for. */
  gap?: [number, number]
  /** From here on, what came back had no timing labels (or its record was shortened or unreadable): it cannot be placed. */
  unconfirmedFrom?: number
  /** Where the stream ends, from the file's own timing (probed locally), when known. */
  end?: number
}

export interface ClipProgress {
  /** Its place in that review's full timeline selection, from 1. Not a file, and not a slot in any later message. */
  n: number
  /**
   * open: something is still to come back or cannot be confirmed (a gap, missing sound, no labels);
   * clear: pictures and sound are accounted for by labels to the end of each (still not proof of continuous playback);
   * empty: nothing came back in this reply; unknown: the counts could not be read.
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
  /** Complete pairs retained on at least one edge of a shortened record.
   * Controls rounding of the suggested join only. Never confers access. */
  edgeLabels?: true
  /** Where the clip came from in this chat, when the engine recorded it. */
  source?: ClipSource
}

/** A transient label from the most recent accepted page. No path, handle or media. */
export interface ReviewActivity {
  clip: number
  total: number
  pages: number
  picture?: number
  sound?: number
  silent?: boolean
  shortened?: boolean
}

export interface ReviewProgress {
  v: 1
  clips: ClipProgress[]
  /** Clips beyond those listed (the list is bounded). */
  more?: number
  /** How the reply ended: done, stopped by the person, review paused by a limit, an error, or the app closed. */
  ended: 'done' | 'stopped' | 'paused' | 'error' | 'closed'
  reason?: keyof typeof STOP_REASONS
}

/** Fixed text only. Provider errors, handles and paths never enter the record. */
export const STOP_REASONS = {
  pages: 'Page limit reached',
  calls: 'Call limit reached',
  quota: 'Provider rate limit reached',
  repeat: 'Provider repeated a page',
  stalled: 'No new media arrived',
  window: 'Repeated requests for one window',
  changed: 'The approved file changed',
  offline: 'Media permission withdrawn',
} as const

export const REVIEW_CLIPS_MAX = 32
const PENDING_MAX = 4
/** How far before a gap a resumed stream starts, so picture and sound can be matched across the join. */
export const RESUME_OVERLAP = 0.5

const ms = (s: number): number => Math.round(s * 1000) / 1000
const num = (v: unknown, max = 1e6): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? ms(v) : undefined)
const pair = (v: unknown): [number, number] | undefined => {
  if (!Array.isArray(v) || v.length !== 2) return
  const a = exactTime(v[0])
  const b = exactTime(v[1])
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

/** What is on record for a clip, checked: seconds within a day's length, and only when there is something. */
export function clipEarlier(v: unknown): ClipEarlier | undefined {
  if (!v || typeof v !== 'object') return
  const o = v as Record<string, unknown>
  const picture = exactTime(o.picture)
  const sound = exactTime(o.sound)
  const pictureStart = exactTime(o.pictureStart)
  const soundStart = exactTime(o.soundStart)
  const pictureAfter = spanList(o.pictureAfter)
  const soundAfter = spanList(o.soundAfter)
  return !picture && !sound && !pictureAfter && !soundAfter ? undefined : {
    ...(flag(o.edgeLabels) ? { edgeLabels: true } : {}),
    ...(pictureStart ? { pictureStart } : {}), ...(soundStart ? { soundStart } : {}),
    ...(flag(o.pictureIndexed) ? { pictureIndexed: true } : {}),
    ...(picture ? { picture } : {}), ...(sound ? { sound } : {}),
    ...(pictureAfter ? { pictureAfter } : {}), ...(soundAfter ? { soundAfter } : {}),
  }
}

function exactTime(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 86400 ? Math.round(v*1e6)/1e6 : undefined
}

function stream(v: unknown): StreamProgress {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out: StreamProgress = { count: Math.floor(num(o.count, 1e7) ?? 0) }
  if (flag(o.atLeast)) out.atLeast = true
  if (flag(o.unknown)) out.unknown = true
  for (const k of ['through', 'carried', 'covered', 'began', 'unconfirmedFrom', 'end'] as const) {
    const x = exactTime(o[k])
    if (x !== undefined) out[k] = x
  }
  const start = exactTime(o.start)
  if (start && (out.end === undefined || start < out.end)) out.start = start
  const requested = spanList(o.requested)
  if (requested) out.requested = requested
  const delivered = spanList(o.delivered)
  if (delivered && out.count) out.delivered = delivered
  for (const k of ['requestedMore', 'deliveredMore', 'requestUnknown', 'indexed'] as const) {
    if (flag(o[k])) out[k] = true
  }
  const after = spanList(o.after)
  if (after) out.after = after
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
    if (flag(c.edgeLabels)) clip.edgeLabels = true
    const source = clipSource(c.source)
    if (source) clip.source = source
    clips.push(clip)
  }
  if (!clips.length) return
  const more = num(o.more, 1e5)
  const reason = typeof o.reason === 'string' && Object.hasOwn(STOP_REASONS, o.reason) ? o.reason as ReviewProgress['reason'] : undefined
  return { v: 1, clips, ended, ...(reason ? { reason } : {}), ...(more ? { more: Math.floor(more) } : {}) }
}

/** Builds one clip's entry, bounded (video-timeline.ts). */
export function clipProgress(c: Omit<ClipProgress, 'pending' | 'pendingMore'> & { pending: [number, number][] }): ClipProgress {
  const pending = [...c.pending].sort((a, b) => a[0] - b[0])
  const out: ClipProgress = { ...c, pending: pending.slice(0, PENDING_MAX) }
  if (pending.length > PENDING_MAX) out.pendingMore = pending.length - PENDING_MAX
  return reviewProgress({ v: 1, clips: [out], ended: 'done' })?.clips[0] ?? { n: c.n, state: 'unknown', picture: { count: 0 }, sound: { count: 0 }, pending: [] }
}

// ───────────── picking clips up again ─────────────

/**
 * How far from its start labelled media accounts for a stream without a gap, counting what an earlier review
 * carried in: where it is picked up again, and what a later review of the same file may count. 0 when nothing can
 * be placed: nothing came back, or no claim can be made (a file whose length was never read, a shortened record with
 * no place given). Unreadable counts leave only what was carried in.
 */
export function coveredThrough(c: ClipProgress, kind: 'picture' | 'sound'): number {
  const s = c[kind]
  if (kind === 'sound' && c.sound.track === 'none') return 0
  if (!s.count && !s.carried) return 0
  let at = s.covered
  // A record without it (made before coverage was carried): where its first gap starts, or its end when it has none
  // and its counts are exact. A lower-bound count with no gap given says nothing about where it stopped.
  if (at === undefined) at = s.began || c.state !== 'clear' ? 0 : s.gap ? s.gap[0] : s.end ?? 0
  if (s.unconfirmedFrom !== undefined) at = Math.min(at, s.unconfirmedFrom)
  return Math.max(0, at)
}

export interface ResumeStream {
  /** Start here (a little before the first gap, for matching across the join), or nothing to do. */
  from?: number
  to?: number
  /** Why, in fixed words. */
  why: 'gap' | 'pending' | 'unconfirmed' | 'nothing-returned' | 'unknown' | 'no-track' | 'clear'
  /** The latest label returned, for the person; never a claim that what came before was seen. */
  through?: number
  /** How far labels account for it from the start. */
  covered?: number
}

export interface ResumePlan {
  n: number
  picture: ResumeStream
  sound: ResumeStream
  /** Anything to resume at all. */
  needed: boolean
}

function plan(c: ClipProgress, kind: 'picture' | 'sound'): ResumeStream {
  const s = c[kind]
  if (kind === 'sound' && c.sound.track === 'none') return { why: 'no-track' }
  const end = s.end ?? c.duration
  const at = coveredThrough(c, kind)
  const start = s.start ?? 0
  const from = Math.max(start, earlierJoin(at - RESUME_OVERLAP, c.edgeLabels))
  const base = { through: s.through, to: end, covered: at }
  const nothing = !s.count && !s.carried
  if (s.unknown || (c.state === 'unknown' && nothing)) return { ...base, why: 'unknown', from }
  if (nothing) return { ...base, why: 'nothing-returned', from: start }
  if (reachesEnd(s.indexed ? 'presentation' : kind, at, end)) return { ...base, why: 'clear' }
  // Always a little before where the labels stop, so picture and sound can be matched across the join: the same
  // rule the engine tells the model (video-timeline.ts). `why` says what is known about the rest.
  const edge = Math.max(at, start)
  const loose = s.unconfirmedFrom !== undefined && s.unconfirmedFrom <= edge + 0.001
  const why = loose ? 'unconfirmed' : end === undefined ? 'unknown' : c.pending.some(([a, b]) => edge >= a - 0.001 && edge < b) ? 'pending' : 'gap'
  return { ...base, why, from }
}

/** Where each stream of one clip picks up again, from its checkpoint alone. */
export function resumePlan(c: ClipProgress): ResumePlan {
  const picture = plan(c, 'picture')
  const sound = plan(c, 'sound')
  return { n: c.n, picture, sound, needed: picture.from !== undefined || sound.from !== undefined }
}

/** Exact times not accounted for by the saved labels. A proposed restart
 * adds overlap, so it cannot double as the list of unconfirmed times. */
export function unconfirmedWindows(c: ClipProgress, kind: 'picture' | 'sound'): MediaSpan[] {
  const stream = c[kind]
  const end = stream.end ?? c.duration
  if (!end || (kind === 'sound' && c.sound.track === 'none')) return []
  const clock = stream.indexed ? 'presentation' : kind
  const result: MediaSpan[] = []
  let at = Math.max(stream.start ?? 0, coveredThrough(c, kind))
  for (const [a, b] of stream.after ?? []) {
    if (a >= end) break
    if (a > at) result.push([at, a])
    at = Math.max(at, b)
  }
  if (at < end && !reachesEnd(clock, at, end)) result.push([at, end])
  return result
}

/** Same decision as the adapter uses when composing gap instructions for an explicit resume. */
export function restartWindows(c: ClipProgress): { picture: MediaSpan[]; sound: MediaSpan[] } {
  const missing = (kind: 'picture'|'sound') => {
    const end = c[kind].end ?? c.duration
    const at = coveredThrough(c,kind)
    return reachesEnd(c[kind].indexed ? 'presentation' : kind, at, end) ? [] : missingWindows(at, c[kind].after, end ?? 0, RESUME_OVERLAP, c.edgeLabels, c[kind].start)
  }
  return { picture: missing('picture'), sound: c.sound.track === 'none' ? [] : missing('sound') }
}

/**
 * The message that picks clips up again, for the person to read, change and send with the clips attached and approved
 * again: plain words only. It carries no time, name, number or count of its own, so nothing in it can go stale or
 * disagree with the files, whichever of them are kept in the box: the engine tells the model each attached file's own
 * record when the message is sent. It asks for a native review in so many words, so the box says plainly when no clip
 * is approved for one.
 */
export function resumeWords(clips: number): string {
  const what = clips <= 1 ? 'the attached clip, full timeline with sound, from where it stopped' : 'the attached clips, full timeline with sound, in the order attached, each from where it stopped'
  return `Resume the native review of ${what}. Match picture and sound by timestamp. Report the last time you received for each track and any gaps.`
}

/**
 * The message for clips put back from a receipt made before checkpoints: that record cannot say which file was which
 * or where each stopped, so the words ask for each clip from its start and say why.
 */
export function olderWords(clips: number): string {
  const what = clips <= 1 ? 'the attached clip natively again, full timeline with sound, from its start' : 'the attached clips natively again, full timeline with sound, in the order attached, each from its start'
  return `Review ${what}. The earlier record does not say which file was which or where each one stopped. Match picture and sound by timestamp. Report the last time you received for each track and any gaps.`
}

// ───────────── where a file stands now, across the checkpoints of one chat ─────────────

/** One checkpoint notice of a chat: its row, when, and whose transcript it is in. */
export interface ReviewRecord {
  id: string
  ts: number
  /** The account whose transcript holds it. */
  by: string
  progress: ReviewProgress
}

export interface ClipStanding {
  /** The clip as its own checkpoint has it. */
  clip: ClipProgress
  /** The same unchanged file's latest record: this one, or a later one in the chat. */
  latest: ClipProgress
  /** The later checkpoint holding `latest`, when there is one. */
  later?: string
  /** Something is still to be picked up, by the latest record. */
  needed: boolean
}

const before = (a: ReviewRecord, b: ReviewRecord, order: ReviewRecord[]): boolean => (a.ts !== b.ts ? a.ts < b.ts : order.indexOf(a) < order.indexOf(b))

/**
 * Where each clip of one checkpoint stands now. A later checkpoint in the same chat that holds the same unchanged file
 * (the same fingerprint, once) takes over: from the same account always, since its record carries the earlier one;
 * from another account only when it has the whole clip, since nothing partial reaches a different account. So a clip
 * finished since is not offered again, and one picked up part way restarts from where its latest record stops.
 */
export function standing(records: ReviewRecord[], noticeId: string): ClipStanding[] {
  const rec = records.find((r) => r.id === noticeId)
  if (!rec) return []
  const later = records.filter((r) => r !== rec && before(rec, r, records)).sort((a, b) => (before(a, b, records) ? 1 : -1))
  return rec.progress.clips.map((clip) => {
    const id = clip.source?.id
    if (id) for (const r of later) {
      const same = r.progress.clips.filter((x) => x.source?.id === id)
      if (same.length !== 1) continue
      if (r.by !== rec.by && same[0].state !== 'clear') continue
      return { clip, latest: same[0], later: r.id, needed: resumePlan(same[0]).needed }
    }
    return { clip, latest: clip, needed: resumePlan(clip).needed }
  })
}

/**
 * The review a checkpoint continues, when clips of it other than this checkpoint's own are still open: the oldest
 * earlier checkpoint of the same account that shares a file with it. So the newest card can offer the rest.
 */
export function unfinishedBefore(records: ReviewRecord[], noticeId: string): { id: string; open: number; total: number } | undefined {
  const rec = records.find((r) => r.id === noticeId)
  if (!rec) return
  const mine = new Set(rec.progress.clips.flatMap((c) => (c.source ? [c.source.id] : [])))
  if (!mine.size) return
  const root = records.filter((r) => r !== rec && r.by === rec.by && before(r, rec, records)).sort((a, b) => (before(a, b, records) ? -1 : 1))
    .find((r) => r.progress.clips.some((c) => c.source && mine.has(c.source.id)))
  if (!root) return
  const open = standing(records, root.id).filter((s) => s.needed)
  return open.some((s) => s.later !== rec.id) ? { id: root.id, open: open.length, total: root.progress.clips.length + (root.progress.more || 0) } : undefined
}

/**
 * The native review still open in a chat, going by its newest checkpoint: the checkpoint to resume from (the review it
 * continues, when clips of that one are open too), whose transcript holds it, and how many clips are open. For Work.
 */
export function openReview(records: ReviewRecord[]): { id: string; by: string; ts: number; open: number } | undefined {
  const last = records[records.length - 1]
  if (!last) return
  const rest = unfinishedBefore(records, last.id)
  const root = (rest && records.find((r) => r.id === rest.id)) || last
  const open = rest ? rest.open : standing(records, last.id).filter((s) => s.needed).length
  return open ? { id: root.id, by: root.by, ts: last.ts, open } : undefined
}

// ───────────── receipts from before checkpoints (7.0.8) ─────────────

/** What a 7.0.8 receipt's words say, and nothing more: how many clips it lists and how many of them with nothing missing. */
export interface OlderReceipt {
  clips: number
  /** Listed with pictures and sound and nothing missing. Which files they were is not in the record. */
  complete: number
}

/**
 * Reads the receipt text 7.0.8 left ("Native video returned …" and one line per clip). It never named a file, kept
 * no link to the message and no fingerprint, so it cannot say which clip is which file or whether a file changed:
 * only these two counts are taken from it.
 */
export function olderReceipt(text: unknown): OlderReceipt | undefined {
  if (typeof text !== 'string' || text.length > 20000 || !/^Native video returned (?:incomplete results|media)\. Counts do not confirm continuous playback\.\n/.test(text)) return
  const lines = text.split('\n').slice(1).filter((l) => l.trim()).slice(0, 64)
  if (!lines.length) return
  const complete = lines.filter((l) => /^(?:Clip \d+ · )?\d+ frames · (?:\d+ audio blocks|no audio track)$/.test(l.trim()) && !/^(?:Clip \d+ · )?0 frames/.test(l.trim())).length
  return { clips: lines.length, complete }
}
