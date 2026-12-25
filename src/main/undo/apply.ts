// Putting files back. Before a file is written or deleted, what is there now is in the store and read back; a file
// is written beside its place and renamed into it, then read again. Nothing outside the chat's folder is touched
// and no link is followed. Every step can be run again, so a crash in the middle is finished at the next start.
import fs from 'node:fs'
import path from 'node:path'
import { clean } from '../code/disk'
import { Store, sha } from './store'
import { MAX_FILE, SLACK_MS } from './take'

/** `from`: what must be there now. `to`: what to leave. Null: no file. */
export interface Step { path: string; from: string | null; to: string | null }

export interface Journal {
  op: string
  chatId: string
  reqId: string
  kind: 'undo' | 'redo'
  root: string
  /** Folders made since then may be removed when they are left empty. */
  since: number
  steps: Step[]
}

export const JOURNAL = 'journal.json'

export type Now =
  | { kind: 'file'; id: string; mode: number }
  | { kind: 'absent' }
  /** The same name in other capitals: to Windows, the same file. */
  | { kind: 'case' }
  | { kind: 'folder' }
  /** A link on the way, or too large to be ours: not touched. */
  | { kind: 'other' }
  | { kind: 'busy' }

const temp = (full: string, op: string, i: number): string => `${full}.~ensemble-${op}-${i}`

/** What is at a path of the folder, reached through plain folders alone and named exactly so. */
export function now(root: string, rel: string, keep?: Store): Now {
  if (!clean(rel) || rel.split('/').some((s) => s.toLowerCase() === '.git')) return { kind: 'other' }
  const parts = rel.split('/')
  let dir = root
  for (let i = 0; i < parts.length; i++) {
    let names: string[]
    try { names = fs.readdirSync(dir) } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? { kind: 'absent' } : { kind: 'busy' } }
    const part = parts[i]
    const full = path.join(dir, part)
    if (!names.includes(part)) {
      const other = names.some((n) => n.toLowerCase() === part.toLowerCase())
      if (!other) return { kind: 'absent' }
      // A folder spelled otherwise still leads there; the file's own name must be exact.
      if (i === parts.length - 1) return fs.existsSync(full) ? { kind: 'case' } : { kind: 'absent' }
    }
    let st: fs.Stats
    try { st = fs.lstatSync(full) } catch { return { kind: 'absent' } }
    if (st.isSymbolicLink()) return { kind: 'other' }
    if (i < parts.length - 1) {
      if (!st.isDirectory()) return { kind: 'absent' }
      dir = full
      continue
    }
    if (st.isDirectory()) return { kind: 'folder' }
    if (!st.isFile() || st.size > MAX_FILE) return { kind: 'other' }
    try {
      const bytes = fs.readFileSync(full)
      return { kind: 'file', id: keep ? keep.put(bytes, true) : sha(bytes), mode: st.mode }
    } catch (e) {
      if (!(e as NodeJS.ErrnoException).code) throw e
      return { kind: 'busy' }
    }
  }
  return { kind: 'other' }
}

const holds = (at: Now, id: string | null): boolean => (id === null ? at.kind === 'absent' || at.kind === 'case' : at.kind === 'file' && at.id === id)

function emptyFolder(full: string): boolean {
  try { return fs.lstatSync(full).isDirectory() && fs.readdirSync(full).length === 0 } catch { return false }
}

/** The folders above a file, made one by one. False when something else is in the way. */
function folders(root: string, rel: string): boolean {
  let dir = root
  for (const part of rel.split('/').slice(0, -1)) {
    dir = path.join(dir, part)
    try {
      if (!fs.lstatSync(dir).isDirectory()) return false
    } catch {
      try { fs.mkdirSync(dir) } catch { return false }
    }
  }
  return true
}

/** Removes the folders a deleted file leaves empty, those made during the request only. */
function prune(root: string, rel: string, since: number): void {
  let dir = path.posix.dirname(rel)
  while (dir !== '.' && dir !== '/') {
    const full = path.join(root, dir)
    try {
      const st = fs.lstatSync(full)
      if (!st.isDirectory() || st.birthtimeMs < since - SLACK_MS) return
      fs.rmdirSync(full)
    } catch { return }
    dir = path.posix.dirname(dir)
  }
}

