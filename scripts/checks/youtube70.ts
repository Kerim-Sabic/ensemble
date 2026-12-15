// YouTube, read only (src/main/youtube70.ts): what is asked of YouTube, with which access, and what comes back. No
// network: a fake transport answers as the YouTube Data API v3 does (shapes from Google's reference pages, and the
// error bodies as googleapis.com returned them on 2026-12-15 for a made-up key). Channel, videos and credentials are
// invented.
import type { Ctx } from './ctx'
import {
  THREE_MINUTE_SHORTS,
  YOUTUBE_LIMITS,
  YOUTUBE_PROBE_CHANNEL,
  YoutubeError,
  channelRef,
  formatOf,
  isoSeconds,
  testYoutube,
  videoIds,
  youtubeTools,
  type YoutubeFetch,
} from '../../src/main/youtube70'
import { toolText, type TeamTool } from '../../src/main/providers/types'

const TOKEN = 'ya29.fake-owner-token-for-checks-0001'
const TOKEN2 = 'ya29.fake-owner-token-for-checks-0002'
const KEY = 'AIzaSyFakeKeyForChecksOnly00000000000000'
const CH = 'UC' + 'HarborAudioLab'.padEnd(22, '0')
const UPLOADS = 'UU' + 'HarborAudioLab'.padEnd(22, '0')
const OTHER = 'UC' + 'NorthwindLabs'.padEnd(22, '1')
const TOTAL = 230
const vid = (i: number): string => `v${String(i).padStart(10, '0')}`
const DELETED = vid(7)
const BASE = 'https://www.googleapis.com/youtube/v3/'

interface Seen {
  url: URL
  init: RequestInit
  headers: Record<string, string>
}

/** One upload as videos.list returns it. i = 0 is the newest; one day older per step. */
function video(i: number): Record<string, unknown> {
  const published = new Date(Date.UTC(2026, 11, 14) - i * 86400000).toISOString().replace('.000Z', 'Z')
  let duration = 'PT12M30S'
  let player: Record<string, string> = { embedWidth: '1000', embedHeight: '563' }
  let live: Record<string, string> | undefined
  if (i % 10 === 0) {
    duration = 'PT1H2M3S'
    live = { actualStartTime: published, actualEndTime: published }
  } else if (i % 3 === 0) {
    duration = i % 6 === 0 ? 'PT4M10S' : 'PT2M50S' // vertical: 2:50 is a Short, 4:10 is not
    player = { embedWidth: '1000', embedHeight: '1778' }
  } else if (i === 5) {
    duration = 'PT50S' // shape not reported, under a minute
    player = {}
  }
  return {
    kind: 'youtube#video',
    id: vid(i),
    snippet: {
      publishedAt: published,
      channelId: CH,
      title: i === 1 ? 'T'.repeat(300) : `Harbor session ${i}`,
      description: 'D'.repeat(2000),
      channelTitle: 'Harbor Audio Lab',
      tags: Array.from({ length: 30 }, (_, n) => `tag${n}`),
      liveBroadcastContent: 'none',
    },
    contentDetails: { duration, definition: 'hd', caption: 'false' },
    status: { privacyStatus: i === 2 ? 'unlisted' : 'public' },
    statistics: { viewCount: String(1000 + i), likeCount: String(10 + i), favoriteCount: '0', commentCount: String(i) },
    player: { embedHtml: '<iframe></iframe>', ...player },
    ...(live ? { liveStreamingDetails: live } : {}),
  }
}

const OLD_VERTICAL = {
  ...video(3),
  id: 'oldVertical',
  snippet: { ...(video(3).snippet as object), publishedAt: '2024-01-01T10:00:00Z' },
  contentDetails: { duration: 'PT2M0S' },
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=UTF-8' } })
}

const googleError = (code: number, message: string, reason: string, status: string, detail?: string): Response =>
  json(
    {
      error: {
        code,
        message,
        errors: [{ message, domain: 'global', reason }],
        status,
        ...(detail ? { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: detail, domain: 'googleapis.com' }] } : {}),
      },
    },
    code,
  )

