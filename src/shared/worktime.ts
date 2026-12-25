// Who did what when, worked out from the rows that are already on record: the lanes of the live view's timeline,
// "where the time went" after a piece of work, and which row was under way at any moment (for going back in time).
// Pure, so scripts/checks/timeline90.ts can check it. Nothing here is stored and nothing is guessed: time no row
// accounts for inside a reply is the model's own, and says so.

import type { AgentState, Item, Task } from './types'
import { jobWords } from './own-work'
import { describeTool, toolLine } from './tools'

/** What kind of work a stretch of time was. Few on purpose: they are told apart by colour. */
export type WorkKind = 'think' | 'write' | 'run' | 'look' | 'screen' | 'wait'

export const WORK_KINDS: WorkKind[] = ['write', 'run', 'look', 'screen', 'think', 'wait']

export const WORK_NAMES: Record<WorkKind, string> = {
  write: 'Writing',
  run: 'Running commands',
  look: 'Looking things up',
  screen: 'Screens and pictures',
  think: 'Thinking',
  wait: 'Waiting',
}

/** One stretch of an agent's time. */
export interface Stretch {
  /** Its row, or the row it leads up to. */
  id: string
  kind: WorkKind
  from: number
  to: number
  /** What it was, in a line: "Wrote Pricing.tsx". */
  text: string
  live?: boolean
}

type ToolItem = Extract<Item, { kind: 'tool' }>

