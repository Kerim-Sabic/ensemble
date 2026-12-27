import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown } from 'lucide-react'
import type { Account, Item } from '@shared/types'
import { agentKey, isWaiting, leadOf, uiBus, useStore } from '@/store'
import { accentVars, cn } from '@/lib/util'
import { useStreamed } from '@/lib/streams'
import { mediaPathsIn } from '@shared/tools'
import { MediaStrip } from '../Media'
import { Orb } from '../Orb'
import { Markdown } from '../Markdown'
import { useMessage } from '../iui/kit'
import { ForkCard } from '../iui/Fork'
import { ActivityGroup } from './ToolRows'
import { ScreenCard } from '../screen/ScreenCard'
import { BotButton } from '../GrokBotDialog'
import { CopyButton } from './MessageActions'
import { CutAskCard } from './CutAsk'
import { AutoRow, AskCard, DelegateCard, DelegateGroup, SpawnGroup, ImageCard, NoticeRow, OutgoingRow, PeerCard, PermissionCard, QuestionCard, SignInCard, SpawnCard, UserBubble, WorkingLine } from './Cards'
import { rendered, timed, useRenderTime } from '@/lib/perf'
import { followAfter, sameRows, windowOf } from '@/lib/windowing'
import { build, guess, keepSame, NO_KIDS, withCounts, type Block } from './blocks'
import { EndRow } from './EndRow'
import { Made } from '../result/MadeCards'
import { QuoteAnswer } from '../result/QuoteAnswer'
import { requestStart } from '../ultra/activity'
import { LoneLine } from '../live/LoneLine'
import { Waiting } from '../live/inview'
import { FoldRow } from './FoldRow'
import { inOrder, settle, type FoldBlock, type ViewBlock } from './settle'
import { splitAnswer } from './answer'
import { waitsSoFar, type StoryBlock } from './story'
import { StoryRow } from './StoryRow'

const EMPTY: Item[] = []
const NOBODY: string[] = []


/** Nothing is drawn while the reply so far says only that it waits: the line above says that already (story.ts). */
function useHeld(id: string, base: string, on: boolean, known: readonly string[]): boolean {
  const text = useStreamed(id, base, on)
  return on && waitsSoFar(text, known)
}

const AssistantText = memo(function AssistantText({ item, compact, shown, replyTo, held, calm, known }: { item: Extract<Item, { kind: 'assistant' }>; compact?: boolean; shown: Set<string>; replyTo?: string; /** It may turn out to be nothing but waiting. */ held?: boolean; /** Its technical part stands behind the line under it (answer.ts). */ calm?: boolean; known: readonly string[] }) {
  rendered('AssistantText')
  // While it is being written the words arrive here directly, without the rest of the chat hearing of it.
  const all = useStreamed(item.id, item.text, item.streaming)
  const waits = !!held && waitsSoFar(all, known)
  const text = calm && !item.streaming ? splitAnswer(all).first : all
  const msg = useMessage(item, replyTo)
  // Files it mentions are shown with it, once it has finished writing, unless they are already on show.
  const media = useMemo(() => (item.streaming ? [] : mediaPathsIn(item.text).filter((p) => !shown.has(p.toLowerCase()))), [item.streaming, item.text, shown])
  // It said nothing but how it understood the request, which stands under the request (MeantLine).
  if (waits || (!item.streaming && !all.trim())) return null
  return (
    <div className="group/a relative py-1">
      <Markdown text={text} compact={compact} streaming={item.streaming} replyTo={replyTo} msg={msg} />
      <MediaStrip paths={media} />
      {/* At the end of the reply, in the margin, on hover: nothing moves. */}
      {!item.streaming && item.text.trim() && (
        <div
          className={cn(
            'pointer-events-none absolute bottom-1 flex opacity-0 transition-opacity duration-150 group-hover/a:pointer-events-auto group-hover/a:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100',
            compact ? 'right-0 rounded-[8px] bg-surface shadow-card' : '-right-7 flex-col',
          )}
        >
          <BotButton text={item.text} />
          <CopyButton text={item.text} side="left" clean />
        </div>
      )}
    </div>
  )
})

