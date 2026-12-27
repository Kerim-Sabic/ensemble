import { memo, useMemo, useRef, useState } from 'react'
import { Popover } from 'radix-ui'
import { ArrowUpRight, Check, ChevronUp, CircleAlert, CircleDashed, CornerDownRight, FileText, ListChecks, MessageSquareQuote, RotateCcw, ShieldQuestion, SquareTerminal, UserCheck, X } from 'lucide-react'
import type { Item, Task } from '@shared/types'
import { evidenceStamp, type CheckRun, type Evidence } from '@shared/trace'
import { beyondCard, workState, type Gap, type Move, type Target, type WorkState } from '@shared/work'
import { useShallow } from 'zustand/react/shallow'
import { agentKey, isBusy, leadOf, useStore } from '@/store'
import { cn } from '@/lib/util'
import { EvidenceDetail, useEvidence } from '../evidence/Evidence'
import { revealItem } from './Transcript'
import { seedWork } from './Composer'
import { resumeOpenClips } from './ReviewCheckpoint'
import { chatReviewRecords } from './reviewRecords'
import { openReview, type ReviewRecord } from '@shared/review-progress'
import './work-bar.css'

// Work: where the latest substantial job in this chat stands, for the person coming back to it. What failed, what was
// left unfinished and what nobody has checked is said by the card under the answer (EndRow, FinishCard), with the way
// on beside it. One line above the message box is left for what no card can say: a message that was never sent, clips
// to pick up again, a reply that broke off, work the app's own end cut short, and a job the lead before this one had.
// It opens a panel with the request, what changed since, who did what, what the reply says next to what the record
// shows, what is open, and a few next moves. A move only fills the message box.

const NO_ITEMS: Item[] = []
const NO_TASKS: Task[] = []
const NO_LISTS: Item[][] = []
const NO_RECORDS: ReviewRecord[] = []

/** Hidden until the job changes: per chat, the request and what is open, in this window's storage. */
const hiddenKey = (chatId: string): string => `ensemble.work.hidden.${chatId}`
const signature = (w: WorkState): string => `${w.request?.itemId}|${w.gaps.map((g) => g.kind + g.text).join(',')}`

/** While anyone works the bar is not shown (the live strip has that place): nothing is worked out or read. */
const AT_WORK: WorkState = { show: false, tone: 'running', headline: 'Under way', laterRequest: false, readOnly: false, since: [], who: [], checks: [], reviews: [], changed: [], gaps: [], next: [], partial: false, reading: false }

