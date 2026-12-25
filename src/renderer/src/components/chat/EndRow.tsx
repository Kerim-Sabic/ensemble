import { memo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight, CircleAlert, CircleCheck, CircleStop, GitMerge, ShieldCheck, Undo2 } from 'lucide-react'
import type { Item } from '@shared/types'
import { clockTime, minutes } from '@shared/timebox'
import { evidenceLine, evidenceShown, evidenceStamp, evidenceWanted } from '@shared/trace'
import { awaitsReview, reviewWords } from '@shared/work-copies'
import { agentKey, leadOf, useStore } from '@/store'
import { api, baseName, cn, duration, effortLabel } from '@/lib/util'
import { compactNumber } from '@/lib/derive'
import { openReviews } from '@/lib/goto'
import { rendered } from '@/lib/perf'
import { Tip } from '../ui'
import { EvidenceDetail, rowsIn, useEvidence, WARN_PART } from '../evidence/Evidence'
import { openWork } from '../live/open'
import { runAt } from '../live/useWork'
import { WorkMoves } from './WorkBar'
import { UndoUnder } from '../undo/UndoDialog'
import './rows.css'

// The end of a piece of work, in one quiet line: how long it took from the message to the answer, and what the record
// shows came of it. The time opens who did what; the rest opens the evidence in place. A turn the work went on after
// says nothing until it is pointed at.

type Turn = Extract<Item, { kind: 'turn' }>

/** Asks what an undo would touch, then offers it. */
function UndoButton({ item, chatId, accountId }: { item: Turn; chatId: string; accountId: string }) {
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
    <button type="button" onClick={() => void start()} disabled={busy} title="Put the files back to how they were before this reply" className="end-act">
      <Undo2 aria-hidden /> Undo changes
    </button>
  )
}

/** What the lead is asked when you want its last answer checked by someone who did not write it. */
const CHECK =
  'Have your last answer checked by someone who has not seen your reasoning: start a fresh agent (or give it to a free teammate) to verify its claims against their sources, run whatever can be run, and look for what is missing or wrong. Then tell me what holds up and what does not, and fix what is wrong.'

/** Offers an independent check of the lead's latest answer, the thing a single chat with one model cannot give you. */
function CheckButton({ accountId }: { accountId: string }) {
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
      className="end-act"
    >
      <ShieldCheck aria-hidden /> {sent ? 'Checking…' : 'Have it checked'}
    </button>
  )
}

