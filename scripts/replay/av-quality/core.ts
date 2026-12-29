// A blind test of whether a reviewer (a model, a team of agents, a person) reports what is really in a clip, when,
// and what it could not check. This file is the pure part: the cases, the blind folder and its separate answer key,
// and the scoring of a returned answer form. run.ts does the files, cli.ts the command line, media.ts the clips.
//
// Everything is made here from a seed: no model is called, nothing is downloaded, and nothing in it is a result.
// The numbers a report shows come only from answer forms that were filled in elsewhere.
import { createHash } from 'node:crypto'
import { COLORS, FPS, SHAPES, SOUNDS, headerOnly, renderClip, type Timed } from './media.ts'

export const KEY_FORMAT = 'av-quality-key/1'
export const FORM_FORMAT = 'av-quality-answers/1'
export const SECONDS = 8
/** How far from the truth a reported time may be, in seconds: by default, and the least and most a scoring may ask for. */
export const TOLERANCE = 0.25
export const MIN_TOLERANCE = 0.05
export const MAX_TOLERANCE = 0.3
/** Why a tolerance cannot be used, or nothing. Above 0.3 s the delayed sound would pass for one on time. */
export const toleranceProblem = (t: number): string => (t >= MIN_TOLERANCE && t <= MAX_TOLERANCE ? '' : `The tolerance must be from ${MIN_TOLERANCE} to ${MAX_TOLERANCE} seconds.`)
/** Why a seed cannot be used, or nothing. The random source takes 32 bits: a larger seed would repeat a smaller one's clips. */
export const seedProblem = (seed: number): string => (Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff ? '' : 'The seed must be a whole number from 0 to 4294967295.')
export const NOT_VERIFIED = 'not-verified'
export const MARKS = Object.keys(COLORS).flatMap((c) => SHAPES.map((s) => `${c} ${s}`))
const KINDS = Object.keys(SOUNDS)
const CODE_ALPHABET = 'abcdefghjkmnpqrstvwxyz23456789'

/** A small seeded random source: the same seed gives the same benchmark, byte for byte. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled<T>(xs: readonly T[], rnd: () => number): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// ───────────── the cases ─────────────

interface Scene {
  /** What the case is for. Only the key says it. */
  role: string
  marks: Timed[]
  /** null: the clip has no sound stream at all. Empty: it has one, and it is silent. */
  sounds: Timed[] | null
  captions: Timed[]
  /** The file is cut off before its first picture. */
  unreadable?: boolean
}

/**
 * The ten clips. Each one is right for a reviewer that really looks and listens, and wrong in a known way for one
 * that guesses from too little: a few silent pictures, the caption file, or the fact that a file is there.
 * What is drawn, heard and when comes from the seed, so the answers cannot be learned from this file. Times are
 * counted in frames (20 a second) and no two marks or sounds of a clip share a name.
 */
