// Point at a line, a sentence or a row, and one quiet line says which request it is from (src/main/why).
import { useCallback, useEffect, useRef, useState } from 'react'
import { type WhyPlace, whyWords } from '@shared/why'
import { api, cn } from '@/lib/util'

/** Resting on it, not passing over it. */
const REST_MS = 140

export interface Pointing {
  /** What is said now, and of which place. */
  said: { key: string; words: string } | null
  at(key: string, place: WhyPlace): void
  away(): void
}

/** `file`: as the chat's folder names it. Without one, nothing is asked. */
export function useWhy(chatId: string | undefined, file: string | undefined): Pointing {
  const [said, setSaid] = useState<Pointing['said']>(null)
  const known = useRef(new Map<string, string>())
  const now = useRef('')
  const timer = useRef(0)
  useEffect(() => { known.current.clear(); now.current = ''; setSaid(null); return () => { now.current = ''; window.clearTimeout(timer.current) } }, [chatId, file])
  const at = useCallback((key: string, place: WhyPlace) => {
    if (!chatId || !file || now.current === key) return
    now.current = key
    window.clearTimeout(timer.current)
    const had = known.current.get(key)
    if (had) return setSaid({ key, words: had })
    timer.current = window.setTimeout(() => void api.whyLine(chatId, file, place).catch(() => null).then((a) => {
      const words = whyWords(a)
      known.current.set(key, words)
      if (now.current === key) setSaid({ key, words })
    }), REST_MS)
  }, [chatId, file])
  const away = useCallback(() => { now.current = ''; window.clearTimeout(timer.current); setSaid(null) }, [])
  return { said, at, away }
}

/** The line about these words of a page, and '' when it is not known: there it would only be in the way. */
export function useWhyKnown(chatId: string, file: string | undefined, text: string | undefined): string {
  const [words, setWords] = useState('')
  useEffect(() => {
    let live = true
    setWords('')
    if (file && text && text.trim().length > 2) void api.whyLine(chatId, file, { text }).then((a) => { if (live && a) setWords(whyWords(a)) }, () => undefined)
    return () => { live = false }
  }, [chatId, file, text])
  return words
}

/** At the foot of what is read. It has its place from the start, so nothing moves when it speaks. */
export function WhyBar({ said, hint, className }: { said: Pointing['said']; hint: string; className?: string }) {
  return (
    <div role="status" data-why className={cn('sticky bottom-0 left-0 z-10 flex h-8 w-full items-center border-t border-line bg-surface px-4 text-[12px]', said ? 'text-ink-2' : 'text-ink-3', className)}>
      <span className="truncate" title={said?.words}>{said?.words || hint}</span>
    </div>
  )
}

/** The sentence under the pointer in something that is read, or the whole of a short one. */
export function sentenceAt(root: HTMLElement, e: { clientX: number; clientY: number; target: EventTarget }): { el: HTMLElement; text: string } | null {
  const el = (e.target as HTMLElement).closest<HTMLElement>('p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, pre')
  if (!el || !root.contains(el)) return null
  const all = el.innerText
  const spot = document.caretRangeFromPoint(e.clientX, e.clientY)
  if (!spot || !el.contains(spot.startContainer)) return { el, text: el.closest('tr')?.innerText || all }
  const before = document.createRange()
  before.selectNodeContents(el)
  before.setEnd(spot.startContainer, spot.startOffset)
  const text = el.textContent || ''
  const i = before.toString().length
  const stop = el.tagName === 'PRE' ? /\n/g : /[.!?…]["”')\]]*\s+/g
  let from = 0
  let to = text.length
  for (const m of text.matchAll(stop)) { const end = m.index + m[0].length; if (end <= i) from = end; else { to = end; break } }
  return { el, text: text.slice(from, to).trim() }
}
