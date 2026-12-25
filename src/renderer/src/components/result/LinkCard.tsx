// A link to another website, pressed in the page on show. The page says where it leads, and a page can say anything:
// so the whole address is shown first, and the person's browser opens only when they say so here.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '@/lib/util'
import { Button } from '../ui'
import { placeBubble, type Area, type LinkParts } from './logic'

const WIDTH = 320
/** A second press meant for the page never lands on Open. One card right after another has to be read as well. */
const ARM = 500
const ARM_AGAIN = 1_100
let lastSeen = -1e9

export function LinkCard({ to, at, stage, keepBottom, onClose }: { to: LinkParts; at: { x: number; y: number }; stage: Area; keepBottom: number; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(132)
  const [armed, setArmed] = useState(false)
  useLayoutEffect(() => {
    if (box.current) setH(box.current.offsetHeight)
  }, [to.url, stage.w])
  useEffect(() => {
    // Read out as soon as it is there, and Enter does nothing until a button is chosen.
    box.current?.focus({ preventScroll: true })
    const t = setTimeout(() => setArmed(true), performance.now() - lastSeen < 1_500 ? ARM_AGAIN : ARM)
    return () => { clearTimeout(t); lastSeen = performance.now() }
  }, [])
  const w = Math.min(WIDTH, stage.w - 16)
  const spot = placeBubble({ x: at.x, y: at.y, w: 0, h: 0 }, { w, h }, stage, { top: 8, bottom: keepBottom }, 14)
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={`Open ${to.host} in your browser?`}
      tabIndex={-1}
      data-rv-link={to.host}
      className="rv-bubble no-drag pointer-events-auto absolute z-30 rounded-[14px] bg-raised p-3 text-[13px] text-ink shadow-pop outline-none"
      style={{ left: spot.x, top: spot.y, width: w }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }}
    >
      <p className="font-semibold">Open this in your browser?</p>
      <p tabIndex={to.long ? 0 : undefined} aria-label={to.long ? 'The whole address' : undefined} className="selectable rv-focus mt-2 max-h-[92px] overflow-y-auto rounded-[8px] bg-surface-2 px-2.5 py-2 text-[12.5px] leading-[1.45] [overflow-wrap:anywhere] text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
        {to.scheme}<b className="font-semibold text-ink">{to.host}</b>{to.rest}
      </p>
      {to.long && <p className="mt-2 text-[12px] leading-[1.45] text-ink-2">This is a long address. It can carry text from the page with it.</p>}
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onClose}>Not now</Button>
        <Button size="sm" variant="primary" disabled={!armed} className="disabled:opacity-70" data-rv-link-open onClick={() => { onClose(); void api.openExternal(to.url) }}>Open</Button>
      </div>
    </div>
  )
}
