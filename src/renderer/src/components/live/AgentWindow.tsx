import { memo, useCallback, useMemo } from 'react'
import { AlarmClock, Check, Hand, MessageCircleQuestion, MessageSquareText, PenLine, Radio, Sparkle, Square, X } from 'lucide-react'
import type { Account, Item } from '@shared/types'
import { agentKey, useStore } from '@/store'
import { accentVars, api, cn, duration } from '@/lib/util'
import { labelOf, sceneOf, trailOf, type Label, type Mark, type Scene } from '@/lib/scene'
import { useStreamed } from '@/lib/streams'
import { rendered } from '@/lib/perf'
import { Orb } from '../Orb'
import { IconButton, Tip } from '../ui'
import { ICONS } from '../chat/ToolRows'
import { revealItem } from '../chat/Transcript'
import { Since } from '../team/parts'
import type { Fact } from '../team/facts'
import { hiddenOf, liveOf, useLiveVersion } from './feed'
import { Blank, SceneView } from './SceneView'

const EMPTY: Item[] = []

export function useNames(): (id: string) => string {
  const members = useStore((s) => s.members)
  return useCallback((id: string) => members[id]?.name || 'a teammate', [members])
}

/** What an agent's window shows, now or at a moment. `steps`: only what it makes, runs and reads. */
export function useScene(chatId: string, id: string, at: number | null, small?: boolean, steps?: boolean): { scene: Scene | null; items: Item[]; v: number } {
  const key = agentKey(chatId, id)
  const items = useStore((s) => s.items[key]) || EMPTY
  const v = useLiveVersion(key, small ? 220 : 0)
  const nameOf = useNames()
  const scene = useMemo(
    () => sceneOf(items, at === null ? { live: liveOf, hidden: hiddenOf(key), nameOf, steps } : { at, nameOf }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, v, at, nameOf, key, steps],
  )
  return { scene, items, v }
}

export function LabelIcon({ icon, className }: { icon: Label['icon']; className?: string }) {
  const p = { className, strokeWidth: 1.8 }
  if (icon === 'think') return <Sparkle {...p} />
  if (icon === 'answer') return <MessageSquareText {...p} />
  if (icon === 'need') return <Hand {...p} />
  if (icon === 'brief') return <PenLine {...p} />
  if (icon === 'ask') return <MessageCircleQuestion {...p} />
  const Icon = ICONS[icon]
  return <Icon {...p} />
}

/** "+42 −3". */
export function Counts({ plus, minus, className }: { plus?: number; minus?: number; className?: string }) {
  if (!plus && !minus) return null
  return (
    <span className={cn('tabular shrink-0 font-medium', className)}>
      {!!plus && <span className="text-ok">+{plus}</span>}
      {!!plus && !!minus && ' '}
      {!!minus && <span className="text-bad">−{minus}</span>}
    </span>
  )
}

/** How it stands, in a word: a turning dot while it goes on, a tick when it worked. */
function State({ label, scene, at }: { label: Label; scene: Scene; at: number | null }) {
  const time =
    scene.kind !== 'terminal' ? null : scene.state === 'running' ? at === null ? <Since at={scene.since} /> : <span className="tabular">{duration(at - scene.since)}</span> : scene.ms !== undefined && scene.ms >= 1000 ? <span className="tabular">{duration(scene.ms)}</span> : null
  if (!label.word && !time) return null
  return (
    <span className="lv-state" data-state={label.state}>
      {label.state === 'live' ? <i /> : label.state === 'done' ? scene.kind === 'terminal' && <Check className="size-3" strokeWidth={2.6} /> : label.state === 'failed' ? <X className="size-3" strokeWidth={2.6} /> : <Hand className="size-3" strokeWidth={2.2} />}
      {label.word}
      {time}
    </span>
  )
}

/** The bar over what is shown: which file, which command, which search. */
function Bar({ label, scene, at }: { label: Label; scene: Scene; at: number | null }) {
  return (
    <div className="lv-bar">
      <LabelIcon icon={label.icon} className="size-3.5 shrink-0 text-ink-3" />
      <span className={cn('min-w-0 flex-1 truncate', label.mono && scene.kind !== 'terminal' ? 'font-mono text-[12px]' : 'text-[12.5px] font-medium')}>
        {label.dir && <span className="text-ink-4">{label.dir}</span>}
        {scene.kind === 'terminal' ? 'Terminal' : label.title}
      </span>
      <Counts plus={label.plus} minus={label.minus} className="font-mono text-[12px]" />
      <State label={label} scene={scene} at={at} />
    </div>
  )
}

