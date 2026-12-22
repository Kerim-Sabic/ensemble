import { useEffect, useState } from 'react'
import { ChevronDown, FolderOpen, RotateCcw, Sparkles, Trash2 } from 'lucide-react'
import { copyName, dayWords, heldParts, heldWords, kindOf, sizeWords, type CopiesView, type CopyCode, type RemovedCopy, type WorkCopy } from '@shared/work-copies'
import { useStore } from '@/store'
import { api, baseName, cn, relative } from '@/lib/util'
import { Button, Spinner } from '../ui'

/** "just now", "5m ago", "on Dec 6": to read inside a sentence. */
const ago = (t: number): string => relative(t).replace(/^now$/, 'just now').replace(/^(\d+[mhd])$/, '$1 ago').replace(/^(?!just now$|\d+[mhd] ago$)/, 'on ')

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
const later = (list: WorkCopy[]): number => list.reduce((n, c) => n + (c.later || 0), 0)
/** What going frees at once, and what only when the 30 days are over. */
const frees = (list: WorkCopy[]): string => {
  const now = sum(list) - later(list)
  return later(list) ? `Frees ${sizeWords(now)} now and ${sizeWords(later(list))} after 30 days.` : `Frees ${sizeWords(now)}.`
}
const setAside = (r: RemovedCopy): boolean => !!r.held && !r.held.goneAt && !r.backAt
/** Those that hold files with names of their own first: they are what a person would miss. The newest first within each. */
const named = (r: RemovedCopy): number => (r.held?.items.some((x) => !kindOf(x.name)) ? 0 : 1)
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
const ORDER: Partial<Record<CopyCode, number>> = { 'uncommitted': 1, 'other-copy': 2, 'hidden-edits': 1, 'lost-commits': 1, 'detached': 1, 'two-records': 2, 'review': 2, 'busy-task': 3, 'in-use': 3, 'needed': 3, 'recent': 9 }

