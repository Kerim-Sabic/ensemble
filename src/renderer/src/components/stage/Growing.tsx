// While the work goes on (10.0): before there is anything to see, who does which part, in a few words; from the first
// version on, the thing itself, with one line over it that says who is at work on what. Everything else is in Live.
import { useEffect, useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import type { DraftPage } from '@shared/preview'
import { beingMade, type Thing } from '@shared/thing'
import { supplyNow } from '@shared/failover'
import { baseOf, type Account, type Task } from '@shared/types'
import { agentKey, isBusy, leadOf, useStore, useTeam } from '@/store'
import { useLazyStore } from '@/lib/lazy'
import { safeToLeave } from '@/lib/leave'
import { useStanding } from '@/lib/standing'
import { useNeeds } from '../home/needs'
import { Orb } from '../Orb'
import { engine } from '../result/engine'
import { ThingPicture } from '../thing/ThingPicture'
import { openThing } from '../thing/act'
import { OneTime } from '../live/Status'
import { useFacts } from '../team/facts'
import { requestStart } from '../ultra/activity'

const NO_TASKS: Task[] = []
/** As many parts as are read at a glance; the rest are counted. */
const PARTS = 5
const LINE = 3

interface Part { id: string; who: string; accent: Account['accent']; what: string; now: string; state: 'on' | 'next' | 'done' }

/** The parts of the present request, whoever has them. Work nobody else was asked for is the lead's own. */
function useParts(chatId: string): { parts: Part[]; since: number } {
  const team = useTeam(true)
  const leadId = useStore((s) => leadOf(s, chatId)?.id)
  const facts = useFacts(chatId, team, leadId)
  const since = useStore((s) => (leadId ? requestStart(s.items[agentKey(chatId, leadId)]) || 0 : 0))
  const tasks = useStore((s) => s.tasks[chatId] || NO_TASKS)
  const leadBusy = useStore((s) => !!leadId && isBusy(s.agents[agentKey(chatId, leadId)]))
  const parts = useMemo(() => {
    const out: Part[] = []
    for (const t of tasks) {
      if (t.createdAt < since || t.status === 'cancelled') continue
      const a = team.find((x) => x.id === t.to)
      if (!a) continue
      const f = facts.get(a.id)
      const state = t.status === 'running' ? 'on' : t.status === 'queued' ? 'next' : 'done'
      out.push({ id: t.id, who: a.name, accent: a.accent, what: t.title, now: state === 'on' ? (f?.status === 'working' && f.taskId === t.id ? f.now : '') : state === 'next' ? 'Next' : '', state })
    }
    const lead = team.find((a) => a.id === leadId)
    if (lead && leadBusy && !out.some((p) => p.state === 'on')) out.unshift({ id: 'lead', who: lead.name, accent: lead.accent, what: out.length ? 'Putting it together' : facts.get(lead.id)?.now || 'Getting started', now: '', state: 'on' })
    const order = { on: 0, next: 1, done: 2 }
    return out.sort((a, b) => order[a.state] - order[b.state])
  }, [tasks, since, team, facts, leadId, leadBusy])
  return { parts, since }
}

/** Said only while every fact speaks for it (lib/leave.ts). Long work is what one leaves for. */
function useSafe(chatId: string, since: number): boolean {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [])
  const wait = useStanding(chatId)?.wait
  const needs = useNeeds().some((w) => w.kind === 'chat' && w.chatId === chatId)
  const level = useStore((s) => s.chats.find((c) => c.id === chatId)?.permission || 'ask')
  const told = useStore((s) => s.settings.notifications)
  // As one string, so that nothing is drawn again while words stream in.
  const facts = useStore((s) => {
    let working = false
    let asks = false
    let stuck = false
    for (const st of Object.values(s.agents)) {
      if (st.chatId !== chatId || st.phase === 'idle') continue
      if (st.phase === 'waiting') asks = true
      else if (st.phase !== 'error') working = true
      if (st.phase === 'error') stuck = true
      const a = s.members[st.accountId]
      const base = a && baseOf(a)
      if (base && (s.statuses[base]?.state === 'signed-out' || supplyNow(s.usage[base]).state === 'out')) stuck = true
    }
    return `${working ? 1 : 0}${asks ? 1 : 0}${stuck ? 1 : 0}`
  })
  // What the engine says it waits for counts too: for the person it is an open question, for anything else the line over the thing says so.
  return safeToLeave({ working: facts[0] === '1', asks: facts[1] === '1' || wait?.on === 'person', stuck: facts[2] === '1' || (!!wait && wait.on !== 'person'), elapsed: since ? now - since : 0, needs, level, told })
}

