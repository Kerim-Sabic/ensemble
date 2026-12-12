// A fair, blind comparison of finished film cuts made by different tools (Ensemble's Director, HyperFrames,
// Remotion, ...) for the SAME brief and budget. People watch anonymous copies and score them; this file is the
// pure part (no files, no models): what makes a set of cuts comparable, the shuffled plan and the review forms,
// how a returned form is checked, and how the votes are counted. run.ts does the files; cli.ts the command line.
//
// Nothing here is a result. The numbers a report shows come only from review forms people filled in.
import { createHash } from 'node:crypto'
import { filmCriteria, type FilmScan } from '../../../src/shared/film-scan'
import { seeded } from '../stats'

export const FORM_FORMAT = 'film58-review/1'
export const KEY_FORMAT = 'film58-key/1'
export const CRITERIA = Object.keys(filmCriteria) as (keyof typeof filmCriteria)[]
export type Criterion = (typeof CRITERIA)[number]
export const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm', '.mkv']
/** A reason must say what the reviewer saw: at least this many characters and words. */
export const MIN_REASON_CHARS = 15
export const MIN_REASON_WORDS = 3
/** A winner is only called with at least this many reviewers, and a sign test below this p. */
export const MIN_REVIEWERS = 3
export const CALL_P = 0.05

/** What a cut was allowed to use; every cut of a case declares the same. */
export interface Budget {
  minutes: number
  usd?: number
  revisions?: number
}

/** One supplied cut, as the files were read. */
export interface Cut {
  system: string
  /** File extension with the dot, lower case. */
  ext: string
  sha256: string
  size: number
  /** sha256 of the brief this cut says it was made from. */
  briefSha256: string
  budget: Budget
  /** Measured facts (src/shared/film-scan.ts), when supplied. Never mixed into the votes. */
  scan?: FilmScan
}

export interface CaseInput {
  id: string
  /** The brief's text (the same for every cut). */
  brief: string
  briefSha256: string
  budget: Budget
  /** The brief's own requirements, when it states them: checked against any scan. */
  targetSeconds?: number
  aspect?: string
  cuts: Cut[]
}

const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const SAFE_SYSTEM = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,29}$/

/** Budgets are equal when the same numbers are given, whatever order the keys came in. */
export const budgetKey = (b: Budget): string => JSON.stringify({ minutes: b.minutes, usd: b.usd ?? null, revisions: b.revisions ?? null })

export function validBudget(b: unknown): b is Budget {
  if (!b || typeof b !== 'object') return false
  const o = b as Record<string, unknown>
  const num = (v: unknown, min: number): boolean => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= min)
  return typeof o.minutes === 'number' && Number.isFinite(o.minutes) && o.minutes > 0 && num(o.usd, 0) && num(o.revisions, 0)
}

const aspectOf = (s: string): number | null => {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(s.trim())
  return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null
}

/**
 * Whether these cuts can be compared at all. Every problem is a reason a person can act on; any problem refuses the
 * whole set (a blind comparison that quietly drops a cut would be unfair to it).
 */
