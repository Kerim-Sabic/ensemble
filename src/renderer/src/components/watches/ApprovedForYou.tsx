// "Approved for you": the steps decided at Full access instead of waiting for the person, each with
// who decided and why. A quiet record, not a to-do: nothing here asks for an answer. Folded by
// default; the choice is remembered.
import { memo, useEffect, useState } from 'react'
import { ArrowUpRight, ChevronRight, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react'
import type { AutoDecision } from '@shared/fullaccess'
import { useStore } from '@/store'
import { api, cn, relative } from '@/lib/util'
import { Tip } from '../ui'

const KEY = 'ensemble.inbox.approved'

function useDecisions(): AutoDecision[] | null {
  const [list, setList] = useState<AutoDecision[] | null>(null)
  useEffect(() => {
    let alive = true
    const read = (): void =>
      void api
        .approvedForYou(60)
        .then((l) => alive && setList(l))
        .catch(() => {})
    read()
    const t = setInterval(read, 15_000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [])
  return list
}

const Row = memo(function Row({ d }: { d: AutoDecision }) {
  const openChat = useStore((s) => s.openChat)
  const setView = useStore((s) => s.setView)
  const held = d.verdict === 'held'
  const refused = d.verdict === 'refused' || held
  const Icon = held ? ShieldAlert : refused ? ShieldX : ShieldCheck
  const who = held ? 'Held back because the second model could not be reached' : d.by === 'judge' ? (refused ? 'Stopped by a second model' : 'Checked by a second model') : 'Went ahead unchecked'
  return (
    <li className="group/a flex gap-3 px-4 py-2.5">
      <Icon className={cn('mt-[2px] size-3.5 shrink-0', refused ? 'text-ink-2' : 'text-ink-3')} strokeWidth={1.9} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-[12.5px] leading-snug text-ink-2 select-text">
          {refused && <span className="font-medium text-ink">{held ? 'Held back: ' : 'Not done: '}</span>}
          {d.summary}
        </div>
        <p className="m-0 mt-0.5 line-clamp-2 text-[12px] leading-snug text-ink-3 select-text">
          {who}: {d.why.replace(/\.$/, '')}.{d.toldLead ? ` ${d.toldLead} was told.` : ''}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-ink-4">
          {[d.agentName, d.chatTitle, d.unattended ? 'nobody watching' : '', relative(d.at)].filter(Boolean).map((p, i) => (
            <span key={i} className="flex items-center gap-1.5">
              {i > 0 && <span aria-hidden>·</span>}
              {p}
            </span>
          ))}
        </div>
      </div>
      <Tip label="Open the chat">
        <button
          onClick={() => void openChat(d.chatId).then(() => setView('chat'))}
          aria-label={`Open the chat${d.chatTitle ? ` ${d.chatTitle}` : ''}`}
          className="flex size-7 shrink-0 items-center justify-center rounded-[8px] text-ink-4 opacity-0 transition-opacity group-hover/a:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100"
        >
          <ArrowUpRight className="size-3.5" />
        </button>
      </Tip>
    </li>
  )
})

export function ApprovedForYou() {
  const list = useDecisions()
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) === 'open')
  useEffect(() => localStorage.setItem(KEY, open ? 'open' : 'closed'), [open])
  if (!list?.length) return null
  const refused = list.filter((d) => d.verdict === 'refused').length
  const held = list.filter((d) => d.verdict === 'held').length
  return (
    <section className="mt-7" aria-label="Approved for you">
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex h-7 items-center gap-1.5 rounded-[8px] px-1.5 text-[12px] text-ink-3 hover:bg-hover hover:text-ink">
        <ChevronRight className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
        Approved for you <span className="tabular text-ink-4">{list.length}</span>
        {refused > 0 && <span className="text-ink-4">· {refused} stopped</span>}
        {held > 0 && <span className="text-ink-4">· {held} held back</span>}
      </button>
      {open && (
        <>
          <p className="m-0 mt-1 mb-2 px-1.5 text-[12px] leading-snug text-ink-3">At full access nothing waits for you. These steps would have asked first; a second model checked each against what you asked, and only ones that clearly went beyond it were stopped. A step that cannot be undone, such as a payment, is held back for a later try when the second model cannot be reached.</p>
          <ul className="divide-y divide-line rounded-[12px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]">
            {list.map((d) => (
              <Row key={d.id} d={d} />
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
