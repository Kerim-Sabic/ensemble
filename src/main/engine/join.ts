import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { isOver, mayStart, notReady, type Job, type JobReply, type Part } from '@shared/job'
import { shared } from '@shared/shape'
import type { Chat, Task } from '@shared/types'
import { kindOf } from '../learning'
import { gitRoot } from '../repository'
import { commitLeftovers, freeGb, identity, MIN_FREE_GB, placeFor, runGit, type createWorktree, type RepoInfo } from '../worktrees'
import type { Engine } from './index'
import { owns } from './lead'
import type { JoinPart } from './part'

// Many hands, one result (part C). A job in a git project has a branch of its own, `ensemble/<job>`. Every task's copy
// is made from it and goes back into it by itself once its checks pass; what comes next starts from there. The
// person's branch is touched by one thing only: their "Take it".
//
// One part at a time: what its author left lying is committed → does it clash? → it is put together in the job's own
// copy → the project's quick checks → the branch moves. Until that last step nothing has changed, so a stop at any
// moment leaves the branch either as it was or with the whole part in it.

type Wt = NonNullable<Task['worktree']>
type CopyFrom = Partial<Parameters<typeof createWorktree>[0]>

/** How often a part is sent back before the lead is asked instead. */
export const ROUNDS = 3
/** A check that takes longer is no quick one: the part goes in without it, and that is said. */
const QUICK_MS = 120_000
const CHECK_MS = 10 * 60_000

/** The checks stop the work between any two steps by this. */
export const joinIo = { step: (_at: string): void => {} }

/** Everything in the joined copy but the link to what is installed. */
const OWN = ['--', '.', ':(exclude)node_modules']

const DONE_WITH = new Set<Task['status']>(['done', 'failed', 'cancelled'])
const names = (files: string[]): string => (files.length <= 3 ? files.join(', ') : `${files.slice(0, 3).join(', ')} and ${files.length - 3} more`)

/** The project's own checks that take little time, by the names projects give them. */
export function quickChecks(folder: string, quick: (command: string) => boolean | undefined = () => undefined): string[] {
  let scripts: Record<string, string>
  try {
    scripts = (JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }).scripts || {}
  } catch {
    return []
  }
  const by = fs.existsSync(path.join(folder, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(folder, 'yarn.lock')) ? 'yarn' : 'npm'
  const has = (...list: string[]): string | undefined => list.find((n) => scripts[n] && !/no test specified/.test(scripts[n]))
  const types = has('typecheck', 'type-check', 'check-types', 'check:types', 'types', 'tsc')
  const fast = has('test:quick', 'test:fast', 'test:unit')
  // The full tests only where this computer has seen them end soon.
  const all = !fast && has('test')
  const run = (n: string): string => `${by} run ${n}`
  return [types && run(types), fast && run(fast), all && quick(run(all)) && run(all)].filter((x): x is string => !!x)
}

export class Join implements JoinPart {
  /** Jobs that are being put together now, and how to end it. */
  private busy = new Map<string, AbortController>()
  private closed = false
  /** Tasks that write in a folder without copies, waiting for the one before them. */
  private turns = new Map<string, { chatId: string; note?: string }>()

  /** `checksOf`: which commands prove a joined state. */
  constructor(private engine: Engine, private checksOf: (copy: string) => string[] = (copy) => quickChecks(copy, (c) => this.soon(c, copy)), private io = joinIo) {}

  private get host(): Engine['host'] { return this.engine.host }
  private soon(command: string, cwd: string): boolean | undefined {
    try {
      const u = this.host.times()?.usual(cwd, command)?.usual
      return u && !u.atLeast ? u.mid <= QUICK_MS : undefined
    } catch {
      return undefined
    }
  }
  private task_(job: Job, id: string): Task | undefined { return this.host.tasks(job.chatId).find((t) => t.id === id) }
  private partOf(job: Job | null, taskId: string): Part | undefined { return job?.parts.find((p) => p.taskId === taskId) }

  /** Changes one part. False: not on disk, so what was to follow does not happen. */
  private put(jobId: string, taskId: string, patch: Partial<Part>, result?: Partial<NonNullable<Job['result']>>): boolean {
    const job = this.engine.jobs.get(jobId)
    if (!job || this.closed) return false
    return this.engine.jobs.set(jobId, {
      parts: job.parts.map((p) => (p.taskId === taskId ? { ...p, ...patch } : p)),
      ...(result && job.result ? { result: { ...job.result, ...result } } : {}),
    }).ok
  }

