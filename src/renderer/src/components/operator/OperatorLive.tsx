// The Operator's browser as one more screen in Live: the page it is on (pictures main streams while
// Live is open), the address, "Take the mouse" when it hands the browser over, the approval card
// under the page, the status line, and "What it did" on the right.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronDown, CircleAlert, Globe, Hand, Lock, RotateCw, ShieldCheck, Square } from 'lucide-react'
import type { Account } from '@shared/types'
import type { OperatorHandoffInput } from '@shared/operator-api'
import type { OperatorErrandView } from '@shared/operator-ui'
import { accentVars, api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button, IconButton, Spinner, Tip } from '../ui'
import { Orb } from '../Orb'
import { OperatorAsk, StepGlyph, usePendingAsk } from './OperatorParts'
import { clockOf, useOperator } from './state'

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n))

function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [on])
  return now
}

function Page({ errand, control }: { errand: OperatorErrandView; control: boolean }) {
  const frame = useOperator((s) => s.frame)
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const moved = useRef(0)
  const ratio = 1280 / 800

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = (): void => {
      const width = Math.min(el.clientWidth, el.clientHeight * ratio)
      setSize({ w: Math.floor(width), h: Math.floor(width / ratio) })
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ratio])

  useEffect(() => {
    if (control) stage.current?.focus()
  }, [control])

  const send = useCallback((inputs: OperatorHandoffInput[]) => void api.operatorInput(inputs).catch(() => {}), [])
  const at = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = (stage.current as HTMLDivElement).getBoundingClientRect()
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) }
  }
  const button = (b: number): 'left' | 'middle' | 'right' => (b === 2 ? 'right' : b === 1 ? 'middle' : 'left')

  return (
    <div ref={box} className="flex min-h-0 flex-1 items-center justify-center">
      <div
        ref={stage}
        tabIndex={control ? 0 : -1}
        style={{ width: size.w, height: size.h }}
        className={cn(
          'relative overflow-hidden rounded-[12px] bg-surface-3 shadow-float outline-none transition-shadow duration-200',
          control && 'shadow-[0_0_0_2px_var(--ink),0_12px_32px_-12px_rgba(0,0,0,0.35)]',
        )}
        onMouseMove={
          control
            ? (e) => {
                const now = performance.now()
                if (now - moved.current < 30) return
                moved.current = now
                send([{ type: 'mouse', event: 'move', ...at(e) }])
              }
            : undefined
        }
        onMouseDown={
          control
            ? (e) => {
                e.preventDefault()
                stage.current?.focus()
                send([{ type: 'mouse', event: 'down', ...at(e), button: button(e.button) }])
              }
            : undefined
        }
        onMouseUp={control ? (e) => send([{ type: 'mouse', event: 'up', ...at(e), button: button(e.button) }]) : undefined}
        onWheel={control ? (e) => send([{ type: 'wheel', deltaX: e.deltaX, deltaY: e.deltaY }]) : undefined}
        onContextMenu={control ? (e) => e.preventDefault() : undefined}
        onKeyDown={
          control
            ? (e) => {
                e.preventDefault()
                e.stopPropagation()
                send([e.key.length === 1 && !e.ctrlKey && !e.metaKey ? { type: 'text', text: e.key } : { type: 'key', key: e.key }])
              }
            : undefined
        }
      >
        {frame ? (
          <img src={frame.image} alt={`The page the Operator is on${errand.browser.url ? `: ${errand.browser.url}` : ''}`} draggable={false} className="absolute inset-0 size-full object-fill" />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-10 text-center text-[13px] text-ink-3">
            <Globe className="size-6 text-ink-4" strokeWidth={1.6} />
            {errand.browser.open ? 'Waiting for the first picture of its browser.' : 'Its browser shows here when the errand takes it onto the web.'}
          </div>
        )}
        <div className="absolute bottom-3 left-3 flex h-7 items-center gap-1.5 rounded-full bg-surface/95 px-2.5 text-[11.5px] text-ink-2 shadow-card">
          <ShieldCheck className="size-3.5 text-ok" strokeWidth={1.9} />
          The Operator’s own browser · separate from yours and your files
        </div>
      </div>
    </div>
  )
}

