import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { nativeClip, VIDEO_BOUNDS } from '@shared/astra'
import { probeTimeline, type TimelineFacts } from '../film-scan'
import { REPLY_PAGES, timelineBudget } from '@shared/review-estimate'
export { timelineBudget } from '@shared/review-estimate'
import { mediaRecord, type MediaRecord } from './codex-media'
import { localFilePath } from '@shared/clip-readiness'
import { earlierJoin, islands, missingWindows, rangeSummary, reachesEnd, tolerance, type MediaClock, type MediaSpan } from '@shared/media-intervals'
import { type ReviewActivity, clipEarlier, clipProgress, clipSource, RESUME_OVERLAP, REVIEW_CLIPS_MAX, type ClipEarlier, type ClipSource, type NativeClip, type ReviewProgress, type StreamProgress } from '@shared/review-progress'

type Fields = Record<string, unknown>
type Block = { type: string; data?: string; text?: string }
type Clip = {
  facts?: TimelineFacts
  n: number
  pages: number
  images: number
  sound: number
  partialImages?: boolean
  partialSound?: boolean
  shortened?: boolean
  unknown?: boolean
  frameAt?: number
  audioEnd?: number
  stalled: number
  pending: Map<string, { cursor: string; range?: string; span?: [number, number] }>
  seen: Set<string>
  pictures: [number, number][]
  audio: [number, number][]
  requested: { picture: MediaSpan[]; sound: MediaSpan[]; unknown?: true }
  timedPictures: MediaSpan[]
  timedAudio: MediaSpan[]
  edgeLabels?: true
  /** Highest actual label per request, to distinguish advancing pages from identical retries. */
  limits: Map<string, { picture: number; sound: number }>
  /** Where what came back stops being placed by labels (no labels, or a shortened record), per stream. */
  loosePictures?: number
  looseSound?: number
  /** The person's message and attachment it came from, and what the app's record already holds for this same file (NativeClip). */
  source?: ClipSource
  earlier?: ClipEarlier
  fresh?: NativeClip['fresh']
}

// Only the adapter sees source handles and cursors. Do not retain them or copy any provider text into the UI.
const key = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const fileKey = (file: string) => key(process.platform === 'win32' ? path.normalize(file).toLowerCase() : path.normalize(file))

/**
 * Replacing a file can preserve its length and modification time. Compare full-resolution
 * metadata and sample up to 12 KiB through the same descriptor. This is stale-file
 * detection, not a whole-file integrity proof. Only the digest belongs in the checkpoint.
 */
export function clipIdentity(file: string): string | undefined {
  if (!localFilePath(file)) return
  let fd: number | undefined
  try {
    if (!fs.statSync(file).isFile()) return
    fd = fs.openSync(file, 'r')
    const st = fs.fstatSync(fd, { bigint: true })
    const size = Number(st.size)
    if (!st.isFile() || !Number.isSafeInteger(size) || size <= 0) return
    const digest = createHash('sha256').update(JSON.stringify([fileKey(file), size, ...[st.dev, st.ino, st.birthtimeNs, st.mtimeNs, st.ctimeNs].map(String)]))
    const bytes = Buffer.allocUnsafe(Math.min(size, 4096))
    if (bytes.length) {
      const last = size - bytes.length
      for (const at of new Set([0, Math.floor(last / 2), last])) {
        if (fs.readSync(fd, bytes, 0, bytes.length, at) !== bytes.length) return
        digest.update(bytes)
      }
    }
    const end = fs.fstatSync(fd, { bigint: true })
    if (end.size !== st.size || end.ctimeNs !== st.ctimeNs || end.mtimeNs !== st.mtimeNs) return
    return digest.digest('hex').slice(0, 32)
  } catch {
    return undefined
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd) } catch { /* a failed media read is handled above */ }
  }
}

/** These stamps live only on the human turn. Quick reviews and files beyond the
 * checkpoint limit require the same fresh approval as indexed timeline clips. */
export interface NativeSource { path: string; id: string }

export function bindVideoSources(files: readonly { path: string }[]): NativeSource[] | undefined {
  const sources: NativeSource[] = []
  for (const file of new Set(files.map(f => f.path))) {
    const id = nativeClip(file) && clipIdentity(file)
    if (!id) return
    sources.push({ path: file, id })
  }
  return sources.length ? sources : undefined
}

