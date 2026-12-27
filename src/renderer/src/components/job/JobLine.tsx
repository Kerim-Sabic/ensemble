// One quiet line above the message box: what becomes of the chat's work when nobody is watching, and the one press that
// belongs to it. Ordinary work shows nothing for its first minutes, and never more than "Hand it over" after that.
import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronDown, Moon } from 'lucide-react'
import type { Check, JobView } from '@shared/job'
import { leadOf, useStore } from '@/store'
import { useStanding } from '@/lib/standing'
import { api, cn } from '@/lib/util'
import { useNow } from '../auto/shared'
import { Button, Modal } from '../ui'
import { JobMorning } from './JobMorning'
import { press, settle, useJob } from './state'
import { waitsFor } from './waits'
import { MOVE } from '@/lib/motion'

const EASE = [0.22, 1, 0.36, 1] as const
/** Work that is over within this time never offers to be handed over. */
const SHORT = 2 * 60_000

/** How many choices of a job were on screen when the list was closed: it opens by itself only for new ones. */
const seen = new Map<string, number>()

/** "4 chosen for you, 2 waiting for you." */
function counted(job: JobView): string {
  const waits = waitsFor(job).length
  const chose = job.state === 'taken' ? 0 : job.asides.length - waits
  return `${[chose && `${chose} chosen for you`, waits && `${waits} waiting for you`].filter(Boolean).join(', ')}.`
}

