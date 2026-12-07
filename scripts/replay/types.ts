// The replay harness: real past tasks run again, with and without a change, and scored as
// verified successes per dollar. Design: the team's research note "Ensemble
// intelligence and cost audit", section "The measurement harness". Dev tooling: nothing here ships in
// the app. Real-account runs spend allowance and are started only by the owner.

/** One past task that ended with a check the harness can run again itself. */
export interface ReplayCase {
  id: string
  /** Where it came from in the Ensemble data folder. */
  source: { chatId: string; chatTitle: string; taskId: string; to: string; from: string }
  title: string
  /** The brief exactly as it was handed out. */
  brief: string
  /** The git repository the work happened in, and where in it the agents worked. */
  repo: string
  subdir: string
  /** The commit the repository was at just before the task started (the last commit before startedAt, on any branch). */
  commit: string
  /** How the commit was chosen, for the reader: an exact record, or the last commit before the start (approximate). */
  commitHow: 'recorded' | 'before-start'
  /** The check the task ended with, rerun by the harness in `subdir` (a test, build, type check or lint). */
  check: { kind: string; command: string; original: string }
  /** Installs what the check needs in a fresh worktree, chosen from the lockfile; run in `dir` (relative to the repository). Absent when nothing is needed. */
  setup?: { dir: string; command: string }
  /** How the task went the first time. */
  original: {
    status: string
    model?: string
    effort?: string
    ranOn?: string
    startedAt?: number
    finishedAt?: number
    /** What its turns used, when the app recorded it (Ensemble 4.1 with cost logging, or later). */
    usage?: { turns: number; input: number; cacheWrite: number; cacheRead: number; output: number; usd: number; unpriced: number }
  }
}

/** Why a task did not become a case, counted for the report. */
export type Rejection =
  | 'not finished'
  | 'no passing check in its own run'
  | 'check not rerunnable (pipes, scripts or no runner)'
  | 'no git repository'
  | 'repository gone'
  | 'no commit before the start'
  | 'empty brief'
  | 'duplicate'

export interface ReplaySet {
  createdAt: number
  dataDir: string
  cases: ReplayCase[]
  /** How many qualified before the cap on the set's size (newest first are kept). */
  qualified: number
  /** Tasks looked at, and why each one that did not qualify was left out. */
  looked: number
  rejected: Partial<Record<Rejection, number>>
  /** Chats with a goal a fresh checker confirmed but no check the harness can run: counted, not replayed. */
  goalOnly: number
}

/** Tokens and cost of one attempt, added up over every turn of every agent in its chat. */
export interface AttemptUsage {
  turns: number
  input: number
  cacheWrite: number
  cacheRead: number
  output: number
  usd: number
  /** Turns whose cost was unknown (Codex, or a price missing for the model). */
  unpriced: number
  /** Where the numbers came from: Ensemble's own turn records, or the providers' transcripts. */
  from: 'ensemble' | 'transcripts' | 'none'
}

/** One run of one case on one arm. */
export interface Attempt {
  caseId: string
  arm: string
  trial: number
  /** 0 when this arm ran first for this case and trial, 1 when second. */
  order: number
  startedAt: number
  ms: number
  timedOut: boolean
  /** The check passed already before any agent worked: the case cannot tell the arms apart. */
  alreadyPassing: boolean | null
  usage: AttemptUsage
  /** Tool steps over the attempt. */
  steps: number
  /** The harness ran the check itself after the team was done. */
  check: { passed: boolean; exit: number | null; ms: number; tail: string }
  /** The blind checker: given the brief, the change and the check's output, never the arm. */
  checker: { met: boolean | null; why: string }
  /** Both: the check passed and the checker agreed. The agents' own word never counts. */
  verified: boolean
  error?: string
}
