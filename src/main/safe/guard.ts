// Asked before every step of an attended agent, whichever program runs it: does this leave the computer (then it waits
// in the tray), does it reach far beyond the job (then the person is asked with one sentence), does it change something
// that could not be put back (then a copy is made first). Runs nobody watches keep the stricter rules of src/main/guard.ts.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { reachLine, reachOf, reachRefused, type Reach, type ReachFacts } from '@shared/reach'
import { changedBy, type WayBack } from '@shared/safe'
import type { BeforeAnswer, BeforeCall, PermissionAsk, RuntimeHost, TeamTool } from '../providers/types'
import { textOf } from '../tool-text'
import { realPath, shareOf } from '../guard'
import { inGit, MAX_FILE, PLAIN_BYTES, PLAIN_FILES, refused } from '../undo/take'
import { KEPT_FILE, type KeptCopies, STEP_BYTES, STEP_FILES } from './kept'
import { here, holds, lies, samePlace, tempFolders } from './lies'
import type { Outbox } from './outbox'
import { OwnFiles } from './ownfiles'
import type { Rehearse } from './rehearse'

export interface SafeWho { chatId: string; agentId: string; accountId: string; name: string }
export interface SafeHost {
  dataDir: string
  home?: string
  outbox: Outbox
  kept: KeptCopies
  /** The chat's folder, its work copies and the folders the person added; when it began. */
  place(chatId: string): { cwd: string; own: string[]; since: number } | null
  /** The person's own words in this chat, newest last. */
  asked(chatId: string): string
  /** What earlier steps of this chat were given, as text. */
  steps(chatId: string): string[]
  /** Folders the person always wants kept. */
  keep(): string[]
  undoOn(): boolean
  /** The system's temporary folders, unless a check says otherwise. */
  temp?: string[]
  /** `left`: nobody said no, it waits on the person's list, and the note is the app's own. */
  ask(who: SafeWho, ask: PermissionAsk): Promise<{ decision: string; note?: string; left?: boolean }>
  /** Plays a command on a copy while its question stands, and says in a sentence what it would do (src/main/safe/rehearse). */
  rehearse?: Rehearse
  /** Where people share a project: one sentence when somebody else is at this file. Only from memory, it is asked before each edit. */
  about?(chatId: string, file: string): string | null
}

const isCommand = /^(?:Bash|PowerShell|Shell|exec_command|shell|local_shell|run_shell_command|run_terminal_cmd|run_terminal_command)$/i

/** The other work copies of the same Git project: its files, wherever they lie. Read from .git, nothing is started. */
export function copiesOf(folder: string): string[] {
  let dir = path.resolve(folder)
  for (let i = 0; i < 24; i++) {
    const at = path.join(dir, '.git')
    try {
      let common = at
      if (fs.statSync(at).isFile()) {
        const to = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(at, 'utf8'))?.[1]
        if (!to) return []
        common = path.resolve(dir, to, '..', '..')
      }
      // The folder the project itself lies in, then what it lists as its work copies.
      const out = path.basename(common) === '.git' ? [path.dirname(common)] : []
      let names: string[] = []
      try { names = fs.readdirSync(path.join(common, 'worktrees')) } catch { /* no copies */ }
      for (const n of names.slice(0, 200)) {
        try { out.push(path.dirname(fs.readFileSync(path.join(common, 'worktrees', n, 'gitdir'), 'utf8').trim())) } catch { /* being made or removed */ }
      }
      return out
    } catch { /* not here: look above */ }
    const up = path.dirname(dir)
    if (up === dir) return []
    dir = up
  }
  return []
}

