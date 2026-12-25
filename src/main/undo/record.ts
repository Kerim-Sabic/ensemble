// What one request changed: the difference between the picture before it and the one after it, and who the record
// of the team's steps says changed each file.
import path from 'node:path'
import { Store } from './store'
import { folderTime, type Picture, SLACK_MS } from './take'

/** One step of an agent that can have changed files, as the chat's own record has it. */
export interface Work {
  agent: string
  kind: 'edit' | 'command'
  /** The files an edit named, as the agent wrote them. */
  paths?: string[]
  command?: string
  start: number
  /** Infinity: left running behind the agent's back. */
  end: number
}

export interface Side { id: string; size: number }

export interface RecFile {
  path: string
  kind: 'new' | 'changed' | 'deleted'
  /** Before the request, and as it left it. Null: no file. */
  b: Side | null
  a: Side | null
  added: number | null
  removed: number | null
  by: string[]
  via: 'edit' | 'command' | null
  unsure?: true
  notKept?: true
}

/** The names a step gave, as names of this folder. */
export function inFolder(root: string, file: string): string | null {
  const rel = path.relative(root, path.resolve(root, file))
  return !rel || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel.replace(/\\/g, '/').toLowerCase()
}

/** A formatter that runs on its own after an edit is done well within this. */
const AFTER_MS = 5_000

const text = (b: Buffer): boolean => !b.subarray(0, 8000).includes(0)

/** Lines added and removed: what both ends share is set aside, then the longest common run of lines in between. */
export function lineCounts(before: string, after: string): { added: number; removed: number } {
  const split = (s: string): string[] => (s ? s.replace(/\r?\n$/, '').split(/\r?\n/) : [])
  const x = split(before)
  const y = split(after)
  let top = 0
  while (top < x.length && top < y.length && x[top] === y[top]) top++
  let end = 0
  while (end < x.length - top && end < y.length - top && x[x.length - 1 - end] === y[y.length - 1 - end]) end++
  const a = x.slice(top, x.length - end)
  const b = y.slice(top, y.length - end)
  if (!a.length || !b.length || a.length * b.length > 4_000_000) return { added: b.length, removed: a.length }
  let row = new Uint32Array(b.length + 1)
  for (let i = 0; i < a.length; i++) {
    const next = new Uint32Array(b.length + 1)
    for (let j = 0; j < b.length; j++) next[j + 1] = a[i] === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j])
    row = next
  }
  return { added: b.length - row[b.length], removed: a.length - row[b.length] }
}

function counts(store: Store, b: Side | null, a: Side | null): { added: number | null; removed: number | null } {
  const before = b ? store.get(b.id) : Buffer.alloc(0)
  const after = a ? store.get(a.id) : Buffer.alloc(0)
  if (!before || !after || !text(before) || !text(after) || before.length + after.length > 2_000_000) return { added: null, removed: null }
  return lineCounts(before.toString('utf8'), after.toString('utf8'))
}

export interface Record_ {
  work: Work[]
  /** Files agents of other chats edited in the meantime. */
  others: string[]
  /** Another chat was at work in this folder meanwhile: what a command changed could be its doing. */
  shared: boolean
  /** Files changed between two stretches of this request, by nobody on the record. */
  between: string[]
}

