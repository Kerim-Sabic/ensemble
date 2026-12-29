import type { Ctx } from './ctx'
import { CutInspections, openCut } from '../../src/main/studio-inspection'
import {
  decisionFor, frameIndex, frameStep, gaps, matchesPlayback, observe, readInspections, sameCut, sameRange, selectedFrames, tracks,
  uncovered, validRange, type Cut, type Inspection, type Observation, type Playback, type Range,
} from '../../src/renderer/src/components/studio/inspection'
import { playSelection, type SelectionResult } from '../../src/renderer/src/components/studio/play-selection'
import { readReview, writeReview } from '../../src/renderer/src/components/studio/review'

/** No real media, playback device, filesystem fixture, provider or global browser needed. */
class Player extends EventTarget {
  ownerDocument = Object.assign(new EventTarget(), {
    hidden: false, defaultView: { requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} },
  })
  duration = 2
  currentTime = 0
  paused = true
  muted = false
  volume = 1
  playbackRate = 1
  drops = 0
  seeking = false
  getVideoPlaybackQuality() { return { droppedVideoFrames: this.drops } }
  fire(name: string) { this.dispatchEvent(new Event(name)) }
  async play() { this.paused = false; this.fire('playing') }
  pause() { this.paused = true; this.fire('pause') }
}

