import { useMemo } from 'react'
import { Ellipsis, ListChecks, ListTodo, Moon, Pin, Timer, X } from 'lucide-react'
import type { Account, Pace, WorkMode } from '@shared/types'
import { selectedModel } from '@shared/astra'
import { useStore } from '@/store'
import { cn } from '@/lib/util'
import { Kbd, Menu, MenuItem, MenuLabel, MenuSeparator, MenuStrip } from '../../ui'
import { nameList } from '../../team/model'
import { MODE_ICON, Pill, SubMenu } from './bits'
import { READY_IN, readyLabel } from './extras'
import { ModelPill } from './ModelPill'
import { PRIMARY_MODES, SPECIALIST_MODES, activeMode, modeHint, modeLabel, pickMode, pillLabel, type ModeChoice, type ModeState } from './modes'

const icon = (m: WorkMode) => {
  const I = MODE_ICON[m]
  return <I className="size-[15px]" strokeWidth={1.75} />
}

export interface Speeds {
  /** How many faster steps there are: none, one, or more. */
  steps: number
  /** Whose agents they are for. */
  names: string[]
  /** What the provider says of the first step. */
  says: string
}

/** The faster speeds the team's plans include, or null when every account runs at one speed only. */
export function useSpeeds(): Speeds | null {
  const accounts = useStore((s) => s.accounts)
  const statuses = useStore((s) => s.statuses)
  return useMemo(() => {
    const on = accounts.filter((a) => a.enabled && !a.spawned && a.provider !== 'operator' && statuses[a.id]?.state === 'ready')
    const fast = on.flatMap((a) => {
      const inside = (selectedModel(statuses[a.id]?.models, a.model)?.speeds || []).filter((s) => !s.extra)
      return inside.length ? [{ name: a.name, inside }] : []
    })
    if (!fast.length) return null
    return { steps: Math.max(...fast.map((f) => f.inside.length)), names: fast.map((f) => f.name), says: fast[0].inside[0].description?.trim().replace(/\.$/, '') || '' }
  }, [accounts, statuses])
}

/** One setting of the menu that is a few steps side by side, and what the chosen one means. */
function StripRow({ label, says, ...strip }: { label: string; says?: string; value: string; options: { value: string; label: string; says?: string }[]; onPick(value: string): void }) {
  return (
    <div className="px-2.5 py-1">
      <div className="flex items-center gap-3">
        <span className="w-[54px] shrink-0 text-[12.5px] text-ink-2">{label}</span>
        <MenuStrip label={label} {...strip} className="min-w-0 flex-1" />
      </div>
      {/* On a low window the whole menu matters more than these lines. */}
      {says && <p role="status" className="max-w-[320px] pt-1.5 pb-0.5 pl-[66px] text-[11.5px] leading-snug text-ink-3 [@media(max-height:780px)]:sr-only">{says}</p>}
    </div>
  )
}

/**
 * How the next message is worked on, in one place: Auto, Quick or Max, how soon it should be ready, and under "More
 * ways" the particular ones, with what belongs to the whole chat (Max pinned, which is its Ultra switch, Alt+U; its
 * speed). The way and the time go back to usual once the message is sent; speed and pin stay.
 */
