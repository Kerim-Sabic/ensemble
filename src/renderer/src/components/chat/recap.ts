// What an agent has got done in its current run, as a few plain past-tense lines (the work recap in the
// transcript). Pure, so scripts/checks/progress65.ts can check it.
//
// It reads only what the transcript already holds: which tool was used and whether it finished or failed,
// the state of the tasks handed out, what is waiting for the person. A command can contribute a fixed
// category, never the text itself, its output or the agent's thoughts. No network or model call. Nothing here is a
// guess at how far along the work is: a count is a count of finished steps, and a step that failed is
// never counted as one that got done.

import type { Item, TaskStatus } from '../../../../shared/types'
import { describeTool, HIDDEN_TEAM_TOOLS, isHandsTool, type ToolIcon } from '../../../../shared/tools'
import { autoTurn, type Block } from './blocks'

export type Tone = 'win' | 'info' | 'bad' | 'warn'

export type FactKind =
  | 'read' | 'search' | 'edit' | 'write' | 'run' | 'web' | 'browser' | 'computer' | 'image'
  | 'plan' | 'team' | 'note' | 'helper' | 'tool' | 'task' | 'spawn' | 'ask' | 'message' | 'social'

/** One thing that happened, with only what is safe to show. */
export interface Fact {
  /** The transcript row it came from, so a line can jump to it. */
  id: string
  kind: FactKind
  status: 'running' | 'done' | 'error'
  /** A file name (never a path or a command), a task title or an agent's name. */
  target?: string
  /** Which file a read was of, only to count distinct files. Never shown. */
  of?: string
  purpose?: string
  /** The account it concerns: who a task went to, who was asked. */
  agent?: string
  task?: string
}

export interface Need {
  id: string
  kind: 'approval' | 'question' | 'signin'
}

export type RunState = 'active' | 'done' | 'stopped' | 'error' | 'open'

/** One stretch of work between two messages, ready to be shown. */
export interface Recap {
  /** Stable while the run goes on. */
  key: string
  /** The block it is drawn after: the latest work of the run. */
  after: string
  facts: Fact[]
  needs: Need[]
  /** Rows of error notices inside the run. */
  problems: string[]
  state: RunState
  durationMs?: number
  /** Accounts the facts mention, so the view knows whose names to look up. */
  agents: string[]
}

export interface RecapBlock {
  type: 'recap'
  key: string
  recap: Recap
}
export type ViewBlock = Block | RecapBlock

// ───────────── what a file is called, without giving away more than its name ─────────────

const SENSITIVE = /(^\.env|\.npmrc$|\.netrc$|^id_(rsa|ed25519|ecdsa|dsa)|\.(pem|key|p12|pfx|kdbx)$|secret|token|passw|credential)/i

/** The last part of a path. A file that is likely to hold a secret is not named at all. */
export function safeName(path: unknown): string | undefined {
  if (typeof path !== 'string') return undefined
  const name = path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''
  if (!name) return undefined
  if (SENSITIVE.test(name)) return 'a private file'
  return name.length > 48 ? name.slice(0, 47) + '…' : name
}

/** Text someone typed (a task title) cleaned to one short line. */
const oneLine = (s: unknown, max = 80): string => {
  const t = typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : ''
  return t.length > max ? t.slice(0, max - 1) + '…' : t
}

// ───────────── one row of the transcript → one fact ─────────────

const TOOL_KIND: Record<ToolIcon, FactKind> = {
  read: 'read', edit: 'edit', write: 'write', terminal: 'run', search: 'search', web: 'web', agent: 'helper', todo: 'plan',
  team: 'team', memory: 'note', note: 'note', image: 'image', plug: 'tool', skill: 'tool', screen: 'computer', tool: 'tool',
}

type Of<K extends Item['kind']> = Extract<Item, { kind: K }>

// Rows are replaced, never changed in place, so a fact is worked out once per row.
const cache = new WeakMap<object, Fact | null>()

/** Only recognise an executable and the opening words of a familiar command.
 * No arguments, user-defined labels, results or claims of passing a check. */
