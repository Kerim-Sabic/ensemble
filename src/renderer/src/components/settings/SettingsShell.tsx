import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Dialog } from 'radix-ui'
import { Search, X, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/util'
import { inputClass } from '../ui'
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
 */
export function SettingsShell({ pages, page, onPage, find, onFind, searching, count, scroller, footer, children }: {
  pages: SettingsPageInfo[]
  page: string
  onPage(id: string): void
  find: string
  onFind(v: string): void
  searching: boolean
  /** How many settings the search left on the page. */
  count: number
  scroller: RefObject<HTMLDivElement | null>
  footer: ReactNode
  children: ReactNode
}) {
  const search = useRef<HTMLInputElement>(null)
  const nav = useRef<HTMLElement>(null)

  // The open section stays in view: centred in the strip of a narrow window, brought into view in the list.
  // It is done again when the window is resized, as the layout may change from one to the other.
  useEffect(() => {
    const n = nav.current
    if (!n) return
    const show = (): void => {
      const on = n.querySelector<HTMLElement>('[aria-current=page]')
      if (!on) return
      if (getComputedStyle(n).flexDirection === 'row') n.scrollTo({ left: on.offsetLeft - (n.clientWidth - on.offsetWidth) / 2 })
      else on.scrollIntoView({ block: 'nearest' })
    }
    show()
    const watch = new ResizeObserver(show)
    watch.observe(n)
    return () => watch.disconnect()
  }, [page, searching])

  const move = (e: KeyboardEvent<HTMLElement>): void => {
    const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End']
    if (!keys.includes(e.key)) return
    const items = [...(nav.current?.querySelectorAll<HTMLButtonElement>('button') || [])]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    e.preventDefault()
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }

  return (
    // The outer box is the container the layout answers to; a box cannot answer to its own width.
    <div className="@container/st w-full min-w-0">
    <div
      className="st relative flex h-[min(680px,86vh)] w-full min-w-0 flex-col @min-[720px]/st:flex-row"
      onKeyDown={(e) => {
        // Ctrl+F (Cmd+F) goes to the search box, as in any preferences window.
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
          e.preventDefault()
          search.current?.focus()
          search.current?.select()
        }
      }}
    >
      <aside className="flex shrink-0 flex-col gap-2.5 border-b border-line bg-surface-2 px-4 pt-3.5 pb-2.5 @min-[720px]/st:min-h-0 @min-[720px]/st:w-[236px] @min-[720px]/st:gap-3 @min-[720px]/st:border-r @min-[720px]/st:border-b-0 @min-[720px]/st:px-3 @min-[720px]/st:pt-5 @min-[720px]/st:pb-3">
        <div className="flex h-7 items-center px-1 text-[15px] font-semibold tracking-[-0.01em]" aria-hidden>
          Settings
        </div>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" />
          <input
            ref={search}
            type="search"
            value={find}
            onChange={(e) => onFind(e.target.value)}
            placeholder="Search settings"
            aria-label="Search settings"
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
        ref={scroller}
        data-st-pane
        data-searching={searching ? '' : undefined}
        className="@container/pane st-pane min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-5 pt-5 pb-7 @min-[720px]/st:px-9 @min-[720px]/st:pt-8 @min-[720px]/st:pb-9"
      >
        {searching && (
          <div className="mb-4 text-[12.5px] text-ink-3" role="status" aria-live="polite">
            {count > 0 ? `${count} ${count === 1 ? 'setting' : 'settings'} for “${find.trim()}”` : `No setting matches “${find.trim()}”.`}
          </div>
        )}
        {children}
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
