// How honest the time words are (src/shared/pace.ts), on made-up histories: node scripts/bench/pace.mjs [seeds]
// Every job is guessed from the ones before it only. A job's own length is drawn log-normal around what its kind, size,
// way of working, model and project make of it; the estimator knows none of those numbers.
import { guessFor, look, leftWords, remaining, tidyRange } from '../../src/shared/pace.ts'

const MIN = 60_000
const DAY = 86_400_000
const START = Date.UTC(2026, 0, 5)

/** Always the same numbers for the same seed. */
function dice(seed) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())
  return { next, normal, pick: (list) => list[Math.floor(next() * list.length)] }
}

const KINDS = { bug: 7, build: 16, design: 13, research: 11, review: 8, writing: 5 }
const SIZE = { small: 0.45, medium: 1, large: 2.3 }
const PLACES = ['a', 'b', 'c'].map((c) => c.repeat(16))

/** One made-up job: what is known of it at the start, and how long it really takes. */
function job(d, i, o) {
  const kind = o.kinds ? d.pick(o.kinds) : d.pick(Object.keys(KINDS))
  const size = d.pick(['small', 'medium', 'medium', 'large'])
  const place = d.pick(PLACES)
  const way = d.next() < 0.15 ? 'ultra' : 'chat'
  const fast = o.drift && i >= o.drift
  const handed = d.next() < (size === 'large' ? 0.45 : 0.1)
  let min = KINDS[kind] * SIZE[size] * [0.75, 1, 1.35][PLACES.indexOf(place)] * (way === 'ultra' ? 1.5 : 1) * (handed ? 2.2 : 1) * (fast ? 0.4 : 1)
  min *= Math.exp(d.normal() * (o.sigma ?? 0.5))
  if (d.next() < (o.outliers ?? 0.05)) min *= 3 + 4 * d.next()
  const n = 3 + Math.floor(d.next() * 5)
  const parts = Array.from({ length: n }, () => Math.exp(d.normal() * 0.6))
  const sum = parts.reduce((a, b) => a + b, 0)
  return {
    ms: Math.max(0.3, min) * MIN,
    at: START + i * (DAY / 5),
    handed,
    steps: d.next() < 0.6 ? parts.map((p) => p / sum) : null,
    like: { kind, size, parts: size === 'large' ? 3 : 1, way, words: { small: 1, medium: 2, large: 3 }[size], files: 0, pictures: 0, provider: 'claude', family: fast ? 'Fable' : 'Opus', effort: 'usual', team: 4, known: i > 0, later: d.next() < 0.5, speed: 0, box: false, place },
  }
}

const med = (list) => {
  const s = [...list].sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : NaN
}
const pct = (x) => (Number.isFinite(x) ? `${Math.round(100 * x)}%` : '-')

export function run(o, seeds = 30) {
  const r = { asked: 0, said: 0, project: 0, inside: 0, insideShown: 0, err: [], plain: [], left: { 25: [], 50: [], 75: [] }, naive: { 25: [], 50: [], 75: [] }, bias: { 25: [], 50: [], 75: [] }, long: { 25: 0, 50: 0, 75: 0 }, fair: [], ups: 0, jobs: 0, bad: 0, first: [] }
  for (let seed = 1; seed <= seeds; seed++) {
    const d = dice(seed * 7919)
    const lines = []
    let said = 0
    for (let i = 0; i < o.jobs; i++) {
      const j = job(d, i, o)
      const g = guessFor(j.like, lines, j.at)
      if (i >= (o.from ?? 0)) {
        r.asked++
        if (g) {
          r.said++
          if (g.from === 'project') r.project++
          if (j.ms >= g.lo && j.ms <= g.hi) r.inside++
          const [a, b] = tidyRange(g.lo, g.hi)
          if (j.ms >= (a - 0.5) * MIN && j.ms <= (b + 0.5) * MIN) r.insideShown++
          r.err.push(Math.abs(Math.log(g.mid / j.ms)))
          const done = lines.filter((l) => !l.cut)
          const mean = done.reduce((t, l) => t + l.ms, 0) / done.length
          r.plain.push(Math.abs(Math.log(mean / j.ms)))
          during(j, g, r, mean)
        }
      }
      if (g && !said) r.first.push((said = i + 1))
      // One in twenty is stopped on the way.
      const cut = d.next() < 0.05
      lines.push({ ...j.like, of: 'request', at: j.at + j.ms, ms: cut ? j.ms * d.next() + 1000 : j.ms, waited: 0, out: j.handed ? 3 : 0, more: 0, cut })
    }
  }
  return r
}

