import { z } from 'zod'
import type { TeamTool } from './providers/types'

const day = 86400000
function date(value: string): number {
  const n = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(n) && new Date(n).toISOString().slice(0, 10) === value ? n : NaN
}
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => Number.isFinite(date(v)), 'Use an actual calendar date.')
const upload = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{11}$/).describe('YouTube video ID only'),
  format: z.enum(['short', 'video', 'live']),
  published: iso,
  views: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  seconds: z.number().positive().max(604800).optional(),
})
type Upload = z.infer<typeof upload>
const cue = z.object({
  id: upload.shape.id,
  at: z.number().nonnegative().max(604800).describe('Observed time in seconds'),
  evidence: z.enum(['playback', 'frame', 'audio', 'transcript']),
  aspect: z.enum(['hook', 'story', 'palette', 'framing', 'type', 'animation', 'effects', 'editing', 'voice', 'music', 'sound', 'ending']),
  pattern: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64).describe('Reuse a short descriptive tag for the same technique, e.g. cut-to-silence'),
})
const input = z.object({
  observed: iso.describe('UTC date of counts, YYYY-MM-DD'),
  uploads: z.array(upload).min(1).max(500).describe('One channel and observation date. Include ordinary uploads alongside hits.'),
  cues: z.array(cue).max(240).optional().describe('Optional second pass with timestamped evidence. Include duration seconds on every referenced upload.'),
})
type Cue = z.infer<typeof cue>
function supported(c: Cue) {
  if (['voice', 'music', 'sound'].includes(c.aspect)) return c.evidence === 'audio'
  if (['animation', 'effects', 'editing'].includes(c.aspect)) return c.evidence === 'playback'
  if (['framing', 'palette', 'type'].includes(c.aspect)) return ['playback', 'frame'].includes(c.evidence)
  return true
}

type Score = { id: string; views: number; days: number; peers: number; median: number; multiple: number; compare: string; window: Upload[] }

function rank(uploads: Upload[], when: number) {
  const sorted = [...uploads].sort((a,b) => b.views - a.views || a.id.localeCompare(b.id))
  const age = (u: Upload) => (when - date(u.published)) / day
  const scores = sorted.flatMap((u): Score[] => {
    // Compare totals within an age range. Today's uploads and very early spikes are unstable.
    // Every other upload of the format in the range counts, annotated or not.
    const days = age(u)
    if (days < 3) return []
    const peers = sorted.filter(p => p.id !== u.id && age(p) >= 3 && age(p) >= days / 1.5 && age(p) <= days * 1.5)
    if (peers.length < 4) return []
    const i = Math.floor(peers.length / 2)
    const median = (peers[i].views + peers[Math.floor((peers.length - 1) / 2)].views) / 2
    if (!median) return []
    return [{ id: u.id, views: u.views, days, peers: peers.length, median, multiple: u.views / median, compare: peers[i].id, window: peers }]
  }).sort((a,b) => b.multiple - a.multiple || b.views - a.views)
  const breakouts = scores.filter(s => s.multiple >= 2)
  const group = {
    format: sorted[0].format, count: sorted.length,
    mostViewed: sorted.slice(0, 5).map(({id,views,published}) => ({id,views,published})),
    breakouts: breakouts.slice(0, 5).map(({ id, views, days, peers, median, multiple, compare }) => ({ id, views, days, peers, median, multiple: +multiple.toFixed(2), compare })),
    unscored: sorted.length - scores.length,
    // Additive: the list above is a display limit, these are the real counts.
    breakoutCount: breakouts.length, scored: scores.length,
  }
  return { group, scores, rows: sorted }
}

type Ranked = ReturnType<typeof rank>
const CAP_BREAKOUT = 4, CAP_REACH = 3, SHOWN_ANNOTATED_LEADERS = 3, LEADER_FLOOR = 1.5
const tagList = (patterns: Map<string, Map<string, unknown>>, video: string) => [...patterns].filter(([,examples]) => examples.has(video)).map(([key]) => key).sort()
function contrast(hit: string[], peer: string[]) {
  const shared = hit.filter(k => peer.includes(k))
  const hitOnly = hit.filter(k => !peer.includes(k))
  const peerOnly = peer.filter(k => !hit.includes(k))
  return { shared: shared.slice(0, 8), taggedOnlyOnHit: hitOnly.slice(0, 8),
    taggedOnlyOnPeer: peerOnly.slice(0, 8), truncated: [shared, hitOnly, peerOnly].some(a => a.length > 8) }
}