function commandPurpose(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  const prefix = value.slice(0, 128).trimStart()
  if (/^(?:(?:pnpm|yarn|npm|bun)\s+(?:run\s+)?(?:test|vitest)|npx\s+(?:vitest|jest|playwright\s+test)|(?:cargo|go|dotnet)\s+test|(?:python(?:3)?\s+-m\s+)?pytest|node\s+--test)(?:\s|$)/i.test(prefix)) return 'Tests'
  if (/^(?:pnpm|yarn|npm|bun)\s+(?:run\s+)?typecheck(?:\s|$)/i.test(prefix)) return 'Type check'
  if (/^(?:(?:pnpm|yarn|npm|bun)\s+(?:run\s+)?|(?:cargo|go|dotnet)\s+)build(?:\s|$)/i.test(prefix)) return 'Build'
  if (/^(?:pnpm|yarn|npm|bun)\s+(?:run\s+)?lint(?:\s|$)/i.test(prefix)) return 'Lint'
  if (/^git\s+(?:status|diff|show|log)(?:\s|$)/i.test(prefix)) return 'Git inspection'
}

export function factOf(it: Item): Fact | null {
  const hit = cache.get(it)
  if (hit !== undefined) return hit
  const f = make(it)
  cache.set(it, f)
  return f
}

function make(it: Item): Fact | null {
  switch (it.kind) {
    case 'tool': {
      // A step of another step is counted in its parent. These have cards of their own.
      if (it.parentId || HIDDEN_TEAM_TOOLS.has(it.name) || isHandsTool(it.name)) return null
      const input = it.input && typeof it.input === 'object' ? (it.input as Record<string, unknown>) : {}
      const icon = describeTool(it.name, input).icon
      const kind = it.name.startsWith('mcp__team__social_') ? 'social' : it.name === 'FileChange' ? 'edit' : TOOL_KIND[icon]
      // The picture itself is shown as a row of its own; counting the call too would count it twice.
      if (kind === 'image' && it.status !== 'error') return null
      // Declining a social request is the person's decision, not a failure (src/main/social.ts says so in its result).
      const declined = kind === 'social' && it.status === 'error' && typeof it.output === 'string' && /person declined or the review expired/i.test(it.output)
      const f: Fact = { id: it.id, kind, status: declined ? 'done' : it.status }
      if (kind === 'run') {
        const purpose = commandPurpose(input.command)
        if (purpose) f.purpose = purpose
      }
      // Only a file's name. Commands, queries, addresses and notes' names stay out.
      if (kind === 'edit' || kind === 'write') {
        const target = safeName(input.file_path ?? input.path ?? input.notebook_path)
        if (target) f.target = target
      }
      if (kind === 'read') {
        const path = input.file_path ?? input.path ?? input.notebook_path
        if (typeof path === 'string' && path) f.of = path.split('\\').join('/').toLowerCase()
      }
      return f
    }
    case 'screen':
      return { id: it.id, kind: it.surface === 'desktop' ? 'computer' : 'browser', status: it.status }
    case 'image':
      return { id: it.id, kind: 'image', status: 'done' }
    case 'delegate':
      return { id: it.id, kind: 'task', status: 'running', target: oneLine(it.title), agent: it.to, task: it.taskId }
    case 'spawn':
      return { id: it.id, kind: 'spawn', status: 'done', target: oneLine(it.name, 40), agent: it.agentId }
    case 'ask':
      return { id: it.id, kind: 'ask', status: it.status === 'waiting' ? 'running' : it.status === 'answered' ? 'done' : 'error', agent: it.to }
    case 'outgoing':
      return { id: it.id, kind: 'message', status: 'done', agent: it.to }
    default:
      return null
  }
}

// ───────────── the blocks of a transcript → runs of work ─────────────

/** A run shows up once it has some weight: a few finished steps, or a task handed out. A short answer gets no row. */
export const MIN_STEPS = 4
const worth = (facts: Fact[]): boolean => facts.some((f) => f.kind === 'task' || f.kind === 'spawn') || facts.filter((f) => f.status !== 'running').length >= MIN_STEPS

