// The execution trace: what the team actually did in a chat, written down as it happens so a
// result can be reproduced and a failure diagnosed. And the evidence drawn from it: what changed,
// what ran, what passed and what is still uncertain, which is what the window shows under a result
// instead of somebody's word for it. Everything here is pure, so the engine and the checks share it.

import type { PermissionLevel } from './types'
import type { TurnUsage } from './usage'
import { toolLine } from './tools'
import { REVIEW_VERDICTS, STANDING, readVerdict, reviewFindings, reviewStanding, standingLine, type ReviewStanding, type ReviewState, type ReviewVerdict } from './review-verdict'
import { caveatsIn } from './task-contract'

/** One line of a chat's trace file. `ts` is when it happened; `agent` is who did it. */
export type TraceRecord =
  /** The person moved a message to another chat (hub.moveMessage): the turns that ran for it (`cause`) and these parts were meant for elsewhere. */
  | { t: 'moved'; ts: number; agent: string; of: string[]; /** Tasks, and the goal and loops it had set up. */ parts: string[] }
  | {
      t: 'turn-start'
      ts: number
      agent: string
      name: string
      /** Who started this agent (an account or another agent), when it was started inside the chat. */
      by?: string
      /** 0 for an account, 1 for an agent the lead started, and so on. */
      depth: number
      /** What set the turn off: the person, a task, a teammate's note or question, a goal round or loop run. */
      kind: 'user' | 'task' | 'team' | 'ask' | 'auto'
      task?: string
      /** The person's messages it ran for: their row ids. */
      cause?: string[]
      /** The exact model the turn was asked to run on, when one was chosen for it. */
      model?: string
      effort?: string
      permission: PermissionLevel
      /** The provider's own id of the conversation, so it can be found again. */
      session?: string
      provider: string
    }
  | {
      t: 'turn-end'
      ts: number
      agent: string
      /** The id of the "turn" row in the transcript this ended with. */
      item: string
      /** Reports actually consumed in this reply, including those delivered after it started. */
      reports?: string[]
      status: 'done' | 'interrupted' | 'error'
      ms?: number
      steps?: number
      tokens?: number
      /** Tokens by kind and the cost estimate (src/shared/usage.ts). */
      usage?: TurnUsage
      /** The model that actually answered. */
      model?: string
      /** The start of what was said last, clipped. */
      said?: string
      /** For a turn that ended with an error: what the app told the person, clipped. */
      error?: string
    }
  | {
      t: 'tool'
      ts: number
      agent: string
      id: string
      name: string
      /** The input in a line, clipped and with anything secret-looking taken out. */
      input: string
      ok: boolean
      /** How long the step itself ran, and before that how long the model took to write it (from a second up). */
      ms?: number
      wrote?: number
      /** For a shell step: the command. */
      command?: string
      /** For a note saved to a library (vault_save): that library's folder, since the input names the note alone. */
      library?: string
      /** For a file step: the files it wrote or changed. */
      paths?: string[]
      /** A short hash of each file after the step, in the order of `paths`, when it could be read. */
      hashes?: (string | null)[]
      /** A test or build run recognised from the command, and whether it passed. */
      run?: { what: string; passed: boolean; summary?: string }
      /** A page it opened or searched. */
      url?: string
      /** The end of the output of a failed step, clipped. */
      tail?: string
    }
  | {
      t: 'task'
      ts: number
      id: string
      from: string
      to: string
      title: string
      status: string
      waitingOn?: string[]
      model?: string
      effort?: string
      retried?: boolean
      /** Started by this task's owner for part of its own work. */
      parent?: string
      /** The person's messages it is there for (Task.cause). Absent: nobody's, or a row from before this was kept. */
      cause?: string[]
      /** What its owner reported, for a task that finished, clipped and with secrets taken out. */
      result?: string
      /** Digest of the stored report, so a change outside the displayed excerpt is visible. */
      reportHash?: string
      /** A failed one the app itself stopped: past its limit, or going round in circles. */
      stopped?: 'limit' | 'loop'
      /** For a task handed out as a review (Task.review): what it reviewed, what it concluded, and what the app established. Never read out of a title. */
      review?: TraceReview
      /** For a queued task that needs an accepted review (Task.held): the review that answers for it, and why it has not started. */
      held?: { by: string; why: string }
    }
  | {
      t: 'auto'
      ts: number
      agent: string
      of: 'goal' | 'loop'
      /** Which goal or loop. */
      ref?: string
      /** The original request for this goal, independent of the currently active turn. */
      cause?: string[]
      event: string
      title: string
      text?: string
      round?: number
      max?: number
      /** Who judged a goal's check. Only 'fresh' is somebody else's word; absent on records from before this was kept. */
      goalSource?: 'fresh' | 'self' | 'fallback' | 'demo'
    }
  | { t: 'made'; ts: number; agent: string; path: string; media?: string }
  | { t: 'ask'; ts: number; agent: string; what: 'permission' | 'question'; title: string; answer?: string }
  | {
      /** A decision of the guard in a run nobody is watching (src/main/guard.ts). */
      t: 'guard'
      ts: number
      agent?: string
      tool?: string
      /** The class the tool was sorted into, or what the run was marked with. */
      c?: string
      /** allowed, asked, denied; an approval allowed, denied, expired, revoked; the run marked or stopped. */
      v: string
      why?: string
      /** The approval this belongs to, the start of the digest of the call it covers, and when it lapses. */
      approval?: string
      digest?: string
      summary?: string
      expires?: number
    }

/**
 * What a task's row keeps of a review: the role and state the hub holds on the task, bounded, and
 * what the whole report said, taken before the row's own copy of the report is cut short.
 */
export interface TraceReview {
  /** The tasks under review. */
  of: string[]
  /** The files under review, as they were named when it was handed out. */
  files?: string[]
  /** An earlier review this one does again after a repair. */
  replaces?: string
  verdict?: ReviewVerdict
  /** The reviewer did none of the work, as the hub settled it. */
  independent?: boolean
  /** The work is no longer the version that was reviewed. */
  stale?: boolean
  /** The version it was handed: when it was taken, one digest over all of it, and each file as the app read it then. */
  at?: number
  digest?: string
  version?: { path: string; sha256: string; bytes: number }[]
  /** Files that were named and could not be read. */
  missing?: string[]
  /** Why no verdict could be read from its report. */
  why?: string
  /** What it found, in its own words, from next to its verdict line. */
  findings?: string
  /** What the report names as open or unchecked, from the whole of it. */
  gaps?: string[]
}

/** What the evidence is asked about. */
export type EvidenceRef =
  /** A finished reply: everything the team did since the person's message that it answers. */
  | { kind: 'turn'; accountId: string; itemId: string }
  /** One task: what its owner (and the agents it started) did while it ran. */
  | { kind: 'task'; taskId: string }
  /** The chat's goal: from when it was set until now, or until it ended. */
  | { kind: 'goal' }
  /** Everything the team did in the chat since a moment (the person's request, for Work). */
  | { kind: 'since'; from: number }

export interface Evidence {
  /** The stretch of time it covers. */
  from: number
  to: number
  /** Files written or changed, with how often and by whom. */
  changed: { path: string; edits: number; by: string[]; hash?: string }[]
  /**
   * Commands that were run, in order, with how each ended. `ok` is the command's exit as reported;
   * `verdict`, on a test, build, lint or type-check run, is what that run really showed (runVerdict):
   * an exit hidden by a pipe or `|| true` is not a pass, and neither is "0 tests" or "3 failed".
   */
  ran: { command: string; ok: boolean; ms?: number; by: string; ts: number; verdict?: RunState }[]
  /**
   * Each check suite (a test, build, lint or type-check command) as it stands at the end: its last
   * run, judged by runVerdict, and 'stale' when code changed after it passed. A suite a later,
   * broader passing run covers is not listed. This is the list to trust (see proofOf).
   */
  runs?: CheckRun[]
  /** What was seen to pass: test and build runs, and a checker's verdict. Only what was observed. */
  passed: { what: string; detail?: string; by?: string; ts: number }[]
  /** What nobody showed: failed steps not put right, changes with no run after them, what the reply itself says was not checked. */
  uncertain: { what: string; detail?: string }[]
  /**
   * Reviews of the work: each task handed out as a review, and each round of a goal's check.
   * `ok` is an approval that stands, and nothing else: the review finished, its report says
   * "Verdict: accept", its reviewer did none of the work, and the work is still the version that was
   * reviewed; or a goal's check that a fresh checker made and found met. That a review finished is
   * not `ok`. `earlier`: a later round settled it, so it is history, not the state the work is in now.
   */
  reviewed: {
    by: string
    what: string
    verdict: string
    ok: boolean
    ts: number
    earlier?: boolean
    /** The review task's id, on a row from a task handed out as a review. */
    task?: string
    /** Where a review stands. Absent on a goal's check. */
    standing?: ReviewStanding
    /** That in a word or two, for a label: "Accepted", "Needs changes", "Could not verify", "No verdict", "Did not finish" ... `verdict` is this and the first thing the review said. */
    label?: string
    /** Why it is not an approval that stands, in a sentence. */
    why?: string
    /** What the reviewer found, in its own words. */
    findings?: string
    /** What it was a review of: the tasks and files named when it was handed out. */
    scope?: string
    /** Not handed out as a review: only its title reads like one. It is listed so its report is not lost, and it approves nothing. */
    unnamed?: boolean
  }[]
  /** Who worked on it, for the record. */
  agents: string[]
  models: string[]
  /** The record does not reach back to the start: older trace files were trimmed. */
  partial?: boolean
}

export const NO_EVIDENCE: Evidence = { from: 0, to: 0, changed: [], ran: [], runs: [], passed: [], uncertain: [], reviewed: [], agents: [], models: [] }

// ───────────── reading a step ─────────────

/** Tools that run a command. */
export const SHELL_TOOLS = new Set(['Bash', 'PowerShell', 'Shell', 'BashOutput'])
/** Tools that write or change files. */
export const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'FileChange'])

// Telling a check that really ran from one that was only named, listed, installed or echoed.
// A shell command is read the way the shell reads it: split into the commands it runs one after
// another, wrappers peeled off (cd, env, npx, pnpm exec, poetry run, python -m, bash -c, docker
// compose run ...), and only the program that actually runs is matched against the known check
// runners. So `git log --grep="pnpm test"`, `Write-Host "pnpm test"`, `npm install vitest` or a
// PowerShell header in front of `Get-Content vitest.config.ts` are not test runs. Pure, and linear
// in the length of the command.

/** The check runners, by kind, in the order a command that names several is told by. */
const RUNNERS: { what: string; match: RegExp }[] = [
  { what: 'Type check', match: /\b(tsc|typecheck|type-check|mypy|pyright)\b/i },
  { what: 'Tests', match: /\b(node --test|vitest|jest|mocha|ava|playwright test|cypress run|pytest|py\.test|unittest|tox|nox|go test|cargo test|dotnet test|mvnw? (?:\S+ )*test|gradle\w* (?:\S+ )*test|rspec|phpunit|ctest|deno test|bun test)\b/i },
  { what: 'Tests', match: /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(test|tests|test:\S+|auto-test|e2e|check)\b/i },
  { what: 'Lint', match: /\b(eslint|biome (check|lint)|ruff( check)?|flake8|pylint|cargo clippy|clippy|golangci-lint|stylelint)\b|\b(npm|pnpm|yarn|bun)\s+(run\s+)?lint\b/i },
  { what: 'Build', match: /\b(npm|pnpm|yarn|bun)\s+(run\s+)?build\b|\b(vite build|next build|webpack|rollup -c|cargo build|go build|dotnet build|mvnw? (?:\S+ )*package|gradle\w* (?:\S+ )*build|make( all)?|cmake --build|msbuild)\b/i },
]
/** The same, matched only where the running program starts. */
const AT_START = RUNNERS.map((r) => ({ what: r.what, match: new RegExp(`^(?:${r.match.source})`, r.match.flags.replace('g', '')) }))

