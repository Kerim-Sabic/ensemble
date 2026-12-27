// What a person comes back to: what waits for them, what was decided for them, and what the work came through. It stands
// under the thing itself, on the page for coming back and over the message box. A chat without a job shows nothing.
import { useState } from 'react'
import type { Aside, JobView } from '@shared/job'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, inputClass } from '../ui'
import { press, useJob } from './state'
import { waitsFor } from './waits'

const at = (ts: number): string => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** `bare`: the line over the message box already has "Take it". */
export function JobMorning({ chatId, bare, brief }: { chatId: string; bare?: boolean; /** Only the two lists. */ brief?: boolean }) {
  const job = useJob(chatId)
  if (!job?.away && !job?.asides.length) return null
  const waits = waitsFor(job)
  const decided = job.asides.filter((a) => !waits.includes(a))
  const came = brief ? [] : job.log.filter((l) => !/^You (?:handed|took)/.test(l.text))
  const take = !bare && job.state === 'ready'
  if (!waits.length && !decided.length && !came.length && !take) return null
  return (
    <div className={cn('space-y-5 text-[13px]', !bare && 'mt-5')} data-job-morning>
      {waits.length > 0 && <List title="Waiting for you" asides={waits} job={job} open />}
      {decided.length > 0 && <List title="What we chose for you" asides={decided} job={job} />}
      {came.length > 0 && (
        <div>
          <h4 className="text-[12px] font-medium text-ink-3">What it came through</h4>
          <ul className="mt-1 space-y-0.5">
            {came.slice(-6).map((l) => <li key={`${l.at}${l.text}`} className="flex gap-2.5 leading-snug text-ink-2"><span className="tabular shrink-0 text-ink-3">{at(l.at)}</span><span className="min-w-0">{l.text}{l.look && <> <button type="button" className="text-ink-3 underline decoration-line underline-offset-2 hover:text-ink" data-job-joined onClick={() => useStore.getState().setModal({ kind: 'joined', chatId, id: l.look! })}>Look</button></>}</span></li>)}
          </ul>
        </div>
      )}
      {take && <Button variant="primary" onClick={() => void press(api.jobTake(job.id))}>Take it</Button>}
    </div>
  )
}

function List({ title, asides, job, open }: { title: string; asides: Aside[]; job: JobView; open?: boolean }) {
  return (
    <div>
      <h4 className="text-[12px] font-medium text-ink-3">{title}</h4>
      <ul className="mt-1 divide-y divide-line">{asides.map((a) => <Decided key={a.itemId} aside={a} job={job} asks={!!open} />)}</ul>
    </div>
  )
}

function Decided({ aside: a, job, asks }: { aside: Aside; job: JobView; asks: boolean }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  // Taken: what was chosen stands, and what still waits can be answered.
  const over = job.state === 'stopped' || (job.state === 'taken' && !asks)
  const open = !over && (asks || editing)
  const say = (answer: string): void => {
    setBusy(true)
    void press(api.jobAnswer(job.id, a.itemId, answer)).then((ok) => { if (ok) setEditing(false) }).finally(() => setBusy(false))
  }
  const options = a.kind === 'permission' ? ['Allow', 'Do not do it'] : a.kind === 'signin' ? ['I have signed in', 'Leave it out'] : a.kind === 'fork' && a.how === 'set-aside' ? ['Leave it out'] : a.options
  return (
    <li className="py-2">
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 leading-snug">
          <span className="text-ink-2">{a.question}</span>{a.answer && <> <span className="font-medium text-ink">{a.answer}</span></>}{a.said ? <span className="text-ink-3"> · your answer</span> : a.why && <span className="text-ink-3"> · {a.why}</span>}
        </p>
        {!asks && !over && !editing && <Button size="sm" variant="ghost" className="-my-1" onClick={() => setEditing(true)}>Change</Button>}
      </div>
      {open && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {options?.filter((o) => o !== a.answer).map((o) => <Button key={o} size="sm" variant="soft" disabled={busy} onClick={() => say(o)}>{o}</Button>)}
          {(!options || editing || (asks && a.kind === 'fork')) && (
            <form className="flex min-w-[200px] flex-1 items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) say(text) }}>
              <input aria-label={`Your answer to: ${a.question}`} className={cn(inputClass, 'h-7 text-[12.5px]')} value={text} onChange={(e) => setText(e.target.value)} placeholder="Or say it in your own words" />
              <Button size="sm" type="submit" disabled={busy || !text.trim()}>Send</Button>
            </form>
          )}
        </div>
      )}
    </li>
  )
}
