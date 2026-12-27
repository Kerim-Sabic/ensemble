// What one request changed: the difference between the picture before it and the one after it, and who the record
// of the team's steps says changed each file.
import os from 'node:os'
import path from 'node:path'
import type { UndoDoubt } from '@shared/undo'
import { realPath } from '../guard'
import { holds } from '../safe/lies'
import { Store } from './store'
import { type Evidence, takesAway } from './steps'
import { type Picture, SLACK_MS } from './take'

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
  /** What the app saw of it. Without, nothing is known of whose bytes a file holds. */
  saw?: Evidence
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
  /** Not surely the team's alone: listed apart, never ticked by itself. */
  doubt?: UndoDoubt
  unsure?: true
  notKept?: 'large' | 'locked'
}

/** The names a step gave, as names of this folder, whichever of its names it was given by: a folder opened through a link has two. */
export function inFolder(root: string, file: string): string | null {
  const by = (dir: string, full: string): string | null => {
    const rel = path.relative(dir, full)
    return !rel || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel.replace(/\\/g, '/').toLowerCase()
  }
  const full = path.resolve(root, file)
  const named = by(root, full)
  if (named) return named
  const lies = realPath(root)
  // Another drive or computer is not asked about: it may not answer.
  const drive = (p: string): string => path.parse(p).root.toLowerCase()
  return by(lies, full) ?? ([root, lies].some((d) => drive(d) === drive(full)) ? by(lies, realPath(full)) : null)
}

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
  if (!a.length || !b.length) return { added: b.length, removed: a.length }
  if (a.length * b.length > 300_000) {
    // Too much to line up: lines found on both sides, wherever they are, count as kept.
    const have = new Map<string, number>()
    for (const l of a) have.set(l, (have.get(l) || 0) + 1)
    let kept = 0
    for (const l of b) { const n = have.get(l); if (n) { kept++; have.set(l, n - 1) } }
    return { added: b.length - kept, removed: a.length - kept }
  }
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

/**
 * What the request brought in from outside the folder: a file that was taken from its place there, or copied from it
 * before it was deleted. It may well be the person's, and taking it away here would leave it nowhere.
 */
function fetched(root: string, work: readonly Work[]): (key: string, ids: ReadonlySet<string>) => boolean {
  const base = realPath(root)
  // Where it lies counts, whatever way it was named by.
  const lies = (p: string): string => realPath(path.resolve(root, p))
  const out = (at: string): boolean => !holds(base, at) && !holds(at, base)
  const tmp = realPath(os.tmpdir())
  const temp = (at: string): boolean => holds(tmp, at) || /^(?:[a-z]:)?[\\/](?:(?:private|var)[\\/])?tmp[\\/]/i.test(at)
  // What a program put into the temp folder, and what the team wrote itself before, is not the person's.
  const own = new Set(work.flatMap((w) => (w.saw?.seen || []).filter((s) => s.from === null).map((s) => lies(s.path).toLowerCase())))
  const persons = (p: string): boolean => { const at = lies(p); return out(at) && !own.has(at.toLowerCase()) && !(temp(at) && !temp(base)) }
  const bytes = new Set<string>()
  const taken: { name: string; moved: boolean; by: Work }[] = []
  for (const w of work) {
    for (const s of w.saw?.seen || []) if (s.to === null && s.from && persons(s.path)) bytes.add(s.from)
    if (w.command) for (const t of takesAway(w.command, base)) if (persons(t.path)) taken.push({ name: path.basename(t.path).toLowerCase(), moved: t.moved, by: w })
  }
  if (!bytes.size && !taken.length) return () => false
  /** The steps that name the file as something they make. */
  const made = (key: string): Work[] => work.filter((w) => w.kind === 'command' && [...(w.saw?.seen || []).map((s) => s.path), ...(w.saw?.names || [])].some((p) => { const rel = inFolder(root, p); return rel !== null && (key === rel || key.startsWith(`${rel}/`)) }))
  return (key, ids) => {
    if ([...ids].some((id) => bytes.has(id))) return true
    if (!taken.length) return false
    // The same command moved it here; or a command that made this file names the one that was deleted then or later.
    return made(key).some((w) => taken.some((t) => (t.moved ? t.by === w : (w.command || '').toLowerCase().split(t.name).length > (t.by === w ? 2 : 1))))
  }
}

/** How long after a command's end a write is still dated within it. Only for saying so: it ticks nothing. */
const AROUND_MS = 500

