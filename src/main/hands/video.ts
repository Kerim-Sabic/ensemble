// Watching a YouTube video for an agent: the public watch page in a hidden, signed-out browser of its own,
// muted, with nothing remembered afterwards. The video's own decoded frames are read at exact moments (the
// picture's media time, not a guess from the clock), and the captions are the ones YouTube's player loads
// itself. Nothing is downloaded, no control on the page is pressed, no sign-in or cookie choice is made,
// and the page cannot leave YouTube: anything it cannot play is said plainly instead.
import { BrowserWindow, session, type Session } from 'electron'
import { captionLines, captionMatches, guardedEnd, liveFrameCount, MAX_FRAMES, planTimes, problemOf, sampleClock, WatchError, type CaptionLine, type SeenFrame, type Watched } from '@shared/youtube'
import type { VideoDriver, VideoWatchRequest } from './types'

/** In memory only: never written to disk, and emptied after every watch. Not the agents' shared browser. */
const PARTITION = 'ensemble-video'
const DEADLINE_MS = 90_000
/** How long advertisements may hold the video before watching gives up (two unskippable ones back to back can run
 * past 45 s; nothing on the page is pressed to skip them). The whole watch still ends at DEADLINE_MS. */
const AD_WAIT_MS = 60_000
const FRAME_WIDTH = 768
/** Retire the profile if clearing it takes too long. */
const CLEAR_MS = 3000
/** Sites the watch page may load from: YouTube and the Google services its player uses. */
const ALLOWED = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|ytimg\.com|googlevideo\.com|ggpht\.com|googleapis\.com|gstatic\.com|googleusercontent\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|google\.com|google\.[a-z]{2,3}(\.[a-z]{2})?)$/i

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

let prepared: Session | null = null
let generation = 0
let fixtureHost: string | null = null

