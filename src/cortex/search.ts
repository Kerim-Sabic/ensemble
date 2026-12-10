// Ranking. Lexical: BM25 over heading chunks and over whole notes, fused by rank.
// Hybrid: the same, fused with the ranks of the dense search.

import type { Db } from './store'
import { plain, queryTerms, words } from './text'
import type { DenseHit } from './vectors'

/** Every number the eval is allowed to tune. Defaults are the values tuned on the 80% split. */
export interface Tuning {
  /** BM25 column weights for a chunk row: title, aliases, headings, path, body. */
  chunkWeights: [number, number, number, number, number]
  /** BM25 column weights for a whole-note row. */
  noteWeights: [number, number, number, number, number]
  /** Weight of each ranked list in the fusion. */
  wChunk: number
  wNote: number
  wDense: number
  /** The k of reciprocal rank fusion: larger means ranks further down still count. */
  rrfK: number
  /** Also match words that begin with a query word (a cheap stand-in for stemming). Minimum length, 0 = off. */
  prefixFrom: number
  /** Add each pair of neighbouring query words as a phrase, so notes that keep them together rise. */
  phrases: boolean
  /** How many rows each list contributes. */
  depth: number
  /** Added when the query is a note's title, alias or file name. */
  titleBonus: number
  /**
   * A question about two things ("X and Y", "A: B") is also searched as its parts, and each part's
   * lists join the fusion at this weight. 0 turns it off.
   */
  subWeight: number
  /**
   * Rewire's wiring in search: a note that is strongly wired to one of the best matches rises a little,
   * as if it had been found one more time at that match's rank. 0 turns it off. Only notes the query
   * already found are moved; nothing is added.
   */
  wire: number
  /** How many of the best matches pass something on to the notes they are wired to. */
  wireTop: number
  /** The weakest wiring (0 to 1) that passes anything on. */
  wireMin: number
  /** How many of the best results the reranker reads and reorders (when a reranker is set). 0 turns it off. */
  rerankTop: number
  /** The reranker's weight against the first-stage order in the rank fusion that blends them. */
  rerankWeight: number
  /** The k of that fusion. */
  rerankK: number
  /**
   * context(): a passage the reranker scores this far below the best one is left out, however much budget is
   * left, so a question about one thing is not padded with passages about others. Infinity keeps everything.
   */
  contextGap: number
}

export const DEFAULT_TUNING: Tuning = {
  chunkWeights: [4, 3, 2, 1, 1],
  noteWeights: [6, 4, 3, 2, 1],
  wChunk: 1,
  wNote: 1,
  // 2 was within one query of the best for all three models tried (see README, "Tuning").
  wDense: 2,
  rrfK: 60,
  prefixFrom: 0,
  phrases: true,
  depth: 200,
  titleBonus: 1,
  subWeight: 0,
  // Gentle on purpose. On the train split a quarter of a list's weight, from strong wiring only, found one
  // more target in the top five and never lost one; at 1 and above recall fell (see README, "Rewire").
  wire: 0.25,
  wireTop: 5,
  wireMin: 0.7,
  // Chosen on the train split (README, "Reranking"): weight 1 beat 0.5 and 2 on recall@5 and MRR.
  rerankTop: 10,
  rerankWeight: 1,
  rerankK: 20,
  // Gap 11 kept a target passage in 0.91 of the real eval (0.92 with no floor) and 0.96 of the agent eval with
  // 15% and 45% fewer tokens; 7 cut tokens further but lost targets on the real eval (README, "Context").
  contextGap: 11,
}

/**
 * The parts of a question that asks about several things: "how to form a company and take card
 * payments" gives two parts. Empty when the query is not of that kind. A part needs at least two
 * words that carry meaning; at most three parts are used.
 */
export function decompose(query: string): string[] {
  const parts = query
    .split(/\s*[:;]\s*|\s+(?:and|plus|&|as well as|also)\s+/i)
    .map((p) => p.trim())
    .filter((p) => queryTerms(p).length >= 2)
  if (parts.length < 2) return []
  return parts.slice(0, 3)
}

export interface Ranked {
  noteId: number
  score: number
  /** The chunk to show for this note, when a list supplied one. */
  chunkId?: number
}

/** The FTS5 MATCH expression for a query, or null when there is nothing to look for. */
export function matchExpr(query: string, t: Tuning): string | null {
  const terms = queryTerms(query)
  if (!terms.length) return null
  const parts = terms.map((w) => (t.prefixFrom && w.length >= t.prefixFrom && !/\d/.test(w) ? `"${w}" *` : `"${w}"`))
  if (t.phrases) {
    // Neighbouring words in the query as it was typed, stop words included, so a phrase is a phrase.
    const all = words(query)
    for (let i = 0; i + 1 < all.length; i++) {
      if (terms.includes(all[i]) && terms.includes(all[i + 1])) parts.push(`"${all[i]} ${all[i + 1]}"`)
    }
  }
  return parts.join(' OR ')
}

export class Ranker {
  private chunkQ
  private owner: Map<number, number> | null = null
  private ownerQ
  private noteQ
  private noteQFolder
  private exactQ

