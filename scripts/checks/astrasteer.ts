// A busy Astra that seemed stuck and would not take a message (t164, 2026-12-20). What was found:
// - Approved clips were never steered: the message box dropped "steer" for them while still saying
//   "Steer", and the hub refused any native attachment mid-turn, so a 10-clip follow-up queued behind
//   a 26-minute run with no way to send it now.
// - Stop marked messages still waiting as if they had been sent (queued: false, nothing else).
// - A program that exited mid-turn, or ignored its stop, left the agent "working" for good.
// - A ChatGPT run whose SDK ignored the abort could never take steered words (for await on a hung stream).
// - A plain text steer during an approved review switched the video connector off for the rest of it.
// - Codex names the tools "video_understanding.video_view" (a dot): missed, so cursors and source refs were
//   stored and no receipts made; 850 view calls (753 paging a cursor) and 32 rate limits went unbounded.
// Scripted runtimes and local marker files only. No account, provider, model or user file.
import fs from 'node:fs'
import path from 'node:path'
import { asksNativeReview, videoBudget, videoToolInput, videoToolKind, videoToolOutput } from '../../src/shared/astra'
import { describeTool } from '../../src/shared/tools'
import { CodexRuntime } from '../../src/main/providers/codex'
import { clipIdentity } from '../../src/main/providers/video-timeline'
import { AgentSession, STOP_GRACE_MS, type RunSpec } from '../../src/main/session'
import type { AgentRuntime, RuntimeEvent, TurnInput } from '../../src/main/providers/types'
import type { Attachment, Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Ev = { type: string; [k: string]: unknown }
type Script = (payload: unknown, signal: AbortSignal) => Iterable<Ev> | AsyncIterable<Ev>

function sources(files: string[]) {
  return files.map(file => {
    const id = clipIdentity(file)
    if (!id) throw new Error('Missing test clip identity for ' + path.basename(file))
    return { path: file, id }
  })
}

/** A ChatGPT runtime on a scripted SDK: each run takes the next script; which policy each client was made with is kept. */
function scripted(scripts: Script[], o: { native?: string; checkpoints?: boolean } = {}) {
  const events: RuntimeEvent[] = []
  const threads: boolean[] = []
  const payloads: string[] = []
  const Base = CodexRuntime as unknown as new (o: unknown) => Pick<CodexRuntime, 'steer' | 'interrupt' | 'revokeMedia'>
  class Fixture extends Base {
    makeThread(on = false) {
      threads.push(on)
      return { runStreamed: async (payload: unknown, opts: { signal: AbortSignal }) => {
        payloads.push(typeof payload === 'string' ? payload : JSON.stringify(payload))
        const next = scripts.shift()
        if (!next) throw new Error('no script left')
        return { events: next(payload, opts.signal) }
      } }
    }
  }
  const rt = new Fixture({ account: { id: 'acct-harbor', name: 'Harbor', provider: 'chatgpt', model: 'gpt-6.3-astra' }, model: 'gpt-6.3-astra', permission: 'ask',
    host: { emit: (e: RuntimeEvent) => events.push(e), reviewCheckpoints: () => o.checkpoints === true }, configDir: null, cwd: '.', executable: 'nonexistent-demo-only' })
  const run = (input: Partial<TurnInput>): Promise<void> => (rt as unknown as { run(i: TurnInput): Promise<void> }).run({
    text: 'go', origin: { kind: 'human' },
    ...(o.native ? { nativeVideoFor: 'acct-harbor', nativeSources: sources(input.nativeTimeline ?? [o.native]) } : {}),
    ...input,
  })
  return { rt, run, events, threads, payloads }
}

const done = { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1, cached_input_tokens: 0 } }
const item = (id: string, tool: string, args: Record<string, unknown>, extra: Record<string, unknown> = {}): Ev =>
  ({ type: 'item.completed', item: { id, type: 'mcp_tool_call', server: 'codex_apps', tool, status: 'completed', arguments: args, result: { content: [{ type: 'image', data: 'dummy-frame' }] }, ...extra } })
const limited = (id: string): Ev => item(id, 'video_understanding.video_view', { source_ref: 'ref-northwind', start: 0, end: 2 }, { status: 'failed', result: undefined, error: { message: 'Rate limit reached for ref-northwind' } })
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** A stream that honours the abort: ends at the next step once it is asked to stop. */
function polite(list: Ev[], gap = 2): Script {
  return async function* (_p, signal) {
    for (const ev of list) {
      if (signal.aborted) return
      yield ev
      await pause(gap)
    }
  }
}

/** A stream that ignores its abort and never ends by itself; `late` lets it speak after it was given up. */
function wedged(first: Ev[], late: { fire?: () => void }): Script {
  return async function* () {
    for (const ev of first) yield ev
    await new Promise<void>((r) => { late.fire = r })
    yield { type: 'item.completed', item: { id: 'late', type: 'agent_message', text: 'LATE WORDS' } }
    yield done
  }
}

/** A runtime the hub builds for its sessions in these checks: it reports its model, takes or refuses steered words, and stops when told (or not). */
class Fake implements AgentRuntime {
  static all: Fake[] = []
  sent: TurnInput[] = []
  steered: TurnInput[] = []
  disposed = false
  acceptSteer = true
  silentStop = false
  hangInterrupt = false
  constructor(public s: AgentSession, public run?: RunSpec) { Fake.all.push(this) }
  private say(ev: RuntimeEvent): void { if (!this.disposed) this.s.emit(ev) }
  send(input: TurnInput): void {
    this.sent.push(input)
    this.say({ type: 'session', sessionId: 'demo-thread', model: this.run?.model || this.s.account.model || undefined })
    this.say({ type: 'progress', kind: 'thinking' })
  }
  steer(input: TurnInput): boolean {
    if (!this.acceptSteer) return false
    this.steered.push(input)
    return true
  }
  async interrupt(): Promise<void> {
    if (this.hangInterrupt) return new Promise<void>(() => {})
    if (!this.silentStop) this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 })
  }
  async setPermission(): Promise<void> {}
  finish(): void { this.say({ type: 'turn-end', status: 'done', resultText: 'ok', durationMs: 1 }) }
  dispose(): void { this.disposed = true }
}

