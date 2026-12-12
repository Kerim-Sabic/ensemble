import type { Ctx } from './ctx'
import { MAX_DRAFT, MAX_OBSERVATIONS, clock, reviewCuts } from '../../src/shared/cut-review'
import type { FilmMoment, FilmScan } from '../../src/shared/film-scan'

// Two measured cuts, one chosen blind: ranked technical observations and a timestamped brief for
// an editing agent. Synthetic scans only; no files, no services.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const scan = (o: Partial<FilmScan> = {}): FilmScan => ({ duration: 10, width: 1920, height: 1080, fps: 30, hasAudio: true, peakDb: -3, loudnessLufs: -16, moments: [], cuts: 0, warnings: [], ...o })
  const cuts = (...ts: number[]): FilmMoment[] => ts.map((at) => ({ kind: 'cut' as const, at }))

  same('times read like a timeline', [clock(0), clock(3.04), clock(75.5)], ['00:00.0', '00:03.0', '01:15.5'])

  // ----- nothing to fix -----
  const calm = reviewCuts(scan({ moments: cuts(2, 5, 8), cuts: 3 }), scan({ moments: cuts(2.5, 6), cuts: 2 }))
  check('two clean cuts: no problem claimed, only the measured rhythm', calm.observations.includes('No technical problem was measured in the chosen cut.') && calm.observations.some((o) => /^Cuts: 3 in the chosen cut \(median shot 2\.5 s\), 2 in the other/.test(o)), calm.observations.join(' | '))
  check('and the brief says to change nothing unless the brief asks', /No measured problem needs fixing\. Make no change/.test(calm.draft))
  check('the brief always protects the originals and the chosen cut', ['leave both original files unchanged', 'separate file', 'scan the new version', 'check it against the original brief', 'keep the chosen cut and say so'].every((w) => calm.draft.includes(w)), calm.draft)

  // ----- problems, ranked and timestamped -----
  const flawed = scan({
    peakDb: 0,
    moments: [...cuts(2, 5, 8), { kind: 'silence', at: 3, end: 4.5 }, { kind: 'black', at: 5, end: 5.04 }, { kind: 'freeze', at: 6, end: 8 }],
    cuts: 3,
  })
  const r = reviewCuts(flawed, scan({ moments: cuts(2, 5, 8), cuts: 3 }))
  same('clipping first, then silence and flash frames, then the still picture', r.observations.slice(0, 4).map((o) => o.split(':')[0]), ['The sound peaks at 0 dB', 'Silence inside the chosen cut', 'Single black flash frames', 'The picture is still for a second or more'])
  check('each problem has its time and length', r.observations.some((o) => o.includes('00:03.0–00:04.5 (1.5 s)')) && r.observations.some((o) => o.includes('00:05.0')) && r.observations.some((o) => o.includes('00:06.0–00:08.0 (2 s)')), r.observations.join(' | '))
  check('problems the other cut does not have are called new', r.observations.filter((o) => o.endsWith('The other cut does not have this.')).length === 3)
  check('the brief lists the fixes in the same order, numbered, with the times', /1\. Bring the sound's peak to -1 dB or lower[\s\S]*2\. Fill or tighten the silence at 00:03\.0–00:04\.5 \(1\.5 s\)[\s\S]*3\. Check the black flash frames at 00:05\.0[\s\S]*4\. Check the still picture at 00:06\.0–00:08\.0 \(2 s\)/.test(r.draft), r.draft)
  check('a still picture is not called a mistake: it may be intended', /a held frame is fine if intended/.test(r.draft))

  // The same problem in both cuts is not new.
  const both = reviewCuts(scan({ moments: [{ kind: 'silence', at: 3, end: 4.5 }] }), scan({ moments: [{ kind: 'silence', at: 3.2, end: 4.4 }] }))
  check('a problem both cuts share is not called new', both.observations.some((o) => /Silence inside the chosen cut.*The other cut has the same\./.test(o)), both.observations.join(' | '))
  // Lined up by place in the film when the lengths differ.
  const longer = reviewCuts(scan({ duration: 20, moments: [{ kind: 'silence', at: 10, end: 11 }] }), scan({ duration: 10, moments: [{ kind: 'silence', at: 5, end: 5.5 }] }))
  check('when lengths differ, problems are matched by place in the film', longer.observations.some((o) => /The other cut has the same\./.test(o)), longer.observations.join(' | '))

  // ----- sound, picture and length -----
  const mute = reviewCuts(scan({ hasAudio: false, peakDb: undefined, loudnessLufs: undefined }), scan())
  same('a missing sound track comes first', mute.observations[0], 'The chosen cut has no sound track; the other cut has one.')
  check('and the brief asks for it back', /1\. Add the sound track/.test(mute.draft))
  same('little headroom is a lower-ranked note, not clipping', reviewCuts(scan({ peakDb: -0.5 }), scan()).observations[0], 'The sound peaks at -0.5 dB: less than 1 dB of headroom.')
  check('portrait against landscape is said', reviewCuts(scan({ width: 1080, height: 1920 }), scan()).observations.some((o) => o === 'The chosen cut is portrait (1080×1920); the other is landscape (1920×1080).'))
  check('a smaller export is said, with both sizes', reviewCuts(scan({ width: 1280, height: 720 }), scan()).observations.some((o) => o === 'The chosen cut is smaller: 1280×720 against 1920×1080.'))
  same('timing noise is ignored; a real length difference is said', [reviewCuts(scan({ duration: 10.2 }), scan()).observations.some((o) => /longer|shorter/.test(o)), reviewCuts(scan({ duration: 12 }), scan()).observations.includes('The chosen cut is 2 s longer (12 s against 10 s).')], [false, true])
  check('fades in and out at the very start and end are left alone', reviewCuts(scan({ moments: [{ kind: 'black', at: 0, end: 0.5 }, { kind: 'black', at: 9.6, end: 10 }, { kind: 'silence', at: 0, end: 0.8 }] }), scan()).observations.includes('No technical problem was measured in the chosen cut.'))
  check('a loudness difference is said, with no target assumed', reviewCuts(scan({ loudnessLufs: -20 }), scan({ loudnessLufs: -14 })).observations.some((o) => /Loudness differs: -20 LUFS in the chosen cut, -14 LUFS in the other\. If the brief names a loudness target, match it\./.test(o)))

  // ----- balance: what the chosen cut does better is kept -----
  const keep = reviewCuts(scan(), scan({ peakDb: 0, moments: [{ kind: 'black', at: 4, end: 4.04 }] }))
  check('what the chosen cut already does better is named, to keep', keep.observations.some((o) => o === 'Keep: the chosen cut has no black flash frames, more peak headroom, where the other cut does not.') && /Keep what already works: no black flash frames, more peak headroom\./.test(keep.draft), keep.observations.join(' | '))

  // ----- incomplete measurements are guarded -----
  const part = reviewCuts(scan({ partial: true }), scan())
  check('partial scan cannot clear a cut', !part.observations.join(' ').includes('No technical problem') && !part.draft.includes('No measured problem'))
  check('a missing peak is never credited as headroom', !reviewCuts(scan({peakDb: undefined}), scan({peakDb: 0})).draft.includes('more peak headroom'))
  check('near-zero peak and short flashes are prompts to inspect, not proof of damage', r.draft.includes('preserve intentional flashes') && !r.observations.join(' ').includes('it is clipping'))
  same('a partial scan is said first', part.observations[0], 'Measurements are incomplete for the chosen cut: what follows may miss problems later in the film.')
  check('and the brief asks for a full scan of the new version', /scan the whole new version before trusting it/.test(part.draft))
  check('a moment list cut short by the scanner counts as incomplete', reviewCuts(scan({ moments: cuts(1, 2), cuts: 40 }), scan()).observations[0].startsWith('Measurements are incomplete'))

  // ----- bad input, bounds, determinism, no names -----
  const junk = { duration: NaN, width: -5, height: Infinity, fps: NaN, hasAudio: 'yes', peakDb: NaN, moments: [{ kind: 'explosion', at: 1 }, { kind: 'silence', at: NaN }, null, { kind: 'black', at: -3, end: 2 }, { kind: 'freeze', at: 2, end: 1 }], cuts: NaN, warnings: ['C:/Users/ada/private/launch.mp4 could not be read'] } as unknown as FilmScan
  let threw = false
  let jr = { observations: [] as string[], draft: '' }
  try {
    jr = reviewCuts(junk, junk)
  } catch {
    threw = true
  }
  check('garbage input does not throw, and is said to be unmeasured', !threw && jr.observations[0].startsWith('The chosen cut could not be measured fully'), JSON.stringify(jr.observations))
  const many = scan({ moments: Array.from({ length: 900 }, (_, i) => ({ kind: (['silence', 'black', 'freeze'] as const)[i % 3], at: 0.5 + i * 0.01, end: 0.5 + i * 0.01 + (i % 3 === 1 ? 0.04 : 1.2) })), cuts: 0, duration: 60 })
  const big = reviewCuts(many, scan({ duration: 60 }))
  check('outputs stay small however many moments there are', big.observations.length <= MAX_OBSERVATIONS && big.observations.every((o) => o.length <= 220) && big.draft.length <= MAX_DRAFT && big.observations.some((o) => /and \d+ more/.test(o)), `${big.observations.length} observations, ${big.draft.length} chars`)
  same('the same scans always give the same review', JSON.stringify(reviewCuts(flawed, scan())), JSON.stringify(reviewCuts(flawed, scan())))
  const named = reviewCuts(scan({ warnings: ['C:/Users/ada/Northwind launch FINAL.mp4: 2 black flash frames'] }), scan({ warnings: ['harbor-secret.mov'] }))
  check("no file name, path or scanner warning text reaches the review", ![...named.observations, named.draft].some((s) => /Users|Northwind launch FINAL|harbor-secret|\.mp4|\.mov/.test(s)))
  const text = [...r.observations, r.draft, ...keep.observations, keep.draft].join(' ').replaceAll('Do not describe the result as better than the measurements show.', '')
  check('measurements are never turned into a judgement of the film', !/\b(better|worse|engaging|beautiful|boring|stunning|weak|strong(er)?)\b/i.test(text), text.match(/\b(better|worse|engaging|beautiful|boring|stunning|weak|strong(er)?)\b/i)?.[0])
}
