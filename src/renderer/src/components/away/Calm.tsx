// While you were away, told calmly (10.0): what was made, as it looks; then what needs the person; then one line that
// says what else there is. Pressed, that line opens the whole story: every chat, who did what, and when (AwayView.tsx).
import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { Thing } from '@shared/thing'
import { goWant, openNeeds, type Want } from '@/lib/goto'
import { needCount } from '@/lib/travel'
import { Lead } from '../home/Lead'
import { JobMorning } from '../job/JobMorning'
import { useJob } from '../job/state'
import { NeedsYouRow, wantKey } from '../NeedsYou'
import { WishesDone } from '../wishes/Done'
import { Timed } from './Note'
import { leftBy } from './words'
import '../home/front.css'
import '../chat/rows.css'

/** So many are named here. The list itself stands on the start page. */
const NAMED = 2

/** What a job left for the person, and what was chosen for them while it went on alone: whole, with its buttons. */
function Left({ chatId, title }: { chatId: string; title: string }) {
  if (!leftBy(useJob(chatId))) return null
  return (
    <section className="away-left" aria-label={`Left for you: ${title}`} data-away-left>
      <h2 className="home-label">{title}</h2>
      <JobMorning chatId={chatId} brief />
    </section>
  )
}

export function Calm({ title, when, corner, thing, needs, chats, rest, onAll }: { title: string; when: string; corner?: ReactNode; /** The newest thing that was made while the person was away. */ thing?: Thing; /** The one list of what needs the person, as every place counts it. */ needs: Want[]; /** The chats that worked in this time. */ chats: { id: string; title: string }[]; /** What is behind the line: "2 more finished, 1 still at work". */ rest: string; onAll(): void }) {
  const count = needCount(needs)
  return (
    <div className="away-calm">
      <header className="away-calm-head">
        <div className="min-w-0 flex-1">
          <h1>{title}</h1>
          <p><Timed>{when}</Timed></p>
        </div>
        {corner}
      </header>
      <div className="front-in" data-two={(!!thing && count > 0) || undefined}>
        {thing && <div className="front-main"><Lead thing={thing} fresh={false} /></div>}
        {count > 0 && (
          <section className="front-aside" aria-label="Needs you" data-away-needs={count}>
            <div>
              <h2 className="home-label">Needs you</h2>
              <ul className="home-card home-needs">
                {needs.slice(0, NAMED).map((w) => <li key={wantKey(w)}><NeedsYouRow want={w} dense /></li>)}
              </ul>
              {count > NAMED ? <button type="button" className="home-more" onClick={openNeeds}>Show all {count}</button> : <button type="button" className="home-more" onClick={() => (count === 1 ? goWant(needs[0]) : openNeeds())}>{count === 1 ? 'Go to it' : 'Go to both'}</button>}
            </div>
          </section>
        )}
      </div>
      <WishesDone />
      {chats.map((c) => <Left key={c.id} chatId={c.id} title={c.title} />)}
      <button type="button" className="fold away-rest" data-away-all onClick={onAll} aria-expanded={false}>
        <ChevronRight aria-hidden className="fold-mark" strokeWidth={2} />
        <span className="min-w-0">{rest}</span>
        <span aria-hidden className="fold-line" />
      </button>
    </div>
  )
}