/** The model's latest thought, under whatever it is doing. */
function Thought({ items, at }: { items: Item[]; at: number | null }) {
  const it = useMemo(() => {
    for (let i = items.length - 1, n = 0; i >= 0 && n < 60; i--) {
      const x = items[i]
      if (at !== null && x.ts > at) continue
      n++
      if (x.kind === 'thinking' && (x.text.trim() || x.streaming)) return x
      if (x.kind === 'turn' || x.kind === 'user' || x.kind === 'peer') return null
    }
    return null
  }, [items, at])
  if (!it) return null
  return <ThoughtText key={it.id} item={it} live={at === null} />
}

function ThoughtText({ item, live }: { item: Extract<Item, { kind: 'thinking' }>; live: boolean }) {
  const text = useStreamed(item.id, item.text, item.streaming)
  const words = text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
  if (!words) return null
  const on = live && !!item.streaming
  return (
    <div className="lv-thought" data-live={on || undefined}>
      <Sparkle className="mt-[3px] size-3 shrink-0" strokeWidth={2} />
      <div className="lv-thought-box">
        <p>{words.length > 520 ? `…${words.slice(-519)}` : words}</p>
      </div>
    </div>
  )
}

const Chip = memo(function Chip({ mark, last, onLook }: { mark: Mark; last: boolean; onLook?(id: string): void }) {
  const Icon = ICONS[mark.icon]
  return (
    <button type="button" className="lv-chip" data-state={mark.state} data-last={last || undefined} onClick={onLook ? () => onLook(mark.id) : undefined} title={mark.text}>
      <Icon className="size-3 shrink-0" strokeWidth={1.9} />
      <span className={cn('truncate', mark.state === 'running' && 'shimmer-text')}>{mark.text}</span>
      {mark.note && <MarkNote text={mark.note} />}
    </button>
  )
})

export function MarkNote({ text }: { text: string }) {
  const parts = /^(\+\d+)? ?(−\d+)?$/.exec(text)
  if (parts) return <span className="tabular shrink-0">{parts[1] && <span className="text-ok">{parts[1]}</span>}{parts[1] && parts[2] && ' '}{parts[2] && <span className="text-bad">{parts[2]}</span>}</span>
  return <span className={cn('tabular shrink-0', /failed$/.test(text) ? 'text-bad' : 'text-ok')}>{text}</span>
}

/** The steps that led here, the latest at the right. */
function Trail({ items, at, max, v, onLook }: { items: Item[]; at: number | null; max: number; v: number; onLook?(id: string): void }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const marks = useMemo(() => trailOf(items, max, at ?? undefined, liveOf), [items, max, at, v])
  if (!marks.length) return null
  return (
    <div className="lv-trail">
      {/* The newest first in the page and last on screen, so it is the oldest that run out of room. */}
      {[...marks].reverse().map((m, i) => (
        <Chip key={m.id} mark={m} last={i === 0} onLook={onLook} />
      ))}
    </div>
  )
}