/** The plain files behind these paths, a star in the last part worked out. What is too much to keep a copy of is left out as a whole. */
function behind(paths: string[]): string[] {
  const out: string[] = []
  let bytes = 0
  for (const p of paths) {
    const todo = [p]
    if (/[*?]/.test(path.basename(p))) {
      todo.pop()
      const is = named(path.basename(p))
      try { todo.push(...fs.readdirSync(path.dirname(p)).filter((n) => is.test(n.toLowerCase())).map((n) => path.join(path.dirname(p), n))) } catch { /* gone */ }
    }
    const files: string[] = []
    let size = 0
    let looked = 0
    while (todo.length && size <= STEP_BYTES && ++looked <= 2 * STEP_FILES) {
      const at = todo.pop()!
      try {
        const s = fs.lstatSync(at)
        if (s.isDirectory()) { if (!/^(?:node_modules|\.git)$/i.test(path.basename(at))) todo.push(...fs.readdirSync(at).map((n) => path.join(at, n))) }
        else if (s.isFile()) { files.push(at); size += s.size > KEPT_FILE ? Infinity : s.size }
      } catch { /* gone */ }
    }
    if (todo.length || size + bytes > STEP_BYTES || files.length + out.length > STEP_FILES) continue
    out.push(...files)
    bytes += size
  }
  return out
}
/** What a star or a question mark in a name stands for. */
const named = (name: string): RegExp => new RegExp(`^${name.toLowerCase().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`)

export class SafeGuard {
  private readonly ways = new Map<string, { at: number; way: Promise<WayBack> }>()
  private readonly copies = new Map<string, { at: number; list: string[] }>()
  /** What the person said no to a moment ago: asked again by the agent, the answer is still no. */
  private readonly roots = new Map<string, { at: number; there: boolean }>()
  private readonly refusals = new Map<string, number>()
  private readonly told = new Map<string, number>()
  /** Commands that did not run, by chat, as the record writes them: to have named a file in one is not to have made it. */
  private readonly held = new Map<string, Set<string>>()
  /** What each agent made itself. */
  private readonly made = new OwnFiles()
  private readonly temp: string[]
  private readonly seen = new Map<string, string>()
  /** Every folder something is compared with goes through here: the names it has, a link followed as it was first seen. */
  private readonly lies = (dir: string): string[] => lies(dir, this.seen)
  constructor(private readonly host: SafeHost) {
    this.temp = host.temp ?? tempFolders()
  }
  /** The first of these folders that holds this path (a followed one), by the name under which it does. */
  private holder(dirs: string[], full: string): string | undefined {
    for (const d of dirs) for (const x of this.lies(d)) if (holds(x, full)) return x
    return undefined
  }

  /** Whether this folder as a whole can be put back. Looks once every few minutes. */
  wayBack(cwd: string): Promise<WayBack> {
    const key = path.resolve(cwd)
    const had = this.ways.get(key)
    if (had && Date.now() - had.at < 5 * 60_000) return had.way
    const way = this.look(cwd).catch((): WayBack => ({ back: false, why: 'This folder could not be read.' }))
    this.ways.set(key, { at: Date.now(), way })
    return way
  }

  private async look(cwd: string): Promise<WayBack> {
    const no = refused(cwd, this.host.dataDir, this.host.home)
    if (no) return { back: false, why: no }
    if (inGit(cwd)) return { back: true }
    let files = 0
    let bytes = 0
    const end = Date.now() + 1500
    const dirs = [cwd]
    while (dirs.length) {
      const dir = dirs.pop()!
      let names: fs.Dirent[]
      try { names = await fs.promises.readdir(dir, { withFileTypes: true }) } catch { continue }
      for (const e of names) {
        if (e.isDirectory()) { if (!/^(?:node_modules|\.venv|venv|__pycache__|\.gradle|\.next|\.cache)$/.test(e.name)) dirs.push(path.join(dir, e.name)) }
        else if (e.isFile()) {
          files++
          const size = await fs.promises.stat(path.join(dir, e.name)).then((s) => s.size, () => 0)
          if (size <= MAX_FILE) bytes += size
        }
        if (files > PLAIN_FILES || bytes > PLAIN_BYTES) return { back: false, why: `This folder is very large${files > PLAIN_FILES ? ` (more than ${PLAIN_FILES.toLocaleString('en-US')} files)` : ' (more than 200 MB)'} and not a Git project.` }
        if (Date.now() > end) return { back: false, why: 'This folder is so large that it could not be read in time, and it is not a Git project.' }
      }
    }
    return { back: true }
  }