export default async function astrasteer(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(c.dataDir, 'astrasteer-'))
  const marker = (name: string) => {
    const file = path.join(dir, name)
    fs.writeFileSync(file, 'Original ' + name, { flag: 'wx' })
    return file
  }
  const harbor = marker('harbor.mp4')
  const clip = (name: string, approvedFor?: string, model?: string): Attachment =>
    ({ kind: 'file', name, path: marker(name), ...(approvedFor ? { nativeVideoFor: approvedFor } : {}), ...(model ? { nativeVideoModel: model } : {}) })

  // ---- what the words and names mean ----
  check('a request for native review is read as one', ['Review these 10 clips natively', 'use native video review on all of them', 'watch them natively please', 'Use Video Understanding'].every(asksNativeReview))
  check('ordinary words about clips are not', !['review the clips', 'a native speaker narrates', 'check the cuts locally'].some(asksNativeReview))
  same('the dotted, underscored and bare forms are one tool', ['mcp__codex_apps__video_understanding.video_view', 'mcp__codex_apps__video_understanding_get_metadata', 'video_understanding.video_view'].map((n) => videoToolKind(n)), ['view', 'metadata', 'view'])
  same('names that merely look alike are not', ['mcp__x__video_understanding.video_viewer', 'mcp__x__other.video_view', 'video_view'].map((n) => videoToolKind(n)), [null, null, null])
  same('a stored call keeps the window and streams, never the ref or cursor', videoToolInput('view', { source_ref: 'ref-northwind', cursor: 'cur-1', start: 2, end: 4, fps: 1, modalities: ['frames', 'audio', 'x'] }), { start: 2, end: 4, fps: 1, modalities: ['frames', 'audio'], page: true })
  same('a clip is named by its file only', videoToolInput('metadata', { path: 'C:\\Users\\ada\\private\\harbor.mp4' }), { path: 'harbor.mp4' })
  same('the dotted name reads as a request, not as raw arguments', describeTool('mcp__codex_apps__video_understanding.video_view', { start: 0, end: 5, modalities: ['frames'], source_ref: 'ref-northwind' }).target, '0s–5s · frames')
  check('what came back from an old call is not shown', !/ref-northwind|cursor/.test(videoToolOutput('view', '{"source_ref":"ref-northwind","next_cursor":"c"}', false)) && !/ref-northwind/.test(videoToolOutput('view', 'Rate limit for ref-northwind', true)))
  check('a rate limit is told apart from a failure, without echoing', /rate-limited/.test(videoToolOutput('view', 'Rate limit for ref-northwind', true)) && /^Video review failed/.test(videoToolOutput('view', 'boom', true)))
  same('the per-turn budget grows with the clips and is capped', [videoBudget(0), videoBudget(1), videoBudget(6), videoBudget(10), videoBudget(40)], [24, 24, 96, 160, 160])

  // ---- the ChatGPT runtime ----
  const grace = CodexRuntime.abortGraceMs
  const timing = CodexRuntime.clipTiming
  CodexRuntime.clipTiming = async () => undefined // Only the identity is real. SDK events below supply all media.
  CodexRuntime.abortGraceMs = 80
  try {
    {
      const f = scripted([polite([
        item('m', 'video_understanding.get_metadata', { path: harbor }, { result: { content: [{ type: 'text', text: 'source_ref ref-northwind' }] } }),
        item('v', 'video_understanding.video_view', { source_ref: 'ref-northwind', cursor: 'cur-1', start: 0, end: 5, modalities: ['frames', 'audio'] }, { result: { content: [{ type: 'image', data: 'dummy-frame' }, { type: 'audio', data: 'dummy-wave' }] } }),
        limited('r'), done])], { native: harbor })
      await f.run({})
      const ends = f.events.filter((e) => e.type === 'tool-end') as Extract<RuntimeEvent, { type: 'tool-end' }>[]
      const starts = f.events.filter((e) => e.type === 'tool-start') as Extract<RuntimeEvent, { type: 'tool-start' }>[]
      same('dotted tool names arrive under one name', starts.map((e) => e.name), ['mcp__codex_apps__video_understanding_get_metadata', 'mcp__codex_apps__video_understanding_video_view', 'mcp__codex_apps__video_understanding_video_view'])
      same('receipts count what came back; a rate limit says so', ends.map((e) => e.output), ['Requested video details.', 'Received 1 frame and 1 audio clip', 'Video review was rate-limited by OpenAI. Nothing was received for this window.'])
      check('no ref, cursor, folder or bytes leave the runtime', !/ref-northwind|cur-1|private|dummy-frame|dummy-wave/.test(JSON.stringify(f.events)))
    }
    {
      // Kerim's case: a run that ignores its stop. Steered words must still arrive, once, and nothing it says later is heard.
      const late: { fire?: () => void } = {}
      const f = scripted([wedged([{ type: 'turn.started' }, item('v1', 'video_understanding.video_view', { source_ref: 'ref-northwind', start: 0, end: 2 })], late),
        polite([{ type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'Taking your note into account.' } }, done])], { native: harbor })
      const running = f.run({})
      await pause(30)
      const t0 = Date.now()
      check('a busy run takes steered words', f.rt.steer({ text: 'Also compare the intro cut', origin: { kind: 'human' } }))
      await running
      const waited = Date.now() - t0
      late.fire?.()
      await pause(20)
      const end = f.events.find((e) => e.type === 'turn-end') as Extract<RuntimeEvent, { type: 'turn-end' }> | undefined
      check('a run that ignores its stop is given up after the grace, not before', waited >= 70 && waited < 1500, `${waited} ms`)
      check('the steered words reach a fresh client on the same conversation', f.payloads.length === 2 && f.payloads[1].includes('Also compare the intro cut') && f.threads.length === 3)
      check('the person is told the run did not stop when asked', f.events.some((e) => e.type === 'notice' && /did not stop within/.test(e.text)))
      check('the turn ends once, done', end?.status === 'done' && f.events.filter((e) => e.type === 'turn-end').length === 1)
      check('nothing the abandoned run says later is heard', !JSON.stringify(f.events).includes('LATE WORDS'))
      check('a text steer during an approved review keeps native video for it', f.threads.at(-1) === true)
    }
    {
      // The turn's end is the signal: the stream is let go then, so the SDK cleans up its process as before.
      let cleaned = false
      const f = scripted([async function* () { try { yield { type: 'turn.started' }; yield done; await pause(5000); yield done } finally { cleaned = true } }])
      await f.run({})
      await pause(20)
      check('a finished turn lets the SDK clean up its stream', cleaned)
    }
    {
      const late: { fire?: () => void } = {}
      const f = scripted([wedged([{ type: 'turn.started' }], late)])
      const running = f.run({})
      await pause(20)
      await f.rt.interrupt()
      await running
      late.fire?.()
      const ends = f.events.filter((e) => e.type === 'turn-end') as Extract<RuntimeEvent, { type: 'turn-end' }>[]
      check('Stop on a run that ignores it still ends the turn, as stopped', ends.length === 1 && ends[0].status === 'interrupted' && !ends[0].error)
    }
    {
      // Slow but valid: a long silence with nobody asking it to stop is left alone.
      const f = scripted([async function* () { yield { type: 'turn.started' }; await pause(300); yield { type: 'item.completed', item: { id: 'a', type: 'agent_message', text: 'Thought it through.' } }; yield done }])
      await f.run({})
      const end = f.events.find((e) => e.type === 'turn-end') as Extract<RuntimeEvent, { type: 'turn-end' }>
      check('silence alone never cuts a run short', end.status === 'done' && end.resultText === 'Thought it through.' && !f.events.some((e) => e.type === 'notice') && f.threads.length === 1)
    }
    {
      const f = scripted([polite([{ type: 'turn.started' }, limited('a'), limited('b'), item('c', 'video_understanding.video_view', { source_ref: 'ref-northwind', start: 9, end: 10 }), done], 5),
        polite([{ type: 'item.completed', item: { id: 'w', type: 'agent_message', text: 'Here is what I saw; 0:09 on was not inspected.' } }, done])], { native: harbor })
      await f.run({})
      const views = f.events.filter((e) => e.type === 'tool-start').length
      check('two rate limits in a row stop the video calls', views === 2, `${views} calls`)
      check('the rest of the reply runs with the connector off', f.threads.join(',') === 'false,true,false')
      check('the agent is told why and to answer from what it has', /native video review is off for the rest of this reply because OpenAI rate-limited 2 video calls in a row/.test(f.payloads[1] || ''))
      check('the person is told the review paused, and why', f.events.some((e) => e.type === 'notice' && /Native video review paused/.test(e.text) && /rate-limited/.test(e.text)))
      check('the reply still ends done, with the answer', (f.events.find((e) => e.type === 'turn-end') as { status?: string })?.status === 'done')
    }
    {
      const views = Array.from({ length: 40 }, (_, i) => item(`v${i}`, 'video_understanding.video_view', { source_ref: 'ref-northwind', cursor: `cur-${i}`, start: 0, end: 30 }))
      const f = scripted([polite([item('m', 'video_understanding.get_metadata', { path: harbor }), ...views, done], 1), polite([done])], { native: harbor })
      await f.run({})
      same('paging a cursor through a clip stops at the budget for one clip', f.events.filter((e) => e.type === 'tool-start').length - 1, 24)
      check('the budget is named in what the agent is told', /reached its limit of 24 video calls/.test(f.payloads[1] || ''))
    }
    {
      // The client sends media to the model but folds an oversized progress event into ONE
      // shortened text block. Reproduce the first seven picture calls and separate audio call.
      const files = Array.from({ length: 16 }, (_, i) => marker('reference-' + i + '.mp4'))
      const ref = 'secret-ref'
      const meta = item('m', 'video_understanding.get_metadata', { path: files[0] },
        { result: { content: [{ type: 'text', text: JSON.stringify({ source_ref: ref }) }] } })
      const args = { source_ref: ref, start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }
      const header = (frames: number, next: string | null) => ({
        type: 'text', text: JSON.stringify({ window_seconds: [0, 30], frame_count: frames, audio_status: frames ? 'pending' : 'present', next_cursor: next })
      })
      const shortened = (content: unknown[]) => ({ result: { content: [{ type: 'text', text: JSON.stringify({ content, isError: false }) }] } })
      const trim = 'secret-bytes…2097152 chars truncated…secret-bytes'
      const sound = item('a', 'video_understanding.video_view', { ...args, modalities: ['audio'] },
        shortened([header(0, null), ...['first', trim, 'last'].map(data => ({ type: 'audio', data, mimeType: 'audio/wav' }))]))
      const views = Array.from({ length: 8 }, (_, i) => {
        const h = header(12, 'secret-page-' + (i + 1))
        const blocks = [h, ...Array.from({ length: 12 }, () => ({ type: 'image', data: 'secret-bytes' }))]
        return item('frame' + i, 'video_understanding.video_view', { ...args, cursor: i ? 'secret-page-' + i : undefined },
          i < 4 ? { result: { content: blocks } } : shortened([h, { type: 'image', data: trim, mimeType: 'image/jpeg' }]))
      })
      const f = scripted([polite([meta, views[0], sound, ...views.slice(1), done], 0), polite([done])], { native: harbor })
      await f.run({ nativeTimeline: files })
      same('three shortened picture records do not switch the connector off', f.threads, [false, true])
      const report = f.events.find(e => e.type === 'notice' && /Clip 1 ·/.test(e.text))
      check('native pages pass the 2.4s failure and retain audio, the pending range and all 16 sources',
        report?.type === 'notice' && /Clip 1 · 96 frames · at least 3 audio blocks.*more pages pending for 0–30s/.test(report.text)
        && report.text.includes('Clip 16 · 0 frames') && report.level === 'warn')
      check('shortened tool records have safe summaries for both streams', f.events.some(e => e.type === 'tool-end' && /12 frames.*shortened/.test(e.output))
        && f.events.some(e => e.type === 'tool-end' && /3 audio.*shortened/.test(e.output)))
      const listen = scripted([polite([item('audio', 'listen_audio', {}, { server: 'team', ...shortened([{ type: 'audio', data: trim }]) }), done])])
      await listen.run({})
      check('native and team audio receipts cannot expose shortened media, cursors or source references',
        !/secret-|chars truncated/.test(JSON.stringify([f.events, listen.events])))
      // Missing input cursor on the SDK record. Only prove advancement with
      // a new, intact label paired to an actual block on this tool's output.
      for (const checkpoints of [false,true]) {
        const shortViews=Array.from({length:7},(_,p) => item('a'+p,'video_understanding.video_view',args,
          shortened([header(12,'secret-'+p),...Array.from({length:12},(_,j)=>[
            {type:'text',text:'Frame at '+((p*12+j)/30).toFixed(6)+' seconds.'},
            {type:'image',data:j===5?trim:'secret-test-block'}]).flat()])))
        const sample=scripted([polite([meta,...shortViews,done],0),polite([done])],{native: harbor,checkpoints})
        await sample.run({nativeTimeline:files})
        const cut=sample.events.some(e=>e.type==='notice'&&/paused for the rest/.test(e.text))
        const summary=sample.events.find(e=>e.type==='notice'&&e.review)
        same('truncated pages at runtime follow the chosen restart option '+checkpoints,cut,!checkpoints)
        if(checkpoints)check('seven distinct shortened calls keep their separate labels and uncertainty',
          summary?.type==='notice' && summary.review?.clips[0].picture.count===84 &&
          summary.review?.clips[0].shortened && summary.review?.clips[0].state!=='clear' &&
          !/secret-|chars truncated/.test(JSON.stringify(sample.events)))
      }
    }
    {
      // The reported clip has 2,798 pictures, with audio extending beyond the last picture.
      // Recreate the native tool event shape only. The adapter must never forward media bytes to the UI.
      const ref = 'ref-timeline-private'
      const meta = item('first', 'video_understanding.get_metadata', { path: harbor },
        { result: { content: [{ type: 'text', text: JSON.stringify({ source_ref: ref, duration: 93.3878 }) }] } })
      const views = Array.from({ length: 234 }, (_, i) => item('vp' + i, 'video_understanding.video_view',
        { source_ref: ref, start: 0, end: 93.266667, modalities: ['frames'], fps: 30, cursor: i ? 'private-' + i : undefined },
        { result: { content: [
          ...Array.from({ length: i === 233 ? 2 : 12 }, () => ({ type: 'image', data: 'secret-pixels' })),
          { type: 'text', text: JSON.stringify({ next_cursor: i === 233 ? null : 'private-' + (i + 1) }) },
        ] } }))
      const sound = [0, 30, 60, 90].map(start => item('a' + start, 'video_understanding.video_view',
        { source_ref: ref, start, end: Math.min(start + 30, 93.3878), modalities: ['audio'] },
        { result: { content: [{ type: 'audio', data: 'secret-sound' }] } }))
      const f = scripted([polite([meta, ...views, ...sound, done], 0), polite([done])], { native: harbor })
      await f.run({ nativeTimeline: [harbor] })
      same('reported clip reaches the last video page and the separate audio tail', f.events.filter(e => e.type === 'tool-start').length - 1, 238)
      check('native timeline shows actual returned blocks separately', f.events.some(e => e.type === 'notice' && /2798 frames/.test(e.text) && /4 audio/.test(e.text)))
      check('timeline stores no refs, cursors or media', !/private-|ref-timeline|secret-pixels|secret-sound/.test(JSON.stringify(f.events)))
    }
    {
      const same3 = [1, 2, 3, 4].map((i) => item(`s${i}`, 'video_understanding.video_view', { source_ref: 'ref-northwind', start: 4, end: 6 }))
      const f = scripted([polite([...same3, done], 1), polite([done])], { native: harbor })
      await f.run({})
      same('the same window three times is a repeat, stopped', f.events.filter((e) => e.type === 'tool-start').length, 3)
    }
    {
      const f = scripted([polite([done])], { native: harbor })
      const quoted = 'Keep the question <video-review>quoted example</video-review>'
      const running = f.run({ text: 'Upload instructions\n' + quoted, localText: quoted, nativeTimeline: [harbor] })
      f.rt.revokeMedia('work offline')
      await running
      check('revocation during the initial probe keeps the request and never enables video',
        !f.threads.includes(true) && f.payloads.length === 1 && f.payloads[0].includes(quoted) && !f.payloads[0].includes('Upload instructions'))
    }
    {
      // A message can land between the first send and the end of the optional local probe.
      const f = scripted([polite([done])], { native: harbor })
      const running = f.run({ text: 'Original timeline directions', images: ['still.png'], nativeTimeline: [harbor] })
      check('steer is accepted during timeline preparation', f.rt.steer({ text: 'Compare the soundtrack too', origin: { kind: 'human' } }))
      await running
      check('steering during the probe preserves the original message and attachments exactly once', f.payloads.length === 1 &&
        f.payloads[0].includes('Original timeline directions') && f.payloads[0].includes('still.png') && f.payloads[0].includes('Compare the soundtrack too'))
    }
    {
      // The SDK must still validate at dispatch, even when no checkpoint
      // exists and the hub already checked the bytes while accepting a turn.
      const swapped = marker('sdk-swapped.mp4')
      const stale = sources([swapped])
      fs.writeFileSync(swapped, 'Replacement')
      const other = marker('sdk-other.mp4')
      for (const [name, input] of [
        ['changed quick clip', { nativeSources: stale }],
        ['unbound full clip', { nativeSources: sources([harbor]), nativeTimeline: [other] }],
        ['missing approval identities', { nativeSources: undefined }],
      ] satisfies [string, Partial<TurnInput>][]) {
        const f = scripted([polite([done])], { native: harbor })
        await f.run({ text: 'Upload instructions', localText: 'Check the cuts', ...input })
        check('runtime keeps the connector closed for ' + name, !f.threads.includes(true) &&
          f.payloads.length === 1 && f.payloads[0].includes('Check the cuts') && !f.payloads[0].includes('Upload instructions'))
      }
      const during = marker('during-probe.mp4')
      const f = scripted([polite([done])], { native: during })
      const running = f.run({ text: 'Upload instructions', localText: 'Read the notes', nativeTimeline: [during] })
      fs.writeFileSync(during, 'Replaced during preparation')
      await running
      check('a source changed during the probe never opens the connector', !f.threads.includes(true) &&
        f.payloads[0]?.includes('Read the notes') && !f.payloads[0].includes('Upload instructions'))
    }
    {
      const last = marker('after-last-page.mp4')
      const late = scripted([async function* () {
        yield { type: 'turn.started' }
        yield item('m', 'video_understanding.get_metadata', { path: last }, { result: { content: [{ type: 'text', text: JSON.stringify({ source_ref: 'ref-final' }) }] } })
        yield item('page', 'video_understanding.video_view', { source_ref: 'ref-final', start: 0, end: 2 })
        fs.writeFileSync(last, 'Changed after the final tool')
        yield done
      }, polite([done])], { native: last, checkpoints: true })
      await late.run({ nativeTimeline: [last] })
      check('a replacement after the last page leaves no usable receipt', !late.events.some(e => e.type === 'notice' && e.review) &&
        late.events.some(e => e.type === 'notice' && /No coverage was retained/.test(e.text)))
      for (const full of [true, false]) {
        const switched = marker('during-' + (full ? 'full' : 'quick') + '.mp4')
        const f = scripted([async function* () {
          yield { type: 'turn.started' }
          fs.writeFileSync(switched, 'Replacement after startup')
          yield item('m', 'video_understanding.get_metadata', { path: switched })
          yield done
        }, polite([done])], { native: switched, checkpoints: true })
        await f.run({ nativeTimeline: full ? [switched] : undefined })
        check('a file replaced during ' + (full ? 'full' : 'quick') + ' review stops the connector and invalidates evidence',
          f.events.some(e => e.type === 'notice' && /file changed/i.test(e.text)) &&
          !f.events.some(e => e.type === 'notice' && e.review) && f.threads.at(-1) === false)
      }
    }
    {
      // A follow-up with newly approved clips steered into a run without them: the continuation may use them.
      const late: { fire?: () => void } = {}
      const f = scripted([wedged([{ type: 'turn.started' }], late), polite([done])])
      const running = f.run({})
      await pause(20)
      f.rt.steer({ text: 'Review these clips natively', origin: { kind: 'human' }, nativeVideoFor: 'acct-harbor', nativeSources: sources([harbor]) })
      await running
      check('approved clips steered in open native review for the continuation', f.threads.at(-1) === true)
      const g = scripted([wedged([{ type: 'turn.started' }], {}), polite([done])])
      const r2 = g.run({})
      await pause(20)
      g.rt.steer({ text: 'Review these', origin: { kind: 'human' }, nativeVideoFor: 'someone-else', nativeSources: sources([harbor]) })
      await r2
      check('an approval for another account opens nothing', !g.threads.includes(true))
    }
    {
      // A newly approved clip cannot hide a replacement of the original one
      // when the SDK restarts to accept a steer.
      const first = marker('opening.mp4')
      const late: { fire?: () => void } = {}
      const f = scripted([wedged([{ type: 'turn.started' }], late), polite([done])], { native: first })
      const running = f.run({})
      await c.until('quick review reached the scripted SDK', () => !!late.fire)
      fs.writeFileSync(first, 'A different opening')
      f.rt.steer({ text: 'Upload second clip', localText: 'Compare both openings', origin: { kind: 'human' },
        nativeVideoFor: 'acct-harbor', nativeSources: sources([harbor]), nativeTimeline: [harbor] })
      await running
      late.fire?.()
      check('a steer rechecks earlier approvals before continuing with a newly approved full clip',
        f.threads.includes(true) && f.threads.at(-1) === false && f.payloads[1]?.includes('Compare both openings') &&
        !f.payloads[1].includes('Upload second clip'))
    }
    {
      // t170: the person steers into offline work during an approved review. Before the fix the continuation kept
      // native video ([false, true, true]); now it is put away at once and stays away for the rest of the run.
      const f = scripted([wedged([{ type: 'turn.started' }, item('v1', 'video_understanding.video_view', { source_ref: 'ref-northwind', start: 0, end: 2 })], {}), polite([done])], { native: harbor })
      const running = f.run({})
      await pause(20)
      f.rt.revokeMedia('the person asked to work offline')
      check('an offline steer is still taken in', f.rt.steer({ text: 'Please work offline from now on. Do not upload or share any more sound.', origin: { kind: 'human' } }))
      f.rt.steer({ text: 'Review these clips natively after all', origin: { kind: 'human' }, nativeVideoFor: 'acct-harbor', nativeSources: sources([harbor]) })
      await running
      same('going offline puts native video away for the continuation, and a later approval in the same run cannot reopen it', f.threads, [false, true, false])
      check('the offline words reach the agent, with the reason native review stopped', f.payloads.length === 2 && f.payloads[1].includes('Please work offline from now on') && /native video review is off for the rest of this reply because the person asked to work offline/.test(f.payloads[1]))
      check('the person is told native review was paused', f.events.some((e) => e.type === 'notice' && /Native video review paused/.test(e.text) && /offline/.test(e.text)))
      const g = scripted([polite([done]), polite([done])], { native: harbor })
      await g.run({})
      g.rt.revokeMedia('the person asked to work offline')
      await g.run({})
      same('revoking with no run under way changes nothing, and the next approved turn is decided afresh by the hub', g.threads, [false, true])
    }
  } finally {
    CodexRuntime.abortGraceMs = grace
    CodexRuntime.clipTiming = timing
  }

  // ---- the hub and the session, on runtimes that do as they are told ----
  const { hub, dataDir } = await c.freshHub('astrasteer')
  const original = hub.buildRuntime
  try {
    hub.buildRuntime = (s: AgentSession, run?: RunSpec) => new Fake(s, run)
    const a = hub.accounts.accounts.find((row) => row.provider === 'chatgpt')!
    const astra = 'gpt-6.3-astra'
    const account = hub.updateAccount(a.id, { model: astra })
    const chat = hub.createChat({ cwd: c.work })
    await hub.setChatLead(chat.id, a.id)
    const s = hub['session'](chat, account) as AgentSession
    const rows = (): Extract<Item, { kind: 'user' }>[] => s.items.filter((i): i is Extract<Item, { kind: 'user' }> => i.kind === 'user')
    const row = (text: string) => rows().find((r) => r.text === text)!
    const live = (): Fake => Fake.all.filter((f) => f.s === s && !f.disposed).at(-1)!
    const settle = async (): Promise<void> => { live()?.finish(); await pause(5) }

    hub.send({ chatId: chat.id, to: a.id, text: 'Go through the launch cut' })
    await c.until('the first reply runs', () => s.busy && !!live())
    same('the reply under way runs on Astra', s.runningModel, astra)

    // Approved clips join a reply that already runs on their review model.
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...clip(`harbor-${i + 1}.mp4`, a.id, astra), nativeTimeline: true }))
    const how = hub.steer({ chatId: chat.id, to: a.id, text: 'Review these 10 clips natively', attachments: ten })
    const took = live().steered.at(-1)
    same('steering keeps the approved timeline choices', took?.nativeTimeline, ten.map(f => f.path))
    same('steering includes every approved source', took?.nativeSources, sources(ten.map(f => f.path)))
    same('approved clips steer into the same-model review under way', how, 'steered')
    check('with their approval, on this account only', took?.nativeVideoFor === a.id && (took?.text || '').includes('get_metadata') && ten.every((f) => took!.text.includes(f.path)))
    check('the row shows it was steered, and keeps no approval', row('Review these 10 clips natively')?.steered === true && !row('Review these 10 clips natively').attachments?.some((f) => f.nativeVideoFor))

    // A message that waits (After the reply), then Send now: it joins the reply under way, and only once.
    hub.send({ chatId: chat.id, to: a.id, text: 'Then check the captions' })
    check('After the reply means it waits', row('Then check the captions').queued === true)
    const [one, two] = await Promise.all([hub.sendNow(chat.id, a.id, row('Then check the captions').id), hub.sendNow(chat.id, a.id, row('Then check the captions').id)])
    same('two quick Send nows deliver it once', [one, two].sort(), ['gone', 'steered'])
    check('its queued copy is gone and the row reads as steered', !row('Then check the captions').queued && row('Then check the captions').steered === true && live().steered.filter((t) => t.text.includes('Then check the captions')).length === 1)
    await settle()
    check('nothing is sent again when the reply ends', !Fake.all.some((f) => f.sent.some((t) => t.text.includes('Then check the captions'))))

    // This is the real send -> queue -> session boundary. The fake runtime
    // records what actually reached it, without rechecking the file itself.
    const quick = clip('quick.mp4', a.id, astra)
    const local = clip('local.mp4')
    hub.send({ chatId: chat.id, to: a.id, text: 'Check a quick cut', attachments: [quick, local] })
    await c.until('unchanged quick review starts', () => !!live()?.sent.at(-1)?.text.includes('Check a quick cut'))
    const approved = live().sent.at(-1)!
    same('quick approval binds only the selected clip and needs no checkpoint',
      [approved.nativeVideoFor, approved.nativeSources, approved.nativeTimeline, approved.nativeClips],
      [a.id, sources([quick.path]), undefined, undefined])
    await settle()
    for (const test of [
      { name: 'immediate quick replacement' },
      { name: 'missing at send', missing: true },
      { name: 'queued quick replacement', queued: true },
      { name: 'queued quick replacement beside an unchanged full clip', queued: true, mixed: true },
      { name: 'queued full replacement without checkpoint', queued: true, full: true, dropRecord: true },
      { name: 'queued full replacement with source record', queued: true, full: true },
    ]) {
      const name = test.name + '.mp4'
      const source: Attachment = test.missing
        ? { kind: 'file', name, path: path.join(dir, name), nativeVideoFor: a.id, nativeVideoModel: astra }
        : { ...clip(name, a.id, astra), nativeTimeline: test.full }
      const attachments = test.mixed ? [{ ...quick, nativeTimeline: true }, source] : [source]
      const expected = test.missing ? undefined : sources(attachments.map(f => f.path))
      const words = 'Inspect ' + test.name
      if (test.queued) {
        hub.send({ chatId: chat.id, to: a.id, text: 'Finish the preceding task' })
        await c.until('preceding turn running', () => s.busy && !!live())
      }
      const enqueue = s.enqueue
      const replace = () => fs.writeFileSync(source.path, 'Replaced ' + name)
      try {
        s.enqueue = p => {
          same(test.name + ' is bound at Send', p.nativeSources, expected)
          if (test.dropRecord) p.nativeClips = undefined
          // For the direct case swap the bytes between Send and dispatch.
          // A missing source appearing at this point has no earlier approval.
          if (!test.queued) replace()
          enqueue.call(s, p)
        }
        hub.send({ chatId: chat.id, to: a.id, text: words, attachments })
      } finally { s.enqueue = enqueue }
      if (test.queued) {
        check(test.name + ' waits behind the existing turn', row(words)?.queued === true)
        replace()
        await settle()
      }
      await c.until(test.name + ' delivers the words', () => !!live()?.sent.at(-1)?.text.includes(words))
      const sent = live().sent.at(-1)!
      check(test.name + ' cannot inherit permission for different bytes', !sent.nativeVideoFor &&
        !sent.nativeSources?.length && !sent.nativeTimeline?.length && !sent.nativeClips?.length && !sent.text.includes('get_metadata'))
      await settle()
    }

    // A reply under way on another model: the review waits for it, and Send now asks before stopping it.
    hub.updateAccount(a.id, { model: 'gpt-6-luna' })
    hub.send({ chatId: chat.id, to: a.id, text: 'Write the shot list' })
    await c.until('the luna reply runs', () => s.busy && s.runningModel === 'gpt-6-luna')
    const clips = [{ ...clip('north-1.mp4', a.id, astra), nativeTimeline: true }, clip('north-2.mp4', a.id, astra)]
    same('approved clips for another model are not forced into the reply under way', hub.steer({ chatId: chat.id, to: a.id, text: 'Review both clips natively', attachments: clips }), 'sent')
    const waitingRow = row('Review both clips natively')
    check('they wait, shown as waiting', waitingRow.queued === true)
    const luna = live()
    same('Send now asks first when the reply under way has to stop', await hub.sendNow(chat.id, a.id, waitingRow.id), 'needs-stop')
    check('and changes nothing until asked', waitingRow.queued === true && !luna.disposed && luna.steered.length === 0)
    luna.acceptSteer = false
    same('Stop the reply and send: it starts at once', await hub.sendNow(chat.id, a.id, waitingRow.id, true), 'next')
    await c.until('the review starts', () => live() !== luna)
    const review = live()
    check('on the review model with the approval, the luna reply stopped', review.run?.model === astra && review.run?.review === true && review.sent[0]?.nativeVideoFor === a.id && luna.disposed === true)
    same('send now carries only the one selected timeline', review.sent[0]?.nativeTimeline, [clips[0].path])
    same('send now checks both the quick clip and the full clip', review.sent[0]?.nativeSources, sources(clips.map(f => f.path)))
    check('delivered once', Fake.all.flatMap((f) => [...f.sent, ...f.steered]).filter((t) => t.text.includes('Review both clips natively')).length === 1 && !row('Review both clips natively').queued)
    await settle()

    // Stop while a message waits: it is not sent, says so, and is not sent again by itself.
    hub.updateAccount(a.id, { model: astra })
    hub.send({ chatId: chat.id, to: a.id, text: 'Summarise the review' })
    await c.until('a reply runs', () => s.busy)
    hub.send({ chatId: chat.id, to: a.id, text: 'And export the notes' })
    const before = Fake.all.reduce((n, f) => n + f.sent.length, 0)
    await hub.stop(chat.id, a.id)
    await pause(STOP_GRACE_MS + 50)
    const parked = row('And export the notes')
    check('Stop leaves the waiting message unsent, not shown as sent', parked.unsent === true && !parked.queued && !parked.awaitingReply)
    check('and nothing sends it by itself', Fake.all.reduce((n, f) => n + f.sent.length, 0) === before && !s.busy)
    same('Send now sends it as it was', await hub.sendNow(chat.id, a.id, parked.id), 'next')
    await c.until('it runs', () => s.busy)
    check('once, and the row is no longer unsent', live().sent.at(-1)?.text.includes('And export the notes') && !row('And export the notes').unsent)
    await settle()

    // A runtime that says nothing when stopped, and one whose program exits mid-reply: neither leaves the agent busy.
    hub.send({ chatId: chat.id, to: a.id, text: 'Wedge here' })
    await c.until('a reply runs', () => s.busy)
    const quiet = live()
    quiet.silentStop = true
    const t0 = Date.now()
    await hub.stop(chat.id, a.id)
    await c.until('the stopped reply settles', () => !s.busy, 2000)
    check('a silent stop settles within the grace', Date.now() - t0 < STOP_GRACE_MS + 400 && quiet.disposed)
    // The stop call itself never returns: Stop still returns, and the turn still settles, within the grace.
    hub.send({ chatId: chat.id, to: a.id, text: 'Hang the stop call' })
    await c.until('a reply runs', () => s.busy)
    const hung = live()
    hung.hangInterrupt = true
    const t1 = Date.now()
    await Promise.race([hub.stop(chat.id, a.id), pause(2000)])
    check('Stop returns even when the stop call hangs', Date.now() - t1 < STOP_GRACE_MS + 400 && !s.busy && hung.disposed, `${Date.now() - t1} ms, busy ${s.busy}`)
    // The same through Stop all (7.0.5): the provider never acknowledges, and Stop all still returns.
    hub.send({ chatId: chat.id, to: a.id, text: 'Hang it again' })
    await c.until('a reply runs', () => s.busy)
    live().interrupt = () => new Promise<void>(() => {})
    const returned = await Promise.race([hub.stop(chat.id).then(() => true), pause(1200).then(() => false)])
    check('Stop all returns even when the provider never acknowledges cancellation', returned && !s.busy)
    const turns = s.items.filter((i) => i.kind === 'turn').length
    s.emit({ type: 'turn-end', status: 'done', resultText: 'late', durationMs: 1 })
    same('a late end from nowhere adds nothing', s.items.filter((i) => i.kind === 'turn').length, turns)
    hub.send({ chatId: chat.id, to: a.id, text: 'Exit here' })
    await c.until('a reply runs', () => s.busy)
    const dying = live()
    s.emit({ type: 'exit', error: 'gone' })
    await c.until('the dead reply is retried once', () => live() !== dying && live().sent[0]?.text.includes('<recovery>'), 2000)
    check('a new reply immediately after Stop all can still recover on process exit', !!live().sent[0]?.text.includes('Exit here'))
    await settle()

    // Approval that no longer holds: never used quietly, never downgraded quietly.
    hub.send({ chatId: chat.id, to: a.id, text: 'Long job' })
    await c.until('a reply runs', () => s.busy)
    hub.send({ chatId: chat.id, to: a.id, text: 'Review clip natively', attachments: [clip('harbor-a.mp4', a.id)] })
    const status = hub.accounts.statuses.get(a.id)!
    const was = status.state
    status.state = 'error' as typeof status.state
    same('an approval whose account is not ready goes back to the box', await hub.sendNow(chat.id, a.id, row('Review clip natively').id), 'edit')
    check('and it is still waiting until the person takes it back', row('Review clip natively').queued === true)
    status.state = was
    check('taken back (as Edit does), it is gone from the queue', hub.dequeue(chat.id, a.id, row('Review clip natively').id))
    await settle()
    await c.until('idle', () => !s.busy, 2000)
    const refusedBefore = s.items.filter((i) => i.kind === 'notice' && /Native video review was not used/.test(i.text)).length
    hub.send({ chatId: chat.id, to: a.id, text: 'Check this one', attachments: [clip('harbor-b.mp4', 'acct-other')] })
    check('clips approved on another account are said not to get native review', s.items.some((i) => i.kind === 'notice' && /Native video review was not used/.test(i.text) && /another account/.test(i.text)))
    check('and nothing native reaches the provider', !live().sent.at(-1)?.nativeVideoFor && !(live().sent.at(-1)?.text || '').includes('get_metadata'))
    await settle()
    hub.send({ chatId: chat.id, to: a.id, text: 'Keep this offline please', attachments: [clip('harbor-c.mp4', a.id)] })
    check('offline words keep clips local without a warning', s.items.filter((i) => i.kind === 'notice' && /Native video review was not used/.test(i.text)).length === refusedBefore + 1 && !live().sent.at(-1)?.nativeVideoFor)
    await settle()

    // After a restart: an unsent row stays unsent and is not replayed; old dotted rows are shown without refs.
    hub.send({ chatId: chat.id, to: a.id, text: 'Busy again' })
    await c.until('a reply runs', () => s.busy)
    hub.send({ chatId: chat.id, to: a.id, text: 'Left unsent' })
    await hub.stop(chat.id, a.id)
    await pause(STOP_GRACE_MS + 50)
    s.add({ id: 'old-tool', kind: 'tool', ts: Date.now(), name: 'mcp__codex_apps__video_understanding.video_view', input: { source_ref: 'ref-northwind', cursor: 'cur-9', start: 1, end: 2 }, output: '{"next_cursor":"cur-10"}', status: 'done' } as Item)
    s.add({ id: 'old-audio', kind: 'tool', ts: Date.now(), name: 'mcp__team__listen_audio', input: {}, output: '{"content":[{"type":"audio","data":"secret-audio', status: 'done' } as Item)
    s.flush()
    const again = new AgentSession(hub as never, chat, hub.accounts.get(a.id)!)
    const back = again.items.find((i) => i.kind === 'user' && i.text === 'Left unsent') as Extract<Item, { kind: 'user' }>
    check('after a restart the row is still unsent and not picked up as unfinished', back?.unsent === true && !again.unfinished?.inputs.some((i) => i.id === back.id))
    const old = again.items.find((i) => i.id === 'old-tool') as Extract<Item, { kind: 'tool' }>
    const oldAudio = again.items.find((i) => i.id === 'old-audio') as Extract<Item, { kind: 'tool' }>
    check('a legacy shortened audio payload stays out of the reloaded chat', !!oldAudio && !oldAudio.output?.includes('secret-audio'))
    same('sanitizing an already safe tool input keeps the page flag', videoToolInput('view', old.input), old.input)
    const safe = 'Tool reported at least 3 audio clips (shortened record).'
    same('a shortened record summary survives a reload', videoToolOutput('view', safe, false), safe)
    check('adding arbitrary text to a shortened receipt is refused', !videoToolOutput('view', safe + ' private-bytes', false).includes('private-bytes'))
    check('an old dotted video row loses its ref, cursor and raw result', !/ref-northwind|cur-9|cur-10/.test(JSON.stringify(old)) && JSON.stringify(old.input) === '{"start":1,"end":2,"page":true}')
    hub['sessions'].set(`${chat.id}:${a.id}`, again)
    same('Send now after a restart gives it back to edit, not a silent resend', await hub.sendNow(chat.id, a.id, back.id), 'edit')
  } finally {
    hub.buildRuntime = original
    await hub.dispose()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }

  // ---- the message box: Edit with files, honest labels ----
  const root = path.resolve('src/renderer/src/components/chat')
  const composer = fs.readFileSync(path.join(root, 'Composer.tsx'), 'utf8')
  const cards = fs.readFileSync(path.join(root, 'Cards.tsx'), 'utf8')
  check('Edit on a waiting message brings its files back', /seedComposer\(got\.text, got\.attachments\)/.test(cards))
  check('approved clips that cannot join the reply under way are not labelled Steer', /reviewWaits = reviewing && busy && !reviewJoins/.test(composer) && /steering = steerable && !afterReply && canSend && !reviewWaits/.test(composer))
  check('one action approves every clip for this message', /Review all \$\{reviewable\.length\} clips natively/.test(composer))
}
