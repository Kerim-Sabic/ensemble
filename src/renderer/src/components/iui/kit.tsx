// The pieces every Live answers block shares: its card, remembered state, the way it answers
// the agent, lazy drawing and the guard that keeps one bad block from taking the chat down.
import { Component, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { Check, Copy, Download, Ellipsis } from 'lucide-react'
import { outline } from '@shared/iui-live'
import { focusOf, useStore } from '@/store'
import { cn } from '@/lib/util'
import { Menu, MenuItem } from '../ui'
import { pruneAlong, setAlong } from '@/lib/along'
import { blockKey, canAnswer, createKeep, messageOf } from './keep'

export { hash } from './keep'

/** Who wrote the text the blocks are in, so an answer goes back to them, and which message it is, so each asking has its own answer. */
export const IuiContext = createContext<{ replyTo?: string; msg?: string }>({})
/** Which of the message's live answers a block is (keep.ts, placeOf). */
export const PlaceContext = createContext('')

/** The window is dark: blocks that paint colours themselves need to know. */
export function useDark(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const el = document.documentElement
    const mo = new MutationObserver(() => setDark(el.classList.contains('dark')))
    mo.observe(el, { attributes: true, attributeFilter: ['class'] })
    return () => mo.disconnect()
  }, [])
  return dark
}

// What a block remembers (ticks, what was typed in a form or sent from it), even when the chat scrolls it out
// of the drawn part and back, and through a restart (keep.ts).
const kept = createKeep(typeof localStorage === 'undefined' ? null : localStorage)
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => kept.save())
  // Answers go with their chat: once the list of chats is known, what belongs to a deleted one is forgotten.
  useStore.subscribe((s, was) => {
    if (s.chats !== was.chats && s.chats.length && s.chats.length < was.chats.length) {
      const left = new Set(s.chats.map((c) => c.id))
      kept.prune(left)
      pruneAlong(left)
    }
  })
}

/** Where this block's answers are kept: under the chat on screen, the message and the block's place in it. */
export function useKeepKey(kind: string, source: string): string {
  const { msg } = useContext(IuiContext)
  const place = useContext(PlaceContext)
  const chat = useStore((s) => s.chatId)
  return blockKey({ chat, msg, place, kind, source })
}

/** Says how a block stands after the person changed something in it: it goes along with their next message. Only in an agent's own message. */
export function useGoesAlong(key: string): (words: string | null) => void {
  const { msg } = useContext(IuiContext)
  const chat = useStore((s) => s.chatId)
  return useCallback((words) => void (msg && setAlong(chat, key, words)), [msg, chat, key])
}

/** The name a message's answers are kept under, the same wherever a teammate's report is shown (keep.ts, messageOf). `by`: who wrote it. */
export function useMessage(m: { id: string; taskId?: string; text: string; ts: number; streaming?: boolean }, by: string | undefined): string {
  const asks = useMemo(() => !m.taskId && !m.streaming && canAnswer(m.text), [m.taskId, m.streaming, m.text])
  return useStore((s) => (asks ? messageOf(m, by, s.chatId ? s.tasks[s.chatId] : undefined) : m.taskId || m.id))
}

export function useKept<T>(key: string, init: T | (() => T)): [T, (v: T | ((p: T) => T)) => void] {
  const read = (): { key: string; v: T } => ({ key, v: kept.has(key) ? (kept.get(key) as T) : typeof init === 'function' ? (init as () => T)() : init })
  const [held, setHeld] = useState(read)
  // Another block in the same spot (another tab, another chat) has its own answers, never those of the one before.
  const now = held.key === key ? held : read()
  if (now !== held) setHeld(now)
  const last = useRef(now)
  last.current = now
  // The same question can be on screen twice (a report in the chat and in its task window): both show one answer.
  useEffect(() => {
    const look = (): void => {
      last.current = { key, v: kept.get(key) as T }
      setHeld(last.current)
    }
    if (kept.has(key) && kept.get(key) !== last.current.v) look()
    return kept.watch(key, look)
  }, [key])
  const set = useCallback(
    (next: T | ((p: T) => T)) => {
      const v = typeof next === 'function' ? (next as (p: T) => T)(kept.has(key) ? (kept.get(key) as T) : last.current.v) : next
      last.current = { key, v }
      setHeld(last.current)
      kept.set(key, v)
    },
    [key],
  )
  return [now.v, set]
}

