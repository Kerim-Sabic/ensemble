// A choice while the work goes on (src/shared/fork.ts). Small, never in the way, and clearly no question that holds
// anything: it says first what the team goes on with. One press picks, now or tomorrow.
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { forkNow, type Fork as ForkData } from '@shared/fork'
import type { Item } from '@shared/types'
import { useStore } from '@/store'
import { api, cn, errorText } from '@/lib/util'
import { Spinner } from '../ui'
import { useWidth } from './Chart'
import { PagePreview } from './AppFrame'
import { Do, Foot, Sheet, useNear } from './kit'
import { WaysCard } from '../ways/WaysCard'

type ForkItem = Extract<Item, { kind: 'fork' }>
const isPicture = (p: string): boolean => !/\.html?$/i.test(p)
/** A page is laid out at this size and shown small, as it would look. */
const PAGE = { w: 960, h: 600 }

/** A picture may still be on its way to the disk when the card comes: looked at again after these, then the card goes without it. */
const AGAIN = [1500, 6000]

/** One option as it looks. A calm empty place until it is there; `lost` when it cannot be shown, and the card has no picture then. */
function Look({ item, chatId, at, lost }: { item: ForkItem; chatId: string; at: number; lost(at: number): void }) {
  const look = item.options[at].look!
  const [box, width] = useWidth<HTMLDivElement>()
  const [ref, near] = useNear<HTMLDivElement>(300)
  const [html, setHtml] = useState('')
  const [there, setThere] = useState(false)
  const [turn, setTurn] = useState(0)
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(wait.current), [])
  const failed = useCallback((): void => {
    clearTimeout(wait.current)
    if (turn >= AGAIN.length) lost(at)
    else wait.current = setTimeout(() => setTurn(turn + 1), AGAIN[turn])
  }, [turn, at, lost])
  useEffect(() => {
    if (!near || isPicture(look)) return
    let live = true
    void api.forkPage(chatId, item.id, at).then((h) => live && (h?.trim() ? setHtml(h) : failed()), () => live && failed())
    return () => void (live = false)
  }, [near, look, chatId, item.id, at, failed])
  return (
    <div ref={ref} className="overflow-hidden rounded-[8px] bg-surface-2 shadow-[inset_0_0_0_1px_var(--line)]" style={{ aspectRatio: `${PAGE.w} / ${PAGE.h}` }} data-look={there || html ? 'there' : 'coming'} aria-hidden>
      <div ref={box} className="pointer-events-none relative size-full overflow-hidden">
        {near && isPicture(look) && (
          <img
            key={turn}
            src={`${api.fileUrl(look)}${turn ? `?again=${turn}` : ''}`}
            alt=""
            onLoad={(e) => (e.currentTarget.naturalWidth ? setThere(true) : failed())}
            onError={failed}
            className={cn('size-full object-cover transition-opacity duration-200', !there && 'opacity-0')}
          />
        )}
        {html && (
          <div style={{ width: PAGE.w, height: PAGE.h, transform: `scale(${width / PAGE.w})`, transformOrigin: '0 0' }} inert>
            <PagePreview html={html} onNote={() => undefined} quiet />
          </div>
        )}
      </div>
    </div>
  )
}

/** Versions to choose from have pictures of their own and are looked at on the stage. */
export const ForkCard = memo(function ForkCard(p: { item: ForkItem; chatId: string; accountId: string }) {
  return p.item.ways ? <WaysCard item={p.item} chatId={p.chatId} /> : <Choice {...p} />
})

function Choice({ item, chatId, accountId }: { item: ForkItem; chatId: string; accountId: string }) {
  const name = useStore((s) => s.members[accountId]?.name) || 'The team'
  const [busy, setBusy] = useState<number | null>(null)
  const [open, setOpen] = useState(!item.own && item.picked == null)
  const now = item.picked ?? item.favourite
  const [gone, setGone] = useState<readonly number[]>([])
  const lost = useCallback((i: number) => setGone((was) => (was.includes(i) ? was : [...was, i])), [])
  const looks = item.options.some((o, i) => o.look && !gone.includes(i))
  const pick = async (i: number): Promise<void> => {
    if (busy != null || i === item.picked) return
    setBusy(i)
    try {
      const r = await api.forkPick(chatId, item.id, i)
      if (r === 'gone') useStore.getState().toast('This choice is not there any more.', 'warn')
      else setOpen(false)
    } catch (e) {
      useStore.getState().toast(errorText(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  if (!open)
    return (
      <div className="my-2 flex min-h-8 items-center gap-2 text-[13px] text-ink-3" data-fork="closed">
        <Check className="size-3.5 shrink-0" strokeWidth={2.6} aria-hidden />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {item.question.replace(/[\s:]+$/, '')}{/[?!.]$/.test(item.question.trim()) ? ' ' : ': '}<span className="font-medium text-ink">{forkNow(item as ForkData).label}</span>
          {item.own ? ', chosen for you' : item.picked != null && item.picked !== item.favourite ? `. ${name} changes what rests on it` : ''}
        </span>
        <span className="shrink-0"><Do onClick={() => setOpen(true)}>Change</Do></span>
      </div>
    )
  return (
    <div className="my-3" data-fork="open">
      <Sheet title={item.question} label="A choice while the work goes on">
        <div role="group" aria-label={item.question} className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${looks ? 168 : 200}px), 1fr))` }}>
          {item.options.map((o, i) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={i === now}
              disabled={busy != null}
              onClick={() => (i === now && item.picked != null ? setOpen(false) : void pick(i))}
              className={cn('flex min-w-0 flex-col gap-2 rounded-[11px] p-2 text-left transition-shadow enabled:hover:bg-hover', i === now ? 'shadow-[inset_0_0_0_1.5px_var(--ink)]' : 'shadow-[inset_0_0_0_1px_var(--line-2)]')}
            >
              {o.look && !gone.includes(i) && <Look item={item} chatId={chatId} at={i} lost={lost} />}
              <span className="px-1 pb-0.5">
                <span className="flex items-center gap-1.5 text-[13.5px] leading-snug font-medium text-ink">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{o.label}</span>
                  {busy === i && <Spinner />}
                </span>
                {i === now && <span className="block text-[12px] text-link">{item.picked != null ? 'Your pick' : 'In work now'}</span>}
                {o.detail && <span className="mt-0.5 block text-[12.5px] leading-snug [overflow-wrap:anywhere] text-ink-3">{o.detail}</span>}
              </span>
            </button>
          ))}
        </div>
        <Foot action={item.picked != null || item.own ? <Do onClick={() => setOpen(false)}>Close</Do> : undefined}>
          {name} goes on with {forkNow(item as ForkData).label}. Nothing waits for you; another pick counts later too.
        </Foot>
      </Sheet>
    </div>
  )
}
