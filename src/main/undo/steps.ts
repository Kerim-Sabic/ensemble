// What a step of an agent did to the files it names, seen by the app itself: how each was when the step began and
// when it ended. With that, a file's way from before the request to after it is a chain of the team's own steps;
// where a link is missing, somebody else had a hand in it. Only fingerprints are kept.
import fs from 'node:fs'
import path from 'node:path'
import { sha } from './store'

/** One file across one step. `from` is left out where it could not be told. */
export interface Seen { path: string; from?: string | null; to?: string | null; sure: boolean }
/** `gone`: folders the step removed or moved away. `names`: every path its command writes to by name. */
export interface Evidence { seen: Seen[]; gone: string[]; names: string[] }

/** Looked at on the main thread, so nothing large. */
const MAX_LOOK = 1024 * 1024
const MAX_NAMES = 60
/** A step whose own words do not say what it wrote is only believed when there was no time for a hand in between. */
const SHORT_MS = 1_000
/** A command that names the file it writes. */
const COMMAND_MS = 10_000

type Op = { edits: { old: string; new: string; all: boolean }[] } | { write: string } | { diff: string; kind: string } | null
type Look = { is: 'file'; id: string; text: string } | { is: 'absent' } | { is: 'folder' } | { is: 'unknown' }

function look(full: string): Look {
  try {
    const st = fs.lstatSync(full)
    if (st.isDirectory()) return { is: 'folder' }
    if (!st.isFile() || st.size > MAX_LOOK) return { is: 'unknown' }
    const bytes = fs.readFileSync(full)
    return { is: 'file', id: sha(bytes), text: bytes.toString('utf8') }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    return { is: code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : 'unknown' }
  }
}

const crlf = (s: string): string => s.replace(/\r?\n/g, '\r\n')
const even = (s: string): string => s.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')

function swap(text: string, list: { old: string; new: string; all: boolean }[]): string | null {
  let now = text
  for (const e of list) {
    // Taking a line out takes its line end along.
    const pairs = [[e.old, e.new], [crlf(e.old), crlf(e.new)]]
    const hit = pairs.find(([a]) => a && now.includes(a))
    if (!hit) {
      if (e.old || now) return null
      now = e.new
      continue
    }
    now = e.all ? now.split(hit[0]).join(hit[1]) : now.replace(hit[0], () => hit[1])
  }
  return now
}

/** A unified diff put on a text, or taken off it. Null when it does not fit. */
export function patched(text: string, diff: string, off = false): string | null {
  const lines = text.split('\n')
  const out: string[] = []
  let at = 0
  let inside = false
  for (const raw of diff.replace(/\n$/, '').split('\n')) {
    const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw)
    if (head) {
      const [start, n] = off ? [Number(head[3]), head[4]] : [Number(head[1]), head[2]]
      const from = n === '0' ? start : start - 1
      if (from < at || from > lines.length) return null
      while (at < from) out.push(lines[at++])
      inside = true
      continue
    }
    if (!inside || raw.startsWith('\\')) continue
    const mark = raw[0] || ' '
    const body = raw.slice(1)
    if (mark === ' ' || mark === (off ? '+' : '-')) {
      if (lines[at]?.replace(/\r$/, '') !== body.replace(/\r$/, '')) return null
      if (mark === ' ') out.push(lines[at])
      at++
    } else out.push(body)
  }
  return inside ? [...out, ...lines.slice(at)].join('\n') : null
}

/** What the step should have made of the text; null when its words do not say. */
function forward(before: string | null, op: Op): string | null {
  if (!op) return null
  if ('write' in op) return op.write
  if ('edits' in op) return before === null ? (op.edits.length === 1 && !op.edits[0].old ? op.edits[0].new : null) : swap(before, op.edits)
  if (op.kind === 'add') return op.diff
  return before === null ? null : patched(before, op.diff)
}

function backward(after: string, op: Op): string | null {
  if (!op || 'write' in op) return null
  if ('edits' in op) {
    const back = [...op.edits].reverse().map((e) => ({ old: e.new, new: e.old, all: e.all }))
    // Taken back only where there is one way to.
    if (back.some((e) => !e.old || (!e.all && after.split(e.old).length !== 2))) return null
    return swap(after, back)
  }
  return op.kind === 'update' ? patched(after, op.diff, true) : null
}

const same = (a: string, b: string): boolean => even(a) === even(b)

// ───────────── a command's own words ─────────────

const WRITES = /^(rm|rmdir|del|erase|rd|unlink|mv|move|cp|copy|tee|touch|truncate|remove-item|ri|move-item|mi|copy-item|cpi|rename-item|ren|rni|set-content|sc|add-content|ac|out-file|new-item|ni|rustfmt)$/
const WRITES_IF: [RegExp, RegExp][] = [
  [/^sed$/, /^(-[a-zA-Z]*i|--in-place)/], [/^perl$/, /^-[a-z0-9]*i/], [/^prettier$/, /^(-w|--write)$/], [/^(eslint|biome|ruff|stylelint)$/, /^(--fix|--write|format)$/],
  [/^gofmt$/, /^-w$/], [/^black$/, /./], [/^git$/, /^(rm|mv|checkout|restore)$/],
]