  private own(chatId: string): { cwd: string; own: string[]; since: number } | null {
    const p = this.host.place(chatId)
    if (!p) return null
    const had = this.copies.get(chatId)
    // A project that is the home folder or a drive makes nothing else its own.
    const list = had && Date.now() - had.at < 20_000 ? had.list : copiesOf(p.cwd).filter((d) => !refused(d, this.host.dataDir, this.host.home))
    if (list !== had?.list) this.copies.set(chatId, { at: Date.now(), list })
    return { ...p, own: [...p.own, ...list] }
  }

  /**
   * Drives a command names that do not answer at once. Looking for a file on one would hold up the whole app for
   * seconds, so nothing is looked for there: what lies on them counts as not known.
   */
  private async silent(command: string): Promise<string[]> {
    if (process.platform !== 'win32') return []
    const roots = new Set<string>()
    for (const m of command.matchAll(/(?<!\w)([a-z]):(?=[\\/])|(?<![\w.:/\\])\/([a-z])(?=\/)/gi)) roots.add(`${m[1] || m[2]}:\\`.toLowerCase())
    const system = path.parse(os.homedir()).root.toLowerCase()
    const out = await Promise.all([...roots].filter((r) => r !== system).slice(0, 12).map(async (root) => {
      const had = this.roots.get(root)
      if (had && Date.now() - had.at < 60_000) return had.there ? '' : root
      let timer: NodeJS.Timeout | undefined
      const there = await Promise.race([
        fs.promises.stat(root).then(() => true, () => false),
        new Promise<boolean>((done) => { timer = setTimeout(done, 1500, false) }),
      ]).finally(() => clearTimeout(timer))
      this.roots.set(root, { at: Date.now(), there })
      return there ? '' : root
    }))
    return out.filter(Boolean)
  }

  /** On another computer, and not where the person has this chat work: nothing there is looked at before they said yes (shareOf). */
  private elsewhere(p: { cwd: string; own: string[] }, file: string): boolean {
    const share = shareOf(file)
    return !!share && ![p.cwd, ...p.own].some((d) => shareOf(d) === share)
  }

  private facts(who: SafeWho, cwd: string, back: boolean, touched: string[], fresh: string[], silent: string[] = []): ReachFacts {
    const { chatId } = who
    const p = this.own(chatId)!
    let steps: string[] | undefined
    const held = [...(this.held.get(chatId) || [])]
    const said = (name: string): boolean => (steps ??= this.host.steps(chatId).filter((s) => !held.some((h) => s.includes(h)))).some((s) => s.includes(name))
    const born = (full: string): boolean => {
      const name = path.basename(full).toLowerCase()
      if (name.length < 3 || !said(name)) return false
      try { return fs.lstatSync(full).birthtimeMs >= p.since } catch { return false }
    }
    const far = (file: string): boolean => silent.includes(path.parse(path.resolve(file)).root.toLowerCase()) || this.elsewhere(p, file)
    return {
      ...here(), real: (file) => (this.elsewhere(p, file) ? path.resolve(file) : realPath(file)), cwd, own: p.own, home: this.host.home || os.homedir(), temp: this.scratch(chatId), lies: this.lies,
      asked: this.host.asked(chatId), back, keep: this.host.keep(),
      // There since this chat began, and named by a step of it: the job made it.
      made: (full) => {
        if (!/[*?]/.test(path.basename(full))) return born(full)
        const is = named(path.basename(full))
        try {
          const hit = fs.readdirSync(path.dirname(full)).filter((n) => is.test(n.toLowerCase()))
          return hit.length > 0 && hit.length < 500 && hit.every((n) => born(path.join(path.dirname(full), n)))
        } catch { return false }
      },
      mine: (file) => !far(file) && this.made.has(chatId, who.agentId, file),
      bears: (file) => { fresh.push(file) },
      none: (file) => {
        if (far(file)) return false
        try { fs.lstatSync(file); return false } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' }
      },
      read: (file) => {
        if (far(file)) return null
        try {
          const s = fs.statSync(file)
          return s.isFile() && s.size < 256 * 1024 ? fs.readFileSync(file, 'utf8') : null
        } catch { return null }
      },
      env: (name) => process.env[name],
      touches: (full) => { touched.push(full) },
    }
  }

