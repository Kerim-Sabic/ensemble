// A question on the side: asked while the team works, answered by a copy of the lead's conversation (or, where a copy
// cannot be made, by the same model with the app's own record of the chat). What is happening right now goes with each
// question as facts from the app's records, so "what is left?" is never answered from memory. Pure: the engine is
// src/main/side.ts.
import { planFrom, type PlanStep } from './plan'
import { untagged } from './tags'
import { toolLine } from './tools'
import { runOf, runSummary, runVerdict } from './trace'
import type { Item, TaskStatus } from './types'

export type SideStatus = 'waiting' | 'answering' | 'done' | 'stopped' | 'failed'

/** One question and its answer. */
export interface SideTurn {
  id: string
  ts: number
  question: string
  answer: string
  status: SideStatus
  /** Who answers: the lead at that moment. */
  by: string
  /** 'copy': knows everything the lead's conversation knew. 'record': read the app's record of the chat. */
  how?: 'copy' | 'record'
  /** What it is doing before its first words: "Reading dates.ts". */
  doing?: string
  /** From asking to the first words, and to the end. */
  firstMs?: number
  ms?: number
  model?: string
  /** Why there is no answer, in words for the person. */
  error?: string
  /** Passed on to the lead as a message. */
  told?: boolean
}

export type SideEvent =
  | { type: 'side'; chatId: string; turn: SideTurn }
  /** More of an answer being written. `at` is where these words start in it, so one that was missed shows. */
  | { type: 'side-text'; chatId: string; id: string; at: number; text: string }
  | { type: 'side-cleared'; chatId: string }

/** Questions kept per chat, and how long one may be. */
export const SIDE_KEPT = 60
export const SIDE_CHARS = 8000

export const openTurn = (t: Pick<SideTurn, 'status'>): boolean => t.status === 'waiting' || t.status === 'answering'

// ---- What is happening right now ----

export interface SideFacts {
  now: number
  lead: string
  /** Agents with a reply under way (or waiting for something they started), and what each is doing. */
  atWork: { name: string; doing: string; since?: number; task?: string; waitsForPerson?: boolean }[]
  /** The lead's own checklist. */
  plan: PlanStep[]
  /** Handed out and not finished, then those finished last. */
  open: { title: string; to: string; status: TaskStatus; after?: string[] }[]
  finished: { title: string; to: string; status: TaskStatus; at?: number }[]
  finishedCount: number
  /** The last run of a test, a build or another check. */
  check?: { what: string; how: 'passed' | 'failed' | 'unclear'; line?: string; by: string; at: number }
  /** What only the person can do now. */
  needsYou: string[]
  /** The person's messages that nobody has started on. */
  queued: number
  goal?: { text: string; status: string }
  /** Minutes until the time the person gave; below 0 when it has passed. */
  minutesLeft?: number
  /** The lead's last steps, newest last. */
  steps: string[]
}

const ago = (ms: number): string => {
  const m = Math.round(ms / 60_000)
  return m < 1 ? 'less than a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}
const cut = (s: string, max: number): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}

/** The last check in anyone's rows. Rows are the app's own record of each step, with what the command printed. */
export function lastCheck(rows: { by: string; items: Item[] }[]): SideFacts['check'] {
  let best: SideFacts['check']
  for (const { by, items } of rows) {
    for (let i = items.length - 1, seen = 0; i >= 0 && seen < 400; i--, seen++) {
      const it = items[i]
      if (it.kind !== 'tool' || it.status === 'running') continue
      const command = (it.input as { command?: unknown } | undefined)?.command
      if (typeof command !== 'string') continue
      const what = runOf(command)
      if (!what) continue
      const at = it.ts + (it.durationMs || 0)
      if (best && best.at >= at) break
      const line = runSummary(it.output || '')
      const { state } = runVerdict(command, it.status === 'done', line)
      if (state === 'not-run') continue
      best = { what: cut(command, 90), how: state === 'passed' ? 'passed' : state === 'failed' ? 'failed' : 'unclear', line: line ? cut(line, 160) : undefined, by, at }
      break
    }
  }
  return best
}

