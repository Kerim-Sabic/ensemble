// Good next steps for a folder, and what was finished lately (9.0): the shapes, the words and the order, shared by the
// engine (src/main/next-steps.ts finds the facts), the window (components/home) and the checks (home90).
//
// Every step stands on a fact that was read from this computer: a plan with steps left, a check whose last run
// failed, a chat that a restart cut off, an answer that ended with a question, changes that wait for review, files
// never committed, commits never pushed, TODO notes written this week. Nothing is guessed and no model is asked.
// A step only opens a chat or writes a message into the box; the person sends it.
//
// Names that come from the project (a branch, a file) are shown and written only when they are plain. Anything else
// is called "a branch" or "a file": a name is the project's own word, and must not become an instruction.

import type { Item } from './types'

export type NextKind = 'resume' | 'check' | 'review' | 'asked' | 'plan' | 'unpushed' | 'uncommitted' | 'todo' | 'elsewhere'

export type NextAction =
  /** Opens the chat, on its waiting changes when `reviews`. */
  | { do: 'open'; chatId: string; label: string; reviews?: boolean }
  /** Puts `text` in the message box (of the chat, or of a new chat in the folder). Never sent by itself. */
  | { do: 'write'; chatId?: string; label: string; text: string }
  /** Goes on here with a conversation another app has: it becomes a chat, and that chat opens. */
  | { do: 'bring'; talk: string; label: string }

export interface NextStep {
  /** The kind, its subject and a mark of the fact as it stands: a step that was dismissed comes back only when the fact changed. */
  id: string
  kind: NextKind
  /** Plain words. */
  title: string
  /** What it rests on, in a few grey words: "2 of 6 steps left · yesterday". */
  evidence: string
  /** When the fact dates from. */
  at: number
  chatId?: string
  action: NextAction
  /** How sure and how useful, 0 to 100. */
  score: number
}

/** What is known about one chat of the folder. Each part is there only when it holds. */
export interface ChatFacts {
  id: string
  title: string
  updatedAt: number
  /** Someone is at work in it: nothing is suggested for it. */
  busy: boolean
  /** The app closed while its team worked, and the offer to go on was never answered. */
  recovery?: { at: number; tasks: number; agents: number }
  /** Finished changes in work copies that were never merged or dropped. */
  reviews?: { n: number; at: number }
  /** A test, build, lint or type check whose last run failed. */
  failed?: { what: string; summary?: string; at: number }
  /** A plan with steps left. `next` is the first of them. */
  plan?: { done: number; total: number; next: string; at: number }
  /** The last answer ended with a question to the person, and nothing was sent since. */
  asked?: { by: string; text: string; at: number }
}

export interface GitFacts {
  /** Branches with commits that are on no remote. `head` is the tip's short hash. */
  unpushed?: { branch: string; n: number; at: number; head: string; current: boolean }[]
  /** Files changed and never committed. `newest`: when the last of them was touched. */
  dirty?: { files: number; newest: number }
  /** TODO and FIXME notes written in the last week that are still there. */
  todos?: { n: number; files: string[]; at: number }
}

/** What a chat left behind when it last finished. */
export interface Finished {
  chatId: string
  at: number
  status: 'done' | 'interrupted' | 'error'
  /** Files written or changed for the last request. */
  files: number
  /** Each check as it last ran. */
  checks: { what: string; passed: boolean; summary?: string }[]
  /** A picture it made, when the file is still there. */
  picture?: string
}

export interface HomeFacts {
  cwd: string
  /** Nothing of anybody's is in the folder (or it cannot be read): a request about "this folder" would be about nothing. */
  empty?: boolean
  steps: NextStep[]
  done: Finished[]
  /** How long the answer took, and each part of it, in milliseconds. `git`: time waited for git, not time on the app's thread. */
  ms: number
  cost: Record<string, number>
  /** Git had not answered in time: its steps come with the next answer. */
  late?: boolean
}

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

/** A fact about a chat is worth saying for this long. Older than that, the person has moved on. */
export const CHAT_FRESH = 21 * DAY
/** Just stopped: the person knows. */
export const SETTLE = 10 * MIN
/** Files left changed for this long count as left lying; and no longer than a month. */
export const DIRTY_FROM = DAY
export const DIRTY_UNTIL = 45 * DAY
export const UNPUSHED_FROM = HOUR
export const UNPUSHED_UNTIL = 90 * DAY
export const TODO_FOR = 7 * DAY
/** How many steps a folder is given at most. */
export const NEXT_MAX = 4