const stateOf = (s: Of<'turn'>['status']): RunState => (s === 'done' ? 'done' : s === 'interrupted' ? 'stopped' : 'error')

/**
 * A message that starts something new, not one that only joins the run (steering) or is waiting in line.
 * A teammate's report does not start one: it arrives in the middle of a run or after the turn row that ended the last.
 */
const starts = (it: Item): boolean =>
  it.kind === 'user' ? !it.steered && !it.queued && !it.withdrawn && !it.inputOnly : autoTurn(it)

/**
 * The runs of work in a transcript's blocks: those between one message and the next, closed by the
 * turn row when the run is over. `busy` says the agent is still working, which only the last run can be.
 */
export function recapsOf(blocks: Block[], busy: boolean): Recap[] {
  const out: Recap[] = []
  let facts: Fact[] = []
  let needs: Need[] = []
  let problems: string[] = []
  let first = ''
  let after = ''
  const reset = (): void => {
    facts = []
    needs = []
    problems = []
    first = ''
    after = ''
  }
  const flush = (state: RunState, durationMs?: number): void => {
    if (worth(facts)) {
      const agents = [...new Set(facts.flatMap((f) => (f.agent ? [f.agent] : [])))].slice(0, 40)
      out.push({ key: `recap-${first}`, after, facts, needs, problems, state, durationMs, agents })
    }
    reset()
  }
  const take = (b: Block, f: Fact | null): void => {
    if (!f) return
    if (!first) first = b.key
    after = b.key
    facts.push(f)
  }
  for (const b of blocks) {
    switch (b.type) {
      case 'label':
      case 'screen': // its steps are in the activity block drawn with it
        break
      case 'activity':
        for (const it of b.items) take(b, factOf(it))
        break
      case 'delegates':
      case 'spawns':
        for (const it of b.items) take(b, factOf(it))
        break
      case 'item': {
        const it = b.item
        if (starts(it)) {
          flush('open')
          break
        }
        switch (it.kind) {
          case 'turn':
            flush(stateOf(it.status), it.durationMs)
            break
          case 'ask':
          case 'outgoing':
          case 'image':
            take(b, factOf(it))
            break
          case 'permission':
            if (it.status === 'pending') needs.push({ id: it.id, kind: 'approval' })
            break
          case 'question':
            if (it.status === 'pending') needs.push({ id: it.id, kind: 'question' })
            break
          case 'signin':
            if (it.status === 'pending') needs.push({ id: it.id, kind: 'signin' })
            break
          case 'notice':
            if (it.level === 'error') problems.push(it.id)
            break
        }
        break
      }
    }
  }
  flush(busy ? 'active' : 'open')
  return out
}

const sameList = <T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): boolean => a.length === b.length && a.every((x, i) => eq(x, b[i]))

/** The run drawn last time when nothing in it changed, so its row is not drawn again. */
export function sameRecap(a: Recap, b: Recap): boolean {
  return (
    a.key === b.key && a.after === b.after && a.state === b.state && a.durationMs === b.durationMs &&
    sameList(a.facts, b.facts, (x, y) => x === y) &&
    sameList(a.needs, b.needs, (x, y) => x.id === y.id && x.kind === y.kind) &&
    sameList(a.problems, b.problems, (x, y) => x === y)
  )
}

/**
 * The blocks with a recap placed after the latest work of each run. Blocks and unchanged recaps
 * keep their identity, so only what changed is drawn again. `prev` is what this returned last time.
 */
export function withRecaps(blocks: Block[], busy: boolean, prev: Map<string, RecapBlock>): { blocks: ViewBlock[]; kept: Map<string, RecapBlock> } {
  const found = recapsOf(blocks, busy)
  if (!found.length) return { blocks, kept: new Map() }
  const kept = new Map<string, RecapBlock>()
  const at = new Map<string, RecapBlock[]>()
  for (const r of found) {
    const old = prev.get(r.key)
    const block: RecapBlock = old && sameRecap(old.recap, r) ? old : { type: 'recap', key: r.key, recap: r }
    kept.set(r.key, block)
    const list = at.get(r.after)
    if (list) list.push(block)
    else at.set(r.after, [block])
  }
  const out: ViewBlock[] = []
  for (const b of blocks) {
    out.push(b)
    const more = at.get(b.key)
    if (more) out.push(...more)
  }
  return { blocks: out, kept }
}

