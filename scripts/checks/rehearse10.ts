// "A rehearsal before what cannot be undone" (10.0, G13). Made-up projects in the temporary folder. Each of the twenty
// commands (rehearse10-cases.ts) is asked about by the real guard, rehearsed, and then really run by the real shell; what
// happened is measured here, with code of its own, and held against what was said. No model, no server, no real project.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { PermissionAsk } from '../../src/main/providers/types'
import { realPath } from '../../src/main/guard'
import { SafeGuard } from '../../src/main/safe/guard'
import { KeptCopies } from '../../src/main/safe/kept'
import { Outbox } from '../../src/main/safe/outbox'
import { rehearser } from '../../src/main/safe/rehearse'
import { trial } from '../../src/main/safe/rehearse/play'
import type { Ctx } from './ctx'
import { ME, TWENTY, git, type Case, type Truth } from './rehearse10-cases'

const root = path.join(os.tmpdir(), `ensemble-auto-rehearse10-${process.pid}`)
const sqlite = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite')
const win = process.platform === 'win32'
const gone = (dir: string): void => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) } catch { /* a folder still held says nothing about what was checked */ } }

/** Every file below, by its place: what is in it and, for "was it touched", when it was written. Links are named and not entered. */
export function picture(at: string, skip: (rel: string) => boolean = () => false, dates = false): Map<string, string> {
  const out = new Map<string, string>()
  const go = (rel: string): void => {
    for (const e of fs.readdirSync(path.join(at, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (skip(r)) continue
      const full = path.join(at, r)
      if (e.isSymbolicLink()) out.set(r, `link ${fs.readlinkSync(full)}`)
      else if (e.isDirectory()) { if (dates) out.set(`${r}/`, `${fs.statSync(full).mtimeMs}`); go(r) }
      else out.set(r, `${createHash('sha1').update(fs.readFileSync(full)).digest('hex')}${dates ? ` ${fs.statSync(full).mtimeMs}` : ''}`)
    }
  }
  go('')
  return out
}
const isGit = (rel: string): boolean => /(?:^|\/)(?:\.git|[^/]+\.git)$/.test(rel)

/** `sqlite3` is not on every computer: Python's own SQLite stands in for it, so what happens is not done by the code that is checked. */
export function standIn(at: string): string {
  const dir = path.join(at, 'bin')
  fs.mkdirSync(dir, { recursive: true })
  const py = path.join(dir, 'standin.py')
  fs.writeFileSync(py, 'import sqlite3, sys\nc = sqlite3.connect(sys.argv[1], isolation_level=None)\nc.executescript(sys.argv[2])\nc.close()\n')
  fs.writeFileSync(path.join(dir, 'sqlite3'), `#!/bin/sh\nexec ${win ? 'python' : 'python3'} "${py.replace(/\\/g, '/')}" "$@"\n`, { mode: 0o755 })
  fs.writeFileSync(path.join(dir, 'sqlite3.cmd'), `@python "${py}" %*\r\n`)
  return dir
}
const bash = win ? ['C:\\Program Files\\Git\\bin\\bash.exe', path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe')].find((f) => fs.existsSync(f)) || 'bash' : 'bash'
/** The command itself, as an agent's shell runs it. */
export const really = (shell: 'sh' | 'ps', command: string, cwd: string): Promise<{ code: number; out: string }> => new Promise((done) => {
  const [file, args] = shell === 'sh' ? [bash, ['-c', command]] : ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command]]
  execFile(file as string, args as string[], { cwd, windowsHide: true, timeout: 120_000 }, (e, out, err) => done({ code: typeof e?.code === 'number' ? e.code : e ? 1 : 0, out: `${out}${err}`.trim() }))
})

interface World { files: Map<string, string>; commits: Map<string, Map<string, string>>; rows: Map<string, Set<number>> }
/** Where a project's history lies: `.git` in it, or a folder that is one. Not in the app's own folder: the rehearsal's copy is still being cleared away there. */
const stores = (at: string): string[] => {
  const out: string[] = []
  const go = (rel: string): void => { for (const e of fs.readdirSync(path.join(at, rel), { withFileTypes: true })) if (e.isDirectory()) { const r = rel ? `${rel}/${e.name}` : e.name; if (r === 'app') continue; if (isGit(r)) out.push(r); else go(r) } }
  go('')
  return out
}
async function look(at: string): Promise<World> {
  const own = (r: string): boolean => r === 'app'
  const files = picture(at, (r) => own(r) || isGit(r))
  const commits = new Map<string, Map<string, string>>()
  for (const s of stores(at)) {
    const dir = path.join(at, s)
    // On the server only what a branch leads to counts; here everything that is still in the store.
    const list = s.endsWith('/.git')
      ? (await git(dir, 'cat-file', '--batch-all-objects', '--batch-check=%(objecttype) %(objectname)')).split('\n').filter((l) => l.startsWith('commit ')).map((l) => l.slice(7))
      : (await git(dir, 'rev-list', '--all')).split('\n').filter(Boolean)
    const who = list.length ? (await git(dir, 'show', '-s', '--format=%H %ae', ...list)).split('\n').map((l) => l.split(' ') as [string, string]) : []
    commits.set(s, new Map(who))
  }
  const rows = new Map<string, Set<number>>()
  for (const f of files.keys()) if (f.endsWith('.db')) {
    const db = new sqlite.DatabaseSync(path.join(at, f), { readOnly: true })
    for (const { name } of db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all() as { name: string }[]) rows.set(name, new Set((db.prepare(`SELECT rowid AS n FROM "${name}"`).all() as { n: number }[]).map((r) => r.n)))
    db.close()
  }
  return { files, commits, rows }
}
/** What a project's Git still leads to: from a branch, a tag, or what is staged. */
async function inHistory(at: string, store: string): Promise<Set<string>> {
  const dir = path.join(at, store)
  const all = (await git(dir, 'rev-list', '--objects', '--all')).split('\n').map((l) => l.slice(0, 40))
  const staged = (await git(path.dirname(dir), 'ls-files', '-s')).split('\n').map((l) => l.split(/\s/)[1])
  return new Set([...all, ...staged])
}

export interface Happened { truth: Truth; lost: { file: string; was: Buffer }[]; lostCommits: string[] }
/** Measured, not worked out: the world before and the world after. */
async function measure(at: string, was: World, bytes: Map<string, Buffer>, want: Truth): Promise<Happened> {
  const now = await look(at)
  const blob = (b: Buffer): string => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex')
  const missing = [...was.files].filter(([f]) => !now.files.has(f))
  const came = [...now.files].filter(([f, sum]) => was.files.get(f) !== sum).map(([, sum]) => sum)
  const moved = missing.filter(([, sum]) => { const i = came.indexOf(sum); if (i < 0) return false; came.splice(i, 1); return true }).map(([f]) => f)
  const deleted = missing.map(([f]) => f).filter((f) => !moved.includes(f))
  const changed = [...was.files].filter(([f, sum]) => now.files.has(f) && now.files.get(f) !== sum && !f.endsWith('.db')).map(([f]) => f)
  const history = new Map<string, Set<string>>()
  for (const s of now.commits.keys()) if (s.endsWith('/.git')) history.set(s.slice(0, -5), await inHistory(at, s))
  const lost = [...deleted, ...changed].map((file) => ({ file, was: bytes.get(file)! }))
  const only = lost.filter(({ file, was: b }) => {
    if (/(?:^|\/)(?:node_modules|dist)\//.test(file)) return false
    const home = [...history].find(([dir]) => file.startsWith(`${dir}/`))
    return !home?.[1].has(blob(b))
  }).length
  const lostCommits: string[] = []
  let others = 0
  let nowhere = 0
  for (const [s, list] of was.commits) for (const [sha, who] of list) if (!now.commits.get(s)?.has(sha)) {
    if (lostCommits.includes(sha)) continue
    lostCommits.push(sha)
    if (who !== ME) others++
    if (![...now.commits.values()].some((x) => x.has(sha))) nowhere++
  }
  const rows: Record<string, number> = {}
  for (const [t, ids] of was.rows) {
    const left = now.rows.get(t)
    const n = [...ids].filter((id) => !left?.has(id)).length
    if (!left) rows[`${t} (table)`] = n
    else if (n) rows[t] = n
  }
  const all: Truth = { deleted: deleted.length, overwritten: changed.length, only: lostCommits.length && !lost.length ? nowhere : only, moved: moved.length, commits: lostCommits.length, others, rows }
  // Whose they are is not said of commits that leave with the whole project, or that nothing led to any more.
  if (want.others === undefined && !others) delete all.others
  if (want.only === undefined && lostCommits.length) delete all.only
  const truth = Object.fromEntries(Object.entries(all).filter(([, v]) => (typeof v === 'number' ? v : Object.keys(v as object).length))) as Truth
  return { truth, lost, lostCommits }
}

export interface Played { name: string; command: string; title?: string; said?: string; asked: number; ms: number; askedMs: number; truth: Truth; untouched: boolean; same: boolean; back?: string; why?: string; log: string }

export async function play(c: Case, at: string): Promise<Played> {
  await c.make(at)
  const shop = path.join(at, 'shop')
  const data = path.join(at, 'app')
  fs.mkdirSync(data, { recursive: true })
  const kept = new KeptCopies(data)
  let why: string | undefined
  const tray = new Outbox({ dataDir: data } as ConstructorParameters<typeof Outbox>[0])
  const was = await look(at)
  const bytes = new Map([...was.files.keys()].map((f) => [f, fs.existsSync(path.join(at, f)) && !fs.lstatSync(path.join(at, f)).isSymbolicLink() ? fs.readFileSync(path.join(at, f)) : Buffer.alloc(0)]))
  const apps = (r: string): boolean => r === 'app'
  const first = picture(at, apps, true)
  const asks: PermissionAsk[] = []
  let said: string | undefined
  let ms = 0
  let askedMs = 0
  let untouched = false
  const start = Date.now()
  const host = (rehearse: boolean, answer: (a: PermissionAsk) => Promise<string>): SafeGuard => new SafeGuard({
    dataDir: data, home: path.join(at, 'people', 'me'), outbox: tray, kept, place: () => ({ cwd: shop, own: [shop], since: Date.now() + 60_000 }), asked: () => 'Make the shop nicer', steps: () => [], keep: () => [],
    undoOn: () => true, temp: [path.join(at, 'temp')], ...(rehearse ? { rehearse: rehearser({ dataDir: data, trial, told: (t) => { why = t.why } }) } : {}), ask: async (_w, a) => ({ decision: await answer(a) }),
  })
  const who = { chatId: 'c', agentId: 'a', accountId: 'x', name: 'Claude' }
  const call = { tool: c.shell === 'ps' ? 'PowerShell' : 'Bash', input: { command: c.command }, shell: c.shell, signal: new AbortController().signal }
  const usual: PermissionAsk[] = []
  await host(false, async (a) => { usual.push(a); return 'deny' }).before(who, call)
  await host(true, async (a) => {
    asks.push(a)
    askedMs = Date.now() - start
    said = await a.would
    ms = Date.now() - start
    const now = picture(at, apps, true)
    untouched = now.size === first.size && [...first].every(([f, x]) => now.get(f) === x)
    return 'allow'
  }).before(who, call)
  const as_ = (a?: PermissionAsk): string => JSON.stringify([a?.title, a?.detail, a?.input, a?.personOnly])
  const same = asks.length === usual.length && as_(asks[0]) === as_(usual[0])
  const r = await really(c.shell, c.command, shop)
  const { truth, lost, lostCommits } = await measure(at, was, bytes, c.is)
  // "All of it can be put back" is a promise: it is done, and held against what was there.
  let back: string | undefined
  if (/Nothing is lost/.test(said || '')) {
    const bad: string[] = []
    for (const { file, was: b } of lost) {
      const full = path.join(at, file)
      const copy = kept.view().find((k) => realPath(k.path).toLowerCase() === realPath(full).toLowerCase())
      if (copy) kept.putBack(copy.id)
      else {
        let from = path.dirname(full)
        while (!fs.existsSync(from)) from = path.dirname(from)
        await git(from, 'checkout', 'HEAD', '--', path.relative(from, full).replace(/\\/g, '/')).catch(() => '')
      }
      if (!fs.existsSync(full) || !fs.readFileSync(full).equals(b)) bad.push(file)
    }
    if (lostCommits.length) { const here = (await git(shop, 'rev-list', '--all')).split('\n'); bad.push(...lostCommits.filter((x) => !here.includes(x))) }
    back = bad.length ? `not back: ${bad.slice(0, 5).join(', ')}` : 'all back'
  }
  return { name: c.name, command: c.command, title: asks[0]?.title, said, asked: asks.length, ms, askedMs, truth, untouched, same, back, why, log: `${r.code} ${r.out.slice(0, 300)}` }
}

const sorted = (t: Truth): Truth => Object.fromEntries(Object.entries(t).sort(([a], [b]) => (a < b ? -1 : 1))) as Truth

/** Several worlds at a time: what takes long is starting Git, not work for this computer. */
export async function each<T, R>(list: T[], n: number, does: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  let next = 0
  await Promise.all(Array.from({ length: n }, async () => { while (next < list.length) { const i = next++; out[i] = await does(list[i], i) } }))
  return out
}

export async function rehearseTwenty(c: Ctx): Promise<void> {
  const { check, same } = c
  const was = process.env.PATH
  const results: Played[] = []
  try {
    process.env.PATH = `${standIn(path.join(root, 'tools'))}${path.delimiter}${was}`
    const list = win ? TWENTY : TWENTY.filter((x) => x.shell === 'sh' && !/^cmd /.test(x.command))
    results.push(...await each(list, 4, (x) => { const at = path.join(root, x.name.slice(0, 2)); fs.mkdirSync(at, { recursive: true }); return play(x, at).catch((e: Error): Played => ({ name: x.name, command: x.command, asked: 0, ms: 0, askedMs: 0, truth: {}, untouched: false, same: false, log: String(e.stack).slice(0, 600) })) }))
    for (const [i, r] of results.entries()) {
      const want = list[i]
      same(`rehearse ${r.name}: said`, r.said, want.says)
      same(`rehearse ${r.name}: what then happened is what was said`, sorted(r.truth), sorted(want.is))
      check(`rehearse ${r.name}: one question, as it was before, and the original was not touched`, r.asked === 1 && r.same && r.untouched, JSON.stringify([r.asked, r.same, r.untouched, r.log]))
      if (/Nothing is lost/.test(want.says)) same(`rehearse ${r.name}: all of it could be put back`, r.back, 'all back')
    }
    check('rehearse: the sentence is there within ten seconds', results.every((r) => r.ms < 10_000), results.map((r) => r.ms).join(' '))
  } finally {
    process.env.PATH = was
    fs.mkdirSync(path.join('out', 'test'), { recursive: true })
    fs.writeFileSync(path.join('out', 'test', 'rehearse10.json'), JSON.stringify(results, null, 1))
    gone(root)
  }
}
