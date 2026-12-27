import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Command } from 'cmdk'
import { KeptFolders } from './safe/KeptFolders'
import { AppWindow, Files, History, Zap, ChevronLeft, ChevronRight } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { ArrowUpFromLine, Activity, BookOpen, Clapperboard, MoonStar, Bot, Globe, ShieldCheck, SlidersHorizontal, Plug, LibraryBig, Radio, Timer, Check, ChevronDown, ChevronUp, CircleAlert, Download, FolderInput, Images, Info, Keyboard, LayoutGrid, MessageCircleQuestion, MessageSquare, Moon, MousePointerClick, PanelRight, Pin, PinOff, Repeat, Search, Settings2, ShieldQuestion, Square, SquarePen, Sun, Target, UserPlus, Users, Waypoints, X, GitBranch } from 'lucide-react'
import type { GoalCheck, ModelRecord, PermissionLevel, SearchHit, Settings, VaultInfo } from '@shared/types'
import { ROUND_PRESETS } from '@shared/auto'
import { TASK_LIMITS, limitsOf, type TaskLimits } from '@shared/runaway'
import { isBusy, leadOf, useStore } from '@/store'
import { useWhile } from '@/lib/while'
import { prettyModel, api, baseName, cn, PERMISSIONS, relative, tildify } from '@/lib/util'
import { openAway } from './away/state'
import { WishSwitch } from './wishes/WishSwitch'
import { openWork } from './live/open'
import { useStage } from './stage/state'
import { goNeedsMe, goStep } from '@/lib/goto'
import { stopEverything } from '@/lib/stop-all'
import { friendlyError } from '@/lib/friendlyError'
import { chime } from '@/lib/chime'
import { Button, Kbd, Modal, Row, Segmented, Tip, Toggle, inputClass } from './ui'
import { StoragePanel } from './settings/Storage'
import { AccountsList } from './settings/Accounts'
import { findSettings } from './settings/find'
import { settingOf } from './settings/list'
import { openSetting, openSettingsAt } from './settings/at'
import { SETTINGS_PAGES, type SettingsPage, type SettingsSpot } from './settings/pages'
import { ConnectorsPanel } from './ConnectorsDialog'
import { UsageView } from './UsageView'
import { Cost } from './usage/Cost'
import { CopiesPanel, copiesLine, useCopies } from './settings/WorkCopies'
import { CLEAN_DAYS, cleanDays } from '@shared/work-copies'
import { YourBrowserCard } from './YourBrowser'
import { Orb } from './Orb'
import { CortexConnectRows } from './CortexConnect'
import { VOICE_LANGUAGES } from './chat/composer/voice-commands'
import { chooseModel, VOICE_MODEL_KEY } from './chat/composer/voice'
import { Logo } from './Sidebar'
import { SettingsShell, type SettingsPageInfo } from './settings/SettingsShell'
import { OnlineMedia, SoundFiles, VideoProfiles } from './settings/MediaReview'
import { PlacementPreview } from './settings/PlacementPreview'
import { UpdateRowControls, useUpdateHint, useUpdateWord } from './UpdateUI'
import { Picker } from './Accounts'
import { seedComposer } from './chat/Composer'
import { openSide } from './side/thread'
import { backInTime } from './time/state'
import { plain } from './auto/plain'
import { UltraGlyph } from './ultra/Ultra'
import { RemoteSection } from './remote/RemoteSection'
import { OperatorSettings } from './operator/OperatorSettings'
import { AboutLicences } from './operator/Licences'

/** Which folder of notes the team treats as its library. */
/** Restarts into the demo team. The restart stops whatever the team is doing, so it asks first while anyone works. */
function tryDemo(): void {
  const s = useStore.getState()
  const working = Object.values(s.agents).filter((st) => isBusy(st)).length
  if (!working) {
    void api.switchDemo(true)
    return
  }
  s.setModal({
    kind: 'confirm',
    title: 'Restart into the demo team?',
    body: `${working} ${working === 1 ? 'agent is' : 'agents are'} working. Restarting stops them; you can pick the work up again when you come back.`,
    action: 'Restart',
    run: () => void api.switchDemo(true),
  })
}

function VaultPicker() {
  const vault = useStore((s) => s.vault)
  const path = useStore((s) => s.settings.vaultPath)
  const home = useStore((s) => s.env.home)
  const run = useStore((s) => s.run)
  const [found, setFound] = useState<VaultInfo[]>([])
  useEffect(() => {
    void api.vaultList().then(setFound, () => undefined)
  }, [path])
  const options = [
    ...found.map((v) => ({ value: v.path, label: v.name, hint: tildify(v.path, home) })),
    { value: '__pick', label: 'Choose a folder…', hint: 'Any folder of Markdown notes works' },
    { value: '__new', label: 'Make a folder of notes for Ensemble', hint: 'A new folder in Documents that Obsidian can open' },
    ...(path ? [{ value: '__none', label: 'No folder', hint: 'The team keeps only its own notebook' }] : []),
  ]
  const choose = async (v: string): Promise<void> => {
    if (v === '__none') await run(api.updateSettings({ vaultPath: null }))
    else if (v === '__new') await run(api.createVault())
    else if (v === '__pick') {
      const picked = await api.pickFolder()
      if (picked) await run(api.updateSettings({ vaultPath: picked }))
    } else await run(api.updateSettings({ vaultPath: v }))
  }
  return <Picker value={vault?.path || null} options={options} width={300} placeholder={path ? 'Folder not found' : 'None'} onChange={(v) => void choose(v)} />
}

/** What the team has learned about which models are good enough, with a way to start over. */
function LearnedRow() {
  const open = useStore((s) => s.modal?.kind === 'settings')
  const run = useStore((s) => s.run)
  const [list, setList] = useState<ModelRecord[]>([])
  const [timed, setTimed] = useState(0)
  const [ways, setWays] = useState<{ id: string; text: string }[]>([])
  useEffect(() => {
    if (open) void api.tuned().then(setWays, () => undefined)
    if (open) void api.learning().then(setList, () => undefined)
    if (open) void api.paceKnown().then(setTimed, () => undefined)
  }, [open])
  const rows = list.filter((r) => r.done + r.failed + r.enough + r.weak + r.more > 0)
  return (
    <div className="py-3">
      <div className="flex items-baseline gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium">What it has learned</div>
          <div className="mt-0.5 text-[12px] leading-snug text-ink-3">After each task, whoever handed it out says whether the model was right for it. A model that keeps falling short stops getting that work; one that is always more than enough is swapped for a cheaper one. Whether several agents or a checker pay is measured in each job, kind by kind. How long work takes is kept too, as numbers and never its words, so a new request can say how long it will take{timed ? ` (${timed} ${timed === 1 ? 'job' : 'jobs'} so far)` : ''}.</div>
        </div>
        {(rows.length > 0 || timed > 0 || ways.length > 0) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void run(api.resetLearning()).then(() => { setList([]); setTimed(0); setWays([]) })}
          >
            Start over
          </Button>
        )}
      </div>
      {ways.length > 0 && (
        <ul data-tuned aria-label="How it works for you now" className="mt-2.5 divide-y divide-line rounded-[11px] px-3 shadow-[inset_0_0_0_1px_var(--line)]">
          {ways.map((w) => (
            <li key={w.id} className="flex items-center gap-3 py-2 text-[12.5px] leading-snug">
              <span className="min-w-0 flex-1 text-ink-2">{w.text}</span>
              <Button size="sm" variant="ghost" aria-label={`Forget this: ${w.text}`} onClick={() => void run(api.forgetTuned(w.id)).then(() => setWays((l) => l.filter((x) => x.id !== w.id)))}>
                Forget this
              </Button>
            </li>
          ))}
        </ul>
      )}
      {rows.length ? (
        <div className="mt-2.5 divide-y divide-line rounded-[11px] px-3 shadow-[inset_0_0_0_1px_var(--line)]">
          {rows.map((r) => {
            const votes = r.enough + r.weak + r.more
            return (
              <div key={r.family} className="flex items-center gap-3 py-2 text-[12.5px]">
                <span className="w-16 shrink-0 font-medium">{r.family}</span>
                <span className="tabular min-w-0 flex-1 text-ink-3">
                  finished {r.done} of {r.done + r.failed}
                  {votes ? ` · ${r.enough} right, ${r.weak} too weak, ${r.more} more than needed` : ''}
                  {Object.entries(r.kinds || {}).length > 0 && (
                    <span className="mt-0.5 block text-[11px] text-ink-4">
                      {Object.entries(r.kinds || {})
                        .map(([k, v]) => `${k}: ${v.enough} right${v.weak ? `, ${v.weak} too weak` : ''}${v.more ? `, ${v.more} more than needed` : ''}`)
                        .join(' · ')}
                    </span>
                  )}
                </span>
                {votes > 0 && (
                  <span className="flex h-[5px] w-16 shrink-0 overflow-hidden rounded-full bg-line">
                    <span className="h-full bg-ok" style={{ width: `${(r.enough / votes) * 100}%` }} />
                    <span className="h-full bg-bad" style={{ width: `${(r.weak / votes) * 100}%` }} />
                    <span className="h-full bg-warn" style={{ width: `${(r.more / votes) * 100}%` }} />
                  </span>
                )}
              </div>
            )
          })}
        </div>
      ) : ways.length ? null : (
        <div className="mt-2 text-[12px] text-ink-4">Nothing yet. It fills in as the team finishes tasks.</div>
      )}
    </div>
  )
}

