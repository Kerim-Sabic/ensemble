import type { Ctx } from './ctx'
import type { FilmScan } from '../../src/shared/film-scan'
import { filmCriteria } from '../../src/shared/film-scan'
import { countsLine, issueNote, issuesOf, scanId, summary, timeline } from '../../src/renderer/src/components/studio/analysis'
import { CRITERIA, canReveal, choose, clampTo, compareKey, judge, pathOf, preferredPath, readComparisons, reveal, saveComparison, startComparison, tally, verdictLine } from '../../src/renderer/src/components/studio/compare'

// Studio's analysis words and its blind A/B comparison (src/renderer/src/components/studio/analysis.ts and
// compare.ts). Invented clips and measurements only; nothing is played or written.
export default async function cutChecks(c: Ctx): Promise<void> {
  const { check, same } = c
  const scan: FilmScan = {
    duration: 20,
    width: 1920,
    height: 1080,
    fps: 29.97,
    hasAudio: true,
    peakDb: -1.04,
    loudnessLufs: -14.2,
    moments: [
      { kind: 'cut', at: 4 },
      { kind: 'black', at: 7.5, end: 8.2 },
      { kind: 'cut', at: 12.4 },
      { kind: 'silence', at: 15, end: 17 },
      { kind: 'freeze', at: 9, end: 10.5 },
      { kind: 'cut', at: 99 },
    ],
    cuts: 2,
    warnings: [],
  }
  const marks = timeline(scan)

  // Analysis.
  same('analysis: marks in time order, outside the clip left out', marks.map((m) => `${m.kind}@${m.at}`), ['cut@4', 'black@7.5', 'freeze@9', 'cut@12.4', 'silence@15'])
  same('analysis: a mark sits at its share of the clip', [marks[0].left, marks[1].left, Math.round(marks[1].width * 100) / 100], [20, 37.5, 3.5])
  same('analysis: a span says from, to and how long', marks[1].when, '00:07.500 to 00:08.200 · 0.70 s')
  same('analysis: the issues are the black, frozen and silent stretches, not the cuts', issuesOf(marks).map((m) => m.kind), ['black', 'freeze', 'silence'])
  same('analysis: each issue starts a note in plain words', issuesOf(marks).map(issueNote), ['Black frames for 0.70 s. Intended, or a gap to close?', 'The picture freezes for 1.50 s. Hold on purpose, or a stalled render?', 'No sound for 2.00 s. Add room tone or music, or keep the silence?'])
  same('analysis: the measured facts only', summary(scan), [
    { label: 'Length', value: '00:20.000' },
    { label: 'Picture', value: '1920 × 1080 · 29.97 fps' },
    { label: 'Sound', value: '-14.2 LUFS · peak -1.0 dB' },
    { label: 'Cuts', value: '2 · a shot every 6.67 s on average' },
  ])
  same('analysis: no sound track and no detected cuts', summary({ ...scan, hasAudio: false, cuts: 0 }).slice(2).map((r) => r.value), ['No sound track', 'No cuts detected'])
  same('analysis: no pacing claims on a partial scan', summary({ ...scan, partial: true })[3].value, 'Incomplete scan')
  same('analysis: the counts line', countsLine(marks, scan.cuts), '2 cuts · 1 black · 1 frozen · 1 silent')
  check('analysis: every scan gets its own request id', new Set(Array.from({ length: 50 }, scanId)).size === 50)
  same('analysis: a zero-length scan does not divide by zero', timeline({ ...scan, duration: 0, moments: [{ kind: 'cut', at: 0.5 }] }).map((m) => m.left), [50])

  // Blind comparison.
  const t0 = startComparison('northwind-v1.mp4', 'northwind-v2.mp4', true, 1000, 'cmp-1')
  check('compare: the hidden coin decides A and B', t0.a === 'northwind-v2.mp4' && t0.b === 'northwind-v1.mp4' && startComparison('x', 'y', false, 1, 'i').a === 'x')
  check('compare: no reveal before a preference', !canReveal(t0) && reveal(t0).revealed === false)
  let c1 = judge(judge(judge(t0, 'opening', 'A'), 'sound', 'same'), 'ending', 'B')
  c1 = choose(c1, 'A')
  same('compare: criteria are tallied A, B and same', tally(c1), { A: 1, B: 1, same: 1 })
  same('compare: choosing again clears a criterion', tally(judge(c1, 'opening', null)), { A: 0, B: 1, same: 1 })
  const r = reveal(c1)
  check('compare: revealing after a preference shows the names', r.revealed && preferredPath(r) === 'northwind-v2.mp4' && pathOf(r, 'B') === 'northwind-v1.mp4')
  check('compare: after the reveal the preference and criteria stay as judged', choose(r, 'B').preferred === 'A' && judge(r, 'opening', 'B').criteria.opening === 'A')
  same('compare: the verdict is said only after the reveal', [verdictLine(c1, (p) => p), verdictLine(r, (p) => p)], ['', 'You preferred northwind-v2.mp4 (A). It won 1 of 3 criteria, 1 the same, 1 went to the other cut.'])
  same('compare: the shared criteria, in their order', CRITERIA, Object.keys(filmCriteria))
  same('compare: one playhead, kept inside each cut', [clampTo(12, 10), clampTo(-1, 10), clampTo(4, 10), clampTo(3, 0)], [10, 0, 4, 0])

  // Kept per chat, never damaged into a false reveal.
  const list = saveComparison(saveComparison([], t0), r)
  same('compare: saving replaces the same comparison and keeps the newest first', list.map((x) => x.id), ['cmp-1'])
  const many = Array.from({ length: 25 }, (_, i) => ({ ...t0, id: `c${i}`, at: i })).reduce(saveComparison, [] as typeof list)
  same('compare: at most twenty kept per chat', many.length, 20)
  const back = readComparisons(JSON.stringify([r, { ...t0, id: 'bad', revealed: true, preferred: null }, { nope: 1 }, { ...t0, id: 'odd', criteria: { opening: 'A', bogus: 'B', sound: 'maybe' } }]))
  same('compare: reading back keeps valid records, a reveal without a preference goes back to blind, unknown criteria are dropped', back.map((x) => [x.id, x.revealed, Object.keys(x.criteria).join()]), [['cmp-1', true, 'opening,sound,ending'], ['bad', false, ''], ['odd', false, 'opening']])
  same('compare: damaged storage reads as nothing', [readComparisons('not json').length, readComparisons(null).length, readComparisons('{}').length], [0, 0, 0])
  check('compare: each chat has its own key', compareKey('chat-a') !== compareKey('chat-b') && compareKey('chat-a').startsWith('ensemble.studio.compare.v1.'))
}