/** Finished work that is still in copies of its own: "Done" would sound as if it were in. The way to look at it is right there. */
function Reviews({ chatId, compact }: { chatId: string; compact?: boolean }) {
  const n = useStore((s) => s.tasks[chatId]?.filter(awaitsReview).length || 0)
  if (!n) return null
  return (
    <button type="button" className="end-act end-review" onClick={() => openReviews(chatId)} title="Finished in copies of their own. Your project has them once you merge them.">
      <GitMerge aria-hidden /> {compact ? `Review ${n}` : <><span className="end-long">{reviewWords(n)}</span><span className="end-short">{n} to review</span></>}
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

/** What the record says, without the counts nobody asked for. */
function partsOf(line: string): string[] {
  const all = line ? line.split(' · ') : []
  const told = all.filter((p) => !/ commands? ran$/.test(p))
  return told.length ? told : all
}

export const EndRow = memo(function EndRow({ item, chatId, accountId, interim, from, due, compact }: { item: Turn; chatId: string; accountId: string; interim: boolean; from: number; due: number; compact?: boolean }) {
  rendered('EndRow')
  const latest = useStore((s) => s.items[agentKey(chatId, accountId)]?.findLast((i) => i.kind === 'turn')?.id === item.id)
  const isLead = useStore((s) => leadOf(s, chatId)?.id === accountId)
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
  const parts = shown ? partsOf(evidenceLine(ev)) : []

  const took = from ? Math.max(item.durationMs, item.ts - from) : item.durationMs
  // One undo for the whole request, under its closing row; the per-reply one stays for requests from before.
  const request = useStore((s) => s.undos[chatId]?.find((r) => r.turnId === item.id && r.files > 0))
  const covered = useStore((s) => !!s.undos[chatId]?.some((r) => r.turnIds.includes(item.id)))
  const canUndo = !covered && !!item.checkpoint && !item.undone
  // Plain talk needs no line of its own; what it took is there when pointed at.
  const talk = item.status === 'done' && !item.steps && !canUndo && !request && took < 20_000 && took < item.durationMs + 3000
  const quiet = !request && (interim || (talk && !item.eased))
  if (item.status === 'error' && !parts.length && !request) return <div className="h-2" />

  const bad = parts.some((p) => / failed$/.test(p))
  const Icon = item.status !== 'done' ? CircleStop : bad ? CircleAlert : CircleCheck
  const time = duration(took)
  // Said only of work the person gave a time. "About": a minute more is still in time.
  const kept = !due ? '' : item.ts <= due + 60_000 ? ', in time' : `, ${minutes(item.ts - due)} late`
  const said = item.eased ? `Quick reply · ${time}` : quiet ? time : item.status === 'interrupted' ? `Stopped after ${time}` : item.status === 'error' ? `Ended after ${time}` : `Done in ${time}${kept}`
  const model = [item.model, item.requestedEffort ? `${effortLabel(item.requestedEffort)} effort` : '', item.tokens ? `${compactNumber(item.tokens)} tokens` : ''].filter(Boolean).join(' · ')
  const show = (): void => {
    const run = runAt(chatId, item.ts)
    openWork(isLead ? { tab: 'summary', run } : { who: accountId, run })
  }
  return (
    <div className={cn('end', quiet && 'end-quiet', !latest && 'end-old', compact && 'end-compact')} data-end-row={quiet ? 'quiet' : item.status}>
      <div className="end-line">
        {!quiet && !item.eased && <Icon aria-hidden className={cn('end-icon', bad ? 'text-bad' : parts.length > 0 && !ev?.uncertain.length && item.status === 'done' && 'text-ok')} strokeWidth={2} />}
        <Tip side="top" label={<>Who did what, and where the time went{due > 0 && <span className="block font-normal opacity-70">You wanted it by {clockTime(due)}</span>}{model && <span className="block font-normal opacity-70">{model}</span>}</>}>
          <button type="button" className="end-time tabular" onClick={show}>{said}</button>
        </Tip>
        {item.undone && <span className="shrink-0">changes undone</span>}
        {latest && isLead && !interim && <Reviews chatId={chatId} compact={compact} />}
        {parts.length > 0 ? (
          <button type="button" className="end-sum" aria-expanded={open} aria-label={`Evidence: ${parts.join(', ')}`} title={parts.join(' · ')} onClick={() => setOpen(!open)}>
            <span className="min-w-0 truncate">
              {parts.map((part, i) => (
                <span key={i}>
                  {i > 0 && <span className="text-ink-4"> · </span>}
                  <span className={cn(/ failed$/.test(part) ? 'font-medium text-bad' : WARN_PART.test(part) ? 'text-warn' : / passed$| is met$/.test(part) ? 'text-ok' : undefined)}>{part}</span>
                </span>
              ))}
            </span>
            <ChevronRight aria-hidden className={cn('end-more', open && 'rotate-90')} strokeWidth={2} />
          </button>
        ) : wanted && !reads ? (
          <button type="button" className="end-act" onClick={() => setOpen(true)}><ShieldCheck aria-hidden /> Evidence</button>
        ) : null}
        <span className="flex-1" />
        {again && <ThinkLonger words={again} accountId={accountId} />}
        {canUndo && <UndoButton item={item} chatId={chatId} accountId={accountId} />}
        {request && <UndoUnder request={request} />}
        {canCheck && !talk && <CheckButton accountId={accountId} />}
      </div>
      <AnimatePresence initial={false}>
        {open && shown && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <div className="end-card">
              <EvidenceDetail chatId={chatId} ev={ev} />
              {latest && isLead && !interim && <WorkMoves chatId={chatId} />}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
})
