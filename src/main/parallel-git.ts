import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Task, TaskWorktree } from '@shared/types'
import type { ParallelAcceptance, ParallelJob, ParallelInspection } from '@shared/parallel'
import { claimPath, claimsCollide } from '@shared/parallel-plan'
import { createWorktree, freeGb, identity, MIN_FREE_GB, repoOf, runGit } from './worktrees'

const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const real = (dir: string) => fs.realpathSync.native(dir)
const portable = (p: string) => p.normalize('NFKC').toLowerCase().replaceAll('\\','/')

function inside(folder: string, child: string) {
  const base = portable(folder)
  const name = portable(child)
  return name === base || name.startsWith(base + '/')
}

/** A write names an exact Git file. No directory grants, alternate short names
 * or display tricks. Keep the original spelling to check against object names. */
export function exactName(name: string) {
  const key = claimPath(name)
  if (name.length > 256 || name !== name.normalize('NFKC') || name.includes('\\') ||
    /[~\u0080-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufffd]/u.test(name) ||
    name.split('/').some(s => s.startsWith('-') || s.normalize('NFKC').toLowerCase() === '.gitmodules')) {
    throw Error('Name exact project files with forward slashes. Remove aliases or special characters.')
  }
  return key
}

async function read(cwd: string, args: string[]) {
  const result = await runGit(cwd, ['--no-replace-objects',...args], 30_000)
  if (!result.ok) throw Error('Git could not confirm this checkout. Check the project and try again.')
  return result.out
}

async function inRepo(cwd: string) {
  const r = await repoOf(cwd)
  if (!r || !r.branch || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(r.head)) {
    throw Error('Use a Git project with a commit and a checked-out branch.')
  }
  const common = (await read(r.root, ['rev-parse','--path-format=absolute','--git-common-dir'])).trim()
  if (!common) throw Error('Could not identify the Git project.')
  return { root: real(r.root), branch:r.branch, commit:r.head, repo:hash(portable(real(common))) }
}

async function clean(root: string) {
  const status = await read(root, ['--no-optional-locks','status','--porcelain=v1','-z','--untracked-files=normal','--ignore-submodules=none'])
  if (status.length) throw Error('Commit or set aside local changes and untracked files before working in parallel.')
}

/** Compare claims against the committed tree as well as the host filesystem.
 * A case-insensitive disk and a case-sensitive Git index can disagree. */
async function inventory(root: string, commit: string, jobs: Pick<ParallelJob,'reads'|'writes'>[]) {
  const requested = new Map<string, string>()
  const reads = new Set<string>()
  const parents = new Map<string,string>()
  for (const job of jobs) {
    for (const name of [...job.reads,...job.writes]) {
      const key = exactName(name)
      if (requested.has(key) && requested.get(key) !== name) throw Error('Use one exact spelling for ' + name)
      requested.set(key, name)
      if (job.reads.includes(name)) reads.add(key)
      // Use indices in the original string. Case folding can change length.
      for (let i = name.indexOf('/'); i >= 0; i = name.indexOf('/', i+1)) {
        const prefix = name.slice(0,i)
        const parentKey = portable(prefix)
        if (parents.has(parentKey) && parents.get(parentKey) !== prefix) throw Error('Use one spelling for the directory '+prefix)
        parents.set(parentKey,prefix)
      }
    }
  }
  const index = await read(root, ['ls-tree','-rlzt','--full-tree',commit])
  const seen = new Set<string>()
  let size = 0
  for (const entry of index.split('\0')) {
    if (!entry) continue
    const tab = entry.indexOf('\t')
    if (tab <= 0) throw Error('Cannot read the Git file list.')
    const [mode, , , bytes] = entry.slice(0,tab).split(/\s+/)
    size += (Number(bytes) || 0) + 4096
    const name = entry.slice(tab + 1)
    const key = portable(name)
    if (parents.has(key) && (mode !== '040000' || parents.get(key) !== name)) throw Error('Check the directory and its spelling at ' + name)
    if (requested.has(key)) {
      if (seen.has(key) || requested.get(key) !== name || !/^100(?:644|755)$/.test(mode)) {
        throw Error('Choose an ordinary file with its exact spelling. Check ' + name)
      }
      seen.add(key)
    }
  }
  const outputs = new Set(jobs.flatMap(j => j.writes.map(exactName)))
  for (const key of reads) if (!seen.has(key) && !outputs.has(key)) throw Error('Input missing from this commit. Check ' + requested.get(key))
  for (const [key,name] of requested) {
    if (parents.has(key)) throw Error('A file is also named as a directory. Check ' + name)
    let at = root
    for (const part of name.split('/')) {
      at = path.join(at,part)
      const st = fs.lstatSync(at,{throwIfNoEntry:false})
      if (!st) break
      if (st.isSymbolicLink() || !inside(root,real(at)) || (at === path.join(root,name) && (!st.isFile() || !seen.has(key)))) {
        throw Error('Check links and ignored files at ' + name)
      }
    }
  }
  return size
}

