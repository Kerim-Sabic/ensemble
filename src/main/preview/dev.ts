// The project's own way to run ("pnpm dev"), started because the person clicked it and ended whole.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import type { DevRun } from '@shared/preview'
import { localAddress } from './shown'

const TAIL = 4_000
/** What starts a project for looking at it, the most usual first. */
const SCRIPTS = ['dev', 'start', 'preview', 'serve', 'develop', 'storybook']
type Manager = 'pnpm' | 'yarn' | 'bun' | 'npm'

async function readJson(file: string): Promise<{ scripts?: Record<string, unknown>; packageManager?: unknown } | null> {
  try {
    if ((await fs.promises.stat(file)).size > 512 * 1024) return null
    return JSON.parse(await fs.promises.readFile(file, 'utf8'))
  } catch {
    return null
  }
}

/** The package manager the project uses: what it says itself, then its lock file, looking up to the workspace's top. */
export async function managerOf(cwd: string): Promise<Manager> {
  const locks: [string, Manager][] = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['package-lock.json', 'npm']]
  let dir = path.resolve(cwd)
  for (let i = 0; i < 5; i++) {
    const said = /^(pnpm|yarn|bun|npm)@/.exec(String((await readJson(path.join(dir, 'package.json')))?.packageManager || ''))?.[1]
    if (said) return said as Manager
    for (const [file, m] of locks) if (fs.existsSync(path.join(dir, file))) return m
    const up = path.dirname(dir)
    if (up === dir || fs.existsSync(path.join(dir, '.git'))) break
    dir = up
  }
  return 'npm'
}

/** The end of what a program printed, without the codes that colour a terminal. */
// eslint-disable-next-line no-control-regex
const plain = (s: string): string => s.replace(/\u001b\][^\u0007]*\u0007|\u001b\[[0-9;?]*[ -/]*[@-~]|\r(?!\n)/g, '').replace(/[\u0000-\u0008\u000b-\u001f]/g, (c) => (c === '\r' ? '' : ' '))

/** Why it did not start, in plain words, from what it printed. */
export function whyFailed(tail: string, manager: string, code: number | null): string {
  if (/EADDRINUSE|address already in use|port \d+ is (already )?(in use|used)/i.test(tail)) {
    const port = /(?:port\s+|:)(\d{4,5})/i.exec(tail)?.[1]
    return `${port ? `Port ${port}` : 'Its port'} is already taken by another program. It may be running already.`
  }
  if (/is not recognized as an internal or external command|command not found|: not found|Cannot find (module|package)|ERR_MODULE_NOT_FOUND|node_modules missing|Local package\.json exists, but node_modules missing/i.test(tail))
    return 'Something it needs is not installed yet. Ask the team to install the project first.'
  if (/missing script/i.test(tail)) return 'The project has no such script any more.'
  if (/SyntaxError|Unexpected token|Failed to (parse|load) (config|url)|Build failed|Transform failed/i.test(tail)) return 'There is a mistake in its code that stops it from starting. Its last lines say where.'
  if (/EACCES|EPERM|permission denied/i.test(tail)) return 'It was not allowed to open a file or a port it needs.'
  return code === 0 ? 'It ended by itself without staying open.' : `It stopped while starting (${manager} ended with ${code ?? 'no code'}). Its last lines say more.`
}

const TASKKILL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
/** Ending a tree takes Windows a second or two, and longer on a busy computer. Cut short, it would leave the program running. */
const PATIENCE = 15_000

/** What Windows said it could not end, one process on each line: mostly gone by itself in that moment, and ended here if not. */
function endRest(said: string): void {
  for (const line of said.split('\n')) {
    const pid = Number(/\d{2,}/.exec(line)?.[0])
    if (pid && pid !== process.pid) try { process.kill(pid) } catch { /* it is gone */ }
  }
}

/** Ends a program and everything it started. */
export function endTree(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    const pid = child.pid
    if (!pid || child.exitCode !== null) return resolve()
    let over = false
    const done = (): void => { if (!over) { over = true; clearTimeout(limit); resolve() } }
    const limit = setTimeout(done, PATIENCE)
    child.once('close', done)
    if (process.platform === 'win32') {
      const k = spawn(TASKKILL, ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
      let said = ''
      k.stderr.on('data', (d: Buffer) => { said += d.toString('latin1') })
      k.on('error', () => child.kill())
      k.on('close', () => endRest(said))
    } else {
      const signal = (s: NodeJS.Signals): void => { try { process.kill(-pid, s) } catch { child.kill(s) } }
      signal('SIGTERM')
      setTimeout(() => { if (!over) signal('SIGKILL') }, 2_000).unref()
    }
  })
}

