// The tests that belong to a change run beside the work, those first and the rest after them, and only a red one is
// told, tried alone once more before. A test that failed among others and passes alone is known by its name: nobody is
// sent back for it. The whole run at the end stays with whoever does it.
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NOW_AND_THEN } from '@shared/runs'
import type { AfterPart } from '../after-step'
import { program } from '../buttons/programs'
import { filesNamed } from '../files-named'
import { TestBook } from './book'
import { alone, argsFor, failedIn, readReport, testFiles, toolOf, type Told, type Tool } from './kinds'

export { TestBook } from './book'

export interface BesideOptions {
  /** The project's own tests may be started: they ran here before, at an agent's or the person's hand. */
  may(chatId: string, root: string): boolean
  /** The test files that reach a changed file, as far as the project's map knows. */
  covers(root: string, file: string): Promise<string[]>
  /** How long the project's whole run usually takes, when that is known. */
  whole?(root: string): number | undefined
  /** Why nothing more should be started on this computer now. */
  full(): string | undefined
  book(): TestBook
  log?: (line: string) => void
  node?: string
  /** The checks shorten these. */
  quietMs?: number
  restMs?: number
  hands?: number
  free?: () => number
}

/** A change is over when nothing more was written for this long. */
const QUIET_MS = 500
/** A whole run this quick is told as fast by whoever runs it. */
const QUICK_MS = 8000
/** The rest of the tests waits until the work itself pauses. */
const REST_MS = 6000
/** The tests of a change that take longer than this in all are left to whoever runs them all. */
const FIRST_MOST_MS = 60_000
const REST_MOST_MS = 4 * 60_000
const ONE_MOST_MS = 5 * 60_000
const SPARE = 2.5 * 2 ** 30
const TESTING = /(?:^|[\s;&|"'/\\])(?:vitest|jest|pytest|(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:-\S+\s+)*(?:run\s+)?(?:t|test)(?::[\w:-]+)?|node\s[^;&|]*--test|go\s+test|unittest)(?=$|[\s;&|"'.])/

/** Only some of the tests. */
const PART = /\.(?:[cm]?[jt]sx?|py)\b|::|\s(?:-t|-k|-g|-run|--grep|--testNamePattern|--test-name-pattern|--changed|--related|--shard|-x|--bail|--last-failed|--lf)\b/

interface Place {
  root: string
  tool: Tool
  files: string[]
  /** Counts edits: what was found out about an earlier state is not told. */
  edits: number
  changed: Set<string>
  timer?: NodeJS.Timeout
  rest?: NodeJS.Timeout
  stop?: AbortController
  /** Somebody's own test run is on: nothing beside it. */
  theirs: number
  /** What a test last said, by file: '' is green. */
  last: Map<string, string>
  told: Set<string>
  ready: string[]
  /** Failed among others and passed alone, this often in a row. */
  odd: Map<string, number>
  /** For each command that failed: whether all of it was now and then. */
  luck: Map<string, Promise<boolean>>
}

export class BesideTests {
  private readonly places = new Map<string, Place | null>()
  private readonly running = new Set<ChildProcess>()
  /** Files a command may write, as they were before it. */
  private readonly written = new Map<string, Map<string, string>>()
  private closed = false
  /** Work begun and not over. */
  private under = 0
  constructor(private readonly o: BesideOptions) {}

  /** Everything begun is over and nothing is due. */
  get resting(): boolean { return !this.under && ![...this.places.values()].some((p) => p?.timer || p?.rest) }

  private async during<T>(work: Promise<T>): Promise<T | undefined> {
    this.under++
    try { return await work } catch (e) { this.o.log?.(`[tests] ${(e as Error).message}`); return undefined } finally { this.under-- }
  }

  private async place(root: string): Promise<Place | null> {
    const key = path.resolve(root)
    const had = this.places.get(key)
    if (had !== undefined) return had
    const tool = toolOf(key)
    const p: Place | null = tool && { root: key, tool, files: [], edits: 0, changed: new Set(), theirs: 0, last: new Map(), told: new Set(), ready: [], odd: new Map(), luck: new Map() }
    if (this.places.size > 20) for (const [k, x] of this.places) { x?.stop?.abort(); this.places.delete(k); break }
    this.places.set(key, p)
    if (p) p.files = await testFiles(p.tool)
    return p
  }

  /** Before a command of an agent: two test runs at once would get in each other's way. */
  before(root: string, command: string, cwd = root): void {
    const named = filesNamed(command, cwd)
    if (named.length) this.written.set(path.resolve(root), new Map([...(this.written.get(path.resolve(root)) || []), ...named.map((f) => [f, stamp(f)] as const)]))
    if (!TESTING.test(command)) return
    const p = this.places.get(path.resolve(root))
    if (!p) return
    this.halt(p)
    p.theirs++
    // Its end may never be heard of (a stopped turn).
    setTimeout(() => { if (p.theirs) p.theirs-- }, 10 * 60_000).unref?.()
  }

  /** For src/main/after-step.ts. */
  say: AfterPart['say'] = async (step) => {
    if (this.closed) return ''
    const root = step.root
    // Changed by a command: the same as an edit.
    const was = step.commands.length ? this.written.get(path.resolve(root)) : undefined
    if (was) this.written.delete(path.resolve(root))
    const edits = [...step.edits, ...[...(was || [])].filter(([f, s]) => stamp(f) !== s).map(([f]) => f)]
    if (edits.length) {
      // A project that was never tested here is left alone; whether it has tests is then not even looked at.
      if (this.o.may(step.chatId, root)) void this.during(this.edited(root, edits))
    }
    let words: string[] = []
    const ran = step.commands.filter((c) => TESTING.test(c.command))
    if (ran.length && this.o.may(step.chatId, root)) {
      const p = await this.place(root)
      if (p) {
        p.theirs = 0
        for (const c of ran) if (c.failed === false) {
          p.luck.delete(c.command.trim())
          p.odd.clear()
          this.green(p, c.command)
        } else if (c.output) {
          const job = this.again(p, c.command.trim(), c.output)
          if (job) void this.during(job)
          if (job) words.push(await Promise.race([job, new Promise<string>((r) => setTimeout(() => r(''), 1300))]))
        }
      }
    }
    const p = this.places.get(path.resolve(root))
    if (p) words = [...p.ready.splice(0), ...words]
    return [...new Set(words.filter(Boolean))]
  }

  /** A whole run of theirs: what did not fail in it is green, so that a red one later is known to be new. */
  private green(p: Place, command: string, bad?: Map<string, unknown>): void {
    if (PART.test(command)) return
    for (const f of p.files) if (!bad?.has(f)) p.last.set(f, '')
  }

  private async edited(root: string, edits: string[]): Promise<void> {
    const p = await this.place(root)
    if (!p || this.closed) return
    p.edits++
    for (const f of edits) {
      const rel = path.relative(p.root, f).split(path.sep).join('/')
      if (rel.startsWith('..')) continue
      p.changed.add(rel)
      if (p.tool.wanted(rel) && !p.files.includes(rel) && fs.existsSync(f)) p.files.push(rel)
    }
    this.halt(p)
    const quiet = this.o.quietMs ?? QUIET_MS
    p.timer = setTimeout(() => this.begin(p), quiet)
  }
  private halt(p: Place): void {
    clearTimeout(p.timer)
    clearTimeout(p.rest)
    p.timer = p.rest = undefined
    p.stop?.abort()
    p.stop = undefined
  }
  private begin(p: Place): void {
    p.timer = undefined
    void this.during(this.first(p))
  }

  /** The tests of what was changed since they were last all green. */
  private async first(p: Place): Promise<void> {
    if (p.theirs || this.closed || !p.changed.size || (this.o.whole?.(p.root) ?? QUICK_MS) < QUICK_MS) return
    if (this.busy()) { p.timer = setTimeout(() => this.begin(p), 5000); return }
    const at = p.edits, stop = (p.stop = new AbortController())
    const known = this.o.book().of(p.tool.dir)
    const changed = [...p.changed].slice(0, 20)
    const found = (await Promise.all(changed.map((f) => (p.tool.wanted(f) ? [f] : this.o.covers(p.root, path.join(p.root, f)).catch(() => []))))).flat()
    if (stop.signal.aborted) return
    const list = [...new Set([...changed.flatMap((f) => known.went[f] || []), ...found, ...this.near(p, changed)])].filter((f) => p.files.includes(f) && fs.existsSync(path.join(p.root, f)))
    const ms = (f: string): number => known.ms[f] ?? 1000
    // What takes long is not worth a computer at every edit: the quickest ones that fit.
    let sum = 0
    const mine = [...list].sort((a, b) => ms(a) - ms(b)).filter((f) => (sum += ms(f)) <= FIRST_MOST_MS)
    const red = mine.length ? await this.try(p, mine, at, stop.signal, changed) : false
    if (stop.signal.aborted || p.edits !== at) return
    if (!red) p.changed.clear()
    const rest = p.files.filter((f) => !mine.includes(f))
    const all = rest.reduce((a, f) => a + ms(f), 0)
    // A runner of the project's own may stand for hours of work: only what was asked of it.
    if (red || !rest.length || all > REST_MOST_MS || p.tool.kind === 'own') return
    p.rest = setTimeout(() => {
      p.rest = undefined
      if (p.edits !== at || p.theirs || this.busy()) return
      const stop = (p.stop = new AbortController())
      // How long a file takes is not known the first time.
      const most = setTimeout(() => stop.abort(), REST_MOST_MS)
      void this.during(this.try(p, rest, at, stop.signal, changed, false)).finally(() => clearTimeout(most))
    }, this.o.restMs ?? REST_MS)
  }
  /** `src/price.ts` and `test/price.test.ts` belong together, also where the map does not see it. */
  private near(p: Place, changed: string[]): string[] {
    const stem = (f: string): string => path.posix.basename(f).replace(/\.[^.]+$/, '').replace(/[._-](?:test|spec)$|^test[_-]|_test$/, '').toLowerCase()
    const names = new Set(changed.map(stem).filter((s) => s.length > 2 && s !== 'index'))
    return p.files.filter((f) => names.has(stem(f))).slice(0, 6)
  }
  private busy(): boolean { return !!this.o.full() || (this.o.free ?? os.freemem)() < SPARE }

  /** Runs them side by side; true when one is red. Those of the change the quickest first, to hear soon; the rest the slowest first, to be over soon. */
  private async try(p: Place, files: string[], at: number, signal: AbortSignal, changed: string[], own = true): Promise<boolean> {
    const known = this.o.book().of(p.tool.dir), ms = (f: string): number => known.ms[f] ?? 1000
    // A runner of the project's own may build into one place.
    const hands = p.tool.kind === 'own' ? 1 : Math.max(1, this.o.hands ?? Math.min(4, Math.floor(os.availableParallelism() / 4)))
    const left = [...files].sort((a, b) => (own ? ms(a) - ms(b) : ms(b) - ms(a)))
    let red = false
    const one = async (batch: string[]): Promise<void> => {
      const told = await this.run(p.tool, batch, signal, Math.min(ONE_MOST_MS, 60_000 + 5 * batch.reduce((a, f) => a + ms(f), 0)))
      if (!told || signal.aborted) return
      for (const t of told) {
        if (t.ms !== undefined) this.o.book().took(p.tool.dir, t.file, t.ms)
        if (!t.failed.length) { p.last.set(t.file, ''); p.odd.delete(t.file); continue }
        const still = await this.alone(p, t, signal)
        if (signal.aborted || p.edits !== at || !still) continue
        const key = `${t.file}:${still.failed.map((f) => f.name).join('|')}`
        const was = p.last.get(t.file)
        p.last.set(t.file, key)
        // As it was; or one that this change does not reach and nobody has seen green: it was red before, most likely.
        if (was === key || p.told.has(`${key}:${at}`) || (was === undefined && !own)) continue
        red = true
        if (was === '') this.o.book().went(p.tool.dir, changed.find((f) => !p.tool.wanted(f)) ?? changed[0]!, [t.file])
        p.told.add(`${key}:${at}`)
        p.ready.push(redWords(still, was === ''))
      }
    }
    const each = alone(p.tool.kind) ? 1 : own ? Math.max(1, Math.ceil(left.length / hands / 2)) : 0
    if (each) await Promise.all(Array.from({ length: Math.min(hands, left.length) }, async () => { while (left.length && !signal.aborted) await one(left.splice(0, each)) }))
    else {
      // As even as can be: each next one to whoever has the least so far.
      const parts = Array.from({ length: Math.min(hands, Math.ceil(left.length / 4)) }, () => ({ ms: 0, files: [] as string[] }))
      for (const f of left) { const to = parts.reduce((a, b) => (b.ms < a.ms ? b : a)); to.files.push(f); to.ms += ms(f) }
      await Promise.all(parts.map((x) => one(x.files)))
    }
    return red
  }

  /** A red one alone once more. Null: it passes now. */
  private async alone(p: Place, t: Told, signal: AbortSignal): Promise<Told | null> {
    // One that is known to fail now and then gets a third chance.
    const often = this.o.book().of(p.tool.dir).sometimes.some((s) => s.file === t.file && t.failed.some((f) => f.name === s.name))
    let again: Told | undefined
    for (let i = 0; i < (often ? 2 : 1); i++) {
      again = (await this.run(p.tool, [t.file], signal, ONE_MOST_MS))?.find((x) => x.file === t.file)
      if (signal.aborted || (again && !again.failed.length)) break
    }
    if (signal.aborted) return null
    if (!again || again.failed.length) return again?.failed.length ? again : t
    const n = (p.odd.get(t.file) || 0) + 1
    p.odd.set(t.file, n)
    // Twice in a row among others and never alone: they get in each other's way, and that is a fault too.
    if (n >= 3) return { ...t, failed: t.failed.map((f) => ({ ...f, why: `${f.why} (only together with other tests, ${n} times in a row; alone it passes)`.trim() })) }
    for (const f of t.failed) this.o.book().sometimes(p.tool.dir, t.file, f.name)
    return null
  }

  /** Somebody's own run failed: what failed in it is tried alone. Words for the ones that pass, '' otherwise. */
  private again(p: Place, command: string, output: string): Promise<string> | null {
    const bad = failedIn(output, p.root, (f) => p.files.includes(f))
    if (!bad.size || bad.size > 5) { p.luck.delete(command); return null }
    this.green(p, command, bad)
    const at = p.edits, stop = new AbortController()
    let done!: (luck: boolean) => void
    p.luck.set(command, new Promise((r) => { done = r }))
    return (async () => {
      const passes: string[] = []
      try {
        for (const [file, names] of bad) {
          const t = (await this.run(p.tool, [file], stop.signal, 90_000))?.find((x) => x.file === file)
          // Changed in between: that it passes now says nothing about before.
          if (!t || p.edits !== at || t.failed.length) return ''
          const n = (p.odd.get(file) || 0) + 1
          p.odd.set(file, n)
          if (n >= 3) return `${file} fails only together with other tests, ${n} times in a row now; alone it passes.`
          const s = (names.length ? names : ['']).map((name) => this.o.book().sometimes(p.tool.dir, file, name)).sort((a, b) => b.times - a.times)[0]!
          passes.push(`${file}${names[0] ? ` ("${names[0].slice(0, 80)}")` : ''} failed in that run and passes alone on the same files${s.times > 1 ? `, for the ${s.times}. time` : ''}`)
        }
        if (!passes.length) return ''
        done(true)
        return `${passes.join('; ')}. ${NOW_AND_THEN}`
      } catch { return '' } finally { done(false) }
    // Said with this step when it is ready in time, with the next one otherwise.
    })().then((w) => { if (w) p.ready.push(w); return w })
  }

  /** Whether what this command found was only now and then (src/main/repair.ts asks before it sends anybody back). */
  async luck(root: string, command: string, wait = 60_000): Promise<boolean> {
    const p = this.places.get(path.resolve(root))
    // The record keeps a command without what only cuts its output.
    const c = command.trim(), job = p && (p.luck.get(c) ?? [...p.luck].filter(([k]) => k.startsWith(c)).at(-1)?.[1])
    if (!job) return false
    let timer: NodeJS.Timeout | undefined
    return Promise.race([job, new Promise<boolean>((r) => { timer = setTimeout(() => r(false), wait) })]).finally(() => clearTimeout(timer))
  }

  // ───────────── programs ─────────────

  private async run(tool: Tool, files: string[], signal: AbortSignal, most: number): Promise<Told[] | null> {
    if (signal.aborted || this.closed) return null
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-tests-')), report = path.join(dir, 'r')
    const a = argsFor(tool, files, report)
    const prog = a.program === 'node' && this.o.node ? { file: this.o.node } : program(a.program)
    try {
      if (!prog) return null
      const start = performance.now()
      const r = await this.start(prog.file, a.args, tool.dir, { ...clean(), ...(prog as { env?: Record<string, string> }).env }, signal, most)
      if (signal.aborted) return null
      return readReport(tool, files, { ...r, ms: performance.now() - start, report: a.report ? (() => { try { return fs.readFileSync(report, 'utf8') } catch { return '' } })() : '' })
    } finally { fs.rm(dir, { recursive: true, force: true }, () => undefined) }
  }

  private start(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal, most: number): Promise<{ text: string; code: number | null }> {
    return new Promise((done) => {
      const child = spawn(file, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
      this.running.add(child)
      let text = '', ended = false
      const add = (d: Buffer): void => { if (text.length < 2_000_000) text += d.toString('utf8') }
      child.stdout.on('data', add)
      child.stderr.on('data', add)
      if (child.pid) try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* over already */ }
      const halt = (): void => endTree(child)
      const timer = setTimeout(halt, most)
      signal.addEventListener('abort', halt, { once: true })
      const end = (code: number | null): void => {
        if (ended) return
        ended = true
        clearTimeout(timer)
        signal.removeEventListener('abort', halt)
        this.running.delete(child)
        done({ text, code })
      }
      child.on('error', () => end(null))
      child.on('close', (code) => end(code))
      // What it left behind may hold its output open.
      child.on('exit', (code) => setTimeout(() => end(code), 1500).unref?.())
    })
  }

  close(): void {
    this.closed = true
    for (const p of this.places.values()) if (p) this.halt(p)
    for (const c of this.running) endTree(c)
    this.o.book().flush()
  }
}

function redWords(t: Told, wasGreen: boolean): string {
  const f = t.failed[0]!
  const more = t.failed.length > 1 ? ` and ${t.failed.length - 1} more in it` : ''
  return `${t.file} fails${wasGreen ? ' since this change' : ''}${f.name ? `: "${f.name.slice(0, 100)}"` : ''}${more}${f.why ? `: ${f.why}` : ''} (run beside your work, tried twice${wasGreen ? '' : '; not known whether it failed before'}).`
}
const stamp = (f: string): string => { try { const s = fs.statSync(f); return `${s.mtimeMs}:${s.size}` } catch { return '' } }
/** The app's own settings are none of the project's. */
function clean(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(process.env)) if (!/^(?:ELECTRON_|ENSEMBLE|CLAUDE|ANTHROPIC|OPENAI|CODEX|GEMINI|NODE_OPTIONS$|NODE_TEST_CONTEXT$|VITEST|JEST_)/i.test(k)) env[k] = v
  return { ...env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0', PYTHONDONTWRITEBYTECODE: '1' }
}
function endTree(c: ChildProcess): void {
  if (!c.pid || c.exitCode !== null) return
  if (process.platform === 'win32') spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(c.pid)], { windowsHide: true, stdio: 'ignore' }).on('error', () => c.kill())
  else try { process.kill(-c.pid, 'SIGKILL') } catch { c.kill('SIGKILL') }
}
