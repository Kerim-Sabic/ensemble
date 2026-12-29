// Resume review (8.0.0, t176): a native full timeline review keeps a typed, bounded checkpoint on its receipt
// notice (picture and sound apart, per clip), keeps it through Stop, the app closing and a reload, and picks a clip
// up again from its own numbers, which the engine finds by the file's fingerprint. Fixtures use the timing shapes real reviews return
// (30 fps frame labels, 10 s audio blocks, a 59.974 s clip with a 59.9 s picture track, shortened records).
// Scripted runtimes and invented names only: no account, provider, model, network or user file.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clipIdentity, NativeTimeline } from '../../src/main/providers/video-timeline'
import { CodexRuntime } from '../../src/main/providers/codex'
import { Hub } from '../../src/main/hub'
import { REVIEW_CLIPS_MAX, resumePlan, resumeWords, reviewProgress, type ClipProgress, type ReviewProgress } from '../../src/shared/review-progress'
import { requestsTimeline, timelinePaths } from '../../src/shared/astra'
import type { TimelineFacts } from '../../src/main/film-scan'
import type { AgentSession, RunSpec } from '../../src/main/session'
import type { AgentRuntime, RuntimeEvent, TurnInput } from '../../src/main/providers/types'
import type { Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Ev = { type: string; [k: string]: unknown }
const signal = new AbortController().signal
const frame = { type: 'image', data: 'private-pixels' }
const sound = { type: 'audio', data: 'private-sound' }
const SYNC: TimelineFacts = { duration: 59.974, videoEnd: 59.9, audioEnd: 59.974, frames: 1797, fps: 30, hasAudio: true }
const labelled = (from: number, n: number, fps = 30): object[] => Array.from({ length: n }, (_, j) => [{ type: 'text', text: `Frame at ${((from + j) / fps).toFixed(9)} seconds.` }, frame]).flat()
const block = (t: number, len = 10): object[] => [{ type: 'text', text: `Audio [${t.toFixed(3)}s, ${(t + len).toFixed(3)}s]` }, sound]
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const done = { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1, cached_input_tokens: 0 } }
/** Nothing that names or reaches a file or a page: paths, source references, cursors, media bytes. */
const leaks = (x: unknown): boolean => /northwind|harbor|C:\\\\|\.mp4|\.webm|private-|secret|cursor-|ref-/i.test(JSON.stringify(x))

/** The 7.0.8 failure: 72 frames through 2.367 s and sound through 30 s of a 59.974 s clip, then a Stop. */
async function syncTimeline(): Promise<NativeTimeline> {
  const t = new NativeTimeline(async () => SYNC)
  await t.prepare(['C:\\demo\\northwind\\launch-cut.mp4'], signal)
  t.metadata({ path: 'C:\\demo\\northwind\\launch-cut.mp4' }, [], { source_ref: 'private-ref-1' })
  const page = { source_ref: 'private-ref-1', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }
  for (let i = 0; i < 6; i++) t.view({ ...page, cursor: i ? `cursor-${i}` : undefined }, labelled(i * 12, 12), { next_cursor: `cursor-${i + 1}` })
  t.view({ ...page, modalities: ['audio'] }, [...block(0), ...block(10), ...block(20)], {})
  return t
}

