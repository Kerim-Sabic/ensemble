// Runs a command that was given keys. The app is its keeper itself, unlike for other commands (engine/keeper.ts): what the
// program says is blanked here, in the pipe, before it reaches the disk, the chat or a provider. So it ends with the app.
//
// The keys are in the environment of the program and nowhere else: not on a command line, not in a file. Its temporary
// files go to a folder of its own, so that all of them can be looked through; afterwards they are where they belong.
import { spawn, type ChildProcess } from 'node:child_process'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { FIRST_BYTES, LAST_BYTES, type Life, type Shell } from '../engine/keeper'
import { cleanEnv } from '../util'
import { Blank, BlankStream, type Secret } from './blank'
import { Traces, type Trace } from './traces'

const WIN = process.platform === 'win32'
const fsp = fs.promises
/** While it goes on, what it wrote is looked through this often. */
const LOOK_MS = 30_000
/** What is still in the pipe when the program has ended. */
const REST_MS = 1500

export interface KeyedStart {
  /** The folder of this try: its output goes there, blanked. */
  dir: string
  command: string
  cwd: string
  shell: Shell
  secrets: Secret[]
  /** The project's folder. */
  root: string
  /** The person's home, unless a check says otherwise. */
  home?: string
  env?: Record<string, string>
  /** A folder nobody looks through for it: the app's own. */
  skip?: string
  /** It is over, and everything it left was looked through. */
  over?: () => void
}

interface One {
  child?: ChildProcess
  life: Life
  dir: string
  stop: boolean
  ended: Promise<void>
  /** Ends the looks after its end. */
  rest?: () => void
}

/**
 * The shell reads what to run from its environment: a command line is short on Windows. What it left running ends with it:
 * told more than once, since a program that is just starting does not hear it the first time.
 */
const START = `c=$ENSEMBLE_RUN_COMMAND; read g 2>/dev/null </proc/$$/pgid && echo $g >"$ENSEMBLE_RUN_GROUP"; unset ENSEMBLE_RUN_COMMAND ENSEMBLE_RUN_GROUP; trap 'r=$?; trap "" TERM; g=; read g 2>/dev/null </proc/$$/pgid; g=\${g:-$$}; for n in 1 2 3 4 5 6; do kill -TERM -- -$g 2>/dev/null; more=; for p in /proc/[0-9]*/pgid; do x=; read x 2>/dev/null <$p; [ "$x" = "$g" ] && [ "$p" != "/proc/$$/pgid" ] && more=1; done; [ -n "$more" ] || break; [ $n = 5 ] && kill -KILL $(jobs -p) 2>/dev/null; sleep 0.1; done; exit $r' EXIT; exec 2>&1 </dev/null; eval "$c"`

let shellTemp: Promise<string> | null = null
/** Where /tmp is for this shell. Git's own shell on Windows has it where Windows says, whatever its environment says. */
function tempOf(shell: Shell): Promise<string> {
  if (!WIN) return Promise.resolve('/tmp')
  return (shellTemp ??= new Promise((resolve) => { execFile(path.join(path.dirname(shell.perl), 'cygpath.exe'), ['-w', '/tmp'], { windowsHide: true, timeout: 10_000 }, (e, out) => resolve(e ? '' : out.trim())) }))
}

/** One that was only just starting when the command ended is not seen by the shell. So the app tells the whole group once more, a little later. */
function endRest(dir: string, bash: string): () => void {
  if (!WIN) return () => undefined
  const timers = [500, 3000].map((ms) => setTimeout(() => {
    const group = (() => { try { return Number(fs.readFileSync(path.join(dir, 'group'), 'utf8')) } catch { return 0 } })()
    if (group > 1) execFile(bash, ['-c', `kill -TERM -- -${group} && /usr/bin/sleep 0.3 && kill -KILL -- -${group}`], { windowsHide: true, timeout: 10_000 }, () => undefined)
  }, ms).unref())
  return () => timers.forEach(clearTimeout)
}

