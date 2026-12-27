// From a question to the passages that answer it, or to "it is not in there".
import { fold, plain } from '../../cortex/text'
import type { Known, Passage, Store } from './store'
import { concepts, stem, wantedKind, type Concept } from './words'

export interface Hit { doc: Known; passages: (Passage & { score: number; mark: string; /** What to mark for a person: that sentence or row, and the one that says the rest of what was asked. */ marks: string[] })[]; score: number }
export interface Found {
  /** sure: the words asked for stand together. near: some of them. none: what is asked for does not occur. */
  level: 'sure' | 'near' | 'none'
  hits: Hit[]
  /** Words of the question no document has, in no form and in neither language. */
  missing: string[]
  /** How much of the question the best passage covers, 0 to 1. For checks. */
  cover: number
}

const DOCS = 5
const ASKS = new Set('what when where which whose whom does have that this they them should could would will with from into much many long until welche welcher welches wann wieviel viel viele haben hat sind wird werden kann soll sollen muss unser unsere'.split(' '))
/** A word in a document's name holds for all of it. */
const TITLE = 0.92
/** So much of the question is covered: it is there; it may be there. Below that it is said not to be. */
const SURE = 0.6, NEARLY = 0.4
/** Letters around which the words asked for should stand together. */
const NEAR = 320
/** What only the heading says, for a single sentence. */
const HEAD = 0.7
function chunks(rows: { all(q: string): number[] }, terms: string[], where = ''): number[] {
  const out: number[] = []
  for (let i = 0; i < terms.length; i += 200) out.push(...rows.all(`${where}(${terms.slice(i, i + 200).map((t) => `"${t.replace(/"/g, '')}"`).join(' OR ')})`))
  return out
}

