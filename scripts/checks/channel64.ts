import { channelReport, channelTool } from '../../src/main/channel-study'
import type { Ctx } from './ctx'

// channel_study: a story comparison must survive the five-breakout display limit, baselines must keep every
// upload, annotated or not, and each recurring technique says where in the video it was seen.
// Every channel, id and number below is invented.
export default async function channel64(c: Ctx) {
  const { check, same } = c
  const observed = '2025-06-01'
  const day = (ago: number) => new Date(Date.parse(observed + 'T00:00:00Z') - ago * 86400000).toISOString().slice(0, 10)
  const pad = (n: number) => String(n).padStart(2, '0')
  type Row = { id: string; format: 'short' | 'video' | 'live'; views: number; seconds: number; published: string }

  // Northwind Shorts: an older series of 13 uploads whose five best are breakouts, and 33 modern Shorts
  // (20 to 30 days old, all within one age range) of which 2 are breakouts and one a leader just under 2x.
  const old: Row[] = Array.from({ length: 13 }, (_, i) => ({
    id: 'oldseries' + pad(i), format: 'short', seconds: 30, published: day(360 + i),
    views: i < 5 ? 900000 - i * 50000 : 800 + i * 20,
  }))
  const modernViews = (i: number) => ({ 3: 4000, 9: 2600, 15: 1800 } as Record<number, number>)[i] ?? 900 + (i % 7) * 50
  const modern: Row[] = Array.from({ length: 33 }, (_, i) => ({
    id: 'modern' + pad(i) + 'abc', format: 'short', seconds: 30, published: day(20 + (i % 11)), views: modernViews(i),
  }))
  const uploads = [...old, ...modern]
  const cue = (id: string, pattern: string, at = 1.5, aspect: 'story' | 'hook' | 'ending' = 'story') => ({ id, at, evidence: 'transcript' as const, aspect, pattern })
  const notes = (rows: Row[], extra: Record<string, string[]> = {}) => rows.flatMap(r => [cue(r.id, 'cold-open'), ...(extra[r.id] ?? []).map(p => cue(r.id, p, 25, 'ending'))])
  const full = notes(modern, { modern03abc: ['reveal-last'], modern09abc: ['reveal-last', 'callback'], modern15abc: ['callback'] })
  const report = channelReport({ observed, uploads, cues: full })
  const group = report.groups[0]
  const [hit1, hit2, lead] = [modern[3], modern[9], modern[15]]

  // ───────────── the gap: the old display limit, kept as it was ─────────────
  same('the five strongest breakouts are still the old series, in the old shape', group.breakouts.map(b => b.id), old.slice(0, 5).map(o => o.id))
  same('the real breakout count is reported, not only the five shown', [group.breakoutCount, group.scored, group.unscored], [7, 46, 0])
  same('the most viewed ranking is untouched', group.mostViewed.map(m => m.id), old.slice(0, 5).map(o => o.id))
  same('the old comparisons list still has nothing to say, because those five carry no annotations', report.comparisons, [])

  // ───────────── the fix: annotated breakouts below the fifth place are compared ─────────────
  const shown = report.annotatedComparisons
  same('both modern breakouts and the leader are compared', shown.map(s => s.id), [hit1.id, hit2.id, lead.id])
  same('ranking reasons are told apart', shown.map(s => s.reasons), [['breakout'], ['breakout'], ['annotated-reach-leader']])
  same('their breakout and reach places are the real ones', shown.map(s => [s.breakoutRank, s.reachRank]), [[6, null], [7, null], [null, null]])
  // The right peer, worked out here without the code under test: annotated, fewer views, within 0.5–1.5x the median, nearest the median.
  const best = (hit: Row) => {
    const median = shown.find(s => s.id === hit.id)!.medianViews
    return modern.filter(p => p.id !== hit.id && p.views < hit.views && p.views / median >= 0.5 && p.views / median <= 1.5)
      .sort((a, b) => Math.abs(a.views - median) - Math.abs(b.views - median) || a.id.localeCompare(b.id))[0]
  }
  same('each is set against the typical annotated peer, not the old middle peer or a breakout', shown.map(s => s.compare), [best(hit1).id, best(hit2).id, best(lead).id])
  check('the peer is never a breakout itself', shown.every(s => s.peerMultiple < 2 && s.peerViews < s.views))
  same('the baseline counts every other Short of the range, ordinary ones included', shown.map(s => s.windowPeers), [32, 32, 32])
  same('shared techniques and tags on one side only come from observations', [shown[0].shared, shown[0].taggedOnlyOnHit, shown[0].taggedOnlyOnPeer], [['short/story/cold-open'], ['short/ending/reveal-last'], []])
  same('a leader with a different technique is told so', [shown[2].shared, shown[2].taggedOnlyOnHit], [['short/story/cold-open'], ['short/ending/callback']])
  same('the counts say what was and was not compared', report.comparisonCoverage, [{
    format: 'short', uploads: 46, annotated: 33, scored: 46, breakouts: 7, annotatedBreakouts: 2, unannotatedBreakouts: 5,
    unannotatedBreakoutIds: old.slice(0, 5).map(o => o.id), annotatedWithoutTypicalAnnotatedPeer: 0, compared: 3, distinctPeers: 1, notShown: 0,
  }])

  // ───────────── baselines never drop ordinary or unannotated videos ─────────────
  const sparse = channelReport({ observed, uploads, cues: notes([hit1, hit2, lead, ...modern.slice(20, 30)], { modern03abc: ['reveal-last'], modern09abc: ['reveal-last'], modern15abc: ['callback'] }) })
  same('annotating fewer videos changes no median, peer count or multiple', sparse.annotatedComparisons.map(s => [s.id, s.medianViews, s.windowPeers, s.multiple]), shown.map(s => [s.id, s.medianViews, s.windowPeers, s.multiple]))
  same('and no group figure', sparse.groups, report.groups)
  same('with fewer annotations the coverage says so', [sparse.comparisonCoverage[0].annotated, sparse.comparisonCoverage[0].uploads], [13, 46])
  const ordinaryOnly = modern.filter(m => ![3, 9, 15].includes(Number(m.id.slice(6, 8))))
  const peerless = channelReport({ observed, uploads, cues: notes([hit1, hit2, lead]) })
  same('with no annotated ordinary peer nothing is compared, and the gap is counted', [peerless.annotatedComparisons, peerless.comparisonCoverage[0].annotatedWithoutTypicalAnnotatedPeer, peerless.comparisonCoverage[0].compared], [[], 3, 0])
  const twoHits = channelReport({ observed, uploads, cues: notes([hit1, hit2]) })
  same('another breakout is not a typical peer', [twoHits.annotatedComparisons, twoHits.comparisonCoverage[0].annotatedWithoutTypicalAnnotatedPeer], [[], 2])
  const faint = modern.map((m, i) => (i === 20 ? { ...m, views: 300 } : m))
  same('a far-below-typical annotated upload is not a typical peer', channelReport({ observed, uploads: [...old, ...faint], cues: notes([faint[3], faint[20]]) }).annotatedComparisons, [])
  const onePeer = channelReport({ observed, uploads, cues: notes([hit1, ordinaryOnly[0]]) })
  same('a single annotated peer is flagged', onePeer.annotatedComparisons.map(s => [s.id, s.annotatedTypicalPeers, s.caveats]), [[hit1.id, 1, ['one-annotated-peer']]])
  check('the three hits sharing a peer are flagged', shown.every(s => s.caveats.includes('reused-peer')))
  same('the number of distinct peers is zero when no comparison exists', peerless.comparisonCoverage[0].distinctPeers, 0)
  check('the study works in any upload order', JSON.stringify(channelReport({ observed, uploads: [...uploads].reverse(), cues: full })) === JSON.stringify(report))

  // ───────────── a bounded list; the rest is counted ─────────────
  const many: Row[] = modern.map((m, i) => (i < 8 ? { ...m, views: 5000 + i * 100 } : i === 15 ? { ...m, views: 1000 } : m))
  const crowded = channelReport({ observed, uploads: [...old, ...many], cues: notes(many) })
  const crowdedShown = crowded.annotatedComparisons
  check('at most four breakouts and three other leaders per format', crowdedShown.filter(s => s.reasons.includes('breakout')).length === 4 && crowdedShown.length <= 7)
  same('the strongest breakouts come first', crowdedShown.filter(s => s.reasons.includes('breakout')).map(s => s.id), ['modern07abc', 'modern06abc', 'modern05abc', 'modern04abc'])
  same('what was cut is counted', [crowded.comparisonCoverage[0].breakouts, crowded.comparisonCoverage[0].annotatedBreakouts, crowded.comparisonCoverage[0].notShown], [14, 9, 5])

  // ───────────── a reach leader needs to be above typical, and its reasons say how ─────────────
  const flat: Row[] = Array.from({ length: 9 }, (_, i) => ({ id: 'flatvideo' + pad(i), format: 'video', seconds: 120, published: day(40 + i), views: 1000 }))
  same('equal views are not a leader', channelReport({ observed, uploads: flat, cues: notes(flat) }).annotatedComparisons, [])
  const lifted = flat.map((f, i) => (i === 0 ? { ...f, views: 1700 } : f))
  const liftedShown = channelReport({ observed, uploads: lifted, cues: notes(lifted.slice(0, 4)) }).annotatedComparisons
  same('a leader of 1.5x to 2x, in the top five, carries both reach reasons and no breakout reason', liftedShown.map(s => [s.id, s.reasons, s.breakoutRank, s.reachRank, s.multiple]), [['flatvideo00', ['top-reach', 'annotated-reach-leader'], null, 1, 1.7]])
  same('coverage has no breakouts to report', channelReport({ observed, uploads: lifted, cues: notes(lifted.slice(0, 4)) }).comparisonCoverage.map(x => [x.breakouts, x.unannotatedBreakouts]), [[0, 0]])
  check('an unannotated leader is never compared', channelReport({ observed, uploads: lifted, cues: notes(lifted.slice(1, 5)) }).annotatedComparisons.length === 0)

  // ───────────── where each recurring technique was seen ─────────────
  const lengths = [30, 60, 600, 90]
  const timed = lengths.map((seconds, i) => ({ id: 'timedvid' + pad(i) + 'x', format: 'video' as const, seconds, published: day(30), views: 100 }))
  const at = [3, 30, 60, 12]
  const rows = [...timed.map((t, i) => cue(t.id, 'cut-to-silence', at[i], 'hook')), cue(timed[0].id, 'cut-to-silence', 9, 'hook'), cue(timed[0].id, 'slow-zoom', 5, 'hook'), cue(timed[1].id, 'slow-zoom', 6, 'hook')]
  const tech = channelReport({ observed, uploads: timed, cues: rows }).recurring
  const silence = tech.find(r => r.key === 'video/hook/cut-to-silence')!
  same('actual range and median of the earliest cue of each distinct video', [silence.distinctVideos, silence.timing.seconds], [4, { min: 3, median: 21, max: 60 }])
  same('normalized placement in each video, with the video lengths', [silence.timing.placement, silence.timing.durations], [{ min: 0.1, median: 0.117, max: 0.5 }, { min: 30, median: 75, max: 600 }])
  same('seconds from very different lengths carry a caveat', silence.timing.caveats, ['durations-differ-3x-use-placement'])
  same('the basis is named', silence.timing.basis, 'earliest cue per distinct video')
  const zoom = tech.find(r => r.key === 'video/hook/slow-zoom')!
  same('two videos are flagged as few', [zoom.distinctVideos, zoom.timing.caveats, zoom.timing.seconds], [2, ['fewer-than-3-videos'], { min: 5, median: 5.5, max: 6 }])
  const wide = [10, 80, 40].map((a, i) => cue('timedvid0' + i + 'x', 'late-twist', a, 'ending'))
  const widely = channelReport({ observed, uploads: timed.map(t => ({ ...t, seconds: 100 })), cues: wide }).recurring[0]
  same('a scattered placement says so', [widely.timing.placement, widely.timing.caveats], [{ min: 0.1, median: 0.4, max: 0.8 }, ['placement-scattered']])
  same('the old fields stay', [silence.key, silence.sources.length, silence.sources[0].url], ['video/hook/cut-to-silence', 4, 'https://youtu.be/timedvid00x?t=3'])

  // ───────────── the tool returns the same, offline ─────────────
  const out = await channelTool.run({ observed, uploads, cues: full })
  same('the tool carries the new fields', typeof out === 'string' ? JSON.parse(out) : null, JSON.parse(JSON.stringify(report)))
}