function useWorkState(chatId: string): { state: WorkState; ev: Evidence | null } {
  // Who is at work, as one string, so streaming text does not redraw this. While anyone works, the transcripts are
  // not even subscribed to: a token stream costs this bar nothing, and no record is read until the work stops.
  const agentSig = useStore((s) => {
    let out = ''
    for (const st of Object.values(s.agents)) if (st.chatId === chatId) out += `${st.accountId}:${isBusy(st) ? 'busy' : st.phase};`
    return out
  })
  // Between two rounds of a repair nobody may be at work for a moment, and it is not over.
  const mending = useStore((s) => s.chats.find((c) => c.id === chatId)?.repair?.state === 'active')
  const busy = agentSig.includes(':busy;') || mending
  const lead = useStore((s) => leadOf(s, chatId))
  const leadId = lead?.id
  const items = useStore((s) => (busy || !leadId ? NO_ITEMS : s.items[agentKey(chatId, leadId)] ?? NO_ITEMS))
  // The chat's other transcripts (this chat's only): a lead that took over finds the job in the one before.
  const otherIds = useStore((s) => {
    if (busy) return ''
    const prefix = agentKey(chatId, '')
    return Object.keys(s.items).filter((k) => k.startsWith(prefix) && k !== agentKey(chatId, leadId || '')).map((k) => k.slice(prefix.length)).sort().join('|')
  })
  const otherLists = useStore(useShallow((s) => (otherIds ? otherIds.split('|').map((id) => s.items[agentKey(chatId, id)] ?? NO_ITEMS) : NO_LISTS)))
  const tasks = useStore((s) => s.tasks[chatId] ?? NO_TASKS)
  // The chat's native review checkpoints: the same list until one is added, and not read at all while anyone works.
  const records = useStore((s) => (busy ? NO_RECORDS : chatReviewRecords(s.items, chatId)))
  const chat = useStore((s) => s.chats.find((c) => c.id === chatId))
  const members = useStore((s) => s.members)
  const base = useMemo(() => {
    if (busy) return null
    const names: Record<string, string> = {}
    for (const [id, a] of Object.entries(members)) names[id] = a.name
    const agents = agentSig.split(';').filter(Boolean).map((x) => {
      const [accountId, phase] = x.split(':')
      return { accountId, phase: phase as 'idle' }
    })
    const others = otherIds ? otherIds.split('|').map((accountId, i) => ({ accountId, items: otherLists[i] ?? NO_ITEMS })) : []
    const open = openReview(records)
    return { cwd: chat?.cwd, names, leadId, lead: items, others, tasks, agents, goal: chat?.goal, recovery: chat?.recovery, busy: false,
      ...(open ? { review: { accountId: open.by, itemId: open.id, ts: open.ts, open: open.open } } : {}) }
  }, [chat?.cwd, chat?.goal, chat?.recovery, members, leadId, items, otherIds, otherLists, tasks, agentSig, busy, records])
  // First what was asked (no evidence needed), then the record since then.
  const first = useMemo(() => (base ? workState({ ...base, evidence: null }) : null), [base])
  const from = first?.request?.ts
  const stamp = busy ? '' : evidenceStamp({ goal: chat?.goal, tasks, records: items.length + otherLists.reduce((n, l) => n + l.length, 0) })
  const read = useEvidence(chatId, from ? { kind: 'since', from } : null, !!from && !busy, stamp)
  // A read that comes back for an earlier request (the job changed meanwhile) is not this job's record.
  const ev = read && read.from === from ? read : null
  const state = useMemo(() => (!base || !first ? AT_WORK : !first.request ? first : workState({ ...base, evidence: ev })), [base, first, ev])
  return { state, ev }
}

const GAP_ICON: Record<Gap['kind'], { icon: typeof Check; tone: string }> = {
  'check-failed': { icon: CircleAlert, tone: 'text-bad' },
  'task-failed': { icon: CircleAlert, tone: 'text-bad' },
  'reply-failed': { icon: CircleAlert, tone: 'text-bad' },
  'task-interrupted': { icon: RotateCcw, tone: 'text-warn' },
  stopped: { icon: RotateCcw, tone: 'text-warn' },
  unsent: { icon: CornerDownRight, tone: 'text-warn' },
  'task-open': { icon: CircleDashed, tone: 'text-warn' },
  'goal-open': { icon: CircleDashed, tone: 'text-warn' },
  'check-stale': { icon: ShieldQuestion, tone: 'text-warn' },
  'check-unknown': { icon: ShieldQuestion, tone: 'text-ink-3' },
  untested: { icon: ShieldQuestion, tone: 'text-warn' },
  uncertain: { icon: ShieldQuestion, tone: 'text-ink-3' },
  partial: { icon: CircleDashed, tone: 'text-ink-3' },
  'review-raised': { icon: UserCheck, tone: 'text-warn' },
  'review-open': { icon: RotateCcw, tone: 'text-warn' },
}

const CHECK_MARK: Record<CheckRun['state'], { label: string; tone: string }> = {
  passed: { label: 'passed', tone: 'text-ok' },
  failed: { label: 'failed', tone: 'text-bad' },
  stale: { label: 'not run again after changes', tone: 'text-warn' },
  unknown: { label: 'no clear result', tone: 'text-ink-3' },
  'not-run': { label: 'not run', tone: 'text-ink-3' },
}

const time = (ts: number): string => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

function Heading({ children }: { children: React.ReactNode }) {
  return <h4 className="work-heading">{children}</h4>
}

