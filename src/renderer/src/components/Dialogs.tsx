import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Command } from 'cmdk'
import { KeptFolders } from './safe/KeptFolders'
import { AppWindow, Clapperboard, Files, History, Zap, ChevronRight } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { ArrowUpFromLine, Activity, MoonStar, Bot, Gauge, Globe, Monitor, ShieldCheck, SlidersHorizontal, Smartphone, Plug, LibraryBig, Radio, Timer, Check, ChevronDown, ChevronUp, CircleAlert, Download, FolderInput, Images, Info, Keyboard, LayoutGrid, MessageCircleQuestion, MessageSquare, Moon, MousePointerClick, PanelRight, Pin, PinOff, Repeat, Search, Settings2, ShieldQuestion, Square, SquarePen, Sun, Target, UserPlus, Users, Waypoints, X, GitBranch } from 'lucide-react'
import type { GoalCheck, ModelRecord, PermissionLevel, SearchHit, Settings, VaultInfo } from '@shared/types'
import { ROUND_PRESETS } from '@shared/auto'
import { TASK_LIMITS, limitsOf, type TaskLimits } from '@shared/runaway'
import { isBusy, leadOf, useStore } from '@/store'
import { useWhile } from '@/lib/while'
import { api, baseName, cn, PERMISSIONS, relative, tildify } from '@/lib/util'
import { openAway } from './away/state'
import { openWork } from './live/open'
import { useStage } from './stage/state'
import { goNeedsMe, goStep } from '@/lib/goto'
import { friendlyError } from '@/lib/friendlyError'
import { chime } from '@/lib/chime'
import { Button, Kbd, Modal, Row, Segmented, Tip, Toggle, inputClass } from './ui'
import { STORAGE_WORDS, StoragePanel } from './settings/Storage'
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
import { UpdateRowControls, useUpdateHint } from './UpdateUI'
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
    { value: '__new', label: 'Make a vault for Ensemble', hint: 'A new folder in Documents that Obsidian can open' },
    ...(path ? [{ value: '__none', label: 'No vault', hint: 'The team keeps only its own notebook' }] : []),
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
  useEffect(() => {
    if (open) void api.learning().then(setList, () => undefined)
    if (open) void api.paceKnown().then(setTimed, () => undefined)
  }, [open])
  const rows = list.filter((r) => r.done + r.failed + r.enough + r.weak + r.more > 0)
  return (
    <div className="py-3">
      <div className="flex items-baseline gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium">What it has learned</div>
          <div className="mt-0.5 text-[12px] leading-snug text-ink-3">After each task, whoever handed it out says whether the model was right for it. A model that keeps falling short stops getting that work; one that is always more than enough is swapped for a cheaper one. How long work takes is kept too, as numbers and never its words, so a new request can say how long it will take{timed ? ` (${timed} ${timed === 1 ? 'job' : 'jobs'} so far)` : ''}.</div>
        </div>
        {(rows.length > 0 || timed > 0) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void run(api.resetLearning()).then(() => { setList([]); setTimed(0) })}
          >
            Start over
          </Button>
        )}
      </div>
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
      ) : (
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
/** What was typed in the settings search box, lower case. Empty shows everything. */
const FindCtx = createContext('')
const SectionCtx = createContext('')
const plainWords = (s: string): string => s.toLowerCase().replace(/[’‘]/g, "'")
/** Every word typed is somewhere in the text. A curly quote counts as a straight one, and a plural finds its singular. */
const hits = (q: string, ...parts: (string | undefined)[]): boolean => {
  if (!q) return true
  const text = plainWords(parts.join(' '))
  return plainWords(q)
    .split(/\s+/)
    .every((w) => text.includes(w) || (w.length > 4 && /[^s]s$/.test(w) && text.includes(w.slice(0, -1))))
}

/**
 * A setting found by the search stays while the same words are in the box, even when using its control changes
 * the line that matched (a folder is picked, a mode is switched): it must not vanish under the hand that changed it.
 */
function useKept(q: string, hit: boolean): boolean {
  const kept = useRef<string | null>(null)
  if (hit) kept.current = q
  else if (kept.current !== q) kept.current = null
  return hit || (!!q && kept.current === q)
}

const COMPUTER_WORDS = 'operator computer linux wsl browser setup set up install space disk downloads remove virtual machine sandbox'
/**
 * The words people type for settings that other files draw (the Operator, Cortex, About), by the name the row
 * starts with. Rows drawn here carry theirs as `keywords`.
 */
const MORE_WORDS: [string, string][] = [
  ['Use the Operator', 'web agent errands tasks automation enable turn on api key book order shop'],
  ['Engine', 'status running start restart failed stopped'],
  ['Monthly spending limit', 'budget cost cap dollars money per month price spend maximum'],
  ['The model it thinks with', 'api key keys provider openai anthropic chatgpt sign in subscription connect brain'],
  ['The Operator’s computer', COMPUTER_WORDS],
  ['Use Cortex in', 'mcp connect integration tools server claude code codex cursor other apps external'],
  ['Ensemble', 'about version build number release which'],
  ['Licences', 'licenses license open source credits legal third party attribution notices'],
  ['Brain model', 'credits attribution licenses license creative commons graph'],
]
const wordsFor = (name: string): string => MORE_WORDS.filter(([k]) => name.startsWith(k)).map(([, w]) => w).join(' ')

/**
 * What the search leaves in view, counted from the page itself, since other files draw some of it. A block of
 * theirs that does not filter itself (a row without our mark) is matched here by its own text, and kept or set
 * aside. It is kept while the same words are typed, like any row.
 */
const looseKept = new WeakMap<Element, string>()
function sift(pane: HTMLElement, q: string): number {
  for (const b of pane.querySelectorAll<HTMLElement>('.srow:not([data-row]), .found:not([data-found])')) {
    const text = b.textContent || ''
    const hit = hits(q, b.closest('section')?.getAttribute('data-title') || '', text, wordsFor(text))
    if (hit) looseKept.set(b, q)
    else if (looseKept.get(b) !== q) looseKept.delete(b)
    b.hidden = !!q && !hit && looseKept.get(b) !== q
  }
  return q ? pane.querySelectorAll('.srow:not([hidden]), .found:not([hidden]):not(:empty)').length : 0
}

/** When the app stops a task that is going round in circles or has run past what it should: the limits a person can change. */
const LIMIT_ROWS: { key: keyof TaskLimits; label: string; hint: string; min: number; unit: string; words: string }[] = [
  { key: 'repeats', label: 'Same step repeated', hint: 'Stops a task that makes the same failing call, or leaves a file with the same contents, this many times in one turn. Raise it if the work really needs the repeats.', min: 2, unit: 'times', words: 'loop looping stuck circles retry retries runaway guard' },
  { key: 'failuresInRow', label: 'Steps failing in a row', hint: 'Stops a task when this many steps in a row fail.', min: 2, unit: 'steps', words: 'errors failures stuck retry retries runaway guard' },
  { key: 'steps', label: 'Steps in one task', hint: 'Tool steps over all of a task’s turns.', min: 1, unit: 'steps', words: 'maximum max tool calls long runaway guard' },
  { key: 'minutes', label: 'Time for one task', hint: 'Minutes of real work. Waiting for you, for others or for allowance does not count, and one step counts for 2 minutes at most.', min: 1, unit: 'minutes', words: 'timeout time limit duration maximum max long runaway guard' },
  { key: 'usd', label: 'Cost of one task', hint: 'Counted at API prices, also for work your plan covers. A cap on use, not a bill. 0 means no limit.', min: 0, unit: 'dollars', words: 'budget money price spend spending cap maximum max guard' },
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
        <SRow key={r.key} label={`Task limits: ${r.label}`} hint={r.hint} keywords={r.words}>
          <LimitBox value={limits[r.key]} min={r.min} label={r.label} onSave={(v) => void api.updateSettings({ taskLimits: { ...settings.taskLimits, [r.key]: v } })} />
          <span className="w-[68px] text-[12px] text-ink-3">{r.unit}</span>
        </SRow>
      ))}
      {changed && (
        <SRow label="Task limits: back to the usual" keywords="reset defaults default restore runaway guard" hint="The app stops a task that repeats itself, keeps failing, or runs past these. Put them all back to what they were.">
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
        keywords="git worktree worktrees branch branches checkout repository repo isolation parallel merge review conflicts"
        hint="Nobody overwrites anybody; you review each change. Git projects only."
      >
        <Toggle checked={on} onChange={(worktrees) => set({ worktrees })} label="Give each coding task its own copy of the project" />
      </SRow>
      {on && (
        <SRow label="Where the copies go" keywords="git worktree worktrees folder location path drive disk directory" hint={settings.worktreeRoot ? settings.worktreeRoot : 'Next to the project folder. Each copy is a full one.'}>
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
          keywords="git worktree worktrees disk space review"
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

const COPIES_WORDS = 'disk space free space storage full drive clean up cleanup worktree worktrees git stale old remove delete folders automatic bring back restore history'

/** Old work copies: whether they go by themselves, what there is and what went. */
function WorkCopyRows() {
  const chosen = useStore((s) => s.settings.cleanWorkCopies)
  const copies = useCopies()
  return (
    <>
      <SRow
        label="Clean up finished work copies"
        keywords={COPIES_WORDS}
        hint="Removes the copy a finished task worked in, once nobody has used it for this long. Unsaved changes are never removed. Work saved in your project stays there. Everything else in the copy is kept for 30 days, then deleted."
      >
        <Segmented<string>
          value={String(cleanDays(chosen))}
          onChange={(v) => void api.updateSettings({ cleanWorkCopies: v === 'null' ? null : Number(v) })}
          options={[{ value: 'null', label: 'Never' }, ...CLEAN_DAYS.map((d) => ({ value: String(d), label: `${d} days` }))]}
        />
      </SRow>
      <SRow wide label="Work copies" keywords={COPIES_WORDS} hint={copiesLine(copies)}>
        <CopiesPanel view={copies} />
      </SRow>
    </>
  )
}

/**
 * One setting: its name and a quiet line about it on the left, its control on the right. In a narrow pane the control
 * goes under the text, so nothing is squeezed or pushed out. It steps aside when the search does not match it, its
 * hint or its section's name. `wide` puts a row with several controls under its text at any width.
 */
function SRow({ keywords, wide, label, hint, children }: { keywords?: string; wide?: boolean; label: string; hint?: string; children: ReactNode }) {
  const q = useContext(FindCtx)
  const section = useContext(SectionCtx)
  const shown = useKept(q, hits(q, section, label, hint, keywords, wordsFor(label)))
  if (!shown) return null
  return (
    <div data-row className="srow grid grid-cols-1 items-center gap-x-8 gap-y-2.5 py-3.5 @min-[540px]/pane:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <div className="text-[13px] leading-snug font-medium text-ink">{label}</div>
        {hint && <div className="mt-1 max-w-[62ch] text-[12px] leading-[1.55] text-ink-3">{hint}</div>}
      </div>
      <div className={cn('flex min-w-0 flex-wrap items-center gap-2 @min-[540px]/pane:justify-end', wide && '@min-[540px]/pane:col-span-full @min-[540px]/pane:justify-start')}>{children}</div>
    </div>
  )
}

/**
 * A named group of rows, drawn as one card. While searching its name heads the matches, and it is hidden unless one
 * of its rows matches (settings.css decides that from the rows that are really on the page). `advanced` holds the
 * rows few people change: they wait behind one "Advanced" under the card, and a search looks through them too.
 */
function Section({ title, advanced, children }: { title: string; advanced?: ReactNode; children: ReactNode }) {
  const q = useContext(FindCtx)
  const [open, setOpen] = useState(false)
  const unfold = useContext(UnfoldCtx)
  useEffect(() => {
    if (unfold === title) setOpen(true)
  }, [unfold, title])
  const card = 'divide-y divide-line rounded-[14px] bg-surface px-4 shadow-[inset_0_0_0_1px_var(--line)]'
  return (
    <SectionCtx.Provider value={title}>
      <section id={`settings-${slug(title)}`} data-title={title} className="mt-6 first:mt-0">
        {q && <h3 className="mb-2 px-1 text-[12px] font-medium text-ink-3">{title}</h3>}
        <div className={card}>
          {children}
          {!!q && advanced}
        </div>
        {!q && advanced && (
          <>
            <button type="button" data-st-advanced aria-expanded={open} onClick={() => setOpen(!open)} className="mt-3 flex h-8 items-center gap-1.5 rounded-[8px] px-2 text-[12.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink">
              <ChevronRight aria-hidden className={cn('size-3.5 text-ink-3 transition-transform', open && 'rotate-90')} />
              Advanced
            </button>
            {open && <div className={cn(card, 'mt-1')}>{advanced}</div>}
          </>
        )}
      </section>
    </SectionCtx.Provider>
  )
}

/**
 * A block that is not a plain row (it draws its own heading or list): shown while searching only when `words` match.
 * `card` sets it in a card of its own; one that is already a card (or sits inside a section) is left bare.
 */
function Found({ words, id, card, className, children }: { words: string; id?: string; card?: boolean; className?: string; children: ReactNode }) {
  const q = useContext(FindCtx)
  if (!hits(q, words)) return null
  return (
    <div data-found id={id ? `settings-${id}` : undefined} className={cn('found scroll-mt-24', card && 'mt-6 first:mt-0 rounded-[14px] bg-surface px-4 shadow-[inset_0_0_0_1px_var(--line)]', className)}>
      {children}
    </div>
  )
}

/** The page open in Settings, set by the list of sections. */
const PageCtx = createContext('')

/** One page of Settings: its title and a line about it, then its groups. While searching every page is open and none has a title. */
function Page({ title, lede, children }: { title: string; lede: string; children: ReactNode }) {
  const q = useContext(FindCtx)
  const page = useContext(PageCtx)
  // A page that is not open is not drawn at all, so what it loads and what it polls waits until it is.
  if (!q && page !== title) return null
  return (
    <div data-page={slug(title)}>
      {!q && (
        <header className="mb-5">
          <h2 className="text-[20px] leading-tight font-semibold tracking-[-0.02em]">{title}</h2>
          <p className="mt-1.5 max-w-[56ch] text-[12.5px] leading-[1.55] text-ink-3">{lede}</p>
        </header>
      )}
      {children}
    </div>
  )
}

const SETTINGS_PAGES: SettingsPageInfo[] = [
  { id: 'General', icon: SlidersHorizontal },
  { id: 'Team', icon: Users },
  { id: 'Permissions', icon: ShieldCheck },
  { id: 'Operator', icon: Bot },
  { id: 'Models and allowance', icon: Gauge },
  { id: 'Video review', icon: Clapperboard },
  { id: 'Goals', icon: Target },
  { id: 'Browser and computer', icon: Globe },
  { id: 'Knowledge', icon: LibraryBig },
  { id: 'Phone and remote', icon: Smartphone },
  { id: 'On this computer', icon: Monitor },
  { id: 'About', icon: Info },
]

/** Where Settings opens next: the page it was left on, or the one an outside link asked for. */
let lastPage = 'General'
let askedPage: string | null = null
/** The page whose "Advanced" the same link wants open, because what it points at is in there. */
let askedAdvanced: string | null = null
const UnfoldCtx = createContext<string | null>(null)
/** Set while Settings is open: shows one of its pages there and then. */
let showPage: ((page: string) => void) | null = null

/** Opens Settings on one of its pages ("Operator", "Browser and computer", "Phone and remote"…). Any other name opens it where it was. `advanced`: also that section's Advanced, or the page's own. */
export function openSettingsAt(page: string, advanced: boolean | string = false): void {
  const known = SETTINGS_PAGES.some((p) => p.id === page)
  askedAdvanced = known && advanced ? (advanced === true ? page : advanced) : null
  // Already open: go there now, so the request is not left over for the next time Settings opens.
  if (known && showPage && useStore.getState().modal?.kind === 'settings') return showPage(page)
  if (known) askedPage = page
  useStore.getState().setModal({ kind: 'settings' })
}

export function SettingsDialog() {
  const launch = useStore(s => s.settings.launchAnimation) ?? !matchMedia('(prefers-reduced-motion: reduce)').matches
  const updateHint = useUpdateHint(useStore((s) => s.env.version))
  const open = useStore((s) => s.modal?.kind === 'settings')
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
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(lastPage)
  const [unfold, setUnfold] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const searching = !!find.trim()
  useEffect(() => {
    if (!open) {
      setFind('')
      return
    }
    // Opened again: where it was left, unless an outside link asked for a page.
    const next = askedPage || lastPage
    askedPage = null
    setUnfold(askedAdvanced)
    askedAdvanced = null
    setPage(next)
  }, [open])
  useEffect(() => {
    lastPage = page
  }, [page])
  // A hook for the screenshot run: an outside link's way in.
  useEffect(() => {
    if (!env.demo) return
    const w = window as unknown as { __settingsAt?: typeof openSettingsAt }
    w.__settingsAt = openSettingsAt
    return () => {
      delete w.__settingsAt
    }
  }, [env.demo])
  // How many settings the search left on the page: counted before the page is painted, so the line above the
  // results never says "none" over a list of them, and again whenever a row arrives late or steps aside.
  const query = find.trim().toLowerCase()
  useLayoutEffect(() => {
    const pane = scroller.current
    if (!pane) return
    const tally = (): void => setCount(sift(pane, query))
    tally()
    if (!query) return
    const watch = new MutationObserver(tally)
    watch.observe(pane, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [query, open])
  const go = (id: string): void => {
    setFind('')
    setPage(id)
  }
  useEffect(() => {
    showPage = (id) => {
      setUnfold(askedAdvanced)
      askedAdvanced = null
      go(id)
    }
    return () => {
      showPage = null
    }
  }, [])

  const footer = (
    <div className="flex flex-col gap-2 text-[12px] text-ink-3">
      <div className="flex items-center gap-2 px-1">
        <Logo size={16} />
        <span>Ensemble {env.version}</span>
        {env.demo && <span className="rounded-full bg-warn-soft px-2 py-px text-warn">Demo mode</span>}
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
    <Modal open={open} onClose={() => setModal(null)} title="Settings" width={960} bare tall>
      <FindCtx.Provider value={query}>
      <PageCtx.Provider value={page}>
      <UnfoldCtx.Provider value={unfold}>
      <SettingsShell pages={SETTINGS_PAGES} page={page} onPage={go} find={find} onFind={setFind} searching={searching} count={count} scroller={scroller} footer={footer}>
        <Page title="General" lede="How Ensemble looks, where new chats start, and how it talks to you.">
        <Section title="General" advanced={<>
          <SRow label="Full-screen animation for Go crazy" keywords="effects motion animations launch send go crazy" hint="Plays when you send with Go crazy. Off by default if you reduce motion.">
            <Toggle checked={launch} onChange={(launchAnimation) => set({ launchAnimation })} label="Full-screen animation for Go crazy" />
          </SRow>
          <SRow label="Name chats automatically" keywords="titles rename naming" hint="The lead writes each chat a short title.">
            <Toggle checked={settings.smartTitles} onChange={(smartTitles) => set({ smartTitles })} label="Name chats automatically" />
          </SRow>
        </>}>
          <SRow label="Appearance" keywords="theme dark mode light mode night colour color look system auto">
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
          <SRow label="Default folder" keywords="new chats start directory path project location working directory workspace where" hint={settings.defaultCwd ? tildify(settings.defaultCwd, env.home) : 'New chats start in the folder you used last.'}>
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
          <SRow label="Open the work beside the chat" keywords="live result preview split side by side panel stage automatic open by itself" hint="Live opens when work starts, the Result when it ends.">
            <Toggle checked={settings.autoStage !== false} onChange={(autoStage) => set({ autoStage })} label="Open the work beside the chat" />
          </SRow>
          <SRow label="Show files, code and checks" keywords="details technical answer end of a job fold open always record programmer" hint="At the end of a job they stand open in the answer. Off, one line says what there is and opens them.">
            <Toggle checked={!!settings.showDetails} onChange={(showDetails) => set({ showDetails })} label="Show files, code and checks" />
          </SRow>
          <SRow label="Suggest my next message" keywords="suggestions autocomplete follow-up predict prompt completion" hint="After a reply, the lead offers a next message. Tab takes it.">
            <Toggle checked={settings.suggestions} onChange={(suggestions) => set({ suggestions })} label="Suggest my next message" />
          </SRow>
          <SRow label="Notifications" keywords="notify alerts desktop ping banner tell me" hint="Tells you when work ends or needs you while you are elsewhere.">
            <Toggle checked={settings.notifications} onChange={(notifications) => set({ notifications })} label="Notifications" />
          </SRow>
          <SRow label="Notice sounds" keywords="sound audio chime mute quiet silent beep notice finished needs you" hint="A soft sound with a notice: one when work is finished, another when it needs you.">
            <Toggle checked={settings.sounds !== false} onChange={(sounds) => { set({ sounds }); if (sounds) chime('done') }} label="Notice sounds" />
          </SRow>
          {launch && (
            <SRow label="Sound" keywords="audio mute volume noise quiet silent sfx launch sound go crazy" hint="Plays when a Go crazy job starts and fills the screen.">
              <Toggle checked={settings.launchSound !== false} onChange={(launchSound) => set({ launchSound })} label="Sound" />
            </SRow>
          )}
          <SRow
            wide
            label="Voice"
            keywords="speech dictation dictate microphone mic talk speak language transcribe transcription speech to text spoken commands new chat pin max unpin max make this a goal"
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
        </Page>

        <Page title="Team" lede="Who leads, how many helpers the lead may start, and what the team remembers between chats.">
        <Section title="Team" advanced={<>
          <SRow label="Quick replies" keywords="fast short chat effort progress light conversation"
            hint="In Auto, small talk and short questions get a quick, light answer.">
            <Toggle checked={settings.quickReplies !== false} onChange={(quickReplies) => set({ quickReplies })} label="Quick replies" />
          </SRow>
          <SRow label="Know my projects" keywords="code index search files map find context faster start"
            hint="Agents start at the files a request is about. Kept on this computer.">
            <Toggle checked={settings.projectMap !== false} onChange={(projectMap) => set({ projectMap })} label="Know my projects" />
          </SRow>
          <SRow label="Keep a way back" keywords="undo changes restore files time machine copies take back"
            hint="Lets you take back what a request changed. The copies stay on this computer for 14 days. Switching it off deletes them.">
            <Toggle checked={settings.keepUndo !== false} onChange={(keepUndo) => set({ keepUndo })} label="Keep a way back" />
          </SRow>
          <SRow label="Always keep these folders" keywords="protect folder copies backup restore put back safe delete outside"
            hint="Whatever a job is, a file here is copied before an agent changes it, and deleting here always asks you. What a program changes by itself is not seen.">
            <KeptFolders />
          </SRow>
          <SRow label="Save tasks in case of a crash" keywords="protect handoffs recovery crash retry deduplicate tasks disk failure"
            hint="Saves each task first and asks before redoing a cut-off one. A bit slower.">
            <Toggle checked={settings.protectedHandoffs === true} onChange={(protectedHandoffs) => set({ protectedHandoffs })} label="Save tasks in case of a crash" />
          </SRow>
          <SRow label="Notice when an agent goes in circles" keywords="loop stuck repeat same error failing test step back second look"
            hint="An agent repeating a failing step is asked to step back and rethink.">
            <Toggle checked={settings.noticeCircles !== false} onChange={(noticeCircles) => set({ noticeCircles })} label="Notice when an agent goes in circles" />
          </SRow>
          <SRow label="Ask before work runs side by side" keywords="review parallel work swarm plan group approval tasks sign-ins branches worktrees"
            hint="You approve who does what, and which files, before coding tasks start together.">
            <Toggle checked={settings.parallelWork === true} onChange={(parallelWork) => set({ parallelWork })} label="Ask before work runs side by side" />
          </SRow>
          <SRow label="Agents one agent may start" keywords="subagents helpers depth nested fan out limit maximum" hint="How many helpers one helper may start of its own.">
            <Picker<string>
              value={String(settings.maxPerAgent)}
              width={170}
              options={['1', '2', '3', '4', '6', '8'].map((v) => ({ value: v, label: v === '1' ? '1 agent' : `${v} agents` }))}
              onChange={(v) => set({ maxPerAgent: Number(v) })}
            />
          </SRow>
          <SRow label="Keep team talk light" keywords="messages chatter usage tokens cheaper questions" hint="Teammates ask each other quick questions on their lightest model.">
            <Toggle checked={settings.lightTalk} onChange={(lightTalk) => set({ lightTalk })} label="Keep team talk light" />
          </SRow>
          <SRow label="Read finished reports together" keywords="results wait batch slow fast speed allowance" hint="Saves some allowance; your answer comes a little later.">
            <Toggle checked={!!settings.holdReports} onChange={(holdReports) => set({ holdReports })} label="Read finished reports together" />
          </SRow>
        </>}>
          <SRow label="Team lead" keywords="leader default account main who answers" hint="Who you talk to. The lead plans and hands work to the others.">
            <Picker value={lead?.id || null} options={accounts.filter((a) => a.enabled).map((a) => ({ value: a.id, label: a.name }))} onChange={(leadId) => set({ leadId })} placeholder="Nobody yet" />
          </SRow>
          <SRow wide label="Use idle accounts" keywords="automatic routing balance spare worker Google sign in provider"
            hint="Gives work to accounts that are free, to save the lead’s allowance.">
            <PlacementPreview enabled={settings.idleAccounts === true} change={(idleAccounts) => set({ idleAccounts })} />
          </SRow>
          <div>
          <SRow label="Extra agents per chat" keywords="subagents helpers parallel spawn how many concurrency limit maximum" hint="How many helpers a chat may start. They use your allowance.">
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
          <SRow label="Shared memory" keywords="remember memories forget context" hint="The team remembers things from one chat to the next.">
            <Toggle checked={settings.memoryEnabled} onChange={(memoryEnabled) => set({ memoryEnabled })} label="Shared memory" />
          </SRow>
        </Section>
        </Page>

        <Page title="Permissions" lede="How much the team may do without checking with you.">
        <Section title="Permissions">
          <SRow label="New chats start with" keywords={`default permission approval approve confirm safety sandbox access level privacy security ${PERMISSIONS.map((p) => `${p.label} ${p.hint}`).join(' ')}`} hint="Each chat can change this under its message box.">
            <Picker<PermissionLevel> value={settings.defaultPermission} width={300} options={PERMISSIONS.map((p) => ({ value: p.value, label: p.label, hint: p.hint }))} onChange={(defaultPermission) => set({ defaultPermission })} />
          </SRow>
          <SRow
            label="At full access, ask me before spending money"
            keywords="pay payments purchase buy order card checkout approve approval confirm"
            hint="On by default. Turned off, the Operator pays by itself, after a second model has checked."
          >
            <Toggle checked={settings.fullAccessAsk?.spend !== false} onChange={(spend) => set({ fullAccessAsk: { ...settings.fullAccessAsk, spend } })} label="At full access, ask me before spending money" />
          </SRow>
          <SRow
            label="At full access, ask me before sending messages in my name"
            keywords="email mail post posts sms approve approval confirm"
            hint="On by default. Turned off, emails and posts that fit the errand go out without asking."
          >
            <Toggle checked={settings.fullAccessAsk?.send !== false} onChange={(send) => set({ fullAccessAsk: { ...settings.fullAccessAsk, send } })} label="At full access, ask me before sending messages in my name" />
          </SRow>
        </Section>
        </Page>

        <Page title="Operator" lede="The teammate that runs errands on the web, with a computer and browser of its own.">
        <OperatorSettings Section={Section} Row={SRow}
          showComputer={hits(query, COMPUTER_WORDS)} />
        </Page>

        <Page title="Models and allowance" lede="Which model each account runs, what happens when allowance runs short, and the limits on one task.">
        <Section title="Models and allowance" advanced={<>
          <WorktreeRows />
          <TaskLimitRows />
          <Found words="what it has learned learning models allowance rated ratings task cheaper falling short start over reset history"><LearnedRow /></Found>
        </>}>
          <SRow
            label="Choose models by allowance"
            keywords="automatic model selection picker quota usage rate limit tokens"
            hint="Each account steps down to a lighter model when its allowance runs short."
          >
            <Toggle checked={settings.smartModels} onChange={(smartModels) => set({ smartModels })} label="Choose models by allowance" />
          </SRow>
          <SRow
            label="Hand over when an account runs out"
            keywords="handover failover fallback switch accounts quota rate limit usage limit takeover"
            hint="The work moves to another account by itself. Off, you are asked."
          >
            <Toggle checked={settings.handover !== false} onChange={(handover) => set({ handover })} label="Hand over when an account runs out" />
          </SRow>
          <SRow
            label="Saving allowance"
            keywords="economy saver save most ensemble decides best quality cheaper cheap budget tokens usage cost mode"
            hint={
              settings.economy === 'quality'
                ? 'Every agent runs the strongest model it can afford. Uses allowance fastest.'
                : settings.economy === 'saver'
                  ? 'The lead keeps the strongest model, agents it hands work to run the mid-sized one, their helpers the smallest.'
                  : 'The lead runs the strongest model, agents it hands work to a step below. Ensemble adjusts that as it learns.'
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
        </Page>

        <Page title="Video review" lede="Choose what to share in each message. Nothing here grants access to your files.">
          <Found words="video and sound native review clip mp4 webm full timeline + sound 512 MB film Astra GPT-6.3 ChatGPT OpenAI upload media audio access picture reviewers model" card>
            <VideoProfiles />
          </Found>
          <Section title="Review progress">
            <SRow label="Keep progress during review" keywords="native video sound timeline crash resume restart checkpoints labels time"
              hint="A long video review shows its progress and can carry on after a crash.">
              <Toggle checked={settings.reviewCheckpoints === true} onChange={(reviewCheckpoints) => set({ reviewCheckpoints })} label="Keep progress during review" />
            </SRow>
          </Section>
          <Found words="sound files voice audio music wav mp3 listen let it hear native review soundtrack hearing" card>
            <SoundFiles />
          </Found>
          <Found words="video and sound youtube yt public links captions Gemini media review Google API key audio connector" card>
            <OnlineMedia openBrowser={() => go('Browser and computer')} />
          </Found>
        </Page>

        <Page title="Goals" lede="How long a goal runs and who decides it is met.">
        <Section title="Goals">
          <SRow label="Rounds before it stops and asks" keywords="loop iterations repeat maximum limit how long keep going" hint="How often the lead retries an unfinished goal before asking you.">
            <Picker<string>
              value={String(settings.goalRounds ?? 12)}
              width={180}
              options={ROUND_PRESETS.map((n) => ({ value: String(n), label: `${n} rounds`, hint: n === 12 ? 'Usual' : n >= 50 ? 'Uses allowance quickly' : undefined }))}
              onChange={(v) => set({ goalRounds: Number(v) })}
            />
          </SRow>
          <SRow label="Who says a goal is met" keywords="checker verify verification judge review done complete finished fresh" hint="Who decides, after each reply, that the goal is done.">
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
        </Page>

        <Page title="Browser and computer" lede="What the team may use to get things done on the web and on this computer.">
        <Section title="Browser and computer">
          <SRow label="Give the team a browser" keywords="web internet built-in browsing websites automation" hint={env.canBrowse ? 'For sites that need clicking or signing in. You can watch and take over.' : 'Not available in this build.'}>
            <Toggle checked={settings.browser && env.canBrowse} onChange={(browser) => set({ browser })} label="Give the team a browser" />
          </SRow>
          <SRow label="Let the team use this computer" keywords="computer use desktop control remote apps off ask first always privacy security" hint={env.canControl ? 'Your real mouse, keyboard and screen. Esc stops it.' : 'Not available on this computer.'}>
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
            keywords="brave chrome extension your browser tabs pair pairing code off ask first always profile logins privacy security"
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
        </Section>

        <Found id="your-browser" words="your browser brave chrome extension pair pairing code tabs disconnect reload">
          <YourBrowserCard setting={settings.yourBrowser} />
        </Found>

        {env.canBrowse && settings.browser && (
          <Found card className="[&>div]:border-t-0" words="sites signed in browser cookies sign-ins forget logins log out logout sign out sessions passwords websites privacy security">
            <SignedInSites />
          </Found>
        )}
        </Page>

        <Page title="Knowledge" lede="The notes the team reads before it works and writes to afterwards.">
        <Section title="Knowledge">
          <SRow
            label="Vault"
            keywords="obsidian notes markdown folder library knowledge base cortex choose"
            hint={vault ? `About ${vault.notes.toLocaleString()} notes. The team searches them before it works${vault.guide ? ` and follows ${vault.guide}` : ''}.` : 'A folder of notes, such as an Obsidian vault, that the team reads before it works.'}
          >
            <VaultPicker />
          </SRow>
          <SRow label="Recall from the vault" keywords="search notes memory context remember lookup" hint="Agents get the notes that bear on a task before they start.">
            <Toggle checked={!!vault && settings.recall} onChange={(recall) => vault && set({ recall })} label="Recall from the vault" />
          </SRow>
          <SRow label="Keep a note of every chat" keywords="chat notes summary summaries log history journal" hint="Notes what was asked and done, under Ensemble/Chats. Free.">
            <Toggle checked={!!vault && settings.chatNotes} onChange={(chatNotes) => vault && set({ chatNotes })} label="Keep a note of every chat" />
          </SRow>
          <SRow label="Write down what it learns" keywords="notes research decisions automatically save journal" hint="Saves research and decisions to the vault after big jobs.">
            <Toggle checked={!!vault && settings.vaultNotes === 'auto'} onChange={(on) => vault && set({ vaultNotes: on ? 'auto' : 'ask' })} label="Write down what it learns" />
          </SRow>
          <CortexConnectRows Row={SRow} />
        </Section>
        </Page>

        <Page title="Phone and remote" lede="Follow the team and answer its questions from a phone you have paired.">
        <Found card className="st-remote" id="phone-and-remote" words="phone and remote encrypted page pair device qr code access from anywhere mobile iphone android tablet away privacy security">
          <RemoteSection />
        </Found>
        </Page>

        <Page title="On this computer" lede="How Ensemble behaves alongside the rest of your computer.">
        <Section title="Storage" advanced={<WorkCopyRows />}>
          <Found words={STORAGE_WORDS}><div data-row><StoragePanel /></div></Found>
        </Section>
        <Section title="On this computer">
          <SRow label="Software updates" keywords={`check for updates download install restart version later release notes upgrade automatic latest${mac ? ' mac downloads apple silicon intel dmg' : ''}`} hint={updateHint}>
            <UpdateRowControls />
          </SRow>
          <SRow label="Keep working when the window is closed" keywords="background tray menu bar minimize minimise close quit exit keep running hide" hint={mac ? 'Stays in the menu bar so work can finish. Command+Q quits.' : 'Stays in the system tray so work can finish.'}>
            <Toggle checked={settings.keepRunning} onChange={(keepRunning) => set({ keepRunning })} label="Keep working when the window is closed" />
          </SRow>
          <SRow label="Ask from anywhere" keywords="quick bar ask bring up ensemble hotkey global keyboard shortcuts keys summon show window quick open" hint={`${mac ? 'Option' : 'Alt'} + Shift + Space opens Quick ask over any app.`}>
            <Toggle checked={settings.globalHotkey} onChange={(globalHotkey) => set({ globalHotkey })} label="Ask from anywhere" />
          </SRow>
          <SRow label={loginLabel} keywords="startup start up autostart auto start boot login log in launch at login run at startup" hint="Ensemble starts with your computer.">
            <Toggle checked={settings.launchAtLogin} onChange={(launchAtLogin) => set({ launchAtLogin })} label={loginLabel} />
          </SRow>
        </Section>
        </Page>

        <Page title="About" lede="Which version this is, and who made what it is built on.">
        <AboutLicences Section={Section} Row={SRow} />
        </Page>
      </SettingsShell>
      </UnfoldCtx.Provider>
      </PageCtx.Provider>
      </FindCtx.Provider>
    </Modal>
  )
}

/** Every key there is, by where it works. */
const SHORTCUTS: { where: string; keys: { keys: string[]; what: string; desktopControl?: boolean }[] }[] = [
  {
    where: 'Anywhere in Ensemble',
    keys: [
      { keys: ['Ctrl', 'K'], what: 'Search chats and commands' },
      { keys: ['Ctrl', 'N'], what: 'New chat' },
      { keys: ['Alt', 'J'], what: 'Jump to what is waiting for you' },
      { keys: ['Space'], what: 'See the thing you point at large, and back' },
      { keys: ['Alt', '↓'], what: 'Next chat' },
      { keys: ['Alt', '↑'], what: 'Previous chat' },
      { keys: ['Ctrl', '0'], what: 'Mission control' },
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
      { keys: ['Ctrl', '1'], what: 'Chat' },
      { keys: ['Ctrl', '2'], what: 'Live: watch the work' },
      { keys: ['Ctrl', '3'], what: 'Result: what the team made' },
      { keys: ['Ctrl', '4'], what: 'Team: who is talking to whom' },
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
      <Dialog.Description className="sr-only">Find a chat or run a command</Dialog.Description>
      <div className="flex h-[52px] items-center gap-3 border-b border-line px-4">
        <Search className="size-[17px] text-ink-3" />
        <Command.Input
          value={query}
          onValueChange={setQuery}
          placeholder="Search chats or type a command"
          className="selectable h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-3"
        />
      </div>
      <Command.List className="max-h-[52vh] overflow-y-auto p-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3">
        <Command.Empty className="px-3 py-8 text-center text-[13px] text-ink-3">Nothing matches that.</Command.Empty>

        {chats.length > 0 && (
          <Command.Group heading={query.trim() ? 'Chats' : 'Recent chats'}>
            {chats.slice(0, query ? 50 : 6).map((c) => (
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
          <Command.Item className={itemClass} value="quick ask bar small window question anywhere" onSelect={go(() => void api.quickOpen())}>
            <Zap /> <span className="flex-1">Quick ask, in a small bar</span> <Hint keys={['Alt', 'Shift', 'Space']} />
          </Command.Item>
          <Command.Item className={itemClass} value="needs me waiting for you ok approval inbox jump next" onSelect={go(goNeedsMe)}>
            <ShieldQuestion /> <span className="flex-1">Jump to what is waiting for you</span> <Hint keys={['Alt', 'J']} />
          </Command.Item>
          <Command.Item className={itemClass} value="next chat switch go forward" onSelect={go(() => goStep(1))}>
            <ChevronDown /> <span className="flex-1">Next chat</span> <Hint keys={['Alt', '↓']} />
          </Command.Item>
          <Command.Item className={itemClass} value="previous chat switch go back" onSelect={go(() => goStep(-1))}>
            <ChevronUp /> <span className="flex-1">Previous chat</span> <Hint keys={['Alt', '↑']} />
          </Command.Item>
          <Command.Item className={itemClass} value="mission control now working overview all chats dashboard" onSelect={go(() => setView('now'))}>
            <Activity /> <span className="flex-1">Mission control: every chat being worked on</span> <Hint keys={['Ctrl', '0']} />
          </Command.Item>
          <Command.Item className={itemClass} value="while you were away what happened overnight finished night summary" onSelect={go(openAway)}>
            <MoonStar /> While you were away: what happened since you left
          </Command.Item>
          <Command.Item className={itemClass} value="going out tray outbox send mail post publish waiting approve" onSelect={() => setModal({ kind: 'outbox' })}>
            <ArrowUpFromLine /> Going out
          </Command.Item>
          <Command.Item className={itemClass} value="connectors mcp github supabase stripe search integrations services tools" onSelect={() => setModal({ kind: 'connectors' })}>
            <Plug /> Connectors
          </Command.Item>
          <Command.Item className={itemClass} value="set up browser plugin extension brave chrome connect pairing tabs" onSelect={() => setModal({ kind: 'browser-setup' })}>
            <Plug /> Browser extension
          </Command.Item>
          <Command.Item className={itemClass} value="import claude code codex gemini grok conductor sections folders projects conversations bring in elsewhere other apps" onSelect={() => setModal({ kind: 'import' })}>
            <FolderInput /> Go on with something from another app
          </Command.Item>
          <Command.Item className={itemClass} value="library pictures images gallery" onSelect={go(() => setView('library'))}>
            <Images /> Library
          </Command.Item>
          <Command.Item className={itemClass} value="cortex knowledge vault notes memory notebook obsidian" onSelect={go(() => setView('memory'))}>
            <LibraryBig /> Cortex: notes, review and the graph
          </Command.Item>
          <Command.Item className={itemClass} value="add account sign in" onSelect={() => setModal({ kind: 'add-account' })}>
            <UserPlus /> Add an account
          </Command.Item>
          <Command.Item className={itemClass} value="grok bot send work cloud routine webhook" onSelect={() => setModal({ kind: 'grok-bot' })}>
            <Bot /> Send work to Grok Bot
          </Command.Item>
          <Command.Item className={itemClass} value="settings preferences" onSelect={() => setModal({ kind: 'settings' })}>
            <Settings2 /> <span className="flex-1">Settings</span> <Hint keys={['Ctrl', ',']} />
          </Command.Item>
          <Command.Item className={itemClass} value="settings video review sound native review Astra timeline audio YouTube access" onSelect={() => openSettingsAt('Video review')}>
            <Clapperboard /> Video review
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
        </Command.Group>

        {chatId && (
          <Command.Group heading="This chat">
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
            <Command.Item className={itemClass} value="go back to an earlier moment time machine history restore checkpoint changes undo versions compare replay files line of time" onSelect={go(() => void backInTime(chatId))}>
              <History /> Go back to an earlier moment
            </Command.Item>
            <Command.Item className={itemClass} value="ask on the side question while it works what is left why" onSelect={go(() => openSide(chatId))}>
              <MessageCircleQuestion /> <span className="flex-1">Ask on the side</span> <Hint keys={['Alt', 'Enter']} />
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
            {busyHere && (
              <Command.Item className={itemClass} value="stop all everyone cancel halt" onSelect={go(() => void api.stop(chatId))}>
                <Square /> Stop everyone in this chat
              </Command.Item>
            )}
          </Command.Group>
        )}

        {accounts.length > 0 && (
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