/** Send an ordinary message to the agent whose reply the block is in. Only ever called from a real click. */
export function useAnswer(): { send(text: string): Promise<boolean>; to: string | undefined; name: string | undefined } {
  const { replyTo } = useContext(IuiContext)
  const name = useStore((s) => (replyTo ? s.members[replyTo]?.name : undefined))
  const send = useCallback(
    async (text: string) => {
      const s = useStore.getState()
      const to = replyTo && s.members[replyTo] ? replyTo : undefined
      // Marked as coming from a control, so the engine never reads it as an app command in a real chat.
      return s.send(text, undefined, to, { fromControl: true })
    },
    [replyTo],
  )
  return { send, to: replyTo, name }
}

/**
 * Where an answer went. The reader stays where they were: when that is not the conversation the answer is now in,
 * it says so, with a way there.
 */
export function SentTo({ to, name }: { to?: string; name?: string }): ReactNode {
  const away = useStore((s) => !!to && !!s.members[to] && focusOf(s) !== to)
  const open = (): void => {
    const s = useStore.getState()
    s.setModal(null)
    s.showChat()
    s.setFocus(to!)
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-2" role="status">
      <Check className="size-3.5 shrink-0 text-ok" strokeWidth={2.6} aria-hidden />
      <span>
        Sent{name ? ` to ${name}` : ''}
        {away && ', in their own conversation'}
      </span>
      {away && (
        <span className="ml-1.5 shrink-0">
          <Do onClick={open}>Open it</Do>
        </span>
      )}
    </span>
  )
}

/**
 * Puts a question into the message box, after whatever is already being written there, for the person to finish
 * and send. Nothing is sent. Without a message box on screen the words go to the clipboard instead.
 */
export async function offer(text: string): Promise<void> {
  const { composerBus } = await import('../chat/Composer')
  const e = new CustomEvent('studio-review', { cancelable: true, detail: { chatId: useStore.getState().chatId, text } })
  composerBus.dispatchEvent(e)
  if (e.defaultPrevented) return
  await copyText(text, 'Copied. Paste it into a message to ask.')
}

export async function copyText(text: string, said: string): Promise<void> {
  const { toast } = useStore.getState()
  try {
    await navigator.clipboard.writeText(text)
    toast(said)
  } catch {
    toast('Copying did not work. Try again with the window in front.', 'error')
  }
}

/** Hands the person a file: the system asks them where to put it. */
export function saveFile(name: string, data: Blob): void {
  const url = URL.createObjectURL(data)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** True once the element has come near the view; stays true. */
export function useNear<T extends HTMLElement>(margin = 600): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(false)
  // Already in view: drawn at once, so nothing gives way to a stand-in first.
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect()
    if (r && r.top < window.innerHeight + margin && r.bottom > -margin && (r.width || r.height)) setNear(true)
  }, [margin])
  useEffect(() => {
    if (near) return
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setNear(true)
          io.disconnect()
        }
      },
      { rootMargin: `${margin}px 0px` },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [near, margin])
  return [ref, near]
}

/**
 * How a live answer sits in a reply: on the page itself, under one quiet rule, with its name and the few things
 * that can be done with it on the same line. No box: the figures belong to the text around them.
 */