/** Its output, in the files a keeper would write: the beginning, and of the rest the last. */
class OutFiles {
  private n = 0
  private size = 0
  constructor(private readonly dir: string) { fs.writeFileSync(path.join(dir, 'out.log'), '') }
  put(text: string): void {
    let data = Buffer.from(text)
    while (data.length) {
      const most = this.n ? 1024 * 1024 : FIRST_BYTES
      if (this.size >= most) {
        this.n++
        this.size = 0
        const old = this.n - Math.ceil(LAST_BYTES / (1024 * 1024)) - 1
        if (old >= 1) fs.rmSync(path.join(this.dir, `out.${old}`), { force: true })
      }
      const part = data.subarray(0, most - this.size)
      // A full drive: what does not fit is left out, the command goes on.
      try { fs.appendFileSync(path.join(this.dir, this.n ? `out.${this.n}` : 'out.log'), part) } catch { /* left out */ }
      this.size += part.length
      data = data.subarray(part.length)
    }
  }
  /** Looks at all of it once more as a whole. */
  again(change: (text: string) => string): void {
    if (this.n) return
    const file = path.join(this.dir, 'out.log')
    try {
      const was = fs.readFileSync(file, 'utf8')
      const now = change(was)
      if (now !== was) { fs.writeFileSync(file, now); this.size = Buffer.byteLength(now) }
    } catch { /* it is as it is: blanked piece by piece already */ }
  }
}

export class KeyedRuns {
  private readonly all = new Map<string, One>()

  /** What became of it, as far as this app knows. One of an earlier start of the app is gone. */
  life(dir: string): Life { return this.all.get(dir)?.life ?? { is: 'gone', at: 0 } }

  async start(o: KeyedStart): Promise<void> {
    await fsp.mkdir(o.dir, { recursive: true })
    // Nobody else clears up after it.
    await fsp.writeFile(path.join(o.dir, 'swept'), '')
    const temp = await fsp.mkdtemp(path.join(os.tmpdir(), 'ens-run-'))
    const blank = new Blank(o.secrets)
    const traces = new Traces({ blank, root: o.root, home: o.home ?? os.homedir(), temp, skip: o.skip, cwd: o.cwd, shared: tempOf(o.shell) })
    await traces.begin()
    const own = { ...Object.fromEntries(o.secrets.map((s) => [s.name, s.value])), TEMP: temp, TMP: temp, TMPDIR: temp, ENSEMBLE_RUN_COMMAND: o.command.replace(/\r\n/g, '\n'), ENSEMBLE_RUN_GROUP: path.join(o.dir, 'group') }
    const env = cleanEnv({ ...o.shell.env, ...o.env })
    // On Windows Path and PATH are one name: another that was there already would win.
    const named = new Set(Object.keys(own).map((k) => (WIN ? k.toLowerCase() : k)))
    for (const k of Object.keys(env)) if (named.has(WIN ? k.toLowerCase() : k)) delete env[k]
    Object.assign(env, own)
    const shell = WIN ? path.join(path.dirname(o.shell.perl), 'bash.exe') : o.shell.shell
    const child = spawn(shell, ['-l', '-c', START], { cwd: o.cwd, env, windowsHide: true, detached: !WIN, stdio: ['ignore', 'pipe', 'pipe'] })
    // The keys were for the program. Nothing here keeps them longer than to know them again.
    for (const s of o.secrets) delete env[s.name]
    const out = new OutFiles(o.dir)
    const one: One = { child, dir: o.dir, stop: false, life: { is: 'coming' }, ended: Promise.resolve() }
    this.all.set(o.dir, one)
    try {
      await new Promise<void>((resolve, reject) => { child.once('error', reject); child.once('spawn', resolve) })
    } catch (e) {
      this.all.delete(o.dir)
      await traces.end()
      await fsp.rm(temp, { recursive: true, force: true }).catch(() => undefined)
      throw e
    }
    const born = Date.now()
    one.life = { is: 'running', pid: child.pid!, born, beat: Date.now() }
    const streams = [child.stdout!, child.stderr!].map((from) => {
      const text = new StringDecoder('utf8')
      const clean = new BlankStream(blank)
      from.on('data', (b: Buffer) => out.put(clean.push(text.write(b))))
      return { from, end: () => { out.put(clean.push(text.end()) + clean.end()); return clean.seen } }
    })
    const beat = setInterval(() => {
      if (one.life.is === 'running') one.life = { ...one.life, beat: Date.now() }
      if (!one.stop && fs.existsSync(path.join(o.dir, 'stop'))) this.stop(o.dir)
    }, 250)
    const look = setInterval(() => void traces.look(), LOOK_MS)
    one.ended = new Promise<void>((resolve) => {
      child.once('exit', (code, signal) => {
        const at = Date.now()
        clearInterval(look)
        // What it left running ends with it.
        if (!WIN) try { process.kill(-child.pid!, 'SIGTERM') } catch { /* nothing left */ }
        const rest = new Promise<void>((r) => { child.once('close', () => r()); setTimeout(r, REST_MS) })
        void rest.then(async () => {
          for (const s of streams) s.from.destroy()
          const seen = new Set<string>()
          for (const s of streams) for (const n of s.end()) seen.add(n)
          out.again((t) => blank.deep(t, seen))
          const left = await traces.end().catch((e: Error): Trace[] => { console.error('[keys]', e.message); return [] })
          const words = traceWords(left)
          if (words) out.put(`\n${words}\n`)
          const [looks, rest] = [traces.later(), endRest(o.dir, shell)]
          one.rest = () => { looks(); rest() }
        }).catch((e: Error) => console.error('[keys]', e.message)).finally(() => {
          clearInterval(beat)
          one.child = undefined
          one.life = { is: 'ended', code: code ?? (signal ? 143 : 1), at, how: one.stop ? 'stopped' : 'ended' }
          resolve()
          o.over?.()
        })
      })
    })
  }

