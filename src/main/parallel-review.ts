import fs from 'node:fs'
import type { ChangedFile, Task, WorktreeReview } from '@shared/types'
import type { ParallelAcceptance, ParallelInspection } from '@shared/parallel'
import { exactName } from './parallel-git'
import { freeGb, runGit, WARN_FREE_GB } from './worktrees'

// Link each open review to specific objects selected in the main process.
// Never execute a renderer-supplied revision or display a mutable file as
// the content of a reviewed commit. A reopened review replaces the old one.
type Pinned = ParallelAcceptance & ParallelInspection
const displayed = new WeakMap<Task, {view:Pinned; files:Set<string>}>()
const diff = ['diff','--no-color','--no-ext-diff','--no-textconv','--no-renames','--ignore-submodules=none']

async function read(task:Task, args:string[]) {
  const result = await runGit(task.worktree!.repo,['--no-replace-objects','--literal-pathspecs',...args],30_000)
  if (!result.ok) throw Error('Git could not read the reviewed changes. Reopen this review.')
  return result.out
}

function fields(text:string) {
  if (!text.endsWith('\0')) throw Error('Git returned an incomplete file or commit list.')
  return text.slice(0,-1).split('\0')
}

function changed(task:Task,names:string,stats:string) {
  const files = new Map<string,ChangedFile>()
  const pairs = fields(names)
  const allowed = new Set(task.parallel!.writes)
  for (let i=0;i<pairs.length;i+=2) {
    const [code,path] = [pairs[i],pairs[i+1]]
    const status = code==='A' ? 'added' : code==='D' ? 'deleted' : code==='M' ? 'modified' : null
    if (!status || !allowed.has(path) || files.has(path)) throw Error('Unexpected file in the merge.')
    exactName(path)
    files.set(path,{path,status})
  }
  const counts = fields(stats)
  if (!files.size || counts.length !== files.size) throw Error('Incomplete changes.')
  for (const row of counts) {
    const [added,removed,name] = row.split('\t')
    const f = files.get(name)
    if (!f) throw Error('Different changes in the proposed merge.')
    if (added !== '-' && removed !== '-') {
      f.added = Number(added)
      f.removed = Number(removed)
    }
  }
  return [...files.values()].sort((a,b)=>a.path.localeCompare(b.path))
}

export async function pinnedReview(task:Task, view:Pinned):Promise<WorktreeReview> {
  const {base,tip,tree} = view
  const wt = task.worktree!
  const [names,stats,summaries,count] = await Promise.all([
    read(task,[...diff,'--name-status','-z',base,tree,'--']),
    read(task,[...diff,'--numstat','-z',base,tree,'--']),
    read(task,['log','--no-show-signature','--format=%H%x00%s%x00%an%x00%ct','-z',base+'..'+tip,'--']),
    read(task,['rev-list','--count',tip+'..'+base,'--']),
  ])
  const files = changed(task,names,stats)
  const rows = fields(summaries)
  if (rows.length % 4 || rows[0] !== tip || !/^\d+$/.test(count.trim())) throw Error('Incomplete history.')
  const commits = []
  for (let i=0;i<rows.length;i+=4) {
    commits.push({sha:rows[i],subject:rows[i+1],author:rows[i+2],at:Number(rows[i+3])*1000})
  }
  const free = freeGb(wt.repo)
  displayed.set(task,{view:{...view},files:new Set(files.map(f=>f.path))})
  return {parallel:view,files,commits,path:wt.path,branch:wt.branch,base:wt.base,
    exists:fs.existsSync(wt.path),uncommitted:0,behind:Number(count.trim()),conflicts:[],
    freeGb:free,lowDisk:free!==null && free<WARN_FREE_GB}
}

export async function pinnedDiff(task:Task, name:string, stamp:string) {
  const item=displayed.get(task)
  if (!item || item.view.stamp!==stamp || !item.files.has(name)) return ''
  const {base,tree}=item.view
  const text=await read(task,[...diff,base,tree,'--',name])
  return text.length>400_000 ? text.slice(0,400_000)+'\n… the rest is too long to show here' : text
}
