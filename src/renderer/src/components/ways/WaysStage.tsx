// The versions side by side on the stage, as large as it has room for. A press opens one whole, where it can be
// scrolled like the real page; 1, 2 and 3 go straight from one to the other, Escape goes back to all of them.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { MIX_COST, waysTitle } from '@shared/ways'
import { useStore } from '@/store'
import { useStage } from '../stage/state'
import { api } from '@/lib/util'
import { Spinner } from '../ui'
import { PagePreview } from '../iui/AppFrame'
import { useWidth } from '../iui/Chart'
import { lineOf, takenOf, takeWay, useWaysUi, type WaysItem } from './state'
import './ways.css'

const DESK = 1280

function Take({ chatId, item, n, busy, onTake }: { chatId: string; item: WaysItem; n: number; busy: number | null; onTake(n: number): void }) {
  const taken = takenOf(item) === n
  return (
    <button type="button" className="ways-take" data-taken={taken || undefined} data-chat={chatId} disabled={busy !== null || taken} onClick={() => onTake(n)}>
      {busy === n ? <Spinner /> : taken ? 'Taken' : 'Take this one'}
    </button>
  )
}

/** One page, laid out for a desk and drawn as wide as the stage. */
function Whole({ chatId, item, n }: { chatId: string; item: WaysItem; n: number }) {
  const [box, width] = useWidth<HTMLDivElement>()
  const [html, setHtml] = useState<string | null>(null)
  const [lost, setLost] = useState(false)
  useEffect(() => {
    let on = true
    setHtml(null)
    setLost(false)
    void api.forkPage(chatId, item.id, n).then((h) => on && (h ? setHtml(h) : setLost(true)), () => on && setLost(true))
    return () => void (on = false)
  }, [chatId, item.id, n])
  const scale = width ? Math.min(1, width / DESK) : 1
  return (
    <div ref={box} className="ways-whole" data-ways-whole={n + 1}>
      {lost ? <p className="ways-lost">This version is not there any more.</p> : html ? (
        <div style={{ width: `${100 / scale}%`, height: `${100 / scale}%`, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
          <PagePreview key={n} html={html} onNote={() => undefined} quiet />
        </div>
      ) : <div className="grid h-full place-items-center"><Spinner /></div>}
    </div>
  )
}

export function WaysStage({ chatId, item }: { chatId: string; item: WaysItem }) {
  const whole = useWaysUi((s) => s.whole[item.id] ?? null)
  const [busy, setBusy] = useState<number | null>(null)
  const count = item.options.length
  useLayoutEffect(() => {
    useStage.getState().set({ wide: true })
    return () => useStage.getState().set({ wide: false })
  }, [])
  const open = useCallback((n: number | null) => {
    const s = useWaysUi.getState()
    s.set({ whole: { ...s.whole, [item.id]: n } })
  }, [item.id])
  const take = async (n: number): Promise<void> => {
    setBusy(n)
    await takeWay(chatId, item, n)
    setBusy(null)
  }
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || useStore.getState().modal || (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return
      const n = Number(e.key)
      if (Number.isInteger(n) && n >= 1 && n <= count) open(n - 1)
      else if (e.key === 'Escape' && whole !== null) open(null)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [count, open, whole])
  // The one that came last is in sight.
  const last = useRef<HTMLElement>(null)
  useEffect(() => { if (count > 3) last.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [count])

  if (whole !== null && item.options[whole])
    return (
      <div className="ways" data-ways-stage="whole">
        <header className="ways-bar">
          <button type="button" className="ways-back" onClick={() => open(null)}><ArrowLeft className="size-4" aria-hidden />All</button>
          <div role="group" aria-label="Versions" className="ways-tabs">
            {item.options.map((_, i) => <button key={i} type="button" aria-pressed={i === whole} onClick={() => open(i)}>{i + 1}</button>)}
          </div>
          <span className="ways-says" title={lineOf(item, whole)}>{lineOf(item, whole)}</span>
          <Take chatId={chatId} item={item} n={whole} busy={busy} onTake={(n) => void take(n)} />
        </header>
        <Whole chatId={chatId} item={item} n={whole} />
      </div>
    )
  return (
    <div className="ways" data-ways-stage="all">
      <header className="ways-head">
        <h2 role="status">{waysTitle(item)}</h2>
        <p>{item.question}. Press a picture to open it whole.</p>
      </header>
      <div className="ways-room">
        <div className="ways-row" data-n={count}>
          {item.options.map((o, i) => (
            <figure key={o.label} ref={i === count - 1 ? last : undefined} data-way={i + 1}>
              <button type="button" className="ways-pic" aria-label={`Open version ${i + 1} whole`} onClick={() => open(i)}>
                {o.picture ? <img src={api.fileUrl(o.picture)} alt="" /> : <span>{i + 1}</span>}
              </button>
              <figcaption>
                <span className="ways-n" aria-hidden>{i + 1}</span>
                <span className="ways-first">{lineOf(item, i)}{o.flaw && <small>Not quite right yet: {o.flaw}</small>}</span>
              </figcaption>
              <Take chatId={chatId} item={item} n={i} busy={busy} onTake={(n) => void take(n)} />
            </figure>
          ))}
        </div>
      </div>
      <footer className="ways-foot">
        <p>Or say what to mix: “the first, with the colours of the third”. {MIX_COST}</p>
        <p className="ways-keys" aria-hidden><kbd>1</kbd> to <kbd>{count}</kbd> opens one, <kbd>Esc</kbd> goes back</p>
      </footer>
    </div>
  )
}