/** "3 h ago", "yesterday", "5 days ago", "2 weeks ago". */
export function ago(at: number, now: number): string {
  const d = Math.max(0, now - at)
  if (d < 2 * MIN) return 'just now'
  if (d < HOUR) return `${Math.floor(d / MIN)} min ago`
  if (d < DAY) return `${Math.floor(d / HOUR)} h ago`
  const days = Math.floor(d / DAY)
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`
  return `${Math.floor(days / 30)} months ago`
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** A title, a sentence or a name from a chat, in one line and to size, without the marks that would format it. */
export function clean(s: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  const one = s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one
}

/**
 * A branch or file name that may be shown and written as it is: letters, digits and the few marks such names are
 * made of, not too long, and not something git or a shell would read as an option. Everything else is not named.
 */
export function plainName(name: string, max = 80): boolean {
  return name.length > 0 && name.length <= max && /^[A-Za-z0-9][A-Za-z0-9._/@+-]*$/.test(name) && !name.includes('..') && !name.includes('//')
}

/** The branch by name when the name is plain, otherwise "a branch". */
export const branchWords = (name: string): string => (plainName(name) ? name : 'a branch')

const quoted = (title: string): string => `“${clean(title, 60)}”`

// ───────────── facts from a transcript ─────────────

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
type Step = { text: string; done: boolean }

/**
 * The plan the lead kept in a chat, when steps of it are left: read from its plan tools, as the chat itself shows it
 * (renderer lib/derive.ts planFrom). A plan that was finished, or one from before the latest request, is no plan.
 */
export function planOf(items: Item[]): ChatFacts['plan'] {
  let list: Step[] = []
  let byId = new Map<string, Step>()
  let seq = 0
  let at = 0
  let from = 0
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind === 'user' && !it.steered && !it.queued && !it.withdrawn) {
      from = i
      break
    }
  }
  for (let i = from; i < items.length; i++) {
    const it = items[i]
    if (it.kind !== 'tool') continue
    const inp = (it.input && typeof it.input === 'object' ? it.input : {}) as Record<string, unknown>
    if ((it.name === 'TodoWrite' || it.name === 'Todo') && Array.isArray(inp.todos)) {
      list = (inp.todos as Record<string, unknown>[]).map((t) => ({ text: str(t.content), done: t.status === 'completed' })).filter((t) => t.text)
      byId = new Map()
      at = it.ts
    } else if (it.name === 'TaskCreate' && str(inp.subject)) {
      const id = /#(\d+)/.exec(it.output || '')?.[1] || String(++seq)
      const step: Step = { text: str(inp.subject), done: false }
      byId.set(id, step)
      list = [...list, step]
      at = it.ts
    } else if (it.name === 'TaskUpdate' && str(inp.taskId)) {
      const step = byId.get(str(inp.taskId))
      if (!step) continue
      if (inp.status === 'deleted') list = list.filter((x) => x !== step)
      else if (inp.status) step.done = inp.status === 'completed'
      at = it.ts
    }
  }
  const left = list.filter((s) => !s.done)
  if (list.length < 2 || !left.length) return undefined
  return { done: list.length - left.length, total: list.length, next: clean(left[0].text, 80), at }
}

/** Rhetorical endings that ask for nothing: "Anything else?" is an offer, not a question about the work. */
const OFFER = /^(?:anything else|is there anything else|what(?:'s| is) next|shall i (?:continue|go on)|want me to (?:continue|go on|keep going)|ready when you are|sound good|make sense|does (?:that|this) (?:work|make sense|sound good|help))\b/i

/**
 * The question a chat's last answer ended with, when the person has not written since: the reply finished by
 * itself, its last sentence asks something, and it is a question about the work rather than a closing offer.
 */
export function askedOf(items: Item[], by: string): ChatFacts['asked'] {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind === 'turn') {
      if (it.status !== 'done') return undefined
      continue
    }
    if (it.kind === 'user') return undefined
    // Something still open in the chat is asked there, and the list of what waits already has it.
    if (it.kind === 'permission' || it.kind === 'question') return undefined
    if (it.kind !== 'assistant') continue
    const lines = it.text.split('\n').map((l) => l.trim()).filter(Boolean)
    const last = lines[lines.length - 1] || ''
    if (!last.endsWith('?')) return undefined
    const plain = last.replace(/[*_`#>]+/g, '').replace(/^[-•\d.)\s]+/, '').trim()
    const sentence = (plain.match(/[^.!?]*\?$/)?.[0] || plain).trim()
    if (sentence.length < 12 || OFFER.test(sentence)) return undefined
    return { by, text: clean(sentence, 110), at: it.ts }
  }
  return undefined
}

