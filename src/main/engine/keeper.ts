import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { cleanEnv, exists } from '../util'
import { gently, isHeld } from './held'

// Starting a command that outlives the app, and finding out what became of it. What the files mean: keeper-script.ts.
//
// On Windows it takes one hop. A child of the app ends with the app, and one started "detached" loses its output. `cmd /c
// start /b` starts the keeper and ends at once: what it leaves is nobody's child, and keeps the hidden console.

const WIN = process.platform === 'win32'
const fsp = fs.promises
const slash = (p: string): string => (WIN ? p.replace(/\\/g, '/') : p)

export const FIRST_BYTES = 1024 * 1024
export const LAST_BYTES = 4 * 1024 * 1024
/** A command goes on this long when the app does not come back. Then nothing is left behind. */
export const ALONE_HOURS = 6
/** The keeper shows every two seconds that it lives. */
const BEAT_MS = 30_000

export interface Shell { perl: string; shell: string; env: Record<string, string> }
let found: Shell | null | undefined

/** The shell the agents use (Git Bash on Windows, the person's own elsewhere) and the Perl beside it. Null: not here. */
export function findShell(): Shell | null {
  if (found !== undefined) return found
  if (!WIN) {
    const own = process.env.SHELL || ''
    const shell = /\/(zsh|bash)$/.test(own) && exists(own) ? own : '/bin/bash'
    const perl = ['/usr/bin/perl', '/usr/local/bin/perl', '/opt/homebrew/bin/perl'].find(exists)
    return (found = perl && exists(shell) ? { perl, shell, env: {} } : null)
  }
  const named = process.env.CLAUDE_CODE_GIT_BASH_PATH
  const roots = [
    ...(named ? [path.resolve(path.dirname(named), '..'), path.resolve(path.dirname(named), '..', '..')] : []),
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter((x): x is string => !!x).map((x) => path.join(x, 'Git')),
  ]
  for (const git of roots) {
    const perl = path.join(git, 'usr', 'bin', 'perl.exe')
    if (!exists(perl) || !exists(path.join(git, 'usr', 'bin', 'bash.exe'))) continue
    const kind = ['mingw64', 'clangarm64', 'mingw32'].find((k) => exists(path.join(git, k)))
    return (found = { perl, shell: '/usr/bin/bash', env: { CHERE_INVOKING: '1', ...(kind ? { MSYSTEM: kind.toUpperCase() } : {}) } })
  }
  return (found = null)
}

/** Writes down what is to run. Nothing starts by it. */
export async function prepare(dir: string, o: { command: string; cwd: string; alive: string; shell: Shell; first?: number; last?: number; hours?: number }): Promise<void> {
  await fsp.mkdir(dir, { recursive: true })
  await fsp.writeFile(path.join(dir, 'command'), o.command.replace(/\r\n/g, '\n'))
  await fsp.writeFile(path.join(dir, 'spec'), [o.shell.shell, slash(o.cwd), o.hours ?? ALONE_HOURS, slash(o.alive), o.first ?? FIRST_BYTES, o.last ?? LAST_BYTES].join('\n'))
}