const COPIES = /^(cp|copy|copy-item|cpi)$/

/** Where a copy goes: the place it names for that, or else the last one. */
function copiesTo(rest: string[]): string | undefined {
  const i = rest.findIndex((r) => /^(-t|--target-directory|-dest\w*)$/i.test(r))
  if (i >= 0) return rest[i + 1]
  const to = rest.map((r) => /^--target-directory=(.+)$/.exec(r)?.[1]).find(Boolean)
  const plain = rest.filter((r) => !r.startsWith('-'))
  return to || (plain.length > 1 ? plain[plain.length - 1] : undefined)
}

const REMOVES = /^(rm|rmdir|del|erase|rd|unlink|remove-item|ri)$/
const MOVES = /^(mv|move|move-item|mi)$/

/** What a command takes from where it was: `rm a`, and the first of `mv a b`. `moved`: it has a new place. */
export const takesAway = (command: string, cwd: string): { path: string; moved: boolean }[] => {
  const out: { path: string; moved: boolean }[] = []
  writesTo(command, cwd, (path, moved) => void out.push({ path, moved }))
  return out
}

/** The paths a command writes to and says so: `rm a`, `mv a b`, `sed -i … a`, `… > a`. */
export function writesTo(command: string, cwd: string, takes?: (path: string, moved: boolean) => void): string[] {
  const out = new Set<string>()
  let dir = cwd
  for (const part of command.slice(0, 20_000).split(/&&|\|\||[;|\n]/)) {
    const words: string[] = []
    for (const m of part.matchAll(/(\d?>{1,2}\s*(?!&))|"((?:[^"\\]|\\.)*)"|'([^']*)'|([^\s"'<>()`]+)/g)) {
      if (m[1]) words.push(/^2/.test(m[1]) ? '' : '>')
      else words.push(m[2] ?? m[3] ?? m[4])
    }
    const add = (w: string | undefined): void => {
      if (!w || w === '>' || w.startsWith('-') || /[*?$]/.test(w) || w.length > 1000 || out.size >= MAX_NAMES) return
      const p = process.platform === 'win32' ? w.replace(/^\/([a-zA-Z])\//, '$1:/') : w
      const full = path.resolve(dir, p)
      if (full !== path.resolve(cwd)) out.add(full)
    }
    words.forEach((w, i) => { if (w === '>') add(words[i + 1]) })
    const plain = words.filter((w, i) => w && w !== '>' && words[i - 1] !== '>')
    while (plain.length && (/^\w+=/.test(plain[0]) || /^(sudo|npx|bunx|pnpm|yarn|exec|dlx|env|time|command|&|\{|then|do)$/.test(plain[0]))) plain.shift()
    const [first = '', ...rest] = plain
    const program = path.basename(first.replace(/\\/g, '/')).replace(/\.(exe|cmd)$/i, '').toLowerCase()
    if (/^(cd|pushd|set-location|sl)$/.test(program) && rest[0]) {
      dir = path.resolve(dir, process.platform === 'win32' ? rest[0].replace(/^\/([a-zA-Z])\//, '$1:/') : rest[0])
      continue
    }
    // A copy only reads what it copies: the person may be saving that very file meanwhile.
    if (takes && (REMOVES.test(program) || MOVES.test(program))) {
      const moved = MOVES.test(program)
      const to = moved ? copiesTo(rest) : undefined
      const had = out.size
      rest.filter((r) => r !== to).forEach(add)
      for (const full of [...out].slice(had)) takes(full, moved)
      continue
    }
    if (COPIES.test(program)) add(copiesTo(rest))
    else if (WRITES.test(program) || WRITES_IF.some(([p, flag]) => p.test(program) && rest.some((r) => flag.test(r)))) rest.forEach(add)
  }
  return [...out]
}

// ───────────── the steps under way ─────────────

const EDITS = /^(Edit|Write|MultiEdit|NotebookEdit)$/
const COMMANDS = /^(Bash|PowerShell|Shell)$/
/** Several changes in one step (src/main/safe/edits.ts). */
const TOGETHER = 'mcp__team__change_files'

function filesOf(name: string, input: Record<string, unknown>, cwd: string): { full: string; op: Op }[] {
  const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
  if (EDITS.test(name)) {
    const file = str(input.file_path) || str(input.notebook_path)
    if (!file) return []
    const edit = (e: Record<string, unknown>): { old: string; new: string; all: boolean } | null => {
      const [a, b] = [str(e.old_string), str(e.new_string)]
      return a === undefined || b === undefined ? null : { old: a, new: b, all: e.replace_all === true }
    }
    const list = Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]).map(edit) : [edit(input)]
    const content = name === 'NotebookEdit' ? undefined : str(input.content)
    return [{ full: path.resolve(cwd, file), op: content !== undefined ? { write: content } : list.length && list.every(Boolean) ? { edits: list as { old: string; new: string; all: boolean }[] } : null }]
  }
  if (name === TOGETHER && Array.isArray(input.changes)) {
    const by = new Map<string, Op>()
    for (const c of (input.changes as Record<string, unknown>[]).slice(0, MAX_NAMES)) {
      const [file, old, to] = [str(c?.path), str(c?.old), str(c?.new)]
      if (!file) continue
      const full = path.resolve(cwd, file)
      const had = by.get(full)
      if (to === undefined || had === null || (had && !('edits' in had))) by.set(full, null)
      else if (!old) by.set(full, had ? null : { write: to })
      else by.set(full, { edits: [...(had?.edits || []), { old, new: to, all: c.all === true }] })
    }
    return [...by].map(([full, op]) => ({ full, op }))
  }
  if (name === 'FileChange' && Array.isArray(input.changes)) {
    const diffs = Array.isArray(input.diffs) ? (input.diffs as unknown[]) : []
    return (input.changes as { path?: unknown; kind?: unknown }[]).slice(0, MAX_NAMES).flatMap((c, i) =>
      typeof c.path === 'string' ? [{ full: path.resolve(cwd, c.path), op: typeof diffs[i] === 'string' ? { diff: diffs[i] as string, kind: String(c.kind) } : null }] : [])
  }
  return []
}

