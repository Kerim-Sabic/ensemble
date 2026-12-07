// Builds the replay set from an Ensemble data folder, read only: finished tasks whose own run
// ended with a passing test, build, type check or lint that the harness can run again itself.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { runOf } from '../../src/shared/trace'
import type { Rejection, ReplayCase, ReplaySet } from './types'

interface ChatRow { id: string; title?: string; cwd?: string | null }
interface TaskRow { id: string; title?: string; brief?: string; from?: string; to?: string; status?: string; createdAt?: number; startedAt?: number; finishedAt?: number; model?: string; effort?: string; ranOn?: string; usage?: ReplayCase['original']['usage'] }
interface ToolRec { t: 'tool'; ts: number; agent: string; name: string; command?: string; paths?: string[]; run?: { what: string; passed: boolean } }

const readJson = <T>(file: string, fallback: T): T => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

/** Git Bash paths (/c/Users/...) and quoted paths, as a path Node can use. */
function osPath(p: string): string {
  const t = p.trim().replace(/^["']|["']$/g, '')
  const m = /^\/([a-zA-Z])\/(.*)$/.exec(t)
  return m ? `${m[1].toUpperCase()}:/${m[2]}` : t
}

/** The folder holding .git above `dir`, or null. */
export function gitRoot(dir: string): string | null {
  let d = path.resolve(dir)
  for (;;) {
    if (fs.existsSync(path.join(d, '.git'))) return d
    const up = path.dirname(d)
    if (up === d) return null
    d = up
  }
}

/** Runners whose command the harness can run again as it stands (lower case, as typed in a shell). */
const RERUNNABLE = /^(npm|pnpm|yarn|bun|npx|tsc|vitest|jest|pytest|python3? -m (pytest|unittest|mypy)|mypy|pyright|ruff|eslint|cargo|go|dotnet|deno|node|make)(\s|$)/

/** A shell line split at &&, ||, ; and |, but never inside quotes. Null when a quote is left open. */
export function splitShell(line: string): string[] | null {
  const out: string[] = []
  let cur = ''
  let quote: string | null = null
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote) {
      if (ch === quote) quote = null
      cur += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
      continue
    }
    const two = line.slice(i, i + 2)
    if (two === '&&' || two === '||') {
      out.push(cur)
      cur = ''
      i++
      continue
    }
    if (ch === ';' || ch === '|') {
      out.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  if (quote) return null
  out.push(cur)
  return out.map((s) => s.trim()).filter(Boolean)
}

/**
 * The check inside a command an agent ran, as a command the harness can run again: the
 * `cd` steps before it become the folder, a leading `timeout N` or VAR=value and trailing
 * redirections are dropped, and anything after a pipe or a separator is left out. Null when
 * no step is a plain run of a test, build, type check or lint (sed edits, loops, $(…)).
 */
export function cleanCheck(command: string): { dir: string | null; command: string; kind: string } | null {
  if (/`|\$\(/.test(command)) return null
  const parts = splitShell(command)
  if (!parts) return null
  let dir: string | null = null
  for (const raw of parts) {
    let p = raw.trim()
    const cd = /^cd\s+(?:\/d\s+)?(.+)$/i.exec(p)
    if (cd) {
      dir = dir && !path.isAbsolute(osPath(cd[1])) ? path.join(dir, osPath(cd[1])) : osPath(cd[1])
      continue
    }
    p = p.replace(/^timeout\s+\d+[smh]?\s+/i, '').replace(/^(?:[A-Z_][A-Z0-9_]*=\S+\s+)+/, '')
    p = p.replace(/\s+\d?>>?\s*\S+/g, '').replace(/\s+2>&1/g, '').replace(/\s+&$/, '').trim()
    const kind = runOf(p)
    if (!kind) continue
    // A check that names an absolute path (an output folder elsewhere on the disk) would act outside the replay's worktree.
    if (!RERUNNABLE.test(p) || /[<>*]/.test(p) || /(^|\s|=)(\/[a-z]\/|[A-Za-z]:[\\/]|~\/)/.test(p)) return null
    return { dir, command: p, kind }
  }
  return null
}

/** What installs a fresh worktree's dependencies, from the lockfile nearest to the check's folder. */
export function setupFor(repo: string, subdir: string): ReplayCase['setup'] {
  let d = path.join(repo, subdir)
  for (;;) {
    const rel = path.relative(repo, d).split(path.sep).join('/')
    if (fs.existsSync(path.join(d, 'pnpm-lock.yaml'))) return { dir: rel, command: 'pnpm install --frozen-lockfile --prefer-offline' }
    if (fs.existsSync(path.join(d, 'package-lock.json'))) return { dir: rel, command: 'npm ci --no-audit --no-fund' }
    if (fs.existsSync(path.join(d, 'yarn.lock'))) return { dir: rel, command: 'yarn install --frozen-lockfile' }
    if (path.resolve(d) === path.resolve(repo)) return undefined
    d = path.dirname(d)
  }
}

function commitBefore(repo: string, ts: number): string | null {
  try {
    const out = execFileSync('git', ['-C', repo, 'log', '--all', '-1', '--format=%H', `--before=${new Date(ts).toISOString()}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 }).trim()
    return /^[0-9a-f]{40}$/.test(out) ? out : null
  } catch {
    return null
  }
}

