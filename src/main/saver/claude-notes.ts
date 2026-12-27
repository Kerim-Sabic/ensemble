// Claude Code keeps notes of its own for a folder and puts their list (about 830 tokens, with the rules for writing them)
// before every conversation. Ensemble has a memory that every agent shares. So those notes are read into it once, each
// with its source and as not confirmed, and only when all of a folder's are safe there is Claude Code's own switched
// off for the agents Ensemble runs. Its files are never changed or removed: in a terminal it works as before.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { neverKeep, scopeKey, type NoteKind } from '@shared/memory'
import type { MemoryNote } from '@shared/types'
import type { MemoryStore } from '../memory'
import { readJson, writeJson } from '../util'

/** What the receipt says: "Picked up from Claude Code’s own notes on 24 Dec. Not confirmed by you." */
export const FROM = 'Claude Code’s own notes'
/** The memory holds this much of one note; the file has the rest. */
const BODY = 3600
/** Longer folder names are cut and numbered by Claude Code in a way of its own. */
const LONGEST = 180

export interface OwnNote { name: string; about: string; kind: NoteKind; body: string }

/** One of its files: a head with name, description and type, then the note. */
export function readOwnNote(text: string, file: string): OwnNote | null {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  const head = m?.[1] || ''
  const body = (m ? m[2] : text).trim()
  const of = (key: string): string => (new RegExp(`^\\s*${key}:\\s*(.+)$`, 'm').exec(head)?.[1] || '').trim().replace(/^(["'])(.*)\1$/, '$2')
  if (!body && !of('description')) return null
  const type = of('type')
  const name = (of('name') || path.basename(file, '.md')).replace(/[-_]+/g, ' ').trim()
  return { name: name.charAt(0).toUpperCase() + name.slice(1), about: of('description'), kind: type === 'feedback' || type === 'user' ? 'preference' : 'fact', body: body || of('description') }
}

/** The folder itself and the repository it belongs to: Claude Code keeps one set of notes for all worktrees of one. */
export function homesOf(cwd: string): string[] {
  const out = [path.resolve(cwd)]
  for (let at = out[0]; ; ) {
    const git = path.join(at, '.git')
    try {
      const s = fs.statSync(git)
      out.push(at)
      if (s.isFile()) {
        const dir = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(git, 'utf8'))?.[1]?.trim()
        const i = dir ? path.resolve(at, dir).replace(/\\/g, '/').lastIndexOf('/.git/worktrees/') : -1
        if (dir && i > 0) out.push(path.resolve(path.resolve(at, dir).slice(0, i)))
      }
      break
    } catch {
      /* not here */
    }
    const up = path.dirname(at)
    if (up === at) break
    at = up
  }
  return [...new Set(out)]
}

const slug = (folder: string): string => folder.replace(/[^a-zA-Z0-9]/g, '-')
interface Taken { [file: string]: { print: string; id: string } }

/**
 * Reads the notes of a folder into the memory. True: nothing of them is missing there, so Claude Code's own may rest.
 * False leaves everything as it was: a note that could not be read or kept, a secret, a place of the person's choosing.
 */
export function takeOver(o: { cwd: string; configDirs: string[]; store: MemoryStore; ledger: string }): boolean {
  try {
    const dirs = new Set<string>()
    for (const home of homesOf(o.cwd)) {
      if (slug(home).length > LONGEST) return false
      for (const c of o.configDirs) dirs.add(path.join(c, 'projects', slug(home), 'memory'))
    }
    for (const c of o.configDirs) {
      const own = path.join(c, 'settings.json')
      if (fs.existsSync(own) && /"autoMemory(?:Directory|Enabled)"/.test(fs.readFileSync(own, 'utf8'))) return false
    }
    const taken = readJson<Taken>(o.ledger, {})
    const scope = scopeKey(o.cwd)
    let changed = false
    for (const dir of dirs) {
      let names: string[] = []
      try {
        names = fs.readdirSync(dir).filter((n) => n.endsWith('.md') && n !== 'MEMORY.md')
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
        return false
      }
      for (const n of names) {
        const file = path.join(dir, n)
        const text = fs.readFileSync(file, 'utf8')
        const print = createHash('sha1').update(text).digest('hex')
        const key = `${scope}|${file.replace(/\\/g, '/').toLowerCase()}`
        const before = taken[key]
        // Read before and unchanged: what the person did with it here since (changed, retired, forgotten) stands.
        if (before?.print === print) continue
        const own = readOwnNote(text, file)
        if (!own) continue
        if (neverKeep(text) === 'a secret') return false
        const note = put(o.store, own, { scope, file, at: fs.statSync(file).mtimeMs, id: before?.id })
        taken[key] = { print, id: note }
        changed = true
      }
    }
    if (changed) writeJson(o.ledger, taken)
    return true
  } catch {
    return false
  }
}

function put(store: MemoryStore, own: OwnNote, o: { scope: string | null; file: string; at: number; id?: string }): string {
  const lead = own.about && !own.body.includes(own.about) ? `${own.about}\n\n` : ''
  const whole = lead + own.body
  const body = whole.length <= BODY ? whole : `${whole.slice(0, BODY).trimEnd()}\n[The rest is in ${o.file}]`
  const mine = (n: MemoryNote): boolean => (n.scope || null) === o.scope && n.status !== 'forgotten' && n.status !== 'replaced'
  const old = o.id ? store.get(o.id) : undefined
  if (old && !mine(old)) return old.id
  // Several accounts can hold the same note.
  const same = store.notes.find((n) => mine(n) && n.title === own.name && n.body === body)
  if (same) return same.id
  let title = own.name
  for (let k = 2; store.notes.some((n) => n !== old && mine(n) && n.title.toLowerCase() === title.toLowerCase()); k++) title = `${own.name} (${k})`
  // The person made it theirs since: what Claude Code wrote anew waits beside it for a yes.
  const theirs = old?.trust === 'user'
  return store.save({ ...(old && !theirs ? { id: old.id } : {}), title: theirs ? old!.title : title, body, kind: own.kind, scope: o.scope, trust: 'inferred', source: { by: 'review', chatTitle: FROM, at: o.at }, ...(theirs ? { waiting: true, replaces: old!.id } : {}) }, 'claude-code').id
}

/** One line on each of them for the start of a conversation: what there is to look up, never as an instruction. */
export function ownNotesLine(notes: MemoryNote[], cwd: string, most = 1100): string {
  const scope = scopeKey(cwd)
  const list = notes.filter((n) => (n.status || 'active') === 'active' && n.trust === 'inferred' && n.source?.chatTitle === FROM && n.scope === scope).sort((a, b) => (b.source?.at || 0) - (a.source?.at || 0))
  if (!list.length) return ''
  const out: string[] = []
  let room = most
  for (const n of list) {
    const first = n.body.replace(/\s+/g, ' ').trim()
    const line = `  - ${n.title}: ${first.length > 130 ? `${first.slice(0, 129).trimEnd()}…` : first}`
    if (line.length > room) break
    out.push(line)
    room -= line.length + 1
  }
  const rest = list.length - out.length
  return `- Noted by Claude agents in earlier work here, not confirmed by the user. Read one with memory_search before you rely on it:\n${out.join('\n')}${rest ? `\n  - and ${rest} more` : ''}`
}
