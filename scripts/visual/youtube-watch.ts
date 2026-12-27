// Watching YouTube videos with the real driver (src/main/hands/video.ts), in this worktree's Electron, never the
// installed app. Two parts:
//  1. A deterministic fixture: a clip made here (each second its own colour), served from this computer on a
//     page shaped like YouTube's. The frames read must show the colour of the second they say they are from.
//  2. With --public: real public YouTube links (a watch link, a Short, youtu.be with a timestamp) and links that
//     must fail plainly, in the driver's own signed-out profile. Needs the internet; results are written down.
// Build and run:
//   node_modules/.bin/rolldown scripts/visual/youtube-watch.ts --platform node --format esm --no-codeSplitting --file out/test/youtube-watch.mjs --external electron
//   node_modules/electron/dist/electron.exe out/test/youtube-watch.mjs [--edge] [--public] [--out .shots/YouTubeAstra]
//   --edge adds local playback failures, cancellation and recovery checks. It does not require YouTube.
import { app, BrowserWindow, nativeImage } from 'electron'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { electronVideo } from '../../src/main/hands/video'
import { parseYouTube, watchText, WatchError, type Watched } from '../../src/shared/youtube'

const args = process.argv.slice(2)
const out = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : '.shots/YouTubeAstra')
const live = args.includes('--public')
fs.mkdirSync(out, { recursive: true })
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-yt-')))
app.disableHardwareAcceleration()
app.on('window-all-closed', () => undefined)

let passed = 0
let failed = 0
const log: string[] = []
const check = (name: string, ok: unknown, detail = ''): void => {
  if (ok) passed++
  else failed++
  const line = `${ok ? '  ok  ' : '  FAIL'} ${name}${!ok && detail ? ` (${detail})` : ''}`
  console.log(line)
  log.push(line)
}
setTimeout(() => {
  check('the whole run finished within 8 minutes', false)
  finish()
}, 8 * 60_000)

// Each second of the fixture is one colour, so a frame says which second it came from.
const PALETTE = [
  [230, 40, 40],
  [40, 200, 60],
  [40, 80, 230],
  [240, 220, 40],
  [200, 40, 220],
  [40, 220, 220],
]

async function makeClip(): Promise<Buffer> {
  const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { offscreen: true, backgroundThrottling: false } })
  await win.loadURL('about:blank')
  const b64 = (await win.webContents.executeJavaScript(`new Promise((resolve) => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 240; document.body.append(c)
    const g = c.getContext('2d')
    const palette = ${JSON.stringify(PALETTE)}
    const rec = new MediaRecorder(c.captureStream(30), { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 800000 })
    const parts = []
    rec.ondataavailable = (e) => parts.push(e.data)
    rec.onstop = async () => { const buf = await new Blob(parts, { type: 'video/webm' }).arrayBuffer(); let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); resolve(btoa(s)) }
    const t0 = performance.now()
    const draw = () => {
      const t = (performance.now() - t0) / 1000
      const k = Math.min(palette.length - 1, Math.floor(t))
      g.fillStyle = 'rgb(' + palette[k].join(',') + ')'; g.fillRect(0, 0, 320, 240)
      g.fillStyle = '#fff'; g.font = 'bold 64px sans-serif'; g.fillText(t.toFixed(1), 20, 220)
      if (t < palette.length) requestAnimationFrame(draw); else rec.stop()
    }
    rec.start(100); draw()
  })`)) as string
  win.destroy()
  return Buffer.from(b64, 'base64')
}

const FIXTURE_PAGE = `<!doctype html><meta charset="utf-8"><title>Fixture clip - YouTube</title><body style="margin:0;background:#000">
<script>
window.ytInitialPlayerResponse = { playabilityStatus: { status: 'OK' }, videoDetails: { videoId: 'FixtureClip', title: 'Fixture clip', author: 'Ensemble tests', isLive: false } }
// A recorded WebM does not say how long it is until it has been read to the end: read it, then show the player.
const v = document.createElement('video'); v.muted = true; v.src = '/clip.webm'; v.preload = 'auto'
v.addEventListener('loadedmetadata', () => { if (v.duration === Infinity) { v.currentTime = 1e9; v.addEventListener('durationchange', () => { v.currentTime = 0; document.body.append(v) }, { once: true }) } else document.body.append(v) }, { once: true })
</script>`

const BAD_PAGE = `<!doctype html><title>Gone - YouTube</title><script>window.ytInitialPlayerResponse = { playabilityStatus: { status: 'ERROR', reason: 'This video is unavailable' } }</script>`

// Change the player while the production driver is reading it. Simulate a clock which advances without
// a new picture, a change during the actual draw, and a renderer which stops responding during capture.
const FAULTS = `<script>
const fault = location.search.slice(1)
if (fault === 'stale') v.requestVideoFrameCallback = () => 0
if (fault === 'no-callback') v.requestVideoFrameCallback = undefined
if (fault === 'redirect') setTimeout(() => location.href = 'http://www.youtube.com/watch?v=FixtureClip', 50)
const draw = CanvasRenderingContext2D.prototype.drawImage
CanvasRenderingContext2D.prototype.drawImage = function(...args) {
  if (fault === 'advert') document.body.classList.add('ad-showing')
  if (fault === 'changed') window.ytInitialPlayerResponse.videoDetails.videoId = 'OtherFilm01'
  if (fault === 'busy') {
    navigator.sendBeacon('/drawing')
    const end = performance.now() + 5000
    while (performance.now() < end) {}
  }
  return draw.apply(this, args)
}
</script>`

