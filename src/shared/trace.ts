// The execution trace: what the team actually did in a chat, written down as it happens so a
// result can be reproduced and a failure diagnosed. And the evidence drawn from it: what changed,
// what ran, what passed and what is still uncertain, which is what the window shows under a result
// instead of somebody's word for it. Everything here is pure, so the engine and the checks share it.

import { checkId, checkKey, coversCheck, folderOf, type CheckId } from './check-id'
import type { PermissionLevel } from './types'
import type { TurnUsage } from './usage'
import { toolLine } from './tools'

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
      run?: { what: string; passed: boolean; summary?: string; /** Its exit code, or its silence where silence means that all is well, was read from the output (runSays). */ says?: 'ok' | 'bad' }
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
      /** What its owner reported, for a task that finished, clipped and with secrets taken out. */
      result?: string
      /** A failed one the app itself stopped: past its limit, or going round in circles. */
      stopped?: 'limit' | 'loop'
    }
  | { t: 'auto'; ts: number; agent: string; of: 'goal' | 'loop' | 'repair'; /** Which goal, loop or repair. */ ref?: string; event: string; title: string; text?: string; round?: number; max?: number }
  | { t: 'made'; ts: number; agent: string; path: string; media?: string }
  | {
      /** Files a command changed, seen on the disk: the step's own words do not name them (src/main/disk.ts). */
      t: 'files'
      ts: number
      agent: string
      paths: string[]
      /** The check they were looked at after. `before`: they were so when it ran. */
      step?: string
      before?: boolean
    }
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

/** Which files of a project are not as they were at the look before, by the app's own look at the disk (src/main/disk.ts). */
export type FilesRecord = Extract<TraceRecord, { t: 'files' }>

/**
 * The record with what commands changed as steps of their own, in the place where it happened: a look taken after a
 * check says how the files were when the check ran, so what it found new belongs before that check. Leaves alone what
 * the agents' own file steps say already. Safe to call twice.
 */
export function withFiles(recs: TraceRecord[]): TraceRecord[] {
  if (!recs.some((r) => r.t === 'files')) return recs
  const out: TraceRecord[] = []
  let told = new Set<string>()
  const flat = (p: string): string => p.replace(/\\/g, '/').toLowerCase()
  for (const r of recs) {
    if (r.t !== 'files') {
      out.push(r)
      if (r.t === 'tool' && r.ok) for (const p of r.paths || []) told.add(flat(p))
      continue
    }
    const paths = r.paths.filter((p) => ![...told].some((t) => t === flat(p) || flat(p).endsWith(`/${t.replace(/^\.\//, '')}`)))
    told = new Set()
    if (!paths.length) continue
    const step: TraceRecord = { t: 'tool', ts: r.ts, agent: r.agent, id: `files-${r.step || r.ts}`, name: 'Files', input: 'Changed by a command', ok: true, paths }
    const at = r.before && r.step ? out.findLastIndex((x) => x.t === 'tool' && x.id === r.step) : -1
    if (at < 0) out.push(step)
    else out.splice(at, 0, { ...step, ts: Math.max(r.ts - (((out[at] as { ms?: number }).ms) || 0), out[at - 1]?.ts || 0) })
  }
  return out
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
  uncertain: { what: string; detail?: string; /** Kept for the record, but no doubt about the result: a search that found nothing, a file that was not there. */ minor?: boolean }[]
  /**
   * Reviews of the work by someone who did not do it: a reviewer's or judge's task, and each round
   * of a goal's check. `ok`: nothing in it stands in the way. `earlier`: a later round settled it,
   * so it is history, not the state the work is in now.
   */
  reviewed: { by: string; what: string; verdict: string; ok: boolean; ts: number; earlier?: boolean }[]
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
export const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'FileChange', 'mcp__team__change_files'])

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
  words: string[]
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