interface Going { run: DevRun; child: ChildProcess; out: string; ended: boolean }

export class DevRuns {
  private runs = new Map<string, Going>()
  private seen = new Map<string, { at: number; list: { name: string; command: string }[] }>()

  constructor(private o: { changed(chatId: string): void; answers(chatId: string, url: string, script: string): void }) {}

  get(chatId: string): DevRun | undefined {
    const g = this.runs.get(chatId)
    return g && { ...g.run }
  }

  /** The scripts that would show the project running, with what each stands for. Read again only when the file changed. */
  async scripts(cwd: string): Promise<{ name: string; command: string }[]> {
    const file = path.join(cwd, 'package.json')
    const st = await fs.promises.stat(file).catch(() => null)
    if (!st) return []
    const old = this.seen.get(file)
    if (old?.at === st.mtimeMs) return old.list
    const all = (await readJson(file))?.scripts || {}
    const list = SCRIPTS.filter((s) => typeof all[s] === 'string' && (all[s] as string).trim()).map((name) => ({ name, command: String(all[name]).slice(0, 300) }))
    this.seen.set(file, { at: st.mtimeMs, list })
    return list
  }

  async start(chatId: string, cwd: string, script: string): Promise<DevRun> {
    const own = (await this.scripts(cwd)).find((s) => s.name === script)
    if (!own) throw new Error('The project has no such script.')
    const old = this.runs.get(chatId)
    if (old && !old.ended) {
      if (old.run.script === script) return { ...old.run }
      await this.stop(chatId)
    }
    const manager = await managerOf(cwd)
    const env = { ...process.env, BROWSER: 'none', FORCE_COLOR: '0', NO_COLOR: '1' } as NodeJS.ProcessEnv
    for (const k of Object.keys(env)) if (/^(ELECTRON_|ENSEMBLE_|NODE_OPTIONS$|npm_|INIT_CWD$)/i.test(k)) delete env[k]
    // The managers are .cmd files on Windows, which only cmd.exe starts. The name of the script is one of ours above,
    // so nothing from the project's file ever becomes part of the command line.
    const child = process.platform === 'win32'
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `${manager} run ${script}`], { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], windowsVerbatimArguments: false })
      : spawn(manager, ['run', script], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const g: Going = { run: { chatId, script, command: own.command, state: 'starting', startedAt: Date.now() }, child, out: '', ended: false }
    this.runs.set(chatId, g)
    const hear = (d: Buffer): void => {
      g.out = (g.out + plain(d.toString('utf8'))).slice(-TAIL)
      if (g.run.url) return
      const url = localAddress(g.out)
      if (!url) return
      g.run.url = url
      g.run.state = 'running'
      this.o.answers(chatId, url, script)
      this.o.changed(chatId)
    }
    child.stdout?.on('data', hear)
    child.stderr?.on('data', hear)
    const end = (code: number | null, error?: Error): void => {
      if (g.ended) return
      g.ended = true
      if (g.run.state !== 'stopped') {
        g.run.state = 'failed'
        const why = error ? `${manager} could not be started. It may not be installed on this computer.` : g.run.url ? 'It stopped by itself.' : whyFailed(g.out, manager, code)
        g.run.tail = `${why}\n\n${g.out.trim()}`.trim().slice(0, TAIL)
      }
      if (this.runs.get(chatId) === g) this.o.changed(chatId)
    }
    child.once('error', (e) => end(null, e))
    child.once('close', (code) => end(code))
    this.o.changed(chatId)
    return { ...g.run }
  }

  async stop(chatId: string, forget = false): Promise<void> {
    const g = this.runs.get(chatId)
    if (!g) return
    if (!g.ended) {
      g.run.state = 'stopped'
      await endTree(g.child)
      this.o.changed(chatId)
    }
    if (forget) this.runs.delete(chatId)
  }

  /** Ensemble is closing: nothing of a project is left running, whether or not anybody waits for it. */
  endNow(): void {
    for (const g of this.runs.values()) {
      if (g.ended || !g.child.pid) continue
      g.run.state = 'stopped'
      if (process.platform === 'win32') endRest(spawnSync(TASKKILL, ['/pid', String(g.child.pid), '/T', '/F'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'latin1', timeout: PATIENCE }).stderr || '')
      else try { process.kill(-g.child.pid, 'SIGKILL') } catch { /* it is gone */ }
    }
  }

  async dispose(): Promise<void> {
    await Promise.all([...this.runs.keys()].map((id) => this.stop(id, true)))
  }
}