const WAITS = /(?:^|[;&|({\s])(?:sleep\s+\d|Start-Sleep\b|Wait-Process\b|Wait-Job\b|timeout\s+\/t\s|gh\s+run\s+watch\b)/i

/** A command that mostly sits and waits for something else. */
export const waitsInCommand = (command: unknown): boolean => typeof command === 'string' && WAITS.test(command)

export function kindOfStep(name: string, input: unknown): WorkKind {
  switch (describeTool(name, input).icon) {
    case 'edit':
    case 'write':
      return 'write'
    case 'terminal':
      return waitsInCommand((input as { command?: unknown } | undefined)?.command) ? 'wait' : 'run'
    case 'agent':
      return 'run'
    case 'read':
    case 'search':
    case 'web':
    case 'note':
    case 'memory':
    case 'plug':
    case 'skill':
      return 'look'
    case 'image':
    case 'screen':
      return 'screen'
    default:
      return 'think'
  }
}

/** Stretches of one agent's time when a reply of its was under way. */
function windows(items: Item[], state: AgentState | undefined, now: number): { from: number; to: number; live?: boolean }[] {
  const out: { from: number; to: number; live?: boolean }[] = []
  for (const it of items) if (it.kind === 'turn' && it.durationMs > 0) out.push({ from: it.ts - it.durationMs, to: it.ts })
  if (state?.turnStartedAt && state.phase !== 'idle' && state.phase !== 'error') out.push({ from: state.turnStartedAt, to: Math.max(now, state.turnStartedAt + 1), live: true })
  return out
}

/**
 * What one agent spent its time on, oldest first, without overlaps. Steps that ran side by side count once, for the
 * one that began first. `since` leaves out everything before it.
 */
export function stretchesOf(items: Item[], state: AgentState | undefined, now: number, since = 0): Stretch[] {
  const wins = windows(items, state, now).filter((w) => w.to > since)
  if (!wins.length) return []
  const raw: Stretch[] = []
  const add = (id: string, kind: WorkKind, from: number, to: number, text: string, live?: boolean): void => {
    if (to > from && to > since) raw.push({ id, kind, from, to, text, ...(live ? { live } : {}) })
  }
  // A row that only says when it began lasts until the next one.
  let open: { id: string; from: number; kind: WorkKind; text: string } | null = null
  for (let i = firstAfter(items, wins[0].from - 2000); i < items.length; i++) {
    const it = items[i]
    if (open && it.ts >= open.from) {
      add(open.id, open.kind, open.from, it.ts, open.text)
      open = null
    }
    switch (it.kind) {
      case 'tool': {
        if (it.parentId) break
        const running = it.status === 'running'
        const end = running ? now : it.ts + (it.durationMs || 0)
        const kind = kindOfStep(it.name, it.input)
        const split = Math.min(end, it.ts + (it.wroteMs || 0))
        // A file is made while it is written. Anything else is only the model putting the step into words.
        if (kind === 'write') add(it.id, 'write', it.ts, end, toolLine(it.name, it.input, running), running)
        else {
          add(it.id, 'think', it.ts, split, 'Thinking', running && split >= end)
          add(it.id, kind, split, end, toolLine(it.name, it.input, running), running)
        }
        break
      }
      case 'thinking':
        if (it.streaming) open = { id: it.id, from: it.ts, kind: 'think', text: 'Thinking' }
        else add(it.id, 'think', it.ts, it.ts + (it.durationMs || 0), 'Thinking')
        break
      case 'assistant':
        open = { id: it.id, from: it.ts, kind: 'write', text: it.streaming ? 'Writing the answer' : 'Wrote the answer' }
        break
      case 'screen':
        add(it.id, 'screen', it.ts, it.status === 'running' ? now : it.ts + (it.durationMs || 0), it.label, it.status === 'running')
        break
      case 'ask':
        add(it.id, 'wait', it.ts, it.status === 'waiting' ? now : it.ts + (it.durationMs || 0), it.status === 'waiting' ? 'Waiting for an answer' : 'Waited for an answer', it.status === 'waiting')
        break
      case 'permission':
      case 'question':
      case 'signin':
        // Until the next thing happens, it waits for the person.
        open = { id: it.id, from: it.ts, kind: 'wait', text: it.status === 'pending' ? 'Waiting for you' : 'Waited for you' }
        break
      case 'delegate':
      case 'outgoing':
        // The row comes when the words are written: the time before it went into them.
        add(it.id, 'write', it.ts - 1, it.ts, it.kind === 'delegate' ? `Wrote the brief "${it.title}"` : 'Wrote a note')
        break
    }
  }
  if (open) add(open.id, open.kind, open.from, now, open.text, true)
  raw.sort((a, b) => a.from - b.from)

  // One after the other inside each reply; what no row accounts for is the model's own time.
  const out: Stretch[] = []
  let r = 0
  for (const w of wins) {
    let at = Math.max(w.from, since)
    while (r < raw.length && raw[r].from < w.to) {
      const s = raw[r]
      if (s.to <= at) {
        r++
        continue
      }
      const from = Math.max(s.from, at)
      const to = Math.min(s.to, w.to)
      const brief = s.to - s.from === 1
      if (from > at) push(out, { id: s.id, kind: brief ? 'write' : 'think', from: at, to: from, text: brief ? s.text : 'Thinking' })
      if (to > from) push(out, { ...s, from, to, ...(s.live && w.live ? {} : { live: undefined }) })
      at = Math.max(at, to)
      if (s.to > w.to) break
      r++
    }
    if (w.to > at) push(out, { id: `rest-${at}`, kind: 'think', from: at, to: w.to, text: 'Thinking', ...(w.live ? { live: true } : {}) })
  }
  // Its reply is over, but not its work: something it left running goes on.
  const last = wins[wins.length - 1]
  if (state?.waitsFor?.length && !last.live) push(out, { id: 'waits', kind: 'wait', from: Math.max(last.to, since), to: now, text: `Waiting for ${jobWords(state.waitsFor)}`, live: true })
  return out
}

function push(out: Stretch[], s: Stretch): void {
  const last = out[out.length - 1]
  if (!s.live) delete s.live
  // Thinking that goes on is one stretch, however many rows it took.
  if (last && last.kind === s.kind && last.to >= s.from - 1 && (s.kind === 'think' || last.id === s.id)) {
    last.to = s.to
    if (s.live) last.live = true
  } else out.push(s)
}

/** The first row at or after a moment. Rows are in the order they came, so half of them can be left out each time. */
export function firstAfter(items: Item[], ts: number): number {
  let lo = 0
  let hi = items.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (items[mid].ts < ts) lo = mid + 1
    else hi = mid
  }
  return lo
}

// ───────────── pieces of work ─────────────

/** From a message until everything it set off has ended, the teammates' part included. */
export interface Run {
  id: string
  from: number
  to: number
  live: boolean
  /** The message that began it, in a line. */
  title: string
}

/** Work that follows this soon is still the same piece of work: a report on its way back to the lead. */
const JOIN_MS = 25_000

const firstLine = (text: string): string => {
  const line = text.split('\n').find((l) => l.trim()) || ''
  const clean = line.replace(/^[#>*\-\s]+/, '').replace(/\s+/g, ' ').trim()
  return clean.length > 90 ? `${clean.slice(0, 89).trimEnd()}…` : clean
}

/** Every piece of work in a chat, oldest first. */
export function runsOf(rows: Record<string, Item[]>, states: Record<string, AgentState | undefined>, tasks: Pick<Task, 'createdAt' | 'finishedAt' | 'status'>[], now: number): Run[] {
  const spans: { from: number; to: number; live?: boolean; /** Nobody asked for it: the agent went on by itself when a command it had left running ended. */ own?: boolean }[] = []
  const asked: { id: string; ts: number; text: string }[] = []
  for (const [who, items] of Object.entries(rows)) {
    let own = false
    for (const it of items) {
      if (it.kind === 'user' || it.kind === 'peer' || it.kind === 'auto') own = false
      if (it.kind === 'turn') {
        if (it.durationMs > 0) spans.push({ from: it.ts - it.durationMs, to: it.ts, own })
        own = true
      } else if (it.kind === 'user' && !it.queued && !it.withdrawn && !it.unsent && it.text.trim()) asked.push({ id: it.id, ts: it.ts, text: it.text })
      else if (it.kind === 'auto' && it.event === 'run') asked.push({ id: it.id, ts: it.ts, text: it.text || it.title })
    }
    const st = states[who]
    if (st?.turnStartedAt && st.phase !== 'idle' && st.phase !== 'error') spans.push({ from: st.turnStartedAt, to: Math.max(now, st.turnStartedAt + 1), live: true })
    // Its reply ended, but it goes on once something it left running ends.
    else if (st?.waitsFor?.length) spans.push({ from: Math.min(...st.waitsFor.map((w) => w.since)), to: now, live: true })
  }
  for (const t of tasks) {
    if (t.status === 'running' || t.status === 'queued') spans.push({ from: t.createdAt, to: now, live: true })
    else if (t.finishedAt) spans.push({ from: t.createdAt, to: t.finishedAt })
  }
  if (!spans.length) return []
  spans.sort((a, b) => a.from - b.from)
  asked.sort((a, b) => a.ts - b.ts)
  // A message sent when nothing was under way begins something new, however soon after the last one ended.
  const fresh = (from: number, end: number): boolean => asked.some((m) => m.ts > end && m.ts <= from + 1500)
  const out: Run[] = []
  for (const s of spans) {
    const last = out[out.length - 1]
    if (last && (s.own || s.from <= last.to + JOIN_MS) && !(s.from > last.to && fresh(s.from, last.to))) {
      last.to = Math.max(last.to, s.to)
      last.live = last.live || !!s.live
    } else out.push({ id: '', from: s.from, to: s.to, live: !!s.live, title: '' })
  }
  for (let i = 0; i < out.length; i++) {
    const r = out[i]
    const before = i ? out[i - 1].to : 0
    // The message can be a moment older than the work: the program was still starting.
    const by = asked.find((m) => m.ts > before && m.ts <= r.from + 1500 && m.ts >= r.from - 120_000) || asked.find((m) => m.ts >= r.from && m.ts <= r.to)
    r.id = by?.id || `run-${r.from}`
    r.title = by ? firstLine(by.text) : ''
    if (by && by.ts < r.from) r.from = by.ts
  }
  return out
}

// ───────────── where the time went ─────────────

export interface Share {
  kind: WorkKind
  ms: number
}

export interface Longest {
  text: string
  kind: WorkKind
  ms: number
  times: number
  who: string
  /** The longest of them, to go and look at. */
  item: string
  at: number
}

export interface Spent {
  /** From the message to the end, by the clock. */
  wall: number
  /** All agents' time at work added up. Waiting is no work: it is counted on its own. */
  work: number
  waited: number
  /** The most agents at work at one moment. */
  most: number
  shares: Share[]
  people: { who: string; ms: number; shares: Share[] }[]
  longest: Longest[]
}

const zero = (): Record<WorkKind, number> => ({ think: 0, write: 0, run: 0, look: 0, screen: 0, wait: 0 })
const sharesOf = (by: Record<WorkKind, number>): Share[] => WORK_KINDS.map((kind) => ({ kind, ms: by[kind] })).filter((s) => s.ms > 0 && s.kind !== 'wait')

/** Adds up what every agent spent between two moments. */
export function spentOn(lanes: Record<string, Stretch[]>, from: number, to: number): Spent {
  const all = zero()
  const people: Spent['people'] = []
  const steps = new Map<string, Longest & { top: number }>()
  const edges: [number, number][] = []
  let work = 0
  for (const [who, lane] of Object.entries(lanes)) {
    const own = zero()
    let ms = 0
    for (const s of lane) {
      const a = Math.max(s.from, from)
      const b = Math.min(s.to, to)
      if (b <= a) continue
      own[s.kind] += b - a
      if (s.kind !== 'wait') {
        ms += b - a
        edges.push([a, 1], [b, -1])
      }
      // Thinking is no step of its own, and the answer is what it was all for.
      if (s.kind === 'think' || /^(?:Wrote|Writing) the answer$/.test(s.text)) continue
      const key = `${s.kind}\u0000${s.text}`
      const had = steps.get(key)
      if (!had) steps.set(key, { text: s.text, kind: s.kind, ms: b - a, times: 1, who, item: s.id, at: a, top: b - a })
      else {
        had.ms += b - a
        had.times++
        if (b - a > had.top) Object.assign(had, { top: b - a, item: s.id, who, at: a })
      }
    }
    for (const k of WORK_KINDS) all[k] += own[k]
    if (!ms) continue
    people.push({ who, ms, shares: sharesOf(own) })
    work += ms
  }
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let n = 0
  let most = 0
  for (const [, d] of edges) most = Math.max(most, (n += d))
  // Reads and searches side by side touch end to end: that is one agent, not two.
  most = Math.min(most, people.length)
  return {
    wall: Math.max(0, to - from),
    work,
    waited: all.wait,
    most,
    shares: sharesOf(all),
    people: people.sort((a, b) => b.ms - a.ms),
    longest: [...steps.values()].sort((a, b) => b.ms - a.ms).slice(0, 5).map(({ top: _top, ...s }) => s),
  }
}

/** A stretch in which nobody worked: everyone waited, or had nothing to do. */
export interface Rest {
  from: number
  to: number
  /** What most of it was spent waiting for, in the words of a lane: "Waited for you". */
  why?: string
}

/** Where nobody worked for `min` or longer, between two moments. A command that only sits and waits is no work. */
export function restsOf(lanes: Stretch[][], from: number, to: number, min = 15_000): Rest[] {
  // Each lane is in order already: its pieces that follow one another are one, so there is little left to sort.
  const busy: [number, number][] = []
  for (const lane of lanes) {
    let last: [number, number] | undefined
    for (const s of lane) {
      if (s.kind === 'wait' || s.to <= from || s.from >= to) continue
      if (last && s.from <= last[1] + 1) last[1] = Math.max(last[1], s.to)
      else busy.push((last = [s.from, s.to]))
    }
  }
  busy.sort((a, b) => a[0] - b[0])
  const out: Rest[] = []
  let at = from
  const gap = (end: number): void => {
    if (end - at < min) return
    const by = new Map<string, number>()
    for (const lane of lanes) for (const s of lane) {
      const ms = Math.min(s.to, end) - Math.max(s.from, at)
      if (s.kind === 'wait' && ms > 0) by.set(s.text, (by.get(s.text) || 0) + ms)
    }
    const why = [...by].sort((a, b) => b[1] - a[1])[0]?.[0]
    out.push({ from: at, to: end, ...(why ? { why } : {}) })
  }
  for (const [a, b] of busy) {
    if (a > at) gap(a)
    at = Math.max(at, b)
  }
  if (to > at) gap(to)
  return out
}

/** The stretch under way at a moment, or the last one before it. */
export function stretchAt(lane: Stretch[], ts: number): Stretch | null {
  let lo = 0
  let hi = lane.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (lane[mid].from <= ts) lo = mid + 1
    else hi = mid
  }
  return lane[lo - 1] || null
}

/** How far a step's input was written, and how far it had run, at a moment (0 to 1 each). */
export function progressAt(it: ToolItem, ts: number): { wrote: number; ran: number } {
  const total = it.durationMs ?? 0
  const wrote = it.wroteMs ?? (kindOfStep(it.name, it.input) === 'write' ? total : 0)
  const part = (from: number, len: number): number => (ts >= from + len ? 1 : ts <= from || len <= 0 ? 0 : (ts - from) / len)
  return { wrote: part(it.ts, wrote), ran: part(it.ts + wrote, Math.max(0, total - wrote)) }
}