  /** Where files come and go: the computer's folders for that, and the one the app gives this chat's agents (saver/outside.ts), where they also build things. */
  private scratch(chatId: string): string[] {
    const own = path.join(this.host.dataDir, 'outside', chatId)
    // The app made it: a link in its place is somebody's doing, and what it leads to is no scratch.
    return samePlace(realPath(own), path.join(realPath(this.host.dataDir), 'outside', chatId)) ? [...this.temp, own] : this.temp
  }

  /** Files that nothing else would bring back. `full` is followed: what a link leads to is what changes. */
  private bare(chatId: string, full: string, back: boolean): boolean {
    if (this.holder(this.host.keep(), full)) return true
    let st: fs.Stats
    try { st = fs.lstatSync(full) } catch { return false }
    if (this.holder(this.scratch(chatId), full)) return false
    const in_ = this.holder(this.own(chatId)?.own || [], full)
    const mine = in_ && !samePlace(in_, full) ? in_ : undefined
    // Made again by itself: judged by where it lies in the project, not by what the folders above are called.
    if (/(?:^|[\\/])(?:node_modules|\.cache|__pycache__)(?:[\\/]|$)/i.test(full) || (mine && /(?:^|[\\/])(?:dist|build|out|target|coverage)(?:[\\/]|$)/i.test(path.relative(mine, full)))) return false
    return !mine || !back || !this.host.undoOn() || (st.isFile() && st.size > MAX_FILE)
  }

  /** Copies of what nothing else would bring back, before the app changes it for an agent. What could not be kept. */
  async keepFirst(chatId: string, cwd: string, files: string[]): Promise<string[]> {
    const { back } = await this.wayBack(cwd)
    return this.host.kept.take(chatId, files.map(realPath).filter((f) => this.bare(chatId, f, back))).left
  }

