// Dense vectors: stored in the index keyed by the hash of the text they were made from, and
// searched by brute force in memory. At tens of thousands of chunks that takes a few milliseconds.

import type { Db } from './store'

export interface DenseHit {
  noteId: number
  chunkId: number
  score: number
}

export class VectorIndex {
  private matrix: Float32Array = new Float32Array(0)
  private chunkIds: Int32Array = new Int32Array(0)
  private noteIds: Int32Array = new Int32Array(0)
  private n = 0
  private loaded = false

  constructor(
    private db: Db,
    readonly model: string,
    readonly dim: number,
  ) {}

  /** The index changed: read the vectors again before the next search. */
  invalidate(): void {
    this.loaded = false
  }

  get size(): number {
    this.load()
    return this.n
  }

  private load(): void {
    if (this.loaded) return
    const rows = this.db
      .prepare<[string, number], { id: number; note_id: number; vec: Uint8Array }>(
        `select c.id, c.note_id, v.vec from chunks c join vectors v on v.thash = c.thash and v.model = ? and v.dim = ?
         where length(c.text) > 0`,
      )
      .all(this.model, this.dim)
    const n = rows.length
    const dim = this.dim
    const matrix = new Float32Array(n * dim)
    const chunkIds = new Int32Array(n)
    const noteIds = new Int32Array(n)
    for (let i = 0; i < n; i++) {
      const r = rows[i]
      // The blob may sit at any offset inside a larger buffer; Float32Array needs 4-byte alignment.
      matrix.set(new Float32Array(r.vec.slice().buffer, 0, dim), i * dim)
      chunkIds[i] = r.id
      noteIds[i] = r.note_id
    }
    this.matrix = matrix
    this.chunkIds = chunkIds
    this.noteIds = noteIds
    this.n = n
    this.loaded = true
  }

  /** Chunks that have no vector yet, one entry per distinct text. */
  pending(): { thash: string; note: { path: string; title: string }; heading: string; text: string }[] {
    const rows = this.db
      .prepare<[string], { thash: string; path: string; title: string; heading: string; text: string }>(
        `select c.thash, n.path, n.title, c.heading, c.text from chunks c join notes n on n.id = c.note_id
         where length(c.text) > 0 and not exists (select 1 from vectors v indexed by vectors_model where v.model = ? and v.thash = c.thash)
         group by c.thash`,
      )
      .all(this.model)
    return rows.map((r) => ({ thash: r.thash, note: { path: r.path, title: r.title }, heading: r.heading, text: r.text }))
  }

  /** How many chunks with text have a vector, and how many there are. */
  coverage(): { withVector: number; total: number } {
    const total = this.db.prepare<[], number>('select count(*) from chunks where length(text) > 0').pluck().get() || 0
    const withVector =
      this.db
        .prepare<[string], number>(
          `select count(*) from chunks c where length(c.text) > 0
           and exists (select 1 from vectors v indexed by vectors_model where v.model = ? and v.thash = c.thash)`,
        )
        .pluck()
        .get(this.model) || 0
    return { withVector, total }
  }

  put(items: { thash: string; vec: Float32Array }[]): void {
    const ins = this.db.prepare('insert or replace into vectors(thash, model, dim, vec) values (?, ?, ?, ?)')
    this.db.transaction(() => {
      for (const it of items) ins.run(it.thash, this.model, this.dim, new Uint8Array(it.vec.buffer, it.vec.byteOffset, it.vec.byteLength))
    })()
    this.loaded = false
  }

  /** Vectors nothing points to any more (the text they were made from is gone). */
  prune(): number {
    return this.db.prepare('delete from vectors where model = ? and thash not in (select thash from chunks)').run(this.model).changes
  }

  /** The best chunk of each of the closest notes, best first. */
  search(q: Float32Array, limit: number, allow?: (noteId: number) => boolean): DenseHit[] {
    this.load()
    const { matrix, n, dim, noteIds, chunkIds } = this
    const best = new Map<number, { chunk: number; score: number }>()
    for (let i = 0, off = 0; i < n; i++, off += dim) {
      let s = 0
      for (let d = 0; d < dim; d++) s += matrix[off + d] * q[d]
      const note = noteIds[i]
      const had = best.get(note)
      if (!had || s > had.score) best.set(note, { chunk: chunkIds[i], score: s })
    }
    const out: DenseHit[] = []
    for (const [noteId, b] of best) if (!allow || allow(noteId)) out.push({ noteId, chunkId: b.chunk, score: b.score })
    out.sort((a, b) => b.score - a.score)
    return out.slice(0, limit)
  }
}
