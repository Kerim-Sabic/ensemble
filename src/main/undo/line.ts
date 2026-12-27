// The line of moments of one chat, read from its records, and what each file was at one of them. Records follow each
// other: a request, a piece of work that joined, and each going back. Going back never changes a record, it adds one,
// so the way there is always the way from there too. They stand in the order they ended, whatever the clock said.
// Nothing here writes.
import type { MomentKind } from '@shared/time'
import type { RecFile, Side } from './record'

/** How the folder was in the middle of a request: the files that were not as before it. Null: not there. */
export interface Mark { n: number; at: number; task?: string; files: Record<string, string | null> }

export interface LineRec {
  id: string
  row?: string
  startedAt: number
  endedAt: number
  turnIds: string[]
  files: RecFile[]
  why?: string
  undone?: { at: number; paths: string[] }
  marks?: Mark[]
  /** Work of this task came in from a copy of its own, with nobody at work. */
  task?: string
  /** The person went back to this moment. */
  back?: { to: string; from: string }
  /** Something after it was cleared, so nothing can be said of it any more. */
  cut?: true
}

export interface RawMoment { id: string; kind: MomentKind; at: number; row?: string; task?: string; aside?: true; gap?: string; turnIds?: string[] }

export const startOf = (rec: string): string => `${rec}~0`
export const markOf = (rec: string, n: number): string => `${rec}~${n}`
/** What a record changed: files taken back one by one since are as if it never touched them. */
const touched = (r: LineRec): RecFile[] => (r.undone ? r.files.filter((f) => !r.undone!.paths.includes(f.path)) : r.files)

/** The moments, oldest first, and the one things are at now. */
export function lineOf(all: LineRec[]): { moments: RawMoment[]; here: string | null; back?: { from: string; at: number } } {
  const recs = all.filter((r) => !r.cut && (r.files.length || r.why))
  const moments: RawMoment[] = []
  const parent = new Map<string, string | null>()
  let here: string | null = null
  let back: { from: string; at: number } | undefined
  const add = (m: RawMoment): void => {
    moments.push(m)
    parent.set(m.id, here)
    here = m.id
  }
  for (const r of recs) {
    if (r.back) {
      // Where it went may have been cleared since: things are then at no moment of the line.
      if (!parent.has(r.back.to)) { here = null; back = undefined; continue }
      back = { from: r.back.from, at: r.endedAt }
      here = r.back.to
      continue
    }
    // Nothing was kept of this one, so nobody can go back past it: what leads up to it is no moment to offer, unless
    // something before it was kept.
    if (r.why && moments.every((m) => m.gap)) { moments.length = 0; parent.clear(); here = null }
    else if (!moments.length) add({ id: startOf(r.id), kind: 'start', at: r.startedAt })
    for (const m of r.marks || []) add({ id: markOf(r.id, m.n), kind: 'part', at: m.at, ...(m.task ? { task: m.task } : {}) })
    if (r.files.length && !touched(r).length) continue
    add({ id: r.id, kind: r.task ? 'joined' : 'asked', at: r.endedAt, ...(r.row ? { row: r.row } : {}), ...(r.task ? { task: r.task } : {}), ...(r.why ? { gap: r.why } : {}), ...(r.turnIds.length ? { turnIds: r.turnIds } : {}) })
    back = undefined
  }
  const way = new Set<string>()
  for (let at: string | null | undefined = here; at; at = parent.get(at)) way.add(at)
  for (const m of moments) if (here && !way.has(m.id)) m.aside = true
  return { moments, here, ...(back && back.from !== here && parent.has(back.from) ? { back } : {}) }
}

/** One file between a moment and now. */
export interface Between {
  path: string
  /** How it was then, and how the last record left it. Null: no file. */
  to: string | null
  from: string | null
  /** Its sizes, where the records know them. */
  doubt?: true
  /** Something nobody on the record wrote is in it: one record does not begin where the one before it ended. */
  broken?: true
  notKept?: true
}

export interface Way {
  at: number
  files: Between[]
  /** The records in between. */
  crossed: LineRec[]
  /** Everything made from here on may go when it is left empty. */
  since: number
}

/** Every file that was otherwise at this moment, with the way there. Null when there is no such moment. */
export function wayTo(all: LineRec[], id: string): Way | null {
  const recs = all.filter((r) => !r.cut && (r.files.length || r.why))
  const cut = id.lastIndexOf('~')
  const recId = cut < 0 ? id : id.slice(0, cut)
  const n = cut < 0 ? null : Number(id.slice(cut + 1))
  const i = recs.findIndex((r) => r.id === recId)
  if (i < 0 || recs[i].back) return null
  const mark = n ? recs[i].marks?.find((m) => m.n === n) : undefined
  if (n && !mark) return null
  const crossed = recs.slice(n === null ? i + 1 : i)
  const files = new Map<string, Between>()
  for (const r of crossed) {
    // Under a new name a file is as doubtful as it was: the same bytes left one name and stand under the other.
    const odd = new Set(touched(r).filter((f) => f.b && !f.a && files.get(f.path)?.doubt).map((f) => f.b!.id))
    for (const f of touched(r)) {
      const was = files.get(f.path)
      const then = r === recs[i] && mark && f.path in mark.files ? mark.files[f.path] : f.b?.id ?? null
      const one: Between = was || { path: f.path, to: then, from: null }
      if (was && was.from !== (f.b?.id ?? null)) one.broken = true
      one.from = f.a?.id ?? null
      // A new file that is older than the request was moved in from somewhere: its bytes are kept, and it may be theirs.
      if (f.unsure && !f.notKept && !f.b && f.a) one.doubt = true
      else if (f.notKept || f.unsure) one.notKept = true
      if ((f.doubt && !r.back) || (!f.b && f.a && odd.has(f.a.id))) one.doubt = true
      files.set(f.path, one)
    }
  }
  const at = mark ? mark.at : n === 0 ? recs[i].startedAt : recs[i].endedAt
  return { at, files: [...files.values()].filter((f) => f.notKept || f.to !== f.from), crossed, since: mark ? mark.at : crossed[0]?.startedAt ?? at }
}

/** The sizes the records know, by the bytes' name. */
export function sizesOf(recs: LineRec[]): Map<string, number> {
  const out = new Map<string, number>()
  const add = (s: Side | null): void => { if (s) out.set(s.id, s.size) }
  for (const r of recs) for (const f of r.files) { add(f.a); add(f.b) }
  return out
}