export function SafeToLeave({ chatId, since }: { chatId: string; since: number }) {
  const safe = useSafe(chatId, since)
  const told = useStore((s) => s.settings.notifications)
  return safe ? <span className="wb-safe" data-safe-to-leave title={told ? 'It goes on without you. You are told when it is done, and when something needs you.' : 'It goes on without you.'}>Safe to leave: nothing needs you</span> : null
}

/** When the present request began. */
export const useSince = (chatId: string): number => useStore((s) => { const lead = leadOf(s, chatId); return lead ? requestStart(s.items[agentKey(chatId, lead.id)]) || 0 : 0 })

/** Over a thing that grows: who works on which part, or what everybody waits for, and how far it is. */
export function Crew({ chatId }: { chatId: string }) {
  const { parts, since } = useParts(chatId)
  const wait = useStanding(chatId)?.wait
  const on = wait ? [] : parts.filter((p) => p.state === 'on')
  return (
    <p className="wb-crew">
      {wait && <span title={wait.says} data-waits>{wait.says}</span>}
      {on.slice(0, LINE).map((p) => (
        <span key={p.id} title={`${p.who}: ${p.what}`}><Orb account={{ accent: p.accent }} size={13} live /><b>{p.who}</b> <i>{p.what}</i></span>
      ))}
      {on.length > LINE && <span>and {on.length - LINE} more</span>}
      {!on.length && !wait && <span>Finishing</span>}
      <span className="wb-left"><OneTime chatId={chatId} since={since} /></span>
    </p>
  )
}

/** What the person asked last in this chat. */
export const useRequest = (chatId: string): string =>
  useLazyStore((s) => {
    const lead = leadOf(s, chatId)
    const it = lead && s.items[agentKey(chatId, lead.id)]?.findLast((i) => i.kind === 'user' && !i.steered && !i.queued && !i.withdrawn)
    return it?.kind === 'user' ? it.text : ''
  }, chatId)

/** The first version while it is still being written: the page itself, growing from the top. */
export function Drawing({ chatId, draft, request }: { chatId: string; draft: DraftPage; request: string }) {
  const title = beingMade(request)
  return (
    <div className="wb wb-drawing" data-wb-drawing={draft.id}>
      <header className="wb-head" data-wb-head>
        <div className="wb-words" role="status">
          <h2>{title || 'The first version'}</h2>
          <Crew chatId={chatId} />
        </div>
      </header>
      {/* It cannot be used yet: what it does comes with its last lines. */}
      <iframe key={draft.src} data-preview={draft.id} src={draft.src} title="The page while it is being written" sandbox={engine().sandbox} referrerPolicy="no-referrer" tabIndex={-1} className="wb-draft" />
    </div>
  )
}

/** Nothing to see yet: what will stand here, and who has begun on it. `part`: something made on the way there, a picture for the page. */
export function Start({ chatId, request, part }: { chatId: string; request: string; part: Thing | null }) {
  const { parts, since } = useParts(chatId)
  const wait = useStanding(chatId)?.wait
  const setView = useStore((s) => s.setView)
  const title = beingMade(request)
  return (
    <div className="wb-start" data-wb-start>
      <div>
        <h2>{title || 'Work has begun'}</h2>
        <p className="wb-line" data-waits={wait ? '' : undefined}>{wait?.says || (title ? 'The first version stands here as soon as there is one.' : 'What comes of it stands here.')}</p>
        <ul aria-label="Who does what">
          {parts.slice(0, PARTS).map((p) => (
            <li key={p.id} data-state={p.state}>
              <Orb account={{ accent: p.accent }} size={22} live={p.state === 'on'} />
              <span><b>{p.what}</b><small>{p.who}{p.now && `, ${p.now[0].toLowerCase()}${p.now.slice(1)}`}</small></span>
              {p.state === 'done' && <Check aria-label="Done" className="size-4 text-ok" strokeWidth={2.2} />}
            </li>
          ))}
        </ul>
        {parts.length > PARTS && <p className="wb-more">and {parts.length - PARTS} more</p>}
        {part && (
          <button type="button" className="wb-part" onClick={() => void openThing(part)} aria-label={`Made so far: ${part.name}. Open it`}>
            <ThingPicture thing={part} size="small" />
            <small>Made so far</small>
          </button>
        )}
        <p className="wb-foot"><button type="button" className="th-quiet" onClick={() => setView('live')}>Watch the work</button><OneTime chatId={chatId} since={since} /></p>
        <p className="wb-leave"><SafeToLeave chatId={chatId} since={since} /></p>
      </div>
    </div>
  )
}