function Steps({ errand }: { errand: OperatorErrandView }) {
  const [open, setOpen] = useState(true)
  const done = errand.steps.filter((s) => s.state === 'done').length
  const known = errand.steps.length
  return (
    <aside className="flex w-[272px] shrink-0 flex-col border-l border-line bg-surface-2/60">
      <div className="flex h-11 shrink-0 items-center justify-between pr-3 pl-4 text-[12px]">
        <span className="font-medium text-ink-2">What it did</span>
        <span className="tabular text-ink-3">{known ? `${done} of ${known} steps` : ''}</span>
      </div>
      <div className="min-h-0 flex-1 space-y-px overflow-y-auto px-2 pb-3">
        {errand.steps.map((s, i) => (
          <div
            key={s.id}
            className={cn(
              'flex items-start gap-2.5 rounded-[9px] px-2 py-1.5',
              s.state === 'needs-you' && 'bg-warn-soft',
              s.state === 'running' && 'bg-active',
            )}
          >
            <span className="mt-[2px] flex size-4 shrink-0 items-center justify-center">
              {s.state === 'running' ? (
                <Spinner className="size-3" />
              ) : s.state === 'failed' ? (
                <CircleAlert className="size-3.5 text-bad" />
              ) : (
                <StepGlyph kind={s.kind} className={cn('size-3.5', s.state === 'needs-you' ? 'text-warn' : s.state === 'todo' ? 'text-ink-4' : 'text-ink-3')} />
              )}
            </span>
            <span className={cn('min-w-0 flex-1 text-[12.5px] leading-snug', s.state === 'todo' ? 'text-ink-3' : s.state === 'needs-you' ? 'font-medium text-ink' : 'text-ink', s.state === 'running' && 'shimmer-text')}>{s.label}</span>
            <span className={cn('tabular mt-[2px] shrink-0 text-[10.5px]', s.state === 'needs-you' ? 'text-warn' : 'text-ink-4')}>{s.state === 'needs-you' ? 'needs you' : i + 1}</span>
          </div>
        ))}
        {!errand.steps.length && <p className="px-2 pt-1 text-[12px] leading-relaxed text-ink-3">Each step it takes is listed here as it happens.</p>}
        <div className="mx-2 mt-3 border-t border-line pt-2">
          <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-[12px] font-medium text-ink-3 hover:text-ink">
            <ChevronDown className={cn('size-3.5 transition-transform duration-200', !open && '-rotate-90')} /> The errand
          </button>
          {open && <p className="selectable mt-1.5 text-[12.5px] leading-relaxed whitespace-pre-wrap text-ink-2">{errand.brief}</p>}
        </div>
      </div>
    </aside>
  )
}

