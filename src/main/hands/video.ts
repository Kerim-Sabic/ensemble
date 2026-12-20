// Watching a YouTube video for an agent: the public watch page in a hidden, signed-out browser of its own,
// muted, with nothing remembered afterwards. The video's own decoded frames are read at exact moments (the
// picture's media time, not a guess from the clock), and the captions are the ones YouTube's player loads
// itself. Nothing is downloaded, no control on the page is pressed, no sign-in or cookie choice is made,
// and the page cannot leave YouTube: anything it cannot play is said plainly instead.
import { BrowserWindow, session, type Session } from 'electron'
import { captionLines, planTimes, problemOf, WatchError, type CaptionLine, type SeenFrame, type Watched } from '@shared/youtube'
import type { VideoDriver, VideoWatchRequest } from './types'

/** In memory only: never written to disk, and emptied after every watch. Not the agents' shared browser. */
const PARTITION = 'ensemble-video'
const DEADLINE_MS = 90_000
/** How long an advertisement may hold the video before watching gives up. */
const AD_WAIT_MS = 45_000
const FRAME_WIDTH = 768
/** Sites the watch page may load from: YouTube and the Google services its player uses. */
const ALLOWED = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|ggpht\.com|googleapis\.com|gstatic\.com|googleusercontent\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|google\.com|google\.[a-z]{2,3}(\.[a-z]{2})?)$/i

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

let prepared: Session | null = null
let fixtureHost: string | null = null

function profile(): Session {
  if (prepared) return prepared
  const ses = session.fromPartition(PARTITION)
  ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|ensemble|Ensemble)\/\S+/g, '').trim())
  // No camera, microphone, location, notifications or anything else a page may ask for.
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false))
  ses.setPermissionCheckHandler(() => false)
  // Nothing is ever saved from the page.
  ses.on('will-download', (_e, item) => item.cancel())
  ses.webRequest.onBeforeRequest((details, cb) => {
    let ok = false
    try {
      const u = new URL(details.url)
      ok = u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:' || u.protocol === 'devtools:' ||
        ((u.protocol === 'https:' || u.protocol === 'wss:') && ALLOWED.test(u.hostname)) ||
        (!!fixtureHost && u.protocol === 'http:' && u.host === fixtureHost)
    } catch {
      ok = false
    }
    cb({ cancel: !ok })
  })
  prepared = ses
  return ses
}

/** One watch at a time: they share the in-memory profile that is emptied after each. */
let queue: Promise<unknown> = Promise.resolve()

const STATE_JS = `(() => {
  const v = document.querySelector('video')
  const p = document.querySelector('#movie_player')
  let pr = null
  try { pr = (p && p.getPlayerResponse && p.getPlayerResponse()) || window.ytInitialPlayerResponse || null } catch (e) {}
  const err = document.querySelector('.ytp-error')
  const tracks = (pr && pr.captions && pr.captions.playerCaptionsTracklistRenderer && pr.captions.playerCaptionsTracklistRenderer.captionTracks) || []
  return {
    host: location.host,
    path: location.pathname,
    ready: !!v && v.readyState >= 2,
    duration: v ? v.duration : 0,
    width: v ? v.videoWidth : 0,
    ad: !!document.querySelector('.ad-showing, .ad-interrupting'),
    error: err && err.offsetParent !== null ? (err.innerText || '').slice(0, 300) : '',
    status: pr && pr.playabilityStatus ? pr.playabilityStatus.status : '',
    reason: pr && pr.playabilityStatus ? (pr.playabilityStatus.reason || (pr.playabilityStatus.errorScreen && JSON.stringify(pr.playabilityStatus.errorScreen).slice(0, 300)) || '') : '',
    id: pr && pr.videoDetails ? pr.videoDetails.videoId : '',
    title: pr && pr.videoDetails ? pr.videoDetails.title : document.title.replace(/ - YouTube$/, ''),
    channel: pr && pr.videoDetails ? pr.videoDetails.author : '',
    live: !!(pr && pr.videoDetails && pr.videoDetails.isLive),
    drm: !!(pr && pr.streamingData && (pr.streamingData.licenseInfos || pr.streamingData.drmParams)),
    tracks: tracks.map(t => ({ code: t.languageCode, auto: t.kind === 'asr', name: (t.name && (t.name.simpleText || (t.name.runs && t.name.runs[0] && t.name.runs[0].text))) || t.languageCode })),
  }
})()`

