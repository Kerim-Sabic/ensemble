import { useEffect, useState } from 'react'
import { Popover } from 'radix-ui'
import { CircleAlert, RefreshCw } from 'lucide-react'
import { stayDetail, stayLine, timeWords, type StayCard } from '@shared/stay'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import { Button } from '../ui'

// "As of 14:05", beside the thing it is about. Pointed at it says what stands behind it, pressed it can be looked at
// now, repaired or let go. While the source is not what the page was made from it never says that time alone.

export function repairStay(card: StayCard): void {
  void api.repairStay(card.id).then((r) => { if (!r.ok) useStore.getState().toast(r.why, 'warn') })
}

export function AsOf({ card, short, className }: { card: StayCard; short?: boolean; className?: string }) {
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(Date.now)
  // "14:05" becomes "26 Dec, 14:05" the day after.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  const off = card.state === 'stopped'
  const line = card.repairing ? 'The team is repairing it' : stayLine(card, now)
  const Icon = off ? CircleAlert : RefreshCw
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" data-stay={card.state} data-long={(!short && line.length > 17) || undefined} title={stayDetail(card, now)} aria-label={`${line}. ${stayDetail(card, now)}`} className={cn(className, off && !card.repairing && 'text-warn')}>
          <Icon className={cn('size-3.5 shrink-0', card.state === 'busy' && 'animate-spin motion-reduce:animate-none')} strokeWidth={2} aria-hidden />
          <span className="tabular truncate">{short ? timeWords(card.asOf, now) : line}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} collisionPadding={10} data-stay-more className="no-drag z-[70] w-[320px] max-w-[calc(100vw-20px)] animate-pop rounded-[12px] bg-raised p-3.5 text-[13px] text-ink shadow-pop outline-none">
          <p className="font-semibold">{off ? `Still as of ${timeWords(card.asOf, now)}` : 'Kept up to date'}</p>
          <p className="mt-1 leading-[1.5] text-ink-2">{stayDetail(card, now)}</p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {off && !card.repairing
              ? <Button size="sm" onClick={() => { repairStay(card); setOpen(false) }}>{card.hand ? 'Keep it as it is now' : 'Let the team repair it'}</Button>
              : <Button size="sm" variant="secondary" disabled={card.state === 'busy' || card.repairing} onClick={() => void api.checkStay(card.id)}>Look now</Button>}
            <Button size="sm" variant="ghost" onClick={() => { setOpen(false); void api.removeStay(card.id) }}>Stop keeping it</Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
