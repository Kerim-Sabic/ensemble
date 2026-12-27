// YouTube for the team, read only: a channel's figures, its uploads and the details of videos, through the
// YouTube Data API v3. The lead calls youtubeTools(slug, get) once per connected account; every tool calls get()
// when it runs, so a refreshed or withdrawn sign-in counts at once. Credentials go only into request headers to one
// fixed host, and never into what a tool returns or into an error.
//
// Two kinds of access, either or both per account:
//   GOOGLE_ACCESS_TOKEN  the owner's Google sign-in (Authorization: Bearer); needed for "mine", sees private uploads.
//   YOUTUBE_API_KEY      a public API key (X-Goog-Api-Key header, so the key never sits in a URL); public data only.
//
// What the API offers, checked in Google's own reference pages on 2026-12-15:
//   channels.list       https://developers.google.com/youtube/v3/docs/channels/list       (1 unit; filters mine, id, forHandle, forUsername)
//   playlistItems.list  https://developers.google.com/youtube/v3/docs/playlistItems/list  (1 unit; maxResults 0 to 50; pageToken)
//   videos.list         https://developers.google.com/youtube/v3/docs/videos/list         (1 unit; up to 50 ids; maxWidth for the player size)
//   videos resource     https://developers.google.com/youtube/v3/docs/videos              (ISO 8601 duration; counts as strings)
//   errors              https://developers.google.com/youtube/v3/docs/errors and .../docs/core_errors (keyInvalid 400, quotaExceeded 403)
//   quota               https://developers.google.com/youtube/data/determine_quota_cost.md.txt (each list above is 1 unit; resets midnight PT)
//   API key header      https://docs.cloud.google.com/docs/authentication/api-keys-use ("use the x-goog-api-key HTTP header";
//                       the key= parameter "exposes your key to theft through URL scans"). YouTube's own pages show only key=,
//                       so on 2026-12-15 a made-up key was sent both ways to channels.list: both came back 400 API_KEY_INVALID,
//                       while no key at all came back 403 forbidden, so YouTube reads the header.
// A channel's uploads are the playlist named in contentDetails.relatedPlaylists.uploads, newest first. The API has no
// Shorts flag, so "short" is inferred: square or vertical and at most 3 minutes for uploads after 15 Oct 2024, 60 seconds
// before (https://support.google.com/youtube/answer/15424877). The player size that tells the shape apart is returned
// only when YouTube knows the aspect ratio. search.list is never used.
import { z } from 'zod'
import type { TeamTool } from './providers/types'

/** The one function that reaches the network. Tests hand in a fake. */
export type YoutubeFetch = (url: string, init: RequestInit) => Promise<Response>

export interface YoutubeOptions {
  fetch?: YoutubeFetch
  /** Per request, in milliseconds. */
  timeoutMs?: number
  /** The clock, for the observation date. */
  now?: () => Date
}

export const YOUTUBE_LIMITS = {
  timeoutMs: 15000,
  bodyBytes: 2_000_000,
  uploadsDefault: 50,
  uploadsMax: 200,
  ids: 50,
  title: 100,
  description: 600,
  channelDescription: 300,
  tags: 12,
  output: 90000,
} as const

const HOST = 'https://www.googleapis.com'
const BASE = `${HOST}/youtube/v3/`
type Endpoint = 'channels' | 'playlistItems' | 'videos'
const ENDPOINTS: ReadonlySet<string> = new Set<Endpoint>(['channels', 'playlistItems', 'videos'])
/** A well-known public channel (Google for Developers), read by testYoutube to prove an API key works. */
export const YOUTUBE_PROBE_CHANNEL = 'UC_x5XG1OV2P6uZZ5FSM9Ttw'

const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const HANDLE = /^@?[\p{L}\p{M}\p{N}._·-]{3,30}$/u
const USERNAME = /^[A-Za-z0-9]{1,40}$/
const PAGE_TOKEN = /^[A-Za-z0-9_-]{1,256}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const CREDENTIAL = /^[\x21-\x7e]{8,4096}$/

/** An error whose message is safe to show to an agent or a person: no credential, no request address. */
export class YoutubeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'YoutubeError'
  }
}

const NO_ACCESS = 'This YouTube connection has no API key and no Google sign-in. Add one in Settings › Connected apps.'
const NEEDS_OWNER =
  'Your own channel ("mine") needs the Google sign-in; this connection has only a public API key. Name the channel instead: an @handle, a channel ID (UC…) or a channel link.'

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

