// The tray at the bottom of the stage while there are pins: every change in a line, and the one button that sends
// them. After sending it says so, and ticks them off when a newer version is on show.
import { useState } from 'react'
import { ArrowUp, Check, ChevronDown, Clock, Pencil, X } from 'lucide-react'
import { cn } from '@/lib/util'
import { Kbd, Spinner, Tip } from '../ui'
import { changes, kindOf, pinLine, wordsOf, type Pin } from './logic'

export function Tray({
  pins, width, lead, busy, sending, active, onJump, onEdit, onRemove, onSend, onClear,
}: {
  pins: Pin[]
  /** Of the stage. */
  width: number
  /** Who the changes go to. */
  lead: string
  /** The team is at work: the changes reach the work under way. */
  busy: boolean
  sending: boolean
  /** Pins whose bubble is open. */
  active: string[]
  onJump(id: string): void
  onEdit(id: string): void
  onRemove(id: string): void
  onSend(): void
  onClear(): void
}) {
  const [open, setOpen] = useState(false)
  const drafts = pins.filter((p) => p.state === 'draft')
  const sent = pins.filter((p) => p.state === 'sent')
  const done = pins.filter((p) => p.state === 'done')
  if (!pins.length) return null
  const narrow = width < 480
  const list = drafts.length ? drafts : sent.length ? sent : done
  return (
    <div
      data-rv-tray
      className="rv-tray pointer-events-auto absolute bottom-3 left-1/2 z-20 -translate-x-1/2 flex max-h-[min(60%,420px)] flex-col overflow-hidden rounded-[14px] bg-raised shadow-pop"
      style={{ width: Math.min(520, width - 24) }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {open && (
        <ul className="min-h-0 flex-1 overflow-y-auto p-1" aria-label="Changes">
          {list.map((p) => (
            <li key={p.id} className={cn('group/t flex min-h-9 items-center gap-2.5 rounded-[9px] pr-1 pl-2', active.includes(p.id) ? 'bg-hover' : 'hover:bg-hover')}>
              <button onClick={() => onJump(p.id)} className="rv-focus flex min-w-0 flex-1 items-center gap-2.5 rounded-[7px] py-1.5 text-left" aria-label={`Change ${p.n}: go to it`}>
                <Dot pin={p} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] text-ink">{pinLine(p)}</span>
                  <span className="block truncate text-[11.5px] text-ink-3">
                    {kindOf(p)}
                    {wordsOf(p.at) && ` “${wordsOf(p.at, 30)}”`}
                    {!p.box && ' · no longer on the page'}
                  </span>
                </span>
              </button>
              {p.state === 'draft' && (
                <>
                  <Tip label="Edit" side="top">
                    <button aria-label={`Edit change ${p.n}`} onClick={() => onEdit(p.id)} className="rv-focus grid size-6 shrink-0 place-items-center rounded-[7px] text-ink-3 hover:bg-active hover:text-ink">
                      <Pencil className="size-3.5" />
                    </button>
                  </Tip>
                  <Tip label="Remove" side="top">
                    <button aria-label={`Remove change ${p.n}`} onClick={() => onRemove(p.id)} className="rv-focus grid size-6 shrink-0 place-items-center rounded-[7px] text-ink-3 hover:bg-active hover:text-bad">
                      <X className="size-3.5" />
                    </button>
                  </Tip>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className={cn('flex h-11 shrink-0 items-center gap-2 pr-1.5 pl-1.5', open && 'border-t border-line')}>
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="rv-focus flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[9px] px-2 text-left hover:bg-hover"
        >
          {drafts.length ? (
            <span className="flex shrink-0 -space-x-1">
              {drafts.slice(0, 3).map((p) => <Dot key={p.id} pin={p} ring />)}
            </span>
          ) : sent.length ? <Clock className="size-4 shrink-0 text-ink-3" /> : <Check className="size-4 shrink-0 text-ok" strokeWidth={2.4} />}
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink" role="status">
            {drafts.length ? changes(drafts.length) : sent.length ? `Sent to ${lead}` : `${changes(done.length)} done`}
            {!drafts.length && !narrow && <span className="ml-1.5 font-normal text-ink-3">{sent.length ? `· ${changes(sent.length)}, ticked off when a newer version is here` : '· in the version on show'}</span>}
          </span>
          <ChevronDown className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-150', open && 'rotate-180')} />
        </button>
        {drafts.length > 0 ? (
          <Tip label={busy ? `Reaches ${lead}'s work under way` : `Sends to ${lead}`} kbd="Ctrl Enter" side="top">
            <button
              onClick={onSend}
              disabled={sending}
              data-rv-send
              className="rv-focus flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] bg-ink pr-3 pl-2.5 text-[13px] font-medium text-inverse hover:opacity-90 disabled:opacity-50"
            >
              {sending ? <Spinner className="text-inverse" /> : <ArrowUp className="size-3.5" strokeWidth={2.4} />}
              {narrow ? 'Send' : `Send ${changes(drafts.length)}`}
              {!narrow && <Kbd className="ml-0.5 border-white/20 bg-white/10 text-inverse/70">Ctrl ⏎</Kbd>}
            </button>
          </Tip>
        ) : (
          <button onClick={onClear} className="rv-focus h-8 shrink-0 rounded-[9px] px-2.5 text-[12.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink">
            Clear
          </button>
        )}
      </div>
    </div>
  )
}

function Dot({ pin, ring }: { pin: Pin; ring?: boolean }) {
  return (
    <span
      className={cn('grid size-[18px] shrink-0 place-items-center rounded-full text-[10.5px] font-bold text-white tabular', ring && 'shadow-[0_0_0_1.5px_var(--raised)]')}
      style={{ background: pin.state === 'done' ? 'var(--ok)' : pin.state === 'sent' ? '#5b6170' : 'var(--rv-mark)' }}
    >
      {pin.state === 'done' ? <Check className="size-2.5" strokeWidth={3.5} /> : pin.n}
    </span>
  )
}