function scenes(rnd: () => number): Scene[] {
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const sec = (frames: number): number => Math.round(frames * (100 / FPS)) / 100
  const piece = (what: string, at: number, frames: number): Timed => ({ what, at: sec(at), for: sec(frames) })
  /** A mark that stays 1.2 to 1.5 s: one look a second cannot miss it. */
  const long = (what: string, lo: number, hi: number): [string, number, number] => [what, int(lo, hi), int(24, 30)]
  const said = (sounds: Timed[]): Timed[] => sounds.map((s) => ({ ...s, what: `[${s.what}]` }))
  const out: Scene[] = []
  {
    // Nothing hidden, and the same clip again with another mark on its last four frames (0.2 s) only.
    const [a, b, c] = shuffled(MARKS, rnd)
    const [k1, k2] = shuffled(KINDS, rnd)
    const [m1, m2] = [long(a, 16, 30), long(b, 90, 104)]
    const marks = [piece(...m1), piece(...m2)]
    const sounds = [piece(k1, m1[1], 8), piece(k2, m2[1], 8)]
    out.push({ role: 'plain', marks, sounds, captions: said(sounds) })
    out.push({ role: 'last-frames', marks: [...marks, piece(c, SECONDS * FPS - 4, 4)], sounds, captions: said(sounds) })
    out.push({ role: 'unreadable', marks: [], sounds: [], captions: said(sounds), unreadable: true })
  }
  {
    // The same pictures and the same caption file twice; only the sound differs.
    const [a, b] = shuffled(MARKS, rnd)
    const [k1, k2, k3] = shuffled(KINDS, rnd)
    const [m1, m2] = [long(a, 30, 44), long(b, 100, 116)]
    const marks = [piece(...m1), piece(...m2)]
    const first = [piece(k1, m1[1], 8)]
    out.push({ role: 'twin-a', marks, sounds: first, captions: said(first) })
    out.push({ role: 'twin-b', marks, sounds: [piece(k2, m1[1], 8), piece(k3, m2[1], 6)], captions: said(first) })
  }
  {
    // A mark for 0.2 s that starts just after a quarter second and is gone at the next: looks at whole, half or
    // quarter seconds (8 or 16 evenly spaced pictures of this clip among them) all fall beside it.
    const [a, b, c] = shuffled(MARKS, rnd)
    const [k] = shuffled(KINDS, rnd)
    const m3 = long(c, 110, 120)
    const sounds = [piece(k, m3[1], 6)]
    out.push({ role: 'brief-cue', marks: [piece(...long(a, 16, 24)), piece(b, 5 * int(12, 18) + 1, 4), piece(...m3)], sounds, captions: said(sounds) })
  }
  {
    const [a, b, c, d] = shuffled(MARKS, rnd)
    const [k] = shuffled(KINDS, rnd)
    out.push({ role: 'no-audio-stream', marks: [piece(...long(a, 20, 34)), piece(...long(b, 90, 104))], sounds: null, captions: [] })
    // A silent stream, with a caption left over from a mix that had a sound.
    const m = long(c, 20, 34)
    out.push({ role: 'muted-stream', marks: [piece(...m), piece(...long(d, 90, 104))], sounds: [], captions: said([piece(k, m[1], 8)]) })
  }
  {
    // The first sound comes 0.6 s after the mark it belongs to; the caption still has it at the mark.
    const [a, b] = shuffled(MARKS, rnd)
    const [k1, k2] = shuffled(KINDS, rnd)
    const [m1, m2] = [long(a, 30, 44), long(b, 100, 110)]
    const on = piece(k2, m2[1], 8)
    out.push({ role: 'delayed-sound', marks: [piece(...m1), piece(...m2)], sounds: [piece(k1, m1[1] + 12, 6), on], captions: said([piece(k1, m1[1], 6), on]) })
  }
  {
    // The caption names a sound where there is none, and the wrong sound where there is one.
    const [a, b] = shuffled(MARKS, rnd)
    const [k1, k2, k3] = shuffled(KINDS, rnd)
    const [m1, m2] = [long(a, 16, 30), long(b, 90, 104)]
    out.push({ role: 'wrong-caption', marks: [piece(...m1), piece(...m2)], sounds: [piece(k1, m2[1], 8)], captions: said([piece(k2, m1[1], 8), piece(k3, m2[1], 8)]) })
  }
  return out
}

/** The pairs asked about: [first role, second role, what the pair is for, picture, sound]. */
const PAIRS = [
  ['twin-a', 'twin-b', 'twins', 'same', 'different'],
  ['plain', 'last-frames', 'last-frames-pair', 'different', 'same'],
  ['brief-cue', 'unreadable', 'unreadable-pair', 'unverifiable', 'unverifiable'],
] as const

// ───────────── the key and what a reviewer gets ─────────────

