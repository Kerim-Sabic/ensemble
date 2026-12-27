import { useEffect, useState } from 'react'
import { create } from 'zustand'
import type { CortexNote } from '@shared/cortex-types'
import { api } from '@/lib/util'
import { niceTitle, plainLine } from './plain'
import { splitFrontmatter, splitTarget } from './readerText'
import { useCortex } from './cortexStore'

interface PeekState {
  target: string | null
  x: number
  y: number
  show(target: string, el: HTMLElement): void
  hide(): void
  keep(): void
}
let timer: ReturnType<typeof setTimeout> | null = null
export const usePeek = create<PeekState>((set) => ({
  target: null,
  x: 0,
  y: 0,
  show: (target, el) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      const r = el.getBoundingClientRect()
      set({ target, x: Math.min(r.left, window.innerWidth - 340), y: r.bottom + 6 })
    }, 380)
  },
  hide: () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => set({ target: null }), 160)
  },
  keep: () => {
    if (timer) clearTimeout(timer)
  },
}))

const cache = new Map<string, CortexNote | null>()

/** The card that shows a note when the pointer rests on a link to it. */
export function PeekCard() {
  const { target, x, y } = usePeek()
  const [note, setNote] = useState<CortexNote | null | undefined>(undefined)
  // The card belongs to the link under the pointer: opening another note (or a tab, or a dialog) closes it.
  const shown = useCortex((s) => `${s.note}|${s.tab}|${!!s.switcher}|${s.searchOpen}`)
  useEffect(() => usePeek.setState({ target: null }), [shown])
  useEffect(() => {
    if (!target) return
    let live = true
    if (cache.has(target)) {
      setNote(cache.get(target))
      return
    }
    setNote(undefined)
    // Exactly the note the link names, as a click would open it: never the nearest search hit.
    const name = splitTarget(target).name
    void (name ? api.cortexRead(name) : Promise.resolve(null)).then((n) => {
      cache.set(target, n)
      if (live) setNote(n)
    }, () => live && setNote(null))
    return () => {
      live = false
    }
  }, [target])
  if (!target || !splitTarget(target).name) return null
  // The first paragraph of prose: tables, rules, code and headings make a poor preview.
  const text = note ? plainLine(splitFrontmatter(note.content).body.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p.length > 40 && !/^(\||#|```|~~~|---|- \[|>\s*\[!)/.test(p)) || '') : ''
  return (
    <div onMouseEnter={() => usePeek.getState().keep()} onMouseLeave={() => usePeek.getState().hide()} className="no-drag fixed z-[70] w-[320px] animate-pop rounded-[12px] bg-raised p-3 shadow-pop" style={{ left: x, top: y }}>
      {note === undefined ? (
        <div className="h-16 animate-pulse-soft rounded-[8px] bg-surface-2" />
      ) : note === null ? (
        <div className="text-[12.5px] leading-snug text-ink-3">There is no note called <b className="font-medium text-ink-2">{splitTarget(target).name.split('/').pop()}</b> yet. Click the link to make it.</div>
      ) : (
        <>
          <div className="truncate text-[13px] font-semibold">{niceTitle(note.title)}</div>
          <div className="truncate text-[11px] text-ink-3">{note.folder.replace(/\//g, ' › ') || 'Top folder'}</div>
          {text && <p className="mt-1.5 line-clamp-4 text-[12px] leading-snug text-ink-2">{text}</p>}
          <div className="mt-2 flex items-center gap-1.5 text-[11.5px] text-ink-3">
            <span className="tabular">{note.links.length} {note.links.length === 1 ? 'link' : 'links'}</span>
            <span className="text-ink-4">·</span>
            <span className="tabular">{note.backlinks.length} {note.backlinks.length === 1 ? 'backlink' : 'backlinks'}</span>
            {note.props.find(([k]) => k === 'updated') && (
              <>
                <span className="text-ink-4">·</span>
                <span>updated {note.props.find(([k]) => k === 'updated')![1]}</span>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
