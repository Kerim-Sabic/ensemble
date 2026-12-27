// Putting files back. Everything that has to be written is first written whole beside the project's files and read
// from there; only then does a file change place, and a file goes only once what belongs in its stead is there. What
// is replaced or deleted is in the store before. Nothing outside the chat's folder is touched and no link is
// followed. Every step can be run again, so a crash in the middle is finished at the next start.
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
  /** `go`: to a moment of the line (`to`), from another (`was`). `reqId` is then the record it makes. */
  kind: 'undo' | 'redo' | 'go'
  to?: string
  was?: string
  root: string
  /** Folders made since then may be removed when they are left empty. */
  since: number
  steps: Step[]
  /** The folder itself was not there when this began: it may be made. Any other time a folder that is not there is away. */
  bare?: true
  /** Its chat was deleted meanwhile, or this was switched off: it comes to its end, and then nothing of it is kept. */
  last?: true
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

/** Work files stand in the chat's folder itself: on the same disk, and short whatever the file's own name is. */
const temp = (root: string, op: string, i: number): string => path.join(root, `.~ensemble-${op}-${i}`)
const aside = (root: string, op: string, i: number): string => `${temp(root, op, i)}-was`

const codeOf = (e: unknown): string | undefined => (e as NodeJS.ErrnoException).code
const FULL = new Set(['ENOSPC', 'EDQUOT'])

/** What is at a path of the folder, reached through plain folders alone and named exactly so. */
export function now(root: string, rel: string, keep?: Store): Now {
  if (!clean(rel) || rel.split('/').some((s) => s.toLowerCase() === '.git')) return { kind: 'other' }
  const parts = rel.split('/')
  let dir = root
  for (let i = 0; i < parts.length; i++) {
    let names: string[]
    try { names = fs.readdirSync(dir) } catch (e) { return codeOf(e) === 'ENOENT' ? { kind: 'absent' } : { kind: 'busy' } }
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
    let bytes: Buffer
    try { bytes = fs.readFileSync(full) } catch (e) {
      if (!codeOf(e)) throw e
      return { kind: 'busy' }
    }
    // A copy that cannot be kept is not the file's fault: whoever asked hears of it.
    return { kind: 'file', id: keep ? keep.put(bytes, true) : sha(bytes), mode: st.mode }
  }
  return { kind: 'other' }
}

const holds = (at: Now, id: string | null): boolean => (id === null ? at.kind === 'absent' : at.kind === 'file' && at.id === id)

/** The folders above a file, made one by one. Those made are added to the list. False when something else is in the way. */
function folders(root: string, rel: string, made: string[] = []): boolean {
  let dir = root
  for (const part of rel.split('/').slice(0, -1)) {
    dir = path.join(dir, part)
    try {
      if (!fs.lstatSync(dir).isDirectory()) return false
    } catch {
      try { fs.mkdirSync(dir) } catch { return false }
      made.push(dir)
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
    } catch (e) {
      if (codeOf(e) !== 'ENOENT') return
    }
    dir = path.posix.dirname(dir)
  }
}

/** Removes a folder that holds nothing but empty folders. Its names, to make it again. */
function clearFolder(full: string, gone: string[]): boolean {
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(full, { withFileTypes: true }) } catch { return false }
  if (entries.some((e) => !e.isDirectory() || e.isSymbolicLink())) return false
  for (const e of entries) if (!clearFolder(path.join(full, e.name), gone)) return false
  try { fs.rmdirSync(full) } catch { return false }
  gone.push(full)
  return true
}

function wordsFor(e: unknown): string {
  const code = codeOf(e)!
  if (FULL.has(code)) return 'the disk is full'
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY' ? 'another program has it open' : 'the system would not let it change'
}

const unlink = (full: string): void => { try { fs.unlinkSync(full) } catch { /* not there */ } }

/** `stray`: files set aside that could not be cleared away yet. Their bytes are in the store. */
export interface Applied { done: string[]; left: { path: string; why: string }[]; stray: string[] }

