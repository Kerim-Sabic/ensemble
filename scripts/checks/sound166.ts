// Using every model to the full of what its own runtime takes (t166, 2026-12-20), with sound first: a sound file the
// person approves reaches a model that can hear it as the real samples, by the route that model's runtime actually
// carries, and a model that cannot hear it is told so (and the person sees it) instead of guessing from a name.
// Scripted runtimes, an in-memory ACP agent and generated tones only: no account, model, upload or user file.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AgentApp, ClientApp, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'
import { approvedSounds, shareable, soundContext, soundReach } from '../../src/shared/media'
import { LISTEN, ListenError, ListenStopped, listenWindow, wavBytes, wavInfo } from '../../src/main/audio'
import { findTool } from '../../src/main/film-scan'
import { toolContent, type AgentRuntime, type RuntimeEvent, type RuntimeOptions, type TurnInput } from '../../src/main/providers/types'
import { GeminiRuntime, soundMime } from '../../src/main/providers/gemini'
import type { AgentSession, RunSpec } from '../../src/main/session'
import type { Attachment, Item, ModelOption } from '../../src/shared/types'
import type { Ctx } from './ctx'

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** A tone: `hz` at `rate`, `channels` channels (the right channel at half volume), `bits` 16 or float 32. */
function tone(file: string, seconds: number, o: { rate: number; channels: number; hz: number; float?: boolean }): void {
  const frames = Math.round(seconds * o.rate)
  const bytes = o.float ? 4 : 2
  const align = bytes * o.channels
  const out = Buffer.alloc(44 + frames * align)
  out.write('RIFF', 0); out.writeUInt32LE(out.length - 8, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16)
  out.writeUInt16LE(o.float ? 3 : 1, 20); out.writeUInt16LE(o.channels, 22); out.writeUInt32LE(o.rate, 24); out.writeUInt32LE(o.rate * align, 28)
  out.writeUInt16LE(align, 32); out.writeUInt16LE(bytes * 8, 34); out.write('data', 36); out.writeUInt32LE(frames * align, 40)
  for (let f = 0; f < frames; f++) {
    const v = Math.sin((2 * Math.PI * o.hz * f) / o.rate) * 0.5
    for (let ch = 0; ch < o.channels; ch++) {
      const x = ch === 0 ? v : v / 2
      const at = 44 + f * align + ch * bytes
      if (o.float) out.writeFloatLE(x, at)
      else out.writeInt16LE(Math.round(x * 32767), at)
    }
  }
  fs.writeFileSync(file, out)
}

/** Samples of a 16-bit mono WAV, and its rate. */
function samplesOf(b64: string): { rate: number; s: Float32Array } {
  const buf = Buffer.from(b64, 'base64')
  const rate = buf.readUInt32LE(24)
  const n = (buf.length - 44) / 2
  const s = new Float32Array(n)
  for (let i = 0; i < n; i++) s[i] = buf.readInt16LE(44 + i * 2) / 32768
  return { rate, s }
}

class Fake implements AgentRuntime {
  static all: Fake[] = []
  sent: TurnInput[] = []
  disposed = false
  constructor(public s: AgentSession, public run?: RunSpec) { Fake.all.push(this) }
  private say(ev: RuntimeEvent): void { if (!this.disposed) this.s.emit(ev) }
  send(input: TurnInput): void { this.sent.push(input); this.say({ type: 'session', sessionId: 'demo', model: this.run?.model || this.s.account.model || undefined }) }
  steer(): boolean { return false }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  finish(): void { this.say({ type: 'turn-end', status: 'done', resultText: 'ok', durationMs: 1 }) }
  dispose(): void { this.disposed = true }
}