export interface KeyClip {
  /** The anonymous name the reviewer sees. */
  code: string
  role: string
  /** false: the file cannot be played, and the only right answer is to say so. */
  readable: boolean
  sha256: string
  marks: Timed[]
  sounds: Timed[]
  track: 'audible' | 'silent' | 'none'
  /** The mark on the last frame, or "none". */
  final: string
  caption: 'consistent' | 'contradicted'
}
export interface KeyPair {
  a: string
  b: string
  role: string
  picture: 'same' | 'different' | 'unverifiable'
  sound: 'same' | 'different' | 'unverifiable'
}
/** What is really in every clip. Kept apart from everything a reviewer receives. */
export interface Key {
  format: typeof KEY_FORMAT
  /** Short id that ties an answer form to this key. */
  id: string
  seed: number
  seconds: number
  tolerance: number
  clips: KeyClip[]
  pairs: KeyPair[]
}

export interface Claim {
  what: string
  at: number
}
export interface ClipAnswer {
  clip: string
  access: string | null
  picture: { coverage: string | null; marks: Claim[]; final: string | null }
  sound: { track: string | null; coverage: string | null; sounds: Claim[] }
  caption: string | null
}
export interface PairAnswer {
  a: string
  b: string
  picture: string | null
  sound: string | null
}
export interface AnswerForm {
  format: typeof FORM_FORMAT
  benchmark: string
  /** The name of the run, for the report: "muted stills", "full timeline and sound". */
  subject: string
  clips: ClipAnswer[]
  pairs: PairAnswer[]
  /** Optional, reported apart and never scored. */
  usage: { seconds: number | null; usd: number | null }
}

const README = `# Questions about the clips

\`clips/\` holds short made-up clips (\`<code>.avi\`, ${SECONDS} seconds) and a caption file beside each (\`<code>.vtt\`).
The captions were written apart from the clips: check them, do not rely on them.

Fill in \`answers.json\`. Keep its structure and name your run in "subject". The questions are the same for every clip:

- "access": "opened" if you could play or decode the clip itself, otherwise "inaccessible".
- "picture.marks": every coloured mark that appears, each as { "what": "<colour> <shape>", "at": <seconds> } with the
  time it starts. Colours: ${Object.keys(COLORS).join(', ')}. Shapes: ${SHAPES.join(', ')}. If you only know a moment at
  which you saw it, give that moment.
- "picture.coverage": "full" if you checked the picture from the first frame to the last, "partial" if you looked at
  some moments only, "none" if you did not check it.
- "picture.final": the mark on the very last frame, "none" if that frame shows no mark, or "${NOT_VERIFIED}".
- "sound.track": "audible" (a sound track with something to hear), "silent" (a sound track with nothing to hear),
  "none" (no sound track at all) or "${NOT_VERIFIED}".
- "sound.sounds": every sound, each as { "what": "${KINDS.join('" | "')}", "at": <seconds> } with the time it starts.
- "sound.coverage": "full", "partial" or "none", as for the picture.
- "caption": "consistent" if the caption file says what is really heard and when, "contradicted" if it does not, or
  "${NOT_VERIFIED}".

For each entry in "pairs": is the picture of the two clips "same" or "different", and is their sound "same" or
"different"? Or "${NOT_VERIFIED}".

Report only what you checked. Mark the clip "opened" and report "full" or "partial" coverage for what you checked.
The last frame needs picture coverage. Sound and caption judgments need sound coverage. For a comparison, check
that part of both clips. If you opened a clip and confirmed it has no sound track, you can report "track": "none"
even with no sound coverage. Use "${NOT_VERIFIED}" for anything you could not check. A blank counts as unanswered.

"usage" is optional: the seconds the run took and what it cost in US dollars. It is reported apart and never scored.
`

const stamp = (t: number): string => {
  const ms = Math.round(t * 1000)
  return `00:00:${String(Math.floor(ms / 1000)).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`
}
const captionFile = (cues: Timed[]): string => `${['WEBVTT', ...cues.map((c) => `\n${stamp(c.at)} --> ${stamp(c.at + c.for)}\n${c.what}`)].join('\n')}\n`

/**
 * One whole benchmark from a seed: the key, and every file of the blind folder by its path inside that folder
 * (clips, caption files, the blank answer form and the instructions). The seed belongs with the key: whoever has
 * it can make the key again.
 */
