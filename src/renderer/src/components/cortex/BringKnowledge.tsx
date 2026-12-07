import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, ChevronLeft, CircleAlert, CircleCheck, FileText, Files, Flag, FolderInput, Hand, LibraryBig, Link2Off, Lock, Plus, Sparkles, Unlink } from 'lucide-react'
import type { CortexImportEvent, CortexImportPreview, CortexImportResult, DetectedVault } from '@shared/cortex-types'
import { ACCENT, api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, Spinner } from '../ui'
import { Logo } from '../Sidebar'
import * as F from './importFlow'

/**
 * "Bring your knowledge to Cortex": finds the Obsidian vaults on this computer, looks inside the chosen
 * one without touching it, copies it into Cortex with progress, and shows what was verified.
 * Every rule (which screen, what Enter and Esc do, the numbers) lives in ./importFlow.ts; this file draws it.
 */
export function BringKnowledge({ onClose, onOpenCortex, onOpenReview, initial }: { onClose(): void; onOpenCortex(): void; onOpenReview?(): void; /** Start in this state instead of scanning: for screenshots and tests of one screen. */ initial?: F.FlowState }) {
  const [s, dispatch] = useReducer(F.reduce, initial ?? F.initialFlow)
  const home = useStore((st) => st.env.home)
  const run = useStore((st) => st.run)
  const vaultPath = useStore((st) => st.settings.vaultPath)
  const [reportNote, setReportNote] = useState<string | null>(null)
  const [makingEmpty, setMakingEmpty] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  const vault = F.pickedVault(s)
  const preview = F.previewOf(s)
  const name = preview?.name || vault?.name || ''
  const destination = F.destinationOf(s, home)

  // ── what comes in from outside
  useEffect(() => {
    let live = true
    api.cortexImportDetect().then(
      (vaults) => live && dispatch({ type: 'detected', vaults }),
      () => live && dispatch({ type: 'detectFailed' }),
    )
    return () => {
      live = false
    }
  }, [])

  // The main side may speak before it hands back the run's id, so listening starts with the page.
  useEffect(() => api.onCortexImport((event: CortexImportEvent) => dispatch({ type: 'event', event })), [])

  // A read-only look at the chosen vault. On the first screen it waits a moment, so a click on
  // "See what is inside" right after arriving does not start it twice.
  const scan = F.needsScan(s)
  useEffect(() => {
    if (!scan || !s.picked) return
    const path = s.picked
    const t = setTimeout(
      () => {
        dispatch({ type: 'scanStart', path })
        api.cortexImportPreview(path).then(
          (p) => dispatch({ type: 'previewed', path, preview: p }),
          (e) => dispatch({ type: 'previewFailed', path, message: F.errorSentence(e, 'Cortex could not read that folder.') }),
        )
      },
      s.step === 'found' ? 250 : 0,
    )
    return () => clearTimeout(t)
  }, [scan, s.picked, s.step])

  // The copy ended: ask for the verified numbers.
  const finished = s.step === 'running' && s.event?.phase === 'done' && s.jobId
  useEffect(() => {
    if (!finished || !s.jobId) return
    const id = s.jobId
    let live = true
    api.cortexImportResult(id).then(
      (result) => live && dispatch(result ? { type: 'resulted', result } : { type: 'resultFailed' }),
      (e) => live && dispatch({ type: 'resultFailed', message: F.errorSentence(e, 'The copy finished, but Cortex could not read its verification. Run it again to be sure.') }),
    )
    return () => {
      live = false
    }
  }, [finished, s.jobId])

  // ── what the person does
  const start = async (): Promise<void> => {
    if (!s.picked) return
    dispatch({ type: 'starting' })
    try {
      const { id } = await api.cortexImportStart(s.picked, destination)
      dispatch({ type: 'started', id })
    } catch (e) {
      dispatch({ type: 'startFailed', message: F.errorSentence(e, 'The copy did not start.') })
    }
  }
  const chooseFolder = async (): Promise<void> => {
    const p = await api.pickFolder().catch(() => null)
    if (p) dispatch({ type: 'addFolder', vault: { path: p, name: F.lastPart(p) } })
  }
  const changeDestination = async (): Promise<void> => {
    const p = await api.pickFolder().catch(() => null)
    if (p) dispatch({ type: 'destination', path: F.joinPath(p, name || 'Vault') })
  }
  const cancel = (): void => {
    if (s.jobId) void api.cortexImportCancel(s.jobId).catch(() => undefined)
    dispatch({ type: 'cancelling' })
  }
  const tryAgain = (): void => {
    dispatch({ type: 'retry' })
    // A copy that failed or was stopped starts again at once; a failed look just looks again.
    if (s.returnTo === 'preview') void start()
  }
  const startEmpty = async (): Promise<void> => {
    setMakingEmpty(true)
    // A library is made quietly, as the first-run screen does, unless one is already chosen.
    if (!vaultPath) await run(api.createVault())
    setMakingEmpty(false)
    onOpenCortex()
  }
  const openReport = async (r: CortexImportResult): Promise<void> => {
    setReportNote(null)
    try {
      await api.openPath(r.reportPath)
    } catch {
      setReportNote(`The report could not be opened. It is at ${r.reportPath}`)
    }
  }
  const act = (a: F.EnterAction): void => {
    if (a === 'review') dispatch({ type: 'review' })
    else if (a === 'start') void start()
    else if (a === 'open') onOpenCortex()
    else if (a === 'retry') tryAgain()
    else if (a === 'choose') void chooseFolder()
  }

  // ── keyboard: Enter does what the primary button does, Esc goes back or closes
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      if (document.documentElement.dataset.modal) return
      if (e.key === 'Escape') {
        const a = F.escapeAction(s)
        if (a === 'none') return
        e.preventDefault()
        if (a === 'back') dispatch({ type: 'back' })
        else onClose()
      } else if (e.key === 'Enter') {
        // A focused button or field handles Enter itself; the vault cards do not, so Enter on one continues.
        const t = e.target as HTMLElement | null
        if (t?.closest('button:not([role=radio]), a, input, textarea, select, [contenteditable=true]')) return
        const a = F.enterAction(s)
        if (a === 'none') return
        e.preventDefault()
        act(a)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // A new screen starts at its top, so Tab begins at its first control.
  useEffect(() => {
    root.current?.focus({ preventScroll: true })
  }, [s.step])

  const wide = s.step !== 'scan' && s.step !== 'found' && s.step !== 'none'
  return (
    <div ref={root} tabIndex={-1} className="h-full overflow-y-auto bg-window outline-none">
      <div className="mx-auto flex flex-col items-center pt-[72px] pb-14">
        <Header />
        <div key={s.step} className={cn('mt-7 flex max-w-[92vw] animate-rise flex-col items-center', wide ? 'w-[600px]' : 'w-[560px]')}>
          {s.step === 'scan' && <Scanning />}
          {s.step === 'none' && <NoneFound onChoose={() => void chooseFolder()} onEmpty={() => void startEmpty()} busy={makingEmpty} />}
          {s.step === 'found' && (
            <Found
              vaults={F.allVaults(s)}
              detected={s.vaults?.length ?? 0}
              extra={s.extra}
              picked={s.picked}
              preview={preview}
              scanning={F.isScanning(s)}
              scanned={!!preview || s.scanFailed.includes(F.pathKey(s.picked || ''))}
              onPick={(path) => dispatch({ type: 'pick', path })}
              onChoose={() => void chooseFolder()}
              onNext={() => dispatch({ type: 'review' })}
              onEmpty={() => void startEmpty()}
              busy={makingEmpty}
            />
          )}
          {s.step === 'preview' && (
            <Preview name={name} preview={preview} destination={destination} starting={s.starting} onBack={() => dispatch({ type: 'back' })} onStart={() => void start()} onChange={() => void changeDestination()} onClose={onClose} />
          )}
          {s.step === 'running' && <Progress name={name} source={vault?.path || ''} preview={preview} ev={s.event} pct={s.pct} seen={s.seen} onCancel={cancel} onBackground={onClose} />}
          {s.step === 'done' && s.result && (
            <Done result={s.result} source={vault?.path || name} reportNote={reportNote} onOpen={onOpenCortex} onReport={() => void openReport(s.result!)} onReview={onOpenReview} />
          )}
          {s.step === 'error' && <Failed returnTo={s.returnTo} message={s.error || ''} onRetry={tryAgain} onBack={() => dispatch({ type: 'back' })} />}
          {s.step === 'cancelled' && <Stopped onAgain={tryAgain} onClose={onClose} />}
        </div>
      </div>
    </div>
  )
}

// ───────────── the parts every screen shares ─────────────

function Header() {
  return (
    <div className="flex items-center gap-3">
      <Logo size={26} />
      <div className="flex items-center gap-1.5" aria-hidden>
        {[1, 2, 3].map((i) => (
          <span key={i} className={cn('h-[3px] rounded-full', i <= 2 ? 'w-5 bg-ink' : 'w-1.5 bg-line-2')} />
        ))}
      </div>
    </div>
  )
}

function Reassure({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn('flex items-center gap-1.5 text-[12px] text-ink-3', className)}>
      <Lock className="size-3 shrink-0" />
      {children}
    </p>
  )
}