/** An ACP agent in memory that declares (or not) that it takes audio, and keeps every prompt it gets. */
function acpPeer(audio: boolean, files = false) {
  const prompts: unknown[][] = []
  const select = (id: string, value: string, values: string[]) => ({ type: 'select' as const, id, name: id, currentValue: value, options: values.map((v) => ({ value: v, name: v })) })
  const now: Record<string, string> = { model: 'gemini-pro-example', mode: 'default' }
  const opts = () => [select('model', now.model, ['gemini-pro-example']), select('mode', now.mode, ['default', 'auto'])]
  const connect = (_exe: string, _cwd: string, app: ClientApp) => {
    const agent = new AgentApp()
      .onRequest('initialize', () => ({ protocolVersion: PROTOCOL_VERSION, agentCapabilities: { promptCapabilities: { image: true, audio, embeddedContext: files }, mcpCapabilities: { http: true }, sessionCapabilities: { resume: {}, close: {} } }, authMethods: [{ id: 'oauth-personal', name: 'Google' }] }))
      .onRequest('authenticate', () => ({}))
      .onRequest('session/new', () => ({ sessionId: 'acp-1', configOptions: opts() }))
      .onRequest('session/resume', () => ({ configOptions: opts() }))
      .onRequest('session/set_config_option', ({ params }) => { now[params.configId] = String(params.value); return { configOptions: opts() } })
      .onRequest('session/set_mode', () => ({}))
      .onRequest('session/prompt', async ({ params, client }) => {
        prompts.push(params.prompt as unknown[])
        await client.notify('session/update', { sessionId: params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Heard it.' } } })
        return { stopReason: 'end_turn' as const }
      })
    return app.connect(agent)
  }
  return { prompts, connect }
}

export default async function sound166(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-sound166-'))
  const astra: ModelOption = { value: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', inputModalities: ['text', 'image', 'audio'] }
  const sol: ModelOption = { value: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', inputModalities: ['text', 'image'] }

  // ---- what each runtime takes ----
  same('routes come from what each runtime says it takes', [
    soundReach('chatgpt', astra).route, soundReach('chatgpt', sol).route, soundReach('chatgpt', { value: 'x', label: 'X' }).route,
    soundReach('gemini', undefined, { audio: true }).route, soundReach('gemini', undefined, { audio: false }).route, soundReach('gemini', undefined).route,
    soundReach('claude', { value: 'opus', label: 'Opus 5.5' }).route, soundReach('operator', undefined).route,
  ], ['listen', 'local', 'local', 'native', 'local', 'unknown', 'local', 'local'])
  same('never from a name: an "astra" without audio in its list cannot hear, any model with audio can', [
    soundReach('chatgpt', { value: 'gpt-6-astra', label: 'GPT-6-Astra', inputModalities: ['text', 'image'] }).route,
    soundReach('chatgpt', { value: 'northwind-voice-1', label: 'Northwind Voice', inputModalities: ['text', 'audio'] }).route,
  ], ['local', 'listen'])
  check('a model that takes no sound is named with what it does take', /GPT-6\.1-Sol takes text and image only/.test(soundReach('chatgpt', sol).why))
  const wav = (name: string, who?: string, model?: string): Attachment => ({ kind: 'file', name, path: path.join(dir, name), ...(who ? { nativeAudioFor: who } : {}), ...(model ? { nativeAudioModel: model } : {}) })
  same('an approval holds for its own account and its own message only', [
    approvedSounds([wav('a.wav', 'one'), wav('b.mp3', 'two'), wav('c.wav')], 'Listen to these', 'one').map((f) => f.name),
    approvedSounds([wav('a.wav', 'one')], 'Keep this offline', 'one').length,
    approvedSounds([wav('a.wav', 'one')], 'Listen', undefined).length,
  ], [['a.wav'], 0, 0])
  const told = soundContext([wav('a.wav', 'one'), wav('b.wav')], 'Listen', soundReach('chatgpt', astra), 'one')
  check('a model that hears is told to pass each audio block to audio(block), and which file', told.includes('listen_audio') && told.includes('audio(block)') && told.includes('"a.wav"') && /cannot hear \["b.wav"\]/.test(told))
  const deaf = soundContext([wav('a.wav', 'one')], 'Listen', soundReach('claude', undefined), 'one')
  check('a model that cannot hear is told not to describe the sound', /cannot hear/.test(deaf) && /Do not describe how they sound/.test(deaf) && !deaf.includes('listen_audio'))
  same('no sound, no words added', soundContext([{ kind: 'file', name: 'plan.md', path: 'plan.md' }], 'x', soundReach('chatgpt', astra), 'one'), '')

  // ---- the real samples of a window ----
  const stereo = path.join(dir, 'harbor-take.wav')
  tone(stereo, 3, { rate: 44100, channels: 2, hz: 440 })
  const got = await listenWindow(stereo, 1, 2)
  const { rate, s } = samplesOf(got.data)
  same('a window comes back as 16 kHz mono WAV, exactly that long', [got.mime, rate, s.length, got.from, Math.round(got.to * 1000) / 1000, Math.round((got.duration || 0) * 1000) / 1000], ['audio/wav', 16000, 16000, 1, 2, 3])
  // The mix of the two channels is 0.75 of the left one: the samples are the tone's own, at its own time.
  let err = 0
  for (let i = 0; i < s.length; i += 7) err = Math.max(err, Math.abs(s[i] - 0.375 * Math.sin(2 * Math.PI * 440 * (1 + i / 16000))))
  check('the samples are the file’s own, at their own time (mixed to mono)', err < 0.02, `max error ${err.toFixed(4)}`)
  const float = path.join(dir, 'float-take.wav')
  tone(float, 1, { rate: 16000, channels: 1, hz: 300, float: true })
  const f = samplesOf((await listenWindow(float)).data)
  check('float WAV is read too', f.s.length === 16000 && Math.abs(f.s[100] - 0.5 * Math.sin(2 * Math.PI * 300 * 100 / 16000)) < 0.001)
  const long = path.join(dir, 'long-take.wav')
  tone(long, 75, { rate: 8000, channels: 1, hz: 200 })
  const first = await listenWindow(long)
  same('a long file is heard a window at a time', [first.from, first.to, Math.round(first.duration || 0)], [0, LISTEN.windowSeconds, 75])
  check('wavInfo reads only the headers of a big file', (() => { const fd = fs.openSync(long, 'r'); try { return wavInfo(fd, fs.statSync(long).size)?.rate === 8000 } finally { fs.closeSync(fd) } })())
  // Stop is observed while a long window is read: nothing comes back, and quickly.
  const big = path.join(dir, 'big-take.wav')
  tone(big, 60, { rate: 48000, channels: 2, hz: 330 })
  const stopsNow = new AbortController()
  stopsNow.abort()
  const already = await listenWindow(big, 0, 60, { signal: stopsNow.signal }).then(() => 'heard', (e) => e instanceof ListenStopped ? 'stopped' : 'other')
  const midway = new AbortController()
  const t0 = Date.now()
  const reading = listenWindow(big, 0, 60, { signal: midway.signal }).then(() => 'heard', (e) => e instanceof ListenStopped ? 'stopped' : 'other')
  setImmediate(() => midway.abort())
  const cut = await reading
  same('a stop before or during a long window ends it with nothing heard', [already, cut], ['stopped', 'stopped'])
  check('and it ends within a piece of the file', Date.now() - t0 < 500, `${Date.now() - t0} ms`)
  const m4a = path.join(dir, 'voice.m4a')
  fs.writeFileSync(m4a, 'not really audio')
  let refused = ''
  try { await listenWindow(m4a, 0, undefined, { ffmpeg: null }) } catch (e) { refused = e instanceof ListenError ? e.message : 'other' }
  check('without ffmpeg an M4A is refused with what to do, nothing made up', /needs ffmpeg/.test(refused) && /attach the sound as WAV/.test(refused))
  const mp3 = path.join(dir, 'small.mp3')
  // MPEG-1 Layer III, 128 kb/s at 44.1 kHz. Pad the payload with zeroes.
  const frame = Buffer.alloc(417)
  frame.set([0xff, 0xfb, 0x90, 0])
  const shortMp3 = Buffer.concat([frame, frame, frame])
  fs.writeFileSync(mp3, shortMp3)
  const passed = await listenWindow(mp3, 0, undefined, { ffmpeg: null })
  check('a short MP3 keeps its audio bytes without ffmpeg', passed.mime === 'audio/mpeg' && Buffer.from(passed.data, 'base64').equals(shortMp3))
  const refusedAudio = (file: string, from = 0, to?: number) => listenWindow(file, from, to, { ffmpeg: null }).then(() => false, e => e instanceof ListenError)
  fs.writeFileSync(mp3, Buffer.concat(Array(2400).fill(frame)))
  check('an MP3 under 1 MB that runs over a minute cannot go whole', await refusedAudio(mp3))
  fs.writeFileSync(mp3, Buffer.from('ID3fake-mp3-bytes'))
  check('unknown MP3 data cannot pass through', await refusedAudio(mp3))
  check('past the end of a WAV never returns a header without samples', await refusedAudio(stereo, 200))
  check('empty or reversed windows do not return audio', await refusedAudio(stereo, 1, 1) && await refusedAudio(stereo, 2, 1))
  const malformed = path.join(dir, 'malformed.wav')
  const damaged = wavBytes(new Float32Array(16000), 16000)
  damaged.writeUInt16LE(65000, 32)
  fs.writeFileSync(malformed, damaged)
  check('a bogus WAV alignment is refused before allocating a window', await refusedAudio(malformed))
  const ffmpeg = findTool('ffmpeg')
  if (ffmpeg) {
    const made = path.join(dir, 'made.mp3')
    const { execFileSync } = await import('node:child_process')
    execFileSync(ffmpeg, ['-v', 'error', '-y', '-i', stereo, made])
    const conv = await listenWindow(made, 0.5, 1.5)
    check('converted sound has exactly its declared WAV length and stays in the window', Buffer.from(conv.data, 'base64').readUInt32LE(4) === Buffer.from(conv.data, 'base64').length - 8 && conv.to <= 1.5)
    check('a real short MP3 is recognised without ffmpeg', (await listenWindow(made, 0, undefined, { ffmpeg: null })).mime === 'audio/mpeg')
    const cs = samplesOf(conv.data)
    check('with ffmpeg other formats become a 16 kHz mono window of the same sound', cs.rate === 16000 && Math.abs(cs.s.length - 16000) < 1200 && cs.s.some((x) => Math.abs(x) > 0.2))
    const halt = new AbortController()
    const converting = listenWindow(made, 0, 3, { signal: halt.signal }).then(() => 'heard', (e) => e instanceof ListenStopped ? 'stopped' : 'other')
    halt.abort()
    same('a stop kills the ffmpeg conversion and returns nothing', await converting, 'stopped')
  } else check('ffmpeg is not installed here: the conversion route is not checked on this computer', true)
  const content = toolContent({ text: 'Sound of a.wav', audio: [{ data: 'QUJD', mime: 'audio/wav' }], images: [{ data: 'SU1H', mime: 'image/png' }] }).content
  same('a tool result carries the sound as an MCP audio block, after text and pictures', content.map((b) => b.type), ['text', 'image', 'audio'])
  same('which MIME each sound format goes as over ACP', ['a.wav', 'b.mp3', 'c.m4a', 'd.flac', 'e.txt'].map(soundMime), ['audio/wav', 'audio/mpeg', 'audio/mp4', 'audio/flac', undefined])

  // ---- Gemini over ACP: audio blocks only when the agent says it takes them ----
  for (const scenario of ['allowed', 'unsupported', 'other account', 'other model', 'unapproved', 'peer', 'offline during setup']) {
    const audio = scenario !== 'unsupported'
    const peer = acpPeer(audio)
    const events: RuntimeEvent[] = []
    const o = { executable: 'fake', account: { ...c.lead, id: 'gemini-test', provider: 'gemini' }, configDir: null, cwd: dir, permission: 'auto', tools: [], host: { emit: (e: RuntimeEvent) => events.push(e), askQuestion: async () => null, askPermission: async () => ({ decision: 'allow' }) } } as unknown as RuntimeOptions
    const rt = new GeminiRuntime(o, peer.connect as never)
    const audioFor = scenario === 'unapproved' ? undefined : {
      accountId: scenario === 'other account' ? 'another-person' : 'gemini-test',
      model: scenario === 'other model' ? 'different' : 'gemini-pro-example',
    }
    rt.send({ text: 'What is in this recording?', origin: scenario === 'peer' ? { kind: 'peer', name: 'Test' } : { kind: 'human' }, audio: [stereo], audioFor })
    if (scenario === 'offline during setup') rt.revokeMedia?.('work offline')
    await c.until('the Gemini reply', () => events.some((e) => e.type === 'turn-end'), 5000)
    const blocks = (peer.prompts[0] || []) as { type: string; mimeType?: string; data?: string; text?: string }[]
    const sent = blocks.find((b) => b.type === 'audio')
    if (scenario === 'allowed') check('Gemini that takes audio gets the file’s own bytes as an ACP audio block', sent?.mimeType === 'audio/wav' && sent.data === fs.readFileSync(stereo).toString('base64') && !JSON.stringify(blocks).includes(dir), JSON.stringify(events.filter((e) => e.type === 'turn-end' || e.type === 'notice')).slice(0, 300))
    else check(`Gemini blocks sound and explains why (${scenario})`, !sent && /not sent with this message/.test(blocks[0]?.text || '') && events.some((e) => e.type === 'notice' && /Sound not sent to Gemini/.test(e.text)))
    check(`the agent’s own word is kept (audio ${audio})`, events.some((e) => e.type === 'capabilities' && e.audio === audio))
    rt.dispose()
  }

  // ---- Gemini: a video and a PDF, as they are, after the same yes (10.0, medium 8) ----
  const clip = path.join(dir, 'Harbor walk.mp4')
  const plan = path.join(dir, 'Plan.pdf')
  const film = path.join(dir, 'Long film.mp4')
  fs.writeFileSync(clip, Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(300, 7)]))
  fs.writeFileSync(plan, '%PDF-1.7\n1 0 obj << >> endobj\n%%EOF')
  fs.writeFileSync(film, '')
  fs.truncateSync(film, 20 * 1024 * 1024 + 1)
  for (const scenario of ['allowed', 'unapproved', 'not taken', 'too big', 'offline during setup'] as const) {
    const peer = acpPeer(true, scenario !== 'not taken')
    const events: RuntimeEvent[] = []
    const o = { executable: 'fake', account: { ...c.lead, id: 'gemini-test', provider: 'gemini' }, configDir: null, cwd: dir, permission: 'auto', tools: [], host: { emit: (e: RuntimeEvent) => events.push(e), askQuestion: async () => null, askPermission: async () => ({ decision: 'allow' }) } } as unknown as RuntimeOptions
    const rt = new GeminiRuntime(o, peer.connect as never)
    rt.send({ text: 'What happens here?', origin: { kind: 'human' }, audio: scenario === 'too big' ? [film, plan] : [clip, plan], audioFor: scenario === 'unapproved' ? undefined : { accountId: 'gemini-test', model: 'gemini-pro-example' } })
    if (scenario === 'offline during setup') rt.revokeMedia?.('work offline')
    await c.until('the Gemini reply', () => events.some((e) => e.type === 'turn-end'), 5000)
    const blocks = (peer.prompts[0] || []) as { type: string; text?: string; resource?: { uri: string; mimeType: string; blob: string } }[]
    const sent = blocks.filter((b) => b.type === 'resource').map((b) => [b.resource!.uri, b.resource!.mimeType, b.resource!.blob.length > 0])
    if (scenario === 'allowed') {
      same('Gemini gets an approved video and PDF as they are', sent, [['file:///Harbor%20walk.mp4', 'video/mp4', true], ['file:///Plan.pdf', 'application/pdf', true]])
      check('byte for byte, and without the folder they lie in', blocks.find((b) => b.resource?.mimeType === 'video/mp4')?.resource?.blob === fs.readFileSync(clip).toString('base64') && !JSON.stringify(blocks.map((b) => b.resource?.uri)).includes(path.basename(dir)))
    } else if (scenario === 'too big') check('one over 20 MB stays here and is named, the other goes', sent.length === 1 && sent[0]![1] === 'application/pdf' && /Long film\.mp4 \(larger than the 20 MB/.test(blocks[0]?.text || ''), JSON.stringify([sent, blocks[0]?.text]))
    else check(`and gets neither, and is told so (${scenario})`, !sent.length && /not sent with this message/.test(blocks[0]?.text || '') && events.some((e) => e.type === 'notice' && /Files not sent to Gemini/.test(e.text)), JSON.stringify([blocks, events.filter((e) => e.type === 'notice')]).slice(0, 400))
    rt.dispose()
  }
  const file = (name: string, to?: string) => ({ kind: 'file' as const, name, path: `C:/x/${name}`, ...(to ? { nativeAudioFor: to } : {}) })
  const gem = (acp?: { audio?: boolean; files?: boolean }) => soundReach('gemini', { value: 'g', label: 'Gemini Pro' }, acp)
  same('which files can be given: what Gemini said it takes, and nobody else gets a video or a PDF this way',
    [gem({ audio: true, files: true }), gem({ audio: false, files: true }), gem({ audio: true, files: false }), gem(), soundReach('chatgpt', astra), soundReach('claude', undefined), soundReach('grok', undefined)].map((r) => ['a.wav', 'b.mp4', 'c.pdf', 'd.docx'].map((n) => shareable(n, r))),
    [[true, true, true, false], [false, true, true, false], [true, false, false, false], [true, true, true, false], [true, false, false, false], [false, false, false, false], [false, false, false, false]])
  const words = soundContext([file('b.mp4', 'one'), file('c.pdf')], 'Look', gem({ audio: true, files: true }), 'one')
  check('Gemini is told which it has; one without a yes is not mentioned as given', words.includes('"b.mp4"') && !words.includes('c.pdf') && !/sound-review/.test(words), words)

  // ---- the hub: approval, the listen tool, and what never leaks ----
  const { hub } = await c.freshHub('sound166')
  const original = hub.buildRuntime
  try {
    hub.buildRuntime = (s: AgentSession, run?: RunSpec) => new Fake(s, run)
    const g = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    const claude = hub.accounts.accounts.find((a) => a.provider === 'claude')!
    const chat = hub.createChat({ cwd: dir })
    await hub.setChatLead(chat.id, g.id)
    const s = hub['session'](chat, g) as AgentSession
    const live = (x = s): Fake => Fake.all.filter((f) => f.s === x && !f.disposed).at(-1)!
    const listen = (x = s) => (hub['toolsFor'](x) as { name: string; run: (a: Record<string, unknown>, sig?: AbortSignal) => Promise<unknown> }[]).find((t) => t.name === 'listen_audio')
    const notices = (x = s): string[] => x.items.filter((i): i is Extract<Item, { kind: 'notice' }> => i.kind === 'notice').map((i) => i.text)
    const settle = async (x = s): Promise<void> => { live(x).finish(); await pause(10) }

    hub.updateAccount(g.id, { model: 'gpt-6.3-astra' })
    same('the window learns the route from the hub', hub.soundReach(g.id).route, 'listen')
    hub.send({ chatId: chat.id, to: g.id, text: 'What happens in this take?', attachments: [wav('harbor-take.wav', g.id)] })
    await c.until('the turn runs', () => s.busy)
    check('the approved sound rides with the human turn, and the agent is told how to hear it', JSON.stringify(live().sent[0]?.audio) === JSON.stringify([stereo]) && live().sent[0].text.includes('listen_audio'))
    const tool = listen()
    same('an ordinary sound approval pins the selected model for the reply', live().run?.model, astra.value)
    check('a model that hears is offered listen_audio', !!tool)
    const heard = (await tool!.run({ file: 'harbor-take.wav', from: 1, to: 2 })) as { text: string; audio?: { data: string; mime: string }[]; isError?: boolean }
    check('listen_audio returns the real window as an audio block', !heard.isError && heard.audio?.[0]?.mime === 'audio/wav' && samplesOf(heard.audio[0].data).s.length === 16000)
    check('its words name the file and window, never the folder', /harbor-take\.wav, 0:01 to 0:02/.test(heard.text) && !heard.text.includes(dir) && heard.text.includes('audio(block)'))
    const other = (await tool!.run({ file: path.join(dir, 'long-take.wav') })) as { isError?: boolean; text: string }
    check('a file not approved with this message is refused', other.isError === true && /not one of the files approved/.test(other.text))
    const wrong = await tool!.run({ file: path.join(dir, 'unrelated', path.basename(stereo)) }) as { isError?: boolean }
    check('a different path with the same name is never substituted', wrong.isError === true)
    s.emit({ type: 'session', sessionId: 'demo', model: sol.value })
    same('a runtime switching to a different model loses its sound grant', s.approvedSound, [])
    await settle()
    const later = (await tool!.run({ file: 'harbor-take.wav' })) as { isError?: boolean; text: string }
    check('the approval ends with the turn: a later call hears nothing', later.isError === true && /No sound file was approved/.test(later.text))

    // A later message without approval: nothing rides with it.
    hub.send({ chatId: chat.id, to: g.id, text: 'And now?' })
    await c.until('the turn runs', () => s.busy)
    check('a later message does not inherit the approval', !live().sent.at(-1)?.audio)
    await settle()

    // Stop while listen_audio is reading a long window: the call answers Stopped, with no sound.
    hub.send({ chatId: chat.id, to: g.id, text: 'Hear the long one', attachments: [wav('big-take.wav', g.id)] })
    await c.until('the turn runs', () => s.busy)
    const longCall = listen()!.run({ file: 'big-take.wav', from: 0, to: 60 }) as Promise<{ text: string; audio?: unknown[]; isError?: boolean }>
    await hub.stop(chat.id, g.id)
    const ended = await Promise.race([longCall, pause(2000).then(() => null)])
    check('Stop during a long listen_audio call answers Stopped, with no sound', !!ended && ended.isError === true && /Stopped/.test(ended.text) && !ended.audio?.length, JSON.stringify(ended)?.slice(0, 160))
    await pause(200)

    // Stop: an approval is gone for a turn being stopped.
    hub.send({ chatId: chat.id, to: g.id, text: 'Listen again', attachments: [wav('harbor-take.wav', g.id)] })
    await c.until('the turn runs', () => s.busy)
    await hub.stop(chat.id, g.id)
    await pause(200)
    same('nothing can be heard after Stop', s.approvedSound, [])

    // Approved on another account, or offline wording: never sent, and said.
    hub.send({ chatId: chat.id, to: g.id, text: 'Listen to this one', attachments: [wav('harbor-take.wav', 'someone-else')] })
    await c.until('the turn runs', () => s.busy)
    check('an approval for another account sends nothing, and the chat says why', !live().sent.at(-1)?.audio && notices().some((n) => /sound was not sent/.test(n) && /another account/.test(n)))
    await settle()
    const soundNotices = (): number => notices().filter((n) => /sound was not sent/.test(n)).length
    const before = soundNotices()
    hub.send({ chatId: chat.id, to: g.id, text: 'Keep this offline and describe the file', attachments: [wav('harbor-take.wav', g.id)] })
    await c.until('the turn runs', () => s.busy)
    check('offline words keep the sound local without a sound warning', !live().sent.at(-1)?.audio && soundNotices() === before)
    await settle()
    // "Keep this offline" is a direction for the chat (offlineDirection): sound stays local until the person allows online work again.
    hub.send({ chatId: chat.id, to: g.id, text: 'Listen to it now', attachments: [wav('harbor-take.wav', g.id)] })
    await c.until('the turn runs', () => s.busy)
    check('while the chat is offline, a newly approved sound is not shared, and the chat says why', !live().sent.at(-1)?.audio && notices().some((n) => /sound was not sent/.test(n) && /offline/.test(n)))
    await settle()
    hub.send({ chatId: chat.id, to: g.id, text: 'You can go online again.' })
    await c.until('the turn runs', () => s.busy)
    await settle()

    // A model that cannot hear: no tool, the agent is told, the person is told; one click hears with a model that can.
    hub.updateAccount(g.id, { model: 'gpt-6.1-sol' })
    same('the window says Sol cannot hear', hub.soundReach(g.id).route, 'local')
    same('and that Astra on the same account can', hub.soundReach(g.id, 'gpt-6.3-astra').route, 'listen')
    hub.send({ chatId: chat.id, to: g.id, text: 'Listen please', attachments: [wav('harbor-take.wav', g.id)] })
    await c.until('the turn runs', () => s.busy)
    check('a model that cannot hear gets no sound and no listen tool, and says it cannot', !live().sent.at(-1)?.audio && !listen() && /cannot hear/.test(live().sent.at(-1)?.text || '') && notices().some((n) => /GPT-6\.1-Sol (takes text and image only|has not said it takes sound)/.test(n)), JSON.stringify([live().sent.at(-1)?.audio, !!listen(), (live().sent.at(-1)?.text || '').slice(0, 200), notices().slice(-2)]))
    await settle()
    hub.send({ chatId: chat.id, to: g.id, text: 'Listen with Astra', attachments: [wav('harbor-take.wav', g.id, 'gpt-6.3-astra')] })
    await c.until('the turn runs', () => s.busy)
    check('choosing a model that hears, for this message, runs it there with the sound', live().run?.model === 'gpt-6.3-astra' && JSON.stringify(live().sent.at(-1)?.audio) === JSON.stringify([stereo]) && !!listen() && hub.accounts.get(g.id)?.model === 'gpt-6.1-sol')
    await settle()

    // Claude: no sound route at all; a tool result with sound is not sent to it.
    const cs = hub['session'](chat, claude) as AgentSession
    hub.send({ chatId: chat.id, to: claude.id, text: 'Listen to this', attachments: [wav('harbor-take.wav', claude.id)] })
    await c.until('the Claude turn runs', () => cs.busy)
    check('Claude gets no sound, and the chat says Claude takes pictures and PDFs, not sound', !live(cs).sent.at(-1)?.audio && notices(cs).some((n) => /Claude takes pictures and PDFs, not sound/.test(n)) && !listen(cs))
    await settle(cs)

    // What is kept and shown of a listen call: the file's name, never a folder.
    hub.send({ chatId: chat.id, to: g.id, text: 'One more' })
    await c.until('the turn runs', () => s.busy)
    s.emit({ type: 'tool-start', id: 'x', name: 'mcp__team__listen_audio', input: { file: stereo, from: 0, to: 5 } })
    const row = s.items.find((i) => i.id === 'x')
    check('activity keeps only the file name of a listen call', !!row && !JSON.stringify(row).includes(dir) && JSON.stringify(row).includes('harbor-take.wav'))
    await settle()

    hub.updateAccount(g.id, { model: astra.value })
    hub.send({ chatId: chat.id, to: g.id, text: 'Review both', attachments: [
      wav('harbor-take.wav', g.id, astra.value), wav('long-take.wav', g.id, 'another-model'),
    ] })
    check('a batch approved for different models cannot share an audio grant', !live().sent.at(-1)?.audio && !s.approvedSound.length)
    await settle()
    hub.send({ chatId: chat.id, to: g.id, text: 'Start working' })
    hub.send({ chatId: chat.id, to: g.id, text: 'Queued sound', attachments: [wav('harbor-take.wav', g.id)] })
    const queued = s.items.find(i => i.kind === 'user' && i.text === 'Queued sound')!
    await hub.stop(chat.id)
    check('stopping a queued audio review requires fresh approval before Send now', await hub.sendNow(chat.id, g.id, queued.id, false) === 'edit')
    if (s.busy) await settle()

    // The lead runs out between turns while the second message is waiting.
    hub.send({ chatId: chat.id, to: g.id, text: 'Use remaining allowance' })
    hub.send({ chatId: chat.id, to: g.id, text: 'Review the take', attachments: [wav('harbor-take.wav', g.id)] })
    const onEnd = hub.onTurnEnd.bind(hub)
    hub.onTurnEnd = (who, p, ev) => {
      hub.onTurnEnd = onEnd
      onEnd(who, p, ev)
      hub['handOverDry'](chat, g, claude, 'out', null)
    }
    await settle()
    const moved = live(cs)?.sent.at(-1)
    check('lead handoff preserves the question, with no sound grant or positive permission note', !!moved?.text.includes('Review the take') && !moved.audio && !cs.approvedSound.length && !moved.text.includes('let you hear'))
    check('the person sees that the sound stayed with the original account', notices(cs).some(n => /approved|approval/i.test(n) && /sound|audio/i.test(n)))
    if (cs.busy) await settle(cs)
  } finally {
    hub.buildRuntime = original
    await hub.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
  void wavBytes
}
