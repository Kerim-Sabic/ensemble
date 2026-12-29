import { videoContext, videoReceipt, videoModel, selectedModel, requestsTimeline, timelinePaths } from '../../src/shared/astra'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { audioTailEnd, findTool, probeTimeline, TAIL_PACKETS, TAIL_SECONDS, timelineFacts } from '../../src/main/film-scan'
import { clipIdentity, NativeTimeline, timelineBudget } from '../../src/main/providers/video-timeline'
import { resumePlan } from '../../src/shared/review-progress'
import { describeTool } from '../../src/shared/tools'
import { allowNativeVideo, codexConfig, CodexRuntime, threadOptions } from '../../src/main/providers/codex'
import type { RuntimeOptions, RuntimeEvent, TurnInput } from '../../src/main/providers/types'
import type { Pending } from '../../src/main/session'
import type { Ctx } from './ctx'

export default async function astra57(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(c.dataDir, 'astra57-'))
  const clip = { kind: 'file' as const, path: path.join(dir, 'harbor.mp4'), name: 'harbor.mp4', nativeVideoFor: 'one' }
  fs.writeFileSync(clip.path, 'Synthetic harbor clip')
  const id = clipIdentity(clip.path)
  if (!id) throw new Error('Missing test clip identity')
  const nativeSources = [{ path: clip.path, id }]
  const other = { kind: 'file' as const, path: 'private.webm', name: 'private.webm' }
  const note = videoContext([clip, other], 'Check cuts', 'one')
  const full = { ...clip, nativeTimeline: true }
  const guidance = videoContext([full, other], 'Inspect every frame', 'one')
  check('explicit native full review removes the old paging ban and explains how to recover sound',
    /next_cursor/.test(guidance) && guidance.includes('["audio"]') && !/Do not page|watch it end to end at full speed/i.test(guidance))
  check('a quick review never silently arms the full timeline', !note.includes('Full timeline + sound was selected') && !timelinePaths([clip], 'every frame', 'one'))
  check('a visible full-review suggestion follows the actual words, including negation',
    ['every frame', 'full timeline', 'watch it end-to-end', 'continuous audiovisual playback'].every(requestsTimeline) &&
    !['do not watch the whole clip', 'just a summary', 'review the intro', 'no upload, inspect every frame'].some(requestsTimeline))
  same('scope filters out the other file', timelinePaths([full, { ...other, nativeTimeline: true }], 'review', 'one'), [clip.path])
  check('neither changing accounts nor local-only instructions can arm the review',
    !timelinePaths([full], 'Review', 'two') && !timelinePaths([full], 'Keep the clip on this computer', 'one'))
  const facts = timelineFacts(JSON.stringify({ format: { duration: '93.387800' }, streams: [
    { codec_type: 'video', duration: '93.266667', avg_frame_rate: '30/1', nb_frames: '2798' },
    { codec_type: 'audio', duration: '93.387800' },
  ] }))
  check('the planner preserves the final audio tail', facts?.videoEnd === 93.266667 && facts.audioEnd === 93.3878 && facts.frames === 2798 && facts.fps === 30)
  check('a full review gets enough room for a 12-frame service and remains bounded', !!facts && timelineBudget(facts) >= 238 &&
    timelineBudget({ ...facts, frames: 99999999 }) === 2048 && !timelineFacts('bad input'))
  // ---- t182: where playable sound ends, from the last audio packets, not a header that counts AAC priming ----
  // The reported clip, as read-only ffprobe showed it (no user file here): H.264 1797 frames at 30 fps ending 59.9 s;
  // AAC 44.1 kHz whose header says 2644866 samples (59.974286 s) but whose first packet is at -5058 (5058 skip
  // samples) and whose last packet is pts 2638910 + 898, ending at 2639808 / 44100 = 59.85959184 s.
  const userHeader = JSON.stringify({ format: { duration: '59.974286' }, streams: [
    { codec_type: 'video', avg_frame_rate: '30/1', r_frame_rate: '30/1', nb_frames: '1797', start_time: '0.000000', duration: '59.900000' },
    { codec_type: 'audio', start_time: '0.000000', duration: '59.974286' },
  ] })
  const aac = (fromPts: number, lastPts: number, lastDuration: number, extra: object[] = []) => {
    const packets: object[] = []
    for (let pts = fromPts; pts < lastPts; pts += 2048) packets.push({ pts, duration: 2048 })
    packets.push({ pts: lastPts, duration: lastDuration }, ...extra)
    return JSON.stringify({ streams: [{ time_base: '1/44100' }], packets })
  }
  // ffprobe seeks to a packet at or before 55.974 s, then reads to the end of the stream.
  const seek = Math.floor((59.974286 - TAIL_SECONDS) * 44100 / 2048) * 2048 - 3010
  const measured = audioTailEnd(aac(seek, 2638910, 898), { from: 59.974286 - TAIL_SECONDS, header: 59.974286 })
  const fixed = timelineFacts(userHeader, measured)
  same('the reported clip: sound ends at its last packet (59.86 s), the plan runs to the picture end (59.9 s), not 59.974 s',
    [measured, fixed?.audioEnd, fixed?.duration, fixed?.videoEnd, fixed?.frames], [59.859592, 59.859592, 59.9, 59.9, 1797])
  check('priming is not subtracted again: the packet times already place it before 0', measured !== undefined && Math.abs(measured - 2639808 / 44100) < 1e-6 && Math.abs(measured - (59.974286 - 5058 / 44100)) < 1e-5)
  same('without a tail read the header keeps its full precision', [timelineFacts(userHeader)?.audioEnd, timelineFacts(userHeader)?.duration], [59.974286, 59.974286])
  const legit = audioTailEnd(aac(seek, 2642818, 2048), { from: 59.974286 - TAIL_SECONDS, header: 59.974286 })
  same('a track whose packets really run to 59.974286 s keeps its trailing sound', [legit, timelineFacts(userHeader, legit)?.audioEnd, timelineFacts(userHeader, legit)?.duration], [59.974286, 59.974286, 59.974286])
  const synthHeader = JSON.stringify({ format: { duration: '3.000000' }, streams: [
    { codec_type: 'video', avg_frame_rate: '30/1', nb_frames: '90', start_time: '0.000000', duration: '3.000000' },
    { codec_type: 'audio', start_time: '0.000000', duration: '3.000000' },
  ] })
  const normal = audioTailEnd(aac(44032, 132096, 204), { from: 1, header: 3 })
  const padded = (discard: number, rate?: string) => JSON.stringify({
    streams: [{ time_base: '1/48000', sample_rate: rate }],
    packets: [{ pts: 191488, duration: 1024, side_data_list: [{ discard_padding: discard }] }],
  })
  same('skip explicit AAC end padding while preserving actual audio after the last picture', [
    audioTailEnd(padded(512, '48000'), { from: 0, header: 4 }),
    audioTailEnd(padded(0, '48000'), { from: 0, header: 4 }),
    audioTailEnd(padded(512), { from: 0, header: 4 }),
    audioTailEnd(padded(1025, '48000'), { from: 0, header: 4 }),
  ], [4, 4.010667, undefined, undefined])
  const mixedTail = (last: object) => audioTailEnd(JSON.stringify({
    streams: [{ time_base: '1/48000', sample_rate: '48000' }],
    packets: [{ pts: 46080, duration: 1024 }, last],
  }), { from: 0, header: 1 })
  const unplaced = mixedTail({ pts: 47104, duration: 'N/A' })
  same('an unreadable packet must not make the preceding packet look like the verified end', [
    unplaced, mixedTail({ pts: 47104, duration: 0 }), mixedTail({ pts: 'N/A', duration: 1024 }),
    mixedTail({ pts: 47104, duration: 1024, side_data_list: [{ discard_padding: 128 }] }),
    timelineFacts(JSON.stringify({ streams: [{ codec_type: 'video', duration: 1 }, { codec_type: 'audio', duration: 1 }] }), unplaced)?.audioEnd,
  ], [undefined, undefined, undefined, 1, 1])
  same('normal AAC whose header is already right is unchanged (ffmpeg-made, 132300 samples)', [normal, timelineFacts(synthHeader, normal)?.audioEnd, timelineFacts(synthHeader, normal)?.duration], [3, 3, 3])
  const gone = audioTailEnd(aac(seek, 2580000, 2048), { from: 59.974286 - TAIL_SECONDS, header: 59.974286 })
  same('a genuinely missing tail (last packet at 58.55 s) is the end that is real', [gone, timelineFacts(userHeader, gone)?.audioEnd, timelineFacts(userHeader, gone)?.duration], [58.549841, 58.549841, 59.9])
  const offsetHeader = JSON.stringify({ format: { duration: '12.000000' }, streams: [
    { codec_type: 'video', avg_frame_rate: '25/1', start_time: '2.000000', duration: '10.000000' },
    { codec_type: 'audio', start_time: '2.000000', duration: '10.000000' },
  ] })
  const offset = audioTailEnd(aac(352800, 528112, 1088), { from: 8, header: 12 })
  same('a positive start offset is kept: times stay on the recording’s clock', [offset, timelineFacts(offsetHeader, offset)?.audioEnd], [12, 12])
  check('a measured end is ignored when the file has no audio stream', timelineFacts(JSON.stringify({ format: { duration: '5' }, streams: [{ codec_type: 'video', duration: '5', avg_frame_rate: '30/1' }] }), 4.2)?.audioEnd === undefined)
  const from = { from: 55.974286, header: 59.974286 }
  same('untrusted or partial reads never shrink a recording: bad JSON, no time base, no packets, a read cut at the packet limit, no times, a read that never reached the tail, an end far past the header',
    [audioTailEnd('not json', from), audioTailEnd(JSON.stringify({ streams: [{}], packets: [{ pts: 1, duration: 1 }] }), from),
      audioTailEnd(JSON.stringify({ streams: [{ time_base: '1/44100' }], packets: [] }), from),
      audioTailEnd(aac(0, (TAIL_PACKETS + 5) * 2048, 2048), { ...from, from: 0 }),
      audioTailEnd(JSON.stringify({ streams: [{ time_base: '1/44100' }], packets: [{ pts: 'N/A', duration: 1024 }] }), from),
      audioTailEnd(aac(0, 441000, 1024), from),
      audioTailEnd(aac(seek, 44100 * 70, 1024), from)],
    [undefined, undefined, undefined, undefined, undefined, undefined, undefined])
  // A real file made here: ffprobe's header and the tail read agree on normal AAC, and the probe stays bounded.
  const ffmpeg = findTool('ffmpeg')
  if (ffmpeg && findTool('ffprobe')) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-t182-'))
    try {
      const made = path.join(dir, 'tone.mp4')
      execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=3',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', made], { windowsHide: true, timeout: 20000 })
      const t0 = performance.now()
      const real = await probeTimeline(made, new AbortController().signal)
      const ms = performance.now() - t0
      check('a 3 s AAC file made here: sound ends at 3 s, the plan is 3 s, in a bounded time', !!real && Math.abs((real.audioEnd ?? 0) - 3) < 0.03 && Math.abs(real.duration - 3) < 0.05 && real.hasAudio && ms < 5000, `${JSON.stringify(real)} ${ms.toFixed(0)} ms`)
      const stopped = new AbortController()
      stopped.abort()
      check('an aborted probe reads nothing', (await probeTimeline(made, stopped.signal)) === undefined)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  } else check('a file made here (skipped: no ffmpeg on this computer)', true)
  const signal = new AbortController().signal
  const timeline = new NativeTimeline(async () => facts)
  const plan = await timeline.prepare([clip.path], signal)
  check('probe contributes only timing facts in the approved order', plan.includes('90 to 93.3878') && !plan.includes(clip.path))
  timeline.metadata({ path: clip.path }, [], { source_ref: 'private-reference' })
  const page = { source_ref: 'private-reference', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }
  const frame = { type: 'image', data: 'private-pixels' }
  const sound = { type: 'audio', data: 'private-sound' }
  const precise = (fallback: boolean) => timelineFacts(JSON.stringify({ format: { duration: '1.000023' }, streams: [
    { codec_type: 'video', start_time: 0, duration: 1, avg_frame_rate: '1/1', r_frame_rate: '1/1', nb_frames: 1 },
    { codec_type: 'audio', start_time: 0.25, duration: fallback ? undefined : '0.750023' },
  ] }), unplaced)
  for (const fallback of [false, true]) {
    const tail = new NativeTimeline(async () => precise(fallback))
    await tail.prepare([clip.path], signal)
    tail.metadata({ path: clip.path }, [], { source_ref: page.source_ref })
    tail.view({ ...page, end: 1, fps: 1 }, [
      { type: 'text', text: 'Frame at 0 seconds.' }, frame,
      { type: 'text', text: 'Audio [0.25s, 1s]' }, sound,
    ], {})
    const row = tail.receipt()!.review!.clips[0]
    same('a 23 microsecond audio tail stays open with ' + (fallback ? 'format fallback' : 'stream start and duration'),
      [row.state, row.picture.gap, row.sound.start, row.sound.end, row.sound.gap, resumePlan(row).needed],
      ['open', undefined, 0.25, 1.000023, [1, 1.000023], true])
  }
  check('both native modes request matching sound and pictures before making sync claims',
    [note, guidance].every(s => s.includes('["frames","audio"]') && s.includes('overlapping interval')))
  const sync = new NativeTimeline(async () => ({ duration: 59.974, videoEnd: 59.9, audioEnd: 59.974, frames: 1797, fps: 30, hasAudio: true }))
  await sync.prepare([clip.path], signal)
  sync.metadata({ path: clip.path }, [], { source_ref: page.source_ref })
  for (let i = 0; i < 6; i++) {
    const frames = Array.from({ length: 12 }, (_, j) =>
      [{ type: 'text', text: 'Frame at ' + ((i * 12 + j) / 30).toFixed(9) + ' seconds.' }, frame]).flat()
    sync.view({ ...page, cursor: i ? 'p' + i : undefined }, frames, { next_cursor: 'p' + (i + 1) })
  }
  const block = (t: number) => [{ type: 'text', text: 'Audio [' + t + '.000s, ' + (t + 10) + '.000s]' }, sound]
  sync.view({ ...page, modalities: ['audio'] }, [...block(0), ...block(20)], {})
  const partial = sync.receipt()?.text || ''
  check('72 labeled frames at 30 fps do not account for the whole requested 30 seconds',
    partial.includes('picture gap 2.4–59.9s') && partial.includes('latest picture label 2.367s'))
  check('sound after a missing middle block cannot fill the gap', partial.includes('audio gap 10–20s'))
  sync.view({ ...page, start: 10, end: 20, modalities: ['audio'] }, block(10), {})
  check('a closer listen resolves just the missing interval', sync.receipt()?.text.includes('audio gap 30–59.974s'))
  const trimmedSound = new NativeTimeline(async () => ({ duration: 30, fps: 30, hasAudio: true }))
  await trimmedSound.prepare([clip.path], signal)
  trimmedSound.metadata({ path: clip.path }, [], { source_ref: page.source_ref })
  const wrapped = [...block(0), block(10)[0], { type: 'audio', data: 'a…123 chars truncated…z' }, ...block(20)]
  trimmedSound.view({ ...page, modalities: ['audio'] }, [{ type: 'text', text: JSON.stringify({ content: wrapped }) }], {})
  check('a shortened activity record does not fabricate an audio gap', !trimmedSound.receipt()?.text.includes('audio gap'))
  same('a 12 frame result is a page', timeline.view(page, Array(12).fill(frame), { next_cursor: 'first' }), {})
  const warning = timeline.receipt()
  check('frames alone warn about pending sound and pages', warning?.level === 'warn' && /no sound returned/.test(warning.text) && /more pages pending/.test(warning.text))
  check('a partial page names the unfinished window, without revealing a cursor or claiming a playback time',
    !!warning?.text.includes('more pages pending for 0–30s') && !/private-|first|last watched/.test(warning.text))
  timeline.view({ ...page, cursor: 'first' }, [frame], {})
  for (const start of [0, 60, 90]) timeline.view({ ...page, modalities: ['audio'], start, end: Math.min(start + 30, 93.3878) }, [sound], {})
  const gap = timeline.receipt()?.text || ''
  check('a missing middle audio window is visible even with later sound', gap.includes('audio gap 30–60s') && !/private-|more pages pending/.test(gap))
  const extraPlan = await timeline.prepare([clip.path, 'steered-new.webm'], signal)
  check('a clip added mid-review keeps its place in both the plan and the receipt',
    extraPlan.includes('Clip 2 (seconds)') && !extraPlan.includes('Clip 1 (seconds)') &&
    (timeline.receipt()?.text || '').includes('Clip 2 · 0 frames'))
  const silent = new NativeTimeline(async () => facts && { ...facts, hasAudio: false })
  await silent.prepare([clip.path], signal)
  silent.metadata({ path: clip.path }, [], {})
  silent.view(page, [frame], undefined)
  check('no audio track is distinguished from missing sound', silent.receipt()?.text.includes('no audio track'))
  const multi = new NativeTimeline(async () => undefined)
  await multi.prepare(['a.mp4', 'b.webm'], signal)
  multi.metadata({ path: 'a.mp4' }, [], { source_ref: 'a' })
  multi.metadata({ path: 'b.webm' }, [], { source_ref: 'b' })
  multi.view({ ...page, source_ref: 'b' }, [frame, sound], {})
  multi.view({ ...page, source_ref: 'a' }, [frame], {})
  check('one clip cannot cover missing sound for another', /Clip 1 .*no sound returned\nClip 2 .*1 audio/.test(multi.receipt()?.text || ''))
  check('an unrelated source still uses the ordinary limit', !multi.view(page, [frame], {}))
  const ambiguous = new NativeTimeline(async () => undefined)
  await ambiguous.prepare(['first.mp4', 'second.mp4'], signal)
  ambiguous.metadata({ path: 'first.mp4' }, [], undefined)
  ambiguous.metadata({ path: 'second.mp4' }, [], undefined)
  check('two metadata results without source references cannot attribute sound to either file',
    !ambiguous.view(page, [sound], undefined) && !ambiguous.receipt()?.text.includes('1 audio'))
  const quick = new NativeTimeline(async () => undefined)
  await quick.prepare(['second.mp4'], signal)
  quick.metadata({ path: 'first.mp4' }, [], { source_ref: 'private-reference' })
  quick.metadata({ path: 'second.mp4' }, [], undefined)
  check('a known quick-review reference cannot take the timeline budget', !quick.view(page, [frame], undefined))
  const repeat = { ...page, source_ref: 'b', start: 30, end: 60, cursor: 'stuck' }
  check('an unchanged next cursor halts a full review', multi.view(repeat, [frame], { next_cursor: 'stuck' })?.stop?.includes('cursor'))
  const empty = [1, 2, 3].map(n => multi.view({ ...repeat, cursor: 'empty-' + n }, [{ type: 'text', text: 'metadata only' }], {}))
  check('empty replies cannot stay alive by changing cursors', empty[2]?.stop?.includes('no new video or audio'))
  const clipped = new NativeTimeline(async () => facts)
  await clipped.prepare([clip.path], signal)
  clipped.metadata({ path: clip.path }, [], { source_ref: page.source_ref })
  const short = (text: string) => [{ type: 'text', text }]
  const cut = '…2097152 chars truncated…'
  const unknown = short('{"content":[{"type":"image","data":"prefix' + cut + 'suffix')
  const calls = [1, 2, 3, 4].map(n => clipped.view({ ...page, cursor: 'unreadable-' + n }, unknown, {}))
  check('distinct pages with unreadable activity records are unknown, not empty', calls.every(c => c && !c.stop)
    && !!clipped.receipt()?.text.includes('picture count unknown · audio count unknown'))
  const replay = [1, 2, 3].map(() => clipped.view({ ...page, cursor: 'unreadable-4' }, unknown, {}))
  check('an unreadable activity record cannot replay a cursor forever', !!replay[2]?.stop)
  const h = JSON.stringify({ type: 'text', text: JSON.stringify({ window_seconds: [0, 30], frame_count: 12, next_cursor: 'next' }) })
  const broken = short('{"content":[' + h + ',{"type":"image","data":"prefix' + cut + 'bad-json')
  const first = clipped.view(page, broken, {})
  check('a cut through JSON still preserves an intact page header and its pending cursor', !!first && !first.stop &&
    !!clipped.receipt()?.text.includes('12 frames') && !!clipped.receipt()?.text.includes('more pages pending for 0–30s'))
  const labels = [{ type: 'text', text: 'Frame at 2.366666667 seconds.' }, frame,
    { type: 'text', text: 'Audio [20.000s, 30.000s]' }, sound, { type: 'text', text: 'Frame at 29.999 seconds.' }]
  clipped.view({ ...page, cursor: 'next' }, labels, { next_cursor: 'later' })
  const labeled = clipped.receipt()?.text || ''
  check('resume hints use labels paired with media, never an unpaired timestamp or a requested end',
    labeled.includes('latest picture label 2.367s') && labeled.includes('latest audio label ends at 30s') && !labeled.includes('29.999'))
  const loop = clipped.view({ ...page, cursor: 'later' }, broken, {})
  check('even a cut across JSON cannot disguise a repeated cursor', !!loop?.stop?.includes('cursor'))
  const denied = short('{"content":[' + h + ',{"type":"image","data":"prefix' + cut + 'suffix"}],"isError":true}')
  check('a shortened error is not progress', !clipped.view({ ...page, cursor: 'later' }, denied, {}))
  check('video: only the selected clip is authorized for native review', note.includes('get_metadata') && note.includes('harbor.mp4') && !note.includes('private.webm'))
  check('video: changing accounts drops permission', !videoContext([clip], '', 'other').includes('get_metadata'))
  check('video: local wording takes precedence', !videoContext([clip], 'Keep this offline', 'one').includes('get_metadata'))
  check('video: unsupported formats stay local', !videoContext([{ ...clip, path: 'demo.mov' }], '', 'one').includes('get_metadata'))
  same('video: no unrelated prompt cost', videoContext([{ ...clip, path: 'draft.md' }], 'hello'), '')
  same('video: count only returned media', videoReceipt([{ type: 'image', data: 'frame' }, { type: 'audio', data: '' }]), 'Received 1 frame')
  same('video: metadata is not audio', videoReceipt([{ type: 'text' }]), 'No frames or sound in this tool result.')
  same('video: sound can be returned separately', videoReceipt([{ type: 'audio', data: 'clip' }]), 'Received 1 audio clip')
  same('video: requests show ranges, without a source reference', describeTool('mcp__codex_apps__video_understanding_video_view', { start: 0, end: 5, source_ref: 'private', modalities: ['frames', 'audio'] }).target, '0s–5s · frames + audio')

  const { hub } = await c.freshHub('astra57')
  try {
    const a = hub.accounts.accounts.find(row => row.provider === 'chatgpt')!
    const models = hub.accounts.statuses.get(a.id)!.models
    const model = 'gpt-6.3-astra'
    check('provider advertises both modalities', videoModel(selectedModel(models, model)) && !videoModel(selectedModel(models, 'gpt-6-luna')))
    const account = hub.updateAccount(a.id, { model, effort: 'persistent' })
    const chat = hub.createChat({ cwd: c.work })
    await hub.setChatLead(chat.id, a.id)
    const s = hub['session'](chat, account)
    const spec = hub['runFor'](account, model, 'persistent')
    check('Persistent supported for named tasks', typeof spec !== 'string' && spec.run.effort === 'persistent' && spec.run.model === model)
    check('unsupported task effort refused', typeof hub['runFor'](account, 'gpt-6-luna', 'persistent') === 'string')
    hub.setUltra(chat.id, true)
    const runtime = hub.buildRuntime(s)
    const options = (runtime as unknown as { o: RuntimeOptions }).o
    const thread = threadOptions(options, 'ask')
    same('ChatGPT: new non-interactive and media sessions also carry the desktop history hint', thread.threadSource, 'chatgpt_hidden')
    same('Max preserves the selected model and native effort without changing access', [thread.model, thread.modelReasoningEffort, thread.sandboxMode], [model, 'persistent', 'read-only'])
    runtime.dispose()
    same('video: connector is disabled by default', codexConfig({}).apps, { connector_openai_video_tool: { enabled: false } })
    same('video: approval respects a disabled connector in user settings', codexConfig({}, true).apps, undefined)
    const human: TurnInput = { text: 'Check timing', nativeVideoFor: a.id, nativeSources, origin: { kind: 'human' } }
    check('video: disallow a peer, failover and automated checks', !allowNativeVideo(options, { ...human, origin: { kind: 'peer', name: 'Demo' } })
      && !allowNativeVideo(options, { ...human, nativeVideoFor: 'elsewhere' }) && !allowNativeVideo({ ...options, jsonOnly: true }, human))

    // A scripted SDK stream exercises the real event adapter and the transition back to a closed connector.
    const events: RuntimeEvent[] = []
    const requests: boolean[] = []
    const adapter = new CodexRuntime({ ...options, executable: 'nonexistent-demo-only', configDir: c.work,
      host: { ...options.host, emit: ev => events.push(ev) } })
    adapter['makeThread'] = (enabled = false) => {
      requests.push(enabled)
      const item = { type: 'mcp_tool_call', server: 'codex_apps', status: 'completed', arguments: { source_ref: 'secret-ref' } }
      return { runStreamed: async () => ({ events: [
        { type: 'item.completed', item: { ...item, id: 'details', tool: 'video_understanding_get_metadata', arguments: { path: clip.path }, result: { content: [{ type: 'text', text: 'secret-ref' }] } } },
        { type: 'item.completed', item: { ...item, id: 'clip', tool: 'video_understanding_video_view', result: { content: [{ type: 'image', data: 'raw-bytes' }] } } },
        { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } },
      ] }) } as unknown as ReturnType<CodexRuntime['makeThread']>
    }
    await adapter['run'](human)
    await adapter['run']({ text: 'Another message', origin: { kind: 'human' } })
    adapter.dispose()
    same('video: the next message closes access on the same runtime', requests, [true, false])
    check('video: counts reach activity without private references or bytes', events.some(ev => ev.type === 'tool-end' && ev.output === 'Received 1 frame') && !/secret-ref|raw-bytes/.test(JSON.stringify(events)))
    const inputs: Pending[] = []
    // A pending message may move to another lead. Positive review guidance is
    // added at dispatch, so verify what actually reaches the runtime.
    const delivered: TurnInput[] = []
    const build = hub.buildRuntime.bind(hub)
    const enqueue = s.enqueue.bind(s)
    hub.buildRuntime = () => ({
      send(input) { delivered.push(input) },
      async interrupt() {}, async setPermission() {}, dispose() {},
    })
    s.enqueue = p => {
      inputs.push(p)
      enqueue(p)
      s.emit({ type: 'turn-end', status: 'done', resultText: 'Fixture', durationMs: 1 })
    }
    hub.send({ chatId: chat.id, text: 'Check timing', mode: 'direct', to: a.id, attachments: [{ ...full, nativeVideoFor: a.id }] })
    same('full review scope travels alongside human approval', inputs[0]?.nativeTimeline, [clip.path])
    check('the native request reaches the selected provider', delivered[0]?.text.includes('get_metadata') && delivered[0].text.includes('Check timing') && inputs[0].run?.model === model && delivered[0].nativeVideoFor === a.id)
    same('the selected runtime receives the approved timeline paths', delivered[0]?.nativeTimeline, [clip.path])
    same('full review binds the sent bytes to this message', delivered[0]?.nativeSources, nativeSources)
    check('transferable message text cannot advertise old video permissions', !inputs[0].text.includes('get_metadata'))
    hub.send({ chatId: chat.id, text: 'Review offline', mode: 'direct', to: a.id, attachments: [{ ...full, nativeVideoFor: a.id }] })
    check('neither history nor offline prompts retain the full review grant', !inputs[1]?.nativeTimeline && !inputs[1]?.nativeSources?.length &&
      !delivered[1]?.nativeSources?.length && !s.items.some(i => i.kind === 'user' && (i.attachments?.some(f => f.nativeTimeline) || JSON.stringify(i).includes(id))))
    check('offline requests cannot arm the connector even if a checkbox was selected', !inputs[1]?.nativeVideoFor && !delivered[1]?.nativeVideoFor && !delivered[1]?.nativeTimeline && delivered[1]?.text.includes('Do not upload any clips'))
    check('a transcript retry cannot inherit review approval', !s.items.some(i => i.kind === 'user' && i.attachments?.some(f => f.nativeVideoFor)))
    check('video review guidance reaches the provider', delivered[0]?.text.includes('Rank fixes') && delivered[0]?.text.includes('timestamps'))
    s.recycle()
    hub.buildRuntime = build
    s.enqueue = p => { inputs.push(p) }
    hub.send({ chatId: chat.id, text: 'Make a 30 second launch video', to: a.id })
    check('film production guidance reaches Auto without modifying user words', inputs[2]?.text.includes('actually render') && inputs[2].text.endsWith('Make a 30 second launch video'))
    hub.updateAccount(a.id, { model: 'gpt-6-luna' })
    hub.send({ chatId: chat.id, text: 'Check motion', mode: 'direct', to: a.id, attachments: [{ ...clip, nativeVideoFor: a.id, nativeVideoModel: model }] })
    check('a one-message review uses the chosen compatible model without changing account defaults',
      inputs[3]?.run?.model === model && inputs[3].nativeVideoFor === a.id && hub.accounts.get(a.id)?.model === 'gpt-6-luna')
    hub.send({ chatId: chat.id, text: 'Check motion', mode: 'direct', to: a.id, attachments: [{ ...clip, nativeVideoFor: a.id, nativeVideoModel: 'missing' }] })
    check('a stale reviewer fails closed and never stores a model grant', !inputs[4]?.nativeVideoFor &&
      !inputs[4]?.nativeVideoNote && !inputs[4]?.text.includes('get_metadata') && !s.items.some(i => i.kind === 'user' && i.attachments?.some(f => f.nativeVideoModel)))
    same('an unsupported model keeps the preference dormant', hub.accounts.get(a.id)?.effort, 'persistent')
    const inactive = hub.buildRuntime(s)
    const opts = (inactive as unknown as { o: RuntimeOptions }).o
    same('unsupported model uses its own effort under Max', [opts.model, opts.effort], ['gpt-6-luna', undefined])
    inactive.dispose()
    let refused = false
    try { hub.updateAccount(a.id, { effort: 'persistent' }) } catch { refused = true }
    check('an unsupported account setting is rejected', refused)
    hub.updateAccount(a.id, { model })
    const restored = hub.buildRuntime(s)
    const original = (restored as unknown as { o: RuntimeOptions }).o
    same('returning to Astra restores Persistent under Max', [original.model, original.effort], [model, 'persistent'])
    restored.dispose()
  } finally { await hub.dispose() }
}
