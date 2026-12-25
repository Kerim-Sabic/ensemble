// A card that waits for the person says what it asks. While it is in front of them, nothing else on the page repeats it
// (Dock.tsx); once it has scrolled away, the status line does.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'

/** The cards that wait in the conversations on screen, by their row: whether each is in view. */
const useCards = create<Record<string, boolean>>(() => ({}))

/** Around a card in a conversation. While it waits it tells whether it can be seen, so nothing else has to say what it says. */
export function Waiting({ item, children }: { item: { id: string; status: string }; children: ReactNode }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const { id } = item
  const on = item.status === 'pending'
  useEffect(() => {
    const el = ref.current
    if (!on || !el) return
    // Most of it, or as much of a very tall one as fills half the window.
    const io = new IntersectionObserver((list) => {
      const e = list[list.length - 1]
      useCards.setState({ [id]: e.intersectionRatio >= 0.6 || e.intersectionRect.height > (e.rootBounds?.height || Infinity) / 2 })
    }, { threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] })
    io.observe(el)
    return () => {
      io.disconnect()
      useCards.setState(({ [id]: _, ...rest }) => rest, true)
    }
  }, [id, on])
  return <div ref={ref}>{children}</div>
}

/** Whether this card is in front of the person now. A moment is given for it to be drawn. */
export function useCardInView(id: string | undefined): boolean {
  const seen = useCards((s) => (id ? s[id] : undefined))
  const [late, setLate] = useState('')
  useEffect(() => {
    if (!id) return
    const t = setTimeout(() => setLate(id), 250)
    return () => clearTimeout(t)
  }, [id])
  return !!id && (seen ?? late !== id)
}