export type Baseline = Awaited<ReturnType<typeof baseline>>
export async function baseline(cwd: string, workRoot: string | null | undefined, jobs: ParallelJob[]) {
  const project = await inRepo(cwd)
  const directory = path.resolve(workRoot?.trim() || path.dirname(project.root))
  let ancestor = directory
  while (!fs.existsSync(ancestor) && path.dirname(ancestor) !== ancestor) ancestor = path.dirname(ancestor)
  if (!fs.statSync(ancestor).isDirectory()) throw Error('Choose a directory for worktrees.')
  const target = path.resolve(real(ancestor), path.relative(ancestor,directory))
  if (inside(project.root,target)) throw Error('Choose a worktree folder outside the project in Settings.')
  const [,bytes] = await Promise.all([clean(project.root), inventory(project.root,project.commit,jobs)])
  // Leave the ordinary floor plus slack for metadata, Git and rounding.
  const free = freeGb(target)
  if (free === null) throw Error('Cannot check free space on the worktree drive.')
  const diskSlots = Math.floor((free - MIN_FREE_GB - 0.25) / Math.max(0.25, 1.5*bytes/(1024**3)))
  if (diskSlots < 1) throw Error('There is too little room on the worktree drive.')
  return { ...project, target, diskSlots }
}

export async function stillAt(before: Baseline) {
  const current = await inRepo(before.root)
  if (current.repo !== before.repo || current.branch !== before.branch || current.commit !== before.commit) {
    throw Error('The project moved. Review a fresh plan.')
  }
  await clean(before.root)
}

export async function stageJob(before: Baseline, id: string, title: string) {
  if ((freeGb(before.target) ?? 0) <= MIN_FREE_GB) throw Error('Check available disk space before starting.')
  const wt = await createWorktree({cwd:before.root,root:before.target,taskId:id,title})
  return wt
}

export async function validateStage(wt: TaskWorktree, before: Baseline) {
  const r = await inRepo(wt.path)
  if (wt.baseSha !== before.commit || wt.base !== before.branch || r.branch !== wt.branch || r.repo !== before.repo ||
      r.commit !== before.commit || !inside(before.target,r.root) || inside(before.root,r.root) || !linked(wt,before.repo)) {
    throw Error('The new checkout does not match the approved project.')
  }
  await clean(wt.path)
}

/** Check Git's link in both directions right before dispatch. Tiny bounded
 * reads keep the final synchronous admission and resume free of an await. */
function linked(wt: TaskWorktree, expectedRepo: string): boolean {
  try {
    const value = (file:string) => {
      const st = fs.lstatSync(file)
      if (!st.isFile() || st.size > 8192) throw Error('Missing checkout metadata.')
      return fs.readFileSync(file, 'utf8').trimEnd()
    }
    const link = path.join(wt.path,'.git')
    if (portable(real(wt.path)) !== portable(path.resolve(wt.path)) || inside(wt.repo,wt.path)) return false
    const gitdir = value(link)
    if (!gitdir.startsWith('gitdir: ')) return false
    const meta = real(path.resolve(wt.path,gitdir.slice(8)))
    const common = real(path.resolve(meta,value(path.join(meta,'commondir'))))
    return hash(portable(common)) === expectedRepo && path.dirname(path.dirname(meta)) === common &&
      path.basename(path.dirname(meta)) === 'worktrees' &&
      value(path.join(meta,'HEAD')) === 'ref: refs/heads/'+wt.branch &&
      real(path.resolve(meta,value(path.join(meta,'gitdir')))) === real(link)
  } catch { return false }
}