export function checkCases(cases: CaseInput[]): { problems: string[]; notes: string[] } {
  const problems: string[] = []
  const notes: string[] = []
  if (!cases.length) problems.push('The manifest has no cases.')
  const ids = new Set<string>()
  const hashes = new Map<string, string>()
  for (const c of cases) {
    if (!SAFE_ID.test(c.id)) problems.push(`Case "${c.id}": use lower-case letters, digits and dashes (up to 40) for a case id.`)
    if (ids.has(c.id)) problems.push(`Case "${c.id}" appears twice.`)
    ids.add(c.id)
    if (!c.brief.trim()) problems.push(`Case "${c.id}": the brief is empty.`)
    if (!validBudget(c.budget)) problems.push(`Case "${c.id}": the budget needs minutes above 0 (and optional usd and revisions, never negative).`)
    if (c.cuts.length < 2) problems.push(`Case "${c.id}": a comparison needs at least two cuts, there is ${c.cuts.length}.`)
    if (c.cuts.length > 6) problems.push(`Case "${c.id}": at most six cuts can be compared at once.`)
    const systems = new Set<string>()
    for (const cut of c.cuts) {
      const who = `Case "${c.id}", ${cut.system || '(no system)'}`
      if (!SAFE_SYSTEM.test(cut.system)) problems.push(`Case "${c.id}": a cut needs a system name of letters, digits, spaces, dots, dashes or underscores.`)
      if (systems.has(cut.system.toLowerCase())) problems.push(`${who}: two cuts from the same system. Each system supplies one cut per case.`)
      systems.add(cut.system.toLowerCase())
      if (!VIDEO_EXTENSIONS.includes(cut.ext)) problems.push(`${who}: ${cut.ext || 'a file with no extension'} is not a video file this benchmark takes (${VIDEO_EXTENSIONS.join(', ')}).`)
      if (!(cut.size > 0)) problems.push(`${who}: the file is empty.`)
      if (cut.briefSha256 !== c.briefSha256) problems.push(`${who}: was made from a different brief, so it cannot be compared with the others.`)
      if (!validBudget(cut.budget) || budgetKey(cut.budget) !== budgetKey(c.budget)) problems.push(`${who}: declares a different budget than the case, so it is not a fair comparison.`)
      const seen = hashes.get(cut.sha256)
      if (seen) problems.push(`${who}: the file is byte for byte the same as ${seen}. Supply each cut once.`)
      else hashes.set(cut.sha256, who)
      const s = cut.scan
      if (s) {
        const want = c.aspect ? aspectOf(c.aspect) : null
        if (want && s.height > 0 && Math.abs(s.width / s.height - want) > 0.02) problems.push(`${who}: is ${s.width}x${s.height}, not the brief's ${c.aspect}.`)
        if (c.targetSeconds && Math.abs(s.duration - c.targetSeconds) > c.targetSeconds * 0.1) problems.push(`${who}: runs ${s.duration.toFixed(1)} s, more than 10% from the brief's ${c.targetSeconds} s.`)
      }
    }
    const scanned = c.cuts.filter((x) => x.scan).length
    if (scanned && scanned < c.cuts.length) notes.push(`Case "${c.id}": only ${scanned} of ${c.cuts.length} cuts have measured facts (a scan), so the technical table is partial.`)
  }
  return { problems: [...new Set(problems)], notes }
}

// ───────────── the shuffled plan, the key and the forms ─────────────

const CODE_ALPHABET = 'abcdefghjkmnpqrstvwxyz23456789'

function shuffled<T>(xs: readonly T[], rnd: () => number): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export interface KeyClip {
  /** The anonymous name reviewers see (and the clip file's name). */
  code: string
  system: string
  ext: string
  sha256: string
  size: number
  scan?: FilmScan
}
export interface KeyCase {
  id: string
  briefSha256: string
  budget: Budget
  clips: KeyClip[]
}
/** Who made which clip. Kept apart from everything reviewers receive. */
export interface Key {
  format: typeof KEY_FORMAT
  /** Short id that ties a review form to this key. */
  id: string
  name: string
  seed: number
  reviewers: number
  criteria: Record<string, string>
  cases: KeyCase[]
  notes: string[]
}

export interface FormCase {
  case: string
  brief: string
  /** The clips to watch, in this reviewer's own shuffled order. */
  clips: string[]
  scores: Record<string, Record<string, number | null>>
  evidence: Record<string, string>
  overall: { best: string | null; reason: string }
}
export interface ReviewForm {
  format: typeof FORM_FORMAT
  benchmark: string
  reviewer: string
  criteria: Record<string, string>
  how: string
  cases: FormCase[]
}

const HOW =
  'Watch every clip of a case before scoring it. Score each clip 1 (poor) to 5 (excellent) on each question. For each question write what you saw and when, for example "00:03 the product name is cut off on the title card"; a score without a reason is not counted. Then name the clip you would send (its code), or "tie", with a reason. Do not guess which tool made a clip.'