export function apply(store: Store, journal: Journal): Applied {
  const { root, op, since } = journal
  const all = journal.steps.map((s, i) => ({ s, i, full: path.join(root, s.path) }))
  type One = (typeof all)[number]
  const puts = all.filter((x) => x.s.to !== null).sort((a, b) => a.s.path.split('/').length - b.s.path.split('/').length)
  const drops = all.filter((x) => x.s.to === null).sort((a, b) => b.s.path.split('/').length - a.s.path.split('/').length)
  const done = new Set<number>()
  const left = new Map<number, string>()
  const stray: string[] = []
  const leave = (x: One, why: string): void => { if (!done.has(x.i)) left.set(x.i, why) }
  /** Runs one step's part; the file system saying no is that file's reason, anything else is a stop. */
  const attempt = (x: One, work: () => void): void => {
    try { work() } catch (e) {
      if (!codeOf(e)) throw e
      leave(x, wordsFor(e))
    }
  }
  /** A file that has to go before another can take its place: the same name in other capitals, a file where a folder goes, or the reverse. */
  const inWay = (d: One, p: One): boolean => {
    const [a, b] = [d.s.path, p.s.path]
    return b.startsWith(`${a}/`) || a.startsWith(`${b}/`) || (a !== b && a.toLowerCase() === b.toLowerCase()) || b.toLowerCase().startsWith(`${a.toLowerCase()}/`) || a.toLowerCase().startsWith(`${b.toLowerCase()}/`)
  }

  // A request can have removed the chat's folder itself.
  if (puts.length && journal.bare) try { fs.mkdirSync(root, { recursive: true }) } catch { /* each step says so */ }

  // What an earlier try left. A file set aside goes back to its place unless what it made room for is there.
  for (const x of puts) unlink(temp(root, op, x.i))
  const away = new Set<number>()
  for (const d of drops) {
    const was = aside(root, op, d.i)
    if (!fs.existsSync(was)) continue
    if (now(root, d.s.path).kind === 'absent' && folders(root, d.s.path)) try { fs.renameSync(was, d.full); continue } catch { /* stays aside */ }
    away.add(d.i)
  }

  // First every file is written, whole, and what is there now is in the store. Nothing has changed place yet.
  const ready = new Set<number>()
  for (const p of puts) attempt(p, () => {
    const at = now(root, p.s.path)
    if (holds(at, p.s.to)) { done.add(p.i); return }
    if (at.kind === 'busy') return leave(p, 'another program has it open')
    const room = drops.some((d) => inWay(d, p))
    if (!holds(at, p.s.from) && !(p.s.from === null && room && (at.kind === 'folder' || at.kind === 'case'))) {
      // An empty folder of that name is no one's file.
      if (!(p.s.from === null && at.kind === 'folder')) return leave(p, at.kind === 'case' ? 'a file of that name in other capitals is there' : 'it changed since')
    }
    if (at.kind === 'file' && !(at.mode & 0o200)) return leave(p, 'it is read-only')
    const bytes = store.get(p.s.to!)
    if (!bytes) return leave(p, 'the kept copy is gone')
    if (at.kind === 'file' && !holds(now(root, p.s.path, store), p.s.from)) return leave(p, 'it changed since')
    store.hook(`keep ${p.i}`)
    const tmp = temp(root, op, p.i)
    try {
      const fd = fs.openSync(tmp, 'wx')
      try {
        fs.writeFileSync(fd, bytes)
        fs.fsyncSync(fd)
      } finally { fs.closeSync(fd) }
      if (sha(fs.readFileSync(tmp)) !== p.s.to) throw Object.assign(new Error('written wrongly'), { code: 'EIO' })
      if (at.kind === 'file') try { fs.chmodSync(tmp, at.mode) } catch { /* not this system's way */ }
    } catch (e) {
      unlink(tmp)
      throw e
    }
    ready.add(p.i)
    store.hook(`temp ${p.i}`)
  })
  for (const d of drops) {
    if (away.has(d.i)) { ready.add(d.i); continue }
    attempt(d, () => {
      const at = now(root, d.s.path)
      const taken = (at.kind === 'folder' || at.kind === 'case') && puts.some((p) => done.has(p.i) && inWay(d, p))
      if (holds(at, null) || taken) {
        done.add(d.i)
        // Deleted before the app stopped, its folder not yet.
        if (at.kind === 'absent') prune(root, d.s.path, since)
        return
      }
      if (at.kind === 'busy') return leave(d, 'another program has it open')
      if (at.kind === 'case') return leave(d, 'a file of that name in other capitals is there')
      if (at.kind === 'file' && at.id === d.s.from && !(at.mode & 0o200)) return leave(d, 'it is read-only')
      if (!holds(at, d.s.from) || !holds(now(root, d.s.path, store), d.s.from)) return leave(d, 'it changed since')
      store.hook(`keep ${d.i}`)
      ready.add(d.i)
    })
  }

  const usedBy = (d: One): boolean => puts.some((p) => done.has(p.i) && inWay(d, p))
  // Then each takes its place. What stands in its way is set aside, and comes back if it does not work.
  for (const p of puts) {
    if (!ready.has(p.i)) continue
    const tmp = temp(root, op, p.i)
    const made: string[] = []
    const cleared: string[] = []
    const moved: One[] = []
    try {
      let why = ''
      for (const d of drops) {
        if (!inWay(d, p) || done.has(d.i)) continue
        if (away.has(d.i)) {
          if (!usedBy(d)) moved.push(d)
          continue
        }
        if (!ready.has(d.i) || !holds(now(root, d.s.path), d.s.from)) { why = 'something else is in its place'; break }
        fs.renameSync(d.full, aside(root, op, d.i))
        away.add(d.i)
        moved.push(d)
        store.hook(`aside ${d.i}`)
      }
      if (!why && now(root, p.s.path).kind === 'folder' && !clearFolder(p.full, cleared)) why = 'something else is in its place'
      if (!why && !folders(root, p.s.path, made)) why = 'something else is in its place'
      // Looked at once more, right before it is replaced.
      if (!why && !holds(now(root, p.s.path), p.s.from)) why = 'it changed since'
      if (!why) {
        fs.renameSync(tmp, p.full)
        store.hook(`written ${p.i}`)
        if (!holds(now(root, p.s.path), p.s.to)) why = 'it did not come out as it should'
        else done.add(p.i)
      }
      if (why) leave(p, why)
    } catch (e) {
      if (!codeOf(e)) throw e
      leave(p, wordsFor(e))
    }
    if (done.has(p.i)) continue
    unlink(tmp)
    for (const dir of made.reverse()) try { fs.rmdirSync(dir) } catch { /* in use by now */ }
    for (const dir of cleared.reverse()) try { fs.mkdirSync(dir) } catch { /* there */ }
    for (const d of moved) {
      try {
        folders(root, d.s.path)
        if (now(root, d.s.path).kind !== 'absent') continue
        fs.renameSync(aside(root, op, d.i), d.full)
        away.delete(d.i)
      } catch (e) { if (!codeOf(e)) throw e }
    }
  }

  // Last, what the request had made goes: not while a file that belongs here could not be put back, for it may be that one under a new name.
  const missing = puts.find((p) => left.has(p.i) && p.s.from === null && now(root, p.s.path).kind !== 'file')
  for (const d of drops) attempt(d, () => {
    const was = aside(root, op, d.i)
    if (away.has(d.i)) {
      // Its place was not taken and yet it could not go back: it stays where it was set aside rather than being lost.
      if (!usedBy(d)) return leave(d, `it is kept as ${path.basename(was)}`)
      // Room was made with it and is taken. Its bytes are in the store.
      if (!store.get(d.s.from!)) return leave(d, 'the kept copy is gone')
      try { fs.unlinkSync(was) } catch (e) {
        if (!codeOf(e)) throw e
        if (codeOf(e) !== 'ENOENT') stray.push(was)
      }
      done.add(d.i)
      store.hook(`deleted ${d.i}`)
      return
    }
    if (done.has(d.i) || left.has(d.i)) return
    if (missing) return leave(d, `${path.posix.basename(missing.s.path)} could not be put back`)
    if (!holds(now(root, d.s.path), d.s.from)) return leave(d, 'it changed since')
    fs.unlinkSync(d.full)
    store.hook(`deleted ${d.i}`)
    prune(root, d.s.path, since)
    if (now(root, d.s.path).kind === 'file') return leave(d, 'it did not come out as it should')
    done.add(d.i)
  })
  return { done: all.filter((x) => done.has(x.i)).map((x) => x.s.path), left: all.filter((x) => !done.has(x.i)).map((x) => ({ path: x.s.path, why: left.get(x.i) || 'it changed since' })), stray }
}
