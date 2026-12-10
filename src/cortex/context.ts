// "Context": for a question and a token budget, the passages of the notes that answer it, not whole notes.
// An agent that is handed the right few paragraphs, with where they come from, does better than one that is
// handed a list of titles and must read whole notes to find them (and spends its context doing so).
//
// The vault finds and orders candidate passages (vault.context); this file packs them into the budget:
// near-duplicates out, overlapping line ranges out, a long passage cut to its part that matches the question.

import { plain, queryTerms, words } from './text'

export interface ContextPassage {
  path: string
  title: string
  /** Heading path of the passage, "Parent > Child". */
  heading?: string
  /** 1-based first and last line of the passage in the file: read(path, line) opens it there. */
  line: number
  endLine: number
  /** The passage itself, as written in the note. */
  text: string
  score: number
  /** Estimated tokens of the passage (about four characters a token). */
  tokens: number
}

export interface ContextResult {
  question: string
  passages: ContextPassage[]
  /** Estimated tokens of all passages together. */
  tokens: number
  /** Good passages were left out to keep to the budget. */
  more: boolean
}

export interface ContextOptions {
  /** Tokens the passages may take together. Default 2000; kept between 200 and 12000. */
  budget?: number
  folder?: string
  /** At most this many passages. Default 12. */
  limit?: number
}

export const DEFAULT_CONTEXT_BUDGET = 2000
export const tokensOf = (s: string): number => Math.ceil(s.length / 4)
/** What each passage's header line costs in the formatted answer. */
const HEADER_TOKENS = 20

function shingles(text: string): Set<string> {
  const w = words(text)
  const out = new Set<string>()
  for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`)
  return out
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let n = 0
  for (const x of a) if (b.has(x)) n++
  return n / (a.size + b.size - n)
}

/**
 * The part of a passage that matters for the question, within `maxTokens`: the run of whole lines around the
 * line that holds most of the question's words. Line numbers move with the cut.
 */
export function cutPassage(p: ContextPassage, question: string, maxTokens: number): ContextPassage {
  if (p.tokens <= maxTokens) return p
  const lines = p.text.split('\n')
  const terms = queryTerms(question)
  const weight = lines.map((l) => {
    const low = plain(l)
    return terms.reduce((n, t) => n + (low.includes(t) ? 1 : 0), 0)
  })
  let best = 0
  for (let i = 1; i < lines.length; i++) if (weight[i] > weight[best]) best = i
  // Grow around the best line, taking whichever neighbour matches more, until the budget is used.
  let from = best
  let to = best
  let used = tokensOf(lines[best]) + 1
  for (;;) {
    const up = from > 0 ? from - 1 : -1
    const down = to < lines.length - 1 ? to + 1 : -1
    if (up < 0 && down < 0) break
    const pick = down < 0 || (up >= 0 && weight[up] > weight[down]) ? up : down
    const cost = tokensOf(lines[pick]) + 1
    if (used + cost > maxTokens) break
    used += cost
    if (pick === up) from = up
    else to = down
  }
  const text = lines.slice(from, to + 1).join('\n')
  // A single line longer than the budget: keep its start.
  const kept = tokensOf(text) > maxTokens ? `${text.slice(0, maxTokens * 4 - 1)}…` : text
  return { ...p, text: kept, line: p.line + from, endLine: p.line + to, tokens: tokensOf(kept) }
}

/**
 * Fits ordered candidate passages into a budget: drops a passage that overlaps one already taken in the same
 * note or that says nearly the same as one taken (three-word shingles, 70% or more), and cuts the last one that
 * fits only in part. Keeps the order it was given (most useful first).
 */
export function packContext(question: string, candidates: ContextPassage[], opts: ContextOptions = {}): ContextResult {
  const budget = Math.max(200, Math.min(12000, Math.round(opts.budget ?? DEFAULT_CONTEXT_BUDGET)))
  const limit = Math.max(1, Math.min(50, opts.limit ?? 12))
  const taken: (ContextPassage & { sh: Set<string> })[] = []
  let used = 0
  let more = false
  for (const c of candidates) {
    if (taken.length >= limit) {
      more = true
      break
    }
    if (taken.some((t) => t.path === c.path && c.line <= t.endLine && t.line <= c.endLine)) continue
    const sh = shingles(c.text)
    if (taken.some((t) => jaccard(t.sh, sh) >= 0.7)) continue
    const left = budget - used - HEADER_TOKENS
    if (left < 60) {
      more = true
      break
    }
    // A passage that fits only in part is cut to its best lines; one long passage never takes the whole budget
    // while others wait, unless it is the only one.
    const cap = taken.length ? left : Math.min(left, Math.max(400, Math.round(budget * 0.6)))
    const p = cutPassage(c, question, cap)
    if (p.tokens < c.tokens) more = true
    if (p.tokens > left || !p.text.trim()) {
      more = true
      continue
    }
    taken.push({ ...p, sh })
    used += p.tokens + HEADER_TOKENS
  }
  const passages = taken.map(({ sh: _sh, ...p }) => p)
  return { question, passages, tokens: passages.reduce((n, p) => n + p.tokens, 0), more }
}

/** The answer an agent reads: each passage under a line saying where it is, best first. */
export function formatContext(r: ContextResult): string {
  if (!r.passages.length) return `Nothing in the notes answers "${r.question}". Try other words, or search for a note by name.`
  const blocks = r.passages.map((p) => `${p.path}${p.heading ? ` › ${p.heading}` : ''} (lines ${p.line}-${p.endLine})\n${p.text.trim()}`)
  const tail = `(${r.passages.length} passage${r.passages.length === 1 ? '' : 's'}, about ${r.tokens} tokens${r.more ? '; more is available: raise the budget, or read a note from the line shown' : ''})`
  return `${blocks.join('\n\n---\n\n')}\n\n${tail}`
}
