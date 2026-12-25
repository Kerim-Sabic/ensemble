// What got done in a stretch of an agent's work, as one plain line (the row that finished work folds into).
// Pure, so scripts/checks/progress65.ts can check it.
//
// It reads only what the transcript already holds: which tool was used and whether it finished or failed, and the
// state of the tasks handed out. Never a command, its output or the agent's thoughts. No network or model call. A
// step that failed is never counted as one that got done.

import type { Item, TaskStatus } from '../../../../shared/types'
import { describeTool, HIDDEN_TEAM_TOOLS, isHandsTool, type ToolIcon } from '../../../../shared/tools'
import type { Block } from './blocks'

export type FactKind =
  | 'read' | 'search' | 'edit' | 'write' | 'run' | 'web' | 'browser' | 'computer' | 'image'
  | 'plan' | 'team' | 'note' | 'helper' | 'tool' | 'task' | 'spawn' | 'ask' | 'message' | 'social'

/** One thing that happened, with only what is safe to show. */
export interface Fact {
  /** The transcript row it came from. */
  id: string
  kind: FactKind
  status: 'running' | 'done' | 'error'
  /** A file name (never a path or a command), a task title or an agent's name. */
  target?: string
  /** Which file a read was of, only to count distinct files. Never shown. */
  of?: string
  /** The account it concerns: who a task went to, who was asked. */
  agent?: string
  task?: string
}

/** What a stretch of a transcript holds. */
export interface Facts {
  facts: Fact[]
  /** Error notices in it. */
  problems: number
  /** Reports that came in. */
  reports: number
}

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

/** What the blocks hold, in order. */
export function factsIn(blocks: Block[]): Facts {
  const out: Facts = { facts: [], problems: 0, reports: 0 }
  const take = (it: Item): void => {
    const f = factOf(it)
    if (f) out.facts.push(f)
  }
  for (const b of blocks) {
    // A screen's steps are in the activity block drawn with it.
    if (b.type === 'activity' || b.type === 'delegates' || b.type === 'spawns') b.items.forEach(take)
    else if (b.type === 'item') {
      const it = b.item
      if (it.kind === 'ask' || it.kind === 'outgoing' || it.kind === 'image') take(it)
      else if (it.kind === 'notice' && it.level === 'error') out.problems++
      else if (it.kind === 'peer' && it.tag === 'result') out.reports++
    }
  }
  return out
}

// ───────────── facts → one line ─────────────

export interface Done {
  /** What got done, most telling first. Empty when nothing did. */
  title: string
  /** Steps that finished. Never includes one that failed. */
  steps: number
  failed: number
}

export interface TaskInfo {
  status: TaskStatus
  parentTaskId?: string
}

const n1 = (n: number, one: string, many: string): string => (n === 1 ? one : many.replace('#', String(n)))
const lower = (s: string): string => s[0].toLowerCase() + s.slice(1)

interface Group {
  kind: FactKind
  n: number
  targets: Set<string>
  agents: Set<string>
  files: Set<string>
  writes: number
}

/** How a group of like steps reads, in the past tense. */
function wording(g: Group, nameOf: (id: string) => string): string {
  const names = [...g.agents].map(nameOf)
  switch (g.kind) {
    // The same file read twice is one file.
    case 'read': return n1(g.files.size || g.n, 'Read a file', 'Read # files')
    case 'search': return n1(g.n, 'Searched the project', 'Searched # times')
    case 'social': return n1(g.n, 'Checked a social connection', 'Processed # social requests')
    case 'edit':
    case 'write': {
      const verb = g.writes === g.n ? 'Wrote' : 'Edited'
      const files = [...g.targets]
      if (!files.length) return n1(g.n, 'Changed a file', 'Changed # files')
      if (files.length === 1) return `${verb} ${files[0]}`
      if (files.length === 2) return `${verb} ${files[0]} and ${files[1]}`
      return `${verb} ${files.length} files`
    }
    case 'run': return n1(g.n, 'Ran a command', 'Ran # commands')
    case 'web': return n1(g.n, 'Looked something up', 'Looked up # things')
    case 'browser': return n1(g.n, 'Used the browser', 'Took # steps in the browser')
    case 'computer': return n1(g.n, 'Used the computer', 'Took # steps on the computer')
    case 'image': return n1(g.n, 'Made an image or clip', 'Made # images or clips')
    case 'plan': return 'Updated the plan'
    case 'team': return 'Checked on the team'
    case 'note': return n1(g.n, 'Looked through the notes', 'Looked through the notes # times')
    case 'helper': return n1(g.n, 'Ran a helper', 'Ran # helpers')
    case 'tool': return n1(g.n, 'Used a tool', 'Used # tools')
    case 'spawn': {
      const t = [...g.targets]
      return t.length === 1 ? `Started ${t[0]}` : t.length === 2 ? `Started ${t[0]} and ${t[1]}` : `Started ${g.n} agents`
    }
    case 'ask': return names.length === 1 ? `Asked ${names[0]}` : `Asked ${g.n} teammates`
    case 'message': return names.length === 1 ? `Messaged ${names[0]}` : `Messaged ${g.n} teammates`
    default: return n1(g.n, 'Did a step', 'Did # steps')
  }
}