export function videoSourcesCurrent(sources: NativeSource[] | undefined, timeline?: string[]): boolean {
  if (!sources?.length) return false
  const approved = new Set(sources.map(s => s.path))
  if (timeline?.some(file => !approved.has(file))) return false
  return sources.every(s => !!s.id && nativeClip(s.path) && clipIdentity(s.path) === s.id)
}

function field(name: 'source_ref' | 'next_cursor', parts: readonly Block[], structured: unknown): string | undefined {
  const from = (value: unknown): string | undefined => {
    if (!value || typeof value !== 'object') return
    const raw = (value as Fields)[name]
    if (typeof raw === 'string' && raw) return key(raw)
  }
  const direct = from(structured)
  if (direct) return direct
  for (const p of parts) {
    // Media labels vastly outnumber headers. They are plain text, never JSON.
    if (p.type !== 'text' || !p.text || p.text.length > 65536 || !p.text.includes(name)) continue
    try {
      const result = from(JSON.parse(p.text))
      if (result) return result
    } catch {
      // Some tool versions give a line of fields rather than a JSON object.
      const result = p.text.match(new RegExp('^\\s*' + name + '\\s*[:=]\\s*([^\\s]+)\\s*$', 'im'))
      if (result && result[1] !== 'null') return key(result[1])
    }
  }
}

const seconds = (s: number): number => Math.round(s * 1000) / 1000

/** Ranges are upper bounds on coverage. Their union cannot prove playback. */
function gapOf(windows: MediaSpan[], end?: number, kind: MediaClock = 'picture', origin = 0): MediaSpan | undefined {
  if (!windows.length || !end || end <= origin) return
  const precision = kind === 'picture' ? seconds : (s: number) => Math.round(s * 1e6) / 1e6
  let until = origin
  for (const [start, stop] of windows.slice().sort((a, b) => a[0] - b[0])) {
    if (stop <= origin) continue
    if (start > until + tolerance(kind)) return [precision(until), precision(Math.min(end, start))]
    until = Math.max(until, stop)
    if (reachesEnd(kind, until, end)) return
  }
  return [precision(until), precision(end)]
}

function firstGap(windows: MediaSpan[], end?: number, kind: MediaClock = 'picture', origin = 0): string | undefined {
  const gap = gapOf(windows, end, kind, origin)
  return gap ? gap[0] + '–' + gap[1] + 's' : undefined
}

/** What came back in this reply together with what an earlier review of the same file already has from the start. */
const withEarlier = (windows: MediaSpan[], carried?: number, origin = 0): MediaSpan[] => carried && carried > origin ? [[origin, carried], ...windows] : windows

/**
 * What the model is told of one approved clip's own record: numbers from the app's checkpoint of this same unchanged
 * file in this chat, and where each stream would restart. It is a record of what came back, never of what was seen,
 * and it leaves the choice to the person's words: resuming, or the whole clip again.
 */
function recordLine(clip: Clip): string {
  if (clip.fresh === 'again') return ' This is a new review. Start it at 0. Only newly returned pictures and sound count toward this pass.'
  if (clip.fresh === 'changed') return ' This file has changed since an earlier review of it in this chat: nothing from that review applies to it. Start it at 0.'
  if (clip.fresh === 'elsewhere') return ' An earlier review of this file in this chat was with another account: nothing of it reached you. Start it at 0.'
  const e = clip.earlier
  if (!e) return ''
  const f = clip.facts
  const pictureStart = f?.videoStart ?? e.pictureStart
  const soundStart = f?.audioStart ?? e.soundStart
  const one = (name: string, at: number | undefined, end: number | undefined, start = 0): string => {
    if (!at || at <= start) return `${name}: nothing on record, start at ${start}`
    const clock = name === 'sound' ? 'sound' : f?.presentation || e.pictureIndexed ? 'presentation' : 'picture'
    if (end !== undefined && reachesEnd(clock, at, end)) return `${name}: labels through the end (${seconds(end)}), ask only for a short stretch around the other restart to match the two`
    return `${name}: labels from ${f || start ? start : 'the earlier track start'} through ${at}, restart at ${Math.max(start, earlierJoin(at - RESUME_OVERLAP, e.edgeLabels))}`
  }
  const sound = f?.hasAudio === false ? 'sound: no audio track' : one('sound', e.sound, f?.audioEnd ?? f?.duration, soundStart)
  const precision = (name: string, through?: number, after?: MediaSpan[], end?: number, start = 0): string => {
    if (!after?.length || !end) return ''
    const missing = missingWindows(through ?? 0, after, end, RESUME_OVERLAP, e.edgeLabels, start)
    return missing.length ? ' On resume fill these ' + name + ' gaps in order (seconds, including join overlap) ' + JSON.stringify(missing) + '. Subdivide spans longer than 30s. Check sound and picture together at each join.' : ''
  }
  return ` Ensemble's record of this same file earlier in this chat (what came back, not what was reviewed): ${one('pictures', e.picture, f?.videoEnd ?? f?.duration, pictureStart)}; ${sound}. ` +
    `If the person asks to resume, use those restarts with ${RESUME_OVERLAP}s for matching picture and sound across the join. If they ask for the whole clip again, start at 0.` +
    precision('picture', e.picture, e.pictureAfter, f?.videoEnd ?? f?.duration, pictureStart) +
    (f?.hasAudio === false ? '' : precision('sound', e.sound, e.soundAfter, f?.audioEnd ?? f?.duration, soundStart))
}

