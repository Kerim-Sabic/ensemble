import { useEffect, useState } from 'react'
import { ChevronDown, FolderOpen, RotateCcw, Sparkles } from 'lucide-react'
import { sizeWords, type CopiesView, type CopyCode, type RemovedCopy, type WorkCopy } from '@shared/work-copies'
import { useStore } from '@/store'
import { api, baseName, cn, relative } from '@/lib/util'
import { Button, Spinner } from '../ui'

/** The old work copies, asked for once and again whenever the app says something changed. */
export function useCopies(): CopiesView | null {
  const tick = useStore((s) => s.copiesTick)
  const [view, setView] = useState<CopiesView | null>(null)
  useEffect(() => {
    let live = true
    void api.workCopies().then((v) => live && setView(v), () => {})
    return () => {
      live = false
    }
  }, [tick])
  return view
}

const mine = (v: CopiesView): WorkCopy[] => v.copies.filter((c) => c.ours && c.code !== 'missing')
const sum = (list: WorkCopy[]): number => list.reduce((n, c) => n + (c.bytes || 0), 0)
const copies = (n: number): string => (n === 1 ? '1 work copy' : `${n} work copies`)

/** One line on how many there are and what they take. */
export function copiesLine(v: CopiesView | null): string {
  if (!v || (!v.scannedAt && !v.copies.length)) return 'Looking at the work copies on this computer…'
  const all = mine(v)
  const measured = all.every((c) => c.bytes !== null)
  const low = v.freeGb !== null && v.freeGb < 10 ? ` Only ${v.freeGb} GB is free on the drive.` : ''
  if (!all.length) return `No work copies on this computer.${low}`
  return `${copies(all.length)}, ${measured ? '' : 'at least '}${sizeWords(sum(all))}.${low}`
}

/** What needs a person comes first, what only needs time comes last. */
const ORDER: Partial<Record<CopyCode, number>> = { 'uncommitted': 1, 'ignored-files': 1, 'hidden-edits': 1, 'lost-commits': 1, 'detached': 1, 'two-records': 2, 'review': 2, 'busy-task': 3, 'in-use': 3, 'needed': 3, 'recent': 9 }

function KeptRow({ c, quiet }: { c: WorkCopy; quiet?: boolean }) {
  const name = baseName(c.path)
  return (
    <li className="flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2 text-[12.5px]">
          <span className="min-w-0 truncate font-medium text-ink" title={c.path}>{c.title || name}</span>
          <span className="tabular shrink-0 text-[11.5px] text-ink-3">{c.bytes === null ? '' : sizeWords(c.bytes)}</span>
        </div>
        {c.title && <div className="truncate text-[11.5px] text-ink-3" title={c.path}>{name}</div>}
        <div className={cn('mt-0.5 text-[12px] leading-[1.5] [overflow-wrap:anywhere]', c.verdict === 'ask' && !quiet ? 'text-ink' : 'text-ink-2')}>{quiet ? c.branch : c.why}</div>
      </div>
      <Button size="sm" variant="ghost" aria-label={`Open the folder ${name}`} onClick={() => void api.openPath(c.path)}>
        <FolderOpen aria-hidden className="size-3.5" /> <span className="hidden @min-[540px]/pane:inline">Open folder</span>
      </Button>
    </li>
  )
}

function GoneRow({ r }: { r: RemovedCopy }) {
  const toast = useStore((s) => s.toast)
  const [busy, setBusy] = useState(false)
  // Its branch has moved on or is open elsewhere: said here, with the exact commit on a branch of its own as the way on.
  const [moved, setMoved] = useState<string | null>(null)
  const name = baseName(r.path)
  const back = async (anew: boolean): Promise<void> => {
    setBusy(true)
    try {
      const got = await api.bringBackCopy(r.id, anew)
      if (got.ok) {
        setMoved(null)
        toast(`It is back, with the commit it had, at ${got.path}${got.branch === r.branch ? '' : ` on the new branch ${got.branch}`}`)
      } else if (got.moved) setMoved(got.error)
      else toast(got.error, 'error')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] font-medium text-ink" title={r.path}>{r.title || name}</div>
        <div className="mt-0.5 text-[12px] text-ink-3 [overflow-wrap:anywhere]">
          {r.backAt ? `Brought back ${relative(r.backAt)}` : `Removed ${relative(r.at)}${r.merged ? ' after you merged it' : r.auto ? '' : ' by you'}, ${sizeWords(r.bytes)}`} · {r.backBranch || r.branch} · {r.sha.slice(0, 7)}
        </div>
        {moved && !r.backAt && (
          <div role="status" className="mt-1.5 text-[12px] leading-[1.5] text-ink-2 [overflow-wrap:anywhere]">
            {moved}{' '}
            <button type="button" disabled={busy} className="rounded-[4px] font-medium text-link hover:underline" onClick={() => void back(true)}>Bring back {r.sha.slice(0, 7)} on a new branch</button>
          </div>
        )}
      </div>
      {!r.backAt && (
        <Button size="sm" variant="ghost" disabled={busy} aria-label={`Bring back ${name}`}
          onClick={() => void back(false)}>
          {busy ? <Spinner className="size-3" /> : <RotateCcw aria-hidden className="size-3.5" />} Bring back
        </Button>
      )}
    </li>
  )
}