/** The key and one blank form per reviewer, all from one seed so the same inputs give the same plan. */
export function makePlan(input: { name: string; cases: CaseInput[]; seed: number; reviewers: number; notes?: string[] }): { key: Key; forms: ReviewForm[] } {
  const rnd = seeded(input.seed)
  const used = new Set<string>()
  const code = (): string => {
    for (;;) {
      let s = ''
      for (let i = 0; i < 6; i++) s += CODE_ALPHABET[Math.floor(rnd() * CODE_ALPHABET.length)]
      if (!used.has(s)) {
        used.add(s)
        return s
      }
    }
  }
  const cases: KeyCase[] = input.cases.map((c) => ({
    id: c.id,
    briefSha256: c.briefSha256,
    budget: c.budget,
    clips: shuffled(c.cuts, rnd).map((cut) => ({ code: code(), system: cut.system, ext: cut.ext, sha256: cut.sha256, size: cut.size, ...(cut.scan ? { scan: cut.scan } : {}) })),
  }))
  const body = { name: input.name, seed: input.seed, reviewers: input.reviewers, cases }
  const key: Key = { format: KEY_FORMAT, id: createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 12), name: input.name, seed: input.seed, reviewers: input.reviewers, criteria: { ...filmCriteria }, cases, notes: input.notes ?? [] }
  const forms: ReviewForm[] = []
  for (let r = 1; r <= input.reviewers; r++) {
    const mine = shuffled(key.cases, rnd)
    forms.push({
      format: FORM_FORMAT,
      benchmark: key.id,
      reviewer: `r${r}`,
      criteria: { ...filmCriteria },
      how: HOW,
      cases: mine.map((kc) => {
        const clips = shuffled(kc.clips.map((x) => x.code), rnd)
        return {
          case: kc.id,
          brief: input.cases.find((c) => c.id === kc.id)!.brief,
          clips,
          scores: Object.fromEntries(clips.map((cl) => [cl, Object.fromEntries(CRITERIA.map((k) => [k, null]))])),
          evidence: Object.fromEntries(CRITERIA.map((k) => [k, ''])),
          overall: { best: null, reason: '' },
        }
      }),
    })
  }
  return { key, forms }
}

// ───────────── reading a returned form ─────────────

/** One reviewer's judgement of one case on one question, or why it is left out. */
export interface Vote {
  reviewer: string
  case: string
  /** A criterion key, or 'overall'. */
  question: string
  /** Score per system for a criterion; for 'overall' the system named best (or null for a tie). */
  scores?: Record<string, number>
  best?: string | null
}
export interface Reading {
  reviewer: string
  votes: Vote[]
  /** Plain reasons something was not counted. */
  left: string[]
}

const reasonOk = (s: unknown): s is string => {
  if (typeof s !== 'string') return false
  const t = s.trim()
  return t.length >= MIN_REASON_CHARS && t.split(/\s+/).length >= MIN_REASON_WORDS
}
const scoreOk = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5

/**
 * Checks a returned form against the key. A form that is not for this key, or names something that is not in it,
 * is refused whole (it throws); a question that is not filled in properly is left out and said so, never guessed.
 */
export function readReview(form: unknown, key: Key): Reading {
  const f = form as Partial<ReviewForm> | null
  if (!f || typeof f !== 'object' || f.format !== FORM_FORMAT) throw new Error('This is not a review form of this benchmark (its format is wrong).')
  if (f.benchmark !== key.id) throw new Error('This form belongs to a different benchmark than the key.')
  if (typeof f.reviewer !== 'string' || !/^[A-Za-z0-9._-]{1,24}$/.test(f.reviewer)) throw new Error('The form has no reviewer id of letters, digits, dots, dashes or underscores.')
  if (!Array.isArray(f.cases)) throw new Error('The form has no cases.')
  const left: string[] = []
  const votes: Vote[] = []
  const seen = new Set<string>()
  for (const fc of f.cases) {
    const kc = key.cases.find((c) => c.id === fc?.case)
    if (!kc) throw new Error(`The form reviews a case that is not in this benchmark: "${String(fc?.case)}".`)
    if (seen.has(kc.id)) throw new Error(`The form reviews case "${kc.id}" twice.`)
    seen.add(kc.id)
    const byCode = new Map(kc.clips.map((c) => [c.code, c]))
    for (const code of Object.keys(fc.scores || {})) if (!byCode.has(code)) throw new Error(`The form scores a clip that is not in case "${kc.id}": "${code}".`)
    const who = `${f.reviewer}, case ${kc.id}`
    for (const q of CRITERIA) {
      const label = filmCriteria[q]
      if (!reasonOk(fc.evidence?.[q])) {
        left.push(`${who}: "${label}" has no reason that says what they saw.`)
        continue
      }
      const scores: Record<string, number> = {}
      for (const [code, clip] of byCode) {
        const v = fc.scores?.[code]?.[q]
        if (scoreOk(v)) scores[clip.system] = v
      }
      if (Object.keys(scores).length !== byCode.size) {
        left.push(`${who}: "${label}" is not scored 1 to 5 for every clip.`)
        continue
      }
      votes.push({ reviewer: f.reviewer, case: kc.id, question: q, scores })
    }
    const best = fc.overall?.best
    if (!reasonOk(fc.overall?.reason)) left.push(`${who}: the overall choice has no reason that says what they saw.`)
    else if (best === 'tie') votes.push({ reviewer: f.reviewer, case: kc.id, question: 'overall', best: null })
    else if (typeof best === 'string' && byCode.has(best)) votes.push({ reviewer: f.reviewer, case: kc.id, question: 'overall', best: byCode.get(best)!.system })
    else left.push(`${who}: the overall choice is not one of the clips or "tie".`)
  }
  for (const kc of key.cases) if (!seen.has(kc.id)) left.push(`${f.reviewer}: did not review case ${kc.id}.`)
  return { reviewer: f.reviewer, votes, left }
}

