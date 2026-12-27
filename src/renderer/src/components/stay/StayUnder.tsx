import { useEffect, useState, type ReactNode } from 'react'
import { Check, RefreshCw } from 'lucide-react'
import { baseOf, sourceWords, type StaySource } from '@shared/stay'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { Spinner } from '../ui'
import { AsOf, repairStay } from './AsOf'
import { startStays, useStays } from './state'

// Under a finished job that made something from a source: one quiet offer, and later in the same place as of when it
// is. A job that comes back with another file each time is offered as a button instead (`otherwise`); never both.

export function StayUnder({ chatId, accountId, turnId, since, made, otherwise }: { chatId: string; accountId: string; turnId: string; /** When it was asked. */ since: number; made: string[]; otherwise: ReactNode }) {
  startStays()
  // Handing the steps over is a turn of its own, after the job's.
  const mine = useStays((s) => s.stays.find((c) => c.chatId === chatId && (c.turnId === turnId || c.madeAt >= since)))
  const [offer, setOffer] = useState<{ reads: StaySource[]; made: string[] } | null | undefined>(undefined)
  const [asked, setAsked] = useState(false)
  const files = made.join('\n')
  useEffect(() => {
    let over = false
    void api.stayOffer({ chatId, turnId, made: files ? files.split('\n') : [] }).then((o) => { if (!over) setOffer(o) }, () => { if (!over) setOffer(null) })
    return () => { over = true }
  }, [chatId, turnId, files])
  const stopped = mine?.state === 'stopped' && !mine.repairing
  if (mine?.state === 'making') return <span className="fin-note keep-note"><Spinner className="size-3" /> Trying whether it can be made without the team</span>
  if (mine?.state === 'failed') return <span className="fin-note keep-note">Not kept up to date: {mine.why}</span>
  if (mine)
    return (
      <div className="min-w-0 -ml-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <AsOf card={mine} className="fin-act fin-act-quiet max-w-full" />
          {stopped && <button type="button" className="fin-act" onClick={() => repairStay(mine)}>{mine.hand ? 'Keep it as it is now' : 'Let the team repair it'}</button>}
        </div>
        {stopped && <p className="mt-1.5 px-2 text-[13px] leading-[1.5] text-ink-2">{mine.why} The last good one stays.</p>}
      </div>
    )
  // Not known yet: nothing jumps in and out.
  if (offer === undefined) return null
  if (!offer) return otherwise
  const from = offer.reads.map(sourceWords).join(' or ')
  const keep = (): void => {
    setAsked(true)
    void api.keepCurrent({ chatId, accountId, turnId, made: offer.made }).then((r) => {
      setAsked(false)
      if (!r.ok) useStore.getState().toast(r.why, 'warn')
    }, () => setAsked(false))
  }
  return (
    <button type="button" className="fin-act fin-act-quiet" disabled={asked} onClick={keep} title={`When ${from} changes, ${offer.made.length > 1 ? 'they are' : `${baseOf(offer.made[0])} is`} made anew by itself, without the team`}>
      {asked ? <Check aria-hidden /> : <RefreshCw aria-hidden />} Keep it up to date
    </button>
  )
}