/** The plan as it stands after `at`: written a tenth of the way in, done step by step. */
function progress(j, at) {
  const p = {}
  if (j.steps && at > j.ms * 0.1) {
    let end = j.ms * 0.1
    let done = 0
    for (const s of j.steps) if (at >= (end += s * j.ms * 0.9)) done++
    p.steps = { done, total: j.steps.length }
  }
  if (j.handed && at > j.ms * 0.15) {
    const long = j.ms * 0.65
    const ends = [0.5, 0.75, 1].map((f) => f * long)
    const t = at - j.ms * 0.15
    p.tasks = { done: ends.filter((e) => t >= e), running: ends.filter((e) => t < e).map(() => t), queued: 0 }
  }
  return p
}

function during(j, g, r, mean) {
  for (const q of [25, 50, 75]) {
    const at = (j.ms * q) / 100
    const left = remaining(g, at, progress(j, at))
    if (left === 'long') {
      r.long[q]++
      continue
    }
    const real = j.ms - at
    r.left[q].push(Math.abs(Math.log(Math.max(MIN, left) / Math.max(MIN, real))))
    r.naive[q].push(Math.abs(Math.log(Math.max(MIN, mean - at) / Math.max(MIN, real))))
    r.bias[q].push(Math.log(Math.max(MIN, left) / Math.max(MIN, real)))
  }
  // Looked at by the clock, as a person does, and not at a share of an end nobody knows yet.
  for (const at of [3 * MIN, 10 * MIN]) if (j.ms > at) {
    const left = remaining(g, at, progress(j, at))
    if (left !== 'long') r.fair.push(left > j.ms - at ? 1 : 0)
  }
  // Watched to its end, a look every five seconds.
  const e = { itemId: 'x', from: START, waited: 0, like: j.like, guess: g }
  let s
  r.jobs++
  for (let at = 0; at < j.ms; at += 5000) {
    const next = look(s, e, progress(j, at), START + at, at)
    if (s && next.notch > s.notch && s.notch >= 0) r.ups++
    if (s && next.notch >= 0 && s.notch >= 0 && Math.abs(next.notch - s.notch) > 1) r.bad++
    if (/-|NaN|undefined| 0 /.test(leftWords(next))) r.bad++
    s = next
  }
}

/** A typical miss, as a factor: 1.5x means half of the guesses were closer than one and a half times too long or too short. */
const off = (list) => (list.length ? `${Math.exp(med(list)).toFixed(2)}x` : '-')

export const CASES = {
  'one kind, steady': { jobs: 120, from: 20, kinds: ['build'] },
  'mixed kinds': { jobs: 200, from: 40 },
  'wild (more spread, 10% outliers)': { jobs: 200, from: 40, sigma: 0.8, outliers: 0.1 },
  'faster model, first 40 jobs after': { jobs: 160, from: 120, drift: 120 },
  'faster model, jobs 41 to 100 after': { jobs: 220, from: 160, drift: 120 },
  'cold start, first 40 jobs': { jobs: 40 },
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/bench/pace.mjs')) {
  const seeds = Number(process.argv[2]) || 30
  const rows = Object.entries(CASES).map(([name, o]) => {
    const r = run(o, seeds)
    return [name, pct(r.said / r.asked), pct(r.project / r.said), pct(r.inside / r.said), pct(r.insideShown / r.said), off(r.err), off(r.plain),
      ...[25, 50, 75].map((q) => `${off(r.left[q])} (${off(r.naive[q])}) ${Math.exp(med(r.bias[q])).toFixed(2)}`), pct(r.fair.reduce((a, b) => a + b, 0) / r.fair.length), pct(r.long[75] / r.jobs), (r.ups / r.jobs).toFixed(1), r.bad, med(r.first)]
  })
  const head = ['history', 'says something', 'from this project', 'true time in range', 'in the range shown', 'middle is off by', 'plain average', 'left at 25% (average) bias', 'left at 50%', 'left at 75%', 'too long rather than too short, 3 and 10 min in', 'longer than usual at 75%', 'moves up per job', 'bad words or jumps', 'first said at job']
  console.log(`| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|\n${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}`)
}