// ───────────── the steps ─────────────

const BASE: Record<NextKind, number> = { resume: 96, check: 90, review: 84, asked: 78, plan: 72, unpushed: 56, uncommitted: 50, todo: 38, elsewhere: 66 }

/** The older a fact, the less it is worth: nothing lost in the first day, up to a third by the end of its time. */
const aged = (kind: NextKind, at: number, now: number, span: number): number => {
  const part = Math.min(1, Math.max(0, now - at - DAY) / Math.max(1, span - DAY))
  return Math.round(BASE[kind] * (1 - part / 3))
}

/** What a chat's facts come to: the one step most worth taking in it, or none. */
export function chatStep(f: ChatFacts, now: number): NextStep | null {
  if (f.busy) return null
  const name = quoted(f.title)
  if (f.recovery && now - f.recovery.at < CHAT_FRESH) {
    const what = [f.recovery.agents ? count(f.recovery.agents, 'agent') : '', f.recovery.tasks ? count(f.recovery.tasks, 'task') : ''].filter(Boolean).join(' and ')
    return {
      id: `resume:${f.id}:${f.recovery.at}`, kind: 'resume', chatId: f.id, at: f.recovery.at,
      title: `Pick up ${name} where it was cut off`,
      evidence: `Ensemble closed while ${what || 'the team'} ${f.recovery.agents + f.recovery.tasks === 1 ? 'was' : 'were'} at work · ${ago(f.recovery.at, now)}`,
      action: { do: 'open', chatId: f.id, label: 'Open' },
      score: aged('resume', f.recovery.at, now, CHAT_FRESH),
    }
  }
  if (f.failed && now - f.failed.at < CHAT_FRESH && now - f.failed.at >= SETTLE) {
    const what = f.failed.what === 'Tests' ? 'The tests' : f.failed.what === 'Build' ? 'The build' : f.failed.what === 'Lint' ? 'The lint check' : f.failed.what === 'Type check' ? 'The type check' : 'A check'
    const how = f.failed.summary ? clean(f.failed.summary, 48) : 'the last run failed'
    return {
      id: `check:${f.id}:${f.failed.at}`, kind: 'check', chatId: f.id, at: f.failed.at,
      title: `${what} still ${what === 'The tests' ? 'fail' : 'fails'} in ${name}`,
      evidence: `${how} · never passed since · ${ago(f.failed.at, now)}`,
      action: {
        do: 'write', chatId: f.id, label: 'Ask for a fix',
        text: `${what} failed the last time ${what === 'The tests' ? 'they' : 'it'} ran here, and nothing has passed since. Run ${what === 'The tests' ? 'them' : 'it'} again, find the cause of each failure, fix it, and show me the run that passes.`,
      },
      score: aged('check', f.failed.at, now, CHAT_FRESH),
    }
  }
  if (f.reviews && f.reviews.n > 0 && now - f.reviews.at < 2 * CHAT_FRESH) {
    return {
      id: `review:${f.id}:${f.reviews.n}:${f.reviews.at}`, kind: 'review', chatId: f.id, at: f.reviews.at,
      title: `Look at ${f.reviews.n === 1 ? 'the change' : `the ${f.reviews.n} changes`} from ${name}`,
      evidence: `${f.reviews.n === 1 ? 'finished and never merged' : 'finished, none merged'} · ${ago(f.reviews.at, now)}`,
      action: { do: 'open', chatId: f.id, label: 'Review', reviews: true },
      score: aged('review', f.reviews.at, now, 2 * CHAT_FRESH),
    }
  }
  if (f.asked && now - f.asked.at < CHAT_FRESH && now - f.asked.at >= SETTLE) {
    return {
      id: `asked:${f.id}:${f.asked.at}`, kind: 'asked', chatId: f.id, at: f.asked.at,
      title: `${clean(f.asked.by, 24)} asked you something in ${name}`,
      evidence: `“${f.asked.text}” · ${ago(f.asked.at, now)}`,
      action: { do: 'open', chatId: f.id, label: 'Answer' },
      score: aged('asked', f.asked.at, now, CHAT_FRESH),
    }
  }
  if (f.plan && now - f.plan.at < CHAT_FRESH && now - f.plan.at >= SETTLE) {
    const left = f.plan.total - f.plan.done
    return {
      id: `plan:${f.id}:${f.plan.done}/${f.plan.total}`, kind: 'plan', chatId: f.id, at: f.plan.at,
      title: `Finish the plan in ${name}`,
      evidence: `${left} of ${count(f.plan.total, 'step')} left · ${ago(f.plan.at, now)}`,
      action: {
        do: 'write', chatId: f.id, label: 'Carry on',
        text: `Carry on with the plan: ${left} of its ${f.plan.total} steps ${left === 1 ? 'is' : 'are'} left. Take the next one, check each step as you finish it, and tell me if anything in the plan no longer fits.`,
      },
      score: aged('plan', f.plan.at, now, CHAT_FRESH),
    }
  }
  return null
}

