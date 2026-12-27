import { ArrowRight, CalendarDays, GitFork, ListChecks, NotebookPen, ScanSearch } from 'lucide-react'
import type { CortexGraphNode, CortexNoteRow, CortexTumor, ReviewItem } from '@shared/cortex-types'
import { useCortex } from './cortexStore'
import { todayLists } from './noteLists'
import { openToday } from './noteActions'

export function Today({ nodes, recent, review, tumors }: { nodes: CortexGraphNode[]; recent: CortexNoteRow[]; review: ReviewItem[]; tumors: CortexTumor[] }) {
  const { open, setTab, openDiagnose, openResort } = useCortex.getState()
  const { changed, orphans, unplaced, waiting } = todayLists(nodes, recent, review, tumors)
  const row = 'flex w-full items-baseline gap-3 rounded-md py-1.5 text-left text-[13px] hover:text-link'
  return <main className="h-full overflow-y-auto">
    <div className="mx-auto w-full max-w-[760px] px-8 py-10">
      <div className="flex items-center gap-2 text-[12px] text-ink-3"><CalendarDays className="size-4" />{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      <h1 className="mt-2 mb-6 text-[30px] font-semibold leading-tight tracking-tight">Today</h1>
      <div className="divide-y divide-line border-y border-line">
        <button className="flex w-full items-center gap-3 py-3 text-left text-[14px] hover:text-link" onClick={() => void openToday()}><NotebookPen className="size-4 text-ink-3" /><span className="flex-1">Today’s note <span className="ml-2 text-[12px] text-ink-3">Made from your daily template the first time</span></span><ArrowRight className="size-4" /></button>
        <button className="flex w-full items-center gap-3 py-3 text-left text-[14px] hover:text-link" onClick={() => setTab('review')}><ListChecks className="size-4 text-ink-3" /><span className="flex-1">{waiting ? `${waiting} ${waiting === 1 ? 'item' : 'items'} waiting in Review` : 'Review is clear'}</span><ArrowRight className="size-4" /></button>
        {unplaced >= 5 && <button className="flex w-full items-center gap-3 py-3 text-left text-[14px] hover:text-link" onClick={openResort}><GitFork className="size-4 text-ink-3" /><span className="flex-1">Rewire <span className="ml-2 text-[12px] text-ink-3">{unplaced.toLocaleString()} notes are not in a lobe yet</span></span><ArrowRight className="size-4" /></button>}
        <button className="flex w-full items-center gap-3 py-3 text-left text-[14px] hover:text-link" onClick={() => openDiagnose()}><ScanSearch className="size-4 text-ink-3" /><span className="flex-1">Diagnose <span className="ml-2 text-[12px] text-ink-3">Say what is going wrong; Ensemble finds the notes behind it</span></span><ArrowRight className="size-4" /></button>
      </div>
      <section className="mt-7"><h2 className="mb-2 text-[16px] font-semibold">Recently changed</h2>
        {changed.map(n => <button className={row} key={n.path} onClick={() => open(n.path)}><span className="min-w-0 flex-1 break-words">{n.title}</span><span className="shrink-0 text-[11.5px] text-ink-3">{new Date(n.mtime).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></button>)}
        {!changed.length && <p className="text-[13px] text-ink-3">No recent changes.</p>}
      </section>
      <section className="mt-7"><h2 className="mb-2 text-[16px] font-semibold">Notes with no links <span className="ml-1 text-[12px] font-normal text-ink-3">{orphans.length}</span></h2>
        {orphans.slice(0, 5).map(n => <button className={row} key={n.id} onClick={() => open(n.id)}><span className="flex-1 break-words">{n.title}</span><span className="text-right text-[11.5px] text-ink-3">{n.folder || 'Top folder'}</span></button>)}
        {!orphans.length && <p className="text-[13px] text-ink-3">No isolated notes.</p>}
      </section>
    </div>
  </main>
}
