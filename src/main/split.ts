import path from 'node:path'
import { filesIn, partsIn, shared } from '@shared/shape'
import { untagged } from '@shared/tags'
import { commandOf, mayWrite, pathsOf, runOf, runPassed, runSays, runSummary } from '@shared/trace'
import type { Account, Item, Task } from '@shared/types'
import { drawn, owns } from './engine/lead'
import { kindOf } from './learning'
import type { TeamTool } from './providers/types'

// A copy instead of a fresh helper (10.0). One agent alone stays the usual way: three booklets of 53,000 tokens cost one
// agent less than several (27 Dec 2026, Opus 5.6). But where the lead takes several hands anyway, a copy of its own
// conversation is the better one: the same booklets cost $3.07 with fresh helpers and $2.21 to $2.62 with copies. It
// knows all the lead knows and reads it from the provider's store, so it needs no start from nothing and no second look
// at the project. Nothing here makes a lead hand out more than it does by itself.

/**
 * What a lead may carry for a copy to be the cheaper hand, in tokens. From the same runs, in what a million tokens cost
 * (read from the store $0.2, written to it $5 for five minutes or $8 for an hour, made $20):
 * - A fresh helper writes about 11,000 tokens of its own start, a copy about 2,000: 9,000 × $5 = $0.045 saved at least.
 * - It needs a brief of about 1,600 tokens where a few lines do: 1,600 × $20 = $0.03. And it reads the project again,
 *   2,000 to 6,000 tokens: 2,000 × $5 = $0.01 at least. Together $0.085.
 * - Against that, every step reads all that is carried. A fresh helper carries 29,000 once it has begun, a copy what the
 *   lead has, and copies took 2 to 10 steps: (what the lead has - 29,000) × $0.2 × 10.
 * Both are equal at 29,000 + $0.085 / ($0.2 × 10) = 71,500. The leads in the runs had 35,000 to 43,000.
 */
export const CARRIES = 70_000
/** What a conversation has before anything is said in it: the briefing and the tools. */
export const STARTS = 29_000

// ───────────── the four conditions ─────────────

export interface Handing {
  /** The person's own words for this job. */
  asked: string
  /** Max or Go crazy. */
  full: boolean
  title: string
  brief: string
  role?: string
  /** A fresh helper would run the lead's provider and model. */
  same: boolean
  /** The lead named an account, a model or an effort, or lined the part up behind another. */
  picked: boolean
  /** Everybody there but the lead, by name. */
  others: string[]
  /** What the lead's conversation has, in tokens. */
  carries: number
}