export default async function studioInspection({ check, same }: Ctx): Promise<void> {
  const sha256 = 'a'.repeat(64), by = 'Sam'
  const frames: Range[] = [[0, .1], [.1, .5], [.5, .75], [.75, 1]]
  const span: Range = [0, 1.25]
  const cut: Cut = { ok: true, sha256, revision: 'v1', timing: {
    hasAudio: true, fps: 4, presentation: frames, videoEnd: 1, audioStart: .25, audioEnd: 1.25, duration: 1.25,
  } }
  same('select the held picture even inside a long frame', frames[frameIndex(frames, .42)], [.1, .5])
  same('a 10 ms selection includes the held source picture', selectedFrames(frames, [.42, .43]), { first: .1, count: 1 })
  same('exclude the frame starting exactly at out', selectedFrames(frames, [.42, .75]), { first: .1, count: 2 })
  same('no picture in an audio-only tail', selectedFrames(frames, [1, 1.25]), undefined)
  same('a frame boundary belongs to the new frame', frameIndex(frames, .5), 2)
  same('step to the interior of the actual adjacent frame', [frameStep(frames, .42, -1), frameStep(frames, .42, 1)], [.05, .625])
  same('step back after the video track to its last picture', frameStep(frames, 1.12, -1), .875)
  check('no guessed frame positions', frameStep([], .4, 1) === undefined && frameStep(frames, .95, 1) === undefined)
  check('reject crossed, negative, invalid and oversized windows', !validRange([1, 1], 2) && !validRange([1, .5], 2) &&
    !validRange([-1, 0], 2) && !validRange([0, NaN], 1) && !validRange([0, 3], 2))
  same('keep track starts and tails independent', tracks(cut.timing, 1.25), { picture: [0, 1], sound: [.25, 1.25], paired: [.25, 1] })
  same('out-of-order and overlapping checks retain gaps including final samples',
    uncovered([.25, 1.25], [[.8, 1.24998], [.25, .5], [.35, .6]]), [[.6, .8], [1.24998, 1.25]])

  const empty: Inspection = { sha256, observations: [] }
  const direct: Observation = { by, at: 12, span, picture: 'Hand raised', sound: 'Bell rang' }
  const playback: Playback = { sha256, by, at: 11, span, stoppedAt: 1.25, rate: 1, muted: false, dropped: 0 }
  const paired: Observation = { ...direct, paired: { cue: 'Bell just after hand went up', playback } }
  const decision = { by, at: 13, verdict: 'accept' as const, reason: 'The cue lands clearly' }
  check('technical inspection alone cannot create editorial acceptance', !decisionFor({ ...empty, decision }, cut, 1.25))
  check('refuse an anonymous review', !observe(empty, { ...direct, by: ' ' }, cut, 1.25))
  check('paired evidence needs direct observations and an explicit cue', !observe(empty, { ...paired, sound: '' }, cut, 1.25) &&
    !observe(empty, { ...paired, paired: { cue: ' ', playback } }, cut, 1.25))
  check('a changed reviewer, range or cut cannot reuse a playback receipt', !matchesPlayback(playback, sha256, span, 'Jo') &&
    !matchesPlayback(playback, sha256, [0, 1], by) && !matchesPlayback(playback, 'b'.repeat(64), span, by) && !sameRange([0, 1], span))
  check('no pairing with a muted or corrupted receipt', !matchesPlayback({ ...playback, muted: true } as unknown as Playback, sha256, span, by) &&
    !matchesPlayback({ ...playback, stoppedAt: 1.2 }, sha256, span, by) &&
    !matchesPlayback({ ...playback, dropped: 1 } as unknown as Playback, sha256, span, by))
  const separate = observe(empty, direct, cut, 1.25)!
  same('separate passes leave sync open', gaps(separate, by, cut, 1.25), { picture: [], sound: [], paired: [[.25, 1]], complete: false })
  check('cannot approve with incomplete sync', !decisionFor({ ...separate, decision }, cut, 1.25))
  const full = observe(empty, paired, cut, 1.25)!
  check('coverage never generates a verdict', gaps(full, by, cut, 1.25).complete && !decisionFor(full, cut, 1.25))
  check('do not pool evidence from different people', !gaps(full, 'Jo', cut, 1.25).complete)
  const accepted: Inspection = { ...full, decision }
  const notes = { cues: [{ at: .2, note: 'Keep this' }], draft: null, editing: null }
  const stored = JSON.stringify({ ...JSON.parse(writeReview(notes)), inspections: [accepted] })
  same('restore original notes', readReview(stored), notes)
  same('restore a verified decision only for this cut', decisionFor(readInspections(stored)[0], cut, 1.25), decision)
  for (const changed of [
    { ...cut, sha256: 'b'.repeat(64) }, { ...cut, timing: undefined },
    { ...cut, timing: { ...cut.timing!, hasAudio: false } },
    { ...cut, timing: { ...cut.timing!, audioStart: 1.1 } },
    { ...cut, timing: { ...cut.timing!, audioEnd: 1.3 } },
  ]) check('restore rejects stale or conflicting evidence', !decisionFor(accepted, changed, 1.25))
  const silent = { ...cut, timing: { ...cut.timing!, hasAudio: false } }
  check('missing track cannot be heard', !observe(empty, direct, silent, 1.25))
  check('a picture-only review can be explicit for a silent movie', !!decisionFor({ ...empty, observations: [{ ...direct, sound: '' }], decision }, silent, 1.25))
  check('new observation reopens acceptance', !observe(accepted, direct, cut, 1.25)?.decision)
  same('an incomplete cut can require changes', decisionFor({ ...empty, decision: { ...decision, verdict: 'needs changes' } }, cut, 1.25)?.verdict, 'needs changes')
  check('same-name replacement, unreadable file and changed handle fail revalidation',
    !sameCut(cut, { ...cut, sha256: 'c'.repeat(64) }) && !sameCut(cut, { ok: false, error: 'missing' }) &&
    !sameCut(cut, { ...cut, revision: 'v2' }) && sameCut(cut, cut))
  same('ignore damaged stored reviews', readInspections('{'), [])
  same('preserve legacy Studio data', readInspections(writeReview(notes)), [])

  function pass(change: (p: Player) => void, reviewer = by) {
    const p = new Player()
    let result: SelectionResult | undefined
    const cancel = playSelection(p as unknown as HTMLVideoElement, sha256, [.25, .75], reviewer, r => { result = r })
    check('starts at selection in point', p.currentTime === .25 && !p.paused)
    change(p)
    p.currentTime = .75
    p.fire('timeupdate')
    check('stops at out point or earlier', p.paused)
    cancel()
    return result?.playback
  }
  check('completed selection yields a technical receipt', matchesPlayback(pass(() => {}), sha256, [.25, .75], by))
  check('anonymous playback supplies no paired proof', !pass(() => {}, ''))
  const pending = new Player()
  pending.seeking = true
  pending.currentTime = 1.25
  let late: SelectionResult | undefined
  const abort = playSelection(pending as unknown as HTMLVideoElement, sha256, [.25, .75], by, r => { late = r })
  check('a pending playhead restore cannot start or retarget the selection', pending.paused && pending.currentTime === 1.25)
  pending.seeking = false
  pending.fire('seeked')
  check('start at the selected in point after the restore lands', !pending.paused && pending.currentTime === .25)
  abort()
  pending.fire('seeked')
  check('a late seek cannot resume a cancelled selection', pending.paused && !late)
  const interruptions: ((p: Player) => void)[] = [
    p => { p.muted = true; p.fire('volumechange') }, p => { p.volume = 0 }, p => { p.playbackRate = .5 },
    p => p.fire('seeking'), p => p.pause(), p => { p.drops++ }, p => { p.fire('waiting'); p.fire('playing') },
    p => { p.ownerDocument.hidden = true; p.ownerDocument.dispatchEvent(new Event('visibilitychange')) },
  ]
  for (const interrupt of interruptions) check('interrupted or inaudible playback never credits sync', !pass(interrupt))
  const jobs = new CutInspections()
  for (const path of ['https://example.com/cut.mp4', '//host/share/cut.mp4', 'cut.mp4', 'file:///cut.mp4', '/list.m3u8']) {
    check('reject nonlocal or invalid input before probing', !(await jobs.start(path, 'fixture')).ok && !(await openCut(path, sha256)))
  }
}