  /** Ends it with everything it started. */
  stop(dir: string): void {
    const one = this.all.get(dir)
    if (!one?.child?.pid) return
    one.stop = true
    const { child } = one
    if (WIN) execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 20_000 }, () => child.kill())
    else {
      const end = (s: NodeJS.Signals): void => { try { process.kill(-child.pid!, s) } catch { /* gone */ } }
      end('SIGTERM')
      setTimeout(() => { if (one.child) end('SIGKILL') }, 3000).unref()
    }
  }

  /** The app closes: they end with it, and what they wrote is still looked through. */
  async stopAll(ms = 4000): Promise<void> {
    for (const x of this.all.values()) x.rest?.()
    const on = [...this.all.values()].filter((x) => x.child)
    for (const x of on) this.stop(x.dir)
    if (on.length) await Promise.race([Promise.all(on.map((x) => x.ended)), new Promise((r) => setTimeout(r, ms).unref())])
  }
}

const listed = (l: string[]): string => (l.length > 4 ? `${l.slice(0, 4).join(', ')} and ${l.length - 4} more` : l.join(', '))
/** What was found in the files it left, for the agent and the person: one line for each kind. */
export function traceWords(list: Trace[]): string {
  const of = (how: Trace['how']): Trace[] => list.filter((t) => t.how === how)
  const names = (l: Trace[]): string => [...new Set(l.flatMap((t) => t.names))].join(', ')
  const out: string[] = []
  const [blanked, commits, left, shut, own, many] = [of('blanked'), of('commit'), of('left'), of('shut'), of('own'), of('many')]
  // What Git writes down on its way is told with the commit.
  const own_ = blanked.filter((t) => !commits.length || !/(?:^|[\\/])\.git[\\/](?:logs[\\/]|[A-Z_]+$|index$|packed-refs$)/.test(t.file))
  if (own_.length) out.push(`[Ensemble: it wrote ${names(own_)} into ${listed(own_.map((t) => t.file))}. The key is blanked there; the rest is as it was.]`)
  for (const c of commits) out.push(`[Ensemble: ${c.names.join(', ')} had gone into Git (${c.file}). It is blanked there${c.now ? `: ${c.now}` : ''}.]`)
  if (left.length) out.push(`[Ensemble: ${names(left)} is still in ${listed(left.map((t) => t.file))}: the app could not take it out. Tell the person.]`)
  if (shut.length) out.push(`[Ensemble: it wrote ${listed(shut.map((t) => t.file))}, packed in a way the app cannot look into. If the key may be in there, delete it or tell the person.]`)
  if (many.length) out.push(`[Ensemble: it wrote so much that ${many[0]!.file} were not looked through for the key.]`)
  if (own.length) out.push(`[Ensemble: ${names(own)} also lies open in ${listed(own.map((t) => t.file))}, as before. The person can move it into the safe in Settings, Keys.]`)
  return out.join('\n')
}