/** The folder most of the agent's file changes were in, when it changed files. */
function changedDir(tools: ToolRec[]): string | null {
  const files = tools.flatMap((t) => t.paths || []).map(osPath).filter((p) => path.isAbsolute(p))
  if (!files.length) return null
  let common = path.dirname(files[0])
  for (const f of files.slice(1)) while (!path.resolve(f).toLowerCase().startsWith(path.resolve(common).toLowerCase()) && path.dirname(common) !== common) common = path.dirname(common)
  return common
}

function traceOf(dir: string): ToolRec[] {
  const out: ToolRec[] = []
  let files: string[] = []
  try {
    files = fs.readdirSync(dir).filter((f) => /^trace(\.\d+)?\.jsonl$/.test(f))
  } catch {
    return out
  }
  for (const f of files) {
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!line.includes('"t":"tool"')) continue
      try {
        const r = JSON.parse(line) as ToolRec
        if (r.t === 'tool') out.push(r)
      } catch {
        /* a torn line */
      }
    }
  }
  return out.sort((a, b) => a.ts - b.ts)
}

function goalMet(dir: string): boolean {
  try {
    return fs.readdirSync(dir).filter((f) => /^trace(\.\d+)?\.jsonl$/.test(f)).some((f) => /"t":"auto"[^\n]*"of":"goal"[^\n]*"event":"met"/.test(fs.readFileSync(path.join(dir, f), 'utf8')))
  } catch {
    return false
  }
}

/** Reads `dataDir` (an Ensemble data folder) and returns the replay set. Writes nothing. */
export function extract(dataDir: string, o: { max?: number } = {}): ReplaySet {
  const chats = readJson<ChatRow[]>(path.join(dataDir, 'chats.json'), [])
  const rejected: Partial<Record<Rejection, number>> = {}
  const reject = (why: Rejection): void => void (rejected[why] = (rejected[why] || 0) + 1)
  const cases: ReplayCase[] = []
  const seen = new Set<string>()
  let looked = 0
  let goalOnly = 0
  for (const chat of chats) {
    const dir = path.join(dataDir, 'chats', chat.id)
    const raw = readJson<TaskRow[] | { tasks?: TaskRow[] }>(path.join(dir, 'tasks.json'), [])
    const tasks = Array.isArray(raw) ? raw : raw.tasks || []
    const tools = traceOf(dir)
    let chatHasCase = false
    for (const t of tasks) {
      looked++
      if (t.status !== 'done') {
        reject('not finished')
        continue
      }
      if (!t.brief?.trim()) {
        reject('empty brief')
        continue
      }
      const from = t.startedAt || t.createdAt || 0
      const to = t.finishedAt || Number.MAX_SAFE_INTEGER
      const own = tools.filter((r) => r.agent === t.to && r.ts >= from && r.ts <= to)
      // The check the task ended with: the last passing run of its own work.
      const passing = own.filter((r) => r.run?.passed && r.command)
      if (!passing.length) {
        reject('no passing check in its own run')
        continue
      }
      let clean: ReturnType<typeof cleanCheck> = null
      let original = ''
      for (const r of [...passing].reverse()) {
        clean = cleanCheck(r.command || '')
        original = r.command || ''
        if (clean) break
      }
      if (!clean) {
        reject('check not rerunnable (pipes, scripts or no runner)')
        continue
      }
      const base = chat.cwd ? osPath(chat.cwd) : ''
      const where = clean.dir ? (path.isAbsolute(clean.dir) ? clean.dir : path.join(base, clean.dir)) : base
      const repo = (where && gitRoot(where)) || (changedDir(own) && gitRoot(changedDir(own)!)) || null
      if (!repo) {
        reject(where && !fs.existsSync(where) ? 'repository gone' : 'no git repository')
        continue
      }
      const workDir = where && path.resolve(where).toLowerCase().startsWith(path.resolve(repo).toLowerCase()) ? where : repo
      const subdir = path.relative(repo, workDir).split(path.sep).join('/')
      const commit = commitBefore(repo, from || Date.now())
      if (!commit) {
        reject('no commit before the start')
        continue
      }
      const key = createHash('sha1').update([repo.toLowerCase(), commit, subdir, clean.command, t.brief.trim()].join('\n')).digest('hex').slice(0, 12)
      if (seen.has(key)) {
        reject('duplicate')
        continue
      }
      seen.add(key)
      chatHasCase = true
      cases.push({
        id: `r-${key}`,
        source: { chatId: chat.id, chatTitle: chat.title || '', taskId: t.id, to: t.to || '', from: t.from || '' },
        title: t.title || '',
        brief: t.brief,
        repo: repo.split(path.sep).join('/'),
        subdir,
        commit,
        commitHow: 'before-start',
        check: { kind: clean.kind, command: clean.command, original: original.slice(0, 400) },
        setup: setupFor(repo, subdir),
        original: { status: t.status, model: t.model, effort: t.effort, ranOn: t.ranOn, startedAt: t.startedAt, finishedAt: t.finishedAt, usage: t.usage },
      })
    }
    if (!chatHasCase && goalMet(dir)) goalOnly++
  }
  cases.sort((a, b) => (b.original.finishedAt || 0) - (a.original.finishedAt || 0))
  return { createdAt: Date.now(), dataDir, cases: cases.slice(0, o.max ?? 50), qualified: cases.length, looked, rejected, goalOnly }
}
