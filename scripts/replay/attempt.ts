// One attempt: a replay case run once on one build. A git worktree at the case's commit, a fresh
// chat, the same brief to the lead, and when the team is done the harness runs the case's check
// itself and asks a blind checker. Works with any Ensemble build whose Hub has the ordinary
// public methods (createChat, send, openChat, tasksOf, stop, deleteChat), so an older build can
// be one of the arms. Usage comes from Ensemble's own turn records when the build keeps them
// (cost logging, 4.2+), else from Claude Code's transcripts.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import type { Attempt, AttemptUsage, ReplayCase } from './types'

/** The parts of a Hub the harness uses. Loose on purpose: older builds differ in detail. */
export interface ReplayHub {
  createChat(input: { cwd?: string | null; title?: string }): { id: string }
  send(req: { chatId: string; to: string; text: string }): void
  openChat(id: string): { items: Record<string, unknown[]>; states: { accountId: string; phase: string; queued?: number }[] }
  tasksOf(chatId: string): { status: string }[]
  stop(chatId: string, accountId?: string): Promise<void>
  deleteChat(id: string): Promise<void>
  lead(): { id: string } | null | undefined
  accounts: { accounts: { id: string; provider: string; configDir?: string | null }[] }
}

export interface AttemptOptions {
  arm: string
  trial: number
  order: number
  /** Where worktrees are made; each attempt gets a folder of its own and removes it after. */
  workRoot: string
  /** How long the team may work before it is stopped. */
  minutes: number
  /** The blind checker: system prompt and a function that asks a model (or the demo's script). */
  judge: (system: string, prompt: string) => Promise<string>
  checker: string
  readVerdict: (raw: string) => { met: boolean; why: string } | null
  /** Keep the worktree afterwards, to look at what the team did. */
  keep?: boolean
  /** How long a check or the setup may take. */
  checkMinutes?: number
  log?: (...a: unknown[]) => void
  /** Reads the chat's record of agent sessions (for the transcript fallback). */
  sessionsOf?: (chatId: string) => Record<string, { providerSessionId?: string }>
}

/** Git Bash when it is there (agents' commands were written for it), else the system shell. */
function shell(): string | boolean {
  for (const p of ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files (x86)/Git/bin/bash.exe']) if (fs.existsSync(p)) return p
  return process.platform === 'win32' ? true : '/bin/bash'
}

/** Runs a command line in `cwd`; resolves with the exit code (null on timeout) and the end of the output. */
export function run(command: string, cwd: string, ms: number): Promise<{ exit: number | null; ms: number; tail: string }> {
  const t0 = Date.now()
  return new Promise((resolve) => {
    const sh = shell()
    const child = typeof sh === 'string' ? spawn(sh, ['-c', command], { cwd, env: { ...process.env, CI: '1', FORCE_COLOR: '0' } }) : spawn(command, { cwd, shell: true, env: { ...process.env, CI: '1', FORCE_COLOR: '0' } })
    let out = ''
    const take = (b: Buffer): void => {
      out = (out + b.toString('utf8')).slice(-4000)
    }
    child.stdout?.on('data', take)
    child.stderr?.on('data', take)
    const timer = setTimeout(() => {
      out += '\n[the harness stopped it: time limit]'
      try {
        if (process.platform === 'win32' && child.pid) execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' })
        else child.kill('SIGKILL')
      } catch {
        /* already gone */
      }
    }, ms)
    child.on('error', (e) => {
      out += `\n${e.message}`
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ exit: typeof code === 'number' ? code : null, ms: Date.now() - t0, tail: out.replace(/\u001b\[[0-9;]*m/g, '').slice(-2000) })
    })
  })
}

const git = (args: string[], cwd?: string): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000 })

/** Price per million tokens, from Anthropic's list prices (claude-api skill table, cached 2026-11-03). Used only for the transcript fallback. */
export const PRICES: { match: RegExp; input: number; write5m: number; write1h: number; read: number; output: number }[] = [
  { match: /opus-5-5/, input: 4, write5m: 5, write1h: 8, read: 0.2, output: 20 },
  { match: /opus-(5|4-8|4-7|4-6)\b/, input: 5, write5m: 6.25, write1h: 10, read: 0.5, output: 25 },
  { match: /sonnet-5-5/, input: 2, write5m: 2.5, write1h: 4, read: 0.1, output: 10 },
  { match: /sonnet-5\b/, input: 2, write5m: 2.5, write1h: 4, read: 0.2, output: 10 },
  { match: /sonnet-4-6/, input: 3, write5m: 3.75, write1h: 6, read: 0.3, output: 15 },
  // Haiku 5.5: prompts over 100K tokens cost five times as much; not modelled here.
  { match: /haiku-5-5/, input: 0.1, write5m: 0.125, write1h: 0.2, read: 0.01, output: 0.5 },
  { match: /haiku-4-5/, input: 1, write5m: 1.25, write1h: 2, read: 0.1, output: 5 },
  { match: /fable-5-2/, input: 8, write5m: 10, write1h: 16, read: 0.2, output: 40 },
]