// A long chat is thousands of rows. Only the rows near what can be seen are drawn; empty space of
// the right height stands in for the rest (lib/windowing.ts), so it scrolls like a short one and
// every row can still be reached by scrolling.
const OVERSCAN = 1400

const SenderLabel = memo(function SenderLabel({ account, lead, held = '', known }: { account: Account | undefined; lead: boolean; /** The reply under it that may turn out to be nothing but waiting. */ held?: string; known: readonly string[] }) {
  if (useHeld(held, '', !!held, known)) return null
  return (
    <div className="mt-2 mb-1 flex items-center gap-2 text-[12.5px]">
      <Orb account={account} size={16} />
      <span className="font-semibold">{account?.name}</span>
      {lead && <span className="text-ink-3">Lead</span>}
    </div>
  )
})

/** One block of the transcript. Drawn again only when its own content changes. */
const Row = memo(function Row({
  b,
  chatId,
  accountId,
  compact,
  account,
  isLead,
  active,
  interim,
  from,
  due,
  held,
  calm,
  answer,
  known,
  shown,
  onOpen,
  onToggle,
}: {
  b: ViewBlock
  chatId: string
  accountId: string
  compact?: boolean
  account: Account | undefined
  isLead: boolean
  active: boolean
  /** For the end of a turn: the same work went on after it, when that work began, and when the person wanted it ready. */
  interim: boolean
  from: number
  due: number
  /** The reply that is held back while it says nothing but that it waits. */
  held?: string
  /** The answer of work whose result stands on the stage. */
  calm?: boolean
  /** For the end of such work: the replies whose technical part stands behind it, by their ids. */
  answer?: string
  /** Names and titles that may stand in a reply that only waits. */
  known: readonly string[]
  shown: Set<string>
  onOpen(id: string): void
  onToggle(key: string, open: boolean): void
}) {
  rendered('Row')
  if (b.type === 'label') return compact ? null : <SenderLabel account={account} lead={isLead} held={held} known={known} />
  if (b.type === 'story') return <StoryRow b={b} chatId={chatId} accountId={accountId} onToggle={onToggle} />
  if (b.type === 'fold') return <FoldRow b={b} chatId={chatId} onToggle={onToggle} />
  if (b.type === 'screen') return <ScreenCard chatId={chatId} accountId={accountId} surface={b.surface} items={b.items} latest={!!b.latest} compact={compact} />
  if (b.type === 'activity') return <ActivityGroup items={b.items} children={b.kids || NO_KIDS} active={active} chatId={chatId} accountId={accountId} />
  if (b.type === 'spawns') {
    // Agents joining one after another read as one line once there are a few of them.
    if (b.items.length >= 3) return <SpawnGroup items={b.items} onOpen={onOpen} />
    return (
      <>
        {b.items.map((it) => (
          <SpawnCard key={it.id} item={it} onOpen={onOpen} />
        ))}
      </>
    )
  }
  if (b.type === 'delegates') {
    // A whole batch handed out at once is one card, not a wall of them.
    if (b.items.length >= 3) return <DelegateGroup items={b.items} chatId={chatId} onOpen={onOpen} />
    return (
      <div className={cn('my-3 grid gap-2.5', b.items.length > 1 && !compact ? 'grid-cols-[repeat(auto-fit,minmax(210px,1fr))]' : 'grid-cols-1')}>
        {b.items.map((d) => (
          <DelegateCard key={d.id} item={d} chatId={chatId} onOpen={onOpen} />
        ))}
      </div>
    )
  }
  const it = b.item
  switch (it.kind) {
    case 'user':
      return <UserBubble item={it} chatId={chatId} accountId={accountId} />
    case 'peer':
      return <PeerCard item={it} onOpen={onOpen} />
    case 'assistant':
      return <AssistantText item={it} compact={compact} shown={shown} replyTo={accountId} held={!!held} calm={calm} known={known} />
    case 'outgoing':
      return <OutgoingRow item={it} onOpen={onOpen} />
    case 'spawn':
      return <SpawnCard item={it} onOpen={onOpen} />
    case 'ask':
      return <AskCard item={it} onOpen={onOpen} />
    case 'permission':
      return it.cut ? <CutAskCard item={it} chatId={chatId} accountId={accountId} /> : <Waiting item={it}><PermissionCard item={it} chatId={chatId} about /></Waiting>
    case 'signin':
      return it.cut ? <CutAskCard item={it} chatId={chatId} accountId={accountId} /> : <Waiting item={it}><SignInCard item={it} chatId={chatId} accountId={accountId} /></Waiting>
    case 'question':
      return it.cut ? <CutAskCard item={it} chatId={chatId} accountId={accountId} /> : <Waiting item={it}><QuestionCard item={it} accountId={accountId} /></Waiting>
    case 'notice':
      return <NoticeRow item={it} chatId={chatId} accountId={accountId} />
    case 'image':
      return <ImageCard item={it} />
    case 'fork':
      return <ForkCard item={it} chatId={chatId} accountId={accountId} />
    case 'auto':
      return <AutoRow item={it} />
    case 'turn':
      return <EndRow item={it} chatId={chatId} accountId={accountId} interim={interim} from={from} due={due} compact={compact} by={isLead ? undefined : account?.name} answer={answer} />
    default:
      return null
  }
})

