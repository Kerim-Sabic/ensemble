// Scripted pages for 16 clips, timed at 30 fps with 10 s audio blocks. No files opened or provider calls.
import { NativeTimeline } from '../../src/main/providers/video-timeline'
type Block = { type: string; data?: string; text?: string }
const signal = new AbortController().signal
const frame = { type: 'image', data: 'x' }
const sound = { type: 'audio', data: 'x' }
const labelled = (from: number, n: number): Block[] => Array.from({ length: n }, (_, j) => [{ type: 'text', text: `Frame at ${((from + j) / 30).toFixed(9)} seconds.` }, frame]).flat()
const block = (t: number, len = 10): Block[] => [{ type: 'text', text: `Audio [${t.toFixed(3)}s, ${(t + len).toFixed(3)}s]` }, sound]
const facts = (i: number) => i === 3 ? { duration: 42.5, fps: 30, frames: 1275, hasAudio: false }
  : i === 5 ? { duration: 60, fps: 30, frames: 1800, audioEnd: 20, hasAudio: true }
  : { duration: 59.974, videoEnd: 59.9, audioEnd: 59.974, frames: 1797, fps: 30, hasAudio: true }
export async function fixture() {
  const t = new NativeTimeline(async (f) => facts(Number(/take-(\d+)/.exec(f)![1]) - 1))
  const names = Array.from({ length: 16 }, (_, i) => `take-${i + 1}.mp4`)
  await t.prepare(names, signal)
  names.forEach((f, i) => t.metadata({ path: f }, [], { source_ref: `r${i}` }))
  const view = (i: number, start: number, end: number, parts: Block[], next?: string, modalities = ['frames', 'audio']) =>
    t.view({ source_ref: `r${i}`, start, end, fps: 30, modalities }, parts, next ? { next_cursor: next } : {})
  const full = (i: number) => {
    view(i, 0, 30, [...labelled(0, 900), ...block(0), ...block(10), ...block(20)])
    view(i, 30, 59.974, [...labelled(900, 897), ...block(30), ...block(40), ...block(50, 9.974)])
  }
  // Clips 1 and 2 came back in full.
  for (const i of [0, 1]) full(i)
  // Clip 3: the 7.0.8 case. 72 frames through 2.367 s with pages to come, sound through 30 s.
  for (let p = 0; p < 6; p++) t.view({ source_ref: 'r2', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'], cursor: p ? `c${p}` : undefined }, labelled(p * 12, 12), { next_cursor: `c${p + 1}` })
  view(2, 0, 30, [...block(0), ...block(10), ...block(20)], undefined, ['audio'])
  // Clip 4 has no audio track; half its pictures came back.
  view(3, 0, 30, labelled(0, 900))
  // Clip 5 in full; clip 6's sound track ends at 20 s.
  full(4)
  view(5, 0, 30, [...labelled(0, 900), ...block(0), ...block(10)])
  // Clips 7 to 9 in full, 10 stopped in its second window, 11 to 16 never opened.
  for (const i of [6, 7, 8]) full(i)
  view(9, 0, 30, [...labelled(0, 900), ...block(0), ...block(10), ...block(20)])
  view(9, 30, 59.974, [...labelled(900, 300), ...block(30)], 'c10')
  const receipt = t.receipt('stopped')!
  return { text: receipt.text, level: receipt.level, review: receipt.review }
}