export function verifiedCheckout(task:Task, inspectKept=false):boolean {
  return !!task.parallel && !!task.worktree && (task.worktree.state === 'active' ||
    (inspectKept && task.worktree.state === 'kept')) && linked(task.worktree,task.parallel.repo)
}

/** Never force-remove work, even if a person or hook wrote it before launch. */
export async function tidyStage(wt: TaskWorktree, expected: string, repo?:string): Promise<boolean> {
  const r = await inRepo(wt.path).catch(() => undefined)
  if (!r || r.branch !== wt.branch || r.commit !== expected || r.root !== real(wt.path) ||
      (repo && repo !== r.repo) || (await inRepo(wt.repo)).repo !== r.repo) return false
  // Git considers ignored files disposable even without --force.
  if (await read(wt.path,['--no-optional-locks','status','--porcelain=v1','-z','--ignored','--untracked-files=all','--ignore-submodules=none']) ||
      !linked(wt,r.repo)) return false
  if (!(await runGit(wt.repo, ['worktree','remove',wt.path])).ok) return false
  // Compare-and-delete only the exact temporary ref. A new commit keeps it.
  return (await runGit(wt.repo, ['update-ref','-d','refs/heads/'+wt.branch,expected])).ok
}

const objectId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const acceptanceId = (task:Task, base:string, tip:string, tree:string) =>
  hash([task.chatId, task.id, task.parallel, task.worktree!.baseSha, base, tip, tree])
const evidenceDiff = ['diff','--no-ext-diff','--no-textconv','--no-renames','--no-abbrev','--ignore-submodules=none','--raw','-z']
type Check = ParallelInspection
export async function inspectParallel(task: Task): Promise<Check> {
  const claim = task.parallel!, wt = task.worktree!
  const check = claim.check
  try {
    if (wt.accepting) return recordedMerge(task,wt.accepting)
    if (task.status === 'cancelled' || task.status === 'failed' || task.status === 'interrupted') {
      throw Error('The worker stopped before finishing. Ask for changes to restart it or set this work aside.')
    }
    if (task.status !== 'done' || wt.state !== 'active' || task.to !== claim.worker) throw Error('Wait for a complete report from the assigned worker.')
    if (!verifiedCheckout(task)) throw Error('The checkout no longer points to the approved project and branch.')
    const [base, branch] = await Promise.all([inRepo(wt.repo),inRepo(wt.path)])
    if (base.repo !== claim.repo || branch.repo !== claim.repo || base.branch !== wt.base || branch.branch !== wt.branch ||
        base.root !== real(wt.repo) || branch.root !== real(wt.path)) throw Error('The project or its branches changed.')
    await Promise.all([clean(wt.repo), clean(wt.path),
      read(wt.repo,['merge-base','--is-ancestor',wt.baseSha,base.commit]),
      read(wt.repo,['merge-base','--is-ancestor',wt.baseSha,branch.commit])])
    const diff = ['diff','--no-ext-diff','--no-textconv','--no-renames','-z']
    const [files,moved,merged,history] = await Promise.all([
      read(wt.repo,[...evidenceDiff,wt.baseSha,branch.commit,'--']),
      read(wt.repo,[...diff,'--name-only',wt.baseSha,base.commit,'--']),
      read(wt.repo,['rev-list','--merges','--max-count=1',wt.baseSha+'..'+branch.commit,'--']),
      read(wt.repo,['log','--no-ext-diff','--no-textconv','--no-renames','-z','--raw','--format=',wt.baseSha+'..'+branch.commit,'--']),
    ])
    const writes = new Set(claim.writes)
    if (!files) throw Error('No committed changes to review.')
    if (merged || !history) throw Error('Use a single line of reviewed commits. Check any merged branches separately.')
    // A path removed in a later commit is still reachable after a merge.
    const parts = (files+history).split('\0')
    for (let i=0; i<parts.length-1; i+=2) {
      const file = parts[i+1]
      if (!file || !/^:(?:000000|100644|100755) (?:000000|100644|100755) /.test(parts[i])) throw Error('A change includes a link or special file.')
      exactName(file)
      if (!writes.has(file)) throw Error('Outside the agreed files — ' + file)
    }
    if (moved && claimsCollide(claim, {reads:[],writes:moved.split('\0').filter(Boolean)})) {
      throw Error('A file this task uses changed on the original branch. Recheck the work on the new version.')
    }
    // An ignored file can appear on main while the branch is out for work.
    // A normal Git merge silently overwrites such files by default.
    await inventory(wt.repo,base.commit,[claim])
    // The final project can include earlier work from siblings. Check that
    // applying this branch adds exactly its declared paths, modes and bytes.
    const tree = (await read(wt.repo,['merge-tree','--write-tree','--no-messages',base.commit,branch.commit])).trim()
    if (!objectId.test(tree) || files !== await read(wt.repo,[...evidenceDiff,base.commit,tree,'--'])) {
      throw Error('Git would change different files or contents. Check the proposed combination manually.')
    }
    return { check, stamp:acceptanceId(task,base.commit,branch.commit,tree),tip:branch.commit,base:base.commit,tree }
  } catch (error) {
    return { check, reason:(error as Error).message }
  }
}