// ───────────── counting ─────────────

/** Exact two-sided sign test: how likely a split at least this uneven is if neither side is really better. */
export function signTest(a: number, b: number): number {
  const n = a + b
  if (!n) return 1
  const k = Math.min(a, b)
  let c = 1
  let cum = 0
  for (let i = 0; i <= k; i++) {
    cum += c
    c = (c * (n - i)) / (i + 1)
  }
  return Math.min(1, (2 * cum) / 2 ** n)
}

export interface PairCount {
  a: string
  b: string
  question: string
  aWins: number
  bWins: number
  ties: number
  p: number
  /** The mean score difference a minus b over the counted votes (not for 'overall'). */
  meanDiff: number | null
  call: 'a' | 'b' | 'none'
}
export interface Report {
  benchmark: string
  name: string
  reviewers: string[]
  cases: number
  systems: string[]
  votes: number
  pairs: PairCount[]
  means: { system: string; question: string; mean: number; n: number }[]
  left: string[]
  notes: string[]
  /** Measured facts per system and case, kept apart from the votes. */
  technical: { case: string; system: string; scan: FilmScan }[]
  enoughReviewers: boolean
}

/** Counts every reviewer's votes; each reviewer's file is read once and a repeat of a reviewer or of a file is refused. */
export function aggregate(key: Key, readings: Reading[]): Report {
  const ids = new Set<string>()
  for (const r of readings) {
    if (ids.has(r.reviewer)) throw new Error(`Reviewer "${r.reviewer}" appears twice. Supply each reviewer's form once.`)
    ids.add(r.reviewer)
  }
  const systems = [...new Set(key.cases.flatMap((c) => c.clips.map((x) => x.system)))].sort((a, b) => a.localeCompare(b))
  const votes = readings.flatMap((r) => r.votes)
  const pairs: PairCount[] = []
  const questions = [...CRITERIA, 'overall']
  for (let i = 0; i < systems.length; i++) {
    for (let j = i + 1; j < systems.length; j++) {
      const [a, b] = [systems[i], systems[j]]
      for (const q of questions) {
        let aWins = 0
        let bWins = 0
        let ties = 0
        let diff = 0
        let n = 0
        const margins = new Map<string, number>()
        for (const v of votes) {
          if (v.question !== q) continue
          const previous = aWins - bWins
          if (q === 'overall') {
            const kc = key.cases.find((c) => c.id === v.case)!
            const has = (s: string): boolean => kc.clips.some((x) => x.system === s)
            if (!has(a) || !has(b)) continue
            if (v.best === null) ties++
            else if (v.best === a) aWins++
            else if (v.best === b) bWins++
            // Another clip was best: this pair was not compared on the overall choice.
          } else {
            const sa = v.scores?.[a]
            const sb = v.scores?.[b]
            if (sa === undefined || sb === undefined) continue
            n++
            diff += sa - sb
            if (sa > sb) aWins++
            else if (sb > sa) bWins++
            else ties++
          }
          const change = aWins - bWins - previous
          if (change) margins.set(v.reviewer, (margins.get(v.reviewer) || 0) + change)
        }
        if (!aWins && !bWins && !ties) continue
        const people = [...margins.values()]
        const left = people.filter(m => m > 0).length
        const right = people.filter(m => m < 0).length
        const p = signTest(left, right)
        const call = left + right >= MIN_REVIEWERS && p < CALL_P && (left - right) * (aWins - bWins) > 0
          ? (left > right ? 'a' : 'b') : 'none'
        pairs.push({ a, b, question: q, aWins, bWins, ties, p, meanDiff: q === 'overall' || !n ? null : diff / n, call })
      }
    }
  }
  const means: Report['means'] = []
  for (const s of systems) {
    for (const q of CRITERIA) {
      const xs = votes.filter((v) => v.question === q && v.scores?.[s] !== undefined).map((v) => v.scores![s])
      if (xs.length) means.push({ system: s, question: q, mean: xs.reduce((t, x) => t + x, 0) / xs.length, n: xs.length })
    }
  }
  const technical = key.cases.flatMap((c) => c.clips.filter((x) => x.scan).map((x) => ({ case: c.id, system: x.system, scan: x.scan! }))).sort((a, b) => a.case.localeCompare(b.case) || a.system.localeCompare(b.system))
  return {
    benchmark: key.id,
    name: key.name,
    reviewers: readings.map((r) => r.reviewer).sort(),
    cases: key.cases.length,
    systems,
    votes: votes.length,
    pairs,
    means,
    left: readings.flatMap((r) => r.left),
    notes: key.notes,
    technical,
    enoughReviewers: readings.length >= MIN_REVIEWERS,
  }
}