export function changes(store: Store, root: string, before: Picture, after: Picture, since: number, record: Record_): RecFile[] {
  const work = [...record.work].sort((x, y) => x.end - y.end)
  const edits = new Map<string, Set<string>>()
  for (const w of work) {
    if (w.kind !== 'edit') continue
    for (const p of w.paths || []) {
      const rel = inFolder(root, p)
      if (rel) edits.set(rel, (edits.get(rel) || new Set()).add(w.agent))
    }
  }
  /** Every step that was seen to touch a file, in order; folders that went; and what each command names. */
  const steps = new Map<string, { agent: string; kind: Work['kind']; from?: string | null; to?: string | null; sure: boolean }[]>()
  const gone: { rel: string; agent: string }[] = []
  const named: { agent: string; rels: string[] }[] = []
  for (const w of work) {
    for (const s of w.saw?.seen || []) {
      const rel = inFolder(root, s.path)
      if (rel) steps.set(rel, [...(steps.get(rel) || []), { agent: w.agent, kind: w.kind, from: s.from, to: s.to, sure: s.sure }])
    }
    for (const g of w.saw?.gone || []) {
      const full = path.resolve(root, g)
      // The chat's own folder, or one above it.
      const rel = full === path.resolve(root) || path.resolve(root).startsWith(full + path.sep) ? '' : inFolder(root, g)
      if (rel !== null) gone.push({ rel, agent: w.agent })
    }
    if (w.saw?.names.length) named.push({ agent: w.agent, rels: w.saw.names.flatMap((p) => inFolder(root, p) ?? []) })
  }
  const under = (rel: string, top: string): boolean => !top || rel === top || rel.startsWith(`${top}/`)
  const came = fetched(root, work)
  const others = new Set(record.others.map((p) => inFolder(root, p)).filter(Boolean))
  const between = new Set(record.between)
  const side = (e: { id: string; size: number } | undefined): Side | null => (e ? { id: e.id, size: e.size } : null)
  const paths = new Set([...Object.keys(before.files), ...Object.keys(after.files), ...Object.keys(before.skipped), ...Object.keys(after.skipped), ...before.gone])
  const found: { path: string; unsure?: true; notKept?: 'large' | 'locked'; b: Side | null; a: Side | null; when: number }[] = []
  for (const rel of paths) {
    const b = before.files[rel]
    const a = after.files[rel]
    const sb = before.skipped[rel]
    const sa = after.skipped[rel]
    if (sb || sa) {
      const same = sb && sa && sb.size === sa.size && sb.mtime === sa.mtime
      if (!same) found.push({ path: rel, notKept: sb?.why === 'large' || sa?.why === 'large' ? 'large' : 'locked', b: side(b), a: side(a), when: sa?.mtime ?? a?.mtime ?? 0 })
      continue
    }
    const when = a ? Math.max(a.mtime, a.ctime) : 0
    if (b?.unsure) found.push({ path: rel, unsure: true, b: side(b), a: side(a), when })
    else if (!b && !a) {
      if (before.gone.includes(rel)) found.push({ path: rel, unsure: true, b: null, a: null, when: 0 })
    } else if (!b || !a || b.id !== a.id) found.push({ path: rel, b: side(b), a: side(a), when })
  }
  // A new file is the request's only when it was made since it began, or holds what a deleted one held: a rename.
  const deleted = new Map(found.filter((f) => f.b && !f.a && !f.unsure && !f.notKept && f.b.size > 0).map((f) => [f.b!.id, f.path]))
  const records = found.map((f): RecFile => {
    const a = after.files[f.path]
    const key = f.path.toLowerCase()
    const unsure = f.unsure || (!f.b && a && !f.notKept && !deleted.has(a.id) && (a.born || a.ctime) < since - SLACK_MS) || undefined
    const chain = steps.get(key) || []
    let by = [...(edits.get(key) || [])]
    let via: RecFile['via'] = by.length ? 'edit' : null
    let ok = false
    if (!f.a && !f.notKept) {
      // Gone, and a step was seen to take it, or the folder it was in: nobody's later work is in it.
      const last = chain.at(-1)
      const folder = gone.find((g) => under(key, g.rel))
      if (last && last.to === null) { ok = true; via ??= last.kind; if (!by.length) by = [last.agent] }
      else if (folder) { ok = true; if (!by.length) { by = [folder.agent]; via = 'command' } }
    } else if (f.a && chain.length) {
      // From before the request to after it by the team's own steps alone, each starting where the last one ended.
      let cur: string | null | undefined = f.b?.id ?? null
      ok = true
      for (const s of chain) {
        if (!s.sure || s.from === undefined || s.from !== cur) ok = false
        cur = s.to
      }
      if (cur !== f.a.id) ok = false
      for (const s of chain) if (!by.includes(s.agent)) by.push(s.agent)
      via ??= 'command'
    }
    // Moved by a command that names both ends: the same bytes, so nobody's work is lost either way.
    if (!ok && !f.b && f.a) {
      const old = deleted.get(f.a.id)?.toLowerCase()
      const mover = old && named.find((n) => n.rels.some((r) => under(old, r)) && n.rels.some((r) => under(key, r)))
      if (mover) { ok = true; if (!by.length) { by = [mover.agent]; via = 'command' } }
    }
    let doubt: RecFile['doubt']
    if (between.has(f.path)) { doubt = 'between'; ok = false }
    else if (others.has(key)) { doubt = 'other'; ok = false }
    else if (ok && f.a && came(key, new Set([f.a.id, ...chain.flatMap((s) => (s.to ? [s.to] : []))]))) doubt = 'mixed'
    else if (!ok) {
      const when = f.when
      const ran = work.filter((w) => w.kind === 'command' && w.end !== Infinity && (!f.a || (when >= w.start - AROUND_MS && when <= w.end + AROUND_MS)))
      doubt = via ? 'mixed' : ran.length ? 'command' : 'other'
    }
    const was = !!(f.b || before.skipped[f.path] || before.gone.includes(f.path))
    const is = !!(f.a || after.skipped[f.path])
    return { path: f.path, kind: !was ? 'new' : !is ? 'deleted' : 'changed', b: f.b, a: f.a, ...(f.notKept || f.unsure ? { added: null, removed: null } : counts(store, f.b, f.a)), by, via, ...(doubt ? { doubt } : {}), ...(unsure ? { unsure: true as const } : {}), ...(f.notKept ? { notKept: f.notKept } : {}) }
  })
  // Only capitals changed: the old name went because the new one, the same file, is there.
  for (const f of records) {
    if (!f.doubt || f.a || !f.b) continue
    const twin = records.find((o) => o !== f && !o.doubt && o.a && (o.a.id === f.b!.id || o.path.startsWith(`${f.path}/`) || f.path.startsWith(`${o.path}/`)))
    // Or it had to go for what a step of the team put in its place, or was moved there.
    if (twin && f.doubt !== 'between') { delete f.doubt; f.via = twin.via; f.by = [...twin.by] }
  }
  return records.sort((x, y) => x.path.localeCompare(y.path))
}