export function JobLine({ chatId }: { chatId: string }) {
  const job = useJob(chatId)
  const [checks, setChecks] = useState<Check[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const decides = useStore((s) => !!s.chats.find((c) => c.id === chatId)?.youDecide)
  // The chat's own sentence for it (src/shared/standing.ts), the same everywhere. A message of the person's that waits
  // for the same thing already says it, right above this line.
  const wait = useStanding(chatId)?.wait
  const said = useStore((s) => !!wait && wait.on !== 'person' && !!s.items[`${chatId}:${leadOf(s, chatId)?.id}`]?.slice(-20).some((i) => i.kind === 'user' && i.queued))
  const live = !!job && (job.state === 'working' || job.state === 'waiting')
  const now = useNow(live && (job.waiting?.on === 'start' || (!job.away && Date.now() - job.createdAt < SHORT)))
  const act = (what: Promise<unknown>): void => {
    setBusy(true)
    void what.finally(() => setBusy(false))
  }
  /** One press when nothing is in the way; otherwise what is in the way, in one short list. */
  const leave = (): void => act((async () => {
    const found = await api.jobCheck(chatId).catch((): Check[] => [])
    if (found.every((c) => c.ok) || (decides && found.some((c) => c.id === 'accounts' && c.ok))) return void (await press(api.jobHandOver(chatId)))
    setChecks(found)
  })())

  const done = job?.state === 'ready' && !!(job.away || job.result)
  const take = (): void => { if (job) act(press(api.jobTake(job.id))) }
  const paused = job?.state === 'paused'
  // Alt+Enter takes what is finished and sets going what stands still, wherever the person is in the chat.
  useEffect(() => {
    if (!done && !paused) return
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter' || !e.altKey || e.ctrlKey || e.metaKey || e.repeat || document.documentElement.dataset.modal) return
      e.preventDefault()
      if (busy) return
      if (done) take()
      else if (job) act(press(api.jobResume(job.id)))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  // Not handed over, but things were chosen for them: at any time behind a press, and open by itself when the work ends.
  // Taking the work is no answer to what still waits for them: that stays in sight.
  const left = job?.state === 'taken' && waitsFor(job).length > 0
  const list = job && (left || (!job.away && job.asides.length > 0 && job.state !== 'taken' && job.state !== 'stopped')) ? job : null
  const chosen = !!list
  const news = list?.state === 'ready' && seen.get(list.id) !== list.asides.length
  // In this order: work that is over when it first comes on screen opens its list too.
  useEffect(() => setOpen(false), [job?.id])
  useEffect(() => { if (news) setOpen(true) }, [news, job?.id])
  const flip = (): void => {
    if (open && job) seen.set(job.id, job.asides.length)
    setOpen((o) => !o)
  }

  const plain = job && line(job, now, { act, leave, take, busy, wait: said ? '' : wait?.says || job.waiting?.what || '' })
  const row: Row | null = list && (!plain || plain.quiet || list.state === 'ready') ? { says: counted(list), buttons: plain?.buttons } : plain || null
  const morning = chosen || (!!job?.away && (job.asides.length > 0 || job.log.length > 1))
  return (
    <div className="ws-side mx-auto w-full max-w-[780px] px-7">
      <AnimatePresence initial={false}>
        {job && row && (
          <motion.div key="job" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: MOVE, ease: EASE }} className="-mx-1.5 -mt-1.5 overflow-hidden px-1.5 pt-1.5">
            <section aria-label="This work" data-job={job.state} className={cn('mb-2 rounded-[12px]', row.quiet ? 'text-ink-3' : 'bg-surface shadow-card')}>
              <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5', row.quiet ? 'justify-end px-1' : 'py-2 pr-2 pl-3')}>
                {!row.quiet && job.away && <Moon aria-hidden className="size-3.5 shrink-0 text-ink-3" strokeWidth={2} />}
                <p role="status" className={cn('min-w-0 text-[12.5px] leading-[18px] [overflow-wrap:anywhere]', !row.quiet && 'flex-1 basis-[180px]')}>
                  {row.title && <span className="font-medium text-ink">{row.title}</span>}
                  {row.title && row.says && ' '}
                  {row.says && <span className="text-ink-2">{row.says}</span>}
                </p>
                <div className="flex shrink-0 items-center gap-1.5">
                  {morning && (
                    <Button size="sm" variant="ghost" aria-expanded={open} onClick={flip}>
                      {chosen ? (open ? 'Close' : 'Show') : waitsFor(job).length ? `${waitsFor(job).length} for you` : 'What happened'} <ChevronDown aria-hidden className={cn('size-3 transition-transform duration-200', open && 'rotate-180')} />
                    </Button>
                  )}
                  {row.buttons}
                </div>
              </div>
              {morning && open && <div className="max-h-[38vh] overflow-y-auto border-t border-line px-3 py-3"><JobMorning chatId={chatId} bare brief={chosen} /></div>}
            </section>
          </motion.div>
        )}
      </AnimatePresence>
      <Leave chatId={chatId} checks={checks} onChecks={setChecks} />
    </div>
  )
}

interface Row { title?: string; says?: string; buttons?: ReactNode; /** No frame: an offer, not news. */ quiet?: boolean }

function line(job: JobView, now: number, o: { act(what: Promise<unknown>): void; leave(): void; take(): void; busy: boolean; /** What it waits for, and what ends that. */ wait: string }): Row | null {
  const { act, busy } = o
  const button = (label: string, run: () => void, variant: 'soft' | 'ghost' | 'primary' = 'soft', kbd?: string): ReactNode => (
    <Button key={label} size="sm" variant={variant} disabled={busy} onClick={run} aria-keyshortcuts={kbd} title={kbd?.replace('+', ' ')}>{label}</Button>
  )
  const back = job.away && button('Take it back', () => act(press(api.jobHandBack(job.id))), 'ghost')
  const w = job.waiting
  if (job.unsaved && job.state !== 'stopped' && job.state !== 'taken') return { title: 'Not saved.', says: job.unsaved, buttons: button('Stop', () => act(press(api.jobStop(job.id))), 'ghost') }
  if (job.state === 'paused' && job.rest) return { title: 'Put aside.', says: 'It goes on by itself while you are away.', buttons: <>{button('Stop', () => act(press(api.jobStop(job.id))), 'ghost')}{button('Go on now', () => act(press(api.jobResume(job.id))), 'soft', 'Alt+Enter')}</> }
  if (job.state === 'paused') return { title: 'Paused.', says: job.why, buttons: <>{button('Stop', () => act(press(api.jobStop(job.id))), 'ghost')}{button('Resume', () => act(press(api.jobResume(job.id))), 'soft', 'Alt+Enter')}</> }
  if (job.state === 'waiting' && w?.on === 'start') {
    const left = Math.max(0, Math.ceil(((w.until || 0) - now) / 1000))
    return { says: w.what, title: left ? `Going on in ${left} s.` : 'Going on.', buttons: <>{button('Not now', () => act(press(api.jobPause(job.id))), 'ghost')}{button('Go on now', () => act(press(api.jobResume(job.id))))}</> }
  }
  const other = w?.other && button(`Ask ${w.other.name} instead`, () => act(press(api.jobAskOther(job.id))))
  if (job.state === 'waiting' && (w?.on === 'refill' || w?.on === 'outage')) return o.wait || job.away || other ? { title: job.away ? 'Handed over.' : undefined, says: o.wait, buttons: <>{back}{other}</> } : null
  // A question or an OK stands in the chat itself; a line that says so again is one too many, unless they come back to it.
  if (job.state === 'waiting' && w?.on === 'person' && (job.away || w.other)) return { title: 'Needs you.', says: o.wait, buttons: <>{back}{other}</> }
  if (job.away && job.state === 'ready') return { title: 'Finished.', says: waitsFor(job).length ? 'A few things were left for you.' : undefined, buttons: button('Take it', o.take, 'primary', 'Alt+Enter') }
  // Work of several hands is in one result beside the project until this press, also when nobody was away.
  if (job.state === 'ready' && job.result) return { title: 'Finished.', says: 'Your project changes when you take it.', buttons: button('Take it', o.take, 'primary', 'Alt+Enter') }
  if (job.away && (job.state === 'working' || job.state === 'waiting')) return { title: 'Handed over.', says: job.state === 'waiting' && w ? o.wait : 'You can leave. It goes on by itself.', buttons: back }
  if (job.state === 'working' && now - job.createdAt > SHORT) return { quiet: true, buttons: button('Hand it over', o.leave, 'ghost') }
  return null
}

/** What is in the way, before the person goes. Only that: what is fine is not listed. */
function Leave({ chatId, checks, onChecks }: { chatId: string; checks: Check[] | null; onChecks(c: Check[] | null): void }) {
  const [busy, setBusy] = useState(false)
  const open = checks?.filter((c) => !c.ok) || []
  const none = !!checks?.some((c) => c.id === 'accounts' && !c.ok && /^No account/.test(c.says))
  const fix = (does: string): void => {
    setBusy(true)
    void settle(chatId, does).then(async (settled) => onChecks(settled ? await api.jobCheck(chatId) : null)).finally(() => setBusy(false))
  }
  return (
    <Modal open={!!checks} onClose={() => onChecks(null)} width={440} title={open.length ? 'Before you go' : 'You can go'} description={open.length ? 'Settle this now, or leave it: the rest goes on either way.' : 'It goes on by itself, and tells you here what came out.'}>
      {open.length > 0 && (
        <ul className="mt-3 divide-y divide-line px-6">
          {open.map((c) => (
            <li key={c.id} className="flex items-center gap-4 py-3">
              <p className="min-w-0 flex-1 text-[13px] leading-snug text-ink">{c.says}</p>
              {c.fix && <Button size="sm" variant="soft" disabled={busy} onClick={() => fix(c.fix!.does)}>{c.fix.label}</Button>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end gap-2 px-6 pt-4 pb-5">
        <Button onClick={() => onChecks(null)}>Not now</Button>
        <Button variant="primary" disabled={busy || none} onClick={() => { onChecks(null); void press(api.jobHandOver(chatId)) }}>Hand it over</Button>
      </div>
    </Modal>
  )
}
