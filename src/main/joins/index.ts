// Where two states meet in Git and Git says "conflict": the files both changed are joined (join.ts) and what comes out
// is a state like any other, made in memory. No folder and no branch is touched here. All of them, or none: with one
// file left over everything goes on the way it did before.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { JoinedFile } from '@shared/joins'
import { redact } from '@shared/trace'
import { builtBeside } from '../beside'
import { isLock, kindOf } from './rows'
import type { Joined, JoinIn } from './join'

export interface GitSaid { code: number; out: Buffer; err: string }
export type Git = (args: string[], o?: { input?: string | Buffer; env?: Record<string, string> }) => Promise<GitSaid>

/** Git in a folder, or on a store of its own. */
export function gitAt(cwd: string): Git {
  const own: NodeJS.ProcessEnv = { ...process.env }
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY']) delete own[k]
  return (args, o = {}) => new Promise((done) => {
    const child = spawn('git', ['-c', 'core.quotepath=false', ...args], { cwd, windowsHide: true, env: { ...own, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', ...o.env } })
    const out: Buffer[] = []
    let err = ''
    const timer = setTimeout(() => child.kill(), 120_000)
    const end = (code: number): void => { clearTimeout(timer); done({ code, out: Buffer.concat(out), err }) }
    child.stdout.on('data', (d: Buffer) => out.push(d))
    child.stderr.on('data', (d: Buffer) => { err += d })
    child.on('error', (e) => { err ||= e.message; end(-1) })
    child.on('close', (code) => end(code ?? -1))
    child.stdin.on('error', () => undefined)
    child.stdin.end(o.input ?? '')
  })
}

/** The two commits it was worked out from. A branch may move on meanwhile: whoever writes the result down uses these and never the names again. */
export interface Of { ours: string; theirs: string }
export type Met = Of & ({ is: 'clean'; tree: string } | { is: 'joined'; tree: string; files: JoinedFile[] } | { is: 'apart'; files: string[]; why: Record<string, string> })

const MOST = 40
const SHOWN = 60_000
interface Stage { mode: string; oid: string }

/** What `ours` and `theirs` (two commits, or branches as they are at this moment) make together. Null: Git could not say. */
export async function meet(git: Git, mine: string, other: string, o: { not?: (file: string) => boolean } = {}): Promise<Met | null> {
  const [ours, theirs] = await Promise.all([mine, other].map(async (x) => { const r = await git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${x}^{commit}`]); return r.code === 0 ? r.out.toString('utf8').trim() : '' }))
  if (!ours || !theirs) return null
  const r = await git(['merge-tree', '--write-tree', '--no-messages', '-z', ours, theirs])
  if (r.code !== 0 && r.code !== 1) return null
  const [tree, ...rows] = r.out.toString('utf8').split('\0')
  if (!/^[0-9a-f]{40,64}$/.test(tree)) return null
  if (r.code === 0) return { is: 'clean', tree, ours, theirs }
  const at = new Map<string, (Stage | undefined)[]>()
  for (const line of rows) {
    const m = /^(\d+) ([0-9a-f]+) ([123])\t([\s\S]+)$/.exec(line)
    if (!m) continue
    const s = at.get(m[4]) || []
    s[Number(m[3])] = { mode: m[1], oid: m[2] }
    at.set(m[4], s)
  }
  const files = [...at.keys()]
  const why: Record<string, string> = {}
  const apart = (): Met => ({ is: 'apart', files, why, ours, theirs })
  if (!files.length || files.length > MOST) return apart()
  for (const [file, s] of at) {
    if (isLock(file)) why[file] = 'a program writes this file'
    else if (!kindOf(file)) why[file] = 'it could not be checked afterwards'
    else if (!s[1]) why[file] = 'both made this file'
    else if (!s[2] || !s[3]) why[file] = 'one took away what the other changed'
    else if (s.some((x) => x && !/^100(644|755)$/.test(x.mode)) || (s[2].mode !== s[3].mode && s[1].mode !== s[2].mode && s[1].mode !== s[3].mode)) why[file] = 'it is no plain file'
    else if (o.not?.(file)) why[file] = 'it is not to be joined'
  }
  if (Object.keys(why).length) return apart()
  // Whoever says in the project how a file is to be merged, or that a program makes it, is heard.
  const say = async (from: string[]): Promise<GitSaid> => git(['check-attr', ...from, '-z', 'merge', 'linguist-generated', '--', ...files])
  let rules = await say([`--source=${ours}`])
  if (rules.code !== 0) rules = await say([])
  if (rules.code !== 0) return apart()
  const said = rules.out.toString('utf8').split('\0')
  for (let i = 0; i + 2 < said.length; i += 3) if (!/^(unspecified|text)$/.test(said[i + 2]) && !(said[i + 1] === 'linguist-generated' && /^(unset|false)$/.test(said[i + 2]))) why[said[i]] = 'the project has its own way for it'
  if (Object.keys(why).length) return apart()
  const blob = async (oid: string): Promise<string | null> => {
    const b = await git(['cat-file', 'blob', oid])
    if (b.code !== 0) return null
    const text = b.out.toString('utf8')
    // Only what can be written back to the last byte.
    return Buffer.from(text, 'utf8').equals(b.out) ? text : null
  }
  const jobs: JoinIn[] = []
  for (const [file, s] of at) {
    const [base, mine, theirs_] = await Promise.all([blob(s[1]!.oid), blob(s[2]!.oid), blob(s[3]!.oid)])
    if (base === null || mine === null || theirs_ === null) { why[file] = 'it is no plain text to join'; return apart() }
    jobs.push({ base, mine, theirs: theirs_, file })
  }
  const made = await joinAll(jobs, builtBeside('joins-worker'))
  made.forEach((m, i) => { if (!m.ok) why[jobs[i].file] = m.why })
  if (Object.keys(why).length || made.length !== jobs.length) return apart()
  const out: JoinedFile[] = []
  /** What one of them did, to be looked at later: without anything secret, and not without end. */
  const did = async (from: string, to: string): Promise<string> => {
    const all = (await git(['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-U2', from, to])).out.toString('utf8')
    // Without its head, which only names what git calls the two.
    const d = redact(all.slice(Math.max(0, all.search(/^@@/m))).replace(/\n$/, ''))
    return d.length > SHOWN ? `${d.slice(0, d.lastIndexOf('\n', SHOWN))}\n@@ -0,0 +0,0 @@ The rest is too long to show here` : d
  }
  const index = path.join(os.tmpdir(), `ensemble-join-${randomUUID()}`)
  const env = { GIT_INDEX_FILE: index }
  try {
    const lines: string[] = []
    for (const [i, { file }] of jobs.entries()) {
      const s = at.get(file)!
      const h = await git(['hash-object', '-w', '--stdin'], { input: (made[i] as { text: string }).text })
      const oid = h.out.toString('utf8').trim()
      if (h.code !== 0 || !oid) return null
      const mode = s[2]!.mode !== s[1]!.mode ? s[2]!.mode : s[3]!.mode
      lines.push(`${mode} ${oid}\t${file}`)
      const [mine, theirs_] = await Promise.all([did(s[1]!.oid, s[2]!.oid), did(s[1]!.oid, s[3]!.oid)])
      out.push({ file, mine, theirs: theirs_ })
    }
    if ((await git(['read-tree', tree], { env })).code !== 0) return null
    if ((await git(['update-index', '-z', '--add', '--replace', '--index-info'], { env, input: `${lines.join('\0')}\0` })).code !== 0) return null
    const w = await git(['write-tree'], { env })
    const now = w.out.toString('utf8').trim()
    return w.code === 0 && now ? { is: 'joined', tree: now, files: out, ours, theirs } : null
  } finally {
    await fs.promises.rm(index, { force: true }).catch(() => undefined)
    await fs.promises.rm(`${index}.lock`, { force: true }).catch(() => undefined)
  }
}

/**
 * A state both are in, written down as a commit of the two and taken into the folder that has `ours` checked out. Files
 * of the folder that are not saved in Git and would be written over stop it, as with any merge. So does a branch that
 * has moved on since the two were put together: nothing is written then, and it has to be done once more.
 */
export async function asOne(cwd: string, who: string[], two: Of & { tree: string }, message: string): Promise<{ ok: boolean; out: string; err: string }> {
  const git = gitAt(cwd)
  const say = (r: GitSaid): { ok: boolean; out: string; err: string } => ({ ok: r.code === 0, out: r.out.toString('utf8'), err: r.err })
  const c = say(await git([...who, 'commit-tree', two.tree, '-p', two.ours, '-p', two.theirs, '-m', message]))
  return c.ok ? say(await git(['merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', c.out.trim()])) : c
}

/** Off the app's own thread where the program has the file for it. */
async function joinAll(jobs: JoinIn[], worker: string | null): Promise<Joined[]> {
  if (worker) {
    const { Worker } = await import('node:worker_threads')
    return new Promise((done) => {
      const none = (): void => done(jobs.map(() => ({ ok: false, why: 'it took too long' })))
      const w = new Worker(worker, { workerData: jobs, resourceLimits: { maxOldGenerationSizeMb: 512 }, stdout: true, stderr: true })
      const timer = setTimeout(() => { none(); void w.terminate() }, 20_000)
      w.on('message', (m: Joined[]) => { done(m); void w.terminate() })
      w.on('error', none)
      w.on('exit', () => { clearTimeout(timer); none() })
    })
  }
  const { joinTexts } = await import('./join')
  const out: Joined[] = []
  for (const j of jobs) out.push(await joinTexts(j))
  return out
}
