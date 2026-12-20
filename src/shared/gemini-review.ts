import type { Attachment } from './types'
import { clock, parseClock, parseYouTube } from './youtube'

/** Only sent by a person, on this message. Do not persist or copy into a draft or a tool. */
export type GeminiReview = { accountId: string; connectorId: string; sources: string[] }

export type ReviewSource = {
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
function linkSource(raw: string): ReviewSource | undefined {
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
      label: 'YouTube · ' + yt.id + (end ? ' · ' + clock(start || 0) + '–' + clock(end) : start ? ' · from ' + clock(start) : ''),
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
  const sources = new Map<string, ReviewSource>()
  const links = /(?:^|[\s(<"'‘“\[])(https?:\/\/[^\s<>"')\]]+|(?:(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com|youtu\.be)\/[^\s<>"')\]]+)/gi
  for (const match of text.matchAll(links)) {
    const source = linkSource(match[1].replace(/[.,;:!?‘’”]+$/, ''))
    if (source) sources.set(source.key, source)
  }
  for (const file of files) {
    const mime = mediaType(file.path)
    if (!mime || file.kind !== 'file') continue
    const label = file.path.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '')
    const key = 'file:' + file.path
    sources.set(key, { key, label, kind: mime.startsWith('audio/') ? 'audio' : 'video', path: file.path, mime, local: true })
  }
  return [...sources.values()]
}
