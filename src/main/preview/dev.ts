// The project's own way to run ("pnpm dev"), started because the person clicked it and ended whole.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import type { DevRun } from '@shared/preview'
import { cleanEnv } from '../util'
import { localAddress } from './shown'
import { began, listening, listeningNow } from './who'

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

/** Ends a program by its number, and what it started. Only for one that is surely ours (surelyOurs). */
function endPid(pid: number): Promise<void> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      try { process.kill(pid) } catch { /* it is gone */ }
      return resolve()
    }
    const k = spawn(TASKKILL, ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    k.on('error', () => resolve())
    k.on('close', () => resolve())
  })
}

/** What is known of a program that runs, so that it can be found again: kept on disk while it does. */
interface Kept {
  chatId: string; script: string; command: string; startedAt: number; url: string
  /** Who answered at the address, and when that was seen. */
  owner: { pid: number; at: number }
}
/** `child` is missing once the script has handed the program on and ended, and for one that was left when Ensemble closed. */
interface Going { run: DevRun; child?: ChildProcess; out: string; ended: boolean; owner?: Kept['owner']; before: Map<number, number> | null; watch?: NodeJS.Timeout }

const GOES_ON = 'It still answers. Another program keeps it running (as Docker does), so it has to be stopped there.'
const LEFT = 'It was still running when Ensemble opened again. Stop ends it.'
const portOf = (url: string): number => Number(new URL(url).port) || 80

/**
 * Whether the program with this number is the one that was seen at the address: it began after the project was started
 * and before it was seen there, so its number cannot have gone to another one since.
 */
export function surelyOurs(bornAt: number | undefined, startedAt: number, seenAt: number): boolean {
  return bornAt !== undefined && bornAt >= startedAt - 1_500 && bornAt <= seenAt + 1_500
}

export class DevRuns {
  private runs = new Map<string, Going>()
  private seen = new Map<string, { at: number; list: { name: string; command: string }[] }>()
  /** Starting and stopping, one after the other for each chat: asked for twice at once, it still runs once. */
  private turn = new Map<string, Promise<unknown>>()

  /** `file`: where what runs is kept, so that a program left behind by a crash is found again. */
  constructor(private o: { changed(chatId: string): void; answers(chatId: string, url: string, script: string): void; file?: string }) {}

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

  private inTurn<T>(chatId: string, f: () => Promise<T>): Promise<T> {
    const p = (this.turn.get(chatId) || Promise.resolve()).then(f, f)
    const kept = p.catch(() => undefined).then(() => { if (this.turn.get(chatId) === kept) this.turn.delete(chatId) })
    this.turn.set(chatId, kept)
    return p
  }

  start(chatId: string, cwd: string, script: string): Promise<DevRun> {
    return this.inTurn(chatId, () => this.launch(chatId, cwd, script))
  }