export interface Applied { done: string[]; left: { path: string; why: string }[] }

export function apply(store: Store, journal: Journal): Applied {
  const { root, op, since } = journal
  const done: string[] = []
  const left: Applied['left'] = []
  const depth = (s: Step): number => s.path.split('/').length
  // A request can have removed the chat's folder itself.
  if (journal.steps.some((s) => s.to !== null)) try { fs.mkdirSync(root, { recursive: true }) } catch { /* each step says so */ }
  // Deleting goes first, deepest first, so a folder that has to become a file again is empty by then.
  const order = journal.steps.map((s, i) => ({ s, i })).sort((a, b) =>
    Number(a.s.to !== null) - Number(b.s.to !== null) || (a.s.to === null ? depth(b.s) - depth(a.s) : depth(a.s) - depth(b.s)))
  for (const { s, i } of order) {
    const full = path.join(root, s.path)
    const tmp = temp(full, op, i)
    const leave = (why: string): void => { left.push({ path: s.path, why }) }
    try {
      try { fs.unlinkSync(tmp) } catch { /* none from before */ }
      let at = now(root, s.path)
      if (at.kind === 'folder' && s.from === null && s.to !== null && emptyFolder(full)) {
        fs.rmdirSync(full)
        at = now(root, s.path)
      }
      // Done before the app stopped, or already so.
      // A rename in capitals alone is two steps on one file: the old name is gone once the new one is written.
      const renamed = at.kind === 'case' && s.to === null && journal.steps.some((o) => o.to !== null && o.path.toLowerCase() === s.path.toLowerCase())
      // A folder standing where a file is to go is the other half of the same swap, already written.
      const swapped = at.kind === 'folder' && s.to === null && journal.steps.some((o) => o.to !== null && o.path.startsWith(`${s.path}/`))
      if (renamed || swapped || (holds(at, s.to) && !(s.to === null && at.kind === 'case'))) { done.push(s.path); continue }
      if (at.kind === 'busy') { leave('another program has it open'); continue }
      if (!holds(at, s.from)) { leave('it changed since'); continue }
      if (at.kind === 'case') { leave('a file of that name in other capitals is there'); continue }
      if (at.kind === 'file' && !(at.mode & 0o200)) { leave('it is read-only'); continue }
      const bytes = s.to === null ? null : store.get(s.to)
      if (s.to !== null && !bytes) { leave('the kept copy is gone'); continue }
      // What is there now is kept, and read back, before it is replaced.
      const kept = now(root, s.path, store)
      if (!holds(kept, s.from)) { leave('it changed since'); continue }
      store.hook(`keep ${i}`)
      if (bytes === null) {
        fs.unlinkSync(full)
        store.hook(`deleted ${i}`)
        prune(root, s.path, since)
      } else {
        if (!folders(root, s.path)) { leave('something else is in its place'); continue }
        const fd = fs.openSync(tmp, 'wx')
        try {
          fs.writeFileSync(fd, bytes)
          fs.fsyncSync(fd)
        } finally { fs.closeSync(fd) }
        if (at.kind === 'file') try { fs.chmodSync(tmp, at.mode) } catch { /* not this system's way */ }
        store.hook(`temp ${i}`)
        // Looked at once more, right before it is replaced.
        if (!holds(now(root, s.path), s.from)) { fs.unlinkSync(tmp); leave('it changed since'); continue }
        fs.renameSync(tmp, full)
        store.hook(`written ${i}`)
      }
      if (holds(now(root, s.path), s.to)) done.push(s.path)
      else leave('it did not come out as it should')
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      // Anything that is not the file system saying no is a stop, and the journal finishes it later.
      if (!code) throw e
      try { fs.unlinkSync(tmp) } catch { /* none */ }
      leave(code === 'EPERM' || code === 'EACCES' || code === 'EBUSY' ? 'another program has it open' : 'the system would not let it change')
    }
  }
  return { done, left }
}
