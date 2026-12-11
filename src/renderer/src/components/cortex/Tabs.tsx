// The tab strip above a note: the tabs of one pane, the one in front marked, a dot on a tab with
// unsaved edits, and a way to add a tab, open the note to the right, or close the split.
// Tabs shrink to a readable width (about ten letters) and no further: past that the strip scrolls
// sideways (the mouse wheel works too), a soft fade shows there is more, and the tab in front is kept in view.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Columns2, Plus, X } from 'lucide-react'
import { cn } from '@/lib/util'
import { IconButton } from '../ui'
import { titleOf, useCortex } from './cortexStore'
import { niceTitle } from './plain'

export const tabTitle = (note: string | null): string => (note ? niceTitle(titleOf(note)) : 'Today')

/** Scrolls the strip just enough to show the whole tab in front. */
function inView(el: HTMLElement): void {
  const tab = el.querySelector<HTMLElement>('[role=tab][aria-selected=true]')
  if (!tab) return
  const a = tab.offsetLeft
  if (a < el.scrollLeft + 8) el.scrollLeft = a - 8
  else if (a + tab.offsetWidth > el.scrollLeft + el.clientWidth - 8) el.scrollLeft = a + tab.offsetWidth - el.clientWidth + 8
}

export function TabStrip({ pane, focused, split, dirty }: { pane: number; focused: boolean; split: boolean; dirty: boolean }) {
  const tabs = useCortex((s) => s.layout.panes[pane]?.tabs)
  const active = useCortex((s) => s.layout.panes[pane]?.active ?? 0)
  const strip = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ left: false, right: false })
  const measure = useCallback(() => {
    const el = strip.current
    if (!el) return
    const left = el.scrollLeft > 1
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setMore((m) => (m.left === left && m.right === right ? m : { left, right }))
  }, [])
  // The tab in front stays in view: after it changes, after a tab opens or closes, and when the pane is resized.
  const count = tabs?.length ?? 0
  const frontId = tabs?.[active]?.id
  useLayoutEffect(() => {
    if (strip.current) inView(strip.current)
    measure()
  }, [frontId, count, measure])
  useEffect(() => {
    const el = strip.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      inView(el)
      measure()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure, !!tabs])
  if (!tabs) return null
  const { selectTab, closeTab, open, closePane } = useCortex.getState()
  const front = tabs[active]
  return (
    <div className={cn('flex h-[36px] shrink-0 items-center gap-1 border-b border-line pr-2 pl-2.5', !focused && split && 'opacity-80')} data-tabstrip={pane}>
      <div
        ref={strip}
        role="tablist"
        aria-label={split ? (pane === 0 ? 'Tabs, left' : 'Tabs, right') : 'Tabs'}
        onScroll={measure}
        onWheel={(e) => {
          // A plain mouse wheel scrolls the strip sideways.
          const el = strip.current
          if (!el || el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
          el.scrollLeft += e.deltaY
        }}
        style={more.left || more.right ? { maskImage: `linear-gradient(to right, ${more.left ? 'transparent, #000 28px' : '#000'}, ${more.right ? '#000 calc(100% - 28px), transparent' : '#000'})` } : undefined}
        className="relative flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((t, i) => {
          const on = i === active
          return (
            <div
              key={t.id}
              role="tab"
              tabIndex={on ? 0 : -1}
              aria-selected={on}
              title={t.note || 'Today'}
              onClick={() => selectTab(pane, i)}
              onAuxClick={(e) => {
                if (e.button !== 1) return
                e.preventDefault()
                e.stopPropagation()
                closeTab(pane, i)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') (e.preventDefault(), selectTab(pane, i))
              }}
              className={cn(
                'group/tab flex h-[26px] max-w-[200px] basis-0 cursor-default items-center gap-1.5 rounded-[8px] pr-1 pl-2.5 text-[12.5px] transition-colors',
                // About ten letters of the title at the least; the tab in front gets more.
                on ? 'min-w-[136px] flex-[3]' : 'min-w-[120px] flex-1',
                on ? (focused || !split ? 'bg-hover font-medium text-ink' : 'bg-hover text-ink-2') : 'text-ink-3 hover:bg-hover hover:text-ink-2',
              )}
            >
              {on && dirty && <span className="size-1.5 shrink-0 rounded-full bg-warn" aria-label="Unsaved changes" />}
              <span className="min-w-0 flex-1 truncate">{tabTitle(t.note)}</span>
              <button
                aria-label={`Close ${tabTitle(t.note)}`}
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation()
                  closeTab(pane, i)
                }}
                className={cn('flex size-[18px] shrink-0 items-center justify-center rounded-[5px] text-ink-3 hover:bg-active hover:text-ink', on ? 'opacity-70' : 'opacity-0 group-hover/tab:opacity-70')}
              >
                <X className="size-3" />
              </button>
            </div>
          )
        })}
      </div>
      <IconButton label="New tab" kbd="Ctrl T" onClick={() => (front?.note ? open(front.note, { where: 'tab', pane }) : undefined)} className={cn(!front?.note && 'pointer-events-none opacity-40')}>
        <Plus className="size-[14px]" />
      </IconButton>
      {split ? (
        <IconButton label="Close this side" onClick={() => closePane(pane)}>
          <X className="size-[14px]" />
        </IconButton>
      ) : (
        <IconButton label="Open to the right" kbd="Ctrl \" onClick={() => (front?.note ? open(front.note, { where: 'right' }) : undefined)} className={cn(!front?.note && 'pointer-events-none opacity-40')}>
          <Columns2 className="size-[14px]" />
        </IconButton>
      )}
    </div>
  )
}