  constructor(private db: Db) {
    const cw = 'bm25(fts, ?, ?, ?, ?, ?)'
    const nw = 'bm25(nfts, ?, ?, ?, ?, ?)'
    // No join here: FTS5 ranks fastest alone, and the chunk-to-note map is small enough to keep in memory.
    this.chunkQ = db.prepare<unknown[], { id: number; s: number }>(`select rowid as id, ${cw} as s from fts where fts match ? order by s limit ?`)
    this.noteQ = db.prepare<unknown[], { id: number; s: number }>(`select rowid as id, ${nw} as s from nfts where nfts match ? order by s limit ?`)
    this.noteQFolder = db.prepare<unknown[], { id: number; s: number }>(
      `select n.id, ${nw} as s from nfts join notes n on n.id = nfts.rowid where nfts match ? and instr(n.lpath, ?) = 1 order by s limit ?`,
    )
    this.ownerQ = db.prepare<[], { id: number; note_id: number }>('select id, note_id from chunks')
    this.exactQ = db.prepare<[string, string], { id: number }>(
      `select id from notes where base = ? or lower(title) = ? limit 5`,
    )
  }

  /** The index changed: forget which chunk belongs to which note. */
  invalidate(): void {
    this.owner = null
  }

  private owners(): Map<number, number> {
    if (!this.owner) {
      const m = new Map<number, number>()
      for (const r of this.ownerQ.iterate()) m.set(r.id, r.note_id)
      this.owner = m
    }
    return this.owner
  }

  /** Best chunk per note, by BM25 over chunk rows. `allow` narrows to some notes (a folder). */
  chunkList(expr: string, t: Tuning, allow?: (noteId: number) => boolean): Ranked[] {
    const owners = this.owners()
    // With a filter, look deeper: most of the top rows may belong to other folders.
    const rows = this.chunkQ.all(...t.chunkWeights, expr, allow ? 20000 : t.depth * 4)
    const seen = new Set<number>()
    const out: Ranked[] = []
    for (const r of rows) {
      const note = owners.get(r.id)
      if (note === undefined || seen.has(note)) continue
      if (allow && !allow(note)) continue
      seen.add(note)
      out.push({ noteId: note, chunkId: r.id, score: -r.s })
      if (out.length >= t.depth) break
    }
    return out
  }

  /** Notes by BM25 over whole-note rows. */
  noteList(expr: string, t: Tuning, folderPrefix?: string): Ranked[] {
    const rows = folderPrefix ? this.noteQFolder.all(...t.noteWeights, expr, folderPrefix, t.depth) : this.noteQ.all(...t.noteWeights, expr, t.depth)
    return rows.map((r) => ({ noteId: r.id, score: -r.s }))
  }

  /** Notes whose title or file name is the query itself. */
  exact(query: string): number[] {
    const q = query.trim().toLowerCase()
    if (!q || q.length > 120) return []
    return this.exactQ.all(q.replace(/\.md$/, ''), q).map((r) => r.id)
  }
}

/** Reciprocal rank fusion with a weight per list. Lists are best first. */
export function fuse(lists: { items: Ranked[]; weight: number }[], k: number): Ranked[] {
  const acc = new Map<number, Ranked>()
  for (const { items, weight } of lists) {
    if (!weight) continue
    items.forEach((it, i) => {
      const add = weight / (k + i + 1)
      const had = acc.get(it.noteId)
      if (had) {
        had.score += add
        if (had.chunkId === undefined) had.chunkId = it.chunkId
      } else acc.set(it.noteId, { noteId: it.noteId, score: add, chunkId: it.chunkId })
    })
  }
  return [...acc.values()].sort((a, b) => b.score - a.score)
}

export const denseAsRanked = (hits: DenseHit[]): Ranked[] => hits.map((h) => ({ noteId: h.noteId, chunkId: h.chunkId, score: h.score }))

/** Markdown marks removed, links shown as their words, one line. */
export function readable(text: string): string {
  return text
    .replace(/!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\\?\|([^\]]*))?\]\]/g, (_m, target: string, alias?: string) => alias || target.split('/').pop() || target)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}|>|[-*+])\s+/gm, '')
    .replace(/\[![a-z]+\][+-]?/gi, '')
    .replace(/[*_`]{1,3}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A short readable excerpt around the first query word found in the text. */
export function snippet(text: string, terms: string[], width = 220): string {
  const clean = readable(text)
  // plain() changes the length of a text only where it folds one letter into two; close enough for a window.
  const low = plain(clean)
  let at = -1
  for (const t of terms) {
    const i = low.search(new RegExp(`(^|[^\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u'))
    if (i >= 0 && (at < 0 || i < at)) at = i
  }
  let start = Math.max(0, at < 0 ? 0 : at - 80)
  // Begin at a word, not in the middle of one.
  if (start > 0) {
    const space = clean.indexOf(' ', start)
    start = space >= 0 && space < start + 30 ? space + 1 : start
  }
  const more = clean.length > start + width
  return (start > 0 ? '…' : '') + clean.slice(start, start + width).trim() + (more ? '…' : '')
}
