// The middle of the window once work has ended (10.0): the thing that was made, over it one sentence that says what it
// is, and one next step. What it is comes from the engine (src/shared/thing.ts), so no agent has to hand it over. Work
// that made nothing to look at shows what changed, or the answer, instead of an empty frame.
import { useEffect, useRef, useState } from 'react'
import { Check, FileText, X } from 'lucide-react'
import type { Thing } from '@shared/thing'
import { cn } from '@/lib/util'
import { useStore } from '@/store'
import { usePins } from '../result/engine'
import { ResultView } from '../result/ResultView'
import { takeStep } from '../thing/act'
import { Sheet } from '../thing/ThingPicture'
import '../thing/thing.css'

/** A thing this new has just come. */
const JUST = 6_000

function Head({ thing }: { thing: Thing }) {
  const [fresh] = useState(() => Date.now() - thing.at < JUST)
  return (
    <header className="wb-head" data-fresh={fresh || undefined} data-wb-head>
      <div className="wb-words" role="status">
        <h2 title={thing.headline}>{thing.headline}</h2>
        {thing.line && <p title={thing.line}>{thing.line}</p>}
      </div>
      <button type="button" className="th-step" onClick={() => void takeStep(thing)}>{thing.step.label}</button>
    </header>
  )
}

function Plain({ thing, others, onOthers }: { thing: Thing; others: number; onOthers(): void }) {
  // The headline and the line are the reply's own first words: the sheet goes on from there.
  const said = [thing.headline, thing.line].filter(Boolean)
  const rest = (thing.sheet || []).flatMap((l) => {
    const s = said.reduce((t, x) => (t.startsWith(x) ? t.slice(x.length).trim() : t), l.s)
    return s ? [{ ...l, s }] : []
  })
  return (
    <div className="wb-plain" data-wb-plain={thing.kind}>
      <div>
        <h2>{thing.headline}</h2>
        {thing.line && <p className="wb-line">{thing.line}</p>}
        <div className="wb-acts">
          <button type="button" className="th-step" onClick={() => void takeStep(thing)}>{thing.step.label}</button>
          {others > 0 && <button type="button" className="th-quiet" onClick={onOthers}>{others === 1 ? 'See what was made before' : `See ${others} things made before`}</button>}
        </div>
        {(!!thing.files?.length || !!thing.checks?.length) && (
          <ul className="wb-files" aria-label="What changed">
            {thing.checks?.map((c) => <li key={`c${c.what}`}>{c.passed ? <Check aria-hidden className="size-4 !text-ok" strokeWidth={2.2} /> : <X aria-hidden className="size-4 !text-bad" strokeWidth={2.2} />}<span>{c.what} {c.passed ? 'passed' : 'failed'}</span></li>)}
            {thing.files?.map((f) => <li key={f}><FileText aria-hidden className="size-4" strokeWidth={1.7} /><span title={f}>{f}</span></li>)}
            {(thing.fileCount || 0) > (thing.files?.length || 0) && <li><span className="text-ink-3">and {thing.fileCount! - thing.files!.length} more</span></li>}
          </ul>
        )}
        {rest.length > 0 && <Sheet lines={rest} />}
      </div>
    </div>
  )
}

export function Workbench({ chatId }: { chatId: string }) {
  const thing = useStore((s) => s.things[chatId]) || null
  const others = useStore((s) => s.results[chatId]?.shown.length || 0)
  const want = usePins((s) => (s.want?.chatId === chatId ? s.want : null))
  const plain = !!thing && !thing.shownId
  // Asked for something else that is on show: that is what they see, until the next job ends.
  const [other, setOther] = useState('')
  const [shows, setShows] = useState('')
  const key = thing ? `${thing.shownId || thing.kind}|${thing.at}` : ''
  useEffect(() => { if (want && plain) setOther(key) }, [want, plain, key])

  // The thing itself comes to the front once, when the work on it has ended. What the person picks after that stays.
  const front = useRef('')
  const over = !!thing && thing.state !== 'growing'
  useEffect(() => {
    if (!thing?.shownId || !over || front.current === key) return
    front.current = key
    if (!usePins.getState().want) usePins.setState({ want: { chatId, shownId: thing.shownId, v: thing.older ? thing.version : undefined } })
  }, [chatId, key, over, thing])

  if (plain && other !== key) return <Plain key={key} thing={thing} others={others} onOthers={() => setOther(key)} />
  // Something else of the chat is looked at: the sentence is not about that one.
  const head = !!thing?.shownId && over && (!shows || shows === thing.shownId)
  return (
    <div className={cn('wb')} data-step={head ? (thing.step.do === 'change' ? 'change' : thing.step.do) : undefined}>
      {head && <Head key={key} thing={thing} />}
      <ResultView chatId={chatId} onShows={setShows} />
    </div>
  )
}
