// What everything cost, in three figures: this month, where the month is heading, and all time. The whole of it, by day,
// account and model, is one press further (UsageView.tsx). Estimates at API prices: never called a bill.
import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { SpendReport } from '@shared/spend-types'
import { api } from '@/lib/util'
import { Button } from '../ui'
import { usd } from './spendModel'

export function Cost({ onMore }: { onMore(): void }) {
  const [all, setAll] = useState<SpendReport | null>()
  useEffect(() => {
    let on = true
    const read = (): void => void api.usageSpend({ days: 'all' }).then((r) => on && setAll(r), () => on && setAll((was) => was || null))
    read()
    const t = setInterval(read, 15_000)
    return () => {
      on = false
      clearInterval(t)
    }
  }, [])
  const m = all?.thisMonth
  const month = m ? new Date(m.start).toLocaleDateString([], { month: 'long' }) : ''
  const figures = m
    ? [
        { label: `${month} so far`, value: usd(m.usd) },
        { label: `${month}, at this pace`, value: m.projectedUsd !== null ? usd(m.projectedUsd) : 'Too early to say' },
        { label: 'All time', value: usd(all.allTime.usd) },
      ]
    : []
  return (
    <div className="py-3.5" data-cost>
      {m ? (
        <dl className="grid grid-cols-3 gap-4">
          {figures.map((f) => (
            <div key={f.label} className="flex min-w-0 flex-col">
              <dt className="truncate text-[12px] text-ink-3">{f.label}</dt>
              <dd className="tabular mt-0.5 truncate text-[20px] leading-tight font-semibold tracking-[-0.02em]">{f.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="h-[42px] text-[12.5px] text-ink-3">{all === null ? 'What it cost could not be read just now.' : 'Adding up what everything cost…'}</p>
      )}
      <div className="mt-3 flex items-center gap-3">
        <p className="min-w-0 flex-1 text-[12px] leading-[1.55] text-ink-3">What the work would cost at API prices. An estimate, not a bill: a plan covers what it covers.</p>
        <Button size="sm" data-cost-more onClick={onMore}>See it by day, account and model <ArrowRight className="size-3.5" /></Button>
      </div>
    </div>
  )
}
