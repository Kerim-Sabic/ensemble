// While the work goes on (10.0): before there is anything to see, who does which part, in a few words; from the first
// version on, the thing itself, with one line over it that says who is at work on what. Everything else is in Live.
import { useMemo } from 'react'
import { Check } from 'lucide-react'
import { beingMade, type Thing } from '@shared/thing'
import type { Account, Task } from '@shared/types'
import { agentKey, isBusy, leadOf, useStore, useTeam } from '@/store'
import { useLazyStore } from '@/lib/lazy'
import { Orb } from '../Orb'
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

/** Over a thing that grows: who works on which part, and about how long it still takes. */
export function Crew({ chatId }: { chatId: string }) {
  const { parts, since } = useParts(chatId)
  const on = parts.filter((p) => p.state === 'on')
  return (
    <p className="wb-crew">
      {on.slice(0, LINE).map((p) => (
        <span key={p.id} title={`${p.who}: ${p.what}`}><Orb account={{ accent: p.accent }} size={13} live /><b>{p.who}</b> <i>{p.what}</i></span>
      ))}
      {on.length > LINE && <span>and {on.length - LINE} more</span>}
      {!on.length && <span>Finishing</span>}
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

/** Nothing to see yet: what will stand here, and who has begun on it. `part`: something made on the way there, a picture for the page. */
export function Start({ chatId, request, part }: { chatId: string; request: string; part: Thing | null }) {
  const { parts, since } = useParts(chatId)
  const setView = useStore((s) => s.setView)
  const title = beingMade(request)
  return (
    <div className="wb-start" data-wb-start>
      <div>
        <h2>{title || 'Work has begun'}</h2>
        <p className="wb-line">{title ? 'The first version stands here as soon as there is one.' : 'What comes of it stands here.'}</p>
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
      </div>
    </div>
  )
}