/** A list behind one line, a few rows at a time. */
function Fold<T>({ title, note, items, row, action }: { title: string; note?: string; items: T[]; row: (x: T) => React.ReactNode; action?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  if (!items.length) return null
  const shown = all ? items : items.slice(0, 6)
  return (
    <div className="border-t border-line first:border-t-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-[8px] py-2.5 text-left text-[12.5px] font-medium text-ink-2 outline-none hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--link)]">
        <ChevronDown aria-hidden className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-150 motion-reduce:transition-none', !open && '-rotate-90')} />
        <span className="min-w-0 flex-1">{title}</span>
        <span className="tabular text-[12px] font-normal text-ink-3">{items.length}</span>
      </button>
      {open && (
        <div className="pb-2 pl-[22px]">
          {note && <p className="mb-1 max-w-[62ch] text-[12px] leading-[1.55] text-ink-3">{note}</p>}
          {action}
          <ul className={cn('divide-y divide-line', all && 'max-h-[340px] overflow-y-auto pr-1')} tabIndex={all ? 0 : undefined} aria-label={title}>{shown.map(row)}</ul>
          {items.length > 6 && (
            <button type="button" className="mt-1 rounded-[6px] text-[12px] font-medium text-link hover:underline" onClick={() => setAll((a) => !a)}>{all ? 'Show fewer' : `Show all ${items.length}`}</button>
          )}
        </div>
      )}
    </div>
  )
}

/** The button that frees space now, what stays and why, and what went and can come back. */
export function CopiesPanel({ view }: { view: CopiesView | null }) {
  const toast = useStore((s) => s.toast)
  const [asked, setAsked] = useState(false)
  if (!view) return null
  const all = mine(view)
  const safe = all.filter((c) => c.verdict === 'safe')
  const loose = all.filter((c) => c.code === 'unclaimed')
  const kept = all.filter((c) => c.verdict !== 'safe' && c.code !== 'unclaimed').sort((a, b) => (ORDER[a.code] ?? 4) - (ORDER[b.code] ?? 4) || (b.bytes || 0) - (a.bytes || 0))
  const others = view.copies.filter((c) => !c.ours)
  const cleaning = view.cleaning || asked
  const looking = view.scanning && view.scanning.total > 0 && !cleaning
  const clean = async (only?: string[]): Promise<void> => {
    setAsked(true)
    try {
      const r = await api.cleanWorkCopies(only)
      const left = r.skipped.length ? ` ${r.skipped.length === 1 ? '1 was' : `${r.skipped.length} were`} left: ${r.skipped[0].why}` : ''
      if (r.error) toast(`Stopped after ${copies(r.removed)}. ${r.error}`, 'warn')
      else toast(r.removed ? `Removed ${copies(r.removed)} and freed ${sizeWords(r.bytes)}. You can bring them back below.${left}` : `Nothing was removed.${left}`)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setAsked(false)
    }
  }
  return (
    <div className="w-full min-w-0" data-work-copies>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-2">
        {safe.length > 0 && (
          <Button variant="primary" size="sm" disabled={cleaning || !!looking} onClick={() => void clean()}>
            {cleaning ? <Spinner className="size-3" /> : <Sparkles aria-hidden className="size-3.5" />} {cleaning ? 'Cleaning up…' : `Free up ${sizeWords(sum(safe))}`}
          </Button>
        )}
        <span role="status" className="min-w-0 flex-1 basis-52 text-[12px] leading-[1.5] text-ink-3">
          {cleaning ? 'One folder at a time. Each is checked again first.'
            : looking ? `Checking ${view.scanning!.done} of ${view.scanning!.total}…`
            : view.trouble ? view.trouble
            : safe.length ? `${copies(safe.length)} finished, committed and unused.`
            : loose.length ? 'None of the copies in Ensemble’s records can go now.'
            : view.scannedAt ? 'Nothing to clean up now.' : ''}
        </span>
        {!cleaning && !looking && !!view.scannedAt && (
          <Button size="sm" variant="ghost" onClick={() => void api.workCopies(true)}>Check again</Button>
        )}
      </div>
      <Fold title="Look like Ensemble’s, not in its records" items={loose} row={(c) => <KeptRow key={c.path} c={c} quiet />}
        note="No task here has a record of these, so they never go by themselves. Everything in them is committed, and their branches stay. Another Ensemble on this computer may still be using them."
        action={
          <Button size="sm" className="my-1.5" disabled={cleaning || !!looking} onClick={() => void clean(loose.map((c) => c.path))}>
            Remove {loose.length === 1 ? 'this 1' : `these ${loose.length}`}, {sizeWords(sum(loose))}
          </Button>
        } />
      <Fold title="Kept, and why" items={kept} row={(c) => <KeptRow key={c.path} c={c} />} />
      <Fold title="Made by you or other programs" note="Ensemble never removes these." items={others} row={(c) => <KeptRow key={c.path} c={c} />} />
      <Fold title="Removed" note="Bring back makes the folder again with exactly the commit it had. Installed packages and build output are not brought back." items={view.history} row={(r) => <GoneRow key={r.id} r={r} />} />
    </div>
  )
}
