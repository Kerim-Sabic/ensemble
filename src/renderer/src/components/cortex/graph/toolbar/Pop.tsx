// A small popover for the graph's toolbar: a trigger, and a box that opens under it. It closes on a click outside and on Escape
// (focus goes back to the trigger), and while it is open the brain's own keys (slash, P, F, the arrows) are not heard.
// It stays inside the graph, so the graph's dark colours apply (a portal to the page would lose them).
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'

interface TriggerApi {
  open: boolean
  toggle(): void
  close(): void
  /** Give this to the button that opens the box: focus returns to it. */
  ref: RefObject<HTMLButtonElement | null>
}

interface Props {
  /** What the box is called, for screen readers. */
  label: string
  trigger(api: TriggerApi): ReactNode
  children(api: { close(): void }): ReactNode
  width?: number
  /** Which edge of the trigger the box lines up with. */
  align?: 'left' | 'right'
  /** Controlled use: the host opens and closes it. */
  open?: boolean
  onOpenChange?(open: boolean): void
}

export function Pop({ label, trigger, children, width = 288, align = 'right', open: controlled, onOpenChange }: Props) {
  const [own, setOwn] = useState(false)
  const open = controlled ?? own
  const root = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const set = useCallback(
    (v: boolean) => {
      if (controlled === undefined) setOwn(v)
      onOpenChange?.(v)
    },
    [controlled, onOpenChange],
  )

  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent): void => {
      if (!root.current?.contains(e.target as Node)) set(false)
    }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, [open, set])

  const close = useCallback(() => {
    set(false)
    btn.current?.focus()
  }, [set])

  return (
    <div
      ref={root}
      className="cp-pop"
      onKeyDown={(e) => {
        if (!open) return
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
    >
      {trigger({ open, toggle: () => set(!open), close, ref: btn })}
      {open && (
        <div className="cp-popbox" role="dialog" aria-label={label} style={{ width, [align]: 0 }}>
          {children({ close })}
        </div>
      )}
    </div>
  )
}
