// Suggested links: notes that look related but are not linked yet. The provider interface is what the
// engine's embeddings will implement later. The stub here is TF-IDF cosine over titles, tags and folders,
// which needs no model and runs in a few hundred ms on 100k notes.

import { indexGraph } from './ops'
import type { GraphData, GraphNode, Suggestion, SuggestionProvider } from './types'

const STOP = new Set(['a', 'an', 'and', 'the', 'of', 'to', 'in', 'on', 'for', 'with', 'md', 'note', 'notes', 'my', 'our', 'is', 'it', 'by', 'at', 'from'])

export function words(n: GraphNode): string[] {
  const raw = `${n.title} ${n.tags.join(' ')} ${n.folder} ${n.type ?? ''}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
  return raw.split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w))
}

export interface TextSimilarityOptions {
  /** Ignore terms that appear in more than this share of notes (they say nothing about a topic). */
  maxDocFreq?: number
  /** Neighbours kept per note before the global cut. */
  perNode?: number
}

export class TextSimilarityProvider implements SuggestionProvider {
  readonly id = 'text-tfidf'
  constructor(private readonly opts: TextSimilarityOptions = {}) {}

  suggest(data: GraphData, o: { limit?: number; minScore?: number } = {}): Suggestion[] {
    const limit = o.limit ?? 200
    const minScore = o.minScore ?? 0.3
    const maxDf = this.opts.maxDocFreq ?? 0.05
    const perNode = this.opts.perNode ?? 3
    const notes = data.nodes.filter((n) => !n.ghost)
    const N = notes.length
    if (N < 2) return []

    // Document frequency and posting lists.
    const df = new Map<string, number>()
    const docWords = new Map<string, string[]>()
    for (const n of notes) {
      const ws = [...new Set(words(n))]
      docWords.set(n.id, ws)
      for (const w of ws) df.set(w, (df.get(w) ?? 0) + 1)
    }
    const cap = Math.max(2, Math.floor(maxDf * N))
    const idf = new Map<string, number>()
    const postings = new Map<string, string[]>()
    for (const [w, c] of df) {
      if (c > cap) continue
      idf.set(w, Math.log((N + 1) / (c + 1)) + 1)
    }
    const vec = new Map<string, Map<string, number>>()
    for (const n of notes) {
      const v = new Map<string, number>()
      let norm = 0
      for (const w of docWords.get(n.id)!) {
        const i = idf.get(w)
        if (i === undefined) continue
        v.set(w, i)
        norm += i * i
        let p = postings.get(w)
        if (!p) postings.set(w, (p = []))
        p.push(n.id)
      }
      const inv = norm ? 1 / Math.sqrt(norm) : 0
      for (const [w, x] of v) v.set(w, x * inv)
      vec.set(n.id, v)
    }

    // Existing links, so we never suggest what is already written.
    const idx = indexGraph(data)
    const out: Suggestion[] = []
    for (const n of notes) {
      const v = vec.get(n.id)!
      if (!v.size) continue
      const scores = new Map<string, number>()
      for (const w of v.keys()) {
        const p = postings.get(w)
        if (!p || p.length > cap) continue
        for (const other of p) {
          if (other <= n.id) continue // each pair once
          scores.set(other, (scores.get(other) ?? 0) + v.get(w)! * vec.get(other)!.get(w)!)
        }
      }
      const best = [...scores.entries()]
        .filter(([, s]) => s >= minScore)
        .sort((a, b) => b[1] - a[1])
        .slice(0, perNode)
      for (const [other, s] of best) {
        if (idx.adj.get(n.id)?.has(other)) continue
        out.push({ source: n.id, target: other, score: Math.min(1, Math.round(s * 1000) / 1000) })
      }
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit)
  }
}