const pct = (n: number): string => (n < 0.001 ? '<0.001' : n.toFixed(3))

/** The report as Markdown: names of systems, cases and counts only; never paths or what reviewers wrote. */
export function reportMarkdown(r: Report): string {
  const out: string[] = []
  out.push(`# ${r.name}: blind film comparison`, '')
  out.push(`Benchmark ${r.benchmark} · ${r.reviewers.length} reviewer${r.reviewers.length === 1 ? '' : 's'} (${r.reviewers.join(', ') || 'none'}) · ${r.cases} case${r.cases === 1 ? '' : 's'} · systems: ${r.systems.join(', ')} · ${r.votes} counted judgements`, '')
  if (!r.enoughReviewers) out.push(`**Too few reviewers to call a winner.** At least ${MIN_REVIEWERS} people must review; with fewer, the counts below are only a record of what was said.`, '')
  out.push('## Who won, question by question', '')
  out.push('Counts include every case. The sign test gives each reviewer one vote for the system they preferred more often across cases. Even splits drop out. A call requires at least ' + MIN_REVIEWERS + ' decisive reviewers, p below ' + CALL_P + ' and agreement with the case totals.', '')
  out.push('| Pair | Question | A wins | B wins | Ties | Mean diff (A−B) | p | Call |', '|---|---|---:|---:|---:|---:|---:|---|')
  for (const p of r.pairs) {
    const q = p.question === 'overall' ? 'Overall' : (filmCriteria as Record<string, string>)[p.question]
    out.push(`| ${p.a} vs ${p.b} | ${q} | ${p.aWins} | ${p.bWins} | ${p.ties} | ${p.meanDiff === null ? '' : p.meanDiff.toFixed(2)} | ${pct(p.p)} | ${p.call === 'none' ? 'no call' : (p.call === 'a' ? p.a : p.b) + ' ahead'} |`)
  }
  if (!r.pairs.length) out.push('| (no counted judgements) | | | | | | | |')
  out.push('', '## Mean score by system (1 to 5)', '')
  out.push(`| System | ${CRITERIA.map((k) => filmCriteria[k]).join(' | ')} |`, `|---|${CRITERIA.map(() => '---:').join('|')}|`)
  for (const s of r.systems) out.push(`| ${s} | ${CRITERIA.map((k) => { const m = r.means.find((x) => x.system === s && x.question === k); return m ? `${m.mean.toFixed(2)} (${m.n})` : '' }).join(' | ')} |`)
  out.push('', '## Measured facts (not opinions, not part of the votes)', '')
  if (r.technical.length) {
    out.push('| Case | System | Length | Size | fps | Cuts | Loudness (LUFS) | Warnings |', '|---|---|---:|---|---:|---:|---:|---|')
    for (const t of r.technical) out.push(`| ${t.case} | ${t.system} | ${t.scan.duration.toFixed(1)} s | ${t.scan.width}x${t.scan.height} | ${Math.round(t.scan.fps * 100) / 100} | ${t.scan.cuts} | ${t.scan.loudnessLufs ?? ''} | ${t.scan.warnings.length} |`)
  } else out.push('No scans were supplied.')
  out.push('', '## Left out', '')
  if (r.left.length) for (const l of r.left) out.push(`- ${l}`)
  else out.push('Nothing: every question was answered with a reason.')
  if (r.notes.length) out.push('', '## Notes', '', ...r.notes.map((n) => `- ${n}`))
  out.push('', '## Limits', '')
  out.push('- Results apply to the briefs reviewed. The p values assume independent reviewers and are unadjusted for multiple comparisons.')
  out.push('- A reviewer sees anonymous files, but a clip can still show its tool (a watermark, a typeface, a transition style). Ask reviewers to say if they recognised one.')
  out.push('- Small samples decide nothing: a benchmark is a way to look, not a verdict.')
  return out.join('\n') + '\n'
}
