// The change that broke a check, found by trying (10.0, G8): what counts as the same failure, which changes are the
// likeliest, which belong together, how to get from many to one in few runs, and the two lines the agent reads. No model
// and nothing guessed: an answer is only given when the check was seen to pass without the change and to fail with it.
// Pure; the copy it is tried in is src/main/culprit/copy.ts.
import { redact } from './trace'

/** At most this often is the check run, and for this long. */
export const MOST_RUNS = 8
/** What an agent writes to have it looked for. */
export const FIND = /^\s*find-change\s+(\S[\s\S]*)$/
export const MOST_MS = 10 * 60_000

// ───────────── is it the same failure ─────────────

export interface Failure { /** Tests, or errors with their place, that failed. */ names: string[]; /** AssertionError, TS2345. */ kinds: string[]; /** Words of the lines that speak of an error. */ lines: string[]; text: string }

// eslint-disable-next-line no-control-regex
const COLOUR = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
/** Without what differs from run to run: times, numbers, hashes, folders. */
const plain = (s: string): string => s.replace(/\(?\b\d+(?:\.\d+)? ?m?s\b\)?/g, '').replace(/\b[0-9a-f]{7,64}\b/gi, '#').replace(/(?:[A-Za-z]:)?(?:[\\/][\w.@ -]+)+[\\/]/g, '').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase()
const NAMES: RegExp[] = [
  /^\s*[✖✗×✕]\s+(.+?)(?:\s+\(?\d+(?:\.\d+)? ?m?s\)?)?\s*$/, /^\s*not ok \d+ -? ?(.+)$/, /^\s*●\s+(.+)$/, /^\s*FAIL\s+(\S.*)$/, /^FAILED\s+(\S+)/, /^(?:FAIL|ERROR):\s+(.+)$/, /^\s*--- FAIL: (\S+)/, /^test (.+) \.\.\. FAILED/,
  /^(.+?)[(:]\d+[,:]\d+\)?:?\s+(?:-\s+)?error(?: TS\d+)?\b/,
]
const KIND = /\b([A-Z]\w*(?:Error|Exception)|TS\d{4}|error\[E\d+\]|E\d{4})\b/g

export function failureOf(output: string): Failure {
  const text = output.replace(COLOUR, '')
  const names = new Set<string>()
  const lines = new Set<string>()
  for (const l of text.split(/\r?\n/)) {
    const name = NAMES.map((re) => re.exec(l)?.[1]).find(Boolean)
    // "✖ failing tests:" is a heading.
    if (name && !/^failing tests:?$|^tests? failed$/i.test(name.trim())) names.add(plain(name))
    if (/error|exception|fail|assert|cannot|not found|undefined|expected/i.test(l)) lines.add(plain(l))
  }
  return { names: [...names], kinds: [...new Set([...text.matchAll(KIND)].map((m) => m[1]))], lines: [...lines].filter((l) => l.length > 12), text }
}

const meet = (a: string[], b: string[]): boolean => a.some((x) => b.includes(x))
/** Half a change breaks things in ways of its own: what does not start at all is not the test that fails. */
export function sameFailure(was: Failure, now: Failure): boolean {
  if (was.kinds.length && now.kinds.length && !meet(was.kinds, now.kinds)) return false
  if (was.names.length || now.names.length) return meet(was.names, now.names)
  return meet(was.lines, now.lines)
}

// ───────────── which are likely ─────────────

const NO_CODE = /\.(?:md|mdx|markdown|txt|rst|adoc|png|jpe?g|gif|svg|webp|ico|pdf|log)$|(?:^|\/)(?:LICENSE|CHANGELOG|AUTHORS|NOTICE)$/i
/** How likely a file of words is that nothing reads. */
export const PAPER = 0.02
const EXTS = ['', '.js', '.ts', '.tsx', '.jsx', '.mjs', '.cjs', '.py', '.json', '.vue', '.svelte', '/index.js', '/index.ts', '/index.tsx', '/__init__.py']
const up = (p: string): string => p.split('/').slice(0, -1).join('/')
const joined = (dir: string, rel: string): string => {
  const out = dir ? dir.split('/') : []
  for (const w of rel.split('/')) if (w === '..') out.pop(); else if (w && w !== '.') out.push(w)
  return out.join('/')
}