// Annotated uploads that are a breakout or a reach leader, each set against the
// annotated peer from the same age range that is closest to that range's typical
// (median) views. The ranking limit above never hides these, and the baseline
// (median, peer count) still comes from every upload, annotated or not.
function annotatedComparisons(r: Ranked, annotated: Set<string>, patterns: Map<string, Map<string, Cue>>) {
  const { group, scores, rows } = r
  const reach = new Map(group.mostViewed.map((m, i) => [m.id, i + 1]))
  const breakoutRank = new Map(scores.filter(s => s.multiple >= 2).map((s, i) => [s.id, i + 1]))
  const leaders = new Set(scores.filter(s => annotated.has(s.id) && s.multiple >= LEADER_FLOOR && s.multiple < 2)
    .sort((a, b) => b.views - a.views || a.id.localeCompare(b.id)).slice(0, SHOWN_ANNOTATED_LEADERS).map(s => s.id))
  const candidates = scores.filter(s => annotated.has(s.id)).flatMap(s => {
    const reasons: string[] = []
    if (s.multiple >= 2) reasons.push('breakout')
    if (reach.has(s.id) && s.multiple >= LEADER_FLOOR) reasons.push('top-reach')
    if (leaders.has(s.id)) reasons.push('annotated-reach-leader')
    return reasons.length ? [{ s, reasons }] : []
  })
  let noPeer = 0
  const found = candidates.flatMap(({ s, reasons }) => {
    // A typical peer is annotated, has fewer views than this upload and sits within half to one and a half times the range median.
    const typical = s.window.filter(p => annotated.has(p.id) && p.views < s.views && p.views / s.median >= 0.5 && p.views / s.median <= 1.5)
      .sort((a, b) => Math.abs(a.views - s.median) - Math.abs(b.views - s.median) || a.id.localeCompare(b.id))
    if (!typical.length) { noPeer++; return [] }
    const peer = typical[0]
    const caveats: string[] = []
    if (typical.length === 1) caveats.push('one-annotated-peer')
    const hitTags = tagList(patterns, s.id), peerTags = tagList(patterns, peer.id)
    if (!hitTags.length || !peerTags.length) return []
    return [{
      format: group.format, id: s.id, compare: peer.id, reasons,
      breakoutRank: breakoutRank.get(s.id) ?? null, reachRank: reach.get(s.id) ?? null,
      views: s.views, peerViews: peer.views, medianViews: s.median, multiple: +s.multiple.toFixed(2),
      peerMultiple: +(peer.views / s.median).toFixed(2), days: s.days, windowPeers: s.peers, annotatedTypicalPeers: typical.length,
      ...contrast(hitTags, peerTags), caveats,
    }]
  })
  const isBreakout = (c: { reasons: string[] }) => c.reasons.includes('breakout')
  const first = found.filter(isBreakout), rest = found.filter(c => !isBreakout(c)).sort((a, b) => b.views - a.views || a.id.localeCompare(b.id))
  const shown = [...first.slice(0, CAP_BREAKOUT), ...rest.slice(0, CAP_REACH)]
  const peers = new Map<string, number>()
  for (const pair of shown) peers.set(pair.compare, (peers.get(pair.compare) || 0) + 1)
  for (const pair of shown) if ((peers.get(pair.compare) || 0) > 1) pair.caveats.push('reused-peer')
  const breakouts = scores.filter(s => s.multiple >= 2)
  const unannotated = breakouts.filter(s => !annotated.has(s.id))
  return {
    shown,
    coverage: {
      format: group.format, uploads: rows.length, annotated: rows.filter(u => annotated.has(u.id)).length,
      scored: scores.length, breakouts: breakouts.length, annotatedBreakouts: breakouts.length - unannotated.length,
      unannotatedBreakouts: unannotated.length, unannotatedBreakoutIds: unannotated.slice(0, 5).map(s => s.id),
      annotatedWithoutTypicalAnnotatedPeer: noPeer, compared: shown.length, distinctPeers: peers.size, notShown: found.length - shown.length,
    },
  }
}

const middle = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b), m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}
const spread = (xs: number[], digits: number) => ({ min: +Math.min(...xs).toFixed(digits), median: +middle(xs).toFixed(digits), max: +Math.max(...xs).toFixed(digits) })

// Where a technique was seen: the earliest cue of each distinct video, in seconds and as a
// share of that video's own length. Seconds are comparable only between similar lengths.
function timing(examples: Cue[], index: Map<string, Upload>) {
  const at = examples.map(e => e.at)
  const length = examples.map(e => index.get(e.id)!.seconds!)
  const placement = examples.map((e, i) => e.at / length[i])
  const caveats: string[] = []
  if (examples.length < 3) caveats.push('fewer-than-3-videos')
  if (Math.max(...length) / Math.min(...length) >= 3) caveats.push('durations-differ-3x-use-placement')
  if (Math.max(...placement) - Math.min(...placement) > 0.5) caveats.push('placement-scattered')
  return {
    timing: { basis: 'earliest cue per distinct video', videos: examples.length, seconds: spread(at, 2), placement: spread(placement, 3), durations: spread(length, 2), caveats },
  }
}