/** The Operator's screen in Live. `strip` is the row of the chat's other screens, drawn by LiveView. */
export function OperatorLive({ errand, account, strip }: { errand: OperatorErrandView; account: Account; strip?: React.ReactNode }) {
  const [control, setControl] = useState(false)
  const ask = usePendingAsk(errand.chatId)
  const run = useStore((s) => s.run)
  const busy = errand.status === 'working' || errand.status === 'starting' || errand.status === 'needs-you'
  const now = useNow(busy)

  // Pictures come only while this screen is open.
  useEffect(() => {
    void api.operatorWatch(true)
    return () => void api.operatorWatch(false)
  }, [])
  // The mouse is the person's only while the Operator has handed the browser over.
  useEffect(() => {
    if (!errand.browser.handoff) setControl(false)
  }, [errand.browser.handoff])

  const status =
    control
      ? 'You have the mouse. Click in the page and type as you would in any browser.'
      : errand.status === 'needs-you'
        ? `Waiting for your OK · ${clockOf(now - errand.startedAt)} in`
        : errand.status === 'starting'
          ? 'Starting'
          : `${errand.now || 'Working'} · ${clockOf(now - errand.startedAt)} in`
  const site = errand.browser.url ? errand.browser.url.replace(/^https?:\/\//, '').replace(/\/$/, '') : ''
  const current = errand.steps.find((s) => s.state === 'needs-you' || s.state === 'running')

  return (
    <div className="flex h-full min-h-0 bg-surface-2">
      <div className="flex min-w-0 flex-1 flex-col px-4 pt-2 pb-3">
        {strip}
        <div className="flex h-11 shrink-0 items-center gap-1">
          <IconButton label="Back" disabled={!errand.browser.handoff || !control} onClick={() => void run(api.operatorNavigate('back'))}>
            <ArrowLeft className="size-[15px]" />
          </IconButton>
          <IconButton label="Reload" disabled={!errand.browser.handoff || !control} onClick={() => void run(api.operatorNavigate('reload'))}>
            <RotateCw className="size-[14px]" />
          </IconButton>
          <div className="mx-1 flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full bg-surface px-3.5 text-[12.5px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
            {site ? <Lock className="size-3 shrink-0 text-ink-3" strokeWidth={2} /> : <Globe className="size-3.5 shrink-0 text-ink-3" strokeWidth={1.8} />}
            <span className="selectable truncate">{site || 'No page open yet'}</span>
          </div>
          <Tip label={errand.browser.handoff ? (control ? 'Give the mouse back: the errand carries on' : 'Use its browser yourself, for example to sign in') : 'You can take the mouse when the Operator hands its browser over to you'}>
            <span>
              <button
                onClick={() => {
                  if (control) {
                    setControl(false)
                    void api.operatorDone().catch(() => {})
                  } else setControl(true)
                }}
                disabled={!errand.browser.handoff}
                className={cn(
                  'no-drag flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors disabled:opacity-40',
                  control ? 'bg-ink text-inverse' : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover hover:text-ink',
                )}
              >
                <Hand className="size-3.5" /> {control ? 'Give it back' : 'Take the mouse'}
              </button>
            </span>
          </Tip>
          {busy && (
            <Button size="sm" variant="ghost" className="ml-1" onClick={() => void run(api.operatorStop())}>
              <Square className="size-2.5 fill-current" strokeWidth={0} /> Stop
            </Button>
          )}
        </div>
        <Page errand={errand} control={control} />
        {ask && <OperatorAsk item={ask} className="mt-3.5 shrink-0" />}
        <div className="flex h-10 shrink-0 items-center gap-2 pt-3 text-[12.5px]" style={accentVars(account.accent)}>
          <Orb account={account} size={18} phase={errand.status === 'needs-you' ? 'waiting' : busy ? 'tool' : 'idle'} live={busy} />
          <span className="font-medium">{account.name}</span>
          <span className={cn('min-w-0 flex-1 truncate', errand.status === 'working' && !control ? 'shimmer-text' : 'text-ink-3')}>{status}</span>
          {current && <span className="max-w-[34%] shrink-0 truncate text-ink-4">{current.label}</span>}
        </div>
      </div>
      <Steps errand={errand} />
    </div>
  )
}

/** The Operator's browser in the row of a chat's screens in Live. */
export function OperatorPill({ account, active, onClick }: { account: Account; active?: boolean; onClick(): void }) {
  const errand = useOperator((s) => s.view?.errand)
  const waiting = errand?.status === 'needs-you'
  return (
    <button
      onClick={onClick}
      style={accentVars(account.accent)}
      className={cn('flex h-8 shrink-0 items-center gap-2 rounded-full pr-3 pl-1.5 text-[12.5px] transition-colors', active ? 'bg-surface font-medium shadow-card' : 'text-ink-2 hover:bg-hover hover:text-ink')}
    >
      <Orb account={account} size={18} live={!!errand && !waiting} phase={waiting ? 'waiting' : undefined} />
      {account.name}
      <Globe className="size-3.5 text-ink-3" strokeWidth={1.75} />
      {waiting && <span className="size-1.5 animate-pulse-soft rounded-full bg-warn" />}
    </button>
  )
}
