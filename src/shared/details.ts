// Small everyday things (10.0): the rules behind them, kept apart from the screen so they can be checked.
import { stillAnswer } from './iui-still'

// ───────────── just start typing ─────────────

/** Whether a key pressed with nothing chosen is the first letter of a message. Space is for buttons and scrolling. */
export const startsMessage = (e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; altGraph?: boolean }): boolean => {
  if (e.key === ' ' || (e.key.length !== 1 && e.key !== 'Dead')) return false
  // AltGr writes letters on many keyboards, and Windows reports it as Ctrl and Alt together.
  return !!e.altGraph || (!e.ctrlKey && !e.metaKey && !e.altKey)
}

// ───────────── one press answers ─────────────

/** How long a pressed answer can still be taken back. */
export const TAKE_BACK_MS = 5000

/** Words about things that cannot be taken back once an agent has done them, in every form they are used in. */
const FINAL = new RegExp(
  String.raw`\b(?:(?:delet|eras|remov|wip|purg|overwrit|replac|revok|releas|forc|merg|migrat|purchas|charg|subscrib)(?:es?|ed|al|ing|ions?|ten)` +
  String.raw`|(?:drop|destroy|reset|discard|uninstall|publish|post|send|e-?mail|deploy|push|pay|buy|order|book|spend|cancel|submit|sign|transfer)(?:e?s|[plrt]?(?:ed|ing)|ments?|lation)?` +
  String.raw`|sent|paid|bought|spent|overwrote|submission|go(?:es|ing)? live|permanent(?:ly)?|irreversibl[ey]|(?:cannot|can not|can['’]t) be (?:undone|taken back))\b`, 'i')

/** A letter English does not have: the words above say nothing about such a text, so it counts as final. */
const FOREIGN = /(?![\x00-\x7f])\p{L}/u

export interface Asked {
  question: string
  multiSelect?: boolean
  options: { label: string; description?: string }[]
}

/**
 * Whether one press may answer: one question with one choice, and nothing in it that sounds final. Anything else
 * is picked first and sent with the button. Approvals are another card and never come here.
 */
export const onePress = (questions: Asked[]): boolean => {
  const [q] = questions
  if (questions.length !== 1 || !q || q.multiSelect || !q.options.length) return false
  const words = [q.question, ...q.options.flatMap((o) => [o.label, o.description || ''])].join('\n')
  return !FINAL.test(words) && !FOREIGN.test(words)
}

/** Answers on their way: pressed, and not yet given. Lives outside the card, which may scroll away meanwhile. */
export class HeldAnswers {
  private held = new Map<string, { label: string; until: number; timer: ReturnType<typeof setTimeout> }>()
  private watchers = new Set<() => void>()

  constructor(private readonly ms = TAKE_BACK_MS) {}

  /** Holds `label` for this request; a second press takes the place of the first and starts the time again. */
  hold(id: string, label: string, give: () => void): void {
    this.drop(id)
    const timer = setTimeout(() => {
      this.held.delete(id)
      this.tell()
      give()
    }, this.ms)
    this.held.set(id, { label, until: Date.now() + this.ms, timer })
    this.tell()
  }

  /** Taken back: nothing is given. */
  takeBack = (id: string): void => {
    if (this.drop(id)) this.tell()
  }

  get = (id: string): { label: string; until: number } | undefined => this.held.get(id)

  watch = (on: () => void): (() => void) => {
    this.watchers.add(on)
    return () => void this.watchers.delete(on)
  }

  private drop(id: string): boolean {
    const was = this.held.get(id)
    if (was) clearTimeout(was.timer)
    return this.held.delete(id)
  }

  private tell(): void {
    for (const on of this.watchers) on()
  }
}

// ───────────── a costly change of model ─────────────

/** From this much conversation on, having another model read it all again is worth a question. */
export const COSTLY_TOKENS = 50_000

/**
 * What to ask before the model of an agent at work is changed, or null when it can simply be changed.
 * `used` is the size of the largest conversation it is working in just now, in tokens; 0 when it is not working.
 */