/** The average colour of the middle of a JPEG frame. */
function middleColour(b64: string): number[] {
  const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'))
  const { width, height } = img.getSize()
  const px = img.toBitmap()
  const sum = [0, 0, 0]
  let n = 0
  for (let y = Math.floor(height * 0.2); y < height * 0.6; y += 4)
    for (let x = Math.floor(width * 0.3); x < width * 0.9; x += 4) {
      const i = (y * width + x) * 4
      sum[0] += px[i + 2]
      sum[1] += px[i + 1]
      sum[2] += px[i]
      n++
    }
  return sum.map((v) => Math.round(v / n))
}
const near = (a: number[], b: number[]): boolean => a.every((v, i) => Math.abs(v - b[i]) < 45)

function save(name: string, w: Watched & { sheet?: string }): void {
  const dir = path.join(out, name)
  fs.mkdirSync(dir, { recursive: true })
  w.frames.forEach((f, i) => fs.writeFileSync(path.join(dir, `frame-${String(i + 1).padStart(2, '0')}-${f.t.toFixed(2)}s.jpg`), Buffer.from(f.data, 'base64')))
  if (w.sheet) fs.writeFileSync(path.join(dir, 'sheet.jpg'), Buffer.from(w.sheet, 'base64'))
  fs.writeFileSync(path.join(dir, 'tool-text.txt'), watchText(w))
}

function finish(): void {
  const summary = `${passed} passed, ${failed} failed`
  console.log(summary)
  fs.writeFileSync(path.join(out, live ? 'results-public.txt' : 'results-fixture.txt'), [...log, summary].join('\n') + '\n')
  app.exit(failed ? 1 : 0)
}