/** A delayed write after git merge must not turn into an instruction to
 * run it again. Check the *direct* two-parent child on the main line, even
 * if the user has made other commits since. No branch or checkout cleanup. */
async function recordedMerge(task:Task, saved:ParallelAcceptance):Promise<Check> {
  const wt = task.worktree!
  const check = task.parallel!.check
  const {base,tip,tree,stamp} = saved
  try {
    if (task.status !== 'done' || wt.state !== 'active' || task.to !== task.parallel!.worker ||
        ![base,tip,tree].every(s=>typeof s === 'string' && objectId.test(s)) ||
        stamp !== acceptanceId(task,base,tip,tree)) throw Error()
    const repo = await inRepo(wt.repo)
    if (repo.repo !== task.parallel!.repo || repo.root !== real(wt.repo) || repo.branch !== wt.base) throw Error()
    const text = await read(wt.repo,['log','--first-parent','--max-count=4096','--no-show-signature',
      '--format=%H%x09%P%x09%T',base+'..'+repo.commit,'--'])
    const [found,parents,contents] = text.trimEnd().split('\n').at(-1)!.split('\t')
    if (!objectId.test(found) || parents !== base+' '+tip || contents !== tree) throw Error()
    return { check,base,tip,tree,found,stamp:hash(['record',stamp,found]) }
  } catch {
    return { check, reason:'A merge was started. Git has not confirmed the exact result. Check the original branch and the worktree before setting this aside. Ensemble will not repeat the merge.' }
  }
}

export function exactReview(s:Check): s is Check & ParallelAcceptance {
  return !!s.stamp && !!s.tip && !!s.base && !!s.tree && !s.reason
}

type Outcome = { ok:false;error:string } | { ok:true;sha:string;tip:string;recovered:boolean }

/** Accept only an exact review. The owner durably records the intent before
 * any possible project change. A second click cannot act as a recovery. */
export async function mergeParallel(task:Task, expected:string|undefined, record:(intent:ParallelAcceptance)=>boolean):Promise<Outcome> {
  if (!expected) return { ok:false, error:'Review the exact proposed changes before merging.' }
  const wt = task.worktree!
  const verified = await inspectParallel(task)
  if (!exactReview(verified) || verified.stamp !== expected || task.status !== 'done' || wt.state !== 'active') {
    return { ok:false,error:verified.reason || 'The review changed. Check the files again.' }
  }
  const {base,tip,tree,stamp,found} = verified
  if (found && wt.accepting) return { ok:true,sha:found,tip,recovered:true }
  const who = await identity(wt.repo)
  const now = await repoOf(wt.repo)
  if (wt.accepting || now?.head !== base || now.branch !== wt.base || !verifiedCheckout(task)) {
    return {ok:false,error:'The checkout changed. Review it again.'}
  }
  const intent = {stamp,base,tip,tree}
  if (!record(intent)) return {ok:false,error:'The review could not be saved. No merge started. Check free space and folder access.'}
  const result = await runGit(wt.repo,['--no-replace-objects',...who,'merge','--no-ff','--no-autostash','--no-overwrite-ignore',
    '-m','Merge '+wt.branch+' ('+task.id+')',tip])
  if (!result.ok) return { ok:false,error:'Git did not confirm the merge. Inspect the project and its merge status before continuing.' }
  const seen = await recordedMerge(task,intent)
  if (!seen.found) return {ok:false,error:seen.reason!}
  return { ok:true,sha:seen.found,tip,recovered:false }
}