export function ask(store: Store, question: string): Found {
  const v = store.words()
  const cs = concepts(question, v)
  const { db } = store
  const total = Number(db.prepare('select count(*) from chunks').pluck().get()) || 0
  if (!cs.length || !total) return { level: 'none', hits: [], missing: [], cover: 0 }
  const owner = new Map<number, number>()
  for (const r of db.prepare<[], { id: number; note_id: number }>('select id, note_id from chunks').iterate()) owner.set(r.id, r.note_id)
  const rows = db.prepare<[string], number>('select rowid from fts where fts match ?').pluck()

  // For each thing asked: how much every passage says about it, and every document as a whole. A word that stands for
  // it only loosely, or that every other passage has, says little.
  const idf = (n: number): number => Math.log(1 + total / Math.max(n, 0.5))
  const inside: Map<number, number>[] = [], about: Map<number, number>[] = [], around: Map<number, number>[] = [], rare: number[] = []
  const worth: Map<string, number>[] = []
  for (const c of cs) {
    const close = [...c.terms].filter(([, w]) => w >= 0.6), most = close.length ? close : [...c.terms]
    const full = c.weight * idf(new Set(chunks(rows, most.map(([t]) => t))).size)
    const says = new Map([...c.terms].map(([t, w]) => [t, Math.min(w >= 0.85 ? full : full * w, c.weight * w * Math.max(idf(v.count.get(t) || 1), w >= 0.85 ? full / c.weight : 0))]))
    worth.push(says)
    rare.push(full)
    const here = new Map<number, number>(), top = new Map<number, number>(), any = new Map<number, number>()
    const tiers = new Map<number, string[]>()
    for (const [t, w] of says) { const k = Math.ceil(w * 10) / 10; tiers.set(k, [...(tiers.get(k) || []), t]) }
    for (const [w, terms] of [...tiers].sort((a, b) => b[0] - a[0])) {
      for (const id of chunks(rows, terms, '{headings body} : ')) { if (!here.has(id)) here.set(id, w); const d = owner.get(id)!; if (!any.has(d)) any.set(d, w) }
      for (const id of chunks(rows, terms, '{title path aliases} : ')) { const d = owner.get(id)!; if (!top.has(d)) top.set(d, w) }
    }
    inside.push(here); about.push(top); around.push(any)
  }
  const kind = wantedKind(question)
  /** The kind of answer wanted (a sum, a date, a time) is one thing asked for among the others. */
  const KIND = kind ? 0.5 * Math.max(...rare.map((r, i) => (cs[i].weight > 0.5 ? r : 0)), 1) : 0
  const pairs = cs.flatMap((c, i) => (c.joined && i ? [{ a: i - 1, b: i, w: 0.9 * Math.min(rare[i - 1], rare[i]) }] : []))
  const full = rare.reduce((a, b) => a + b, 0) + KIND || 1, joins = pairs.reduce((a, p) => a + p.w, 0)
  const elsewhere = (i: number, d: number): number => Math.max(TITLE * (about[i].get(d) || 0), (cs[i].exact ? 0.7 : 0.45) * (around[i].get(d) || 0))
  const first = new Map<number, number>()
  const candidates = new Set(inside.flatMap((m) => [...m.keys()]))
  // A document whose name says it all is there with its first passage.
  const starts = new Map<number, number>()
  for (const [id, d] of owner) if (!starts.has(d)) starts.set(d, id)
  for (const m of about) for (const d of m.keys()) candidates.add(starts.get(d)!)
  for (const id of candidates) {
    const d = owner.get(id)!
    let s = 0
    cs.forEach((_, i) => { s += Math.max(inside[i].get(id) || 0, elsewhere(i, d)) })
    first.set(id, s)
  }
  // The very words asked with tell one sentence from the next, also those too common to look for: "bring", "leave".
  const small = [...new Set(tokens(question).filter((w) => w.length > 3 && !ASKS.has(w)).map(stem))]
  const best = [...first].sort((a, b) => b[1] - a[1]).slice(0, 120)
  const scored = best.map(([id]) => {
    const p = store.passage(id)
    const far = cs.map((_, i) => elsewhere(i, p.doc))
    const w = within(p, rare, worth, far, kind, KIND, pairs, cs.map((_, i) => (about[i].get(p.doc) || 0) >= 0.95 * rare[i]), small)
    // What stands in the passage, but not near the rest, counts a little less.
    let s = w.kind ? KIND : 0
    cs.forEach((_, i) => { s += Math.max(w.near[i], 0.75 * (inside[i].get(id) || 0), far[i]) })
    // The name of a document says which one is meant, not that the answer is in it: it counts little here.
    const which = cs.map((_, i) => (about[i].get(p.doc) || 0) >= 0.85 * rare[i] ? 0.65 * rare[i] : 0)
    const known = which.reduce((a, x) => a + x, 0)
    // A date or a sum stands on every other page: it says something only where the matter itself is spoken of.
    const matter = s - (w.kind ? KIND : 0), alone = w.kind && matter < 0.45 * (full - KIND) ? KIND / 2 : 0
    const cover = Math.max(0, (s + w.one) / 2 - alone - known) / (full + joins / 2 - known || 1)
    // Something of the question has to stand in the passage itself.
    if (!w.near.some((x, i) => x >= 0.5 * rare[i] && cs[i].weight > 0.5)) s *= 0.75
    return { p, s: s + 0.3 * w.one, cover, mark: w.mark, marks: w.marks }
  }).sort((a, b) => b.s - a.s)

  const hits: Hit[] = []
  for (const x of scored) {
    let h = hits.find((y) => y.doc.id === x.p.doc)
    if (!h) { if (hits.length >= DOCS) continue; hits.push((h = { doc: store.known(x.p.doc), passages: [], score: x.s })) }
    if (h.passages.length < 3 && x.s > h.score * 0.8) h.passages.push({ ...x.p, score: x.s, mark: x.mark, marks: x.marks })
  }
  const missing = cs.filter((c, i) => c.weight > 0.8 && !inside[i].size && !about[i].size).map((c) => c.word)
  // What no document has in any form is most likely what was asked for. A "dishwasher" is not there because something is washed.
  const loose = cs.some((c) => c.weight > 0.8 && c.terms.size > 0 && Math.max(...c.terms.values()) < 0.6)
  const cover = (scored[0]?.cover || 0) * (missing.length || loose ? 0.72 : 1)
  const p = scored[0]?.p, seen = !!p && (p.kind === 'picture' || store.isScan(p.doc, p.n))
  return { level: seen && !said(question, cs, p, hits[0].doc, kind) ? 'none' : cover >= SURE ? 'sure' : cover >= NEARLY ? 'near' : 'none', hits, missing, cover }
}