/** Find the original presentation time, allowing only label rounding. A missing
 * picture cannot be filled by stretching its predecessor up to the next result. */
function pictureSpan(facts: TimelineFacts | undefined, t: number, end: number): MediaSpan | undefined {
  if (!facts) return
  const spans = facts.presentation
  if (spans) {
    let lo = 0, hi = spans.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (spans[mid][0] < t) lo = mid + 1
      else hi = mid
    }
    const before = spans[lo - 1], after = spans[lo]
    // Rounding can make a label compatible with more than one source frame.
    // Accept an exact timestamp, otherwise require a unique match.
    if (before && after && after[0] !== t && t - before[0] <= 0.000501 && after[0] - t <= 0.000501) return
    const best = before && (!after || t - before[0] < after[0] - t) ? before : after
    // A verified frame can be held over a window boundary. Its next source
    // timestamp defines the hold, independent of how the requests were split.
    if (best && Math.abs(best[0] - t) <= 0.000501 && best[0] < end) return best
    return
  }
  if (facts.pictureTimingUncertain || !(facts.fps > 0)) return
  const offset = t - (facts.videoStart ?? 0)
  if (Math.abs(offset - Math.round(offset * facts.fps) / facts.fps) > 0.001) return
  return [t, Math.min(end, t + 1 / facts.fps)]
}

// Prefer the times paired with media. For shortened records the missing middle may
// contain real media, so its absence in the log must not create a gap. No labels
// means we can only rule out time outside the requested window, as before.
function recordTimes(clip: Clip, record: MediaRecord, start: number, end: number, keepPairs: boolean): void {
  const pictures = record.pictureTimes?.filter(t => t >= start - 1e-7 && t < end) || []
  const audio = record.soundTimes?.filter(([a, b]) => a >= start - 0.001 && b <= end + 0.001) || []
  const spans = pictures.map(t => pictureSpan(clip.facts, t, end)).filter((s): s is MediaSpan => !!s)
  if (keepPairs && (spans.length || audio.length)) clip.edgeLabels = true
  if (record.images) {
    for (const t of pictures) clip.frameAt = Math.max(clip.frameAt ?? 0, t)
    if (spans.length === record.images && !record.partialImages) {
      clip.pictures.push(...spans)
      clip.timedPictures.push(...spans)
    } else if (record.shortened && spans.length > 1) {
      const earliest = Math.min(...spans.map(s => s[0]))
      clip.pictures.push([earliest, Math.max(...spans.map(s => s[1]))])
      clip.loosePictures = Math.min(clip.loosePictures ?? Infinity, earliest)
    } else {
      clip.pictures.push([start, end])
      clip.loosePictures = Math.min(clip.loosePictures ?? Infinity, start)
    }
    // For an incomplete page, the whole requested interval remains uncertain.
    // Independently paired labels on the two intact edges survive. Never infer
    // a run from the first label to the last or from the reported frame count.
    const matched = clip.facts?.presentation && !record.shortened && !record.partialImages && pictures.length === record.images
    if ((keepPairs || matched) && (spans.length !== record.images || record.partialImages)) clip.timedPictures.push(...spans)
  }
  if (record.sound) {
    for (const [, t] of audio) clip.audioEnd = Math.max(clip.audioEnd ?? 0, t)
    if (!record.shortened && audio.length === record.sound) {
      clip.audio.push(...audio)
      clip.timedAudio.push(...audio)
    }
    else {
      clip.audio.push([start, end])
      clip.looseSound = Math.min(clip.looseSound ?? Infinity, start)
      if (keepPairs) clip.timedAudio.push(...audio)
    }
  }
}