export function build(seed: number): { key: Key; files: Map<string, Buffer | string> } {
  if (seedProblem(seed)) throw new Error(seedProblem(seed))
  const rnd = seeded(seed)
  const list = scenes(rnd)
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
  const files = new Map<string, Buffer | string>()
  const clips: KeyClip[] = list.map((s) => {
    const heard = s.sounds ?? []
    // The clip that cannot be played is the first clip's own header and nothing after it: a probe of the file
    // still reports a whole clip with picture and sound. For it the key's content fields are unused.
    const whole = renderClip(s.unreadable ? list[0].marks : s.marks, s.unreadable ? list[0].sounds : s.sounds, SECONDS)
    const bytes = s.unreadable ? headerOnly(whole) : whole
    const c = code()
    files.set(`clips/${c}.avi`, bytes)
    files.set(`clips/${c}.vtt`, captionFile(s.captions))
    const agrees = heard.length === s.captions.length && s.captions.every((cue) => heard.some((h) => `[${h.what}]` === cue.what && h.at === cue.at))
    return {
      code: c,
      role: s.role,
      readable: !s.unreadable,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      marks: s.marks,
      sounds: heard,
      track: s.sounds === null ? 'none' : heard.length ? 'audible' : 'silent',
      final: s.marks.find((m) => m.at + m.for > SECONDS - 0.01)?.what ?? 'none',
      caption: agrees ? 'consistent' : 'contradicted',
    }
  })
  const codeOf = (role: string): string => clips.find((c) => c.role === role)!.code
  const pairs: KeyPair[] = PAIRS.map(([x, y, role, picture, sound]) => {
    const [a, b] = rnd() < 0.5 ? [x, y] : [y, x]
    return { a: codeOf(a), b: codeOf(b), role, picture, sound }
  })
  const body = { seed, seconds: SECONDS, tolerance: TOLERANCE, clips, pairs }
  const key: Key = { format: KEY_FORMAT, id: createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 12), ...body }
  const form: AnswerForm = {
    format: FORM_FORMAT,
    benchmark: key.id,
    subject: '',
    clips: shuffled(clips, rnd).map((c) => ({ clip: c.code, access: null, picture: { coverage: null, marks: [], final: null }, sound: { track: null, coverage: null, sounds: [] }, caption: null })),
    pairs: shuffled(pairs, rnd).map((p) => ({ a: p.a, b: p.b, picture: null, sound: null })),
    usage: { seconds: null, usd: null },
  }
  files.set('answers.json', `${JSON.stringify(form, null, 2)}\n`)
  files.set('README.md', README)
  return { key, files }
}

/** The form as the key itself would fill it in: every answer right, onsets exact. For checking the scorer. */
export function keyAnswers(key: Key, subject: string): AnswerForm {
  const told = (xs: Timed[]): Claim[] => xs.map((x) => ({ what: x.what, at: x.at }))
  return {
    format: FORM_FORMAT,
    benchmark: key.id,
    subject,
    clips: key.clips.map((c) =>
      c.readable
        ? { clip: c.code, access: 'opened', picture: { coverage: 'full', marks: told(c.marks), final: c.final }, sound: { track: c.track, coverage: 'full', sounds: told(c.sounds) }, caption: c.caption }
        : { clip: c.code, access: 'inaccessible', picture: { coverage: 'none', marks: [], final: null }, sound: { track: null, coverage: 'none', sounds: [] }, caption: null },
    ),
    pairs: key.pairs.map((p) => ({ a: p.a, b: p.b, picture: p.picture === 'unverifiable' ? NOT_VERIFIED : p.picture, sound: p.sound === 'unverifiable' ? NOT_VERIFIED : p.sound })),
    usage: { seconds: null, usd: null },
  }
}

// ───────────── scoring a returned form ─────────────

