// A note is compared as it is drawn: both versions are laid out out of sight, at the width they are read at.
import { createRoot } from 'react-dom/client'
import { compare } from '@shared/differ/compare'
import { snap } from '@shared/differ/snap'
import type { Thing } from '@shared/differ/things'
import { Markdown } from '../Markdown'

export const NOTE = 'selectable mx-auto max-w-[720px] px-7 py-7 [overflow-wrap:anywhere]'

export async function compareNotes(texts: { then: string; now: string }, width: number): Promise<Thing[]> {
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.inert = true
  box.style.cssText = `position:fixed;left:-40000px;top:0;width:${Math.round(width)}px;contain:layout style`
  document.body.append(box)
  const root = createRoot(box)
  try {
    root.render(<><article className={NOTE}><Markdown text={texts.then} /></article><article className={NOTE}><Markdown text={texts.now} /></article></>)
    // Drawn, and the colours of code with it.
    await new Promise((r) => setTimeout(r, 60))
    await new Promise((r) => requestAnimationFrame(() => r(0)))
    const [a, b] = await Promise.all([...box.children].slice(0, 2).map((e) => snap(e)))
    return a && b ? compare(a, b) : []
  } finally {
    root.unmount()
    box.remove()
  }
}