/** The last things an agent did, in words. */
export function lastSteps(items: Item[], n = 6): string[] {
  const out: string[] = []
  for (let i = items.length - 1; i >= 0 && out.length < n; i--) {
    const it = items[i]
    if (it.kind === 'tool' && !it.parentId) out.unshift(`${cut(toolLine(it.name, it.input, it.status === 'running'), 110)}${it.status === 'error' ? ' (failed)' : ''}`)
    if (it.kind === 'user' && !it.queued) break
  }
  return out
}

export const planOf = (items: Item[]): PlanStep[] => planFrom(items)

/** The facts as the model reads them. Every line comes from a record of the app's; what is not known is left out or said. */
export function factsText(f: SideFacts): string {
  const out: string[] = []
  if (f.goal) out.push(`Goal (${f.goal.status}): ${cut(f.goal.text, 300)}`)
  if (f.atWork.length) {
    out.push('At work now:')
    for (const a of f.atWork.slice(0, 12)) out.push(`- ${a.name}: ${cut(a.doing || 'thinking', 120)}${a.task ? `, on "${cut(a.task, 90)}"` : ''}${a.since ? `, for ${ago(f.now - a.since)}` : ''}${a.waitsForPerson ? '. It waits for the person' : ''}`)
  } else out.push('Nobody is at work right now.')
  if (f.steps.length) out.push(`${f.lead}'s last steps, newest last: ${f.steps.join('; ')}`)
  if (f.plan.length) {
    const of = (s: PlanStep['status']): string[] => f.plan.filter((p) => p.status === s).map((p) => cut(p.text, 120))
    const [done, doing, left] = [of('completed'), of('in_progress'), of('pending')]
    out.push(`Plan: ${done.length} of ${f.plan.length} steps done.`)
    if (done.length) out.push(`- done: ${done.join('; ')}`)
    if (doing.length) out.push(`- under way: ${doing.join('; ')}`)
    if (left.length) out.push(`- not started: ${left.join('; ')}`)
  } else out.push('There is no written plan.')
  if (f.open.length) {
    out.push('Parts handed out and not finished:')
    for (const t of f.open.slice(0, 12)) out.push(`- "${cut(t.title, 100)}", ${t.to}, ${t.status === 'queued' ? (t.after?.length ? 'starts after another part' : 'has not started') : 'under way'}`)
    if (f.open.length > 12) out.push(`- and ${f.open.length - 12} more`)
  }
  if (f.finished.length) {
    out.push(`Parts that ended${f.finishedCount > f.finished.length ? ` (the last ${f.finished.length} of ${f.finishedCount})` : ''}:`)
    for (const t of f.finished) out.push(`- "${cut(t.title, 100)}", ${t.to}, ${t.status === 'done' ? 'finished' : t.status === 'cancelled' ? 'called off' : t.status}${t.at ? ` ${ago(f.now - t.at)} ago` : ''}`)
  }
  out.push(f.check ? `Last check: \`${f.check.what}\` by ${f.check.by}, ${ago(f.now - f.check.at)} ago: ${f.check.how === 'unclear' ? 'it does not show whether it passed' : f.check.how}${f.check.line ? ` (${f.check.line})` : ''}` : 'No test or build has been run in this chat yet.')
  if (f.needsYou.length) out.push('Waits for the person:', ...f.needsYou.slice(0, 8).map((x) => `- ${cut(x, 160)}`))
  else out.push('Nothing waits for the person.')
  if (f.queued) out.push(`${f.queued} ${f.queued === 1 ? 'message' : 'messages'} of the person's wait${f.queued === 1 ? 's' : ''} to be read by ${f.lead}.`)
  if (f.minutesLeft !== undefined) out.push(f.minutesLeft >= 0 ? `The person wants it ready in ${f.minutesLeft} min.` : `The time the person gave ran out ${-f.minutesLeft} min ago.`)
  return out.join('\n')
}

