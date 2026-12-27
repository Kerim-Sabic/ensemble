// Stopping work that has stopped getting anywhere: the same failing call made again and again,
// the same edit made over and over, a long run of failures, and a task that has gone past its
// limits on steps, time or cost. The 2026-12-06 cost audit found no guard of this kind in the app;
// a failure-loop guard alone cut mean cost 5 to 7% with success held in TokenEconomizer (arXiv
// 2610.22732), and one unguarded loop in Quesma's runs cost about 9 times the usual task.
// Pure, so the engine and the checks share it.

/** The limits on one task. A person can change them in settings (taskLimits). */
export interface TaskLimits {
  /** The same failing call (same tool, same input), or the same edit, this many times in one turn. */
  repeats: number
  /** This many tool calls in a row that failed. */
  failuresInRow: number
  /** Tool steps over all of the task's turns. */
  steps: number
  /** Minutes its owner really worked on it (src/shared/workclock.ts): waiting does not count, and one step counts for 2 minutes at most. */
  minutes: number
  /** The provider's cost estimate for the task in US dollars, at API prices. 0: no limit. */
  usd: number
}

export const TASK_LIMITS: TaskLimits = { repeats: 3, failuresInRow: 8, steps: 400, minutes: 240, usd: 25 }

/** Limits as stored in settings, with anything missing or nonsensical taken from the defaults. */
export function limitsOf(set?: Partial<TaskLimits> | null): TaskLimits {
  const pick = (k: keyof TaskLimits, min: number): number => {
    const v = set?.[k]
    return typeof v === 'number' && Number.isFinite(v) && v >= min ? v : TASK_LIMITS[k]
  }
  return { repeats: pick('repeats', 2), failuresInRow: pick('failuresInRow', 2), steps: pick('steps', 1), minutes: pick('minutes', 1), usd: pick('usd', 0) }
}

/** Tools whose calls change files: the same one made again is a loop even when it "succeeds". */
export const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'FileChange', 'mcp__team__change_files'])

/** The same input gives the same text whatever order its keys came in. */
function stable(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null'
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(',')}}`
}

const base = (p: string): string => p.split(/[\/]/).pop() || p
const list = (names: string[]): string => (names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`)

/** The files a call changes, by name: ["Pricing.tsx"]. */
function filesOf(name: string, input: unknown): string[] {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  if (Array.isArray(i.changes)) return [...new Set((i.changes as Record<string, unknown>[]).map((c) => base(String(c?.path ?? ''))).filter(Boolean))]
  const p = i.file_path ?? i.path ?? i.notebook_path
  return typeof p === 'string' && p ? [base(p)] : []
}

/** A call in plain words, without the tool's own name: "command", "file edit to Pricing.tsx", "vault_read call". */
export function callWords(name: string, input?: unknown): string {
  const files = filesOf(name, input)
  if (EDIT_TOOLS.has(name)) return `file edit${files.length ? ` to ${list(files)}` : ''}`
  if (name === 'Bash' || name === 'Shell') return 'command'
  return `${name.replace(/^mcp__[^_]+(?:_[^_]+)*__/, '') || name} call`
}

/**
 * What the file(s) held right after a ChatGPT file change, which is the only way to tell one change from another:
 * the runtime reports the path and the kind of change but not the change. Absent (nothing was read back), a repeat
 * of the same path and kind says nothing, because editing one file several times in a turn is ordinary work.
 */
function contentsAfter(input: unknown): string | null {
  const a = (input && typeof input === 'object' ? (input as Record<string, unknown>).after : undefined) as unknown
  return a && typeof a === 'object' && Object.keys(a).length ? stable(a) : null
}

/** Watches one turn's tool calls for a loop. */
export class LoopWatch {
  private seen = new Map<string, number>()
  /** Failing calls since the last edit that worked: after one, the same check failing again is work, not a loop. */
  private stuck = new Map<string, number>()
  private inRow = 0
  /** What was counted before the agent said why it repeats itself: for the words only. */
  private earlier = new Map<string, number>()

  constructor(private limits: Pick<TaskLimits, 'repeats' | 'failuresInRow'> = TASK_LIMITS) {}