interface Found { cands: string[]; text: string; core: string; words: string[]; start: number; end: number; background: boolean; fallback?: boolean; pipefail?: boolean }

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
    // A bracket, or a word of the shell's own in front of a command: "then npm test".
    if (!ws[i].quoted && /^(?:[({]+|!|if|then|elif|else|while|until|do)$/.test(raw)) {
      i++
      continue
    }
    // out=$(npm test 2>&1): what it says is kept, and it runs all the same.
    const kept = /^[A-Za-z_]\w*=["']?\$\(/.exec(piece.text.slice(ws[i].start))
    if (kept && depth <= 3) {
      const at = ws[i].start + kept[0].length
      const text = piece.text.slice(at)
      let open = 1
      let end = 0
      for (; end < text.length; end++) if (text[end] === '(') open++
      else if (text[end] === ')' && !--open) break
      return findRuns(text.slice(0, end), piece.start + at, depth + 1).map((f) => ({ ...f, end: piece.end, background: f.background || background }))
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
        return [{ cands: [['node --test', ...rest].join(' ')], text: piece.text, core: ['node --test', ...rest].join(' '), words: ['node --test', ...rest], start: piece.start, end: piece.end, background }]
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
      return [{ cands: [[n, ...ws.slice(i + 1).map((w) => w.value)].join(' '), [n, ...rest].join(' '), own.join(' ')], text: piece.text, core: [n, ...rest].join(' '), words: [n, ...rest], start: piece.start, end: piece.end, background }]
    } else break
  }
  if (i >= ws.length) return []
  const core = [nameOf(ws[i].value), ...ws.slice(i + 1).map((w) => w.value)].join(' ')
  return [{ cands: [core], text: piece.text, core, words: [nameOf(ws[i].value), ...ws.slice(i + 1).map((w) => w.value)], start: piece.start, end: piece.end, background }]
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
function runPart(command: string, want?: string): RunPart | null {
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
    if (want && what === want && kinds[best] !== want) best = k
    else if (want && kinds[best] === want && what !== want) continue
    else if (rank < bestRank || (rank === bestRank && listsOnly(found[best].text, found[best].core) && !listsOnly(found[k].text, found[k].core))) best = k
  }
  if (best < 0) return null
  const f = found[best]
  const optional = !!f.fallback || /(?:^|\s)--if-present(?:=true)?(?=\s|$)/i.test(f.text)
  return { what: kinds[best] as string, text: f.text, core: f.core, words: f.words, end: found[first].end,
    background: f.background, optional, pipefail: !!found[first].pipefail }
}

/**
 * A test, build, lint or type-check run, told from its command. null for any other command: one
 * that only names, installs, lists the files of or echoes a runner is not a run (runPart).
 */
export function runOf(command: string): string | null {
  return runPart(command)?.what || null
}

/** The check alone, out of a line that does more: "cd app && npm test 2>&1 | tail -5" is "npm test 2>&1". */
export const checkText = (command: string): string | null => runPart(command)?.text.trim() || null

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
  /** It failed, code changed since, and it was not run again: nobody knows how it stands. */
  since?: boolean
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
export function runVerdict(command: string, ok: boolean, summary?: string, says?: 'ok' | 'bad'): { state: RunState; why?: string } {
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
  if (says) return says === 'ok' ? { state: 'passed', why: 'Read from its output: its exit code was not its own.' } : { state: 'failed', why: 'It said so itself, although the command ended without an error.' }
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

/**
 * A project's own script says the same of a narrower run of the tool behind it: green unit tests from before a change,
 * and one that failed when code `changed` since. A failure on the code as it is stands, and so does anything the script
 * may not run: another language, browser tests, another folder.
 */
function refreshes(o: { what: string; id: CheckId }, s: { what: string; id: CheckId }, changed: boolean): boolean {
  if (!changed || o.id.dir !== s.id.dir || o.id.picks.length || o.id.only.length || o.id.targets.length) return false
  const tool = o.what === 'Tests' && o.id.prog === 'script:test' ? /^(?:vitest|jest|mocha)$/ : o.what === 'Type check' && /^script:(?:typecheck|type-check|tsc)$/.test(o.id.prog) ? /^tsc$/ : o.what === 'Lint' && o.id.prog === 'script:lint' ? /^(?:eslint|biome.*)$/ : null
  return !!tool && tool.test(s.id.prog)
}

/** Which of a line's checks a result line speaks of: "tsc; vitest run" that ends with "Tests  1 failed" failed its tests. */
const spokenOf = (s: string | undefined): string | undefined =>
  !s ? undefined : /^\s*(?:Tests?|Test Files|Test Suites)\b|^\s*FAIL\b.*\.(?:test|spec)\.|# (?:fail|pass) \d/.test(s) ? 'Tests' : /^\s*✖ \d+ problems?/.test(s) ? 'Lint' : /\berror TS\d+|^Found \d+ errors?\b/.test(s) ? 'Type check' : undefined

const AGAIN = /(?:^|[;&|(]\s*)(?:for\s+(?:\w+\s+in\s+(?:\$\(\s*seq\b|\{\d+\.\.\d+\}|\d+(?:\s+\d+)+)|\(\()|while\s+\(\(|until\s+\(\()[^;]*;\s*do\b|\b1\.\.\d+\s*\|\s*(?:%|foreach)/i

/** The command without what it only repeats: a loop to its "done", or all that a count is piped into. */
function onceOf(command: string): string {
  for (let k = 0, m; k < 8 && (m = AGAIN.exec(command)); k++) {
    const done = /\bdone\b/.exec(command.slice(m.index + m[0].length))
    command = `${command.slice(0, m.index)};${done && /do$/.test(m[0]) ? command.slice(m.index + m[0].length + done.index + 4) : ''}`
  }
  return command
}

/** Whether a command runs a check many times over, to see how often it fails. */
export const repeats = (command: string): boolean => AGAIN.test(command) && !!runPart(command)

/** What a command checks: its kind and its identity (check-id.ts), the same however it is written. null when it checks nothing. */
export function checkOf(command: string, summary?: string): { what: string; id: CheckId } | null {
  // Run again and again to see how often it fails: a measurement, and no word on how the code stands. What ran beside it is.
  if (AGAIN.test(command)) command = onceOf(command)
  const part = runPart(command, spokenOf(summary))
  return part ? { what: part.what, id: checkId(part.words, command) } : null
}

/** Every check a line runs one after another, each with its kind. */
function partsOf(command: string): { what: string; id: CheckId }[] {
  return findRuns(command, 0, 0).flatMap((f) => {
    const what = AT_START.find((r) => f.cands.some((c) => r.match.test(c)))?.what
    return what && !f.background && !f.fallback && !listsOnly(f.text, f.core) ? [{ what, id: checkId(f.words, command) }] : []
  })
}

/**
 * A run whose exit code was hidden, read from what it printed: the code itself where the command says it ("; echo $?"),
 * or a type check or linter that said nothing at all, which is how both say that all is well.
 */
export function runSays(command: string, output: string): 'ok' | 'bad' | undefined {
  const part = runPart(command)
  if (!part || part.background || part.optional || listsOnly(part.text, part.core)) return undefined
  const rest = command.slice(part.end)
  const lines = output.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  // The first thing after the check, so the code is the check's own. After a pipe it is the last program's.
  const echo = /^(?:\s*\d?>&\d|\s*\d?>\s*[^\s;&|]+)*\s*;\s*(?:echo|printf|write-(?:host|output))\s+["']?([^"'$;|&\n]*)\$(?:\?|\{?LASTEXITCODE\}?)/i.exec(rest)
  if (echo) {
    const label = echo[1].trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const code = lines.map((l) => new RegExp(`^${label}\\s*(\\d{1,10})\\b`).exec(l)).find((m) => !!m)
    if (code) return Number(code[1]) === 0 ? 'ok' : 'bad'
  }
  // Its code was put by first ("; code=$?") and said later ("echo exit $code").
  const put = /^[^;]{0,200};\s*([A-Za-z_]\w*)=\$\?/.exec(rest)
  const later = put && new RegExp(`\\b(?:echo|printf)\\s+["']?([^"'$;|&]*)\\$\\{?${put[1]}\\b`).exec(rest.slice(put[0].length))
  if (later) {
    const label = later[1].trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const code = lines.map((l) => new RegExp(`^${label}\\s*(\\d{1,10})\\b`).exec(l)).findLast((m) => !!m)
    if (code) return Number(code[1]) === 0 ? 'ok' : 'bad'
  }
  if (part.what !== 'Type check' && part.what !== 'Lint') return undefined
  // Said elsewhere (a file, nowhere): its silence here says nothing.
  if (/[^\d&]>|^>|1>|&>|Out-Null|Out-File|2>\s*(?!&)\S/.test(rest.split(/[;\n]|&&|\|\|/)[0]) || !/^(?:tsc|eslint)\b/i.test(part.core)) return undefined
  // Only an echo of the command's own may stand there.
  const own = [...command.matchAll(/\b(?:echo|write-(?:host|output))\s+["']?([^"'$;|&\n]+)/gi)].map((m) => m[1].trim()).filter(Boolean)
  return lines.every((l) => own.some((o) => l === o || l.startsWith(o))) && /^[^;\n]*(?:\||;\s*echo|\|\|)/.test(rest) ? 'ok' : undefined
}

/** Commands with an effect outside the files: one that failed is worth a word, unlike a search that found nothing. */
const EFFECT = /(?:^|[;&|\n(]\s*)(?:git\s+(?:-C\s+\S+\s+)?(?:push|commit|merge|rebase|cherry-pick|apply|revert|tag|pull)|gh\s+(?:pr|release|issue|repo|workflow)\s+(?:create|merge|edit|close|upload|run|comment)|(?:npm|pnpm|yarn|cargo|twine|docker)\s+(?:publish|push)|vercel|netlify|wrangler|terraform\s+apply|kubectl\s+(?:apply|delete)|helm|firebase|supabase|flyctl|fly\s+deploy|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?\S*(?:deploy|migrat|publish|release)\S*|prisma\s+(?:migrate|db)|alembic|curl\s[^|;&]*(?:-X\s*(?:POST|PUT|PATCH|DELETE)|--data|\s-d\s)|make\s+(?:install|deploy))\b/i
/** Running what was written, even where no test runner is involved: a script, a program, a page asked for or opened. */
const TRIES = /(?:^|[;&|\n(]\s*)(?:[A-Za-z_]\w*=\S*\s+)*(?:(?:npx|pnpm exec|poetry run|uv run)\s+)?(?:(?:node|tsx|ts-node|deno|bun|python[\d.]*|py|ruby|php|java|dotnet|perl|pwsh|powershell|bash|sh)\s+(?!-(?:v|V|e|c|p|-version|-help)\b)\S|go run|cargo run|curl\s|Invoke-WebRequest|iwr\s|\.\/\S|(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?!i\b|install|add|remove|why|ls|list|view|init)\S)/i
/** Folders where nothing is part of the project: notes and helpers on the way. */
const ASIDE = /(?:^|[\\/])(?:temp|tmp|scratch[^\\/]*|scratchpad|\.shots|node_modules)[\\/]/i

/** Files whose change does not make a test, build or lint run out of date: words and pictures. */
const NOT_CODE = /\.(md|mdx|markdown|txt|rst|adoc|png|jpe?g|gif|svg|webp|ico|pdf|log)$|(^|[\\/])(LICENSE|CHANGELOG|AUTHORS|NOTICE)$/i
export const codeFile = (path: string): boolean => !NOT_CODE.test(path)

const PAPER = /\.(docx?|odt|rtf|xlsx?|ods|csv|tsv|pptx?|odp|eml|ics|tex)$/i
const PAGE = /\.html?$/i
const DRESS = /\.css$/i
/** Only a letter, a table or a page of its own was made: nobody expects a test of that. The app opens pages itself. */
export function onlyPaper(paths: string[]): boolean {
  return paths.length > 0 && paths.every((p) => !codeFile(p) || PAPER.test(p) || PAGE.test(p) || (DRESS.test(p) && paths.some((q) => PAGE.test(q))))
}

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
  if (!e.runs?.length && !e.changed.length) return ''
  const counts = new Map<string, number>()
  for (const run of e.runs || []) {
    const key = run.what + ' ' + run.state
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const checks = [...counts].map(([key, n]) => n + ' × ' + key).join(', ')
  const gaps = e.uncertain.filter(u => /review named a gap/.test(u.what)).length
  return [e.changed.length + ' files changed', checks || 'No automated checks recorded', gaps ? gaps + ' review gaps recorded' : ''].filter(Boolean).join('. ')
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

/**
 * A script of several lines as one line that still says the same: what a here-document holds is left out, and a line
 * end that ends a command becomes ";". Taking the line ends out alone would turn "cd app", "npm test" into one command.
 */
export function oneLine(command: string): string {
  const text = command.replace(/\r\n/g, '\n').replace(/<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2(?=[ \t]*(?:\n|$|\)))/g, (_m, _q, name: string, rest: string) => `<<${name}${rest}`)
    .replace(/(@['"])\n[\s\S]*?\n(['"]@)/g, '$1 $2').replace(/[\\`]\n[ \t]*/g, ' ')
  let out = ''
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote ? ch === quote : ch === '"' || ch === "'") quote = quote ? '' : ch
    else if (quote === '"' && ch === '\\') out += text[i++]
    if (i >= text.length) break
    if (text[i] !== '\n') out += text[i]
    else if (quote) out += ' '
    // After a sign that goes on, or a word that opens a block, the next line is part of the same.
    else out += !out.trim() || /(?:[;&|({]|\b(?:then|do|else))\s*$/.test(out) ? ' ' : '; '
  }
  return out
}

/** The command of a shell step, or undefined when it is not one. */
export function commandOf(name: string, input: unknown): string | undefined {
  if (!SHELL_TOOLS.has(name)) return undefined
  const c = (input as { command?: unknown } | null)?.command
  if (typeof c !== 'string' || !c.trim()) return undefined
  const line = oneLine(redact(c.slice(0, 40_000)))
  const short = clipLine(line, 600)
  // A check at the end of a long script is what the step was for: then all of it is kept, within bounds.
  return short.length < line.trim().length && line.length <= 6000 && runOf(line) && runOf(line) !== runOf(short) ? clipLine(line, 6000) : short
}

/** What changes files in a command: an edit in place, something written to a file, files moved, taken away or brought back. */
const WRITER = /\bsed\s+(?:-\S+\s+)*(?:-[a-zA-Z]*i|--in-place)|\bperl\s+-\w*i|(?:^|[^\d&>=-])>{1,2}\s*(?!&|\/dev\/|\/tmp\/|"?\$(?:TMP|TEMP|null)|nul\b)["'\w./$~-]|\btee\s+(?!\/tmp\/|\/dev\/)|(?:^|[;&|(]\s*)(?:cp|mv|rm|patch|truncate|copy|move|del)\s|\bgit\s+(?:-C\s+\S+\s+)?(?:checkout|switch|restore|apply|am|stash|reset|revert|merge|rebase|cherry-pick|pull|rm|mv)\b|<<|--write\b|--fix\b|\b(?:set-content|out-file|add-content|new-item|remove-item|copy-item|move-item)\b/i
const PROGRAM = /(?:^|[;&|(]\s*)(?:\w+=\S*\s+)*(?:python[\d.]*|py|node|tsx|deno|bun|bunx|npx|npm|pnpm|yarn|ruby|perl|php|pwsh|powershell|bash|sh|make|cargo|go|dotnet|gofmt|black|prettier|ruff)\s/i
/** Whether a command may leave files other than it found them. Only looking around does not. */
export const mayChange = (command: string): boolean => WRITER.test(command) || PROGRAM.test(command)
/** Whether a command writes files by its own words. */
export const mayWrite = (command: string): boolean => WRITER.test(command)
/** A command before and behind its last check: one that writes and then runs the check again has seen what it wrote. */
function aroundCheck(command: string): { ahead: string; behind: string } | null {
  const last = findRuns(command, 0, 0).findLast((f) => AT_START.some((r) => f.cands.some((c) => r.match.test(c))) && !listsOnly(f.text, f.core))
  const next = last ? /[;\n]|&&|\|\|/.exec(command.slice(last.end)) : null
  return last ? { ahead: command.slice(0, last.start), behind: next ? command.slice(last.end + next.index) : '' } : null
}
/** Whether files were written behind the check in the same command, so that the check has not seen them. */
export const writesAfterCheck = (command: string): boolean => WRITER.test(inProject(aroundCheck(command)?.behind || '', command))
/** Whether anything ahead of the check may have changed files. */
export const changesBeforeCheck = (command: string): boolean => mayChange(aroundCheck(command)?.ahead || '')
/** The same words without files that are only copied into, or taken away from, a temporary folder. */
function inProject(text: string, whole: string): string {
  const own = [...whole.matchAll(/(?:^|[;&|(\s])(\w+)="?\$\(mktemp/g)].map((m) => m[1])
  const temp = `["']?(?:/tmp/|\\$\\{?(?:${['TMPDIR', 'TMP', 'TEMP', ...own].join('|')})\\b)[^\\s;&|]*`
  return text.replace(new RegExp(`(^|[;&|(]\\s*)(?:(?:cp|mv)\\s[^;&|\\n]*\\s${temp}|rm(?:\\s+-\\S+)*(?:\\s+${temp})+)\\s*(?=$|[;&|\\n)])`, 'g'), '$1')
}
/** A program of the project behind the check: what it does to files, its words do not say. */
const SCRIPT = /[;&|(\n]\s*(?:\w+=\S*\s+)*(?:(?:npm|pnpm|yarn|bun)\s+(?:run|exec|version)\s|(?:node|tsx|python[\d.]*|py|ruby|php|bash|sh)\s+(?!-)[\w./~"'-]|make\b)/i
/** Whether one runs there, and whether anything ahead of the check may have changed files as well. */
export function runsAfterCheck(command: string): { ahead: boolean } | null {
  const around = aroundCheck(command)
  return around && SCRIPT.test(around.behind) ? { ahead: mayChange(around.ahead) } : null
}

/** The files a step wrote or changed. */
export function pathsOf(name: string, input: unknown): string[] {
  if (!FILE_TOOLS.has(name) || !input || typeof input !== 'object') return []
  const o = input as Record<string, unknown>
  const out: string[] = []
  for (const k of ['file_path', 'path', 'notebook_path']) if (typeof o[k] === 'string' && o[k]) out.push(o[k] as string)
  if (Array.isArray(o.changes)) for (const c of o.changes as Record<string, unknown>[]) if (typeof c?.path === 'string') out.push(c.path)
  return [...new Set(out)].slice(0, 40)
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

/** A task that reviews or judges work its owner did not do: its report is evidence of its own. */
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

/** The first sentence of a report: what it concluded. */
function verdictOf(report: string): string {
  const first = report.replace(/\*\*/g, '').replace(/`/g, '').split(/\n/).map((x) => x.trim()).find((x) => x && !/^#/.test(x)) || ''
  const sentence = /^(.+?[.!?])(\s|$)/.exec(first)?.[1] || first
  return sentence.length > 160 ? `${sentence.slice(0, 159)}…` : sentence
}

/** One run of a check, as recorded. `at`: its place in the record. */
export interface RanCheck { what: string; id: CheckId; command: string; state: RunState; why?: string; summary?: string; tail?: string; /** Its step in one line, with the words the agent gave it. */ input: string; agent: string; ts: number; start: number; at: number }

/** Every run of a check in a record, in order. Several from a line that ran several and passed. */
export function checkRuns(given: TraceRecord[]): RanCheck[] {
  const recs = withFiles(given)
  const out: RanCheck[] = []
  /** Where each agent's shell stands, as far as its commands say. */
  const dirs = new Map<string, string>()
  for (let at = 0; at < recs.length; at++) {
    const r = recs[at]
    if (r.t !== 'tool' || !r.command) continue
    // A shell stays where it was taken: a check written without its folder runs in the one gone to before.
    const to = folderOf(r.command)
    const was = dirs.get(r.agent) || ''
    const dir = !to ? was : /^(?:[a-z]:|\/|~|\$)/.test(to) || !was ? to : `${was}/${to}`
    dirs.set(r.agent, dir)
    // Told from the command itself: a run recorded by an older reading of commands (r.run) that
    // only named a runner is not one, and its recorded "passed" is decided again from the exit and output.
    const summary = r.run?.summary || (r.tail ? runSummary(r.tail) : undefined)
    const main = checkOf(r.command, summary)
    if (!main) continue
    const v = runVerdict(r.command, r.ok, summary, r.run?.says)
    // A step is recorded when it ends; it began its duration earlier.
    const one = { command: r.command, input: r.input, agent: r.agent, ts: r.ts, start: r.ts - Math.max(0, r.ms || 0), at }
    const id = { ...main.id, dir }
    // "tsc && vitest run" that passed, passed both.
    if (v.state === 'passed' && exitOf(r.command) === 'direct') for (const p of partsOf(r.command)) {
      const other = { ...p.id, dir }
      if (checkKey(other) !== checkKey(id)) out.push({ ...one, what: p.what, id: other, state: 'passed' })
    }
    out.push({ ...one, what: main.what, id, summary, tail: r.tail, state: v.state, why: v.why })
  }
  return out
}

/**
 * The evidence in a stretch of a chat's trace. `records` are the chat's records in the order they
 * were written; `from` and `to` bound the stretch; `agents`, when given, keeps only what those did.
 * `nameOf` turns an agent's id into the name the person knows.
 */
export function evidenceOf(given: TraceRecord[], from: number, to: number, nameOf: (id: string) => string = (id) => id, agents?: Set<string>, opts: { reply?: string; /** The chat's folder: a helper file in a temporary folder outside it is no code of the project. */ cwd?: string } = {}): Evidence {
  const records = withFiles(given)
  const home = opts.cwd ? `${opts.cwd.replace(/\\/g, '/').replace(/\/+$/, '')}/`.toLowerCase() : ''
  const counts = (p: string): boolean => {
    if (!codeFile(p)) return false
    if (!home) return true
    const f = p.replace(/\\/g, '/')
    return !ASIDE.test(f.toLowerCase().startsWith(home) ? f.slice(home.length) : f)
  }
  const inScope = (r: TraceRecord): boolean => r.ts >= from && r.ts <= to && (!agents || !('agent' in r) || !r.agent || agents.has(r.agent))
  const recs = records.filter(inScope)
  const changed: Evidence['changed'] = []
  const ran: Evidence['ran'] = []
  const passed: Evidence['passed'] = []
  const uncertain: Evidence['uncertain'] = []
  const who = new Set<string>()
  const models = new Set<string>()
  /** The latest run of each check suite, and when code (not words or pictures) last changed, and which file. */
  const lastRun = new Map<string, RanCheck & { by: string }>()
  // Code changes, in record order: a run is current only if none came after it, or while it ran.
  const codeChanges: { ts: number; at: number; path: string; agent: string }[] = []
  let lastChangeAt = -1
  const failedSteps: { at: number; paths?: string[]; name: string; input: string; tail?: string; by: string; agent: string; ts: number; command?: string }[] = []
  let lastSaid = ''
  /** Turns that were stopped, and tasks that did not finish: told together, after the records are read. */
  const stops: { agent: string; self: boolean; ts: number }[] = []
  const unfinished: { id: string; to: string; title: string; status: string }[] = []
  /** Tasks that were seen running: one that never ran was called off, not stopped part way. */
  const began = new Set<string>()
  /** Each round of a goal's check, in order. */
  const checks: { met: boolean; text?: string; round?: number; ts: number }[] = []
  /** Each reviewer's or judge's finished task, the last record of it. */
  const reviews = new Map<string, { by: string; title: string; result: string; ts: number; at: number }>()
  /** The last time something that was written was run or opened, and it went well. */
  let triedAt = -1
  const checked = new Map<number, RanCheck[]>()
  for (const c of checkRuns(recs)) checked.set(c.at, [...(checked.get(c.at) || []), c])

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
        const code = r.paths.find(counts)
        if (code) {
          codeChanges.push({ ts: r.ts, at, path: code, agent: r.agent })
          lastChangeAt = at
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
        const here = checked.get(at)
        const main = here?.[here.length - 1]
        if (r.ok && !main && TRIES.test(r.command)) triedAt = at
        if (main) {
          ran.push({ command: r.command, ok: r.ok, ms: r.ms, by, ts: r.ts, verdict: main.state })
          for (const c of here) lastRun.set(`${c.what}|${checkKey(c.id)}`, { ...c, by })
        } else ran.push({ command: r.command, ok: r.ok, ms: r.ms, by, ts: r.ts })
      }
      else if (r.ok && r.url) triedAt = at
      if (!r.ok) failedSteps.push({ at, paths: r.paths, name: r.name, input: r.input, tail: r.tail, by, agent: r.agent, ts: r.ts, command: r.command })
    } else if (r.t === 'auto' && r.of === 'goal') {
      if (r.event === 'met') checks.push({ met: true, text: r.text, round: r.round, ts: r.ts })
      else if (r.event === 'check' && r.text) checks.push({ met: false, text: r.text, round: r.round, ts: r.ts })
    } else if (r.t === 'task') {
      if (r.status === 'running') began.add(r.id)
      // The task's latest status is where it stands: one taken up again (or finished) after it failed or was stopped is not left unfinished.
      const i = unfinished.findIndex((u) => u.id === r.id)
      if (i >= 0) unfinished.splice(i, 1)
      if (r.status === 'failed' || r.status === 'interrupted' || r.status === 'cancelled') unfinished.push({ id: r.id, to: r.to, title: r.title, status: r.status })
      else if (r.status === 'done' && r.result && REVIEW_TASK.test(r.title)) reviews.set(r.id, { by: nameOf(r.to), title: r.title, result: r.result, ts: r.ts, at })
    }
  }

  // Every round of the goal's check is a review of its own; only the latest says where things
  // stand now. An earlier "not there yet" stays, as an earlier round.
  const reviewed: Evidence['reviewed'] = []
  checks.forEach((ch, i) => {
    const last = i === checks.length - 1
    const round = ch.round ?? i + 1
    reviewed.push({ by: 'Goal checker', what: `Round ${round}`, verdict: ch.met ? `Met${ch.text ? `. ${ch.text}` : ''}` : `Not there yet${ch.text ? `. ${ch.text}` : ''}`, ok: ch.met, ts: ch.ts, earlier: !last || undefined })
    if (last && ch.met) passed.push({ what: 'The goal was checked and is met', detail: ch.text, ts: ch.ts })
    else if (last) uncertain.push({ what: 'The checker said it is not there yet', detail: ch.text })
  })
  // A reviewer or judge who did none of the work: who, what they concluded, and the gaps they named.
  for (const rv of reviews.values()) {
    const gaps = gapsIn(rv.result)
    reviewed.push({ by: rv.by, what: rv.title, verdict: verdictOf(rv.result), ok: !gaps.length, ts: rv.ts })
    // Work went on after it: what it named was read and acted on, or weighed. It stays in the record.
    const after = lastChangeAt > rv.at || undefined
    for (const g of gaps) uncertain.push({ what: `${rv.by}'s review named a gap`, detail: g, minor: after })
  }

  // Each suite on its own: a pass of one never hides a failure of another. A later passing run of the
  // same command with fewer narrowing words (the whole suite after one file) covers the narrower one.
  const suites = [...lastRun.values()]
  const runs: CheckRun[] = []
  // Code that changed after a run was recorded, or while it ran (it began before the change was made),
  // was not what it checked. Same timestamps are told apart by record order.
  // An agent's own steps go one after the other, also when it asked for several in one go: what it changed itself and
  // ended before its check did, the check has seen. A step's time runs from when it was asked for, not from its turn.
  const during = (c: { ts: number; agent: string }, s: { start: number; agent: string }): boolean => c.agent !== s.agent && c.ts > s.start
  const changedSince = (s: { start: number; at: number; agent: string }): boolean => lastChangeAt > s.at || codeChanges.some((c) => during(c, s))
  const changeAfter = (s: { start: number; at: number; agent: string }): string => {
    for (let k = codeChanges.length - 1; k >= 0; k--) {
      const c = codeChanges[k]
      if (c.at > s.at) return `${c.path} changed after it passed, and it was not run again.`
      if (during(c, s)) return `${c.path} changed while it was running, and it was not run again.`
    }
    return ''
  }
  for (const s of suites) {
    // A later pass that covers it settles it, as long as that pass itself was on the final code.
    if (suites.some((o) => o !== s && o.what === s.what && o.state === 'passed' && o.at > s.at && !changedSince(o) && (coversCheck(o.id, s.id) || refreshes(o, s, s.state === 'passed' || codeChanges.some((c) => c.at > s.at))))) continue
    const stale = s.state === 'passed' && changedSince(s)
    runs.push({ what: s.what, command: s.command, state: stale ? 'stale' : s.state, summary: s.summary, why: stale ? changeAfter(s) : s.why, ...(s.state === 'failed' && lastChangeAt > s.at ? { since: true } : {}), by: s.by, ts: s.ts })
  }
  runs.sort((a, b) => a.ts - b.ts)
  const several = (what: string): boolean => runs.filter((r) => r.what === what).length > 1
  const shown = (r: CheckRun): string => (several(r.what) ? (r.summary ? `${r.command}: ${r.summary}` : r.command) : r.summary || r.command)
  for (const r of runs) {
    const kind = r.what.toLowerCase()
    if (r.state === 'passed') passed.push({ what: `${r.what} passed`, detail: shown(r), by: r.by, ts: r.ts })
    else if (r.state === 'stale') uncertain.push({ what: `Files changed after the last ${kind} run`, detail: `${r.what} passed (${shown(r)}), then ${r.why}` })
    else if (r.state === 'failed' && r.since) uncertain.push({ what: `Files changed after the last ${kind} run`, detail: `${r.what} failed (${shown(r)}), then files changed, and it was not run again.` })
    else if (r.state === 'failed') uncertain.push({ what: `${r.what} failed on the last run`, detail: r.why ? `${shown(r)}. ${r.why}` : shown(r) })
    else if (r.state === 'not-run') uncertain.push({ what: `${r.what} were not actually run`, detail: `${r.command}. ${r.why}` })
    // Another run of the same kind on the final code did show one: this one adds no doubt.
    else uncertain.push({ what: `${r.what} ran, but did not show a result`, detail: `${r.command}. ${r.why}`, minor: runs.some((o) => o.what === r.what && o.state === 'passed') || undefined })
  }
  // Changes to code with nothing run after them. Words and pictures alone need no test.
  if (changed.some((c) => counts(c.path)) && !onlyPaper(changed.map((c) => c.path)) && !runs.length && triedAt < lastChangeAt) uncertain.push({ what: 'Files changed, and no test, build or check was run', detail: 'Nothing in the record shows the change working.' })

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
    // Handed out again under the same name, and finished then.
    if (recs.some((r) => r.t === 'task' && r.id !== u.id && r.status === 'done' && r.title === u.title)) continue
    const stopped = u.status === 'interrupted' || u.status === 'cancelled'
    if (stopped && !began.has(u.id)) {
      uncertain.push({ what: `"${u.title}" was called off before it started (${nameOf(u.to)})`, minor: true })
      continue
    }
    uncertain.push({ what: stopped ? `"${u.title}" was stopped before finishing (${nameOf(u.to)})` : `"${u.title}" did not finish (${nameOf(u.to)})`, detail: cut.get(u.to) })
    told.add(u.to)
  }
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
    // The same file was written after all.
    if (f.paths?.length && f.paths.every((p) => recs.some((r, i) => i > f.at && r.t === 'tool' && r.ok && r.paths?.some((x) => same(x, p))))) continue
    // A search that found nothing or a page that did not answer says nothing about the result. What acts on the world, or a file that never got written, does.
    const minor = (f.command ? !EFFECT.test(f.command) : !f.paths?.length) || undefined
    uncertain.push({ what: f.command ? `A command failed: ${f.command.length > 120 ? `${f.command.slice(0, 119)}…` : f.command}` : `A step failed: ${stepWords(f.name, f.input, true)}`, detail: f.tail, minor })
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
  return { from, to, changed, ran, runs, passed: passed.sort((a, b) => a.ts - b.ts), uncertain: [...uniq.filter((u) => !u.minor), ...uniq.filter((u) => u.minor)].slice(0, 12), reviewed: reviewed.sort((a, b) => a.ts - b.ts), agents: [...who], models: [...models] }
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
const TASK_OPEN = /^"(.+)" (?:was called off before it started|was stopped before finishing|did not finish) \((.+)\)$/
const AGENT_OPEN = /^(.+) was stopped before finishing$/
const isOpen = (what: string): boolean => TASK_OPEN.test(what) || AGENT_OPEN.test(what)

/** What the record shows, whatever stands against the work first: where room runs out, that is not the part that is lost. */
export function factsOf(e: Evidence): Fact[] {
  const facts: Fact[] = []
  const add = (tone: Fact['tone'], text: string): void => void (facts.some((f) => f.text === text) || facts.push({ tone, text }))
  // A green sub-suite must not give a failing group a green headline.
  const runs = e.runs || []
  const problems = new Set<string>()
  for (const [state, tone, label] of [['failed', 'bad', 'failed'], ['since', 'warn', 'not run again after changes'], ['stale', 'warn', 'not run again after changes'], ['unknown', 'warn', 'without a clear result']] as const) {
    for (const r of runs) {
      if ((r.state === 'failed' && r.since ? 'since' : r.state) !== state || problems.has(r.what)) continue
      problems.add(r.what)
      add(tone, `${r.what.toLowerCase()} ${label}`)
    }
  }
  const untested = e.uncertain.some((u) => u.what.startsWith('Files changed, and no test')) || (runs.length > 0 && runs.every((r) => r.state === 'not-run'))
  if (untested) add('warn', 'not tested')
  const doubts = e.uncertain.filter((u) => !u.minor)
  const undone = doubts.filter((u) => isOpen(u.what)).length
  if (undone) add('warn', `${undone} ${undone === 1 ? 'task' : 'tasks'} not finished`)
  const open = doubts.filter((u) => u.what !== 'Stopped before finishing' && !isOpen(u.what) && !SAID.test(u.what) && !(untested && NEVER_RAN.test(u.what))).length
  if (open) add('warn', `${open} ${open === 1 ? 'thing' : 'things'} not verified`)
  for (const p of e.passed) if (!problems.has(p.what.replace(/ passed$/, ''))) add('ok', p.what.charAt(0).toLowerCase() + p.what.slice(1))
  // Reviewers by name (the goal's checker is already said by "the goal was checked").
  const reviews = (e.reviewed || []).filter((r) => r.by !== 'Goal checker')
  const by = [...new Set(reviews.map((r) => r.by))]
  if (by.length) add(reviews.every((r) => r.ok || r.earlier) ? 'ok' : 'plain', `reviewed by ${by.length > 2 ? `${by.slice(0, 2).join(', ')} and ${by.length - 2} more` : by.join(' and ')}`)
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
  const real = e.uncertain.filter((u) => !u.minor)
  const undone = real.map((u) => TASK_OPEN.exec(u.what) || AGENT_OPEN.exec(u.what)).filter((m) => !!m).map((m) => (m[2] ? `“${m[1]}” (${m[2]})` : m[1]))
  if (undone.length) {
    const said = undone.slice(0, undone.length === 3 ? 3 : 2)
    const more = undone.length - said.length
    out.push({ kind: 'unfinished', text: more ? `${said.join(', ')} and ${more} more` : said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : said[0] })
  }
  for (const u of real) {
    const more = u.detail ? end(u.detail) : ''
    let m: RegExpExecArray | null
    // The line above already says that it was stopped.
    if (u.what === 'Stopped before finishing' || isOpen(u.what)) continue
    if ((m = /^(.+) failed on the last run$/.exec(u.what))) out.push({ kind: 'failed', text: more ? `${m[1]} failed: ${more}` : `${m[1]} failed` })
    else if ((m = /^(.+)'s review named a gap$/.exec(u.what))) out.push({ kind: 'gap', by: m[1], text: more || 'the review named a gap' })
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