  /**
   * In a shared space: somebody else is at one of these files. Information beside the step, once for each file, and
   * never a reason to hold it up. What the other side wrote itself (the name of its part) is left out: these are the
   * app's words, and an agent takes them for that.
   */
  others(who: Pick<SafeWho, 'chatId' | 'agentId'>, files: string[]): string {
    const out = new Set<string>()
    for (const f of files.slice(0, 20)) {
      let line: string | null | undefined
      try { line = this.host.about?.(who.chatId, f) } catch { /* it is only information */ }
      const plain = line?.replace(/["“][\s\S]*["”]/, 'a part of the project').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 240)
      const key = `${who.chatId}\n${who.agentId}\n${f}\n${plain}`
      if (!plain || Date.now() - (this.told.get(key) ?? -Infinity) < 30 * 60_000) continue
      this.told.set(key, Date.now())
      if (this.told.size > 500) this.told.delete(this.told.keys().next().value!)
      if (out.size < 3) out.add(plain)
    }
    return out.size ? `From Ensemble, for information and no reason to stop: ${[...out].join(' ')}` : ''
  }

  /** The steps of this agent have ended, and none of them is under way. */
  ended(chatId: string, agentId: string): void { this.made.ended(chatId, agentId) }

  /** Null: the step may go on as it always did. */
  async before(who: SafeWho, call: BeforeCall): Promise<BeforeAnswer> {
    const mcp = /^mcp__(.+?)__(.+)$/.exec(call.tool)
    const place = this.host.place(who.chatId)
    if (!place) return null
    if (mcp) {
      if (mcp[1] === 'team') return null
      const no = this.host.outbox.hold({ chatId: who.chatId, agentId: who.agentId, accountId: who.accountId, service: mcp[1], tool: mcp[2], input: call.input, cwd: call.cwd || place.cwd })
      return no ? { no } : null
    }
    const input = (call.input && typeof call.input === 'object' ? call.input : {}) as Record<string, unknown>
    const edits = changedBy(call.tool, input)
    const line = Array.isArray(input.command) ? input.command.join(' ') : input.command
    const command = !edits.length && isCommand.test(call.tool) && typeof line === 'string' ? line : ''
    if (!edits.length && !command) return null
    const cwd = path.resolve(place.cwd, call.cwd || '.')
    const { back } = await this.wayBack(place.cwd)
    const touched: string[] = edits.map((f) => path.resolve(cwd, f)).map((f) => (this.elsewhere(place, f) ? f : realPath(f)))
    const born: string[] = edits.length ? touched.filter((f) => !this.elsewhere(place, f)) : []
    const silent = command ? await this.silent(command) : []
    const facts = this.facts(who, cwd, back, touched, born, silent)
    const shell = call.shell || (/^bash$/i.test(call.tool) || process.platform !== 'win32' ? 'sh' : 'ps')
    const list = command ? reachOf(command, facts, shell) : []
    // What the job made goes without a question. Somebody may have written in it since, so a copy is kept where one can be.
    // So it is with what a star in a name stands for: those were never asked about for want of a copy.
    const copies = (): { can: string[]; must: string[] } => {
      const real = [...new Set(touched)].filter((f) => !f.includes('\u0001') && !(command && facts.mine!(f)))
      const jobs = new Set(command ? real.filter((f) => facts.made!(f)) : [])
      const bare = (f: string): boolean => this.bare(who.chatId, f, back)
      const some = real.filter((f) => jobs.has(f) || /[*?]/.test(path.basename(f)))
      return { can: some.length ? behind(some).filter((f) => !facts.mine!(f) && bare(f)) : [], must: real.filter((f) => !jobs.has(f) && bare(f)) }
    }
    let asked: true | undefined
    if (list.length) {
      // On another computer, or on a drive that does not answer: nothing there is looked at before the yes.
      const near = !!this.host.rehearse && [cwd, ...touched].every((f) => !shareOf(f) && !silent.includes(path.parse(path.resolve(f)).root.toLowerCase()))
      const no = await this.person(who, call, command, cwd, list, (signal) => (near ? this.host.rehearse!({ command, shell, cwd, home: this.host.home }, () => { const c = copies(); return [...this.host.kept.would(c.can), ...this.host.kept.would(c.must)] }, signal) : undefined))
      if (no) {
        const held = this.held.get(who.chatId) || new Set<string>()
        // The record keeps the first 2,000 characters of a long command.
        this.held.set(who.chatId, held.add(JSON.stringify(String(Array.isArray(input.command) ? input.command.at(-1) : command).slice(0, 1900)).slice(1, -1).toLowerCase()))
        if (held.size > 100) held.delete(held.values().next().value!)
        return { no }
      }
      asked = true
    }
    // What is written on another computer has left this one. A place the person named themselves needs no question.
    const strange = asked ? [] : [...new Set(touched.filter((f) => this.elsewhere(place, f)).map((f) => path.resolve(f)))]
    const said = strange.length ? this.host.asked(who.chatId).toLowerCase().replace(/\\/g, '/') : ''
    const unsaid = strange.filter((f) => !said.split(shareOf(f).slice(0, -1)).slice(1).some((rest) => !/^[\w$.-]/.test(rest)))
    if (unsaid.length) {
      const what = unsaid.length === 1 ? unsaid[0] : `${unsaid.length} files, such as ${unsaid[0]}`
      const r = await this.host.ask(who, {
        toolName: call.tool, title: `${who.name} wants to write ${what}, on another computer`, detail: 'What is written there leaves this computer.',
        input: call.input, canRemember: false, personOnly: true, signal: call.signal,
      })
      if (r.decision === 'deny') return { no: `Not done. ${unsaid[0]} is on another computer${r.left ? `. ${r.note || ''}`.trimEnd() : `, and the person did not want it written there${r.note ? `. They said: ${r.note}` : ''}.`} Work in this chat’s folder, or say in your report what should go there.` }
      asked = true
    }
    const { can, must } = copies()
    if (can.length) this.host.kept.take(who.chatId, can)
    const { left } = this.host.kept.take(who.chatId, must)
    if (left.length && !asked) {
      const r = await this.host.ask(who, {
        toolName: call.tool, title: `${who.name} wants to change ${left.length === 1 ? left[0] : `${left.length} files or folders, such as ${left[0]}`}, and no copy of ${left.length === 1 ? 'it' : 'them'} could be kept first`,
        detail: 'It is too large, or the drive is almost full. It could not be put back.', input: call.input, canRemember: false, personOnly: true, signal: call.signal,
      })
      if (r.decision === 'deny' && r.left) return { no: `Not done. No copy of ${left[0]} could be kept first. ${r.note || ''}`.trim() }
      if (r.decision === 'deny') return { no: `Not done. No copy of ${left[0]} could be kept, and the person did not want it changed without one${r.note ? `. They said: ${r.note}` : ''}.` }
      asked = true
    }
    this.made.begins(who.chatId, who.agentId, born, command || edits.join('\n'))
    const tell = this.others(who, touched)
    return asked || tell ? { ...(asked ? { asked } : {}), ...(tell ? { tell } : {}) } : null
  }

  private async person(who: SafeWho, call: BeforeCall, command: string, cwd: string, list: Reach[], trial: (signal: AbortSignal) => Promise<string | undefined> | undefined): Promise<string | null> {
    const key = createHash('sha256').update(JSON.stringify([who.chatId, command, cwd])).digest('hex')
    if (Date.now() - (this.refusals.get(key) ?? -Infinity) < 10 * 60_000) return reachRefused(list)
    const answered = new AbortController()
    const would = trial(AbortSignal.any([call.signal, answered.signal]))
    const r = await this.host.ask(who, {
      toolName: isCommand.test(call.tool) && call.tool !== 'PowerShell' ? 'Bash' : call.tool, title: reachLine(who.name, list), detail: list.slice(1).map((x) => `It would also ${x.does}.`).join(' ') || undefined,
      input: { command }, canRemember: false, personOnly: true, signal: call.signal, ...(would ? { would } : {}),
    }).finally(() => answered.abort())
    // The command itself runs only when nothing reads the project's files for a copy any more.
    await would
    if (r.decision !== 'deny') return null
    // Their OK may come any moment, and then the step has to be asked again.
    if (r.left) return `Not run. It would ${list.map((x) => x.does).slice(0, 3).join('; ')}. ${r.note || ''}`.trim()
    this.refusals.set(key, Date.now())
    if (this.refusals.size > 200) this.refusals.delete(this.refusals.keys().next().value!)
    return reachRefused(list, r.note)
  }
}

