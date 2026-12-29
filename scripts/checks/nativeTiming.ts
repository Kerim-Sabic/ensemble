// Synthetic source clocks and tool responses only. No account, network or playback.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { findTool, presentationIntervals, probeTimeline, timelineFacts, type TimelineFacts } from '../../src/main/film-scan'
import { NativeTimeline } from '../../src/main/providers/video-timeline'
import { rangeSummary, type MediaSpan } from '../../src/shared/media-intervals'
import { restartWindows, resumePlan, reviewProgress, unconfirmedWindows, type ClipEarlier } from '../../src/shared/review-progress'
import { clipWork } from '../../src/shared/review-estimate'
import type { Ctx } from './ctx'

const signal = new AbortController().signal
const file = 'clock-test.mp4'
const ref = 'private-reference'
const args = { source_ref: ref, start: 0, end: 1, modalities: ['frames', 'audio'] }
const pictures = (...times: number[]) => times.flatMap(t => [
  { type: 'text', text: 'Frame at ' + t + ' seconds.' }, { type: 'image', data: 'pixels' },
])
const audio = (a: number, b: number) => [
  { type: 'text', text: 'Audio [' + a + 's, ' + b + 's]' }, { type: 'audio', data: 'samples' },
]
const packets = (...times: number[]) => JSON.stringify({ packets: times.map(pts_time => ({ pts_time })) })
const header = (sound = 0, rate = '4/1') => timelineFacts(JSON.stringify({
  format: { duration: 1 },
  streams: [
    { codec_type: 'video', start_time: 0, duration: 1, avg_frame_rate: '4/1', r_frame_rate: rate, nb_frames: 4 },
    { codec_type: 'audio', start_time: sound, duration: 1 - sound },
  ],
}))!