/** Seeks to a moment and draws the decoded picture that is shown there; its media time is the frame's own. */
const frameJs = (t: number, width: number): string => `new Promise((resolve) => {
  const v = document.querySelector('video')
  if (!v) return resolve({ error: 'no video' })
  v.pause()
  let settled = false
  const draw = (media) => {
    if (settled) return
    settled = true
    try {
      const scale = Math.min(1, ${width} / (v.videoWidth || ${width}))
      const c = document.createElement('canvas')
      c.width = Math.round((v.videoWidth || 1) * scale)
      c.height = Math.round((v.videoHeight || 1) * scale)
      const g = c.getContext('2d')
      g.drawImage(v, 0, 0, c.width, c.height)
      const px = g.getImageData(0, 0, c.width, c.height).data
      let sum = 0, n = 0
      for (let i = 0; i < px.length; i += 4 * 97) { sum += px[i] + px[i + 1] + px[i + 2]; n += 3 }
      resolve({ t: typeof media === 'number' ? media : v.currentTime, width: c.width, height: c.height, data: c.toDataURL('image/jpeg', 0.8).split(',')[1], light: n ? sum / n : 0 })
    } catch (e) { resolve({ error: String(e && e.name || e) }) }
  }
  const presented = () => {
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback((_now, meta) => draw(meta.mediaTime))
    setTimeout(() => draw(), 1500)
  }
  if (Math.abs(v.currentTime - ${t}) < 0.01 && v.readyState >= 2) presented()
  else {
    v.addEventListener('seeked', presented, { once: true })
    v.currentTime = ${t}
  }
  setTimeout(() => draw(), 12000)
})`

