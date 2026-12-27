// The middle of the window once work has ended (10.0): the thing that was made, over it one sentence that says what it
// is, and one next step. What it is comes from the engine (src/shared/thing.ts), so no agent has to hand it over. Work
// that made nothing to look at shows what changed, or the answer, instead of an empty frame.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, FileText, X } from 'lucide-react'
import { askedKinds, type Thing } from '@shared/thing'
import { cn } from '@/lib/util'
import { useStore } from '@/store'
import { useTime } from '../time/state'
import { usePins } from '../result/engine'
import { ResultView, type Says } from '../result/ResultView'
import { takeStep } from '../thing/act'
import { Sheet } from '../thing/ThingPicture'
import { Crew, Drawing, SafeToLeave, Start, useRequest, useSince } from './Growing'
import { useUnnamed, useWorking } from './opens'
import { useStage } from './state'
import { useTakenLine, useWaysOnStage } from '../ways/state'
import { WaysStage } from '../ways/WaysStage'
import '../thing/thing.css'

/** A thing this new has just come. */
const JUST = 6_000

function Head({ thing, working, says }: { thing: Thing; working: boolean; says: Says }) {
  const since = useSince(thing.chatId)
  const [fresh] = useState(() => Date.now() - thing.at < JUST)
  // The last good one is only spoken of while it is the one on show.
  const then = !!useTime(thing.chatId).at
  const taken = useTakenLine(thing.chatId)
  const line = thing.older && !then ? 'The newest version does not open well.' : taken || thing.line
  // The one step stands at the edge, and what else there is comes in to its left: how wide it is, is told to them.
  const step = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const el = step.current
    const wb = el?.closest<HTMLElement>('.wb')
    if (!el || !wb) return
    const tell = (): void => {
      wb.style.setProperty('--wb-step', `${el.offsetWidth}px`)
      wb.style.setProperty('--wb-tall', `${(el.parentElement?.offsetHeight || 68) - 1}px`)
    }
    tell()
    const o = new ResizeObserver(tell)
    o.observe(el)
    if (el.parentElement) o.observe(el.parentElement)
    return () => {
      o.disconnect()
      wb.style.removeProperty('--wb-step')
      wb.style.removeProperty('--wb-tall')
    }
  }, [working])
  if (working)
    return (
      <header className="wb-head" data-wb-head="grows">
        <div className="wb-words">
          <div className="wb-top"><h2 title={thing.headline} role="status">{thing.headline}</h2><SafeToLeave chatId={thing.chatId} since={since} /></div>
          {/* Each new version is seen as it comes; who is at work on it stays said. */}
          {says && !says.came ? <p key={says.id} className="rv-line" data-rv-line>{says.text}</p> : <Crew chatId={thing.chatId} />}
        </div>
      </header>
    )
  return (
    <header className="wb-head" data-fresh={fresh || undefined} data-wb-head>
      <div className="wb-words" role="status">
        <h2 title={thing.headline}>{thing.headline}</h2>
        {says ? <p key={says.id} className="rv-line" data-rv-line>{says.text}</p> : line && <p title={line}>{line}</p>}
      </div>
      <button ref={step} type="button" className="th-step" onClick={() => void takeStep(thing)}>{thing.step.label}</button>
    </header>
  )
}

function Plain({ thing, others, onOthers }: { thing: Thing; others: number; onOthers(): void }) {
  // The headline and the line are the reply's own first words: the sheet goes on from there.
  const said = [thing.headline, thing.line].filter(Boolean)
  const rest = (thing.sheet || []).flatMap((l) => {
    const s = said.reduce((t, x) => (t.startsWith(x) ? t.slice(x.length).replace(/^\.?\s+|^\.$/, '') : t), l.s)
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
  const draft = useStore((s) => s.results[chatId]?.draft)
  const want = usePins((s) => (s.want?.chatId === chatId ? s.want : null))
  const plain = !!thing && !thing.shownId
  // Over as soon as the engine says so; the window itself waits a moment longer, for the gap between two agents.
  const busy = useWorking(chatId)
  const nameless = useUnnamed(chatId)
  const working = (busy || nameless) && (!thing || thing.state === 'growing')
  const request = useRequest(chatId)
  // A picture made on the way to the page that was asked for is a part of the work, not yet the thing.
  const kinds = working && thing?.shownId ? askedKinds(request) : []
  const onTheWay = kinds.length > 0 && !kinds.includes(thing!.kind as never)
  const both = useStage((s) => s.both)
  const calm = working && both
  // Everything the work does not need steps back while it goes on, and is there again as soon as it is pointed at. It
  // stays so once the thing is there, just then or when the chat is opened again: what one looks at is the thing.
  const rest = !working && both && !!thing && thing.kind !== 'answer'
  useLayoutEffect(() => {
    if (!calm && !rest) return
    const name = calm ? 'wb-calm' : 'wb-rest'
    if (calm) useStage.getState().set({ calm: true })
    document.documentElement.classList.add(name)
    return () => {
      if (calm) useStage.getState().set({ calm: false })
      document.documentElement.classList.remove(name)
    }
  }, [calm, rest])
  // Asked for something else that is on show: that is what they see, until the next job ends.
  const [other, setOther] = useState('')
  const [shows, setShows] = useState('')
  const [says, setSays] = useState<Says>(null)
  const key = thing ? `${thing.shownId || thing.kind}|${thing.at}` : ''
  useEffect(() => { if (want && (plain || onTheWay)) setOther(key) }, [want, plain, onTheWay, key])

  // The thing itself comes to the front once, when the work on it has ended. What the person picks after that stays.
  const front = useRef('')
  const over = !!thing && thing.state !== 'growing'
  // Once when its first version is there, and once more when it is finished.
  const turn = over ? key : `${thing?.shownId}|grows`
  useEffect(() => {
    if (!thing?.shownId || onTheWay || front.current === turn) return
    front.current = turn
    if (!usePins.getState().want) usePins.setState({ want: { chatId, shownId: thing.shownId, v: thing.older ? thing.version : undefined } })
  }, [chatId, turn, thing, onTheWay])

  const ways = useWaysOnStage(chatId, over && thing?.shownId ? thing.at : 0)
  if (ways) return <WaysStage key={ways.item.id} chatId={chatId} item={ways.item} />
  if (working && (!thing?.shownId || onTheWay) && (!key || other !== key) && !want) return draft ? <Drawing chatId={chatId} draft={draft} request={request} /> : <Start chatId={chatId} request={request} part={onTheWay ? thing : null} />
  if (plain && !working && other !== key) return <Plain key={key} thing={thing} others={others} onOthers={() => setOther(key)} />
  // Something else of the chat is looked at: the sentence is not about that one.
  const grows = !over
  const head = !!thing?.shownId && (!shows || shows === thing.shownId)
  return (
    <div className={cn('wb')} data-step={head ? (grows ? 'grows' : thing.step.do) : undefined}>
      {head && <Head key={grows ? 'grows' : key} thing={thing} working={grows} says={says} />}
      <ResultView chatId={chatId} onShows={setShows} heard={head} onSays={setSays} />
    </div>
  )
}
