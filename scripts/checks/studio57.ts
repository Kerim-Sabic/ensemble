import type { Ctx } from './ctx'
import { markerWindow, readReview, reviewKey, reviewPaths, revisionBrief, timecode, writeReview } from '../../src/renderer/src/components/studio/review'

export default async function studio57({ check, same }: Ctx): Promise<void> {
  same('carry milliseconds across minutes and hours', [59.9999, 3601.02, -1, NaN].map(timecode),
    ['01:00.000', '01:00:01.020', '00:00.000', '00:00.000'])
  same('loop stays inside the clip', [markerWindow(0, 2), markerWindow(1, 1), markerWindow(7, 20)],
    [[0, 1.5], [0, 1], [5.5, 8.5]])
  const a = { at: 1, note: 'Hold the title' }
  const b = { at: 3, note: 'Cut to the dashboard' }
  const draft = { at: 3, note: 'Cut to the chart' }
  const recovered = readReview(writeReview({ cues: [b, a], draft, editing: b }))
  same('restore by timestamp', recovered.cues, [a, b])
  same('restore an unfinished edit', recovered.draft, draft)
  check('the original cue is replaced, even after reordering', recovered.editing === recovered.cues[1])
  const twin = { ...b }
  const tied = readReview(writeReview({ cues: [twin, b], draft, editing: b }))
  check('matching timestamps and text do not conflate edits', tied.editing === tied.cues[1])
  same('damaged notes do not block others', readReview(JSON.stringify({
    cues: [null, {}, { at: -1, note: 'skip' }, { at: 2, note: '  ' }, b], draft, editIndex: 0
  })), { cues: [b], draft, editing: null })
  same('bad storage starts empty', readReview('{'), readReview(null))
  same('resume and cleanup target exactly one chat', reviewPaths('abc', [
    'unrelated', 'ensemble.studio.v1.{', reviewKey('abc1', 'other.mp4'), reviewKey('abc', 'clip[1].mp4'),
    reviewKey('abc', 'cut.webm'), reviewKey('ab', 'skip.webm'),
  ]), ['clip[1].mp4', 'cut.webm'])
  check('notes are scoped to chat and clip', new Set([
    reviewKey('one', 'a'), reviewKey('one', 'b'), reviewKey('two', 'a'),
    reviewKey('one/a', 'b'), reviewKey('one', 'a/b')
  ]).size === 5)
  const text = revisionBrief('Launch.mp4', recovered.cues)
  check('edits preserve source and require a check', text.includes('Edit a copy') && text.includes('Review the export'))
  check('request has exact saved notes only', text.includes('00:01.000  Hold the title') &&
    text.includes('00:03.000  Cut to the dashboard') && !text.includes(draft.note))
  check('without notes, request review only', revisionBrief('Launch.mp4', []).includes('Leave the original unchanged'))
}