/** The files of the project a file names: what it takes in, and what it reads by a path of its own. */
export function namedIn(file: string, text: string, has: (p: string) => boolean): string[] {
  const out = new Set<string>()
  const add = (base: string): void => {
    const p = EXTS.map((e) => base + e).find((x) => x !== file && has(x)) ?? (/\.[cm]?jsx?$/.test(base) ? [base.replace(/js(x?)$/, 'ts$1')].find(has) : undefined)
    if (p) out.add(p)
  }
  for (const m of text.matchAll(/['"`]([^'"`\n\s]{2,200})['"`]/g)) {
    if (/^\.\.?\//.test(m[1])) add(joined(up(file), m[1]))
    else if (m[1].includes('/') || /\.\w{1,5}$/.test(m[1])) add(m[1].replace(/^[@~]\//, 'src/').replace(/^\//, ''))
  }
  for (const m of text.matchAll(/^\s*(?:from\s+([.\w]+)\s+import\s+([\w, ]+)|import\s+([\w.]+))/gm)) {
    const from = m[1] ?? m[3] ?? ''
    const dots = /^\.*/.exec(from)![0].length
    let dir = up(file)
    for (let i = 1; i < dots; i++) dir = up(dir)
    const base = `${dots && dir ? `${dir}/` : ''}${from.slice(dots).replace(/\./g, '/')}`
    add(base)
    for (const w of (m[2] || '').split(',')) if (w.trim()) add(base ? `${base}/${w.trim()}` : w.trim())
  }
  return [...out]
}

/**
 * How likely each file is to hold the cause: what the failure names first, then what those files take in, step by step.
 * Only a reason to try something earlier: what is found is always found by running the check.
 */
export function likely(f: Failure, files: string[], read: (p: string) => string | null): (p: string) => number {
  const all = new Set(files)
  const text = f.text.replace(/\\/g, '/')
  const near = new Map<string, number>()
  let ring = files.filter((p) => text.includes(p))
  if (!ring.length) {
    const name = f.names.find((n) => n.length > 5)
    if (name) ring = files.filter((p) => /test|spec/i.test(p) && !NO_CODE.test(p)).slice(0, 400).filter((p) => plain(read(p) || '').includes(name)).slice(0, 5)
  }
  let left = 400
  for (let step = 0; ring.length && step < 6; step++) {
    const next: string[] = []
    for (const p of ring) {
      if (near.has(p)) continue
      near.set(p, step)
      const s = left-- > 0 ? read(p) : null
      if (s !== null && s.length < 400_000) next.push(...namedIn(p, s, (x) => all.has(x)))
    }
    ring = next
  }
  return (p) => {
    const d = near.get(p)
    // Words and pictures, and nothing that failed reads them.
    if (d === undefined && NO_CODE.test(p)) return PAPER
    return d === undefined ? (near.size > 1 ? 0.15 : 1) : [6, 5, 4, 3, 2.5, 2][d] ?? 2
  }
}

// ───────────── the pieces of a change ─────────────

/** One place in one file: these lines instead of those. A file that is not text, or not there on one side, is one piece. */
export interface Piece { file: string; whole?: 'new' | 'gone' | 'other'; /** Lines of the old file, and of the new one: from, to (not included). */ a: [number, number]; b: [number, number]; was: string; now: string }

/** With their line ends, so that putting them back together gives the same bytes. */
export const linesOf = (s: string): string[] => s.match(/[^\n]*\n|[^\n]+$/g) || []

const MOST_CELLS = 4_000_000
export function hunks(x: string[], y: string[]): { a: [number, number]; b: [number, number] }[] {
  let top = 0
  while (top < x.length && top < y.length && x[top] === y[top]) top++
  let end = 0
  while (end < x.length - top && end < y.length - top && x[x.length - 1 - end] === y[y.length - 1 - end]) end++
  const n = x.length - top - end
  const m = y.length - top - end
  if (!n && !m) return []
  if (!n || !m || n * m > MOST_CELLS) return [{ a: [top, top + n], b: [top, top + m] }]
  const w = m + 1
  const best = new Uint32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i * w + j] = x[top + i] === y[top + j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1])
  const out: { a: [number, number]; b: [number, number] }[] = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && x[top + i] === y[top + j]) { i++; j++; continue }
    const from = [i, j]
    while ((i < n || j < m) && !(i < n && j < m && x[top + i] === y[top + j])) if (i < n && (j >= m || best[(i + 1) * w + j] >= best[i * w + j + 1])) i++; else j++
    const last = out.at(-1)
    // Nothing but a bracket in between: one place. An empty line parts two.
    const gap = last ? x.slice(last.a[1], top + from[0]) : []
    const parted = [x.slice(top + from[0], top + i), y.slice(top + from[1], top + j)].some((l) => l.length && !l[0].trim())
    if (last && !parted && gap.length && gap.length <= 2 && gap.every((l) => l.trim() && !/\w/.test(l))) { last.a[1] = top + i; last.b[1] = top + j } else out.push({ a: [top + from[0], top + i], b: [top + from[1], top + j] })
  }
  return out
}

/** `null`: no such file. Bytes that are no text come as one piece. */
export function piecesOf(file: string, was: string | null, now: string | null): Piece[] {
  if (was === now) return []
  if (was === null || now === null) return [{ file, whole: was === null ? 'new' : 'gone', a: [0, linesOf(was || '').length], b: [0, linesOf(now || '').length], was: was || '', now: now || '' }]
  if (was.includes('\0') || now.includes('\0')) return [{ file, whole: 'other', a: [0, 0], b: [0, 0], was: '', now: '' }]
  const x = linesOf(was)
  const y = linesOf(now)
  return hunks(x, y).map((h) => ({ file, ...h, was: x.slice(...h.a).join(''), now: y.slice(...h.b).join('') }))
}

/** The old file with some of its pieces in. */
export function withPieces(was: string | null, now: string | null, all: Piece[], some: ReadonlySet<Piece>): string | null {
  if (all.every((p) => some.has(p))) return now
  if (!all.some((p) => some.has(p))) return was
  const x = linesOf(was || '')
  let out = ''
  let at = 0
  for (const p of all) {
    out += x.slice(at, p.a[0]).join('') + (some.has(p) ? p.now : p.was)
    at = p.a[1]
  }
  return out + x.slice(at).join('')
}

const WORD = /[A-Za-z_$][\w$]{2,}/g
const wordsOf = (s: string): Set<string> => new Set(s.match(WORD) || [])
const MAKES = /\b(?:function\*?|const|let|var|class|def|fn|func|type|interface|enum|struct|trait|module|record)\s+([A-Za-z_$][\w$]*)/g
const madeIn = (s: string): Set<string> => new Set([...s.matchAll(MAKES)].map((m) => m[1]))
const takenIn = (s: string): Set<string> => new Set(s.split('\n').filter((l) => /^\s*(?:import|from|use|using|#include|.*\brequire\()/.test(l)).flatMap((l) => l.match(WORD) || []))
const stem = (p: string): string => p.split('/').pop()!.replace(/\.\w+$/, '')

/**
 * Which pieces cannot stand without which: who uses a new name needs the place that brings it, and a place that takes a
 * name away needs everybody who stops using it. Half of a renaming is broken by itself and says nothing.
 */
export function needsOf(pieces: Piece[], old: string): number[][] {
  const known = wordsOf(old)
  const now = pieces.map((p) => wordsOf(p.now))
  const was = pieces.map((p) => wordsOf(p.was))
  const need = pieces.map(() => new Set<number>())
  const users = (sets: Set<string>[], other: Set<string>[]): Map<string, number[]> => {
    const by = new Map<string, number[]>()
    sets.forEach((s, i) => { for (const w of s) if (!other[i].has(w)) by.set(w, [...(by.get(w) || []), i]) })
    return by
  }
  const starts = users(now, was)
  const stops = users(was, now)
  pieces.forEach((p, i) => {
    const link = (w: string, by: Map<string, number[]>, put: (j: number) => void): void => { for (const j of by.get(w) || []) if (j !== i) put(j) }
    for (const w of madeIn(p.now)) if (!known.has(w)) link(w, starts, (j) => need[j].add(i))
    for (const w of madeIn(p.was)) if (!now[i].has(w)) link(w, stops, (j) => need[i].add(j))
    for (const w of takenIn(p.now)) if (!was[i].has(w)) link(w, starts, (j) => { if (pieces[j].file === p.file) need[j].add(i) })
    for (const w of takenIn(p.was)) if (!now[i].has(w)) link(w, stops, (j) => { if (pieces[j].file === p.file) need[i].add(j) })
    if (p.whole === 'new' || p.whole === 'gone') {
      const name = new RegExp(`['"./]${stem(p.file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\.\\w+)?['"\\s]`)
      pieces.forEach((q, j) => {
        if (j === i) return
        if (p.whole === 'new' && name.test(q.now) && !name.test(q.was)) need[j].add(i)
        if (p.whole === 'gone' && name.test(q.was) && !name.test(q.now)) need[i].add(j)
      })
    }
  })
  return need.map((s) => [...s])
}

// ───────────── from many to one ─────────────

/** What a run of the check showed: passed, failed the same way, or failed in another. null: no more runs. */
export type Shown = 'green' | 'red' | 'other' | null
export type Tries<T> = (what: T) => Promise<Shown>
export interface Found { /** Seen to pass, and seen to fail. */ lo: number; hi: number }

/**
 * States in their order, the last one red. `weight[i]`: how likely the step from i-1 to i is. Ends with two states seen to
 * be green and red with as little as possible in between, or with why not. `left`: how many runs there are; one is kept
 * for each end that has not been seen, for without it nothing is known at all.
 */
export async function amongStates(weight: number[], tries: Tries<number>, first = 0, left = (): number => Infinity): Promise<Found | 'older' | 'steady' | 'elsewhere' | 'spent'> {
  const last = weight.length - 1
  let lo = first
  let hi = last
  let loSeen = false
  let hiSeen = false
  const odd = new Set<number>()
  const sum = (a: number, b: number): number => { let s = 0; for (let i = a + 1; i <= b; i++) s += weight[i]; return s }
  while (hi - lo > 1 && left() > Number(!loSeen) + Number(!hiSeen)) {
    const all = sum(lo, hi)
    let mid = -1
    let best = 0
    let mass = 0
    for (let i = lo + 1; i < hi; i++) {
      mass += weight[i]
      if (odd.has(i)) continue
      // What a run there would tell: the most in the middle, and little beside one that broke in a way of its own.
      const x = Math.min(1 - 1e-9, Math.max(1e-9, mass / all))
      const near = Math.min(...[...odd].map((o) => Math.abs(o - i)))
      const tells = -(x * Math.log2(x) + (1 - x) * Math.log2(1 - x)) * (1 - 0.85 * Math.exp((1 - near) / 4))
      if (tells > best) { best = tells; mid = i }
    }
    if (mid < 0) break
    const s = await tries(mid)
    if (s === null) break
    if (s === 'green') { lo = mid; loSeen = true } else if (s === 'red') { hi = mid; hiSeen = true } else odd.add(mid)
    // Nothing like it seen yet: does the last one fail in the copy at all?
    if (s === 'other' && odd.size === 2 && !loSeen && !hiSeen) {
      const end = await tries(hi)
      if (end !== 'red') return end === null ? 'spent' : 'elsewhere'
      hiSeen = true
    }
  }
  if (!hiSeen) {
    const s = await tries(hi)
    if (s !== 'red') return s === null ? 'spent' : s === 'green' ? 'steady' : 'elsewhere'
  }
  if (!loSeen) {
    const s = await tries(lo)
    if (s !== 'green') return s === null ? 'spent' : 'older'
  }
  return { lo, hi }
}

/**
 * Pieces that lie between a green and a red state. Tries some of them on top of what is known to be harmless, the
 * likeliest first and never half of what belongs together. What is left cannot be told apart, or there was no more time.
 */
export async function amongPieces(weight: number[], needs: number[][], tries: Tries<ReadonlySet<number>>): Promise<{ left: number[]; done: boolean }> {
  const fine = new Set<number>()
  let rest = weight.map((_, i) => i)
  const odd = new Set<string>()
  const key = (s: Iterable<number>): string => [...s].sort((a, b) => a - b).join()
  const closed = (i: number, into = new Set<number>()): Set<number> => {
    if (fine.has(i) || into.has(i)) return into
    into.add(i)
    for (const j of needs[i]) closed(j, into)
    return into
  }
  while (rest.length > 1) {
    const inside = new Set(rest)
    const units = rest.map((i) => [...closed(i)].filter((j) => inside.has(j)))
    const mass = (s: Iterable<number>): number => { let t = 0; for (const i of s) t += weight[i]; return t }
    const total = mass(rest)
    const order = rest.map((_, k) => k).sort((a, b) => weight[rest[b]] - weight[rest[a]] || units[a].length - units[b].length)
    const pick = (from: number): Set<number> => {
      const s = new Set<number>()
      for (const k of [...order.slice(from), ...order.slice(0, from)]) {
        const more = units[k].filter((j) => !s.has(j))
        if (!s.size || mass(s) + mass(more) <= total / 2 + 1e-9) for (const j of more) s.add(j)
      }
      return s
    }
    const without = (k: number): Set<number> => new Set(rest.filter((_, q) => !units[q].includes(rest[k])))
    let some: Set<number> | undefined
    const seen = (s: Set<number>): boolean => !s.size || s.size >= rest.length || odd.has(key([...fine, ...s]))
    for (let from = 0; from < order.length && !some; from++) for (const s of [pick(from), without(order[from]), new Set(units[order[from]])]) if (!seen(s)) { some = s; break }
    // Everything hangs together, or every way to split it breaks something else.
    if (!some) return { left: rest, done: true }
    const s = await tries(new Set([...fine, ...some]))
    if (s === null) return { left: rest, done: false }
    if (s === 'green') { for (const i of some) fine.add(i); rest = rest.filter((i) => !some.has(i)) } else if (s === 'red') rest = rest.filter((i) => some.has(i)); else odd.add(key([...fine, ...some]))
    if (odd.size > 3) return { left: rest, done: false }
  }
  return { left: rest, done: true }
}

// ───────────── the words ─────────────

export interface Place { file: string; /** In the file as it is now; 0 when it is not there any more. */ line: number; to?: number; was: string; now: string; whole?: Piece['whole'] }
export interface Culprit {
  /** One place, or several that only make sense together or could not be told apart in time. */
  places: Place[]
  /** Taken out of the project as it is now: the check passes, or something else breaks it as well. Not said: not tried. */
  alone?: boolean
  /** Several that belong together: the change is all of them. */
  together?: boolean
  /** The request it came with, and the commit. */
  request?: string
  /** No step of this chat is known to have made it: the person did, or something else. */
  outside?: boolean
  commit?: { sha: string; subject: string }
  runs: number
  ms: number
}

const quoted = (s: string, n: number): string => {
  const one = redact(s).replace(/\s+/g, ' ').trim().replace(/</g, '‹').replace(/>/g, '›')
  return JSON.stringify(one.length > n ? `${one.slice(0, n - 1)}…` : one)
}
const where = (p: Place): string => `${p.file}${p.line ? (p.to && p.to > p.line ? `, lines ${p.line} to ${p.to}` : `, line ${p.line}`) : ''}`
const and = (l: string[]): string => (l.length < 2 ? l[0] || '' : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)

/** For the agent: which change, and what it did. */
export function culpritNote(c: Culprit): string {
  const shown = c.places.slice(0, 4)
  const more = c.places.length - shown.length
  const names = `${shown.map(where).join('; ')}${more ? `; and ${more} more` : ''}`
  const from = [c.outside ? 'which no step of this chat is known to have made, so it may be the person’s own' : c.request ? `from the request ${quoted(c.request, 90)}` : '', c.commit ? `in commit ${c.commit.sha.slice(0, 9)} ${quoted(c.commit.subject, 80)}` : ''].filter(Boolean).join(', ')
  const one = c.places.length === 1
  const head = one ? `It is this change: ${names}` : c.together ? `It is these changes, which belong together: ${names}` : `It is one of these changes: ${names}`
  const p = c.places[0]
  const did = p.whole === 'new' ? 'That file is new.' : p.whole === 'gone' ? 'That file was deleted.' : p.whole ? '' : !p.was.trim() ? `Added there: ${quoted(p.now, 160)}.` : !p.now.trim() ? `Taken out there: ${quoted(p.was, 160)}.` : `There ${quoted(p.was, 160)} became ${quoted(p.now, 160)}.`
  const rest = c.alone === false ? ' It is not the only one: with it taken out, the check still fails.' : ''
  return `The app tried it out in a copy (${c.runs} ${c.runs === 1 ? 'run' : 'runs'}): before this change the check passes, with it it fails. ${head}${from ? `, ${from}` : ''}.${rest}${one && did ? `\n${did}` : ''}`
}

/** For the person: part of one quiet line. */
export function culpritWords(c: Culprit): string {
  const file = (p: Place): string => p.file.split('/').pop()!
  const files = [...new Set(c.places.map(file))]
  if (c.places.length === 1) return `It broke with a change in ${files[0]}${c.places[0].line ? `, line ${c.places[0].line}` : ''}`
  return files.length > 3 ? `It broke with a change in one of ${files.length} files` : `It broke with a change in ${c.together ? and(files) : files.join(' or ')}`
}