/** The large window: one agent, what it is making, what it thinks, and the steps that led here. */
export const Stage = memo(function Stage({
  chatId, account, lead, fact, at, cwd, pinned, steps, onFollow, onLook,
}: {
  chatId: string
  account: Account
  lead: boolean
  fact?: Fact
  at: number | null
  cwd?: string
  /** The person chose this window, so it stays. */
  pinned: boolean
  /** Its steps have a list of their own beside it. */
  steps?: boolean
  onFollow?(): void
  onLook(id: string): void
}) {
  rendered('LiveStage')
  const { scene, items, v } = useScene(chatId, account.id, at)
  const label = scene && labelOf(scene, cwd, lead)
  const setFocus = useStore((s) => s.setFocus)
  const setView = useStore((s) => s.setView)
  const idle = at === null && fact && fact.status !== 'working' && fact.status !== 'needs'
  const waiting = at === null && fact?.status === 'working' && /^Waiting for /.test(fact.now)
  return (
    <section className="lv-stage" style={accentVars(account.accent)} aria-label={`${account.name}'s window`}>
      <header className="lv-head">
        <Orb account={account} size={24} live={at === null ? fact?.status === 'working' && !waiting : true} phase={at === null && fact?.status === 'needs' ? 'waiting' : undefined} />
        <span className="shrink-0 text-[14px] font-semibold tracking-[-0.005em]">{account.name}</span>
        {lead && <span className="-ml-1 shrink-0 text-[11.5px] text-ink-3">Lead</span>}
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-3">{idle || waiting ? fact.now : fact?.task}</span>
        {fact?.model && <span className="lv-model">{fact.model}</span>}
        {pinned && onFollow && (
          <Tip label="Show whoever is at work, as before">
            <button type="button" onClick={onFollow} className="lv-follow">
              <Radio className="size-3" strokeWidth={2.2} />
              Follow the work
            </button>
          </Tip>
        )}
        {at === null && fact?.status === 'working' && !waiting && (
          <IconButton label={`Stop ${account.name}`} onClick={() => void api.stop(chatId, account.id)}>
            <Square className="size-2.5 fill-current" strokeWidth={0} />
          </IconButton>
        )}
        <IconButton
          label={`Open ${account.name}'s chat`}
          onClick={() => {
            setFocus(account.id)
            setView('chat')
            if (scene) revealItem(chatId, account.id, scene.id)
          }}
        >
          <MessageSquareText className="size-[15px]" />
        </IconButton>
      </header>
      <div className="lv-window">
        {scene && label && <Bar label={label} scene={scene} at={at} />}
        <div className="lv-body">{scene ? <SceneView scene={scene} chatId={chatId} accountId={account.id} now={at === null} /> : <Blank>{at === null ? <span className="shimmer-text">{fact?.now || 'Getting started'}</span> : 'Not at work yet'}</Blank>}</div>
      </div>
      {!(scene?.kind === 'words') && <Thought items={items} at={at} />}
      {steps ? <div className="h-3 shrink-0" /> : <Trail items={items} at={at} max={8} v={v} onLook={onLook} />}
    </section>
  )
})

/** A small window: enough to see what an agent is at, and a click away from the large one. */
export const Tile = memo(function Tile({ chatId, account, lead, fact, at, cwd, onPick, number }: { chatId: string; account: Account; lead: boolean; fact?: Fact; at: number | null; cwd?: string; onPick(id: string): void; number?: number }) {
  rendered('LiveTile')
  const { scene } = useScene(chatId, account.id, at, true)
  const label = scene && labelOf(scene, cwd, lead)
  const need = scene?.kind === 'need'
  return (
    <button type="button" className="lv-tile" data-need={need || undefined} style={accentVars(account.accent)} onClick={() => onPick(account.id)} aria-label={`${account.name}${label ? `: ${label.word} ${label.title}` : ''}. Show large`} aria-keyshortcuts={number ? String(number) : undefined}>
      <span className="lv-tile-head">
        <Orb account={account} size={16} live={!need} phase={need ? 'waiting' : undefined} />
        <span className="shrink-0 font-medium text-ink">{account.name}</span>
        {lead && <span className="shrink-0 text-[11px] text-ink-3">Lead</span>}
        <span className={cn('min-w-0 flex-1 truncate text-ink-3', label?.mono && 'font-mono text-[11px]')}>{label ? label.title || label.word : fact?.now}</span>
        {label && (label.plus || label.minus) ? <Counts plus={label.plus} minus={label.minus} className="font-mono text-[11px]" /> : label && scene && scene.kind === 'terminal' ? <State label={label} scene={scene} at={at} /> : null}
      </span>
      <span className="lv-tile-body">{scene ? <SceneView scene={scene} small chatId={chatId} accountId={account.id} now={at === null} /> : <Blank><span className="shimmer-text">{fact?.now || 'Getting started'}</span></Blank>}</span>
    </button>
  )
})

/** Someone with nothing going on: a line, not a window. */
export const RestRow = memo(function RestRow({ account, lead, fact, line, onPick }: { account: Account; lead: boolean; fact?: Fact; line?: string; onPick(id: string): void }) {
  const said = line ?? fact?.now ?? ''
  const status = fact?.status
  return (
    <button type="button" className="lv-rest" onClick={() => onPick(account.id)} style={accentVars(account.accent)}>
      <Orb account={account} size={16} live={false} phase={status === 'problem' ? 'error' : undefined} />
      <span className="shrink-0 font-medium text-ink-2">{account.name}</span>
      {lead && <span className="shrink-0 text-[11px] text-ink-3">Lead</span>}
      <span className={cn('min-w-0 flex-1 truncate text-right', status === 'problem' ? 'text-bad' : 'text-ink-3')}>{said}</span>
      {(status === 'done' || /^Done/.test(said)) && <Check className="size-3 shrink-0 text-ok" strokeWidth={2.6} />}
      {status === 'queued' && <AlarmClock className="size-3 shrink-0 text-ink-4" />}
    </button>
  )
})
