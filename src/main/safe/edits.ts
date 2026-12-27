// Several exact changes in several files as one step: all of them or none. Each text to replace has to be there exactly
// once; the files are written beside the old ones first and then swapped in. If the app ends in the middle, the next
// start puts back what was already swapped, so half a change never stays.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { TeamTool, ToolOutput } from '../providers/types'
import { uid, writeJson } from '../util'
import { below } from './lies'

export interface Change { path: string; old?: string; new: string; all?: boolean }
export type Changed = { ok: true; files: string[]; diff: string } | { ok: false; error: string }
interface Journal { files: { path: string; tmp: string; was: string | null; to: string }[] }

export const MOST_CHANGES = 60
const MAX_BYTES = 5 * 1024 * 1024
/** What starts programs or holds rights: an agent's own tool asks about these. */
const APART = /(?:^|\/)(?:\.git|\.(?:claude|codex|gemini|antigravity|grok)[^/]*|\.agents|\.vscode|\.idea|\.husky|\.devcontainer|\.ssh|\.github\/workflows)(?:\/|$)|(?:^|\/)(?:\.mcp\.json|\.env(?:\.(?!example$|sample$|template$)[^/]*)?|\.npmrc|\.(?:bash|zsh)[^/]*|\.profile|[^/]*profile\.ps1)$/i
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
const inside = (root: string, full: string): string | null => { const r = path.relative(root, full); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.replace(/\\/g, '/') : null }

/** Where a file really is, its links followed: it may not lead out of the folder. */
function placeOf(root: string, file: string): { full: string; rel: string } | string {
  const rel = below(root, file)
  if (!rel) return `${file} is not in the folder you work in. Use your own edit tool for it.`
  const full = path.join(root, rel)
  if (APART.test(rel)) return `${file} is a settings or key file. Use your own edit tool for it.`
  let dir = full
  for (;;) {
    try {
      const st = fs.lstatSync(dir)
      if (dir === full && st.isSymbolicLink()) return `${file} is a link. Name the file it leads to.`
      if (!inside(fs.realpathSync.native(root), fs.realpathSync.native(dir)) && fs.realpathSync.native(dir) !== fs.realpathSync.native(root)) return `${file} leads out of the folder you work in.`
      return { full, rel }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return `${file} cannot be read.`
      dir = path.dirname(dir)
    }
  }
}

const lineOf = (text: string, at: number): number => text.slice(0, at).split('\n').length
const block = (sign: string, text: string): string => text.replace(/\r/g, '').split('\n').slice(0, 14).map((l) => `${sign}${l.slice(0, 200)}`).join('\n') + (text.split('\n').length > 14 ? `\n${sign}…` : '')

export function changeFiles(root: string, dataDir: string, list: Change[], o: { dry?: boolean } = {}): Changed {
  if (!Array.isArray(list) || !list.length) return { ok: false, error: 'Say at least one change.' }
  if (list.length > MOST_CHANGES) return { ok: false, error: `At most ${MOST_CHANGES} changes in one step.` }
  const files = new Map<string, { rel: string; was: Buffer | null; text: string; mode?: number }>()
  const diff: string[] = []
  const wrong: string[] = []
  for (const [n, c] of list.entries()) {
    const at = `Change ${n + 1} (${String(c?.path ?? '').slice(0, 200)})`
    if (typeof c?.path !== 'string' || !c.path || typeof c.new !== 'string' || (c.old !== undefined && typeof c.old !== 'string')) { wrong.push(`${at}: give path, old and new as text.`); continue }
    const p = placeOf(root, c.path)
    if (typeof p === 'string') { wrong.push(`${at}: ${p}`); continue }
    let f = files.get(p.full)
    if (!f) {
      let was: Buffer | null = null
      let mode: number | undefined
      try {
        const st = fs.statSync(p.full)
        if (!st.isFile() || st.size > MAX_BYTES) { wrong.push(`${at}: it is ${st.isFile() ? 'larger than 5 MB' : 'not a file'}.`); continue }
        was = fs.readFileSync(p.full)
        mode = st.mode
      } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') { wrong.push(`${at}: it cannot be read.`); continue } }
      const text = was ? was.toString('utf8') : ''
      if (was && !Buffer.from(text, 'utf8').equals(was)) { wrong.push(`${at}: it is not plain text in UTF-8.`); continue }
      files.set(p.full, (f = { rel: p.rel, was, text, mode }))
    }
    if (!c.old) {
      if (f.was || f.text) { wrong.push(`${at}: the file is there already. Give the exact text to replace in "old".`); continue }
      f.text = c.new
      diff.push(`${f.rel} (new)\n${block('+', c.new)}`)
      continue
    }
    // Most models write \n; the file keeps its own line ends.
    const crlf = !f.text.includes(c.old) && f.text.includes('\r\n')
    const fit = (s: string): string => (crlf ? s.replace(/\r?\n/g, '\r\n') : s)
    const old = fit(c.old)
    const count = f.text.split(old).length - 1
    if (!count) { wrong.push(`${at}: the text in "old" is not there${n && list.slice(0, n).some((x) => x.path === c.path) ? ' after the changes before it' : ''}. Read the file again and copy it exactly.`); continue }
    if (count > 1 && !c.all) { wrong.push(`${at}: the text in "old" is there ${count} times (first at lines ${lineOf(f.text, f.text.indexOf(old))} and ${lineOf(f.text, f.text.indexOf(old, f.text.indexOf(old) + 1))}). Give more of the text around it, or all: true.`); continue }
    diff.push(`${f.rel}:${lineOf(f.text, f.text.indexOf(old))}${count > 1 ? ` (${count} places)` : ''}\n${block('-', c.old)}\n${block('+', c.new)}`)
    f.text = f.text.split(old).join(fit(c.new))
  }
  if (wrong.length) return { ok: false, error: `Nothing was changed, in no file.\n${wrong.join('\n')}` }
  const all = [...files].map(([full, f]) => ({ full, ...f, next: Buffer.from(f.text, 'utf8') })).filter((f) => !f.was?.equals(f.next))
  if (!all.length) return { ok: false, error: 'Nothing was changed: the files are like that already.' }
  if (o.dry) return { ok: true, files: all.map((f) => f.rel), diff: '' }

  const id = uid('e').replace(/[^a-z0-9]/gi, '').toLowerCase()
  const note = path.join(dataDir, 'edits', `${id}.json`)
  const steps = all.map((f, n) => ({ ...f, tmp: `${f.full}.~ensemble-${id}-${n}` }))
  const clean = (): void => { for (const s of steps) try { fs.rmSync(s.tmp, { force: true }) } catch { /* the next start takes it */ } }
  if (!writeJson(note, { files: steps.map((s) => ({ path: s.full, tmp: s.tmp, was: s.was && s.was.toString('base64'), to: sha(s.next) })) } satisfies Journal)) return { ok: false, error: 'Nothing was changed: the drive of Ensemble’s data is full.' }
  const swapped: typeof steps = []
  try {
    for (const s of steps) {
      fs.mkdirSync(path.dirname(s.tmp), { recursive: true })
      fs.writeFileSync(s.tmp, s.next, s.mode === undefined ? {} : { mode: s.mode })
    }
    // Somebody else may have written meanwhile: then theirs stays and nothing of this is done.
    for (const s of steps) {
      const is = fs.existsSync(s.full) ? fs.readFileSync(s.full) : null
      if (is ? !s.was?.equals(is) : s.was) throw new Error(`${s.rel} was changed by somebody else meanwhile`)
    }
    for (const s of steps) { fs.renameSync(s.tmp, s.full); swapped.push(s) }
  } catch (e) {
    let left = ''
    for (const s of swapped.reverse()) {
      try { if (s.was) fs.writeFileSync(s.full, s.was); else fs.rmSync(s.full, { force: true }) } catch { left += ` ${s.rel} could not be put back yet.` }
    }
    clean()
    if (!left) gone(note)
    return { ok: false, error: `Nothing was changed: ${(e as NodeJS.ErrnoException).code ? `a file could not be written (${(e as NodeJS.ErrnoException).code})` : (e as Error).message}.${left}` }
  }
  gone(note)
  return { ok: true, files: all.map((f) => f.rel), diff: diff.join('\n\n').slice(0, 7000) }
}