export default async function resume176(c: Ctx): Promise<void> {
  const { check, same } = c

  // ---- the checkpoint: typed, bounded, picture and sound apart; the 7.0.8 text unchanged beside it ----
  const sync = await syncTimeline()
  const receipt = sync.receipt('stopped')!
  const p = receipt.review!
  const one = p.clips[0]
  check('the 7.0.8 receipt text is kept word for word for older readers',
    receipt.text.startsWith('Native video returned incomplete results. Counts do not confirm continuous playback.\n') &&
    receipt.text.includes('possible picture gap 2.4–59.9s') && receipt.text.includes('latest picture label 2.367s') && receipt.text.includes('more pages pending for 0–30s'))
  same('pictures: 72 frames, labels through 2.367 s, nothing back for 2.4–59.9 s', [one.picture.count, one.picture.through, one.picture.gap, one.picture.end], [72, 2.367, [2.4, 59.9], 59.9])
  same('sound, apart: 3 blocks, labels through 30 s, nothing back for 30–59.974 s', [one.sound.count, one.sound.through, one.sound.gap, one.sound.end], [3, 30, [30, 59.974], 59.974])
  same('the window with pages still to come is a range, never a cursor', one.pending, [[0, 30]])
  same('how it ended, and the clip as open', [p.ended, one.state, one.n, one.fps, one.frames], ['stopped', 'open', 1, 30, 1797])
  check('nothing in it names or reaches the file: no path, name, source reference, cursor or media', !leaks(p))

  // ---- picking it up: separate picture and sound times, a little before each gap, never claiming what came before ----
  const plan = resumePlan(one)
  same('pictures restart at 1.9 s and sound at 29.5 s (0.5 s before each gap, for matching across the join)', [plan.picture.from, plan.sound.from, plan.needed], [1.9, 29.5, true])
  same('how far labels account for each stream from its start is kept beside the gap', [one.picture.covered, one.sound.covered], [2.4, 30])
  const draft = resumeWords(1)
  check('the message for the box is plain words: no time or number to go stale, and it never says the earlier parts were seen',
    [draft, resumeWords(15)].every((w) => !/\d/.test(w) && !/\b(?:watched|seen|viewed|played|listened)\b/i.test(w) && /from where it stopped/.test(w) && /the last time you received for each/.test(w)))
  check('no path, file name, reference, cursor or tool instruction in it', !leaks(draft) && !/get_metadata|video_view|source_ref|next_cursor/.test(draft))
  check('it asks for the full timeline, so the box suggests Full timeline + sound (approval is still the person\u2019s)', requestsTimeline(draft) && requestsTimeline(resumeWords(15)))

  // ---- uncertain, empty, shorter, silent and later-started records ----
  const shortened = new NativeTimeline(async () => SYNC)
  await shortened.prepare(['a.mp4'], signal)
  shortened.metadata({ path: 'a.mp4' }, [], { source_ref: 'private-ref-2' })
  const cut = [{ type: 'text', text: '{"content":[{"type":"image","data":"prefix…2097152 chars truncated…suffix' }]
  shortened.view({ source_ref: 'private-ref-2', start: 30, end: 60, cursor: 'cursor-a' }, cut, {})
  const unknown = shortened.progress()!.clips[0]
  const up = resumePlan(unknown)
  check('unreadable counts are unknown, not empty, and nothing is placed: a window that only started at 30 s restarts at 0',
    unknown.state === 'unknown' && !!unknown.picture.unknown && up.picture.why === 'unknown' && up.picture.from === 0 && up.needed)

  const sixteen = new NativeTimeline(async (file) => (file.includes('silent') ? { ...SYNC, hasAudio: false } : file.includes('short-sound') ? { ...SYNC, duration: 60, audioEnd: 20 } : file.includes('noprobe') ? undefined : SYNC))
  const names = Array.from({ length: 16 }, (_, i) => `C:\\demo\\harbor\\take-${i + 1}${i === 3 ? '-silent' : i === 5 ? '-short-sound' : i === 8 ? '-noprobe' : ''}.mp4`)
  await sixteen.prepare(names, signal)
  names.forEach((f, i) => sixteen.metadata({ path: f }, [], { source_ref: `private-ref-${i}` }))
  const view = (i: number, start: number, end: number, parts: object[], next?: string): void => void sixteen.view({ source_ref: `private-ref-${i}`, start, end, fps: 30, modalities: ['frames', 'audio'], cursor: undefined }, parts, next ? { next_cursor: next } : {})
  // Clip 1 in full; clip 4 silent; clip 6 sound shorter than pictures; clip 9 not probed; clip 12 resumed from 40 s; clip 16 never opened.
  view(0, 0, 30, [...labelled(0, 900), ...block(0), ...block(10), ...block(20)])
  view(0, 30, 59.974, [...labelled(900, 897), ...block(30), ...block(40), ...block(50, 9.974)])
  view(3, 0, 30, labelled(0, 12), 'cursor-s')
  view(5, 0, 30, [...labelled(0, 900), ...block(0), ...block(10)])
  view(8, 0, 30, [frame, sound])
  view(11, 40, 59.974, [...labelled(1200, 597), ...block(40), ...block(50, 9.974)])
  const many = sixteen.progress('paused')!
  same('16 clips are each listed by their place in the selection', many.clips.map((x) => x.n), Array.from({ length: 16 }, (_, i) => i + 1))
  const byN = (n: number): ClipProgress => many.clips[n - 1]
  check('a clip with every frame and its sound back has no gap, and is not called complete playback', byN(1).state === 'clear' && !resumePlan(byN(1)).needed)
  check('no audio track is told apart from sound that did not come back', byN(4).sound.track === 'none' && resumePlan(byN(4)).sound.why === 'no-track' && resumePlan(byN(4)).sound.from === undefined)
  same('sound that ends early ends at its own track\u2019s end', [byN(6).sound.end, byN(6).sound.gap, resumePlan(byN(6)).sound.from], [20, undefined, undefined])
  check('a clip that was never opened says nothing came back, and restarts at 0', byN(16).state === 'empty' && resumePlan(byN(16)).picture.why === 'nothing-returned' && resumePlan(byN(16)).picture.from === 0)
  check('an unprobed clip claims no length or gap it cannot know', byN(9).duration === undefined && !byN(9).picture.gap && byN(9).picture.count === 1)
  check('media that only starts at 40 s, with nothing on record before it, leaves 0–40 s a gap: a late start proves nothing before it',
    byN(12).picture.carried === undefined && byN(12).picture.covered === 0 && JSON.stringify(byN(12).picture.gap) === '[0,40]' && resumePlan(byN(12)).picture.from === 0 && byN(12).state === 'open')
  check('a clip with sound only is never called clear', byN(9).state === 'open')
  check('16 clips stay small', JSON.stringify(many).length < 9000, `${JSON.stringify(many).length} bytes`)
  check('and nothing in 16 clips names a file', !leaks(many))

  // ---- what comes back from disk is checked, never trusted ----
  const hostile = {
    v: 1, ended: 'rm -rf', path: 'C:\\Users\\someone\\secret.mp4', more: -3,
    clips: [
      { n: 0, state: 'open', picture: { count: 1 }, sound: { count: 1 }, pending: [] },
      { n: 2, state: 'watched', picture: { count: 1 }, sound: { count: 1 }, pending: [] },
      { n: 3, state: 'open', file: 'C:\\Users\\someone\\secret.mp4', picture: { count: 'lots', through: Number.NaN, gap: [5, 1], label: '<b>x</b>' }, sound: { count: 4, through: 1e12, track: 'mute' }, pending: [[0, 30], 'next-cursor', [60, 90], [90, 120], [120, 150], [150, 180]] },
      ...Array.from({ length: 60 }, (_, i) => ({ n: i + 10, state: 'clear', picture: { count: 1 }, sound: { count: 1 }, pending: [] })),
    ],
  }
  const read = reviewProgress(hostile) as ReviewProgress
  const three = read.clips.find((x) => x.n === 3)!
  check('anything that is not a bounded number or a known state is dropped', read.ended === 'done' && !read.clips.some((x) => x.n === 0 || x.n === 2) &&
    three.picture.count === 0 && three.picture.through === undefined && !three.picture.gap && three.sound.through === undefined && !three.sound.track && !leaks(read) && !('path' in read) && !('file' in three))
  same('lists are bounded', [read.clips.length <= REVIEW_CLIPS_MAX, three.pending.length, three.pendingMore], [true, 4, undefined])
  same('an old notice with no checkpoint, or a wrong version, reads as none', [reviewProgress(undefined), reviewProgress({ v: 2, clips: [] }), reviewProgress('Native video returned media.')], [undefined, undefined, undefined])

  // ---- the runtime keeps the checkpoint through Stop and through being let go ----
  const demoTake = path.join(c.work, 'resume176-synthetic.mp4')
  fs.writeFileSync(demoTake, 'Local mock for the scripted runtime')
  const runtime = (scripts: ((signal: AbortSignal) => AsyncIterable<Ev>)[]) => {
    const events: RuntimeEvent[] = []
    const Base = CodexRuntime as unknown as new (o: unknown) => CodexRuntime
    class Fixture extends Base {
      makeThread() {
        return { runStreamed: async (_p: unknown, opts: { signal: AbortSignal }) => ({ events: scripts.shift()!(opts.signal) }) }
      }
    }
    const rt = new Fixture({ account: { id: 'acct-astra', name: 'Astra', provider: 'chatgpt', model: 'gpt-6.3-astra' }, model: 'gpt-6.3-astra', permission: 'ask',
      host: { emit: (e: RuntimeEvent) => events.push(e) }, configDir: null, cwd: '.', executable: 'nonexistent-demo-only' })
    const run = (): Promise<void> => (rt as unknown as { run(i: TurnInput): Promise<void> }).run({ text: 'Review the clips in full', origin: { kind: 'human' }, nativeVideoFor: 'acct-astra', nativeTimeline: [demoTake], nativeSources: [{ path: demoTake, id: clipIdentity(demoTake)! }] } as TurnInput)
    return { rt, run, events }
  }
  const call = (id: string, tool: string, args: Record<string, unknown>, content: object[]): Ev =>
    ({ type: 'item.completed', item: { id, type: 'mcp_tool_call', server: 'codex_apps', tool, status: 'completed', arguments: args, result: { content } } })
  const steps: Ev[] = [
    call('m', 'video_understanding.get_metadata', { path: demoTake }, [{ type: 'text', text: JSON.stringify({ source_ref: 'private-ref-run' }) }]),
    call('v1', 'video_understanding.video_view', { source_ref: 'private-ref-run', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [{ type: 'text', text: JSON.stringify({ next_cursor: 'cursor-run' }) }, ...labelled(0, 12), ...block(0)]),
  ]
  let hold: () => void = () => {}
  const held = (signal: AbortSignal): AsyncIterable<Ev> => (async function* () {
    for (const ev of steps) yield ev
    // Waits as a long review does, until it is asked to stop.
    await new Promise<void>((r) => { hold = r; signal.addEventListener('abort', () => r(), { once: true }) })
  })()
  const stopped = runtime([held])
  const going = stopped.run()
  await c.until('the review is under way', () => stopped.events.some((e) => e.type === 'tool-end'))
  await pause(20)
  await stopped.rt.interrupt()
  await going
  const notices = stopped.events.filter((e): e is Extract<RuntimeEvent, { type: 'notice' }> => e.type === 'notice' && !!e.review)
  check('Stop keeps the checkpoint: one notice, marked stopped, with the pages to come', notices.length === 1 && notices[0].review!.ended === 'stopped' &&
    notices[0].review!.clips[0].picture.count === 12 && notices[0].review!.clips[0].pending.length === 1 && !leaks(notices[0].review))
  stopped.rt.dispose()
  same('and letting the stopped program go adds no second one', stopped.events.filter((e) => e.type === 'notice' && (e as { review?: unknown }).review).length, 1)

  const closing = runtime([held])
  void closing.run()
  await c.until('the review is under way', () => closing.events.some((e) => e.type === 'tool-end'))
  await pause(20)
  closing.rt.dispose()
  hold()
  await pause(30)
  const closed = closing.events.filter((e) => e.type === 'notice' && (e as { review?: ReviewProgress }).review) as { review: ReviewProgress }[]
  check('a program let go mid-review (the app closing) gives its checkpoint on the way out, once', closed.length === 1 && closed[0].review.ended === 'closed' && closed[0].review.clips[0].picture.count === 12)

  // ---- a clip with labels on record: what came back before is counted with what comes back now, from the start ----
  const asked = new NativeTimeline(async () => ({ ...SYNC, audioEnd: 59.86 }))
  // The planner uses the host's basename rules. A backslash is a legal filename character on macOS.
  const launch = path.join(os.tmpdir(), 'ensemble-timing-demo', 'northwind', 'launch-cut.mp4')
  const askedNote = await asked.prepare([launch], signal, [{ path: launch, earlier: { picture: 2.4, sound: 30 } }])
  asked.metadata({ path: launch }, [], { source_ref: 'private-ref-a' })
  asked.view({ source_ref: 'private-ref-a', start: 1.9, end: 31.9, fps: 30, modalities: ['frames'] }, labelled(57, 900), {})
  asked.view({ source_ref: 'private-ref-a', start: 31.9, end: 59.974, fps: 30, modalities: ['frames'] }, labelled(957, 840), {})
  // Sound labels run past where the file's playable sound ends (59.86 s): the raw track is 59.974 s.
  asked.view({ source_ref: 'private-ref-a', start: 29.5, end: 59.974, modalities: ['audio'] }, [...block(29.5), ...block(39.5), ...block(49.5, 10.474)], {})
  const resumed = asked.progress()!.clips[0]
  same('a clip picked up counts the labels on record with the new ones: pictures restarted at 1.9 s and sound at 29.5 s leave no gap',
    [resumed.picture.carried, resumed.picture.gap, resumed.picture.covered, resumed.sound.carried, resumed.sound.gap, resumed.state], [2.4, undefined, 59.9, 30, undefined, 'clear'])
  same('a sound label past the playable end (59.974 s heard, 59.86 s playable) makes no gap and no odd range', [resumed.sound.through, resumed.sound.end, resumed.sound.covered, resumePlan(resumed).sound.why], [59.974, 59.86, 59.86, 'clear'])
  check('the model is told the record and each restart as numbers, and that it is what came back, not what was reviewed',
    /pictures: labels from 0 through 2\.4, restart at 1\.9; sound: labels from 0 through 30, restart at 29\.5/.test(askedNote) && /what came back, not what was reviewed/.test(askedNote) && /File "launch-cut\.mp4"/.test(askedNote))
  const skipped = new NativeTimeline(async () => SYNC)
  await skipped.prepare(['k.mp4'], signal, [{ path: 'k.mp4', earlier: { picture: 2.4, sound: 30 } }])
  skipped.metadata({ path: 'k.mp4' }, [], { source_ref: 'private-ref-k' })
  skipped.view({ source_ref: 'private-ref-k', start: 10, end: 30, fps: 30, modalities: ['frames'] }, labelled(300, 600), {})
  same('what is on record never covers a stretch nothing returned: restarted too late, 2.4–10 s is a gap', [skipped.progress()!.clips[0].picture.gap, skipped.progress()!.clips[0].state, resumePlan(skipped.progress()!.clips[0]).picture.from], [[2.4, 10], 'open', 1.9])
  check('a clip with no record gets no such line, and the planner note is as it was', !/record of this same file|File "/.test(await new NativeTimeline(async () => SYNC).prepare(['x.mp4'], signal, [{ path: 'x.mp4' }])))
  const soundOnly = new NativeTimeline(async () => SYNC)
  await soundOnly.prepare(['s.mp4'], signal)
  soundOnly.metadata({ path: 's.mp4' }, [], { source_ref: 'private-ref-s' })
  soundOnly.view({ source_ref: 'private-ref-s', start: 0, end: 59.974, modalities: ['audio'] }, [...block(0), ...block(10), ...block(20), ...block(30), ...block(40), ...block(50, 9.974)], {})
  check('every second of sound with no pictures is still open, never clear', soundOnly.progress()!.clips[0].state === 'open' && resumePlan(soundOnly.progress()!.clips[0]).picture.why === 'nothing-returned')
  const loose = new NativeTimeline(async () => SYNC)
  await loose.prepare(['l.mp4'], signal)
  loose.metadata({ path: 'l.mp4' }, [], { source_ref: 'private-ref-l' })
  loose.view({ source_ref: 'private-ref-l', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 900), ...block(0), ...block(10), ...block(20)], {})
  // A shortened page in the second window: its media is real, its timing cannot be placed.
  const shortPage = [{ type: 'text', text: JSON.stringify({ content: [{ type: 'image', data: 'x' }, { type: 'text', text: 'Audio [30.000s, 40.000s]' }, { type: 'audio', data: 'a…99 chars truncated…z' }] }) }]
  loose.view({ source_ref: 'private-ref-l', start: 30, end: 59.974, fps: 30, modalities: ['frames', 'audio'] }, shortPage, {})
  const lc = loose.progress()!.clips[0]
  check('sound in a shortened record is visible as unconfirmed from where it starts, not hidden or called clear',
    lc.sound.unconfirmedFrom === 30 && lc.sound.covered === 30 && lc.state === 'open' && resumePlan(lc).sound.why === 'unconfirmed' && resumePlan(lc).sound.from === 29.5)

  // ---- a failed call delivers nothing, whatever its result holds ----
  const failing = runtime([async function* () {
    yield call('m', 'video_understanding.get_metadata', { path: demoTake }, [{ type: 'text', text: JSON.stringify({ source_ref: 'private-ref-f' }) }])
    yield { type: 'item.completed', item: { id: 'bad', type: 'mcp_tool_call', server: 'codex_apps', tool: 'video_understanding.video_view', status: 'failed', error: { message: 'Upstream failed' },
      arguments: { source_ref: 'private-ref-f', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] },
      result: { content: [{ type: 'text', text: JSON.stringify({ next_cursor: 'cursor-f' }) }, ...labelled(0, 12), ...block(0)], structured_content: { next_cursor: 'cursor-f' } } } }
    yield done
  }])
  await failing.run()
  const failedReview = (failing.events.find((e) => e.type === 'notice' && (e as { review?: ReviewProgress }).review) as { review: ReviewProgress } | undefined)?.review
  check('a failed view with media and a cursor in its result advances nothing and binds no cursor',
    !!failedReview && failedReview.clips[0].picture.count === 0 && failedReview.clips[0].sound.count === 0 && failedReview.clips[0].pending.length === 0 && failedReview.clips[0].state === 'empty')

  // ---- in a chat: saved before the app closes, there after a reload, and the resume message carries no approval ----
  const { hub, dataDir } = await c.freshHub('resume176')
  const original = hub.buildRuntime
  let again: Hub | undefined
  try {
    const delivered: TurnInput[] = []
    class Leaving implements AgentRuntime {
      constructor(public s: AgentSession) {}
      send(i: TurnInput): void { delivered.push(i); this.s.emit({ type: 'session', sessionId: 'demo' }) }
      async interrupt(): Promise<void> { this.s.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
      async setPermission(): Promise<void> {}
      dispose(): void { this.s.emit({ type: 'notice', ...receipt, review: { ...p, ended: 'closed' } }) }
    }
    hub.buildRuntime = (s: AgentSession, _r?: RunSpec) => new Leaving(s)
    const astra = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    const chat = hub.createChat({ cwd: c.work, title: 'Northwind launch cut' })
    await hub.setChatLead(chat.id, astra.id)
    const s = hub['session'](chat, astra) as AgentSession
    hub.send({ chatId: chat.id, to: astra.id, text: 'Review the launch cut in full' })
    await c.until('it runs', () => s.busy)
    await hub.dispose()
    const kept = s.items.filter((i): i is Extract<Item, { kind: 'notice' }> => i.kind === 'notice' && !!i.review)
    check('closing the app mid-review keeps the checkpoint in the transcript', kept.length === 1 && kept[0].review!.ended === 'closed')
    again = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} } as never)
    await again.start()
    const reopened = (again.openChat(chat.id).items[astra.id] || []).filter((i) => i.kind === 'notice' && 'review' in i && i.review)
    const back = reviewProgress((reopened[0] as Extract<Item, { kind: 'notice' }> | undefined)?.review)
    check('after a reload it reads back the same, as typed numbers', reopened.length === 1 && !!back && back.clips[0].picture.through === 2.367 && back.clips[0].sound.through === 30 && back.ended === 'closed')
    check('the 7.0.8 text is still on the notice for older readers', (reopened[0] as { text?: string }).text === receipt.text)

    // The resume message as the box would send it: words only. No clip, no approval, nothing armed.
    again.buildRuntime = (s2: AgentSession) => new Leaving(s2)
    const s2 = again['session'](again.chats.get(chat.id)!, again.accounts.get(astra.id)!) as AgentSession
    again.send({ chatId: chat.id, to: astra.id, text: resumeWords(1) })
    await c.until('it runs', () => s2.busy)
    const sent = delivered.at(-1)!
    check('sent without the clip, it arms nothing: no native video, no timeline, no earlier approval', !sent.nativeVideoFor && !sent.nativeTimeline?.length && !/get_metadata|OpenAI Video Understanding/.test(sent.text))
    same('and the old message\u2019s approval cannot be reused by the new one', timelinePaths([{ kind: 'file', name: 'take.mp4', path: 'C:\\demo\\take.mp4', nativeTimeline: true }], resumeWords(1), astra.id), undefined)
    check('the earlier message keeps no approval in the transcript either', !s.items.some((i) => i.kind === 'user' && i.attachments?.some((f) => f.nativeVideoFor || f.nativeTimeline)))
  } finally {
    hub.buildRuntime = original
    await again?.dispose()
    fs.rmSync(path.join(os.tmpdir(), 'ensemble-auto-resume176'), { recursive: true, force: true })
  }
  // ---- the same files back in the same chat: recorded at send, verified when asked, never approved ----
  const fresh = await c.freshHub('resume176b')
  const h = fresh.hub
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-resume176-clips-'))
  try {
    const takes = ['atlas-intro', 'birch-demo', 'harbor-close', 'ada-outro'].map((n) => path.join(dir, `${n}.mp4`))
    takes.forEach((f, i) => fs.writeFileSync(f, `demo clip ${i}`))
    const got: TurnInput[] = []
    class Taking implements AgentRuntime {
      constructor(public s: AgentSession) {}
      send(i: TurnInput): void { got.push(i); this.s.emit({ type: 'session', sessionId: 'demo' }) }
      async interrupt(): Promise<void> { this.s.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
      async setPermission(): Promise<void> {}
      dispose(): void {}
    }
    h.buildRuntime = (s: AgentSession) => new Taking(s)
    const acct = h.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    h.updateAccount(acct.id, { model: 'gpt-6.3-astra' })
    const chat = h.createChat({ cwd: dir, title: 'Atlas and birch cuts' })
    const other = h.createChat({ cwd: dir, title: 'Another chat' })
    await h.setChatLead(chat.id, acct.id)
    await h.setChatLead(other.id, acct.id)
    const s = h['session'](chat, acct) as AgentSession
    const files = takes.map((p) => ({ kind: 'file' as const, name: path.basename(p), path: p, nativeVideoFor: acct.id, nativeTimeline: true }))
    h.send({ chatId: chat.id, to: acct.id, text: 'Review all four cuts in full, picture and sound', mode: 'direct', attachments: files })
    await c.until('the review runs', () => s.busy)
    const row = s.items.find((i): i is Extract<Item, { kind: 'user' }> => i.kind === 'user')!
    const sent = got.at(-1)!
    check('at send, each approved clip is linked to this row and its place in it, with a fingerprint of the file', sent.nativeClips?.length === 4 &&
      sent.nativeClips.every((m, i) => m.source?.item === row.id && m.source.index === i && m.source.id === clipIdentity(takes[i]) && !m.earlier))
    check('the row itself keeps no approval', !row.attachments?.some((a) => 'nativeVideoFor' in a || 'nativeTimeline' in a))
    s.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 })
    await c.until('it stops', () => !s.busy)

    // The checkpoint as the runtime would leave it: clip 1 back in full, 2 to 4 open.
    const t4 = new NativeTimeline(async () => SYNC)
    await t4.prepare(takes, signal, sent.nativeClips)
    takes.forEach((f, i) => t4.metadata({ path: f }, [], { source_ref: `private-ref-h${i}` }))
    t4.view({ source_ref: 'private-ref-h0', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 900), ...block(0), ...block(10), ...block(20)], {})
    t4.view({ source_ref: 'private-ref-h0', start: 30, end: 59.974, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(900, 897), ...block(30), ...block(40), ...block(50, 9.974)], {})
    t4.view({ source_ref: 'private-ref-h1', start: 0, end: 30, fps: 30, modalities: ['frames'] }, labelled(0, 72), { next_cursor: 'cursor-h' })
    const r4 = t4.receipt('stopped')!
    s.emit({ type: 'notice', ...r4 })
    const notice = s.items.find((i): i is Extract<Item, { kind: 'notice' }> => i.kind === 'notice' && !!i.review)!
    check('the checkpoint carries each clip’s link, and still no path or name', r4.review!.clips.every((x, i) => x.source?.item === row.id && x.source.index === i) && !leaks(r4.review))
    const back = h.resumeClips(chat.id, notice.id)
    same('one action puts back the open clips 2 to 4, the very files, in their order', back.files.map((f) => f.name), ['birch-demo.mp4', 'harbor-close.mp4', 'ada-outro.mp4'])
    check('they come back unapproved: names, paths and kind only', back.files.every((f) => Object.keys(f).sort().join() === 'kind,name,path'))
    same('each named by its clip number, and with no time of its own: where clip 2 restarts (pictures at 1.9 s) is read from the record', [back.clips, resumePlan(r4.review!.clips[1]).picture.from, resumePlan(r4.review!.clips[1]).sound.from], [[{ n: 2 }, { n: 3 }, { n: 4 }], 1.9, 0])
    same('one clip on its own', h.resumeClips(chat.id, notice.id, [3]).files.map((f) => f.name), ['harbor-close.mp4'])
    // Sent again from the box: only what the person approves now is used, and the engine finds that file's own record.
    const birch = { kind: 'file' as const, name: 'birch-demo.mp4', path: takes[1] }
    h.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [{ ...birch, nativeVideoFor: acct.id, nativeTimeline: true }] })
    await c.until('the resumed review runs', () => s.busy)
    const again2 = got.at(-1)!
    same('approved again for this message, it carries its own fresh link and what its record holds: picture labels through 2.4 s', [again2.nativeClips?.length, again2.nativeClips?.[0].earlier, again2.nativeClips?.[0].source?.index], [1, { picture: 2.4 }, 0])
    s.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 })
    await c.until('it ends', () => !s.busy)
    h.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [birch] })
    await c.until('it runs', () => s.busy)
    const unapproved = got.at(-1)!
    check('not approved again, the same file and words arm nothing', !unapproved.nativeVideoFor && !unapproved.nativeTimeline?.length && !unapproved.nativeClips?.length)
    s.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 })
    await c.until('it ends', () => !s.busy)
    fs.appendFileSync(takes[2], ' edited')
    fs.rmSync(takes[3])
    const after = h.resumeClips(chat.id, notice.id)
    same('an edited or missing file is never put back, and is named', [after.files.map((f) => f.name), after.left], [['birch-demo.mp4'], [{ n: 3, why: 'changed or missing' }, { n: 4, why: 'changed or missing' }]])
    same('from another chat, nothing', h.resumeClips(other.id, notice.id).files.length, 0)
    // Rows that are not what they claim: a source pointing at a reply, another chat's row, or the same file twice.
    const forged = (sources: object[]): string => {
      const id = `n-forged-${Math.random().toString(36).slice(2)}`
      s.add({ id, kind: 'notice', ts: Date.now(), level: 'warn', text: 'Native video returned incomplete results.', review: { v: 1, ended: 'stopped', clips: sources.map((source, i) => ({ n: i + 1, state: 'open', picture: { count: 0 }, sound: { count: 0 }, pending: [], source })) } as ReviewProgress })
      return id
    }
    const reply = s.items.find((i) => i.kind !== 'user')!
    const so = h['session'](other, acct) as AgentSession
    so.add({ id: 'u-elsewhere', kind: 'user', ts: Date.now() - 1000, text: 'x', attachments: [{ kind: 'file', name: 'birch-demo.mp4', path: takes[1] }] })
    const spoof = h.resumeClips(chat.id, forged([{ item: reply.id, index: 0, id: clipIdentity(takes[1]) }, { item: 'u-elsewhere', index: 0, id: clipIdentity(takes[1]) }, { item: row.id, index: 1, id: '0'.repeat(32) }]))
    same('a source that is a reply, another chat’s row or a wrong fingerprint puts nothing back', [spoof.files.length, spoof.left.map((l) => l.why)], [0, ['not found', 'not found', 'changed or missing']])
    const twins = h.resumeClips(chat.id, forged([{ item: row.id, index: 1, id: clipIdentity(takes[1]) }, { item: row.id, index: 1, id: clipIdentity(takes[1]) }]))
    same('two clips that would be the same file are both left to the person', [twins.files.length, twins.left.map((l) => l.why)], [0, ['ambiguous', 'ambiguous']])
    same('a 7.0.8 notice with no link puts nothing back, and says so', h.resumeClips(chat.id, forged([undefined as never])).left.map((l) => l.why), ['not recorded'])
    const reuse = h.reuseClips(chat.id, acct.id, row.id)
    same('an older chat: the person’s own row attaches its clips again, only those still there (it has no fingerprint to compare), unapproved', [reuse.files.map((f) => f.name), reuse.left.length], [['atlas-intro.mp4', 'birch-demo.mp4', 'harbor-close.mp4'], 1])
    same('and not from a reply or another chat', [h.reuseClips(chat.id, acct.id, reply.id).files.length, h.reuseClips(other.id, acct.id, row.id).files.length], [0, 0])

  } finally {
    await h.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(fresh.dataDir, { recursive: true, force: true })
  }
}
