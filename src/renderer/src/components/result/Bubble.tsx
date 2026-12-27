// The small bubble at a pin: what should change, in words, and a few controls that change the page at once so the
// person sees it before asking for it. It holds no state of its own: every keystroke goes to the pins it is about.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftRight, Check, Crop, Minus, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react'
import type { Box } from '@shared/preview'
import { cn } from '@/lib/util'
import { Light } from '../chat/composer/VoiceCard'
import { Kbd, Spinner, Tip } from '../ui'
import { cropped, empty, isLight, kindOf, offers, parseColor, placeBubble, resized, said, shortValue, step, toHex, wordsOf, type Area, type Pin, type Quick } from './logic'
import { VoiceLevel, type Speaking } from './Speak'
import { SwapPanel, type Swap } from './SwapPanel'
import { useWhyKnown } from '../why/Why'

const WIDTH = 304
/** Always there beside the page's own colours: a grey page would else offer only greys. */
const BASIC = ['#dc2626', '#16a34a', '#2563eb', '#f59e0b', '#ffffff', '#111111']

export function Bubble({
  chatId, file, pins, cropping, anchor, stage, keepBottom, colors, speaking, onChange, onCrop, onKeep, onSend, onRemove, onClose,
}: {
  chatId: string
  /** The page's own file, when it is one. */
  file?: string
  /** The pins it is about: one, or several picked with Shift. */
  pins: Pin[]
  /** The part of the picture that stays is being drawn. */
  cropping: boolean
  /** Where they are, in the stage. */
  anchor: Box
  stage: Area
  keepBottom: number
  /** The page's own colours. */
  colors: string[]
  speaking: Speaking
  onChange(patch: { text?: string; tried?: Record<string, string | null>; words?: string; swap?: Swap | null; crop?: Box | null }): void
  onCrop(): void
  onKeep(): void
  onSend(): void
  onRemove(): void
  onClose(): void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [h, setH] = useState(236)
  const [picked, setTarget] = useState<'color' | 'background-color' | null>(null)
  const [swapping, setSwapping] = useState(false)
  const first = pins[0]
  const at = first.at
  const hears = speaking.state.mic === 'on' && speaking.state.to.includes(first.id)
  // Somebody who talks needs room for the page, not for controls: those are one press away.
  const [small, setSmall] = useState(speaking.state.mic !== 'off')
  const w = Math.min(WIDTH, stage.w - 16)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = (): void => setH((was) => (Math.abs(was - el.offsetHeight) > 1 ? el.offsetHeight : was))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const text = pins.length === 1 && !first.area ? at?.text : undefined
  const from = useWhyKnown(chatId, file, text)
  const spot = placeBubble(anchor, { w, h }, stage, { top: 8, bottom: keepBottom })
  const many = pins.length > 1
  const element = !!at && !first.area
  const can = offers(element ? at : null)
  const colour = can.text || can.fill
  const target = can.text && can.fill ? picked ?? (at?.name === 'button' ? 'background-color' : 'color') : can.fill ? 'background-color' : 'color'
  const now = (prop: string): string | undefined => first.tried[prop] ?? at?.styles[prop]
  const changed = (prop: string): boolean => first.tried[prop] !== undefined && first.tried[prop] !== at?.styles[prop]
  const nudge = (prop: Quick, dir: 1 | -1): void => {
    const to = step(prop, now(prop), dir)
    onChange({ tried: { [prop]: to === at?.styles[prop] ? null : to } })
  }
  const current = parseColor(now(target))
  const swatches = [...new Set([...colors.slice(0, 4), ...BASIC])].slice(0, 8)
  const words = first.words ?? at?.text ?? ''
  const quick = element && Object.entries(can).some(([k, on]) => on && k !== 'words')
  const wish = said(first)
  // Words that arrive while the caret stands in the middle do not carry it away.
  const field = useRef<HTMLTextAreaElement>(null)
  const caret = useRef<[number, number] | null>(null)
  const typed = useRef(false)
  useLayoutEffect(() => {
    const el = field.current
    if (!el || typed.current) { typed.current = false; return }
    if (caret.current && document.activeElement === el) el.setSelectionRange(...caret.current)
    else el.scrollTop = el.scrollHeight
  }, [wish])
  // Every thing that is picked can be typed about at once, also the second one after the first.
  const which = pins.map((p) => p.id).join()
  useLayoutEffect(() => {
    const el = field.current
    el?.focus({ preventScroll: true })
    el?.setSelectionRange(el.value.length, el.value.length)
  }, [which])
  const anyTried = Object.keys(first.tried).length > 0 || (first.words !== undefined && first.words !== at?.text) || !!first.swap || cropped(first.crop)
  // Opened again to change what it says, not to add it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const again = useMemo(() => !empty(first), [first.id])

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={many ? `${pins.length} changes` : `Change ${first.n}: ${kindOf(first)}`}
      data-rv-bubble
      className="rv-bubble pointer-events-auto absolute z-30 flex flex-col rounded-[14px] bg-raised shadow-pop"
      style={{ left: spot.x, top: spot.y, width: w }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      }}
    >
      <div className="flex h-9 items-center gap-2 pr-1.5 pl-3">
        <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-[var(--rv-mark)] text-[10.5px] font-bold text-white tabular">{many ? pins.length : first.n}</span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ink">
          {many ? `${pins.length} things` : kindOf(first)}
          {!many && wordsOf(at) && <span className="ml-1.5 font-normal text-ink-3">“{wordsOf(at, 28)}”</span>}
        </span>
        <Tip label="Remove" side="top">
          <button aria-label="Remove this change" onClick={onRemove} className="rv-focus grid size-6 place-items-center rounded-[7px] text-ink-3 hover:bg-hover hover:text-bad">
            <Trash2 className="size-3.5" />
          </button>
        </Tip>
        <Tip label="Close" kbd="Esc" side="top">
          <button aria-label="Close" onClick={onClose} className="rv-focus grid size-6 place-items-center rounded-[7px] text-ink-3 hover:bg-hover hover:text-ink">
            <X className="size-3.5" />
          </button>
        </Tip>
      </div>

      {from && <p data-why title={from} className="-mt-1 truncate px-3 pb-1.5 text-[11.5px] text-ink-3">{from}</p>}

      <div className="px-2.5">
        <textarea
          ref={field}
          aria-label="What should change?"
          placeholder={hears ? 'Say what should change' : can.picture ? 'What should change in this picture?' : 'What should change?'}
          value={wish}
          maxLength={2000}
          rows={2}
          onChange={(e) => { typed.current = true; onChange({ text: e.target.value }) }}
          onSelect={(e) => { const t = e.currentTarget; caret.current = t.selectionEnd < t.value.length ? [t.selectionStart, t.selectionEnd] : null }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            if (e.shiftKey) return
            e.preventDefault()
            if (e.ctrlKey || e.metaKey) onSend()
            else onKeep()
          }}
          className="selectable field-sizing-content block max-h-28 min-h-[52px] w-full resize-none rounded-[9px] bg-surface-2 px-2.5 py-2 text-[13px] leading-[1.45] text-ink outline-none placeholder:text-ink-4 shadow-[inset_0_0_0_1px_var(--line)] focus:shadow-[inset_0_0_0_1.5px_var(--action)]"
        />
      </div>

      {element && !small && (
        <div className="flex flex-col gap-1.5 px-2.5 pt-2" data-rv-quick>
          {can.picture && !many && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <Act icon={<ArrowLeftRight className="size-3.5" />} on={swapping || !!first.swap} open={swapping} onClick={() => setSwapping(!swapping)}>Swap</Act>
                <Act icon={cropping ? <Check className="size-3.5" /> : <Crop className="size-3.5" />} on={cropping || cropped(first.crop)} open={cropping} onClick={onCrop}>{cropping ? 'Keep this part' : 'Crop'}</Act>
              </div>
              {swapping && <SwapPanel chatId={chatId} value={first.swap} not={/\bsrc\s*=\s*"([^"?#]*)/.exec(at.html)?.[1]?.split('/').pop() || ''} onPick={(x) => onChange({ swap: x })} />}
            </>
          )}
          <div className="grid grid-cols-2 gap-1.5 empty:hidden">
            {can.picture && <Stepper label="Size" value={`${Math.round(((parseFloat(first.tried.width || '') || at.box.w) / (at.box.w || 1)) * 100)}%`} on={!!first.tried.width} onStep={(d) => onChange({ tried: resized(at, first.tried, d) })} />}
            {can.size && <Stepper label="Size" value={shortValue('font-size', now('font-size'))} on={changed('font-size')} onStep={(d) => nudge('font-size', d)} />}
            {can.weight && <Stepper label="Weight" value={shortValue('font-weight', now('font-weight'))} on={changed('font-weight')} onStep={(d) => nudge('font-weight', d)} />}
            {can.spacing && <Stepper label="Spacing" value={shortValue('padding', now('padding'))} on={changed('padding')} onStep={(d) => nudge('padding', d)} />}
            {can.corners && <Stepper label="Corners" value={shortValue('border-radius', now('border-radius'))} on={changed('border-radius')} onStep={(d) => nudge('border-radius', d)} />}
          </div>
          {colour && <div className="flex h-7 items-center gap-2">
            {can.text && can.fill ? (
              <div className="flex h-6 shrink-0 items-center rounded-[7px] bg-hover p-0.5 text-[11.5px] font-medium" role="group" aria-label="Which colour">
                {(['color', 'background-color'] as const).map((t) => (
                  <button key={t} aria-pressed={target === t} onClick={() => setTarget(t)} className={cn('rv-focus h-5 rounded-[5px] px-1.5', target === t ? 'bg-surface text-ink shadow-[0_0_0_0.5px_var(--line-2)]' : 'text-ink-3 hover:text-ink')}>
                    {t === 'color' ? 'Text' : 'Fill'}
                  </button>
                ))}
              </div>
            ) : <span className="shrink-0 pl-1 text-[11.5px] text-ink-3">{can.fill ? 'Fill' : 'Colour'}</span>}
            <div className="flex min-w-0 flex-1 items-center gap-[5px] overflow-hidden py-1 pl-0.5" role="group" aria-label={target === 'color' ? 'Text colour' : 'Fill colour'}>
              {swatches.map((c) => {
                const rgb = parseColor(c)
                const on = !!current && !!rgb && toHex(current) === toHex(rgb) && current.a > 0.5
                return (
                  <button key={c} aria-label={c} aria-pressed={on} title={c} onClick={() => onChange({ tried: { [target]: on && changed(target) ? null : c } })} className="rv-swatch" style={{ background: c }}>
                    {on && <span className="size-1.5 rounded-full" style={{ background: rgb && isLight(rgb) ? '#111' : '#fff' }} />}
                  </button>
                )
              })}
              <label className="rv-swatch relative cursor-pointer bg-surface-2 text-ink-3 focus-within:shadow-[0_0_0_2px_var(--raised),0_0_0_3.5px_var(--action)]" title="Another colour">
                <Plus className="size-3" />
                <input type="color" aria-label="Another colour" value={current ? toHex(current) : '#000000'} onChange={(e) => onChange({ tried: { [target]: e.target.value } })} className="absolute inset-0 cursor-pointer opacity-0" />
              </label>
            </div>
          </div>}
          {can.words && at.text.length <= 160 && (
            <label className="flex h-7 items-center gap-2 rounded-[8px] bg-surface-2 pr-1 pl-2 shadow-[inset_0_0_0_1px_var(--line)] focus-within:shadow-[inset_0_0_0_1.5px_var(--action)]">
              <span className="shrink-0 text-[11.5px] text-ink-3">Words</span>
              <input
                value={words}
                maxLength={400}
                onChange={(e) => onChange({ words: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (e.ctrlKey || e.metaKey) onSend(); else onKeep() } }}
                className={cn('selectable min-w-0 flex-1 bg-transparent text-[12.5px] outline-none', first.words !== undefined && first.words !== at.text ? 'font-medium text-ink' : 'text-ink-2')}
              />
            </label>
          )}
        </div>
      )}

      <div className="flex h-10 items-center gap-2 pr-2 pl-3">
        <span className="min-w-0 flex-1 truncate text-[11px] text-ink-3">
          {hears ? (
            <span className="flex items-center gap-2 pl-0.5 text-[11.5px] text-ink-2" data-rv-hears><Light /><VoiceLevel from={speaking.onLevel} /> Listening</span>
          ) : first.due ? (
            <span className="flex items-center gap-2 text-[11.5px] text-ink-2"><Spinner className="size-3" /> Writing it down</span>
          ) : anyTried ? (
            <button onClick={() => onChange({ tried: Object.fromEntries(Object.keys(first.tried).map((k) => [k, null])), words: at?.text ?? '', swap: null, crop: null })} className="rv-focus rounded font-medium text-ink-2 hover:text-ink">
              Put it back
            </button>
          ) : (
            <span className="flex items-center gap-1"><Kbd>Enter</Kbd> {again ? 'keeps' : 'adds'} <Kbd className="ml-1">Ctrl Enter</Kbd> sends</span>
          )}
        </span>
        {small && quick && (
          <Tip label="Size, colour and more" side="top">
            <button aria-label="Size, colour and more" onClick={() => setSmall(false)} className="rv-focus grid size-7 place-items-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink"><SlidersHorizontal className="size-3.5" /></button>
          </Tip>
        )}
        <button onClick={onKeep} className="rv-focus h-7 rounded-[8px] bg-ink px-3 text-[12.5px] font-medium text-inverse hover:opacity-90">
          {again ? 'Done' : 'Add'}
        </button>
      </div>
    </div>
  )
}