/** Starts the keeper of a prepared folder. `jobs`: where its script lies. Rejects when not even that could be started. */
export async function launch(dir: string, jobs: string, shell: Shell, sweep = false): Promise<void> {
  const { KEEPER } = await import('./keeper-script')
  let name = `keeper-${createHash('sha256').update(KEEPER).digest('hex').slice(0, 8)}.pl`
  let script = path.join(jobs, name)
  if (!exists(script)) {
    // Several commands may be the first at the same moment: each writes one of its own, and any of them will do.
    const own = `${script}.${path.basename(path.dirname(dir))}.tmp`
    await gently(() => fsp.writeFile(own, KEEPER), 3000)
    await gently(() => fsp.rename(own, script), 3000, () => !exists(script)).catch(async (e: unknown) => {
      if (exists(script)) return fsp.rm(own, { force: true }).catch(() => undefined)
      if (!isHeld(e)) throw e
      // Still being looked at by somebody. It can be read all the same, so it runs from where it lies.
      name = path.basename(own)
      script = own
    })
  }
  const env = cleanEnv({ ...shell.env, ENSEMBLE_RUN_DIR: slash(dir), ENSEMBLE_PERL: shell.perl, ...(sweep ? { ENSEMBLE_RUN_SWEEP: '1' } : {}) })
  const child = WIN
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"start "" /b "%ENSEMBLE_PERL%" ${name}"`], { cwd: jobs, env, windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore' })
    : spawn(shell.perl, [script], { cwd: '/', env, detached: true, stdio: 'ignore' })
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('spawn', () => resolve())
  })
  child.unref()
}

/** Takes the start away from a keeper that has not come yet. True: this command never ran and never will from this folder. */
export function claim(dir: string): boolean {
  try {
    fs.writeFileSync(path.join(dir, 'pid'), '0\n', { flag: 'wx' })
    return true
  } catch (e) {
    // The folder itself is not there: then nothing was ever prepared.
    return (e as NodeJS.ErrnoException).code === 'ENOENT'
  }
}

const read = async (file: string): Promise<string | null> => fsp.readFile(file, 'utf8').catch(() => null)

export type Life =
  | { is: 'ended'; code: number; at: number; how: 'ended' | 'stopped' | 'left' }
  /** It runs. `beat`: when it last showed so, by the file's own time. */
  | { is: 'running'; pid: number; born: number; beat: number }
  /** The start was taken back: it never ran. */
  | { is: 'never' }
  /** Nobody has come to start it yet. */
  | { is: 'coming' }
  | { is: 'gone'; at: number }

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

async function exitOf(dir: string): Promise<Life | null> {
  const m = /^(\d+) (\d+) (ended|stopped|left)\n/.exec((await read(path.join(dir, 'exit'))) || '')
  return m ? { is: 'ended', code: Number(m[1]), at: Number(m[2]), how: m[3] as 'ended' } : null
}

/** What became of it, from its own files and the system. Only what is certain is said. */
export async function lifeOf(dir: string): Promise<Life> {
  const over = await exitOf(dir)
  if (over) return over
  const pid = await read(path.join(dir, 'pid'))
  if (pid === null) return { is: 'coming' }
  if (pid.startsWith('0')) return { is: 'never' }
  const m = /^1 (\d+) (\d+)\n/.exec(pid)
  const beat = await fsp.stat(path.join(dir, 'pid')).then((s) => s.mtimeMs, () => 0)
  // Being written this moment, or the keeper died in it.
  if (!m) return Date.now() - beat > BEAT_MS ? { is: 'gone', at: beat } : { is: 'coming' }
  const [id, born] = [Number(m[1]), Number(m[2])]
  if (alive(id)) return { is: 'running', pid: id, born, beat }
  // It wrote its end and left between the two looks.
  return (await exitOf(dir)) ?? { is: 'gone', at: beat }
}

/**
 * When a process began, asked of the system. Null: nobody of this person's has that number. Undefined: no answer, which
 * says nothing. Slow on Windows: only for one that has not moved for long. Asked of the process itself there, not of the
 * system's list (Win32_Process), which takes seconds where thousands of programs run.
 */
export function bornAt(pid: number): Promise<number | null | undefined> {
  return new Promise((resolve) => {
    const done = (e: Error | null, out: string): void => {
      const said = out.trim()
      const n = WIN ? Number(said) : Date.parse(said)
      if (said && Number.isFinite(n) && n > 0) return resolve(n)
      resolve(said === 'none' || (!WIN && !said && (e as { code?: unknown } | null)?.code === 1) ? null : undefined)
    }
    if (WIN) execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; $t = if ($p) { $p.StartTime }; if ($t) { ([DateTimeOffset]$t).ToUnixTimeMilliseconds() } else { 'none' }`], { windowsHide: true, timeout: 20_000 }, done)
    else execFile('ps', ['-o', 'lstart=', '-p', String(pid)], { timeout: 10_000, env: { ...process.env, LC_ALL: 'C' } }, done)
  })
}

/** Whether the process with this number is the keeper, and not a later one that got its number. Undefined: no answer. */
export async function isOurs(pid: number, born: number): Promise<boolean | undefined> {
  const at = await bornAt(pid)
  // The keeper notes its time after it began, so whoever began later is somebody else.
  return at === undefined ? undefined : at !== null && at <= born + 1500
}

/** Whether what a killed keeper left running has been ended (launch with `sweep`). */
export const swept = (dir: string): boolean => exists(path.join(dir, 'swept'))
/** Whether somebody is still at that: on a computer where programs hang it can take long. Undefined: nobody has come yet. */
export const sweeping = (dir: string, within: number): boolean | undefined => {
  try { return Date.now() - fs.statSync(path.join(dir, 'sweeping')).mtimeMs < within } catch { return undefined }
}

/** Asks the keeper to end it with everything it started. False: that could not even be written. */
export function askStop(dir: string): boolean {
  try {
    fs.writeFileSync(path.join(dir, 'stop'), '')
    return true
  } catch {
    return false
  }
}

/**
 * Out of the system's list ("pid parent group beginning"): what the keeper `pid` started, all of each group one of
 * those leads, and what the keeper noted while it could be followed. Never the group of anybody else.
 */
