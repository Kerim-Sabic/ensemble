import { memo, useCallback, useMemo } from 'react'
import { AlarmClock, Check, Hand, MessageCircleQuestion, MessageSquareText, PenLine, Radio, Sparkle, Square, X } from 'lucide-react'
import type { Account, Item } from '@shared/types'
import type { Shown } from '@shared/preview'
import { agentKey, useStore, workingIn } from '@/store'
import { accentVars, api, cn, duration } from '@/lib/util'
import { labelOf, sceneOf, trailOf, type Label, type Mark, type Scene } from '@/lib/scene'
import { useStreamed, wroteOf } from '@/lib/streams'
import { rendered } from '@/lib/perf'
import { Orb } from '../Orb'
import { IconButton, Tip } from '../ui'
import { ICONS } from '../chat/ToolRows'
import { revealItem } from '../chat/Transcript'
import { Since, useEachSecond } from '../team/parts'
import { roughTime } from '@shared/command-times'
import type { Fact } from '../team/facts'
import { pictureOf } from '../result/cards'
import { hiddenOf, liveOf, useLiveVersion } from './feed'
import { Blank, SceneView } from './SceneView'

const EMPTY: Item[] = []
const NOTHING: Shown[] = []

/** Everybody's name by id: the same object for as long as no name changed, however often the agents themselves do. */
let namesFor: Record<string, Account> | null = null
let names: Record<string, string> = {}
function namesOf(members: Record<string, Account>): Record<string, string> {
  if (members === namesFor) return names
  namesFor = members
  const ids = Object.keys(members)
  if (ids.length === Object.keys(names).length && ids.every((id) => names[id] === members[id].name)) return names
  return (names = Object.fromEntries(ids.map((id) => [id, members[id].name])))
}

export function useNames(): (id: string) => string {
  const by = useStore((s) => namesOf(s.members))
  return useCallback((id: string) => by[id] || 'a teammate', [by])
}