/** The one tool behind an agent's second address: ChatGPT's program calls it before each step (codexHooks). */
export const beforeTool = (host: RuntimeHost): TeamTool => ({
  name: 'before', description: 'For the program, not for the model.', appOnly: true,
  schema: { tool: z.string().optional(), input: z.unknown().optional(), cwd: z.string().optional() },
  run: async (a, signal) => {
    const tool = String(a.tool || '')
    // Its commands run in PowerShell on Windows.
    const r = await host.before?.({ tool, input: a.input, shell: process.platform === 'win32' ? 'ps' : 'sh', ...(typeof a.cwd === 'string' ? { cwd: a.cwd } : {}), signal: signal ?? new AbortController().signal })
    if (r?.no) return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: r.no } })
    return r?.tell ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: r.tell } }) : '{}'
  },
})
/** The same after each step: what the app adds to its answer (src/main/after-step.ts). */
export const afterTool = (host: RuntimeHost): TeamTool => ({
  name: 'after', description: 'For the program, not for the model.', appOnly: true,
  schema: { tool: z.string().optional(), input: z.unknown().optional(), cwd: z.string().optional(), output: z.unknown().optional() },
  run: async (a, signal) => {
    const tool = String(a.tool || '')
    if (tool.startsWith('mcp__team__')) return '{}'
    // Its program keeps what a step gave back as it was, on this computer. What goes to the model is changed here.
    const plain = host.clean?.(textOf(a.output)) as string | undefined
    const words = tool.startsWith('mcp__') ? '' : await host.after?.([{ tool, input: a.input, output: plain ?? textOf(a.output), ...(typeof a.cwd === 'string' ? { cwd: a.cwd } : {}) }], signal).catch(() => '')
    if (plain !== undefined) return JSON.stringify({ decision: 'block', reason: `${plain}${words ? `\n\n${words}` : ''}` })
    return words ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: words } }) : '{}'
  },
})