/** How tall a recap probably is before it has been drawn. */
export const recapGuess = (b: RecapBlock): number => (b.recap.state === 'active' ? 132 : 44)

// ───────────── a run → what is shown ─────────────

export type Jump = { item: string } | { agent: string }

export interface SubLine {
  text: string
  jump?: Jump
}

export interface Line {
  key: string
  tone: Tone
  kind: FactKind | 'failed' | 'paused' | 'cancelled'
  text: string
  detail?: string
  jump?: Jump
  sub?: SubLine[]
  /** Where in the run it last happened: lines are in this order. */
  at: number
}

export interface View {
  active: boolean
  tone: 'work' | 'ok' | 'warn' | 'bad' | 'muted'
  title: string
  /** Steps that finished. Never includes one that failed. */
  steps: number
  failed: number
  tasks: { done: number; total: number }
  lines: Line[]
  now?: { text: string; jump?: Jump }
  needs: { text: string; jump: Jump }[]
  durationMs?: number
}

export interface TaskInfo {
  status: TaskStatus
  title?: string
  parentTaskId?: string
  to?: string
  holding?: boolean
}

const n1 = (n: number, one: string, many: string): string => (n === 1 ? one : many.replace('#', String(n)))
const lower = (s: string): string => s[0].toLowerCase() + s.slice(1)

interface Group {
  kind: FactKind
  n: number
  at: number
  last: string
  targets: Set<string>
  agents: Set<string>
  files: Set<string>
  writes: number
}

/** How a group of like steps reads, in the past tense. */
function wording(g: Group, nameOf: (id: string) => string): { text: string; detail?: string } {
  const names = [...g.agents].map(nameOf)
  switch (g.kind) {
    // The same file read twice is one file.
    case 'read': return { text: n1(g.files.size || g.n, 'Read a file', 'Read # files') }
    case 'search': return { text: n1(g.n, 'Searched the project', 'Searched # times') }
    case 'social': return { text: n1(g.n, 'Checked a social connection', 'Processed # social requests') }
    case 'edit':
    case 'write': {
      const verb = g.writes === g.n ? 'Wrote' : 'Edited'
      const files = [...g.targets]
      if (!files.length) return { text: n1(g.n, 'Changed a file', 'Changed # files') }
      if (files.length === 1) return { text: `${verb} ${files[0]}` }
      if (files.length === 2) return { text: `${verb} ${files[0]} and ${files[1]}` }
      return { text: `${verb} ${files.length} files`, detail: files.slice(0, 3).join(', ') + (files.length > 3 ? '…' : '') }
    }
    case 'run': return { text: n1(g.n, 'Ran a command', 'Ran # commands'), detail: [...g.targets].join(', ') || undefined }
    case 'web': return { text: n1(g.n, 'Looked something up', 'Looked up # things') }
    case 'browser': return { text: n1(g.n, 'Used the browser', 'Took # steps in the browser') }
    case 'computer': return { text: n1(g.n, 'Used the computer', 'Took # steps on the computer') }
    case 'image': return { text: n1(g.n, 'Made an image or clip', 'Made # images or clips') }
    case 'plan': return { text: 'Updated the plan' }
    case 'team': return { text: 'Checked on the team' }
    case 'note': return { text: n1(g.n, 'Looked through the notes', 'Looked through the notes # times') }
    case 'helper': return { text: n1(g.n, 'Ran a helper', 'Ran # helpers') }
    case 'tool': return { text: n1(g.n, 'Used a tool', 'Used # tools') }
    case 'spawn': {
      const t = [...g.targets]
      return { text: t.length === 1 ? `Started ${t[0]}` : t.length === 2 ? `Started ${t[0]} and ${t[1]}` : `Started ${g.n} agents` }
    }
    case 'ask': return { text: names.length === 1 ? `Asked ${names[0]}` : `Asked ${g.n} teammates` }
    case 'message': return { text: names.length === 1 ? `Messaged ${names[0]}` : `Messaged ${g.n} teammates` }
    default: return { text: n1(g.n, 'Did a step', 'Did # steps') }
  }
}