  private async launch(chatId: string, cwd: string, script: string): Promise<DevRun> {
    const own = (await this.scripts(cwd)).find((s) => s.name === script)
    if (!own) throw new Error('The project has no such script.')
    const old = this.runs.get(chatId)
    if (old && !old.ended) {
      if (old.run.script === script) return { ...old.run }
      await this.halt(chatId, old)
    }
    // Who waits at a port already is nobody of ours.
    const [manager, before] = await Promise.all([managerOf(cwd), listening()])
    // The person's own environment: with the app's, a start file lying in the project would not be found.
    const env = cleanEnv({ BROWSER: 'none', FORCE_COLOR: '0', NO_COLOR: '1' }) as NodeJS.ProcessEnv
    for (const k of Object.keys(env)) if (/^(ELECTRON_|ENSEMBLE_|NODE_OPTIONS$|npm_|INIT_CWD$)/i.test(k)) delete env[k]
    // The managers are .cmd files on Windows, which only cmd.exe starts. The name of the script is one of ours above,
    // so nothing from the project's file ever becomes part of the command line.
    const child = process.platform === 'win32'
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `${manager} run ${script}`], { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], windowsVerbatimArguments: false })
      : spawn(manager, ['run', script], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const g: Going = { run: { chatId, script, command: own.command, state: 'starting', startedAt: Date.now() }, child, out: '', ended: false, before }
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
      void this.notice(g)
    }
    child.stdout?.on('data', hear)
    child.stderr?.on('data', hear)
    const end = (code: number | null, error?: Error): void => {
      if (g.ended || !g.child || g.run.state === 'stopped') return
      // A script may start the program and end: what it started goes on, and so does its place here.
      if (!error && code === 0 && g.run.url) return void this.handedOn(g).then((on) => { if (!on) this.fail(g, 'It stopped by itself.') })
      this.fail(g, error ? `${manager} could not be started. It may not be installed on this computer.` : g.run.url ? 'It stopped by itself.' : whyFailed(g.out, manager, code))
    }
    child.once('error', (e) => end(null, e))
    child.once('close', (code) => end(code))
    this.o.changed(chatId)
    return { ...g.run }
  }

  private fail(g: Going, why: string): void {
    if (g.ended) return
    this.over(g, 'failed')
    g.run.tail = `${why}\n\n${g.out.trim()}`.trim().slice(0, TAIL)
    if (this.runs.get(g.run.chatId) === g) this.o.changed(g.run.chatId)
  }

  private over(g: Going, state: 'failed' | 'stopped'): void {
    g.ended = true
    g.run.state = state
    g.run.tail = undefined
    clearInterval(g.watch)
    this.keep()
  }

  /** Who answers at the address it named, as soon as somebody does. */
  private async notice(g: Going): Promise<void> {
    const port = portOf(g.run.url!)
    for (const wait of [300, 1_500, 4_000, 10_000]) {
      await new Promise((r) => setTimeout(r, wait).unref())
      if (g.ended || g.run.state === 'stopped' || g.before?.has(port)) return
      const pid = (await listening())?.get(port)
      if (!pid) continue
      // One that was at work before the project was started only passes the page on.
      if (g.before && ![...g.before.values()].includes(pid)) g.owner = { pid, at: Date.now() }
      return this.keep()
    }
  }

  private async handedOn(g: Going): Promise<boolean> {
    if (!(await listening())?.has(portOf(g.run.url!)) || g.ended || g.before?.has(portOf(g.run.url!))) return false
    g.child = undefined
    this.look(g)
    return true
  }

  /** Nobody tells when a program that is not our child ends: looked at now and then. */
  private look(g: Going): void {
    clearInterval(g.watch)
    g.watch = setInterval(() => void listening().then((now) => {
      if (!now || g.ended || g.child || g.run.state !== 'running') return
      const pid = now.get(portOf(g.run.url!))
      if (!pid) return this.fail(g, 'It stopped by itself.')
      // Somebody else answers there now: that one is not ours to end.
      if (g.owner && g.owner.pid !== pid) { g.owner = undefined; this.keep() }
    }), 15_000)
    g.watch.unref()
  }

  async stop(chatId: string, forget = false): Promise<void> {
    await this.inTurn(chatId, async () => {
      const g = this.runs.get(chatId)
      if (!g) return
      if (!g.ended) await this.halt(chatId, g)
      if (forget) this.runs.delete(chatId)
    })
  }

  private async halt(chatId: string, g: Going): Promise<void> {
    g.run.state = 'stopped'
    if (g.child) await endTree(g.child)
    const port = g.run.url && portOf(g.run.url)
    // Said to be stopped only when nobody answers there any more, unless somebody did before it was started.
    if (port && !g.before?.has(port)) {
      let pid = (await listening())?.get(port)
      if (pid && g.owner?.pid === pid && surelyOurs((await began([pid])).get(pid), g.run.startedAt, g.owner.at)) {
        await endPid(pid)
        for (let i = 0; i < 20 && (pid = (await listening())?.get(port)); i++) await new Promise((r) => setTimeout(r, 250))
      }
      if (pid) {
        g.run.state = 'running'
        g.run.tail = GOES_ON
        g.child = undefined
        this.look(g)
        return this.o.changed(chatId)
      }
    }
    this.over(g, 'stopped')
    this.o.changed(chatId)
  }

  // ----- what a crash leaves behind -----

  /** Written only while there is something to find again. */
  private keep(): void {
    if (!this.o.file) return
    const list: Kept[] = [...this.runs.values()].flatMap((g) => (!g.ended && g.owner && g.run.url ? [{ chatId: g.run.chatId, script: g.run.script, command: g.run.command, startedAt: g.run.startedAt, url: g.run.url, owner: g.owner }] : []))
    try {
      if (!list.length) return fs.rmSync(this.o.file, { force: true })
      fs.mkdirSync(path.dirname(this.o.file), { recursive: true })
      fs.writeFileSync(`${this.o.file}.tmp`, JSON.stringify(list))
      fs.renameSync(`${this.o.file}.tmp`, this.o.file)
    } catch { /* it is not found again, and nothing else is lost */ }
  }

  /** Programs that were still running when Ensemble closed without ending them. They are shown as running, with their Stop, and nothing is ended unasked. */
  async recall(known: (chatId: string) => boolean): Promise<void> {
    const list = this.o.file ? ((await fs.promises.readFile(this.o.file, 'utf8').then(JSON.parse).catch(() => [])) as Kept[]) : []
    if (!Array.isArray(list) || !list.length) return
    const now = await listening()
    const there = list.filter((k) => k && typeof k.chatId === 'string' && typeof k.url === 'string' && localAddress(k.url) === k.url && Number.isInteger(k.owner?.pid) && now?.get(portOf(k.url)) === k.owner.pid && known(k.chatId))
    const born = await began(there.map((k) => k.owner.pid))
    for (const k of there) {
      if (this.runs.has(k.chatId) || !surelyOurs(born.get(k.owner.pid), k.startedAt, k.owner.at)) continue
      const g: Going = { run: { chatId: k.chatId, script: String(k.script), command: String(k.command), state: 'running', url: k.url, startedAt: k.startedAt, tail: LEFT }, out: LEFT, ended: false, owner: k.owner, before: null }
      this.runs.set(k.chatId, g)
      this.look(g)
      this.o.changed(k.chatId)
    }
    this.keep()
  }

  /** Ensemble is closing: nothing of a project is left running, whether or not anybody waits for it. */
  endNow(): void {
    const all = [...this.runs.values()].filter((g) => !g.ended)
    for (const g of all) {
      if (!g.child?.pid) continue
      g.run.state = 'stopped'
      if (process.platform === 'win32') endRest(spawnSync(TASKKILL, ['/pid', String(g.child.pid), '/T', '/F'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'latin1', timeout: PATIENCE }).stderr || '')
      else try { process.kill(-g.child.pid, 'SIGKILL') } catch { /* it is gone */ }
    }
    // What a script handed on: ended when the same program still answers where it was seen a moment ago.
    const left = all.filter((g) => g.owner && g.run.url)
    const now = left.length ? listeningNow() : null
    for (const g of left) if (now?.get(portOf(g.run.url!)) === g.owner!.pid) {
      if (process.platform === 'win32') spawnSync(TASKKILL, ['/pid', String(g.owner!.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: PATIENCE })
      else try { process.kill(g.owner!.pid) } catch { /* it is gone */ }
    }
    for (const g of all) this.over(g, 'stopped')
  }

  async dispose(): Promise<void> {
    await Promise.all([...new Set([...this.runs.keys(), ...this.turn.keys()])].map((id) => this.stop(id, true)))
  }
}
