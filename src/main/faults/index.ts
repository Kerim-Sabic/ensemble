// A fault is named the second it is written (10.0): after an edit the changed files are looked at, and what was not
// wrong before comes back with the edit itself.
//
//   .ts .tsx .js …   the project's own TypeScript, kept warm (servers.ts), with the files that import the changed one;
//                    a plain script without a tsconfig by its form (Node's own reader, nothing is run)
//   .py              the computer's Python reads the form and the names, runs nothing (python.ts)
//   .json .yaml .css .scss .less .html   by their form (forms.ts)
//
// The project's own TypeScript is started only in a project that is trusted (`trusted`), let go after five minutes at
// rest or when memory gets short. What is not judged in time is judged again with the next step: a cold start costs the
// first edit its words, never its time.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Step } from '../after-step'
import { roomFor, SPARE } from '../spare'
import { formOf, htmlFaults, type Fault } from './forms'
import { pythonFaults } from './python'
import { startServer, typescriptFor, type Diag, type TsServer } from './servers'

export interface FaultsOptions {
  /** Whether programs of the project itself may be started for this chat. */
  trusted(chatId: string, root: string): boolean
  /** Files of the project that import this one, both as full paths. */
  users(root: string, file: string): Promise<string[]>
  /** The right names for a fault that says a package does not have one (src/main/code/packages-say.ts). */
  names?(root: string, text: string, file: string): Promise<string[]>
  log?(line: string): void
  free?(): number
  restMs?: number
  node?: string
}

const REST_MS = 5 * 60_000
/** What a step waits at most: the judging, and a moment for the right names. */
export const FAULTS_MS = 1600
const ANSWER_MS = 900
const BIG = 512 * 1024
const MOST_USERS = 40
const HELD = 12
/** Servers at once: a project and one work copy of it, usually. */
const SERVERS = 2
const LINES = 4
const TS = /\.[cm]?tsx?$/i, JS = /\.[cm]?jsx?$/i
/** Left over in the middle of a change and no fault of it: something imported or declared and not used yet. */
const UNUSED = new Set([6133, 6138, 6192, 6196, 6198, 6199, 6205, 7027, 6385, 6387])

interface Held { before: string | null }
interface Warm { root: string; server: TsServer; used: number; line: Promise<unknown>; held: Map<string, string> }

const read = (f: string): string | null => {
  try { return fs.statSync(f).size > BIG ? null : fs.readFileSync(f, 'utf8') } catch { return null }
}
const inside = (root: string, f: string): boolean => { const r = path.relative(root, f); return !!r && !r.startsWith('..') && !path.isAbsolute(r) }
const made = (f: string): boolean => /(?:^|[\\/])(?:node_modules|dist|build|out|coverage|\.next|\.git|\.venv|venv|__pycache__|vendor)[\\/]|\.min\.(?:js|css)$/i.test(f)