  /** A new turn starts with a clean slate. */
  reset(limits?: Pick<TaskLimits, 'repeats' | 'failuresInRow'>): void {
    this.seen.clear()
    this.stuck.clear()
    this.earlier.clear()
    this.inRow = 0
    if (limits) this.limits = limits
  }

  /** The agent was told of a repeat and answered with a line why (src/shared/circles.ts): counting starts anew, as it was promised. */
  afresh(): void {
    for (const [key, n] of this.seen) this.earlier.set(key, n + (this.earlier.get(key) || 0))
    this.seen.clear()
    this.stuck.clear()
    this.inRow = 0
  }

  /**
   * Records a finished tool call. Returns why the turn should stop, in plain words, or null. `spare`: so many more
   * repeats are let through, because the agent has just been told of them (src/shared/circles.ts) and gets to act on it.
   * `wait`: the same for this step alone, because trying it again is the point of it (roomToRetry there).
   */
  record(name: string, input: unknown, failed: boolean, spare = 0, wait = 0): string | null {
    this.inRow = !failed ? 0 : wait ? this.inRow : this.inRow + 1
    const edit = EDIT_TOOLS.has(name)
    // A ChatGPT file change that succeeded is told apart only by what the file held afterwards.
    const proof = name === 'FileChange' && !failed ? contentsAfter(input) : null
    const counted = failed || (edit && (name !== 'FileChange' || proof !== null))
    if (counted) {
      const key = `${name}:${proof ?? stable(input)}`
      const n = (this.seen.get(key) || 0) + 1
      this.seen.set(key, n)
      const since = failed ? (this.stuck.get(key) || 0) + 1 : n
      if (failed) this.stuck.set(key, since)
      const room = Math.max(spare, wait)
      if (since >= this.limits.repeats + room || (failed && n >= Math.max(this.limits.failuresInRow, this.limits.repeats) + room)) {
        if (failed) return `the same ${callWords(name, input)} failed ${n + (this.earlier.get(key) || 0)} times with the same input`
        const files = filesOf(name, input)
        const who = files.length ? list(files) : 'a file'
        return name === 'FileChange' ? `${who} was left with the same contents ${n} times, so the edits were not getting anywhere` : `${who} was given the same edit ${n} times`
      }
    }
    if (edit && !failed) this.stuck.clear()
    if (this.inRow >= this.limits.failuresInRow + spare) return `${this.inRow} steps in a row failed`
    return null
  }
}

/** From this share of a limit on, the agent is told once to save its work and report (src/shared/limit-report.ts). */
export const NEAR_LIMIT = 0.8

/** The limit a task is closest to, once it has used most of it: what it says for the agent and the person. Null with room left. */
export function nearLimits(t: { steps: number; workedMs?: number; usd: number; paid?: string }, limits: TaskLimits): string | null {
  const worked = (t.workedMs || 0) / 60_000
  const near = [
    { share: t.steps / limits.steps, text: `${t.steps} of ${limits.steps} tool steps used` },
    { share: worked / limits.minutes, text: `${Math.floor(worked)} of ${limits.minutes} minutes of work used` },
    { share: limits.usd > 0 ? t.usd / limits.usd : 0, text: `about $${t.usd.toFixed(2)} of $${limits.usd} used, estimated at API prices${t.paid ? ` (${t.paid})` : ''}` },
  ].filter((n) => n.share >= NEAR_LIMIT).sort((a, b) => b.share - a.share)
  return near[0]?.text ?? null
}

/** Whether a task has gone past its limits on steps, time or cost; the reason, or null. */
export function overLimits(t: { steps: number; workedMs?: number; usd: number; paid?: string }, limits: TaskLimits): string | null {
  if (t.steps >= limits.steps) return `it took ${t.steps} tool steps (the limit is ${limits.steps})`
  const worked = (t.workedMs || 0) / 60_000
  if (worked >= limits.minutes) return `it worked for ${Math.round(worked)} minutes (the limit is ${limits.minutes} minutes of work)`
  if (limits.usd > 0 && t.usd >= limits.usd) return `it used about $${t.usd.toFixed(2)} at API prices${t.paid ? `, ${t.paid}` : ''} (the limit is $${limits.usd})`
  return null
}