function Act({ icon, on, open, onClick, children }: { icon: React.ReactNode; on: boolean; open: boolean; onClick(): void; children: string }) {
  return (
    <button aria-expanded={open} onClick={onClick} className={cn('rv-focus flex h-8 items-center justify-center gap-1.5 rounded-[8px] text-[12.5px] font-medium shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover', on ? 'bg-hover text-ink' : 'text-ink-2')}>
      {icon}{children}
    </button>
  )
}

function Stepper({ label, value, on, onStep }: { label: string; value: string; on: boolean; onStep(dir: 1 | -1): void }) {
  const b = 'rv-focus grid size-6 place-items-center rounded-[6px] text-ink-2 hover:bg-active hover:text-ink active:scale-95'
  return (
    <div className="flex h-7 items-center rounded-[8px] bg-hover pr-0.5 pl-2" role="group" aria-label={label}>
      <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-3">{label}</span>
      <button aria-label={`${label}: less`} onClick={() => onStep(-1)} className={b}><Minus className="size-3" /></button>
      <span aria-live="polite" className={cn('tabular min-w-[30px] px-0.5 text-center text-[12px] whitespace-nowrap', on ? 'font-semibold text-[var(--action)]' : 'font-medium text-ink')}>{value}</span>
      <button aria-label={`${label}: more`} onClick={() => onStep(1)} className={b}><Plus className="size-3" /></button>
    </div>
  )
}
