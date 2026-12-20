import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { z } from 'zod'
import { WorkGraph, checkKey, claimsCollide } from '@shared/parallel-plan'
import type { ParallelJob, ParallelOwner, ParallelPreview } from '@shared/parallel'
import type { Task, TaskWorktree } from '@shared/types'
import type { TeamTool } from './providers/types'
import { baseline, exactName, stageJob, stillAt, tidyStage, validateStage, type Baseline } from './parallel-git'

const file = z.string().min(1).max(256)
const text = (max: number) => z.string().trim().min(3).max(max).refine(t => !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(t))
const input = z.object({
  requestKey:z.string().regex(/^[a-z0-9_-]{1,48}$/).describe('Stable ID for this group. Reuse after a lost reply.'),
  jobs:z.array(z.object({
    id:z.string().min(1).max(48),
    title:text(80),
    brief:text(2400),
    check:text(280).describe('Specific acceptance evidence. No two jobs should share a check.'),
    reads:z.array(file).max(24),
    writes:z.array(file).min(1).max(24),
    after:z.array(z.string().max(48)).max(32).optional(),
    size:z.number().int().min(1).max(10).optional().describe('Relative duration. Omit unless clearly different.'),
  }).strict()).min(2).max(32),
}).strict()

/** Capture only current facts. The secret-free binding is for change detection
 * between the window and dispatch and is never accepted from the tool. */
export interface ParallelState {
  chatId: string
  lead: string
  cwd: string
  permission: ParallelPreview['permission']
  target?: string | null
  limit: number
  owners: ParallelOwner[]
  held: ParallelPreview['held']
  binding: string
  tasks: Task[]
}

export interface ParallelBatch {
  batch:string
  owners:ParallelOwner[]
  before:Baseline
  jobs:ParallelJob[]
  trees:TaskWorktree[]
}

export interface ParallelHost {
  state(): ParallelState
  ask(preview:ParallelPreview,signal:AbortSignal):Promise<number>
  /** Synchronous, durable, all-or-nothing admission before the first dispatch.
   * Throw only before acceptance. Workers still own their checkouts on error. */
  commit(batch:ParallelBatch):string
  notice(text:string):void
}

const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex')

export function claimsOpen(tasks: Task[], jobs: ParallelJob[], repo:string, batch:string) {
  const seen = new Set(jobs.map(job => checkKey(job.check)))
  for (const t of tasks) {
    const old = t.parallel
    if (!old || old.repo !== repo) continue
    if (old.batch === batch) throw Error('This group is already recorded. See ' + t.id + '. No work was repeated.')
    const held = t.worktree?.state === 'active' || ['queued','running','interrupted'].includes(t.status)
    if (held && (seen.has(checkKey(old.check)) || jobs.some(j => claimsCollide(j,old)))) {
      throw Error('Files or a check are still claimed by ' + t.id + '. Review that work first.')
    }
    if (t.worktree?.state === 'merged' && seen.has(checkKey(old.check))) {
      throw Error('This check already belongs to a merged task. Give new work a distinct result.')
    }
  }
}

function signature(s: ParallelState, n: number) {
  return digest([s.chatId,s.lead,s.binding,s.cwd,s.target,s.permission,s.owners.slice(0,n)])
}

function validateJobs(jobs: ParallelJob[]) {
  const graph = new WorkGraph(jobs)
  if (JSON.stringify(jobs).length > 48_000) throw Error('Shorten the briefs or propose a smaller group.')
  const briefs = new Set<string>()
  for (const job of jobs) {
    const brief = checkKey(job.brief)
    if (briefs.has(brief)) throw Error('Give each task a distinct brief.')
    briefs.add(brief)
    for (const set of [job.reads,job.writes]) {
      if (new Set(set.map(exactName)).size !== set.length) throw Error('Remove duplicate file names in ' + job.id)
    }
  }
  return graph
}

/** Only a single, directly approved prefix can leave the planner. No queued
 * successor can be unblocked by a teammate merely saying it is done. */