export default async function nativeTiming(c: Ctx): Promise<void> {
  const { check, same } = c
  async function prepared(facts: TimelineFacts | undefined, earlier?: ClipEarlier) {
    const t = new NativeTimeline(async () => facts)
    const plan = await t.prepare([file], signal, [{ path: file, earlier }])
    t.metadata({ path: file }, [], { source_ref: ref })
    return { t, plan }
  }
  const read = (t: NativeTimeline) => reviewProgress(JSON.parse(JSON.stringify(t.receipt()!.review)))!.clips[0]
  const regular = pictures(0, 0.25, 0.5, 0.75)
  const varied = pictures(0, 0.1, 0.5, 0.75)
  const { t: control } = await prepared(header())
  control.view(args, [...regular, ...audio(0, 1)], {})
  same('constant rate control clears', read(control).state, 'clear')
  const missingRef = new NativeTimeline(async () => header())
  await missingRef.prepare([file], signal)
  missingRef.metadata({ path: file }, [], {})
  missingRef.view(args, [...regular, ...audio(0, 1)], {})
  same('a reference from an earlier clip cannot fill a missing metadata reference', read(missingRef).state, 'empty')
  const { t: conflict } = await prepared({ ...header(), hasAudio: false, audioEnd: undefined })
  conflict.view(args, [...regular, ...audio(0, 1)], {})
  same('contradictory returned audio on a silent source stays unresolved', read(conflict).state, 'open')
  const { t: missing } = await prepared(header())
  missing.view(args, [...pictures(0, 0.25, 0.75), ...audio(0, 1)], {})
  same('a real missing constant-rate frame remains open', [read(missing).state, read(missing).picture.gap], ['open', [0.5, 0.75]])

  const raw = header(0.25, '20/1')
  const presentation = presentationIntervals(packets(0, 0.5, 0.1, 0.75), raw)
  same('presentation order and variable holds come from the file', presentation, [[0, 0.1], [0.1, 0.5], [0.5, 0.75], [0.75, 1]])
  const preciseEnd = presentationIntervals(JSON.stringify({ packets: [
    { pts_time: 0 }, { pts_time: 0.1 }, { pts_time: 0.5 }, { pts_time: 0.973242, duration_time: 0.05 },
  ] }), { ...raw, duration: 1.023, videoEnd: 1.023 })
  same('the last packet retains precision beyond the rounded header', preciseEnd?.at(-1), [0.973242, 1.023242])
  check('partial, duplicate, unreadable or invalid indexes cannot imply a hold',
    [packets(0, 0.1, 0.5), packets(0, 0.1, 0.1, 0.75), packets(0, 0.1, 0.5, 1.1), 'bad json'].every(j => !presentationIntervals(j, raw)))
  const facts = { ...raw, presentation, pictureTimingUncertain: undefined }
  const { t: complete, plan } = await prepared(facts)
  complete.view(args, [...varied, ...audio(0.25, 1)], {})
  const clip = read(complete)
  same('all four variable frames and the actual delayed track leave no phantom restart',
    [clip.state, clip.picture.gap, clip.sound.gap, clip.sound.start, resumePlan(clip).needed], ['clear', undefined, undefined, 0.25, false])
  same('requested and delivered are per stream on the original clock',
    [clip.picture.requested, clip.picture.delivered, clip.sound.requested, clip.sound.delivered],
    [[[0, 1]], [[0, 1]], [[0, 1]], [[0.25, 1]]])
  check('no source index, pixels, sound, handle or path in the prompt or checkpoint',
    !/presentation|pixels|samples|private-reference|clock-test/.test(plan + JSON.stringify(clip)))
  const { t: skipped } = await prepared(facts)
  skipped.view(args, [...pictures(0, 0.5, 0.75), ...audio(0, 1)], {})
  same('a missing held frame stays missing even when later pictures and padded sound arrive',
    [read(skipped).picture.gap, read(skipped).sound.gap, read(skipped).picture.delivered], [[0.1, 0.5], undefined, [[0, 0.1], [0.5, 1]]])
  const { t: held } = await prepared({ duration: 36, frames: 3, hasAudio: false, fps: 1, videoEnd: 36,
    presentation: [[0, 20], [20, 35], [35, 36]] })
  held.view({ ...args, end: 30, modalities: ['frames'] }, pictures(0, 20), {})
  same('a matched picture held across the page boundary is one frame with a known display time',
    [read(held).picture.requested, read(held).picture.delivered, unconfirmedWindows(read(held), 'picture')], [[[0, 30]], [[0, 35]], [[35, 36]]])
  held.view({ ...args, start: 30, end: 36, modalities: ['frames'] }, pictures(35), {})
  same('the next window can complete the hold without a phantom gap at the join', read(held).state, 'clear')
  const { t: ambiguous } = await prepared({ ...facts, presentation: presentationIntervals(packets(0, 0.0998, 0.1002, 0.75), facts) })
  ambiguous.view(args, [...pictures(0, 0.1, 0.75), ...audio(0.25, 1)], {})
  same('an ambiguous rounded label cannot pick one of two nearby source pictures',
    [read(ambiguous).picture.delivered, read(ambiguous).state], [[[0, 0.0998], [0.75, 1]], 'open'])
  const fast = { ...facts, presentation: presentationIntervals(packets(0, 0.1, 0.1008, 0.9992), facts) }
  for (const [omitted, hole] of [[0.1, [0.1, 0.1008]], [0.9992, [0.9992, 1]]] as const) {
    const { t } = await prepared(fast)
    t.view(args, [...pictures(...[0, 0.1, 0.1008, 0.9992].filter(x => x !== omitted)), ...audio(0.25, 1)], {})
    const x = read(t)
    same('a missing source frame under 1 ms survives label tolerance and reload at ' + omitted,
      [x.picture.gap, unconfirmedWindows(x, 'picture'), resumePlan(x).needed, restartWindows(x).picture.length], [hole, [hole], true, 1])
  }
  for (const timing of [raw, header()]) {
    const { t } = await prepared(timing)
    t.view(args, [...varied, ...audio(0, 1)], {})
    const result = read(t)
    same('without a reliable source clock uneven labels are uncertain, never a made-up gap',
      [result.state, result.picture.gap, result.picture.unconfirmedFrom, resumePlan(result).picture.why], ['open', undefined, 0, 'unconfirmed'])
  }

  const { t: offset } = await prepared({ ...header(0.25), videoStart: 0.25, frames: 3 })
  offset.view(args, [...pictures(0.5, 0.75), ...audio(0.5, 1)], {})
  const delayed = read(offset)
  same('a real hole starts at the playable origin and join overlap cannot reach into the lead-in',
    [delayed.picture.gap, delayed.sound.gap, resumePlan(delayed).picture.from, restartWindows(delayed).sound],
    [[0.25, 0.5], [0.25, 0.5], 0.25, [[0.25, 1]]])
  const { t: fill, plan: note } = await prepared(facts, { picture: 0.1, pictureAfter: [[0.5, 1]], sound: 0.5 })
  fill.view({ ...args, end: 0.5, modalities: ['frames'] }, pictures(0.1), {})
  fill.view({ ...args, start: 0.5, modalities: ['audio'] }, audio(0.5, 1), {})
  const filled = read(fill)
  same('resuming uses earlier evidence without attributing it to this reply',
    [filled.state, filled.picture.delivered, filled.sound.delivered, filled.sound.requested], ['clear', [[0.1, 0.5]], [[0.5, 1]], [[0.5, 1]]])
  check('restart advice respects the source clock', note.includes('sound: labels from 0.25 through 0.5, restart at 0.25'))
  const { t: staleProbe } = await prepared(undefined, { picture: 0.7, pictureStart: 0.4, pictureIndexed: true, soundStart: 0.25, sound: 0.5 })
  const prior = read(staleProbe)
  same('same-file earlier origins survive an unavailable second probe without a new return',
    [prior.picture.start, prior.picture.indexed, prior.sound.start, prior.sound.delivered, resumePlan(prior).sound.from],
    [0.4, true, 0.25, undefined, 0.25])
  const { t: tail } = await prepared(header(0.25))
  tail.view(args, [...regular, ...audio(0.25, 1 - 1 / 44100)], {})
  same('one missing sample at a delayed track end survives a round trip', read(tail).sound.gap, [0.999977, 1])
  same('estimates use actual playable durations', clipWork({ duration: 31, videoStart: 2, audioStart: 2, audioEnd: 31, fps: 4, hasAudio: true })?.sound, 1)

  const { t: failed } = await prepared(header())
  failed.failedRequest({ ...args, modalities: ['audio'] })
  failed.view({ ...args, start: 0.5, modalities: ['frames'] }, [], {})
  const f = read(failed)
  same('empty and failed requests stay separate from delivered media',
    [f.picture.requested, f.sound.requested, f.picture.delivered, f.sound.delivered, f.state], [[[0.5, 1]], [[0, 1]], undefined, undefined, 'empty'])
  const paused = failed.receipt('paused', 'OpenAI rate-limited 2 video calls in a row')!.review!
  same('safe stop reason persists', reviewProgress(paused)?.reason, 'quota')
  const hostile = { ...paused, reason: 'secret', clips: [{ ...f, picture: { count: 1, requested: [[0, 'secret']], delivered: [[1, 0]], start: -10 } }] }
  check('bad ranges and free text do not survive checkpoint reload', !/secret|delivered|start/.test(JSON.stringify(reviewProgress(hostile))))
  const many = rangeSummary(Array.from({ length: 40 }, (_, i): MediaSpan => [i, i + 0.5]))
  same('range lists are bounded without bridging omitted sections', [many.ranges?.length, many.more, many.ranges?.at(-1)], [24, true, [23, 23.5]])

  const ffmpeg = findTool('ffmpeg')
  if (ffmpeg && findTool('ffprobe')) {
    const dir = fs.mkdtempSync(path.join(c.dataDir, 'native-timing-'))
    const movie = path.join(dir, 'variable.mp4')
    const delayedMovie = path.join(dir, 'delayed.mov')
    const long = path.join(dir, 'long.mp4')
    const generate = (...args: string[]) => execFileSync(ffmpeg, ['-v', 'error', '-nostdin', '-n', ...args],
      { windowsHide: true, timeout: 10000 })
    try {
      generate('-f', 'lavfi', '-i', 'testsrc2=size=64x64:rate=20:duration=1',
        '-vf', "select='eq(n,0)+eq(n,2)+eq(n,10)+eq(n,15)+eq(n,19)'", '-fps_mode', 'vfr', '-c:v', 'mpeg4', '-bf', '0', movie)
      const local = await probeTimeline(movie, signal, true)
      same('bounded ffprobe on a genuine variable-rate MP4 preserves every hold', local?.presentation,
        [[0, 0.1], [0.1, 0.5], [0.5, 0.75], [0.75, 0.95], [0.95, 1]])
      check('header-only estimates never receive a packet table', !(await probeTimeline(movie, signal))?.presentation)
      generate('-i', movie, '-itsoffset', '0.25', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=1',
        '-c:v', 'copy', '-c:a', 'pcm_s16le', delayedMovie)
      const offsetTrack = await probeTimeline(delayedMovie, signal, true)
      same('a real delayed track preserves the playable origin and the separate audio tail',
        [offsetTrack?.audioStart, offsetTrack?.audioEnd, offsetTrack?.videoEnd, offsetTrack?.duration], [0.25, 1.25, 1, 1.25])
      generate('-f', 'lavfi', '-i', 'color=c=black:s=16x16:r=30:d=1100', '-threads', '1', '-c:v', 'mpeg4', '-bf', '0', long)
      const beyond = await probeTimeline(long, signal, true)
      const { t } = await prepared(beyond)
      t.view(args, pictures(0, 1 / 30, 2 / 30), {})
      same('an actual long constant-rate MP4 beyond the packet limit still advances from matched labels',
        [beyond?.frames, beyond?.presentation, read(t).picture.covered], [33000, undefined, 0.1])
    } finally {
      for (const file of [movie, delayedMovie, long]) if (fs.existsSync(file)) fs.unlinkSync(file)
      fs.rmdirSync(dir)
    }
  }
}
