// Diagnose: the person says what is going wrong ("my models make bad animations"); Cortex finds the
// notes that are likely behind it, with evidence, and marks them as tumors. Or it says, plainly, that
// the cause is not in the library.
//
// How it decides, in order:
//  1. What really happened. The caller hands in the chats: for each, whether the symptom came up in it,
//     whether it went badly there (the person complained, a turn failed, a task was retried), and which
//     library notes the agents read. A note read in most bad chats and few others is a prime suspect.
//  2. The notes themselves, all computed here without a model: notes about the subject (words), and
//     signals on each: outdated (marked superseded, expired, or older than a newer note on the same
//     subject), contradicts (two close notes give different numbers for the same thing), duplicate,
//     thin (a stub that others lean on), bad-link (a link between notes with nothing in common).
//  3. One model call over a compact pack (at most 12 candidates) writes the reasons and may drop or
//     keep suspects. Its answer is checked: a quote that is not a real line of the note is dropped,
//     links it wants cut must exist, notes it names must be in the pack, and likelihoods are capped
//     so a guess is never shown as certain. Without a model the evidence alone ranks, and says so.
//  4. No suspect with real evidence means inCortex 'no'. A tumor is never invented to look useful.
//
// No Electron and no app code here: the caller adapts its library, its chat index and its model.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { redact } from '../shared/trace'
import type {
  CortexDiagnosis,
  CortexEvidence,
  CortexLinkPair,
  CortexTumor,
  CortexTumorAction,
  CortexTumorKind,
  CortexTumorResult,
} from '../shared/cortex-types'
import { isStop, plain, words } from './text'

const DAY = 86_400_000
export const KINDS: CortexTumorKind[] = ['misleading', 'outdated', 'contradicts', 'duplicate', 'bad-link', 'thin', 'noise']
/** At most this many notes go to the model. */
export const PACK_SIZE = 12
/** No likelihood is ever shown above this: Cortex can be wrong. */
export const MAX_LIKELIHOOD = 0.9
/** Without a model's reading, the evidence alone never makes a note more than 'possible'. */
export const EVIDENCE_ONLY_MAX = 0.6
export const LIKELY = 0.65

export const sha1 = (s: string | Buffer): string => crypto.createHash('sha1').update(s).digest('hex')
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
const round2 = (x: number): number => Math.round(x * 100) / 100

// ───────────── the library, read as plain files ─────────────

export interface DNote {
  path: string
  title: string
  text: string
  body: string
  bodyLine: number
  props: Record<string, string>
  mtime: number
  hash: string
  /** When it was last made true: frontmatter updated, else created, else the file's time. */
  at: number
  words: number
  out: { target: string; line: number }[]
  links: Set<string>
  inlinks: Set<string>
  terms: Set<string>
}

const SKIP_DIRS = new Set(['node_modules'])

export function frontmatter(raw: string): { props: Record<string, string>; body: string; bodyLine: number } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw)
  if (!m) return { props: {}, body: raw, bodyLine: 0 }
  const props: Record<string, string> = {}
  let key = ''
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w -]*):\s*(.*)$/.exec(line)
    if (kv) {
      key = kv[1].trim().toLowerCase()
      let v = kv[2].trim()
      if (v.startsWith('[') && v.endsWith(']')) v = v.slice(1, -1)
      props[key] = v.replace(/^["']|["']$/g, '').trim()
    } else if (key && /^\s*-\s+/.test(line)) {
      const item = line.replace(/^\s*-\s+/, '').replace(/^["']|["']$/g, '').trim()
      props[key] = props[key] ? `${props[key]}, ${item}` : item
    }
  }
  return { props, body: raw.slice(m[0].length), bodyLine: m[0].split('\n').length - 1 }
}

/** The words that say what a text is about: no stop words, no numbers alone, a plural folded to its singular. */
export function topicTerms(text: string): Set<string> {
  const out = new Set<string>()
  for (const w of words(text)) {
    if (w.length < 3 || isStop(w) || /^\d+$/.test(w)) continue
    out.add(stem(w))
  }
  return out
}
const stem = (w: string): string => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)

function dateOf(s: string | undefined): number {
  if (!s) return 0
  const m = /\b(\d{4}-\d{2}-\d{2})/.exec(s)
  return m ? Date.parse(m[1]) || 0 : 0
}

/** Every Markdown note under root (folders starting with a dot are not notes: .cortex, .obsidian, .trash). */
export function scanLibrary(root: string, max = 20_000): Map<string, DNote> {
  const notes = new Map<string, DNote>()
  const walk = (dir: string): void => {
    let ents: fs.Dirent[]
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of ents) {
      if (notes.size >= max) return
      if (e.name.startsWith('.')) continue
      const abs = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(abs)
      } else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) {
        try {
          const raw = fs.readFileSync(abs, 'utf8')
          const st = fs.statSync(abs)
          const rel = path.relative(root, abs).split(path.sep).join('/')
          notes.set(rel, noteOf(rel, raw, st.mtimeMs))
        } catch {
          /* vanished or unreadable */
        }
      }
    }
  }
  walk(root)
  linkUp(notes)
  return notes
}