function redact(text: string, secrets: string[]): string {
  let out = text
  for (const s of secrets) if (s) out = out.split(s).join('[hidden]')
  return out
}

// ── credentials ──

interface Access {
  owner: boolean
  headers: Record<string, string>
}

interface Grant {
  token?: Access
  key?: Access
  secrets: string[]
}

function credential(values: Record<string, string>, name: string): string | undefined {
  const raw = values[name]
  if (raw === undefined || raw === null) return undefined
  const v = String(raw).trim()
  if (!v) return undefined
  if (!CREDENTIAL.test(v)) throw new YoutubeError(`The saved ${name === 'YOUTUBE_API_KEY' ? 'YouTube API key' : 'Google sign-in'} is not in a usable form. Connect YouTube again in Settings › Connected apps.`)
  return v
}

function grantOf(values: Record<string, string>): Grant {
  const token = credential(values, 'GOOGLE_ACCESS_TOKEN')
  const key = credential(values, 'YOUTUBE_API_KEY')
  return {
    token: token ? { owner: true, headers: { Authorization: `Bearer ${token}` } } : undefined,
    key: key ? { owner: false, headers: { 'X-Goog-Api-Key': key } } : undefined,
    secrets: [token, key].filter((s): s is string => !!s),
  }
}

async function grantFrom(get: () => Promise<Record<string, string>>): Promise<Grant> {
  let values: Record<string, string>
  try {
    values = await get()
  } catch (e) {
    throw new YoutubeError(`This YouTube connection is not available right now: ${clip(String((e as Error)?.message || 'no reason given'), 200)}`)
  }
  if (!values || typeof values !== 'object') throw new YoutubeError(NO_ACCESS)
  const g = grantOf(values)
  if (!g.token && !g.key) throw new YoutubeError(NO_ACCESS)
  return g
}

// ── the request ──

interface Call {
  fetch: YoutubeFetch
  timeoutMs: number
  grant: Grant
  signal?: AbortSignal
}

async function readCapped(res: Response, cap: number): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > cap) {
      await reader.cancel().catch(() => undefined)
      throw new YoutubeError(`YouTube sent more than ${Math.round(cap / 1e6)} MB in one answer, so it was not read.`)
    }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.byteLength
  }
  return new TextDecoder().decode(all)
}