export function HowPill({ mode, onChange, ultra, onUltra, chooseResult, speeds, pace, onPace, decides, onDecides, fresh, readyIn, onReadyIn, onRoom, model }: {
  mode: WorkMode
  onChange(m: WorkMode): void
  ultra: boolean
  onUltra(on: boolean): void
  chooseResult?: () => void
  speeds: Speeds | null
  pace: Pace | null
  onPace(pace: Pace | null): void
  /** "You decide" for this chat: no questions, and a list of what was chosen. */
  decides: boolean
  onDecides(on: boolean): void
  /** There is no chat yet, so no line under the box that says it is on: the button does. */
  fresh: boolean
  readyIn: number | null
  onReadyIn(minutes: number | null): void
  /** Puts what is in the box on the list of what can wait. Absent where no account has a plan; `empty`: nothing is written yet. */
  onRoom?: { put(): void; empty: boolean }
  /** Whose model it is, where it can be chosen for this message. */
  model?: { account: Account; strongest: boolean }
}) {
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
  // A chat kept at a speed nobody offers any more runs at the usual one, and says so by not naming it.
  const speed = speeds ? pace : null
  const label = pillLabel(state) + (speed ? ` · ${speed === 'fastest' && speeds!.steps > 1 ? 'Fastest' : 'Fast'}` : '') + (decides && fresh ? ' · You decide' : '')
  return (
    <Menu
      side="top"
      width={320}
      trigger={
        // Max and Go crazy wear Max's colours, as the composer's ring does; the other ways the accent.
        <Pill
          on={active !== 'chat'}
          className={cn(maxLook && 'cu-pill font-semibold')}
          icon={<Icon className={cn('size-[14px] shrink-0', maxLook && 'cu-icon')} strokeWidth={maxLook ? 2 : 1.75} />}
          aria-label={'Way of working: ' + label.replace(' · Fast', ', fast') + (ultra && !maxLook ? ', Max stays pinned' : '')}
        >
          {maxLook ? <span className="cu-text">{label}</span> : label}
          {/* Direct or another way for this message, with Max still pinned for the chat: a small pin says so. */}
          {ultra && !maxLook && <Pin aria-hidden className="cu-icon ml-0.5 inline size-[11px] -translate-y-px" strokeWidth={2.25} />}
        </Pill>
      }
    >
      <MenuLabel>{ultra ? 'Max is pinned for this chat' : 'How to work on this message'}</MenuLabel>
      {PRIMARY_MODES.map(item)}
      <SubMenu
        icon={specialist ? icon(active) : <Ellipsis className="size-[15px]" strokeWidth={1.75} />}
        label="More ways"
        value={specialist ? <span className="text-accent">{modeLabel(active)}</span> : undefined}
        aria={'More ways of working' + (specialist ? ', ' + modeLabel(active) + ' chosen' : '')}
        width={318}
      >
        <MenuLabel>For this message</MenuLabel>
        {SPECIALIST_MODES.map(item)}
        {chooseResult && <MenuItem icon={<ListTodo className="size-[15px]" strokeWidth={1.75} />} hint="When you know what you want back" onSelect={chooseResult}>Name the result</MenuItem>}
        <MenuSeparator />
        <MenuLabel>For this chat</MenuLabel>
        <MenuItem icon={<Pin className="size-[15px]" strokeWidth={1.75} />} checked={ultra} hint={modeHint('pin', state)} onSelect={() => choose('pin')}>
          <span className="flex items-center gap-2">
            {ultra ? 'Max pinned' : 'Pin Max'} <Kbd>Alt+U</Kbd>
          </span>
        </MenuItem>
        <MenuItem icon={icon('gocrazy')} checked={mode === 'gocrazy'} disabled={!ultra} hint={modeHint('gocrazy', state)} onSelect={() => choose('gocrazy')}>
          {modeLabel('gocrazy')}
        </MenuItem>
        {speeds && (
          <StripRow
            label="Speed"
            value={speed === 'fastest' && speeds.steps < 2 ? 'fast' : speed ?? ''}
            options={[{ value: '', label: 'Standard' }, { value: 'fast', label: 'Fast' }, ...(speeds.steps > 1 ? [{ value: 'fastest', label: 'Fastest' }] : [])]}
            onPick={(v) => onPace(v === 'fast' || v === 'fastest' ? v : null)}
            says={speed ? `${nameList(speeds.names)}: ${speeds.says || 'the same models, for more allowance'}` : undefined}
          />
        )}
      </SubMenu>
      {/* People look here first for the model. It stands under + too, where it was. */}
      {model && <ModelPill row account={model.account} strongest={model.strongest} />}
      <MenuSeparator />
      <MenuItem icon={<ListChecks className="size-[15px]" strokeWidth={1.75} />} checked={decides} hint="No questions in this chat. The team chooses, and lists what it chose" onSelect={() => onDecides(!decides)}>
        You decide
      </MenuItem>
      <MenuSeparator />
      {onRoom && (
        <MenuItem icon={<Moon className="size-[15px]" strokeWidth={1.75} />} disabled={onRoom.empty} hint={onRoom.empty ? 'Write first what can wait' : 'Goes on your list, for allowance that would run out unused'} onSelect={onRoom.put}>
          When there is room
        </MenuItem>
      )}
      <StripRow
        label="Ready in"
        value={String(readyIn ?? '')}
        options={READY_IN.map((r) => ({ value: String(r.minutes ?? ''), label: r.label, says: r.minutes ? `Ready in about ${r.label}` : 'No time limit' }))}
        onPick={(v) => onReadyIn(v ? Number(v) : null)}
        says={readyIn ? 'The team plans for it. Nothing is cut off.' : undefined}
      />
    </Menu>
  )
}

/** The time asked for this message, where it can be seen and taken off again. */
export function ReadyChip({ minutes, onClear }: { minutes: number; onClear(): void }) {
  return (
    <span className="ml-0.5 flex h-6 shrink-0 animate-pop items-center gap-1 rounded-full bg-accent-soft pr-0.5 pl-2 text-[11.5px] font-medium whitespace-nowrap text-accent">
      <Timer aria-hidden className="size-3 shrink-0" strokeWidth={2.1} />
      <span className="sr-only">Ready in </span>{readyLabel(minutes)}
      <button type="button" aria-label="No time limit" onClick={onClear} className="flex size-5 items-center justify-center rounded-full opacity-70 transition-opacity hover:opacity-100">
        <X className="size-3" strokeWidth={2.1} />
      </button>
    </span>
  )
}
