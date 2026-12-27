// The strip under the page while something is pointed at: how to point, then every change in a line and the one button
// that sends them. After sending it says who has them, and what became of them when a newer version is on show. It has
// a place of its own under the page, so it never lies over what is pointed at.
import { useState } from 'react'
import { ArrowUp, Check, ChevronUp, Clock, Pencil, X } from 'lucide-react'
import { cn } from '@/lib/util'
import { Kbd, Spinner, Tip } from '../ui'
import { changes, kindOf, noteOf, pinLine, tailOf, wordsOf, type Pin } from './logic'
import { Speak, type Speaking } from './Speak'

export function Tray({
  pins, width, height, most, style, tiny, lead, busy, sending, speaking, pointing, active, onJump, onEdit, onRemove, onSend, onStop, onClear,
}: {
  pins: Pin[]
  /** Of the stage. */
  width: number
  height: number
  /** How far the list may reach up over the page. */
  most: number
  style: React.CSSProperties
  tiny: boolean
  /** Who the changes go to. */
  lead: string
  /** The team is at work: the changes reach the work under way. */
  busy: boolean
  sending: boolean
  speaking: Speaking
  pointing: boolean
  /** Pins whose bubble is open. */
  active: string[]
  onJump(id: string): void
  onEdit(id: string): void
  onRemove(id: string): void
  onSend(): void
  /** Pointing is over. */
  onStop(): void
  onClear(): void
}) {
  const [open, setOpen] = useState(false)
  const drafts = pins.filter((p) => p.state === 'draft')
  const sent = pins.filter((p) => p.state === 'sent')
  const done = pins.filter((p) => p.state === 'done')
  const narrow = width < 480
  const list = drafts.length ? drafts : [...sent, ...done]
  const seen = done.filter((p) => p.changed?.length).length
  const { mic, first } = speaking.state
  const listens = mic !== 'off'
  // What was said before anything was pointed at is read here until it has its place.
  const waits = first ? (
    <span className="flex min-w-0 flex-1 items-center gap-1" data-rv-first>
      <span className="min-w-0 truncate"><span className="font-medium text-ink">“{tailOf(first, narrow ? 30 : 60)}”</span>{!narrow && <span className="text-ink-3"> Click what it is about</span>}</span>
      <Tip label="Not this" side="top">
        <button aria-label="Take these words away" onClick={() => speaking.talk.forgetFirst()} className="rv-focus grid size-6 shrink-0 place-items-center rounded-[7px] text-ink-3 hover:bg-hover hover:text-ink"><X className="size-3.5" /></button>
      </Tip>
    </span>
  ) : null
  if (!pins.length)
    return (
      <div className="rv-dock pointer-events-auto absolute inset-x-0 z-20 flex items-center gap-2 border-t border-line bg-surface pr-2 pl-4 text-[12.5px] text-ink-2" style={style} data-rv-hint>
        {waits || (
          <span className="min-w-0 flex-1 truncate">
            <span className="font-medium text-ink">{listens ? 'Point at it and say what should change' : 'Click what should change'}</span>
            {!tiny && !listens && <span className="text-ink-3">, or drag for an area</span>}
          </span>
        )}
        {width > 720 && !listens && !first && <span className="flex shrink-0 items-center gap-1 text-[12px] text-ink-3"><Kbd>↑</Kbd><Kbd>↓</Kbd> what it sits in</span>}
        <Speak is={speaking} narrow={narrow} pointing={pointing} />
        {!listens && <button onClick={onStop} className="rv-focus flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2 text-[12.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink">{narrow ? 'Stop' : 'Stop pointing'} {!narrow && <Kbd>Esc</Kbd>}</button>}
      </div>
    )
  return (
    <div data-rv-tray className="rv-dock pointer-events-auto absolute inset-x-0 z-20 border-t border-line bg-surface" style={style} onPointerDown={(e) => e.stopPropagation()}>
      {open && (
        <ul className="rv-tray absolute inset-x-2 overflow-y-auto rounded-[12px] bg-raised p-1 shadow-pop" style={{ bottom: height + 6, maxHeight: Math.min(320, most - 16) }} aria-label="Changes">
          {list.map((p) => (
            <li key={p.id} className={cn('flex min-h-9 items-center gap-2.5 rounded-[9px] pr-1 pl-2', active.includes(p.id) ? 'bg-hover' : 'hover:bg-hover')}>
              <button onClick={() => onJump(p.id)} className="rv-focus flex min-w-0 flex-1 items-center gap-2.5 rounded-[7px] py-1.5 text-left" aria-label={`Change ${p.n}: go to it`}>
                <Dot pin={p} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] text-ink">{pinLine(p)}</span>
                  <span className="block truncate text-[11.5px] text-ink-3">
                    {kindOf(p)}
                    {wordsOf(p.at) && ` “${wordsOf(p.at, 30)}”`}
                    {p.state === 'done' ? ` · ${noteOf(p)}` : !p.box && ' · no longer on the page'}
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
      <div className="flex h-full items-center gap-1.5 px-1.5">
        {waits ? <span className="flex min-w-0 flex-1 px-2 text-[12.5px]">{waits}</span> : <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="rv-focus flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[9px] px-2 text-left hover:bg-hover">
          {drafts.length ? (
            <span className="flex shrink-0 -space-x-1">
              {drafts.slice(0, 3).map((p) => <Dot key={p.id} pin={p} ring />)}
            </span>
          ) : sent.length ? <Clock className="size-4 shrink-0 text-ink-3" /> : <Check className={cn('size-4 shrink-0', seen ? 'text-ok' : 'text-ink-3')} strokeWidth={2.4} />}
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink" role="status">
            {drafts.length ? changes(drafts.length) : sent.length ? `${changes(sent.length)} asked for` : done.some((p) => !p.changed) ? 'A newer version is here' : seen === done.length ? (seen === 1 ? 'Your change is here' : `All ${seen} changes are here`) : seen ? `${seen} of ${changes(done.length)} here` : 'No change found at these spots'}
            {!drafts.length && !narrow && sent.length > 0 && <span className="ml-1.5 font-normal text-ink-3">{lead} has {sent.length > 1 ? 'them' : 'it'}</span>}
          </span>
          <ChevronUp className={cn('size-3.5 shrink-0 text-ink-3 transition-transform duration-150', open && 'rotate-180')} />
        </button>}
        {(pointing || drafts.length > 0) && <Speak is={speaking} narrow={narrow} pointing={pointing} />}
        {drafts.length > 0 ? (
          <Tip label={busy ? `Reaches ${lead}'s work under way` : `Sends to ${lead}`} kbd="Ctrl Enter" side="top">
            <button onClick={onSend} disabled={sending} data-rv-send className="rv-focus flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] bg-ink pr-3 pl-2.5 text-[13px] font-medium text-inverse hover:opacity-90 disabled:opacity-50">
              {sending ? <Spinner className="text-inverse" /> : <ArrowUp className="size-3.5" strokeWidth={2.4} />}
              {narrow ? 'Send' : `Send ${changes(drafts.length)}`}
            </button>
          </Tip>
        ) : (
          <button onClick={onClear} className="rv-focus h-8 shrink-0 rounded-[9px] px-2.5 text-[12.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink">{sent.length ? 'Hide' : 'Close'}</button>
        )}
      </div>
    </div>
  )
}

function Dot({ pin, ring }: { pin: Pin; ring?: boolean }) {
  return (
    <span
      className={cn('grid size-[18px] shrink-0 place-items-center rounded-full text-[10.5px] font-bold text-white tabular', ring && 'shadow-[0_0_0_1.5px_var(--surface)]')}
      style={{ background: pin.state === 'done' && pin.changed?.length ? 'var(--ok)' : pin.state !== 'draft' ? '#5b6170' : 'var(--rv-mark)' }}
    >
      {pin.state === 'done' && pin.changed?.length ? <Check className="size-2.5" strokeWidth={3.5} /> : pin.n}
    </span>
  )
}
