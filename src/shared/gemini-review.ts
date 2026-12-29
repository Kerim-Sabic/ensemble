import type { Attachment } from './types'
import { localVideoOnly } from './astra'
import { distinctNames } from './clip-readiness'
import { clock, parseClock, parseYouTube, sampleClock } from './youtube'

export type ReviewRange = { key: string; start: number; end: number }
export type ReviewFocus = { question?: string; ranges?: ReviewRange[] }

/** Only sent by a person, on this message. Do not persist or copy into a draft or a tool. */
export type GeminiReview = ReviewFocus & { accountId: string; connectorId: string; sources: string[] }

export type ReviewSource = {
  /** Message-local ID, stable across changes to which items are selected. Only this ID goes in the brief. */
  id: string
  key: string
  label: string
  kind: 'youtube' | 'video' | 'audio'
  local: boolean
  uri?: string
  mime?: string
  start?: number
  end?: number
  path?: string
}

export const MAX_REVIEW_SOURCES = 10
export const MAX_REVIEW_QUESTION = 240

/** The separate question has no fallback to the message or to a previous selection. */
export function validReviewQuestion(question: string): boolean {
  return typeof question === 'string' && question.length <= MAX_REVIEW_QUESTION &&
    !/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/.test(question) && !localVideoOnly(question)
}

/** Seconds or a clock. Reject typos such as 1:90 instead of normalising them on Send. */
export function reviewTime(value: string): number | undefined {
  const raw = value.trim()
  if (!/^(?:\d+|(?:\d{1,2}:)?[0-5]?\d:[0-5]?\d)(?:\.\d{1,6})?$/.test(raw)) return
  const seconds = parseClock(raw)
  return seconds === undefined ? undefined : Number(seconds.toFixed(6))
}

/** A custom range may narrow, but never expand, the original link's time bounds. */
export function validReviewRange(source: ReviewSource, range: ReviewRange): boolean {
  return range.key === source.key && [range.start, range.end].every(t => Number.isFinite(t) && t === Number(t.toFixed(6))) &&
    range.start >= (source.start ?? 0) && range.end <= (source.end ?? 86400) && range.end > range.start
}

export function reviewClock(seconds: number): string {
  return Number.isInteger(seconds) ? clock(seconds) : sampleClock(seconds)
}

/** Keep just the effective range in the confirmation and report. Identity stays bound to the original source. */
export function withReviewRange(source: ReviewSource, range: ReviewRange): ReviewSource {
  const name = source.kind === 'youtube' ? 'YouTube · ' + new URL(source.uri!).searchParams.get('v') : source.label
  return { ...source, start: range.start, end: range.end, label: name + ' · ' + reviewClock(range.start) + '–' + reviewClock(range.end) }
}

const mediaTypes: Record<string, string> = {
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/mov', avi: 'video/avi', mpeg: 'video/mpeg', mpg: 'video/mpg',
  flv: 'video/x-flv', wmv: 'video/wmv', '3gp': 'video/3gpp',
  wav: 'audio/wav', mp3: 'audio/mp3', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg',
  m4a: 'audio/m4a', aiff: 'audio/aiff', aif: 'audio/aiff', opus: 'audio/opus', weba: 'audio/webm',
}

function mediaType(path: string): string | undefined {
  const ext = path.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
  return ext && Object.hasOwn(mediaTypes, ext) ? mediaTypes[ext] : undefined
}

/** Give the API a public media reference, never a redirector, full page, credentials or a signed URL. */
function linkSource(raw: string): Omit<ReviewSource, 'id'> | undefined {
  const yt = parseYouTube(raw)
  if (yt) {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw)
    const begin = url.searchParams.get('t') ?? url.searchParams.get('start') ?? new URLSearchParams(url.hash.slice(1)).get('t')
    const stop = url.searchParams.get('end')
    const start = yt.start || undefined
    const end = parseClock(stop)
    // A mistyped range must never silently turn into a billable whole-video review.
    if ((begin !== null && (yt.start === undefined || !Number.isFinite(yt.start) || yt.start >= 86400)) ||
        (stop !== null && (!end || end > 86400 || end <= (start || 0)))) return
    return {
      key: 'yt:' + yt.id + (start ? '@' + start : '') + (end ? '-' + end : ''), kind: 'youtube', local: false, uri: yt.watch, start, end,
      label: 'YouTube · ' + yt.id + (end ? ' · ' + reviewClock(start || 0) + '–' + reviewClock(end) : start ? ' · from ' + reviewClock(start) : ''),
    }
  }
  if (!/^https:\/\//i.test(raw) || /[\\?#@]/.test(raw) || raw.length > 2048) return
  let url: URL
  try { url = new URL(raw) } catch { return }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname) ||
      /(?:^|\.)(?:localhost|internal|local|test|invalid|home|lan|corp|youtube\.com|youtube-nocookie\.com|youtu\.be|googlevideo\.com)$/i.test(url.hostname)) return
  const mime = mediaType(url.pathname)
  if (!mime) return
  return { key: 'url:' + url.href, label: url.hostname + url.pathname, kind: mime.startsWith('audio/') ? 'audio' : 'video',
    local: false, uri: url.href, mime }
}

/** Identical choices on both sides of IPC. Only the original message supplies paths and addresses. */
export function reviewSources(text: string, files: readonly Attachment[]): ReviewSource[] {
  const sources = new Map<string, Omit<ReviewSource, 'id'>>()
  const links = /(?:^|[\s(<"'‘“\[])(https?:\/\/[^\s<>"')\]]+|(?:(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com|youtu\.be)\/[^\s<>"')\]]+)/gi
  for (const match of text.matchAll(links)) {
    const source = linkSource(match[1].replace(/[.,;:!?‘’”]+$/, ''))
    if (source) sources.set(source.key, source)
  }
  const names = distinctNames(files.map(f => ({ path: f.path, name: f.path.split(/[\\/]/).pop()! })))
  for (const [i, file] of files.entries()) {
    const mime = mediaType(file.path)
    if (!mime || file.kind !== 'file' || file.folder) continue
    const label = names[i].replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '')
    const key = 'file:' + file.path
    sources.set(key, { key, label, kind: mime.startsWith('audio/') ? 'audio' : 'video', path: file.path, mime, local: true })
  }
  return [...sources.values()].map((s, i) => ({ ...s, id: 'M' + (i + 1) }))
}