  // ───────────── where a copy comes from ─────────────

  copyFrom(chat: Chat, task: Task): CopyFrom | undefined {
    if (task.parallel) return undefined
    return {
      from: async (repo, root) => {
        const job = this.engine.jobFor(chat.id, task.cause)
        if (!job) throw new Error('The job could not be written down.')
        // Several parts begin in the same moment: the first makes the branch, the others take it.
        const line = (this.making.get(job.id) ?? Promise.resolve()).catch(() => {}).then(() => this.branchOf(this.engine.jobs.get(job.id)!, repo, root))
        this.making.set(job.id, line)
        return line
      },
    }
  }

  private making = new Map<string, Promise<unknown>>()

  /** The job's branch and its copy, made at the first part from where the person's branch is now. */
  private async branchOf(job: Job, repo: RepoInfo, root?: string | null): Promise<{ branch: string; sha: string }> {
    if (!repo.branch) throw new Error('The project folder is on no branch.')
    const branch = `ensemble/${job.id}`
    const now = await this.tip(repo.root, branch)
    if (job.result && now) return { branch, sha: now }
    // Cut short in the middle of being made: the branch is there and the record is not.
    const sha = now ?? repo.head
    const at = placeFor(repo.root, job.id, root)
    if (!now && !(await runGit(repo.root, ['branch', branch, sha])).ok) throw new Error('git could not make a branch for the joined result.')
    this.io.step('branch')
    const r = this.engine.jobs.set(job.id, { result: { branch, copy: at, from: repo.branch, base: repo.head, sha } })
    if (!r.ok) throw new Error(r.why)
    return { branch, sha }
  }