export function channelReport(raw: unknown) {
  const parsed = input.safeParse(raw)
  if (!parsed.success) throw new Error('Check ' + parsed.error.issues[0].path.join('.') + '. Supply valid video IDs, counts, formats, dates and timed evidence.')
  const { observed, uploads, cues = [] } = parsed.data
  const when = date(observed)
  if (when > Date.now() || uploads.some(u => date(u.published) > when)) throw new Error('Check observation and publication dates. A count cannot precede publication or come from the future.')
  const index = new Map(uploads.map(u => [u.id, u]))
  if (index.size !== uploads.length) throw new Error('Duplicate video IDs. Include each upload once.')
  const ranked = (['short','video','live'] as const).flatMap(format => {
    const rows = uploads.filter(u => u.format === format)
    return rows.length ? [rank(rows, when)] : []
  })
  const groups = ranked.map(r => r.group)
  const patterns = new Map<string, Map<string, Cue>>()
  for (const c of cues) {
    const video = index.get(c.id)
    if (!video?.seconds || c.at >= video.seconds) throw new Error('Each cue needs a listed upload with a duration and a timestamp inside it.')
    if (!supported(c)) throw new Error('Sound needs audio evidence, motion needs playback, and visual traits require frames or playback.')
    const key = [video.format, c.aspect, c.pattern].join('/')
    const examples = patterns.get(key) || new Map<string,Cue>()
    if (!examples.has(c.id) || examples.get(c.id)!.at > c.at) examples.set(c.id, c)
    patterns.set(key, examples)
  }
  const repeats = [...patterns].filter(([,examples]) => examples.size >= 2).sort((a,b) => b[1].size - a[1].size)
  // Pair techniques on a breakout with an age-matched comparison. Count observed
  // examples only. An unannotated technique is never evidence that it was absent.
  const comparisons = groups.flatMap(g => g.breakouts.flatMap(({ id, compare }) => {
    const hit = tagList(patterns, id), peer = tagList(patterns, compare)
    if (!hit.length || !peer.length) return []
    return [{ id, compare, ...contrast(hit, peer) }]
  }))
  // The display limit on breakouts must not hide an annotated comparison.
  const annotated = new Set(cues.map(c => c.id))
  const studies = ranked.map(r => annotatedComparisons(r, annotated, patterns))
  return {
    observed, groups, comparisons,
    annotatedComparisons: studies.flatMap(s => s.shown),
    comparisonCoverage: studies.map(s => s.coverage),
    comparisonMethod: 'Baselines use every upload of the format in the age range, annotated or not. Reasons: breakout (2× or more the range median), top-reach (among the format\'s five most viewed, at least 1.5× the range median) and annotated-reach-leader (among the three most viewed annotated uploads that are at least 1.5× but under 2× the range median); an upload can carry several. Only annotated uploads are compared, each with the annotated same-range peer closest to the range median that has fewer views and between half and one and a half times the median. Up to ' + CAP_BREAKOUT + ' breakouts and ' + CAP_REACH + ' other leaders per format are shown; comparisonCoverage gives the counts, notShown counts the rest, and unannotatedBreakoutIds lists the strongest breakouts that still lack annotations. A reused-peer flag means several hits share one comparison video. Count distinctPeers before generalizing. Tags are observations only. A missing tag is unknown.',
    method: 'Within the supplied sample only. Breakout means at least 2× the median views of 4+ other same-format uploads aged within a factor of 1.5, all at least 3 days old. Compare is a middle peer. Missing peers or zero median means unscored. No causal or retention claim.',
    annotatedUploads: new Set(cues.map(c => c.id)).size,
    recurring: repeats.slice(0, 20).map(([key, examples]) => ({
      key, distinctVideos: examples.size,
      ...timing([...examples.values()], index),
      sources:[...examples.values()].slice(0, 4).map(({id,at,evidence}) => ({url:'https://youtu.be/' + id + '?t=' + Math.floor(at), at,evidence})),
    })),
    otherRecurring: Math.max(0, repeats.length - 20),
    evidence: 'Tags reflect supplied observations. A missing tag is unknown. Recurrence requires two distinct uploads in one format. Inspect counterexamples before treating a technique as a rule.',
  }
}

export const channelTool: TeamTool = {
  name: 'channel_study',
  description: 'Analyze observed YouTube upload counts from one channel. Returns most viewed, same-format age-matched breakouts and typical comparisons. Repeat with timed cues to group techniques across distinct videos. Offline calculation only. Does not fetch or watch videos.',
  schema: input.shape,
  run: async args => {
    try { return JSON.stringify(channelReport(args)) }
    catch (error) { return { text: (error as Error).message, isError: true } }
  },
}