export function startedBy(list: string, pid: number, near = ''): number[] {
  const rows = list.split('\n').flatMap((l) => { const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s*(.*?)\s*$/.exec(l); return m ? [{ p: Number(m[1]), of: Number(m[2]), g: Number(m[3]), at: m[4]!.replace(/\s+/g, ' ') }] : [] })
  const noted = new Map(near.split('\n').map((l) => { const at = l.indexOf(' '); return [Number(l.slice(0, at)), l.slice(at + 1).trim()] as const }))
  const all = new Set([pid, ...rows.filter((r) => r.at && noted.get(r.p) === r.at).map((r) => r.p)])
  for (let had = 0; had !== all.size;) {
    had = all.size
    for (const r of rows) if (r.p > 1 && r.p !== process.pid && ((r.of > 1 && all.has(r.of)) || (r.g > 1 && r.g !== pid && all.has(r.g) && rows.some((x) => x.p === r.g && x.g === r.g)))) all.add(r.p)
  }
  all.delete(pid)
  return [...all]
}

/** Without the keeper's help, when it does not answer. */
export async function endHard(pid: number, born: number, dir?: string): Promise<void> {
  if (pid <= 1 || !(await isOurs(pid, born))) return
  await new Promise<void>((resolve) => {
    if (WIN) execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 20_000 }, () => resolve())
    else execFile('ps', ['-A', '-o', 'pid=,ppid=,pgid=,lstart='], { timeout: 10_000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C' } }, (_e, list) => {
      let near = ''
      try { near = dir ? fs.readFileSync(path.join(dir, 'near'), 'utf8') : '' } catch { /* nothing was noted */ }
      for (const p of [...startedBy(String(list || ''), pid, near), pid]) try { process.kill(p, 'SIGKILL') } catch { /* gone */ }
      resolve()
    })
  })
}

// ───────────── what it said ─────────────

/** The files of an output that is still being written, in order. */
async function parts(dir: string): Promise<{ n: number; file: string }[]> {
  const names = await fsp.readdir(dir).catch(() => [] as string[])
  return names.flatMap((x) => (x === 'out.log' ? [{ n: 0, file: x }] : /^out\.\d+$/.test(x) ? [{ n: Number(x.slice(4)), file: x }] : [])).sort((a, b) => a.n - b.n).map((x) => ({ n: x.n, file: path.join(dir, x.file) }))
}

async function slice(file: string, from: number, most: number): Promise<Buffer> {
  const fh = await fsp.open(file, 'r').catch(() => null)
  if (!fh) return Buffer.alloc(0)
  try {
    const { size } = await fh.stat()
    const n = Math.min(most, Math.max(0, size - from))
    const { buffer, bytesRead } = await fh.read(Buffer.alloc(n), 0, n, from)
    return buffer.subarray(0, bytesRead)
  } finally {
    await fh.close()
  }
}

/** The end of its output, where a reader goes on from there, and how many bytes there are so far. */
export function tailOf(dir: string, bytes = 64 * 1024): { text: string; place: Place; size: number } {
  const all: { n: number; file: string; size: number }[] = []
  try {
    for (const x of fs.readdirSync(dir)) {
      const n = x === 'out.log' ? 0 : /^out\.\d+$/.test(x) ? Number(x.slice(4)) : -1
      if (n >= 0) all.push({ n, file: path.join(dir, x), size: fs.statSync(path.join(dir, x)).size })
    }
  } catch { /* deleted, or being put together this moment: what was found counts */ }
  all.sort((a, b) => a.n - b.n)
  let out: Buffer = Buffer.alloc(0)
  for (const p of [...all].reverse()) {
    const want = Math.min(bytes - out.length, p.size)
    if (want <= 0) continue
    const part = Buffer.alloc(want)
    try {
      const fd = fs.openSync(p.file, 'r')
      try { out = Buffer.concat([part.subarray(0, fs.readSync(fd, part, 0, want, p.size - want)), out]) } finally { fs.closeSync(fd) }
    } catch { break }
  }
  // Not from the middle of a letter.
  let i = 0
  while (i < 4 && i < out.length && (out[i]! & 0xc0) === 0x80) i++
  const last = all.at(-1)
  return { text: out.subarray(i).toString('utf8'), place: { n: last?.n ?? 0, from: last?.size ?? 0 }, size: all.reduce((n, p) => n + p.size, 0) }
}

/** Where a reader of the live output stands. */
export interface Place { n: number; from: number }

/** What came since the last look, at most `most` bytes; moves the place on. */
export async function newOutput(dir: string, at: Place, most = 64 * 1024): Promise<Buffer> {
  const all = await parts(dir)
  const here = all.find((p) => p.n === at.n)
  const got = here ? await slice(here.file, at.from, most) : Buffer.alloc(0)
  at.from += got.length
  const next = all.find((p) => p.n > at.n)
  if (!got.length && next) { at.n = next.n; at.from = 0 }
  return got
}

/** What its output takes on the disk. */
export async function sizeOnDisk(dir: string): Promise<number> {
  let n = 0
  for (const p of await parts(dir)) n += await fsp.stat(p.file).then((s) => s.size, () => 0)
  return n
}
export async function dropOutput(dir: string): Promise<boolean> {
  for (const p of await parts(dir)) await fsp.rm(p.file, { force: true })
  return !(await parts(dir)).length
}