export const costlyModelChange = (name: string, used: number): string | null => {
  if (used < COSTLY_TOKENS) return null
  const about = (Math.round(used / 10_000) * 10_000).toLocaleString('en-US')
  return `${name} is in the middle of a task, and its conversation is about ${about} tokens. A different model reads all of it again, out of your allowance. If it can wait, change the model when the task is done.`
}

// ───────────── progress on the taskbar ─────────────

/**
 * How far the work under way has come: the share of handed-out tasks that are over, of those that were open or
 * made since work began (`since`). Null when nothing was handed out, so the bar only says that something is at
 * work. While the team works it is never shown empty, nor full.
 */
export const taskbarProgress = (tasks: { status: string; createdAt: number; finishedAt?: number }[], since: number): number | null => {
  const batch = tasks.filter((t) => t.createdAt >= since || t.status === 'queued' || t.status === 'running' || (t.finishedAt ?? 0) >= since)
  if (!batch.length) return null
  const over = batch.filter((t) => t.status !== 'queued' && t.status !== 'running').length
  return Math.min(0.97, Math.max(0.03, over / batch.length))
}

// ───────────── a copied answer ─────────────

/** A line of an answer, without the marks a mail would show as they are typed. */
const plainLine = (line: string): string =>
  line
    .replace(/^ {0,3}#{1,6}\s+/, '')
    // Code keeps its own stars and brackets: only what is between the back quotes is taken as it is.
    .split(/(`[^`]+`)/)
    .map((part) => part.startsWith('`') && part.length > 2 ? part.slice(1, -1)
      : part
        .replace(/\*\*(?=\S)([^*]+?)\*\*/g, '$1')
        .replace(/!?\[([^\]]*)\]\(<?([^)>]+)>?\)/g, (_m, words: string, to: string) => (!/^(https?|mailto):/i.test(to) ? words || to : words && words !== to ? `${words} (${to})` : to)))
    .join('')

/**
 * An agent's answer as it can be sent on: without the "Outcome:" line and notes meant for the team, without the
 * code of live answers (their figures stay, as plain lines), and without Markdown's marks. Other code is left exactly as it is.
 */
export function cleanAnswer(text: string): string {
  const out: string[] = []
  let fence: { mark: string; live: boolean } | null = null
  let note = false
  for (const line of stillAnswer(text.replace(/\r\n/g, '\n'), 'plain').split('\n')) {
    const bar = /^ {0,3}(`{3,}|~{3,})\s*([\w-]*)(.*)$/.exec(line)
    if (fence) {
      if (bar && bar[1].startsWith(fence.mark) && !bar[2] && !bar[3].trim()) fence = null
      else if (!fence.live) out.push(line)
      else {
        const title = /"title"\s*:\s*"([^"\\]+)"/.exec(line)?.[1]
        if (title && !out.includes(`[${title}]`)) out.push(`[${title}]`)
      }
      continue
    }
    if (bar) {
      fence = { mark: bar[1], live: bar[2] === 'ui' || bar[2] === 'app' }
      const title = fence.live ? /title="([^"]+)"/.exec(bar[3])?.[1] : undefined
      if (title) out.push(`[${title}]`)
      continue
    }
    // A note from the app runs to the next empty line.
    if (/^\s*Note from the app:/.test(line)) note = true
    if (note) {
      if (!line.trim()) note = false
      continue
    }
    if (!out.some((l) => l.trim()) && /^\s*\**Outcome:\**\s*(done|partial|blocked|failed)\b/i.test(line)) continue
    out.push(plainLine(line))
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

// ───────────── two soft sounds ─────────────

export type Chime = 'done' | 'needs'

/** Which sound goes with a notice, from its title: finished work has its own, everything else is for you to look at. */
export const chimeFor = (title: string): Chime => (/( finished|^goal met|^loop ended)$/i.test(title.trim()) ? 'done' : 'needs')

/** The notes, as [pitch in Hz, seconds after the start]. Finished rises; needs you knocks twice. */
export const CHIMES: Record<Chime, [number, number][]> = {
  done: [[523.25, 0], [783.99, 0.14]],
  needs: [[880, 0], [880, 0.22]],
}
