// Stress the native delivery ledger with three hours of synthetic, labelled pages.
// There is no media service. Page counts are workload units, not a provider promise.
import assert from 'node:assert/strict'
import path from 'node:path'
import { NativeTimeline } from '../../src/main/providers/video-timeline'
import { clipEarlier, coveredThrough, resumePlan, reviewProgress, type ClipEarlier, type ClipProgress } from '../../src/shared/review-progress'

const formatted = process.argv.includes('--line')
const fps = 30
const seconds = 10800
const frameCount = seconds * fps
const framesPerPage = 12
const facts = { duration: seconds, frames: frameCount, videoEnd: seconds, audioEnd: seconds, fps, hasAudio: true }
const file = path.resolve('synthetic-only.mp4')
const signal = new AbortController().signal
let carried: ClipEarlier | undefined
let start = 0
let turns = 0
let calls = 0
let returned = 0
let sentAudio = 0
let maxCheckpointBytes = 0
let repeatJoins = 0
const checkpoints: ClipProgress[] = []
const tick = performance.now()
while (true) {
  assert.ok(++turns < 32, 'lack of progress across bounded turns')
  // A fresh adapter with no session handle, cursor or web access on each simulated restart.
  const timeline = new NativeTimeline(async () => facts)
  await timeline.prepare([file], signal, [{ path: file, earlier: carried }])
  timeline.metadata({ path: file }, [], { source_ref: 'local-only-' + turns })
  let index = Math.round(start * fps)
  assert.ok(index <= returned && returned - index <= 18)
  repeatJoins += returned - index
  let cut = false
  while (index < frameCount && !cut) {
    const base = index
    const end = Math.min(base + 30 * fps, frameCount)
    let cursor: string | undefined
    while (index < end) {
      const parts: Array<{ type: string; text?: string; data?: string }> = []
      if (index === base) {
        parts.push({ type: 'text', text: 'Audio [' + base / fps + 's, ' + end / fps + 's]' }, { type: 'audio', data: 'synthetic' })
        assert.ok(base <= sentAudio, 'dropped a sound interval')
        sentAudio = Math.max(end, sentAudio)
      }
      for (let j = 0; j < framesPerPage && index < end; ++j, ++index) {
        parts.push({ type: 'text', text: 'Frame at ' + (index / fps).toFixed(9) + ' seconds.' }, { type: 'image', data: 'synthetic' })
      }
      const next = index < end ? 'private-page-' + index : undefined
      // Some adapters deliver a cursor in a final text block. Exercise the cost
      // of a metadata scan separately from direct structured output.
      if (formatted && next) parts.push({ type: 'text', text: JSON.stringify({ next_cursor: next }) })
      ++calls
      const res = timeline.view({
        source_ref: 'local-only-' + turns, start: base / fps, end: end / fps, cursor, fps, modalities: ['frames','audio'],
      }, parts, formatted ? {} : { next_cursor: next })
      assert.ok(res)
      cursor = next
      if (res.stop) {
        assert.match(res.stop, /page limit/)
        cut = true
        break
      }
    }
  }
  returned = index
  const raw = JSON.stringify(timeline.receipt(cut ? 'paused' : 'done')!.review)
  assert.doesNotMatch(raw, /private-page|local-only|synthetic|\.mp4|cursor|source_ref/i)
  const clip = reviewProgress(JSON.parse(raw))!.clips[0]
  checkpoints.push(clip)
  maxCheckpointBytes = Math.max(maxCheckpointBytes, Buffer.byteLength(raw))
  const pic = coveredThrough(clip, 'picture')
  const audio = coveredThrough(clip, 'sound')
  assert.ok(Math.abs(pic * fps - index) < 0.032, 'invalid picture prefix')
  assert.ok(Math.abs(audio * fps - sentAudio) < 0.032, 'invalid sound prefix')
  const next = resumePlan(clip)
  if (!cut) {
    assert.equal(next.needed, false)
    assert.equal(index, frameCount)
    assert.equal(sentAudio, frameCount)
    break
  }
  assert.ok(next.needed && next.picture.from !== undefined && next.picture.from > start)
  start = next.picture.from
  carried = clipEarlier({ picture: pic, sound: audio })
}
const batch = Array.from({ length: 16 }, (_, i) => ({ ...checkpoints[i % checkpoints.length], n: i + 1,
  source: { id: i.toString(16).padStart(32, '0'), item: 'opaque-demo-id', index: i } }))
const json = JSON.stringify({ v: 1, ended: 'paused', clips: batch })
assert.equal(reviewProgress(JSON.parse(json))?.clips.length, 16)
const ms = performance.now() - tick
console.log(JSON.stringify({ format: formatted ? 'text' : 'structured', frameCount, seconds, framesPerPage, calls, turns, repeatJoins,
  maxCheckpointBytes, serialized16: Buffer.byteLength(json), ms: +ms.toFixed(2) }))