/** The noun of a step that failed, for "An edit failed". */
const NOUN: Partial<Record<FactKind, string>> = {
  edit: 'An edit', write: 'A file write', read: 'A read', run: 'A command', web: 'A lookup', search: 'A search',
  browser: 'A browser step', computer: 'A computer step', image: 'An image', ask: 'A question to a teammate', helper: 'A helper',
}

const DOING: Partial<Record<FactKind, string>> = {
  read: 'Reading a file', search: 'Searching the project', run: 'Running a command', web: 'Looking something up', browser: 'Using the browser',
  computer: 'Using the computer', image: 'Making an image', plan: 'Updating the plan', team: 'Checking on the team', note: 'Looking through the notes',
  helper: 'Running a helper', tool: 'Using a tool', ask: 'Waiting for a teammate', message: 'Messaging a teammate',
}

/** Steps counted but not listed one by one. */
const LOW: FactKind[] = ['plan', 'team', 'tool', 'message']

/** Which groups the one-line summary names first. */
const ORDER: FactKind[] = ['task', 'edit', 'write', 'image', 'spawn', 'ask', 'run', 'social', 'read', 'search', 'web', 'browser', 'computer', 'note', 'plan', 'helper', 'tool', 'team', 'message']

const NEED_TEXT: Record<Need['kind'], [one: string, many: string]> = {
  approval: ['Waiting for your approval', '# approvals are waiting for you'],
  question: ['Has a question for you', '# questions are waiting for you'],
  signin: ['Needs you to sign in', '# sign-ins are waiting for you'],
}

/**
 * What to show for a run. `tasks` is the live state of the chat's tasks; a task it does not know yet
 * counts as handed out and waiting. `nameOf` turns an account into its name.
 */