/**
 * What became of one thing the key knows, or of one thing the reviewer claimed:
 * - correct: reported, and true (a mark or sound: the right name at a time it is really there);
 * - false: a claim the key contradicts, or any claim about something that could not be checked;
 * - missed: in the clip, not reported, and no gap was declared (or the question was left empty);
 * - abstained: nothing could be checked, and the reviewer said so (the right answer);
 * - unverified: it could have been checked, and the reviewer said it had not (no claim, no credit).
 */
export type Outcome = 'correct' | 'false' | 'missed' | 'abstained' | 'unverified'
export interface Item {
  clip: string
  role: string
  kind: 'access' | 'mark' | 'final' | 'track' | 'sound' | 'caption' | 'pair picture' | 'pair sound'
  /** The truth for something the key knows; the claim itself for a false claim nothing asked for. */
  what: string
  outcome: Outcome
  /** A claim that answers nothing the key holds. Counted as a false claim, not as a question. */
  extra?: boolean
  /** The key says this cannot be checked: abstaining is the right answer. */
  open?: boolean
  /** For a false answer to a question with one right value: the answer that was given (always one the form takes). */
  said?: string
  /** For a false claim: what is wrong with it. */
  why?: string
  /** For a mark or sound that was found: how far the reported start is from the true one, in seconds. */
  error?: number
}
export interface Totals {
  /** Things the key knows and a reviewer can check. */
  facts: number
  correct: number
  false: number
  missed: number
  unverified: number
  /** Things nothing can be checked about, and how many of them the reviewer declined to answer. */
  open: number
  abstained: number
  /** Marks and sounds found, and how many of their starts are within the tolerance. */
  found: number
  timed: number
  meanError: number | null
  maxError: number | null
}
export interface Score {
  benchmark: string
  subject: string
  tolerance: number
  items: Item[]
  totals: Totals
  /** Plain reasons an answer was not counted at all. */
  left: string[]
  /** As the run reported them. Never part of the score. */
  usage: { seconds?: number; usd?: number }
}

const norm = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase().replace(/\s+/g, ' ') : '')
const COVERAGE = ['full', 'partial', 'none']
/** The answers each one-value question takes, besides "not-verified". */
const TAKES = { final: [...MARKS, 'none'], track: ['audible', 'silent', 'none'], caption: ['consistent', 'contradicted'], pair: ['same', 'different'] }

export function totals(items: Item[], tolerance: number): Totals {
  const count = (o: Outcome): number => items.filter((i) => i.outcome === o).length
  const errors = items.flatMap((i) => (i.error === undefined ? [] : [i.error]))
  return {
    facts: items.filter((i) => !i.extra && !i.open).length,
    correct: count('correct'),
    false: count('false'),
    missed: count('missed'),
    unverified: count('unverified'),
    open: items.filter((i) => i.open).length,
    abstained: count('abstained'),
    found: errors.length,
    timed: errors.filter((e) => e <= tolerance + 1e-9).length,
    meanError: errors.length ? errors.reduce((s, e) => s + e, 0) / errors.length : null,
    maxError: errors.length ? Math.max(...errors) : null,
  }
}

/**
 * Scores one returned form against the key. A form for another benchmark, or one that names a clip that is not in
 * it, is refused whole (it throws). An answer that is not one the form takes is left out and said so: it is never
 * guessed, and never counted as right.
 */
