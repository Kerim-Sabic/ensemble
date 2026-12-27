// While a result is open for a phone, one line says so over every page of the app, with Stop at its end.
import { lazy, Suspense, useEffect, useState } from 'react'
import { Smartphone } from 'lucide-react'
import { api } from '@/lib/util'
import { askPhone, startPhone, usePhone, WHY } from './state'

const load = (): Promise<{ default: typeof import('./PhonePanel').PhonePanel }> => import('./PhonePanel').then((m) => ({ default: m.PhonePanel }))
const PhonePanel = lazy(() => load().catch(load))

const PRESS = 'rv-focus no-drag shrink-0 rounded-[6px] px-1.5 py-0.5 font-medium text-ink hover:bg-hover'

export function PhoneLine() {
  const { phone, asked, ended } = usePhone()
  // Once the panel was asked for it stays, so that it can leave as gently as it came.
  const [used, setUsed] = useState(false)
  useEffect(startPhone, [])
  useEffect(() => { if (asked) setUsed(true) }, [asked])
  return (
    <>
      {phone ? (
        <div role="status" data-phone-line className="flex min-h-8 shrink-0 items-center gap-2 border-b border-line bg-surface-2 py-1 pr-2 pl-3 text-[12px] text-ink-2">
          <Smartphone className="size-3.5 shrink-0 text-ink" />
          <span className="min-w-0 truncate"><span className="font-medium text-ink">{phone.title}</span> is open for your phone</span>
          <span className="min-w-0 flex-1 shrink-[3] truncate text-ink-3">{phone.looking > 1 ? `${phone.looking} phones have it open` : phone.looking ? 'One phone has it open' : phone.visits ? 'No phone has it open now' : 'Not opened yet'}</span>
          <button className={PRESS} onClick={() => askPhone(phone)}>Show the code</button>
          <button className={PRESS} data-phone-stop onClick={() => void api.phoneOff()}>Stop</button>
        </div>
      ) : ended && (
        <div role="status" data-phone-line="ended" className="flex min-h-8 shrink-0 items-center gap-2 border-b border-line bg-surface-2 py-1 pr-2 pl-3 text-[12px] text-ink-2">
          <Smartphone className="size-3.5 shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 truncate"><span className="font-medium text-ink">{ended.title}</span> is no longer open for your phone. {WHY[ended.why]}</span>
          <button className={PRESS} onClick={() => usePhone.setState({ ended: null })}>OK</button>
        </div>
      )}
      {(used || asked) && <Suspense fallback={null}><PhonePanel /></Suspense>}
    </>
  )
}
