// What the app adds to the answer of an edit or a command: one list, so that however many parts have something to say,
// the agent reads at most a few short lines, the most important first.
//
// A part of your own: a function from a step to a line for each finding ('' or [] for none), added in hub.ts with its
// place in ORDER and a time limit. It is called after every edit and command of every agent, so it answers from what
// it already knows, loads what it needs when first needed, and works off the app's own thread. One that is late or
// fails is left out without a word. Say something only when it is sure and the agent does not know it yet.
//
// Whom it reaches:
//   Claude    every edit and command of its own, once for all steps it took at the same time (PostToolBatch).
//   ChatGPT   the same, through the program's own hook after a step.
//   Gemini, Grok   their programs take no words after a step of their own: only through the team's tools.
//   Everyone  the team's change_files and run, also when a command ends long after the reply (the call says it then).
import { redact } from '@shared/trace'
import { changedBy } from '@shared/safe'
import { untagged } from '@shared/tags'
import path from 'node:path'

/** One step of an agent's own program, as the program reports it. */
export interface AfterCall { tool: string; input: unknown; output?: string; failed?: boolean; cwd?: string }
/** `failed` undefined: the program does not say (ChatGPT's own commands), only its output tells. */
export interface AfterCommand { command: string; cwd: string; output: string; failed?: boolean }
export interface Step {
  chatId: string
  agentId: string
  /** The folder it works in: the chat's, or the work copy of its task. */
  root: string
  /** The same object for all steps of one reply: a key for a WeakMap of what was already said. */
  turn: object
  /** Files it has just changed, full paths, each once. */
  edits: string[]
  commands: AfterCommand[]
  /** Through the team's own change_files or run, not the program's own tools. */
  team: boolean
  /** Stopped, or later than your limit: nobody reads the answer any more. */
  signal: AbortSignal
}
export interface AfterPart {
  name: string
  /** Lower comes first (ORDER). */
  order: number
  on: 'edits' | 'commands' | 'both'
  /** Longest it may hold the step up, at most MOST_MS. */
  ms: number
  say(step: Step): string | string[] | Promise<string | string[]>
}

/** Room between them is for more. */
export const ORDER = {
  /** Somebody else is at this file. */
  others: 10,
  /** A fault the edit has just made (G10). */
  faults: 20,
  /** What an error in a command means: the names a package really has (G11), what helped the last time (G7). */
  names: 30,
  seenBefore: 32,
  /** What is wrong with a page or a document just made (G1, G2). */
  looked: 40,
  /** A number nobody can trace (G3). */
  numbers: 50,
  /** Which tests cover it (G12). */
  tests: 80,
  /** What those said, run beside the work (G12). */
  beside: 82,
} as const

export const MOST_CHARS = 600
export const MOST_MS = 2000
/** As much of a command's output as a part gets to read: the end, where the error stands. */
const OUTPUT = 60_000

const line = (s: string): string => untagged(redact(s.replace(/[\p{C}\s]+/gu, ' ').trim()))

export class AfterStep {
  private readonly parts: AfterPart[] = []
  constructor(private readonly log: (text: string) => void = () => undefined) {}

  add(...parts: AfterPart[]): this {
    this.parts.push(...parts)
    this.parts.sort((a, b) => a.order - b.order)
    return this
  }

  /** The lines for this step, or '' (nearly always). Never throws, never later than MOST_MS. */
  async words(step: Omit<Step, 'signal'>, signal?: AbortSignal): Promise<string> {
    const due = this.parts.filter((p) => (p.on !== 'commands' && step.edits.length > 0) || (p.on !== 'edits' && step.commands.length > 0))
    if (!due.length || signal?.aborted) return ''
    const said = await Promise.all(due.map((p) => this.one(p, step, signal)))
    if (signal?.aborted) return ''
    const out: string[] = []
    let left = MOST_CHARS
    for (const s of said.flat()) {
      const text = line(s)
      if (!text || out.includes(text)) continue
      // Whole lines only, except that the most important one is said in any case.
      if (text.length > left) { if (!out.length) return `${text.slice(0, MOST_CHARS - 1)}…`; continue }
      out.push(text)
      left -= text.length + 1
    }
    return out.join('\n')
  }

  private async one(part: AfterPart, step: Omit<Step, 'signal'>, outer?: AbortSignal): Promise<string[]> {
    const late = new AbortController()
    let timer: NodeJS.Timeout | undefined
    let stop: (() => void) | undefined
    const over = new Promise<string[]>((r) => {
      stop = () => { late.abort(); r([]) }
      timer = setTimeout(stop, Math.min(part.ms, MOST_MS))
      outer?.addEventListener('abort', stop, { once: true })
    })
    try {
      return await Promise.race([over, Promise.resolve().then(() => part.say({ ...step, signal: late.signal })).then((x) => (typeof x === 'string' ? [x] : x))])
    } catch (e) {
      this.log(`[after ${part.name}] ${(e as Error).message}`)
      return []
    } finally {
      clearTimeout(timer)
      if (stop) outer?.removeEventListener('abort', stop)
    }
  }
}

const SHELL = /^(?:Bash|PowerShell|Shell|exec_command|shell|local_shell)$/i

/** What the program reports, as one step. An edit that failed changed nothing. */
/** `npm test | tail` ends well whatever the tests said. */
const HIDES = /(?<!\|)\|(?!\|)|\|\|\s*(?:true|echo|:)|;\s*\S/
export function stepOf(calls: AfterCall[], root: string): Pick<Step, 'edits' | 'commands'> {
  const edits = new Set<string>()
  const commands: AfterCommand[] = []
  for (const c of calls) {
    const cwd = path.resolve(root, c.cwd || '.')
    const files = changedBy(c.tool, c.input)
    if (files.length) { if (!c.failed) for (const f of files) edits.add(path.resolve(cwd, f)) }
    else if (SHELL.test(c.tool)) {
      const raw = (c.input as { command?: unknown; cmd?: unknown } | null) || {}
      const command = Array.isArray(raw.command) ? raw.command.join(' ') : raw.command ?? raw.cmd
      if (typeof command === 'string') commands.push({ command, cwd, output: (c.output || '').slice(-OUTPUT), failed: c.failed === false && HIDES.test(command) ? undefined : c.failed })
    }
  }
  return { edits: [...edits], commands }
}

/** The text in a tool's answer, whatever shape the program gives it. */
export function textOf(answer: unknown, depth = 0): string {
  if (typeof answer === 'string') return answer
  if (!answer || typeof answer !== 'object' || depth > 4) return ''
  if (Array.isArray(answer)) return answer.map((x) => textOf(x, depth + 1)).filter(Boolean).join('\n')
  const o = answer as Record<string, unknown>
  return ['stdout', 'stderr', 'output', 'text', 'content', 'error'].map((k) => textOf(o[k], depth + 1)).filter(Boolean).join('\n')
}
