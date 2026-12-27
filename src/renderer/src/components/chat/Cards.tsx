import { OWN_CHOICE } from '@shared/decide'
import { requestScope, scopeLabel } from '@shared/request-scope'
import { ActivityLabel } from '../ActivityLabel'
import { ParallelCard } from './ParallelCard'
import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AlertTriangle, ArrowLeftRight, ArrowUpRight, Ban, Check, ChevronDown, CircleCheck, Hand, Repeat, Square, Target, CircleAlert, Clock, CornerDownRight, FileText, Folder, FolderOpen, Gauge, Hourglass, Info, MessageCircleQuestion, MousePointerClick, Pause, Play, RotateCcw, Globe, KeyRound, ShieldQuestion, Timer, UserPlus, X } from 'lucide-react'
import type { Account, AgentState, Item, Task } from '@shared/types'
import { describeTool, mediaKind, mediaPathsIn } from '@shared/tools'
import type { PlainAsk } from '@shared/plain-ask'
import { closedNoticeText } from '@shared/asks'
import { HandoverRow } from './HandoverRow'
import { RepairRow } from './RepairRow'
import { HeldAnswers, onePress } from '@shared/details'
import { reportWords } from '@shared/outcome'
import { clockTime } from '@shared/timebox'
import { MediaStrip, MediaView } from '../Media'
import { viewFrom } from '../Viewer'
import { agentKey, useStore } from '@/store'
import { useStanding } from '@/lib/standing'
import { accentVars, api, baseName, cn, duration, runLabel } from '@/lib/util'
import { Button, Spinner, Tip, inputClass } from '../ui'
import { Orb, OrbStack } from '../Orb'
import { BotButton } from '../GrokBotDialog'
import { CopyButton, EditButton } from './MessageActions'
import { MoveButton, MoveHint, MovedRow, useCanMove } from './MoveMessage'
import { reuseFiles, seedComposer, seedReview } from './Composer'
import { MarksRow } from '../result/MarksRow'
import { onlyMarks } from '../result/logic'
import { nativeClip } from '@shared/astra'
import { describe } from '../ultra/groups'
import { FanMark, StateDot } from '../ultra/neural/Marks'
import { Markdown } from '../Markdown'
import { useMessage } from '../iui/kit'
import { WentAlong } from '../iui/Along'
import { began, Done, rendered } from '@/lib/perf'
import { lapseLine } from '../watches/words'
import { friendlyError } from '@/lib/friendlyError'
import { OPERATOR_TOOL } from '@shared/operator-ui'
import { KEY_ASK } from '@shared/keys'
import { keyAskOf, keysMissing } from '@shared/key-words'
import { OperatorAsk } from '../operator/OperatorParts'
import { SocialReviewCard } from './SocialReviewCard'
import { AskThing, AskWords } from './AskWords'
import { CutAskList } from './CutAsk'
import { ReviewCheckpoint } from './ReviewCheckpoint'
import { olderReceipt, olderWords, reviewProgress } from '@shared/review-progress'
import { NotedLine } from '../memory/NotedLine'
import './rows.css'

type Of<K extends Item['kind']> = Extract<Item, { kind: K }>

const useAccountOf = (id: string): Account | undefined => useStore((s) => s.members[id])