/** The first three questions that fit the moment. */
export function suggestionsFor(f: { working: boolean; begun: boolean; waits: boolean; failed: boolean }): string[] {
  if (!f.begun) return ['What can you do here?', 'How would you start?', 'What could go wrong?']
  if (f.waits) return ['What do you need from me?', 'What is left?', 'Why this way?']
  if (f.failed) return ['Why did the check fail?', 'What is left?', 'Why this way?']
  return f.working ? ['What is left?', 'Why this way?', 'What could go wrong?'] : ['What did you change?', 'Why this way?', 'What could go wrong?']
}

// ---- The app's own record, for an answer without a copy of the conversation ----

const WORD = /[\p{L}\p{N}_./-]{4,}/gu
const wordsOf = (s: string): Set<string> => new Set((s.toLowerCase().match(WORD) || []).slice(0, 400))

/**
 * What was said and done, oldest first: the end of it whole, and from before that the parts the question is about.
 * `rows` are everyone's rows the person could read, with who wrote them.
 */
export function recordOf(rows: { by: string; lead: boolean; items: Item[] }[], question: string, nameOf: (id: string) => string, budget = 16_000): string {
  const lines: { ts: number; text: string }[] = []
  for (const { by, lead, items } of rows) {
    let reply: { ts: number; text: string } | null = null
    const close = (): void => {
      if (reply) lines.push({ ts: reply.ts, text: `${by}: ${cut(reply.text, 1800)}` })
      reply = null
    }
    for (const it of items) {
      if (it.kind === 'user') {
        close()
        if (!it.withdrawn && !it.copyOf && it.text.trim()) lines.push({ ts: it.ts, text: `The person${lead ? '' : ` to ${by}`}: ${cut(it.text, 1500)}${it.queued ? ' (not read yet)' : ''}` })
      } else if (it.kind === 'assistant' && it.text.trim()) reply = { ts: it.ts, text: it.text }
      else if (it.kind === 'turn') close()
      else if (it.kind === 'delegate') lines.push({ ts: it.ts, text: `${by} gave ${nameOf(it.to)} the part "${cut(it.title, 120)}".` })
      else if (it.kind === 'peer' && it.tag === 'result') lines.push({ ts: it.ts, text: `${nameOf(it.from)} reported on "${cut(it.title || 'a part', 120)}" (${it.status || 'done'}): ${cut(it.text, 900)}` })
      else if (it.kind === 'tool' && it.status !== 'running' && /^(?:Write|Edit|MultiEdit|FileChange|Bash|PowerShell|Shell)$/.test(it.name)) lines.push({ ts: it.ts, text: `${by}: ${cut(toolLine(it.name, it.input, false), 160)}${it.status === 'error' ? ' (failed)' : ''}` })
    }
    close()
  }
  lines.sort((a, b) => a.ts - b.ts)
  const kept = new Set<number>()
  let used = 0
  const take = (i: number, room: number): boolean => {
    if (kept.has(i)) return true
    if (used + lines[i].text.length > room) return false
    kept.add(i)
    used += lines[i].text.length + 1
    return true
  }
  // Two thirds for the end of the chat, the rest for older lines that share words with the question.
  let first = lines.length
  while (first > 0 && take(first - 1, budget * 0.67)) first--
  const asked = wordsOf(question)
  if (first > 0 && asked.size) {
    const older = lines.slice(0, first).map((l, i) => ({ i, hits: [...wordsOf(l.text)].filter((w) => asked.has(w)).length })).filter((x) => x.hits).sort((a, b) => b.hits - a.hits || b.i - a.i)
    for (const x of older.slice(0, 12)) take(x.i, budget)
  }
  // What the person first asked for is always there.
  const start = lines.findIndex((l) => l.text.startsWith('The person'))
  if (start >= 0) take(start, budget + 1600)
  const out: string[] = []
  let before = -1
  for (const i of [...kept].sort((a, b) => a - b)) {
    if (i > before + 1) out.push(`(${i - before - 1} earlier ${i - before - 1 === 1 ? 'line' : 'lines'} left out)`)
    out.push(lines[i].text)
    before = i
  }
  return out.join('\n')
}