function Skeleton({ className, width }: { className?: string; width?: number }) {
  return <div className={cn('animate-pulse-soft rounded-[6px] bg-surface-2', className)} style={width ? { width } : undefined} />
}

// ───────────── 1. found ─────────────

/** "Looking for Obsidian vaults…": the first screen's card, with the page's own title above it. */
function Scanning() {
  return (
    <>
      <Title>Bring your knowledge to Cortex</Title>
      <p className="mt-3 max-w-[470px] text-center text-[14px] leading-relaxed text-ink-2">{F.COPY_PROMISE}</p>
      <div role="status" className="mt-7 flex h-[132px] w-full items-center justify-center gap-2.5 rounded-[18px] bg-surface text-[13px] text-ink-2 shadow-float">
        <Spinner className="size-4" />
        Looking for Obsidian vaults…
      </div>
    </>
  )
}

function Title({ children }: { children: ReactNode }) {
  return <h1 className="text-[26px] font-semibold tracking-[-0.025em]">{children}</h1>
}

/** The app's empty state: nothing found, so choose a folder or start empty. */
function NoneFound({ onChoose, onEmpty, busy }: { onChoose(): void; onEmpty(): void; busy: boolean }) {
  return (
    <div className="flex flex-col items-center px-10 pt-6 text-center">
      <LibraryBig className="size-7 text-ink-4" strokeWidth={1.4} />
      <div className="mt-3 text-[15px] font-semibold">No Obsidian vault found</div>
      <p className="mt-1.5 max-w-[420px] text-[13px] leading-relaxed text-ink-2">Ensemble looked where Obsidian keeps its list of vaults and found none. If your notes are in a folder, choose it and Cortex will look inside.</p>
      <div className="mt-5 flex items-center gap-2">
        <Button variant="primary" onClick={onChoose}>
          Choose a folder
        </Button>
        <Button disabled={busy} onClick={onEmpty}>
          {busy && <Spinner />}
          Start empty
        </Button>
      </div>
      <Reassure className="mt-5">Cortex only reads the original and does not upload your vault.</Reassure>
    </div>
  )
}