/** What the folder's own state comes to: at most one step for each kind of thing left lying. */
export function gitSteps(g: GitFacts, now: number, busy: boolean): NextStep[] {
  const out: NextStep[] = []
  const lead = g.unpushed?.filter((b) => b.n > 0 && now - b.at >= UNPUSHED_FROM && now - b.at < UNPUSHED_UNTIL).sort((a, b) => Number(b.current) - Number(a.current) || b.at - a.at)[0]
  if (lead) {
    const named = plainName(lead.branch)
    out.push({
      id: `unpushed:${named ? lead.branch : '?'}:${lead.head}`, kind: 'unpushed', at: lead.at,
      title: `${count(lead.n, 'commit')} on ${named ? lead.branch : 'a branch'} ${lead.n === 1 ? 'was' : 'were'} never pushed`,
      evidence: `last commit ${ago(lead.at, now)}${lead.current ? '' : ' · not the branch that is out'}`,
      action: {
        do: 'write', label: 'Ask about them',
        text: `${named ? `The branch ${lead.branch}` : 'A branch of this project'} has ${count(lead.n, 'commit')} that ${lead.n === 1 ? 'was' : 'were'} never pushed. Show me what ${lead.n === 1 ? 'it changes' : 'they change'} and whether ${lead.n === 1 ? 'it is' : 'they are'} ready. Push nothing until I say so.`,
      },
      score: aged('unpushed', lead.at, now, UNPUSHED_UNTIL) + (lead.current ? 4 : 0),
    })
  }
  // While someone works in the folder, its changed files are that work.
  if (g.dirty && !busy && g.dirty.files > 0 && now - g.dirty.newest >= DIRTY_FROM && now - g.dirty.newest < DIRTY_UNTIL) {
    out.push({
      id: `uncommitted:${g.dirty.files}:${Math.floor(g.dirty.newest / DAY)}`, kind: 'uncommitted', at: g.dirty.newest,
      title: `${count(g.dirty.files, 'changed file')} ${g.dirty.files === 1 ? 'was' : 'were'} never committed`,
      evidence: `last touched ${ago(g.dirty.newest, now)}`,
      action: {
        do: 'write', label: 'Ask about them',
        text: `This folder has ${count(g.dirty.files, 'changed file')} that ${g.dirty.files === 1 ? 'was' : 'were'} never committed, last touched ${ago(g.dirty.newest, now)}. Tell me what the changes are, whether they are finished, and whether they belong in one commit or several. Commit nothing until I say so.`,
      },
      score: aged('uncommitted', g.dirty.newest, now, DIRTY_UNTIL),
    })
  }
  if (g.todos && g.todos.n > 0 && now - g.todos.at < TODO_FOR) {
    const files = g.todos.files.filter((f) => plainName(f, 120))
    const base = (f: string): string => f.slice(f.lastIndexOf('/') + 1)
    const shown = files.slice(0, 2).map(base).join(', ')
    const more = g.todos.files.length - Math.min(2, files.length)
    out.push({
      id: `todo:${g.todos.n}:${Math.floor(g.todos.at / DAY)}`, kind: 'todo', at: g.todos.at,
      title: `${count(g.todos.n, 'TODO note')} ${g.todos.n === 1 ? 'was' : 'were'} written this week`,
      evidence: `${[shown, more > 0 ? `${shown ? 'and ' : ''}${count(more, shown ? 'more file' : 'file')}` : ''].filter(Boolean).join(' ') || count(g.todos.files.length, 'file')} · newest ${ago(g.todos.at, now)}`,
      action: {
        do: 'write', label: 'Go through them',
        text: `${count(g.todos.n, 'TODO or FIXME note')} ${g.todos.n === 1 ? 'was' : 'were'} written in this folder in the last week${files.length ? `, in ${files.slice(0, 6).join(', ')}${g.todos.files.length > 6 ? ' and others' : ''}` : ''}. Go through them: do the ones that are quick and safe, and give me a short list of the rest with what each needs from me.`,
      },
      score: aged('todo', g.todos.at, now, TODO_FOR),
    })
  }
  return out
}