/** One command of a command line, where it sits, and what follows it (';', '&&', '|', '&' ...). */
interface Piece { text: string; start: number; end: number; sep: string }

/** The check a command line runs: which kind, the command that runs it, and where that command ends. */
interface RunPart {
  what: string
  /** A successful outer command can skip an optional script or a fallback entirely. */
  optional: boolean
  pipefail: boolean
  /** The command that runs the check, as written. */
  text: string
  /** The running program and its words, wrappers peeled off ("vitest run src/a.test.ts"). */
  core: string
  /** Where the first check command ends in the whole line: what comes after decides whose exit code the line has. */
  end: number
  /** Started in the background (`&`, Start-Job, start /b): its result was not waited for. */
  background: boolean
}

/** Splits a command line into the commands the shell runs one after another, minding quotes. */
function piecesOf(line: string, offset: number): Piece[] {
  const out: Piece[] = []
  let start = 0
  let quote = ''
  const push = (end: number, sep: string): void => {
    const text = line.slice(start, end)
    if (text.trim()) out.push({ text, start: offset + start, end: offset + end, sep })
  }
  for (let i = 0; i < line.length; ) {
    const ch = line[i]
    if (quote) {
      if (quote === '"' && (ch === '\\' || ch === '`') && i + 1 < line.length) i += 2
      else {
        if (ch === quote) quote = ''
        i++
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      i++
      continue
    }
    let n = 0
    if (ch === '\n' || ch === '\r' || ch === ';') n = 1
    else if (ch === '|') n = line[i + 1] === '|' || line[i + 1] === '&' ? 2 : 1
    else if (ch === '&') {
      if (line[i + 1] === '&') n = 2
      // 2>&1, >&2 and &> are redirections; an `&` that starts a command is PowerShell's call operator.
      else if (line[i - 1] !== '>' && line[i + 1] !== '>' && line.slice(start, i).trim()) n = 1
    }
    if (n) {
      push(i, line.slice(i, i + n))
      i += n
      start = i
    } else i++
  }
  push(line.length, '')
  return out
}

interface Word { value: string; start: number; quoted: boolean }

/** The words of one command, quotes taken off, with where each starts. */
function wordsOf(text: string): Word[] {
  const out: Word[] = []
  let i = 0
  while (i < text.length) {
    while (i < text.length && /\s/.test(text[i])) i++
    if (i >= text.length) break
    const start = i
    let value = ''
    let quoted = false
    while (i < text.length && !/\s/.test(text[i])) {
      const ch = text[i]
      if (ch === '"' || ch === "'") {
        quoted = true
        i++
        while (i < text.length && text[i] !== ch) {
          if (ch === '"' && (text[i] === '\\' || text[i] === '`') && /["\\`]/.test(text[i + 1] || '')) i++
          value += text[i++]
        }
        i++
      } else value += text[i++]
    }
    out.push({ value, start, quoted })
  }
  return out
}

/** A program's own name: no path, no extension, lower case. */
function nameOf(word: string): string {
  const w = word.replace(/^[({&]+/, '').replace(/[)}]+$/, '')
  return (w.split(/[\\/]/).pop() || '').toLowerCase().replace(/\.(exe|cmd|bat|ps1|js|mjs|cjs)$/, '')
}

const PMS = new Set(['npm', 'pnpm', 'yarn', 'bun'])
/** Flags of a package manager that take the next word as their value. */
const PM_VALUED = new Set(['--filter', '-f', '--prefix', '-c', '--dir', '--workspace', '--cwd', '--config'])
/** Programs that only start the next one: time, env, sudo ... */
const PASS_THROUGH = new Set(['&', 'call', 'time', 'nice', 'nohup', 'sudo', 'exec', 'builtin', 'stdbuf', 'xvfb-run', 'caffeinate', 'wsl', 'env', 'cross-env', 'cross-env-shell'])
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish', 'pwsh', 'powershell'])
const RUNS_IN = new Set(['poetry', 'pipenv', 'pdm', 'hatch', 'rye', 'uv', 'pixi', 'conda', 'mamba', 'micromamba', 'pipx'])
const PYTHONS = /^(python[\d.]*|py|pythonw)$/

/** Past the flags from k on; those in `valued` take the next word too. */
function pastFlags(ws: Word[], k: number, valued: Set<string> = new Set()): number {
  while (k < ws.length && /^-/.test(ws[k].value) && ws[k].value !== '--') {
    const flag = ws[k].value.toLowerCase()
    k += valued.has(flag) && !flag.includes('=') ? 2 : 1
  }
  return k
}

interface Found { cands: string[]; text: string; core: string; start: number; end: number; background: boolean; fallback?: boolean; pipefail?: boolean }

/** What one command really runs, with its wrappers peeled off. Several when it hands a whole line to another shell. */
function runsOf(piece: Piece, line: string, depth: number): Found[] {
  const ws = wordsOf(piece.text)
  let background = piece.sep === '&'
  let i = 0
  const inner = (k: number): Found[] => {
    // A shell given a line to run: the line is read as its own command line.
    if (depth > 3 || k >= ws.length) return []
    const w = ws[k]
    const at = piece.start + w.start
    const sub = k === ws.length - 1 ? (w.quoted ? { text: w.value, at: at + 1 } : { text: w.value, at }) : { text: piece.text.slice(w.start), at }
    return findRuns(sub.text, sub.at, depth + 1).map((f) => ({ ...f, background: f.background || background }))
  }
  for (let guard = 0; guard < 16 && i < ws.length; guard++) {
    const raw = ws[i].value
    if (!ws[i].quoted && /^[({]+$/.test(raw)) {
      i++
      continue
    }
    if (!ws[i].quoted && /^[A-Za-z_][A-Za-z0-9_]*=/.test(raw)) {
      i++ // FOO=bar before the program
      continue
    }
    const n = nameOf(raw)
    const next = ws[i + 1]?.value.toLowerCase()
    if (PASS_THROUGH.has(n) || raw === '&') {
      if (n === 'nohup') background = background || piece.sep === '&'
      i = pastFlags(ws, i + 1, new Set(['-u', '-n', '-g', '-c']))
    } else if (n === 'timeout') {
      i = pastFlags(ws, i + 1, new Set(['-s', '-k', '--signal', '--kill-after']))
      if (/^\d/.test(ws[i]?.value || '')) i++
    } else if (n === 'dotenv') {
      const dash = ws.findIndex((w, k) => k > i && w.value === '--')
      i = dash > 0 ? dash + 1 : pastFlags(ws, i + 1, new Set(['-e', '-c', '-v']))
    } else if (n === 'command') {
      if (next === '-v') return [] // names the program, runs nothing
      i++
    } else if (n === 'cmd' && next && /^\/[ck]$/.test(next)) {
      return inner(i + 2)
    } else if (SHELLS.has(n)) {
      let k = i + 1
      while (k < ws.length && /^-/.test(ws[k].value)) {
        const f = ws[k].value.toLowerCase()
        if (/^-[a-z]*c$/.test(f) || f === '-command' || f === '--command') return inner(k + 1)
        k++
      }
      return [] // a script file, or encoded: what it runs is not in the record
    } else if (n === 'invoke-expression' || n === 'iex') {
      return inner(i + 1)
    } else if (n === 'start-job' || n === 'start-threadjob') {
      background = !/\b(Wait-Job|Receive-Job\b[^|;]*-Wait)\b/i.test(line)
      i = pastFlags(ws, i + 1, new Set(['-name', '-argumentlist']))
      if (/^-scriptblock$/i.test(ws[i]?.value || '')) i++
    } else if (n === 'start' && next && /^\//.test(next)) {
      background = background || !ws.some((w) => /^\/wait$/i.test(w.value))
      i++
      while (i < ws.length && /^\//.test(ws[i].value)) i++
    } else if (n === 'npx' || n === 'bunx' || n === 'pnpx' || n === 'uvx') {
      i = pastFlags(ws, i + 1, new Set(['-p', '--package', '--from', '--with']))
    } else if (RUNS_IN.has(n) && next === 'run') {
      i = pastFlags(ws, i + 2, new Set(['-n', '--name', '-p', '--prefix', '--with', '--python', '-e', '--env', '--group', '--extra', '--package']))
      if (ws[i]?.value === '--') i++
    } else if (n === 'bundle' && next === 'exec') {
      i += 2
    } else if (PYTHONS.test(n)) {
      let k = i + 1
      while (k < ws.length && /^-/.test(ws[k].value) && ws[k].value !== '-m' && ws[k].value !== '-c') k += /^-[XW]$/.test(ws[k].value) ? 2 : 1
      if (ws[k]?.value === '-c') return [] // a line of code: whatever it mentions, it is not a check run
      if (ws[k]?.value !== '-m') break
      i = k + 1
    } else if (n === 'node' || n === 'tsx' || n === 'ts-node') {
      let k = i + 1
      let test = false
      while (k < ws.length && /^-/.test(ws[k].value)) {
        const f = ws[k].value
        if (/^(-e|-p|-pe|--eval|--print)(=|$)/.test(f)) return []
        if (f === '--test') test = true
        k += /^(-r|--require|--import|--loader|-C|--conditions)$/.test(f) ? 2 : 1
      }
      if (test) {
        const rest = ws.slice(i + 1).map((w) => w.value).filter((v) => v !== '--test')
        return [{ cands: [['node --test', ...rest].join(' ')], text: piece.text, core: ['node --test', ...rest].join(' '), start: piece.start, end: piece.end, background }]
      }
      if (k >= ws.length) break
      i = k // node path/to/jest.js: the script is the program
    } else if (n === 'docker' || n === 'podman' || n === 'docker-compose') {
      let k = i + 1
      if (ws[k]?.value === 'compose') k++
      if (!/^(run|exec)$/.test(ws[k]?.value || '')) break
      k = pastFlags(ws, k + 1, new Set(['-e', '--env', '-w', '--workdir', '-u', '--user', '--name', '-v', '--volume', '-p', '--publish', '--entrypoint', '--env-file', '--network', '-l', '--label']))
      i = k + 1
    } else if (PMS.has(n)) {
      // pnpm exec X, pnpm dlx X, yarn dlx X, npm exec -- X: X is the program.
      let k = pastFlags(ws, i + 1, PM_VALUED)
      if (ws[k]?.value === 'workspace') k = pastFlags(ws, k + 2, PM_VALUED)
      const sub = ws[k]?.value
      if (sub === 'exec' || sub === 'dlx' || sub === 'x') {
        i = pastFlags(ws, k + 1, PM_VALUED)
        if (ws[i]?.value === '--') i++
        continue
      }
      const rest = ws.slice(k).map((w) => w.value)
      const own = rest[0] === 'run' || rest[0] === 'run-script' ? rest.slice(1) : rest
      return [{ cands: [[n, ...ws.slice(i + 1).map((w) => w.value)].join(' '), [n, ...rest].join(' '), own.join(' ')], text: piece.text, core: [n, ...rest].join(' '), start: piece.start, end: piece.end, background }]
    } else break
  }
  if (i >= ws.length) return []
  const core = [nameOf(ws[i].value), ...ws.slice(i + 1).map((w) => w.value)].join(' ')
  return [{ cands: [core], text: piece.text, core, start: piece.start, end: piece.end, background }]
}

function findRuns(line: string, offset: number, depth: number): Found[] {
  let fallback = false
  let pipefail = false
  return piecesOf(line, offset).flatMap((p) => {
    const option = /^\s*set\s+([-+])[a-z]*o\s+pipefail\s*$/.exec(p.text)
    if (option && !fallback) pipefail = option[1] === '-'
    const found = runsOf(p, line, depth)
    for (const f of found) {
      if (fallback) f.fallback = true
      // Only a setting in the same shell changes the exit status of its pipelines.
      if (pipefail && f.start === p.start) f.pipefail = true
    }
    if (p.sep !== '|' && p.sep !== '|&') fallback = p.sep === '||'
    return found
  })
}

/** Listing, describing or planning the checks instead of running them. */
const NOT_RUN = /\s(--help|-h|--version|--listTests|--list-tests|--list|-list|--listFilesOnly|--collect-only|--co|--dry-run|--dryRun|--showConfig|--show-config|--no-run|--init|--fixtures|--markers)(?=\s|=|$)/i
/** Whether a check command only lists, describes or plans the checks. */
function listsOnly(text: string, core = ''): boolean {
  return NOT_RUN.test(` ${text}`) || /^vitest list\b/i.test(core)
}

/**
 * The check a command line really runs, or null when it runs none: naming a runner in a string,
 * a commit message, a path or an install is not running it. When it runs several, the kind is told
 * in the order of RUNNERS (a type check, then tests, lint, build), as before.
 */
function runPart(command: string): RunPart | null {
  if (!command || !command.trim()) return null
  const found = findRuns(command, 0, 0)
  const kinds = found.map((f) => AT_START.find((r) => f.cands.some((c) => r.match.test(c)))?.what)
  let best = -1
  let first = -1
  for (let k = 0; k < found.length; k++) {
    const what = kinds[k]
    if (!what) continue
    if (first < 0) first = k
    const rank = RUNNERS.findIndex((r) => r.what === what)
    const bestRank = best < 0 ? Infinity : RUNNERS.findIndex((r) => r.what === kinds[best])
    // The highest kind wins; within a kind, a command that really runs beats one that only lists.
    if (rank < bestRank || (rank === bestRank && listsOnly(found[best].text, found[best].core) && !listsOnly(found[k].text, found[k].core))) best = k
  }
  if (best < 0) return null
  const f = found[best]
  const optional = !!f.fallback || /(?:^|\s)--if-present(?:=true)?(?=\s|$)/i.test(f.text)
  return { what: kinds[best] as string, text: f.text, core: f.core, end: found[first].end,
    background: f.background, optional, pipefail: !!found[first].pipefail }
}

/**
 * A test, build, lint or type-check run, told from its command. null for any other command: one
 * that only names, installs, lists the files of or echoes a runner is not a run (runPart).
 */
export function runOf(command: string): string | null {
  return runPart(command)?.what || null
}

/** How many lines at the end of a run's output are read for its result line. */
const TAIL_LINES = 40

/**
 * The line of a run's output that says how it went ("12 passed", "3 failed", "0 errors"), when there is one.
 * Failures come first, wherever they are: in the last lines, or as a runner's own failure total further
 * up (a long log after it must not hide it). Then a run in which nothing was tested (no tests found, all
 * skipped, none selected), then the count of passes. One pass over the output.
 */
export function runSummary(output: string): string | undefined {
  const lines = output.split(/\r?\n/).map((l) => l.replace(/\u001b\[[0-9;]*m/g, '').trim()).filter(Boolean)
  const from = Math.max(0, lines.length - TAIL_LINES)
  const clip = (l: string, re: RegExp): string => {
    const start = Math.max(0, l.search(re) - 50)
    return l.slice(start, start + 140)
  }
  for (let i = lines.length - 1; i >= from; i--) if (failLine(lines[i])) return clip(lines[i], FAILS)
  for (let i = from - 1; i >= 0; i--) if (FAIL_TOTAL.test(lines[i])) return lines[i].slice(0, 140)
  for (let i = lines.length - 1; i >= from; i--) if (noneLine(lines[i])) return clip(lines[i], /\S/)
  for (let i = lines.length - 1; i >= from; i--) {
    const l = lines[i]
    if (PASSES.test(l) || /\b\d+\s+(passed|passing|failed|failing|errors?|tests?)\b/i.test(l) || /\b(passed|failed)[, ]+\d+/i.test(l)) return l.length > 140 ? l.slice(0, 139) + '…' : l
  }
  // "[no test files]" for one package says nothing about the others; alone, it says nothing ran.
  for (let i = lines.length - 1; i >= from; i--) if (NO_FILES.test(lines[i])) return lines[i].slice(0, 140)
  return undefined
}

// ───────────── what a run really showed ─────────────

/** How a check run ended, as far as the record shows. */
export type RunState = 'passed' | 'failed' | 'unknown' | 'not-run'

/** A check suite at the end of a stretch of work. */
export interface CheckRun {
  /** Tests, Build, Lint, Type check. */
  what: string
  command: string
  state: RunState | 'stale'
  /** The line of output that says how it went, when there was one. */
  summary?: string
  /** Why it is not a plain pass or fail, in words. */
  why?: string
  by: string
  ts: number
}

/** Output that says nothing was tested. */
const NO_TESTS = /^# tests 0$|\b(no tests? (were |was )?(found|ran|run|to run|collected|executed)|no test files? found|no test suites? found|collected 0 items|ran 0 tests|0 tests? (passed|ran|run|executed)|tests?:?\s+0 (passed|total))\b/i
/** Output that counts failures above zero. */
const FAILS = /\b[1-9]\d*\s+(failed|failing|failures?|errors?)\b|\b(failed|failures|errors)\s*[:=]\s*[1-9]\d*\b|^# fail [1-9]\d*\b|^\s*FAIL\b|\bFound [1-9]\d* errors?\b/i
/** Output that counts passes above zero. */
const PASSES = /\b[1-9]\d*\s+(passed|passing|tests? passed|tests? ok)\b|^# pass [1-9]\d*\b|^\s*(ok|PASS)\b|\bFound 0 errors\b|\b0 errors?\b/i
/** A line that names a test that passed ("✓ shows 2 failed payments"): its words are the test's name, not a count. */
const PASS_MARK = /^(✓|✔|√|ok\b|PASS\b)/
/** A runner's own failure total, as it prints it. Read anywhere in the output, so only in these exact shapes. */
const FAIL_TOTAL = /^(?:(?:Tests?|Test Files|Test Suites|Suites):?\s+.*\b[1-9]\d*\s+failed\b|[1-9]\d*\s+(?:failed|failing)(?:$|\s*[,;|(]|\s+\d)|=+ .*\b[1-9]\d* (?:failed|errors?)\b.* =+$|# fail [1-9]\d*$|FAILED \((?:failures|errors)=[1-9]|test result: FAILED\b|Found [1-9]\d* errors?\b|--- FAIL\b|FAIL(?:\s|$)|✖ [1-9]\d* problems?\b)/
/** "[no test files]": one package of several had none. */
const NO_FILES = /\[no test files\]/i
/** A line that counts failures. */
const failLine = (l: string): boolean => FAILS.test(l) && !PASS_MARK.test(l)
/**
 * A line that says the whole run tested nothing: no tests found, nothing selected, every test
 * skipped or pending. A mixed total ("2 skipped, 7 passed") is not one.
 */
function noneLine(l: string): boolean {
  if (/^No projects matched the filters?\b/i.test(l)) return true
  if (NO_TESTS.test(l) || /^0 passing\b/.test(l) || /^# pass 0$/.test(l) || /(^|[\s/])0 selected\b/.test(l)) return true
  const counted = /\b[1-9]\d*\s+(passed|failed|errors?|xfailed|xpassed)\b/i.test(l)
  if (/^(Tests?|Test Files|Test Suites):?\s/.test(l) && /\b[1-9]\d*\s+(skipped|todo|pending)\b/.test(l) && !counted) return true
  return /^=+ .*\bin [\d.]+m?s\b.*=+$/.test(l) && /\b(skipped|deselected)\b/.test(l) && !counted
}
/** A result line that says nothing was tested. */
const noTests = (l: string): boolean => noneLine(l) || NO_FILES.test(l)

/**
 * Whether a run's exit code is its own. 'piped': its output went through `| tail` and the like, so
 * the exit is the last program's (unless pipefail is on). 'masked': `|| true`, `|| echo`, or a later
 * command after `;` decides the exit, so a failure would not show.
 */
export function exitOf(command: string): 'direct' | 'piped' | 'masked' {
  return commandExit(command, runPart(command))
}

function commandExit(command: string, part: RunPart | null): 'direct' | 'piped' | 'masked' {
  const end = part?.end ?? -1
  const rest = (end < 0 ? command : command.slice(end)).replace(/\d?>&\d|\d?>\s*\S+/g, ' ')
  if (part?.optional || /\|\|/.test(rest)) return 'masked'
  if (/;\s*\S|\n\s*\S|(^|[^&])&(?!&)\s*\S/.test(rest)) return 'masked'
  if (/(^|[^|])\|(?!\|)/.test(rest)) return part?.pipefail ? 'direct' : 'piped'
  return 'direct'
}

/**
 * What a check run showed, from its command, its exit and the line of output that says how it went.
 * A pass needs a run that could have failed and did not: a zero exit that is the run's own (or,
 * when the exit was hidden, a count of passes in the output), no failures counted, and some tests run.
 */
export function runVerdict(command: string, ok: boolean, summary?: string): { state: RunState; why?: string } {
  const part = runPart(command)
  if (part ? listsOnly(part.text, part.core) : listsOnly(command)) return { state: 'not-run', why: 'It only listed, described or planned the checks; nothing was run.' }
  const s = summary || ''
  const fails = failLine(s) || FAIL_TOTAL.test(s)
  const none = noTests(s)
  // Started in the background: the command came back before the run did. A failure seen is still one.
  if (part?.background) return fails ? { state: 'failed', why: `The output says "${s}".` } : { state: 'unknown', why: 'It was started in the background, so its result was not waited for.' }
  const exit = commandExit(command, part)
  if (exit === 'direct') {
    if (!ok && !none) return { state: 'failed' }
    if (fails) return { state: 'failed', why: `The output says "${s}", although the command ended without an error.` }
    if (none) return { state: 'unknown', why: `No tests ran ("${s}").` }
    return { state: 'passed' }
  }
  if (fails) return { state: 'failed', why: `The output says "${s}".` }
  if (none) return { state: 'unknown', why: `No tests ran ("${s}").` }
  if (!ok) return { state: 'failed' }
  if (part?.optional && !PASSES.test(s)) return { state: 'unknown', why: 'The command could have skipped this check. No pass count was recorded.' }
  if (exit === 'masked' && /(?:\|\||[;\n])\s*(?:echo|printf|write-(?:host|output))\b/i.test(command.slice(part?.end ?? 0))) {
    return { state: 'unknown', why: 'A later command could have printed the result and hidden a failure.' }
  }
  if (PASSES.test(s)) return { state: 'passed', why: `Read from its output ("${s}"): its exit code was not its own.` }
  return { state: 'unknown', why: exit === 'piped' ? 'Its output went through a pipe, so the exit code was not its own, and no count of passes was seen.' : 'The command would have ended without an error even if it failed ("|| …", or a later command decides the exit).' }
}

/**
 * Whether a check run passed, from its exit and the line of output that says how it went: a zero
 * exit with failures counted ("3 failed") or nothing tested ("no tests ran") is not a pass. Give the
 * command too when it is known: then a pipe or "|| true" that hid the exit is taken into account
 * as well (runVerdict), and listing or planning the checks is not a pass either.
 */
export function runPassed(ok: boolean, summary?: string, command?: string): boolean {
  if (command !== undefined) return runVerdict(command, ok, summary).state === 'passed'
  const s = summary || ''
  return ok && !failLine(s) && !FAIL_TOTAL.test(s) && !noTests(s)
}

/** The suite a check command runs, so a retry of the same one replaces it and a different one does not. */
export function suiteOf(command: string): string {
  const parts = command.replace(/\d?>&\d|\d?>\s*\S+/g, ' ').split(/\|\||\||;|\n/)
  const runner = parts.findIndex(p => runOf(p))
  return (runner < 0 ? command : parts.slice(0, runner + 1).join('; '))
    .replace(/\s+/g, ' ')
    .trim()
}

/** A later passing run covers an earlier one when it is the same command with fewer narrowing words (the whole suite after one file). */
function covers(broad: string, narrow: string): boolean {
  const a = broad.split(' ')
  const b = narrow.split(' ')
  return a.length <= b.length && a.every((w, i) => w === b[i])
}

// A package test script can refresh earlier green unit tests in the same project.
// It cannot clear failures or cover Python, browser tests or another project.
function refreshes(later: string, earlier: string): boolean {
  const dir = (s: string) => s.match(/^cd \S+ && /)?.[0] || ''
  const root = dir(later)
  return root === dir(earlier) && /^(npm|pnpm|yarn|bun)( run)? test$/i.test(later.slice(root.length))
    && /^(npx |pnpm exec |pnpm |yarn |bunx )?(vitest( run)?|jest|mocha)\s+\S/i.test(earlier.slice(root.length))
}

/** Files whose change does not make a test, build or lint run out of date: words and pictures. */
const NOT_CODE = /\.(md|mdx|markdown|txt|rst|adoc|png|jpe?g|gif|svg|webp|ico|pdf|log)$|(^|[\\/])(LICENSE|CHANGELOG|AUTHORS|NOTICE)$/i
export const codeFile = (path: string): boolean => !NOT_CODE.test(path)

/**
 * What the evidence proves about the work, for a model's record and a goal's check: 'pass' when
 * every check suite's final run passed on the final code, 'fail' when any failed, null when nothing
 * was checked or no result could be seen. A stale or unread run is not a pass.
 */
export function proofOf(e: Pick<Evidence, 'runs'>): 'pass' | 'fail' | null {
  const runs = e.runs || []
  if (runs.some((r) => r.state === 'failed')) return 'fail'
  const known = runs.filter((r) => r.state === 'passed' || r.state === 'stale')
  if (!known.length) return null
  return known.every((r) => r.state === 'passed') && runs.every((r) => r.state === 'passed' || r.state === 'not-run') ? 'pass' : null
}

// A bounded view across rounds without sending command output or paths to the checker.
export function goalEvidence(e: Evidence): string {
  // Reviews handed out as such, as they stand now: a rejection must reach the checker even when no file step or check is on record.
  const reviews = (e.reviewed || []).filter((r) => r.standing && !r.unnamed && !r.earlier)
  if (!e.runs?.length && !e.changed.length && !reviews.length) return ''
  const counts = new Map<string, number>()
  for (const run of e.runs || []) {
    const key = run.what + ' ' + run.state
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const checks = [...counts].map(([key, n]) => n + ' × ' + key).join(', ')
  const stands = new Map<string, number>()
  for (const r of reviews) stands.set(STANDING[r.standing as ReviewStanding].label.toLowerCase(), (stands.get(STANDING[r.standing as ReviewStanding].label.toLowerCase()) || 0) + 1)
  const gaps = e.uncertain.filter((u) => reviewDoubt(u.what)).length
  return [e.changed.length + ' files changed', checks || 'No automated checks recorded', stands.size ? 'Reviews: ' + [...stands].map(([label, n]) => n + ' × ' + label).join(', ') : '', gaps ? gaps + ' review gaps recorded' : ''].filter(Boolean).join('. ')
}

const SECRET_PAIR = /\b([A-Za-z0-9_.-]*(?:api[_-]?key|apikey|token|secret|passwd|password|pwd|authorization|credential|private[_-]?key|access[_-]?key|session[_-]?id|cookie)[A-Za-z0-9_.-]*)(["']?\s*[:=]\s*)(?:bearer\s+)?("[^"]*"|'[^']*'|[^\s"',;&|]+)/gi
const SECRET_SHAPES = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
]
/** A long run of letters and digits with no spaces: a key far more often than prose, unless it reads as words (see readable). */
const LONG_RUN = /\b(?=[A-Za-z0-9+/_-]*\d)(?=[A-Za-z0-9+/_-]*[A-Za-z])[A-Za-z0-9+/_-]{40,}={0,2}\b/g

/**
 * A branch name or a path, such as fix/issue-142-annual-toggle-shows-monthly-prices: three or more
 * parts between separators, each a word (perhaps ending in a short number, like utf8 or v2) or a
 * short number. A key is one jumble of letters and digits, so it never reads this way.
 */
function readable(run: string): boolean {
  const parts = run.replace(/=+$/, '').split(/[-_/+]+/).filter(Boolean)
  return parts.length >= 3 && parts.every((p) => p.length <= 24 && /^(?:[A-Za-z]+\d{0,3}|\d{1,4})$/.test(p))
}

/** Text made safe to write down: anything that looks like a key, token or password is taken out. */
export function redact(text: string): string {
  let s = text.replace(SECRET_PAIR, (_m, k: string, sep: string) => `${k}${sep}[hidden]`)
  for (const re of SECRET_SHAPES) s = s.replace(re, '[hidden]')
  return s.replace(LONG_RUN, (m: string, at: number, all: string) => {
    if (readable(m)) return m
    // A file path (it follows a slash: /var/folders/…/Guides/Note.md) is judged one folder at a time, so only a
    // key-shaped folder name is hidden and the rest of the path stays readable. A macOS temp folder used to hide
    // the whole path, so the trace lost which file was read.
    if (at > 0 && all[at - 1] === '/' && m.includes('/')) return m.split('/').map((part) => (part.length >= 16 && /\d/.test(part) && /[A-Za-z]/.test(part) && !readable(part) ? '[hidden]' : part)).join('/')
    return '[hidden]'
  })
}

const clipLine = (s: string, max: number): string => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

/** A step's input in one safe line. */
export function inputLine(name: string, input: unknown): string {
  if (input == null) return ''
  if (typeof input === 'string') return clipLine(redact(input), 300)
  const o = input as Record<string, unknown>
  const pick = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'prompt', 'description', 'summary', 'title', 'to', 'name'].filter((k) => typeof o[k] === 'string' && o[k])
  const text = pick.length ? pick.map((k) => (pick.length === 1 || k === 'command' ? String(o[k]) : `${k}: ${String(o[k])}`)).join(' · ') : JSON.stringify(o, (k, v) => (typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)}…` : k === 'content' || k === 'new_string' || k === 'old_string' ? undefined : v))
  return clipLine(redact(text || name), 300)
}

/** A recorded step in a person's words: "Writing b.ts", never a tool's own name. `line` is what inputLine kept of its input. */
export function stepWords(name: string, line: string, running: boolean): string {
  const input: Record<string, string> = {}
  const parts = line.split(' · ').map((x) => /^([a-z_]+): (.+)$/.exec(x))
  if (parts.every((m) => m)) for (const m of parts) input[m![1]] = m![2]
  else if (!/^[{[]/.test(line)) for (const k of ['file_path', 'pattern', 'query', 'url', 'title', 'to', 'name', 'description', 'prompt']) input[k] = line
  const words = toolLine(name, input, running)
  return words.length > 120 ? `${words.slice(0, 119)}…` : words
}

/** The command of a shell step, or undefined when it is not one. */
export function commandOf(name: string, input: unknown): string | undefined {
  if (!SHELL_TOOLS.has(name)) return undefined
  const c = (input as { command?: unknown } | null)?.command
  return typeof c === 'string' && c.trim() ? clipLine(redact(c), 600) : undefined
}

/** The files a step wrote or changed. */
export function pathsOf(name: string, input: unknown, limit = 40): string[] {
  if (!FILE_TOOLS.has(name) || !input || typeof input !== 'object') return []
  const o = input as Record<string, unknown>
  const out: string[] = []
  for (const k of ['file_path', 'path', 'notebook_path']) if (typeof o[k] === 'string' && o[k]) out.push(o[k] as string)
  if (Array.isArray(o.changes)) for (const c of o.changes as Record<string, unknown>[]) if (typeof c?.path === 'string') out.push(c.path)
  return [...new Set(out)].slice(0, limit)
}

/** The page a step opened or the search it made. */
export function urlOf(name: string, input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return undefined
  const o = input as Record<string, unknown>
  if (typeof o.url === 'string' && /^https?:/i.test(o.url)) return clipLine(redact(o.url), 300)
  if (/search/i.test(name) && typeof o.query === 'string') return `search: ${clipLine(redact(o.query), 200)}`
  return undefined
}

// ───────────── drawing the evidence ─────────────

const same = (a: string, b: string): boolean => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()

/** What a reply itself says it did not check: sentences after "Not checked:", and plain admissions. */
export function admitted(said: string): string[] {
  const out: string[] = []
  const text = said.replace(/\*\*/g, '')
  // Up to the end of the sentence: a full stop followed by a new sentence, or the end of the line.
  for (const m of text.matchAll(/\bnot (?:checked|verified|tested)\s*:\s*([^\n]+?)(?=\.\s+[A-Z]|\.?\s*(?:\n|$))/gi)) {
    const s = m[1].trim().replace(/[.;]\s*$/, '')
    if (s && !/^(nothing|none|n\/a|-)\b/i.test(s)) out.push(s)
  }
  for (const m of text.matchAll(/[^.\n]*\b(?:could not|couldn't|was not able to|wasn't able to|unable to|did not|didn't|have not|haven't)\s+(?:run|test|verify|check|reproduce|open|build)[^.\n]*/gi)) {
    const s = m[0].trim()
    if (s.length > 12 && !out.some((x) => x.includes(s) || s.includes(x))) out.push(s)
  }
  for (const m of text.matchAll(/[^.\n]*\b(?:should (?:now )?(?:work|pass|be fixed)|untested|not been tested)\b[^.\n]*/gi)) {
    const s = m[0].trim()
    if (s.length > 12 && !out.some((x) => x.includes(s) || s.includes(x))) out.push(s)
  }
  return out.slice(0, 6).map((s) => (s.length > 220 ? `${s.slice(0, 219)}…` : s))
}

/**
 * A title that reads like a review. It makes nothing a review: only whoever hands a task out can
 * (Task.review). It is used for one thing, and only against the work: the report of such a task,
 * handed out without the role (or from before there was one), is still read for the gaps it names,
 * and listed as having given no verdict. It can never approve anything.
 */
export const REVIEW_TASK = /\b(review|judge|judging|critique|critic|verify|verification|audit|fact-check|second opinion|assess|evaluate|inspect)/i

/**
 * What a review names as open: gaps, missing tests, problems, risks, plus what it admits it did
 * not check. Lines that say there is nothing ("no problems found") do not count.
 */
export function gapsIn(report: string): string[] {
  const out: string[] = []
  const text = report.replace(/\*\*/g, '').replace(/`/g, '')
  const pieces = text.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean)
  for (const p of pieces) {
    if (!/\b(gaps?|missing|no tests?|not covered|uncovered|untested|not tested|(?:does not|doesn't|do not|don't) handle|fails? to|issues?|bugs?|risks?|concerns?|problems?|could break|breaks|wrong|incorrect|edge case)\b/i.test(p)) continue
    if (/\b(no|nothing|none|zero|without)\b[^.:]{0,40}\b(issues?|problems?|concerns?|bugs?|risks?|gaps?|blockers?|block)\b(?![^.]*:)/i.test(p) && !/:/.test(p)) continue
    const s = p.replace(/^(?:one |a |another )?(?:gap|issue|problem|risk|concern)\s*:\s*/i, '').replace(/[.;]\s*$/, '')
    if (s.length > 8 && !out.some((x) => x === s)) out.push(s.length > 220 ? `${s.slice(0, 219)}…` : s)
  }
  for (const a of admitted(report)) if (!out.some((x) => x.includes(a) || a.includes(x))) out.push(a)
  return out.slice(0, 6)
}

// The lines a review leaves under "Not verified", and whose review each is. One vocabulary, so the
// one-line summary, the doubts in words and the goal's checker all tell them apart the same way.
const ASKED = /^(.+) asked for changes$/
const NAMED_GAP = /^(.+)'s review named a gap$/
const NO_VERDICT = /^(.+)'s review gave no verdict$/
const COULD_NOT = /^(.+) could not verify the work$/
const NOT_INDEPENDENT = /^(.+)'s review was not independent$/
const CHANGED_AFTER = /^Changed after (.+) accepted it$/
const VERSION_UNCHECKED = /^Could not verify the version reviewed by (.+)$/
const REVIEW_DOUBTS = [ASKED, NAMED_GAP, NO_VERDICT, COULD_NOT, NOT_INDEPENDENT, CHANGED_AFTER, VERSION_UNCHECKED]
const reviewDoubt = (what: string): boolean => REVIEW_DOUBTS.some((re) => re.test(what))
/**
 * A goal that was marked met by something other than a fresh checker: the lead's own report, a
 * scripted check, or a record from before the app kept who checked. True of all of them as worded.
 */
export const GOAL_UNCHECKED = 'The goal was marked met without an independent check on record'
/** Why a task that needs an accepted review has not started (TaskHold.why), in a sentence. */
const HELD_WHY: Record<string, string | undefined> = {
  'needs changes': 'The review asked for changes.',
  unverified: 'The review gave no verdict.',
  stale: 'The work changed after it was accepted.',
  'not independent': 'The review was not independent.',
}

const texts = (v: unknown, max: number, each: number): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, max).map((x) => (x.length > each ? `${x.slice(0, each - 1)}…` : x)) : []

/**
 * A review as a task's row keeps it. `review` is the task's own (Task.review), read without trusting
 * its shape, since a row is written from whatever is stored. `report` is the report as the task holds
 * it: what it found and what it left open are taken from all of it, before the row's own copy is cut
 * to 1,600 characters. `cut`: what the part the task itself did not keep said (Task.resultCut).
 */
export function traceReview(review: unknown, report?: string, o: { cut?: string[]; whole?: boolean } = {}): TraceReview | undefined {
  if (!review || typeof review !== 'object') return undefined
  const r = review as Record<string, unknown>
  const out: TraceReview = { of: texts(r.of, 20, 60) }
  const files = texts(r.files, 40, 400)
  if (files.length) out.files = files
  if (typeof r.replaces === 'string' && r.replaces) out.replaces = r.replaces.slice(0, 60)
  if (typeof r.verdict === 'string' && (REVIEW_VERDICTS as readonly string[]).includes(r.verdict)) out.verdict = r.verdict as ReviewVerdict
  if (typeof r.independent === 'boolean') out.independent = r.independent
  if (r.stale === true) out.stale = true
  const v = r.version as Record<string, unknown> | null | undefined
  if (v && typeof v === 'object') {
    if (typeof v.at === 'number') out.at = v.at
    if (typeof v.digest === 'string' && v.digest) out.digest = v.digest.slice(0, 80)
    const read = (Array.isArray(v.files) ? v.files : []).filter((f): f is { path: string; sha256: string; bytes?: unknown } => !!f && typeof f === 'object' && typeof (f as { path?: unknown }).path === 'string' && typeof (f as { sha256?: unknown }).sha256 === 'string')
    if (read.length) out.version = read.slice(0, 40).map((f) => ({ path: f.path.slice(0, 400), sha256: f.sha256.slice(0, 64), bytes: typeof f.bytes === 'number' ? f.bytes : -1 }))
    const missing = texts(v.missing, 20, 400)
    if (missing.length) out.missing = missing
  }
  const said = (report || '').trim()
  if (said) {
    // Why there is no verdict is only known from a report that is all there.
    if (o.whole !== false && out.verdict !== 'accept' && out.verdict !== 'needs changes') {
      const reading = readVerdict(said)
      if (!reading.verdict && reading.why) out.why = reading.why
    }
    const findings = redact(reviewFindings(said))
    if (findings) out.findings = findings
  }
  const gaps: string[] = []
  // A gap named on the outcome or verdict line itself is kept without that line's label.
  const unlabelled = (g: string): string => g.replace(/^(?:outcome|verdict)\s*[:–—-]\s*(?:needs[\s_-]+changes|unverified|accept|done|partial(?:ly)?|blocked)?[\s.,;:(–—-]*/i, '').trim()
  // A review that did not accept keeps every line that names a failed check or missing evidence, as a handoff does
  // (caveatsIn). One that accepted keeps only what it names as open: its acceptance is not read against its own words.
  const named = said ? [...gapsIn(said), ...(out.verdict === 'accept' ? [] : caveatsIn(said, 6, 220))] : []
  for (const g of [...named, ...texts(o.cut, 6, 220)].map((x) => redact(unlabelled(x)))) if (g.length > 8 && !gaps.some((x) => x.includes(g) || g.includes(x))) gaps.push(g)
  if (gaps.length) out.gaps = gaps.slice(0, 8)
  return out
}

type TaskRow = Extract<TraceRecord, { t: 'task' }>

/** Each task as the whole record leaves it: its latest row, who has it, and the stretch it last ran in. */
interface TaskSpan { last: TaskRow; from: number; to: number }
function taskSpans(records: TraceRecord[]): Map<string, TaskSpan> {
  const out = new Map<string, TaskSpan>()
  for (const r of records) {
    if (r.t !== 'task') continue
    const s = out.get(r.id)
    if (!s) out.set(r.id, { last: r, from: r.status === 'running' ? r.ts : Infinity, to: r.status === 'running' || r.status === 'queued' ? Infinity : r.ts })
    else {
      s.last = r
      if (r.status === 'running') {
        s.from = r.ts
        s.to = Infinity
      } else if (r.status !== 'queued' && s.to === Infinity) s.to = r.ts
    }
  }
  return out
}

/** Text without the marks that only dress it, to tell whether one passage says what another already did. */
const unmarked = (s: string): string => s.replace(/[*`]/g, '').replace(/\s+/g, ' ')
const slashed = (p: string): string => p.replace(/\\/g, '/').toLowerCase()
/** The same file, whether both name it whole or one names it from a folder further up. */
function sameFile(a: string, b: string): boolean {
  const x = slashed(a)
  const y = slashed(b)
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`)
}
const fileName = (p: string): string => p.replace(/\\/g, '/').split('/').filter(Boolean).pop() || p
/** The first thing a review found, in a line. */
function firstSaid(findings: string | undefined): string {
  const line = (findings || '').split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/[*`]/g, '').trim()).find(Boolean) || ''
  return line.length > 140 ? `${line.slice(0, 139)}…` : line
}

/**
 * What the record itself shows against a review that otherwise stands. `owns`: the reviewer has one
 * of the tasks under review. `wrote`: the reviewer itself changed a file of the work (one it was
 * handed, or one the reviewed tasks' owners wrote while they worked on them), which makes it part of
 * the work. `changed`: a file step, after the review took its version, on a file it was handed, or,
 * when it was handed tasks and no file, on one those tasks' owners wrote. A change by a command or by
 * hand leaves no file step: digests of the files themselves, taken again whenever the approval is
 * relied on or shown, catch those. `again`: a task under review was worked on again after that
 * version was taken. `report`: its stored report is no longer the one it had then (the row keeps the
 * start of it; the tracer compares the whole of it as the hub holds it).
 */
function againstReview(records: TraceRecord[], spans: Map<string, TaskSpan>, id: string, rv: TraceReview): { changed?: string; wrote?: string; owns?: string; again?: string; report?: string } {
  const me = spans.get(id)
  if (!me) return {}
  const reviewer = me.last.to
  const owned = rv.of.find((t) => spans.get(t)?.last.to === reviewer)
  if (owned) return { owns: owned }
  const named = rv.version?.length ? rv.version.map((f) => f.path) : rv.files || []
  const reviewedSpans = rv.of.map((t) => spans.get(t)).filter((s): s is TaskSpan => !!s)
  // When the version was taken: as the hub recorded it, else when the review began, else when it ended.
  const since = rv.at ?? (me.from === Infinity ? me.to : me.from)
  const steps: { agent: string; ts: number; paths: string[] }[] = []
  for (const r of records) if (r.t === 'tool' && r.ok && r.paths?.length) steps.push({ agent: r.agent, ts: r.ts, paths: r.paths })
  // What the reviewed tasks' owners wrote while they worked on them, up to that version: the work itself.
  const made: string[] = []
  for (const r of steps) {
    if (r.ts > since || made.length >= 400) continue
    if (reviewedSpans.some((s) => r.agent === s.last.to && r.ts >= s.from && r.ts <= s.to)) made.push(...r.paths)
  }
  const isNamed = (p: string): boolean => named.some((w) => sameFile(w, p))
  const isMade = (p: string): boolean => made.some((w) => sameFile(w, p))
  // The reviewer changed part of the work itself, before its review or during it.
  for (const r of steps) {
    if (r.agent !== reviewer || r.ts > me.to) continue
    const mine = r.paths.find((p) => isNamed(p) || isMade(p))
    if (mine) return { wrote: mine }
  }
  // The version under review is the files it was handed; a review of tasks alone is of what those tasks wrote.
  const watched = named.length ? isNamed : isMade
  for (const r of steps) {
    if (r.ts <= since) continue
    const hit = r.paths.find(watched)
    if (hit) return { changed: hit }
  }
  // The tasks under review themselves: what they reported is part of the version (ReviewVersion.reports).
  for (const t of rv.of) {
    let was: TaskRow | undefined
    let now: TaskRow | undefined
    let again = false
    for (const r of records) {
      if (r.t !== 'task' || r.id !== t) continue
      if (r.ts <= since) was = r
      else {
        now = r
        if (r.status === 'running') again = true
      }
    }
    // Nothing written about it since, or nothing from before to hold it against: the record says nothing.
    if (!was || !now) continue
    if (again) return { again: t }
    if (was.reportHash && now.reportHash ? now.reportHash !== was.reportHash : (now.result || '') !== (was.result || '')) return { report: t }
  }
  return {}
}

/** A review as it stands now, when whoever reads the evidence knows more than the record: the task as the hub holds it, and files read again. */
export interface ReviewNow extends ReviewState {
  /** A current version could not be established, independently of the reviewer's verdict. */
  unavailable?: boolean
  /** A reviewed file that is no longer what was accepted. */
  changed?: string
  /** A task under review whose stored report is no longer the one that was reviewed, by its title. */
  report?: string
}

/** What a stretch of the record is the evidence of, when the reader knows: without it everything in the stretch counts. */
export interface EvidenceBound {
  /**
   * The evidence is about this task. Of the tasks in the stretch only it, what was handed out under
   * it and reviews of those are read: a task between others that ran at the same time says nothing
   * about this one, good or bad.
   */
  task?: string
  /**
   * The person's messages the reply is there for (the cause its turn was started with, Hub.causeOf).
   * Work in the stretch that the record says is there for other messages, or for a goal or a loop,
   * is left out: a review or a test run that belongs to an earlier request does not speak for this
   * one because it ended late. Used only where no task is given.
   */
  request?: string[]
}

/**
 * What a reply is there for, as the record has it: the messages its own turn was started for, and,
 * for a teammate answering a task, that task. Either may be missing (a record from before this was
 * kept): then nothing is bound by it.
 */
export function replyBound(records: TraceRecord[], accountId: string, itemId: string): EvidenceBound {
  const end = records.findIndex((r) => r.t === 'turn-end' && r.agent === accountId && r.item === itemId)
  if (end < 0) return {}
  const out: EvidenceBound = {}
  let own = true
  for (let i = end; i >= 0; i--) {
    const r = records[i]
    if (r.t !== 'turn-start' || r.agent !== accountId) continue
    // The turn that ended with this reply says which messages the reply is there for.
    if (own) {
      if (r.cause?.length) out.request = r.cause
      own = false
    }
    // Where the piece of work began (replySpan): a task makes the reply that task's.
    if (r.kind === 'user' || r.kind === 'task') {
      if (r.kind === 'task' && r.task) out.task = r.task
      break
    }
  }
  return out
}

/**
 * The records of a stretch that belong to some other piece of work, by what the record itself says.
 * For evidence about one task: every task that is neither it, nor handed out under it, nor a review
 * of those, and every turn an agent ran for such a task. For a reply: every task and every agent's
 * turn that is there for another message of the person, or for a goal or loop, than the reply is.
 * What the record does not say (a row from before this was kept, a task without a request) is kept,
 * so this only ever takes away what is known to be someone else's: a review of another task that
 * ended in the same minutes, a test run for an earlier request.
 */
function elsewhere(records: TraceRecord[], from: number, to: number, agents: Set<string> | undefined, bound: EvidenceBound): Set<TraceRecord> | undefined {
  const inside = (r: TraceRecord): boolean => r.ts >= from && r.ts <= to
  const out = new Set<TraceRecord>()
  if (bound.task) {
    // Each task as its rows have it: where it began, the task it was handed out under, and what it reviews.
    const tasks = new Map<string, { began: TaskRow; parent?: string; of?: string[] }>()
    for (const r of records) {
      if (r.t !== 'task') continue
      const t = tasks.get(r.id) || { began: r }
      if (r.parent) t.parent = r.parent
      if (r.review) t.of = r.review.of
      tasks.set(r.id, t)
    }
    const tree = new Set<string>([bound.task])
    for (let grew = true; grew; ) {
      grew = false
      for (const [id, t] of tasks) {
        if (tree.has(id)) continue
        // Handed out under it: its row says under which task it was. One that says nothing was, when one of the task's own agents handed it out while the task ran.
        const under = t.parent ? tree.has(t.parent) : !!agents?.has(t.began.from) && inside(t.began)
        // A review belongs to what it names. One of other tasks is not part of this one, whoever handed it out.
        if (t.of?.length ? t.of.some((x) => tree.has(x)) : under) {
          tree.add(id)
          grew = true
        }
      }
    }
    /** The task each agent's turn under way is for. */
    const on = new Map<string, string | undefined>()
    for (const r of records) {
      if (r.t === 'task') {
        if (inside(r) && !tree.has(r.id)) out.add(r)
        continue
      }
      if (r.t === 'turn-start') on.set(r.agent, r.task)
      if (!inside(r) || !('agent' in r) || !r.agent) continue
      const task = on.get(r.agent)
      // A turn with no task (for example a separate question between retries) is
      // different from a legacy record for which we have no turn at all.
      if (on.has(r.agent) && (!task || !tree.has(task))) out.add(r)
    }
    return out
  }
  if (!bound.request?.length) return undefined
  // Goals, loops and notes without a user message carry their own ids. A
  // different explicit id still denotes separate work, even on a partial trace.
  const request = new Set(bound.request)
  const other = (cause: string[] | undefined): boolean => !!cause?.length && !cause.some((id) => request.has(id))
  // A task is there for what its row says, else for what the turn that worked on it was started for.
  const saidFor = new Map<string, string[]>()
  for (const r of records) {
    const id = r.t === 'task' ? r.id : r.t === 'turn-start' && r.kind === 'task' ? r.task : undefined
    if (id && (r.t === 'task' || r.t === 'turn-start') && r.cause?.length && !saidFor.has(id)) saidFor.set(id, r.cause)
  }
  /** What each agent's turn under way is there for. */
  const now = new Map<string, string[] | undefined>()
  const goals = new Map<string, string[]>()
  const active = new Set<string>()
  for (const r of records) {
    if (r.t === 'task') {
      if (inside(r) && other(saidFor.get(r.id))) out.add(r)
      continue
    }
    if (r.t === 'turn-start') {
      now.set(r.agent, r.cause)
      active.add(r.agent)
    } else if (r.t === 'turn-end') active.delete(r.agent)
    if (r.t === 'auto' && r.of === 'goal' && r.ref) {
      // For old records a goal set by an agent can still be tied to its
      // originating turn. Never borrow a later turn's cause for its verdict.
      const cause = r.cause || goals.get(r.ref) || (r.event === 'set' && active.has(r.agent) ? now.get(r.agent) : undefined)
      if (cause?.length) goals.set(r.ref, cause)
      if (inside(r) && other(cause || [r.ref])) out.add(r)
      continue
    }
    if (inside(r) && 'agent' in r && r.agent && other(now.get(r.agent))) out.add(r)
  }
  return out
}

/**
 * The evidence in a stretch of a chat's trace. `records` are the chat's records in the order they
 * were written; `from` and `to` bound the stretch; `agents`, when given, keeps only what those did.
 * `nameOf` turns an agent's id into the name the person knows. `opts.reviews`: where each review
 * task stands now, by task id, when the reader knows more than the record does (the tracer passes
 * the task as the hub holds it, and reviewed files it read again). Without it a review stands as the
 * whole record leaves it. Either way a review's standing is read as of now, not as of the stretch:
 * an approval is a claim about the work as it is. `opts.bound`: what the stretch is the evidence of
 * (one task, or a reply to certain messages), so that work which only fell into the same stretch
 * does not count for it or against it.
 */
export function evidenceOf(records: TraceRecord[], from: number, to: number, nameOf: (id: string) => string = (id) => id, agents?: Set<string>, opts: { reply?: string; reviews?: Map<string, ReviewNow>; bound?: EvidenceBound } = {}): Evidence {
  const others = opts.bound ? elsewhere(records, from, to, agents, opts.bound) : undefined
  const inScope = (r: TraceRecord): boolean => r.ts >= from && r.ts <= to && !others?.has(r) && (!agents || !('agent' in r) || !r.agent || agents.has(r.agent))
  const recs = records.filter(inScope)
  const changed: Evidence['changed'] = []
  const ran: Evidence['ran'] = []
  const passed: Evidence['passed'] = []
  const uncertain: Evidence['uncertain'] = []
  const who = new Set<string>()
  const models = new Set<string>()
  /** The latest run of each check suite, and when code (not words or pictures) last changed, and which file. */
  const lastRun = new Map<string, { what: string; ts: number; start: number; at: number; command: string; summary?: string; by: string; state: RunState; why?: string }>()
  // Code changes, in record order: a run is current only if none came after it, or while it ran.
  const codeChanges: { ts: number; at: number; path: string }[] = []
  let lastChangeAt = -1
  let latestChange = 0
  const failedSteps: { name: string; input: string; tail?: string; by: string; agent: string; ts: number; command?: string }[] = []
  let lastSaid = ''
  /** Turns that were stopped, and tasks that did not finish: told together, after the records are read. */
  const stops: { agent: string; self: boolean; ts: number }[] = []
  const unfinished: { id: string; to: string; title: string; status: string }[] = []
  /** Tasks that were seen running: one that never ran was called off, not stopped part way. */
  const began = new Set<string>()
  /** Each round of a goal's check, in order, and who judged it. */
  const checks: { met: boolean; text?: string; round?: number; ts: number; fresh: boolean }[] = []
  /** Each task handed out as a review, by its last row in the stretch. */
  const named = new Map<string, TaskRow>()
  /** Finished tasks whose title only reads like a review: they approve nothing, and their reports are still read for gaps. */
  const unnamed = new Map<string, { by: string; title: string; result: string; ts: number }>()
  /** Tasks that wait for an accepted review and have not started, by their latest row. */
  const heldBack = new Map<string, { to: string; title: string; why: string }>()

  for (let at = 0; at < recs.length; at++) {
    const r = recs[at]
    if (r.t === 'turn-start') {
      who.add(nameOf(r.agent))
      if (r.model) models.add(r.model)
    } else if (r.t === 'turn-end') {
      if (r.model) models.add(r.model)
      if (r.said) lastSaid = r.said
      // The reply itself is told plainly; a teammate's turn by its name.
      const self = !!opts.reply && r.item === opts.reply
      if (r.status === 'error') uncertain.push(self ? { what: r.error ? `Ended with an error: ${r.error}` : 'Ended with an error before finishing' } : { what: `${nameOf(r.agent)} stopped with a problem before finishing`, detail: r.error })
      else if (r.status === 'interrupted') stops.push({ agent: r.agent, self, ts: r.ts })
    } else if (r.t === 'tool') {
      const by = nameOf(r.agent)
      if (r.paths?.length && r.ok) {
        const code = r.paths.find(codeFile)
        if (code) {
          codeChanges.push({ ts: r.ts, at, path: code })
          lastChangeAt = at
          latestChange = Math.max(latestChange, r.ts)
        }
        r.paths.forEach((p, i) => {
          const e = changed.find((c) => same(c.path, p))
          const hash = r.hashes?.[i] || undefined
          if (e) {
            e.edits++
            if (!e.by.includes(by)) e.by.push(by)
            if (hash) e.hash = hash
          } else changed.push({ path: p, edits: 1, by: [by], hash })
        })
      }
      if (r.command) {
        // Told from the command itself: a run recorded by an older reading of commands (r.run) that
        // only named a runner is not one, and its recorded "passed" is decided again from the exit and output.
        const what = runOf(r.command)
        if (what) {
          const summary = r.run?.summary || (r.tail ? runSummary(r.tail) : undefined)
          const v = runVerdict(r.command, r.ok, summary)
          ran.push({ command: r.command, ok: r.ok, ms: r.ms, by, ts: r.ts, verdict: v.state })
          // A step is recorded when it ends; it began its duration earlier.
          lastRun.set(`${what}|${suiteOf(r.command)}`, { what, ts: r.ts, start: r.ts - Math.max(0, r.ms || 0), at, command: r.command, summary, by, state: v.state, why: v.why })
        } else ran.push({ command: r.command, ok: r.ok, ms: r.ms, by, ts: r.ts })
      }
      if (!r.ok) failedSteps.push({ name: r.name, input: r.input, tail: r.tail, by, agent: r.agent, ts: r.ts, command: r.command })
    } else if (r.t === 'auto' && r.of === 'goal') {
      if (r.event === 'met') checks.push({ met: true, text: r.text, round: r.round, ts: r.ts, fresh: r.goalSource === 'fresh' })
      else if (r.event === 'check' && r.text) checks.push({ met: false, text: r.text, round: r.round, ts: r.ts, fresh: r.goalSource === 'fresh' })
    } else if (r.t === 'task') {
      if (r.status === 'running') began.add(r.id)
      // The task's latest status is where it stands: one taken up again (or finished) after it failed or was stopped is not left unfinished.
      const i = unfinished.findIndex((u) => u.id === r.id)
      if (i >= 0) unfinished.splice(i, 1)
      if (r.status === 'failed' || r.status === 'interrupted' || r.status === 'cancelled') unfinished.push({ id: r.id, to: r.to, title: r.title, status: r.status })
      // Held back by a review: it does not start by itself, so it is said. Its next row (released, started, called off) ends that.
      if (r.status === 'queued' && r.held) heldBack.set(r.id, { to: r.to, title: r.title, why: r.held.why })
      else heldBack.delete(r.id)
      // A review is a task that was handed out as one. A title makes nothing a review.
      if (r.review) {
        named.set(r.id, r)
        unnamed.delete(r.id)
      } else if (r.status === 'done' && r.result && REVIEW_TASK.test(r.title) && !named.has(r.id)) unnamed.set(r.id, { by: nameOf(r.to), title: r.title, result: r.result, ts: r.ts })
    }
  }

  // Every round of the goal's check is a review of its own; only the latest says where things
  // stand now. An earlier "not there yet" stays, as an earlier round. Only a fresh checker's "met"
  // is somebody else's word: the lead's own report, a fallback to it, a scripted check, or a row
  // from before this was kept all leave the goal marked met and not independently checked.
  const reviewed: Evidence['reviewed'] = []
  checks.forEach((ch, i) => {
    const last = i === checks.length - 1
    const round = ch.round ?? i + 1
    // A "met" no fresh checker gave is nobody else's review of the work: it is not listed as one, only said.
    if (ch.met && !ch.fresh) {
      if (last) uncertain.push({ what: GOAL_UNCHECKED, detail: ch.text })
      return
    }
    reviewed.push({ by: 'Goal checker', what: `Round ${round}`, verdict: ch.met ? `Met${ch.text ? `. ${ch.text}` : ''}` : `Not there yet${ch.text ? `. ${ch.text}` : ''}`, ok: ch.met, ts: ch.ts, earlier: !last || undefined })
    if (last && ch.met) passed.push({ what: 'The goal was checked and is met', detail: ch.text, ts: ch.ts })
    else if (last) uncertain.push({ what: 'The checker said it is not there yet', detail: ch.text })
  })

  // Reviews: each task handed out as one, by where it stands now. That it finished is not that it
  // accepted; only "Verdict: accept" from someone who did none of the work, on the version that is
  // still there, is an approval. Everything else is said under "Not verified" in the reviewer's words.
  // A joined report can raise an objection even though the work began in a
  // different request. A files-only review can do the same for files edited
  // here. Neither circumstance grants approval to the whole reply or task.
  const related = new Set<string>()
  if (others?.size) {
    const read = new Set(recs.flatMap(r => r.t === 'turn-end' && r.item === opts.reply ? r.reports || [] : []))
    for (const r of others) {
      if (r.t !== 'task' || !r.review || r.status !== 'done' || named.has(r.id)) continue
      const files = r.review.files?.length ? r.review.files : r.review.version?.map(f => f.path)
      const overlap = opts.bound?.task && !r.review.of.length && files?.some(f => changed.some(c => sameFile(f, c.path)))
      if (!read.has(r.id) && !overlap) continue
      related.add(r.id)
      named.set(r.id, r)
    }
  }
  if (named.size) {
    const spans = taskSpans(records)
    for (const [id, row] of named) {
      // A review that is waiting, running or was called off has concluded nothing, and its task already says so.
      if (row.status !== 'done' && row.status !== 'failed') continue
      const rv = row.review as TraceReview
      const last = spans.get(id)?.last || row
      const lr = last.review || rv
      const by = nameOf(row.to)
      const known = opts.reviews?.get(id)
      const state: ReviewNow = known || { done: last.status === 'done', verdict: lr.verdict, independent: lr.independent, stale: lr.stale }
      let standing = reviewStanding(row.status === 'done' ? state : { ...state, done: false })
      let why: string | undefined
      let changed = state.changed
      if (standing === 'accepted') {
        // The record can only take trust away: the reviewer had a hand in the work, or the work changed after the version was taken.
        const against = againstReview(records, spans, id, lr)
        if (against.owns || against.wrote) {
          standing = 'not independent'
          why = against.owns ? `${by} also has ${against.owns}, which is under review.` : `${by} changed ${fileName(against.wrote as string)} itself.`
        } else if (against.changed) {
          standing = 'stale'
          changed = against.changed
        } else if (against.again || against.report) {
          standing = 'stale'
          const moved = (against.again || against.report) as string
          const title = spans.get(moved)?.last.title || moved
          why = against.again ? `"${title}" was worked on again after it was reviewed, and it was not reviewed again.` : `The report of "${title}" was replaced after it was reviewed, and it was not reviewed again.`
        }
      }
      if (related.has(id) && standing === 'accepted') {
        for (const g of lr.gaps || []) uncertain.push({ what: `${by}'s review named a gap`, detail: g })
        continue
      }
      if (!why) {
        if (row.status !== 'done') why = 'The review did not finish.'
        else if (!state.done) why = 'The review is not finished.'
        else if (state.unavailable) why = 'The app could not verify the reviewed version. Check the source and review it again.'
        else if (standing === 'unverified') why = lr.verdict === 'unverified' && !lr.why ? 'The reviewer could not check enough to say.' : lr.why || 'Its report gave no verdict that can be relied on.'
        else if (standing === 'not independent') why = state.independent === false ? `${by} had a part in the work under review.` : `Nothing on record shows that ${by} did none of the work.`
        else if (standing === 'stale') why = state.report ? `The report of "${state.report}" was replaced after it was reviewed, and it was not reviewed again.` : `${changed ? fileName(changed) : 'The work'} is no longer the version that was reviewed, and it was not reviewed again.`
      }
      const titles = lr.of.map((t) => spans.get(t)?.last.title).filter((t): t is string => !!t)
      const files = (lr.files?.length ? lr.files : (lr.version || []).map((f) => f.path)).map(fileName)
      const scope = [...titles, ...files].slice(0, 6).join(' · ')
      // A later, finished review that does this one again settles it: it is then an earlier round.
      const earlier = [...spans.values()].some((s) => s.last.review?.replaces === id && s.last.status === 'done') || undefined
      // Its own words go with a rejection and with a review that could not say; an acceptance needs none.
      const says = !state.unavailable && (standing === 'needs changes' || standing === 'unverified')
      // "Verdict: unverified" is the reviewer saying it could not tell. A report with no usable verdict line (the row then says why) said nothing.
      const explicit = standing === 'unverified' && row.status === 'done' && state.done && lr.verdict === 'unverified' && !lr.why
      const label = row.status !== 'done' ? 'Did not finish' : state.unavailable ? 'Version unverified' : explicit ? 'Could not verify' : STANDING[standing].label
      reviewed.push({ by, what: row.title, verdict: [label, says ? firstSaid(lr.findings) : ''].filter(Boolean).join('. '), ok: standing === 'accepted', ts: row.ts, earlier, task: id, standing, label, why, findings: lr.findings, scope: scope || undefined })
      if (earlier || row.status !== 'done') continue
      if (standing !== 'accepted') uncertain.push({ what: state.unavailable ? `Could not verify the version reviewed by ${by}` : explicit ? `${by} could not verify the work` : standingLine(by, standing), detail: says ? lr.findings || why : why })
      // What the report names as open, from the whole of it, beyond what was just said. An acceptance does not close a gap its own report names.
      const told = says ? unmarked(lr.findings || '') : ''
      for (const g of lr.gaps || []) if (!told.includes(unmarked(g).replace(/…$/, ''))) uncertain.push({ what: `${by}'s review named a gap`, detail: g })
    }
  }
  // A finished task whose title only reads like a review: no verdict, whatever it says, and the gaps it names are kept.
  for (const rv of unnamed.values()) {
    const gaps = gapsIn(rv.result)
    const findings = reviewFindings(rv.result, 220) || undefined
    reviewed.push({ by: rv.by, what: rv.title, verdict: [STANDING.unverified.label, firstSaid(findings)].filter(Boolean).join('. '), ok: false, ts: rv.ts, standing: 'unverified', label: STANDING.unverified.label, unnamed: true, why: 'It was not handed out as a review, so its report accepts nothing.', findings })
    for (const g of gaps) uncertain.push({ what: `${rv.by}'s review named a gap`, detail: g })
  }

  // Each suite on its own: a pass of one never hides a failure of another. A later passing run of the
  // same command with fewer narrowing words (the whole suite after one file) covers the narrower one.
  const suites = [...lastRun.entries()].map(([key, r]) => ({ key: key.slice(r.what.length + 1), ...r }))
  const runs: CheckRun[] = []
  // Code that changed after a run was recorded, or while it ran (it began before the change was made),
  // was not what it checked. Same timestamps are told apart by record order.
  const changedSince = (s: { start: number; at: number }): boolean => lastChangeAt > s.at || latestChange > s.start
  const changeAfter = (s: { start: number; at: number }): string => {
    for (let k = codeChanges.length - 1; k >= 0; k--) {
      const c = codeChanges[k]
      if (c.at > s.at) return `${c.path} changed after it passed, and it was not run again.`
      if (c.ts > s.start) return `${c.path} changed while it was running, and it was not run again.`
    }
    return ''
  }
  for (const s of suites) {
    // A later pass that covers it settles it, as long as that pass itself was on the final code.
    if (suites.some((o) => o !== s && o.what === s.what && o.state === 'passed' && o.at > s.at && !changedSince(o) && (covers(o.key, s.key) || (s.state === 'passed' && refreshes(o.key, s.key))))) continue
    const stale = s.state === 'passed' && changedSince(s)
    runs.push({ what: s.what, command: s.command, state: stale ? 'stale' : s.state, summary: s.summary, why: stale ? changeAfter(s) : s.why, by: s.by, ts: s.ts })
  }
  runs.sort((a, b) => a.ts - b.ts)
  const several = (what: string): boolean => runs.filter((r) => r.what === what).length > 1
  const shown = (r: CheckRun): string => (several(r.what) ? (r.summary ? `${r.command}: ${r.summary}` : r.command) : r.summary || r.command)
  for (const r of runs) {
    const kind = r.what.toLowerCase()
    if (r.state === 'passed') passed.push({ what: `${r.what} passed`, detail: shown(r), by: r.by, ts: r.ts })
    else if (r.state === 'stale') uncertain.push({ what: `Files changed after the last ${kind} run`, detail: `${r.what} passed (${shown(r)}), then ${r.why}` })
    else if (r.state === 'failed') uncertain.push({ what: `${r.what} failed on the last run`, detail: r.why ? `${shown(r)}. ${r.why}` : shown(r) })
    else if (r.state === 'not-run') uncertain.push({ what: `${r.what} were not actually run`, detail: `${r.command}. ${r.why}` })
    else uncertain.push({ what: `${r.what} ran, but did not show a result`, detail: `${r.command}. ${r.why}` })
  }
  // Changes to code with nothing run after them. Words and pictures alone need no test.
  if (changed.some((c) => codeFile(c.path)) && !runs.length) uncertain.push({ what: 'Files changed, and no test, build or check was run', detail: 'Nothing in the record shows the change working.' })

  // A step that was under way when its agent was stopped did not fail: it was cut short. It is told
  // with the stop ("while writing a.ts"), not as a failure.
  const cut = new Map<string, string>()
  const stoppedAfter = (f: { agent: string; ts: number }): boolean => {
    const end = recs.find((r) => r.t === 'turn-end' && r.agent === f.agent && r.ts >= f.ts)
    return !!end && end.t === 'turn-end' && end.status === 'interrupted'
  }
  const kept = failedSteps.filter((f) => {
    if (f.tail || !stoppedAfter(f)) return true
    if (!cut.has(f.agent)) cut.set(f.agent, f.command ? `while: ${f.command}` : `while ${stepWords(f.name, f.input, true).replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}`)
    return false
  })
  // A task that did not finish says what it was; its owner's stop is then not said again.
  const told = new Set<string>()
  for (const u of unfinished) {
    const stopped = u.status === 'interrupted' || u.status === 'cancelled'
    if (stopped && !began.has(u.id)) {
      uncertain.push({ what: `"${u.title}" was called off before it started (${nameOf(u.to)})` })
      continue
    }
    uncertain.push({ what: stopped ? `"${u.title}" was stopped before finishing (${nameOf(u.to)})` : `"${u.title}" did not finish (${nameOf(u.to)})`, detail: cut.get(u.to) })
    told.add(u.to)
  }
  // Work that waits for an accepted review has not been done, and will not start until a new review accepts.
  for (const h of heldBack.values()) uncertain.push({ what: `"${h.title}" is held until a review accepts the work (${nameOf(h.to)})`, detail: HELD_WHY[h.why] })
  for (const st of stops) {
    if (st.self) uncertain.push({ what: 'Stopped before finishing', detail: cut.get(st.agent) })
    else if (!told.has(st.agent)) uncertain.push({ what: `${nameOf(st.agent)} was stopped before finishing`, detail: cut.get(st.agent) })
    told.add(st.agent)
  }

  // A failed step counts unless the same command, or the same kind of run, went through later.
  for (const f of kept) {
    const kind = f.command ? runOf(f.command) : null
    if (kind) continue // already said by the run lines above
    const retried = f.command ? ran.some((x) => x.ok && x.ts > f.ts && x.command === f.command) : false
    if (retried) continue
    uncertain.push({ what: f.command ? `A command failed: ${f.command.length > 120 ? `${f.command.slice(0, 119)}…` : f.command}` : `A step failed: ${stepWords(f.name, f.input, true)}`, detail: f.tail })
  }
  for (const s of admitted(lastSaid)) uncertain.push({ what: 'The reply says', detail: s })

  // The same thing said twice helps nobody.
  const seen = new Set<string>()
  const uniq = uncertain.filter((u) => {
    const k = `${u.what}|${u.detail || ''}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  return { from, to, changed, ran, runs, passed: passed.sort((a, b) => a.ts - b.ts), uncertain: uniq.slice(0, 12), reviewed: reviewed.sort((a, b) => a.ts - b.ts), agents: [...who], models: [...models] }
}

/**
 * The stretch of the trace a finished reply answers: from the message or task that set it off to
 * the reply's end. `own` says it was a task, so only that agent's work (and its helpers') counts.
 */
export function replySpan(records: TraceRecord[], accountId: string, itemId: string): { from: number; to: number; own: boolean } | null {
  const end = records.findIndex((r) => r.t === 'turn-end' && r.agent === accountId && r.item === itemId)
  if (end < 0) return null
  let from = records[end].ts
  let own = false
  for (let i = end; i >= 0; i--) {
    const r = records[i]
    if (r.t === 'turn-start' && r.agent === accountId) {
      from = r.ts
      // The person's message, or the task it was handed, is where this piece of work began. Turns
      // in between (reports coming in, a teammate's question, a goal's next round) belong to it.
      if (r.kind === 'user' || r.kind === 'task') {
        own = r.kind === 'task'
        break
      }
    }
  }
  return { from, to: records[end].ts, own }
}

/** One thing the record shows. `bad` failed, `warn` nobody has shown to work, `ok` was seen to pass, `plain` is only what was done. */
export interface Fact { tone: 'bad' | 'warn' | 'ok' | 'plain'; text: string }

/** Doubts a fact of its own already says ("tests failed", "not tested"): they are not counted a second time. */
const SAID = / failed on the last run$|^Files changed after the last | ran, but did not show a result$|^Files changed, and no test/
const NEVER_RAN = / were not actually run$/
/** A task that was called off, stopped or failed, and an agent that was stopped: said together, by what it was. */
const TASK_OPEN = /^"(.+)" (?:was called off before it started|was stopped before finishing|did not finish|is held until a review accepts the work) \((.+)\)$/
const AGENT_OPEN = /^(.+) was stopped before finishing$/
const isOpen = (what: string): boolean => TASK_OPEN.test(what) || AGENT_OPEN.test(what)

/** What the record shows, whatever stands against the work first: where room runs out, that is not the part that is lost. */
export function factsOf(e: Evidence): Fact[] {
  const facts: Fact[] = []
  const add = (tone: Fact['tone'], text: string): void => void (facts.some((f) => f.text === text) || facts.push({ tone, text }))
  // A green sub-suite must not give a failing group a green headline.
  const runs = e.runs || []
  const problems = new Set<string>()
  for (const [state, tone, label] of [['failed', 'bad', 'failed'], ['stale', 'warn', 'not run again after changes'], ['unknown', 'warn', 'without a clear result']] as const) {
    for (const r of runs) {
      if (r.state !== state || problems.has(r.what)) continue
      problems.add(r.what)
      add(tone, `${r.what.toLowerCase()} ${label}`)
    }
  }
  const untested = e.uncertain.some((u) => u.what.startsWith('Files changed, and no test')) || (runs.length > 0 && runs.every((r) => r.state === 'not-run'))
  if (untested) add('warn', 'not tested')
  const undone = e.uncertain.filter((u) => isOpen(u.what)).length
  if (undone) add('warn', `${undone} ${undone === 1 ? 'task' : 'tasks'} not finished`)
  // Reviews as they stand now, by name (the goal's checker is already said by "the goal was checked"). Only an
  // approval that stands is said in green; a rejection is said first, with what failed. A review that settled
  // nothing is one of the things not verified, and a report that was never handed out as a review is not named.
  const reviews = (e.reviewed || []).filter((r) => r.by !== 'Goal checker' && !r.earlier && !r.unnamed)
  const names = (rows: Evidence['reviewed']): string => {
    const by = [...new Set(rows.map((r) => r.by))]
    return by.length > 2 ? `${by.slice(0, 2).join(', ')} and ${by.length - 2} more` : by.join(' and ')
  }
  const rejected = reviews.filter((r) => r.standing === 'needs changes')
  if (rejected.length) add('bad', `changes requested by ${names(rejected)}`)
  const open = e.uncertain.filter((u) => u.what !== 'Stopped before finishing' && !isOpen(u.what) && !SAID.test(u.what) && !(untested && NEVER_RAN.test(u.what)) && !ASKED.test(u.what)).length
  if (open) add('warn', `${open} ${open === 1 ? 'thing' : 'things'} not verified`)
  for (const p of e.passed) if (!problems.has(p.what.replace(/ passed$/, ''))) add('ok', p.what.charAt(0).toLowerCase() + p.what.slice(1))
  const accepted = reviews.filter((r) => r.ok)
  if (accepted.length) add('ok', `accepted by ${names(accepted)}`)
  if (e.changed.length) add('plain', `${e.changed.length} ${e.changed.length === 1 ? 'file' : 'files'} changed`)
  // How many commands ran says something only where there is nothing else to say.
  if (!facts.length && e.ran.length) add('plain', `${e.ran.length} ${e.ran.length === 1 ? 'command' : 'commands'} ran`)
  return facts.slice(0, 6)
}

/** Evidence in one line, for the collapsed block. Empty when there is nothing to show. */
export const evidenceLine = (e: Evidence): string => factsOf(e).map((f) => f.text).join(' · ')

/** Something nobody has shown to be right, said the way one would say it to a person. `by`: whose review found it. */
export interface Doubt { kind: 'unfinished' | 'failed' | 'gap' | 'goal' | 'said' | 'untested' | 'other'; text: string; by?: string }
const FIRST: Doubt['kind'][] = ['unfinished', 'failed', 'gap', 'goal', 'said', 'untested', 'other']

/** What stands open, in words rather than as a number: what failed, what a reviewer found, what the reply itself admits, then the rest. */
export function doubtsOf(e: Evidence): Doubt[] {
  const out: Doubt[] = []
  const end = (s: string): string => s.trim().replace(/[.;,]\s*$/, '')
  const undone = e.uncertain.map((u) => TASK_OPEN.exec(u.what) || AGENT_OPEN.exec(u.what)).filter((m) => !!m).map((m) => (m[2] ? `“${m[1]}” (${m[2]})` : m[1]))
  if (undone.length) {
    const said = undone.slice(0, undone.length === 3 ? 3 : 2)
    const more = undone.length - said.length
    out.push({ kind: 'unfinished', text: more ? `${said.join(', ')} and ${more} more` : said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : said[0] })
  }
  for (const u of e.uncertain) {
    const more = u.detail ? end(u.detail) : ''
    let m: RegExpExecArray | null
    // The line above already says that it was stopped.
    if (u.what === 'Stopped before finishing' || isOpen(u.what)) continue
    if ((m = /^(.+) failed on the last run$/.exec(u.what))) out.push({ kind: 'failed', text: more ? `${m[1]} failed: ${more}` : `${m[1]} failed` })
    else if ((m = NAMED_GAP.exec(u.what))) out.push({ kind: 'gap', by: m[1], text: more || 'the review named a gap' })
    // What a reviewer objected to, or could not check, is said in the reviewer's words; where a review stands is said as it is.
    else if ((m = ASKED.exec(u.what))) out.push({ kind: 'gap', by: m[1], text: more || 'the reviewer asked for changes' })
    else if ((m = COULD_NOT.exec(u.what))) out.push({ kind: 'gap', by: m[1], text: more || 'the reviewer could not verify the work' })
    else if (CHANGED_AFTER.test(u.what) || VERSION_UNCHECKED.test(u.what) || NO_VERDICT.test(u.what) || NOT_INDEPENDENT.test(u.what)) out.push({ kind: 'gap', text: more ? `${end(u.what)}: ${more}` : end(u.what) })
    else if (u.what === GOAL_UNCHECKED) out.push({ kind: 'gap', text: 'the goal was marked met without an independent check on record' })
    else if (u.what === 'The checker said it is not there yet') out.push({ kind: 'goal', text: more || 'the goal is not met yet' })
    else if (u.what === 'The reply says') out.push({ kind: 'said', text: more })
    else if (u.what.startsWith('Files changed, and no test')) out.push({ kind: 'untested', text: 'no test, build or check ran after the changes' })
    else if ((m = /^Files changed after the last (.+) run$/.exec(u.what))) out.push({ kind: 'untested', text: `files changed after the last ${m[1] === 'tests' ? 'test' : m[1]} run, and it was not run again` })
    else out.push({ kind: 'other', text: /^A (?:command|step) failed/.test(u.what) || !more ? end(u.what) : `${end(u.what)}: ${more}` })
  }
  return out.filter((d) => d.text).sort((a, b) => FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind))
}

// ───────────── what the window decides ─────────────

/** How a reply ended, as its row in the transcript says. */
/** The time a step itself ran: without the time the model took to write its input. */
export const ran = (ms: number | undefined, wrote: number | undefined): number | undefined => (ms === undefined ? undefined : Math.max(0, ms - (wrote || 0)))

export type ReplyEnd = { status: 'done' | 'interrupted' | 'error'; steps?: number; durationMs: number }

/**
 * Whether the window should read the evidence for a reply at all. A finished reply that took no
 * step did nothing there could be evidence of; a stopped or failed one is always read, since what
 * it changed before it ended is exactly what needs seeing.
 */
export function evidenceWanted(end: ReplyEnd): boolean {
  if (end.status !== 'done') return true
  return (end.steps || 0) > 0 || end.durationMs >= 4000
}

/**
 * Whether the block is shown. A finished reply shows it when there is anything to say; a stopped
 * or failed one only when it changed or ran something (its "Stopped before finishing" alone is
 * already said by the transcript).
 */
export function evidenceShown(end: ReplyEnd, e: Evidence | null): boolean {
  if (!e) return false
  if (end.status !== 'done') return e.changed.length > 0 || e.ran.length > 0
  return evidenceLine(e) !== ''
}

/**
 * What the evidence of a chat's latest work depends on, as one string: when it changes (a goal's
 * check, a task's result, more records), the window reads the evidence again instead of keeping
 * what it read when the reply ended.
 */
export function evidenceStamp(s: { goal?: { status: string; checking?: boolean; log?: unknown[] } | null; tasks: { id: string; status: string }[]; records: number }): string {
  const g = s.goal ? `${s.goal.status}:${s.goal.checking ? 1 : 0}:${s.goal.log?.length || 0}` : '-'
  const t = s.tasks.map((x) => `${x.id}=${x.status}`).join(',')
  return `${g}|${t}|${s.records}`
}