/** The sites the team's browser holds sign-ins for, each with a way to sign out of it. */
function SignedInSites() {
  const open = useStore((s) => s.modal?.kind === 'settings')
  const run = useStore((s) => s.run)
  const [sites, setSites] = useState<{ site: string; cookies: number }[] | null>(null)
  const [all, setAll] = useState(false)
  useEffect(() => {
    if (open) void api.browserSites().then(setSites, () => setSites([]))
  }, [open])
  if (!sites) return null
  const shown = all ? sites : sites.slice(0, 8)
  return (
    <div className="border-t border-line py-3">
      <div className="text-[13px] font-medium">Sites the team is signed in to</div>
      <div className="mt-0.5 text-[12px] leading-snug text-ink-3">
        Every teammate's browser shares these sign-ins. Sign in ahead of time under Live, Screens, or when an agent asks. Forgetting a site signs the team out of it.
      </div>
      {sites.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {shown.map((s) => (
            <span key={s.site} className="flex h-7 items-center gap-1.5 rounded-full bg-surface-2 pr-1 pl-3 text-[12px] shadow-[inset_0_0_0_1px_var(--line)]">
              {s.site}
              <button
                aria-label={`Forget ${s.site}`}
                title="Sign the team out of this site"
                onClick={() => void run(api.browserForget(s.site)).then(() => setSites((l) => (l || []).filter((x) => x.site !== s.site)))}
                className="flex size-5 items-center justify-center rounded-full text-ink-3 hover:bg-active hover:text-ink"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          {sites.length > 8 && (
            <button onClick={() => setAll((a) => !a)} className="h-7 px-2 text-[12px] font-medium text-ink-3 hover:text-ink">
              {all ? 'Fewer' : `${sites.length - 8} more`}
            </button>
          )}
        </div>
      ) : (
        <div className="mt-2 text-[12px] text-ink-4">None yet.</div>
      )}
    </div>
  )
}

// ───────────── finding a setting ─────────────

const slug = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** What was typed in the settings search and what it means (settings/find.ts). Nothing typed shows everything. */
interface Looked {
  q: string
  count: number
  /** This setting was found, by the name its row has. */
  has(label: string): boolean
  /** Where a page or a part of one comes among what was found: the best first. */
  order(name: string): number
}
const EVERYTHING: Looked = { q: '', count: 0, has: () => true, order: () => 0 }
const FindCtx = createContext<Looked>(EVERYTHING)
/** The page that is drawn around this. */
const PageCtx = createContext('')
/** The page's "More" is wanted open, because what was asked for is in there. */
const UnfoldCtx = createContext<SettingsSpot | null>(null)

function lookFor(q: string): Looked {
  if (!q) return EVERYTHING
  const found = findSettings(q)
  const names = new Set(found.flatMap(({ setting }) => [setting.label, ...(setting.also || [])]))
  const places = [...new Set(found.flatMap(({ setting }) => [setting.page, setting.part]))]
  return { q, count: found.length, has: (label) => names.has(label), order: (name) => Math.max(0, places.indexOf(name)) }
}

/**
 * After the rows are drawn: rows of other files that only carry their setting's name step aside when it was not found,
 * and what goes with a row (a licence's text) stays with it. Says which of those that were found have no row now, because
 * something else has to be on first.
 */
function sift(pane: HTMLElement, looked: Looked): string[] {
  for (const b of pane.querySelectorAll<HTMLElement>('.srow:not([data-row]), .found:not([data-found])')) {
    const name = b.dataset.setting
    b.hidden = !!looked.q && (name ? !looked.has(name) : !b.closest('section')?.querySelector('[data-setting]:not([hidden])'))
  }
  if (!looked.q) return []
  const drawn = new Set([...pane.querySelectorAll<HTMLElement>('[data-setting]:not([hidden])')].filter((x) => x.childElementCount > 0).map((x) => x.dataset.setting!))
  return findSettings(looked.q).filter(({ setting: s }) => ![s.label, ...(s.also || [])].some((l) => drawn.has(l))).map((x) => x.setting.label)
}

/** When the app stops a task that is going round in circles or has run past what it should: the limits a person can change. */
const LIMIT_ROWS: { key: keyof TaskLimits; label: string; hint: string; min: number; unit: string }[] = [
  { key: 'repeats', label: 'Same step repeated', hint: 'Stops a task that makes the same failing call, or leaves a file with the same contents, this many times in one turn. Raise it if the work really needs the repeats.', min: 2, unit: 'times' },
  { key: 'failuresInRow', label: 'Steps failing in a row', hint: 'Stops a task when this many steps in a row fail.', min: 2, unit: 'steps' },
  { key: 'steps', label: 'Steps in one task', hint: 'Tool steps over all of a task’s turns.', min: 1, unit: 'steps' },
  { key: 'minutes', label: 'Time for one task', hint: 'Minutes of real work. Waiting for you, for others or for allowance does not count, and one step counts for 2 minutes at most.', min: 1, unit: 'minutes' },
  { key: 'usd', label: 'Cost of one task', hint: 'Counted at API prices, also for work your plan covers. A cap on use, not a bill. 0 means no limit.', min: 0, unit: 'dollars' },
]

/** One limit as a number box that saves when you leave it. A value that is not a number, or too small, goes back to what it was. */
function LimitBox({ value, min, label, onSave }: { value: number; min: number; label: string; onSave: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = (): void => {
    const v = Number(text.trim())
    if (text.trim() !== '' && Number.isFinite(v) && v >= min) {
      if (v !== value) onSave(v)
    } else setText(String(value))
  }
  return (
    <input
      aria-label={label}
      value={text}
      inputMode="decimal"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className={cn(inputClass, 'h-7 w-20! text-right text-[12.5px] tabular-nums')}
    />
  )
}

function TaskLimitRows() {
  const settings = useStore((s) => s.settings)
  const limits = limitsOf(settings.taskLimits)
  const changed = LIMIT_ROWS.some((r) => limits[r.key] !== TASK_LIMITS[r.key])
  return (
    <>
      {LIMIT_ROWS.map((r) => (
        <SRow key={r.key} label={`Task limits: ${r.label}`} hint={r.hint}>
          <LimitBox value={limits[r.key]} min={r.min} label={r.label} onSave={(v) => void api.updateSettings({ taskLimits: { ...settings.taskLimits, [r.key]: v } })} />
          <span className="w-[68px] text-[12px] text-ink-3">{r.unit}</span>
        </SRow>
      ))}
      {changed && (
        <SRow label="Task limits: back to the usual" hint="The app stops a task that repeats itself, keeps failing, or runs past these. Put them all back to what they were.">
          <Button size="sm" variant="ghost" onClick={() => void api.updateSettings({ taskLimits: {} })}>
            Reset limits
          </Button>
        </SRow>
      )}
    </>
  )
}

/** Task worktrees: on or off, and where they go. Cleaning up the old ones is under On this computer. */
function WorktreeRows() {
  const settings = useStore((s) => s.settings)
  const set = (patch: Partial<Settings>): void => void api.updateSettings(patch)
  const [summary, setSummary] = useState<{ waiting: number; freeGb: number | null } | null>(null)
  useEffect(() => {
    let live = true
    void api.worktreeSummary().then((s) => live && setSummary(s), () => {})
    return () => {
      live = false
    }
  }, [])
  const on = settings.worktrees !== false
  return (
    <>
      <SRow
        label="Give each coding task its own copy of the project"
        hint="Nobody overwrites anybody; you review each change. Git projects only."
      >
        <Toggle checked={on} onChange={(worktrees) => set({ worktrees })} label="Give each coding task its own copy of the project" />
      </SRow>
      {on && (
        <SRow label="Where the copies go" hint={settings.worktreeRoot ? settings.worktreeRoot : 'Next to the project folder. Each copy is a full one.'}>
          {settings.worktreeRoot && (
            <Button size="sm" variant="ghost" onClick={() => set({ worktreeRoot: null })}>
              Clear
            </Button>
          )}
          <Button
            size="sm"
            onClick={async () => {
              const p = await api.pickFolder()
              if (p) set({ worktreeRoot: p })
            }}
          >
            Choose…
          </Button>
        </SRow>
      )}
      {on && summary && (summary.waiting > 0 || (summary.freeGb !== null && summary.freeGb < 10)) && (
        <SRow
          label="Copies waiting"
          hint={[
            summary.waiting ? `${summary.waiting} with changes to review.` : '',
            summary.freeGb !== null && summary.freeGb < 10 ? `Only ${summary.freeGb} GB free on that drive.` : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {null}
        </SRow>
      )}
    </>
  )
}

/** Old work copies: whether they go by themselves, what there is and what went. */
function WorkCopyRows() {
  const chosen = useStore((s) => s.settings.cleanWorkCopies)
  const copies = useCopies()
  return (
    <>
      <SRow
        label="Clean up finished work copies"
        hint="Removes the copy a finished task worked in, once nobody has used it for this long. Unsaved changes are never removed. Work saved in your project stays there. Everything else in the copy is kept for 30 days, then deleted."
      >
        <Segmented<string>
          value={String(cleanDays(chosen))}
          onChange={(v) => void api.updateSettings({ cleanWorkCopies: v === 'null' ? null : Number(v) })}
          options={[{ value: 'null', label: 'Never' }, ...CLEAN_DAYS.map((d) => ({ value: String(d), label: `${d} days` }))]}
        />
      </SRow>
      <SRow wide label="Work copies" hint={copiesLine(copies)}>
        <CopiesPanel view={copies} />
      </SRow>
    </>
  )
}

/**
 * One setting: its name and a quiet line about it on the left, its control on the right. In a narrow pane the control
 * goes under the text, so nothing is squeezed or pushed out. It steps aside when the search did not find it: every
 * label stands in settings/list.ts, with the words people look for it by. `wide` puts a row with several controls
 * under its text at any width.
 */
function SRow({ wide, label, hint, children }: { wide?: boolean; label: string; hint?: string; children: ReactNode }) {
  if (!useContext(FindCtx).has(label)) return null
  return (
    <div data-row data-setting={label} className="srow grid grid-cols-1 items-center gap-x-8 gap-y-2.5 py-3.5 @min-[540px]/pane:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <div className="text-[13px] leading-snug font-medium text-ink">{label}</div>
        {hint && <div className="mt-1 max-w-[62ch] text-[12px] leading-[1.55] text-ink-3">{hint}</div>}
      </div>
      <div className={cn('flex min-w-0 flex-wrap items-center gap-2 @min-[540px]/pane:justify-end', wide && '@min-[540px]/pane:col-span-full @min-[540px]/pane:justify-start')}>{children}</div>
    </div>
  )
}

/**
 * A part of a page: its name, and its rows drawn as one card (`bare`: what is in it draws its own). While searching,
 * parts with nothing found are not drawn (settings.css decides that from the rows that are really on the page), and
 * the name says on which page it stands.
 */
function Section({ title, bare, quiet, children }: { title: string; bare?: boolean; /** The page's own title says it already. */ quiet?: boolean; children: ReactNode }) {
  const { q, order } = useContext(FindCtx)
  const page = useContext(PageCtx)
  return (
    <section id={`settings-${slug(title)}`} data-title={title} data-part={title} className="mt-7 scroll-mt-4 first:mt-0" style={q ? { order: order(title) } : undefined}>
      {(q || !quiet) && <h3 className="mb-2 px-1 text-[12px] font-medium text-ink-3">{!q || title === page ? title : quiet ? page : `${page} › ${title}`}</h3>}
      <div className={bare ? undefined : 'divide-y divide-line rounded-[14px] bg-surface px-4 shadow-[inset_0_0_0_1px_var(--line)]'}>{children}</div>
    </section>
  )
}

/** What almost nobody needs, at the foot of its page: one of these a page, never away. A search looks through it too. */
function More({ children }: { children: ReactNode }) {
  const { q } = useContext(FindCtx)
  const wanted = !!useContext(UnfoldCtx)?.more
  const [open, setOpen] = useState(wanted)
  useEffect(() => {
    if (wanted) setOpen(true)
  }, [wanted])
  if (q) return <>{children}</>
  return (
    <div className="mt-6">
      <button type="button" data-st-more aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-8 items-center gap-1.5 rounded-[8px] px-2 text-[12.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink">
        <ChevronRight aria-hidden className={cn('size-3.5 text-ink-3 transition-transform', open && 'rotate-90')} />
        More
      </button>
      {open && <div className="mt-3">{children}</div>}
    </div>
  )
}

/** A block that is not a plain row (it draws its own heading or list). It is found by `name`, like a row. */
function Found({ name, className, children }: { name: string; className?: string; children: ReactNode }) {
  if (!useContext(FindCtx).has(name)) return null
  return (
    <div data-found data-setting={name} className={cn('found', className)}>
      {children}
    </div>
  )
}

/** The page open in Settings, set by the list of pages. */
const OpenCtx = createContext('')

/** One page of Settings: its title and a line about it, then its parts. While searching every page is open and none has a title. */
function Page({ title, children }: { title: SettingsPage; children: ReactNode }) {
  const { q, order } = useContext(FindCtx)
  const open = useContext(OpenCtx)
  // A page that is not open is not drawn at all, so what it loads and what it polls waits until it is.
  if (!q && open !== title) return null
  return (
    <PageCtx.Provider value={title}>
      <div data-settings-page={title} style={q ? { order: order(title) } : undefined}>
        {!q && (
          <header className="mb-5">
            <h2 className="text-[20px] leading-tight font-semibold tracking-[-0.02em]">{title}</h2>
            <p className="mt-1.5 text-[12.5px] leading-[1.55] text-pretty text-ink-3">{SETTINGS_PAGES.find((p) => p.id === title)!.lede}</p>
          </header>
        )}
        {children}
      </div>
    </PageCtx.Provider>
  )
}

const PAGE_ICON: Record<SettingsPage, SettingsPageInfo['icon']> = { General: SlidersHorizontal, 'Team and usage': Users, Permissions: ShieldCheck, 'Connected apps': Plug, 'Memory and storage': LibraryBig }
const PAGES: SettingsPageInfo[] = SETTINGS_PAGES.map((p) => ({ id: p.id, icon: PAGE_ICON[p.id] }))

/** The page Settings was left on: it opens there again. */
let lastPage: SettingsPage = 'General'

/** What everything cost, in full: by day, account and model, with the budget. It opens over the page and leads back to it. */
function UsageDetail({ onBack }: { onBack(): void }) {
  return (
    <div data-usage-detail>
      <button type="button" onClick={onBack} className="-ml-1.5 flex h-7 items-center gap-1 rounded-[8px] px-1.5 text-[12.5px] font-medium text-ink-3 hover:bg-hover hover:text-ink">
        <ChevronLeft className="size-3.5" /> Team and usage
      </button>
      <h2 className="mt-2 text-[20px] leading-tight font-semibold tracking-[-0.02em]">What it cost</h2>
      <UsageView />
    </div>
  )
}

export function SettingsDialog() {
  const launch = useStore(s => s.settings.launchAnimation) ?? !matchMedia('(prefers-reduced-motion: reduce)').matches
  const updateHint = useUpdateHint(useStore((s) => s.env.version))
  const newest = useUpdateWord()
  const modal = useStore((s) => (s.modal?.kind === 'settings' ? s.modal : null))
  const open = !!modal
  const vault = useStore((s) => s.vault)
  const settings = useStore((s) => s.settings)
  const accounts = useStore((s) => s.accounts)
  const lead = useStore((s) => leadOf(s))
  const env = useStore((s) => s.env)
  const mac = env.platform === 'darwin'
  const loginLabel = mac ? 'Open when I log in to my Mac' : 'Open when I sign in to Windows'
  const capacity = useStore((s) => s.capacity)
  const setModal = useStore((s) => s.setModal)
  const run = useStore((s) => s.run)
  const set = (patch: Partial<Settings>): void => void run(api.updateSettings(patch))
  const [find, setFind] = useState('')
  const [absent, setAbsent] = useState<string[]>([])
  const [page, setPage] = useState<SettingsPage>(lastPage)
  /** The part of the page that was asked for, by a link or a notice. */
  const [spot, setSpot] = useState<SettingsSpot | null>(null)
  /** What everything cost is open in full. */
  const [detail, setDetail] = useState(false)
  const scroller = useRef<HTMLDivElement | null>(null)
  // The page's own box, known from the moment it is drawn: the window can open with a search already in it.
  const [pane, setPane] = useState<HTMLDivElement | null>(null)
  const hold = useCallback((el: HTMLDivElement | null) => {
    scroller.current = el
    setPane(el)
  }, [])
  const searching = !!find.trim()
  // Opened, or asked for another place while open: that page, at that part. Opened without one: where it was left.
  useEffect(() => {
    if (!modal) return setFind('')
    setFind(modal.find || '')
    setDetail(false)
    setSpot(modal.at || null)
    setPage(modal.at?.page || lastPage)
  }, [modal])
  useEffect(() => {
    lastPage = page
  }, [page])
  useEffect(() => {
    if (!spot?.part || searching) return
    let tries = 40
    let frame = 0
    let mark: HTMLElement | null = null
    const look = (): void => {
      const at = (what: string, name: string): HTMLElement | null | undefined => scroller.current?.querySelector<HTMLElement>(`[${what}="${CSS.escape(name)}"]`)
      const row = spot.row ? at('data-setting', spot.row) : null
      const part = at('data-part', spot.part!)
      if (row) {
        // One row: in the middle, and marked for a moment so the eye finds it.
        row.scrollIntoView({ block: 'center' })
        mark = row
        row.dataset.asked = ''
        return
      }
      // A row that is only there once something else is on: its part is as near as it gets.
      if (part && (!spot.row || tries < 28)) return part.scrollIntoView({ block: 'start' })
      if (tries--) frame = requestAnimationFrame(look)
    }
    frame = requestAnimationFrame(look)
    const unmark = setTimeout(() => mark && delete mark.dataset.asked, 1800)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(unmark)
      if (mark) delete mark.dataset.asked
    }
    // Only when it is asked for: a search that is cleared leaves the page where it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot])
  // A hook for the screenshot run: an outside link's way in.
  useEffect(() => {
    if (!env.demo) return
    const w = window as unknown as { __settingsAt?: typeof openSettingsAt }
    w.__settingsAt = openSettingsAt
    return () => {
      delete w.__settingsAt
    }
  }, [env.demo])
  // What the search found is drawn as its row where there is one, and is named below where there is none now. Sorted out
  // before the page is painted, and again whenever a row arrives late.
  const query = find.trim().toLowerCase()
  const looked = useMemo(() => lookFor(query), [query])
  useLayoutEffect(() => {
    if (!pane) return
    const tally = (): void => {
      const none = sift(pane, looked)
      setAbsent((was) => (was.join() === none.join() ? was : none))
    }
    tally()
    if (!looked.q) return
    const watch = new MutationObserver(tally)
    watch.observe(pane.querySelector('[data-st-body]') || pane, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [looked, pane])
  const go = (id: string): void => {
    setFind('')
    setDetail(false)
    setSpot(null)
    setPage(id as SettingsPage)
  }

  const footer = (
    <div className="flex flex-col gap-2 text-[12px] text-ink-3">
      <div className="flex items-center justify-between gap-2 px-1">
        <button type="button" data-version onClick={() => openSetting(settingOf('Software updates')!)} title="Software updates" className="-mx-1 flex min-h-7 min-w-0 items-center gap-2.5 rounded-[8px] px-1.5 py-1 text-left transition-colors hover:bg-hover hover:text-ink">
          <Logo size={16} />
          <span className="min-w-0 leading-[1.35]">
            <span className="block truncate">Ensemble {env.version}</span>
            {newest && <span className={cn('block truncate text-[11.5px]', newest === 'Up to date' ? 'text-ink-4' : 'text-link')}>{newest}</span>}
          </span>
        </button>
        {env.demo && <span className="shrink-0 rounded-full bg-warn-soft px-2 py-px whitespace-nowrap text-warn">Demo mode</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
        {!env.trial && (
          <Tip label="A scripted team to show someone: restarts the app; your chats stay as they are" side="top">
            <button onClick={tryDemo} className="flex h-7 items-center gap-1.5 rounded-[8px] px-1.5 font-medium transition-colors hover:bg-hover hover:text-ink">
              <Users className="size-3.5" /> Try the demo team
            </button>
          </Tip>
        )}
        <button onClick={() => setModal({ kind: 'shortcuts' })} className="flex h-7 items-center gap-1.5 rounded-[8px] px-1.5 font-medium transition-colors hover:bg-hover hover:text-ink">
          <Keyboard className="size-3.5" /> Keyboard shortcuts
        </button>
      </div>
    </div>
  )

  return (
    <Modal open={open} onClose={() => setModal(null)} title="Settings" width={detail && !searching ? 1120 : 960} bare tall>
      <FindCtx.Provider value={looked}>
      <OpenCtx.Provider value={page}>
      <UnfoldCtx.Provider value={spot}>
      <SettingsShell pages={PAGES} page={page} onPage={go} find={find} onFind={setFind} searching={searching} count={looked.count} scroller={scroller} hold={hold} footer={footer} wide={detail && !searching}>
        {detail && !searching ? (
          <UsageDetail onBack={() => setDetail(false)} />
        ) : (
        <>
        <Page title="General">
          <Section title="Look and chats">
              <SRow label="Appearance">
                <Segmented<Settings['theme']>
                  value={settings.theme}
                  onChange={(theme) => set({ theme })}
                  options={[
                    { value: 'system', label: 'Auto' },
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                  ]}
                />
              </SRow>
              <SRow label="Default folder" hint={settings.defaultCwd ? tildify(settings.defaultCwd, env.home) : 'New chats start in the folder you used last.'}>
                {settings.defaultCwd && (
                  <Button size="sm" variant="ghost" onClick={() => set({ defaultCwd: null })}>
                    Clear
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={async () => {
                    const p = await api.pickFolder()
                    if (p) set({ defaultCwd: p })
                  }}
                >
                  Choose…
                </Button>
              </SRow>
              <SRow label="Open the work beside the chat" hint="Live opens when work starts, the Result when it ends.">
                <Toggle checked={settings.autoStage !== false} onChange={(autoStage) => set({ autoStage })} label="Open the work beside the chat" />
              </SRow>
              <SRow label="Show files, code and checks" hint="At the end of a job they stand open in the answer. Off, one line says what there is and opens them.">
                <Toggle checked={!!settings.showDetails} onChange={(showDetails) => set({ showDetails })} label="Show files, code and checks" />
              </SRow>
              <SRow label="Suggest my next message" hint="After a reply, the lead offers a next message. Tab takes it.">
                <Toggle checked={settings.suggestions} onChange={(suggestions) => set({ suggestions })} label="Suggest my next message" />
              </SRow>
          </Section>
          <Section title="Notices and voice">
              <SRow label="Notifications" hint="Tells you when work ends or needs you while you are elsewhere.">
                <Toggle checked={settings.notifications} onChange={(notifications) => set({ notifications })} label="Notifications" />
              </SRow>
              <SRow label="Notice sounds" hint="A soft sound with a notice: one when work is finished, another when it needs you.">
                <Toggle checked={settings.sounds !== false} onChange={(sounds) => { set({ sounds }); if (sounds) chime('done') }} label="Notice sounds" />
              </SRow>
              <SRow
                wide
                label="Voice"
                hint={`Speak with the microphone or Alt+V; it becomes text on this computer. Commands let you say "send it" or "stop".`}
              >
                <select
                  aria-label="Language you speak"
                  value={settings.voice?.language || 'english'}
                  onChange={(e) => set({ voice: { language: e.target.value, commands: settings.voice?.commands !== false } })}
                  className={cn(inputClass, 'h-7 w-auto! py-0 pr-7 text-[12.5px]')}
                >
                  {VOICE_LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Speech model"
                  defaultValue={localStorage.getItem(VOICE_MODEL_KEY) === 'small' ? 'small' : 'best'}
                  onChange={(e) => chooseModel(e.target.value === 'small' ? 'small' : 'best')}
                  className={cn(inputClass, 'ml-1 h-7 w-auto! py-0 pr-7 text-[12.5px]')}
                >
                  <option value="best">Most accurate (1.6 GB)</option>
                  <option value="small">Small (105 MB)</option>
                </select>
                <span className="ml-1 text-[12px] text-ink-3">Commands</span>
                <Toggle checked={settings.voice?.commands !== false} onChange={(commands) => set({ voice: { language: settings.voice?.language || 'english', commands } })} label="Spoken commands" />
              </SRow>
          </Section>
          <Section title="On this computer">
              <SRow label="Software updates" hint={updateHint}>
                <UpdateRowControls />
              </SRow>
              <SRow label="Keep working when the window is closed" hint={mac ? 'Stays in the menu bar so work can finish. Command+Q quits.' : 'Stays in the system tray so work can finish.'}>
                <Toggle checked={settings.keepRunning} onChange={(keepRunning) => set({ keepRunning })} label="Keep working when the window is closed" />
              </SRow>
              <SRow label="Ask from anywhere" hint={`${mac ? 'Option' : 'Alt'} + Shift + Space opens Quick ask over any app.`}>
                <Toggle checked={settings.globalHotkey} onChange={(globalHotkey) => set({ globalHotkey })} label="Ask from anywhere" />
              </SRow>
              <SRow label={loginLabel} hint="Ensemble starts with your computer.">
                <Toggle checked={settings.launchAtLogin} onChange={(launchAtLogin) => set({ launchAtLogin })} label={loginLabel} />
              </SRow>
          </Section>
          <More>
            <Section title="Extras">
              <SRow label="Full-screen animation for Go crazy" hint="Plays when you send with Go crazy. Off by default if you reduce motion.">
                <Toggle checked={launch} onChange={(launchAnimation) => set({ launchAnimation })} label="Full-screen animation for Go crazy" />
              </SRow>
              {launch && (
                <SRow label="Sound for Go crazy" hint="Plays when a Go crazy job starts and fills the screen.">
                  <Toggle checked={settings.launchSound !== false} onChange={(launchSound) => set({ launchSound })} label="Sound for Go crazy" />
                </SRow>
              )}
              <SRow label="Name chats automatically" hint="The lead writes each chat a short title.">
                <Toggle checked={settings.smartTitles} onChange={(smartTitles) => set({ smartTitles })} label="Name chats automatically" />
              </SRow>
            </Section>
            <AboutLicences Section={Section} Row={SRow} />
          </More>
        </Page>

        <Page title="Team and usage">
          <Section title="Accounts">
            <Found name="Accounts" className="py-3">
              <AccountsList />
            </Found>
          </Section>
          <Section title="What it cost">
            <Found name="What it cost">
              <Cost onMore={() => setDetail(true)} />
            </Found>
          </Section>
          <Section title="Team">
              <SRow label="Team lead" hint="Who you talk to. The lead plans and hands work to the others.">
                <Picker value={lead?.id || null} options={accounts.filter((a) => a.enabled).map((a) => ({ value: a.id, label: a.name }))} onChange={(leadId) => set({ leadId })} placeholder="Nobody yet" />
              </SRow>
              <SRow wide label="Use idle accounts"
                hint="Gives work to accounts that are free, to save the lead’s allowance.">
                <PlacementPreview enabled={settings.idleAccounts === true} change={(idleAccounts) => set({ idleAccounts })} />
              </SRow>
              <div>
              <SRow label="Extra agents per chat" hint="How many helpers a chat may start. They use your allowance.">
                <Picker<string>
                  value={String(settings.maxAgents)}
                  width={230}
                  options={[
                    { value: '-1', label: 'Ensemble decides', hint: 'More when accounts have allowance to spare, fewer when they are short' },
                    { value: '0', label: 'None', hint: 'Only the accounts work' },
                    { value: '4', label: 'Up to 4' },
                    { value: '8', label: 'Up to 8' },
                    { value: '12', label: 'Up to 12' },
                    { value: '16', label: 'Up to 16', hint: 'Uses allowance quickly' },
                  ]}
                  onChange={(v) => set({ maxAgents: Number(v) })}
                />
              </SRow>
              {/* What this computer can carry now, as the engine measured it. Nothing until it has. */}
              {capacity?.text && <p className="-mt-1.5 pb-3 text-[12px] leading-snug text-ink-3">{capacity.text}</p>}
              </div>
          </Section>
          <Section title="Models and allowance">
              <SRow label="Model" hint={lead ? `${lead.name} runs ${lead.model ? prettyModel(lead.model) : settings.smartModels ? 'the best its allowance can afford' : 'its usual model'}. Each account has its own: open it under Accounts.` : 'Each account has its own.'}>
                {lead && (
                  <Button size="sm" onClick={() => setModal({ kind: 'account', id: lead.id })}>
                    Choose…
                  </Button>
                )}
              </SRow>
              <SRow
                label="Choose models by allowance"
                hint="Each account steps down to a lighter model when its allowance runs short."
              >
                <Toggle checked={settings.smartModels} onChange={(smartModels) => set({ smartModels })} label="Choose models by allowance" />
              </SRow>
              <SRow
                label="Hand over when an account runs out"
                hint="The work moves to another account by itself. Off, you are asked."
              >
                <Toggle checked={settings.handover !== false} onChange={(handover) => set({ handover })} label="Hand over when an account runs out" />
              </SRow>
              <SRow label="When there is room" hint="Your list of what can wait, done with allowance that would run out unused.">
                <WishSwitch />
              </SRow>
              <SRow
                label="Saving allowance"
                hint={
                  settings.economy === 'quality'
                    ? 'Every agent runs the strongest model it can afford. Uses allowance fastest.'
                    : settings.economy === 'saver'
                      ? 'Texts to write and changes that tests cover start on the mid-sized model and step up when that is not enough. For the rest the lead keeps the strongest, agents it hands work to run the mid-sized one, their helpers the smallest.'
                      : 'Texts to write and changes that tests cover start on the mid-sized model and step up when that is not enough. For the rest the lead runs the strongest, agents it hands work to a step below. Ensemble adjusts that as it learns.'
                }
              >
                <Segmented<Settings['economy']>
                  value={settings.smartModels ? settings.economy : 'quality'}
                  onChange={(economy) => set({ economy, smartModels: true })}
                  options={[
                    { value: 'saver', label: 'Save most' },
                    { value: 'auto', label: 'Ensemble decides' },
                    { value: 'quality', label: 'Best quality' },
                  ]}
                />
              </SRow>
          </Section>
          <OperatorSettings Section={Section} Row={SRow} showComputer={looked.has('The Operator’s computer')} />
          <More>
            <Section title="Goals">
              <SRow label="Rounds before it stops and asks" hint="How often the lead retries an unfinished goal before asking you.">
                <Picker<string>
                  value={String(settings.goalRounds ?? 12)}
                  width={180}
                  options={ROUND_PRESETS.map((n) => ({ value: String(n), label: `${n} rounds`, hint: n === 12 ? 'Usual' : n >= 50 ? 'Uses allowance quickly' : undefined }))}
                  onChange={(v) => set({ goalRounds: Number(v) })}
                />
              </SRow>
              <SRow label="Who says a goal is met" hint="Who decides, after each reply, that the goal is done.">
                <Picker<GoalCheck>
                  value={settings.goalCheck ?? 'fresh'}
                  width={290}
                  options={[
                    { value: 'fresh', label: 'A fresh checker', hint: 'Recommended. An agent that did not do the work looks at the result' },
                    { value: 'self', label: "The lead's own word", hint: 'Quicker and uses less allowance, but the lead marks its own work' },
                  ]}
                  onChange={(goalCheck) => set({ goalCheck })}
                />
              </SRow>
            </Section>
            <Section title="How the team works">
              <SRow label="Quick replies"
                hint="In Auto, small talk and short questions get a quick, light answer.">
                <Toggle checked={settings.quickReplies !== false} onChange={(quickReplies) => set({ quickReplies })} label="Quick replies" />
              </SRow>
              <SRow label="Know my projects"
                hint="Agents start at the files a request is about, and find the place in your documents. Kept on this computer.">
                <Toggle checked={settings.projectMap !== false} onChange={(projectMap) => set({ projectMap })} label="Know my projects" />
              </SRow>
              <SRow label="Notice when an agent goes in circles"
                hint="An agent repeating a failing step is asked to step back and rethink.">
                <Toggle checked={settings.noticeCircles !== false} onChange={(noticeCircles) => set({ noticeCircles })} label="Notice when an agent goes in circles" />
              </SRow>
              <SRow label="Ask before work runs side by side"
                hint="You approve who does what, and which files, before coding tasks start together.">
                <Toggle checked={settings.parallelWork === true} onChange={(parallelWork) => set({ parallelWork })} label="Ask before work runs side by side" />
              </SRow>
              <SRow label="Agents one agent may start" hint="How many helpers one helper may start of its own.">
                <Picker<string>
                  value={String(settings.maxPerAgent)}
                  width={170}
                  options={['1', '2', '3', '4', '6', '8'].map((v) => ({ value: v, label: v === '1' ? '1 agent' : `${v} agents` }))}
                  onChange={(v) => set({ maxPerAgent: Number(v) })}
                />
              </SRow>
              <SRow label="Keep team talk light" hint="Teammates ask each other quick questions on their lightest model.">
                <Toggle checked={settings.lightTalk} onChange={(lightTalk) => set({ lightTalk })} label="Keep team talk light" />
              </SRow>
              <SRow label="Read finished reports together" hint="Saves some allowance; your answer comes a little later.">
                <Toggle checked={!!settings.holdReports} onChange={(holdReports) => set({ holdReports })} label="Read finished reports together" />
              </SRow>
              <SRow label="Save tasks in case of a crash"
                hint="Saves each task first and asks before redoing a cut-off one. A bit slower.">
                <Toggle checked={settings.protectedHandoffs === true} onChange={(protectedHandoffs) => set({ protectedHandoffs })} label="Save tasks in case of a crash" />
              </SRow>
              <Found name="What it has learned">
                <LearnedRow />
              </Found>
            </Section>
            <Section title="Limits on one task">
              <TaskLimitRows />
            </Section>
          </More>
        </Page>

        <Page title="Permissions">
        <Section title="Permissions" quiet>
          <SRow label="New chats start with" hint="Each chat can change this under its message box.">
            <Picker<PermissionLevel> value={settings.defaultPermission} width={300} options={PERMISSIONS.map((p) => ({ value: p.value, label: p.label, hint: p.hint }))} onChange={(defaultPermission) => set({ defaultPermission })} />
          </SRow>
          <SRow
            label="At full access, ask me before spending money"
            hint="On by default. Turned off, the Operator pays by itself, after a second model has checked."
          >
            <Toggle checked={settings.fullAccessAsk?.spend !== false} onChange={(spend) => set({ fullAccessAsk: { ...settings.fullAccessAsk, spend } })} label="At full access, ask me before spending money" />
          </SRow>
          <SRow
            label="At full access, ask me before sending messages in my name"
            hint="On by default. Turned off, emails and posts that fit the errand go out without asking."
          >
            <Toggle checked={settings.fullAccessAsk?.send !== false} onChange={(send) => set({ fullAccessAsk: { ...settings.fullAccessAsk, send } })} label="At full access, ask me before sending messages in my name" />
          </SRow>
        </Section>
          <Section title="Browser and computer">
              <SRow label="Give the team a browser" hint={env.canBrowse ? 'For sites that need clicking or signing in. You can watch and take over.' : 'Not available in this build.'}>
                <Toggle checked={settings.browser && env.canBrowse} onChange={(browser) => set({ browser })} label="Give the team a browser" />
              </SRow>
              <SRow label="Let the team use this computer" hint={env.canControl ? 'Your real mouse, keyboard and screen. Esc stops it.' : 'Not available on this computer.'}>
                <Segmented<Settings['computer']>
                  value={env.canControl ? settings.computer : 'off'}
                  onChange={(computer) => env.canControl && set({ computer })}
                  options={[
                    { value: 'off', label: 'Off' },
                    { value: 'ask', label: 'Ask first' },
                    { value: 'on', label: 'Always' },
                  ]}
                />
              </SRow>
              <SRow
                label="Let the team use your browser"
                hint="Your Brave or Chrome, through the Ensemble extension."
              >
                <Segmented<Settings['yourBrowser']>
                  value={settings.yourBrowser}
                  onChange={(yourBrowser) => set({ yourBrowser })}
                  options={[
                    { value: 'off', label: 'Off' },
                    { value: 'ask', label: 'Ask first' },
                    { value: 'on', label: 'Always' },
                  ]}
                />
              </SRow>
            <Found name="Your browser" className="py-3">
              <YourBrowserCard setting={settings.yourBrowser} />
            </Found>
            {env.canBrowse && settings.browser && (
              <Found name="Sites the team is signed in to" className="[&>div]:border-t-0">
                <SignedInSites />
              </Found>
            )}
          </Section>
        </Page>

        <Page title="Connected apps">
          <Section title="Connectors" bare quiet>
            <Found name="Connected apps">
              <ConnectorsPanel />
            </Found>
          </Section>
          <Section title="Phone and remote">
            <Found name="Use Ensemble from your phone" className="st-remote">
              <RemoteSection />
            </Found>
          </Section>
          <More>
            <Section title="Video review">
              <Found name="Video and sound">
                <VideoProfiles />
              </Found>
              <SRow label="Keep progress during review"
                hint="A long video review shows its progress and can carry on after a crash.">
                <Toggle checked={settings.reviewCheckpoints === true} onChange={(reviewCheckpoints) => set({ reviewCheckpoints })} label="Keep progress during review" />
              </SRow>
              <Found name="Sound files">
                <SoundFiles />
              </Found>
              <Found name="Online video">
                <OnlineMedia openBrowser={() => openSettingsAt('Browser and computer')} />
              </Found>
            </Section>
          </More>
        </Page>

        <Page title="Memory and storage">
          <Section title="Knowledge">
              <SRow label="Shared memory" hint="The team remembers things from one chat to the next.">
                <Toggle checked={settings.memoryEnabled} onChange={(memoryEnabled) => set({ memoryEnabled })} label="Shared memory" />
              </SRow>
              <SRow label="Look back at chats" hint="When a chat has gone quiet, a small model keeps what will still matter, with the words it rests on.">
                <Toggle checked={settings.memoryEnabled && settings.memoryReview !== false} onChange={(memoryReview) => set({ memoryReview })} label="Look back at chats" />
              </SRow>
              <SRow
                label="Notes folder"
                hint={vault ? `About ${vault.notes.toLocaleString()} notes. The team searches them before it works${vault.guide ? ` and follows ${vault.guide}` : ''}.` : 'A folder of notes, such as an Obsidian vault, that the team reads before it works.'}
              >
                <VaultPicker />
              </SRow>
              <SRow label="Look in the notes before work" hint="Agents get the notes that bear on a task before they start.">
                <Toggle checked={!!vault && settings.recall} onChange={(recall) => vault && set({ recall })} label="Look in the notes before work" />
              </SRow>
              <SRow label="Keep a note of every chat" hint="Notes what was asked and done, under Ensemble/Chats. Free.">
                <Toggle checked={!!vault && settings.chatNotes} onChange={(chatNotes) => vault && set({ chatNotes })} label="Keep a note of every chat" />
              </SRow>
              <SRow label="Write down what it learns" hint="Saves research and decisions to your notes after big jobs.">
                <Toggle checked={!!vault && settings.vaultNotes === 'auto'} onChange={(on) => vault && set({ vaultNotes: on ? 'auto' : 'ask' })} label="Write down what it learns" />
              </SRow>
          </Section>
          <Section title="Storage">
            <Found name="Storage">
              <div data-row>
                <StoragePanel />
              </div>
            </Found>
          </Section>
          <Section title="A way back">
              <SRow label="Keep a way back"
                hint="Lets you take back what a request changed. The copies stay on this computer for 14 days. Switching it off deletes them.">
                <Toggle checked={settings.keepUndo !== false} onChange={(keepUndo) => set({ keepUndo })} label="Keep a way back" />
              </SRow>
              <SRow label="Always keep these folders"
                hint="Whatever a job is, a file here is copied before an agent changes it, and deleting here always asks you. What a program changes by itself is not seen.">
                <KeptFolders />
              </SRow>
          </Section>
          <More>
            <Section title="Work copies">
              <WorktreeRows />
              <WorkCopyRows />
            </Section>
            {vault && (
              <Section title="Other apps">
                <CortexConnectRows Row={SRow} />
              </Section>
            )}
          </More>
        </Page>
        {absent.length > 0 && (
          <ul className="mt-7 space-y-1.5" style={{ order: 99 }} data-absent>
            {absent.map((label) => {
              const s = settingOf(label)!
              return (
                <li key={label} className="px-1 text-[12.5px] leading-relaxed text-ink-3">
                  <button type="button" onClick={() => openSettingsAt(s.part)} className="font-medium text-ink-2 underline decoration-line-2 underline-offset-3 hover:text-ink">{label}</button> · {s.page} › {s.part}. {s.when}
                </li>
              )
            })}
          </ul>
        )}
        </>
        )}
      </SettingsShell>
      </UnfoldCtx.Provider>
      </OpenCtx.Provider>
      </FindCtx.Provider>
    </Modal>
  )
}

/** Every key there is, by where it works. */
const SHORTCUTS: { where: string; keys: { keys: string[]; what: string; desktopControl?: boolean }[] }[] = [
  {
    where: 'Anywhere in Ensemble',
    keys: [
      { keys: ['Ctrl', 'K'], what: 'Search chats, settings and commands' },
      { keys: ['Ctrl', 'N'], what: 'New chat' },
      { keys: ['Alt', 'J'], what: 'Jump to what needs you' },
      { keys: ['Space'], what: 'See the thing you point at large, and back' },
      { keys: ['Alt', '↓'], what: 'Next chat' },
      { keys: ['Alt', '↑'], what: 'Previous chat' },
      { keys: ['Ctrl', '0'], what: 'Home: what is running' },
      { keys: ['Ctrl', 'B'], what: 'Show or hide the sidebar' },
      { keys: ['Ctrl', ','], what: 'Settings' },
    ],
  },
  {
    where: 'In any program',
    keys: [
      { keys: ['Alt', 'Shift', 'Space'], what: 'Ask from a small bar' },
      { keys: ['Esc'], what: 'Stop a teammate who has the mouse', desktopControl: true },
    ],
  },
  {
    where: 'In a chat',
    keys: [
      { keys: ['Ctrl', '1'], what: 'Only the chat' },
      { keys: ['Ctrl', '2'], what: 'Live: watch the work' },
      { keys: ['Ctrl', '3'], what: 'Result: what the team made' },
      { keys: ['Ctrl', '4'], what: 'Live: who works with whom' },
      { keys: ['Ctrl', '5'], what: 'Sources: what the answer stands on' },
      { keys: ['Ctrl', 'I'], what: 'Show or hide the activity panel' },
      { keys: ['Alt', 'Enter'], what: 'Ask on the side while the team works' },
      { keys: ['?'], what: 'The same, when you are not writing' },
      { keys: ['Esc'], what: 'Stop the reply (twice when several work)' },
    ],
  },
  {
    where: 'In the message box',
    keys: [
      { keys: ['Enter'], what: 'Send' },
      { keys: ['Shift', 'Enter'], what: 'New line' },
      { keys: ['Alt', 'Shift', 'Enter'], what: 'Send after this reply' },
      { keys: ['Tab'], what: 'Take the suggested message' },
      { keys: ['@'], what: 'Message one teammate' },
      { keys: ['/'], what: 'Run a command' },
      { keys: ['Ctrl', 'Shift', 'E'], what: 'Rewrite my message more clearly' },
      { keys: ['Alt', 'G'], what: 'Make it a goal' },
      { keys: ['Alt', 'L'], what: 'Make it a loop' },
      { keys: ['Alt', 'U'], what: 'Pin or unpin Max' },
    ],
  },
  {
    where: 'In Live',
    keys: [
      { keys: ['Space'], what: 'Play the work, or pause' },
      { keys: ['←', '→'], what: 'The step before, or the next one' },
      { keys: ['1', '…', '9'], what: 'An agent’s window large' },
    ],
  },
  {
    where: 'In Result',
    keys: [
      { keys: ['P'], what: 'Point at what should change' },
      { keys: ['Ctrl', 'Enter'], what: 'Send every change you marked' },
      { keys: ['B'], what: 'Hold to see how it was before' },
    ],
  },
]

/** The keys beside a command in the palette. */
function Hint({ keys }: { keys: string[] }) {
  return (
    <span className="flex shrink-0 gap-1">
      {keys.map((k) => (
        <Kbd key={k} className="px-1.5 py-0 text-[11px]">
          {k}
        </Kbd>
      ))}
    </span>
  )
}

export function ShortcutsDialog() {
  const open = useStore((s) => s.modal?.kind === 'shortcuts')
  const canControl = useStore((s) => s.env.canControl)
  const setModal = useStore((s) => s.setModal)
  return (
    <Modal open={open} onClose={() => setModal(null)} title="Keyboard shortcuts" width={820}>
      <div className="@container overflow-y-auto px-6 pt-1 pb-6">
        <div className="gap-10 @2xl:columns-2">
          {SHORTCUTS.map((g) => (
            <section key={g.where} className="break-inside-avoid pt-3" aria-label={g.where}>
              <h3 className="pb-1 text-[12px] font-medium text-ink-3">{g.where}</h3>
              <ul>
                {g.keys.filter((s) => !s.desktopControl || canControl).map((s) => (
                  <li key={s.what} className="flex min-h-[30px] items-center gap-4 text-[13px]">
                    <span className="min-w-0 flex-1 text-ink-2">{s.what}</span>
                    <span className="flex shrink-0 gap-1">
                      {s.keys.map((k) => (
                        <Kbd key={k} className="px-2 py-0.5 text-[11.5px]">
                          {k}
                        </Kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Modal>
  )
}

export function ConfirmDialog() {
  const modal = useStore((s) => (s.modal?.kind === 'confirm' ? s.modal : null))
  const setModal = useStore((s) => s.setModal)
  return (
    <Modal open={!!modal} onClose={() => setModal(modal?.back ?? null)} title={modal?.title || ''} description={modal?.body} width={420}>
      <div className="flex justify-end gap-2 px-6 pt-4 pb-5">
        <Button variant="ghost" onClick={() => setModal(modal?.back ?? null)}>
          Cancel
        </Button>
        <Button
          autoFocus
          variant={modal?.safe ? 'primary' : undefined}
          className={modal?.safe ? undefined : 'bg-bad text-white hover:opacity-90'}
          onClick={() => {
            modal?.run()
            setModal(modal?.back ?? null)
          }}
        >
          {modal?.action}
        </Button>
      </div>
    </Modal>
  )
}

const itemClass =
  'flex h-10 cursor-default items-center gap-3 rounded-[10px] px-3 text-[13.5px] text-ink outline-none data-[selected=true]:bg-hover [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-3'

/** Ctrl+K: jump to any chat, search what was said, or run a command. */
/**
 * How well a row matches what was typed, 0 to 1. Each word typed must start a word of the row
 * (or, from three letters, appear inside it). Chats always rank above commands, and text found
 * inside chats sits between the two.
 */
function rank(value: string, search: string): number {
  const q = search.trim().toLowerCase()
  if (!q) return 1
  const v = value.toLowerCase().replace(/\s::.*$/, '')
  if (v.startsWith('hit ')) return 0.55
  // Settings come found and in order (settings/find.ts): just under a command that says every word.
  if (v.startsWith('set ')) return 0.49 - Number(v.split(' ')[1]) * 0.01
  const words = v.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const terms = q.split(/\s+/)
  let total = 0
  for (const t of terms) {
    if (words.some((w) => w === t)) total += 1
    else if (words.some((w) => w.startsWith(t))) total += 0.85
    else if (t.length >= 3 && v.includes(t)) total += 0.5
    else return 0
  }
  const score = total / terms.length
  return v.startsWith('chat ') ? 0.6 + score * 0.4 : score * 0.5
}

/** The best passage from each chat, so one chat saying the same thing many times does not crowd out the rest. */
function oneEach(hits: SearchHit[]): SearchHit[] {
  const seen = new Set<string>()
  return hits.filter((h) => (seen.has(h.chatId) ? false : (seen.add(h.chatId), true)))
}

export function Palette() {
  const open = useStore((s) => s.modal?.kind === 'palette')
  const setModal = useStore((s) => s.setModal)
  // Closed, it follows none of what the team does.
  const chats = useWhile(open, (s) => s.chats)
  const accounts = useStore((s) => s.accounts)
  const members = useWhile(open, (s) => s.members)
  const dark = useStore((s) => s.dark)
  const home = useStore((s) => s.env.home)
  const openChat = useStore((s) => s.openChat)
  const newChat = useStore((s) => s.newChat)
  const setView = useStore((s) => s.setView)
  const chatId = useStore((s) => s.chatId)
  const toggleInspector = useStore((s) => s.toggleInspector)
  const toast = useStore((s) => s.toast)
  const run = useStore((s) => s.run)
  const env = useStore((s) => s.env)
  const chat = useWhile(open, (s) => s.chats.find((c) => c.id === s.chatId))
  const worktreesOn = useStore((s) => s.settings.worktrees !== false)
  const hasResult = useStore((s) => !!s.chatId && !!s.results[s.chatId]?.shown.length)
  const busyHere = useWhile(open, (s) => !!s.chatId && Object.values(s.agents).some((a) => a.chatId === s.chatId && a.phase !== 'idle' && a.phase !== 'error'))
  const anyBusy = useWhile(open, (s) => Object.values(s.agents).some((a) => isBusy(a)))
  const leadId = useStore((s) => leadOf(s)?.id)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const seq = useRef(0)

  useEffect(() => {
    if (open) return
    setQuery('')
    setHits([])
  }, [open])

  useEffect(() => {
    if (!open) return
    document.documentElement.dataset.modal = 'true'
    return () => {
      delete document.documentElement.dataset.modal
    }
  }, [open])

  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) {
      setHits([])
      return
    }
    const n = ++seq.current
    const t = setTimeout(() => {
      void api.searchChats(q).then((r) => n === seq.current && setHits(r.filter((h) => h.accountId)))
    }, 140)
    return () => clearTimeout(t)
  }, [query])

  const go = (fn: () => void) => (): void => {
    setModal(null)
    fn()
  }
  // With nothing typed: the chats of late and eight ways on. Everything else is there as soon as its first letters are.
  const typed = !!query.trim()
  const settingsFound = useMemo(() => (query.trim().length > 1 ? findSettings(query).filter((x) => x.all).slice(0, 5) : []), [query])

  return (
    <Command.Dialog
      open={open}
      onOpenChange={(o) => !o && setModal(null)}
      label="Search and commands"
      filter={rank}
      overlayClassName="fixed inset-0 z-50 animate-fade-in bg-black/22 backdrop-blur-[3px] dark:bg-black/50"
      contentClassName="no-drag fixed top-[14vh] left-1/2 z-[60] w-[600px] max-w-[92vw] -translate-x-1/2 animate-pop overflow-hidden rounded-[18px] bg-raised shadow-pop outline-none"
    >
      <Dialog.Title className="sr-only">Search and commands</Dialog.Title>
      <Dialog.Description className="sr-only">Find a chat or a setting, or run a command</Dialog.Description>
      <div className="flex h-[52px] items-center gap-3 border-b border-line px-4">
        <Search className="size-[17px] text-ink-3" />
        <Command.Input
          value={query}
          onValueChange={setQuery}
          placeholder="Search chats, settings and commands"
          className="selectable h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-3"
        />
      </div>
      <Command.List className="max-h-[52vh] overflow-y-auto p-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3">
        <Command.Empty className="px-3 py-8 text-center text-[13px] text-ink-3">Nothing matches that.</Command.Empty>

        {chats.length > 0 && (
          <Command.Group heading={typed ? 'Chats' : 'Recent chats'}>
            {chats.slice(0, typed ? 50 : 5).map((c) => (
              <Command.Item key={c.id} className={itemClass} value={`chat ${c.title} ${baseName(c.cwd)} ::${c.id}`} onSelect={go(() => void openChat(c.id))}>
                <MessageSquare />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-[12px] text-ink-3">
                  {tildify(c.cwd, home).split(/[\\/]/).slice(-1)[0]} · {relative(c.updatedAt)}
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        )}

        <Command.Group heading="Go to">
          <Command.Item className={itemClass} value="new chat" onSelect={go(() => newChat())}>
            <SquarePen /> <span className="flex-1">New chat</span> <Hint keys={['Ctrl', 'N']} />
          </Command.Item>
          <Command.Item className={itemClass} value="needs me you waiting for you ok approval inbox jump next review" onSelect={go(goNeedsMe)}>
            <ShieldQuestion /> <span className="flex-1">Jump to what needs you</span> <Hint keys={['Alt', 'J']} />
          </Command.Item>
          <Command.Item className={itemClass} value="what is running now at work working home mission control inbox watches autopilot overview all chats dashboard status" onSelect={go(() => setView('now'))}>
            <Activity /> <span className="flex-1">See what is running</span> <Hint keys={['Ctrl', '0']} />
          </Command.Item>
          <Command.Item className={itemClass} value="what was made results library pictures images gallery finished pages documents earlier last week home" onSelect={go(() => setView('library'))}>
            <Images /> <span className="flex-1">See what was made</span>
          </Command.Item>
          <Command.Item className={itemClass} value="memory remembered remember learned cortex knowledge vault notes notebook obsidian map graph review" onSelect={go(() => setView('memory'))}>
            <BookOpen /> <span className="flex-1">Memory</span>
          </Command.Item>
          <Command.Item className={itemClass} value="add an account sign in new claude chatgpt gemini grok" onSelect={() => setModal({ kind: 'add-account' })}>
            <UserPlus /> Add an account
          </Command.Item>
          <Command.Item className={itemClass} value="quick ask bar small window question anywhere" onSelect={go(() => void api.quickOpen())}>
            <Zap /> <span className="flex-1">Quick ask, in a small bar</span> <Hint keys={['Alt', 'Shift', 'Space']} />
          </Command.Item>
          <Command.Item className={itemClass} value="settings preferences" onSelect={() => setModal({ kind: 'settings' })}>
            <Settings2 /> <span className="flex-1">Settings</span> <Hint keys={['Ctrl', ',']} />
          </Command.Item>
          {typed && (
            <>
              {anyBusy && (
                <Command.Item className={itemClass} value="stop everything all chats everyone cancel halt" onSelect={go(stopEverything)}>
                  <Square /> Stop everything
                </Command.Item>
              )}
              <Command.Item className={itemClass} value="change the model effort opus sonnet lead which model switch" onSelect={() => leadId && setModal({ kind: 'account', id: leadId })}>
                <SlidersHorizontal /> Change the model
              </Command.Item>
              <Command.Item className={itemClass} value="next chat switch go forward" onSelect={go(() => goStep(1))}>
                <ChevronDown /> <span className="flex-1">Next chat</span> <Hint keys={['Alt', '↓']} />
              </Command.Item>
              <Command.Item className={itemClass} value="previous chat switch go back" onSelect={go(() => goStep(-1))}>
                <ChevronUp /> <span className="flex-1">Previous chat</span> <Hint keys={['Alt', '↑']} />
              </Command.Item>
              <Command.Item className={itemClass} value="while you were away what happened overnight finished night summary" onSelect={go(openAway)}>
                <MoonStar /> While you were away
              </Command.Item>
              <Command.Item className={itemClass} value="when there is room later list wishes can wait unused allowance expires runs out overnight" onSelect={() => setModal({ kind: 'wishes' })}>
                <Moon /> When there is room
              </Command.Item>
              <Command.Item className={itemClass} value="going out tray outbox send mail post publish waiting approve" onSelect={() => setModal({ kind: 'outbox' })}>
                <ArrowUpFromLine /> Going out
              </Command.Item>
              <Command.Item className={itemClass} value="connect an app connectors mcp github gitlab supabase stripe notion slack integrations services tools" onSelect={() => openSettingsAt('Connectors')}>
                <Plug /> Connect an app
              </Command.Item>
              <Command.Item className={itemClass} value="set up browser plugin extension brave chrome connect pairing tabs" onSelect={() => setModal({ kind: 'browser-setup' })}>
                <Plug /> Browser extension
              </Command.Item>
              <Command.Item className={itemClass} value="import claude code codex gemini grok conductor sections folders projects conversations bring in elsewhere other apps" onSelect={() => setModal({ kind: 'import' })}>
                <FolderInput /> Go on with something from another app
              </Command.Item>
              <Command.Item className={itemClass} value="grok bot send work cloud routine webhook" onSelect={() => setModal({ kind: 'grok-bot' })}>
                <Bot /> Send work to Grok Bot
              </Command.Item>
              <Command.Item className={itemClass} value="theme dark light appearance" onSelect={go(() => void api.updateSettings({ theme: dark ? 'light' : 'dark' }))}>
                {dark ? <Sun /> : <Moon />} Switch to {dark ? 'light' : 'dark'} appearance
              </Command.Item>
              {!env.trial && (
                <Command.Item className={itemClass} value="try the demo team scripted show someone" onSelect={go(tryDemo)}>
                  <Users />
                  <span className="min-w-0 flex-1">
                    <span className="block">Try the demo team</span>
                    <span className="block truncate text-[12px] text-ink-3">A scripted team to show someone: restarts the app; your chats stay as they are</span>
                  </span>
                </Command.Item>
              )}
              <Command.Item className={itemClass} value="keyboard shortcuts keys help" onSelect={() => setModal({ kind: 'shortcuts' })}>
                <Keyboard /> Keyboard shortcuts
              </Command.Item>
            </>
          )}
        </Command.Group>

        {settingsFound.length > 0 && (
          <Command.Group heading="Settings">
            {settingsFound.map(({ setting }, i) => (
              <Command.Item key={setting.label} className={itemClass} value={`set ${i} ${setting.label}`} onSelect={() => openSetting(setting)}>
                <Settings2 /> <span className="min-w-0 flex-1 truncate">{setting.label}</span>
                <span className="shrink-0 text-[12px] text-ink-3">{setting.page}</span>
              </Command.Item>
            ))}
          </Command.Group>
        )}

        {chatId && (
          <Command.Group heading="This chat">
            {busyHere && (
              <Command.Item className={itemClass} value="stop all everyone cancel halt" onSelect={go(() => void api.stop(chatId))}>
                <Square /> Stop everyone in this chat
              </Command.Item>
            )}
            <Command.Item className={itemClass} value="ask on the side question while it works what is left why" onSelect={go(() => openSide(chatId))}>
              <MessageCircleQuestion /> <span className="flex-1">Ask on the side</span> <Hint keys={['Alt', 'Enter']} />
            </Command.Item>
            <Command.Item className={itemClass} value="go back to an earlier moment time machine history restore checkpoint changes undo versions compare replay files line of time" onSelect={go(() => void backInTime(chatId))}>
              <History /> Go back to an earlier moment
            </Command.Item>
            {typed && (
              <>
                <Command.Item className={itemClass} value="live view watch the work code terminal timeline replay what is it doing" onSelect={go(() => openWork())}>
                  <Radio /> <span className="flex-1">Live: watch the work</span> <Hint keys={['Ctrl', '2']} />
                </Command.Item>
                {hasResult && (
                  <Command.Item className={itemClass} value="result page preview open what the team made point at change compare" onSelect={go(() => { const s = useStage.getState(); s.set({ held: { ...s.held, [chatId]: 'picked' } }); setView('result') })}>
                    <AppWindow /> <span className="flex-1">Result: what the team made</span> <Hint keys={['Ctrl', '3']} />
                  </Command.Item>
                )}
                <Command.Item className={itemClass} value="where the time went what came out results how long replay" onSelect={go(() => openWork({ tab: 'summary' }))}>
                  <Timer /> <span className="flex-1">What came out, and where the time went</span>
                </Command.Item>
                <Command.Item className={itemClass} value="live screens browser computer watch screen sign in" onSelect={go(() => openWork({ tab: 'screens' }))}>
                  <MousePointerClick /> <span className="flex-1">Live: the screens agents use</span>
                </Command.Item>
                <Command.Item className={itemClass} value="team map flow communication who is talking to whom handoffs" onSelect={go(() => setView('flow'))}>
                  <Waypoints /> <span className="flex-1">Team: see how they work together</span> <Hint keys={['Ctrl', '4']} />
                </Command.Item>
                <Command.Item className={itemClass} value="sources pages cited links where the answer comes from research" onSelect={go(() => { const s = useStage.getState(); s.set({ held: { ...s.held, [chatId]: 'picked' } }); setView('sources') })}>
                  <Globe /> <span className="flex-1">Sources: what the answer stands on</span> <Hint keys={['Ctrl', '5']} />
                </Command.Item>
                <Command.Item className={itemClass} value="team view everyone side by side transcripts" onSelect={go(() => setView('team'))}>
                  <LayoutGrid /> <span className="flex-1">Everyone’s chats side by side</span>
                </Command.Item>
                <Command.Item className={itemClass} value="activity panel plan tasks changes files" onSelect={go(toggleInspector)}>
                  <PanelRight /> <span className="flex-1">Show or hide the activity panel</span> <Hint keys={['Ctrl', 'I']} />
                </Command.Item>
                <Command.Item className={itemClass} value="save export chat document markdown" onSelect={go(() => void api.exportChat(chatId).then((p) => p && toast('Saved the chat as a document.')))}>
                  <Download /> Save this chat as a document
                </Command.Item>
                <Command.Item className={itemClass} value="deliverables preview pages files documents" onSelect={() => setModal({ kind: 'deliverables', chatId })}>
                  <Files /> Deliverables
                </Command.Item>
                <Command.Item className={itemClass} value="studio plan film video launch director storyboard movie animation" onSelect={() => setModal({ kind: 'director', chatId })}>
                  <Clapperboard /> Studio · Plan a film
                </Command.Item>
                <Command.Item className={itemClass} value="studio review video clip movie film markers timing animation" onSelect={() => setModal({ kind: 'studio', chatId })}>
                  <Clapperboard /> Studio · Review video
                </Command.Item>
                <Command.Item className={itemClass} value="goal keep working until done set a goal" onSelect={go(() => seedComposer('/goal '))}>
                  <Target /> <span className="flex-1">Set a goal for this chat</span> <Hint keys={['Alt', 'G']} />
                </Command.Item>
                <Command.Item className={itemClass} value="loop repeat again timer schedule every start a loop" onSelect={go(() => seedComposer('/loop 15m '))}>
                  <Repeat /> <span className="flex-1">Start a loop</span> <Hint keys={['Alt', 'L']} />
                </Command.Item>
                <Command.Item
                  className={itemClass}
                  value="max pin unpin ultra mode strongest models effort"
                  onSelect={go(() => void run(api.setUltra(chatId, !chat?.ultra)))}
                >
                  <UltraGlyph size={16} /> {chat?.ultra ? 'Unpin Max for this chat' : 'Pin Max for this chat'}
                </Command.Item>
                {worktreesOn && (
                  <Command.Item
                    className={itemClass}
                    value="worktree worktrees copy of the project branch each task own review merge git"
                    onSelect={go(() => void run(api.setChatWorktrees(chatId, chat?.worktrees === false)))}
                  >
                    <GitBranch /> {chat?.worktrees === false ? 'Give coding tasks in this chat their own copy of the project' : 'Let coding tasks in this chat work in the project folder'}
                  </Command.Item>
                )}
                <Command.Item className={itemClass} value="pin unpin chat top" onSelect={go(() => void run(api.updateChat(chatId, { pinned: !chat?.pinned })))}>
                  {chat?.pinned ? <PinOff /> : <Pin />} {chat?.pinned ? 'Unpin this chat' : 'Pin this chat to the top'}
                </Command.Item>
              </>
            )}
          </Command.Group>
        )}

        {typed && accounts.length > 0 && (
          <Command.Group heading="Team">
            {accounts.map((a) => (
              <Command.Item key={a.id} className={itemClass} value={`teammate ${a.name}`} onSelect={() => setModal({ kind: 'account', id: a.id })}>
                <Orb account={a} size={16} /> {a.name}
              </Command.Item>
            ))}
          </Command.Group>
        )}

        {hits.length > 0 && (
          <Command.Group heading="Mentioned in chats" forceMount>
            {oneEach(hits).slice(0, 10).map((h, i) => {
              const a = h.accountId ? members[h.accountId] : undefined
              return (
                <Command.Item
                  key={`${h.chatId}-${i}`}
                  forceMount
                  className={cn(itemClass, 'h-auto items-start py-2')}
                  value={`hit ${i} ${h.snippet}`}
                  onSelect={go(() => void openChat(h.chatId, h.accountId))}
                >
                  <Orb account={a} size={16} className="mt-0.5" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] text-ink-3">
                      {h.title} · {relative(h.ts)}
                    </span>
                    <span className="line-clamp-2 block text-[13px] leading-snug">{plain(h.snippet)}</span>
                  </span>
                </Command.Item>
              )
            })}
          </Command.Group>
        )}
      </Command.List>
    </Command.Dialog>
  )
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[90] flex flex-col items-center gap-2">
      {toasts.map((t) => (
        <div key={t.id} className="no-drag pointer-events-auto flex max-w-[480px] animate-pop items-start gap-2.5 rounded-[12px] bg-ink py-2.5 pr-2 pl-3.5 text-[13px] text-inverse shadow-pop">
          {t.level === 'error' ? <CircleAlert className="mt-px size-4 shrink-0 text-[#ff8b80]" /> : t.level === 'warn' ? <Info className="mt-px size-4 shrink-0 text-[#f2c063]" /> : <Check className="mt-px size-4 shrink-0 opacity-70" />}
          <span className="selectable min-w-0 flex-1 leading-snug" title={t.level === 'info' ? undefined : friendlyError(t.text).details}>
            {t.level === 'info' ? t.text : friendlyError(t.text).text}
          </span>
          {t.action && (
            <button type="button" onClick={() => { dismiss(t.id); t.action!.run() }} className="shrink-0 rounded-[5px] px-1.5 font-semibold underline-offset-2 hover:underline">{t.action.label}</button>
          )}
          <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="flex size-5 shrink-0 items-center justify-center rounded-[5px] opacity-60 hover:opacity-100">
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}

export { inputClass }