const gone = (file: string): void => { for (const f of [file, `${file}.sum`, `${file}.bak`, `${file}.pending`]) try { fs.rmSync(f, { force: true }) } catch { /* taken at the next start */ } }

/** At the start of the app: a change cut off in the middle is taken back, unless somebody changed the file since. */
export function finishEdits(dataDir: string): number {
  const dir = path.join(dataDir, 'edits')
  let n = 0
  let names: string[] = []
  try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json')) } catch { return 0 }
  for (const name of names) {
    let ok = true
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Journal
      for (const f of j.files) {
        try {
          if (/\.~ensemble-[a-z0-9]+-\d+$/.test(f.tmp)) fs.rmSync(f.tmp, { force: true })
          if (!fs.existsSync(f.path) || sha(fs.readFileSync(f.path)) !== f.to) continue
          if (f.was === null) fs.rmSync(f.path)
          else fs.writeFileSync(f.path, Buffer.from(f.was, 'base64'))
          n++
        } catch { ok = false }
      }
    } catch { /* never finished being written: nothing had been swapped */ }
    if (ok) gone(path.join(dir, name))
  }
  return n
}

/** The agents' tool for it. `may` asks where asking is due and keeps what could not be put back; words: not done. */
export function changeFilesTool(o: { root(): string; dataDir: string; may(root: string, list: Change[], signal?: AbortSignal): Promise<string | null>; after(root: string, files: string[]): Promise<string> }): TeamTool {
  const no = (text: string): ToolOutput => ({ text, isError: true })
  return {
    name: 'change_files', rare: true,
    description: 'Make several exact changes in one or more files in one step: all of them or none. Each `old` text has to be there exactly once. Use it instead of a script when more than two places change. The answer shows what changed and names the tests that cover it.',
    schema: {
      changes: z.array(z.object({
        path: z.string(),
        old: z.string().optional().describe('The exact text to replace. Leave out to make a new file'),
        new: z.string(),
        all: z.boolean().optional().describe('true: every place it stands'),
      })).describe('In order. Later ones see the earlier ones'),
    },
    run: async (a, signal) => {
      const root = o.root()
      const list = (Array.isArray(a.changes) ? a.changes : []) as Change[]
      // First whether it fits at all: nobody is asked about a change that cannot be made.
      const fits = changeFiles(root, o.dataDir, list, { dry: true })
      if (!fits.ok) return no(fits.error)
      const words = await o.may(root, list, signal)
      if (words) return no(words)
      const r = changeFiles(root, o.dataDir, list)
      if (!r.ok) return no(r.error)
      const tests = await o.after(root, r.files).catch(() => '')
      return `Changed ${r.files.length === 1 ? r.files[0] : `${r.files.length} files`}.${tests ? ` ${tests}` : ''}\n\n${r.diff}`
    },
  }
}
