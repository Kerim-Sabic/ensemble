import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Dialog } from 'radix-ui'
import { Search, X, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/util'
import { Button, inputClass } from '../ui'
import './settings.css'

export interface SettingsPageInfo {
  id: string
  icon: LucideIcon
}

/**
 * The frame of Settings: a left list of sections with a search box on top (a strip of sections above the page
 * in a narrow window), the open page on the right, and the app's own line (version, demo, shortcuts) at the
 * foot of the list. It draws no settings itself. What it holds is chosen by the page that is open, or by the
 * search, which looks across every page.
 *
 * Keys, anywhere in the window: Ctrl+F (Cmd+F) goes to the search box, typing with nothing chosen starts a
 * search, Escape clears a search before it closes the window. In the search box, Enter or the down arrow goes
 * to the first setting found. In the list of sections the arrows open the next section, and the arrow that
 * points at the page goes into it.
 */
export function SettingsShell({ pages, page, onPage, find, onFind, searching, count, scroller, hold, footer, wide, children }: {
  pages: SettingsPageInfo[]
  page: string
  onPage(id: string): void
  find: string
  onFind(v: string): void
  searching: boolean
  /** How many settings the search found. */
  count: number
  scroller: RefObject<HTMLDivElement | null>
  /** Takes the scrolling box when it is drawn, and lets go of it (it also keeps `scroller`). */
  hold(el: HTMLDivElement | null): void
  footer: ReactNode
  /** What is open needs the whole width. */
  wide?: boolean
  children: ReactNode
}) {
  const shell = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const nav = useRef<HTMLElement>(null)
  // How far down the open page was, kept while a search covers it, so clearing the search puts it back.
  const top = useRef(0)
  const live = useRef({ find, onFind })
  live.current = { find, onFind }

  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: searching ? 0 : top.current })
  }, [searching, scroller])
  useLayoutEffect(() => {
    top.current = 0
    scroller.current?.scrollTo({ top: 0 })
  }, [page, scroller])

  const strip = (): boolean => !!nav.current && getComputedStyle(nav.current).flexDirection === 'row'
  const centre = (el: HTMLElement): void => nav.current?.scrollTo({ left: el.offsetLeft - (nav.current.clientWidth - el.offsetWidth) / 2 })
  /** The first control of what the pane shows: where the keyboard goes from the search box or the list. */
  const firstControl = (): HTMLElement | null =>
    [...(scroller.current?.querySelectorAll<HTMLElement>('[data-st-body] :is(button, input, select, textarea, a[href], [tabindex]):not([disabled], [tabindex="-1"])') || [])].find((el) => el.offsetParent !== null) || null

  // The open section stays in view: centred in the strip of a narrow window, brought into view in the list.
  // It is done again when the window is resized, as the layout may change from one to the other. The strip
  // has no scroll bar, so a mouse wheel moves it sideways and a fade marks each side that has more sections.
  useEffect(() => {
    const n = nav.current
    if (!n) return
    const row = (): boolean => getComputedStyle(n).flexDirection === 'row'
    const mark = (): void => {
      const more = row() ? (n.scrollLeft > 2 ? 'l' : '') + (n.scrollLeft + n.clientWidth < n.scrollWidth - 2 ? 'r' : '') : ''
      if (n.dataset.more !== more) n.dataset.more = more
    }
    const show = (): void => {
      const on = n.querySelector<HTMLElement>('[aria-current=page]')
      if (on) {
        if (row()) n.scrollTo({ left: on.offsetLeft - (n.clientWidth - on.offsetWidth) / 2 })
        else on.scrollIntoView({ block: 'nearest' })
      }
      mark()
    }
    const wheel = (e: WheelEvent): void => {
      if (!row() || n.scrollWidth <= n.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      e.preventDefault()
      n.scrollLeft += e.deltaY
    }
    show()
    const watch = new ResizeObserver(show)
    watch.observe(n)
    n.addEventListener('scroll', mark, { passive: true })
    n.addEventListener('wheel', wheel, { passive: false })
    return () => {
      watch.disconnect()
      n.removeEventListener('scroll', mark)
      n.removeEventListener('wheel', wheel)
    }
  }, [page, searching])

  // Keys that belong to the whole window. They are taken before the dialog sees them (it closes on Escape
  // from the document), and only while this window is the one in front: a menu opened from it holds the
  // focus outside it and keeps its own keys.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent): void => {
      const box = shell.current?.closest<HTMLElement>('[role=dialog]')
      const at = e.target instanceof HTMLElement ? e.target : null
      const input = search.current
      if (!box || !at || !input || e.defaultPrevented || e.isComposing) return
      const nowhere = at === box || at === document.body
      if (!nowhere && !box.contains(at)) return
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        e.stopPropagation()
        input.focus()
        input.select()
      } else if (e.key === 'Escape' && live.current.find) {
        // One step back: the search goes first, the window on the next press.
        e.preventDefault()
        e.stopPropagation()
        live.current.onFind('')
        input.focus()
      } else if (nowhere && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Nothing is chosen yet, so what is typed is a search. The letter itself lands in the box.
        input.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const move = (e: KeyboardEvent<HTMLElement>): void => {
    const items = [...(nav.current?.querySelectorAll<HTMLButtonElement>('button') || [])]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    const row = strip()
    // The arrow that points at the page goes into it.
    if (e.key === (row ? 'ArrowDown' : 'ArrowRight')) {
      const first = firstControl()
      if (first) {
        e.preventDefault()
        first.focus()
      }
      return
    }
    const step = e.key === (row ? 'ArrowRight' : 'ArrowDown') ? 1 : e.key === (row ? 'ArrowLeft' : 'ArrowUp') ? -1 : 0
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : step ? (at + step + items.length) % items.length : -1
    if (next < 0) return
    e.preventDefault()
    items[next]?.focus()
    // The page follows the arrows. While a search is showing they only move, so the results are not lost by a slip; Enter opens.
    if (!searching && pages[next]) onPage(pages[next].id)
  }

  const asked = find.trim()
  const words = asked.length > 40 ? `${asked.slice(0, 40)}…` : asked

  return (
    // The outer box is the container the layout answers to; a box cannot answer to its own width.
    <div className="@container/st w-full min-w-0">
    <div ref={shell} className="st relative flex h-[calc(100vh-80px)] w-full min-w-0 flex-col @min-[720px]/st:flex-row">
      <aside className="flex shrink-0 flex-col gap-2.5 border-b border-line bg-surface-2 px-4 pt-3.5 pb-2.5 @min-[720px]/st:min-h-0 @min-[720px]/st:w-[236px] @min-[720px]/st:gap-3 @min-[720px]/st:border-r @min-[720px]/st:border-b-0 @min-[720px]/st:px-3 @min-[720px]/st:pt-5 @min-[720px]/st:pb-3">
        {/* The strip has no room to spare: its search box sits on the top line, beside the close button. */}
        <div className="hidden h-7 items-center px-1 text-[15px] font-semibold tracking-[-0.01em] @min-[720px]/st:flex" aria-hidden>
          Settings
        </div>
        <div className="relative mr-10 @min-[720px]/st:mr-0">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" />
          <input
            ref={search}
            type="search"
            value={find}
            onChange={(e) => onFind(e.target.value)}
            onKeyDown={(e) => {
              if ((e.key !== 'Enter' && e.key !== 'ArrowDown') || !searching || !count) return
              const first = firstControl()
              if (!first) return
              e.preventDefault()
              first.focus()
            }}
            placeholder="Search settings"
            aria-label="Search settings"
            aria-keyshortcuts="Control+F Meta+F"
            className={cn(inputClass, 'st-search h-8 bg-raised pr-8 pl-8 text-[12.5px]')}
          />
          {find && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                onFind('')
                search.current?.focus()
              }}
              className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-active hover:text-ink"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
        <nav
          ref={nav}
          data-st-nav
          aria-label="Settings sections"
          onKeyDown={move}
          // A section reached with the keyboard is centred in the strip. Not with the mouse: it would move from under the pointer.
          onFocus={(e) => {
            if (strip() && e.target !== e.currentTarget && e.target.matches(':focus-visible')) centre(e.target)
          }}
          className="st-nav relative -mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5 @min-[720px]/st:mx-0 @min-[720px]/st:min-h-0 @min-[720px]/st:flex-1 @min-[720px]/st:flex-col @min-[720px]/st:gap-0.5 @min-[720px]/st:overflow-x-hidden @min-[720px]/st:overflow-y-auto @min-[720px]/st:px-0 @min-[720px]/st:pb-0"
        >
          {pages.map((p) => {
            const on = !searching && p.id === page
            return (
              <button
                key={p.id}
                type="button"
                aria-current={on ? 'page' : undefined}
                // One stop in the Tab order; the arrow keys move within the list.
                tabIndex={on || (searching && p.id === page) ? 0 : -1}
                onClick={() => onPage(p.id)}
                className={cn(
                  'st-item flex h-8 shrink-0 items-center gap-2 rounded-full px-3 text-[12.5px] whitespace-nowrap transition-colors @min-[720px]/st:w-full @min-[720px]/st:rounded-[9px] @min-[720px]/st:px-2.5 @min-[720px]/st:text-[13px]',
                  on ? 'bg-active font-medium text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink',
                )}
              >
                <p.icon aria-hidden className={cn('size-[15px] shrink-0', on ? 'text-ink' : 'text-ink-3')} strokeWidth={1.8} />
                <span className="min-w-0 truncate">{p.id}</span>
              </button>
            )
          })}
        </nav>
        <div className="hidden shrink-0 border-t border-line pt-3 @min-[720px]/st:block">{footer}</div>
      </aside>

      <main
        ref={hold}
        data-st-pane
        data-wide={wide || undefined}
        data-searching={searching ? '' : undefined}
        onScroll={(e) => {
          if (!searching) top.current = e.currentTarget.scrollTop
        }}
        className="@container/pane st-pane min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-5 pt-5 pb-7 @min-[720px]/st:px-9 @min-[720px]/st:pt-8 @min-[720px]/st:pb-9"
      >
        {/* Always here, so what the search found is read out as it changes. With nothing found it is the page's heading. */}
        <div role="status" aria-live="polite" className={!searching ? 'sr-only' : count > 0 ? 'text-[12.5px] text-ink-3' : 'text-[20px] leading-tight font-semibold tracking-[-0.02em]'}>
          {!searching ? '' : count > 0 ? `${count} ${count === 1 ? 'setting' : 'settings'} for “${words}”` : `No setting matches “${words}”`}
        </div>
        {searching && count === 0 && (
          <div data-st-none>
            <p className="mt-1.5 text-[12.5px] leading-[1.55] text-ink-3">Try another word for it, or pick a section.</p>
            <Button
              size="sm"
              className="mt-4"
              onClick={() => {
                onFind('')
                search.current?.focus()
              }}
            >
              Clear search
            </Button>
          </div>
        )}
        <div data-st-body className={searching ? 'flex flex-col' : undefined}>{children}</div>
        <div className="mt-8 border-t border-line pt-4 @min-[720px]/st:hidden">{footer}</div>
      </main>

      <Dialog.Close asChild>
        <button
          aria-label="Close"
          className="absolute top-3.5 right-3.5 flex size-8 items-center justify-center rounded-[9px] text-ink-3 transition-colors hover:bg-hover hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none"
        >
          <X className="size-4" />
        </button>
      </Dialog.Close>
    </div>
    </div>
  )
}