/** What an agent's window shows, now or at a moment. `steps`: only what it makes, runs and reads. */
export function useScene(chatId: string, id: string, at: number | null, small?: boolean, steps?: boolean, before?: boolean): { scene: Scene | null; items: Item[]; v: number } {
  const key = agentKey(chatId, id)
  const items = useStore((s) => s.items[key]) || EMPTY
  const v = useLiveVersion(key, small ? 220 : 0)
  const nameOf = useNames()
  const shown = useStore((s) => s.results[chatId]?.shown) || NOTHING
  const scene = useMemo(() => {
    const shownAs = (it: Item): string | undefined => pictureOf(shown, it as Extract<Item, { kind: 'tool' }>)
    return sceneOf(items, at === null ? { live: liveOf, wrote: wroteOf, hidden: hiddenOf(key), nameOf, shownAs, steps, before } : { at, nameOf, shownAs })
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, v, at, nameOf, key, steps, before, shown],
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

/**
 * Beside a running command's time: what it usually takes here, and a thin line under the bar that fills towards
 * it. The line is one animation from where it stands to full; nothing is drawn again until the words change.
 */
function Usual({ usual, at }: { usual: { mid: number; hi: number; atLeast?: boolean; from: number }; at: number | null }) {
  const over = useEachSecond(() => ((at ?? Date.now()) - usual.from > usual.hi ? 1 : 0))
  const start = useMemo(() => {
    const gone = Math.max(0, (at ?? Date.now()) - usual.from)
    return { done: Math.min(1, gone / usual.hi), left: Math.max(0, usual.hi - gone) }
  }, [at, usual.from, usual.hi])
  return (
    <>
      <span className="lv-usual-words">{over ? 'longer than usual' : `usually ${usual.atLeast ? 'at least ' : ''}${roughTime(usual.mid)}`}</span>
      <span className="lv-usual" aria-hidden>
        <span key={usual.from} data-over={over ? '' : undefined} data-still={at !== null ? '' : undefined} style={{ '--done': start.done, animationDuration: `${start.left}ms` } as React.CSSProperties} />
      </span>
    </>
  )
}

/** How it stands, in a word: a turning dot while it goes on, a tick when it worked. `full`: there is room for what a command usually takes. */
function State({ label, scene, at, full }: { label: Label; scene: Scene; at: number | null; full?: boolean }) {
  const time =
    scene.kind !== 'terminal' ? null : scene.state === 'running' ? at === null ? <Since at={scene.since} /> : <span className="tabular">{duration(at - scene.since)}</span> : scene.ms !== undefined && scene.ms >= 1000 ? <span className="tabular">{duration(scene.ms)}</span> : null
  if (!label.word && !time) return null
  return (
    <span className="lv-state" data-state={label.state}>
      {label.state === 'live' ? <i /> : label.state === 'done' ? scene.kind === 'terminal' && <Check className="size-3" strokeWidth={2.6} /> : label.state === 'failed' ? <X className="size-3" strokeWidth={2.6} /> : <Hand className="size-3" strokeWidth={2.2} />}
      {label.word}
      {time}
      {full && scene.kind === 'terminal' && scene.state === 'running' && scene.usual && <Usual usual={scene.usual} at={at} />}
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
      <State label={label} scene={scene} at={at} full />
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
  chatId, account, lead, fact, at, cwd, pinned, steps, quiet, onFollow, onLook,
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
  /** What it says to the person is on screen beside this: only what it does is shown here. */
  quiet?: boolean
  onFollow?(): void
  onLook(id: string): void
}) {
  rendered('LiveStage')
  const { scene, items, v } = useScene(chatId, account.id, at, false, quiet, true)
  const label = scene && labelOf(scene, cwd, lead)
  const setFocus = useStore((s) => s.setFocus)
  const showChat = useStore((s) => s.showChat)
  const others = useStore((s) => workingIn(s, chatId) > 1)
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
        {/* Alone at work, the box's own Stop, or the title bar's, does the same. */}
        {at === null && others && fact?.status === 'working' && !waiting && (
          <Tip label={`Stop ${account.name}. The others carry on`}>
            <button type="button" onClick={() => void api.stop(chatId, account.id)} className="lv-stop">
              <Square aria-hidden className="size-2 fill-current" strokeWidth={0} />
              Stop
            </button>
          </Tip>
        )}
        <IconButton
          label={`Open ${account.name}'s chat`}
          onClick={() => {
            setFocus(account.id)
            showChat()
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

/**
 * A small window: who, on what, and what they are making at this moment. A click away from the large one.
 * `task`: what the agent is on, and `doing`: its last word, where no `fact` is at hand. `alone`: the only one at work,
 * under a line that says all of that already: the picture alone, across the whole width, and nothing until there is one.
 */
export const Tile = memo(function Tile({ chatId, account, lead, fact, task = fact?.task, doing = fact?.now, alone, at, cwd, onPick, number }: { chatId: string; account: Account; lead: boolean; fact?: Fact; task?: string; doing?: string; alone?: boolean; at: number | null; cwd?: string; onPick(id: string): void; number?: number }) {
  rendered('LiveTile')
  const { scene } = useScene(chatId, account.id, at, true, alone)
  const label = scene && labelOf(scene, cwd, lead)
  const need = scene?.kind === 'need'
  if (alone && !scene) return null
  // What was made last stays in the window while the agent thinks about what comes next, and the line says which it is.
  const between = at === null && !need && label?.state !== 'live'
  const thinks = scene?.kind === 'words' && scene.of === 'thinking'
  const what = !scene || !label ? '' : scene.kind === 'terminal' ? 'Terminal' : scene.kind === 'note' && label.title === task ? 'The brief' : label.title || label.word
  return (
    <button type="button" className="lv-tile" data-need={need || undefined} data-alone={alone || undefined} style={accentVars(account.accent)} onClick={() => onPick(account.id)} aria-label={`${[account.name, task, label && `${label.word} ${label.title}`].filter(Boolean).join(': ')}. Show large`} aria-keyshortcuts={number ? String(number) : undefined}>
      {!alone && (
        <span className="lv-tile-head">
          <Orb account={account} size={16} live={!need} phase={need ? 'waiting' : undefined} />
          <span className="shrink-0 font-medium text-ink">{account.name}</span>
          {lead && <span className="shrink-0 text-[11px] text-ink-3">Lead</span>}
          <span className="min-w-0 flex-1 truncate text-ink-2">{task}</span>
        </span>
      )}
      {!alone && scene && label && (
        <span className="lv-tile-bar" data-long={(between && what.length + (doing?.length || 0) > 22) || undefined}>
          <LabelIcon icon={label.icon} className="size-3 shrink-0" />
          {thinks ? (
            <span className="shimmer-text min-w-0 flex-1 truncate">{(at === null && doing) || 'Thinking'}</span>
          ) : (
            <>
              <span className={cn('lv-what', label.mono && scene.kind !== 'terminal' && 'font-mono text-[11px]')}>{what}</span>
              <Counts plus={label.plus} minus={label.minus} className="font-mono text-[11px]" />
              {between ? doing !== what && <span className="lv-doing shimmer-text">{doing}</span> : <State label={label} scene={scene} at={at} />}
            </>
          )}
        </span>
      )}
      <span className="lv-tile-body">{scene ? <SceneView scene={scene} small titled={!alone} chatId={chatId} accountId={account.id} now={at === null} /> : <Blank><span className="shimmer-text">{doing || 'Getting started'}</span></Blank>}</span>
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
      <span className={cn('lv-rest-said min-w-0 flex-1 truncate text-right', status === 'problem' ? 'text-bad' : 'text-ink-3')}>{said}</span>
      {(status === 'done' || /^Done/.test(said)) && <Check className="size-3 shrink-0 text-ok" strokeWidth={2.6} />}
      {status === 'queued' && <AlarmClock className="size-3 shrink-0 text-ink-4" />}
    </button>
  )
})