/**
 * Where in a passage the words asked for stand closest together (`near`), how much its best single sentence or row has
 * of the question (`one`), and that sentence.
 */
function within(p: Passage, rare: number[], worth: Map<string, number>[], far: number[], kind: RegExp | null, KIND: number, pairs: { a: number; b: number; w: number }[], named: boolean[], small: string[]): { near: number[]; one: number; mark: string; marks: string[]; kind: boolean } {
  const pieces: { text: string; at: number }[] = []
  let at = 0
  for (const s of p.text.split(p.kind === 'sheet' ? /(\n)/ : /((?<=[.!?])\s+(?=[\p{Lu}\d(„"“])(?<!\b\d{1,2}\.\s)|\n+)/u)) { if (s?.trim()) pieces.push({ text: s, at }); at += s?.length || 0 }
  const best = (have: Iterable<string>): number[] => { const t = [...new Set(have)]; return worth.map((m) => { let x = 0; for (const w of t) x = Math.max(x, m.get(w) || 0); return x }) }
  const values = pieces.map((x) => best(tokens(x.text))), headed = best(tokens([p.name, p.file].filter(Boolean).join(' ')))
  const right = pieces.map((x) => !!kind?.test(x.text))
  // Two words that belong together have to stand together; a heading above them is only half of that.
  const has = (i: number, c: number): number => (values[i][c] >= rare[c] * 0.6 ? 1 : headed[c] >= rare[c] * 0.6 ? 0.5 : 0)
  let most = -1, near = headed, asked = false, one = 0, mark = pieces[0]?.text || '', top = -1
  for (let i = 0; i < pieces.length; i++) {
    const v = headed.map((x) => x * 0.95)
    let k = false
    for (let j = i; j < pieces.length && (j === i || pieces[j].at + pieces[j].text.length - pieces[i].at <= NEAR); j++) {
      values[j].forEach((x, c) => { v[c] = Math.max(v[c], x) })
      k ||= right[j]
      const s = v.reduce((a, x) => a + x, 0) + (k ? KIND : 0)
      if (s > most + 1e-9) { most = s; near = [...v]; asked = k }
    }
    // The sentence itself is what is shown and marked: what it says counts, what the heading says only helps.
    const own = values[i].reduce((a, x) => a + x, 0) + (right[i] ? KIND : 0)
    if (own > top) { top = own; mark = pieces[i].text }
    const said = values[i].map((x, c) => Math.max(x, headed[c] * HEAD, far[c]))
    one = Math.max(one, said.reduce((a, x) => a + x, 0) + (right[i] ? KIND : 0) + pairs.reduce((a, q) => a + q.w * Math.min(has(i, q.a), has(i, q.b)), 0))
  }
  const lines = pieces.map((x) => x.text.trim())
  const marks = pick(lines, values, right, rare, KIND, named, small.length ? lines.map((l) => { const t = new Set(tokens(l).map(stem)); return small.map((w) => (t.has(w) ? 1 : 0)) }) : lines.map(() => []))
  return { near, one, mark: mark.trim(), marks, kind: asked }
}

/** So many words are marked at most. */
const MARKED = 40
/**
 * What a person should see marked. The sentence with most of the question is often the one that only names the matter;
 * the answer is in the one that says the rest, or on the line under a label. A title is never the answer.
 */
function pick(pieces: string[], values: number[][], right: boolean[], rare: number[], KIND: number, named: boolean[], small: number[][]): string[] {
  if (!pieces.length) return []
  const long = (i: number): number => pieces[i].split(/\s+/).length
  // What the name of the document says already tells its lines apart less.
  const worth = (c: number): number => (named[c] ? 0.5 : 1), size = Math.max(...rare.map((r, c) => r * worth(c)), KIND, 1e-9)
  const title = (i: number): boolean => !i && pieces.length > 1 && long(0) < 12 && !/[.!?:|\d]$/.test(pieces[0])
  let top = 0, most = -1
  pieces.forEach((_, i) => { const n = (values[i].reduce((a, x, c) => a + x * worth(c), 0) + (right[i] ? KIND : 0) + 0.3 * size * small[i].reduce((a, x) => a + x, 0)) * (title(i) ? 0.3 : 1); if (n > most + 1e-9) { most = n; top = i } })
  const out = [top]
  let next = -1, more = 0.25 * size
  pieces.forEach((_, i) => {
    if (i === top || title(i) || long(i) + long(top) > MARKED) return
    const n = values[i].reduce((a, x, c) => a + Math.max(0, x - values[top][c]) * worth(c), 0) + (right[i] && !right[top] ? KIND : 0) + 0.3 * size * small[i].reduce((a, x, k) => a + Math.max(0, x - small[top][k]), 0) - 0.001 * Math.abs(i - top) * size
    if (n > more) { more = n; next = i }
  })
  if (next >= 0) out.push(next)
  // A line that is nothing but a label: what it stands for is on the next one.
  // A question somebody asks in a chat: the answer to it is the next thing said.
  for (const i of [...out]) {
    const asks = /\?$/.test(pieces[i])
    let j = i + 1
    while (asks && j < pieces.length && /^[\d:.\s]+$/.test(pieces[j])) j++
    if ((asks || (long(i) < 6 && !/[\d|.!?]/.test(pieces[i]))) && j < pieces.length && !out.includes(j) && long(j) < (asks ? 30 : 12) && out.reduce((n, k) => n + long(k), long(j)) <= MARKED) out.push(j)
  }
  return out.sort((a, b) => a - b).map((i) => pieces[i])
}
const GERMAN = /\b(?:und|der|die|das|den|dem|mit|für|nicht|bis|von|ist|ein|eine|bei|zum|zur)\b/i, ENGLISH = /\b(?:the|and|of|to|for|is|are|with|from|by|on|at)\b/i
/**
 * What a photo shows is short: a receipt, a form, a few lines. One word that is there and another that only means
 * something like it make no answer yet, so the words themselves are counted here, whatever they weigh in this folder.
 */
function said(question: string, cs: Concept[], p: Passage, d: Known, kind: RegExp | null): boolean {
  const has = new Set(tokens(`${p.text} ${d.title} ${d.path.replace(/\.\w+$/, '')}`))
  const best = cs.map((c) => { let x = 0; for (const [t, w] of c.terms) if (w > x && has.has(t)) x = w; return x })
  // Asked in another language than the page is in, the same word cannot be expected.
  const own = GERMAN.test(question) ? GERMAN.test(p.text) : !ENGLISH.test(question) || ENGLISH.test(p.text)
  const worth = (x: number): number => (x >= 1 ? 1 : x >= 0.85 ? (own ? 0.6 : 1) : x >= 0.6 ? 0.35 : 0)
  const core = cs.reduce((n, c, i) => n + c.weight * worth(best[i]), 0) / (cs.reduce((n, c) => n + c.weight, 0) || 1)
  // A sum, a date or a number was asked for, and there is none on the page. A receipt has sums without a currency.
  if (kind && !kind.test(p.text) && !/\d[.,]\d\d\b|\d\/\d/.test(p.text)) return false
  return core >= 0.7 && (!own || best.some((x, i) => x >= 1 && cs[i].weight >= 0.5))
}
const tokens = (s: string): string[] => plain(fold(s)).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