interface Open { at: number; name: string; cwd: string; command?: string; pre: Map<string, Look>; ops: Map<string, Op> }

export class Steps {
  private open = new Map<string, Open>()

  /** The step's words are known, or known better: what it names is looked at, once, before it is touched. */
  begin(id: string, cwd: string, name: string | undefined, raw: unknown): void {
    const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    let o = this.open.get(id)
    if (!o) {
      if (!name || !(EDITS.test(name) || COMMANDS.test(name) || name === 'FileChange' || name === TOGETHER)) return
      if (this.open.size > 500) this.open.delete(this.open.keys().next().value!)
      this.open.set(id, (o = { at: Date.now(), name, cwd, pre: new Map(), ops: new Map() }))
    }
    const fresh = (full: string): void => {
      if (o.pre.has(full)) return
      if (!o.pre.size) o.at = Date.now()
      o.pre.set(full, look(full))
    }
    if (COMMANDS.test(o.name)) {
      if (typeof input.command !== 'string' || input.run_in_background) return
      o.command = input.command
      for (const full of writesTo(input.command, cwd)) fresh(full)
    } else for (const { full, op } of filesOf(o.name, input, cwd)) {
      fresh(full)
      if (op || !o.ops.has(full)) o.ops.set(full, op)
    }
  }

  /** The step is over. Null for one that names no file. */
  end(id: string): Evidence | null {
    const o = this.open.get(id)
    this.open.delete(id)
    if (!o || !o.pre.size) return null
    const took = Date.now() - o.at
    const out: Evidence = { seen: [], gone: [], names: o.command === undefined ? [] : [...o.pre.keys()] }
    for (const [full, was] of o.pre) {
      const is = look(full)
      if (was.is === 'folder' && is.is !== 'folder') out.gone.push(full)
      const id = (l: Look): string | null | undefined => (l.is === 'file' ? l.id : l.is === 'unknown' ? undefined : null)
      const [from, to] = [id(was), id(is)]
      if (to === undefined || (was.is === 'folder' && is.is === 'folder')) continue
      if (o.command !== undefined) {
        // One that left the file alone says nothing about it.
        if (from !== to) out.seen.push({ path: full, from, to, sure: from !== undefined && took <= COMMAND_MS })
        continue
      }
      const op = o.ops.get(full) ?? null
      const text = is.is === 'file' ? is.text : null
      if (from !== to && from !== undefined) {
        const want = forward(was.is === 'file' ? was.text : null, op)
        out.seen.push({ path: full, from, to, sure: to === null || (op ? want !== null && text !== null && same(want, text) : took <= SHORT_MS) })
        continue
      }
      // Looked at too late: it was already written. Its words can say what was there, or the file is newer than the step.
      const back = text === null ? null : backward(text, op)
      if (back !== null) out.seen.push({ path: full, from: sha(Buffer.from(back)), to, sure: true })
      else if (text !== null && born(full) >= o.at - 30) out.seen.push({ path: full, from: null, to, sure: !op || same(forward(null, op) ?? '\0', text) })
      else out.seen.push({ path: full, to, sure: false })
    }
    return out
  }
}

function born(full: string): number {
  try { return fs.lstatSync(full).birthtimeMs } catch { return 0 }
}
