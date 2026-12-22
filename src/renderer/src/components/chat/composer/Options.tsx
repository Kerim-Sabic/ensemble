import { useRef, useState } from 'react'
import { CalendarClock, ChevronRight, Ellipsis, Hourglass, Pin, Repeat, Target, Timer, UserCheck, X } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { Account, WorkMode } from '@shared/types'
import { EVERY_PRESETS, ROUND_PRESETS, everyLabel, parseEvery } from '@shared/auto'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Kbd, Menu, MenuItem, MenuLabel, MenuSeparator, Tip } from '../../ui'
import { Orb } from '../../Orb'
import { CHECKS, RUN_LIMITS, TIME_LIMITS, paceLabel, type Extras } from './extras'
import { InlineField, MODE_ICON, Pill } from './bits'
import { PRIMARY_MODES, SPECIALIST_MODES, activeMode, modeHint, modeLabel, pickMode, pillLabel, type ModeChoice, type ModeState } from './modes'

const icon = (m: WorkMode) => {
  const I = MODE_ICON[m]
  return <I className="size-[15px]" strokeWidth={1.75} />
}

/**
 * How the lead goes about the next message: Auto, Direct or Max, the specialised ways one level down,
 * and Max pinned for the whole chat (the chat's Ultra switch, Alt+U). The message's way goes back to
 * Auto once it is sent; the pin stays until it is turned off.
 */
export function ModePill({ mode, onChange, ultra, onUltra, chooseResult }: { mode: WorkMode; chooseResult?: () => void; onChange(m: WorkMode): void; ultra: boolean; onUltra(on: boolean): void }) {
  const state: ModeState = { mode, pinned: ultra }
  const active = activeMode(state)
  const Icon = MODE_ICON[active]
  const choose = (c: ModeChoice) => {
    const next = pickMode(c, state)
    if (next.pinned !== ultra) onUltra(next.pinned)
    onChange(next.mode)
  }
  const item = (m: WorkMode) => (
    <MenuItem key={m} icon={icon(m)} checked={m === active} hint={modeHint(m, state)} onSelect={() => choose(m)}>
      {modeLabel(m)}
    </MenuItem>
  )
  const specialist = SPECIALIST_MODES.includes(active) || active === 'gocrazy'
  const maxLook = active === 'ultra' || active === 'gocrazy'
  return (
    <Menu
      side="top"
      width={316}
      trigger={
        // Max and Go crazy wear Max's colours, as the composer's ring does; the other ways the accent.
        <Pill
          on={active !== 'chat'}
          className={cn(maxLook && 'cu-pill font-semibold')}
          icon={<Icon className={cn('size-[14px] shrink-0', maxLook && 'cu-icon')} strokeWidth={maxLook ? 2 : 1.75} />}
          aria-label={'Way of working: ' + pillLabel(state) + (ultra && !maxLook ? ', Max stays pinned' : '')}
        >
          {maxLook ? <span className="cu-text">{pillLabel(state)}</span> : pillLabel(state)}
          {/* Direct or another way for this message, with Max still pinned for the chat: a small pin says so. */}
          {ultra && !maxLook && <Pin aria-hidden className="cu-icon ml-0.5 inline size-[11px] -translate-y-px" strokeWidth={2.25} />}
        </Pill>
      }
    >
      <MenuLabel>{ultra ? 'Max is pinned for this chat' : 'Way of working for this message'}</MenuLabel>
      {PRIMARY_MODES.map(item)}
      {chooseResult && <MenuItem icon={<Target className="size-[15px]" />} hint="Answer, software, video or checks" onSelect={chooseResult}>Choose a result</MenuItem>}
      <DropdownMenu.Sub>
        <DropdownMenu.SubTrigger
          aria-label={'More ways of working' + (specialist ? ', ' + modeLabel(active) + ' chosen' : '')}
          className="flex min-h-8 cursor-default items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-[13px] text-ink outline-none data-[highlighted]:bg-hover data-[state=open]:bg-hover"
        >
          <span className="flex size-4 items-center justify-center text-ink-3">
            {specialist ? icon(active) : <Ellipsis className="size-[15px]" strokeWidth={1.75} />}
          </span>
          <span className="min-w-0 flex-1 truncate">More ways</span>
          {specialist && <span className="truncate text-[12px] text-accent">{modeLabel(active)}</span>}
          <ChevronRight className="size-3.5 shrink-0 text-ink-4" />
        </DropdownMenu.SubTrigger>
        <DropdownMenu.Portal>
          <DropdownMenu.SubContent
            sideOffset={6}
            alignOffset={-4}
            collisionPadding={10}
            className="no-drag z-[71] max-h-[70vh] w-[300px] max-w-[85vw] animate-pop overflow-y-auto rounded-[12px] bg-raised p-1 shadow-pop outline-none"
          >
            <MenuLabel>For this message</MenuLabel>
            {SPECIALIST_MODES.map(item)}
            <MenuSeparator />
            <MenuLabel>Uses allowance very fast</MenuLabel>
            <MenuItem icon={icon('gocrazy')} checked={mode === 'gocrazy'} disabled={!ultra} hint={modeHint('gocrazy', state)} onSelect={() => choose('gocrazy')}>
              {modeLabel('gocrazy')}
            </MenuItem>
          </DropdownMenu.SubContent>
        </DropdownMenu.Portal>
      </DropdownMenu.Sub>
      <MenuSeparator />
      <MenuItem icon={<Pin className="size-[15px]" strokeWidth={1.75} />} checked={ultra} hint={modeHint('pin', state)} onSelect={() => choose('pin')}>
        <span className="flex items-center gap-2">
          {ultra ? 'Max pinned' : 'Pin Max'} <Kbd>Alt+U</Kbd>
        </span>
      </MenuItem>
    </Menu>
  )
}