const empty = (from: AttemptUsage['from']): AttemptUsage => ({ turns: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, usd: 0, unpriced: 0, from })

/** Usage from Ensemble's own turn rows (builds with cost logging). */
function fromRows(items: Record<string, unknown[]>): AttemptUsage | null {
  const u = empty('ensemble')
  let any = false
  for (const rows of Object.values(items)) {
    for (const r of rows as { kind?: string; usage?: { input?: number; cacheWrite?: number; cacheRead?: number; output?: number; usd?: number } }[]) {
      if (r.kind !== 'turn') continue
      u.turns++
      if (!r.usage) {
        u.unpriced++
        continue
      }
      any = true
      u.input += r.usage.input || 0
      u.cacheWrite += r.usage.cacheWrite || 0
      u.cacheRead += r.usage.cacheRead || 0
      u.output += r.usage.output || 0
      if (typeof r.usage.usd === 'number') u.usd += r.usage.usd
      else u.unpriced++
    }
  }
  return any ? u : null
}

/** How Claude Code names a project folder after the working folder: every character that is not a letter or a digit becomes "-". */
export const projectDirName = (cwd: string): string => path.resolve(cwd).replace(/[^A-Za-z0-9]/g, '-')

/** Every transcript file Claude Code wrote for work in `cwd`, across the given config folders (sub-agents' files included). */
export function transcriptsFor(configDirs: string[], cwd: string): string[] {
  const want = projectDirName(cwd).toLowerCase()
  const files: string[] = []
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name))
      else if (e.name.endsWith('.jsonl')) files.push(path.join(d, e.name))
    }
  }
  for (const conf of new Set(configDirs)) {
    const root = path.join(conf, 'projects')
    let dirs: string[] = []
    try {
      dirs = fs.readdirSync(root)
    } catch {
      continue
    }
    for (const d of dirs) if (d.toLowerCase() === want) walk(path.join(root, d))
  }
  return files
}

/**
 * Usage from Claude Code's own transcripts, priced from the list above. Every arm is measured this
 * way when it can be (the attempt's worktree folder is unique, so its project folder holds that
 * attempt's conversations and nothing else), so an older build without cost logging and a newer
 * one are priced alike. Codex turns are not in these files.
 */