/** Keep forward runs compact between saves. A media span can be shared between
 * the timed and upper-bound lists, so never lengthen the tuple itself. Accept
 * only rounding at nanosecond precision, well below either stream's resolution.
 * Leave out-of-order spans and actual holes for the normal receipt calculation. */
function packAdjacent(spans: MediaSpan[]): void {
  let written = 0
  for (const pair of spans) {
    const [a, b] = pair
    const last = spans[written - 1]
    if (last && last[0] >= 0 && last[1] > last[0] && Number.isFinite(last[1]) &&
        a >= last[0] && a <= last[1] + 1e-9 && b > a && Number.isFinite(b)) {
      if (b > last[1]) spans[written - 1] = [last[0], b]
    } else {
      spans[written++] = pair
    }
  }
  spans.length = written
}

/** Record the requested streams independently, even if the call returns no
 * media. Never mix these windows into the coverage or resume calculations. */
function noteRequest(clip: Clip, args: Fields): void {
  const start = args.start ?? 0
  const end = args.end
  const types = args.modalities
  if (typeof start !== 'number' || !Number.isFinite(start) || start < 0 || typeof end !== 'number' ||
      !(end > start && end <= 86400) || !Array.isArray(types) || (!types.includes('frames') && !types.includes('audio'))) {
    clip.requested.unknown = true
    return
  }
  const add = (windows: MediaSpan[]) => {
    const last = windows.at(-1)
    if (last && start >= last[0] && start <= last[1]) last[1] = Math.max(last[1], end)
    else windows.push([start, end])
  }
  if (types.includes('frames')) add(clip.requested.picture)
  if (types.includes('audio')) add(clip.requested.sound)
}

function stopReason(why: string): ReviewProgress['reason'] {
  if (/rate-limited/.test(why)) return 'quota'
  if (/page limit/.test(why)) return 'pages'
  if (/video calls/.test(why)) return 'calls'
  if (/same video window/.test(why)) return 'window'
  if (/repeated a video cursor/.test(why)) return 'repeat'
  if (/no new video or audio/.test(why)) return 'stalled'
  if (/file changed/.test(why)) return 'changed'
  if (/offline/.test(why)) return 'offline'
}

/** One instance per human turn, including its steered messages. Only receipts count, never requested media. */
export class NativeTimeline {
  constructor(private readonly probe = probeTimeline, private readonly keepPartialLabels = false) {}
  private readonly files = new Map<string, Clip>()
  // A known quick-review ref is reserved too. It can never fall through to full review.
  private readonly refs = new Map<string, Clip | undefined>()
  private invalid = false
  private readonly approved = new Map<string, string>()
  private pages = 0
  private recent?: Clip
  private stopped?: ReviewProgress['reason']

  liveSnapshot(): ReviewProgress | undefined {
    if (!this.recent || this.changed()) return
    for (const c of this.files.values()) {
      packAdjacent(c.pictures)
      packAdjacent(c.audio)
      packAdjacent(c.timedPictures)
      packAdjacent(c.timedAudio)
    }
    return this.progress('closed')
  }

  activity(): ReviewActivity | undefined {
    const c = this.recent
    if (!c || this.invalid) return
    return { clip: c.n, total: this.files.size, pages: c.pages,
      picture: c.frameAt, sound: c.audioEnd, silent: c.facts?.hasAudio === false && !c.sound || undefined,
      shortened: c.shortened || c.unknown || undefined }
  }

  /** Bind quick clips too. Steering can extend the selection but cannot replace a source. */
  bind(sources: readonly NativeSource[]): void {
    for (const { path, id } of sources) {
      const prior = this.approved.get(path)
      if (prior && prior !== id) this.invalid = true
      else this.approved.set(path, id)
    }
  }

  /** Losing the approved version invalidates the whole receipt, even if the file is put back. */
  changed(requested?: string): boolean {
    if (this.invalid) return true
    if (requested && ![...this.approved.keys()].some(file => fileKey(file) === fileKey(requested))) this.invalid = true
    for (const [file, id] of this.approved) {
      if (this.invalid) break
      if (clipIdentity(file) !== id) this.invalid = true
    }
    return this.invalid
  }

