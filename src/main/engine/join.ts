import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { isOver, mayStart, notReady, type Job, type JobReply, type Part } from '@shared/job'
import { joinedWords, type JoinedFile } from '@shared/joins'
import { shared } from '@shared/shape'
import type { Kept } from '@shared/storage'
import type { Chat, Task, TaskWorktree } from '@shared/types'
import { kindOf } from '../learning'
import { realPath } from '../guard'
import { gitRoot } from '../repository'
import { samePlace } from '../safe/lies'
import { CAREFUL, commitLeftovers, freeGb, identity, inTheWay, inTheWayWords, met, MID_MERGE, midMerge, MIN_FREE_GB, placeFor, runGit, type createWorktree, type RepoInfo } from '../worktrees'
import type { Engine } from './index'
import { owns } from './lead'
import type { JoinPart } from './part'
import { FOLDER, LINE, Plain, type Fit, type Put } from './plain'

// Many hands, one result (part C). A job in a git project has a branch of its own, `ensemble/<job>`. Every task's copy
// is made from it and goes back into it by itself once its checks pass; what comes next starts from there. The
// person's branch is touched by one thing only: their "Take it".
//
// One part at a time: what its author left lying is committed → does it clash? → it is put together in the job's own
// copy → the project's quick checks → the branch moves. Until that last step nothing has changed, so a stop at any
// moment leaves the branch either as it was or with the whole part in it.
//
// A folder without git goes the same way with a store of the app's own (plain.ts). There a part goes straight into the
// person's folder once it fits, as a moment they can take back, so that the thing grows in front of them.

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
  /** Folders without git. */
  private plainOf?: Plain
  get plain(): Plain {
    return (this.plainOf ??= new Plain({
      dataDir: this.host.dataDir,
      alone: (folder, work) => this.host.alone(folder, 'Other work', work),
      room: (at, bytes, what) => this.host.storage().room({ at, bytes, what, elsewhere: 'copies' }),
      noted: (about, since) => { const [chat, task] = about.split(' '); return this.host.noted(chat, task, since) },
      closed: () => this.closed,
    }, this.io))
  }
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
        const kept = await this.aside(job, at, 'HEAD')
        this.engine.jobs.note(job.id, `The app ended while a part was being put in. What lay there is kept on ${kept}, and the part is put in anew.`)
        await this.set(at, tip)
        return tip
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

  private async set(at: string, tip: string): Promise<void> {
    if (!(await runGit(at, ['checkout', '--detach', '--force', tip])).ok) throw new Error('The joined copy could not be set back.')
  }

  /** Keeps it under a name nothing is kept under yet. */
  private async aside(job: Job, at: string, sha: string): Promise<string> {
    for (let n = 1; n < 100; n++) {
      const name = `${job.result!.branch}-aside${n > 1 ? `-${n}` : ''}`
      if ((await runGit(at, ['branch', name, sha])).ok) return name
    }
    throw new Error('Changes in the joined copy could not be kept.')
  }

  /** The lead's own commits in the copy, oldest first: what stands on the branch, or on the app's last join there. */
  private async own(job: Job, at: string, tip: string, head: string): Promise<string[]> {
    const log = await runGit(at, ['log', '--first-parent', '--format=%H%x09%P%x09%s', `${tip}..${head}`])
    if (!log.ok) throw new Error('Changes in the joined copy could not be looked at.')
    const joins = new Set(job.parts.map((p) => this.about(job, p.taskId)))
    const all = log.out.split('\n').filter(Boolean).map((l) => l.split('\t'))
    const last = all.findIndex(([, parents, about]) => parents.includes(' ') && joins.has(about))
    return (last < 0 ? all : all.slice(0, last)).map(([sha]) => sha).reverse()
  }

  /** The joined copy shows the job's branch again. What the lead changed or saved there meanwhile stays. */
  private async backTo(job: Job, at: string, tip: string): Promise<void> {
    await this.commit(at, `Changes made in the joined result (${job.title.replace(/\s+/g, ' ').slice(0, 60)})`)
    const seen = (await runGit(at, ['rev-parse', 'HEAD'])).out.trim()
    await this.set(at, tip)
    // Where it stood when it was set back: something may have been saved in between.
    const last = (await runGit(at, ['rev-parse', '--verify', '--quiet', 'HEAD@{1}'])).out.trim()
    const head = last && last !== seen && (await runGit(at, ['merge-base', '--is-ancestor', seen, last])).ok ? last : seen
    const mine = await this.own(job, at, tip, head)
    if (!mine.length || (await runGit(at, [...(await this.who(at)), 'cherry-pick', ...mine])).ok) return
    await runGit(at, ['cherry-pick', '--abort'])
    const kept = await this.aside(job, at, head)
    this.engine.jobs.note(job.id, `Changes made in the joined copy did not fit without the part that was sent back. They are kept on ${kept}.`)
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
    if (!wt && task.status === 'queued' && task.waitingOn?.length) {
      const chat = this.host.chat(task.chatId)
      if (chat && !this.warmed.has(chat.id) && this.mayCopy(chat, task)) { this.warmed.add(chat.id); this.warm(chat) }
    }
    if (!job || isOver(job.state) || !wt) return
    if (wt.plain) {
      // Picked up again after its job was over, or changed again after it was in.
      if ((task.status === 'queued' || task.status === 'running') && (wt.base !== LINE || wt.state === 'merged') && fs.existsSync(wt.path)) {
        Object.assign(wt, { base: LINE, state: 'active', closedAt: undefined })
        this.host.saveTask(task)
        return
      }
      if (wt.base !== LINE) return
    } else if (!job.result || wt.base !== job.result.branch) return
    const part = this.partOf(job, task.id)
    if (!part) {
      if (task.status === 'queued' || task.status === 'running') this.engine.jobs.set(job.id, { parts: [...job.parts, { taskId: task.id, branch: wt.branch, state: 'open', owner: task.to }] })
      return
    }
    if (task.status === 'done' && (part.state === 'open' || part.state === 'clash' || part.state === 'failed')) {
      if (wt.plain) this.saveAhead(task, wt)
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
    if (this.nextPart(job)) this.go(job.id)
    else if (isOver(job.state) && !this.closed) this.sweepSoon()
  }

  /** Jobs the last close of the app caught in the middle of a join. */
  private cut = new Set<string>()

  start(): void {
    this.right = this.plain.recover()
    this.host.storage().keeper({ id: 'side', what: 'copies for working side by side', list: async () => this.kept(), drop: (key) => this.dropKept(key) })
    this.sweeping = setInterval(() => void this.sweep(), 30 * 60_000)
    this.sweeping.unref?.()
    this.sweepSoon(60_000)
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
        const part = job && this.nextPart(job)
        // Asked before each one: a job that was stopped or paused takes nothing more in.
        if (!job || !part || this.closed || abort.signal.aborted || typeof this.engine.may(jobId, true) === 'string') return
        await this.bring(job, part, abort.signal)
      }
    }
    void work().catch((e: unknown) => {
      if (!this.closed) console.error('[join]', (e as Error).message)
    }).finally(() => {
      this.busy.delete(jobId)
      const job = this.engine.jobs.get(jobId)
      if (!this.closed && !abort.signal.aborted && job && this.nextPart(job) && !this.stuck.has(jobId)) this.go(jobId)
    })
  }
  /** The first in the line that does not wait for a file somebody has open. */
  private nextPart(job: Job): Part | undefined {
    return job.parts.find((p) => p.state === 'queued' && !this.later.get(`${job.id}:${p.taskId}`)?.timer && (mayStart(job.state) || (job.state === 'ready' && !!this.plainWt(job, p))))
  }
  /** Its copy, when that is one of a folder without git. Such work goes in after the job counts as ready, too: nobody has to take it first. */
  private plainWt(job: Job, p: Part): TaskWorktree | undefined { const wt = this.task_(job, p.taskId)?.worktree; return wt?.plain ? wt : undefined }
  /** Something about the drive or git is wrong: not tried again and again, but at the next change of a task. */
  private stuck = new Set<string>()

  private async bring(was: Job, part: Part, signal: AbortSignal): Promise<void> {
    let job = was
    const task = this.task_(job, part.taskId)
    const wt = task?.worktree
    if (task && wt?.plain) return this.bringPlain(job, task, wt, signal)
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
      // Where Git leaves it to somebody, the app looks whether the two contradict each other at all (src/main/joins).
      const could = clash.code === 1 ? await met(repo, branch, wt.branch) : null
      if (could?.is === 'apart') return await this.clash(job, task, wt, could.files)
      if (!clash.ok && !could) throw new Error('git could not say whether it clashes.')
      const at = await this.copy(job, repo)
      const from = await this.leadsOwn(job, at, tip, repo)
      this.io.step('copy')
      let merged = await runGit(at, [...(await this.who(at)), 'merge', '--no-ff', '--no-verify', '-m', this.about(job, task.id), wt.branch])
      let both: JoinedFile[] = []
      if (!merged.ok) {
        await runGit(at, ['merge', '--abort'])
        const two = await met(repo, from, wt.branch)
        if (two?.is === 'apart') return await this.clash(job, task, wt, two.files)
        if (two?.is === 'joined') {
          merged = { code: 0, ...(await (await import('../joins')).asOne(at, await this.who(at), two, this.about(job, task.id))) }
          both = two.files
        }
        if (!merged.ok) throw new Error(merged.err.trim().split('\n').pop() || 'git refused the join.')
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
        return await this.red(job, task, red, `In your copy run \`git merge ${job.result!.branch}\`, find the cause, put it right, run \`${red.command}\` until it passes, commit, and report again in a few lines.`)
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
      this.tellBoth(job.chatId, both, job.id)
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

  /** One quiet line, with a way to look at it. */
  private tellBoth(chatId: string, files: JoinedFile[] | undefined, jobId?: string): void {
    if (!files?.length) return
    const look = this.host.joins?.(chatId, files)
    if (jobId) this.engine.jobs.note(jobId, joinedWords(files.map((f) => f.file)), look)
  }

  /** Null: git could not say. */
  private async filesOf(repo: string, from: string, to: string): Promise<string[] | null> {
    const r = await runGit(repo, ['diff', '--name-only', '--no-renames', '-z', from, to])
    return r.ok ? r.out.split('\0').filter(Boolean) : null
  }

  private joined(job: Job, task: Task, sha: string, files: string[] | null): void {
    if (!this.put(job.id, task.id, { state: 'joined', sha, files: files?.slice(0, 400) }, { sha })) throw new Error('The join could not be written down.')
    this.io.step('noted')
    if (task.worktree?.plain) this.inFolder(task, sha)
    // One that came back red counts as what it was, not as what it became.
    if (this.green.delete(job.id) && !this.reds.has(`${job.id}:${task.id}`)) this.host.proven(task, true)
    this.engine.proof?.joined(this.engine.jobs.get(job.id)!, task.id, files)
    this.host.next(job.chatId, task.id)
    const now = this.engine.jobs.get(job.id)
    // The last one is in: the lead hears where the whole is, once.
    if (now && now.parts.length > 1 && now.parts.every((p) => p.state === 'joined') && !this.host.tasks(job.chatId).some((t) => t.status === 'running' || t.status === 'queued')) {
      if (!now.result) this.tellLead(now, `All ${now.parts.length} parts are in the project folder now. Look at the whole there as its user would. What you still change, change in that folder.`)
      else this.tellLead(now, `All ${now.parts.length} parts are in one result now, on branch \`${now.result.branch}\`, and the project's quick checks passed on it. The whole is at ${now.result.copy}. Look at it there as its user would. What you still change, change in that folder; it becomes part of the result. The person's own branch gets it when they press "Take it": do not merge it yourself.`)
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

  private red(job: Job, task: Task, red: { command: string; tail: string }, then: string): Promise<void> {
    const key = `${job.id}:${task.id}`
    const times = (this.reds.get(key) || 0) + 1
    this.reds.set(key, times)
    // Once may be how the parts meet. Twice is the work: it goes on one model up, and counts against the one that did it.
    if (times === 2) this.host.proven(task, false)
    return this.back(job, task, 'failed',
      `Together with the parts that are joined already, \`${red.command}\` fails, so your part is not in the result yet:\n${red.tail.slice(-3000)}\n${then}`,
      `“${task.title}” goes back: \`${red.command}\` failed with everything together.`, times >= 2)
  }

  // ───────────── the checks ─────────────

  proofs(job: Job): string[] {
    const chat = this.host.chat(job.chatId)
    const root = chat && (gitRoot(chat.cwd) || (job.parts.some((p) => this.task_(job, p.taskId)?.worktree?.plain) ? chat.cwd : null))
    return root ? this.checksOf(root) : []
  }

  /** Joins whose checks ran to their end and were green: that says something about the work. */
  private green = new Set<string>()

  private async check(job: Job, at: string, signal: AbortSignal, only?: string): Promise<{ command: string; tail: string } | null> {
    const may = this.engine.may(job.id, true)
    if (typeof may === 'string') return null
    const list = only ? [only] : this.checksOf(at)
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
    const chat = this.host.chat(task.chatId)
    if (!this.writesHere(task) || this.host.account(task.to)?.spawned?.copy || (chat && this.mayCopy(chat, task))) return false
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
    const why = chat && this.noCopies.get(chat.cwd)?.why
    const lead = why && !this.saidTurns.has(chat.id) && this.host.lead(chat)
    if (chat && lead) {
      this.saidTurns.add(chat.id)
      this.host.notice({ chatId: chat.id, agentId: lead.id }, `“${task.title}” waits for its turn: in this folder one after the other writes, because ${why}.`)
    }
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

  // ───────────── without git: a copy for each all the same ─────────────

  /** Tasks that got none, and why the folder gives none, for a while. */
  private none = new Set<string>()
  private noCopies = new Map<string, { why: string; at: number }>()
  private saidTurns = new Set<string>()
  private warmed = new Set<string>()
  /** Parts that wait because somebody has a file open. */
  private later = new Map<string, { n: number; timer?: ReturnType<typeof setTimeout> }>()
  /** What the last close cut short in a folder is put right before anything new goes in. */
  private right: Promise<void> = Promise.resolve()

  gives(chat: Chat): boolean {
    // Who is asked before every command is not to find work of the app's own in their folder either.
    return !this.closed && !gitRoot(chat.cwd) && this.host.copies(chat) && this.engine.level(chat) !== 'ask' && !this.plain.never(chat.cwd)
  }

  mayCopy(chat: Chat, task: Task): boolean {
    if (this.closed || task.worktree || task.parallel || task.worktreeWanted === false || this.none.has(`${chat.id}:${task.id}`)) return false
    if (task.worktreeWanted !== true && (task.kind || kindOf(task.title, task.brief)) !== 'code') return false
    if (!this.gives(chat)) return false
    const no = this.noCopies.get(chat.cwd)
    return !no || Date.now() - no.at > 60_000
  }

  async ownCopy(chat: Chat, task: Task): Promise<TaskWorktree | string> {
    const job = this.engine.jobFor(chat.id, task.cause)
    await this.right
    const r = job ? await this.plain.copy(chat.cwd, { id: task.id, job: job.id, title: task.title }, (words) => { const lead = this.host.lead(chat); if (lead) this.host.notice({ chatId: chat.id, agentId: lead.id }, words) }).catch((e: unknown) => (e as Error).message.replace(/\.$/, '')) : 'the job could not be written down'
    if (typeof r !== 'string') { this.noCopies.delete(chat.cwd); return r }
    this.none.add(`${chat.id}:${task.id}`)
    this.noCopies.set(chat.cwd, { why: r, at: Date.now() })
    return r
  }

  /** Somebody is about to hand parts out. */
  warm(chat: Chat): void {
    if (this.gives(chat)) this.plain.warm(chat.cwd)
  }

  /** Written down as soon as it is finished, beside the others: only going in is one after the other. */
  private ahead = new Map<Task, Promise<{ links: string[] }>>()
  private saveAhead(task: Task, wt: TaskWorktree): void {
    const p = this.right.then(() => this.plain.save(wt, `${task.title} (${task.id})`))
    p.catch(() => undefined)
    this.ahead.set(task, p)
  }

  /** The part behind this one is held against the folder meanwhile. */
  private lookAhead(job: Job, after: Fit): void {
    const next = this.nextPart(this.engine.jobs.get(job.id)!)
    const task = next && this.task_(job, next.taskId)
    const wt = task?.worktree
    if (wt?.plain) void Promise.resolve(this.ahead.get(task!)).then(() => this.plain.ahead(wt, after)).catch(() => undefined)
  }

  private async bringPlain(was: Job, task: Task, wt: TaskWorktree, signal: AbortSignal): Promise<void> {
    let job = was
    const key = `${job.id}:${task.id}`
    const halt = (): boolean => signal.aborted || this.closed || typeof this.engine.may(job.id, true) === 'string'
    const again = (): void => void this.put(job.id, task.id, { state: 'queued' })
    try {
      await this.right
      const chat = this.host.chat(job.chatId)
      if (!chat) return
      if (!this.put(job.id, task.id, { state: 'checking' })) { this.stuck.add(job.id); throw new Error('The job could not be written down.') }
      job = this.engine.jobs.get(job.id)!
      this.io.step('checking')
      const ahead = this.ahead.get(task)
      this.ahead.delete(task)
      const { links } = await (ahead ?? this.plain.save(wt, `${task.title} (${task.id})`))
      if (links.length) this.engine.jobs.note(job.id, `“${task.title}” made links (${names(links)}). They stay in its copy: a link can lead anywhere.`)
      this.io.step('saved')
      const look = await this.plain.look(wt)
      if (halt()) return again()
      if (look.is === 'in') return this.joined(job, task, wt.baseSha, [])
      if (look.is === 'clash') return await this.clashPlain(job, task, wt, look)
      this.green.delete(job.id)
      if (this.checksOf(wt.path).length || this.checksOf(chat.cwd).length) {
        const red = await this.check(job, await this.plain.stage(wt, look, job.id), signal)
        if (halt()) return again()
        // Nobody keeps such a folder green: what failed without the part as well is not the part's fault.
        const before = red && (await this.check(job, await this.plain.stage(wt, look, job.id, false), signal, red.command))
        if (halt()) return again()
        if (red && !before) {
          await this.plain.meet(wt).catch(() => [])
          return await this.red(job, task, red, `Your copy (${wt.path}) holds what the folder holds now as well. Find the cause there, put it right, run \`${red.command}\` until it passes, and report again in a few lines.`)
        }
        if (before) {
          this.green.delete(job.id)
          this.engine.jobs.note(job.id, `\`${red!.command}\` failed before “${task.title}” went in too.`)
        }
      }
      this.io.step('checked')
      this.lookAhead(job, look)
      let r: Put | undefined
      const files = await this.host.bringIn(chat, { task: task.id, agent: this.host.account(task.to)?.name || '' }, async () => {
        // It may have waited its turn: a stop counts.
        if (halt()) return null
        r = await this.plain.put(wt, `${task.chatId} ${task.id}`)
        return r.ok ? r.files : null
      })
      this.io.step('moment')
      if (!r) return again()
      if (!r.ok) {
        if ('busy' in r) return this.waitFor(job, task, `${path.basename(r.busy)} is open in another program`)
        if ('readonly' in r) throw new Error(`${r.readonly} may not be changed (it is read-only).`)
        if (r.look.is === 'clash') return await this.clashPlain(job, task, wt, r.look)
        return this.joined(job, task, wt.baseSha, [])
      }
      await this.plain.over(wt)
      this.noWait(key)
      this.stuck.delete(job.id)
      this.joined(job, task, r.sha, (files || []).map((f) => path.relative(chat.cwd, f).replace(/\\/g, '/')))
      this.tellBoth(job.chatId, r.joined, job.id)
    } catch (e) {
      if (this.closed) throw e
      const { held, full, message } = e as Error & { held?: string; full?: boolean }
      if (held || full) return this.waitFor(job, task, held ? `${path.basename(held)} is open in another program` : 'the drive is full')
      const why = message.replace(/\.$/, '')
      console.error('[join]', why)
      this.stuck.add(job.id)
      this.put(job.id, task.id, { state: 'failed' })
      this.engine.jobs.note(job.id, `“${task.title}” could not be put into the folder: ${why}.`)
      this.tellLead(job, `“${task.title}” (${task.id}) could not be put into the project folder: ${why}. Nothing in the folder was changed by it. Its work is in ${wt.path}. Put this right, or say what is missing.`)
    }
  }

  /** It goes in by itself as soon as it can. Said once. */
  private waitFor(job: Job, task: Task, why: string): void {
    const key = `${job.id}:${task.id}`
    const n = (this.later.get(key)?.n || 0) + 1
    if (n === 1) {
      const chat = this.host.chat(job.chatId)
      const lead = chat && this.host.lead(chat)
      const words = `“${task.title}” is finished and waits: ${why}. It goes into your folder by itself after that.`
      this.engine.jobs.note(job.id, words)
      if (lead) this.host.notice({ chatId: job.chatId, agentId: lead.id }, words)
    }
    const timer = setTimeout(() => {
      this.later.set(key, { n })
      if (!this.closed) this.go(job.id)
    }, Math.min(60_000, Join.waitMs * 2 ** Math.min(n - 1, 5)))
    timer.unref?.()
    this.later.set(key, { n, timer })
    this.put(job.id, task.id, { state: 'queued' })
  }
  static waitMs = 2_000
  private noWait(key: string): void {
    clearTimeout(this.later.get(key)?.timer)
    this.later.delete(key)
  }

  private async clashPlain(job: Job, task: Task, wt: TaskWorktree, look: { files: string[]; yours: string[] }): Promise<void> {
    this.noWait(`${job.id}:${task.id}`)
    const { files, yours } = look
    const both = await this.plain.meet(wt)
    this.io.step('met')
    const others = job.parts.filter((p) => p.state === 'joined' && p.files?.some((f) => files.includes(f))).map((p) => this.task_(job, p.taskId)).filter((t): t is Task => !!t)
    const whose = yours.length ? ` ${names(yours)} ${yours.length === 1 ? 'was' : 'were'} changed in the project folder itself, by the person or by whoever works there: keep that.` : others.length ? ` What is there came from ${others.map((t) => `“${t.title}” (${t.id})`).join(' and ')}.` : ''
    return this.back(job, task, 'clash',
      `Your part is not in the project folder yet: ${files.join(', ')} changed there while you worked.${whose}\nThe app has put both into your copy (${wt.path}). ${both.length ? `Where they overlap, ${both.join(', ')} ${both.length === 1 ? 'holds' : 'hold'} both versions, between lines that begin with <<<<<<< and >>>>>>>: make one of them that keeps what both were for, and take those lines out. A file that is no text holds yours; the other one is in the project folder.` : 'They do not overlap: look that nothing of either is lost.'} Run the checks that cover it and report again in a few lines. Change nothing else.`,
      yours.length ? `${names(yours)} changed in your folder while “${task.title}” was being made. ${this.host.account(task.to)?.name || 'Its author'} puts the two together; yours stays.` : `“${task.title}” changes the same places as an earlier part (${names(files)}). ${this.host.account(task.to)?.name || 'Its author'} puts the two together.`)
  }

  /** What an agent still changes in its copy after its part was in would never be seen: it goes in as well. */
  turnEnd(session: { chat: Chat; account: { id: string } }): boolean {
    const mine = this.host.tasks(session.chat.id).filter((t) => t.to === session.account.id && t.worktree?.plain && t.worktree.state === 'merged' && !t.worktree.cleanedAt).at(-1)
    if (mine && !this.closed) void this.stray(mine).catch((e: unknown) => { if (!this.closed) console.error('[join]', (e as Error).message) })
    return false
  }
  private async stray(task: Task): Promise<void> {
    const wt = task.worktree!
    if (!(await this.plain.more(wt)) || this.closed || wt.state !== 'merged' || task.status !== 'done') return
    const job = this.engine.jobFor(task.chatId, task.cause)
    if (!job) return
    Object.assign(wt, { state: 'active', base: LINE, closedAt: undefined })
    this.host.saveTask(task)
    const part = this.partOf(job, task.id)
    this.engine.jobs.set(job.id, { parts: part ? job.parts.map((p) => (p === part ? { ...p, state: 'queued' } : p)) : [...job.parts, { taskId: task.id, branch: wt.branch, state: 'queued', owner: task.to }] })
    this.go(job.id)
  }

  async bringOne(task: Task): Promise<{ ok: boolean; error?: string; conflicts?: string[] }> {
    const wt = task.worktree
    const chat = this.host.chat(task.chatId)
    if (!wt?.plain || !chat) return { ok: false, error: 'There is no copy to bring in.' }
    const r = await this.bringCopy(wt, chat, { task: task.id, agent: this.host.account(task.to)?.name || '', title: task.title })
    if (r.ok) this.inFolder(task, r.sha)
    return r.ok ? { ok: true } : { ok: false, error: r.conflicts ? `${r.error} Send it back and ask for the two to be put together.` : r.error, ...(r.conflicts ? { conflicts: r.conflicts } : {}) }
  }

  /** A copy for work that is no task's: a wish (src/main/wishes). Made from what the folder holds now. */
  async sideCopy(folder: string, about: { id: string; title: string }): Promise<TaskWorktree | string> {
    if (this.closed) return 'Ensemble is closing'
    await this.right
    return this.plain.copy(folder, { ...about, job: 'wish', anew: true }).catch((e: unknown) => (e as Error).message.replace(/\.$/, ''))
  }

  /** Puts one copy into the folder it was made from, as one moment that can be taken back. All of it, or nothing. */
  async bringCopy(wt: TaskWorktree, into: { id: string; cwd: string }, about: { task: string; agent: string; title: string }): Promise<{ ok: true; sha?: string } | { ok: false; error: string; conflicts?: string[] }> {
    try {
      await this.right
      await this.plain.save(wt, `${about.title} (${about.task})`)
      let r: Put | undefined
      await this.host.bringIn(into, { task: about.task, agent: about.agent }, async () => {
        r = await this.plain.put(wt, `${into.id} ${about.task}`)
        return r.ok ? r.files : null
      })
      if (r?.ok) { await this.plain.over(wt); this.tellBoth(into.id, r.joined) }
      else if (r && 'busy' in r) return { ok: false, error: `${path.basename(r.busy)} is open in another program. Close it and try again.` }
      else if (r && 'readonly' in r) return { ok: false, error: `${r.readonly} is read-only, so nothing was changed.` }
      else if (r && r.look.is === 'clash') {
        await this.plain.meet(wt).catch(() => [])
        return { ok: false, conflicts: r.look.files, error: `${names(r.look.files)} changed in your folder meanwhile.` }
      }
      return { ok: true, ...(r?.ok ? { sha: r.sha } : {}) }
    } catch (e) {
      return { ok: false, error: `It could not be put into your folder: ${(e as Error).message}` }
    }
  }
  async dropOne(task: Task): Promise<{ ok: boolean; error?: string }> {
    if (!task.worktree?.plain || !(await this.plain.remove(task.worktree))) return { ok: false, error: 'Its copy is in use. Try again in a moment.' }
    Object.assign(task.worktree, { state: 'discarded', closedAt: Date.now(), cleanedAt: Date.now() })
    this.host.saveTask(task)
    return { ok: true }
  }
  /** `bin`: what was made goes where the person can get it back from, without the app's own notes in it. */
  async dropCopy(wt: TaskWorktree, bin?: (at: string) => Promise<void>): Promise<boolean> {
    try {
      if (bin && fs.existsSync(wt.path) && !(await this.plain.binned(wt, bin))) return false
      return await this.plain.remove(wt)
    } catch (e) {
      console.error('[join]', (e as Error).message)
      return false
    }
  }
  private inFolder(task: Task, sha?: string): void {
    Object.assign(task.worktree!, { state: 'merged', closedAt: Date.now(), ...(sha ? { mergeSha: sha } : {}) })
    this.host.saveTask(task)
    // Its author's older copies are of no use any more.
    for (const t of this.host.tasks(task.chatId)) if (t !== task && t.to === task.to && t.worktree?.plain && t.worktree.state === 'merged' && !t.worktree.cleanedAt) this.old.add(t)
    if (this.old.size) this.sweepSoon(5_000)
  }
  private old = new Set<Task>()

  // ───────────── what is kept of such folders ─────────────

  private sweeping?: ReturnType<typeof setInterval>
  private soonSweep?: ReturnType<typeof setTimeout>
  private copies(): Task[] { return [...this.host.chats()].flatMap((c) => this.host.tasks(c.id)).filter((t) => t.worktree?.plain && !t.worktree.cleanedAt) }
  private used = (dir: string): boolean => [...this.copies().map((t) => t.worktree!), ...(this.host.besides?.() || [])].some((wt) => path.dirname(wt.repo) === dir)

  /** A copy whose work is in goes, unless something was changed in it since. */
  private async tidyOne(t: Task): Promise<boolean> {
    const wt = t.worktree!
    if (wt.state !== 'merged' || this.host.busy({ chatId: t.chatId, agentId: t.to })) return false
    if (fs.existsSync(wt.path)) {
      if (await this.plain.more(wt).catch(() => true)) { void this.stray(t).catch(() => undefined); return false }
      if (!(await this.plain.remove(wt))) return false
    }
    wt.cleanedAt = Date.now()
    this.host.saveTask(t)
    return true
  }
  private sweepSoon(ms = 1_000): void {
    clearTimeout(this.soonSweep)
    if (!this.closed) (this.soonSweep = setTimeout(() => void this.sweep(), ms)).unref?.()
  }
  /** Copies go an hour after their work is in, or with their job; the store of a folder a day after its last use, or with its last chat. */
  async sweep(): Promise<void> {
    try {
      await this.right
      for (const t of this.copies()) if (t.worktree!.state === 'merged' && (this.old.has(t) || !this.engine.jobs.of(t.chatId) || Date.now() - (t.worktree!.closedAt || 0) > 3600_000)) { this.old.delete(t); await this.tidyOne(t) }
      const open = new Set([...this.host.chats()].map((c) => realPath(c.cwd)))
      for (const s of this.plain.list()) {
        if (this.closed) return
        if (!this.used(s.dir) && (Date.now() - s.used > 86_400_000 || ![...open].some((cwd) => samePlace(s.folder, cwd)))) await this.plain.drop(s.key, this.used)
      }
    } catch (e) { if (!this.closed) console.error('[join]', (e as Error).message) }
  }
  private kept(): Kept[] {
    const size = new Map(this.plain.list().map((s) => [s.dir, s]))
    const copies = this.copies().flatMap((t): Kept[] => {
      const wt = t.worktree!
      if (t.status === 'running' || t.status === 'queued') return []
      const done = wt.state === 'merged'
      return [{ key: `copy:${t.chatId}:${t.id}`, at: wt.path, bytes: size.get(path.dirname(wt.repo))?.bytes || 0, used: wt.closedAt || t.finishedAt || wt.createdAt, chatId: t.chatId, ...(done ? { again: 'yes' as const } : { again: 'no' as const, until: (t.finishedAt || wt.createdAt) + 30 * 86_400_000 }) }]
    })
    return [...copies, ...[...size.values()].filter((s) => !this.used(s.dir)).map((s): Kept => ({ key: `store:${s.key}`, at: s.dir, bytes: s.bytes, used: s.used, again: 'yes' }))]
  }
  private async dropKept(key: string): Promise<boolean> {
    const [kind, a, b] = key.split(':')
    if (kind === 'store') return this.plain.drop(a, this.used)
    const t = this.copies().find((x) => x.chatId === a && x.id === b)
    if (!t || t.status === 'running' || t.status === 'queued') return false
    if (t.worktree!.state === 'merged') return this.tidyOne(t)
    // Unfinished work nobody came back to: only after its thirty days.
    if (Date.now() < (t.finishedAt || t.worktree!.createdAt) + 30 * 86_400_000 || !(await this.plain.remove(t.worktree!))) return false
    Object.assign(t.worktree!, { state: 'kept', closedAt: Date.now(), cleanedAt: Date.now() })
    this.host.saveTask(t)
    return true
  }

  // ───────────── the person ─────────────

  holdMerge(task: Task, job: Job | null): string | undefined {
    const part = this.partOf(job, task.id)
    if (!part || isOver(job!.state)) { this.onItsOwn(task); return undefined }
    if (task.worktree?.plain) return part.state === 'joined' ? 'This is in your folder already.' : 'This goes into your folder by itself as soon as it fits.'
    return part.state === 'joined' ? 'This is already in the joined result. Press “Take it” to have all of it.' : 'This goes into the joined result by itself. Press “Take it” there when it is ready.'
  }

  /**
   * Its job is over and nobody will press "Take it" any more: from here on it is a copy like any other, and merging it
   * goes into the person's branch. Before, it went into the job's own branch, which nobody would ever have seen.
   */
  private onItsOwn(task: Task): void {
    const wt = task.worktree
    if (wt?.state !== 'active') return
    if (wt.plain) {
      const now = this.engine.jobs.of(task.chatId)
      if (wt.base === FOLDER || (now && this.partOf(now, task.id))) return
      wt.base = FOLDER
      return void this.host.saveTask(task)
    }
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
    if (job.parts.some((p) => p.state === 'queued' && this.plainWt(job, p))) return no('A part still waits to go into your folder.')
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
  private async intoTheirs(job: Job, chat: Chat, tries = 3): Promise<string[] | string> {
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
    const two = await met(root, from, branch)
    if (two?.is === 'apart') {
      return `You changed the same places meanwhile: ${names(two.files)}. Ask for the two to be put together, then press “Take it” again.`
    }
    if (!two) return 'It could not be checked whether this clashes with your project. Nothing was changed.'
    if (await midMerge(root)) return MID_MERGE
    const own = await inTheWay(root, two.ours, two.tree)
    if (!own) return 'It could not be checked whether this clashes with your project. Nothing was changed.'
    if (own.length) return inTheWayWords(own)
    const before = (await runGit(root, ['rev-parse', 'HEAD'])).out.trim()
    const say = job.title.replace(/\s+/g, ' ').slice(0, 72) || 'Work from Ensemble'
    const r = two.is === 'joined' ? await (await import('../joins')).asOne(root, await this.who(root), two, say) : await runGit(root, [...(await this.who(root)), 'merge', '--no-ff', '--no-verify', ...CAREFUL, '-m', say, branch])
    if (!r.ok) {
      await runGit(root, ['merge', '--abort'])
      // Something was saved in the branch meanwhile: put together once more, from where it is now.
      if (two.is === 'joined' && tries > 1 && await this.tip(root, from) !== two.ours) return this.intoTheirs(job, chat, tries - 1)
      const said = `${r.err}\n${r.out}`
      return /would be overwritten|local changes/i.test(said)
        ? 'Your project folder has changes to the same files that are not saved in git yet. Commit them or put them aside, then press “Take it” again. Nothing was changed.'
        : `git refused it: ${said.trim().split('\n').filter(Boolean).pop() || 'no reason given'}`
    }
    if (two.is === 'joined') this.tellBoth(job.chatId, two.files, job.id)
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
    if (repo) await removeCopy(repo, copy, job.result!.branch)
  }

  // ───────────── ends ─────────────

  stopped(job: Job): void {
    this.busy.get(job.id)?.abort()
    // Its parts wait for the person one by one from now on. One whose copy is only being made is seen to by holdMerge.
    const out = this.host.tasks(job.chatId).filter((t) => t.worktree?.plain && t.worktree.state === 'active' && t.worktree.base === LINE && t.startedAt)
    for (const t of this.host.tasks(job.chatId)) this.onItsOwn(t)
    for (const p of job.parts) this.noWait(`${job.id}:${p.taskId}`)
    const chat = this.host.chat(job.chatId)
    const lead = chat && this.host.lead(chat)
    // Without git they are used to seeing half a page after Stop: here it lies in the copy.
    if (lead && out.length) this.host.notice({ chatId: job.chatId, agentId: lead.id }, `${out.length === 1 ? `“${out[0].title}” was` : `${out.length} parts were`} not in your folder yet. What was done is kept: say “go on” to carry on with it.`)
  }
  forget(chatId: string): void {
    for (const j of this.engine.jobs.list()) if (j.chatId === chatId) this.busy.get(j.id)?.abort()
    for (const [key, t] of this.turns) if (t.chatId === chatId) this.turns.delete(key)
    const copies = this.host.tasks(chatId).flatMap((t) => (t.worktree?.plain && !t.worktree.cleanedAt ? [t.worktree] : []))
    // Everything of a chat that goes away goes with it.
    if (copies.length) void Promise.all(copies.map((wt) => this.plain.remove(wt))).then(() => this.sweepSoon(), () => undefined)
  }
  dispose(): void {
    this.closed = true
    clearInterval(this.sweeping)
    clearTimeout(this.soonSweep)
    for (const key of [...this.later.keys()]) this.noWait(key)
    for (const a of this.busy.values()) a.abort()
    this.plainOf?.dispose()
  }
  folders(): { dir: string; why: string }[] {
    return this.engine.jobs.list().filter((j) => j.result && !isOver(j.state)).map((j) => ({ dir: j.result!.copy, why: 'the joined result of a job' }))
  }
}

/** Takes a copy away that holds nothing of its own. The link to what is installed goes first, as a link. */
async function removeCopy(repo: string, at: string, branch: string): Promise<void> {
  try {
    const mods = path.join(at, 'node_modules')
    if (fs.existsSync(mods)) {
      if (!fs.lstatSync(mods).isSymbolicLink()) return
      fs.unlinkSync(mods)
    }
    const left = await runGit(at, ['status', '--porcelain'])
    // Saved there after the branch was taken: git would let it go, since the copy stands on no branch.
    const more = await runGit(at, ['rev-list', '--count', `${branch}..HEAD`])
    // git itself refuses where something would be lost.
    if (left.ok && !left.out.trim() && more.ok && more.out.trim() === '0') await runGit(repo, ['worktree', 'remove', at])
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