export function fromTranscripts(files: string[], turns: number): AttemptUsage {
  const u = empty('transcripts')
  u.turns = turns
  let found = false
  const seen = new Set<string>()
  for (const file of files) {
    {
      found = true
      for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        if (!line.includes('"usage"')) continue
        let r: { type?: string; message?: { id?: string; model?: string; usage?: Record<string, number> & { cache_creation?: { ephemeral_1h_input_tokens?: number } } } }
        try {
          r = JSON.parse(line)
        } catch {
          continue
        }
        const m = r.message
        if (r.type !== 'assistant' || !m?.usage || (m.id && seen.has(m.id))) continue
        if (m.id) seen.add(m.id)
        const x = m.usage
        const write = x.cache_creation_input_tokens || 0
        const write1h = Math.min(write, x.cache_creation?.ephemeral_1h_input_tokens || 0)
        u.input += x.input_tokens || 0
        u.cacheWrite += write
        u.cacheRead += x.cache_read_input_tokens || 0
        u.output += x.output_tokens || 0
        const p = PRICES.find((q) => q.match.test(m.model || ''))
        if (!p) {
          u.unpriced++
          continue
        }
        u.usd += ((x.input_tokens || 0) * p.input + (write - write1h) * p.write5m + write1h * p.write1h + (x.cache_read_input_tokens || 0) * p.read + (x.output_tokens || 0) * p.output) / 1_000_000
      }
    }
  }
  return found ? u : empty('none')
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Runs one attempt. Never throws: what went wrong is recorded on the attempt. */
export async function runAttempt(hub: ReplayHub, c: ReplayCase, o: AttemptOptions): Promise<Attempt> {
  const log = o.log || ((): void => {})
  const started = Date.now()
  const checkMs = (o.checkMinutes ?? 15) * 60_000
  const base: Attempt = {
    caseId: c.id,
    arm: o.arm,
    trial: o.trial,
    order: o.order,
    startedAt: started,
    ms: 0,
    timedOut: false,
    alreadyPassing: null,
    usage: empty('none'),
    steps: 0,
    check: { passed: false, exit: null, ms: 0, tail: '' },
    checker: { met: null, why: '' },
    verified: false,
  }
  // The folder's name says nothing about the arm: the blind checker is shown the path.
  const wt = path.join(o.workRoot, `${c.id}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`)
  let chatId: string | null = null
  try {
    fs.mkdirSync(o.workRoot, { recursive: true })
    if (fs.existsSync(wt)) {
      try {
        git(['-C', c.repo, 'worktree', 'remove', '--force', wt])
      } catch {
        fs.rmSync(wt, { recursive: true, force: true })
      }
    }
    git(['-C', c.repo, 'worktree', 'add', '--detach', wt, c.commit])
    const cwd = path.join(wt, c.subdir)
    if (c.setup) {
      const s = await run(c.setup.command, path.join(wt, c.setup.dir), checkMs)
      if (s.exit !== 0) return { ...base, ms: Date.now() - started, error: `setup: ${c.setup.command} exited ${s.exit}: ${s.tail.slice(-300)}` }
    }
    const before = await run(c.check.command, cwd, checkMs)
    base.alreadyPassing = before.exit === 0

    // The team works on the brief in a fresh chat.
    const lead = hub.lead()
    if (!lead) return { ...base, ms: Date.now() - started, error: 'no lead account' }
    const chat = hub.createChat({ cwd, title: `Replay: ${c.title}`.slice(0, 80) })
    chatId = chat.id
    const t0 = Date.now()
    hub.send({ chatId: chat.id, to: lead.id, text: c.brief })
    const settled = (): boolean => {
      const open = hub.openChat(chat.id)
      const busy = open.states.some((s) => s.phase !== 'idle' && s.phase !== 'error') || open.states.some((s) => (s.queued || 0) > 0)
      return !busy && !hub.tasksOf(chat.id).some((t) => t.status === 'running' || t.status === 'queued')
    }
    let calm = 0
    await wait(1500)
    while (calm < 2) {
      if (Date.now() - t0 > o.minutes * 60_000) {
        base.timedOut = true
        await hub.stop(chat.id)
        await wait(5000)
        break
      }
      calm = settled() ? calm + 1 : 0
      await wait(calm ? 1500 : 2000)
    }
    const items = hub.openChat(chat.id).items
    const turns = Object.values(items).reduce((s, rows) => s + (rows as { kind?: string }[]).filter((r) => r.kind === 'turn').length, 0)
    base.steps = Object.values(items).reduce((s, rows) => s + (rows as { kind?: string }[]).filter((r) => r.kind === 'tool').length, 0)
    // The same measure for every build: Claude Code's transcripts for this worktree, when there are any; else Ensemble's own turn rows.
    const files = transcriptsFor(
      hub.accounts.accounts.flatMap((a) => (a.provider === 'claude' ? [a.configDir || path.join(os.homedir(), '.claude')] : [])),
      cwd,
    )
    base.usage = files.length ? fromTranscripts(files, turns) : fromRows(items) || empty('none')
    if (base.usage.from === 'none') base.usage.turns = turns
    const leadRows = (items[lead.id] || []) as { kind?: string; text?: string }[]
    const report = [...leadRows].reverse().find((r) => r.kind === 'assistant' && r.text?.trim())?.text || ''

    // The harness checks; the agents' word does not count.
    const changed = (() => {
      try {
        return git(['-C', wt, 'status', '--porcelain']).trim().split('\n').filter(Boolean).slice(0, 60).join('\n')
      } catch {
        return ''
      }
    })()
    const after = await run(c.check.command, cwd, checkMs)
    base.check = { passed: after.exit === 0, exit: after.exit, ms: after.ms, tail: after.tail.slice(-800) }
    try {
      const prompt = [
        `The goal: ${c.brief.trim().slice(0, 6000)}`,
        `Done when: the work the goal asks for is done, and \`${c.check.command}\` passes in ${c.subdir || 'the repository'}.`,
        `The team's folder: ${cwd}`,
        `The app's record, made after the team finished:\n- Files changed or added (git status):\n${changed || '(none)'}\n- The harness ran \`${c.check.command}\`: exit ${after.exit}. The end of its output:\n${after.tail.slice(-1500)}`,
        `The lead's report:\n${report.slice(-6000) || '(no report)'}`,
      ].join('\n\n')
      const v = o.readVerdict(await o.judge(o.checker, prompt))
      base.checker = v ? { met: v.met, why: v.why } : { met: null, why: 'the checker gave no verdict' }
    } catch (e) {
      base.checker = { met: null, why: `the checker could not be asked: ${(e as Error).message}` }
    }
    base.verified = base.check.passed && base.checker.met === true
    base.ms = Date.now() - started
    log(`${c.id} ${o.arm} trial ${o.trial}: ${base.verified ? 'verified' : 'not verified'} (check ${base.check.passed ? 'passed' : 'failed'}, checker ${base.checker.met}), ${base.usage.turns} turns, $${base.usage.usd.toFixed(4)}`)
    return base
  } catch (e) {
    return { ...base, ms: Date.now() - started, error: (e as Error).message.slice(0, 500) }
  } finally {
    if (chatId) await hub.deleteChat(chatId).catch(() => {})
    if (!o.keep) {
      try {
        git(['-C', c.repo, 'worktree', 'remove', '--force', wt])
      } catch {
        fs.rmSync(wt, { recursive: true, force: true })
        try {
          git(['-C', c.repo, 'worktree', 'prune'])
        } catch {
          /* nothing to prune */
        }
      }
    }
  }
}