const RowTitle = ({ kind }: { kind: 'goal' | 'loop' }) => {
  const Icon = kind === 'goal' ? Target : Repeat
  return (
    <span className="flex h-7 shrink-0 items-center gap-1.5 pr-1 pl-1 text-[12.5px] font-semibold text-accent">
      <Icon className="size-[14px]" strokeWidth={2} />
      {kind === 'goal' ? 'Goal' : 'Loop'}
    </span>
  )
}

const Close = ({ label, onClick }: { label: string; onClick(): void }) => (
  <Tip label={label} side="top">
    <button type="button" aria-label={label} onClick={onClick} className="absolute top-2.5 right-2.5 flex size-7 items-center justify-center rounded-[8px] text-ink-4 transition-colors hover:bg-hover hover:text-ink">
      <X className="size-3.5" />
    </button>
  </Tip>
)

/** The settings of a goal about to be started: how to tell it is done, and how far it may go. */
export function GoalOptions({
  x,
  set,
  onSubmit,
  onDone,
  replaces,
  lead,
  notLead,
}: {
  x: Extras
  set(patch: Partial<Extras>): void
  onSubmit(): void
  /** Hands the keyboard back to the message. */
  onDone(): void
  /** The chat already has a goal under way. */
  replaces: boolean
  lead?: Account
  /** Someone other than the lead is selected: the goal goes to the lead all the same. */
  notLead: boolean
}) {
  const settings = useStore((s) => s.settings)
  const rounds = x.rounds ?? settings.goalRounds ?? 12
  const check = x.check ?? settings.goalCheck ?? 'fresh'
  const limit = TIME_LIMITS.find((t) => t.minutes === x.minutes) || TIME_LIMITS[0]
  const presets = ROUND_PRESETS.includes(rounds) ? ROUND_PRESETS : [...ROUND_PRESETS, rounds].sort((a, b) => a - b)

  return (
    <div className="relative pt-2.5 pr-11 pl-3">
      <div className="flex flex-wrap items-center gap-1">
        <RowTitle kind="goal" />
        <Menu
          side="top"
          width={220}
          trigger={
            <Pill icon={<Hourglass className="size-[13px] shrink-0" strokeWidth={1.75} />} aria-label="Rounds">
              {rounds} rounds
            </Pill>
          }
        >
          <MenuLabel>Most rounds before it stops and asks</MenuLabel>
          {presets.map((n) => (
            <MenuItem key={n} checked={n === rounds} onSelect={() => set({ rounds: n })} hint={n === (settings.goalRounds ?? 12) ? 'Your usual' : undefined}>
              {n} rounds
            </MenuItem>
          ))}
        </Menu>
        <Menu
          side="top"
          width={200}
          trigger={
            <Pill icon={<CalendarClock className="size-[13px] shrink-0" strokeWidth={1.75} />} aria-label="Time limit">
              {limit.minutes ? `Up to ${limit.label}` : limit.label}
            </Pill>
          }
        >
          <MenuLabel>Stop after</MenuLabel>
          {TIME_LIMITS.map((t) => (
            <MenuItem key={t.label} checked={t.minutes === x.minutes} onSelect={() => set({ minutes: t.minutes })}>
              {t.label}
            </MenuItem>
          ))}
        </Menu>
        <Menu
          side="top"
          width={270}
          trigger={
            <Pill icon={<UserCheck className="size-[13px] shrink-0" strokeWidth={1.75} />} aria-label="Who checks">
              {CHECKS[check].label}
            </Pill>
          }
        >
          <MenuLabel>Who says it is done</MenuLabel>
          {(['fresh', 'self'] as const).map((c) => (
            <MenuItem key={c} checked={c === check} hint={CHECKS[c].hint} onSelect={() => set({ check: c })}>
              {CHECKS[c].label}
            </MenuItem>
          ))}
        </Menu>
        <InlineField
          label="Done when"
          value={x.doneWhen}
          onChange={(doneWhen) => set({ doneWhen })}
          placeholder="optional, e.g. all tests pass"
          onEnter={onSubmit}
          onEscape={onDone}
          className="ml-1 min-w-[180px] flex-1 basis-[240px]"
        />
      </div>
      <Close label="Not a goal" onClick={() => set({ kind: null })} />
      {(replaces || (notLead && lead)) && (
        <div className="flex items-center gap-1.5 pt-1.5 pl-1.5 text-[11.5px] text-ink-3">
          {notLead && lead && (
            <span className="flex items-center gap-1">
              Goes to <Orb account={lead} size={12} /> <span className="font-medium text-ink-2">{lead.name}</span>, who leads this chat
            </span>
          )}
          {notLead && lead && replaces && <span className="text-ink-4">·</span>}
          {replaces && <span>Replaces the current goal</span>}
        </div>
      )}
    </div>
  )
}