export function noteOf(rel: string, raw: string, mtime: number): DNote {
  const { props, body, bodyLine } = frontmatter(raw)
  const out: DNote['out'] = []
  let fence = false
  body.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    if (fence) return
    for (const m of line.matchAll(/!?\[\[([^\]|#\n]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) out.push({ target: m[1].trim(), line: bodyLine + i })
  })
  const title = path.posix.basename(rel, '.md')
  const at = dateOf(props.updated) || dateOf(props.modified) || dateOf(props.created) || dateOf(props.date) || mtime
  return {
    path: rel, title, text: raw, body, bodyLine, props, mtime, hash: sha1(raw), at,
    words: (body.match(/\S+/g) || []).length, out, links: new Set(), inlinks: new Set(),
    terms: topicTerms(`${title} ${title} ${body.replace(/\[\[[^\]]*\]\]/g, ' ')}`),
  }
}

function linkUp(notes: Map<string, DNote>): void {
  const byPath = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const n of notes.values()) {
    byPath.set(n.path.toLowerCase().replace(/\.md$/, ''), n.path)
    if (!byName.has(n.title.toLowerCase())) byName.set(n.title.toLowerCase(), n.path)
  }
  for (const n of notes.values()) {
    for (const l of n.out) {
      const hit = resolveIn(byPath, byName, l.target)
      if (hit && hit !== n.path) {
        n.links.add(hit)
        notes.get(hit)!.inlinks.add(n.path)
      }
    }
  }
}

function resolveIn(byPath: Map<string, string>, byName: Map<string, string>, ref: string): string | null {
  const t = ref.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase().replace(/\.md$/, '')
  return byPath.get(t) || byName.get(t.split('/').pop()!) || null
}

/** A reference written any way an agent writes one (a title, a path with or without .md, a full path inside root) as a note of the library. */
export function resolveRef(notes: Map<string, DNote>, ref: string, root?: string): string | null {
  let r = String(ref || '').trim().replace(/\\/g, '/')
  if (!r) return null
  if (root) {
    // The same folder can be written two ways: through a link (macOS: /var is /private/var) or as its real path.
    const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').replace(/^\/private(?=\/(?:var|tmp|etc)\/)/, '')
    const bases = new Set<string>()
    const addBase = (raw: string) => {
      const normalized = norm(raw).toLowerCase()
      bases.add(normalized)
      // The trace redacts before converting Windows separators. A run can span several
      // folders after slash normalization, so match the original spelling as well.
      bases.add(norm(redact(raw)).toLowerCase())
      bases.add(redact(normalized).toLowerCase())
    }
    addBase(root)
    try {
      addBase(fs.realpathSync.native(root))
    } catch {
      /* not on disk: the path as given */
    }
    const written = norm(r)
    const base = [...bases].find((b) => written.toLowerCase().startsWith(`${b}/`))
    if (base) r = written.slice(base.length + 1)
    else if (/^([a-z]:)?\//i.test(r)) return null
  }
  if (notes.has(r)) return r
  const t = r.toLowerCase().replace(/\.md$/, '')
  for (const n of notes.values()) if (n.path.toLowerCase().replace(/\.md$/, '') === t) return n.path
  const name = t.split('/').pop()!
  for (const n of notes.values()) if (n.title.toLowerCase() === name) return n.path
  return null
}

// ───────────── what happened in the chats ─────────────

export interface ChatEvidence {
  id: string
  title: string
  /** epoch ms of the latest thing seen in it */
  at: number
  /** The symptom came up in this chat. */
  matched: boolean
  /** It went badly here: the person complained about it, a turn failed, work was retried. */
  bad: boolean
  /** Why it counts as bad, in plain words. */
  why: string[]
  /** Library notes the agents read in it (relative paths). */
  reads: string[]
  /** The person's own words where the symptom came up, when there are some. */
  said?: string
}

/** Words that say something went wrong, in the person's message. English, Bosnian/Croatian/Serbian, German. */
const COMPLAINT = /\b(bad|wrong|broken|ugly|worse|worst|terrible|awful|horrible|poor|weird|off|again|still|not (?:what|right|good|working)|doesn'?t|didn'?t|isn'?t|won'?t|can'?t|fail(?:s|ed|ing)?|bug(?:gy)?|glitch\w*|jank\w*|choppy|stutter\w*|jitter\w*|messed|mess|garbage|useless|lo[sš]e|lo[sš]a|lo[sš]i|ne radi|opet|pogre[sš]n\w*|ru[zž]n\w*|gre[sš]k\w*|falsch|schlecht|kaputt)\b/i
/** An agent owning up: the person had said it was wrong. */
const APOLOGY = /\b(sorry|apologi[sz]e|you'?re right|my mistake|i was wrong|that was wrong|izvini|u pravu si)\b/i

/** Whether a message complains (the symptom's own words are complaint words already, so it is enough that they are there). */
export function complains(text: string, user: boolean): boolean {
  return user ? COMPLAINT.test(text) : APOLOGY.test(text)
}

/** Words of a symptom that only say "bad", not what about. "my models make bad animations" is about animations. */
const GENERIC = new Set(
  'answer answers reply replies response responses bad wrong broken poor ugly worse worst terrible awful weird keep keeps kept always never generate generating generated generates make makes making produce produces producing create creates creating output outputs result results thing things stuff model models agent agents team ai lately often sometime sometimes every time times really very quite lot lots seem seems look looks looking'.split(' '),
)

export function subjectTerms(symptom: string): string[] {
  const all = [...topicTerms(symptom)]
  const kept = all.filter((w) => !GENERIC.has(w))
  return kept.length ? kept : all
}

// ───────────── signals on notes ─────────────

export interface Signal {
  kind: CortexTumorKind
  /** 0 to 1 */
  weight: number
  evidence: CortexEvidence
  /** The other note, for outdated / contradicts / duplicate. */
  other?: string
}

/** A number with what it counts, as written: "24 fps", "300 ms", "15%", "2x". */
const MEASURE = /(\d+(?:[.,]\d+)?)\s?(%|fps|ms|px|kb|mb|gb|tb|hz|khz|khz|kbps|mbps|dpi|ppi|sec(?:ond)?s?|s|min(?:ute)?s?|h|hours?|days?|weeks?|months?|years?|x|frames?|steps?|tokens?|credits?|eur|usd|\$|€|k)\b/gi

interface Measure {
  value: string
  unit: string
  line: string
  /** Topic words on the line, to tell "24 fps for exports" from "60 fps for previews". */
  ctx: Set<string>
}

function unitOf(u: string): string {
  const x = u.toLowerCase()
  if (/^sec|^s$/.test(x)) return 's'
  if (/^min/.test(x)) return 'min'
  if (/^hours?$|^h$/.test(x)) return 'h'
  if (/^days?$/.test(x)) return 'day'
  if (/^frames?$/.test(x)) return 'frame'
  return x
}

/** What the line-by-line checks need of a note, worked out once per note. */
interface LineFacts {
  measures: Measure[]
  /** Lines that say what to do or not to do, with their topic words. */
  claims: { line: string; neg: boolean; terms: Set<string> }[]
  shingles?: Set<string>
}
const lineCache = new WeakMap<DNote, LineFacts>()
const NEG = /\b(never|don'?t|do not|avoid|no longer)\b/i

function factsOf(n: DNote): LineFacts {
  const have = lineCache.get(n)
  if (have) return have
  const measures: Measure[] = []
  const claims: LineFacts['claims'] = []
  let fence = false
  for (const raw of n.body.split(/\r?\n/).slice(0, 1500)) {
    if (/^\s*(```|~~~)/.test(raw)) fence = !fence
    const line = raw.trim()
    if (fence || /^(#|\|?\s*-{3,})/.test(line) || line.length < 8) continue
    const terms = topicTerms(line)
    if (measures.length < 120) for (const m of line.matchAll(MEASURE)) measures.push({ value: m[1].replace(',', '.'), unit: unitOf(m[2]), line, ctx: terms })
    if (terms.size >= 3 && claims.length < 400) claims.push({ line, neg: NEG.test(line), terms })
  }
  const f = { measures, claims }
  lineCache.set(n, f)
  return f
}

/** Two notes give different numbers for the same thing: the same unit, a different value, on lines about the same words. */
export function conflictsBetween(a: DNote, b: DNote): { a: string; b: string } | null {
  const fa = factsOf(a)
  const fb = factsOf(b)
  const ma = fa.measures
  const mb = fb.measures
  for (const x of ma) {
    for (const y of mb) {
      if (x.unit !== y.unit || x.value === y.value) continue
      // The two lines must be about the same thing, not merely share a word or two.
      let shared = 0
      for (const w of x.ctx) if (y.ctx.has(w)) shared++
      if (shared >= 3 && shared / (x.ctx.size + y.ctx.size - shared) >= 0.4) return { a: x.line, b: y.line }
    }
  }
  // Plain opposites on the same subject: "always X" against "never X", "use X" against "do not use X".
  for (const x of fa.claims) {
    for (const y of fb.claims) {
      if (x.neg === y.neg) continue
      let shared = 0
      for (const w of x.terms) if (y.terms.has(w)) shared++
      if (shared >= 3 && shared / (x.terms.size + y.terms.size - shared) >= 0.5) return { a: x.line, b: y.line }
    }
  }
  return null
}

export function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return n / (a.size + b.size - n)
}

/** Two near-identical notes that give a different figure on the same line ("3,200 units" against "3,000 units"). */
export function numberDiff(a: DNote, b: DNote): { a: string; b: string } | null {
  const NUM = /\d[\d.,:/-]*/g
  const HAS = /\d/
  const keyed = (n: DNote): Map<string, string[]> => {
    const m = new Map<string, string[]>()
    let fence = false
    for (const raw of n.body.split(/\r?\n/).slice(0, 1500)) {
      if (/^\s*(```|~~~)/.test(raw)) fence = !fence
      const line = raw.trim()
      if (fence || line.length < 8 || /^#/.test(line) || !HAS.test(line)) continue
      const k = line.replace(NUM, '#').toLowerCase()
      m.set(k, [...(m.get(k) || []), line])
    }
    return m
  }
  const ka = keyed(a)
  const kb = keyed(b)
  for (const [k, la] of ka) {
    const lb = kb.get(k)
    if (lb && !lb.some((x) => la.includes(x))) return { a: la[0], b: lb[0] }
  }
  return null
}

function shingles(text: string): Set<string> {
  const w = words(text.replace(/^---[\s\S]*?---/, ''))
  const out = new Set<string>()
  for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`)
  return out
}

const SUPERSEDED = /(\*\*superseded\b|\bsuperseded (?:by|on)\b|[(\[]superseded\b|\bsuperseded:|\boutdated\b|\bdeprecated\b|\bno longer (?:true|valid|used)\b)/i

/** What is wrong with a note, seen from the note and its neighbours alone. `about` scores how much each note is about the subject. */
export function signalsOf(n: DNote, notes: Map<string, DNote>, about: Map<string, number>, now: number, subject: string[] = []): Signal[] {
  const out: Signal[] = []
  const lines = n.body.split(/\r?\n/)
  if (n.props.superseded_by) out.push({ kind: 'outdated', weight: 0.9, evidence: { kind: 'stale', text: `The note says it is superseded by ${n.props.superseded_by}.` } })
  const until = n.props.valid_until || n.props['valid-until'] || n.props.expires
  if (until && dateOf(until) && dateOf(until) < now) out.push({ kind: 'outdated', weight: 0.8, evidence: { kind: 'stale', text: `It was valid until ${until}.` } })
  // A line the note marks as out of date counts only when it is about the subject: a big note always has one somewhere.
  const marked = lines.find((l) => SUPERSEDED.test(l) && l.trim().length > 12 && (!subject.length || subject.some((t) => hasTerm(topicTerms(l), t))))
  if (marked && !n.props.superseded_by) out.push({ kind: 'outdated', weight: 0.4, evidence: { kind: 'quote', text: 'The note itself marks something in it as out of date.', quote: marked.trim() } })

  // Its neighbours on the same subject: the notes about the subject that share most of its words.
  const near: { p: DNote; sim: number }[] = []
  for (const [p, s] of [...about].sort((a, b) => b[1] - a[1]).slice(0, 150)) {
    if (p === n.path || s <= 0) continue
    const o = notes.get(p)
    if (!o) continue
    const sim = overlap(n.terms, o.terms)
    if (sim >= 0.12) near.push({ p: o, sim })
  }
  near.sort((a, b) => b.sim - a.sim)
  for (const { p: o, sim } of near.slice(0, 8)) {
    const newer = o.at - n.at
    // Logs and journals are newest by nature and say everything once: not a note to be out of date against.
    const c = sim >= 0.15 && !isJournal(o) && !isJournal(n) ? conflictsBetween(n, o) : null
    if (c) {
      if (newer > 7 * DAY) {
        out.push({ kind: 'outdated', weight: 0.65, other: o.path, evidence: { kind: 'contradiction', text: `A newer note, ${o.title} (${isoDay(o.at)}), says otherwise; this one is from ${isoDay(n.at)}.`, path: o.path, quote: c.a } })
      } else if (newer >= -7 * DAY) {
        out.push({ kind: 'contradicts', weight: 0.55, other: o.path, evidence: { kind: 'contradiction', text: `${o.title} says something different about the same thing.`, path: o.path, quote: c.a } })
      }
      continue
    }
    const fn = factsOf(n)
    const fo = factsOf(o)
    fn.shingles ??= shingles(n.body)
    fo.shingles ??= shingles(o.body)
    const dup = overlap(fn.shingles, fo.shingles)
    if (dup >= 0.55 && n.words >= 20) {
      // The same note twice, but not the same figures: the one that makes two readers do different things.
      const nd = numberDiff(n, o)
      if (nd) out.push({ kind: 'contradicts', weight: 0.6, other: o.path, evidence: { kind: 'contradiction', text: `${o.title} says “${clip(nd.b.replace(/[.\s]+$/, ''), 90)}” where this note says “${clip(nd.a.replace(/[.\s]+$/, ''), 90)}”.`, path: o.path, quote: nd.a } })
      // The older or shorter of the two is the one to fold away.
      if (n.at < o.at || (n.at === o.at && n.words <= o.words)) out.push({ kind: 'duplicate', weight: 0.5 + Math.min(0.3, (dup - 0.55)), other: o.path, evidence: { kind: 'duplicate', text: `Says nearly the same as ${o.title} (${Math.round(dup * 100)}% of the wording).`, path: o.path } })
      continue
    }
    if (sim >= 0.3 && newer > 120 * DAY) out.push({ kind: 'outdated', weight: 0.35, other: o.path, evidence: { kind: 'stale', text: `${o.title} covers the same subject and is ${Math.round(newer / DAY)} days newer.`, path: o.path } })
  }

  // A stub: a few words that other notes, or a search for the subject, send agents to. A short note that says enough is not one.
  if ((n.words < 25 && (n.inlinks.size >= 1 || (about.get(n.path) || 0) >= 0.5)) || (n.words < 60 && n.inlinks.size >= 3)) out.push({ kind: 'thin', weight: 0.4 + Math.min(0.2, n.inlinks.size * 0.04), evidence: { kind: 'link', text: `Only ${n.words} words, yet ${n.inlinks.size} ${n.inlinks.size === 1 ? 'note links' : 'notes link'} to it: agents land on a stub.` } })

  // Links to notes that share nothing with it: they pull unrelated notes into what agents read.
  if (n.words >= 40 && !isJournal(n)) {
    for (const t of n.links) {
      const o = notes.get(t)
      if (!o || o.words < 40) continue
      if (overlap(n.terms, o.terms) < 0.02 && !(about.get(t) || 0)) {
        out.push({ kind: 'bad-link', weight: 0.35, other: t, evidence: { kind: 'link', text: `Links to ${o.title}, which has nothing in common with it.`, path: t } })
        break
      }
    }
  }
  if (n.links.size >= 40 && !isJournal(n) && (about.get(n.path) || 0) > 0) out.push({ kind: 'noise', weight: 0.3, evidence: { kind: 'link', text: `Links to ${n.links.size} notes: an agent that follows it reads a lot that is beside the point.` } })
  return out
}

/** A running log, a journal or a daily note: dated entries, not one claim to keep true. */
const isJournal = (n: DNote): boolean => /^(log|changelog|journal|inbox)$/i.test(n.title) || /^\d{4}-\d{2}-\d{2}$/.test(n.title) || /^(daily|journal|log)$/i.test(n.props.type || '')

const isoDay = (t: number): string => (t ? new Date(t).toISOString().slice(0, 10) : 'an unknown date')

// ───────────── how much each note is about the subject ─────────────

/** Words-only relevance, 0 to 1, of every note to the subject terms (rare words count most; the title counts extra). */
export function aboutness(notes: Map<string, DNote>, subject: string[]): Map<string, number> {
  const out = new Map<string, number>()
  if (!subject.length) return out
  const N = notes.size || 1
  const df = subject.map((t) => {
    let c = 0
    for (const n of notes.values()) if (hasTerm(n.terms, t)) c++
    return c
  })
  const idf = df.map((c) => Math.log(1 + N / (1 + c)))
  const total = idf.reduce((a, b) => a + b, 0) || 1
  for (const n of notes.values()) {
    let s = 0
    const title = topicTerms(n.title)
    subject.forEach((t, i) => {
      if (hasTerm(n.terms, t)) s += idf[i] * (hasTerm(title, t) ? 1.5 : 1)
    })
    if (s > 0) out.set(n.path, Math.min(1, s / (total * 1.2)))
  }
  return out
}
const hasTerm = (set: Set<string>, t: string): boolean => {
  if (set.has(t)) return true
  if (t.length < 5) return false
  for (const w of set) if (w.length >= 5 && (w.startsWith(t) || t.startsWith(w))) return true
  return false
}

// ───────────── the diagnosis ─────────────

export interface Candidate {
  path: string
  title: string
  about: number
  /** Bad chats that read it, and other chats in the window that read it. */
  badReads: string[]
  goodReads: string[]
  /** 0 to 1: how much more it was read where things went wrong. */
  lift: number
  signals: Signal[]
  score: number
}

export interface DiagnoseInput {
  symptom: string
  notes: Map<string, DNote>
  chats: ChatEvidence[]
  /** The library's own search (words and meaning), best first, when there is one. */
  searched?: { path: string; score: number }[]
  /** One answer from a model, or null when none may be asked. */
  ask?: ((system: string, prompt: string) => Promise<string | null>) | null
  now?: number
  /** "path\nkind" → note hash when it was dismissed. */
  dismissed?: Record<string, string>
  progress?: (p: { phase: 'chats' | 'notes' | 'judging'; done: number; total: number; message?: string }) => void
  id?: string
}

export function tumorId(p: string, kind: CortexTumorKind): string {
  return `t_${sha1(`${p}\n${kind}`).slice(0, 12)}`
}

export function rankCandidates(input: DiagnoseInput): { cands: Candidate[]; about: Map<string, number>; bad: ChatEvidence[]; matched: ChatEvidence[] } {
  const now = input.now ?? Date.now()
  const { notes } = input
  const subject = subjectTerms(input.symptom)
  const about = aboutness(notes, subject)
  // The library's own search counts as being about the subject too (it also finds by meaning).
  ;(input.searched || []).slice(0, 20).forEach((h, i) => {
    if (!notes.has(h.path)) return
    about.set(h.path, Math.max(about.get(h.path) || 0, 0.75 - i * 0.025))
  })
  const matched = input.chats.filter((c) => c.matched)
  const bad = matched.filter((c) => c.bad)
  const good = input.chats.filter((c) => !(c.bad && c.matched))
  const readBy = new Map<string, { bad: string[]; good: string[] }>()
  for (const c of input.chats) {
    for (const r of new Set(c.reads)) {
      if (!notes.has(r)) continue
      const e = readBy.get(r) || { bad: [], good: [] }
      ;(c.bad && c.matched ? e.bad : e.good).push(c.id)
      readBy.set(r, e)
    }
  }
  // Candidates: what is about the subject, and what was read where things went wrong.
  const pool = new Set<string>([...about.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([p]) => p))
  for (const [p, r] of readBy) if (r.bad.length) pool.add(p)
  const cands: Candidate[] = []
  for (const p of pool) {
    const n = notes.get(p)!
    const r = readBy.get(p) || { bad: [], good: [] }
    const B = bad.length
    const G = Math.max(1, good.length)
    const badShare = B ? r.bad.length / B : 0
    const goodShare = r.good.length / G
    // How much more often it was read where it went wrong than elsewhere.
    const lift = B && r.bad.length ? Math.max(0, Math.min(1, badShare - goodShare * 0.8)) * Math.min(1, r.bad.length / 2) : 0
    const signals = signalsOf(n, notes, about, now, subject).filter((s) => !(input.dismissed && input.dismissed[`${p}\n${s.kind}`] === n.hash))
    const sig = signals.reduce((m, s) => Math.max(m, s.weight), 0)
    const a = about.get(p) || 0
    const score = 0.35 * a + 0.4 * lift + 0.35 * sig + (sig && lift ? 0.1 : 0)
    cands.push({ path: p, title: n.title, about: a, badReads: r.bad, goodReads: r.good, lift, signals, score })
  }
  cands.sort((x, y) => y.score - x.score || x.path.localeCompare(y.path))
  return { cands, about, bad, matched }
}

/** A suspect worth naming without a model: a concrete problem in a note about the subject, or a clear pattern in what was read. */
function suspect(c: Candidate, badCount: number, about: Map<string, number>): boolean {
  const sig = c.signals.reduce((m, s) => Math.max(m, s.weight), 0)
  const readPattern = c.badReads.length >= 2 && c.lift >= 0.4 && badCount >= 2
  // Read where it went wrong, with something wrong in it; or a clear pattern of reads.
  if ((sig >= 0.35 && c.badReads.length > 0 && c.lift > 0 && c.about > 0) || readPattern) return true
  // Never read where it went wrong: only a note that says itself it is out of date, and is about the subject.
  // (A word-level contradiction alone is for a model to judge, not for the evidence to claim.)
  if (c.about >= 0.4 && c.signals.some((s) => s.kind === 'outdated' && s.evidence.kind === 'stale' && s.weight >= 0.8)) return true
  // Two notes on the subject that repeat or contradict each other: the notes are the evidence, no chat is needed.
  return c.about >= ON_SUBJECT && c.signals.some((s) => (s.kind === 'duplicate' || s.kind === 'contradicts') && !!s.other && (about.get(s.other) || 0) >= ON_SUBJECT)
}
/** How much a note must be about the subject to be named for what it says next to another note, with no chat to go by. */
const ON_SUBJECT = 0.3

function kindOf(c: Candidate): CortexTumorKind {
  const top = [...c.signals].sort((a, b) => b.weight - a.weight)[0]
  return top ? top.kind : 'misleading'
}

function readEvidence(c: Candidate, bad: ChatEvidence[], matched: ChatEvidence[]): CortexEvidence[] {
  if (!c.badReads.length) return []
  const byId = new Map(bad.map((b) => [b.id, b]))
  const out: CortexEvidence[] = [{ kind: 'read-in-bad-chat', text: `Read in ${c.badReads.length} of the ${bad.length} chats where this went wrong${c.goodReads.length ? `, and in ${c.goodReads.length} other${c.goodReads.length === 1 ? '' : 's'}` : ', and in no other chat'}.` }]
  for (const id of c.badReads.slice(0, 3)) {
    const ch = byId.get(id)
    if (ch) out.push({ kind: 'read-in-bad-chat', text: ch.why[0] ? `${ch.why[0]}.` : 'The symptom came up here.', chatId: ch.id, chatTitle: ch.title, at: ch.at, quote: ch.said ? clip(ch.said, 200) : undefined })
  }
  void matched
  return out
}

function rewireFor(c: Candidate, kind: CortexTumorKind, notes: Map<string, DNote>, about: Map<string, number>): CortexTumor['rewire'] | undefined {
  const sig = c.signals.find((s) => s.kind === kind && s.other)
  if (kind === 'bad-link' && sig?.other) return { cut: [{ source: c.path, target: sig.other }], add: [] }
  if ((kind === 'outdated' || kind === 'duplicate' || kind === 'contradicts') && sig?.other && notes.has(sig.other)) {
    // Notes on the subject that lead agents to this one: point them at the better note instead.
    const n = notes.get(c.path)!
    const from = [...n.inlinks].filter((p) => p !== sig.other && !notes.get(p)?.links.has(sig.other!)).sort((a, b) => (about.get(b) || 0) - (about.get(a) || 0)).slice(0, 2)
    if (!from.length) return undefined
    const better = notes.get(sig.other)!.title
    return { cut: from.map((s) => ({ source: s, target: c.path })), add: from.map((s) => ({ source: s, target: sig.other!, why: `${better} is the current note on this.` })) }
  }
  return undefined
}

function hintFor(kind: CortexTumorKind, c: Candidate, notes: Map<string, DNote>): string {
  const other = c.signals.find((s) => s.kind === kind)?.other
  const o = other ? notes.get(other)?.title : undefined
  switch (kind) {
    case 'outdated':
      return o ? `Bring it in line with ${o}, or mark it superseded by it.` : 'Update what changed and date it, or mark it superseded.'
    case 'contradicts':
      return o ? `Settle which is right with ${o}, and say so in both.` : 'Settle the claim that disagrees with the other note.'
    case 'duplicate':
      return o ? `Fold what is unique into ${o} and remove this one.` : 'Fold it into the other note.'
    case 'thin':
      return 'Say what an agent needs to do this right, or remove the stub.'
    case 'bad-link':
      return 'Cut the link that joins unrelated subjects.'
    case 'noise':
      return 'Keep only the links that bear on the subject.'
    default:
      return 'Correct the instruction that leads agents the wrong way.'
  }
}

function whyFor(kind: CortexTumorKind, c: Candidate, symptom: string, notes: Map<string, DNote>): string {
  const other = c.signals.find((s) => s.kind === kind)?.other
  const o = other ? notes.get(other)?.title : undefined
  const read = c.badReads.length ? ` Agents read it in ${c.badReads.length} of the chats where "${clip(symptom, 60)}" happened.` : ''
  switch (kind) {
    case 'outdated':
      return `${c.title} looks out of date${o ? `: ${o} is newer and says something different` : ''}. An agent that reads it follows the old version.${read}`
    case 'contradicts':
      return `${c.title} and ${o || 'another note'} disagree on the same point, so what happens depends on which one gets read.${read}`
    case 'duplicate':
      return `Two copies of the same thing drift apart, so people and agents end up following different versions.${read}`
    case 'thin':
      return `${c.title} is a stub that other notes point to; an agent that lands on it learns almost nothing and guesses.${read}`
    case 'bad-link':
      return `${c.title} links to ${o || 'a note'} on an unrelated subject, which pulls the wrong material into what agents read.${read}`
    case 'noise':
      return `${c.title} links to so much that following it buries what matters.${read}`
    default:
      return `${c.title} was read much more often where this went wrong than elsewhere; what it tells agents may be steering them wrong.${read}`
  }
}

export const JUDGE_SYSTEM = `You help a person find which notes in their knowledge library ("Cortex") are making their AI agents go wrong. The person described a symptom. You get the evidence: chats where it happened, and candidate notes, each with signals computed by the app and the lines of the note.

Name a note only when the evidence supports it: it was read where things went wrong, and what it says could plausibly lead to the symptom (out of date, contradicting another note, a duplicate that drifted, a thin stub, a link that pulls in the wrong material, or plainly misleading advice). Often the cause is NOT in the notes (the prompt, the model, the tools, the person's request): then say so and name nothing. Never name a note to look helpful.

For each note you name:
- "id": the candidate's id (c1, c2 ...), exactly.
- "kind": one of misleading, outdated, contradicts, duplicate, bad-link, thin, noise.
- "likelihood": 0 to 1, how likely this note is behind the symptom. Above 0.65 only with direct evidence (read in most bad chats AND a line that says the wrong thing).
- "why": two or three plain sentences: what is wrong in the note and how it leads to the symptom.
- "rewriteHint": one sentence: what a rewrite would change.
- "quote": one line copied EXACTLY, character for character, from that note's lines below, that shows the problem. Leave it "" if no single line does. Never paraphrase.
- "cut": links to remove, as [{"source": path, "target": path}], only links listed for that note. "add": links to add, as [{"source": path, "target": path, "why": "..."}], only between notes in the list. Usually both are empty.

Answer with one JSON object and nothing else:
{"inCortex": "yes" | "maybe" | "no", "verdict": "two plain sentences for the person: what you found, or why the cause is probably elsewhere", "tumors": [ ... ]}`

/** The evidence pack for the model: the symptom, the chats, and at most PACK_SIZE candidates with their lines. */
export function packFor(symptom: string, cands: Candidate[], notes: Map<string, DNote>, bad: ChatEvidence[], matched: ChatEvidence[], chatsLooked: number): string {
  const parts: string[] = [`Symptom, in the person's words: "${symptom}"`]
  parts.push(`Chats looked at: ${chatsLooked}. The symptom came up in ${matched.length}; it went wrong in ${bad.length}.`)
  bad.slice(0, 6).forEach((b, i) => parts.push(`  bad chat ${i + 1} "${clip(b.title, 60)}": ${b.why.join('; ')}${b.said ? ` · the person: "${clip(b.said, 160)}"` : ''}`))
  cands.slice(0, PACK_SIZE).forEach((c, i) => {
    const n = notes.get(c.path)!
    const lines = linesFor(n, c, 22)
    parts.push(
      [
        `\n[c${i + 1}] ${c.title} · path: ${c.path} · updated ${isoDay(n.at)} · ${n.words} words`,
        `  read in ${c.badReads.length} of ${bad.length} bad chats, ${c.goodReads.length} other chats`,
        c.signals.length ? `  signals: ${c.signals.map((s) => `${s.kind} (${s.evidence.text}${s.evidence.quote ? ` "${clip(s.evidence.quote, 120)}"` : ''})`).join(' | ')}` : '  signals: none',
        n.links.size ? `  links to: ${[...n.links].slice(0, 12).join(', ')}` : '',
        '  lines:',
        ...lines.map((l) => `    | ${l}`),
      ].filter(Boolean).join('\n'),
    )
  })
  return parts.join('\n')
}

/** The lines of a note worth showing: those about the subject or flagged by a signal first, in note order. */
function linesFor(n: DNote, c: Candidate, max: number): string[] {
  const all = n.body.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim().length > 2)
  const quotes = new Set(c.signals.map((s) => s.evidence.quote).filter(Boolean) as string[])
  if (all.length <= max) return all.map((l) => clip(l, 300))
  const keep = new Set<number>()
  all.forEach((l, i) => {
    if (quotes.has(l.trim())) keep.add(i)
  })
  for (let i = 0; i < all.length && keep.size < max; i++) if (/^#/.test(all[i]) || i < 4) keep.add(i)
  const measured = new RegExp(MEASURE.source, 'i')
  for (let i = 0; i < all.length && keep.size < max; i++) if (measured.test(all[i])) keep.add(i)
  for (let i = 0; i < all.length && keep.size < max; i++) keep.add(i)
  return [...keep].sort((a, b) => a - b).map((i) => clip(all[i], 300))
}

/** Whether a quote is really in the note: the same characters as one of its lines, or a run of at least 16 characters inside one. */
export function verbatimIn(text: string, quote: string): boolean {
  const q = String(quote || '').trim()
  if (q.length < 6) return false
  const lines = text.split(/\r?\n/).map((l) => l.trim())
  if (lines.includes(q)) return true
  return q.length >= 16 && lines.some((l) => l.includes(q))
}

interface Judged {
  inCortex?: string
  verdict?: string
  tumors?: { id?: string; kind?: string; likelihood?: number; why?: string; rewriteHint?: string; quote?: string; cut?: { source?: string; target?: string }[]; add?: { source?: string; target?: string; why?: string }[] }[]
}

export function readJudged(raw: string | null): Judged | null {
  if (!raw) return null
  const s = raw.indexOf('{')
  const e = raw.lastIndexOf('}')
  if (s < 0 || e <= s) return null
  try {
    const j = JSON.parse(raw.slice(s, e + 1)) as Judged
    return j && typeof j === 'object' ? j : null
  } catch {
    return null
  }
}

export interface DiagnoseResult {
  diagnosis: CortexDiagnosis
  /** For each tumor, the note's hash when it was named. */
  hashes: Record<string, string>
  /** What the checks of the model's answer threw away. */
  dropped: string[]
}

export async function diagnose(input: DiagnoseInput): Promise<DiagnoseResult> {
  const started = Date.now()
  const now = input.now ?? Date.now()
  const id = input.id || `d_${sha1(`${input.symptom}\n${now}`).slice(0, 10)}`
  const { notes } = input
  input.progress?.({ phase: 'notes', done: 0, total: notes.size, message: `Reading ${notes.size} notes` })
  const { cands, about, bad, matched } = rankCandidates(input)
  input.progress?.({ phase: 'notes', done: notes.size, total: notes.size })
  const looked = { chats: input.chats.length, chatsWithSymptom: matched.length, notes: Math.min(cands.length, PACK_SIZE), judged: false }
  const dropped: string[] = []
  const hashes: Record<string, string> = {}
  const make = (c: Candidate, kind: CortexTumorKind, likelihood: number, why: string, hint: string, extra: CortexEvidence[], rewire?: CortexTumor['rewire']): CortexTumor => {
    const tid = tumorId(c.path, kind)
    hashes[tid] = notes.get(c.path)!.hash
    const sigEv = c.signals.filter((s) => s.kind === kind).sort((a, b) => b.weight - a.weight).slice(0, 2).map((s) => s.evidence)
    const evidence = [...extra, ...readEvidence(c, bad, matched), ...sigEv].filter((e, i, a) => a.findIndex((x) => x.text === e.text && x.quote === e.quote) === i).slice(0, 8)
    const lk = round2(Math.max(0.05, Math.min(MAX_LIKELIHOOD, likelihood)))
    return { id: tid, path: c.path, title: c.title, kind, likelihood: lk, confidence: lk >= LIKELY ? 'likely' : 'possible', why, evidence, rewriteHint: hint, rewire, state: 'open', diagnosisId: id, at: now }
  }

  // Evidence alone: the suspects, ranked, never more than 'possible'.
  const evidenceOnly = (): CortexTumor[] =>
    cands
      .filter((c) => suspect(c, bad.length, about))
      .slice(0, 4)
      .map((c) => {
        const kind = kindOf(c)
        const sig = c.signals.reduce((m, s) => Math.max(m, s.weight), 0)
        const lk = Math.min(EVIDENCE_ONLY_MAX, 0.2 + 0.3 * sig + 0.3 * c.lift + 0.1 * c.about)
        return make(c, kind, lk, whyFor(kind, c, input.symptom, notes), hintFor(kind, c, notes), [], rewireFor(c, kind, notes, about))
      })

  let tumors: CortexTumor[] = []
  let verdict = ''
  let inCortex: CortexDiagnosis['inCortex'] = 'no'
  const packed = cands.slice(0, PACK_SIZE)
  let judged: Judged | null = null
  if (input.ask && packed.length) {
    input.progress?.({ phase: 'judging', done: 0, total: 1, message: 'A model is reading the evidence' })
    try {
      judged = readJudged(await input.ask(JUDGE_SYSTEM, packFor(input.symptom, packed, notes, bad, matched, input.chats.length)))
    } catch {
      judged = null
    }
    input.progress?.({ phase: 'judging', done: 1, total: 1 })
  }
  if (judged && Array.isArray(judged.tumors)) {
    looked.judged = true
    const seen = new Set<string>()
    for (const t of judged.tumors.slice(0, 6)) {
      const m = /^c(\d+)$/.exec(String(t.id || '').trim())
      const c = m ? packed[Number(m[1]) - 1] : undefined
      if (!c) {
        dropped.push(`named a note that was not in the evidence (${String(t.id)})`)
        continue
      }
      const kind = KINDS.includes(t.kind as CortexTumorKind) ? (t.kind as CortexTumorKind) : kindOf(c)
      const key = `${c.path}\n${kind}`
      if (seen.has(key) || (input.dismissed && input.dismissed[key] === notes.get(c.path)!.hash)) continue
      seen.add(key)
      const n = notes.get(c.path)!
      const extra: CortexEvidence[] = []
      if (t.quote && String(t.quote).trim()) {
        if (verbatimIn(n.body, String(t.quote))) extra.push({ kind: 'quote', text: 'The line in the note:', quote: String(t.quote).trim() })
        else dropped.push(`a quote for ${c.title} that is not in the note`)
      }
      // Without direct evidence a model's word alone does not make a note 'likely'.
      const direct = c.badReads.length >= 1 && (extra.length > 0 || c.signals.some((s) => s.weight >= 0.5))
      const strong = c.signals.some((s) => s.weight >= 0.7)
      const cap = direct ? MAX_LIKELIHOOD : strong ? 0.75 : EVIDENCE_ONLY_MAX
      const lk = Math.min(cap, Number.isFinite(Number(t.likelihood)) ? Number(t.likelihood) : 0.4)
      const cut: CortexLinkPair[] = []
      for (const x of t.cut || []) {
        const s = notes.get(String(x?.source))
        if (s && s.links.has(String(x?.target))) cut.push({ source: s.path, target: String(x!.target) })
        else dropped.push('a link to cut that does not exist')
      }
      const add: (CortexLinkPair & { why: string })[] = []
      for (const x of t.add || []) {
        const s = notes.get(String(x?.source))
        if (s && notes.has(String(x?.target)) && String(x?.target) !== s.path && !s.links.has(String(x?.target))) add.push({ source: s.path, target: String(x!.target), why: clip(String(x?.why || ''), 200) })
        else dropped.push('a link to add between notes that are not there')
      }
      const rewire = cut.length || add.length ? { cut, add } : rewireFor(c, kind, notes, about)
      tumors.push(make(c, kind, lk, clip(String(t.why || '').trim(), 700) || whyFor(kind, c, input.symptom, notes), clip(String(t.rewriteHint || '').trim(), 240) || hintFor(kind, c, notes), extra, rewire))
    }
    tumors.sort((a, b) => b.likelihood - a.likelihood)
    tumors = tumors.slice(0, 4)
    inCortex = tumors.some((t) => t.confidence === 'likely') ? 'yes' : tumors.length ? 'maybe' : 'no'
    const said = clip(String(judged.verdict || '').trim(), 600)
    verdict = said && (tumors.length || judged.inCortex === 'no') ? said : summary(inCortex, tumors, input.chats.length, matched.length, bad.length, packed.length, true)
    if (!tumors.length && inCortex === 'no' && said && judged.inCortex !== 'no') verdict = summary('no', [], input.chats.length, matched.length, bad.length, packed.length, true)
  } else {
    tumors = evidenceOnly()
    inCortex = tumors.length ? 'maybe' : 'no'
    verdict = summary(inCortex, tumors, input.chats.length, matched.length, bad.length, packed.length, false)
  }
  const diagnosis: CortexDiagnosis = { id, symptom: input.symptom, at: now, elapsedMs: Date.now() - started, looked, verdict, inCortex, tumors }
  return { diagnosis, hashes, dropped }
}

function summary(inCortex: CortexDiagnosis['inCortex'], tumors: CortexTumor[], chats: number, matched: number, bad: number, notes: number, judged: boolean): string {
  const noun = (n: number, w: string): string => `${n} ${n === 1 ? w : `${w}s`}`
  const read = notes ? `Cortex read the ${notes === 1 ? 'note' : `${notes} notes`} closest to it.` : 'I found no note about it.'
  const chat = !chats
    ? 'There are no recent chats to go by.'
    : !matched
      ? `None of your ${noun(chats, 'recent chat')} mention it.`
      : `It came up in ${matched} of ${noun(chats, 'recent chat')}${bad ? ` and went wrong in ${bad}` : ''}.`
  const looked = `${chat} ${read}`
  if (inCortex === 'no') return `${looked} Nothing in ${notes === 1 ? 'it' : 'them'} looks wrong, so the cause is probably not in your notes. If an AI agent is going wrong, look at the request, the prompt, the model or the tools.`
  const names = tumors.map((t) => t.title)
  const list = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  if (inCortex === 'yes') return `${looked} ${list} ${tumors.length === 1 ? 'is' : 'are'} likely behind it.`
  return `${looked} ${list} might be part of it${judged ? '' : ', going by the notes'}; none is certain.`
}

// ───────────── the state kept beside the notes: <library>/.cortex/diagnoses.json ─────────────

export interface RemovedEntry {
  tumorId: string
  path: string
  /** Where it was moved, relative to the library. */
  to: string
  at: number
  hash: string
}

export interface DiagnoseState {
  v: 1
  last: CortexDiagnosis | null
  /** Every tumor ever named, latest version, with the note's hash when it was named. */
  tumors: Record<string, CortexTumor & { hash: string }>
  /** "path\nkind" → the note's hash when it was dismissed: it stays dismissed until the note changes. */
  dismissed: Record<string, string>
  removed: Record<string, RemovedEntry>
}

export class DiagnoseStore {
  constructor(readonly root: string) {}

  get dir(): string {
    return path.join(this.root, '.cortex')
  }
  private get file(): string {
    return path.join(this.dir, 'diagnoses.json')
  }

  load(): DiagnoseState {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8')) as DiagnoseState
      if (s && s.v === 1) return { v: 1, last: s.last || null, tumors: s.tumors || {}, dismissed: s.dismissed || {}, removed: s.removed || {} }
    } catch {
      /* none yet */
    }
    return { v: 1, last: null, tumors: {}, dismissed: {}, removed: {} }
  }

  save(s: DiagnoseState): void {
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(s, null, 1))
    fs.renameSync(tmp, this.file)
  }

  /** Keeps a new diagnosis: its tumors open, earlier tumors of other notes left as they were. */
  record(r: DiagnoseResult): DiagnoseState {
    const s = this.load()
    for (const t of r.diagnosis.tumors) s.tumors[t.id] = { ...t, hash: r.hashes[t.id] || '' }
    // A note that was open in the last diagnosis and is not named now is no longer suspected.
    if (s.last) for (const t of s.last.tumors) if (!r.diagnosis.tumors.some((x) => x.id === t.id) && s.tumors[t.id]?.state === 'open') delete s.tumors[t.id]
    s.last = r.diagnosis
    this.save(s)
    return s
  }

  /** Open tumors whose note is still there. */
  open(): CortexTumor[] {
    const s = this.load()
    return Object.values(s.tumors)
      .filter((t) => t.state === 'open' && fs.existsSync(path.join(this.root, t.path)))
      .map(strip)
      .sort((a, b) => b.likelihood - a.likelihood)
  }

  update(s: DiagnoseState, t: CortexTumor & { hash: string }): CortexTumor {
    s.tumors[t.id] = t
    if (s.last) s.last = { ...s.last, tumors: s.last.tumors.map((x) => (x.id === t.id ? strip(t) : x)) }
    this.save(s)
    return strip(t)
  }
}

const strip = (t: CortexTumor & { hash?: string }): CortexTumor => {
  const { hash: _h, ...rest } = t
  return rest
}

// ───────────── acting on a tumor ─────────────

export type SaveFn = (rel: string, text: string, expectedHash: string) => { ok: boolean; conflict?: boolean; error?: string; hash?: string }

/** A hash-locked write: refused when the file is not what the hash says any more. */
export function lockedWrite(root: string): SaveFn {
  return (rel, text, expectedHash) => {
    const abs = safeAbs(root, rel)
    if (!abs) return { ok: false, error: 'That path is not inside the library.' }
    let onDisk: string
    try {
      onDisk = fs.readFileSync(abs, 'utf8')
    } catch {
      return { ok: false, error: 'The note is not there any more.' }
    }
    if (sha1(onDisk) !== expectedHash) return { ok: false, conflict: true }
    const tmp = `${abs}.cortex-${process.pid}.tmp`
    fs.writeFileSync(tmp, text, 'utf8')
    fs.renameSync(tmp, abs)
    return { ok: true, hash: sha1(text) }
  }
}

function safeAbs(root: string, rel: string): string | null {
  const r = String(rel || '').replace(/\\/g, '/')
  if (!r || r.split('/').includes('..') || path.isAbsolute(r) || /^[a-z]:/i.test(r)) return null
  const abs = path.resolve(root, r)
  const base = path.resolve(root)
  return abs.toLowerCase().startsWith(base.toLowerCase() + path.sep) ? abs : null
}

/**
 * The longest note a rewrite is asked for, in characters (about 20k tokens). The whole note always goes to the model:
 * a note cut short would come back cut short, and applying that would lose the rest of it. A longer note is refused.
 */
export const REWRITE_MAX_CHARS = 80_000

export const REWRITE_SYSTEM = `You correct one note in a person's knowledge library. The app found it is likely making their AI agents go wrong, and says why. Rewrite the note so it is right: fix or remove what is wrong, keep everything that is still true, keep the person's voice, language, headings, links and frontmatter. Do not add facts you were not given; where something is uncertain, say so in the note. Answer in exactly this form and nothing else:
SUMMARY: one sentence on what you changed
<<<NOTE
the whole corrected note
NOTE>>>`

export function readRewrite(raw: string | null, before: string): { after: string; summary: string } | null {
  if (!raw) return null
  const m = /<<<NOTE\r?\n([\s\S]*?)\r?\nNOTE>>>/.exec(raw)
  if (!m) return null
  let after = m[1]
  const summary = (/SUMMARY:\s*(.+)/.exec(raw)?.[1] || '').trim()
  if (!after.trim() || after.trim() === before.trim()) return null
  // The frontmatter is the person's: kept as it was when the rewrite dropped it.
  const fm = /^﻿?---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/.exec(before)?.[0]
  if (fm && !/^﻿?---\r?\n/.test(after)) after = fm + after.replace(/^\s+/, '')
  if (before.endsWith('\n') && !after.endsWith('\n')) after += '\n'
  // A rewrite that throws most of the note away is not a correction.
  if (after.length < before.length * 0.35 && before.length > 400) return null
  return { after, summary: clip(summary || 'Corrected what the diagnosis found.', 240) }
}

export interface ActHost {
  store: DiagnoseStore
  /** Hash-locked save through the window's library, so its view stays right. Defaults to a plain locked write. */
  save?: SaveFn
  ask?: ((system: string, prompt: string) => Promise<string | null>) | null
  now?: () => number
  /** Told after a note was written or moved, so the indexes see it at once. */
  changed?: (rel: string) => void
}

/** Cuts the link to `target` from a note's text, keeping the words it showed. */
export function cutLink(text: string, target: string, notes?: Map<string, DNote>): string {
  const want = target.toLowerCase().replace(/\.md$/, '')
  const name = want.split('/').pop()!
  return text.replace(/(!?)\[\[([^\]|#\n]+)(#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (all, bang: string, ref: string, _h: string, alias: string | undefined) => {
    const r = ref.trim().replace(/\\/g, '/').toLowerCase().replace(/\.md$/, '')
    const hit = r === want || r.split('/').pop() === name || (notes ? resolveRef(notes, ref) === target : false)
    if (!hit || bang) return all
    return alias?.trim() || ref.split('/').pop()!.trim()
  })
}

export function addLink(text: string, target: string, title: string): string {
  const ref = target.replace(/\.md$/, '')
  const line = `- [[${ref}|${title}]]`
  return `${text}${text.endsWith('\n') ? '' : '\n'}${line}\n`
}

export async function act(host: ActHost, id: string, action: CortexTumorAction): Promise<CortexTumorResult> {
  const { store } = host
  const s = store.load()
  const t = s.tumors[id]
  if (!t) throw new Error('That note is no longer in the list. Diagnose again to see where things stand.')
  const now = host.now ? host.now() : Date.now()
  const save = host.save || lockedWrite(store.root)
  const abs = safeAbs(store.root, t.path)
  const read = (): string | null => {
    try {
      return abs ? fs.readFileSync(abs, 'utf8') : null
    } catch {
      return null
    }
  }
  const refused = (why: string): CortexTumorResult => ({ tumor: strip(t), refused: why })
  switch (action?.do) {
    case 'propose-rewrite': {
      const before = read()
      if (before === null) return refused('The note is not there any more.')
      if (!host.ask) return refused('No model is available to write a proposal. Edit the note yourself, or try again later.')
      if (before.length > REWRITE_MAX_CHARS) return refused(`This note is too long to rewrite in one go (${Math.round(before.length / 1000)}k characters). Edit the part the evidence points to yourself, or split the note first.`)
      const ev = t.evidence.map((e) => `- ${e.text}${e.quote ? ` "${e.quote}"` : ''}${e.path ? ` (${e.path})` : ''}`).join('\n')
      const others = [...new Set(t.evidence.map((e) => e.path).filter(Boolean) as string[])].slice(0, 2).map((p) => {
        try {
          return `\n--- ${p} (for reference, do not copy it whole) ---\n${clip(fs.readFileSync(path.join(store.root, p), 'utf8'), 4000)}`
        } catch {
          return ''
        }
      })
      const prompt = `What is wrong (${t.kind}): ${t.why}\nWhat a rewrite should change: ${t.rewriteHint}\nEvidence:\n${ev}${others.join('')}\n\n--- The note to correct: ${t.path} (the whole note) ---\n${before}`
      let raw: string | null = null
      try {
        raw = await host.ask(REWRITE_SYSTEM, prompt)
      } catch {
        raw = null
      }
      const r = readRewrite(raw, before)
      if (!r) return refused(raw === null ? 'No model is available to write a proposal right now.' : 'The proposal that came back was not usable. Try again, or edit the note yourself.')
      // A much shorter proposal may be right (a note that rambled), but the person must see that it drops text.
      const shorter = before.length > 2000 ? 1 - r.after.length / before.length : 0
      const summary = shorter >= 0.3 ? `${r.summary} It is ${Math.round(shorter * 100)}% shorter than the note now: check that nothing you need was dropped.` : r.summary
      return { tumor: strip(t), proposal: { before, after: r.after, summary, hash: sha1(before) } }
    }
    case 'apply-rewrite': {
      const text = String(action.text ?? '')
      if (!text.trim()) return refused('An empty note is not saved. To take the note out, remove it.')
      const r = save(t.path, text, String(action.hash || ''))
      if (!r.ok) return refused(r.conflict ? 'The note was changed after the proposal was made. Nothing was saved; look at it again.' : r.error || 'The note could not be saved.')
      host.changed?.(t.path)
      return { tumor: store.update(s, { ...t, state: 'rewritten', hash: r.hash || sha1(text) }) }
    }
    case 'apply-rewire': {
      const cuts = (action.cut || []).filter((p) => p && p.source && p.target)
      const adds = (action.add || []).filter((p) => p && p.source && p.target)
      if (!cuts.length && !adds.length) return refused('There is no link to cut or add.')
      const notes = scanLibrary(store.root)
      const bySource = new Map<string, { cut: string[]; add: string[] }>()
      for (const c of cuts) (bySource.get(c.source) || bySource.set(c.source, { cut: [], add: [] }).get(c.source)!).cut.push(c.target)
      for (const a of adds) (bySource.get(a.source) || bySource.set(a.source, { cut: [], add: [] }).get(a.source)!).add.push(a.target)
      const problems: string[] = []
      let wrote = 0
      for (const [src, w] of bySource) {
        const n = notes.get(src)
        if (!n) {
          problems.push(`${src} is not there`)
          continue
        }
        let text = n.text
        for (const target of w.cut) {
          const next = cutLink(text, target, notes)
          if (next === text) problems.push(`${n.title} no longer links to ${target}`)
          text = next
        }
        for (const target of w.add) {
          const o = notes.get(target)
          if (!o) problems.push(`${target} is not there`)
          else if (!n.links.has(target)) text = addLink(text, target, o.title)
        }
        if (text === n.text) continue
        const r = save(src, text, n.hash)
        if (!r.ok) problems.push(r.conflict ? `${n.title} changed while this ran; it was left as it is` : r.error || `${n.title} could not be saved`)
        else {
          wrote++
          host.changed?.(src)
        }
      }
      if (!wrote) return refused(problems.length ? `Nothing was changed: ${problems.join('; ')}.` : 'Nothing needed changing.')
      const tumor = store.update(s, { ...t, state: 'rewired' })
      return problems.length ? { tumor, refused: `Partly done: ${problems.join('; ')}.` } : { tumor }
    }
    case 'remove': {
      if (!abs || !fs.existsSync(abs)) return refused('The note is not there any more.')
      const raw = fs.readFileSync(abs)
      let to = path.posix.join('.cortex/removed', t.path)
      for (let i = 2; fs.existsSync(path.join(store.root, to)); i++) to = path.posix.join('.cortex/removed', t.path.replace(/\.md$/i, ` (${i}).md`))
      const dest = path.join(store.root, to)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.renameSync(abs, dest)
      const entry: RemovedEntry = { tumorId: t.id, path: t.path, to, at: now, hash: sha1(raw) }
      s.removed[t.id] = entry
      writeManifest(store, s)
      host.changed?.(t.path)
      return { tumor: store.update(s, { ...t, state: 'removed' }) }
    }
    case 'restore': {
      const e = s.removed[t.id]
      if (!e || t.state !== 'removed') return refused('This note was not removed.')
      const from = path.join(store.root, e.to)
      if (!abs) return refused('That path is not inside the library.')
      if (fs.existsSync(abs)) return refused(`A note is at ${t.path} again; move or rename it first.`)
      if (!fs.existsSync(from)) return refused('The removed copy is not there any more.')
      fs.mkdirSync(path.dirname(abs), { recursive: true })
      fs.renameSync(from, abs)
      delete s.removed[t.id]
      writeManifest(store, s)
      host.changed?.(t.path)
      return { tumor: store.update(s, { ...t, state: 'open' }) }
    }
    case 'dismiss': {
      const cur = read()
      s.dismissed[`${t.path}\n${t.kind}`] = cur === null ? t.hash : sha1(cur)
      return { tumor: store.update(s, { ...t, state: 'dismissed' }) }
    }
    default:
      throw new Error(`Unknown action ${JSON.stringify((action as { do?: unknown })?.do)}`)
  }
}

/** A readable list beside the removed notes, so a person can put one back by hand too. */
function writeManifest(store: DiagnoseStore, s: DiagnoseState): void {
  const dir = path.join(store.dir, 'removed')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(Object.values(s.removed), null, 1))
}

// ───────────── a demo diagnosis, for screens and screenshots ─────────────

/**
 * A realistic diagnosis built from the library's real notes, deterministic for a given library and
 * symptom: 2 to 4 tumors of different kinds, evidence rows and a rewire. Used by the scripted demo
 * team only; a real library always gets the real engine.
 */
export function demoDiagnosis(symptom: string, notes: Map<string, DNote>, now: number): DiagnoseResult {
  const id = `d_${sha1(`demo\n${symptom}`).slice(0, 10)}`
  const list = [...notes.values()].filter((n) => !/^agents\.md$/i.test(n.path)).sort((a, b) => b.inlinks.size + b.links.size - (a.inlinks.size + a.links.size) || a.path.localeCompare(b.path))
  const kinds: CortexTumorKind[] = ['outdated', 'contradicts', 'thin', 'bad-link']
  const lk = [0.78, 0.55, 0.41, 0.3]
  const hashes: Record<string, string> = {}
  const tumors: CortexTumor[] = list.slice(0, Math.min(4, Math.max(2, list.length))).map((n, i) => {
    const kind = kinds[i]
    const other = list[(i + 1) % list.length]
    const line = n.body.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 20 && !l.startsWith('#')) || ''
    const tid = tumorId(n.path, kind)
    hashes[tid] = n.hash
    const evidence: CortexEvidence[] = [
      { kind: 'read-in-bad-chat', text: `Read in ${3 - Math.min(2, i)} of the 4 chats where this went wrong, and in 1 other.` },
      { kind: 'read-in-bad-chat', text: 'The person said the result was wrong again.', chatId: 'demo-chat-1', chatTitle: 'Checkout page, second try', at: now - (i + 1) * DAY, quote: 'This is the same mistake as last time.' },
    ]
    if (line) evidence.push({ kind: 'quote', text: 'The line in the note:', quote: line })
    if (kind === 'outdated' || kind === 'contradicts') evidence.push({ kind: 'contradiction', text: `${other.title} says something different about the same thing.`, path: other.path })
    if (kind === 'bad-link') evidence.push({ kind: 'link', text: `Links to ${other.title}, which has little in common with it.`, path: other.path })
    const from = [...n.inlinks][0]
    const rewire: CortexTumor['rewire'] | undefined =
      kind === 'bad-link' ? { cut: [{ source: n.path, target: other.path }], add: [] } : kind === 'outdated' && from && from !== other.path ? { cut: [{ source: from, target: n.path }], add: [{ source: from, target: other.path, why: `${other.title} is the current note on this.` }] } : undefined
    const why = whyFor(kind, { path: n.path, title: n.title, about: 0.6, badReads: ['a', 'b'], goodReads: [], lift: 0.6, signals: [{ kind, weight: 0.6, other: other.path, evidence: evidence[0] }], score: 0 }, symptom, notes)
    return { id: tid, path: n.path, title: n.title, kind, likelihood: lk[i], confidence: lk[i] >= LIKELY ? 'likely' : 'possible', why, evidence, rewriteHint: hintFor(kind, { path: n.path, title: n.title, about: 0, badReads: [], goodReads: [], lift: 0, signals: [{ kind, weight: 0.6, other: other.path, evidence: evidence[0] }], score: 0 }, notes), rewire, state: 'open', diagnosisId: id, at: now }
  })
  const diagnosis: CortexDiagnosis = {
    id, symptom, at: now, elapsedMs: 1840,
    looked: { chats: 12, chatsWithSymptom: 5, notes: Math.min(notes.size, PACK_SIZE), judged: true },
    verdict: tumors.length ? `I looked at 12 chats (the symptom came up in 5, it went wrong in 4) and ${Math.min(notes.size, PACK_SIZE)} notes. ${tumors[0].title} is likely behind it; ${tumors.slice(1).map((t) => t.title).join(', ')} might be part of it.` : 'There are no notes to look at yet.',
    inCortex: tumors.length ? 'yes' : 'no',
    tumors,
  }
  return { diagnosis, hashes, dropped: [] }
}
