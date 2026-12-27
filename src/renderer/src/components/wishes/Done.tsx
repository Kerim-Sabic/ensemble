import { Moon } from 'lucide-react'
import type { WishCard } from '@shared/wishes'
import { WishRow } from './WishRow'
import { openWishes, useWishes } from './state'

const NONE: WishCard[] = []
/** So many are shown whole on the page for coming back. The list has all of them. */
const WHOLE = 4

export const useDone = (): WishCard[] => {
  const list = useWishes()?.wishes || NONE
  return list.some((w) => w.state === 'done') ? list.filter((w) => w.state === 'done') : NONE
}

/** While you were away: what was done with allowance that would have run out. */
export function WishesDone() {
  const line = useWishes()?.line
  const done = useDone()
  if (!done.length || !line) return null
  return (
    <section className="wish-done" aria-label={line} data-wishes-done={done.length}>
      <h2 className="home-label">{line}</h2>
      <ul className="wish-list">{done.slice(0, WHOLE).map((w) => <WishRow key={w.id} wish={w} />)}</ul>
      {done.length > WHOLE && <button type="button" className="home-more" onClick={openWishes}>Show all {done.length}</button>}
    </section>
  )
}

/**
 * On the start page, for somebody who has a list: what came of it, or that it is there. One line, and it opens the list.
 * `only`: where the page opens on what was made, what came of the list stands right under it and the rest at the foot.
 */
export function WishLine({ only }: { only?: 'done' | 'waiting' }) {
  const view = useWishes()
  if (!view?.wishes.length || (only && (only === 'done') !== !!view.line)) return null
  const waits = view.wishes.filter((w) => w.state !== 'done').length
  const says = view.line || `${waits} ${waits === 1 ? 'wish' : 'wishes'} on your list`
  return (
    <div className="home-here" data-part="wishes">
      <button type="button" onClick={openWishes} data-wish-line={view.line ? 'done' : 'waiting'}>
        <Moon aria-hidden className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.9} />{says}{!view.on && !view.line && <span>switched off</span>}
      </button>
    </div>
  )
}
