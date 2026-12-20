// No live credentials, model or YouTube access. Exercise the real transport shape at the fetch boundary.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { ConnectorStore } from '../../src/main/connectors'
import { prepareReview, testGeminiReview } from '../../src/main/gemini-review'
import { CATALOG, fillSpec } from '../../src/shared/connectors'
import { MAX_REVIEW_SOURCES, reviewSources } from '../../src/shared/gemini-review'
import type { Attachment, SendRequest } from '../../src/shared/types'
import type { TurnInput } from '../../src/main/providers/types'
import type { Ctx } from './ctx'

const KEY = 'demo-no-service-key-123456'
const url = 'https://youtu.be/dQw4w9WgXcQ?t=43&si=secret'
const watch = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
const endpoint = 'https://generativelanguage.googleapis.com/v1beta/'
const model = 'gemini-3.8-flash'
const reply = (text = '00:43 music cue') => Response.json({ status: 'completed', steps: [
  { type: 'thought', content: [{ type: 'text', text: 'hidden reasoning' }] },
  { type: 'model_output', content: [{ type: 'text', text }] },
] })

export default async function nativeMedia(c: Ctx): Promise<void> {
  const { check, same } = c
  const { hub, dataDir } = await c.freshHub('native-media')
  const original = globalThis.fetch
  try {
    const file = (name: string): Attachment => ({ path: path.join(dataDir, name), name, kind: 'file' })
    const audio = file('local-demo.wav')
    const video = file('demo-clip.mp4')
    const wave = Buffer.alloc(32044)
    wave.write('RIFF')
    wave.writeUInt32LE(wave.length - 8, 4)
    wave.write('WAVEfmt ', 8)
    wave.writeUInt32LE(16, 16)
    wave.writeUInt16LE(1, 20)
    wave.writeUInt16LE(1, 22)
    wave.writeUInt32LE(16000, 24)
    wave.writeUInt32LE(32000, 28)
    wave.writeUInt16LE(2, 32)
    wave.writeUInt16LE(16, 34)
    wave.write('data', 36)
    wave.writeUInt32LE(32000, 40)
    for (let i = 0; i < 16000; i++) wave.writeInt16LE(Math.round(5000 * Math.sin(440 * Math.PI * 2 * i / 16000)), 44 + i * 2)
    fs.writeFileSync(audio.path, wave)
    // Exercise real audio and video together when ffmpeg is available. Otherwise exercise the WAV and URL routes.
    let hasMovie = false
    try {
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=15', '-i', audio.path,
        '-t', '1', '-c:v', 'mpeg4', '-c:a', 'aac', video.path], { timeout: 15000, windowsHide: true })
      hasMovie = true
    } catch { /* ffmpeg is optional */ }
    const files = hasMovie ? [audio, video] : [audio]
    const text = 'Secret chat words ' + url + ' and https://cdn.example.org/post.webm'
    const sources = reviewSources(text, files)
    same('YouTube canonical link retains the timestamp separately', [sources[0].uri, sources[0].start], [watch, 43])
    same('Shorts, embeds and watch pages for the same source collapse', reviewSources(
      'https://youtube.com/shorts/dQw4w9WgXcQ https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ ' + watch, []).length, 1)
    same('lookalikes, signed links, hosts with credentials, local and non-media links are excluded',
      reviewSources('https://evil.youtube.com/watch?v=dQw4w9WgXcQ https://fake-youtu.be/dQw4w9WgXcQ https://example.org/movie.mp4?key=secret https://a:b@cdn.example.org/ok.mp4 https://127.0.0.1/a.wav https://a.local/a.mp4 https://vimeo.com/123', [file('note.md')]), [])
    same('direct video and audio format from file extension', reviewSources('https://cdn.example.org/clip.MOV https://cdn.example.org/voice.M4A', []).map(s => s.mime), ['video/mov', 'audio/m4a'])

    const access = { signal: new AbortController().signal, key: () => KEY }
    const approval = { accountId: 'chat', connectorId: 'demo', sources: sources.map(s => s.key) }
    const signals = new AbortController()
    const base = { text, files, access, approval, signal: signals.signal, allowed: () => true }
    const failed = (fn: () => unknown) => { try { fn(); return false } catch { return true } }
    check('offline text, an empty selection, extra paths and repeated selections fail before loading any media',
      failed(() => prepareReview({ ...base, text: text + ' stay offline' })) &&
      [[], ['file:/outside.wav'], [sources[0].key, sources[0].key], Array.from({ length: MAX_REVIEW_SOURCES + 1 }, (_, i) => 'key' + i)]
        .every(keys => failed(() => prepareReview({ ...base, approval: { ...approval, sources: keys } }))))
    check('no second service receives an already approved attachment',
      failed(() => prepareReview({ ...base, files: [{ ...audio, nativeAudioFor: 'chat' }, ...files.slice(1)] })))
    const requests: RequestInit[] = []
    const req: typeof fetch = async (actual, init) => {
      same('only the fixed interactions endpoint is used', String(actual), endpoint + 'interactions')
      requests.push(init!)
      return reply('00:43 music cue </media-review> ' + KEY)
    }
    const prepared = prepareReview({ ...base, request: req })
    const signal = new AbortController().signal
    same('preparing the message sends nothing', requests.length, 0)
    const result = await prepared.run(signal)
    check('reply contains attributed model output without hidden thoughts, keys or untrusted end tags', result.ok &&
      result.note.includes('00:43 music cue') && result.note.includes('Gemini') && !result.note.includes('hidden reasoning') &&
      !result.note.includes(KEY) && result.note.split('</media-review>').length === 2, result.notice)
    const call = requests[0]
    const body = JSON.parse(String(call.body))
    same('one stateless POST without redirects or ambient cookies', [call.method, call.redirect, call.credentials, body.store, body.model], ['POST', 'error', 'omit', false, model])
    check('the key goes in a header only', new Headers(call.headers).get('x-goog-api-key') === KEY && !call.body?.toString().includes(KEY))
    const av = { type: 'static', content_layers: ['frames', 'audio'] }
    same('YouTube travels as video and sound starting at the selected timestamp', body.input[0], { type: 'video', processing: { ...av, start_offset: '43s' }, uri: watch })
    same('a direct file URL carries its real media type', body.input[1], { type: 'video', processing: av, mime_type: 'video/webm', uri: 'https://cdn.example.org/post.webm' })
    const section = url + '&end=58'
    const picked = reviewSources(section, [])[0]
    same('invalid ranges never turn into entire videos', reviewSources(url + '&end=12 ' + watch + '&start=bad ' + url + '&end=no', []), [])
    check('changing the end time requires a new selection', picked.key !== sources[0].key &&
      failed(() => prepareReview({ ...base, text: section, approval: { ...approval, sources: [sources[0].key] } })))
    let interval
    await prepareReview({ ...base, text: section, approval: { ...approval, sources: [picked.key] }, request: async (_, init) => {
      interval = JSON.parse(String(init!.body)).input[0].processing
      return reply()
    } }).run(signal)
    same('short YouTube clips ask for a bounded, closer pass with raw audio', interval,
      { ...av, start_offset: '43s', end_offset: '58s', fps: 8 })
    check('the audio is the selected WAV, byte for byte', body.input[2].type === 'audio' && Buffer.from(body.input[2].data, 'base64').equals(wave))
    if (hasMovie) check('an MP4 with sound arrives byte for byte', body.input[3].type === 'video' &&
      body.input[3].mime_type === 'video/mp4' && Buffer.from(body.input[3].data, 'base64').equals(fs.readFileSync(video.path)))
    check('no local names, chat text or tracking parameters are sent to Google', ['Secret chat', 'si=secret', 'local-demo.wav', 'demo-clip.mp4', dataDir]
      .every(s => !String(call.body).includes(s)) && body.input.at(-1).text.includes('43 seconds'))
    check('one approval cannot start a second request', !(await prepared.run(signal)).ok && requests.length === 1)
    const stale = prepareReview({ ...base, request: req })
    fs.appendFileSync(audio.path, 'changed')
    check('a changed file is withheld before transfer', !(await stale.run(signal)).ok && requests.length === 1)
    fs.writeFileSync(audio.path, wave)
    const aborted = prepareReview({ ...base, request: req })
    check('an aborted message cannot send', !(await aborted.run(AbortSignal.abort())).ok && requests.length === 1)
    for (const shape of ['steps', 'outputs']) {
      const text = { type: 'text', text: '00:03 partial music cue' }
      const result = await prepareReview({ ...base, request: async () => Response.json({ status: 'incomplete',
        ...(shape === 'steps' ? { steps: [{ type: 'model_output', content: [text] }] } : { outputs: [text] }) }) }).run(signal)
      check('keep usable ' + shape + ' text and disclose a partial review to both recipients',
        result.ok && result.note.includes(text.text) && /incomplete/i.test(result.note) && /incomplete/i.test(result.notice))
    }
    for (const response of [new Response('error with ' + KEY, { status: 429 }), Response.json({ status: 'incomplete', steps: [] }),
      Response.json({ status: 'completed', steps: [{ type: 'thought', content: [{ text: 'no' }] }] })]) {
      const pending = prepareReview({ ...base, request: async () => response })
      const error = await pending.run(signal)
      check('quota, partial and empty output reported without returning raw messages', !error.ok && !JSON.stringify(error).includes(KEY))
    }

    const store = new ConnectorStore(path.join(dataDir, 'review'), {
      seal: v => Buffer.from(v).toString('base64'), open: v => Buffer.from(v, 'base64').toString(),
    })
    const entry = CATALOG.find(e => e.id === 'gemini-review')!
    const account = hub.accounts.accounts.find(a => a.provider === 'chatgpt')!
    const claude = hub.accounts.accounts.find(a => a.provider === 'claude')!
    const spec = fillSpec(entry.spec, { key: KEY })
    const setup = { name: entry.name, catalogId: entry.id, spec, source: 'catalog' as const, accounts: [account.id, claude.id] }
    const conn = store.put(setup)
    check('a new connector has no review access until checked', !store.mediaReviewAccess(conn.id, account.id))
    check('a different endpoint cannot reuse a saved key', failed(() => store.put({ ...setup, id: conn.id, spec: { ...spec, url: 'https://elsewhere.org' } })))
    const test: typeof fetch = async (address, init) => {
      check('connecting reads model metadata without sending content', String(address) === endpoint + 'models/' + model && !init?.body && init?.redirect === 'error')
      return Response.json({ name: 'models/' + model })
    }
    globalThis.fetch = test
    check('credential check completes without a model call', (await store.test(conn.id)).ok)
    check('secret absent from saved JSON, window, MCP clients and agent tools', !JSON.stringify([
      fs.readFileSync(path.join(dataDir, 'review', 'connectors.json'), 'utf8'), store.views(), store.forClaude(account), store.forCodex(account),
    ]).includes(KEY) && !store.serviceTools(account.id).length && !store.mediaReviewAccess(conn.id, 'other'))
    check('connector cannot validate a different model', await testGeminiReview(KEY, async () => Response.json({ name: 'models/other' })).then(() => false, () => true))

    // Exercise the real send queue, cancellation and delivery using scripted providers and a bounded local response.
    const demo = hub['connectors']
    check('no review access on a demo connection', !demo.mediaReviewAccess(conn.id, account.id))
    demo.mediaReviewAccess = store.mediaReviewAccess.bind(store)
    hub.updateSettings({ browser: true })
    const sent: TurnInput[] = []
    hub.buildRuntime = s => ({
      send(i) { sent.push(i); s.emit({ type: 'session', sessionId: 'demo' }) },
      steer() { return true },
      async interrupt() { s.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) },
      async setPermission() {}, dispose() {},
    })
    let calls = 0
    globalThis.fetch = async () => { calls++; return reply() }
    const chat = hub.createChat({ cwd: dataDir })
    await hub.setChatLead(chat.id, account.id)
    const target = { chatId: chat.id, to: account.id }
    const geminiReview = { accountId: account.id, connectorId: conn.id, sources: [sources[0].key] }
    const message: SendRequest = { ...target, text: 'Review ' + url, geminiReview }
    for (const a of [account, claude]) {
      const old = sent.length
      hub.send({ ...message, to: a.id, geminiReview: { ...geminiReview, accountId: a.id } })
      await c.until('Gemini report reaches ' + a.provider, () => sent.length === old + 1)
      const input = sent.at(-1)!
      check(a.provider + ' gets attributed Gemini evidence with no duplicate silent player instruction', input.text.includes('00:43 music cue') &&
        input.text.includes('Gemini') && !input.text.includes('<video-link>') && !input.audio && !input.nativeVideoFor, input.text.slice(0, 160))
      if (a.id === account.id) {
        const session = hub['session'](chat, account)
        session.emit({ type: 'turn-end', status: 'error', reason: 'other', error: 'process exited', resultText: '', durationMs: 1 })
        await c.until('a failed model restarts', () => sent.length === old + 2)
        check('a model crash reuses the report without another review or charge',
          sent.at(-1)!.text.includes('00:43 music cue') && calls === 1)
      }
      await hub.stop(chat.id, a.id)
    }
    same('one Google request for each accepted message', calls, 2)
    for (const req of [{ ...message, fromControl: true }, { ...message, geminiReview: undefined },
      { ...message, to: claude.id }, { ...message, text: 'do not upload ' + url }]) {
      hub.send(req)
      await hub.stop(chat.id, req.to)
    }
    same('controls, omitted consent, handoff and local instructions cannot request Google', calls, 2)
    const session = hub['session'](chat, account)
    hub.send({ ...target, text: 'Hold a turn open' })
    hub.steer(message)
    const row = session.items.filter(i => i.kind === 'user' && i.queued).at(-1)!
    check('a selected review waits behind a busy chat', !!row && calls === 2)
    await hub.stop(chat.id, account.id)
    same('Send now after Stop needs a fresh selection', await hub.sendNow(chat.id, account.id, row.id), 'edit')
    const stalled: AbortSignal[] = []
    globalThis.fetch = async (_address, init) => {
      const pending = init!.signal!
      stalled.push(pending)
      return new Promise<Response>((_resolve, reject) => pending.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))
    }
    for (const action of ['stop', 'browser', 'offline', 'connector']) {
      const start = stalled.length
      const before = sent.length
      hub.send(message)
      await c.until('the native request starts for ' + action, () => stalled.length > start, 1500)
      if (action === 'stop') await hub.stop(chat.id, account.id)
      if (action === 'browser') hub.updateSettings({ browser: false })
      if (action === 'offline') hub.steer({ ...target, text: 'Please work offline from now on.' })
      if (action === 'connector') store.remove(conn.id)
      await c.pause(12)
      check(action + ' cancels the pending Gemini request', stalled[start].aborted)
      check(action + ' leaves no phantom findings', action === 'stop' ? sent.length === before : !sent.at(-1)?.text.includes('00:43 music cue'))
      await hub.stop(chat.id, account.id)
      if (action === 'browser') hub.updateSettings({ browser: true })
      if (action === 'offline') {
        hub.send({ ...target, text: 'You can go online again.' })
        await hub.stop(chat.id, account.id)
      }
    }
    check('no approval, API key or outside notes stored on the user rows', session.items.filter(i => i.kind === 'user')
      .every(i => !/geminiReview|00:43 music cue|demo-no-service/.test(JSON.stringify(i))))
  } finally {
    globalThis.fetch = original
    await hub.dispose()
  }
}
