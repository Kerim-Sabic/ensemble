import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { ArrowUp, Check, CornerUpLeft, RotateCw, Square, X } from 'lucide-react'
import { SIDE_CHARS, lastCheck, openTurn, suggestionsFor, type SideTurn } from '@shared/side'
import type { Item } from '@shared/types'
import { agentKey, atWork, leadOf, useStore, workingIn } from '@/store'
import { api, cn, errorText } from '@/lib/util'
import { Markdown } from '../Markdown'
import { CopyButton } from '../chat/MessageActions'
import { Button, IconButton, Spinner } from '../ui'
import { askSide, closeSide, loadSide, openSide, setSideDraft, sideFits, takeIntoChat, useSide, useThread } from './thread'

const NONE: Item[] = []
/** Getting the copy ready again is only worth it now and then while someone types. */
const READY_MS = 30_000

const seconds = (ms: number): string => (ms < 9_500 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`)
const act = 'flex h-7 items-center gap-1.5 rounded-[8px] px-2 font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink'

const Turn = memo(function Turn({ chatId, turn, leadId, first }: { chatId: string; turn: SideTurn; leadId?: string; first: boolean }) {
  const by = useStore((s) => s.members[turn.by]?.name)
  const open = openTurn(turn)
  const answered = turn.status === 'done' || (turn.status === 'stopped' && !!turn.answer)
  const source = answered ? [turn.how === 'record' ? 'From the chat’s record' : by && leadId && turn.by !== leadId ? `By ${by}` : '', turn.ms ? seconds(turn.ms) : ''].filter(Boolean).join(' · ') : ''
  return (
    <article className={cn('group/turn py-3.5', !first && 'border-t border-line')} data-side-turn={turn.status}>
      <h3 className="selectable text-[13.5px] leading-[1.45] font-semibold whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{turn.question}</h3>
      {turn.answer && (
        <div className="mt-1.5 text-[13.5px]" aria-live={open ? 'off' : 'polite'}>
          <Markdown text={turn.answer} streaming={open} msg={`side:${turn.id}`} />
        </div>
      )}
      {open && !turn.answer && (
        <p className="mt-1.5 flex h-6 items-center gap-2 text-[13px] text-ink-3" role="status">
          <Spinner />
          <span className="min-w-0 truncate">{turn.status === 'waiting' ? 'Next, after the question above' : turn.doing || 'Looking at the work'}</span>
        </p>
      )}
      {turn.status === 'failed' && <p className="mt-1.5 text-[13px] text-warn-ink">{turn.error || 'There was no answer.'}</p>}
      {turn.status === 'stopped' && <p className="mt-1.5 text-[12.5px] text-ink-3">You stopped this answer.</p>}
      {!open && (
        <div className="mt-1.5 -ml-2 flex min-h-7 items-center gap-x-1 text-[12.5px] text-ink-3">
          {answered && (turn.told ? (
            <span className="flex h-7 items-center gap-1.5 px-2"><Check className="size-3.5 text-ok" strokeWidth={2.4} />In the chat</span>
          ) : (
            <button type="button" data-take onClick={() => { takeIntoChat(chatId, turn); closeSide('box') }} className={act}>
              <CornerUpLeft className="size-3.5" strokeWidth={2} />Take into the chat
            </button>
          ))}
          {!answered && <button type="button" onClick={() => void askSide(chatId, turn.question)} className={act}><RotateCw className="size-3.5" strokeWidth={2} />Ask again</button>}
          {answered && <CopyButton text={turn.answer} className="size-7" clean />}
          <span className="tabular min-w-0 truncate px-1 text-ink-4 opacity-0 transition-opacity group-focus-within/turn:opacity-100 group-hover/turn:opacity-100">{source}</span>
        </div>
      )}
    </article>
  )
})

/** What fits the moment. Worked out when the work changes its state, not with every step. */
function useIdeas(chatId: string, leadId: string | undefined): { ideas: string[]; working: boolean } {
  const k = leadId ? agentKey(chatId, leadId) : ''
  const phase = useStore((s) => s.agents[k]?.phase)
  const begun = useStore((s) => (s.items[k] || NONE).length > 0)
  // The lead may be waiting for the others: the work is still under way.
  const working = useStore((s) => atWork(s.agents[k]) || workingIn(s, chatId) > 0)
  const waits = phase === 'waiting'
  const ideas = useMemo(() => {
    const check = begun ? lastCheck([{ by: '', items: useStore.getState().items[k] || NONE }]) : undefined
    return suggestionsFor({ working, begun, waits, failed: check?.how === 'failed' })
  }, [k, working, begun, waits])
  return { ideas, working }
}

function Sheet({ chatId }: { chatId: string }) {
  const turns = useThread(chatId)
  const loaded = useSide((s) => !!s.threads[chatId])
  const draft = useSide((s) => s.drafts[chatId] || '')
  const wants = useSide((s) => s.wants)
  const lead = useStore((s) => leadOf(s)?.id)
  const name = useStore((s) => leadOf(s)?.name)
  const { ideas, working } = useIdeas(chatId, lead)
  const box = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const readied = useRef(0)
  /** Where the sheet itself scrolled to: anywhere else is the person's doing. */
  const moving = useRef(0)
  const open = turns.find(openTurn)

  useEffect(() => void loadSide(chatId), [chatId])
  useEffect(() => box.current?.focus({ preventScroll: true }), [chatId, wants])

  // The newest question comes to the top and its answer is written below it, so an answer longer than the sheet is
  // read from its beginning. It stays put once the person has scrolled.
  useLayoutEffect(() => {
    const el = scroller.current
    const body = inner.current
    if (!el || !body) return
    follow.current = true
    const seen = new ResizeObserver(() => {
      const newest = body.lastElementChild as HTMLElement | null
      if (!follow.current || !newest) return
      moving.current = Math.min(newest.offsetTop - body.offsetTop, el.scrollHeight - el.clientHeight)
      el.scrollTop = moving.current
    })
    seen.observe(body)
    seen.observe(el)
    return () => seen.disconnect()
  }, [chatId, loaded, !turns.length])

  const ready = useCallback(() => {
    if (Date.now() - readied.current < READY_MS) return
    readied.current = Date.now()
    void api.sidePrepare(chatId).catch(() => undefined)
  }, [chatId])

  const ask = (words: string, typed = false): void => {
    const q = words.trim()
    if (!q || !lead) return
    follow.current = true
    if (typed) setSideDraft(chatId, '')
    void askSide(chatId, q).then((ok) => {
      if (!ok && typed && !useSide.getState().drafts[chatId]) setSideDraft(chatId, words)
    })
    box.current?.focus({ preventScroll: true })
  }
  const clear = (): void => void api.sideClear(chatId).catch((e) => useStore.getState().toast(errorText(e), 'warn'))
  const last = turns[turns.length - 1]

  return (
    <section
      role="dialog"
      aria-label="On the side"
      data-side-sheet
      className="no-drag fixed right-4 bottom-4 z-40 flex max-h-[min(560px,calc(100vh-72px))] w-[420px] max-w-[calc(100vw-32px)] animate-rise flex-col overflow-hidden rounded-[16px] bg-raised text-ink shadow-pop"
    >
      <header className="flex h-11 shrink-0 items-center gap-1 pr-1.5 pl-4">
        <h2 className="text-[13px] font-semibold">On the side</h2>
        <span className="min-w-0 flex-1 truncate pl-1.5 text-[12px] text-ink-3">{working ? 'The work goes on and never sees it' : 'The chat stays as it is'}</span>
        {turns.length > 0 && !open && <Button size="sm" variant="ghost" className="text-ink-3" onClick={clear}>Clear</Button>}
        <IconButton label="Close" kbd="Esc" side="top" onClick={() => closeSide()}><X className="size-4" /></IconButton>
      </header>

      <div ref={scroller} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-line outline-none" onScroll={(e) => {
        const el = e.currentTarget
        follow.current = Math.abs(el.scrollTop - moving.current) < 24
      }}>
        {!loaded ? null : turns.length ? (
          <div ref={inner} className="px-4">{turns.map((t, i) => <Turn key={t.id} chatId={chatId} turn={t} leadId={lead} first={!i} />)}</div>
        ) : (
          <div className="p-1.5">
            <p className="px-2.5 pt-2 pb-1.5 text-[13px] leading-[1.5] text-ink-2">{name ? `${name} answers from what it knows about this chat.` : 'Add an account to ask about this chat.'}</p>
            {name && ideas.map((q) => (
              <button key={q} type="button" onClick={() => ask(q)} className="flex h-9 w-full items-center gap-3 rounded-[8px] px-2.5 text-left text-[13px] text-ink transition-colors hover:bg-hover">
                <span className="min-w-0 flex-1 truncate">{q}</span>
                <ArrowUp aria-hidden className="size-3.5 shrink-0 rotate-90 text-ink-4" strokeWidth={2} />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="shrink-0 px-2.5 pb-2.5">
        {last && !open && (
          <div className="flex h-9 flex-wrap items-center gap-1.5 overflow-hidden">
            {ideas.filter((q) => last.question !== q).map((q) => (
              <button key={q} type="button" onClick={() => ask(q)} className="h-7 shrink-0 rounded-full px-2.5 text-[12px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] transition-colors hover:bg-hover hover:text-ink">{q}</button>
            ))}
          </div>
        )}
        <div className="flex items-end gap-1.5 rounded-[12px] bg-surface py-1 pr-1 pl-1 shadow-[inset_0_0_0_1px_var(--line-2)] transition-shadow focus-within:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_34%,transparent)]">
          <textarea
            ref={box}
            rows={1}
            value={draft}
            maxLength={SIDE_CHARS}
            disabled={!lead}
            data-asks-side
            aria-label="Your question on the side"
            placeholder={working && name ? `Ask while ${name} works` : 'Ask about this chat'}
            onChange={(e) => {
              setSideDraft(chatId, e.target.value)
              if (e.target.value.trim()) ready()
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              ask(draft, true)
            }}
            className="selectable field-sizing-content block max-h-36 min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-[6px] text-[13.5px] leading-[1.5] text-ink outline-none placeholder:text-ink-3"
          />
          {open && !draft.trim() ? (
            <IconButton label="Stop this answer" side="top" onClick={() => void api.sideStop(chatId, open.id)} className="size-8 rounded-full bg-hover text-ink">
              <Square className="size-2.5 fill-current" strokeWidth={0} />
            </IconButton>
          ) : (
            <IconButton label="Ask" kbd="Enter" side="top" disabled={!draft.trim() || !lead} onClick={() => ask(draft, true)} className="size-8 rounded-full bg-ink text-inverse hover:bg-ink hover:text-inverse active:bg-ink disabled:bg-active disabled:text-ink-4 disabled:opacity-100">
              <ArrowUp className="size-4" strokeWidth={2.4} />
            </IconButton>
          )}
        </div>
      </div>
    </section>
  )
}

const writes = (t: Element | null): boolean => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (t as HTMLElement).isContentEditable)
/** Something lies over the window and has the keys: a menu, a list, a dialog of its own. */
const onTop = (): boolean => !!document.querySelector('[role="menu"], [role="listbox"], [role="alertdialog"], [role="dialog"]:not([data-side-sheet])')

/**
 * A question on the side: a small sheet over the work, which stays in view and goes on behind it. Alt+Enter opens it
 * from anywhere in the chat and "?" when no text field has the keys, Esc puts it away, and what was asked stays with
 * the chat it was asked in.
 */
export function SideSheet() {
  const chatId = useSide((s) => s.open)
  const here = useStore((s) => sideFits(s) && s.chatId === chatId)
  // Another chat, or a page about everything: it does not follow, and waits in its own chat.
  useEffect(() => {
    if (chatId && !here) closeSide(false)
  }, [chatId, here])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.defaultPrevented) return
      const s = useStore.getState()
      if (e.key === 'Escape' && useSide.getState().open) {
        if (s.modal || s.viewer || onTop()) return
        e.preventDefault()
        e.stopPropagation()
        closeSide()
        return
      }
      const plain = e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey
      const always = e.key === 'Enter' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey
      if ((!plain && !always) || !s.chatId || !sideFits(s) || s.modal || s.viewer || onTop()) return
      // The boxes for writing ask what stands in them.
      if (plain ? writes(document.activeElement) : (e.target as Element | null)?.closest?.('[data-asks-side]')) return
      e.preventDefault()
      e.stopPropagation()
      openSide(s.chatId)
    }
    // Before the message box hears it: there Esc stops the work.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  return chatId && here ? <Sheet key={chatId} chatId={chatId} /> : null
}