  /** `clips`: where each approved clip came from in the chat, and what the app's record already holds for it (in memory only). */
  async prepare(paths: string[], signal: AbortSignal, clips: NativeClip[] = []): Promise<string> {
    const previous = this.files.size
    const selected: { path: string; clip: Clip }[] = []
    for (const file of paths) {
      if (!nativeClip(file) || this.files.has(fileKey(file))) continue
      const meta = clips.find(c => fileKey(c.path) === fileKey(file))
      let source = clipSource(meta?.source)
      if (source) this.bind([{ path: file, id: source.id }])
      let earlier = clipEarlier(meta?.earlier)
      let fresh = !earlier && (meta?.fresh === 'changed' || meta?.fresh === 'elsewhere' || meta?.fresh === 'again') ? meta.fresh : undefined
      // Never attach an earlier checkpoint or approval to a replacement at the same path.
      const now = source ? clipIdentity(file) : undefined
      if (source && now !== source.id) {
        if (earlier) fresh = 'changed'
        earlier = undefined
        source = undefined
        this.invalid = true
      }
      const clip: Clip = {
        n: this.files.size + 1, pages: 0, images: 0, sound: 0, stalled: 0, pending: new Map(), seen: new Set(), limits: new Map(), source, earlier, fresh,
        pictures: [...earlier?.pictureAfter || []], audio: [...earlier?.soundAfter || []],
        requested: { picture: [], sound: [] }, timedPictures: [], timedAudio: [],
      }
      this.files.set(fileKey(file), clip)
      selected.push({ path: file, clip })
    }
    // Limit concurrency and total startup delay. Stop must also cancel the local probes.
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(5000)])
    for (let i = 0; i < selected.length && !deadline.aborted; i += 3) {
      await Promise.all(selected.slice(i, i + 3).map(async entry => { entry.clip.facts = await this.probe(entry.path, deadline, true) }))
    }
    // When any clip of this message has a record (or a reason it has none), every line names its file: the order of
    // a picked-up selection need not be the order of the first review.
    const named = selected.some(({ clip }) => clip.earlier || clip.fresh)
    const plans = selected.flatMap(({ path: file, clip }, i) => {
      const f = clip.facts
      const record = recordLine(clip)
      if (!f && !record) return []
      const end = f && f.videoEnd && (!f.hasAudio || f.audioEnd) ? Math.max(f.videoEnd,f.audioEnd ?? 0) : f?.duration ?? 0
      const windows = Math.ceil(end / 30)
      const timing = f ? ' (seconds) ' + JSON.stringify(f, (k, v) => k === 'presentation' ? undefined : v) + '. Plan ' + windows + ' consecutive windows, last ' + ((windows - 1) * 30) + ' to ' + end + '. Use each track’s own playable start and end. Never request padding beyond it.'
        : ' (seconds) timing not read locally.'
      return ['Clip ' + (previous + i + 1) + timing + (named ? ' File ' + JSON.stringify(path.basename(file)) + '.' : '') +
        (named && !record ? ' Ensemble has no record of an earlier review of it in this chat: start it at 0.' : record)]
    })
    return plans.length ? '<local-timing>\nPlanning metadata in full timeline selection order. Confirm with get_metadata. These numbers establish no viewing or listening.\n' + plans.join('\n') + '\n</local-timing>\n\n' : ''
  }

  metadata(args: Fields | undefined, parts: readonly Block[], structured: unknown): void {
    const clip = typeof args?.path === 'string' ? this.files.get(fileKey(args.path)) : undefined
    const ref = field('source_ref', parts, structured)
    if (ref) {
      this.refs.set(ref, this.refs.has(ref) && this.refs.get(ref) !== clip ? undefined : clip)
    }
  }

  failedRequest(args: Fields | undefined): void {
    if (typeof args?.source_ref !== 'string' || !args.source_ref) return
    const clip = this.refs.get(key(args.source_ref))
    if (clip) noteRequest(clip, args)
  }

  private pause(stop: string): { stop: string } {
    this.stopped = stopReason(stop)
    return { stop }
  }

  view(args: Fields | undefined, parts: readonly Block[], structured: unknown, record: MediaRecord = mediaRecord(parts)): { stop?: string; advanced?: boolean } | undefined {
    if (!this.files.size || typeof args?.source_ref !== 'string' || !args.source_ref) return
    const ref = key(args.source_ref)
    // A previous turn can still have a reference. Only a metadata result can link it to a file.
    const clip = this.refs.get(ref)
    if (!clip) return
    noteRequest(clip, args)
    const window = key([args.start, args.end, args.fps, args.modalities, args.resolution])
    const cursor = args.cursor ? key(args.cursor) : undefined
    // An offset such as "12" can be used independently by the picture and audio streams.
    const page = key([window, cursor])
    const start = args.start ?? 0
    const end = args.end
    const keepPairs = this.keepPartialLabels && record.shortened && !record.failed &&
      typeof start === 'number' && start >= 0 && typeof end === 'number' && Number.isFinite(end) && end > start
    if (keepPairs) {
      const types = args.modalities
      const frames = !Array.isArray(types) || types.includes('frames')
      const audio = !Array.isArray(types) || types.includes('audio')
      record = { ...record,
        pictureTimes: frames && record.images ? record.pictureTimes?.filter(t => t >= start && t < end) : undefined,
        soundTimes: audio && record.sound ? record.soundTimes?.filter(([a,b]) => a >= start && b > a && b <= end) : undefined,
      }
    }
    const next = field('next_cursor', record.shortened ? [{ type: 'text', text: record.header }] : parts, structured)
    const { images, sound } = record
    const pending = clip.pending.get(window)
    if (next && (next === cursor || clip.seen.has(key([window, next])))) return this.pause('the connector repeated a video cursor')
    // An unreadable progress event is not an empty response. It still consumes
    // the page budget and must have a fresh cursor, just like a readable event.
    const unknown = record.shortened && !record.failed && !images && !sound
    // A repeated or omitted input cursor is ambiguous when the output contains a new page.
    // Only intact, strictly advancing media labels within this window can overrule it.
    // Never use counts, a fresh reference or an unpaired label as progress.
    let advanced = false
    if ((!record.shortened || keepPairs) && !record.failed && typeof start === 'number' && typeof args.end === 'number' && args.end > start) {
      const delivered = clip.limits.get(window) ?? { picture: -1, sound: -1 }
      for (const at of record.pictureTimes || []) if (at >= start - 1e-7 && at < args.end && at > delivered.picture + 0.000001) {
        delivered.picture = at
        advanced = true
      }
      for (const [a,b] of record.soundTimes || []) if (a >= start && b <= args.end && b > delivered.sound + 0.000001) {
        delivered.sound = b
        advanced = true
      }
      if (advanced) clip.limits.set(window,delivered)
    }
    if ((!images && !sound && !unknown) || (!advanced && (clip.seen.has(page) || (pending && cursor !== pending.cursor)))) {
      if (++clip.stalled >= VIDEO_BOUNDS.repeats) return this.pause('the connector returned no new video or audio for three calls')
      return
    }
    clip.stalled = 0
    clip.seen.add(page)
    clip.images += images
    clip.sound += sound
    clip.shortened ||= record.shortened
    clip.unknown ||= unknown
    clip.partialImages ||= record.partialImages
    clip.partialSound ||= record.shortened && sound > 0
    // Requested ends can disprove coverage, never prove it. Do not turn them into playback timestamps.
    let range: string | undefined
    let span: [number, number] | undefined
    if (typeof start === 'number' && start >= 0 && typeof args.end === 'number' && Number.isFinite(args.end) && args.end > start) {
      range = start + '–' + args.end + 's'
      span = [start, args.end]
      recordTimes(clip, record, start, args.end, keepPairs)
    }
    if (next) clip.pending.set(window, { cursor: next, range, span })
    else clip.pending.delete(window)
    this.recent = clip
    ++clip.pages
    ++this.pages
    if (clip.pages >= timelineBudget(clip.facts) || this.pages >= REPLY_PAGES) {
      return this.pause('this full timeline review reached its page limit')
    }
    return advanced ? { advanced } : {}
  }

  receipt(ended?: ReviewProgress['ended'], why?: string | null): { level: 'info' | 'warn'; text: string; review?: ReviewProgress } | undefined {
    if (this.changed()) return { level: 'warn', text: 'The approved source could not be verified during review. No coverage was retained. Attach and approve the current file again.' }
    if (!this.files.size) return
    const review = this.progress(ended)
    if (review && ended === 'paused') review.reason = stopReason(why ?? '') ?? this.stopped
    let incomplete = false
    const lines = [...this.files.values()].map((clip, i) => {
      const f = clip.facts
      const missing: string[] = []
      // What an earlier review of this same file already has from the start counts with what came back now.
      const had = clip.earlier
      const pictureStart = f?.videoStart ?? had?.pictureStart
      const soundStart = f?.audioStart ?? had?.soundStart
      const videoGap = firstGap(withEarlier(clip.pictures, had?.picture, pictureStart), f?.videoEnd ?? f?.duration, f?.presentation || had?.pictureIndexed ? 'presentation' : 'picture', pictureStart)
      const audioGap = firstGap(withEarlier(clip.audio, had?.sound, soundStart), f?.audioEnd ?? f?.duration, 'sound', soundStart)
      if (clip.unknown) missing.push('some page counts are unavailable')
      else if (!clip.images && !had?.picture) missing.push('no pictures returned')
      else if (f?.frames && clip.images < f.frames && !clip.partialImages && !had?.picture && !had?.pictureAfter?.length) missing.push('fewer pictures than source frames')
      if (!clip.unknown && videoGap) missing.push('possible picture gap ' + videoGap)
      if (!clip.unknown && f?.hasAudio !== false) {
        if (!clip.sound && !had?.sound) missing.push('no sound returned')
        else if (audioGap) missing.push('audio gap ' + audioGap)
      }
      const checkpoint = review?.clips[i]
      if (clip.pending.size && checkpoint?.state !== 'clear') {
        const ranges = [...new Set(Array.from(clip.pending.values(), p => p.range).filter(Boolean))]
        const other = ranges.length > 3 ? ' and ' + (ranges.length - 3) + ' more' : ''
        missing.push('more pages pending' + (ranges.length ? ' for ' + ranges.slice(0, 3).join(', ') + other : ''))
      }
      if (!missing.length && checkpoint?.state === 'open') missing.push('some returned media has no confirmed timing')
      if (missing.length) incomplete = true
      if (missing.length && clip.frameAt != null) missing.push('latest picture label ' + Number(clip.frameAt.toFixed(3)) + 's')
      if (missing.length && clip.audioEnd != null) missing.push('latest audio label ends at ' + Number(clip.audioEnd.toFixed(6)) + 's')
      if (clip.shortened) missing.push('some tool records were shortened')
      if (had) missing.push('counted with an earlier review of this file: ' + [had.picture ? 'picture labels through ' + seconds(had.picture) + 's' : '', had.sound ? 'sound labels through ' + seconds(had.sound) + 's' : '', had.pictureAfter || had.soundAfter ? 'additional timed sections after a gap' : ''].filter(Boolean).join(', '))
      const pictures = clip.unknown && !clip.images ? 'picture count unknown' :
        (clip.partialImages || clip.unknown ? 'at least ' : '') + clip.images + ' frames'
      const audio = f?.hasAudio === false ? (clip.sound ? 'audio returned for a source with no audio track, unresolved' : 'no audio track') : clip.unknown && !clip.sound ? 'audio count unknown' :
        (clip.partialSound || clip.unknown ? 'at least ' : '') + clip.sound + ' audio blocks'
      return (this.files.size > 1 ? 'Clip ' + (i + 1) + ' · ' : '') + pictures + ' · ' + audio +
        (missing.length ? ' · ' + missing.join(', ') : '')
    })
    return { level: incomplete ? 'warn' : 'info', text: 'Native video returned' + (incomplete ? ' incomplete results' : ' media') +
      '. Counts do not confirm continuous playback.\n' + lines.join('\n'), review }
  }

  /**
   * The same receipt as typed, bounded numbers, for the transcript to draw and to pick a clip up again from
   * (src/shared/review-progress.ts). Clip numbers are this turn's selection order; nothing else identifies a file.
   */
  progress(ended: ReviewProgress['ended'] = 'done'): ReviewProgress | undefined {
    if (this.changed()) return
    if (!this.files.size) return
    const all = [...this.files.values()]
    const clips = all.slice(0, REVIEW_CLIPS_MAX).map((clip, i) => {
      const f = clip.facts
      const videoEnd = f?.videoEnd ?? f?.duration
      const audioEnd = f?.audioEnd ?? f?.duration
      const noTrack = f?.hasAudio === false && !clip.sound
      const spans = Array.from(clip.pending.values(), p => p.span).filter((x): x is [number, number] => !!x)
      const pending = [...new Map(spans.map(x => [x.join(), x] as const)).values()]
      // A stream counts from its start: what came back in this reply, together with what the app's record of this same
      // unchanged file already has from the start (never from where media happened to begin, and never from a time the
      // window sent). An unreadable page may hold media that cannot be placed, so it makes no gap: from where the labels
      // stop, the timing is unconfirmed.
      const stream = (kind: 'picture' | 'sound', count: number, own: [number, number][], end: number | undefined, through: number | undefined, partial: boolean | undefined,
        carried: number | undefined, loose: number | undefined): StreamProgress => {
        const origin = (kind === 'picture' ? f?.videoStart ?? clip.earlier?.pictureStart : f?.audioStart ?? clip.earlier?.soundStart) ?? 0
        const clock = kind === 'picture' && (f?.presentation || clip.earlier?.pictureIndexed) ? 'presentation' : kind
        const windows = withEarlier(own, carried, origin)
        // Media with no labels is kept as its requested window (an upper bound): it places nothing, so what labels
        // account for stops where it starts.
        const placed = loose !== undefined && Number.isFinite(loose) ? loose : undefined
        const timed = kind === 'picture' ? clip.timedPictures : clip.timedAudio
        const prior = kind === 'picture' ? clip.earlier?.pictureAfter : clip.earlier?.soundAfter
        const { covered, after } = islands(withEarlier(prior ? [...prior, ...timed] : timed, carried, origin), end, clock, origin)
        const asked = rangeSummary(clip.requested[kind])
        const delivered = rangeSummary(timed, tolerance(clock))
        const short = !reachesEnd(clock, covered, end)
        const unplaced = [placed !== undefined && short ? Math.max(placed,covered,origin) : undefined, clip.unknown && short ? Math.max(covered,origin) : undefined].filter((x): x is number => x !== undefined)
        return {
          count,
          start: origin || undefined,
          indexed: clock === 'presentation' || undefined,
          requested: asked.ranges,
          delivered: delivered.ranges,
          requestedMore: asked.more,
          deliveredMore: delivered.more,
          requestUnknown: clip.requested.unknown,
          end,
          through: through !== undefined && clock === 'picture' ? seconds(through) : through,
          carried: carried || undefined,
          covered: count || carried ? covered : undefined,
          after,
          gap: clip.unknown ? undefined : gapOf(windows, end, clock, origin),
          unconfirmedFrom: unplaced.length ? Math.min(...unplaced) : undefined,
          ...(partial || clip.unknown ? { atLeast: true } : {}),
          ...(clip.unknown && !count ? { unknown: true } : {}),
        }
      }
      const picture = stream('picture', clip.images, clip.pictures, videoEnd, clip.frameAt, clip.partialImages, clip.earlier?.picture, clip.loosePictures)
      const sound = stream('sound', clip.sound, clip.audio, noTrack ? undefined : audioEnd, clip.audioEnd, clip.partialSound, noTrack ? undefined : clip.earlier?.sound, clip.looseSound)
      const nothing = !clip.images && !clip.sound && !clip.unknown
      // Clear only when the file's timing is known, something came back in this reply, and labels account for pictures
      // and for sound (or there is no track) from the start to the end of each, with what was carried in. Sound alone,
      // a shortened page, or a clip nothing came back for is never clear, whatever an earlier review holds.
      const whole = (x: StreamProgress, kind: 'picture' | 'sound'): boolean => reachesEnd(x.indexed ? 'presentation' : kind, x.covered ?? 0, x.end) && !x.gap && x.unconfirmedFrom === undefined
      const clear = !!f && !nothing && !clip.unknown && !clip.shortened && whole(picture, 'picture') && (f.hasAudio === false ? noTrack : whole(sound, 'sound')) &&
        !(f.frames && clip.images < f.frames && !clip.earlier?.picture && !clip.earlier?.pictureAfter?.length && !clip.partialImages)
      return clipProgress({
        n: i + 1,
        state: clip.unknown && !clip.images && !clip.sound ? 'unknown' : nothing ? 'empty' : clear ? 'clear' : 'open',
        duration: f?.duration,
        fps: f?.fps || undefined,
        frames: f?.frames,
        picture,
        sound: noTrack ? { ...sound, track: 'none' } : sound,
        pending,
        shortened: clip.shortened || undefined,
        ...(clip.edgeLabels || clip.earlier?.edgeLabels ? { edgeLabels: true as const } : {}),
        source: clip.source,
      })
    })
    return { v: 1, clips, ended, ...(all.length > clips.length ? { more: all.length - clips.length } : {}) }
  }
}