function KeptRow({ c, quiet }: { c: WorkCopy; quiet?: boolean }) {
  const name = baseName(c.path)
  return (
    <li className="flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2 text-[12.5px]">
          <span className="min-w-0 truncate font-medium text-ink" title={c.path}>{c.ours ? copyName(c) : name}</span>
          <span className="tabular shrink-0 text-[11.5px] text-ink-3">{c.bytes === null ? '' : sizeWords(c.bytes)}</span>
        </div>
        {!quiet && <div className={cn('mt-0.5 text-[12px] leading-[1.5] [overflow-wrap:anywhere]', c.verdict === 'ask' ? 'text-ink' : 'text-ink-2')}>{c.why}</div>}
        {c.ours && <div className="mt-0.5 truncate text-[11px] text-ink-3" title={c.path}>{name}{quiet && c.branch ? ` · ${c.branch}` : ''}</div>}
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
  // It cannot come back now, and its files are somewhere: said here, with the way to them.
  const [away, setAway] = useState<{ error: string; at: string } | null>(null)
  const [sure, setSure] = useState(false)
  const name = baseName(r.path)
  const called = copyName(r)
  const held = setAside(r) ? r.held! : null
  const kept = held && heldParts(held)
  const over = !!r.discarded && !!r.endedAt
  const drop = async (): Promise<void> => {
    setBusy(true)
    try {
      const got = await api.deleteSetAside([r.id])
      if (got.left.length) toast(got.left[0].why, 'error')
      else toast(`Deleted. ${sizeWords(got.bytes)} freed.`)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
      setSure(false)
    }
  }
  const back = async (anew: boolean): Promise<void> => {
    setBusy(true)
    try {
      const got = await api.bringBackCopy(r.id, anew)
      setAway(null)
      if (got.ok) {
        setMoved(null)
        toast(`It is back at ${got.path}${got.branch === r.branch ? '' : ` on the new branch ${got.branch}`}, with the commit it had${got.files === 'back' ? ' and the files that were set aside' : got.files === 'gone' ? '. What was set aside was not there any more' : ''}.`)
      } else if (got.moved) setMoved(got.error)
      else if (got.at) setAway({ error: got.error, at: got.at })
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
        <div className="truncate text-[12.5px] font-medium text-ink" title={r.path}>{called}</div>
        {kept && (
          <div className="mt-0.5 text-[12px] leading-[1.5] text-ink-2 [overflow-wrap:anywhere]" data-kept>
            {kept.own ? <><span className="font-medium text-ink">{kept.own}</span>{kept.rest && `, plus ${kept.rest}`}</> : `Only ${kept.rest}`}
          </div>
        )}
        <div className="mt-0.5 text-[12px] leading-[1.5] text-ink-3 [overflow-wrap:anywhere]">
          {r.backAt ? `Brought back ${ago(r.backAt)}.` : `${r.discarded ? 'Discarded' : 'Removed'} ${ago(r.at)}${r.discarded ? ' by you' : r.merged ? ' after you merged it' : r.auto ? '' : ' by you'}.`}{held && r.due ? ` Kept until ${dayWords(r.due)} or later.` : ''}
        </div>
        {r.held?.goneAt && !r.backAt && <div className="mt-0.5 text-[12px] leading-[1.5] text-ink-3">{over ? 'Its 30 days are over: the rest and its commit are gone.' : `Its files that were not in git were deleted ${ago(r.held.goneAt)}${r.held.goneBy === 'person' ? ' by you' : ''}.`}</div>}
        <div className="mt-0.5 text-[11px] leading-[1.5] text-ink-3 [overflow-wrap:anywhere]" title={r.path}>
          {name} · {r.backBranch || r.branch} · {r.sha.slice(0, 7)}{r.backAt || r.bytes < 1024 ** 2 ? '' : ` · ${sizeWords(r.bytes)} freed`}
        </div>
        {sure && held && (
          <div role="group" aria-label={`Delete what was set aside from ${called}`} className="mt-2 flex flex-wrap items-center gap-2 text-[12px] leading-[1.5] text-ink">
            <span role="status" className="min-w-0 basis-full [overflow-wrap:anywhere]">Delete for good: {heldWords(held, 5)}? After that, Bring back returns only the work of the task.</span>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => void drop()}>{busy ? <Spinner className="size-3" /> : null} Delete for good</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSure(false)}>Keep</Button>
          </div>
        )}
        {moved && !r.backAt && (
          <div role="status" className="mt-1.5 text-[12px] leading-[1.5] text-ink-2 [overflow-wrap:anywhere]">
            {moved}{' '}
            <button type="button" disabled={busy} className="rounded-[4px] font-medium text-link hover:underline" title={r.sha} onClick={() => void back(true)}>Bring it back on a new branch</button>
          </div>
        )}
        {away && !r.backAt && (
          <div role="status" className="mt-1.5 text-[12px] leading-[1.5] text-ink-2 [overflow-wrap:anywhere]">
            {away.error}{' '}
            <button type="button" className="rounded-[4px] font-medium text-link hover:underline" title={away.at} onClick={() => void api.openPath(away.at)}>Open the folder</button>
          </div>
        )}
      </div>
      {held && !sure && (
        <Button size="sm" variant="ghost" disabled={busy} aria-label={`Delete now what was set aside from ${called}`} onClick={() => setSure(true)}>
          <Trash2 aria-hidden className="size-3.5" /> <span className="hidden @min-[540px]/pane:inline">Delete now</span>
        </Button>
      )}
      {!r.backAt && !over && (
        <Button size="sm" variant="ghost" disabled={busy} aria-label={`Bring back ${called}`}
          onClick={() => void back(false)}>
          {busy ? <Spinner className="size-3" /> : <RotateCcw aria-hidden className="size-3.5" />} Bring back
        </Button>
      )}
    </li>
  )
}