// ---- What the model is given ----

/** The whole message for one question. */
export function sideMessage(o: { lead: string; question: string; facts: SideFacts; earlier: Pick<SideTurn, 'question' | 'answer'>[]; record?: string }): string {
  const parts: string[] = []
  parts.push(
    o.record === undefined
      ? `<on-the-side>\nThe person has a question on the side. You are a copy of ${o.lead}'s conversation, made only to answer it: the work itself goes on in the original, which will not see this. A step that looks cut short in your conversation has not stopped, it goes on there.`
      : `<on-the-side>\nThe person has a question on the side while ${o.lead} leads the work in this chat. You were not in the conversation. Below is the app's own record of it, oldest first. You only answer this question; the work goes on without you and will not see this.`,
    'Only answer. Do not carry on with the work, change anything, run anything, hand anything out or make a plan. Tools that read still work: use one only when the answer needs it.',
    `Give the answer in the first sentence, in plain words for someone who may not code, and keep it to a few sentences unless more is asked for. For what is done, what is left, who does what and what passed, go by the facts below: they are newer than your conversation. Say so when something is not known. If the person asks for something to be done or changed, say what it would mean, and that "Tell ${o.lead}" under your answer passes it on.`,
    '</on-the-side>',
  )
  if (o.record !== undefined) parts.push(`<record-of-the-chat>\n${untagged(o.record) || '(Nothing has been said in this chat yet.)'}\n</record-of-the-chat>`)
  parts.push(`<right-now source="the app's own records">\n${untagged(factsText(o.facts))}\n</right-now>`)
  if (o.earlier.length) parts.push(`<asked-earlier-on-the-side>\n${untagged(o.earlier.map((t) => `Question: ${cut(t.question, 600)}\nAnswer: ${cut(t.answer, 1600)}`).join('\n\n'))}\n</asked-earlier-on-the-side>`)
  parts.push(`<question>\n${o.question}\n</question>`)
  return parts.join('\n\n')
}

/** A teammate's question to someone at work, for the copy that answers it (src/main/aside.ts). */
export function asideMessage(o: { name: string; by: string; question: string; task?: string; minutes?: number; doing?: string; steps: string[] }): string {
  const now = [
    `${o.name} is at work${o.task ? ` on "${cut(o.task, 120)}"` : ''}${o.minutes ? `, for ${ago(o.minutes * 60_000)}` : ''}.${o.doing ? ` Right now: ${cut(o.doing, 160)}` : ''}`,
    ...(o.steps.length ? [`Last steps, newest last: ${o.steps.join('; ')}`] : []),
  ]
  return [
    `<on-the-side>\n${o.by}, a teammate, has a question for ${o.name}. You are a copy of ${o.name}'s conversation, made only to answer it: the work itself goes on in the original, which will not see this. A step that looks cut short in your conversation has not stopped, it goes on there.`,
    'Only answer. Do not carry on with the work, change anything, run anything, hand anything out or promise anything for the original. Tools that read still work: use one only when the answer needs it.',
    `${o.by} has paused their work to wait: answer directly and briefly, from what you know or can read quickly. Your reply goes back exactly as you write it. Say so when you do not know, when it is a choice only the user can make, or when it depends on something ${o.name} has not finished.`,
    '</on-the-side>',
    `<right-now source="the app's own records">\n${untagged(now.join('\n'))}\n</right-now>`,
    `<question from="${untagged(o.by).replace(/"/g, "'")}">\n${untagged(o.question)}\n</question>`,
  ].join('\n\n')
}

/** "Tell Main": an answer, or the person's own words about it, as the message the work gets. */
export function tellText(t: Pick<SideTurn, 'question' | 'answer'>, words = ''): string {
  const own = words.trim()
  const answer = t.answer.trim()
  return `${own || 'Take this into account.'}\n\nI asked on the side: “${cut(t.question, 400)}” The answer was:\n\n${answer.length > 2400 ? `${answer.slice(0, 2400).trimEnd()}…` : answer}`
}