export function present(recap: Recap, tasks: ReadonlyMap<string, TaskInfo> | undefined, nameOf: (id: string) => string): View {
  const working = recap.state === 'active'
  const groups = new Map<FactKind, Group>()
  const running: Fact[] = []
  const failures: { n: number; first: string; at: number; kinds: Set<FactKind> } = { n: 0, first: '', at: 0, kinds: new Set() }
  const entries: { fact: Fact; at: number; status: TaskStatus; title: string }[] = []
  const seen = new Set<string>()
  let steps = 0

  recap.facts.forEach((f, at) => {
    if (f.kind === 'task') {
      if (f.task && seen.has(f.task)) return
      if (f.task) seen.add(f.task)
      const info = f.task ? tasks?.get(f.task) : undefined
      entries.push({ fact: info?.to ? { ...f, agent: info.to } : f, at, status: info?.status ?? 'queued', title: oneLine(info?.title || f.target || 'a task') })
      return
    }
    if (f.status === 'running') {
      running.push(f)
      return
    }
    if (f.status === 'error') {
      if (!failures.n) failures.first = f.id
      failures.n++
      failures.at = at
      failures.kinds.add(f.kind)
      return
    }
    steps++
    const kind: FactKind = f.kind === 'write' ? 'write' : f.kind
    let g = groups.get(kind)
    if (!g) groups.set(kind, (g = { kind, n: 0, at, last: f.id, targets: new Set(), agents: new Set(), files: new Set(), writes: 0 }))
    g.n++
    g.at = at
    g.last = f.id
    if (f.target) g.targets.add(f.target)
    if (f.purpose) g.targets.add(f.purpose)
    if (f.agent) g.agents.add(f.agent)
    if (f.of) g.files.add(f.of)
    if (f.kind === 'write') g.writes++
  })

  // A helper's assignments appear in its own transcript. Include only descendants
  // of this run's tasks, never unrelated earlier work by the same teammate.
  if (tasks && entries.length) {
    const children = new Map<string, string[]>()
    for (const [id, t] of tasks) {
      if (!t.parentTaskId) continue
      const list = children.get(t.parentTaskId) || []
      list.push(id)
      children.set(t.parentTaskId, list)
    }
    for (const e of entries) {
      for (const id of children.get(e.fact.task || '') || []) {
        if (seen.has(id)) continue
        seen.add(id)
        const child = tasks.get(id)!
        const fact = { ...e.fact, task: id, agent: child.to }
        entries.push({ fact, at: e.at, status: child.status, title: oneLine(child.title || 'a subtask') })
      }
    }
  }

  // Edits and new files read as one thing: what changed.
  const write = groups.get('write')
  const edit = groups.get('edit')
  if (write && edit) {
    edit.n += write.n
    edit.writes = write.n
    write.targets.forEach((t) => edit.targets.add(t))
    if (write.at > edit.at) edit.last = write.last
    edit.at = Math.max(edit.at, write.at)
    groups.delete('write')
  }

  // Bookkeeping (the plan, checking on the team, small tools) is counted but not told one by one.
  const lines: Line[] = []
  let other: { n: number; at: number; last: string } | undefined
  const details: string[] = []
  for (const kind of LOW) {
    const g = groups.get(kind)
    if (!g) continue
    details.push(wording(g, nameOf).text)
    if (!other) other = { n: g.n, at: g.at, last: g.last }
    else {
      if (g.at > other.at) Object.assign(other, { at: g.at, last: g.last })
      other.n += g.n
    }
    groups.delete(kind)
  }
  for (const g of groups.values()) {
    const w = wording(g, nameOf)
    lines.push({ key: g.kind, tone: g.kind === 'edit' || g.kind === 'write' || g.kind === 'image' ? 'win' : 'info', kind: g.kind, text: w.text, detail: w.detail, jump: { item: g.last }, at: g.at })
  }
  if (other) lines.push({
    key: 'other', tone: 'info', kind: 'tool', text: details.length === 1 ? details[0] : `${other.n} other steps`,
    detail: details.length > 1 ? details.join(' · ') : undefined, jump: { item: other.last }, at: other.at,
  })

  // Tasks handed out: each by how it ended. A few are named; many become one line with the names below it.
  const byStatus = (s: TaskStatus): typeof entries => entries.filter((e) => e.status === s)
  const spec: [TaskStatus, Tone, Line['kind'], (title: string) => string, (n: number) => string][] = [
    ['done', 'win', 'task', (t) => `Finished ${t}`, (n) => `Finished ${n} tasks`],
    ['failed', 'bad', 'failed', (t) => `${t} failed`, (n) => `${n} tasks failed`],
    ['cancelled', 'info', 'cancelled', (t) => `Cancelled ${t}`, (n) => `Cancelled ${n} tasks`],
    ['interrupted', 'warn', 'paused', (t) => `${t} paused`, (n) => `${n} tasks paused`],
  ]
  let finished = 0
  let failedTasks = 0
  for (const [status, tone, kind, one, many] of spec) {
    const list = byStatus(status)
    if (status === 'done') finished = list.length
    if (status === 'failed') failedTasks = list.length
    if (!list.length) continue
    const jump = (e: (typeof entries)[number]): Jump | undefined => (e.fact.agent ? { agent: e.fact.agent } : { item: e.fact.id })
    if (list.length <= 2) {
      for (const e of list) lines.push({ key: `task-${e.fact.task || e.fact.id}`, tone, kind, text: one(e.title), detail: e.fact.agent ? nameOf(e.fact.agent) : undefined, jump: jump(e), at: e.at })
    } else {
      lines.push({
        key: `tasks-${status}`, tone, kind, text: many(list.length), at: Math.max(...list.map((e) => e.at)),
        sub: list.slice(0, 5).map((e) => ({ text: e.title, jump: jump(e) })),
        detail: list.length > 5 ? `and ${list.length - 5} more` : undefined,
      })
    }
  }

  // Failures are their own line, never part of a count of what got done.
  const failed = failures.n + failedTasks + recap.problems.length
  const problemsAt = recap.facts.length
  if (failures.n) {
    const kinds = [...failures.kinds]
    const text = failures.n === 1 ? `${NOUN[kinds[0]] || 'A step'} failed` : `${failures.n} steps failed`
    lines.push({ key: 'failed', tone: 'bad', kind: 'failed', text, jump: { item: failures.first }, at: failures.at })
  }
  if (recap.problems.length) {
    lines.push({ key: 'problems', tone: 'bad', kind: 'failed', text: n1(recap.problems.length, 'A problem was reported', '# problems were reported'), jump: { item: recap.problems[0] }, at: problemsAt })
  }
  lines.sort((a, b) => a.at - b.at)

  // Tasks still going keep the run live after the agent that handed them out has finished its turn.
  // A task the app does not know (yet) counts only while that agent is still working.
  const going = entries.filter((e) => e.status === 'running' || (e.status === 'queued' && (working || (e.fact.task && tasks?.has(e.fact.task)))))
  const active = working || going.length > 0

  // What is happening this moment (only while it lasts) and what waits for the person.
  let now: View['now']
  {
    const open = entries.filter((e) => e.status === 'running' && !tasks?.get(e.fact.task || '')?.holding)
    const waiting = going.length - open.length
    if (open.length) {
      const e = open[open.length - 1]
      const people = new Set(open.map(x => x.fact.agent)).size
      const text = open.length === 1 ? `${e.fact.agent ? nameOf(e.fact.agent) : 'A teammate'} is working on ${e.title}` : people === open.length ? `${people} teammates are working` : `${open.length} tasks under way`
      now = { text: waiting ? `${text} · ${waiting} waiting` : text, jump: e.fact.agent ? { agent: e.fact.agent } : { item: e.fact.id } }
    } else if (working && running.length) {
      const f = running[running.length - 1]
      const edit = (f.kind === 'edit' || f.kind === 'write') && f.target ? `${f.kind === 'write' ? 'Writing' : 'Editing'} ${f.target}` : f.kind === 'edit' || f.kind === 'write' ? 'Changing a file' : ''
      const text = running.length > 1 ? `${running.length} steps running` : f.purpose ? `Running a command · ${f.purpose}`
        : edit || (f.kind === 'social' ? 'Checking a social request' : DOING[f.kind]) || 'Working'
      now = { text, jump: { item: f.id } }
    } else if (waiting > 0) {
      const held = going.filter(e => tasks?.get(e.fact.task || '')?.holding).length
      now = { text: held ? n1(held, '1 task is waiting for a teammate', '# tasks are waiting for teammates') + (held < waiting ? ` · ${waiting - held} queued` : '')
        : n1(waiting, '1 task is waiting to start', '# tasks are waiting to start') }
    }
  }

  const needs: View['needs'] = []
  for (const kind of ['approval', 'question', 'signin'] as const) {
    const list = recap.needs.filter((n) => n.kind === kind)
    if (list.length) needs.push({ text: n1(list.length, NEED_TEXT[kind][0], NEED_TEXT[kind][1]), jump: { item: list[0].id } })
  }

  // The one-line summary of a run that is over: what got done, most telling first.
  const phrases: string[] = []
  if (finished) phrases.push(n1(finished, 'Finished a task', 'Finished # tasks'))
  for (const kind of ORDER) {
    if (kind === 'task') continue
    const g = groups.get(kind)
    if (g) phrases.push(wording(g, nameOf).text)
  }
  if (!phrases.length) phrases.push(...details)
  const said = phrases.slice(0, 3).map((p, i) => (i ? lower(p) : p)).join(', ') + (phrases.length > 3 ? ' and more' : '')
  const bad = recap.state === 'error'
  const title = active ? 'Done so far' : bad ? (said ? `Ended with an error · ${lower(said)}` : 'Ended with an error') : recap.state === 'stopped' ? (said ? `Stopped · ${lower(said)}` : 'Stopped') : said || 'Nothing finished'

  return {
    active,
    tone: active ? (needs.length ? 'warn' : 'work') : bad ? 'bad' : recap.state === 'stopped' ? 'muted' : failed && !steps && !finished ? 'bad' : failed ? 'warn' : 'ok',
    title,
    steps,
    failed,
    tasks: { done: finished, total: entries.length },
    lines,
    now,
    needs,
    durationMs: recap.durationMs,
  }
}
