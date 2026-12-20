import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { nativeClip, VIDEO_BOUNDS } from '@shared/astra'
import { probeTimeline, type TimelineFacts } from '../film-scan'
import { mediaRecord, type MediaRecord } from './codex-media'
import { clipEarlier, clipProgress, clipSource, RESUME_OVERLAP, REVIEW_CLIPS_MAX, type ClipEarlier, type ClipSource, type NativeClip, type ReviewProgress, type StreamProgress } from '@shared/review-progress'

type Fields = Record<string, unknown>
type Block = { type: string; data?: string; text?: string }
type Clip = {
  facts?: TimelineFacts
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
 * A one-way fingerprint of a file as it is now: its path, size and modified time. The checkpoint keeps it so a clip
 * is only ever put back if it is still the same file (Hub.resumeClips); it says nothing of the path or the content.
 */
export function clipIdentity(file: string): string | undefined {
  try {
    const st = fs.statSync(file)
    if (!st.isFile()) return
    return key([fileKey(file), st.size, Math.floor(st.mtimeMs)]).slice(0, 32)
  } catch {
    return undefined
  }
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
    if (p.type !== 'text' || !p.text || p.text.length > 65536) continue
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

/** Full reviews can require hundreds of 12-frame pages. Give each approved source a finite
 * allowance based on its own length. Keep the quick-review budget for unrelated calls. */
export function timelineBudget(facts?: TimelineFacts): number {
  if (!facts || (!facts.frames && !facts.fps)) return 512
  const frames = facts.frames ?? Math.ceil(facts.fps * facts.duration)
  // Room for smaller pages, separate sound, and a few close looks. A long recording may need another turn.
  return Math.min(2048, Math.max(32, Math.ceil(frames / 6) + Math.ceil(facts.duration / 30) * 3 + 12))
}

const seconds = (s: number): number => Math.round(s * 1000) / 1000

/** Ranges are upper bounds on coverage. Their union cannot prove playback. */
function gapOf(windows: [number, number][], end?: number): [number, number] | undefined {
  if (!windows.length || !end || end <= 0) return
  let until = 0
  for (const [start, stop] of windows.slice().sort((a, b) => a[0] - b[0])) {
    if (start > until + 0.001) return [seconds(until), seconds(Math.min(end, start))]
    until = Math.max(until, stop)
    if (until >= end - 0.001) return
  }
  return [seconds(until), seconds(end)]
}

function firstGap(windows: [number, number][], end?: number): string | undefined {
  const gap = gapOf(windows, end)
  return gap ? gap[0] + '–' + gap[1] + 's' : undefined
}

/** What came back in this reply together with what an earlier review of the same file already has from the start. */
const withEarlier = (windows: [number, number][], carried?: number): [number, number][] => (carried ? [[0, carried], ...windows] : windows)

/** How far the ranges reach from the start without a gap. */
function reach(windows: [number, number][], end?: number): number {
  let until = 0
  for (const [start, stop] of windows.slice().sort((a, b) => a[0] - b[0])) {
    if (start > until + 0.001) break
    until = Math.max(until, stop)
  }
  return seconds(end !== undefined ? Math.min(end, until) : until)
}

const tenth = (s: number): number => Math.max(0, Math.floor((s + 1e-9) * 10) / 10)

/**
 * What the model is told of one approved clip's own record: numbers from the app's checkpoint of this same unchanged
 * file in this chat, and where each stream would restart. It is a record of what came back, never of what was seen,
 * and it leaves the choice to the person's words: resuming, or the whole clip again.
 */
function recordLine(clip: Clip): string {
  if (clip.fresh === 'changed') return ' This file has changed since an earlier review of it in this chat: nothing from that review applies to it. Start it at 0.'
  if (clip.fresh === 'elsewhere') return ' An earlier review of this file in this chat was with another account: nothing of it reached you. Start it at 0.'
  const e = clip.earlier
  if (!e) return ''
  const f = clip.facts
  const one = (name: string, at: number | undefined, end: number | undefined): string => {
    if (!at) return `${name}: nothing on record, start at 0`
    if (end !== undefined && at >= end - 0.001) return `${name}: labels through the end (${seconds(end)}), ask only for a short stretch around the other restart to match the two`
    return `${name}: labels from 0 through ${seconds(at)}, restart at ${tenth(at - RESUME_OVERLAP)}`
  }
  const sound = f?.hasAudio === false ? 'sound: no audio track' : one('sound', e.sound, f?.audioEnd ?? f?.duration)
  return ` Ensemble's record of this same file earlier in this chat (what came back, not what was reviewed): ${one('pictures', e.picture, f?.videoEnd ?? f?.duration)}; ${sound}. ` +
    `If the person asks to resume, use those restarts: the ${RESUME_OVERLAP}s before each is only for matching picture and sound across the join. If they ask for the whole clip again, start at 0.`
}


// Prefer the times paired with media. For shortened records the missing middle may
// contain real media, so its absence in the log must not create a gap. No labels
// means we can only rule out time outside the requested window, as before.
function recordTimes(clip: Clip, record: MediaRecord, start: number, end: number): void {
  const pictures = record.pictureTimes?.filter(t => t >= start && t <= end) || []
  const audio = record.soundTimes?.filter(([a, b]) => a >= start - 0.001 && b <= end + 0.001) || []
  const fps = clip.facts?.fps
  if (record.images) {
    for (const t of pictures) clip.frameAt = Math.max(clip.frameAt ?? 0, t)
    if (fps && fps > 0 && pictures.length === record.images && !record.partialImages) {
      for (const t of pictures) clip.pictures.push([t, Math.min(end, t + 1 / fps)])
    } else if (fps && fps > 0 && record.shortened && pictures.length > 1) {
      clip.pictures.push([Math.min(...pictures), Math.min(end, Math.max(...pictures) + 1 / fps)])
      clip.loosePictures = Math.min(clip.loosePictures ?? Infinity, Math.min(...pictures))
    } else {
      clip.pictures.push([start, end])
      clip.loosePictures = Math.min(clip.loosePictures ?? Infinity, start)
    }
  }
  if (record.sound) {
    for (const [, t] of audio) clip.audioEnd = Math.max(clip.audioEnd ?? 0, t)
    if (!record.shortened && audio.length === record.sound) clip.audio.push(...audio)
    else {
      clip.audio.push([start, end])
      clip.looseSound = Math.min(clip.looseSound ?? Infinity, start)
    }
  }
}

/** One instance per human turn, including its steered messages. Only receipts count, never requested media. */
export class NativeTimeline {
  constructor(private readonly probe = probeTimeline) {}
  private readonly files = new Map<string, Clip>()
  // A known quick-review ref is reserved too. It can never fall through to full review.
  private readonly refs = new Map<string, Clip | undefined>()
  private readonly unbound = new Set<Clip | undefined>()
  private pages = 0

  /** `clips`: where each approved clip came from in the chat, and what the app's record already holds for it (in memory only). */
  async prepare(paths: string[], signal: AbortSignal, clips: NativeClip[] = []): Promise<string> {
    const previous = this.files.size
    const selected: { path: string; clip: Clip }[] = []
    for (const file of paths) {
      if (!nativeClip(file) || this.files.has(fileKey(file))) continue
      const meta = clips.find(c => fileKey(c.path) === fileKey(file))
      let source = clipSource(meta?.source)
      let earlier = clipEarlier(meta?.earlier)
      let fresh = !earlier && (meta?.fresh === 'changed' || meta?.fresh === 'elsewhere') ? meta.fresh : undefined
      // A message can wait its turn before its review starts: the file is looked at again now. One that changed
      // since the message was sent keeps no earlier record, and its checkpoint is linked to the file as it is now.
      const now = source ? clipIdentity(file) : undefined
      if (source && now !== source.id) {
        if (earlier) fresh = 'changed'
        earlier = undefined
        source = now ? { ...source, id: now } : undefined
      }
      const clip: Clip = { pages: 0, images: 0, sound: 0, stalled: 0, pending: new Map(), seen: new Set(), pictures: [], audio: [], source, earlier, fresh }
      this.files.set(fileKey(file), clip)
      selected.push({ path: file, clip })
    }
    // Limit concurrency and total startup delay. Stop must also cancel the local probes.
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(5000)])
    for (let i = 0; i < selected.length && !deadline.aborted; i += 3) {
      await Promise.all(selected.slice(i, i + 3).map(async entry => { entry.clip.facts = await this.probe(entry.path, deadline) }))
    }
    // When any clip of this message has a record (or a reason it has none), every line names its file: the order of
    // a picked-up selection need not be the order of the first review.
    const named = selected.some(({ clip }) => clip.earlier || clip.fresh)
    const plans = selected.flatMap(({ path: file, clip }, i) => {
      const f = clip.facts
      const record = recordLine(clip)
      if (!f && !record) return []
      const windows = f ? Math.ceil(f.duration / 30) : 0
      const timing = f ? ' (seconds) ' + JSON.stringify(f) + '. Plan ' + windows + ' consecutive windows, last ' + ((windows - 1) * 30) + ' to ' + f.duration + '.'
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
      if (clip) this.unbound.delete(clip)
    } else if (typeof args?.path === 'string') {
      this.unbound.add(clip)
    }
  }

  view(args: Fields | undefined, parts: readonly Block[], structured: unknown, record: MediaRecord = mediaRecord(parts)): { stop?: string } | undefined {
    if (!this.files.size || typeof args?.source_ref !== 'string' || !args.source_ref) return
    const ref = key(args.source_ref)
    // Some SDKs omit the reference on metadata. Only associate a new ref when
    // one source is outstanding. Never guess based on which file was opened last.
    if (!this.refs.has(ref) && this.unbound.size === 1) {
      const [only] = this.unbound
      this.refs.set(ref, only)
      this.unbound.clear()
    }
    const clip = this.refs.get(ref)
    if (!clip) return
    const window = key([args.start, args.end, args.fps, args.modalities, args.resolution])
    const cursor = args.cursor ? key(args.cursor) : undefined
    // An offset such as "12" can be used independently by the picture and audio streams.
    const page = key([window, cursor])
    const next = field('next_cursor', record.shortened ? [{ type: 'text', text: record.header }] : parts, structured)
    const { images, sound } = record
    const pending = clip.pending.get(window)
    if (next && (next === cursor || clip.seen.has(key([window, next])))) return { stop: 'the connector repeated a video cursor' }
    // An unreadable progress event is not an empty response. It still consumes
    // the page budget and must have a fresh cursor, just like a readable event.
    const unknown = record.shortened && !record.failed && !images && !sound
    if (clip.seen.has(page) || (!images && !sound && !unknown) || (pending && cursor !== pending.cursor)) {
      if (++clip.stalled >= VIDEO_BOUNDS.repeats) return { stop: 'the connector returned no new video or audio for three calls' }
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
    const start = args.start ?? 0
    let range: string | undefined
    let span: [number, number] | undefined
    if (typeof start === 'number' && start >= 0 && typeof args.end === 'number' && Number.isFinite(args.end) && args.end > start) {
      range = start + '–' + args.end + 's'
      span = [start, args.end]
      recordTimes(clip, record, start, args.end)
    }
    if (next) clip.pending.set(window, { cursor: next, range, span })
    else clip.pending.delete(window)
    ++clip.pages
    ++this.pages
    if (clip.pages >= timelineBudget(clip.facts) || this.pages >= 4096) {
      return { stop: 'this full timeline review reached its page limit' }
    }
    return {}
  }

  receipt(ended?: ReviewProgress['ended']): { level: 'info' | 'warn'; text: string; review?: ReviewProgress } | undefined {
    if (!this.files.size) return
    let incomplete = false
    const lines = [...this.files.values()].map((clip, i) => {
      const f = clip.facts
      const missing: string[] = []
      // What an earlier review of this same file already has from the start counts with what came back now.
      const had = clip.earlier
      const videoGap = firstGap(withEarlier(clip.pictures, had?.picture), f?.videoEnd ?? f?.duration)
      const audioGap = firstGap(withEarlier(clip.audio, had?.sound), f?.audioEnd ?? f?.duration)
      if (clip.unknown) missing.push('some page counts are unavailable')
      else if (!clip.images && !had?.picture) missing.push('no pictures returned')
      else if (f?.frames && clip.images < f.frames && !clip.partialImages && !had?.picture) missing.push('fewer pictures than source frames')
      if (!clip.unknown && videoGap) missing.push('possible picture gap ' + videoGap)
      if (!clip.unknown && f?.hasAudio !== false) {
        if (!clip.sound && !had?.sound) missing.push('no sound returned')
        else if (audioGap) missing.push('audio gap ' + audioGap)
      }
      if (clip.pending.size) {
        const ranges = [...new Set(Array.from(clip.pending.values(), p => p.range).filter(Boolean))]
        const other = ranges.length > 3 ? ' and ' + (ranges.length - 3) + ' more' : ''
        missing.push('more pages pending' + (ranges.length ? ' for ' + ranges.slice(0, 3).join(', ') + other : ''))
      }
      if (missing.length) incomplete = true
      if (missing.length && clip.frameAt != null) missing.push('latest picture label ' + Number(clip.frameAt.toFixed(3)) + 's')
      if (missing.length && clip.audioEnd != null) missing.push('latest audio label ends at ' + Number(clip.audioEnd.toFixed(3)) + 's')
      if (clip.shortened) missing.push('some tool records were shortened')
      if (had) missing.push('counted with an earlier review of this file: ' + [had.picture ? 'picture labels through ' + seconds(had.picture) + 's' : '', had.sound ? 'sound labels through ' + seconds(had.sound) + 's' : ''].filter(Boolean).join(', '))
      const pictures = clip.unknown && !clip.images ? 'picture count unknown' :
        (clip.partialImages || clip.unknown ? 'at least ' : '') + clip.images + ' frames'
      const audio = f?.hasAudio === false && !clip.sound ? 'no audio track' : clip.unknown && !clip.sound ? 'audio count unknown' :
        (clip.partialSound || clip.unknown ? 'at least ' : '') + clip.sound + ' audio blocks'
      return (this.files.size > 1 ? 'Clip ' + (i + 1) + ' · ' : '') + pictures + ' · ' + audio +
        (missing.length ? ' · ' + missing.join(', ') : '')
    })
    return { level: incomplete ? 'warn' : 'info', text: 'Native video returned' + (incomplete ? ' incomplete results' : ' media') +
      '. Counts do not confirm continuous playback.\n' + lines.join('\n'), review: this.progress(ended) }
  }

  /**
   * The same receipt as typed, bounded numbers, for the transcript to draw and to pick a clip up again from
   * (src/shared/review-progress.ts). Clip numbers are this turn's selection order; nothing else identifies a file.
   */
  progress(ended: ReviewProgress['ended'] = 'done'): ReviewProgress | undefined {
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
      const stream = (count: number, own: [number, number][], end: number | undefined, through: number | undefined, partial: boolean | undefined,
        carried: number | undefined, loose: number | undefined): StreamProgress => {
        const windows = withEarlier(own, carried)
        // Media with no labels is kept as its requested window (an upper bound): it places nothing, so what labels
        // account for stops where it starts.
        const placed = loose !== undefined && Number.isFinite(loose) ? loose : undefined
        const covered = Math.min(reach(windows, end), placed ?? Infinity)
        const short = end === undefined || covered < end - 0.001
        const unplaced = [placed, clip.unknown && short ? covered : undefined].filter((x): x is number => x !== undefined)
        return {
          count,
          end: end !== undefined ? seconds(end) : undefined,
          through: through !== undefined ? seconds(through) : undefined,
          carried: carried ? seconds(carried) : undefined,
          covered: count || carried ? covered : undefined,
          gap: clip.unknown ? undefined : gapOf(windows, end),
          unconfirmedFrom: unplaced.length ? seconds(Math.min(...unplaced)) : undefined,
          ...(partial || clip.unknown ? { atLeast: true } : {}),
          ...(clip.unknown && !count ? { unknown: true } : {}),
        }
      }
      const picture = stream(clip.images, clip.pictures, videoEnd, clip.frameAt, clip.partialImages, clip.earlier?.picture, clip.loosePictures)
      const sound = noTrack ? { count: 0 } : stream(clip.sound, clip.audio, audioEnd, clip.audioEnd, clip.partialSound, clip.earlier?.sound, clip.looseSound)
      const nothing = !clip.images && !clip.sound && !clip.unknown
      // Clear only when the file's timing is known, something came back in this reply, and labels account for pictures
      // and for sound (or there is no track) from the start to the end of each, with what was carried in. Sound alone,
      // a shortened page, or a clip nothing came back for is never clear, whatever an earlier review holds.
      const whole = (x: StreamProgress): boolean => x.end !== undefined && (x.covered ?? 0) >= x.end - 0.001 && !x.gap && x.unconfirmedFrom === undefined
      const clear = !!f && !nothing && !clip.unknown && !clip.shortened && whole(picture) && (noTrack || whole(sound)) &&
        !(f.frames && clip.images < f.frames && !clip.earlier?.picture && !clip.partialImages)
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
        source: clip.source,
      })
    })
    return { v: 1, clips, ended, ...(all.length > clips.length ? { more: all.length - clips.length } : {}) }
  }
}
