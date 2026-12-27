import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { FileText, Folder, Globe, Image, LayoutTemplate, SquareSlash } from 'lucide-react'
import { IMAGE_EXT } from '@shared/tools'
import { cn } from '@/lib/util'
import { Orb } from '../../Orb'
import { COMMAND_ICON } from './bits'
import { placeList, type Asked, type CommandRow, type Thing } from './commands'

export type Popup = (Asked & { kind: 'command'; items: CommandRow[] }) | (Asked & { kind: 'thing'; items: Thing[]; /** The folder's names are still being read. */ reading: boolean })

export const LIST_ID = 'composer-list'
export const optionId = (i: number): string => `${LIST_ID}-${i}`

const ROW = 34
const FOOT = 31
/** Eight rows, the label above them and the line below. */
const WANT = 8 * ROW + 28 + FOOT + 8

function ThingIcon({ t }: { t: Thing }) {
  if (t.kind === 'agent') return <Orb account={t.account} size={15} />
  const cls = 'size-[15px] text-ink-3'
  if (t.kind === 'result') return t.url ? <Globe className={cls} strokeWidth={1.8} /> : <LayoutTemplate className={cls} strokeWidth={1.8} />
  return IMAGE_EXT.test(t.path) ? <Image className={cls} strokeWidth={1.8} /> : t.path.endsWith('/') ? <Folder className={cls} strokeWidth={1.8} /> : <FileText className={cls} strokeWidth={1.8} />
}

/**
 * The "/" and "@" lists. Drawn over the window rather than inside the page, on the side of the box with room for it,
 * so no scrolling page or title bar ever cuts it off. The keys stay with the message box.
 */
export function ComposerPopup({ popup, index, onPick, onHover, box }: { popup: Popup; index: number; onPick(i: number): void; onHover(i: number): void; box: RefObject<HTMLDivElement | null> }) {
  const list = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ style: CSSProperties; side: 'up' | 'down' } | null>(null)
  // The mouse lies where the list opens: only a mouse that moves chooses.
  const moved = useRef(false)

  useLayoutEffect(() => {
    const put = (): void => {
      const r = box.current?.getBoundingClientRect()
      if (!r) return
      const p = placeList({ top: r.top, bottom: r.bottom }, window.innerHeight, WANT)
      const width = Math.min(popup.kind === 'command' ? 480 : 440, r.width - 16)
      const next: CSSProperties = { left: Math.round(r.left + 8), width: Math.round(width), maxHeight: p.max, ...(p.side === 'up' ? { bottom: Math.round(window.innerHeight - r.top + 8) } : { top: Math.round(r.bottom + 8) }) }
      setAt((was) => (was && JSON.stringify(was.style) === JSON.stringify(next) ? was : { style: next, side: p.side }))
    }
    put()
    const seen = new ResizeObserver(put)
    if (box.current) seen.observe(box.current)
    window.addEventListener('resize', put)
    window.addEventListener('scroll', put, true)
    return () => {
      seen.disconnect()
      window.removeEventListener('resize', put)
      window.removeEventListener('scroll', put, true)
    }
  }, [box, popup.kind])

  useEffect(() => {
    list.current?.querySelector(`[data-i="${index}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [index, popup.q])

  const option = (i: number, off?: boolean) => ({
    type: 'button' as const,
    role: 'option',
    id: optionId(i),
    tabIndex: -1,
    'aria-selected': i === index,
    'aria-disabled': off || undefined,
    'data-i': i,
    onMouseDown: (e: MouseEvent) => {
      e.preventDefault()
      onPick(i)
    },
    onMouseMove: () => {
      moved.current = true
      if (i !== index) onHover(i)
    },
    onMouseEnter: () => moved.current && onHover(i),
    className: cn('flex w-full items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13px] text-ink', i === index && 'bg-hover', off && 'cursor-default opacity-45'),
    style: { height: ROW },
  })
  const label = (text: string) => <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-ink-3">{text}</div>

  const chosen = popup.kind === 'command' ? popup.items[index] : undefined
  const foot = popup.kind === 'thing' ? (popup.reading ? 'Reading the names of the files…' : popup.q ? '' : 'Type a few letters to find any file') : chosen?.then ? `Then write ${chosen.then}` : !chosen || chosen.disabled ? '' : chosen.app ? 'Enter does it' : 'Enter writes it in the box'

  const more = popup.kind === 'command' && !popup.q

  return createPortal(
    <div
      className={cn('no-drag fixed z-[45] flex animate-pop flex-col overflow-hidden rounded-[12px] bg-raised shadow-pop', at?.side === 'down' ? 'origin-top' : 'origin-bottom')}
      style={at?.style || { visibility: 'hidden' }}
      data-composer-list={popup.kind}
      data-side={at?.side}
    >
      <div ref={list} role="listbox" id={LIST_ID} aria-label={popup.kind === 'command' ? 'Commands' : 'People, results and files'} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
        {popup.kind === 'thing'
          ? popup.items.map((t, i) => (
              <button key={t.key} {...option(i)}>
                <span className="flex size-4 shrink-0 items-center justify-center"><ThingIcon t={t} /></span>
                <span className="max-w-[65%] shrink-0 truncate">{t.name}</span>
                {/* A folder is known by its end. */}
                <span className="min-w-0 flex-1 truncate text-right text-[12px] text-ink-4" dir={t.kind === 'file' ? 'rtl' : undefined}><bdi>{t.note}</bdi></span>
              </button>
            ))
          : popup.items.map((c, i) => {
              const Icon = (c.app && COMMAND_ICON[c.name]) || SquareSlash
              const was = popup.items[i - 1]
              const head = popup.q ? '' : c.recent ? (i ? '' : 'Used lately') : was?.recent ? 'More' : ''
              return (
                <div key={(c.app ? 'app:' : 'own:') + c.name} role="presentation">
                  {head && label(head)}
                  <button {...option(i, c.disabled)}>
                    <Icon className="size-[15px] shrink-0 text-ink-3" strokeWidth={1.8} />
                    <span className="min-w-0 flex-1 truncate">{c.title}</span>
                    <span className="max-w-[38%] shrink-0 truncate font-mono text-[11.5px] text-ink-4">/{c.name}</span>
                  </button>
                </div>
              )
            })}
      </div>
      {(foot || more) && (
        <p className="flex shrink-0 gap-3 border-t border-line px-3.5 text-[12px] text-ink-3" style={{ lineHeight: `${FOOT - 1}px` }}>
          <span className="min-w-0 flex-1 truncate">{foot}</span>
          {more && <span className="shrink-0">Type to find more</span>}
        </p>
      )}
    </div>,
    document.body,
  )
}