export async function offerParallel(host:ParallelHost, payload:unknown, signal:AbortSignal) {
  const staged: TaskWorktree[] = []
  let accepted = false
  const ensure = () => {
    if (signal.aborted) throw Error('This review was stopped.')
  }
  try {
    ensure()
    const r = input.safeParse(payload)
    if (!r.success) throw Error('Supply one stable request key and 2 to 32 small code jobs with title, brief, check, reads and exact output files. Check ' + r.error.issues[0].path.join('.'))
    const { jobs, requestKey } = r.data
    const graph = validateJobs(jobs)
    const state = host.state()
    const limit = Math.min(state.limit,state.owners.length,jobs.length)
    if (limit < 2) throw Error('Keep this work together. There is room for fewer than two new workers. ' + state.held.map(r=>r.name+' ('+r.reason+')').join(', '))
    const before = await baseline(state.cwd,state.target,jobs)
    const batch = digest([state.chatId,before.repo,requestKey])
    const plan = graph.plan(Math.min(limit,before.diskSlots))
    const { first, width } = plan.selected
    if (first.length < 2) throw Error('Keep this work together. Only one task should start given the dependencies, shared files and capacity.')
    const ownerKey = signature(state,first.length)
    const preview: ParallelPreview = {
      branch:before.branch,commit:before.commit,project:path.basename(before.root),jobs,first,
      owners:state.owners.slice(0,first.length),selected:width,curve:plan.curve,
      expiresAt:Date.now()+5*60_000,held:state.held,permission:state.permission,
    }
    const check = () => {
      ensure()
      const current = host.state()
      if (Date.now() >= preview.expiresAt || current.limit < first.length || signature(current,first.length) !== ownerKey) {
        throw Error('The plan, capacity or sign-ins changed. Check a fresh proposal.')
      }
      claimsOpen(current.tasks,jobs,before.repo,batch)
      ensure()
    }
    check()
    const count = await host.ask(preview,signal)
    if (!Number.isInteger(count) || count <= 0 || count > first.length) return 'No group was approved. Do not start or reassign this work.'
    const selected = first.slice(0,count).map(id=>jobs.find(j=>j.id===id)!)
    check()
    await stillAt(before)
    const id = 'group-' + randomUUID().slice(0,12)
    // Git shares a repository lock. Prepare one checkout at a time. An error
    // here never degrades to all workers in the original directory.
    for (const [i,j] of selected.entries()) {
      check()
      const wt = await stageJob(before,id+'-'+(i+1),j.title)
      staged.push(wt)
      await validateStage(wt,before)
    }
    await stillAt(before)
    for (const wt of staged) await validateStage(wt,before)
    check()
    const result = host.commit({batch,before,jobs:selected,owners:preview.owners.slice(0,count),trees:staged})
    accepted = true
    const later = jobs.filter(j=>!selected.includes(j)).map(j=>j.id)
    return result + (later.length ? ' Still waiting (never started automatically): ' + later.join(', ') + '.' : '') +
      ' Do not poll, start duplicates or treat a report as passing. Check evidence and wait for review before dependent work.'
  } catch (e) {
    const message = (e as Error).message || 'Could not confirm the plan.'
    return 'No parallel workers started. ' + message + ' Do not bypass a refusal or retry automatically.'
  } finally {
    if (!accepted) for (const wt of staged) {
      if (!(await tidyStage(wt,wt.baseSha).catch(()=>false))) host.notice('Check the unused worktree at ' + wt.path + '. It was left intact.')
    }
  }
}

export function parallelTool(propose: TeamTool['run']): TeamTool {
  return {
    name:'plan_parallel_work',
    description:'For separable Git code changes, show the person a plan and ask before starting only its first independent group. One owner per output. Jobs use lowercase IDs, exact project-relative files and separate checks. Include dependencies in after. Keep coupled steps together. Never use for repeated guesses, media, uploads, publishing or external actions.',
    schema:input.shape,
    run:propose,
  }
}