/** A list behind one line, a few rows at a time. */
function Fold<T>({ title, note, detail, items, row, action }: { title: string; note?: string; detail?: string; items: T[]; row: (x: T) => React.ReactNode; action?: React.ReactNode }) {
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
          {detail && <p className="mb-1 text-[12px] leading-[1.55] text-ink-2">{detail}</p>}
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

/** For when the space is needed now: everything that is set aside, after one plain question. */
function DropAll({ list }: { list: RemovedCopy[] }) {
  const toast = useStore((s) => s.toast)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const bytes = list.reduce((n, r) => n + (r.held?.bytes || 0), 0)
  const pieces = list.flatMap((r) => (r.held?.items || []).map((x) => ({ from: copyName(r), ...x }))).sort((a, b) => b.bytes - a.bytes)
  // Files with names of their own are what a person would miss: all of them are counted, the largest are named.
  const own = pieces.filter((x) => !kindOf(x.name))
  const largest = pieces.filter((x) => kindOf(x.name)).slice(0, 3)
  const more = Math.max(0, own.length - 5) + list.reduce((n, r) => n + (r.held?.more || 0), 0)
  if (!sure) return <Button size="sm" className="my-1.5" onClick={() => setSure(true)}>Delete all now, {sizeWords(bytes)}</Button>
  const drop = async (): Promise<void> => {
    setBusy(true)
    try {
      const got = await api.deleteSetAside(list.map((r) => r.id))
      toast(`Deleted. ${sizeWords(got.bytes)} freed.${got.left.length ? ` ${got.left.length} left: ${got.left[0].why}` : ''}`, got.left.length ? 'warn' : undefined)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
      setSure(false)
    }
  }
  return (
    <div role="group" aria-label="Delete everything that is set aside" className="my-1.5 flex flex-wrap items-center gap-2 rounded-[10px] bg-surface-2 px-3 py-2.5 text-[12px] leading-[1.5] text-ink">
      <span role="status" className="min-w-0 basis-full [overflow-wrap:anywhere]">
        Delete for good what is set aside from {copies(list.length)}, {sizeWords(bytes)}?{' '}
        {own.length > 0 && <>Look at these first: <span className="font-medium">{own.slice(0, 5).map((x) => `${x.name} from “${x.from}”${x.bytes >= 1024 ** 2 ? ` (${sizeWords(x.bytes)})` : ''}`).join(', ')}{more ? ` and ${more} more` : ''}</span>.{' '}</>}
        {largest.length > 0 && `The largest of the rest: ${largest.map((x) => `${kindOf(x.name)} from “${x.from}” (${sizeWords(x.bytes)})`).join(', ')}. `}
        After that, Bring back returns only the work of the task.
      </span>
      <Button size="sm" variant="danger" disabled={busy} onClick={() => void drop()}>{busy ? <Spinner className="size-3" /> : null} Delete for good</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSure(false)}>Keep</Button>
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
  const aside = view.history.filter(setAside).sort((a, b) => named(a) - named(b))
  const cleaning = view.cleaning || asked
  const looking = view.scanning && view.scanning.total > 0 && !cleaning
  const clean = async (only?: string[]): Promise<void> => {
    setAsked(true)
    try {
      const r = await api.cleanWorkCopies(only)
      const left = r.skipped.length ? ` ${r.skipped.length === 1 ? '1 was' : `${r.skipped.length} were`} left: ${r.skipped[0].why}` : ''
      const rest = r.later ? ` ${sizeWords(r.later)} more is kept for 30 days, then deleted.` : ''
      if (r.error) toast(`Stopped after ${copies(r.removed)}.${rest} ${r.error}`, 'warn')
      else toast(r.removed ? `Removed ${copies(r.removed)} and freed ${sizeWords(r.bytes)}.${rest} You can bring them back below.${left}` : `Nothing was removed.${left}`)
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
            {cleaning ? <Spinner className="size-3" /> : <Sparkles aria-hidden className="size-3.5" />} {cleaning ? 'Cleaning up…' : `Clean up ${copies(safe.length)}`}
          </Button>
        )}
        <span role="status" className="min-w-0 flex-1 basis-52 text-[12px] leading-[1.5] text-ink-3">
          {cleaning ? 'One folder at a time. Each is checked again first.'
            : looking ? `Checking ${view.scanning!.done} of ${view.scanning!.total}…`
            : view.trouble ? view.trouble
            : safe.length ? `Finished and unused, with nothing uncommitted. ${frees(safe)}`
            : loose.length ? 'None of the copies in Ensemble’s records can go now.'
            : view.scannedAt ? 'Nothing to clean up now.' : ''}
        </span>
        {!cleaning && !looking && !!view.scannedAt && (
          <Button size="sm" variant="ghost" onClick={() => void api.workCopies(true)}>Check again</Button>
        )}
      </div>
      <Fold title="Look like Ensemble’s, not in its records" items={loose} row={(c) => <KeptRow key={c.path} c={c} quiet />}
        note="No task here has a record of these, so they never go by themselves. Another Ensemble on this computer may still be using them. Work saved in your project stays there. Everything else in a copy is kept for 30 days, then deleted."
        action={
          <Button size="sm" className="my-1.5" disabled={cleaning || !!looking} onClick={() => void clean(loose.map((c) => c.path))}>
            Remove {loose.length === 1 ? 'this 1' : `these ${loose.length}`}
          </Button>
        } detail={frees(loose)} />
      <Fold title="Kept, and why" items={kept} row={(c) => <KeptRow key={c.path} c={c} />} />
      <Fold title="Made by you or other programs" note="Ensemble never removes these." items={others} row={(c) => <KeptRow key={c.path} c={c} />} />
      <Fold title="Set aside" note="What removed copies held and your project’s history does not have, untouched, on the same drive. Bring back puts it where it was, with the work of the task. What is not brought back is deleted after 30 days." items={aside} row={(r) => <GoneRow key={r.id} r={r} />}
        action={<DropAll list={aside} />} />
      <Fold title="Removed" note="Bring back makes the folder again, with the work of the task as it was." items={view.history.filter((r) => !setAside(r))} row={(r) => <GoneRow key={r.id} r={r} />} />
    </div>
  )
}