export function Sheet({ title, unit, aside, children, label, className }: { title?: string; unit?: string; aside?: ReactNode; children: ReactNode; label: string; className?: string }) {
  return (
    <section aria-label={title || label} className={cn('iui iui-sheet group/sheet min-w-0 select-text', className)}>
      {(title || unit || aside) && (
        <header className="flex min-h-7 items-start gap-3 pb-2.5">
          <div role="heading" aria-level={4} className="m-0 min-w-0 flex-1 pt-[3px] text-[14px] leading-snug font-semibold tracking-[-0.008em] text-pretty [overflow-wrap:anywhere] text-ink">
            {title}
            {unit && <span className="font-normal text-ink-3">{title ? `, ${unit}` : unit}</span>}
          </div>
          {aside && <div className="-mr-1.5 flex shrink-0 items-center gap-0.5">{aside}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

/** The line under a block: what it says on the left, the one thing to do next on the right. Its height never changes. */
export function Foot({ children, action, className }: { children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mt-2.5 flex min-h-10 items-center gap-x-4 border-t border-line pt-1.5 text-[12.5px] leading-snug text-ink-3', className)}>
      <div className="min-w-0 flex-1">{children}</div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

/** A quiet word that does something. */
export function Do({ children, onClick, disabled, title }: { children: ReactNode; onClick(): void; disabled?: boolean; title?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title} className="-mx-1.5 max-w-[min(260px,calc(100%+12px))] truncate rounded-[7px] px-1.5 py-1 text-[12.5px] font-medium text-link transition-colors hover:bg-hover disabled:opacity-40">
      {children}
    </button>
  )
}

/** What a reader should know about the figures: what is missing, cut or cropped, then where they come from. */
export function Notes({ facts, note }: { facts?: (string | undefined)[]; note?: string }) {
  const said = (facts || []).filter(Boolean) as string[]
  if (!said.length && !note) return null
  return (
    <div className="mt-1.5 space-y-0.5 text-[12px] leading-snug text-ink-3">
      {said.length > 0 && <div className="text-ink-2">{said.map((s) => (/[.!?]$/.test(s) ? s : `${s}.`)).join(' ')}</div>}
      {note && <div>{note}</div>}
    </div>
  )
}

/** Copy and save, folded away until wanted. */
export function Take({ what, items }: { what: string; items: { label: string; save?: boolean; run(): void }[] }) {
  return (
    <Menu
      align="end"
      width={210}
      trigger={
        <button type="button" aria-label={`Copy or save ${what}`} title="Copy or save" className="flex size-7 items-center justify-center rounded-[7px] text-ink-3 transition-colors hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink">
          <Ellipsis className="size-4" aria-hidden />
        </button>
      }
    >
      {items.map((i) => (
        <MenuItem key={i.label} icon={i.save ? <Download className="size-3.5" /> : <Copy className="size-3.5" />} onSelect={i.run}>
          {i.label}
        </MenuItem>
      ))}
    </Menu>
  )
}

/** The frame other screens use for a panel of their own (usage, limits). Live answers sit in a Sheet. */
export function Card({ title, aside, children, className, pad = true, label }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string; pad?: boolean; label?: string }) {
  return (
    <section aria-label={title || label} className={cn('iui my-3 min-w-0 animate-fade-in rounded-[12px] bg-surface shadow-card select-text', pad && 'px-4 py-3.5', className)}>
      {(title || aside) && (
        <header className={cn('flex min-h-6 items-center gap-3', pad ? 'mb-2.5' : 'px-4 pt-3 pb-2')}>
          {title && <div role="heading" aria-level={4} className="m-0 min-w-0 flex-1 truncate text-[13px] leading-snug font-semibold tracking-[-0.005em] text-ink">{title}</div>}
          {aside && <div className={cn('flex shrink-0 items-center gap-1.5', !title && 'ml-auto')}>{aside}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

const WAIT: Record<string, string> = {
  chart: 'Drawing a chart',
  table: 'Laying out a table',
  stats: 'Gathering the figures',
  compare: 'Setting out the options',
  steps: 'Writing the steps',
  diagram: 'Drawing a diagram',
  tabs: 'Filling the tabs',
  checklist: 'Writing a checklist',
  choices: 'Preparing the choices',
  form: 'Building a form',
  calc: 'Building a calculator',
  app: 'Building a mini app',
}

/** What is being written, in a few moving words. */
export const Writing = ({ kind }: { kind?: string }): ReactNode => <span className="shimmer-text text-[12.5px] text-ink-3">{(kind && WAIT[kind]) || 'Preparing a live answer'}</span>

/** A block whose parts cannot be shown yet: its rule, its name once known, and what it will be. It grows from here, never shrinks. */
export function Waiting({ kind, title }: { kind?: string; title?: string }) {
  return (
    <Sheet title={title} label="A live answer, still being written" aside={title ? <span className="pt-[3px] pr-1.5"><Writing kind={kind} /></span> : undefined}>
      {!title && (
        <div className="flex min-h-7 items-start pt-[3px]" role="status">
          <Writing kind={kind} />
        </div>
      )}
    </Sheet>
  )
}

/** A block that cannot be drawn: what could be read of it as plain lines, why, and its source for whoever wants it. */
export function Fallback({ source, lang, reason }: { source: string; lang: string; reason: string }) {
  const [code, setCode] = useState(false)
  const lines = lang === 'ui' ? outline(source) : []
  if (lines.length)
    return (
      <Sheet label="A live answer that could not be drawn">
        <div className="pb-1 text-[13px] leading-relaxed text-ink-2">
          {lines.map((l, i) => (
            <div key={i} style={{ paddingLeft: l.depth * 16 }} className="break-words">
              {l.label && <span className="text-ink-3">{l.label}{l.value ? ': ' : ''}</span>}
              {l.value}
            </div>
          ))}
        </div>
        <Foot action={<Do onClick={() => setCode((c) => !c)}>{code ? 'Hide the source' : 'Show the source'}</Do>}>
          <span className="inline-flex items-baseline gap-2">
            <span className="inline-block size-1.5 shrink-0 -translate-y-px rounded-full bg-warn" aria-hidden />
            <span>{unfinished(reason) ? 'This was cut off before it was finished, so only what arrived is listed.' : plainly(reason)}</span>
          </span>
        </Foot>
        {code && (
          <pre className="m-0 mt-2 max-h-[320px] overflow-auto rounded-[11px] bg-[var(--code-bg)] !py-3 text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] select-text">
            <code>{source}</code>
          </pre>
        )}
      </Sheet>
    )
  return (
    <div className="my-3">
      <div className="mb-1 flex items-center gap-1.5 text-[12px] text-ink-3">
        <span className="inline-block size-1.5 rounded-full bg-warn" aria-hidden />
        <span>Could not draw this {lang === 'app' ? 'mini app' : 'block'}: {reason}</span>
      </div>
      <pre className="m-0 max-h-[320px] overflow-auto rounded-[11px] bg-[var(--code-bg)] !py-3 text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] select-text">
        <code>{source}</code>
      </pre>
    </div>
  )
}

const unfinished = (reason: string): boolean => /ends too early|never (closed|ends)|Expected ","/.test(reason)

/** Why a block is listed and not drawn, without the reader's own terms for its parts. */
function plainly(reason: string): string {
  const kind = /^"(.+)" is not a block type/.exec(reason)?.[1]
  if (kind) return `Ensemble has no way to draw a “${kind}”, so what it holds is listed.`
  return `This could not be drawn, so it is listed instead. ${reason}${/[.!?]$/.test(reason) ? '' : '.'}`
}

/** One block failing to draw shows its source instead; the rest of the reply carries on. */
export class Guard extends Component<{ source: string; lang: string; children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null }
  static getDerivedStateFromError(e: unknown): { error: string } {
    return { error: e instanceof Error ? e.message.slice(0, 160) : 'it failed to draw' }
  }
  componentDidCatch(e: unknown, info: ErrorInfo): void {
    console.warn('[iui] a block failed to draw', e, info.componentStack?.slice(0, 400))
  }
  componentDidUpdate(prev: { source: string }): void {
    if (prev.source !== this.props.source && this.state.error) this.setState({ error: null })
  }
  render(): ReactNode {
    if (this.state.error) return <Fallback source={this.props.source} lang={this.props.lang} reason={`it failed to draw (${this.state.error})`} />
    return this.props.children
  }
}
