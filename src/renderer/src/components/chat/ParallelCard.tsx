import { useState } from 'react'
import { ChevronRight, GitBranch, GitFork, Minus, Plus } from 'lucide-react'
import type { Item } from '@shared/types'
import type { ParallelPreview } from '@shared/parallel'
import { api, cn, permissionLabel } from '@/lib/util'
import { Button } from '../ui'

type Proposal = Extract<Item, {kind:'question'}>

export function ParallelCard({ item, plan }: { item: Proposal; plan: ParallelPreview }) {
  const [count,setCount] = useState(plan.first.length)
  const [sending,setSending] = useState(false)
  const [problem,setProblem] = useState(false)
  const summary = item.answers && Object.values(item.answers)[0]
  const pending = item.status === 'pending'
  const [show,setShow] = useState(false)
  const n = pending ? count : Number(summary?.match(/\d+/)?.[0] || 0)
  const picking = plan.first.slice(0,n)
  const other = plan.jobs.filter(j=>!picking.includes(j.id))
  const rows = [...picking.map(id=>plan.jobs.find(j=>j.id===id)!),...other]
  const unknown = plan.owners.slice(0,n).filter(o=>o.unknown).map(o=>o.name)
  const answer = async (approved:number) => {
    if (!pending || sending) return
    setSending(true)
    setProblem(false)
    try {
      if (!await api.respondParallel(item.requestId,approved)) setProblem(true)
    } catch {
      setProblem(true)
    } finally {
      setSending(false)
    }
  }

  return (
    <section data-parallel-plan="" aria-label="Parallel work" className="my-2 overflow-hidden rounded-[14px] border border-line-2 bg-surface text-[13px] leading-[1.45] text-ink">
      {pending ? (
        <header className="flex flex-wrap items-center justify-between gap-2 bg-surface-2 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-semibold"><GitFork className="size-4" /> Review parallel work</div>
            <div className="mt-1 flex items-center gap-1.5 text-[12px] text-ink-3">
              <GitBranch className="size-3.5 shrink-0" />
              <span className="truncate">{plan.project} / {plan.branch}</span>
              <span className="shrink-0 font-mono text-[11px]">{plan.commit.slice(0,8)}</span>
            </div>
          </div>
          <div className="flex items-center rounded-[9px] border border-line-2 bg-surface p-0.5">
            <Button size="sm" variant="ghost" aria-label="Use one fewer worker" disabled={n<=1 || sending} onClick={()=>setCount(n-1)}><Minus className="size-3.5" /></Button>
            <span aria-live="polite" className="min-w-[78px] text-center text-[12px] font-medium tabular-nums">{n} {n===1?'worker':'workers'}</span>
            <Button size="sm" variant="ghost" aria-label="Use one more worker" disabled={n>=plan.first.length || sending} onClick={()=>setCount(n+1)}><Plus className="size-3.5" /></Button>
          </div>
        </header>
      ) : (
        <button className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left" aria-expanded={show} onClick={()=>setShow(!show)}>
          <GitFork className="size-4 shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 truncate">Parallel work · {item.status==='expired'?'Proposal closed':summary} · {plan.project}</span>
          <ChevronRight className={cn('size-4',show && 'rotate-90')} />
        </button>
      )}
      {(pending || show) && <>
        <div className="max-h-[min(40vh,340px)] divide-y divide-line overflow-auto overscroll-contain border-y border-line">
          {rows.map((job,i)=>{
            const person = i<n ? plan.owners[i] : undefined
            return (
              <details key={job.id} className="group open:bg-surface-2">
                <summary className="flex cursor-pointer list-none items-start gap-2.5 px-3.5 py-2.5">
                  <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-ink-3 group-open:rotate-90" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="font-medium">{job.title}</span>
                      <span className="text-[12px] text-ink-2">{person ? person.name+' · '+person.label+(person.effort?' · '+person.effort:'') : 'Waiting'}</span>
                    </span>
                    {person ? <>
                      <span className="mt-0.5 block font-mono text-[11.5px] text-ink-3">{job.writes.join(' · ')}</span>
                      <span className="mt-0.5 block text-[12px] text-ink-2">{job.check}</span>
                    </> : <span className="block text-[12px] text-ink-3">{job.after?.length?'After '+job.after.join(', '):'Outside this group'}</span>}
                  </span>
                </summary>
                <div className="space-y-2 px-4 pb-3 pl-10 text-[12px] text-ink-2 [overflow-wrap:anywhere]">
                  <p className="whitespace-pre-wrap">{job.brief}</p>
                  <div>{job.id}{person?' · '+person.provider+(person.unknown?' · allowance unknown':''):''}</div>
                  {!!job.reads.length && <div>Reads {job.reads.join(', ')}</div>}
                  {!person && <div>Changes {job.writes.join(', ')}<br/>{job.check}</div>}
                </div>
              </details>
            )
          })}
          <details className="group px-3.5 py-2.5 text-[12px] text-ink-2">
            <summary className="flex cursor-pointer list-none items-center gap-2.5"><ChevronRight className="size-3.5 shrink-0 group-open:rotate-90" /> Why suggest {plan.first.length} now?</summary>
            <div className="mt-2 space-y-2 pl-6">
              <p>{plan.first.length} tasks can start separately. The smallest team within 5% of the fastest estimate for the whole plan has {plan.selected} workers.</p>
              <p>Relative time from the proposed sizes and file overlaps. Setup, reviews and model speed can change the order.</p>
              {plan.curve.map(v=><div key={v.width} className="flex items-center gap-2 tabular-nums">
                <span className="w-[68px]">{v.width} {v.width===1?'worker':'workers'}</span>
                <span className="min-w-0 flex-1"><span className={cn('block h-[5px] rounded-full',v.width===plan.selected?'bg-ink':'bg-ink-4')} style={{width:100*v.finish/plan.curve[0].finish+'%'}}/></span>
                <span className="w-10 text-right">{v.finish}</span>
              </div>)}
              {plan.held.map((p,i)=><p key={i}>{p.name} · {p.reason}</p>)}
            </div>
          </details>
        </div>
        {pending && <footer className="px-4 py-3">
          <p className="text-[12px] text-ink-2">Uses the selected accounts’ allowance.{unknown.length?' Allowance unknown for '+unknown.join(', ')+'.':''} Each worker uses a separate checkout with “{permissionLabel(plan.permission)}” access. You review each merge.{other.length?' Waiting tasks stay paused.':''}</p>
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <Button disabled={sending} variant="ghost" onClick={()=>void answer(0)}>Keep together</Button>
            <Button disabled={sending} variant="primary" onClick={()=>void answer(n)}>Start {n} {n===1?'worker':'workers'}</Button>
          </div>
          {problem && <p role="alert" className="mt-2 text-[12px] text-bad">Could not confirm the decision. Check the task list before trying again.</p>}
        </footer>}
      </>}
    </section>
  )
}