/** Ticks once a second while `since` is set. */
export function useElapsed(since?: number): number {
  const [, force] = useState(0)
  useEffect(() => {
    if (!since) return
    const t = setInterval(() => force((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [since])
  return since ? Date.now() - since : 0
}

function Clamp({ text, lines = 5, compact, replyTo, msg }: { text: string; lines?: number; compact?: boolean; replyTo?: string; msg?: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > lines * 90 || text.split('\n').length > lines
  return (
    <div>
      <div className={cn(!open && long && 'relative overflow-hidden')} style={!open && long ? { maxHeight: `${lines * 1.6}em` } : undefined}>
        <Markdown text={text} compact={compact} replyTo={replyTo} msg={msg} />
        {!open && long && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[var(--clamp-bg,var(--surface))] to-transparent" />}
      </div>
      {long && (
        <button onClick={() => setOpen((o) => !o)} className="mt-1 text-[12px] font-medium text-ink-3 hover:text-ink">
          {open ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}

// ───────────── you ─────────────

export const UserBubble = memo(function UserBubble({ item, chatId, accountId }: { item: Of<'user'>; chatId?: string; accountId?: string }) {
  rendered('UserBubble')
  const [taking, setTaking] = useState(false)
  // Send now found that the reply under way has to stop first: asked here, never done unasked.
  const [confirmStop, setConfirmStop] = useState(false)
  const name = useStore((s) => (accountId ? s.members[accountId]?.name : undefined)) || 'The agent'
  // A message still waiting its turn can be taken back, or taken back into the box to change (with its files).
  const takeBack = async (edit: boolean): Promise<void> => {
    if (!chatId || !accountId) return
    setTaking(true)
    const got = await useStore.getState().dequeue(chatId, accountId, item.id)
    setTaking(false)
    if (got && edit) seedComposer(got.text, got.attachments)
  }
  // The way out of a long wait: this message goes now, into the work under way when it can take it.
  const sendNow = async (allowStop: boolean): Promise<void> => {
    if (!chatId || !accountId) return
    const st = useStore.getState()
    setTaking(true)
    try {
      const how = await api.sendNow(chatId, accountId, item.id, allowStop)
      setConfirmStop(how === 'needs-stop')
      if (how === 'steered') st.toast(`Sent into ${name}'s work under way.`)
      else if (how === 'next') st.toast(`Stopped ${name}'s reply under way. Your message starts now.`)
      else if (how === 'edit') {
        const got = await st.dequeue(chatId, accountId, item.id, true)
        if (got) seedComposer(got.text, got.attachments)
        st.toast(got ? 'It can no longer go as it was (a native review approval holds only for one message, on one account, until a restart). It is back in the message box: approve the clips again and send.' : 'It has already started.', 'warn')
      } else if (how === 'gone') st.toast('It has already started, or is no longer waiting.')
    } catch (e) {
      st.toast(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setTaking(false)
    }
  }
  const scope = requestScope(item.scope)
  const waiting = item.queued || item.unsent
  // Why it lies there, when it is not a reply under way that it waits for.
  const wait = useStanding(chatId || '')?.wait
  const held = item.queued && wait && wait.on !== 'person' ? wait.says : ''
  const movable = useCanMove(item, chatId, accountId)
  const setModal = useStore((s) => s.setModal)
  if (item.moved) return <MovedRow item={item} />
  return (
    <div className="flex animate-rise flex-col items-end py-2">
      {scope && <div className="mb-1 max-w-[82%] text-right text-[12px] text-ink-3" data-chosen={scope.kind}>{scopeLabel(scope)}</div>}
      {item.attachments && item.attachments.length > 0 && (
        <div className="mb-1.5 flex max-w-[82%] flex-wrap justify-end gap-1.5">
          {item.attachments.map((a) =>
            a.kind === 'image' ? (
              <img key={a.path} src={api.fileUrl(a.path)} alt={a.name} data-view-path={a.path} onClick={(e) => viewFrom(e.currentTarget, a.path)} className="h-20 cursor-zoom-in rounded-[10px] object-cover shadow-card" />
            ) : (
              <button key={a.path} onClick={() => void api.showInFolder(a.path)} className="flex h-7 items-center gap-1.5 rounded-[8px] bg-surface-2 px-2 text-[12px] text-ink-2 shadow-card hover:text-ink">
                {a.folder ? <Folder className="size-3.5" /> : <FileText className="size-3.5" />}
                {a.name}
              </button>
            ),
          )}
        </div>
      )}
      {chatId && accountId && !waiting && <ReuseClips item={item} chatId={chatId} accountId={accountId} />}
      {item.marks && <MarksRow marks={item.marks} chatId={chatId} />}
      {item.text && !(item.marks?.marks.length && onlyMarks(item.text, item.marks)) && (
        <div className="group/u relative max-w-[82%]">
          {/* Beside the bubble, on hover: they take no room, so nothing moves. */}
          <div className="pointer-events-none absolute right-full bottom-0.5 flex gap-0.5 pr-1 opacity-0 transition-opacity duration-150 group-hover/u:pointer-events-auto group-hover/u:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
            <BotButton text={item.text} />
            <CopyButton text={item.text} />
            {/* A queued message is changed with "Edit" under it, which also takes it out of the queue. */}
            {!item.queued && !item.unsent && <EditButton text={item.text} />}
            {movable && !waiting && <MoveButton item={item} chatId={chatId!} accountId={accountId!} />}
          </div>
          {movable && !waiting && <MoveHint item={item} chatId={chatId!} accountId={accountId!} />}
          <div className="selectable rounded-[18px] rounded-br-[6px] bg-surface-2 px-4 py-2.5 text-[14.5px] leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere] shadow-[inset_0_0_0_1px_var(--line)]">
            {item.text}
          </div>
        </div>
      )}
      {!!item.along?.length && <WentAlong lines={item.along} />}
      {!!item.readyBy && (
        <div className="mt-1 flex items-center gap-1 text-[11.5px] text-ink-3" data-ready-by>
          <Timer aria-hidden className="size-3" strokeWidth={2} />Ready by {clockTime(item.readyBy)}
        </div>
      )}
      {!waiting && (item.delivery === 'pending' || item.delivery === 'unconfirmed') && (
        <div className="mt-1 flex max-w-[82%] items-center gap-1.5 text-[12px] text-ink-2"
          role="status" data-delivery={item.delivery}>
          {item.delivery === 'pending' ? <><Clock className="size-3.5 shrink-0" />Waiting for Gemini to confirm delivery</> :
            <><CircleAlert className="size-3.5 shrink-0 text-warn" />Delivery unconfirmed. Check the reply before resending.</>}
        </div>
      )}
      {waiting && (
        <div className="mt-1 flex max-w-[82%] flex-wrap items-center justify-end gap-1 text-[11.5px] text-ink-3" data-waiting={item.unsent ? 'unsent' : 'queued'}>
          {item.unsent ? <CircleAlert className="size-3 text-warn" /> : <Clock className="size-3" />}
          {item.unsent ? `Not sent: the work was stopped before ${name} read this` : held || 'Waiting for the current reply to finish'}
          {chatId && accountId && (
            <>
              <span className="text-ink-4">·</span>
              <Tip label={item.unsent ? 'Sends it now, as it was, with its files' : 'Reaches the work under way now with its files. If that reply cannot take it, you are asked before it is stopped'} side="top">
                <button disabled={taking} onClick={() => void sendNow(false)} className="font-medium text-link hover:underline disabled:opacity-40">
                  Send now
                </button>
              </Tip>
              <span className="text-ink-4">·</span>
              <button disabled={taking} onClick={() => void takeBack(true)} className="font-medium text-ink-2 hover:text-ink disabled:opacity-40">
                Edit
              </button>
              <span className="text-ink-4">·</span>
              <button disabled={taking} onClick={() => void takeBack(false)} className="font-medium text-ink-2 hover:text-ink disabled:opacity-40">
                {item.unsent ? 'Remove' : 'Take back'}
              </button>
              {movable && (
                <>
                  <span className="text-ink-4">·</span>
                  <button disabled={taking} data-move onClick={() => setModal({ kind: 'move', chatId, accountId, itemId: item.id })} className="font-medium text-ink-2 hover:text-ink disabled:opacity-40">
                    Move to another chat
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      {waiting && confirmStop && chatId && accountId && (
        <div role="alert" className="mt-1.5 flex max-w-[82%] animate-rise flex-wrap items-center justify-end gap-x-2 gap-y-1 rounded-[10px] bg-warn-soft px-2.5 py-1.5 text-[12px] text-ink-2 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_28%,transparent)]">
          <span>{name}'s reply under way cannot take this message (it runs another model, or cannot read messages mid-reply). Its work so far is kept.</span>
          <button disabled={taking} onClick={() => void sendNow(true)} className="font-semibold text-ink hover:underline disabled:opacity-40">
            Stop the reply and send
          </button>
          <button disabled={taking} onClick={() => setConfirmStop(false)} className="font-medium text-ink-3 hover:text-ink">
            Cancel
          </button>
        </div>
      )}
    </div>
  )
})

// ───────────── goals and loops ─────────────

type AutoEvent = Of<'auto'>['event']

/** Icon, colour and the word for the detail, per goal or loop event. */
function autoLook(item: Of<'auto'>): { icon: typeof Target; tone: string; box: string; more: string; slim?: boolean } {
  const plain = 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]'
  const e: AutoEvent = item.event
  if (item.of === 'loop') {
    if (e === 'run' || e === 'set') return { icon: Repeat, tone: 'text-ink', box: plain, more: 'The message' }
    if (e === 'done') return { icon: Repeat, tone: 'text-ink-3', box: '', more: 'Why it ended', slim: true }
  }
  switch (e) {
    case 'set':
      return { icon: Target, tone: 'text-ink', box: plain, more: 'The goal' }
    case 'check':
      return { icon: RotateCcw, tone: 'text-ink-2', box: plain, more: 'What is missing' }
    case 'met':
      return { icon: CircleCheck, tone: 'text-ok', box: 'bg-ok-soft shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ok)_25%,transparent)]', more: 'How it was checked' }
    case 'blocked':
      return { icon: Hand, tone: 'text-warn', box: 'bg-warn-soft shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_28%,transparent)]', more: 'What it needs' }
    case 'paused':
      return { icon: Pause, tone: 'text-ink-3', box: '', more: 'Why', slim: true }
    case 'resumed':
      return { icon: Play, tone: 'text-ink-3', box: '', more: 'Why', slim: true }
    case 'stopped':
      return { icon: Square, tone: 'text-ink-3', box: '', more: 'Why', slim: true }
    default:
      return { icon: item.of === 'loop' ? Repeat : Target, tone: 'text-ink-3', box: '', more: 'More', slim: true }
  }
}

/** Something the app did by itself for a goal or a loop: a slim row, with the detail one click away. */
export const AutoRow = memo(function AutoRow({ item }: { item: Of<'auto'> }) {
  return item.of === 'repair' ? <RepairRow item={item} /> : <GoalRow item={item} />
})

function GoalRow({ item }: { item: Of<'auto'> }) {
  const look = autoLook(item)
  // What is missing, and why it is blocked, are worth seeing without a click.
  const [open, setOpen] = useState(item.event === 'blocked')
  const text = item.text?.trim() || ''
  const Icon = look.icon
  const time = new Date(item.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const title = item.title || (item.of === 'goal' ? 'Goal' : 'Loop')

  if (look.slim) {
    return (
      <div className="my-1.5 flex animate-rise items-start gap-2 text-[12.5px] text-ink-3">
        <Icon className={cn('mt-[2.5px] size-3.5 shrink-0', look.tone)} strokeWidth={2} fill={item.event === 'stopped' ? 'currentColor' : 'none'} />
        <span className="min-w-0 flex-1 leading-snug">
          <span className="font-medium text-ink-2">{title}</span>
          {text && <span className="selectable"> · {text}</span>}
        </span>
        <span className="tabular shrink-0 text-[11px] text-ink-4">{time}</span>
      </div>
    )
  }

  const met = item.event === 'met'
  return (
    <div className="my-2.5 animate-rise">
      <div className={cn('rounded-[12px] px-3 py-2', look.box)}>
        <button
          onClick={() => text && setOpen((o) => !o)}
          className={cn('flex w-full min-w-0 items-center gap-2 text-left text-[12.5px]', !text && 'cursor-default')}
        >
          <Icon className={cn('size-[15px] shrink-0', look.tone)} strokeWidth={2} />
          <span className={cn('min-w-0 truncate font-semibold', met ? 'text-ok' : item.event === 'blocked' ? 'text-warn' : 'text-ink')}>{title}</span>
          {text && !open ? <span className="min-w-0 flex-1 basis-0 truncate text-ink-2">{text}</span> : <span className="flex-1" />}
          <span className="tabular shrink-0 text-[11px] text-ink-4">{time}</span>
          {text && <ChevronDown className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />}
        </button>
        {text && open && (
          <div className="mt-1 animate-fade-in pl-[23px]">
            <div className="mb-0.5 text-[11px] font-medium text-ink-3">{look.more}</div>
            <div className="selectable text-[13px] leading-[1.5] whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">{text}</div>
          </div>
        )}
      </div>
    </div>
  )
}

// ───────────── from a teammate ─────────────

export const PeerCard = memo(function PeerCard({ item, onOpen }: { item: Of<'peer'>; onOpen(accountId: string): void }) {
  const from = useAccountOf(item.from)
  const name = from?.name || 'A teammate'
  // A returned report is available in full on demand. Keep questions, failures
  // and other messages visible, since those can require an immediate decision.
  const [expanded, setExpanded] = useState(false)
  // A report is one asking wherever it is shown; anything else is a message of its own.
  const msg = useMessage(item.tag === 'result' ? item : { ...item, taskId: undefined }, item.tag === 'result' ? item.from : undefined)
  if (item.tag === 'result' && item.status === 'done' && item.title) {
    return (
      <div className="report" style={accentVars(from?.accent)}>
        <div className="report-line">
          <button type="button" className="report-who" disabled={!from} onClick={() => from && onOpen(from.id)} aria-label={'Open ' + name}>
            <Orb account={from} size={15} />
            <span className="truncate">{name}</span>
          </button>
          <button type="button" className="report-what" aria-expanded={expanded} title={expanded ? 'Fold the report' : 'Read the report'} onClick={() => setExpanded(!expanded)}>
            <span className="min-w-0 flex-1 truncate">{item.title}</span>
            {/* Not read yet by whoever asked: a dot until it is, then the tick. */}
            {item.queued ? <Tip label="In, and read next"><span className="report-new" /></Tip> : <Check aria-hidden className="size-3.5 shrink-0 text-ok" strokeWidth={2.3} />}
            <ChevronDown aria-hidden className={cn('report-more', expanded && 'rotate-180')} />
          </button>
        </div>
        {expanded && <div className="mt-1 mb-3 ml-[7px] animate-fade-in border-l border-line pl-4"><Markdown text={reportWords(item.text)} compact replyTo={item.from} msg={msg} /></div>}
      </div>
    )
  }
  const verb =
    item.tag === 'task'
      ? 'handed over a task'
      : item.tag === 'result'
        ? item.status === 'done'
          ? 'reported back'
          : item.status === 'cancelled'
            ? 'was stopped'
            : 'ran into a problem'
        : item.tag === 'question'
          ? 'is waiting on an answer to this'
          : 'sent a note'
  return (
    <div className="animate-rise py-2" style={accentVars(from?.accent)}>
      <div
        className="rounded-[14px] bg-[var(--a-soft)] px-4 py-3 shadow-[inset_0_0_0_1px_var(--a-line)]"
        style={{ ['--clamp-bg' as string]: 'color-mix(in oklab, var(--a2) 9%, var(--surface))' }}
      >
        <div className="mb-1.5 flex items-center gap-2 text-[12.5px]">
          <button onClick={() => from && onOpen(from.id)} className="flex shrink-0 items-center gap-2 font-semibold hover:underline">
            <Orb account={from} size={16} />
            {name}
          </button>
          <span className="min-w-0 flex-1 truncate text-ink-2">
            {verb}
            {item.title && <span className="font-medium text-ink"> · {item.title}</span>}
          </span>
          {item.tag === 'result' && item.status === 'done' && <Check className="size-3.5 shrink-0 text-ok" strokeWidth={2.5} />}
          {item.tag === 'result' && item.status === 'failed' && <CircleAlert className="size-3.5 shrink-0 text-bad" />}
          {item.queued && (
            <Tip label="It is read as soon as the current step ends" side="top">
              <span className="shrink-0 text-[11.5px] text-ink-3">{item.tag === 'result' ? 'not read yet' : 'read next'}</span>
            </Tip>
          )}
        </div>
        <Clamp text={item.tag === 'result' ? reportWords(item.text) : item.text} lines={item.tag === 'result' ? 7 : 4} compact replyTo={item.from} msg={msg} />
      </div>
    </div>
  )
})

// ───────────── handing work off ─────────────

const STATUS: Record<Task['status'], string> = { queued: 'Queued', running: 'Working', done: 'Done', failed: 'Failed', cancelled: 'Stopped', interrupted: 'Cut short' }

/** "Waits for t1 and t2" while a task is lined up behind others. */
export const waitingLabel = (t: { waitingOn?: string[]; waitingFor?: string; holding?: boolean; status?: string; parkedUntil?: number; stopped?: Task['stopped']; nearLimit?: Task['nearLimit'] } | undefined): string =>
  t?.status === 'failed' && t.stopped
    ? t.stopped === 'limit' ? 'Stopped at its limit' : 'Stopped, going in circles'
    : t?.waitingOn?.length
    ? // Who it waits for, by name; never the task ids the engine keeps.
      `Waits for ${t.waitingFor || (t.waitingOn.length === 1 ? 'another task' : `${t.waitingOn.length} other tasks`)}`
    : t?.parkedUntil && t.status === 'queued'
      ? `Waits for allowance · ${new Date(t.parkedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : t?.holding && t.status === 'running'
        ? 'Waiting on its agents'
        : t?.nearLimit && t.status === 'running'
          ? 'Wrapping up near its limit'
          : ''

export const DelegateCard = memo(function DelegateCard({
  item,
  chatId,
  onOpen,
}: {
  item: Of<'delegate'>
  chatId: string
  onOpen(accountId: string): void
}) {
  began('DelegateCard')
  rendered('DelegateCard')
  const to = useAccountOf(item.to)
  const task = useStore((s) => s.tasks[chatId]?.find((t) => t.id === item.taskId))
  const agent = useStore((s): AgentState | undefined => s.agents[agentKey(chatId, item.to)])
  const status = task?.status || 'queued'
  const working = status === 'running'
  const elapsed = useElapsed(working ? task?.startedAt : undefined)
  const took = task?.startedAt && task.finishedAt ? task.finishedAt - task.startedAt : 0
  return (
    <button
      onClick={() => to && onOpen(to.id)}
      style={accentVars(to?.accent)}
      className="group/d flex min-w-0 animate-rise flex-col rounded-[14px] bg-surface px-3.5 py-3 text-left shadow-card transition-shadow duration-200 hover:shadow-float"
    >
      <div className="flex w-full items-center gap-2">
        <Orb account={to} size={18} live={working} />
        <span className="truncate text-[12.5px] font-semibold">{to?.name || 'Teammate'}</span>
        <span className="flex-1" />
        <span
          className={cn(
            'tabular flex items-center gap-1.5 text-[11.5px] font-medium',
            status === 'done' ? 'text-ok' : status === 'failed' ? (task?.stopped === 'limit' ? 'text-warn' : 'text-bad') : status === 'cancelled' ? 'text-ink-3' : status === 'interrupted' ? 'text-warn' : 'text-ink-2',
          )}
        >
          {status === 'done' && <Check className="size-3" strokeWidth={2.75} />}
          {status === 'failed' && <CircleAlert className="size-3" />}
          {status === 'cancelled' && <Ban className="size-3" />}
          {status === 'interrupted' && <Pause className="size-3" />}
          {waitingLabel(task) || STATUS[status]}
          {working && elapsed >= 1000 && <span className="text-ink-3">{duration(elapsed)}</span>}
          {status === 'done' && took > 0 && <span className="font-normal text-ink-3">{duration(took)}</span>}
        </span>
      </div>
      <div className="mt-2 line-clamp-2 text-[13.5px] leading-snug font-medium">{item.title}</div>
      <div className="mt-1.5 flex h-[18px] w-full items-center text-[12px]">
        {working ? (
          <span className="shimmer-text truncate">{agent?.activity || 'Working'}</span>
        ) : task && runLabel(task) ? (
          // The lead picked a model or an effort for this task; say which.
          <span className="flex min-w-0 items-center gap-1.5 text-ink-3">
            <Gauge className="size-3 shrink-0" strokeWidth={1.9} />
            <span className="truncate">{runLabel(task)}</span>
          </span>
        ) : (
          <span className="flex items-center gap-1 text-ink-3 opacity-0 transition-opacity group-hover/d:opacity-100">
            Open <ArrowUpRight className="size-3" />
          </span>
        )}
      </div>
      <Done name="DelegateCard" />
    </button>
  )
})

const NO_TASKS: Task[] = []
const NO_PEOPLE: Account[] = []
const ORDER: Record<Task['status'], number> = { running: 0, queued: 1, interrupted: 2, failed: 3, done: 4, cancelled: 5 }

/** Many tasks handed out at once: one card that says to whom, with how far they have got. Opens to one line per task. */
export const DelegateGroup = memo(function DelegateGroup({ items, chatId, onOpen }: { items: Of<'delegate'>[]; chatId: string; onOpen(accountId: string): void }) {
  const [open, setOpen] = useState(false)
  const tasks = useStore((s) => s.tasks[chatId] ?? NO_TASKS)
  const members = useStore((s) => s.members)
  const ultra = useStore((s) => !!s.chats.find((c) => c.id === chatId)?.ultra)
  const from = useStore((s) => (items[0] ? s.members[(s.tasks[chatId] ?? NO_TASKS).find((t) => t.id === items[0].taskId)?.from || ''] : undefined))
  const rows = useMemo(() => {
    const byId = new Map(tasks.map((t) => [t.id, t]))
    return items
      .map((d) => ({ d, t: byId.get(d.taskId), to: members[d.to] }))
      .sort((a, b) => ORDER[a.t?.status || 'queued'] - ORDER[b.t?.status || 'queued'])
  }, [items, tasks, members])
  const people = useMemo(() => {
    const seen = new Set<string>()
    const out: Account[] = []
    for (const d of items) {
      const a = members[d.to]
      if (a && !seen.has(a.id)) {
        seen.add(a.id)
        out.push(a)
      }
    }
    return out.length ? out : NO_PEOPLE
  }, [items, members])
  const count = (st: Task['status']): number => rows.filter((r) => (r.t?.status || 'queued') === st).length
  const parts = [
    { n: count('running'), text: 'working', tone: 'font-medium text-ink-2' },
    { n: count('queued'), text: 'waiting', tone: '' },
    { n: count('done'), text: 'done', tone: 'text-ok' },
    { n: count('failed'), text: 'failed', tone: 'text-bad' },
  ].filter((x) => x.n > 0)
  // A teammate may hand part of its task on (a sub-agent's task). The run's totals count those too, so say so here.
  const handedOn = useMemo(() => {
    const ids = new Set(items.map((d) => d.taskId))
    const byId = new Map(tasks.map((t) => [t.id, t]))
    const kids = tasks.filter((t) => t.parentTaskId && ids.has(t.parentTaskId))
    const by = [...new Set(kids.map((t) => members[byId.get(t.parentTaskId as string)?.to || '']?.name).filter((n): n is string => !!n))]
    return { n: kids.length, by }
  }, [items, tasks, members])
  return (
    <div data-on-bench className={cn('my-3 animate-rise overflow-hidden rounded-[14px]', ultra ? 'ux-ultra-frame' : 'bg-surface shadow-card')}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-hover">
        {ultra ? (
          // In Ultra, a stage reads as a piece of the network: one agent fanning work out.
          <FanMark from={from} to={rows.map((r) => r.to).filter((a): a is Account => !!a)} states={rows.map((r) => r.t?.status)} />
        ) : (
          <OrbStack accounts={people.map((a) => ({ ...a, live: false }))} size={20} max={4} />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold">
            Handed out {items.length} tasks to {describe(people)}
          </span>
          <span className="tabular mt-0.5 block truncate text-[12px] text-ink-3">
            {parts.map((x, i) => (
              <span key={x.text} className={x.tone}>
                {i > 0 && <span className="font-normal text-ink-4"> · </span>}
                {x.n} {x.text}
              </span>
            ))}
            {handedOn.n > 0 && (
              <span>
                <span className="text-ink-4"> · </span>
                {handedOn.n} more handed on by {handedOn.by.length ? handedOn.by.join(' and ') : 'a teammate'}
              </span>
            )}
          </span>
        </span>
        {/* One mark per task: how far the whole batch has got, at a glance. */}
        <span className="flex max-w-[28%] shrink-0 flex-wrap items-center justify-end gap-[3px]" aria-hidden>
          {rows.map(({ d, t, to }) =>
            ultra ? (
              <StateDot key={d.id} status={t?.status} account={to} size={9} />
            ) : (
              <span
                key={d.id}
                className={cn(
                  'size-[6px] rounded-full',
                  t?.status === 'done' ? 'bg-ok' : t?.status === 'running' ? 'animate-pulse-soft bg-ink-2' : t?.status === 'failed' ? 'bg-bad' : 'bg-line-2',
                )}
              />
            ),
          )}
        </span>
        <ChevronDown className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="animate-fade-in border-t border-line px-1.5 py-1.5">
          {rows.map(({ d, t, to }) => {
            const st = t?.status || 'queued'
            return (
              <button
                key={d.id}
                onClick={() => to && onOpen(to.id)}
                style={accentVars(to?.accent)}
                className="flex w-full items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-hover"
              >
                {ultra ? <StateDot status={st} account={to} size={14} /> : <Orb account={to} size={15} live={st === 'running'} />}
                <span className="w-[92px] shrink-0 truncate font-medium">{to?.name || 'Teammate'}</span>
                <span className="min-w-0 flex-1 truncate text-ink-2">{d.title}</span>
                <span
                  className={cn(
                    'tabular shrink-0 text-[11.5px]',
                    st === 'done' ? 'text-ok' : st === 'failed' ? (t?.stopped === 'limit' ? 'text-warn' : 'text-bad') : st === 'running' ? 'font-medium text-ink-2' : 'text-ink-3',
                  )}
                >
                  {waitingLabel(t) || STATUS[st]}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
})

/** Several agents joining at once: one line with their faces, opening to who they are. */
export const SpawnGroup = memo(function SpawnGroup({ items, onOpen }: { items: Of<'spawn'>[]; onOpen(accountId: string): void }) {
  const [open, setOpen] = useState(false)
  const members = useStore((s) => s.members)
  const people = useMemo(() => items.map((i) => members[i.agentId]).filter((a): a is Account => !!a), [items, members])
  return (
    <div className="my-2.5 animate-rise overflow-hidden rounded-[14px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-hover">
        <OrbStack accounts={people.map((a) => ({ ...a, live: false }))} size={20} max={5} />
        <span className="min-w-0 flex-1 truncate text-[13px]">
          <span className="font-semibold">{items.length} agents joined the chat</span>
          <span className="text-ink-3"> · {describe(people)}</span>
        </span>
        <UserPlus className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.75} />
        <ChevronDown className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="animate-fade-in border-t border-line px-1.5 py-1.5">
          {items.map((i) => {
            const a = members[i.agentId]
            return (
              <button
                key={i.id}
                onClick={() => a && !a.spawned?.gone && onOpen(a.id)}
                style={accentVars(a?.accent)}
                className="flex w-full items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-hover"
              >
                <Orb account={a} size={15} off={!!a?.spawned?.gone} />
                <span className="w-[92px] shrink-0 truncate font-medium">{a?.name || i.name}</span>
                <span className="min-w-0 flex-1 truncate text-ink-2">{i.role}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
})

/** A question this teammate put to another, with the answer once it is back. */
export const AskCard = memo(function AskCard({ item, onOpen }: { item: Of<'ask'>; onOpen(accountId: string): void }) {
  const to = useAccountOf(item.to)
  const waiting = item.status === 'waiting'
  const elapsed = useElapsed(waiting ? item.ts : undefined)
  return (
    <div className="my-2.5 animate-rise" style={accentVars(to?.accent)}>
      <div className="flex items-start gap-2 text-[13px]">
        <MessageCircleQuestion className="mt-[3px] size-[15px] shrink-0 text-ink-3" strokeWidth={1.75} />
        <div className="min-w-0 flex-1">
          <span className="text-ink-2">Asked </span>
          <button onClick={() => to && onOpen(to.id)} className="inline-flex items-center gap-1.5 align-middle font-medium text-ink hover:underline">
            <Orb account={to} size={13} live={waiting} /> {to?.name || 'a teammate'}
          </button>
          <span className="selectable ml-1.5 text-ink-2">{item.text}</span>
        </div>
        {waiting ? (
          <span className="tabular flex shrink-0 items-center gap-1 text-[11.5px] text-ink-3">
            <Hourglass className="size-3" /> {elapsed > 3000 ? duration(elapsed) : 'waiting'}
          </span>
        ) : (
          item.durationMs !== undefined && item.durationMs > 1500 && <span className="tabular shrink-0 text-[11.5px] text-ink-4">{duration(item.durationMs)}</span>
        )}
      </div>
      {!waiting && item.answer && (
        <div
          className={cn('mt-1.5 ml-[23px] rounded-[12px] px-3.5 py-2.5', item.status === 'answered' ? 'bg-[var(--a-soft)] shadow-[inset_0_0_0_1px_var(--a-line)]' : 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]')}
          style={{ ['--clamp-bg' as string]: item.status === 'answered' ? 'color-mix(in oklab, var(--a2) 9%, var(--surface))' : 'var(--surface-2)' }}
        >
          {item.status === 'answered' ? <Clamp text={item.answer} lines={6} compact replyTo={item.to} msg={item.id} /> : <span className="text-[12.5px] text-ink-3">{item.answer}</span>}
        </div>
      )}
    </div>
  )
})

/** A new agent this one started in the chat. Opens the agent's own conversation. */
export const SpawnCard = memo(function SpawnCard({ item, onOpen }: { item: Of<'spawn'>; onOpen(accountId: string): void }) {
  const agent = useAccountOf(item.agentId)
  const base = useAccountOf(item.base)
  const gone = !!agent?.spawned?.gone
  return (
    <div data-on-bench className="report animate-rise" style={accentVars(agent?.accent)}>
      <button type="button" className="report-line report-joined" disabled={!agent || gone} title={base ? `A new agent, on ${base.name}'s account` : 'A new agent'} onClick={() => agent && !gone && onOpen(agent.id)}>
        <Orb account={agent} size={15} off={gone} />
        <span className="shrink-0 font-medium text-ink">{agent?.name || item.name}</span>
        <span className="shrink-0 text-ink-3">{gone ? 'joined, and was sent home' : 'joined'}</span>
        <span className="min-w-0 truncate text-ink-3">· {item.role}</span>
      </button>
    </div>
  )
})

export const OutgoingRow = memo(function OutgoingRow({ item, onOpen }: { item: Of<'outgoing'>; onOpen(accountId: string): void }) {
  const to = useAccountOf(item.to)
  return (
    <div className="my-1.5 flex animate-rise items-start gap-2 text-[13px] text-ink-2">
      <CornerDownRight className="mt-[3px] size-[15px] shrink-0 text-ink-3" strokeWidth={1.75} />
      <div className="min-w-0">
        <button onClick={() => to && onOpen(to.id)} className="inline-flex items-center gap-1.5 align-middle font-medium text-ink hover:underline">
          <Orb account={to} size={13} /> {to?.name || 'teammate'}
        </button>
        <span className="selectable ml-1.5">{item.text}</span>
      </div>
    </div>
  )
})

// ───────────── asking you ─────────────

/** The time now, refreshed every 30 s while `on`: enough for "Lapses in 38 min", and nothing runs while off. */
function useMinuteNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [on])
  return now
}

/** An unattended approval covers one exact call; this shows what it would send, folded away until asked. */
function ExactCall({ input }: { input: unknown }) {
  const [open, setOpen] = useState(false)
  const text = useMemo(() => {
    if (input === undefined || input === null) return ''
    if (typeof input === 'object' && !Object.keys(input as object).length) return ''
    try {
      return JSON.stringify(input, null, 2)
    } catch {
      return ''
    }
  }, [input])
  if (!text) return null
  return (
    <div className="mt-2.5">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-[12px] font-medium text-ink-2 hover:text-ink">
        {open ? 'Hide the exact call' : 'Show the exact call'}
        <ChevronDown className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open && (
        <pre className="selectable mt-1.5 max-h-48 animate-fade-in overflow-auto rounded-[9px] bg-surface px-3 py-2 font-mono text-[11.5px] leading-[1.55] whitespace-pre-wrap text-ink shadow-[inset_0_0_0_1px_var(--line)]">
          {text}
        </pre>
      )}
    </div>
  )
}

// A question about a key has a box to type it into, and comes when there is one.
const loadKeyCard = (): Promise<typeof import('./KeyCard')> => import('./KeyCard')
const KeyCard = lazy(() => loadKeyCard().catch(loadKeyCard))

/** `chatId`: its chat, for the folder the words are about. `about`: with the thing beside it, where the page around it does not show it. */
export const PermissionCard = memo(function PermissionCard({ item, chatId, about }: { item: Of<'permission'>; chatId?: string; about?: boolean }) {
  if (item.social) return <SocialReviewCard item={item} data={item.social} />
  if (item.toolName === OPERATOR_TOOL) return <OperatorAsk item={item} className="my-3" />
  if (item.toolName === KEY_ASK && item.status === 'pending') {
    return (
      <Suspense fallback={<div className="my-3 min-h-[142px] rounded-[14px] bg-warn-soft p-4 pl-[44px] text-[14px] leading-[1.4] font-semibold shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">{item.title}</div>}>
        <KeyCard item={item} />
      </Suspense>
    )
  }
  return <ToolPermissionCard item={item} chatId={chatId} about={about} />
})

/** Whether a line and its two answers say all of it: the app is sure what it does, or all of the command is in the line. Anything with more to read is answered in its card. */
export const fitsOneLine = (item: Of<'permission'>, ask: PlainAsk): boolean => {
  const input = item.input && typeof item.input === 'object' ? (item.input as Record<string, unknown>) : {}
  return !item.social && item.toolName !== OPERATOR_TOOL && !item.unattended && typeof input.plan !== 'string' && !keysMissing(keyAskOf(item.toolName, input)).length && (ask.sure || ask.exact === '' || (ask.of === 'command' && ask.exact.length <= 60 && !/[\r\n]/.test(ask.exact)))
}

/** The answers to a permission: in its card, and in the status line when no card is on screen. The same words in both. */
export function PermissionAnswers({ item }: { item: Of<'permission'> }) {
  const [busy, setBusy] = useState(false)
  // Letting a teammate take the mouse is a bigger yes than one command, and is worded that way.
  const hands = item.toolName === 'mcp__team__computer'
  const personalBrowser = item.toolName === 'mcp__team__your_browser'
  const browserChat = personalBrowser && item.canRemember
  const colab = item.toolName === 'mcp__team__colab_open'
  const key = item.toolName === KEY_ASK
  // One that is not in the safe yet is typed in on its card: there is no yes to it without that box.
  const boxFirst = key && keysMissing(keyAskOf(item.toolName, item.input)).length > 0
  const answer = (d: 'allow' | 'always' | 'deny'): void => {
    setBusy(true)
    void api.respondPermission(item.requestId, d)
  }
  return (
    <>
      {!boxFirst && (
        <Button variant="primary" size="sm" disabled={busy} onClick={() => answer('allow')}>
          {hands || browserChat || colab || key ? 'Allow in this chat' : personalBrowser ? 'Allow this site' : 'Allow'}
        </Button>
      )}
      {item.canRemember && (
        <Button size="sm" disabled={busy} onClick={() => answer('always')}>
          {hands || browserChat ? 'Always allow' : 'Always allow this'}
        </Button>
      )}
      <Button variant="ghost" size="sm" disabled={busy} onClick={() => answer('deny')}>
        Don't allow
      </Button>
    </>
  )
}

const ToolPermissionCard = memo(function ToolPermissionCard({ item, chatId, about }: { item: Of<'permission'>; chatId?: string; about?: boolean }) {
  const s = describeTool(item.toolName, item.input)
  const input = (item.input && typeof item.input === 'object' ? item.input : {}) as Record<string, unknown>
  const command = typeof input.command === 'string' ? input.command : ''
  const file = typeof input.file_path === 'string' ? input.file_path : ''
  const plan = typeof input.plan === 'string' ? input.plan : ''
  // Letting a teammate take the mouse is a bigger yes than one command, and is worded that way.
  const hands = item.toolName === 'mcp__team__computer'
  const personalBrowser = item.toolName === 'mcp__team__your_browser'
  const browserChat = personalBrowser && item.canRemember
  const colab = item.toolName === 'mcp__team__colab_open'
  // Asked by the guard in a run nobody was watching: the user comes back to it later, so the card
  // says why it asks, what the run has read, when it lapses and exactly what would be sent.
  const away = !!item.unattended
  const plainWords = !away && !hands && !personalBrowser && !colab && !plan
  const now = useMinuteNow(away && item.status === 'pending' && !!item.expiresAt)
  // The guard's title is already the call in plain words ("Use github: create_issue {…}").
  const what = hands ? 'control of this computer'
    : colab ? 'Google Colab in this chat'
    : browserChat ? (item.status === 'always' ? 'browser access for all chats and sites' : 'browser access in this chat')
    : (away || personalBrowser) && item.title ? item.title
    : `${s.doing}${s.target ? ` ${s.target}` : ''}`

  if (item.status !== 'pending') {
    // Once allowed, the action's own row tells the story. Only a "no" needs a trace, and so does an
    // unattended ask that ended unanswered (lapsed, or the run was stopped): nothing was done.
    if (item.status === 'allowed' || (item.status === 'expired' && !away)) return null
    if (item.status === 'expired') {
      return (
        <div className="my-1.5 flex items-center gap-2 text-[13px] text-ink-2">
          <Hourglass className="size-[15px] shrink-0 text-ink-3" strokeWidth={2} />
          <span className="min-w-0 truncate">
            The request ended and nothing was done
            <span className="ml-1.5 text-ink-3">{what}</span>
          </span>
        </div>
      )
    }
    const always = item.status === 'always'
    return (
      <div className="my-1.5 flex items-center gap-2 text-[13px] text-ink-2">
        {always ? <Check className="size-[15px] shrink-0 text-ok" strokeWidth={2.25} /> : <X className="size-[15px] shrink-0 text-ink-3" strokeWidth={2.25} />}
        <span className="min-w-0 truncate">
          {always ? (browserChat ? 'You always allow' : 'You chose to always allow this') : item.decided ? 'Left for you' : 'You declined'}
          <span className="ml-1.5 text-ink-3">{what}</span>
        </span>
      </div>
    )
  }

  return (
    <div className="my-3 animate-rise rounded-[14px] bg-warn-soft p-4 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
      <div className="flex items-start gap-2.5">
        {hands ? <MousePointerClick className="mt-px size-[18px] shrink-0 text-warn" strokeWidth={1.9} /> : <ShieldQuestion className="mt-px size-[18px] shrink-0 text-warn" strokeWidth={1.9} />}
        <div className="ask-row">
          {/* The mouse, a browser and a plan have cards of their own words; so has what was asked while nobody watched. */}
          {plainWords ? (
            <div className="ask-both">
              <AskWords item={item} chatId={chatId} />
              {about && chatId && <AskThing chatId={chatId} />}
            </div>
          ) : (
            <div className="selectable text-[13.5px] leading-snug font-semibold">{item.title}</div>
          )}
          {away && (
            <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-ink-3">
              <Clock className="size-3 shrink-0" strokeWidth={2} />
              <span>
                Asked while nobody was watching this run
                {item.expiresAt ? ` · ${lapseLine(item.expiresAt, now)}` : ''}
              </span>
            </div>
          )}
          {away && item.risk?.length ? (
            <ul className="mt-2 space-y-1 text-[12.5px] leading-snug text-ink-2">
              {item.risk.map((r, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mt-[0.5em] size-1 shrink-0 rounded-full bg-warn" />
                  <span className="selectable min-w-0">{r}</span>
                </li>
              ))}
            </ul>
          ) : (
            !plainWords && item.detail && <div className="mt-0.5 text-[12.5px] text-ink-2">{item.detail}</div>
          )}
          {away && !command && !file && !plan && <ExactCall input={item.input} />}
          {!plainWords && (command || file) && (
            <pre className="selectable mt-2.5 max-h-40 overflow-auto rounded-[9px] bg-surface px-3 py-2 font-mono text-[12px] leading-[1.55] whitespace-pre-wrap text-ink shadow-[inset_0_0_0_1px_var(--line)] [font-variant-ligatures:none]">
              {command || file}
            </pre>
          )}
          {plan && (
            <div className="mt-2.5 max-h-72 overflow-auto rounded-[9px] bg-surface px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line)]">
              <Markdown text={plan} compact />
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <PermissionAnswers item={item} />
          </div>
        </div>
      </div>
    </div>
  )
})

/** An agent needs you signed in to a site in its browser. One click puts you there with the mouse. */
export const SignInCard = memo(function SignInCard({ item, chatId, accountId }: { item: Of<'signin'>; chatId: string; accountId: string }) {
  const account = useAccountOf(accountId)
  const watch = useStore((s) => s.watch)
  if (item.status !== 'pending') {
    return (
      <div className="my-1.5 flex items-center gap-2 text-[12.5px] text-ink-3">
        <KeyRound className="size-[15px] shrink-0" strokeWidth={1.75} />
        {item.status === 'done' ? `You signed in to ${item.site}` : item.status === 'skipped' ? (item.decided ? `Signing in to ${item.site} was left for you` : `You skipped signing in to ${item.site}`) : `The request to sign in to ${item.site} ended`}
      </div>
    )
  }
  return (
    <div className="my-3 animate-rise rounded-[14px] bg-surface p-4 shadow-float" style={accentVars(account?.accent)}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-[var(--a-soft)] text-[var(--a2)] shadow-[inset_0_0_0_1px_var(--a-line)]">
          <KeyRound className="size-[18px]" strokeWidth={1.9} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold">
            {account?.name} needs you to sign in to {item.site}
          </div>
          {item.why && <div className="selectable mt-0.5 text-[12.5px] leading-snug text-ink-2">{item.why}</div>}
          <div className="mt-1 text-[12px] text-ink-3">It is waiting. Sign in in its browser: your password goes straight to the site, never to the agent. The team keeps the sign-in for next time.</div>
        </div>
      </div>
      <div className="mt-3.5 flex flex-wrap items-center gap-2 pl-12">
        <Button variant="primary" size="sm" onClick={() => watch(`${chatId}:${accountId}:browser`, null, true)}>
          <Globe className="size-3.5" /> Open the browser and sign in
        </Button>
        <Button size="sm" onClick={() => void api.respondQuestion(item.requestId, { signedIn: 'yes' })}>
          <Check className="size-3.5" /> I have signed in
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void api.respondQuestion(item.requestId, null)}>
          Skip
        </Button>
      </div>
    </div>
  )
})

/** Answers pressed and not yet sent: for the whole window, so switching chats does not lose one. */
const heldAnswers = new HeldAnswers()

/**
 * The keys 1 to 4 for the one question card that is lowest on the screen. They work with nothing chosen and in an
 * empty message box; in a box with words, or under anything that covers the card, the keys are somebody else's.
 * Escape takes a pressed answer back.
 */
function useAnswerKeys(card: React.RefObject<HTMLDivElement | null>, on: boolean, pick: (n: number) => boolean, undo: (() => void) | null): void {
  const now = useRef({ pick, undo })
  now.current = { pick, undo }
  useEffect(() => {
    if (!on) return
    const seen = (el: Element): boolean => {
      const first = el.querySelector('[data-answer]')
      if (!first) return false
      const at = first.getBoundingClientRect()
      return first.contains(document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2))
    }
    const onKey = (e: KeyboardEvent): void => {
      const back = e.key === 'Escape' && !!now.current.undo
      if (!back && !/^[1-4]$/.test(e.key)) return
      if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      const emptyBox = t instanceof HTMLTextAreaElement && t.hasAttribute('data-composer') && !t.value
      if (!emptyBox && t?.closest?.('input, textarea, select, [contenteditable="true"], .ws-stage')) return
      if ([...document.querySelectorAll('[data-one-press]')].filter(seen).pop() !== card.current) return
      if (back) now.current.undo!()
      else if (!now.current.pick(Number(e.key) - 1)) return
      e.preventDefault()
      // One key, one thing: Live has the digits too, and Escape is Stop.
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [on, card])
}

export const QuestionCard = memo(function QuestionCard({ item, accountId }: { item: Of<'question'>; accountId: string }) {
  const account = useAccountOf(accountId)
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, string>>({})
  const card = useRef<HTMLDivElement>(null)
  const held = useSyncExternalStore(heldAnswers.watch, () => heldAnswers.get(item.requestId))
  const pending = item.status === 'pending' && !item.parallel
  // One question with one choice, and nothing final about it: the press is the answer.
  const quick = pending && onePress(item.questions) && !other[item.questions[0].question]?.trim()
  const answer = (label: string): void => {
    const { question } = item.questions[0]
    setPicked({ [question]: [label] })
    heldAnswers.hold(item.requestId, label, () => void api.respondQuestion(item.requestId, { [question]: label }))
  }
  useAnswerKeys(card, pending && onePress(item.questions), (n) => {
    const option = quick ? item.questions[0].options[n] : undefined
    if (option) answer(option.label)
    return !!option
  }, held ? () => heldAnswers.takeBack(item.requestId) : null)
  // Answered or ended from somewhere else (the phone, Stop): what was held is not sent after it.
  useEffect(() => {
    if (item.status !== 'pending') heldAnswers.takeBack(item.requestId)
  }, [item.status, item.requestId])

  if (item.parallel) return <ParallelCard key={item.requestId} item={item} plan={item.parallel} />
  if (item.status !== 'pending') {
    return (
      <div className="my-2 rounded-[12px] bg-surface-2 px-3.5 py-2.5 text-[13px] shadow-[inset_0_0_0_1px_var(--line)]">
        {item.status === 'answered' && item.answers ? (
          Object.entries(item.answers).map(([q, a]) => (
            <div key={q} className="py-0.5">
              <span className="text-ink-3">{q}</span> <span className="ml-1 font-medium">{item.decided === 'set-aside' ? 'Left for you' : a === OWN_CHOICE ? 'Left to the team' : a}</span>
              {item.decided === 'default' && a !== OWN_CHOICE && <span className="text-ink-3"> · chosen for you</span>}
            </div>
          ))
        ) : (
          <span className="text-ink-3">Question skipped</span>
        )}
      </div>
    )
  }

  const toggle = (q: string, label: string, multi?: boolean): void =>
    setPicked((p) => {
      const cur = p[q] || []
      return { ...p, [q]: multi ? (cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label]) : [label] }
    })
  const answers = (): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const q of item.questions) {
      const parts = [...(picked[q.question] || [])]
      if (other[q.question]?.trim()) parts.push(other[q.question].trim())
      out[q.question] = parts.join(', ')
    }
    return out
  }
  const ready = item.questions.every((q) => (picked[q.question]?.length || 0) > 0 || !!other[q.question]?.trim())
  // An option that names a picture, a sound or a video gets it right there, to look at or play.
  const media = (o: { label: string; description?: string }): string[] => mediaPathsIn(`${o.label}\n${o.description || ''}`)
  // The path itself need not be read out once its file is on show.
  const quiet = (text: string, paths: string[]): string => paths.reduce((t, p) => t.replace(p, baseName(p)), text)
  // "Warm", "Warm take: voice-warm.wav" and a player called "Warm": what is said beside the name must say more than the name and the file.
  /** One sound and nothing more to say about it: its name and its player share a line. */
  const sound = (o: { label: string; description?: string }): boolean => media(o).length === 1 && mediaKind(media(o)[0]) === 'audio' && !(o.description && adds(o, media(o)))
  const adds = (o: { label: string; description?: string }, paths: string[]): boolean =>
    !paths.length || !!paths.reduce((t, p) => t.split(p).join(' ').split(baseName(p)).join(' '), o.description || '').toLowerCase().split(o.label.toLowerCase()).join(' ').replace(/\b(take|sample|version|option|variant|file|audio|voice|sound|picture|image|video)s?\b|[^\p{L}\p{N}]+/gu, '').trim()

  return (
    <div ref={card} data-one-press={quick || held ? '' : undefined} className="my-3 animate-rise rounded-[14px] bg-surface p-4 shadow-float" style={accentVars(account?.accent)}>
      <div className="mb-3 flex items-center gap-2 text-[12.5px] font-semibold">
        <Orb account={account} size={16} /> {account?.name} has a question
      </div>
      <div className="space-y-4">
        {item.questions.map((q) => (
          <div key={q.question}>
            <div className="mb-2 text-[13.5px] font-medium">{q.question}</div>
            {mediaPathsIn(q.question).length > 0 && <MediaStrip paths={mediaPathsIn(q.question)} className="mb-2" />}
            <div className="space-y-1.5">
              {q.options.map((o, i) => {
                const on = held ? held.label === o.label : (picked[q.question] || []).includes(o.label)
                const key = (quick || !!held) && i < 4 ? i + 1 : 0
                return (
                  <button
                    key={o.label}
                    data-answer
                    aria-pressed={on}
                    aria-keyshortcuts={key ? String(key) : undefined}
                    onClick={() => (quick ? answer(o.label) : toggle(q.question, o.label, q.multiSelect))}
                    className={cn(
                      'flex w-full gap-2.5 rounded-[10px] px-3 text-left transition-all', sound(o) ? 'items-center py-1.5' : 'items-start py-2',
                      on ? 'bg-[var(--a-soft)] shadow-[inset_0_0_0_1.5px_var(--a2)]' : 'shadow-[inset_0_0_0_1px_var(--line)] hover:bg-hover',
                    )}
                  >
                    {key && !on ? (
                      <span aria-hidden className="mt-px flex size-[17px] shrink-0 items-center justify-center rounded-[5px] text-[10.5px] font-semibold text-ink-3 tabular-nums shadow-[inset_0_0_0_1px_var(--line-2)]">{key}</span>
                    ) : (
                      <span className={cn('flex shrink-0 items-center justify-center border', key ? 'mt-px size-[17px]' : 'mt-[3px] size-3.5', q.multiSelect ? 'rounded-[4px]' : 'rounded-full', on ? 'border-[var(--a2)] bg-[var(--a2)]' : 'border-ink-4')}>
                        {on && <Check className="size-2.5 text-white" strokeWidth={3.5} />}
                      </span>
                    )}
                    <span className={cn('min-w-0 flex-1', sound(o) && 'flex flex-wrap items-center gap-x-3 gap-y-1.5')}>
                      <span className={cn('block text-[13px] font-medium', sound(o) && 'min-w-[72px]')}>{o.label}</span>
                      {o.description && adds(o, media(o)) && <span className="block text-[12px] leading-snug [overflow-wrap:anywhere] text-ink-3">{quiet(o.description, media(o))}</span>}
                      {media(o).length > 0 && (
                        <span className={cn('flex flex-wrap gap-2', sound(o) ? 'min-w-[190px] flex-1' : 'mt-2')}>
                          {media(o).map((p) => (
                            <MediaView key={p} path={p} compact label={media(o).length > 1 ? undefined : o.label} bare={sound(o)} />
                          ))}
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
              <input
                className={cn(inputClass, 'h-8')}
                placeholder="Something else…"
                value={other[q.question] || ''}
                onChange={(e) => {
                  heldAnswers.takeBack(item.requestId)
                  setOther((o) => ({ ...o, [q.question]: e.target.value }))
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && ready) void api.respondQuestion(item.requestId, answers())
                }}
              />
            </div>
          </div>
        ))}
      </div>
      {held ? (
        <div className="mt-4 flex items-center gap-2 text-[12.5px] text-ink-2">
          <span role="status" className="min-w-0 truncate">
            Sending “{held.label}” <Countdown until={held.until} />
          </span>
          <Button size="sm" className="ml-auto shrink-0" aria-keyshortcuts="Escape" onClick={() => heldAnswers.takeBack(item.requestId)}>
            Take back
          </Button>
        </div>
      ) : (
        <div className="mt-4 flex gap-2">
          {!quick && (
            <Button variant="primary" size="sm" disabled={!ready} onClick={() => void api.respondQuestion(item.requestId, answers())}>
              Send answer
            </Button>
          )}
          <Button variant="ghost" size="sm" className={quick ? '-ml-2' : undefined} onClick={() => void api.respondQuestion(item.requestId, null)}>
            Skip
          </Button>
        </div>
      )}
    </div>
  )
})

/** The seconds left, for the eyes only: a screen reader is told once what is being sent. */
function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  return <span aria-hidden className="text-ink-3 tabular-nums">in {Math.max(1, Math.ceil((until - now) / 1000))} s</span>
}

// ───────────── small rows ─────────────

/**
 * The message a failed reply was answering, when it is still the latest one: what "Try again"
 * sends once more. Nothing when a newer message has been sent since, or the agent is busy again.
 */
function useRetry(item: { id: string }, chatId: string, accountId?: string): Of<'user'> | undefined {
  return useStore((s) => {
    if (!accountId) return undefined
    const k = agentKey(chatId, accountId)
    const st = s.agents[k]
    if (st && st.phase !== 'idle' && st.phase !== 'error') return undefined
    const list = s.items[k]
    if (!list) return undefined
    const at = list.findIndex((i) => i.id === item.id)
    if (at < 0) return undefined
    for (let i = list.length - 1; i > at; i--) if (list[i].kind === 'user') return undefined
    for (let i = at - 1; i >= 0; i--) {
      const it = list[i]
      // One moved to another chat is not sent here again.
      if (it.kind === 'user') return !it.withdrawn && (it.text.trim() || it.attachments?.length) ? it : undefined
    }
    return undefined
  })
}

/**
 * The clips of one of the person's own messages, attached again in one click: for picking a review up again in a chat
 * with no checkpoint (older chats). The engine checks the row is theirs and each file is still there; the files come
 * back unapproved and are approved again for the new message. Nothing is sent.
 */
function ReuseClips({ item, chatId, accountId }: { item: Of<'user'>; chatId: string; accountId: string }) {
  const toast = useStore((s) => s.toast)
  const clips = (item.attachments || []).filter((a) => nativeClip(a.path)).length
  if (!clips) return null
  return (
    <button type="button" className="mb-1 rounded-[6px] px-1.5 py-0.5 text-[11.5px] font-medium text-ink-3 hover:bg-hover hover:text-ink"
      onClick={() => void api.reuseClips(chatId, accountId, item.id).then((got) => {
        reuseFiles(chatId, got.files)
        const missing = got.left.length ? ` ${got.left.length === 1 ? 'One file is' : `${got.left.length} files are`} no longer there.` : ''
        toast(got.files.length ? `${got.files.length === 1 ? 'The clip is' : `${got.files.length} clips are`} in the box, unapproved.${missing}` : `The clips are no longer there.${missing}`, got.files.length ? 'info' : 'warn')
      }, () => toast('Could not attach the clips again. Attach them yourself.', 'warn'))}>
      Attach {clips === 1 ? 'this clip' : `these ${clips} clips`} again
    </button>
  )
}

export const NoticeRow = memo(function NoticeRow({ item, chatId, accountId }: { item: Of<'notice'>; chatId: string; accountId?: string }) {
  if (item.handover) return <HandoverRow item={item} chatId={chatId} />
  if (item.noted) return <NotedLine ids={item.noted.ids} earlier={item.noted.earlier} />
  // A native review's checkpoint, when its typed numbers read correctly; otherwise the notice as text, as before.
  if (item.review && reviewProgress(item.review)) return <ReviewCheckpoint item={item} chatId={chatId} accountId={accountId} />
  const older = item.review ? undefined : olderReceipt(item.text)
  if (older && older.complete < older.clips) return <OlderReview item={item} chatId={chatId} clips={older.clips} complete={older.complete} />
  return <PlainNotice item={item} chatId={chatId} accountId={accountId} />
})

/**
 * A native review's receipt from before checkpoints (7.0.8): its words, as they were, and one honest way on. That
 * record names no file and kept no fingerprint, so it cannot say which clip was which file or whether one changed:
 * nothing is picked up part way from it. The engine puts back the clips of the person's own message it followed,
 * unapproved, and the box says what is not known. Nothing is sent.
 */
function OlderReview({ item, chatId, clips, complete }: { item: Of<'notice'>; chatId: string; clips: number; complete: number }) {
  const toast = useStore((s) => s.toast)
  const [busy, setBusy] = useState(false)
  const Icon = item.level === 'warn' ? AlertTriangle : Info
  return (
    <div className="my-1.5 text-[12.5px] text-ink-3" data-older-review>
      <div className="flex items-start gap-2">
        <Icon className={cn('mt-px size-[15px] shrink-0', item.level === 'warn' && 'text-warn')} strokeWidth={1.75} />
        <span className="selectable whitespace-pre-line">{item.text}</span>
      </div>
      <div className="mt-1.5 ml-[23px] flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-[10px] bg-surface-2 px-2.5 py-1.5 text-[12px] leading-snug text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
        <span className="min-w-0 flex-[1_1_260px]">
          This record is from before Ensemble 8. It does not say which file each clip was or whether a file has changed since, so a review cannot be picked up part way from it.
        </span>
        <button type="button" disabled={busy} className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-[9px] bg-ink px-2.5 py-[3px] font-medium text-inverse hover:opacity-90 disabled:opacity-60"
          aria-label="Attach that message's clips again: puts them back in the message box, unapproved, for you to check"
          onClick={() => {
            setBusy(true)
            void api.olderClips(chatId, item.id).then((got) => {
              if (!got.files.length) return toast(got.left.length ? 'The clips of that message are no longer there. Attach them yourself.' : 'No message with clips was found before this record. Attach them yourself.', 'warn')
              seedReview(chatId, olderWords(got.files.length), { clips: [], files: got.files, left: got.left, older: { clips, complete } })
              toast(`${got.files.length === 1 ? 'The clip is' : `${got.files.length} clips are`} back in the box, unapproved.`, 'info')
            }, () => toast('Could not attach the clips again. Attach them yourself.', 'warn')).finally(() => setBusy(false))
          }}>
          <RotateCcw aria-hidden className="size-3" /> Attach that message’s clips again
        </button>
      </div>
    </div>
  )
}

function PlainNotice({ item, chatId, accountId }: { item: Of<'notice'>; chatId: string; accountId?: string }) {
  const next = useAccountOf(item.action?.kind === 'switch-lead' ? item.action.to : '')
  const run = useStore((s) => s.run)
  const send = useStore((s) => s.send)
  const retry = useRetry(item, chatId, item.level === 'error' ? accountId : undefined)
  const setFocus = useStore((s) => s.setFocus)
  const [busy, setBusy] = useState(false)
  const [showRaw, setShowRaw] = useState(false)
  const said = friendlyError(item.level === 'error' ? item.text : undefined)
  // It goes on by itself in a moment, and the line over the message box says so with the same choice.
  const goesOn = useStore((s) => item.action?.kind === 'resume' && s.jobs[chatId]?.waiting?.on === 'start')
  if (goesOn && item.action?.kind === 'resume' && !item.action.done && !item.action.asks) return null
  if (item.action?.kind === 'resume') {
    // The app closed in the middle of work. One click puts everyone back on what they were doing.
    const open = !item.action.done
    return (
      <div
        className={cn(
          'my-3 animate-rise rounded-[14px] px-4 py-3.5 text-[13px]',
          open ? 'bg-warn-soft shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_28%,transparent)]' : 'bg-surface-2',
        )}
      >
        <div className="flex items-start gap-2.5">
          <RotateCcw className={cn('mt-px size-4 shrink-0', open ? 'text-warn' : 'text-ink-3')} strokeWidth={2} />
          <div className="min-w-0 flex-1">
            <div className={cn('font-semibold', !open && 'text-ink-2')}>{open ? 'Pick up where the team left off' : item.action.left ? 'Left as it was' : 'Picked up after the app closed'}</div>
            <div className="selectable mt-0.5 leading-snug text-ink-2">{open ? item.text : closedNoticeText(item.text)}</div>
            {open && item.action.asks && <CutAskList asks={item.action.asks} chatId={chatId} here={accountId} />}
          </div>
        </div>
        {open && (
          <div className="mt-3 flex flex-wrap items-center gap-2 pl-[26px]">
            <Button
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void run(api.resumeChat(chatId)).then(() => setBusy(false))
              }}
            >
              <Play className="size-3" fill="currentColor" /> Continue where they left off
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(api.dismissRecovery(chatId))}>
              Leave it
            </Button>
            <span className="text-[12px] text-ink-3">Or just type “continue”.</span>
          </div>
        )}
      </div>
    )
  }
  if (item.level === 'error') {
    const offer = item.action?.kind === 'switch-lead' && !item.action.done && next
    return (
      <div className="my-2 animate-rise rounded-[12px] bg-bad-soft px-3.5 py-2.5 text-[13px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--bad)_25%,transparent)]">
        <div className="flex items-start gap-2.5">
          <CircleAlert className="mt-px size-4 shrink-0 text-bad" />
          <span className="selectable min-w-0 flex-1 leading-snug">{said.text}</span>
          {said.details && (
            <button onClick={() => setShowRaw((o) => !o)} aria-expanded={showRaw} className="shrink-0 text-[12px] text-ink-3 hover:text-ink">
              {showRaw ? 'Hide details' : 'Details'}
            </button>
          )}
        </div>
        {said.details && showRaw && <div className="selectable mt-2 ml-[26px] rounded-[8px] bg-surface-2 px-2.5 py-1.5 font-mono text-[11.5px] leading-snug break-words whitespace-pre-wrap text-ink-2">{said.details}</div>}
        {!offer && retry && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-[26px]">
            <Button
              size="sm"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                void send(retry.text, retry.attachments, accountId).finally(() => setBusy(false))
              }}
            >
              <RotateCcw className="size-3" /> Try again
            </Button>
            <span className="text-[12px] text-ink-2">Sends your last message again.</span>
          </div>
        )}
        {offer && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-[26px]">
            <Button
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                // The new lead is caught up on the chat and gets your last message again.
                void run(api.setChatLead(chatId, next.id, true)).then((c) => {
                  setBusy(false)
                  if (c) setFocus(next.id)
                })
              }}
            >
              <Orb account={next} size={14} /> Continue with {next.name}
            </Button>
            <span className="text-[12px] text-ink-2">{next.name} takes over as lead, caught up on this chat.</span>
          </div>
        )}
      </div>
    )
  }
  const Icon = item.level === 'warn' ? AlertTriangle : Info
  return (
    <div className="my-1.5 flex items-start gap-2 text-[12.5px] text-ink-3">
      <Icon className={cn('mt-px size-[15px] shrink-0', item.level === 'warn' && 'text-warn')} strokeWidth={1.75} />
      <span className="selectable whitespace-pre-line">{item.text}</span>
    </div>
  )
}

export const ImageCard = memo(function ImageCard({ item }: { item: Of<'image'> }) {
  rendered('ImageCard')
  if (item.media) {
    return (
      <div className="my-2.5 animate-rise">
        <MediaView path={item.path} />
      </div>
    )
  }
  return <PictureCard item={item} />
})

const PictureCard = memo(function PictureCard({ item }: { item: Of<'image'> }) {
  const [failed, setFailed] = useState(false)
  if (failed) return null
  return (
    <div className="group/img relative my-3 inline-block animate-rise overflow-hidden rounded-[14px] shadow-float">
      <img
        src={api.fileUrl(item.path)}
        alt={item.caption || baseName(item.path)}
        data-view-path={item.path}
        onError={() => setFailed(true)}
        onClick={(e) => viewFrom(e.currentTarget, item.path)}
        className="block max-h-[340px] max-w-full cursor-zoom-in object-contain"
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/55 to-transparent px-3 pt-8 pb-2.5 text-[12px] text-white opacity-0 transition-opacity group-hover/img:opacity-100">
        <span className="min-w-0 flex-1 truncate">{baseName(item.path)}</span>
        <button onClick={() => void api.showInFolder(item.path)} className="pointer-events-auto flex items-center gap-1.5 rounded-[7px] bg-white/20 px-2 py-1 group-hover/img:backdrop-blur-sm hover:bg-white/30">
          <FolderOpen className="size-3" /> Show in folder
        </button>
      </div>
    </div>
  )
})

export function WorkingLine({ account, state }: { account: Account | undefined; state: AgentState }) {
  const elapsed = useElapsed(state.turnStartedAt)
  return (
    <div className="flex animate-fade-in items-center gap-2.5 py-2 text-[13px]">
      <Orb account={account} size={16} live />
      <ActivityLabel state={state} className="font-medium" />
      {elapsed > 4000 && <span className="tabular text-[12px] text-ink-4">{duration(elapsed)}</span>}
      {state.queued > 0 && <span className="text-[12px] text-ink-4">· {state.queued} waiting</span>}
      {state.phase === 'starting' && <Spinner className="size-3" />}
    </div>
  )
}