export function changes(store: Store, root: string, before: Picture, after: Picture, since: number, record: Record_): RecFile[] {
  const edits = new Map<string, Set<string>>()
  for (const w of record.work) {
    if (w.kind !== 'edit') continue
    for (const p of w.paths || []) {
      const rel = inFolder(root, p)
      if (rel) edits.set(rel, (edits.get(rel) || new Set()).add(w.agent))
    }
  }
  /** When the last edit of a file was done: written to well after that, outside any command, and it is someone else's hand. */
  const edited = (rel: string): number => Math.max(0, ...record.work.filter((w) => w.kind === 'edit' && (w.paths || []).some((p) => inFolder(root, p) === rel)).map((w) => w.end))
  const commanded = (t: number): boolean => record.work.some((w) => w.kind === 'command' && t >= w.start - 500 && t <= w.end + 1500)
  const others = new Set(record.others.map((p) => inFolder(root, p)).filter(Boolean))
  const between = new Set(record.between)
  const side = (e: { id: string; size: number } | undefined): Side | null => (e ? { id: e.id, size: e.size } : null)
  const paths = new Set([...Object.keys(before.files), ...Object.keys(after.files), ...Object.keys(before.skipped), ...Object.keys(after.skipped), ...before.gone])
  const found: { path: string; unsure?: true; notKept?: true; b: Side | null; a: Side | null; when: number }[] = []
  for (const rel of paths) {
    const b = before.files[rel]
    const a = after.files[rel]
    const sb = before.skipped[rel]
    const sa = after.skipped[rel]
    if (sb || sa) {
      const same = sb && sa && sb.size === sa.size && sb.mtime === sa.mtime
      if (!same) found.push({ path: rel, notKept: true, b: side(b), a: side(a), when: sa?.mtime ?? a?.mtime ?? 0 })
      continue
    }
    const when = a ? Math.max(a.mtime, a.ctime) : 0
    if (b?.unsure) found.push({ path: rel, unsure: true, b: side(b), a: side(a), when })
    else if (!b && !a) {
      if (before.gone.includes(rel)) found.push({ path: rel, unsure: true, b: null, a: null, when: 0 })
    } else if (!b || !a || b.id !== a.id) found.push({ path: rel, b: side(b), a: side(a), when })
  }
  // A new file is surely the request's when it was made or moved since it began, or holds what a deleted one held.
  const deleted = new Set(found.filter((f) => f.b && !f.a).map((f) => f.b!.id))
  const records = found.map((f): RecFile => {
    const a = after.files[f.path]
    let unsure = f.unsure
    if (!f.b && a && !deleted.has(a.id) && Math.max(a.born, a.ctime) < since - SLACK_MS) unsure = true
    const key = f.path.toLowerCase()
    let by = [...(edits.get(key) || [])]
    let via: RecFile['via'] = by.length ? 'edit' : null
    if (!via && !record.shared) {
      // A deleted file has no time of its own: its folder's says when something left it, and a command can name it.
      const when = f.a || f.notKept ? f.when : folderTime(root, f.path)
      const name = path.posix.basename(f.path).toLowerCase()
      const ran = record.work.filter((w) => w.kind === 'command' &&
        ((when >= w.start - 500 && when <= w.end + 1500) || (!f.a && !!w.command && w.command.toLowerCase().includes(name))))
      by = [...new Set(ran.map((w) => w.agent))]
      if (by.length) via = 'command'
    }
    // Somebody else's hands on it too: never ticked for them.
    if (via === 'edit' && f.a && f.when > edited(key) + AFTER_MS && !commanded(f.when)) via = null
    if (others.has(key) || between.has(f.path)) { via = null; by = between.has(f.path) ? [] : by }
    const was = !!(f.b || before.skipped[f.path] || before.gone.includes(f.path))
    const is = !!(f.a || after.skipped[f.path])
    return { path: f.path, kind: !was ? 'new' : !is ? 'deleted' : 'changed', b: f.b, a: f.a, ...(f.notKept || f.unsure ? { added: null, removed: null } : counts(store, f.b, f.a)), by, via, ...(unsure ? { unsure: true as const } : {}), ...(f.notKept ? { notKept: true as const } : {}) }
  })
  // A file that had to go for a folder to stand there, or a folder for a file, is that change's doing.
  for (const f of records) {
    if (f.via || f.a || between.has(f.path) || others.has(f.path.toLowerCase())) continue
    const took = records.find((o) => o.via && o.a && (o.path.startsWith(`${f.path}/`) || f.path.startsWith(`${o.path}/`)))
    if (took) { f.via = took.via; f.by = [...took.by] }
  }
  return records.sort((x, y) => x.path.localeCompare(y.path))
}