/**
 * The folder's steps, best first: one for a chat at most, none that was dismissed as it stands, never more than
 * `max`. An empty list is an answer: nothing here is worth the person's time right now.
 */
/** A conversation another app on this computer had in this folder (src/main/elsewhere.ts). */
export interface BeganElsewhere { id: string; title: string; app: string; at: number }

function elsewhereSteps(list: BeganElsewhere[], now: number): NextStep[] {
  return list.filter((t) => now - t.at < CHAT_FRESH).map((t) => ({
    id: `elsewhere:${t.id}:${Math.floor(t.at / DAY)}`, kind: 'elsewhere', at: t.at,
    title: `Go on with “${t.title.length > 70 ? `${t.title.slice(0, 69)}…` : t.title}”`,
    evidence: `Begun in ${t.app} · ${ago(t.at, now)}`,
    action: { do: 'bring', talk: t.id, label: 'Go on here' },
    score: aged('elsewhere', t.at, now, CHAT_FRESH),
  }))
}

export function rankSteps(chats: ChatFacts[], git: GitFacts | null, now: number, dismissed: ReadonlySet<string> = new Set(), max = NEXT_MAX, elsewhere: BeganElsewhere[] = []): NextStep[] {
  const steps: NextStep[] = elsewhereSteps(elsewhere, now)
  for (const f of chats) {
    const s = chatStep(f, now)
    if (s) steps.push(s)
  }
  if (git) steps.push(...gitSteps(git, now, chats.some((c) => c.busy)))
  return steps
    .filter((s) => !dismissed.has(s.id))
    .sort((a, b) => b.score - a.score || b.at - a.at || a.id.localeCompare(b.id))
    .slice(0, max)
}

// ───────────── what is remembered as dismissed ─────────────

export interface Dismissed { [id: string]: number }
export const DISMISSED_MAX = 400
export const DISMISSED_FOR = 120 * DAY

/** The list with one more, the oldest dropped: it never grows past a few hundred. */
export function dismiss(list: Dismissed, id: string, now: number): Dismissed {
  const kept = Object.entries({ ...list, [id.slice(0, 300)]: now }).filter(([, at]) => now - at < DISMISSED_FOR).sort((a, b) => b[1] - a[1]).slice(0, DISMISSED_MAX)
  return Object.fromEntries(kept)
}

/** What a file on disk holds, as a list: anything that is not an id with a time is left out. */
export function readDismissed(v: unknown): Dismissed {
  const out: Dismissed = {}
  const d = v && typeof v === 'object' && !Array.isArray(v) ? (v as { dismissed?: unknown }).dismissed : null
  if (!d || typeof d !== 'object' || Array.isArray(d)) return out
  for (const [id, at] of Object.entries(d as Record<string, unknown>)) if (typeof at === 'number' && Number.isFinite(at) && id.length <= 300) out[id] = at
  return out
}

// ───────────── what a finished chat came to ─────────────

/** "4 files changed, 87 tests passed": only what the record shows. Empty when it shows nothing. */
export function finishedLine(f: Pick<Finished, 'files' | 'checks' | 'status'>): string {
  const parts: string[] = []
  if (f.files > 0) parts.push(`${count(f.files, 'file')} changed`)
  for (const c of f.checks.slice(0, 2)) {
    const what = c.what === 'Tests' ? 'tests' : c.what === 'Build' ? 'build' : c.what === 'Lint' ? 'lint' : c.what === 'Type check' ? 'types' : 'checks'
    const n = c.summary ? /(\d+)\s+(?:tests?\s+)?(?:passed|passing)\b/i.exec(c.summary)?.[1] : undefined
    const bad = c.summary ? /(\d+)\s+(?:failed|failing)\b/i.exec(c.summary)?.[1] : undefined
    if (c.passed) parts.push(what === 'tests' && n ? `${n} tests passed` : `${what} passed`)
    else parts.push(what === 'tests' && bad && Number(bad) ? `${bad} tests failed` : `${what} failed`)
  }
  if (f.status === 'interrupted') parts.push('stopped early')
  if (f.status === 'error') parts.push('ended with an error')
  return parts.join(', ')
}