/** The panel's contents. */
function WorkDetail({ chatId, state, ev, close }: { chatId: string; state: WorkState; ev: Evidence; close(): void }) {
  const setModal = useStore((s) => s.setModal)
  const [evidenceOpen, setEvidenceOpen] = useState(false)
  const [allGaps, setAllGaps] = useState(false)
  const details = useRef<HTMLDivElement>(null)
  const openRecord = (): void => {
    setEvidenceOpen(true)
    requestAnimationFrame(() => {
      details.current?.focus({ preventScroll: true })
      details.current?.scrollIntoView({ block: 'start' })
    })
  }
  const go = (t?: Target): void => {
    if (!t) return
    if (t.kind === 'evidence') return openRecord()
    close()
    if (t.kind === 'task') setModal({ kind: 'task', taskId: t.id })
    else if (t.kind === 'item') {
      revealItem(chatId, t.accountId, t.itemId)
    } else if (t.kind === 'file') setModal({ kind: 'diff', chatId, path: t.path })
  }
  const move = (m: Move): void => {
    // A native review is carried on from its own checkpoint: the engine puts the files back, unapproved.
    if (m.id === 'resume-review' && m.target?.kind === 'item') {
      close()
      return void resumeOpenClips(chatId, m.target.itemId, m.target.accountId)
    }
    if (m.id === 'send-waiting' || !m.prompt) return go(m.target)
    if (!state.request) return
    seedWork(chatId, m.prompt, state.request.itemId)
    close()
  }
  const shownFiles = state.changed.slice(0, 6)
  const owner = state.owner
  return (
    <div className="work-detail">
      <div className="flex shrink-0 items-start gap-2 border-b border-line px-4 py-3">
        <ListChecks aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-2" />
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold text-ink">Work in this chat</div>
          <div className="text-[11.5px] text-ink-3">Since your request at {state.request ? time(state.request.ts) : '…'}</div>
        </div>
        <Popover.Close aria-label="Close" className="rounded-[7px] p-1 text-ink-3 hover:bg-hover hover:text-ink">
          <X className="size-3.5" />
        </Popover.Close>
      </div>

      <div className="work-body">
        {state.request && (
          <section className="px-4 pb-2" aria-label="Your request">
            <Heading>You asked</Heading>
            <button className="work-quote" onClick={() => owner && go({ kind: 'item', accountId: owner, itemId: state.request!.itemId })} title="Show it in the chat">
              <MessageSquareQuote aria-hidden className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
              <span className="line-clamp-3">{state.request.text}</span>
            </button>
            {state.since.length > 0 && (
              <ul className="mt-1 space-y-0.5">
                {state.since.slice(-3).map((x) => (
                  <li key={x.itemId}>
                    <button className="work-row" onClick={() => owner && go({ kind: 'item', accountId: owner, itemId: x.itemId })}>
                      <CornerDownRight aria-hidden className="size-3 shrink-0 text-ink-4" />
                      <span className="shrink-0 text-ink-3">{x.how === 'steered' ? 'Added while working' : x.how === 'continue' ? 'Continue' : x.how === 'answer' ? 'Your answer' : 'Follow-up'}</span>
                      <span className="min-w-0 truncate text-ink-2">{x.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {state.readOnly && <p className="mt-1 px-1.5 text-[11.5px] text-ink-3">Your request was read-only. Suggested follow-ups keep that constraint.</p>}
            {state.laterRequest && <p className="mt-1 px-1.5 text-[11.5px] text-ink-3">You’ve asked another question since then. Choose an action below to return to this request.</p>}
          </section>
        )}

        {state.gaps.length > 0 && (
          <section className="px-4 pb-2" aria-label="Still open">
            <Heading>Still open</Heading>
            <ul className="space-y-px">
              {state.gaps.slice(0, allGaps ? undefined : 8).map((g, i) => {
                const { icon: Icon, tone } = GAP_ICON[g.kind]
                return (
                  <li key={`${g.kind}-${i}`}>
                    <button className="work-row items-start" disabled={!g.target} onClick={() => go(g.target)}>
                      <Icon aria-hidden className={cn('mt-0.5 size-3.5 shrink-0', tone)} strokeWidth={2} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-ink">{g.text}</span>
                        {g.detail && <span className="block line-clamp-2 text-[11.5px] text-ink-3">{g.detail}</span>}
                      </span>
                      {g.target && <ArrowUpRight aria-hidden className="mt-0.5 size-3 shrink-0 text-ink-4" />}
                    </button>
                  </li>
                )
              })}
            </ul>
            {state.gaps.length > 8 && (
              <button className="work-link" aria-expanded={allGaps} onClick={() => setAllGaps(!allGaps)}>
                {allGaps ? 'Show fewer' : `Show ${state.gaps.length - 8} more`}
              </button>
            )}
          </section>
        )}

        <section className="px-4 pb-2" aria-label="Reply and checks">
          <Heading>Reply and checks</Heading>
          {state.reported && (
            <div className="work-said">
              <span className="text-[11.5px] font-medium text-ink-3">{state.reported.by}{state.reported.status === 'interrupted' ? ' · Interrupted reply' : state.reported.status === 'error' ? ' · Reply before error' : ' · Reported result'}</span>
              <span className="line-clamp-3 text-ink-2">{state.reported.text}</span>
            </div>
          )}
          <ul className="mt-1 space-y-px">
            {state.checks.map((r) => (
              <li key={r.command} className="work-row cursor-default">
                <SquareTerminal aria-hidden className={cn('mt-px size-3.5 shrink-0', CHECK_MARK[r.state].tone)} />
                <span className="shrink-0 font-medium text-ink">{r.what}</span>
                <span className={cn('shrink-0', CHECK_MARK[r.state].tone)}>{CHECK_MARK[r.state].label}</span>
                {r.summary && <span className="min-w-0 truncate text-ink-3">{r.summary}</span>}
              </li>
            ))}
            {state.reviews.slice(-3).map((r) => (
              <li key={`${r.by}-${r.ts}`} className="work-row cursor-default">
                <UserCheck aria-hidden className="mt-px size-3.5 shrink-0 text-ink-3" />
                <span className="shrink-0 font-medium text-ink">Review by {r.by}</span>
                <span className="min-w-0 truncate text-ink-3" title={r.verdict}>{r.verdict}</span>
              </li>
            ))}
            {!state.checks.length && state.changed.length > 0 && (
              <li className="work-row cursor-default text-ink-3">
                <ShieldQuestion aria-hidden className="mt-px size-3.5 shrink-0" />
                No checks recorded after the changes
              </li>
            )}
          </ul>
          <button className="work-link" aria-expanded={evidenceOpen} onClick={() => evidenceOpen ? setEvidenceOpen(false) : openRecord()}>
            {evidenceOpen ? 'Hide details' : 'Show recorded steps'}
          </button>
          {evidenceOpen && <div ref={details} tabIndex={-1} role="region" aria-label="Recorded steps" className="work-evidence"><EvidenceDetail chatId={chatId} ev={ev} /></div>}
        </section>

        {(state.who.length > 0 || shownFiles.length > 0) && (
          <section className="px-4 pb-2" aria-label="Who did what">
            <Heading>Who did what</Heading>
            <ul className="space-y-px">
              {state.who.slice(0, 5).map((x) => (
                <li key={x.id} className="work-row cursor-default">
                  <span className="shrink-0 font-medium text-ink">{x.name}</span>
                  <span className="min-w-0 truncate text-ink-3">{x.did}</span>
                </li>
              ))}
              {shownFiles.map((f) => (
                <li key={f.path}>
                  <button className="work-row" disabled={!f.inProject} onClick={() => go({ kind: 'file', path: f.shown })} title={f.inProject ? 'Show what changed in this file' : 'Outside the chat’s folder'}>
                    <FileText aria-hidden className="size-3.5 shrink-0 text-ink-3" />
                    <span className="min-w-0 truncate font-mono text-[11.5px] text-ink-2">{f.shown}</span>
                  </button>
                </li>
              ))}
              {state.changed.length > shownFiles.length && <li className="px-2 text-[11.5px] text-ink-4">and {state.changed.length - shownFiles.length} more files</li>}
            </ul>
          </section>
        )}

      </div>
      {state.next.length > 0 && (
        <section className="work-next" aria-label="Next">
          <div className="flex flex-col gap-1.5">
            {state.next.map((m, i) => (
              <button key={m.id} className={cn('work-move', i === 0 && 'work-move-first')} onClick={() => move(m)} title={m.why}>
                <span className="font-medium">{m.id === 'send-waiting' ? 'Show unsent message' : m.label}</span>
                <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
              </button>
            ))}
          </div>
          {state.next.some(m => m.prompt) && <p className="mt-2 text-[11.5px] text-ink-3">Review the draft before sending. It includes this chat’s work record.</p>}
        </section>
      )}
    </div>
  )
}

/** The next moves on their own, for the evidence under the latest answer. */
export function WorkMoves({ chatId }: { chatId: string }) {
  const { state } = useWorkState(chatId)
  const moves = state.show && state.tone === 'unverified' && state.request ? state.next.filter((m) => m.prompt) : []
  if (!moves.length) return null
  return (
    <div className="work-moves">
      {moves.map((m) => (
        <button key={m.id} type="button" className="work-action" title={`${m.why}. Fills the message box for you to review`} onClick={() => seedWork(chatId, m.prompt, state.request!.itemId)}>
          {m.label}
        </button>
      ))}
    </div>
  )
}

/** The line above the message box, and its panel. Nothing at all while there is nothing to decide. */
export const WorkBar = memo(function WorkBar({ chatId }: { chatId: string }) {
  const { state, ev } = useWorkState(chatId)
  const [opened, setOpened] = useState<string | null>(null)
  const open = !!opened && opened === state.request?.itemId
  const setOpen = (value: boolean): void => setOpened(value ? state.request?.itemId ?? null : null)
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(hiddenKey(chatId)) || ''
    } catch {
      return ''
    }
  })
  const cutShort = useStore((s) => !!s.chats.find((c) => c.id === chatId)?.recovery)
  const elsewhere = useStore((s) => !!state.owner && leadOf(s, chatId)?.id !== state.owner)
  if (!state.show || state.tone !== 'attention' || state.reading || !ev) return null
  const left = cutShort || elsewhere ? state.gaps : beyondCard(state.gaps)
  if (!left.length && !cutShort) return null
  const headline = left[0] && left[0] !== state.gaps[0] ? left[0].text : state.headline
  const sig = signature(state)
  if (hidden === sig) return null
  const hide = (): void => {
    setHidden(sig)
    try {
      localStorage.setItem(hiddenKey(chatId), sig)
    } catch {
      /* this window only */
    }
  }
  const first = left[0]?.kind === 'unsent' && !cutShort ? undefined : state.next[0]
  return (
    <div className="ws-side work-wrap mx-auto flex w-full max-w-[820px] shrink-0 items-center gap-1 px-7 pb-1.5" data-work={state.tone}>
      <span role="status" className="sr-only">Work in this chat: {headline}</span>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <button type="button" className="work-trigger" aria-label={`Work: ${headline}. Open details`}>
            <CircleAlert aria-hidden className="size-4 shrink-0 text-warn" strokeWidth={2} />
            <span className="min-w-0 flex-1 truncate font-medium text-ink" title={headline}>{headline}</span>
            <ChevronUp aria-hidden className={cn('size-3.5 shrink-0 text-ink-3', open && 'rotate-180')} />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content aria-label="Work in this chat" side="top" align="start" sideOffset={6} collisionPadding={14}
            className="work-panel no-drag z-[70] w-[460px] max-w-[92vw] overflow-y-auto rounded-[16px] bg-raised text-[12.5px] text-ink shadow-pop outline-none">
            <WorkDetail chatId={chatId} state={state} ev={ev} close={() => setOpen(false)} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {first && first.id === 'resume-review' && first.target?.kind === 'item' ? (
        <button type="button" className="work-action shrink-0" title={`${first.label}: puts the same files back in the message box, unapproved, for you to check`}
          onClick={() => first.target?.kind === 'item' && void resumeOpenClips(chatId, first.target.itemId, first.target.accountId)}>
          {first.label}
        </button>
      ) : first && first.prompt && state.request && (
        <button type="button" className="work-action shrink-0" title={`${first.label}: fills the message box for you to review`}
          onClick={() => seedWork(chatId, first.prompt, state.request!.itemId)}>
          {first.label}
        </button>
      )}
      <button type="button" className="work-hide shrink-0" aria-label="Hide until the work changes" title="Hide until the work changes" onClick={hide}>
        <X className="size-3.5" />
      </button>
    </div>
  )
})