/** A command that may write a file: agents change code with sed, a script or a here-document as often as with their edit tool. */
const WRITES = /(?:^|[\s;&|(])(?:sed\s+(?:-\S+\s+)*-[a-zA-Z]*i|perl\s+-\S*i|python3?|node|ruby|tee|mv|cp|rm|patch|prettier|eslint|biome|git\s+(?:checkout|restore|apply|mv|rm|revert)|set-content|add-content|out-file|move-item|copy-item|remove-item)(?=\s|$)|[^-=0-9&>]>{1,2}\s*[^&\s>]/im

/** The files a command names, as far as its words say it. */
export function filesNamed(command: string, cwd: string): string[] {
  if (!WRITES.test(command) || command.length > 200_000) return []
  const out = new Set<string>()
  for (const m of command.matchAll(/(?<![\w./\\:-])((?:[A-Za-z]:)?[\w./\\@+*-]+\.(?:[cm]?[jt]sx?|py|json|ya?ml|s?css|less|html?))(?![\w-])/g)) {
    // Git Bash writes C:\ as /c/.
    const named = process.platform === 'win32' ? m[1]!.replace(/^\/([a-z])\//i, '$1:/') : m[1]!
    const at = path.resolve(cwd, named)
    if (!named.includes('*')) out.add(at)
    else if (!path.dirname(named).includes('*')) {
      const [a, b] = path.basename(at).split('*') as [string, string]
      try { for (const f of fs.readdirSync(path.dirname(at))) if (f.startsWith(a) && f.endsWith(b) && out.size < 40) out.add(path.join(path.dirname(at), f)) } catch { /* no such folder */ }
    }
    if (out.size >= 40) break
  }
  return [...out]
}

export class Faults {
  /** By chat and agent: files changed and not judged yet, as they were before. */
  private readonly open = new Map<string, Map<string, Held>>()
  private readonly warm = new Map<string, Warm>()
  private readonly falls = new Map<string, number>()
  private timer: NodeJS.Timeout | null = null
  constructor(private readonly o: FaultsOptions) {}

  /** Before an edit: how the files are now. Cheap, and it never fails. */
  before(chatId: string, agentId: string, root: string, files: string[]): void {
    const key = `${chatId}|${agentId}`
    for (const f of files.slice(0, 40)) {
      const kind = TS.test(f) || JS.test(f) || /\.(?:py|html?)$/i.test(f) || formOf(f)
      if (!kind || !inside(root, f) || made(path.relative(root, f))) continue
      const mine = this.open.get(key) || new Map<string, Held>()
      this.open.set(key, mine)
      if (!mine.has(f) && mine.size < 60) mine.set(f, { before: read(f) })
      // It starts while the edit is being made.
      if (TS.test(f) || JS.test(f)) this.serverFor(chatId, root, f)
    }
  }

  /** Before a command: the files it names and may write. */
  command(chatId: string, agentId: string, root: string, command: string, cwd = root): void {
    this.before(chatId, agentId, root, filesNamed(command, cwd))
  }

  /** For src/main/after-step.ts. */
  async say(step: Step): Promise<string[]> {
    const key = `${step.chatId}|${step.agentId}`
    const mine = this.open.get(key)
    if (!mine?.size) return []
    // Its own limit, a little before the step's: what is sure by then is said.
    const stop = new AbortController()
    const timer = setTimeout(() => stop.abort(), ANSWER_MS)
    step.signal.addEventListener('abort', () => stop.abort(), { once: true })
    const files = [...mine].map(([file, h]) => ({ file, before: h.before, after: read(file) }))
    for (const f of files) if (f.after === f.before) mine.delete(f.file)
    const due = files.filter((f) => f.after !== f.before)
    const found: Fault[] = []
    try {
      await Promise.all(this.kinds(step, due).map(async ({ files: list, look }) => {
        const r = await look(stop.signal).catch((e: Error) => { this.o.log?.(`[faults] ${e.message}`); return [] as Fault[] })
        if (!r || stop.signal.aborted) return
        found.push(...r)
        // Only one that did not change meanwhile is done with.
        for (const f of list) if (read(f.file) === f.after) mine.delete(f.file)
      }))
    } finally { clearTimeout(timer) }
    if (!mine.size) this.open.delete(key)
    const right = this.o.names && found.filter((f) => !/Did you mean/.test(f.text) && /exported member|does not exist (?:on|in) type/.test(f.text)).slice(0, 2)
      .map((f) => this.o.names!(step.root, f.text, f.file).catch(() => []))
    // What the command itself has just printed is known.
    const printed = step.commands.map((c) => c.output).join('\n')
    const told = (f: Fault): boolean => !!printed && printed.includes(path.basename(f.file)) && (printed.includes(f.text.replace(/^Not valid [\w ]+: /, '').replace(/\.$/, '').slice(0, 50)) || new RegExp(`${path.basename(f.file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?(?:[(:]|, line )${f.line}\\b`).test(printed))
    return [...this.words(step.root, found.filter((f) => !told(f)), new Set(due.map((f) => f.file))), ...new Set((await Promise.all(right || [])).flat())]
  }

  private words(root: string, found: Fault[], own: Set<string>): string[] {
    const name = (f: string): string => path.relative(root, f).split(path.sep).join('/')
    // One for each line: what follows from the first fault there says nothing new.
    const seen = new Set<string>()
    const list = found.filter((f) => { const k = `${f.file}:${f.line}`; return !seen.has(k) && !!seen.add(k) }).sort((a, b) => Number(own.has(b.file)) - Number(own.has(a.file)) || a.line - b.line)
    if (!list.length) return []
    const out = list.slice(0, LINES).map((f, i) => `${i ? '' : 'New since this edit (go on if your next one mends it): '}${name(f.file)}:${f.line} ${f.text.replace(/\s+/g, ' ').slice(0, 220)}`)
    const rest = [...new Set(list.slice(LINES).map((f) => name(f.file)))]
    if (rest.length) out.push(`And ${list.length - LINES} more in ${rest.slice(0, 5).join(', ')}${rest.length > 5 ? ' and others' : ''}.`)
    return out
  }

  private kinds(step: Step, due: File[]): { files: File[]; look(signal: AbortSignal): Promise<Fault[] | null> }[] {
    const out: { files: File[]; look(signal: AbortSignal): Promise<Fault[] | null> }[] = []
    const py = due.filter((f) => /\.py$/i.test(f.file) && f.after !== null)
    if (py.length) out.push({ files: py, look: async (signal) => pythonFaults(step.root, py, await this.users(step.root, py, /\.py$/i), signal) })
    const typed = new Map<Warm, File[]>()
    for (const f of due) {
      if (/\.py$/i.test(f.file)) continue
      if (f.after === null && !TS.test(f.file) && !JS.test(f.file)) { out.push({ files: [f], look: async () => [] }); continue }
      if (TS.test(f.file) || JS.test(f.file)) {
        const w = this.serverFor(step.chatId, step.root, f.file)
        if (w) typed.set(w, [...(typed.get(w) || []), f])
        else out.push({ files: [f], look: (signal) => (JS.test(f.file) && f.after !== null && !/x$/i.test(f.file) ? this.script(step.root, f, signal) : Promise.resolve([])) })
      } else out.push({ files: [f], look: (signal) => this.form(f, signal) })
    }
    for (const [w, files] of typed) out.push({ files, look: (signal) => this.typed(w, files, signal) })
    return out
  }

  private async users(root: string, files: File[], kind: RegExp): Promise<string[]> {
    const own = new Set(files.map((f) => f.file))
    const all = (await Promise.all(files.slice(0, 10).map((f) => this.o.users(root, f.file).catch(() => [])))).flat()
    return [...new Set(all)].filter((f) => kind.test(f) && !own.has(f)).slice(0, MOST_USERS)
  }

  // ───────────── by the form ─────────────

  private async form(f: File, signal: AbortSignal): Promise<Fault[] | null> {
    const at = (text: string) => async (): Promise<Fault[] | null> => {
      if (!/\.html?$/i.test(f.file)) return formOf(f.file)!(f.file, text).map((x) => ({ ...x, file: f.file }))
      const { list, scripts } = htmlFaults(f.file, text)
      const more = await Promise.all(scripts.slice(0, 6).map(async (s) => {
        const e = await parse(this.o.node, s.code, s.module, signal)
        return e && { file: f.file, line: s.line + e.line - 1, text: e.text }
      }))
      return signal.aborted ? null : [...list.map((x) => ({ ...x, file: f.file })), ...more.filter((x) => !!x)]
    }
    return this.fresh(at(f.after!), f.before === null ? null : at(f.before))
  }

  private async script(root: string, f: File, signal: AbortSignal): Promise<Fault[] | null> {
    // JSX and typed scripts are built by programs of the project's own: not a fault, only not plain.
    if (f.before === null && !/\.[cm]js$/i.test(f.file) && /"(?:react|preact|solid-js|flow-bin|react-native|next|expo)"/.test(read(path.join(root, 'package.json')) || '')) return []
    const at = (text: string) => async (): Promise<Fault[] | null> => {
      // Right in one of the two ways it can be read is right.
      const ways = [...(/\.mjs$/i.test(f.file) ? [] : [false]), ...(/\.cjs$/i.test(f.file) ? [] : [true])]
      const wrong = await Promise.all(ways.map((module) => parse(this.o.node, text, module, signal)))
      if (signal.aborted) return null
      if (wrong.some((e) => !e)) return []
      const e = /^\s*(?:import|export)\b/m.test(text) ? wrong.at(-1)! : wrong[0]!
      return [{ file: f.file, ...e }]
    }
    return this.fresh(at(f.after!), f.before === null ? null : at(f.before))
  }

  /** What is there now and was not before. The state before is only looked at when there is something. */
  private async fresh(now: () => Promise<Fault[] | null>, was: (() => Promise<Fault[] | null>) | null): Promise<Fault[] | null> {
    const list = await now()
    if (!list?.length || !was) return list
    const old = await was()
    return old && less(list, old)
  }

  // ───────────── with the project's own TypeScript ─────────────

  private serverFor(chatId: string, root: string, file: string): Warm | null {
    const top = topOf(root)
    if (JS.test(file) && !configAbove(file, top)) return null
    const ts = typescriptFor(file, top)
    if (!ts) return null
    // One for the TypeScript and the folder it stands in: the packages of a project with several share it.
    const home = path.dirname(path.dirname(ts.dir))
    const at = path.relative(home, root).startsWith('..') ? home : root
    const had = this.warm.get(at)
    if (had) { had.used = Date.now(); return had }
    const free = this.o.free ?? roomFor
    if (!this.o.trusted(chatId, root) || (this.falls.get(at) ?? 0) >= 3 || free() < SPARE.startFree) return null
    let server: TsServer | null = null
    try { server = startServer(at, ts, this.o.node) } catch (e) { this.o.log?.(`[faults] ${(e as Error).message}`) }
    if (!server) { this.falls.set(at, 3); return null }
    const w: Warm = { root: at, server, used: Date.now(), line: Promise.resolve(), held: new Map() }
    this.warm.set(at, w)
    void server.gone.then(() => { if (this.warm.get(at) === w) { this.warm.delete(at); this.falls.set(at, (this.falls.get(at) ?? 0) + 1) } })
    const over = [...this.warm.values()].sort((a, b) => a.used - b.used).slice(0, -SERVERS)
    for (const x of over) this.letGo(x)
    this.timer ??= setInterval(() => this.look(), Math.min(15_000, this.o.restMs ?? REST_MS)).unref()
    return w
  }

  private look(): void {
    const short = (this.o.free ?? roomFor)() < SPARE.keepFree
    for (const w of [...this.warm.values()]) if (short || Date.now() - w.used >= (this.o.restMs ?? REST_MS)) this.letGo(w)
    if (!this.warm.size && this.timer) { clearInterval(this.timer); this.timer = null }
  }

  private letGo(w: Warm): void {
    this.warm.delete(w.root)
    w.server.close()
  }

  /** One after the other: what the server takes the files for is shared. */
  private typed(w: Warm, files: File[], signal: AbortSignal): Promise<Fault[] | null> {
    const turn = w.line.then(() => (signal.aborted ? null : this.ask(w, files, signal)))
    w.line = turn.catch(() => null)
    return turn
  }

  private async ask(w: Warm, files: File[], signal: AbortSignal): Promise<Fault[] | null> {
    const { server, held } = w
    const own = new Set(files.map((f) => f.file))
    // What it still holds from before is as it is on the disk now; the oldest are let go.
    const now = new Map<string, string | undefined>()
    const keep = [...held.keys()].filter((f) => !own.has(f)).slice(-HELD)
    for (const f of [...held.keys()].filter((x) => !own.has(x))) {
      const text = keep.includes(f) ? read(f) ?? undefined : undefined
      if (text !== held.get(f)) now.set(f, text)
    }
    for (const f of files) now.set(f.file, f.after ?? undefined)
    const hold = (m: Map<string, string | undefined>): void => {
      if (m.size) server.hold(m)
      for (const [f, t] of m) { held.delete(f); if (t !== undefined) held.set(f, t) }
    }
    hold(now)
    const errorsOf = async (list: string[]): Promise<Diag[]> =>
      (await Promise.all(list.map((f) => server.errors(f, signal)))).flatMap((r) => r.list.filter((d) => !UNUSED.has(d.code)))
    const mine = files.filter((f) => f.after !== null).map((f) => f.file)
    const [first, near] = await Promise.all([errorsOf(mine), this.near(w, files, signal)])
    const all = [...first, ...(await errorsOf(near))]
    // Where a file cannot be read, what does not fit in it only follows from that.
    const broken = new Set(all.filter(ofForm).map((d) => d.file))
    const after = all.filter((d) => !broken.has(d.file) || ofForm(d))
    if (signal.aborted) return null
    if (!after.length) return []
    // Something is wrong: was it before? The files as they were are put before it for a moment.
    hold(new Map(files.map((f) => [f.file, f.before ?? undefined])))
    const were = await errorsOf([...new Set(after.map((d) => d.file))].filter((f) => files.find((x) => x.file === f)?.before !== null))
    const late = signal.aborted
    hold(new Map(files.map((f) => [f.file, f.after ?? undefined])))
    return late ? null : less(after, were)
  }

  private async near(w: Warm, files: File[], signal: AbortSignal): Promise<string[]> {
    // A file that is new is used by nobody yet.
    const old = files.filter((f) => f.before !== null)
    const own = new Set(files.map((f) => f.file))
    const of = async (f: string): Promise<string[]> => { const a = await w.server.usedBy(f, signal); return a.length ? a : this.o.users(w.root, f).catch(() => []) }
    const one = [...new Set((await Promise.all(old.map((f) => of(f.file)))).flat())]
    // Files that only pass on what others have (index.ts): who uses those counts too.
    const two = (await Promise.all(one.filter((f) => /[\\/]index\.[cm]?[jt]sx?$/.test(f)).slice(0, 4).map(of))).flat()
    return [...new Set([...one, ...two])].filter((f) => !own.has(f) && (TS.test(f) || JS.test(f)) && !made(path.relative(w.root, f))).slice(0, MOST_USERS)
  }

  /** For the checks and the window: which are warm. */
  get running(): { root: string; pid?: number }[] { return [...this.warm.values()].map((w) => ({ root: w.root, pid: w.server.pid })) }

  close(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    for (const w of [...this.warm.values()]) this.letGo(w)
    this.open.clear()
  }
}

interface File { file: string; before: string | null; after: string | null }

const ofForm = (d: Diag): boolean => d.code >= 1000 && d.code < 2000

/** Faults that `old` does not have; lines may have moved. */
function less<T extends { file: string; text: string }>(list: T[], old: { file: string; text: string }[]): T[] {
  const left = new Map<string, number>()
  for (const o of old) left.set(`${o.file}\n${o.text}`, (left.get(`${o.file}\n${o.text}`) || 0) + 1)
  return list.filter((f) => { const k = `${f.file}\n${f.text}`, n = left.get(k) || 0; if (n) left.set(k, n - 1); return !n })
}

/** The folder of the whole project, for one that is a part of it: up to where its Git begins. */
function topOf(root: string): string {
  for (let dir = root, i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir
    const up = path.dirname(dir)
    if (up === dir) break
    dir = up
  }
  return root
}
function configAbove(file: string, top: string): boolean {
  for (let dir = path.dirname(file), i = 0; i < 30; i++) {
    if (fs.existsSync(path.join(dir, 'tsconfig.json')) || fs.existsSync(path.join(dir, 'jsconfig.json'))) return true
    const up = path.dirname(dir)
    if (path.relative(top, dir) === '' || up === dir) return false
    dir = up
  }
  return false
}

/** Whether Node can read it as a script. It is compiled and not run. */
function parse(node: string | undefined, code: string, module: boolean, signal: AbortSignal): Promise<{ line: number; text: string } | null> {
  return new Promise((resolve) => {
    const child = spawn(node ?? process.execPath, ['--check', `--input-type=${module ? 'module' : 'commonjs'}`, '-'], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true, env: { ...process.env, NODE_OPTIONS: '', ELECTRON_RUN_AS_NODE: '1' } })
    const done = (r: { line: number; text: string } | null): void => { signal.removeEventListener('abort', stop); resolve(r) }
    const stop = (): void => { child.kill(); done(null) }
    signal.addEventListener('abort', stop, { once: true })
    let err = ''
    child.stderr.setEncoding('utf8').on('data', (d: string) => { err += d })
    child.once('error', () => done(null))
    child.once('close', () => {
      const why = /^SyntaxError: (.+)$/m.exec(err)?.[1]
      done(why ? { line: Number(/^(?:\[stdin\]|file:.*|.*):(\d+)\r?$/m.exec(err)?.[1] ?? 1), text: `Not valid JavaScript: ${why}.` } : null)
    })
    child.stdin.on('error', () => undefined)
    child.stdin.end(code)
  })
}