app.whenReady().then(async () => {
  try {
    // ----- 1. the deterministic fixture -----
    const clip = await makeClip()
    check('a fixture clip was made', clip.length > 10_000, String(clip.length))
    let drawing: (() => void) | undefined
    let queuedOpened = false
    const server = http.createServer((req, res) => {
      if (req.url === '/clip.webm') {
        // Byte ranges, as any video host serves them: without them a browser cannot seek in a plain file.
        const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
        if (m) {
          const a = Number(m[1])
          const b = m[2] ? Math.min(Number(m[2]), clip.length - 1) : clip.length - 1
          res.writeHead(206, { 'content-type': 'video/webm', 'content-length': b - a + 1, 'content-range': `bytes ${a}-${b}/${clip.length}`, 'accept-ranges': 'bytes' })
          res.end(clip.subarray(a, b + 1))
        } else {
          res.writeHead(200, { 'content-type': 'video/webm', 'content-length': clip.length, 'accept-ranges': 'bytes' })
          res.end(clip)
        }
      } else if (req.url?.startsWith('/watch')) {
        if (req.url === '/watch?queued') queuedOpened = true
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end(req.url.startsWith('/watch?') ? FIXTURE_PAGE + FAULTS : FIXTURE_PAGE)
      } else if (req.url === '/drawing') {
        res.writeHead(204).end()
        drawing?.()
      } else if (req.url?.startsWith('/gone')) {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end(BAD_PAGE)
      } else if (req.url?.startsWith('/leave')) {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end(`<script>location.href = 'https://example.org/'</script>`)
      } else {
        res.writeHead(404)
        res.end()
      }
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
    const port = (server.address() as { port: number }).port
    const link = parseYouTube('https://www.youtube.com/watch?v=FixtureClip')!
    const at = [0.5, 2.5, 4.5]
    const w = await electronVideo.watch({ link, ask: { at }, captions: false, page: `http://127.0.0.1:${port}/watch` })
    save('fixture', w)
    check('fixture: three frames were read', w.frames.length === 3, String(w.frames.length))
    check('fixture: each frame is stamped with the moment asked for (within 0.1 s)', w.frames.every((f, i) => Math.abs(f.t - at[i]) <= 0.1), w.frames.map((f) => f.t).join(', '))
    const colours = w.frames.map((f) => middleColour(f.data))
    check('fixture: each frame shows the colour of its own second (real decoded pictures, not the first frame again)', colours.every((c, i) => near(c, PALETTE[Math.floor(at[i])])), JSON.stringify(colours))
    check('fixture: the duration was read', Math.abs(w.duration - 6) < 0.5, String(w.duration))
    check('fixture: a contact sheet was made for the chat', !!w.sheet && Buffer.from(w.sheet, 'base64').length > 2000)
    const overview = await electronVideo.watch({ link, ask: { frames: 6 }, captions: false, page: `http://127.0.0.1:${port}/watch` })
    const oc = overview.frames.map((f) => middleColour(f.data))
    check('fixture: an overview spreads frames over the whole clip, one per second here', overview.how === 'overview' && overview.frames.length === 6 && oc.every((c, i) => near(c, PALETTE[i])), JSON.stringify(oc))
    try {
      await electronVideo.watch({ link, ask: {}, captions: false, page: `http://127.0.0.1:${port}/gone` })
      check('fixture: a video YouTube calls unavailable fails plainly', false, 'it was watched')
    } catch (e) {
      check('fixture: a video YouTube calls unavailable fails plainly', e instanceof WatchError && e.problem === 'not-found', String(e))
    }
    try {
      await electronVideo.watch({ link, ask: {}, captions: false, page: `http://127.0.0.1:${port}/leave` })
      check('fixture: a page that tries to leave YouTube is stopped', false, 'it was watched')
    } catch (e) {
      check('fixture: a page that tries to leave YouTube is stopped', e instanceof WatchError && e.problem === 'blocked', String(e))
    }
    if (args.includes('--edge')) {
      const watch = (fault: string, signal?: AbortSignal) => electronVideo.watch({
        link, ask: { at: [2.5] }, captions: false, page: `http://127.0.0.1:${port}/watch?${fault}`, signal,
      })
      for (const [fault, reason] of [['stale', 'unplayable'], ['no-callback', 'unplayable'], ['advert', 'ad'], ['changed', 'unplayable']]) {
        const result = await watch(fault).then(() => 'accepted', e => e instanceof WatchError ? e.problem : String(e))
        check(`fixture: refuse ${fault} pictures`, result === reason, result)
      }
      const stop = new AbortController()
      const waiting = new AbortController()
      let stoppedAt = 0
      drawing = () => {
        stoppedAt = Date.now()
        stop.abort()
      }
      const hung = watch('busy', stop.signal).then(() => false, e => e === stop.signal.reason)
      const queued = watch('queued', waiting.signal).then(() => false, e => e === waiting.signal.reason)
      waiting.abort()
      const aborted = await hung
      const elapsed = Date.now() - stoppedAt
      check('fixture: Stop interrupts a busy renderer', aborted && stoppedAt > 0 && elapsed < 1500, String(elapsed))
      const next = await watch('redirect')
      check('fixture: a cancelled wait never loaded its watch page', (await queued) && !queuedOpened)
      check('fixture: the next watch survives a blocked plain HTTP redirect and shows the requested picture',
        next.frames.length === 1 && Math.abs(next.frames[0].t - 2.5) <= 0.1 && near(middleColour(next.frames[0].data), PALETTE[2]))
    }
    server.close()

    // ----- 2. real public YouTube -----
    if (live) {
      const cases: { name: string; url: string; ask: { at?: number[]; from?: number; to?: number; frames?: number } }[] = [
        { name: 'public-watch-overview', url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', ask: { frames: 6 } },
        { name: 'public-short', url: 'https://www.youtube.com/shorts/KWsoPjg42PA', ask: { frames: 4 } },
        { name: 'public-youtu.be-timestamp', url: 'https://youtu.be/dQw4w9WgXcQ?t=43', ask: {} },
      ]
      for (const c of cases) {
        const l = parseYouTube(c.url)!
        const t0 = Date.now()
        try {
          const r = await electronVideo.watch({ link: l, ask: c.ask, captions: true })
          save(c.name, r)
          const shows = r.frames.map((f) => middleColour(f.data))
          check(`public ${c.name}: ${r.frames.length} frames of "${r.title}" in ${Math.round((Date.now() - t0) / 1000)} s`, r.frames.length > 0 && shows.some((s) => s.some((v) => v > 20)), JSON.stringify(shows))
          if (c.ask.at === undefined && c.ask.from === undefined && l.start) check(`public ${c.name}: the link's own timestamp is where it looked`, r.frames[0].t >= l.start - 0.5 && r.frames.at(-1)!.t <= l.start + 15.5, r.frames.map((f) => f.t).join(', '))
          console.log(`    captions: ${r.captions ? `${r.captions.lines.length} lines (${r.captions.language})` : 'none'}; notes: ${r.notes.join(' | ') || 'none'}`)
          log.push(`    ${c.name}: captions ${r.captions ? `${r.captions.lines.length} lines (${r.captions.language}, ${r.captions.auto ? 'auto' : 'written'})` : 'none'}; notes: ${r.notes.join(' | ') || 'none'}`)
        } catch (e) {
          check(`public ${c.name}`, false, String(e))
        }
      }
      for (const [name, url, want] of [
        ['private or missing video', 'https://www.youtube.com/watch?v=aaaaaaaaaaa', ['not-found', 'private', 'unplayable']],
      ] as [string, string, string[]][]) {
        try {
          await electronVideo.watch({ link: parseYouTube(url)!, ask: {}, captions: false })
          check(`public ${name}: fails plainly`, false, 'it was watched')
        } catch (e) {
          check(`public ${name}: fails plainly (${e instanceof WatchError ? e.problem : 'other'})`, e instanceof WatchError && want.includes(e.problem), String(e))
        }
      }
    }
  } catch (e) {
    check('the run did not stop early', false, (e as Error).stack || String(e))
  }
  finish()
})