  private async tip(repo: string, branch: string): Promise<string | null> {
    const r = await runGit(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])
    return r.ok ? r.out.trim() : null
  }

  /** The copy the parts are put together in, on no branch, with what the job's branch holds. */
  private async copy(job: Job, repo: string): Promise<string> {
    const at = job.result!.copy
    if (!fs.existsSync(path.join(at, '.git'))) {
      const free = freeGb(path.dirname(at))
      if (free !== null && free < MIN_FREE_GB) throw new Error(`Only ${free} GB is free on the drive.`)
      await runGit(repo, ['worktree', 'prune'])
      const made = await runGit(repo, ['worktree', 'add', '--force', '--detach', at, job.result!.branch])
      if (!made.ok) throw new Error(made.err.trim().split('\n').pop() || 'git could not make the copy.')
    }
    // What is installed is not in git. A link costs nothing, and is taken away as a link.
    const mods = path.join(at, 'node_modules')
    const theirs = path.join(repo, 'node_modules')
    if (!fs.existsSync(mods) && fs.existsSync(theirs)) try { fs.symlinkSync(theirs, mods, 'junction') } catch { /* the checks say what is missing */ }
    return at
  }

  /** What the lead changed in the joined copy itself is part of the result too. */
  private async leadsOwn(job: Job, at: string, tip: string, repo: string): Promise<string> {
    // The usual case, in one look: it holds the branch and nobody changed anything.
    const look = await runGit(at, ['status', '--porcelain=v2', '--branch', ...OWN])
    if (look.ok && !this.cut.has(job.id) && look.out.includes(`# branch.oid ${tip}`) && !look.out.split('\n').some((l) => l && !l.startsWith('#'))) return tip
    if ((await runGit(at, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD'])).ok) await runGit(at, ['merge', '--abort'])
    const head = (await runGit(at, ['rev-parse', 'HEAD'])).out.trim()
    const cut = this.cut.delete(job.id)
    if (cut || (head !== tip && (await this.unfinished(job, at, head)))) {
      // The app ended in the middle of a join: what lies there is half of that, not the lead's work. Kept, not joined.
      if (cut && (await this.dirty(at))) {
        await this.commit(at, 'What lay in the joined copy when the app ended')
        await runGit(at, ['branch', '-f', `${job.result!.branch}-aside`, 'HEAD'])
        this.engine.jobs.note(job.id, `The app ended while a part was being put in. What lay there is kept on ${job.result!.branch}-aside, and the part is put in anew.`)
      }
      await this.backTo(job, at, tip)
      return tip
    }
    await this.commit(at, `Changes made in the joined result (${job.title.replace(/\s+/g, ' ').slice(0, 60)})`)
    const next = (await runGit(at, ['rev-parse', 'HEAD'])).out.trim()
    if (next === tip) return tip
    if ((await runGit(at, ['merge-base', '--is-ancestor', tip, next])).ok && (await runGit(repo, ['update-ref', `refs/heads/${job.result!.branch}`, next, tip])).ok) return next
    await this.backTo(job, at, tip)
    return tip
  }

  /** Who commits: asked once per project. */
  private known = new Map<string, Promise<string[]>>()
  private who(at: string): Promise<string[]> {
    let w = this.known.get(at)
    if (!w) this.known.set(at, (w = identity(at)))
    return w
  }

  private async dirty(at: string): Promise<boolean> {
    return !!(await runGit(at, ['status', '--porcelain', ...OWN])).out.trim()
  }
  private async commit(at: string, about: string): Promise<string | null> {
    if (!(await this.dirty(at))) return null
    await runGit(at, ['add', '-A', ...OWN])
    const r = await runGit(at, [...(await this.who(at)), 'commit', '--no-verify', '-m', about])
    if (!r.ok) throw new Error('Changes in the joined copy could not be saved.')
    return (await runGit(at, ['rev-parse', 'HEAD'])).out.trim()
  }

  /** The joined copy shows the job's branch again. What the lead changed there meanwhile stays. */
  private async backTo(job: Job, at: string, tip: string): Promise<void> {
    const mine = await this.commit(at, `Changes made in the joined result (${job.title.replace(/\s+/g, ' ').slice(0, 60)})`)
    const r = await runGit(at, ['checkout', '--detach', '--force', tip])
    if (!r.ok) throw new Error('The joined copy could not be set back.')
    if (!mine || (await runGit(at, [...(await this.who(at)), 'cherry-pick', mine])).ok) return
    await runGit(at, ['cherry-pick', '--abort'])
    await runGit(at, ['branch', '-f', `${job.result!.branch}-aside`, mine])
    this.engine.jobs.note(job.id, `Changes made in the joined copy did not fit without the part that was sent back. They are kept on ${job.result!.branch}-aside.`)
  }

  /** A join that was made in the copy and never let in, because the app ended or its checks were red. */
  private async unfinished(job: Job, at: string, head: string): Promise<boolean> {
    const about = (await runGit(at, ['log', '-1', '--format=%s', head])).out.trim()
    return job.parts.some((p) => p.state !== 'joined' && about === this.about(job, p.taskId))
  }
  private about(job: Job, taskId: string): string {
    return `Join ${taskId}: ${this.task_(job, taskId)?.title || ''}`.replace(/\s+/g, ' ').trim()
  }

  // ───────────── the queue ─────────────

  /** A task was made or changed. */
  task(task: Task, job: Job | null): void {
    if (DONE_WITH.has(task.status)) this.nextTurn(task)
    const wt = task.worktree
    if (!job || isOver(job.state) || !wt || !job.result || wt.base !== job.result.branch) return
    const part = this.partOf(job, task.id)
    if (!part) {
      if (task.status === 'queued' || task.status === 'running') this.engine.jobs.set(job.id, { parts: [...job.parts, { taskId: task.id, branch: wt.branch, state: 'open', owner: task.to }] })
      return
    }
    if (task.status === 'done' && (part.state === 'open' || part.state === 'clash' || part.state === 'failed')) {
      if (this.put(job.id, task.id, { state: 'queued', owner: task.to })) this.go(job.id)
    } else if ((task.status === 'running' || task.status === 'queued') && part.state !== 'open') {
      // Asked for changes after it was in: it comes in again.
      this.put(job.id, task.id, { state: 'open', owner: task.to })
    } else if ((task.status === 'failed' || task.status === 'cancelled') && part.state !== 'joined') {
      // Nothing waits for work that will not come. Its copy stays as it is.
      this.engine.jobs.set(job.id, { parts: job.parts.filter((p) => p.taskId !== task.id) })
      this.engine.jobs.note(job.id, `“${task.title}” is not in the result: it ${task.status === 'failed' ? 'did not finish' : 'was stopped'}.`)
    }
  }

  /** What waits for a task starts when that task's work is in, so that it starts from it. */
  holdNext(task: Task, job: Job | null): boolean {
    const part = this.partOf(job, task.id)
    return !!part && part.state !== 'joined'
  }

  /** The job changed: it may go on now. */
  jobChanged(job: Job): void {
    if (mayStart(job.state) && job.parts.some((p) => p.state === 'queued')) this.go(job.id)
  }

  /** Jobs the last close of the app caught in the middle of a join. */
  private cut = new Set<string>()

  start(): void {
    for (const job of this.engine.jobs.list()) {
      if (isOver(job.state) || !job.parts.length) continue
      if (job.parts.some((p) => p.state === 'checking')) this.cut.add(job.id)
      const parts = job.parts.map((p): Part => {
        // Done, and the app ended before it could be queued or sent back: looked at anew.
        const again = p.state === 'checking' || (p.state !== 'joined' && this.task_(job, p.taskId)?.status === 'done')
        return again ? { ...p, state: 'queued' } : p
      })
      if (parts.some((p, i) => p !== job.parts[i])) this.engine.jobs.set(job.id, { parts })
    }
  }

  private go(jobId: string): void {
    if (this.busy.has(jobId) || this.closed) return
    const abort = new AbortController()
    this.busy.set(jobId, abort)
    const work = async (): Promise<void> => {
      for (;;) {
        const job = this.engine.jobs.get(jobId)
        const part = job?.parts.find((p) => p.state === 'queued')
        // Asked before each one: a job that was stopped or paused takes nothing more in.
        if (!job || !part || this.closed || abort.signal.aborted || typeof this.engine.may(jobId) === 'string') return
        await this.bring(job, part, abort.signal)
      }
    }
    void work().catch((e: unknown) => {
      if (!this.closed) console.error('[join]', (e as Error).message)
    }).finally(() => {
      this.busy.delete(jobId)
      const job = this.engine.jobs.get(jobId)
      if (!this.closed && !abort.signal.aborted && job && mayStart(job.state) && job.parts.some((p) => p.state === 'queued') && !this.stuck.has(jobId)) this.go(jobId)
    })
  }
  /** Something about the drive or git is wrong: not tried again and again, but at the next change of a task. */
  private stuck = new Set<string>()

  private async bring(was: Job, part: Part, signal: AbortSignal): Promise<void> {
    let job = was
    const task = this.task_(job, part.taskId)
    const wt = task?.worktree
    if (!task || !wt || !job.result) return void this.engine.jobs.set(job.id, { parts: job.parts.filter((p) => p !== part) })
    const repo = wt.repo
    const branch = job.result.branch
    try {
      if (!this.put(job.id, task.id, { state: 'checking' })) { this.stuck.add(job.id); throw new Error('The job could not be written down.') }
      job = this.engine.jobs.get(job.id)!
      this.io.step('checking')
      const tip = await this.tip(repo, branch)
      if (!tip) throw new Error(`The branch ${branch} is gone.`)
      await commitLeftovers(wt, `${task.title} (${task.id})`)
      this.io.step('leftovers')
      const theirs = await this.tip(repo, wt.branch)
      if (!theirs) throw new Error(`The branch ${wt.branch} is gone.`)
      // It is in already: the app ended between the branch and the note about it. Or there was nothing to bring.
      if ((await runGit(repo, ['merge-base', '--is-ancestor', theirs, branch])).ok) return this.joined(job, task, tip, await this.filesOf(repo, wt.baseSha, theirs))
      const clash = await runGit(repo, ['merge-tree', '--write-tree', '--name-only', '--no-messages', branch, wt.branch])
      if (clash.code === 1) return await this.clash(job, task, wt, clash.out.split('\n').slice(1).map((l) => l.trim()).filter(Boolean))
      if (!clash.ok) throw new Error('git could not say whether it clashes.')
      const at = await this.copy(job, repo)
      const from = await this.leadsOwn(job, at, tip, repo)
      this.io.step('copy')
      const merged = await runGit(at, [...(await this.who(at)), 'merge', '--no-ff', '--no-verify', '-m', this.about(job, task.id), wt.branch])
      if (!merged.ok) {
        await runGit(at, ['merge', '--abort'])
        const files = await runGit(repo, ['merge-tree', '--write-tree', '--name-only', '--no-messages', from, wt.branch])
        if (files.code === 1) return await this.clash(job, task, wt, files.out.split('\n').slice(1).map((l) => l.trim()).filter(Boolean))
        throw new Error(merged.err.trim().split('\n').pop() || 'git refused the join.')
      }
      const sha = (await runGit(at, ['rev-parse', 'HEAD'])).out.trim()
      this.io.step('merged')
      this.green.delete(job.id)
      const red = await this.check(job, at, signal)
      if (signal.aborted || this.closed || typeof this.engine.may(job.id) === 'string') {
        // Stopped meanwhile: the branch has not moved, and does not.
        await this.backTo(job, at, from)
        this.put(job.id, task.id, { state: 'queued' })
        return
      }
      if (red) {
        await this.backTo(job, at, from)
        return await this.red(job, task, red)
      }
      this.io.step('checked')
      if (!(await runGit(repo, ['update-ref', `refs/heads/${branch}`, sha, from])).ok) {
        // Someone moved the branch by hand: put together once more, from where it is now.
        await this.backTo(job, at, from)
        this.put(job.id, task.id, { state: 'queued' })
        return
      }
      this.io.step('moved')
      this.stuck.delete(job.id)
      this.joined(job, task, sha, await this.filesOf(repo, from, sha))
    } catch (e) {
      if (this.closed) throw e
      const why = (e as Error).message
      console.error('[join]', why)
      this.stuck.add(job.id)
      this.put(job.id, task.id, { state: 'failed' })
      this.engine.jobs.note(job.id, `“${task.title}” could not be put into the result: ${why}`)
      this.tellLead(job, `“${task.title}” (${task.id}) could not be put into the joined result: ${why} Its work is safe on branch \`${wt.branch}\`. Put this right, then hand it back with changes to make, or say what is missing.`)
    }
  }

  /** Null: git could not say. */
  private async filesOf(repo: string, from: string, to: string): Promise<string[] | null> {
    const r = await runGit(repo, ['diff', '--name-only', '--no-renames', '-z', from, to])
    return r.ok ? r.out.split('\0').filter(Boolean) : null
  }

  private joined(job: Job, task: Task, sha: string, files: string[] | null): void {
    if (!this.put(job.id, task.id, { state: 'joined', sha, files: files?.slice(0, 400) }, { sha })) throw new Error('The join could not be written down.')
    this.io.step('noted')
    // One that came back red counts as what it was, not as what it became.
    if (this.green.delete(job.id) && !this.reds.has(`${job.id}:${task.id}`)) this.host.proven(task, true)
    this.engine.proof?.joined(this.engine.jobs.get(job.id)!, task.id, files)
    this.host.next(job.chatId, task.id)
    const now = this.engine.jobs.get(job.id)
    // The last one is in: the lead hears where the whole is, once.
    if (now && now.parts.length > 1 && now.parts.every((p) => p.state === 'joined') && !this.host.tasks(job.chatId).some((t) => t.status === 'running' || t.status === 'queued')) {
      this.tellLead(now, `All ${now.parts.length} parts are in one result now, on branch \`${now.result!.branch}\`, and the project's quick checks passed on it. The whole is at ${now.result!.copy}. Look at it there as its user would. What you still change, change in that folder; it becomes part of the result. The person's own branch gets it when they press "Take it": do not merge it yourself.`)
    }
  }

  /** The whole does not have to be asked for: whoever leads hears of it between two steps. */
  private tellLead(job: Job, text: string): void {
    const chat = this.host.chat(job.chatId)
    const lead = chat && this.host.lead(chat)
    if (lead) this.host.wake({ chatId: job.chatId, agentId: lead.id }, `<note from="Ensemble">\n${text}\n</note>`)
  }

  /** The one who knows the later part puts the two together. Gone, or tried often enough: the lead does. */
  private async back(job: Job, task: Task, state: 'clash' | 'failed', what: string, line: string, up = false): Promise<void> {
    const chat = this.host.chat(job.chatId)
    const lead = chat && this.host.lead(chat)
    const owner = this.host.account(task.to)
    const gone = !owner?.enabled || !!owner.spawned?.gone || (chat && !this.engine.mayUse(chat, owner))
    const often = (task.worktree?.rounds || 0) >= ROUNDS
    if ((gone || often) && lead && task.to !== lead.id) {
      task.to = lead.id
      if (task.worktree) task.worktree.rounds = 0
      this.host.saveTask(task)
    } else if (often) {
      this.put(job.id, task.id, { state })
      this.engine.jobs.note(job.id, `“${task.title}” is still not in the result after ${ROUNDS} tries.`)
      return this.tellLead(job, `“${task.title}” (${task.id}) is still not in the joined result after ${ROUNDS} tries. Tell the person what is missing.`)
    }
    if (!this.put(job.id, task.id, { state, owner: task.to })) return
    this.engine.jobs.note(job.id, line)
    this.io.step('back')
    const r = await this.host.sendBack(job.chatId, task.id, what, up)
    if (!r.ok) this.tellLead(job, `“${task.title}” (${task.id}) has to be changed before it fits the joined result, and could not be sent back: ${r.error} ${what}`)
  }

  private clash(job: Job, task: Task, wt: Wt, files: string[]): Promise<void> {
    const now = this.engine.jobs.get(job.id)!
    const others = now.parts.filter((p) => p.state === 'joined' && p.files?.some((f) => files.includes(f))).map((p) => this.task_(job, p.taskId)).filter((t): t is Task => !!t)
    const whose = others.length ? ` What is there came from ${others.map((t) => `“${t.title}” (${t.id})`).join(' and ')}.` : ''
    return this.back(job, task, 'clash',
      `Your part and what was joined before it change the same places: ${files.join(', ')}.${whose}\nIn your copy (${wt.path}) run \`git merge ${now.result!.branch}\`, keep what both of them were for, run the checks that cover it, commit, and report again in a few lines. Change nothing else.`,
      `“${task.title}” changes the same places as an earlier part (${names(files)}). ${this.host.account(task.to)?.name || 'Its author'} puts the two together.`)
  }

  /** Parts whose checks failed with everything together, and how often. */
  private reds = new Map<string, number>()

  private red(job: Job, task: Task, red: { command: string; tail: string }): Promise<void> {
    const key = `${job.id}:${task.id}`
    const times = (this.reds.get(key) || 0) + 1
    this.reds.set(key, times)
    // Once may be how the parts meet. Twice is the work: it goes on one model up, and counts against the one that did it.
    if (times === 2) this.host.proven(task, false)
    return this.back(job, task, 'failed',
      `Together with the parts that are joined already, \`${red.command}\` fails, so your part is not in the result yet:\n${red.tail.slice(-3000)}\nIn your copy run \`git merge ${job.result!.branch}\`, find the cause, put it right, run \`${red.command}\` until it passes, commit, and report again in a few lines.`,
      `“${task.title}” goes back: \`${red.command}\` failed with everything together.`, times >= 2)
  }

  // ───────────── the checks ─────────────

  proofs(job: Job): string[] {
    const chat = this.host.chat(job.chatId)
    const root = chat && gitRoot(chat.cwd)
    return root ? this.checksOf(root) : []
  }

  /** Joins whose checks ran to their end and were green: that says something about the work. */
  private green = new Set<string>()

  private async check(job: Job, at: string, signal: AbortSignal): Promise<{ command: string; tail: string } | null> {
    const may = this.engine.may(job.id)
    if (typeof may === 'string') return null
    const list = this.checksOf(at)
    if (!list.length) return null
    // "Ask first" means every command: the app does not run the project's scripts there on its own either.
    if (may.permission === 'ask') return this.engine.jobs.note(job.id, 'Joined without running the checks: this chat asks before every command.'), null
    for (const command of list) {
      const r = this.engine.runs
        ? await this.engine.runs.check(job, { command, cwd: at, what: 'The quick checks before a part goes in' }, signal).then(({ run, tail }) => ({ code: run.state === 'ended' ? run.code ?? 1 : null, tail }))
        : await runHere(command, at, signal)
      if (signal.aborted) return null
      if (r.code === 0) this.green.add(job.id)
      // Cut off or never started says nothing about the work.
      if (r.code === null) this.engine.jobs.note(job.id, `\`${command}\` did not come to an end, so this part went in without it.`)
      else if (r.code !== 0) return { command, tail: r.tail }
    }
    return null
  }

  // ───────────── without git ─────────────

  /** One folder, no copies: the ones who write take turns, unless their briefs name files of their own and share none. */
  holdTask(task: Task, _job: Job | null, note?: string): boolean {
    if (!this.writesHere(task)) return false
    const all = this.host.tasks(task.chatId)
    // Whoever handed this out waits for it: their own part, and the one above it, must not hold it up, or nobody ever goes on.
    const above = new Set<string>()
    for (let t = all.find((x) => (task.parentTaskId ? x.id === task.parentTaskId : x.status === 'running' && x.to === task.from)); t && !above.has(t.id); t = all.find((x) => x.id === t!.parentTaskId)) above.add(t.id)
    const other = all.find((t) => t.id !== task.id && t.status === 'running' && !above.has(t.id) && this.writesHere(t) && !this.apart(t, task))
    if (!other) {
      this.turns.delete(`${task.chatId}:${task.id}`)
      return false
    }
    this.turns.set(`${task.chatId}:${task.id}`, { chatId: task.chatId, note })
    return true
  }

  private writesHere(task: Task): boolean {
    const chat = this.host.chat(task.chatId)
    if (!chat || task.worktree || task.parallel || (task.kind || kindOf(task.title, task.brief)) !== 'code') return false
    return task.worktreeWanted === false || chat.worktrees === false || !gitRoot(chat.cwd)
  }

  private apart(a: Task, b: Task): boolean {
    const [x, y] = [a, b].map((t) => owns(`${t.title}\n${t.brief}`))
    return x.length > 0 && y.length > 0 && !shared(x, y).length
  }

  private nextTurn(ended: Task): void {
    // Each one is asked again, in the order they came: one that still has to wait must not hold up those behind it.
    for (const [key, t] of [...this.turns]) {
      if (t.chatId !== ended.chatId) continue
      this.turns.delete(key)
      const id = key.slice(t.chatId.length + 1)
      // After this change is through: what is lined up behind the ended one comes first.
      setImmediate(() => { if (!this.closed) this.host.begin(t.chatId, id, t.note) })
    }
  }

  // ───────────── the person ─────────────

  holdMerge(task: Task, job: Job | null): string | undefined {
    const part = this.partOf(job, task.id)
    if (!part || isOver(job!.state)) { this.onItsOwn(task); return undefined }
    return part.state === 'joined' ? 'This is already in the joined result. Press “Take it” to have all of it.' : 'This goes into the joined result by itself. Press “Take it” there when it is ready.'
  }

  /**
   * Its job is over and nobody will press "Take it" any more: from here on it is a copy like any other, and merging it
   * goes into the person's branch. Before, it went into the job's own branch, which nobody would ever have seen.
   */
  private onItsOwn(task: Task): void {
    const wt = task.worktree
    if (wt?.state !== 'active') return
    const job = this.engine.jobs.list().find((j) => j.chatId === task.chatId && j.result?.branch === wt.base)
    if (!job?.result || !isOver(job.state)) return
    wt.base = job.result.from
    wt.baseSha = job.result.base
    this.host.saveTask(task)
  }

  async take(job: Job): Promise<JobReply> {
    const no = (why: string): JobReply => ({ ok: false, why })
    const chat = this.host.chat(job.chatId)
    if (!chat) return no('This chat is gone.')
    if (this.busy.has(job.id)) return no('A part is being put in right now. Try again in a moment.')
    const now = this.host.now(chat)
    const open = { tasks: this.host.tasks(chat.id).filter((t) => t.status === 'running' || t.status === 'queued').length, runs: this.engine.runs?.open(job.id) ?? 0, repairs: now.repairing }
    if (job.state !== 'ready') {
      const left = notReady(job, open)
      if (left) return no(left)
      const r = this.engine.jobs.go(job.id, 'ready', 'engine', { open })
      if (!r.ok) return no(r.why)
    }
    const result = job.result
    if (result) {
      const mine: { why?: string } = {}
      const files = await this.host.bringIn(chat, { task: job.id, agent: 'Ensemble' }, async () => {
        // It may have waited its turn: a stop, or another press, counts.
        const r = this.engine.jobs.get(job.id)?.state === 'ready' ? await this.intoTheirs(job, chat) : 'This job is not waiting to be taken any more. Nothing was changed.'
        if (typeof r === 'string') { mine.why = r; return null }
        return r
      })
      if (mine.why) return no(mine.why)
      this.engine.jobs.note(job.id, `You took it: ${files?.length ?? 0} ${files?.length === 1 ? 'file' : 'files'} on ${result.from}.`)
    }
    const r = this.engine.jobs.go(job.id, 'taken', 'person')
    if (!r.ok) return no(r.why)
    if (result) await this.tidy(r.job)
    return { ok: true, value: undefined }
  }

  /** The files it brought, as full paths, or one sentence why not. The person's branch changes here and nowhere else. */
  private async intoTheirs(job: Job, chat: Chat): Promise<string[] | string> {
    const { branch, from, copy } = job.result!
    const root = gitRoot(chat.cwd)
    if (!root) return 'The project folder is not a git project any more.'
    let tip = await this.tip(root, branch)
    if (!tip) return `The branch ${branch} is gone.`
    // The lead's last changes in the joined copy.
    if (fs.existsSync(path.join(copy, '.git'))) tip = await this.leadsOwn(job, copy, tip, root)
    if ((await runGit(root, ['merge-base', '--is-ancestor', tip, from])).ok) return []
    const on = await runGit(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
    if (on.out.trim() !== from) return `Your project is on another branch now (${on.out.trim() || 'none'}). Switch it to ${from}, then press “Take it” again.`
    const clash = await runGit(root, ['merge-tree', '--write-tree', '--name-only', '--no-messages', from, branch])
    if (clash.code === 1) {
      const files = clash.out.split('\n').slice(1).map((l) => l.trim()).filter(Boolean)
      return `You changed the same places meanwhile: ${names(files)}. Ask for the two to be put together, then press “Take it” again.`
    }
    const before = (await runGit(root, ['rev-parse', 'HEAD'])).out.trim()
    const r = await runGit(root, [...(await this.who(root)), 'merge', '--no-ff', '--no-verify', '-m', job.title.replace(/\s+/g, ' ').slice(0, 72) || 'Work from Ensemble', branch])
    if (!r.ok) {
      await runGit(root, ['merge', '--abort'])
      const said = `${r.err}\n${r.out}`
      return /would be overwritten|local changes/i.test(said)
        ? 'Your project folder has changes to the same files that are not saved in git yet. Commit them or put them aside, then press “Take it” again. Nothing was changed.'
        : `git refused it: ${said.trim().split('\n').filter(Boolean).pop() || 'no reason given'}`
    }
    return ((await this.filesOf(root, before, 'HEAD')) ?? []).map((f) => path.join(root, f))
  }

  /** It is in: the tasks' copies count as merged, and the one the parts were put together in goes. */
  private async tidy(job: Job): Promise<void> {
    for (const part of job.parts) {
      const t = this.task_(job, part.taskId)
      if (t?.worktree?.state !== 'active') continue
      t.worktree.state = 'merged'
      t.worktree.closedAt = Date.now()
      t.worktree.mergeSha = part.sha
      this.host.saveTask(t)
    }
    const { copy } = job.result!
    const repo = this.task_(job, job.parts[0]?.taskId || '')?.worktree?.repo
    if (repo) await removeCopy(repo, copy)
  }

  // ───────────── ends ─────────────

  stopped(job: Job): void {
    this.busy.get(job.id)?.abort()
    // Its parts wait for the person one by one from now on. One whose copy is only being made is seen to by holdMerge.
    for (const t of this.host.tasks(job.chatId)) this.onItsOwn(t)
  }
  forget(chatId: string): void {
    for (const j of this.engine.jobs.list()) if (j.chatId === chatId) this.busy.get(j.id)?.abort()
    for (const [key, t] of this.turns) if (t.chatId === chatId) this.turns.delete(key)
  }
  dispose(): void {
    this.closed = true
    for (const a of this.busy.values()) a.abort()
  }
  folders(): { dir: string; why: string }[] {
    return this.engine.jobs.list().filter((j) => j.result && !isOver(j.state)).map((j) => ({ dir: j.result!.copy, why: 'the joined result of a job' }))
  }
}

/** Takes a copy away that holds nothing of its own. The link to what is installed goes first, as a link. */
async function removeCopy(repo: string, at: string): Promise<void> {
  try {
    const mods = path.join(at, 'node_modules')
    if (fs.existsSync(mods)) {
      if (!fs.lstatSync(mods).isSymbolicLink()) return
      fs.unlinkSync(mods)
    }
    const left = await runGit(at, ['status', '--porcelain'])
    // git itself refuses where something would be lost.
    if (left.ok && !left.out.trim()) await runGit(repo, ['worktree', 'remove', at])
  } catch (e) {
    console.error('[join]', (e as Error).message)
  }
}

/** A command of the app's own while the engine room is not there. `code: null`: it did not come to an end. */
function runHere(command: string, cwd: string, signal: AbortSignal): Promise<{ code: number | null; tail: string }> {
  return new Promise((resolve) => {
    let tail = ''
    let cut = false
    const child = spawn(command, { cwd, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
    const end = (): void => {
      cut = true
      if (!child.pid) return
      if (process.platform === 'win32') spawn('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }).on('error', () => child.kill())
      else try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
    }
    const timer = setTimeout(end, CHECK_MS)
    const add = (b: Buffer): void => { tail = (tail + b.toString('utf8')).slice(-8000) }
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    signal.addEventListener('abort', end, { once: true })
    const done = (code: number | null): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', end)
      resolve({ code: cut ? null : code, tail })
    }
    child.on('error', () => done(null))
    child.on('close', done)
  })
}