const NEXT: [string, string][] = [
  ['Copy', 'Notes, pictures and files go into your Cortex library.'],
  ['Check', 'Every file is compared with the original, byte for byte.'],
  ['Index', 'Prepares the notes for Cortex search.'],
]

function Found(p: {
  vaults: DetectedVault[]
  /** How many of them Obsidian listed (the rest is a folder chosen by hand). */
  detected: number
  extra: DetectedVault | null
  picked: string | null
  preview: CortexImportPreview | null
  scanning: boolean
  /** The look at the chosen vault has ended (it either gave numbers or failed), so a skeleton is no longer honest. */
  scanned: boolean
  onPick(path: string): void
  onChoose(): void
  onNext(): void
  onEmpty(): void
  busy: boolean
}) {
  const group = useRef<HTMLDivElement>(null)
  // Arrow keys move the choice between cards, like radio buttons.
  const onKeyDown = (e: React.KeyboardEvent): void => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!step || p.vaults.length < 2) return
    e.preventDefault()
    const at = Math.max(0, p.vaults.findIndex((v) => p.picked && F.samePath(v.path, p.picked)))
    const next = (at + step + p.vaults.length) % p.vaults.length
    p.onPick(p.vaults[next].path)
    requestAnimationFrame(() => group.current?.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus())
  }
  return (
    <>
      <Title>Bring your knowledge to Cortex</Title>
      <p className="mt-3 max-w-[470px] text-center text-[14px] leading-relaxed text-ink-2">{F.foundLead(p.detected)}</p>
      <div className="mt-7 w-full space-y-2.5">
        <div ref={group} role="radiogroup" aria-label="Obsidian vaults" onKeyDown={onKeyDown} className="space-y-2.5">
          {p.vaults.map((v) => {
            const on = !!p.picked && F.samePath(v.path, p.picked)
            return <VaultCard key={v.path} vault={v} on={on} manual={!!p.extra && F.samePath(v.path, p.extra.path)} preview={on ? p.preview : null} loading={on && !p.scanned} onPick={() => p.onPick(v.path)} />
          })}
        </div>
        <button onClick={p.onChoose} className="no-drag flex h-9 w-full items-center justify-center gap-2 rounded-[10px] text-[12.5px] font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink">
          <Plus className="size-3.5" />
          Look in another folder
        </button>
      </div>
      <div className="mt-3 w-full px-1 py-1 text-[12.5px] text-ink-2">
        <div className="mb-2 text-[11px] font-medium text-ink-3">What happens next</div>
        <div className="grid grid-cols-3 gap-4">
          {NEXT.map(([t, d], i) => (
            <div key={t}>
              <div className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                <span className="tabular flex size-[18px] items-center justify-center rounded-full bg-active text-[10.5px] text-ink-2">{i + 1}</span>
                {t}
              </div>
              <div className="mt-1 text-[12.5px] leading-snug text-ink-2">{d}</div>
            </div>
          ))}
        </div>
      </div>
      <Button variant="primary" size="lg" className="mt-5 w-[260px]" disabled={!p.picked} onClick={p.onNext}>
        See what is inside <ArrowRight className="size-3.5" />
      </Button>
      <Reassure className="mt-3">Cortex only reads the original and does not upload your vault.</Reassure>
      <div className="mt-9 flex w-full items-center gap-3 rounded-[14px] bg-surface/60 px-4 py-3 shadow-[inset_0_0_0_1px_var(--line)]">
        <Sparkles className="size-4 shrink-0 text-ink-3" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold">No Obsidian?</div>
          <div className="text-[12px] leading-snug text-ink-3">Start with an empty library. You can bring notes in later from Cortex.</div>
        </div>
        <Button size="sm" disabled={p.busy} onClick={p.onEmpty}>
          {p.busy && <Spinner />}
          Start empty
        </Button>
      </div>
    </>
  )
}