/** Steps counted but named only when there is nothing better to say. */
const LOW: FactKind[] = ['plan', 'team', 'tool', 'message']

/** Which groups are named first. */
const ORDER: FactKind[] = ['edit', 'write', 'image', 'spawn', 'ask', 'run', 'social', 'read', 'search', 'web', 'browser', 'computer', 'note', 'helper']

/**
 * What got done, in a line. `tasks` is the live state of the chat's tasks: a task counts as finished only when it is
 * known to be. `nameOf` turns an account into its name.
 */
export function sayDone(held: Facts, tasks: ReadonlyMap<string, TaskInfo> | undefined, nameOf: (id: string) => string): Done {
  const groups = new Map<FactKind, Group>()
  const seen = new Set<string>()
  let steps = 0
  let failed = held.problems
  for (const f of held.facts) {
    if (f.kind === 'task') {
      if (f.task) seen.add(f.task)
      continue
    }
    if (f.status === 'running') continue
    if (f.status === 'error') {
      failed++
      continue
    }
    steps++
    let g = groups.get(f.kind)
    if (!g) groups.set(f.kind, (g = { kind: f.kind, n: 0, targets: new Set(), agents: new Set(), files: new Set(), writes: 0 }))
    g.n++
    if (f.target) g.targets.add(f.target)
    if (f.agent) g.agents.add(f.agent)
    if (f.of) g.files.add(f.of)
    if (f.kind === 'write') g.writes++
  }

  // A helper's assignments appear in its own transcript. Count only what came of this stretch's tasks, never
  // unrelated earlier work by the same teammate.
  if (tasks && seen.size) {
    let more = true
    while (more) {
      more = false
      for (const [id, t] of tasks) {
        if (!t.parentTaskId || seen.has(id) || !seen.has(t.parentTaskId)) continue
        seen.add(id)
        more = true
      }
    }
  }
  let finished = 0
  for (const id of seen) {
    const status = tasks?.get(id)?.status
    if (status === 'done') finished++
    else if (status === 'failed') failed++
  }

  // Edits and new files read as one thing: what changed.
  const write = groups.get('write')
  const edit = groups.get('edit')
  if (write && edit) {
    edit.n += write.n
    edit.writes = write.n
    write.targets.forEach((t) => edit.targets.add(t))
    groups.delete('write')
  }

  const phrases: string[] = []
  if (finished) phrases.push(n1(finished, 'Finished a task', 'Finished # tasks'))
  for (const kind of ORDER) {
    const g = groups.get(kind)
    if (g) phrases.push(wording(g, nameOf))
  }
  // Bookkeeping (the plan, checking on the team, small tools) is counted, and told only when there is nothing else.
  if (!phrases.length) for (const kind of LOW) {
    const g = groups.get(kind)
    if (g) phrases.push(wording(g, nameOf))
  }
  if (!phrases.length && held.reports) phrases.push(n1(held.reports, 'Read a report', 'Read # reports'))
  return { title: phrases.slice(0, 3).map((p, i) => (i ? lower(p) : p)).join(', ') + (phrases.length > 3 ? ' and more' : ''), steps, failed }
}