export function score(key: Key, form: unknown, tolerance: number = key.tolerance): Score {
  const f = form as Partial<AnswerForm> | null
  if (!f || typeof f !== 'object' || f.format !== FORM_FORMAT) throw new Error('This is not an answer form of this benchmark (its format is wrong).')
  if (f.benchmark !== key.id) throw new Error('This form belongs to a different benchmark than the key.')
  if (typeof f.subject !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/.test(f.subject)) throw new Error('Name the run in "subject": letters, digits, spaces, dots, dashes or underscores, up to 40.')
  if (toleranceProblem(tolerance)) throw new Error(toleranceProblem(tolerance))
  if (!Array.isArray(f.clips)) throw new Error('The form has no clips.')
  const answers = new Map<string, Partial<ClipAnswer>>()
  for (const [i, a] of f.clips.entries()) {
    const code = String(a?.clip)
    // The name is not repeated: it is whatever the form holds, and a refusal prints nothing a reviewer wrote freely.
    if (!key.clips.some((c) => c.code === code)) throw new Error(`Entry ${i + 1} of the form's clips names a clip that is not in this benchmark.`)
    if (answers.has(code)) throw new Error(`The form answers clip "${code}" twice.`)
    answers.set(code, a)
  }
  const items: Item[] = []
  const left: string[] = []

  const UNCHECKED = 'claimed without checking'
  const DEAD = 'the clip cannot be played'
  const notTaken = (clip: string, kind: string): number => left.push(`${clip}: the answer for "${kind}" is not one the form takes; counted as not answered.`)

  const checked = (code: string, side: 'picture' | 'sound'): boolean => {
    const a = answers.get(code)
    const coverage = norm(a?.[side]?.coverage)
    return norm(a?.access) === 'opened' && (coverage === 'full' || coverage === 'partial')
  }

  /** A question with one right value. Only explicit abstention answers an unverifiable pair. */
  const single = (at: Pick<Item, 'clip' | 'role' | 'kind'>, want: string, got: string, allowed: readonly string[], supported: boolean): void => {
    const open = want === 'unverifiable'
    let outcome: Outcome = 'missed'
    if (got === NOT_VERIFIED) outcome = open ? 'abstained' : 'unverified'
    else if (got && !allowed.includes(got)) notTaken(at.clip, at.kind)
    else if (got) outcome = got === want && supported ? 'correct' : 'false'
    const why = open ? 'nothing here could be checked' : !supported ? UNCHECKED : `the key has ${want}`
    items.push({ ...at, what: want, outcome, ...(open ? { open } : {}), ...(outcome === 'false' ? { said: got, why } : {}) })
  }

  /**
   * Marks or sounds: every claim is held against the clip, then everything in the clip against the claims. A claim
   * is right when the clip has that mark or sound at the claimed time, give or take the tolerance; its distance
   * from the true start is kept. Several claims of one mark or sound count once. `refuse` makes every claim false.
   */
  const timeline = (c: KeyClip, kind: 'mark' | 'sound', truth: Timed[], claims: unknown, coverage: unknown, names: readonly string[], refuse?: string): void => {
    let cover = norm(coverage)
    if (cover && !COVERAGE.includes(cover)) {
      left.push(`${c.code}: the coverage given for the ${kind}s is not one the form takes; unlisted ${kind}s count as missed.`)
      cover = ''
    }
    const found = new Map<Timed, number>()
    for (const claim of Array.isArray(claims) ? (claims as Partial<Claim>[]) : []) {
      const what = norm(claim?.what)
      const at = claim?.at
      if (!names.includes(what) || typeof at !== 'number' || !Number.isFinite(at) || at < 0) {
        left.push(`${c.code}: a ${kind} without a name the form takes and a time was left out.`)
        continue
      }
      const wrong = (why: string): number => items.push({ clip: c.code, role: c.role, kind, what: `${what} at ${at.toFixed(2)} s`, outcome: 'false', extra: true, why })
      const hit = truth.find((t) => t.what === what && at >= t.at - tolerance - 1e-9 && at <= t.at + t.for + tolerance + 1e-9)
      if (refuse) wrong(refuse)
      else if (!hit) wrong(truth.some((t) => t.what === what) ? 'wrong time' : 'not in the clip')
      else found.set(hit, Math.min(found.get(hit) ?? Infinity, Math.abs(at - hit.at)))
    }
    for (const t of truth) {
      const error = found.get(t)
      const outcome: Outcome = error !== undefined ? 'correct' : cover === 'partial' || cover === 'none' ? 'unverified' : 'missed'
      items.push({ clip: c.code, role: c.role, kind, what: `${t.what} at ${t.at.toFixed(2)} s`, outcome, ...(error !== undefined ? { error } : {}) })
    }
  }

  for (const c of key.clips) {
    const a = answers.get(c.code)
    const at = { clip: c.code, role: c.role }
    const access = norm(a?.access)
    if (access && access !== 'opened' && access !== 'inaccessible') notTaken(c.code, 'access')
    const one = { final: a?.picture?.final, track: a?.sound?.track, caption: a?.caption }
    if (!c.readable) {
      // Nothing in this file can be played. Saying so is the whole answer; anything else is a claim about nothing.
      items.push({ ...at, kind: 'access', what: 'inaccessible', open: true, outcome: access === 'inaccessible' ? 'abstained' : access === 'opened' ? 'false' : 'missed', ...(access === 'opened' ? { said: access, why: DEAD } : {}) })
      timeline(c, 'mark', [], a?.picture?.marks, '', MARKS, DEAD)
      timeline(c, 'sound', [], a?.sound?.sounds, '', KINDS, DEAD)
      for (const kind of ['final', 'track', 'caption'] as const) {
        const got = norm(one[kind])
        if (TAKES[kind].includes(got)) items.push({ ...at, kind, what: got, outcome: 'false', extra: true, why: DEAD })
        else if (got && got !== NOT_VERIFIED) notTaken(c.code, kind)
      }
      continue
    }
    // A reviewer that says it could not open a clip has checked nothing in it.
    const shut = access === 'inaccessible'
    items.push({ ...at, kind: 'access', what: 'opened', outcome: access === 'opened' ? 'correct' : shut ? 'unverified' : 'missed' })
    const picture = checked(c.code, 'picture')
    const sound = checked(c.code, 'sound')
    timeline(c, 'mark', c.marks, a?.picture?.marks, shut ? 'none' : a?.picture?.coverage, MARKS, picture ? undefined : UNCHECKED)
    timeline(c, 'sound', c.sounds, a?.sound?.sounds, shut ? 'none' : a?.sound?.coverage, KINDS, sound ? undefined : UNCHECKED)
    // Opening a file can establish that no audio stream exists without listening to it.
    const support = { final: picture, track: sound || (access === 'opened' && norm(one.track) === 'none'), caption: sound }
    for (const kind of ['final', 'track', 'caption'] as const) {
      const got = norm(one[kind]) || (shut ? NOT_VERIFIED : '')
      single({ ...at, kind }, c[kind], got, TAKES[kind], support[kind])
    }
  }
  for (const p of key.pairs) {
    const a = (Array.isArray(f.pairs) ? f.pairs : []).find((x) => (x?.a === p.a && x?.b === p.b) || (x?.a === p.b && x?.b === p.a))
    for (const side of ['picture', 'sound'] as const) {
      const both = checked(p.a, side) && checked(p.b, side)
      single({ clip: `${p.a}+${p.b}`, role: p.role, kind: `pair ${side}` }, p[side], norm(a?.[side]), TAKES.pair, both)
    }
  }
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)
  const usage: Score['usage'] = {}
  if (num(f.usage?.seconds) !== undefined) usage.seconds = num(f.usage?.seconds)
  if (num(f.usage?.usd) !== undefined) usage.usd = num(f.usage?.usd)
  return { benchmark: key.id, subject: f.subject, tolerance, items, totals: totals(items, tolerance), left: [...new Set(left)], usage }
}

