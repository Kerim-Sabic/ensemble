import { useEffect, useState } from 'react'
import { ArrowRight, Check, ChevronDown, FolderOpen, HardDrive, RefreshCw, Trash2 } from 'lucide-react'
import { lineWords, winnable, type DiskView, type DriveView, type Piece, type Pile, type StorageLine } from '@shared/disk-map'
import { sizeWords } from '@shared/work-copies'
import { useStore } from '@/store'
import { api, cn, relative } from '@/lib/util'
import { Button, Spinner, Toggle } from '../ui'
import { openSettingsAt } from '../Dialogs'

export const STORAGE_WORDS = 'storage disk space free space full drive hard disk ssd room clean up cleanup cache caches npm docker downloads large files temporary installers recycle bin move what fills'

const MONTH = 30 * 86_400_000
const when = (t: number): string => relative(t).replace(/^now$/, 'just now').replace(/^(\d+[mhd])$/, '$1 ago').replace(/^(?!just now$|\d+[mhd] ago$)/, 'on ')
const upper = (s: string): string => s[0].toUpperCase() + s.slice(1)
const total = (list: { bytes: number }[]): number => list.reduce((n, x) => n + x.bytes, 0)

/** What fills the drives, asked for once and again whenever the app says something changed. */
export function useDisk(): DiskView | null {
  const tick = useStore((s) => s.storageTick)
  const [view, setView] = useState<DiskView | null>(null)
  useEffect(() => {
    let live = true
    void api.storageView().then((v) => live && setView(v), () => {})
    return () => {
      live = false
    }
  }, [tick])
  return view
}