function Tick({ on }: { on: boolean }) {
  return (
    <span className={cn('flex size-[17px] shrink-0 items-center justify-center rounded-[5px] border transition-colors', on ? 'border-ink bg-ink text-inverse' : 'border-ink-4')}>
      {on && <Check className="size-3" strokeWidth={3} />}
    </span>
  )
}

function Pill({ k, v }: { k: string; v: string }) {
  return (
    <span className="flex h-6 max-w-full items-center gap-1.5 rounded-full bg-surface-2 px-2.5 text-[11.5px] shadow-[inset_0_0_0_1px_var(--line)]">
      <span className="text-ink-3">{k}</span>
      <span className="truncate text-ink-2">{v}</span>
    </span>
  )
}

function VaultCard({ vault, on, manual, preview, loading, onPick }: { vault: DetectedVault; on: boolean; manual: boolean; preview: CortexImportPreview | null; loading: boolean; onPick(): void }) {
  const kind = [manual ? 'Folder you chose' : 'Obsidian vault', vault.open ? 'open now' : F.openedLabel(vault.lastOpened)].filter(Boolean).join(' · ')
  return (
    <button
      role="radio"
      aria-checked={on}
      tabIndex={on ? 0 : -1}
      onClick={onPick}
      className={cn('no-drag block w-full rounded-[18px] p-4 text-left transition-[background,box-shadow] duration-150', on ? 'bg-surface shadow-float' : 'bg-surface/60 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-surface')}
    >
      <span className="flex items-center gap-3">
        <Tick on={on} />
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-surface-2 text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
          <LibraryBig className="size-5" strokeWidth={1.7} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 truncate text-[14px] font-semibold">{vault.name}</span>
            <span className="shrink-0 text-[11.5px] text-ink-3">{kind}</span>
          </span>
          <span className="block truncate font-mono text-[11.5px] text-ink-3" title={vault.path}>
            {vault.path}
          </span>
        </span>
      </span>
      {on && (preview || loading) && (
        <span className="mt-3.5 flex min-h-6 flex-wrap gap-1.5 animate-fade-in">
          {preview ? F.previewPills(preview).map((x) => <Pill key={x.k} k={x.k} v={x.v} />) : [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-6 w-[92px] rounded-full" />)}
        </span>
      )}
    </button>
  )
}

// ───────────── 2. preview ─────────────

const ATTENTION_ICON: Record<F.AttentionKind, typeof Link2Off> = { unresolved: Link2Off, orphans: Unlink, large: FileText, bases: Files, other: CircleAlert }

function Preview(p: { name: string; preview: CortexImportPreview | null; destination: string; starting: boolean; onBack(): void; onStart(): void; onChange(): void; onClose(): void }) {
  const pv = p.preview
  const empty = !!pv && F.isEmptyVault(pv)
  return (
    <>
      <button onClick={p.onBack} className="no-drag flex items-center gap-1 self-start rounded-[6px] text-[12.5px] text-ink-3 transition-colors hover:text-ink">
        <ChevronLeft className="size-3.5" />
        Back
      </button>
      <h1 className="mt-3 w-full text-[24px] font-semibold tracking-[-0.022em]">What is inside {p.name}</h1>
      <p className="mt-1.5 w-full text-[13.5px] text-ink-2">{pv ? `Looked through in ${F.tookLabel(pv.scannedMs)}. Nothing was copied yet.` : 'Looking through it now. Nothing is copied.'}</p>
      <div className="mt-5 w-full rounded-[18px] bg-surface p-5 shadow-float">
        {pv ? (
          <div className="animate-fade-in">
            <div className="flex divide-x divide-line">
              {F.previewTiles(pv).map((t) => (
                <div key={t.label} className="px-4 first:pl-0 last:pr-0">
                  <div className="tabular text-[22px] leading-none font-semibold tracking-[-0.02em]">{t.big}</div>
                  <div className="mt-1.5 text-[11.5px] text-ink-3">{t.label}</div>
                </div>
              ))}
            </div>
            {empty ? (
              <Row icon={CircleAlert} title="There is nothing to bring in" detail="Cortex looks for Markdown notes (.md) and the pictures and files next to them, and found none here. Go back and choose another folder." className="mt-5" />
            ) : (
              <>
                <div className="mt-5 text-[11px] font-medium text-ink-3">{pv.attention.length ? 'Worth a look, and none of it blocks the transfer' : 'Nothing in this vault needs a decision first'}</div>
                {pv.attention.length > 0 && (
                  <div className="mt-1 divide-y divide-line">
                    {pv.attention.map((a, i) => (
                      <Row key={`${a.kind}${i}`} icon={ATTENTION_ICON[a.kind]} title={a.title} detail={a.detail} verdict={F.ATTENTION_VERDICT[a.kind]} />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div aria-busy="true" role="status" aria-label="Looking through the vault">
            <div className="flex divide-x divide-line">
              {[72, 56, 84, 76].map((w, i) => (
                <div key={i} className="px-4 first:pl-0 last:pr-0">
                  <Skeleton className="h-[22px]" width={w} />
                  <div className="mt-1.5 flex h-[17px] items-center">
                    <Skeleton className="h-[10px]" width={Math.round(w * 0.8)} />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-5 text-[11px] font-medium text-ink-3">Worth a look, and none of it blocks the transfer</div>
            <div className="mt-1 divide-y divide-line">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex gap-3 px-1 py-3">
                  <Skeleton className="mt-px size-[17px] shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1">
                    <Skeleton className="h-[15px] w-3/5" />
                    <Skeleton className="mt-2 h-[13px] w-4/5" />
                    {i === 0 && <Skeleton className="mt-1.5 h-[13px] w-2/5" />}
                  </div>
                  <Skeleton className="h-[13px] w-12 shrink-0" />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="mt-4 flex w-full items-center gap-2 text-[12.5px] text-ink-2">
        <FolderInput className="size-4 shrink-0 text-ink-3" />
        <span className="shrink-0">Copy to</span>
        <span className="min-w-0 truncate font-mono text-[12px]" title={F.shownPath(p.destination)}>
          {F.shownPath(p.destination)}
        </span>
        <span className="flex-1" />
        <button onClick={p.onChange} className="no-drag shrink-0 rounded-[6px] text-ink-3 transition-colors hover:text-ink">
          Change
        </button>
      </div>
      <div className="mt-5 flex w-full items-center gap-2">
        <Button variant="primary" size="lg" className="w-[220px]" disabled={!pv || empty || p.starting} onClick={p.onStart}>
          {p.starting ? <Spinner className="text-inverse" /> : null}
          Bring it in <ArrowRight className="size-3.5" />
        </Button>
        <Button variant="ghost" size="lg" onClick={p.onClose}>
          Not now
        </Button>
        <span className="flex-1" />
        <Reassure>Read only</Reassure>
      </div>
    </>
  )
}

/** A line in the "worth a look" list, or the one that says there is nothing to bring in. */
function Row({ icon: Icon, title, detail, verdict, className }: { icon: typeof Link2Off; title: string; detail: string; verdict?: string; className?: string }) {
  return (
    <div className={cn('flex gap-3 px-1 py-3', className)}>
      <Icon className="mt-px size-[17px] shrink-0 text-warn" />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium">{title}</div>
        <div className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{detail}</div>
      </div>
      {verdict && <span className="shrink-0 pt-px text-[12px] text-ink-3">{verdict}</span>}
    </div>
  )
}

// ───────────── 3. progress ─────────────

function Progress(p: { name: string; source: string; preview: CortexImportPreview | null; ev: CortexImportEvent | null; pct: number; seen: F.SeenFile[]; onCancel(): void; onBackground(): void }) {
  const steps = F.phaseSteps(p.ev)
  return (
    <>
      <h1 className="text-[24px] font-semibold tracking-[-0.022em]">Bringing in {p.name}</h1>
      <p className="mt-1.5 text-[13.5px] text-ink-2">{F.progressLead(p.ev)}</p>
      <div className="mt-6 w-full rounded-[18px] bg-surface p-5 shadow-float">
        <div className="flex items-end justify-between">
          <div className="tabular text-[34px] leading-none font-semibold tracking-[-0.03em]">
            {p.pct}
            <span className="text-[18px] text-ink-3">%</span>
          </div>
          <div className="tabular text-[12.5px] text-ink-3">{F.countLabel(p.ev)}</div>
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-active" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.pct}>
          <div className="h-full rounded-full bg-ink transition-[width] duration-300" style={{ width: `${p.pct}%` }} />
        </div>
        <ArrivingGraph seen={p.seen} progress={F.copyProgress(p.ev)} />
        <div className="mt-3 divide-y divide-line" aria-live="polite">
          {steps.map((st) => {
            const detail = F.stepDetail(st.key, st.state, p.ev, p.preview)
            return (
              <div key={st.key} className="flex items-start gap-2.5 py-1.5" aria-current={st.state === 'now' ? 'step' : undefined}>
                {st.state === 'done' ? (
                  <CircleCheck className="mt-px size-4 shrink-0 text-ok" />
                ) : st.state === 'now' ? (
                  <span className="mt-[3px] size-3.5 shrink-0 animate-spin rounded-full border-2 border-ink border-r-transparent" />
                ) : (
                  <span className="mt-[3px] size-3.5 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_var(--ink-4)]" />
                )}
                <div className="min-w-0 flex-1">
                  <div className={cn('text-[13px]', st.state === 'todo' ? 'text-ink-3' : 'font-medium')}>{st.state === 'done' ? F.STEP_TITLE[st.key].done : F.STEP_TITLE[st.key].now}</div>
                  {detail && (
                    <div className="truncate font-mono text-[11.5px] text-ink-3" title={detail}>
                      {detail}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <Reassure className="mt-4">
        {p.name}
        {p.source ? ` at ${p.source}` : ''} is only being read. None of its files are touched.
      </Reassure>
      <div className="mt-3 flex gap-2">
        <Button variant="soft" onClick={p.onBackground}>
          Keep going in the background
        </Button>
        <Button variant="ghost" onClick={p.onCancel}>
          Cancel
        </Button>
      </div>
    </>
  )
}

/** The notes that have arrived so far, as a small graph. Colour is the folder; the ring marks the newest. */
function ArrivingGraph({ seen, progress }: { seen: F.SeenFile[]; progress: number }) {
  const frame = useMemo(() => F.graphFrame(F.graphDots(seen), progress), [seen, progress])
  const lines = useMemo(() => frame.edges.map(([a, b]) => `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`).join(''), [frame])
  const fill = (a: F.FolderAccent): string => ACCENT[a].to
  return (
    <div className="relative mt-4 h-[250px] w-full overflow-hidden rounded-[14px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="map-grid absolute inset-0" style={{ backgroundSize: '22px 22px' }} />
      <svg viewBox={`0 0 ${F.GRAPH_W} ${F.GRAPH_H}`} className="absolute inset-0 size-full" role="img" aria-label={`${frame.arrived.length.toLocaleString()} notes arrived so far, coloured by folder`}>
        <path d={lines} fill="none" strokeWidth="1" style={{ stroke: 'var(--ink)', strokeOpacity: 0.16 }} />
        {frame.arrived.map((d) => (
          <circle key={d.file} cx={d.x} cy={d.y} r={d.r} fill={fill(d.accent)} className="animate-fade-in" />
        ))}
        {frame.newest && <circle cx={frame.newest.x} cy={frame.newest.y} r={frame.newest.r + 6} fill="none" stroke={fill(frame.newest.accent)} strokeWidth="1.5" opacity="0.7" />}
      </svg>
      <span className="absolute bottom-2.5 left-3 text-[11.5px] text-ink-3">Your notes arriving as a graph. Colour is the folder they came from.</span>
    </div>
  )
}

// ───────────── 4. done ─────────────

function Done({ result, source, reportNote, onOpen, onReport, onReview }: { result: CortexImportResult; source: string; reportNote: string | null; onOpen(): void; onReport(): void; onReview?(): void }) {
  const rows = F.doneRows(result, source)
  const ok = F.allVerified(rows)
  const review = F.reviewLine(result.review)
  return (
    <>
      <span className={cn('flex size-11 items-center justify-center rounded-full', ok ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn')}>{ok ? <Check className="size-6" strokeWidth={2.4} /> : <CircleAlert className="size-6" />}</span>
      <h1 className="mt-4 text-[26px] font-semibold tracking-[-0.025em]">{ok ? 'Everything is in Cortex' : 'Your notes are in Cortex, with something to check'}</h1>
      <p className="mt-2 text-center text-[14px] text-ink-2">
        Took {F.tookLabel(result.elapsedMs)}. {ok ? 'Every file was checked after copying.' : 'Read the amber lines below before you rely on the copy.'}
      </p>
      <div className="mt-6 w-full rounded-[18px] bg-surface px-5 py-2 shadow-float">
        <div className="divide-y divide-line">
          {rows.map((r) => (
            <div key={r.title} className="flex gap-3 py-2.5">
              {r.ok ? <CircleCheck className="mt-px size-[17px] shrink-0 text-ok" /> : <CircleAlert className="mt-px size-[17px] shrink-0 text-warn" />}
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium">{r.title}</div>
                <div className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{r.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
      {review && (
        <div className="mt-4 flex w-full items-center gap-2.5 rounded-[12px] bg-warn-soft px-3.5 py-2.5 text-[12.5px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
          <Flag className="size-4 shrink-0 text-warn" />
          <span className="flex-1">{review}</span>
          {onReview && (
            <button onClick={onReview} className="no-drag shrink-0 rounded-[6px] font-medium hover:underline">
              Open review
            </button>
          )}
        </div>
      )}
      <div className="mt-5 flex gap-2">
        <Button variant="primary" size="lg" className="w-[200px]" onClick={onOpen}>
          Open Cortex <ArrowRight className="size-3.5" />
        </Button>
        <Button size="lg" onClick={onReport}>
          See the full report
        </Button>
      </div>
      {reportNote && <p className="selectable mt-3 max-w-full text-center text-[12px] break-all text-bad">{reportNote}</p>}
      <p className="mt-3 text-[12px] text-ink-3">Obsidian keeps working on the original. Cortex does not change it.</p>
    </>
  )
}

// ───────────── when it goes wrong, or is stopped ─────────────

function Failed({ returnTo, message, onRetry, onBack }: { returnTo: 'found' | 'preview'; message: string; onRetry(): void; onBack(): void }) {
  return (
    <>
      <span className="flex size-11 items-center justify-center rounded-full bg-bad-soft text-bad">
        <CircleAlert className="size-5" />
      </span>
      <h1 className="mt-4 text-[24px] font-semibold tracking-[-0.022em]">{returnTo === 'found' ? 'Cortex could not look inside' : 'The copy did not finish'}</h1>
      <div role="alert" className="selectable mt-4 w-full rounded-[12px] bg-bad-soft px-3.5 py-3 text-[13px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--bad)_25%,transparent)]">
        {message}
      </div>
      <Reassure className="mt-3">Nothing in your original vault was changed.</Reassure>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" size="lg" onClick={onRetry}>
          Try again
        </Button>
        <Button variant="ghost" size="lg" onClick={onBack}>
          Back
        </Button>
      </div>
    </>
  )
}

function Stopped({ onAgain, onClose }: { onAgain(): void; onClose(): void }) {
  return (
    <div className="flex flex-col items-center px-10 pt-4 text-center">
      <Hand className="size-7 text-ink-4" strokeWidth={1.4} />
      <div className="mt-3 text-[15px] font-semibold">Copy stopped</div>
      <p className="mt-1.5 max-w-[420px] text-[13px] leading-relaxed text-ink-2">You stopped it. Nothing in your original vault was changed.</p>
      <div className="mt-5 flex items-center gap-2">
        <Button variant="primary" onClick={onAgain}>
          Start again
        </Button>
        <Button onClick={onClose}>Close</Button>
      </div>
    </div>
  )
}