/** A stand-in for googleapis.com. `override` answers first when it returns something. */
function fakeYoutube(override?: (s: Seen) => Response | Promise<Response> | undefined): { fetch: YoutubeFetch; seen: Seen[]; all: Seen[] } {
  const seen: Seen[] = []
  const all: Seen[] = []
  const fetch: YoutubeFetch = async (raw, init) => {
    const url = new URL(raw)
    const headers: Record<string, string> = {}
    for (const [k, v] of Object.entries((init.headers || {}) as Record<string, string>)) headers[k.toLowerCase()] = v
    const s = { url, init, headers }
    seen.push(s)
    all.push(s)
    const o = override?.(s)
    if (o) return o
    const p = url.searchParams
    const auth = headers.authorization
    const key = headers['x-goog-api-key']
    if (auth && auth !== `Bearer ${TOKEN}` && auth !== `Bearer ${TOKEN2}`) return googleError(401, 'Request had invalid authentication credentials.', 'authError', 'UNAUTHENTICATED')
    if (!auth && key !== KEY) return key ? googleError(400, 'API key not valid. Please pass a valid API key.', 'badRequest', 'INVALID_ARGUMENT', 'API_KEY_INVALID') : googleError(403, 'Permission denied on the service.', 'forbidden', 'PERMISSION_DENIED', 'ACCESS_DENIED')
    if (url.pathname === '/youtube/v3/channels') {
      if (p.get('mine') === 'true' && !auth) return googleError(401, 'The request uses the mine parameter but is not properly authorized.', 'authorizationRequired', 'UNAUTHENTICATED')
      const harbor = {
        kind: 'youtube#channel',
        id: CH,
        snippet: { title: 'Harbor Audio Lab', description: 'Sessions. '.repeat(100), customUrl: '@harboraudiolab', publishedAt: '2019-03-02T08:00:00Z', country: 'NL' },
        contentDetails: { relatedPlaylists: { likes: '', uploads: UPLOADS } },
        statistics: { viewCount: '987654', subscriberCount: '12300', hiddenSubscriberCount: false, videoCount: String(TOTAL) },
      }
      const hit =
        p.get('mine') === 'true' || p.get('id') === CH || p.get('forHandle')?.toLowerCase() === '@harboraudiolab' || p.get('forUsername') === 'harborlab'
          ? harbor
          : p.get('id') === OTHER
            ? { ...harbor, id: OTHER, snippet: { ...harbor.snippet, title: 'Northwind Labs', customUrl: '@northwindlabs' }, statistics: { viewCount: '5', hiddenSubscriberCount: true, videoCount: '0' } }
            : p.get('id') === YOUTUBE_PROBE_CHANNEL
              ? { kind: 'youtube#channel', id: YOUTUBE_PROBE_CHANNEL }
              : null
      return json({ kind: 'youtube#channelListResponse', pageInfo: { totalResults: hit ? 1 : 0, resultsPerPage: 5 }, items: hit ? [hit] : [] })
    }
    if (url.pathname === '/youtube/v3/playlistItems') {
      if (p.get('playlistId') !== UPLOADS) return googleError(404, 'The playlist identified with the request cannot be found.', 'playlistNotFound', 'NOT_FOUND')
      const max = Number(p.get('maxResults') || 5)
      const at = p.get('pageToken') ? Number(p.get('pageToken')!.slice(1)) : 0
      const page = Array.from({ length: Math.max(0, Math.min(max, TOTAL - at)) }, (_, n) => at + n)
      return json({
        kind: 'youtube#playlistItemListResponse',
        ...(at + max < TOTAL ? { nextPageToken: `P${at + max}` } : {}),
        items: page.map((i) => ({ kind: 'youtube#playlistItem', contentDetails: { videoId: vid(i), videoPublishedAt: (video(i).snippet as { publishedAt: string }).publishedAt } })),
      })
    }
    if (url.pathname === '/youtube/v3/videos') {
      const ids = (p.get('id') || '').split(',')
      if (ids.length > 50) return googleError(400, 'Too many ids.', 'invalidParameter', 'INVALID_ARGUMENT')
      const all = ids.filter((id) => id !== DELETED).map((id) => (id === 'oldVertical' ? OLD_VERTICAL : /^v\d{10}$/.test(id) ? video(Number(id.slice(1))) : null)).filter(Boolean)
      return json({ kind: 'youtube#videoListResponse', items: all })
    }
    return googleError(404, 'Not found', 'notFound', 'NOT_FOUND')
  }
  return { fetch, seen, all }
}

const tool = (tools: TeamTool[], suffix: string): TeamTool => {
  const t = tools.find((x) => x.name.endsWith(`_${suffix}`))
  if (!t) throw new Error(`no ${suffix} tool`)
  return t
}