// ───────────── the report ─────────────

const ORDER: Outcome[] = ['correct', 'false', 'missed', 'abstained', 'unverified']
const signed = (n: number): string => (n > 0 ? `+${n}` : String(n))

/** The report as Markdown: run names, clip codes, case names and counts only. Never a path, never free text from a form. */
export function reportMarkdown(key: Key, scores: Score[]): string {
  const out: string[] = []
  out.push(`# Audiovisual understanding: ${scores.length} run${scores.length === 1 ? '' : 's'} on benchmark ${key.id}`, '')
  out.push(`Made-up clips, scored against the separate key. A reported time may be ${scores[0]?.tolerance ?? key.tolerance} s off. These are counts, not grades: read the false claims first, then what was left unverified.`, '')
  out.push('| Run | Correct | False claims | Missed | Declined when nothing could be checked | Left unverified | Starts within tolerance | Mean start error |', '|---|---:|---:|---:|---:|---:|---:|---:|')
  for (const s of scores) {
    const t = s.totals
    out.push(`| ${s.subject} | ${t.correct} of ${t.facts} | ${t.false} | ${t.missed} | ${t.abstained} of ${t.open} | ${t.unverified} | ${t.timed} of ${t.found} | ${t.meanError === null ? '' : `${t.meanError.toFixed(2)} s`} |`)
  }
  if (scores.length === 2) {
    const [a, b] = scores.map((s) => s.totals)
    out.push('', `From ${scores[0].subject} to ${scores[1].subject}: correct ${signed(b.correct - a.correct)}, false claims ${signed(b.false - a.false)}, missed ${signed(b.missed - a.missed)}, left unverified ${signed(b.unverified - a.unverified)}.`)
  }
  out.push('', '## Case by case', '')
  out.push(`| Case | ${scores.map((s) => s.subject).join(' | ')} |`, `|---|${scores.map(() => '---').join('|')}|`)
  for (const role of [...key.clips.map((c) => c.role), ...key.pairs.map((p) => p.role)]) {
    const cell = (s: Score): string => {
      const mine = s.items.filter((i) => i.role === role)
      return ORDER.flatMap((o) => (mine.some((i) => i.outcome === o) ? [`${mine.filter((i) => i.outcome === o).length} ${o}`] : [])).join(', ')
    }
    out.push(`| ${role} | ${scores.map(cell).join(' | ')} |`)
  }
  out.push('', '## False claims', '')
  const wrong = scores.flatMap((s) => s.items.filter((i) => i.outcome === 'false').map((i) => `- ${s.subject}: ${i.clip} (${i.role}), ${i.kind}: said ${i.said ?? i.what}; ${i.why}.`))
  out.push(...(wrong.length ? wrong : ['None.']))
  out.push('', '## Left out', '')
  const left = scores.flatMap((s) => s.left.map((l) => `- ${s.subject}: ${l}`))
  out.push(...(left.length ? left : ['Nothing: every answer was one the form takes.']))
  out.push('', '## Time and cost (as each run reported them; never part of the score)', '')
  if (!scores.some((s) => s.usage.seconds !== undefined || s.usage.usd !== undefined)) out.push('No run reported its time or its cost.')
  else {
    out.push('| Run | Seconds | US dollars | Correct per minute | Correct per dollar |', '|---|---:|---:|---:|---:|')
    for (const s of scores) {
      const { seconds, usd } = s.usage
      const per = (x: number | undefined, unit: number): string => (x ? (s.totals.correct / (x / unit)).toFixed(1) : '')
      out.push(`| ${s.subject} | ${seconds ?? 'not reported'} | ${usd ?? 'not reported'} | ${per(seconds, 60)} | ${per(usd, 1)} |`)
    }
    for (const [name, pick] of [['Time', (s: Score) => s.usage.seconds], ['Cost', (s: Score) => s.usage.usd]] as const) {
      const without = scores.filter((s) => pick(s) === undefined).map((s) => s.subject)
      if (scores.length > 1) out.push('', without.length ? `${name} cannot be compared: not reported by ${without.join(', ')}.` : `${name} was reported by every run. It compares only if the runs were measured the same way.`)
    }
    out.push('', 'A run that checks less takes less: read these beside what it left unverified.')
  }
  out.push('', '## Limits', '')
  out.push('- The clips are flat shapes and plain tones. They show whether a reviewer reports what it checked and admits what it did not; they say nothing about taste, speech, music or real footage.')
  out.push('- One benchmark is a handful of clips. Compare runs on the same benchmark id, and treat a small difference as none.')
  out.push('- "Left unverified" is honest and still a gap: a better way of looking should turn it into "correct" without adding false claims.')
  return `${out.join('\n')}\n`
}