/** The person wants it fast, or by several. */
const FAST = /\b(?:as (?:fast|quick(?:ly)?|soon) as (?:you can|possible|it goes)|asap|(?:in a|we(?:'re| are) in a) (?:hurry|rush)|quickest way|so schnell (?:wie|es)|schnellstm[öo]glich|[sš]to (?:br[zž]e|prije))\b/i
const SEVERAL = /\b(?:(?:several|many|more|multiple|two|three|four|five|six|a few|parallel|mehrere|vi[sš]e|nekoliko) (?:sub-?)?(?:agents?|helpers?|agenten|agenata|agenta)|use (?:sub-?)?agents|(?:several|two|three|four|all) (?:of you )?(?:at once|at the same time)|in parallel|side by side|split (?:it|this|the work|them)(?: up)?)\b/i
/** Which model or program is to do it. */
const MODEL = /\b(?:claude|opus|sonnet|haiku|fable|chatgpt|gpt|codex|astra|luna|gemini|grok)\b/i
/** Another pair of eyes is wanted, or somebody with a team of their own: neither is what a copy is. */
const OTHER = /\b(?:fresh (?:eyes?|look|view|mind)|second (?:opinion|pair of eyes)|another view|independent(?:ly)? (?:check|review|look|opinion|verif\w+)|review(?:er|s)?|(?:start|spawn|hire) (?:\w+ ){0,3}(?:agents|sub-?agents|helpers)|spawn_agent|(?:agents|team) of your own)\b/i

/** A name counts as it is written, or with an @: “the main part” is not said to somebody called Main. */
const names = (name: string, text: string): boolean => {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|[^\\p{L}\\d])${n}(?=$|[^\\p{L}\\d])`, 'u').test(text) || new RegExp(`(?:^|[^\\p{L}\\d])@${n}(?=$|[^\\p{L}\\d])`, 'iu').test(text)
}

const NUMBER: Record<string, number> = { three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100 }
const COUNTED = new RegExp(`\\b(\\d{1,3}|${Object.keys(NUMBER).join('|')})\\s+(?!(?:words?|lines?|minutes?|hours?|seconds?|days?|times|px|points?|per|percent)\\b)\\p{L}`, 'giu')
const SIZED = /(\d[\d.,]*)\s*(?:(?:to|-|–|or)\s*(\d[\d.,]*)\s*)?(words?|lines?)\b/gi
const WHOLE = /\b(?:whole|entire|full|complete|from scratch|in depth|detailed)\b/i
/** How long the report is to be says nothing about the part. */
const REPORT = /\b(?:report|reply|answer|tell me|summar\w+|final message)\b/i

/** About 1,500 words or 200 lines: below that a lead has it written before a copy is at work. Not said, not taken for large. */
export function large(text: string): boolean {
  const said = text.split(/\n|(?<=[a-z)][.;!?])\s+/i).filter((l) => !REPORT.test(l)).join('\n')
  const many = Math.max(1, ...[...said.matchAll(COUNTED)].map((m) => NUMBER[m[1].toLowerCase()] ?? Number(m[1])))
  let told = false
  for (const m of said.matchAll(SIZED)) {
    const n = Number((m[2] || m[1]).replace(/[.,](?=\d{3}\b)/g, '').replace(/[.,]+$/, ''))
    if (!n) continue
    told = true
    const line = said.slice(said.lastIndexOf('\n', m.index) + 1).split('\n')[0]
    if (n * (/\b(?:each|every|per|apiece|je|svak\w+)\b/i.test(line) ? many : 1) >= (/^w/i.test(m[3]) ? 1500 : 200)) return true
  }
  return !told && many >= 10 && WHOLE.test(said)
}

/** Why a fresh helper takes this part, as ever. Empty: a copy of the lead takes it. */
export function whyFresh(h: Handing): '' | 'nobody asked' | 'no files of its own' | 'not large' | 'carries too much' | 'somebody was named' {
  const text = `${h.title}\n${h.brief}`
  if (h.picked || MODEL.test(h.asked) || h.others.some((n) => n.length > 1 && names(n, h.asked))) return 'somebody was named'
  if (OTHER.test(`${h.role || ''}\n${text}`) || kindOf(h.title, h.brief) === 'review') return 'somebody was named'
  // Copies work in one folder: without files of its own a part could change another's.
  const files = owns(text)
  if (!files.length) return 'no files of its own'
  if (!h.full && !FAST.test(h.asked) && !SEVERAL.test(h.asked) && !(h.same && drawn(text).length)) return 'nobody asked'
  // The request says how much it is where the brief does not.
  const own = partsIn(h.asked).filter((p) => shared(filesIn(p), files).length)
  if (!large(text) && !own.some(large)) return 'not large'
  return h.carries > CARRIES ? 'carries too much' : ''
}

/** Said once, in the line that names the parts, and only for what was measured: the lead and two copies, a large part each. */
export const THREE = 'Three hands: about half the time, about a fifth more allowance.'

// ───────────── what a copy gets ─────────────

/** What a copy may use of the team's tools. The others stay on its list, or the store would not hold, and are refused. */
const OWN = new Set(['find_code', 'run', 'runs', 'browser', 'message', 'board_read', 'skill_read', 'skill_list', 'memory_search'])
const NOT_YOURS = 'Not for a copy: make your part, and say at the end what is left for the others.'

/** The lead's list, word for word, answered by the copy's own tools. */
export function partTools(lead: TeamTool[], own: TeamTool[]): TeamTool[] {
  return lead.map((t) => {
    const mine = OWN.has(t.name) ? own.find((x) => x.name === t.name) : undefined
    return { ...t, run: mine ? mine.run : async () => ({ text: NOT_YOURS, isError: true }) }
  })
}

/** The one thing a copy is told: everything else it knows already. `note`: why it is told again. */
export function partText(lead: string, task: Pick<Task, 'id' | 'title' | 'brief'>, note?: string): string {
  return `<your-part id="${task.id}">
You are a copy of ${lead}, made at this moment: what was read, planned and decided up to here is yours. ${lead} and the others make the other parts now, in the same folder. You make only this part: ${untagged(`${task.title}\n${task.brief}`)}

Start writing at once. Change no other files, hand nothing on, commit nothing. If something you build on is not there yet, write against what was agreed. Check your own files once, quickly; the whole is built, tested and looked at by ${lead}. End with at most five short lines: what stands where, and what the others must know.${note ? `\n\nNote from the app: ${untagged(note)}` : ''}
</your-part>`
}

/** Two in one file do not go together: the task at work that has a file this part names. */
export function taken(part: { title: string; brief: string }, others: Task[]): Task | undefined {
  const said = (t: { title: string; brief: string }): { files: string[]; sure: boolean } => {
    const text = `${t.title}\n${t.brief}`
    const line = drawn(text)
    return line.length ? { files: line, sure: true } : { files: owns(text), sure: false }
  }
  const mine = said(part)
  // A file only mentioned is not a file to be changed: where a part does not say which are its own, most must be the same.
  return others.find((task) => {
    const theirs = said(task)
    const n = shared(mine.files, theirs.files).length
    return !!n && ((mine.sure && theirs.sure) || n * 2 >= Math.min(mine.files.length, theirs.files.length))
  })
}

/** “Lead · 2”: a hand of the lead's, never a new name on the team. */
export function handName(lead: string, agents: readonly Account[]): string {
  const all = new Set(agents.map((a) => a.name))
  let n = 2
  while (all.has(`${lead} · ${n}`)) n++
  return `${lead} · ${n}`
}

// ───────────── when it is in ─────────────

/** What the app's own look at a page said. Undefined: not looked at since it last changed, or not sure. */
export type Looked = (file: string) => 'good' | 'bad' | undefined
const PAGE = /\.html?$/i

/**
 * What has passed on a copy's part since its last change, in words. Empty as soon as anything is red, or nothing covers it:
 * then the lead reads it as ever.
 */
export function proof(items: readonly Item[], look: Looked, cwd: string): string {
  const files = new Set<string>()
  const runs = new Map<string, { command: string; ok: boolean; old?: boolean }>()
  const changed = (): void => { for (const r of runs.values()) r.old = true }
  for (const it of items) {
    if (it.kind !== 'tool') continue
    // Something that has not ended has passed nothing.
    if (it.status === 'running') return ''
    const paths = it.status === 'done' ? pathsOf(it.name, it.input) : []
    for (const p of paths) files.add(path.resolve(cwd, p))
    if (paths.length) changed()
    const command = commandOf(it.name, it.input)
    if (!command) continue
    if (mayWrite(command)) changed()
    const what = runOf(command)
    if (!what) continue
    const summary = it.output ? runSummary(it.output) : undefined
    const ok = it.status === 'done' && runSays(command, it.output || '') !== 'bad' && runPassed(true, summary, command)
    runs.set(what, { command, ok })
  }
  const all = [...runs.values()]
  const looks = [...files].filter((f) => PAGE.test(f)).map(look)
  if (!files.size || all.some((r) => !r.ok) || looks.includes('bad')) return ''
  const green = all.filter((r) => !r.old).map((r) => `\`${r.command.length > 80 ? `${r.command.slice(0, 79)}…` : r.command}\` passed`)
  const seen = looks.length > 0 && looks.every((l) => l === 'good')
  if (!green.length && !(seen && [...files].every((f) => PAGE.test(f)))) return ''
  return [...green, ...(seen ? ['the app opened its pages at desktop and phone size and found nothing wrong'] : [])].join(', ')
}

/** With a copy's report, where something has passed. Reading its pages once more was up to a tenth of a whole job. */
export const readNot = (passed: string): string => (passed ? `\n\nPassed after its last change: ${untagged(passed)}. A copy of you wrote it, knowing all you know: do not read its files through, and open one only where a check or a report points at it.` : '')

/**
 * For whoever takes the lead over: what copies had finished stays finished. Told only that reports came in, a new lead
 * read all six pages of the booklets again (27 Dec 2026), for a quarter of what the whole job had cost until then.
 */
export function finished(tasks: { task: Task; passed: string }[]): string {
  if (!tasks.length) return ''
  const line = ({ task: t, passed }: { task: Task; passed: string }): string => { const files = drawn(`${t.title}\n${t.brief}`); return `- ${t.id} · ${t.title}${files.length ? ` · ${files.join(', ')}` : ''}${passed ? ` · passed: ${passed}` : ' · no check has passed on it yet'}` }
  return `\n\nFinished parts. A copy of the lead made each, knowing all of this:\n${tasks.map(line).join('\n')}\nTake them as made: do not make them again. Do what is still open, then build, test and look at the whole. Do not read through what has passed; open one of those files only where a check or a report points at it.`
}

/** What the lead is told when a copy did not get through. */
export const BACK = 'This part is yours again: look at what its files hold already, and make the rest yourself.'