const body = (text: string): Record<string, unknown> => JSON.parse(text.slice(text.indexOf('\n') + 1))

async function fails(f: () => Promise<unknown>): Promise<string> {
  try {
    await f()
    return 'NO ERROR'
  } catch (e) {
    return `${e instanceof YoutubeError ? '' : 'NOT SAFE: '}${(e as Error).message}`
  }
}

const secrets = [TOKEN, TOKEN2, KEY, 'ya29.expired-token-000000', 'AIzaSyWrongKeyForChecks000000000000000', 'ya29.wrong-token-for-checks']
const secretsIn = (text: string): number => secrets.filter((x) => text.includes(x)).length

export default async function (c: Ctx): Promise<void> {
  const P = 'youtube70: '
  const now = (): Date => new Date('2026-12-15T09:30:00Z')
  const errors: string[] = []
  const failed = async (f: () => Promise<unknown>): Promise<string> => {
    const m = await fails(f)
    errors.push(m)
    return m
  }

  // ── reading what was written, with nothing sent ──
  const ref = (s: unknown): string => {
    try {
      return JSON.stringify(channelRef(s))
    } catch (e) {
      return `error: ${(e as Error).message.slice(0, 30)}`
    }
  }
  c.same(P + 'empty means mine', ref(undefined), '{"mine":true}')
  c.same(P + '"mine" means mine', ref(' Mine '), '{"mine":true}')
  c.same(P + 'channel ID', ref(CH), `{"id":"${CH}"}`)
  c.same(P + '@handle', ref('@HarborAudioLab'), '{"handle":"@HarborAudioLab"}')
  c.same(P + 'bare handle gets its @', ref('harbor.audio-lab'), '{"handle":"@harbor.audio-lab"}')
  c.same(P + 'non-Latin handle', ref('@ХарборЛаб'), '{"handle":"@ХарборЛаб"}')
  c.same(P + 'handle link', ref('https://www.youtube.com/@HarborAudioLab/videos'), '{"handle":"@HarborAudioLab"}')
  c.same(P + 'channel link without scheme', ref(`youtube.com/channel/${CH}`), `{"id":"${CH}"}`)
  c.same(P + 'legacy user link', ref('https://m.youtube.com/user/harborlab'), '{"username":"harborlab"}')
  c.check(P + 'custom /c/ link asks for the handle', ref('https://www.youtube.com/c/Harbor').startsWith('error: Old custom links'))
  c.check(P + 'video link is not a channel', ref('https://youtu.be/v0000000001').startsWith('error: That is a link to a video'))
  c.check(P + 'other sites refused', ref('https://evil.example.com/@harbor').startsWith('error: Only youtube.com'))
  c.check(P + 'query-string injection refused', ref('@harbor&key=x').startsWith('error:'))
  c.check(P + 'too short a handle refused', ref('ab').startsWith('error:'))

  const ids = (s: unknown): string => {
    try {
      return videoIds(s).join(' ')
    } catch (e) {
      return `error: ${(e as Error).message.slice(0, 24)}`
    }
  }
  c.same(
    P + 'video IDs from links',
    ids('v0000000001, https://youtu.be/v0000000002?t=4 https://www.youtube.com/watch?v=v0000000003&list=x youtube.com/shorts/v0000000004 https://www.youtube.com/live/v0000000005 v0000000001'),
    'v0000000001 v0000000002 v0000000003 v0000000004 v0000000005',
  )
  c.check(P + 'a wrong video ID refused', ids('v000000000%27').startsWith('error:'))
  c.check(P + 'a non-YouTube link refused', ids('https://example.com/watch?v=v0000000001').startsWith('error:'))
  c.check(P + 'more than 50 refused', ids(Array.from({ length: 51 }, (_, i) => vid(i)).join(',')).startsWith('error: At most 50'))

  c.same(
    P + 'ISO 8601 durations',
    ['PT15M51S', 'PT1H2M3S', 'P1DT2H', 'PT45S', 'P0D', 'PT', 'nonsense', 'PT1.5S'].map(isoSeconds),
    [951, 3723, 93600, 45, 0, null, null, 2],
  )
  c.same(
    P + 'format: live, Shorts by shape and length, the older 60 s limit',
    [
      formatOf(170, 'vertical', false, '2026-01-01'),
      formatOf(181, 'vertical', false, '2026-01-01'),
      formatOf(170, 'square', false, null),
      formatOf(170, 'wide', false, '2026-01-01'),
      formatOf(120, 'vertical', false, '2024-10-14T23:00:00Z'),
      formatOf(120, 'vertical', false, `${THREE_MINUTE_SHORTS}T00:00:01Z`),
      formatOf(50, null, false, '2026-01-01'),
      formatOf(90, null, false, '2026-01-01'),
      formatOf(30, 'vertical', true, '2026-01-01'),
      formatOf(null, 'vertical', false, '2026-01-01'),
    ],
    ['short', 'video', 'short', 'video', 'video', 'short', 'short', 'video', 'live', 'video'],
  )

  // ── the owner's sign-in: their own channel, every upload, private ones included ──
  let values: Record<string, string> = { GOOGLE_ACCESS_TOKEN: TOKEN }
  let gets = 0
  const get = async (): Promise<Record<string, string>> => {
    gets++
    return values
  }
  const yt = fakeYoutube()
  const tools = youtubeTools('Studio Main!', get, { fetch: yt.fetch, now })
  c.same(P + 'one tool each, named after the account', tools.map((t) => t.name), ['studio_main_channel', 'studio_main_uploads', 'studio_main_videos'])
  c.same(P + 'credentials are not read when the tools are made', gets, 0)
  c.check(P + 'every tool has a schema and says it is read only', tools.every((t) => t.schema && /Read only/.test(t.description)))
  c.check(P + 'names stay short', tools.every((t) => t.name.length <= 40))

  const chText = toolText(await tool(tools, 'channel').run({}))
  c.check(P + 'channel: mine read with the sign-in', yt.seen[0]?.url.searchParams.get('mine') === 'true' && yt.seen[0]?.headers.authorization === `Bearer ${TOKEN}`, yt.seen[0]?.url.search)
  c.check(P + 'channel: summary has the figures', /Harbor Audio Lab \(@harboraudiolab\): 12300 subscribers, 987654 views, 230 videos\. Counts as of 2026-12-15/.test(chText), chText.slice(0, 160))
  const chBody = body(chText) as { observed: string; channel: Record<string, unknown> }
  c.check(P + 'channel: JSON without the uploads list id, description clipped', chBody.observed === '2026-12-15' && chBody.channel.id === CH && !('uploadsPlaylist' in chBody.channel) && String(chBody.channel.description).length <= YOUTUBE_LIMITS.channelDescription)
  c.same(P + 'credentials read once per run', gets, 1)

  yt.seen.length = 0
  const up = toolText(await tool(tools, 'uploads').run({ limit: 120 }))
  const upBody = body(up) as { observed: string; uploads: Record<string, unknown>[]; next?: string; unavailable?: number }
  const lists = yt.seen.filter((s) => s.url.pathname.endsWith('/playlistItems'))
  const vids = yt.seen.filter((s) => s.url.pathname.endsWith('/videos'))
  c.same(P + 'uploads: pages sized to land on the limit', lists.map((s) => s.url.searchParams.get('maxResults')), ['50', '50', '20'])
  c.same(P + 'uploads: page tokens followed', lists.map((s) => s.url.searchParams.get('pageToken')), [null, 'P50', 'P100'])
  c.same(P + 'uploads: details fetched in batches of at most 50', vids.map((s) => (s.url.searchParams.get('id') || '').split(',').length), [50, 50, 20])
  c.check(P + 'uploads: player size asked for, to tell vertical apart', vids.every((s) => s.url.searchParams.get('maxWidth') === '1000' && /player/.test(s.url.searchParams.get('part') || '')))
  c.same(P + 'uploads: one deleted upload counted, not listed', [upBody.uploads.length, upBody.unavailable], [119, 1])
  c.same(P + 'uploads: newest first', upBody.uploads.slice(0, 3).map((r) => r.id), [vid(0), vid(1), vid(2)])
  c.same(P + 'uploads: more to come', upBody.next, 'P120')
  c.same(P + 'uploads: observation day', upBody.observed, '2026-12-15')
  const row = (i: number): Record<string, unknown> | undefined => upBody.uploads.find((r) => r.id === vid(i))
  c.same(P + 'uploads: a live broadcast', [row(10)?.format, row(10)?.seconds, (row(10)?.live as { start?: string })?.start], ['live', 3723, '2026-12-04T00:00:00Z'])
  c.same(P + 'uploads: a vertical 2:50 is a Short', [row(3)?.format, row(3)?.shape, row(3)?.seconds], ['short', 'vertical', 170])
  c.same(P + 'uploads: a vertical 4:10 is a video', [row(6)?.format, row(6)?.seconds], ['video', 250])
  c.same(P + 'uploads: shape unknown, 50 s is a Short', [row(5)?.format, row(5)?.shape], ['short', null])
  c.same(P + 'uploads: a wide video', [row(4)?.format, row(4)?.shape], ['video', 'wide'])
  c.same(P + 'uploads: counts as numbers, day for channel study', [row(4)?.views, row(4)?.likes, row(4)?.comments, row(4)?.published, row(4)?.publishedAt], [1004, 14, 4, '2026-12-10', '2026-12-10T00:00:00Z'])
  c.same(P + 'uploads: unlisted marked, public not', [row(2)?.privacy, row(4)?.privacy], ['unlisted', undefined])
  c.check(P + 'uploads: titles clipped', String(row(1)?.title).length <= YOUTUBE_LIMITS.title)
  c.check(P + 'uploads: summary counts the kinds and says there is more', /119 uploads, newest first \(\d+ short, \d+ video, \d+ live\)\. Counts as of 2026-12-15 \(UTC\)\. More are available/.test(up), up.slice(0, 200))
  c.check(P + 'uploads: rows fit channel_study', upBody.uploads.every((r) => /^[\w-]{11}$/.test(String(r.id)) && ['short', 'video', 'live'].includes(String(r.format)) && /^\d{4}-\d{2}-\d{2}$/.test(String(r.published)) && Number.isInteger(r.views) && (r.seconds as number) > 0))

  yt.seen.length = 0
  const more = body(toolText(await tool(tools, 'uploads').run({ limit: 500, cursor: 'P200' }))) as { uploads: unknown[]; next?: string }
  c.same(P + 'uploads: cursor continues to the end', [more.uploads.length, more.next], [30, undefined])
  yt.seen.length = 0
  const capped = body(toolText(await tool(tools, 'uploads').run({ limit: 500 }))) as { uploads: unknown[]; next?: string }
  c.same(P + `uploads: at most ${YOUTUBE_LIMITS.uploadsMax} a call`, [capped.uploads.length + 1, capped.next], [YOUTUBE_LIMITS.uploadsMax, `P${YOUTUBE_LIMITS.uploadsMax}`])
  yt.seen.length = 0
  const since = body(toolText(await tool(tools, 'uploads').run({ since: '2026-12-01' }))) as { uploads: { published: string }[]; next?: string }
  c.same(P + 'uploads: since stops at older ones, no next', [since.uploads.length, since.uploads.every((r) => r.published >= '2026-12-01'), since.next, yt.seen.filter((s) => s.url.pathname.endsWith('/playlistItems')).length], [13, true, undefined, 1])

  // every request so far: one host, GET, no body, redirects refused, the token only in its header
  const all = [...yt.all]
  yt.seen.length = 0
  c.check(P + 'only the fixed host and path', all.length > 0 && all.every((s) => s.url.href.startsWith(BASE) && /^\/youtube\/v3\/(channels|playlistItems|videos)$/.test(s.url.pathname)))
  c.check(P + 'GET only, no body, redirects refused, no cookies', all.every((s) => s.init.method === 'GET' && s.init.body === undefined && s.init.redirect === 'error' && s.init.credentials === 'omit' && s.init.signal instanceof AbortSignal))
  c.check(P + 'the token never in a URL', all.every((s) => !s.url.href.includes(TOKEN) && !s.url.searchParams.has('key') && !s.url.searchParams.has('access_token')))

  // credentials are read at run time: a refreshed token is used at once
  values = { GOOGLE_ACCESS_TOKEN: TOKEN2 }
  await tool(tools, 'channel').run({})
  c.same(P + 'a refreshed sign-in is used on the next run', yt.seen[0]?.headers.authorization, `Bearer ${TOKEN2}`)
  values = {}
  yt.seen.length = 0
  c.check(P + 'a withdrawn connection stops the tools', (await failed(() => tool(tools, 'channel').run({}))).startsWith('This YouTube connection has no API key'))
  c.same(P + 'nothing sent without credentials', yt.seen.length, 0)
  const broken = youtubeTools('x', async () => {
    throw new Error('Disconnected in Settings')
  }, { fetch: yt.fetch })
  c.check(P + 'get() failing is reported safely', (await failed(() => tool(broken, 'channel').run({}))).includes('not available right now: Disconnected in Settings'))
  values = { GOOGLE_ACCESS_TOKEN: 'bad token\r\nX-Evil: 1' }
  c.check(P + 'a credential with line breaks is refused before sending', (await failed(() => tool(tools, 'channel').run({}))).includes('not in a usable form') && yt.seen.length === 0)

  // ── a public API key: public channels only ──
  values = { YOUTUBE_API_KEY: KEY }
  yt.seen.length = 0
  c.check(P + 'key only: mine needs the sign-in, nothing sent', (await failed(() => tool(tools, 'uploads').run({}))).startsWith('Your own channel ("mine") needs the Google sign-in') && yt.seen.length === 0)
  const pub = toolText(await tool(tools, 'uploads').run({ channel: '@HarborAudioLab', limit: 3 }))
  const first = yt.seen[0]
  c.check(P + 'key only: handle looked up with forHandle', first?.url.searchParams.get('forHandle') === '@HarborAudioLab' && !first.url.searchParams.has('mine'), first?.url.search)
  c.check(P + 'key only: the key in its header, never in the URL', yt.seen.every((s) => s.headers['x-goog-api-key'] === KEY && !s.headers.authorization && !s.url.href.includes(KEY)))
  c.same(P + 'key only: public uploads read', (body(pub) as { uploads: unknown[] }).uploads.length, 3)
  yt.seen.length = 0
  await tool(tools, 'channel').run({ channel: `https://www.youtube.com/channel/${CH}` })
  c.same(P + 'channel link looked up by id', yt.seen[0]?.url.searchParams.get('id'), CH)
  const hidden = toolText(await tool(tools, 'channel').run({ channel: OTHER }))
  c.check(P + 'hidden subscriber count said as hidden', /subscriber count hidden/.test(hidden) && (body(hidden) as { channel: { subscribers: unknown } }).channel.subscribers === null, hidden.slice(0, 120))
  c.check(P + 'unknown handle: no channel found', (await failed(() => tool(tools, 'channel').run({ channel: '@nobodyhere' }))).startsWith('YouTube found no channel for @nobodyhere'))
  yt.seen.length = 0
  c.check(P + 'injection in a handle: refused, nothing sent', (await failed(() => tool(tools, 'channel').run({ channel: '@x&mine=true' }))).includes('not a channel') && yt.seen.length === 0)

  const vt = toolText(await tool(tools, 'videos').run({ videos: `https://youtu.be/${vid(3)}, ${DELETED} https://www.youtube.com/shorts/${vid(10)}` }))
  const vb = body(vt) as { videos: Record<string, unknown>[]; notFound?: string[] }
  c.same(P + 'videos: one request for all', [yt.seen.length, yt.seen[yt.seen.length - 1]?.url.searchParams.get('id')], [1, `${vid(3)},${DELETED},${vid(10)}`])
  c.same(P + 'videos: found and not found', [vb.videos.map((v) => v.id), vb.notFound], [[vid(3), vid(10)], [DELETED]])
  c.check(P + 'videos: description and tags bounded', vb.videos.every((v) => String(v.description).length <= YOUTUBE_LIMITS.description && (v.tags as string[]).length <= YOUTUBE_LIMITS.tags))
  c.same(P + 'videos: channel named', (vb.videos[0]?.channel as { title?: string })?.title, 'Harbor Audio Lab')
  c.same(P + 'videos: an old vertical 2:00 is not a Short', (body(toolText(await tool(tools, 'videos').run({ videos: 'oldVertical' }))) as { videos: { format: string }[] }).videos[0]?.format, 'video')

  // ── both: the sign-in first, the key when the sign-in has run out ──
  values = { GOOGLE_ACCESS_TOKEN: 'ya29.expired-token-000000', YOUTUBE_API_KEY: KEY }
  yt.seen.length = 0
  const fallback = toolText(await tool(tools, 'channel').run({ channel: CH }))
  c.same(P + 'expired sign-in falls back to the key for public data', [yt.seen.map((s) => (s.headers.authorization ? 'token' : 'key')), /Harbor Audio Lab/.test(fallback)], [['token', 'key'], true])
  yt.seen.length = 0
  const expired = await failed(() => tool(tools, 'channel').run({}))
  c.check(P + 'expired sign-in: mine says sign in again, no fallback', expired.startsWith('The Google sign-in for YouTube is no longer valid') && yt.seen.length === 1, expired)

  // ── what goes wrong, said safely ──
  const failing = (r: (s: Seen) => Response | Promise<Response> | undefined, opts: { timeoutMs?: number } = {}): TeamTool[] =>
    youtubeTools('acct', async () => ({ YOUTUBE_API_KEY: KEY }), { fetch: fakeYoutube(r).fetch, now, ...opts })
  const quota = await failed(() => tool(failing(() => googleError(403, 'The request cannot be completed because you have exceeded your quota.', 'quotaExceeded', 'PERMISSION_DENIED')), 'channel').run({ channel: CH }))
  c.check(P + 'quota used up', quota.startsWith('The YouTube API quota for this key or sign-in is used up for today'), quota)
  const badKey = await failed(() => tool(failing(() => googleError(400, `API key not valid: ${KEY}. Please pass a valid API key.`, 'badRequest', 'INVALID_ARGUMENT', 'API_KEY_INVALID')), 'channel').run({ channel: CH }))
  c.check(P + 'bad key: said, and the key hidden even when echoed back', badKey.startsWith('The YouTube API key was not accepted') && !badKey.includes(KEY) && badKey.includes('[hidden]'), badKey)
  const disabled = await failed(() => tool(failing(() => googleError(403, 'YouTube Data API v3 has not been used in project 1 before or it is disabled.', 'accessNotConfigured', 'PERMISSION_DENIED', 'SERVICE_DISABLED')), 'channel').run({ channel: CH }))
  c.check(P + 'API not turned on', disabled.startsWith('The YouTube Data API v3 is not turned on'), disabled)
  const scope = await failed(() => tool(failing(() => googleError(403, 'Request had insufficient authentication scopes.', 'insufficientPermissions', 'PERMISSION_DENIED', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT')), 'channel').run({ channel: CH }))
  c.check(P + 'missing YouTube scope', scope.startsWith('The Google sign-in does not include permission to read YouTube'), scope)
  const redirect = await failed(() => tool(failing(() => new Response(null, { status: 302, headers: { location: 'https://evil.example.com/' } })), 'channel').run({ channel: CH }))
  c.check(P + 'a redirect is refused', redirect === 'YouTube answered with a redirect, which is refused.', redirect)
  const thrown = await failed(() => tool(failing(() => Promise.reject(new TypeError(`fetch failed ${BASE}channels?key=${KEY}`))), 'channel').run({ channel: CH }))
  c.check(P + 'a network failure is said without the address', thrown.startsWith('Could not reach YouTube') && !thrown.includes(KEY) && !thrown.includes('googleapis'), thrown)
  const notJson = await failed(() => tool(failing(() => new Response('<html>hi</html>', { status: 200 })), 'channel').run({ channel: CH }))
  c.check(P + 'an answer that is not JSON', notJson.startsWith('YouTube sent an answer that is not the JSON expected'), notJson)
  const huge = await failed(() => tool(failing(() => new Response('x'.repeat(YOUTUBE_LIMITS.bodyBytes + 10), { status: 200 })), 'channel').run({ channel: CH }))
  c.check(P + 'an answer too big is not read', huge.startsWith('YouTube sent more than'), huge)
  const busy = await failed(() => tool(failing(() => new Response('oops', { status: 503 })), 'channel').run({ channel: CH }))
  c.check(P + 'YouTube down', busy.startsWith('YouTube is having trouble (HTTP 503)'), busy)
  // Never answers; gives up when the request's signal fires. The timer only keeps a bare Node process alive meanwhile
  // (AbortSignal.timeout does not), as the app and the hub do anyway.
  const hang = (s: Seen): Promise<Response> =>
    new Promise((_, reject) => {
      const keep = setTimeout(() => reject(new Error('the request signal never fired')), 5000)
      s.init.signal?.addEventListener('abort', () => {
        clearTimeout(keep)
        reject(new DOMException('aborted', 'AbortError'))
      })
    })
  const t0 = Date.now()
  const slow = await failed(() => tool(failing(hang, { timeoutMs: 60 }), 'channel').run({ channel: CH }))
  c.check(P + 'a slow answer times out', slow.startsWith('YouTube did not answer within') && Date.now() - t0 < 3000, slow)
  const stop = new AbortController()
  setTimeout(() => stop.abort(), 30)
  const stopped = await failed(() => tool(failing(hang), 'channel').run({ channel: CH }, stop.signal))
  c.check(P + 'stopping the run stops the request', stopped === 'Stopped while waiting for YouTube.', stopped)
  c.check(P + 'a bad cursor refused', (await failed(() => tool(failing(() => undefined), 'uploads').run({ channel: CH, cursor: 'P1&key=x' }))).startsWith('That cursor is not one'))
  c.check(P + 'a bad since refused', (await failed(() => tool(failing(() => undefined), 'uploads').run({ channel: CH, since: '1 Dec' }))).startsWith('"since" must be'))

  // ── testYoutube: one real, safe read ──
  const probe = fakeYoutube()
  await testYoutube({ YOUTUBE_API_KEY: KEY }, { fetch: probe.fetch })
  c.check(P + 'test: a key reads one public channel', probe.seen.length === 1 && probe.seen[0].url.searchParams.get('id') === YOUTUBE_PROBE_CHANNEL && probe.seen[0].url.searchParams.get('part') === 'id' && probe.seen[0].headers['x-goog-api-key'] === KEY)
  probe.seen.length = 0
  c.same(P + 'owner sees which channel was linked', await testYoutube({ GOOGLE_ACCESS_TOKEN: TOKEN }, { fetch: probe.fetch }), 'Harbor Audio Lab · @harboraudiolab')
  c.check(P + 'test: a sign-in reads its own channel', probe.seen.length === 1 && probe.seen[0].url.searchParams.get('mine') === 'true' && probe.seen[0].headers.authorization === `Bearer ${TOKEN}`)
  probe.seen.length = 0
  await testYoutube({ GOOGLE_ACCESS_TOKEN: TOKEN, YOUTUBE_API_KEY: KEY }, { fetch: probe.fetch })
  c.same(P + 'test: both are tried', probe.seen.map((s) => (s.headers.authorization ? 'token' : 'key')), ['token', 'key'])
  c.check(P + 'test: nothing given', (await failed(() => testYoutube({}, { fetch: probe.fetch }))).startsWith('Add a YouTube API key, or sign in with Google'))
  const wrongKey = await failed(() => testYoutube({ YOUTUBE_API_KEY: 'AIzaSyWrongKeyForChecks000000000000000' }, { fetch: probe.fetch }))
  c.check(P + 'test: a wrong key fails safely', wrongKey.startsWith('The YouTube API key was not accepted') && !wrongKey.includes('AIzaSyWrongKey'), wrongKey)
  const noChannel = await failed(() => testYoutube({ GOOGLE_ACCESS_TOKEN: TOKEN }, { fetch: fakeYoutube((s) => (s.url.pathname.endsWith('/channels') ? json({ items: [] }) : undefined)).fetch }))
  c.check(P + 'test: a sign-in without a channel fails', noChannel.startsWith('Signed in, but this Google account has no YouTube channel'), noChannel)
  const wrongToken = await failed(() => testYoutube({ GOOGLE_ACCESS_TOKEN: 'ya29.wrong-token-for-checks' }, { fetch: probe.fetch }))
  c.check(P + 'test: a wrong sign-in fails safely', wrongToken.startsWith('The Google sign-in for YouTube is no longer valid') && !wrongToken.includes('wrong-token'), wrongToken)

  // every request any run made: the fixed host, GET only, credentials only in their headers
  const every = [...yt.all, ...probe.all]
  c.check(P + 'all requests: fixed host, GET, redirects refused', every.length > 30 && every.every((s) => s.url.href.startsWith(BASE) && s.init.method === 'GET' && s.init.redirect === 'error'))
  c.check(P + 'all requests: no credential in any URL', every.every((s) => secretsIn(s.url.href) === 0))

  // across every error above: always a YoutubeError, never a credential
  c.check(P + 'every error is a safe one', errors.length > 20 && errors.every((m) => !m.startsWith('NOT SAFE') && m !== 'NO ERROR'), errors.find((m) => m.startsWith('NOT SAFE') || m === 'NO ERROR'))
  c.check(P + 'no error carries a credential', errors.every((m) => secrets.every((s) => !m.includes(s))))
}