/** The settings of a loop about to be started: how often, until when, how many times. */
export function LoopOptions({ x, set, onSubmit, onDone }: { x: Extras; set(patch: Partial<Extras>): void; onSubmit(): void; onDone(): void }) {
  const keepRunning = useStore((s) => s.settings.keepRunning)
  const run = useStore((s) => s.run)
  const [custom, setCustom] = useState<string | null>(null)
  const [bad, setBad] = useState(false)
  const field = useRef<HTMLInputElement>(null)

  const openCustom = (): void => {
    setCustom(x.every && !EVERY_PRESETS.some((p) => p.ms === x.every) ? everyLabel(x.every).replace(/^every /, '').replace(/\s+/g, '') : '')
    setBad(false)
    // The menu hands focus back to its button as it closes; take it after that.
    setTimeout(() => field.current?.focus(), 40)
  }
  const commit = (): boolean => {
    if (custom === null) return true
    if (!custom.trim()) {
      setCustom(null)
      return true
    }
    const ms = parseEvery(custom)
    if (!ms) {
      setBad(true)
      return false
    }
    set({ every: ms })
    setCustom(null)
    return true
  }

  return (
    <div className="relative pt-2.5 pr-11 pl-3">
      <div className="flex flex-wrap items-center gap-1">
        <RowTitle kind="loop" />
        {custom !== null ? (
          <Tip label={bad ? 'Write it like 10m, 2h or 1d (at least a minute)' : 'Like 10m, 90m, 2h or 1d'} side="top">
            <label
              className={cn(
                'flex h-7 w-[132px] shrink-0 items-center gap-1.5 rounded-[8px] bg-surface-2 px-2.5 text-[12.5px] shadow-[inset_0_0_0_1px_var(--line)]',
                bad ? 'shadow-[inset_0_0_0_1px_var(--bad)]' : 'focus-within:shadow-[inset_0_0_0_1px_var(--line-2),0_0_0_3px_color-mix(in_oklab,var(--a2)_16%,transparent)]',
              )}
            >
              <span className="text-ink-3">Every</span>
              <input
                ref={field}
                value={custom}
                placeholder="10m"
                spellCheck={false}
                aria-label="Custom pace"
                onChange={(e) => {
                  setCustom(e.target.value)
                  setBad(false)
                }}
                onBlur={() => void commit()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (commit()) onDone()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    setCustom(null)
                    onDone()
                  }
                }}
                className="selectable w-full min-w-0 bg-transparent text-ink outline-none placeholder:text-ink-4"
              />
            </label>
          </Tip>
        ) : (
          <Menu
            side="top"
            width={210}
            trigger={
              <Pill icon={<Timer className="size-[13px] shrink-0" strokeWidth={1.75} />} aria-label="How often">
                {paceLabel(x.every)}
              </Pill>
            }
          >
            <MenuLabel>How often it runs</MenuLabel>
            {EVERY_PRESETS.map((p) => (
              <MenuItem key={p.label} checked={p.ms === x.every} hint={p.ms === null ? 'The lead says when the next run is due' : undefined} onSelect={() => set({ every: p.ms })}>
                {p.label}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem checked={!!x.every && !EVERY_PRESETS.some((p) => p.ms === x.every)} hint="Type it, like 10m, 2h or 1d" onSelect={openCustom}>
              {x.every && !EVERY_PRESETS.some((p) => p.ms === x.every) ? paceLabel(x.every) : 'Another pace'}
            </MenuItem>
          </Menu>
        )}
        <Menu
          side="top"
          width={190}
          trigger={
            <Pill icon={<Hourglass className="size-[13px] shrink-0" strokeWidth={1.75} />} aria-label="Most runs">
              {x.maxRuns ? `Up to ${x.maxRuns} runs` : 'No run limit'}
            </Pill>
          }
        >
          <MenuLabel>Stop after</MenuLabel>
          {RUN_LIMITS.map((n) => (
            <MenuItem key={n ?? 0} checked={n === x.maxRuns} onSelect={() => set({ maxRuns: n })}>
              {n ? `${n} runs` : 'No limit'}
            </MenuItem>
          ))}
        </Menu>
        <InlineField
          label="Stop when"
          value={x.until}
          onChange={(until) => set({ until })}
          placeholder="optional, e.g. the deploy is live"
          onEnter={onSubmit}
          onEscape={onDone}
          className="ml-1 min-w-[180px] flex-1 basis-[240px]"
        />
      </div>
      <Close label="Not a loop" onClick={() => set({ kind: null })} />
      {!keepRunning && (
        <div className="flex flex-wrap items-center gap-x-2 pt-1.5 pl-1.5 text-[11.5px] text-ink-3">
          <span>Loops run only while Ensemble is open.</span>
          <button type="button" onClick={() => void run(api.updateSettings({ keepRunning: true }))} className="font-medium text-ink-2 underline decoration-line-2 underline-offset-2 transition-colors hover:text-ink hover:decoration-ink-3">
            Keep it running in the tray
          </button>
        </div>
      )}
    </div>
  )
}
