// Figures that stay tied to where they come from. A file is read by the app itself: the answer keeps the figures it
// was first drawn with, says when the file last changed, and brings them up to date in one press. A command or a page
// is the agent's to ask again: that is one press too, as a message.
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { parseBlockCached, type Block } from '@shared/iui'
import { ago, changedWords, freshText, sourceName, type From } from '@shared/iui-from'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Do, Fallback, IuiContext, Sheet, useAnswer, useKeepKey, useKept, useNear, Writing } from './kit'

/** `source`: the block with its figures. `at`: when the file had last changed then. */
interface Held {
  source: string
  at: number
}

/** The clock, for "4 min ago", only while it is looked at. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const t = setInterval(() => !document.hidden && setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [on])
  return now
}

/** The line under figures that come from somewhere. */
function Line({ children, action, stale }: { children: ReactNode; action?: ReactNode; stale?: boolean }) {
  return (
    <div className="-mt-0.5 flex min-h-7 items-center gap-2 text-[12px] leading-snug text-ink-3" data-from data-nopic={action ? '' : undefined}>
      <span className={cn('size-1.5 shrink-0 rounded-full', stale ? 'bg-warn' : 'bg-ink-4')} aria-hidden />
      <span className="min-w-0 [overflow-wrap:anywhere]" aria-live="polite">{children}</span>
      {action && <span className="shrink-0">{action}</span>}
    </div>
  )
}

/** Figures the agent gave itself, from a command or a page: whose they are, how old, and a way to ask again. */
export function Sourced({ from, title }: { from: From; title?: string }) {
  const { send } = useAnswer()
  const { msg } = useContext(IuiContext)
  const [asked, setAsked] = useState(false)
  const at = useStore((s) => {
    if (!msg || !s.chatId) return 0
    for (const [k, list] of Object.entries(s.items)) if (k.startsWith(`${s.chatId}:`)) { const it = list.find((i) => i.id === msg); if (it) return it.ts }
    return 0
  })
  const now = useNow(true)
  const name = sourceName(from)
  return (
    <Line action={asked ? <span>Asked</span> : <Do title={freshText(title)} onClick={() => void send(freshText(title)).then((ok) => ok && setAsked(true))}>Ask for fresh figures</Do>}>
      From {from.run ? <code className="text-[11.5px]">{name}</code> : name}
      {at > 0 && <>, {ago(at, now)}</>}
    </Line>
  )
}

const LOOK_EVERY = 30_000

/** `draw` puts the filled block on screen, as any other. */
export function Living({ source, from, title, children }: { source: string; from: From; title?: string; children(filled: string): ReactNode }) {
  const chat = useStore((s) => s.chatId)
  const [held, setHeld] = useKept<Held | null>(useKeepKey('from', source), null)
  const [why, setWhy] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [seen, setSeen] = useState<number | null | undefined>(undefined)
  const [did, setDid] = useState('')
  const [ref, near] = useNear<HTMLDivElement>(500)
  const now = useNow(near)
  const asked = useRef('')

  const read = useCallback(async (): Promise<void> => {
    if (!chat) return
    setBusy(true)
    const r = await api.figuresRead(chat, source).catch(() => ({ ok: false as const, why: 'The figures could not be read.' }))
    setBusy(false)
    if (!r.ok) return setWhy(r.why)
    setWhy(null)
    setSeen(r.at)
    setHeld((was) => {
      const a = was && parseBlockCached(was.source)
      const b = parseBlockCached(r.source)
      setDid(a?.ok && b.ok ? changedWords(a.block as Block, b.block) : '')
      return { source: r.source, at: r.at }
    })
  }, [chat, source, setHeld])

  // Read once, when it comes near the view: from then on these are the figures of this answer.
  useEffect(() => {
    const id = `${chat}/${source}`
    if (!near || held || asked.current === id) return
    asked.current = id
    void read()
  }, [near, held, read, chat, source])

  // Has the file moved on? Only a look at its date, and only while somebody could see the answer.
  useEffect(() => {
    if (!near || !held || !chat) return
    let live = true
    const look = (): void => {
      if (!document.hidden) void api.figuresAge(chat, from.file!).then((at) => live && setSeen(at), () => undefined)
    }
    look()
    const t = setInterval(look, LOOK_EVERY)
    window.addEventListener('focus', look)
    return () => {
      live = false
      clearInterval(t)
      window.removeEventListener('focus', look)
    }
  }, [near, held, chat, from.file])

  const name = sourceName(from)
  const filled = held?.source
  const drawn = useMemo(() => (filled ? children(filled) : null), [filled, children])
  if (!filled)
    return (
      <div ref={ref}>
        {why ? (
          <Sheet title={title} label="Figures from a file">
            <Line stale action={<Do onClick={() => void read()} disabled={busy}>Try again</Do>}>{why}</Line>
          </Sheet>
        ) : (
          <Sheet title={title} label="Figures from a file"><Writing /></Sheet>
        )}
      </div>
    )
  const r = parseBlockCached(filled)
  if (!r.ok) return <Fallback source={filled} lang="ui" reason={r.reason} />
  const gone = seen === null
  const stale = !gone && seen !== undefined && Math.abs(seen - held.at) > 1
  return (
    <div ref={ref} data-living={stale ? 'stale' : gone ? 'gone' : 'fresh'}>
      {drawn}
      <Line stale={stale || gone} action={(stale || (why && !gone)) && <Do onClick={() => void read()} disabled={busy}>Bring up to date</Do>}>
        {gone ? `${name} is not there any more. These are its figures from ${ago(held.at, now)}` : stale ? `${name} changed ${ago(seen!, now)}, these figures are older` : `From ${name}, changed ${ago(held.at, now)}`}
        {!stale && !gone && did && did !== 'Nothing in it changed' && <span className="text-ink-2">. {did}</span>}
        {why && !gone && <span className="text-ink-2">. {why}</span>}
      </Line>
    </div>
  )
}