function Drive({ d }: { d: DriveView }) {
  const full = Math.min(100, Math.max(1, ((d.size - d.free) / d.size) * 100))
  const short = d.level === 'tight' || d.level === 'full'
  return (
    <div className="min-w-0 flex-1 basis-56">
      <div className="flex items-baseline gap-2">
        <span className="text-[13px] font-medium text-ink">{d.name}</span>
        <span className="tabular min-w-0 text-[12px] text-ink-3">{sizeWords(d.free)} free of {sizeWords(d.size)}</span>
      </div>
      <div role="meter" aria-label={`Used on ${d.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(full)} aria-valuetext={`${sizeWords(d.free)} free of ${sizeWords(d.size)}`} className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className={cn('h-full rounded-full', d.level === 'full' ? 'bg-bad' : short ? 'bg-warn' : 'bg-[var(--ink-4)]')} style={{ width: `${full}%` }} />
      </div>
      {(d.perHour >= 1024 ** 3 || short) && (
        <div className={cn('mt-1.5 text-[12px] leading-[1.5]', short ? 'text-warn' : 'text-ink-3')}>
          {short ? (d.level === 'full' ? 'Full.' : 'Getting full.') : ''}{d.perHour >= 1024 ** 3 ? ` It fills by about ${sizeWords(d.perHour)} an hour.` : ''}
        </div>
      )}
    </div>
  )
}

function CacheRow({ p }: { p: Pile }) {
  const toast = useStore((s) => s.toast)
  const [busy, setBusy] = useState(false)
  const c = p.clean!
  const clean = async (): Promise<void> => {
    setBusy(true)
    try {
      const r = await api.storageClean(p.id.replace(/^cache:/, ''))
      toast(r.words, r.ok ? undefined : 'warn')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="grid grid-cols-1 items-center gap-x-6 gap-y-2 py-3 @min-[540px]/pane:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <div className="flex items-baseline gap-2 text-[13px]">
          <span className="min-w-0 font-medium text-ink">{p.title}</span>
          <span className="tabular shrink-0 text-[12px] text-ink-2">{sizeWords(p.bytes)}</span>
        </div>
        <div className="mt-0.5 max-w-[62ch] text-[12px] leading-[1.5] text-ink-3">{p.cost}</div>
        <div className="mt-0.5 text-[11.5px] leading-[1.5] text-ink-3">
          Runs <code className="rounded-[4px] bg-surface-3 px-1 py-px font-mono text-[11px] text-ink-2">{c.command}</code>{' '}
          <button type="button" className="rounded-[4px] text-link hover:underline" aria-label={`What ${c.command} removes, on its maker’s page`} title={`Removes ${c.removes}.`} onClick={() => void api.openExternal(c.doc)}>what it removes</button>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <label className="flex items-center gap-2 text-[12px] text-ink-2">
          <Toggle checked={c.always} label={`Always clean by itself: ${p.title}`} onChange={(v) => void api.storageAlways(p.id.replace(/^cache:/, ''), v)} />
          Always
        </label>
        <Button size="sm" variant="secondary" disabled={busy || c.waits} aria-label={`Clean: ${p.title}, ${sizeWords(p.bytes)}`} onClick={() => void clean()}>
          {busy ? <Spinner className="size-3" /> : null} {c.waits ? 'Waits for a quiet moment' : busy ? 'Cleaning…' : 'Clean'}
        </Button>
      </div>
    </li>
  )
}

function PieceRow({ x, others }: { x: Piece; others: DiskView['others'] }) {
  const toast = useStore((s) => s.toast)
  const [busy, setBusy] = useState<string | null>(null)
  const act = async (what: string, f: () => Promise<{ ok: boolean; words: string }>): Promise<void> => {
    setBusy(what)
    try {
      const r = await f()
      toast(r.words, r.ok ? undefined : 'warn')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }
  const folder = x.at.slice(0, x.at.length - x.name.length - 1) || x.at
  const to = others.find((o) => !x.at.toLowerCase().startsWith(o.at.toLowerCase()) && o.free > x.bytes * 1.2)
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
      <div className="min-w-0 flex-1 basis-60">
        <div className="flex min-w-0 items-baseline gap-2 text-[12.5px]">
          <span className="min-w-0 truncate text-ink" title={x.at}>{x.name}</span>
          <span className="tabular shrink-0 text-[11.5px] text-ink-2">{sizeWords(x.bytes)}</span>
        </div>
        <div className="mt-0.5 truncate text-[11.5px] text-ink-3" title={folder}>{x.stays ? `${x.stays} · ` : ''}{x.changed ? `Last changed ${when(x.changed)} · ` : ''}{folder}</div>
        {x.twin && <div className="mt-0.5 text-[11.5px] leading-[1.5] text-ink-2 [overflow-wrap:anywhere]">Looks the same as {x.twin}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button size="sm" variant="ghost" aria-label={`Show ${x.name} in its folder`} title="Show in its folder" onClick={() => void api.showInFolder(x.at)}><FolderOpen aria-hidden className="size-3.5" /></Button>
        {x.offer && to && !x.folder && (
          <Button size="sm" variant="ghost" disabled={!!busy} aria-label={`Move ${x.name} to ${to.name}`} onClick={() => void act('move', () => api.storageMove(x.id, to.at))}>
            {busy === 'move' ? <Spinner className="size-3" /> : <ArrowRight aria-hidden className="size-3.5" />} {busy === 'move' ? 'Moving…' : `To ${to.name}`}
          </Button>
        )}
        {x.offer && (
          <Button size="sm" variant="ghost" disabled={!!busy} aria-label={`Put ${x.name} into the recycle bin`} onClick={() => void act('trash', () => api.storageTrash(x.id))}>
            {busy === 'trash' ? <Spinner className="size-3" /> : <Trash2 aria-hidden className="size-3.5" />} Recycle bin
          </Button>
        )}
      </div>
    </li>
  )
}

/** One pile: a sentence, and behind it what it is made of. */
function PileRow({ p, others }: { p: Pile; others: DiskView['others'] }) {
  // What can be let go early is what somebody came for.
  const [open, setOpen] = useState(p.cls === 'ours')
  const words = (
    <span className="min-w-0 flex-1">
      <span className="flex items-baseline gap-2 text-[13px]">
        <span className="min-w-0 font-medium text-ink">{p.title}</span>
        <span className="tabular shrink-0 text-[12px] font-normal text-ink-2">{sizeWords(p.bytes)}</span>
      </span>
      <span className="mt-0.5 block max-w-[66ch] text-[12px] leading-[1.5] font-normal text-ink-3">{p.cost}</span>
    </span>
  )
  if (!p.pieces.length) return <li className="py-3 pl-[1.375rem]">{words}</li>
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-start gap-2 rounded-[8px] py-3 text-left outline-none focus-visible:shadow-[0_0_0_2px_var(--link)]">
        <ChevronDown aria-hidden className={cn('mt-[3px] size-3.5 shrink-0 text-ink-3 transition-transform duration-150 motion-reduce:transition-none', !open && '-rotate-90')} />
        {words}
      </button>
      {open && (
        <div className="pb-2 pl-[1.375rem]">
          <ul aria-label={p.title} className="divide-y divide-line">{p.pieces.map((x) => <PieceRow key={x.id} x={x} others={others} />)}</ul>
          {!!p.more && <p className="py-1.5 text-[12px] text-ink-3">And {p.more} more, smaller.</p>}
        </div>
      )}
    </li>
  )
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="mt-6">
      <h4 className="text-[12px] font-medium text-ink-2">{title}</h4>
      {note && <p className="mt-0.5 max-w-[66ch] text-[12px] leading-[1.5] text-ink-3">{note}</p>}
      <ul className="mt-1 divide-y divide-line">{children}</ul>
    </section>
  )
}

/** How much room there is, what Ensemble did about it, and what can still be won. */
export function StoragePanel() {
  const v = useDisk()
  const [did, setDid] = useState(false)
  if (!v) return <div role="status" className="py-3 text-[12px] text-ink-3">Looking at your drives…</div>
  const again = v.piles.filter((p) => p.cls === 'again')
  const yours = v.piles.filter((p) => p.cls === 'yours')
  const rest = v.piles.filter((p) => p.cls === 'ours' || p.cls === 'rest')
  const main = v.drives[0]
  const lately = v.did.filter((d) => Date.now() - d.at < MONTH)
  const win = winnable(v)
  return (
    <div className="w-full min-w-0 py-3.5" data-storage>
      {main && (
        <p className="max-w-[60ch] text-[17px] leading-[1.45] font-medium tracking-[-0.01em] text-ink">
          {main.name} has {sizeWords(main.free)} free.{' '}
          <span className="text-ink-2">{lately.length ? `Ensemble freed ${sizeWords(total(lately))} in the last 30 days. ` : 'Ensemble had nothing to clean up yet. '}{win ? `${sizeWords(win)} more can be won with one press each.` : v.lookedAt ? 'Nothing more can be won with one press.' : ''}</span>
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-x-8 gap-y-4">{v.drives.map((d) => <Drive key={d.at} d={d} />)}</div>
      {v.writer && (
        <p role="status" className="mt-3 text-[12px] leading-[1.5] text-ink-2 [overflow-wrap:anywhere]">
          Right now “{v.writer.name}” writes the most, about {sizeWords(v.writer.perMinute)} a minute{v.writer.folder ? <>, into <button type="button" className="rounded-[4px] text-link hover:underline" onClick={() => void api.openPath(v.writer!.folder!)}>{v.writer.folder}</button></> : ''}.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span role="status" className="text-[12px] text-ink-3">{v.looking ? `Looking through your folders, ${v.seen.toLocaleString('en-US')} so far. You can go on working.` : v.lookedAt ? `Looked ${when(v.lookedAt)}.` : ''}</span>
        {!v.looking && <Button size="sm" variant="ghost" onClick={() => void api.storageView(true)}><RefreshCw aria-hidden className="size-3.5" /> Look again</Button>}
      </div>

      {again.length > 0 && <Group title="Comes back by itself" note="Other programs keep these to be faster. Each is cleaned with the program’s own command. “Always” does it by itself once a week, when nobody works.">{again.map((p) => <CacheRow key={p.id} p={p} />)}</Group>}
      {yours.length > 0 && <Group title="Yours to decide" note="Ensemble never touches these by itself, whatever access it has.">{yours.map((p) => <PileRow key={p.id} p={p} others={v.others} />)}</Group>}
      {rest.length > 0 && <Group title="The rest">{rest.map((p) => <PileRow key={p.id} p={p} others={v.others} />)}</Group>}

      {v.did.length > 0 && (
        <div className="mt-5 border-t border-line pt-1">
          <button type="button" aria-expanded={did} onClick={() => setDid((o) => !o)} className="flex w-full items-center gap-2 rounded-[8px] py-2.5 text-left text-[12.5px] font-medium text-ink-2 outline-none hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--link)]">
            <ChevronDown aria-hidden className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-150 motion-reduce:transition-none', !did && '-rotate-90')} />
            What Ensemble cleaned up
          </button>
          {did && (
            <ul aria-label="What Ensemble cleaned up" className="pb-2 pl-[1.375rem]">
              {v.did.slice(0, 12).map((d) => (
                <li key={d.at} className="flex items-baseline gap-2 py-1.5 text-[12px] leading-[1.5]">
                  <Check aria-hidden className="size-3 shrink-0 translate-y-0.5 text-ok" />
                  <span className="min-w-0 flex-1 text-ink-2">{upper(d.words)}</span>
                  <span className="tabular shrink-0 text-ink-2">{sizeWords(d.bytes)}</span>
                  <span className="shrink-0 text-ink-3">{when(d.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/** The one line, only while a drive is short. Asking for it starts no look through the folders. */
export function StorageNotice() {
  const tick = useStore((s) => s.storageTick)
  const [gone, setGone] = useState<string | null>(null)
  const [v, setV] = useState<StorageLine | null>(null)
  useEffect(() => {
    let live = true
    // For the screenshot run.
    const shown = useStore.getState().env.demo && (window as unknown as { __storageLine?: StorageLine }).__storageLine
    if (shown) return setV(shown)
    void api.storageLine().then((x) => live && setV(x), () => {})
    return () => {
      live = false
    }
  }, [tick])
  if (!v || gone === v.name + v.level) return null
  return (
    <section aria-label="Room on your drives" data-storage-notice className="mt-1.5 rounded-[12px] bg-surface px-3 py-2.5 text-[12px] shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="flex items-start gap-2">
        <HardDrive aria-hidden className="mt-px size-3.5 shrink-0 text-warn" />
        <p role="status" className="min-w-0 flex-1 leading-snug font-medium text-ink">{lineWords(v)}</p>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1">
        <Button size="sm" variant="secondary" className="justify-center" onClick={() => openSettingsAt('On this computer')}>Make room</Button>
        <Button size="sm" variant="ghost" className="justify-center" onClick={() => setGone(v.name + v.level)}>Not now</Button>
      </div>
    </section>
  )
}