/** Measured heights of blocks, per transcript and width, kept while the window is open. */
const measured = new Map<string, Map<string, number>>()
/** Blocks each transcript has drawn before: drawn again (scrolled back into view), they do not play their entrance again. */
const drawnBefore = new Map<string, Set<string>>()
/** Finished work opened (or folded again) by hand, by the fold's key: it stays that way while the window is open. */
const byHand = new Map<string, boolean>()

/**
 * Scrolls a transcript to one row and flashes it, even when that row is far off screen and not
 * drawn: `revealItem(chatId, accountId, itemId)`. Open the chat first (store.openChat); if its
 * rows are still being read the reveal waits for them (up to five seconds). Rows that belong to a
 * run (tool use, handouts) are found by any of their ids.
 */
let pending: { k: string; id: string; at: number } | null = null
const revealBus = new EventTarget()
export function revealItem(chatId: string, accountId: string, itemId: string): void {
  pending = { k: agentKey(chatId, accountId), id: itemId, at: Date.now() }
  revealBus.dispatchEvent(new Event('reveal'))
}

// Reachable from the page's console in a measuring run, for scripts/visual/perf-window.json.
if ((window as { __ensemblePerf?: unknown }).__ensemblePerf) (window as unknown as { __revealItem: typeof revealItem }).__revealItem = revealItem

/** The newest step has a row that is still running. A message that waits its turn may stand after it. */
const underWay = (items: Item[]): boolean => {
  const it = items.findLast((i) => i.kind !== 'user')
  return it?.kind === 'thinking' ? !!it.streaming : (it?.kind === 'tool' || it?.kind === 'screen') && it.status === 'running'
}

const idsOf = (b: ViewBlock): string[] => (b.type === 'item' ? [b.item.id] : b.type === 'label' || b.type === 'fold' || b.type === 'story' ? [] : (b.items as { id: string }[]).map((i) => i.id))
/** How tall a block probably is before it has been drawn. */
const guessOf = (b: ViewBlock, compact?: boolean): number => (b.type === 'fold' || b.type === 'story' ? 38 : guess(b, compact))

