import { memo, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight, CircleAlert, CircleCheck, CircleStop, GitMerge, Play, ShieldCheck, Undo2 } from 'lucide-react'
import type { Item } from '@shared/types'
import { clockTime, minutes } from '@shared/timebox'
import { doubtsOf, evidenceShown, evidenceStamp, evidenceWanted, factsOf, onlyPaper } from '@shared/trace'
import { goOn, moveFor, onlyLooking, stoppedAfter } from '@shared/work'
import { awaitsReview } from '@shared/work-copies'
import { agentKey, leadOf, useStore } from '@/store'
import { api, baseName, cn, duration, effortLabel } from '@/lib/util'
import { compactNumber } from '@/lib/derive'
import { openReviews } from '@/lib/goto'
import { rendered } from '@/lib/perf'
import { Tip } from '../ui'
import { EvidenceDetail, FACT_TONE, rowsIn, useEvidence } from '../evidence/Evidence'
import { openWork } from '../live/open'
import { runAt } from '../live/useWork'
import { fixNow } from '../result/fix'
import { useMade } from '../result/MadeCards'
import { seedWork } from './Composer'
import { FinishCard } from './FinishCard'
import { apartWords, COPIES, earlierWords, offersOf, placeFiles, placeWords, reviewLabel } from './finish'
import { WorkMoves } from './WorkBar'
import { repairMove } from '@shared/repair'
import { GoBackUnder } from '../time/GoBackUnder'
import { KeepAsButton } from '../buttons/KeepAsButton'
import { LONG_JOB, SavedOnJob } from '../usage/Saved'
import './rows.css'

// The end of a piece of work. Work that left something behind (something made, files changed, checks run) closes with
// one card: what came of it, what nobody has shown to be right, and what to do next (FinishCard.tsx). Anything else
// closes with one quiet line: how long it took from the message to the answer. The time opens who did what, the arrow
// the record itself. A turn the work went on after says nothing until it is pointed at.

type Turn = Extract<Item, { kind: 'turn' }>

