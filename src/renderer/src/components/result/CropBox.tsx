// The part of a picture that stays, drawn on the picture itself: the rest is dimmed. Dragged at its edges and corners,
// moved as a whole, or with the arrow keys (Shift makes it larger or smaller).
import { useRef } from 'react'
import type { Box } from '@shared/preview'
import { dragCrop, type Grip } from './logic'

const GRIPS: { grip: Exclude<Grip, 'move'>; at: string; cursor: string }[] = [
  { grip: 'nw', at: 'top-0 left-0', cursor: 'nwse-resize' }, { grip: 'n', at: 'top-0 left-1/2', cursor: 'ns-resize' }, { grip: 'ne', at: 'top-0 left-full', cursor: 'nesw-resize' },
  { grip: 'w', at: 'top-1/2 left-0', cursor: 'ew-resize' }, { grip: 'e', at: 'top-1/2 left-full', cursor: 'ew-resize' },
  { grip: 'sw', at: 'top-full left-0', cursor: 'nesw-resize' }, { grip: 's', at: 'top-full left-1/2', cursor: 'ns-resize' }, { grip: 'se', at: 'top-full left-full', cursor: 'nwse-resize' },
]

export function CropBox({ box, within, value, onChange, onDone }: {
  /** Where the picture is, in the stage, and the part of the stage the page is in. */
  box: Box
  within: Box
  /** In percent of the picture. */
  value: Box
  onChange(c: Box): void
  onDone(): void
}) {
  const from = useRef<{ x: number; y: number; grip: Grip; c: Box } | null>(null)
  const start = (grip: Grip) => (e: React.PointerEvent): void => {
    if (e.button !== 0) return
    e.stopPropagation()
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* a pointer that is already gone */ }
    from.current = { x: e.clientX, y: e.clientY, grip, c: value }
  }
  const move = (e: React.PointerEvent): void => {
    const d = from.current
    if (d) onChange(dragCrop(d.c, d.grip, ((e.clientX - d.x) / box.w) * 100, ((e.clientY - d.y) / box.h) * 100))
  }
  const end = (): void => { from.current = null }
  return (
    <div className="pointer-events-none absolute overflow-hidden" style={{ left: within.x, top: within.y, width: within.w, height: within.h }} data-rv-crop>
      <div className="pointer-events-auto absolute overflow-hidden" style={{ left: box.x - within.x, top: box.y - within.y, width: box.w, height: box.h }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={onDone}>
        <div
          role="group"
          tabIndex={0}
          aria-label={`The part that stays: ${Math.round(value.w)}% of the width and ${Math.round(value.h)}% of the height. Arrow keys move it, Shift and arrow keys size it, Enter is done.`}
          className="rv-crop absolute cursor-move touch-none outline-none"
          style={{ left: `${value.x}%`, top: `${value.y}%`, width: `${value.w}%`, height: `${value.h}%` }}
          onPointerDown={start('move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); return onDone() }
            const dx = e.key === 'ArrowRight' ? 2 : e.key === 'ArrowLeft' ? -2 : 0
            const dy = e.key === 'ArrowDown' ? 2 : e.key === 'ArrowUp' ? -2 : 0
            if (!dx && !dy) return
            e.preventDefault()
            e.stopPropagation()
            onChange(dragCrop(value, e.shiftKey ? 'se' : 'move', dx, dy))
          }}
        >
          {GRIPS.map((g) => (
            <span key={g.grip} className={`absolute grid size-6 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center ${g.at}`} style={{ cursor: g.cursor }} onPointerDown={start(g.grip)} onPointerMove={(e) => { e.stopPropagation(); move(e) }} onPointerUp={end} onPointerCancel={end}>
              <span className="size-2.5 rounded-[3px] bg-white shadow-[0_0_0_1.5px_var(--rv-mark)]" />
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