function failure(status: number, body: unknown, secrets: string[]): YoutubeError {
  const err = (body as { error?: { message?: unknown; errors?: { reason?: unknown }[]; details?: { reason?: unknown }[]; status?: unknown } })?.error
  const reasons = [...(err?.errors || []).map((e) => e?.reason), ...(err?.details || []).map((d) => d?.reason), err?.status]
    .filter((r): r is string => typeof r === 'string' && /^[A-Za-z_]{1,64}$/.test(r))
  const has = (...names: string[]): boolean => reasons.some((r) => names.includes(r))
  const said = typeof err?.message === 'string' ? clip(redact(err.message, secrets).replace(/\s+/g, ' ').trim(), 240) : ''
  const tail = said ? ` YouTube said: “${said}”` : ''
  let text: string
  if (has('quotaExceeded', 'dailyLimitExceeded'))
    text = 'The YouTube API quota for this key or sign-in is used up for today. It resets at midnight Pacific time.'
  else if (has('rateLimitExceeded', 'userRateLimitExceeded', 'RATE_LIMIT_EXCEEDED')) text = 'YouTube is limiting requests right now. Try again in a minute.'
  else if (has('keyInvalid', 'keyExpired', 'API_KEY_INVALID', 'API_KEY_EXPIRED') || (status === 400 && /api key/i.test(said)))
    text = 'The YouTube API key was not accepted (wrong, expired or deleted). Check it in Settings › Connected apps.'
  else if (has('accessNotConfigured', 'SERVICE_DISABLED'))
    text = 'The YouTube Data API v3 is not turned on for this key’s Google Cloud project. Turn it on in the Google Cloud console.'
  else if (has('ipRefererBlocked', 'API_KEY_SERVICE_BLOCKED', 'API_KEY_HTTP_REFERRER_BLOCKED', 'API_KEY_IP_ADDRESS_BLOCKED', 'API_KEY_ANDROID_APP_BLOCKED', 'API_KEY_IOS_APP_BLOCKED'))
    text = 'The YouTube API key is restricted in a way that blocks this app. Allow the YouTube Data API v3 for it, without referrer or app limits.'
  else if (status === 401) text = 'The Google sign-in for YouTube is no longer valid. Sign in again in Settings › Connected apps.'
  else if (has('insufficientPermissions', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'))
    text = 'The Google sign-in does not include permission to read YouTube. Sign in again and allow YouTube access.'
  else if (has('channelNotFound')) text = 'YouTube found no such channel.'
  else if (has('playlistNotFound')) text = 'YouTube found no uploads list for that channel (it may be closed or have no uploads).'
  else if (has('videoNotFound')) text = 'YouTube found no such video.'
  else if (has('channelClosed', 'channelSuspended')) text = 'That YouTube channel is closed or suspended.'
  else if (has('playlistItemsNotAccessible', 'playlistForbidden', 'forbidden'))
    text = 'YouTube did not allow this read with this access (private uploads need the owner’s sign-in).'
  else if (status === 429) text = 'YouTube is limiting requests right now. Try again in a minute.'
  else if (status >= 500) text = `YouTube is having trouble (HTTP ${status}). Try again later.`
  else text = `YouTube refused the request (HTTP ${status}${reasons[0] ? `, ${reasons[0]}` : ''}).`
  return new YoutubeError(text + tail)
}

type Json = Record<string, unknown>

async function request(c: Call, access: Access, endpoint: Endpoint, params: Record<string, string>): Promise<Json> {
  if (!ENDPOINTS.has(endpoint)) throw new YoutubeError('That YouTube read is not offered.')
  const url = new URL(endpoint, BASE)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  if (url.origin !== HOST || !url.pathname.startsWith('/youtube/v3/') || url.username || url.password) throw new YoutubeError('That YouTube address is not allowed.')
  if (c.signal?.aborted) throw new YoutubeError('Stopped before YouTube was asked.')
  const timeout = AbortSignal.timeout(c.timeoutMs)
  const signal = c.signal ? AbortSignal.any([c.signal, timeout]) : timeout
  let res: Response
  try {
    res = await c.fetch(url.toString(), {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/json', ...access.headers },
      signal,
    })
  } catch {
    if (c.signal?.aborted) throw new YoutubeError('Stopped while waiting for YouTube.')
    if (timeout.aborted) throw new YoutubeError(`YouTube did not answer within ${Math.max(1, Math.round(c.timeoutMs / 1000))} seconds.`)
    throw new YoutubeError('Could not reach YouTube (no connection, or YouTube answered with a redirect, which is refused).')
  }
  if ((res.status >= 300 && res.status < 400) || res.type === 'opaqueredirect' || res.redirected) {
    await res.body?.cancel().catch(() => undefined)
    throw new YoutubeError('YouTube answered with a redirect, which is refused.')
  }
  let text: string
  try {
    text = await readCapped(res, YOUTUBE_LIMITS.bodyBytes)
  } catch (e) {
    if (e instanceof YoutubeError) throw e
    if (c.signal?.aborted) throw new YoutubeError('Stopped while reading YouTube’s answer.')
    if (timeout.aborted) throw new YoutubeError(`YouTube did not finish answering within ${Math.max(1, Math.round(c.timeoutMs / 1000))} seconds.`)
    throw new YoutubeError('YouTube’s answer broke off.')
  }
  let body: unknown = null
  try {
    body = JSON.parse(text)
  } catch {
    body = null
  }
  if (!res.ok) throw failure(res.status, body, c.grant.secrets)
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new YoutubeError('YouTube sent an answer that is not the JSON expected.')
  return body as Json
}

/** One read. "mine" goes with the owner's sign-in only. Anything else uses the sign-in if there is one and falls back to the API key when the sign-in has run out. */
async function read(c: Call, endpoint: Endpoint, params: Record<string, string>, mine = false): Promise<Json> {
  const { token, key } = c.grant
  if (mine) {
    if (!token) throw new YoutubeError(key ? NEEDS_OWNER : NO_ACCESS)
    return request(c, token, endpoint, params)
  }
  const first = token || key
  if (!first) throw new YoutubeError(NO_ACCESS)
  try {
    return await request(c, first, endpoint, params)
  } catch (e) {
    if (first === token && key && e instanceof YoutubeError && /no longer valid/.test(e.message)) return request(c, key, endpoint, params)
    throw e
  }
}

// ── reading what was asked for ──

export type ChannelRef = { mine: true } | { id: string } | { handle: string } | { username: string }

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'])
const CHANNEL_HELP = 'Name a channel as an @handle (like @GoogleDevelopers), a channel ID (UC followed by 22 characters) or a channel link.'

/** What a person or an agent wrote for a channel, as a lookup. Throws a YoutubeError for anything it cannot read. Never contacts anything. */
export function channelRef(input: unknown): ChannelRef {
  const s = typeof input === 'string' ? input.trim() : ''
  if (!s || /^(mine|me|my channel|my own|own)$/i.test(s)) return { mine: true }
  if (s.length > 300) throw new YoutubeError(`That channel name is too long. ${CHANNEL_HELP}`)
  if (CHANNEL_ID.test(s)) return { id: s }
  const looksLikeUrl = /^(https?:\/\/)?([a-z0-9-]+\.)?youtube\.com\//i.test(s) || /^https?:\/\//i.test(s)
  if (looksLikeUrl) {
    let u: URL
    try {
      u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`)
    } catch {
      throw new YoutubeError(`That link could not be read. ${CHANNEL_HELP}`)
    }
    if (u.hostname === 'youtu.be' || (YOUTUBE_HOSTS.has(u.hostname.toLowerCase()) && /^\/(watch|shorts|live|embed)\b/.test(u.pathname)))
      throw new YoutubeError('That is a link to a video, not a channel. Use the videos tool for it, or name the channel.')
    if (!YOUTUBE_HOSTS.has(u.hostname.toLowerCase())) throw new YoutubeError(`Only youtube.com links are read. ${CHANNEL_HELP}`)
    const parts = u.pathname.split('/').filter(Boolean).map((p) => {
      try {
        return decodeURIComponent(p)
      } catch {
        return p
      }
    })
    if (parts[0]?.startsWith('@') && HANDLE.test(parts[0])) return { handle: parts[0] }
    if (parts[0] === 'channel' && parts[1] && CHANNEL_ID.test(parts[1])) return { id: parts[1] }
    if (parts[0] === 'user' && parts[1] && USERNAME.test(parts[1])) return { username: parts[1] }
    if (parts[0] === 'c') throw new YoutubeError('Old custom links (youtube.com/c/…) cannot be looked up cheaply. Use the channel’s @handle or its channel ID instead.')
    throw new YoutubeError(`That youtube.com link is not a channel link. ${CHANNEL_HELP}`)
  }
  if (HANDLE.test(s)) return { handle: s.startsWith('@') ? s : `@${s}` }
  throw new YoutubeError(`“${clip(s, 60)}” is not a channel YouTube can look up. ${CHANNEL_HELP}`)
}

/** Video IDs from IDs and links, separated by commas, spaces or new lines. Throws for anything that is not one. */
export function videoIds(input: unknown): string[] {
  const list = Array.isArray(input) ? input.map(String) : typeof input === 'string' ? input.split(/[\s,]+/) : []
  const out: string[] = []
  for (const raw of list.map((x) => x.trim()).filter(Boolean)) {
    let id: string | null = VIDEO_ID.test(raw) ? raw : null
    if (!id && raw.length <= 300) {
      try {
        const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
        const host = u.hostname.toLowerCase()
        if (host === 'youtu.be') id = u.pathname.split('/')[1] || null
        else if (YOUTUBE_HOSTS.has(host)) {
          const parts = u.pathname.split('/').filter(Boolean)
          id = parts[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'live', 'embed'].includes(parts[0]) ? parts[1] || null : null
        }
      } catch {
        id = null
      }
      if (id && !VIDEO_ID.test(id)) id = null
    }
    if (!id) throw new YoutubeError(`“${clip(raw, 60)}” is not a YouTube video ID or video link.`)
    if (!out.includes(id)) out.push(id)
  }
  if (!out.length) throw new YoutubeError('Give at least one YouTube video ID or video link.')
  if (out.length > YOUTUBE_LIMITS.ids) throw new YoutubeError(`At most ${YOUTUBE_LIMITS.ids} videos at a time; ${out.length} were given.`)
  return out
}

/** Seconds in an ISO 8601 duration as YouTube writes it (PT1H2M3S, P1DT2H, P0D). null when it is not one. */
export function isoSeconds(d: unknown): number | null {
  if (typeof d !== 'string') return null
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(d)
  if (!m || d === 'P' || d.endsWith('T')) return null
  const [, w, day, h, min, sec] = m
  return Math.round((+(w || 0) * 7 + +(day || 0)) * 86400 + +(h || 0) * 3600 + +(min || 0) * 60 + +(sec || 0))
}

const count = (v: unknown): number | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  const n = Number(v)
  return Number.isSafeInteger(n) && n >= 0 ? n : null
}
const str = (v: unknown, n = 200): string => (typeof v === 'string' ? clip(v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ''), n) : '')
const iso = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/.test(v) ? v : null)
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const items = (body: Json): Json[] => (Array.isArray(body.items) ? body.items.filter((i): i is Json => !!i && typeof i === 'object') : [])

export type VideoFormat = 'short' | 'video' | 'live'
export type Shape = 'vertical' | 'square' | 'wide'

/** Uploads from this day on may be Shorts of up to 3 minutes; before it, 60 seconds. */
export const THREE_MINUTE_SHORTS = '2024-10-15'

/**
 * How a video is classed for channel study. The API has no Shorts flag: short means square or vertical and at most
 * 3 minutes (60 seconds for uploads before 15 Oct 2024), or at most 60 seconds when YouTube does not report the shape.
 */
export function formatOf(seconds: number | null, shape: Shape | null, live: boolean, published?: string | null): VideoFormat {
  if (live) return 'live'
  if (seconds !== null && seconds > 0) {
    const limit = published && published.slice(0, 10) < THREE_MINUTE_SHORTS ? 60 : 180
    if (shape && shape !== 'wide' && seconds <= limit) return 'short'
    if (!shape && seconds <= 60) return 'short'
  }
  return 'video'
}

function shapeOf(player: Json): Shape | null {
  const w = Number(player.embedWidth)
  const h = Number(player.embedHeight)
  if (!(w > 0 && h > 0)) return null
  const r = w / h
  return r < 0.95 ? 'vertical' : r <= 1.05 ? 'square' : 'wide'
}

export interface VideoRow {
  id: string
  format: VideoFormat
  /** Day published, UTC, YYYY-MM-DD (the form channel study takes). */
  published: string | null
  seconds: number | null
  views: number | null
  likes: number | null
  comments: number | null
  title: string
  publishedAt: string | null
  shape: Shape | null
  privacy?: string
  live?: { start?: string; end?: string; scheduled?: string; state?: string }
}

function videoRow(v: Json, fallbackPublished: string | null): VideoRow | null {
  const id = typeof v.id === 'string' && VIDEO_ID.test(v.id) ? v.id : null
  if (!id) return null
  const sn = obj(v.snippet)
  const cd = obj(v.contentDetails)
  const st = obj(v.statistics)
  const ls = obj(v.liveStreamingDetails)
  const status = obj(v.status)
  const seconds = isoSeconds(cd.duration)
  const shape = shapeOf(obj(v.player))
  const broadcast = typeof sn.liveBroadcastContent === 'string' ? sn.liveBroadcastContent : 'none'
  const isLive = broadcast === 'live' || broadcast === 'upcoming' || !!iso(ls.actualStartTime) || !!iso(ls.scheduledStartTime)
  const publishedAt = iso(sn.publishedAt) || fallbackPublished
  const row: VideoRow = {
    id,
    format: formatOf(seconds, shape, isLive, publishedAt),
    published: publishedAt ? publishedAt.slice(0, 10) : null,
    seconds: seconds && seconds > 0 ? seconds : null,
    views: count(st.viewCount),
    likes: count(st.likeCount),
    comments: count(st.commentCount),
    title: str(sn.title, YOUTUBE_LIMITS.title),
    publishedAt,
    shape,
  }
  if (typeof status.privacyStatus === 'string' && status.privacyStatus !== 'public') row.privacy = str(status.privacyStatus, 20)
  if (isLive) {
    row.live = {}
    if (iso(ls.actualStartTime)) row.live.start = ls.actualStartTime as string
    if (iso(ls.actualEndTime)) row.live.end = ls.actualEndTime as string
    if (iso(ls.scheduledStartTime)) row.live.scheduled = ls.scheduledStartTime as string
    if (broadcast !== 'none') row.live.state = str(broadcast, 20)
  }
  return row
}

const VIDEO_PARTS = 'snippet,contentDetails,statistics,liveStreamingDetails,status,player'

async function videosById(c: Call, ids: string[]): Promise<Map<string, Json>> {
  const found = new Map<string, Json>()
  for (let i = 0; i < ids.length; i += YOUTUBE_LIMITS.ids) {
    const batch = ids.slice(i, i + YOUTUBE_LIMITS.ids)
    // maxWidth makes YouTube size the embedded player to the video's own shape, which is how vertical is told apart.
    const body = await read(c, 'videos', { part: VIDEO_PARTS, id: batch.join(','), maxWidth: '1000', maxResults: String(batch.length) })
    for (const v of items(body)) if (typeof v.id === 'string' && batch.includes(v.id)) found.set(v.id, v)
  }
  return found
}

interface ChannelInfo {
  id: string
  title: string
  handle: string | null
  created: string | null
  country?: string
  subscribers: number | null
  subscribersHidden: boolean
  views: number | null
  videos: number | null
  uploadsPlaylist: string | null
  description: string
}

async function findChannel(c: Call, ref: ChannelRef): Promise<ChannelInfo> {
  const params: Record<string, string> = { part: 'snippet,contentDetails,statistics' }
  let mine = false
  if ('mine' in ref) {
    params.mine = 'true'
    mine = true
  } else if ('id' in ref) params.id = ref.id
  else if ('handle' in ref) params.forHandle = ref.handle
  else params.forUsername = ref.username
  const body = await read(c, 'channels', params, mine)
  const ch = items(body)[0]
  if (!ch || typeof ch.id !== 'string' || !CHANNEL_ID.test(ch.id)) {
    if (mine) throw new YoutubeError('The signed-in Google account has no YouTube channel. When signing in, choose the account (or brand account) that owns the channel.')
    const what = 'id' in ref ? ref.id : 'handle' in ref ? ref.handle : 'username' in ref ? `user ${ref.username}` : ''
    throw new YoutubeError(`YouTube found no channel for ${what}.`)
  }
  const sn = obj(ch.snippet)
  const st = obj(ch.statistics)
  const uploads = obj(obj(ch.contentDetails).relatedPlaylists).uploads
  const info: ChannelInfo = {
    id: ch.id,
    title: str(sn.title, 120),
    handle: typeof sn.customUrl === 'string' ? str(sn.customUrl, 40) : null,
    created: iso(sn.publishedAt),
    subscribers: st.hiddenSubscriberCount === true ? null : count(st.subscriberCount),
    subscribersHidden: st.hiddenSubscriberCount === true,
    views: count(st.viewCount),
    videos: count(st.videoCount),
    uploadsPlaylist: typeof uploads === 'string' && /^[A-Za-z0-9_-]{2,64}$/.test(uploads) ? uploads : null,
    description: str(sn.description, YOUTUBE_LIMITS.channelDescription),
  }
  if (typeof sn.country === 'string' && /^[A-Z]{2}$/.test(sn.country)) info.country = sn.country
  return info
}

const day = (d: Date): string => d.toISOString().slice(0, 10)

function finish(summary: string, data: unknown): string {
  const json = JSON.stringify(data)
  const text = `${summary}\n${json}`
  return text.length > YOUTUBE_LIMITS.output ? `${text.slice(0, YOUTUBE_LIMITS.output)}\n[Cut at ${YOUTUBE_LIMITS.output} characters; ask for fewer.]` : text
}

function safe(e: unknown): never {
  if (e instanceof YoutubeError) throw e
  throw new YoutubeError(`The YouTube tool failed unexpectedly (${e instanceof Error ? e.name : 'unknown'}).`)
}

// ── the tools ──

/**
 * The read-only YouTube tools for one connected account. `slug` names the account in the tool names (slug_channel,
 * slug_uploads, slug_videos); `get` returns the account's current credential values and is called on every run.
 */
export function youtubeTools(slug: string, get: () => Promise<Record<string, string>>, options: YoutubeOptions = {}): TeamTool[] {
  const prefix = String(slug || 'youtube').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'youtube'
  const fetcher: YoutubeFetch = options.fetch || ((url, init) => fetch(url, init))
  const timeoutMs = options.timeoutMs ?? YOUTUBE_LIMITS.timeoutMs
  const now = options.now || (() => new Date())
  const who = `the YouTube connection “${prefix}”`
  const open = async (signal?: AbortSignal): Promise<Call> => ({ fetch: fetcher, timeoutMs, grant: await grantFrom(get), signal })
  const channelArg = z
    .string()
    .optional()
    .describe('An @handle, a channel ID (UC…), a youtube.com channel link, or "mine" for the signed-in owner’s own channel (the default when left out)')

  return [
    {
      name: `${prefix}_channel`,
      description: `Read one YouTube channel through ${who}: title, @handle, when it was created, subscribers, total views and number of videos. Read only. "mine" needs the owner's Google sign-in; any public channel works with either access. Costs 1 unit of the daily YouTube quota.`,
      schema: { channel: channelArg },
      run: async (a, signal) => {
        try {
          const c = await open(signal)
          const ch = await findChannel(c, channelRef(a.channel))
          const shown: Partial<ChannelInfo> = { ...ch }
          delete shown.uploadsPlaylist
          const subs = ch.subscribersHidden ? 'subscriber count hidden' : `${ch.subscribers ?? '?'} subscribers`
          return finish(`${ch.title}${ch.handle ? ` (${ch.handle})` : ''}: ${subs}, ${ch.views ?? '?'} views, ${ch.videos ?? '?'} videos. Counts as of ${day(now())} (UTC).`, { observed: day(now()), channel: shown })
        } catch (e) {
          safe(e)
        }
      },
    },
    {
      name: `${prefix}_uploads`,
      description: `List a YouTube channel's uploads, newest first, through ${who}, each with views, likes, comments, length in seconds, publish time and a format (short, video or live). Read only. The result is JSON with "observed" (UTC date) and "uploads" rows whose id, format, published, seconds and views fit channel_study directly. Format is inferred, as YouTube's API has no Shorts flag: live when YouTube reports a live broadcast or premiere; short when vertical or square and at most 3 minutes; otherwise video. Up to ${YOUTUBE_LIMITS.uploadsMax} per call; pass "next" back as "cursor" for more. Private and unlisted uploads appear only with the owner's sign-in on their own channel. Costs about 2 quota units per 50 uploads.`,
      schema: {
        channel: channelArg,
        limit: z.number().int().min(1).max(500).optional().describe(`How many uploads, newest first (default ${YOUTUBE_LIMITS.uploadsDefault}, at most ${YOUTUBE_LIMITS.uploadsMax} per call)`),
        since: z.string().optional().describe('Only uploads published on or after this day, YYYY-MM-DD'),
        cursor: z.string().optional().describe('The "next" value from an earlier call, to continue the list'),
      },
      run: async (a, signal) => {
        try {
          const limit = Math.min(YOUTUBE_LIMITS.uploadsMax, Math.max(1, Math.floor(Number(a.limit) || YOUTUBE_LIMITS.uploadsDefault)))
          const since = typeof a.since === 'string' && a.since.trim() ? a.since.trim() : null
          if (since && (!DATE.test(since) || Number.isNaN(Date.parse(`${since}T00:00:00Z`)))) throw new YoutubeError('"since" must be a day written YYYY-MM-DD.')
          const cursor = typeof a.cursor === 'string' && a.cursor.trim() ? a.cursor.trim() : null
          if (cursor && !PAGE_TOKEN.test(cursor)) throw new YoutubeError('That cursor is not one this tool gave out.')
          const ref = channelRef(a.channel)
          const c = await open(signal)
          const ch = await findChannel(c, ref)
          if (!ch.uploadsPlaylist) throw new YoutubeError(`YouTube lists no uploads for ${ch.title}.`)
          const order: { id: string; at: string | null }[] = []
          let next: string | null = cursor
          let older = false
          for (let page = 0; page < Math.ceil(YOUTUBE_LIMITS.uploadsMax / 50) + 1 && order.length < limit; page++) {
            const params: Record<string, string> = { part: 'contentDetails', playlistId: ch.uploadsPlaylist, maxResults: String(Math.min(50, limit - order.length)) }
            if (next) params.pageToken = next
            const body = await read(c, 'playlistItems', params, 'mine' in ref)
            for (const it of items(body)) {
              const cd = obj(it.contentDetails)
              const id = typeof cd.videoId === 'string' && VIDEO_ID.test(cd.videoId) ? cd.videoId : null
              if (!id || order.some((o) => o.id === id)) continue
              const at = iso(cd.videoPublishedAt)
              if (since && at && at.slice(0, 10) < since) {
                older = true
                continue
              }
              order.push({ id, at })
            }
            next = typeof body.nextPageToken === 'string' && PAGE_TOKEN.test(body.nextPageToken) ? body.nextPageToken : null
            if (!next || older) break
          }
          const details = await videosById(
            c,
            order.map((o) => o.id),
          )
          const rows: VideoRow[] = []
          let missing = 0
          for (const o of order) {
            const v = details.get(o.id)
            const row = v ? videoRow(v, o.at) : null
            if (row && (!since || !row.published || row.published >= since)) rows.push(row)
            else if (!row) missing++
          }
          const observed = day(now())
          const shown = { id: ch.id, title: ch.title, handle: ch.handle, subscribers: ch.subscribers, views: ch.views, videos: ch.videos }
          const more = older ? null : next
          const data: Record<string, unknown> = { observed, channel: shown, uploads: rows }
          if (more) data.next = more
          if (missing) data.unavailable = missing
          const kinds = (['short', 'video', 'live'] as const).map((k) => `${rows.filter((r) => r.format === k).length} ${k}`).join(', ')
          const summary = `${ch.title}${ch.handle ? ` (${ch.handle})` : ''}: ${rows.length} uploads, newest first (${kinds})${since ? ` since ${since}` : ''}. Counts as of ${observed} (UTC).${more ? ' More are available: pass "next" as "cursor".' : ' That is the end of the list.'}${missing ? ` ${missing} listed uploads could not be read (deleted or private).` : ''}`
          return finish(summary, data)
        } catch (e) {
          safe(e)
        }
      },
    },
    {
      name: `${prefix}_videos`,
      description: `Read up to ${YOUTUBE_LIMITS.ids} YouTube videos by ID or link through ${who}: title, channel, publish time, length, views, likes, comments, format (short, video or live, inferred as in the uploads tool), tags and the start of the description. Read only. Costs 1 quota unit per call.`,
      schema: {
        videos: z.string().describe('Video IDs or links (youtube.com/watch?v=…, youtu.be/…, /shorts/…), separated by commas or spaces'),
      },
      run: async (a, signal) => {
        try {
          const ids = videoIds(a.videos)
          const c = await open(signal)
          const found = await videosById(c, ids)
          const rows: (VideoRow & { channel: { id: string; title: string }; tags?: string[]; description: string })[] = []
          const missing: string[] = []
          for (const id of ids) {
            const v = found.get(id)
            const row = v ? videoRow(v, null) : null
            if (!v || !row) {
              missing.push(id)
              continue
            }
            const sn = obj(v.snippet)
            const tags = Array.isArray(sn.tags) ? sn.tags.filter((t): t is string => typeof t === 'string').slice(0, YOUTUBE_LIMITS.tags).map((t) => clip(t, 40)) : []
            rows.push({
              ...row,
              channel: { id: typeof sn.channelId === 'string' && CHANNEL_ID.test(sn.channelId) ? sn.channelId : '', title: str(sn.channelTitle, 120) },
              ...(tags.length ? { tags } : {}),
              description: str(sn.description, YOUTUBE_LIMITS.description),
            })
          }
          const observed = day(now())
          const data: Record<string, unknown> = { observed, videos: rows }
          if (missing.length) data.notFound = missing
          return finish(
            `${rows.length} of ${ids.length} videos read. Counts as of ${observed} (UTC).${missing.length ? ` Not found or not visible with this access: ${missing.join(', ')}.` : ''}`,
            data,
          )
        } catch (e) {
          safe(e)
        }
      },
    },
  ]
}

/**
 * Proves the values work with one real, safe read. The owner's sign-in must reach their own channel; an API key must
 * read a public channel. Both are tried when both are given. Throws a YoutubeError with a message safe to show.
 */
export async function testYoutube(values: Record<string, string>, options: YoutubeOptions = {}): Promise<string | undefined> {
  let channel: string | undefined
  try {
    const grant = grantOf(values || {})
    if (!grant.token && !grant.key) throw new YoutubeError('Add a YouTube API key, or sign in with Google.')
    const base = { fetch: options.fetch || ((url: string, init: RequestInit) => fetch(url, init)), timeoutMs: options.timeoutMs ?? YOUTUBE_LIMITS.timeoutMs }
    if (grant.token) {
      const c: Call = { ...base, grant: { token: grant.token, secrets: grant.secrets } }
      const body = await request(c, grant.token, 'channels', { part: 'id,snippet', mine: 'true' })
      const first = items(body)[0]
      if (!first || typeof first.id !== 'string') throw new YoutubeError('Signed in, but this Google account has no YouTube channel. Sign in again and choose the account (or brand account) that owns the channel.')
      const sn = obj(first.snippet)
      const handle = typeof sn.customUrl === 'string' && /^@[\p{L}\p{N}_.-]+$/u.test(sn.customUrl) ? sn.customUrl : first.id
      channel = [str(sn.title, 64), clip(handle, 44)].filter(Boolean).join(' · ').replace(/[\r\n\u202a-\u202e\u2066-\u2069]/g, ' ')
    }
    if (grant.key) {
      const c: Call = { ...base, grant: { key: grant.key, secrets: grant.secrets } }
      await request(c, grant.key, 'channels', { part: 'id', id: YOUTUBE_PROBE_CHANNEL })
    }
    return channel
  } catch (e) {
    safe(e)
  }
}