// Drawn again only when its own props or what it listens to change, not whenever the view around it is.
export const Transcript = memo(function Transcript({ chatId, accountId, compact, fadeTop }: { chatId: string; accountId: string; compact?: boolean; fadeTop?: boolean }) {
  rendered('Transcript')
  useRenderTime('Transcript')
  const k = agentKey(chatId, accountId)
  const items = useStore((s) => s.items[k] ?? EMPTY)
  const lastItem = items.at(-1)
  const runningRow = lastItem?.kind === 'thinking' ? lastItem.streaming
    : (lastItem?.kind === 'tool' || lastItem?.kind === 'screen') && lastItem.status === 'running'
  const state = useStore((s) => s.agents[k])
  const account = useStore((s) => s.members[accountId])
  const isLead = useStore((s) => leadOf(s)?.id === accountId)
  const setFocus = useStore((s) => s.setFocus)
  const showChat = useStore((s) => s.showChat)

  // Blocks that did not change are the very same objects as last time, so their rows are not drawn again.
  const last = useRef<{ k: string; blocks: Block[] }>({ k: '', blocks: [] })
  const built = useMemo(() => timed('T.build', () => {
    const { blocks: next, children } = build(inOrder(items))
    withCounts(next, children)
    const kept = keepSame(last.current.k === k ? last.current.blocks : [], next)
    last.current = { k, blocks: kept }
    return kept
  }), [items, k])
  const busy = !!state && state.phase !== 'idle' && state.phase !== 'error'
  /** Between two replies of the same work: a command it started still runs. */
  const resting = isWaiting(state)
  /** At the latest message, and following it. */
  const stick = useRef(true)
  // Tasks still under way, as one string: work that waits for one of them is not over.
  const out = useStore((s) => (s.tasks[chatId] ? s.tasks[chatId].filter((t) => t.status === 'running' || t.status === 'queued').map((t) => t.id).join(' ') : ''))
  // Finished work folds into one line between the question and the answer (settle.ts). Blocks that did not change stay the same objects.
  const folds = useRef<{ k: string; kept: Map<string, FoldBlock>; stories: Map<string, StoryBlock>; may: Set<string>; calm: Set<string>; fresh: boolean }>({ k: '', kept: new Map(), stories: new Map(), may: new Set(), calm: new Set(), fresh: true })
  // What this work made stands on the stage: the end of it is told calmly, unless the person always wants all of it (answer.ts).
  const all = useStore((s) => !!s.settings.showDetails)
  const thing = useStore((s) => (isLead && !compact && !all ? s.things[chatId] : undefined))
  const made = thing && thing.state !== 'growing' && thing.kind !== 'answer' ? thing.at : 0
  const pictures = thing?.kind === 'picture' || thing?.kind === 'video'
  const names = useStore((s) => (isLead ? Object.values(s.members).map((a) => a.name).join('\u0001') : ''))
  const known = useMemo(() => (names ? names.split('\u0001') : NOBODY), [names])
  const [turned, setTurned] = useState(0)
  const { blocks: view, ends, hold, answers } = useMemo(() => timed('T.settle', () => {
    if (folds.current.k !== k) folds.current = { k, kept: new Map(), stories: new Map(), may: new Set(), calm: new Set(), fresh: true }
    const f = folds.current
    const next = settle(built, { busy: busy || resting, going: new Set(out ? out.split(' ') : []), hand: byHand, may: f.may, fresh: f.fresh, free: stick.current, prev: f.kept, made, calm: all ? undefined : f.calm, pictures, known, stories: f.stories })
    f.kept = next.kept
    f.stories = next.stories
    if (built.length) f.fresh = false
    return next
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [built, busy, resting, k, out, turned, made, all, pictures, known])
  const calmly = useMemo(() => new Set([...answers.values()].flat()), [answers])
  // Media that already has a row of its own, so a reply mentioning it does not show it twice.
  const mediaSig = useMemo(() => timed('T.media', () => view.flatMap((b) => (b.type === 'item' && b.item.kind === 'image' ? [b.item.path.toLowerCase()] : [])).join('\n')), [view])
  const onShow = useMemo(() => new Set(mediaSig ? mediaSig.split('\n') : []), [mediaSig])

  const ref = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(false)

  // ---- windowing: which blocks are drawn ----
  const width = useRef(0)
  const viewH = useRef(typeof window === 'undefined' ? 800 : window.innerHeight)
  const top = useRef(0)
  const heights = useCallback((): Map<string, number> => {
    const id = `${k}|${compact ? 'c' : 'f'}|${width.current}`
    let m = measured.get(id)
    if (!m) measured.set(id, (m = new Map()))
    return m
  }, [k, compact])
  const spanFor = useCallback(
    (list: ViewBlock[]) => {
      const m = heights()
      const h = list.map((b) => m.get(b.key) ?? guessOf(b, compact))
      return windowOf(h, top.current, viewH.current, OVERSCAN, stick.current)
    },
    [heights, compact],
  )
  const [tick, setTick] = useState(0)
  const span = useMemo(() => timed('T.span', () => spanFor(view)), [spanFor, view, tick])
  const spanRef = useRef(span)
  spanRef.current = span
  const blocksRef = useRef(view)
  blocksRef.current = view

  /** Writes down how tall each drawn block turned out to be: the distance to the next one. */
  const measure = useCallback(() => timed('T.measure', () => {
    const box = inner.current
    if (!box) return
    const rows = box.querySelectorAll<HTMLElement>(':scope > [data-b]')
    if (!rows.length) return
    const m = heights()
    const end = box.querySelector<HTMLElement>(':scope > [data-end]')
    for (let i = 0; i < rows.length; i++) {
      const next = i + 1 < rows.length ? rows[i + 1].offsetTop : end ? end.offsetTop : rows[i].offsetTop + rows[i].offsetHeight
      const key = rows[i].dataset.b as string
      m.set(key, Math.max(0, next - rows[i].offsetTop))
    }
  }), [heights])

  /** Where it stood, and how tall it was, when that was last looked at. */
  const stood = useRef({ top: 0, height: 0 })
  const toBottom = useCallback((smooth?: boolean) => {
    const el = ref.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'instant' })
    stood.current = { top: el.scrollTop, height: el.scrollHeight }
  }, [])

  // Rows above are left out on a guess of their height. If the blank standing in for them is still on screen
  // once the drawn rows are measured, choose again: a chat that fits never scrolls, so nothing else would.
  const fill = useCallback(() => {
    const el = ref.current
    const now = spanRef.current
    // Only ever to draw more, so this cannot go round for ever.
    if (el && el.scrollTop < now.top && spanFor(blocksRef.current).start < now.start) setTick((t) => t + 1)
  }, [spanFor])

  // New transcript on screen: start at the latest message.
  useLayoutEffect(() => {
    stick.current = true
    setAway(false)
    toBottom()
  }, [k, toBottom])

  useLayoutEffect(() => {
    measure()
    if (stick.current) toBottom()
    fill()
  }, [items, state?.activity, busy, span, measure, toBottom, fill])

  // The person wrote something: they see it, wherever in the chat they were reading.
  useEffect(() => {
    const sent = (e: Event): void => {
      if ((e as CustomEvent<string>).detail !== k) return
      stick.current = true
      setAway(false)
      toBottom()
    }
    uiBus.addEventListener('sent', sent)
    return () => uiBus.removeEventListener('sent', sent)
  }, [k, toBottom])

  // Text is written into rows without this component hearing of it, and pictures load late:
  // whenever what is drawn gets taller while you are at the end, stay at the end. The width
  // changing means every height written down so far is out of date.
  useEffect(() => {
    const el = inner.current
    const view = ref.current
    if (!el || !view) return
    const ro = new ResizeObserver(() => {
      const w = Math.round(el.clientWidth)
      const resized = w !== width.current || view.clientHeight !== viewH.current
      width.current = w
      viewH.current = view.clientHeight
      measure()
      if (stick.current) toBottom()
      if (resized) setTick((t) => t + 1)
      else fill()
    })
    ro.observe(el)
    // The window onto the chat gets shorter too, when something opens above or below it.
    ro.observe(view)
    return () => ro.disconnect()
  }, [toBottom, measure, fill])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let frame = 0
    // Until when a scroll counts as the person's own. The bar is held for longer than a wheel turns, and tells nobody.
    let hand = 0
    const touched = (e: Event): void => {
      hand = performance.now() + (e.type === 'pointerdown' ? 10_000 : 1000)
    }
    const HAND = ['wheel', 'touchmove', 'pointerdown'] as const
    const keyed = (e: KeyboardEvent): void => {
      if (/^(?:PageUp|ArrowUp|Home| )$/.test(e.key) && !(e.target as HTMLElement).closest?.('input, textarea, [contenteditable]')) touched(e)
    }
    const onScroll = (): void => {
      const height = el.scrollHeight
      const next = followAfter({
        following: stick.current,
        near: height - el.scrollTop - el.clientHeight < 90,
        up: el.scrollTop < stood.current.top - 1,
        same: height === stood.current.height,
        hand: performance.now() < hand,
      })
      stick.current = !!next
      setAway(!next)
      if (next === 'again') toBottom()
      stood.current = { top: el.scrollTop, height }
      top.current = el.scrollTop
      viewH.current = el.clientHeight
      // Draw other blocks only when what should be drawn changes, at most once a frame.
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const next = spanFor(blocksRef.current)
        if (!sameRows(next, spanRef.current)) setTick((t) => t + 1)
      })
    }
    // Something in a row was opened to be read or written in: it stays in view while the work below goes on (MeantLine).
    const held = (): void => {
      stick.current = false
      setAway(el.scrollHeight - el.scrollTop - el.clientHeight >= 90)
    }
    el.addEventListener('hold-view', held)
    el.addEventListener('scroll', onScroll, { passive: true })
    for (const t of HAND) el.addEventListener(t, touched, { passive: true })
    window.addEventListener('keydown', keyed)
    return () => {
      el.removeEventListener('hold-view', held)
      el.removeEventListener('scroll', onScroll)
      for (const t of HAND) el.removeEventListener(t, touched)
      window.removeEventListener('keydown', keyed)
      cancelAnimationFrame(frame)
    }
  }, [spanFor, toBottom])

  const open = useCallback(
    (id: string) => {
      setFocus(id)
      showChat()
    },
    [setFocus, showChat],
  )

  const toggle = useCallback((key: string, open: boolean) => {
    byHand.set(key, open)
    // It opens downwards from the line itself, instead of keeping the end in view.
    if (open) stick.current = false
    setTurned((n) => n + 1)
    requestAnimationFrame(() => ref.current?.dispatchEvent(new Event('scroll')))
  }, [])

  // Asked to show one row (revealItem): if it is drawn, scroll to it and flash it; if not, scroll to
  // where it should be, which draws it, and look again once it is there and measured.
  const reveal = useCallback(() => {
    const p = pending
    const el = ref.current
    if (!p || p.k !== k || !el) return
    if (Date.now() - p.at > 5000) {
      pending = null
      return
    }
    const list = blocksRef.current
    const at = list.findIndex((b) => idsOf(b).includes(p.id))
    if (at < 0) {
      // Folded away with the rest of its work: opened, and looked for again once it is drawn.
      const shut = list.find((b): b is FoldBlock | StoryBlock => (b.type === 'fold' || b.type === 'story') && !b.open && b.ids.includes(p.id))
      if (shut) toggle(shut.key, true)
      return // otherwise its rows have not come in yet
    }
    const row = [...el.querySelectorAll<HTMLElement>('[data-items]')].find((r) => (r.dataset.items || '').split(' ').includes(p.id))
    if (row) {
      pending = null
      stick.current = false
      const show = () => {
        const target = [...row.querySelectorAll<HTMLElement>('[data-activity-item]')].find(r => r.dataset.activityItem === p.id) || row
        // Only move this transcript. scrollIntoView can scroll the app shell
        // and neighbouring panes when a collapsed group has just opened.
        if (!el.contains(target)) return
        const bounds = el.getBoundingClientRect()
        const rect = target.getBoundingClientRect()
        const inset = Math.max(16, (el.clientHeight - rect.height) / 2)
        el.scrollTo({ top: el.scrollTop + rect.top - bounds.top - inset, behavior: 'instant' })
        target.classList.remove('row-flash')
        void target.offsetWidth
        target.classList.add('row-flash')
        setTimeout(() => target.classList.remove('row-flash'), 1800)
      }
      const details = row.querySelector<HTMLButtonElement>('button[data-step-details][aria-expanded=false]')
      if (details) {
        details.click()
        requestAnimationFrame(show)
      } else show()
      return
    }
    const m = heights()
    let y = inner.current ? parseFloat(getComputedStyle(inner.current).paddingTop) || 0 : 0
    for (let j = 0; j < at; j++) y += m.get(list[j].key) ?? guessOf(list[j], compact)
    stick.current = false
    top.current = Math.max(0, y - el.clientHeight / 3)
    el.scrollTop = top.current
  }, [k, heights, compact, toggle])
  useEffect(() => {
    revealBus.addEventListener('reveal', reveal)
    return () => revealBus.removeEventListener('reveal', reveal)
  }, [reveal])
  // After each drawing: a row that was being looked for may now be there.
  useLayoutEffect(() => {
    if (pending) reveal()
  }, [view, span, reveal])

  const lastIndex = view.length - 1
  // The last reply is not the end of it yet: what was made so far stands under what is there.
  const lastEnd = items.findLast((i) => i.kind === 'turn')
  const going = busy || (!!out && !!lastEnd && !!ends.get(lastEnd.id)?.interim)
  const drawn = view.slice(span.start, span.end)
  let before = drawnBefore.get(k)
  if (!before) drawnBefore.set(k, (before = new Set()))
  // Written down after drawing, so a block counts as seen from its second drawing on.
  const seen = before
  useEffect(() => {
    for (const b of drawn) seen.add(b.key)
  })
  return (
    <div
      className="relative min-h-0 min-w-0 flex-1 overflow-clip"
      // Lines that scroll up fade out before the row of teammates above instead of being cut by it.
      // The fade sits on this box, not on the scrolling one, so scrolling never has to redraw it.
      style={fadeTop ? { maskImage: 'linear-gradient(to bottom, transparent 0, #000 20px)', WebkitMaskImage: 'linear-gradient(to bottom, transparent 0, #000 20px)' } : undefined}
    >
      <div ref={ref} className="h-full scroll-pt-6 scroll-pb-5 overflow-y-auto [scrollbar-gutter:stable_both-edges]" style={accentVars(account?.accent)}>
        <div ref={inner} data-view-scope className={cn('mx-auto w-full', compact ? 'px-4 pt-3 pb-4' : 'ws-side max-w-[780px] px-7 pt-6 pb-10')}>
          {span.top > 0 && <div aria-hidden style={{ height: span.top }} />}
          {drawn.map((b, n) => {
            const end = b.type === 'item' && b.item.kind === 'turn' ? ends.get(b.item.id) : undefined
            return (
              <div key={b.key} data-b={b.key} data-item={b.key} data-items={idsOf(b).join(' ')} data-seen={seen.has(b.key) ? '' : undefined}>
                <Row b={b} chatId={chatId} accountId={accountId} compact={compact} account={account} isLead={isLead} active={busy && span.start + n === lastIndex} interim={!!end?.interim} from={end?.from || 0} due={end?.due || 0} held={hold.get(b.key)} calm={b.type === 'item' && calmly.has(b.item.id)} answer={b.type === 'item' ? answers.get(b.item.id)?.join(' ') : undefined} known={known} shown={onShow} onOpen={open} onToggle={toggle} />
              </div>
            )
          })}
          <div data-end aria-hidden style={span.bottom > 0 ? { height: span.bottom } : undefined} />
          {!compact && going && <Made chatId={chatId} from={requestStart(items) || 0} by={isLead ? undefined : account?.name} />}
          {!compact && <LoneLine chatId={chatId} accountId={accountId} said={state?.phase === 'responding' || underWay(items)} />}
          {compact && busy && state && (!runningRow || state.queued > 0) && state.phase !== 'responding' && state.phase !== 'waiting' && <WorkingLine account={account} state={state} />}
        </div>
      </div>
      {!compact && <QuoteAnswer chatId={chatId} within={ref} />}
      {away && (
        <button
          onClick={() => {
            const el = ref.current
            stick.current = true
            // Smooth over a short way; a long way is a jump, so thousands of rows are not drawn on the way.
            toBottom(!!el && el.scrollHeight - el.scrollTop < 4 * el.clientHeight)
          }}
          aria-label="Jump to latest"
          className={cn('absolute bottom-3 left-1/2 flex h-9 -translate-x-1/2 animate-pop items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-raised text-xs font-medium text-ink-2 shadow-float hover:text-ink', compact ? 'w-9' : 'px-3')}
        >
          <ArrowDown className="size-4" />
          {!compact && 'Jump to latest'}
        </button>
      )}
    </div>
  )
})
