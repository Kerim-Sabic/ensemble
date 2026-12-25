// Words selected in an answer get two small buttons: ask about them, or have them changed. Either puts the words as a
// quote into the message box, for the person to finish and send. Drawn inside the transcript's own box, so it moves
// with the answer and never leaves the column. Nothing listens to scrolling until something is selected.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MessageCircleQuestion, PencilLine } from 'lucide-react'
import { intoMessage } from '../chat/into'
import { quoteOf } from './logic'

interface Picked { range: Range; text: string }

/** The selected words, when all of them stand in answers inside `box`. */
function pickedIn(box: HTMLElement): Picked | null {
  const s = window.getSelection()
  if (!s || s.isCollapsed || !s.rangeCount) return null
  const range = s.getRangeAt(0)
  const answer = (n: Node): Element | null => (n instanceof Element ? n : n.parentElement)?.closest('.md') || null
  const [a, b] = [answer(range.startContainer), answer(range.endContainer)]
  // A triple click ends at the start of what comes next: the words are what counts.
  if (!a || !box.contains(a) || (!b && !box.contains(range.endContainer))) return null
  const text = s.toString().trim()
  return text.length > 1 ? { range: range.cloneRange(), text } : null
}

/** Into the message box under the answer, which shows it and takes the cursor: nothing more to say. Without a box on screen, the long way round. */
async function toBox(chatId: string, text: string): Promise<void> {
  const { composerBus } = await import('../chat/Composer')
  if (composerBus.dispatchEvent(new CustomEvent('studio-review', { cancelable: true, detail: { chatId, text } }))) await intoMessage(chatId, text)
}

export function QuoteAnswer({ chatId, within }: { chatId: string | null; /** The box the answers scroll in. */ within: React.RefObject<HTMLElement | null> }) {
  const [picked, setPicked] = useState<Picked | null>(null)
  const me = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const look = (): void => { const box = within.current; setPicked(box ? pickedIn(box) : null) }
    // After the browser is done with the click: a click on selected words lets go of them only then.
    const up = (e: PointerEvent): void => { if (e.button === 0 && !me.current?.contains(e.target as Node)) setTimeout(look) }
    const key = (e: KeyboardEvent): void => { if (e.shiftKey && /^(Arrow|Home|End|Page)/.test(e.key)) look() }
    const change = (): void => { if (window.getSelection()?.isCollapsed) setPicked(null) }
    document.addEventListener('pointerup', up)
    document.addEventListener('keyup', key)
    document.addEventListener('selectionchange', change)
    return () => {
      document.removeEventListener('pointerup', up)
      document.removeEventListener('keyup', key)
      document.removeEventListener('selectionchange', change)
    }
  }, [within])
  useEffect(() => setPicked(null), [chatId])

  // Above the first selected line, or under the last one where there is no room; out of sight with its words.
  useLayoutEffect(() => {
    const el = me.current
    const box = within.current
    const frame = el?.offsetParent
    if (!picked || !el || !box || !frame) return
    let q = 0
    const place = (): void => {
      q = 0
      const rects = [...picked.range.getClientRects()].filter((r) => r.width > 0)
      const first = rects[0]
      const last = rects[rects.length - 1]
      const f = frame.getBoundingClientRect()
      const seen = box.getBoundingClientRect()
      if (!first || !last || last.bottom < seen.top + 8 || first.top > seen.bottom - 8) { el.style.visibility = 'hidden'; return }
      const h = el.offsetHeight
      const w = el.offsetWidth
      const over = first.top - h - 6 >= seen.top + 4
      const y = over ? first.top - h - 6 : Math.min(last.bottom + 6, seen.bottom - h - 8)
      const by = over ? first : last
      const x = Math.max(f.left + 8, Math.min(f.right - w - 8, by.left + by.width / 2 - w / 2))
      el.style.transform = `translate(${Math.round(x - f.left)}px, ${Math.round(y - f.top)}px)`
      el.style.visibility = 'visible'
    }
    const soon = (): void => { if (!q) q = requestAnimationFrame(place) }
    // Esc lets go of the words and does nothing else.
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      window.getSelection()?.removeAllRanges()
      setPicked(null)
    }
    place()
    box.addEventListener('scroll', soon, { passive: true })
    window.addEventListener('resize', soon)
    document.addEventListener('keydown', esc, true)
    return () => {
      cancelAnimationFrame(q)
      box.removeEventListener('scroll', soon)
      window.removeEventListener('resize', soon)
      document.removeEventListener('keydown', esc, true)
    }
  }, [picked, within])

  if (!chatId || !picked) return null
  const put = (then: string): void => {
    void toBox(chatId, quoteOf(picked.text) + then)
    window.getSelection()?.removeAllRanges()
    setPicked(null)
  }
  const each = 'rv-focus flex h-7 items-center gap-1.5 rounded-[7px] px-2 text-[12.5px] font-medium whitespace-nowrap text-ink-2 hover:bg-hover hover:text-ink'
  return (
    <div ref={me} role="toolbar" aria-label="With the selected words" data-quote className="absolute top-0 left-0 z-20 flex animate-fade-in items-center gap-0.5 rounded-[10px] bg-raised p-0.5 shadow-pop" style={{ visibility: 'hidden' }} onPointerDown={(e) => e.preventDefault()}>
      <button className={each} onClick={() => put('')}><MessageCircleQuestion className="size-3.5 text-ink-3" /> Ask about this</button>
      <button className={each} onClick={() => put('Change this: ')}><PencilLine className="size-3.5 text-ink-3" /> Change this</button>
    </div>
  )
}