/** A picture of the frames side by side, each with its moment, for the chat. */
async function contactSheet(frames: SeenFrame[], title: string, live: boolean, ses: Session): Promise<string | undefined> {
  if (!frames.length) return undefined
  const cols = frames.length <= 4 ? frames.length : frames.length <= 9 ? 3 : 4
  const w = 300
  const tile = (f: SeenFrame, i: number): string => {
    const at = live ? `+${Math.round(f.t)} s` : formatClock(f.t)
    return `<figure><img src="data:image/jpeg;base64,${f.data}"><figcaption>${i + 1} · ${at}</figcaption></figure>`
  }
  const safe = title.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] as string)
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{overflow:hidden}body{margin:0;padding:14px;background:#111;color:#eee;font:13px system-ui,sans-serif}
    h1{font-size:18px;font-weight:600;margin:0 0 10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:${cols * (w + 10)}px}
    main{display:grid;grid-template-columns:repeat(${cols},${w}px);gap:10px}
    figure{margin:0}img{width:${w}px;display:block;border-radius:6px;background:#000}
    figcaption{margin-top:5px;color:#ddd;font-size:17px;font-weight:600;font-variant-numeric:tabular-nums}
  </style><h1>${safe}</h1><main>${frames.map(tile).join('')}</main>`
  const width = cols * (w + 10) + 18
  const win = new BrowserWindow({ show: false, width, height: 400, useContentSize: true, webPreferences: { offscreen: true, session: ses, sandbox: true } })
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
    // As tall as the frames need, measured from the page itself.
    const height = (await win.webContents.executeJavaScript('Promise.all([...document.images].map(i => i.decode().catch(() => {}))).then(() => Math.ceil(document.documentElement.scrollHeight))')) as number
    win.setContentSize(width, Math.min(4000, Math.max(100, height)))
    await sleep(200)
    const img = await win.webContents.capturePage()
    return img.toJPEG(85).toString('base64')
  } catch {
    return undefined
  } finally {
    win.destroy()
  }
}

function formatClock(s: number): string {
  const m = Math.floor(s / 60)
  const sec = (s % 60).toFixed(1).padStart(4, '0')
  return `${m}:${sec}`
}

async function watchOnce(req: VideoWatchRequest): Promise<Watched & { sheet?: string }> {
  const ses = profile()
  const page = req.page || req.link.watch
  fixtureHost = req.page ? new URL(req.page).host : null
  const deadline = Date.now() + DEADLINE_MS
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    webPreferences: { offscreen: true, session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  })
  const wc = win.webContents
  wc.setAudioMuted(true)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  let left: string | null = null
  const stay = (e: Electron.Event, url: string): void => {
    try {
      const u = new URL(url)
      if ((u.protocol === 'https:' && /(^|\.)youtube\.com$/i.test(u.hostname)) || (fixtureHost && u.host === fixtureHost)) return
      left = u.hostname
    } catch {
      left = 'an unknown address'
    }
    e.preventDefault()
  }
  wc.on('will-navigate', stay)
  wc.on('will-redirect', stay)
  const captions: { url: string; id: string; body?: string }[] = []
  try {
    await win.loadURL('about:blank')
    const dbg = wc.debugger
    try {
      dbg.attach('1.3')
      await dbg.sendCommand('Network.enable')
      dbg.on('message', (_e, method, params) => {
        if (method === 'Network.responseReceived' && /\/api\/timedtext/.test(params.response?.url || '')) captions.push({ url: params.response.url, id: params.requestId })
        if (method === 'Network.loadingFinished') {
          const c = captions.find((x) => x.id === params.requestId)
          if (c) void dbg.sendCommand('Network.getResponseBody', { requestId: params.requestId }).then((b) => (c.body = b.body)).catch(() => undefined)
        }
      })
    } catch {
      /* without it, no captions; the frames do not need it */
    }
    let loadError = ''
    wc.loadURL(page).catch((e: Error) => {
      // An aborted first load is YouTube moving to its own address; only a real failure counts.
      if (!/ERR_ABORTED/.test(e.message)) loadError = e.message
    })
    const run = <T>(js: string): Promise<T> => wc.executeJavaScript(js, true) as Promise<T>
    type State = { host: string; path: string; ready: boolean; duration: number; width: number; ad: boolean; error: string; status: string; reason: string; id: string; title: string; channel: string; live: boolean; drm: boolean; tracks: { code: string; auto: boolean; name: string }[] }
    let st: State | null = null
    let adSince = 0
    for (;;) {
      if (Date.now() > deadline) throw new WatchError('timeout')
      if (left) throw new WatchError(/consent\./.test(left) ? 'consent' : /accounts\.google/.test(left) ? 'sign-in' : 'blocked', left)
      if (loadError) throw new WatchError(/ERR_INTERNET|ERR_NAME|ERR_CONNECTION|ERR_NETWORK|ERR_TIMED_OUT/.test(loadError) ? 'network' : 'unplayable', loadError)
      st = await Promise.race([run<State>(STATE_JS).catch(() => null), sleep(4000).then(() => null)])
      if (st) {
        if (/^consent\./i.test(st.host)) throw new WatchError('consent')
        if (/accounts\.google/i.test(st.host)) throw new WatchError('sign-in')
        const problem = problemOf(st.status, st.reason) || (st.error ? problemOf('ERROR', st.error) : null)
        if (problem) throw new WatchError(problem, st.reason || st.error)
        if (st.drm) throw new WatchError('protected')
        if (st.id && st.id !== req.link.id && !req.page) throw new WatchError('unplayable', 'YouTube showed a different video')
        if (st.ad) adSince ||= Date.now()
        else adSince = 0
        if (adSince && Date.now() - adSince > AD_WAIT_MS) throw new WatchError('ad')
        if (st.ready && !st.ad && ((Number.isFinite(st.duration) && st.duration > 0) || st.live)) break
      }
      await sleep(500)
    }
    const notes: string[] = []
    // The best picture YouTube offers up to 720p: enough to read text on screen without heavy frames.
    await run(`(() => { try { const p = document.querySelector('#movie_player'); p && p.setPlaybackQualityRange && p.setPlaybackQualityRange('hd720', 'hd720') } catch (e) {} })()`).catch(() => undefined)
    // Captions: asked of the player itself, which fetches them as it would for a viewer.
    let track: { code: string; auto: boolean; name: string } | undefined
    if (req.captions && st.tracks.length) {
      track = st.tracks.find((t) => !t.auto && /^en\b/i.test(t.code)) || st.tracks.find((t) => !t.auto) || st.tracks[0]
      const code = JSON.stringify(track.code)
      const ask = `(() => { try { const p = document.querySelector('#movie_player'); p.loadModule && p.loadModule('captions'); p.setOption('captions', 'track', { languageCode: ${code} }) } catch (e) {} })()`
      const again = `(() => { try { const p = document.querySelector('#movie_player'); p.unloadModule && p.unloadModule('captions') } catch (e) {} })()`
      const got = (): boolean => captions.some((c) => c.body)
      // The player fetches a track when it shows captions. Right after a page opens, YouTube can answer that
      // with an empty track until its own checks have run; then the track is asked for once more, after a moment
      // of muted playback, before any frame is read. Captions stay best effort: their absence is said.
      for (let round = 0; round < 2 && !got() && Date.now() < deadline - 30_000; round++) {
        if (round) {
          await run(again).catch(() => undefined)
          await run(`(() => { const v = document.querySelector('video'); v && v.play && v.play().catch(() => {}) })()`).catch(() => undefined)
          await sleep(1200)
        }
        await run(ask).catch(() => undefined)
        for (let i = 0; i < 8 && !got(); i++) await sleep(500)
      }
      await run(`(() => { const v = document.querySelector('video'); v && v.pause && v.pause() })()`).catch(() => undefined)
    }
    const frames: SeenFrame[] = []
    let how: Watched['how']
    let duration = st.live ? Infinity : st.duration
    if (st.live) {
      how = 'live'
      const count = Math.max(1, Math.min(8, req.ask.frames || 6))
      const t0 = Date.now()
      await run(`(() => { const v = document.querySelector('video'); v && v.play && v.play().catch(() => {}) })()`).catch(() => undefined)
      for (let i = 0; i < count && Date.now() < deadline; i++) {
        const f = await run<{ data?: string; width: number; height: number; error?: string }>(`(() => { const v = document.querySelector('video'); try { const s = Math.min(1, ${FRAME_WIDTH} / (v.videoWidth || ${FRAME_WIDTH})); const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); return { data: c.toDataURL('image/jpeg', 0.8).split(',')[1], width: c.width, height: c.height } } catch (e) { return { error: String(e && e.name || e), width: 0, height: 0 } } })()`)
        if (f.data) frames.push({ t: (Date.now() - t0) / 1000, width: f.width, height: f.height, data: f.data })
        await sleep(2500)
      }
      notes.push('This is a live stream: the frames are the live picture a few seconds apart, not moments in a recording.')
    } else {
      const plan = planTimes(duration, req.ask, req.link.start)
      how = plan.how
      let dark = 0
      for (const t of plan.times) {
        if (Date.now() > deadline) {
          notes.push(`Time ran out after ${frames.length} of ${plan.times.length} frames.`)
          break
        }
        // An advertisement in the middle holds the video: wait it out, within limits.
        for (let waited = 0; waited < AD_WAIT_MS; waited += 500) {
          const ad = await run<boolean>(`!!document.querySelector('.ad-showing, .ad-interrupting')`).catch(() => false)
          if (!ad) break
          await sleep(500)
        }
        const f = await run<{ t?: number; width: number; height: number; data?: string; light?: number; error?: string }>(frameJs(t, FRAME_WIDTH))
        if (f.error) {
          if (/SecurityError/.test(f.error)) throw new WatchError('protected', 'the picture cannot be read')
          notes.push(`No frame at ${formatClock(t)}: ${f.error}.`)
          continue
        }
        if ((f.light ?? 255) < 2) dark++
        const shown = Math.round((f.t ?? t) * 100) / 100
        // The picture's own time is what counts: a seek that did not land is said, not hidden.
        if (Math.abs(shown - t) > 0.5) notes.push(`Asked for ${formatClock(t)}, but the frame read is from ${formatClock(shown)}: the video could not be moved there.`)
        frames.push({ t: shown, width: f.width, height: f.height, data: f.data as string })
      }
      if (frames.length && dark === frames.length) notes.push('Every frame read was black: the video may be protected, or genuinely dark at these moments.')
    }
    if (!frames.length) throw new WatchError('unplayable', 'no frame could be read')
    // Captions the player loaded, kept to the stretch looked at (with a little either side) unless it was an overview.
    let caps: Watched['captions']
    if (track) {
      for (let i = 0; i < 12 && !captions.some((c) => c.body); i++) await sleep(500)
      const body = captions.find((c) => c.body)?.body
      const all: CaptionLine[] = body ? captionLines(body) : []
      if (all.length) {
        const lo = how === 'overview' ? 0 : Math.min(...frames.map((f) => f.t)) - 3
        const hi = how === 'overview' ? Infinity : Math.max(...frames.map((f) => f.t)) + 3
        caps = { language: track.name, auto: track.auto, lines: all.filter((l) => l.end >= lo && l.t <= hi) }
      } else notes.push('The video lists captions, but YouTube did not give them to this signed-out player this time (it sometimes withholds them until it trusts the browser). Only the pictures were seen.')
    } else if (req.captions && !st.live) notes.push('This video has no captions.')
    const sheet = await contactSheet(frames, st.title || req.link.id, st.live, ses)
    return { link: req.link, title: st.title || req.link.id, channel: st.channel || undefined, duration, live: st.live, how, frames, captions: caps, notes, sheet }
  } finally {
    try {
      wc.debugger.isAttached() && wc.debugger.detach()
    } catch {
      /* already gone */
    }
    win.destroy()
    // Nothing of the visit stays: cookies, storage and cache go with it.
    await ses.clearStorageData().catch(() => undefined)
    await ses.clearCache().catch(() => undefined)
    fixtureHost = null
  }
}

export const electronVideo: VideoDriver = {
  watch(req) {
    const next = queue.then(() => watchOnce(req))
    queue = next.catch(() => undefined)
    return next
  },
}