function profile(): Session {
  if (prepared) return prepared
  const ses = session.fromPartition(`${PARTITION}-${generation}`)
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

/** Draw only inside the presentation callback. The seek clock can change while the old picture is still on screen. */
const frameJs = (id: string, t: number | null): string => `new Promise((resolve) => {
  const v = document.querySelector('video')
  if (!v || !v.requestVideoFrameCallback) return resolve({ error: 'cannot verify the displayed frame' })
  const target = ${JSON.stringify(t)}
  const issue = () => {
    if (document.querySelector('.ad-showing, .ad-interrupting')) return 'advert'
    const p = document.querySelector('#movie_player')
    let pr
    try { pr = (p && p.getPlayerResponse && p.getPlayerResponse()) || window.ytInitialPlayerResponse } catch {}
    if (!pr || pr.videoDetails?.videoId !== ${JSON.stringify(id)} || document.querySelector('video') !== v || !v.isConnected) return 'video changed'
    if (v.mediaKeys || pr.streamingData?.licenseInfos || pr.streamingData?.drmParams) return 'SecurityError'
    return ''
  }
  let finished = false, callback, resume
  const timer = setTimeout(() => finish({error:'no verified picture arrived in time'}), 9500)
  function finish(result) {
    if (finished) return
    finished = true
    clearTimeout(timer)
    clearTimeout(resume)
    v.removeEventListener('seeked', presented)
    if (callback !== undefined) v.cancelVideoFrameCallback(callback)
    if (target !== null && !issue()) v.pause()
    resolve(result)
  }
  const capture = (_now, meta) => {
    if (finished) return
    const problem = issue()
    if (problem) return finish({error:problem})
    if (v.seeking || v.readyState < 2 || !Number.isFinite(meta.mediaTime) ||
        (target !== null && Math.abs(meta.mediaTime - v.currentTime) > 0.5)) {
      callback = v.requestVideoFrameCallback(capture)
      return
    }
    try {
      const scale = Math.min(1, ${FRAME_WIDTH} / Math.max(1, v.videoWidth), 1366 / Math.max(1, v.videoHeight))
      const c = document.createElement('canvas')
      c.width = Math.round(v.videoWidth * scale)
      c.height = Math.round(v.videoHeight * scale)
      const g = c.getContext('2d')
      g.drawImage(v, 0, 0, c.width, c.height)
      const changed = issue()
      if (changed) return finish({error:changed})
      const px = g.getImageData(0, 0, c.width, c.height).data
      let sum = 0, n = 0
      for (let i = 0; i < px.length; i += 4 * 97) { sum += px[i] + px[i + 1] + px[i + 2]; n += 3 }
      finish({t:meta.mediaTime,width:c.width,height:c.height,data:c.toDataURL('image/jpeg', 0.8).split(',')[1],light:n ? sum/n : 0})
    } catch (e) { finish({error:String(e && e.name || e)}) }
  }
  function presented() {
    if (finished) return
    const problem = issue()
    if (problem) return finish({error:problem})
    callback = v.requestVideoFrameCallback(capture)
    // A paused element may have presented the frame just before the seeked event.
    // Let it advance one frame instead of trusting the requested time.
    resume = setTimeout(() => {
      // Playing an ended video would restart it and substitute the opening picture for the ending.
      if (!finished && !issue() && !v.seeking) {
        if (v.ended) return finish({error:'playback ended before a verified picture arrived'})
        v.play().catch(() => {})
      }
    }, 240)
  }
  const problem = issue()
  if (problem) return finish({error:problem})
  if (target === null) presented()
  else {
    v.pause()
    if (Math.abs(v.currentTime - target) < 0.01 && !v.seeking && v.readyState >= 2) presented()
    else {
      v.addEventListener('seeked', presented, { once: true })
      v.currentTime = target
    }
  }
})`

/** A picture of the frames side by side, each with its moment, for the chat. */
async function contactSheet(frames: SeenFrame[], title: string, live: boolean, ses: Session, signal: AbortSignal): Promise<string | undefined> {
  signal.throwIfAborted()
  if (!frames.length) return undefined
  const cols = frames.length <= 4 ? frames.length : frames.length <= 9 ? 3 : 4
  const w = 300
  const tile = (f: SeenFrame, i: number): string => {
    const at = live ? `Live +${sampleClock(f.t)}` : `Decoded ${sampleClock(f.t)}`
    const requested = f.fallback ? '<br>Earlier sample for context' : f.requested === undefined ? '' : `<br>Requested ${sampleClock(f.requested)}`
    return `<figure><img src="data:image/jpeg;base64,${f.data}"><figcaption>${i + 1} · ${at}${requested}</figcaption></figure>`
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
  const abort = (): void => { if (!win.isDestroyed()) win.destroy() }
  signal.addEventListener('abort', abort, { once: true })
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
    signal.removeEventListener('abort', abort)
    abort()
  }
}

async function watchOnce(req: VideoWatchRequest, signal: AbortSignal): Promise<Watched & { sheet?: string }> {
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
  const abort = (): void => { if (!win.isDestroyed()) win.destroy() }
  signal.addEventListener('abort', abort, { once: true })
  const wc = win.webContents
  wc.setAudioMuted(true)
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  let left: string | null = null
  const stay = (e: Electron.Event, url: string): void => {
    try {
      const u = new URL(url)
      if ((u.protocol === 'https:' && /(^|\.)youtube\.com$/i.test(u.hostname)) || (fixtureHost && u.host === fixtureHost)) return
      // YouTube itself asking for its app (vnd.youtube:, intent:) or plain http: not followed, and not a reason to stop.
      if (/(^|\.)youtube\.com$/i.test(u.hostname)) {
        e.preventDefault()
        return
      }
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
    await cancellable(signal, () => win.loadURL('about:blank'))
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
    const run = <T>(js: string): Promise<T> => cancellable(signal, () => wc.executeJavaScript(js, true) as Promise<T>)
    type State = { host: string; path: string; ready: boolean; duration: number; width: number; ad: boolean; error: string; status: string; reason: string; id: string; title: string; channel: string; live: boolean; drm: boolean; tracks: { code: string; auto: boolean; name: string }[] }
    let st: State | null = null
    let adSince = 0
    for (;;) {
      signal.throwIfAborted()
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
        if (!st.ad && st.id && st.id !== req.link.id) throw new WatchError('unplayable', 'YouTube showed a different video')
        if (st.ad) adSince ||= Date.now()
        else adSince = 0
        if (adSince && Date.now() - adSince > AD_WAIT_MS) throw new WatchError('ad')
        if (st.ready && st.id === req.link.id && !st.ad && ((Number.isFinite(st.duration) && st.duration > 0) || st.live)) break
      }
      await sleep(500)
    }
    const notes: string[] = []
    // The best picture YouTube offers up to 720p: enough to read text on screen without heavy frames.
    await run(`(() => { try { const p = document.querySelector('#movie_player'); p && p.setPlaybackQualityRange && p.setPlaybackQualityRange('hd720', 'hd720') } catch (e) {} })()`).catch(() => undefined)
    // Captions: asked of the player itself, which fetches them as it would for a viewer.
    let track: { code: string; auto: boolean; name: string } | undefined
    const matchingCaptions = (): string | undefined => captions.find(c => !!c.body && !!track && captionMatches(c.url, req.link.id, track))?.body
    if (req.captions && !st.live && st.tracks.length) {
      track = st.tracks.find((t) => !t.auto && /^en\b/i.test(t.code)) || st.tracks.find((t) => !t.auto) || st.tracks[0]
      const code = JSON.stringify(track.code)
      const ask = `(() => { try { const p = document.querySelector('#movie_player'); p.loadModule && p.loadModule('captions'); p.setOption('captions', 'track', { languageCode: ${code} }) } catch (e) {} })()`
      const again = `(() => { try { const p = document.querySelector('#movie_player'); p.unloadModule && p.unloadModule('captions') } catch (e) {} })()`
      const got = (): boolean => !!matchingCaptions()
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
        for (let i = 0; i < 8 && !got(); i++) await cancellable(signal, () => sleep(500))
      }
      await run(`(() => { const v = document.querySelector('video'); v && v.pause && v.pause() })()`).catch(() => undefined)
    }
    const frames: SeenFrame[] = []
    const duration = st.live ? Infinity : st.duration
    const plan = st.live ? undefined : planTimes(duration, req.ask, req.link.start)
    const how: Watched['how'] = plan?.how ?? 'live'
    const times: (number | null)[] = plan ? [...plan.times] : Array(liveFrameCount(req.ask.frames)).fill(null)
    const unavailable = new Set(plan?.unavailable)
    const guard = guardedEnd(duration)
    if (plan?.omitted) notes.push(`${plan.omitted} additional requested moments were omitted (limit ${MAX_FRAMES}).`)
    if (unavailable.size) notes.push('A requested time was at or beyond the end. A nearby sample cannot verify it.')
    let dark = 0
    let firstTime: number | undefined
    if (st.live) {
      const { at, from, to } = req.ask
      const requested = at?.length ? at : [from ?? req.link.start, to]
      for (const t of requested.slice(0, MAX_FRAMES)) if (t !== undefined) unavailable.add(t)
      if (unavailable.size) notes.push('Live streams only return current pictures. Seeking to requested times is unavailable.')
      await run("document.querySelector('video')?.play().catch(() => {})")
    }
    for (const t of times) {
      const fallback = t === guard && unavailable.size > 0 && !req.ask.at?.includes(t) && (req.ask.from ?? req.link.start) !== t && req.ask.to !== t
      if (Date.now() > deadline) throw new WatchError('timeout')
      if (t === null && frames.length) await sleep(2500)
      const adDeadline = Math.min(deadline, Date.now() + AD_WAIT_MS)
      for (;;) {
        const state = await run<State>(STATE_JS)
        if (!state.ad) {
          if (state.id !== req.link.id) throw new WatchError('unplayable', 'the video changed')
          break
        }
        if (Date.now() >= adDeadline) throw new WatchError('ad')
        await sleep(500)
      }
      const f = await run<Partial<SeenFrame> & { light?: number; error?: string }>(frameJs(req.link.id, t))
      if (f.error === 'advert') throw new WatchError('ad')
      if (f.error === 'video changed') throw new WatchError('unplayable', f.error)
      if (f.error === 'SecurityError') throw new WatchError('protected')
      if (f.error || !f.data || !f.width || !f.height || typeof f.t !== 'number' || !Number.isFinite(f.t)) {
        notes.push(`Skipped ${t === null ? 'a live picture' : sampleClock(t)}: ${f.error || 'no verifiable frame'}.`)
        if (t !== null && !fallback) {
          unavailable.add(t)
          // A player may never present another frame at the very end. Try the guarded seek once
          // for context, within the same deadline and only in place of a missing picture.
          if (t > guard && times.length < MAX_FRAMES && !times.includes(guard)) times.push(guard)
        }
        continue
      }
      firstTime ??= f.t
      const shown = t === null ? f.t - firstTime : f.t
      if (t === null && frames.length && shown <= frames[frames.length - 1].t) {
        notes.push('Skipped a repeated or out-of-order live picture.')
        continue
      }
      if (!fallback && t !== null && Math.abs(shown - t) > 0.5) unavailable.add(t)
      if ((f.light ?? 255) < 2) dark++
      frames.push({ t: shown, ...(fallback ? { fallback } : t === null ? {} : { requested: t }), width: f.width, height: f.height, data: f.data })
    }
    if (frames.length && dark === frames.length) notes.push('Every frame read was black. The content may be protected or genuinely dark.')
    if (!frames.length) throw new WatchError('unplayable', 'no frame could be read')
    // Captions the player loaded, kept to the stretch looked at (with a little either side) unless it was an overview.
    let caps: Watched['captions']
    if (track) {
      for (let i = 0; i < 4 && !matchingCaptions(); i++) await cancellable(signal, () => sleep(500))
      const body = matchingCaptions()
      const all: CaptionLine[] = body ? captionLines(body) : []
      if (all.length) {
        const lo = how === 'overview' ? 0 : Math.min(...frames.map((f) => f.t)) - 3
        const hi = how === 'overview' ? Infinity : Math.max(...frames.map((f) => f.t)) + 3
        caps = { language: track.name, auto: track.auto, lines: all.filter((l) => l.end >= lo && l.t <= hi) }
      }
    }
    const captionStatus = caps ? undefined : !req.captions ? 'off' : st.live ? 'live' : track ? 'unavailable' : 'unlisted'
    const title = st.title || req.link.id
    const sheet = await cancellable(signal, () => contactSheet(frames, title, st!.live, ses, signal))
    return { link: req.link, title, channel: st.channel || undefined, duration, live: st.live, how, frames, unavailable: [...unavailable], captions: caps, captionStatus, notes, sheet }
  } finally {
    try {
      wc.debugger.isAttached() && wc.debugger.detach()
    } catch {
      /* already gone */
    }
    signal.removeEventListener('abort', abort)
    abort()
    fixtureHost = null
    // Never let the next watch inherit a profile whose storage or cache may still contain this visit.
    const cleared = await Promise.race([
      Promise.all([ses.clearStorageData(), ses.clearCache()]).then(() => true, () => false),
      sleep(CLEAR_MS).then(() => false),
    ])
    if (!cleared) {
      prepared = null
      generation++
    }
  }
}

/** Reject promptly while queued or waiting on a renderer. Never start an aborted job. */
function cancellable<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    signal.throwIfAborted()
    const abort = (): void => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    work().then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export const electronVideo: VideoDriver = {
  watch(req) {
    const deadline = AbortSignal.timeout(DEADLINE_MS)
    const signal = req.signal ? AbortSignal.any([deadline, req.signal]) : deadline
    const result = queue.then(() => {
      signal.throwIfAborted()
      return watchOnce(req, signal)
    })
    queue = result.catch(() => undefined)
    return cancellable(signal, () => result).catch((err) => {
      if (deadline.aborted) throw new WatchError('timeout')
      throw err
    })
  },
}
