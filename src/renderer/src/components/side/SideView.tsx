import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowUp, Check, CornerUpLeft, RotateCw, Square } from 'lucide-react'
import { SIDE_CHARS, lastCheck, openTurn, suggestionsFor, tellText, type SideTurn } from '@shared/side'
import type { Item } from '@shared/types'
import { agentKey, atWork, isBusy, leadOf, useStore, workingIn } from '@/store'
import { api, cn, errorText } from '@/lib/util'
import { Markdown } from '../Markdown'
import { CopyButton } from '../chat/MessageActions'
import { Button, IconButton, Spinner } from '../ui'
import { askSide, loadSide, setSideDraft, useSide, useThread } from './thread'

const NONE: Item[] = []
/** Getting the copy ready again is only worth it now and then while someone types. */
const READY_MS = 30_000

const seconds = (ms: number): string => (ms < 9_500 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`)

/** Sends an answer, or the person's own words about it, into the work as a normal message. */
async function tell(chatId: string, leadId: string, turn: SideTurn, words: string): Promise<boolean> {
  const s = useStore.getState()
  const lead = s.members[leadId]
  const busy = isBusy(s.agents[agentKey(chatId, leadId)])
  const ok = await s.send(tellText(turn, words), [], leadId, busy ? { steer: true, ...(lead?.provider === 'gemini' ? { liveGemini: true as const } : {}) } : {})
  if (ok) void api.sideTold(chatId, turn.id).catch(() => undefined)
  return ok
}

function TellForm({ chatId, turn, lead, onClose }: { chatId: string; turn: SideTurn; lead: { id: string; name: string }; onClose(): void }) {
  const [words, setWords] = useState('')
  const [sending, setSending] = useState(false)
  const go = (): void => {
    if (sending) return
    setSending(true)
    void tell(chatId, lead.id, turn, words).then((ok) => {
      setSending(false)
      if (ok) onClose()
    })
  }
  return (
    <div className="mt-2.5 animate-fade-in rounded-[12px] bg-surface-2 p-2 shadow-[inset_0_0_0_1px_var(--line)]">
      <textarea
        autoFocus
        rows={1}
        value={words}
        aria-label={`What to tell ${lead.name}`}
        placeholder="Add your own words, or send the answer as it is"
        onChange={(e) => setWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            onClose()
          } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            go()
          }
        }}
        className="selectable field-sizing-content block max-h-40 min-h-8 w-full resize-none bg-transparent px-2 py-1.5 text-[13.5px] leading-[1.5] text-ink outline-none placeholder:text-ink-3"
      />
      <div className="mt-1 flex items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate px-2 text-[12px] text-ink-3">The answer goes with it</span>
        <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button size="sm" variant="primary" disabled={sending} onClick={go}>Send to {lead.name}</Button>
      </div>
    </div>
  )
}

const Turn = memo(function Turn({ chatId, turn, lead, first }: { chatId: string; turn: SideTurn; lead?: { id: string; name: string }; first: boolean }) {
  const by = useStore((s) => s.members[turn.by]?.name)
  const [telling, setTelling] = useState(false)
  const open = openTurn(turn)
  const answered = turn.status === 'done' || (turn.status === 'stopped' && !!turn.answer)
  return (
    <article className={cn('group/turn py-6', !first && 'border-t border-line')} data-side-turn={turn.status}>
      <h3 className="selectable text-[15px] leading-[1.45] font-semibold tracking-[-0.005em] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">{turn.question}</h3>
      {turn.answer && (
        <div className="mt-2" aria-live={open ? 'off' : 'polite'}>
          <Markdown text={turn.answer} streaming={open} msg={`side:${turn.id}`} />
        </div>
      )}
      {open && !turn.answer && (
        <p className="mt-2 flex h-6 items-center gap-2 text-[13.5px] text-ink-3" role="status">
          <Spinner />
          <span className="min-w-0 truncate">{turn.status === 'waiting' ? 'Next, after the question above' : turn.doing || 'Looking at the work'}</span>
        </p>
      )}
      {turn.status === 'failed' && <p className="mt-2 text-[13.5px] text-warn-ink">{turn.error || 'There was no answer.'}</p>}
      {turn.status === 'stopped' && <p className="mt-2 text-[13px] text-ink-3">You stopped this answer.</p>}
      {!open && !telling && (
        <div className="mt-2.5 -ml-2 flex min-h-7 flex-wrap items-center gap-x-1 gap-y-1 text-[12.5px] text-ink-3">
          {answered && lead && (turn.told ? (
            <span className="flex h-7 items-center gap-1.5 px-2"><Check className="size-3.5 text-ok" strokeWidth={2.4} />{lead.name} has it</span>
          ) : (
            <button type="button" onClick={() => setTelling(true)} className="flex h-7 items-center gap-1.5 rounded-[8px] px-2 font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink">
              <CornerUpLeft className="size-3.5" strokeWidth={2} />Tell {lead.name}
            </button>
          ))}
          {!answered && (
            <button type="button" onClick={() => void askSide(chatId, turn.question)} className="flex h-7 items-center gap-1.5 rounded-[8px] px-2 font-medium text-ink-2 transition-colors hover:bg-hover hover:text-ink">
              <RotateCw className="size-3.5" strokeWidth={2} />Ask again
            </button>
          )}
          {answered && <CopyButton text={turn.answer} className="size-7" />}
          <span className="min-w-0 truncate px-1">
            {turn.how === 'record' && answered ? 'From the chat’s record' : by && lead && turn.by !== lead.id ? `Answered by ${by}` : ''}
            {turn.ms && answered ? <span className="tabular opacity-0 transition-opacity group-hover/turn:opacity-100 group-focus-within/turn:opacity-100">{turn.how === 'record' || (by && lead && turn.by !== lead.id) ? ' · ' : ''}{seconds(turn.ms)}</span> : null}
          </span>
        </div>
      )}
      {telling && lead && <TellForm chatId={chatId} turn={turn} lead={lead} onClose={() => setTelling(false)} />}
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

/** A question on the side: it knows the chat and does not disturb the work. Fills the stage. */
export function SideView({ chatId }: { chatId: string }) {
  const turns = useThread(chatId)
  const loaded = useSide((s) => !!s.threads[chatId])
  const draft = useSide((s) => s.drafts[chatId] || '')
  const wants = useSide((s) => s.wants)
  const lead = useStore((s) => leadOf(s))
  const who = useMemo(() => (lead ? { id: lead.id, name: lead.name } : undefined), [lead?.id, lead?.name])
  const { ideas, working } = useIdeas(chatId, lead?.id)
  const box = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const readied = useRef(0)
  const open = turns.find(openTurn)

  useEffect(() => void loadSide(chatId), [chatId])
  useEffect(() => box.current?.focus({ preventScroll: true }), [chatId, wants])

  // The newest answer stays in sight as it is written, unless the person has scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current
    const body = inner.current
    if (!el || !body) return
    follow.current = true
    const seen = new ResizeObserver(() => {
      if (follow.current) el.scrollTop = el.scrollHeight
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
    if (!q || !who) return
    follow.current = true
    if (typed) setSideDraft(chatId, '')
    void askSide(chatId, q).then((ok) => {
      if (!ok && typed && !useSide.getState().drafts[chatId]) setSideDraft(chatId, words)
    })
    box.current?.focus({ preventScroll: true })
  }
  const clear = (): void => void api.sideClear(chatId).catch((e) => useStore.getState().toast(errorText(e), 'warn'))

  return (
    <section className="@container flex h-full min-h-0 min-w-0 flex-col bg-surface text-ink" aria-label="On the side" data-side>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto" onScroll={(e) => {
        const el = e.currentTarget
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
      }}>
        {!loaded ? null : turns.length ? (
          <div ref={inner} className="mx-auto w-full max-w-[680px] px-5 pt-1 pb-4 @[560px]:px-8">
            {turns.map((t, i) => <Turn key={t.id} chatId={chatId} turn={t} lead={who} first={!i} />)}
          </div>
        ) : (
          <div className="mx-auto flex min-h-full w-full max-w-[680px] flex-col justify-center px-5 py-10 @[560px]:px-8">
            <h2 className="text-[22px] leading-[1.25] font-semibold tracking-[-0.015em] text-balance">Ask on the side</h2>
            <p className="mt-2 max-w-[46ch] text-[14px] leading-[1.55] text-ink-2">
              {who ? `${who.name} answers from what it knows about this chat.` : 'Add an account to ask about this chat.'} {working ? 'The work goes on and never sees the question.' : 'The conversation itself stays as it is.'}
            </p>
            {who && (
              <ul className="mt-6 border-t border-line">
                {ideas.map((q) => (
                  <li key={q} className="border-b border-line">
                    <button type="button" onClick={() => ask(q)} className="group/idea flex w-full items-center gap-3 py-3 text-left text-[14px] text-ink-2 transition-colors hover:text-ink">
                      <span className="min-w-0 flex-1">{q}</span>
                      <ArrowUp className="size-3.5 shrink-0 rotate-90 text-ink-4 transition-transform duration-150 group-hover/idea:translate-x-0.5 group-hover/idea:text-ink-2" strokeWidth={2} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="mx-auto w-full max-w-[680px] shrink-0 px-5 pb-4 @[560px]:px-8">
        {turns.length > 0 && (
          <div className="mb-2 flex items-center gap-1.5">
            <div className="flex h-7 min-w-0 flex-1 flex-wrap gap-x-1.5 gap-y-2 overflow-hidden">
              {ideas.filter((q) => turns[turns.length - 1].question !== q).map((q) => (
                <button key={q} type="button" onClick={() => ask(q)} className="h-7 shrink-0 rounded-full px-3 text-[12.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] transition-colors hover:bg-hover hover:text-ink">
                  {q}
                </button>
              ))}
            </div>
            <Button size="sm" variant="ghost" className="text-ink-3" onClick={clear}>Clear</Button>
          </div>
        )}
        <div className="flex items-end gap-1.5 rounded-[14px] bg-surface py-1.5 pr-1.5 pl-1 shadow-[inset_0_0_0_1px_var(--line-2)] transition-shadow focus-within:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_34%,transparent)]">
          <textarea
            ref={box}
            rows={1}
            value={draft}
            maxLength={SIDE_CHARS}
            disabled={!who}
            aria-label="Your question on the side"
            placeholder={working && who ? `Ask while ${who.name} works` : 'Ask about this chat'}
            onChange={(e) => {
              setSideDraft(chatId, e.target.value)
              if (e.target.value.trim()) ready()
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              ask(draft, true)
            }}
            className="selectable field-sizing-content block max-h-44 min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-[5.5px] text-[14px] leading-[1.5] text-ink outline-none placeholder:text-ink-3"
          />
          {open && !draft.trim() ? (
            <IconButton label="Stop this answer" side="top" onClick={() => void api.sideStop(chatId, open.id)} className="size-8 rounded-full bg-hover text-ink">
              <Square className="size-2.5 fill-current" strokeWidth={0} />
            </IconButton>
          ) : (
            <IconButton label="Ask" kbd="Enter" side="top" disabled={!draft.trim() || !who} onClick={() => ask(draft, true)} className="size-8 rounded-full bg-ink text-inverse hover:bg-ink hover:text-inverse active:bg-ink disabled:bg-active disabled:text-ink-4 disabled:opacity-100">
              <ArrowUp className="size-4" strokeWidth={2.4} />
            </IconButton>
          )}
        </div>
      </div>
    </section>
  )
}