/** Asks what an undo would touch, then offers it. */
function UndoButton({ item, chatId, accountId, className }: { item: Turn; chatId: string; accountId: string; className: string }) {
  const setModal = useStore((s) => s.setModal)
  const toast = useStore((s) => s.toast)
  const [busy, setBusy] = useState(false)
  const start = async (): Promise<void> => {
    setBusy(true)
    try {
      const p = await api.rewind(chatId, accountId, item.id, false)
      if (!p.ok) {
        toast(p.error || 'Those changes can no longer be undone.', 'warn')
        return
      }
      if (!p.files.length) {
        toast('The files already match how they were before this reply.')
        return
      }
      const names = p.files.slice(0, 6).map((f) => baseName(f))
      const more = p.files.length > names.length ? ` and ${p.files.length - names.length} more` : ''
      setModal({
        kind: 'confirm',
        title: p.files.length === 1 ? 'Put this file back?' : `Put ${p.files.length} files back?`,
        body: `${names.join(', ')}${more} will go back to how ${p.files.length === 1 ? 'it was' : 'they were'} before this reply. Changes made after it are undone too. The conversation itself stays.`,
        action: 'Undo changes',
        run: () =>
          void api.rewind(chatId, accountId, item.id, true, p.previewId).then(
            (r) => !r.ok && toast(r.error || 'The changes could not be undone.', 'error'),
            () => toast('The changes could not be undone.', 'error'),
          ),
      })
    } catch {
      toast('Those changes can no longer be undone.', 'warn')
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" onClick={() => void start()} disabled={busy} title="Put the files back to how they were before this reply" className={className}>
      <Undo2 aria-hidden /> Undo changes
    </button>
  )
}

/** What the lead is asked when you want its last answer checked by someone who did not write it. */
const CHECK =
  'Have your last answer checked by someone who has not seen your reasoning: start a fresh agent (or give it to a free teammate) to verify its claims against their sources, run whatever can be run, and look for what is missing or wrong. Then tell me what holds up and what does not, and fix what is wrong.'

/** Offers an independent check of the lead's latest answer, the thing a single chat with one model cannot give you. */
function CheckButton({ accountId, className, again }: { accountId: string; className: string; again?: boolean }) {
  const send = useStore((s) => s.send)
  const [sent, setSent] = useState(false)
  return (
    <button
      type="button"
      disabled={sent}
      onClick={() => {
        setSent(true)
        void send(CHECK, undefined, accountId)
      }}
      title="A fresh agent checks the answer, without seeing how it was reached"
      className={className}
    >
      <ShieldCheck aria-hidden /> {sent ? 'Checking…' : again ? 'Have it checked again' : 'Have it checked'}
    </button>
  )
}

/** Finished work that is still in copies of its own: "Done" would sound as if it were in. The way to look at it is right there. */
function Reviews({ chatId, n, earlier }: { chatId: string; n: number; earlier: boolean }) {
  return (
    <button type="button" className="end-act end-review" onClick={() => openReviews(chatId)} title={COPIES}>
      <GitMerge aria-hidden /> {earlier ? earlierWords(n) : `Review ${n}`}
    </button>
  )
}

/** Under a quick reply: the same words again, with the usual effort and nothing left out. */
function ThinkLonger({ words, accountId }: { words: string; accountId: string }) {
  const send = useStore((s) => s.send)
  const [sent, setSent] = useState(false)
  return (
    <button
      type="button"
      disabled={sent}
      onClick={() => {
        setSent(true)
        void send(words, undefined, accountId, { thorough: true }).then((ok) => { if (!ok) setSent(false) })
      }}
      className="end-act"
    >
      Think longer
    </button>
  )
}

/** Rows whose evidence was asked for or opened, by the turn: scrolling away and back does not close it. */
const opened = new Set<string>()

/** Work ended this recently was seen to end. */
const JUST_NOW = 4_000
/** How long the end waits for the record, so that it comes in once and in one piece. */
const WAIT = 1_100

export const EndRow = memo(function EndRow({ item, chatId, accountId, interim: on, from, due, compact, by }: { item: Turn; chatId: string; accountId: string; interim: boolean; from: number; due: number; compact?: boolean; /** Whose things count as made here; everyone's when absent. */ by?: string }) {
  rendered('EndRow')
  const latest = useStore((s) => s.items[agentKey(chatId, accountId)]?.findLast((i) => i.kind === 'turn')?.id === item.id)
  const isLead = useStore((s) => leadOf(s, chatId)?.id === accountId)
  // Something failed is being repaired: the work is not over, though nobody may be at it for a moment. Then, how that ended.
  const repair = useStore((s) => (latest && isLead ? s.chats.find((c) => c.id === chatId)?.repair : undefined))
  const interim = on || repair?.state === 'active'
  const mended = repair && repair.state !== 'active' && (repair.at || 0) >= item.ts ? repair : undefined
  // Something newer was asked: what this one offers next is over. The message it answered, for what a doubt leads to.
  const newer = useStore((s) => latest && !!s.items[agentKey(chatId, accountId)]?.some((i) => i.kind === 'user' && i.ts > item.ts && !i.withdrawn && !i.unsent))
  const asked = useStore((s) => (latest && isLead ? s.items[agentKey(chatId, accountId)]?.findLast((i) => i.kind === 'user' && i.ts <= item.ts && !i.withdrawn && !i.unsent) : undefined))
  // Offered under the lead's latest finished reply, when there is anyone to do the checking.
  const canCheck = useStore((s) => latest && isLead && !interim && item.status === 'done' && item.durationMs >= 1500 && !(s.settings.maxAgents === 0 && s.accounts.filter((a) => a.enabled).length < 2))
  // The words a quick reply answered, offered again only under the latest reply. A greeting has nothing to think about.
  const again = useStore((s) => {
    if (!latest || !item.eased || item.eased === 'talk') return ''
    const asked = s.items[agentKey(chatId, accountId)]?.findLast((i) => i.kind === 'user' && !!item.inputIds?.includes(i.id))
    return asked?.kind === 'user' ? asked.text : ''
  })
  const [open, setOpenNow] = useState(() => opened.has(item.id))
  const setOpen = (v: boolean): void => {
    if (v) opened.add(item.id)
    else opened.delete(item.id)
    setOpenNow(v)
  }
  const wanted = evidenceWanted(item)
  // The latest reply's evidence follows what happens after it: the goal's check, reports coming in, more work
  // recorded. An older one is read once, when asked for, so a long chat does not read its trace a hundred times.
  const reads = wanted && ((latest && !interim) || open)
  const stamp = useStore((s) => (reads && latest ? evidenceStamp({ goal: s.chats.find((c) => c.id === chatId)?.goal, tasks: s.tasks[chatId] || [], records: rowsIn(s.items, chatId) }) : ''))
  const ev = useEvidence(chatId, { kind: 'turn', accountId, itemId: item.id }, reads, stamp)
  const shown = !!ev && evidenceShown(item, ev)
  const facts = shown ? factsOf(ev) : []
  const things = useMade(chatId, interim || compact ? 0 : from || item.ts - item.durationMs, item.ts, by)
  const waiting = useStore((s) => (latest && !newer && isLead && !interim ? s.tasks[chatId]?.filter(awaitsReview).length || 0 : 0))
  const earlier = useStore((s) => waiting > 0 && !!s.tasks[chatId]?.filter(awaitsReview).every((t) => (t.finishedAt || t.createdAt) < (from || item.ts - item.durationMs)))
  // The copies those changes are in, for saying where the changed files are.
  const copies = useStore((s) => (waiting > 0 ? JSON.stringify(s.tasks[chatId]?.filter(awaitsReview).map((t) => ({ path: t.worktree?.path || '', by: s.members[t.to]?.name || '' }))) : ''))
  const cwd = useStore((s) => (waiting > 0 ? s.chats.find((c) => c.id === chatId)?.cwd || '' : ''))
  const [fresh] = useState(() => latest && Date.now() - item.ts < JUST_NOW)
  const [late, setLate] = useState(!fresh)
  useEffect(() => {
    if (late) return
    const t = setTimeout(() => setLate(true), WAIT)
    return () => clearTimeout(t)
  }, [late])

  const now = latest && !newer
  // Stopped while others were still at it: the lead's own last reply had ended well, the work had not.
  const cut = useStore((s) => {
    const at = isLead && !interim ? stoppedAfter(item, s.tasks[chatId] || []) : 0
    if (!at) return 0
    const next = s.items[agentKey(chatId, accountId)]?.find((i) => i.kind === 'user' && i.ts > item.ts)
    return next ? stoppedAfter(item, s.tasks[chatId] || [], next.ts) : at
  })
  const status = cut ? 'interrupted' : item.status
  const took = (from ? Math.max(item.durationMs, item.ts - from) : item.durationMs) + (cut ? cut - item.ts : 0)
  // One undo for the whole request, under its closing row; the per-reply one stays for requests from before.
  const closing = useStore((s) => s.undos[chatId]?.find((r) => r.turnId === item.id && (r.files > 0 || !!r.why)))
  const covered = useStore((s) => !!s.undos[chatId]?.some((r) => r.files > 0 && r.turnIds.includes(item.id)))
  const canUndo = !covered && !!item.checkpoint && !item.undone
  // With no copy kept, Claude's own undo of a reply still stands. That there is no way back is said only of files that did change.
  const undoable = !!closing && closing.files > 0
  const request = undoable || (closing && !canUndo && shown && ev.changed.length > 0) ? closing : undefined
  // Every file it left or changed, for whether this is a job that comes back.
  const made = useMemo(() => [...new Set([...(ev?.changed.map((c) => c.path) || []), ...things.flatMap((t) => t.shown.path || [])])], [ev, things])
  const place = useMemo(() => (ev && copies && request?.state === 'done' ? placeFiles(ev.changed, request, JSON.parse(copies), cwd) : null), [ev, copies, request, cwd])
  const offers = offersOf({ waiting, earlier, canCheck, known: !wanted || !!ev, reviewed: !!ev?.reviewed?.length || (!!ev && !ev.uncertain.length && onlyPaper(ev.changed.map((c) => c.path))) })
  // Plain talk needs no line of its own; what it took is there when pointed at.
  const talk = status === 'done' && !item.steps && !canUndo && !undoable && took < 20_000 && took < item.durationMs + 3000
  const quiet = !undoable && (interim || (talk && !item.eased))
  // Something was left behind: it closes with a card.
  const card = !compact && (!interim || undoable) && (undoable || things.length > 0 || (!item.eased && (waiting > 0 || (shown && (ev.changed.length > 0 || !!ev.runs?.length || ev.passed.length > 0 || ev.uncertain.length > 0)))))
  if (item.status === 'error' && !facts.length && !things.length && !undoable) return <div className="h-2" />
  // The end of what another app was asked (Hub.importRun): nobody worked here, so there is no time to say.
  if (status === 'done' && !item.durationMs && !item.steps && !things.length && !undoable) return <div className="h-2" />
  if (!late && wanted && !ev && !quiet && !things.length) return <div className="end-wait" />

  const bad = status === 'done' && facts.some((f) => f.tone === 'bad')
  const Icon = status !== 'done' ? CircleStop : bad ? CircleAlert : CircleCheck
  const go = now && asked?.kind === 'user' && mended ? repairMove(mended.how) : null
  const time = duration(took)
  // Said only of work the person gave a time. "About": a minute more is still in time.
  const kept = !due ? '' : item.ts <= due + 60_000 ? ', in time' : `, ${minutes(item.ts - due)} late`
  const said = item.eased ? `Quick reply · ${time}` : quiet ? time : status === 'interrupted' ? `Stopped after ${time}` : status === 'error' || (mended && mended.state !== 'met' && mended.how !== 'before') ? `Ended after ${time}` : `Done in ${time}${kept}`
  const model = [item.model, item.requestedEffort ? `${effortLabel(item.requestedEffort)} effort` : '', item.tokens ? `${compactNumber(item.tokens)} tokens` : ''].filter(Boolean).join(' · ')
  const show = (): void => {
    const run = runAt(chatId, item.ts)
    openWork(isLead ? { tab: 'summary', run } : { who: accountId, run })
  }
  const clock = (className: string): React.ReactNode => (
    <Tip side="top" label={<>Who did what, and where the time went{due > 0 && <span className="block font-normal opacity-70">You wanted it by {clockTime(due)}</span>}{model && <span className="block font-normal opacity-70">{model}</span>}</>}>
      <button type="button" className={className} onClick={show}>{said}</button>
    </Tip>
  )
  const detail = (
    <AnimatePresence initial={false}>
      {open && shown && (
        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
          <div className={card ? 'fin-detail' : 'end-card'}>
            {card && place && <p className="fin-where">{place.total} files changed: {placeWords(place)}.{place.project > 0 && ' Go back covers what is in your project.'}</p>}
            <EvidenceDetail chatId={chatId} ev={ev} />
            {latest && isLead && !interim && <WorkMoves chatId={chatId} />}
            {now && offers.check === 'details' && <div className="fin-more-acts"><CheckButton accountId={accountId} again className="fin-act" /></div>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
  if (card) {
    return (
      <FinishCard
        chatId={chatId} things={things} status={status} time={clock('fin-time tabular')} facts={facts} repair={mended && { title: mended.title || '', text: mended.text, met: mended.state === 'met', move: go && asked ? { label: go.label, run: () => seedWork(chatId, go.prompt, asked.id) } : undefined }} files={place ? { text: `${place.total} files changed`, where: placeWords(place) } : undefined} doubts={shown && item.status !== 'error' ? doubtsOf(ev) : []}
        move={!now || asked?.kind !== 'user' ? undefined : (d) => {
          const m = moveFor(d, onlyLooking([asked.text]))
          return m && { label: m.label, now: m.now, run: () => (m.now ? void fixNow(chatId, () => seedWork(chatId, m.prompt, asked.id)) : seedWork(chatId, m.prompt, asked.id)) }
        }}
        apart={waiting === 0 ? undefined : earlier ? <button type="button" className="fin-earlier" onClick={() => openReviews(chatId)} title={COPIES}>{earlierWords(waiting)}</button> : apartWords(waiting)}
        open={open && shown} onOpen={wanted ? () => setOpen(!open) : undefined} fresh={fresh} old={!now}
        actions={now ? (
          <>
            {offers.first === 'review' && <button type="button" className="fin-act fin-act-first" onClick={() => openReviews(chatId)} title={COPIES}><GitMerge aria-hidden /> {reviewLabel(waiting)}</button>}
            {offers.check === 'card' && <CheckButton accountId={accountId} className="fin-act" />}
            {again && <ThinkLonger words={again} accountId={accountId} />}
            {canUndo && <UndoButton item={item} chatId={chatId} accountId={accountId} className="fin-act fin-act-quiet" />}
            {isLead && status === 'done' && !bad && asked?.kind === 'user' && <KeepAsButton chatId={chatId} accountId={accountId} turnId={item.id} request={asked.text} since={asked.ts} made={made} />}
            {request && <GoBackUnder request={request} className="fin-act fin-act-quiet" />}
            {item.undone && <span className="fin-note">Changes undone</span>}
          </>
        ) : undefined}
        extra={now ? undefined : request ? <span className="fin-extra"><GoBackUnder request={request} className="end-act" /></span> : item.undone ? <span className="fin-note">Changes undone</span> : canUndo ? <span className="fin-extra"><UndoButton item={item} chatId={chatId} accountId={accountId} className="end-act" /></span> : undefined}
      >
        {now && isLead && took >= LONG_JOB && asked && <SavedOnJob chatId={chatId} since={asked.ts} until={item.ts} />}
        {detail}
      </FinishCard>
    )
  }
  return (
    <div className={cn('end', quiet && 'end-quiet', !latest && 'end-old', compact && 'end-compact')} data-end-row={quiet ? 'quiet' : status}>
      <div className="end-line">
        {!quiet && !item.eased && <Icon aria-hidden className={cn('end-icon', bad ? 'text-bad' : facts.length > 0 && !ev?.uncertain.length && status === 'done' && 'text-ok')} strokeWidth={2} />}
        {clock('end-time tabular')}
        {item.undone && <span className="shrink-0">changes undone</span>}
        {waiting > 0 && <Reviews chatId={chatId} n={waiting} earlier={earlier} />}
        {facts.length > 0 ? (
          <button type="button" className="end-sum" aria-expanded={open} aria-label={`The record: ${facts.map((f) => f.text).join(', ')}`} title={facts.map((f) => f.text).join(' · ')} onClick={() => setOpen(!open)}>
            <span className="min-w-0 truncate">
              {facts.map((f, i) => (
                <span key={f.text}>
                  {i > 0 && <span className="text-ink-4"> · </span>}
                  <span className={FACT_TONE[f.tone]}>{f.text}</span>
                </span>
              ))}
            </span>
            <ChevronRight aria-hidden className={cn('end-more', open && 'rotate-90')} strokeWidth={2} />
          </button>
        ) : wanted && !reads ? (
          <button type="button" className="end-act" onClick={() => setOpen(true)}><ShieldCheck aria-hidden /> What the record shows</button>
        ) : null}
        <span className="flex-1" />
        {again && <ThinkLonger words={again} accountId={accountId} />}
        {now && status === 'interrupted' && asked?.kind === 'user' && (
          <button type="button" className="end-act" title="Puts the request into the message box, for you to read and send" onClick={() => seedWork(chatId, goOn(onlyLooking([asked.text])), asked.id)}><Play aria-hidden /> Go on</button>
        )}
        {canUndo && <UndoButton item={item} chatId={chatId} accountId={accountId} className="end-act" />}
        {request && <GoBackUnder request={request} className="end-act" />}
        {offers.check === 'card' && !talk && <CheckButton accountId={accountId} className="end-act" />}
      </div>
      {detail}
    </div>
  )
})
